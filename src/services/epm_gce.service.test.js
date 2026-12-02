// API de consumos por frontera de EPM: rangos de fechas, lectura de la respuesta, errores y token (con una API simulada).
// Ejecutar: npm run test:epm-gce
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchConTiempo, dividirRango, rangoAutomatico, sumarDias, validarRango, fechaDeApi, normalizarFilasApi, mensajeDeError, consultarConsumosFronteras, MAX_DIAS_POR_CONSULTA } from "./epm_gce.service.js";

const CONFIG = { tenantId: "t-1", clientId: "c-1", clientSecret: "s-1", scope: "api://gce/.default", baseUrl: "https://api.ejemplo.test/GCE/api/Frontera/", subscriptionKey: "k-1" };

test("sumarDias y rangoAutomatico: desde (hoy - días) hasta ayer", () => {
  assert.equal(sumarDias("2026-12-02", -1), "2026-12-01");
  assert.equal(sumarDias("2026-03-01", -1), "2026-02-28");
  assert.deepEqual(rangoAutomatico(3, "2026-12-02"), { fechaInicio: "2026-11-29", fechaFin: "2026-12-01" });
  assert.deepEqual(rangoAutomatico(1, "2026-01-01"), { fechaInicio: "2025-12-31", fechaFin: "2025-12-31" });
});

test("dividirRango: tramos de a lo sumo 31 días, sin huecos ni solapes", () => {
  assert.deepEqual(dividirRango("2026-01-01", "2026-01-01"), [{ fechaInicio: "2026-01-01", fechaFin: "2026-01-01" }]);
  const t = dividirRango("2026-01-01", "2026-03-15");
  assert.equal(t.length, 3);
  assert.deepEqual(t[0], { fechaInicio: "2026-01-01", fechaFin: "2026-01-31" });
  assert.deepEqual(t[1], { fechaInicio: "2026-02-01", fechaFin: "2026-03-03" });
  assert.deepEqual(t[2], { fechaInicio: "2026-03-04", fechaFin: "2026-03-15" });
  for (let i = 1; i < t.length; i++) assert.equal(sumarDias(t[i - 1].fechaFin, 1), t[i].fechaInicio);
  assert.ok(t.every((x) => (Date.parse(x.fechaFin) - Date.parse(x.fechaInicio)) / 86400000 + 1 <= MAX_DIAS_POR_CONSULTA));
});

test("validarRango: formato AAAA-MM-DD y orden", () => {
  assert.equal(validarRango("2026-01-01", "2026-01-31"), null);
  assert.match(validarRango("2026/01/01", "2026-01-31"), /formato/);
  assert.match(validarRango("2026-1-1", "2026-01-31"), /formato/);
  assert.match(validarRango("2026-02-30", "2026-03-01"), /formato/);
  assert.match(validarRango("2026-02-01", "2026-01-31"), /posterior/);
});

test("fechaDeApi: «2026/01/20» pasa a «2026-01-20»; otra cosa es null", () => {
  assert.equal(fechaDeApi("2026/01/20"), "2026-01-20");
  assert.equal(fechaDeApi("2026-01-20"), "2026-01-20");
  assert.equal(fechaDeApi("20/01/2026"), null);
  assert.equal(fechaDeApi(null), null);
});

test("normalizarFilasApi: mapea los campos de la API y descarta las filas con fecha u hora inválidas", () => {
  const json = [
    { codGenerico: "PRUEBA", codImportSIC: "FRT0001", codExportSIC: "FRT0002", fecha: "2026/01/20", hConsumo: 1, activaImportacion: 1200.5, reactivaImportacion: 130.25, activaExportacion: 750.1, reactivaExportacion: 85.4 },
    { codGenerico: "X", codImportSIC: "FRT0003", codExportSIC: "FRT0004", fecha: "2026/01/20", hConsumo: 25, activaImportacion: 1 },
    { codGenerico: "X", codImportSIC: "FRT0003", codExportSIC: "FRT0004", fecha: "20-01-2026", hConsumo: 3 },
    { codGenerico: "Y", codImportSIC: "FRT0005", codExportSIC: null, fecha: "2026/01/21", hConsumo: 24, activaImportacion: null, activaExportacion: "5.5" },
  ];
  const { filas, descartadas } = normalizarFilasApi(json);
  assert.equal(descartadas, 2);
  assert.equal(filas.length, 2);
  assert.deepEqual(filas[0], { codGenerico: "PRUEBA", codImport: "FRT0001", codExport: "FRT0002", fechaISO: "2026-01-20", periodo: 1, activaImport: 1200.5, reactivaImport: 130.25, activaExport: 750.1, reactivaExport: 85.4 });
  assert.equal(filas[1].codExport, null);
  assert.equal(filas[1].activaImport, 0);
  assert.equal(filas[1].activaExport, 5.5);
  assert.throws(() => normalizarFilasApi({ title: "error" }), /lista de consumos/);
});

