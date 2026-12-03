// Actualización diaria automática de consumos por frontera desde la API de EPM (GCE), multi-tenant como alertas_cron.service.js:
// recorre las empresas registradas en Redis y actualiza solo las que tienen la API configurada y activada (epm_gce_config.activo).
// Un tenant que falle no detiene a los demás. Las credenciales NO viven en el código (están encriptadas en la BD de cada empresa).
import cron from "node-cron";
import Logger from "../helpers/logger.js";
import colors from "colors";
import MercadosService from "./mercados.service.js";
import { createConectionPG } from "../helpers/connections.js";
import { existeTabla } from "../models/epm_gce_config.model.js";
import { obtenerConfigInterna } from "./epm_gce_config.service.js";
import { actualizarDesdeApi } from "./epm_gce.service.js";

const mercadosService = MercadosService.getInstance();

// Por defecto a las 4:30 a.m. (America/Bogota): antes de las alertas (5:30) y del cron general (6:00), para que ya estén los datos del
// día anterior. Se puede cambiar con EPM_GCE_CRON (formato cron) sin tocar el código.
const EXPRESION = process.env.EPM_GCE_CRON || "30 4 * * *";
const TZ = "America/Bogota";

let cronTask = null;

/** ¿Esta empresa usa la API? (la tabla de configuración existe y está activada). No crea nada en las que no la usan. */
const estaActiva = async (session) => {
  const client = createConectionPG(session);
  try {
    await client.connect();
    if (!(await existeTabla(client))) return false;
  } finally {
    await client.end();
  }
  const config = await obtenerConfigInterna(session);
  return !!config?.activo;
};

export async function actualizarTodosLosTenants() {
  const result = await mercadosService.listar();
  if (!result.success || !result.data) {
    Logger.warn("[EPM_GCE_CRON] No hay mercados/tenants registrados, se omite la actualización.");
    return { tenants_actualizados: 0, tenants_fallidos: 0 };
  }
  let actualizados = 0;
  let fallidos = 0;
  for (const mercado of result.data) {
    const session = mercado?.accesos;
    if (!session?.basededatos) continue;
    try {
      if (!(await estaActiva(session))) continue;
      const r = await actualizarDesdeApi(session);
      if (r.success) {
        actualizados++;
        Logger.info(`[EPM_GCE_CRON] ${session.basededatos}: ${r.message}`);
      } else {
        fallidos++;
        Logger.error(colors.red(`[EPM_GCE_CRON] ${session.basededatos}: ${r.message}`));
      }
    } catch (err) {
      fallidos++;
      Logger.error(colors.red(`[EPM_GCE_CRON] Error en ${session.basededatos}: ${err.message}`));
    }
  }
  return { tenants_actualizados: actualizados, tenants_fallidos: fallidos };
}

export function initEpmGceCron() {
  if (cronTask) return;
  cronTask = cron.schedule(EXPRESION, () => actualizarTodosLosTenants().catch((err) => Logger.error(colors.red(`[EPM_GCE_CRON] Error: ${err.message}`))), { timezone: TZ });
  Logger.info(`[EPM_GCE_CRON] Tarea programada: ${EXPRESION} (${TZ})`);
}
