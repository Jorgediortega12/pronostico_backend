// Reglas puras de los registros de Entrega de turnos (sin base de datos): validación de campos según la definición del módulo,
// regla del informe diario, fecha local de Colombia y visibilidad por zona. Se prueban en turnosRegistros.test.js.
import { tienePermiso } from "./turnosPermisos.js";

const FECHA_HORA = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Fecha/hora de Colombia (UTC-5 todo el año) como texto local "YYYY-MM-DDTHH:mm:ss", sin zona: así se guardan las fechas de operación. */
export const fechaLocalColombia = (ahora = new Date()) => new Date(ahora.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 19);

const dos = (n) => String(n).padStart(2, "0");

/** "2026-11-19 15:30" o "2026-11-19T15:30:05" -> "2026-11-19T15:30:05" (segundos 00 si faltan), o null si no es una fecha real. */
const fechaValida = (texto) => {
  const m = FECHA_HORA.exec(texto);
  if (!m) return null;
  const a = Number(m[1]), mes = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]);
  const s = m[6] === undefined ? 0 : Number(m[6]);
  const f = new Date(Date.UTC(a, mes - 1, d, h, mi, s));
  const real = f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d && f.getUTCHours() === h && f.getUTCMinutes() === mi && f.getUTCSeconds() === s;
  return real ? `${String(a).padStart(4, "0")}-${dos(mes)}-${dos(d)}T${dos(h)}:${dos(mi)}:${dos(s)}` : null;
};

const vacio = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/**
 * Valida y normaliza los campos de un módulo.
 *   modo "crear"/"editar": campos normales. Los marcados soloFinalizar se ignoran.
 *   modo "finalizar": solo los marcados soloFinalizar (obligatorios).
 * Devuelve { valores, errores }: valores listo para guardar (solo claves de la definición), errores { campo: mensaje }.
 * El formulario envía todos los campos al crear y al editar, igual que en el original.
 */
export const validarCampos = (modulo, datos, modo = "crear") => {
  const valores = {};
  const errores = {};
  const origen = datos ?? {};

  for (const c of modulo.campos) {
    if (modo === "finalizar" ? !c.soloFinalizar : c.soloFinalizar) continue;
    const crudo = origen[c.clave];
    const obligatorio = modo === "finalizar" ? true : !!c.requerido;

    if (vacio(crudo)) {
      if (obligatorio) errores[c.clave] = `${c.etiqueta} es obligatorio.`;
      else valores[c.clave] = null;
      continue;
    }

    switch (c.tipo) {
      case "entero": {
        const n = Number(crudo);
        if (!Number.isInteger(n) || n < 0 || n > 2147483647) errores[c.clave] = `${c.etiqueta} debe ser un número entero.`;
        else valores[c.clave] = n;
        break;
      }
      case "numero": {
        const n = Number(String(crudo).replace(",", "."));
        if (!Number.isFinite(n)) errores[c.clave] = `${c.etiqueta} debe ser un número.`;
        else valores[c.clave] = n;
        break;
      }
      case "texto":
      case "textoLargo": {
        const t = String(crudo).trim();
        if (c.max && t.length > c.max) errores[c.clave] = `${c.etiqueta} admite máximo ${c.max} caracteres.`;
        else valores[c.clave] = t;
        break;
      }
      case "fechahora": {
        const f = typeof crudo === "string" ? fechaValida(crudo.trim()) : null;
        if (!f) errores[c.clave] = `${c.etiqueta} no es una fecha y hora válida.`;
        else valores[c.clave] = f;
        break;
      }
      case "catalogo": {
        const n = Number(crudo);
        if (!Number.isInteger(n) || n <= 0) errores[c.clave] = `${c.etiqueta} no es válido.`;
        else valores[c.clave] = n;
        break;
      }
      case "seleccion": {
        // Una selección dependiente (p. ej. tipo de alarma según la prioridad) solo admite las opciones del valor elegido arriba.
        const lista = c.dependeDe ? c.opcionesPorValor?.[String(origen[c.dependeDe] ?? "")] ?? [] : c.opciones ?? [];
        const permitidas = lista.map((o) => String(o.valor));
        if (!permitidas.includes(String(crudo))) errores[c.clave] = `${c.etiqueta} no es una opción válida.`;
        else valores[c.clave] = String(crudo);
        break;
      }
      default:
        errores[c.clave] = `${c.etiqueta}: tipo de campo no soportado.`;
    }
  }
  return { valores, errores };
};

/** La fecha final no puede ser anterior a la inicial (cuando el módulo tiene ambas). */
export const validarRangoFechas = (modulo, inicio, fin) => {
  if (!modulo.fechaInicio || !modulo.fechaFin || !inicio || !fin) return null;
  return fin < inicio ? `${etiquetaDe(modulo, modulo.fechaFin)} no puede ser anterior a ${etiquetaDe(modulo, modulo.fechaInicio).toLowerCase()}.` : null;
};

const etiquetaDe = (modulo, clave) => modulo.campos.find((c) => c.clave === clave)?.etiqueta ?? clave;

/** Mensaje corto con los errores de validación, para mostrar tal cual. */
export const resumenErrores = (errores) => Object.values(errores).join(" ");

/**
 * Informe diario: solo los roles 1 y 2 deciden si un registro va al informe (como en el original); para los demás siempre va marcado.
 * Si quien puede decidir no indica nada, queda marcado.
 */
export const valorInformeDiario = (permisosORol, pedido) => {
  // Los permisos del rol (Set, ya con los ajustes de Configuración) o, para quien solo conoce el rol, los de fábrica.
  const decide = permisosORol instanceof Set ? permisosORol.has("informe.generar") : tienePermiso(permisosORol, "informe.generar");
  if (!decide) return 1;
  if (pedido === undefined || pedido === null || pedido === "") return 1;
  return pedido === true || pedido === 1 || pedido === "1" || pedido === "on" || pedido === "true" ? 1 : 0;
};

/** Un registro sin zona (null = «sin asignar») lo ve cualquiera; con zona, solo quien tiene esa zona en su alcance. */
export const puedeVerRegistro = (alcance, zonaIdRegistro) =>
  zonaIdRegistro === null || zonaIdRegistro === undefined || alcance.zonas.some((z) => z.id === Number(zonaIdRegistro));
