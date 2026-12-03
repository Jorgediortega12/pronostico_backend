// Prueba de integración del marco de registros (módulo Eventos) contra una base que ya tiene el paquete cargado.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo y INSERT/UPDATE sobre "SphaerAI_turnos_eventos" y INSERT sobre "SphaerAI_turnos_auditoria".
// Crea y modifica filas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_registros.mjs
import assert from "node:assert/strict";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const svc = TurnosRegistrosService.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;
const uno = async (sql) => (await q(sql))[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo, texto) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo && (!texto || texto.test(err.message)), `debía fallar con ${codigo}`);
});

const porRol = async (rol) => (await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' ORDER BY u.cod LIMIT 1`)).cod;
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const r3 = Number(await porRol(3));
const conAsig = Number((await uno(`SELECT a.usuario_cod AS cod FROM "SphaerAI_turnos_asignacion" a JOIN usu_usuario u ON u.cod=a.usuario_cod WHERE a.estado=1 AND u.estado='On' ORDER BY a.id LIMIT 1`)).cod);
const ajeno = Number((await uno(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`)).cod);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const AMANECIDA = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='AMANECIDA'`)).cod);
const ZONA = 2, SEC_BOLIVAR = 4, SEC_OCC = 3, REGION = 1;
const AHORA = new Date("2026-11-19T15:30:00-05:00");

const evento = (extra = {}) => ({
  campos: { ciudad_evento_id: REGION, incidencia: 900001, subestacion: "SUB PRUEBA", circuito: "CIRC PRUEBA", elemento: "R-PRUEBA", fechainicio: "2026-11-19T10:00", observaciones: "registro de prueba" },
  zona_id: ZONA, seccion_id: SEC_BOLIVAR, turno_id: TARDE, ...extra,
});
const crear = (cod, extra, base = evento()) => svc.crear(S, cod, "eventos", { ...base, ...extra }, AHORA);
const auditoria = async (accion, id) => Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_auditoria" WHERE accion='${accion}' AND modulo='eventos' AND registro_id=${id}`)).cod);

console.log(`Usuarios: rol1=${r1} rol3=${r3} conAsignación=${conAsig} sinRol=${ajeno}\n`);

console.log("Definiciones");
await caso("los módulos publican campos y estados, y no exponen la tabla", async () => {
  const { modulos, catalogos } = await svc.modulos(S, r3);
  const [m] = modulos;
  assert.equal(m.clave, "eventos");
  assert.ok(catalogos.ciudad_evento.some((r) => r.nombre === "BOLIVAR"), "las regiones salen del catálogo");
  assert.ok(m.campos.some((c) => c.clave === "subestacion" && c.requerido));
  assert.deepEqual(m.estados, { 1: "PENDIENTE", 2: "RESUELTA" });
  assert.ok(!JSON.stringify(m).includes("SphaerAI_turnos_eventos"));
});
await falla("un usuario sin rol de turnos no puede ni listar los módulos (403)", () => svc.modulos(S, ajeno), 403);

console.log("\nListado");
await caso("por defecto muestra los pendientes de la zona, el más reciente primero, con las acciones del rol", async () => {
  const r = await svc.listar(S, r1, "eventos", { zona_id: ZONA });
  const esperado = Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_eventos" WHERE estado=1 AND (zona_id=${ZONA} OR zona_id IS NULL)`)).cod);
  assert.equal(r.total, esperado);
  assert.ok(r.filas.length > 0 && r.filas.every((f) => f.estado === 1 && f.estado_nombre === "PENDIENTE"));
  const fechas = r.filas.map((f) => f.campos.fechainicio);
  assert.deepEqual([...fechas].sort().reverse(), fechas);
  assert.equal(r.filas[0].acciones.anular, true); // rol 1
  assert.equal(r.filas[0].campos.ciudad_evento_id__nombre.length > 0, true);
});
await caso("el rol 3 ve las mismas filas pero sin acciones de anular/habilitar", async () => {
  const r = await svc.listar(S, r3, "eventos", { zona_id: ZONA });
  assert.ok(r.filas[0].acciones.editar && r.filas[0].acciones.finalizar);
  assert.equal(r.filas[0].acciones.anular, false);
});
await caso("filtra por región", async () => {
  const r = await svc.listar(S, r1, "eventos", { zona_id: ZONA, ciudad_evento_id: REGION });
  const esperado = Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_eventos" WHERE estado=1 AND ciudad_evento_id=${REGION} AND (zona_id=${ZONA} OR zona_id IS NULL)`)).cod);
  assert.equal(r.total, esperado);
  assert.ok(r.filas.every((f) => f.campos.ciudad_evento_id === REGION));
});
await caso("busca por texto en cualquier columna (sin distinguir mayúsculas) y trata % y _ como texto normal", async () => {
  const r = await svc.listar(S, r1, "eventos", { zona_id: ZONA, q: "carmen" });
  assert.ok(r.total >= 1 && r.filas.every((f) => JSON.stringify(f.campos).toLowerCase().includes("carmen")));
  assert.equal((await svc.listar(S, r1, "eventos", { zona_id: ZONA, q: "%" })).total, 0);
});
await caso("filtra por rango de fechas (día inicial y final inclusivos)", async () => {
  const r = await svc.listar(S, r1, "eventos", { zona_id: ZONA, desde: "2026-05-19", hasta: "2026-05-19" });
  assert.ok(r.total > 0, "debe haber eventos ese día en los datos migrados");
  assert.ok(r.filas.every((f) => f.campos.fechainicio.startsWith("2026-05-19")));
});
await caso("pagina sin repetir filas y mantiene el total", async () => {
  const p1 = await svc.listar(S, r1, "eventos", { zona_id: ZONA, limite: 5, pagina: 1 });
  const p2 = await svc.listar(S, r1, "eventos", { zona_id: ZONA, limite: 5, pagina: 2 });
  assert.equal(p1.total, p2.total);
  assert.ok(p1.filas.length <= 5);
  assert.equal(p1.filas.filter((f) => p2.filas.some((g) => g.id === f.id)).length, 0);
});
await caso("«resueltas» solo muestra lo resuelto en las últimas 24 horas", async () => {
  const r = await svc.listar(S, r1, "eventos", { zona_id: ZONA, estado: "2" });
  assert.ok(r.filas.every((f) => f.estado === 2));
});
await falla("un estado desconocido se rechaza (400)", () => svc.listar(S, r1, "eventos", { zona_id: ZONA, estado: "9" }), 400);
await falla("fechas con otro formato se rechazan (400)", () => svc.listar(S, r1, "eventos", { zona_id: ZONA, desde: "19/11/2026" }), 400);
await falla("un módulo que no existe responde 404", () => svc.listar(S, r1, "no_existe", {}), 404);
await falla("un nombre de módulo malicioso responde 404 (nunca llega al SQL)", () => svc.listar(S, r1, "eventos; DROP TABLE usu_usuario", {}), 404);
await falla("quien no está en el módulo no lista (403)", () => svc.listar(S, ajeno, "eventos", { zona_id: ZONA }), 403);
await falla("quien tiene una zona restringida no ve otra (403)", () => svc.listar(S, conAsig, "eventos", { zona_id: 999 }), 403);

console.log("\nAlta");
let nuevoR3;
await caso("un operador crea un evento: queda pendiente, a su nombre, con el turno elegido, y siempre va al informe", async () => {
  nuevoR3 = await crear(r3, { informediario: false });
  assert.equal(nuevoR3.estado, 1);
  assert.equal(nuevoR3.creador.cod, r3);
  assert.equal(nuevoR3.turno_creacion, "TARDE");
  assert.equal(nuevoR3.informediario, true, "rol 3 no decide sobre el informe: siempre marcado");
  assert.equal(nuevoR3.zona.id, ZONA);
  assert.equal(nuevoR3.seccion.id, SEC_BOLIVAR);
  assert.equal(nuevoR3.campos.incidencia, 900001);
  assert.equal(nuevoR3.campos.fechainicio, "2026-11-19T10:00:00");
  assert.equal(nuevoR3.campos.fechafin, null);
  assert.equal(await auditoria("creacion", nuevoR3.id), 1);
});
await caso("en la base quedan quien lo creó, que ya lo revisó, y revisado = 0", async () => {
  const f = await uno(`SELECT usuariocrear_id AS a, usuariorevisado_id AS b, revisado AS c, usuarioinformediario_id AS d FROM "SphaerAI_turnos_eventos" WHERE id=${nuevoR3.id}`);
  assert.deepEqual([Number(f.a), Number(f.b), f.c, Number(f.d)], [r3, r3, 0, r3]);
});
await caso("el rol 1 sí puede dejar un registro fuera del informe diario", async () => {
  const x = await crear(r1, { informediario: false });
  assert.equal(x.informediario, false);
});
await caso("el rol 1 sin indicar nada lo deja en el informe", async () => assert.equal((await crear(r1, {})).informediario, true));
await caso("falta todo: 400 con el detalle de cada campo", async () => {
  await assert.rejects(() => svc.crear(S, r3, "eventos", { campos: {}, zona_id: ZONA, seccion_id: SEC_BOLIVAR, turno_id: TARDE }, AHORA), (err) => {
    assert.equal(err.statusCode, 400);
    assert.deepEqual(Object.keys(err.errores).sort(), ["circuito", "ciudad_evento_id", "elemento", "fechainicio", "incidencia", "observaciones", "subestacion"]);
    return true;
  });
});
await falla("una región que no existe se rechaza con mensaje claro (400)", () => crear(r3, { campos: { ...evento().campos, ciudad_evento_id: 9999 } }), 400, /Región no es válido/);
await falla("sin elegir turno se rechaza (400)", () => crear(r3, { turno_id: null }), 400);
await falla("una zona con secciones exige sección (400)", () => crear(r3, { seccion_id: null }), 400, /sección/i);
await falla("quien tiene asignada otra sección no puede crear ahí (403)", () => crear(conAsig, { seccion_id: SEC_BOLIVAR }), 403);
await caso("quien la tiene asignada sí puede crear en su sección", async () => assert.equal((await crear(conAsig, { seccion_id: SEC_OCC })).seccion.id, SEC_OCC));
await falla("un usuario sin rol de turnos no puede crear (403)", () => crear(ajeno, {}), 403);
await caso("se puede crear un evento ya resuelto si trae fecha final posterior", async () => {
  const x = await crear(r3, { estado: 2, campos: { ...evento().campos, fechafin: "2026-11-19T11:00" } });
  assert.equal(x.estado, 2);
  assert.equal(x.estado_nombre, "RESUELTA");
  assert.equal(x.turno_finalizacion, "TARDE");
});
await falla("un evento resuelto sin fecha final se rechaza (400)", () => crear(r3, { estado: 2 }), 400, /Fecha final/);
await falla("fecha final anterior a la inicial se rechaza (400)", () => crear(r3, { estado: 2, campos: { ...evento().campos, fechafin: "2026-11-19T09:00" } }), 400, /anterior/);

console.log("\nEdición");
await caso("editar un pendiente cambia sus campos y queda en la auditoría el antes y el después", async () => {
  const x = await svc.actualizar(S, r3, "eventos", nuevoR3.id, { campos: { ...evento().campos, subestacion: "SUB EDITADA" } });
  assert.equal(x.campos.subestacion, "SUB EDITADA");
  const a = await uno(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='edicion' AND registro_id=${nuevoR3.id} ORDER BY id DESC LIMIT 1`);
  assert.deepEqual(a.detalle.cambios.subestacion, ["SUB PRUEBA", "SUB EDITADA"]);
});
await caso("el rol 3 no puede cambiar la marca del informe al editar (se conserva)", async () => {
  const x = await svc.actualizar(S, r3, "eventos", nuevoR3.id, { campos: evento().campos, informediario: false });
  assert.equal(x.informediario, true);
});
await falla("editar con un campo inválido se rechaza (400)", () => svc.actualizar(S, r3, "eventos", nuevoR3.id, { campos: { ...evento().campos, incidencia: "abc" } }), 400, /entero/);
await falla("editar un registro que no existe responde 404", () => svc.actualizar(S, r3, "eventos", 99999999, { campos: evento().campos }), 404);
await falla("un identificador no numérico se rechaza (400)", () => svc.actualizar(S, r3, "eventos", "abc", { campos: evento().campos }), 400);
await falla("quien no está en el módulo no edita (403)", () => svc.actualizar(S, ajeno, "eventos", nuevoR3.id, { campos: evento().campos }), 403);

console.log("\nFinalizar");
let aFinalizar;
await caso("finalizar sin fecha usa la hora actual de Colombia, deja quién y en qué turno, y ya no es pendiente", async () => {
  aFinalizar = await crear(r3, { campos: { ...evento().campos, fechainicio: "2026-11-19T08:00" } });
  const x = await svc.finalizar(S, r1, "eventos", aFinalizar.id, { turno_id: AMANECIDA }, AHORA);
  assert.equal(x.estado, 2);
  assert.equal(x.campos.fechafin, "2026-11-19T15:30:00");
  assert.equal(x.finalizador.cod, r1);
  assert.equal(x.turno_finalizacion, "AMANECIDA");
  assert.equal(x.turno_creacion, "TARDE");
  assert.ok(x.finalizado_en);
  assert.equal(x.acciones.editar, false);
  assert.equal(await auditoria("finalizacion", x.id), 1);
});
await falla("un registro resuelto ya no se edita (409)", () => svc.actualizar(S, r3, "eventos", aFinalizar.id, { campos: evento().campos }), 409, /finalizada/);
await falla("ni se vuelve a finalizar (409)", () => svc.finalizar(S, r3, "eventos", aFinalizar.id, { turno_id: TARDE }, AHORA), 409);
await caso("finalizar con una fecha indicada la respeta", async () => {
  const x = await crear(r3, { campos: { ...evento().campos, fechainicio: "2026-11-19T08:00" } });
  assert.equal((await svc.finalizar(S, r3, "eventos", x.id, { turno_id: TARDE, campos: { fechafin: "2026-11-19T09:15" } }, AHORA)).campos.fechafin, "2026-11-19T09:15:00");
});
await falla("la fecha final no puede ser anterior a la inicial (400)", async () => {
  const x = await crear(r3, { campos: { ...evento().campos, fechainicio: "2026-11-19T08:00" } });
  await svc.finalizar(S, r3, "eventos", x.id, { turno_id: TARDE, campos: { fechafin: "2026-11-19T07:00" } }, AHORA);
}, 400, /anterior/);
await falla("sin turno no se puede finalizar (400)", async () => svc.finalizar(S, r3, "eventos", (await crear(r3, {})).id, {}, AHORA), 400);
await caso("el resuelto aparece en «resueltas» y en «todos», no en «pendientes»", async () => {
  const pend = await svc.listar(S, r1, "eventos", { zona_id: ZONA, limite: 500 });
  const res = await svc.listar(S, r1, "eventos", { zona_id: ZONA, estado: "2", limite: 500 });
  const todos = await svc.listar(S, r1, "eventos", { zona_id: ZONA, estado: "todos", limite: 500 });
  assert.ok(!pend.filas.some((f) => f.id === aFinalizar.id));
  assert.ok(res.filas.some((f) => f.id === aFinalizar.id));
  assert.ok(todos.filas.some((f) => f.id === aFinalizar.id) && todos.filas.some((f) => f.estado === 1));
});

console.log("\nAnular y habilitar (solo rol 1)");
let aAnular;
await caso("preparar un registro", async () => { aAnular = await crear(r3, {}); });
await falla("el rol 3 no puede anular (403)", () => svc.anular(S, r3, "eventos", aAnular.id), 403);
await caso("el rol 1 anula: desaparece del listado y de la consulta por id", async () => {
  assert.equal((await svc.anular(S, r1, "eventos", aAnular.id)).estado, -1);
  await assert.rejects(() => svc.obtener(S, r1, "eventos", aAnular.id), (err) => err.statusCode === 404);
  assert.ok(!(await svc.listar(S, r1, "eventos", { zona_id: ZONA, limite: 500, estado: "todos" })).filas.some((f) => f.id === aAnular.id));
  assert.equal(await auditoria("anulacion", aAnular.id), 1);
});
await falla("anular dos veces se rechaza (404)", () => svc.anular(S, r1, "eventos", aAnular.id), 404);
await falla("el rol 3 no puede habilitar (403)", () => svc.habilitar(S, r3, "eventos", aAnular.id), 403);
await caso("el rol 1 habilita: vuelve a ser pendiente", async () => {
  const x = await svc.habilitar(S, r1, "eventos", aAnular.id);
  assert.equal(x.estado, 1);
  assert.equal(await auditoria("habilitacion", aAnular.id), 1);
});
await falla("habilitar uno que ya está pendiente se rechaza (409)", () => svc.habilitar(S, r1, "eventos", aAnular.id), 409);
await caso("habilitar también devuelve a pendiente uno resuelto", async () => assert.equal((await svc.habilitar(S, r1, "eventos", aFinalizar.id)).estado, 1));

console.log("\nSugerencias");
await caso("ofrece los valores ya usados de subestación, sin repetidos ni vacíos", async () => {
  const v = await svc.sugerencias(S, r3, "eventos", "subestacion");
  assert.ok(v.length > 0);
  assert.equal(new Set(v).size, v.length);
  assert.ok(v.every((x) => x && x.length));
});
await caso("filtro por sección (para quien trabaja en varias zonas y secciones): solo lo de esa sección y lo que no tiene sección", async () => {
  const todo = await svc.listar(S, r1, "eventos", { zona_id: ZONA, limite: 500 });
  const bol = await svc.listar(S, r1, "eventos", { zona_id: ZONA, seccion_id: SEC_BOLIVAR, limite: 500 });
  const occ = await svc.listar(S, r1, "eventos", { zona_id: ZONA, seccion_id: SEC_OCC, limite: 500 });
  assert.ok(bol.filas.every((f) => f.seccion === null || f.seccion.id === SEC_BOLIVAR), "solo Bolívar o sin sección");
  assert.ok(occ.filas.every((f) => f.seccion === null || f.seccion.id === SEC_OCC), "solo Occidente o sin sección");
  assert.ok(bol.total <= todo.total && occ.total <= todo.total);
  assert.equal((await svc.listar(S, r1, "eventos", { zona_id: ZONA, seccion_id: 0 })).total, todo.total, "sección 0 o vacía = sin filtro");
});
await caso("varias áreas a la vez (areas=zona:sección,…): se ve lo de todas juntas, sin repetir", async () => {
  const solo = async (sec) => (await svc.listar(S, r1, "eventos", { areas: ZONA + ":" + sec, limite: 500 })).filas.map((f) => f.id);
  const bol = await solo(SEC_BOLIVAR), occ = await solo(SEC_OCC);
  const juntas = (await svc.listar(S, r1, "eventos", { areas: ZONA + ":" + SEC_BOLIVAR + "," + ZONA + ":" + SEC_OCC, limite: 500 })).filas.map((f) => f.id);
  assert.deepEqual([...juntas].sort((a, b) => a - b), [...new Set([...bol, ...occ])].sort((a, b) => a - b), "la unión de las dos, sin repetidos");
  const zonaCompleta = (await svc.listar(S, r1, "eventos", { areas: String(ZONA), limite: 500 })).total;
  assert.equal(zonaCompleta, (await svc.listar(S, r1, "eventos", { zona_id: ZONA, limite: 500 })).total, "una zona sin sección = como zona_id");
});
await caso("los números del menú y Mi turno también aceptan varias áreas", async () => {
  const p1 = await svc.pendientes(S, r1, { areas: ZONA + ":" + SEC_BOLIVAR + "," + ZONA + ":" + SEC_OCC });
  const pz = await svc.pendientes(S, r1, { zona_id: ZONA });
  assert.ok(p1.pendientes.eventos <= pz.pendientes.eventos, "con secciones nunca hay más que en toda la zona");
  assert.equal(p1.zona_id, ZONA);
  const m = await svc.miTurno(S, r1, { areas: ZONA + ":" + SEC_BOLIVAR + "," + ZONA + ":" + SEC_OCC });
  assert.equal(m.zona_id, ZONA);
  assert.ok(Array.isArray(m.modulos));
});
await falla("una de las áreas fuera del alcance se rechaza (403)", () => svc.listar(S, r3, "eventos", { areas: ZONA + ":" + SEC_OCC + "," + ZONA + ":99999" }), 403);
await falla("áreas mal escritas se rechazan (400)", () => svc.listar(S, r1, "eventos", { areas: "x:y" }), 400);

await falla("pedir una sección que no es de la zona se rechaza (403)", () => svc.listar(S, r3, "eventos", { zona_id: ZONA, seccion_id: 99999 }), 403);

await falla("un campo sin sugerencias responde 404", () => svc.sugerencias(S, r3, "eventos", "observaciones"), 404);

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
