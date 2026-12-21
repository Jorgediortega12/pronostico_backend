// Consultas genéricas de los registros de Entrega de turnos. Se arman a partir de la DEFINICIÓN del módulo (src/utils/turnosModulos.js):
// los nombres de tabla y de columna salen solo de ahí, nunca de lo que envía el usuario; los valores siempre van como parámetros ($n).
import { CATALOGOS } from "../utils/turnosModulos.js";

const FECHA_SQL = `'YYYY-MM-DD"T"HH24:MI:SS'`;
const NOMBRE_PERSONA = (alias) => `NULLIF(trim(concat_ws(' ', ${alias}.pnombre, ${alias}.papellido)), '')`;

const camposSelect = (m) => m.campos.map((c) => (c.tipo === "fechahora" ? `to_char(r.${c.clave}, ${FECHA_SQL}) AS ${c.clave}` : `r.${c.clave}`));
const catalogos = (m) => m.campos.filter((c) => c.tipo === "catalogo");

const desdeYJoins = (m) => `
  FROM ${m.tabla} r
  LEFT JOIN "SphaerAI_turnos_zona" z ON z.id = r.zona_id
  LEFT JOIN "SphaerAI_turnos_seccion" s ON s.id = r.seccion_id
  LEFT JOIN usu_usuario uc ON uc.cod = r.usuariocrear_id
  LEFT JOIN usu_usuario uf ON uf.cod = r.usuariofinaliza_id
  LEFT JOIN usu_usuario ur ON ur.cod = r.usuariorecibetur_id
  ${catalogos(m).map((c) => `LEFT JOIN ${CATALOGOS[c.catalogo].tabla} cat_${c.clave} ON cat_${c.clave}.id = r.${c.clave}`).join("\n  ")}`;

const seleccion = (m) => `
  SELECT r.id, ${camposSelect(m).join(", ")},
         ${catalogos(m).map((c) => `cat_${c.clave}.${CATALOGOS[c.catalogo].etiqueta} AS ${c.clave}__nombre`).join(", ")}${catalogos(m).length ? "," : ""}
         r.estado, r.informediario, r.revisado, r.prioridad_tarea, r.zona_id, r.seccion_id, z.nombre AS zona, s.nombre AS seccion,
         r.turnocrear, r.turnofinalizar,
         r.usuariocrear_id, ${NOMBRE_PERSONA("uc")} AS creador,
         r.usuariofinaliza_id, ${NOMBRE_PERSONA("uf")} AS finalizador,
         r.usuariorecibetur_id, ${NOMBRE_PERSONA("ur")} AS receptor,
         to_char(r.fechacrearinicial AT TIME ZONE 'America/Bogota', ${FECHA_SQL}) AS fechacrearinicial,
         to_char(r.fechacrearfin AT TIME ZONE 'America/Bogota', ${FECHA_SQL}) AS fechacrearfin`;

/** Lo que me dieron a mí (a mi persona o a un equipo activo mío) sobre la tarea `r`. `yo` es el marcador del parámetro con mi código. */
const concedidoAMi = (m, yo) => `EXISTS (
    SELECT 1 FROM "SphaerAI_turnos_tarea_permiso" tp
     WHERE tp.modulo = '${m.clave}' AND tp.registro_id = r.id
       AND ((tp.sujeto_tipo = 'persona' AND tp.sujeto_id = ${yo})
         OR (tp.sujeto_tipo = 'equipo' AND tp.sujeto_id IN (
               SELECT em.equipo_id FROM "SphaerAI_turnos_equipo_miembro" em JOIN "SphaerAI_turnos_equipo" e ON e.id = em.equipo_id
                WHERE em.usuario_cod = ${yo} AND e.estado = 1))))`;

/**
 * Una tarea restringida solo la ven quien la creó, quien la tiene a cargo y quienes tienen permiso (el rol 1 no pasa por aquí: lo ve todo).
 * Las tareas abiertas las ve cualquiera, como siempre. `yo` es el marcador del parámetro con mi código.
 */
