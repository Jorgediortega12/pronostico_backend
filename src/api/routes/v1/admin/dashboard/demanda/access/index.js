import DemandaModel from "../../../../../../../models/demanda.model.js";
import { crearServicioSesiones, SesionError } from "../../../../../../../services/demanda.sesiones.js";
import DemandaService from "../../../../../../../services/demanda.service.js";
import Logger from "../../../../../../../helpers/logger.js";
import {
  SuccessResponse,
  InternalError,
  responseError,
} from "../../../../../../../helpers/api.response.js";

const service = DemandaService.getInstance();

// ─── Predict (proxy ML) ───────────────────────────────────────────────────────

export const predict = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await service.predict(session, req.body);
    if (!result.success) {
      Logger.error(`[predict] ML error: ${JSON.stringify(result)}`);
      return responseError(200, result.message, 422, res);
    }
    return SuccessResponse(res, result.data, "Predicción generada correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const predictExcel = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await service.predictExcel(session, req.body);
    if (!result.success) return responseError(200, result.message, 422, res);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="Prediccion_Caribe_Mar.xlsx"');
    return res.send(Buffer.from(result.buffer));
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── Day Behavior (proxy ML) ─────────────────────────────────────────────────

export const dayBehavior = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await service.dayBehavior(session, req.body);
    if (!result.success) return responseError(200, result.message, 422, res);
    return SuccessResponse(res, result.data, "Comportamiento diario generado correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const dayBehaviorExcel = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await service.dayBehaviorExcel(session, req.body);
    if (!result.success) return responseError(200, result.message, 422, res);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Comportamiento_Diario_${Date.now()}.xlsx"`
    );
    return res.send(Buffer.from(result.buffer));
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── Monthly Demand ──────────────────────────────────────────────────────────

export const getMonthlyDemand = async (req, res) => {
  try {
    const { session } = req.user;
    const data = await service.getMonthlyDemand(session);
    return SuccessResponse(res, data, "Demanda mensual obtenida correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const getMonthlyDemandByYear = async (req, res) => {
  try {
    const { session } = req.user;
    const year = parseInt(req.params.year);
    const data = await service.getMonthlyDemandByYear(session, year);
    return SuccessResponse(res, data, "Demanda mensual por año obtenida correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const updateMonthlyType = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await service.updateMonthlyType(session, req.body.values);
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── Monthly Info ────────────────────────────────────────────────────────────

export const monthlyInfo = async (req, res) => {
  try {
    const { session } = req.user;
    const { year, month, predicition } = req.body;
    const data = await service.getMonthlyInfo(session, year, month, predicition ?? null);
    return SuccessResponse(res, data, "Información mensual obtenida correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── Yearly ──────────────────────────────────────────────────────────────────

export const getLastYear = async (req, res) => {
  try {
    const { session } = req.user;
    const data = await service.getLastYear(session);
    return SuccessResponse(res, data, "Último año obtenido correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const listHistoricYears = async (req, res) => {
  try {
    const { session } = req.user;
    const data = await service.listHistoricYears(session);
    return SuccessResponse(res, data, "Años históricos obtenidos correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── Type Year ───────────────────────────────────────────────────────────────

export const createTypeYearList = async (req, res) => {
  try {
    const { session } = req.user;
    const { user_id, session_id } = req.body;
    const result = await service.createTypeYearList(session, user_id, session_id);
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const updateTypeYearList = async (req, res) => {
  try {
    const { session } = req.user;
    const { user_id, session_id, year, type } = req.body;
    const result = await service.updateTypeYearList(session, user_id, session_id, year, type);
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const getTypeYearList = async (req, res) => {
  try {
    const { session } = req.user;
    const user_id = parseInt(req.params.user_id);
    const session_id = parseInt(req.params.session_id);
    const data = await service.getTypeYearList(session, user_id, session_id);
    return SuccessResponse(res, data, "Lista de tipos de año obtenida correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── User Models ─────────────────────────────────────────────────────────────

export const createModel = async (req, res) => {
  try {
    const { session } = req.user;
    const { model_name, user_id, session_id, start_date, end_date } = req.body;
    const result = await service.createNewModel(session, model_name, user_id, session_id, start_date, end_date);
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const getUserModels = async (req, res) => {
  try {
    const { session } = req.user;
    const user_id = parseInt(req.params.user_id);
    const session_id = parseInt(req.params.session_id);
    const data = await service.listUserModels(session, user_id, session_id);
    return SuccessResponse(res, data, "Modelos obtenidos correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const saveModelValues = async (req, res) => {
  try {
    const { session } = req.user;
    const { model_id, user_id, session_id, dates, values } = req.body;
    const result = await service.saveModelValues(session, user_id, session_id, model_id, dates, values);
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const getModelValues = async (req, res) => {
  try {
    const { session } = req.user;
    const model_id = parseInt(req.params.model_id);
    const data = await service.retrieveModelValues(session, model_id);
    return SuccessResponse(res, data, "Valores del modelo obtenidos correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const changeModelType = async (req, res) => {
  try {
    const { session } = req.user;
    const { model_id, dates, types } = req.body;
    const data = await service.changeModelMonthlyType(session, model_id, dates, types);
    return SuccessResponse(res, data, "Tipo climático actualizado correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const saveModelByYear = async (req, res) => {
  try {
    const { session } = req.user;
    const { model_id, year, predict_year } = req.body;
    const data = await service.changeModelBasedOnYear(session, model_id, year, predict_year);
    return SuccessResponse(res, data, "Modelo actualizado por año correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

// ─── Versiones permanentes ─────────────────────────────────────────────────────

export const saveVersion = async (req, res) => {
  try {
    const { session, userId } = req.user;
    if (userId == null) {
      return responseError(
        200,
        "Sesión sin identificador de usuario. Vuelva a iniciar sesión.",
        401,
        res,
      );
    }
    const result = await service.guardarVersion(session, {
      ...req.body,
      user_id: userId,
    });
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const listVersions = async (req, res) => {
  try {
    const { session, userId } = req.user;
    // Las versiones persisten por usuario (no por sesión), para retomarlas luego.
    const data = await service.listVersions(session, userId);
    return SuccessResponse(res, data, "Versiones obtenidas correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const loadVersion = async (req, res) => {
  try {
    const { session } = req.user;
    const versionId = parseInt(req.params.version_id);
    const data = await service.loadVersion(session, versionId);
    return SuccessResponse(res, data, "Versión cargada correctamente");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};
// ─── Sesiones permanentes (con su Excel en Descargas) ──────────────────────────

const sesiones = crearServicioSesiones({ model: DemandaModel.getInstance() });

const respuestaSesion = (res, err) => {
  if (err instanceof SesionError) return responseError(200, err.message, err.status, res);
  Logger.error(err);
  return InternalError(res);
};

export const saveSesion = async (req, res) => {
  try {
    if (req.user.userId == null) {
      return responseError(200, "Sesión sin identificador de usuario. Vuelva a iniciar sesión.", 401, res);
    }
    const result = await sesiones.guardar(req.user, req.body);
    return SuccessResponse(res, result, result.message);
  } catch (err) {
    return respuestaSesion(res, err);
  }
};

export const listSesiones = async (req, res) => {
  try {
    return SuccessResponse(res, await sesiones.listar(req.user.session), "Sesiones obtenidas correctamente");
  } catch (err) {
    return respuestaSesion(res, err);
  }
};

export const loadSesion = async (req, res) => {
  try {
    const id = parseInt(req.params.sesion_id, 10);
    if (!Number.isInteger(id)) return responseError(200, "Sesión inválida.", 400, res);
    return SuccessResponse(res, await sesiones.cargar(req.user.session, id), "Sesión cargada correctamente");
  } catch (err) {
    return respuestaSesion(res, err);
  }
};

// ─── Reentrenamiento GMR ─────────────────────────────────────────────────────

const ML_PASSTHROUGH = new Set([400, 404, 409]);

const respuestaMl = (res, result, mensaje) => {
  if (!result?.success) {
    const status = ML_PASSTHROUGH.has(result?.statusCode) ? result.statusCode : 422;
    return responseError(200, result?.message || "Error del servicio ML", status, res);
  }
  return SuccessResponse(res, result.data, mensaje);
};

const handleReentreno = (fn, accion, mensaje) => async (req, res) => {
  try {
    const { session } = req.user;
    const result = await fn(session, req);
    if (result && "success" in result && ("data" in result || "message" in result)) {
      return respuestaMl(res, result, mensaje);
    }
    return SuccessResponse(res, result, mensaje);
  } catch (err) {
    Logger.error(`[${accion}] ${err.message}`);
    return InternalError(res);
  }
};

export const reentrenoStatus = handleReentreno(
  (s) => service.reentrenoStatus(s), "reentrenoStatus", "Estado de modelos obtenido correctamente");
export const reentrenoCheck = handleReentreno(
  (s) => service.reentrenoCheck(s), "reentrenoCheck", "Evaluación de reentrenamiento completada");
export const reentrenoRun = async (req, res) => {
  try {
    const { session } = req.user;
    const usuario = await service.nombreUsuarioReentreno(session, req.user?.userId);
    const result = await service.reentrenoRun(session, { modelos: req.body?.modelos, trigger: "manual", usuario });
    return respuestaMl(res, result, "Reentrenamiento iniciado");
  } catch (err) {
    Logger.error(`[reentrenoRun] ${err.message}`);
    return InternalError(res);
  }
};
export const reentrenoJob = handleReentreno(
  (s, req) => service.consultarJobReentreno(s, req.params.jobId), "reentrenoJob", "Estado del job obtenido correctamente");
export const reentrenoRollback = handleReentreno(
  (s, req) => service.reentrenoRollback(s, req.body), "reentrenoRollback", "Rollback realizado correctamente");
export const reentrenoGetConfig = handleReentreno(
  (s) => service.getReentrenoConfig(s), "reentrenoGetConfig", "Configuración obtenida correctamente");
export const reentrenoPutConfig = handleReentreno(
  (s, req) => service.updateReentrenoConfig(s, req.body), "reentrenoPutConfig", "Configuración actualizada correctamente");
export const reentrenoHistorial = handleReentreno(
  (s, req) => service.listHistorialReentreno(s, Number(req.query.limit) || 20), "reentrenoHistorial", "Historial obtenido correctamente");