test("mensajeDeError: usa el detalle de «Problem Details» y explica el código", () => {
  const m = mensajeDeError(400, JSON.stringify({ title: "Error de validación", detail: "La fechaInicio tiene un formato inválido." }));
  assert.match(m, /400/);
  assert.match(m, /solicitud no válida/);
  assert.match(m, /La fechaInicio tiene un formato inválido/);
  assert.match(mensajeDeError(401, ""), /credenciales/);
  assert.match(mensajeDeError(500, "<html>caído</html>"), /error interno/);
});

// API simulada: primero el token, luego las consultas
const apiSimulada = ({ tokenOk = true, estado = 200, cuerpo = [] } = {}) => {
  const llamadas = [];
  const fetchFn = async (url, init) => {
    llamadas.push({ url: String(url), init });
    if (String(url).includes("login.microsoftonline.com")) {
      return tokenOk
        ? { ok: true, status: 200, json: async () => ({ access_token: "TOKEN", expires_in: 3600 }) }
        : { ok: false, status: 401, json: async () => ({ error_description: "Credenciales inválidas\r\ndetalle" }) };
    }
    return { ok: estado === 200, status: estado, text: async () => (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)) };
  };
  return { fetchFn, llamadas };
};

test("consultarConsumosFronteras: pide el token, manda la clave y el rango, y junta los tramos", async () => {
  const fila = (fecha) => ({ codGenerico: "G", codImportSIC: "FRT1", codExportSIC: "FRT2", fecha, hConsumo: 1, activaImportacion: 1, activaExportacion: 2 });
  const { fetchFn, llamadas } = apiSimulada({ cuerpo: [fila("2026/01/05")] });
  const r = await consultarConsumosFronteras({ ...CONFIG, tenantId: "t-tramos" }, "2026-01-01", "2026-02-10", { fetchFn });
  assert.equal(r.filas.length, 2); // una fila por tramo (2 tramos)
  const consultas = llamadas.filter((l) => l.url.includes("api.ejemplo.test"));
  assert.equal(consultas.length, 2);
  assert.equal(consultas[0].url, "https://api.ejemplo.test/GCE/api/Frontera/ConsumosFronteras");
  assert.equal(consultas[0].init.headers.Authorization, "Bearer TOKEN");
  assert.equal(consultas[0].init.headers["Ocp-Apim-Subscription-Key"], "k-1");
  assert.deepEqual(JSON.parse(consultas[0].init.body), { fechaInicio: "2026-01-01", fechaFin: "2026-01-31" });
  assert.deepEqual(JSON.parse(consultas[1].init.body), { fechaInicio: "2026-02-01", fechaFin: "2026-02-10" });
  assert.equal(llamadas.filter((l) => l.url.includes("login.microsoftonline.com")).length, 1, "un solo token para todos los tramos");
  assert.match(llamadas[0].url, /t-tramos\/oauth2\/v2\.0\/token/);
});