export const condicionVisible = (m, yo) => `(
    NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_tarea_acceso" ta WHERE ta.modulo = '${m.clave}' AND ta.registro_id = r.id)
    OR r.usuariocrear_id = ${yo} OR r.usuariorecibetur_id = ${yo} OR ${concedidoAMi(m, yo)})`;

/**
 * Para quien no puede ver otros turnos: lo creado en su turno vigente (por nombre; null = no tiene turno iniciado), lo que creó o tiene
 * a cargo y lo que le compartieron. soloTurno: { turno, yo }.
 */
export const condicionTurno = (m, { turno, yo }, p) => {
  const delTurno = turno ? `r.turnocrear = ${p(turno)} OR ` : "";
  const quien = p(yo);
  return `(${delTurno}r.usuariocrear_id = ${quien} OR r.usuariorecibetur_id = ${quien} OR ${concedidoAMi(m, quien)})`;
};

/** El turno que la persona inició y sigue vigente. */
export const turnoIniciado = `
  SELECT detalle ->> 'turno' AS turno FROM "SphaerAI_turnos_auditoria"
   WHERE usuario_cod = $1 AND accion = 'inicio_turno' AND (detalle ->> 'vence_en')::timestamptz > now()
   ORDER BY id DESC LIMIT 1`;

const escaparLike = (t) => t.replace(/[\\%_]/g, (x) => `\\${x}`);

/**
 * Listado. f: { zonaId (número o null = "sin asignar"), estado: "1" | "2" | "todos", q, desde, hasta, filtros: {campo: valor}, limite, offset }.
 *   Zona: la del usuario más los registros sin zona (como en el original). null: solo los sin zona.
 *   "2" y "todos" incluyen solo lo resuelto en las últimas 24 h, que es lo que el listado original pretendía mostrar.
 */
export const listar = (m, f) => {
  const params = [];
  const p = (v) => {
    params.push(v);
    return `$${params.length}`;
  };
  const donde = ["r.estado <> -1"];

  if (f.areas) donde.push(condicionZona(f.areas, p));
  else {
    donde.push(condicionZona(f.zonaId, p));
    if (f.seccionId != null) donde.push(`(r.seccion_id = ${p(f.seccionId)} OR r.seccion_id IS NULL)`);
  }
  if (f.visiblePara != null) donde.push(condicionVisible(m, p(f.visiblePara)));
  if (f.soloTurno) donde.push(condicionTurno(m, f.soloTurno, p));
  if (f.turno) donde.push(`r.turnocrear = ${p(f.turno)}`);

  if (f.estado === "1") donde.push("r.estado = 1");
  else if (f.estado === "2") donde.push("(r.estado = 2 AND r.fechacrearfin >= now() - interval '24 hours')");
  else donde.push("(r.estado = 1 OR (r.estado = 2 AND r.fechacrearfin >= now() - interval '24 hours'))");

  if (f.q) {
    const patron = p(`%${escaparLike(f.q)}%`);
    const partes = m.campos
      .filter((c) => ["texto", "textoLargo", "entero", "numero", "seleccion"].includes(c.tipo))
      .map((c) => `r.${c.clave}::text ILIKE ${patron}`)
      .concat(catalogos(m).map((c) => `cat_${c.clave}.${CATALOGOS[c.catalogo].etiqueta} ILIKE ${patron}`));
    if (partes.length) donde.push(`(${partes.join(" OR ")})`);
  }
  if (m.fechaInicio && f.desde) donde.push(`r.${m.fechaInicio}::date >= ${p(f.desde)}::date`);
  if (m.fechaInicio && f.hasta) donde.push(`r.${m.fechaInicio}::date <= ${p(f.hasta)}::date`);
  for (const [clave, valor] of Object.entries(f.filtros ?? {})) donde.push(`r.${clave} = ${p(valor)}`);

  const where = `WHERE ${donde.join(" AND ")}`;
  const orden = m.fechaInicio ? `r.${m.fechaInicio} DESC NULLS LAST, r.id DESC` : "r.id DESC";
  const paramsConteo = [...params];
  const sqlFilas = `${seleccion(m)} ${desdeYJoins(m)} ${where} ORDER BY ${orden} LIMIT ${p(f.limite)} OFFSET ${p(f.offset)}`;
  const sqlConteo = `SELECT count(*)::int AS total ${desdeYJoins(m)} ${where}`;
  return { sqlFilas, params, sqlConteo, paramsConteo };
};

