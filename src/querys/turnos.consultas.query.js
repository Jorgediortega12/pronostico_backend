// Consulta global de tareas de Entrega de turnos: busca en TODOS los módulos de registro a la vez, sin límite de 24 h, con filtros y paginación.
// Igual que el resto de consultas de turnos, los nombres de tabla y columna salen solo de la DEFINICIÓN de cada módulo (utils/turnosModulos.js);
// lo que envía la persona va siempre como parámetro ($n). Una sola consulta (UNION ALL) trae la página y el total.
import { CATALOGOS } from "../utils/turnosModulos.js";
import { condicionZona } from "./turnos.registros.query.js";

const FECHA_SQL = `'YYYY-MM-DD"T"HH24:MI:SS'`;
const escaparLike = (t) => t.replace(/[\\%_]/g, (x) => `\\${x}`);
const NOMBRE = (alias) => `NULLIF(trim(concat_ws(' ', ${alias}.pnombre, ${alias}.papellido)), '')`;
const NOMBRE_COMPLETO = (alias) => `concat_ws(' ', ${alias}.pnombre, ${alias}.snombre, ${alias}.papellido, ${alias}.sapellido)`;

// Visibilidad por tarea, escrita con subconsultas que se resuelven UNA vez y se comparan por hash (IN / NOT IN), no con un EXISTS por fila: en una
// búsqueda que recorre miles de tareas la diferencia es de segundos. Mismas reglas que condicionVisible y condicionTurno del listado.
const PERMISO_MIO = (m, yo) => `r.id IN (
        SELECT tp.registro_id FROM "SphaerAI_turnos_tarea_permiso" tp
         WHERE tp.modulo = '${m.clave}'
           AND ((tp.sujeto_tipo = 'persona' AND tp.sujeto_id = ${yo})
             OR (tp.sujeto_tipo = 'equipo' AND tp.sujeto_id IN (
                   SELECT em.equipo_id FROM "SphaerAI_turnos_equipo_miembro" em JOIN "SphaerAI_turnos_equipo" e ON e.id = em.equipo_id
                    WHERE em.usuario_cod = ${yo} AND e.estado = 1))))`;

/** Una tarea restringida solo la ven quien la creó, quien la tiene a cargo y quienes tienen permiso; las abiertas, cualquiera con acceso a la zona. */
export const visible = (m, yo) => `(
        r.id NOT IN (SELECT ta.registro_id FROM "SphaerAI_turnos_tarea_acceso" ta WHERE ta.modulo = '${m.clave}')
        OR r.usuariocrear_id = ${yo} OR r.usuariorecibetur_id = ${yo} OR ${PERMISO_MIO(m, yo)})`;

/** Sin «Ver tareas de otros turnos»: lo creado en el turno vigente de la persona, lo que creó o tiene a cargo y lo que le compartieron. */
export const delTurnoDe = (m, marcaTurno, yo) => `(${marcaTurno ? `r.turnocrear = ${marcaTurno} OR ` : ""}r.usuariocrear_id = ${yo} OR r.usuariorecibetur_id = ${yo} OR ${PERMISO_MIO(m, yo)})`;

/** Personas cuyo nombre o usuario contiene el texto (se resuelve una vez y se compara por código, sin unir la tabla de usuarios a cada tarea). */
const PERSONAS = (patron) => `(SELECT uu.cod FROM usu_usuario uu WHERE ${NOMBRE_COMPLETO("uu")} ILIKE ${patron} OR uu.usuario ILIKE ${patron})`;

/** Campos que dan el «nombre» corto de una tarea: los 3 primeros del listado que no son texto largo ni fecha. */
const camposResumen = (m) => m.campos.filter((c) => c.lista && ["texto", "seleccion", "entero", "numero", "catalogo"].includes(c.tipo)).slice(0, 3);

const expresionCampo = (c) =>
  c.tipo === "catalogo" ? `(SELECT ${CATALOGOS[c.catalogo].etiqueta}::text FROM ${CATALOGOS[c.catalogo].tabla} WHERE id = r.${c.clave})` : `r.${c.clave}::text`;

const expresionResumen = (m) => {
  const partes = camposResumen(m).map((c) => `NULLIF(trim(${expresionCampo(c)}), '')`);
  return partes.length ? `concat_ws(' · ', ${partes.join(", ")})` : "NULL::text";
};

const expresionDetalle = (m) => {
  const largo = m.campos.find((c) => c.tipo === "textoLargo");
  return largo ? `left(r.${largo.clave}, 220)` : "NULL::text";
};

