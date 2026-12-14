import TurnosService from "./turnos.service.js";
import Logger from "../helpers/logger.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosColaboracionModel from "../models/turnos.colaboracion.model.js";
import TurnosNotificaciones from "./turnos.notificaciones.service.js";
import { modulosPermitidos, permisoDeModulo } from "../utils/turnosPermisos.js";
import { CATALOGOS, ESTADO, MODULOS, definicionPublica, moduloPorClave } from "../utils/turnosModulos.js";
import { permiteAlcance } from "../utils/turnosPermisos.js";
import { PERMISOS_TAREA, esDuenio, permisosEfectivos, puedeCompartir } from "../utils/turnosAcceso.js";
import { ACCIONES_QUE_MODIFICAN } from "../utils/turnosHistorial.js";
import { fechaLocalColombia, puedeVerRegistro, resumenErrores, validarCampos, validarRangoFechas, valorInformeDiario } from "../utils/turnosRegistros.js";
import { leerAreasConsulta } from "../utils/turnosAreas.js";
import { alcanceDelTurno, bandera } from "../utils/turnosAlcanceTurno.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const colaboracion = TurnosColaboracionModel.getInstance();
const notificaciones = TurnosNotificaciones.getInstance();

export const errorHttp = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode }, extra);

export const modulo = (clave) => {
  const m = moduloPorClave(clave);
  if (!m) throw errorHttp(404, "El módulo no existe.");
  return m;
};
/** El módulo de registro solo se abre si el rol lo tiene (Configuración → Permisos por rol → Módulos). Se valida también por URL y API, no solo en el menú. */
export const exigirModulo = (usuario, clave) => {
  if (!usuario.permisos.has(permisoDeModulo(clave))) throw errorHttp(403, "Tu rol no tiene acceso a este módulo.");
};
export const idValido = (id) => {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw errorHttp(400, "Identificador no válido.");
  return n;
};
const idONull = (v) => (v == null || v === "" || Number(v) === 0 ? null : Number(v));
const entre = (n, min, max, defecto) => (Number.isInteger(n) ? Math.min(Math.max(n, min), max) : defecto);
const FECHA_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Como CapitalizeFirstLetter del original: "BOLIVAR" -> "Bolivar" (así se guarda la sección de origen de una transferencia). */
export const capitalizar = (t) => {
  const s = String(t ?? "").trim();
  return s.length <= 1 ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1).toLowerCase();
};

/**
 * Copia de la definición con las listas que dependen de la base de la empresa ya resueltas (secciones, parámetros).
 * Los módulos sin esas listas se devuelven tal cual.
 */
export const conOpciones = async (session, m) => {
  if (!m.campos.some((c) => c.opcionesDe)) return m;
  const gruposParametros = new Map();
  const parametros = async (tipo) => {
    if (!gruposParametros.has(tipo)) {
      const filas = await registros.parametrosDeTipo(session, tipo);
      const base = [];
      const porValor = {};
      for (const f of filas) {
        const opcion = { valor: String(f.valor ?? "").trim(), etiqueta: String(f.nombre ?? "").trim() };
        if (f.tipo === tipo) base.push(opcion);
        else (porValor[f.tipo.slice(tipo.length)] ??= []).push(opcion);
      }
      gruposParametros.set(tipo, { base, porValor });
    }
    return gruposParametros.get(tipo);
  };

  const campos = [];
  for (const c of m.campos) {
    const de = c.opcionesDe;
    if (!de) campos.push(c);
    else if (de.fuente === "secciones") {
      const filas = await registros.secciones(session);
      campos.push({ ...c, opciones: filas.map((s) => ({ valor: capitalizar(s.nombre), etiqueta: capitalizar(s.nombre) })) });
    } else if (de.fuente === "parametros") {
      const g = await parametros(de.tipo);
      campos.push(de.dependiente ? { ...c, opcionesPorValor: g.porValor } : { ...c, opciones: g.base });
    } else campos.push(c);
  }
  return { ...m, campos };
};

const SIN_ACCESO_AL_REGISTRO = "No tienes acceso a ese registro.";
const NO_PENDIENTE = "La tarea no existe o se encuentra finalizada.";

/**
 * Fila de base de datos -> respuesta del API (campos del módulo, nombres legibles y qué acciones puede hacer esta persona).
 * extra: { efectivos (permisos sobre la tarea), compartir, restringida, modificado }: sin él se asume una tarea abierta sin datos de acceso.
 */
