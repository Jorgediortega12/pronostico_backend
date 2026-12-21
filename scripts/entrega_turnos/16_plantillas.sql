-- 16_plantillas.sql: plantillas de diligenciamiento de los módulos de registro (NUEVO, no existe en el sistema original).
-- Cada plantilla es de una persona (usuario_cod) y puede ser visible para todos (compartida). campos guarda solo campos del módulo: ni fechas
-- ni estado. El backend valida los valores contra la definición del módulo cada vez que se usa.
-- Idempotente y no toca datos. El backend también crea la tabla solo la primera vez que se guarda una plantilla, así que correrlo a mano es opcional.
-- Si se corre a mano, debe ser con el usuario de la aplicación (queda como dueño de la tabla). Con otro usuario hay que darle permisos:
--   GRANT SELECT, INSERT, UPDATE, DELETE ON "SphaerAI_turnos_plantilla" TO <usuario de la aplicación>;
-- Para deshacerlo: DROP TABLE "SphaerAI_turnos_plantilla";
\set ON_ERROR_STOP on
BEGIN;

CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_plantilla" (
  id             INTEGER      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  modulo         VARCHAR(40)  NOT NULL,
  usuario_cod    BIGINT       NOT NULL,
  nombre         VARCHAR(80)  NOT NULL,
  campos         JSONB        NOT NULL,
  compartida     BOOLEAN      NOT NULL DEFAULT FALSE,
  creado_en      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Una persona no repite nombre dentro de un módulo.
CREATE UNIQUE INDEX IF NOT EXISTS uq_turnos_plantilla_nombre ON "SphaerAI_turnos_plantilla" (modulo, usuario_cod, lower(nombre));

COMMIT;
