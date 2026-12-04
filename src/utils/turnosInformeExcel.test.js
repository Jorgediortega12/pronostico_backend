import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { construirInformeExcel, fechaParaExcel, FONDO_CONSTANCIA } from "./turnosInformeExcel.js";

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const cargar = async (buffer) => {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  return libro.worksheets[0];
};
const textos = (hoja) => {
  const filas = [];
  // Al leer, las celdas combinadas repiten el valor de la principal: se colapsan los repetidos seguidos.
  hoja.eachRow((fila) =>
    filas.push(
      fila.values
        .slice(1)
        .filter((v) => v !== undefined && v !== null && v !== "")
        .map((v) => (v instanceof Date ? "FECHA" : String(v)))
        .filter((v, i, a) => i === 0 || v !== a[i - 1]),
    ),
  );
  return filas.filter((f) => f.length);
};

const base = {
  titulo: "INFORME DIARIO DE OPERACIÓN",
  meta: "Zona: CARIBE MAR · Generado: 20/11/2026 15:30",
  entrega: { nombre: "ANA TORRES", firma: null },
  recibe: { nombre: "LUIS MENDOZA", firma: null },
  secciones: [
    { bloque: "RTU PERTURBADAS", tablas: [{ cabeceras: ["Subestación", "Equipo", "Fecha inicio", "Estado", "Observaciones"], filas: [["EL CARMEN", "RTU-1", fechaParaExcel("2026-11-20T10:05:00"), "PENDIENTE", "sin comunicación"]] }] },
    { bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "SOBRECARGAS", tablas: [{ cabeceras: ["Subestación", "Elemento"], filas: [] }] },
    { bloque: "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES", subtitulo: "ACTUACIÓN DE ESQUEMAS", tablas: [{ titulo: "BOLIVAR", cabeceras: ["Elemento", "MW"], filas: [["CTO 5", 12]] }] },
  ],
};

test("fechaParaExcel conserva la hora local tal cual (sin correrla por zona horaria)", () => {
  const f = fechaParaExcel("2026-11-20T10:05:30");
  assert.equal(f.toISOString(), "2026-11-20T10:05:30.000Z");
  assert.equal(fechaParaExcel("2026-11-20 08:00").toISOString(), "2026-11-20T08:00:00.000Z");
  assert.equal(fechaParaExcel(null), null);
  assert.equal(fechaParaExcel("hoy"), null);
});

test("el informe lleva título, meta, bloques y tablas en el orden recibido", async () => {
  const hoja = await cargar(await construirInformeExcel(base));
  const t = textos(hoja);
  assert.deepEqual(t[0], ["INFORME DIARIO DE OPERACIÓN"]);
  assert.deepEqual(t[1], ["Zona: CARIBE MAR · Generado: 20/11/2026 15:30"]);
  const planos = t.flat();
  const pos = (x) => planos.indexOf(x);
  assert.ok(pos("RTU PERTURBADAS") < pos("GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES"));
  assert.ok(pos("SOBRECARGAS") < pos("ACTUACIÓN DE ESQUEMAS"));
  assert.equal(planos.filter((x) => x === "GESTIÓN Y SUPERVISIÓN DE SUBESTACIONES").length, 1, "el bloque compartido se titula una sola vez");
  assert.ok(planos.includes("BOLIVAR"), "título de tabla por región o sección");
});

test("las filas se dibujan bajo sus cabeceras; las fechas son fechas de Excel con formato", async () => {
  const hoja = await cargar(await construirInformeExcel(base));
  let filaCabecera = null;
  hoja.eachRow((fila, n) => { if (fila.getCell(1).value === "Subestación" && fila.getCell(2).value === "Equipo") filaCabecera = n; });
  assert.ok(filaCabecera);
  const datos = hoja.getRow(filaCabecera + 1);
  assert.equal(datos.getCell(1).value, "EL CARMEN");
  assert.ok(datos.getCell(3).value instanceof Date);
  assert.equal(datos.getCell(3).numFmt, "dd/mm/yyyy hh:mm");
  assert.equal(datos.getCell(3).value.toISOString(), "2026-11-20T10:05:00.000Z");
  assert.equal(datos.getCell(5).value, "sin comunicación");
});

test("una tabla sin filas dice «SIN REGISTROS.»", async () => {
  const hoja = await cargar(await construirInformeExcel(base));
  assert.ok(textos(hoja).some((f) => f[0] === "SIN REGISTROS."));
});

test("el pie dice quién entrega y quién recibe el turno", async () => {
  const hoja = await cargar(await construirInformeExcel(base));
  const planos = textos(hoja).flat();
  assert.ok(planos.includes("ENTREGA EL TURNO") && planos.includes("RECIBE EL TURNO"));
  assert.ok(planos.includes("ANA TORRES") && planos.includes("LUIS MENDOZA"));
});

test("las firmas (png o jpeg) se incluyen como imágenes; una imagen inválida se ignora", async () => {
  const con = await cargar(await construirInformeExcel({ ...base, entrega: { nombre: "A", firma: PNG_1X1 }, recibe: { nombre: "B", firma: PNG_1X1 } }));
  assert.equal(con.getImages().length, 2);
  const sin = await cargar(await construirInformeExcel({ ...base, entrega: { nombre: "A", firma: Buffer.from("no es una imagen") }, recibe: { nombre: "B", firma: null } }));
  assert.equal(sin.getImages().length, 0);
});

test("la hoja queda lista para imprimir: carta horizontal a una página de ancho", async () => {
  const hoja = await cargar(await construirInformeExcel(base));
  assert.equal(hoja.pageSetup.orientation, "landscape");
  assert.equal(hoja.pageSetup.fitToWidth, 1);
});

test("las filas de constancia salen con fondo verde claro y el informe trae la leyenda; las normales no", async () => {
  const datos = {
    ...base,
    constancias: 1,
    secciones: [
      {
        bloque: "RTU PERTURBADAS",
        tablas: [
          {
            cabeceras: ["Subestación", "Equipo"],
            filas: [["EL CARMEN", "PENDIENTE-1"], { valores: ["LA SIERRA", "FINALIZADA-1"], constancia: true }],
          },
        ],
      },
    ],
  };
  const hoja = await cargar(await construirInformeExcel(datos));
  const fila = (texto) => {
    let encontrada = null;
    hoja.eachRow((f) => {
      if (f.getCell(1).value === texto) encontrada = f;
    });
    return encontrada;
  };
  const fondo = (f) => f.getCell(1).fill?.fgColor?.argb;
  assert.equal(fondo(fila("LA SIERRA")), FONDO_CONSTANCIA);
  assert.equal(fondo(fila("EL CARMEN")), undefined);
  assert.ok(textos(hoja).some((f) => f.some((t) => /fondo verde claro/.test(t))), "debe traer la leyenda");

  const sin = await cargar(await construirInformeExcel({ ...datos, constancias: 0 }));
  assert.ok(!textos(sin).some((f) => f.some((t) => /fondo verde claro/.test(t))), "sin constancias no hay leyenda");
});
