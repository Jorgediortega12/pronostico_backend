-- 07_instalacion_limpia.sql: instalación de Entrega de turnos SIN datos migrados (empresa nueva, o empezar de cero).
-- Reemplaza a 02_datos.sql. Orden:  01_crear_tablas.sql  →  07_instalacion_limpia.sql  →  06_menu.sql
-- Idempotente: se puede repetir sin duplicar nada.
--
-- Qué deja listo:
--   · los 4 perfiles «Entrega de turnos - ...» (uno por rol del original) y la tabla que dice qué perfil equivale a qué rol;
--   · el perfil «Administrador» de SphaerAI como Responsable COR (rol 1), para que quien administra la plataforma pueda entrar
--     y configurar todo lo demás desde la pantalla Administración COR (zonas, secciones, turnos, regiones, prioridades, personas).
-- No crea zonas, turnos, regiones ni personas: eso se configura desde la app (Administración COR → «Cargar sugeridos» deja los turnos
-- y las prioridades del original en un clic).
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO usu_usuarioperfil (nombre)
SELECT v.nombre
FROM (VALUES ('Entrega de turnos - Responsable COR'), ('Entrega de turnos - Jefe de turno COR'),
             ('Entrega de turnos - Operador MT'), ('Entrega de turnos - Operador Descargo')) AS v(nombre)
WHERE NOT EXISTS (SELECT 1 FROM usu_usuarioperfil p WHERE p.nombre = v.nombre);

INSERT INTO "SphaerAI_turnos_perfil_rol" (codperfil, rol_id)
SELECT p.cod, v.rol_id
FROM (VALUES ('Entrega de turnos - Responsable COR', 1), ('Entrega de turnos - Jefe de turno COR', 2),
             ('Entrega de turnos - Operador MT', 3), ('Entrega de turnos - Operador Descargo', 4)) AS v(nombre, rol_id)
JOIN usu_usuarioperfil p ON p.nombre = v.nombre
WHERE NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_perfil_rol" r WHERE r.codperfil = p.cod);

-- El perfil Administrador (si existe y aún no tiene rol de turnos) entra como Responsable COR.
INSERT INTO "SphaerAI_turnos_perfil_rol" (codperfil, rol_id)
SELECT p.cod, 1 FROM usu_usuarioperfil p
WHERE p.nombre = 'Administrador'
  AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_perfil_rol" r WHERE r.codperfil = p.cod);

COMMIT;

SELECT p.cod AS codperfil, p.nombre AS perfil, r.rol_id
FROM "SphaerAI_turnos_perfil_rol" r JOIN usu_usuarioperfil p ON p.cod = r.codperfil
ORDER BY r.rol_id, p.cod;
