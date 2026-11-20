import Joi from "joi";

export default {
  // zona_id / seccion_id: 0 o null = "sin asignar" (como en el original). turno_id es obligatorio.
  iniciarTurno: Joi.object({
    zona_id: Joi.number().integer().min(0).allow(null),
    seccion_id: Joi.number().integer().min(0).allow(null),
    turno_id: Joi.number().integer().min(1).required(),
  }),
};
