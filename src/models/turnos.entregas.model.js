import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.entregas.query.js";
import { claveEmpresa } from "../utils/turnosArchivos.js";

// `destino` es la sesión de la empresa o una conexión dentro de una transacción (ver TurnosModel.transaccion).
const conexion = (destino) => (typeof destino?.query === "function" ? destino : createConectionPG(destino));

export default class TurnosEntregasModel {
  static instance;
  static getInstance() {
    if (!TurnosEntregasModel.instance) TurnosEntregasModel.instance = new TurnosEntregasModel();
    return TurnosEntregasModel.instance;
  }

  /**
   * Agrega las columnas de recepción (13_recepcion.sql) la primera vez que se usa la empresa en este proceso, para que desplegar el
   * backend no dependa de haber corrido el script. Idempotente; un fallo (sin permisos) se deja pasar y se vuelve a intentar luego.
   */
  #listas = new Set();
  asegurarRecepcion = async (session) => {
    const clave = claveEmpresa(session);
    if (this.#listas.has(clave)) return;
    const con = createConectionPG(session);
    const { rows } = await con.query(q.columnasRecepcion);
    if (rows.length < 2) for (const sql of q.asegurarRecepcion) await con.query(sql);
    this.#listas.add(clave);
  };

  destinatarios = async (session, rolId, usuarioCod) => (await createConectionPG(session).query(q.destinatarios, [rolId, usuarioCod])).rows;

  listar = async (session, tipo, usuarioCod) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.listarEntregas(tipo === "enviadas" ? "usuario_entrega" : "usuario_recibe"), [usuarioCod])).rows;
  };

  listarDeZonas = async (session, zonaIds) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.listarEntregasDeZonas, [zonaIds])).rows;
  };

  obtener = async (session, id, usuarioCod, { todas = false, zonaIds = [] } = {}) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.obtenerEntrega, [id, usuarioCod, todas, zonaIds])).rows[0] ?? null;
  };

  /** Liga el informe diario generado al transferir a cada entrega de esa transferencia. */
  vincularInforme = async (session, informeId, entregaIds) => {
    await this.asegurarRecepcion(session);
    await createConectionPG(session).query(q.vincularInforme, [informeId, entregaIds]);
  };

  /** Marca la entrega como recibida por quien la recibe. null si no es suya o ya la había confirmado. */
  confirmarRecepcion = async (session, entregaId, usuarioCod) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.confirmarRecepcion, [entregaId, usuarioCod])).rows[0] ?? null;
  };

  porConfirmar = async (session, usuarioCod) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.porConfirmar, [usuarioCod])).rows;
  };

  entregasRevisadas = async (session, modulos, usuarioCod) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.entregasRevisadas(modulos), [usuarioCod])).rows.map((r) => r.id);
  };

  estadoDeEntrega = async (session, entregaId) => {
    await this.asegurarRecepcion(session);
    return (await createConectionPG(session).query(q.estadoDeEntrega, [entregaId])).rows[0] ?? null;
  };

  detalle = async (session, entregaId) => (await createConectionPG(session).query(q.detalleDeEntrega, [entregaId])).rows;

  asignacionesDe = async (session, cods) => (await createConectionPG(session).query(q.asignacionesDe, [cods])).rows;

  /** Reserva el siguiente número de entrega (dentro de la transacción; se libera al terminarla). */
  siguienteNumero = async (con) => {
    await con.query(q.bloquearNumeracion);
    return Number((await con.query(q.siguienteNumero)).rows[0].numero);
  };

  insertarEntrega = async (con, { numero, turno, zonaId, seccionId, entrega, recibe, nota }) =>
    (await con.query(q.insertEntrega, [numero, turno, zonaId, seccionId, entrega, recibe, nota])).rows[0];

  insertarDetalle = async (con, entregaId, modulo, registroId, prioridad) => {
    await con.query(q.insertDetalle, [entregaId, modulo, registroId, prioridad]);
  };

  /** Prioridad de la tarea si se transfirió; null si ya no estaba a cargo de quien entrega o no estaba pendiente. */
  transferirTarea = async (con, modulo, { entrega, recibe, entregaId, id, ajena = false, delTurno = false, desde = new Date(0).toISOString() }) => {
    const { rows } = await con.query(q.transferirTarea(modulo), [entrega, recibe, entregaId, id, ajena, delTurno, desde]);
    return rows.length === 1 ? rows[0].prioridad_tarea : null;
  };
}
