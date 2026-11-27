import test from "node:test";
import assert from "node:assert/strict";
import { esDuenio, esSubordinado, normalizarPermisos, permisosEfectivos, plantillaDe, puedeCompartir, puedeTransferirAjena, PERMISOS_TAREA, PLANTILLAS } from "./turnosAcceso.js";

const tarea = { usuariocrear_id: "10", usuariorecibetur_id: null };
const TODOS = [...PERMISOS_TAREA];

test("normalizarPermisos: valida, quita repetidos, ordena y siempre incluye ver", () => {
  assert.deepEqual(normalizarPermisos(["finalizar", "editar", "editar"]).permisos, ["ver", "editar", "finalizar"]);
  assert.deepEqual(normalizarPermisos(["ver"]).permisos, ["ver"]);
  assert.match(normalizarPermisos([]).error, /al menos un permiso/);
  assert.match(normalizarPermisos(undefined).error, /al menos un permiso/);
  assert.match(normalizarPermisos(["editar", "borrar"]).error, /no existe/);
});

test("plantillaDe reconoce las plantillas y devuelve null para combinaciones a medida", () => {
  for (const [clave, p] of Object.entries(PLANTILLAS)) assert.equal(plantillaDe(p.permisos), clave);
  assert.equal(plantillaDe(["ver", "editar"]), null);
  assert.equal(plantillaDe(["historial", "ver"]), "solo_lectura");
});

test("esDuenio: quien la creó o quien la tiene a cargo", () => {
  assert.equal(esDuenio(tarea, 10), true);
  assert.equal(esDuenio(tarea, 11), false);
  assert.equal(esDuenio({ ...tarea, usuariorecibetur_id: 11 }, 11), true);
  assert.equal(esDuenio({ usuariocrear_id: null, usuariorecibetur_id: null }, 11), false);
});

test("tarea abierta: todos ven, editan, finalizan y ven el historial; transferir y compartir no vienen de aquí", () => {
  const e = permisosEfectivos({ rolId: 3, usuarioCod: 99, fila: tarea, restringida: false });
  assert.deepEqual([...e].sort(), ["editar", "finalizar", "historial", "ver"]);
});

test("tarea restringida: sin permiso no se ve nada", () => {
  const e = permisosEfectivos({ rolId: 3, usuarioCod: 99, fila: tarea, restringida: true, concedidos: [] });
  assert.equal(e.size, 0);
});

test("tarea restringida: los permisos concedidos (persona + equipos) se suman e incluyen ver", () => {
  const e = permisosEfectivos({ rolId: 3, usuarioCod: 99, fila: tarea, restringida: true, concedidos: [["ver", "historial"], ["editar"]] });
  assert.deepEqual([...e].sort(), ["editar", "historial", "ver"]);
  const solo = permisosEfectivos({ rolId: 4, usuarioCod: 99, fila: tarea, restringida: true, concedidos: [["finalizar"]] });
  assert.ok(solo.has("ver") && solo.has("finalizar") && !solo.has("editar"));
});

test("rol 1, quien creó la tarea y quien la tiene a cargo siempre pueden todo", () => {
  assert.deepEqual([...permisosEfectivos({ rolId: 1, usuarioCod: 99, fila: tarea, restringida: true })], TODOS);
  assert.deepEqual([...permisosEfectivos({ rolId: 3, usuarioCod: 10, fila: tarea, restringida: true })], TODOS);
  assert.deepEqual([...permisosEfectivos({ rolId: 3, usuarioCod: 55, fila: { ...tarea, usuariorecibetur_id: 55 }, restringida: true })], TODOS);
});

test("puedeCompartir: rol 1; el jefe (rol 2) dueño de la tarea; o quien recibió «delegar»", () => {
  assert.equal(puedeCompartir({ rolId: 1, usuarioCod: 99, fila: tarea }), true);
  assert.equal(puedeCompartir({ rolId: 2, usuarioCod: 10, fila: tarea }), true);
  assert.equal(puedeCompartir({ rolId: 2, usuarioCod: 99, fila: tarea }), false, "un jefe ajeno a la tarea no la comparte");
  assert.equal(puedeCompartir({ rolId: 3, usuarioCod: 10, fila: tarea }), false, "un operador, aunque la haya creado, no comparte");
  assert.equal(puedeCompartir({ rolId: 3, usuarioCod: 99, fila: tarea, concedidos: [["ver", "delegar"]] }), true);
});

test("puedeTransferirAjena: solo en tareas restringidas, para rol 1 o con permiso «transferir»", () => {
  assert.equal(puedeTransferirAjena({ rolId: 3, restringida: false, concedidos: [["transferir"]] }), false);
  assert.equal(puedeTransferirAjena({ rolId: 3, restringida: true, concedidos: [["ver", "editar"]] }), false);
  assert.equal(puedeTransferirAjena({ rolId: 3, restringida: true, concedidos: [["transferir"]] }), true);
  assert.equal(puedeTransferirAjena({ rolId: 1, restringida: true }), true);
  assert.equal(puedeTransferirAjena({ rolId: 1, restringida: false }), false);
});

test("esSubordinado: rol 1 elige a cualquiera; el jefe y quien recibió «delegar» solo a operadores", () => {
  assert.equal(esSubordinado(1, 1), true);
  assert.equal(esSubordinado(2, 3), true);
  assert.equal(esSubordinado(2, 4), true);
  assert.equal(esSubordinado(2, 2), false);
  assert.equal(esSubordinado(2, 1), false);
  assert.equal(esSubordinado(3, 4), true);
  assert.equal(esSubordinado(3, 2), false);
  assert.equal(esSubordinado(4, 1), false);
});

test("plantilla Co-responsable: trabaja la tarea y puede sumar a su equipo (delegar), pero no la transfiere", () => {
  assert.deepEqual([...PLANTILLAS.coresponsable.permisos], ["ver", "editar", "finalizar", "historial", "delegar"]);
  assert.ok(!PLANTILLAS.coresponsable.permisos.includes("transferir"));
  // Con esos permisos otro jefe puede compartir la tarea, pero no dejarla abierta a todos (eso es del responsable).
  assert.ok(puedeCompartir({ rolId: 2, usuarioCod: 11, fila: tarea, concedidos: [[...PLANTILLAS.coresponsable.permisos]] }));
  assert.equal(plantillaDe(PLANTILLAS.coresponsable.permisos), "coresponsable");
});
