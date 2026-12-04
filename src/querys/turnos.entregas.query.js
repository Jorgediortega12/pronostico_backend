// Consultas de la transferencia de turno (entregas). Los nombres de tabla de los módulos salen solo de las definiciones
// (src/utils/turnosModulos.js); los valores siempre van como parámetros.

/** Personas que pueden recibir tareas: activas, con el mismo rol que quien entrega, y no la misma persona. */
export const destinatarios = `
  SELECT u.cod, u.usuario, u.pnombre, u.snombre, u.papellido, u.sapellido, u.email
  FROM usu_usuario u
  JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil
  WHERE pr.rol_id = $1 AND u.estado = 'On' AND u.cod <> $2
  ORDER BY u.pnombre, u.papellido, u.cod
`;

/** Asignaciones de zona/sección de varias personas a la vez (para saber quién puede recibir en la zona del turno). */
export const asignacionesDe = `
  SELECT usuario_cod, zona_id, seccion_id
  FROM "SphaerAI_turnos_asignacion"
  WHERE usuario_cod = ANY($1::bigint[]) AND estado = 1
`;

/** Un solo proceso numera las entregas a la vez (el número es único y correlativo). */
export const bloquearNumeracion = `SELECT pg_advisory_xact_lock(7340101)`;

export const siguienteNumero = `SELECT COALESCE(MAX(numero), 0) + 1 AS numero FROM "SphaerAI_turnos_entrega"`;

export const insertEntrega = `
  INSERT INTO "SphaerAI_turnos_entrega" (numero, turno, zona_id, seccion_id, usuario_entrega, usuario_recibe, nota)
  VALUES ($1, $2, $3, $4, $5, $6, $7)
  RETURNING id, numero, fecha
`;

export const insertDetalle = `
  INSERT INTO "SphaerAI_turnos_entrega_detalle" (entrega_id, modulo, registro_id, prioridad_tarea) VALUES ($1, $2, $3, $4)
`;

/**
 * Pasa la tarea a otra persona: queda "por revisar" para quien la recibe (revisado NULL). Solo si sigue pendiente y a cargo de quien
 * entrega (la creó y nadie la ha recibido, o se la transfirieron a esa persona): así dos entregas a la vez no se pisan.
 * $5 = true cuando quien entrega no la tiene a cargo pero tiene permiso de transferirla (tarea restringida compartida): el servicio ya lo verificó.
 * $6 = true cuando quien entrega puede transferir todo lo del turno: también la abierta que creó otra persona desde $7 (inicio del turno), mientras nadie más la tenga a cargo.
 */
export const transferirTarea = (m) => `
  UPDATE ${m.tabla}
     SET usuarioentregatur_id = $1, usuariorecibetur_id = $2, fechaentregatur = (now() AT TIME ZONE 'America/Bogota'),
         entrega_id = $3, revisado = NULL, usuariorevisado_id = NULL
   WHERE id = $4 AND estado = 1
     AND (((usuariocrear_id = $1 AND usuariorecibetur_id IS NULL) OR usuariorecibetur_id = $1) OR $5::boolean
          OR ($6::boolean AND usuariorecibetur_id IS NULL AND fechacrearinicial >= $7::timestamptz AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_tarea_acceso" ta WHERE ta.modulo = '${m.clave}' AND ta.registro_id = ${m.tabla}.id)))
  RETURNING prioridad_tarea
`;
