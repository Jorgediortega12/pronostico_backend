// Consultas de la Auditoría COR (solo lectura) sobre "SphaerAI_turnos_auditoria". Todo lo que escribe la persona va como parámetro.

const NOMBRE_PERSONA = (alias) => `NULLIF(trim(concat_ws(' ', ${alias}.pnombre, ${alias}.papellido)), '')`;

/**
 * Condiciones y parámetros de los filtros. Las fechas son días de Colombia (AAAA-MM-DD) y se comparan contra el instante guardado sin
 * transformar la columna, para que sirva el índice por fecha.
 * filtros: { desde, hasta, usuarioCod, accion, modulo: { clave } (módulo de registro) | { area, acciones } (lo que no es de un módulo) }.
 */
export const condiciones = ({ desde, hasta, usuarioCod, accion, modulo } = {}) => {
  const donde = [];
  const params = [];
  const p = (valor) => `$${params.push(valor)}`;
  if (desde) donde.push(`a.fecha >= (${p(desde)}::date::timestamp AT TIME ZONE 'America/Bogota')`);
  if (hasta) donde.push(`a.fecha < ((${p(hasta)}::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`);
  if (usuarioCod) donde.push(`a.usuario_cod = ${p(usuarioCod)}`);
  if (accion) donde.push(`a.accion = ${p(accion)}`);
  if (modulo?.clave) donde.push(`a.modulo = ${p(modulo.clave)}`);
  else if (modulo?.area === "configuracion") donde.push(`a.modulo IS NULL AND a.accion LIKE 'admin\\_%'`);
  else if (modulo?.area) donde.push(`a.modulo IS NULL AND a.accion = ANY(${p(modulo.acciones)}::text[])`);
  return { where: donde.length ? `WHERE ${donde.join(" AND ")}` : "", params };
};

export const contar = (filtros) => {
  const { where, params } = condiciones(filtros);
  return { sql: `SELECT count(*)::int AS total FROM "SphaerAI_turnos_auditoria" a ${where}`, params };
};

export const listar = (filtros, { limite, offset = 0 }) => {
  const { where, params } = condiciones(filtros);
  const sql = `
    SELECT a.id, a.fecha, a.usuario_cod, a.rol_id, a.accion, a.modulo, a.registro_id, a.entrega_id, a.detalle,
           ${NOMBRE_PERSONA("u")} AS usuario_nombre, u.usuario,
           e.numero AS entrega_numero, e.usuario_entrega, e.usuario_recibe, e.zona_id AS entrega_zona
      FROM "SphaerAI_turnos_auditoria" a
      LEFT JOIN usu_usuario u ON u.cod = a.usuario_cod
      LEFT JOIN "SphaerAI_turnos_entrega" e ON e.id = a.entrega_id
      ${where}
     ORDER BY a.fecha DESC, a.id DESC
     LIMIT $${params.push(limite)} OFFSET $${params.push(offset)}`;
  return { sql, params };
};

/** Las personas que tienen al menos una acción registrada. */
export const usuarios = `
  SELECT u.cod, ${NOMBRE_PERSONA("u")} AS nombre, u.usuario
    FROM usu_usuario u
   WHERE EXISTS (SELECT 1 FROM "SphaerAI_turnos_auditoria" a WHERE a.usuario_cod = u.cod)
   ORDER BY 2, 3`;

export const personas = `SELECT cod, ${NOMBRE_PERSONA("usu_usuario")} AS nombre, usuario FROM usu_usuario WHERE cod = ANY($1::bigint[])`;

export const zonas = `SELECT id, nombre FROM "SphaerAI_turnos_zona"`;
export const secciones = `SELECT id, nombre FROM "SphaerAI_turnos_seccion"`;
export const strs = `SELECT id, nombre FROM "SphaerAI_turnos_str"`;

/** De las tareas pedidas, las que todavía se pueden abrir (existen y no están anuladas). `m` es la definición del módulo. */
export const registrosExistentes = (m) => `SELECT id, zona_id FROM ${m.tabla} WHERE id = ANY($1::int[]) AND estado <> -1`;

/** Quién creó y quién tiene a cargo cada tarea (incluidas las anuladas), para las reglas de las restringidas. */
export const dueniosDeRegistros = (m) => `SELECT id, usuariocrear_id, usuariorecibetur_id FROM ${m.tabla} WHERE id = ANY($1::int[])`;
