// Pruebas de las reglas puras del módulo "Entrega de turnos". Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROL, PERMISOS, tienePermiso, permisosDeRol, turnoVigente, construirAlcance, permiteAlcance, finDelTurno, areasDeZona } from "./turnosPermisos.js";

const TURNOS = [
  { id: 1, nombre: "AMANECIDA", hora_inicio: "22:00:00", hora_fin: "06:00:00" },
  { id: 2, nombre: "MAÑANA", hora_inicio: "06:00:00", hora_fin: "14:00:00" },
  { id: 3, nombre: "TARDE", hora_inicio: "14:00:00", hora_fin: "22:00:00" },
];
// Colombia es UTC-5 todo el año (sin horario de verano): 14:00 en Bogotá = 19:00 UTC.
const bogota = (hhmm) => new Date(`2026-11-19T${hhmm}:00-05:00`);

test("todos los roles registran, revisan y transfieren", () => {
  for (const rol of [1, 2, 3, 4]) {
    for (const p of ["registros.ver", "registros.crear", "registros.editar", "registros.finalizar", "tareas.revisar", "turno.transferir", "consultas.ver"]) {
      assert.equal(tienePermiso(rol, p), true, `rol ${rol} debería tener ${p}`);
    }
  }
});

test("solo el rol 1 anula, rehabilita y administra", () => {
  for (const p of ["registros.anular", "registros.habilitar", "admin.ver", "admin.editar"]) {
    assert.equal(tienePermiso(ROL.RESPONSABLE_COR, p), true);
    for (const rol of [2, 3, 4]) assert.equal(tienePermiso(rol, p), false, `rol ${rol} no debería tener ${p}`);
  }
});

test("informe diario, histórico y gráficos: roles 1 y 2; operadores solo consultas", () => {
  for (const p of ["informe.generar", "informe.historico", "graficos.ver"]) {
    assert.deepEqual([1, 2, 3, 4].filter((r) => tienePermiso(r, p)), [1, 2]);
  }
  assert.deepEqual(permisosDeRol(ROL.OPERADOR_MT).filter((p) => p.startsWith("informe") || p.startsWith("graficos") || p.startsWith("admin")), []);
});

test("un permiso desconocido o un rol desconocido no concede nada", () => {
  assert.equal(tienePermiso(1, "no.existe"), false);
  assert.equal(tienePermiso(99, "registros.ver"), false);
  assert.equal(tienePermiso(null, "registros.ver"), false);
});

test("los permisos están definidos solo con roles válidos", () => {
  for (const [p, roles] of Object.entries(PERMISOS)) assert.ok(roles.every((r) => [1, 2, 3, 4].includes(r)), p);
});

test("turno vigente según la hora de Colombia (inicio inclusivo, fin exclusivo)", () => {
  const casos = [["05:59", "AMANECIDA"], ["06:00", "MAÑANA"], ["13:59", "MAÑANA"], ["14:00", "TARDE"], ["21:59", "TARDE"], ["22:00", "AMANECIDA"], ["00:00", "AMANECIDA"], ["03:30", "AMANECIDA"]];
  for (const [hora, esperado] of casos) assert.equal(turnoVigente(TURNOS, bogota(hora))?.nombre, esperado, hora);
});

test("el turno vigente no depende de la zona horaria del servidor", () => {
  // El mismo instante, expresado en UTC, debe dar el mismo turno.
  assert.equal(turnoVigente(TURNOS, new Date("2026-11-19T19:00:00Z")).nombre, "TARDE");
  assert.equal(turnoVigente(TURNOS, new Date("2026-11-20T03:30:00Z")).nombre, "AMANECIDA"); // 22:30 en Bogotá
});

test("sin turnos configurados no hay turno vigente", () => {
  assert.equal(turnoVigente([], bogota("10:00")), null);
});

const ZONAS = [
  { id: 2, nombre: "CARIBE MAR", secciones: [{ id: 3, nombre: "OCCIDENTE" }, { id: 4, nombre: "BOLIVAR" }] },
  { id: 5, nombre: "OTRA", secciones: [{ id: 6, nombre: "X" }] },
];

