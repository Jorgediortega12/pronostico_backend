import test from "node:test";
import assert from "node:assert/strict";
import { analizarCatalogo, filasDeHoja, normalizar, tituloDe, valorDeCelda } from "./turnosCatalogoExcel.js";

const CAB_SE = ["Empresa", "Código SE", "Subestación", "Departamento", "Municipio", "Fuente ubicación", "Zona", "Sector eléctrico"];
const CAB_CI = ["Empresa", "Sector eléctrico", "Zona", "Departamento", "Municipio", "x", "y", "Código SE", "Subestación", "Tipo", "Circuito / Línea", "Código", "IUL", "Tensión\n(kV)"];
const CAB_TR = ["Empresa", "Sector eléctrico", "Departamento", "Municipio", "Subestación", "Transformador / devanado", "Código"];

const hojas = () => ({
  subestaciones: [["TÍTULO"], ["nota"], CAB_SE,
    ["AFINIA", "20016689", "BAYUNCA", "BOLÍVAR", "CARTAGENA", "", "BOLIVAR", "BOLIVAR NORTE"],
    ["AFINIA", "", "ARGOS", "BOLÍVAR", "CARTAGENA", "", "", "BOLIVAR NORTE"], // zona vacía: sale de las demás filas del sector
    ["AFINIA", "2", "MONTERÍA", "CÓRDOBA", "MONTERÍA", "", "OCCIDENTE", "CÓRDOBA NORTE"],
    ["AFINIA", "3", "HUÉRFANA", "", "", "", "", "SIN SECTOR"],
    ["ATENEA", "9", "OTRA", "CESAR", "VALLEDUPAR", "", "NORTE", "CESAR"]],
  circuitos: [["TÍTULO"], CAB_CI,
    ["AFINIA", "BOLIVAR NORTE", "BOLIVAR", "", "", "", "", "20016689", "BAYUNCA", "Circuito 13.8 kV", "BAYUNCA 1", "10668901", "0058", 13.8],
    ["AFINIA", "BOLIVAR NORTE", "BOLIVAR", "", "", "", "", "20016689", "BAYUNCA", "Línea 34.5 kV", "PARQUE SOLAR BAYUNCA I", "96911383", "", 34.5],
    ["AFINIA", "BOLIVAR NORTE", "BOLIVAR", "", "", "", "", "20016689", "BAYUNCA", "Línea STR", "SIN SUBESTACION", "", "", ""],
    ["AFINIA", "X", "Y", "", "", "", "", "0", "NO EXISTE", "Circuito 13.8 kV", "FANTASMA 1", "", "", 13.8],
    ["ATENEA", "CESAR", "NORTE", "", "", "", "", "9", "OTRA", "Circuito 13.8 kV", "OTRA 1", "", "", 13.8]],
  transformadores: [["T"], CAB_TR,
    ["AFINIA", "BOLIVAR NORTE", "", "", "ARGOS", "ARGOS T1 50MVA 110/34.5 kV", "T-ARG-01"],
    ["AFINIA", "BOLIVAR NORTE", "", "", "ARGOS", "ARGOS T1 50MVA 110/34.5 kV", "T-ARG-01"]],
});

test("normalizar y título", () => {
  assert.equal(normalizar("  CÓRDOBA   Norte "), "cordoba norte");
  assert.equal(tituloDe("BOLIVAR NORTE"), "Bolivar Norte");
  assert.equal(tituloDe("CÓRDOBA SUR"), "Córdoba Sur");
});

test("valorDeCelda entiende fórmulas, enlaces y texto con formato", () => {
  assert.equal(valorDeCelda({ formula: "A1", result: 7 }), "7");
  assert.equal(valorDeCelda({ text: "a@b.co", hyperlink: "mailto:a@b.co" }), "a@b.co");
  assert.equal(valorDeCelda({ richText: [{ text: "a" }, { text: "b" }] }), "ab");
  assert.equal(valorDeCelda(null), "");
});

test("filasDeHoja salta el título y devuelve las columnas por nombre", () => {
  const f = filasDeHoja(hojas().subestaciones);
  assert.equal(f.length, 5);
  assert.equal(f[0].subestacion, "BAYUNCA");
  assert.equal(f[0]["sector electrico"], "BOLIVAR NORTE");
});

test("analiza solo la empresa pedida, con zonas, secciones, subestaciones y activos", () => {
  const r = analizarCatalogo(hojas(), { empresa: "afinia" });
  assert.deepEqual(r.zonas.map((z) => z.nombre).sort(), ["Bolivar", "Occidente"]);
  assert.deepEqual(r.secciones.map((s) => `${s.zona}/${s.nombre}`).sort(), ["Bolivar/Bolivar Norte", "Occidente/Córdoba Norte"]);
  assert.deepEqual(r.subestaciones.map((s) => s.nombre), ["BAYUNCA", "ARGOS", "MONTERÍA", "HUÉRFANA"]);
  assert.equal(r.subestaciones.find((s) => s.nombre === "ARGOS").seccion.zona, "Bolivar"); // zona deducida del sector
  assert.equal(r.subestaciones.find((s) => s.nombre === "HUÉRFANA").seccion, null);
  assert.equal(r.subestaciones.find((s) => s.nombre === "BAYUNCA").codigo, "20016689");
});

test("circuitos, líneas y transformadores; sin duplicar devanados ni activos de subestaciones desconocidas", () => {
  const r = analizarCatalogo(hojas(), { empresa: "AFINIA" });
  const tipos = r.activos.map((a) => `${a.subestacion}:${a.tipo}:${a.nombre}`);
  assert.ok(tipos.includes("BAYUNCA:circuito:BAYUNCA 1"));
  assert.ok(tipos.includes("BAYUNCA:linea:PARQUE SOLAR BAYUNCA I"));
  assert.equal(tipos.filter((t) => t.includes("ARGOS T1")).length, 1);
  assert.ok(!tipos.some((t) => t.includes("FANTASMA") || t.includes("OTRA 1")));
  assert.equal(r.activos.find((a) => a.nombre === "BAYUNCA 1").tension_kv, 13.8);
  assert.ok(r.avisos.some((a) => a.includes("FANTASMA") && a.includes("NO EXISTE")));
  assert.ok(r.avisos.some((a) => a.includes("HUÉRFANA")));
});

test("sin empresa carga todas", () => {
  assert.equal(analizarCatalogo(hojas()).subestaciones.length, 5);
});

test("una hoja sin encabezado «Empresa» da vacío", () => {
  assert.deepEqual(analizarCatalogo({ subestaciones: [["a"], ["b"]], circuitos: [] }, { empresa: "AFINIA" }).subestaciones, []);
});
