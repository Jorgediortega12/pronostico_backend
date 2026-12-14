import test from "node:test";
import assert from "node:assert/strict";
import { alcanceDelTurno, bandera, desdeDelTurno } from "./turnosAlcanceTurno.js";
import { permisosPorDefecto, ROL } from "./turnosPermisos.js";

const usuarioDe = (rol, extra = []) => ({ usuario_cod: 7, permisos: new Set([...permisosPorDefecto(rol), ...extra]) });
const AHORA = new Date("2026-12-04T15:00:00Z");

test("bandera: acepta lo que llega por la URL y por el cuerpo", () => {
  for (const v of [true, 1, "1", "true"]) assert.equal(bandera(v), true);
  for (const v of [false, 0, "0", "false", "", undefined, null, "si"]) assert.equal(bandera(v), false);
});

test("desdeDelTurno: respeta una fecha válida del turno, y no pasa de 24 horas atrás ni del futuro", () => {
  assert.equal(desdeDelTurno("2026-12-04T07:00:00Z", AHORA), "2026-12-04T07:00:00.000Z");
  assert.equal(desdeDelTurno("2026-11-01T00:00:00Z", AHORA), "2026-12-03T15:00:00.000Z"); // demasiado antigua: 24 h atrás
  assert.equal(desdeDelTurno("2027-01-01T00:00:00Z", AHORA), "2026-12-03T15:00:00.000Z"); // futura: se descarta
  assert.equal(desdeDelTurno("no es una fecha", AHORA), "2026-12-03T15:00:00.000Z");
  assert.equal(desdeDelTurno(undefined, AHORA), "2026-12-03T15:00:00.000Z");
});

test("alcanceDelTurno: el jefe de turno y el responsable pueden de fábrica; el operador no", () => {
  for (const rol of [ROL.RESPONSABLE_COR, ROL.JEFE_TURNO_COR]) {
    const a = alcanceDelTurno(usuarioDe(rol), { todas: "1", constancia: true, desde: "2026-12-04T07:00:00Z" }, AHORA);
    assert.equal(a.todas, true);
    assert.equal(a.constancia, true);
    assert.equal(a.desde, "2026-12-04T07:00:00.000Z");
  }
  for (const rol of [ROL.OPERADOR_MT, ROL.OPERADOR_DESCARGO]) {
    assert.throws(() => alcanceDelTurno(usuarioDe(rol), { todas: true }, AHORA), (e) => e.statusCode === 403);
    assert.throws(() => alcanceDelTurno(usuarioDe(rol), { constancia: true }, AHORA), (e) => e.statusCode === 403);
  }
});

test("alcanceDelTurno: sin pedir nada no se exige permiso, y quien lo recibe por configuración también puede", () => {
  const a = alcanceDelTurno(usuarioDe(ROL.OPERADOR_MT), {}, AHORA);
  assert.deepEqual([a.todas, a.constancia], [false, false]);
  const con = alcanceDelTurno(usuarioDe(ROL.OPERADOR_MT, ["turno.reportar_todo"]), { todas: true }, AHORA);
  assert.equal(con.todas, true);
});

test("alcanceDelTurno: quien tiene acceso total ve todo; el resto, solo lo que puede ver", () => {
  assert.equal(alcanceDelTurno(usuarioDe(ROL.RESPONSABLE_COR), {}, AHORA).visiblePara, null);
  assert.equal(alcanceDelTurno(usuarioDe(ROL.JEFE_TURNO_COR), {}, AHORA).visiblePara, 7);
});
