// Permisos por rol editables de Entrega de turnos: catálogo, valores de fábrica, ajustes, validación y reglas de colaboración con permisos
// personalizados. Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BLOQUEADOS_ROL_1, CATALOGO_PERMISOS, PERMISOS, ROLES, diferenciasContraFabrica, matrizEfectiva, permisosPorDefecto, puedeDarPermisosA,
  resolverPermisos, validarMatriz,
} from "./turnosPermisos.js";
import { permisosEfectivos, puedeAbrirATodos, puedeCompartir, puedeTransferirAjena } from "./turnosAcceso.js";

const defecto = () => matrizEfectiva([]);
const fila = { usuariocrear_id: "10", usuariorecibetur_id: null };

test("el catálogo no repite claves y cada permiso solo menciona roles válidos", () => {
  const claves = CATALOGO_PERMISOS.map((p) => p.clave);
  assert.equal(new Set(claves).size, claves.length);
  for (const p of CATALOGO_PERMISOS) {
    assert.ok(p.etiqueta && p.grupo && p.descripcion, p.clave);
    for (const r of p.roles) assert.ok(ROLES.includes(r), `${p.clave}: rol ${r}`);
  }
});

test("sin ajustes cada rol conserva lo de siempre", () => {
  assert.ok(permisosPorDefecto(3).has("registros.editar"));
  assert.ok(!permisosPorDefecto(3).has("registros.anular"));
  assert.ok(permisosPorDefecto(1).has("registros.anular"));
  assert.ok(permisosPorDefecto(2).has("tareas.compartir") && !permisosPorDefecto(3).has("tareas.compartir"));
  assert.ok(permisosPorDefecto(1).has("tareas.acceso_total") && !permisosPorDefecto(2).has("tareas.acceso_total"));
  assert.deepEqual([...resolverPermisos(2, [])].sort(), [...permisosPorDefecto(2)].sort());
});

test("un ajuste da o quita un permiso solo a ese rol", () => {
  const ajustes = [{ rol_id: 3, permiso: "registros.anular", permitido: true }, { rol_id: 3, permiso: "registros.editar", permitido: false }];
  const r3 = resolverPermisos(3, ajustes);
  assert.ok(r3.has("registros.anular") && !r3.has("registros.editar") && r3.has("registros.finalizar"));
  assert.ok(!resolverPermisos(4, ajustes).has("registros.anular"), "el rol 4 no cambia");
  assert.ok(resolverPermisos(4, ajustes).has("registros.editar"));
});

test("un ajuste de un permiso que no existe se ignora", () => {
  assert.deepEqual([...resolverPermisos(3, [{ rol_id: 3, permiso: "inventado.algo", permitido: true }])].sort(), [...permisosPorDefecto(3)].sort());
});

test("las diferencias contra lo de fábrica son justo lo que cambió (ida y vuelta)", () => {
  const m = defecto();
  m[3] = m[3].filter((p) => p !== "registros.editar").concat("registros.anular");
  m[4] = [...m[4], "turno.transferir"]; // ya lo tenía: no es una diferencia
  const dif = diferenciasContraFabrica(m);
  assert.deepEqual(dif.sort((a, b) => a.permiso.localeCompare(b.permiso)), [
    { rol_id: 3, permiso: "registros.anular", permitido: true },
    { rol_id: 3, permiso: "registros.editar", permitido: false },
  ]);
  const otraVez = matrizEfectiva(dif);
  assert.deepEqual(new Set(otraVez[3]), new Set(m[3]));
  assert.deepEqual(diferenciasContraFabrica(defecto()), []);
});

test("validarMatriz acepta lo de fábrica y devuelve cada rol en el orden del catálogo", () => {
  const r = validarMatriz({ 1: [...defecto()[1]].reverse(), 2: defecto()[2], 3: defecto()[3], 4: defecto()[4] });
  assert.ok(!r.error, r.error);
  assert.deepEqual(r.matriz[1], CATALOGO_PERMISOS.map((p) => p.clave).filter((c) => PERMISOS[c].includes(1)));
});

test("validarMatriz: el Responsable COR siempre conserva la Configuración (no se puede dejar sin administración)", () => {
  const m = defecto();
  m[1] = m[1].filter((p) => !BLOQUEADOS_ROL_1.includes(p));
  const r = validarMatriz(m);
  assert.ok(!r.error);
  for (const p of BLOQUEADOS_ROL_1) assert.ok(r.matriz[1].includes(p), p);
});

test("validarMatriz rechaza permisos inexistentes, roles faltantes y editar sin poder ver", () => {
  assert.match(validarMatriz(null).error, /Falta la matriz/);
  const sinRol4 = defecto();
  delete sinRol4[4];
  assert.match(validarMatriz(sinRol4).error, /Operador Descargo/);
  const raro = defecto();
  raro[2] = [...raro[2], "puede.todo"];
  assert.match(validarMatriz(raro).error, /no existe/);
  const sinVer = defecto();
  sinVer[3] = sinVer[3].filter((p) => p !== "registros.ver");
  assert.match(validarMatriz(sinVer).error, /Operador MT.*también debe poder ver/);
  sinVer[3] = ["consultas.ver"];
  assert.ok(!validarMatriz(sinVer).error, "sin ver ni editar es válido");
});

