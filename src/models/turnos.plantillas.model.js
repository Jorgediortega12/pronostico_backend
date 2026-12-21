import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.plantillas.query.js";

// Acceso a datos de las plantillas. `destino` es la sesión de la empresa o una conexión dentro de una transacción (ver TurnosModel.transaccion).
const conexion = (destino) => (typeof destino?.query === "function" ? destino : createConectionPG(destino));
const SIN_TABLA = "42P01";
/** Otra petición creó la tabla o el índice al mismo tiempo. */
const YA_CREADO = new Set(["23505", "42P07"]);

export default class TurnosPlantillasModel {
  static instance;
  static getInstance() {
    if (!TurnosPlantillasModel.instance) TurnosPlantillasModel.instance = new TurnosPlantillasModel();
    return TurnosPlantillasModel.instance;
  }

  listar = async (session, modulo, usuarioCod) => {
    try {
      return (await createConectionPG(session).query(q.listar, [modulo, usuarioCod])).rows;
    } catch (err) {
      if (err?.code === SIN_TABLA) return []; // nadie ha guardado una plantilla todavía
      throw err;
    }
  };

  obtener = async (session, modulo, id) => {
    try {
      return (await createConectionPG(session).query(q.obtener, [modulo, id])).rows[0] ?? null;
    } catch (err) {
      if (err?.code === SIN_TABLA) return null;
      throw err;
    }
  };

  /**
   * Crea la tabla si falta (se llama antes de la transacción que guarda la primera plantilla). Con la tabla ya creada no se ejecuta DDL:
   * pediría ser su dueño aunque no haya nada que cambiar.
   */
  asegurarTabla = async (session) => {
    const con = createConectionPG(session);
    if ((await con.query(q.existeTabla)).rows[0].existe) return;
    for (const sql of [q.asegurarTabla, q.asegurarIndice]) {
      try {
        await con.query(sql);
      } catch (err) {
        if (!YA_CREADO.has(err?.code)) throw err;
      }
    }
  };

  insertar = async (destino, { modulo, usuarioCod, nombre, campos, compartida }) => {
    const { rows } = await conexion(destino).query(q.insertar, [modulo, usuarioCod, nombre, JSON.stringify(campos), compartida]);
    return rows[0].id;
  };

  /** true si se actualizó (la plantilla todavía existía). */
  actualizar = async (destino, id, { nombre, campos, compartida }) =>
    (await conexion(destino).query(q.actualizar, [id, nombre, JSON.stringify(campos), compartida])).rowCount === 1;

  eliminar = async (destino, id) => (await conexion(destino).query(q.eliminar, [id])).rowCount === 1;
}
