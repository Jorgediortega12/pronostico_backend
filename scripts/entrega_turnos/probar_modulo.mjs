// Prueba de integración del módulo Entrega de turnos (servicio + middleware) contra una base que ya tiene el paquete cargado.
// Credenciales solo por variables de entorno:
//   TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE   (base CON el paquete)
//   TURNOS_PGDATABASE_SIN_PAQUETE                                                    (opcional: base SIN el paquete, para el caso 404)
// Uso: node scripts/entrega_turnos/probar_modulo.mjs
import assert from "node:assert/strict";
import TurnosService from "../../src/services/turnos.service.js";
import { requierePermisoTurnos } from "../../src/middleware/turnos.middleware.js";
import { turnoVigente } from "../../src/utils/turnosPermisos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const sesion = (basededatos) => ({ host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos });
const S = sesion(e.TURNOS_PGDATABASE);
const service = TurnosService.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const pasar = async (permiso, userId, session = S) => {
  const req = { user: { session, userId } };
  const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  let siguio = false;
  await requierePermisoTurnos(permiso)(req, res, () => { siguio = true; });
  return { siguio, req, res };
};

// El rol sale del perfil de SphaerAI del usuario (SphaerAI_turnos_perfil_rol).
const rol1 = (await q(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE u.usuario='jefecor2' AND pr.rol_id=1`))[0]?.cod;
const rol3 = (await q(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' ORDER BY u.cod LIMIT 1`))[0]?.cod;
const conAsig = (await q(`SELECT a.usuario_cod AS cod FROM "SphaerAI_turnos_asignacion" a JOIN usu_usuario u ON u.cod=a.usuario_cod WHERE a.estado=1 AND u.estado='On' ORDER BY a.id LIMIT 1`))[0]?.cod;
const ajeno = (await q(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`))[0]?.cod;
const inactivo = (await q(`SELECT cod FROM usu_usuario WHERE identificacion LIKE 'TURNOS-%' AND estado <> 'On' ORDER BY cod LIMIT 1`))[0]?.cod;
console.log(`Usuarios de prueba: rol1=${rol1} rol3=${rol3} conAsignación=${conAsig} ajenoAlMódulo=${ajeno} inactivo=${inactivo}\n`);

console.log("Contexto");
await caso("rol 1 (jefecor2): rol, permisos de administración, sin restricción de zona, 3 turnos", async () => {
  const c = await service.contexto(S, Number(rol1));
  assert.equal(c.rol.id, 1);
  assert.ok(c.permisos.includes("admin.ver") && c.permisos.includes("registros.anular"));
  assert.equal(c.alcance.restringido, false);
  assert.ok(c.alcance.zonas.length >= 1 && c.alcance.zonas[0].secciones.length >= 1);
  assert.equal(c.turnos.length, 3);
});
await caso("el rol sale del perfil de SphaerAI y se llama por su nombre", async () => {
  assert.equal((await service.contexto(S, Number(rol1))).rol.nombre, "Responsable COR");
  assert.equal((await service.contexto(S, Number(rol3))).rol.nombre, "Operador MT");
});
await caso("el turno actual coincide con la hora de Colombia", async () => {
  const c = await service.contexto(S, Number(rol1));
  assert.equal(c.turno_actual?.nombre, turnoVigente(c.turnos)?.nombre);
  assert.match(c.hora_colombia, /^\d\d:\d\d$/);
});
await caso("a las 14:00 de Colombia el turno es TARDE y a las 05:59 AMANECIDA (turno que cruza medianoche)", async () => {
  assert.equal((await service.contexto(S, Number(rol1), new Date("2026-11-19T14:00:00-05:00"))).turno_actual.nombre, "TARDE");
  assert.equal((await service.contexto(S, Number(rol1), new Date("2026-11-19T05:59:00-05:00"))).turno_actual.nombre, "AMANECIDA");
});
await caso("rol 3: no tiene permisos de informe ni administración", async () => {
  const c = await service.contexto(S, Number(rol3));
  assert.equal(c.rol.id, 3);
  assert.ok(!c.permisos.some((p) => p.startsWith("informe") || p.startsWith("admin") || p === "registros.anular"));
  assert.ok(c.permisos.includes("turno.transferir"));
});
await caso("usuario con asignación: el alcance queda restringido a lo asignado", async () => {
  const c = await service.contexto(S, Number(conAsig));
  assert.equal(c.alcance.restringido, true);
  assert.deepEqual(c.alcance.zonas.map((z) => [z.id, z.secciones.map((s) => s.id)]), [[2, [3]]]);
});
await caso("el contexto no incluye la contraseña ni el hash", async () => {
  const txt = JSON.stringify(await service.contexto(S, Number(rol1)));
  assert.ok(!/pass|contrase|[0-9a-f]{32}/i.test(txt));
});

console.log("\nMiddleware de permisos");
await caso("rol 3 puede crear registros (sigue)", async () => { const r = await pasar("registros.crear", Number(rol3)); assert.equal(r.siguio, true); assert.equal(r.req.turnos.rolId, 3); });
await caso("rol 3 NO puede generar el informe diario (403)", async () => { const r = await pasar("informe.generar", Number(rol3)); assert.equal(r.siguio, false); assert.equal(r.res.code, 403); });
await caso("rol 3 NO puede anular registros (403)", async () => { const r = await pasar("registros.anular", Number(rol3)); assert.equal(r.res.code, 403); });
await caso("rol 1 puede anular y administrar", async () => { for (const p of ["registros.anular", "admin.editar"]) assert.equal((await pasar(p, Number(rol1))).siguio, true); });
await caso("un usuario de SphaerAI que no está en el módulo recibe 403", async () => { const r = await pasar(null, Number(ajeno)); assert.equal(r.res.code, 403); assert.match(r.res.body.message, /acceso al módulo/); });
await caso("un usuario inactivo (estado Off) recibe 403 aunque tenga perfil de turnos", async () => { const r = await pasar(null, Number(inactivo)); assert.equal(r.res.code, 403); });
await caso("sin usuario en el token recibe 401", async () => { const r = await pasar(null, null); assert.equal(r.res.code, 401); });

console.log("\nInicio de turno (POST /iniciar)");
const AHORA = new Date("2026-11-19T15:00:00-05:00");
const zonaSec = (await q(`SELECT z.id AS zona, MIN(s.id) AS seccion FROM "SphaerAI_turnos_zona" z JOIN "SphaerAI_turnos_seccion" s ON s.zona_id=z.id WHERE z.estado=1 AND s.estado=1 GROUP BY z.id ORDER BY z.id LIMIT 1`))[0];
const turnoTarde = (await q(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`))[0].cod;
const auditorias = async (cod) => Number((await q(`SELECT count(*)::int AS cod FROM "SphaerAI_turnos_auditoria" WHERE accion='inicio_turno' AND usuario_cod=${Number(cod)}`))[0].cod);
const rechaza = async (nombre, userId, datos, codigo) => caso(nombre, async () => {
  await assert.rejects(() => service.iniciarTurno(S, Number(userId), datos, AHORA), (err) => err.statusCode === codigo);
});
await caso("rol 1 inicia el turno TARDE: devuelve la selección y cuándo vence (22:00 de Colombia)", async () => {
  const antes = await auditorias(rol1);
  const r = await service.iniciarTurno(S, Number(rol1), { zona_id: zonaSec.zona, seccion_id: zonaSec.seccion, turno_id: Number(turnoTarde) }, AHORA);
  assert.equal(r.zona_id, zonaSec.zona);
  assert.equal(r.seccion_id, zonaSec.seccion);
  assert.equal(r.turno.nombre, "TARDE");
  assert.equal(r.vence_en, "2026-11-20T03:00:00.000Z");
  assert.equal(await auditorias(rol1), antes + 1);
});
await caso("la auditoría guarda quién, con qué rol y qué eligió", async () => {
  const f = (await q(`SELECT rol_id, detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='inicio_turno' AND usuario_cod=${Number(rol1)} ORDER BY id DESC LIMIT 1`))[0];
  assert.equal(f.rol_id, 1);
  assert.equal(f.detalle.turno, "TARDE");
  assert.equal(f.detalle.vence_en, "2026-11-20T03:00:00.000Z");
});
await rechaza("un usuario con asignación no puede iniciar en una sección que no tiene asignada (403)", conAsig, { zona_id: 2, seccion_id: 4, turno_id: Number(turnoTarde) }, 403);
await caso("un usuario con asignación sí puede iniciar en la suya", async () => {
  const r = await service.iniciarTurno(S, Number(conAsig), { zona_id: 2, seccion_id: 3, turno_id: Number(turnoTarde) }, AHORA);
  assert.equal(r.seccion_id, 3);
});
await caso("con el permiso «varias zonas» (rol 1) se inician dos zonas/secciones a la vez: la primera queda activa y se devuelven todas", async () => {
  const antes = await auditorias(rol1);
  const r = await service.iniciarTurno(S, Number(rol1), { areas: [{ zona_id: 2, seccion_id: 3 }, { zona_id: 2, seccion_id: 4 }, { zona_id: 2, seccion_id: 3 }], turno_id: Number(turnoTarde) }, AHORA);
  assert.equal(r.zona_id, 2);
  assert.equal(r.seccion_id, 3, "la primera queda activa");
  assert.deepEqual(r.areas, [{ zona_id: 2, seccion_id: 3 }, { zona_id: 2, seccion_id: 4 }], "sin repetidas");
  assert.equal(await auditorias(rol1), antes + 1);
  const f = (await q(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='inicio_turno' AND usuario_cod=${Number(rol1)} ORDER BY id DESC LIMIT 1`))[0];
  assert.equal(f.detalle.areas.length, 2, "la auditoría guarda todas las áreas");
});
await caso("una sola zona y sección sigue devolviendo la lista de áreas con una", async () => {
  const r = await service.iniciarTurno(S, Number(rol1), { zona_id: 2, seccion_id: 3, turno_id: Number(turnoTarde) }, AHORA);
  assert.deepEqual(r.areas, [{ zona_id: 2, seccion_id: 3 }]);
});
await rechaza("sin el permiso «varias zonas» (operador) no se pueden elegir dos áreas (403)", rol3, { areas: [{ zona_id: 2, seccion_id: 3 }, { zona_id: 2, seccion_id: 4 }], turno_id: Number(turnoTarde) }, 403);
await rechaza("si una de las áreas no es válida, no se inicia ninguna (403)", rol1, { areas: [{ zona_id: 2, seccion_id: 3 }, { zona_id: 2, seccion_id: 99999 }], turno_id: Number(turnoTarde) }, 403);
await rechaza("más áreas que el máximo se rechazan (400)", rol1, { areas: Array.from({ length: 31 }, (_, i) => ({ zona_id: 2, seccion_id: 1000 + i })), turno_id: Number(turnoTarde) }, 400);
await rechaza("un turno que no existe se rechaza (400)", rol1, { zona_id: zonaSec.zona, seccion_id: zonaSec.seccion, turno_id: 9999 }, 400);
await rechaza("una zona con secciones exige elegir la sección (400)", rol1, { zona_id: zonaSec.zona, seccion_id: null, turno_id: Number(turnoTarde) }, 400);
await rechaza("una sección que no pertenece a la zona se rechaza (403)", rol1, { zona_id: zonaSec.zona, seccion_id: 99999, turno_id: Number(turnoTarde) }, 403);
await caso("quien no tiene restricción puede iniciar «sin asignar» (zona y sección 0 o vacías)", async () => {
  const r = await service.iniciarTurno(S, Number(rol1), { zona_id: 0, seccion_id: 0, turno_id: Number(turnoTarde) }, AHORA);
  assert.equal(r.zona_id, null);
  assert.equal(r.seccion_id, null);
});
await rechaza("quien tiene restricción NO puede iniciar «sin asignar» (403)", conAsig, { zona_id: null, seccion_id: null, turno_id: Number(turnoTarde) }, 403);
await rechaza("un usuario sin rol de turnos no puede iniciar turno (403)", ajeno, { zona_id: zonaSec.zona, seccion_id: zonaSec.seccion, turno_id: Number(turnoTarde) }, 403);
await rechaza("un usuario inactivo no puede iniciar turno (403)", inactivo, { zona_id: zonaSec.zona, seccion_id: zonaSec.seccion, turno_id: Number(turnoTarde) }, 403);

if (e.TURNOS_PGDATABASE_SIN_PAQUETE) {
  console.log("\nEmpresa sin el paquete instalado");
  await caso("responde 404 con mensaje claro (no 500)", async () => {
    const r = await pasar(null, Number(rol1), sesion(e.TURNOS_PGDATABASE_SIN_PAQUETE));
    assert.equal(r.res.code, 404);
    assert.match(r.res.body.message, /no está instalado/);
  });
}

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
