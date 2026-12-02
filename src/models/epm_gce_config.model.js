// Configuración de la API de consumos por frontera de EPM (GCE - Pronóstico de demanda). Una sola fila por empresa (su propia BD).
// Los secretos (client_secret y subscription key) se guardan encriptados; ver epm_gce_config.service.js.

const CREAR_TABLA = `
  CREATE TABLE IF NOT EXISTS epm_gce_config (
    id SMALLINT PRIMARY KEY DEFAULT 1,
    tenant_id VARCHAR(255),
    client_id VARCHAR(255),
    client_secret_enc TEXT,
    scope VARCHAR(255),
    base_url VARCHAR(500),
    subscription_key_enc TEXT,
    activo BOOLEAN NOT NULL DEFAULT FALSE,
    dias_atras SMALLINT NOT NULL DEFAULT 3 CHECK (dias_atras BETWEEN 1 AND 60),
    ajuste_error BOOLEAN NOT NULL DEFAULT FALSE,
    ajuste_dias SMALLINT NOT NULL DEFAULT 4 CHECK (ajuste_dias BETWEEN 1 AND 30),
    ultima_ejecucion TIMESTAMP,
    ultimo_resultado JSONB,
    actualizado_en TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT epm_gce_config_single_row CHECK (id = 1)
  );
  -- tablas creadas antes de que existiera el ajuste por error
  ALTER TABLE epm_gce_config ADD COLUMN IF NOT EXISTS ajuste_error BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE epm_gce_config ADD COLUMN IF NOT EXISTS ajuste_dias SMALLINT NOT NULL DEFAULT 4;
`;

export const crearTablaSiNoExiste = async (client) => {
  await client.query(CREAR_TABLA);
};

/** ¿Existe ya la tabla en esta base? (el cron no debe crearla en las empresas que no usan esta API) */
export const existeTabla = async (client) => {
  const { rows } = await client.query("SELECT to_regclass('epm_gce_config') IS NOT NULL AS existe");
  return rows[0].existe;
};

export const obtener = async (client) => {
  const { rows } = await client.query("SELECT * FROM epm_gce_config WHERE id = 1");
  return rows[0] ?? null;
};

export const guardar = async (client, v) => {
  const { rows } = await client.query(
    `INSERT INTO epm_gce_config (id, tenant_id, client_id, client_secret_enc, scope, base_url, subscription_key_enc, activo, dias_atras, ajuste_error, ajuste_dias, actualizado_en)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (id) DO UPDATE SET
       tenant_id = EXCLUDED.tenant_id, client_id = EXCLUDED.client_id, client_secret_enc = EXCLUDED.client_secret_enc,
       scope = EXCLUDED.scope, base_url = EXCLUDED.base_url, subscription_key_enc = EXCLUDED.subscription_key_enc,
       activo = EXCLUDED.activo, dias_atras = EXCLUDED.dias_atras, ajuste_error = EXCLUDED.ajuste_error, ajuste_dias = EXCLUDED.ajuste_dias, actualizado_en = NOW()
     RETURNING *`,
    [v.tenant_id ?? null, v.client_id ?? null, v.client_secret_enc ?? null, v.scope ?? null, v.base_url ?? null, v.subscription_key_enc ?? null, !!v.activo, v.dias_atras ?? 3, !!v.ajuste_error, v.ajuste_dias ?? 4],
  );
  return rows[0];
};

export const registrarEjecucion = async (client, resultado) => {
  await client.query("UPDATE epm_gce_config SET ultima_ejecucion = NOW(), ultimo_resultado = $1 WHERE id = 1", [JSON.stringify(resultado)]);
};
