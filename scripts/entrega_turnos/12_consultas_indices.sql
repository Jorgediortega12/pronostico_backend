-- Índices para que «Consultas» (búsqueda de tareas en todos los módulos) siga rápida con muchos años de tareas.
-- Opcional: sin ellos todo funciona igual, solo más lento cuando hay cientos de miles de tareas.
-- Seguro de repetir (IF NOT EXISTS). Ejecutar en la base de cada empresa, de preferencia fuera de horas de operación.
-- Si hay muchas filas, en vez de CREATE INDEX se puede usar CREATE INDEX CONCURRENTLY (no bloquea escrituras; no admite BEGIN/COMMIT).

CREATE INDEX IF NOT EXISTS idx_turnos_eventos_creacion            ON "SphaerAI_turnos_eventos"                  (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_transferencias_creacion     ON "SphaerAI_turnos_transferencias"           (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_rtu_perturbadas_creacion    ON "SphaerAI_turnos_rtu_perturbadas"          (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_sobrecargas_creacion        ON "SphaerAI_turnos_sobrecargas"              (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_actuaciones_creacion        ON "SphaerAI_turnos_actuaciones"              (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_alarmas_activas_creacion    ON "SphaerAI_turnos_alarmas_activas"          (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_fallos_sistemas_creacion    ON "SphaerAI_turnos_fallos_sistemas"          (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_personal_scd_creacion       ON "SphaerAI_turnos_personal_scd"             (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_hechos_relevantes_creacion  ON "SphaerAI_turnos_hechos_relevantes"        (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_coordinacion_oms_creacion   ON "SphaerAI_turnos_coordinacion_oms"         (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_consig_ejecutar_creacion    ON "SphaerAI_turnos_consignaciones_ejecutar"  (fechacrearinicial DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_consig_ejecutadas_creacion  ON "SphaerAI_turnos_consignaciones_ejecutadas" (fechacrearinicial DESC);
