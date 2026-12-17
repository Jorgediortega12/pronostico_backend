import test from "node:test";
import assert from "node:assert/strict";
import {
  calcularCurvasTipicas,
  clasificarTipoDia,
  esFechaIso,
  fechasDelRango,
  mediana,
} from "./curvasTipicasDemanda.js";

const fila = (fecha, base, extra = {}) => ({
  fecha,
  estado: "Tipico",
  ...Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`p${i + 1}`, base + i])),
  ...extra,
});

test("fechas inclusivas y validación de fechas", () => {
  assert.deepEqual(fechasDelRango("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.equal(esFechaIso("2026-02-30"), false);
  assert.equal(esFechaIso("2026-12-11"), true);
  assert.equal(esFechaIso("11/12/2026"), false);
});

test("el festivo gana sobre sábado y días hábiles", () => {
  const festivos = new Set(["2026-12-08", "2026-12-12"]);
  assert.equal(clasificarTipoDia("2026-12-08", festivos), "FESTIVO"); // martes festivo
  assert.equal(clasificarTipoDia("2026-12-12", festivos), "FESTIVO"); // sábado festivo
  assert.equal(clasificarTipoDia("2026-12-05", festivos), "SABADO");
  assert.equal(clasificarTipoDia("2026-12-06", festivos), "FESTIVO"); // domingo
  assert.equal(clasificarTipoDia("2026-12-07", festivos), "ORDINARIO");
});

test("mediana de cantidad par e impar", () => {
  assert.equal(mediana([3, 1, 2]), 2);
  assert.equal(mediana([4, 1, 2, 3]), 2.5);
  assert.equal(mediana([]), null);
});

test("1–11 dic 2026: ocho ordinarios, un sábado y dos domingos o festivos", () => {
  const filas = fechasDelRango("2026-12-01", "2026-12-11").map((f, i) => fila(f, 500 + i));
  const r = calcularCurvasTipicas({ filas, festivos: ["2026-12-08"], desde: "2026-12-01", hasta: "2026-12-11" });
  const por = Object.fromEntries(r.categorias.map((c) => [c.tipo, c]));
  assert.equal(por.ORDINARIO.n, 8);
  assert.equal(por.SABADO.n, 1);
  assert.equal(por.FESTIVO.n, 2);
  assert.deepEqual(por.FESTIVO.fechasUsadas, ["2026-12-06", "2026-12-08"]);
  assert.equal(por.SABADO.muestraLimitada, true);
  assert.equal(por.ORDINARIO.muestraLimitada, false);
  assert.equal(por.ORDINARIO.valores.length, 24);
  assert.equal(r.metodo, "mediana");
});

test("excluye atípicos e incompletos y los reporta; un tipo sin días queda con N = 0", () => {
  const filas = [
    fila("2026-12-01", 500),
    fila("2026-12-02", 600, { estado: "ATipico" }),
    fila("2026-12-03", 700, { p5: null }),
  ];
  const r = calcularCurvasTipicas({ filas, festivos: [], desde: "2026-12-01", hasta: "2026-12-05" });
  const ord = r.categorias.find((c) => c.tipo === "ORDINARIO");
  assert.equal(ord.n, 1);
  assert.deepEqual(ord.excluidas.map((e) => [e.fecha, e.motivo]), [
    ["2026-12-02", "atipico"],
    ["2026-12-03", "incompleto"],
    ["2026-12-04", "sin_registro"],
  ]);
  const sab = r.categorias.find((c) => c.tipo === "SABADO");
  assert.equal(sab.n, 0);
  assert.equal(sab.valores, null);
});

test("un cero es un valor válido, no un dato ausente", () => {
  const f = fila("2026-12-01", 500, { p3: 0 });
  const r = calcularCurvasTipicas({ filas: [f], festivos: [], desde: "2026-12-01", hasta: "2026-12-01" });
  assert.equal(r.categorias[0].n, 1);
  assert.equal(r.categorias[0].valores[2], 0);
});

test("el máximo por tipo conserva los días más recientes", () => {
  const filas = fechasDelRango("2026-12-01", "2026-12-11").map((f, i) => fila(f, 500 + i));
  const r = calcularCurvasTipicas({ filas, festivos: ["2026-12-08"], desde: "2026-12-01", hasta: "2026-12-11", maxDiasPorTipo: 3 });
  const ord = r.categorias.find((c) => c.tipo === "ORDINARIO");
  assert.deepEqual(ord.fechasUsadas, ["2026-12-04", "2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"].slice(-3));
  assert.equal(ord.excluidas.filter((e) => e.motivo === "fuera_del_maximo").length, 5);
});

test("la versión cambia si cambian los datos", () => {
  const a = calcularCurvasTipicas({ filas: [fila("2026-12-01", 500)], festivos: [], desde: "2026-12-01", hasta: "2026-12-01" });
  const b = calcularCurvasTipicas({ filas: [fila("2026-12-01", 501)], festivos: [], desde: "2026-12-01", hasta: "2026-12-01" });
  assert.notEqual(a.versionDatos, b.versionDatos);
});
