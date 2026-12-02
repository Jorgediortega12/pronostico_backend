// Lector del libro del operador de red («Calculo DNA Diari-Demanda circuitos.xlsm»): hoja de eventos y hoja de curva de demanda.
// El libro pesa ~20 MB y la hoja de eventos ~120 MB sin comprimir, así que no se usa una librería de hojas de cálculo: se abre el zip,
// se recorre el XML fila por fila y solo se leen las columnas necesarias (ubicadas por el nombre del encabezado, no por la letra).
import AdmZip from "adm-zip";
import { serialAMs } from "./dnaLibroOr.js";

export const HOJA_EVENTOS = "Consulta_Eventos_dna";
export const HOJA_CURVAS = "Curva demanda circuitos";

const ENCABEZADOS_EVENTOS = {
  evento: ["evento"],
  nodo: ["nodo"],
  kva: ["kva"],
  codigo_apertura: ["codigo apertura"],
  tipo_evento: ["tipo evento"],
  fecha_apertura: ["fecha apertura"],
  fecha_cierre: ["fecha cierre"],
  horas: ["tiempo total en horas"],
  circuito: ["circuito"],
  clientes_especiales: ["clientes especiales"],
  clientes: ["clientes"],
  ades: ["ades"],
  dna: ["dna"],
  consumo: ["consumo"],
  municipio: ["municipio"],
};
const OBLIGATORIOS_EVENTOS = ["evento", "fecha_apertura", "fecha_cierre", "dna"];

const ENCABEZADOS_CURVAS = {
  fecha: ["fecha"],
  estacion: ["estacion"],
  circuito: ["campo"],
  valor: ["valor"],
  calidad: ["calidad_id"],
  hora: ["hora"],
};
const OBLIGATORIOS_CURVAS = ["fecha", "circuito", "valor", "hora"];

const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
const decodificar = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Letra de columna → número (A = 1). */
const numeroDeColumna = (letras) => [...letras].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

const entradaDe = (zip, ruta) => {
  const e = zip.getEntry(ruta.replace(/^\//, ""));
  if (!e) throw new Error(`El archivo no trae «${ruta}»: no parece un libro de Excel válido.`);
  return e.getData();
};

const textosCompartidos = (zip) => {
  const e = zip.getEntry("xl/sharedStrings.xml");
  if (!e) return [];
  const xml = e.getData().toString("utf8");
  const lista = [];
  const reSi = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = reSi.exec(xml))) {
    const partes = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => decodificar(x[1]));
    lista.push(partes.join(""));
  }
  return lista;
};

