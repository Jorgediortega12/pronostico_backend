import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.consultas.query.js";

export default class TurnosConsultasModel {
  static instance;
  static getInstance() {
    if (!TurnosConsultasModel.instance) TurnosConsultasModel.instance = new TurnosConsultasModel();
    return TurnosConsultasModel.instance;
  }

  /**
   * Una página de tareas de todos los módulos pedidos y cuántas hay en toda la búsqueda (contadas hasta TOPE_TOTAL: si hay más, `exacto` es false).
   * La página y el total se piden a la vez.
   */
  consultar = async (session, filtros) => {
    const { sqlPagina, paramsPagina, sqlTotal, paramsTotal } = q.consultar(filtros);
    const conexion = createConectionPG(session);
    const [pagina, conteo] = await Promise.all([conexion.query(sqlPagina, paramsPagina), conexion.query(sqlTotal, paramsTotal)]);
    const contado = conteo.rows[0]?.total ?? 0;
    return { filas: pagina.rows, total: Math.min(contado, q.TOPE_TOTAL), exacto: contado <= q.TOPE_TOTAL };
  };
}
