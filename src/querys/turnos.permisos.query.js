// Permisos por rol de Entrega de turnos (editables desde Configuración). Solo se guardan las DIFERENCIAS contra lo de fábrica
// (ver CATALOGO_PERMISOS en utils/turnosPermisos.js). Si la tabla no existe en la empresa, todo funciona con los permisos de fábrica.

export const asegurarTabla = `
CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_rol_permiso" (
  rol_id          SMALLINT    NOT NULL CHECK (rol_id BETWEEN 1 AND 4),
  permiso         VARCHAR(60) NOT NULL,
  permitido       BOOLEAN     NOT NULL,
  actualizado_por BIGINT,
  actualizado_en  TIMESTAMP   NOT NULL DEFAULT NOW(),
  PRIMARY KEY (rol_id, permiso)
)`;

export const ajustes = `SELECT rol_id, permiso, permitido FROM "SphaerAI_turnos_rol_permiso" ORDER BY rol_id, permiso`;
export const borrarTodo = `DELETE FROM "SphaerAI_turnos_rol_permiso"`;
export const insertar = `INSERT INTO "SphaerAI_turnos_rol_permiso" (rol_id, permiso, permitido, actualizado_por) VALUES ($1, $2, $3, $4)`;
