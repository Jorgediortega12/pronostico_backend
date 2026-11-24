import { createConectionPG } from "../helpers/connections.js";

// Acceso a datos de la Administración COR. `destino` es la sesión de la empresa o una conexión dentro de una transacción
// (ver TurnosModel.transaccion). Las sentencias salen de src/querys/turnos.admin.query.js.
const conexion = (destino) => (typeof destino?.query === "function" ? destino : createConectionPG(destino));

export default class TurnosAdminModel {
  static instance;
  static getInstance() {
    if (!TurnosAdminModel.instance) TurnosAdminModel.instance = new TurnosAdminModel();
    return TurnosAdminModel.instance;
  }

  filas = async (destino, sql, params = []) => (await conexion(destino).query(sql, params)).rows;

  una = async (destino, sql, params = []) => (await conexion(destino).query(sql, params)).rows[0] ?? null;

  /** Cantidad de filas afectadas. */
  ejecutar = async (destino, sql, params = []) => (await conexion(destino).query(sql, params)).rowCount;
}
