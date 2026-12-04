import client from "../loaders/redis.js";
import Logger from "../helpers/logger.js";
import { EN_LINEA_TTL_MS, PRESENCIA_TTL_MS, cambioDePresencia, claveEnLinea, clavePresencia, estadoEnLinea, leCorresponde, vigentes } from "../utils/turnosEventos.js";

const CANAL = "turnos:eventos";
const LATIDO_MS = 25000; // un comentario SSE cada tanto mantiene viva la conexión a través de proxies y balanceadores
const REINTENTO_REDIS_MS = 30000;
const GRACIA_DESCONEXION_MS = 4000; // al recargar la página la conexión se cae y vuelve en segundos: no debe verse como «se fue»

/** Una empresa = una base de datos: los eventos y la presencia nunca cruzan de una a otra. */
export const empresaDe = (session) => `${session.host}:${session.basededatos}`;

/**
 * Tiempo real de Entrega de turnos (nuevo): eventos hacia las pantallas abiertas (Server-Sent Events) y presencia («quién está viendo la tarea»).
 *
 *  · Cada pantalla abre UNA conexión larga (GET .../eventos) y recibe de ahí los avisos y los cambios en tareas que le corresponden.
 *  · Con Redis disponible, los eventos viajan por un canal: lo reciben TODAS las instancias del backend y cada una los reparte a sus
 *    conexiones, así que funciona con varias instancias. Sin Redis, se reparten solo a las conexiones de esta instancia.
 *  · La presencia se guarda en Redis (con caducidad) o, si no hay, en memoria. Quien deja de dar señal por más de PRESENCIA_TTL_MS desaparece solo.
 *  · Si algo falla aquí, jamás debe romper la operación que lo originó: los llamadores no esperan este servicio.
 */
export default class TurnosTiempoReal {
  static instance;
  static getInstance() {
    if (!TurnosTiempoReal.instance) TurnosTiempoReal.instance = new TurnosTiempoReal();
    return TurnosTiempoReal.instance;
  }

  #conexiones = new Map(); // empresa -> Set<{ cod, rol_id, res }>
  #presenciaLocal = new Map(); // clave -> { cod: { nombre, editando, t } }
  #lineaLocal = new Map(); // empresa -> { cod: { abierto, t } } (solo cuando no hay Redis)
  #suscriptor = null;
  #suscrito = false;
  #intentoRedis = 0;

  /** Cuántas conexiones hay abiertas (para pruebas y diagnóstico). */
  cantidadDeConexiones = (session) => this.#conexiones.get(empresaDe(session))?.size ?? 0;
  estaSuscrito = () => this.#suscrito;

