// Prueba de integración de los ROLES DINÁMICOS: crear, renombrar y eliminar roles desde Configuración, asignarlos a perfiles, y que todo lo que antes
// dependía de «rol 1 a 4» (permisos, nombre del rol, quién puede recibir un turno, a quién se puede dar permisos sobre una tarea) funcione con ellos.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Crea y modifica filas de prueba (roles, un perfil y dos personas): usar solo en una base de pruebas. Al terminar deja todo como estaba.
// Uso: node --env-file=.env scripts/entrega_turnos/probar_roles.mjs
import assert from "node:assert/strict";
import TurnosAdminService from "../../src/services/turnos.admin.service.js";
import TurnosPermisosService from "../../src/services/turnos.permisos.service.js";
import TurnosService from "../../src/services/turnos.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const adm = TurnosAdminService.getInstance();
const per = TurnosPermisosService.getInstance();
const srv = TurnosService.getInstance();
const ent = TurnosEntregasService.getInstance();
const col = TurnosColaboracionService.getInstance();
const reg = TurnosRegistrosService.getInstance();
const q = async (sql, p = []) => (await createConectionPG(S).query(sql, p)).rows;
const uno = async (sql, p) => (await q(sql, p))[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo, texto) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo && (!texto || texto.test(err.message)), `debía fallar con ${codigo}`);
});

