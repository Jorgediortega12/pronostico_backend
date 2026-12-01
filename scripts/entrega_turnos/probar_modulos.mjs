// Prueba de integración de los 9 módulos de registro restantes (todos menos Eventos) contra una base que ya tiene el paquete cargado.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo y INSERT/UPDATE sobre las tablas de esos módulos y INSERT sobre "SphaerAI_turnos_auditoria".
// Crea y modifica filas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_modulos.mjs
import assert from "node:assert/strict";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import { MODULOS } from "../../src/utils/turnosModulos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const svc = TurnosRegistrosService.getInstance();
const uno = async (sql) => (await createConectionPG(S).query(sql)).rows[0];

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo, texto) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo && (!texto || texto.test(err.message)), `debía fallar con ${codigo}`);
});

const porRol = async (rol) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' ORDER BY u.cod LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const r3 = await porRol(3);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4, REGION = 1;
const AHORA = new Date("2026-11-20T15:30:00-05:00");

const INI = "2026-11-20T10:00";
const FIN = "2026-11-20T12:30";
const comunes = { observaciones: "registro de prueba" };
// Un registro válido de cada módulo.
const MUESTRAS = {
  transferencias: { origenregistro: "Bolivar", circuitoa: "CTO A", circuitob: "CTO B", cargatransferidamva: "12.5", porcentage: 40, fecha_inicio: INI, motivo: "registro de prueba: traslado de carga" },
  rtu_perturbadas: { subestacion: "SUB RTU", equipo: "RTU-1", fechainicio: INI, ...comunes },
  sobrecargas: { subestacion: "SUB SOB", elemento: "TR-1", fechainicio: INI, limite_actual: 120, limite_referencia: 100, ciudad_evento_id: REGION, ...comunes },
  actuaciones: { elemento: "CTO 5", carga: 30, mw: 12, etapa: "ETAPA 2", fechainicio: INI, ciudad_evento_id: REGION, ...comunes },
  alarmas_activas: { subestacion: "SUB ALA", elemento: "INT-9", prioridad: 2, tipo_alarma: 1, fechainicio: INI, ciudad_evento_id: REGION, ...comunes },
  fallos_sistemas: { tipo_programa: "OMS", fallo: "sin conexión", fechainicio: INI, ...comunes },
  personal_scd: { subestacion: "SUB PER", nombre: "PERSONA PRUEBA", turno: "DIA", fechainicio: INI, ciudad_evento_id: REGION, ...comunes },
  hechos_relevantes: { subestacion: "SUB HEC", elemento: "LIN-3", ciudad_evento_id: REGION, fechainicio: INI, ...comunes },
  coordinacion_oms: { subestacion: "SUB OMS", elemento: "SEC-2", descargo: "D-2026-01", fechainicio: INI, ciudad_evento_id: REGION, ...comunes },
  consignaciones_ejecutar: { numero: 900001, ambito: "Local", elemento: "BT PRUEBA 1", fechainicio: INI, trabajosrealizar: "registro de prueba: mantenimiento", ...comunes },
  consignaciones_ejecutadas: { numero: 900002, ambito: "Local", elemento: "BT PRUEBA 2", status: "EJECUTADA", fechainicioreal: INI, ...comunes },
};
const nuevos = Object.values(MODULOS).filter((m) => m.clave !== "eventos");
const cuerpo = (clave, campos = MUESTRAS[clave], extra = {}) => ({ campos, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, ...extra });
const auditoria = async (clave, accion, id) => Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_auditoria" WHERE accion='${accion}' AND modulo='${clave}' AND registro_id=${id}`)).cod);

console.log(`Usuarios: rol1=${r1} rol3=${r3}\n`);

