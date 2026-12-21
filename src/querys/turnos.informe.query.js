// Consultas del Informe diario (marcas, personas del pie, archivos guardados).
import { tareaAbierta } from "./turnos.registros.query.js";

/**
 * Cambia la marca de informe diario de una tarea pendiente que está a cargo de quien la cambia ($2).
 * $4 = true si esa persona puede reportar todo lo del turno: entonces también las abiertas que creó otra persona desde $5 (inicio del turno) y nadie ha recibido.
 */
export const marcarInforme = (m) => `
  UPDATE ${m.tabla} r SET informediario = $1, usuarioinformediario_id = $2
   WHERE r.id = $3 AND r.estado = 1
     AND ((r.usuariocrear_id = $2 AND r.usuariorecibetur_id IS NULL) OR r.usuariorecibetur_id = $2
          OR ($4::boolean AND r.usuariorecibetur_id IS NULL AND r.fechacrearinicial >= $5::timestamptz AND ${tareaAbierta(m)}))
  RETURNING r.id`;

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

/** Quienes reciben el turno de un informe (una fila por entrega de esa transferencia), con su firma y si ya confirmaron. */
export const receptoresDeInforme = `
  SELECT e.id::int AS entrega_id, e.numero, u.cod, u.usuario, u.pnombre, u.snombre, u.papellido, u.sapellido, tu.firma_imagen,
         to_char(e.recibida_en AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD"T"HH24:MI:SS') AS recibida
    FROM "SphaerAI_turnos_entrega" e
    JOIN usu_usuario u ON u.cod = e.usuario_recibe
    LEFT JOIN "SphaerAI_turnos_usuario" tu ON tu.usuario_cod = u.cod
   WHERE e.informe_id = $1
   ORDER BY e.numero`;

/** Informe ligado a una entrega, para quien entregó o recibió (o ve todas): id, dueño y ruta. */
export const informeDeEntrega = `
  SELECT i.id, i.usuario_cod, i.ruta
    FROM "SphaerAI_turnos_entrega" e JOIN "SphaerAI_turnos_informes_diarios" i ON i.id = e.informe_id
   WHERE e.id = $1`;

/** Turno para rehacer un informe: lo sostiene la transacción y se libera al terminar. $1 = id del informe. */
export const bloquearInforme = `SELECT pg_advisory_xact_lock(7340103, $1)`;
