import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.registros.query.js";
import { claveEmpresa } from "../utils/turnosArchivos.js";

// Acceso a datos de los registros. `destino` es la sesión de la empresa o una conexión dentro de una transacción (ver TurnosModel.transaccion).
const conexion = (destino) => (typeof destino?.query === "function" ? destino : createConectionPG(destino));

export default class TurnosRegistrosModel {
  static instance;
  static getInstance() {
    if (!TurnosRegistrosModel.instance) TurnosRegistrosModel.instance = new TurnosRegistrosModel();
    return TurnosRegistrosModel.instance;
  }

  listar = async (session, modulo, filtros) => {
    const { sqlFilas, params, sqlConteo, paramsConteo } = q.listar(modulo, filtros);
    const con = createConectionPG(session);
    const [filas, conteo] = await Promise.all([con.query(sqlFilas, params), con.query(sqlConteo, paramsConteo)]);
    return { filas: filas.rows, total: conteo.rows[0].total };
  };

  obtener = async (destino, modulo, id) => {
    const { rows } = await conexion(destino).query(q.obtener(modulo), [id]);
    return rows[0] ?? null;
  };

  /** Id del último registro que creó esa persona en esas zonas (o sin zona), o null. */
  ultimoCreadoPor = async (session, modulo, usuarioCod, zonas) => {
    const { rows } = await createConectionPG(session).query(q.ultimoCreadoPor(modulo), [usuarioCod, zonas]);
    return rows[0]?.id ?? null;
  };

  insertar = async (destino, modulo, columnas) => {
    const { sql, params } = q.insertar(modulo, columnas);
    const { rows } = await conexion(destino).query(sql, params);
    return rows[0].id;
  };

  /** Bloquea la fila hasta que termine la transacción: dos ediciones a la vez se turnan en vez de pisarse. */
  bloquear = async (destino, modulo, id) => {
    await conexion(destino).query(`SELECT id FROM ${modulo.tabla} WHERE id = $1 FOR UPDATE`, [id]);
  };

  /** true si se actualizó (existía y estaba pendiente). */
  actualizar = async (destino, modulo, id, columnas) => {
    if (Object.keys(columnas).length === 0) return true;
    const { sql, params } = q.actualizar(modulo, columnas);
    const { rowCount } = await conexion(destino).query(sql, params(id));
    return rowCount === 1;
  };

  finalizar = async (destino, modulo, id, { fechaFin, usuarioCod, turno }) => {
    const { rowCount } = await conexion(destino).query(q.finalizar(modulo), [fechaFin, usuarioCod, turno, id]);
    return rowCount === 1;
  };

  anular = async (destino, modulo, id) => (await conexion(destino).query(q.anular(modulo), [id])).rowCount === 1;
  habilitar = async (destino, modulo, id) => (await conexion(destino).query(q.habilitar(modulo), [id])).rowCount === 1;

  existeEnCatalogo = async (destino, catalogo, id) => (await conexion(destino).query(q.existeEnCatalogo(catalogo), [id])).rowCount === 1;

  catalogo = async (session, clave) => (await createConectionPG(session).query(q.catalogo(clave))).rows;

  /** [{ region_id, seccion_id }]: dónde se ofrece cada región. Sin la tabla (nadie la configuró) = vacío. */
  regionesSecciones = async (session) => {
    try {
      return (await createConectionPG(session).query(q.regionesSecciones)).rows;
    } catch (err) {
      if (err?.code === "42P01") return [];
      throw err;
    }
  };

  misTareas = async (session, modulo, zonaId, usuarioCod, opciones = {}) => {
    const { sql, params } = q.misTareas(modulo, zonaId, usuarioCod, opciones);
    return (await createConectionPG(session).query(sql, params)).rows;
  };

  /** Finalizadas de la zona desde `desde` (constancia del turno). */
  resueltasDelTurno = async (session, modulo, zonaId, opciones) => {
    const { sql, params } = q.resueltasDelTurno(modulo, zonaId, opciones);
    return (await createConectionPG(session).query(sql, params)).rows;
  };

