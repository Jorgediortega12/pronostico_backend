// Carga de los roles de una empresa (los 4 de fábrica más los creados desde Configuración), con una caché corta para no consultar la base en cada
// petición. Sin dependencias de otros servicios de turnos: TurnosService la usa al identificar a la persona.
import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.roles.query.js";
import { unirRoles } from "../utils/turnosRoles.js";

const VIGENCIA_MS = 15_000;
const cache = new Map(); // empresa -> { roles, hasta }

const empresa = (session) => `${session.host}:${session.puerto ?? ""}:${session.basededatos}`;

/** [{ id, nombre, descripcion, sistema }]. Sin tabla (nadie ha creado ni renombrado un rol) = los 4 de fábrica. */
export const cargarRoles = async (session) => {
  const k = empresa(session);
  const guardado = cache.get(k);
  if (guardado && guardado.hasta > Date.now()) return guardado.roles;
  let filas = [];
  try {
    filas = (await createConectionPG(session).query(q.listar)).rows;
  } catch (err) {
    if (err?.code !== "42P01") throw err;
  }
  const roles = unirRoles(filas);
  cache.set(k, { roles, hasta: Date.now() + VIGENCIA_MS });
  return roles;
};

/** Se llama al crear, renombrar o eliminar, para que el cambio se vea de inmediato en este servidor. */
export const invalidarRoles = (session) => cache.delete(empresa(session));

/** id -> nombre. */
export const nombresDeRoles = async (session) => new Map((await cargarRoles(session)).map((r) => [r.id, r.nombre]));

export const nombreDeRol = async (session, id) => (await nombresDeRoles(session)).get(Number(id)) ?? `Rol ${id}`;
