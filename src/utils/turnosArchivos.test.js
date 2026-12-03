import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { RAIZ, claveEmpresa, rutaInforme, resolverSeguro, guardarArchivo, leerArchivo } from "./turnosArchivos.js";
import fs from "node:fs/promises";

test("la carpeta de la empresa sale de su base de datos, sin caracteres de ruta", () => {
  assert.equal(claveEmpresa({ basededatos: "Jano" }), "Jano");
  assert.equal(claveEmpresa({ basededatos: "../../etc/passwd" }), "______etc_passwd");
  assert.equal(claveEmpresa({}), "default");
  assert.equal(claveEmpresa(null), "default");
});

test("el informe se nombra y ubica por empresa, persona, año y mes", () => {
  const r = rutaInforme({ session: { basededatos: "Jano" }, usuarioCod: "92", fechaLocal: "2026-11-20T15:30:00" });
  assert.equal(r.nombre, "InformeDiario_20_11_2026_1530.xlsx");
  assert.equal(r.relativa, "Jano/informes/92/2026/11/InformeDiario_20_11_2026_1530.xlsx");
  assert.throws(() => rutaInforme({ session: {}, usuarioCod: 1, fechaLocal: "ayer" }), /Fecha no válida/);
});

test("nunca se sale de la carpeta de archivos", () => {
  assert.equal(resolverSeguro("Jano/informes/1/a.xlsx"), path.join(RAIZ, "Jano", "informes", "1", "a.xlsx"));
  for (const x of ["../x", "Jano/../../x", "/etc/passwd", "..\\x", "", null, undefined]) assert.throws(() => resolverSeguro(x), /no permitida/, String(x));
});

test("guardar y leer un archivo; lo que no existe o está fuera da null", async () => {
  const rel = `prueba_unitaria/${Date.now()}/a.bin`;
  await guardarArchivo(rel, Buffer.from("hola"));
  assert.equal((await leerArchivo(rel)).toString(), "hola");
  assert.equal(await leerArchivo("prueba_unitaria/no_existe.bin"), null);
  assert.equal(await leerArchivo("../fuera.bin"), null);
  assert.equal(await leerArchivo(null), null);
  await fs.rm(path.join(RAIZ, "prueba_unitaria"), { recursive: true, force: true });
});
