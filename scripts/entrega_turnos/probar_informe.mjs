// Prueba de integración del Informe diario: contenido del Excel, marcas, histórico y generación al transferir el turno.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo, INSERT/UPDATE en las tablas de los módulos e INSERT en entrega, entrega_detalle,
// informes_diarios y auditoría. Escribe archivos en reportes/entrega_turnos/<base>/ (los borra al terminar).
// Crea y modifica filas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_informe.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import TurnosInformeService from "../../src/services/turnos.informe.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";
import { RAIZ, claveEmpresa } from "../../src/utils/turnosArchivos.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const reg = TurnosRegistrosService.getInstance();
const ent = TurnosEntregasService.getInstance();
const inf = TurnosInformeService.getInstance();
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

const porRol = async (rol, salto = 0) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const otroR1 = await porRol(1, 0) === r1 ? await porRol(1, 1) : await porRol(1, 0);
const r3 = await porRol(3);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const AHORA = new Date("2026-11-20T15:30:00-05:00");
const TAG = Date.now().toString(36).toUpperCase(); // las filas de corridas anteriores no se mezclan con las de esta

const crear = (cod, clave, campos, extra = {}) => reg.crear(S, cod, clave, { campos, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, ...extra }, AHORA);
const F = "2026-11-20T10:00";
const nombreDe = async (cod) => { const u = await uno(`SELECT pnombre, snombre, papellido, sapellido, usuario FROM usu_usuario WHERE cod=${cod}`); return [u.pnombre, u.snombre, u.papellido, u.sapellido].filter(Boolean).join(" ").trim() || u.usuario; };

const hoja = async (buffer) => { const l = new ExcelJS.Workbook(); await l.xlsx.load(buffer); return l.worksheets[0]; };
const celdas = (h) => { const t = []; h.eachRow((f) => { const fila = []; f.values.slice(1).forEach((v) => { if (v !== undefined && v !== null && v !== "") fila.push(v instanceof Date ? v : String(v)); }); fila.forEach((v, i) => { if (i === 0 || v !== fila[i - 1]) t.push(v); }); }); return t; };
const textos = async (buffer) => celdas(await hoja(buffer)).filter((x) => typeof x === "string");

console.log(`Usuarios: rol1=${r1} otroRol1=${otroR1} rol3=${r3}\n`);

const ev1 = await crear(r1, "eventos", { ciudad_evento_id: 1, incidencia: 710001, subestacion: `SUB-EV1-${TAG}`, circuito: "CIR-EV1", elemento: `ELE-EV1-${TAG}`, fechainicio: F, observaciones: "OBS-EV1" });
const ev2 = await crear(r1, "eventos", { ciudad_evento_id: 3, incidencia: 710002, subestacion: `SUB-EV2-${TAG}`, circuito: "CIR-EV2", elemento: `ELE-EV2-${TAG}`, fechainicio: F, observaciones: "OBS-EV2" });
const noInf = await crear(r1, "rtu_perturbadas", { subestacion: `SUB-NO-INFORME-${TAG}`, equipo: `RTU-NI-${TAG}`, fechainicio: F, observaciones: "no va" }, { informediario: false });
const rtu = await crear(r1, "rtu_perturbadas", { subestacion: `SUB-RTU-${TAG}`, equipo: `RTU-OK-${TAG}`, fechainicio: F, observaciones: "OBS-RTU" });
const tr = await crear(r1, "transferencias", { origenregistro: "Bolivar", circuitoa: `CTO-A-${TAG}`, circuitob: `CTO-B-${TAG}`, cargatransferidamva: 12.5, porcentage: 40, fecha_inicio: F, motivo: "OBS-TR" });
const ala = await crear(r1, "alarmas_activas", { subestacion: `SUB-ALA-${TAG}`, elemento: `ELE-ALA-${TAG}`, prioridad: 2, tipo_alarma: 1, fechainicio: F, ciudad_evento_id: 2, observaciones: "OBS-ALA" });
const resuelta = await crear(r1, "hechos_relevantes", { subestacion: `SUB-RESUELTA-${TAG}`, elemento: `ELE-R-${TAG}`, ciudad_evento_id: 1, fechainicio: F, observaciones: "ya resuelta" });
await reg.finalizar(S, r1, "hechos_relevantes", resuelta.id, { turno_id: TARDE, campos: { fechafin: "2026-11-20T12:00" } }, AHORA);
const ajena = await crear(r3, "rtu_perturbadas", { subestacion: `SUB-AJENA-${TAG}`, equipo: `RTU-AJ-${TAG}`, fechainicio: F, observaciones: "de otra persona" });
// «Ajena» = la tiene a cargo otra persona (una abierta que nadie tiene a cargo la puede marcar quien reporta todo lo del turno: ver probar_turno_completo.mjs).
await q(`UPDATE "SphaerAI_turnos_rtu_perturbadas" SET usuariorecibetur_id = ${otroR1} WHERE id = ${ajena.id}`);
const archivos = [];

