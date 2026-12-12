// Sesiones de Demanda pronóstico: Excel puro y servicio con dobles (sin BD ni disco).
import { test } from "node:test";
import assert from "node:assert/strict";
import { construirLibro, nombreArchivoSesion, valoresPorMes, variacionesDeFilas } from "../src/utils/demandaInformeExcel.js";
import { crearServicioSesiones, SesionError } from "../src/services/demanda.sesiones.js";

const historico = [
  { year: 2025, month: 1, value: "100000000" },
  { year: 2025, month: 2, value: "110000000" },
  { year: 2025, month: 12, value: "200000000" },
];
const filas = [
  { fecha: "2026-01-01", valor: 220000000, tipo: "NORMAL" },
  { fecha: "2026-02-01", valor: 99000000, tipo: "NIÑO" },
];

test("nombreArchivoSesion: sin acentos ni caracteres peligrosos", () => {
  assert.equal(nombreArchivoSesion({ nombre: "Demanda ñandú 2026/../x", version: 2 }), "DP_Demanda_nandu_2026_.._x_v2.xlsx".replace("_.._", "_._"));
  assert.equal(nombreArchivoSesion({ nombre: "", version: 1 }), "DP_sesion_v1.xlsx");
  assert.ok(!nombreArchivoSesion({ nombre: "../../etc/passwd", version: 1 }).includes("/"));
});

test("variaciones: contra el mes anterior (enero usa diciembre) y el mismo mes del año anterior", () => {
  const [ene, feb] = variacionesDeFilas(filas, valoresPorMes(historico, filas));
  assert.ok(Math.abs(ene.vsMesAnterior - (220 / 200 - 1)) < 1e-9);
  assert.ok(Math.abs(ene.vsAnioAnterior - 1.2) < 1e-9);
  assert.ok(Math.abs(feb.vsMesAnterior - (99 / 220 - 1)) < 1e-9);
  assert.ok(Math.abs(feb.vsAnioAnterior - (99 / 110 - 1)) < 1e-9);
});

test("variaciones: sin base queda null", () => {
  const [f] = variacionesDeFilas([{ fecha: "2030-05-01", valor: 5 }], new Map());
  assert.equal(f.vsMesAnterior, null);
  assert.equal(f.vsAnioAnterior, null);
});

test("construirLibro: hojas esperadas, GWh y variación", () => {
  const libro = construirLibro({ nombre: "S", version: 1 }, filas, historico);
  assert.deepEqual(libro.worksheets.map((h) => h.name), ["Resumen", "Mensual (GWh)", "Pronóstico"]);
  const hoja = libro.getWorksheet("Pronóstico");
  assert.equal(hoja.rowCount, 3);
  assert.equal(hoja.getRow(2).getCell(2).value, 220);
  assert.ok(Math.abs(hoja.getRow(2).getCell(5).value - 1.2) < 1e-9);
  const mensual = libro.getWorksheet("Mensual (GWh)");
  assert.equal(mensual.getRow(2).getCell(1).value, 2026);
  assert.equal(mensual.getRow(2).getCell(2).value, 220);
  assert.equal(mensual.getRow(2).getCell(14).value, null, "año incompleto: sin total");
});

const body = () => ({ nombre: "  Mi sesión ", model_id: 7, start_date: "2026-01-01", end_date: "2026-02-28", dates: ["2026-01", "2026-02"], values: [220000000, 99000000], climate_type: ["NORMAL", "NIÑO"] });
const user = { session: { host: "h", basededatos: "d" }, userId: 5 };

const modeloFalso = (extra = {}) => {
  const llamadas = { insert: [], archivo: [] };
  return {
    llamadas,
    checkModelExists: async () => true,
    insertSesion: async (_s, datos, dates, values) => {
      llamadas.insert.push({ datos, dates, values });
      return { id: 11, version: 3, created_at: new Date("2026-12-11T10:00:00Z") };
    },
    getMonthlyDemandBeforeDate: async () => historico,
    setSesionArchivo: async (_s, id, archivo) => llamadas.archivo.push([id, archivo]),
    ...extra,
  };
};

