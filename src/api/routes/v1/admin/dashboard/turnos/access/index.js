import TurnosService from "../../../../../../../services/turnos.service.js";
import TurnosRegistrosService from "../../../../../../../services/turnos.registros.service.js";
import TurnosEntregasService from "../../../../../../../services/turnos.entregas.service.js";
import TurnosInformeService from "../../../../../../../services/turnos.informe.service.js";
import TurnosPerfilService from "../../../../../../../services/turnos.perfil.service.js";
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

// ── Registros operativos (marco genérico: un módulo = una definición en src/utils/turnosModulos.js) ─────────────────────
const registros = TurnosRegistrosService.getInstance();

// Los errores de validación llevan el detalle por campo (errores) para que el formulario marque cada uno.
const errorRegistro = (res, err, accion) => {
  if (err.statusCode === 400 && err.errores) {
    Logger.info(`[${accion}] validación: ${err.message}`);
    return res.status(400).json({ success: false, message: err.message, errores: err.errores });
  }
  return handleError(res, err, accion);
};

const usuario = (req) => req.user.userId ?? null;

export const modulos = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.modulos(req.user.session, usuario(req)), "Módulos de registro");
  } catch (err) {
    return handleError(res, err, "turnos.modulos");
  }
};

export const listarRegistros = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.listar(req.user.session, usuario(req), req.params.modulo, req.query), "Registros");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.listar");
  }
};

export const obtenerRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.obtener(req.user.session, usuario(req), req.params.modulo, req.params.id), "Registro");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.obtener");
  }
};

export const crearRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.crear(req.user.session, usuario(req), req.params.modulo, req.body), "Registro creado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.crear");
  }
};

export const actualizarRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.actualizar(req.user.session, usuario(req), req.params.modulo, req.params.id, req.body), "Registro actualizado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.actualizar");
  }
};

export const finalizarRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.finalizar(req.user.session, usuario(req), req.params.modulo, req.params.id, req.body), "Registro finalizado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.finalizar");
  }
};

export const anularRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.anular(req.user.session, usuario(req), req.params.modulo, req.params.id), "Registro anulado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.anular");
  }
};

export const habilitarRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.habilitar(req.user.session, usuario(req), req.params.modulo, req.params.id), "Registro habilitado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.habilitar");
  }
};

export const sugerenciasRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, { valores: await registros.sugerencias(req.user.session, usuario(req), req.params.modulo, req.query.campo) }, "Sugerencias");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.sugerencias");
  }
};

// ── Informe de tareas ("Mi turno") ─────────────────────────────────────────────────────────────────────────────────────
export const miTurno = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.miTurno(req.user.session, usuario(req), req.query), "Informe de tareas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.miTurno");
  }
};

export const pendientes = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.pendientes(req.user.session, usuario(req), req.query), "Pendientes por módulo");
  } catch (err) {
    return errorRegistro(res, err, "turnos.pendientes");
  }
};

export const marcarRevisadas = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.marcarRevisadas(req.user.session, usuario(req), req.body), "Tareas marcadas como revisadas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.marcarRevisadas");
  }
};

export const revisarRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.revisar(req.user.session, usuario(req), req.params.modulo, req.params.id), "Registro revisado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.revisar");
  }
};

// ── Transferir turno ───────────────────────────────────────────────────────────────────────────────────────────────────
const entregas = TurnosEntregasService.getInstance();

export const destinatarios = async (req, res) => {
  try {
    return SuccessResponse(res, { destinatarios: await entregas.destinatarios(req.user.session, usuario(req), req.query) }, "Personas que pueden recibir tareas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.destinatarios");
  }
};

export const transferir = async (req, res) => {
  try {
    return SuccessResponse(res, await entregas.transferir(req.user.session, usuario(req), req.body), "Turno transferido");
  } catch (err) {
    return errorRegistro(res, err, "turnos.transferir");
  }
};

// ── Informe diario (Excel) ─────────────────────────────────────────────────────────────────────────────────────────────
const informe = TurnosInformeService.getInstance();
const TIPO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const enviarExcel = (res, { buffer, nombre }) => {
  res.setHeader("Content-Type", TIPO_XLSX);
  res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.status(200).send(buffer);
};

export const descargarInforme = async (req, res) => {
  try {
    return enviarExcel(res, await informe.generar(req.user.session, usuario(req), { zona_id: req.query.zona_id }));
  } catch (err) {
    return errorRegistro(res, err, "turnos.informe.generar");
  }
};

export const marcarInforme = async (req, res) => {
  try {
    return SuccessResponse(res, await informe.marcar(req.user.session, usuario(req), req.body), "Marcas del informe diario actualizadas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.informe.marcar");
  }
};

export const historicoInformes = async (req, res) => {
  try {
    return SuccessResponse(res, await informe.historico(req.user.session, usuario(req)), "Informes diarios guardados");
  } catch (err) {
    return errorRegistro(res, err, "turnos.informe.historico");
  }
};

export const descargarInformeGuardado = async (req, res) => {
  try {
    return enviarExcel(res, await informe.abrir(req.user.session, usuario(req), req.params.id));
  } catch (err) {
    return errorRegistro(res, err, "turnos.informe.abrir");
  }
};

// ── Perfil (datos de contacto y firma) ─────────────────────────────────────────────────────────────────────────────────
const perfil = TurnosPerfilService.getInstance();

export const obtenerPerfil = async (req, res) => {
  try {
    return SuccessResponse(res, await perfil.obtener(req.user.session, usuario(req)), "Perfil");
  } catch (err) {
    return errorRegistro(res, err, "turnos.perfil.obtener");
  }
};

export const guardarPerfil = async (req, res) => {
  try {
    return SuccessResponse(res, await perfil.guardarDatos(req.user.session, usuario(req), req.body), "Perfil actualizado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.perfil.guardar");
  }
};

export const subirFirma = async (req, res) => {
  try {
    return SuccessResponse(res, await perfil.subirFirma(req.user.session, usuario(req), req.file), "Firma guardada");
  } catch (err) {
    return errorRegistro(res, err, "turnos.perfil.subirFirma");
  }
};

export const verFirma = async (req, res) => {
  try {
    const f = await perfil.leerFirma(req.user.session, usuario(req));
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(f.buffer);
  } catch (err) {
    return errorRegistro(res, err, "turnos.perfil.verFirma");
  }
};

export const quitarFirma = async (req, res) => {
  try {
    return SuccessResponse(res, await perfil.quitarFirma(req.user.session, usuario(req)), "Firma eliminada");
  } catch (err) {
    return errorRegistro(res, err, "turnos.perfil.quitarFirma");
  }
};
