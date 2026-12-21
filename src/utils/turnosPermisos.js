// Permisos, turno vigente y alcance (zonas/secciones) del módulo "Entrega de turnos".
// Funciones puras, sin acceso a base de datos, para poder probarlas solas (ver turnosPermisos.test.js).
//
// Las reglas salen del sistema original (leídas del código, no supuestas):
//  - Todos los roles ven, crean, editan y finalizan registros, revisan tareas y transfieren turno.
//  - Solo el rol 1 anula (Delete) y rehabilita (Habilitar) registros, y solo el rol 1 usa el menú Administrativo.
//  - Informe diario (generar), su histórico y Gráficos: roles 1 y 2. Consultas: todos.

import { MODULOS } from "./turnosModulos.js";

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

export const ROLES = Object.freeze([1, 2, 3, 4]);

/** Los 4 roles con que nace el módulo (ids 1 a 4). Desde Configuración se pueden crear más roles (ids siguientes); estos no se pueden eliminar. */
export const ROLES_DE_FABRICA = Object.freeze(ROLES.map((id) => ({ id, nombre: NOMBRE_ROL[id] })));

/** Grupos en que se muestran los permisos en la pantalla de Configuración. */
export const GRUPOS_PERMISO = Object.freeze({
  registros: "Registros (eventos y tareas)",
  modulos: "Módulos de registro que ve cada rol",
  turno: "Turno y entregas",
  informes: "Informes y consultas",
  colaboracion: "Colaboración por tarea",
  compartir_con: "A quién puede dar permisos sobre una tarea",
  administracion: "Administración",
});

/**
 * Catálogo de permisos del módulo. `roles` son los roles que lo tienen DE FÁBRICA: lo que se ve en la pantalla de Configuración
 * («Permisos por rol») parte de esto y solo se guardan las diferencias. Reglas del sistema original: todos los roles ven, crean, editan y
 * finalizan registros, revisan tareas y transfieren turno; solo el rol 1 anula, rehabilita y administra; informe diario, histórico y gráficos:
 * roles 1 y 2; consultas: todos. Lo de colaboración por tarea es nuevo.
 */
