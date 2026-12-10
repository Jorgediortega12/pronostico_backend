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

/**
 * Nombre y rango como en Pronósticos: `{ucp}AGTE{dd}{mm}` (sesión) / `PREVIEW{ucp}AGTE{dd}{mm}` (preview), con dd/mm del primer
 * día de la ventana de 7 días (= semana_inicio) y la versión se calcula aparte (máxima existente + 1).
 */
export function nombrePronostico({ ucp, destino }, filas) {
  const [, , mes, dia] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(filas[0].fecha);
  const base = `${ucp}AGTE${dia}${mes}`;
  return destino === "preview" ? `PREVIEW${base}` : base;
}

/** Rango de fechas de la corrida (primera y última). */
export function rangoDeFilas(filas) {
  return { fechainicio: filas[0].fecha, fechafin: filas[filas.length - 1].fecha };
}
