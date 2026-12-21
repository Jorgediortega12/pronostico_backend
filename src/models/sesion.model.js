import * as querys from "../querys/sesion.query.js";
import Logger from "../helpers/logger.js";
import colors from "colors";
import { asegurarColumnaOrigenTolerante } from "../utils/origenPronostico.js";
import pkg from "pg";
const { Client } = pkg;
import dotenv from "dotenv";
dotenv.config();

export default class SesionModel {
  static instance;

  static getInstance() {
    if (!SesionModel.instance) {
      SesionModel.instance = new SesionModel();
    }
    return SesionModel.instance;
  }

  createClient() {
    return new Client({
      user: process.env.POSTGRES_USER_PROXY,
      host: process.env.POSTGRES_HOST_PROXY || "localhost",
      database: process.env.POSTGRES_DB_PROXY,
      password: process.env.POSTGRES_PASSWORD_PROXY,
      port: process.env.POSTGRES_PORT_PROXY || 5432,
    });
  }

  // Conectar y desconectar cliente con logs
  async executeQuery(queryFn, queryName) {
    const client = this.createClient();
    try {
      await client.connect();
      Logger.info(
        `${colors.magenta("[  DB  ]")} *** [${colors.blue(client.processID)}]${colors.green("[  OPEN ]")} Conexión Client Pool PostgreSQL iniciada.`,
      );

      const result = await queryFn(client);

      await client.end();
      Logger.info(
        `${colors.magenta("[  DB  ]")} *** [${colors.blue(client.processID)}]${colors.green("[  CLOSE ]")} Conexión Client Pool PostgreSQL finalizada.`,
      );

      return result;
    } catch (error) {
      Logger.error(colors.red(`Error MenuModel ${queryName} `), error);
      if (client) {
        await client
          .end()
          .catch((err) =>
            Logger.error("Error durante la desconexión", err.stack),
          );
      }
      throw new Error("ERROR TECNICO");
    }
  }