console.log("Definiciones");
await caso("hay 11 módulos nuevos más Eventos y cada uno tiene muestra de prueba", async () => {
  assert.equal(Object.keys(MODULOS).length, 12);
  for (const m of nuevos) assert.ok(MUESTRAS[m.clave], m.clave);
});
await caso("las secciones salen de la base y se guardan como en el original (primera mayúscula)", async () => {
  const { modulos } = await svc.modulos(S, r3);
  const t = modulos.find((m) => m.clave === "transferencias");
  const c = t.campos.find((x) => x.clave === "origenregistro");
  const valores = c.opciones.map((o) => o.valor);
  assert.ok(valores.includes("Bolivar") && valores.includes("Occidente"), "las secciones activas salen de la base");
  assert.deepEqual(t.estados, { 1: "VIGENTE", 2: "FINALIZADA" });
  assert.ok(!JSON.stringify(modulos).includes("SphaerAI_turnos_"), "no expone tablas");
});
await caso("prioridad y tipo de alarma salen de los parámetros; el tipo depende de la prioridad", async () => {
  const { modulos } = await svc.modulos(S, r3);
  const a = modulos.find((m) => m.clave === "alarmas_activas");
  const pr = a.campos.find((x) => x.clave === "prioridad");
  const ti = a.campos.find((x) => x.clave === "tipo_alarma");
  assert.ok(["1", "2", "3"].every((v) => pr.opciones.some((o) => o.valor === v)), "las prioridades salen de los parámetros");
  assert.equal(ti.dependeDe, "prioridad");
  assert.ok(["1", "2", "3"].every((v) => (ti.opcionesPorValor[v] ?? []).length >= 2), "cada prioridad trae sus tipos");
});

console.log("\nCiclo completo de cada módulo");
for (const m of nuevos) {
  const ini = m.fechaInicio, fin = m.fechaFin;
  let id;
  await caso(`${m.clave}: crear pendiente con los datos del turno y el rol`, async () => {
    const r = await svc.crear(S, r3, m.clave, cuerpo(m.clave), AHORA);
    id = r.id;
    assert.equal(r.estado, 1);
    assert.equal(r.zona.id, ZONA);
    assert.equal(r.seccion.id, SEC);
    assert.equal(r.turno_creacion, "TARDE");
    assert.equal(r.informediario, true);
    assert.equal(r.campos[ini], "2026-11-20T10:00:00");
    assert.equal(r.campos[fin], null);
    assert.equal(r.acciones.editar && r.acciones.finalizar && !r.acciones.anular, true);
    assert.equal(await auditoria(m.clave, "creacion", id), 1);
  });
  await caso(`${m.clave}: sin datos informa cada campo obligatorio (400)`, async () => {
    await assert.rejects(
      () => svc.crear(S, r3, m.clave, cuerpo(m.clave, {})),
      (err) => err.statusCode === 400 && JSON.stringify(Object.keys(err.errores).sort()) === JSON.stringify(m.campos.filter((c) => c.requerido).map((c) => c.clave).sort()),
    );
  });
  await caso(`${m.clave}: aparece en el listado de pendientes y la búsqueda lo encuentra`, async () => {
    const l = await svc.listar(S, r3, m.clave, { zona_id: ZONA, limite: 500 });
    assert.ok(l.filas.some((f) => f.id === id));
    const b = await svc.listar(S, r3, m.clave, { zona_id: ZONA, q: "registro de prueba" });
    assert.ok(b.filas.some((f) => f.id === id));
  });
  await caso(`${m.clave}: editar un campo de texto y registrarlo en la auditoría`, async () => {
    const clave = m.campos.find((c) => c.tipo === "textoLargo").clave;
    const r = await svc.actualizar(S, r3, m.clave, id, { campos: { ...MUESTRAS[m.clave], [clave]: "texto editado" } });
    assert.equal(r.campos[clave], "texto editado");
    assert.equal(await auditoria(m.clave, "edicion", id), 1);
  });
  await falla(`${m.clave}: finalizar con fecha final anterior a la inicial se rechaza (400)`, () => svc.finalizar(S, r3, m.clave, id, { turno_id: TARDE, campos: { [fin]: "2026-11-20T08:00" } }), 400, /anterior/);
  await caso(`${m.clave}: finalizar la deja resuelta con su fecha final`, async () => {
    const r = await svc.finalizar(S, r3, m.clave, id, { turno_id: TARDE, campos: { [fin]: FIN } }, AHORA);
    assert.equal(r.estado, 2);
    assert.equal(r.estado_nombre, m.estados[2]);
    assert.equal(r.campos[fin], "2026-11-20T12:30:00");
    assert.equal(r.finalizador.cod, r3);
    assert.equal(r.acciones.editar, false);
  });
  await falla(`${m.clave}: un registro resuelto ya no se edita (409)`, () => svc.actualizar(S, r3, m.clave, id, { campos: MUESTRAS[m.clave] }), 409);
  await caso(`${m.clave}: el rol 1 anula y habilita`, async () => {
    assert.equal((await svc.anular(S, r1, m.clave, id)).estado, -1);
    assert.equal((await svc.habilitar(S, r1, m.clave, id)).estado, 1);
  });
  await falla(`${m.clave}: el rol 3 no puede anular (403)`, () => svc.anular(S, r3, m.clave, id), 403);
}

