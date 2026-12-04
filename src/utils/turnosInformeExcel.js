// Dibuja el Informe diario de operación (Excel) a partir de datos ya preparados. Sin base de datos: se prueba en turnosInformeExcel.test.js.
// Formato tomado del informe del original: título, un bloque por tipo de tarea (con tablas por región o sección donde aplica)
// y, al final, quién entrega y quién recibe el turno con su firma.
import ExcelJS from "exceljs";

const COLUMNAS = 8;
const ANCHOS = [26, 26, 22, 22, 19, 19, 17, 55];
const VERDE_OSCURO = "FF00703D";
const VERDE_CLARO = "FFE7F5EE";
const GRIS = "FFF2F2F2";
/** Fondo de las tareas ya finalizadas que se incluyen solo como constancia del turno (trazabilidad). */
export const FONDO_CONSTANCIA = "FFD6F0DF";
const BORDE = { style: "thin", color: { argb: "FFBFBFBF" } };
const BORDES = { top: BORDE, left: BORDE, bottom: BORDE, right: BORDE };
const FORMATO_FECHA = "dd/mm/yyyy hh:mm";

/** "2026-11-20T10:00:00" (hora local de Colombia, sin zona) -> Date en UTC con esos mismos números: Excel muestra la hora tal cual. */
export const fechaParaExcel = (texto) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(texto ?? ""));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0))) : null;
};

const extensionDeImagen = (buf) => {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpeg";
  return null;
};

const rellenar = (celda, argb) => {
  celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
};

/** Una fila de texto que ocupa todo el ancho. */
const filaCompleta = (hoja, texto, { negrita = true, tamano = 11, color, fondo, alto, alineacion = "left", cursiva = false } = {}) => {
  const fila = hoja.addRow([texto]);
  hoja.mergeCells(fila.number, 1, fila.number, COLUMNAS);
  const c = fila.getCell(1);
  c.font = { bold: negrita, italic: cursiva, size: tamano, color: color ? { argb: color } : undefined };
  c.alignment = { vertical: "middle", horizontal: alineacion, wrapText: true };
  if (fondo) rellenar(c, fondo);
  if (alto) fila.height = alto;
  return fila;
};

/**
 * Tabla: cabeceras y filas. La última columna se extiende hasta el borde para que las observaciones tengan espacio.
 * Una fila puede ser un arreglo de valores o { valores, constancia: true }: las de constancia salen con fondo verde claro.
 */
const tabla = (hoja, cabeceras, filas) => {
  const n = cabeceras.length;
  const dibujar = (valores, esCabecera, constancia = false) => {
    const fila = hoja.addRow(valores);
    if (n < COLUMNAS) hoja.mergeCells(fila.number, n, fila.number, COLUMNAS);
    for (let col = 1; col <= COLUMNAS; col++) {
      const c = fila.getCell(col);
      c.border = BORDES;
      c.alignment = { vertical: "top", horizontal: "left", wrapText: true };
      if (esCabecera) {
        c.font = { bold: true };
        rellenar(c, GRIS);
      } else {
        if (c.value instanceof Date) c.numFmt = FORMATO_FECHA;
        if (constancia) rellenar(c, FONDO_CONSTANCIA);
      }
    }
    return fila;
  };
  dibujar(cabeceras, true);
  if (filas.length === 0) {
    const fila = hoja.addRow(["SIN REGISTROS."]);
    hoja.mergeCells(fila.number, 1, fila.number, COLUMNAS);
    fila.getCell(1).font = { italic: true, color: { argb: "FF797777" } };
    return;
  }
  for (const f of filas) {
    if (Array.isArray(f)) dibujar(f, false);
    else dibujar(f.valores, false, f.constancia === true);
  }
};

