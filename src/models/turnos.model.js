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

  /** Ejecuta fn(con) dentro de una transacción: confirma si termina bien, deshace todo si lanza un error. */
  transaccion = async (session, fn) => {
    const con = createConectionPG(session);
    await con.connect();
    try {
      await con.query("BEGIN");
      const resultado = await fn(con);
      await con.query("COMMIT");
      return resultado;
    } catch (err) {
      try {
        await con.query("ROLLBACK");
      } catch {
        /* la conexión ya estaba caída: nada que deshacer */
      }
      throw err;
    } finally {
      await con.end();
    }
  };

  /** `destino` es la sesión de la empresa o una conexión de una transacción abierta (para auditar en la misma transacción). */
  insertAuditoria = async (destino, { usuarioCod, rolId, accion, modulo = null, registroId = null, entregaId = null, detalle = null }) => {
    const con = typeof destino?.query === "function" ? destino : createConectionPG(destino);
    const { rows } = await con.query(q.insertAuditoria, [
      usuarioCod, rolId, accion, modulo, registroId, entregaId, detalle === null ? null : JSON.stringify(detalle),
    ]);
    return rows[0];
  };

  getTurnos = async (session) => {
    const { rows } = await createConectionPG(session).query(q.getTurnos);
    return rows;
  };
}
