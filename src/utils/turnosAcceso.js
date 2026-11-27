// Permisos por tarea de Entrega de turnos (colaboración): reglas puras, sin acceso a base de datos (ver turnosAcceso.test.js).
//
// Una tarea está ABIERTA (sin restricción: funciona como siempre, según el rol) o RESTRINGIDA (solo la ven y operan quienes
// tienen permiso). En una tarea restringida pueden:
//   · el Responsable COR (rol 1), siempre;
//   · quien la creó y quien la tiene a cargo ahora (el receptor, si fue transferida), con todos los permisos;
//   · las personas y equipos a los que se les dio permiso, con los que se les dieron.

import { permisosPorDefecto } from "./turnosPermisos.js";

export const PERMISOS_TAREA = Object.freeze(["ver", "editar", "finalizar", "transferir", "historial", "delegar"]);

export const ETIQUETA_PERMISO = Object.freeze({
  ver: "Ver la tarea",
  editar: "Editarla",
  finalizar: "Finalizarla",
  transferir: "Transferirla",
  historial: "Ver el historial de cambios",
  delegar: "Compartirla con otras personas",
});

/** Combinaciones frecuentes, para no marcar casilla por casilla. */
export const PLANTILLAS = Object.freeze({
  solo_lectura: { nombre: "Solo lectura", permisos: Object.freeze(["ver", "historial"]) },
  colaborador: { nombre: "Colaborador", permisos: Object.freeze(["ver", "editar", "finalizar", "historial"]) },
  // Para invitar a otro jefe de turno: trabaja la tarea y puede sumar a su propio equipo, pero no la transfiere (el responsable sigue siendo quien la tiene a cargo).
  coresponsable: { nombre: "Co-responsable", permisos: Object.freeze(["ver", "editar", "finalizar", "historial", "delegar"]) },
  coordinador: { nombre: "Coordinador", permisos: PERMISOS_TAREA },
});

const ordenar = (permisos) => PERMISOS_TAREA.filter((p) => permisos.has(p));

/**
 * Valida una lista de permisos. Cualquier permiso implica poder ver la tarea, así que `ver` siempre se incluye.
 * Devuelve { permisos } ordenados y sin repetir, o { error }.
 */
export const normalizarPermisos = (lista) => {
  if (!Array.isArray(lista) || lista.length === 0) return { error: "Indica al menos un permiso." };
  const conjunto = new Set();
  for (const p of lista) {
    if (!PERMISOS_TAREA.includes(p)) return { error: `El permiso «${String(p).slice(0, 30)}» no existe.` };
    conjunto.add(p);
  }
  conjunto.add("ver");
  return { permisos: ordenar(conjunto) };
};

/** Nombre de la plantilla que coincide exactamente con esos permisos (o null si es una combinación a medida). */
export const plantillaDe = (permisos) => {
  const conjunto = new Set(permisos);
  for (const [clave, p] of Object.entries(PLANTILLAS)) {
    if (p.permisos.length === conjunto.size && p.permisos.every((x) => conjunto.has(x))) return clave;
  }
  return null;
};

const igual = (a, b) => a != null && b != null && Number(a) === Number(b);

/** Quien creó la tarea o la tiene a cargo ahora. */
export const esDuenio = (fila, usuarioCod) => igual(fila.usuariocrear_id, usuarioCod) || igual(fila.usuariorecibetur_id, usuarioCod);

// Los permisos del ROL (los de la pantalla «Permisos por rol»): un Set de claves. Si no se indica, los de fábrica del rol.
const delRol = (permisosRol, rolId) => permisosRol ?? permisosPorDefecto(rolId);

/**
 * Qué puede hacer una persona sobre una tarea.
 *   rolId / permisosRol: quién es (el rol y, si se conocen, sus permisos ya resueltos). usuarioCod. fila: la tarea (usuariocrear_id, usuariorecibetur_id).
 *   restringida: si la tarea tiene restricción. concedidos: lista de permisos (arreglos) que le dieron a la persona o a sus equipos.
 * Una tarea abierta se comporta como siempre: ver, editar, finalizar y ver el historial (el rol ya limita el resto).
 */
export const permisosEfectivos = ({ rolId, permisosRol, usuarioCod, fila, restringida, concedidos = [] }) => {
  if (delRol(permisosRol, rolId).has("tareas.acceso_total") || esDuenio(fila, usuarioCod)) return new Set(PERMISOS_TAREA);
  if (!restringida) return new Set(["ver", "editar", "finalizar", "historial"]);
  const union = new Set();
  for (const lista of concedidos) for (const p of lista) if (PERMISOS_TAREA.includes(p)) union.add(p);
  if (union.size > 0) union.add("ver");
  return union;
};

/**
 * ¿Puede cambiar quién ve y opera la tarea? Quien tiene «acceso total»; quien puede compartir las tareas que creó o tiene a cargo (de fábrica el
 * jefe de turno) cuando es suya; o a quien se le dio «delegar» sobre esa tarea.
 */
export const puedeCompartir = ({ rolId, permisosRol, usuarioCod, fila, concedidos = [] }) => {
  const rol = delRol(permisosRol, rolId);
  if (rol.has("tareas.acceso_total")) return true;
  if (rol.has("tareas.compartir") && esDuenio(fila, usuarioCod)) return true;
  return concedidos.some((lista) => lista.includes("delegar"));
};

/** ¿Puede dejar la tarea abierta a todos de nuevo? Lo que quien solo recibió «delegar» no puede hacer: acceso total o ser de quien comparte. */
export const puedeAbrirATodos = ({ rolId, permisosRol, usuarioCod, fila }) => {
  const rol = delRol(permisosRol, rolId);
  return rol.has("tareas.acceso_total") || (rol.has("tareas.compartir") && esDuenio(fila, usuarioCod));
};

/**
 * Transferir una tarea que no está a mi cargo: solo si es restringida y tengo acceso total, puedo transferir las ajenas o me dieron «transferir».
 * (Las que sí están a mi cargo se transfieren como siempre.)
 */
export const puedeTransferirAjena = ({ rolId, permisosRol, restringida, concedidos = [] }) => {
  const rol = delRol(permisosRol, rolId);
  return Boolean(restringida) && (rol.has("tareas.acceso_total") || rol.has("tareas.transferir_ajenas") || concedidos.some((lista) => lista.includes("transferir")));
};

/**
 * A quién se le puede dar permiso sobre una tarea. Rol 1 elige a cualquiera; el jefe de turno (2), a los operadores (3 y 4);
 * un operador al que se le dio «delegar» puede compartirla con otros operadores.
 */
export const esSubordinado = (rolActor, rolPersona) => {
  const actor = Number(rolActor);
  const persona = Number(rolPersona);
  if (actor === 1) return true;
  if (actor === 2 || actor === 3 || actor === 4) return persona === 3 || persona === 4;
  return false;
};