console.log("\nReglas propias");
await caso("transferencias: guarda MW decimal, % y la sección; filtra por sección", async () => {
  const r = await svc.crear(S, r3, "transferencias", cuerpo("transferencias", { ...MUESTRAS.transferencias, origenregistro: "Occidente", cargatransferidamva: "7,25" }), AHORA);
  assert.equal(r.campos.origenregistro, "Occidente");
  assert.equal(Number(r.campos.cargatransferidamva), 7.25);
  assert.equal(r.campos.porcentage, 40);
  const l = await svc.listar(S, r3, "transferencias", { zona_id: ZONA, origenregistro: "Occidente", limite: 500 });
  const esperado = Number((await uno(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_transferencias" WHERE estado=1 AND origenregistro='Occidente' AND (zona_id=${ZONA} OR zona_id IS NULL)`)).cod);
  assert.equal(l.total, esperado);
  assert.ok(l.filas.every((f) => f.campos.origenregistro === "Occidente"));
});
await falla("transferencias: una sección que no existe se rechaza al crear (400)", () => svc.crear(S, r3, "transferencias", cuerpo("transferencias", { ...MUESTRAS.transferencias, origenregistro: "Atlantico" })), 400, /Sección/);
await falla("transferencias: una sección que no existe se rechaza al filtrar (400)", () => svc.listar(S, r3, "transferencias", { zona_id: ZONA, origenregistro: "Atlantico" }), 400);
await falla("transferencias: el % debe ser un entero (400)", () => svc.crear(S, r3, "transferencias", cuerpo("transferencias", { ...MUESTRAS.transferencias, porcentage: "mucho" })), 400, /%/);
await caso("alarmas: guarda prioridad y tipo como números", async () => {
  const r = await svc.crear(S, r3, "alarmas_activas", cuerpo("alarmas_activas", { ...MUESTRAS.alarmas_activas, prioridad: 3, tipo_alarma: 2 }), AHORA);
  assert.equal(r.campos.prioridad, 3);
  assert.equal(r.campos.tipo_alarma, 2);
});
await falla("alarmas: un tipo que no corresponde a la prioridad se rechaza (400)", () => svc.crear(S, r3, "alarmas_activas", cuerpo("alarmas_activas", { ...MUESTRAS.alarmas_activas, prioridad: 2, tipo_alarma: 9 })), 400, /Tipo de alarma/);
await falla("alarmas: una prioridad que no existe se rechaza (400)", () => svc.crear(S, r3, "alarmas_activas", cuerpo("alarmas_activas", { ...MUESTRAS.alarmas_activas, prioridad: 7 })), 400, /Prioridad/);
await falla("personal SCD: el turno solo puede ser DIA o NOCHE (400)", () => svc.crear(S, r3, "personal_scd", cuerpo("personal_scd", { ...MUESTRAS.personal_scd, turno: "TARDE" })), 400, /Turno/);
await falla("actuaciones: la carga debe ser un entero (400)", () => svc.crear(S, r3, "actuaciones", cuerpo("actuaciones", { ...MUESTRAS.actuaciones, carga: "x" })), 400, /Carga/);
await falla("sobrecargas: una región que no existe se rechaza (400)", () => svc.crear(S, r3, "sobrecargas", cuerpo("sobrecargas", { ...MUESTRAS.sobrecargas, ciudad_evento_id: 9999 })), 400, /Región/);
await caso("el rol 1 puede dejar un registro fuera del informe diario; los demás roles no", async () => {
  const a = await svc.crear(S, r1, "hechos_relevantes", cuerpo("hechos_relevantes", MUESTRAS.hechos_relevantes, { informediario: false }), AHORA);
  assert.equal(a.informediario, false);
  const b = await svc.crear(S, r3, "hechos_relevantes", cuerpo("hechos_relevantes", MUESTRAS.hechos_relevantes, { informediario: false }), AHORA);
  assert.equal(b.informediario, true);
});
await caso("las sugerencias de subestación y circuito salen de lo ya registrado", async () => {
  const v = await svc.sugerencias(S, r3, "transferencias", "circuitoa");
  assert.ok(v.includes("CTO A"));
  const w = await svc.sugerencias(S, r3, "rtu_perturbadas", "subestacion");
  assert.ok(w.includes("SUB RTU"));
});
await falla("un módulo que no existe responde 404", () => svc.listar(S, r3, "novedades", { zona_id: ZONA }), 404);

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
