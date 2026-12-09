// Excel de la corrida aprobada -> Descargas: libro puro, guardado tras aprobar y tolerancia a fallos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { levantar, pedir, UUID, epmFalso, curva } from "./ajustes.helpers.js";
import { construirLibro } from "../src/utils/ajustesInformeExcel.js";

const PASOS = ["base", "referencia", "nivel", "forma", "control", "especiales"];
const dias = Array.from({ length: 7 }, (_, i) => `2026-11-${String(23 + i).padStart(2, "0")}`);
const porDia = (c = curva()) => Object.fromEntries(dias.map((d) => [d, c]));

const corridaAprobada = () => ({
  meta: { ucp: "Antioquia", semana_inicio: "2026-11-23", version: 3, modelo_version: "m1", estado: "aprobada", approved_by: "Ana", approved_at: "2026-11-22T10:00:00", creado_por: "Ana", extras: { fuente_base: "modelo" } },
  steps: PASOS.map((paso, i) => ({ orden: i + 1, paso, estado: "aplicado", params: {}, curves: porDia(), alerts: [{ nivel: "warning", codigo: "X", mensaje: "m", fechas: [dias[0]] }] })),
  final_curves: { ...porDia(), [dias[6]]: [...curva().slice(0, 23), null] },
  bloqueos: [],
  eventos: [{ usuario: "Ana", accion: "aprobar", motivo: "ok", version: 3, ts: "2026-11-22T10:00:00", detalle: { excepciones_justificadas: ["X"] } }],
});

const aprobarBody = { version_esperada: 3, motivo: "ok" };

async function con(fn, opts) {
  const ctx = await levantar(opts);
  try {
    await fn(ctx);
  } finally {
    await ctx.cerrar();
  }
}

test("construirLibro: hojas esperadas y 7x24 valores en Curva final", () => {
  const libro = construirLibro(corridaAprobada());
  assert.deepEqual(libro.worksheets.map((h) => h.name), ["Resumen", "Curva final", ...PASOS, "Eventos"]);
  const hoja = libro.getWorksheet("Curva final");
  assert.equal(hoja.rowCount, 8);
  let valores = 0;
  for (let r = 2; r <= 8; r++) for (let c = 2; c <= 25; c++) if (typeof hoja.getRow(r).getCell(c).value === "number") valores++;
  assert.equal(valores, 7 * 24 - 1, "el null queda vacío");
  assert.equal(hoja.getRow(8).getCell(25).value, null);
});

test("construirLibro: corrida con campos ausentes no lanza", () => {
  for (const c of [undefined, null, {}, { meta: null, steps: [null, {}, { paso: "base", curves: { a: null } }], final_curves: { "2026-11-23": null }, eventos: [null, 1] }]) {
    const libro = construirLibro(c);
    assert.ok(libro.getWorksheet("Resumen") && libro.getWorksheet("Curva final") && libro.getWorksheet("Eventos"));
  }
});

test("aprobar OK guarda exactamente 1 archivo y lo informa en data.descarga", () => {
  const guardados = [];
  const guardarEnDescargas = async (_user, corrida) => {
    const nombre = `MA_${corrida.meta.ucp}_${corrida.meta.semana_inicio}_v${corrida.meta.version}.xlsx`;
    guardados.push(nombre);
    return { archivo: nombre, ruta: `~/reportes/mesa_ajustes/${nombre}` };
  };
  return con(
    async ({ url }) => {
      const r = await pedir(url, "POST", `/corridas/${UUID}/aprobar`, aprobarBody);
      assert.equal(r.status, 200);
      assert.deepEqual(guardados, ["MA_Antioquia_2026-11-23_v3.xlsx"]);
      assert.equal(r.json.success, true);
      assert.deepEqual(r.json.data.descarga, { ok: true, archivo: guardados[0], ruta: `~/reportes/mesa_ajustes/${guardados[0]}` });
      assert.equal(r.json.data.meta.ucp, "Antioquia", "data sigue siendo la corrida");
      assert.equal(Object.keys(r.json.data.final_curves).length, 7);
    },
    { epm: epmFalso(() => ({ status: 200, json: corridaAprobada() })), guardarEnDescargas },
  );
});

test("si el guardado falla, la aprobación sigue en 200 con descarga.ok=false", () =>
  con(
    async ({ url }) => {
      const r = await pedir(url, "POST", `/corridas/${UUID}/aprobar`, aprobarBody);
      assert.equal(r.status, 200);
      assert.equal(r.json.data.descarga.ok, false);
      assert.equal(r.json.data.descarga.error, "No se pudo guardar el Excel en Descargas");
      assert.equal(r.json.data.meta.estado, "aprobada");
    },
    {
      epm: epmFalso(() => ({ status: 200, json: corridaAprobada() })),
      guardarEnDescargas: async () => {
        throw new Error("disco lleno");
      },
    },
  ));

