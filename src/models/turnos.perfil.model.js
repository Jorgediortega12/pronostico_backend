import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/turnos.perfil.query.js";

export default class TurnosPerfilModel {
  static instance;
  static getInstance() {
    if (!TurnosPerfilModel.instance) TurnosPerfilModel.instance = new TurnosPerfilModel();
    return TurnosPerfilModel.instance;
  }

  obtener = async (session, usuarioCod) => (await createConectionPG(session).query(q.obtener, [usuarioCod])).rows[0] ?? null;

  guardarDatos = async (session, usuarioCod, { extension, direccion, departamento, ciudad }) => {
    await createConectionPG(session).query(q.guardarDatos, [usuarioCod, extension, direccion, departamento, ciudad]);
  };

  guardarFirma = async (session, usuarioCod, ruta) => {
    await createConectionPG(session).query(q.guardarFirma, [usuarioCod, ruta]);
  };
}
