import TurnosModel from "../models/turnos.model.js";
import { NOMBRE_ROL, permisosDeRol, tienePermiso, turnoVigente, construirAlcance, permiteAlcance, finDelTurno, minutosEnBogota } from "../utils/turnosPermisos.js";

const model = TurnosModel.getInstance();

const errorHttp = (statusCode, message) => {
  const e = new Error(message);
  e.statusCode = statusCode;
  return e;
};

// Si el paquete SQL de Entrega de turnos no se ha instalado en la base de esa empresa, las tablas no existen (42P01).
const conTablaInstalada = async (fn) => {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === "42P01") throw errorHttp(404, "El módulo Entrega de turnos no está instalado en esta empresa.");
    throw err;
  }
};

export default class TurnosService {
  static instance;
  static getInstance() {
    if (!TurnosService.instance) TurnosService.instance = new TurnosService();
    return TurnosService.instance;
  }

  /** Usuario del módulo (con su rol, que sale de su perfil de SphaerAI) o lanza 403 si su perfil no tiene rol de turnos o está inactivo. */
  usuarioModulo = async (session, usuarioCod) => {
    if (usuarioCod == null) throw errorHttp(401, "Sesión sin usuario.");
    const usuario = await conTablaInstalada(() => model.getUsuarioModulo(session, usuarioCod));
    if (!usuario) throw errorHttp(403, "No tienes acceso al módulo Entrega de turnos.");
    return { ...usuario, rol_nombre: NOMBRE_ROL[usuario.rol_id] ?? `Rol ${usuario.rol_id}` };
  };

  /** Lanza 403 si el rol del usuario no tiene el permiso. Devuelve el usuario del módulo. */
  exigirPermiso = async (session, usuarioCod, permiso) => {
    const usuario = await this.usuarioModulo(session, usuarioCod);
    if (permiso && !tienePermiso(usuario.rol_id, permiso)) throw errorHttp(403, "No tienes permiso para esta acción.");
    return usuario;
  };

  /**
   * Inicio de turno (una vez por turno): la persona confirma en qué zona, sección y turno va a trabajar.
   * Se valida contra lo que su rol/asignaciones permiten (no se confía en la pantalla), se registra en la auditoría
   * y se devuelve cuándo vence (fin de ese turno, hora de Colombia). 0 o vacío = "sin asignar" (NULL), como en el original.
   */
  iniciarTurno = async (session, usuarioCod, { zona_id, seccion_id, turno_id }, ahora = new Date()) => {
    const usuario = await this.usuarioModulo(session, usuarioCod);
    const [asignaciones, zonas, turnos] = await Promise.all([
      model.getAsignaciones(session, usuarioCod),
      model.getZonasConSecciones(session),
      model.getTurnos(session),
    ]);
    const idONull = (v) => (v == null || Number(v) === 0 ? null : Number(v));
    const zonaId = idONull(zona_id);
    const seccionId = idONull(seccion_id);

    const turno = turnos.find((t) => t.id === Number(turno_id));
    if (!turno) throw errorHttp(400, "El turno indicado no existe.");

    const alcance = construirAlcance({ asignaciones, zonas });
    if (!permiteAlcance(alcance, zonaId, seccionId)) throw errorHttp(403, "No puedes operar en esa zona o sección.");
    const zona = zonas.find((z) => z.id === zonaId);
    if (zona && zona.secciones.length > 0 && seccionId === null) throw errorHttp(400, "Elige la sección.");

    const venceEn = finDelTurno(turno, ahora);
    await model.insertAuditoria(session, {
      usuarioCod: Number(usuario.usuario_cod),
      rolId: usuario.rol_id,
      accion: "inicio_turno",
      detalle: { zona_id: zonaId, seccion_id: seccionId, turno_id: turno.id, turno: turno.nombre, vence_en: venceEn.toISOString() },
    });
    return {
      zona_id: zonaId,
      seccion_id: seccionId,
      turno_id: turno.id,
      turno: { id: turno.id, nombre: turno.nombre, hora_inicio: turno.hora_inicio, hora_fin: turno.hora_fin },
      iniciado_en: ahora.toISOString(),
      vence_en: venceEn.toISOString(),
    };
  };

  /**
   * Todo lo que la pantalla necesita al abrir el módulo: quién es, qué rol tiene, qué puede hacer,
   * en qué zonas/secciones puede operar, los turnos y cuál corresponde a la hora actual (hora de Colombia).
   */
  contexto = async (session, usuarioCod, ahora = new Date()) => {
    const usuario = await this.usuarioModulo(session, usuarioCod);
    const [asignaciones, zonas, turnos] = await Promise.all([
      model.getAsignaciones(session, usuarioCod),
      model.getZonasConSecciones(session),
      model.getTurnos(session),
    ]);
    const vigente = turnoVigente(turnos, ahora);
    const min = minutosEnBogota(ahora);
    return {
      usuario: {
        cod: Number(usuario.usuario_cod),
        usuario: usuario.usuario,
        nombre: [usuario.pnombre, usuario.snombre, usuario.papellido, usuario.sapellido].filter(Boolean).join(" ").trim(),
        email: usuario.email,
        extension: usuario.extension,
      },
      rol: { id: usuario.rol_id, nombre: usuario.rol_nombre },
      permisos: permisosDeRol(usuario.rol_id),
      alcance: construirAlcance({ asignaciones, zonas }),
      turnos,
      turno_actual: vigente ? { id: vigente.id, nombre: vigente.nombre } : null,
      hora_colombia: `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`,
    };
  };
}
