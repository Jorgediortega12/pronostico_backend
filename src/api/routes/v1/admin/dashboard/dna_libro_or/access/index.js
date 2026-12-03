import DnaLibroOrService from "../../../../../../../services/dna_libro_or.service.js";
import Logger from "../../../../../../../helpers/logger.js";
import { SuccessResponse, InternalError, responseError } from "../../../../../../../helpers/api.response.js";

const service = DnaLibroOrService.getInstance();

/** Errores de la subida (extensión no válida, archivo demasiado grande) como respuesta normal del módulo. */
export const errorCarga = (err, res) => {
  const mensaje = err?.code === "LIMIT_FILE_SIZE" ? "El archivo supera los 200 MB." : err?.message || "No se pudo recibir el archivo.";
  return responseError(200, mensaje, 400, res);
};

export const leer = async (req, res) => {
  try {
    if (!req.file?.buffer) return responseError(200, "Adjunta el libro de Excel del operador en el campo «archivo».", 400, res);
    const result = await service.leer(req.file.buffer);
    if (!result.success) return responseError(200, result.message, 400, res);
    return SuccessResponse(res, result.data, result.message);
  } catch (err) {
    Logger.error(err);
    return InternalError(res);
  }
};