/** Nombre de hoja → ruta del XML dentro del zip. */
const hojasDelLibro = (zip) => {
  const libro = entradaDe(zip, "xl/workbook.xml").toString("utf8");
  const rels = entradaDe(zip, "xl/_rels/workbook.xml.rels").toString("utf8");
  const destinos = new Map();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) destinos.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`);
  }
  const hojas = new Map();
  for (const m of libro.matchAll(/<sheet\b[^>]*>/g)) {
    const nombre = /\bname="([^"]+)"/.exec(m[0])?.[1];
    const rid = /\br:id="([^"]+)"/.exec(m[0])?.[1];
    if (nombre && rid && destinos.has(rid)) hojas.set(decodificar(nombre), destinos.get(rid));
  }
  return hojas;
};

/**
 * Recorre las filas de una hoja. Para cada fila llama alFila(numeroFila, celdas) con las celdas de las columnas hasta `hastaColumna`
 * (objeto { numeroColumna: valor }). Si alFila devuelve false se detiene.
 */
const recorrerHoja = (zip, rutaHoja, textos, hastaColumna, alFila) => {
  const datos = entradaDe(zip, rutaHoja); // Buffer: no se convierte entero a texto
  const abre = Buffer.from("<row ");
  const cierra = Buffer.from("</row>");
  const reCelda = /<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let pos = 0;
  while (true) {
    const a = datos.indexOf(abre, pos);
    if (a < 0) break;
    const b = datos.indexOf(cierra, a);
    if (b < 0) break;
    pos = b + cierra.length;
    const xml = datos.toString("utf8", a, b);
    const numeroFila = Number(/\br="(\d+)"/.exec(xml)?.[1]);
    const celdas = {};
    reCelda.lastIndex = 0;
    let c;
    while ((c = reCelda.exec(xml))) {
      const col = numeroDeColumna(c[1]);
      if (col > hastaColumna) break;
      const cuerpo = c[4];
      if (!cuerpo) continue;
      const tipo = /\bt="([^"]+)"/.exec(c[3])?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1];
      if (tipo === "s") celdas[col] = textos[Number(v)] ?? null;
      else if (tipo === "inlineStr") celdas[col] = decodificar(/<t[^>]*>([\s\S]*?)<\/t>/.exec(cuerpo)?.[1] ?? "");
      else if (tipo === "str" || tipo === "e") celdas[col] = v === undefined ? null : decodificar(v);
      else celdas[col] = v === undefined ? null : Number(v);
    }
    if (alFila(numeroFila, celdas) === false) break;
  }
};

/** Busca la fila de encabezados (en las primeras 15 filas) y devuelve { fila, columnas: { clave: numeroColumna } }. */
const ubicarEncabezados = (zip, ruta, textos, mapa, obligatorios, nombreHoja) => {
  let hallado = null;
  recorrerHoja(zip, ruta, textos, 60, (n, celdas) => {
    if (n > 15) return false;
    const columnas = {};
    for (const [col, valor] of Object.entries(celdas)) {
      const t = sinTildes(valor);
      for (const [clave, alias] of Object.entries(mapa)) if (alias.includes(t) && columnas[clave] === undefined) columnas[clave] = Number(col);
    }
    if (obligatorios.every((k) => columnas[k] !== undefined)) {
      hallado = { fila: n, columnas };
      return false;
    }
    return true;
  });
  if (!hallado) {
    throw new Error(`En la hoja «${nombreHoja}» no se encontraron las columnas esperadas (${obligatorios.join(", ")}). Revisa que sea el formato del operador.`);
  }
  return hallado;
};

const aTexto = (v) => (v === null || v === undefined || v === "" ? null : String(v).trim());
const aNumero = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** «2026-09-22 14:00:00.000» (o fecha de Excel) → «YYYY-MM-DD». */
const aFechaIso = (v) => {
  if (typeof v === "number") return new Date(serialAMs(v)).toISOString().slice(0, 10);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v ?? ""));
  return m ? m[1] : null;
};

/**
 * Lee el libro completo. Devuelve { eventos, curvas, avisos }.
 * eventos: filas de la hoja de eventos con fechas en ms (hora local como UTC) · curvas: [{ circuito, fecha, hora, kw, calidad, estacion }]
 * Una hoja que no esté no es error si la otra sí está (se puede cargar solo eventos o solo curvas): se deja un aviso.
 */
export const leerLibroOR = (buffer) => {
  let zip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new Error("El archivo no es un libro de Excel válido (.xlsx o .xlsm).");
  }
  const hojas = hojasDelLibro(zip);
  const textos = textosCompartidos(zip);
  const avisos = [];
  const eventos = [];
  const curvas = [];

  if (hojas.has(HOJA_EVENTOS)) {
    const ruta = hojas.get(HOJA_EVENTOS);
    const { fila, columnas } = ubicarEncabezados(zip, ruta, textos, ENCABEZADOS_EVENTOS, OBLIGATORIOS_EVENTOS, HOJA_EVENTOS);
    const hasta = Math.max(...Object.values(columnas));
    let sinFecha = 0;
    recorrerHoja(zip, ruta, textos, hasta, (n, celdas) => {
      if (n <= fila) return true;
      const evento = aTexto(celdas[columnas.evento]);
      if (!evento) return true;
      const apertura = celdas[columnas.fecha_apertura];
      const cierre = celdas[columnas.fecha_cierre];
      if (typeof apertura !== "number" || typeof cierre !== "number") {
        sinFecha++;
        return true;
      }
      eventos.push({
        evento,
        nodo: aTexto(celdas[columnas.nodo]),
        kva: columnas.kva ? (celdas[columnas.kva] === undefined || celdas[columnas.kva] === null ? null : aNumero(celdas[columnas.kva])) : null,
        codigo_apertura: aTexto(celdas[columnas.codigo_apertura]),
        tipo_evento: aTexto(celdas[columnas.tipo_evento]),
        fecha_apertura: serialAMs(apertura),
        fecha_cierre: serialAMs(cierre),
        horas: aNumero(celdas[columnas.horas]),
        circuito: aTexto(celdas[columnas.circuito]),
        clientes_especiales: Math.round(aNumero(celdas[columnas.clientes_especiales])),
        clientes: Math.round(aNumero(celdas[columnas.clientes])),
        ades: aTexto(celdas[columnas.ades]),
        dna: aNumero(celdas[columnas.dna]),
        consumo: aNumero(celdas[columnas.consumo]),
        municipio: aTexto(celdas[columnas.municipio]),
      });
      return true;
    });
    if (sinFecha > 0) avisos.push(`${sinFecha} filas de eventos sin fecha de apertura o de cierre válida se omitieron.`);
  } else {
    avisos.push(`El libro no trae la hoja «${HOJA_EVENTOS}»: se cargaron solo las curvas.`);
  }

  if (hojas.has(HOJA_CURVAS)) {
    const ruta = hojas.get(HOJA_CURVAS);
    const { fila, columnas } = ubicarEncabezados(zip, ruta, textos, ENCABEZADOS_CURVAS, OBLIGATORIOS_CURVAS, HOJA_CURVAS);
    const hasta = Math.max(...Object.values(columnas));
    let invalidas = 0;
    const unicas = new Map(); // un circuito/fecha/hora repetido se queda con el último
    recorrerHoja(zip, ruta, textos, hasta, (n, celdas) => {
      if (n <= fila) return true;
      const circuito = aTexto(celdas[columnas.circuito]);
      const fecha = aFechaIso(celdas[columnas.fecha]);
      const hora = Number(celdas[columnas.hora]);
      const kw = Number(celdas[columnas.valor]);
      if (!circuito) return true;
      if (!fecha || !Number.isInteger(hora) || hora < 0 || hora > 23 || !Number.isFinite(kw)) {
        invalidas++;
        return true;
      }
      unicas.set(`${circuito}|${fecha}|${hora}`, {
        circuito,
        fecha,
        hora,
        kw,
        calidad: columnas.calidad ? Math.round(aNumero(celdas[columnas.calidad])) : null,
        estacion: aTexto(celdas[columnas.estacion]),
      });
      return true;
    });
    curvas.push(...unicas.values());
    if (invalidas > 0) avisos.push(`${invalidas} registros de la curva de demanda con fecha, hora o valor inválidos se omitieron.`);
  } else {
    avisos.push(`El libro no trae la hoja «${HOJA_CURVAS}»: se cargaron solo los eventos.`);
  }

  if (eventos.length === 0 && curvas.length === 0) {
    throw new Error(`El libro no trae las hojas «${HOJA_EVENTOS}» ni «${HOJA_CURVAS}».`);
  }
  return { eventos, curvas, avisos };
};
