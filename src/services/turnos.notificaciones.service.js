import TurnosColaboracionModel from "../models/turnos.colaboracion.model.js";
import TurnosService from "./turnos.service.js";
import TurnosTiempoReal from "./turnos.tiempoReal.service.js";
import Logger from "../helpers/logger.js";
import * as q from "../querys/turnos.avisos.query.js";
import { destinatariosDeAviso, textoDeAccesoQuitado, textoDeCambio, textoDeCompartida, textoDePermisosCambiados, textoDeRecepcion, textoDeTransferencia } from "../utils/turnosEventos.js";

const datos = TurnosColaboracionModel.getInstance();
const turnos = TurnosService.getInstance();
const tiempoReal = TurnosTiempoReal.getInstance();

const MAX_AVISOS = 50;
const nombreDe = (u) => [u.pnombre, u.papellido].filter(Boolean).join(" ").trim() || u.usuario;

// Una tabla de avisos sin instalar (falta 09_avisos.sql) no debe romper nada: simplemente no hay avisos guardados.
const sinTabla = (err) => err?.code === "42P01";

/**
 * Avisos y eventos en vivo de Entrega de turnos. Los métodos que reaccionan a un cambio (tareaCambio, transferencia, permisos) NUNCA
 * lanzan: el cambio ya se hizo y avisar es un extra. Los llamadores no los esperan.
 */
export default class TurnosNotificaciones {
  static instance;
  static getInstance() {
    if (!TurnosNotificaciones.instance) TurnosNotificaciones.instance = new TurnosNotificaciones();
    return TurnosNotificaciones.instance;
  }

  // ── Reacciones a cambios ─────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Alguien editó, finalizó, anuló o volvió a habilitar una tarea. actor: usuario del módulo. fila: la tarea (con quién la creó y quién la tiene).
   * Quien la tiene a cargo y quienes tienen permiso reciben un aviso; y las pantallas que deben enterarse reciben el evento para actualizarse.
   */
  tareaCambio = (session, { accion, m, fila, actor }) =>
    this.#seguro("tareaCambio", async () => {
      const id = Number(fila.id);
      const restringida = (await datos.una(session, q.esRestringida, [m.clave, id])) != null;
      const conPermiso = restringida ? (await datos.filas(session, q.conPermiso, [m.clave, id])).map((r) => Number(r.cod)) : [];
      const yo = Number(actor.usuario_cod);
      const destinatarios = destinatariosDeAviso({ creador: fila.usuariocrear_id, receptor: fila.usuariorecibetur_id, conPermiso, actor: yo });
      const por = { cod: yo, nombre: nombreDe(actor) };

      // Una tarea abierta la ve cualquiera: todos actualizan su pantalla. Una restringida, solo quienes pueden verla (y el Responsable COR).
      await tiempoReal.publicar(
        session,
        { tipo: "tarea", modulo: m.clave, id, accion, por, fecha: new Date().toISOString() },
        restringida ? { usuarios: [...destinatarios, yo], accesoTotal: true } : { todos: true },
      );

