// ─── Monthly Demand ────────────────────────────────────────────────────────────
export const getMonthlyDemand = `
  SELECT year, month, value, percentage, climate_type
  FROM "SphaerAI_monthly_demand"
  ORDER BY year, month
`;

export const getMonthlyDemandByYear = `
  SELECT year, month, value, percentage, climate_type
  FROM "SphaerAI_monthly_demand"
  WHERE year = $1
  ORDER BY month
`;

export const updateMonthlyClimateType = `
  UPDATE "SphaerAI_monthly_demand"
  SET climate_type = $1
  WHERE year = $2 AND month = $3
`;

// Demanda real mensual anterior a un mes. La tabla mensual se carga aparte y puede ir atrasada respecto a la diaria
// (PRONOSTICO_demands): los meses que faltan en ella pero ya están COMPLETOS y certificados (txf) en la diaria se suman,
// para que la gráfica no tenga un hueco entre el último mes cargado y el inicio del pronóstico.
export const getMonthlyDemandBeforeDate = `
  WITH diaria AS (
    SELECT SUM(total)::float AS value,
           EXTRACT(YEAR FROM fecha)::int AS year,
           EXTRACT(MONTH FROM fecha)::int AS month
    FROM "PRONOSTICO_demands"
    WHERE file_type = 'txf'
    GROUP BY 2, 3
    HAVING COUNT(DISTINCT fecha::date) =
      EXTRACT(DAY FROM (make_date(EXTRACT(YEAR FROM MIN(fecha))::int, EXTRACT(MONTH FROM MIN(fecha))::int, 1)
                        + INTERVAL '1 month - 1 day'))
  )
  SELECT value, year, month
  FROM "SphaerAI_monthly_demand"
  WHERE (year < $1) OR (year = $1 AND month < $2)
  UNION ALL
  SELECT d.value, d.year, d.month
  FROM diaria d
  WHERE ((d.year < $1) OR (d.year = $1 AND d.month < $2))
    AND NOT EXISTS (
      SELECT 1 FROM "SphaerAI_monthly_demand" m WHERE m.year = d.year AND m.month = d.month
    )
  ORDER BY year, month
`;

export const getMonthlyStats = `
  SELECT
    MAX(value) AS max_value,
    MIN(value) AS min_value,
    AVG(value) AS avg_value
  FROM "SphaerAI_monthly_demand"
  WHERE year = $1 AND month = $2
`;

export const getMonthlyValueForMonth = `
  SELECT value FROM "SphaerAI_monthly_demand" WHERE year = $1 AND month = $2
`;

// ─── Yearly Demand ─────────────────────────────────────────────────────────────
export const getYearlyDemands = `
  SELECT year, demand
  FROM "SphaerAI_yearly_demand"
  ORDER BY year
`;

export const getLastDateFromDemands = `
  SELECT
    MIN(fecha)::date AS first_date,
    MAX(fecha)::date AS last_date
  FROM "PRONOSTICO_demands"
  WHERE file_type = 'txf'
`;

export const getHistoricYears = `
  SELECT DISTINCT EXTRACT(YEAR FROM fecha)::int AS year
  FROM "PRONOSTICO_demands"
  WHERE EXTRACT(MONTH FROM fecha) = 12 AND EXTRACT(DAY FROM fecha) = 31
  ORDER BY year
`;

// ─── Type Year ─────────────────────────────────────────────────────────────────
export const insertTypeYear = `
  INSERT INTO "SphaerAI_type_year" (year, type, user_id, session_id)
  VALUES ($1, $2, $3, $4)
`;

export const updateTypeYear = `
  UPDATE "SphaerAI_type_year"
  SET type = $1
  WHERE year = $2 AND user_id = $3 AND session_id = $4
`;

export const getTypeYearList = `
  SELECT year, type
  FROM "SphaerAI_type_year"
  WHERE user_id = $1 AND session_id = $2
  ORDER BY year
`;

export const getAllYearsFromYearlyDemand = `
  SELECT year FROM "SphaerAI_yearly_demand" ORDER BY year
`;

// ─── Users Models ──────────────────────────────────────────────────────────────
export const createUserModel = `
  INSERT INTO "SphaerAI_users_models" (model_name, user_id, session_id, start_date, end_date, created_at, updated_at)
  VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
  RETURNING id
`;

export const getUserModels = `
  SELECT id, model_name, start_date, end_date
  FROM "SphaerAI_users_models"
  WHERE user_id = $1 AND session_id = $2
  ORDER BY id
`;

// Todos los modelos del usuario, sin importar la sesión (para cubrimiento).
export const getUserModelsByUser = `
  SELECT id, model_name, start_date, end_date
  FROM "SphaerAI_users_models"
  WHERE user_id = $1
  ORDER BY id
`;

export const getAllModels = `
  SELECT id, model_name, user_id, session_id, start_date, end_date
  FROM "SphaerAI_users_models"
  ORDER BY id
`;

export const getUserModelById = `
  SELECT id, model_name, start_date, end_date
  FROM "SphaerAI_users_models"
  WHERE id = $1
`;

// ─── Users Models Values ───────────────────────────────────────────────────────
export const deleteModelValues = `
  DELETE FROM "SphaerAI_users_models_values" WHERE model_id = $1
`;

export const insertModelValue = `
  INSERT INTO "SphaerAI_users_models_values" (model_id, date, value, climate_type)
  VALUES ($1, $2, $3, $4)
`;

