// Prueba de integración del tiempo real: flujo de eventos (SSE), reparto por filtro y por empresa, reenvío por Redis, avisos guardados,
// presencia («quién está viendo») y detección de conflictos al editar. Las conexiones SSE son simuladas (objetos req/res); Redis es el real.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE,
// y la configuración de Redis del backend (REDIS_HOST, REDIS_PORT, REDIS_PASSWORD, REDIS_DATABASE), p. ej. con: node --env-file=.env ...
// Requiere 08_colaboracion.sql y 09_avisos.sql aplicados. Crea filas de prueba: usar solo en una base de pruebas.
// Uso: node --env-file=.env scripts/entrega_turnos/probar_tiempo_real.mjs
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import client from "../../src/loaders/redis.js";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import TurnosNotificaciones from "../../src/services/turnos.notificaciones.service.js";
import TurnosTiempoReal from "../../src/services/turnos.tiempoReal.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const OTRA_EMPRESA = { ...S, basededatos: `${S.basededatos}_otra` }; // solo para comprobar el aislamiento: no se conecta a ninguna base
const reg = TurnosRegistrosService.getInstance();
const ent = TurnosEntregasService.getInstance();
const col = TurnosColaboracionService.getInstance();
const avisos = TurnosNotificaciones.getInstance();
const hub = TurnosTiempoReal.getInstance();
const q = async (sql) => (await createConectionPG(S).query(sql)).rows;
const uno = async (sql) => (await q(sql))[0];
const esperar = async (cond, ms = 4000) => {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
};

let ok = 0;
const caso = async (nombre, fn) => {
  try { await fn(); ok++; console.log(`  OK   ${nombre}`); }
  catch (err) { console.log(`  FALLA ${nombre}\n        ${err.message}`); process.exitCode = 1; }
};
const falla = (nombre, fn, codigo, texto) => caso(nombre, async () => {
  await assert.rejects(fn, (err) => err.statusCode === codigo && (!texto || texto.test(err.message)), `debía fallar con ${codigo}`);
});

/** Una conexión SSE simulada: guarda lo que el servidor escribe y deja leer los eventos recibidos. */
const conectar = async (session, cod, rol_id) => {
  const req = new EventEmitter();
  req.socket = { setTimeout() {}, setNoDelay() {} };
  const res = new EventEmitter();
  res.cabeceras = {};
  res.escrito = [];
  res.status = () => res;
  res.set = (h) => Object.assign(res.cabeceras, h);
  res.flushHeaders = () => {};
  res.write = (t) => res.escrito.push(t);
  await hub.conectar(session, { cod, rol_id, acceso_total: Number(rol_id) === 1 }, req, res); // como el controlador: el acceso total sale del permiso (de fábrica, solo el rol 1)
  const eventos = () => res.escrito.filter((t) => t.startsWith("data: ")).map((t) => JSON.parse(t.slice(6)));
  return { cod, req, res, eventos, de: (tipo) => eventos().filter((x) => x.tipo === tipo), cerrar: () => req.emit("close") };
};

