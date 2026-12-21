import TurnosService from "../../../../../../../services/turnos.service.js";
import TurnosRegistrosService from "../../../../../../../services/turnos.registros.service.js";
import TurnosPlantillasService from "../../../../../../../services/turnos.plantillas.service.js";
import TurnosEntregasService from "../../../../../../../services/turnos.entregas.service.js";
import TurnosConsultasService from "../../../../../../../services/turnos.consultas.service.js";
import TurnosGraficosService from "../../../../../../../services/turnos.graficos.service.js";
import TurnosAuditoriaService from "../../../../../../../services/turnos.auditoria.service.js";
import TurnosInformeService from "../../../../../../../services/turnos.informe.service.js";
import TurnosPerfilService from "../../../../../../../services/turnos.perfil.service.js";
import TurnosCatalogoService from "../../../../../../../services/turnos.catalogo.service.js";
import TurnosAdminService from "../../../../../../../services/turnos.admin.service.js";
import TurnosPermisosService from "../../../../../../../services/turnos.permisos.service.js";
import TurnosColaboracionService from "../../../../../../../services/turnos.colaboracion.service.js";
import TurnosNotificaciones from "../../../../../../../services/turnos.notificaciones.service.js";
import TurnosTiempoReal from "../../../../../../../services/turnos.tiempoReal.service.js";
import Logger from "../../../../../../../helpers/logger.js";
import { SuccessResponse, InternalError, responseError } from "../../../../../../../helpers/api.response.js";
import { bandera } from "../../../../../../../utils/turnosAlcanceTurno.js";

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
  // Edición en conflicto: otra persona cambió la tarea mientras se editaba. La pantalla ofrece ver sus cambios o guardar de todas formas.
  if (err.statusCode === 409 && err.conflicto) {
    Logger.info(`[${accion}] conflicto de edición`);
    return res.status(409).json({ success: false, message: err.message, code: 409, conflicto: true, modificado: err.modificado ?? null });
  }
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

// Diligenciamiento rápido y plantillas. Los errores salen igual que los de registros (con detalle por campo).
const plantillas = TurnosPlantillasService.getInstance();
const diligenciar = (nombre, mensaje, fn) => async (req, res) => {
  try {
    return SuccessResponse(res, await fn(req.user.session, usuario(req), req), mensaje);
  } catch (err) {
    return errorRegistro(res, err, `turnos.plantillas.${nombre}`);
  }
};
export const baseRegistro = diligenciar("base", "Valores del registro", (s, u, r) => plantillas.desdeRegistro(s, u, r.params.modulo, r.params.id));
export const ultimoMioRegistro = diligenciar("ultimoMio", "Valores de tu último registro", (s, u, r) => plantillas.desdeUltimoMio(s, u, r.params.modulo));
export const plantillasListar = diligenciar("listar", "Plantillas", (s, u, r) => plantillas.listar(s, u, r.params.modulo));
export const plantillaObtener = diligenciar("obtener", "Plantilla", (s, u, r) => plantillas.obtener(s, u, r.params.modulo, r.params.id));
export const plantillaCrear = diligenciar("crear", "Plantilla guardada", (s, u, r) => plantillas.crear(s, u, r.params.modulo, r.body));
export const plantillaEditar = diligenciar("editar", "Plantilla actualizada", (s, u, r) => plantillas.actualizar(s, u, r.params.modulo, r.params.id, r.body));
export const plantillaEliminar = diligenciar("eliminar", "Plantilla eliminada", (s, u, r) => plantillas.eliminar(s, u, r.params.modulo, r.params.id));

export const obtenerRegistro = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.obtener(req.user.session, usuario(req), req.params.modulo, req.params.id, { visto: true }), "Registro");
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

export const porRevisar = async (req, res) => {
  try {
    return SuccessResponse(res, await registros.porRevisarAlSalir(req.user.session, usuario(req)), "Tareas por revisar");
  } catch (err) {
    return errorRegistro(res, err, "turnos.porRevisar");
  }
};

