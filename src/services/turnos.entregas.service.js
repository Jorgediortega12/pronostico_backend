import TurnosService from "./turnos.service.js";
import TurnosRegistrosService from "./turnos.registros.service.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosEntregasModel from "../models/turnos.entregas.model.js";
import TurnosColaboracionModel from "../models/turnos.colaboracion.model.js";
import TurnosNotificaciones from "./turnos.notificaciones.service.js";
import TurnosInformeService from "./turnos.informe.service.js";
import Logger from "../helpers/logger.js";
import { MODULOS, moduloPorClave } from "../utils/turnosModulos.js";
import { permiteAlcance, construirAlcance } from "../utils/turnosPermisos.js";
import { puedeTransferirAjena } from "../utils/turnosAcceso.js";
import { puedeVerRegistro } from "../utils/turnosRegistros.js";
import { alcanceDelTurno } from "../utils/turnosAlcanceTurno.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const tareasService = TurnosRegistrosService.getInstance();
const entregas = TurnosEntregasModel.getInstance();
const colaboracion = TurnosColaboracionModel.getInstance();
const notificaciones = TurnosNotificaciones.getInstance();
const informe = TurnosInformeService.getInstance();

const errorHttp = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode }, extra);
const idONull = (v) => (v == null || v === "" || Number(v) === 0 ? null : Number(v));
const MAX_TAREAS = 300;
const MAX_NOTA = 2000;

const comoEntrega = ({ lista_constancias, total_detalle, constancias, entrega_cod, entrega_nombre, recibe_cod, recibe_nombre, ...e }) => ({
  ...e,
  entrega: { cod: entrega_cod, nombre: entrega_nombre },
  recibe: { cod: recibe_cod, nombre: recibe_nombre },
  total: total_detalle - (constancias ?? 0),
  constancias: constancias ?? 0,
});

const nombreDe = (u) => [u.pnombre, u.snombre, u.papellido, u.sapellido].filter(Boolean).join(" ").trim() || u.usuario;

/**
 * Transferencia de turno: pasar tareas a otras personas del mismo rol. En una sola entrega se pueden repartir entre varias
 * personas; cada persona recibe una entrega numerada con su lista de tareas y la nota del relevo.
 */
export default class TurnosEntregasService {
  static instance;
  static getInstance() {
    if (!TurnosEntregasService.instance) TurnosEntregasService.instance = new TurnosEntregasService();
    return TurnosEntregasService.instance;
  }

