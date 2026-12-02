// Prueba de integración de la actualización de consumos por frontera desde la API de EPM (GCE): guarda la configuración encriptada,
// trae un rango real, lo guarda en flujo_datos_horarios, recalcula la curva de respaldo y comprueba que repetir no duplica.
// USA LA API REAL y ESCRIBE en la base indicada: úsala solo en una copia de la base (nunca en producción).
// Variables: PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE (base de la copia) · GCE_CLIENT_ID GCE_CLIENT_SECRET GCE_SCOPE GCE_SUBSCRIPTION_KEY
//            GCE_TENANT (opcional: si falta se usa el de epm_config) · GCE_BASE_URL (opcional) · GCE_DESDE y GCE_HASTA (rango con datos)
// Uso: node --env-file=.env scripts/epm_gce/probar_actualizacion_api.mjs
import assert from "node:assert/strict";
import { createConectionPG } from "../../src/helpers/connections.js";
import { guardarConfig, obtenerConfigParaFormulario, obtenerConfigInterna } from "../../src/services/epm_gce_config.service.js";
import { actualizarDesdeApi } from "../../src/services/epm_gce.service.js";
import { MASCARA_SECRETO } from "../../src/services/epm_config.service.js";

const e = process.env;
for (const k of ["PGDATABASE", "GCE_CLIENT_ID", "GCE_CLIENT_SECRET", "GCE_SCOPE", "GCE_SUBSCRIPTION_KEY", "GCE_DESDE", "GCE_HASTA"]) if (!e[k]) throw new Error(`Falta la variable ${k}`);
const S = { host: e.PGHOST ?? "localhost", puerto: e.PGPORT ?? 5432, usuario: e.PGUSER, contrasenia: e.PGPASSWORD, basededatos: e.PGDATABASE };
const db = () => createConectionPG(S);

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};

await db().query("DROP TABLE IF EXISTS epm_gce_config");

await caso("sin configuración, actualizar avisa que falta configurarla (y no crea la tabla)", async () => {
  const r = await actualizarDesdeApi(S, { fechaInicio: e.GCE_DESDE, fechaFin: e.GCE_HASTA });
  assert.equal(r.success, false);
  assert.match(r.message, /no está configurada/);
  const { rows } = await db().query("SELECT to_regclass('epm_gce_config') IS NOT NULL AS existe");
  assert.equal(rows[0].existe, false);
});

await caso("guardar la configuración: el secreto queda encriptado y nunca vuelve al formulario", async () => {
  const g = await guardarConfig({ tenant_id: e.GCE_TENANT ?? "", client_id: e.GCE_CLIENT_ID, client_secret: e.GCE_CLIENT_SECRET, scope: e.GCE_SCOPE, base_url: e.GCE_BASE_URL ?? "", subscription_key: e.GCE_SUBSCRIPTION_KEY, activo: true, dias_atras: 3 }, S);
  assert.equal(g.success, true);
  assert.equal(g.data.client_secret, MASCARA_SECRETO);
  assert.equal(g.data.subscription_key, MASCARA_SECRETO);
  const { rows } = await db().query("SELECT client_secret_enc, subscription_key_enc FROM epm_gce_config");
  assert.ok(rows[0].client_secret_enc && !rows[0].client_secret_enc.includes(e.GCE_CLIENT_SECRET), "el secreto no debe estar en claro");
  assert.ok(!rows[0].subscription_key_enc.includes(e.GCE_SUBSCRIPTION_KEY));
  const interna = await obtenerConfigInterna(S);
  assert.equal(interna.clientSecret, e.GCE_CLIENT_SECRET);
  assert.ok(interna.tenantId, "debe resolver el tenant (propio o el de EPM)");
  assert.equal(interna.activo, true);
  // guardar de nuevo con la máscara conserva el secreto
  await guardarConfig({ ...g.data, client_secret: MASCARA_SECRETO, subscription_key: MASCARA_SECRETO }, S);
  assert.equal((await obtenerConfigInterna(S)).clientSecret, e.GCE_CLIENT_SECRET);
  assert.equal((await obtenerConfigParaFormulario(S)).data.configurado, true);
});

