// Prueba de integración de la asignación de zonas a varias personas a la vez (Configuración → Personas y zonas).
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Cambia asignaciones de dos personas de la base y las deja como estaban: usar solo en una base de pruebas con al menos una zona con secciones.
// Uso: node scripts/entrega_turnos/probar_asignaciones_lote.mjs
import assert from "node:assert/strict";
import TurnosAdminService from "../../src/services/turnos.admin.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const adm = TurnosAdminService.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};

const admin = Number((await q(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=1 AND u.estado='On' ORDER BY u.cod LIMIT 1`))[0].cod);
const [p1, p2] = (await q(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id IN (2,3) AND u.estado='On' ORDER BY u.cod LIMIT 2`)).map((r) => Number(r.cod));
const cfg = await adm.config(S, admin);
const zona = cfg.zonas.find((z) => z.estado === 1 && z.secciones.filter((s) => s.estado === 1).length >= 2);
assert.ok(zona, "hace falta una zona activa con al menos 2 secciones activas");
const [s1, s2] = zona.secciones.filter((s) => s.estado === 1);
const originales = (await adm.usuarios(S, admin)).usuarios.filter((u) => [p1, p2].includes(u.cod));
const de = async (cod) => (await adm.usuarios(S, admin)).usuarios.find((u) => u.cod === cod).asignaciones;

try {
  await caso("reemplazar: las dos personas quedan con la misma sección", async () => {
    await adm.asignacionesLote(S, admin, { usuarios: [p1, p2], asignaciones: [{ zona_id: zona.id, seccion_id: s1.id }] });
    assert.deepEqual(await de(p1), [{ zona_id: zona.id, seccion_id: s1.id }]);
    assert.deepEqual(await de(p2), [{ zona_id: zona.id, seccion_id: s1.id }]);
  });
  await caso("agregar: suma otra sección sin quitar la que tenían", async () => {
    await adm.asignacionesLote(S, admin, { usuarios: [p1, p2], asignaciones: [{ zona_id: zona.id, seccion_id: s2.id }], modo: "agregar" });
    for (const p of [p1, p2]) assert.deepEqual((await de(p)).map((a) => a.seccion_id).sort(), [s1.id, s2.id].sort());
  });
  await caso("agregar la zona completa absorbe las secciones sueltas", async () => {
    await adm.asignacionesLote(S, admin, { usuarios: [p1], asignaciones: [{ zona_id: zona.id, seccion_id: null }], modo: "agregar" });
    assert.deepEqual(await de(p1), [{ zona_id: zona.id, seccion_id: null }]);
  });
  await caso("lista vacía: las dos quedan sin restricción", async () => {
    await adm.asignacionesLote(S, admin, { usuarios: [p1, p2], asignaciones: [] });
    assert.deepEqual(await de(p1), []);
    assert.deepEqual(await de(p2), []);
  });
  await caso("todo o nada: si una persona no existe, nadie cambia", async () => {
    await adm.asignacionesLote(S, admin, { usuarios: [p1], asignaciones: [{ zona_id: zona.id, seccion_id: s1.id }] });
    await assert.rejects(() => adm.asignacionesLote(S, admin, { usuarios: [p2, 99999999], asignaciones: [{ zona_id: zona.id, seccion_id: s2.id }] }), (err) => err.statusCode === 404);
    assert.deepEqual(await de(p2), [], "p2 no debió cambiar");
  });
  await caso("validaciones: sin personas, sección de otra zona y lista inválida", async () => {
    await assert.rejects(() => adm.asignacionesLote(S, admin, { usuarios: [], asignaciones: [] }), (err) => err.statusCode === 400);
    await assert.rejects(() => adm.asignacionesLote(S, admin, { usuarios: [p1], asignaciones: [{ zona_id: zona.id, seccion_id: 99999999 }] }), (err) => err.statusCode === 400);
    await assert.rejects(() => adm.asignacionesLote(S, admin, { usuarios: [p1], asignaciones: "x" }), (err) => err.statusCode === 400);
  });
} finally {
  for (const u of originales) await adm.asignacionesLote(S, admin, { usuarios: [u.cod], asignaciones: u.asignaciones });
}
console.log(`\n${ok} casos OK${process.exitCode ? " (con fallas)" : ""}`);
process.exit(process.exitCode ?? 0);
