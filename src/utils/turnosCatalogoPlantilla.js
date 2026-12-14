// Plantilla en blanco del catálogo de activos (la que se descarga desde Configuración → Catálogo de activos).
// Tiene las mismas hojas y encabezados que lee la importación (turnosCatalogoExcel.js) y una fila de ejemplo en cada hoja.
// Las filas de ejemplo llevan la empresa «EJEMPLO»: si se sube la plantilla sin tocar, no se importa nada; al llenarla se pone el nombre de la empresa real.
import ExcelJS from "exceljs";

export const EMPRESA_EJEMPLO = "EJEMPLO";

const COLOR_ENCABEZADO = "FF009653";
const COLOR_EJEMPLO = "FFF3FBF6";

const HOJAS = [
  {
    nombre: "Subestaciones",
    titulo: "SUBESTACIONES",
    nota: "Una fila por subestación. «Sector eléctrico» es la sección de Entrega de turnos y «Zona» es su zona. Si dejas la zona vacía en alguna fila, se toma la de otras filas del mismo sector.",
    columnas: [
      ["Empresa", 12], ["Código SE", 12], ["Subestación", 26], ["Departamento", 16], ["Municipio", 18], ["Zona", 14], ["Sector eléctrico", 18],
    ],
    ejemplo: [EMPRESA_EJEMPLO, "20000001", "SUBESTACION DE EJEMPLO", "BOLÍVAR", "CARTAGENA", "BOLIVAR", "BOLIVAR NORTE"],
  },
  {
    nombre: "Circuitos y Líneas",
    titulo: "CIRCUITOS Y LÍNEAS",
    nota: "Una fila por circuito o línea. «Subestación» debe estar escrita igual que en la hoja Subestaciones. Tipo: «Circuito 13.8 kV», «Circuito 34.5 kV», «Línea 34.5 kV» o «Línea STR».",
    columnas: [["Empresa", 12], ["Subestación", 26], ["Tipo", 18], ["Circuito / Línea", 26], ["Código", 14], ["Tensión (kV)", 13]],
    ejemplos: [
      [EMPRESA_EJEMPLO, "SUBESTACION DE EJEMPLO", "Circuito 13.8 kV", "EJEMPLO 1", "10000001", 13.8],
      [EMPRESA_EJEMPLO, "SUBESTACION DE EJEMPLO", "Línea 34.5 kV", "LINEA DE EJEMPLO", "10000002", 34.5],
    ],
  },
  {
    nombre: "Transformadores",
    titulo: "TRANSFORMADORES",
    nota: "Una fila por transformador. «Subestación» debe estar escrita igual que en la hoja Subestaciones.",
    columnas: [["Empresa", 12], ["Subestación", 26], ["Transformador / devanado", 34], ["Código", 14]],
    ejemplo: [EMPRESA_EJEMPLO, "SUBESTACION DE EJEMPLO", "EJEMPLO T1 20 MVA 34.5/13.8 kV", "T-EJ-01"],
  },
];

const LEEME = [
  "PLANTILLA DEL CATÁLOGO DE ACTIVOS",
  "",
  "Cómo llenarla",
  "1. En cada hoja hay una fila de ejemplo (empresa «EJEMPLO»). Bórrala o reemplázala por tus datos.",
  "2. En la columna «Empresa» escribe el nombre de tu empresa (por ejemplo AFINIA). Al importar se pide esa misma empresa: las filas de otras empresas se ignoran.",
  "3. Primero llena «Subestaciones»; los circuitos, líneas y transformadores se ligan a su subestación por el nombre, escrito igual.",
  "4. No cambies los encabezados de la tercera fila ni el nombre de las hojas.",
  "5. Sube el archivo en Configuración → Catálogo de activos → Importar. Puedes repetirlo: lo que ya existe no se duplica y nada se borra.",
  "",
  "Qué crea la importación",
  "• Zonas y secciones (sector eléctrico) que falten, con sus subestaciones.",
  "• Circuitos, líneas y transformadores de cada subestación.",
  "• Esos datos alimentan las listas de Subestación, Circuito/Línea y Elemento en los registros de turnos.",
];

/** El libro de la plantilla como Buffer .xlsx. */
export const construirPlantilla = async () => {
  const libro = new ExcelJS.Workbook();
  libro.creator = "SphaerAI";

  const leeme = libro.addWorksheet("Léeme", { views: [{ showGridLines: false }] });
  leeme.getColumn(1).width = 120;
  LEEME.forEach((t, i) => {
    const celda = leeme.getCell(i + 1, 1);
    celda.value = t;
    celda.alignment = { wrapText: true, vertical: "top" };
    if (i === 0) celda.font = { bold: true, size: 14, color: { argb: COLOR_ENCABEZADO } };
    else if (t === "Cómo llenarla" || t === "Qué crea la importación") celda.font = { bold: true };
  });

  for (const h of HOJAS) {
    const ws = libro.addWorksheet(h.nombre, { views: [{ state: "frozen", ySplit: 3 }] });
    ws.getCell(1, 1).value = h.titulo;
    ws.getCell(1, 1).font = { bold: true, size: 13 };
    ws.getCell(2, 1).value = h.nota;
    ws.getCell(2, 1).font = { italic: true, color: { argb: "FF6B7280" } };
    h.columnas.forEach(([nombre, ancho], i) => {
      ws.getColumn(i + 1).width = ancho;
      const c = ws.getCell(3, i + 1);
      c.value = nombre;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_ENCABEZADO } };
      c.alignment = { vertical: "middle", horizontal: "left" };
    });
    for (const [n, fila] of (h.ejemplos ?? [h.ejemplo]).entries()) {
      fila.forEach((v, i) => {
        const c = ws.getCell(4 + n, i + 1);
        c.value = v;
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_EJEMPLO } };
        c.font = { color: { argb: "FF6B7280" } };
      });
    }
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
};

export const NOMBRE_PLANTILLA = "Plantilla_Catalogo_de_activos.xlsx";
