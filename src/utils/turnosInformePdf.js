// Dibuja el Informe diario de operación en PDF (carta horizontal) con los mismos datos que el Excel: ver construirInformeExcel
// en turnosInformeExcel.js, de donde salen también anchos, colores y textos fijos. El texto se parte en líneas aquí mismo para que
// nada se corte: una fila más alta que la página continúa en la siguiente, repitiendo las cabeceras de la tabla.
import { inflateSync } from "node:zlib";
import PDFDocument from "pdfkit";
import {
  ANCHOS, COLOR_BORDE, ETIQUETA_ENTREGA, ETIQUETA_RECIBE, FONDO_CONSTANCIA, GRIS, LEYENDA_CONSTANCIA, SIN_REGISTROS, VERDE_CLARO, VERDE_OSCURO, extensionDeImagen,
} from "./turnosInformeExcel.js";

const MARGEN_X = 28.8; // 0,4 pulgadas, como el Excel
const MARGEN_Y = 36;
const RELLENO_X = 3;
const RELLENO_Y = 2.5;
const NORMAL = "Helvetica";
const NEGRITA = "Helvetica-Bold";
const CURSIVA = "Helvetica-Oblique";
const NEGRITA_CURSIVA = "Helvetica-BoldOblique";
const CUERPO = 7.5; // tamaño efectivo del Excel impreso a una página de ancho
const FIRMA_ANCHO = 120;
const FIRMA_ALTO = 42;
/** Tope de píxeles de una firma: una imagen pequeña en bytes puede ocupar muchísima memoria al descomprimirla. */
const MAX_PIXELES_FIRMA = 16_000_000;

const color = (argb) => `#${argb.slice(2)}`;
const interlineado = (tamano) => tamano * 1.25;

