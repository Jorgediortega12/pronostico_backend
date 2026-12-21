// API de consumos por frontera de EPM (GCE - Pronóstico de demanda, método POST ConsumosFronteras).
// Reemplaza la subida manual del archivo de consumo horario por frontera: trae las mismas columnas (código genérico, código SIC de
// importación y de exportación, fecha, hora 1-24 y energía activa/reactiva) y las guarda en flujo_datos_horarios con el mismo
// proceso que el archivo; después recalcula la curva de respaldo (ecuación de frontera) de los días traídos.
// Autenticación OAuth 2.0 (client credentials de Microsoft) + clave de suscripción. Las credenciales viven encriptadas en la BD de la
// empresa (epm_gce_config), nunca en el código.
import { createHash } from "node:crypto";
import Logger from "../helpers/logger.js";
import colors from "colors";
import { createConectionPG } from "../helpers/connections.js";
import { obtenerConfigInterna, registrarEjecucion } from "./epm_gce_config.service.js";
import { guardarConsumoHorarioFilas, calcularYGuardar } from "./ecuacion_frontera.service.js";

/** Días por consulta: el rango se parte en tramos para no pedirle a la API meses de golpe. */
export const MAX_DIAS_POR_CONSULTA = 31;
const TZ = "America/Bogota";
/** Tiempo máximo de espera por respuesta de la API (cada tramo trae cientos de miles de filas) y reintentos ante cortes o tiempo agotado. */
export const TIMEOUT_API_MS = 4 * 60 * 1000;
const REINTENTOS = 1;
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

// ── Fechas ───────────────────────────────────────────────────────────────────

export const hoyBogota = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

export const sumarDias = (iso, dias) => new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86400000).toISOString().slice(0, 10);

/** Rango por defecto de la actualización automática: desde (hoy - diasAtras) hasta ayer. */
export const rangoAutomatico = (diasAtras, hoy = hoyBogota()) => ({ fechaInicio: sumarDias(hoy, -diasAtras), fechaFin: sumarDias(hoy, -1) });

/** Parte [inicio, fin] en tramos de a lo sumo `max` días: [{ fechaInicio, fechaFin }]. */
export const dividirRango = (fechaInicio, fechaFin, max = MAX_DIAS_POR_CONSULTA) => {
  const tramos = [];
  let desde = fechaInicio;
  while (desde <= fechaFin) {
    const hasta = sumarDias(desde, max - 1) < fechaFin ? sumarDias(desde, max - 1) : fechaFin;
    tramos.push({ fechaInicio: desde, fechaFin: hasta });
    desde = sumarDias(hasta, 1);
  }
  return tramos;
};

