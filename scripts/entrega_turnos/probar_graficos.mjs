// Prueba de integración de Gráficos: compara los conteos agregados con los de Consultas y con conteos directos. SOLO LEE.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Uso: node scripts/entrega_turnos/probar_graficos.mjs
import assert from "node:assert/strict";
import TurnosGraficosService from "../../src/services/turnos.graficos.service.js";
import TurnosConsultasService from "../../src/services/turnos.consultas.service.js";
import TurnosService from "../../src/services/turnos.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import { MODULOS } from "../../src/utils/turnosModulos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const svc = TurnosGraficosService.getInstance();
const consultas = TurnosConsultasService.getInstance();
const q = async (sql, p = []) => (await createConectionPG(S).query(sql, p)).rows;

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo) => caso(nombre, () => assert.rejects(fn, (err) => err.statusCode === codigo, `debía fallar con ${codigo}`));

const dia = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date(ms));
const HASTA = dia(Date.now());
const DESDE = dia(Date.now() - 365 * 86400000);
const R = { desde: DESDE, hasta: HASTA };
const suma = (lista) => lista.reduce((t, x) => t + x.pendientes + x.finalizadas, 0);

const personas = await q(`SELECT u.cod::int AS cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil WHERE u.estado = 'On' ORDER BY u.cod`);
const ajeno = Number((await q(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`))[0]?.cod);

let comparadas = 0;
let admin = null;
const sinPermiso = [];
for (const { cod } of personas) {
  const usuario = await TurnosService.getInstance().usuarioModulo(S, cod);
  if (!usuario.permisos.has("graficos.ver") || !usuario.permisos.has("consultas.ver")) { sinPermiso.push(cod); continue; }
  if (usuario.permisos.has("tareas.acceso_total")) admin ??= cod;
  await caso(`usuario ${cod} (rol ${usuario.rol_id}): los totales son los de Consultas`, async () => {
    const g = await svc.obtener(S, cod, R);
    const total = async (extra) => (await consultas.consultar(S, cod, { ...R, ...extra })).total;
    assert.equal(g.totales.creadas, await total({}), "creadas");
    assert.equal(g.totales.pendientes, await total({ estado: "1" }), "pendientes");
    assert.equal(g.totales.finalizadas, await total({ estado: "2" }), "finalizadas");
    for (const m of g.por_modulo) assert.equal(m.pendientes + m.finalizadas, await total({ modulos: m.clave }), m.clave);
    for (const lista of [g.por_modulo, g.por_zona, g.por_dia]) assert.equal(suma(lista), g.totales.creadas);
    const { alcance } = await TurnosService.getInstance().baseDeUsuario(S, cod);
    for (const z of alcance.zonas) {
      assert.equal((await svc.obtener(S, cod, { ...R, zona_id: z.id })).totales.creadas, await total({ zona_id: z.id }), `zona ${z.nombre}`);
      for (const s of z.secciones) assert.equal((await svc.obtener(S, cod, { ...R, zona_id: z.id, seccion_id: s.id })).totales.creadas, await total({ zona_id: z.id, seccion_id: s.id }), `sección ${s.nombre}`);
    }
    // Entregas: las mismas que muestra la pantalla Entregas (enviadas, recibidas y, con el permiso, todas).
    if (g.entregas) {
      const tipos = ["enviadas", "recibidas", ...(usuario.permisos.has("entregas.ver_todas") ? ["todas"] : [])];
      const listas = await Promise.all(tipos.map((tipo) => TurnosEntregasService.getInstance().listar(S, cod, { tipo })));
      const enRango = new Set(listas.flat().filter((x) => { const d = dia(new Date(x.fecha).getTime()); return d >= DESDE && d <= HASTA; }).map((x) => x.id));
      assert.equal(g.entregas.total, enRango.size, "entregas");
    }
    comparadas += g.totales.creadas;
    console.log(`        creadas=${g.totales.creadas} pendientes=${g.totales.pendientes} finalizadas=${g.totales.finalizadas} entregas=${g.entregas?.total ?? "sin acceso"}`);
  });
}

await caso("los datos de prueba no dejan la comparación vacía", async () => assert.ok(comparadas > 0, "no hay registros en el rango"));

await caso("conteos directos por módulo, día (hora Colombia) y entregas", async () => {
  assert.ok(admin, "no hay usuario con acceso total y sin asignaciones");
  const g = await svc.obtener(S, admin, R);
  const porDia = new Map();
  for (const m of Object.values(MODULOS)) {
    const filas = await q(`SELECT to_char(fechacrearinicial AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia, estado FROM ${m.tabla} WHERE estado IN (1, 2) AND fechacrearinicial IS NOT NULL`);
    const dentro = filas.filter((f) => f.dia >= DESDE && f.dia <= HASTA);
    const real = g.por_modulo.find((x) => x.clave === m.clave);
    assert.equal(real.pendientes, dentro.filter((f) => f.estado === 1).length, m.clave);
    assert.equal(real.finalizadas, dentro.filter((f) => f.estado === 2).length, m.clave);
    for (const f of dentro) porDia.set(f.dia, (porDia.get(f.dia) ?? 0) + 1);
  }
  for (const d of g.por_dia) assert.equal(d.pendientes + d.finalizadas, porDia.get(d.dia) ?? 0, d.dia);
  const entregas = await q(`SELECT to_char(fecha AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia FROM "SphaerAI_turnos_entrega"`);
  for (const d of g.entregas.por_dia) assert.equal(d.total, entregas.filter((x) => x.dia === d.dia).length, `entregas ${d.dia}`);
  console.log(`        entregas en el rango: ${g.entregas.total}`);
});

await caso("sin fechas: los últimos 30 días, con los días sin datos en cero", async () => {
  const g = await svc.obtener(S, admin, {});
  assert.equal(g.hasta, HASTA);
  assert.equal(g.por_dia.length, 30);
});
await caso("un rango sin datos devuelve ceros", async () => {
  const g = await svc.obtener(S, admin, { desde: "2100-01-01", hasta: "2100-01-31" });
  assert.deepEqual(g.totales, { creadas: 0, pendientes: 0, finalizadas: 0 });
  assert.equal(g.por_zona.length, 0);
  assert.equal(g.entregas.total, 0);
});
for (const cod of sinPermiso.slice(0, 1)) await falla("sin el permiso de gráficos responde 403", () => svc.obtener(S, cod, {}), 403);
await falla("quien no pertenece al módulo responde 403", () => svc.obtener(S, ajeno, {}), 403);
await falla("un módulo inexistente responde 400", () => svc.obtener(S, admin, { modulos: "no_existe" }), 400);
await falla("una fecha que no existe responde 400", () => svc.obtener(S, admin, { desde: "2026-02-30" }), 400);
await falla("fecha inicial posterior a la final responde 400", () => svc.obtener(S, admin, { desde: "2026-02-01", hasta: "2026-01-01" }), 400);
await falla("un rango de más de 366 días responde 400", () => svc.obtener(S, admin, { desde: "2020-01-01", hasta: "2026-01-01" }), 400);

console.log(`\n${ok} comprobaciones correctas${process.exitCode ? " (hay fallas)" : ""}.`);
process.exit(process.exitCode ?? 0);