/**
 * Condición de zona (la del turno más los registros sin zona; null = solo los sin zona). `p` agrega un parámetro y devuelve su marcador.
 * También acepta una lista de áreas [{ zonaId, seccionId }]: cada una es «esa zona» (sección null) o «esa zona y esa sección (o sin sección)»,
 * y se suman; los registros sin zona se ven siempre, salvo que todas las áreas sean «sin asignar».
 */
export const condicionZona = (zona, p) => {
  if (!Array.isArray(zona)) return zona === null ? "r.zona_id IS NULL" : `(r.zona_id = ${p(zona)} OR r.zona_id IS NULL)`;
  const conZona = zona.filter((a) => a.zonaId !== null);
  if (conZona.length === 0) return "r.zona_id IS NULL";
  const partes = conZona.map((a) => (a.seccionId == null ? `r.zona_id = ${p(a.zonaId)}` : `(r.zona_id = ${p(a.zonaId)} AND (r.seccion_id = ${p(a.seccionId)} OR r.seccion_id IS NULL))`));
  return `(${[...partes, "r.zona_id IS NULL"].join(" OR ")})`;
};

/** "Mis tareas": pendientes de la zona que creé y nadie ha recibido, o que me transfirieron (Informe de tareas del original). */
const condicionMias = (usuarioCod, p) => {
  const yo = p(usuarioCod);
  return `((r.usuariocrear_id = ${yo} AND r.usuariorecibetur_id IS NULL) OR r.usuariorecibetur_id = ${yo})`;
};

/** Una tarea sin restricción de acceso (la ve y opera cualquiera con acceso a la zona). */
export const tareaAbierta = (m) => `NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_tarea_acceso" ta WHERE ta.modulo = '${m.clave}' AND ta.registro_id = r.id)`;

/**
 * Lo del turno: lo mío (la creé sin que nadie la recibiera, o me la transfirieron) y lo abierto que otra persona creó desde el inicio del turno
 * y nadie más tiene a cargo.
 */
const condicionDelTurno = (m, usuarioCod, desde, p) => {
  const yo = p(usuarioCod);
  return `(r.usuariorecibetur_id = ${yo} OR (r.usuariorecibetur_id IS NULL AND (r.usuariocrear_id = ${yo} OR (r.fechacrearinicial >= ${p(desde)}::timestamptz AND ${tareaAbierta(m)}))))`;
};

/**
 * Tareas ya finalizadas de la zona desde `desde` (inicio del turno): se incluyen solo como constancia en el informe y en la entrega.
 * visiblePara: solo lo que esa persona puede ver (null = todo).
 */
export const resueltasDelTurno = (m, zonaId, { desde, visiblePara = null, soloInforme = false } = {}) => {
  const { params, p } = parametros();
  const visible = visiblePara == null ? "" : ` AND ${condicionVisible(m, p(visiblePara))}`;
  const donde = `WHERE r.estado = 2 AND ${condicionZona(zonaId, p)} AND r.fechacrearfin >= ${p(desde)}::timestamptz${visible}${soloInforme ? " AND r.informediario = 1" : ""}`;
  const orden = m.fechaInicio ? `r.${m.fechaInicio} ASC NULLS LAST, r.id ASC` : "r.id ASC";
  return { sql: `${seleccion(m)} ${desdeYJoins(m)} ${donde} ORDER BY ${orden} LIMIT 500`, params };
};

const parametros = () => {
  const params = [];
  const p = (v) => {
    params.push(v);
    return `$${params.length}`;
  };
  return { params, p };
};

