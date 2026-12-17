/**
 * Curvas típicas de demanda por tipo de día (Actualización de datos).
 *
 * Funciones puras (sin base de datos) para poder probarlas solas:
 *  - Clasificación de calendario: primero los festivos del mercado; después, domingo -> FESTIVO,
 *    sábado -> SABADO y lunes a viernes -> ORDINARIO. No depende de la marca típico/atípico.
 *  - Días elegibles: con los 24 periodos válidos y sin marca de atípico.
 *  - Perfil: mediana de los valores elegibles de cada periodo.
 */
import { createHash } from "node:crypto";

export const TIPOS_DIA = ["ORDINARIO", "SABADO", "FESTIVO"];
export const PERIODOS = 24;
export const MINIMO_MUESTRA_POR_DEFECTO = 3;
export const METODO = "mediana";
export const UNIDAD = "MWh";

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** true si es una fecha AAAA-MM-DD que existe en el calendario. */
export const esFechaIso = (valor) => {
  if (typeof valor !== "string" || !FECHA_ISO.test(valor)) return false;
  const [y, m, d] = valor.split("-").map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
};

/** Día de la semana (0 = domingo … 6 = sábado) tomado de la fecha escrita, sin zona horaria. */
export const diaSemana = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** Todas las fechas del rango, inclusive. */
export const fechasDelRango = (desde, hasta) => {
  const [y, m, d] = desde.split("-").map(Number);
  const out = [];
  for (let t = Date.UTC(y, m - 1, d); ; t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (iso > hasta) break;
    out.push(iso);
  }
  return out;
};

/** Festivos primero (también si caen en sábado o domingo), luego sábado y por último lunes a viernes. */
export const clasificarTipoDia = (iso, festivos) => {
  const dow = diaSemana(iso);
  if (dow === 0 || festivos.has(iso)) return "FESTIVO";
  if (dow === 6) return "SABADO";
  return "ORDINARIO";
};

const esNumeroValido = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));

/** Los 24 periodos como números, o null si falta alguno o no es un número. */
export const periodosCompletos = (fila) => {
  const out = [];
  for (let i = 1; i <= PERIODOS; i++) {
    const v = fila[`p${i}`];
    if (!esNumeroValido(v)) return null;
    out.push(Number(v));
  }
  return out;
};

export const esAtipico = (estado) => String(estado ?? "").trim().toLowerCase().replace(/[íi]/g, "i") === "atipico";

export const mediana = (valores) => {
  const v = [...valores].sort((a, b) => a - b);
  const n = v.length;
  if (n === 0) return null;
  return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
};

const huella = (texto) => createHash("sha1").update(texto).digest("hex").slice(0, 10);

/**
 * @param {{filas: object[], festivos: string[], desde: string, hasta: string, maxDiasPorTipo?: number|null, minimoMuestra?: number}} p
 * filas: filas de actualizaciondatos del mercado (fecha AAAA-MM-DD, estado, p1..p24).
 */
export const calcularCurvasTipicas = ({
  filas,
  festivos,
  desde,
  hasta,
  maxDiasPorTipo = null,
  minimoMuestra = MINIMO_MUESTRA_POR_DEFECTO,
}) => {
  const setFestivos = new Set(festivos);
  const porFecha = new Map(filas.map((f) => [f.fecha, f]));
  const grupos = Object.fromEntries(TIPOS_DIA.map((t) => [t, { elegibles: [], excluidas: [] }]));

  for (const fecha of fechasDelRango(desde, hasta)) {
    const tipo = clasificarTipoDia(fecha, setFestivos);
    const fila = porFecha.get(fecha);
    if (!fila) {
      grupos[tipo].excluidas.push({ fecha, motivo: "sin_registro" });
      continue;
    }
    if (esAtipico(fila.estado)) {
      grupos[tipo].excluidas.push({ fecha, motivo: "atipico" });
      continue;
    }
    const periodos = periodosCompletos(fila);
    if (!periodos) {
      grupos[tipo].excluidas.push({ fecha, motivo: "incompleto" });
      continue;
    }
    grupos[tipo].elegibles.push({ fecha, periodos });
  }

  const categorias = TIPOS_DIA.map((tipo) => {
    const { elegibles, excluidas } = grupos[tipo];
    let usados = elegibles;
    const limite = Number.isInteger(maxDiasPorTipo) && maxDiasPorTipo > 0 ? maxDiasPorTipo : null;
    if (limite && elegibles.length > limite) {
      // Se conservan los días elegibles más recientes del rango.
      usados = elegibles.slice(-limite);
      for (const d of elegibles.slice(0, elegibles.length - limite)) {
        excluidas.push({ fecha: d.fecha, motivo: "fuera_del_maximo" });
      }
    }
    excluidas.sort((a, b) => a.fecha.localeCompare(b.fecha));
    const n = usados.length;
    const valores = n
      ? Array.from({ length: PERIODOS }, (_, i) => mediana(usados.map((d) => d.periodos[i])))
      : null;
    return {
      tipo,
      n,
      muestraLimitada: n > 0 && n < minimoMuestra,
      fechasUsadas: usados.map((d) => d.fecha),
      dias: usados,
      excluidas,
      valores,
    };
  });

  return {
    desde,
    hasta,
    unidad: UNIDAD,
    metodo: METODO,
    minimoMuestra,
    maxDiasPorTipo: Number.isInteger(maxDiasPorTipo) && maxDiasPorTipo > 0 ? maxDiasPorTipo : null,
    versionDatos: huella(
      filas
        .map((f) => `${f.fecha}|${f.estado ?? ""}|${Array.from({ length: PERIODOS }, (_, i) => f[`p${i + 1}`]).join(",")}`)
        .join("\n"),
    ),
    versionCalendario: huella([...setFestivos].sort().join(",")),
    categorias,
  };
};
