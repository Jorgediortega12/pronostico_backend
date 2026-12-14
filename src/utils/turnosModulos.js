// Definición declarativa de los módulos de registro de Entrega de turnos. Es la ÚNICA fuente de verdad: de aquí salen
// la validación del servidor, las consultas y los formularios y listados que dibuja el frontend (GET .../turnos/modulos).
// Agregar un módulo = agregar una entrada aquí (la tabla ya existe en el paquete SQL); no hace falta código nuevo.
//
// Campos (tipo): entero | numero | texto | textoLargo | fechahora | catalogo | seleccion
//   requerido: obligatorio al crear y editar. soloFinalizar: se pide al finalizar (no al crear ni al editar).
//   lista: aparece en el listado. filtro: se puede filtrar el listado por este campo (catalogo/seleccion).
//   sugerencias: el formulario ofrece los valores ya usados (los catálogos de Oracle se escriben a mano en la entrega 1).
//   activo: el campo ofrece el catálogo de activos de la empresa (Configuración → Catálogo de activos): "subestacion", "circuito" (circuitos y líneas)
//     o "elemento" (circuitos, líneas y transformadores). activoDe: clave del campo «subestacion» del mismo formulario; con ella solo se ofrecen los
//     activos de la subestación escrita. Es una ayuda: se sigue pudiendo escribir otro valor.
//   opciones: lista fija de una selección ({ valor, etiqueta }).
//   opcionesDe: lista de una selección que sale de la base de la empresa al consultar:
//     { fuente: "secciones" }                          las secciones activas (se guardan como en el original: "Bolivar")
//     { fuente: "parametros", tipo: "Prioridad" }      parámetros activos de ese tipo (valor = valor, etiqueta = nombre)
//     { fuente: "parametros", tipo: "Prioridad", dependiente: true }   las del tipo "Prioridad<n>", según el valor de `dependeDe`
//   dependeDe: clave del campo del que depende esta selección (al cambiar aquel, este se limpia).
//   informe: cómo sale el módulo en el Informe diario (Excel): orden, bloque (y subtitulo si comparte bloque), columnas en orden
//     (una clave de campo o "estado"), cabeceras que cambian de nombre y agruparPor (una tabla por región o por sección).

export const CATALOGOS = Object.freeze({
  ciudad_evento: { tabla: '"SphaerAI_turnos_ciudad_evento"', etiqueta: "nombre" },
});

// Estados del registro (columna estado). -1 es "anulado": no aparece nunca en los listados del módulo.
export const ESTADO = Object.freeze({ ANULADO: -1, PENDIENTE: 1, RESUELTA: 2 });

const ESTADOS_BASE = Object.freeze({ 1: "PENDIENTE", 2: "RESUELTA" });

// Campos que se repiten casi igual en todos los módulos.
const REGION = { clave: "ciudad_evento_id", etiqueta: "Región", tipo: "catalogo", catalogo: "ciudad_evento", requerido: true, lista: true, filtro: true };
const FECHA_INICIAL = { clave: "fechainicio", etiqueta: "Fecha inicial", tipo: "fechahora", requerido: true, lista: true };
const FECHA_FINAL = { clave: "fechafin", etiqueta: "Fecha final", tipo: "fechahora", soloFinalizar: true, lista: true };
const OBSERVACIONES = { clave: "observaciones", etiqueta: "Observaciones", tipo: "textoLargo", requerido: true, lista: true };
const texto = (clave, etiqueta, max, extra = {}) => ({ clave, etiqueta, tipo: "texto", max, requerido: true, lista: true, ...extra });

const modulo = (def) => ({ estados: ESTADOS_BASE, fechaInicio: "fechainicio", fechaFin: "fechafin", ...def });

