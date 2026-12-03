// Libro del operador de red (hojas «Consulta_Eventos_dna» y «Curva demanda circuitos») llevado al formato de los dos archivos que ya usa el
// módulo DNA: el de MTTO (las interrupciones) y el de demanda (24 períodos por circuito y fecha). Aquí NO se calcula nada de DNA: solo se
// ordenan las filas; el cálculo (minutos por hora × curva típica) lo hace el módulo igual que con esos dos archivos.
//
// Cada interrupción lleva además el consumo de los nodos afectados: el módulo lo usa como la carga que se deja de atender (ver Dna.tsx,
// calcularDNA), porque las filas del libro son nodos y transformadores, no circuitos completos.
//
// Fechas: el libro guarda hora local de Colombia sin zona; se leen como si fueran UTC y se usan los campos UTC como «hora local».

const EPOCA_EXCEL_MS = Date.UTC(1899, 11, 30);

/** Fecha de Excel (días desde 1899-12-30, con fracción) → ms, redondeados al segundo como hace Excel. */
export const serialAMs = (serial) => Math.round((EPOCA_EXCEL_MS + Number(serial) * 86400000) / 1000) * 1000;

/** ms → «YYYY-MM-DDTHH:mm:ss» (hora local de Colombia, sin zona). */
export const aTextoLocal = (ms) => new Date(ms).toISOString().slice(0, 19);

/**
 * Interrupciones: una por evento, circuito y ventana de tiempo (un evento con nodos de varios circuitos, o con ventanas distintas, da
 * varias). Los nodos de un mismo circuito y ventana se juntan en una sola interrupción, como la «cabecera» del archivo de MTTO.
 * eventos: filas de la hoja de eventos con fechas en ms (ver dnaLibroOrArchivo.js).
 */
export const armarInterrupciones = (eventos) => {
  const grupos = new Map();
  for (const e of eventos) {
    const clave = `${e.evento}|${e.circuito ?? ""}|${e.fecha_apertura}|${e.fecha_cierre}`;
    let g = grupos.get(clave);
    if (!g) {
      g = { evento: e.evento, circuito: e.circuito ?? "", inicio: e.fecha_apertura, fin: e.fecha_cierre, codigo: e.codigo_apertura ?? "", tipo: e.tipo_evento ?? "", zona: e.ades ?? "", municipio: e.municipio ?? "", nodos: new Set(), filas: 0, clientes: 0, clientesEspeciales: 0, consumo: 0, dnaLibro: 0 };
      grupos.set(clave, g);
    }
    g.filas++;
    if (e.nodo) g.nodos.add(e.nodo);
    g.clientes += Number(e.clientes) || 0;
    g.clientesEspeciales += Number(e.clientes_especiales) || 0;
    g.consumo += Number(e.consumo) || 0;
    g.dnaLibro += Number(e.dna) || 0;
  }
  const lista = [...grupos.values()].sort((a, b) => a.inicio - b.inicio || String(a.evento).localeCompare(String(b.evento)) || a.circuito.localeCompare(b.circuito));
  // El número de incidencia debe ser único: el del evento si solo tiene una interrupción; si tiene varias, se numeran
  const porEvento = new Map();
  for (const g of lista) porEvento.set(g.evento, (porEvento.get(g.evento) ?? 0) + 1);
  const visto = new Map();
  return lista.map((g) => {
    const k = (visto.get(g.evento) ?? 0) + 1;
    visto.set(g.evento, k);
    return {
      nro: porEvento.get(g.evento) > 1 ? `${g.evento}/${k}` : g.evento,
      evento: g.evento,
      circuito: g.circuito,
      inicio: aTextoLocal(g.inicio),
      fin: aTextoLocal(g.fin),
      duracionMin: (g.fin - g.inicio) / 60000,
      codigo: g.codigo,
      tipo: g.tipo,
      zona: g.zona,
      municipio: g.municipio,
      nodos: g.nodos.size,
      filas: g.filas,
      clientes: g.clientes + g.clientesEspeciales,
      // Consumo medio (MWh por hora = MW) de los nodos afectados: es lo que de verdad se deja de atender
      consumo: g.consumo,
      dnaLibro: g.dnaLibro,
    };
  });
};

/**
 * Demanda: de la hoja de curva (un registro por circuito, fecha y hora) a una fila por circuito y fecha con los 24 períodos (hora 0 → p1).
 * Los valores vienen en kW y se pasan a MW (el módulo trabaja el DNA en MWh). Solo van los días con las 24 horas, para que un día
 * incompleto no meta ceros en la curva típica.
 * curvas: [{ circuito, fecha: 'YYYY-MM-DD', hora: 0..23, kw }]
 */
export const armarDemanda = (curvas, { divisor = 1000 } = {}) => {
  const dias = new Map();
  for (const c of curvas) {
    const clave = `${c.circuito}|${c.fecha}`;
    let d = dias.get(clave);
    if (!d) {
      d = { circuito: c.circuito, fecha: c.fecha, valores: new Array(24).fill(null) };
      dias.set(clave, d);
    }
    d.valores[c.hora] = Number(c.kw) / divisor;
  }
  let incompletos = 0;
  const filas = [];
  for (const d of dias.values()) {
    if (d.valores.every((v) => Number.isFinite(v))) filas.push(d);
    else incompletos++;
  }
  filas.sort((a, b) => a.circuito.localeCompare(b.circuito) || a.fecha.localeCompare(b.fecha));
  return { filas, incompletos };
};

/** Todo junto: { interrupciones, demanda, resumen }. */
export const armarEntradasDna = ({ eventos, curvas, avisos = [] }) => {
  const interrupciones = armarInterrupciones(eventos);
  const { filas: demanda, incompletos } = armarDemanda(curvas);
  const circuitosConDemanda = new Set(demanda.map((d) => d.circuito));
  const circuitosEventos = new Set(interrupciones.map((i) => i.circuito).filter(Boolean));
  return {
    interrupciones,
    demanda,
    resumen: {
      filasEventos: eventos.length,
      interrupciones: interrupciones.length,
      eventos: new Set(eventos.map((e) => e.evento)).size,
      fechasEventos: [...new Set(interrupciones.map((i) => i.inicio.slice(0, 10)))].sort(),
      circuitosConDemanda: circuitosConDemanda.size,
      diasDemanda: demanda.length,
      diasIncompletosOmitidos: incompletos,
      circuitosDeEventosConDemanda: [...circuitosEventos].filter((c) => circuitosConDemanda.has(c)).length,
      circuitosDeEventos: circuitosEventos.size,
      // DNA que trae el libro (consumo × horas): solo para contrastar con lo que calcula el módulo
      dnaLibro: interrupciones.reduce((s, i) => s + i.dnaLibro, 0),
      avisos,
    },
  };
};
