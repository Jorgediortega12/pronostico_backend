// Reglas puras del diligenciamiento rápido (reutilizar un registro y plantillas), sin base de datos (ver turnosPlantillas.test.js).
//
// Lo que se puede copiar de un registro a otro son los campos del módulo que describen la tarea. No se copian las fechas ni nada del ciclo de vida
// (estado, responsable, permisos, informe diario): esas columnas ni siquiera están entre los campos que se leen aquí.
import { validarCampos } from "./turnosRegistros.js";

export const NOMBRE_MAX = 80;

export const camposCopiables = (modulo) => modulo.campos.filter((c) => !c.soloFinalizar && c.tipo !== "fechahora");

const vacio = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
// Campos cuyas opciones pueden dejar de existir (las administra la empresa): se dejan vacíos y se avisa.
const DE_LISTA = new Set(["catalogo", "seleccion"]);

/**
 * Deja de `datos` solo lo copiable y válido según la definición (con las opciones ya resueltas, ver conOpciones).
 * catalogos: { nombre: [{ id }] } con lo que hoy existe en cada catálogo.
 * Devuelve { valores, avisos, errores }:
 *   valores  { campo: valor } listo para el formulario; los campos desconocidos, vacíos o no válidos no aparecen.
 *   avisos   opciones de una lista que ya no existen (se dejan vacías).
 *   errores  { campo: mensaje } de lo mal escrito (número, longitud), para rechazar al guardar.
 */
export const limpiarValores = (modulo, datos, catalogos = {}) => {
  const origen = datos && typeof datos === "object" && !Array.isArray(datos) ? datos : {};
  const valores = {};
  const errores = {};
  const avisos = [];
  for (const c of camposCopiables(modulo)) {
    const crudo = Object.hasOwn(origen, c.clave) ? origen[c.clave] : undefined;
    if (vacio(crudo)) continue;
    // Una selección dependiente se valida contra el valor ya limpio del campo del que depende (que va antes en la definición).
    const r = validarCampos({ campos: [c] }, { ...valores, [c.clave]: crudo }, "crear");
    const enCatalogo = c.tipo !== "catalogo" || (catalogos[c.catalogo] ?? []).some((o) => Number(o.id) === r.valores[c.clave]);
    if (!r.errores[c.clave] && enCatalogo) valores[c.clave] = r.valores[c.clave];
    else if (DE_LISTA.has(c.tipo)) avisos.push(`${c.etiqueta}: el valor guardado ya no está disponible y quedó vacío.`);
    else errores[c.clave] = r.errores[c.clave];
  }
  return { valores, avisos, errores };
};

/** { nombre } sin espacios sobrantes, o { error }. */
export const validarNombrePlantilla = (nombre) => {
  const limpio = typeof nombre === "string" ? nombre.trim().replace(/\s+/g, " ") : "";
  if (!limpio) return { error: "Escribe un nombre para la plantilla." };
  if (limpio.length > NOMBRE_MAX) return { error: `El nombre admite máximo ${NOMBRE_MAX} caracteres.` };
  return { nombre: limpio };
};

/** La ven su dueño y, si es visible para todos, cualquiera que pueda crear registros en el módulo. */
export const puedeVerPlantilla = (fila, usuarioCod) => fila.compartida === true || Number(fila.usuario_cod) === Number(usuarioCod);

/** La modifican (renombrar, actualizar, eliminar) solo su dueño y el Responsable COR (rol 1). */
export const puedeModificarPlantilla = (fila, usuario) => Number(fila.usuario_cod) === Number(usuario.usuario_cod) || Number(usuario.rol_id) === 1;
