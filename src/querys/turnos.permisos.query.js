// Permisos por rol de Entrega de turnos (editables desde Configuración). Solo se guardan las DIFERENCIAS contra lo de fábrica
// (ver CATALOGO_PERMISOS en utils/turnosPermisos.js). Si la tabla no existe en la empresa, todo funciona con los permisos de fábrica.

export const asegurarTabla = `
CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_rol_permiso" (
  rol_id          SMALLINT    NOT NULL,
  permiso         VARCHAR(60) NOT NULL,
  permitido       BOOLEAN     NOT NULL,
  actualizado_por BIGINT,
  actualizado_en  TIMESTAMP   NOT NULL DEFAULT NOW(),
  PRIMARY KEY (rol_id, permiso)
)`;

export const ajustes = `SELECT rol_id, permiso, permitido FROM "SphaerAI_turnos_rol_permiso" ORDER BY rol_id, permiso`;
export const borrarTodo = `DELETE FROM "SphaerAI_turnos_rol_permiso"`;
/** Volver a lo de fábrica: solo los 4 roles de fábrica; los roles creados desde Configuración no tienen «de fábrica» y conservan lo que se les dio. */
export const borrarDeFabrica = `DELETE FROM "SphaerAI_turnos_rol_permiso" WHERE rol_id <= 4`;
export const insertar = `INSERT INTO "SphaerAI_turnos_rol_permiso" (rol_id, permiso, permitido, actualizado_por) VALUES ($1, $2, $3, $4)`;
