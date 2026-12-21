import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MODULOS } from "./turnosModulos.js";
import { camposCopiables, limpiarValores, puedeModificarPlantilla, puedeVerPlantilla, validarNombrePlantilla } from "./turnosPlantillas.js";
import { describirDetalle, etiquetaAccion } from "./turnosAuditoria.js";

const CATALOGOS = { ciudad_evento: [{ id: 1 }, { id: 2 }] };
// Los módulos con las listas de la empresa ya resueltas, como las deja conOpciones.
const conOpciones = (m, opciones) => ({ ...m, campos: m.campos.map((c) => ({ ...c, ...(opciones[c.clave] ?? {}) })) });
const ALARMAS = conOpciones(MODULOS.alarmas_activas, {
  prioridad: { opciones: [{ valor: "1", etiqueta: "Alta" }] },
  tipo_alarma: { opcionesPorValor: { 1: [{ valor: "3", etiqueta: "Temperatura" }] } },
});

describe("campos que se copian", () => {
  it("en ningún módulo se copian fechas ni lo que se pide al finalizar", () => {
    for (const m of Object.values(MODULOS)) {
      for (const c of camposCopiables(m)) assert.ok(c.tipo !== "fechahora" && !c.soloFinalizar, `${m.clave}.${c.clave}`);
    }
  });
});

describe("limpiarValores", () => {
  it("deja fuera los campos desconocidos, las fechas y lo del ciclo de vida", () => {
    const r = limpiarValores(
      MODULOS.eventos,
      { incidencia: "15", subestacion: " SUB ", ciudad_evento_id: 2, fechainicio: "2026-01-01T10:00", fechafin: "2026-01-02T10:00", estado: 2, usuariocrear_id: 9, informediario: 0, __proto: "x" },
      CATALOGOS,
    );
    assert.deepEqual(r, { valores: { ciudad_evento_id: 2, incidencia: 15, subestacion: "SUB" }, avisos: [], errores: {} });
  });

  it("una región que ya no existe queda vacía y se avisa", () => {
    const r = limpiarValores(MODULOS.eventos, { ciudad_evento_id: 99, elemento: "R-1" }, CATALOGOS);
    assert.deepEqual(r.valores, { elemento: "R-1" });
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /^Región:/);
    assert.deepEqual(r.errores, {});
  });

  it("una selección dependiente se valida contra el campo del que depende", () => {
    assert.deepEqual(limpiarValores(ALARMAS, { prioridad: "1", tipo_alarma: "3" }, CATALOGOS).valores, { prioridad: "1", tipo_alarma: "3" });
    // Sin la prioridad (ya no existe), el tipo de alarma tampoco vale.
    const r = limpiarValores(ALARMAS, { prioridad: "7", tipo_alarma: "3" }, CATALOGOS);
    assert.deepEqual(r.valores, {});
    assert.equal(r.avisos.length, 2);
  });

  it("lo mal escrito va en errores, no en avisos", () => {
    const r = limpiarValores(MODULOS.eventos, { incidencia: "abc", subestacion: "x".repeat(51) }, CATALOGOS);
    assert.deepEqual(r.valores, {});
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(Object.keys(r.errores), ["incidencia", "subestacion"]);
  });

  it("sin datos o con algo que no es un objeto no devuelve nada", () => {
    for (const d of [undefined, null, "x", [1]]) assert.deepEqual(limpiarValores(MODULOS.eventos, d, CATALOGOS).valores, {});
  });
});

describe("plantillas", () => {
  it("el nombre es obligatorio, se recorta y tiene máximo", () => {
    assert.deepEqual(validarNombrePlantilla("  Corte   programado "), { nombre: "Corte programado" });
    assert.ok(validarNombrePlantilla("   ").error);
    assert.ok(validarNombrePlantilla(5).error);
    assert.ok(validarNombrePlantilla("a".repeat(81)).error);
  });

  it("la personal la ve solo su dueño; la modifican su dueño o el rol 1", () => {
    const fila = { usuario_cod: "10", compartida: false };
    assert.ok(puedeVerPlantilla(fila, 10));
    assert.ok(!puedeVerPlantilla(fila, 11));
    assert.ok(puedeVerPlantilla({ ...fila, compartida: true }, 11));
    assert.ok(puedeModificarPlantilla(fila, { usuario_cod: 10, rol_id: 3 }));
    assert.ok(puedeModificarPlantilla(fila, { usuario_cod: 11, rol_id: 1 }));
    assert.ok(!puedeModificarPlantilla(fila, { usuario_cod: 11, rol_id: 2 }));
  });

  it("crear y eliminar salen con nombre en la auditoría", () => {
    assert.equal(etiquetaAccion("plantilla_crear"), "Guardó una plantilla");
    assert.equal(etiquetaAccion("plantilla_eliminar"), "Eliminó una plantilla");
    assert.equal(describirDetalle({ accion: "plantilla_crear", detalle: { plantilla_id: 3, nombre: "Corte", compartida: true } }).resumen, "«Corte» · visible para todos");
  });
});
