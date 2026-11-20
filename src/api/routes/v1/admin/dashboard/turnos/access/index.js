import TurnosService from "../../../../../../../services/turnos.service.js";
import Logger from "../../../../../../../helpers/logger.js";
import { SuccessResponse, InternalError, responseError } from "../../../../../../../helpers/api.response.js";

const service = TurnosService.getInstance();

const handleError = (res, err, accion) => {
  Logger.error(`[${accion}] ${err.message}`);
  if (err.statusCode) return responseError(200, err.message, err.statusCode, res);
  return InternalError(res);
};

export const contexto = async (req, res) => {
  try {
    const data = await service.contexto(req.user.session, req.user.userId ?? null);
    return SuccessResponse(res, data, "Contexto de Entrega de turnos");
  } catch (err) {
    return handleError(res, err, "turnos.contexto");
  }
};

export const iniciarTurno = async (req, res) => {
  try {
    const data = await service.iniciarTurno(req.user.session, req.user.userId ?? null, req.body);
    return SuccessResponse(res, data, "Turno iniciado");
  } catch (err) {
    return handleError(res, err, "turnos.iniciar");
  }
};