const adaptar = (m, f, permisosRol, extra = {}) => {
  const ef = extra.efectivos ?? new Set(PERMISOS_TAREA);
  const campos = {};
  for (const c of m.campos) {
    campos[c.clave] = f[c.clave] ?? null;
    if (c.tipo === "catalogo") campos[`${c.clave}__nombre`] = f[`${c.clave}__nombre`] ?? null;
  }
  const abierto = f.estado === ESTADO.PENDIENTE;
  return {
    id: f.id,
    campos,
    estado: f.estado,
    estado_nombre: m.estados[f.estado] ?? "SIN DATOS",
    informediario: f.informediario === 1,
    revisado: f.revisado,
    prioridad: f.prioridad_tarea ?? 2, // 1 alta, 2 media, 3 baja
    transferida: f.usuariorecibetur_id != null, // me la entregó otra persona
    por_revisar: f.revisado === null || f.revisado === undefined, // la recibí y aún no la he visto
    zona: f.zona_id == null ? null : { id: f.zona_id, nombre: f.zona },
    seccion: f.seccion_id == null ? null : { id: f.seccion_id, nombre: f.seccion },
    turno_creacion: f.turnocrear,
    turno_finalizacion: f.turnofinalizar,
    creador: f.usuariocrear_id == null ? null : { cod: Number(f.usuariocrear_id), nombre: f.creador },
    finalizador: f.usuariofinaliza_id == null ? null : { cod: Number(f.usuariofinaliza_id), nombre: f.finalizador },
    receptor: f.usuariorecibetur_id == null ? null : { cod: Number(f.usuariorecibetur_id), nombre: f.receptor },
    creado_en: f.fechacrearinicial,
    finalizado_en: f.fechacrearfin,
    restringida: Boolean(extra.restringida),
    // Cómo me llega la tarea: mis permisos sobre ella y si me la compartieron (no es mía y es restringida).
    acceso: { mis_permisos: PERMISOS_TAREA.filter((p) => ef.has(p)), compartida_conmigo: Boolean(extra.compartidaConmigo) },
    modificado: extra.modificado ?? null, // { fecha, accion, usuario: { cod, nombre } } o null si nadie la ha tocado desde que se creó
    // Cambia cada vez que alguien modifica la tarea. Quien edita la devuelve al guardar: si ya cambió, hay un conflicto que avisar.
    version: extra.version ?? 0,
    acciones: {
      editar: abierto && permisosRol.has("registros.editar") && ef.has("editar"),
      finalizar: abierto && permisosRol.has("registros.finalizar") && ef.has("finalizar"),
      anular: f.estado !== ESTADO.ANULADO && permisosRol.has("registros.anular"),
      habilitar: f.estado !== ESTADO.PENDIENTE && permisosRol.has("registros.habilitar"),
      historial: ef.has("historial"),
      compartir: Boolean(extra.compartir),
    },
  };
};

/**
 * Adapta varias filas de un mismo módulo con su información de acceso y «modificado por» (dos consultas en total, no una por fila).
 * usuario: el usuario del módulo (usuario_cod, rol_id).
 */
export const adaptarFilas = async (session, m, filas, usuario) => {
  if (filas.length === 0) return [];
  const yo = Number(usuario.usuario_cod);
  const ids = filas.map((f) => Number(f.id));
  const [acceso, modificadas] = await Promise.all([
    colaboracion.accesoDe(session, m.clave, ids, yo),
    colaboracion.ultimaModificacion(session, m.clave, ids, ACCIONES_QUE_MODIFICAN),
  ]);
  return filas.map((f) => {
    const a = acceso.get(Number(f.id));
    const efectivos = permisosEfectivos({ rolId: usuario.rol_id, permisosRol: usuario.permisos, usuarioCod: yo, fila: f, restringida: a.restringida, concedidos: a.concedidos });
    // Si nadie la ha tocado después de crearla, no se muestra «modificado»: la creación ya está en «creado por».
    const ultima = modificadas.get(Number(f.id));
    const modificado = ultima && ultima.accion !== "creacion" ? ultima : null;
    return adaptar(m, f, usuario.permisos, {
      efectivos,
      restringida: a.restringida,
      compartir: puedeCompartir({ rolId: usuario.rol_id, permisosRol: usuario.permisos, usuarioCod: yo, fila: f, concedidos: a.concedidos }),
      compartidaConmigo: a.restringida && !usuario.permisos.has("tareas.acceso_total") && !esDuenio(f, yo),
      modificado,
      version: ultima?.id ?? 0,
    });
  });
};

