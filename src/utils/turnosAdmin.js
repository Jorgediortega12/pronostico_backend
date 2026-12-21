// Reglas puras de la Administración COR de Entrega de turnos (sin base de datos): nombres, horas y consistencia de los turnos.
// Se prueban en turnosAdmin.test.js.

const dos = (n) => String(n).padStart(2, "0");

/** Nombre sin mayúsculas, tildes ni espacios de más: sirve para saber si dos nombres son «el mismo». */
export const clave = (texto) =>
  String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Nombre recortado y con un solo espacio entre palabras. Devuelve { valor } o { error }. */
export const limpiarNombre = (texto, etiqueta, max = 100) => {
  const valor = String(texto ?? "").replace(/\s+/g, " ").trim();
  if (!valor) return { error: `${etiqueta} es obligatorio.` };
  if (valor.length > max) return { error: `${etiqueta} admite máximo ${max} caracteres.` };
  if (/[\u0000-\u001f]/.test(valor)) return { error: `${etiqueta} tiene caracteres no permitidos.` };
  return { valor };
};

/** "6:00", "06:00" o "06:00:00" -> minutos desde las 00:00; null si no es una hora válida. */
export const aMinutos = (texto) => {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(texto ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  const s = m[3] === undefined ? 0 : Number(m[3]);
  return h <= 23 && mi <= 59 && s <= 59 ? h * 60 + mi : null;
};

/** Minutos desde las 00:00 -> "HH:MM:00" (como se guarda en la base). */
export const deMinutos = (min) => `${dos(Math.floor(min / 60) % 24)}:${dos(min % 60)}:00`;

const corto = (min) => `${dos(Math.floor(min / 60) % 24)}:${dos(min % 60)}`;

/** Minutos del día [0, 1440) que ocupa un turno; soporta el que cruza la medianoche. */
const ocupa = (ini, fin) => {
  const minutos = [];
  for (let m = ini; m !== fin; m = (m + 1) % 1440) minutos.push(m);
  return minutos;
};

/**
 * Revisa el conjunto de turnos de una empresa. Cada turno: { id?, nombre, hora_inicio, hora_fin }.
 * Errores (impiden guardar): hora inválida, inicio igual al fin, nombre repetido, turnos que se cruzan.
 * Avisos (se puede guardar): horas del día que ningún turno cubre.
 * Devuelve { errores: string[], avisos: string[] }.
 */
export const analizarTurnos = (turnos) => {
  const errores = [];
  const avisos = [];
  const validos = [];

  for (const t of turnos) {
    const nombre = String(t.nombre ?? "").trim() || "(sin nombre)";
    const ini = aMinutos(t.hora_inicio);
    const fin = aMinutos(t.hora_fin);
    if (ini === null || fin === null) {
      errores.push(`${nombre}: la hora de inicio y la de fin deben tener el formato HH:MM.`);
      continue;
    }
    if (ini === fin) {
      errores.push(`${nombre}: el inicio y el fin no pueden ser la misma hora.`);
      continue;
    }
    validos.push({ nombre, ini, fin });
  }

  const vistos = new Map();
  for (const t of validos) {
    const k = clave(t.nombre);
    if (vistos.has(k)) errores.push(`Hay dos turnos llamados «${t.nombre}».`);
    vistos.set(k, true);
  }

  const cuenta = new Array(1440).fill(0);
  for (const t of validos) for (const m of ocupa(t.ini, t.fin)) cuenta[m]++;

  const cruces = new Set();
  for (let a = 0; a < validos.length; a++) {
    for (let b = a + 1; b < validos.length; b++) {
      const ocupaA = new Set(ocupa(validos[a].ini, validos[a].fin));
      if (ocupa(validos[b].ini, validos[b].fin).some((m) => ocupaA.has(m))) cruces.add(`${validos[a].nombre}|${validos[b].nombre}`);
    }
  }
  for (const par of cruces) {
    const [x, y] = par.split("|");
    errores.push(`Los turnos «${x}» y «${y}» se cruzan en el horario.`);
  }

  if (validos.length > 0 && cruces.size === 0) {
    // Tramos del día sin turno (se recorren dando la vuelta a medianoche para unir el final con el comienzo).
    const libres = [];
    const inicio = cuenta.findIndex((c) => c > 0);
    if (inicio >= 0) {
      let desde = null;
      for (let i = 0; i <= 1440; i++) {
        const m = (inicio + i) % 1440;
        const vacio = i < 1440 && cuenta[m] === 0;
        if (vacio && desde === null) desde = m;
        if (!vacio && desde !== null) {
          libres.push(`${corto(desde)}–${corto(m)}`);
          desde = null;
        }
      }
    }
    if (inicio < 0) avisos.push("No hay ningún turno que cubra el día.");
    else if (libres.length) avisos.push(`Ningún turno cubre ${libres.join(", ")}: quien inicie su turno en ese horario no tendrá uno sugerido.`);
  }

  return { errores, avisos };
};

/** Columnas de una fila de detalle de un STR. Son texto libre, como en el sistema original. */
const CAMPOS_DETALLE_STR = [
  ["porcentaje_carga", "El porcentaje de carga"],
  ["etapa_actuada", "La etapa actuada"],
  ["tiempo_disparo", "El tiempo de disparo"],
];

/** Fila de detalle de un STR: recorta los textos y deja en null los vacíos; al menos uno debe tener valor. Devuelve { valor } o { error }. */
export const limpiarDetalleStr = (detalle, max = 50) => {
  const valor = {};
  for (const [campo, etiqueta] of CAMPOS_DETALLE_STR) {
    const texto = String(detalle?.[campo] ?? "").replace(/\s+/g, " ").trim();
    if (texto.length > max) return { error: `${etiqueta} admite máximo ${max} caracteres.` };
    if (/[\u0000-\u001f]/.test(texto)) return { error: `${etiqueta} tiene caracteres no permitidos.` };
    valor[campo] = texto || null;
  }
  if (!Object.values(valor).some(Boolean)) return { error: "Escribe al menos el porcentaje de carga, la etapa actuada o el tiempo de disparo." };
  return { valor };
};

/** Las prioridades y sus tipos de alarma salen de parámetros con estos tipos: «Prioridad» y «Prioridad<n>». */
export const TIPO_PRIORIDAD = "Prioridad";
export const esTipoDeAlarma = (tipo) => /^Prioridad\d+$/.test(String(tipo ?? ""));
export const tipoDeAlarmaDe = (valorPrioridad) => `${TIPO_PRIORIDAD}${Number(valorPrioridad)}`;

/** Turnos que se proponen al empezar de cero (los del original). */
export const TURNOS_SUGERIDOS = Object.freeze([
  { nombre: "AMANECIDA", hora_inicio: "22:00", hora_fin: "06:00" },
  { nombre: "MAÑANA", hora_inicio: "06:00", hora_fin: "14:00" },
  { nombre: "TARDE", hora_inicio: "14:00", hora_fin: "22:00" },
]);