/**
 * datos: {
 *   titulo, meta (texto de una línea bajo el título),
 *   secciones: [{ bloque, subtitulo?, tablas: [{ titulo?, cabeceras: string[], filas: ((string|number|Date|null)[] | { valores, constancia })[] }] }],
 *   constancias (opcional): cuántas filas van como constancia; si hay, se agrega una leyenda bajo el título,
 *   entrega: { nombre, firma (Buffer|null) }, recibe: { nombre, firma }
 * }
 * Devuelve un Buffer .xlsx.
 */
export const construirInformeExcel = async (datos) => {
  const libro = new ExcelJS.Workbook();
  libro.creator = "SphaerAI";
  libro.created = new Date();
  const hoja = libro.addWorksheet("Informe diario", {
    pageSetup: { paperSize: 1, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    views: [{ showGridLines: false }],
  });
  hoja.columns = ANCHOS.map((width) => ({ width }));

  filaCompleta(hoja, datos.titulo, { tamano: 16, color: "FFFFFFFF", fondo: VERDE_OSCURO, alto: 30, alineacion: "center" });
  if (datos.meta) filaCompleta(hoja, datos.meta, { negrita: false, tamano: 10, alineacion: "center", color: "FF555555" });
  if (datos.constancias > 0) {
    filaCompleta(hoja, "Las filas con fondo verde claro son tareas ya finalizadas durante el turno: se incluyen solo como constancia y trazabilidad, no quedan pendientes.", {
      negrita: false, tamano: 9, cursiva: true, alineacion: "center", color: "FF1F5132", fondo: FONDO_CONSTANCIA,
    });
  }
  hoja.addRow([]);

  let bloqueActual = null;
  for (const s of datos.secciones) {
    if (s.bloque !== bloqueActual) {
      if (bloqueActual !== null) hoja.addRow([]);
      filaCompleta(hoja, s.bloque, { tamano: 12, fondo: VERDE_CLARO, color: VERDE_OSCURO, alto: 22 });
      bloqueActual = s.bloque;
    }
    if (s.subtitulo) {
      hoja.addRow([]);
      filaCompleta(hoja, s.subtitulo, { tamano: 11 });
    }
    for (const t of s.tablas) {
      hoja.addRow([]);
      if (t.titulo) filaCompleta(hoja, t.titulo, { tamano: 10, cursiva: true });
      tabla(hoja, t.cabeceras, t.filas);
    }
  }

  // Pie: quién entrega y quién recibe el turno, con su firma.
  hoja.addRow([]);
  hoja.addRow([]);
  const personas = [
    { etiqueta: "ENTREGA EL TURNO", persona: datos.entrega, desde: 1, hasta: 4 },
    { etiqueta: "RECIBE EL TURNO", persona: datos.recibe, desde: 5, hasta: 8 },
  ];
  const filaEtiqueta = hoja.addRow([]);
  const filaFirma = hoja.addRow([]);
  const filaNombre = hoja.addRow([]);
  filaFirma.height = 60;
  for (const p of personas) {
    hoja.mergeCells(filaEtiqueta.number, p.desde, filaEtiqueta.number, p.hasta);
    hoja.mergeCells(filaFirma.number, p.desde, filaFirma.number, p.hasta);
    hoja.mergeCells(filaNombre.number, p.desde, filaNombre.number, p.hasta);
    const e = filaEtiqueta.getCell(p.desde);
    e.value = p.etiqueta;
    e.font = { bold: true };
    e.alignment = { horizontal: "center" };
    const n = filaNombre.getCell(p.desde);
    n.value = p.persona?.nombre || "";
    n.alignment = { horizontal: "center" };
    n.border = { top: { style: "thin" } };
    const ext = extensionDeImagen(p.persona?.firma);
    if (ext) {
      const id = libro.addImage({ buffer: p.persona.firma, extension: ext });
      hoja.addImage(id, { tl: { col: p.desde - 1 + 0.9, row: filaFirma.number - 1 + 0.1 }, ext: { width: 160, height: 56 } });
    }
  }

  return Buffer.from(await libro.xlsx.writeBuffer());
};
