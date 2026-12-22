// MPM convergencia: validación de query, proxy al ML (sin recortar la respuesta) y errores.
process.env.DEMANDA_ML_USER = "u";
process.env.DEMANDA_ML_PASSWORD = "p";

import { test } from "node:test";
import assert from "node:assert/strict";

const { default: schema } = await import("../src/api/routes/v1/admin/dashboard/mpm/access/schema.js");
const { default: MpmService } = await import("../src/services/mpm.service.js");
const { convergence: convergenceCtrl } = await import("../src/api/routes/v1/admin/dashboard/mpm/access/index.js");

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

test("schema convergence: rangos y default", () => {
  assert.equal(schema.convergence.validate({}).error, undefined);
  assert.deepEqual(schema.convergence.validate({}).value, { months: 3 });
  assert.equal(schema.convergence.validate({ months: "6" }).error, undefined);
  assert.ok(schema.convergence.validate({ months: 0 }).error);
  assert.ok(schema.convergence.validate({ months: 7 }).error);
  assert.ok(schema.convergence.validate({ months: "abc" }).error);
});

test("service.convergence: llama al ML con months y database_url", async () => {
  const payload = { horizontes: [], cierre_por_corte: [], parcial: true, meses_pendientes: ["2026-10"] };
  const calls = mockFetch((url) =>
    url.includes("/login") ? json({ access_token: "tok" }) : json(payload),
  );
  const r = await MpmService.getInstance().convergence(session, 2);
  assert.equal(r.success, true);
  assert.deepEqual(r.data, payload);
  const ml = calls.find((c) => c.url.includes("/v1/mpm/convergence/"));
  assert.ok(ml.url.includes("months=2&database_url="));
  assert.equal(ml.opts.method, "GET");
  assert.equal(ml.opts.headers.Authorization, "Bearer tok");
});

test("controlador convergence: aplica el default y devuelve el JSON completo", async () => {
  const payload = { horizontes: [{ h: 1 }], cierre_por_corte: [], parcial: false };
  const calls = mockFetch((url) =>
    url.includes("/login") ? json({ access_token: "tok" }) : json(payload),
  );
  const res = fakeRes();
  await convergenceCtrl({ user: { session }, query: {} }, res);
  assert.ok(calls.some((c) => c.url.includes("months=3&database_url=")));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data, payload);
});

test("controlador convergence: propaga el status del backend", async () => {
  mockFetch((url) =>
    url.includes("/login") ? json({ access_token: "tok" }) : json({ detail: "boom" }, 422),
  );
  const res = fakeRes();
  await convergenceCtrl({ user: { session }, query: { months: "2" } }, res);
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, "boom");
});