/**
 * Permisos de una persona sobre una tarea concreta (lanza 403 si le falta el permiso pedido). Devuelve { efectivos, restringida, concedidos }.
 * Es lo que hace cumplir el servidor: la pantalla solo oculta botones.
 */
export const exigirPermisoDeTarea = async (session, m, fila, usuario, permiso) => {
  const yo = Number(usuario.usuario_cod);
  const a = (await colaboracion.accesoDe(session, m.clave, [Number(fila.id)], yo)).get(Number(fila.id));
  const efectivos = permisosEfectivos({ rolId: usuario.rol_id, permisosRol: usuario.permisos, usuarioCod: yo, fila, restringida: a.restringida, concedidos: a.concedidos });
  if (!efectivos.has(permiso)) {
    throw errorHttp(403, permiso === "ver" ? SIN_ACCESO_AL_REGISTRO : "No tienes permiso para esta acción sobre esta tarea.");
  }
  return { efectivos, restringida: a.restringida, concedidos: a.concedidos };
};

export default class TurnosRegistrosService {
  static instance;
  static getInstance() {
    if (!TurnosRegistrosService.instance) TurnosRegistrosService.instance = new TurnosRegistrosService();
    return TurnosRegistrosService.instance;
  }

  /**
   * Definiciones de los módulos que el rol puede ver (el frontend dibuja listados y formularios a partir de esto)
   * y las opciones de cada catálogo que esos módulos usan (por ahora, las regiones).
   */
  modulos = async (session, usuarioCod) => {
    const usuarioMod = await turnos.exigirPermiso(session, usuarioCod, "registros.ver");
    const definiciones = [];
    for (const m of modulosPermitidos(usuarioMod.permisos)) definiciones.push(await conOpciones(session, m));
    const usados = [...new Set(definiciones.flatMap((m) => m.campos.filter((c) => c.tipo === "catalogo").map((c) => c.catalogo)))];
    const catalogos = {};
    for (const clave of usados) catalogos[clave] = await registros.catalogo(session, clave);
    // Las regiones dicen en qué secciones se ofrecen (sin secciones: en todas); el formulario filtra por la zona del turno.
    if (catalogos.ciudad_evento) {
      const ligas = await registros.regionesSecciones(session);
      catalogos.ciudad_evento = catalogos.ciudad_evento.map((r) => ({ ...r, secciones: ligas.filter((l) => Number(l.region_id) === Number(r.id)).map((l) => Number(l.seccion_id)) }));
    }
    return { modulos: definiciones.map(definicionPublica), catalogos };
  };

  listar = async (session, usuarioCod, clave, consulta = {}) => {
    const m = await conOpciones(session, modulo(clave));
    const { usuario, alcance } = await this.#base(session, usuarioCod, "registros.ver", clave);

    // Varias áreas a la vez («areas=2:3,2:4»): se ve lo de todas juntas. Con una sola zona (y, si se pide, su sección), como siempre.
    const areas = this.#areasConsultadas(alcance, consulta);
    const zonaId = areas ? null : idONull(consulta.zona_id);
    if (!areas && !permiteAlcance(alcance, zonaId, null)) throw errorHttp(403, "No puedes ver registros de esa zona.");
    // Con varias zonas y secciones a la vez, la pantalla pide también la sección activa para ver solo lo de esa sección (y lo que no tiene sección).
    const seccionId = areas ? null : idONull(consulta.seccion_id);
    if (seccionId !== null && !permiteAlcance(alcance, zonaId, seccionId)) throw errorHttp(403, "No puedes ver registros de esa sección.");

    const estado = consulta.estado === undefined || consulta.estado === "" ? "1" : String(consulta.estado);
    if (!["1", "2", "todos"].includes(estado)) throw errorHttp(400, "El estado indicado no es válido.");

    const filtros = {};
    for (const c of m.campos.filter((x) => x.filtro)) {
      const v = consulta[c.clave];
      if (v === undefined || v === "") continue;
      if (c.tipo === "seleccion") {
        if (!(c.opciones ?? []).some((o) => o.valor === String(v))) throw errorHttp(400, `${c.etiqueta} no es válido.`);
        filtros[c.clave] = String(v);
        continue;
      }
      const n = Number(v);
      if (!Number.isInteger(n)) throw errorHttp(400, `${c.etiqueta} no es válido.`);
      filtros[c.clave] = n;
    }
    for (const k of ["desde", "hasta"]) {
      if (consulta[k] && !FECHA_DIA.test(String(consulta[k]))) throw errorHttp(400, "Las fechas deben tener el formato AAAA-MM-DD.");
    }
    const limite = entre(Number(consulta.limite), 1, 500, 100);
    const pagina = entre(Number(consulta.pagina), 1, 100000, 1);

    const { filas, total } = await registros.listar(session, m, {
      soloTurno: await this.#soloTurno(session, usuario),
      turno: consulta.turno ? String(consulta.turno).slice(0, 100) : null,
      zonaId,
      seccionId,
      areas,
      estado,
      q: consulta.q ? String(consulta.q).trim().slice(0, 100) : "",
      desde: consulta.desde || null,
      hasta: consulta.hasta || null,
      filtros,
      limite,
      offset: (pagina - 1) * limite,
      visiblePara: usuario.permisos.has("tareas.acceso_total") ? null : Number(usuario.usuario_cod), // las tareas restringidas solo las ven quienes tienen permiso
    });
    return { modulo: m.clave, total, pagina, limite, filas: await adaptarFilas(session, m, filas, usuario) };
  };

