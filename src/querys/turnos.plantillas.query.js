// Plantillas de diligenciamiento (tabla "SphaerAI_turnos_plantilla"). Si la tabla no existe en la empresa, no hay plantillas: asegurarTabla se
// ejecuta la primera vez que se guarda una. El mismo esquema está en scripts/entrega_turnos/16_plantillas.sql.

export const existeTabla = `SELECT to_regclass('"SphaerAI_turnos_plantilla"') IS NOT NULL AS existe`;

export const asegurarTabla = `
CREATE TABLE IF NOT EXISTS "SphaerAI_turnos_plantilla" (
  id             INTEGER      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  modulo         VARCHAR(40)  NOT NULL,
  usuario_cod    BIGINT       NOT NULL,
  nombre         VARCHAR(80)  NOT NULL,
  campos         JSONB        NOT NULL,
  compartida     BOOLEAN      NOT NULL DEFAULT FALSE,
  creado_en      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ  NOT NULL DEFAULT NOW()
)`;

export const asegurarIndice = `CREATE UNIQUE INDEX IF NOT EXISTS uq_turnos_plantilla_nombre ON "SphaerAI_turnos_plantilla" (modulo, usuario_cod, lower(nombre))`;

const SELECCION = `
  SELECT p.id, p.modulo, p.usuario_cod, p.nombre, p.campos, p.compartida,
         NULLIF(trim(concat_ws(' ', u.pnombre, u.papellido)), '') AS duenio
    FROM "SphaerAI_turnos_plantilla" p LEFT JOIN usu_usuario u ON u.cod = p.usuario_cod`;

/** Las mías y las visibles para todos de un módulo. $1 = módulo, $2 = mi código. */
export const listar = `${SELECCION} WHERE p.modulo = $1 AND (p.usuario_cod = $2 OR p.compartida) ORDER BY lower(p.nombre), p.id`;

export const obtener = `${SELECCION} WHERE p.modulo = $1 AND p.id = $2`;

export const insertar = `INSERT INTO "SphaerAI_turnos_plantilla" (modulo, usuario_cod, nombre, campos, compartida) VALUES ($1, $2, $3, $4, $5) RETURNING id`;

export const actualizar = `UPDATE "SphaerAI_turnos_plantilla" SET nombre = $2, campos = $3, compartida = $4, actualizado_en = NOW() WHERE id = $1`;

export const eliminar = `DELETE FROM "SphaerAI_turnos_plantilla" WHERE id = $1`;