test("consultarConsumosFronteras: el token se reutiliza entre llamadas y los errores se explican", async () => {
  const { fetchFn, llamadas } = apiSimulada({ cuerpo: [] });
  const cfg = { ...CONFIG, tenantId: "t-cache" };
  await consultarConsumosFronteras(cfg, "2026-01-01", "2026-01-01", { fetchFn });
  await consultarConsumosFronteras(cfg, "2026-01-02", "2026-01-02", { fetchFn });
  assert.equal(llamadas.filter((l) => l.url.includes("login.microsoftonline.com")).length, 1);

  const sinToken = apiSimulada({ tokenOk: false });
  await assert.rejects(consultarConsumosFronteras({ ...CONFIG, tenantId: "t-malo" }, "2026-01-01", "2026-01-01", { fetchFn: sinToken.fetchFn }), /token de acceso \(401\): Credenciales inválidas/);

  const rechazada = apiSimulada({ estado: 403, cuerpo: JSON.stringify({ title: "Prohibido", detail: "Sin permisos" }) });
  await assert.rejects(consultarConsumosFronteras({ ...CONFIG, tenantId: "t-403" }, "2026-01-01", "2026-01-01", { fetchFn: rechazada.fetchFn }), /403.*sin permisos.*Prohibido: Sin permisos/);

  const noJson = apiSimulada({ cuerpo: "no es json" });
  await assert.rejects(consultarConsumosFronteras({ ...CONFIG, tenantId: "t-txt" }, "2026-01-01", "2026-01-01", { fetchFn: noJson.fetchFn }), /no es JSON/);
});

test("consultarConsumosFronteras: sin credenciales completas no llama a la API", async () => {
  const { fetchFn, llamadas } = apiSimulada();
  await assert.rejects(consultarConsumosFronteras({ ...CONFIG, clientSecret: null }, "2026-01-01", "2026-01-01", { fetchFn }), /no está configurada/);
  await assert.rejects(consultarConsumosFronteras(null, "2026-01-01", "2026-01-01", { fetchFn }), /no está configurada/);
  assert.equal(llamadas.length, 0);
});

test("consultarConsumosFronteras: un tramo con cientos de miles de filas no desborda la pila", async () => {
  const filas = Array.from({ length: 300000 }, (_, i) => ({ codGenerico: "G", codImportSIC: "FRT1", codExportSIC: "FRT2", fecha: "2026/01/05", hConsumo: (i % 24) + 1, activaImportacion: 1, activaExportacion: 2 }));
  const { fetchFn } = apiSimulada({ cuerpo: filas });
  const r = await consultarConsumosFronteras({ ...CONFIG, tenantId: "t-grande" }, "2026-01-01", "2026-02-10", { fetchFn });
  assert.equal(r.filas.length, 600000); // 2 tramos × 300.000
});

test("fetchConTiempo: una API que no responde se corta con un mensaje claro y se reintenta una vez", async () => {
  let llamadas = 0;
  const colgada = (url, init) => new Promise((_, rechazar) => {
    llamadas++;
    init.signal.addEventListener("abort", () => rechazar(new Error("abortado")));
  });
  await assert.rejects(fetchConTiempo(colgada, "https://x.test", {}, { timeoutMs: 30, reintentos: 1 }), /no respondió en \d+ segundos/);
  assert.equal(llamadas, 2, "un intento y un reintento");
});

test("fetchConTiempo: un corte de red se reintenta y, si se recupera, devuelve la respuesta; los errores HTTP no se reintentan", async () => {
  let n = 0;
  const intermitente = async () => {
    n++;
    if (n === 1) throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET" } });
    return { ok: true, status: 200 };
  };
  const r = await fetchConTiempo(intermitente, "https://x.test", {}, { timeoutMs: 1000, reintentos: 1 });
  assert.equal(r.status, 200);
  assert.equal(n, 2);

  let m = 0;
  const caido = async () => { m++; throw Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } }); };
  await assert.rejects(fetchConTiempo(caido, "https://x.test", {}, { timeoutMs: 1000, reintentos: 1 }), /No se pudo conectar con la API.*ENOTFOUND/);
  assert.equal(m, 2);

  let h = 0;
  const http500 = async () => { h++; return { ok: false, status: 500 }; };
  const resp = await fetchConTiempo(http500, "https://x.test", {}, { timeoutMs: 1000, reintentos: 1 });
  assert.equal(resp.status, 500);
  assert.equal(h, 1, "una respuesta HTTP, aunque sea de error, no se reintenta");
});
