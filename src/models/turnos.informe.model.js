import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.informe.query.js";

const conexion = (destino) => (typeof destino?.query === "function" ? destino : createConectionPG(destino));

export default class TurnosInformeModel {
  static instance;
  static getInstance() {
    if (!TurnosInformeModel.instance) TurnosInformeModel.instance = new TurnosInformeModel();
    return TurnosInformeModel.instance;
  }

  /** ajenas: puede reportar lo del turno aunque lo haya creado otra persona (solo lo creado desde `desde`, el inicio del turno). */
  marcarInforme = async (destino, modulo, incluir, usuarioCod, id, { ajenas = false, desde = new Date(0).toISOString() } = {}) =>
    (await conexion(destino).query(q.marcarInforme(modulo), [incluir ? 1 : 0, usuarioCod, id, ajenas, desde])).rowCount === 1;

  personas = async (session, cods) => (cods.length ? (await createConectionPG(session).query(q.personas, [cods])).rows : []);

  insertarInforme = async (destino, usuarioCod, ruta) => (await conexion(destino).query(q.insertInforme, [usuarioCod, ruta])).rows[0];

  listarInformes = async (session, usuarioCod) => (await createConectionPG(session).query(q.listarInformes, [usuarioCod])).rows;

  informePorId = async (session, id) => (await createConectionPG(session).query(q.informePorId, [id])).rows[0] ?? null;

  receptoresDeInforme = async (session, informeId) => (await createConectionPG(session).query(q.receptoresDeInforme, [informeId])).rows;

  informeDeEntrega = async (session, entregaId) => (await createConectionPG(session).query(q.informeDeEntrega, [entregaId])).rows[0] ?? null;
}