/**
 * opciones: { soloInforme: solo las marcadas para el informe diario, ascendente: del más antiguo al más reciente,
 *   delTurno + desde: además de lo mío, lo pendiente de la zona que otra persona CREÓ desde `desde` (el inicio del turno) y nadie tiene a cargo, si es
 *   una tarea abierta (una restringida de otra persona solo se transfiere con su propio permiso, por «compartidas conmigo»). Lo anterior al turno
 *   que sigue pendiente no entra: es historia de la zona, no lo hecho en este turno. }.
 */
export const misTareas = (m, zonaId, usuarioCod, { soloInforme = false, ascendente = false, delTurno = false, desde = null } = {}) => {
  const { params, p } = parametros();
  const quien = delTurno ? condicionDelTurno(m, usuarioCod, desde, p) : condicionMias(usuarioCod, p);
  const donde = `WHERE r.estado = 1 AND ${condicionZona(zonaId, p)} AND ${quien}${soloInforme ? " AND r.informediario = 1" : ""}`;
  const sentido = ascendente ? "ASC" : "DESC";
  const orden = m.fechaInicio ? `r.${m.fechaInicio} ${sentido} NULLS LAST, r.id ${sentido}` : `r.id ${sentido}`;
  return { sql: `${seleccion(m)} ${desdeYJoins(m)} ${donde} ORDER BY ${orden} LIMIT 500`, params };
};

/**
 * Pendientes (n) y total de la zona por módulo (los números de los menús). El total es lo mismo que muestra el listado con estado «Todos»:
 * pendientes más lo resuelto en las últimas 24 h. Una sola consulta para todos los módulos.
 */
export const pendientesPorModulo = (modulos, zonaId, visiblePara = null, soloTurno = null) => {
  const { params, p } = parametros();
  const zona = condicionZona(zonaId, p);
  const yo = visiblePara == null ? null : p(visiblePara);
  const partes = modulos.map((m) => `SELECT '${m.clave}' AS modulo, count(*) FILTER (WHERE r.estado = 1)::int AS n, count(*)::int AS total FROM ${m.tabla} r WHERE (r.estado = 1 OR (r.estado = 2 AND r.fechacrearfin >= now() - interval '24 hours')) AND ${zona}${yo === null ? "" : ` AND ${condicionVisible(m, yo)}`}${soloTurno ? ` AND ${condicionTurno(m, soloTurno, p)}` : ""}`);
  return { sql: partes.join(" UNION ALL "), params };
};

/** Marca como revisada una tarea que nadie ha revisado todavía (como ActualizarRevisarTarea del original). */
export const revisarUna = (m) => `
  UPDATE ${m.tabla} SET revisado = 1, usuariorevisado_id = $1
   WHERE id = $2 AND revisado IS NULL AND usuariorevisado_id IS NULL AND estado = 1 RETURNING id`;

/** Marca como revisadas todas mis tareas pendientes sin revisar ("Marcar tareas como revisadas"). */
export const revisarMias = (m, zonaId, usuarioCod) => {
  const { params, p } = parametros();
  const yo = p(usuarioCod);
  const sql = `
    UPDATE ${m.tabla} r SET revisado = 1, usuariorevisado_id = ${yo}
     WHERE r.estado = 1 AND r.revisado IS NULL AND ${condicionZona(zonaId, p)}
       AND ((r.usuariocrear_id = ${yo} AND r.usuariorecibetur_id IS NULL) OR r.usuariorecibetur_id = ${yo}) RETURNING r.id`;
  return { sql, params };
};

/**
 * Tareas que me transfirieron y todavía no he revisado, de cualquier zona (como los Count* del original, que no filtraban por zona):
 * mientras existan no se puede cerrar sesión. Una fila por módulo con su cantidad.
 */
export const porRevisarRecibidas = (modulos, usuarioCod) => {
  const partes = modulos.map(
    (m) => `SELECT '${m.clave}' AS modulo, count(*)::int AS n FROM ${m.tabla} r
      WHERE r.estado = 1 AND r.revisado IS NULL AND r.usuariorevisado_id IS NULL AND r.usuariorecibetur_id = $1`,
  );
  return { sql: partes.join(" UNION ALL "), params: [usuarioCod] };
};