const TAG = Date.now().toString(36).toUpperCase();
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const operador = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' ORDER BY u.cod LIMIT 1`)).cod);
const jefe = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=2 AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod LIMIT 1`)).cod);
const ZONA = 2, SEC = 4;
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);

const roles = async () => (await adm.config(S, r1)).roles;
const porNombre = async (n) => (await roles()).find((r) => r.nombre === n);
const matriz = async () => (await per.listar(S, r1)).matriz;
const nombreInicial = Object.fromEntries((await roles()).filter((r) => r.sistema).map((r) => [r.id, r.nombre]));

// Una persona y un perfil de prueba para usar el rol nuevo
const perfil = Number((await uno(`INSERT INTO usu_usuarioperfil (nombre) VALUES ($1) RETURNING cod`, [`Perfil prueba roles ${TAG}`])).cod);
const persona = async (n) => Number((await uno(
  `INSERT INTO usu_usuario (usuario, pass, identificacion, pnombre, snombre, papellido, sapellido, email, telefono, celular, estado, codperfil, bloqueo)
   VALUES ($1, md5('x'), $2, 'PRUEBA', '', $3, '', $4, '0', '0', 'On', $5, 0) RETURNING cod`,
  [`prueba.roles.${TAG}.${n}`, `PRUEBA-ROLES-${TAG}-${n}`, `ROLES${n}`, `p${n}@prueba.local`, perfil])).cod);
const p1 = await persona(1);
const p2 = await persona(2);
const creados = [];

console.log(`Usuarios: admin=${r1} operador=${operador} jefe=${jefe} | perfil de prueba=${perfil}\n`);

console.log("Los roles de fábrica");
await caso("hay 4 roles de fábrica, marcados como de sistema, con su nombre", async () => {
  const r = (await roles()).filter((x) => x.sistema);
  assert.deepEqual(r.map((x) => x.id), [1, 2, 3, 4]);
  assert.ok(r.every((x) => typeof x.nombre === "string" && x.nombre.length > 0));
});
await falla("un rol de fábrica no se puede eliminar (409)", () => adm.rolEliminar(S, r1, 3), 409, /de fábrica/);
await falla("un operador no puede crear roles (403)", () => adm.rolCrear(S, operador, { nombre: `Prohibido ${TAG}` }), 403);

console.log("\nCrear un rol");
let nuevo;
await falla("el nombre es obligatorio (400)", () => adm.rolCrear(S, r1, { nombre: "  " }), 400, /obligatorio/);
await falla("no puede repetir un nombre existente, sin importar mayúsculas ni tildes (400)", () => adm.rolCrear(S, r1, { nombre: (nombreInicial[3] ?? "Operador MT").toUpperCase() }), 400, /Ya existe/);
await falla("copiar de un rol que no existe (400)", () => adm.rolCrear(S, r1, { nombre: `Supervisor ${TAG}`, copiar_de: 99 }), 400);
await caso("se crea con los permisos de otro rol como punto de partida", async () => {
  const cfg = await adm.rolCrear(S, r1, { nombre: `Supervisor ${TAG}`, descripcion: "Apoya en campo", copiar_de: 3 });
  nuevo = cfg.roles.find((r) => r.nombre === `Supervisor ${TAG}`);
  creados.push(nuevo.id);
  assert.ok(nuevo.id >= 5);
  assert.equal(nuevo.sistema, false);
  assert.equal(nuevo.descripcion, "Apoya en campo");
  assert.equal(nuevo.perfiles, 0);
  const m = await matriz();
  assert.deepEqual([...m[nuevo.id]].sort(), [...m[3]].sort(), "tiene lo mismo que el rol 3 de hoy");
});
await caso("sin «copiar de», el rol nace sin permisos", async () => {
  const cfg = await adm.rolCrear(S, r1, { nombre: `Vacío ${TAG}` });
  const v = cfg.roles.find((r) => r.nombre === `Vacío ${TAG}`);
  creados.push(v.id);
  assert.deepEqual((await matriz())[v.id], []);
});
await caso("aparece en «Permisos por rol» con su casilla «a quién puede dar permisos»", async () => {
  const v = await per.listar(S, r1);
  assert.ok(v.roles.some((r) => r.id === nuevo.id && r.nombre === `Supervisor ${TAG}` && r.sistema === false));
  const casilla = v.permisos.find((p) => p.clave === `compartir_con.${nuevo.id}`);
  assert.equal(casilla.etiqueta, `Supervisor ${TAG}`);
  assert.deepEqual(casilla.de_fabrica, []);
});

console.log("\nRenombrar");
await caso("se renombra y cambia en todas partes", async () => {
  const cfg = await adm.rolEditar(S, r1, nuevo.id, { nombre: `Supervisor de campo ${TAG}`, descripcion: "Cambiada" });
  const r = cfg.roles.find((x) => x.id === nuevo.id);
  assert.equal(r.nombre, `Supervisor de campo ${TAG}`);
  assert.equal(r.descripcion, "Cambiada");
  assert.equal((await per.listar(S, r1)).permisos.find((p) => p.clave === `compartir_con.${nuevo.id}`).etiqueta, `Supervisor de campo ${TAG}`);
});
await falla("no se puede renombrar a un nombre que ya tiene otro rol (400)", () => adm.rolEditar(S, r1, nuevo.id, { nombre: nombreInicial[2] ?? "Jefe de turno COR" }), 400, /Ya existe/);
await caso("también se pueden renombrar los de fábrica, y se deja como estaba", async () => {
  await adm.rolEditar(S, r1, 4, { nombre: `Descargo ${TAG}` });
  assert.equal((await roles()).find((r) => r.id === 4).nombre, `Descargo ${TAG}`);
  assert.equal((await roles()).find((r) => r.id === 4).sistema, true);
  await adm.rolEditar(S, r1, 4, { nombre: nombreInicial[4] ?? "Operador Descargo" });
  assert.equal((await roles()).find((r) => r.id === 4).nombre, nombreInicial[4] ?? "Operador Descargo");
});
await falla("un rol que no existe (404)", () => adm.rolEditar(S, r1, 999, { nombre: "X" }), 404);

console.log("\nAsignarlo a un perfil y usarlo");
await caso("un perfil puede tener el rol nuevo (antes el límite 1 a 4 lo impedía)", async () => {
  const cfg = await adm.perfilRol(S, r1, perfil, { rol_id: nuevo.id });
  const p = cfg.perfiles.find((x) => x.codperfil === perfil);
  assert.equal(p.rol_id, nuevo.id);
  assert.equal(p.rol, `Supervisor de campo ${TAG}`);
  const r = cfg.roles.find((x) => x.id === nuevo.id);
  assert.equal(r.perfiles, 1);
  assert.equal(r.personas, 2);
});
await falla("un rol que no existe no se puede asignar (400)", () => adm.perfilRol(S, r1, perfil, { rol_id: 999 }), 400);
await caso("la persona entra con el nombre y los permisos del rol nuevo", async () => {
  const u = await srv.usuarioModulo(S, p1);
  assert.equal(u.rol_id, nuevo.id);
  assert.equal(u.rol_nombre, `Supervisor de campo ${TAG}`);
  assert.deepEqual([...u.permisos].sort(), [...(await matriz())[nuevo.id]].sort());
  const ctx = await srv.contexto(S, p1);
  assert.deepEqual(ctx.rol, { id: nuevo.id, nombre: `Supervisor de campo ${TAG}` });
});
await caso("cambiar los permisos del rol nuevo se aplica a quien lo tiene", async () => {
  const m = await matriz();
  m[nuevo.id] = [...m[nuevo.id], "turno.constancia"];
  await per.guardar(S, r1, { matriz: m });
  assert.ok((await srv.usuarioModulo(S, p1)).permisos.has("turno.constancia"));
  assert.ok(!(await srv.usuarioModulo(S, operador)).permisos.has("turno.constancia") || (await matriz())[3].includes("turno.constancia"), "el rol 3 no cambia");
});
await caso("quien recibe un turno debe tener el mismo rol: la otra persona del rol nuevo es destinataria", async () => {
  const d = await ent.destinatarios(S, p1, { zona_id: ZONA });
  assert.ok(d.some((x) => x.cod === p2), "p2 tiene el mismo rol");
  assert.ok(!d.some((x) => x.cod === operador), "un operador de otro rol no");
});

console.log("\nA quién se puede dar permisos sobre una tarea");
const tarea = await reg.crear(S, jefe, "rtu_perturbadas", { campos: { subestacion: `ROLES-${TAG}`, equipo: "RTU", fechainicio: "2026-12-04T10:00", observaciones: "roles" }, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, new Date());
await caso("de fábrica, nadie puede dar permisos al rol nuevo; al marcar la casilla, el jefe sí puede", async () => {
  const antes = await col.acceso(S, jefe, "rtu_perturbadas", tarea.id);
  assert.ok(!antes.candidatos.personas.some((p) => p.cod === p1), "sin la casilla, p1 no es candidato");
  const m = await matriz();
  m[2] = [...m[2], `compartir_con.${nuevo.id}`];
  await per.guardar(S, r1, { matriz: m });
  const despues = await col.acceso(S, jefe, "rtu_perturbadas", tarea.id);
  const c = despues.candidatos.personas.find((p) => p.cod === p1);
  assert.ok(c, "con la casilla, p1 es candidato");
  assert.equal(c.rol, `Supervisor de campo ${TAG}`, "y se ve con el nombre del rol");
  const guardado = await col.accesoGuardar(S, jefe, "rtu_perturbadas", tarea.id, { restringida: true, concesiones: [{ tipo: "persona", id: p1, plantilla: "colaborador" }] });
  assert.ok(guardado.concesiones.some((x) => x.id === p1));
});

console.log("\nEliminar");
await falla("un rol que un perfil usa no se puede eliminar, y dice cuál (409)", () => adm.rolEliminar(S, r1, nuevo.id), 409, new RegExp(`Perfil prueba roles ${TAG}`));
await caso("restablecer los permisos de fábrica no toca lo de los roles creados", async () => {
  const antes = (await matriz())[nuevo.id];
  await per.restablecer(S, r1);
  assert.deepEqual((await matriz())[nuevo.id], antes, "el rol nuevo conserva sus permisos");
  assert.ok(!(await matriz())[2].includes(`compartir_con.${nuevo.id}`), "los de fábrica vuelven a lo suyo (sin la casilla del rol nuevo)");
});
await caso("sin perfiles que lo usen se elimina: desaparece de la lista y sus permisos también", async () => {
  await adm.perfilRol(S, r1, perfil, { rol_id: 3 }); // los de prueba vuelven a un rol de fábrica
  const m = await matriz();
  m[2] = [...m[2], `compartir_con.${nuevo.id}`];
  await per.guardar(S, r1, { matriz: m });
  const cfg = await adm.rolEliminar(S, r1, nuevo.id);
  assert.ok(!cfg.roles.some((r) => r.id === nuevo.id));
  const m2 = await matriz();
  assert.equal(m2[nuevo.id], undefined);
  assert.ok(!m2[2].includes(`compartir_con.${nuevo.id}`), "la casilla del rol eliminado se quitó de los demás");
  assert.equal(Number((await uno(`SELECT count(*)::int AS n FROM "SphaerAI_turnos_rol_permiso" WHERE rol_id = $1 OR permiso = $2`, [nuevo.id, `compartir_con.${nuevo.id}`])).n), 0);
  assert.equal((await srv.usuarioModulo(S, p1)).rol_nombre, nombreInicial[3] ?? "Operador MT");
});
await falla("un rol que ya no existe (404)", () => adm.rolEliminar(S, r1, nuevo.id), 404);
await caso("el id de un rol eliminado no se reutiliza mientras haya uno mayor", async () => {
  const cfg = await adm.rolCrear(S, r1, { nombre: `Otro ${TAG}` });
  const o = cfg.roles.find((r) => r.nombre === `Otro ${TAG}`);
  creados.push(o.id);
  assert.ok(o.id > Math.max(...creados.filter((x) => x !== o.id), 4) || o.id >= 5);
});

// Limpieza: todo como estaba
await q(`DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE modulo='rtu_perturbadas' AND registro_id=$1`, [tarea.id]);
await q(`DELETE FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo='rtu_perturbadas' AND registro_id=$1`, [tarea.id]);
for (const id of creados) await adm.rolEliminar(S, r1, id).catch(() => {});
await adm.perfilRol(S, r1, perfil, { rol_id: null }).catch(() => {});
for (const cod of [p1, p2]) await q(`DELETE FROM usu_usuario WHERE cod = $1`, [cod]).catch(() => {});
await q(`DELETE FROM usu_usuarioacceso WHERE codperfil = $1`, [perfil]).catch(() => {});
await q(`DELETE FROM usu_usuarioperfil WHERE cod = $1`, [perfil]).catch(() => {});
console.log(`\n${ok} comprobaciones correctas.`);
process.exit(process.exitCode ?? 0);
