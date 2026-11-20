// Pruebas de las reglas puras de los registros. Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { MODULOS, moduloPorClave, definicionPublica } from "./turnosModulos.js";
import { validarCampos, validarRangoFechas, valorInformeDiario, fechaLocalColombia, puedeVerRegistro, resumenErrores } from "./turnosRegistros.js";

const EV = MODULOS.eventos;
const COMPLETO = {
  ciudad_evento_id: 1, incidencia: "642785", subestacion: "EL CARMEN", circuito: "EL CARMEN 1", elemento: "R-1025",
  fechainicio: "2026-11-19T10:46", observaciones: "DISPARO CON CIERRE ENGATIVO",
};

test("un evento completo es válido y se normaliza (número, fecha con segundos)", () => {
  const { valores, errores } = validarCampos(EV, COMPLETO, "crear");
  assert.deepEqual(errores, {});
  assert.equal(valores.incidencia, 642785);
  assert.equal(valores.ciudad_evento_id, 1);
  assert.equal(valores.fechainicio, "2026-11-19T10:46:00");
  assert.ok(!("fechafin" in valores), "al crear no se pide ni se guarda la fecha final");
});

test("todos los campos del original son obligatorios al crear", () => {
  const { errores } = validarCampos(EV, {}, "crear");
  assert.deepEqual(Object.keys(errores).sort(), ["circuito", "ciudad_evento_id", "elemento", "fechainicio", "incidencia", "observaciones", "subestacion"]);
  assert.match(resumenErrores(errores), /Incidencia es obligatorio/);
});

test("espacios en blanco cuentan como vacío", () => {
  const { errores } = validarCampos(EV, { ...COMPLETO, subestacion: "   ", observaciones: "\n" }, "crear");
  assert.deepEqual(Object.keys(errores).sort(), ["observaciones", "subestacion"]);
});

test("la incidencia debe ser un entero no negativo", () => {
  for (const malo of ["abc", "12.5", "-3", "99999999999"]) assert.ok(validarCampos(EV, { ...COMPLETO, incidencia: malo }, "crear").errores.incidencia, malo);
  assert.equal(validarCampos(EV, { ...COMPLETO, incidencia: 0 }, "crear").errores.incidencia, undefined);
});

test("se respeta el máximo de caracteres de la base (50 en subestación)", () => {
  assert.ok(validarCampos(EV, { ...COMPLETO, subestacion: "x".repeat(51) }, "crear").errores.subestacion);
  assert.equal(validarCampos(EV, { ...COMPLETO, subestacion: "x".repeat(50) }, "crear").errores.subestacion, undefined);
});

test("las fechas deben ser reales (no 31 de febrero, ni formato libre)", () => {
  for (const mala of ["2026-02-31T10:00", "19/11/2026 10:00", "2026-11-19", "2026-13-01T10:00", "2026-11-19T25:00", "mañana"]) {
    assert.ok(validarCampos(EV, { ...COMPLETO, fechainicio: mala }, "crear").errores.fechainicio, mala);
  }
  assert.equal(validarCampos(EV, { ...COMPLETO, fechainicio: "2026-11-19 10:46" }, "crear").valores.fechainicio, "2026-11-19T10:46:00");
});

test("la región debe ser un id positivo", () => {
  for (const mala of ["x", 0, -1, 1.5]) assert.ok(validarCampos(EV, { ...COMPLETO, ciudad_evento_id: mala }, "crear").errores.ciudad_evento_id, String(mala));
});

test("al editar, la fecha final no se pide ni se acepta", () => {
  const { valores, errores } = validarCampos(EV, { ...COMPLETO, fechafin: "2026-11-19T12:00" }, "editar");
  assert.deepEqual(errores, {});
  assert.ok(!("fechafin" in valores));
});

test("al finalizar solo se pide la fecha final", () => {
  const ok = validarCampos(EV, { fechafin: "2026-11-19T12:00" }, "finalizar");
  assert.deepEqual(ok.errores, {});
  assert.deepEqual(ok.valores, { fechafin: "2026-11-19T12:00:00" });
  assert.ok(validarCampos(EV, {}, "finalizar").errores.fechafin);
});

test("la fecha final no puede ser anterior a la inicial", () => {
  assert.match(validarRangoFechas(EV, "2026-11-19T10:00:00", "2026-11-19T09:59:00"), /no puede ser anterior/);
  assert.equal(validarRangoFechas(EV, "2026-11-19T10:00:00", "2026-11-19T10:00:00"), null);
  assert.equal(validarRangoFechas(EV, null, "2026-11-19T10:00:00"), null);
});

test("informe diario: solo los roles 1 y 2 deciden; los demás siempre van marcados", () => {
  assert.equal(valorInformeDiario(3, false), 1);
  assert.equal(valorInformeDiario(4, 0), 1);
  assert.equal(valorInformeDiario(1, false), 0);
});

