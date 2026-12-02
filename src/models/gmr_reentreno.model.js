import { createConectionPG } from "../helpers/connections.js";
import * as q from "../querys/gmr_reentreno.query.js";

export default class GmrReentrenoModel {
  static instance;
  static getInstance() {
    if (!GmrReentrenoModel.instance) GmrReentrenoModel.instance = new GmrReentrenoModel();
    return GmrReentrenoModel.instance;
  }

  #db = (session) => createConectionPG(session);
  #tablasListas = new Set();

  #tablasEnCurso = new Map(); // peticiones concurrentes comparten un único CREATE TABLE

  ensureTables = async (session) => {
    const key = `${session.host}:${session.basededatos}`;
    if (this.#tablasListas.has(key)) return;
    if (!this.#tablasEnCurso.has(key)) {
      const p = this.#db(session)
        .query(q.ensureGmrReentrenoTables)
        .then(() => this.#tablasListas.add(key))
        .finally(() => this.#tablasEnCurso.delete(key));
      this.#tablasEnCurso.set(key, p);
    }
    await this.#tablasEnCurso.get(key);
  };

  getConfig = async (session) => {
    await this.ensureTables(session);
    const { rows } = await this.#db(session).query(q.getConfig);
    return rows[0];
  };

  updateConfig = async (session, c) => {
    await this.ensureTables(session);
    const { rows } = await this.#db(session).query(q.updateConfig, [
      c.auto_activo, c.hora, c.margen_promocion, c.umbral_mape, c.meses_monitoreo, c.modelos,
    ]);
    return rows[0];
  };

  insertHistorial = async (session, { job_id, trigger, usuario }) => {
    await this.ensureTables(session);
    await this.#db(session).query(q.insertHistorial, [job_id, trigger, usuario ?? null]);
  };

  cerrarHistorial = async (session, { job_id, estado, resultados, mejor_modelo, error }) => {
    await this.ensureTables(session);
    await this.#db(session).query(q.cerrarHistorial, [
      job_id, estado, JSON.stringify(resultados ?? []), mejor_modelo ?? null, error ?? null,
    ]);
  };

  nombreUsuario = async (session, userId) => {
    const { rows } = await this.#db(session).query(q.nombreUsuario, [userId]);
    return rows[0] ? rows[0].nombre || rows[0].usuario || null : null;
  };

  listHistorial = async (session, limit) => {
    await this.ensureTables(session);
    const { rows } = await this.#db(session).query(q.listHistorial, [limit]);
    return rows;
  };
}
