// Archivos de Entrega de turnos (informes diarios generados y firmas). Viven bajo reportes/entrega_turnos/<empresa>/,
// una carpeta por empresa; en la base solo se guarda la ruta relativa a esa raíz y nunca se sale de ella.
import path from "node:path";
import fs from "node:fs/promises";

export const RAIZ = path.resolve(process.cwd(), "reportes", "entrega_turnos");

/** Carpeta de la empresa: sale de la base de datos de su sesión (limpia, sin caracteres de ruta). */
export const claveEmpresa = (session) => String(session?.basededatos ?? "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "default";

/** Nombre y ruta relativa de un informe diario según la fecha local de Colombia "YYYY-MM-DDTHH:mm:ss". */
export const rutaInforme = ({ session, usuarioCod, fechaLocal }) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(fechaLocal);
  if (!m) throw new Error("Fecha no válida para el informe.");
  const nombre = `InformeDiario_${m[3]}_${m[2]}_${m[1]}_${m[4]}${m[5]}.xlsx`;
  return { nombre, relativa: path.posix.join(claveEmpresa(session), "informes", String(Number(usuarioCod)), m[1], m[2], nombre) };
};

/** El PDF de un informe se guarda junto a su Excel, con el mismo nombre: en la base solo está la ruta del .xlsx. */
export const rutaPdf = (rutaXlsx) => String(rutaXlsx).replace(/\.xlsx$/i, ".pdf");

/** Ruta absoluta de una ruta relativa guardada, siempre dentro de RAIZ (si no, lanza). */
export const resolverSeguro = (relativa) => {
  const absoluta = path.resolve(RAIZ, String(relativa ?? ""));
  if (!absoluta.startsWith(RAIZ + path.sep)) throw new Error("Ruta de archivo no permitida.");
  return absoluta;
};

export const guardarArchivo = async (relativa, buffer) => {
  const destino = resolverSeguro(relativa);
  await fs.mkdir(path.dirname(destino), { recursive: true });
  await fs.writeFile(destino, buffer);
};

export const borrarArchivo = async (relativa) => {
  await fs.rm(resolverSeguro(relativa), { force: true });
};

export const existeArchivo = async (relativa) => {
  try {
    return (await fs.stat(resolverSeguro(relativa))).isFile();
  } catch {
    return false;
  }
};

/** Contenido del archivo o null si no existe o no se puede leer. */
export const leerArchivo = async (relativa) => {
  try {
    return await fs.readFile(resolverSeguro(relativa));
  } catch {
    return null;
  }
};