/** «YYYY-MM-DD» que existe de verdad en el calendario (rechaza 2026-02-30). */
const esFechaReal = (iso) => {
  if (!FECHA_ISO.test(String(iso ?? ""))) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

export const validarRango = (fechaInicio, fechaFin) => {
  if (!esFechaReal(fechaInicio) || !esFechaReal(fechaFin)) {
    return "Las fechas deben tener el formato AAAA-MM-DD.";
  }
  if (fechaInicio > fechaFin) return "La fecha inicial no puede ser posterior a la final.";
  return null;
};

// ── Respuesta de la API ──────────────────────────────────────────────────────

/** «2026/01/20» → «2026-01-20» (null si no tiene ese formato). */
export const fechaDeApi = (texto) => {
  const m = /^(\d{4})[/-](\d{2})[/-](\d{2})$/.exec(String(texto ?? "").trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

/**
 * Pasa las filas de la API al formato con que se guarda el consumo (el mismo del archivo). Las filas con fecha u hora inválidas se
 * descartan y se cuentan. Devuelve { filas, descartadas }.
 */
export const normalizarFilasApi = (json) => {
  if (!Array.isArray(json)) throw new Error("La API no devolvió una lista de consumos.");
  const filas = [];
  let descartadas = 0;
  for (const r of json) {
    const fechaISO = fechaDeApi(r?.fecha);
    const periodo = Number(r?.hConsumo);
    if (!fechaISO || !Number.isInteger(periodo) || periodo < 1 || periodo > 24) {
      descartadas++;
      continue;
    }
    filas.push({
      codGenerico: r.codGenerico ?? null,
      codImport: r.codImportSIC ?? null,
      codExport: r.codExportSIC ?? null,
      fechaISO,
      periodo,
      activaImport: Number(r.activaImportacion) || 0,
      reactivaImport: Number(r.reactivaImportacion) || 0,
      activaExport: Number(r.activaExportacion) || 0,
      reactivaExport: Number(r.reactivaExportacion) || 0,
    });
  }
  return { filas, descartadas };
};

/** Mensaje legible de un error de la API (respuestas «Problem Details»: title/detail/status). */
export const mensajeDeError = (status, cuerpo) => {
  let detalle = "";
  try {
    const j = JSON.parse(cuerpo);
    detalle = [j.title, j.detail].filter(Boolean).join(": ");
  } catch {
    detalle = String(cuerpo ?? "").slice(0, 200);
  }
  const porCodigo = { 400: "solicitud no válida", 401: "no autenticado (revisa las credenciales)", 403: "sin permisos", 500: "error interno del servicio de EPM" };
  return `La API de consumos por frontera respondió ${status}${porCodigo[status] ? ` (${porCodigo[status]})` : ""}${detalle ? ` — ${detalle}` : ""}.`;
};

// ── Cliente ──────────────────────────────────────────────────────────────────

/**
 * fetch con tiempo máximo: sin él, una API que no responde dejaría colgada la actualización (y la tarea programada) para siempre.
 * Ante tiempo agotado o corte de red se reintenta una vez; las respuestas con error HTTP no se reintentan (las explica quien llama).
 */
export const fetchConTiempo = async (fetchFn, url, init, { timeoutMs = TIMEOUT_API_MS, reintentos = REINTENTOS } = {}) => {
  let ultimo;
  for (let intento = 0; intento <= reintentos; intento++) {
    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), timeoutMs);
    try {
      return await fetchFn(url, { ...init, signal: control.signal });
    } catch (err) {
      ultimo = control.signal.aborted
        ? new Error(`La API de consumos por frontera no respondió en ${Math.round(timeoutMs / 1000)} segundos.`)
        : new Error(`No se pudo conectar con la API de consumos por frontera (${err?.cause?.code ?? err?.message ?? "error de red"}).`);
    } finally {
      clearTimeout(temporizador);
    }
  }
  throw ultimo;
};

const tokens = new Map(); // «tenant|client» → { valor, vence }

const obtenerToken = async (config, fetchFn, opcionesFetch) => {
  // La clave incluye una huella del secreto: si se cambian las credenciales, el token anterior ya no vale
  const clave = `${config.tenantId}|${config.clientId}|${createHash("sha256").update(String(config.clientSecret)).digest("hex").slice(0, 16)}`;
  const guardado = tokens.get(clave);
  if (guardado && guardado.vence > Date.now()) return guardado.valor;

  const res = await fetchConTiempo(
    fetchFn,
    `https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, scope: config.scope, grant_type: "client_credentials" }),
    },
    opcionesFetch,
  );
  const datos = await res.json().catch(() => null);
  if (!res.ok || !datos?.access_token) {
    throw new Error(`No se pudo obtener el token de acceso (${res.status})${datos?.error_description ? `: ${String(datos.error_description).split("\r")[0]}` : "."}`);
  }
  tokens.set(clave, { valor: datos.access_token, vence: Date.now() + Math.max(60, Number(datos.expires_in) - 120) * 1000 });
  return datos.access_token;
};

/** Consumos por frontera de un tramo de fechas (llamada cruda: devuelve el JSON de la API). */
const consultarTramo = async (config, token, fechaInicio, fechaFin, fetchFn, opcionesFetch) => {
  const base = config.baseUrl.endsWith("/") ? config.baseUrl : `${config.baseUrl}/`;
  const res = await fetchConTiempo(
    fetchFn,
    `${base}ConsumosFronteras`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Ocp-Apim-Subscription-Key": config.subscriptionKey, "Content-Type": "application/json" },
      body: JSON.stringify({ fechaInicio, fechaFin }),
    },
    opcionesFetch,
  );
  const cuerpo = await res.text();
  if (!res.ok) {
    if (res.status === 401) tokens.clear(); // token vencido o revocado: se pide otro la próxima vez
    throw new Error(mensajeDeError(res.status, cuerpo));
  }
  try {
    return JSON.parse(cuerpo);
  } catch {
    throw new Error("La API de consumos por frontera devolvió una respuesta que no es JSON.");
  }
};

/** Todos los consumos de un rango (partido en tramos). Devuelve { filas, descartadas }. */
export const consultarConsumosFronteras = async (config, fechaInicio, fechaFin, { fetchFn = fetch, timeoutMs = TIMEOUT_API_MS, reintentos = REINTENTOS } = {}) => {
  const opcionesFetch = { timeoutMs, reintentos };
  if (!config?.tenantId || !config.clientId || !config.clientSecret || !config.scope || !config.subscriptionKey) {
    throw new Error("La API de consumos por frontera no está configurada — completa las credenciales en Configuración > EPM.");
  }
  const token = await obtenerToken(config, fetchFn, opcionesFetch);
  const filas = [];
  let descartadas = 0;
  for (const tramo of dividirRango(fechaInicio, fechaFin)) {
    const json = await consultarTramo(config, token, tramo.fechaInicio, tramo.fechaFin, fetchFn, opcionesFetch);
    const r = normalizarFilasApi(json);
    // Un tramo de 31 días trae más de 100.000 filas: con push(...lista) se desborda la pila
    for (const f of r.filas) filas.push(f);
    descartadas += r.descartadas;
  }
  return { filas, descartadas };
};

// ── Actualización: API → flujo_datos_horarios → curva de respaldo ────────────

/** Mercados con ecuación de frontera configurada (nombre tal como lo usa el respaldo: ucp.aux2). */
const mercadosConEcuacion = async (client) => {
  const { rows } = await client.query(
    `SELECT DISTINCT u.aux2 AS nombre FROM equivalencia_flujo ef JOIN ucp u ON u.codigo = ef.codigo_ucp
     WHERE ef.estado = 1 AND u.aux2 IS NOT NULL AND u.aux2 <> '' ORDER BY 1`,
  );
  return rows.map((r) => r.nombre);
};

/**
 * Trae los consumos del rango, los guarda y recalcula la curva de respaldo de esos días.
 * opciones: { fechaInicio, fechaFin (por defecto, el rango automático), recalcular = true, ajusteError, ajusteDias (por defecto, los de la
 *             configuración: igual que la casilla «ajuste por error» de Actualización de datos), fetchFn }
 * Devuelve { success, message, ...resumen }. Nunca lanza: el resultado también se registra en la configuración.
 */
export const actualizarDesdeApi = async (session, opciones = {}) => {
  const inicio = Date.now();
  const config = await obtenerConfigInterna(session);
  if (!config) {
    return { success: false, message: "La API de consumos por frontera no está configurada — completa las credenciales en Configuración > EPM." };
  }
  const rango = opciones.fechaInicio && opciones.fechaFin ? { fechaInicio: opciones.fechaInicio, fechaFin: opciones.fechaFin } : rangoAutomatico(config.diasAtras);
  const errorRango = validarRango(rango.fechaInicio, rango.fechaFin);
  if (errorRango) return { success: false, message: errorRango };
  const recalcular = opciones.recalcular !== false;
  const ajusteError = opciones.ajusteError ?? config.ajusteError;
  const ajusteDias = opciones.ajusteDias ?? config.ajusteDias;

  const resumen = { fechaInicio: rango.fechaInicio, fechaFin: rango.fechaFin, filasApi: 0, filasDescartadas: 0, filasUsadas: 0, diasGuardados: 0, fechaMinima: null, fechaMaxima: null, respaldo: [] };
  const client = createConectionPG(session);
  try {
    const { filas, descartadas } = await consultarConsumosFronteras(config, rango.fechaInicio, rango.fechaFin, { fetchFn: opciones.fetchFn });
    resumen.filasApi = filas.length;
    resumen.filasDescartadas = descartadas;

    await client.connect();
    const guardado = await guardarConsumoHorarioFilas(client, filas, { exigirCoincidencia: false });
    resumen.filasUsadas = guardado.filasUsadas;
    resumen.diasGuardados = guardado.diasFlujoGuardados;
    resumen.fechaMinima = guardado.fechaMinima;
    resumen.fechaMaxima = guardado.fechaMaxima;

    if (recalcular && guardado.diasFlujoGuardados > 0) {
      for (const mercado of await mercadosConEcuacion(client)) {
        // Los días que llegan a medias no se publican solos: la pantalla avisa y el usuario decide.
        const r = await calcularYGuardar(mercado, session, guardado.fechaMinima, guardado.fechaMaxima, { ajusteError, ajusteDias }, { omitirIncompletos: true });
        resumen.respaldo.push({ mercado, diasGuardados: r.diasGuardados, factorCorreccion: r.factorCorreccion, ajusteError: r.ajusteError, diasOmitidos: r.diasOmitidos });
      }
    }

    const incompletos = resumen.respaldo
      .filter((r) => r.diasOmitidos?.some((d) => d.incompleto))
      .map((r) => `${r.mercado}: ${r.diasOmitidos.filter((d) => d.incompleto).map((d) => d.fecha).join(", ")}`);
    const avisoIncompletos = incompletos.length ? ` Días incompletos sin publicar (${incompletos.join("; ")}).` : "";
    const mensaje =
      filas.length === 0
        ? "La API no devolvió consumos para ese rango (puede que EPM aún no los tenga publicados)."
        : `Se guardaron ${resumen.diasGuardados} días-frontera de ${guardado.fechaMinima} a ${guardado.fechaMaxima}` +
          (resumen.respaldo.length
          ? `; respaldo recalculado para ${resumen.respaldo.map((r) => r.mercado).join(", ")}${ajusteError ? ` con ajuste por error (últimos ${ajusteDias} días del mismo tipo de día)` : ""}.`
          : ".") + avisoIncompletos;
    const resultado = { success: true, message: mensaje, ...resumen, duracionMs: Date.now() - inicio };
    await registrarEjecucion(session, resultado);
    return resultado;
  } catch (error) {
    Logger.error(colors.red(`[EPM_GCE] Error actualizando consumos por frontera: ${error.message}`));
    const resultado = { success: false, message: error.message, ...resumen, duracionMs: Date.now() - inicio };
    await registrarEjecucion(session, resultado);
    return resultado;
  } finally {
    await client.end();
  }
};
