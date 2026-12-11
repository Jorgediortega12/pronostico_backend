import * as querys from "../querys/configuracion.query.js";
import { createConectionPG } from "../helpers/connections.js";
import { asegurarColumnaOrigen } from "../utils/origenPronostico.js";
import { ORIGEN_MESA, nombrePronostico, rangoDeFilas, tipoFilaSesion } from "../utils/ajustesEnvio.js";

// Escritura en las tablas de Pronósticos (horario) de una corrida aprobada de la Mesa de ajustes.
// Una sola conexión y una transacción: o queda todo (cabecera + días [+ archivo]) o nada.

const N = 24;
const sinCero = (v) => String(v);

/**
 * Registra el Excel de la Mesa también en la carpeta de Pronósticos (reportes > pronosticos > UCP > año > mes) para que la
 * sesión aparezca en la cascada MC > año > mes del modal de cargar sesión. No copia el archivo: apunta a la misma ruta.
 */
export async function registrarArchivoEnPronosticos(client, { ucp, fechaInicio, nombrearchivo }) {
  // La ruta se toma del registro que ya creó `guardarEnDescargas` (nunca del navegador). Sin Excel guardado no hay nada que enlazar.
  const previo = await client.query("SELECT path FROM archivos WHERE nombrearchivo = $1 ORDER BY codigo DESC LIMIT 1", [nombrearchivo]);
  const rutaArchivo = previo.rows[0]?.path;
  if (!rutaArchivo) return false;
  const [{ default: path }, folders, { insertFileRecord }] = await Promise.all([
    import("path"),
    import("../utils/folders.js"),
    import("../utils/reportGenerator.js"),
  ]);
  const [anio, mes] = String(fechaInicio).split("-");
  const raiz = process.env.REPORT_DIR || path.join(process.cwd(), "reportes");
  const carpeta = await folders.getOrCreatePronosticosMonthFolder(
    client,
    ucp,
    anio,
    folders.monthNameSpanish(Number(mes)),
    raiz,
  );
  await insertFileRecord(client, { nombreArchivo: nombrearchivo, rutaArchivo, codcarpeta: carpeta.codcarpeta });
  return true;
}

async function siguienteVersion(client, tabla, nombre) {
  const r = await client.query(`SELECT version FROM ${tabla} WHERE nombre = $1 ORDER BY codigo DESC LIMIT 1`, [nombre]);
  const previa = parseInt(r.rows[0]?.version, 10);
  return Number.isFinite(previa) ? previa + 1 : 1;
}

/**
 * @param {object} user  sesión del usuario (createConectionPG(user.session))
 * @param {{destino:"preview"|"sesion", ucp:string, usuario:string, filas:{fecha:string,valores:number[]}[],
 *          observacion?:string, nombrearchivo?:string}} datos
 * @returns {Promise<{codigo:number, nombre:string, version:number, destino:string, en_cascada?:boolean}>}
 */
export async function guardarEnPronosticos(
  user,
  datos,
  { conectar = createConectionPG, registrarArchivo = registrarArchivoEnPronosticos, ahora = () => new Date() } = {},
) {
  const { destino, ucp, usuario, filas } = datos;
  const esPreview = destino === "preview";
  const tabla = esPreview ? "previews" : "sesiones";
  const nombre = nombrePronostico({ ucp, destino }, filas);
  const { fechainicio, fechafin } = rangoDeFilas(filas);
  const client = conectar(user?.session);
  await client.connect();
  try {
    await client.query("BEGIN");
    await asegurarColumnaOrigen(client, tabla);
    const version = await siguienteVersion(client, tabla, nombre);
    const fecha = ahora().toISOString().replace("T", " ").slice(0, 19);

    let codigo;
    let enCascada = false;
    if (esPreview) {
      const r = await client.query(querys.agregarVersionPreview, [fecha, ucp, fechainicio, fechafin, nombre, sinCero(version), usuario]);
      codigo = r.rows[0].codigo;
      await client.query("UPDATE previews SET origen = $1 WHERE codigo = $2", [ORIGEN_MESA, codigo]);
      for (const f of filas) {
        await client.query(querys.agregarDatosPronosticoxPreview, [codigo, f.fecha, ...f.valores.map(sinCero), "P"]);
      }
    } else {
      const vacios = Array(N).fill("0");
      const r = await client.query(querys.agregarVersionSesion, [
        fecha, ucp, fechainicio, fechafin,
        "", "", "", "", "", "", "", "", // tipodatos, tendencia, dias, edicionfiltro, edicionperiodo, ediciontexto, edicionfecha, edicionsuma
        nombre, sinCero(version), usuario,
        ...vacios, // p1_diario..p24_diario
        datos.nombrearchivo ?? "", "", datos.observacion ?? "", // nombrearchivo, cargaindustrial, observacion
      ]);
      codigo = r.rows[0].codigo;
      await client.query("UPDATE sesiones SET origen = $1 WHERE codigo = $2", [ORIGEN_MESA, codigo]);
      for (const f of filas) {
        await client.query(querys.agregarDatosPronosticoxSesion, [codigo, "0", f.fecha, ...f.valores.map(sinCero), "", tipoFilaSesion(f.fecha, filas)]);
      }
      if (datos.nombrearchivo) {
        enCascada = await registrarArchivo(client, { ucp, fechaInicio: fechainicio, nombrearchivo: datos.nombrearchivo });
      }
    }
    await client.query("COMMIT");
    return { codigo: Number(codigo), nombre, version, destino, ...(esPreview ? {} : { en_cascada: Boolean(enCascada) }) };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      /* la conexión ya estaba caída */
    }
    throw error;
  } finally {
    await client.end();
  }
}
