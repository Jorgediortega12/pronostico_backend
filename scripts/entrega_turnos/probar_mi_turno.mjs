// Prueba de integración del Informe de tareas ("Mi turno"): mis pendientes, números por módulo y revisión de tareas recibidas.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo, INSERT/UPDATE sobre las tablas de los módulos e INSERT sobre "SphaerAI_turnos_auditoria".
// Crea y modifica filas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_mi_turno.mjs
import assert from "node:assert/strict";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import { MODULOS } from "../../src/utils/turnosModulos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const svc = TurnosRegistrosService.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;
const uno = async (sql) => (await q(sql))[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo, `debía fallar con ${codigo}`);
});

const porRol = async (rol, salto = 0) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const r3 = await porRol(3);
const otro = await porRol(3, 1); // otra persona del mismo rol
const conAsig = Number((await uno(`SELECT a.usuario_cod AS cod FROM "SphaerAI_turnos_asignacion" a JOIN usu_usuario u ON u.cod=a.usuario_cod WHERE a.estado=1 AND u.estado='On' ORDER BY a.id LIMIT 1`)).cod);
const ajeno = Number((await uno(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`)).cod);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const AHORA = new Date("2026-11-20T15:30:00-05:00");
const tabla = (clave) => MODULOS[clave].tabla;

const crear = (cod, clave, campos) => svc.crear(S, cod, clave, { campos, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, AHORA);
const rtu = (extra = {}) => ({ subestacion: "SUB MI TURNO", equipo: "RTU-MT", fechainicio: "2026-11-20T10:00", observaciones: "prueba mi turno", ...extra });
const hecho = (extra = {}) => ({ subestacion: "SUB MI TURNO", elemento: "LIN-MT", ciudad_evento_id: 1, fechainicio: "2026-11-20T10:00", observaciones: "prueba mi turno", ...extra });
const del = (r, clave) => r.modulos.find((m) => m.clave === clave);
const auditoria = async (accion, clave, id) => Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_auditoria" WHERE accion='${accion}' AND modulo='${clave}' AND registro_id=${id}`)).cod);

console.log(`Usuarios: rol1=${r1} rol3=${r3} otroRol3=${otro} conAsignación=${conAsig} sinRol=${ajeno}\n`);

// Datos: r3 crea dos RTU y un hecho; r1 crea una RTU; una de r3 se resuelve; otra se la queda `otro`; y una de r1 se transfiere a r3.
const a = await crear(r3, "rtu_perturbadas", rtu({ equipo: "RTU-A" }));
const b = await crear(r3, "rtu_perturbadas", rtu({ equipo: "RTU-B" }));
const c = await crear(r3, "rtu_perturbadas", rtu({ equipo: "RTU-C" }));
const d = await crear(r1, "rtu_perturbadas", rtu({ equipo: "RTU-D" }));
const e1 = await crear(r1, "rtu_perturbadas", rtu({ equipo: "RTU-E" }));
const h = await crear(r3, "hechos_relevantes", hecho());
await svc.finalizar(S, r3, "rtu_perturbadas", b.id, { turno_id: TARDE, campos: { fechafin: "2026-11-20T12:00" } }, AHORA);
await q(`UPDATE ${tabla("rtu_perturbadas")} SET usuariorecibetur_id=${otro}, usuarioentregatur_id=${r3}, revisado=NULL WHERE id=${c.id}`);
await q(`UPDATE ${tabla("rtu_perturbadas")} SET usuariorecibetur_id=${r3}, usuarioentregatur_id=${r1}, revisado=NULL, usuariorevisado_id=NULL WHERE id=${e1.id}`);

