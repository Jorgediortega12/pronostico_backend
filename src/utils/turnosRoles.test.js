import test from "node:test";
import { MODULOS } from "./turnosModulos.js";
import assert from "node:assert/strict";
import { esRolDeSistema, siguienteIdRol, unirRoles, validarRol } from "./turnosRoles.js";
import {
  PERMISOS, catalogoDePermisos, diferenciasContraFabrica, esPermisoConocido, matrizEfectiva, modulosPermitidos, permisoDeModulo, permisosPorDefecto, puedeDarPermisosA, resolverPermisos, validarMatriz,
} from "./turnosPermisos.js";
import { leCorresponde } from "./turnosEventos.js";

const FABRICA = [1, 2, 3, 4];
const ROLES5 = [...unirRoles([]), { id: 5, nombre: "Supervisor de campo", descripcion: "", sistema: false }];

test("unirRoles: sin filas son los 4 de fábrica; con filas usa el nombre guardado y suma los creados", () => {
  const base = unirRoles([]);
  assert.deepEqual(base.map((r) => [r.id, r.nombre, r.sistema]), [[1, "Responsable COR", true], [2, "Jefe de turno COR", true], [3, "Operador MT", true], [4, "Operador Descargo", true]]);
  const con = unirRoles([{ id: 3, nombre: "Operador de media tensión", descripcion: "Opera MT" }, { id: 6, nombre: "Auditor", descripcion: "" }, { id: 5, nombre: "Apoyo" }]);
  assert.deepEqual(con.map((r) => r.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(con.find((r) => r.id === 3).nombre, "Operador de media tensión");
  assert.equal(con.find((r) => r.id === 3).sistema, true);
  assert.equal(con.find((r) => r.id === 5).sistema, false);
  assert.equal(unirRoles([{ id: "x", nombre: "malo" }, null]).length, 4, "filas inválidas se ignoran");
});

test("validarRol: nombre obligatorio, sin repetir (sin tildes ni mayúsculas) y descripción acotada", () => {
  const roles = unirRoles([]);
  assert.match(validarRol({ nombre: "  " }, roles).error, /obligatorio/);
  assert.match(validarRol({ nombre: "x".repeat(61) }, roles).error, /máximo 60/);
  assert.match(validarRol({ nombre: "operador mt" }, roles).error, /Ya existe/);
  assert.match(validarRol({ nombre: "JEFE DE TURNO cór" }, roles).error, /Ya existe/); // la tilde no los distingue
  assert.match(validarRol({ nombre: "Nuevo", descripcion: "d".repeat(201) }, roles).error, /máximo 200/);
  assert.deepEqual(validarRol({ nombre: "  Supervisor   de campo ", descripcion: " apoya  en campo " }, roles), { nombre: "Supervisor de campo", descripcion: "apoya en campo" });
  // Al editar un rol, su propio nombre no cuenta como repetido
  assert.deepEqual(validarRol({ nombre: "Operador MT" }, roles, 3), { nombre: "Operador MT", descripcion: "" });
  assert.match(validarRol({ nombre: "Operador MT" }, roles, 4).error, /Ya existe/);
});

test("siguienteIdRol: el siguiente al mayor, nunca menor que 5", () => {
  assert.equal(siguienteIdRol([]), 5);
  assert.equal(siguienteIdRol([4]), 5);
  assert.equal(siguienteIdRol([1, 2, 3, 4, 5, 9]), 10);
  assert.equal(siguienteIdRol([32767]), null);
});

test("esRolDeSistema: solo los 4 de fábrica", () => {
  for (const id of FABRICA) assert.equal(esRolDeSistema(id), true);
  assert.equal(esRolDeSistema(5), false);
});

test("catálogo dinámico: una casilla «a quién puede dar permisos» por cada rol, con su nombre; los demás permisos no cambian", () => {
  const fijo = catalogoDePermisos();
  assert.deepEqual(fijo.filter((p) => p.grupo === "compartir_con").map((p) => p.clave), ["compartir_con.1", "compartir_con.2", "compartir_con.3", "compartir_con.4"]);
  const dyn = catalogoDePermisos(ROLES5);
  const compartir = dyn.filter((p) => p.grupo === "compartir_con");
  assert.deepEqual(compartir.map((p) => p.clave), ["compartir_con.1", "compartir_con.2", "compartir_con.3", "compartir_con.4", "compartir_con.5"]);
  assert.equal(compartir[4].etiqueta, "Supervisor de campo");
  assert.deepEqual(compartir[4].roles, [], "un rol nuevo no está marcado de fábrica para nadie");
  assert.deepEqual(compartir[2].roles, PERMISOS["compartir_con.3"], "lo de fábrica de los 4 originales se conserva");
  assert.equal(dyn.length, fijo.length + 1);
  // El orden del catálogo se mantiene: las casillas de compartir quedan entre colaboración y administración
  const claves = dyn.map((p) => p.clave);
  assert.ok(claves.indexOf("compartir_con.5") > claves.indexOf("tareas.acceso_total") && claves.indexOf("compartir_con.5") < claves.indexOf("admin.ver"));
});

test("esPermisoConocido: acepta el catálogo y compartir_con de cualquier rol, y nada más", () => {
  assert.ok(esPermisoConocido("registros.ver") && esPermisoConocido("compartir_con.5") && esPermisoConocido("compartir_con.12"));
  assert.ok(!esPermisoConocido("compartir_con.") && !esPermisoConocido("compartir_con.x") && !esPermisoConocido("puede.todo"));
});

test("un rol creado parte sin permisos de fábrica; lo que se le da se guarda y se resuelve", () => {
  assert.equal(permisosPorDefecto(5).size, 0);
  const ajustes = [{ rol_id: 5, permiso: "registros.ver", permitido: true }, { rol_id: 5, permiso: "compartir_con.3", permitido: true }, { rol_id: 5, permiso: "inventado", permitido: true }];
  const p = resolverPermisos(5, ajustes);
  // Un rol anterior a «módulos por rol» (sin filas de módulos) sigue viendo todos los módulos si puede ver registros.
  assert.deepEqual([...p].filter((x) => !x.startsWith("modulo.")).sort(), ["compartir_con.3", "registros.ver"]);
  assert.equal([...p].filter((x) => x.startsWith("modulo.")).length, Object.keys(MODULOS).length);
  assert.ok(puedeDarPermisosA(p, 3) && !puedeDarPermisosA(p, 4));
  assert.deepEqual(Object.keys(matrizEfectiva(ajustes, [1, 2, 3, 4, 5])), ["1", "2", "3", "4", "5"]);
});

test("diferenciasContraFabrica con un rol nuevo: guarda todo lo que tiene; con los de fábrica, solo las diferencias", () => {
  const catalogo = catalogoDePermisos(ROLES5).map((c) => c.clave);
  const matriz = Object.fromEntries([1, 2, 3, 4].map((r) => [r, [...permisosPorDefecto(r)]]));
  matriz[5] = ["registros.ver", "registros.crear", "compartir_con.3"];
  const filas = diferenciasContraFabrica(matriz, [1, 2, 3, 4, 5], catalogo);
  assert.deepEqual(filas.filter((f) => f.rol_id <= 4), [], "los de fábrica sin cambios no guardan nada");
  assert.deepEqual(filas.filter((f) => f.rol_id === 5).map((f) => f.permiso).sort(), ["compartir_con.3", "registros.crear", "registros.ver"]);
  assert.ok(filas.every((f) => f.permitido === true));
  matriz[3] = matriz[3].filter((p) => p !== "registros.finalizar");
  assert.deepEqual(diferenciasContraFabrica(matriz, [1, 2, 3, 4, 5], catalogo).filter((f) => f.rol_id === 3), [{ rol_id: 3, permiso: "registros.finalizar", permitido: false }]);
});

test("validarMatriz con roles dinámicos: exige todos los roles, acepta compartir_con del rol nuevo y rechaza el de uno que no existe", () => {
  const matriz = Object.fromEntries([1, 2, 3, 4].map((r) => [r, [...permisosPorDefecto(r)]]));
  assert.match(validarMatriz(matriz, ROLES5).error, /Supervisor de campo/, "falta el rol 5");
  matriz[5] = ["registros.ver", "compartir_con.5"];
  assert.ok(!validarMatriz(matriz, ROLES5).error);
  matriz[5] = ["registros.ver", "compartir_con.9"];
  assert.match(validarMatriz(matriz, ROLES5).error, /no existe/);
  matriz[5] = ["registros.crear"];
  assert.match(validarMatriz(matriz, ROLES5).error, /Supervisor de campo.*también debe poder ver/);
  matriz[1] = matriz[1].filter((p) => p !== "admin.editar");
  matriz[5] = ["registros.ver"];
  assert.ok(validarMatriz(matriz, ROLES5).matriz[1].includes("admin.editar"), "el rol 1 no pierde la administración");
});

test("eventos en vivo: «acceso total» llega por el permiso, no por el número del rol", () => {
  const conTotal = { cod: 9, rol_id: 5, acceso_total: true };
  const sinTotal = { cod: 8, rol_id: 1, acceso_total: false };
  assert.equal(leCorresponde(conTotal, { accesoTotal: true }), true);
  assert.equal(leCorresponde(sinTotal, { accesoTotal: true }), false);
  assert.equal(leCorresponde(sinTotal, { accesoTotal: true, usuarios: [8] }), true, "o por ser de los nombrados");
  assert.equal(leCorresponde(conTotal, {}), false);
});

test("módulos por rol: de fábrica todos los roles ven todos; se puede quitar uno a un rol y solo a ese", () => {
  const claves = Object.keys(MODULOS);
  for (const r of [1, 2, 3, 4]) assert.equal(modulosPermitidos(resolverPermisos(r)).length, claves.length);
  const ajustes = [{ rol_id: 3, permiso: "modulo.eventos", permitido: false }];
  assert.ok(!modulosPermitidos(resolverPermisos(3, ajustes)).some((m) => m.clave === "eventos"));
  assert.equal(modulosPermitidos(resolverPermisos(3, ajustes)).length, claves.length - 1);
  assert.equal(modulosPermitidos(resolverPermisos(2, ajustes)).length, claves.length, "el otro rol no cambia");
});

test("módulos por rol: un rol nuevo con filas de módulos solo ve los que se le dieron; sin registros.ver no ve ninguno", () => {
  const ajustes = [
    { rol_id: 5, permiso: "registros.ver", permitido: true },
    { rol_id: 5, permiso: "modulo.eventos", permitido: true },
    { rol_id: 6, permiso: "modulo.eventos", permitido: true },
  ];
  assert.deepEqual(modulosPermitidos(resolverPermisos(5, ajustes)).map((m) => m.clave), ["eventos"]);
  assert.deepEqual(modulosPermitidos(resolverPermisos(6, ajustes)), []);
});

test("módulos por rol: aparecen en el catálogo, agrupados, y la matriz los valida", () => {
  const catalogo = catalogoDePermisos(ROLES5);
  const delGrupo = catalogo.filter((c) => c.grupo === "modulos");
  assert.equal(delGrupo.length, Object.keys(MODULOS).length);
  assert.ok(delGrupo.every((c) => c.clave === permisoDeModulo(c.clave.slice(7)) && c.etiqueta));
});
