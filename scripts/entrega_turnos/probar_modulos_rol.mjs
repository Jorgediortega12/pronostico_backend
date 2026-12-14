// Prueba de integración de «módulos de turnos por rol»: qué módulos de registro ve cada rol (menú) y que se bloquean también por la API.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Cambia los permisos del rol 3 y al terminar los deja como estaban (restablece los permisos de fábrica): usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_modulos_rol.mjs
import assert from "node:assert/strict";
import TurnosService from "../../src/services/turnos.service.js";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosPermisosService from "../../src/services/turnos.permisos.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import TurnosConsultasService from "../../src/services/turnos.consultas.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const tur = TurnosService.getInstance();
const reg = TurnosRegistrosService.getInstance();
const perm = TurnosPermisosService.getInstance();
const col = TurnosColaboracionService.getInstance();
const con = TurnosConsultasService.getInstance();
const uno = async (sql) => (await createConectionPG(S).query(sql)).rows[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo, `debía fallar con ${codigo}`);
});

const admin = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=1 AND u.estado='On' ORDER BY u.cod LIMIT 1`)).cod);
const op = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' ORDER BY u.cod LIMIT 1`)).cod);
const claves = async (cod) => (await reg.modulos(S, cod)).modulos.map((m) => m.clave);
const matrizActual = async () => Object.fromEntries(Object.entries((await perm.listar(S, admin)).matriz).map(([k, v]) => [k, [...v]]));

try {
  await caso("de fábrica el operador ve todos los módulos (menú, contexto y listado)", async () => {
    const todos = await claves(op);
    assert.ok(todos.length >= 12 && todos.includes("eventos"));
    assert.equal((await tur.contexto(S, op)).modulos.length, todos.length);
    await reg.listar(S, op, "eventos", {});
  });

  await caso("el rol 3 sin «eventos»: desaparece del menú y del contexto", async () => {
    const m = await matrizActual();
    m[3] = m[3].filter((p) => p !== "modulo.eventos");
    await perm.guardar(S, admin, { matriz: m });
    assert.ok(!(await claves(op)).includes("eventos"));
    assert.ok(!(await tur.contexto(S, op)).modulos.some((x) => x.clave === "eventos"));
    assert.ok((await claves(op)).includes("sobrecargas"), "los demás siguen");
  });
  await falla("listar por la API da 403", () => reg.listar(S, op, "eventos", {}), 403);
  await falla("crear por la API da 403", () => reg.crear(S, op, "eventos", {}), 403);
  await falla("obtener por la API da 403", () => reg.obtener(S, op, "eventos", 1), 403);
  await falla("sugerencias por la API da 403", () => reg.sugerencias(S, op, "eventos", "subestacion"), 403);
  await falla("preparar la colaboración del módulo da 403", () => col.preparar(S, op, "eventos", {}), 403);
  await falla("consultar pidiendo ese módulo da 403", () => con.consultar(S, op, { modulos: "eventos" }), 403);
  await caso("el operador sigue usando los otros módulos y el administrador sigue viendo eventos", async () => {
    await reg.listar(S, op, "sobrecargas", {});
    assert.ok((await claves(admin)).includes("eventos"));
  });
} finally {
  await perm.restablecer(S, admin);
}
await caso("al restablecer, el rol 3 vuelve a ver eventos", async () => {
  assert.ok((await claves(op)).includes("eventos"));
});

console.log(`\n${ok} casos OK${process.exitCode ? " (con fallas)" : ""}`);
process.exit(process.exitCode ?? 0);
