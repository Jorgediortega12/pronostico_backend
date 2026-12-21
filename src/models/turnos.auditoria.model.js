import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.auditoria.query.js";

export default class TurnosAuditoriaModel {
  static instance;
  static getInstance() {
    if (!TurnosAuditoriaModel.instance) TurnosAuditoriaModel.instance = new TurnosAuditoriaModel();
    return TurnosAuditoriaModel.instance;
  }

  /** Una página de acciones (lo más reciente primero) y cuántas hay con esos filtros. */
  listar = async (session, filtros, pagina) => {
    const conexion = createConectionPG(session);
    const lista = q.listar(filtros, pagina);
    const conteo = q.contar(filtros);
    const [filas, total] = await Promise.all([conexion.query(lista.sql, lista.params), conexion.query(conteo.sql, conteo.params)]);
    return { filas: filas.rows, total: total.rows[0]?.total ?? 0 };
  };

  usuarios = async (session) => (await createConectionPG(session).query(q.usuarios)).rows;

  personas = async (session, cods) => (cods.length ? (await createConectionPG(session).query(q.personas, [cods])).rows : []);

  /** Nombres para traducir los números guardados en el detalle (incluye lo inactivo: la auditoría habla del pasado). */
  nombres = async (session) => {
    const conexion = createConectionPG(session);
    const [zonas, secciones, strs] = await Promise.all([conexion.query(q.zonas), conexion.query(q.secciones), conexion.query(q.strs)]);
    const mapa = (r) => new Map(r.rows.map((x) => [Number(x.id), x.nombre]));
    return { zonas: mapa(zonas), secciones: mapa(secciones), strs: mapa(strs) };
  };

  dueniosDeRegistros = async (session, modulo, ids) => (await createConectionPG(session).query(q.dueniosDeRegistros(modulo), [ids])).rows;

  registrosExistentes = async (session, modulo, ids) => (await createConectionPG(session).query(q.registrosExistentes(modulo), [ids])).rows;
}