console.log("Mis tareas");
await caso("incluye lo que creé sin entregar y lo que me transfirieron; excluye lo resuelto, lo de otros y lo que entregué", async () => {
  const r = await svc.miTurno(S, r3, { zona_id: ZONA });
  const ids = del(r, "rtu_perturbadas").filas.map((f) => f.id);
  assert.ok(ids.includes(a.id), "la que creé");
  assert.ok(ids.includes(e1.id), "la que me transfirieron");
  assert.ok(!ids.includes(b.id), "resuelta");
  assert.ok(!ids.includes(c.id), "la entregué a otra persona");
  assert.ok(!ids.includes(d.id), "es de otra persona y sigue con ella");
  assert.ok(del(r, "hechos_relevantes").filas.some((f) => f.id === h.id));
});
await caso("marca las transferidas, las por revisar y las del informe diario", async () => {
  const r = await svc.miTurno(S, r3, { zona_id: ZONA });
  const mia = del(r, "rtu_perturbadas").filas.find((f) => f.id === a.id);
  const recibida = del(r, "rtu_perturbadas").filas.find((f) => f.id === e1.id);
  assert.equal(mia.transferida, false);
  assert.equal(mia.por_revisar, false); // la creé yo
  assert.equal(recibida.transferida, true);
  assert.equal(recibida.por_revisar, true);
  assert.equal(recibida.receptor.cod, r3);
  assert.equal(recibida.informediario, true);
});
await caso("el resumen suma los módulos", async () => {
  const r = await svc.miTurno(S, r3, { zona_id: ZONA });
  assert.equal(r.resumen.total, r.modulos.reduce((n, m) => n + m.total, 0));
  assert.equal(r.resumen.transferidas, r.modulos.flatMap((m) => m.filas).filter((f) => f.transferida).length);
  assert.ok(r.resumen.por_revisar >= 1 && r.resumen.total >= 3);
  assert.equal(r.modulos.length, Object.keys(MODULOS).length);
});
await caso("cada persona ve las suyas (r1 ve D, no A)", async () => {
  const ids = del(await svc.miTurno(S, r1, { zona_id: ZONA }), "rtu_perturbadas").filas.map((f) => f.id);
  assert.ok(ids.includes(d.id) && !ids.includes(a.id) && !ids.includes(e1.id));
});
await falla("una zona fuera de su alcance se rechaza (403)", () => svc.miTurno(S, conAsig, { zona_id: 9999 }), 403);
await falla("sin rol de turnos no hay acceso (403)", () => svc.miTurno(S, ajeno, { zona_id: ZONA }), 403);

console.log("\nPendientes por módulo (números del menú)");
await caso("coinciden con lo pendiente de la zona en cada módulo", async () => {
  const { pendientes } = await svc.pendientes(S, r3, { zona_id: ZONA });
  for (const m of Object.values(MODULOS)) {
    const esperado = Number((await uno(`SELECT count(*)::int AS cod FROM ${m.tabla} WHERE estado=1 AND (zona_id=${ZONA} OR zona_id IS NULL)`)).cod);
    assert.equal(pendientes[m.clave], esperado, m.clave);
  }
});
await falla("la zona debe estar en el alcance (403)", () => svc.pendientes(S, conAsig, { zona_id: 9999 }), 403);

console.log("\nRevisar");
await caso("abrir una tarea recibida la deja revisada por quien la abre, una sola vez", async () => {
  const antes = await svc.obtener(S, r3, "rtu_perturbadas", e1.id);
  assert.equal(antes.por_revisar, true);
  const x = await svc.revisar(S, r3, "rtu_perturbadas", e1.id);
  assert.equal(x.por_revisar, false);
  assert.equal(x.revisado, 1);
  assert.equal(Number((await uno(`SELECT usuariorevisado_id AS cod FROM ${tabla("rtu_perturbadas")} WHERE id=${e1.id}`)).cod), r3);
  assert.equal(await auditoria("revision", "rtu_perturbadas", e1.id), 1);
  await svc.revisar(S, otro, "rtu_perturbadas", e1.id); // otra persona no cambia quién la revisó
  assert.equal(Number((await uno(`SELECT usuariorevisado_id AS cod FROM ${tabla("rtu_perturbadas")} WHERE id=${e1.id}`)).cod), r3);
  assert.equal(await auditoria("revision", "rtu_perturbadas", e1.id), 1);
});
await falla("un módulo o registro que no existe (404)", () => svc.revisar(S, r3, "rtu_perturbadas", 99999999), 404);
await caso("«Marcar tareas como revisadas» revisa solo las mías sin revisar", async () => {
  await q(`UPDATE ${tabla("rtu_perturbadas")} SET revisado=NULL, usuariorevisado_id=NULL WHERE id=${e1.id}`);
  await q(`UPDATE ${tabla("hechos_relevantes")} SET revisado=NULL, usuariorevisado_id=NULL WHERE id=${h.id}`);
  await q(`UPDATE ${tabla("rtu_perturbadas")} SET revisado=NULL, usuariorevisado_id=NULL WHERE id=${d.id}`); // de r1: no se toca
  const r = await svc.marcarRevisadas(S, r3, { zona_id: ZONA });
  assert.ok(r.revisadas >= 2 && r.por_modulo.rtu_perturbadas >= 1 && r.por_modulo.hechos_relevantes >= 1);
  const despues = await svc.miTurno(S, r3, { zona_id: ZONA });
  assert.equal(despues.resumen.por_revisar, 0);
  assert.equal((await uno(`SELECT revisado AS cod FROM ${tabla("rtu_perturbadas")} WHERE id=${d.id}`)).cod, null, "lo de otra persona no cambia");
  const otra = await svc.marcarRevisadas(S, r3, { zona_id: ZONA });
  assert.equal(otra.revisadas, 0);
});

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
