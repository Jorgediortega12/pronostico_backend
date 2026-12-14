import test from "node:test";
import assert from "node:assert/strict";
import { cambiosDePermisos, textoDePermisos, construirEvento, describirCambios, valorLegible } from "./turnosHistorial.js";

const m = {
  campos: [
    { clave: "ciudad_evento_id", etiqueta: "Región", tipo: "catalogo", catalogo: "ciudad_evento" },
    { clave: "circuito", etiqueta: "Circuito/Línea", tipo: "texto" },
    { clave: "prioridad", etiqueta: "Prioridad", tipo: "seleccion", opciones: [{ valor: "1", etiqueta: "Prioridad 01" }] },
  ],
};
const ctx = { catalogos: { ciudad_evento: new Map([[1, "BOLIVAR"], [2, "SUCRE"]]) }, usuarios: new Map([[7, "Ana Pérez"]]) };

test("valorLegible: regiones y opciones por su nombre; vacío es null", () => {
  assert.equal(valorLegible(m.campos[0], "2", ctx), "SUCRE");
  assert.equal(valorLegible(m.campos[0], 99, ctx), "99", "si no se conoce, se deja el valor");
  assert.equal(valorLegible(m.campos[2], 1, ctx), "Prioridad 01");
  assert.equal(valorLegible(m.campos[1], "", ctx), null);
  assert.equal(valorLegible(m.campos[1], undefined, ctx), null);
});

test("describirCambios: pone etiquetas, traduce catálogos y omite las columnas internas", () => {
  const r = describirCambios(m, { circuito: ["A1", "A2"], ciudad_evento_id: [1, 2], revisado: [null, 0], informediario: [1, 0], desconocido: ["x", "y"] }, ctx);
  assert.deepEqual(r.find((c) => c.clave === "circuito"), { clave: "circuito", etiqueta: "Circuito/Línea", antes: "A1", despues: "A2" });
  assert.deepEqual(r.find((c) => c.clave === "ciudad_evento_id"), { clave: "ciudad_evento_id", etiqueta: "Región", antes: "BOLIVAR", despues: "SUCRE" });
  assert.deepEqual(r.find((c) => c.clave === "informediario"), { clave: "informediario", etiqueta: "Incluida en el informe diario", antes: "Sí", despues: "No" });
  assert.equal(r.some((c) => c.clave === "revisado"), false);
  assert.equal(r.find((c) => c.clave === "desconocido").etiqueta, "desconocido");
});

test("construirEvento: edición con cambios, sin cambios, creación y finalización", () => {
  const base = { id: "5", fecha: "2026-11-24T10:00:00Z", usuario_cod: "3", usuario_nombre: "Luis Gómez", rol_id: 3 };
  const ed = construirEvento({ ...base, accion: "edicion", detalle: { cambios: { circuito: ["A1", "A2"] } } }, m, ctx);
  assert.equal(ed.etiqueta, "Editó la tarea");
  assert.equal(ed.usuario.nombre, "Luis Gómez");
  assert.equal(ed.cambios.length, 1);
  const sin = construirEvento({ ...base, accion: "edicion", detalle: { cambios: {} } }, m, ctx);
  assert.match(sin.detalle, /sin cambiar/);
  assert.match(construirEvento({ ...base, accion: "creacion", detalle: { turno: "TARDE" } }, m, ctx).detalle, /TARDE/);
  assert.match(construirEvento({ ...base, accion: "finalizacion", detalle: { turno: "TARDE", fecha_fin: "2026-11-24T12:00" } }, m, ctx).detalle, /TARDE.*2026-11-24T12:00/);
});

test("construirEvento: transferencia con nombre del destinatario y cambios de permisos", () => {
  const base = { id: 9, fecha: "2026-11-24T10:00:00Z", usuario_cod: 3, usuario_nombre: "Luis", rol_id: 2 };
  const t = construirEvento({ ...base, accion: "transferencia", detalle: { destinatario: 7, turno: "TARDE", numero: 12 } }, m, ctx);
  assert.equal(t.detalle, "A Ana Pérez, turno TARDE, entrega N.° 12.");
  const p = construirEvento(
    { ...base, accion: "permisos", detalle: { restringida: { antes: false, despues: true }, concesiones: { antes: [], despues: [{ tipo: "equipo", id: 4, nombre: "Equipo Norte", permisos: ["ver", "editar"] }] } } },
    m,
    ctx,
  );
  assert.equal(p.detalle, "La dejó restringida");
  assert.deepEqual(p.cambios, [{ clave: "equipo:4", etiqueta: "Equipo Norte (equipo)", antes: "Sin acceso", despues: "A medida (Ver la tarea, Editarla)" }]);
  const abierta = construirEvento({ ...base, accion: "permisos", detalle: { restringida: { antes: true, despues: false }, concesiones: { antes: [], despues: [] } } }, m, ctx);
  assert.match(abierta.detalle, /abierta a todos/);
});

