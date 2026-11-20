// Consultas del módulo "Entrega de turnos". Tablas SphaerAI_turnos_* (ver scripts/entrega_turnos/).

// Usuario del módulo. La identidad y el ESTADO salen de usu_usuario; el ROL sale de su perfil de SphaerAI
// (SphaerAI_turnos_perfil_rol dice qué perfil equivale a qué rol). Los datos propios (firma, extensión) son opcionales.
export const getUsuarioModulo = `
  SELECT u.cod AS usuario_cod, pr.rol_id, tu.extension, tu.firma_imagen,
         u.usuario, u.pnombre, u.snombre, u.papellido, u.sapellido, u.email
  FROM usu_usuario u
  JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil
  LEFT JOIN "SphaerAI_turnos_usuario" tu ON tu.usuario_cod = u.cod
  WHERE u.cod = $1 AND u.estado = 'On'
`;

export const getAsignaciones = `
  SELECT zona_id, seccion_id
  FROM "SphaerAI_turnos_asignacion"
  WHERE usuario_cod = $1 AND estado = 1
`;

export const getZonas = `SELECT id, nombre FROM "SphaerAI_turnos_zona" WHERE estado = 1 ORDER BY nombre`;

export const getSecciones = `SELECT id, nombre, zona_id FROM "SphaerAI_turnos_seccion" WHERE estado = 1 ORDER BY nombre`;

export const getTurnos = `
  SELECT id, nombre, hora_inicio::text AS hora_inicio, hora_fin::text AS hora_fin
  FROM "SphaerAI_turnos_turno"
  ORDER BY hora_inicio
`;

// Auditoría del módulo (Auditoría COR). acciones: inicio_turno, creacion, edicion, transferencia, ...
export const insertAuditoria = `
  INSERT INTO "SphaerAI_turnos_auditoria" (usuario_cod, rol_id, accion, modulo, registro_id, entrega_id, detalle)
  VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
  RETURNING id, fecha
`;