export const getModelValues = `
  SELECT date, value, climate_type
  FROM "SphaerAI_users_models_values"
  WHERE model_id = $1
  ORDER BY date
`;

export const getModelValuesByYear = `
  SELECT date, value, climate_type
  FROM "SphaerAI_users_models_values"
  WHERE model_id = $1 AND EXTRACT(YEAR FROM date) = $2
  ORDER BY date
`;

export const updateModelValueClimateAndValue = `
  UPDATE "SphaerAI_users_models_values"
  SET value = $1, climate_type = $2
  WHERE model_id = $3 AND date = $4
`;

export const checkModelExists = `
  SELECT id FROM "SphaerAI_users_models_values" WHERE model_id = $1 LIMIT 1
`;

export const ensureVersionTables = `
  CREATE TABLE IF NOT EXISTS "SphaerAI_demanda_versiones" (
    id SERIAL PRIMARY KEY,
    model_id INTEGER,
    version INTEGER NOT NULL,
    user_id INTEGER,
    session_id INTEGER,
    nombre VARCHAR(255),
    start_date DATE,
    end_date DATE,
    observacion TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (model_id, version)
  );
  ALTER TABLE "SphaerAI_demanda_versiones" ALTER COLUMN model_id DROP NOT NULL;
  CREATE TABLE IF NOT EXISTS "SphaerAI_demanda_versiones_valores" (
    id SERIAL PRIMARY KEY,
    version_id INTEGER NOT NULL REFERENCES "SphaerAI_demanda_versiones"(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    value NUMERIC,
    climate_type VARCHAR(20) DEFAULT 'NORMAL'
  );
`;

export const deleteExpiredVersions = `
  DELETE FROM "SphaerAI_demanda_versiones"
  WHERE created_at < NOW() - INTERVAL '24 hours'
`;

export const getNextVersion = `
  SELECT COALESCE(MAX(version), 0) + 1 AS next
  FROM "SphaerAI_demanda_versiones" WHERE user_id = $1
`;

export const insertVersion = `
  INSERT INTO "SphaerAI_demanda_versiones"
    (model_id, version, user_id, session_id, nombre, start_date, end_date, observacion)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  RETURNING id, version, created_at
`;

export const insertVersionValue = `
  INSERT INTO "SphaerAI_demanda_versiones_valores" (version_id, date, value, climate_type)
  VALUES ($1, $2, $3, $4)
`;

export const listVersionsBySession = `
  SELECT id, model_id, version, nombre, start_date, end_date, observacion, created_at
  FROM "SphaerAI_demanda_versiones"
  WHERE user_id = $1
  ORDER BY version DESC
`;

export const getVersionById = `
  SELECT id, model_id, version, nombre, start_date, end_date, observacion, created_at
  FROM "SphaerAI_demanda_versiones" WHERE id = $1
`;

export const getVersionValues = `
  SELECT date, value, climate_type
  FROM "SphaerAI_demanda_versiones_valores"
  WHERE version_id = $1
  ORDER BY date
`;
// ─── Sesiones (permanentes; las versiones de arriba expiran a las 24 h) ─────────

export const ensureSesionTables = `
  CREATE TABLE IF NOT EXISTS "SphaerAI_demanda_sesiones" (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(255) NOT NULL,
    version INTEGER NOT NULL,
    model_id INTEGER,
    user_id INTEGER,
    start_date DATE,
    end_date DATE,
    observacion TEXT,
    archivo VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (nombre, version)
  );
  ALTER TABLE "SphaerAI_demanda_sesiones" ADD COLUMN IF NOT EXISTS datos JSONB;
  CREATE TABLE IF NOT EXISTS "SphaerAI_demanda_sesiones_valores" (
    id SERIAL PRIMARY KEY,
    sesion_id INTEGER NOT NULL REFERENCES "SphaerAI_demanda_sesiones"(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    value NUMERIC,
    climate_type VARCHAR(20) DEFAULT 'NORMAL'
  );
`;

export const getNextSesionVersion = `
  SELECT COALESCE(MAX(version), 0) + 1 AS next FROM "SphaerAI_demanda_sesiones" WHERE lower(nombre) = lower($1)
`;

export const insertSesion = `
  INSERT INTO "SphaerAI_demanda_sesiones" (nombre, version, model_id, user_id, start_date, end_date, observacion, datos)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  RETURNING id, version, created_at
`;

export const insertSesionValue = `
  INSERT INTO "SphaerAI_demanda_sesiones_valores" (sesion_id, date, value, climate_type) VALUES ($1, $2, $3, $4)
`;

export const setSesionArchivo = `UPDATE "SphaerAI_demanda_sesiones" SET archivo = $2 WHERE id = $1`;

export const listSesiones = `
  SELECT s.id, s.nombre, s.version, s.model_id, s.user_id, s.start_date, s.end_date, s.observacion, s.archivo, s.created_at,
         (SELECT MIN(v.date) FROM "SphaerAI_demanda_sesiones_valores" v WHERE v.sesion_id = s.id) AS primer_mes
  FROM "SphaerAI_demanda_sesiones" s
  ORDER BY s.created_at DESC, s.id DESC
`;

export const getSesionById = `
  SELECT id, nombre, version, model_id, user_id, start_date, end_date, observacion, archivo, datos, created_at
  FROM "SphaerAI_demanda_sesiones" WHERE id = $1
`;

export const getSesionValues = `
  SELECT date, value, climate_type FROM "SphaerAI_demanda_sesiones_valores" WHERE sesion_id = $1 ORDER BY date
`;
