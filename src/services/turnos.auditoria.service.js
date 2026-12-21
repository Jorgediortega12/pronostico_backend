import TurnosService from "./turnos.service.js";
import TurnosAuditoriaModel from "../models/turnos.auditoria.model.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosColaboracionModel from "../models/turnos.colaboracion.model.js";
import { conOpciones } from "./turnos.registros.service.js";
import { cargarRoles } from "./turnos.rolesEmpresa.js";
import { MODULOS } from "../utils/turnosModulos.js";
import { puedeVerRegistro } from "../utils/turnosRegistros.js";
import { permisosEfectivos } from "../utils/turnosAcceso.js";
import { catalogoDePermisos, permisoDeModulo } from "../utils/turnosPermisos.js";
import { construirFila, etiquetaAccion, fechaHoraColombia, leerFiltros, opcionesAccion, opcionesModulo } from "../utils/turnosAuditoria.js";
import { construirAuditoriaExcel } from "../utils/turnosAuditoriaExcel.js";

const turnos = TurnosService.getInstance();
const auditoria = TurnosAuditoriaModel.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const colaboracion = TurnosColaboracionModel.getInstance();

export const TOPE_EXCEL = 5000;

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const entre = (n, min, max, defecto) => (Number.isInteger(n) ? Math.min(Math.max(n, min), max) : defecto);

/**
 * Auditoría COR: quién hizo qué en Entrega de turnos. Solo lectura. Requiere el permiso «Ver la auditoría»; quien lo tiene ve las acciones de
 * todas las personas y zonas (los enlaces solo salen hacia lo que además puede abrir). La excepción son las tareas restringidas que la persona
 * no puede ver: de ellas sale quién hizo qué, pero no el detalle.
 */
export default class TurnosAuditoriaService {
  static instance;
  static getInstance() {
    if (!TurnosAuditoriaService.instance) TurnosAuditoriaService.instance = new TurnosAuditoriaService();
    return TurnosAuditoriaService.instance;
  }

  listar = async (session, usuarioCod, consulta = {}) => {
    const base = await this.#base(session, usuarioCod);
    const filtros = leerFiltros(consulta);
    const limite = entre(Number(consulta.limite), 1, 100, 25);
    const pagina = entre(Number(consulta.pagina), 1, 100000, 1);
    const { filas, total } = await auditoria.listar(session, filtros, { limite, offset: (pagina - 1) * limite });
    return { total, pagina, limite, tope_excel: TOPE_EXCEL, filas: await this.#traducir(session, base, filas) };
  };

  /** Lo que se puede elegir en los filtros. */
  opciones = async (session, usuarioCod) => {
    await this.#base(session, usuarioCod);
    const usuarios = await auditoria.usuarios(session);
    return {
      usuarios: usuarios.map((u) => ({ cod: Number(u.cod), nombre: u.nombre ?? u.usuario })),
      acciones: opcionesAccion(),
      modulos: opcionesModulo(),
    };
  };

  /** Lo filtrado en Excel: las TOPE_EXCEL más recientes (el archivo lo dice si quedan más). */
  excel = async (session, usuarioCod, consulta = {}, ahora = new Date()) => {
    const base = await this.#base(session, usuarioCod);
    const filtros = leerFiltros(consulta);
    const { filas, total } = await auditoria.listar(session, filtros, { limite: TOPE_EXCEL, offset: 0 });

    const partes = [];
    if (filtros.desde) partes.push(`desde ${filtros.desde}`);
    if (filtros.hasta) partes.push(`hasta ${filtros.hasta}`);
    if (filtros.usuarioCod) {
      const [p] = await auditoria.personas(session, [filtros.usuarioCod]);
      partes.push(`persona: ${p?.nombre ?? p?.usuario ?? filtros.usuarioCod}`);
    }
    if (filtros.accion) partes.push(`acción: ${etiquetaAccion(filtros.accion)}`);
    if (filtros.modulo) partes.push(`módulo: ${opcionesModulo().find((o) => o.valor === consulta.modulo.trim())?.etiqueta}`);

    const buffer = await construirAuditoriaExcel({
      filas: await this.#traducir(session, base, filas),
      total,
      filtros: partes.length ? `Filtros: ${partes.join("; ")}.` : "Sin filtros.",
      generado: fechaHoraColombia(ahora),
    });
    return { buffer, nombre: `AuditoriaCOR_${fechaHoraColombia(ahora).slice(0, 10).split("/").reverse().join("-")}.xlsx` };
  };

  #base = async (session, usuarioCod) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    if (!ctx.usuario.permisos.has("auditoria.ver")) throw errorHttp(403, "No tienes permiso para esta acción.");
    return ctx;
  };

  /** Busca los nombres que hacen falta para esas filas y las convierte en lo que se muestra. */
  #traducir = async (session, base, filas) => {
    if (filas.length === 0) return [];
    const codigos = new Set();
    for (const f of filas) for (const c of [f.detalle?.destinatario, f.detalle?.usuario_cod]) if (Number.isSafeInteger(Number(c)) && Number(c) > 0) codigos.add(Number(c));
    const editados = [...new Set(filas.filter((f) => f.accion === "edicion" && MODULOS[f.modulo]).map((f) => f.modulo))];

