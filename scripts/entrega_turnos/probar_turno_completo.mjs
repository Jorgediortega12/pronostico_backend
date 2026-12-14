// Prueba de integración de «todo lo del turno» y la constancia: informe diario, transferencia y cambios de permisos de una tarea.
//   · turno.reportar_todo: el informe y la transferencia incluyen lo abierto que creó otra persona y nadie tiene a cargo.
//   · turno.constancia: lo finalizado en el turno va solo como constancia (informe con fondo verde claro; detalle de la entrega, sin tocar la tarea).
//   · Cambiar el nivel de permisos de alguien en una tarea queda en el historial (antes → después) y le llega un aviso.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Crea y modifica filas de prueba: usar solo en una base de pruebas. Escribe archivos en reportes/entrega_turnos/<base>/ (los borra al terminar).
// Uso: node scripts/entrega_turnos/probar_turno_completo.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import TurnosInformeService from "../../src/services/turnos.informe.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";
import { RAIZ, claveEmpresa } from "../../src/utils/turnosArchivos.js";
import { FONDO_CONSTANCIA } from "../../src/utils/turnosInformeExcel.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const reg = TurnosRegistrosService.getInstance();
const ent = TurnosEntregasService.getInstance();
const inf = TurnosInformeService.getInstance();
const col = TurnosColaboracionService.getInstance();
const q = async (sql, p = []) => (await createConectionPG(S).query(sql, p)).rows;
const uno = async (sql, p) => (await q(sql, p))[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo, texto) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo && (!texto || texto.test(err.message)), `debía fallar con ${codigo}`);
});

const porRol = async (rol, salto = 0) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod); // rol 1: quien reporta
const otroR1 = (await porRol(1, 0)) === r1 ? await porRol(1, 1) : await porRol(1, 0); // recibe el turno
const r3 = await porRol(3); // operador: crea tareas ajenas
const r3b = await porRol(3, 1);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const AHORA = new Date();
const TAG = Date.now().toString(36).toUpperCase();
const INICIO_TURNO = new Date(AHORA.getTime() - 4 * 3600 * 1000).toISOString();
const F = "2026-12-04T10:00";

const crear = (cod, clave, campos, extra = {}) => reg.crear(S, cod, clave, { campos, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, ...extra }, AHORA);
const hoja = async (buffer) => { const l = new ExcelJS.Workbook(); await l.xlsx.load(buffer); return l.worksheets[0]; };
const filaCon = (h, texto) => { let r = null; h.eachRow((f) => { f.eachCell((c) => { if (typeof c.value === "string" && c.value.includes(texto)) r = f; }); }); return r; };
const idsDe = (resp, clave) => (resp.modulos.find((m) => m.clave === clave)?.filas ?? []).map((f) => f.id);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const archivos = [];

console.log(`Usuarios: rol1=${r1} otroRol1=${otroR1} operador=${r3} operador2=${r3b}\n`);

