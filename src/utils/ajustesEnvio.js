// Envío de una corrida aprobada de la Mesa de ajustes a Pronósticos (preview o sesión). Puro: sin I/O.
// Contrato de datos: `final_curves` de EPM = { "YYYY-MM-DD": [24 números] }  ->  filas p1..p24 de previews/sesiones.

export const ORIGEN_MESA = "mesa_ajustes";
export const DESTINOS = Object.freeze(["preview", "sesion"]);
export const N_PERIODOS = 24;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Convierte `final_curves` en filas ordenadas por fecha: [{ fecha, valores:[24] }].
 * Lanza Error (mensaje para el usuario) si no hay fechas, una fecha no es ISO o algún valor no es un número finito.
 */
export function curvasAFilas(curvas) {
  if (!curvas || typeof curvas !== "object" || Array.isArray(curvas)) {
    throw new Error("La corrida no trae curva final");
  }
  const fechas = Object.keys(curvas).sort();
  if (fechas.length === 0) throw new Error("La corrida no trae curva final");
  return fechas.map((fecha) => {
    if (!FECHA.test(fecha)) throw new Error(`Fecha inválida en la curva final: ${fecha}`);
    const lista = curvas[fecha];
    if (!Array.isArray(lista) || lista.length !== N_PERIODOS) {
      throw new Error(`La curva del ${fecha} no tiene ${N_PERIODOS} periodos`);
    }
    const valores = lista.map((v) => (typeof v === "number" ? v : v === null || v === "" ? NaN : Number(v)));
    if (valores.some((v) => !Number.isFinite(v))) {
      throw new Error(`La curva del ${fecha} tiene periodos sin valor`);
    }
    return { fecha, valores };
  });
}

const MS_DIA = 86_400_000;
const aMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const aIso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Primer día de la ventana reportada: última fecha - 6 días (como `exportarBulk`: ahí empiezan los 7 días `'P'`). */
export const inicioVentanaReportada = (filas) => aIso(aMs(filas[filas.length - 1].fecha) - 6 * MS_DIA);

/**
 * Nombre como en Pronósticos: `{ucp}AGTE{dd}{mm}` (sesión) / `PREVIEW{ucp}AGTE{dd}{mm}` (preview). dd = día de la ventana
 * reportada (última fecha - 6), mm = mes de la primera fecha; la versión se calcula aparte (máxima existente + 1).
 * EPM entrega la curva final desde el día siguiente al corte hasta el domingo (p. ej. 15 días), no solo la semana.
 */
export function nombrePronostico({ ucp, destino }, filas) {
  const dia = inicioVentanaReportada(filas).slice(8, 10);
  const mes = filas[0].fecha.slice(5, 7);
  const base = `${ucp}AGTE${dia}${mes}`;
  return destino === "preview" ? `PREVIEW${base}` : base;
}

/** Tipo de fila de una sesión: `'P'` los últimos 7 días (lo reportado) y `'PM'` los anteriores (lo que pone el modelo). */
export const tipoFilaSesion = (fecha, filas) => (fecha >= inicioVentanaReportada(filas) ? "P" : "PM");

/** Rango de fechas de la corrida (primera y última). */
export function rangoDeFilas(filas) {
  return { fechainicio: filas[0].fecha, fechafin: filas[filas.length - 1].fecha };
}