      const texto = textoDeCambio(accion, por.nombre, m.singular, id);
      if (texto && destinatarios.length) await this.#crearAvisos(session, destinatarios, { tipo: accion, modulo: m.clave, registroId: id, texto, por });
    });

  /** Una entrega de turno: quien recibe las tareas tiene un aviso (con cuántas son y el número de la entrega). entregas: [{ destinatario, numero, tareas }]. */
  transferencia = (session, { actor, entregas }) =>
    this.#seguro("transferencia", async () => {
      const yo = Number(actor.usuario_cod);
      const por = { cod: yo, nombre: nombreDe(actor) };
      for (const e of entregas) {
        const dest = Number(e.destinatario);
        await tiempoReal.publicar(session, { tipo: "lote", accion: "transferencia", tareas: e.tareas, por, fecha: new Date().toISOString() }, { usuarios: [dest, yo], accesoTotal: true });
        await this.#crearAvisos(session, [dest], { tipo: "transferencia", modulo: null, registroId: null, texto: textoDeTransferencia(por.nombre, e.tareas.length, e.numero), por });
      }
    });

  /** Quien recibió un turno confirmó la recepción: quien lo entregó tiene un aviso y su pantalla de entregas se actualiza. */
  recepcion = (session, { actor, entrega }) =>
    this.#seguro("recepcion", async () => {
      const yo = Number(actor.usuario_cod);
      const por = { cod: yo, nombre: nombreDe(actor) };
      const dest = Number(entrega.entregaCod);
      await tiempoReal.publicar(session, { tipo: "lote", accion: "recepcion", tareas: [], por, fecha: new Date().toISOString() }, { usuarios: [dest, yo], accesoTotal: true });
      await this.#crearAvisos(session, [dest], { tipo: "recepcion", modulo: null, registroId: null, texto: textoDeRecepcion(por.nombre, entrega.numero), por });
    });

  /**
   * Cambió quién accede a una tarea. antes y despues: códigos de quienes tenían permiso antes y ahora. Quien lo gana recibe un aviso; a quien le
   * cambian el nivel de permisos o le quitan el acceso también (cambios: lo que devuelve cambiosDePermisos). Quienes ganan o pierden acceso
   * (y los dueños) actualizan su pantalla.
   */
  permisos = (session, { actor, m, fila, antes, despues, restringida, cambios = [] }) =>
    this.#seguro("permisos", async () => {
      const id = Number(fila.id);
      const yo = Number(actor.usuario_cod);
      const por = { cod: yo, nombre: nombreDe(actor) };
      const duenios = [fila.usuariocrear_id, fila.usuariorecibetur_id].filter((c) => c != null).map(Number);
      const nuevos = despues.filter((c) => !antes.includes(c) && c !== yo && !duenios.includes(c));
      const afectados = [...new Set([...antes, ...despues, ...duenios, yo])];
      await tiempoReal.publicar(session, { tipo: "tarea", modulo: m.clave, id, accion: "permisos", por, fecha: new Date().toISOString() }, restringida ? { usuarios: afectados, accesoTotal: true } : { todos: true });
      if (nuevos.length) await this.#crearAvisos(session, nuevos, { tipo: "permisos", modulo: m.clave, registroId: id, texto: textoDeCompartida(por.nombre, m.singular, id), por });

      // A quien ya tenía acceso y le cambiaron el nivel (por ejemplo de «Solo lectura» a «Colaborador»): se le dice cuál es el nuevo.
      const aQuien = (c) => c !== yo && !duenios.includes(c);
      for (const c of cambios.filter((x) => x.tipo === "persona" && x.antesPermisos && x.despuesPermisos && aQuien(x.id))) {
        await this.#crearAvisos(session, [c.id], { tipo: "permisos", modulo: m.clave, registroId: id, texto: textoDePermisosCambiados(por.nombre, m.singular, id, `tienes el nivel «${c.despues}»`), por });
      }
      // A quien le quitaron el acceso (solo si la tarea sigue restringida: si se abrió a todos, nadie pierde nada).
      const quitados = restringida ? antes.filter((c) => !despues.includes(c) && aQuien(c)) : [];
      if (quitados.length) await this.#crearAvisos(session, quitados, { tipo: "permisos", modulo: m.clave, registroId: id, texto: textoDeAccesoQuitado(por.nombre, m.singular, id), por });
    });

  // ── Avisos de una persona ────────────────────────────────────────────────────────────────────────────────────────────
  /** Los últimos avisos y cuántos no ha leído. */
  listar = async (session, usuarioCod) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const yo = Number(usuario.usuario_cod);
    try {
      const [filas, conteo] = await Promise.all([datos.filas(session, q.listar, [yo, MAX_AVISOS]), datos.una(session, q.noLeidos, [yo])]);
      return { no_leidos: conteo?.n ?? 0, avisos: filas.map((f) => this.#aviso(f)) };
    } catch (err) {
      if (sinTabla(err)) return { no_leidos: 0, avisos: [] };
      throw err;
    }
  };

  /** Marca como leídos los avisos indicados (o todos los suyos si no se indica ninguno). */
  marcarLeidos = async (session, usuarioCod, ids) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const lista = Array.isArray(ids) && ids.length ? ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : null;
    try {
      await datos.ejecutar(session, q.marcarLeidos, [Number(usuario.usuario_cod), lista]);
    } catch (err) {
      if (!sinTabla(err)) throw err;
    }
    return this.listar(session, usuarioCod);
  };

  // ── Internos ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  #aviso = (f) => ({
    id: Number(f.id),
    fecha: f.fecha,
    tipo: f.tipo,
    modulo: f.modulo,
    registro_id: f.registro_id,
    texto: f.texto,
    leido: f.leido,
    por: f.por_cod == null ? null : { cod: Number(f.por_cod), nombre: f.por_nombre },
  });

  /** Guarda un aviso por persona y lo envía en vivo a quien esté conectado. */
  #crearAvisos = async (session, personas, { tipo, modulo, registroId, texto, por }) => {
    const filas = await datos.filas(session, q.insertarAvisos, [personas, tipo, modulo, registroId, texto.slice(0, 300), por.cod]);
    for (const f of filas) {
      const aviso = this.#aviso({ id: f.id, fecha: f.fecha, tipo, modulo, registro_id: registroId, texto, leido: false, por_cod: por.cod, por_nombre: por.nombre });
      await tiempoReal.publicar(session, { tipo: "aviso", aviso }, { usuarios: [Number(f.usuario_cod)] });
    }
    if (Math.random() < 0.01) await datos.ejecutar(session, q.limpiar).catch(() => {});
  };

  #seguro = async (nombre, fn) => {
    try {
      await fn();
    } catch (err) {
      if (!sinTabla(err)) Logger.error(`[turnos.notificaciones.${nombre}] ${err.message}`);
    }
  };
}
