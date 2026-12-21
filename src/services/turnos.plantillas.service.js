import TurnosService from "./turnos.service.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosPlantillasModel from "../models/turnos.plantillas.model.js";
import TurnosColaboracionModel from "../models/turnos.colaboracion.model.js";
import { conOpciones, errorHttp, exigirModulo, exigirPermisoDeTarea, idValido, modulo } from "./turnos.registros.service.js";
import { ESTADO } from "../utils/turnosModulos.js";
import { puedeVerRegistro, resumenErrores } from "../utils/turnosRegistros.js";
import { bandera } from "../utils/turnosAlcanceTurno.js";
import { camposCopiables, limpiarValores, puedeModificarPlantilla, puedeVerPlantilla, validarNombrePlantilla } from "../utils/turnosPlantillas.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const plantillas = TurnosPlantillasModel.getInstance();
const colaboracion = TurnosColaboracionModel.getInstance();

const NO_EXISTE = "La plantilla no existe.";
const NOMBRE_REPETIDO = "Ya hay una plantilla con ese nombre en este módulo.";
const AVISO_BASE_RESTRINGIDA = "La tarea de origen es restringida y el registro nuevo nace abierto: si debe seguir restringido, cambia quién puede verlo.";
const AVISO_PLANTILLA_RESTRINGIDA = "Los datos vienen de una tarea restringida: la plantilla no conserva la restricción y los registros creados con ella nacen abiertos.";

const resumen = (fila, usuario) => ({
  id: Number(fila.id),
  nombre: fila.nombre,
  compartida: fila.compartida === true,
  propia: Number(fila.usuario_cod) === Number(usuario.usuario_cod),
  duenio: fila.duenio ?? null,
  puede_modificar: puedeModificarPlantilla(fila, usuario),
});

const exigirCompartir = (usuario) => {
  if (!usuario.permisos.has("tareas.compartir")) throw errorHttp(403, "No tienes permiso para hacer una plantilla visible para todos.");
};

/**
 * Diligenciamiento rápido: valores para llenar un registro nuevo (a partir de otro o de una plantilla) y las plantillas. Todo exige poder crear
 * registros en el módulo; los valores siempre se validan contra la definición vigente del módulo (ver utils/turnosPlantillas.js).
 */
export default class TurnosPlantillasService {
  static instance;
  static getInstance() {
    if (!TurnosPlantillasService.instance) TurnosPlantillasService.instance = new TurnosPlantillasService();
    return TurnosPlantillasService.instance;
  }

  /** «Usar como base»: lo copiable de un registro que la persona puede ver. */
  desdeRegistro = async (session, usuarioCod, clave, id) => {
    const m = modulo(clave);
    const { usuario, alcance } = await this.#base(session, usuarioCod, clave);
    const fila = await registros.obtener(session, m, idValido(id));
    if (!fila || fila.estado === ESTADO.ANULADO) throw errorHttp(404, "El registro no existe.");
    if (!puedeVerRegistro(alcance, fila.zona_id)) throw errorHttp(403, "No tienes acceso a ese registro.");
    const { restringida } = await exigirPermisoDeTarea(session, m, fila, usuario, "ver");
    const copia = await this.#copia(session, m, fila);
    return restringida ? { ...copia, avisos: [AVISO_BASE_RESTRINGIDA, ...copia.avisos] } : copia;
  };

  /** «Copiar del último registro mío» del módulo (el último que creé y no está anulado). */
  desdeUltimoMio = async (session, usuarioCod, clave) => {
    const m = modulo(clave);
    const { usuario, alcance } = await this.#base(session, usuarioCod, clave);
    const id = await registros.ultimoCreadoPor(session, m, Number(usuario.usuario_cod), alcance.zonas.map((z) => z.id));
    if (id === null) throw errorHttp(404, "Aún no tienes registros en este módulo.");
    return this.desdeRegistro(session, usuarioCod, clave, id);
  };

