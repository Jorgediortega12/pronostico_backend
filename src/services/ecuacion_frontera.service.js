// Fallback de consumo por "ecuación de frontera" (3er nivel de prioridad,
// después de PrimeGrid y SCADA): dado un archivo de ecuación (código de
// frontera + signo por UCP) y un archivo de consumo horario por frontera,
// calcula el consumo diario y lo guarda en su propia tabla (respaldo_frontera,
// ver helpers/respaldoFronteraData.js) — nunca en actualizaciondatos, para no
// competir con la demanda oficial de otras fuentes (Loyal/SCADA/PrimeGrid).
//
// Misma lógica que los scripts standalone (scripts/importar_ecuacion_frontera.js,
// importar_consumo_horario_frontera.js, calcular_consumo_ecuacion_frontera.js),
// reutilizada aquí para exponerla vía API — ver esos scripts para uso por
// línea de comandos.

import ExcelJS from "exceljs";
import Logger from "../helpers/logger.js";
import colors from "colors";
import { createConectionPG } from "../helpers/connections.js";
import PronosticosService from "./pronosticos.service.js";
import {
  crearTablaDiasOcultos,
  crearTablaRespaldoFrontera,
  filaRespaldoADia,
  guardarRespaldoFrontera,
  obtenerRespaldoGuardado,
} from "../helpers/respaldoFronteraData.js";
import { VENTANA_REFERENCIA_DIAS, clasificarDias, sigueOculto } from "../helpers/respaldoCompletitud.js";
import { obtenerConfigInterna } from "./epm_gce_config.service.js";
import {
  VENTANA_HISTORIA_DIAS,
  aplicarErrorPct,
  calcularAjustePorTipoDia,
  normalizarAjusteError,
  restarDiasISO,
} from "../helpers/ajusteErrorRespaldo.js";

const pronosticosService = PronosticosService.getInstance();

const NOMBRE_FUENTE = "ECUACION FRONTERA";
const cols = Array.from({ length: 24 }, (_, i) => `p${i + 1}`);

// ── Corrección de sesgo Pronóstico vs Respaldo ───────────────────────────────
// El cálculo crudo de ecuación de frontera puede quedar sistemáticamente por
// encima o por debajo de lo que arroja el modelo de pronóstico. Se estima un
// factor multiplicativo único (walk-forward, ventana móvil de los últimos
// DIAS_VENTANA_CORRECCION días ya cerrados) comparando, hora a hora, el
// pronóstico del modelo contra el cálculo crudo de esos mismos días, y se
// aplica ese factor a TODO el cálculo de Respaldo — incluidos días futuros
// que el modelo de pronóstico todavía no cubre. factor=1 (sin corregir) si
// no hay suficiente superposición o falla el modelo de pronóstico.
const DIAS_VENTANA_CORRECCION = 30;
const VENTANA_CACHE_MS = 24 * 60 * 60 * 1000; // recalcular como máximo 1 vez/día por mercado — correr el modelo de pronóstico es costoso
const cacheFactorCorreccion = new Map(); // ucpNombre -> {factor, diasUsados, calculadoEn}

// Limpia el caché del factor de corrección. Hay que llamarla cada vez que
// cambian los datos de entrada del cálculo crudo (nuevo archivo de consumo
// horario o de ecuación importado) — si no, el factor queda calculado sobre
// datos que ya no existen (p.ej. días que antes tenían consumo y ahora no)
// hasta que expire el TTL de 24h, mostrando un Respaldo con un sesgo que no
// corresponde a los datos actuales. `flujo_datos_horarios` no está separado
// por mercado, así que un archivo de consumo puede afectar el factor de
// varios mercados a la vez — más simple y seguro limpiar todo el caché.
function invalidarCacheFactorCorreccion() {
  cacheFactorCorreccion.clear();
}

async function calcularRawPromedioPorFecha(client, codigoUcp, fechaInicio, fechaFin) {
  const res = await client.query(
    `
    SELECT
      fd.fecha,
      COUNT(*) AS filas,
      ${cols.map((c) => `SUM(ef.valor * fd.${c}) / 1000.0 AS ${c}`).join(",\n      ")}
    FROM equivalencia_flujo ef
    JOIN flujo_datos_horarios fd ON fd.id_flujo = ef.id_flujo
    WHERE ef.codigo_ucp = $1 AND ef.estado = 1
      AND fd.fecha >= $2 AND fd.fecha <= $3
    GROUP BY fd.fecha
    ORDER BY fd.fecha;
    `,
    [codigoUcp, fechaInicio, fechaFin],
  );
  return res.rows;
}

// Días con muchos menos circuitos reportando que lo normal (archivo de
// consumo incompleto para esa fecha) distorsionan el factor de corrección:
// el crudo de ese día sale artificialmente bajo, lo que dispara el cociente
// Pronóstico/crudo para esas 24 horas muy por encima del resto — y como el
// factor es un solo promedio compartido por toda la ventana, ese día
// arrastra hacia arriba la corrección de TODOS los demás días. Se descartan
// del cálculo del factor los días cuya cantidad de circuitos (`filas`) esté
// muy por debajo de la mediana de la ventana.
const UMBRAL_COBERTURA_MINIMA = 0.7; // 70% de la mediana de circuitos/día
function filtrarDiasConCoberturaSuficiente(crudoRows) {
  if (crudoRows.length === 0) return crudoRows;
  const conteos = crudoRows.map((r) => Number(r.filas)).sort((a, b) => a - b);
  const mediana = conteos[Math.floor(conteos.length / 2)];
  if (!mediana) return crudoRows;
  return crudoRows.filter(
    (r) => Number(r.filas) >= mediana * UMBRAL_COBERTURA_MINIMA,
  );
}

