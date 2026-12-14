// Historial de cambios de una tarea: convierte las filas de la auditoría en eventos legibles. Funciones puras (ver turnosHistorial.test.js).
// Los cambios de una edición se guardan como { columna: [antes, después] }; aquí se les pone el nombre que ve la persona.
import { ETIQUETA_PERMISO, PLANTILLAS, plantillaDe } from "./turnosAcceso.js";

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

/** Los permisos de alguien como los lee una persona: el nombre de la plantilla («Colaborador») o, si es una combinación propia, «A medida (…)». */
export const textoDePermisos = (permisos) => {
  const lista = permisos ?? [];
  const plantilla = plantillaDe(lista);
  return plantilla ? PLANTILLAS[plantilla].nombre : `A medida (${lista.map((p) => ETIQUETA_PERMISO[p] ?? p).join(", ")})`;
};

const mismosPermisos = (a, b) => {
  const x = new Set(a ?? []);
  const y = new Set(b ?? []);
  return x.size === y.size && [...x].every((p) => y.has(p));
};

/**
 * Qué cambió entre dos listas de permisos de una tarea (cada una [{ tipo, id, nombre, permisos }]): quién se agregó, a quién se le quitó el acceso
 * y a quién le cambiaron los permisos. Devuelve [{ clave, tipo, id, nombre, etiqueta, antes, despues, antesPermisos, despuesPermisos }]; antes/despues
 * son textos legibles («Sin acceso» cuando no había o ya no hay) y los arreglos de permisos son null en el lado que no existe.
 */
export const cambiosDePermisos = (antes = [], despues = []) => {
  const k = (c) => `${c.tipo}:${Number(c.id)}`;
  const previas = new Map((antes ?? []).map((c) => [k(c), c]));
  const nuevas = new Map((despues ?? []).map((c) => [k(c), c]));
  const etiqueta = (c) => `${c.nombre ?? "(ya no existe)"}${c.tipo === "equipo" ? " (equipo)" : ""}`;
  const salida = [];
  for (const [clave, c] of nuevas) {
    const previa = previas.get(clave);
    if (!previa) salida.push({ clave, tipo: c.tipo, id: Number(c.id), nombre: c.nombre, etiqueta: etiqueta(c), antes: "Sin acceso", despues: textoDePermisos(c.permisos), antesPermisos: null, despuesPermisos: c.permisos });
    else if (!mismosPermisos(previa.permisos, c.permisos)) {
      salida.push({ clave, tipo: c.tipo, id: Number(c.id), nombre: c.nombre, etiqueta: etiqueta(c), antes: textoDePermisos(previa.permisos), despues: textoDePermisos(c.permisos), antesPermisos: previa.permisos, despuesPermisos: c.permisos });
    }
  }
  for (const [clave, c] of previas) {
    if (!nuevas.has(clave)) salida.push({ clave, tipo: c.tipo, id: Number(c.id), nombre: c.nombre, etiqueta: etiqueta(c), antes: textoDePermisos(c.permisos), despues: "Sin acceso", antesPermisos: c.permisos, despuesPermisos: null });
  }
  return salida;
};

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
    const enLista = (tareas) => (tareas ?? []).some((t) => t.modulo === ctx.tarea?.modulo && Number(t.id) === Number(ctx.tarea?.id));
    const soloConstancia = !enLista(d.tareas) && enLista(d.constancias);
    const base = [destino ? `A ${destino}` : "A otra persona", d.turno ? `turno ${d.turno}` : null, d.numero ? `entrega N.° ${d.numero}` : null].filter(Boolean).join(", ");
    if (soloConstancia) {
      evento.etiqueta = "Quedó como constancia en la entrega del turno";
      evento.detalle = `${base}. La tarea ya estaba finalizada: se incluyó solo para dejar la trazabilidad, no cambió de responsable.`;
    } else {
      evento.detalle = `${base}.`;
    }
  } else if (fila.accion === "permisos") {
    const partes = [];
    if (d.restringida && d.restringida.antes !== d.restringida.despues) partes.push(d.restringida.despues ? "La dejó restringida" : "La dejó abierta a todos");
    evento.cambios = cambiosDePermisos(d.concesiones?.antes, d.concesiones?.despues).map((c) => ({ clave: c.clave, etiqueta: c.etiqueta, antes: c.antes, despues: c.despues }));
    evento.detalle = partes.join(". ") || (evento.cambios.length ? null : "Sin cambios de fondo.");
  } else if (d.estado_anterior !== undefined) {
    evento.detalle = null;
  }
  return evento;
};
