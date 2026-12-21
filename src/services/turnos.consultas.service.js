import TurnosService from "./turnos.service.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosConsultasModel from "../models/turnos.consultas.model.js";
import { moduloPorClave } from "../utils/turnosModulos.js";
import { modulosPermitidos, permiteAlcance, areasDeZona, turnoVigente, inicioDelTurno } from "../utils/turnosPermisos.js";
import { ORDENES, TOPE_RECORRIDO } from "../querys/turnos.consultas.query.js";

const turnos = TurnosService.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const consultas = TurnosConsultasModel.getInstance();

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const FECHA_DIA = /^\d{4}-\d{2}-\d{2}$/;
const entre = (n, min, max, defecto) => (Number.isInteger(n) ? Math.min(Math.max(n, min), max) : defecto);
const moduloPedido = (clave) => {
  const m = moduloPorClave(clave);
  if (!m) throw errorHttp(400, "Uno de los módulos pedidos no existe.");
  return m;
};
const texto = (v, max) => (v == null ? "" : String(v).trim().slice(0, max));

/**
 * Zona de la consulta: la pedida (debe estar en el alcance) o todo lo que la persona puede ver (undefined = sin filtro). La usan también los Gráficos.
 * Con asignación parcial, pedir la zona entera devuelve solo sus secciones. `zonaPedida` es la zona elegida tal cual (las entregas filtran por ella).
 */
export const zonaDeConsulta = (alcance, consulta) => {
  let zona;
  let seccionId = null;
  let zonaPedida;
  if (consulta.zona_id !== undefined && consulta.zona_id !== "") {
    const zonaId = Number(consulta.zona_id) === 0 ? null : Number(consulta.zona_id);
    seccionId = consulta.seccion_id ? Number(consulta.seccion_id) : null;
    if (zonaId !== null && !Number.isInteger(zonaId)) throw errorHttp(400, "La zona indicada no es válida.");
    if (seccionId !== null && !Number.isInteger(seccionId)) throw errorHttp(400, "La sección indicada no es válida.");
    if (!permiteAlcance(alcance, zonaId, seccionId)) throw errorHttp(403, "No puedes consultar registros de esa zona o sección.");
    zonaPedida = zonaId;
    const propia = seccionId === null ? alcance.zonas.find((z) => z.id === zonaId) : null;
    zona = propia?.parcial ? areasDeZona(propia) : zonaId;
  } else if (alcance.restringido) {
    zona = alcance.zonas.flatMap(areasDeZona);
  }
  return { zona, seccionId, zonaPedida };
};

/**
 * Consultas: busca tareas en todos los módulos de registro a la vez, sin el límite de 24 h de los listados, y respeta las mismas reglas de
 * visibilidad (zonas y secciones de la persona, tareas restringidas y «Ver tareas de otros turnos»). Requiere el permiso «Consultas».
 */
export default class TurnosConsultasService {
  static instance;
  static getInstance() {
    if (!TurnosConsultasService.instance) TurnosConsultasService.instance = new TurnosConsultasService();
    return TurnosConsultasService.instance;
  }

  /**
   * consulta: { q, modulos ("eventos,rtu_perturbadas"), estado ("1" | "2" | "todos"), creador, receptor, turno, informe ("1"),
   *   ambito ("turno": solo lo creado desde que empezó el turno en curso; "todo" o vacío: todo el historial),
   *   campo_fecha ("creacion" | "evento"), desde, hasta, zona_id (0 = sin asignar), seccion_id, orden, sentido, pagina, limite }.
   */
  consultar = async (session, usuarioCod, consulta = {}) => {
    const { usuario, alcance, turnos: turnosEmpresa } = await turnos.baseDeUsuario(session, usuarioCod);
    if (!usuario.permisos.has("consultas.ver")) throw errorHttp(403, "No tienes permiso para esta acción.");

    // Módulos: los pedidos (deben existir) o todos.
    const pedidos = texto(consulta.modulos, 600).split(",").map((x) => x.trim()).filter(Boolean);
    const permitidos = modulosPermitidos(usuario.permisos);
    const modulos = pedidos.length ? pedidos.map(moduloPedido) : permitidos;
    if (modulos.some((m) => !permitidos.some((p) => p.clave === m.clave))) throw errorHttp(403, "Tu rol no tiene acceso a alguno de esos módulos.");

    const estado = consulta.estado === undefined || consulta.estado === "" ? "todos" : String(consulta.estado);
    if (!["1", "2", "todos"].includes(estado)) throw errorHttp(400, "El estado indicado no es válido.");

    const campoFecha = consulta.campo_fecha === "evento" ? "evento" : "creacion";
    for (const k of ["desde", "hasta"]) if (consulta[k] && !FECHA_DIA.test(String(consulta[k]))) throw errorHttp(400, "Las fechas deben tener el formato AAAA-MM-DD.");
    if (consulta.desde && consulta.hasta && consulta.desde > consulta.hasta) throw errorHttp(400, "La fecha inicial no puede ser posterior a la final.");

    const { zona, seccionId } = zonaDeConsulta(alcance, consulta);

    const limite = entre(Number(consulta.limite), 1, 100, 25);
    const pagina = entre(Number(consulta.pagina), 1, 100000, 1);
    if (pagina * limite > TOPE_RECORRIDO) throw errorHttp(400, `Solo se pueden recorrer las primeras ${TOPE_RECORRIDO.toLocaleString("es-CO")} tareas: agrega filtros para afinar la búsqueda.`);
    const yo = Number(usuario.usuario_cod);

    // Turno actual: lo creado desde que empezó el turno que marca el reloj (si ningún turno cubre la hora, se consulta todo el historial).
    const ahora = new Date();
    const vigente = consulta.ambito === "turno" ? turnoVigente(turnosEmpresa, ahora) : null;
    const turnoActual = vigente ? { id: vigente.id, nombre: vigente.nombre, desde: inicioDelTurno(vigente, ahora).toISOString() } : null;

    const { filas, total, exacto } = await consultas.consultar(session, {
      modulos,
      estado,
      q: texto(consulta.q, 100),
      creador: texto(consulta.creador, 60),
      receptor: texto(consulta.receptor, 60),
      turno: texto(consulta.turno, 100),
      informe: consulta.informe === "1" || consulta.informe === 1 ? "1" : "",
      campoFecha,
      desde: consulta.desde || null,
      hasta: consulta.hasta || null,
      creadaDesde: turnoActual?.desde ?? null,
      zona,
      seccionId,
      visiblePara: usuario.permisos.has("tareas.acceso_total") ? null : yo,
      soloTurno: usuario.permisos.has("registros.otros_turnos") ? null : { turno: await registros.turnoIniciado(session, yo), yo },
      orden: Object.hasOwn(ORDENES, consulta.orden) ? consulta.orden : "creacion",
      sentido: consulta.sentido === "asc" ? "asc" : "desc",
      limite,
      offset: (pagina - 1) * limite,
    });

    return {
      total,
      total_exacto: exacto,
      pagina,
      limite,
      ambito: turnoActual ? "turno" : "todo",
      turno_actual: turnoActual,
      filas: filas.map(({ fecha_evento, fecha_evento_txt, ...f }) => {
        const m = moduloPorClave(f.modulo);
        return { ...f, fecha_evento: fecha_evento_txt, modulo_nombre: m.titulo, singular: m.singular, estado_nombre: m.estados[f.estado] ?? String(f.estado) };
      }),
    };
  };
}