  /** Crea la tabla de revisión por persona la primera vez que se usa la empresa en este proceso (no depende de un script aparte). */
  #revisionLista = new Set();
  asegurarRevision = async (session) => {
    const clave = claveEmpresa(session);
    if (this.#revisionLista.has(clave)) return;
    const con = createConectionPG(session);
    if (!(await con.query(q.existeTablaRevision)).rows[0].existe) await con.query(q.crearTablaRevision);
    this.#revisionLista.add(clave);
  };

  compartidasConmigo = async (session, modulo, usuarioCod) => {
    await this.asegurarRevision(session);
    const { sql, params } = q.compartidasConmigo(modulo, usuarioCod);
    return (await createConectionPG(session).query(sql, params)).rows;
  };

  /** { pendientes: { clave: cantidad }, totales: { clave: cantidad } } de la zona (visiblePara: solo las tareas que esa persona puede ver; null = todas). */
  turnoIniciado = async (session, usuarioCod) => (await createConectionPG(session).query(q.turnoIniciado, [usuarioCod])).rows[0]?.turno ?? null;

  pendientesPorModulo = async (session, modulos, zonaId, visiblePara = null, soloTurno = null) => {
    const { sql, params } = q.pendientesPorModulo(modulos, zonaId, visiblePara, soloTurno);
    const { rows } = await createConectionPG(session).query(sql, params);
    return { pendientes: Object.fromEntries(rows.map((r) => [r.modulo, r.n])), totales: Object.fromEntries(rows.map((r) => [r.modulo, r.total])) };
  };

  revisarUna = async (destino, modulo, id, usuarioCod) => (await conexion(destino).query(q.revisarUna(modulo), [usuarioCod, id])).rowCount === 1;

  /** Cantidad de tareas que pasaron a revisadas. */
  revisarMias = async (destino, modulo, zonaId, usuarioCod) => {
    const { sql, params } = q.revisarMias(modulo, zonaId, usuarioCod);
    return (await conexion(destino).query(sql, params)).rowCount;
  };

  /** { clave de módulo: cantidad } de las tareas recibidas que aún no reviso (todas las zonas). */
  porRevisarRecibidas = async (session, modulos, usuarioCod) => {
    await this.asegurarRevision(session);
    const recibidas = q.porRevisarRecibidas(modulos, usuarioCod);
    const compartidas = q.porRevisarCompartidas(modulos, usuarioCod);
    const con = createConectionPG(session);
    const [a, b] = await Promise.all([con.query(recibidas.sql, recibidas.params), con.query(compartidas.sql, compartidas.params)]);
    const suma = {};
    for (const r of [...a.rows, ...b.rows]) suma[r.modulo] = (suma[r.modulo] ?? 0) + r.n;
    return suma;
  };

  /** Cantidad de tareas compartidas conmigo que pasaron a revisadas (para mí). Requiere asegurarRevision antes. */
  revisarCompartidas = async (destino, modulo, usuarioCod) => (await conexion(destino).query(q.revisarCompartidas(modulo), [usuarioCod])).rowCount;

  /** true si la tarea es una compartida conmigo y quedó revisada ahora. Requiere asegurarRevision antes. */
  revisarUnaCompartida = async (destino, modulo, id, usuarioCod) => (await conexion(destino).query(q.revisarUnaCompartida(modulo), [usuarioCod, id])).rowCount === 1;

  /** Cantidad de tareas recibidas que pasaron a revisadas (todas las zonas). */
  revisarRecibidas = async (destino, modulo, usuarioCod) => (await conexion(destino).query(q.revisarRecibidas(modulo), [usuarioCod])).rowCount;

  secciones = async (session) => (await createConectionPG(session).query(q.secciones())).rows;

  parametrosDeTipo = async (session, tipo) => (await createConectionPG(session).query(q.parametrosDeTipo(), [tipo])).rows;

  sugerencias = async (session, modulo, campo) => {
    const { rows } = await createConectionPG(session).query(q.sugerencias(modulo, campo));
    return rows.map((r) => r.valor);
  };

  pendientes = async (session, modulo, zonaId) => {
    const { rows } = await createConectionPG(session).query(q.resumenPendientes(modulo), [zonaId]);
    return rows[0].pendientes;
  };
}
