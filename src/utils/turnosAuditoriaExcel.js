// Exportación a Excel de la Auditoría COR (lo filtrado). Devuelve un Buffer .xlsx.
import ExcelJS from "exceljs";
import { lineaDeCambio } from "./turnosAuditoria.js";

const COLUMNAS = [
  ["Fecha y hora (Colombia)", 20],
  ["Persona", 28],
  ["Rol", 20],
  ["Acción", 38],
  ["Módulo", 26],
  ["Registro o entrega", 24],
  ["Detalle", 90],
];
const MAX_CELDA = 32000; // Excel admite 32.767 caracteres por celda

/**
 * Lo que escribieron las personas no puede convertirse en una fórmula, ni aquí ni si el archivo se vuelve a guardar como CSV:
 * un texto que empieza como fórmula se antecede con un apóstrofo.
 */
export const textoSeguro = (v) => {
  const t = String(v ?? "").slice(0, MAX_CELDA);
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
};

/** Excel no guarda zona horaria: se entrega la hora de reloj de Colombia (UTC-5 todo el año). */
const horaDeColombia = (instante) => new Date(new Date(instante).getTime() - 5 * 3600_000);

/** datos: { filas (de construirFila), total (con los filtros, sin tope), filtros (texto), generado (texto) } */
export const construirAuditoriaExcel = async ({ filas, total, filtros, generado }) => {
  const libro = new ExcelJS.Workbook();
  libro.creator = "SphaerAI";
  libro.created = new Date();
  const hoja = libro.addWorksheet("Auditoría COR", { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  hoja.columns = COLUMNAS.map(([, width]) => ({ width }));

  const nota = (texto, font) => {
    const fila = hoja.addRow([textoSeguro(texto)]);
    hoja.mergeCells(fila.number, 1, fila.number, COLUMNAS.length);
    fila.getCell(1).font = font;
  };
  nota("Auditoría COR · Entrega de turnos", { bold: true, size: 14 });
  nota(`Generado el ${generado}. ${filtros}`, { size: 10 });
  if (total > filas.length) {
    nota(`ATENCIÓN: hay ${total} acciones con estos filtros y este archivo trae solo las ${filas.length} más recientes. Acota las fechas para exportar el resto.`, { bold: true, color: { argb: "FFA12020" } });
  }

  const cabecera = hoja.addRow(COLUMNAS.map(([t]) => t));
  cabecera.eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7E6E6" } };
  });
  hoja.views = [{ state: "frozen", ySplit: cabecera.number }];
  hoja.autoFilter = { from: { row: cabecera.number, column: 1 }, to: { row: cabecera.number, column: COLUMNAS.length } };

  for (const f of filas) {
    const detalle = [f.resumen, ...f.cambios.map(lineaDeCambio)].filter(Boolean).join("\n");
    const fila = hoja.addRow([
      horaDeColombia(f.fecha),
      ...[f.usuario?.nombre ?? "—", f.rol ?? "—", f.accion_nombre, f.modulo_nombre, f.referencia?.texto ?? "", detalle].map(textoSeguro),
    ]);
    fila.getCell(1).numFmt = "dd/mm/yyyy hh:mm";
    fila.alignment = { vertical: "top", wrapText: true };
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
};
