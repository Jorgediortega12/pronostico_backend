// Columna `origen` de `previews` y `sesiones` (NULL = Pronósticos normal; 'mesa_ajustes' = enviado desde la Mesa de ajustes).
// Se agrega de forma idempotente porque esas tablas no se crean en este código (vienen del sistema original).

const TABLAS = new Set(["previews", "sesiones"]);

/** @param {{query:Function}} client cliente pg ya conectado */
export async function asegurarColumnaOrigen(client, tabla) {
  if (!TABLAS.has(tabla)) throw new Error(`Tabla no permitida para origen: ${tabla}`);
  const existe = await client.query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = 'origen'",
    [tabla],
  );
  if (existe.rows.length === 0) {
    await client.query(`ALTER TABLE ${tabla} ADD COLUMN IF NOT EXISTS origen VARCHAR(30)`);
  }
}

/**
 * Para los listados de Pronósticos: si no se puede agregar la columna (permisos), no se rompe el modal; devuelve false y la
 * consulta usa `NULL AS origen` (consultas `...SinOrigen` de sesion.query.js).
 */
export async function asegurarColumnaOrigenTolerante(client, tabla) {
  try {
    await asegurarColumnaOrigen(client, tabla);
    return true;
  } catch (error) {
    return false;
  }
}

