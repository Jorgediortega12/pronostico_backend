// Prueba de integración del catálogo de activos: importar el Excel (dos veces), permisos y lo que ofrecen los formularios.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// y la ruta del Excel en CATALOGO_XLSX (y CATALOGO_EMPRESA, por defecto AFINIA).
// Crea zonas, secciones y subestaciones en la base: usar solo en una base de pruebas.
// Uso: CATALOGO_XLSX=/ruta/Catalogo.xlsx node scripts/entrega_turnos/probar_catalogo.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import TurnosAdminService from "../../src/services/turnos.admin.service.js";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosCatalogoService from "../../src/services/turnos.catalogo.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const cat = TurnosCatalogoService.getInstance();
const adm = TurnosAdminService.getInstance();
const reg = TurnosRegistrosService.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;
const uno = async (sql) => (await q(sql))[0];
const archivo = readFileSync(e.CATALOGO_XLSX);
const empresa = e.CATALOGO_EMPRESA ?? "AFINIA";

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo, `debía fallar con ${codigo}`);
});

const admin = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const rol3 = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id IN (3,5,6) AND u.estado='On' ORDER BY u.cod DESC LIMIT 1`)).cod);

let primera;
await caso("importar: crea zonas, secciones, subestaciones y activos", async () => {
  primera = await cat.importar(S, admin, archivo, { empresa });
  assert.ok(primera.resumen.subestaciones > 0 && primera.resumen.circuitos > 0 && primera.resumen.transformadores > 0); // si ya estaba importado, nada es «nuevo»
  assert.equal(primera.resumen.subestaciones, primera.subestaciones_nuevas + primera.subestaciones_actualizadas);
});
await caso("importar otra vez no duplica nada", async () => {
  const antes = await uno(`SELECT (SELECT count(*)::int FROM "SphaerAI_turnos_subestacion") s, (SELECT count(*)::int FROM "SphaerAI_turnos_activo") a, (SELECT count(*)::int FROM "SphaerAI_turnos_seccion") sec, (SELECT count(*)::int FROM "SphaerAI_turnos_zona") z`);
  const r = await cat.importar(S, admin, archivo, { empresa });
  const despues = await uno(`SELECT (SELECT count(*)::int FROM "SphaerAI_turnos_subestacion") s, (SELECT count(*)::int FROM "SphaerAI_turnos_activo") a, (SELECT count(*)::int FROM "SphaerAI_turnos_seccion") sec, (SELECT count(*)::int FROM "SphaerAI_turnos_zona") z`);
  assert.deepEqual(despues, antes);
  assert.equal(r.subestaciones_nuevas, 0);
  assert.equal(r.activos_nuevos, 0);
  assert.equal(r.zonas_nuevas + r.secciones_nuevas, 0);
});
await caso("cada subestación queda en una sección con zona", async () => {
  const sin = await uno(`SELECT count(*)::int n FROM "SphaerAI_turnos_subestacion" s LEFT JOIN "SphaerAI_turnos_seccion" sec ON sec.id=s.seccion_id WHERE sec.zona_id IS NULL AND s.estado=1`);
  assert.equal(sin.n, 0);
});
await caso("el administrador lista y busca", async () => {
  const todo = await cat.admin(S, admin);
  assert.ok(todo.subestaciones.length > 50);
  const uno1 = await cat.admin(S, admin, { buscar: todo.subestaciones[0].nombre.slice(0, 4) });
  assert.ok(uno1.subestaciones.length >= 1);
  const act = await cat.activos(S, admin, todo.subestaciones.find((s) => s.circuitos > 0).id);
  assert.ok(act.length > 0);
});
await falla("un operador no puede importar ni ver la administración", () => cat.importar(S, rol3, archivo, { empresa }), 403);
await falla("un operador no ve la administración del catálogo", () => cat.admin(S, rol3), 403);
await falla("sin archivo", () => cat.importar(S, admin, Buffer.alloc(0), { empresa }), 400);
await falla("sin empresa", () => cat.importar(S, admin, archivo, {}), 400);
await falla("archivo que no es Excel", () => cat.importar(S, admin, Buffer.from("hola"), { empresa }), 400);
await falla("empresa que no está en el archivo", () => cat.importar(S, admin, archivo, { empresa: "NO EXISTE" }), 400);
await caso("formularios: subestaciones, circuitos de una subestación y todos los circuitos", async () => {
  const ses = await cat.subestaciones(S, rol3);
  assert.ok(ses.length > 50 && ses[0].nombre);
  const conCircuitos = (await cat.admin(S, admin)).subestaciones.find((s) => s.circuitos > 0);
  const cs = await cat.elementos(S, rol3, { subestacion: conCircuitos.nombre.toLowerCase(), campo: "circuito" });
  assert.ok(cs.length > 0 && cs.every((c) => c.tipo === "circuito" || c.tipo === "linea"));
  const el = await cat.elementos(S, rol3, { subestacion: conCircuitos.nombre, campo: "elemento" });
  assert.ok(el.length >= cs.length);
  const todos = await cat.elementos(S, rol3, { campo: "circuito" });
  assert.ok(todos.length > cs.length);
  assert.deepEqual(await cat.elementos(S, rol3, { campo: "elemento" }), []);
  const ids = (await q(`SELECT seccion_id AS id FROM "SphaerAI_turnos_subestacion" WHERE seccion_id IS NOT NULL ORDER BY seccion_id LIMIT 1`))[0].id;
  const deSeccion = await cat.subestaciones(S, rol3, { secciones: String(ids) });
  assert.ok(deSeccion.length > 0 && deSeccion.length < ses.length);
});
await caso("desactivar una subestación la quita de los formularios y se puede reactivar", async () => {
  const s = (await cat.admin(S, admin)).subestaciones[0];
  const antes = (await cat.subestaciones(S, rol3)).length;
  await cat.subestacionEstado(S, admin, s.id, 0);
  assert.equal((await cat.subestaciones(S, rol3)).length, antes - 1);
  await cat.subestacionEstado(S, admin, s.id, 1);
  assert.equal((await cat.subestaciones(S, rol3)).length, antes);
});
await caso("regiones: la importación las liga a las secciones de su departamento y el formulario las trae con sus secciones", async () => {
  const cfg = await adm.config(S, admin);
  const cordoba = cfg.regiones.find((r) => r.nombre.toUpperCase().startsWith("CORDOB"));
  assert.ok(cordoba && cordoba.secciones.length >= 1, "CORDOBA debería quedar ligada a sus secciones");
  const { catalogos } = await reg.modulos(S, rol3);
  assert.deepEqual(catalogos.ciudad_evento.find((r) => r.id === cordoba.id).secciones, cordoba.secciones);
});
await caso("regiones: crear con secciones, cambiarlas, dejarlas sin secciones y rechazar una sección que no existe", async () => {
  const cfg = await adm.config(S, admin);
  const secs = cfg.zonas.flatMap((z) => z.secciones).slice(0, 2).map((s) => s.id);
  const nombre = `REGION PRUEBA ${Date.now().toString(36)}`;
  let c = await adm.regionCrear(S, admin, { nombre, secciones: secs });
  const r = c.regiones.find((x) => x.nombre === nombre);
  assert.deepEqual(r.secciones, secs);
  c = await adm.regionEditar(S, admin, r.id, { secciones: [secs[0]] });
  assert.deepEqual(c.regiones.find((x) => x.id === r.id).secciones, [secs[0]]);
  c = await adm.regionEditar(S, admin, r.id, { nombre: `${nombre} B` }); // sin tocar las secciones
  assert.deepEqual(c.regiones.find((x) => x.id === r.id).secciones, [secs[0]]);
  c = await adm.regionEditar(S, admin, r.id, { secciones: [] });
  assert.deepEqual(c.regiones.find((x) => x.id === r.id).secciones, []);
  await assert.rejects(() => adm.regionEditar(S, admin, r.id, { secciones: [99999999] }), (err) => err.statusCode === 400);
  await adm.regionEliminar(S, admin, r.id);
});
await falla("estado inválido", () => cat.subestacionEstado(S, admin, 1, 7), 400);
await falla("subestación inexistente", () => cat.subestacionEstado(S, admin, 99999999, 1), 404);

console.log(`\n${ok} casos OK${process.exitCode ? " (con fallas)" : ""}`);
process.exit(process.exitCode ?? 0);
