-- 06_menu.sql: da de alta «Entrega de turnos» en el menú de SphaerAI y da acceso a los perfiles que lo usan.
-- Ejecutar en la base de CADA empresa, DESPUÉS de 02_datos.sql (que crea los 4 perfiles «Entrega de turnos - ...» y su tabla de roles).
-- Idempotente: se puede repetir sin duplicar nada. No depende de números de menú fijos: busca el módulo por su link.
--
-- Qué ve cada persona dentro del módulo (Registros, Transferir turno, Informe diario, Administración...) NO lo decide este menú:
-- lo decide su rol, que sale del perfil de SphaerAI de esa persona (ver src/utils/turnosPermisos.js). El menú de SphaerAI solo abre el módulo.
\set ON_ERROR_STOP on
BEGIN;

-- 1) El módulo, si todavía no está (se identifica por link)
INSERT INTO usu_menu (cod, nombre, nivel, orden, link, target, publicado, imagen)
SELECT (SELECT COALESCE(MAX(cod), 0) FROM usu_menu) + 1,
       'Entrega de turnos', 1,
       (SELECT COALESCE(MAX(orden), 0) + 1 FROM usu_menu WHERE nivel = 1),
       '/entrega_turnos', '_self', 'si', 'turnos.svg'
WHERE NOT EXISTS (SELECT 1 FROM usu_menu WHERE link = '/entrega_turnos');

-- 2) Acceso: todo perfil que tenga un rol de turnos (tabla SphaerAI_turnos_perfil_rol): hoy los 4 perfiles «Entrega de turnos - ...».
--    Para dar acceso a otro perfil (p. ej. Administrador como Responsable COR): INSERT INTO "SphaerAI_turnos_perfil_rol" (codperfil, rol_id) VALUES (1, 1);
--    y volver a ejecutar este script.
INSERT INTO usu_usuarioacceso (codperfil, codmenu)
SELECT pr.codperfil, m.cod
FROM "SphaerAI_turnos_perfil_rol" pr
JOIN usu_menu m ON m.link = '/entrega_turnos'
WHERE NOT EXISTS (SELECT 1 FROM usu_usuarioacceso a WHERE a.codperfil = pr.codperfil AND a.codmenu = m.cod);

COMMIT;

-- 3) Alinea la secuencia del menú con el mayor cod (para que un alta futura desde la app no choque).
SELECT setval('usu_menu_cod_seq', (SELECT MAX(cod) FROM usu_menu));

-- 4) Verificación: debe haber una fila por cada perfil con rol de turnos (hoy 4).
SELECT p.cod AS codperfil, p.nombre AS perfil, m.cod AS codmenu, m.nombre AS modulo, m.link
FROM usu_usuarioacceso a
JOIN usu_menu m ON m.cod = a.codmenu AND m.link = '/entrega_turnos'
JOIN usu_usuarioperfil p ON p.cod = a.codperfil
ORDER BY p.cod;
