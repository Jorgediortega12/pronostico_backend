// Ver varias zonas y secciones a la vez: lectura de «areas=2:3,2:4» en la consulta y la condición de zona que se arma con ellas.
// Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_AREAS, leerAreasConsulta } from "./turnosAreas.js";
import { condicionZona } from "../querys/turnos.registros.query.js";

const nuevo = () => {
  const params = [];
  const p = (v) => {
    params.push(v);
    return "$" + params.length;
  };
  return { params, p };
};

test("leerAreasConsulta: «zona:sección» separadas por coma, sin repetidos; sin áreas = null", () => {
  assert.equal(leerAreasConsulta(undefined), null);
  assert.equal(leerAreasConsulta(""), null);
  assert.deepEqual(leerAreasConsulta("2:3,2:4"), [{ zonaId: 2, seccionId: 3 }, { zonaId: 2, seccionId: 4 }]);
  assert.deepEqual(leerAreasConsulta("2:3, 2:3 ,5"), [{ zonaId: 2, seccionId: 3 }, { zonaId: 5, seccionId: null }], "sin repetidos; una zona sola es toda la zona");
  assert.deepEqual(leerAreasConsulta("2:0"), [{ zonaId: 2, seccionId: null }]);
  assert.deepEqual(leerAreasConsulta("0:0"), [{ zonaId: null, seccionId: null }], "0 es «sin asignar»");
  assert.deepEqual(leerAreasConsulta(["2:3", "2:4"]), [{ zonaId: 2, seccionId: 3 }, { zonaId: 2, seccionId: 4 }]);
});

test("leerAreasConsulta rechaza lo que no es válido y lo que pasa del máximo", () => {
  assert.match(leerAreasConsulta("a:b").error, /no son válidas/);
  assert.match(leerAreasConsulta("2:3;4").error, /no son válidas/);
  assert.match(leerAreasConsulta("2:-1").error, /no son válidas/);
  assert.match(leerAreasConsulta(Array.from({ length: MAX_AREAS + 1 }, (_, i) => `${i + 1}:1`).join(",")).error, /hasta/);
});

test("condicionZona: una zona como siempre, y varias áreas se suman (más lo que no tiene zona)", () => {
  assert.equal(condicionZona(2, nuevo().p), "(r.zona_id = $1 OR r.zona_id IS NULL)");
  assert.equal(condicionZona(null, nuevo().p), "r.zona_id IS NULL");
  const c = nuevo();
  assert.equal(
    condicionZona([{ zonaId: 2, seccionId: 3 }, { zonaId: 2, seccionId: 4 }], c.p),
    "((r.zona_id = $1 AND (r.seccion_id = $2 OR r.seccion_id IS NULL)) OR (r.zona_id = $3 AND (r.seccion_id = $4 OR r.seccion_id IS NULL)) OR r.zona_id IS NULL)",
  );
  assert.deepEqual(c.params, [2, 3, 2, 4]);
  assert.equal(condicionZona([{ zonaId: 5, seccionId: null }], nuevo().p), "(r.zona_id = $1 OR r.zona_id IS NULL)", "una zona completa, sin filtrar por sección");
  assert.equal(condicionZona([{ zonaId: null, seccionId: null }], nuevo().p), "r.zona_id IS NULL");
});
