// Arma el Excel de una corrida aprobada de la Mesa de ajustes (RunOut de EPM). Sin BD ni disco: se prueba en tests/ajustes.descargas.test.js.
// Tolerante: cualquier campo ausente o con forma inesperada se deja vacío en lugar de lanzar.
import ExcelJS from "exceljs";

const N_PERIODOS = 24;
const VERDE_OSCURO = "FF00703D";
const FORMATO_MW = "#,##0.0";

const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const lista = (v) => (Array.isArray(v) ? v : []);
const MAX_CELDA = 32000; // Excel admite 32767 caracteres por celda
const texto = (v) => {
  const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > MAX_CELDA ? s.slice(0, MAX_CELDA) : s;
};
const numero = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Nombre de hoja válido en Excel (<=31, sin []:*?/\), único dentro del libro. */
function nombreHoja(libro, base, porDefecto) {
  const sinApostrofos = (s) => s.replace(/^'+|'+$/g, "").trim();
  const limpio =
    sinApostrofos(sinApostrofos(String(base ?? "").replace(/[\[\]:*?/\\]/g, " ").trim()).slice(0, 31)) || porDefecto;
  // Excel compara sin distinguir mayúsculas; "Eventos" se crea al final y "History" está reservado.
  const usados = new Set(libro.worksheets.map((h) => h.name.toLowerCase()));
  usados.add("eventos");
  usados.add("history");
  let nombre = limpio;
  for (let i = 2; usados.has(nombre.toLowerCase()); i++) nombre = `${limpio.slice(0, 28)} ${i}`;
  return nombre;
}

const cabecera = (fila) => {
  fila.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_OSCURO } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
};

const periodos = () => Array.from({ length: N_PERIODOS }, (_, i) => `P${i + 1}`);

/** Tabla fecha x 24 periodos (+ total del día si hay algún valor). null/ausente -> celda vacía. */
function tablaCurvas(hoja, curvas, { congelar = true } = {}) {
  hoja.addRow(["Fecha", ...periodos(), "Total día"]);
  cabecera(hoja.lastRow);
  const fechas = esObjeto(curvas) ? Object.keys(curvas).sort() : [];
  for (const fecha of fechas) {
    const valores = Array.from({ length: N_PERIODOS }, (_, i) => numero(lista(curvas[fecha])[i]));
    const hay = valores.some((v) => v !== null);
    const fila = hoja.addRow([fecha, ...valores, hay ? valores.reduce((a, v) => a + (v ?? 0), 0) : null]);
    for (let c = 2; c <= N_PERIODOS + 2; c++) fila.getCell(c).numFmt = FORMATO_MW;
  }
  hoja.getColumn(1).width = 13;
  for (let c = 2; c <= N_PERIODOS + 1; c++) hoja.getColumn(c).width = 10;
  hoja.getColumn(N_PERIODOS + 2).width = 13;
  if (congelar) hoja.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];
  return fechas.length;
}

function tablaAlertas(hoja, alertas) {
  hoja.addRow(["Nivel", "Código", "Mensaje", "Fechas"]);
  cabecera(hoja.lastRow);
  for (const a of lista(alertas)) {
    const o = esObjeto(a) ? a : { mensaje: a };
    hoja.addRow([texto(o.nivel), texto(o.codigo), texto(o.mensaje), lista(o.fechas).map(texto).join(", ")]);
  }
}

/** Evento `aprobar` más reciente (o undefined). */
const eventoAprobar = (eventos) => [...lista(eventos)].reverse().find((e) => esObjeto(e) && e.accion === "aprobar");

/**
 * @param {object} corrida RunOut de EPM (meta, steps, final_curves, bloqueos, eventos).
 * @returns {ExcelJS.Workbook}
 */
