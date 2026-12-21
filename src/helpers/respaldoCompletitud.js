// ¿Qué días de la ecuación de frontera llegaron incompletos? Los últimos días de la API / del archivo suelen
// traer muy pocos circuitos y la línea de Respaldo se hunde. No sirve comparar con TODOS los circuitos
// configurados (en la práctica nunca reportan todos), así que cada día se compara con lo habitual de los días
// completos anteriores: la mediana de circuitos de hasta `ventana` días.
export const UMBRAL_DIA_COMPLETO = 0.7;
export const VENTANA_REFERENCIA_DIAS = 30;

const mediana = (valores) => {
  if (!valores.length) return 0;
  const orden = [...valores].sort((a, b) => a - b);
  const m = Math.floor(orden.length / 2);
  return orden.length % 2 ? orden[m] : (orden[m - 1] + orden[m]) / 2;
};

/**
 * filas: [{ fecha: 'YYYY-MM-DD', circuitos: n }]. Devuelve Map fecha → { circuitos, referencia, incompleto }.
 */
export const clasificarDias = (filas, { umbral = UMBRAL_DIA_COMPLETO, ventana = VENTANA_REFERENCIA_DIAS } = {}) => {
  const orden = [...filas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const general = mediana(orden.map((f) => Number(f.circuitos)));
  const completos = []; // solo días completos: una racha de días a medias no debe bajar la referencia
  const resultado = new Map();
  for (const f of orden) {
    const circuitos = Number(f.circuitos);
    const referencia = mediana(completos.slice(-ventana)) || general;
    const incompleto = referencia > 0 && circuitos < referencia * umbral;
    if (!incompleto) completos.push(circuitos);
    resultado.set(f.fecha, { circuitos, referencia: Math.round(referencia), incompleto });
  }
  return resultado;
};

// Un día que el usuario decidió no mostrar sigue oculto mientras no lleguen MÁS circuitos que al decidirlo.
export const sigueOculto = (circuitosAlOcultar, circuitosAhora) =>
  circuitosAlOcultar != null && Number(circuitosAhora) <= Number(circuitosAlOcultar);
