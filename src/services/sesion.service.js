import SesionModel from "../models/sesion.model.js";
import Logger from "../helpers/logger.js";
import colors from "colors";
import { createConectionPG } from "../helpers/connections.js";
import { calcularCurvasTipicas } from "../utils/curvasTipicasDemanda.js";

const model = SesionModel.getInstance();

// helpers de fecha (robustos a entradas vacías y varios formatos básicos)
function toISODateString(input) {
  if (!input && input !== 0) return "";

  // si ya viene en formato YYYY-MM-DD (solo fecha)
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input))
    return input;

  // si viene con hora ISO (YYYY-MM-DDTHH:mm:ss)
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}T/.test(input))
    return input.slice(0, 10);

  // intentar Date parse usando UTC
  const d = new Date(input);
  if (!isNaN(d.getTime())) {
    // Usar UTC para evitar problemas de zona horaria
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  // intentar formato dd/MM/yyyy o dd-MM-yyyy
  const m = String(input).match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const day = String(m[1]).padStart(2, "0");
    const month = String(m[2]).padStart(2, "0");
    const year = m[3];
    return `${year}-${month}-${day}`;
  }

  // fallback: devolver input tal cual
  return String(input);
}

function addDaysISO(startISO, days) {
  // Forzar interpretación UTC agregando 'T00:00:00Z'
  const dateStr = startISO.includes("T") ? startISO : `${startISO}T00:00:00Z`;
  const d = new Date(dateStr);
  d.setUTCDate(d.getUTCDate() + Number(days));

  // Retornar en formato YYYY-MM-DD usando UTC
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function daysBetweenISO(startISO, endISO) {
  // Forzar interpretación UTC
  const startStr = startISO.includes("T") ? startISO : `${startISO}T00:00:00Z`;
  const endStr = endISO.includes("T") ? endISO : `${endISO}T00:00:00Z`;

  const a = new Date(startStr);
  const b = new Date(endStr);
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

// convierte valores numéricos seguros (si vienen vacíos)
function toNumberSafe(v) {
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

export default class SesionService {
  static instance;

  static getInstance() {
    if (!SesionService.instance) {
      SesionService.instance = new SesionService();
    }
    return SesionService.instance;
  }

  cargarDatosSesiones = async (codsuperior, session) => {
    try {
      const client = createConectionPG(session);
      const datosSesiones = await model.cargarDatosSesiones(
        codsuperior,
        client,
      );

      if (!datosSesiones) {
        return {
          success: false,
          data: null,
          message: "No se pudieron cargar los datos de las sesiones",
        };
      }

      return {
        success: true,
        data: datosSesiones,
        message: "Carga de datos por sesiones cargadas exitosamente",
      };
    } catch (error) {
      Logger.error(colors.red("Error SesionServices cargarDatosSesiones"));
      return {
        success: false,
        data: null,
        message: "Error al cargar los datos por sesiones",
      };
    }
  };

  cargarDatosSesionesFactores = async (nombre, session) => {
    try {
      const client = createConectionPG(session);
      const datosSesiones = await model.cargarDatosSesionesFactores(
        nombre,
        client,
      );

      if (!datosSesiones) {
        return {
          success: false,
          data: null,
          message: "No se pudieron cargar los datos de las sesiones",
        };
      }

      return {
        success: true,
        data: datosSesiones,
        message: "Carga de datos por sesiones cargadas exitosamente",
      };
    } catch (error) {
      Logger.error(
        colors.red("Error SesionServices cargarDatosSesionesFactores"),
      );
      return {
        success: false,
        data: null,
        message: "Error al cargar los datos por sesiones",
      };
    }
  };

  cargarArchivosVrSesiones = async (codcarpeta, session) => {
    try {
      const client = createConectionPG(session);
      const archivosVrSesiones = await model.cargarArchivosVrSesiones(
        codcarpeta,
        client,
      );

      if (!archivosVrSesiones) {
        return {
          success: false,
          data: null,
          message: "No se pudo cargar los archivos de versiones por sesiones",
        };
      }

      return {
        success: true,
        data: archivosVrSesiones,
        messasge: "Archivos de versiones de sesiones cargados exitosamente",
      };
    } catch (error) {
      Logger.error(colors.red("Error SesionServices cargarArchivosVrSesiones"));
      return {
        success: false,
        data: null,
        messasge: "Error al cargar los archivos por versiones de sesiones",
      };
    }
  };

  ultimasSesiones = async (session) => {
    try {
      const data = await model.ultimasSesiones(createConectionPG(session));
      return { success: true, data, message: "Últimas sesiones cargadas" };
    } catch (error) {
      Logger.error(colors.red("Error SesionServices ultimasSesiones"));
      return { success: false, data: null, message: "Error al cargar las últimas sesiones" };
    }
  };

  buscarVersionSesionCod = async (codigo, session) => {
    try {
      const client = createConectionPG(session);
      const versionSesionCod = await model.buscarVersionSesionCod(
        codigo,
        client,
      );

      if (!versionSesionCod) {
        return {
          success: false,
          data: null,
          message: "Error al buscar version de sesiones por codigo",
        };
      }

      return {
        success: true,
        data: versionSesionCod,
        message: "La busqueda de version de sesion por codigo fue exitosa",
      };
    } catch (error) {
      Logger.error(colors.red("Error sesionServices buscarVersionSesionCod"));
      return {
        success: false,
        data: null,
        message: "Error al buscar la version de la sesion por codigo",
      };
    }
  };

  cargarPeriodosSesion = async (codsesion, tipo, session) => {
    try {
      const client = createConectionPG(session);
      const sesionesPeriodos = await model.cargarPeriodosSesion(
        codsesion,
        tipo,
        client,
      );

      if (!sesionesPeriodos) {
        return {
          success: false,
          data: null,
          message: "Error al obtener la sesiones por periodos",
        };
      }

      return {
        success: true,
        data: sesionesPeriodos,
        message: "Se obtuvieron las sesiones por periodo correctamente",
      };
    } catch (error) {
      Logger.error(colors.red("Error sesionServices obtenerSesionesPeriodos"));
      return {
        success: false,
        data: null,
        message: "Error al obtener las sesiones por periodos",
      };
    }
  };

  rangoDemandaUcp = async (ucp, session) => {
    try {
      const data = await model.rangoDemandaUcp(ucp, createConectionPG(session));
      return { success: true, data };
    } catch (err) {
      Logger.error(colors.red("Error rangoDemandaUcp"), err);
      return { success: false, message: err.message };
    }
  };

  cargarPeriodosxUCPxFecha = async (ucp, fechainicio, fechafin, session) => {
    try {
      const client = createConectionPG(session);
      const actualizacionDatos = await model.cargarPeriodosxUCPxFecha(
        ucp,
        fechainicio,
        fechafin,
        client,
      );

      if (!actualizacionDatos) {
        return {
          success: false,
          data: null,
          message: "No se pudo obtener la actualizacion de datos",
        };
      }

      return {
        success: true,
        data: actualizacionDatos,
        message: "Obtener actualizacion de datos exitosa",
      };
    } catch (error) {
      Logger.error(
        colors.red("Error sesionServices obtenerActualizacionDatos"),
      );
      return {
        success: false,
        data: null,
        message: "No se pudieron obtener la actualizacion de datos",
      };
    }
  };

  // Curvas típicas de demanda (Actualización de datos): solo lectura, no toca el lote ni la tipicidad guardada.
  curvasTipicasDemanda = async (ucp, desde, hasta, maxDiasPorTipo, session) => {
    try {
      const client = createConectionPG(session);
      const { filas, festivos } = await model.curvasTipicasDemandaDatos(ucp, desde, hasta, client);
      const data = calcularCurvasTipicas({ filas, festivos, desde, hasta, maxDiasPorTipo });
      return {
        success: true,
        data: { mercado: ucp, ...data },
        message: "Curvas típicas obtenidas correctamente",
      };
    } catch (error) {
      Logger.error(colors.red("Error sesionServices curvasTipicasDemanda"));
      return { success: false, data: null, message: "No se pudieron calcular las curvas típicas" };
    }
  };

  cargarSesion = async (codigo, session) => {
    try {
      // 1) buscar version de sesion por codigo
      const client = createConectionPG(session);
      const versionRows = await model.buscarVersionSesionCod(codigo, client);
      if (!versionRows || versionRows.length === 0) {
        return {
          success: false,
          data: null,
          message:
            "No se ha podido encontrar información acerca de esta sesión.",
        };
      }

      // asumimos que model.buscarVersionSesionCod devuelve array de rows
      const dato = versionRows[0];

      // preparar campos (converts)
      const nomsesion = `<b>Sesión cargada: </b>${dato.nombre} v${dato.version}<br/><hr />`;
      const mc = dato.ucp; // nombre del UCP según .NET
      const fechainicio = dato.fechainicio
        ? toISODateString(dato.fechainicio)
        : "";
      const fechafin = dato.fechafin ? toISODateString(dato.fechafin) : "";
      const observacion = dato.observacion || "";
      const dropManual = dato.edicionfiltro;
      const dropUltimo = dato.edicionperiodo;
      const diareferencia = dato.fechainicio
        ? toISODateString(dato.fechainicio)
        : "";
      const tipoedicion = dato.tendencia;
      const tipodias = dato.dias;
      const v_pDias = dato.edicionsuma;
      const tipodatos = dato.tipodatos;

      // parametros p1..p24 diarios (si existen en fila)
      const pDiario = {};
      for (let i = 1; i <= 24; i++) {
        pDiario[`p${i}_diario`] =
          dato[`p${i}_diario`] !== undefined
            ? String(dato[`p${i}_diario`])
            : "";
      }

      // 2) Periodos pronosticos: tipo 'P' (últimos 7 días reportados) + 'PM'
      // (resto del período/modelo) -> se muestra el período completo que se
      // pronosticó, no sólo la ventana reportada
      const codigoSesion =
        dato.codigo || dato.codsesion || dato.id || dato.codigo_sesion; // intentar varias claves
      const client2 = createConectionPG(session);
      const pronRows = await model.cargarPeriodosSesionPronosticoCompleto(
        codigoSesion,
        client2,
      );
      const PeriodosPronosticos = Array.isArray(pronRows)
        ? pronRows.map((r) => ({
            fecha: toISODateString(r.fecha),
            p1: toNumberSafe(r.p1),
            p2: toNumberSafe(r.p2),
            p3: toNumberSafe(r.p3),
            p4: toNumberSafe(r.p4),
            p5: toNumberSafe(r.p5),
            p6: toNumberSafe(r.p6),
            p7: toNumberSafe(r.p7),
            p8: toNumberSafe(r.p8),
            p9: toNumberSafe(r.p9),
            p10: toNumberSafe(r.p10),
            p11: toNumberSafe(r.p11),
            p12: toNumberSafe(r.p12),
            p13: toNumberSafe(r.p13),
            p14: toNumberSafe(r.p14),
            p15: toNumberSafe(r.p15),
            p16: toNumberSafe(r.p16),
            p17: toNumberSafe(r.p17),
            p18: toNumberSafe(r.p18),
            p19: toNumberSafe(r.p19),
            p20: toNumberSafe(r.p20),
            p21: toNumberSafe(r.p21),
            p22: toNumberSafe(r.p22),
            p23: toNumberSafe(r.p23),
            p24: toNumberSafe(r.p24),
            observacion: r.observacion || "",
          }))
        : [];

      // 3) Periodos historicos (tipo 'D')
      const client3 = createConectionPG(session);
      const histRows = await model.cargarPeriodosSesion(
        codigoSesion,
        "D",
        client3,
      );
      const PeriodosHistoricos = Array.isArray(histRows)
        ? histRows.map((r) => ({
            fecha: toISODateString(r.fecha),
            p1: toNumberSafe(r.p1),
            p2: toNumberSafe(r.p2),
            p3: toNumberSafe(r.p3),
            p4: toNumberSafe(r.p4),
            p5: toNumberSafe(r.p5),
            p6: toNumberSafe(r.p6),
            p7: toNumberSafe(r.p7),
            p8: toNumberSafe(r.p8),
            p9: toNumberSafe(r.p9),
            p10: toNumberSafe(r.p10),
            p11: toNumberSafe(r.p11),
            p12: toNumberSafe(r.p12),
            p13: toNumberSafe(r.p13),
            p14: toNumberSafe(r.p14),
            p15: toNumberSafe(r.p15),
            p16: toNumberSafe(r.p16),
            p17: toNumberSafe(r.p17),
            p18: toNumberSafe(r.p18),
            p19: toNumberSafe(r.p19),
            p20: toNumberSafe(r.p20),
            p21: toNumberSafe(r.p21),
            p22: toNumberSafe(r.p22),
            p23: toNumberSafe(r.p23),
            p24: toNumberSafe(r.p24),
            observacion: r.observacion || "",
          }))
        : [];

      // 4) PeriodosHistoricosGrafica
      // .NET usa: c.cargarPeriodosxUCPxFecha(mc, fechainicio, fechafin)
      // Pero tu modelo tiene firma (ucp, fecha). Aquí pedimos al model los registros relacionados al UCP
      // (por ejemplo desde fechainicio) y luego hacemos el recorrido por dias y buscamos coincidencias.
      // dentro de cargarSesion
      const client4 = createConectionPG(session);
      const datosDemandaRows = await model.cargarPeriodosxUCPxFecha(
        mc,
        fechainicio,
        fechafin,
        client4,
      );
      const rowsMapByDate = new Map();
      if (Array.isArray(datosDemandaRows)) {
        for (const r of datosDemandaRows) {
          const k = toISODateString(r.fecha);
          if (!rowsMapByDate.has(k)) rowsMapByDate.set(k, r);
        }
      }

      const PeriodosHistoricosGrafica = [];
      if (fechainicio && fechafin) {
        const totalDias = daysBetweenISO(fechainicio, fechafin);
        for (let j = 0; j <= totalDias; j++) {
          const fechaCheck = addDaysISO(fechainicio, j); // 'YYYY-MM-DD'
          const row = rowsMapByDate.get(fechaCheck);
          if (row) {
            PeriodosHistoricosGrafica.push({
              fecha: toISODateString(row.fecha),
              p1: toNumberSafe(row.p1),
              p2: toNumberSafe(row.p2),
              p3: toNumberSafe(row.p3),
              p4: toNumberSafe(row.p4),
              p5: toNumberSafe(row.p5),
              p6: toNumberSafe(row.p6),
              p7: toNumberSafe(row.p7),
              p8: toNumberSafe(row.p8),
              p9: toNumberSafe(row.p9),
              p10: toNumberSafe(row.p10),
              p11: toNumberSafe(row.p11),
              p12: toNumberSafe(row.p12),
              p13: toNumberSafe(row.p13),
              p14: toNumberSafe(row.p14),
              p15: toNumberSafe(row.p15),
              p16: toNumberSafe(row.p16),
              p17: toNumberSafe(row.p17),
              p18: toNumberSafe(row.p18),
              p19: toNumberSafe(row.p19),
              p20: toNumberSafe(row.p20),
              p21: toNumberSafe(row.p21),
              p22: toNumberSafe(row.p22),
              p23: toNumberSafe(row.p23),
              p24: toNumberSafe(row.p24),
              observacion: row.observacion || "",
            });
          } else {
            // si no hay dato, puedes optar por agregar solo la fecha (como hace el .NET: "si no encuentra nada, mostrar solo la fecha")
            PeriodosHistoricosGrafica.push({
              fecha: fechaCheck,
              p1: 0,
              p2: 0,
              p3: 0,
              p4: 0,
              p5: 0,
              p6: 0,
              p7: 0,
              p8: 0,
              p9: 0,
              p10: 0,
              p11: 0,
              p12: 0,
              p13: 0,
              p14: 0,
              p15: 0,
              p16: 0,
              p17: 0,
              p18: 0,
              p19: 0,
              p20: 0,
              p21: 0,
              p22: 0,
              p23: 0,
              p24: 0,
              observacion: "",
            });
          }
        }
      }

      // 5) construir la respuesta (para mantener compatibilidad con .NET devolvemos un objeto que contiene los campos)
      const payload = {
        success: true,
        nomsesion,
        mc,
        fechainicio,
        fechafin,
        observacion,
        dropmanual: dropManual,
        dropultimo: dropUltimo,
        diareferencia,
        tipoedicion,
        tipodias,
        v_pDias,
        tipodatos,
        ...pDiario, // p1_diario..p24_diario
        PeriodosPronosticos,
        PeriodosHistoricos,
        PeriodosHistoricosGrafica,
      };

      // según tus services anteriores, encapsular en success/data/message
      return {
        success: true,
        data: payload,
        message: "Sesión cargada correctamente",
      };
    } catch (error) {
      Logger.error(
        colors.red(
          "Error sesionServices cargarSesion: " +
            (error && error.message ? error.message : error),
        ),
      );
      return {
        success: false,
        data: null,
        message: "Error al cargar la sesión",
      };
    }
  };

  verificarUltimaActualizacionPorUcp = async (session) => {
    try {
      const client = createConectionPG(session);
      const res = await model.verificarUltimaActualizacionPorUcp(client);

      if (!res) {
        return {
          success: false,
          data: null,
          message: "Error al buscar las ultimas fechas de actualizacion",
        };
      }

      return {
        success: true,
        data: res,
        message: "La busqueda las ultimas fechas de actualizacion fue exitosa",
      };
    } catch (error) {
      Logger.error(
        colors.red("Error sesionServices verificarUltimaActualizacionPorUcp"),
      );
      return {
        success: false,
        data: null,
        message: "Error al buscar las ultimas fechas de actualizacion",
      };
    }
  };

  cargarVrPreviews = async (session) => {
    try {
      const client = createConectionPG(session);
      const vrPreviews = await model.cargarVrPreviews(client);

      if (!vrPreviews) {
        return {
          success: false,
          data: null,
          message: "No se pudo cargar los previews",
        };
      }

      return {
        success: true,
        data: vrPreviews,
        messasge: "Versiones de previews cargados exitosamente",
      };
    } catch (error) {
      Logger.error(colors.red("Error SesionServices cargarVrPreviews", error));
      return {
        success: false,
        data: null,
        messasge: "Error al cargar los previews",
      };
    }
  };

  cargarPreview = async (codigo, session) => {
    try {
      // 1) buscar version de sesion por codigo
      const client = createConectionPG(session);
      const versionRows = await model.buscarVersionPreviewCod(codigo, client);
      if (!versionRows || versionRows.length === 0) {
        return {
          success: false,
          data: null,
          message:
            "No se ha podido encontrar información acerca de este preview.",
        };
      }

      // asumimos que model.buscarVersionPreviewCod devuelve array de rows
      const dato = versionRows[0];

      // preparar campos (converts)
      const nomsesion = `<b>Preview cargado: </b>${dato.nombre} v${dato.version}<br/><hr />`;
      const mc = dato.ucp;
      const fechainicio = dato.fechainicio
        ? toISODateString(dato.fechainicio)
        : "";
      const fechafin = dato.fechafin ? toISODateString(dato.fechafin) : "";

      // 2) Periodos pronosticos (tipo 'P') -> usando model.cargarPeriodosPreview(codsesion, tipo)
      const codigoPreview = dato.codigo;
      const client2 = createConectionPG(session);
      const pronRows = await model.cargarPeriodosPreview(
        codigoPreview,
        "P",
        client2,
      );
      const PeriodosPronosticos = Array.isArray(pronRows)
        ? pronRows.map((r) => ({
            fecha: toISODateString(r.fecha),
            p1: toNumberSafe(r.p1),
            p2: toNumberSafe(r.p2),
            p3: toNumberSafe(r.p3),
            p4: toNumberSafe(r.p4),
            p5: toNumberSafe(r.p5),
            p6: toNumberSafe(r.p6),
            p7: toNumberSafe(r.p7),
            p8: toNumberSafe(r.p8),
            p9: toNumberSafe(r.p9),
            p10: toNumberSafe(r.p10),
            p11: toNumberSafe(r.p11),
            p12: toNumberSafe(r.p12),
            p13: toNumberSafe(r.p13),
            p14: toNumberSafe(r.p14),
            p15: toNumberSafe(r.p15),
            p16: toNumberSafe(r.p16),
            p17: toNumberSafe(r.p17),
            p18: toNumberSafe(r.p18),
            p19: toNumberSafe(r.p19),
            p20: toNumberSafe(r.p20),
            p21: toNumberSafe(r.p21),
            p22: toNumberSafe(r.p22),
            p23: toNumberSafe(r.p23),
            p24: toNumberSafe(r.p24),
          }))
        : [];

      // 3) Periodos historicos (tipo 'D')
      const client3 = createConectionPG(session);
      const histRows = await model.cargarPeriodosPreview(
        codigoPreview,
        "D",
        client3,
      );
      const PeriodosHistoricos = Array.isArray(histRows)
        ? histRows.map((r) => ({
            fecha: toISODateString(r.fecha),
            p1: toNumberSafe(r.p1),
            p2: toNumberSafe(r.p2),
            p3: toNumberSafe(r.p3),
            p4: toNumberSafe(r.p4),
            p5: toNumberSafe(r.p5),
            p6: toNumberSafe(r.p6),
            p7: toNumberSafe(r.p7),
            p8: toNumberSafe(r.p8),
            p9: toNumberSafe(r.p9),
            p10: toNumberSafe(r.p10),
            p11: toNumberSafe(r.p11),
            p12: toNumberSafe(r.p12),
            p13: toNumberSafe(r.p13),
            p14: toNumberSafe(r.p14),
            p15: toNumberSafe(r.p15),
            p16: toNumberSafe(r.p16),
            p17: toNumberSafe(r.p17),
            p18: toNumberSafe(r.p18),
            p19: toNumberSafe(r.p19),
            p20: toNumberSafe(r.p20),
            p21: toNumberSafe(r.p21),
            p22: toNumberSafe(r.p22),
            p23: toNumberSafe(r.p23),
            p24: toNumberSafe(r.p24),
          }))
        : [];

      const client4 = createConectionPG(session);
      const datosDemandaRows = await model.cargarPeriodosxUCPxFecha(
        mc,
        fechainicio,
        fechafin,
        client4,
      );
      const rowsMapByDate = new Map();
      if (Array.isArray(datosDemandaRows)) {
        for (const r of datosDemandaRows) {
          const k = toISODateString(r.fecha);
          if (!rowsMapByDate.has(k)) rowsMapByDate.set(k, r);
        }
      }

      const PeriodosHistoricosGrafica = [];
      if (fechainicio && fechafin) {
        const totalDias = daysBetweenISO(fechainicio, fechafin);
        for (let j = 0; j <= totalDias; j++) {
          const fechaCheck = addDaysISO(fechainicio, j); // 'YYYY-MM-DD'
          const row = rowsMapByDate.get(fechaCheck);
          if (row) {
            PeriodosHistoricosGrafica.push({
              fecha: toISODateString(row.fecha),
              p1: toNumberSafe(row.p1),
              p2: toNumberSafe(row.p2),
              p3: toNumberSafe(row.p3),
              p4: toNumberSafe(row.p4),
              p5: toNumberSafe(row.p5),
              p6: toNumberSafe(row.p6),
              p7: toNumberSafe(row.p7),
              p8: toNumberSafe(row.p8),
              p9: toNumberSafe(row.p9),
              p10: toNumberSafe(row.p10),
              p11: toNumberSafe(row.p11),
              p12: toNumberSafe(row.p12),
              p13: toNumberSafe(row.p13),
              p14: toNumberSafe(row.p14),
              p15: toNumberSafe(row.p15),
              p16: toNumberSafe(row.p16),
              p17: toNumberSafe(row.p17),
              p18: toNumberSafe(row.p18),
              p19: toNumberSafe(row.p19),
              p20: toNumberSafe(row.p20),
              p21: toNumberSafe(row.p21),
              p22: toNumberSafe(row.p22),
              p23: toNumberSafe(row.p23),
              p24: toNumberSafe(row.p24),
              observacion: row.observacion || "",
            });
          } else {
            // si no hay dato, puedes optar por agregar solo la fecha (como hace el .NET: "si no encuentra nada, mostrar solo la fecha")
            PeriodosHistoricosGrafica.push({
              fecha: fechaCheck,
              p1: 0,
              p2: 0,
              p3: 0,
              p4: 0,
              p5: 0,
              p6: 0,
              p7: 0,
              p8: 0,
              p9: 0,
              p10: 0,
              p11: 0,
              p12: 0,
              p13: 0,
              p14: 0,
              p15: 0,
              p16: 0,
              p17: 0,
              p18: 0,
              p19: 0,
              p20: 0,
              p21: 0,
              p22: 0,
              p23: 0,
              p24: 0,
              observacion: "",
            });
          }
        }
      }

      // 5) construir la respuesta (para mantener compatibilidad con .NET devolvemos un objeto que contiene los campos)
      const payload = {
        success: true,
        nomsesion,
        mc,
        fechainicio,
        fechafin,
        PeriodosPronosticos,
        PeriodosHistoricos,
        PeriodosHistoricosGrafica,
      };

      // según tus services anteriores, encapsular en success/data/message
      return {
        success: true,
        data: payload,
        message: "Preview cargado correctamente",
      };
    } catch (error) {
      Logger.error(
        colors.red(
          "Error sesionServices cargarPreview: " +
            (error && error.message ? error.message : error),
        ),
      );
      return {
        success: false,
        data: null,
        message: "Error al cargar preview",
      };
    }
  };

  actualizarEstadoDemanda = async (codigo, estado, observacion, session) => {
    try {
      const client = createConectionPG(session);
      const datoDemanda = await model.actualizarEstadoDemanda(
        codigo,
        estado,
        observacion,
        client,
      );

      if (!datoDemanda) {
        return {
          success: false,
          data: null,
          message: "No se pudo actualizar los datos de la demanda",
        };
      }

      return {
        success: true,
        data: datoDemanda,
        message: "Actualizacion de datos demanda exitosamente",
      };
    } catch (error) {
      Logger.error(colors.red("Error SesionServices actualizarEstadoDemanda"));
      return {
        success: false,
        data: null,
        message: "Error al actualizar los datos de demanda",
      };
    }
  };
}
