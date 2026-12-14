-- 15_regiones_secciones.sql: secciones donde se ofrece cada región (NUEVO, no existe en el original).
-- Mientras ninguna región tenga secciones se ofrecen todas (empresa sin configurar); desde que alguna se liga, solo se ofrece cada región en las zonas de sus secciones.
-- Se configura en Configuración → Regiones, y al importar el catálogo de activos se ligan solas las regiones cuyo nombre es el departamento de las
-- subestaciones de cada sección. Se ejecuta DESPUÉS de 01_crear_tablas.sql. Idempotente. El backend crea la tabla solo al primer uso: correrlo a mano es opcional.
-- Para deshacerlo: DROP TABLE "SphaerAI_turnos_region_seccion";
\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_region_seccion" (
    region_id   INTEGER NOT NULL REFERENCES "SphaerAI_turnos_ciudad_evento"(id) ON DELETE CASCADE,
    seccion_id  INTEGER NOT NULL REFERENCES "SphaerAI_turnos_seccion"(id) ON DELETE CASCADE,
    PRIMARY KEY (region_id, seccion_id)
);
COMMIT;
