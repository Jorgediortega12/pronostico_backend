// Reglas puras del tiempo real de Entrega de turnos: a quién llega un evento, qué dice un aviso y quién está viendo una tarea.
// Sin red ni base de datos, para poder probarlas solas (ver turnosEventos.test.js).

/** Tiempo (ms) que una persona sigue contando como «viendo la tarea» sin que su pantalla avise de nuevo. */
export const PRESENCIA_TTL_MS = 45000;

/**
 * ¿Le toca a esta conexión el evento? filtro: { todos: true } | { usuarios: [cod], roles: [rol_id], accesoTotal: true }.
 * Un filtro con usuarios, roles y/o accesoTotal llega a quien cumpla cualquiera de ellos. Un filtro vacío no llega a nadie.
 * accesoTotal llega a quien su rol le da «acceso total a las tareas» (de fábrica, el Responsable COR; como los roles se pueden crear, se decide por el
 * permiso y no por el número del rol): conexion.acceso_total.
 */
export const leCorresponde = (conexion, filtro = {}) => {
  if (filtro.todos) return true;
  if (filtro.accesoTotal && conexion.acceso_total) return true;
  if (Array.isArray(filtro.usuarios) && filtro.usuarios.some((c) => Number(c) === Number(conexion.cod))) return true;
  if (Array.isArray(filtro.roles) && filtro.roles.some((r) => Number(r) === Number(conexion.rol_id))) return true;
  return false;
};

const VERBO = Object.freeze({
  edicion: "editó",
  finalizacion: "finalizó",
  anulacion: "anuló",
  habilitacion: "volvió a dejar pendiente",
});

/** Texto del aviso de un cambio en una tarea: «Ana Pérez editó RTU perturbada 12». */
export const textoDeCambio = (accion, actorNombre, singular, id) => {
  const verbo = VERBO[accion];
  return verbo ? `${actorNombre} ${verbo} ${String(singular)} ${id}` : null;
};

export const textoDeCompartida = (actorNombre, singular, id) => `${actorNombre} te compartió ${String(singular)} ${id}`;

/** «Ana Pérez cambió tus permisos sobre RTU perturbada 12: ahora eres Colaborador». */
export const textoDePermisosCambiados = (actorNombre, singular, id, ahoraTexto) => `${actorNombre} cambió tus permisos sobre ${String(singular)} ${id}: ahora ${ahoraTexto}`;

export const textoDeAccesoQuitado = (actorNombre, singular, id) => `${actorNombre} te quitó el acceso a ${String(singular)} ${id}`;

export const textoDeTransferencia = (actorNombre, cantidad, numero) =>
  `${actorNombre} te transfirió ${cantidad === 1 ? "1 tarea" : `${cantidad} tareas`} (entrega N.° ${numero})`;

export const textoDeRecepcion = (actorNombre, numero) => `${actorNombre} confirmó que recibió el turno (entrega N.° ${numero})`;

/** Quiénes siguen «viendo» la tarea: las entradas con latido reciente. entradas: { cod: { nombre, editando, t } }. */
export const vigentes = (entradas, ahora = Date.now(), ttl = PRESENCIA_TTL_MS) =>
  Object.entries(entradas ?? {})
    .filter(([, e]) => e && ahora - Number(e.t) <= ttl)
    .map(([cod, e]) => ({ cod: Number(cod), nombre: e.nombre, editando: Boolean(e.editando) }))
    .sort((a, b) => a.cod - b.cod);

/** ¿Cambió algo que valga la pena avisar entre el estado anterior de una persona y el nuevo? (llegó, o empezó o dejó de editar). */
export const cambioDePresencia = (anterior, nuevo) => !anterior || Boolean(anterior.editando) !== Boolean(nuevo.editando);

/** Clave de la presencia en una tarea. */
export const clavePresencia = (empresa, modulo, id) => `turnos:presencia:${empresa}:${modulo}:${Number(id)}`;

/** Las personas que deben recibir el aviso de un cambio: quien tiene la tarea a cargo y quienes tienen permiso; nunca quien hizo el cambio. */
export const destinatariosDeAviso = ({ creador, receptor, conPermiso = [], actor }) => {
  const set = new Set([creador, receptor, ...conPermiso].filter((c) => c != null).map(Number));
  set.delete(Number(actor));
  return [...set];
};

/** Tiempo (ms) que una persona sigue «en línea» sin que su pantalla dé señal (el flujo en vivo da una cada ~25 s). */
export const EN_LINEA_TTL_MS = 70000;

/** Clave de quiénes están en línea en una empresa. */
export const claveEnLinea = (empresa) => `turnos:en-linea:${empresa}`;

/**
 * Quién está en línea y a quién se vio por última vez. entradas: { cod: { abierto, t } } (abierto = tiene el módulo abierto; t = última señal).
 * Una persona está en línea si tiene el módulo abierto y su última señal es reciente. El resto queda con la hora en que se la vio por última vez.
 */
export const estadoEnLinea = (entradas, ahora = Date.now(), ttl = EN_LINEA_TTL_MS) => {
  const enLinea = [];
  const visto = {};
  for (const [cod, e] of Object.entries(entradas ?? {})) {
    if (!e || !Number.isFinite(Number(e.t))) continue;
    if (e.abierto && ahora - Number(e.t) <= ttl) enLinea.push(Number(cod));
    else visto[Number(cod)] = Number(e.t);
  }
  return { en_linea: enLinea.sort((a, b) => a - b), visto };
};
