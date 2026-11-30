// Áreas de trabajo de un turno: pares (zona, sección) que la persona elige al iniciar el turno. Quien tiene el permiso «varias zonas» puede
// elegir más de una y cambiar entre ellas sin volver a iniciar el turno. Reglas puras, sin red ni base de datos (ver turnosAreas.test.js).

/** Cuántas áreas puede elegir una persona como máximo en un turno. */
export const MAX_AREAS = 30;

const idONull = (v) => (v == null || v === "" || Number(v) === 0 ? null : Number(v));

/**
 * Lo que manda la pantalla al iniciar el turno: { areas: [{ zona_id, seccion_id }] } o, como antes, { zona_id, seccion_id }.
 * Devuelve la lista sin repetidos (0 o vacío = «sin asignar», null), en el orden en que se eligieron. Siempre hay al menos una.
 */
export const normalizarAreas = (cuerpo = {}) => {
  const lista = Array.isArray(cuerpo.areas) && cuerpo.areas.length > 0 ? cuerpo.areas : [{ zona_id: cuerpo.zona_id, seccion_id: cuerpo.seccion_id }];
  const vistas = new Set();
  const salida = [];
  for (const a of lista) {
    const zona_id = idONull(a?.zona_id);
    const seccion_id = idONull(a?.seccion_id);
    const k = `${zona_id}:${seccion_id}`;
    if (vistas.has(k)) continue;
    vistas.add(k);
    salida.push({ zona_id, seccion_id });
  }
  return salida;
};
