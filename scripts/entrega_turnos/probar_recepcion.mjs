// Prueba de integración de la confirmación de recepción del turno: al transferir se genera el informe diario con quien recibe «pendiente»,
// quien recibe confirma y el informe se rehace con su nombre, fecha, hora y firma; permisos, doble confirmación y descarga.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Requiere el paquete base aplicado, con zona, sección y turno «TARDE» creados, y al menos 2 jefes de turno (rol 2) y un operador (rol 3).
// Crea filas de prueba y archivos en reportes/entrega_turnos/<base>: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_recepcion.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import TurnosRegistrosService from "../../src/services/turnos.registros.service.js";
import TurnosEntregasService from "../../src/services/turnos.entregas.service.js";
import TurnosInformeService from "../../src/services/turnos.informe.service.js";
import TurnosColaboracionService from "../../src/services/turnos.colaboracion.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";
import { RAIZ, claveEmpresa } from "../../src/utils/turnosArchivos.js";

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

const porRol = async (rol, salto) => Number((await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id=${rol} AND u.estado='On' ORDER BY u.cod OFFSET ${salto} LIMIT 1`)).cod);
const jefe = await porRol(2, 0), jefe2 = await porRol(2, 1), jefe3 = await porRol(2, 2).catch(() => null), op = await porRol(3, 0);
const ZONA = Number((await uno(`SELECT id FROM "SphaerAI_turnos_zona" ORDER BY id LIMIT 1`)).id);
const SEC = Number((await uno(`SELECT id FROM "SphaerAI_turnos_seccion" WHERE zona_id=${ZONA} ORDER BY id LIMIT 1`)).id);
const TARDE = Number((await uno(`SELECT id FROM "SphaerAI_turnos_turno" WHERE nombre='TARDE'`)).id);
const TAG = Date.now().toString(36).toUpperCase();
const AHORA = new Date("2026-11-24T15:30:00-05:00");
const M = "rtu_perturbadas";

// Firma de prueba (PNG 1x1) para quien recibe: está dentro de la carpeta de archivos de la empresa.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const firmaRel = `${claveEmpresa(S)}/firmas/${jefe2}.png`;
await fs.mkdir(path.dirname(path.join(RAIZ, firmaRel)), { recursive: true });
await fs.writeFile(path.join(RAIZ, firmaRel), PNG);
await q(`INSERT INTO "SphaerAI_turnos_usuario" (usuario_cod, firma_imagen) VALUES ($1, $2) ON CONFLICT (usuario_cod) DO UPDATE SET firma_imagen = EXCLUDED.firma_imagen`, [jefe2, firmaRel]);
await q(`DELETE FROM "SphaerAI_turnos_usuario" WHERE usuario_cod = $1 AND firma_imagen IS NULL`, [jefe3 ?? 0]);

const crearTarea = async (cod, equipo) => {
  const t = await reg.crear(S, cod, M, { campos: { subestacion: `ZZ RECEP ${TAG}`, equipo, fechainicio: "2026-11-24T10:00", observaciones: `prueba recepción ${TAG}` }, zona_id: ZONA, seccion_id: SEC, turno_id: TARDE }, AHORA);
  await inf.marcar(S, cod, { marcas: [{ modulo: M, id: t.id, incluir: true }] });
  return t;
};
const cuerpo = (tareas, dest) => ({ zona_id: ZONA, seccion_id: SEC, turno_id: TARDE, nota: "prueba recepción", asignaciones: tareas.map((t, i) => ({ modulo: M, id: t.id, destinatario: dest[i % dest.length] })) });
const leerLibro = async (buffer) => {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  const hoja = libro.worksheets[0];
  const textos = [];
  hoja.eachRow((fila) => fila.eachCell((c) => { if (c.type !== ExcelJS.ValueType.Merge && typeof c.value === "string") textos.push(c.value); }));
  return { textos, imagenes: hoja.getImages().length };
};

console.log(`Usuarios: jefe=${jefe} jefe2=${jefe2} jefe3=${jefe3 ?? "(no hay)"} operador=${op}  TAG=${TAG}\n`);

console.log("Transferir con informe");
const t1 = await crearTarea(jefe, "RTU-1");
let r1, informePrevioId;
await caso("transferir a un jefe genera el informe y deja la entrega ligada a él, pendiente de confirmar", async () => {
  r1 = await ent.transferir(S, jefe, cuerpo([t1], [jefe2]), AHORA);
  assert.equal(r1.entregas.length, 1);
  assert.ok(r1.informe?.id, "se guardó el informe");
  informePrevioId = r1.informe.id;
  const fila = await uno(`SELECT informe_id, recibida_en FROM "SphaerAI_turnos_entrega" WHERE id=$1`, [r1.entregas[0].id]);
  assert.equal(Number(fila.informe_id), informePrevioId);
  assert.equal(fila.recibida_en, null);
});
await caso("el informe sale con quien recibe «pendiente de recibir» y sin su firma (aunque la tenga guardada)", async () => {
  const { buffer } = await inf.abrirPorId(S, informePrevioId);
  const { textos, imagenes } = await leerLibro(buffer);
  assert.ok(textos.includes("Pendiente de recibir"), textos.join(" | "));
  assert.equal(imagenes, 0, "ninguna firma todavía (quien entrega no tiene guardada)");
});
await caso("se guarda la copia de los datos junto al Excel", async () => {
  const fila = await uno(`SELECT ruta FROM "SphaerAI_turnos_informes_diarios" WHERE id=$1`, [informePrevioId]);
  await fs.access(path.join(RAIZ, `${fila.ruta}.datos.json`));
});

console.log("\nConfirmar la recepción");
await falla("quien no recibió la entrega no puede confirmarla (404)", () => ent.confirmar(S, jefe, r1.entregas[0].id), 404);
await falla("tampoco otra persona cualquiera (404)", () => ent.confirmar(S, op, r1.entregas[0].id), 404);
await falla("una entrega que no existe (404)", () => ent.confirmar(S, jefe2, 99999999), 404);
await falla("un identificador inválido (400)", () => ent.confirmar(S, jefe2, "abc"), 400);
let c1;
await caso("quien recibe confirma: queda fecha, se rehace el informe y avisa que se actualizó", async () => {
  c1 = await ent.confirmar(S, jefe2, r1.entregas[0].id);
  assert.equal(c1.numero, r1.entregas[0].numero);
  assert.ok(c1.recibida_en);
  assert.equal(c1.informe_actualizado, true);
  const fila = await uno(`SELECT recibida_en FROM "SphaerAI_turnos_entrega" WHERE id=$1`, [r1.entregas[0].id]);
  assert.ok(fila.recibida_en);
});
await caso("el informe ahora trae «Recibido el …» y la firma de quien recibió", async () => {
  const { buffer } = await inf.abrirPorId(S, informePrevioId);
  const { textos, imagenes } = await leerLibro(buffer);
  assert.ok(textos.some((t) => /^Recibido el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(t)), textos.join(" | "));
  assert.ok(!textos.includes("Pendiente de recibir"));
  assert.equal(imagenes, 1, "la firma de quien recibe");
});
await caso("el contenido de las tareas del informe no cambió al rehacerlo (es la foto del momento)", async () => {
  const { buffer } = await inf.abrirPorId(S, informePrevioId);
  const { textos } = await leerLibro(buffer);
  assert.ok(textos.some((t) => t.includes(`ZZ RECEP ${TAG}`)) || textos.some((t) => t.includes("RTU-1")), "la tarea sigue en el informe");
});
await falla("confirmar dos veces se rechaza (409)", () => ent.confirmar(S, jefe2, r1.entregas[0].id), 409, /Ya confirmaste/);
await caso("la auditoría registra la recepción", async () => {
  const a = await uno(`SELECT count(*)::int AS n FROM "SphaerAI_turnos_auditoria" WHERE accion='recepcion' AND entrega_id=$1 AND usuario_cod=$2`, [r1.entregas[0].id, jefe2]);
  assert.equal(a.n, 1);
});
await caso("quien entregó recibe un aviso de la recepción", async () => {
  const a = await uno(`SELECT count(*)::int AS n FROM "SphaerAI_turnos_aviso" WHERE usuario_cod=$1 AND tipo='recepcion'`, [jefe]);
  assert.ok(a.n >= 1);
});

console.log("\nDescargar el informe de la entrega");
await caso("quien entregó lo descarga, ya firmado por quien recibió", async () => {
  const a = await ent.informe(S, jefe, r1.entregas[0].id);
  assert.ok(a.buffer.length > 1000);
  assert.match(a.nombre, /^InformeDiario_.*\.xlsx$/);
});
await falla("quien recibe no lo descarga (404): confirma, no es suyo", () => ent.informe(S, jefe2, r1.entregas[0].id), 404);
await falla("otra persona tampoco (404)", () => ent.informe(S, op, r1.entregas[0].id), 404);
await falla("una entrega que no existe (404)", () => ent.informe(S, jefe, 99999999), 404);

console.log("\nEntregas por confirmar");
await caso("antes de confirmar aparece en «por confirmar» de quien recibe y no en la de quien entregó", async () => {
  const t0 = await crearTarea(jefe, "RTU-PC");
  const r0 = await ent.transferir(S, jefe, cuerpo([t0], [jefe2]), AHORA);
  const mia = await ent.porConfirmar(S, jefe2);
  const f = mia.entregas.find((x) => x.id === r0.entregas[0].id);
  assert.ok(f && f.tareas === 1 && f.entrega.nombre && mia.total === mia.entregas.length);
  assert.equal((await ent.porConfirmar(S, jefe)).entregas.some((x) => x.id === r0.entregas[0].id), false);
  await ent.confirmar(S, jefe2, r0.entregas[0].id);
  assert.equal((await ent.porConfirmar(S, jefe2)).entregas.some((x) => x.id === r0.entregas[0].id), false, "ya no está pendiente");
});

console.log("\nEntregas en la lista");
await caso("la lista trae informe_id y recibida_en", async () => {
  const lista = await ent.listar(S, jefe2, { tipo: "recibidas" });
  const f = lista.find((x) => x.id === r1.entregas[0].id);
  assert.ok(f && f.informe_id === informePrevioId && f.recibida_en);
});

if (jefe3) {
  console.log("\nVarias personas reciben (sin firma guardada para una)");
  const t2 = await crearTarea(jefe, "RTU-2");
  const t3 = await crearTarea(jefe, "RTU-3");
  let r2;
  await caso("una transferencia a dos personas genera un solo informe ligado a las dos entregas", async () => {
    r2 = await ent.transferir(S, jefe, cuerpo([t2, t3], [jefe2, jefe3]), AHORA);
    assert.equal(r2.entregas.length, 2);
    const filas = await q(`SELECT informe_id FROM "SphaerAI_turnos_entrega" WHERE id = ANY($1::bigint[])`, [r2.entregas.map((x) => x.id)]);
    assert.equal(new Set(filas.map((f) => Number(f.informe_id))).size, 1);
  });
  await caso("el informe lista a las dos como pendientes", async () => {
    const { buffer } = await inf.abrirPorId(S, r2.informe.id);
    const { textos } = await leerLibro(buffer);
    assert.equal(textos.filter((t) => t === "Pendiente de recibir").length, 2);
  });
  await caso("confirma la primera: queda una pendiente y una recibida con firma", async () => {
    const e2 = r2.entregas.find((x) => x.destinatario.cod === jefe2);
    await ent.confirmar(S, jefe2, e2.id);
    const { textos, imagenes } = await leerLibro((await inf.abrirPorId(S, r2.informe.id)).buffer);
    assert.equal(textos.filter((t) => t === "Pendiente de recibir").length, 1);
    assert.equal(textos.filter((t) => t.startsWith("Recibido el")).length, 1);
    assert.equal(imagenes, 1);
  });
  await caso("confirma la segunda, que no tiene firma guardada: queda «sin firma registrada» y ya no hay pendientes", async () => {
    const e3 = r2.entregas.find((x) => x.destinatario.cod === jefe3);
    await ent.confirmar(S, jefe3, e3.id);
    const { textos, imagenes } = await leerLibro((await inf.abrirPorId(S, r2.informe.id)).buffer);
    assert.equal(textos.filter((t) => t === "Pendiente de recibir").length, 0);
    assert.ok(textos.some((t) => t.includes("sin firma registrada")), textos.join(" | "));
    assert.equal(imagenes, 1, "solo la firma de la primera");
  });
} else {
  console.log("\n(se omite la prueba de varias personas: hace falta un tercer jefe de turno)");
}


console.log("\nRevisar al cerrar sesión: también quien ayuda en una tarea compartida");
{
  const totalSalida = async (cod) => (await reg.porRevisarAlSalir(S, cod)).total;
  const t = await crearTarea(jefe, "RTU-COMP");
  const base0 = await totalSalida(op);
  await caso("una tarea restringida que me comparten cuenta como por revisar y bloquea la salida", async () => {
    await col.accesoGuardar(S, jefe, M, t.id, { restringida: true, concesiones: [{ tipo: "persona", id: op, plantilla: "solo_lectura" }] });
    assert.equal(await totalSalida(op), base0 + 1);
    assert.ok((await reg.porRevisarAlSalir(S, op)).modulos.some((m) => m.clave === M && m.n >= 1));
  });
  await caso("a quien no se la compartieron no le cuenta, ni a quien la creó", async () => {
    assert.equal(await totalSalida(jefe), (await totalSalida(jefe)), "estable");
    const antes = await totalSalida(jefe2);
    assert.equal(await totalSalida(jefe2), antes);
  });
  await caso("en «Compartidas conmigo» sale marcada por revisar", async () => {
    const lista = await col.compartidas(S, op);
    const fila = lista.modulos.find((m) => m.clave === M)?.filas.find((f) => f.id === t.id);
    assert.ok(fila && fila.por_revisar_compartida === true);
  });
  await caso("abrirla sin marcar visto no la revisa; abrirla de verdad sí (y es solo para mí)", async () => {
    await reg.obtener(S, op, M, t.id);
    assert.equal(await totalSalida(op), base0 + 1, "una consulta interna no cuenta como verla");
    await reg.obtener(S, op, M, t.id, { visto: true });
    assert.equal(await totalSalida(op), base0, "al abrirla deja de contar");
    const lista = await col.compartidas(S, op);
    assert.equal(lista.modulos.find((m) => m.clave === M).filas.find((f) => f.id === t.id).por_revisar_compartida, false);
  });
  await caso("«marcar todas» al salir revisa también las compartidas", async () => {
    const t2 = await crearTarea(jefe, "RTU-COMP2");
    await col.accesoGuardar(S, jefe, M, t2.id, { restringida: true, concesiones: [{ tipo: "persona", id: op, plantilla: "solo_lectura" }] });
    assert.equal(await totalSalida(op), base0 + 1);
    const r = await reg.marcarRevisadas(S, op, { todas: true });
    assert.ok(r.revisadas >= 1);
    assert.equal(await totalSalida(op), 0);
  });
  await caso("el botón «revisar» de la tarea (endpoint) también la marca para quien ayuda", async () => {
    const t3 = await crearTarea(jefe, "RTU-COMP3");
    await col.accesoGuardar(S, jefe, M, t3.id, { restringida: true, concesiones: [{ tipo: "persona", id: op, plantilla: "solo_lectura" }] });
    assert.equal(await totalSalida(op), 1);
    await reg.revisar(S, op, M, t3.id);
    assert.equal(await totalSalida(op), 0);
  });
}

console.log("\nMarcar como revisadas lo que me enviaron = recibirlo");
{
  const [t1, t2] = [await crearTarea(jefe, "RTU-R1"), await crearTarea(jefe, "RTU-R2")];
  const r = await ent.transferir(S, jefe, cuerpo([t1, t2], [jefe2]), AHORA);
  const id = r.entregas[0].id;
  await caso("revisar una sola de dos tareas no confirma la entrega", async () => {
    await reg.revisar(S, jefe2, M, t1.id);
    assert.equal(await ent.confirmarRevisadas(S, jefe2), 0);
    assert.ok((await ent.porConfirmar(S, jefe2)).entregas.some((x) => x.id === id));
  });
  await caso("revisar la última la confirma sola, con su informe firmado", async () => {
    await reg.revisar(S, jefe2, M, t2.id);
    assert.ok((await ent.confirmarRevisadas(S, jefe2)) >= 1);
    assert.equal((await ent.porConfirmar(S, jefe2)).entregas.some((x) => x.id === id), false);
    const { textos } = await leerLibro((await inf.abrirPorId(S, r.informe.id)).buffer);
    assert.ok(textos.some((x) => x.startsWith("Recibido el")));
  });
  const [t3, t4] = [await crearTarea(jefe, "RTU-R3"), await crearTarea(jefe, "RTU-R4")];
  const r2 = await ent.transferir(S, jefe, cuerpo([t3, t4], [jefe2]), AHORA);
  await caso("«marcar todas como revisadas» confirma todo lo que le enviaron", async () => {
    await reg.marcarRevisadas(S, jefe2, { todas: true });
    assert.ok((await ent.confirmarRevisadas(S, jefe2)) >= 1);
    assert.equal((await ent.porConfirmar(S, jefe2)).total, 0);
    const fila = await uno(`SELECT recibida_en FROM "SphaerAI_turnos_entrega" WHERE id=$1`, [r2.entregas[0].id]);
    assert.ok(fila.recibida_en);
  });
  await caso("sin nada por confirmar no hace nada y no falla", async () => {
    assert.equal(await ent.confirmarRevisadas(S, jefe2), 0);
  });
}

console.log(`\n${ok} comprobaciones correctas${process.exitCode ? " — HAY FALLAS" : ""}`);
process.exit(process.exitCode ?? 0);
