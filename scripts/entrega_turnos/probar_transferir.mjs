// Prueba de integración de Transferir turno: destinatarios, entrega repartida entre varias personas, todo-o-nada y reglas de rol y zona.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo, INSERT/UPDATE en las tablas de los módulos e INSERT en entrega, entrega_detalle y auditoría.
// Opcional: una persona de rol 3 con asignaciones solo en otra zona (la prueba de «no puede recibir en esta zona» se omite si no existe).
// Crea y modifica filas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_transferir.mjs
import assert from "node:assert/strict";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import { MODULOS } from "../../src/utils/turnosModulos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const reg = TurnosRegistrosService.getInstance();
const ent = TurnosEntregasService.getInstance();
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

const rol3 = async (salto) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const yo = await rol3(0), p2 = await rol3(1), p3 = await rol3(2);
const sinZona = (await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' AND EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1 AND (a.zona_id=2)) LIMIT 1`))?.cod;
const ajeno = Number((await uno(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`)).cod);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const AHORA = new Date("2026-11-20T15:30:00-05:00");
const tabla = (clave) => MODULOS[clave].tabla;

const crear = (cod, clave, campos) => reg.crear(S, cod, clave, { campos, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, AHORA);
const rtu = (equipo) => ({ subestacion: "SUB TRANSFERIR", equipo, fechainicio: "2026-11-20T10:00", observaciones: "prueba transferir" });
const hecho = () => ({ subestacion: "SUB TRANSFERIR", elemento: "LIN-TR", ciudad_evento_id: 1, fechainicio: "2026-11-20T10:00", observaciones: "prueba transferir" });
const cuerpo = (asignaciones, extra = {}) => ({ zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, nota: "Priorizar lo pendiente", asignaciones, ...extra });
const ids = (r, clave) => r.modulos.find((m) => m.clave === clave).filas.map((f) => f.id);
const fila = (clave, id) => uno(`SELECT usuariocrear_id, usuarioentregatur_id, usuariorecibetur_id, entrega_id, revisado, usuariorevisado_id, fechaentregatur FROM ${tabla(clave)} WHERE id=${id}`);

console.log(`Usuarios: yo=${yo} p2=${p2} p3=${p3} rol1=${r1} sinAccesoZona=${sinZona ?? "(no hay)"} sinRol=${ajeno}\n`);

const a = await crear(yo, "rtu_perturbadas", rtu("RTU-TA"));
const b = await crear(yo, "hechos_relevantes", hecho());
const c = await crear(yo, "rtu_perturbadas", rtu("RTU-TC"));
const delOtro = await crear(r1, "rtu_perturbadas", rtu("RTU-DEL-OTRO"));
const resuelta = await crear(yo, "rtu_perturbadas", rtu("RTU-RESUELTA"));
await reg.finalizar(S, yo, "rtu_perturbadas", resuelta.id, { turno_id: TARDE, campos: { fechafin: "2026-11-20T12:00" } }, AHORA);

console.log("Destinatarios");
await caso("son personas activas con el mismo rol, sin incluirme", async () => {
  const { destinatarios } = { destinatarios: await ent.destinatarios(S, yo, { zona_id: ZONA }) };
  const cods = destinatarios.map((d) => d.cod);
  assert.ok(cods.includes(p2) && cods.includes(p3));
  assert.ok(!cods.includes(yo), "no yo");
  assert.ok(!cods.includes(r1), "otro rol");
  assert.ok(destinatarios.every((d) => d.nombre && d.usuario));
});
if (sinZona) await caso("quien solo opera en otra zona no aparece como destinatario de esta", async () => {
  const cods = (await ent.destinatarios(S, yo, { zona_id: ZONA })).map((d) => d.cod);
  assert.ok(!cods.includes(Number(sinZona)));
});
await falla("sin rol de turnos no hay acceso (403)", () => ent.destinatarios(S, ajeno, { zona_id: ZONA }), 403);

console.log("\nValidación (no cambia nada)");
const A = (m, id, d) => ({ modulo: m, id, destinatario: d });
await falla("sin tareas (400)", () => ent.transferir(S, yo, cuerpo([])), 400, /al menos una/);
await falla("tarea repetida (400)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, p2), A("rtu_perturbadas", a.id, p3)])), 400, /repetida/);
await falla("módulo que no existe (400)", () => ent.transferir(S, yo, cuerpo([A("novedades", 1, p2)])), 400);
await falla("sin destinatario (400)", () => ent.transferir(S, yo, cuerpo([{ modulo: "rtu_perturbadas", id: a.id }])), 400, /Elige la persona/);
await falla("a mí mismo (400)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, yo)])), 400, /ti mismo/);
await falla("a una persona de otro rol (400)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, r1)])), 400, /mismo rol/);
if (sinZona) await falla("a quien no puede operar en la zona (400)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, Number(sinZona))])), 400, /zona/);
await falla("nota demasiado larga (400)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, p2)], { nota: "x".repeat(2001) })), 400, /Nota|nota/);
await falla("sin turno iniciado válido (400)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, p2)], { turno_id: 9999 })), 400, /turno/i);
await falla("una zona fuera de alcance (403)", () => ent.transferir(S, Number(sinZona ?? ajeno), cuerpo([A("rtu_perturbadas", a.id, p2)])), 403);
await falla("una tarea de otra persona (409) y no se transfiere nada", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, p2), A("rtu_perturbadas", delOtro.id, p2)])), 409, /a tu cargo/);
await falla("una tarea ya resuelta (409)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", resuelta.id, p2)])), 409, /a tu cargo/);
await caso("tras los rechazos, la tarea sigue a mi cargo sin entrega", async () => {
  const f = await fila("rtu_perturbadas", a.id);
  assert.equal(f.usuariorecibetur_id, null);
  assert.equal(f.entrega_id, null);
  assert.ok(ids(await reg.miTurno(S, yo, { zona_id: ZONA }), "rtu_perturbadas").includes(a.id));
});

console.log("\nTransferencia repartida entre dos personas");
let r;
const antes = Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_entrega"`)).cod);
await caso("A y B a p2, C a p3, con nota: dos entregas numeradas", async () => {
  r = await ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, p2), A("hechos_relevantes", b.id, p2), A("rtu_perturbadas", c.id, p3)]), AHORA);
  assert.equal(r.total, 3);
  assert.equal(r.entregas.length, 2);
  assert.deepEqual(r.entregas.map((x) => x.total).sort(), [1, 2]);
  assert.equal(new Set(r.entregas.map((x) => x.numero)).size, 2);
  assert.equal(r.entregas[1].numero, r.entregas[0].numero + 1, "correlativos");
  assert.equal(Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_entrega"`)).cod), antes + 2);
});
await caso("cada tarea queda a cargo de quien recibe, por revisar, con la entrega enlazada", async () => {
  for (const [clave, t, dest] of [["rtu_perturbadas", a, p2], ["hechos_relevantes", b, p2], ["rtu_perturbadas", c, p3]]) {
    const f = await fila(clave, t.id);
    assert.equal(Number(f.usuarioentregatur_id), yo);
    assert.equal(Number(f.usuariorecibetur_id), dest);
    assert.ok(f.entrega_id !== null);
    assert.equal(f.revisado, null);
    assert.equal(f.usuariorevisado_id, null);
    assert.ok(f.fechaentregatur, "fecha de entrega");
    assert.equal(Number(f.usuariocrear_id), yo, "el creador no cambia");
  }
});
await caso("la entrega guarda turno, zona, sección, personas, nota y el detalle con prioridad", async () => {
  const e1 = r.entregas.find((x) => x.destinatario.cod === p2);
  const fila1 = await uno(`SELECT turno, zona_id, seccion_id, usuario_entrega, usuario_recibe, nota, estado FROM "SphaerAI_turnos_entrega" WHERE id=${e1.id}`);
  assert.equal(fila1.turno, "TARDE");
  assert.equal(fila1.zona_id, ZONA);
  assert.equal(fila1.seccion_id, SEC);
  assert.equal(Number(fila1.usuario_entrega), yo);
  assert.equal(Number(fila1.usuario_recibe), p2);
  assert.equal(fila1.nota, "Priorizar lo pendiente");
  assert.equal(fila1.estado, 1);
  const det = await q(`SELECT modulo, registro_id, prioridad_tarea FROM "SphaerAI_turnos_entrega_detalle" WHERE entrega_id=${e1.id} ORDER BY modulo`);
  assert.deepEqual(det.map((d) => `${d.modulo}:${d.registro_id}`), [`hechos_relevantes:${b.id}`, `rtu_perturbadas:${a.id}`]);
  assert.ok(det.every((d) => d.prioridad_tarea === 2));
});
await caso("la auditoría registra cada entrega con quién, a quién y qué tareas", async () => {
  for (const x of r.entregas) {
    const au = await uno(`SELECT usuario_cod, accion, entrega_id, detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='transferencia' AND entrega_id=${x.id}`);
    assert.equal(Number(au.usuario_cod), yo);
    assert.equal(au.detalle.destinatario, x.destinatario.cod);
    assert.equal(au.detalle.tareas.length, x.total);
  }
});
await caso("ya no están en mi informe; quien las recibe las ve transferidas y por revisar", async () => {
  const mio = await reg.miTurno(S, yo, { zona_id: ZONA });
  assert.ok(![a.id, c.id].some((i) => ids(mio, "rtu_perturbadas").includes(i)));
  assert.ok(!ids(mio, "hechos_relevantes").includes(b.id));
  const de2 = await reg.miTurno(S, p2, { zona_id: ZONA });
  const fa = de2.modulos.find((m) => m.clave === "rtu_perturbadas").filas.find((f) => f.id === a.id);
  assert.equal(fa.transferida, true);
  assert.equal(fa.por_revisar, true);
  assert.equal(fa.receptor.cod, p2);
  assert.ok(ids(de2, "hechos_relevantes").includes(b.id));
  assert.ok(!ids(de2, "rtu_perturbadas").includes(c.id), "C es de p3");
});
await falla("no se puede transferir de nuevo lo que ya entregué (409)", () => ent.transferir(S, yo, cuerpo([A("rtu_perturbadas", a.id, p3)])), 409, /a tu cargo/);
await caso("quien recibió puede pasarla a otra persona; la entrega registra quién la pasa", async () => {
  const x = await ent.transferir(S, p2, cuerpo([A("rtu_perturbadas", a.id, p3)], { nota: null }), AHORA);
  assert.equal(x.entregas.length, 1);
  const f = await fila("rtu_perturbadas", a.id);
  assert.equal(Number(f.usuarioentregatur_id), p2);
  assert.equal(Number(f.usuariorecibetur_id), p3);
  assert.equal(f.revisado, null);
  assert.equal((await uno(`SELECT nota FROM "SphaerAI_turnos_entrega" WHERE id=${x.entregas[0].id}`)).nota, null);
});

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
