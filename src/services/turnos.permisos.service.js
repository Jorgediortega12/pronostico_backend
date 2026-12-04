import TurnosService from "./turnos.service.js";
import TurnosModel from "../models/turnos.model.js";
import * as q from "../querys/turnos.permisos.query.js";
import { cargarAjustes, invalidarAjustes } from "./turnos.permisosRol.js";
import { cargarRoles } from "./turnos.rolesEmpresa.js";
import { BLOQUEADOS_ROL_1, GRUPOS_PERMISO, catalogoDePermisos, diferenciasContraFabrica, matrizEfectiva, validarMatriz } from "../utils/turnosPermisos.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/**
 * Permisos por rol de Entrega de turnos, editables desde Configuración («Permisos por rol»). Parten de los de fábrica (CATALOGO_PERMISOS) y solo se
 * guardan las diferencias. Ver y cambiar requieren los permisos de administración; cada cambio queda en la auditoría.
 */
export default class TurnosPermisosService {
  static instance;
  static getInstance() {
    if (!TurnosPermisosService.instance) TurnosPermisosService.instance = new TurnosPermisosService();
    return TurnosPermisosService.instance;
  }

  #vista = async (session) => {
    const [ajustes, roles] = await Promise.all([cargarAjustes(session), cargarRoles(session)]);
    return {
      grupos: Object.entries(GRUPOS_PERMISO).map(([clave, etiqueta]) => ({ clave, etiqueta })),
      permisos: catalogoDePermisos(roles).map((p) => ({ clave: p.clave, grupo: p.grupo, etiqueta: p.etiqueta, descripcion: p.descripcion, de_fabrica: [...p.roles] })),
      roles: roles.map((r) => ({ id: r.id, nombre: r.nombre, descripcion: r.descripcion, sistema: r.sistema })),
      matriz: matrizEfectiva(ajustes, roles.map((r) => r.id)),
      // «Restablecer» solo toca los 4 roles de fábrica: hay algo que restablecer si alguno tiene diferencias.
      personalizado: ajustes.some((a) => Number(a.rol_id) <= 4),
      bloqueados: { 1: [...BLOQUEADOS_ROL_1] },
    };
  };

  /** Lo que cada rol puede hacer hoy, con lo de fábrica para comparar. */
  listar = async (session, usuarioCod) => {
    await turnos.exigirPermiso(session, usuarioCod, "admin.ver");
    return this.#vista(session);
  };

  /** Reemplaza la matriz completa. body: { matriz: { "<id del rol>": [claves], ... } } con todos los roles que existen. */
  guardar = async (session, usuarioCod, body = {}) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "admin.editar");
    const roles = await cargarRoles(session);
    const ids = roles.map((r) => r.id);
    const r = validarMatriz(body.matriz, roles);
    if (r.error) throw errorHttp(400, r.error);
    const antes = matrizEfectiva(await cargarAjustes(session), ids);
    const filas = diferenciasContraFabrica(r.matriz, ids, catalogoDePermisos(roles).map((c) => c.clave));

    await base.transaccion(session, async (con) => {
      await con.query(q.asegurarTabla);
      await con.query(q.borrarTodo);
      for (const f of filas) await con.query(q.insertar, [f.rol_id, f.permiso, f.permitido, Number(usuario.usuario_cod)]);
      const cambios = {};
      for (const rol of ids) {
        const antesR = new Set(antes[rol]);
        const despuesR = new Set(r.matriz[rol]);
        const dio = [...despuesR].filter((p) => !antesR.has(p));
        const quito = [...antesR].filter((p) => !despuesR.has(p));
        if (dio.length || quito.length) cambios[rol] = { dio, quito };
      }
      await base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "admin_permisos_rol", detalle: { cambios } });
    });
    invalidarAjustes(session);
    return this.#vista(session);
  };

  /** Vuelve los 4 roles de fábrica a sus permisos de fábrica (los roles creados desde Configuración conservan los suyos). */
  restablecer = async (session, usuarioCod) => {
    const usuario = await turnos.exigirPermiso(session, usuarioCod, "admin.editar");
    await base.transaccion(session, async (con) => {
      await con.query(q.asegurarTabla);
      await con.query(q.borrarDeFabrica);
      await base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "admin_permisos_rol", detalle: { restablecido: true } });
    });
    invalidarAjustes(session);
    return this.#vista(session);
  };
}