  // ── Conexiones ───────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Abre el flujo de eventos de una persona. usuario: { cod, rol_id, acceso_total }. La respuesta queda abierta hasta que se cierre la pantalla. */
  conectar = async (session, usuario, req, res) => {
    await this.#iniciar();
    const empresa = empresaDe(session);
    res.status(200);
    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // nginx no debe acumular la respuesta: si lo hace, los eventos llegan tarde o en bloque
    });
    res.flushHeaders?.();
    req.socket?.setTimeout?.(0);
    req.socket?.setNoDelay?.(true);
    res.write("retry: 5000\n\n");

    const conexion = { cod: Number(usuario.cod), rol_id: Number(usuario.rol_id), acceso_total: Boolean(usuario.acceso_total), res };
    if (!this.#conexiones.has(empresa)) this.#conexiones.set(empresa, new Set());
    this.#conexiones.get(empresa).add(conexion);
    this.#enviar(conexion, { tipo: "listo", suscrito_redis: this.#suscrito });

    this.#marcarEnLinea(session, conexion.cod, true).catch(() => {});
    const latido = setInterval(() => {
      try {
        res.write(":\n\n");
      } catch {
        /* la conexión ya se cerró: 'close' la limpia */
      }
      this.#marcarEnLinea(session, conexion.cod, true).catch(() => {}); // la señal que mantiene a la persona «en línea»
    }, LATIDO_MS);
    let cerrada = false;
    const cerrar = () => {
      if (cerrada) return;
      cerrada = true;
      clearInterval(latido);
      this.#conexiones.get(empresa)?.delete(conexion);
      if (this.#conexiones.get(empresa)?.size === 0) this.#conexiones.delete(empresa);
      // Si no vuelve a conectarse en unos segundos (otra pestaña o la misma recargada), se la da por fuera de línea.
      setTimeout(() => {
        const sigue = [...(this.#conexiones.get(empresa) ?? [])].some((c) => c.cod === conexion.cod);
        if (!sigue) this.#marcarEnLinea(session, conexion.cod, false).catch(() => {});
      }, GRACIA_DESCONEXION_MS).unref?.();
    };
    req.on("close", cerrar);
    res.on("error", cerrar);
    return conexion;
  };

  #enviar = (conexion, evento) => {
    try {
      conexion.res.write(`data: ${JSON.stringify(evento)}\n\n`);
    } catch (err) {
      Logger.error(`[turnos.tiempoReal] no se pudo enviar un evento: ${err.message}`);
    }
  };

  /** Reparte un evento a las conexiones de ESTA instancia que le corresponden. Devuelve a cuántas llegó. */
  entregar = (empresa, evento, filtro) => {
    let n = 0;
    for (const c of this.#conexiones.get(empresa) ?? []) {
      if (leCorresponde(c, filtro)) {
        this.#enviar(c, evento);
        n++;
      }
    }
    return n;
  };

  /**
   * Publica un evento para quien corresponda según el filtro ({ todos } | { usuarios, roles, accesoTotal }).
   * Con Redis, lo recibe cada instancia (también esta) y lo reparte; sin Redis, se reparte aquí.
   */
  publicar = async (session, evento, filtro) => {
    const empresa = empresaDe(session);
    try {
      await this.#iniciar();
      if (this.#suscrito && client.isReady) {
        await client.publish(CANAL, JSON.stringify({ empresa, evento, filtro }));
        return;
      }
    } catch (err) {
      Logger.error(`[turnos.tiempoReal] no se pudo publicar por Redis, se reparte solo en esta instancia: ${err.message}`);
    }
    this.entregar(empresa, evento, filtro);
  };

  /** Se suscribe al canal de Redis una sola vez. Si Redis no está disponible, reintenta más tarde y mientras tanto reparte en local. */
  #iniciar = async () => {
    if (this.#suscrito || !client.isReady) return;
    if (Date.now() - this.#intentoRedis < REINTENTO_REDIS_MS) return;
    this.#intentoRedis = Date.now();
    try {
      const sub = client.duplicate();
      sub.on("error", (err) => Logger.error(`[turnos.tiempoReal] Redis (suscriptor): ${err.message}`));
      await sub.connect();
      await sub.subscribe(CANAL, (mensaje) => {
        try {
          const { empresa, evento, filtro } = JSON.parse(mensaje);
          this.entregar(empresa, evento, filtro);
        } catch (err) {
          Logger.error(`[turnos.tiempoReal] mensaje de Redis no válido: ${err.message}`);
        }
      });
      this.#suscriptor = sub;
      this.#suscrito = true;
    } catch (err) {
      Logger.error(`[turnos.tiempoReal] no se pudo suscribir a Redis: ${err.message}`);
    }
  };

  /** Cierra la suscripción (para pruebas y para apagar el servidor con limpieza). */
  detener = async () => {
    try {
      await this.#suscriptor?.quit();
    } catch {
      /* ya estaba cerrado */
    }
    this.#suscriptor = null;
    this.#suscrito = false;
    this.#intentoRedis = 0;
  };

  // ── En línea ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Quién está en línea ahora (tiene el módulo abierto) y a quién se vio por última vez y cuándo.
   * Con Redis lo ven todas las instancias; sin Redis, solo las conexiones de esta. Siempre se cuentan las conexiones abiertas aquí.
   */
  enLinea = async (session) => {
    const empresa = empresaDe(session);
    const entradas = await this.#leerLinea(empresa);
    for (const c of this.#conexiones.get(empresa) ?? []) entradas[c.cod] = { abierto: true, t: Date.now() };
    return estadoEnLinea(entradas);
  };

  /** Anota que la persona abrió o cerró el módulo. Si su estado cambió, avisa a todas las pantallas abiertas de la empresa. */
  #marcarEnLinea = async (session, cod, abierto) => {
    const empresa = empresaDe(session);
    const previa = (await this.#leerLinea(empresa))[cod];
    const estabaEnLinea = Boolean(previa?.abierto) && Date.now() - Number(previa.t) <= EN_LINEA_TTL_MS;
    const t = Date.now();
    await this.#escribirLinea(empresa, cod, { abierto, t });
    if (estabaEnLinea !== abierto) await this.publicar(session, { tipo: "en_linea", cod: Number(cod), en_linea: abierto, t }, { todos: true });
  };

  #leerLinea = async (empresa) => {
    if (client.isReady) {
      try {
        const crudo = await client.hGetAll(claveEnLinea(empresa));
        return Object.fromEntries(Object.entries(crudo ?? {}).map(([cod, valor]) => [cod, JSON.parse(valor)]));
      } catch (err) {
        Logger.error(`[turnos.tiempoReal] no se pudo leer quién está en línea en Redis: ${err.message}`);
      }
    }
    return { ...(this.#lineaLocal.get(empresa) ?? {}) };
  };

  #escribirLinea = async (empresa, cod, valor) => {
    if (client.isReady) {
      try {
        await client.hSet(claveEnLinea(empresa), String(cod), JSON.stringify(valor));
        await client.expire(claveEnLinea(empresa), 60 * 60 * 24 * 14); // la última vez que se vio a alguien se conserva dos semanas
        return;
      } catch (err) {
        Logger.error(`[turnos.tiempoReal] no se pudo guardar quién está en línea en Redis: ${err.message}`);
      }
    }
    this.#lineaLocal.set(empresa, { ...(this.#lineaLocal.get(empresa) ?? {}), [cod]: valor });
  };

  // ── Presencia ────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Quiénes están viendo (o editando) la tarea ahora mismo. */
  presenciaListar = async (session, modulo, id) => vigentes(await this.#leerPresencia(clavePresencia(empresaDe(session), modulo, id)));

  /**
   * «Estoy viendo esta tarea» (cada pantalla lo repite cada ~20 s). editando = estoy en el formulario de edición.
   * Si llega alguien o alguien empieza o deja de editar, se avisa a quienes la están viendo. Devuelve la lista vigente.
   */
  presenciaFijar = async (session, { modulo, id }, persona, editando = false) => {
    const clave = clavePresencia(empresaDe(session), modulo, id);
    const previas = await this.#leerPresencia(clave);
    const previa = previas[persona.cod];
    const anterior = previa && Date.now() - Number(previa.t) <= PRESENCIA_TTL_MS ? previa : undefined;
    const nueva = { nombre: persona.nombre, editando: Boolean(editando), t: Date.now() };
    await this.#escribirPresencia(clave, persona.cod, nueva);
    const lista = vigentes({ ...previas, [persona.cod]: nueva });
    if (cambioDePresencia(anterior, nueva)) await this.#avisarPresencia(session, modulo, id, lista);
    return lista;
  };

  /** «Dejé de ver la tarea»: se quita de la lista y se avisa a quienes siguen viéndola. */
  presenciaQuitar = async (session, { modulo, id }, cod) => {
    const clave = clavePresencia(empresaDe(session), modulo, id);
    await this.#borrarPresencia(clave, cod);
    const lista = vigentes(await this.#leerPresencia(clave));
    if (lista.length > 0) await this.#avisarPresencia(session, modulo, id, lista);
    return lista;
  };

  #avisarPresencia = (session, modulo, id, lista) =>
    this.publicar(session, { tipo: "presencia", modulo, id: Number(id), viendo: lista }, { usuarios: lista.map((p) => p.cod) });

  #leerPresencia = async (clave) => {
    if (client.isReady) {
      try {
        const crudo = await client.hGetAll(clave);
        return Object.fromEntries(Object.entries(crudo ?? {}).map(([cod, valor]) => [cod, JSON.parse(valor)]));
      } catch (err) {
        Logger.error(`[turnos.tiempoReal] no se pudo leer la presencia en Redis: ${err.message}`);
      }
    }
    return { ...(this.#presenciaLocal.get(clave) ?? {}) };
  };

  #escribirPresencia = async (clave, cod, valor) => {
    if (client.isReady) {
      try {
        await client.hSet(clave, String(cod), JSON.stringify(valor));
        await client.expire(clave, 300); // si todos se van, la clave desaparece sola
        return;
      } catch (err) {
        Logger.error(`[turnos.tiempoReal] no se pudo guardar la presencia en Redis: ${err.message}`);
      }
    }
    this.#presenciaLocal.set(clave, { ...(this.#presenciaLocal.get(clave) ?? {}), [cod]: valor });
  };

  #borrarPresencia = async (clave, cod) => {
    if (client.isReady) {
      try {
        await client.hDel(clave, String(cod));
      } catch (err) {
        Logger.error(`[turnos.tiempoReal] no se pudo quitar la presencia en Redis: ${err.message}`);
      }
    }
    const local = this.#presenciaLocal.get(clave);
    if (local) {
      delete local[cod];
      if (Object.keys(local).length === 0) this.#presenciaLocal.delete(clave);
    }
  };
}
