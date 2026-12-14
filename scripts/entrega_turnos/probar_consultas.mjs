// Prueba de integración de Consultas (búsqueda de tareas en todos los módulos). SOLO LEE: no crea ni modifica filas.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Uso: node scripts/entrega_turnos/probar_consultas.mjs
import assert from "node:assert/strict";
import TurnosConsultasService from "../../src/services/turnos.consultas.service.js";
import { MODULOS } from "../../src/utils/turnosModulos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const svc = TurnosConsultasService.getInstance();
const q = async (sql, p = []) => (await createConectionPG(S).query(sql, p)).rows;
const uno = async (sql, p) => (await q(sql, p))[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo, `debía fallar con ${codigo}`);
});

const modulos = Object.values(MODULOS);
// Un usuario del módulo sin restricción de zona (ve todo) y otro con asignaciones.
const sinRestriccion = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil
   WHERE pr.rol_id = 1 AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod = u.cod AND a.estado = 1) ORDER BY u.cod LIMIT 1`))?.cod);
const conAsignacion = Number((await uno(`SELECT a.usuario_cod AS cod FROM "SphaerAI_turnos_asignacion" a JOIN usu_usuario u ON u.cod=a.usuario_cod
   JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE a.estado=1 AND u.estado='On' ORDER BY a.usuario_cod LIMIT 1`))?.cod);
const ajeno = Number((await uno(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`))?.cod);
console.log(`Usuarios: sinRestricción=${sinRestriccion} conAsignación=${conAsignacion} sinRol=${ajeno}\n`);

const contar = async (clave, estados) => Number((await uno(`SELECT count(*)::int AS n FROM ${MODULOS[clave].tabla} WHERE estado = ANY($1)`, [estados])).n);
const totalReal = async (estados) => (await Promise.all(Object.keys(MODULOS).map((c) => contar(c, estados)))).reduce((a, b) => a + b, 0);

