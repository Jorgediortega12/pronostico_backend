// Consultas de la colaboración por tarea: equipos, permisos por tarea, historial. Los valores siempre van como parámetros.
// Tablas: SphaerAI_turnos_equipo, _equipo_miembro, _tarea_acceso (la tarea es restringida), _tarea_permiso (qué puede hacer quién).

const NOMBRE_PERSONA = (alias) => `NULLIF(trim(concat_ws(' ', ${alias}.pnombre, ${alias}.papellido)), '')`;

// ── Equipos ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** $1 = jefe (null = todos los equipos, para el rol 1). */
export const equipos = `
  SELECT e.id, e.jefe_cod, e.nombre, e.estado, ${NOMBRE_PERSONA("j")} AS jefe
  FROM "SphaerAI_turnos_equipo" e JOIN usu_usuario j ON j.cod = e.jefe_cod
  WHERE ($1::bigint IS NULL OR e.jefe_cod = $1)
  ORDER BY e.nombre, e.id`;

export const equipoPorId = `SELECT id, jefe_cod, nombre, estado FROM "SphaerAI_turnos_equipo" WHERE id = $1`;
export const insertarEquipo = `INSERT INTO "SphaerAI_turnos_equipo" (jefe_cod, nombre) VALUES ($1, $2) RETURNING id`;
export const actualizarEquipo = `UPDATE "SphaerAI_turnos_equipo" SET nombre = $2, estado = $3 WHERE id = $1`;
export const eliminarEquipo = `DELETE FROM "SphaerAI_turnos_equipo" WHERE id = $1`;
export const equiposDelJefe = `SELECT id, nombre FROM "SphaerAI_turnos_equipo" WHERE jefe_cod = $1`;

export const miembros = `
  SELECT m.equipo_id, u.cod, u.usuario, ${NOMBRE_PERSONA("u")} AS nombre, u.estado, pr.rol_id
  FROM "SphaerAI_turnos_equipo_miembro" m
  JOIN usu_usuario u ON u.cod = m.usuario_cod
  LEFT JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil
  WHERE m.equipo_id = ANY($1::bigint[])
  ORDER BY u.pnombre, u.papellido, u.cod`;
export const borrarMiembros = `DELETE FROM "SphaerAI_turnos_equipo_miembro" WHERE equipo_id = $1`;
export const insertarMiembro = `INSERT INTO "SphaerAI_turnos_equipo_miembro" (equipo_id, usuario_cod) VALUES ($1, $2)`;
export const borrarConcesionesDeEquipo = `DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE sujeto_tipo = 'equipo' AND sujeto_id = $1`;
export const tareasConPermisoDeEquipo = `SELECT count(*)::int AS n FROM "SphaerAI_turnos_tarea_permiso" WHERE sujeto_tipo = 'equipo' AND sujeto_id = $1`;

/** Personas activas con rol de turnos (el servicio filtra quiénes son subordinados y quiénes tienen la zona). */
export const personasConRol = `
  SELECT u.cod, u.usuario, ${NOMBRE_PERSONA("u")} AS nombre, pr.rol_id
  FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil
  WHERE u.estado = 'On'
  ORDER BY u.pnombre, u.papellido, u.cod`;

export const asignacionesDe = `
  SELECT usuario_cod, zona_id, seccion_id FROM "SphaerAI_turnos_asignacion" WHERE usuario_cod = ANY($1::bigint[]) AND estado = 1`;

export const nombresDe = `SELECT cod, ${NOMBRE_PERSONA("usu_usuario")} AS nombre, usuario FROM usu_usuario WHERE cod = ANY($1::bigint[])`;

// ── Permisos por tarea ───────────────────────────────────────────────────────────────────────────────────────────────────
/** Qué tareas (de las ids dadas) son restringidas. $1 = módulo, $2 = ids. */
export const restringidas = `SELECT registro_id FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo = $1 AND registro_id = ANY($2::int[])`;

