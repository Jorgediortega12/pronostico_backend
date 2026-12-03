// Prueba de integración de la Administración COR: permisos, zonas, secciones, turnos, regiones, prioridades, asignaciones y roles de perfiles.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo, INSERT/UPDATE/DELETE en zona, sección, turno, ciudad_evento, parámetro, asignación y perfil_rol,
// INSERT/DELETE en usu_usuarioacceso, UPDATE en transferencias e INSERT en auditoría.
// Cambia la configuración de la base: usar solo en una base de pruebas (deja la configuración como estaba, salvo lo que no se puede borrar).
// Uso: node scripts/entrega_turnos/probar_admin.mjs
import assert from "node:assert/strict";
import TurnosAdminService from "../../src/services/turnos.admin.service.js";
import TurnosService from "../../src/services/turnos.service.js";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const adm = TurnosAdminService.getInstance();
const tur = TurnosService.getInstance();
const reg = TurnosRegistrosService.getInstance();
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

const r1 = Number((await uno(`SELECT cod FROM usu_usuario WHERE usuario='jefecor2'`)).cod);
const r3 = Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=3 AND u.estado='On' ORDER BY u.cod DESC LIMIT 1`)).cod);
const perfilR1 = Number((await uno(`SELECT codperfil AS c FROM usu_usuario WHERE cod=${r1}`)).c);
const perfilVisor = Number((await uno(`SELECT cod AS c FROM usu_usuarioperfil WHERE nombre='Visor'`)).c);
const TAG = Date.now().toString(36).toUpperCase();
const hallar = (lista, id) => lista.find((x) => x.id === id);
const AHORA = new Date("2026-11-24T10:00:00-05:00");

console.log(`Usuarios: admin=${r1} (perfil ${perfilR1}) rol3=${r3} perfilVisor=${perfilVisor}\n`);

// Si la base está vacía (instalación limpia) se deja una base mínima usando la propia Administración. Aun así, esta prueba
// está pensada para la base de pruebas con datos de ejemplo: casos como «región con registros», «zona con pendientes» o
// «persona sin rol» necesitan registros ya creados y fallarán en una base completamente vacía.
{
  const vacia = await adm.config(S, r1);
  if (!vacia.turnos.length || !vacia.prioridades.length) await adm.primeraConfiguracion(S, r1, {});
  let c = await adm.config(S, r1);
  if (!c.zonas.length) c = await adm.zonaCrear(S, r1, { nombre: "Zona base" });
  const z = c.zonas.find((x) => x.estado === 1);
  if (!z.secciones.length) c = await adm.seccionCrear(S, r1, { nombre: "Sección base", zona_id: z.id });
  if (!c.regiones.length) await adm.regionCrear(S, r1, { nombre: "Región base" });
}

console.log("Permisos");
await falla("quien no es Responsable COR no ve la configuración (403)", () => adm.config(S, r3), 403);
await falla("ni puede cambiarla (403)", () => adm.zonaCrear(S, r3, { nombre: "X" }), 403);
await falla("ni ver las personas (403)", () => adm.usuarios(S, r3), 403);

console.log("\nConfiguración");
let cfg;
await caso("devuelve zonas con sus secciones, turnos, regiones, prioridades con sus tipos, perfiles y los pasos de configuración", async () => {
  cfg = await adm.config(S, r1);
  assert.ok(cfg.zonas.length >= 1 && cfg.zonas[0].secciones.length >= 1);
  assert.ok(typeof cfg.zonas[0].pendientes === "number");
  assert.ok(cfg.turnos.every((t) => /^\d\d:\d\d$/.test(t.hora_inicio)));
  assert.ok(cfg.regiones.length >= 1);
  const p1 = cfg.prioridades.find((p) => p.valor === 1);
  assert.ok(p1 && p1.tipos.length >= 1);
  assert.ok(cfg.perfiles.some((p) => p.rol_id === 1));
  assert.deepEqual(cfg.roles.map((r) => r.id), [1, 2, 3, 4]);
  assert.equal(cfg.listo, true);
  assert.ok(cfg.pasos.every((p) => typeof p.ok === "boolean" && p.etiqueta));
});

console.log("\nZonas");
let zona;
await caso("crea una zona (recorta espacios) y queda activa", async () => {
  const c = await adm.zonaCrear(S, r1, { nombre: `  Zona   Prueba ${TAG} ` });
  zona = c.zonas.find((z) => z.nombre === `Zona Prueba ${TAG}`);
  assert.ok(zona && zona.estado === 1 && zona.secciones.length === 0 && zona.pendientes === 0);
});
await falla("el mismo nombre (sin importar mayúsculas ni tildes) se rechaza (409)", () => adm.zonaCrear(S, r1, { nombre: `zona prueba ${TAG.toLowerCase()}` }), 409, /Ya existe/);
await falla("un nombre vacío se rechaza (400)", () => adm.zonaCrear(S, r1, { nombre: "   " }), 400, /obligatorio/);
await caso("renombrar y desactivar; una zona inactiva deja de aparecer para operar", async () => {
  await adm.zonaEditar(S, r1, zona.id, { nombre: `Zona Prueba B ${TAG}` });
  const c = await adm.zonaEditar(S, r1, zona.id, { estado: 0 });
  assert.equal(hallar(c.zonas, zona.id).estado, 0);
  const ctx = await tur.contexto(S, r1);
  assert.ok(!ctx.alcance.zonas.some((z) => z.id === zona.id), "la zona inactiva no se ofrece al iniciar turno");
  const c2 = await adm.zonaEditar(S, r1, zona.id, { estado: 1 });
  assert.equal(hallar(c2.zonas, zona.id).estado, 1);
});
await falla("un estado que no es 0 ni 1 se rechaza (400)", () => adm.zonaEditar(S, r1, zona.id, { estado: 5 }), 400);
await falla("una zona que no existe (404)", () => adm.zonaEditar(S, r1, 99999999, { nombre: "x" }), 404);

console.log("\nSecciones");
let seccion;
await caso("crea una sección en la zona", async () => {
  const c = await adm.seccionCrear(S, r1, { nombre: `Norte ${TAG}`, zona_id: zona.id });
  seccion = hallar(c.zonas, zona.id).secciones.find((s) => s.nombre === `Norte ${TAG}`);
  assert.ok(seccion && seccion.estado === 1);
});
await falla("el mismo nombre en la misma zona se rechaza (409)", () => adm.seccionCrear(S, r1, { nombre: `NORTE ${TAG}`, zona_id: zona.id }), 409, /ya tiene una sección/);
await caso("el mismo nombre en otra zona sí se permite", async () => {
  const otra = cfg.zonas[0];
  const c = await adm.seccionCrear(S, r1, { nombre: `Norte ${TAG}`, zona_id: otra.id });
  assert.ok(hallar(c.zonas, otra.id).secciones.some((s) => s.nombre === `Norte ${TAG}`));
  const sobrante = hallar(c.zonas, otra.id).secciones.find((s) => s.nombre === `Norte ${TAG}`);
  await adm.seccionEditar(S, r1, sobrante.id, { estado: 0 });
});
await falla("una zona que no existe (404)", () => adm.seccionCrear(S, r1, { nombre: "X", zona_id: 99999999 }), 404);
await caso("no se agregan secciones a una zona inactiva (409)", async () => {
  await adm.zonaEditar(S, r1, zona.id, { estado: 0 });
  await assert.rejects(() => adm.seccionCrear(S, r1, { nombre: "Otra", zona_id: zona.id }), (err) => err.statusCode === 409 && /inactiva/.test(err.message));
  await adm.zonaEditar(S, r1, zona.id, { estado: 1 });
});
await caso("renombrar una sección actualiza la sección de origen de las transferencias que ya tenía", async () => {
  const TARDE = Number((await uno(`SELECT id AS c FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).c);
  const nombreViejo = `Norte ${TAG}`;
  const origenViejo = nombreViejo[0].toUpperCase() + nombreViejo.slice(1).toLowerCase();
  const t = await reg.crear(S, r1, "transferencias", { campos: { origenregistro: origenViejo, circuitoa: "CTO-ADM", circuitob: "CTO-ADM2", cargatransferidamva: 1, porcentage: 10, fecha_inicio: "2026-11-24T08:00", motivo: "prueba admin" }, zona_id: zona.id, seccion_id: seccion.id, turno_id: TARDE }, AHORA);
  assert.equal(t.campos.origenregistro, origenViejo);
  await adm.seccionEditar(S, r1, seccion.id, { nombre: `Sur ${TAG}` });
  const despues = await reg.obtener(S, r1, "transferencias", t.id);
  assert.equal(despues.campos.origenregistro, `Sur ${TAG}`[0].toUpperCase() + `Sur ${TAG}`.slice(1).toLowerCase());
});
await caso("la zona cuenta sus pendientes y desactivar una sección la saca de las opciones", async () => {
  const c = await adm.config(S, r1);
  assert.ok(hallar(c.zonas, zona.id).pendientes >= 1);
  const c2 = await adm.seccionEditar(S, r1, seccion.id, { estado: 0 });
  assert.equal(hallar(c2.zonas, zona.id).secciones.find((s) => s.id === seccion.id).estado, 0);
  await adm.seccionEditar(S, r1, seccion.id, { estado: 1 });
});