// Datos: una tarea mía, una abierta de un operador (otra persona), una de un operador ya recibida por otra persona, una restringida de otra persona
// y una finalizada por un operador en el turno.
const mia = await crear(r1, "rtu_perturbadas", { subestacion: `SUB-MIA-${TAG}`, equipo: `RTU-MIA-${TAG}`, fechainicio: F, observaciones: "mía" });
const deOtra = await crear(r3, "rtu_perturbadas", { subestacion: `SUB-DEOTRA-${TAG}`, equipo: `RTU-DO-${TAG}`, fechainicio: F, observaciones: "la creó un operador" });
const enOtras = await crear(r3, "rtu_perturbadas", { subestacion: `SUB-ENOTRAS-${TAG}`, equipo: `RTU-EO-${TAG}`, fechainicio: F, observaciones: "ya la tiene otra persona" });
await q(`UPDATE "SphaerAI_turnos_rtu_perturbadas" SET usuariorecibetur_id = $1 WHERE id = $2`, [otroR1, enOtras.id]);
// Una abierta de un operador que ya estaba pendiente ANTES de que empezara el turno: es historia de la zona, no lo hecho en este turno.
const vieja = await crear(r3, "rtu_perturbadas", { subestacion: `SUB-VIEJA-${TAG}`, equipo: `RTU-VI-${TAG}`, fechainicio: F, observaciones: "pendiente desde antes del turno" });
await q(`UPDATE "SphaerAI_turnos_rtu_perturbadas" SET fechacrearinicial = now() - interval '10 hours' WHERE id = $1`, [vieja.id]);
const restringida = await crear(otroR1, "rtu_perturbadas", { subestacion: `SUB-RESTRINGIDA-${TAG}`, equipo: `RTU-RE-${TAG}`, fechainicio: F, observaciones: "restringida" });
await col.accesoGuardar(S, otroR1, "rtu_perturbadas", restringida.id, { restringida: true, concesiones: [] });
const fin = await crear(r3, "hechos_relevantes", { subestacion: `SUB-FIN-${TAG}`, elemento: `ELE-FIN-${TAG}`, ciudad_evento_id: 1, fechainicio: F, observaciones: "finalizada en el turno" });
await reg.finalizar(S, r3, "hechos_relevantes", fin.id, { turno_id: TARDE, campos: { fechafin: "2026-12-04T11:00" } }, AHORA);
const finVieja = await crear(r3, "hechos_relevantes", { subestacion: `SUB-FINVIEJA-${TAG}`, elemento: `ELE-FV-${TAG}`, ciudad_evento_id: 1, fechainicio: F, observaciones: "finalizada antes del turno" });
await reg.finalizar(S, r3, "hechos_relevantes", finVieja.id, { turno_id: TARDE, campos: { fechafin: "2026-12-04T12:00" } }, AHORA);
await q(`UPDATE "SphaerAI_turnos_hechos_relevantes" SET fechacrearfin = now() - interval '10 hours' WHERE id = $1`, [finVieja.id]);

console.log("Permisos");
await falla("un operador no puede pedir lo del turno (403)", () => reg.miTurno(S, r3, { zona_id: ZONA, todas: "1" }), 403);
await falla("ni la constancia (403)", () => reg.miTurno(S, r3, { zona_id: ZONA, constancia: "1" }), 403);
await falla("ni generar un informe con eso (403)", () => inf.generar(S, r3, { zona_id: ZONA, todas: true }), 403);

console.log("\nMi turno con lo del turno");
await caso("sin pedirlo, solo lo mío (como siempre)", async () => {
  const r = await reg.miTurno(S, r1, { zona_id: ZONA });
  assert.ok(idsDe(r, "rtu_perturbadas").includes(mia.id));
  assert.ok(!idsDe(r, "rtu_perturbadas").includes(deOtra.id), "no debe traer lo de otra persona");
  assert.equal(r.resumen.constancias, 0);
});
await caso("con «todas»: suma lo abierto que creó otra persona (marcado), no lo que ya tiene otra persona ni lo restringido", async () => {
  const r = await reg.miTurno(S, r1, { zona_id: ZONA, todas: "1", desde: INICIO_TURNO });
  const ids = idsDe(r, "rtu_perturbadas");
  assert.ok(ids.includes(mia.id) && ids.includes(deOtra.id));
  assert.ok(!ids.includes(enOtras.id), "ya la tiene otra persona");
  assert.ok(!ids.includes(vieja.id), "lo que ya estaba pendiente antes del turno no es de este turno");
  assert.ok(!ids.includes(restringida.id), "una restringida de otra persona no entra por esta vía");
  const filas = r.modulos.find((m) => m.clave === "rtu_perturbadas").filas;
  assert.equal(filas.find((f) => f.id === deOtra.id).de_otra_persona, true);
  assert.equal(filas.find((f) => f.id === mia.id).de_otra_persona, false);
});
await caso("con «constancia»: suma lo finalizado desde el inicio del turno, marcado, y no cuenta como pendiente", async () => {
  const r = await reg.miTurno(S, r1, { zona_id: ZONA, constancia: "1", desde: INICIO_TURNO });
  const g = r.modulos.find((m) => m.clave === "hechos_relevantes");
  assert.ok(g.filas.some((f) => f.id === fin.id && f.constancia === true));
  assert.ok(!g.filas.some((f) => f.id === finVieja.id), "lo finalizado antes del turno no entra");
  assert.ok(r.resumen.constancias >= 1);
  assert.equal(g.pendientes, g.filas.filter((f) => !f.constancia).length);
});

