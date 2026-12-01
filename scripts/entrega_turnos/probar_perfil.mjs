// Prueba de integración del perfil con firma: datos de contacto, subida validada de la firma y su uso en el pie del informe diario.
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario necesita SELECT en todo e INSERT/UPDATE en "SphaerAI_turnos_usuario". Escribe archivos en reportes/entrega_turnos/<base>/firmas/
// (los borra al terminar) y cambia los datos de perfil de dos personas de prueba: usar solo en una base de pruebas.
// Uso: node scripts/entrega_turnos/probar_perfil.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import TurnosPerfilService, { tipoDeImagen } from "../../src/services/turnos.perfil.service.js";
import TurnosInformeService from "../../src/services/turnos.informe.service.js";
import { createConectionPG } from "../../src/helpers/connections.js";
import { RAIZ, claveEmpresa } from "../../src/utils/turnosArchivos.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const per = TurnosPerfilService.getInstance();
const inf = TurnosInformeService.getInstance();
const uno = async (sql) => (await createConectionPG(S).query(sql)).rows[0];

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
const ajeno = Number((await uno(`SELECT cod FROM usu_usuario WHERE codperfil IS NULL OR codperfil NOT IN (SELECT codperfil FROM "SphaerAI_turnos_perfil_rol") ORDER BY cod LIMIT 1`)).cod);

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("JFIF-contenido-de-prueba")]);
const archivo = (buffer) => ({ buffer });
const existe = async (rel) => fs.access(`${RAIZ}/${rel}`).then(() => true, () => false);
const carpeta = `${claveEmpresa(S)}/firmas`;
const rutaGuardada = async (cod) => (await uno(`SELECT firma_imagen FROM "SphaerAI_turnos_usuario" WHERE usuario_cod=${cod}`))?.firma_imagen;

console.log(`Usuarios: rol1=${r1} rol3=${r3} sinRol=${ajeno}\n`);

console.log("Detección del tipo de imagen");
await caso("se reconoce por el contenido, no por el nombre", () => {
  assert.deepEqual(tipoDeImagen(PNG), { extension: "png", mime: "image/png" });
  assert.deepEqual(tipoDeImagen(JPG), { extension: "jpg", mime: "image/jpeg" });
  for (const x of [Buffer.from("<svg onload=alert(1)>"), Buffer.from("GIF89a...."), Buffer.from("%PDF-1.4"), Buffer.alloc(2), null, undefined]) assert.equal(tipoDeImagen(x), null);
});

console.log("\nPerfil");
await falla("sin rol de turnos no hay acceso (403)", () => per.obtener(S, ajeno), 403);
await caso("muestra quién es, su rol y si tiene firma", async () => {
  const p = await per.obtener(S, r3);
  assert.ok(p.usuario.nombre && p.usuario.usuario && p.usuario.rol);
  assert.equal(typeof p.tiene_firma, "boolean");
});
await caso("guarda los datos de contacto recortados; vacío es «sin dato»; se leen igual", async () => {
  const p = await per.guardarDatos(S, r3, { extension: " 2345 ", direccion: "Calle 1 # 2-3", departamento: "", ciudad: "Barranquilla" });
  assert.deepEqual(p.datos, { extension: "2345", direccion: "Calle 1 # 2-3", departamento: "", ciudad: "Barranquilla" });
  assert.deepEqual((await per.obtener(S, r3)).datos, p.datos);
  const limpio = await per.guardarDatos(S, r3, {});
  assert.deepEqual(limpio.datos, { extension: "", direccion: "", departamento: "", ciudad: "" });
});
await falla("un dato demasiado largo se rechaza (400)", () => per.guardarDatos(S, r3, { extension: "12345678901" }), 400, /extensión/);
await falla("una ciudad demasiado larga se rechaza (400)", () => per.guardarDatos(S, r3, { ciudad: "x".repeat(101) }), 400, /ciudad/);

console.log("\nFirma");
await falla("sin archivo (400)", () => per.subirFirma(S, r3, undefined), 400, /imagen/);
await falla("un archivo que no es PNG ni JPG se rechaza aunque diga serlo (400)", () => per.subirFirma(S, r3, { buffer: Buffer.from("<svg onload=alert(1)></svg>"), mimetype: "image/png", originalname: "firma.png" }), 400, /PNG o JPG/);
await falla("más de 1 MB (400)", () => per.subirFirma(S, r3, archivo(Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]))), 400, /1 MB/);
await caso("una firma PNG se guarda por persona y se puede ver", async () => {
  const p = await per.subirFirma(S, r3, archivo(PNG));
  assert.equal(p.tiene_firma, true);
  const ruta = await rutaGuardada(r3);
  assert.equal(ruta, `${carpeta}/${r3}.png`);
  assert.ok(await existe(ruta));
  const f = await per.leerFirma(S, r3);
  assert.equal(f.mime, "image/png");
  assert.deepEqual(f.buffer, PNG);
});
await caso("subir una firma JPG reemplaza la PNG (queda un solo archivo)", async () => {
  await per.subirFirma(S, r3, archivo(JPG));
  const ruta = await rutaGuardada(r3);
  assert.equal(ruta, `${carpeta}/${r3}.jpg`);
  assert.ok(await existe(ruta));
  assert.ok(!(await existe(`${carpeta}/${r3}.png`)), "la anterior se borró");
  assert.equal((await per.leerFirma(S, r3)).mime, "image/jpeg");
});
await caso("guardar los datos de contacto no borra la firma", async () => {
  await per.guardarDatos(S, r3, { extension: "99" });
  assert.equal((await per.obtener(S, r3)).tiene_firma, true);
  await per.guardarDatos(S, r3, {});
});
await caso("cada persona ve solo su firma", async () => {
  await assert.rejects(() => per.leerFirma(S, r1), (err) => err.statusCode === 404);
});
await caso("la firma sale en el pie del informe diario de quien entrega", async () => {
  await per.subirFirma(S, r1, archivo(PNG));
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load((await inf.generar(S, r1, { zona_id: 2 })).buffer);
  assert.equal(libro.worksheets[0].getImages().length, 1);
  await per.quitarFirma(S, r1);
  const sin = new ExcelJS.Workbook();
  await sin.xlsx.load((await inf.generar(S, r1, { zona_id: 2 })).buffer);
  assert.equal(sin.worksheets[0].getImages().length, 0);
});
await caso("quitar la firma borra el archivo y deja de verse", async () => {
  const p = await per.quitarFirma(S, r3);
  assert.equal(p.tiene_firma, false);
  assert.ok(!(await existe(`${carpeta}/${r3}.jpg`)));
  await assert.rejects(() => per.leerFirma(S, r3), (err) => err.statusCode === 404);
  assert.equal(await rutaGuardada(r3), null);
});

// Por si una corrida anterior quedó a medias.
for (const cod of [r1, r3]) for (const ext of ["png", "jpg"]) await fs.rm(`${RAIZ}/${carpeta}/${cod}.${ext}`, { force: true });

console.log(`\n${process.exitCode ? "HAY FALLAS" : "TODO OK"} (${ok} casos correctos)`);
process.exit(process.exitCode ?? 0);
