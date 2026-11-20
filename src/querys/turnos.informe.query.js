// Consultas del Informe diario (marcas, personas del pie, archivos guardados).

/** Cambia la marca de informe diario de una tarea que está a cargo de quien la cambia ($2) y sigue pendiente. */
export const marcarInforme = (m) => `
  UPDATE ${m.tabla} SET informediario = $1, usuarioinformediario_id = $2
   WHERE id = $3 AND estado = 1
     AND ((usuariocrear_id = $2 AND usuariorecibetur_id IS NULL) OR usuariorecibetur_id = $2)
  RETURNING id`;

/** Nombre y firma de las personas que salen al pie del informe. */
export const personas = `
  SELECT u.cod, u.usuario, u.pnombre, u.snombre, u.papellido, u.sapellido, tu.firma_imagen
  FROM usu_usuario u
  LEFT JOIN "SphaerAI_turnos_usuario" tu ON tu.usuario_cod = u.cod
  WHERE u.cod = ANY($1::bigint[])`;

export const insertInforme = `
  INSERT INTO "SphaerAI_turnos_informes_diarios" (usuario_cod, ruta, fecha_generado) VALUES ($1, $2, now())
  RETURNING id, to_char(fecha_generado AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha`;

export const listarInformes = `
  SELECT id, ruta, to_char(fecha_generado AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha
  FROM "SphaerAI_turnos_informes_diarios"
  WHERE usuario_cod = $1
  ORDER BY fecha_generado DESC, id DESC
  LIMIT 1000`;

export const informePorId = `
  SELECT id, usuario_cod, ruta FROM "SphaerAI_turnos_informes_diarios" WHERE id = $1`;