export const marcarRevisadas = async (req, res) => {
  try {
    const resultado = await registros.marcarRevisadas(req.user.session, usuario(req), req.body);
    // Revisar todo lo que me enviaron es haberlo recibido: las entregas quedan confirmadas.
    const recepciones = await entregas.confirmarRevisadas(req.user.session, usuario(req));
    return SuccessResponse(res, { ...resultado, recepciones_confirmadas: recepciones }, "Tareas marcadas como revisadas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.marcarRevisadas");
  }
};

export const revisarRegistro = async (req, res) => {
  try {
    const registro = await registros.revisar(req.user.session, usuario(req), req.params.modulo, req.params.id);
    await entregas.confirmarRevisadas(req.user.session, usuario(req)); // si era lo último que faltaba de una entrega, queda recibida
    return SuccessResponse(res, registro, "Registro revisado");
  } catch (err) {
    return errorRegistro(res, err, "turnos.registros.revisar");
  }
};

// ── Transferir turno ───────────────────────────────────────────────────────────────────────────────────────────────────
const entregas = TurnosEntregasService.getInstance();
const consultas = TurnosConsultasService.getInstance();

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

export const consultar = async (req, res) => {
  try {
    return SuccessResponse(res, await consultas.consultar(req.user.session, usuario(req), req.query), "Consulta de tareas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.consultas");
  }
};

const graficosTurnos = TurnosGraficosService.getInstance();

export const graficos = async (req, res) => {
  try {
    return SuccessResponse(res, await graficosTurnos.obtener(req.user.session, usuario(req), req.query), "Gráficos de Entrega de turnos");
  } catch (err) {
    return errorRegistro(res, err, "turnos.graficos");
  }
};

const auditoria = TurnosAuditoriaService.getInstance();

export const auditoriaListar = async (req, res) => {
  try {
    return SuccessResponse(res, await auditoria.listar(req.user.session, usuario(req), req.query), "Auditoría COR");
  } catch (err) {
    return errorRegistro(res, err, "turnos.auditoria");
  }
};

export const auditoriaOpciones = async (req, res) => {
  try {
    return SuccessResponse(res, await auditoria.opciones(req.user.session, usuario(req)), "Filtros de la auditoría");
  } catch (err) {
    return errorRegistro(res, err, "turnos.auditoria.opciones");
  }
};

export const auditoriaExcel = async (req, res) => {
  try {
    return enviarExcel(res, await auditoria.excel(req.user.session, usuario(req), req.query));
  } catch (err) {
    return errorRegistro(res, err, "turnos.auditoria.excel");
  }
};

export const entregasListar = async (req, res) => {
  try {
    return SuccessResponse(res, { entregas: await entregas.listar(req.user.session, usuario(req), req.query) }, "Entregas");
  } catch (err) {
    return errorRegistro(res, err, "turnos.entregas");
  }
};

export const entregaDetalle = async (req, res) => {
  try {
    return SuccessResponse(res, await entregas.detalle(req.user.session, usuario(req), req.params.id), "Entrega");
  } catch (err) {
    return errorRegistro(res, err, "turnos.entrega");
  }
};

export const entregasPorConfirmar = async (req, res) => {
  try {
    return SuccessResponse(res, await entregas.porConfirmar(req.user.session, usuario(req)), "Entregas por confirmar");
  } catch (err) {
    return errorRegistro(res, err, "turnos.entregas.porConfirmar");
  }
};

export const entregaConfirmar = async (req, res) => {
  try {
    return SuccessResponse(res, await entregas.confirmar(req.user.session, usuario(req), req.params.id), "Recepción confirmada");
  } catch (err) {
    return errorRegistro(res, err, "turnos.entrega.confirmar");
  }
};

/** Informe diario de una entrega (con las firmas de quienes ya confirmaron), para quien entregó o recibió. */
export const entregaInforme = async (req, res) => {
  try {
    return enviarExcel(res, await entregas.informe(req.user.session, usuario(req), req.params.id));
  } catch (err) {
    return errorRegistro(res, err, "turnos.entrega.informe");
  }
};

