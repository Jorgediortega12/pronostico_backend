// Auditoría COR: convierte las filas de la auditoría del módulo en frases que una persona entiende. Funciones puras (ver turnosAuditoria.test.js).
//
// Del detalle guardado solo sale lo que cada acción nombra aquí (lista blanca): nunca el JSON tal cual, ni identificadores internos de archivos,
// ni campos que se agreguen en el futuro sin que alguien decida mostrarlos. Una acción desconocida sale sin detalle.
import { MODULOS } from "./turnosModulos.js";
import { cambiosDePermisos, describirCambios } from "./turnosHistorial.js";

/** acción -> [frase, área]. El área es el «módulo» de lo que no pertenece a un módulo de registro. */
const CATALOGO = {
  inicio_turno: ["Inició su turno", "turno"],
  creacion: ["Creó un registro", "tareas"],
  edicion: ["Editó un registro", "tareas"],
  finalizacion: ["Finalizó un registro", "tareas"],
  anulacion: ["Anuló un registro", "tareas"],
  habilitacion: ["Volvió a dejar pendiente un registro", "tareas"],
  revision: ["Marcó tareas como revisadas", "tareas"],
  permisos: ["Cambió quién puede ver y operar una tarea", "tareas"],
  plantilla_crear: ["Guardó una plantilla", "tareas"],
  plantilla_editar: ["Editó una plantilla", "tareas"],
  plantilla_eliminar: ["Eliminó una plantilla", "tareas"],
  transferencia: ["Transfirió el turno", "entregas"],
  recepcion: ["Confirmó que recibió un turno", "entregas"],
  informe_marcas: ["Cambió qué tareas entran en el informe diario", "informe"],
  equipo_crear: ["Creó un equipo", "equipos"],
  equipo_editar: ["Editó un equipo", "equipos"],
  equipo_eliminar: ["Eliminó un equipo", "equipos"],
  admin_primera_configuracion: ["Hizo la primera configuración", "configuracion"],
  admin_zona_crear: ["Creó una zona", "configuracion"],
  admin_zona_editar: ["Editó una zona", "configuracion"],
  admin_seccion_crear: ["Creó una sección", "configuracion"],
  admin_seccion_editar: ["Editó una sección", "configuracion"],
  admin_turno_crear: ["Creó un turno", "configuracion"],
  admin_turno_editar: ["Editó un turno", "configuracion"],
  admin_turno_eliminar: ["Eliminó un turno", "configuracion"],
  admin_region_crear: ["Creó una región", "configuracion"],
  admin_region_editar: ["Editó una región", "configuracion"],
  admin_region_eliminar: ["Eliminó una región", "configuracion"],
  admin_str_crear: ["Creó un STR", "configuracion"],
  admin_str_editar: ["Editó un STR", "configuracion"],
  admin_str_detalle_crear: ["Agregó una etapa a un STR", "configuracion"],
  admin_str_detalle_editar: ["Editó una etapa de un STR", "configuracion"],
  admin_prioridad_crear: ["Creó una prioridad de alarma", "configuracion"],
  admin_tipo_alarma_crear: ["Creó un tipo de alarma", "configuracion"],
  admin_parametro_editar: ["Editó una prioridad o tipo de alarma", "configuracion"],
  admin_asignaciones_editar: ["Cambió las zonas de una persona", "configuracion"],
  admin_perfil_rol: ["Cambió el rol de un perfil", "configuracion"],
  admin_rol_crear: ["Creó un rol", "configuracion"],
  admin_rol_editar: ["Editó un rol", "configuracion"],
  admin_rol_eliminar: ["Eliminó un rol", "configuracion"],
  admin_permisos_rol: ["Cambió los permisos por rol", "configuracion"],
  admin_catalogo_importar: ["Importó el catálogo de activos", "configuracion"],
  admin_catalogo_estado: ["Activó o desactivó una subestación", "configuracion"],
};

export const AREAS = Object.freeze({
  turno: "Turno",
  tareas: "Tareas (varios módulos)",
  entregas: "Entregas",
  informe: "Informe diario",
  equipos: "Equipos",
  configuracion: "Configuración",
});

