// Sesiones permanentes de Demanda pronóstico: guardar (con su Excel en Descargas), listar y cargar.
// Dependencias pesadas (BD, disco) por parámetro o import dinámico, para probar sin infraestructura.
import { createConectionPG } from "../helpers/connections.js";
import Logger from "../helpers/logger.js";
import { construirLibro, nombreArchivoSesion } from "../utils/demandaInformeExcel.js";

export class SesionError extends Error {
  constructor(mensaje, status = 400) {
    super(mensaje);
    this.status = status;
  }
}

const normalizarFecha = (d) => {
  const s = String(d).trim();
  return /^\d{4}-\d{2}$/.test(s) ? `${s}-01` : s;
};
const fechaIso = (d) => (d ? new Date(d).toISOString().split("T")[0] : null);

/** Registra el Excel en Descargas ("Demanda pronóstico" > año > mes) y devuelve su nombre y ruta lógica. */
export async function guardarExcelEnDescargas(user, libro, archivo, fechaInicio, { conectar = createConectionPG } = {}) {
  const [{ default: path }, { getOrCreateDemandaMonthFolder }, { insertFileRecord }] = await Promise.all([
    import("path"),
    import("../utils/folders.js"),
    import("../utils/reportGenerator.js"),
  ]);
  const client = conectar(user?.session);
  await client.connect();
  try {
    const carpeta = await getOrCreateDemandaMonthFolder(client, fechaInicio);
    await libro.xlsx.writeFile(path.join(carpeta.folderPathPhysical, archivo));
    const ruta = `${carpeta.folderPathLogical}/${archivo}`;
    await insertFileRecord(client, { nombreArchivo: archivo, rutaArchivo: ruta, codcarpeta: carpeta.codcarpeta });
    return { archivo, ruta };
  } finally {
    await client.end();
  }
}

/**
 * Demanda real mensual anterior al primer mes de una sesión/versión, con la forma que usa la tabla y la gráfica del frontend
 * (igual que retrieveModelValues). Sin esto, al cargar una sesión guardada la curva de demanda real desaparece.
 */
export async function historicoParaTabla(model, session, primeraFecha) {
  const d = new Date(`${String(primeraFecha ?? "").slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { date_values_for_table: [], demand_values_for_table: [] };
  const filas = await model.getMonthlyDemandBeforeDate(session, d.getUTCFullYear(), d.getUTCMonth() + 1);
  return {
    date_values_for_table: filas.map((r) => `${r.year}-${String(r.month).padStart(2, "0")}-01`),
    demand_values_for_table: filas.map((r) => parseFloat(r.value)),
  };
}

export function crearServicioSesiones({ model, guardarExcel = guardarExcelEnDescargas } = {}) {
  /**
   * Guarda la sesión (valores del pronóstico) y, aparte, su Excel en Descargas.
   * Un fallo del Excel NO deshace la sesión: se informa en `descarga`.
   */
  async function guardar(user, body) {
    const { session, userId } = user;
    const nombre = String(body.nombre ?? "").trim();
    if (!nombre) throw new SesionError("Escribe un nombre para la sesión.");
    if (!body.dates?.length || body.dates.length !== body.values?.length) throw new SesionError("La sesión no tiene valores de pronóstico.");
    if (body.model_id && !(await model.checkModelExists(session, body.model_id))) throw new SesionError("El modelo especificado no existe.");

    const dates = body.dates.map(normalizarFecha);
    const guardada = await model.insertSesion(
      session,
      { nombre, modelId: body.model_id, userId, startDate: body.start_date, endDate: body.end_date, observacion: body.observacion, datos: body.datos },
      dates,
      body.values,
      body.climate_type,
    );

    let descarga;
    try {
      const inicio = body.start_date || dates[0];
      const primero = new Date(`${dates[0]}T00:00:00Z`);
      const historico = await model.getMonthlyDemandBeforeDate(session, primero.getUTCFullYear(), primero.getUTCMonth() + 1);
      const filas = dates.map((fecha, i) => ({ fecha, valor: body.values[i], tipo: body.climate_type?.[i] ?? "NORMAL" }));
      const libro = construirLibro(
        {
          nombre,
          version: guardada.version,
          modelo: body.model_name ?? (body.model_id ? `Modelo ${body.model_id}` : "Modelo base"),
          inicio,
          fin: body.end_date,
          usuario: body.usuario,
          creado: guardada.created_at ? new Date(guardada.created_at).toISOString() : new Date().toISOString(),
          // La observación del frontend guarda el crecimiento % en JSON (para restaurar la gráfica): no es texto para el Excel.
          observacion: /^\s*[\[{]/.test(body.observacion ?? "") ? undefined : body.observacion,
        },
        filas,
        historico,
      );
      const archivo = nombreArchivoSesion({ nombre, version: guardada.version });
      // La carpeta en Descargas sigue al primer mes pronosticado (el rango del usuario puede empezar el 31 del mes anterior).
      const { ruta } = await guardarExcel(user, libro, archivo, dates[0]);
      await model.setSesionArchivo(session, guardada.id, archivo);
      descarga = { ok: true, archivo, ruta };
    } catch (err) {
      Logger.error(`[demanda.sesiones] No se pudo guardar el Excel en Descargas: ${err?.message}`);
      descarga = { ok: false, error: "No se pudo guardar el Excel en Descargas" };
    }

    return { message: "Sesión guardada exitosamente", sesion_id: guardada.id, version: guardada.version, nombre, descarga };
  }

  async function listar(session) {
    const filas = await model.listSesiones(session);
    return filas.map((s) => ({
      id: s.id,
      nombre: s.nombre,
      version: s.version,
      model_id: s.model_id,
      start_date: fechaIso(s.start_date),
      end_date: fechaIso(s.end_date),
      // Primer mes pronosticado: define el año y el mes bajo los que se agrupa la sesión (igual que su carpeta en Descargas).
      primer_mes: fechaIso(s.primer_mes),
      observacion: s.observacion,
      archivo: s.archivo,
      created_at: s.created_at,
    }));
  }

  async function cargar(session, id) {
    const s = await model.getSesionById(session, id);
    if (!s) throw new SesionError("La sesión especificada no existe.", 404);
    const filas = await model.getSesionValues(session, id);
    const modelo = s.model_id ? await model.getUserModelById(session, s.model_id) : null;
    const historico = await historicoParaTabla(model, session, fechaIso(filas[0]?.date));
    return {
      id: s.id,
      nombre: s.nombre,
      version: s.version,
      model_id: s.model_id,
      model_name: modelo?.model_name ?? null,
      observacion: s.observacion,
      // Lo que mostraba la pantalla al guardar (gráfica con real y pronóstico): se restaura tal cual.
      datos: s.datos ?? null,
      start_date: fechaIso(s.start_date) ?? fechaIso(modelo?.start_date),
      end_date: fechaIso(s.end_date) ?? fechaIso(modelo?.end_date),
      dates: filas.map((r) => fechaIso(r.date)),
      values: filas.map((r) => parseFloat(r.value)),
      climate_type: filas.map((r) => r.climate_type),
      ...historico,
    };
  }

  return { guardar, listar, cargar };
}
