-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Entrega de turnos · Permisos por rol editables (Configuración → «Permisos por rol»)
--
-- Crea la tabla donde se guardan los AJUSTES a los permisos de fábrica de cada rol. Solo guarda diferencias: con la tabla vacía (o sin
-- ella) cada rol funciona como siempre. El backend también la crea sola la primera vez que se guarda un cambio; este script sirve para
-- dejarla lista de antemano (por ejemplo, si el usuario de la aplicación no puede crear tablas).
--
-- Es idempotente (se puede ejecutar varias veces) y no toca nada más. Para volver a los permisos de fábrica:  DELETE FROM "SphaerAI_turnos_rol_permiso";
-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_rol_permiso" (
  rol_id          SMALLINT    NOT NULL CHECK (rol_id BETWEEN 1 AND 4),
  permiso         VARCHAR(60) NOT NULL,
  permitido       BOOLEAN     NOT NULL,
  actualizado_por BIGINT,
  actualizado_en  TIMESTAMP   NOT NULL DEFAULT NOW(),
  PRIMARY KEY (rol_id, permiso)
);

COMMIT;
