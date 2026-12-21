import SesionService from "../../../../../../../services/sesion.service.js";
import Logger from "../../../../../../../helpers/logger.js";
import {
  SuccessResponse,
  InternalError,
  responseError,
} from "../../../../../../../helpers/api.response.js";

import { esFechaIso, fechasDelRango } from "../../../../../../../utils/curvasTipicasDemanda.js";

const service = SesionService.getInstance();

export const cargarDatosSesiones = async (req, res) => {
  try {
    const { codsuperior } = req.params;
    const { session } = req.user;

    if (!codsuperior) {
      return responseError(
        200,
        "Parametro codsuperior no proporcionado",
        400,
        res,
      );
    }

    const result = await service.cargarDatosSesiones(codsuperior, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.messasge);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};
export const cargarDatosSesionesFactores = async (req, res) => {
  try {
    const { nombre } = req.params;
    const { session } = req.user;

    if (!nombre) {
      return responseError(200, "Parametro nombre no proporcionado", 400, res);
    }

    const result = await service.cargarDatosSesionesFactores(nombre, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.messasge);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const cargarArchivosVrSesiones = async (req, res) => {
  try {
    const { codcarpeta } = req.params;
    const { session } = req.user;

    if (!codcarpeta) {
      return responseError(
        200,
        "Parametro codcarpeta no proporcionado",
        400,
        res,
      );
    }

    const result = await service.cargarArchivosVrSesiones(codcarpeta, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (error) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const ultimasSesiones = async (req, res) => {
  try {
    const result = await service.ultimasSesiones(req.user.session);
    if (!result.success) {
      return responseError(200, result.message, 500, res);
    }
    return SuccessResponse(res, result.data, result.message);
  } catch (error) {
    Logger.error(error);
    return InternalError(res);
  }
};

export const buscarVersionSesionCod = async (req, res) => {
  try {
    const { codigo } = req.params;
    const { session } = req.user;
    if (!codigo) {
      return responseError(200, "Parametro codigo no proporcionado", 400, res);
    }

    const result = await service.buscarVersionSesionCod(codigo, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(err);
  }
};

export const cargarPeriodosSesion = async (req, res) => {
  try {
    const { codsesion, tipo } = req.params;
    const { session } = req.user;

    if (!codsesion || !tipo) {
      return responseError(
        200,
        "Parametro codsesion y tipo no proporcionado",
        400,
        res,
      );
    }

    const result = await service.cargarPeriodosSesion(codsesion, tipo, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(err);
  }
};

export const cargarPeriodosxUCPxFecha = async (req, res) => {
  try {
    const { ucp, fechainicio, fechafin } = req.params;
    const { session } = req.user;

    if (!ucp || !fechainicio || !fechafin) {
      return responseError(
        200,
        "Parametros ucp o fechas no proporcionadas",
        400,
        res,
      );
    }

    const result = await service.cargarPeriodosxUCPxFecha(
      ucp,
      fechainicio,
      fechafin,
      session,
    );

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(err);
  }
};

// Máximo de días del rango (5 años) para no pedirle a la base una consulta desmedida.
const MAX_DIAS_CURVAS_TIPICAS = 1830;

export const curvasTipicasDemanda = async (req, res) => {
  try {
    const { ucp, fechainicio, fechafin } = req.params;
    const { session } = req.user;
    const maxDiasPorTipo =
      req.query.maxDiasPorTipo === undefined || req.query.maxDiasPorTipo === ""
        ? null
        : Number(req.query.maxDiasPorTipo);

    if (!ucp) return responseError(200, "Mercado no proporcionado", 400, res);
    if (!esFechaIso(fechainicio) || !esFechaIso(fechafin)) {
      return responseError(200, "Las fechas deben tener el formato AAAA-MM-DD", 400, res);
    }
    if (fechainicio > fechafin) {
      return responseError(200, "La fecha inicial no puede ser posterior a la final", 400, res);
    }
    if (fechasDelRango(fechainicio, fechafin).length > MAX_DIAS_CURVAS_TIPICAS) {
      return responseError(200, `El rango no puede superar ${MAX_DIAS_CURVAS_TIPICAS} días`, 400, res);
    }
    if (maxDiasPorTipo !== null && (!Number.isInteger(maxDiasPorTipo) || maxDiasPorTipo < 1 || maxDiasPorTipo > 366)) {
      return responseError(200, "El máximo de días por tipo debe ser un entero entre 1 y 366", 400, res);
    }

    const result = await service.curvasTipicasDemanda(ucp, fechainicio, fechafin, maxDiasPorTipo, session);
    if (!result.success) return responseError(200, result.message, 500, res);
    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const cargarSesion = async (req, res) => {
  try {
    const { codigo } = req.params;
    const { session } = req.user;

    if (!codigo) {
      return responseError(200, "Parametro codigo", 400, res);
    }

    const result = await service.cargarSesion(codigo, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(err);
  }
};

export const verificarUltimaActualizacionPorUcp = async (req, res) => {
  const { session } = req.user;
  try {
    const result = await service.verificarUltimaActualizacionPorUcp(session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.messasge);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};

export const cargarVrPreviews = async (req, res) => {
  try {
    const { session } = req.user;

    const result = await service.cargarVrPreviews(session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (error) {
    Logger.error(err);
    return InternalError(res);
  }
};
export const cargarPreview = async (req, res) => {
  try {
    const { codigo } = req.params;
    const { session } = req.user;

    if (!codigo) {
      return responseError(200, "Parametro codigo", 400, res);
    }

    const result = await service.cargarPreview(codigo, session);

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(err);
  }
};

export const actualizarEstadoDemanda = async (req, res) => {
  try {
    const { codigo, estado, observacion } = req.body;
    const { session } = req.user;

    if (!codigo || !estado) {
      return responseError(200, "Falta de Parametros", 400, res);
    }

    const result = await service.actualizarEstadoDemanda(
      codigo,
      estado,
      observacion,
      session,
    );

    if (!result.success) {
      return responseError(200, result.message, 404, res);
    }

    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(err);
  }
};

export const rangoDemanda = async (req, res) => {
  try {
    const result = await service.rangoDemandaUcp(req.params.ucp, req.user.session);
    if (!result.success) return responseError(200, result.message, 400, res);
    return SuccessResponse(res, result.data, "Rango de demanda del mercado.");
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};
