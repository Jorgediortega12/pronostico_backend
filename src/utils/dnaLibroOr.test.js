// Libro del operador de red → entradas del módulo DNA (interrupciones tipo MTTO y demanda por circuito y fecha).
// Ejecutar: npm run test:dna-libro
import { test } from "node:test";
import assert from "node:assert/strict";
import { serialAMs, aTextoLocal, armarInterrupciones, armarDemanda, armarEntradasDna } from "./dnaLibroOr.js";

const ms = (iso, h, m = 0) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), h, m);
const fila = (o) => ({ evento: "E1", nodo: "N1", codigo_apertura: "8 - X", tipo_evento: "NO PROGRAMADA", circuito: "C-1", ades: "R-NORTE", municipio: "BELMIRA", clientes: 2, clientes_especiales: 0, consumo: 0.5, dna: 1, fecha_apertura: ms("2026-11-24", 10, 0), fecha_cierre: ms("2026-11-24", 12, 0), ...o });

test("serialAMs / aTextoLocal: fecha de Excel a hora local (24-nov-2026 12:18)", () => {
  assert.equal(aTextoLocal(serialAMs(46350.512500000186)), "2026-11-24T12:18:00");
});

test("armarInterrupciones: los nodos de un mismo evento, circuito y ventana se juntan en una interrupción", () => {
  const r = armarInterrupciones([fila({ nodo: "N1", clientes: 2 }), fila({ nodo: "N2", clientes: 3 }), fila({ nodo: "N2", clientes: 1 })]);
  assert.equal(r.length, 1);
  assert.deepEqual({ nro: r[0].nro, circuito: r[0].circuito, inicio: r[0].inicio, fin: r[0].fin, duracionMin: r[0].duracionMin, nodos: r[0].nodos, filas: r[0].filas, clientes: r[0].clientes, consumo: r[0].consumo, dnaLibro: r[0].dnaLibro }, { nro: "E1", circuito: "C-1", inicio: "2026-11-24T10:00:00", fin: "2026-11-24T12:00:00", duracionMin: 120, nodos: 2, filas: 3, clientes: 6, consumo: 1.5, dnaLibro: 3 });
});

test("armarInterrupciones: un evento con varios circuitos o ventanas da varias, con número único", () => {
  const r = armarInterrupciones([
    fila({ circuito: "C-1" }),
    fila({ circuito: "C-2" }),
    fila({ circuito: "C-1", fecha_apertura: ms("2026-11-24", 15, 0), fecha_cierre: ms("2026-11-24", 16, 0) }),
    fila({ evento: "E2", circuito: null }),
  ]);
  assert.equal(r.length, 4);
  const nros = r.filter((x) => x.evento === "E1").map((x) => x.nro);
  assert.equal(new Set(nros).size, 3);
  assert.deepEqual(nros, ["E1/1", "E1/2", "E1/3"]);
  const e2 = r.find((x) => x.evento === "E2");
  assert.equal(e2.nro, "E2");
  assert.equal(e2.circuito, "");
});

test("armarDemanda: kW por hora a una fila por circuito y fecha con 24 períodos en MW, solo con días completos", () => {
  const completo = (circuito, fecha, base) => Array.from({ length: 24 }, (_, hora) => ({ circuito, fecha, hora, kw: base + hora }));
  const curvas = [...completo("C-1", "2026-11-17", 1000), ...completo("C-1", "2026-11-18", 2000).slice(0, 20), ...completo("C-2", "2026-11-17", 500)];
  const { filas, incompletos } = armarDemanda(curvas);
  assert.equal(incompletos, 1);
  assert.equal(filas.length, 2);
  assert.deepEqual(filas.map((f) => `${f.circuito}|${f.fecha}`), ["C-1|2026-11-17", "C-2|2026-11-17"]);
  assert.equal(filas[0].valores.length, 24);
  assert.equal(filas[0].valores[0], 1); // 1000 kW = 1 MW, hora 0 → período 1
  assert.equal(filas[0].valores[23], 1.023);
});

test("armarEntradasDna: resumen con cuántos circuitos de los eventos tienen demanda", () => {
  const curvas = Array.from({ length: 24 }, (_, hora) => ({ circuito: "C-1", fecha: "2026-11-17", hora, kw: 100 }));
  const r = armarEntradasDna({ eventos: [fila({ circuito: "C-1" }), fila({ evento: "E2", circuito: "C-9" })], curvas });
  assert.equal(r.resumen.interrupciones, 2);
  assert.equal(r.resumen.eventos, 2);
  assert.equal(r.resumen.circuitosDeEventos, 2);
  assert.equal(r.resumen.circuitosDeEventosConDemanda, 1);
  assert.equal(r.resumen.circuitosConDemanda, 1);
  assert.deepEqual(r.resumen.fechasEventos, ["2026-11-24"]);
  assert.equal(r.resumen.dnaLibro, 2); // 1 + 1
});
