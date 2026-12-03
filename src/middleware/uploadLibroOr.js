import multer from "multer";
import path from "path";

// El libro del operador (.xlsm) pesa ~20 MB comprimido; se lee en memoria y no se guarda en disco.
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext === ".xlsx" || ext === ".xlsm") cb(null, true);
  else cb(new Error("Extensión no válida. Solo se permiten libros de Excel .xlsx o .xlsm"), false);
};

export const uploadLibroOr = multer({ storage: multer.memoryStorage(), fileFilter, limits: { fileSize: 200 * 1024 * 1024, files: 1 } });