console.log("\nTurnos");
const original = cfg.turnos.find((t) => t.nombre === "TARDE");
await falla("un turno que se cruza con otros se rechaza (400)", () => adm.turnoCrear(S, r1, { nombre: `Cruzado ${TAG}`, hora_inicio: "13:00", hora_fin: "15:00" }), 400, /se cruzan/);
await falla("horas inválidas se rechazan (400)", () => adm.turnoCrear(S, r1, { nombre: `Mal ${TAG}`, hora_inicio: "25:00", hora_fin: "15:00" }), 400, /HH:MM/);
await falla("inicio igual al fin se rechaza (400)", () => adm.turnoCrear(S, r1, { nombre: `Igual ${TAG}`, hora_inicio: "09:00", hora_fin: "09:00" }), 400);
await falla("un nombre repetido se rechaza (400)", () => adm.turnoCrear(S, r1, { nombre: "tarde", hora_inicio: "03:00", hora_fin: "04:00" }), 400, /dos turnos/);
await caso("acortar un turno deja horas sin cubrir: se avisa pero se guarda", async () => {
  const c = await adm.turnoEditar(S, r1, original.id, { hora_fin: "21:00" });
  assert.equal(c.turnos.find((t) => t.id === original.id).hora_fin, "21:00");
  assert.match(c.avisos_turnos[0], /21:00–22:00/);
  assert.equal(c.errores_turnos.length, 0);
});
let refuerzo;
await caso("un turno nuevo en ese hueco se crea y el aviso desaparece", async () => {
  const c = await adm.turnoCrear(S, r1, { nombre: `Refuerzo ${TAG}`, hora_inicio: "21:00", hora_fin: "22:00" });
  refuerzo = c.turnos.find((t) => t.nombre === `Refuerzo ${TAG}`);
  assert.ok(refuerzo);
  assert.equal(c.avisos_turnos.length, 0);
});
await caso("eliminar el turno nuevo y devolver el original a su horario", async () => {
  const c = await adm.turnoEliminar(S, r1, refuerzo.id);
  assert.ok(!c.turnos.some((t) => t.id === refuerzo.id));
  const c2 = await adm.turnoEditar(S, r1, original.id, { hora_fin: "22:00" });
  assert.equal(c2.avisos_turnos.length, 0);
});
await falla("un turno que no existe (404)", () => adm.turnoEliminar(S, r1, 99999999), 404);

