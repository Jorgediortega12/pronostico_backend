import test from "node:test";
import assert from "node:assert/strict";
import { clave, limpiarNombre, aMinutos, deMinutos, analizarTurnos, esTipoDeAlarma, tipoDeAlarmaDe, limpiarDetalleStr, TURNOS_SUGERIDOS } from "./turnosAdmin.js";

test("clave ignora mayúsculas, tildes y espacios de más", () => {
  assert.equal(clave("  Mañana  "), clave("MANANA"));
  assert.equal(clave("Occidente"), clave("OCCIDENTE"));
  assert.equal(clave("Córdoba   Norte"), clave("cordoba norte"));
  assert.notEqual(clave("Norte"), clave("Sur"));
});

test("limpiarNombre recorta, junta espacios y valida el largo", () => {
  assert.deepEqual(limpiarNombre("  Caribe   Mar ", "La zona"), { valor: "Caribe Mar" });
  assert.match(limpiarNombre("   ", "La zona").error, /La zona es obligatorio/);
  assert.match(limpiarNombre("x".repeat(101), "La zona").error, /máximo 100/);
  assert.match(limpiarNombre("a\u0000b", "La zona").error, /no permitidos/);
  assert.match(limpiarNombre(null, "La zona").error, /obligatorio/);
});

test("aMinutos acepta HH:MM y HH:MM:SS y rechaza lo demás", () => {
  assert.equal(aMinutos("06:00"), 360);
  assert.equal(aMinutos("6:30"), 390);
  assert.equal(aMinutos("22:00:00"), 1320);
  assert.equal(aMinutos("00:00"), 0);
  for (const x of ["24:00", "12:60", "abc", "", null, "12", "12:5", "1:2:3"]) assert.equal(aMinutos(x), null, String(x));
  assert.equal(deMinutos(360), "06:00:00");
  assert.equal(deMinutos(0), "00:00:00");
});

test("los turnos del original (con el que cruza la medianoche) son consistentes y cubren el día", () => {
  const r = analizarTurnos(TURNOS_SUGERIDOS);
  assert.deepEqual(r, { errores: [], avisos: [] });
});

test("turnos que se cruzan son un error, también con el que pasa de un día a otro", () => {
  assert.match(analizarTurnos([{ nombre: "A", hora_inicio: "06:00", hora_fin: "14:00" }, { nombre: "B", hora_inicio: "13:00", hora_fin: "20:00" }]).errores[0], /«A» y «B» se cruzan/);
  assert.match(analizarTurnos([{ nombre: "N", hora_inicio: "22:00", hora_fin: "06:00" }, { nombre: "M", hora_inicio: "05:00", hora_fin: "12:00" }]).errores[0], /se cruzan/);
  assert.equal(analizarTurnos([{ nombre: "N", hora_inicio: "22:00", hora_fin: "06:00" }, { nombre: "M", hora_inicio: "06:00", hora_fin: "12:00" }]).errores.length, 0, "terminar donde otro empieza no es cruzarse");
});

test("horas inválidas, inicio igual al fin y nombres repetidos son errores", () => {
  const r = analizarTurnos([
    { nombre: "A", hora_inicio: "25:00", hora_fin: "06:00" },
    { nombre: "B", hora_inicio: "08:00", hora_fin: "08:00" },
    { nombre: "C", hora_inicio: "10:00", hora_fin: "11:00" },
    { nombre: "c ", hora_inicio: "12:00", hora_fin: "13:00" },
  ]);
  assert.ok(r.errores.some((e) => /A: .*HH:MM/.test(e)));
  assert.ok(r.errores.some((e) => /B: .*misma hora/.test(e)));
  assert.ok(r.errores.some((e) => /dos turnos llamados/.test(e)));
});

test("las horas sin turno son un aviso, no un error, y se unen alrededor de la medianoche", () => {
  const r = analizarTurnos([{ nombre: "M", hora_inicio: "06:00", hora_fin: "14:00" }, { nombre: "T", hora_inicio: "14:00", hora_fin: "20:00" }]);
  assert.equal(r.errores.length, 0);
  assert.match(r.avisos[0], /20:00–06:00/);
  const sinTurnos = analizarTurnos([]);
  assert.deepEqual(sinTurnos, { errores: [], avisos: [] });
  const dos = analizarTurnos([{ nombre: "A", hora_inicio: "08:00", hora_fin: "10:00" }, { nombre: "B", hora_inicio: "14:00", hora_fin: "16:00" }]);
  assert.match(dos.avisos[0], /10:00–14:00, 16:00–08:00/);
});

test("tipos de alarma: Prioridad<n>", () => {
  assert.equal(esTipoDeAlarma("Prioridad1"), true);
  assert.equal(esTipoDeAlarma("Prioridad12"), true);
  for (const x of ["Prioridad", "prioridad1", "Prioridad1a", "HORA INICIAL", "", null]) assert.equal(esTipoDeAlarma(x), false, String(x));
  assert.equal(tipoDeAlarmaDe(2), "Prioridad2");
  assert.equal(tipoDeAlarmaDe("3"), "Prioridad3");
});

test("limpiarDetalleStr recorta, deja los vacíos en null y exige al menos un valor", () => {
  assert.deepEqual(limpiarDetalleStr({ porcentaje_carga: "  30 % ", etapa_actuada: "Etapa   1", tiempo_disparo: "" }), {
    valor: { porcentaje_carga: "30 %", etapa_actuada: "Etapa 1", tiempo_disparo: null },
  });
  assert.deepEqual(limpiarDetalleStr({ tiempo_disparo: 0 }), { valor: { porcentaje_carga: null, etapa_actuada: null, tiempo_disparo: "0" } });
  for (const x of [{}, null, { porcentaje_carga: "  ", etapa_actuada: null }]) assert.match(limpiarDetalleStr(x).error, /al menos/);
});

test("limpiarDetalleStr valida el largo y los caracteres de cada campo", () => {
  assert.match(limpiarDetalleStr({ etapa_actuada: "x".repeat(51) }).error, /La etapa actuada admite máximo 50/);
  assert.ok(limpiarDetalleStr({ etapa_actuada: "x".repeat(50) }).valor);
  assert.match(limpiarDetalleStr({ porcentaje_carga: "1\u00002" }).error, /El porcentaje de carga tiene caracteres no permitidos/);
});
