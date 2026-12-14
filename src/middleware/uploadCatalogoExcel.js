import multer from "multer";

export const MAX_CATALOGO_BYTES = 10 * 1024 * 1024; // 10 MB

// El catálogo de activos se lee al momento (no se guarda el archivo), por eso se queda en memoria.
export const uploadCatalogoExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CATALOGO_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => (/\.xlsx$/i.test(file.originalname) ? cb(null, true) : cb(Object.assign(new Error("Solo .xlsx"), { code: "TIPO" }), false)),
});