export const MODULOS = Object.freeze({
  eventos: modulo({
    clave: "eventos",
    tabla: '"SphaerAI_turnos_eventos"',
    titulo: "Eventos",
    singular: "Evento",
    informe: { orden: 2, bloque: "EVENTOS (SDL - STR)", agruparPor: { campo: "ciudad_evento_id", fuente: "regiones" }, columnas: ["incidencia", "subestacion", "circuito", "elemento", "fechainicio", "fechafin", "estado", "observaciones"] },
    campos: [
      REGION,
      { clave: "incidencia", etiqueta: "Incidencia", tipo: "entero", requerido: true, lista: true },
      texto("subestacion", "Subestación", 50, { sugerencias: true, activo: "subestacion" }),
      texto("circuito", "Circuito/Línea", 50, { sugerencias: true, activo: "circuito", activoDe: "subestacion" }),
      texto("elemento", "Elemento", 50, { sugerencias: true, activo: "elemento", activoDe: "subestacion" }),
      FECHA_INICIAL,
      FECHA_FINAL,
      OBSERVACIONES,
    ],
  }),

  // Transferencias de carga entre circuitos. El original las separa por sección ("Transferencias de Bolivar"): aquí es un filtro.
  transferencias: modulo({
    clave: "transferencias",
    tabla: '"SphaerAI_turnos_transferencias"',
    titulo: "Transferencia por zona",
    singular: "Transferencia",
    informe: { orden: 1, bloque: "TRANSFERENCIAS DE CARGA", agruparPor: { campo: "origenregistro", fuente: "secciones", titulo: "TRANSFERENCIAS" }, columnas: ["circuitoa", "cargatransferidamva", "porcentage", "circuitob", "fecha_inicio", "fecha_final", "estado", "motivo"], cabeceras: { cargatransferidamva: "MW" } },
    estados: { 1: "VIGENTE", 2: "FINALIZADA" },
    fechaInicio: "fecha_inicio",
    fechaFin: "fecha_final",
    campos: [
      { clave: "origenregistro", etiqueta: "Sección", tipo: "seleccion", opcionesDe: { fuente: "secciones" }, requerido: true, lista: true, filtro: true },
      texto("circuitoa", "Cto transferido", 500, { sugerencias: true, activo: "circuito" }),
      { clave: "cargatransferidamva", etiqueta: "MW", tipo: "numero", requerido: true, lista: true },
      { clave: "porcentage", etiqueta: "%", tipo: "entero", requerido: true, lista: true },
      texto("circuitob", "Cto que recibe", 500, { sugerencias: true, activo: "circuito" }),
      { clave: "fecha_inicio", etiqueta: "Fecha inicio", tipo: "fechahora", requerido: true, lista: true },
      { clave: "fecha_final", etiqueta: "Fecha fin", tipo: "fechahora", soloFinalizar: true, lista: true },
      { clave: "motivo", etiqueta: "Observaciones", tipo: "textoLargo", requerido: true, lista: true },
    ],
  }),

  rtu_perturbadas: modulo({
    clave: "rtu_perturbadas",
    tabla: '"SphaerAI_turnos_rtu_perturbadas"',
    titulo: "RTU perturbadas",
    singular: "RTU perturbada",
    informe: { orden: 3, bloque: "RTU PERTURBADAS", columnas: ["subestacion", "equipo", "fechainicio", "fechafin", "estado", "observaciones"] },
    campos: [texto("subestacion", "Subestación", 50, { sugerencias: true, activo: "subestacion" }), texto("equipo", "Equipo", 100), FECHA_INICIAL, FECHA_FINAL, OBSERVACIONES],
  }),

  sobrecargas: modulo({
    clave: "sobrecargas",
    tabla: '"SphaerAI_turnos_sobrecargas"',
    titulo: "Sobrecargas de transformadores y circuitos",
    singular: "Sobrecarga",
    informe: { orden: 4, bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "SOBRECARGAS TRANSFORMADORES Y CIRCUITOS", columnas: ["subestacion", "elemento", "fechainicio", "fechafin", "limite_actual", "limite_referencia", "ciudad_evento_id", "observaciones"] },
    campos: [
      texto("subestacion", "Subestación", 50, { sugerencias: true, activo: "subestacion" }),
      texto("elemento", "Elemento", 50, { sugerencias: true, activo: "elemento", activoDe: "subestacion" }),
      FECHA_INICIAL,
      FECHA_FINAL,
      { clave: "limite_actual", etiqueta: "Límite valor actual", tipo: "entero", requerido: true, lista: true },
      { clave: "limite_referencia", etiqueta: "Límite valor límite", tipo: "entero", requerido: true, lista: true },
      REGION,
      OBSERVACIONES,
    ],
  }),

  actuaciones: modulo({
    clave: "actuaciones",
    tabla: '"SphaerAI_turnos_actuaciones"',
    titulo: "Actuación de esquemas",
    singular: "Actuación",
    informe: { orden: 5, bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "ACTUACIÓN DE ESQUEMAS", columnas: ["elemento", "carga", "mw", "etapa", "fechainicio", "fechafin", "ciudad_evento_id", "observaciones"] },
    campos: [
      texto("elemento", "Elemento", 50),
      { clave: "carga", etiqueta: "Carga deslastrada", tipo: "entero", requerido: true, lista: true },
      { clave: "mw", etiqueta: "MW", tipo: "entero", requerido: true, lista: true },
      texto("etapa", "Etapa", 50),
      FECHA_INICIAL,
      FECHA_FINAL,
      REGION,
      OBSERVACIONES,
    ],
  }),

  // La prioridad y el tipo de alarma salen de los parámetros de la empresa (Prioridad, Prioridad1, Prioridad2…).
  alarmas_activas: modulo({
    clave: "alarmas_activas",
    tabla: '"SphaerAI_turnos_alarmas_activas"',
    titulo: "Alarmas activas más representativas",
    singular: "Alarma activa",
    informe: { orden: 6, bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "ALARMAS ACTIVAS MÁS REPRESENTATIVAS", columnas: ["subestacion", "elemento", "prioridad", "tipo_alarma", "fechainicio", "fechafin", "ciudad_evento_id", "observaciones"] },
    campos: [
      texto("subestacion", "Subestación", 500, { sugerencias: true, activo: "subestacion" }),
      texto("elemento", "Elemento", 500, { sugerencias: true, activo: "elemento", activoDe: "subestacion" }),
      { clave: "prioridad", etiqueta: "Prioridad", tipo: "seleccion", opcionesDe: { fuente: "parametros", tipo: "Prioridad" }, requerido: true, lista: true },
      { clave: "tipo_alarma", etiqueta: "Tipo de alarma", tipo: "seleccion", opcionesDe: { fuente: "parametros", tipo: "Prioridad", dependiente: true }, dependeDe: "prioridad", requerido: true, lista: true },
      FECHA_INICIAL,
      FECHA_FINAL,
      REGION,
      OBSERVACIONES,
    ],
  }),

  fallos_sistemas: modulo({
    clave: "fallos_sistemas",
    tabla: '"SphaerAI_turnos_fallos_sistemas"',
    titulo: "Fallos en sistemas corporativos",
    singular: "Fallo en sistema corporativo",
    informe: { orden: 7, bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "FALLO EN SISTEMAS CORPORATIVOS", columnas: ["tipo_programa", "fallo", "fechainicio", "fechafin", "observaciones"] },
    campos: [texto("tipo_programa", "Tipo de programa", 500, { sugerencias: true }), texto("fallo", "Fallo", 500), FECHA_INICIAL, FECHA_FINAL, OBSERVACIONES],
  }),

  personal_scd: modulo({
    clave: "personal_scd",
    tabla: '"SphaerAI_turnos_personal_scd"',
    titulo: "Personal en subestaciones sin consignación",
    singular: "Registro de personal",
    informe: { orden: 8, bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "PERSONAL EN SUBESTACIÓN SIN CONSIGNACIÓN", columnas: ["subestacion", "nombre", "turno", "fechainicio", "fechafin", "ciudad_evento_id", "observaciones"] },
    campos: [
      texto("subestacion", "Subestación", 500, { sugerencias: true, activo: "subestacion" }),
      texto("nombre", "Nombre", 500),
      {
        clave: "turno",
        etiqueta: "Turno",
        tipo: "seleccion",
        opciones: [
          { valor: "DIA", etiqueta: "DIA" },
          { valor: "NOCHE", etiqueta: "NOCHE" },
        ],
        requerido: true,
        lista: true,
      },
      FECHA_INICIAL,
      FECHA_FINAL,
      REGION,
      OBSERVACIONES,
    ],
  }),

  hechos_relevantes: modulo({
    clave: "hechos_relevantes",
    tabla: '"SphaerAI_turnos_hechos_relevantes"',
    titulo: "Hechos relevantes STR y STN",
    singular: "Hecho relevante",
    informe: { orden: 9, bloque: "HECHOS RELEVANTES STR Y STN", columnas: ["subestacion", "elemento", "fechainicio", "fechafin", "ciudad_evento_id", "observaciones"] },
    campos: [texto("subestacion", "Subestación", 100, { sugerencias: true, activo: "subestacion" }), texto("elemento", "Elemento", 100, { sugerencias: true, activo: "elemento", activoDe: "subestacion" }), REGION, FECHA_INICIAL, FECHA_FINAL, OBSERVACIONES],
  }),

  coordinacion_oms: modulo({
    clave: "coordinacion_oms",
    tabla: '"SphaerAI_turnos_coordinacion_oms"',
    titulo: "Coordinación OMS",
    singular: "Coordinación OMS",
    informe: { orden: 10, bloque: "COORDINACIÓN OMS", columnas: ["subestacion", "elemento", "descargo", "fechainicio", "fechafin", "ciudad_evento_id", "observaciones"] },
    campos: [
      texto("subestacion", "Subestación", 50, { sugerencias: true, activo: "subestacion" }),
      texto("elemento", "Elemento", 50, { sugerencias: true, activo: "elemento", activoDe: "subestacion" }),
      texto("descargo", "No. descargo/consignación", 50),
      FECHA_INICIAL,
      FECHA_FINAL,
      REGION,
      OBSERVACIONES,
    ],
  }),

  // Consignaciones por ejecutar y ejecutadas. Están en el menú del original pero NO salen en el Informe diario vigente (InformeDiario.rdlc
  // solo trae sus títulos; las tablas estaban en una copia vieja): por eso no tienen `informe`.
  consignaciones_ejecutar: modulo({
    clave: "consignaciones_ejecutar",
    tabla: '"SphaerAI_turnos_consignaciones_ejecutar"',
    titulo: "Consignaciones por ejecutar",
    singular: "Consignación por ejecutar",
    campos: [
      { clave: "numero", etiqueta: "Número", tipo: "entero", requerido: true, lista: true },
      texto("ambito", "Ámbito", 500, { sugerencias: true }),
      texto("elemento", "Elemento", 500, { sugerencias: true }),
      FECHA_INICIAL,
      FECHA_FINAL,
      { clave: "trabajosrealizar", etiqueta: "Trabajos a realizar", tipo: "textoLargo", requerido: true, lista: true },
      OBSERVACIONES,
    ],
  }),

  consignaciones_ejecutadas: modulo({
    clave: "consignaciones_ejecutadas",
    tabla: '"SphaerAI_turnos_consignaciones_ejecutadas"',
    titulo: "Consignaciones ejecutadas",
    singular: "Consignación ejecutada",
    fechaInicio: "fechainicioreal",
    fechaFin: "fechafinreal",
    campos: [
      { clave: "numero", etiqueta: "Número", tipo: "entero", requerido: true, lista: true },
      texto("ambito", "Ámbito", 500, { sugerencias: true }),
      texto("elemento", "Elemento", 500, { sugerencias: true }),
      OBSERVACIONES,
      texto("status", "Estado de la consignación", 500, { sugerencias: true }),
      { clave: "fechainicioreal", etiqueta: "Fecha inicio real", tipo: "fechahora", requerido: true, lista: true },
      { clave: "fechafinreal", etiqueta: "Fecha fin real", tipo: "fechahora", soloFinalizar: true, lista: true },
    ],
  }),
});

export const moduloPorClave = (clave) => (Object.prototype.hasOwnProperty.call(MODULOS, clave) ? MODULOS[clave] : null);

/** Lo que se envía al frontend (sin detalles internos como el nombre de la tabla). `m` puede traer las opciones ya resueltas. */
export const definicionPublica = (m) => ({
  clave: m.clave,
  titulo: m.titulo,
  singular: m.singular,
  estados: m.estados,
  fechaInicio: m.fechaInicio ?? null,
  fechaFin: m.fechaFin ?? null,
  campos: m.campos.map(({ clave, etiqueta, tipo, max, requerido, soloFinalizar, lista, filtro, sugerencias, activo, activoDe, catalogo, opciones, opcionesPorValor, dependeDe }) => ({
    clave, etiqueta, tipo, max, requerido: !!requerido, soloFinalizar: !!soloFinalizar, lista: !!lista, filtro: !!filtro, sugerencias: !!sugerencias, activo, activoDe, catalogo, opciones, opcionesPorValor, dependeDe,
  })),
});