const porRol = async (rol, salto) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const jefe = await porRol(2, 0);
const o1 = await porRol(3, 0), o2 = await porRol(3, 1), o3 = await porRol(3, 2);
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const TAG = Date.now().toString(36).toUpperCase();
const AHORA = new Date("2026-11-24T15:30:00-05:00");
const M = "rtu_perturbadas";
const campos = (equipo) => ({ subestacion: `ZZ TR ${TAG}`, equipo, fechainicio: "2026-11-24T10:00", observaciones: `prueba tiempo real ${TAG}` });
const crear = (cod, equipo) => reg.crear(S, cod, M, { campos: campos(equipo), zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, AHORA);
const conceder = (cod, id, restringida, concesiones) => col.accesoGuardar(S, cod, M, id, { restringida, concesiones });
const hayRedis = client.isReady;

console.log(`Usuarios: jefe=${jefe} o1=${o1} o2=${o2} o3=${o3} rol1=${r1}  Redis=${hayRedis ? "sí" : "NO"}  TAG=${TAG}\n`);

// ── Flujo de eventos ───────────────────────────────────────────────────────────────────────────────────────────────────
console.log("Flujo de eventos");
const cJefe = await conectar(S, jefe, 2);
const cO1 = await conectar(S, o1, 3);
const cO2 = await conectar(S, o2, 3);
const cO3 = await conectar(S, o3, 3);
const cAdmin = await conectar(S, r1, 1);
const cOtra = await conectar(OTRA_EMPRESA, o1, 3);
await caso("la conexión entrega las cabeceras de un flujo SSE sin acumulación y empieza con «listo»", async () => {
  assert.match(cJefe.res.cabeceras["Content-Type"], /text\/event-stream/);
  assert.match(cJefe.res.cabeceras["Cache-Control"], /no-cache/);
  assert.equal(cJefe.res.cabeceras["X-Accel-Buffering"], "no", "nginx no debe acumular la respuesta");
  assert.ok(cJefe.res.escrito[0].startsWith("retry:"));
  assert.equal(cJefe.de("listo").length, 1);
});
await caso("reparto por filtro: todos, por persona y por rol", async () => {
  hub.entregar(`${S.host}:${S.basededatos}`, { tipo: "prueba", n: 1 }, { todos: true });
  hub.entregar(`${S.host}:${S.basededatos}`, { tipo: "prueba", n: 2 }, { usuarios: [o1] });
  hub.entregar(`${S.host}:${S.basededatos}`, { tipo: "prueba", n: 3 }, { roles: [1] });
  const nums = (c) => c.de("prueba").map((x) => x.n);
  assert.deepEqual(nums(cO1), [1, 2]);
  assert.deepEqual(nums(cO2), [1]);
  assert.deepEqual(nums(cAdmin), [1, 3]);
  assert.deepEqual(nums(cJefe), [1]);
});
await caso("una empresa no recibe los eventos de otra", async () => {
  assert.equal(cOtra.de("prueba").length, 0);
});
await caso("una conexión cerrada deja de recibir y no queda registrada", async () => {
  const efimera = await conectar(S, o3, 3);
  const antes = hub.cantidadDeConexiones(S);
  efimera.cerrar();
  assert.equal(hub.cantidadDeConexiones(S), antes - 1);
  hub.entregar(`${S.host}:${S.basededatos}`, { tipo: "prueba", n: 9 }, { todos: true });
  assert.equal(efimera.de("prueba").length, 0);
});
if (hayRedis) {
  await caso("con Redis, un evento publicado llega a las conexiones y también a otra instancia suscrita al canal", async () => {
    const otraInstancia = client.duplicate();
    await otraInstancia.connect();
    const recibidos = []; // solo los de esta prueba: por el canal también pasan los avisos de «en línea» de las conexiones que se abren y cierran
    await otraInstancia.subscribe("turnos:eventos", (m) => {
      const x = JSON.parse(m);
      if (x.evento?.tipo === "por_redis") recibidos.push(x);
    });
    await hub.publicar(S, { tipo: "por_redis", n: 1 }, { usuarios: [jefe] });
    assert.ok(await esperar(() => cJefe.de("por_redis").length === 1), "la conexión local lo recibe por la suscripción");
    assert.equal(cO1.de("por_redis").length, 0, "solo a quien corresponde");
    assert.ok(await esperar(() => recibidos.length === 1), "otra instancia lo recibe");
    assert.equal(recibidos[0].evento.tipo, "por_redis");
    assert.equal(recibidos[0].empresa, `${S.host}:${S.basededatos}`);
    await otraInstancia.quit();
  });
} else {
  console.log("  (omitido) reenvío por Redis: Redis no está disponible");
}

// ── Avisos al editar, finalizar, anular y habilitar ────────────────────────────────────────────────────────────────────
console.log("\nAvisos");
const abierta = await crear(jefe, "RTU-ABIERTA");
const limpiarPrevios = () => [cJefe, cO1, cO2, cO3, cAdmin].forEach((c) => (c.res.escrito.length = 0));
await caso("tarea abierta: quien la tiene a cargo recibe un aviso y todos reciben el evento para actualizar su pantalla", async () => {
  limpiarPrevios();
  await reg.actualizar(S, o1, M, abierta.id, { campos: campos("RTU-ABIERTA EDITADA") });
  assert.ok(await esperar(() => cJefe.de("aviso").length === 1), "aviso en vivo al dueño");
  const a = cJefe.de("aviso")[0].aviso;
  assert.match(a.texto, /editó .*RTU perturbada .*\d+$/);
  assert.equal(a.leido, false);
  assert.equal(a.por.cod, o1);
  assert.equal(cO1.de("aviso").length, 0, "quien hizo el cambio no se avisa a sí mismo");
  assert.equal(cO2.de("aviso").length, 0, "ni quien no tiene que ver");
  for (const c of [cJefe, cO2, cO3, cAdmin]) assert.ok(await esperar(() => c.de("tarea").length === 1), `evento de tarea para ${c.cod}`);
  const t = cO3.de("tarea")[0];
  assert.deepEqual([t.modulo, t.id, t.accion, t.por.cod], [M, abierta.id, "edicion", o1]);
  const fila = await uno(`SELECT usuario_cod, tipo, leido, registro_id FROM "SphaerAI_turnos_aviso" WHERE registro_id=${abierta.id} AND modulo='${M}'`);
  assert.equal(Number(fila.usuario_cod), jefe, "el aviso queda guardado");
  assert.equal(fila.leido, false);
});
await caso("finalizar y anular también avisan al dueño", async () => {
  limpiarPrevios();
  await reg.finalizar(S, o2, M, abierta.id, { turno_id: TARDE, campos: { fechafin: "2026-11-24T12:00" } }, AHORA);
  assert.ok(await esperar(() => cJefe.de("aviso").some((a) => /finalizó/.test(a.aviso.texto))));
  await reg.habilitar(S, r1, M, abierta.id);
  assert.ok(await esperar(() => cJefe.de("aviso").some((a) => /volvió a dejar pendiente/.test(a.aviso.texto))));
  await reg.anular(S, r1, M, abierta.id);
  assert.ok(await esperar(() => cJefe.de("aviso").some((a) => /anuló/.test(a.aviso.texto))));
});

await caso("crear una tarea avisa a las pantallas de los demás (para actualizar listados y números) pero no genera avisos", async () => {
  limpiarPrevios();
  const nueva = await crear(o1, "RTU-NUEVA");
  assert.ok(await esperar(() => cJefe.de("tarea").some((t) => t.accion === "creacion" && t.id === nueva.id)), "el evento llega a los demás");
  assert.ok(await esperar(() => cO3.de("tarea").some((t) => t.accion === "creacion" && t.id === nueva.id)));
  assert.equal(cJefe.de("aviso").length, 0, "sin avisos: nadie tenía esa tarea a cargo");
  const n = await uno(`SELECT count(*)::int AS n FROM "SphaerAI_turnos_aviso" WHERE modulo='${M}' AND registro_id=${nueva.id}`);
  assert.equal(n.n, 0);
});

console.log("\nTarea restringida");
const restringida = await crear(jefe, "RTU-RESTRINGIDA");
await caso("el evento de tarea solo llega a quien puede verla (dueño, con permiso y Responsable COR)", async () => {
  await conceder(jefe, restringida.id, true, [{ tipo: "persona", id: o1, plantilla: "colaborador" }]);
  limpiarPrevios();
  await reg.actualizar(S, o1, M, restringida.id, { campos: campos("RTU-R EDITADA") });
  assert.ok(await esperar(() => cJefe.de("aviso").length === 1), "el dueño recibe el aviso");
  assert.ok(await esperar(() => cAdmin.de("tarea").length === 1), "el Responsable COR se entera");
  assert.ok(await esperar(() => cO1.de("tarea").length === 1), "quien editó actualiza su propia pantalla");
  assert.equal(cO2.de("tarea").length, 0, "quien no tiene permiso no se entera");
  assert.equal(cO3.de("tarea").length, 0);
  assert.equal(cO2.de("aviso").length, 0);
});
await caso("quien recibe permiso sobre una tarea recibe un aviso «te compartió»; quien lo pierde actualiza su pantalla", async () => {
  limpiarPrevios();
  await conceder(jefe, restringida.id, true, [{ tipo: "persona", id: o1, plantilla: "colaborador" }, { tipo: "persona", id: o2, plantilla: "solo_lectura" }]);
  assert.ok(await esperar(() => cO2.de("aviso").length === 1));
  assert.match(cO2.de("aviso")[0].aviso.texto, /te compartió .*RTU perturbada/);
  assert.equal(cO1.de("aviso").length, 0, "o1 ya tenía permiso: no es nuevo");
  limpiarPrevios();
  await conceder(jefe, restringida.id, true, [{ tipo: "persona", id: o1, plantilla: "colaborador" }]);
  assert.ok(await esperar(() => cO2.de("tarea").some((t) => t.accion === "permisos")), "quien perdió el acceso se entera para quitarla de su lista");
  assert.equal(cO3.de("tarea").length, 0);
});

console.log("\nTransferencia");
await caso("quien recibe tareas en una entrega recibe un aviso con cuántas son y el número", async () => {
  const t1 = await crear(o1, "RTU-T1");
  const t2 = await crear(o1, "RTU-T2");
  limpiarPrevios();
  await ent.transferir(S, o1, { zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, nota: "prueba", asignaciones: [{ modulo: M, id: t1.id, destinatario: o2 }, { modulo: M, id: t2.id, destinatario: o2 }] });
  assert.ok(await esperar(() => cO2.de("aviso").length === 1));
  assert.match(cO2.de("aviso")[0].aviso.texto, /te transfirió 2 tareas \(entrega N\.° \d+\)/);
  assert.equal(cO2.de("aviso")[0].aviso.modulo, null);
  assert.ok(await esperar(() => cO2.de("lote").length === 1));
  assert.equal(cO3.de("lote").length, 0);
});

console.log("\nAvisos guardados");
await caso("los avisos llegados con la pantalla cerrada se ven después, con cuántos no se han leído", async () => {
  const antes = await avisos.listar(S, o2);
  assert.ok(antes.no_leidos >= 2);
  assert.ok(antes.avisos.length >= 2 && antes.avisos.every((a) => a.texto && a.fecha));
  assert.ok(antes.avisos.every((a, i, l) => i === 0 || a.id < l[i - 1].id), "lo más reciente primero");
});
await caso("marcar algunos como leídos, y luego todos", async () => {
  const antes = await avisos.listar(S, o2);
  const uno1 = antes.avisos.find((a) => !a.leido);
  const tras = await avisos.marcarLeidos(S, o2, [uno1.id]);
  assert.equal(tras.no_leidos, antes.no_leidos - 1);
  assert.equal(tras.avisos.find((a) => a.id === uno1.id).leido, true);
  const todo = await avisos.marcarLeidos(S, o2, []);
  assert.equal(todo.no_leidos, 0);
});
await caso("los avisos de una persona no los puede leer ni marcar otra", async () => {
  const delJefe = await avisos.listar(S, jefe);
  assert.ok(delJefe.no_leidos >= 1);
  await avisos.marcarLeidos(S, o3, delJefe.avisos.map((a) => a.id));
  assert.equal((await avisos.listar(S, jefe)).no_leidos, delJefe.no_leidos, "los de otra persona no cambian");
});

// ── Presencia ──────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nPresencia");
const P = await crear(jefe, "RTU-PRESENCIA");
await caso("quien abre la tarea aparece como «viendo»; llega a quienes ya la miran", async () => {
  limpiarPrevios();
  const a = await col.presencia(S, o1, M, P.id, {});
  assert.deepEqual(a.viendo.map((p) => [p.cod, p.editando]), [[o1, false]]);
  const b = await col.presencia(S, o2, M, P.id, {});
  assert.deepEqual(b.viendo.map((p) => p.cod).sort(), [o1, o2].sort());
  assert.ok(await esperar(() => cO1.de("presencia").some((e) => e.viendo.length === 2)), "o1 se entera de que llegó o2");
  assert.equal(cO3.de("presencia").length, 0, "quien no la mira no recibe nada");
});
await caso("empezar a editar se avisa; repetir el latido no", async () => {
  limpiarPrevios();
  await col.presencia(S, o2, M, P.id, { editando: true });
  assert.ok(await esperar(() => cO1.de("presencia").length === 1));
  assert.equal(cO1.de("presencia")[0].viendo.find((p) => p.cod === o2).editando, true);
  await col.presencia(S, o2, M, P.id, { editando: true });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(cO1.de("presencia").length, 1, "el mismo estado no repite el aviso");
});
await caso("la lista la ve cualquiera que pueda ver la tarea y se actualiza al salir", async () => {
  const lista = await hub.presenciaListar(S, M, P.id);
  assert.equal(lista.length, 2);
  limpiarPrevios();
  const salio = await col.presenciaSalir(S, o2, M, P.id);
  assert.deepEqual(salio.viendo.map((p) => p.cod), [o1]);
  assert.ok(await esperar(() => cO1.de("presencia").some((e) => e.viendo.length === 1)));
  await col.presenciaSalir(S, o1, M, P.id);
  assert.equal((await hub.presenciaListar(S, M, P.id)).length, 0);
});
await falla("quien no puede ver una tarea restringida no puede aparecer como viéndola (403)", () => col.presencia(S, o3, M, restringida.id, {}), 403);
await caso("la presencia de una empresa no se mezcla con la de otra", async () => {
  assert.equal((await hub.presenciaListar(OTRA_EMPRESA, M, P.id)).length, 0);
});

// ── Conflictos de edición ──────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nConflictos de edición");
const C = await crear(jefe, "RTU-CONFLICTO");
await caso("cada tarea trae su versión y cambia cuando alguien la modifica", async () => {
  const v0 = (await reg.obtener(S, o1, M, C.id)).version;
  assert.ok(v0 > 0, "la creación ya cuenta");
  await reg.actualizar(S, o1, M, C.id, { campos: campos("RTU-C 1") });
  const v1 = (await reg.obtener(S, o1, M, C.id)).version;
  assert.ok(v1 > v0);
});
await caso("guardar con la versión vigente funciona", async () => {
  const f = await reg.obtener(S, o1, M, C.id);
  const g = await reg.actualizar(S, o1, M, C.id, { campos: campos("RTU-C 2"), version: f.version });
  assert.equal(g.campos.equipo, "RTU-C 2");
});
await caso("si otra persona la cambió mientras se editaba, se avisa del conflicto con quién la cambió y no se guarda", async () => {
  const abierta1 = await reg.obtener(S, o1, M, C.id); // o1 abre el formulario
  await reg.actualizar(S, o2, M, C.id, { campos: campos("RTU-C CAMBIO DE O2") }); // mientras tanto o2 la edita
  await assert.rejects(
    () => reg.actualizar(S, o1, M, C.id, { campos: campos("RTU-C CAMBIO DE O1"), version: abierta1.version }),
    (err) => err.statusCode === 409 && err.conflicto === true && err.modificado?.usuario?.cod === o2 && /modificó esta tarea/.test(err.message),
  );
  assert.equal((await reg.obtener(S, jefe, M, C.id)).campos.equipo, "RTU-C CAMBIO DE O2", "no se pisó");
});
await caso("quien decide guardar igual, lo hace y queda registrado como forzado", async () => {
  const vieja = (await reg.obtener(S, o1, M, C.id)).version - 1;
  const g = await reg.actualizar(S, o1, M, C.id, { campos: campos("RTU-C FORZADO"), version: vieja, forzar: true });
  assert.equal(g.campos.equipo, "RTU-C FORZADO");
  const ult = await uno(`SELECT detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='edicion' AND modulo='${M}' AND registro_id=${C.id} ORDER BY id DESC LIMIT 1`);
  assert.equal(ult.detalle.forzado, true);
});
await caso("sin versión (clientes anteriores) se edita como siempre", async () => {
  const g = await reg.actualizar(S, o1, M, C.id, { campos: campos("RTU-C SIN VERSION") });
  assert.equal(g.campos.equipo, "RTU-C SIN VERSION");
});
await caso("dos ediciones a la vez se turnan: una gana y la otra ve el conflicto, sin perderse datos", async () => {
  const f = await reg.obtener(S, o1, M, C.id);
  const resultados = await Promise.allSettled([
    reg.actualizar(S, o1, M, C.id, { campos: campos("RTU-C SIMULTANEA A"), version: f.version }),
    reg.actualizar(S, o2, M, C.id, { campos: campos("RTU-C SIMULTANEA B"), version: f.version }),
  ]);
  const buenas = resultados.filter((r) => r.status === "fulfilled");
  const conflictos = resultados.filter((r) => r.status === "rejected" && r.reason.conflicto === true);
  assert.equal(buenas.length, 1, "solo una guarda");
  assert.equal(conflictos.length, 1, "la otra ve el conflicto");
});

// ── Limpieza ───────────────────────────────────────────────────────────────────────────────────────────────────────────
[cJefe, cO1, cO2, cO3, cAdmin, cOtra].forEach((c) => c.cerrar());
const ids = (await q(`SELECT id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE subestacion='ZZ TR ${TAG}'`)).map((r) => r.id).join(",");
if (ids) {
  // Las tareas de esta prueba dejan de ser restringidas (si no, otras pruebas no las verían) y se quitan sus avisos de prueba.
  await q(`DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE modulo='${M}' AND registro_id IN (${ids})`);
  await q(`DELETE FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo='${M}' AND registro_id IN (${ids})`);
  await q(`DELETE FROM "SphaerAI_turnos_aviso" WHERE modulo='${M}' AND registro_id IN (${ids})`);
}
await q(`DELETE FROM "SphaerAI_turnos_aviso" WHERE tipo='transferencia' AND texto LIKE '%te transfirió 2 tareas%' AND fecha > now() - interval '10 minutes'`);
if (client.isReady) {
  const claves = await client.keys(`turnos:presencia:${S.host}:${S.basededatos}:*`);
  if (claves.length) await client.del(claves);
}
await hub.detener();
console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
await client.quit().catch(() => {});
process.exit(process.exitCode ?? 0);