/** Marca como revisadas todas las que me transfirieron, de cualquier zona ("Marcar todas como revisadas" al cerrar sesión). */
export const revisarRecibidas = (m) => `
  UPDATE ${m.tabla} SET revisado = 1, usuariorevisado_id = $1
   WHERE estado = 1 AND revisado IS NULL AND usuariorevisado_id IS NULL AND usuariorecibetur_id = $1 RETURNING id`;

/** Pendiente, restringida, con algún permiso para mí y que no creé ni tengo a cargo: lo que me compartieron para ayudar. `yo` es el marcador de mi código. */
const compartidaAMi = (m, yo) => `r.estado = 1
    AND EXISTS (SELECT 1 FROM "SphaerAI_turnos_tarea_acceso" ta WHERE ta.modulo = '${m.clave}' AND ta.registro_id = r.id)
    AND ${concedidoAMi(m, yo)}
    AND r.usuariocrear_id IS DISTINCT FROM ${yo} AND r.usuariorecibetur_id IS DISTINCT FROM ${yo}`;

/** Todavía no la he visto ni marcado como revisada (la marca es por persona: lo que otra persona revise no cuenta para mí). */
const sinRevisionMia = (m, yo) => `NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_tarea_revision" tr WHERE tr.usuario_cod = ${yo} AND tr.modulo = '${m.clave}' AND tr.registro_id = r.id)`;

/** Revisión por persona de las tareas compartidas (quien ayuda en una tarea también debe revisarla antes de cerrar sesión). */
export const existeTablaRevision = `SELECT to_regclass('"SphaerAI_turnos_tarea_revision"') IS NOT NULL AS existe`;
export const crearTablaRevision = `
  CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_tarea_revision" (
    usuario_cod BIGINT NOT NULL REFERENCES usu_usuario(cod),
    modulo      VARCHAR(50) NOT NULL,
    registro_id INTEGER NOT NULL,
    revisada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_cod, modulo, registro_id)
  )`;

/** Compartidas conmigo que aún no he revisado: una fila por módulo (se suman a las recibidas al cerrar sesión). */
export const porRevisarCompartidas = (modulos, usuarioCod) => ({
  sql: modulos
    .map((m) => `SELECT '${m.clave}' AS modulo, count(*)::int AS n FROM ${m.tabla} r WHERE ${compartidaAMi(m, "$1")} AND ${sinRevisionMia(m, "$1")}`)
    .join(" UNION ALL "),
  params: [usuarioCod],
});

/** Marca como revisadas (para mí) todas las compartidas conmigo. */
export const revisarCompartidas = (m) => `
  INSERT INTO "SphaerAI_turnos_tarea_revision" (usuario_cod, modulo, registro_id)
  SELECT $1, '${m.clave}', r.id FROM ${m.tabla} r WHERE ${compartidaAMi(m, "$1")} AND ${sinRevisionMia(m, "$1")}
  ON CONFLICT DO NOTHING RETURNING registro_id`;

/** Marca como revisada (para mí) una tarea compartida conmigo; no hace nada si no lo es o ya la había revisado. */
export const revisarUnaCompartida = (m) => `
  INSERT INTO "SphaerAI_turnos_tarea_revision" (usuario_cod, modulo, registro_id)
  SELECT $1, '${m.clave}', r.id FROM ${m.tabla} r WHERE r.id = $2 AND ${compartidaAMi(m, "$1")} AND ${sinRevisionMia(m, "$1")}
  ON CONFLICT DO NOTHING RETURNING registro_id`;

/** Pendientes restringidas que me compartieron (no las creé ni las tengo a cargo) y que me dieron algún permiso. */
export const compartidasConmigo = (m, usuarioCod) => {
  const { params, p } = parametros();
  const yo = p(usuarioCod);
  const donde = `WHERE ${compartidaAMi(m, yo)}`;
  const orden = m.fechaInicio ? `r.${m.fechaInicio} DESC NULLS LAST, r.id DESC` : "r.id DESC";
  return { sql: `${seleccion(m)}, ${sinRevisionMia(m, yo)} AS compartida_por_revisar ${desdeYJoins(m)} ${donde} ORDER BY ${orden} LIMIT 500`, params };
};

