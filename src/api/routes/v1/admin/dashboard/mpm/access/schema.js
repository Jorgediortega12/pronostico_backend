import Joi from "joi";

export default {
  // Body de /predict y /predict/excel (equivale a MPMPredictSchema del origen)
  predict: Joi.object({
    id: Joi.number().integer().valid(1, 2, 3, 4).required(),
    last_date: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2}$/)
      .required(),
    previous_days: Joi.number().integer().min(0).max(15).required(),
    type: Joi.number().integer().min(0).default(0),
  }),

  // Params de /demand/:year/:month/:previous_days
  demand: Joi.object({
    year: Joi.number().integer().required(),
    month: Joi.number().integer().min(1).max(12).required(),
    previous_days: Joi.number().integer().min(0).max(15).required(),
  }),

  // Query de GET /performance (rendimiento histórico del modelo MPM)
  performance: Joi.object({
    months: Joi.number().integer().min(1).max(12).default(6),
    cut_day: Joi.number().integer().min(1).max(28).default(1),
  }),

  // Query de GET /convergence (convergencia del pronóstico MPM por horizonte y corte)
  convergence: Joi.object({
    months: Joi.number().integer().min(1).max(6).default(3),
  }),

  saveVersion: Joi.object({
    user_id: Joi.any().strip(),
    session_id: Joi.number().integer().required(),
    nombre: Joi.string().allow(null, "").optional(),
    modelo_id: Joi.number().integer().allow(null).optional(),
    tipo_archivo: Joi.number().integer().allow(null).optional(),
    last_date: Joi.string().allow(null, "").optional(),
    previous_days: Joi.number().integer().allow(null).optional(),
    payload: Joi.object().required(),
  }),
};