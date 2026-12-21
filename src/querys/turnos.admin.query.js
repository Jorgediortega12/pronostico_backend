// Consultas de la Administración COR de Entrega de turnos. Los valores siempre van como parámetros; los nombres de tabla de los módulos
// (para contar pendientes por zona) salen solo de las definiciones.

const TIPOS_PRIORIDAD = `(tipo = 'Prioridad' OR tipo ~ '^Prioridad[0-9]+$')`;

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const zonas = `SELECT id, nombre, estado FROM "SphaerAI_turnos_zona" ORDER BY nombre`;
export const secciones = `SELECT id, nombre, zona_id, estado FROM "SphaerAI_turnos_seccion" ORDER BY nombre`;
export const turnos = `SELECT id, nombre, hora_inicio::text AS hora_inicio, hora_fin::text AS hora_fin FROM "SphaerAI_turnos_turno" ORDER BY hora_inicio, id`;
export const regiones = `SELECT id, nombre FROM "SphaerAI_turnos_ciudad_evento" ORDER BY id`;
export const parametrosDePrioridad = `SELECT id, nombre, valor, tipo, estado FROM "SphaerAI_turnos_parametro" WHERE ${TIPOS_PRIORIDAD} ORDER BY tipo, id`;

export const perfiles = `
  SELECT p.cod AS codperfil, p.nombre, pr.rol_id,
         (SELECT count(*)::int FROM usu_usuario u WHERE u.codperfil = p.cod AND u.estado = 'On') AS usuarios,
         EXISTS (SELECT 1 FROM usu_usuarioacceso a JOIN usu_menu m ON m.cod = a.codmenu WHERE a.codperfil = p.cod AND m.link = '/entrega_turnos') AS acceso_menu
  FROM usu_usuarioperfil p
  LEFT JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = p.cod
  ORDER BY p.nombre`;

export const usuariosConRol = `
  SELECT u.cod, u.usuario, u.pnombre, u.snombre, u.papellido, u.sapellido, u.estado, pr.rol_id, p.nombre AS perfil
  FROM usu_usuario u
  JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil
  JOIN usu_usuarioperfil p ON p.cod = u.codperfil
  ORDER BY pr.rol_id, u.pnombre, u.papellido, u.cod`;

export const asignaciones = `SELECT usuario_cod, zona_id, seccion_id FROM "SphaerAI_turnos_asignacion" WHERE estado = 1 ORDER BY id`;

/** Registros pendientes por zona (suma de todos los módulos): para avisar el efecto de desactivar una zona. */
export const pendientesPorZona = (modulos) =>
  `SELECT zona_id, sum(n)::int AS n FROM (${modulos.map((m) => `SELECT zona_id, count(*) AS n FROM ${m.tabla} WHERE estado = 1 AND zona_id IS NOT NULL GROUP BY zona_id`).join(" UNION ALL ")}) t GROUP BY zona_id`;

export const idDelMenu = `SELECT cod FROM usu_menu WHERE link = '/entrega_turnos' LIMIT 1`;

// ── Zonas y secciones ────────────────────────────────────────────────────────────────────────────────────────────────────
export const zonaPorId = `SELECT id, nombre, estado FROM "SphaerAI_turnos_zona" WHERE id = $1`;
export const insertarZona = `INSERT INTO "SphaerAI_turnos_zona" (nombre, estado) VALUES ($1, 1) RETURNING id`;
export const actualizarZona = `UPDATE "SphaerAI_turnos_zona" SET nombre = $2, estado = $3 WHERE id = $1`;

export const seccionPorId = `SELECT id, nombre, zona_id, estado FROM "SphaerAI_turnos_seccion" WHERE id = $1`;
export const insertarSeccion = `INSERT INTO "SphaerAI_turnos_seccion" (nombre, zona_id, estado) VALUES ($1, $2, 1) RETURNING id`;
export const actualizarSeccion = `UPDATE "SphaerAI_turnos_seccion" SET nombre = $2, zona_id = $3, estado = $4 WHERE id = $1`;
/** Las transferencias guardan la sección de origen como texto ("Bolivar"): al renombrar una sección se actualiza ese texto. */
export const renombrarOrigenDeTransferencias = `UPDATE "SphaerAI_turnos_transferencias" SET origenregistro = $2 WHERE origenregistro = $1`;
export const asignacionesConSeccion = `SELECT count(*)::int AS n FROM "SphaerAI_turnos_asignacion" WHERE seccion_id = $1 AND estado = 1`;

// ── Turnos ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const turnoPorId = `SELECT id, nombre, hora_inicio::text AS hora_inicio, hora_fin::text AS hora_fin FROM "SphaerAI_turnos_turno" WHERE id = $1`;
export const insertarTurno = `INSERT INTO "SphaerAI_turnos_turno" (nombre, hora_inicio, hora_fin) VALUES ($1, $2::time, $3::time) RETURNING id`;
export const actualizarTurno = `UPDATE "SphaerAI_turnos_turno" SET nombre = $2, hora_inicio = $3::time, hora_fin = $4::time WHERE id = $1`;
export const eliminarTurno = `DELETE FROM "SphaerAI_turnos_turno" WHERE id = $1`;

// ── Regiones ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const regionPorId = `SELECT id, nombre FROM "SphaerAI_turnos_ciudad_evento" WHERE id = $1`;
export const insertarRegion = `INSERT INTO "SphaerAI_turnos_ciudad_evento" (nombre) VALUES ($1) RETURNING id`;
export const actualizarRegion = `UPDATE "SphaerAI_turnos_ciudad_evento" SET nombre = $2 WHERE id = $1`;
export const eliminarRegion = `DELETE FROM "SphaerAI_turnos_ciudad_evento" WHERE id = $1`;