export function construirLibro(corrida) {
  const run = esObjeto(corrida) ? corrida : {};
  const meta = esObjeto(run.meta) ? run.meta : {};
  const extras = esObjeto(meta.extras) ? meta.extras : {};
  const libro = new ExcelJS.Workbook();
  libro.creator = "Sphere - Mesa de ajustes";
  libro.created = new Date();

  // --- Resumen ---
  const resumen = libro.addWorksheet("Resumen");
  resumen.columns = [{ width: 30 }, { width: 60 }, { width: 40 }, { width: 40 }];
  resumen.addRow(["Mesa de ajustes - corrida aprobada"]).font = { bold: true, size: 14 };
  resumen.addRow([]);
  const datos = [
    ["UCP", meta.ucp],
    ["Semana (inicio)", meta.semana_inicio],
    ["Versión", meta.version],
    ["Versión del modelo", meta.modelo_version],
    ["Estado", meta.estado],
    ["Aprobado por", meta.approved_by],
    ["Fecha de aprobación", meta.approved_at],
    ["Creado por", meta.creado_por],
  ];
  if (extras.fuente_base !== undefined && extras.fuente_base !== null) datos.push(["Fuente de la base", extras.fuente_base]);
  for (const [k, v] of datos) {
    const fila = resumen.addRow([k, texto(v)]);
    fila.getCell(1).font = { bold: true };
  }

  const aprobar = eventoAprobar(run.eventos);
  const detalle = esObjeto(aprobar?.detalle) ? aprobar.detalle : {};
  if (aprobar?.motivo) {
    resumen.addRow([]);
    resumen.addRow(["Motivo de aprobación", texto(aprobar.motivo)]).getCell(1).font = { bold: true };
  }
  const alertasVigentes = lista(detalle.warnings_vigentes ?? detalle.alertas_vigentes ?? detalle.alertas);
  const justificadas = lista(detalle.excepciones_justificadas);
  resumen.addRow([]);
  resumen.addRow(["Excepciones justificadas"]).font = { bold: true };
  if (justificadas.length) justificadas.forEach((c) => resumen.addRow(["", texto(c)]));
  else resumen.addRow(["", "(ninguna)"]);
  resumen.addRow([]);
  resumen.addRow(["Alertas vigentes"]).font = { bold: true };
  if (alertasVigentes.length) tablaAlertas(resumen, alertasVigentes);
  else resumen.addRow(["", "(sin información en el evento de aprobación)"]);

  // --- Curva final ---
  const hojaFinal = libro.addWorksheet("Curva final");
  tablaCurvas(hojaFinal, run.final_curves);

  // --- Una hoja por paso ---
  for (const paso of lista(run.steps)) {
    const p = esObjeto(paso) ? paso : {};
    const hoja = libro.addWorksheet(nombreHoja(libro, p.paso, `Paso ${texto(p.orden) || libro.worksheets.length}`));
    hoja.addRow(["Paso", texto(p.paso)]).getCell(1).font = { bold: true };
    hoja.addRow(["Estado", texto(p.estado)]).getCell(1).font = { bold: true };
    hoja.addRow([]);
    tablaCurvas(hoja, p.curves, { congelar: false });
    hoja.addRow([]);
    hoja.addRow(["Alertas"]).font = { bold: true };
    if (lista(p.alerts).length) tablaAlertas(hoja, p.alerts);
    else hoja.addRow(["(sin alertas)"]);
  }

  // --- Eventos ---
  const hojaEventos = libro.addWorksheet("Eventos");
  hojaEventos.columns = [{ width: 22 }, { width: 22 }, { width: 22 }, { width: 10 }, { width: 10 }, { width: 40 }, { width: 70 }];
  hojaEventos.addRow(["Fecha/hora", "Usuario", "Acción", "Paso", "Versión", "Motivo", "Detalle"]);
  cabecera(hojaEventos.lastRow);
  for (const e of lista(run.eventos)) {
    const o = esObjeto(e) ? e : {};
    hojaEventos.addRow([texto(o.ts), texto(o.usuario), texto(o.accion), texto(o.paso), texto(o.version), texto(o.motivo), texto(o.detalle)]);
  }
  hojaEventos.views = [{ state: "frozen", ySplit: 1 }];

  return libro;
}

export default construirLibro;