  obtener = async (session, usuarioCod, clave, id, { visto = false } = {}) => {
    const m = modulo(clave);
    const { usuario, alcance } = await this.#base(session, usuarioCod, "registros.ver", clave);
    const fila = await this.#existente(session, m, idValido(id), alcance, usuario, "ver");
    if (visto) {
      // Abrir una tarea que me compartieron cuenta como revisarla: quien ayuda en una tarea no queda bloqueado por algo que ya vio.
      try {
        await registros.asegurarRevision(session);
        await registros.revisarUnaCompartida(session, m, Number(fila.id), Number(usuario.usuario_cod));
      } catch (err) {
        Logger.error(`[turnos.obtener] no se pudo marcar la tarea compartida como vista: ${err.message}`);
      }
    }
    return (await adaptarFilas(session, m, [fila], usuario))[0];
  };

  /**
   * Alta. body: { campos, informediario, estado (1 o 2), zona_id, seccion_id, turno_id }.
   * Crear un registro ya resuelto (estado 2) exige además la fecha final, como el formulario original.
   */
  crear = async (session, usuarioCod, clave, body = {}, ahora = new Date()) => {
    const m = await conOpciones(session, modulo(clave));
    const ctx = await this.#base(session, usuarioCod, "registros.crear", clave);
    const { usuario } = ctx;
    const { zonaId, seccionId, turno } = turnos.validarSeleccion(ctx, body);

    const estado = body.estado === undefined || body.estado === null || body.estado === "" ? ESTADO.PENDIENTE : Number(body.estado);
    if (![ESTADO.PENDIENTE, ESTADO.RESUELTA].includes(estado)) throw errorHttp(400, "El estado indicado no es válido.");

    const { valores, errores } = validarCampos(m, body.campos, "crear");
    let fin = null;
    if (estado === ESTADO.RESUELTA) {
      const f = validarCampos(m, body.campos, "finalizar");
      Object.assign(errores, f.errores);
      fin = f.valores;
    }
    const rango = estado === ESTADO.RESUELTA ? validarRangoFechas(m, valores[m.fechaInicio], fin?.[m.fechaFin]) : null;
    if (rango) errores[m.fechaFin] = rango;
    await this.#validarCatalogos(session, m, valores, errores);
    if (Object.keys(errores).length) throw errorHttp(400, resumenErrores(errores), { errores });

    const columnas = {
      ...valores,
      ...(fin ?? {}),
      zona_id: zonaId,
      seccion_id: seccionId,
      turnocrear: turno.nombre,
      usuariocrear_id: usuario.usuario_cod,
      usuarioinformediario_id: usuario.usuario_cod,
      usuariorevisado_id: usuario.usuario_cod, // quien lo crea ya lo conoce: no queda "por revisar" para él
      revisado: 0,
      informediario: valorInformeDiario(usuario.permisos, body.informediario),
      estado,
      ...(estado === ESTADO.RESUELTA ? { usuariofinaliza_id: usuario.usuario_cod, turnofinalizar: turno.nombre } : {}),
    };

    const id = await base.transaccion(session, async (con) => {
      const nuevo = await registros.insertar(con, m, columnas);
      await base.insertAuditoria(con, {
        usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "creacion", modulo: m.clave, registroId: nuevo,
        detalle: { estado, zona_id: zonaId, seccion_id: seccionId, turno: turno.nombre, hora: ahora.toISOString() },
      });
      return nuevo;
    });
    // Una tarea nueva no avisa a nadie (nadie la tenía a cargo), pero los listados y los números del menú de los demás se actualizan.
    notificaciones.tareaCambio(session, { accion: "creacion", m, fila: { id, usuariocrear_id: usuario.usuario_cod, usuariorecibetur_id: null }, actor: usuario });
    return this.obtener(session, usuarioCod, clave, id);
  };

