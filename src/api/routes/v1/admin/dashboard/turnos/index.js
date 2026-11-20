// Rutas del módulo Entrega de turnos (montadas en /api/.../dashboard/turnos). Ya pasan por authMiddleware y sessionDecrypt.
import { Router } from "express";
import validator from "../../../../../middleware/validator.js";
import schema from "./access/schema.js";
import * as controllers from "./access/index.js";

const router = Router();

export default function () {
  // Contexto para abrir el módulo: usuario, rol, permisos, alcance por zona/sección, turnos y turno vigente.
  router.get("/contexto", controllers.contexto);
  // Inicio de turno: la persona confirma zona, sección y turno (una vez por turno).
  router.post("/iniciar", validator(schema.iniciarTurno), controllers.iniciarTurno);
  return router;
}
