import TurnosService from "./turnos.service.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosColaboracionModel from "../models/turnos.colaboracion.model.js";
import TurnosNotificaciones from "./turnos.notificaciones.service.js";
import TurnosTiempoReal from "./turnos.tiempoReal.service.js";
import { adaptarFilas, conOpciones, errorHttp, exigirModulo, exigirPermisoDeTarea, idValido, modulo } from "./turnos.registros.service.js";
import { ESTADO, MODULOS } from "../utils/turnosModulos.js";
import { construirAlcance, permiteAlcance, puedeDarPermisosA } from "../utils/turnosPermisos.js";
import { nombresDeRoles } from "./turnos.rolesEmpresa.js";
import { ETIQUETA_PERMISO, PERMISOS_TAREA, PLANTILLAS, esDuenio, normalizarPermisos, plantillaDe, puedeAbrirATodos, puedeCompartir } from "../utils/turnosAcceso.js";
import { clave, limpiarNombre } from "../utils/turnosAdmin.js";
import { cambiosDePermisos, construirEvento } from "../utils/turnosHistorial.js";
import { puedeVerRegistro } from "../utils/turnosRegistros.js";
import * as q from "../querys/turnos.colaboracion.query.js";
import { conPermiso as consultaConPermiso } from "../querys/turnos.avisos.query.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const datos = TurnosColaboracionModel.getInstance();
const notificaciones = TurnosNotificaciones.getInstance();
const tiempoReal = TurnosTiempoReal.getInstance();

const MAX_MIEMBROS = 100;
const MAX_CONCESIONES = 100;
const nombreDe = (p) => p.nombre ?? p.usuario;

/**
 * Colaboración por tarea (nuevo, no existe en el sistema original):
 *   · Equipos: el jefe de turno arma equipos con sus subordinados.
 *   · Permisos por tarea: una tarea puede quedar «restringida»; entonces solo la ven y operan su creador, quien la tiene a cargo,
 *     el Responsable COR y las personas o equipos a los que se les dio permiso (ver, editar, finalizar, transferir, historial, delegar).
 *   · Historial de cambios de una tarea y tareas que me compartieron.
 * Todo cambio queda en la auditoría. El servidor hace cumplir los permisos; la pantalla solo los refleja.
 */
export default class TurnosColaboracionService {
  static instance;
  static getInstance() {
    if (!TurnosColaboracionService.instance) TurnosColaboracionService.instance = new TurnosColaboracionService();
    return TurnosColaboracionService.instance;
  }

