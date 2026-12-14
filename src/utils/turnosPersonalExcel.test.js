import test from "node:test";
import assert from "node:assert/strict";
import { cedulaDe, leerPersonal, nombreDeRolDeCargo, separarNombre } from "./turnosPersonalExcel.js";

test("separarNombre: cuatro palabras", () => {
  assert.deepEqual(separarNombre("ADOLFO MARIO HENRIQUEZ BERDUGO"), { pnombre: "ADOLFO", snombre: "MARIO", papellido: "HENRIQUEZ", sapellido: "BERDUGO" });
});
test("separarNombre: tres palabras y menos", () => {
  assert.deepEqual(separarNombre("ANA PEREZ GOMEZ"), { pnombre: "ANA", snombre: "", papellido: "PEREZ", sapellido: "GOMEZ" });
  assert.deepEqual(separarNombre("ANA PEREZ"), { pnombre: "ANA", snombre: "", papellido: "PEREZ", sapellido: "" });
  assert.equal(separarNombre("").pnombre, "");
});
test("separarNombre: partículas en nombres compuestos y en apellidos", () => {
  assert.deepEqual(separarNombre("JOSE DE JESUS VARGAS URUETRA"), { pnombre: "JOSE", snombre: "DE JESUS", papellido: "VARGAS", sapellido: "URUETRA" });
  assert.deepEqual(separarNombre("NORIS DEL CARMEN OSPINO NAVARRO"), { pnombre: "NORIS", snombre: "DEL CARMEN", papellido: "OSPINO", sapellido: "NAVARRO" });
  assert.deepEqual(separarNombre("IVAN MAURICIO DEL TORO LLAMAS"), { pnombre: "IVAN", snombre: "MAURICIO", papellido: "DEL TORO", sapellido: "LLAMAS" });
});
test("cedulaDe deja solo dígitos", () => {
  assert.equal(cedulaDe(72147239), "72147239");
  assert.equal(cedulaDe(" 1.129.514.530 "), "1129514530");
});
test("leerPersonal: columnas por nombre, correo con enlace, duplicados y filas vacías", () => {
  const filas = [
    ["Código SAP", "CEDULA", "Nombre Completo", "Correo corporativo", "ROL", "EMPRESA"],
    [1, 111, "ANA MARIA PEREZ GOMEZ", { text: "Ana.Perez@x.co", hyperlink: "mailto:a@x.co" }, "PROFESIONAL JR CENTRO DE CONTROL", "AFINIA"],
    [2, 111, "REPETIDA UNO DOS TRES", "r@x.co", "X", "AFINIA"],
    [3, "", "SIN CEDULA UNO DOS", "s@x.co", "X", "AFINIA"],
    [],
    [4, 222, "LUIS ROJAS", "l@x.co", "PROFESIONAL TURNO CENTRO DE CONTROL", "ATENEA - ENERGUA"],
  ];
  const { personas, avisos } = leerPersonal(filas);
  assert.equal(personas.length, 2);
  assert.equal(personas[0].email, "ana.perez@x.co");
  assert.equal(personas[0].cargo, "PROFESIONAL JR CENTRO DE CONTROL");
  assert.equal(personas[1].empresa, "ATENEA - ENERGUA");
  assert.equal(avisos.length, 2);
});
test("leerPersonal sin columna CEDULA", () => {
  assert.equal(leerPersonal([["a", "b"]]).personas.length, 0);
});
test("nombreDeRolDeCargo", () => {
  assert.equal(nombreDeRolDeCargo("PROFESIONAL JR CENTRO DE CONTROL"), "Profesional JR centro de control");
  assert.equal(nombreDeRolDeCargo("PROFESIONAL TURNO CENTRO DE CONTROL"), "Profesional turno centro de control");
});
