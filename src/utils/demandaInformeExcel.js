// Excel de una sesión de Demanda pronóstico (proyección mensual) para Descargas. Sin BD ni disco: se prueba en tests/demanda.sesiones.test.js.
import ExcelJS from "exceljs";

const VERDE_OSCURO = "FF00703D";
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const A_GWH = 1_000_000;

const valido = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const mesDe = (fecha) => /^(\d{4})-(\d{2})/.exec(String(fecha ?? ""));

/** Nombre de archivo seguro: DP_{nombre}_v{version}.xlsx */
export const nombreArchivoSesion = ({ nombre, version }) => {
  const limpio = String(nombre ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, 80);
  return `DP_${limpio || "sesion"}_v${Number(version) || 0}.xlsx`;
};

const cabecera = (fila) =>
  fila.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_OSCURO } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });

/**
 * Valores por mes ("YYYY-MM" -> Wh): el histórico real y, encima, el pronóstico de la sesión.
 * @param {{year:number|string, month:number|string, value:number|string}[]} historico
 * @param {{fecha:string, valor:number}[]} filas
 */
export const valoresPorMes = (historico, filas) => {
  const mapa = new Map();
  for (const h of historico ?? []) {
    const v = Number(h.value);
    if (valido(v)) mapa.set(`${h.year}-${String(h.month).padStart(2, "0")}`, v);
  }
  for (const f of filas ?? []) {
    const m = mesDe(f.fecha);
    if (m && valido(f.valor)) mapa.set(`${m[1]}-${m[2]}`, f.valor);
  }
  return mapa;
};

const variacion = (actual, base) => (valido(base) ? actual / base - 1 : null);

/** Variación de cada mes de la sesión frente al mes anterior y al mismo mes del año anterior (fracción, p. ej. 0.05 = +5 %). */
export const variacionesDeFilas = (filas, mapa) =>
  (filas ?? []).map((f) => {
    const m = mesDe(f.fecha);
    if (!m || !valido(f.valor)) return { ...f, vsMesAnterior: null, vsAnioAnterior: null };
    const anio = Number(m[1]);
    const mes = Number(m[2]);
    const previo = mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, "0")}`;
    return {
      ...f,
      vsMesAnterior: variacion(f.valor, mapa.get(previo)),
      vsAnioAnterior: variacion(f.valor, mapa.get(`${anio - 1}-${m[2]}`)),
    };
  });

const fechaCorta = (v) => (v ? String(v).slice(0, 10) : "");

/**
 * @param {{nombre:string, version:number, modelo?:string, inicio?:string, fin?:string, usuario?:string, creado?:string, observacion?:string}} meta
 * @param {{fecha:string, valor:number, tipo?:string}[]} filas pronóstico mensual (valores en Wh)
 * @param {{year:number|string, month:number|string, value:number|string}[]} historico demanda real mensual
 */
export function construirLibro(meta, filas, historico = []) {
  const libro = new ExcelJS.Workbook();
  libro.creator = "SphaerAI";
  const mapa = valoresPorMes(historico, filas);
  const detalle = variacionesDeFilas(filas, mapa);

  // Resumen
  const resumen = libro.addWorksheet("Resumen");
  resumen.columns = [{ width: 26 }, { width: 46 }];
  [
    ["Sesión", meta?.nombre ?? ""],
    ["Versión", meta?.version ?? ""],
    ["Modelo", meta?.modelo ?? ""],
    ["Inicio del pronóstico", fechaCorta(meta?.inicio)],
    ["Fin del pronóstico", fechaCorta(meta?.fin)],
    ["Guardada por", meta?.usuario ?? ""],
    ["Fecha de guardado", fechaCorta(meta?.creado)],
    ["Observación", meta?.observacion ?? ""],
    ["Unidad", "GWh"],
  ].forEach((f) => (resumen.addRow(f).getCell(1).font = { bold: true }));

  // Mensual: año x mes (GWh) con total y crecimiento anual
  const mensual = libro.addWorksheet("Mensual (GWh)");
  mensual.addRow(["Año", ...MESES, "Total", "Crec. vs año anterior"]);
  cabecera(mensual.lastRow);
  const anios = [...new Set(detalle.map((f) => mesDe(f.fecha)?.[1]).filter(Boolean))].sort();
  const totalAnio = (anio) => {
    let total = 0;
    let n = 0;
    for (let m = 1; m <= 12; m++) {
      const v = mapa.get(`${anio}-${String(m).padStart(2, "0")}`);
      if (valido(v)) {
        total += v;
        n++;
      }
    }
    return n === 12 ? total : null; // solo años completos
  };
  for (const anio of anios) {
    const valores = Array.from({ length: 12 }, (_, i) => {
      const v = mapa.get(`${anio}-${String(i + 1).padStart(2, "0")}`);
      return valido(v) ? +(v / A_GWH).toFixed(3) : null;
    });
    const total = totalAnio(anio);
    const previo = totalAnio(Number(anio) - 1);
    const fila = mensual.addRow([
      Number(anio),
      ...valores,
      total === null ? null : +(total / A_GWH).toFixed(3),
      total !== null && valido(previo) ? total / previo - 1 : null,
    ]);
    fila.getCell(15).numFmt = "0.0%";
    for (let c = 2; c <= 14; c++) fila.getCell(c).numFmt = "#,##0.0";
  }
  mensual.columns.forEach((c, i) => (c.width = i === 0 ? 8 : i === 14 ? 22 : 11));

  // Pronóstico: una fila por mes con sus variaciones
  const hoja = libro.addWorksheet("Pronóstico");
  hoja.addRow(["Mes", "Demanda (GWh)", "Tipo de clima", "vs mes anterior", "vs mismo mes año anterior"]);
  cabecera(hoja.lastRow);
  for (const f of detalle) {
    const m = mesDe(f.fecha);
    const fila = hoja.addRow([
      m ? `${MESES[Number(m[2]) - 1]} ${m[1]}` : String(f.fecha ?? ""),
      valido(f.valor) ? +(f.valor / A_GWH).toFixed(3) : null,
      f.tipo ?? "",
      f.vsMesAnterior,
      f.vsAnioAnterior,
    ]);
    fila.getCell(2).numFmt = "#,##0.0";
    fila.getCell(4).numFmt = "+0.0%;-0.0%";
    fila.getCell(5).numFmt = "+0.0%;-0.0%";
  }
  hoja.columns = [{ width: 12 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 26 }];
  hoja.views = [{ state: "frozen", ySplit: 1 }];
  return libro;
}
