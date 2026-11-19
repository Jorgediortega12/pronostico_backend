// Rutas del módulo Entrega de turnos (montadas en /api/.../dashboard/turnos). Ya pasan por authMiddleware y sessionDecrypt.
import { Router } from "express";
import * as controllers from "./access/index.js";

const router = Router();

export default function () {
  // Contexto para abrir el módulo: usuario, rol, permisos, alcance por zona/sección, turnos y turno vigente.
  router.get("/contexto", controllers.contexto);
  return router;
}