  /** Edición de un registro pendiente. body: { campos, informediario }. Los resueltos ya no se editan (como en el original). */
  actualizar = async (session, usuarioCod, clave, id, body = {}) => {
    const m = await conOpciones(session, modulo(clave));
    const { usuario, alcance } = await this.#base(session, usuarioCod, "registros.editar", clave);
    const idn = idValido(id);
    const actual = await this.#existente(session, m, idn, alcance, usuario, "editar");
    if (actual.estado !== ESTADO.PENDIENTE) throw errorHttp(409, NO_PENDIENTE);

    const { valores, errores } = validarCampos(m, body.campos, "editar");
    await this.#validarCatalogos(session, m, valores, errores);
    if (Object.keys(errores).length) throw errorHttp(400, resumenErrores(errores), { errores });

    const columnas = { ...valores };
    // Solo los roles que deciden sobre el informe pueden cambiarlo; si no lo indican, queda como estaba.
    const informe = body.informediario === undefined ? actual.informediario : valorInformeDiario(usuario.permisos, body.informediario);
    columnas.informediario = usuario.permisos.has("informe.generar") ? informe : actual.informediario;
    if (actual.revisado === null || actual.revisado === undefined) {
      // Una tarea recibida por transferencia queda "por revisar"; editarla cuenta como haberla visto.
      columnas.revisado = 0;
      columnas.usuariorevisado_id = usuario.usuario_cod;
    }

    const cambios = {};
    for (const [k, v] of Object.entries(columnas)) {
      const antes = actual[k];
      if (String(antes ?? "") !== String(v ?? "")) cambios[k] = [antes ?? null, v ?? null];
    }

    await base.transaccion(session, async (con) => {
      await registros.bloquear(con, m, idn);
      // Si quien edita abrió la tarea y mientras tanto otra persona la cambió, no se pisa en silencio: se avisa (salvo que decida guardar igual).
      if (body.version !== undefined && body.version !== null && !body.forzar) {
        const vigente = (await colaboracion.ultimaModificacion(con, m.clave, [idn], ACCIONES_QUE_MODIFICAN)).get(idn);
        if (Number(vigente?.id ?? 0) !== Number(body.version)) {
          throw errorHttp(409, "Otra persona modificó esta tarea mientras la editabas. Revisa sus cambios antes de guardar.", { conflicto: true, modificado: vigente ?? null });
        }
      }
      const hecho = await registros.actualizar(con, m, idn, columnas);
      if (!hecho) throw errorHttp(409, NO_PENDIENTE);
      await base.insertAuditoria(con, {
        usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "edicion", modulo: m.clave, registroId: idn, detalle: { cambios, forzado: Boolean(body.forzar) || undefined },
      });
    });
    notificaciones.tareaCambio(session, { accion: "edicion", m, fila: actual, actor: usuario });
    return this.obtener(session, usuarioCod, clave, idn);
  };

  /** Finalizar (pasar a RESUELTA). body: { fechafin (opcional, por defecto ahora en Colombia), turno_id }. */
  finalizar = async (session, usuarioCod, clave, id, body = {}, ahora = new Date()) => {
    const m = modulo(clave);
    if (!m.fechaFin) throw errorHttp(400, "Este módulo no se finaliza.");
    const ctx = await this.#base(session, usuarioCod, "registros.finalizar", clave);
    const { usuario, alcance, turnos: catalogoTurnos } = ctx;
    const idn = idValido(id);
    const actual = await this.#existente(session, m, idn, alcance, usuario, "finalizar");
    if (actual.estado !== ESTADO.PENDIENTE) throw errorHttp(409, NO_PENDIENTE);

    const turno = catalogoTurnos.find((t) => t.id === Number(body.turno_id));
    if (!turno) throw errorHttp(400, "El turno indicado no existe.");

    const datos = { ...(body.campos ?? {}) };
    if (datos[m.fechaFin] === undefined || datos[m.fechaFin] === "") datos[m.fechaFin] = body[m.fechaFin] ?? fechaLocalColombia(ahora);
    const { valores, errores } = validarCampos(m, datos, "finalizar");
    const rango = validarRangoFechas(m, actual[m.fechaInicio], valores[m.fechaFin]);
    if (rango) errores[m.fechaFin] = rango;
    if (Object.keys(errores).length) throw errorHttp(400, resumenErrores(errores), { errores });

    await base.transaccion(session, async (con) => {
      const hecho = await registros.finalizar(con, m, idn, { fechaFin: valores[m.fechaFin], usuarioCod: usuario.usuario_cod, turno: turno.nombre });
      if (!hecho) throw errorHttp(409, NO_PENDIENTE);
      await base.insertAuditoria(con, {
        usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "finalizacion", modulo: m.clave, registroId: idn,
        detalle: { fecha_fin: valores[m.fechaFin], turno: turno.nombre },
      });
    });
    notificaciones.tareaCambio(session, { accion: "finalizacion", m, fila: actual, actor: usuario });
    return this.obtener(session, usuarioCod, clave, idn);
  };

