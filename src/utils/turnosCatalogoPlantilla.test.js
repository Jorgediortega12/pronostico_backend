import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { EMPRESA_EJEMPLO, construirPlantilla } from "./turnosCatalogoPlantilla.js";
import { analizarCatalogo, hojasDeLibro } from "./turnosCatalogoExcel.js";

const leer = async () => {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await construirPlantilla());
  return libro;
};

test("la plantilla trae las hojas que lee la importación, con una fila de ejemplo en cada una", async () => {
  const libro = await leer();
  assert.deepEqual(libro.worksheets.map((w) => w.name), ["Léeme", "Subestaciones", "Circuitos y Líneas", "Transformadores"]);
  const hojas = hojasDeLibro(libro);
  for (const k of ["subestaciones", "circuitos", "transformadores"]) assert.ok(hojas[k].length >= 2, `${k} tiene encabezado y ejemplo`);
});

test("la fila de ejemplo se entiende al importar con su empresa (zona, sección, subestación, circuito, línea y transformador)", async () => {
  const r = analizarCatalogo(hojasDeLibro(await leer()), { empresa: EMPRESA_EJEMPLO });
  assert.deepEqual(r.zonas, [{ nombre: "Bolivar" }]);
  assert.deepEqual(r.secciones, [{ nombre: "Bolivar Norte", zona: "Bolivar" }]);
  assert.equal(r.subestaciones.length, 1);
  assert.deepEqual(r.activos.map((a) => a.tipo).sort(), ["circuito", "linea", "transformador"]);
  assert.equal(r.activos.find((a) => a.tipo === "circuito").tension_kv, 13.8);
  assert.deepEqual(r.avisos, []);
});

test("sin tocarla, la plantilla no importa nada para una empresa real", async () => {
  const r = analizarCatalogo(hojasDeLibro(await leer()), { empresa: "AFINIA" });
  assert.equal(r.subestaciones.length, 0);
  assert.equal(r.activos.length, 0);
});