test("«a quién puede dar permisos»: de fábrica el jefe invita a otros jefes y a operadores (no al Responsable); los operadores, a operadores; el 1, a cualquiera", () => {
  assert.ok(puedeDarPermisosA(permisosPorDefecto(2), 3) && puedeDarPermisosA(permisosPorDefecto(2), 4));
  assert.ok(puedeDarPermisosA(permisosPorDefecto(2), 2), "un jefe puede invitar a otro jefe");
  assert.ok(!puedeDarPermisosA(permisosPorDefecto(2), 1), "pero no al Responsable COR");
  assert.ok(!puedeDarPermisosA(permisosPorDefecto(3), 2), "un operador no invita jefes");
  assert.ok([1, 2, 3, 4].every((r) => puedeDarPermisosA(permisosPorDefecto(1), r)));
  // un subordinado al que se le permite dar permisos a jefes de turno
  const abierto = resolverPermisos(3, [{ rol_id: 3, permiso: "compartir_con.2", permitido: true }]);
  assert.ok(puedeDarPermisosA(abierto, 2));
});

test("colaboración con los permisos del rol: compartir, abrir a todos y transferir ajenas siguen al rol, no a un número", () => {
  // De fábrica: el jefe de turno (2) comparte lo suyo y lo puede abrir; el operador (3) no.
  assert.ok(puedeCompartir({ rolId: 2, usuarioCod: 10, fila }));
  assert.ok(!puedeCompartir({ rolId: 2, usuarioCod: 11, fila }), "no es suya");
  assert.ok(!puedeCompartir({ rolId: 3, usuarioCod: 10, fila }));
  // Se le da a un operador el permiso de compartir lo suyo.
  const op = resolverPermisos(3, [{ rol_id: 3, permiso: "tareas.compartir", permitido: true }]);
  assert.ok(puedeCompartir({ rolId: 3, permisosRol: op, usuarioCod: 10, fila }));
  assert.ok(puedeAbrirATodos({ rolId: 3, permisosRol: op, usuarioCod: 10, fila }));
  assert.ok(!puedeCompartir({ rolId: 3, permisosRol: op, usuarioCod: 11, fila }), "solo las suyas");
  // Se le quita al jefe de turno.
  const jefeSin = resolverPermisos(2, [{ rol_id: 2, permiso: "tareas.compartir", permitido: false }]);
  assert.ok(!puedeCompartir({ rolId: 2, permisosRol: jefeSin, usuarioCod: 10, fila }));
  // «Delegar» sobre esa tarea sigue valiendo aunque el rol no comparta.
  assert.ok(puedeCompartir({ rolId: 3, permisosRol: permisosPorDefecto(3), usuarioCod: 11, fila, concedidos: [["ver", "delegar"]] }));
  assert.ok(!puedeAbrirATodos({ rolId: 3, permisosRol: permisosPorDefecto(3), usuarioCod: 11, fila }), "delegar no permite abrirla a todos");

  const trans = resolverPermisos(2, [{ rol_id: 2, permiso: "tareas.transferir_ajenas", permitido: true }]);
  assert.ok(puedeTransferirAjena({ rolId: 2, permisosRol: trans, restringida: true }));
  assert.ok(!puedeTransferirAjena({ rolId: 2, restringida: true }));
  assert.ok(!puedeTransferirAjena({ rolId: 2, permisosRol: trans, restringida: false }), "solo si está restringida");
});

test("acceso total: quien lo tiene opera cualquier tarea restringida; quitárselo al rol 1 lo deja como cualquier otro", () => {
  assert.equal(permisosEfectivos({ rolId: 1, usuarioCod: 99, fila, restringida: true }).size, 6);
  const sinTotal = resolverPermisos(1, [{ rol_id: 1, permiso: "tareas.acceso_total", permitido: false }]);
  assert.equal(permisosEfectivos({ rolId: 1, permisosRol: sinTotal, usuarioCod: 99, fila, restringida: true }).size, 0, "restringida y sin permiso: nada");
  assert.ok(permisosEfectivos({ rolId: 1, permisosRol: sinTotal, usuarioCod: 99, fila, restringida: false }).has("editar"), "abierta: como siempre");
  // y otro rol al que se le da el acceso total
  const jefeTotal = resolverPermisos(2, [{ rol_id: 2, permiso: "tareas.acceso_total", permitido: true }]);
  assert.equal(permisosEfectivos({ rolId: 2, permisosRol: jefeTotal, usuarioCod: 99, fila, restringida: true }).size, 6);
});
