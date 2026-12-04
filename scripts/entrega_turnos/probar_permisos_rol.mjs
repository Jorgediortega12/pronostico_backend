// Prueba de integración de los permisos por rol editables (Configuración → «Permisos por rol»): lectura, guardado, efecto real sobre lo que cada rol
// puede hacer (anular, editar, informe diario, compartir tareas, a quién dar permisos), salvaguardas, auditoría y «restablecer».
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo, CREATE TABLE, INSERT/UPDATE/DELETE en rol_permiso, en rtu_perturbadas y en auditoría.
// Crea y borra la tabla de ajustes de esa base: usar solo en una base de pruebas. Uso: node scripts/entrega_turnos/probar_permisos_rol.mjs
import assert from "node:assert/strict";
import TurnosPermisosService from "../../src/services/turnos.permisos.service.js";
import TurnosService from "../../src/services/turnos.service.js";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import { invalidarAjustes } from "../../src/services/turnos.permisosRol.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const perm = TurnosPermisosService.getInstance();
const tur = TurnosService.getInstance();
const reg = TurnosRegistrosService.getInstance();
const col = TurnosColaboracionService.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;
const uno = async (sql) => (await q(sql))[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo, texto) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo && (!texto || texto.test(err.message)), `debía fallar con ${codigo}`);
});

const porRol = async (rol, salto) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const jefe = await porRol(2, 0);
const o3 = await porRol(3, 0), o3b = await porRol(3, 1);
// Operador de Descargo (rol 4): la base de pruebas puede no tener ninguno; se crea una persona temporal con el perfil de ese rol.
const perfil4 = Number((await uno(`SELECT codperfil AS c FROM "SphaerAI_turnos_perfil_rol" WHERE rol_id=4 LIMIT 1`)).c);
const TAGU = Date.now().toString(36).toUpperCase();
const o4 = Number((await uno(`INSERT INTO usu_usuario (usuario, pass, identificacion, pnombre, papellido, estado, codperfil, bloqueo) VALUES ('zzperm${TAGU.toLowerCase()}', md5('x'), 'ZZ-PERM-${TAGU}', 'ZZ', 'PERMISOS', 'On', ${perfil4}, 0) RETURNING cod`)).cod);
await q(`INSERT INTO "SphaerAI_turnos_usuario" (usuario_cod) VALUES (${o4})`);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const TAG = Date.now().toString(36).toUpperCase();
const AHORA = new Date("2026-11-24T15:30:00-05:00");
const M = "rtu_perturbadas";
const crear = (cod, extra = {}) => reg.crear(S, cod, M, { campos: { subestacion: `ZZ PERM ${TAG}`, equipo: "Eq", fechainicio: "2026-11-24T10:00", observaciones: `prueba permisos ${TAG}` }, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, ...extra }, AHORA);
const tabla = '"SphaerAI_turnos_rol_permiso"';
const guardarCon = async (cambia) => {
  const v = await perm.listar(S, r1);
  const m = Object.fromEntries(Object.entries(v.matriz).map(([k, l]) => [k, [...l]]));
  cambia(m);
  return perm.guardar(S, r1, { matriz: m });
};
const dar = (m, rol, p) => { if (!m[rol].includes(p)) m[rol].push(p); };
const quitar = (m, rol, p) => { m[rol] = m[rol].filter((x) => x !== p); };

console.log(`Usuarios: rol1=${r1} jefe=${jefe} o3=${o3} o3b=${o3b} o4=${o4}  TAG=${TAG}\n`);

await q(`DROP TABLE IF EXISTS ${tabla}`);
invalidarAjustes(S);

console.log("Sin la tabla (empresa sin esta mejora instalada)");
await caso("todo funciona con los permisos de fábrica", async () => {
  const v = await perm.listar(S, r1);
  assert.equal(v.personalizado, false);
  assert.ok(v.matriz[3].includes("registros.editar") && !v.matriz[3].includes("registros.anular") && v.matriz[1].includes("registros.anular"));
  assert.equal(v.roles.length, 4);
  assert.ok(v.permisos.every((p) => p.etiqueta && p.grupo && Array.isArray(p.de_fabrica)));
});
await caso("el contexto de un operador trae los permisos de fábrica", async () => {
  const c = await tur.contexto(S, o3);
  assert.ok(c.permisos.includes("registros.editar") && !c.permisos.includes("registros.anular"));
});
await falla("un operador no ve la matriz (403)", () => perm.listar(S, o3), 403);
await falla("ni la cambia (403)", () => perm.guardar(S, o3, { matriz: {} }), 403);
await falla("ni la restablece (403)", () => perm.restablecer(S, o3), 403);