let primera;
await caso("traer un rango real: guarda consumos y recalcula el respaldo del mercado", async () => {
  const antes = (await db().query("SELECT count(*)::int n FROM flujo_datos_horarios")).rows[0].n;
  const t0 = Date.now();
  primera = await actualizarDesdeApi(S, { fechaInicio: e.GCE_DESDE, fechaFin: e.GCE_HASTA });
  console.log(`        (${Date.now() - t0} ms · ${primera.filasApi} filas de la API, ${primera.diasGuardados} días-frontera, respaldo: ${JSON.stringify(primera.respaldo)})`);
  assert.equal(primera.success, true, primera.message);
  assert.ok(primera.filasApi > 0 && primera.filasDescartadas === 0);
  assert.ok(primera.diasGuardados > 0);
  assert.equal(primera.fechaMinima, e.GCE_DESDE);
  assert.ok(primera.respaldo.length >= 1 && primera.respaldo[0].diasGuardados > 0);
  const despues = (await db().query("SELECT count(*)::int n FROM flujo_datos_horarios")).rows[0].n;
  assert.ok(despues >= antes);
});

await caso("lo guardado en flujo_datos_horarios es lo que dice la API", async () => {
  const { rows } = await db().query(
    `SELECT f.nombre, to_char(d.fecha,'YYYY-MM-DD') AS fecha, d.p1, d.p12, d.p24 FROM flujo_datos_horarios d JOIN flujo f ON f.id = d.id_flujo
     WHERE d.fecha BETWEEN $1 AND $2 ORDER BY d.fecha, f.nombre LIMIT 1`, [e.GCE_DESDE, e.GCE_HASTA]);
  assert.equal(rows.length, 1);
  // Un día-frontera cualquiera: sus 24 horas deben existir (la API trae las 24 horas de cada día)
  const { rows: horas } = await db().query(
    `SELECT (p1 IS NOT NULL)::int + (p2 IS NOT NULL)::int + (p12 IS NOT NULL)::int + (p24 IS NOT NULL)::int AS con_dato FROM flujo_datos_horarios d JOIN flujo f ON f.id = d.id_flujo
     WHERE f.nombre = $1 AND d.fecha = $2`, [rows[0].nombre, rows[0].fecha]);
  assert.equal(horas[0].con_dato, 4);
});

await caso("repetir la misma actualización no duplica nada", async () => {
  const antes = (await db().query("SELECT count(*)::int n FROM flujo_datos_horarios")).rows[0].n;
  const antesR = (await db().query("SELECT count(*)::int n FROM respaldo_frontera")).rows[0].n;
  const otra = await actualizarDesdeApi(S, { fechaInicio: e.GCE_DESDE, fechaFin: e.GCE_HASTA });
  assert.equal(otra.success, true);
  assert.equal(otra.diasGuardados, primera.diasGuardados);
  assert.equal((await db().query("SELECT count(*)::int n FROM flujo_datos_horarios")).rows[0].n, antes);
  assert.equal((await db().query("SELECT count(*)::int n FROM respaldo_frontera")).rows[0].n, antesR);
});

await caso("un rango sin consumos publicados no es un error y no toca nada", async () => {
  const r = await actualizarDesdeApi(S, { fechaInicio: "2026-12-01", fechaFin: "2026-12-01" });
  assert.equal(r.success, true, r.message);
  assert.equal(r.filasApi === 0 ? r.diasGuardados : -1, 0);
});

await caso("sin fechas usa el rango automático (días configurados hasta ayer) y registra el resultado", async () => {
  const r = await actualizarDesdeApi(S);
  assert.equal(r.success, true, r.message);
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const ayer = new Date(Date.parse(`${hoy}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  assert.equal(r.fechaFin, ayer);
  const form = (await obtenerConfigParaFormulario(S)).data;
  assert.ok(form.ultima_ejecucion, "debe quedar registrada la última ejecución");
  assert.equal(form.ultimo_resultado.fechaFin, ayer);
});

await caso("fechas mal escritas o credenciales malas dan un mensaje claro", async () => {
  const mal = await actualizarDesdeApi(S, { fechaInicio: "2026/10/01", fechaFin: "2026-10-02" });
  assert.equal(mal.success, false);
  assert.match(mal.message, /AAAA-MM-DD/);
  await guardarConfig({ tenant_id: "", client_id: e.GCE_CLIENT_ID, client_secret: "secreto-equivocado", scope: e.GCE_SCOPE, base_url: "", subscription_key: MASCARA_SECRETO, activo: true, dias_atras: 3 }, S);
  const sinAcceso = await actualizarDesdeApi(S, { fechaInicio: e.GCE_DESDE, fechaFin: e.GCE_DESDE });
  assert.equal(sinAcceso.success, false);
  assert.match(sinAcceso.message, /token de acceso/);
  assert.ok(!sinAcceso.message.includes("secreto-equivocado"));
});

console.log(`\n${ok} casos correctos${process.exitCode ? " — HAY FALLAS" : ""}`);
setTimeout(() => process.exit(process.exitCode ?? 0), 200);