// Días de historia que se miran para saber cuántos circuitos son «lo habitual», y días recientes que se
// ofrecen para decidir hasta dónde mostrar la línea.
const DIAS_HISTORIA_COMPLETITUD = VENTANA_REFERENCIA_DIAS * 3;
const DIAS_RECIENTES_AVISO = 15;

// Cobertura de cada día desde `desde` (menos la historia de referencia) + si el usuario lo ocultó.
async function obtenerCompletitud(client, codigoUcp, ucpNombre, desde) {
  const conteos = await client.query(
    `SELECT to_char(fd.fecha, 'YYYY-MM-DD') AS fecha, COUNT(*) AS circuitos
       FROM equivalencia_flujo ef
       JOIN flujo_datos_horarios fd ON fd.id_flujo = ef.id_flujo
      WHERE ef.codigo_ucp = $1 AND ef.estado = 1 AND fd.fecha >= $2
      GROUP BY fd.fecha`,
    [codigoUcp, restarDiasISO(desde, DIAS_HISTORIA_COMPLETITUD)],
  );
  const dias = clasificarDias(conteos.rows);
  await crearTablaDiasOcultos(client);
  const ocultos = await client.query(
    `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, circuitos FROM respaldo_dias_ocultos WHERE ucp = $1`,
    [ucpNombre],
  );
  for (const o of ocultos.rows) {
    const d = dias.get(o.fecha);
    if (d) d.oculto = sigueOculto(o.circuitos, d.circuitos);
  }
  return dias;
}

async function obtenerFactorCorreccionRespaldo(client, codigoUcp, ucpNombre, session) {
  const cacheado = cacheFactorCorreccion.get(ucpNombre);
  if (cacheado && Date.now() - cacheado.calculadoEn < VENTANA_CACHE_MS) {
    return cacheado;
  }

  const hoy = new Date();
  const fechaFinVentana = new Date(hoy);
  fechaFinVentana.setDate(fechaFinVentana.getDate() - 1); // ayer — hoy puede venir incompleto
  const fechaInicioVentana = new Date(fechaFinVentana);
  fechaInicioVentana.setDate(
    fechaInicioVentana.getDate() - DIAS_VENTANA_CORRECCION,
  );
  const fechaInicioISO = fechaInicioVentana.toISOString().slice(0, 10);
  const fechaFinISO = fechaFinVentana.toISOString().slice(0, 10);

  let resultado = { factor: 1, diasUsados: 0, calculadoEn: Date.now() };
  let calculoExitoso = false;
  try {
    const [crudoRows, playRes] = await Promise.all([
      calcularRawPromedioPorFecha(client, codigoUcp, fechaInicioISO, fechaFinISO),
      pronosticosService.play(
        ucpNombre,
        fechaInicioISO,
        fechaFinISO,
        false,
        true,
        [],
        session,
      ),
    ]);

    const crudoRowsConfiables = filtrarDiasConCoberturaSuficiente(crudoRows);

    if (playRes?.success && playRes.data?.pronosticosTabla?.length && crudoRowsConfiables.length) {
      const pronoPorFecha = new Map(
        playRes.data.pronosticosTabla.map((p) => [p.fecha, p]),
      );
      const ratios = [];
      const fechasUsadas = new Set();
      for (const row of crudoRowsConfiables) {
        const fechaISO = row.fecha.toISOString().slice(0, 10);
        const prono = pronoPorFecha.get(fechaISO);
        if (!prono) continue;
        for (const c of cols) {
          const crudo = Number(row[c]);
          const pronoVal = Number(prono[c]);
          if (crudo > 0 && Number.isFinite(pronoVal)) {
            ratios.push(pronoVal / crudo);
          }
        }
        fechasUsadas.add(fechaISO);
      }
      if (ratios.length > 0) {
        resultado = {
          factor: ratios.reduce((a, b) => a + b, 0) / ratios.length,
          diasUsados: fechasUsadas.size,
          calculadoEn: Date.now(),
        };
        calculoExitoso = true;
      }
    }
  } catch (err) {
    Logger.warn(
      colors.yellow(
        `No se pudo calcular el factor de corrección de Respaldo para ${ucpNombre}, se usa 1 (sin corregir): ${err.message}`,
      ),
    );
  }

  // Solo se cachea un cálculo que realmente encontró superposición — si
  // falló (o no hubo días en común esta vez) se usa 1 sin corregir para
  // ESTA respuesta, pero no se guarda: así una falla transitoria (el
  // modelo de pronóstico tardó, un timeout, etc.) no queda "pegada" 24h
  // en vez de reintentarse en la próxima llamada.
  if (calculoExitoso) {
    cacheFactorCorreccion.set(ucpNombre, resultado);
  }
  return resultado;
}