  listar = async (session, usuarioCod, clave) => {
    const m = modulo(clave);
    const { usuario } = await this.#base(session, usuarioCod, clave);
    const filas = await plantillas.listar(session, m.clave, Number(usuario.usuario_cod));
    return { plantillas: filas.map((f) => resumen(f, usuario)) };
  };

  /** Los valores de una plantilla, revisados contra la definición de hoy. */
  obtener = async (session, usuarioCod, clave, id) => {
    const m = modulo(clave);
    const { usuario } = await this.#base(session, usuarioCod, clave);
    const fila = await this.#existente(session, m, id, usuario);
    const { valores, avisos } = await this.#limpiar(session, m, fila.campos);
    return { ...resumen(fila, usuario), valores, avisos };
  };

  /** body: { nombre, campos, compartida, origen_id? (el registro del que salió lo escrito, para avisar si es restringido) }. */
  crear = async (session, usuarioCod, clave, body = {}) => {
    const m = modulo(clave);
    const { usuario } = await this.#base(session, usuarioCod, clave);
    const nombre = this.#nombre(body.nombre);
    const compartida = bandera(body.compartida);
    if (compartida) exigirCompartir(usuario);
    const { campos, avisos } = await this.#camposAGuardar(session, m, body.campos);
    const restriccion = await this.#avisosDeOrigen(session, m, body.origen_id, usuario);

    await plantillas.asegurarTabla(session);
    const id = await this.#sinRepetir(() =>
      base.transaccion(session, async (con) => {
        const nuevo = await plantillas.insertar(con, { modulo: m.clave, usuarioCod: Number(usuario.usuario_cod), nombre, campos, compartida });
        await base.insertAuditoria(con, { usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "plantilla_crear", modulo: m.clave, detalle: { plantilla_id: nuevo, nombre, compartida } });
        return nuevo;
      }),
    );
    return { plantilla: resumen(await this.#existente(session, m, id, usuario), usuario), avisos: [...restriccion, ...avisos] };
  };

  /** Renombrar, actualizar los valores o cambiar la visibilidad. body: { nombre?, campos?, compartida?, origen_id? }; lo que no viene queda igual. */
  actualizar = async (session, usuarioCod, clave, id, body = {}) => {
    const m = modulo(clave);
    const { usuario } = await this.#base(session, usuarioCod, clave);
    const actual = await this.#modificable(session, m, id, usuario);
    const nombre = body.nombre === undefined ? actual.nombre : this.#nombre(body.nombre);
    const compartida = body.compartida === undefined ? actual.compartida : bandera(body.compartida);
    if (compartida && !actual.compartida) exigirCompartir(usuario);
    const nuevos = body.campos === undefined ? { campos: actual.campos, avisos: [] } : await this.#camposAGuardar(session, m, body.campos);

    const restriccion = body.campos === undefined ? [] : await this.#avisosDeOrigen(session, m, body.origen_id, usuario);

    await this.#sinRepetir(() =>
      base.transaccion(session, async (con) => {
        if (!(await plantillas.actualizar(con, Number(actual.id), { nombre, campos: nuevos.campos, compartida }))) throw errorHttp(404, NO_EXISTE);
        await base.insertAuditoria(con, {
          usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "plantilla_editar", modulo: m.clave,
          detalle: {
            plantilla_id: Number(actual.id),
            antes: { nombre: actual.nombre, compartida: actual.compartida },
            despues: { nombre, compartida },
            valores: body.campos !== undefined,
            ajena: Number(actual.usuario_cod) !== Number(usuario.usuario_cod),
          },
        });
      }),
    );
    return { plantilla: resumen({ ...actual, nombre, compartida }, usuario), avisos: [...restriccion, ...nuevos.avisos] };
  };

