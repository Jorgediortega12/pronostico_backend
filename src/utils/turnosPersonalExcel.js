// Lista de personal del Centro de Control (Excel) → personas para crear como usuarios de SphaerAI con rol en Entrega de turnos.
// Columnas esperadas (fila 1): Código SAP, CEDULA, Nombre Completo, Correo corporativo, ROL, EMPRESA.
// Puro (sin base de datos): el script scripts/entrega_turnos/cargar_afinia.mjs lo usa y crea los usuarios.
import { normalizar, valorDeCelda } from "./turnosCatalogoExcel.js";

const PARTICULAS = new Set(["de", "del", "la", "las", "los", "y", "da", "di", "san", "santa"]);
const esParticula = (t) => PARTICULAS.has(normalizar(t));

/**
 * «ADOLFO MARIO HENRIQUEZ BERDUGO» → { pnombre, snombre, papellido, sapellido }.
 * Cuatro palabras: dos nombres y dos apellidos. Tres: un nombre y dos apellidos. Con «de», «del»… la partícula se une a lo que sigue:
 *   «JOSE DE JESUS VARGAS URUETRA»       → nombres «JOSE» y «DE JESUS»
 *   «IVAN MAURICIO DEL TORO LLAMAS»      → apellidos «DEL TORO» y «LLAMAS»
 */
export const separarNombre = (completo) => {
  const t = String(completo ?? "").trim().split(/\s+/).filter(Boolean);
  const unir = (a) => a.join(" ");
  if (t.length === 0) return { pnombre: "", snombre: "", papellido: "", sapellido: "" };
  if (t.length === 1) return { pnombre: t[0], snombre: "", papellido: "", sapellido: "" };
  if (t.length === 2) return { pnombre: t[0], snombre: "", papellido: t[1], sapellido: "" };
  if (t.length === 3) return { pnombre: t[0], snombre: "", papellido: t[1], sapellido: t[2] };
  if (t.length === 4) return { pnombre: t[0], snombre: t[1], papellido: t[2], sapellido: t[3] };
  // Cinco o más palabras: una partícula en la segunda posición va con el segundo nombre; en la tercera, con el primer apellido.
  if (esParticula(t[1])) return { pnombre: t[0], snombre: unir(t.slice(1, 3)), papellido: t[3], sapellido: unir(t.slice(4)) };
  if (esParticula(t[2])) return { pnombre: t[0], snombre: t[1], papellido: unir(t.slice(2, 4)), sapellido: unir(t.slice(4)) };
  return { pnombre: t[0], snombre: t[1], papellido: t[2], sapellido: unir(t.slice(3)) };
};

/** Solo dígitos: la cédula es el usuario y la contraseña inicial. */
export const cedulaDe = (v) => valorDeCelda(v).replace(/\D/g, "");

/** @param {any[][]} filas filas de la hoja (la primera es el encabezado) → [{ sap, cedula, nombre, ...partes, email, cargo, empresa }] y avisos */
export const leerPersonal = (filas) => {
  const avisos = [];
  const posicion = filas.findIndex((f) => normalizar(valorDeCelda(f?.[1])) === "cedula");
  if (posicion < 0) return { personas: [], avisos: ["No se encontró la columna CEDULA en el archivo de personal."] };
  const cab = new Map(filas[posicion].map((c, i) => [normalizar(valorDeCelda(c)), i]));
  const col = (f, ...nombres) => valorDeCelda(f[nombres.map((n) => cab.get(n)).find((i) => i !== undefined)]);
  const personas = [];
  const vistas = new Set();
  for (const f of filas.slice(posicion + 1)) {
    if (!f || f.every((c) => valorDeCelda(c) === "")) continue;
    const cedula = cedulaDe(col(f, "cedula"));
    const nombre = col(f, "nombre completo").replace(/\s+/g, " ").trim();
    if (!cedula || !nombre) {
      avisos.push(`Fila sin cédula o sin nombre: se omitió (${nombre || cedula || "vacía"}).`);
      continue;
    }
    if (vistas.has(cedula)) {
      avisos.push(`La cédula ${cedula} está repetida: se usó la primera fila.`);
      continue;
    }
    vistas.add(cedula);
    personas.push({
      sap: col(f, "codigo sap") || null,
      cedula,
      nombre,
      ...separarNombre(nombre),
      email: col(f, "correo corporativo", "correo").toLowerCase() || null,
      cargo: col(f, "rol", "cargo").replace(/\s+/g, " ").trim(),
      empresa: col(f, "empresa").trim(),
    });
  }
  return { personas, avisos };
};

/** Nombre de rol a partir del cargo: «PROFESIONAL JR CENTRO DE CONTROL» → «Profesional JR centro de control» (siglas de 2 letras se conservan). */
export const nombreDeRolDeCargo = (cargo) => {
  const t = String(cargo ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (!t) return "";
  const palabras = t.split(" ").map((p) => (p === "jr" ? "JR" : p));
  palabras[0] = palabras[0].charAt(0).toUpperCase() + palabras[0].slice(1);
  return palabras.join(" ");
};
