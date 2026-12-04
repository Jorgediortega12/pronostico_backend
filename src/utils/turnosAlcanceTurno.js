// Qué incluyen del turno el informe diario y la transferencia, según lo que pide la persona y lo que su rol permite. Funciones puras (ver turnosAlcanceTurno.test.js).
//   · todas: también las tareas pendientes que creó otra persona y nadie tiene a cargo (permiso «turno.reportar_todo»).
//   · constancia: también las tareas finalizadas desde el inicio del turno, solo para la trazabilidad (permiso «turno.constancia»).

const HORAS_MAX_TURNO = 24;

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** Una opción que llega por la URL ("1", "true") o por el cuerpo (true). */
export const bandera = (v) => v === true || v === 1 || v === "1" || v === "true";

/** Inicio del turno a partir de lo que manda la pantalla: una fecha válida, no futura y no más antigua que HORAS_MAX_TURNO horas (si no, ese límite). Devuelve ISO. */
export const desdeDelTurno = (valor, ahora = new Date()) => {
  const limite = new Date(ahora.getTime() - HORAS_MAX_TURNO * 3600 * 1000);
  const d = valor ? new Date(valor) : null;
  const elegido = d && Number.isFinite(d.getTime()) && d <= ahora ? d : limite;
  return (elegido < limite ? limite : elegido).toISOString();
};

/**
 * opciones: { todas, constancia, desde }. usuario: el usuario del módulo (usuario_cod, permisos). Pedir algo sin tener el permiso es un 403.
 * Devuelve { todas, constancia, desde (ISO), visiblePara (null = ve todas las tareas, aunque estén restringidas) }.
 */
export const alcanceDelTurno = (usuario, opciones = {}, ahora = new Date()) => {
  const todas = bandera(opciones.todas);
  const constancia = bandera(opciones.constancia);
  if (todas && !usuario.permisos.has("turno.reportar_todo")) throw errorHttp(403, "No tienes permiso para reportar lo que creó otra persona.");
  if (constancia && !usuario.permisos.has("turno.constancia")) throw errorHttp(403, "No tienes permiso para dejar constancia de las tareas finalizadas.");
  return {
    todas,
    constancia,
    desde: desdeDelTurno(opciones.desde, ahora),
    visiblePara: usuario.permisos.has("tareas.acceso_total") ? null : Number(usuario.usuario_cod),
  };
};
