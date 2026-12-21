import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";
import { construirInformePdf, textoDeCelda } from "./turnosInformePdf.js";
import { fechaParaExcel } from "./turnosInformeExcel.js";

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const VERDE_CONSTANCIA = /0\.839\d* 0\.941\d* 0\.874\d* scn/;

/** Contenido (operadores) y líneas de texto de cada página de un PDF hecho con pdfkit y fuentes incorporadas. */
const paginas = (pdf) => {
  const crudo = pdf.toString("latin1");
  const salida = [];
  for (const m of crudo.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    let contenido;
    try {
      contenido = inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
    } catch {
      continue;
    }
    if (!contenido.includes(" TJ")) continue;
    const textos = [...contenido.matchAll(/\[([^\]]*)\] TJ/g)].map((t) => [...t[1].matchAll(/<([0-9a-f]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join(""));
    salida.push({ contenido, textos });
  }
  return salida;
};

const base = {
  titulo: "INFORME DIARIO DE OPERACIÓN",
  meta: "Zona: CARIBE MAR · Generado: 20/11/2026 15:30",
  entrega: { nombre: "ANA TORRES", firma: null },
  recibe: { nombre: "LUIS MENDOZA", firma: null },
  secciones: [
    { bloque: "RTU PERTURBADAS", tablas: [{ cabeceras: ["Subestación", "Equipo", "Fecha inicio", "Estado", "Observaciones"], filas: [["EL CARMEN", "RTU-1", fechaParaExcel("2026-11-20T10:05:00"), "PENDIENTE", "sin comunicación"]] }] },
    { bloque: "GESTIÓN DE SUBESTACIONES", subtitulo: "SOBRECARGAS", tablas: [{ cabeceras: ["Subestación", "Elemento"], filas: [] }] },
    { bloque: "GESTIÓN DE SUBESTACIONES", subtitulo: "ACTUACIÓN DE ESQUEMAS", tablas: [{ titulo: "BOLIVAR", cabeceras: ["Elemento", "MW"], filas: [["CTO 5", 12]] }] },
  ],
};

test("el PDF lleva el mismo contenido que el Excel, en el mismo orden y en carta horizontal", async () => {
  const pdf = await construirInformePdf(base);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(pdf.toString("latin1"), /\/MediaBox \[0 0 792 612\]/);
  const [unica, ...resto] = paginas(pdf);
  assert.equal(resto.length, 0);
  const t = unica.textos;
  const orden = [
    "INFORME DIARIO DE OPERACIÓN", base.meta, "RTU PERTURBADAS", "Subestación", "EL CARMEN", "20/11/2026 10:05", "sin comunicación",
    "GESTIÓN DE SUBESTACIONES", "SOBRECARGAS", "SIN REGISTROS.", "ACTUACIÓN DE ESQUEMAS", "BOLIVAR", "CTO 5", "12", "ENTREGA EL TURNO", "RECIBE EL TURNO", "ANA TORRES", "LUIS MENDOZA",
  ];
  let desde = 0;
  for (const x of orden) {
    const i = t.indexOf(x, desde);
    assert.ok(i >= 0, `falta o está fuera de orden: ${x}`);
    desde = i + 1;
  }
  assert.equal(t.filter((x) => x === "GESTIÓN DE SUBESTACIONES").length, 1, "el bloque compartido se titula una sola vez");
});

test("las constancias salen con fondo verde claro y leyenda; sin ellas no", async () => {
  const con = paginas(await construirInformePdf({ ...base, constancias: 1, secciones: [{ bloque: "B", tablas: [{ cabeceras: ["A"], filas: [{ valores: ["FINALIZADA"], constancia: true }] }] }] }));
  assert.match(con[0].contenido, VERDE_CONSTANCIA);
  assert.ok(con[0].textos.some((t) => t.includes("fondo verde claro")));
  const sin = paginas(await construirInformePdf(base));
  assert.doesNotMatch(sin[0].contenido, VERDE_CONSTANCIA);
  assert.ok(!sin[0].textos.some((t) => t.includes("fondo verde claro")));
});

test("con muchas filas las cabeceras se repiten en cada página y ningún texto se pierde", async () => {
  const filas = Array.from({ length: 120 }, (_, i) => [`SE-${i}`, `observación número ${i}`]);
  const larguisimo = Array.from({ length: 1500 }, (_, i) => `p${i}`).join(" ");
  filas.push(["SE-LARGA", larguisimo], ["SE-CADENA", "X".repeat(900)]);
  const p = paginas(await construirInformePdf({ ...base, secciones: [{ bloque: "B", tablas: [{ cabeceras: ["Subestación", "Observaciones"], filas }] }] }));
  assert.ok(p.length >= 4, `páginas: ${p.length}`);
  // Todas menos, quizá, la última (que puede llevar solo el pie) repiten las cabeceras.
  for (const pagina of p.slice(0, -1)) assert.ok(pagina.textos.includes("Subestación") && pagina.textos.includes("Observaciones"));
  const todo = p.flatMap((x) => x.textos).join(" ");
  for (let i = 0; i < 120; i++) assert.ok(todo.includes(`observación número ${i}`), `fila ${i}`);
  const palabras = new Set(todo.split(" "));
  for (let i = 0; i < 1500; i++) assert.ok(palabras.has(`p${i}`), `palabra ${i}`);
  assert.equal(p.flatMap((x) => x.textos).join("").replace(/[^X]/g, "").length, 900);
});

test("varias personas reciben: cada una con su nombre y estado; quien entrega sale una sola vez", async () => {
  const recibe = Array.from({ length: 9 }, (_, i) => ({ nombre: `PERSONA ${i}`, firma: PNG_1X1, nota: "Pendiente de recibir" }));
  const p = paginas(await construirInformePdf({ ...base, entrega: { nombre: "ANA TORRES", firma: PNG_1X1 }, recibe }));
  const t = p.flatMap((x) => x.textos);
  assert.equal(t.filter((x) => x === "ANA TORRES").length, 1);
  assert.equal(t.filter((x) => x === "ENTREGA EL TURNO").length, 1);
  assert.equal(t.filter((x) => x === "Pendiente de recibir").length, 9);
  for (let i = 0; i < 9; i++) assert.ok(t.includes(`PERSONA ${i}`));
});

test("una firma dañada o que no es imagen se omite sin romper el informe", async () => {
  const danado = Buffer.from(PNG_1X1);
  danado.fill(0xff, 41, 52); // datos comprimidos corruptos
  for (const firma of [danado, PNG_1X1.subarray(0, 30), Buffer.from("no es una imagen"), Buffer.from([0xff, 0xd8, 0, 0])]) {
    const pdf = await construirInformePdf({ ...base, entrega: { nombre: "A", firma } });
    assert.doesNotMatch(pdf.toString("latin1"), /\/Subtype \/Image/);
  }
  const bueno = await construirInformePdf({ ...base, entrega: { nombre: "A", firma: PNG_1X1 } });
  assert.match(bueno.toString("latin1"), /\/Subtype \/Image/);
});

/** PNG armado a mano (pdfkit no comprueba el CRC, se deja en cero). `datos` son las filas sin comprimir, cada una con su byte de filtro. */
const png = ({ ancho = 2, alto = 2, bits = 8, tipo = 6, entrelazado = 0, datos, transparencia }) => {
  const parte = (nombre, cuerpo) => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(cuerpo.length);
    return Buffer.concat([largo, Buffer.from(nombre), cuerpo, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr.set([bits, tipo, 0, 0, entrelazado], 8);
  return Buffer.concat([
    PNG_1X1.subarray(0, 8),
    parte("IHDR", ihdr),
    ...(tipo === 3 ? [parte("PLTE", Buffer.from([0, 0, 0, 255, 255, 255]))] : []),
    ...(transparencia ? [parte("tRNS", transparencia)] : []),
    parte("IDAT", deflateSync(Buffer.from(datos))),
    parte("IEND", Buffer.alloc(0)),
  ]);
};
/** 2x2 RGBA: cada fila es el byte de filtro y 8 bytes de píxeles. */
const filasRgba = (filtro1, filtro2 = 0) => [filtro1, 0, 0, 0, 255, 0, 0, 0, 255, filtro2, 0, 0, 0, 255, 0, 0, 0, 255];

// pdfkit descomprime las imágenes con transparencia en segundo plano: si una de estas se colara, el proceso entero terminaría.
test("una firma que se descomprime pero no se puede decodificar se omite sin tumbar el proceso", async () => {
  const invalidas = {
    "filtro inválido": png({ datos: filasRgba(9) }),
    "filtro inválido en la segunda fila": png({ datos: filasRgba(0, 5) }),
    "datos de menos": png({ datos: filasRgba(0).slice(0, 10) }),
    "datos de más": png({ datos: [...filasRgba(0), 0] }),
    "entrelazado corrupto": png({ entrelazado: 1, datos: filasRgba(9) }),
    "profundidad que no existe para RGBA": png({ bits: 4, datos: filasRgba(0) }),
    "paleta de 4 bits con transparencia": png({ ancho: 3, alto: 1, bits: 4, tipo: 3, transparencia: Buffer.from([0]), datos: [0, 0x01, 0x00] }),
  };
  for (const [caso, firma] of Object.entries(invalidas)) {
    const pdf = await construirInformePdf({ ...base, entrega: { nombre: "A", firma } });
    assert.doesNotMatch(pdf.toString("latin1"), /\/Subtype \/Image/, caso);
  }
  const validas = {
    "RGBA": png({ datos: filasRgba(1, 4) }),
    "paleta de 8 bits con transparencia": png({ tipo: 3, transparencia: Buffer.from([0]), datos: [0, 0, 1, 2, 1, 0] }),
    "gris de 1 bit": png({ ancho: 9, alto: 1, bits: 1, tipo: 0, datos: [0, 0xaa, 0x80] }),
  };
  for (const [caso, firma] of Object.entries(validas)) {
    const pdf = await construirInformePdf({ ...base, entrega: { nombre: "A", firma } });
    assert.match(pdf.toString("latin1"), /\/Subtype \/Image/, caso);
  }
});

test("los caracteres que la fuente no tiene se sustituyen", () => {
  assert.equal(textoDeCelda("línea 1\r\nA → B ≥ 5\t✅"), "línea 1\nA -> B >= 5 ?");
  assert.equal(textoDeCelda(null), "");
  assert.equal(textoDeCelda(fechaParaExcel("2026-01-05T07:08:00")), "05/01/2026 07:08");
});