console.log("\nValidación");
await falla("sin matriz (400)", () => perm.guardar(S, r1, {}), 400, /Falta la matriz/);
await falla("un permiso que no existe (400)", () => guardarCon((m) => m[2].push("puede.todo")), 400, /no existe/);
await falla("un rol sin lista (400)", async () => { const v = await perm.listar(S, r1); const m = { ...v.matriz }; delete m[4]; return perm.guardar(S, r1, { matriz: m }); }, 400, /Operador Descargo/);
await falla("editar sin poder ver (400)", () => guardarCon((m) => quitar(m, 3, "registros.ver")), 400, /también debe poder ver/);
await caso("tras los rechazos no se guardó nada", async () => assert.equal(Number((await uno(`SELECT count(*) AS n FROM ${tabla}`).catch(() => ({ n: 0 }))).n), 0));

console.log("\nCambiar permisos");
let tarea;
await caso("se da «anular» al rol 3, se le quita «editar» al rol 4 y «informe diario» al rol 2", async () => {
  const v = await guardarCon((m) => { dar(m, 3, "registros.anular"); quitar(m, 4, "registros.editar"); quitar(m, 2, "informe.generar"); });
  assert.equal(v.personalizado, true);
  assert.ok(v.matriz[3].includes("registros.anular") && !v.matriz[4].includes("registros.editar") && !v.matriz[2].includes("informe.generar"));
  assert.equal(Number((await uno(`SELECT count(*) AS n FROM ${tabla}`)).n), 3, "solo se guardan las 3 diferencias");
});
await caso("el cambio se nota de inmediato en el contexto de cada rol", async () => {
  assert.ok((await tur.contexto(S, o3)).permisos.includes("registros.anular"));
  assert.ok(!(await tur.contexto(S, o4)).permisos.includes("registros.editar"));
  assert.ok(!(await tur.contexto(S, jefe)).permisos.includes("informe.generar"));
  assert.ok((await tur.contexto(S, r1)).permisos.includes("admin.editar"));
});
await caso("el operador del rol 3 ya puede anular un registro (antes solo el rol 1)", async () => {
  tarea = await crear(o3);
  await reg.anular(S, o3, M, tarea.id);
  assert.equal(Number((await uno(`SELECT estado FROM "SphaerAI_turnos_rtu_perturbadas" WHERE id=${tarea.id}`)).estado), -1);
});
await falla("el operador del rol 4 ya no puede editar (403)", async () => {
  const t = await crear(o3);
  tarea = t;
  return reg.actualizar(S, o4, M, t.id, { campos: { subestacion: `ZZ PERM ${TAG}`, equipo: "Otro", fechainicio: "2026-11-24T10:00", observaciones: "x" } });
}, 403);
await caso("el rol 4 conserva los demás permisos (crear y finalizar)", async () => {
  assert.ok((await tur.contexto(S, o4)).permisos.includes("registros.crear"));
});
await caso("el jefe sin «informe diario» no puede dejar una tarea fuera del informe (siempre queda marcada)", async () => {
  const t = await crear(jefe, { informediario: false });
  assert.equal((await reg.obtener(S, r1, M, t.id)).informediario, true);
});
await caso("el cambio queda en la auditoría, con lo que se dio y se quitó a cada rol", async () => {
  const a = await uno(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='admin_permisos_rol' ORDER BY id DESC LIMIT 1`);
  const cambios = typeof a.detalle === "string" ? JSON.parse(a.detalle).cambios : a.detalle.cambios;
  assert.deepEqual(cambios[3].dio, ["registros.anular"]);
  assert.deepEqual(cambios[4].quito, ["registros.editar"]);
  assert.deepEqual(cambios[2].quito, ["informe.generar"]);
});

console.log("\nSalvaguardas del Responsable COR");
await caso("aunque se intente quitarle la Configuración al rol 1, la conserva", async () => {
  const v = await guardarCon((m) => { quitar(m, 1, "admin.ver"); quitar(m, 1, "admin.editar"); });
  assert.ok(v.matriz[1].includes("admin.ver") && v.matriz[1].includes("admin.editar"));
  assert.ok((await perm.listar(S, r1)).bloqueados[1].includes("admin.editar"));
});
await caso("a otro rol sí se le puede dar acceso a la Configuración", async () => {
  await guardarCon((m) => { dar(m, 2, "admin.ver"); });
  assert.ok((await perm.listar(S, jefe)).matriz[2].includes("admin.ver"), "el jefe ya entra a ver la matriz");
  const matrizDelJefe = (await perm.listar(S, jefe)).matriz;
  await falla("pero sin «cambiar» no la modifica (403)", () => perm.guardar(S, jefe, { matriz: matrizDelJefe }), 403);
  await guardarCon((m) => { quitar(m, 2, "admin.ver"); });
});

console.log("\nColaboración según el rol");
let delJefe;
await caso("de fábrica un operador no puede compartir sus tareas y el jefe sí", async () => {
  const t = await crear(o3b);
  const a = await col.acceso(S, o3b, M, t.id);
  assert.equal(a.puede_compartir, false);
  const tj = await crear(jefe);
  delJefe = tj;
  assert.equal((await col.acceso(S, jefe, M, tj.id)).puede_compartir, true);
  assert.equal((await col.acceso(S, jefe, M, tj.id)).puede_abrir, true);
});
await caso("al darle «compartir» al rol 3, ese operador comparte y abre las suyas (y no las ajenas)", async () => {
  await guardarCon((m) => { dar(m, 3, "tareas.compartir"); });
  const mia = await crear(o3b);
  const a = await col.acceso(S, o3b, M, mia.id);
  assert.equal(a.puede_compartir, true);
  assert.equal(a.puede_abrir, true);
  assert.ok(a.candidatos.personas.length > 0, "le sale a quién darle permisos");
});
await caso("«a quién puede dar permisos»: al jefe se le quita el rol 4 y ya no lo ofrece", async () => {
  assert.ok((await col.acceso(S, jefe, M, delJefe.id)).candidatos.personas.some((p) => p.rol_id === 4), "antes lo ofrecía");
  await guardarCon((m) => { quitar(m, 2, "compartir_con.4"); });
  const personas = (await col.acceso(S, jefe, M, delJefe.id)).candidatos.personas;
  assert.ok(personas.length > 0 && personas.every((p) => p.rol_id !== 4), "solo operadores MT");
  await falla("y si lo intenta con un operador de descargo, se rechaza (400)", () => col.accesoGuardar(S, jefe, M, delJefe.id, { restringida: true, concesiones: [{ tipo: "persona", id: o4, plantilla: "solo_lectura" }] }), 400);
});

console.log("\nRestablecer");
await caso("deja todo como de fábrica y borra los ajustes", async () => {
  const v = await perm.restablecer(S, r1);
  assert.equal(v.personalizado, false);
  assert.equal(Number((await uno(`SELECT count(*) AS n FROM ${tabla}`)).n), 0);
  assert.ok(!v.matriz[3].includes("registros.anular") && v.matriz[4].includes("registros.editar") && v.matriz[2].includes("informe.generar"));
  assert.ok(!(await tur.contexto(S, o3)).permisos.includes("registros.anular"));
});
await falla("el operador del rol 3 vuelve a no poder anular (403)", async () => { const t = await crear(o3); return reg.anular(S, o3, M, t.id); }, 403);
await caso("la acción queda en la auditoría", async () => {
  const a = await uno(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='admin_permisos_rol' ORDER BY id DESC LIMIT 1`);
  assert.equal((typeof a.detalle === "string" ? JSON.parse(a.detalle) : a.detalle).restablecido, true);
});

// Limpieza: las tareas de prueba y la tabla de ajustes.
await q(`DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ PERM ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ PERM ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_aviso" WHERE registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ PERM ${TAG}') AND modulo='${M}'`).catch(() => {});
await q(`DELETE FROM "SphaerAI_turnos_auditoria" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ PERM ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ PERM ${TAG}'`);
await q(`DROP TABLE IF EXISTS ${tabla}`);
invalidarAjustes(S);
await q(`DELETE FROM "SphaerAI_turnos_auditoria" WHERE usuario_cod=${o4}`);
await q(`DELETE FROM "SphaerAI_turnos_usuario" WHERE usuario_cod=${o4}`);
await q(`DELETE FROM usu_usuario WHERE cod=${o4}`);

console.log(`\n${process.exitCode ? "HAY FALLAS" : "OK"}: ${ok} casos`);
process.exit(process.exitCode ?? 0);