/** Columnas por las que se puede ordenar (lista blanca: nunca se arma SQL con lo que llega de la pantalla). */
export const ORDENES = Object.freeze({
  creacion: "orden_creacion",
  evento: "fecha_evento",
});

/** Cuántas tareas se cuentan como máximo para el total (más allá se muestra «más de N»): contarlo todo es lo más lento de una búsqueda amplia. */
export const TOPE_TOTAL = 10000;
/** Hasta dónde se puede recorrer una búsqueda (posición máxima de la última fila de la página). */
export const TOPE_RECORRIDO = 10000;

/**
 * f: {
 *   modulos: [definición de módulo],
 *   estado: "1" | "2" | "todos",
 *   q, creador, receptor, turno, informe ("1"), creadaDesde (ISO: solo lo creado desde ese instante, p. ej. el inicio del turno actual),
 *   campoFecha: "creacion" | "evento", desde, hasta ("AAAA-MM-DD"),
 *   zona: undefined (sin filtro) | número | null (sin zona) | [{ zonaId, seccionId }], seccionId,
 *   visiblePara (código de quien consulta; null = ve todo), soloTurno ({ turno, yo } o null),
 *   orden: "creacion" | "evento", sentido: "desc" | "asc", limite, offset,
 * }
 *
 * Devuelve dos consultas que se ejecutan a la vez:
 *   - la página: primero se eligen, módulo por módulo y con el índice de fecha, solo las claves de las filas que pueden entrar en la página (ordenadas y con
 *     tope); después se trae el detalle (nombres, zona, personas) únicamente de las 25 elegidas. Así el costo no crece con el total de tareas.
 *   - el total, contado hasta TOPE_TOTAL.
 */
