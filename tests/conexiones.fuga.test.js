// Las conexiones que se toman del pool deben volver a él (una fuga lo llena y todo termina en «timeout exceeded when trying to connect»).
import { test, mock, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const cuenta = { abiertas: 0, liberadas: 0, enUso: 0, maximo: 0 };
const tomar = async () => {
  cuenta.abiertas++;
  cuenta.maximo = Math.max(cuenta.maximo, ++cuenta.enUso);
  await espera(2);
  return {
    query: async () => {
      await espera(3 + Math.random() * 5);
      return { rows: [{ codigo_rpm: "R1", flujo: "F1" }], rowCount: 1 };
    },
    release: () => {
      cuenta.liberadas++;
      cuenta.enUso--;
    },
  };
};
mock.method(pg.Pool.prototype, "connect", tomar);
// pool.query() toma y devuelve la conexión por su cuenta
mock.method(pg.Pool.prototype, "query", async () => {
  const c = await tomar();
  try {
    return await c.query();
  } finally {
    c.release();
  }
});
const reiniciar = () => Object.assign(cuenta, { abiertas: 0, liberadas: 0, enUso: 0, maximo: 0 });

const { default: FactoresService } = await import("../src/services/factores.service.js");
const gce = await import("../src/services/epm_gce_config.service.js");
const { default: redis } = await import("../src/loaders/redis.js");
// El servicio abre Redis al importarse; sin cerrarlo, la prueba no termina.
after(() => (redis.destroy ? redis.destroy() : redis.disconnect()));
const session = { host: "prueba", basededatos: "prueba", usuario: "prueba" };

test("obtenerDatosCompletoBarra devuelve todas las conexiones al pool", async () => {
  reiniciar();
  const s = FactoresService.getInstance();
  mock.method(s, "calculosCurvasTipicas", async () => ({ data: { data: [] } }));
  const barras = Array.from({ length: 12 }, (_, i) => `B${i}`);
  const r = await s.obtenerDatosCompletoBarra(
    { barras, fecha_inicial: "2026-01-01", fecha_final: "2026-01-02", mc: "M", tipo_dia: "1", flujo_tipo: "I", n_max: 1 },
    session,
  );
  assert.equal(r.success, true);
  assert.deepEqual(r.data.map((d) => d.barra), barras);
  assert.ok(cuenta.abiertas > 0);
  assert.equal(cuenta.liberadas, cuenta.abiertas);
  assert.ok(cuenta.maximo <= 6, `usó ${cuenta.maximo} conexiones a la vez`);
});

test("la configuración GCE no retiene una conexión mientras pide otra", async () => {
  reiniciar();
  const r = await gce.obtenerConfigParaFormulario(session);
  assert.equal(r.success, true);
  assert.equal(cuenta.liberadas, cuenta.abiertas);
  assert.equal(cuenta.maximo, 1);
});