console.log("Permisos");
await falla("un rol que no decide sobre el informe no puede generarlo (403)", () => inf.generar(S, r3, { zona_id: ZONA }), 403);
await falla("ni verlo en el histórico (403)", () => inf.historico(S, r3), 403);

console.log("\nContenido del Excel");
let buffer;
await caso("se genera un .xlsx con nombre InformeDiario_dd_MM_yyyy_HHmm", async () => {
  const r = await inf.generar(S, r1, { zona_id: ZONA }, AHORA);
  buffer = r.buffer;
  assert.equal(r.nombre, "InformeDiario_20_11_2026_1530.xlsx");
  assert.equal(r.id, null, "descargar no guarda");
  assert.ok(buffer.length > 3000);
});
await caso("lleva el título, la zona, quien entrega y los bloques en el orden del original", async () => {
  const t = await textos(buffer);
  assert.equal(t[0], "INFORME DIARIO DE OPERACIÓN");
  assert.match(t[1], /Zona: CARIBE MAR · Generado: 20\/11\/2026 15:30 · Entrega: /);
  const pos = (x) => t.findIndex((v) => v === x);
  const orden = ["TRANSFERENCIAS DE CARGA", "EVENTOS (SDL - STR)", "RTU PERTURBADAS", "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", "SOBRECARGAS TRANSFORMADORES Y CIRCUITOS", "ACTUACIÓN DE ESQUEMAS", "ALARMAS ACTIVAS MÁS REPRESENTATIVAS", "FALLO EN SISTEMAS CORPORATIVOS", "PERSONAL EN SUBESTACIÓN SIN CONSIGNACIÓN", "HECHOS RELEVANTES STR Y STN", "COORDINACIÓN OMS", "ENTREGA EL TURNO"];
  const posiciones = orden.map(pos);
  assert.ok(posiciones.every((p) => p >= 0), `faltan bloques: ${orden.filter((o) => pos(o) < 0)}`);
  assert.deepEqual([...posiciones].sort((a, b) => a - b), posiciones, "orden");
  assert.equal(t.filter((v) => v === "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES").length, 1);
});
await caso("incluye lo marcado para el informe y deja fuera lo desmarcado, lo resuelto y lo de otras personas", async () => {
  const t = (await textos(buffer)).join("|");
  for (const x of [`SUB-EV1-${TAG}`, `SUB-EV2-${TAG}`, `SUB-RTU-${TAG}`, `CTO-A-${TAG}`, `SUB-ALA-${TAG}`]) assert.ok(t.includes(x), x);
  for (const x of [`SUB-NO-INFORME-${TAG}`, `SUB-RESUELTA-${TAG}`, `SUB-AJENA-${TAG}`]) assert.ok(!t.includes(x), `no debía incluir ${x}`);
});
await caso("eventos: una tabla por región (todas, aunque estén vacías) con la tarea bajo la suya", async () => {
  const h = await hoja(buffer);
  const filas = []; h.eachRow((f, n) => filas.push({ n, a: String(f.getCell(1).value ?? ""), b: String(f.getCell(2).value ?? "") }));
  const titulo = (nombre) => filas.find((f) => f.a === nombre && f.b === nombre);
  for (const r of ["BOLIVAR", "CORDOBA", "SUCRE", "CESAR"]) assert.ok(titulo(r), r);
  const fila = (clave) => filas.find((f) => f.b === clave);
  assert.ok(titulo("BOLIVAR").n < fila(`SUB-EV1-${TAG}`).n && fila(`SUB-EV1-${TAG}`).n < titulo("CORDOBA").n, "EV1 en BOLIVAR");
  assert.ok(titulo("SUCRE").n < fila(`SUB-EV2-${TAG}`).n && fila(`SUB-EV2-${TAG}`).n < titulo("CESAR").n, "EV2 en SUCRE");
});
await caso("transferencias: una tabla por sección con MW, %, estado y motivo", async () => {
  const t = await textos(buffer);
  assert.ok(t.includes("TRANSFERENCIAS BOLIVAR") && t.includes("TRANSFERENCIAS OCCIDENTE"));
  const h = await hoja(buffer);
  let fila; h.eachRow((f) => { if (f.getCell(1).value === `CTO-A-${TAG}`) fila = f; });
  assert.equal(fila.getCell(2).value, 12.5);
  assert.equal(fila.getCell(3).value, 40);
  assert.equal(fila.getCell(4).value, `CTO-B-${TAG}`);
  assert.ok(fila.getCell(5).value instanceof Date);
  assert.equal(fila.getCell(7).value, "VIGENTE");
  assert.equal(fila.getCell(8).value, "OBS-TR");
});
await caso("alarmas: prioridad y tipo salen con el nombre del parámetro, y la región con su nombre", async () => {
  const h = await hoja(buffer);
  let fila; h.eachRow((f) => { if (f.getCell(1).value === `SUB-ALA-${TAG}`) fila = f; });
  assert.equal(fila.getCell(3).value, "Prioridad 02");
  assert.equal(fila.getCell(4).value, "tipo 1 p2");
  assert.equal(fila.getCell(7).value, "CORDOBA");
});
await caso("las fechas son fechas de Excel con la hora local tal cual", async () => {
  const h = await hoja(buffer);
  let fila; h.eachRow((f) => { if (f.getCell(1).value === `SUB-RTU-${TAG}`) fila = f; });
  assert.equal(fila.getCell(3).value.toISOString(), "2026-11-20T10:00:00.000Z");
});
await caso("el pie lleva el nombre de quien entrega", async () => {
  const t = await textos(buffer);
  assert.ok(t.includes(await nombreDe(r1)));
});

