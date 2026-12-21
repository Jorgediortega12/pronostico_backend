-- 05_deshacer.sql: SOLO si 00_precheck.sql confirmó que todo estaba vacío antes de cargar. Borra únicamente lo que cargó 02_datos.sql.
-- No borra las tablas (para eso, ver el final) y no toca ningún otro dato de SphaerAI.
\set ON_ERROR_STOP on
BEGIN;
-- Plantillas de diligenciamiento (16_plantillas.sql): la tabla puede no existir.
DO $$ BEGIN
  IF to_regclass('"SphaerAI_turnos_plantilla"') IS NOT NULL THEN DELETE FROM "SphaerAI_turnos_plantilla"; END IF;
END $$;
DELETE FROM "SphaerAI_turnos_consignaciones_ejecutadas";
DELETE FROM "SphaerAI_turnos_consignaciones_ejecutar";
DELETE FROM "SphaerAI_turnos_coordinacion_oms";
DELETE FROM "SphaerAI_turnos_hechos_relevantes";
DELETE FROM "SphaerAI_turnos_personal_scd";
DELETE FROM "SphaerAI_turnos_fallos_sistemas";
DELETE FROM "SphaerAI_turnos_alarmas_activas";
DELETE FROM "SphaerAI_turnos_actuaciones";
DELETE FROM "SphaerAI_turnos_sobrecargas";
DELETE FROM "SphaerAI_turnos_rtu_perturbadas";
DELETE FROM "SphaerAI_turnos_transferencias";
DELETE FROM "SphaerAI_turnos_eventos";
DELETE FROM "SphaerAI_turnos_auditoria";
DELETE FROM "SphaerAI_turnos_entrega_detalle";
DELETE FROM "SphaerAI_turnos_entrega";
DELETE FROM "SphaerAI_turnos_informes_diarios";
DELETE FROM "SphaerAI_turnos_asignacion";
DELETE FROM "SphaerAI_turnos_str_detalle";
DELETE FROM "SphaerAI_turnos_str";
DELETE FROM "SphaerAI_turnos_parametro";
DELETE FROM "SphaerAI_turnos_ciudad_evento";
-- Usuarios: solo los que creó esta carga (identificacion TURNOS-%); los que ya existían y se reutilizaron NO se tocan.
DELETE FROM "SphaerAI_turnos_usuario" WHERE legacy_id IS NOT NULL;
DELETE FROM usu_usuario WHERE identificacion LIKE 'TURNOS-%';
-- Perfiles de rol: se quitan solo si ya nadie los usa.
DELETE FROM "SphaerAI_turnos_perfil_rol" WHERE codperfil IN (SELECT cod FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %')
  AND NOT EXISTS (SELECT 1 FROM usu_usuario WHERE codperfil = "SphaerAI_turnos_perfil_rol".codperfil);
DELETE FROM "SphaerAI_turnos_turno";
DELETE FROM "SphaerAI_turnos_seccion";
DELETE FROM "SphaerAI_turnos_zona";
-- Acceso al menú de esos perfiles (lo dio 06_menu.sql). La entrada del menú se conserva: 06 es idempotente y la reutiliza.
DELETE FROM usu_usuarioacceso WHERE codperfil IN (SELECT cod FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %')
  AND NOT EXISTS (SELECT 1 FROM usu_usuario WHERE codperfil = usu_usuarioacceso.codperfil);
DELETE FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %'
  AND NOT EXISTS (SELECT 1 FROM usu_usuario WHERE codperfil = usu_usuarioperfil.cod)
  AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_perfil_rol" WHERE codperfil = usu_usuarioperfil.cod);
COMMIT;
-- Para eliminar también las tablas (solo en una base de pruebas), borrar a mano las tablas "SphaerAI_turnos_*" en orden inverso a su creación.