for (const status of [409, 422]) {
  test(`EPM ${status} en aprobar: no se llama al guardado`, () => {
    let llamadas = 0;
    return con(
      async ({ url }) => {
        const r = await pedir(url, "POST", `/corridas/${UUID}/aprobar`, aprobarBody);
        assert.equal(r.status, status);
        assert.equal(llamadas, 0);
      },
      {
        epm: epmFalso(() => ({ status, json: { detail: "no" } })),
        guardarEnDescargas: async () => {
          llamadas++;
          return { archivo: "x", ruta: "x" };
        },
      },
    );
  });
}

// --- Saneado, errores y casos límite -------------------------------------------------------------
test("guardarEnDescargas: ucp con ../ o / se sanea en archivo y carpeta", async () => {
  const { mkdtemp, rm, readdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { guardarEnDescargas } = await import("../src/services/ajustes.service.js");
  const raiz = await mkdtemp(join(tmpdir(), "ma-"));
  const previo = process.env.REPORT_DIR;
  process.env.REPORT_DIR = raiz;
  try {
    for (const ucp of ["../x", "a/b", ".."]) {
      const consultas = [];
      const cliente = {
        connect: async () => {},
        end: async () => {},
        query: async (sql, params) => {
          consultas.push(params?.[0]);
          return { rows: [{ codigo: 1, nombre: params?.[0] ?? "x" }] };
        },
      };
      const corrida = { ...corridaAprobada(), meta: { ...corridaAprobada().meta, ucp } };
      const { archivo, ruta } = await guardarEnDescargas({ session: {} }, corrida, { conectar: () => cliente });
      assert.ok(!archivo.includes("..") && !/[\/]/.test(archivo), archivo);
      assert.ok(!ruta.split("mesa_ajustes/")[1].includes(".."), `ruta sin .. : ${ruta}`);
      const carpetaUcp = consultas.find((c) => typeof c === "string" && /^(x|ab|UCP)$/.test(c));
      assert.ok(carpetaUcp && !carpetaUcp.includes("..") && !/[\/]/.test(carpetaUcp), `carpeta ${carpetaUcp}`);
      const hijos = await readdir(join(raiz, "mesa_ajustes"));
      assert.ok(hijos.every((h) => !h.includes("..")), hijos.join(","));
    }
  } finally {
    if (previo === undefined) delete process.env.REPORT_DIR;
    else process.env.REPORT_DIR = previo;
    await rm(raiz, { recursive: true, force: true });
  }
});

test("el error del guardado no expone detalles (ruta) en descarga.error", () =>
  con(
    async ({ url }) => {
      const r = await pedir(url, "POST", `/corridas/${UUID}/aprobar`, aprobarBody);
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.data.descarga, { ok: false, error: "No se pudo guardar el Excel en Descargas" });
      assert.ok(!JSON.stringify(r.json).includes("secreto"));
    },
    {
      epm: epmFalso(() => ({ status: 200, json: corridaAprobada() })),
      guardarEnDescargas: async () => {
        throw new Error("ENOENT C:\secreto\ruta\archivo.xlsx");
      },
    },
  ));

test("data sin meta: no se llama al guardado y se informa descarga.ok=false", () => {
  let llamadas = 0;
  return con(
    async ({ url }) => {
      const r = await pedir(url, "POST", `/corridas/${UUID}/aprobar`, aprobarBody);
      assert.equal(r.status, 200);
      assert.equal(llamadas, 0);
      assert.deepEqual(r.json.data.descarga, { ok: false, error: "Corrida sin datos para guardar" });
    },
    {
      epm: epmFalso(() => ({ status: 200, json: { estado: "aprobada" } })),
      guardarEnDescargas: async () => {
        llamadas++;
        return { archivo: "x", ruta: "x" };
      },
    },
  );
});

test("construirLibro: nombres de paso reservados/duplicados y detalle enorme no lanzan", () => {
  const nombres = ["resumen", "curva final", "Eventos", "History", "history", "'x'", "RESUMEN"];
  const corrida = corridaAprobada();
  corrida.steps = nombres.map((paso, i) => ({ orden: i + 1, paso, estado: "aplicado", curves: porDia(), alerts: [] }));
  corrida.eventos = [{ usuario: "Ana", accion: "aprobar", ts: "t", detalle: { texto: "x".repeat(40000) } }];
  const libro = construirLibro(corrida);
  const hojas = libro.worksheets.map((h) => h.name.toLowerCase());
  assert.equal(new Set(hojas).size, hojas.length, "nombres únicos sin distinguir mayúsculas");
  assert.equal(libro.worksheets.filter((h) => h.name === "Eventos").length, 1);
  assert.ok(!hojas.includes("history"));
  const detalle = libro.getWorksheet("Eventos").getRow(2).getCell(7).value;
  assert.ok(String(detalle).length <= 32000);
});

test("getOrCreateAjustesMonthFolder rechaza un ucp que escapa de la raíz", async () => {
  const { getOrCreateAjustesMonthFolder } = await import("../src/utils/folders.js");
  const cliente = { query: async (_s, p) => ({ rows: [{ codigo: 1, nombre: p?.[0] ?? "x" }] }) };
  await assert.rejects(getOrCreateAjustesMonthFolder(cliente, "../..", "2026-11-23"), /fuera de la raíz/);
});