    const [nombres, roles, personas, definiciones, abribles, ocultas] = await Promise.all([
      auditoria.nombres(session),
      cargarRoles(session),
      auditoria.personas(session, [...codigos]),
      Promise.all(editados.map((k) => conOpciones(session, MODULOS[k]))),
      this.#abribles(session, base, filas),
      this.#ocultas(session, base, filas),
    ]);
    for (const clave of ocultas) abribles.delete(clave);

    const catalogos = {};
    for (const c of definiciones.flatMap((m) => m.campos).filter((x) => x.tipo === "catalogo")) {
      if (!catalogos[c.catalogo]) catalogos[c.catalogo] = new Map((await registros.catalogo(session, c.catalogo)).map((r) => [Number(r.id), r.nombre]));
    }
    const prefijo = { modulos: "Módulo ", compartir_con: "Dar permisos a: " };
    const ctx = {
      ...nombres,
      catalogos,
      abribles,
      ocultas,
      entregasAbribles: this.#entregasAbribles(base, filas),
      modulos: Object.fromEntries(definiciones.map((m) => [m.clave, m])),
      usuarios: new Map(personas.map((p) => [Number(p.cod), p.nombre ?? p.usuario])),
      roles: new Map(roles.map((r) => [r.id, r.nombre])),
      permisos: new Map(catalogoDePermisos(roles).map((p) => [p.clave, `${prefijo[p.grupo] ?? ""}${p.etiqueta}`])),
    };
    return filas.map((f) => construirFila(f, ctx));
  };

  /** Set de "modulo:id" de las tareas de esas filas que existen, no están anuladas y la persona puede abrir (rol y zona). */
  #abribles = async (session, { usuario, alcance }, filas) => {
    const porModulo = new Map();
    for (const f of filas) {
      if (!MODULOS[f.modulo] || f.registro_id == null) continue;
      if (!usuario.permisos.has("registros.ver") || !usuario.permisos.has(permisoDeModulo(f.modulo))) continue;
      porModulo.set(f.modulo, (porModulo.get(f.modulo) ?? new Set()).add(Number(f.registro_id)));
    }
    const salida = new Set();
    await Promise.all(
      [...porModulo].map(async ([clave, ids]) => {
        for (const r of await auditoria.registrosExistentes(session, MODULOS[clave], [...ids])) {
          if (puedeVerRegistro(alcance, r.zona_id)) salida.add(`${clave}:${Number(r.id)}`);
        }
      }),
    );
    return salida;
  };

  /** Set de "modulo:id" de las tareas restringidas de esas filas que la persona no puede ver (las mismas reglas con que se abren). */
  #ocultas = async (session, { usuario }, filas) => {
    const salida = new Set();
    if (usuario.permisos.has("tareas.acceso_total")) return salida;
    const porModulo = new Map();
    for (const f of filas) {
      if (!MODULOS[f.modulo] || f.registro_id == null) continue;
      porModulo.set(f.modulo, (porModulo.get(f.modulo) ?? new Set()).add(Number(f.registro_id)));
    }
    const yo = Number(usuario.usuario_cod);
    await Promise.all(
      [...porModulo].map(async ([clave, ids]) => {
        const acceso = await colaboracion.accesoDe(session, clave, [...ids], yo);
        const restringidas = [...ids].filter((id) => acceso.get(id).restringida);
        if (restringidas.length === 0) return;
        const duenios = new Map((await auditoria.dueniosDeRegistros(session, MODULOS[clave], restringidas)).map((r) => [Number(r.id), r]));
        for (const id of restringidas) {
          const efectivos = permisosEfectivos({ rolId: usuario.rol_id, permisosRol: usuario.permisos, usuarioCod: yo, fila: duenios.get(id) ?? {}, restringida: true, concedidos: acceso.get(id).concedidos });
          if (!efectivos.has("ver")) salida.add(`${clave}:${id}`);
        }
      }),
    );
    return salida;
  };

  /** Las mismas reglas con que se abre una entrega: enviada o recibida por la persona, o de sus zonas si puede ver todas. */
  #entregasAbribles = ({ usuario, alcance }, filas) => {
    if (!usuario.permisos.has("entregas.ver")) return new Set();
    const yo = Number(usuario.usuario_cod);
    const todas = usuario.permisos.has("entregas.ver_todas");
    const propia = (f) => Number(f.usuario_entrega) === yo || Number(f.usuario_recibe) === yo;
    const enMisZonas = (f) => f.entrega_zona == null || alcance.zonas.some((z) => z.id === Number(f.entrega_zona));
    return new Set(filas.filter((f) => f.entrega_id != null && (propia(f) || (todas && enMisZonas(f)))).map((f) => Number(f.entrega_id)));
  };
}
