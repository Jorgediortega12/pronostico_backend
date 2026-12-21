import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.graficos.query.js";

export default class TurnosGraficosModel {
  static instance;
  static getInstance() {
    if (!TurnosGraficosModel.instance) TurnosGraficosModel.instance = new TurnosGraficosModel();
    return TurnosGraficosModel.instance;
  }

  /** Conteos de registros y de entregas, pedidos a la vez. Sin módulos o sin filtros de entregas, esa parte no se consulta. */
  consultar = async (session, filtros, filtrosEntregas) => {
    const conexion = createConectionPG(session);
    const pedir = async (consulta) => (consulta ? (await conexion.query(consulta.sql, consulta.params)).rows : []);
    const [registros, entregas] = await Promise.all([
      pedir(filtros.modulos.length ? q.registros(filtros) : null),
      pedir(filtrosEntregas ? q.entregas(filtrosEntregas) : null),
    ]);
    return { registros, entregas };
  };
}
