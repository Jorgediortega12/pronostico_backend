// Prueba de integración de «quién está en línea» de Entrega de turnos: estado al abrir y cerrar el módulo, varias pestañas, recarga de página
// (no debe verse como «se fue»), aviso en vivo a las demás pantallas y aislamiento por empresa. No usa base de datos: las conexiones SSE son
// simuladas y Redis (si hay) es el real; las claves de prueba se borran al terminar.
// Uso: node --env-file=.env scripts/entrega_turnos/probar_en_linea.mjs
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import client from "../../src/loaders/redis.js";
import TurnosTiempoReal, { empresaDe } from "../../src/services/turnos.tiempoReal.service.js";
import { claveEnLinea } from "../../src/utils/turnosEventos.js";

const TAG = Date.now().toString(36);
const S = { host: `prueba-${TAG}`, basededatos: "en_linea" };
const OTRA = { host: `prueba-${TAG}`, basededatos: "en_linea_otra" };
const hub = TurnosTiempoReal.getInstance();
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};

const conectar = async (session, cod, rol_id = 2) => {
  const req = new EventEmitter();
  req.socket = { setTimeout() {}, setNoDelay() {} };
  const res = new EventEmitter();
  res.escrito = [];
  res.status = () => res;
  res.set = () => {};
  res.flushHeaders = () => {};
  res.write = (t) => res.escrito.push(t);
  await hub.conectar(session, { cod, rol_id }, req, res);
  const eventos = () => res.escrito.filter((t) => t.startsWith("data: ")).map((t) => JSON.parse(t.slice(6)));
  return { eventos, cambios: () => eventos().filter((x) => x.tipo === "en_linea"), cerrar: () => req.emit("close") };
};

await esperar(1500); // da tiempo a que Redis (si hay) termine de conectar
console.log(`Redis=${client.isReady ? "sí" : "NO (solo memoria)"}  TAG=${TAG}\n`);
const observador = await conectar(S, 900);
await esperar(300); // el propio observador se marca en línea al abrir

await caso("al abrir el módulo la persona queda en línea y las demás pantallas reciben el aviso", async () => {
  const a = await conectar(S, 901);
  await esperar(300);
  const { en_linea } = await hub.enLinea(S);
  assert.ok(en_linea.includes(901) && en_linea.includes(900), `en línea: ${en_linea}`);
  assert.deepEqual(observador.cambios().filter((e) => e.cod === 901).map((e) => e.en_linea), [true]);
  a.cerrar();
  await esperar(100);
  assert.ok((await hub.enLinea(S)).en_linea.includes(901), "mientras pasa la gracia sigue en línea");
});

await caso("recargar la página (cierra y vuelve a conectar enseguida) no se ve como «se fue»", async () => {
  const antes = observador.cambios().filter((e) => e.cod === 901).length;
  const a2 = await conectar(S, 901); // vuelve dentro de la gracia
  await esperar(4800); // pasa la gracia del cierre anterior
  assert.ok((await hub.enLinea(S)).en_linea.includes(901), "sigue en línea");
  assert.equal(observador.cambios().filter((e) => e.cod === 901).length, antes, "no hubo aviso de salida ni de entrada");
  a2.cerrar();
});

await caso("al cerrar de verdad queda fuera de línea, con la hora en que se la vio, y las demás pantallas lo saben", async () => {
  await esperar(4800);
  const r = await hub.enLinea(S);
  assert.ok(!r.en_linea.includes(901), "ya no está en línea");
  assert.ok(Number.isFinite(r.visto[901]) && Date.now() - r.visto[901] < 15000, "se conserva cuándo se la vio");
  const ev = observador.cambios().filter((e) => e.cod === 901).map((e) => e.en_linea);
  assert.deepEqual(ev, [true, false]);
});

await caso("con dos pestañas, cerrar una no la saca de línea", async () => {
  const p1 = await conectar(S, 902);
  const p2 = await conectar(S, 902);
  await esperar(300);
  p1.cerrar();
  await esperar(4800);
  assert.ok((await hub.enLinea(S)).en_linea.includes(902), "sigue en línea por la otra pestaña");
  p2.cerrar();
  await esperar(4800);
  assert.ok(!(await hub.enLinea(S)).en_linea.includes(902), "ahora sí salió");
});

await caso("cada empresa ve solo lo suyo", async () => {
  const x = await conectar(OTRA, 903);
  await esperar(300);
  assert.ok(!(await hub.enLinea(S)).en_linea.includes(903));
  assert.ok((await hub.enLinea(OTRA)).en_linea.includes(903));
  assert.equal(observador.cambios().filter((e) => e.cod === 903).length, 0, "el aviso no cruza de empresa");
  x.cerrar();
});

observador.cerrar();
await esperar(4800);
if (client.isReady) await client.del([claveEnLinea(empresaDe(S)), claveEnLinea(empresaDe(OTRA))]);
await hub.detener();
console.log(`\n${ok} casos correctos${process.exitCode ? " — HAY FALLAS" : ""}`);
setTimeout(() => process.exit(process.exitCode ?? 0), 200);
