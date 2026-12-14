// Roles de Entrega de turnos. Nacen 4 (ids 1 a 4: Responsable COR, Jefe de turno COR, Operador MT y Operador Descargo) y desde Configuración se pueden
// crear más (ids siguientes), renombrar y eliminar los creados. Funciones puras, sin base de datos (ver turnosRoles.test.js).
import { ROLES_DE_FABRICA } from "./turnosPermisos.js";
import { clave, limpiarNombre } from "./turnosAdmin.js";

export const MAX_NOMBRE_ROL = 60;
export const MAX_DESCRIPCION_ROL = 200;
/** Id máximo que admite la columna (SMALLINT). */
const MAX_ID = 32767;
/** Los de fábrica no se eliminan. */
export const esRolDeSistema = (id) => ROLES_DE_FABRICA.some((r) => r.id === Number(id));

/** Los roles de una empresa: los 4 de fábrica (con el nombre y la descripción guardados, si los cambiaron) más los creados. Ordenados por id. */
export const unirRoles = (filas = []) => {
  const porId = new Map(ROLES_DE_FABRICA.map((r) => [r.id, { id: r.id, nombre: r.nombre, descripcion: "", sistema: true }]));
  for (const f of filas) {
    const id = Number(f?.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const previo = porId.get(id);
    porId.set(id, { id, nombre: String(f.nombre ?? previo?.nombre ?? `Rol ${id}`), descripcion: String(f.descripcion ?? previo?.descripcion ?? ""), sistema: esRolDeSistema(id) });
  }
  return [...porId.values()].sort((a, b) => a.id - b.id);
};

/**
 * Valida el nombre y la descripción de un rol. existentes: [{ id, nombre }]; idActual: el rol que se edita (para que no choque consigo mismo).
 * Devuelve { nombre, descripcion } o { error }. Los nombres se comparan sin tildes ni mayúsculas.
 */
export const validarRol = ({ nombre, descripcion } = {}, existentes = [], idActual = null) => {
  const n = limpiarNombre(nombre, "El nombre del rol", MAX_NOMBRE_ROL);
  if (n.error) return { error: n.error };
  const d = String(descripcion ?? "").replace(/\s+/g, " ").trim();
  if (d.length > MAX_DESCRIPCION_ROL) return { error: `La descripción admite máximo ${MAX_DESCRIPCION_ROL} caracteres.` };
  if (/[\u0000-\u001f]/.test(d)) return { error: "La descripción tiene caracteres no permitidos." };
  if (existentes.some((r) => Number(r.id) !== Number(idActual) && clave(r.nombre) === clave(n.valor))) return { error: "Ya existe un rol con ese nombre." };
  return { nombre: n.valor, descripcion: d };
};

/** El id del rol nuevo: el siguiente al mayor que exista (nunca menor que 5). null si ya no caben más. */
export const siguienteIdRol = (ids = []) => {
  const id = Math.max(4, ...ids.map(Number).filter(Number.isFinite)) + 1;
  return id > MAX_ID ? null : id;
};
