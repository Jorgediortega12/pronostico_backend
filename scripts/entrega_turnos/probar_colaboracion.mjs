// Prueba de integración de la colaboración por tarea: equipos, permisos por tarea (ver, editar, finalizar, transferir, historial, delegar),
// visibilidad de tareas restringidas, transferir con permiso, historial de cambios, «modificado por» y tareas compartidas.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo, INSERT/UPDATE/DELETE en equipo, equipo_miembro, tarea_acceso y tarea_permiso,
// INSERT/UPDATE en las tablas de los módulos, en entrega, entrega_detalle y auditoría.
// Requiere 08_colaboracion.sql aplicado. Crea filas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_colaboracion.mjs
import assert from "node:assert/strict";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const reg = TurnosRegistrosService.getInstance();
const ent = TurnosEntregasService.getInstance();
const col = TurnosColaboracionService.getInstance();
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

const porRol = async (rol, salto) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const jefe = await porRol(2, 0), jefe2 = await porRol(2, 1);
const o1 = await porRol(3, 0), o2 = await porRol(3, 1), o3 = await porRol(3, 2);
const sinZona = (await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' AND EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1) AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod=u.cod AND a.estado=1 AND a.zona_id=2) LIMIT 1`))?.cod;
const TARDE = Number((await uno(`SELECT id AS cod FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).cod);
const ZONA = 2, SEC = 4;
const TAG = Date.now().toString(36).toUpperCase();
const AHORA = new Date("2026-11-24T15:30:00-05:00");
const M = "rtu_perturbadas";

const campos = (equipo) => ({ subestacion: `ZZ COLAB ${TAG}`, equipo, fechainicio: "2026-11-24T10:00", observaciones: `prueba colaboración ${TAG}` });
const crear = (cod, equipo) => reg.crear(S, cod, M, { campos: campos(equipo), zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, AHORA);
const ve = async (cod, id) => (await reg.listar(S, cod, M, { zona_id: ZONA, estado: "1", limite: 500 })).filas.some((f) => f.id === id);
const pendientes = async (cod) => (await reg.pendientes(S, cod, { zona_id: ZONA })).pendientes[M];
const eq = (c) => c.equipos.find((x) => x.nombre.startsWith(`ZZ EQ ${TAG}`));
const conceder = (cod, id, restringida, concesiones) => col.accesoGuardar(S, cod, M, id, { restringida, concesiones });
const cuerpoTransferir = (asignaciones) => ({ zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, nota: "prueba colaboración", asignaciones });

console.log(`Usuarios: jefe=${jefe} jefe2=${jefe2} o1=${o1} o2=${o2} o3=${o3} rol1=${r1} sinZona=${sinZona ?? "(no hay)"}  TAG=${TAG}\n`);

// ── Equipos ────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("Equipos");
await falla("un operador no gestiona equipos (403)", () => col.equipos(S, o1), 403);
await falla("ni los crea (403)", () => col.equipoCrear(S, o1, { nombre: "X" }), 403);
let equipos;
await caso("el jefe crea un equipo con sus operadores y lo ve con sus miembros", async () => {
  const c = await col.equipoCrear(S, jefe, { nombre: `  ZZ EQ ${TAG}  `, miembros: [o1, o2] });
  equipos = eq(c);
  assert.equal(equipos.nombre, `ZZ EQ ${TAG}`, "recorta espacios");
  assert.deepEqual(equipos.miembros.map((m) => m.cod).sort(), [o1, o2].sort());
  assert.equal(equipos.propio, true);
  assert.equal(equipos.activo, true);
});
await caso("las personas que puede elegir son solo operadores (no jefes ni él mismo)", async () => {
  const { candidatos } = await col.equipos(S, jefe);
  assert.ok(candidatos.length > 0 && candidatos.every((p) => [2, 3, 4].includes(p.rol_id)), "jefes (para invitarlos) y operadores, nunca el Responsable COR");
  assert.ok(!candidatos.some((p) => p.cod === jefe));
});
await falla("un nombre repetido (sin importar mayúsculas) se rechaza (409)", () => col.equipoCrear(S, jefe, { nombre: `zz eq ${TAG.toLowerCase()}` }), 409, /Ya tienes/);
await falla("un nombre vacío se rechaza (400)", () => col.equipoCrear(S, jefe, { nombre: "  " }), 400);
await falla("el Responsable COR no puede ser miembro (no es persona a su cargo) (400)", () => col.equipoEditar(S, jefe, equipos.id, { miembros: [r1] }), 400, /personas a cargo/);
await falla("tampoco él mismo (400)", () => col.equipoEditar(S, jefe, equipos.id, { miembros: [jefe] }), 400, /propio equipo/);
await falla("una persona que no existe (400)", () => col.equipoEditar(S, jefe, equipos.id, { miembros: [999999] }), 400, /no existe/);
await caso("tras los rechazos el equipo sigue igual", async () => {
  assert.equal(eq(await col.equipos(S, jefe)).miembros.length, 2);
});
await falla("otro jefe no puede editar ese equipo (403)", () => col.equipoEditar(S, jefe2, equipos.id, { nombre: "ajeno" }), 403, /otro jefe/);
await falla("ni eliminarlo (403)", () => col.equipoEliminar(S, jefe2, equipos.id), 403);
await caso("otro jefe no lo ve, y el Responsable COR sí", async () => {
  assert.equal(eq(await col.equipos(S, jefe2)), undefined);
  assert.ok(eq(await col.equipos(S, r1)));
});
await caso("renombrar, cambiar miembros, desactivar y reactivar", async () => {
  await col.equipoEditar(S, jefe, equipos.id, { nombre: `ZZ EQ ${TAG} B`, miembros: [o1] });
  let e1 = eq(await col.equipos(S, jefe));
  assert.equal(e1.nombre, `ZZ EQ ${TAG} B`);
  assert.deepEqual(e1.miembros.map((m) => m.cod), [o1]);
  await col.equipoEditar(S, jefe, equipos.id, { activo: false });
  assert.equal(eq(await col.equipos(S, jefe)).activo, false);
  await col.equipoEditar(S, jefe, equipos.id, { activo: true, miembros: [o1, o2] });
  e1 = eq(await col.equipos(S, jefe));
  assert.equal(e1.activo, true);
  assert.equal(e1.miembros.length, 2);
});

// ── Tarea abierta ──────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nTarea abierta (como siempre)");
const T = await crear(jefe, "RTU-T");
const delOperador = await crear(o1, "RTU-OP");
await caso("todos la ven y pueden editarla; solo el jefe dueño y el rol 1 pueden compartirla", async () => {
  for (const cod of [o1, o2, jefe2]) {
    const f = await reg.obtener(S, cod, M, T.id);
    assert.equal(f.restringida, false);
    assert.equal(f.acciones.editar, true);
    assert.equal(f.acciones.compartir, false, `compartir para ${cod}`);
    assert.equal(f.acciones.historial, true);
  }
  assert.equal((await reg.obtener(S, jefe, M, T.id)).acciones.compartir, true);
  assert.equal((await reg.obtener(S, r1, M, T.id)).acciones.compartir, true);
  assert.equal((await reg.obtener(S, o1, M, delOperador.id)).acciones.compartir, false, "un operador no comparte ni lo que él creó");
});
await caso("nadie la ha modificado todavía: «modificado» viene vacío", async () => {
  assert.equal((await reg.obtener(S, jefe, M, T.id)).modificado, null);
});
await falla("un operador no puede cambiar quién accede (403)", () => conceder(o1, T.id, true, []), 403, /No puedes cambiar/);
await falla("el jefe de otra tarea tampoco (403)", () => conceder(jefe2, T.id, true, []), 403);
await falla("quien no tiene rol de turnos no entra (403)", () => col.acceso(S, 1, M, T.id), 403);

// ── Restringir ─────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nTarea restringida");
let antes;
await caso("el jefe la restringe sin dar permisos: solo la ven él y el Responsable COR", async () => {
  antes = await pendientes(o1);
  const a = await conceder(jefe, T.id, true, []);
  assert.equal(a.restringida, true);
  assert.equal(a.concesiones.length, 0);
  assert.equal(await ve(jefe, T.id), true);
  assert.equal(await ve(r1, T.id), true);
  assert.equal(await ve(o1, T.id), false, "no aparece en su listado");
  assert.equal(await ve(jefe2, T.id), false, "ni para otro jefe");
  assert.equal(await pendientes(o1), antes - 1, "ni cuenta en los números del menú");
  assert.equal((await reg.obtener(S, jefe, M, T.id)).modificado, null, "cambiar permisos no cuenta como modificar la tarea");
});
await falla("obtenerla da 403 a quien no tiene permiso", () => reg.obtener(S, o1, M, T.id), 403, /No tienes acceso/);
await falla("editarla también", () => reg.actualizar(S, o1, M, T.id, { campos: campos("MAL") }), 403);
await falla("y finalizarla", () => reg.finalizar(S, o1, M, T.id, { turno_id: TARDE, campos: { fechafin: "2026-11-24T12:00" } }, AHORA), 403);
await falla("y ver su historial o su acceso", () => col.historial(S, o1, M, T.id), 403);
await falla("otro jefe no puede compartirla ni verla (403)", () => col.acceso(S, jefe2, M, T.id), 403);
await caso("el Responsable COR siempre puede todo", async () => {
  const f = await reg.obtener(S, r1, M, T.id);
  assert.deepEqual(f.acceso.mis_permisos, ["ver", "editar", "finalizar", "transferir", "historial", "delegar"]);
  assert.equal(f.acciones.compartir, true);
});

console.log("\nPermisos por persona");
await falla("el Responsable COR (no es persona a su cargo) no puede recibir permisos (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: r1, plantilla: "solo_lectura" }]), 400, /a tu cargo/);
await falla("tampoco una persona que no existe (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: 999999, plantilla: "solo_lectura" }]), 400);
await falla("una plantilla que no existe (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: o1, plantilla: "dios" }]), 400, /plantilla/);
await falla("permisos inventados (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: o1, permisos: ["borrar"] }]), 400, /no existe/);
await falla("sin permisos ni plantilla (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: o1 }]), 400, /al menos un permiso/);
await falla("una persona repetida (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: o1, plantilla: "solo_lectura" }, { tipo: "persona", id: o1, plantilla: "colaborador" }]), 400, /repetido/);
await falla("un equipo que no es suyo (400)", () => conceder(jefe, T.id, true, [{ tipo: "equipo", id: 999999, plantilla: "solo_lectura" }]), 400, /equipos/);
if (sinZona) await falla("una persona sin acceso a la zona de la tarea (400)", () => conceder(jefe, T.id, true, [{ tipo: "persona", id: Number(sinZona), plantilla: "solo_lectura" }]), 400, /acceso a la zona/);
await caso("lo rechazado no cambió nada", async () => {
  const a = await col.acceso(S, jefe, M, T.id);
  assert.equal(a.concesiones.length, 0);
});
await caso("«solo lectura»: ve la tarea y su historial, pero no puede editar ni finalizar", async () => {
  const a = await conceder(jefe, T.id, true, [{ tipo: "persona", id: o1, plantilla: "solo_lectura" }]);
  assert.equal(a.concesiones[0].plantilla, "solo_lectura");
  assert.deepEqual(a.concesiones[0].permisos, ["ver", "historial"]);
  assert.equal(await ve(o1, T.id), true);
  const f = await reg.obtener(S, o1, M, T.id);
  assert.equal(f.acciones.editar, false);
  assert.equal(f.acciones.finalizar, false);
  assert.equal(f.acciones.historial, true);
  assert.equal(f.acceso.compartida_conmigo, true);
  assert.equal(await pendientes(o1), antes);
  await assert.rejects(() => reg.actualizar(S, o1, M, T.id, { campos: campos("MAL") }), (err) => err.statusCode === 403 && /No tienes permiso/.test(err.message));
  await assert.rejects(() => reg.finalizar(S, o1, M, T.id, { turno_id: TARDE, campos: { fechafin: "2026-11-24T12:00" } }, AHORA), (err) => err.statusCode === 403);
  assert.ok((await col.historial(S, o1, M, T.id)).total >= 1);
});
await caso("solo «ver»: ve la tarea pero no su historial", async () => {
  await conceder(jefe, T.id, true, [{ tipo: "persona", id: o1, permisos: ["ver"] }]);
  assert.equal((await reg.obtener(S, o1, M, T.id)).acciones.historial, false);
  await assert.rejects(() => col.historial(S, o1, M, T.id), (err) => err.statusCode === 403);
});
await caso("«colaborador»: puede editarla y queda «modificado por» él", async () => {
  await conceder(jefe, T.id, true, [{ tipo: "persona", id: o1, plantilla: "colaborador" }]);
  const f = await reg.actualizar(S, o1, M, T.id, { campos: campos("RTU-T EDITADA") });
  assert.equal(f.campos.equipo, "RTU-T EDITADA");
  assert.equal(f.modificado.usuario.cod, o1);
  assert.equal(f.modificado.accion, "edicion");
  assert.equal((await reg.obtener(S, jefe, M, T.id)).modificado.usuario.cod, o1, "el jefe ve quién la modificó");
});
await caso("sigue sin poder transferirla ni compartirla", async () => {
  await assert.rejects(() => ent.transferir(S, o1, cuerpoTransferir([{ modulo: M, id: T.id, destinatario: o2 }])), (err) => err.statusCode === 409 && /a tu cargo/.test(err.message));
  assert.equal((await reg.obtener(S, o1, M, T.id)).acciones.compartir, false);
});

console.log("\nPermisos por equipo");
await caso("al dar permiso a un equipo, sus miembros ven la tarea y quien no es miembro, no", async () => {
  await conceder(jefe, T.id, true, [{ tipo: "equipo", id: equipos.id, plantilla: "solo_lectura" }]);
  assert.equal(await ve(o1, T.id), true, "miembro");
  assert.equal(await ve(o2, T.id), true, "miembro");
  assert.equal(await ve(o3, T.id), false, "no es del equipo");
});
await caso("quitar a alguien del equipo le quita el acceso", async () => {
  await col.equipoEditar(S, jefe, equipos.id, { miembros: [o1] });
  assert.equal(await ve(o2, T.id), false);
  assert.equal(await ve(o1, T.id), true);
  await col.equipoEditar(S, jefe, equipos.id, { miembros: [o1, o2] });
  assert.equal(await ve(o2, T.id), true);
});
await caso("un equipo desactivado no da acceso; al reactivarlo vuelve", async () => {
  await col.equipoEditar(S, jefe, equipos.id, { activo: false });
  assert.equal(await ve(o1, T.id), false);
  await col.equipoEditar(S, jefe, equipos.id, { activo: true });
  assert.equal(await ve(o1, T.id), true);
});
await caso("persona y equipo se suman: lo que da cada uno se junta", async () => {
  await conceder(jefe, T.id, true, [{ tipo: "equipo", id: equipos.id, plantilla: "solo_lectura" }, { tipo: "persona", id: o2, permisos: ["editar"] }]);
  const f = await reg.obtener(S, o2, M, T.id);
  assert.deepEqual(f.acceso.mis_permisos, ["ver", "editar", "historial"]);
  assert.equal(f.acciones.editar, true);
  assert.equal((await reg.obtener(S, o1, M, T.id)).acciones.editar, false, "o1 solo tiene el del equipo");
});

console.log("\nDelegar");
await caso("quien recibe «delegar» puede compartirla con otros operadores, sin quitar lo que dio el jefe", async () => {
  await conceder(jefe, T.id, true, [{ tipo: "equipo", id: equipos.id, plantilla: "solo_lectura" }, { tipo: "persona", id: o2, plantilla: "coordinador" }]);
  const f = await reg.obtener(S, o2, M, T.id);
  assert.equal(f.acciones.compartir, true);
  assert.equal((await col.acceso(S, o2, M, T.id)).puede_abrir, false, "quien solo delega no puede dejarla abierta");
  assert.equal((await col.acceso(S, jefe, M, T.id)).puede_abrir, true);
  const a = await conceder(o2, T.id, true, [{ tipo: "persona", id: o3, plantilla: "solo_lectura" }]);
  assert.equal(await ve(o3, T.id), true, "o3 ahora la ve");
  assert.ok(a.concesiones.some((c) => c.tipo === "equipo" && c.id === equipos.id), "el permiso del equipo se conserva (o2 no lo puede elegir)");
  assert.ok(a.concesiones.some((c) => c.tipo === "persona" && c.id === o2), "y el suyo también");
});
await falla("pero no puede dejarla abierta a todos (403)", () => conceder(o2, T.id, false, []), 403, /Solo el Responsable COR/);
await falla("ni dar permiso a un jefe (400)", () => conceder(o2, T.id, true, [{ tipo: "persona", id: jefe2, plantilla: "solo_lectura" }]), 400);

console.log("\nTransferir con permiso");
await caso("quien tiene «transferir» la puede entregar a otra persona de su rol aunque no esté a su cargo", async () => {
  await conceder(jefe, T.id, true, [{ tipo: "persona", id: o2, permisos: ["editar", "transferir"] }]);
  const r = await ent.transferir(S, o2, cuerpoTransferir([{ modulo: M, id: T.id, destinatario: o3 }]));
  assert.equal(r.total, 1);
  const f = await uno(`SELECT usuariorecibetur_id, usuarioentregatur_id FROM "SphaerAI_turnos_rtu_perturbadas" WHERE id=${T.id}`);
  assert.equal(Number(f.usuariorecibetur_id), o3);
  assert.equal(Number(f.usuarioentregatur_id), o2, "queda registrado quién la entregó");
});
await caso("quien la recibe es ahora quien la tiene a cargo: la ve y la opera completa", async () => {
  const f = await reg.obtener(S, o3, M, T.id);
  assert.equal(f.acciones.editar, true);
  assert.equal(f.acceso.compartida_conmigo, false);
});
await falla("sin el permiso, la transferencia falla (409)", () => ent.transferir(S, o1, cuerpoTransferir([{ modulo: M, id: T.id, destinatario: o2 }])), 409, /a tu cargo/);

// ── Compartidas e historial ────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nCompartidas conmigo");
const C = await crear(jefe, "RTU-C");
await conceder(jefe, C.id, true, [{ tipo: "persona", id: o1, plantilla: "colaborador" }]);
await caso("aparecen las que me compartieron, con mis permisos, y no las mías", async () => {
  const r = await col.compartidas(S, o1);
  const filas = r.modulos.find((m) => m.clave === M)?.filas ?? [];
  const f = filas.find((x) => x.id === C.id);
  assert.ok(f, "la compartida aparece");
  assert.equal(f.acceso.compartida_conmigo, true);
  assert.deepEqual(f.acceso.mis_permisos, ["ver", "editar", "finalizar", "historial"]);
  assert.ok(!filas.some((x) => x.id === delOperador.id), "una tarea mía no es «compartida conmigo»");
  assert.equal((await col.compartidas(S, jefe)).modulos.find((m) => m.clave === M)?.filas.some((x) => x.id === C.id) ?? false, false, "el dueño no la ve como compartida");
});
await caso("quien tiene «finalizar» la finaliza y ya no aparece como pendiente compartida", async () => {
  const f = await reg.finalizar(S, o1, M, C.id, { turno_id: TARDE, campos: { fechafin: "2026-11-24T12:00" } }, AHORA);
  assert.equal(f.estado, 2);
  const r = await col.compartidas(S, o1);
  assert.ok(!(r.modulos.find((m) => m.clave === M)?.filas ?? []).some((x) => x.id === C.id));
});

console.log("\nHistorial");
await caso("el historial lista, de lo más reciente a lo más antiguo, quién hizo qué y los cambios con su antes y después", async () => {
  const h = await col.historial(S, jefe, M, T.id);
  assert.ok(h.total >= 5);
  const acciones = h.eventos.map((e) => e.accion);
  for (const a of ["creacion", "edicion", "permisos", "transferencia"]) assert.ok(acciones.includes(a), `falta ${a}`);
  assert.ok(h.eventos.every((e, i, l) => i === 0 || e.id < l[i - 1].id), "orden descendente");
  const edicion = h.eventos.find((e) => e.accion === "edicion");
  assert.equal(edicion.usuario.cod, o1);
  assert.deepEqual(edicion.cambios.find((c) => c.clave === "equipo"), { clave: "equipo", etiqueta: "Equipo", antes: "RTU-T", despues: "RTU-T EDITADA" });
  const tr = h.eventos.find((e) => e.accion === "transferencia");
  assert.equal(tr.usuario.cod, o2);
  assert.match(tr.detalle, /^A .+, turno TARDE, entrega N\.° \d+\.$/);
  const p = h.eventos.find((e) => e.accion === "permisos");
  assert.ok(p.cambios.length > 0 || /restringida|abierta/i.test(p.detalle ?? ""), "el cambio de permisos se describe (quién cambió y de qué a qué)");
});
await caso("el historial de una tarea no mezcla las de otra", async () => {
  const h = await col.historial(S, jefe, M, C.id);
  assert.ok(h.eventos.every((e) => e.accion !== "transferencia"));
  assert.ok(h.eventos.some((e) => e.accion === "finalizacion"));
});

// ── Volver a abrirla ───────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nVolver a abrirla");
await caso("el dueño (jefe) o el rol 1 la dejan abierta y se quitan los permisos; todos la ven otra vez", async () => {
  const a = await conceder(r1, T.id, false, []);
  assert.equal(a.restringida, false);
  assert.equal(a.concesiones.length, 0);
  assert.equal(await ve(o1, T.id), true);
  assert.equal(await ve(jefe2, T.id), true);
  const n = await uno(`SELECT count(*)::int AS n FROM "SphaerAI_turnos_tarea_permiso" WHERE registro_id=${T.id} AND modulo='${M}'`);
  assert.equal(n.n, 0);
});
await caso("todo cambio de permisos queda en la auditoría con quién y qué", async () => {
  const filas = await q(`SELECT usuario_cod, detalle FROM "SphaerAI_turnos_auditoria" WHERE accion='permisos' AND modulo='${M}' AND registro_id=${T.id} ORDER BY id`);
  assert.ok(filas.length >= 8);
  assert.ok(filas.every((f) => f.detalle.restringida !== undefined && f.detalle.concesiones));
  assert.ok(filas.some((f) => Number(f.usuario_cod) === o2), "lo que hizo el delegado también queda");
});

console.log("\nEquipos: eliminar");
await caso("eliminar un equipo quita sus permisos en las tareas", async () => {
  const D = await crear(jefe, "RTU-D");
  await conceder(jefe, D.id, true, [{ tipo: "equipo", id: equipos.id, plantilla: "solo_lectura" }]);
  assert.equal(await ve(o1, D.id), true);
  const c = await col.equipoEliminar(S, jefe, equipos.id);
  assert.equal(eq(c), undefined);
  assert.equal(await ve(o1, D.id), false);
  const a = await col.acceso(S, jefe, M, D.id);
  assert.equal(a.concesiones.length, 0);
});

console.log("\nPermisos al crear la tarea (preparar)");
await caso("un jefe de turno puede darle permisos a otros desde el formulario: ve a quién, las plantillas y los permisos", async () => {
  const p = await col.preparar(S, jefe, M, { zona_id: ZONA });
  assert.equal(p.puede_compartir, true);
  assert.ok(p.candidatos.personas.length > 0, "tiene personas a quienes darle permiso");
  assert.ok(p.candidatos.personas.every((x) => x.cod !== jefe), "no se ofrece a sí mismo");
  assert.ok(p.plantillas.some((x) => x.clave === "colaborador") && p.permisos.some((x) => x.clave === "editar"));
});
await caso("un operador no puede compartir: no se le ofrece a nadie", async () => {
  const p = await col.preparar(S, o1, M, { zona_id: ZONA });
  assert.equal(p.puede_compartir, false);
  assert.deepEqual(p.candidatos, { personas: [], equipos: [] });
});
await caso("lo que se ofrece al crear sirve para guardar el acceso de la tarea ya creada", async () => {
  const p = await col.preparar(S, jefe, M, { zona_id: ZONA });
  const elegido = p.candidatos.personas.find((x) => x.cod === o3) ?? p.candidatos.personas[0];
  const N = await crear(jefe, `${TAG} PREPARAR`);
  const g = await col.accesoGuardar(S, jefe, M, N.id, { restringida: true, concesiones: [{ tipo: "persona", id: elegido.cod, plantilla: "colaborador" }] });
  assert.equal(g.concesiones.length, 1);
  assert.equal(g.concesiones[0].id, elegido.cod);
});
await falla("una zona fuera de su alcance no se acepta (403)", () => col.preparar(S, o1, M, { zona_id: 999999 }), 403);
await falla("un módulo que no existe responde 404", () => col.preparar(S, jefe, "no_existe", { zona_id: ZONA }), 404);

// Limpieza: las tareas de esta prueba dejan de ser restringidas (si no, las demás pruebas no las verían y sus conteos cambiarían).
// Se filtra por la marca de esta corrida; las filas de las tareas quedan como las de las otras pruebas.
await q(`DELETE FROM "SphaerAI_turnos_tarea_permiso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM ${"\"SphaerAI_turnos_rtu_perturbadas\""} WHERE subestacion='ZZ COLAB ${TAG}')`);
await q(`DELETE FROM "SphaerAI_turnos_tarea_acceso" WHERE modulo='${M}' AND registro_id IN (SELECT id FROM ${"\"SphaerAI_turnos_rtu_perturbadas\""} WHERE subestacion='ZZ COLAB ${TAG}')`);

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
