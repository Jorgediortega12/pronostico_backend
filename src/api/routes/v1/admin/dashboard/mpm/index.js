// routes/mpm.routes.js
import { Router } from "express";
import validator from "../../../../../middleware/validator.js";
import { validatorParamsQuery } from "../../../../../middleware/validatorParamsQuery.js";
import schema from "./access/schema.js";
import * as controllers from "./access/index.js";

const router = Router();

export default function () {
  router.get("/verify/documents", controllers.verifyDocuments);

  router.get(
    "/demand/:year/:month/:previous_days",
    validatorParamsQuery(schema.demand),
    controllers.getDemand,
  );

  router.get(
    "/performance",
    validatorParamsQuery(schema.performance),
    controllers.performance,
  );

  router.get(
    "/convergence",
    validatorParamsQuery(schema.convergence),
    controllers.convergence,
  );

  router.post("/predict", validator(schema.predict), controllers.predict);

  router.post("/predict/excel", validator(schema.predict), controllers.predictExcel);

  router.post("/version/save", validator(schema.saveVersion), controllers.saveVersion);
  router.get("/version/list/:session_id", controllers.listVersions);
  router.get("/version/load/:version_id", controllers.loadVersion);

  return router;
}