test("construirEvento: una acción desconocida conserva su nombre y un usuario borrado no rompe", () => {
  const e = construirEvento({ id: 1, fecha: "x", accion: "otra", usuario_cod: null, detalle: null }, m, ctx);
  assert.equal(e.etiqueta, "otra");
  assert.equal(e.usuario, null);
});

test("cambiosDePermisos: agregado, quitado y cambiado de nivel", () => {
  const antes = [
    { tipo: "persona", id: 1, nombre: "Ana", permisos: ["ver", "historial"] },
    { tipo: "persona", id: 2, nombre: "Luis", permisos: ["ver", "editar", "finalizar", "historial"] },
    { tipo: "persona", id: 3, nombre: "Eva", permisos: ["ver", "historial"] },
  ];
  const despues = [
    { tipo: "persona", id: 1, nombre: "Ana", permisos: ["ver", "editar", "finalizar", "historial"] }, // sube de nivel
    { tipo: "persona", id: 2, nombre: "Luis", permisos: ["historial", "finalizar", "editar", "ver"] }, // igual, en otro orden: sin cambio
    { tipo: "persona", id: 4, nombre: "Rosa", permisos: ["ver", "historial"] }, // nueva
  ];
  const c = cambiosDePermisos(antes, despues);
  assert.deepEqual(c.map((x) => [x.etiqueta, x.antes, x.despues]), [
    ["Ana", "Solo lectura", "Colaborador"],
    ["Rosa", "Sin acceso", "Solo lectura"],
    ["Eva", "Solo lectura", "Sin acceso"],
  ]);
  assert.equal(c[0].antesPermisos.length, 2);
  assert.equal(c[1].antesPermisos, null);
  assert.equal(c[2].despuesPermisos, null);
});

test("cambiosDePermisos: sin cambios no devuelve nada, y una persona y un equipo con el mismo número no se confunden", () => {
  const lista = [{ tipo: "persona", id: 5, nombre: "Ana", permisos: ["ver", "historial"] }];
  assert.deepEqual(cambiosDePermisos(lista, lista), []);
  const c = cambiosDePermisos([{ tipo: "persona", id: 5, nombre: "Ana", permisos: ["ver"] }], [{ tipo: "equipo", id: 5, nombre: "Norte", permisos: ["ver"] }]);
  assert.equal(c.length, 2);
});

test("textoDePermisos: plantilla o a medida", () => {
  assert.equal(textoDePermisos(["ver", "historial"]), "Solo lectura");
  assert.equal(textoDePermisos(["ver", "transferir"]), "A medida (Ver la tarea, Transferirla)");
});

test("construirEvento: un cambio de nivel de una persona se ve como antes → después", () => {
  const e = construirEvento(
    {
      id: 1, fecha: "x", accion: "permisos", usuario_cod: 3, usuario_nombre: "Luis", rol_id: 2,
      detalle: { restringida: { antes: true, despues: true }, concesiones: { antes: [{ tipo: "persona", id: 1, nombre: "Ana", permisos: ["ver", "historial"] }], despues: [{ tipo: "persona", id: 1, nombre: "Ana", permisos: ["ver", "editar", "finalizar", "historial"] }] } },
    },
    m,
    ctx,
  );
  assert.deepEqual(e.cambios, [{ clave: "persona:1", etiqueta: "Ana", antes: "Solo lectura", despues: "Colaborador" }]);
  assert.equal(e.detalle, null);
});

test("construirEvento: una tarea finalizada que va solo como constancia lo dice", () => {
  const base = { id: 9, fecha: "x", usuario_cod: 3, usuario_nombre: "Luis", rol_id: 2, accion: "transferencia" };
  const detalle = { destinatario: 7, turno: "TARDE", numero: 12, tareas: [{ modulo: "eventos", id: 1 }], constancias: [{ modulo: "eventos", id: 50 }] };
  const constancia = construirEvento({ ...base, detalle }, m, { ...ctx, tarea: { modulo: "eventos", id: 50 } });
  assert.equal(constancia.etiqueta, "Quedó como constancia en la entrega del turno");
  assert.match(constancia.detalle, /A Ana Pérez, turno TARDE, entrega N\.° 12\. La tarea ya estaba finalizada/);
  // La que sí se transfirió sigue diciendo «Transfirió la tarea».
  const normal = construirEvento({ ...base, detalle }, m, { ...ctx, tarea: { modulo: "eventos", id: 1 } });
  assert.equal(normal.etiqueta, "Transfirió la tarea");
});
