-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Entrega de turnos · Roles dinámicos (Configuración → «Roles»)
--
-- Los roles dejan de ser 4 fijos: nacen los 4 de siempre (1 Responsable COR, 2 Jefe de turno COR, 3 Operador MT, 4 Operador Descargo; no se pueden
-- eliminar) y desde la pantalla se pueden crear más, renombrar y eliminar los creados. Este script crea la tabla de roles, siembra los 4 de fábrica y
-- quita el límite «rol_id entre 1 y 4» que traían las tablas de perfiles y de permisos por rol en las versiones anteriores del paquete.
--
-- El backend hace lo mismo solo la primera vez que se crea un rol; este script sirve para dejarlo listo de antemano (por ejemplo, si el usuario de la
-- aplicación no puede modificar tablas). Es idempotente y no toca datos.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_rol" (
  id          SMALLINT     PRIMARY KEY,
  nombre      VARCHAR(60)  NOT NULL,
  descripcion VARCHAR(200) NOT NULL DEFAULT '',
  creado_por  BIGINT,
  creado_en   TIMESTAMP    NOT NULL DEFAULT NOW()
);

INSERT INTO "SphaerAI_turnos_rol" (id, nombre) VALUES (1, 'Responsable COR'), (2, 'Jefe de turno COR'), (3, 'Operador MT'), (4, 'Operador Descargo')
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conname, con.conrelid::regclass::text AS tabla
      FROM pg_constraint con
     WHERE con.contype = 'c'
       AND con.conrelid IN (to_regclass('"SphaerAI_turnos_perfil_rol"'), to_regclass('"SphaerAI_turnos_rol_permiso"'))
       AND pg_get_constraintdef(con.oid) ILIKE '%rol_id%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tabla, c.conname);
  END LOOP;
END $$;

COMMIT;

SELECT id, nombre FROM "SphaerAI_turnos_rol" ORDER BY id;
