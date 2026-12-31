// Configuración (encriptada) de la API de consumos por frontera de EPM. Mismo esquema que epm_config.service.js: vive en la BD de la
// empresa y el secreto/la clave de suscripción nunca salen hacia el formulario.
import Logger from "../helpers/logger.js";
import colors from "colors";
import { createConectionPG } from "../helpers/connections.js";
import * as model from "../models/epm_gce_config.model.js";
import { MASCARA_SECRETO, encriptar, desencriptar, obtenerConfigInterna as obtenerConfigEpm } from "./epm_config.service.js";

// La pantalla pide la configuración dos veces a la vez al abrirse: la tabla se crea una sola vez por base (si dos conexiones
// ejecutan CREATE TABLE al mismo tiempo, una falla).
const tablasListas = new Set();
const creando = new Map();
const asegurarTabla = async (session) => {
  const clave = `${session.host}:${session.basededatos}`;
  if (tablasListas.has(clave)) return;
  if (!creando.has(clave)) {
    const tarea = (async () => {
      const c = createConectionPG(session);
      try {
        await c.connect();
        await model.crearTablaSiNoExiste(c);
        tablasListas.add(clave);
      } finally {
        await c.end();
      }
    })().finally(() => creando.delete(clave));
    creando.set(clave, tarea);
  }
  await creando.get(clave);
};

export const BASE_URL_POR_DEFECTO = "https://apimnp.epm.com.co/GCE-PronosDemanda/api/Frontera/";

const aFormulario = (fila) => ({
  tenant_id: fila?.tenant_id ?? "",
  client_id: fila?.client_id ?? "",
  client_secret: fila?.client_secret_enc ? MASCARA_SECRETO : "",
  scope: fila?.scope ?? "",
  base_url: fila?.base_url ?? BASE_URL_POR_DEFECTO,
  subscription_key: fila?.subscription_key_enc ? MASCARA_SECRETO : "",
  activo: !!fila?.activo,
  dias_atras: fila?.dias_atras ?? 3,
  ajuste_error: !!fila?.ajuste_error,
  ajuste_dias: fila?.ajuste_dias ?? 4,
  ultima_ejecucion: fila?.ultima_ejecucion ?? null,
  ultimo_resultado: fila?.ultimo_resultado ?? null,
  configurado: !!fila,
});

/** Para el formulario de Configuración: nunca devuelve secretos. */
export const obtenerConfigParaFormulario = async (session) => {
  const client = createConectionPG(session);
  try {
    await asegurarTabla(session); // antes de connect(): usa su propia conexión y no debe esperarla reteniendo otra
    await client.connect();
    return { success: true, data: aFormulario(await model.obtener(client)) };
  } catch (error) {
    Logger.error(colors.red("Error epm_gce_config obtenerConfigParaFormulario"), error);
    return { success: false, message: "Error al obtener la configuración de la API de consumos por frontera." };
  } finally {
    await client.end();
  }
};

/**
 * Valores reales para llamar a la API. Si no se configuró el tenant de Microsoft se usa el de la configuración de EPM de la empresa
 * (es el mismo directorio de EPM). Devuelve null si falta algo imprescindible.
 */
export const obtenerConfigInterna = async (session) => {
  const client = createConectionPG(session);
  try {
    await client.connect();
    if (!(await model.existeTabla(client))) return null;
    const fila = await model.obtener(client);
    if (!fila) return null;
    let tenantId = fila.tenant_id;
    if (!tenantId) tenantId = (await obtenerConfigEpm(session))?.tenantId ?? null;
    return {
      tenantId,
      clientId: fila.client_id,
      clientSecret: fila.client_secret_enc ? desencriptar(fila.client_secret_enc) : null,
      scope: fila.scope,
      baseUrl: fila.base_url || BASE_URL_POR_DEFECTO,
      subscriptionKey: fila.subscription_key_enc ? desencriptar(fila.subscription_key_enc) : null,
      activo: !!fila.activo,
      diasAtras: fila.dias_atras ?? 3,
      ajusteError: !!fila.ajuste_error,
      ajusteDias: fila.ajuste_dias ?? 4,
    };
  } finally {
    await client.end();
  }
};

export const guardarConfig = async (payload, session) => {
  const client = createConectionPG(session);
  try {
    await asegurarTabla(session); // antes de connect(): usa su propia conexión y no debe esperarla reteniendo otra
    await client.connect();
    const actual = await model.obtener(client);
    // Campo secreto vacío o con la máscara: se conserva el valor ya guardado
    const resolver = (nuevo, encActual) => (!nuevo || nuevo === MASCARA_SECRETO ? (encActual ?? null) : encriptar(nuevo));
    const guardado = await model.guardar(client, {
      tenant_id: payload.tenant_id?.trim() || null,
      client_id: payload.client_id?.trim() || null,
      client_secret_enc: resolver(payload.client_secret, actual?.client_secret_enc),
      scope: payload.scope?.trim() || null,
      base_url: payload.base_url?.trim() || BASE_URL_POR_DEFECTO,
      subscription_key_enc: resolver(payload.subscription_key, actual?.subscription_key_enc),
      activo: !!payload.activo,
      dias_atras: payload.dias_atras ?? 3,
      ajuste_error: !!payload.ajuste_error,
      ajuste_dias: payload.ajuste_dias ?? 4,
    });
    return { success: true, data: aFormulario(guardado) };
  } catch (error) {
    Logger.error(colors.red("Error epm_gce_config guardarConfig"), error);
    return { success: false, message: "Error al guardar la configuración de la API de consumos por frontera." };
  } finally {
    await client.end();
  }
};

/** Guarda cómo terminó la última actualización (se muestra en Configuración). */
export const registrarEjecucion = async (session, resultado) => {
  const client = createConectionPG(session);
  try {
    await client.connect();
    if (await model.existeTabla(client)) await model.registrarEjecucion(client, resultado);
  } catch (error) {
    Logger.error(colors.red("Error epm_gce_config registrarEjecucion"), error);
  } finally {
    await client.end();
  }
};
