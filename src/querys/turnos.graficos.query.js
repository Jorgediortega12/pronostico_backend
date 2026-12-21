// Gráficos de Entrega de turnos: conteos agregados en la base (al navegador no viajan filas de tareas). La visibilidad es la de Consultas:
// se reutilizan sus mismas condiciones. Las fechas son días de Colombia (UTC-5 todo el año).
import { visible, delTurnoDe } from "./turnos.consultas.query.js";
import { condicionZona } from "./turnos.registros.query.js";

const DIA = (columna) => `(${columna} AT TIME ZONE 'America/Bogota')::date`;

const acumulador = () => {
  const params = [];
  const p = (v) => {
    params.push(v);
    return `$${params.length}`;
  };
  return { params, p };
};

const enRango = (columna, desde, hasta) => [
  `${columna} >= (${desde}::date)::timestamp AT TIME ZONE 'America/Bogota'`,
  `${columna} < ((${hasta}::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`,
];

/**
 * Registros creados en el rango, contados por módulo, por zona y por día (una sola consulta con GROUPING SETS).
 * f: { modulos: [definición, al menos una], desde, hasta, zona, seccionId, visiblePara, soloTurno } (ver turnos.consultas.query.js).
 */
export const registros = (f) => {
  const { params, p } = acumulador();
  const desde = p(f.desde);
  const hasta = p(f.hasta);
  const marcaSeccion = f.seccionId != null ? p(f.seccionId) : null;
  const marcaYo = f.visiblePara != null ? p(f.visiblePara) : null;
  const marcaYoTurno = f.soloTurno ? p(f.soloTurno.yo) : null;
  const marcaTurnoVigente = f.soloTurno?.turno ? p(f.soloTurno.turno) : null;

  const ramas = f.modulos.map((m) => {
    const donde = ["r.estado IN (1, 2)", ...enRango("r.fechacrearinicial", desde, hasta)];
    if (f.zona !== undefined) donde.push(condicionZona(f.zona, p));
    if (marcaSeccion) donde.push(`r.seccion_id = ${marcaSeccion}`);
    if (marcaYo) donde.push(visible(m, marcaYo));
    if (f.soloTurno) donde.push(delTurnoDe(m, marcaTurnoVigente, marcaYoTurno));
    return `SELECT '${m.clave}'::text AS modulo, r.estado, r.zona_id, ${DIA("r.fechacrearinicial")} AS dia FROM ${m.tabla} r WHERE ${donde.join(" AND ")}`;
  });

  const sql = `
    WITH t AS (${ramas.join("\n      UNION ALL\n      ")}),
    g AS (
      SELECT CASE WHEN GROUPING(modulo) = 0 THEN 'modulo' WHEN GROUPING(zona_id) = 0 THEN 'zona' ELSE 'dia' END AS dimension,
             modulo, zona_id, to_char(dia, 'YYYY-MM-DD') AS dia,
             count(*) FILTER (WHERE estado = 1)::int AS pendientes,
             count(*) FILTER (WHERE estado = 2)::int AS finalizadas
        FROM t
       GROUP BY GROUPING SETS ((modulo), (zona_id), (dia))
    )
    SELECT g.*, z.nombre AS zona FROM g LEFT JOIN "SphaerAI_turnos_zona" z ON z.id = g.zona_id`;
  return { sql, params };
};

/**
 * Entregas de turno por día. La visibilidad es la de la pantalla Entregas: las que la persona envió o recibió y, con `zonasVisibles`
 * (permiso «Ver todas las entregas»), también las de esas zonas o sin zona. f: { desde, hasta, zona, seccionId, yo, zonasVisibles (o null) }.
 */
export const entregas = (f) => {
  const { params, p } = acumulador();
  const donde = enRango("r.fecha", p(f.desde), p(f.hasta));
  const yo = p(f.yo);
  const mias = `r.usuario_entrega = ${yo} OR r.usuario_recibe = ${yo}`;
  donde.push(f.zonasVisibles ? `(${mias} OR r.zona_id IS NULL OR r.zona_id = ANY(${p(f.zonasVisibles)}::int[]))` : `(${mias})`);
  // El filtro de zona de la pantalla (las áreas del alcance restringido ya las cubre la regla de arriba).
  if (f.zona !== undefined && !Array.isArray(f.zona)) donde.push(condicionZona(f.zona, p));
  if (f.seccionId != null) donde.push(`r.seccion_id = ${p(f.seccionId)}`);

  const sql = `
    SELECT to_char(${DIA("r.fecha")}, 'YYYY-MM-DD') AS dia, count(*)::int AS total
      FROM "SphaerAI_turnos_entrega" r
     WHERE ${donde.join(" AND ")}
     GROUP BY 1`;
  return { sql, params };
};