console.log("\nInforme diario");
await caso("marcar para el informe lo de otra persona solo con el permiso; lo restringido y lo que ya tiene otra persona, no", async () => {
  await inf.marcar(S, r1, { marcas: [{ modulo: "rtu_perturbadas", id: deOtra.id, incluir: true }] });
  await assert.rejects(() => inf.marcar(S, r1, { marcas: [{ modulo: "rtu_perturbadas", id: enOtras.id, incluir: true }] }), (er) => er.statusCode === 409);
  await assert.rejects(() => inf.marcar(S, r1, { marcas: [{ modulo: "rtu_perturbadas", id: vieja.id, incluir: true }], desde: INICIO_TURNO }), (er) => er.statusCode === 409);
  await assert.rejects(() => inf.marcar(S, r1, { marcas: [{ modulo: "rtu_perturbadas", id: restringida.id, incluir: true }] }), (er) => er.statusCode === 409);
  await assert.rejects(() => inf.marcar(S, r3, { marcas: [{ modulo: "rtu_perturbadas", id: deOtra.id, incluir: true }] }), (er) => er.statusCode === 403);
});
await caso("sin «todas» el Excel no trae lo de otra persona; con «todas» sí", async () => {
  const sin = await hoja((await inf.generar(S, r1, { zona_id: ZONA }, AHORA)).buffer);
  assert.equal(filaCon(sin, `SUB-DEOTRA-${TAG}`), null);
  const con = await hoja((await inf.generar(S, r1, { zona_id: ZONA, todas: true, desde: INICIO_TURNO }, AHORA)).buffer);
  assert.ok(filaCon(con, `SUB-DEOTRA-${TAG}`));
  assert.equal(filaCon(con, `SUB-ENOTRAS-${TAG}`), null);
});
await caso("con constancia, lo finalizado sale con fondo verde claro y hay leyenda; lo pendiente no", async () => {
  const h = await hoja((await inf.generar(S, r1, { zona_id: ZONA, todas: true, constancia: true, desde: INICIO_TURNO }, AHORA)).buffer);
  const fFin = filaCon(h, `SUB-FIN-${TAG}`);
  assert.ok(fFin, "la finalizada debe estar");
  assert.equal(fFin.getCell(1).fill?.fgColor?.argb, FONDO_CONSTANCIA);
  assert.equal(filaCon(h, `SUB-DEOTRA-${TAG}`).getCell(1).fill?.fgColor?.argb, undefined);
  assert.equal(filaCon(h, `SUB-FINVIEJA-${TAG}`), null);
  assert.ok(filaCon(h, "fondo verde claro"), "leyenda");
  const sinConst = await hoja((await inf.generar(S, r1, { zona_id: ZONA, todas: true, desde: INICIO_TURNO }, AHORA)).buffer);
  assert.equal(filaCon(sinConst, `SUB-FIN-${TAG}`), null);
  assert.equal(filaCon(sinConst, "fondo verde claro"), null);
});

