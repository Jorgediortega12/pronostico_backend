// Dibuja el Informe diario de operación (Excel) a partir de datos ya preparados. Sin base de datos: se prueba en turnosInformeExcel.test.js.
// La versión PDF (turnosInformePdf.js) recibe los mismos datos y toma de aquí anchos, colores y textos fijos para no divergir.
// Formato tomado del informe del original: título, un bloque por tipo de tarea (con tablas por región o sección donde aplica)
// y, al final, quién entrega y quién recibe el turno con su firma.
import ExcelJS from "exceljs";

const COLUMNAS = 8;
export const ANCHOS = [26, 26, 22, 22, 19, 19, 17, 55];
export const VERDE_OSCURO = "FF00703D";
export const VERDE_CLARO = "FFE7F5EE";
export const GRIS = "FFF2F2F2";
/** Fondo de las tareas ya finalizadas que se incluyen solo como constancia del turno (trazabilidad). */
export const FONDO_CONSTANCIA = "FFD6F0DF";
export const COLOR_BORDE = "FFBFBFBF";
export const LEYENDA_CONSTANCIA = "Las filas con fondo verde claro son tareas ya finalizadas durante el turno: se incluyen solo como constancia y trazabilidad, no quedan pendientes.";
export const SIN_REGISTROS = "SIN REGISTROS.";
export const ETIQUETA_ENTREGA = "ENTREGA EL TURNO";
export const ETIQUETA_RECIBE = "RECIBE EL TURNO";
const BORDE = { style: "thin", color: { argb: COLOR_BORDE } };
const BORDES = { top: BORDE, left: BORDE, bottom: BORDE, right: BORDE };
const FORMATO_FECHA = "dd/mm/yyyy hh:mm";

/** "2026-11-20T10:00:00" (hora local de Colombia, sin zona) -> Date en UTC con esos mismos números: Excel muestra la hora tal cual. */
export const fechaParaExcel = (texto) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(texto ?? ""));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0))) : null;
};

export const extensionDeImagen = (buf) => {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpeg";
  return null;
};

/** Firma: tamaño en píxeles y margen superior (fracción del alto de la fila de firma, que mide 60 pt = 80 px). */
const FIRMA_ANCHO = 160;
const FIRMA_ALTO = 56;
const FIRMA_MARGEN_V = (80 - FIRMA_ALTO) / 2 / 80;
/** Píxeles que ocupa una columna de ancho `ancho` (en caracteres): lo que usa Excel con la fuente por defecto. */
const pxDeColumna = (ancho) => Math.round(ancho * 7 + 5);

/**
 * Posición `{ col }` (con fracción, base 0) para que una imagen de `anchoImagen` px quede centrada horizontalmente en las columnas
 * desde..hasta (base 1), que van combinadas: el nombre de debajo también va centrado en ese bloque.
 */
export const centrarEnBloque = (desde, hasta, anchoImagen) => {
  const anchos = [];
  for (let c = desde; c <= hasta; c++) anchos.push(pxDeColumna(ANCHOS[c - 1]));
  let restante = Math.max(0, (anchos.reduce((a, n) => a + n, 0) - anchoImagen) / 2);
  for (let i = 0; i < anchos.length; i++) {
    if (restante < anchos[i] || i === anchos.length - 1) return { col: desde - 1 + i + restante / anchos[i] };
    restante -= anchos[i];
  }
  return { col: desde - 1 };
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
    const fila = hoja.addRow([SIN_REGISTROS]);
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
 *   entrega: { nombre, firma (Buffer|null) }, recibe: { nombre, firma, nota? } o una lista de ellos (una persona por entrega recibida)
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
    filaCompleta(hoja, LEYENDA_CONSTANCIA, {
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

  // Pie: quién entrega y quién recibe el turno, con su firma. Pueden recibir varias personas (una fila de firma por cada una);
  // si alguna trae `nota` ("Pendiente de recibir" / "Recibido el …") sale una fila de estado bajo cada nombre.
  hoja.addRow([]);
  hoja.addRow([]);
  const recibes = (Array.isArray(datos.recibe) ? datos.recibe : [datos.recibe]).map((p) => p ?? {});
  const conEstado = recibes.some((p) => p.nota);
  const bloques = [
    { etiqueta: ETIQUETA_ENTREGA, desde: 1, hasta: 4 },
    { etiqueta: ETIQUETA_RECIBE, desde: 5, hasta: 8 },
  ];
  const filaEtiqueta = hoja.addRow([]);
  for (const b of bloques) {
    hoja.mergeCells(filaEtiqueta.number, b.desde, filaEtiqueta.number, b.hasta);
    const e = filaEtiqueta.getCell(b.desde);
    e.value = b.etiqueta;
    e.font = { bold: true };
    e.alignment = { horizontal: "center" };
  }
  const dibujarPersona = (b, persona, filaFirma, filaNombre, filaEstado) => {
    hoja.mergeCells(filaFirma.number, b.desde, filaFirma.number, b.hasta);
    hoja.mergeCells(filaNombre.number, b.desde, filaNombre.number, b.hasta);
    const n = filaNombre.getCell(b.desde);
    n.value = persona?.nombre || "";
    n.alignment = { horizontal: "center" };
    n.border = { top: { style: "thin" } };
    if (filaEstado) {
      hoja.mergeCells(filaEstado.number, b.desde, filaEstado.number, b.hasta);
      const t = filaEstado.getCell(b.desde);
      t.value = persona?.nota || "";
      t.font = { italic: true, size: 9, color: { argb: "FF797777" } };
      t.alignment = { horizontal: "center", wrapText: true };
    }
    const ext = extensionDeImagen(persona?.firma);
    if (ext) {
      const id = libro.addImage({ buffer: persona.firma, extension: ext });
      hoja.addImage(id, { tl: { ...centrarEnBloque(b.desde, b.hasta, FIRMA_ANCHO), row: filaFirma.number - 1 + FIRMA_MARGEN_V }, ext: { width: FIRMA_ANCHO, height: FIRMA_ALTO } });
    }
  };
  recibes.forEach((recibe, i) => {
    const filaFirma = hoja.addRow([]);
    const filaNombre = hoja.addRow([]);
    const filaEstado = conEstado ? hoja.addRow([]) : null;
    filaFirma.height = 60;
    if (i === 0) dibujarPersona(bloques[0], datos.entrega, filaFirma, filaNombre, filaEstado);
    dibujarPersona(bloques[1], recibe, filaFirma, filaNombre, filaEstado);
  });

  return Buffer.from(await libro.xlsx.writeBuffer());
};

// ── Copia de los datos del informe ────────────────────────────────────────────────────────────────────────────────────
// El informe es una foto del momento de la entrega: se guarda junto al Excel (sin firmas) para volver a dibujarlo cuando quien recibe
// confirma, sin consultar de nuevo las tareas (que ya habrían cambiado). Las fechas viajan marcadas para recuperarlas como Date.
const MARCA_FECHA = "$fecha";

export const datosAJson = (datos) =>
  JSON.stringify(datos, function (clave, valor) {
    const original = this[clave];
    return original instanceof Date ? { [MARCA_FECHA]: original.toISOString() } : valor;
  });

export const datosDeJson = (texto) =>
  JSON.parse(texto, (_clave, valor) =>
    valor && typeof valor === "object" && !Array.isArray(valor) && typeof valor[MARCA_FECHA] === "string" ? new Date(valor[MARCA_FECHA]) : valor,
  );
