// Rutas del módulo Entrega de turnos (montadas en /api/.../dashboard/turnos). Ya pasan por authMiddleware y sessionDecrypt.
import { Router } from "express";
import validator from "../../../../../middleware/validator.js";
import schema from "./access/schema.js";
import * as controllers from "./access/index.js";
import { uploadFirma } from "../../../../../../middleware/uploadFirma.js";
import { uploadCatalogoExcel, MAX_CATALOGO_BYTES } from "../../../../../../middleware/uploadCatalogoExcel.js";
import { responseError } from "../../../../../../helpers/api.response.js";

const router = Router();

export default function () {
  // Contexto para abrir el módulo: usuario, rol, permisos, alcance por zona/sección, turnos y turno vigente.
  router.get("/contexto", controllers.contexto);
  // Inicio de turno: la persona confirma zona, sección y turno (una vez por turno).
  router.post("/iniciar", validator(schema.iniciarTurno), controllers.iniciarTurno);

  // Registros operativos. El módulo (eventos, ...) está definido en src/utils/turnosModulos.js; un módulo desconocido responde 404.
  router.get("/modulos", controllers.modulos);
  router.get("/registros/:modulo", controllers.listarRegistros);
  router.get("/registros/:modulo/sugerencias", controllers.sugerenciasRegistro); // antes de /:id
  router.get("/registros/:modulo/colaboracion", controllers.colaboracionNueva); // a quién se le puede dar permiso al crear la tarea (antes de /:id)
  // Diligenciamiento rápido: valores para un registro nuevo a partir de otro («Usar como base» y «Copiar del último registro mío»).
  router.get("/registros/:modulo/ultimo-mio", controllers.ultimoMioRegistro); // antes de /:id
  router.get("/registros/:modulo/:id/base", controllers.baseRegistro);
  router.get("/registros/:modulo/:id", controllers.obtenerRegistro);
  router.post("/registros/:modulo", controllers.crearRegistro);
  router.put("/registros/:modulo/:id", controllers.actualizarRegistro);
  router.post("/registros/:modulo/:id/finalizar", controllers.finalizarRegistro);
  router.post("/registros/:modulo/:id/habilitar", controllers.habilitarRegistro);
  router.delete("/registros/:modulo/:id", controllers.anularRegistro);
  router.post("/registros/:modulo/:id/revisar", controllers.revisarRegistro);
  // Colaboración por tarea: historial de cambios y quién la ve y opera (permisos por persona o equipo).
  router.get("/registros/:modulo/:id/historial", controllers.historialTarea);
  router.get("/registros/:modulo/:id/acceso", controllers.accesoTarea);
  router.put("/registros/:modulo/:id/acceso", controllers.accesoTareaGuardar);
  // Quién está viendo o editando la tarea (la pantalla lo repite cada ~20 s y avisa al salir).
  router.post("/registros/:modulo/:id/presencia", controllers.presenciaFijar);
  router.delete("/registros/:modulo/:id/presencia", controllers.presenciaSalir);

  // Plantillas de diligenciamiento de cada módulo: personales o visibles para todos.
  router.get("/plantillas/:modulo", controllers.plantillasListar);
  router.post("/plantillas/:modulo", controllers.plantillaCrear);
  router.get("/plantillas/:modulo/:id", controllers.plantillaObtener);
  router.put("/plantillas/:modulo/:id", controllers.plantillaEditar);
  router.delete("/plantillas/:modulo/:id", controllers.plantillaEliminar);

  // Tiempo real: flujo de eventos abierto (SSE) y avisos guardados (los que llegaron con la pantalla cerrada también se ven).
  router.get("/eventos", controllers.eventosEnVivo);
  router.get("/en-linea", controllers.enLinea); // quién está en línea y a quién se vio por última vez
  router.get("/avisos", controllers.avisosListar);
  router.post("/avisos/leidos", controllers.avisosLeidos);

  // Tareas que otras personas me compartieron, y los equipos que arma un jefe de turno con sus subordinados.
  router.get("/compartidas", controllers.compartidasConmigo);
  router.get("/equipos", controllers.equiposListar);
  router.post("/equipos", controllers.equipoCrear);
  router.put("/equipos/:id", controllers.equipoEditar);
  router.delete("/equipos/:id", controllers.equipoEliminar);

  // Informe de tareas (Mi turno): mis pendientes por módulo, los pendientes de la zona (números del menú) y la revisión de tareas recibidas.
  router.get("/mi-turno", controllers.miTurno);
  router.get("/pendientes", controllers.pendientes);
  router.post("/revisadas", controllers.marcarRevisadas); // { zona_id } o { todas: true }
  router.get("/por-revisar", controllers.porRevisar); // recibidas sin revisar (de cualquier zona): bloquean el cierre de sesión

  // Transferir turno: quién puede recibir en la zona y confirmación de la entrega (puede repartirse entre varias personas).
  router.get("/transferir/destinatarios", controllers.destinatarios);
  router.post("/transferir", controllers.transferir);

  // Consultas: búsqueda de tareas en todos los módulos (texto, estado, fechas, quién la creó, zona, turno…).
  router.get("/consultas", controllers.consultar);

  // Gráficos: conteos agregados de registros (por módulo, zona, estado y día) y de entregas de turno por día.
  router.get("/graficos", controllers.graficos);

  // Auditoría COR (solo lectura): quién hizo qué en el módulo, con filtros, y su exportación a Excel.
  router.get("/auditoria", controllers.auditoriaListar);
  router.get("/auditoria/opciones", controllers.auditoriaOpciones);
  router.get("/auditoria/excel", controllers.auditoriaExcel);

  // Entregas enviadas y recibidas (solo las propias).
  router.get("/entregas", controllers.entregasListar);
  router.get("/entregas/por-confirmar", controllers.entregasPorConfirmar); // antes de /entregas/:id
  router.get("/entregas/:id", controllers.entregaDetalle);
  router.post("/entregas/:id/confirmar", controllers.entregaConfirmar); // quien recibió el turno confirma la recepción
  router.get("/entregas/:id/informe", controllers.entregaInforme); // informe diario de la entrega, con las firmas ya puestas

  // Informe diario (Excel y PDF, ?formato=): descarga cuando se quiera, marcas de qué tareas entran y los informes guardados al transferir el turno.
  router.get("/informe-diario", controllers.descargarInforme);
  router.post("/informe-diario/marcas", controllers.marcarInforme);
  router.get("/informes", controllers.historicoInformes);
  router.get("/informes/:id/descargar", controllers.descargarInformeGuardado);

  // Perfil: datos de contacto y firma (la firma sale en el pie del informe diario). La subida valida tipo real y tamaño.
  router.get("/perfil", controllers.obtenerPerfil);
  router.put("/perfil", controllers.guardarPerfil);
  router.get("/perfil/firma", controllers.verFirma);
  router.post(
    "/perfil/firma",
    (req, res, next) =>
      uploadFirma.single("firma")(req, res, (err) => {
        if (!err) return next();
        return responseError(200, err.code === "LIMIT_FILE_SIZE" ? "La firma pesa más de 1 MB." : "No se pudo leer el archivo de la firma.", 400, res);
      }),
    controllers.subirFirma,
  );
  router.delete("/perfil/firma", controllers.quitarFirma);

  // Administración COR (solo rol 1): configurar el módulo desde cero. Todas devuelven la configuración completa ya actualizada.
  router.get("/admin/config", controllers.adminConfig);
  router.get("/admin/usuarios", controllers.adminUsuarios);
  router.post("/admin/primera-configuracion", controllers.adminPrimeraConfiguracion);
  router.post("/admin/zonas", controllers.adminZonaCrear);
  router.put("/admin/zonas/:id", controllers.adminZonaEditar);
  router.post("/admin/secciones", controllers.adminSeccionCrear);
  router.put("/admin/secciones/:id", controllers.adminSeccionEditar);
  router.post("/admin/turnos", controllers.adminTurnoCrear);
  router.put("/admin/turnos/:id", controllers.adminTurnoEditar);
  router.delete("/admin/turnos/:id", controllers.adminTurnoEliminar);
  router.post("/admin/regiones", controllers.adminRegionCrear);
  router.put("/admin/regiones/:id", controllers.adminRegionEditar);
  router.delete("/admin/regiones/:id", controllers.adminRegionEliminar);
  router.post("/admin/str", controllers.adminStrCrear);
  router.put("/admin/str/:id", controllers.adminStrEditar);
  router.post("/admin/str-detalle", controllers.adminStrDetalleCrear);
  router.put("/admin/str-detalle/:id", controllers.adminStrDetalleEditar);
  router.post("/admin/prioridades", controllers.adminPrioridadCrear);
  router.post("/admin/tipos-alarma", controllers.adminTipoAlarmaCrear);
  router.put("/admin/parametros/:id", controllers.adminParametroEditar);
  router.put("/admin/usuarios/asignaciones", controllers.adminAsignacionesLote); // antes de /:cod
  router.put("/admin/usuarios/:cod/asignaciones", controllers.adminAsignaciones);
  router.put("/admin/perfiles/:codperfil/rol", controllers.adminPerfilRol);
  router.post("/admin/roles", controllers.adminRolCrear);
  router.put("/admin/roles/:id", controllers.adminRolEditar);
  router.delete("/admin/roles/:id", controllers.adminRolEliminar);
  router.get("/admin/permisos", controllers.adminPermisosListar);
  router.put("/admin/permisos", controllers.adminPermisosGuardar);
  router.post("/admin/permisos/restablecer", controllers.adminPermisosRestablecer);
  // Catálogo de activos: lo que ofrecen los formularios y su administración (importar el Excel, ver y activar/desactivar subestaciones).
  router.get("/catalogo/subestaciones", controllers.catalogoSubestaciones);
  router.get("/catalogo/elementos", controllers.catalogoElementos);
  router.get("/admin/catalogo", controllers.adminCatalogo);
  router.get("/admin/catalogo/plantilla", controllers.adminCatalogoPlantilla); // Excel en blanco con una fila de ejemplo
  router.get("/admin/catalogo/subestaciones/:id/activos", controllers.adminCatalogoActivos);
  router.put("/admin/catalogo/subestaciones/:id/estado", controllers.adminCatalogoEstado);
  router.post(
    "/admin/catalogo/importar",
    (req, res, next) =>
      uploadCatalogoExcel.single("archivo")(req, res, (err) => {
        if (!err) return next();
        const mensaje = err.code === "LIMIT_FILE_SIZE" ? `El archivo pesa más de ${MAX_CATALOGO_BYTES / 1024 / 1024} MB.` : err.code === "TIPO" ? "El catálogo debe ser un archivo Excel .xlsx." : "No se pudo leer el archivo del catálogo.";
        return responseError(200, mensaje, 400, res);
      }),
    controllers.adminCatalogoImportar,
  );
  return router;
}