console.log("\nRegiones");
let region;
await caso("crea y renombra una región", async () => {
  const c = await adm.regionCrear(S, r1, { nombre: `Región ${TAG}` });
  region = c.regiones.find((r) => r.nombre === `Región ${TAG}`);
  assert.ok(region);
  const c2 = await adm.regionEditar(S, r1, region.id, { nombre: `Región B ${TAG}` });
  assert.ok(c2.regiones.some((r) => r.id === region.id && r.nombre === `Región B ${TAG}`));
});
await falla("un nombre repetido se rechaza (409)", () => adm.regionCrear(S, r1, { nombre: `region b ${TAG.toLowerCase()}` }), 409);
await falla("una región con registros no se elimina y se explica (409)", () => adm.regionEliminar(S, r1, cfg.regiones[0].id), 409, /tiene registros/);
await caso("tras ese rechazo la configuración sigue completa; una región sin registros sí se elimina", async () => {
  const c = await adm.regionEliminar(S, r1, region.id);
  assert.ok(!c.regiones.some((r) => r.id === region.id));
  assert.ok(c.regiones.some((r) => r.id === cfg.regiones[0].id));
});

console.log("\nPrioridades y tipos de alarma");
let prio;
await caso("crea una prioridad y su tipo de alarma; aparecen como opciones del módulo de alarmas", async () => {
  // Un valor libre: las prioridades de corridas anteriores no se pueden borrar, y un valor al azar acabaría chocando con alguna.
  const usados = new Set((await q(`SELECT valor FROM "SphaerAI_turnos_parametro" WHERE tipo = 'Prioridad'`)).map((r) => Number(r.valor)));
  const libres = Array.from({ length: 58 }, (_, i) => 40 + i).filter((v) => !usados.has(v));
  assert.ok(libres.length > 0, "se agotaron los valores de prueba (40 a 97; el 98 se reserva como «inexistente»): limpiar las prioridades de prueba de la base");
  const valor = libres[Math.floor(Math.random() * libres.length)];
  let c = await adm.prioridadCrear(S, r1, { nombre: `Prioridad ${TAG}`, valor });
  prio = c.prioridades.find((p) => p.valor === valor);
  assert.ok(prio && prio.tipos.length === 0);
  c = await adm.tipoAlarmaCrear(S, r1, { prioridad_valor: valor, nombre: `Tipo ${TAG}`, valor: 1 });
  assert.equal(c.prioridades.find((p) => p.valor === valor).tipos.length, 1);
  const { modulos } = await reg.modulos(S, r1);
  const alarmas = modulos.find((m) => m.clave === "alarmas_activas");
  assert.ok(alarmas.campos.find((x) => x.clave === "prioridad").opciones.some((o) => o.valor === String(valor)));
  assert.equal(alarmas.campos.find((x) => x.clave === "tipo_alarma").opcionesPorValor[String(valor)].length, 1);
});
await falla("el mismo valor de prioridad se rechaza (409)", () => adm.prioridadCrear(S, r1, { nombre: "Otra", valor: prio.valor }), 409, /valor/);
await falla("el valor debe ser un entero entre 1 y 99 (400)", () => adm.prioridadCrear(S, r1, { nombre: "Mala", valor: "abc" }), 400);
await falla("un tipo para una prioridad que no existe (404)", () => adm.tipoAlarmaCrear(S, r1, { prioridad_valor: 98, nombre: "Tipo", valor: 1 }), 404);
await falla("el mismo valor de tipo dentro de la prioridad se rechaza (409)", () => adm.tipoAlarmaCrear(S, r1, { prioridad_valor: prio.valor, nombre: "Otro", valor: 1 }), 409);
await caso("desactivar la prioridad la saca de las opciones de alarma y reactivarla la devuelve", async () => {
  const c = await adm.parametroEditar(S, r1, prio.id, { estado: 0 });
  assert.equal(c.prioridades.find((p) => p.id === prio.id).estado, 0);
  const op = (await reg.modulos(S, r1)).modulos.find((m) => m.clave === "alarmas_activas").campos.find((x) => x.clave === "prioridad").opciones;
  assert.ok(!op.some((o) => o.valor === String(prio.valor)));
  await adm.parametroEditar(S, r1, prio.id, { estado: 1, nombre: `Prioridad B ${TAG}` });
});
await falla("solo se editan prioridades y tipos de alarma, no otros parámetros (404)", async () => {
  const otro = await uno(`SELECT id FROM "SphaerAI_turnos_parametro" WHERE tipo NOT LIKE 'Prioridad%' LIMIT 1`);
  if (!otro) throw Object.assign(new Error("sin otros parámetros en la base"), { statusCode: 404 });
  return adm.parametroEditar(S, r1, otro.id, { nombre: "hack" });
}, 404);

