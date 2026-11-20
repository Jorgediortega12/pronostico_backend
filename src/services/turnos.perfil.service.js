import fs from "node:fs/promises";
import TurnosService from "./turnos.service.js";
import TurnosPerfilModel from "../models/turnos.perfil.model.js";
import { claveEmpresa, guardarArchivo, leerArchivo, resolverSeguro } from "../utils/turnosArchivos.js";
import { MAX_FIRMA_BYTES } from "../middleware/uploadFirma.js";

const turnos = TurnosService.getInstance();
const perfil = TurnosPerfilModel.getInstance();

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const nombreDe = (u) => [u.pnombre, u.snombre, u.papellido, u.sapellido].filter(Boolean).join(" ").trim() || u.usuario;

// Tipo real de la imagen por su contenido (no por lo que diga el nombre o el tipo que envía el navegador).
export const tipoDeImagen = (buf) => {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { extension: "png", mime: "image/png" };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { extension: "jpg", mime: "image/jpeg" };
  return null;
};

const LIMITES = { extension: 10, direccion: 150, departamento: 100, ciudad: 100 };
const ETIQUETAS = { extension: "La extensión", direccion: "La dirección", departamento: "El departamento", ciudad: "La ciudad" };

/** Perfil de quien usa Entrega de turnos: datos de contacto y firma (la firma sale en el pie del informe diario). */
export default class TurnosPerfilService {
  static instance;
  static getInstance() {
    if (!TurnosPerfilService.instance) TurnosPerfilService.instance = new TurnosPerfilService();
    return TurnosPerfilService.instance;
  }

  obtener = async (session, usuarioCod) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const f = await perfil.obtener(session, Number(usuario.usuario_cod));
    return {
      usuario: { nombre: nombreDe(f), usuario: f.usuario, email: f.email, rol: usuario.rol_nombre },
      datos: { extension: f.extension ?? "", direccion: f.direccion ?? "", departamento: f.departamento ?? "", ciudad: f.ciudad ?? "" },
      tiene_firma: !!f.firma_imagen,
    };
  };

  /** body: { extension, direccion, departamento, ciudad } (todos opcionales; vacío = sin dato). */
  guardarDatos = async (session, usuarioCod, body = {}) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const datos = {};
    for (const [campo, max] of Object.entries(LIMITES)) {
      const v = body[campo] === undefined || body[campo] === null ? "" : String(body[campo]).trim();
      if (v.length > max) throw errorHttp(400, `${ETIQUETAS[campo]} admite máximo ${max} caracteres.`);
      datos[campo] = v === "" ? null : v;
    }
    await perfil.guardarDatos(session, Number(usuario.usuario_cod), datos);
    return this.obtener(session, usuarioCod);
  };

  /** Sube la firma (png o jpeg, hasta 1 MB). Reemplaza la anterior. */
  subirFirma = async (session, usuarioCod, archivo) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const buf = archivo?.buffer;
    if (!buf?.length) throw errorHttp(400, "Elige una imagen para la firma.");
    if (buf.length > MAX_FIRMA_BYTES) throw errorHttp(400, "La firma pesa más de 1 MB.");
    const tipo = tipoDeImagen(buf);
    if (!tipo) throw errorHttp(400, "La firma debe ser una imagen PNG o JPG.");

    const cod = Number(usuario.usuario_cod);
    const relativa = `${claveEmpresa(session)}/firmas/${cod}.${tipo.extension}`;
    const anterior = (await perfil.obtener(session, cod))?.firma_imagen;
    await guardarArchivo(relativa, buf);
    await perfil.guardarFirma(session, cod, relativa);
    if (anterior && anterior !== relativa) await fs.rm(resolverSeguro(anterior), { force: true }).catch(() => {}); // cambió de png a jpg o al revés
    return this.obtener(session, usuarioCod);
  };

  /** La firma propia (para mostrarla en el perfil). */
  leerFirma = async (session, usuarioCod) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const ruta = (await perfil.obtener(session, Number(usuario.usuario_cod)))?.firma_imagen;
    const buffer = ruta ? await leerArchivo(ruta) : null;
    const tipo = tipoDeImagen(buffer);
    if (!buffer || !tipo) throw errorHttp(404, "No tienes una firma guardada.");
    return { buffer, mime: tipo.mime };
  };

  quitarFirma = async (session, usuarioCod) => {
    const usuario = await turnos.usuarioModulo(session, usuarioCod);
    const cod = Number(usuario.usuario_cod);
    const ruta = (await perfil.obtener(session, cod))?.firma_imagen;
    await perfil.guardarFirma(session, cod, null);
    if (ruta) await fs.rm(resolverSeguro(ruta), { force: true }).catch(() => {});
    return this.obtener(session, usuarioCod);
  };
}
