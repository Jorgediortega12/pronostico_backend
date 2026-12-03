import expressLoader from "./express.js";
import colors from "colors";
import Logger from "../helpers/logger.js";
import client from "./redis.js";
import moment from "moment";
import { initCron } from "../services/cron.service.js";
import { initAlertasCron } from "../services/alertas_cron.service.js";
import { initGmrReentrenoCron } from "../services/gmr_reentreno_cron.service.js";
import { initEpmCron } from "../services/epm_cron.service.js";
import { initEpmGceCron } from "../services/epm_gce_cron.service.js";

export default async (app) => {
  try {
    // Load Express
    await expressLoader(app);
    Logger.info(colors.cyan("✓ All loaders initialized successfully"));
  } catch (error) {
    Logger.error(colors.red("Error initializing loaders:"), error);
    throw error;
  }
  //Verificando el servicio de Redis
  let dateRegister = moment(new Date()).format("YYYY-MM-DD HH:mm:ss");
  try {
    await client.set(
      `RedisStatus`,
      JSON.stringify({ RedisStatus: "OK", dateRegister }),
    );
    Logger.info(colors.green("Redis Status Ok! ✌️"));
  } catch (error) {
    Logger.error(colors.red("error loading or connecting Redis"), error);
    throw error;
  }
  // Create credentials admin
  const objectCredentials = {
    perfil: 0,
    estado: 1,
    correo: process.env.EMAIL_ADMIN,
    usuario: process.env.USER_ADMIN,
    contrasenia: process.env.PASS_ADMIN,
    nombre: "Super administrador",
    registro: dateRegister,
  };
  try {
    //Key: usuario_perfil_estado_usuario
    await client.set(
      `usuarios_1_1_${process.env.USER_ADMIN}`,
      JSON.stringify(objectCredentials),
    );
    Logger.info(colors.green("Credentials created! ✌️"));
  } catch (error) {
    Logger.error(colors.red("Error creating admin credentials"), error);
    throw error;
  }
  // Init cron scheduler
  try {
    await initCron();
    Logger.info(colors.green("Cron scheduler initialized! ✌️"));
  } catch (error) {
    Logger.error(colors.red("Error initializing cron scheduler"), error);
  }
  // Init cron de evaluación de alertas (multi-tenant, ver alertas_cron.service.js)
  try {
    initAlertasCron();
  } catch (error) {
    Logger.error(colors.red("Error initializing alertas cron scheduler"), error);
  }
  // Carga diaria (1:00 a.m.) de medidas EPM — ver epm_cron.service.js
  try {
    initEpmCron();
  } catch (error) {
    Logger.error(colors.red("Error initializing EPM cron scheduler"), error);
  }
  // Reentrenamiento automático de modelos GMR (multi-tenant, ver gmr_reentreno_cron.service.js)
  try {
    initGmrReentrenoCron();
  } catch (error) {
    Logger.error(colors.red("Error initializing GMR reentreno cron scheduler"), error);
  }
  // Actualización diaria de consumos por frontera desde la API de EPM (GCE) — ver epm_gce_cron.service.js
  try {
    initEpmGceCron();
  } catch (error) {
    Logger.error(colors.red("Error initializing EPM GCE cron scheduler"), error);
  }
  // El cron de ingesta del Mapa Climático se retiró: el módulo es
  // multi-tenant (cada empresa tiene su propia BD) y un cron sin request
  // HTTP no tiene sesión de la cual derivar a qué empresa conectarse. Por
  // ahora la actualización es sólo manual, vía "Actualizar ahora" en el
  // mapa (usa la sesión del usuario logueado → su propia BD). Ver la nota
  // al final de services/clima_mapa_ingesta.service.js si se retoma.
};
