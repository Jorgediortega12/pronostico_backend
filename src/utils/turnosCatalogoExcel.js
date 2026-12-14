// Catálogo de activos de una empresa (zonas, sectores eléctricos, subestaciones, circuitos/líneas y transformadores) leído de un Excel.
// Formato esperado: el «Catálogo de activos» del Centro de Control, con las hojas «Subestaciones», «Circuitos y Líneas» y «Transformadores».
// Cada hoja tiene una fila de encabezados cuya primera celda es «Empresa»; lo de arriba (título y notas) se ignora.
//
// Lo que sale de aquí es puro (sin base de datos), para poder probarlo con arreglos:
//   zonas:          [{ nombre }]                                  columna «Zona»
//   secciones:      [{ nombre, zona }]                            columna «Sector eléctrico» (en Entrega de turnos son las secciones)
//   subestaciones:  [{ codigo, nombre, departamento, municipio, seccion }]
//   activos:        [{ subestacion, tipo, nombre, codigo, tension_kv }]   tipo: circuito | linea | transformador
//   avisos:         texto de lo que se dejó sin resolver (para mostrarlo al importar)

export const HOJAS = Object.freeze({ subestaciones: "Subestaciones", circuitos: "Circuitos y Líneas", transformadores: "Transformadores" });

/** Sin tildes, sin mayúsculas y con los espacios normalizados: para comparar nombres. */
export const normalizar = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const SIN_SECTOR = new Set(["", "sin sector", "por confirmar", "sin zona"]);

/** «BOLIVAR NORTE» → «Bolivar Norte» (zonas y secciones; las subestaciones y circuitos conservan como se escriben en SCADA). */
export const tituloDe = (v) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-/(])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());

/** Lo que dice una celda de ExcelJS: texto, número, fórmula con resultado, enlace o texto con formato. */
export const valorDeCelda = (c) => {
  if (c === null || c === undefined) return "";
  if (typeof c === "object") {
    if ("result" in c) return valorDeCelda(c.result);
    if ("text" in c) return valorDeCelda(c.text);
    if (Array.isArray(c.richText)) return c.richText.map((t) => t.text).join("");
    if (c instanceof Date) return c.toISOString();
    return "";
  }
  return String(c).trim();
};

const texto = (v) => valorDeCelda(v).replace(/\s+/g, " ").trim();