  /** Anular (estado -1). Solo el rol 1, como en el original. */
  anular = async (session, usuarioCod, clave, id) => this.#cambiar(session, usuarioCod, clave, id, "registros.anular", "anulacion", registros.anular);

  /** Habilitar: devuelve a PENDIENTE un registro resuelto o anulado. Solo el rol 1. */
  habilitar = async (session, usuarioCod, clave, id) => this.#cambiar(session, usuarioCod, clave, id, "registros.habilitar", "habilitacion", registros.habilitar);

  /** Valores ya usados en un campo (para ofrecerlos al escribir; los catálogos de Oracle se escriben a mano en la entrega 1). */
  sugerencias = async (session, usuarioCod, clave, campo) => {
    const m = modulo(clave);
    await this.#base(session, usuarioCod, "registros.ver", clave);
    const c = m.campos.find((x) => x.clave === campo && x.sugerencias);
    if (!c) throw errorHttp(404, "Ese campo no ofrece sugerencias.");
    return registros.sugerencias(session, m, c.clave);
  };

  /**
   * Informe de tareas ("Mi turno"): mis pendientes de la zona, módulo por módulo. Son las que creé y nadie ha recibido
   * más las que otra persona me transfirió. consulta: { zona_id }.
   * Con el permiso «Reportar y transferir todo lo del turno» (consulta.todas) suma las que creó otra persona y nadie tiene a cargo (marcadas
   * `de_otra_persona`); con «Dejar constancia de lo finalizado» (consulta.constancia, consulta.desde = inicio del turno) suma las finalizadas
   * (marcadas `constancia`), que no cuentan como pendientes. Sin esas opciones la respuesta es la de siempre.
   */
  miTurno = async (session, usuarioCod, consulta = {}) => {
    const { usuario, alcance } = await this.#base(session, usuarioCod, "registros.ver");
    const zonaId = this.#zonaConsultada(alcance, consulta);
    const yo = Number(usuario.usuario_cod);
    const turno = bandera(consulta.todas) || bandera(consulta.constancia) ? alcanceDelTurno(usuario, consulta) : null;
    const mia = (f) => (f.creador?.cod === yo && !f.receptor) || f.receptor?.cod === yo;
    const salida = [];
    const resumen = { total: 0, transferidas: 0, por_revisar: 0, informe_diario: 0, de_otras: 0, constancias: 0 };
    for (const m of modulosPermitidos(usuario.permisos)) {
      const crudas = await registros.misTareas(session, m, zonaId, yo, turno?.todas ? { delTurno: true, desde: turno.desde } : {});
      const pendientes = (await adaptarFilas(session, m, crudas, usuario)).map((f) => ({ ...f, de_otra_persona: !mia(f) }));
      const finalizadas = turno?.constancia ? await registros.resueltasDelTurno(session, m, zonaId, { desde: turno.desde, visiblePara: turno.visiblePara }) : [];
      const constancias = (await adaptarFilas(session, m, finalizadas, usuario)).map((f) => ({ ...f, de_otra_persona: false, constancia: true }));
      salida.push({ clave: m.clave, total: pendientes.length + constancias.length, pendientes: pendientes.length, constancias: constancias.length, filas: [...pendientes, ...constancias] });
      resumen.total += pendientes.length;
      resumen.transferidas += pendientes.filter((f) => f.transferida).length;
      resumen.por_revisar += pendientes.filter((f) => f.por_revisar).length;
      resumen.informe_diario += pendientes.filter((f) => f.informediario).length;
      resumen.de_otras += pendientes.filter((f) => f.de_otra_persona).length;
      resumen.constancias += constancias.length;
    }
    return { zona_id: Array.isArray(zonaId) ? zonaId[0].zonaId : zonaId, resumen, modulos: salida };
  };