export const obtener = (m) => `${seleccion(m)} ${desdeYJoins(m)} WHERE r.id = $1`;

/** Alta. columnas: { columna: valor } (ya validadas); fechacrearinicial siempre se fija aquí. */
/** El último registro (no anulado) que creó esa persona en el módulo, de una zona que hoy tiene en su alcance o sin zona. $1 = persona, $2 = zonas. */
export const ultimoCreadoPor = (m) => `SELECT id FROM ${m.tabla} WHERE usuariocrear_id = $1 AND estado <> -1 AND (zona_id IS NULL OR zona_id = ANY($2::int[])) ORDER BY id DESC LIMIT 1`;

export const insertar = (m, columnas) => {
  const claves = Object.keys(columnas);
  const marcas = claves.map((_, i) => `$${i + 1}`);
  return {
    sql: `INSERT INTO ${m.tabla} (${claves.join(", ")}, fechacrearinicial${columnas.estado === 2 ? ", fechacrearfin" : ""})
          VALUES (${marcas.join(", ")}, now()${columnas.estado === 2 ? ", now()" : ""}) RETURNING id`,
    params: claves.map((k) => columnas[k]),
  };
};

/** Edición: solo registros pendientes (estado = 1). Si no se actualiza ninguna fila, el registro no existe o ya no está pendiente. */
export const actualizar = (m, columnas) => {
  const claves = Object.keys(columnas);
  return {
    sql: `UPDATE ${m.tabla} SET ${claves.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${claves.length + 1} AND estado = 1 RETURNING id`,
    params: (id) => [...claves.map((k) => columnas[k]), id],
  };
};

export const finalizar = (m) => `
  UPDATE ${m.tabla}
     SET estado = 2, ${m.fechaFin} = $1, usuariofinaliza_id = $2, turnofinalizar = $3, fechacrearfin = now()
   WHERE id = $4 AND estado = 1 RETURNING id`;

export const cambiarEstado = (m) => `UPDATE ${m.tabla} SET estado = $1 WHERE id = $2 AND estado <> $1 AND estado <> -1 RETURNING id`;
export const habilitar = (m) => `UPDATE ${m.tabla} SET estado = 1 WHERE id = $1 AND estado <> 1 RETURNING id`;
export const anular = (m) => `UPDATE ${m.tabla} SET estado = -1 WHERE id = $1 AND estado <> -1 RETURNING id`;

/** Opciones de un catálogo para los selectores del formulario y de los filtros. */
export const catalogo = (clave) => `SELECT id, ${CATALOGOS[clave].etiqueta} AS nombre FROM ${CATALOGOS[clave].tabla} ORDER BY id`;

export const regionesSecciones = `SELECT region_id, seccion_id FROM "SphaerAI_turnos_region_seccion"`;

/** Secciones activas (zona incluida), para las selecciones "de secciones". */
export const secciones = () => `SELECT id, nombre FROM "SphaerAI_turnos_seccion" WHERE estado = 1 ORDER BY id`;

/** Parámetros activos del tipo $1 y de sus variantes con número ("Prioridad", "Prioridad1", "Prioridad2"…). */
export const parametrosDeTipo = () => `
  SELECT tipo, nombre, valor FROM "SphaerAI_turnos_parametro"
   WHERE estado = 1 AND (tipo = $1 OR tipo ~ ('^' || $1 || '[0-9]+$')) ORDER BY id`;

export const existeEnCatalogo = (catalogo) => `SELECT 1 FROM ${CATALOGOS[catalogo].tabla} WHERE id = $1`;

export const sugerencias = (m, campo) => `
  SELECT DISTINCT ${campo} AS valor FROM ${m.tabla}
   WHERE ${campo} IS NOT NULL AND ${campo} <> '' AND estado <> -1 ORDER BY 1 LIMIT 200`;

export const resumenPendientes = (m) => `
  SELECT count(*)::int AS pendientes FROM ${m.tabla} r
   WHERE r.estado = 1 AND (r.zona_id = $1 OR r.zona_id IS NULL)`;
