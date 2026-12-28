import test from "node:test";
import assert from "node:assert/strict";
import { filaRespaldoADia } from "../src/helpers/respaldoFronteraData.js";
import schema from "../src/api/routes/v1/admin/dashboard/ecuacion_frontera/access/schema.js";

test("una fila guardada sale con fecha ISO, 24 periodos numéricos y la observación de respaldo", () => {
  const fila = { fecha: new Date("2026-12-08T00:00:00.000Z"), factor_correccion: 1.02 };
  for (let h = 1; h <= 24; h++) fila[`p${h}`] = h + 0.5;
  fila.p24 = null;
  const dia = filaRespaldoADia(fila);
  assert.equal(dia.fecha, "2026-12-08");
  assert.equal(dia.p1, 1.5);
  assert.equal(dia.p24, 0);
  // Pronósticos reconoce el respaldo por este texto exacto.
  assert.equal(dia.observacion, "Respaldo (ecuación de frontera)");
  assert.equal("factor_correccion" in dia, false);
});

test("la consulta exige mercado y ambas fechas en formato ISO", () => {
  const ok = { ucp: "Atlantico", fechaInicio: "2026-12-01", fechaFin: "2026-12-10" };
  assert.equal(schema.respaldoGuardado.validate(ok).error, undefined);
  assert.ok(schema.respaldoGuardado.validate({ ...ok, fechaFin: "10/12/2026" }).error);
  assert.ok(schema.respaldoGuardado.validate({ ...ok, fechaFin: undefined }).error);
});
