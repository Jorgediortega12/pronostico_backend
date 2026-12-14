-- 13_recepcion.sql: confirmación de recepción del turno (NUEVO, no existe en el sistema original).
-- Quien recibe una entrega confirma que la recibió; el informe diario de esa entrega se actualiza con su nombre, fecha, hora y firma.
--   informe_id   informe diario generado al transferir (el mismo para todas las entregas de esa transferencia)
--   recibida_en  momento en que quien recibe confirmó (NULL = pendiente de confirmar)
-- Se ejecuta DESPUÉS de 01_crear_tablas.sql. Idempotente. El backend también agrega estas columnas solo al primer uso, así que correrlo
-- a mano es opcional (útil para tener el esquema listo antes de desplegar).
-- Para deshacerlo: ALTER TABLE "SphaerAI_turnos_entrega" DROP COLUMN informe_id, DROP COLUMN recibida_en;
\set ON_ERROR_STOP on
BEGIN;

ALTER TABLE "SphaerAI_turnos_entrega" ADD COLUMN IF NOT EXISTS informe_id  INTEGER REFERENCES "SphaerAI_turnos_informes_diarios"(id);
ALTER TABLE "SphaerAI_turnos_entrega" ADD COLUMN IF NOT EXISTS recibida_en TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_turnos_entrega_informe ON "SphaerAI_turnos_entrega" (informe_id) WHERE informe_id IS NOT NULL;

COMMIT;