test("sin asignaciones no hay restricción (como en el original)", () => {
  const a = construirAlcance({ asignaciones: [], zonas: ZONAS });
  assert.equal(a.restringido, false);
  assert.equal(a.zonas.length, 2);
  assert.equal(permiteAlcance(a, 2, 4), true);
  assert.equal(permiteAlcance(a, null, null), true);
  assert.equal(permiteAlcance(a, 0, 0), true);
});

test("una asignación a una sección limita a esa sección", () => {
  const a = construirAlcance({ asignaciones: [{ zona_id: 2, seccion_id: 3 }], zonas: ZONAS });
  assert.equal(a.restringido, true);
  assert.deepEqual(a.zonas.map((z) => [z.id, z.secciones.map((s) => s.id)]), [[2, [3]]]);
  assert.equal(permiteAlcance(a, 2, 3), true);
  assert.equal(permiteAlcance(a, 2, 4), false);
  assert.equal(permiteAlcance(a, 5, 6), false);
  assert.equal(permiteAlcance(a, null, null), false); // "sin asignar" solo para quien no tiene restricción
});

test("una asignación con sección vacía abarca toda la zona", () => {
  const a = construirAlcance({ asignaciones: [{ zona_id: 2, seccion_id: null }], zonas: ZONAS });
  assert.equal(permiteAlcance(a, 2, 3), true);
  assert.equal(permiteAlcance(a, 2, 4), true);
  assert.equal(permiteAlcance(a, 5, 6), false);
});

test("con asignación parcial, la zona entera solo abarca las secciones propias", () => {
  const [parcial] = construirAlcance({ asignaciones: [{ zona_id: 2, seccion_id: 3 }], zonas: ZONAS }).zonas;
  assert.deepEqual(areasDeZona(parcial), [{ zonaId: 2, seccionId: 3 }]);
  const [completa] = construirAlcance({ asignaciones: [{ zona_id: 2, seccion_id: null }], zonas: ZONAS }).zonas;
  assert.deepEqual(areasDeZona(completa), [{ zonaId: 2, seccionId: null }]);
  const [sinActivas] = construirAlcance({ asignaciones: [{ zona_id: 2, seccion_id: 99 }], zonas: ZONAS }).zonas;
  assert.deepEqual(areasDeZona(sinActivas), [{ zonaId: 2, seccionId: 0 }]);
});

test("una sección que no pertenece a la zona indicada se rechaza", () => {
  const a = construirAlcance({ asignaciones: [], zonas: ZONAS });
  assert.equal(permiteAlcance(a, 2, 6), false);
});

// ── Fin del turno (la selección de zona/sección/turno vence aquí: "una vez por turno") ──────────────────────────────────
const [AMANECIDA, MANANA, TARDE] = TURNOS.map((t) => t);
const fin = (turno, hora) => finDelTurno(turno, bogota(hora)).toISOString();

test("un turno iniciado a media jornada termina a su hora de fin de ese mismo día (hora de Colombia)", () => {
  assert.equal(fin(TARDE, "15:00"), "2026-11-20T03:00:00.000Z"); // 22:00 en Bogotá = 03:00Z del día siguiente
  assert.equal(fin(MANANA, "07:30"), "2026-11-19T19:00:00.000Z"); // 14:00 en Bogotá
});

test("AMANECIDA cruza la medianoche: iniciada a las 23:00 termina a las 06:00 del día siguiente", () => {
  assert.equal(fin(AMANECIDA, "23:00"), "2026-11-20T11:00:00.000Z"); // 06:00 del 20-nov en Bogotá
});

test("AMANECIDA iniciada de madrugada (03:00) termina a las 06:00 de ese mismo día", () => {
  assert.equal(fin(AMANECIDA, "03:00"), "2026-11-19T11:00:00.000Z"); // 06:00 del 19-nov en Bogotá
});

test("iniciar justo a la hora de fin vence al día siguiente, no de inmediato", () => {
  assert.equal(fin(TARDE, "22:00"), "2026-11-21T03:00:00.000Z");
});

test("el fin no depende de la zona horaria del servidor", () => {
  assert.equal(finDelTurno(TARDE, new Date("2026-11-19T20:00:00Z")).toISOString(), "2026-11-20T03:00:00.000Z"); // 15:00 Bogotá
});