export const esAccion = (accion) => Object.hasOwn(CATALOGO, accion);
export const etiquetaAccion = (accion) => (esAccion(accion) ? CATALOGO[accion][0] : String(accion).replace(/_/g, " "));
export const opcionesAccion = () => Object.entries(CATALOGO).map(([valor, [etiqueta]]) => ({ valor, etiqueta })).sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));

export const opcionesModulo = () => [
  ...Object.values(MODULOS).map((m) => ({ valor: m.clave, etiqueta: m.titulo })),
  ...Object.entries(AREAS).map(([valor, etiqueta]) => ({ valor, etiqueta })),
];

/** El filtro «módulo» como lo entiende la consulta: un módulo de registro o un área. null si no existe. */
export const filtroDeModulo = (valor) => {
  if (Object.hasOwn(MODULOS, valor)) return { clave: valor };
  if (!Object.hasOwn(AREAS, valor)) return null;
  return { area: valor, acciones: Object.entries(CATALOGO).filter(([, [, area]]) => area === valor).map(([a]) => a) };
};

export const nombreModulo = (fila) => {
  if (fila.modulo) return MODULOS[fila.modulo]?.titulo ?? fila.modulo;
  return AREAS[CATALOGO[fila.accion]?.[1] ?? (String(fila.accion).startsWith("admin_") ? "configuracion" : "")] ?? "—";
};

// ── Filtros de la petición ─────────────────────────────────────────────────────────────────────────────────────────────
const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const esDia = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

/** consulta: { desde, hasta (AAAA-MM-DD, días de Colombia), usuario (código), accion, modulo (módulo de registro o área) } */
export const leerFiltros = (consulta) => {
  const texto = (k) => String(consulta[k] ?? "").trim();
  const filtros = {};
  for (const k of ["desde", "hasta"]) {
    if (!texto(k)) continue;
    if (!esDia(texto(k))) throw errorHttp(400, "Las fechas deben tener el formato AAAA-MM-DD.");
    filtros[k] = texto(k);
  }
  if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta) throw errorHttp(400, "La fecha inicial no puede ser posterior a la final.");
  if (texto("usuario")) {
    const cod = Number(texto("usuario"));
    if (!Number.isSafeInteger(cod) || cod <= 0) throw errorHttp(400, "La persona indicada no es válida.");
    filtros.usuarioCod = cod;
  }
  if (texto("accion")) {
    if (!esAccion(texto("accion"))) throw errorHttp(400, "El tipo de acción indicado no existe.");
    filtros.accion = texto("accion");
  }
  if (texto("modulo")) {
    const modulo = filtroDeModulo(texto("modulo"));
    if (!modulo) throw errorHttp(400, "El módulo indicado no existe.");
    filtros.modulo = modulo;
  }
  return filtros;
};