// Carga lo necesario para el "Ajuste por error de los últimos N días del mismo tipo": el respaldo ya corregido
// (MWh) y el dato real de actualizaciondatos (MWh) de los días ANTERIORES a las fechas objetivo, más los
// festivos del mercado. Devuelve el mapa fecha -> { errorPct[24], diasUsados, usoGeneral, sinReferencia }.
async function calcularAjusteError(client, codigoUcp, ucpNombre, fechasObjetivo, dias, factorCorreccion) {
  if (!fechasObjetivo.length) return new Map();
  const ordenadas = [...fechasObjetivo].sort();
  const desde = restarDiasISO(ordenadas[0], VENTANA_HISTORIA_DIAS);
  const hasta = ordenadas[ordenadas.length - 1];

  const [crudo, real, fest] = await Promise.all([
    calcularRawPromedioPorFecha(client, codigoUcp, desde, hasta),
    client.query(
      `SELECT TO_CHAR(fecha::date, 'YYYY-MM-DD') AS fecha, ${cols.join(", ")}
       FROM actualizaciondatos WHERE ucp = $1 AND fecha >= $2 AND fecha <= $3`,
      [ucpNombre, desde, hasta],
    ),
    client.query(
      `SELECT TO_CHAR(fecha::date, 'YYYY-MM-DD') AS fecha FROM festivos WHERE ucp = $1 AND fecha >= $2 AND fecha <= $3`,
      [ucpNombre, desde, hasta],
    ),
  ]);

  const respaldoPorFecha = new Map(
    crudo.map((r) => [
      r.fecha.toISOString().slice(0, 10),
      cols.map((c) => Number(r[c]) * factorCorreccion),
    ]),
  );
  const realPorFecha = new Map(real.rows.map((r) => [r.fecha, cols.map((c) => Number(r[c]))]));
  const festivos = new Set(fest.rows.map((r) => r.fecha));

  return calcularAjustePorTipoDia({ respaldoPorFecha, realPorFecha, festivos, fechasObjetivo, dias });
}

async function resolverCodigoUcp(client, ucpNombre) {
  const res = await client.query("SELECT codigo FROM ucp WHERE aux2 = $1", [
    ucpNombre,
  ]);
  if (res.rowCount === 0) {
    throw new Error(`No se encontró el mercado "${ucpNombre}" en la tabla ucp (aux2)`);
  }
  return res.rows[0].codigo;
}

async function obtenerOCrearFuente(client) {
  const existe = await client.query(
    "SELECT codigo FROM ucp WHERE nombre = $1 AND codpadre = 0",
    [NOMBRE_FUENTE],
  );
  if (existe.rowCount > 0) return existe.rows[0].codigo;
  const creado = await client.query(
    "INSERT INTO ucp (nombre, codpadre, estado) VALUES ($1, 0, 1) RETURNING codigo",
    [NOMBRE_FUENTE],
  );
  return creado.rows[0].codigo;
}

