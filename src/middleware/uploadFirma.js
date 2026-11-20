import multer from "multer";

export const MAX_FIRMA_BYTES = 1024 * 1024; // 1 MB

// La firma se valida (tipo real y tamaño) antes de guardarla, por eso se queda en memoria.
export const uploadFirma = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FIRMA_BYTES, files: 1 } });
