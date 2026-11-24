-- quitar_datos_prueba_informe.sql: borra SOLO las tareas que creó datos_prueba_informe.sql (las que empiezan con «[PRUEBA INFORME]»).
-- No toca nada más: ni datos migrados ni lo que se haya creado desde la app.
--   psql -v ON_ERROR_STOP=1 -f quitar_datos_prueba_informe.sql
\set ON_ERROR_STOP on
BEGIN;
DELETE FROM "SphaerAI_turnos_transferencias"     WHERE motivo        LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_eventos"            WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_rtu_perturbadas"    WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_sobrecargas"        WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_actuaciones"        WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_alarmas_activas"    WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_fallos_sistemas"    WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_personal_scd"       WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_hechos_relevantes"  WHERE observaciones LIKE '[PRUEBA INFORME]%';
DELETE FROM "SphaerAI_turnos_coordinacion_oms"   WHERE observaciones LIKE '[PRUEBA INFORME]%';
COMMIT;