test("informe diario: quienes sí deciden desmarcan con false/0/«off» (el formulario original envía on/off) y marcan con true/1/«on»", () => {
  for (const v of [false, 0, "0", "false", "off"]) assert.equal(valorInformeDiario(1, v), 0, String(v));
  for (const v of [true, 1, "1", "on", "true"]) assert.equal(valorInformeDiario(2, v), 1, String(v));
  assert.equal(valorInformeDiario(1, undefined), 1);
  assert.equal(valorInformeDiario(1, ""), 1);
});

test("la fecha local de Colombia no depende de la zona del servidor", () => {
  assert.equal(fechaLocalColombia(new Date("2026-11-19T20:30:15Z")), "2026-11-19T15:30:15");
  assert.equal(fechaLocalColombia(new Date("2026-11-20T03:00:00Z")), "2026-11-19T22:00:00");
});

test("registros sin zona los ve cualquiera; con zona, solo quien la tiene en su alcance", () => {
  const alcance = { restringido: true, zonas: [{ id: 2, nombre: "X", secciones: [] }] };
  assert.equal(puedeVerRegistro(alcance, null), true);
  assert.equal(puedeVerRegistro(alcance, 2), true);
  assert.equal(puedeVerRegistro(alcance, 5), false);
});

test("la definición pública no expone la tabla y todo campo con catálogo lo declara", () => {
  const pub = definicionPublica(EV);
  assert.ok(!("tabla" in pub));
  assert.ok(!JSON.stringify(pub).includes("SphaerAI_turnos"));
  for (const c of pub.campos.filter((x) => x.tipo === "catalogo")) assert.ok(c.catalogo);
});

test("módulo desconocido o con nombre peligroso no existe (no se concatena nada al SQL)", () => {
  assert.equal(moduloPorClave("eventos").clave, "eventos");
  for (const x of ["nope", "__proto__", "constructor", "eventos; DROP TABLE x", ""]) assert.equal(moduloPorClave(x), null, x);
});

test("cada campo de una definición tiene tipo conocido, y los de selección traen opciones", () => {
  const tipos = new Set(["entero", "numero", "texto", "textoLargo", "fechahora", "catalogo", "seleccion"]);
  for (const m of Object.values(MODULOS)) {
    assert.ok(m.tabla.startsWith('"SphaerAI_turnos_'), m.clave);
    for (const c of m.campos) {
      assert.ok(tipos.has(c.tipo), `${m.clave}.${c.clave}`);
      assert.match(c.clave, /^[a-z][a-z0-9_]*$/, `nombre de columna seguro: ${c.clave}`);
      if (c.tipo === "seleccion") {
        const fija = Array.isArray(c.opciones) && c.opciones.length > 0;
        const dinamica = c.opcionesDe && ["secciones", "parametros"].includes(c.opcionesDe.fuente);
        assert.ok(fija || dinamica, `${m.clave}.${c.clave}`);
      }
      if (c.dependeDe) assert.ok(m.campos.findIndex((x) => x.clave === c.dependeDe) >= 0 && m.campos.findIndex((x) => x.clave === c.dependeDe) < m.campos.indexOf(c), `${m.clave}.${c.clave} depende de un campo anterior`);
    }
  }
});

test("las fechas de inicio y fin de cada módulo son campos de fecha de su definición, y solo la final es de finalizar", () => {
  assert.equal(Object.keys(MODULOS).length, 10);
  for (const m of Object.values(MODULOS)) {
    const ini = m.campos.find((c) => c.clave === m.fechaInicio);
    const fin = m.campos.find((c) => c.clave === m.fechaFin);
    assert.equal(ini?.tipo, "fechahora", `${m.clave} inicio`);
    assert.equal(fin?.tipo, "fechahora", `${m.clave} fin`);
    assert.ok(ini.requerido && !ini.soloFinalizar, `${m.clave} inicio obligatorio`);
    assert.ok(fin.soloFinalizar && !fin.requerido, `${m.clave} fin solo al finalizar`);
    assert.deepEqual(m.campos.filter((c) => c.soloFinalizar).map((c) => c.clave), [m.fechaFin], m.clave);
  }
});

test("una selección dependiente solo admite las opciones del valor elegido en el campo del que depende", () => {
  const m = {
    campos: [
      { clave: "prioridad", etiqueta: "Prioridad", tipo: "seleccion", opciones: [{ valor: "1" }, { valor: "2" }], requerido: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "seleccion", dependeDe: "prioridad", opcionesPorValor: { 1: [{ valor: "1" }, { valor: "2" }], 2: [{ valor: "7" }] }, requerido: true },
    ],
  };
  assert.deepEqual(validarCampos(m, { prioridad: 1, tipo: 2 }).valores, { prioridad: "1", tipo: "2" });
  assert.deepEqual(validarCampos(m, { prioridad: 2, tipo: 7 }).valores, { prioridad: "2", tipo: "7" });
  assert.match(validarCampos(m, { prioridad: 2, tipo: 1 }).errores.tipo, /opción válida/);
  assert.match(validarCampos(m, { prioridad: 3, tipo: 1 }).errores.prioridad, /opción válida/);
  assert.match(validarCampos(m, { tipo: 1 }).errores.tipo, /opción válida/);
});