/** Lo que me dieron a mí (a mi persona o a un equipo activo mío) en esas tareas. $1 = módulo, $2 = ids, $3 = yo. */
export const concedidosAMi = `
  SELECT registro_id, permisos FROM "SphaerAI_turnos_tarea_permiso"
  WHERE modulo = $1 AND registro_id = ANY($2::int[])
    AND ((sujeto_tipo = 'persona' AND sujeto_id = $3)
      OR (sujeto_tipo = 'equipo' AND sujeto_id IN (
            SELECT em.equipo_id FROM "SphaerAI_turnos_equipo_miembro" em JOIN "SphaerAI_turnos_equipo" e ON e.id = em.equipo_id
            WHERE em.usuario_cod = $3 AND e.estado = 1)))`;

/** Todas las concesiones de una tarea, con el nombre de la persona o del equipo. $1 = módulo, $2 = id. */
export const concesionesDe = `
  SELECT tp.sujeto_tipo, tp.sujeto_id, tp.permisos, tp.otorgado_por, tp.fecha,
         COALESCE(${NOMBRE_PERSONA("o")}, o.usuario) AS otorgado_por_nombre,
         CASE WHEN tp.sujeto_tipo = 'persona' THEN COALESCE(${NOMBRE_PERSONA("u")}, u.usuario) ELSE e.nombre END AS nombre
  FROM "SphaerAI_turnos_tarea_permiso" tp
  LEFT JOIN usu_usuario u ON tp.sujeto_tipo = 'persona' AND u.cod = tp.sujeto_id
  LEFT JOIN usu_usuario o ON o.cod = tp.otorgado_por
  LEFT JOIN "SphaerAI_turnos_equipo" e ON tp.sujeto_tipo = 'equipo' AND e.id = tp.sujeto_id
  WHERE tp.modulo = $1 AND tp.registro_id = $2
  ORDER BY tp.sujeto_tipo DESC, nombre`;

export const esRestringida = `SELECT 1 FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo = $1 AND registro_id = $2`;
export const restringir = `
  INSERT INTO "SphaerAI_turnos_tarea_acceso" (modulo, registro_id, definido_por) VALUES ($1, $2, $3)
  ON CONFLICT (modulo, registro_id) DO NOTHING`;
export const abrir = `DELETE FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo = $1 AND registro_id = $2`;
export const borrarConcesiones = `DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE modulo = $1 AND registro_id = $2`;
// $7 = cuándo se dio (al volver a guardar la lista se conserva la fecha original; sin valor, ahora).
export const insertarConcesion = `
  INSERT INTO "SphaerAI_turnos_tarea_permiso" (modulo, registro_id, sujeto_tipo, sujeto_id, permisos, otorgado_por, fecha)
  VALUES ($1, $2, $3, $4, $5::text[], $6, COALESCE($7::timestamptz, now()))`;


// ── Historial y «modificado por» ────────────────────────────────────────────────────────────────────────────────────────
/** Última modificación de cada tarea. $1 = módulo, $2 = ids, $3 = acciones que cuentan como modificar. */
export const ultimaModificacion = `
  SELECT DISTINCT ON (a.registro_id) a.id, a.registro_id, a.fecha, a.accion, a.usuario_cod, ${NOMBRE_PERSONA("u")} AS usuario_nombre
  FROM "SphaerAI_turnos_auditoria" a LEFT JOIN usu_usuario u ON u.cod = a.usuario_cod
  WHERE a.modulo = $1 AND a.registro_id = ANY($2::int[]) AND a.accion = ANY($3::text[])
  ORDER BY a.registro_id, a.id DESC`;

/** Todo lo ocurrido a una tarea, lo más reciente primero. Las transferencias se guardan por entrega, con la lista de tareas dentro. $3 = [{modulo,id}] en JSON. */
export const historial = `
  SELECT a.id, a.fecha, a.usuario_cod, a.rol_id, a.accion, a.detalle, ${NOMBRE_PERSONA("u")} AS usuario_nombre
  FROM "SphaerAI_turnos_auditoria" a LEFT JOIN usu_usuario u ON u.cod = a.usuario_cod
  WHERE (a.modulo = $1 AND a.registro_id = $2 AND a.accion <> 'inicio_turno')
     OR (a.accion = 'transferencia' AND (a.detalle -> 'tareas' @> $3::jsonb OR a.detalle -> 'constancias' @> $3::jsonb))
  ORDER BY a.id DESC
  LIMIT 500`;