  // ── Equipos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Mis equipos (el rol 1 ve todos) y las personas que puedo poner en ellos. */
  equipos = async (session, usuarioCod) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "equipos.gestionar");
    const yo = Number(usuario.usuario_cod);
    const filas = await datos.filas(session, q.equipos, [usuario.permisos.has("tareas.acceso_total") ? null : yo]);
    const integrantes = filas.length ? await datos.filas(session, q.miembros, [filas.map((e) => Number(e.id))]) : [];
    const personas = await datos.filas(session, q.personasConRol);
    const nombresRol = await nombresDeRoles(session);
    return {
      equipos: filas.map((e) => ({
        id: Number(e.id),
        nombre: e.nombre,
        activo: e.estado === 1,
        jefe: { cod: Number(e.jefe_cod), nombre: e.jefe },
        propio: Number(e.jefe_cod) === yo,
        miembros: integrantes
          .filter((i) => Number(i.equipo_id) === Number(e.id))
          .map((i) => ({ cod: Number(i.cod), usuario: i.usuario, nombre: nombreDe(i), rol_id: i.rol_id, activo: i.estado === "On" })),
      })),
      candidatos: personas
        .filter((p) => Number(p.cod) !== yo && puedeDarPermisosA(usuario.permisos, p.rol_id))
        .map((p) => ({ cod: Number(p.cod), usuario: p.usuario, nombre: nombreDe(p), rol_id: p.rol_id, rol: nombresRol.get(Number(p.rol_id)) })),
    };
  };

  /** body: { nombre, miembros?: [cod] }. */
  equipoCrear = async (session, usuarioCod, body = {}) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "equipos.gestionar");
    const yo = Number(usuario.usuario_cod);
    const nombre = this.#nombre(body.nombre);
    const propios = await datos.filas(session, q.equiposDelJefe, [yo]);
    if (propios.some((e) => clave(e.nombre) === clave(nombre))) throw errorHttp(409, "Ya tienes un equipo con ese nombre.");
    const nombresRol = await nombresDeRoles(session);
    await base.transaccion(session, async (con) => {
      const { id } = await datos.una(con, q.insertarEquipo, [yo, nombre]);
      if (body.miembros !== undefined) await this.#fijarMiembros(con, usuario, id, body.miembros, nombresRol);
      await this.#auditar(con, usuario, "equipo_crear", { equipo_id: Number(id), nombre, miembros: (body.miembros ?? []).length });
    });
    return this.equipos(session, usuarioCod);
  };

  /** body: { nombre?, activo?, miembros?: [cod] } (los miembros se reemplazan por la lista). */
  equipoEditar = async (session, usuarioCod, id, body = {}) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "equipos.gestionar");
    const nombresRol = await nombresDeRoles(session);
    await base.transaccion(session, async (con) => {
      const e = await this.#equipoPropio(con, usuario, id);
      const nombre = body.nombre === undefined ? e.nombre : this.#nombre(body.nombre);
      if (clave(nombre) !== clave(e.nombre)) {
        const otros = (await datos.filas(con, q.equiposDelJefe, [Number(e.jefe_cod)])).filter((x) => Number(x.id) !== Number(e.id));
        if (otros.some((x) => clave(x.nombre) === clave(nombre))) throw errorHttp(409, "Ya tienes un equipo con ese nombre.");
      }
      if (body.activo !== undefined && typeof body.activo !== "boolean") throw errorHttp(400, "«activo» debe ser verdadero o falso.");
      const estado = body.activo === undefined ? e.estado : body.activo ? 1 : 0;
      await datos.ejecutar(con, q.actualizarEquipo, [e.id, nombre, estado]);
      if (body.miembros !== undefined) await this.#fijarMiembros(con, usuario, e.id, body.miembros, nombresRol);
      await this.#auditar(con, usuario, "equipo_editar", { equipo_id: Number(e.id), antes: { nombre: e.nombre, activo: e.estado === 1 }, despues: { nombre, activo: estado === 1 }, miembros: body.miembros?.length ?? null });
    });
    return this.equipos(session, usuarioCod);
  };

  /** Elimina el equipo y los permisos que tenía en tareas (quienes sean del equipo dejan de tener ese acceso). */
  equipoEliminar = async (session, usuarioCod, id) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "equipos.gestionar");
    await base.transaccion(session, async (con) => {
      const e = await this.#equipoPropio(con, usuario, id);
      const quitados = await datos.ejecutar(con, q.borrarConcesionesDeEquipo, [e.id]);
      await datos.ejecutar(con, q.eliminarEquipo, [e.id]);
      await this.#auditar(con, usuario, "equipo_eliminar", { equipo_id: Number(e.id), nombre: e.nombre, permisos_quitados: quitados });
    });
    return this.equipos(session, usuarioCod);
  };

  // ── Permisos por tarea ───────────────────────────────────────────────────────────────────────────────────────────────
  /** Quién puede ver y operar una tarea, y (si la persona puede cambiarlo) a quién se lo puede dar. */
  acceso = async (session, usuarioCod, claveModulo, id) => {
    const { m, fila, ctx, permisos } = await this.#tarea(session, usuarioCod, claveModulo, id);
    const yo = Number(ctx.usuario.usuario_cod);
    const compartir = puedeCompartir({ rolId: ctx.usuario.rol_id, permisosRol: ctx.usuario.permisos, usuarioCod: yo, fila, concedidos: permisos.concedidos });
    const pleno = puedeAbrirATodos({ rolId: ctx.usuario.rol_id, permisosRol: ctx.usuario.permisos, usuarioCod: yo, fila });
    // Quien colabora (por «delegar») solo cambia lo que él mismo agregó; el responsable y quien tiene acceso total, todo.
    const concesiones = (await this.#concesiones(session, m.clave, Number(fila.id))).map((c) => ({ ...c, puedo_cambiar: compartir && (pleno || c.otorgado_por?.cod === yo) }));
    const nombres = await datos.filas(session, q.nombresDe, [[fila.usuariocrear_id, fila.usuariorecibetur_id].filter((x) => x != null).map(Number)]);
    const persona = (cod) => (cod == null ? null : { cod: Number(cod), nombre: nombres.find((n) => Number(n.cod) === Number(cod))?.nombre ?? "(ya no existe)" });
    return {
      modulo: m.clave,
      id: Number(fila.id),
      restringida: permisos.restringida,
      // El responsable es quien la tiene a cargo ahora (si se transfirió) o, si no, quien la creó. Invitar a otros no cambia quién es.
      creador: persona(fila.usuariocrear_id),
      responsable: persona(fila.usuariorecibetur_id ?? fila.usuariocrear_id),
      soy_responsable: esDuenio(fila, yo),
      puede_compartir: compartir,
      // Dejar la tarea abierta a todos solo lo hace el Responsable COR o el jefe de turno dueño de la tarea (no quien solo recibió «delegar»).
      puede_abrir: puedeAbrirATodos({ rolId: ctx.usuario.rol_id, permisosRol: ctx.usuario.permisos, usuarioCod: yo, fila }),
      mis_permisos: PERMISOS_TAREA.filter((p) => permisos.efectivos.has(p)),
      concesiones,
      candidatos: compartir ? await this.#candidatos(session, ctx, fila) : { personas: [], equipos: [] },
      plantillas: Object.entries(PLANTILLAS).map(([k, p]) => ({ clave: k, nombre: p.nombre, permisos: [...p.permisos] })),
      permisos: PERMISOS_TAREA.map((p) => ({ clave: p, etiqueta: ETIQUETA_PERMISO[p] })),
    };
  };

  /**
   * Antes de crear una tarea: ¿puede la persona darle permisos a otros y a quiénes?, para elegirlos desde el formulario de creación.
   * La tarea todavía no existe: se evalúa como si la fuera a crear esta persona en esa zona. consulta: { zona_id }.
   */
  preparar = async (session, usuarioCod, claveModulo, consulta = {}) => {
    modulo(claveModulo); // un módulo desconocido responde 404
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    exigirModulo(ctx.usuario, claveModulo);
    const yo = Number(ctx.usuario.usuario_cod);
    const bruto = consulta.zona_id;
    const zonaId = bruto == null || bruto === "" || Number(bruto) === 0 ? null : Number(bruto);
    if (!permiteAlcance(ctx.alcance, zonaId, null)) throw errorHttp(403, "No puedes operar en esa zona.");
    const fila = { id: 0, zona_id: zonaId, usuariocrear_id: yo, usuariorecibetur_id: null };
    const compartir = puedeCompartir({ rolId: ctx.usuario.rol_id, permisosRol: ctx.usuario.permisos, usuarioCod: yo, fila });
    return {
      puede_compartir: compartir,
      candidatos: compartir ? await this.#candidatos(session, ctx, fila) : { personas: [], equipos: [] },
      plantillas: Object.entries(PLANTILLAS).map(([k, p]) => ({ clave: k, nombre: p.nombre, permisos: [...p.permisos] })),
      permisos: PERMISOS_TAREA.map((p) => ({ clave: p, etiqueta: ETIQUETA_PERMISO[p] })),
    };
  };

  /**
   * Cambia quién ve y opera una tarea. body: { restringida, concesiones: [{ tipo: "persona"|"equipo", id, plantilla? | permisos? }] }.
   * Reemplaza la lista. Quien solo tiene «delegar» no puede abrir la tarea a todos ni quitar a quienes no puede elegir.
   */
  accesoGuardar = async (session, usuarioCod, claveModulo, id, body = {}) => {
    const { m, fila, ctx, permisos } = await this.#tarea(session, usuarioCod, claveModulo, id);
    const { usuario } = ctx;
    const yo = Number(usuario.usuario_cod);
    if (!puedeCompartir({ rolId: usuario.rol_id, permisosRol: usuario.permisos, usuarioCod: yo, fila, concedidos: permisos.concedidos })) throw errorHttp(403, "No puedes cambiar quién accede a esta tarea.");
    if (typeof body.restringida !== "boolean") throw errorHttp(400, "Indica si la tarea queda restringida o abierta.");
    const pleno = puedeAbrirATodos({ rolId: usuario.rol_id, permisosRol: usuario.permisos, usuarioCod: yo, fila });
    if (!body.restringida && !pleno) throw errorHttp(403, "Solo el Responsable COR o el jefe de turno de la tarea pueden dejarla abierta a todos.");

    const candidatos = await this.#candidatos(session, ctx, fila);
    const antes = await this.#concesiones(session, m.clave, Number(fila.id));
    const par = (c) => `${c.tipo}:${c.id}`;
    const previas = new Map(antes.map((c) => [par(c), c]));
    const mismosPermisos = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

    // Lo que no cambia se acepta tal cual (la pantalla devuelve la lista completa, también lo que agregó otra persona) y solo se valida lo nuevo o
    // modificado. Quien colabora (por «delegar») solo cambia lo que él mismo agregó: si intenta cambiar lo de otra persona, se rechaza.
    const lista = Array.isArray(body.concesiones) ? body.concesiones : [];
    if (lista.length > MAX_CONCESIONES) throw errorHttp(400, `Una tarea admite permisos para hasta ${MAX_CONCESIONES} personas o equipos.`);
    const pedidosDe = (c) => (c.plantilla !== undefined ? PLANTILLAS[c.plantilla]?.permisos : normalizarPermisos(c.permisos).permisos);
    const vistas = new Set();
    const sinCambios = [];
    const porValidar = [];
    for (const c of lista) {
      const k = `${c?.tipo}:${Number(c?.id)}`;
      if (vistas.has(k)) throw errorHttp(400, "Una persona o equipo está repetido en la lista.");
      vistas.add(k);
      const previa = previas.get(k);
      const pedidos = previa ? pedidosDe(c) : null;
      const igual = Boolean(previa && pedidos && mismosPermisos([...pedidos], previa.permisos));
      if (previa && !pleno && previa.otorgado_por?.cod !== yo) {
        if (!igual) throw errorHttp(409, `${previa.nombre} ya tiene permisos dados por ${previa.otorgado_por?.nombre ?? "otra persona"}; solo esa persona o el responsable de la tarea pueden cambiarlos.`);
        continue; // de otra persona y sin cambios: se conserva más abajo
      }
      if (igual) sinCambios.push({ tipo: previa.tipo, id: previa.id, permisos: previa.permisos });
      else porValidar.push(c);
    }
    const nuevas = body.restringida ? [...sinCambios, ...this.#concesionesDe(porValidar, candidatos)] : [];

    // Cada fila conserva quién la agregó y cuándo (lo nuevo lo agrega quien guarda).
    const conOrigen = (c) => {
      const previa = previas.get(par(c));
      return { tipo: c.tipo, id: c.id, permisos: c.permisos, otorgado_por: previa?.otorgado_por?.cod ?? yo, fecha: previa?.fecha ?? null };
    };
    const ajenas = pleno ? [] : antes.filter((c) => c.otorgado_por?.cod !== yo).map((c) => ({ tipo: c.tipo, id: c.id, permisos: c.permisos, otorgado_por: c.otorgado_por?.cod ?? null, fecha: c.fecha }));
    let finales = body.restringida ? [...ajenas, ...nuevas.map(conOrigen)] : [];

    // Si se quita a una persona, también se quita a quienes ella agregó (y a los que estos agregaron).
    const clavesFinales = new Set(finales.map(par));
    const personasQuitadas = new Set(antes.filter((c) => c.tipo === "persona" && !clavesFinales.has(par(c))).map((c) => c.id));
    const cascada = [];
    for (let hubo = true; hubo; ) {
      hubo = false;
      for (const f of [...finales]) {
        if (f.otorgado_por != null && f.otorgado_por !== yo && personasQuitadas.has(Number(f.otorgado_por))) {
          finales = finales.filter((x) => x !== f);
          cascada.push(f);
          if (f.tipo === "persona") personasQuitadas.add(f.id);
          hubo = true;
        }
      }
    }
    const quitadosPorCascada = cascada.map((f) => ({ tipo: f.tipo, id: f.id, nombre: previas.get(par(f))?.nombre ?? "(ya no existe)" }));
    const conPermisoAntes = (await datos.filas(session, consultaConPermiso, [m.clave, Number(fila.id)])).map((r) => Number(r.cod));

    let concesionesDespues = [];
    await base.transaccion(session, async (con) => {
      await datos.ejecutar(con, q.borrarConcesiones, [m.clave, Number(fila.id)]);
      if (body.restringida) {
        await datos.ejecutar(con, q.restringir, [m.clave, Number(fila.id), yo]);
        for (const c of finales) await datos.ejecutar(con, q.insertarConcesion, [m.clave, Number(fila.id), c.tipo, c.id, c.permisos, c.otorgado_por ?? yo, c.fecha ?? null]);
      } else {
        await datos.ejecutar(con, q.abrir, [m.clave, Number(fila.id)]);
      }
      concesionesDespues = body.restringida ? await this.#concesiones(con, m.clave, Number(fila.id)) : [];
      await base.insertAuditoria(con, {
        usuarioCod: yo, rolId: usuario.rol_id, accion: "permisos", modulo: m.clave, registroId: Number(fila.id),
        detalle: { restringida: { antes: permisos.restringida, despues: body.restringida }, concesiones: { antes: this.#paraAuditoria(antes), despues: this.#paraAuditoria(concesionesDespues) }, ...(quitadosPorCascada.length ? { quitados_por_cascada: quitadosPorCascada } : {}) },
      });
    });
    const conPermisoDespues = body.restringida ? (await datos.filas(session, consultaConPermiso, [m.clave, Number(fila.id)])).map((r) => Number(r.cod)) : [];
    const cambios = cambiosDePermisos(this.#paraAuditoria(antes), this.#paraAuditoria(concesionesDespues));
    notificaciones.permisos(session, { actor: usuario, m, fila, antes: conPermisoAntes, despues: conPermisoDespues, restringida: body.restringida, cambios });
    return { ...(await this.acceso(session, usuarioCod, claveModulo, id)), quitados_por_cascada: quitadosPorCascada };
  };

  /** Tareas pendientes que otra persona me compartió (restringidas, con algún permiso para mí), de todos los módulos. */
  compartidas = async (session, usuarioCod) => {
    const { usuario, alcance } = await turnos.baseDeUsuario(session, usuarioCod);
    if (!usuario) throw errorHttp(403, "No tienes acceso al módulo Entrega de turnos.");
    const yo = Number(usuario.usuario_cod);
    const salida = [];
    let total = 0;
    for (const m of Object.values(MODULOS)) {
      const crudas = (await registros.compartidasConmigo(session, m, yo)).filter((f) => puedeVerRegistro(alcance, f.zona_id));
      if (crudas.length === 0) continue;
      const porRevisar = new Map(crudas.map((f) => [Number(f.id), f.compartida_por_revisar === true]));
      // «por_revisar_compartida»: me la compartieron y todavía no la he abierto ni marcado como revisada (bloquea cerrar sesión).
      const filas = (await adaptarFilas(session, m, crudas, usuario)).map((f) => ({ ...f, por_revisar_compartida: porRevisar.get(Number(f.id)) === true }));
      salida.push({ clave: m.clave, total: filas.length, filas });
      total += filas.length;
    }
    return { total, modulos: salida };
  };

  // ── Presencia (quién está viendo o editando la tarea) ───────────────────────────────────────────────────────────────
  /** «Estoy viendo esta tarea» (la pantalla lo repite cada ~20 s). Devuelve quiénes la están viendo. body: { editando }. */
  presencia = async (session, usuarioCod, claveModulo, id, body = {}) => {
    const { m, fila, ctx } = await this.#tarea(session, usuarioCod, claveModulo, id);
    const u = ctx.usuario;
    const viendo = await tiempoReal.presenciaFijar(session, { modulo: m.clave, id: Number(fila.id) }, { cod: Number(u.usuario_cod), nombre: [u.pnombre, u.papellido].filter(Boolean).join(" ").trim() || u.usuario }, body.editando === true);
    return { viendo };
  };

  /** «Dejé de ver la tarea». */
  presenciaSalir = async (session, usuarioCod, claveModulo, id) => {
    const { m, fila, ctx } = await this.#tarea(session, usuarioCod, claveModulo, id);
    return { viendo: await tiempoReal.presenciaQuitar(session, { modulo: m.clave, id: Number(fila.id) }, Number(ctx.usuario.usuario_cod)) };
  };

  // ── Historial ────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Todo lo que le pasó a la tarea, lo más reciente primero: quién, cuándo y qué cambió (antes y después). */
  historial = async (session, usuarioCod, claveModulo, id) => {
    const { m, fila } = await this.#tarea(session, usuarioCod, claveModulo, id, "historial");
    const definicion = await conOpciones(session, m);
    const filas = await datos.filas(session, q.historial, [m.clave, Number(fila.id), JSON.stringify([{ modulo: m.clave, id: Number(fila.id) }])]);

    const destinatarios = [...new Set(filas.filter((f) => f.accion === "transferencia").map((f) => Number(f.detalle?.destinatario)).filter(Boolean))];
    const nombres = destinatarios.length ? await datos.filas(session, q.nombresDe, [destinatarios]) : [];
    const catalogos = {};
    for (const c of definicion.campos.filter((x) => x.tipo === "catalogo")) {
      if (!catalogos[c.catalogo]) catalogos[c.catalogo] = new Map((await registros.catalogo(session, c.catalogo)).map((r) => [Number(r.id), r.nombre]));
    }
    const ctx = { usuarios: new Map(nombres.map((n) => [Number(n.cod), n.nombre ?? n.usuario])), catalogos, tarea: { modulo: m.clave, id: Number(fila.id) } };
    const eventos = filas.map((f) => construirEvento(f, definicion, ctx));
    return { modulo: m.clave, id: Number(fila.id), total: eventos.length, eventos };
  };

  // ── Internos ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** La tarea, validada: existe, no está anulada, es de una zona que la persona puede ver y tiene el permiso pedido. */
  #tarea = async (session, usuarioCod, claveModulo, id, permiso = "ver") => {
    const m = modulo(claveModulo);
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    exigirModulo(ctx.usuario, claveModulo);
    const fila = await registros.obtener(session, m, idValido(id));
    if (!fila || fila.estado === ESTADO.ANULADO) throw errorHttp(404, "El registro no existe.");
    if (!puedeVerRegistro(ctx.alcance, fila.zona_id)) throw errorHttp(403, "No tienes acceso a ese registro.");
    const permisos = await exigirPermisoDeTarea(session, m, fila, ctx.usuario, permiso);
    return { m, fila, ctx, permisos };
  };

  #nombre = (texto) => {
    const r = limpiarNombre(texto, "El nombre del equipo", 100);
    if (r.error) throw errorHttp(400, r.error);
    return r.valor;
  };

  /** Un equipo que la persona puede administrar: el suyo, o cualquiera si es rol 1. */
  #equipoPropio = async (con, usuario, id) => {
    const n = Number(id);
    const e = Number.isInteger(n) && n > 0 ? await datos.una(con, q.equipoPorId, [n]) : null;
    if (!e) throw errorHttp(404, "El equipo no existe.");
    if (!usuario.permisos.has("tareas.acceso_total") && Number(e.jefe_cod) !== Number(usuario.usuario_cod)) throw errorHttp(403, "Ese equipo es de otro jefe de turno.");
    return e;
  };

  #fijarMiembros = async (con, usuario, equipoId, lista, nombresRol = new Map()) => {
    if (!Array.isArray(lista)) throw errorHttp(400, "Indica la lista de miembros (puede ir vacía).");
    if (lista.length > MAX_MIEMBROS) throw errorHttp(400, `Un equipo admite hasta ${MAX_MIEMBROS} personas.`);
    const cods = [...new Set(lista.map(Number))];
    if (cods.some((c) => !Number.isInteger(c) || c <= 0)) throw errorHttp(400, "Una de las personas indicadas no es válida.");
    const personas = await datos.filas(con, q.personasConRol);
    for (const c of cods) {
      const p = personas.find((x) => Number(x.cod) === c);
      if (!p) throw errorHttp(400, "Una de las personas no existe, está inactiva o no tiene rol en Entrega de turnos.");
      if (c === Number(usuario.usuario_cod)) throw errorHttp(400, "No hace falta incluirte en tu propio equipo.");
      if (!puedeDarPermisosA(usuario.permisos, p.rol_id)) throw errorHttp(400, `${nombreDe(p)} no es una de tus personas a cargo (${nombresRol.get(Number(p.rol_id)) ?? `Rol ${p.rol_id}`}).`);
    }
    await datos.ejecutar(con, q.borrarMiembros, [equipoId]);
    for (const c of cods) await datos.ejecutar(con, q.insertarMiembro, [equipoId, c]);
  };

  #auditar = (con, usuario, accion, detalle) =>
    base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion, modulo: null, registroId: null, detalle });

  #concesiones = async (destino, claveModulo, id) =>
    (await datos.filas(destino, q.concesionesDe, [claveModulo, id])).map((c) => ({
      tipo: c.sujeto_tipo,
      id: Number(c.sujeto_id),
      nombre: c.nombre ?? "(ya no existe)",
      permisos: c.permisos,
      plantilla: plantillaDe(c.permisos),
      otorgado_por: c.otorgado_por == null ? null : { cod: Number(c.otorgado_por), nombre: c.otorgado_por_nombre ?? "(ya no existe)" },
      fecha: c.fecha,
    }));

  #paraAuditoria = (lista) => lista.map((c) => ({ tipo: c.tipo, id: c.id, nombre: c.nombre, permisos: c.permisos }));

  /** A quién puede dar permisos la persona en esta tarea: sus personas a cargo que operan en la zona, y sus equipos activos. */
  #candidatos = async (session, { usuario }, fila) => {
    const yo = Number(usuario.usuario_cod);
    const personas = (await datos.filas(session, q.personasConRol)).filter((p) => Number(p.cod) !== yo && !esDuenio(fila, Number(p.cod)) && puedeDarPermisosA(usuario.permisos, p.rol_id));
    const nombresRol = await nombresDeRoles(session);
    const [asignaciones, zonas] = personas.length
      ? await Promise.all([datos.filas(session, q.asignacionesDe, [personas.map((p) => Number(p.cod))]), base.getZonasConSecciones(session)])
      : [[], []];
    const conZona = personas.filter((p) =>
      permiteAlcance(construirAlcance({ asignaciones: asignaciones.filter((a) => Number(a.usuario_cod) === Number(p.cod)), zonas }), fila.zona_id, null),
    );
    const equipos = (await datos.filas(session, q.equipos, [usuario.permisos.has("tareas.acceso_total") ? null : yo])).filter((e) => e.estado === 1);
    const integrantes = equipos.length ? await datos.filas(session, q.miembros, [equipos.map((e) => Number(e.id))]) : [];
    return {
      personas: conZona.map((p) => ({ cod: Number(p.cod), usuario: p.usuario, nombre: nombreDe(p), rol_id: p.rol_id, rol: nombresRol.get(Number(p.rol_id)) })),
      // `integrantes`: las personas del equipo a las que se les puede dar permiso en esta tarea (activas, a cargo de quien comparte y con acceso a la zona):
      // la pantalla las usa para elegir el permiso de cada una por separado en lugar de uno solo para todo el equipo.
      equipos: equipos.map((e) => {
        const delEquipo = integrantes.filter((i) => Number(i.equipo_id) === Number(e.id));
        const elegibles = delEquipo.map((i) => conZona.find((p) => Number(p.cod) === Number(i.cod))).filter(Boolean);
        return {
          id: Number(e.id),
          nombre: e.nombre,
          miembros: delEquipo.length,
          integrantes: elegibles.map((p) => ({ cod: Number(p.cod), usuario: p.usuario, nombre: nombreDe(p), rol_id: p.rol_id, rol: nombresRol.get(Number(p.rol_id)) })),
        };
      }),
    };
  };

  /** Valida la lista que envía la pantalla: cada persona o equipo debe ser elegible, sin repetir, con permisos válidos. */
  #concesionesDe = (lista, candidatos) => {
    if (!Array.isArray(lista)) throw errorHttp(400, "Indica la lista de personas y equipos con permiso (puede ir vacía).");
    if (lista.length > MAX_CONCESIONES) throw errorHttp(400, `Una tarea admite permisos para hasta ${MAX_CONCESIONES} personas o equipos.`);
    const vistas = new Set();
    return lista.map((c) => {
      const tipo = c?.tipo;
      const id = Number(c?.id);
      if (!["persona", "equipo"].includes(tipo) || !Number.isInteger(id) || id <= 0) throw errorHttp(400, "Una de las personas o equipos indicados no es válida.");
      const k = `${tipo}:${id}`;
      if (vistas.has(k)) throw errorHttp(400, "Una persona o equipo está repetido en la lista.");
      vistas.add(k);
      const elegible = tipo === "persona" ? candidatos.personas.some((p) => p.cod === id) : candidatos.equipos.some((e) => e.id === id);
      if (!elegible) {
        throw errorHttp(400, tipo === "persona" ? "Una de las personas no puede recibir permisos sobre esta tarea (debe ser una persona a tu cargo con acceso a la zona)." : "Uno de los equipos no existe, está desactivado o no es tuyo.");
      }
      let permisos;
      if (c.plantilla !== undefined) {
        if (!PLANTILLAS[c.plantilla]) throw errorHttp(400, "La plantilla de permisos no existe.");
        permisos = [...PLANTILLAS[c.plantilla].permisos];
      } else {
        const r = normalizarPermisos(c.permisos);
        if (r.error) throw errorHttp(400, r.error);
        permisos = r.permisos;
      }
      return { tipo, id, permisos };
    });
  };
}
