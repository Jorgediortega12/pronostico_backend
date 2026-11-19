-- 04_verificar.sql: ejecutar al final. Compara lo cargado con lo que había en el respaldo del sistema original
-- (generado el 2026-11-19) y revisa la integridad. Todo debe decir OK.
SELECT e.tabla, e.esperado, a.actual, CASE WHEN e.esperado = a.actual THEN 'OK' ELSE 'REVISAR' END AS resultado
FROM (VALUES ('SphaerAI_turnos_zona', 1), ('SphaerAI_turnos_seccion', 2), ('SphaerAI_turnos_turno', 3), ('SphaerAI_turnos_perfil_rol', 4), ('SphaerAI_turnos_ciudad_evento', 4), ('SphaerAI_turnos_parametro', 20), ('SphaerAI_turnos_str', 31), ('SphaerAI_turnos_str_detalle', 59), ('SphaerAI_turnos_usuario', 30), ('SphaerAI_turnos_asignacion', 1), ('SphaerAI_turnos_informes_diarios', 8), ('SphaerAI_turnos_eventos', 21), ('SphaerAI_turnos_transferencias', 38), ('SphaerAI_turnos_rtu_perturbadas', 8), ('SphaerAI_turnos_sobrecargas', 3), ('SphaerAI_turnos_actuaciones', 0), ('SphaerAI_turnos_alarmas_activas', 27), ('SphaerAI_turnos_fallos_sistemas', 9), ('SphaerAI_turnos_personal_scd', 1), ('SphaerAI_turnos_hechos_relevantes', 4), ('SphaerAI_turnos_coordinacion_oms', 2), ('SphaerAI_turnos_consignaciones_ejecutar', 59), ('SphaerAI_turnos_consignaciones_ejecutadas', 82)) AS e(tabla, esperado)
CROSS JOIN LATERAL (SELECT COALESCE((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', e.tabla), false, true, '')))[1]::text::int, -1) AS actual) a
ORDER BY (e.esperado = a.actual), e.tabla;

-- Usuarios por rol (el rol sale del perfil de SphaerAI) --------------------------------------------------------------
SELECT 'usuarios con rol ' || v.rol_id AS chequeo, v.esperado, COALESCE(c.actual, 0) AS actual,
       CASE WHEN v.esperado = COALESCE(c.actual, 0) THEN 'OK' ELSE 'REVISAR' END AS resultado
FROM (VALUES (1, 3), (2, 9), (3, 18), (4, 0)) AS v(rol_id, esperado)
LEFT JOIN (SELECT pr.rol_id, count(*) AS actual FROM "SphaerAI_turnos_usuario" tu JOIN usu_usuario u ON u.cod = tu.usuario_cod
           JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil WHERE u.identificacion LIKE 'TURNOS-%' GROUP BY pr.rol_id) c ON c.rol_id = v.rol_id
ORDER BY v.rol_id;

-- Integridad ----------------------------------------------------------------------------------------------------------
SELECT 'usuarios del módulo sin usuario en usu_usuario' AS chequeo, count(*) AS cantidad FROM "SphaerAI_turnos_usuario" u LEFT JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.cod IS NULL
UNION ALL SELECT 'usuarios migrados sin perfil de SphaerAI', count(*) FROM "SphaerAI_turnos_usuario" u JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.identificacion LIKE 'TURNOS-%' AND x.codperfil IS NULL
UNION ALL SELECT 'usuarios que YA existían en SphaerAI con el mismo nombre de ingreso (se reutilizaron y conservan su perfil: NO tendrán acceso a turnos hasta que se les asigne un perfil de turnos)', count(*)
  FROM "SphaerAI_turnos_usuario" u JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.identificacion NOT LIKE 'TURNOS-%'
UNION ALL SELECT 'contraseñas migradas que no son MD5 de 32 caracteres', count(*) FROM "SphaerAI_turnos_usuario" u JOIN usu_usuario x ON x.cod = u.usuario_cod
  WHERE x.identificacion LIKE 'TURNOS-%' AND x.pass !~ '^[0-9a-f]{32}$'
UNION ALL SELECT 'usuarios migrados inactivos en el original (quedan con estado Off y sin acceso al módulo)', count(*)
  FROM "SphaerAI_turnos_usuario" u JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.identificacion LIKE 'TURNOS-%' AND x.estado <> 'On'
UNION ALL SELECT 'secciones sin zona', count(*) FROM "SphaerAI_turnos_seccion" WHERE zona_id IS NULL;
