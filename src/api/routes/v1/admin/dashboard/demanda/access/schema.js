import Joi from "joi";

export default {
  // POST /demanda/predict
  predict: Joi.object({
    id: Joi.number().integer().valid(1, 2, 3, 4).required(), // 1=RF, 2=XGB, 3=SARIMAX, 4=Climático + ONI
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
    start_date: Joi.string().required(),
    end_date: Joi.string().required(),
    // Sensibilidad opcional: variación % del IPC por año (año -> %), solo RF y XGBoost
    ipc_growth_by_year: Joi.object().pattern(/^\d{4}$/, Joi.number().min(-15).max(25)),
    // Escenario ENSO opcional mes a mes ("YYYY-MM" -> fase), solo modelo climático
    enso_phase_by_month: Joi.object().pattern(
      /^\d{4}-(0[1-9]|1[0-2])$/,
      Joi.string().valid("NORMAL", "NIÑO", "NIÑA"),
    ),
  }),

  // POST /demanda/day/behavior
  dayBehavior: Joi.object({
    model_type: Joi.number().integer().valid(0, 1).required(),
    model_id: Joi.number().integer().required(),
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
    start_date: Joi.string().required(),
    end_date: Joi.string().required(),
    lag: Joi.number().integer().min(0).default(0),
  }),

  // GET /demanda/monthly/:year
  monthlyByYear: Joi.object({
    year: Joi.number().integer().required(),
  }),

  // PUT /demanda/monthly/update
  updateMonthlyType: Joi.object({
    values: Joi.object()
      .pattern(
        Joi.string(), // year key
        Joi.object().pattern(
          Joi.string(), // month key
          Joi.string().valid("NORMAL", "NIÑO", "NIÑA")
        )
      )
      .required(),
  }),

  // POST /demanda/monthly/info
  monthlyInfo: Joi.object({
    year: Joi.number().integer().required(),
    month: Joi.number().integer().min(1).max(12).required(),
    predicition: Joi.number().optional().allow(null),
  }),

  // POST /demanda/model/create
  createModel: Joi.object({
    model_name: Joi.string().required(),
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
    start_date: Joi.string().required(),
    end_date: Joi.string().required(),
  }),

  // POST /demanda/model/savevalues
  saveModelValues: Joi.object({
    model_id: Joi.number().integer().required(),
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
    dates: Joi.array().items(Joi.string()).required(),
    values: Joi.array().items(Joi.number()).required(),
  }),

  // GET /demanda/model/values/:model_id
  modelValues: Joi.object({
    model_id: Joi.number().integer().required(),
  }),

  // GET /demanda/model/names/:user_id/:session_id
  userModels: Joi.object({
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
  }),

  // POST /demanda/model/type
  changeModelType: Joi.object({
    model_id: Joi.number().integer().required(),
    dates: Joi.array().items(Joi.string()).required(),
    types: Joi.array().items(Joi.string().valid("NORMAL", "NIÑO", "NIÑA")).required(),
  }),

  // POST /demanda/model/savevalues/year
  saveModelByYear: Joi.object({
    model_id: Joi.number().integer().required(),
    year: Joi.number().integer().required(),
    predict_year: Joi.number().integer().required(),
  }),

  // POST /demanda/yearly/type
  createTypeYearList: Joi.object({
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
  }),

  // PUT /demanda/yearly/type
  updateTypeYearList: Joi.object({
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
    year: Joi.array().items(Joi.number().integer()).required(),
    type: Joi.array().items(Joi.string().valid("TIPICO", "ATIPICO")).required(),
  }),

  // GET /demanda/yearly/type/:user_id/:session_id
  getTypeYearList: Joi.object({
    user_id: Joi.number().integer().required(),
    session_id: Joi.number().integer().required(),
  }),

  // POST /demanda/version/save
  saveVersion: Joi.object({
    model_id: Joi.number().integer().allow(null).optional(),
    user_id: Joi.any().strip(),
    session_id: Joi.number().integer().required(),
    nombre: Joi.string().allow(null, "").optional(),
    start_date: Joi.string().allow(null, "").optional(),
    end_date: Joi.string().allow(null, "").optional(),
    observacion: Joi.string().allow(null, "").optional(),
    dates: Joi.array().items(Joi.string()).required(),
    values: Joi.array().items(Joi.number()).required(),
    climate_type: Joi.array().items(Joi.string()).optional(),
  }),

  // POST /demanda/sesion/save
  saveSesion: Joi.object({
    model_id: Joi.number().integer().allow(null).optional(),
    model_name: Joi.string().allow(null, "").max(255).optional(),
    usuario: Joi.string().allow(null, "").max(255).optional(),
    nombre: Joi.string().trim().min(1).max(255).required(),
    start_date: Joi.string().allow(null, "").optional(),
    end_date: Joi.string().allow(null, "").optional(),
    observacion: Joi.string().allow(null, "").optional(),
    dates: Joi.array().items(Joi.string()).min(1).required(),
    values: Joi.array().items(Joi.number()).min(1).required(),
    climate_type: Joi.array().items(Joi.string()).optional(),
    // Instantánea de la pantalla (gráfica con real y pronóstico, crecimiento %): se devuelve igual al cargar.
    datos: Joi.object({
      chart: Joi.array().items(Joi.object({ name: Joi.string(), real: Joi.number(), prediccion: Joi.number() })).max(1200).optional(),
      crec: Joi.array().max(1200).optional(),
    }).optional(),
  }),

  // ─── Reentrenamiento GMR ───────────────────────────────────────────────────
  reentrenoRun: Joi.object({
    modelos: Joi.array().items(Joi.number().integer().valid(1, 2, 3, 4)).min(1).unique().optional(),
  }),
  reentrenoRollback: Joi.object({
    modelo: Joi.number().integer().valid(1, 2, 3, 4).required(),
    version: Joi.string().max(60).optional(),
  }),
  reentrenoConfig: Joi.object({
    auto_activo: Joi.boolean().required(),
    hora: Joi.string().pattern(/^([01]?\d|2[0-3]):[0-5]\d$/).default("03:30"),
    margen_promocion: Joi.number().min(0).max(0.5).required(),
    umbral_mape: Joi.number().greater(0).max(100).required(),
    meses_monitoreo: Joi.number().integer().min(1).max(24).required(),
    modelos: Joi.array().items(Joi.number().integer().valid(1, 2, 3, 4)).min(1).unique().required(),
  }),
  reentrenoJobParam: Joi.object({
    jobId: Joi.string().max(100).required(),
  }),
  reentrenoHistorialQuery: Joi.object({
    limit: Joi.number().integer().min(1).max(200).default(20),
  }),
};
