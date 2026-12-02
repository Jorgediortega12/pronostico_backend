import { test } from "node:test";
import assert from "node:assert/strict";
import { horaAMinutos, toca, mensajeDeMl, ahoraBogota } from "../src/utils/gmrReentreno.js";

test("horaAMinutos valida formato", () => {
  assert.equal(horaAMinutos("03:30"), 210);
  assert.equal(horaAMinutos("3:05"), 185);
  assert.equal(horaAMinutos("25:00"), null);
  assert.equal(horaAMinutos("x"), null);
});

test("toca: respeta auto_activo, ventana y un intento por día", () => {
  const cfg = { auto_activo: true, hora: "03:30" };
  assert.equal(toca(cfg, { dia: "2026-12-01", minutos: 209 }, undefined), false);
  assert.equal(toca(cfg, { dia: "2026-12-01", minutos: 210 }, undefined), true);
  assert.equal(toca(cfg, { dia: "2026-12-01", minutos: 269 }, undefined), true);
  assert.equal(toca(cfg, { dia: "2026-12-01", minutos: 270 }, undefined), false);
  assert.equal(toca(cfg, { dia: "2026-12-01", minutos: 215 }, "2026-12-01"), false);
  assert.equal(toca(cfg, { dia: "2026-12-02", minutos: 215 }, "2026-12-01"), true);
  assert.equal(toca({ ...cfg, auto_activo: false }, { dia: "2026-12-01", minutos: 215 }, undefined), false);
  assert.equal(toca({ auto_activo: true, hora: "zz" }, { dia: "d", minutos: 215 }, undefined), true);
});

test("mensajeDeMl extrae detail", () => {
  assert.equal(mensajeDeMl('{"detail":"job activo"}'), "job activo");
  assert.equal(mensajeDeMl("texto plano"), "texto plano");
});

test("ahoraBogota usa UTC-5", () => {
  const r = ahoraBogota(new Date("2026-12-01T08:30:00Z"));
  assert.deepEqual(r, { dia: "2026-12-01", minutos: 210 });
});