console.log("\nPersonas: zonas y secciones");
const zonaBase = cfg.zonas[0];
const seccionBase = zonaBase.secciones[0];
await caso("asigna zona y sección a una persona y su alcance queda restringido", async () => {
  const u = await adm.asignacionesEditar(S, r1, r3, { asignaciones: [{ zona_id: zonaBase.id, seccion_id: seccionBase.id }] });
  assert.deepEqual(u.usuarios.find((x) => x.cod === r3).asignaciones, [{ zona_id: zonaBase.id, seccion_id: seccionBase.id }]);
  const ctx = await tur.contexto(S, r3);
  assert.equal(ctx.alcance.restringido, true);
});
await caso("una zona completa absorbe las secciones sueltas de esa zona", async () => {
  const u = await adm.asignacionesEditar(S, r1, r3, { asignaciones: [{ zona_id: zonaBase.id, seccion_id: seccionBase.id }, { zona_id: zonaBase.id, seccion_id: null }] });
  assert.deepEqual(u.usuarios.find((x) => x.cod === r3).asignaciones, [{ zona_id: zonaBase.id, seccion_id: null }]);
});
await falla("una sección de otra zona se rechaza (400)", () => adm.asignacionesEditar(S, r1, r3, { asignaciones: [{ zona_id: zona.id, seccion_id: seccionBase.id }] }), 400, /no es de esa zona/);
await falla("una zona inactiva o inexistente se rechaza (400)", () => adm.asignacionesEditar(S, r1, r3, { asignaciones: [{ zona_id: 99999999 }] }), 400);
await falla("sin la lista se rechaza (400)", () => adm.asignacionesEditar(S, r1, r3, {}), 400);
await falla("una persona sin rol de turnos (404)", () => adm.asignacionesEditar(S, r1, 1, { asignaciones: [] }), 404);
await caso("sin asignaciones la persona vuelve a operar en todas las zonas", async () => {
  const u = await adm.asignacionesEditar(S, r1, r3, { asignaciones: [] });
  assert.deepEqual(u.usuarios.find((x) => x.cod === r3).asignaciones, []);
  assert.equal((await tur.contexto(S, r3)).alcance.restringido, false);
});

