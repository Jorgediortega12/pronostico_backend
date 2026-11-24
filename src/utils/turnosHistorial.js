// Historial de cambios de una tarea: convierte las filas de la auditoría en eventos legibles. Funciones puras (ver turnosHistorial.test.js).
// Los cambios de una edición se guardan como { columna: [antes, después] }; aquí se les pone el nombre que ve la persona.

export const ETIQUETA_ACCION = Object.freeze({
  creacion: "Creó la tarea",
  edicion: "Editó la tarea",
  finalizacion: "Finalizó la tarea",
  anulacion: "Anuló la tarea",
  habilitacion: "Volvió a dejar la tarea pendiente",
  revision: "Marcó la tarea como revisada",
  transferencia: "Transfirió la tarea",
  permisos: "Cambió quién puede ver y operar la tarea",
});

/**
 * Acciones que cuentan como «modificar» la tarea (para «modificado por X hace N min»). Cambiar quién tiene acceso no modifica
 * la tarea: queda en el historial, pero no como «modificado por».
 */
export const ACCIONES_QUE_MODIFICAN = Object.freeze(["creacion", "edicion", "finalizacion", "anulacion", "habilitacion"]);

const COLUMNAS_INTERNAS = new Set(["revisado", "usuariorevisado_id"]);

const aTexto = (v) => (v === null || v === undefined || v === "" ? null : String(v));

/** El valor tal como lo lee una persona: una región por su nombre, una opción por su etiqueta. null = «vacío». */
export const valorLegible = (campo, valor, { catalogos = {} } = {}) => {
  const t = aTexto(valor);
  if (t === null) return null;
  if (campo?.tipo === "catalogo") return catalogos[campo.catalogo]?.get(Number(t)) ?? t;
  if (campo?.tipo === "seleccion") return (campo.opciones ?? []).find((o) => String(o.valor) === t)?.etiqueta ?? t;
  return t;
};

/** [{ clave, etiqueta, antes, despues }] de una edición. `m` es el módulo (con las opciones ya resueltas); ctx.catalogos: { clave: Map(id -> nombre) }. */
export const describirCambios = (m, cambios, ctx = {}) =>
  Object.entries(cambios ?? {})
    .filter(([clave, par]) => !COLUMNAS_INTERNAS.has(clave) && Array.isArray(par))
    .map(([clave, [antes, despues]]) => {
      if (clave === "informediario") {
        const si = (v) => (String(v) === "1" ? "Sí" : "No");
        return { clave, etiqueta: "Incluida en el informe diario", antes: si(antes), despues: si(despues) };
      }
      const campo = m?.campos?.find((c) => c.clave === clave);
      return { clave, etiqueta: campo?.etiqueta ?? clave, antes: valorLegible(campo, antes, ctx), despues: valorLegible(campo, despues, ctx) };
    });

const lista = (concesiones) => (concesiones ?? []).map((c) => `${c.nombre} (${(c.permisos ?? []).join(", ")})`);

/**
 * Un evento del historial. fila: fila de la auditoría con el nombre de quien actuó (usuario_nombre).
 * ctx: { usuarios: Map(cod -> nombre), catalogos }.
 */
export const construirEvento = (fila, m, ctx = {}) => {
  const d = fila.detalle ?? {};
  const evento = {
    id: Number(fila.id),
    fecha: fila.fecha,
    accion: fila.accion,
    etiqueta: ETIQUETA_ACCION[fila.accion] ?? fila.accion,
    usuario: fila.usuario_cod == null ? null : { cod: Number(fila.usuario_cod), nombre: fila.usuario_nombre ?? `Usuario ${fila.usuario_cod}`, rol_id: fila.rol_id ?? null },
    cambios: [],
    detalle: null,
  };

  if (fila.accion === "edicion") {
    evento.cambios = describirCambios(m, d.cambios, ctx);
    if (evento.cambios.length === 0) evento.detalle = "Guardó sin cambiar ningún dato.";
  } else if (fila.accion === "creacion") {
    evento.detalle = d.turno ? `En el turno ${d.turno}.` : null;
  } else if (fila.accion === "finalizacion") {
    evento.detalle = [d.turno ? `En el turno ${d.turno}` : null, d.fecha_fin ? `fecha final ${d.fecha_fin}` : null].filter(Boolean).join(", ") || null;
  } else if (fila.accion === "transferencia") {
    const destino = ctx.usuarios?.get(Number(d.destinatario));
    evento.detalle = [destino ? `A ${destino}` : "A otra persona", d.turno ? `turno ${d.turno}` : null, d.numero ? `entrega N.° ${d.numero}` : null].filter(Boolean).join(", ") + ".";
  } else if (fila.accion === "permisos") {
    const partes = [];
    if (d.restringida && d.restringida.antes !== d.restringida.despues) partes.push(d.restringida.despues ? "La dejó restringida" : "La dejó abierta a todos");
    const antes = lista(d.concesiones?.antes);
    const despues = lista(d.concesiones?.despues);
    if (JSON.stringify(antes) !== JSON.stringify(despues)) partes.push(despues.length ? `Con permiso: ${despues.join("; ")}` : "Sin permisos dados");
    evento.detalle = partes.join(". ") || "Sin cambios de fondo.";
  } else if (d.estado_anterior !== undefined) {
    evento.detalle = null;
  }
  return evento;
};
