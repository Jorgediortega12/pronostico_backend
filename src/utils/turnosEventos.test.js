import test from "node:test";
import assert from "node:assert/strict";
import { EN_LINEA_TTL_MS, PRESENCIA_TTL_MS, cambioDePresencia, claveEnLinea, estadoEnLinea, clavePresencia, destinatariosDeAviso, leCorresponde, textoDeCambio, textoDeCompartida, textoDeTransferencia, vigentes } from "./turnosEventos.js";

const ana = { cod: 10, rol_id: 3 };
const jefe = { cod: 20, rol_id: 2 };
const admin = { cod: 30, rol_id: 1 };

test("leCorresponde: todos, por persona, por rol, ambos y vacío", () => {
  assert.equal(leCorresponde(ana, { todos: true }), true);
  assert.equal(leCorresponde(ana, { usuarios: [10, 11] }), true);
  assert.equal(leCorresponde(ana, { usuarios: ["10"] }), true, "acepta códigos como texto");
  assert.equal(leCorresponde(jefe, { usuarios: [10] }), false);
  assert.equal(leCorresponde(admin, { roles: [1] }), true);
  assert.equal(leCorresponde(ana, { roles: [1] }), false);
  assert.equal(leCorresponde(admin, { usuarios: [10], roles: [1] }), true, "cualquiera de los dos");
  assert.equal(leCorresponde(ana, {}), false, "sin filtro no llega a nadie");
  assert.equal(leCorresponde(ana, undefined), false);
});

test("textos de aviso", () => {
  assert.equal(textoDeCambio("edicion", "Ana Pérez", "RTU perturbada", 12), "Ana Pérez editó RTU perturbada 12");
  assert.equal(textoDeCambio("finalizacion", "Ana", "Evento", 5), "Ana finalizó Evento 5");
  assert.equal(textoDeCambio("anulacion", "Ana", "Evento", 5), "Ana anuló Evento 5");
  assert.equal(textoDeCambio("habilitacion", "Ana", "Evento", 5), "Ana volvió a dejar pendiente Evento 5");
  assert.equal(textoDeCambio("revision", "Ana", "Evento", 5), null, "una revisión no avisa");
  assert.equal(textoDeCompartida("Luis", "Evento", 7), "Luis te compartió Evento 7");
  assert.equal(textoDeTransferencia("Luis", 1, 9), "Luis te transfirió 1 tarea (entrega N.° 9)");
  assert.equal(textoDeTransferencia("Luis", 4, 9), "Luis te transfirió 4 tareas (entrega N.° 9)");
});

test("vigentes: solo quienes dieron señal hace menos del tiempo límite, ordenados", () => {
  const ahora = 1_000_000;
  const entradas = {
    20: { nombre: "Luis", editando: true, t: ahora - 5000 },
    10: { nombre: "Ana", editando: false, t: ahora - PRESENCIA_TTL_MS },
    30: { nombre: "Eva", editando: false, t: ahora - PRESENCIA_TTL_MS - 1 },
  };
  assert.deepEqual(vigentes(entradas, ahora), [
    { cod: 10, nombre: "Ana", editando: false },
    { cod: 20, nombre: "Luis", editando: true },
  ]);
  assert.deepEqual(vigentes(undefined, ahora), []);
  assert.deepEqual(vigentes({ 1: null }, ahora), []);
});

test("cambioDePresencia: llegar o empezar/dejar de editar importa; repetir el latido no", () => {
  assert.equal(cambioDePresencia(undefined, { editando: false }), true);
  assert.equal(cambioDePresencia({ editando: false }, { editando: false }), false);
  assert.equal(cambioDePresencia({ editando: false }, { editando: true }), true);
  assert.equal(cambioDePresencia({ editando: true }, { editando: false }), true);
});

test("destinatariosDeAviso: creador, receptor y con permiso, sin repetir y sin quien hizo el cambio", () => {
  assert.deepEqual(destinatariosDeAviso({ creador: 20, receptor: 10, conPermiso: [10, 11], actor: 99 }).sort(), [10, 11, 20]);
  assert.deepEqual(destinatariosDeAviso({ creador: 20, receptor: null, conPermiso: [], actor: 20 }), []);
  assert.deepEqual(destinatariosDeAviso({ creador: "20", receptor: 10, conPermiso: ["10"], actor: "10" }), [20]);
});

test("clavePresencia es estable y no mezcla empresas ni tareas", () => {
  assert.equal(clavePresencia("h:db", "eventos", "5"), clavePresencia("h:db", "eventos", 5));
  assert.notEqual(clavePresencia("h:db1", "eventos", 5), clavePresencia("h:db2", "eventos", 5));
  assert.notEqual(clavePresencia("h:db", "eventos", 5), clavePresencia("h:db", "eventos", 6));
});

test("estadoEnLinea: en línea solo con el módulo abierto y señal reciente; el resto queda con su última vez", () => {
  const ahora = 1_000_000;
  const r = estadoEnLinea(
    {
      12: { abierto: true, t: ahora - 1000 }, // en línea
      11: { abierto: true, t: ahora - EN_LINEA_TTL_MS - 1 }, // dejó de dar señal (cerró sin avisar)
      14: { abierto: false, t: ahora - 5000 }, // cerró el módulo
      13: { abierto: true, t: ahora - EN_LINEA_TTL_MS }, // justo en el límite: sigue en línea
      15: { abierto: true, t: "mal" }, // dato dañado: se ignora
    },
    ahora,
  );
  assert.deepEqual(r.en_linea, [12, 13]);
  assert.deepEqual(r.visto, { 11: ahora - EN_LINEA_TTL_MS - 1, 14: ahora - 5000 });
  assert.deepEqual(estadoEnLinea(undefined, ahora), { en_linea: [], visto: {} });
  assert.match(claveEnLinea("h:db"), /^turnos:en-linea:h:db$/);
});
