// Carga de los permisos por rol de una empresa (los ajustes guardados sobre los de fábrica), con una caché corta para no consultar la base en
// cada petición. Sin dependencias de otros servicios de turnos: TurnosService la usa al identificar a la persona.
import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.permisos.query.js";
import { resolverPermisos } from "../utils/turnosPermisos.js";

const VIGENCIA_MS = 15_000;
const cache = new Map(); // empresa -> { ajustes, hasta }

const empresa = (session) => `${session.host}:${session.puerto ?? ""}:${session.basededatos}`;

/** Los ajustes guardados [{ rol_id, permiso, permitido }]. Sin tabla (módulo sin esta mejora instalada) = sin ajustes. */
export const cargarAjustes = async (session) => {
  const k = empresa(session);
  const guardado = cache.get(k);
  if (guardado && guardado.hasta > Date.now()) return guardado.ajustes;
  let filas = [];
  try {
    filas = (await createConectionPG(session).query(q.ajustes)).rows;
  } catch (err) {
    if (err?.code !== "42P01") throw err; // cualquier otro fallo NO se disfraza de «permisos de fábrica»: la petición falla
  }
  cache.set(k, { ajustes: filas, hasta: Date.now() + VIGENCIA_MS });
  return filas;
};

/** Se llama al guardar o restablecer, para que el cambio se vea de inmediato en este servidor (en otros, a más tardar en VIGENCIA_MS). */
export const invalidarAjustes = (session) => cache.delete(empresa(session));

/** Los permisos de un rol en esta empresa: un Set de claves. */
export const permisosDeRolEnEmpresa = async (session, rolId) => resolverPermisos(rolId, await cargarAjustes(session));
