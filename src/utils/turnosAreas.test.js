// Áreas de trabajo del turno (zona + sección): lectura de lo que manda la pantalla, sin repetidos. Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_AREAS, normalizarAreas } from "./turnosAreas.js";
import { permisosPorDefecto } from "./turnosPermisos.js";

test("la forma de antes (una zona y una sección) sigue funcionando", () => {
  assert.deepEqual(normalizarAreas({ zona_id: 2, seccion_id: 3, turno_id: 1 }), [{ zona_id: 2, seccion_id: 3 }]);
  assert.deepEqual(normalizarAreas({ zona_id: "2", seccion_id: "3" }), [{ zona_id: 2, seccion_id: 3 }]);
});

test("0, vacío o null es «sin asignar» (null), y siempre hay al menos un área", () => {
  assert.deepEqual(normalizarAreas({ zona_id: 0, seccion_id: "" }), [{ zona_id: null, seccion_id: null }]);
  assert.deepEqual(normalizarAreas({}), [{ zona_id: null, seccion_id: null }]);
  assert.deepEqual(normalizarAreas(undefined), [{ zona_id: null, seccion_id: null }]);
  assert.deepEqual(normalizarAreas({ areas: [] }), [{ zona_id: null, seccion_id: null }], "una lista vacía cuenta como no haber elegido: queda sin asignar");
});

test("varias áreas conservan el orden elegido y quitan las repetidas", () => {
  const r = normalizarAreas({ areas: [{ zona_id: 2, seccion_id: 3 }, { zona_id: 2, seccion_id: 4 }, { zona_id: "2", seccion_id: "3" }, { zona_id: 5, seccion_id: null }] });
  assert.deepEqual(r, [{ zona_id: 2, seccion_id: 3 }, { zona_id: 2, seccion_id: 4 }, { zona_id: 5, seccion_id: null }]);
});

test("si llegan áreas, se ignoran zona_id y seccion_id sueltos", () => {
  assert.deepEqual(normalizarAreas({ zona_id: 9, seccion_id: 9, areas: [{ zona_id: 2, seccion_id: 3 }] }), [{ zona_id: 2, seccion_id: 3 }]);
});

test("el máximo es un número razonable", () => {
  assert.ok(MAX_AREAS >= 5 && MAX_AREAS <= 100);
});

test("de fábrica solo el Responsable COR y el Jefe de turno trabajan en varias zonas; los operadores no", () => {
  assert.ok(permisosPorDefecto(1).has("turno.varias_zonas"));
  assert.ok(permisosPorDefecto(2).has("turno.varias_zonas"));
  assert.ok(!permisosPorDefecto(3).has("turno.varias_zonas"));
  assert.ok(!permisosPorDefecto(4).has("turno.varias_zonas"));
});