  /**
   * Quién puede recibir: personas activas con tu mismo rol que pueden operar en la zona del turno
   * (si no, no verían la tarea que les entregas). consulta: { zona_id }.
   */
  destinatarios = async (session, usuarioCod, consulta = {}) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    this.#exigir(ctx);
    const zonaId = idONull(consulta.zona_id);
    if (!permiteAlcance(ctx.alcance, zonaId, null)) throw errorHttp(403, "No puedes operar en esa zona.");
    return this.#candidatos(session, ctx, zonaId);
  };

  /**
   * Confirma la transferencia. body: { zona_id, seccion_id, turno_id, nota, asignaciones: [{ modulo, id, destinatario }],
   *   todas, constancia, desde }.
   * Todo o nada: si una tarea ya no está a tu cargo (otra persona la transfirió, se resolvió, la anularon) no se transfiere nada.
   * `todas` (permiso «Reportar y transferir todo lo del turno»): también se pueden transferir las tareas abiertas que otra persona creó desde `desde`
   * (el inicio del turno) y nadie tiene a cargo.
   * `constancia` (permiso «Dejar constancia de lo finalizado»): las tareas finalizadas desde `desde` (inicio del turno) quedan en cada entrega solo
   * como trazabilidad: no cambian de responsable ni de estado.
   */
  transferir = async (session, usuarioCod, body = {}, ahora = new Date()) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    this.#exigir(ctx);
    const { usuario } = ctx;
    const yo = Number(usuario.usuario_cod);
    const { zonaId, seccionId, turno } = turnos.validarSeleccion(ctx, body);
    const alcanceTurno = alcanceDelTurno(usuario, body, ahora);

    const lista = this.#asignaciones(body.asignaciones);
    const nota = this.#nota(body.nota);

    // Cada destinatario debe poder recibir en esta zona.
    const candidatos = await this.#candidatos(session, ctx, zonaId);
    const validos = new Map(candidatos.map((c) => [c.cod, c]));
    const destinatarios = [...new Set(lista.map((a) => a.destinatario))];
    for (const d of destinatarios) {
      if (d === yo) throw errorHttp(400, "No puedes transferirte tareas a ti mismo.");
      if (!validos.has(d)) throw errorHttp(400, "Una de las personas elegidas no puede recibir tareas en esta zona (debe tener tu mismo rol y acceso a la zona).");
    }

    // Todas las tareas deben seguir a tu cargo.
    const aCargo = new Map();
    const modulosUsados = [...new Set(lista.map((a) => a.modulo))];
    for (const clave of modulosUsados) {
      const filas = await registros.misTareas(session, MODULOS[clave], zonaId, yo, alcanceTurno.todas ? { delTurno: true, desde: alcanceTurno.desde } : {});
      aCargo.set(clave, new Set(filas.map((f) => f.id)));
    }
    // Una tarea que no está a mi cargo se puede transferir solo si es restringida y me dieron ese permiso (o soy rol 1).
    const ajenas = new Set();
    for (const a of lista.filter((x) => !aCargo.get(x.modulo).has(x.id))) {
      const fila = await registros.obtener(session, MODULOS[a.modulo], a.id);
      const enZona = fila && fila.estado === 1 && (fila.zona_id === null || Number(fila.zona_id) === zonaId) && puedeVerRegistro(ctx.alcance, fila.zona_id);
      if (!enZona) continue;
      const acceso = (await colaboracion.accesoDe(session, a.modulo, [a.id], yo)).get(a.id);
      if (puedeTransferirAjena({ rolId: usuario.rol_id, permisosRol: usuario.permisos, restringida: acceso.restringida, concedidos: acceso.concedidos })) ajenas.add(`${a.modulo}:${a.id}`);
    }
    const ausentes = lista.filter((a) => !aCargo.get(a.modulo).has(a.id) && !ajenas.has(`${a.modulo}:${a.id}`));
    if (ausentes.length) {
      throw errorHttp(409, `${ausentes.length === 1 ? "Una tarea ya no está" : `${ausentes.length} tareas ya no están`} a tu cargo. Actualiza la lista e inténtalo de nuevo.`, {
        tareas: ausentes.map((a) => ({ modulo: a.modulo, id: a.id })),
      });
    }

    // Constancia: lo finalizado en el turno que la persona puede ver. Va en el detalle de cada entrega, sin tocar las tareas.
    const constancias = [];
    if (alcanceTurno.constancia) {
      for (const m of Object.values(MODULOS)) {
        const filas = await registros.resueltasDelTurno(session, m, zonaId, { desde: alcanceTurno.desde, visiblePara: alcanceTurno.visiblePara });
        for (const f of filas) constancias.push({ modulo: m.clave, id: Number(f.id), prioridad: f.prioridad_tarea ?? 2 });
      }
    }

    // Como en el original, quien decide sobre el informe lo genera ANTES de entregar: sale con las tareas que aún están a su cargo.
    // Si no se puede generar, la transferencia sigue su curso (el informe no es condición para entregar el turno).
    let informePrevio = null;
    if (usuario.permisos.has("informe.generar")) {
      try {
        informePrevio = await informe.generar(session, usuarioCod, { zona_id: zonaId, receptores: destinatarios, todas: alcanceTurno.todas, constancia: alcanceTurno.constancia, desde: alcanceTurno.desde, conPdf: true }, ahora);
      } catch (err) {
        Logger.error(`[turnos.transferir] no se pudo generar el informe diario: ${err.message}`);
      }
    }

    const avisos = []; // para avisar a quien recibe, una vez confirmada la entrega
    const resultado = await base.transaccion(session, async (con) => {
      const creadas = [];
      for (const dest of destinatarios) {
        const tareas = lista.filter((a) => a.destinatario === dest);
        const numero = await entregas.siguienteNumero(con);
        const entrega = await entregas.insertarEntrega(con, { numero, turno: turno.nombre, zonaId, seccionId, entrega: yo, recibe: dest, nota });
        for (const t of tareas) {
          const prioridad = await entregas.transferirTarea(con, MODULOS[t.modulo], { entrega: yo, recibe: dest, entregaId: entrega.id, id: t.id, ajena: ajenas.has(`${t.modulo}:${t.id}`), delTurno: alcanceTurno.todas, desde: alcanceTurno.desde });
          if (prioridad === null) throw errorHttp(409, "Una tarea cambió mientras se transfería. Actualiza la lista e inténtalo de nuevo.");
          await entregas.insertarDetalle(con, entrega.id, t.modulo, t.id, prioridad);
        }
        // Lo finalizado del turno queda como constancia en la entrega (trazabilidad), sin cambiar nada en las tareas.
        for (const c of constancias) await entregas.insertarDetalle(con, entrega.id, c.modulo, c.id, c.prioridad);
        await base.insertAuditoria(con, {
          usuarioCod: yo, rolId: usuario.rol_id, accion: "transferencia", modulo: null, registroId: null, entregaId: entrega.id,
          detalle: {
            numero, destinatario: dest, zona_id: zonaId, seccion_id: seccionId, turno: turno.nombre, hora: ahora.toISOString(),
            tareas: tareas.map((t) => ({ modulo: t.modulo, id: t.id })), con_nota: nota !== null,
            ...(constancias.length ? { constancias: constancias.map((c) => ({ modulo: c.modulo, id: c.id })) } : {}),
          },
        });
        creadas.push({ id: Number(entrega.id), numero: entrega.numero, destinatario: { cod: dest, nombre: validos.get(dest).nombre }, total: tareas.length });
        avisos.push({ destinatario: dest, numero: entrega.numero, tareas: tareas.map((t) => ({ modulo: t.modulo, id: t.id })) });
      }
      return creadas;
    });

    notificaciones.transferencia(session, { actor: usuario, entregas: avisos });

    let informeGuardado = null;
    if (informePrevio) {
      try {
        informeGuardado = await informe.guardar(session, usuarioCod, informePrevio.buffer, ahora, informePrevio.copia, informePrevio.pdf);
        // Cada entrega queda ligada a este informe: al confirmar quien recibe, el archivo se actualiza con su firma.
        await entregas.vincularInforme(session, informeGuardado.id, resultado.map((r) => r.id));
      } catch (err) {
        Logger.error(`[turnos.transferir] no se pudo guardar el informe diario: ${err.message}`);
      }
    }
    return { total: lista.length, constancias: constancias.length, entregas: resultado, informe: informeGuardado };
  };

  /**
   * Quien recibió el turno confirma que lo recibió. Solo la persona a quien se entregó, una sola vez. Si la entrega traía informe diario,
   * se rehace con su nombre, fecha, hora y firma (sin firma guardada en su perfil igual se confirma, y el informe lo dice). Que el informe
   * no se pueda actualizar no deshace la confirmación.
   */
  confirmar = async (session, usuarioCod, id) => {
    const { usuario } = await this.#puedeVer(session, usuarioCod);
    const entregaId = Number(id);
    if (!Number.isInteger(entregaId) || entregaId <= 0) throw errorHttp(400, "Identificador no válido.");
    const yo = Number(usuario.usuario_cod);
    const hecha = await entregas.confirmarRecepcion(session, entregaId, yo);
    if (!hecha) {
      const fila = await entregas.estadoDeEntrega(session, entregaId);
      if (!fila || Number(fila.recibe_cod) !== yo) throw errorHttp(404, "La entrega no existe o no es tuya.");
      throw errorHttp(409, "Ya confirmaste la recepción de esta entrega.");
    }
    await base.insertAuditoria(session, { usuarioCod: yo, rolId: usuario.rol_id, accion: "recepcion", entregaId, detalle: { numero: hecha.numero, informe_id: hecha.informe_id } });

    let informeActualizado = false;
    if (hecha.informe_id) {
      try {
        informeActualizado = await informe.actualizarRecepcion(session, hecha.informe_id);
      } catch (err) {
        Logger.error(`[turnos.confirmar] no se pudo actualizar el informe diario de la entrega ${hecha.numero}: ${err.message}`);
      }
    }
    notificaciones.recepcion(session, { actor: usuario, entrega: { entregaCod: hecha.entrega_cod, numero: hecha.numero } });
    return { id: hecha.id, numero: hecha.numero, recibida_en: hecha.recibida_en, informe_actualizado: informeActualizado };
  };

  /**
   * Al marcar como revisadas las tareas que me enviaron, lo que ya revisé del todo cuenta como recibido: se confirma cada entrega cuyas
   * tareas quedaron todas revisadas (con su informe y aviso, igual que al confirmar a mano). Nunca falla: la revisión ya se hizo.
   * Devuelve cuántas entregas se confirmaron.
   */
  confirmarRevisadas = async (session, usuarioCod) => {
    try {
      const { usuario } = await this.#puedeVer(session, usuarioCod);
      const ids = await entregas.entregasRevisadas(session, Object.values(MODULOS), Number(usuario.usuario_cod));
      let n = 0;
      for (const id of ids) {
        try {
          await this.confirmar(session, usuarioCod, id);
          n++;
        } catch (err) {
          if (err.statusCode !== 409) throw err; // 409: ya estaba confirmada
        }
      }
      return n;
    } catch (err) {
      Logger.error(`[turnos.confirmarRevisadas] no se pudieron confirmar las entregas revisadas: ${err.message}`);
      return 0;
    }
  };

  /** Entregas que me hicieron y aún no confirmé: alimentan el aviso de Mi turno y el contador del menú. */
  porConfirmar = async (session, usuarioCod) => {
    const { usuario } = await this.#puedeVer(session, usuarioCod);
    const filas = await entregas.porConfirmar(session, Number(usuario.usuario_cod));
    return { total: filas.length, entregas: filas.map(({ entrega_nombre, ...e }) => ({ ...e, entrega: { nombre: entrega_nombre } })) };
  };

  /** Informe diario de una entrega (con lo que ya se haya firmado). Es de quien lo generó: quien recibe confirma, no lo descarga. */
  informe = async (session, usuarioCod, id) => {
    const { usuario } = await this.#puedeVer(session, usuarioCod);
    const entregaId = Number(id);
    const yo = Number(usuario.usuario_cod);
    const fila = Number.isInteger(entregaId) && entregaId > 0 ? await entregas.estadoDeEntrega(session, entregaId) : null;
    if (!fila || Number(fila.entrega_cod) !== yo) throw errorHttp(404, "La entrega no existe o no es tuya.");
    if (!fila.informe_id) throw errorHttp(404, "Esta entrega no tiene informe diario.");
    return informe.abrirPorId(session, fila.informe_id);
  };

  /**
   * consulta: { tipo: "recibidas" (por defecto) | "enviadas" | "todas" }. «todas» exige el permiso entregas.ver_todas y se limita a las
   * zonas donde la persona puede operar.
   */
  listar = async (session, usuarioCod, consulta = {}) => {
    const { usuario, alcance } = await this.#puedeVer(session, usuarioCod);
    if (consulta.tipo === "todas") {
      if (!usuario.permisos.has("entregas.ver_todas")) throw errorHttp(403, "No tienes permiso para ver las entregas de otras personas.");
      return (await entregas.listarDeZonas(session, alcance.zonas.map((z) => z.id))).map(comoEntrega);
    }
    const tipo = consulta.tipo === "enviadas" ? "enviadas" : "recibidas";
    return (await entregas.listar(session, tipo, Number(usuario.usuario_cod))).map(comoEntrega);
  };

  /**
   * Una entrega con sus tareas como están HOY. Cada tarea pasa por las mismas reglas de acceso que al abrirla: si la persona ya no
   * puede verla (restringida, anulada, fuera de su zona) se lista sin datos.
   */
  detalle = async (session, usuarioCod, id) => {
    const { usuario, alcance } = await this.#puedeVer(session, usuarioCod);
    const entregaId = Number(id);
    const fila = Number.isInteger(entregaId) && entregaId > 0 ? await entregas.obtener(session, entregaId, Number(usuario.usuario_cod), { todas: usuario.permisos.has("entregas.ver_todas"), zonaIds: alcance.zonas.map((z) => z.id) }) : null;
    if (!fila) throw errorHttp(404, "La entrega no existe o no es tuya.");

    const constancia = new Set((fila.lista_constancias ?? []).map((c) => `${c.modulo}:${c.id}`));
    const tareas = [];
    for (const d of await entregas.detalle(session, entregaId)) {
      let registro = null;
      try {
        registro = await tareasService.obtener(session, usuarioCod, d.modulo, d.registro_id);
      } catch (err) {
        if (!err.statusCode) throw err;
      }
      tareas.push({ modulo: d.modulo, id: Number(d.registro_id), prioridad: d.prioridad_tarea, constancia: constancia.has(`${d.modulo}:${d.registro_id}`), registro });
    }
    return { entrega: comoEntrega(fila), tareas };
  };

  // ── internos ──────────────────────────────────────────────────────────────────────────────────────────────────────
  #puedeVer = async (session, usuarioCod) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    if (!ctx.usuario.permisos.has("entregas.ver")) throw errorHttp(403, "No tienes permiso para ver las entregas.");
    return ctx;
  };

  #exigir = ({ usuario }) => {
    if (!usuario.permisos.has("turno.transferir")) throw errorHttp(403, "No tienes permiso para transferir el turno.");
  };

  #candidatos = async (session, { usuario }, zonaId) => {
    const yo = Number(usuario.usuario_cod);
    const filas = await entregas.destinatarios(session, usuario.rol_id, yo);
    if (!filas.length) return [];
    const [asignaciones, zonas] = await Promise.all([entregas.asignacionesDe(session, filas.map((f) => Number(f.cod))), base.getZonasConSecciones(session)]);
    return filas
      .filter((f) => permiteAlcance(construirAlcance({ asignaciones: asignaciones.filter((a) => Number(a.usuario_cod) === Number(f.cod)), zonas }), zonaId, null))
      .map((f) => ({ cod: Number(f.cod), usuario: f.usuario, nombre: nombreDe(f), email: f.email }));
  };

  #asignaciones = (asignaciones) => {
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) throw errorHttp(400, "Elige al menos una tarea para transferir.");
    if (asignaciones.length > MAX_TAREAS) throw errorHttp(400, `Puedes transferir hasta ${MAX_TAREAS} tareas a la vez.`);
    const vistas = new Set();
    return asignaciones.map((a) => {
      const m = moduloPorClave(String(a?.modulo ?? ""));
      const id = Number(a?.id);
      const destinatario = Number(a?.destinatario);
      if (!m || !Number.isInteger(id) || id <= 0) throw errorHttp(400, "Una de las tareas indicadas no es válida.");
      if (!Number.isInteger(destinatario) || destinatario <= 0) throw errorHttp(400, "Elige la persona que recibe cada tarea.");
      const k = `${m.clave}:${id}`;
      if (vistas.has(k)) throw errorHttp(400, "Una tarea está repetida en la lista.");
      vistas.add(k);
      return { modulo: m.clave, id, destinatario };
    });
  };

  #nota = (nota) => {
    if (nota === undefined || nota === null) return null;
    const t = String(nota).trim();
    if (t.length > MAX_NOTA) throw errorHttp(400, `La nota admite máximo ${MAX_NOTA} caracteres.`);
    return t === "" ? null : t;
  };
}