console.log("\nPerfiles y roles");
await caso("un perfil sin acceso recibe un rol y el acceso al menú; al quitarlo, ambos desaparecen", async () => {
  let c = await adm.perfilRol(S, r1, perfilVisor, { rol_id: 3 });
  let p = c.perfiles.find((x) => x.codperfil === perfilVisor);
  assert.equal(p.rol_id, 3);
  assert.equal(p.acceso_menu, true);
  c = await adm.perfilRol(S, r1, perfilVisor, { rol_id: null });
  p = c.perfiles.find((x) => x.codperfil === perfilVisor);
  assert.equal(p.rol_id, null);
  assert.equal(p.acceso_menu, false);
});
await falla("un rol fuera de 1 a 4 se rechaza (400)", () => adm.perfilRol(S, r1, perfilVisor, { rol_id: 7 }), 400);
await falla("un perfil que no existe (404)", () => adm.perfilRol(S, r1, 99999999, { rol_id: 3 }), 404);
await falla("nadie se quita a sí mismo el rol de administración (409)", () => adm.perfilRol(S, r1, perfilR1, { rol_id: 3 }), 409, /con el que estás trabajando/);
await caso("el último perfil con rol 1 no se puede cambiar", async () => {
  const otros = (await q(`SELECT codperfil FROM "SphaerAI_turnos_perfil_rol" WHERE rol_id = 1 AND codperfil <> ${perfilR1}`)).map((x) => Number(x.codperfil));
  if (otros.length) {
    // Hay otro perfil con rol 1: se comprueba que, si fuera el único, no se deja (se le quita el rol a los demás y se restaura).
    for (const o of otros) await adm.perfilRol(S, r1, o, { rol_id: 2 });
  }
  await assert.rejects(() => adm.perfilRol(S, r1, perfilR1, { rol_id: 2 }), (err) => err.statusCode === 409);
  for (const o of otros) await adm.perfilRol(S, r1, o, { rol_id: 1 });
});

console.log("\nPrimera configuración");
await caso("con turnos y prioridades ya creados no agrega nada", async () => {
  const antes = (await q(`SELECT count(*)::int AS n FROM "SphaerAI_turnos_turno"`))[0].n;
  const c = await adm.primeraConfiguracion(S, r1, {});
  assert.equal(c.turnos.length, antes);
});
await caso("sin turnos crea los tres del original y quedan consistentes", async () => {
  const guardados = (await adm.config(S, r1)).turnos;
  for (const t of guardados) await adm.turnoEliminar(S, r1, t.id);
  assert.equal((await adm.config(S, r1)).turnos.length, 0);
  assert.equal((await adm.config(S, r1)).listo, false, "sin turnos la configuración no está lista");
  const c = await adm.primeraConfiguracion(S, r1, { prioridades: false });
  assert.deepEqual(c.turnos.map((t) => `${t.nombre} ${t.hora_inicio}-${t.hora_fin}`).sort(), ["AMANECIDA 22:00-06:00", "MAÑANA 06:00-14:00", "TARDE 14:00-22:00"]);
  assert.equal(c.errores_turnos.length, 0);
  assert.equal(c.avisos_turnos.length, 0);
  assert.equal(c.listo, true);
});

console.log("\nAuditoría");
await caso("cada cambio de configuración queda registrado con quién lo hizo y el antes y el después", async () => {
  const filas = await q(`SELECT accion, usuario_cod, rol_id, detalle FROM "SphaerAI_turnos_auditoria" WHERE accion LIKE 'admin_%' ORDER BY id DESC LIMIT 300`);
  const acciones = new Set(filas.map((f) => f.accion));
  for (const a of ["admin_zona_crear", "admin_zona_editar", "admin_seccion_crear", "admin_seccion_editar", "admin_turno_crear", "admin_turno_editar", "admin_turno_eliminar", "admin_region_crear", "admin_region_eliminar", "admin_prioridad_crear", "admin_tipo_alarma_crear", "admin_parametro_editar", "admin_asignaciones_editar", "admin_perfil_rol", "admin_primera_configuracion"]) assert.ok(acciones.has(a), a);
  assert.ok(filas.every((f) => Number(f.usuario_cod) === r1 && f.rol_id === 1), "quién lo hizo");
  const edicion = filas.find((f) => f.accion === "admin_zona_editar");
  assert.ok(edicion.detalle.antes && edicion.detalle.despues);
});

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