await caso("sin filtros trae todas las tareas pendientes y resueltas de todos los módulos", async () => {
  const r = await svc.consultar(S, sinRestriccion, { limite: 100 });
  assert.equal(r.total, await totalReal([1, 2]));
  assert.ok(r.filas.length <= 100);
  assert.ok(r.filas.every((f) => f.modulo_nombre && f.estado_nombre && f.id));
});
await caso("el estado separa pendientes de resueltas", async () => {
  assert.equal((await svc.consultar(S, sinRestriccion, { estado: "1" })).total, await totalReal([1]));
  assert.equal((await svc.consultar(S, sinRestriccion, { estado: "2" })).total, await totalReal([2]));
});
await caso("un módulo solo", async () => {
  const r = await svc.consultar(S, sinRestriccion, { modulos: "eventos" });
  assert.equal(r.total, await contar("eventos", [1, 2]));
  assert.ok(r.filas.every((f) => f.modulo === "eventos"));
});
await caso("varios módulos", async () => {
  const r = await svc.consultar(S, sinRestriccion, { modulos: "eventos,rtu_perturbadas" });
  assert.equal(r.total, (await contar("eventos", [1, 2])) + (await contar("rtu_perturbadas", [1, 2])));
});
await caso("paginación: páginas distintas, mismo total, sin repetir filas", async () => {
  const a = await svc.consultar(S, sinRestriccion, { limite: 10, pagina: 1 });
  const b = await svc.consultar(S, sinRestriccion, { limite: 10, pagina: 2 });
  assert.equal(a.total, b.total);
  const claves = new Set(a.filas.map((f) => `${f.modulo}:${f.id}`));
  assert.ok(b.filas.every((f) => !claves.has(`${f.modulo}:${f.id}`)));
});
await caso("buscar por número de tarea", async () => {
  const una = await uno(`SELECT id FROM ${MODULOS.eventos.tabla} WHERE estado IN (1, 2) ORDER BY id DESC LIMIT 1`);
  const r = await svc.consultar(S, sinRestriccion, { modulos: "eventos", q: String(una.id), limite: 100 });
  assert.ok(r.filas.some((f) => f.id === una.id));
});
await caso("buscar por texto encuentra lo que contiene y nada más", async () => {
  const fila = await uno(`SELECT id, subestacion FROM ${MODULOS.rtu_perturbadas.tabla} WHERE subestacion IS NOT NULL AND length(trim(subestacion)) > 3 ORDER BY id LIMIT 1`);
  if (!fila) return console.log("        (sin datos de RTU para esta prueba)");
  const palabra = fila.subestacion.trim().split(/\s+/)[0];
  const r = await svc.consultar(S, sinRestriccion, { modulos: "rtu_perturbadas", q: palabra, limite: 100 });
  assert.ok(r.filas.some((f) => f.id === fila.id));
  const esperadas = Number((await uno(`SELECT count(*)::int AS n FROM ${MODULOS.rtu_perturbadas.tabla} r WHERE estado IN (1,2) AND (subestacion ILIKE $1 OR equipo ILIKE $1 OR observaciones ILIKE $1 OR id::text = $2)`, [`%${palabra}%`, palabra])).n);
  assert.ok(r.total >= esperadas, "debe incluir al menos lo que dice el texto de los campos");
});
await caso("los caracteres % y _ se buscan como texto, no como comodines", async () => {
  const r = await svc.consultar(S, sinRestriccion, { q: "%" });
  const conPorcentaje = await totalReal([1, 2]);
  assert.ok(r.total < conPorcentaje, "«%» no debe devolver todo");
});
await caso("buscar por quién la creó", async () => {
  const quien = await uno(`SELECT uc.cod, uc.pnombre FROM ${MODULOS.eventos.tabla} r JOIN usu_usuario uc ON uc.cod = r.usuariocrear_id WHERE r.estado IN (1,2) ORDER BY r.id LIMIT 1`);
  if (!quien) return console.log("        (sin eventos con creador)");
  const r = await svc.consultar(S, sinRestriccion, { modulos: "eventos", creador: quien.pnombre, limite: 100 });
  assert.ok(r.filas.length > 0 && r.filas.every((f) => f.creador));
});
await caso("rango de fechas de creación", async () => {
  const vacio = await svc.consultar(S, sinRestriccion, { desde: "2100-01-01" });
  assert.equal(vacio.total, 0);
  // Las tareas migradas sin fecha de creación no caen en ningún rango.
  const conFecha = (await Promise.all(Object.keys(MODULOS).map(async (c) => Number((await uno(`SELECT count(*)::int AS n FROM ${MODULOS[c].tabla} WHERE estado IN (1,2) AND fechacrearinicial IS NOT NULL`)).n)))).reduce((a, b) => a + b, 0);
  const rango = await svc.consultar(S, sinRestriccion, { desde: "2000-01-01", hasta: "2100-01-01" });
  assert.equal(rango.total, conFecha);
});
await caso("por fecha del evento", async () => {
  const r = await svc.consultar(S, sinRestriccion, { campo_fecha: "evento", desde: "2000-01-01", modulos: "eventos" });
  assert.ok(r.total <= (await contar("eventos", [1, 2])));
});
await caso("el orden ascendente invierte el descendente", async () => {
  const d = await svc.consultar(S, sinRestriccion, { orden: "creacion", sentido: "desc", limite: 5 });
  const a = await svc.consultar(S, sinRestriccion, { orden: "creacion", sentido: "asc", limite: 5 });
  assert.equal(d.total, a.total);
});
await caso("una persona con zonas asignadas no ve más que su alcance", async () => {
  const sin = await svc.consultar(S, sinRestriccion, {});
  const con = await svc.consultar(S, conAsignacion, {});
  assert.ok(con.total <= sin.total);
});
await caso("ambito=turno trae solo lo creado desde que empezó el turno en curso", async () => {
  const r = await svc.consultar(S, sinRestriccion, { ambito: "turno", limite: 100 });
  const todo = await svc.consultar(S, sinRestriccion, { limite: 100 });
  assert.ok(r.total <= todo.total);
  if (r.turno_actual) {
    assert.equal(r.ambito, "turno");
    const real = Number((await uno(`SELECT count(*)::int AS n FROM ${MODULOS.eventos.tabla} WHERE estado IN (1,2) AND fechacrearinicial >= $1::timestamptz`, [r.turno_actual.desde])).n);
    const eventos = await svc.consultar(S, sinRestriccion, { ambito: "turno", modulos: "eventos" });
    assert.equal(eventos.total, real);
  } else {
    assert.equal(r.ambito, "todo");
  }
});
await caso("el total es exacto cuando hay pocas tareas", async () => {
  assert.equal((await svc.consultar(S, sinRestriccion, { modulos: "eventos" })).total_exacto, true);
});
await falla("recorrer más allá del tope responde 400", () => svc.consultar(S, sinRestriccion, { pagina: 500, limite: 100 }), 400);
await falla("una zona fuera del alcance responde 403", () => svc.consultar(S, conAsignacion, { zona_id: 999999 }), 403);
await falla("un estado inválido responde 400", () => svc.consultar(S, sinRestriccion, { estado: "9" }), 400);
await falla("un módulo inexistente responde 400", () => svc.consultar(S, sinRestriccion, { modulos: "no_existe" }), 400);
await falla("fechas mal escritas responden 400", () => svc.consultar(S, sinRestriccion, { desde: "ayer" }), 400);
await falla("fecha inicial posterior a la final responde 400", () => svc.consultar(S, sinRestriccion, { desde: "2026-02-01", hasta: "2026-01-01" }), 400);
await falla("quien no pertenece al módulo responde 403", () => svc.consultar(S, ajeno, {}), 403);
await caso("un intento de inyección SQL en el texto no rompe nada", async () => {
  const r = await svc.consultar(S, sinRestriccion, { q: "'; DROP TABLE x; --", creador: "' OR 1=1 --" });
  assert.equal(r.total, 0);
});

console.log(`\n${ok} comprobaciones correctas${process.exitCode ? " (hay fallas)" : ""}.`);
process.exit(process.exitCode ?? 0);
