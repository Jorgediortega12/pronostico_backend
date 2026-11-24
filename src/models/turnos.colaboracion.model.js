import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.colaboracion.query.js";

// Acceso a datos de la colaboración por tarea. `destino` es la sesión de la empresa o una conexión dentro de una transacción
// (ver TurnosModel.transaccion). Las sentencias salen de src/querys/turnos.colaboracion.query.js.
const conexion = (destino) => (typeof destino?.query === "function" ? destino : createConectionPG(destino));

export default class TurnosColaboracionModel {
  static instance;
  static getInstance() {
    if (!TurnosColaboracionModel.instance) TurnosColaboracionModel.instance = new TurnosColaboracionModel();
    return TurnosColaboracionModel.instance;
  }

  filas = async (destino, sql, params = []) => (await conexion(destino).query(sql, params)).rows;
  una = async (destino, sql, params = []) => (await conexion(destino).query(sql, params)).rows[0] ?? null;
  ejecutar = async (destino, sql, params = []) => (await conexion(destino).query(sql, params)).rowCount;

  /**
   * Para un conjunto de tareas de un módulo: cuáles son restringidas y qué me dieron a mí en ellas.
   * Devuelve Map(id -> { restringida, concedidos: [permisos[]] }). Dos consultas, sin importar cuántas tareas sean.
   */
  accesoDe = async (destino, modulo, ids, usuarioCod) => {
    const mapa = new Map(ids.map((id) => [Number(id), { restringida: false, concedidos: [] }]));
    if (ids.length === 0) return mapa;
    const [restringidas, concedidos] = await Promise.all([
      this.filas(destino, q.restringidas, [modulo, ids]),
      this.filas(destino, q.concedidosAMi, [modulo, ids, usuarioCod]),
    ]);
    for (const r of restringidas) mapa.get(Number(r.registro_id)).restringida = true;
    for (const c of concedidos) mapa.get(Number(c.registro_id)).concedidos.push(c.permisos);
    return mapa;
  };

  /** Map(id -> { id (de la auditoría: es la «versión» de la tarea), fecha, accion, usuario: { cod, nombre } }) con la última modificación de cada tarea. */
  ultimaModificacion = async (destino, modulo, ids, acciones) => {
    if (ids.length === 0) return new Map();
    const filas = await this.filas(destino, q.ultimaModificacion, [modulo, ids, acciones]);
    return new Map(filas.map((f) => [Number(f.registro_id), { id: Number(f.id), fecha: f.fecha, accion: f.accion, usuario: f.usuario_cod == null ? null : { cod: Number(f.usuario_cod), nombre: f.usuario_nombre } }]));
  };
}