export const consultar = (f) => {
  const params = [];
  const p = (v) => {
    params.push(v);
    return `$${params.length}`;
  };

  // Valores compartidos por todos los módulos: se agregan una sola vez y se reusan.
  const patronQ = f.q ? p(`%${escaparLike(f.q)}%`) : null;
  const idQ = f.q && /^\d{1,9}$/.test(f.q) ? p(Number(f.q)) : null;
  const patronCreador = f.creador ? p(`%${escaparLike(f.creador)}%`) : null;
  const patronReceptor = f.receptor ? p(`%${escaparLike(f.receptor)}%`) : null;
  const marcaTurno = f.turno ? p(f.turno) : null;
  const marcaDesde = f.desde ? p(f.desde) : null;
  const marcaHasta = f.hasta ? p(f.hasta) : null;
  const marcaCreadaDesde = f.creadaDesde ? p(f.creadaDesde) : null;
  const marcaSeccion = f.seccionId != null ? p(f.seccionId) : null;
  const marcaYo = f.visiblePara != null ? p(f.visiblePara) : null;
  const marcaYoTurno = f.soloTurno ? p(f.soloTurno.yo) : null;
  const marcaTurnoVigente = f.soloTurno?.turno ? p(f.soloTurno.turno) : null;

  const condiciones = (m) => {
    const donde = [];
    if (f.estado === "1") donde.push("r.estado = 1");
    else if (f.estado === "2") donde.push("r.estado = 2");
    else donde.push("r.estado IN (1, 2)");

    if (marcaCreadaDesde) donde.push(`r.fechacrearinicial >= ${marcaCreadaDesde}::timestamptz`);
    if (f.zona !== undefined) donde.push(condicionZona(f.zona, p));
    if (marcaSeccion) donde.push(`r.seccion_id = ${marcaSeccion}`);
    if (marcaYo) donde.push(visible(m, marcaYo));
    if (f.soloTurno) donde.push(delTurnoDe(m, marcaTurnoVigente, marcaYoTurno));
    if (marcaTurno) donde.push(`r.turnocrear = ${marcaTurno}`);
    if (f.informe === "1") donde.push("r.informediario = 1");
    if (patronCreador) donde.push(`r.usuariocrear_id IN ${PERSONAS(patronCreador)}`);
    if (patronReceptor) donde.push(`r.usuariorecibetur_id IN ${PERSONAS(patronReceptor)}`);

    // Rango por fecha de creación: contra el instante (usa el índice); los límites son días de Colombia (UTC-5 todo el año).
    if (f.campoFecha === "evento") {
      if (marcaDesde) donde.push(m.fechaInicio ? `r.${m.fechaInicio} >= ${marcaDesde}::date` : "false");
      if (marcaHasta) donde.push(m.fechaInicio ? `r.${m.fechaInicio} < (${marcaHasta}::date + 1)` : "false");
    } else {
      if (marcaDesde) donde.push(`r.fechacrearinicial >= (${marcaDesde}::date)::timestamp AT TIME ZONE 'America/Bogota'`);
      if (marcaHasta) donde.push(`r.fechacrearinicial < ((${marcaHasta}::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`);
    }

    if (patronQ) {
      const buscables = m.campos.filter((c) => ["texto", "textoLargo", "entero", "numero", "seleccion", "catalogo"].includes(c.tipo));
      const partes = buscables.map((c) => `${expresionCampo(c)} ILIKE ${patronQ}`);
      partes.push(`r.usuariocrear_id IN ${PERSONAS(patronQ)}`, `r.usuariorecibetur_id IN ${PERSONAS(patronQ)}`);
      if (idQ) partes.push(`r.id = ${idQ}`);
      donde.push(`(${partes.join(" OR ")})`);
    }
    return donde.join(" AND ");
  };
  const dondePorModulo = new Map(f.modulos.map((m) => [m.clave, condiciones(m)]));

  const sentido = f.sentido === "asc" ? "ASC" : "DESC";
  const columnaOrden = (m) => (f.orden === "evento" ? (m.fechaInicio ? `r.${m.fechaInicio}::timestamp` : "NULL::timestamp") : "r.fechacrearinicial");
  const tope = Math.min(f.offset + f.limite, TOPE_RECORRIDO);

  const claves = (m) => `(SELECT '${m.clave}' AS modulo, r.id, ${columnaOrden(m)} AS ord
      FROM ${m.tabla} r
      WHERE ${dondePorModulo.get(m.clave)}
      ORDER BY ${columnaOrden(m)} ${sentido} NULLS LAST, r.id DESC
      LIMIT ${tope})`;

  const detalle = (m) => `SELECT '${m.clave}' AS modulo, r.id, r.estado,
        ${expresionResumen(m)} AS resumen, ${expresionDetalle(m)} AS detalle,
        ${m.fechaInicio ? `r.${m.fechaInicio}::timestamp` : "NULL::timestamp"} AS fecha_evento,
        to_char(r.fechacrearinicial AT TIME ZONE 'America/Bogota', ${FECHA_SQL}) AS creado_en,
        to_char(r.fechacrearfin AT TIME ZONE 'America/Bogota', ${FECHA_SQL}) AS resuelto_en,
        r.turnocrear AS turno, r.informediario, r.revisado, r.zona_id, r.seccion_id, z.nombre AS zona, s.nombre AS seccion,
        r.usuariocrear_id, ${NOMBRE("uc")} AS creador, r.usuariorecibetur_id, ${NOMBRE("ur")} AS receptor
      FROM ${m.tabla} r
      LEFT JOIN "SphaerAI_turnos_zona" z ON z.id = r.zona_id
      LEFT JOIN "SphaerAI_turnos_seccion" s ON s.id = r.seccion_id
      LEFT JOIN usu_usuario uc ON uc.cod = r.usuariocrear_id
      LEFT JOIN usu_usuario ur ON ur.cod = r.usuariorecibetur_id
      WHERE r.id IN (SELECT id FROM pagina WHERE modulo = '${m.clave}')`;

  const paramsTotal = [...params];
  const sqlTotal = `
    SELECT count(*)::int AS total FROM (
      SELECT 1 FROM (${f.modulos
        .map((m) => `(SELECT 1 FROM ${m.tabla} r WHERE ${dondePorModulo.get(m.clave)} LIMIT ${TOPE_TOTAL + 1})`)
        .join("\n      UNION ALL\n      ")}) x LIMIT ${TOPE_TOTAL + 1}) y`;

  const sqlPagina = `
    WITH pagina AS (
      SELECT modulo, id, ord, row_number() OVER (ORDER BY ord ${sentido} NULLS LAST, modulo, id DESC) AS pos
        FROM (${f.modulos.map(claves).join("\n      UNION ALL\n      ")}) u
       ORDER BY pos
       LIMIT ${p(f.limite)} OFFSET ${p(f.offset)}
    )
    SELECT d.*, to_char(d.fecha_evento, ${FECHA_SQL}) AS fecha_evento_txt
      FROM pagina pg
      JOIN (${f.modulos.map(detalle).join("\n      UNION ALL\n      ")}) d ON d.modulo = pg.modulo AND d.id = pg.id
     ORDER BY pg.pos`;
  return { sqlPagina, paramsPagina: params, sqlTotal, paramsTotal };
};