  eliminar = async (session, usuarioCod, clave, id) => {
    const m = modulo(clave);
    const { usuario } = await this.#base(session, usuarioCod, clave);
    const actual = await this.#modificable(session, m, id, usuario);
    await base.transaccion(session, async (con) => {
      if (!(await plantillas.eliminar(con, Number(actual.id)))) throw errorHttp(404, NO_EXISTE);
      await base.insertAuditoria(con, {
        usuarioCod: Number(usuario.usuario_cod), rolId: usuario.rol_id, accion: "plantilla_eliminar", modulo: m.clave,
        detalle: { plantilla_id: Number(actual.id), nombre: actual.nombre, compartida: actual.compartida },
      });
    });
    return { id: Number(actual.id) };
  };

  // ── internos ──────────────────────────────────────────────────────────────────────────────────────────────────────
  #base = async (session, usuarioCod, clave) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    if (!ctx.usuario.permisos.has("registros.crear")) throw errorHttp(403, "No tienes permiso para esta acción.");
    exigirModulo(ctx.usuario, clave);
    return ctx;
  };

  /** La plantilla si la persona la ve (las privadas de otros no existen para ella). */
  #existente = async (session, m, id, usuario) => {
    const fila = await plantillas.obtener(session, m.clave, idValido(id));
    if (!fila || !puedeVerPlantilla(fila, usuario.usuario_cod)) throw errorHttp(404, NO_EXISTE);
    return fila;
  };

  #modificable = async (session, m, id, usuario) => {
    const fila = await this.#existente(session, m, id, usuario);
    if (!puedeModificarPlantilla(fila, usuario)) throw errorHttp(403, "Solo quien creó la plantilla o el Responsable COR puede modificarla.");
    return fila;
  };

  /** El aviso que corresponde si lo que se va a guardar salió de una tarea restringida. */
  #avisosDeOrigen = async (session, m, origenId, usuario) => {
    if (origenId === undefined || origenId === null) return [];
    const id = idValido(origenId);
    const acceso = (await colaboracion.accesoDe(session, m.clave, [id], Number(usuario.usuario_cod))).get(id);
    return acceso.restringida ? [AVISO_PLANTILLA_RESTRINGIDA] : [];
  };

  #nombre = (valor) => {
    const r = validarNombrePlantilla(valor);
    if (r.error) throw errorHttp(400, r.error);
    return r.nombre;
  };

  #limpiar = async (session, m, datos) => {
    const resuelto = await conOpciones(session, m);
    const catalogos = {};
    for (const c of camposCopiables(resuelto)) if (c.tipo === "catalogo") catalogos[c.catalogo] = await registros.catalogo(session, c.catalogo);
    return limpiarValores(resuelto, datos, catalogos);
  };

  #copia = async (session, m, fila) => {
    const { valores, avisos, errores } = await this.#limpiar(session, m, fila);
    // Un dato antiguo que hoy no pasaría la validación (p. ej. más largo que el campo) no se copia.
    const antiguos = Object.keys(errores).map((k) => `${m.campos.find((c) => c.clave === k).etiqueta}: el valor no es válido y quedó vacío.`);
    return { origen_id: Number(fila.id), valores, avisos: [...avisos, ...antiguos] };
  };

  /** Lo que queda en la plantilla: lo mal escrito se rechaza; las opciones que ya no existen se quitan y se avisa. */
  #camposAGuardar = async (session, m, datos) => {
    const { valores, avisos, errores } = await this.#limpiar(session, m, datos);
    if (Object.keys(errores).length) throw errorHttp(400, resumenErrores(errores), { errores });
    if (Object.keys(valores).length === 0) throw errorHttp(400, "Llena al menos un campo (las fechas no se guardan) para guardar la plantilla.");
    return { campos: valores, avisos };
  };

  #sinRepetir = async (operacion) => {
    try {
      return await operacion();
    } catch (err) {
      if (err?.code === "23505") throw errorHttp(409, NOMBRE_REPETIDO);
      throw err;
    }
  };
}