console.log("\nMarcas del informe");
await caso("desmarcar una tarea la saca del informe y marcarla la devuelve", async () => {
  await inf.marcar(S, r1, { marcas: [{ modulo: "eventos", id: ev2.id, incluir: false }] });
  assert.ok(!(await textos((await inf.generar(S, r1, { zona_id: ZONA }, AHORA)).buffer)).join("|").includes(`SUB-EV2-${TAG}`));
  assert.equal((await reg.obtener(S, r1, "eventos", ev2.id)).informediario, false);
  await inf.marcar(S, r1, { marcas: [{ modulo: "eventos", id: ev2.id, incluir: true }, { modulo: "rtu_perturbadas", id: noInf.id, incluir: true }] });
  const t = (await textos((await inf.generar(S, r1, { zona_id: ZONA }, AHORA)).buffer)).join("|");
  assert.ok(t.includes(`SUB-EV2-${TAG}`) && t.includes(`SUB-NO-INFORME-${TAG}`));
  await inf.marcar(S, r1, { marcas: [{ modulo: "rtu_perturbadas", id: noInf.id, incluir: false }] });
});
await falla("una tarea de otra persona (409) y no cambia ninguna", async () => {
  await inf.marcar(S, r1, { marcas: [{ modulo: "eventos", id: ev1.id, incluir: false }, { modulo: "rtu_perturbadas", id: ajena.id, incluir: false }] });
}, 409);
await caso("tras ese rechazo la primera sigue marcada", async () => assert.equal((await reg.obtener(S, r1, "eventos", ev1.id)).informediario, true));
await falla("sin cambios (400)", () => inf.marcar(S, r1, { marcas: [] }), 400);
await falla("una marca repetida (400)", () => inf.marcar(S, r1, { marcas: [{ modulo: "eventos", id: ev1.id, incluir: true }, { modulo: "eventos", id: ev1.id, incluir: false }] }), 400, /repetida/);
await falla("un módulo o valor no válido (400)", () => inf.marcar(S, r1, { marcas: [{ modulo: "novedades", id: 1, incluir: true }] }), 400);
await falla("incluir debe ser verdadero o falso (400)", () => inf.marcar(S, r1, { marcas: [{ modulo: "eventos", id: ev1.id, incluir: "si" }] }), 400);
await falla("los demás roles no pueden cambiar las marcas (403)", () => inf.marcar(S, r3, { marcas: [{ modulo: "rtu_perturbadas", id: ajena.id, incluir: false }] }), 403);

