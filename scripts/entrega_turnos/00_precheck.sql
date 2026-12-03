-- 00_precheck.sql: ejecutar DESPUÉS de 01_crear_tablas.sql y ANTES de 02_datos.sql.
-- Todas las filas deben decir 0 y los "chequeos" deben decir OK. Si no, NO cargues: revisa antes.
SELECT t.tabla, COALESCE((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', t.tabla), false, true, '')))[1]::text::int, -1) AS filas
FROM (VALUES ('SphaerAI_turnos_zona'), ('SphaerAI_turnos_seccion'), ('SphaerAI_turnos_turno'), ('SphaerAI_turnos_perfil_rol'), ('SphaerAI_turnos_ciudad_evento'), ('SphaerAI_turnos_parametro'), ('SphaerAI_turnos_str'), ('SphaerAI_turnos_str_detalle'), ('SphaerAI_turnos_usuario'), ('SphaerAI_turnos_asignacion'), ('SphaerAI_turnos_entrega'), ('SphaerAI_turnos_entrega_detalle'), ('SphaerAI_turnos_auditoria'), ('SphaerAI_turnos_informes_diarios'), ('SphaerAI_turnos_eventos'), ('SphaerAI_turnos_transferencias'), ('SphaerAI_turnos_rtu_perturbadas'), ('SphaerAI_turnos_sobrecargas'), ('SphaerAI_turnos_actuaciones'), ('SphaerAI_turnos_alarmas_activas'), ('SphaerAI_turnos_fallos_sistemas'), ('SphaerAI_turnos_personal_scd'), ('SphaerAI_turnos_hechos_relevantes'), ('SphaerAI_turnos_coordinacion_oms'), ('SphaerAI_turnos_consignaciones_ejecutar'), ('SphaerAI_turnos_consignaciones_ejecutadas')) AS t(tabla)
ORDER BY filas DESC, t.tabla;

SELECT 'los perfiles "Entrega de turnos - ..." aún no existen' AS chequeo,
       CASE WHEN NOT EXISTS (SELECT 1 FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %') THEN 'OK' ELSE 'REVISAR: ya existen' END AS resultado
UNION ALL
SELECT 'no hay usuarios migrados antes (identificacion TURNOS-%)',
       CASE WHEN NOT EXISTS (SELECT 1 FROM usu_usuario WHERE identificacion LIKE 'TURNOS-%') THEN 'OK' ELSE 'REVISAR: ya hay' END;
