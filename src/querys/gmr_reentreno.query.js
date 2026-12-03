// Reentrenamiento automático GMR — tablas por tenant (ensure perezoso,
// mismo patrón que alertas.query.js#ensureAlertasTables).

export const ensureGmrReentrenoTables = `
  CREATE TABLE IF NOT EXISTS gmr_reentreno_config (
    id INT PRIMARY KEY DEFAULT 1,
    auto_activo BOOLEAN NOT NULL DEFAULT FALSE,
    hora TEXT NOT NULL DEFAULT '03:30',
    margen_promocion NUMERIC NOT NULL DEFAULT 0.02,
    umbral_mape NUMERIC NOT NULL DEFAULT 7.0,
    meses_monitoreo INT NOT NULL DEFAULT 6,
    modelos INT[] NOT NULL DEFAULT '{1,2,3,4}',
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT gmr_reentreno_config_single CHECK (id = 1)
  );
  INSERT INTO gmr_reentreno_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  CREATE TABLE IF NOT EXISTS gmr_reentreno_historial (
    id SERIAL PRIMARY KEY,
    job_id TEXT NOT NULL,
    trigger TEXT NOT NULL,
    usuario TEXT,
    estado TEXT NOT NULL DEFAULT 'en_cola',
    inicio TIMESTAMP NOT NULL DEFAULT NOW(),
    fin TIMESTAMP,
    resultados JSONB,
    mejor_modelo INT,
    error TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS gmr_reentreno_historial_job_uq ON gmr_reentreno_historial (job_id);
`;

export const getConfig = `
  SELECT auto_activo, hora, margen_promocion::float AS margen_promocion,
         umbral_mape::float AS umbral_mape, meses_monitoreo, modelos, updated_at
  FROM gmr_reentreno_config WHERE id = 1
`;

export const updateConfig = `
  UPDATE gmr_reentreno_config
  SET auto_activo = $1, hora = $2, margen_promocion = $3, umbral_mape = $4,
      meses_monitoreo = $5, modelos = $6, updated_at = NOW()
  WHERE id = 1
  RETURNING auto_activo, hora, margen_promocion::float AS margen_promocion,
            umbral_mape::float AS umbral_mape, meses_monitoreo, modelos, updated_at
`;

export const insertHistorial = `
  INSERT INTO gmr_reentreno_historial (job_id, trigger, usuario, estado)
  VALUES ($1, $2, $3, 'en_cola')
  ON CONFLICT (job_id) DO NOTHING
`;

export const cerrarHistorial = `
  UPDATE gmr_reentreno_historial
  SET estado = $2, fin = NOW(), resultados = $3::jsonb, mejor_modelo = $4, error = $5
  WHERE job_id = $1
`;

export const listHistorial = `
  SELECT id, job_id, trigger, usuario, estado, inicio, fin, resultados, mejor_modelo, error
  FROM gmr_reentreno_historial
  ORDER BY inicio DESC, id DESC
  LIMIT $1
`;

export const nombreUsuario = `
  SELECT trim(concat_ws(' ', pnombre, papellido)) AS nombre, usuario
  FROM usu_usuario WHERE cod = $1
`;