  /** Pendientes de la zona por módulo (los números de los menús). consulta: { zona_id }. */
  pendientes = async (session, usuarioCod, consulta = {}) => {
    const { usuario, alcance } = await this.#base(session, usuarioCod, "registros.ver");
    const zonaId = this.#zonaConsultada(alcance, consulta);
    const visiblePara = usuario.permisos.has("tareas.acceso_total") ? null : Number(usuario.usuario_cod);
    return { zona_id: Array.isArray(zonaId) ? zonaId[0].zonaId : zonaId, ...(await registros.pendientesPorModulo(session, modulosPermitidos(usuario.permisos), zonaId, visiblePara, await this.#soloTurno(session, usuario))) };
  };

  /** null = ve todos los turnos; si no, el recorte que se aplica a listados y contadores. */
  #soloTurno = async (session, usuario) => {
    if (usuario.permisos.has("registros.otros_turnos")) return null;
    const yo = Number(usuario.usuario_cod);
    return { turno: await registros.turnoIniciado(session, yo), yo };
  };

  /**
   * Tareas que me transfirieron y aún no reviso, de cualquier zona: mientras haya alguna no se puede cerrar sesión (regla del original:
   * «No puedes cerrar sesión con tareas pendientes por revisar»). Solo cuenta para quien puede revisar; quien no tiene el módulo, el permiso o
   * las tablas instaladas no tiene nada que revisar y nunca queda bloqueado. { total, modulos: [{ clave, nombre, n }] }.
   */
  porRevisarAlSalir = async (session, usuarioCod) => {
    const vacio = { total: 0, modulos: [] };
    let usuario;
    try {
      ({ usuario } = await this.#base(session, usuarioCod, "tareas.revisar"));
    } catch (err) {
      if (err?.statusCode) return vacio; // sin módulo, sin permiso o sin tablas: no hay nada que revisar
      throw err;
    }
    const porModulo = await registros.porRevisarRecibidas(session, Object.values(MODULOS), Number(usuario.usuario_cod));
    const modulos = Object.values(MODULOS)
      .map((m) => ({ clave: m.clave, nombre: m.titulo, n: porModulo[m.clave] ?? 0 }))
      .filter((m) => m.n > 0);
    return { total: modulos.reduce((s, m) => s + m.n, 0), modulos };
  };

  /** Marca como revisadas todas las que me transfirieron, de cualquier zona (la opción «marcar todas» al intentar cerrar sesión). */
  #revisarTodasRecibidas = async (session, usuario) => {
    await registros.asegurarRevision(session);
    const porModulo = {};
    const total = await base.transaccion(session, async (con) => {
      let suma = 0;
      for (const m of Object.values(MODULOS)) {
        // Lo que me transfirieron y lo que me compartieron para ayudar: las dos cosas se revisan antes de salir.
        const n = (await registros.revisarRecibidas(con, m, Number(usuario.usuario_cod))) + (await registros.revisarCompartidas(con, m, Number(usuario.usuario_cod)));
        if (n > 0) porModulo[m.clave] = n;
        suma += n;
      }
      if (suma > 0) {
        await base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "revision", modulo: null, registroId: null, detalle: { masiva: true, todas: true, por_modulo: porModulo } });
      }
      return suma;
    });
    return { revisadas: total, por_modulo: porModulo };
  };

  /** "Marcar tareas como revisadas": todas mis pendientes sin revisar pasan a revisadas. body: { zona_id } o { todas: true } (todas las recibidas, de cualquier zona). */
  marcarRevisadas = async (session, usuarioCod, body = {}) => {
    const { usuario, alcance } = await this.#base(session, usuarioCod, "tareas.revisar");
    if (bandera(body.todas)) return this.#revisarTodasRecibidas(session, usuario);
    const zonaId = this.#zonaConsultada(alcance, body);
    const porModulo = {};
    const total = await base.transaccion(session, async (con) => {
      let suma = 0;
      for (const m of Object.values(MODULOS)) {
        const n = await registros.revisarMias(con, m, zonaId, Number(usuario.usuario_cod));
        if (n > 0) porModulo[m.clave] = n;
        suma += n;
      }
      if (suma > 0) {
        await base.insertAuditoria(con, {
          usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "revision", modulo: null, registroId: null, detalle: { masiva: true, ...(Array.isArray(zonaId) ? { areas: zonaId } : { zona_id: zonaId }), por_modulo: porModulo },
        });
      }
      return suma;
    });
    return { revisadas: total, por_modulo: porModulo };
  };

