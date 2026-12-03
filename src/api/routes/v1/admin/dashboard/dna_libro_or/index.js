import { Router } from "express";
import { uploadLibroOr } from "../../../../../../middleware/uploadLibroOr.js";
import * as controllers from "./access/index.js";

const router = Router();

export default function () {
  // Lee el libro del operador (campo «archivo») y lo devuelve como interrupciones (tipo MTTO) y demanda por circuito; no guarda nada
  router.post("/leer", (req, res, next) => uploadLibroOr.single("archivo")(req, res, (err) => (err ? controllers.errorCarga(err, res) : next())), controllers.leer);
  return router;
}
