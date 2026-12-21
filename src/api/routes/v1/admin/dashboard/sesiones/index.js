import { Router } from "express";
import validator, {
  ValidationSource,
} from "../../../../../middleware/validator.js";
import schema from "./access/schema.js";
import * as controllers from "./access/index.js";

const router = Router();

export default function () {
  router.get(
    "/cargarDatosSesiones/:codsuperior",
    validator(schema.cargarDatosSesiones),
    controllers.cargarDatosSesiones,
  );

  router.get(
    "/cargarDatosSesionesFactores/:nombre",
    validator(schema.cargarDatosSesionesFactores),
    controllers.cargarDatosSesionesFactores,
  );

  router.get(
    "/cargarArchivoVrSesiones/:codcarpeta",
    validator(schema.cargarArchivoVrSesiones),
    controllers.cargarArchivosVrSesiones,
  );

  router.get("/ultimasSesiones", controllers.ultimasSesiones);

  router.get(
    "/buscarVersionSesionCod/:codigo",
    validator(schema.buscarVersionSesionCod),
    controllers.buscarVersionSesionCod,
  );

  router.get(
    "/cargarPeriodosSesion/:codsesion/:tipo",
    validator(schema.cargarPeriodosSesion),
    controllers.cargarPeriodosSesion,
  );

  router.get(
    "/rangoDemanda/:ucp",
    validator(schema.rangoDemanda, ValidationSource.PARAM),
    controllers.rangoDemanda,
  );

  router.get(
    "/cargarPeriodosxUCPxFecha/:ucp/:fechainicio/:fechafin",
    validator(schema.cargarPeriodosxUCPxFecha),
    controllers.cargarPeriodosxUCPxFecha,
  );
  // Curvas típicas por tipo de día del histórico del mercado (solo lectura).
  router.get(
    "/curvasTipicasDemanda/:ucp/:fechainicio/:fechafin",
    controllers.curvasTipicasDemanda,
  );
  router.get(
    "/cargarSesion/:codigo",
    validator(schema.buscarVersionSesionCod),
    controllers.cargarSesion,
  );
  router.get(
    "/verificarUltimaActualizacionPorUcp",
    controllers.verificarUltimaActualizacionPorUcp,
  );

  router.get("/cargarVrPreviews", controllers.cargarVrPreviews);
  router.get(
    "/cargarPreview/:codigo",
    validator(schema.buscarVersionSesionCod),
    controllers.cargarPreview,
  );
  router.post(
    "/actualizarEstadoDemanda",
    validator(schema.actualizarEstadoDemanda),
    controllers.actualizarEstadoDemanda,
  );
  return router;
}
