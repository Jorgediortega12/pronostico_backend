// MPM rendimiento: validación de query, proxy al ML (sin recortar la respuesta) y errores.
process.env.DEMANDA_ML_USER = "u";
process.env.DEMANDA_ML_PASSWORD = "p";

import { test } from "node:test";
import assert from "node:assert/strict";

const { default: schema } = await import("../src/api/routes/v1/admin/dashboard/mpm/access/schema.js");
const { default: MpmService } = await import("../src/services/mpm.service.js");
const { performance: performanceCtrl } = await import("../src/api/routes/v1/admin/dashboard/mpm/access/index.js");
const { default: demandaSchema } = await import("../src/api/routes/v1/admin/dashboard/demanda/access/schema.js");

const session = { host: "h", usuario: "u", contrasenia: "p", puerto: 5432, basededatos: "d" };

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    return handler(String(url), opts);
  };
  return calls;
}
const json = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});
const fakeRes = () => {
  const r = { statusCode: 200 };
  r.status = (c) => ((r.statusCode = c), r);
  r.json = (b) => ((r.body = b), r);
  return r;
};

test("schema performance: rangos y defaults", () => {
  assert.equal(schema.performance.validate({}).error, undefined);
  assert.deepEqual(schema.performance.validate({}).value, { months: 6, cut_day: 1 });
  assert.equal(schema.performance.validate({ months: "12", cut_day: "28" }).error, undefined);
  assert.ok(schema.performance.validate({ months: 0 }).error);
  assert.ok(schema.performance.validate({ months: 13 }).error);
  assert.ok(schema.performance.validate({ cut_day: 29 }).error);
  assert.ok(schema.performance.validate({ months: "abc" }).error);
});

test("service.performance: llama al ML con months, cut_day y database_url", async () => {
  const payload = { months: [], summary: {}, avisos: ["a"], meses_pendientes: [], parcial: true, metodos_omitidos: ["x"] };
  const calls = mockFetch((url) =>
    url.includes("/login") ? json({ access_token: "tok" }) : json(payload),
  );
  const r = await MpmService.getInstance().performance(session, 3, 5);
  assert.equal(r.success, true);
  assert.deepEqual(r.data, payload);
  const ml = calls.find((c) => c.url.includes("/v1/mpm/performance/"));
  assert.ok(ml.url.includes("months=3&cut_day=5&database_url="));
  assert.equal(ml.opts.method, "GET");
  assert.equal(ml.opts.headers.Authorization, "Bearer tok");
});

test("controlador performance: aplica defaults y devuelve el JSON completo", async () => {
  const payload = { months: [1], summary: { mae: 1 }, avisos: [], meses_pendientes: [2], parcial: false, metodos_omitidos: [] };
  const calls = mockFetch((url) =>
    url.includes("/login") ? json({ access_token: "tok" }) : json(payload),
  );
  const res = fakeRes();
  await performanceCtrl({ user: { session }, query: {} }, res);
  assert.ok(calls.some((c) => c.url.includes("months=6&cut_day=1")));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data, payload);
});

test("controlador performance: propaga el status del backend", async () => {
  mockFetch((url) =>
    url.includes("/login") ? json({ access_token: "tok" }) : json({ detail: "boom" }, 422),
  );
  const res = fakeRes();
  await performanceCtrl({ user: { session }, query: { months: "2", cut_day: "3" } }, res);
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, "boom");
});

const errorCase = async (body, status = 422) => {
  mockFetch((url) =>
    url.includes("/login")
      ? json({ access_token: "tok" })
      : { ok: false, status, json: async () => ({}), text: async () => body },
  );
  const res = fakeRes();
  await performanceCtrl({ user: { session }, query: {} }, res);
  return res;
};

test("error del ML: detail string se devuelve como mensaje plano", async () => {
  const res = await errorCase(JSON.stringify({ detail: "Exception on get_performance: x" }), 500);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, "Exception on get_performance: x");
});

test("error del ML: detail lista une los msg", async () => {
  const res = await errorCase(JSON.stringify({ detail: [{ type: "x", msg: "campo requerido" }, { msg: "valor inválido" }] }));
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.message, "campo requerido; valor inválido");
});

test("error del ML: cuerpo no JSON se conserva crudo", async () => {
  const res = await errorCase("Bad Gateway", 502);
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.message, "Bad Gateway");
});

test("error del ML: no filtra credenciales", async () => {
  const res = await errorCase(JSON.stringify({ detail: "fallo conectando postgresql://usr:secreto@host/db" }));
  assert.ok(!res.body.message.includes("secreto"));
  const raw = await errorCase("error postgresql://usr:clave123@host/db");
  assert.ok(!raw.body.message.includes("clave123"));
});

test("demanda predict acepta enso_phase_by_month", () => {
  const base = { id: 1, user_id: 1, session_id: 1, start_date: "2026-01-01", end_date: "2026-03-01" };
  assert.equal(
    demandaSchema.predict.validate({ ...base, enso_phase_by_month: { "2026-01": "NIÑO", "2026-02": "NORMAL" } }).error,
    undefined,
  );
  assert.ok(demandaSchema.predict.validate({ ...base, enso_phase_by_month: { "2026-13": "NIÑO" } }).error);
});
