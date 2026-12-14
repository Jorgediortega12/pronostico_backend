import ExcelJS from "exceljs";
import TurnosService from "./turnos.service.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosAdminModel from "../models/turnos.admin.model.js";
import * as q from "../querys/turnos.catalogo.query.js";
import { NOMBRE_PLANTILLA, construirPlantilla } from "../utils/turnosCatalogoPlantilla.js";
import { analizarCatalogo, hojasDeLibro, normalizar } from "../utils/turnosCatalogoExcel.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const datos = TurnosAdminModel.getInstance();

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const MAX_NOMBRE_SUGERENCIA = 500;

/** Una consulta de lectura: si las tablas aún no existen (nadie importó el catálogo) el resultado es vacío. */
const leer = async (fn, vacio) => {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === "42P01") return vacio;
    throw err;
  }
};

const idsDe = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const ids = String(v)
    .split(",")
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? ids : null;
};

/**
 * Catálogo de activos de la empresa (subestaciones, circuitos/líneas y transformadores).
 * Lo administra quien puede cambiar la Configuración; lo consultan los formularios de los registros operativos.
 */
export default class TurnosCatalogoService {
  static instance;
  static getInstance() {
    if (!TurnosCatalogoService.instance) TurnosCatalogoService.instance = new TurnosCatalogoService();
    return TurnosCatalogoService.instance;
  }

  // ── Administración ───────────────────────────────────────────────────────────────────────────────────────────────────
  /** Resumen del catálogo y su listado de subestaciones. query: { buscar?, seccion_id? }. */
  admin = async (session, usuarioCod, query = {}) => {
    await turnos.exigirPermiso(session, usuarioCod, "admin.ver");
    const buscar = String(query.buscar ?? "").trim() || null;
    const seccion = Number(query.seccion_id) > 0 ? Number(query.seccion_id) : null;
    return leer(
      async () => {
        const [resumen, subestaciones] = await Promise.all([datos.una(session, q.resumen), datos.filas(session, q.listarSubestaciones, [buscar, seccion])]);
        return { resumen, subestaciones };
      },
      { resumen: { subestaciones: 0, circuitos: 0, lineas: 0, transformadores: 0 }, subestaciones: [] },
    );
  };

  /** La plantilla en blanco del Excel de importación, con una fila de ejemplo (quien puede ver la Configuración puede bajarla). */
  plantilla = async (session, usuarioCod) => {
    await turnos.exigirPermiso(session, usuarioCod, "admin.ver");
    return { buffer: await construirPlantilla(), nombre: NOMBRE_PLANTILLA };
  };

  /** Circuitos, líneas y transformadores de una subestación (para el detalle en Configuración). */
  activos = async (session, usuarioCod, id) => {
    await turnos.exigirPermiso(session, usuarioCod, "admin.ver");
    return leer(() => datos.filas(session, q.activosDe, [Number(id)]), []);
  };