async function crearTablaFlujoDatosHorarios(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS flujo_datos_horarios (
      id SERIAL PRIMARY KEY,
      id_flujo INTEGER NOT NULL REFERENCES flujo(id),
      fecha DATE NOT NULL,
      ${cols.map((c) => `${c} DOUBLE PRECISION`).join(",\n      ")},
      actualizado_en TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE (id_flujo, fecha)
    );
  `);
}

// ── 1. Ecuación de frontera (código + signo -> flujo/equivalencia_flujo) ────
export const importarEcuacion = async (rutaArchivo, ucpNombre, session) => {
  const client = createConectionPG(session);
  await client.connect();
  try {
    const codigoUcp = await resolverCodigoUcp(client, ucpNombre);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(rutaArchivo);
    const sheet = workbook.worksheets[0];

    const filas = [];
    sheet.eachRow((row) => {
      const codigo = row.getCell(4).value;
      const signo = row.getCell(5).value;
      if (typeof codigo === "string" && /^Frt\d+$/i.test(codigo.trim())) {
        filas.push({ codigo: codigo.trim(), signo: String(signo).trim() });
      }
    });
    if (filas.length === 0) {
      throw new Error(
        "No se encontraron filas con código de frontera (columna D, formato 'FrtNNNNN') en el archivo.",
      );
    }

    await client.query("BEGIN");
    const codigoFuente = await obtenerOCrearFuente(client);

    let flujosCreados = 0;
    let equivalenciasNuevas = 0;
    let equivalenciasActualizadas = 0;
    for (const fila of filas) {
      const signoValor = fila.signo === "+" ? 1 : fila.signo === "-" ? -1 : null;
      if (signoValor === null) continue;

      let flujoResult = await client.query(
        "SELECT id FROM flujo WHERE nombre = $1 AND codigo_fuente = $2",
        [fila.codigo, codigoFuente],
      );
      let idFlujo;
      if (flujoResult.rowCount > 0) {
        idFlujo = flujoResult.rows[0].id;
      } else {
        const nuevo = await client.query(
          "INSERT INTO flujo (nombre, codigo_fuente) VALUES ($1, $2) RETURNING id",
          [fila.codigo, codigoFuente],
        );
        idFlujo = nuevo.rows[0].id;
        flujosCreados++;
      }

      const upsert = await client.query(
        `INSERT INTO equivalencia_flujo (codigo_ucp, id_flujo, valor)
         VALUES ($1, $2, $3)
         ON CONFLICT (codigo_ucp, id_flujo) DO UPDATE SET valor = EXCLUDED.valor, estado = 1
         RETURNING (xmax = 0) AS insertado`,
        [codigoUcp, idFlujo, signoValor],
      );
      if (upsert.rows[0].insertado) equivalenciasNuevas++;
      else equivalenciasActualizadas++;
    }
    await client.query("COMMIT");
    invalidarCacheFactorCorreccion();

    return {
      codigoUcp,
      codigosLeidos: filas.length,
      flujosCreados,
      equivalenciasNuevas,
      equivalenciasActualizadas,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
};

// ── 2. Consumo horario por frontera -> flujo_datos_horarios ─────────────────
// Guarda en flujo_datos_horarios filas de consumo por frontera venidas de CUALQUIER origen (archivo de Excel o API de EPM).
// filas: [{ codImport, codExport, fechaISO: 'YYYY-MM-DD', periodo: 1..24, activaImport, activaExport }]
// Cada código (importación y exportación) que coincida con un flujo conocido guarda su hora; repetir un día reemplaza lo anterior.
// exigirCoincidencia: si ninguna fila coincide con un código conocido, falla (archivo equivocado) o, si es false, solo informa 0.
// Usa la conexión `client` ya abierta (no la abre ni la cierra).
export const guardarConsumoHorarioFilas = async (client, filas, { exigirCoincidencia = true } = {}) => {
  await crearTablaFlujoDatosHorarios(client);

  const flujosResult = await client.query("SELECT id, nombre FROM flujo");
  const flujoPorCodigo = new Map(
    flujosResult.rows.map((f) => [f.nombre.toUpperCase(), f.id]),
  );

  const acumulado = new Map();
  let filasUsadas = 0;

  for (const { codImport, codExport, fechaISO, periodo, activaImport, activaExport } of filas) {
    if (!fechaISO || !(periodo >= 1 && periodo <= 24)) continue;
    const registrar = (codigo, valor) => {
      if (!codigo) return;
      const idFlujo = flujoPorCodigo.get(String(codigo).trim().toUpperCase());
      if (!idFlujo) return;
      filasUsadas++;
      const clave = `${idFlujo}|${fechaISO}`;
      if (!acumulado.has(clave)) {
        acumulado.set(clave, { idFlujo, fecha: fechaISO, periodos: {} });
      }
      acumulado.get(clave).periodos[periodo] = Number(valor) || 0;
    };
    registrar(codImport, activaImport);
    registrar(codExport, activaExport);
  }

  if (acumulado.size === 0) {
    if (exigirCoincidencia) {
      throw new Error(
        "Ninguna fila del archivo de consumo coincidió con un código de frontera conocido — ¿importaste primero el archivo de ecuación para este mercado?",
      );
    }
    return { filasUsadas: 0, diasFlujoGuardados: 0, fechaMinima: null, fechaMaxima: null };
  }

  const insertQuery = `
    INSERT INTO flujo_datos_horarios (id_flujo, fecha, ${cols.join(", ")})
    VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(", ")})
    ON CONFLICT (id_flujo, fecha) DO UPDATE SET
      ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(", ")},
      actualizado_en = NOW();
  `;

  try {
    await client.query("BEGIN");
    let procesados = 0;
    for (const { idFlujo, fecha, periodos } of acumulado.values()) {
      const valores = [idFlujo, fecha, ...cols.map((_, i) => periodos[i + 1] ?? null)];
      await client.query(insertQuery, valores);
      procesados++;
    }
    await client.query("COMMIT");

    // Rango de fechas cubierto — para que el frontend pueda precargar el rango de "Traer datos actualizados".
    const fechas = Array.from(new Set(Array.from(acumulado.values()).map((v) => v.fecha))).sort();
    invalidarCacheFactorCorreccion();
    return {
      filasUsadas,
      diasFlujoGuardados: procesados,
      fechaMinima: fechas[0] ?? null,
      fechaMaxima: fechas[fechas.length - 1] ?? null,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }
};

export const importarConsumoHorario = async (rutaArchivo, session) => {
  const client = createConectionPG(session);
  await client.connect();
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(rutaArchivo);
    const sheet = workbook.worksheets[0];

    const filas = [];
    let filasLeidas = 0;

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      filasLeidas++;

      const fechaCell = row.getCell(4).value;
      const hora = row.getCell(5).value;
      if (!fechaCell || !hora) return;
      filas.push({
        codImport: row.getCell(2).value,
        codExport: row.getCell(3).value,
        fechaISO: fechaCell instanceof Date ? fechaCell.toISOString().slice(0, 10) : String(fechaCell).slice(0, 10),
        periodo: Number(hora),
        activaImport: row.getCell(6).value,
        activaExport: row.getCell(8).value,
      });
    });

    const resumen = await guardarConsumoHorarioFilas(client, filas);
    return {
      filasLeidas,
      filasUsadas: resumen.filasUsadas,
      diasFlujoGuardados: resumen.diasFlujoGuardados,
      fechaMinima: resumen.fechaMinima,
      fechaMaxima: resumen.fechaMaxima,
    };
  } finally {
    await client.end();
  }
};

// ── 3. Calcular (Σ signo × horario, kWh->MWh) y guardar en respaldo_frontera
// Guarda TODAS las fechas calculadas, sin importar si esa fecha ya tiene
// demanda real en `actualizaciondatos` — esta fuente es solo respaldo, vive
// en su propia tabla y nunca compite por la misma fila que la demanda
// oficial de otras fuentes (Loyal/SCADA/PrimeGrid). Pronóstico la usa como
// relleno de su histórico donde no haya demanda real (ver
// obtenerRespaldoGuardado, consumido desde pronosticos.service.js).
// fechaInicio/fechaFin (opcionales, 'YYYY-MM-DD') acotan qué fechas se
// calculan y guardan — sin ellas se comporta como antes (todo el rango
// disponible). Sirven para poder excluir a propósito los últimos días
// cuando llegan con muchos menos circuitos reportando de lo normal (el
// crudo de esos días sale artificialmente bajo, ver
// filtrarDiasConCoberturaSuficiente más arriba) sin tener que esperar a que
// se complete el reporte para no guardar un Respaldo mal escalado.
export const calcularYGuardar = async (
  ucpNombre,
  session,
  fechaInicio,
  fechaFin,
  ajusteOpts,
  // omitirIncompletos: la actualización automática no publica días a medias ni los que el usuario ocultó.
  // soloFechas (Set): guardar únicamente esas fechas.
  { omitirIncompletos = false, soloFechas = null } = {},
) => {
  const ajuste = normalizarAjusteError(ajusteOpts);
  const client = createConectionPG(session);
  await client.connect();
  try {
    const codigoUcp = await resolverCodigoUcp(client, ucpNombre);

    const condiciones = ["ef.codigo_ucp = $1", "ef.estado = 1"];
    const params = [codigoUcp];
    if (fechaInicio) {
      params.push(fechaInicio);
      condiciones.push(`fd.fecha >= $${params.length}`);
    }
    if (fechaFin) {
      params.push(fechaFin);
      condiciones.push(`fd.fecha <= $${params.length}`);
    }

    const calculo = await client.query(
      `
      SELECT
        fd.fecha,
        ${cols.map((c) => `SUM(ef.valor * fd.${c}) / 1000.0 AS ${c}`).join(",\n        ")}
      FROM equivalencia_flujo ef
      JOIN flujo_datos_horarios fd ON fd.id_flujo = ef.id_flujo
      WHERE ${condiciones.join(" AND ")}
      GROUP BY fd.fecha
      ORDER BY fd.fecha;
      `,
      params,
    );

    const { factor: factorCorreccion, diasUsados: diasUsadosCorreccion } =
      await obtenerFactorCorreccionRespaldo(client, codigoUcp, ucpNombre, session);

    let filas = calculo.rows.map((row) => ({
      fecha: row.fecha.toISOString().slice(0, 10),
      valores: cols.map((c) => Number(row[c]) * factorCorreccion),
    }));
    if (soloFechas) filas = filas.filter((f) => soloFechas.has(f.fecha));

    const diasOmitidos = [];
    if (omitirIncompletos && filas.length) {
      const completitud = await obtenerCompletitud(client, codigoUcp, ucpNombre, filas[0].fecha);
      filas = filas.filter((f) => {
        const d = completitud.get(f.fecha);
        if (!d || (!d.incompleto && !d.oculto)) return true;
        diasOmitidos.push({ fecha: f.fecha, circuitos: d.circuitos, referencia: d.referencia, incompleto: d.incompleto });
        return false;
      });
    }

    // Ajuste opcional encima del factor de corrección: error promedio (real vs respaldo) de los últimos N
    // días del mismo tipo de día, aplicado hora a hora antes de guardar.
    let resumenAjuste = { activo: false, dias: ajuste.dias };
    if (ajuste.activo) {
      const porFecha = await calcularAjusteError(
        client,
        codigoUcp,
        ucpNombre,
        filas.map((f) => f.fecha),
        ajuste.dias,
        factorCorreccion,
      );
      let sinReferencia = 0;
      let usoGeneral = 0;
      for (const f of filas) {
        const a = porFecha.get(f.fecha);
        if (!a) continue;
        f.valores = aplicarErrorPct(f.valores, a.errorPct);
        if (a.sinReferencia) sinReferencia++;
        else if (a.usoGeneral) usoGeneral++;
      }
      resumenAjuste = {
        activo: true,
        dias: ajuste.dias,
        diasSinReferencia: sinReferencia,
        diasConPromedioGeneral: usoGeneral,
      };
    }

    await client.query("BEGIN");
    await guardarRespaldoFrontera(client, ucpNombre, filas, factorCorreccion);
    if (filas.length) {
      // Lo que se guarda deja de estar oculto (decisión nueva del usuario o día que ya llegó completo).
      await crearTablaDiasOcultos(client);
      await client.query("DELETE FROM respaldo_dias_ocultos WHERE ucp = $1 AND fecha = ANY($2::date[])", [
        ucpNombre,
        filas.map((f) => f.fecha),
      ]);
    }
    await client.query("COMMIT");

    return {
      diasCalculados: calculo.rowCount,
      diasGuardados: filas.length,
      diasOmitidos,
      factorCorreccion,
      diasUsadosCorreccion,
      ajusteError: resumenAjuste,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
};

// ── 3b. Calcular SIN guardar, para una fuente "DA API EPM" ──────────────────
// A diferencia de calcularYGuardar, esto NO escribe en actualizaciondatos —
// solo devuelve todos los días desde fechaInicio en adelante para los que
// haya consumo de frontera configurado (sin límite superior: si el archivo
// que disparó esto llega hasta el día 15 pero hay frontera calculable hasta
// el 17, igual se devuelve hasta el 17). Por cada día: si ya existe dato de
// otra fuente en actualizaciondatos se devuelve ESE valor real
// (esRespaldo=false, nunca se recalcula ni se pisa); si no existe, se
// devuelve el valor calculado por ecuación de frontera (esRespaldo=true). La
// escritura real a la DB sigue a cargo del flujo normal de "Guardar" que ya
// usan todas las fuentes en Actualización de datos.
export const calcularRespaldoSinGuardar = async (
  ucpNombre,
  fechaInicio,
  session,
  ajusteOpts,
) => {
  const ajuste = normalizarAjusteError(ajusteOpts);
  const client = createConectionPG(session);
  await client.connect();
  try {
    const codigoUcp = await resolverCodigoUcp(client, ucpNombre);

    // Sin /1000 acá: esto queda en kWh crudo (igual que el archivo de
    // consumo). La conversión a MWh la hace el frontend con la "Escala"
    // configurada en la fuente "DA API EPM" (Configuración > Fuentes), NO
    // acá — así queda centralizada en el mismo mecanismo que ya usa el
    // resto de fuentes, en vez de un /1000 fijo en el backend. Ver
    // calcularYGuardar más abajo: ese SÍ mantiene el /1000 porque inserta
    // directo a la DB sin pasar por el frontend.
    const calculo = await client.query(
      `
      SELECT
        fd.fecha,
        COUNT(*) AS filas,
        ${cols.map((c) => `SUM(ef.valor * fd.${c}) AS ${c}`).join(",\n        ")}
      FROM equivalencia_flujo ef
      JOIN flujo_datos_horarios fd ON fd.id_flujo = ef.id_flujo
      WHERE ef.codigo_ucp = $1 AND ef.estado = 1
        AND fd.fecha >= $2
      GROUP BY fd.fecha
      ORDER BY fd.fecha;
      `,
      [codigoUcp, fechaInicio],
    );

    const { factor: factorCorreccion, diasUsados: diasUsadosCorreccion } =
      await obtenerFactorCorreccionRespaldo(client, codigoUcp, ucpNombre, session);

    // Con el ajuste activo, cada día trae además `ajusteErrorPct` (24 valores, en %): el frontend lo aplica
    // sobre su propia escala para mostrar la línea ajustada antes de guardar — el % no depende de la escala.
    const ajustePorFecha = ajuste.activo
      ? await calcularAjusteError(
          client,
          codigoUcp,
          ucpNombre,
          calculo.rows.map((r) => r.fecha.toISOString().slice(0, 10)),
          ajuste.dias,
          factorCorreccion,
        )
      : new Map();

    // Respaldo ya GUARDADO (respaldo_frontera, en MWh, con el ajuste por error si se guardó con él): Pronósticos
    // dibuja su línea de Respaldo con esto para que muestre exactamente lo confirmado con "Actualizar Respaldo".
    await crearTablaRespaldoFrontera(client);
    const guardadosRes = await client.query(
      `SELECT fecha, ${cols.join(", ")} FROM respaldo_frontera WHERE ucp = $1 AND fecha >= $2`,
      [ucpNombre, fechaInicio],
    );
    const guardadoPorFecha = new Map(
      guardadosRes.rows.map((r) => [r.fecha.toISOString().slice(0, 10), cols.map((c) => Number(r[c]))]),
    );

    const completitud = await obtenerCompletitud(client, codigoUcp, ucpNombre, fechaInicio);
    const dias = [];
    let diasReales = 0;
    let diasRespaldo = 0;
    for (const row of calculo.rows) {
      const fechaISO = row.fecha.toISOString().slice(0, 10);
      const existente = await client.query(
        `SELECT ${cols.join(", ")} FROM actualizaciondatos WHERE ucp = $1 AND fecha = $2`,
        [ucpNombre, fechaISO],
      );
      // El valor recién calculado por ecuación de frontera va siempre en
      // periodosCalculados, exista o no ya un dato real guardado — así el
      // frontend puede mostrarlo como serie de comparación aunque ese día
      // ya tenga demanda oficial (que sigue siendo la fuente de verdad en
      // `periodos`, sin tocar). Ya corregido por el sesgo vs Pronóstico.
      const periodosCalculados = cols.map(
        (c) => Number(row[c]) * factorCorreccion,
      );
      // Cobertura del día frente a lo habitual (ver respaldoCompletitud.js).
      const cobertura = completitud.get(fechaISO);
      const coberturaBaja = !!cobertura?.incompleto;

      const infoAjuste = ajustePorFecha.get(fechaISO);
      const guardado = guardadoPorFecha.get(fechaISO);
      // Con el ajuste activo, el respaldo que se ofrece para rellenar (`periodos` de los días sin dato real) ya
      // sale ajustado; `periodosCalculados` queda sin ajustar y el % viaja aparte para la línea de comparación.
      const periodosRespaldo =
        infoAjuste && !infoAjuste.sinReferencia
          ? aplicarErrorPct(periodosCalculados, infoAjuste.errorPct)
          : periodosCalculados;
      const extraAjuste = infoAjuste
        ? {
            ajusteErrorPct: infoAjuste.errorPct,
            ajusteDiasUsados: infoAjuste.diasUsados,
            ajusteTipoDia: infoAjuste.tipo,
            ajusteUsoGeneral: infoAjuste.usoGeneral,
            ajusteSinReferencia: infoAjuste.sinReferencia,
          }
        : {};
      if (guardado) extraAjuste.periodosGuardados = guardado;
      // No se dibuja ni se usa para rellenar: llegó a medias (o el usuario lo ocultó) y no se ha publicado.
      if (!guardado && (cobertura?.incompleto || cobertura?.oculto)) extraAjuste.sinPublicar = true;

      if (existente.rowCount > 0) {
        // Ya había fila en actualizaciondatos — el respaldo ya no se guarda
        // ahí (vive en respaldo_frontera, tabla aparte), así que cualquier
        // fila encontrada acá es siempre demanda real de otra fuente.
        diasReales++;
        dias.push({
          fecha: fechaISO,
          periodos: cols.map((c) => Number(existente.rows[0][c])),
          esRespaldo: false,
          periodosCalculados,
          coberturaBaja,
          ...extraAjuste,
        });
      } else {
        diasRespaldo++;
        dias.push({
          fecha: fechaISO,
          periodos: periodosRespaldo,
          esRespaldo: true,
          periodosCalculados,
          coberturaBaja,
          ...extraAjuste,
        });
      }
    }

    return {
      success: true,
      diasReales,
      diasRespaldo,
      dias,
      factorCorreccion,
      diasUsadosCorreccion,
      ajusteError: { activo: ajuste.activo, dias: ajuste.dias },
    };
  } catch (err) {
    Logger.error(colors.red("Error calcularRespaldoSinGuardar"), err);
    return { success: false, message: err.message };
  } finally {
    await client.end();
  }
};

// ── Orquestador: importa ecuación (opcional) + consumo ───────────────────────
// rutaEcuacion es opcional — el archivo de ecuación (códigos Frt + signo)
// casi no cambia entre cargas; si ya se subió antes para este mercado, no
// hace falta volver a subirlo cada vez que llega un archivo de consumo
// nuevo. Si no hay ecuación configurada aún, importarConsumoHorario lo
// detecta solo (0 códigos coinciden) y lanza un mensaje claro.
//
// A propósito NO llama a calcularYGuardar: cargar el archivo solo deja el
// consumo horario listo (en flujo_datos_horarios) para que el usuario vea
// la línea de Respaldo calculada (vista previa, vía calcularRespaldoSinGuardar)
// y decida guardarla con el botón "Actualizar Respaldo" — mismo patrón de
// "cargar -> previsualizar -> confirmar" que ya usan PrimeGrid/Loyal, en vez
// de guardar en actualizaciondatos de una al subir el archivo.
export const procesarEcuacionYConsumo = async (
  rutaEcuacion,
  rutaConsumo,
  ucpNombre,
  session,
) => {
  try {
    const ecuacion = rutaEcuacion
      ? await importarEcuacion(rutaEcuacion, ucpNombre, session)
      : null;
    const consumo = await importarConsumoHorario(rutaConsumo, session);
    return { success: true, ecuacion, consumo };
  } catch (error) {
    Logger.error(colors.red("Error procesarEcuacionYConsumo"), error);
    return { success: false, message: error.message };
  }
};

// ── Guardar solo la ecuación (códigos Frt + signo), sin consumo ─────────────
// Para el panel "Ecuación frontera (opcional)": configurarla una vez por
// mercado, sin necesidad de subir también un archivo de consumo horario.
export const guardarSoloEcuacion = async (rutaEcuacion, ucpNombre, session) => {
  try {
    const ecuacion = await importarEcuacion(rutaEcuacion, ucpNombre, session);
    return { success: true, ecuacion };
  } catch (error) {
    Logger.error(colors.red("Error guardarSoloEcuacion"), error);
    return { success: false, message: error.message };
  }
};

// ── Guardar solo el Respaldo (recalcula y guarda contra lo que YA esté en
// flujo_datos_horarios/equivalencia_flujo) — sin subir ningún archivo. Para
// re-guardar después de ajustar algo, o simplemente persistir lo que ya se
// venía viendo en "Traer datos actualizados".
export const guardarSoloRespaldo = async (
  ucpNombre,
  session,
  fechaInicio,
  fechaFin,
  ajusteOpts,
) => {
  try {
    const calculo = await calcularYGuardar(
      ucpNombre,
      session,
      fechaInicio,
      fechaFin,
      ajusteOpts,
    );
    return { success: true, calculo };
  } catch (error) {
    Logger.error(colors.red("Error guardarSoloRespaldo"), error);
    return { success: false, message: error.message };
  }
};

// ── Estado de los últimos días y «publicar hasta» ───────────────────────────
// Lo que alimenta el aviso: qué días recientes llegaron incompletos y hasta dónde está publicada la línea.
async function leerEstado(client, codigoUcp, ucpNombre, session) {
  const ultimo = await client.query(
    `SELECT to_char(MAX(fd.fecha), 'YYYY-MM-DD') AS fecha
       FROM equivalencia_flujo ef JOIN flujo_datos_horarios fd ON fd.id_flujo = ef.id_flujo
      WHERE ef.codigo_ucp = $1 AND ef.estado = 1`,
    [codigoUcp],
  );
  const ultimaConDatos = ultimo.rows[0]?.fecha;
  if (!ultimaConDatos) return { ultimaConDatos: null, publicadoHasta: null, dias: [] };

  const desde = restarDiasISO(ultimaConDatos, DIAS_RECIENTES_AVISO - 1);
  const completitud = await obtenerCompletitud(client, codigoUcp, ucpNombre, desde);
  await crearTablaRespaldoFrontera(client);
  const guardados = await client.query(
    `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, ${cols.join(" + ")} AS total
       FROM respaldo_frontera WHERE ucp = $1 AND fecha >= $2 ORDER BY fecha`,
    [ucpNombre, desde],
  );
  const publicados = new Map(guardados.rows.map((r) => [r.fecha, Number(r.total)]));

  // Energía diaria (MWh) para la gráfica: lo publicado tal cual; lo demás, como quedaría si se publica.
  const calculados = new Map();
  if ([...completitud.keys()].some((f) => f >= desde && !publicados.has(f))) {
    const { factor } = await obtenerFactorCorreccionRespaldo(client, codigoUcp, ucpNombre, session);
    const crudo = await client.query(
      `SELECT to_char(fd.fecha, 'YYYY-MM-DD') AS fecha, SUM(ef.valor * (${cols.map((c) => `fd.${c}`).join(" + ")})) / 1000.0 AS total
         FROM equivalencia_flujo ef JOIN flujo_datos_horarios fd ON fd.id_flujo = ef.id_flujo
        WHERE ef.codigo_ucp = $1 AND ef.estado = 1 AND fd.fecha >= $2
        GROUP BY fd.fecha`,
      [codigoUcp, desde],
    );
    for (const r of crudo.rows) calculados.set(r.fecha, Number(r.total) * factor);
  }
  const dias = [...completitud.entries()]
    .filter(([fecha]) => fecha >= desde)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, d]) => ({
      fecha,
      circuitos: d.circuitos,
      referencia: d.referencia,
      incompleto: d.incompleto,
      oculto: !!d.oculto,
      publicado: publicados.has(fecha),
      mwh: publicados.get(fecha) ?? calculados.get(fecha) ?? 0,
    }));
  return { ultimaConDatos, publicadoHasta: guardados.rows.at(-1)?.fecha ?? null, dias };
}

export const obtenerEstadoRespaldo = async (ucpNombre, session) => {
  const client = createConectionPG(session);
  await client.connect();
  try {
    const codigoUcp = await resolverCodigoUcp(client, ucpNombre);
    return { success: true, ...(await leerEstado(client, codigoUcp, ucpNombre, session)) };
  } catch (error) {
    Logger.error(colors.red("Error obtenerEstadoRespaldo"), error);
    return { success: false, message: error.message };
  } finally {
    await client.end();
  }
};

// El usuario decide hasta qué fecha se muestra la línea: se publican los días recientes hasta `fechaHasta`
// (aunque estén incompletos, es su decisión) y los posteriores se quitan y quedan ocultos.
export const publicarRespaldoHasta = async (ucpNombre, fechaHasta, session, ajusteOpts) => {
  const client = createConectionPG(session);
  try {
    await client.connect();
    const codigoUcp = await resolverCodigoUcp(client, ucpNombre);
    const { dias } = await leerEstado(client, codigoUcp, ucpNombre, session);
    if (!dias.some((d) => d.fecha === fechaHasta)) {
      return { success: false, message: "Elija una de las fechas recientes con consumos cargados." };
    }

    const porPublicar = dias.filter((d) => d.fecha <= fechaHasta && !d.publicado).map((d) => d.fecha);
    let diasPublicados = 0;
    if (porPublicar.length) {
      // Mismo ajuste por error que la actualización automática, salvo que se indique otro.
      let ajuste = ajusteOpts;
      if (ajuste?.ajusteError === undefined) {
        const config = await obtenerConfigInterna(session).catch(() => null);
        ajuste = { ajusteError: config?.ajusteError, ajusteDias: config?.ajusteDias };
      }
      const r = await calcularYGuardar(ucpNombre, session, porPublicar[0], fechaHasta, ajuste, {
        soloFechas: new Set(porPublicar),
      });
      diasPublicados = r.diasGuardados;
    }

    const posteriores = dias.filter((d) => d.fecha > fechaHasta);
    await client.query("BEGIN");
    const quitados = await client.query("DELETE FROM respaldo_frontera WHERE ucp = $1 AND fecha > $2", [ucpNombre, fechaHasta]);
    for (const d of posteriores) {
      await client.query(
        `INSERT INTO respaldo_dias_ocultos (ucp, fecha, circuitos, actualizado_en) VALUES ($1, $2, $3, NOW())
         ON CONFLICT (ucp, fecha) DO UPDATE SET circuitos = EXCLUDED.circuitos, actualizado_en = NOW()`,
        [ucpNombre, d.fecha, d.circuitos],
      );
    }
    await client.query("COMMIT");
    return { success: true, fechaHasta, diasPublicados, diasQuitados: quitados.rowCount };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    Logger.error(colors.red("Error publicarRespaldoHasta"), error);
    return { success: false, message: error.message };
  } finally {
    await client.end();
  }
};

/** Respaldo ya publicado (respaldo_frontera, en MWh) de un rango: Pronósticos lo carga como histórico seleccionable. */
export const listarRespaldoGuardado = async (ucpNombre, fechaInicio, fechaFin, session) => {
  try {
    const rows = await obtenerRespaldoGuardado(session, ucpNombre, fechaInicio, fechaFin);
    return { success: true, dias: rows.map(filaRespaldoADia) };
  } catch (error) {
    Logger.error(colors.red("Error listarRespaldoGuardado"), error);
    return { success: false, message: error.message };
  }
};

/** Mercados con ecuación de frontera configurada (nombre tal como lo usa el respaldo: ucp.aux2). */
export const obtenerMercadosConEcuacion = async (session) => {
  const client = createConectionPG(session);
  try {
    await client.connect();
    const { rows } = await client.query(
      `SELECT DISTINCT u.aux2 AS nombre FROM equivalencia_flujo ef JOIN ucp u ON u.codigo = ef.codigo_ucp
        WHERE ef.estado = 1 AND u.aux2 IS NOT NULL AND u.aux2 <> '' ORDER BY 1`,
    );
    return { success: true, mercados: rows.map((r) => r.nombre) };
  } catch (error) {
    Logger.error(colors.red("Error obtenerMercadosConEcuacion"), error);
    return { success: false, message: error.message };
  } finally {
    await client.end();
  }
};