// Secciones donde se ofrece cada región al registrar (muchas a muchas). Una región sin secciones se ofrece en todas. La tabla se crea al primer uso
// (también está en scripts/entrega_turnos/15_regiones_secciones.sql); sin ella, ninguna región tiene secciones.
export const asegurarRegionSeccion = `
CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_region_seccion" (
  region_id   INTEGER NOT NULL REFERENCES "SphaerAI_turnos_ciudad_evento"(id) ON DELETE CASCADE,
  seccion_id  INTEGER NOT NULL REFERENCES "SphaerAI_turnos_seccion"(id) ON DELETE CASCADE,
  PRIMARY KEY (region_id, seccion_id)
)`;
export const regionesSecciones = `SELECT region_id, seccion_id FROM "SphaerAI_turnos_region_seccion" ORDER BY region_id, seccion_id`;
export const borrarSeccionesDeRegion = `DELETE FROM "SphaerAI_turnos_region_seccion" WHERE region_id = $1`;
export const ligarRegionSeccion = `INSERT INTO "SphaerAI_turnos_region_seccion" (region_id, seccion_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`;

// ── Prioridades y tipos de alarma (parámetros) ───────────────────────────────────────────────────────────────────────────
export const parametroPorId = `SELECT id, nombre, valor, tipo, estado FROM "SphaerAI_turnos_parametro" WHERE id = $1 AND ${TIPOS_PRIORIDAD}`;
export const parametrosDelTipo = `SELECT id, nombre, valor, estado FROM "SphaerAI_turnos_parametro" WHERE tipo = $1`;
export const insertarParametro = `INSERT INTO "SphaerAI_turnos_parametro" (nombre, valor, tipo, estado) VALUES ($1, $2, $3, 1) RETURNING id`;
export const actualizarParametro = `UPDATE "SphaerAI_turnos_parametro" SET nombre = $2, estado = $3 WHERE id = $1`;

// ── STR y su detalle ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const strs = `SELECT id, nombre, zona_id, seccion_id, estado FROM "SphaerAI_turnos_str" ORDER BY nombre, id`;
export const strDetalles = `SELECT id, str_id, porcentaje_carga, etapa_actuada, tiempo_disparo, estado FROM "SphaerAI_turnos_str_detalle" ORDER BY str_id, id`;
export const strPorId = `SELECT id, nombre, zona_id, seccion_id, estado FROM "SphaerAI_turnos_str" WHERE id = $1`;
export const insertarStr = `INSERT INTO "SphaerAI_turnos_str" (nombre, zona_id, seccion_id, estado) VALUES ($1, $2, $3, 1) RETURNING id`;
export const actualizarStr = `UPDATE "SphaerAI_turnos_str" SET nombre = $2, zona_id = $3, seccion_id = $4, estado = $5 WHERE id = $1`;
export const strDetallePorId = `SELECT id, str_id, porcentaje_carga, etapa_actuada, tiempo_disparo, estado FROM "SphaerAI_turnos_str_detalle" WHERE id = $1`;
export const insertarStrDetalle = `INSERT INTO "SphaerAI_turnos_str_detalle" (str_id, porcentaje_carga, etapa_actuada, tiempo_disparo, estado) VALUES ($1, $2, $3, $4, 1) RETURNING id`;
export const actualizarStrDetalle = `UPDATE "SphaerAI_turnos_str_detalle" SET porcentaje_carga = $2, etapa_actuada = $3, tiempo_disparo = $4, estado = $5 WHERE id = $1`;

// ── Asignaciones de usuarios ─────────────────────────────────────────────────────────────────────────────────────────────
export const usuarioConRol = `
  SELECT u.cod, u.usuario, u.estado, pr.rol_id FROM usu_usuario u
  JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil WHERE u.cod = $1`;
export const borrarAsignaciones = `DELETE FROM "SphaerAI_turnos_asignacion" WHERE usuario_cod = $1`;
export const insertarAsignacion = `INSERT INTO "SphaerAI_turnos_asignacion" (usuario_cod, zona_id, seccion_id, estado) VALUES ($1, $2, $3, 1)`;

// ── Perfiles y roles ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const perfilDelUsuario = `SELECT codperfil FROM usu_usuario WHERE cod = $1`;
export const perfilPorCod = `SELECT cod, nombre FROM usu_usuarioperfil WHERE cod = $1`;
export const rolDelPerfil = `SELECT rol_id FROM "SphaerAI_turnos_perfil_rol" WHERE codperfil = $1`;
export const perfilesConRol1 = `SELECT codperfil FROM "SphaerAI_turnos_perfil_rol" WHERE rol_id = 1`;
export const asignarRol = `
  INSERT INTO "SphaerAI_turnos_perfil_rol" (codperfil, rol_id) VALUES ($1, $2)
  ON CONFLICT (codperfil) DO UPDATE SET rol_id = EXCLUDED.rol_id`;
export const quitarRol = `DELETE FROM "SphaerAI_turnos_perfil_rol" WHERE codperfil = $1`;
export const darAccesoAlMenu = `
  INSERT INTO usu_usuarioacceso (codperfil, codmenu)
  SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM usu_usuarioacceso WHERE codperfil = $1 AND codmenu = $2)`;
export const quitarAccesoAlMenu = `DELETE FROM usu_usuarioacceso WHERE codperfil = $1 AND codmenu = $2`;