// ── Informe diario (Excel y PDF) ───────────────────────────────────────────────────────────────────────────────────────
const informe = TurnosInformeService.getInstance();
const TIPO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const enviarArchivo = (res, tipo, { buffer, nombre }) => {
  res.setHeader("Content-Type", tipo);
  res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.status(200).send(buffer);
};
const enviarExcel = (res, archivo) => enviarArchivo(res, TIPO_XLSX, archivo);
/** El informe diario sale en Excel o en PDF, según lo pedido con ?formato=. */
const enviarInforme = (res, archivo) => enviarArchivo(res, archivo.nombre.endsWith(".pdf") ? "application/pdf" : TIPO_XLSX, archivo);

export const descargarInforme = async (req, res) => {
  try {
    const { zona_id, todas, constancia, desde, formato } = req.query;
    return enviarInforme(res, await informe.generar(req.user.session, usuario(req), { zona_id, todas: bandera(todas), constancia: bandera(constancia), desde, formato }));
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
    return enviarInforme(res, await informe.abrir(req.user.session, usuario(req), req.params.id, req.query.formato));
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

// ── Administración COR ─────────────────────────────────────────────────────────────────────────────────────────────────
const administracion = TurnosAdminService.getInstance();
const catalogo = TurnosCatalogoService.getInstance();

/** Una operación de administración: ejecuta fn(session, usuario, req) y responde con la configuración actualizada. */
const admin = (nombre, mensaje, fn) => async (req, res) => {
  try {
    return SuccessResponse(res, await fn(req.user.session, usuario(req), req), mensaje);
  } catch (err) {
    return errorRegistro(res, err, `turnos.admin.${nombre}`);
  }
};

export const adminConfig = admin("config", "Configuración de Entrega de turnos", (s, u) => administracion.config(s, u));
export const adminUsuarios = admin("usuarios", "Personas con rol de turnos", (s, u) => administracion.usuarios(s, u));
export const adminZonaCrear = admin("zonaCrear", "Zona creada", (s, u, r) => administracion.zonaCrear(s, u, r.body));
export const adminZonaEditar = admin("zonaEditar", "Zona actualizada", (s, u, r) => administracion.zonaEditar(s, u, r.params.id, r.body));
export const adminSeccionCrear = admin("seccionCrear", "Sección creada", (s, u, r) => administracion.seccionCrear(s, u, r.body));
export const adminSeccionEditar = admin("seccionEditar", "Sección actualizada", (s, u, r) => administracion.seccionEditar(s, u, r.params.id, r.body));
export const adminTurnoCrear = admin("turnoCrear", "Turno creado", (s, u, r) => administracion.turnoCrear(s, u, r.body));
export const adminTurnoEditar = admin("turnoEditar", "Turno actualizado", (s, u, r) => administracion.turnoEditar(s, u, r.params.id, r.body));
export const adminTurnoEliminar = admin("turnoEliminar", "Turno eliminado", (s, u, r) => administracion.turnoEliminar(s, u, r.params.id));
export const adminRegionCrear = admin("regionCrear", "Región creada", (s, u, r) => administracion.regionCrear(s, u, r.body));
export const adminRegionEditar = admin("regionEditar", "Región actualizada", (s, u, r) => administracion.regionEditar(s, u, r.params.id, r.body));
export const adminRegionEliminar = admin("regionEliminar", "Región eliminada", (s, u, r) => administracion.regionEliminar(s, u, r.params.id));
export const adminStrCrear = admin("strCrear", "STR creado", (s, u, r) => administracion.strCrear(s, u, r.body));
export const adminStrEditar = admin("strEditar", "STR actualizado", (s, u, r) => administracion.strEditar(s, u, r.params.id, r.body));
export const adminStrDetalleCrear = admin("strDetalleCrear", "Fila del STR creada", (s, u, r) => administracion.strDetalleCrear(s, u, r.body));
export const adminStrDetalleEditar = admin("strDetalleEditar", "Fila del STR actualizada", (s, u, r) => administracion.strDetalleEditar(s, u, r.params.id, r.body));
export const adminPrioridadCrear = admin("prioridadCrear", "Prioridad creada", (s, u, r) => administracion.prioridadCrear(s, u, r.body));
export const adminTipoAlarmaCrear = admin("tipoAlarmaCrear", "Tipo de alarma creado", (s, u, r) => administracion.tipoAlarmaCrear(s, u, r.body));
export const adminParametroEditar = admin("parametroEditar", "Parámetro actualizado", (s, u, r) => administracion.parametroEditar(s, u, r.params.id, r.body));
export const adminAsignacionesLote = admin("asignacionesLote", "Asignaciones actualizadas", (s, u, r) => administracion.asignacionesLote(s, u, r.body));
export const adminAsignaciones = admin("asignaciones", "Asignaciones actualizadas", (s, u, r) => administracion.asignacionesEditar(s, u, r.params.cod, r.body));
export const adminPerfilRol = admin("perfilRol", "Rol del perfil actualizado", (s, u, r) => administracion.perfilRol(s, u, r.params.codperfil, r.body));
// Roles: se crean, renombran y eliminan desde Configuración → «Roles» (los 4 de fábrica no se eliminan).
export const adminRolCrear = admin("rolCrear", "Rol creado", (s, u, r) => administracion.rolCrear(s, u, r.body));
export const adminRolEditar = admin("rolEditar", "Rol actualizado", (s, u, r) => administracion.rolEditar(s, u, r.params.id, r.body));
export const adminRolEliminar = admin("rolEliminar", "Rol eliminado", (s, u, r) => administracion.rolEliminar(s, u, r.params.id));
// Permisos por rol (Configuración → «Permisos por rol»): lo que puede hacer cada rol, editable.
const permisosPorRol = TurnosPermisosService.getInstance();
export const adminPermisosListar = admin("permisosListar", "Permisos por rol", (s, u) => permisosPorRol.listar(s, u));
export const adminPermisosGuardar = admin("permisosGuardar", "Permisos por rol actualizados", (s, u, r) => permisosPorRol.guardar(s, u, r.body));
export const adminPermisosRestablecer = admin("permisosRestablecer", "Permisos por rol restablecidos", (s, u) => permisosPorRol.restablecer(s, u));

export const adminPrimeraConfiguracion = admin("primeraConfiguracion", "Configuración inicial aplicada", (s, u, r) => administracion.primeraConfiguracion(s, u, r.body));

// ── Colaboración por tarea: equipos, permisos por tarea, historial y tareas compartidas ──────────────────────────────────
const colaboracion = TurnosColaboracionService.getInstance();

const colabora = (nombre, mensaje, fn) => async (req, res) => {
  try {
    return SuccessResponse(res, await fn(req.user.session, usuario(req), req), mensaje);
  } catch (err) {
    return errorRegistro(res, err, `turnos.colaboracion.${nombre}`);
  }
};

export const equiposListar = colabora("equipos", "Equipos", (s, u) => colaboracion.equipos(s, u));
export const equipoCrear = colabora("equipoCrear", "Equipo creado", (s, u, r) => colaboracion.equipoCrear(s, u, r.body));
export const equipoEditar = colabora("equipoEditar", "Equipo actualizado", (s, u, r) => colaboracion.equipoEditar(s, u, r.params.id, r.body));
export const equipoEliminar = colabora("equipoEliminar", "Equipo eliminado", (s, u, r) => colaboracion.equipoEliminar(s, u, r.params.id));
/** Antes de crear una tarea: si la persona puede darle permisos a otros y a quiénes (para elegirlos en el formulario). */
export const colaboracionNueva = colabora("preparar", "Colaboración de la tarea nueva", (s, u, r) => colaboracion.preparar(s, u, r.params.modulo, r.query));
export const accesoTarea = colabora("acceso", "Acceso a la tarea", (s, u, r) => colaboracion.acceso(s, u, r.params.modulo, r.params.id));
export const accesoTareaGuardar = colabora("accesoGuardar", "Acceso a la tarea actualizado", (s, u, r) => colaboracion.accesoGuardar(s, u, r.params.modulo, r.params.id, r.body));
export const historialTarea = colabora("historial", "Historial de la tarea", (s, u, r) => colaboracion.historial(s, u, r.params.modulo, r.params.id));
export const compartidasConmigo = colabora("compartidas", "Tareas compartidas conmigo", (s, u) => colaboracion.compartidas(s, u));

// ── Tiempo real: flujo de eventos, avisos y presencia ───────────────────────────────────────────────────────────────────
const tiempoReal = TurnosTiempoReal.getInstance();
const notificaciones = TurnosNotificaciones.getInstance();

/** Flujo de eventos (Server-Sent Events): la respuesta queda abierta y el servidor empuja avisos y cambios mientras la pantalla esté abierta. */
export const eventosEnVivo = async (req, res) => {
  try {
    const u = await service.usuarioModulo(req.user.session, usuario(req));
    await tiempoReal.conectar(req.user.session, { cod: u.usuario_cod, rol_id: u.rol_id, acceso_total: u.permisos.has("tareas.acceso_total") }, req, res);
  } catch (err) {
    return handleError(res, err, "turnos.eventos");
  }
};

/** Quién está en línea (tiene el módulo abierto) y a quién se vio por última vez. Lo ven quienes ya usan el módulo. */
export const enLinea = async (req, res) => {
  try {
    await service.usuarioModulo(req.user.session, usuario(req)); // solo quien ya tiene acceso al módulo
    return SuccessResponse(res, await tiempoReal.enLinea(req.user.session), "En línea");
  } catch (err) {
    return errorRegistro(res, err, "turnos.enLinea");
  }
};
export const avisosListar = colabora("avisos", "Notificaciones", (s, u) => notificaciones.listar(s, u));
export const avisosLeidos = colabora("avisosLeidos", "Notificaciones marcadas como leídas", (s, u, r) => notificaciones.marcarLeidos(s, u, r.body?.ids));
export const presenciaFijar = colabora("presencia", "Presencia", (s, u, r) => colaboracion.presencia(s, u, r.params.modulo, r.params.id, r.body));
export const presenciaSalir = colabora("presenciaSalir", "Presencia", (s, u, r) => colaboracion.presenciaSalir(s, u, r.params.modulo, r.params.id));

// ── Catálogo de activos (subestaciones, circuitos, líneas y transformadores) ───────────────────────────────────────────────
/** Opciones para los formularios de registros. */
export const catalogoSubestaciones = async (req, res) => {
  try {
    return SuccessResponse(res, { valores: await catalogo.subestaciones(req.user.session, usuario(req), req.query) }, "Subestaciones del catálogo");
  } catch (err) {
    return errorRegistro(res, err, "turnos.catalogo.subestaciones");
  }
};
export const catalogoElementos = async (req, res) => {
  try {
    return SuccessResponse(res, { valores: await catalogo.elementos(req.user.session, usuario(req), req.query) }, "Activos del catálogo");
  } catch (err) {
    return errorRegistro(res, err, "turnos.catalogo.elementos");
  }
};
export const adminCatalogo = admin("catalogo", "Catálogo de activos", (s, u, r) => catalogo.admin(s, u, r.query));
export const adminCatalogoActivos = admin("catalogoActivos", "Activos de la subestación", (s, u, r) => catalogo.activos(s, u, r.params.id));
export const adminCatalogoImportar = admin("catalogoImportar", "Catálogo importado", (s, u, r) => catalogo.importar(s, u, r.file?.buffer, { empresa: r.body?.empresa }));
export const adminCatalogoEstado = admin("catalogoEstado", "Subestación actualizada", (s, u, r) => catalogo.subestacionEstado(s, u, r.params.id, r.body?.estado));
export const adminCatalogoPlantilla = async (req, res) => {
  try {
    return enviarExcel(res, await catalogo.plantilla(req.user.session, usuario(req)));
  } catch (err) {
    return errorRegistro(res, err, "turnos.catalogo.plantilla");
  }
};