console.log("\nTransferencia");
await falla("un operador no puede transferir pidiendo lo del turno (403)", () => ent.transferir(S, r3, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, todas: true, asignaciones: [{ modulo: "rtu_perturbadas", id: deOtra.id, destinatario: r3b }] }, AHORA), 403);
await falla("sin «todas», lo que creó otra persona no se puede transferir (409)", () => ent.transferir(S, r1, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, asignaciones: [{ modulo: "rtu_perturbadas", id: deOtra.id, destinatario: otroR1 }] }, AHORA), 409);
// Un jefe de turno (rol 2) no puede colar con «todas» una tarea restringida de otra persona: esas se transfieren solo con su propio permiso.
// (El Responsable COR sí puede por «tareas.transferir_ajenas»; eso ya existía.)
const j2 = await porRol(2, 0);
const j2b = await porRol(2, 1);
await falla("ni lo restringido de otra persona, aun con «todas», si quien reporta es jefe de turno (409)", () => ent.transferir(S, j2, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, todas: true, asignaciones: [{ modulo: "rtu_perturbadas", id: restringida.id, destinatario: j2b }] }, AHORA), 409);
await falla("ni lo que ya estaba pendiente antes de que empezara el turno (409)", () => ent.transferir(S, r1, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, todas: true, desde: INICIO_TURNO, asignaciones: [{ modulo: "rtu_perturbadas", id: vieja.id, destinatario: otroR1 }] }, AHORA), 409);
await falla("ni lo que ya tiene a cargo otra persona (409)", () => ent.transferir(S, r1, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, todas: true, asignaciones: [{ modulo: "rtu_perturbadas", id: enOtras.id, destinatario: otroR1 }] }, AHORA), 409);
await caso("con «todas» y constancia: se transfiere lo de otra persona y lo finalizado queda como constancia sin tocarlo", async () => {
  const antes = await uno(`SELECT estado, usuariorecibetur_id, entrega_id FROM "SphaerAI_turnos_hechos_relevantes" WHERE id = $1`, [fin.id]);
  const r = await ent.transferir(S, r1, {
    zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, todas: true, constancia: true, desde: INICIO_TURNO,
    asignaciones: [{ modulo: "rtu_perturbadas", id: mia.id, destinatario: otroR1 }, { modulo: "rtu_perturbadas", id: deOtra.id, destinatario: otroR1 }],
  }, AHORA);
  if (r.informe) archivos.push(r.informe);
  assert.equal(r.total, 2);
  assert.ok(r.constancias >= 1);
  const t = await uno(`SELECT usuariorecibetur_id, usuarioentregatur_id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE id = $1`, [deOtra.id]);
  assert.equal(Number(t.usuariorecibetur_id), otroR1);
  assert.equal(Number(t.usuarioentregatur_id), r1);
  const despues = await uno(`SELECT estado, usuariorecibetur_id, entrega_id FROM "SphaerAI_turnos_hechos_relevantes" WHERE id = $1`, [fin.id]);
  assert.deepEqual(despues, antes, "la finalizada no cambia de estado, responsable ni entrega");
  const det = await q(`SELECT modulo, registro_id FROM "SphaerAI_turnos_entrega_detalle" WHERE entrega_id = $1 AND modulo = 'hechos_relevantes'`, [r.entregas[0].id]);
  assert.ok(det.some((d) => Number(d.registro_id) === fin.id), "el detalle de la entrega trae la constancia");
  assert.ok(!det.some((d) => Number(d.registro_id) === finVieja.id));
  const aud = await uno(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion = 'transferencia' AND entrega_id = $1`, [r.entregas[0].id]);
  assert.ok(aud.detalle.constancias.some((c) => c.id === fin.id && c.modulo === "hechos_relevantes"));
});
await caso("el historial de la finalizada dice que quedó como constancia y el de la transferida, que se transfirió", async () => {
  const h1 = await col.historial(S, r1, "hechos_relevantes", fin.id);
  assert.ok(h1.eventos.some((ev) => ev.etiqueta === "Quedó como constancia en la entrega del turno"));
  const h2 = await col.historial(S, r1, "rtu_perturbadas", deOtra.id);
  assert.ok(h2.eventos.some((ev) => ev.etiqueta === "Transfirió la tarea"));
});

console.log("\nCambiar permisos de una tarea ya creada");
const tarea = await crear(r1, "eventos", { ciudad_evento_id: 1, incidencia: 720001, subestacion: `SUB-PERM-${TAG}`, circuito: "C", elemento: `ELE-PERM-${TAG}`, fechainicio: F, observaciones: "permisos" });
const avisosDe = async (cod) => q(`SELECT texto FROM "SphaerAI_turnos_aviso" WHERE usuario_cod = $1 AND registro_id = $2 ORDER BY id`, [cod, tarea.id]);
await caso("dar permisos de solo lectura, subirlos a colaborador y quitarlos: historial antes → después y un aviso en cada paso", async () => {
  await col.accesoGuardar(S, r1, "eventos", tarea.id, { restringida: true, concesiones: [{ tipo: "persona", id: r3, plantilla: "solo_lectura" }] });
  await esperar(600);
  await col.accesoGuardar(S, r1, "eventos", tarea.id, { restringida: true, concesiones: [{ tipo: "persona", id: r3, plantilla: "colaborador" }] });
  await esperar(600);
  await col.accesoGuardar(S, r1, "eventos", tarea.id, { restringida: true, concesiones: [] });
  await esperar(600);
  const h = await col.historial(S, r1, "eventos", tarea.id);
  const permisos = h.eventos.filter((ev) => ev.accion === "permisos").map((ev) => ev.cambios.map((c) => `${c.antes} → ${c.despues}`));
  assert.deepEqual(permisos.reverse().slice(-3).map((x) => x[0]), ["Sin acceso → Solo lectura", "Solo lectura → Colaborador", "Colaborador → Sin acceso"].map((x) => x));
  const avisos = (await avisosDe(r3)).map((a) => a.texto);
  assert.ok(avisos.some((t) => /te compartió/.test(t)), `aviso de compartida: ${avisos}`);
  assert.ok(avisos.some((t) => /cambió tus permisos.*Colaborador/.test(t)), `aviso de cambio de nivel: ${avisos}`);
  assert.ok(avisos.some((t) => /te quitó el acceso/.test(t)), `aviso de acceso quitado: ${avisos}`);
});
await caso("equipo: los integrantes elegibles vienen en la lista de candidatos para dar un permiso a cada uno", async () => {
  const eq = await col.equipoCrear(S, r1, { nombre: `Equipo prueba ${TAG}`, miembros: [r3, r3b] });
  const nuevo = eq.equipos.find((x) => x.nombre === `Equipo prueba ${TAG}`);
  const acc = await col.acceso(S, r1, "eventos", tarea.id);
  const c = acc.candidatos.equipos.find((x) => x.id === nuevo.id);
  assert.ok(c, "el equipo es candidato");
  assert.deepEqual(c.integrantes.map((i) => i.cod).sort(), [r3, r3b].sort());
  await col.equipoEliminar(S, r1, nuevo.id);
});

// Las tareas que dejé restringidas vuelven a quedar abiertas: una restringida sin permisos oculta la tarea de los conteos de los demás.
await col.accesoGuardar(S, otroR1, "rtu_perturbadas", restringida.id, { restringida: false, concesiones: [] }).catch(() => {});
await col.accesoGuardar(S, r1, "eventos", tarea.id, { restringida: false, concesiones: [] }).catch(() => {});

// Limpieza de los archivos que dejó la transferencia
for (const a of archivos) {
  const fila = await uno(`SELECT ruta FROM "SphaerAI_turnos_informes_diarios" WHERE id = $1`, [a.id]);
  if (fila) await fs.rm(`${RAIZ}/${fila.ruta}`, { force: true });
}
await fs.rm(`${RAIZ}/${claveEmpresa(S)}`, { recursive: true, force: true }).catch(() => {});
console.log(`\n${ok} comprobaciones correctas.`);
process.exit(process.exitCode ?? 0);
