// Roles de Entrega de turnos (tabla "SphaerAI_turnos_rol"). Si la tabla no existe en la empresa, los roles son los 4 de fábrica.
// asegurarTabla se ejecuta la primera vez que se crea, renombra o elimina un rol; también quita el límite «rol_id entre 1 y 4» de las tablas que
// guardan el rol de cada perfil y los permisos por rol (las versiones anteriores del paquete SQL lo traían).

export const asegurarTabla = `
CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_rol" (
  id          SMALLINT     PRIMARY KEY,
  nombre      VARCHAR(60)  NOT NULL,
  descripcion VARCHAR(200) NOT NULL DEFAULT '',
  creado_por  BIGINT,
  creado_en   TIMESTAMP    NOT NULL DEFAULT NOW()
)`;

export const sembrar = `
INSERT INTO "SphaerAI_turnos_rol" (id, nombre) VALUES (1, 'Responsable COR'), (2, 'Jefe de turno COR'), (3, 'Operador MT'), (4, 'Operador Descargo')
ON CONFLICT (id) DO NOTHING`;

export const quitarLimites = `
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
END $$`;

export const listar = `SELECT id, nombre, descripcion FROM "SphaerAI_turnos_rol" ORDER BY id`;

/** Un solo proceso asigna el id nuevo a la vez. */
export const bloquear = `SELECT pg_advisory_xact_lock(7340102)`;
export const maxId = `SELECT COALESCE(MAX(id), 4)::int AS id FROM "SphaerAI_turnos_rol"`;

export const insertar = `INSERT INTO "SphaerAI_turnos_rol" (id, nombre, descripcion, creado_por) VALUES ($1, $2, $3, $4)`;
export const actualizar = `
INSERT INTO "SphaerAI_turnos_rol" (id, nombre, descripcion) VALUES ($1, $2, $3)
ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion`;
export const eliminar = `DELETE FROM "SphaerAI_turnos_rol" WHERE id = $1 AND id > 4`;

export const perfilesDelRol = `
  SELECT p.cod AS codperfil, p.nombre
  FROM "SphaerAI_turnos_perfil_rol" pr JOIN usu_usuarioperfil p ON p.cod = pr.codperfil
  WHERE pr.rol_id = $1 ORDER BY p.nombre`;

/** Cuántos perfiles y personas activas tiene cada rol. */
export const conteoPorRol = `
  SELECT pr.rol_id, count(DISTINCT pr.codperfil)::int AS perfiles, count(u.cod) FILTER (WHERE u.estado = 'On')::int AS personas
  FROM "SphaerAI_turnos_perfil_rol" pr LEFT JOIN usu_usuario u ON u.codperfil = pr.codperfil
  GROUP BY pr.rol_id`;

/** Al eliminar un rol: sus permisos y las casillas «puede dar permisos a este rol» de los demás. $1 = rol, $2 = 'compartir_con.<rol>'. */
export const borrarPermisosDelRol = `DELETE FROM "SphaerAI_turnos_rol_permiso" WHERE rol_id = $1 OR permiso = $2`;
