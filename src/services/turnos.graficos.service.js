import TurnosService from "./turnos.service.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosGraficosModel from "../models/turnos.graficos.model.js";
import { zonaDeConsulta } from "./turnos.consultas.service.js";
import { moduloPorClave } from "../utils/turnosModulos.js";
import { modulosPermitidos } from "../utils/turnosPermisos.js";

const turnos = TurnosService.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const graficos = TurnosGraficosModel.getInstance();

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const DIA_MS = 86400000;
/** Días que se muestran si no se piden fechas, y el máximo que se puede pedir (la evolución va día por día). */
const DIAS_POR_DEFECTO = 30;
const DIAS_MAXIMO = 366;

const isoDia = (ms) => new Date(ms).toISOString().slice(0, 10);
const hoyEnBogota = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());

/** "AAAA-MM-DD" → milisegundos; lanza 400 si está mal escrita o no existe (30 de febrero). */
const leerDia = (v) => {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || isoDia(ms) !== String(v)) throw errorHttp(400, "Las fechas deben tener el formato AAAA-MM-DD.");
  return ms;
};

const rango = ({ desde, hasta }) => {
  const fin = leerDia(hasta || hoyEnBogota());
  const inicio = desde ? leerDia(desde) : fin - (DIAS_POR_DEFECTO - 1) * DIA_MS;
  if (inicio > fin) throw errorHttp(400, "La fecha inicial no puede ser posterior a la final.");
  const dias = (fin - inicio) / DIA_MS + 1;
  if (dias > DIAS_MAXIMO) throw errorHttp(400, `El rango de fechas no puede pasar de ${DIAS_MAXIMO} días.`);
  return { desde: isoDia(inicio), hasta: isoDia(fin), dias: Array.from({ length: dias }, (_, i) => isoDia(inicio + i * DIA_MS)) };
};

const conteo = (f) => ({ pendientes: f?.pendientes ?? 0, finalizadas: f?.finalizadas ?? 0 });

/**
 * Gráficos: cuántos registros se crearon en un rango de fechas (por módulo, zona, estado y día) y cuántas entregas de turno hubo por día.
 * Respeta las mismas reglas de visibilidad que Consultas; las anuladas no cuentan. Requiere el permiso «Ver gráficos».
 */
export default class TurnosGraficosService {
  static instance;
  static getInstance() {
    if (!TurnosGraficosService.instance) TurnosGraficosService.instance = new TurnosGraficosService();
    return TurnosGraficosService.instance;
  }

  /** consulta: { desde, hasta ("AAAA-MM-DD"; sin ellas, los últimos 30 días), modulos ("eventos,rtu_perturbadas"), zona_id (0 = sin asignar), seccion_id }. */
  obtener = async (session, usuarioCod, consulta = {}) => {
    const { usuario, alcance } = await turnos.baseDeUsuario(session, usuarioCod);
    if (!usuario.permisos.has("graficos.ver")) throw errorHttp(403, "No tienes permiso para esta acción.");

    const pedidos = [...new Set(String(consulta.modulos ?? "").slice(0, 600).split(",").map((x) => x.trim()).filter(Boolean))];
    const permitidos = modulosPermitidos(usuario.permisos);
    const modulos = pedidos.length
      ? pedidos.map((clave) => {
          const m = moduloPorClave(clave);
          if (!m) throw errorHttp(400, "Uno de los módulos pedidos no existe.");
          if (!permitidos.some((p) => p.clave === m.clave)) throw errorHttp(403, "Tu rol no tiene acceso a alguno de esos módulos.");
          return m;
        })
      : permitidos;

    const { desde, hasta, dias } = rango(consulta);
    const { zona, seccionId, zonaPedida } = zonaDeConsulta(alcance, consulta);
    const yo = Number(usuario.usuario_cod);
    const verTodas = usuario.permisos.has("entregas.ver_todas");

    const filas = await graficos.consultar(
      session,
      {
        modulos,
        desde,
        hasta,
        zona,
        seccionId,
        visiblePara: usuario.permisos.has("tareas.acceso_total") ? null : yo,
        soloTurno: usuario.permisos.has("registros.otros_turnos") ? null : { turno: await registros.turnoIniciado(session, yo), yo },
      },
      usuario.permisos.has("entregas.ver") ? { desde, hasta, zona: zonaPedida, seccionId, yo, zonasVisibles: verTodas ? alcance.zonas.map((z) => z.id) : null } : null,
    );

    const de = (dimension) => filas.registros.filter((f) => f.dimension === dimension);
    const porModulo = modulos.map((m) => ({ clave: m.clave, nombre: m.titulo, ...conteo(de("modulo").find((f) => f.modulo === m.clave)) }));
    const { pendientes, finalizadas } = porModulo.reduce((t, m) => ({ pendientes: t.pendientes + m.pendientes, finalizadas: t.finalizadas + m.finalizadas }), conteo());
    const porDia = new Map(de("dia").map((f) => [f.dia, f]));
    const entregasPorDia = new Map(filas.entregas.map((f) => [f.dia, f.total]));

    return {
      desde,
      hasta,
      totales: { creadas: pendientes + finalizadas, pendientes, finalizadas },
      por_modulo: porModulo,
      por_zona: de("zona")
        .map((f) => ({ zona_id: f.zona_id, nombre: f.zona ?? "Sin asignar", ...conteo(f) }))
        .sort((a, b) => b.pendientes + b.finalizadas - (a.pendientes + a.finalizadas)),
      por_dia: dias.map((dia) => ({ dia, ...conteo(porDia.get(dia)) })),
      // null = su rol no ve entregas; solo_propias = solo cuentan las que envió o recibió.
      entregas: usuario.permisos.has("entregas.ver")
        ? {
            solo_propias: !verTodas,
            total: filas.entregas.reduce((t, f) => t + f.total, 0),
            por_dia: dias.map((dia) => ({ dia, total: entregasPorDia.get(dia) ?? 0 })),
          }
        : null,
    };
  };
}
