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

/**
 * Varias áreas en una consulta: «2:3,2:4» (zona:sección). 0 o vacío = «sin asignar»; «2» o «2:0» = toda la zona.
 * Devuelve [{ zonaId, seccionId }] sin repetidos, null si no vienen áreas, o { error } si algo no es válido.
 */
export const leerAreasConsulta = (valor) => {
  if (valor == null || valor === "") return null;
  const trozos = (Array.isArray(valor) ? valor : String(valor).split(",")).map((t) => String(t).trim()).filter(Boolean);
  if (trozos.length === 0) return null;
  if (trozos.length > MAX_AREAS) return { error: `Puedes consultar hasta ${MAX_AREAS} zonas y secciones a la vez.` };
  const vistas = new Set();
  const salida = [];
  for (const t of trozos) {
    const [z, s = ""] = t.split(":");
    if (!/^\d+$/.test(z) || !/^\d*$/.test(s)) return { error: "Las zonas y secciones indicadas no son válidas." };
    const zonaId = idONull(z);
    const seccionId = zonaId === null ? null : idONull(s);
    const k = `${zonaId}:${seccionId}`;
    if (vistas.has(k)) continue;
    vistas.add(k);
    salida.push({ zonaId, seccionId });
  }
  return salida;
};