  /**
   * Importa el Excel del catálogo para una empresa (p. ej. «AFINIA»): crea las zonas y secciones que falten y crea o actualiza las subestaciones
   * y sus activos. No borra nada: lo que ya no esté en el archivo se desactiva a mano desde Configuración. Se puede repetir sin duplicar.
   * @param {Buffer} buffer contenido del .xlsx
   * @param {{ empresa?: string }} opciones
   */
  importar = async (session, usuarioCod, buffer, { empresa } = {}) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "admin.editar");
    if (!buffer?.length) throw errorHttp(400, "Adjunta el archivo Excel del catálogo.");
    const nombreEmpresa = String(empresa ?? "").trim();
    if (!nombreEmpresa) throw errorHttp(400, "Indica la empresa del catálogo que se va a cargar (por ejemplo AFINIA).");

    const libro = new ExcelJS.Workbook();
    try {
      await libro.xlsx.load(buffer);
    } catch {
      throw errorHttp(400, "No se pudo leer el archivo: debe ser un Excel .xlsx.");
    }
    const hojas = hojasDeLibro(libro);
    if (!hojas.subestaciones.length) throw errorHttp(400, "El archivo no tiene la hoja «Subestaciones» con su encabezado (la primera columna debe ser «Empresa»).");
    const catalogo = analizarCatalogo(hojas, { empresa: nombreEmpresa });
    if (!catalogo.subestaciones.length) throw errorHttp(400, `No hay subestaciones de la empresa «${nombreEmpresa}» en el archivo.`);

    const yo = { cod: Number(usuario.usuario_cod), rol_id: usuario.rol_id };
    const r = { zonas_nuevas: 0, secciones_nuevas: 0, subestaciones_nuevas: 0, subestaciones_actualizadas: 0, activos_nuevos: 0, activos_existentes: 0, regiones_ligadas: 0 };

    await base.transaccion(session, async (con) => {
      for (const sql of q.asegurarTablas) await datos.ejecutar(con, sql);

      const zonaId = new Map((await datos.filas(con, q.zonas)).map((z) => [normalizar(z.nombre), z.id]));
      for (const z of catalogo.zonas) {
        if (zonaId.has(normalizar(z.nombre))) continue;
        zonaId.set(normalizar(z.nombre), (await datos.una(con, q.insertarZona, [z.nombre])).id);
        r.zonas_nuevas += 1;
      }
      const seccionId = new Map((await datos.filas(con, q.secciones)).map((s) => [`${s.zona_id}|${normalizar(s.nombre)}`, s.id]));
      const idDeSeccion = async (s) => {
        const zona = zonaId.get(normalizar(s.zona));
        const k = `${zona}|${normalizar(s.nombre)}`;
        if (!seccionId.has(k)) {
          seccionId.set(k, (await datos.una(con, q.insertarSeccion, [s.nombre, zona])).id);
          r.secciones_nuevas += 1;
        }
        return seccionId.get(k);
      };
      for (const s of catalogo.secciones) await idDeSeccion(s);

      const subestacionId = new Map();
      for (const s of catalogo.subestaciones) {
        const seccion = s.seccion ? await idDeSeccion(s.seccion) : null;
        const fila = await datos.una(con, q.upsertSubestacion, [s.codigo, s.nombre, s.departamento, s.municipio, seccion]);
        subestacionId.set(normalizar(s.nombre), fila.id);
        if (fila.nueva) r.subestaciones_nuevas += 1;
        else r.subestaciones_actualizadas += 1;
      }
      // Cada región (departamento) se liga a las secciones que tienen subestaciones en él: ahí se ofrece al registrar. Solo agrega ligas, nunca quita.
      const regiones = await datos.filas(con, q.regiones);
      for (const sub of catalogo.subestaciones) {
        if (!sub.seccion || !sub.departamento) continue;
        const region = regiones.find((x) => normalizar(x.nombre) === normalizar(sub.departamento));
        if (!region) continue;
        const fila = await datos.una(con, q.ligarRegionSeccion, [region.id, await idDeSeccion(sub.seccion)]);
        if (fila) r.regiones_ligadas += 1;
      }
      for (const a of catalogo.activos) {
        const fila = await datos.una(con, q.upsertActivo, [subestacionId.get(normalizar(a.subestacion)), a.tipo, a.nombre, a.codigo, a.tension_kv]);
        if (fila.nuevo) r.activos_nuevos += 1;
        else r.activos_existentes += 1;
      }
      await base.insertAuditoria(con, { usuarioCod: yo.cod, rolId: yo.rol_id, accion: "admin_catalogo_importar", modulo: null, registroId: null, detalle: { empresa: nombreEmpresa, ...r, avisos: catalogo.avisos.length } });
    });
    return { ...r, avisos: catalogo.avisos, ...(await this.admin(session, usuarioCod)) };
  };

  /** Activa o desactiva una subestación (una desactivada deja de ofrecerse en los formularios; sus registros anteriores no cambian). */
  subestacionEstado = async (session, usuarioCod, id, estado) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "admin.editar");
    const nuevo = Number(estado);
    if (![0, 1].includes(nuevo)) throw errorHttp(400, "El estado debe ser 1 (activa) o 0 (inactiva).");
    await base.transaccion(session, async (con) => {
      const s = await datos.una(con, q.subestacionPorId, [Number(id)]);
      if (!s) throw errorHttp(404, "La subestación no existe.");
      await datos.ejecutar(con, q.estadoSubestacion, [s.id, nuevo]);
      await base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "admin_catalogo_estado", modulo: null, registroId: s.id, detalle: { nombre: s.nombre, estado: nuevo } });
    });
    return this.admin(session, usuarioCod);
  };

  // ── Formularios de registros ─────────────────────────────────────────────────────────────────────────────────────────
  /** Subestaciones activas para el campo «Subestación». query: { secciones?: "1,2" } las secciones del turno (sin eso, todas). */
  subestaciones = async (session, usuarioCod, query = {}) => {
    await turnos.exigirPermiso(session, usuarioCod, "registros.ver");
    const filas = await leer(() => datos.filas(session, q.nombresDeSubestaciones, [idsDe(query.secciones)]), []);
    return filas.map((f) => ({ nombre: f.nombre, codigo: f.codigo, departamento: f.departamento, seccion: f.seccion }));
  };

  /**
   * Opciones del campo «Circuito/Línea» o «Elemento». Con `subestacion` son los de esa subestación; sin ella, todos los circuitos y líneas.
   * query: { subestacion?, campo: "circuito" | "elemento", secciones? }.
   */
  elementos = async (session, usuarioCod, query = {}) => {
    await turnos.exigirPermiso(session, usuarioCod, "registros.ver");
    const subestacion = String(query.subestacion ?? "").trim();
    const soloCircuitos = query.campo === "circuito";
    let filas;
    if (subestacion) {
      filas = await leer(() => datos.filas(session, q.nombresDeActivosDeSubestacion, [subestacion, soloCircuitos ? ["circuito", "linea"] : null]), []);
    } else if (soloCircuitos) {
      filas = await leer(() => datos.filas(session, q.nombresDeCircuitos, [idsDe(query.secciones)]), []);
    } else {
      filas = [];
    }
    const vistos = new Set();
    return filas
      .map((f) => ({ nombre: f.nombre, tipo: f.tipo, subestacion: f.subestacion ?? null }))
      .filter((f) => f.nombre.length <= MAX_NOMBRE_SUGERENCIA && !vistos.has(f.nombre.toLowerCase()) && vistos.add(f.nombre.toLowerCase()));
  };
}