export const CATALOGO_PERMISOS = Object.freeze([
  { clave: "registros.ver", grupo: "registros", etiqueta: "Ver registros", descripcion: "Entrar a los módulos de registro y ver las tareas de su zona.", roles: TODOS },
  { clave: "registros.crear", grupo: "registros", etiqueta: "Crear registros", descripcion: "Registrar eventos y tareas nuevas.", roles: TODOS },
  { clave: "registros.editar", grupo: "registros", etiqueta: "Editar registros", descripcion: "Cambiar los datos de un registro abierto.", roles: TODOS },
  { clave: "registros.finalizar", grupo: "registros", etiqueta: "Finalizar registros", descripcion: "Cerrar un registro con su fecha de fin.", roles: TODOS },
  { clave: "registros.otros_turnos", grupo: "registros", etiqueta: "Ver tareas de otros turnos", descripcion: "Ver en los listados las tareas creadas en cualquier turno. Sin este permiso solo ve las del turno que inició, las que creó o tiene a cargo y las que le compartieron.", roles: TODOS },
  { clave: "registros.anular", grupo: "registros", etiqueta: "Anular (eliminar) registros", descripcion: "Anular un registro. Solo se deshace con «Volver a habilitar».", roles: SOLO_ROL_1 },
  { clave: "registros.habilitar", grupo: "registros", etiqueta: "Volver a habilitar registros", descripcion: "Dejar de nuevo pendiente un registro resuelto o anulado.", roles: SOLO_ROL_1 },
  // Qué módulos de registro operativo ve cada rol (menú y acceso por URL o API). Nuevo: el original muestra los mismos a todos los roles.
  ...Object.values(MODULOS).map((m) => ({ clave: `modulo.${m.clave}`, grupo: "modulos", etiqueta: m.titulo, descripcion: "Aparece en el menú y se puede abrir. Sin este permiso el rol no lo ve ni lo abre por la dirección.", roles: TODOS })),
  { clave: "tareas.revisar", grupo: "turno", etiqueta: "Revisar tareas recibidas", descripcion: "Marcar como revisadas las tareas que le transfirieron.", roles: TODOS },
  { clave: "turno.varias_zonas", grupo: "turno", etiqueta: "Trabajar en varias zonas y secciones", descripcion: "Al iniciar el turno elige varias zonas y secciones y cambia entre ellas sin volver a iniciar el turno.", roles: ROLES_1_Y_2 },
  { clave: "turno.transferir", grupo: "turno", etiqueta: "Transferir turno", descripcion: "Pasar sus tareas a otra persona al terminar el turno.", roles: TODOS },
  { clave: "entregas.ver", grupo: "turno", etiqueta: "Ver entregas", descripcion: "Consultar las entregas de turno hechas.", roles: TODOS },
  { clave: "entregas.ver_todas", grupo: "turno", etiqueta: "Ver todas las entregas", descripcion: "Ver las entregas de otras personas en las zonas donde puede operar, no solo las que envió o recibió. Requiere «Ver entregas».", roles: SOLO_ROL_1 },
  { clave: "turno.reportar_todo", grupo: "turno", etiqueta: "Reportar y transferir todo lo del turno", descripcion: "Incluir en el informe diario y en la transferencia las tareas abiertas que otra persona creó en la zona desde que inició su turno y que nadie tiene a cargo (no solo las que creó o tiene a cargo). No toca las que ya están a cargo de alguien más.", roles: ROLES_1_Y_2 },
  { clave: "turno.constancia", grupo: "turno", etiqueta: "Dejar constancia de lo finalizado en el turno", descripcion: "Incluir en el informe diario y en la transferencia las tareas ya finalizadas, solo para que quede la trazabilidad (salen con fondo verde claro y no cambian de responsable).", roles: ROLES_1_Y_2 },
  { clave: "consultas.ver", grupo: "informes", etiqueta: "Consultas", descripcion: "Usar las consultas del módulo.", roles: TODOS },
  { clave: "informe.generar", grupo: "informes", etiqueta: "Generar el informe diario", descripcion: "Generar el informe diario y decidir qué tareas entran en él.", roles: ROLES_1_Y_2 },
  { clave: "informe.historico", grupo: "informes", etiqueta: "Ver el histórico de informes", descripcion: "Descargar informes diarios ya generados.", roles: ROLES_1_Y_2 },
  { clave: "graficos.ver", grupo: "informes", etiqueta: "Ver gráficos", descripcion: "Entrar a los gráficos del módulo.", roles: ROLES_1_Y_2 },
  { clave: "equipos.gestionar", grupo: "colaboracion", etiqueta: "Armar equipos", descripcion: "Crear y editar equipos de personas para darles permisos juntos.", roles: ROLES_1_Y_2 },
  { clave: "tareas.compartir", grupo: "colaboracion", etiqueta: "Compartir las tareas que creó o tiene a cargo", descripcion: "Restringir una tarea, dar permisos sobre ella a personas o equipos y volver a abrirla a todos.", roles: ROLES_1_Y_2 },
  { clave: "tareas.transferir_ajenas", grupo: "colaboracion", etiqueta: "Transferir tareas restringidas ajenas", descripcion: "Transferir una tarea restringida que no está a su cargo.", roles: SOLO_ROL_1 },
  { clave: "tareas.acceso_total", grupo: "colaboracion", etiqueta: "Acceso total a las tareas", descripcion: "Ver y operar cualquier tarea y cambiar quién accede, aunque esté restringida.", roles: SOLO_ROL_1 },
  { clave: "compartir_con.1", grupo: "compartir_con", etiqueta: "Responsable COR", descripcion: "Puede darle permisos sobre una tarea a un Responsable COR.", roles: SOLO_ROL_1 },
  { clave: "compartir_con.2", grupo: "compartir_con", etiqueta: "Jefe de turno COR", descripcion: "Puede darle permisos sobre una tarea a otro Jefe de turno COR (invitarlo a colaborar).", roles: ROLES_1_Y_2 },
  { clave: "compartir_con.3", grupo: "compartir_con", etiqueta: "Operador MT", descripcion: "Puede darle permisos sobre una tarea a un Operador MT.", roles: TODOS },
  { clave: "compartir_con.4", grupo: "compartir_con", etiqueta: "Operador Descargo", descripcion: "Puede darle permisos sobre una tarea a un Operador Descargo.", roles: TODOS },
  { clave: "admin.ver", grupo: "administracion", etiqueta: "Ver la Configuración", descripcion: "Entrar a la pantalla de Configuración del módulo.", roles: SOLO_ROL_1 },
  { clave: "admin.editar", grupo: "administracion", etiqueta: "Cambiar la Configuración", descripcion: "Editar zonas, turnos, regiones, personas, roles y estos permisos.", roles: SOLO_ROL_1 },
  // Nuevo del diseño (el original no tiene auditoría). Se asigna al rol 1; confirmar con el negocio si «Jefe de COR» es el rol 1 o el 2.
  { clave: "auditoria.ver", grupo: "administracion", etiqueta: "Ver la auditoría", descripcion: "Consultar quién hizo qué en el módulo.", roles: SOLO_ROL_1 },
]);