  cargarDatosSesiones = async (codsuperior, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.cargarDatosSesiones, [
        codsuperior,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel cargarDatosSesiones"));
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarDatosSesionesFactores = async (nombre, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.cargarDatosSesionesFactores, [
        nombre,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel cargarDatosSesionesFactores"));
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarArchivosVrSesiones = async (codcarpeta, client) => {
    try {
      await client.connect();
      const conOrigen = await asegurarColumnaOrigenTolerante(client, "sesiones");
      const sql = conOrigen ? querys.cargarArchivoVrSesiones : querys.cargarArchivoVrSesionesSinOrigen;
      const result = await client.query(sql, [
        codcarpeta,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel cargarArchivoVrSesiones"));
      throw error;
    } finally {
      await client.end();
    }
  };

  ultimasSesiones = async (client) => {
    try {
      await client.connect();
      const result = await client.query(querys.ultimasSesiones);
      return result.rows;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel ultimasSesiones"));
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarVrPreviews = async (client) => {
    try {
      await client.connect();

      const conOrigen = await asegurarColumnaOrigenTolerante(client, "previews");

      // limpiar previews expirados
      await client.query(querys.eliminarVrPreviews);

      // cargar ultimos previews
      const result = await client.query(conOrigen ? querys.cargarVrPreviews : querys.cargarVrPreviewsSinOrigen);

      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel cargarVrPreviews"));
      throw error;
    } finally {
      await client.end();
    }
  };

  buscarVersionSesionCod = async (codigo, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.buscarVersionSesionCod, [
        codigo,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel buscarVersionSesionCod"));
      throw error;
    } finally {
      await client.end();
    }
  };

  buscarVersionPreviewCod = async (codigo, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.buscarVersionPreviewCod, [
        codigo,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel buscarVersionPreviewCod"));
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarPeriodosSesion = async (codsesion, tipo, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.cargarPeriodosSesion, [
        codsesion,
        tipo,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel cargarPeriodosSesion"));
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarPeriodosSesionPronosticoCompleto = async (codsesion, client) => {
    try {
      await client.connect();
      const result = await client.query(
        querys.cargarPeriodosSesionPronosticoCompleto,
        [codsesion],
      );
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(
        colors.red("Error SesionModel cargarPeriodosSesionPronosticoCompleto"),
      );
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarPeriodosPreview = async (codpreview, tipo, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.cargarPeriodosPreview, [
        codpreview,
        tipo,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error SesionModel cargarPeriodosPreview"));
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarPeriodosxUCPxFecha = async (ucp, fechainicio, fechafin, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.cargarPeriodosxUCPxFecha, [
        ucp,
        fechainicio,
        fechafin,
      ]);
      // Antes devolvía null si no había filas, lo que el service de arriba
      // (cargarPeriodosxUCPxFecha) trataba como un ERROR ("no se pudo
      // obtener") — un rango sin dato Real (p.ej. días futuros, donde el
      // dato real todavía no existe) no es un error, es un resultado válido
      // vacío. Se devuelve siempre el array (puede venir vacío) para que el
      // frontend pueda seguir de largo y mostrar Respaldo/Pronóstico ahí.
      return result.rows;
    } catch (error) {
      Logger.error(colors.red("Error sesionModel cargarPeriodosxUCPxFecha"));
      throw error;
    } finally {
      await client.end();
    }
  };

  rangoDemandaUcp = async (ucp, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.rangoDemandaUcp, [ucp]);
      return result.rows[0] ?? { desde: null, hasta: null };
    } finally {
      await client.end();
    }
  };

  // Curvas típicas de demanda: filas del histórico y festivos del mercado en el rango (solo lectura).
  curvasTipicasDemandaDatos = async (ucp, desde, hasta, client) => {
    try {
      await client.connect();
      const filas = await client.query(querys.curvasTipicasDemandaFilas, [ucp, desde, hasta]);
      const festivos = await client.query(querys.curvasTipicasDemandaFestivos, [ucp, desde, hasta]);
      return { filas: filas.rows, festivos: festivos.rows.map((r) => r.fecha) };
    } catch (error) {
      Logger.error(colors.red("Error sesionModel curvasTipicasDemandaDatos"));
      throw error;
    } finally {
      await client.end();
    }
  };

  verificarFechaActualizaciondedatos = async (ucp, client) => {
    try {
      await client.connect();
      const result = await client.query(
        querys.verificarFechaActualizaciondedatos,
        [ucp],
      );
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(
        colors.red("Error sesionModel verificarFechaActualizaciondedatos"),
      );
      throw error;
    } finally {
      await client.end();
    }
  };

  verificarFechaClima = async (ucp) => {
    return this.executeQuery(async (client) => {
      const result = await client.query(querys.verificarFechaClima, [ucp]);
      return result.rows.length > 0 ? result.rows : null;
    }, "verificarFechaClima");
  };

  borrarDatosPronostico = async (client) => {
    try {
      await client.connect();
      const result = await client.query(querys.borrarDatosPronostico);
    } catch (error) {
      Logger.error(colors.red("Error sesionModel borrarDatosPronostico"));
      throw error;
    } finally {
      await client.end();
    }
  };

  eliminarFechasIngresadasTodo = async (client) => {
    try {
      await client.connect();
      const result = await client.query(querys.eliminarFechasIngresadasTodo);
    } catch (error) {
      Logger.error(
        colors.red("Error sesionModel eliminarFechasIngresadasTodo"),
      );
      throw error;
    } finally {
      await client.end();
    }
  };

  guardarFechasPronosticas = async (fechainicio, fechafin, ucp, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.guardarFechasPronosticas, [
        fechainicio,
        fechafin,
        ucp,
      ]);
    } catch (error) {
      Logger.error(colors.red("Error sesionModel guardarFechasPronosticas"));
      throw error;
    } finally {
      await client.end();
    }
  };

  borrarDatosTipoPronostico = async (ucp, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.borrarDatosTipoPronostico, [
        ucp,
      ]);
    } catch (error) {
      Logger.error(colors.red("Error sesionModel borrarDatosTipoPronostico"));
      throw error;
    } finally {
      await client.end();
    }
  };

  // buscarRutaBatch = async (nombre) => {
  //   const client = this.createClient();
  //   try {
  //     await client.connect();
  //     const result = await client.query(querys.buscarRutaBatch, [nombre]);
  //     return result.rows.length > 0 ? result.rows : null;
  //   } catch (error) {
  //     Logger.error(colors.red("Error sesionModel buscarRutaBatch"));
  //     throw error;
  //   } finally {
  //     await client.end();
  //   }
  // };

  cargarPeriodosPronosticosxUCPxFecha = async (
    ucp,
    fechainicio,
    fechafin,
    client,
  ) => {
    try {
      await client.connect();
      const result = await client.query(
        querys.cargarPeriodosPronosticosxUCPxFecha,
        [ucp, fechainicio, fechafin],
      );
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(
        colors.red("Error sesionModel cargarPeriodosPronosticosxUCPxFecha"),
      );
      throw error;
    } finally {
      await client.end();
    }
  };

  cargarPeriodosxUCPxFechaInicio = async (ucp, fechainicio, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.cargarPeriodosxUCPxFechaInicio, [
        ucp,
        fechainicio,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(
        colors.red("Error sesionModel cargarPeriodosxUCPxFechaInicio"),
      );
      throw error;
    } finally {
      await client.end();
    }
  };

  buscarTipoPronostico = async (ucp, fecha, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.buscarTipoPronostico, [
        ucp,
        fecha,
      ]);
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(colors.red("Error sesionModel buscarTipoPronostico"));
      throw error;
    } finally {
      await client.end();
    }
  };

  ingresarTipoPronostico = async (ucp, fecha, tipopronostico, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.ingresarTipoPronostico, [
        ucp,
        fecha,
        tipopronostico,
      ]);
    } catch (error) {
      Logger.error(colors.red("Error sesionModel ingresarTipoPronostico"));
      throw error;
    } finally {
      await client.end();
    }
  };

  actualizarTipoPronostico = async (tipopronostico, ucp, fecha, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.actualizarTipoPronostico, [
        tipopronostico,
        ucp,
        fecha,
      ]);
    } catch (error) {
      Logger.error(colors.red("Error sesionModel actualizarTipoPronostico"));
      throw error;
    } finally {
      await client.end();
    }
  };

  verificarUltimaActualizacionPorUcp = async (client) => {
    try {
      await client.connect();
      const result = await client.query(
        querys.verificarUltimaActualizacionPorUcp,
      );
      return result.rows.length > 0 ? result.rows : null;
    } catch (error) {
      Logger.error(
        colors.red("Error sesionModel verificarUltimaActualizacionPorUcp"),
      );
      throw error;
    } finally {
      await client.end();
    }
  };

  actualizarEstadoDemanda = async (codigo, estado, observacion, client) => {
    try {
      await client.connect();
      const result = await client.query(querys.actualizarEstadoDemanda, [
        codigo,
        estado,
        observacion,
      ]);
      return result.rows.length > 0 ? result.rows[0] : null;
    } catch (error) {
      Logger.error(colors.red("Error sesionModel actualizarEstadoDemanda"));
      throw error;
    } finally {
      await client.end();
    }
  };
}
