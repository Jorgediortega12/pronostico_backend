import TurnosService from "./turnos.service.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosAdminModel from "../models/turnos.admin.model.js";
import { capitalizar } from "./turnos.registros.service.js";
import * as q from "../querys/turnos.admin.query.js";
import * as qRoles from "../querys/turnos.roles.query.js";
import * as qPermisos from "../querys/turnos.permisos.query.js";
import { cargarRoles, invalidarRoles, nombresDeRoles } from "./turnos.rolesEmpresa.js";
import { invalidarAjustes } from "./turnos.permisosRol.js";
import { MODULOS } from "../utils/turnosModulos.js";
import { resolverPermisos } from "../utils/turnosPermisos.js";
import { esRolDeSistema, siguienteIdRol, validarRol } from "../utils/turnosRoles.js";
import { TIPO_PRIORIDAD, TURNOS_SUGERIDOS, analizarTurnos, aMinutos, clave, deMinutos, limpiarDetalleStr, limpiarNombre, tipoDeAlarmaDe } from "../utils/turnosAdmin.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const datos = TurnosAdminModel.getInstance();

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const nombreDe = (u) => [u.pnombre, u.snombre, u.papellido, u.sapellido].filter(Boolean).join(" ").trim() || u.usuario;
const corta = (hhmmss) => String(hhmmss).slice(0, 5);
const entero = (v) => (v === "" || v === null || v === undefined ? NaN : Number(v));

/**
 * Administración COR: deja configurar Entrega de turnos desde cero (zonas, secciones, turnos, regiones, prioridades y tipos de alarma,
 * asignación de personas a zonas y roles de los perfiles). Solo el rol 1. Cada cambio queda en la auditoría y todas las operaciones devuelven
 * la configuración completa ya actualizada. Nada se borra de verdad si hay registros que lo usan: zonas, secciones y STR se desactivan.
 */
export default class TurnosAdminService {
  static instance;
  static getInstance() {
    if (!TurnosAdminService.instance) TurnosAdminService.instance = new TurnosAdminService();
    return TurnosAdminService.instance;
  }

  // ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  config = async (session, usuarioCod) => {
    await turnos.exigirPermiso(session, usuarioCod, "admin.ver");
    return this.#armar(session);
  };

  /** Personas con rol de turnos y sus zonas/secciones asignadas (sin asignaciones = sin restricción). */
  usuarios = async (session, usuarioCod) => {
    await turnos.exigirPermiso(session, usuarioCod, "admin.ver");
    const [filas, asig, nombresRol] = await Promise.all([datos.filas(session, q.usuariosConRol), datos.filas(session, q.asignaciones), nombresDeRoles(session)]);
    return {
      usuarios: filas.map((u) => ({
        cod: Number(u.cod),
        usuario: u.usuario,
        nombre: nombreDe(u),
        activo: u.estado === "On",
        rol_id: u.rol_id,
        rol: nombresRol.get(Number(u.rol_id)) ?? `Rol ${u.rol_id}`,
        perfil: u.perfil,
        asignaciones: asig.filter((a) => Number(a.usuario_cod) === Number(u.cod)).map((a) => ({ zona_id: a.zona_id, seccion_id: a.seccion_id })),
      })),
    };
  };

  // ── Zonas y secciones ────────────────────────────────────────────────────────────────────────────────────────────────
  zonaCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const nombre = this.#nombre(body.nombre, "El nombre de la zona");
      await this.#sinRepetir(con, q.zonas, nombre, "Ya existe una zona con ese nombre.");
      const { id } = await datos.una(con, q.insertarZona, [nombre]);
      await this.#auditar(con, yo, "admin_zona_crear", id, { nombre });
    });

  zonaEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.zonaPorId, id, "La zona no existe.");
      const nombre = body.nombre === undefined ? antes.nombre : this.#nombre(body.nombre, "El nombre de la zona");
      const estado = this.#estado(body.estado, antes.estado);
      if (clave(nombre) !== clave(antes.nombre)) await this.#sinRepetir(con, q.zonas, nombre, "Ya existe una zona con ese nombre.", antes.id);
      await datos.ejecutar(con, q.actualizarZona, [antes.id, nombre, estado]);
      await this.#auditar(con, yo, "admin_zona_editar", antes.id, { antes: { nombre: antes.nombre, estado: antes.estado }, despues: { nombre, estado } });
    });

  seccionCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const nombre = this.#nombre(body.nombre, "El nombre de la sección");
      const zona = await this.#existe(con, q.zonaPorId, body.zona_id, "La zona no existe.");
      if (zona.estado !== 1) throw errorHttp(409, "La zona está inactiva: actívala antes de agregarle secciones.");
      const delaZona = (await datos.filas(con, q.secciones)).filter((s) => s.zona_id === zona.id);
      if (delaZona.some((s) => clave(s.nombre) === clave(nombre))) throw errorHttp(409, "Esa zona ya tiene una sección con ese nombre.");
      const { id } = await datos.una(con, q.insertarSeccion, [nombre, zona.id]);
      await this.#auditar(con, yo, "admin_seccion_crear", id, { nombre, zona_id: zona.id });
    });

  /** Solo nombre y estado: pasar una sección a otra zona cambiaría de dónde son sus registros. */
  seccionEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.seccionPorId, id, "La sección no existe.");
      const nombre = body.nombre === undefined ? antes.nombre : this.#nombre(body.nombre, "El nombre de la sección");
      const estado = this.#estado(body.estado, antes.estado);
      if (clave(nombre) !== clave(antes.nombre)) {
        const delaZona = (await datos.filas(con, q.secciones)).filter((s) => s.zona_id === antes.zona_id && s.id !== antes.id);
        if (delaZona.some((s) => clave(s.nombre) === clave(nombre))) throw errorHttp(409, "Esa zona ya tiene una sección con ese nombre.");
      }
      await datos.ejecutar(con, q.actualizarSeccion, [antes.id, nombre, antes.zona_id, estado]);
      // Las transferencias guardan la sección de origen como texto: sin esto, las anteriores quedarían con el nombre viejo.
      if (capitalizar(nombre) !== capitalizar(antes.nombre)) await datos.ejecutar(con, q.renombrarOrigenDeTransferencias, [capitalizar(antes.nombre), capitalizar(nombre)]);
      await this.#auditar(con, yo, "admin_seccion_editar", antes.id, { antes: { nombre: antes.nombre, estado: antes.estado }, despues: { nombre, estado } });
    });

  // ── Turnos ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  turnoCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const turno = this.#turno(body);
      await this.#validarTurnos(con, null, turno);
      const { id } = await datos.una(con, q.insertarTurno, [turno.nombre, turno.hora_inicio, turno.hora_fin]);
      await this.#auditar(con, yo, "admin_turno_crear", id, turno);
    });

  turnoEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.turnoPorId, id, "El turno no existe.");
      const turno = this.#turno({ nombre: antes.nombre, hora_inicio: antes.hora_inicio, hora_fin: antes.hora_fin, ...body });
      await this.#validarTurnos(con, antes.id, turno);
      await datos.ejecutar(con, q.actualizarTurno, [antes.id, turno.nombre, turno.hora_inicio, turno.hora_fin]);
      await this.#auditar(con, yo, "admin_turno_editar", antes.id, { antes: { nombre: antes.nombre, hora_inicio: antes.hora_inicio, hora_fin: antes.hora_fin }, despues: turno });
    });

  /** Los registros guardan el nombre del turno como texto, así que eliminarlo no deja nada huérfano. */
  turnoEliminar = (session, usuarioCod, id) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.turnoPorId, id, "El turno no existe.");
      await datos.ejecutar(con, q.eliminarTurno, [antes.id]);
      await this.#auditar(con, yo, "admin_turno_eliminar", antes.id, { nombre: antes.nombre, hora_inicio: antes.hora_inicio, hora_fin: antes.hora_fin });
    });

  // ── Regiones ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Las secciones de una región (body.secciones: ids). Sin secciones, la región se ofrece en todas. undefined = no tocar las que ya tiene.
   * Devuelve los ids ya validados (existen y están activas) o null si no se pidió cambiarlas.
   */
  #seccionesDeRegion = async (con, body) => {
    if (body.secciones === undefined) return null;
    if (!Array.isArray(body.secciones)) throw errorHttp(400, "Las secciones de la región deben ser una lista.");
    const ids = [...new Set(body.secciones.map(entero))];
    const validas = new Set((await datos.filas(con, q.secciones)).filter((s) => s.estado === 1).map((s) => s.id));
    if (ids.some((i) => !validas.has(i))) throw errorHttp(400, "Alguna sección elegida no existe o está inactiva.");
    return ids;
  };

  #guardarSeccionesDeRegion = async (con, regionId, ids) => {
    if (ids === null) return;
    await datos.ejecutar(con, q.borrarSeccionesDeRegion, [regionId]);
    for (const seccion of ids) await datos.ejecutar(con, q.ligarRegionSeccion, [regionId, seccion]);
  };

  regionCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const nombre = this.#nombre(body.nombre, "El nombre de la región");
      await this.#sinRepetir(con, q.regiones, nombre, "Ya existe una región con ese nombre.");
      await datos.ejecutar(con, q.asegurarRegionSeccion);
      const secciones = await this.#seccionesDeRegion(con, body);
      const { id } = await datos.una(con, q.insertarRegion, [nombre]);
      await this.#guardarSeccionesDeRegion(con, id, secciones);
      await this.#auditar(con, yo, "admin_region_crear", id, { nombre, secciones: secciones ?? [] });
    });

  regionEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.regionPorId, id, "La región no existe.");
      const nombre = body.nombre === undefined ? antes.nombre : this.#nombre(body.nombre, "El nombre de la región");
      if (clave(nombre) !== clave(antes.nombre)) await this.#sinRepetir(con, q.regiones, nombre, "Ya existe una región con ese nombre.", antes.id);
      await datos.ejecutar(con, q.asegurarRegionSeccion);
      const secciones = await this.#seccionesDeRegion(con, body);
      await datos.ejecutar(con, q.actualizarRegion, [antes.id, nombre]);
      await this.#guardarSeccionesDeRegion(con, antes.id, secciones);
      await this.#auditar(con, yo, "admin_region_editar", antes.id, { antes: antes.nombre, despues: nombre, secciones: secciones ?? undefined });
    });

  /** Una región que ya tiene registros no se puede eliminar (la base lo impide): se informa en vez de dar un error técnico. */
  regionEliminar = (session, usuarioCod, id) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.regionPorId, id, "La región no existe.");
      await con.query("SAVEPOINT region");
      try {
        await datos.ejecutar(con, q.eliminarRegion, [antes.id]);
      } catch (err) {
        await con.query("ROLLBACK TO SAVEPOINT region");
        if (err?.code === "23503") throw errorHttp(409, "La región tiene registros y no se puede eliminar.");
        throw err;
      }
      await this.#auditar(con, yo, "admin_region_eliminar", antes.id, { nombre: antes.nombre });
    });

  // ── STR y su detalle ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** body: { nombre, zona_id, seccion_id? } (sin sección: el STR es de toda la zona). */
  strCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const nombre = this.#nombre(body.nombre, "El nombre del STR");
      const lugar = await this.#ubicacionStr(con, body.zona_id, body.seccion_id);
      await this.#strSinRepetir(con, nombre, lugar);
      const { id } = await datos.una(con, q.insertarStr, [nombre, lugar.zona_id, lugar.seccion_id]);
      await this.#auditar(con, yo, "admin_str_crear", id, { nombre, ...lugar });
    });

  /** La zona y la sección solo se validan si cambian: un STR de una zona ya inactiva (o sin zona) se puede renombrar o desactivar. */
  strEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.strPorId, id, "El STR no existe.");
      const nombre = body.nombre === undefined ? antes.nombre : this.#nombre(body.nombre, "El nombre del STR");
      const estado = this.#estado(body.estado, antes.estado);
      const zonaId = body.zona_id === undefined ? antes.zona_id : entero(body.zona_id);
      // Al cambiar de zona sin decir la sección, la anterior ya no aplica.
      const seccionId = body.seccion_id !== undefined ? (body.seccion_id === null || body.seccion_id === "" ? null : entero(body.seccion_id)) : zonaId === antes.zona_id ? antes.seccion_id : null;
      const cambiaLugar = zonaId !== antes.zona_id || seccionId !== antes.seccion_id;
      const lugar = cambiaLugar ? await this.#ubicacionStr(con, zonaId, seccionId) : { zona_id: antes.zona_id, seccion_id: antes.seccion_id };
      if (cambiaLugar || clave(nombre) !== clave(antes.nombre)) await this.#strSinRepetir(con, nombre, lugar, antes.id);
      await datos.ejecutar(con, q.actualizarStr, [antes.id, nombre, lugar.zona_id, lugar.seccion_id, estado]);
      await this.#auditar(con, yo, "admin_str_editar", antes.id, {
        antes: { nombre: antes.nombre, zona_id: antes.zona_id, seccion_id: antes.seccion_id, estado: antes.estado },
        despues: { nombre, ...lugar, estado },
      });
    });

  /** body: { str_id, porcentaje_carga?, etapa_actuada?, tiempo_disparo? } (al menos uno de los tres). */
  strDetalleCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const str = await this.#existe(con, q.strPorId, body.str_id, "El STR no existe.");
      if (str.estado !== 1) throw errorHttp(409, "El STR está inactivo: actívalo antes de agregarle filas.");
      const fila = this.#detalleStr(body);
      const { id } = await datos.una(con, q.insertarStrDetalle, [str.id, fila.porcentaje_carga, fila.etapa_actuada, fila.tiempo_disparo]);
      await this.#auditar(con, yo, "admin_str_detalle_crear", id, { str_id: str.id, ...fila });
    });

  strDetalleEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.strDetallePorId, id, "La fila del STR no existe.");
      const previa = { porcentaje_carga: antes.porcentaje_carga, etapa_actuada: antes.etapa_actuada, tiempo_disparo: antes.tiempo_disparo };
      const estado = this.#estado(body.estado, antes.estado);
      // Activar o desactivar no revisa los textos: las filas del sistema original se conservan tal cual.
      const cambiaTextos = Object.keys(previa).some((c) => body[c] !== undefined);
      const fila = cambiaTextos ? this.#detalleStr({ ...previa, ...body }) : previa;
      await datos.ejecutar(con, q.actualizarStrDetalle, [antes.id, fila.porcentaje_carga, fila.etapa_actuada, fila.tiempo_disparo, estado]);
      await this.#auditar(con, yo, "admin_str_detalle_editar", antes.id, { str_id: antes.str_id, antes: { ...previa, estado: antes.estado }, despues: { ...fila, estado } });
    });

  /** Zona obligatoria y activa; la sección es opcional y debe ser de esa zona y estar activa. */
  #ubicacionStr = async (con, zonaId, seccionId) => {
    if (!Number.isInteger(entero(zonaId))) throw errorHttp(400, "Elige la zona del STR.");
    const zona = await this.#existe(con, q.zonaPorId, zonaId, "La zona no existe.");
    if (zona.estado !== 1) throw errorHttp(409, "La zona está inactiva: actívala o elige otra.");
    if (seccionId === null || seccionId === undefined || seccionId === "") return { zona_id: zona.id, seccion_id: null };
    const seccion = await this.#existe(con, q.seccionPorId, seccionId, "La sección no existe.");
    if (seccion.zona_id !== zona.id || seccion.estado !== 1) throw errorHttp(400, "La sección está inactiva o no es de esa zona.");
    return { zona_id: zona.id, seccion_id: seccion.id };
  };

  /** El nombre no se repite dentro de la misma zona y sección. */
  #strSinRepetir = async (con, nombre, lugar, salvo = null) => {
    const mismos = (await datos.filas(con, q.strs)).filter((s) => s.id !== salvo && s.zona_id === lugar.zona_id && s.seccion_id === lugar.seccion_id);
    if (mismos.some((s) => clave(s.nombre) === clave(nombre))) throw errorHttp(409, "Ya existe un STR con ese nombre en esa zona y sección.");
  };

  #detalleStr = (body) => {
    const r = limpiarDetalleStr(body);
    if (r.error) throw errorHttp(400, r.error);
    return r.valor;
  };

  // ── Prioridades y tipos de alarma ────────────────────────────────────────────────────────────────────────────────────
  prioridadCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const nombre = this.#nombre(body.nombre, "El nombre de la prioridad", 100);
      const valor = this.#valorEntero(body.valor, "El valor de la prioridad");
      const existentes = await datos.filas(con, q.parametrosDelTipo, [TIPO_PRIORIDAD]);
      if (existentes.some((p) => Number(p.valor) === valor)) throw errorHttp(409, "Ya existe una prioridad con ese valor.");
      if (existentes.some((p) => clave(p.nombre) === clave(nombre))) throw errorHttp(409, "Ya existe una prioridad con ese nombre.");
      const { id } = await datos.una(con, q.insertarParametro, [nombre, String(valor), TIPO_PRIORIDAD]);
      await this.#auditar(con, yo, "admin_prioridad_crear", id, { nombre, valor });
    });

  tipoAlarmaCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const prioridad = this.#valorEntero(body.prioridad_valor, "La prioridad");
      const nombre = this.#nombre(body.nombre, "El nombre del tipo de alarma", 100);
      const valor = this.#valorEntero(body.valor, "El valor del tipo de alarma");
      const prioridades = await datos.filas(con, q.parametrosDelTipo, [TIPO_PRIORIDAD]);
      if (!prioridades.some((p) => Number(p.valor) === prioridad)) throw errorHttp(404, "La prioridad no existe.");
      const tipo = tipoDeAlarmaDe(prioridad);
      const existentes = await datos.filas(con, q.parametrosDelTipo, [tipo]);
      if (existentes.some((p) => Number(p.valor) === valor)) throw errorHttp(409, "Esa prioridad ya tiene un tipo con ese valor.");
      if (existentes.some((p) => clave(p.nombre) === clave(nombre))) throw errorHttp(409, "Esa prioridad ya tiene un tipo con ese nombre.");
      const { id } = await datos.una(con, q.insertarParametro, [nombre, String(valor), tipo]);
      await this.#auditar(con, yo, "admin_tipo_alarma_crear", id, { prioridad, nombre, valor });
    });

  /** Renombrar o activar/desactivar una prioridad o un tipo de alarma. El valor no cambia: los registros ya guardados lo usan. */
  parametroEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const antes = await this.#existe(con, q.parametroPorId, id, "El parámetro no existe.");
      const nombre = body.nombre === undefined ? antes.nombre : this.#nombre(body.nombre, "El nombre", 100);
      const estado = this.#estado(body.estado, antes.estado);
      if (clave(nombre) !== clave(antes.nombre)) {
        const mismos = await datos.filas(con, q.parametrosDelTipo, [antes.tipo]);
        if (mismos.some((p) => p.id !== antes.id && clave(p.nombre) === clave(nombre))) throw errorHttp(409, "Ya existe uno con ese nombre.");
      }
      await datos.ejecutar(con, q.actualizarParametro, [antes.id, nombre, estado]);
      await this.#auditar(con, yo, "admin_parametro_editar", antes.id, { tipo: antes.tipo, antes: { nombre: antes.nombre, estado: antes.estado }, despues: { nombre, estado } });
    });

  // ── Personas y roles ─────────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Reemplaza las zonas y secciones de una persona. body: { asignaciones: [{ zona_id, seccion_id|null }] }.
   * Sin asignaciones, la persona opera en todas las zonas (como en el original). Una zona completa absorbe las secciones sueltas de esa zona.
   */
  asignacionesEditar = async (session, usuarioCod, cod, body = {}) => {
    await this.#editar(session, usuarioCod, async (con, yo) => {
      await this.#guardarAsignaciones(con, yo, cod, body.asignaciones);
    });
    return this.usuarios(session, usuarioCod);
  };

  /**
   * Las mismas zonas y secciones para varias personas a la vez, en una sola transacción (todo o nada).
   * body: { usuarios: [cod], asignaciones: [{ zona_id, seccion_id|null }], modo?: "reemplazar" (por defecto) | "agregar" }.
   * «agregar» suma lo indicado a lo que cada persona ya tiene (una persona sin asignaciones seguiría operando en todas: ahí queda solo lo agregado).
   */
  asignacionesLote = async (session, usuarioCod, body = {}) => {
    if (!Array.isArray(body.usuarios) || body.usuarios.length === 0) throw errorHttp(400, "Elige al menos una persona.");
    if (body.usuarios.length > 500) throw errorHttp(400, "Son demasiadas personas a la vez (máximo 500).");
    if (!Array.isArray(body.asignaciones)) throw errorHttp(400, "Indica la lista de asignaciones (puede ir vacía).");
    const modo = body.modo === "agregar" ? "agregar" : "reemplazar";
    await this.#editar(session, usuarioCod, async (con, yo) => {
      const existentes = await datos.filas(con, q.asignaciones);
      for (const cod of [...new Set(body.usuarios.map(Number))]) {
        const previas = existentes.filter((a) => Number(a.usuario_cod) === cod).map((a) => ({ zona_id: a.zona_id, seccion_id: a.seccion_id }));
        await this.#guardarAsignaciones(con, yo, cod, modo === "agregar" ? [...previas, ...body.asignaciones] : body.asignaciones);
      }
    });
    return this.usuarios(session, usuarioCod);
  };

  #guardarAsignaciones = async (con, yo, cod, asignaciones) => {
    const persona = await datos.una(con, q.usuarioConRol, [Number(cod)]);
    if (!persona) throw errorHttp(404, "La persona no existe o su perfil no tiene un rol de Entrega de turnos.");
    if (!Array.isArray(asignaciones)) throw errorHttp(400, "Indica la lista de asignaciones (puede ir vacía).");
    const zonas = await datos.filas(con, q.zonas);
    const secciones = await datos.filas(con, q.secciones);

    const deseadas = new Map(); // zona -> Set(secciones) | null (toda la zona)
    for (const a of asignaciones) {
      const zonaId = entero(a?.zona_id);
      const zona = zonas.find((z) => z.id === zonaId);
      if (!zona || zona.estado !== 1) throw errorHttp(400, "Una de las zonas no existe o está inactiva.");
      const seccionId = a?.seccion_id === null || a?.seccion_id === undefined || a?.seccion_id === "" ? null : entero(a.seccion_id);
      if (seccionId !== null) {
        const s = secciones.find((x) => x.id === seccionId);
        if (!s || s.zona_id !== zonaId || s.estado !== 1) throw errorHttp(400, "Una de las secciones no existe, está inactiva o no es de esa zona.");
      }
      if (seccionId === null) deseadas.set(zonaId, null);
      else if (deseadas.get(zonaId) !== null) deseadas.set(zonaId, (deseadas.get(zonaId) ?? new Set()).add(seccionId));
    }

    const codPersona = Number(persona.cod);
    const antes = (await datos.filas(con, q.asignaciones)).filter((a) => Number(a.usuario_cod) === codPersona);
    await datos.ejecutar(con, q.borrarAsignaciones, [codPersona]);
    const guardadas = [];
    for (const [zonaId, set] of deseadas) {
      for (const seccionId of set === null ? [null] : set) {
        await datos.ejecutar(con, q.insertarAsignacion, [codPersona, zonaId, seccionId]);
        guardadas.push({ zona_id: zonaId, seccion_id: seccionId });
      }
    }
    await this.#auditar(con, yo, "admin_asignaciones_editar", null, { usuario: persona.usuario, usuario_cod: codPersona, antes: antes.map((a) => ({ zona_id: a.zona_id, seccion_id: a.seccion_id })), despues: guardadas });
  };

  /**
   * Rol de Entrega de turnos de un perfil de SphaerAI (cualquiera de los roles que existan; null = sin acceso al módulo).
   * Da o quita también el acceso al menú. Para no dejar la empresa sin administración, el último perfil con rol 1 no se puede cambiar,
   * ni nadie puede quitarse a sí mismo el rol 1.
   */
  perfilRol = (session, usuarioCod, codperfil, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const perfil = await this.#existe(con, q.perfilPorCod, codperfil, "El perfil no existe.");
      const rol = body.rol_id === null || body.rol_id === undefined || body.rol_id === "" ? null : entero(body.rol_id);
      if (rol !== null && !(await cargarRoles(session)).some((r) => r.id === rol)) throw errorHttp(400, "El rol indicado no existe (o vacío para quitar el acceso).");

      const actual = (await datos.una(con, q.rolDelPerfil, [perfil.cod]))?.rol_id ?? null;
      if (actual === rol) return;
      if (actual === 1) {
        const propio = (await datos.una(con, q.perfilDelUsuario, [yo.cod]))?.codperfil;
        if (Number(propio) === Number(perfil.cod)) throw errorHttp(409, "No puedes quitarle el rol de administración al perfil con el que estás trabajando.");
        const conRol1 = await datos.filas(con, q.perfilesConRol1);
        if (conRol1.filter((p) => Number(p.codperfil) !== Number(perfil.cod)).length === 0) throw errorHttp(409, "Es el único perfil con rol de administración (Responsable COR): primero asigna ese rol a otro perfil.");
      }

      const menu = await datos.una(con, q.idDelMenu);
      if (rol !== null) {
        if (!menu) throw errorHttp(409, "El menú «Entrega de turnos» no está instalado en esta empresa (falta ejecutar scripts/entrega_turnos/06_menu.sql).");
        await datos.ejecutar(con, q.asignarRol, [perfil.cod, rol]);
        await datos.ejecutar(con, q.darAccesoAlMenu, [perfil.cod, menu.cod]);
      } else {
        await datos.ejecutar(con, q.quitarRol, [perfil.cod]);
        if (menu) await datos.ejecutar(con, q.quitarAccesoAlMenu, [perfil.cod, menu.cod]);
      }
      await this.#auditar(con, yo, "admin_perfil_rol", Number(perfil.cod), { perfil: perfil.nombre, antes: actual, despues: rol });
    });

  // ── Roles ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Crea un rol nuevo. body: { nombre, descripcion?, copiar_de? } (copiar_de: el id de un rol cuyos permisos de hoy se copian como punto de partida;
   * sin él, el rol nace sin permisos). Después se ajusta en «Permisos por rol» y se asigna a perfiles en «Perfiles y roles».
   */
  rolCrear = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const roles = await cargarRoles(session);
      const v = validarRol(body, roles);
      if (v.error) throw errorHttp(400, v.error);
      let copiar = null;
      if (body.copiar_de !== undefined && body.copiar_de !== null && body.copiar_de !== "") {
        copiar = entero(body.copiar_de);
        if (!roles.some((r) => r.id === copiar)) throw errorHttp(400, "El rol del que se copian los permisos no existe.");
      }
      await datos.ejecutar(con, qRoles.asegurarTabla);
      await datos.ejecutar(con, qRoles.sembrar);
      await datos.ejecutar(con, qPermisos.asegurarTabla);
      await datos.ejecutar(con, qRoles.quitarLimites);
      await datos.ejecutar(con, qRoles.bloquear);
      const id = siguienteIdRol([(await datos.una(con, qRoles.maxId)).id]);
      if (id === null) throw errorHttp(409, "Ya no caben más roles.");
      await datos.ejecutar(con, qRoles.insertar, [id, v.nombre, v.descripcion, yo.cod]);
      let permisos = [];
      if (copiar !== null) {
        const ajustes = await datos.filas(con, qPermisos.ajustes);
        permisos = [...resolverPermisos(copiar, ajustes)];
        for (const p of permisos) await datos.ejecutar(con, qPermisos.insertar, [id, p, true, yo.cod]);
      }
      await this.#auditar(con, yo, "admin_rol_crear", id, { nombre: v.nombre, copiar_de: copiar, permisos: permisos.length });
    });

  /** Cambia el nombre y la descripción de un rol (también los de fábrica; el número y lo que pueden hacer no cambian). body: { nombre, descripcion? }. */
  rolEditar = (session, usuarioCod, id, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const roles = await cargarRoles(session);
      const n = entero(id);
      const actual = roles.find((r) => r.id === n);
      if (!actual) throw errorHttp(404, "El rol no existe.");
      const v = validarRol({ nombre: body.nombre ?? actual.nombre, descripcion: body.descripcion ?? actual.descripcion }, roles, n);
      if (v.error) throw errorHttp(400, v.error);
      await datos.ejecutar(con, qRoles.asegurarTabla);
      await datos.ejecutar(con, qRoles.sembrar);
      await datos.ejecutar(con, qRoles.actualizar, [n, v.nombre, v.descripcion]);
      await this.#auditar(con, yo, "admin_rol_editar", n, { antes: { nombre: actual.nombre, descripcion: actual.descripcion }, despues: v });
    });

  /**
   * Elimina un rol creado desde Configuración. Los 4 de fábrica no se eliminan, y un rol que algún perfil todavía usa tampoco: primero se cambia el rol
   * de esos perfiles (así nadie se queda sin rol de un día para otro). Se borran sus permisos y las casillas «puede dar permisos a este rol» de los demás.
   */
  rolEliminar = (session, usuarioCod, id) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const roles = await cargarRoles(session);
      const n = entero(id);
      const rol = roles.find((r) => r.id === n);
      if (!rol) throw errorHttp(404, "El rol no existe.");
      if (esRolDeSistema(n)) throw errorHttp(409, `«${rol.nombre}» es uno de los roles de fábrica y no se puede eliminar.`);
      const perfiles = await datos.filas(con, qRoles.perfilesDelRol, [n]);
      if (perfiles.length > 0) {
        throw errorHttp(409, `No se puede eliminar «${rol.nombre}»: lo usan ${perfiles.length === 1 ? "el perfil" : "los perfiles"} ${perfiles.map((p) => `«${p.nombre}»`).join(", ")}. Cámbiales el rol en «Perfiles y roles» y vuelve a intentarlo.`);
      }
      await datos.ejecutar(con, qPermisos.asegurarTabla);
      const permisosBorrados = await datos.ejecutar(con, qRoles.borrarPermisosDelRol, [n, `compartir_con.${n}`]);
      await datos.ejecutar(con, qRoles.eliminar, [n]);
      await this.#auditar(con, yo, "admin_rol_eliminar", n, { nombre: rol.nombre, permisos_borrados: permisosBorrados });
    });

  /** Empezar de cero: crea los turnos del original y las prioridades 01 a 03 (con dos tipos cada una) si todavía no hay ninguno. */
  primeraConfiguracion = (session, usuarioCod, body = {}) =>
    this.#editar(session, usuarioCod, async (con, yo) => {
      const creado = { turnos: 0, prioridades: 0 };
      if (body.turnos !== false && (await datos.filas(con, q.turnos)).length === 0) {
        for (const t of TURNOS_SUGERIDOS) {
          await datos.una(con, q.insertarTurno, [t.nombre, deMinutos(aMinutos(t.hora_inicio)), deMinutos(aMinutos(t.hora_fin))]);
          creado.turnos++;
        }
      }
      if (body.prioridades !== false && (await datos.filas(con, q.parametrosDelTipo, [TIPO_PRIORIDAD])).length === 0) {
        for (const n of [1, 2, 3]) {
          await datos.una(con, q.insertarParametro, [`Prioridad 0${n}`, String(n), TIPO_PRIORIDAD]);
          for (const t of [1, 2]) await datos.una(con, q.insertarParametro, [`Tipo ${t}`, String(t), tipoDeAlarmaDe(n)]);
          creado.prioridades++;
        }
      }
      await this.#auditar(con, yo, "admin_primera_configuracion", null, creado);
    });

  // ── Internos ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Exige admin.editar, ejecuta en una transacción y devuelve la configuración ya actualizada. */
  #editar = async (session, usuarioCod, fn) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "admin.editar");
    const yo = { cod: Number(usuario.usuario_cod), rol_id: usuario.rol_id };
    await base.transaccion(session, (con) => fn(con, yo));
    invalidarRoles(session); // roles y permisos pueden haber cambiado: la configuración devuelta ya debe verlos
    invalidarAjustes(session);
    return this.#armar(session);
  };

  #auditar = (con, yo, accion, registroId, detalle) =>
    base.insertAuditoria(con, { usuarioCod: yo.cod, rolId: yo.rol_id, accion, modulo: null, registroId, detalle });

  #nombre = (texto, etiqueta, max = 100) => {
    const r = limpiarNombre(texto, etiqueta, max);
    if (r.error) throw errorHttp(400, r.error);
    return r.valor;
  };

  #estado = (valor, actual) => {
    if (valor === undefined) return actual;
    if (valor !== 0 && valor !== 1) throw errorHttp(400, "El estado debe ser 1 (activo) o 0 (inactivo).");
    return valor;
  };

  #valorEntero = (v, etiqueta) => {
    const n = entero(v);
    if (!Number.isInteger(n) || n < 1 || n > 99) throw errorHttp(400, `${etiqueta} debe ser un número entero entre 1 y 99.`);
    return n;
  };

  #existe = async (con, sql, id, mensaje) => {
    const n = entero(id);
    const fila = Number.isInteger(n) && n > 0 ? await datos.una(con, sql, [n]) : null;
    if (!fila) throw errorHttp(404, mensaje);
    return fila;
  };

  /** Falla si ya hay una fila con ese nombre (sin distinguir mayúsculas ni tildes). `salvo` excluye el propio registro al editar. */
  #sinRepetir = async (con, sql, nombre, mensaje, salvo = null) => {
    const filas = await datos.filas(con, sql);
    if (filas.some((f) => f.id !== salvo && clave(f.nombre) === clave(nombre))) throw errorHttp(409, mensaje);
  };

  #turno = (b) => {
    const nombre = this.#nombre(b.nombre, "El nombre del turno");
    const ini = aMinutos(b.hora_inicio);
    const fin = aMinutos(b.hora_fin);
    if (ini === null || fin === null) throw errorHttp(400, "La hora de inicio y la de fin deben tener el formato HH:MM.");
    return { nombre, hora_inicio: deMinutos(ini), hora_fin: deMinutos(fin) };
  };

  /** El conjunto de turnos, con el nuevo o modificado, no puede cruzarse ni repetir nombres. */
  #validarTurnos = async (con, idEditado, turno) => {
    const otros = (await datos.filas(con, q.turnos)).filter((t) => t.id !== idEditado);
    const { errores } = analizarTurnos([...otros, turno]);
    if (errores.length) throw errorHttp(400, errores.join(" "));
  };

  #armar = async (session) => {
    const regionSecciones = await datos.filas(session, q.regionesSecciones).catch((err) => {
      if (err?.code === "42P01") return [];
      throw err;
    });
    const [zonas, secciones, listaTurnos, regiones, parametros, perfiles, pendientes, roles, conteoRoles, listaStr, detallesStr] = await Promise.all([
      datos.filas(session, q.zonas),
      datos.filas(session, q.secciones),
      datos.filas(session, q.turnos),
      datos.filas(session, q.regiones),
      datos.filas(session, q.parametrosDePrioridad),
      datos.filas(session, q.perfiles),
      datos.filas(session, q.pendientesPorZona(Object.values(MODULOS))),
      cargarRoles(session),
      datos.filas(session, qRoles.conteoPorRol),
      datos.filas(session, q.strs),
      datos.filas(session, q.strDetalles),
    ]);
    const nombresRol = new Map(roles.map((r) => [r.id, r.nombre]));

    const zonasSalida = zonas.map((z) => ({
      id: z.id,
      nombre: z.nombre,
      estado: z.estado,
      pendientes: pendientes.find((p) => p.zona_id === z.id)?.n ?? 0,
      secciones: secciones.filter((s) => s.zona_id === z.id).map((s) => ({ id: s.id, nombre: s.nombre, estado: s.estado })),
    }));

    const prioridades = parametros
      .filter((p) => p.tipo === TIPO_PRIORIDAD)
      .map((p) => ({
        id: p.id,
        nombre: p.nombre,
        valor: Number(p.valor),
        estado: p.estado,
        tipos: parametros.filter((t) => t.tipo === tipoDeAlarmaDe(p.valor)).map((t) => ({ id: t.id, nombre: t.nombre, valor: Number(t.valor), estado: t.estado })),
      }))
      .sort((a, b) => a.valor - b.valor);

    const turnosSalida = listaTurnos.map((t) => ({ id: t.id, nombre: t.nombre, hora_inicio: corta(t.hora_inicio), hora_fin: corta(t.hora_fin) }));
    const { errores: erroresTurnos, avisos: avisosTurnos } = analizarTurnos(turnosSalida);
    const activas = zonasSalida.filter((z) => z.estado === 1);
    const usuariosConRol = await datos.filas(session, q.usuariosConRol);

    const pasos = [
      { clave: "zonas", etiqueta: "Al menos una zona activa", ok: activas.length > 0, bloqueante: true, detalle: `${activas.length} activas` },
      { clave: "secciones", etiqueta: "Secciones de las zonas", ok: activas.some((z) => z.secciones.some((s) => s.estado === 1)), bloqueante: false, detalle: `${secciones.filter((s) => s.estado === 1).length} activas` },
      { clave: "turnos", etiqueta: "Turnos con su horario", ok: turnosSalida.length > 0 && erroresTurnos.length === 0, bloqueante: true, detalle: erroresTurnos[0] ?? avisosTurnos[0] ?? `${turnosSalida.length} turnos` },
      { clave: "regiones", etiqueta: "Regiones para los eventos", ok: regiones.length > 0, bloqueante: true, detalle: `${regiones.length} regiones` },
      { clave: "prioridades", etiqueta: "Prioridades y tipos de alarma", ok: prioridades.some((p) => p.estado === 1 && p.tipos.some((t) => t.estado === 1)), bloqueante: false, detalle: `${prioridades.filter((p) => p.estado === 1).length} prioridades` },
      { clave: "administracion", etiqueta: "Un perfil con rol Responsable COR", ok: perfiles.some((p) => p.rol_id === 1), bloqueante: true, detalle: perfiles.filter((p) => p.rol_id === 1).map((p) => p.nombre).join(", ") },
      { clave: "personas", etiqueta: "Personas con rol de turnos", ok: usuariosConRol.some((u) => u.estado === "On"), bloqueante: false, detalle: `${usuariosConRol.filter((u) => u.estado === "On").length} activas` },
    ];

    return {
      zonas: zonasSalida,
      turnos: turnosSalida,
      avisos_turnos: avisosTurnos,
      errores_turnos: erroresTurnos,
      regiones: regiones.map((r) => ({ ...r, secciones: regionSecciones.filter((x) => x.region_id === r.id).map((x) => x.seccion_id) })),
      prioridades,
      str: listaStr.map((s) => ({
        id: s.id,
        nombre: s.nombre,
        zona_id: s.zona_id,
        seccion_id: s.seccion_id,
        estado: s.estado,
        detalle: detallesStr
          .filter((d) => d.str_id === s.id)
          .map((d) => ({ id: d.id, porcentaje_carga: d.porcentaje_carga, etapa_actuada: d.etapa_actuada, tiempo_disparo: d.tiempo_disparo, estado: d.estado })),
      })),
      perfiles: perfiles.map((p) => ({ codperfil: Number(p.codperfil), nombre: p.nombre, rol_id: p.rol_id, rol: p.rol_id ? nombresRol.get(Number(p.rol_id)) ?? `Rol ${p.rol_id}` : null, usuarios: p.usuarios, acceso_menu: p.acceso_menu })),
      roles: roles.map((r) => {
        const c = conteoRoles.find((x) => Number(x.rol_id) === r.id);
        return { id: r.id, nombre: r.nombre, descripcion: r.descripcion, sistema: r.sistema, perfiles: c?.perfiles ?? 0, personas: c?.personas ?? 0 };
      }),
      pasos,
      listo: pasos.filter((p) => p.bloqueante).every((p) => p.ok),
    };
  };
}
