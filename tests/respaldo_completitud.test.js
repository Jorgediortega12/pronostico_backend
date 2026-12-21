import test from "node:test";
import assert from "node:assert/strict";
import { clasificarDias, sigueOculto } from "../src/helpers/respaldoCompletitud.js";

const dias = (conteos) => conteos.map(([fecha, circuitos]) => ({ fecha, circuitos }));

test("caso real: el día con 26 circuitos es incompleto; los de 138-173 no, aunque haya 245 configurados", () => {
  const r = clasificarDias(
    dias([["2026-12-07", 173], ["2026-12-08", 164], ["2026-12-16", 138], ["2026-12-17", 157], ["2026-12-18", 158], ["2026-12-19", 157], ["2026-12-20", 26]]),
  );
  assert.deepEqual([...r].filter(([, d]) => d.incompleto).map(([f]) => f), ["2026-12-20"]);
});

test("una racha de días a medias no baja la referencia", () => {
  const completos = Array.from({ length: 5 }, (_, i) => [`2026-01-0${i + 1}`, 100]);
  const malos = Array.from({ length: 9 }, (_, i) => [`2026-01-1${i}`, 30]);
  const r = clasificarDias(dias([...completos, ...malos]));
  assert.equal(malos.every(([f]) => r.get(f).incompleto), true);
});

test("un día oculto sigue oculto hasta que lleguen más circuitos", () => {
  assert.equal(sigueOculto(26, 26), true);
  assert.equal(sigueOculto(26, 150), false);
  assert.equal(sigueOculto(undefined, 150), false);
});
