import { Router } from "express";
import validator from "../../../../../middleware/validator.js";
import { validatorParamsQuery } from "../../../../../middleware/validatorParamsQuery.js";
import schema from "./access/schema.js";
import * as controllers from "./access/index.js";

const router = Router();

export default function () {
  // ─── Predict (ML) ──────────────────────────────────────────────────────────
  router.post("/predict", validator(schema.predict), controllers.predict);
  router.post("/predict/excel", validator(schema.predict), controllers.predictExcel);

  // ─── Day Behavior (ML) ─────────────────────────────────────────────────────
  router.post("/day/behavior", validator(schema.dayBehavior), controllers.dayBehavior);
  router.post("/day/behavior/excel", validator(schema.dayBehavior), controllers.dayBehaviorExcel);

  // ─── Monthly Demand ─────────────────────────────────────────────────────────
  router.get("/monthly", controllers.getMonthlyDemand);
  router.get("/monthly/:year", controllers.getMonthlyDemandByYear);
  router.put("/monthly/update", validator(schema.updateMonthlyType), controllers.updateMonthlyType);

  // ─── Monthly Info ───────────────────────────────────────────────────────────
  router.post("/monthly/info", validator(schema.monthlyInfo), controllers.monthlyInfo);

  // ─── Yearly ─────────────────────────────────────────────────────────────────
  router.get("/yearly/last", controllers.getLastYear);
  router.get("/yearly/list", controllers.listHistoricYears);

  // ─── Type Year ──────────────────────────────────────────────────────────────
  router.post("/yearly/type", validator(schema.createTypeYearList), controllers.createTypeYearList);
  router.put("/yearly/type", validator(schema.updateTypeYearList), controllers.updateTypeYearList);
  router.get(
    "/yearly/type/:user_id/:session_id",
    controllers.getTypeYearList
  );

  // ─── User Models ─────────────────────────────────────────────────────────────
  router.post("/model/create", validator(schema.createModel), controllers.createModel);
  router.post("/model/savevalues", validator(schema.saveModelValues), controllers.saveModelValues);
  router.post("/model/savevalues/year", validator(schema.saveModelByYear), controllers.saveModelByYear);
  router.get("/model/values/:model_id", controllers.getModelValues);
  router.get("/model/names/:user_id/:session_id", controllers.getUserModels);
  router.post("/model/type", validator(schema.changeModelType), controllers.changeModelType);

  // ─── Versiones del pronóstico (expiran a 24h) ─────────────────────────────────
  router.post("/version/save", validator(schema.saveVersion), controllers.saveVersion);
  router.get("/version/list/:session_id", controllers.listVersions);
  router.get("/version/load/:version_id", controllers.loadVersion);

  // ─── Sesiones permanentes (+ Excel en Descargas) ──────────────────────────────
  router.post("/sesion/save", validator(schema.saveSesion), controllers.saveSesion);
  router.get("/sesion/list", controllers.listSesiones);
  router.get("/sesion/load/:sesion_id", controllers.loadSesion);

  // ─── Reentrenamiento GMR (proxy ML /v1/retrain/*) ────────────────────────────
  router.get("/reentrenamiento/status", controllers.reentrenoStatus);
  router.post("/reentrenamiento/check", controllers.reentrenoCheck);
  router.post("/reentrenamiento/run", validator(schema.reentrenoRun), controllers.reentrenoRun);
  router.get("/reentrenamiento/jobs/:jobId", validatorParamsQuery(schema.reentrenoJobParam), controllers.reentrenoJob);
  router.post("/reentrenamiento/rollback", validator(schema.reentrenoRollback), controllers.reentrenoRollback);
  router.get("/reentrenamiento/config", controllers.reentrenoGetConfig);
  router.put("/reentrenamiento/config", validator(schema.reentrenoConfig), controllers.reentrenoPutConfig);
  router.get("/reentrenamiento/historial", validatorParamsQuery(schema.reentrenoHistorialQuery), controllers.reentrenoHistorial);

  return router;
}