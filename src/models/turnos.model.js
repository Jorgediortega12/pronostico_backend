import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.query.js";

export default class TurnosModel {
  static instance;
  static getInstance() {
    if (!TurnosModel.instance) TurnosModel.instance = new TurnosModel();
    return TurnosModel.instance;
  }

  getUsuarioModulo = async (session, usuarioCod) => {
    const { rows } = await createConectionPG(session).query(q.getUsuarioModulo, [usuarioCod]);
    return rows[0] ?? null;
  };

  getAsignaciones = async (session, usuarioCod) => {
    const { rows } = await createConectionPG(session).query(q.getAsignaciones, [usuarioCod]);
    return rows;
  };

  /** Zonas activas con sus secciones activas: [{id, nombre, secciones: [{id, nombre}]}] */
  getZonasConSecciones = async (session) => {
    const con = createConectionPG(session);
    const [zonas, secciones] = await Promise.all([con.query(q.getZonas), con.query(q.getSecciones)]);
    return zonas.rows.map((z) => ({
      id: z.id,
      nombre: z.nombre,
      secciones: secciones.rows.filter((s) => s.zona_id === z.id).map((s) => ({ id: s.id, nombre: s.nombre })),
    }));
  };

  insertAuditoria = async (session, { usuarioCod, rolId, accion, modulo = null, registroId = null, entregaId = null, detalle = null }) => {
    const { rows } = await createConectionPG(session).query(q.insertAuditoria, [
      usuarioCod, rolId, accion, modulo, registroId, entregaId, detalle === null ? null : JSON.stringify(detalle),
    ]);
    return rows[0];
  };

  getTurnos = async (session) => {
    const { rows } = await createConectionPG(session).query(q.getTurnos);
    return rows;
  };
}