/** permiso -> roles que lo tienen de fábrica (la forma en que se definía antes de poder editarlo). */
export const PERMISOS = Object.freeze(Object.fromEntries(CATALOGO_PERMISOS.map((p) => [p.clave, p.roles])));

/**
 * Un permiso que existe: está en el catálogo o es «a quién puede dar permisos» de algún rol (compartir_con.<id>), porque los roles se pueden crear
 * desde la pantalla y cada uno trae su propia casilla.
 */
export const esPermisoConocido = (clave) => clave in PERMISOS || /^compartir_con\.\d+$/.test(String(clave));

/**
 * El catálogo para un conjunto de roles ([{ id, nombre }]): lo mismo que CATALOGO_PERMISOS pero con una casilla «A quién puede dar permisos» por
 * cada rol existente, con su nombre actual. De fábrica, un rol creado después no la tiene marcada para nadie.
 */
export const catalogoDePermisos = (roles = ROLES_DE_FABRICA) => {
  const compartir = roles.map((r) => ({
    clave: `compartir_con.${r.id}`,
    grupo: "compartir_con",
    etiqueta: r.nombre,
    descripcion: `Puede darle permisos sobre una tarea a alguien con el rol «${r.nombre}».`,
    roles: PERMISOS[`compartir_con.${r.id}`] ?? [],
  }));
  const salida = [];
  let puestos = false;
  for (const p of CATALOGO_PERMISOS) {
    if (p.grupo !== "compartir_con") salida.push(p);
    else if (!puestos) {
      salida.push(...compartir);
      puestos = true;
    }
  }
  return salida;
};

export const tienePermiso = (rolId, permiso) => PERMISOS[permiso]?.includes(Number(rolId)) ?? false;
export const permisosDeRol = (rolId) => Object.keys(PERMISOS).filter((p) => tienePermiso(rolId, p));

// ── Permisos editables por rol ────────────────────────────────────────────────────────────────────────────────────────
// Se guardan solo las DIFERENCIAS contra lo de fábrica: filas { rol_id, permiso, permitido }. Sin filas, todo queda como siempre.

/** Lo que el Responsable COR (rol 1) no puede quitarse, para no quedarse sin entrar a la Configuración. */
export const BLOQUEADOS_ROL_1 = Object.freeze(["admin.ver", "admin.editar"]);

/** Permisos que no tienen sentido sin poder ver los registros. */
export const REQUIEREN_VER = Object.freeze(["registros.crear", "registros.editar", "registros.finalizar", "registros.anular", "registros.habilitar"]);

/** Los permisos de un rol de fábrica. */
export const permisosPorDefecto = (rolId) => new Set(permisosDeRol(rolId));

/** Los permisos de un rol una vez aplicadas las diferencias guardadas (solo cuentan los del catálogo). */
export const resolverPermisos = (rolId, ajustes = []) => {
  const efectivos = permisosPorDefecto(rolId);
  const propios = ajustes.filter((a) => Number(a.rol_id) === Number(rolId));
  for (const a of propios) {
    if (!esPermisoConocido(a.permiso)) continue;
    if (a.permitido) efectivos.add(a.permiso);
    else efectivos.delete(a.permiso);
  }
  // Un rol creado antes de que existieran los módulos por rol no tiene ninguna fila de módulos: sigue viendo todos los que ya veía (si puede ver registros).
  if (efectivos.has("registros.ver") && !propios.some((a) => String(a.permiso).startsWith("modulo."))) for (const m of Object.values(MODULOS)) efectivos.add(`modulo.${m.clave}`);
  return efectivos;
};

/** Los módulos de registro que un conjunto de permisos deja ver (en el orden del catálogo de módulos). */
export const modulosPermitidos = (permisos) => (permisos.has("registros.ver") ? Object.values(MODULOS).filter((m) => permisos.has(`modulo.${m.clave}`)) : []);

export const permisoDeModulo = (clave) => `modulo.${clave}`;

/** { rolId: [claves...] } con lo que tiene cada rol hoy. `roles`: los ids de los roles que existen (por defecto, los 4 de fábrica). */
export const matrizEfectiva = (ajustes = [], roles = ROLES) => Object.fromEntries(roles.map((r) => [r, [...resolverPermisos(r, ajustes)]]));