console.log("\nGuardado e histórico");
let guardado;
await caso("generar guardando crea el archivo y lo registra", async () => {
  const antes = (await inf.historico(S, r1)).informes.length;
  guardado = await inf.generar(S, r1, { zona_id: ZONA, almacenar: true }, AHORA);
  assert.ok(guardado.id > 0);
  const h = await inf.historico(S, r1);
  assert.equal(h.informes.length, antes + 1);
  assert.equal(h.informes[0].id, guardado.id);
  assert.equal(h.informes[0].nombre, "InformeDiario_20_11_2026_1530.xlsx");
  assert.equal(h.informes[0].fecha.length, 19);
  const ruta = (await uno(`SELECT ruta FROM "SphaerAI_turnos_informes_diarios" WHERE id=${guardado.id}`)).ruta;
  archivos.push(ruta);
  assert.ok(ruta.startsWith(`${claveEmpresa(S)}/informes/${r1}/2026/11/`));
});
await caso("se descarga el mismo archivo desde el histórico", async () => {
  const a = await inf.abrir(S, r1, guardado.id);
  assert.equal(a.nombre, "InformeDiario_20_11_2026_1530.xlsx");
  assert.equal(a.buffer.length, guardado.buffer.length);
});
await falla("otra persona no puede abrir el informe de alguien más (404)", () => inf.abrir(S, otroR1, guardado.id), 404);
await falla("un informe que no existe (404)", () => inf.abrir(S, r1, 99999999), 404);
await falla("un identificador inválido (400)", () => inf.abrir(S, r1, "abc"), 400);

console.log("\nAl transferir el turno");
let transferencia;
await caso("un rol que decide sobre el informe lo genera y guarda al transferir, con las tareas previas a la entrega", async () => {
  transferencia = await ent.transferir(S, r1, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, nota: "relevo", asignaciones: [{ modulo: "rtu_perturbadas", id: rtu.id, destinatario: otroR1 }] }, AHORA);
  assert.ok(transferencia.informe?.id > 0, "informe guardado");
  const a = await inf.abrir(S, r1, transferencia.informe.id);
  const t = await textos(a.buffer);
  assert.ok(t.join("|").includes(`SUB-RTU-${TAG}`), "la tarea transferida sale en el informe");
  assert.ok(t.includes(await nombreDe(otroR1)), "recibe el turno");
  const ruta = (await uno(`SELECT ruta FROM "SphaerAI_turnos_informes_diarios" WHERE id=${transferencia.informe.id}`)).ruta;
  archivos.push(ruta);
});
await caso("un rol que no decide sobre el informe transfiere sin informe", async () => {
  const p2 = await porRol(3, 1);
  const x = await crear(r3, "rtu_perturbadas", { subestacion: `SUB-R3-${TAG}`, equipo: `RTU-R3-${TAG}`, fechainicio: F, observaciones: "r3" });
  const t = await ent.transferir(S, r3, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, asignaciones: [{ modulo: "rtu_perturbadas", id: x.id, destinatario: p2 }] }, AHORA);
  assert.equal(t.informe, null);
});

// Limpieza de los archivos de esta prueba.
for (const ruta of archivos) await fs.rm(`${RAIZ}/${ruta}`, { force: true });

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