// ── Formato de valores ─────────────────────────────────────────────────────────────────────────────────────────────────
const PARTES_COLOMBIA = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Un instante como "07/12/2026 07:56" en hora de Colombia. */
export const fechaHoraColombia = (instante) => {
  const f = new Date(instante);
  if (Number.isNaN(f.getTime())) return "—";
  const p = Object.fromEntries(PARTES_COLOMBIA.formatToParts(f).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
};

/** Las fechas de las tareas ya están en hora de Colombia y sin zona: "2026-12-07T07:56:00" -> "07/12/2026 07:56". */
const fechaLocal = (texto) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(texto ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ""}` : (texto ?? null);
};

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const siNo = (v) => (v ? "Sí" : "No");
const activo = (v) => (v === undefined || v === null ? null : Number(v) === 1 || v === true ? "Activo" : "Inactivo");
const unir = (partes) => partes.filter(Boolean).join(" · ") || null;

/** [{ etiqueta, antes, despues }] de los campos que de verdad cambiaron. campos: [[clave, etiqueta, formato?]]. */
const comparar = (antes = {}, despues = {}, campos) =>
  campos
    .map(([clave, etiqueta, formato = (v) => v]) => {
      const texto = (v) => (v === undefined || v === null || v === "" ? null : String(formato(v)));
      return { etiqueta, antes: texto(antes?.[clave]), despues: texto(despues?.[clave]) };
    })
    .filter((c) => c.antes !== c.despues);

// ── Lugares y personas ─────────────────────────────────────────────────────────────────────────────────────────────────
const nombreZona = (ctx, id) => (id === null || id === undefined || Number(id) === 0 ? "Sin zona" : (ctx.zonas?.get(Number(id)) ?? "Zona eliminada"));
const nombreSeccion = (ctx, id) => (id === null || id === undefined || Number(id) === 0 ? null : (ctx.secciones?.get(Number(id)) ?? "Sección eliminada"));
const lugar = (ctx, a) => [nombreZona(ctx, a?.zona_id ?? a?.zonaId), nombreSeccion(ctx, a?.seccion_id ?? a?.seccionId)].filter(Boolean).join(" / ");
const lugares = (ctx, lista) => (lista?.length ? lista.map((a) => lugar(ctx, a)).join(", ") : "Ninguna");
const persona = (ctx, cod) => ctx.usuarios?.get(Number(cod)) ?? "una persona que ya no existe";
const rol = (ctx, id) => (id === null || id === undefined ? "Sin acceso" : (ctx.roles?.get(Number(id)) ?? `Rol ${id}`));
const str = (ctx, id) => `STR «${ctx.strs?.get(Number(id)) ?? "eliminado"}»`;

const MAX_TAREAS_LISTADAS = 30;
const listaDeTareas = (tareas = []) => {
  const porModulo = new Map();
  for (const t of tareas.slice(0, MAX_TAREAS_LISTADAS)) porModulo.set(t.modulo, [...(porModulo.get(t.modulo) ?? []), t.id]);
  const texto = [...porModulo].map(([m, ids]) => `${MODULOS[m]?.titulo ?? m}: N.º ${ids.join(", ")}`).join("; ");
  return tareas.length > MAX_TAREAS_LISTADAS ? `${texto} y ${tareas.length - MAX_TAREAS_LISTADAS} más` : texto;
};

const ETAPA = [["porcentaje_carga", "Porcentaje de carga"], ["etapa_actuada", "Etapa actuada"], ["tiempo_disparo", "Tiempo de disparo"]];
const ZONA_O_SECCION = [["nombre", "Nombre"], ["estado", "Estado", activo]];
const HORARIO = [["nombre", "Nombre"], ["hora_inicio", "Hora de inicio", (v) => String(v).slice(0, 5)], ["hora_fin", "Hora de fin", (v) => String(v).slice(0, 5)]];

const nombrado = (d) => ({ resumen: d.nombre ? `«${d.nombre}»` : null });
const edicionNombrada = (d, campos) => ({ resumen: d.despues?.nombre ? `«${d.despues.nombre}»` : null, cambios: comparar(d.antes, d.despues, campos) });

/** acción -> (detalle, ctx, fila) => { resumen?, cambios? } */
const DESCRIPCIONES = {
  inicio_turno: (d, ctx) => ({
    resumen: unir([d.turno && `Turno ${d.turno}`, lugares(ctx, d.areas ?? [d]), d.vence_en && `vence ${fechaHoraColombia(d.vence_en)}`]),
  }),
  creacion: (d, ctx) => ({ resumen: unir([d.turno && `Turno ${d.turno}`, lugar(ctx, d)]) }),
  edicion: (d, ctx, fila) => {
    const m = ctx.modulos?.[fila.modulo] ?? MODULOS[fila.modulo];
    const cambios = describirCambios(m, d.cambios, ctx).map((c) => {
      const esFecha = m?.campos?.find((x) => x.clave === c.clave)?.tipo === "fechahora";
      return { etiqueta: c.etiqueta, antes: esFecha ? fechaLocal(c.antes) : c.antes, despues: esFecha ? fechaLocal(c.despues) : c.despues };
    });
    return { resumen: cambios.length ? (d.forzado ? "Guardó aunque otra persona la había cambiado" : null) : "Guardó sin cambiar ningún dato", cambios };
  },
  finalizacion: (d) => ({ resumen: unir([d.turno && `Turno ${d.turno}`, d.fecha_fin && `fecha final ${fechaLocal(d.fecha_fin)}`]) }),
  anulacion: (d, ctx, fila) => ({ cambios: [{ etiqueta: "Estado", antes: MODULOS[fila.modulo]?.estados[d.estado_anterior] ?? null, despues: "ANULADA" }] }),
  habilitacion: (d, ctx, fila) => ({
    cambios: [{ etiqueta: "Estado", antes: Number(d.estado_anterior) === -1 ? "ANULADA" : (MODULOS[fila.modulo]?.estados[d.estado_anterior] ?? null), despues: MODULOS[fila.modulo]?.estados[1] ?? "PENDIENTE" }],
  }),
  revision: (d, ctx) => {
    if (!d.masiva) return {};
    const cuantas = Object.entries(d.por_modulo ?? {}).map(([m, n]) => `${n} de ${MODULOS[m]?.titulo ?? m}`).join(", ");
    return { resumen: unir(["Revisión de varias a la vez", cuantas, d.todas ? "de todas las zonas" : lugares(ctx, d.areas ?? [d])]) };
  },
  permisos: (d) => {
    const resumen = [];
    if (d.restringida && d.restringida.antes !== d.restringida.despues) resumen.push(d.restringida.despues ? "La dejó restringida" : "La dejó abierta a todos");
    if (d.quitados_por_cascada?.length) resumen.push(`también perdieron el acceso: ${d.quitados_por_cascada.map((x) => x.nombre).join(", ")}`);
    const cambios = cambiosDePermisos(d.concesiones?.antes, d.concesiones?.despues).map((c) => ({ etiqueta: c.etiqueta, antes: c.antes, despues: c.despues }));
    return { resumen: unir(resumen) ?? (cambios.length ? null : "Sin cambios de fondo"), cambios };
  },
  transferencia: (d, ctx) => ({
    resumen: unir([
      `A ${persona(ctx, d.destinatario)}`,
      d.turno && `turno ${d.turno}`,
      lugar(ctx, d),
      d.tareas?.length ? `${plural(d.tareas.length, "tarea", "tareas")} (${listaDeTareas(d.tareas)})` : "sin tareas pendientes",
      d.constancias?.length && `${d.constancias.length} finalizadas como constancia`,
      d.con_nota && "con nota de relevo",
    ]),
  }),
  recepcion: (d) => ({ resumen: d.informe_id ? "La entrega tenía informe diario" : null }),
  informe_marcas: (d) => ({ resumen: unir([d.incluidas && plural(d.incluidas, "tarea incluida", "tareas incluidas"), d.excluidas && plural(d.excluidas, "tarea excluida", "tareas excluidas")]) }),
  equipo_crear: (d) => ({ resumen: unir([`«${d.nombre}»`, plural(d.miembros ?? 0, "integrante", "integrantes")]) }),
  equipo_editar: (d) => ({
    resumen: unir([`«${d.despues?.nombre ?? d.antes?.nombre ?? ""}»`, d.miembros !== null && d.miembros !== undefined && `quedó con ${plural(d.miembros, "integrante", "integrantes")}`]),
    cambios: comparar(d.antes, d.despues, [["nombre", "Nombre"], ["activo", "Estado", activo]]),
  }),
  equipo_eliminar: (d) => ({ resumen: unir([`«${d.nombre}»`, d.permisos_quitados && `se quitaron ${plural(d.permisos_quitados, "permiso", "permisos")} sobre tareas`]) }),
  plantilla_crear: (d) => ({ resumen: unir([`«${d.nombre}»`, d.compartida && "visible para todos"]) }),
  plantilla_editar: (d) => ({
    resumen: unir([`«${d.despues?.nombre ?? ""}»`, d.ajena && "de otra persona", d.valores && "cambió sus valores"]),
    cambios: comparar(d.antes, d.despues, [["nombre", "Nombre"], ["compartida", "Visible para todos", siNo]]),
  }),
  plantilla_eliminar: (d) => ({ resumen: unir([`«${d.nombre}»`, d.compartida && "era visible para todos"]) }),
  admin_primera_configuracion: (d) => ({ resumen: unir([`Turnos creados: ${d.turnos ?? 0}`, `prioridades creadas: ${d.prioridades ?? 0}`]) }),
  admin_zona_crear: nombrado,
  admin_zona_editar: (d) => edicionNombrada(d, ZONA_O_SECCION),
  admin_seccion_crear: (d, ctx) => ({ resumen: unir([`«${d.nombre}»`, d.zona_id && `zona ${nombreZona(ctx, d.zona_id)}`]) }),
  admin_seccion_editar: (d) => edicionNombrada(d, ZONA_O_SECCION),
  admin_turno_crear: (d) => ({ resumen: unir([`«${d.nombre}»`, d.hora_inicio && `de ${String(d.hora_inicio).slice(0, 5)} a ${String(d.hora_fin).slice(0, 5)}`]) }),
  admin_turno_editar: (d) => edicionNombrada(d, HORARIO),
  admin_turno_eliminar: (d) => ({ resumen: unir([`«${d.nombre}»`, d.hora_inicio && `de ${String(d.hora_inicio).slice(0, 5)} a ${String(d.hora_fin).slice(0, 5)}`]) }),
  admin_region_crear: (d, ctx) => ({ resumen: unir([`«${d.nombre}»`, d.secciones?.length && `secciones: ${d.secciones.map((s) => nombreSeccion(ctx, s)).join(", ")}`]) }),
  // En esta acción «antes» y «despues» son el nombre, no un objeto.
  admin_region_editar: (d, ctx) => ({
    resumen: unir([`«${d.despues}»`, d.secciones && `secciones: ${d.secciones.map((s) => nombreSeccion(ctx, s)).join(", ") || "ninguna"}`]),
    cambios: d.antes === d.despues ? [] : [{ etiqueta: "Nombre", antes: d.antes ?? null, despues: d.despues ?? null }],
  }),
  admin_region_eliminar: nombrado,
  admin_str_crear: (d, ctx) => ({ resumen: unir([`«${d.nombre}»`, lugar(ctx, d)]) }),
  admin_str_editar: (d, ctx) =>
    edicionNombrada(d, [["nombre", "Nombre"], ["zona_id", "Zona", (v) => nombreZona(ctx, v)], ["seccion_id", "Sección", (v) => nombreSeccion(ctx, v)], ["estado", "Estado", activo]]),
  admin_str_detalle_crear: (d, ctx) => ({ resumen: unir([str(ctx, d.str_id), ...ETAPA.map(([k, etiqueta]) => d[k] && `${etiqueta.toLowerCase()} ${d[k]}`)]) }),
  admin_str_detalle_editar: (d, ctx) => ({ resumen: str(ctx, d.str_id), cambios: comparar(d.antes, d.despues, [...ETAPA, ["estado", "Estado", activo]]) }),
  admin_prioridad_crear: (d) => ({ resumen: unir([`«${d.nombre}»`, `valor ${d.valor}`]) }),
  admin_tipo_alarma_crear: (d) => ({ resumen: unir([`«${d.nombre}»`, `prioridad ${d.prioridad}`, `valor ${d.valor}`]) }),
  admin_parametro_editar: (d) => edicionNombrada(d, ZONA_O_SECCION),
  admin_asignaciones_editar: (d, ctx) => ({
    resumen: `Persona: ${ctx.usuarios?.get(Number(d.usuario_cod)) ?? d.usuario ?? "ya no existe"}`,
    cambios: [{ etiqueta: "Zonas y secciones", antes: lugares(ctx, d.antes), despues: lugares(ctx, d.despues) }],
  }),
  admin_perfil_rol: (d, ctx) => ({ resumen: `Perfil «${d.perfil}»`, cambios: [{ etiqueta: "Rol en Entrega de turnos", antes: rol(ctx, d.antes), despues: rol(ctx, d.despues) }] }),
  admin_rol_crear: (d, ctx) => ({ resumen: unir([`«${d.nombre}»`, d.copiar_de && `copiando los permisos de ${rol(ctx, d.copiar_de)}`, plural(d.permisos ?? 0, "permiso", "permisos")]) }),
  admin_rol_editar: (d) => edicionNombrada(d, [["nombre", "Nombre"], ["descripcion", "Descripción"]]),
  admin_rol_eliminar: nombrado,
  admin_permisos_rol: (d, ctx) => {
    if (d.restablecido) return { resumen: "Restableció los permisos de fábrica" };
    const nombres = (claves) => claves.map((k) => ctx.permisos?.get(k) ?? k).join(", ");
    return {
      cambios: Object.entries(d.cambios ?? {}).map(([id, c]) => ({
        etiqueta: rol(ctx, id),
        antes: c.quito?.length ? `Se le quitó: ${nombres(c.quito)}` : null,
        despues: c.dio?.length ? `Se le dio: ${nombres(c.dio)}` : null,
        permisos: true,
      })),
    };
  },
  admin_catalogo_importar: (d) => ({
    resumen: unir([
      d.empresa && `Empresa ${d.empresa}`,
      `${d.subestaciones_nuevas ?? 0} subestaciones nuevas y ${d.subestaciones_actualizadas ?? 0} actualizadas`,
      `${d.activos_nuevos ?? 0} activos nuevos`,
      d.zonas_nuevas && `${d.zonas_nuevas} zonas nuevas`,
      d.secciones_nuevas && `${d.secciones_nuevas} secciones nuevas`,
      d.avisos && plural(d.avisos, "aviso", "avisos"),
    ]),
  }),
  admin_catalogo_estado: (d) => ({ resumen: `«${d.nombre}»`, cambios: [{ etiqueta: "Estado", antes: activo(Number(d.estado) === 1 ? 0 : 1), despues: activo(d.estado) }] }),
};

/** { resumen: string | null, cambios: [{ etiqueta, antes, despues }] } de una fila de la auditoría. */
export const describirDetalle = (fila, ctx = {}) => {
  const d = fila.detalle;
  if (!d || typeof d !== "object" || !Object.hasOwn(DESCRIPCIONES, fila.accion)) return { resumen: null, cambios: [] };
  const { resumen = null, cambios = [] } = DESCRIPCIONES[fila.accion](d, ctx, fila);
  return { resumen, cambios };
};

/** Un cambio en una línea de texto (Excel). Los cambios de permisos ya vienen redactados en cada lado. */
export const lineaDeCambio = (c) =>
  c.permisos ? `${c.etiqueta}: ${[c.despues, c.antes].filter(Boolean).join("; ")}` : `${c.etiqueta}: ${c.antes ?? "(vacío)"} -> ${c.despues ?? "(vacío)"}`;

/**
 * A qué apunta la fila: la entrega o el registro. `ruta` (relativa al módulo) solo si todavía existe y la persona puede abrirlo
 * (ctx.abribles: Set de "modulo:id"; ctx.entregasAbribles: Set de ids). null si no apunta a ninguno.
 */
export const referencia = (fila, ctx = {}) => {
  if (fila.entrega_id != null) {
    const id = Number(fila.entrega_id);
    const numero = fila.entrega_numero ?? fila.detalle?.numero;
    return { texto: `Entrega N.º ${numero ?? id}`, ruta: ctx.entregasAbribles?.has(id) ? `entregas/${id}` : null };
  }
  if (fila.modulo && fila.registro_id != null) {
    const id = Number(fila.registro_id);
    return { texto: `${MODULOS[fila.modulo]?.singular ?? "Registro"} N.º ${id}`, ruta: ctx.abribles?.has(`${fila.modulo}:${id}`) ? `${fila.modulo}/${id}` : null };
  }
  return null;
};

/** La fila como la ve la pantalla y el Excel. ctx.ocultas (Set de "modulo:id"): tareas restringidas cuyo detalle la persona no puede ver. */
export const construirFila = (fila, ctx = {}) => ({
  id: Number(fila.id),
  fecha: fila.fecha,
  usuario: fila.usuario_cod == null ? null : { cod: Number(fila.usuario_cod), nombre: fila.usuario_nombre ?? fila.usuario ?? `Usuario ${fila.usuario_cod}` },
  rol: fila.rol_id == null ? null : (ctx.roles?.get(Number(fila.rol_id)) ?? `Rol ${fila.rol_id}`),
  accion: fila.accion,
  accion_nombre: etiquetaAccion(fila.accion),
  modulo_nombre: nombreModulo(fila),
  referencia: referencia(fila, ctx),
  ...(ctx.ocultas?.has(`${fila.modulo}:${Number(fila.registro_id)}`) ? { resumen: null, cambios: [] } : describirDetalle(fila, ctx)),
});