/**
 * La matriz que mandó la pantalla ({ "1": [claves], ... }) -> sus diferencias contra lo de fábrica, listas para guardar.
 * `roles`: ids de los roles que existen; `claves`: los permisos que existen (catalogoDePermisos). Un rol creado después parte sin permisos de fábrica,
 * así que todo lo que tiene queda guardado.
 */
export const diferenciasContraFabrica = (matriz, roles = ROLES, claves = Object.keys(PERMISOS)) => {
  const filas = [];
  for (const rol of roles) {
    const tiene = new Set(matriz[rol]);
    for (const p of claves) {
      const defecto = (PERMISOS[p] ?? []).includes(rol);
      if (tiene.has(p) !== defecto) filas.push({ rol_id: rol, permiso: p, permitido: tiene.has(p) });
    }
  }
  return filas;
};

/**
 * Valida la matriz completa para los roles que existen (`roles`: [{ id, nombre }], por defecto los 4 de fábrica).
 * Devuelve { matriz } normalizada (sin repetidos, en el orden del catálogo) o { error }.
 */
export const validarMatriz = (matriz, roles = ROLES_DE_FABRICA) => {
  if (!matriz || typeof matriz !== "object" || Array.isArray(matriz)) return { error: "Falta la matriz de permisos." };
  const catalogo = catalogoDePermisos(roles);
  const claves = new Set(catalogo.map((c) => c.clave));
  const salida = {};
  for (const r of roles) {
    const rol = r.id;
    const lista = matriz[rol] ?? matriz[String(rol)];
    if (!Array.isArray(lista)) return { error: `Falta la lista de permisos del rol «${r.nombre}».` };
    for (const p of lista) if (!claves.has(p)) return { error: `El permiso «${String(p).slice(0, 40)}» no existe.` };
    const tiene = new Set(lista);
    if (rol === 1) for (const p of BLOQUEADOS_ROL_1) tiene.add(p);
    if (!tiene.has("registros.ver")) {
      const sobran = REQUIEREN_VER.filter((p) => tiene.has(p));
      if (sobran.length) return { error: `${r.nombre}: para poder ${sobran.map((p) => catalogo.find((c) => c.clave === p).etiqueta.toLowerCase()).join(", ")} también debe poder ver registros.` };
    }
    salida[rol] = catalogo.map((c) => c.clave).filter((c) => tiene.has(c));
  }
  return { matriz: salida };
};

/** ¿Puede esta persona dar permisos sobre una tarea a alguien de ese rol? (casillas «A quién puede dar permisos»; acceso total = a cualquiera). */
export const puedeDarPermisosA = (permisosRol, rolPersona) => permisosRol.has("tareas.acceso_total") || permisosRol.has(`compartir_con.${Number(rolPersona)}`);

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

/**
 * Instante en que empezó el turno que está en curso en `ahora` (hora de Colombia, UTC-5 todo el año): la última vez que el reloj marcó `hora_inicio`.
 * AMANECIDA a las 03:00 empezó a las 22:00 del día anterior; MAÑANA a las 09:00 empezó a las 06:00 de ese mismo día.
 */
export const inicioDelTurno = (turno, ahora = new Date()) => {
  const DESFASE_MS = -5 * 3600 * 1000;
  const DIA_MS = 86400000;
  const local = ahora.getTime() + DESFASE_MS;
  const inicioDia = Math.floor(local / DIA_MS) * DIA_MS;
  const minAhora = Math.floor((local - inicioDia) / 60000);
  const iniMin = aMinutos(turno.hora_inicio);
  const dias = iniMin <= minAhora ? 0 : -1;
  return new Date(inicioDia + dias * DIA_MS + iniMin * 60000 - DESFASE_MS);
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
    resultado.push({ ...z, parcial: !todaLaZona, secciones: todaLaZona ? z.secciones : z.secciones.filter((s) => ids.has(s.id)) });
  }
  return { restringido: true, zonas: resultado };
};

/**
 * Áreas visibles de una zona del alcance, para filtrar tareas: la zona entera o, con asignación parcial, solo sus secciones (y lo que no tiene sección).
 * Si sus secciones ya no están activas queda la sección 0, que no existe: solo ve lo que no tiene sección.
 */
export const areasDeZona = (zona) => {
  if (!zona.parcial) return [{ zonaId: zona.id, seccionId: null }];
  const ids = zona.secciones.map((s) => s.id);
  return (ids.length ? ids : [0]).map((seccionId) => ({ zonaId: zona.id, seccionId }));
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
