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

// ── Consulta de entregas enviadas y recibidas ─────────────────────────────────────────────────────────────────────────
const persona = (a) => `COALESCE(NULLIF(concat_ws(' ', NULLIF(${a}.pnombre, ''), NULLIF(${a}.snombre, ''), NULLIF(${a}.papellido, ''), NULLIF(${a}.sapellido, '')), ''), ${a}.usuario)`;

const SELECT_ENTREGA = `
  SELECT e.id::int AS id, e.numero, e.fecha, e.turno, e.nota, e.informe_id::int AS informe_id, e.recibida_en, e.usuario_entrega::int AS entrega_cod, e.usuario_recibe::int AS recibe_cod,
         ${persona("ue")} AS entrega_nombre, ${persona("ur")} AS recibe_nombre, z.nombre AS zona, s.nombre AS seccion,
         (SELECT count(*)::int FROM "SphaerAI_turnos_entrega_detalle" d WHERE d.entrega_id = e.id) AS total_detalle,
         (SELECT COALESCE(jsonb_array_length(a.detalle::jsonb -> 'constancias'), 0) FROM "SphaerAI_turnos_auditoria" a
           WHERE a.entrega_id = e.id AND a.accion = 'transferencia' LIMIT 1) AS constancias,
         (SELECT a.detalle::jsonb -> 'constancias' FROM "SphaerAI_turnos_auditoria" a
           WHERE a.entrega_id = e.id AND a.accion = 'transferencia' LIMIT 1) AS lista_constancias
    FROM "SphaerAI_turnos_entrega" e
    JOIN usu_usuario ue ON ue.cod = e.usuario_entrega
    JOIN usu_usuario ur ON ur.cod = e.usuario_recibe
    LEFT JOIN "SphaerAI_turnos_zona" z ON z.id = e.zona_id
    LEFT JOIN "SphaerAI_turnos_seccion" s ON s.id = e.seccion_id`;

/** columna: solo "usuario_entrega" o "usuario_recibe" (las elige el modelo, nunca la petición). */
export const listarEntregas = (columna) => `${SELECT_ENTREGA} WHERE e.${columna} = $1 ORDER BY e.numero DESC LIMIT 200`;

/** Las de cualquier persona en las zonas indicadas (y las sin zona). */
export const listarEntregasDeZonas = `${SELECT_ENTREGA} WHERE (e.zona_id IS NULL OR e.zona_id = ANY($1::int[])) ORDER BY e.numero DESC LIMIT 200`;

/** Una entrega para quien la envió o recibió; con $3 (puede ver todas), también las de las zonas $4 o sin zona. */
export const obtenerEntrega = `${SELECT_ENTREGA} WHERE e.id = $1 AND (e.usuario_entrega = $2 OR e.usuario_recibe = $2
  OR ($3::boolean AND (e.zona_id IS NULL OR e.zona_id = ANY($4::int[]))))`;

export const detalleDeEntrega = `
  SELECT modulo, registro_id, prioridad_tarea FROM "SphaerAI_turnos_entrega_detalle" WHERE entrega_id = $1 ORDER BY modulo, registro_id`;

// ── Recepción del turno (columnas de 13_recepcion.sql) ───────────────────────────────────────────────────────────────────
export const asegurarRecepcion = [
  `ALTER TABLE "SphaerAI_turnos_entrega" ADD COLUMN IF NOT EXISTS informe_id INTEGER REFERENCES "SphaerAI_turnos_informes_diarios"(id)`,
  `ALTER TABLE "SphaerAI_turnos_entrega" ADD COLUMN IF NOT EXISTS recibida_en TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS idx_turnos_entrega_informe ON "SphaerAI_turnos_entrega" (informe_id) WHERE informe_id IS NOT NULL`,
];

export const columnasRecepcion = `
  SELECT column_name FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'SphaerAI_turnos_entrega' AND column_name IN ('informe_id', 'recibida_en')`;

/** El informe diario generado al transferir queda ligado a cada entrega de esa transferencia. */
export const vincularInforme = `UPDATE "SphaerAI_turnos_entrega" SET informe_id = $1 WHERE id = ANY($2::bigint[])`;

/** Solo quien recibe la entrega, y una sola vez. */
export const confirmarRecepcion = `
  UPDATE "SphaerAI_turnos_entrega" SET recibida_en = now()
   WHERE id = $1 AND usuario_recibe = $2 AND recibida_en IS NULL
  RETURNING id::int AS id, numero, usuario_entrega::int AS entrega_cod, informe_id::int AS informe_id, recibida_en`;

export const estadoDeEntrega = `SELECT id::int AS id, numero, usuario_entrega::int AS entrega_cod, usuario_recibe::int AS recibe_cod, informe_id::int AS informe_id, recibida_en FROM "SphaerAI_turnos_entrega" WHERE id = $1`;

/** Entregas que me hicieron y todavía no confirmé (las más antiguas primero, para atenderlas en orden). */
export const porConfirmar = `
  SELECT e.id::int AS id, e.numero, e.fecha, e.turno, ${persona("ue")} AS entrega_nombre,
         (SELECT count(*)::int FROM "SphaerAI_turnos_entrega_detalle" d WHERE d.entrega_id = e.id) AS tareas
    FROM "SphaerAI_turnos_entrega" e
    JOIN usu_usuario ue ON ue.cod = e.usuario_entrega
   WHERE e.usuario_recibe = $1 AND e.recibida_en IS NULL
   ORDER BY e.numero ASC
   LIMIT 50`;

/**
 * Entregas pendientes de confirmar de quien recibe cuyas tareas ya están todas revisadas (las que siguen a su cargo y sin revisar no cuentan
 * como revisadas; las constancias y las que ya pasaron a otra persona no cuentan para nada). Si revisó todo lo que le enviaron, lo recibió.
 */
export const entregasRevisadas = (modulos) => `
  SELECT e.id::int AS id FROM "SphaerAI_turnos_entrega" e
   WHERE e.usuario_recibe = $1 AND e.recibida_en IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM "SphaerAI_turnos_entrega_detalle" d
        WHERE d.entrega_id = e.id AND (${modulos
          .map((m) => `(d.modulo = '${m.clave}' AND EXISTS (SELECT 1 FROM ${m.tabla} r WHERE r.id = d.registro_id AND r.estado = 1 AND r.usuariorecibetur_id = e.usuario_recibe AND r.revisado IS NULL AND r.usuariorevisado_id IS NULL))`)
          .join(" OR ")}))
   ORDER BY e.numero`;
