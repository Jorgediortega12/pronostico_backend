// Permisos, turno vigente y alcance (zonas/secciones) del módulo "Entrega de turnos".
// Funciones puras, sin acceso a base de datos, para poder probarlas solas (ver turnosPermisos.test.js).
//
// Las reglas salen del sistema original (leídas del código, no supuestas):
//  - Todos los roles ven, crean, editan y finalizan registros, revisan tareas y transfieren turno.
//  - Solo el rol 1 anula (Delete) y rehabilita (Habilitar) registros, y solo el rol 1 usa el menú Administrativo.
//  - Informe diario (generar), su histórico y Gráficos: roles 1 y 2. Consultas: todos.

export const ROL = Object.freeze({
  RESPONSABLE_COR: 1,
  JEFE_TURNO_COR: 2,
  OPERADOR_MT: 3,
  OPERADOR_DESCARGO: 4,
});

export const NOMBRE_ROL = Object.freeze({ 1: "Responsable COR", 2: "Jefe de turno COR", 3: "Operador MT", 4: "Operador Descargo" });

const TODOS = Object.freeze([1, 2, 3, 4]);
const ROLES_1_Y_2 = Object.freeze([1, 2]);
const SOLO_ROL_1 = Object.freeze([1]);

export const PERMISOS = Object.freeze({
  "registros.ver": TODOS,
  "registros.crear": TODOS,
  "registros.editar": TODOS,
  "registros.finalizar": TODOS,
  "registros.anular": SOLO_ROL_1,
  "registros.habilitar": SOLO_ROL_1,
  "tareas.revisar": TODOS,
  "turno.transferir": TODOS,
  "entregas.ver": TODOS,
  "consultas.ver": TODOS,
  "informe.generar": ROLES_1_Y_2,
  "informe.historico": ROLES_1_Y_2,
  "graficos.ver": ROLES_1_Y_2,
  // Colaboración por tarea (nuevo): armar equipos y compartir tareas con ellos. El jefe de turno (2) y el Responsable COR (1).
  "equipos.gestionar": ROLES_1_Y_2,
  "admin.ver": SOLO_ROL_1,
  "admin.editar": SOLO_ROL_1,
  // Nuevo del diseño (el original no tiene auditoría). Se asigna al rol 1; confirmar con el negocio si "Jefe de COR" es el rol 1 o el 2.
  "auditoria.ver": SOLO_ROL_1,
});

export const tienePermiso = (rolId, permiso) => PERMISOS[permiso]?.includes(Number(rolId)) ?? false;
export const permisosDeRol = (rolId) => Object.keys(PERMISOS).filter((p) => tienePermiso(rolId, p));

// ── Turno vigente ─────────────────────────────────────────────────────────────────────────────────────────────────────
const aMinutos = (hhmmss) => {
  const [h, m] = String(hhmmss).split(":").map(Number);
  return h * 60 + m;
};

/** Minutos desde las 00:00 en hora de Colombia (la hora de operación no depende de la zona del servidor). */
export const minutosEnBogota = (fecha = new Date()) => {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(fecha);
  const h = Number(partes.find((p) => p.type === "hour").value);
  const m = Number(partes.find((p) => p.type === "minute").value);
  return h * 60 + m;
};

/**
 * Turno que corresponde a una hora. El inicio es inclusivo y el fin exclusivo (14:00 ya es TARDE).
 * Soporta turnos que cruzan la medianoche (AMANECIDA 22:00–06:00). Devuelve null si ninguno aplica.
 * En el original el turno lo elige la persona al ingresar; esto solo sirve para proponer el que corresponde.
 */
export const turnoVigente = (turnos, fecha = new Date()) => {
  const min = minutosEnBogota(fecha);
  return (
    turnos.find((t) => {
      const ini = aMinutos(t.hora_inicio);
      const fin = aMinutos(t.hora_fin);
      return ini <= fin ? min >= ini && min < fin : min >= ini || min < fin;
    }) ?? null
  );
};

/**
 * Instante en que termina el turno que se inicia en `ahora` (hora de Colombia, UTC-5 todo el año).
 * El fin es la próxima vez que el reloj marca `hora_fin`: AMANECIDA iniciada a las 23:00 termina a las 06:00 del día siguiente;
 * iniciada a las 03:00 termina a las 06:00 de ese mismo día. Una vez por turno: la selección de zona/sección/turno vence aquí.
 */
export const finDelTurno = (turno, ahora = new Date()) => {
  const DESFASE_MS = -5 * 3600 * 1000;
  const DIA_MS = 86400000;
  const local = ahora.getTime() + DESFASE_MS; // reloj de pared de Colombia expresado como si fuera UTC
  const inicioDia = Math.floor(local / DIA_MS) * DIA_MS;
  const minAhora = Math.floor((local - inicioDia) / 60000);
  const finMin = aMinutos(turno.hora_fin);
  const dias = finMin > minAhora ? 0 : 1;
  return new Date(inicioDia + dias * DIA_MS + finMin * 60000 - DESFASE_MS);
};

// ── Alcance por zona y sección ────────────────────────────────────────────────────────────────────────────────────────
/**
 * zonas: [{id, nombre, secciones: [{id, nombre}]}] activas. asignaciones: [{zona_id, seccion_id}] activas del usuario.
 * Sin asignaciones: sin restricción (como en el original, donde la validación de asignaciones estaba desactivada).
 * Con asignaciones: solo lo asignado; una asignación con sección vacía abarca toda la zona.
 */
export const construirAlcance = ({ asignaciones, zonas }) => {
  if (!asignaciones.length) return { restringido: false, zonas };
  const resultado = [];
  for (const z of zonas) {
    const propias = asignaciones.filter((a) => Number(a.zona_id) === z.id);
    if (!propias.length) continue;
    const todaLaZona = propias.some((a) => a.seccion_id == null);
    const ids = new Set(propias.filter((a) => a.seccion_id != null).map((a) => Number(a.seccion_id)));
    resultado.push({ ...z, secciones: todaLaZona ? z.secciones : z.secciones.filter((s) => ids.has(s.id)) });
  }
  return { restringido: true, zonas: resultado };
};

/** ¿Puede operar en esa zona/sección? null o 0 = "sin asignar", solo permitido a quien no tiene restricción. */
export const permiteAlcance = (alcance, zonaId, seccionId) => {
  const z = zonaId == null || Number(zonaId) === 0 ? null : Number(zonaId);
  const s = seccionId == null || Number(seccionId) === 0 ? null : Number(seccionId);
  if (z === null) return !alcance.restringido && s === null;
  const zona = alcance.zonas.find((x) => x.id === z);
  if (!zona) return false;
  return s === null ? true : zona.secciones.some((x) => x.id === s);
};
