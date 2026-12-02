// Lee el libro del operador de red y lo devuelve como los dos archivos que usa el módulo DNA (interrupciones tipo MTTO y demanda por
// circuito y fecha). No guarda nada ni calcula DNA: el cálculo lo hace el módulo con su fórmula de siempre.
import colors from "colors";
import Logger from "../helpers/logger.js";
import { leerLibroOR } from "../utils/dnaLibroOrArchivo.js";
import { armarEntradasDna } from "../utils/dnaLibroOr.js";

export default class DnaLibroOrService {
  static instance;
  static getInstance() {
    if (!DnaLibroOrService.instance) DnaLibroOrService.instance = new DnaLibroOrService();
    return DnaLibroOrService.instance;
  }

  leer = async (buffer) => {
    let leido;
    try {
      leido = leerLibroOR(buffer);
    } catch (error) {
      return { success: false, data: null, message: error.message };
    }
    try {
      const data = armarEntradasDna(leido);
      if (data.interrupciones.length === 0) return { success: false, data: null, message: "El libro no trae interrupciones en la hoja «Consulta_Eventos_dna»." };
      if (data.demanda.length === 0) return { success: false, data: null, message: "El libro no trae días completos de demanda en la hoja «Curva demanda circuitos»." };
      return { success: true, data, message: "Libro leído." };
    } catch (error) {
      Logger.error(colors.red("Error DnaLibroOrService leer"), error);
      return { success: false, data: null, message: "No se pudo leer el libro del operador." };
    }
  };
}