const numero = (v) => {
  const t = texto(v).replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Posición de cada encabezado (sin tildes ni saltos de línea) en una fila. */
const indices = (fila) => {
  const m = new Map();
  fila.forEach((c, i) => {
    const k = normalizar(texto(c));
    if (k && !m.has(k)) m.set(k, i);
  });
  return m;
};

/** Convierte las filas de una hoja en objetos con el nombre normalizado de cada columna. Busca el encabezado en las primeras 10 filas. */
export const filasDeHoja = (filas) => {
  const posicion = filas.findIndex((f, i) => i < 10 && normalizar(texto(f?.[0])) === "empresa");
  if (posicion < 0) return [];
  const cab = indices(filas[posicion]);
  return filas
    .slice(posicion + 1)
    .filter((f) => f && texto(f[0]) !== "")
    .map((f) => {
      const o = {};
      for (const [k, i] of cab) o[k] = f[i];
      return o;
    });
};

const tipoDeCircuito = (t) => {
  const k = normalizar(t);
  if (k.startsWith("circuito")) return "circuito";
  if (k.startsWith("linea")) return "linea";
  return null;
};

/** Código de subestación: sin ceros o espacios de más; los vacíos o «-» no cuentan. */
const codigoDe = (v) => {
  const t = texto(v);
  return t === "" || t === "-" ? null : t;
};

/**
 * @param {{ subestaciones: any[][], circuitos: any[][], transformadores?: any[][] }} hojas filas de cada hoja (la primera columna es «Empresa»)
 * @param {{ empresa: string }} opciones empresa a cargar («AFINIA»): lo demás del archivo se ignora
 */
export const analizarCatalogo = (hojas, { empresa } = {}) => {
  const quiere = normalizar(empresa);
  const deEmpresa = (f) => !quiere || normalizar(texto(f.empresa)) === quiere;
  const avisos = [];

  const se = filasDeHoja(hojas.subestaciones ?? []).filter(deEmpresa);
  const circ = filasDeHoja(hojas.circuitos ?? []).filter(deEmpresa);
  const trf = filasDeHoja(hojas.transformadores ?? []).filter(deEmpresa);

  // La zona de un sector: la que más se repite entre sus filas (algunas filas la traen vacía).
  const votos = new Map(); // sector → Map(zona → veces)
  const contar = (sector, zona) => {
    if (SIN_SECTOR.has(normalizar(sector)) || SIN_SECTOR.has(normalizar(zona))) return;
    const k = normalizar(sector);
    if (!votos.has(k)) votos.set(k, new Map());
    const z = votos.get(k);
    z.set(zona, (z.get(zona) ?? 0) + 1);
  };
  for (const f of se) contar(texto(f["sector electrico"]), texto(f.zona));
  for (const f of circ) contar(texto(f["sector electrico"]), texto(f.zona));
  const zonaDeSector = (sector) => {
    const z = votos.get(normalizar(sector));
    if (!z) return null;
    return [...z.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };

  const secciones = new Map(); // clave → { nombre, zona }
  const zonas = new Map(); // clave → { nombre }
  const seccionDe = (sector) => {
    const s = texto(sector);
    if (SIN_SECTOR.has(normalizar(s))) return null;
    const zona = zonaDeSector(s);
    if (!zona) {
      avisos.push(`El sector «${s}» no tiene zona en el archivo: no se cargó.`);
      return null;
    }
    const kz = normalizar(zona);
    if (!zonas.has(kz)) zonas.set(kz, { nombre: tituloDe(zona) });
    const ks = `${kz}|${normalizar(s)}`;
    if (!secciones.has(ks)) secciones.set(ks, { nombre: tituloDe(s), zona: tituloDe(zona) });
    return { nombre: tituloDe(s), zona: tituloDe(zona) };
  };

  const subestaciones = new Map(); // nombre normalizado → subestación
  for (const f of se) {
    const nombre = texto(f.subestacion);
    if (!nombre) continue;
    const k = normalizar(nombre);
    const seccion = seccionDe(f["sector electrico"]);
    const nueva = { codigo: codigoDe(f["codigo se"]), nombre, departamento: texto(f.departamento) || null, municipio: texto(f.municipio) || null, seccion };
    const previa = subestaciones.get(k);
    if (previa) {
      avisos.push(`La subestación «${nombre}» está repetida en el archivo: se usó la primera.`);
      continue;
    }
    if (!seccion) avisos.push(`La subestación «${nombre}» no tiene sector eléctrico: se cargó sin sección.`);
    subestaciones.set(k, nueva);
  }

  const activos = new Map(); // subestación|tipo|nombre → activo
  const agregar = (subestacion, tipo, nombre, codigo, tension) => {
    if (!subestacion || !nombre) return;
    const ks = normalizar(subestacion);
    if (!subestaciones.has(ks)) {
      avisos.push(`«${nombre}» pertenece a la subestación «${subestacion}», que no está en la hoja Subestaciones: no se cargó.`);
      return;
    }
    const k = `${ks}|${tipo}|${normalizar(nombre)}`;
    if (!activos.has(k)) activos.set(k, { subestacion: subestaciones.get(ks).nombre, tipo, nombre, codigo, tension_kv: tension });
  };
  for (const f of circ) {
    const tipo = tipoDeCircuito(f.tipo);
    if (!tipo) continue;
    agregar(texto(f.subestacion), tipo, texto(f["circuito / linea"]), codigoDe(f.codigo), numero(f["tension (kv)"] ?? f["tension kv"]));
  }
  // Un transformador de varios devanados sale una vez por nivel de tensión: aquí se carga una sola vez, por nombre.
  for (const f of trf) agregar(texto(f.subestacion), "transformador", texto(f["transformador / devanado"]), codigoDe(f.codigo), null);

  return {
    zonas: [...zonas.values()],
    secciones: [...secciones.values()],
    subestaciones: [...subestaciones.values()],
    activos: [...activos.values()],
    avisos,
  };
};

/** Hojas de un libro de ExcelJS como arreglos de filas (índice 0 = columna A). */
export const hojasDeLibro = (libro) => {
  const filas = (nombre) => {
    const ws = libro.getWorksheet(nombre);
    if (!ws) return [];
    const salida = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const v = row.values; // el índice 0 viene vacío
      salida.push(Array.from({ length: Math.max(0, v.length - 1) }, (_u, i) => valorDeCelda(v[i + 1])));
    });
    return salida;
  };
  return { subestaciones: filas(HOJAS.subestaciones), circuitos: filas(HOJAS.circuitos), transformadores: filas(HOJAS.transformadores) };
};
