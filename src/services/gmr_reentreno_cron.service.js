// Cron multi-tenant del reentrenamiento automático de modelos GMR.
// Patrón de alertas_cron.service.js: tenants desde MercadosService.listar(),
// try/catch por tenant. Un tick cada 10 min (America/Bogota); cada tenant con
// auto_activo se procesa una vez al día dentro de la ventana que arranca a la
// hora configurada (def. 03:30): check -> run (trigger auto) -> poll -> historial.
import cron from "node-cron";
import colors from "colors";
import Logger from "../helpers/logger.js";
import MercadosService from "./mercados.service.js";
import DemandaService from "./demanda.service.js";
import { ahoraBogota, toca } from "../utils/gmrReentreno.js";

const mercadosService = MercadosService.getInstance();
const demandaService = DemandaService.getInstance();

let cronTask = null;
const enCurso = new Set(); // tenants con un ciclo activo (anti-solape)
const ultimoDia = new Map(); // tenant -> 'YYYY-MM-DD' del último intento

const tenantKey = (s) => `${s.host}:${s.puerto}/${s.basededatos}`;

export async function procesarTenant(session, ahora = ahoraBogota()) {
  const key = tenantKey(session);
  if (enCurso.has(key)) return "ocupado";
  const cfg = await demandaService.getReentrenoConfig(session);
  if (!toca(cfg, ahora, ultimoDia.get(key))) return "omitido";

  enCurso.add(key);
  ultimoDia.set(key, ahora.dia);
  try {
    const check = await demandaService.reentrenoCheck(session);
    if (!check.success) throw new Error(`check falló: ${check.message}`);
    if (!check.data?.should_retrain) {
      Logger.info(`[GMR_REENTRENO_CRON] ${session.basededatos}: sin necesidad de reentrenar`);
      return "sin_cambio";
    }
    const run = await demandaService.reentrenoRun(session, {
      modelos: cfg.modelos, trigger: "auto", usuario: "cron",
    });
    if (!run.success) {
      const e = new Error(`run falló: ${run.message}`);
      e.statusCode = run.statusCode;
      throw e;
    }
    // reentrenoRun ya deja un seguidor que cierra el historial; aquí solo se espera el final.
    const final = await esperarFinal(session, run.data.job_id);
    if (final?.estado === "error") {
      Logger.error(colors.red(`[GMR_REENTRENO_CRON] ${session.basededatos}: job ${run.data.job_id} terminó con error: ${final.error}`));
      return "error";
    }
    return "completado";
  } catch (err) {
    // Fallo transitorio (ML caído, etc.): permitir reintento en el siguiente tick
    // mientras siga la ventana. Un 409 (job activo) o un job fallido no se reintentan.
    if (err?.statusCode !== 409) ultimoDia.delete(key);
    throw err;
  } finally {
    enCurso.delete(key);
  }
}

async function esperarFinal(session, jobId, timeoutMs = 45 * 60 * 1000) {
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    await new Promise((r) => setTimeout(r, 15000));
    const r = await demandaService.reentrenoJob(session, jobId);
    if (r?.success && ["completado", "error"].includes(r.data?.estado)) return r.data;
  }
  return null;
}

export async function tickReentrenoTodosLosTenants() {
  const result = await mercadosService.listar();
  if (!result.success || !result.data) return;
  for (const mercado of result.data) {
    const session = mercado?.accesos;
    if (!session?.basededatos) continue;
    // Sin await entre tenants: un job largo no debe retrasar a los demás;
    // el flag enCurso evita solapes del mismo tenant entre ticks.
    procesarTenant(session).catch((err) =>
      Logger.error(colors.red(`[GMR_REENTRENO_CRON] Error en tenant ${session.basededatos}: ${err.message}`)),
    );
  }
}

export function initGmrReentrenoCron() {
  if (cronTask) return;
  cronTask = cron.schedule("*/10 * * * *", tickReentrenoTodosLosTenants, { timezone: "America/Bogota" });
  Logger.info("[GMR_REENTRENO_CRON] Tarea programada: */10 * * * * (America/Bogota), ventana desde hora configurada (def. 03:30)");
}
