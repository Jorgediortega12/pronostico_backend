// Auditoría COR: filtros, detalle legible y Excel. Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import ExcelJS from "exceljs";
import { condiciones, listar } from "../querys/turnos.auditoria.query.js";
import { construirFila, describirDetalle, esAccion, filtroDeModulo, leerFiltros, referencia } from "./turnosAuditoria.js";
import { construirAuditoriaExcel, textoSeguro } from "./turnosAuditoriaExcel.js";

const ctx = {
  zonas: new Map([[1, "Norte"]]),
  secciones: new Map([[2, "Bolivar"]]),
  usuarios: new Map([[5, "Jairo Gómez"]]),
  roles: new Map([[1, "Responsable COR"], [2, "Jefe de turno COR"]]),
  abribles: new Set(["eventos:7"]),
  entregasAbribles: new Set([3]),
};

test("todas las acciones que el módulo registra tienen nombre en lenguaje claro", () => {
  const carpeta = new URL("../services/", import.meta.url);
  const codigo = readdirSync(carpeta).filter((f) => /^turnos\..*\.js$/.test(f)).map((f) => readFileSync(new URL(f, carpeta), "utf8")).join("\n");
  const acciones = new Set([
    ...[...codigo.matchAll(/accion: "([a-z_]+)"/g)].map((m) => m[1]),
    ...[...codigo.matchAll(/#auditar\(con, \w+, "([a-z_]+)"/g)].map((m) => m[1]),
    "anulacion", "habilitacion",
  ]);
  assert.ok(acciones.size > 30);
  assert.deepEqual([...acciones].filter((a) => !esAccion(a)), []);
});

test("los filtros van como parámetros y las fechas son días de Colombia sin transformar la columna", () => {
  const { where, params } = condiciones({ desde: "2026-12-01", hasta: "2026-12-31", usuarioCod: 5, accion: "creacion", modulo: filtroDeModulo("eventos") });
  assert.deepEqual(params, ["2026-12-01", "2026-12-31", 5, "creacion", "eventos"]);
  assert.match(where, /a\.fecha >= \(\$1::date::timestamp AT TIME ZONE 'America\/Bogota'\)/);
  assert.match(where, /a\.fecha < \(\(\$2::date \+ 1\)::timestamp AT TIME ZONE 'America\/Bogota'\)/);
  const { sql, params: p } = listar({}, { limite: 25, offset: 50 });
  assert.ok(!/WHERE/.test(sql));
  assert.match(sql, /ORDER BY a\.fecha DESC, a\.id DESC/);
  assert.deepEqual(p, [25, 50]);
});

test("un área filtra lo que no es de un módulo de registro", () => {
  assert.match(condiciones({ modulo: filtroDeModulo("configuracion") }).where, /a\.modulo IS NULL AND a\.accion LIKE 'admin/);
  assert.deepEqual(condiciones({ modulo: filtroDeModulo("entregas") }).params, [["transferencia", "recepcion"]]);
  assert.equal(filtroDeModulo("constructor"), null);
});

test("los filtros mal formados se rechazan", () => {
  for (const mala of [{ desde: "ayer" }, { desde: "2026-02-31" }, { desde: "2026-12-02", hasta: "2026-12-01" }, { usuario: "1 OR 1=1" }, { accion: "borrar_todo" }, { modulo: "x" }]) {
    assert.throws(() => leerFiltros(mala), (e) => e.statusCode === 400, JSON.stringify(mala));
  }
  assert.deepEqual(leerFiltros({ desde: "", usuario: "" }), {});
});

test("una edición muestra antes y después con el nombre de cada campo", () => {
  const { cambios } = describirDetalle({ accion: "edicion", modulo: "eventos", detalle: { cambios: { subestacion: ["A", "B"], fechainicio: ["2026-12-07T07:56:00", "2026-12-07T09:00:00"], revisado: [null, 0] } } }, ctx);
  assert.deepEqual(cambios, [
    { etiqueta: "Subestación", antes: "A", despues: "B" },
    { etiqueta: "Fecha inicial", antes: "07/12/2026 07:56", despues: "07/12/2026 09:00" },
  ]);
});

test("el detalle solo muestra lo previsto: nada de rutas, contraseñas ni campos desconocidos", () => {
  const secreto = { ruta: "/srv/informes/x.xlsx", password: "clave123", firma_imagen: "firmas/1.png" };
  for (const accion of ["recepcion", "inicio_turno", "transferencia", "admin_zona_crear", "admin_catalogo_importar", "admin_perfil_rol", "accion_nueva"]) {
    const salida = JSON.stringify(describirDetalle({ accion, detalle: { ...secreto, informe_id: 9, numero: 1 } }, ctx));
    assert.ok(!/srv|clave123|firmas/.test(salida), accion);
  }
});

test("transferencia y cambios de configuración se leen con nombres, no con números", () => {
  const t = describirDetalle({ accion: "transferencia", detalle: { destinatario: 5, turno: "DIA", zona_id: 1, seccion_id: 2, tareas: [{ modulo: "eventos", id: 7 }], con_nota: true } }, ctx);
  assert.equal(t.resumen, "A Jairo Gómez · turno DIA · Norte / Bolivar · 1 tarea (Eventos: N.º 7) · con nota de relevo");
  const r = describirDetalle({ accion: "admin_perfil_rol", detalle: { perfil: "Jefes", antes: null, despues: 2 } }, ctx);
  assert.deepEqual(r.cambios, [{ etiqueta: "Rol en Entrega de turnos", antes: "Sin acceso", despues: "Jefe de turno COR" }]);
});

test("el enlace solo sale cuando el registro o la entrega se puede abrir", () => {
  assert.deepEqual(referencia({ modulo: "eventos", registro_id: 7 }, ctx), { texto: "Evento N.º 7", ruta: "eventos/7" });
  assert.equal(referencia({ modulo: "eventos", registro_id: 8 }, ctx).ruta, null);
  assert.deepEqual(referencia({ entrega_id: "3", entrega_numero: 12 }, ctx), { texto: "Entrega N.º 12", ruta: "entregas/3" });
  assert.equal(referencia({ accion: "admin_zona_crear", registro_id: 4 }, ctx), null);
});

test("el Excel no convierte lo escrito en fórmulas y avisa cuando va recortado", async () => {
  assert.equal(textoSeguro('=HYPERLINK("http://x")'), "'=HYPERLINK(\"http://x\")");
  assert.equal(textoSeguro("@SUM(1)"), "'@SUM(1)");
  assert.equal(textoSeguro("Norte"), "Norte");
  const filas = [construirFila({ id: 1, fecha: "2026-12-07T12:00:00Z", usuario_cod: 5, usuario_nombre: "=1+1", rol_id: 1, accion: "admin_zona_crear", detalle: { nombre: "Norte" } }, ctx)];
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await construirAuditoriaExcel({ filas, total: 9, filtros: "Sin filtros.", generado: "07/12/2026 08:00" }));
  const hoja = libro.worksheets[0];
  assert.match(hoja.getCell("A3").value, /hay 9 acciones.*solo las 1 más recientes/);
  assert.equal(hoja.getCell("A5").value.toISOString(), "2026-12-07T07:00:00.000Z");
  assert.equal(hoja.getCell("B5").value, "'=1+1");
  assert.equal(hoja.getCell("B5").type, ExcelJS.ValueType.String);
});
