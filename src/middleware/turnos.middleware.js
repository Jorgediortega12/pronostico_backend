import TurnosService from "../services/turnos.service.js";
import Logger from "../helpers/logger.js";

const service = TurnosService.getInstance();

/**
 * Exige que la persona esté dada de alta en Entrega de turnos y, si se indica, que su rol tenga el permiso.
 * Uso:  router.post("/x", requierePermisoTurnos("registros.crear"), controlador)
 * Deja en req.turnos { usuarioCod, rolId, rolNombre } para el controlador. Va después de authMiddleware y sessionDecrypt.
 */
export const requierePermisoTurnos = (permiso = null) => async (req, res, next) => {
  try {
    const usuario = await service.exigirPermiso(req.user?.session, req.user?.userId ?? null, permiso);
    req.turnos = { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, rolNombre: usuario.rol_nombre };
    return next();
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    Logger.error(`[turnos.permiso] ${err.message}`);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
