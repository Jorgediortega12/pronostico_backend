// controllers/epm.controller.js
import * as service from "../../../../../../../services/epm.service.js";
import * as configService from "../../../../../../../services/epm_config.service.js";
import * as gceConfigService from "../../../../../../../services/epm_gce_config.service.js";
import { actualizarDesdeApi } from "../../../../../../../services/epm_gce.service.js";
import Logger from "../../../../../../../helpers/logger.js";
import colors from "colors";

export const consultarEPM = async (req, res) => {
  try {
    const { consulta } = req.params;
    const { desde, hasta } = req.query;
    const { session } = req.user;

    const result = await service.consultarEPM({
      consulta,
      desde,
      hasta,
      session,
    });

    if (!result.success) {
      return res.status(502).json({ success: false, message: result.message });
    }

    return res.status(200).json({
      success: true,
      insertadas: result.insertadas,
      medidas: result.medidas,
      datosEPM: result.datosEPM,
    });
  } catch (err) {
    Logger.error(colors.red("Error controller consultarEPM"), err);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const obtenerConfigEpm = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await configService.obtenerConfigParaFormulario(session);
    if (!result.success) {
      return res.status(500).json({ success: false, message: result.message });
    }
    return res.status(200).json({ success: true, data: result.data });
  } catch (err) {
    Logger.error(colors.red("Error controller obtenerConfigEpm"), err);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const guardarConfigEpm = async (req, res) => {
  try {
    const { session } = req.user;
    const result = await configService.guardarConfig(req.body, session);
    if (!result.success) {
      return res.status(500).json({ success: false, message: result.message });
    }
    return res.status(200).json({ success: true, data: result.data });
  } catch (err) {
    Logger.error(colors.red("Error controller guardarConfigEpm"), err);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

// ── API de consumos por frontera (GCE) ───────────────────────────────────────
export const obtenerConfigGce = async (req, res) => {
  try {
    const result = await gceConfigService.obtenerConfigParaFormulario(req.user.session);
    if (!result.success) return res.status(500).json({ success: false, message: result.message });
    return res.status(200).json({ success: true, data: result.data });
  } catch (err) {
    Logger.error(colors.red("Error controller obtenerConfigGce"), err);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const guardarConfigGce = async (req, res) => {
  try {
    const result = await gceConfigService.guardarConfig(req.body, req.user.session);
    if (!result.success) return res.status(500).json({ success: false, message: result.message });
    return res.status(200).json({ success: true, data: result.data });
  } catch (err) {
    Logger.error(colors.red("Error controller guardarConfigGce"), err);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** Actualización manual: sin fechas usa el rango automático (desde hoy - días configurados hasta ayer). */
export const actualizarGce = async (req, res) => {
  try {
    const { fecha_inicio, fecha_fin, recalcular, ajuste_error, ajuste_dias } = req.body;
    const result = await actualizarDesdeApi(req.user.session, { fechaInicio: fecha_inicio, fechaFin: fecha_fin, recalcular, ajusteError: ajuste_error, ajusteDias: ajuste_dias });
    if (!result.success) return res.status(502).json({ success: false, message: result.message, data: result });
    return res.status(200).json({ success: true, message: result.message, data: result });
  } catch (err) {
    Logger.error(colors.red("Error controller actualizarGce"), err);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