test("guardar: crea la sesión, normaliza fechas y registra el Excel", async () => {
  const model = modeloFalso();
  const excel = [];
  const svc = crearServicioSesiones({ model, guardarExcel: async (u, libro, archivo, inicio) => (excel.push({ archivo, inicio, hojas: libro.worksheets.length }), { archivo, ruta: `~/x/${archivo}` }) });
  const r = await svc.guardar(user, body());
  assert.equal(r.sesion_id, 11);
  assert.equal(r.version, 3);
  assert.equal(r.nombre, "Mi sesión");
  assert.deepEqual(model.llamadas.insert[0].dates, ["2026-01-01", "2026-02-01"]);
  assert.equal(model.llamadas.insert[0].datos.userId, 5);
  assert.deepEqual(r.descarga, { ok: true, archivo: "DP_Mi_sesion_v3.xlsx", ruta: "~/x/DP_Mi_sesion_v3.xlsx" });
  assert.deepEqual(excel, [{ archivo: "DP_Mi_sesion_v3.xlsx", inicio: "2026-01-01", hojas: 3 }]);
  assert.deepEqual(model.llamadas.archivo, [[11, "DP_Mi_sesion_v3.xlsx"]]);
});

test("guardar: la instantánea de la pantalla llega al modelo", async () => {
  const model = modeloFalso();
  const svc = crearServicioSesiones({ model, guardarExcel: async () => ({ ruta: "x" }) });
  const datos = { chart: [{ name: "2025-12-01", real: 734.8 }], crec: [] };
  await svc.guardar(user, { ...body(), datos });
  assert.deepEqual(model.llamadas.insert[0].datos.datos, datos);
});

test("guardar: si falla el Excel, la sesión queda guardada y se informa", async () => {
  const svc = crearServicioSesiones({ model: modeloFalso(), guardarExcel: async () => { throw new Error("disco lleno /secreto"); } });
  const r = await svc.guardar(user, body());
  assert.equal(r.sesion_id, 11);
  assert.deepEqual(r.descarga, { ok: false, error: "No se pudo guardar el Excel en Descargas" });
});

test("guardar: valida nombre, valores y modelo", async () => {
  const svc = crearServicioSesiones({ model: modeloFalso({ checkModelExists: async () => false }), guardarExcel: async () => ({}) });
  await assert.rejects(() => svc.guardar(user, { ...body(), nombre: "  " }), SesionError);
  await assert.rejects(() => svc.guardar(user, { ...body(), values: [1] }), SesionError);
  await assert.rejects(() => svc.guardar(user, body()), /modelo/);
});

test("listar: incluye el primer mes pronosticado", async () => {
  const svc = crearServicioSesiones({ model: modeloFalso({ listSesiones: async () => [{ id: 1, nombre: "S", version: 1, start_date: "2025-12-31", end_date: "2026-12-31", primer_mes: "2026-01-01", created_at: "x" }] }) });
  const [s] = await svc.listar(user.session);
  assert.equal(s.primer_mes, "2026-01-01");
});

test("cargar: devuelve valores y 404 si no existe", async () => {
  const model = modeloFalso({
    getSesionById: async (_s, id) => (id === 1 ? { id: 1, nombre: "S", version: 2, model_id: null, start_date: "2026-01-01", end_date: "2026-02-28", observacion: null } : null),
    getSesionValues: async () => [{ date: "2026-01-01", value: "5", climate_type: "NORMAL" }],
    getMonthlyDemandBeforeDate: async (_s, anio, mes) => (anio === 2026 && mes === 1 ? [{ year: 2025, month: 12, value: "200" }] : []),
  });
  const svc = crearServicioSesiones({ model });
  const s = await svc.cargar(user.session, 1);
  assert.deepEqual([s.dates, s.values, s.start_date], [["2026-01-01"], [5], "2026-01-01"]);
  assert.deepEqual([s.date_values_for_table, s.demand_values_for_table], [["2025-12-01"], [200]], "trae la demanda real previa");
  assert.equal(s.datos, null);
  await assert.rejects(() => svc.cargar(user.session, 2), (e) => e.status === 404);
});
