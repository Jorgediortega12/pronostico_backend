// Consultas de los avisos (notificaciones) de Entrega de turnos. Los valores siempre van como parámetros.
const NOMBRE_PERSONA = (alias) => `NULLIF(trim(concat_ws(' ', ${alias}.pnombre, ${alias}.papellido)), '')`;

/** Un aviso por persona. $1 = personas, $2 = tipo, $3 = módulo, $4 = registro, $5 = texto, $6 = quien hizo el cambio. */
export const insertarAvisos = `
  INSERT INTO "SphaerAI_turnos_aviso" (usuario_cod, tipo, modulo, registro_id, texto, por_cod)
  SELECT u, $2, $3, $4, $5, $6 FROM unnest($1::bigint[]) AS u
  RETURNING id, usuario_cod, fecha`;

/** Los últimos avisos de una persona. $1 = persona, $2 = cuántos. */
export const listar = `
  SELECT a.id, a.fecha, a.tipo, a.modulo, a.registro_id, a.texto, a.leido, a.por_cod, ${NOMBRE_PERSONA("u")} AS por_nombre
  FROM "SphaerAI_turnos_aviso" a LEFT JOIN usu_usuario u ON u.cod = a.por_cod
  WHERE a.usuario_cod = $1
  ORDER BY a.id DESC
  LIMIT $2`;

export const noLeidos = `SELECT count(*)::int AS n FROM "SphaerAI_turnos_aviso" WHERE usuario_cod = $1 AND leido = false`;

/** $1 = persona, $2 = ids a marcar (null = todos los suyos). */
export const marcarLeidos = `
  UPDATE "SphaerAI_turnos_aviso" SET leido = true
  WHERE usuario_cod = $1 AND leido = false AND ($2::bigint[] IS NULL OR id = ANY($2::bigint[]))`;

/** Avisos de más de 90 días ya leídos: se limpian de vez en cuando para que la tabla no crezca sin fin. */
export const limpiar = `DELETE FROM "SphaerAI_turnos_aviso" WHERE leido = true AND fecha < now() - interval '90 days'`;

/** Personas con permiso sobre una tarea restringida: las nombradas y los integrantes de los equipos activos nombrados. $1 = módulo, $2 = id. */
export const conPermiso = `
  SELECT sujeto_id::bigint AS cod FROM "SphaerAI_turnos_tarea_permiso"
   WHERE modulo = $1 AND registro_id = $2 AND sujeto_tipo = 'persona'
  UNION
  SELECT em.usuario_cod AS cod
    FROM "SphaerAI_turnos_tarea_permiso" tp
    JOIN "SphaerAI_turnos_equipo" e ON e.id = tp.sujeto_id AND e.estado = 1
    JOIN "SphaerAI_turnos_equipo_miembro" em ON em.equipo_id = e.id
   WHERE tp.modulo = $1 AND tp.registro_id = $2 AND tp.sujeto_tipo = 'equipo'`;

export const esRestringida = `SELECT 1 FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo = $1 AND registro_id = $2`;