// Las fuentes incorporadas del PDF solo cubren el juego de caracteres de Windows (tildes y ñ incluidas).
const EQUIVALENTES = { "→": "->", "←": "<-", "↔": "<->", "≤": "<=", "≥": ">=", "≠": "!=", "≈": "~", "−": "-", "‐": "-", "‑": "-" };
const limpiar = (texto) =>
  String(texto ?? "")
    .normalize("NFC")
    .replace(/\r\n?|\u2028|\u2029/g, "\n")
    .replace(/[^\S\n]/g, " ")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B-\u200D\uFE0F\uFEFF]/g, "")
    .replace(/[→←↔≤≥≠≈−‐‑]/g, (c) => EQUIVALENTES[c])
    .replace(/[^\n\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu, "?");

/** Valor de una celda como se ve en el Excel: las fechas (UTC con la hora local) salen "dd/mm/yyyy hh:mm". */
export const textoDeCelda = (valor) => {
  if (!(valor instanceof Date)) return limpiar(valor);
  const dos = (n) => String(n).padStart(2, "0");
  return `${dos(valor.getUTCDate())}/${dos(valor.getUTCMonth() + 1)}/${valor.getUTCFullYear()} ${dos(valor.getUTCHours())}:${dos(valor.getUTCMinutes())}`;
};

/** Parte un texto en líneas que caben en `ancho` con la fuente actual; una palabra más larga que la línea se divide (mejor tras "/" o "-"). */
const partirEnLineas = (doc, texto, ancho) => {
  const lineas = [];
  for (const parrafo of texto.split("\n")) {
    let linea = "";
    for (const palabra of parrafo.split(" ")) {
      const candidata = linea ? `${linea} ${palabra}` : palabra;
      if (doc.widthOfString(candidata) <= ancho) {
        linea = candidata;
        continue;
      }
      if (linea) lineas.push(linea);
      let resto = palabra;
      while (resto.length > 1 && doc.widthOfString(resto) > ancho) {
        let [menor, mayor] = [1, resto.length - 1];
        while (menor < mayor) {
          const medio = Math.ceil((menor + mayor) / 2);
          if (doc.widthOfString(resto.slice(0, medio)) <= ancho) menor = medio;
          else mayor = medio - 1;
        }
        const separador = resto.slice(0, menor).search(/[/-][^/-]*$/);
        if (separador > 0) menor = separador + 1;
        lineas.push(resto.slice(0, menor));
        resto = resto.slice(menor);
      }
      linea = resto;
    }
    lineas.push(linea);
  }
  return lineas;
};

/** Canales y profundidades de bits que admite cada tipo de color de PNG. */
const TIPOS_PNG = {
  0: { canales: 1, bits: [1, 2, 4, 8, 16] }, // gris
  2: { canales: 3, bits: [8, 16] }, // RGB
  3: { canales: 1, bits: [1, 2, 4, 8] }, // paleta
  4: { canales: 2, bits: [8, 16] }, // gris con transparencia
  6: { canales: 4, bits: [8, 16] }, // RGBA
};

/**
 * Que los bloques del PNG estén completos y en el orden que el lector de pdfkit supone (con longitudes falsas puede quedarse leyendo sin fin,
 * o leer otros datos distintos de los que se revisan): la cabecera primero y una sola vez, y transparencia solo donde existe.
 */
const bloquesPngValidos = (buf) => {
  if (buf.length < 33 || buf.readUInt32BE(8) !== 13 || buf.toString("ascii", 12, 16) !== "IHDR") return false;
  const tipoColor = buf[25];
  for (let pos = 33; pos + 12 <= buf.length; ) {
    const largo = buf.readUInt32BE(pos);
    const tipo = buf.toString("ascii", pos + 4, pos + 8);
    if (pos + 12 + largo > buf.length || tipo === "IHDR" || (tipo === "tRNS" && ![0, 2, 3].includes(tipoColor))) return false;
    if (tipo === "IEND") return true;
    pos += 12 + largo;
  }
  return false;
};

/**
 * ¿Se puede dibujar sin riesgo? pdfkit decodifica algunas imágenes en segundo plano y un error allí termina el proceso, así que antes se
 * descomprime aquí y se comprueba que cada fila esté completa y con un filtro que exista. No se admiten las entrelazadas.
 */
const pngDecodificable = (png) => {
  const tipo = TIPOS_PNG[png.colorType];
  const { width, height, bits } = png;
  if (!tipo?.bits.includes(bits) || png.compressionMethod !== 0 || png.filterMethod !== 0 || png.interlaceMethod !== 0) return false;
  if (!(width > 0 && height > 0) || width * height > MAX_PIXELES_FIRMA) return false;
  if (png.colorType === 3 && (png.palette.length === 0 || png.palette.length % 3 !== 0)) return false;
  // El lector de pdfkit no separa la transparencia de una paleta de menos de 8 bits.
  if (png.transparency.indexed && bits !== 8) return false;
  const fila = 1 + Math.ceil((width * tipo.canales * bits) / 8);
  const datos = inflateSync(png.imgData, { maxOutputLength: fila * height });
  if (datos.length !== fila * height) return false;
  for (let pos = 0; pos < datos.length; pos += fila) if (datos[pos] > 4) return false;
  return true;
};

/** Imagen de firma lista para dibujar, o null si no hay o no se puede leer (igual que el Excel, se omite). */
const abrirFirma = (doc, buf) => {
  const tipo = extensionDeImagen(buf);
  if (!tipo) return null;
  try {
    if (tipo !== "png") return doc.openImage(buf);
    if (!bloquesPngValidos(buf)) return null;
    const imagen = doc.openImage(buf);
    return pngDecodificable(imagen.image) ? imagen : null;
  } catch {
    return null;
  }
};

const dibujarInforme = (doc, datos) => {
  const izquierda = MARGEN_X;
  const ancho = doc.page.width - MARGEN_X * 2;
  const limite = doc.page.height - MARGEN_Y;
  const totalAnchos = ANCHOS.reduce((a, n) => a + n, 0);
  const columnas = ANCHOS.map((a) => (a / totalAnchos) * ancho);
  let y = MARGEN_Y;

  const nuevaPagina = () => {
    doc.addPage();
    y = MARGEN_Y;
  };
  const asegurar = (alto) => {
    if (y + alto > limite && y > MARGEN_Y) nuevaPagina();
  };
  const separar = (espacio) => {
    if (y > MARGEN_Y) y += espacio;
  };

  const escribir = (lineas, x, arriba, anchoCaja, { fuente, tamano, tinta = "#000000", alinear = "izquierda" }) => {
    doc.font(fuente).fontSize(tamano).fillColor(tinta);
    lineas.forEach((linea, i) => {
      const dx = alinear === "centro" ? Math.max(0, (anchoCaja - doc.widthOfString(linea)) / 2) : 0;
      doc.text(linea, x + dx, arriba + i * interlineado(tamano) + tamano * 0.15, { lineBreak: false });
    });
  };
  const lineasDe = (texto, anchoCaja, fuente, tamano) => {
    doc.font(fuente).fontSize(tamano);
    return partirEnLineas(doc, limpiar(texto), anchoCaja);
  };

  /** Una franja de texto que ocupa todo el ancho (título, bloque, subtítulo…). */
  const franja = (texto, { fuente = NEGRITA, tamano = 11, tinta, fondo, altoMinimo = 0, alinear, antes = 0 }) => {
    const lineas = lineasDe(texto, ancho - RELLENO_X * 2, fuente, tamano);
    const altoTexto = lineas.length * interlineado(tamano);
    const alto = Math.max(altoMinimo, altoTexto + RELLENO_Y * 2);
    return {
      alto: antes + alto,
      dibujar: () => {
        separar(antes);
        if (fondo) doc.rect(izquierda, y, ancho, alto).fill(fondo);
        escribir(lineas, izquierda + RELLENO_X, y + (alto - altoTexto) / 2, ancho - RELLENO_X * 2, { fuente, tamano, tinta, alinear });
        y += alto;
      },
    };
  };

  const tabla = (cabeceras, filas, encabezados) => {
    const n = cabeceras.length;
    // Como en el Excel: la última columna llega hasta el borde para que las observaciones tengan espacio.
    const anchos = [...columnas.slice(0, n - 1), columnas.slice(n - 1).reduce((a, c) => a + c, 0)];
    const preparar = (valores, fuente, fondo) => {
      const celdas = anchos.map((a, i) => lineasDe(textoDeCelda(valores[i]), a - RELLENO_X * 2, fuente, CUERPO));
      return { celdas, fuente, fondo, lineas: Math.max(...celdas.map((c) => c.length)) };
    };
    const altoDe = (lineas) => lineas * interlineado(CUERPO) + RELLENO_Y * 2;
    const dibujarFila = (fila, desde, cuantas) => {
      const alto = altoDe(cuantas);
      if (fila.fondo) doc.rect(izquierda, y, ancho, alto).fill(fila.fondo);
      let x = izquierda;
      fila.celdas.forEach((lineas, i) => {
        doc.rect(x, y, anchos[i], alto).lineWidth(0.5).stroke(color(COLOR_BORDE));
        escribir(lineas.slice(desde, desde + cuantas), x + RELLENO_X, y + RELLENO_Y, anchos[i] - RELLENO_X * 2, { fuente: fila.fuente, tamano: CUERPO });
        x += anchos[i];
      });
      y += alto;
    };

    const cabecera = preparar(cabeceras, NEGRITA, color(GRIS));
    const cuerpo = filas.map((f) => {
      const esArreglo = Array.isArray(f);
      return preparar(esArreglo ? f : f.valores, NORMAL, !esArreglo && f.constancia === true ? color(FONDO_CONSTANCIA) : null);
    });
    const altoCabecera = altoDe(cabecera.lineas);
    const porPagina = Math.max(1, Math.floor((limite - MARGEN_Y - altoCabecera - RELLENO_Y * 2) / interlineado(CUERPO)));
    const saltar = () => {
      nuevaPagina();
      dibujarFila(cabecera, 0, cabecera.lineas);
    };

    // Los títulos no quedan solos al final de una página: van junto con las cabeceras y la primera fila.
    const antesDeFilas = encabezados.reduce((a, e) => a + e.alto, 0) + 6 + altoCabecera;
    let primera = altoDe(Math.min(cuerpo[0]?.lineas ?? 1, 2));
    if (cuerpo[0] && antesDeFilas + altoDe(cuerpo[0].lineas) <= limite - MARGEN_Y) primera = altoDe(cuerpo[0].lineas);
    asegurar(antesDeFilas + primera);
    encabezados.forEach((e) => e.dibujar());
    separar(6);
    dibujarFila(cabecera, 0, cabecera.lineas);

    if (cuerpo.length === 0) {
      const vacio = franja(SIN_REGISTROS, { fuente: CURSIVA, tamano: CUERPO, tinta: "#797777" });
      if (y + vacio.alto > limite) saltar();
      vacio.dibujar();
      return;
    }
    cuerpo.forEach((fila, i) => {
      let hecho = 0;
      while (hecho < fila.lineas) {
        const caben = Math.floor((limite - y - RELLENO_Y * 2) / interlineado(CUERPO));
        const restan = fila.lineas - hecho;
        if (restan <= caben) {
          dibujarFila(fila, hecho, restan);
          break;
        }
        // Una fila que cabe entera en la página siguiente pasa completa; solo se divide la que no cabe en ninguna.
        if (caben < 1 || (i > 0 && hecho === 0 && restan <= porPagina)) {
          saltar();
          continue;
        }
        dibujarFila(fila, hecho, caben);
        hecho += caben;
        saltar();
      }
    });
  };

  franja(datos.titulo, { tamano: 14, tinta: "#FFFFFF", fondo: color(VERDE_OSCURO), altoMinimo: 26, alinear: "centro" }).dibujar();
  if (datos.meta) franja(datos.meta, { fuente: NORMAL, tamano: 8.5, tinta: "#555555", alinear: "centro", antes: 2 }).dibujar();
  if (datos.constancias > 0) {
    franja(LEYENDA_CONSTANCIA, { fuente: CURSIVA, tamano: CUERPO, tinta: "#1F5132", fondo: color(FONDO_CONSTANCIA), alinear: "centro", antes: 2 }).dibujar();
  }

  let bloqueActual = null;
  let encabezados = []; // títulos que se dibujan junto con la siguiente tabla
  const volcar = () => {
    asegurar(encabezados.reduce((a, e) => a + e.alto, 0));
    encabezados.forEach((e) => e.dibujar());
    encabezados = [];
  };
  for (const s of datos.secciones) {
    if (s.bloque !== bloqueActual) {
      encabezados.push(franja(s.bloque, { tamano: 10.5, tinta: color(VERDE_OSCURO), fondo: color(VERDE_CLARO), altoMinimo: 18, antes: 12 }));
      bloqueActual = s.bloque;
    }
    if (s.subtitulo) encabezados.push(franja(s.subtitulo, { tamano: 9.5, antes: 6 }));
    for (const t of s.tablas) {
      if (t.titulo) encabezados.push(franja(t.titulo, { fuente: NEGRITA_CURSIVA, tamano: 8.5, antes: 4 }));
      tabla(t.cabeceras, t.filas, encabezados);
      encabezados = [];
    }
  }
  if (encabezados.length) volcar();

  // Pie: quién entrega y quién recibe el turno, con su firma; una fila de firma por cada persona que recibe.
  const recibes = (Array.isArray(datos.recibe) ? datos.recibe : [datos.recibe]).map((p) => p ?? {});
  const conEstado = recibes.some((p) => p.nota);
  const bloques = [
    { etiqueta: ETIQUETA_ENTREGA, x: izquierda, ancho: columnas.slice(0, 4).reduce((a, c) => a + c, 0) },
    { etiqueta: ETIQUETA_RECIBE, x: izquierda + columnas.slice(0, 4).reduce((a, c) => a + c, 0), ancho: columnas.slice(4).reduce((a, c) => a + c, 0) },
  ];
  const ALTO_ETIQUETA = 14;
  const ALTO_FIRMA = FIRMA_ALTO + 4;
  const etiquetar = (cuales) => {
    for (const b of cuales) escribir([b.etiqueta], b.x, y, b.ancho, { fuente: NEGRITA, tamano: 9, alinear: "centro" });
    y += ALTO_ETIQUETA;
  };
  const prepararPersona = (b, persona) => ({
    b,
    firma: abrirFirma(doc, persona?.firma),
    nombre: lineasDe(persona?.nombre || "", b.ancho - 12, NORMAL, 9),
    nota: conEstado ? lineasDe(persona?.nota || "", b.ancho - 12, CURSIVA, CUERPO) : [],
  });

  const filasDeFirma = recibes.map((recibe, i) => {
    const personas = [...(i === 0 ? [prepararPersona(bloques[0], datos.entrega)] : []), prepararPersona(bloques[1], recibe)];
    const altoNombre = Math.max(...personas.map((p) => p.nombre.length)) * interlineado(9);
    const altoNota = Math.max(...personas.map((p) => p.nota.length)) * interlineado(CUERPO);
    return { personas, altoNombre, alto: ALTO_FIRMA + altoNombre + altoNota + 8 };
  });
  // Las firmas van juntas en una misma página; solo se reparten si son tantas que no caben en una.
  const altoPie = 20 + ALTO_ETIQUETA + filasDeFirma.reduce((a, f) => a + f.alto, 0);
  asegurar(altoPie <= limite - MARGEN_Y ? altoPie : 20 + ALTO_ETIQUETA + filasDeFirma[0].alto);
  separar(20);
  filasDeFirma.forEach(({ personas, altoNombre, alto }, i) => {
    if (i === 0) {
      etiquetar(bloques);
    } else if (y + alto > limite) {
      nuevaPagina();
      etiquetar([bloques[1]]);
    }
    for (const p of personas) {
      const { b } = p;
      if (p.firma) doc.image(p.firma, b.x + (b.ancho - FIRMA_ANCHO) / 2, y + 2, { fit: [FIRMA_ANCHO, FIRMA_ALTO], align: "center", valign: "bottom" });
      doc.moveTo(b.x + 6, y + ALTO_FIRMA).lineTo(b.x + b.ancho - 6, y + ALTO_FIRMA).lineWidth(0.7).stroke("#000000");
      escribir(p.nombre, b.x + 6, y + ALTO_FIRMA + 2, b.ancho - 12, { fuente: NORMAL, tamano: 9, alinear: "centro" });
      if (p.nota.length) escribir(p.nota, b.x + 6, y + ALTO_FIRMA + 2 + altoNombre, b.ancho - 12, { fuente: CURSIVA, tamano: CUERPO, tinta: "#797777", alinear: "centro" });
    }
    y += alto;
  });
};

/** Mismos `datos` que construirInformeExcel. Devuelve un Buffer .pdf. */
export const construirInformePdf = (datos) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "LETTER",
      layout: "landscape",
      margins: { top: MARGEN_Y, bottom: MARGEN_Y, left: MARGEN_X, right: MARGEN_X },
      info: { Title: limpiar(datos.titulo), Creator: "SphaerAI" },
    });
    const partes = [];
    doc.on("data", (p) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);
    try {
      dibujarInforme(doc, datos);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
