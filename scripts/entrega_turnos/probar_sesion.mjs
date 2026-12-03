// Prueba de integración de la «sesión» de un evento: el responsable (quien la creó) invita a otro jefe de turno como co-responsable, ese jefe suma a su propio
// equipo y los dos colaboran; cada quien solo cambia lo que agregó; si se quita al segundo jefe, también se va quien él sumó; el responsable no cambia.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Crea y borra filas de prueba (tarea, equipos): usar solo en una base de pruebas. Requiere 08_colaboracion.sql. Uso: node scripts/entrega_turnos/probar_sesion.mjs
import assert from "node:assert/strict";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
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

const porRol = async (rol, salto) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const A = await porRol(2, 0), B = await porRol(2, 1); // dos jefes de turno
const o1 = await porRol(3, 0), o2 = await porRol(3, 1), o3 = await porRol(3, 2), o4 = await porRol(3, 3);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const TAG = Date.now().toString(36).toUpperCase();
const AHORA = new Date("2026-11-24T15:30:00-05:00");
const M = "rtu_perturbadas";

const crear = (cod) => reg.crear(S, cod, M, { campos: { subestacion: `ZZ SESION ${TAG}`, equipo: "Eq", fechainicio: "2026-11-24T10:00", observaciones: `prueba sesión ${TAG}` }, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, AHORA);
const ve = async (cod, id) => (await reg.listar(S, cod, M, { zona_id: ZONA, estado: "1", limite: 500 })).filas.some((f) => f.id === id);
const guardar = (cod, id, restringida, concesiones) => col.accesoGuardar(S, cod, M, id, { restringida, concesiones });
const equipoDe = (c, nombre) => c.equipos.find((x) => x.nombre === nombre);
const fila = (acceso, tipo, id) => acceso.concesiones.find((c) => c.tipo === tipo && c.id === id);

console.log(`Usuarios: jefe A=${A} jefe B=${B} o1=${o1} o2=${o2} o3=${o3} o4=${o4} rol1=${r1}  TAG=${TAG}\n`);

const eqA = equipoDe(await col.equipoCrear(S, A, { nombre: `ZZ EQA ${TAG}`, miembros: [o1] }), `ZZ EQA ${TAG}`);
const eqB = equipoDe(await col.equipoCrear(S, B, { nombre: `ZZ EQB ${TAG}`, miembros: [o2, o3] }), `ZZ EQB ${TAG}`);
const T = await crear(A);

console.log("El responsable invita a otro jefe");
await caso("mientras la tarea es abierta, la ve toda la zona (como siempre)", async () => {
  assert.equal(await ve(B, T.id), true);
});
await caso("A restringe la tarea e invita a B como co-responsable (de fábrica un jefe puede invitar a otro jefe)", async () => {
  const a = await guardar(A, T.id, true, [{ tipo: "persona", id: B, plantilla: "coresponsable" }]);
  const f = fila(a, "persona", B);
  assert.deepEqual(f.permisos, ["ver", "editar", "finalizar", "historial", "delegar"]);
  assert.equal(f.plantilla, "coresponsable");
  assert.equal(f.otorgado_por.cod, A, "queda registrado quién lo invitó");
  assert.equal(f.puedo_cambiar, true, "A puede cambiar lo que dio");
});
await caso("el responsable sigue siendo A (creador y quien la tiene a cargo), visto por A y por B", async () => {
  const deA = await col.acceso(S, A, M, T.id);
  assert.equal(deA.responsable.cod, A);
  assert.equal(deA.creador.cod, A);
  assert.equal(deA.soy_responsable, true);
  const deB = await col.acceso(S, B, M, T.id);
  assert.equal(deB.responsable.cod, A, "invitar a B no lo hace responsable");
  assert.equal(deB.soy_responsable, false);
});
await falla("un operador no puede invitar a nadie a una tarea suya, y menos a un jefe (403)", async () => {
  const t = await crear(o1);
  return guardar(o1, t.id, true, [{ tipo: "persona", id: B, plantilla: "solo_lectura" }]);
}, 403);

console.log("\nEl otro jefe arma su equipo");
await caso("B puede compartir la tarea, pero no dejarla abierta a todos (eso es del responsable)", async () => {
  const a = await col.acceso(S, B, M, T.id);
  assert.equal(a.puede_compartir, true);
  assert.equal(a.puede_abrir, false);
  assert.ok(a.candidatos.equipos.some((e) => e.id === eqB.id), "ofrece su equipo");
  assert.ok(!a.candidatos.equipos.some((e) => e.id === eqA.id), "no el equipo de A");
});
await caso("B suma su equipo (con la plantilla Colaborador) y esas personas ya ven y operan la tarea", async () => {
  assert.equal(await ve(o2, T.id), false, "antes no la veían");
  const a = await guardar(B, T.id, true, [{ tipo: "persona", id: B, plantilla: "coresponsable" }, { tipo: "equipo", id: eqB.id, plantilla: "colaborador" }]);
  const f = fila(a, "equipo", eqB.id);
  assert.equal(f.otorgado_por.cod, B, "queda registrado que lo sumó B");
  assert.equal(f.puedo_cambiar, true, "B puede cambiar lo suyo");
  assert.equal(fila(a, "persona", B).puedo_cambiar, false, "pero no la invitación que le hizo A");
  assert.equal(await ve(o2, T.id), true);
  assert.equal(await ve(o3, T.id), true);
  assert.equal(await ve(o1, T.id), false, "el equipo de A no tiene acceso aún");
});
await caso("B también puede sumar a una persona suelta", async () => {
  const a = await guardar(B, T.id, true, [{ tipo: "equipo", id: eqB.id, plantilla: "colaborador" }, { tipo: "persona", id: o4, plantilla: "solo_lectura" }]);
  assert.equal(fila(a, "persona", o4).otorgado_por.cod, B);
  assert.equal(await ve(o4, T.id), true);
});

console.log("\nCada quien cambia solo lo que agregó");
await falla("B no puede cambiar los permisos que le dio A (409)", () => guardar(B, T.id, true, [{ tipo: "persona", id: B, plantilla: "coordinador" }, { tipo: "equipo", id: eqB.id, plantilla: "colaborador" }]), 409, /solo esa persona o el responsable/);
await caso("si B manda la lista sin su propia invitación, la invitación se conserva (no puede quitársela)", async () => {
  const a = await guardar(B, T.id, true, [{ tipo: "equipo", id: eqB.id, plantilla: "colaborador" }]);
  assert.ok(fila(a, "persona", B), "B sigue invitado");
  assert.ok(!fila(a, "persona", o4), "lo que B sacó de su lista se quitó (o4)");
  assert.equal(await ve(o4, T.id), false);
});
await falla("B no puede dejar la tarea abierta a todos (403)", () => guardar(B, T.id, false, []), 403, /Solo el Responsable COR o el jefe de turno de la tarea/);
await caso("A suma su equipo; B, al guardar su lista, no se lo borra", async () => {
  await guardar(A, T.id, true, [{ tipo: "persona", id: B, plantilla: "coresponsable" }, { tipo: "equipo", id: eqB.id, plantilla: "colaborador" }, { tipo: "equipo", id: eqA.id, plantilla: "solo_lectura" }]);
  assert.equal(await ve(o1, T.id), true);
  const a = await guardar(B, T.id, true, [{ tipo: "equipo", id: eqB.id, plantilla: "colaborador" }]);
  assert.ok(fila(a, "equipo", eqA.id), "el equipo de A sigue");
  assert.equal(await ve(o1, T.id), true);
});
await caso("el responsable al guardar la lista completa no cambia quién agregó a cada quien", async () => {
  const a = await guardar(A, T.id, true, [{ tipo: "persona", id: B, plantilla: "coresponsable" }, { tipo: "equipo", id: eqB.id, plantilla: "colaborador" }, { tipo: "equipo", id: eqA.id, plantilla: "solo_lectura" }]);
  assert.equal(fila(a, "equipo", eqB.id).otorgado_por.cod, B, "sigue siendo de B");
  assert.equal(fila(a, "equipo", eqA.id).otorgado_por.cod, A);
});

console.log("\nQuitar al otro jefe");
await caso("al quitar a B se va también el equipo que él sumó, y se informa; lo de A se queda", async () => {
  const antesO2 = await ve(o2, T.id);
  assert.equal(antesO2, true);
  const a = await guardar(A, T.id, true, [{ tipo: "equipo", id: eqB.id, plantilla: "colaborador" }, { tipo: "equipo", id: eqA.id, plantilla: "solo_lectura" }]);
  assert.deepEqual(a.quitados_por_cascada.map((x) => x.id), [eqB.id], "se informa que también se quitó el equipo de B");
  assert.ok(!fila(a, "persona", B) && !fila(a, "equipo", eqB.id));
  assert.ok(fila(a, "equipo", eqA.id));
  assert.equal(await ve(B, T.id), false, "B ya no ve la tarea");
  assert.equal(await ve(o2, T.id), false);
  assert.equal(await ve(o3, T.id), false);
  assert.equal(await ve(o1, T.id), true);
  assert.equal((await col.acceso(S, A, M, T.id)).responsable.cod, A, "el responsable sigue siendo A");
});
await falla("B ya no puede ver ni cambiar quién accede (403)", () => col.acceso(S, B, M, T.id), 403);
await caso("la cascada queda en la auditoría de la tarea", async () => {
  const a = await uno(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='permisos' AND modulo='${M}' AND registro_id=${T.id} ORDER BY id DESC LIMIT 1`);
  const d = typeof a.detalle === "string" ? JSON.parse(a.detalle) : a.detalle;
  assert.equal(d.quitados_por_cascada.length, 1);
});

console.log("\nQuién puede invitar a quién es configurable");
await caso("si no se quiere que los jefes se inviten entre sí, se quita la casilla del rol 2 y ya no se ofrece B", async () => {
  const { default: TurnosPermisosService } = await import("../../src/services/turnos.permisos.service.js");
  const { invalidarAjustes } = await import("../../src/services/turnos.permisosRol.js");
  const perm = TurnosPermisosService.getInstance();
  const v = await perm.listar(S, r1);
  const m = Object.fromEntries(Object.entries(v.matriz).map(([k, l]) => [k, [...l]]));
  m[2] = m[2].filter((p) => p !== "compartir_con.2");
  await perm.guardar(S, r1, { matriz: m });
  try {
    const personas = (await col.acceso(S, A, M, T.id)).candidatos.personas;
    assert.ok(personas.length > 0 && personas.every((p) => p.rol_id !== 2), "solo operadores");
    await assert.rejects(() => guardar(A, T.id, true, [{ tipo: "persona", id: B, plantilla: "coresponsable" }]), (err) => err.statusCode === 400);
  } finally {
    await perm.restablecer(S, r1);
    invalidarAjustes(S);
  }
});

// Limpieza.
await q(`DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ SESION ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ SESION ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_aviso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ SESION ${TAG}')`).catch(() => {});
await q(`DELETE FROM "SphaerAI_turnos_auditoria" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ SESION ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ SESION ${TAG}'`);
await q(`DELETE FROM "SphaerAI_turnos_equipo_miembro" WHERE equipo_id IN (${eqA.id}, ${eqB.id})`);
await q(`DELETE FROM "SphaerAI_turnos_equipo" WHERE id IN (${eqA.id}, ${eqB.id})`);
await q(`DROP TABLE IF EXISTS "SphaerAI_turnos_rol_permiso"`);

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos)`);
process.exit(process.exitCode ?? 0);
