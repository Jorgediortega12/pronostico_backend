// Definición declarativa de los módulos de registro de Entrega de turnos. Es la ÚNICA fuente de verdad: de aquí salen
// la validación del servidor, las consultas y los formularios y listados que dibuja el frontend (GET .../turnos/modulos).
// Agregar un módulo = agregar una entrada aquí (la tabla ya existe en el paquete SQL); no hace falta código nuevo.
//
// Campos (tipo): entero | numero | texto | textoLargo | fechahora | catalogo | seleccion
//   requerido: obligatorio al crear y editar. soloFinalizar: se pide al finalizar (no al crear ni al editar).
//   lista: aparece en el listado. filtro: se puede filtrar el listado por este campo (catalogo/seleccion).
//   sugerencias: el formulario ofrece los valores ya usados (los catálogos de Oracle se escriben a mano en la entrega 1).

export const CATALOGOS = Object.freeze({
  ciudad_evento: { tabla: '"SphaerAI_turnos_ciudad_evento"', etiqueta: "nombre" },
});

// Estados del registro (columna estado). -1 es "anulado": no aparece nunca en los listados del módulo.
export const ESTADO = Object.freeze({ ANULADO: -1, PENDIENTE: 1, RESUELTA: 2 });

const ESTADOS_BASE = Object.freeze({ 1: "PENDIENTE", 2: "RESUELTA" });

export const MODULOS = Object.freeze({
  eventos: {
    clave: "eventos",
    tabla: '"SphaerAI_turnos_eventos"',
    titulo: "Eventos",
    singular: "Evento",
    estados: ESTADOS_BASE,
    fechaInicio: "fechainicio", // para el orden, el filtro por fechas y validar fecha final >= inicial
    fechaFin: "fechafin",
    campos: [
      { clave: "ciudad_evento_id", etiqueta: "Región", tipo: "catalogo", catalogo: "ciudad_evento", requerido: true, lista: true, filtro: true },
      { clave: "incidencia", etiqueta: "Incidencia", tipo: "entero", requerido: true, lista: true },
      { clave: "subestacion", etiqueta: "Subestación", tipo: "texto", max: 50, requerido: true, lista: true, sugerencias: true },
      { clave: "circuito", etiqueta: "Circuito/Línea", tipo: "texto", max: 50, requerido: true, lista: true, sugerencias: true },
      { clave: "elemento", etiqueta: "Elemento", tipo: "texto", max: 50, requerido: true, lista: true },
      { clave: "fechainicio", etiqueta: "Fecha inicial", tipo: "fechahora", requerido: true, lista: true },
      { clave: "fechafin", etiqueta: "Fecha final", tipo: "fechahora", soloFinalizar: true, lista: true },
      { clave: "observaciones", etiqueta: "Observaciones", tipo: "textoLargo", requerido: true, lista: true },
    ],
  },
});

export const moduloPorClave = (clave) => (Object.prototype.hasOwnProperty.call(MODULOS, clave) ? MODULOS[clave] : null);

/** Lo que se envía al frontend (sin detalles internos como el nombre de la tabla). */
export const definicionPublica = (m) => ({
  clave: m.clave,
  titulo: m.titulo,
  singular: m.singular,
  estados: m.estados,
  fechaInicio: m.fechaInicio ?? null,
  fechaFin: m.fechaFin ?? null,
  campos: m.campos.map(({ clave, etiqueta, tipo, max, requerido, soloFinalizar, lista, filtro, sugerencias, catalogo, opciones }) => ({
    clave, etiqueta, tipo, max, requerido: !!requerido, soloFinalizar: !!soloFinalizar, lista: !!lista, filtro: !!filtro, sugerencias: !!sugerencias, catalogo, opciones,
  })),
});