  /** Al abrir una tarea recibida por transferencia o compartida conmigo queda revisada (para mí). Repetirlo no hace nada. */
  revisar = async (session, usuarioCod, clave, id) => {
    const m = modulo(clave);
    const { usuario, alcance } = await this.#base(session, usuarioCod, "tareas.revisar");
    const idn = idValido(id);
    await this.#existente(session, m, idn, alcance, usuario, "ver");
    await registros.asegurarRevision(session);
    await base.transaccion(session, async (con) => {
      const compartida = await registros.revisarUnaCompartida(con, m, idn, Number(usuario.usuario_cod));
      if ((await registros.revisarUna(con, m, idn, Number(usuario.usuario_cod))) || compartida) {
        await base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "revision", modulo: m.clave, registroId: idn, detalle: {} });
      }
    });
    return this.obtener(session, usuarioCod, clave, idn);
  };

  // ── internos ──────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Las áreas pedidas («areas=2:3,2:4») deben estar todas en el alcance de la persona. null si la consulta no trae áreas. */
  #areasConsultadas = (alcance, origen) => {
    const areas = leerAreasConsulta(origen.areas);
    if (areas === null) return null;
    if (!Array.isArray(areas)) throw errorHttp(400, areas.error);
    for (const a of areas) if (!permiteAlcance(alcance, a.zonaId, a.seccionId)) throw errorHttp(403, "No puedes ver registros de esa zona o sección.");
    return areas;
  };

  /** La zona pedida (null = sin asignar) debe estar en el alcance de la persona. Con varias áreas devuelve la lista. */
  #zonaConsultada = (alcance, origen) => {
    const areas = this.#areasConsultadas(alcance, origen);
    if (areas) return areas;
    const zonaId = idONull(origen.zona_id);
    if (!permiteAlcance(alcance, zonaId, null)) throw errorHttp(403, "No puedes ver registros de esa zona.");
    return zonaId;
  };

  #base = async (session, usuarioCod, permiso, claveModulo = null) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    if (permiso && !ctx.usuario.permisos.has(permiso)) throw errorHttp(403, "No tienes permiso para esta acción.");
    if (claveModulo) exigirModulo(ctx.usuario, claveModulo);
    return ctx;
  };

  /** El registro, si existe, no está anulado, su zona está en el alcance de la persona y tiene el permiso pedido sobre la tarea. */
  #existente = async (session, m, id, alcance, usuario, permiso = "ver") => {
    const fila = await registros.obtener(session, m, id);
    if (!fila || fila.estado === ESTADO.ANULADO) throw errorHttp(404, "El registro no existe.");
    if (!puedeVerRegistro(alcance, fila.zona_id)) throw errorHttp(403, SIN_ACCESO_AL_REGISTRO);
    await exigirPermisoDeTarea(session, m, fila, usuario, permiso);
    return fila;
  };

  /** Los campos de catálogo deben apuntar a una fila que exista (si no, la base fallaría con un error técnico). */
  #validarCatalogos = async (session, m, valores, errores) => {
    for (const c of m.campos.filter((x) => x.tipo === "catalogo")) {
      const v = valores[c.clave];
      if (v === undefined || v === null || errores[c.clave]) continue;
      if (!CATALOGOS[c.catalogo] || !(await registros.existeEnCatalogo(session, c.catalogo, v))) errores[c.clave] = `${c.etiqueta} no es válido.`;
    }
  };

  #cambiar = async (session, usuarioCod, clave, id, permiso, accion, operacion) => {
    const m = modulo(clave);
    const { usuario, alcance } = await this.#base(session, usuarioCod, permiso, clave);
    const idn = idValido(id);
    const antes = await registros.obtener(session, m, idn);
    if (!antes || (accion === "habilitacion" ? false : antes.estado === ESTADO.ANULADO)) throw errorHttp(404, "El registro no existe.");
    if (!puedeVerRegistro(alcance, antes.zona_id)) throw errorHttp(403, SIN_ACCESO_AL_REGISTRO);

    await base.transaccion(session, async (con) => {
      const hecho = await operacion(con, m, idn);
      if (!hecho) throw errorHttp(409, accion === "habilitacion" ? "El registro ya está pendiente." : "El registro ya está anulado.");
      await base.insertAuditoria(con, {
        usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion, modulo: m.clave, registroId: idn, detalle: { estado_anterior: antes.estado },
      });
    });
    notificaciones.tareaCambio(session, { accion: accion === "anulacion" ? "anulacion" : "habilitacion", m, fila: antes, actor: usuario });
    // Un registro anulado ya no se consulta (404): se devuelve solo el resultado de la acción.
    return accion === "anulacion" ? { id: idn, estado: ESTADO.ANULADO } : this.obtener(session, usuarioCod, clave, idn);
  };
}
