-- datos_prueba_informe.sql: tareas de PRUEBA para probar el Informe diario (Excel) y Mi turno. Solo para bases de desarrollo.
-- Todas llevan «[PRUEBA INFORME]» al inicio de su texto (observaciones o motivo): quitar_datos_prueba_informe.sql borra solo esas filas.
--
-- Uso (en la base de la empresa; el paquete SQL ya debe estar cargado):
--   psql -v ON_ERROR_STOP=1 -v usuario=<cod de quien genera el informe> -v otro=<cod de otra persona del mismo rol> -f datos_prueba_informe.sql
-- «usuario» crea las tareas (y las verá en su informe); «otro» es de quien «usuario» recibe algunas por transferencia.
--
-- Qué trae, módulo por módulo (zona 2, hora de Colombia, todo reciente):
--   · tareas normales pendientes marcadas para el informe (salen en el Excel);
--   · una marcada FUERA del informe (informediario = 0): no sale;
--   · una ya RESUELTA (estado 2): no sale;
--   · una RECIBIDA por transferencia, por revisar (sale, con sus marcas en Mi turno).
\set ON_ERROR_STOP on
BEGIN;

-- Columnas de cada fila VALUES: datos del módulo..., horas (hace cuántas horas empezó), inf (1/0 en informe), est (1 pendiente / 2 resuelta),
-- prio (1 alta, 2 media, 3 baja), recibida (true = la creó «otro» y me la transfirió), sec (sección: 3 Occidente, 4 Bolívar).
-- Región (ciudad_evento_id): 1 Bolívar, 2 Córdoba, 3 Sucre, 9 Cesar.

-- ─── Transferencias de carga (por sección) ──────────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_transferencias"
  (origenregistro, circuitoa, cargatransferidamva, porcentage, circuitob, fecha_inicio, fecha_final, motivo,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sec_nombre, v.cto_a, v.mw, v.pct, v.cto_b, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.motivo,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('Bolivar',   'MANGA 1',      '18.5', 45, 'MANGA 3',        6, 1, 1, 1, false, 4, 'Mantenimiento programado del transformador de MANGA 1'),
  ('Bolivar',   'BOSQUE 2',     '9.2',  30, 'TERNERA 4',      4, 1, 1, 2, false, 4, 'Cierre de maniobras por trabajos en la línea'),
  ('Occidente', 'MONTERIA 5',   '12.0', 60, 'CERETE 2',       8, 1, 1, 1, true,  3, 'Transferencia recibida del turno anterior'),
  ('Occidente', 'SAHAGUN 3',    '7.4',  25, 'PLANETA RICA 1', 5, 0, 1, 3, false, 3, 'Maniobra fuera del informe diario'),
  ('Bolivar',   'CHAMBACU 1',   '5.0',  20, 'EL CARMEN 2',   10, 1, 2, 3, false, 4, 'Transferencia ya finalizada')
) AS v(sec_nombre, cto_a, mw, pct, cto_b, horas, inf, est, prio, recibida, sec, motivo);

-- ─── Eventos (SDL - STR), una tabla por región en el informe ────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_eventos"
  (ciudad_evento_id, incidencia, subestacion, circuito, elemento, fechainicio, fechafin, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.region, v.incidencia, v.sub, v.circuito, v.elemento, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  (1, 701101, 'EL CARMEN',     'EL CARMEN 1',    'R-1025',   5, 1, 1, 1, false, 4, 'Disparo con cierre exitoso del reconectador R-1025'),
  (1, 701102, 'SAN PABLO',     'S-AUX-CURUMANI', 'INT-402',  9, 1, 1, 2, false, 4, 'Apertura por falla temporal, se normaliza el circuito'),
  (2, 701103, 'MONTERIA 110',  'MONTERIA 4',     'R-2210',   3, 1, 1, 1, false, 3, 'Disparo por descarga atmosférica en la línea'),
  (2, 701104, 'CERETE',        'CERETE 2',       'SEC-118',  7, 1, 1, 3, true,  3, 'Evento recibido por transferencia, en revisión con campo'),
  (3, 701105, 'SINCELEJO',     'SINCELEJO 3',    'R-3301',   4, 1, 1, 2, false, 4, 'Falla en cable de media tensión, cuadrilla en sitio'),
  (3, 701106, 'COROZAL',       'COROZAL 1',      'INT-77',  11, 0, 1, 3, false, 4, 'Evento fuera del informe diario'),
  (9, 701107, 'VALLEDUPAR',    'VALLEDUPAR 5',   'R-4410',   6, 1, 1, 1, false, 3, 'Disparo con cierre fallido, se envía cuadrilla'),
  (9, 701108, 'AGUACHICA',     'AGUACHICA 2',    'SEC-52',   8, 1, 2, 2, false, 3, 'Evento ya resuelto')
) AS v(region, incidencia, sub, circuito, elemento, horas, inf, est, prio, recibida, sec, obs);

-- ─── RTU perturbadas ────────────────────────────────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_rtu_perturbadas"
  (subestacion, equipo, fechainicio, fechafin, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sub, v.equipo, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('VILLANUEVA',   'RTU-10125', 14, 1, 1, 1, false, 3, 'Sin comunicación con el SCADA desde la madrugada'),
  ('BALLENAS',     'RTU-BAL-2', 10, 1, 1, 2, false, 4, 'Pérdida intermitente de telemetría'),
  ('HATO NUEVO',   'RTU-HN-1',   6, 1, 1, 3, true,  3, 'RTU recibida en turno anterior, pendiente de visita'),
  ('PUERTA DE ORO','RTU-PO-4',  12, 0, 1, 3, false, 3, 'RTU fuera del informe diario'),
  ('CORDIALIDAD',  'RTU-COR-1', 20, 1, 2, 2, false, 4, 'RTU restablecida')
) AS v(sub, equipo, horas, inf, est, prio, recibida, sec, obs);

-- ─── Sobrecargas de transformadores y circuitos ─────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_sobrecargas"
  (subestacion, elemento, fechainicio, fechafin, limite_actual, limite_referencia, ciudad_evento_id, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sub, v.elemento, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, v.actual, v.limite, v.region, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('CARTAGENA 66', 'TR-1', 7, 118, 100, 1, 1, 1, 1, false, 4, 'Transformador al 118 % de su capacidad nominal'),
  ('MONTERIA 110', 'TR-2', 5,  92,  80, 2, 1, 1, 2, false, 3, 'Carga por encima del límite de referencia'),
  ('SINCELEJO',    'TR-3', 9, 105, 100, 3, 1, 1, 2, true,  4, 'Sobrecarga recibida por transferencia'),
  ('VALLEDUPAR',   'CTO 5', 4, 88,  70, 9, 0, 1, 3, false, 3, 'Sobrecarga fuera del informe diario')
) AS v(sub, elemento, horas, actual, limite, region, inf, est, prio, recibida, sec, obs);

-- ─── Actuación de esquemas ──────────────────────────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_actuaciones"
  (elemento, carga, mw, etapa, fechainicio, fechafin, ciudad_evento_id, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.elemento, v.carga, v.mw, v.etapa, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, v.region, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('CTO 5 MANGA',    30, 12, 'ETAPA 2', 6, 1, 1, 1, 1, false, 4, 'Deslastre automático por baja frecuencia'),
  ('CTO 8 MONTERIA', 45, 18, 'ETAPA 3', 4, 2, 1, 1, 2, false, 3, 'Actuación del esquema por subtensión'),
  ('CTO 2 SUCRE',    20,  8, 'ETAPA 1', 8, 3, 1, 2, 3, false, 4, 'Esquema actuado y normalizado')
) AS v(elemento, carga, mw, etapa, horas, region, inf, est, prio, recibida, sec, obs);

-- ─── Alarmas activas más representativas (prioridad y tipo salen de los parámetros) ────────────────────────────────────
INSERT INTO "SphaerAI_turnos_alarmas_activas"
  (subestacion, elemento, prioridad, tipo_alarma, fechainicio, fechafin, ciudad_evento_id, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sub, v.elemento, v.prioridad, v.tipo, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, v.region, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('EL CARMEN',  'TR-01',   1, 1, 3, 1, 1, 1, 1, false, 4, 'Falla en ventiladores del transformador'),
  ('SAN PABLO',  'INT-12',  2, 2, 6, 1, 1, 1, 2, false, 4, 'Alarma de presión de gas SF6'),
  ('MONTERIA',   'BAT-2',   3, 1, 9, 2, 1, 1, 3, true,  3, 'Banco de baterías con baja tensión'),
  ('SINCELEJO',  'SCADA-5', 2, 1, 5, 3, 0, 1, 3, false, 4, 'Alarma fuera del informe diario'),
  ('VALLEDUPAR', 'TR-07',   1, 2, 8, 9, 1, 2, 2, false, 3, 'Alarma ya atendida')
) AS v(sub, elemento, prioridad, tipo, horas, region, inf, est, prio, recibida, sec, obs);

-- ─── Fallos en sistemas corporativos ────────────────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_fallos_sistemas"
  (tipo_programa, fallo, fechainicio, fechafin, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.programa, v.fallo, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('OMS',          'Caída del servicio de consulta de interrupciones', 4, 1, 1, 1, false, 4, 'Se reinició el servicio, vigilar el comportamiento'),
  ('SCADA',        'Lentitud en la actualización de mímicos',          7, 1, 1, 2, false, 4, 'Soporte técnico notificado'),
  ('GIS',          'Sin acceso al visor cartográfico',                 9, 1, 1, 3, true,  3, 'Falla recibida del turno anterior'),
  ('CORREO',       'Retraso en el envío de reportes',                  5, 0, 1, 3, false, 4, 'Fallo fuera del informe diario')
) AS v(programa, fallo, horas, inf, est, prio, recibida, sec, obs);

-- ─── Personal en subestación sin consignación ───────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_personal_scd"
  (subestacion, nombre, turno, ciudad_evento_id, fechainicio, fechafin, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sub, v.nombre, v.turno, v.region, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('PROCAPS',    'RANDY ROBLES',  'NOCHE', 3, 6, 1, 1, 2, false, 4, 'Personal contratista en sitio sin consignación'),
  ('VILLANUEVA', 'PEDRO PÉREZ',   'DIA',   9, 3, 1, 1, 3, true,  3, 'Inspección visual de la subestación'),
  ('MANATÍ',     'LUIS GÓMEZ',    'DIA',   3, 8, 0, 1, 3, false, 4, 'Registro fuera del informe diario')
) AS v(sub, nombre, turno, region, horas, inf, est, prio, recibida, sec, obs);

-- ─── Hechos relevantes STR y STN ────────────────────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_hechos_relevantes"
  (subestacion, elemento, ciudad_evento_id, fechainicio, fechafin, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sub, v.elemento, v.region, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('HATO NUEVO', 'LÍNEA 110 kV HATO-MONTERIA', 2, 5, 1, 1, 1, false, 3, 'Disparo de línea de transmisión, se normaliza con cierre'),
  ('MANATÍ',     'TR-2 220/110 kV',            1, 7, 1, 1, 1, true,  4, 'Hecho relevante recibido por transferencia'),
  ('SABANALARGA','BAHÍA 3',                    1, 9, 0, 1, 3, false, 4, 'Hecho fuera del informe diario')
) AS v(sub, elemento, region, horas, inf, est, prio, recibida, sec, obs);

-- ─── Coordinación OMS ───────────────────────────────────────────────────────────────────────────────────────────────────
INSERT INTO "SphaerAI_turnos_coordinacion_oms"
  (subestacion, elemento, descargo, ciudad_evento_id, fechainicio, fechafin, observaciones,
   zona_id, seccion_id, turnocrear, turnofinalizar, usuariocrear_id, usuariofinaliza_id, usuarioinformediario_id, usuariorecibetur_id, usuarioentregatur_id,
   fechaentregatur, revisado, informediario, estado, prioridad_tarea, fechacrearinicial, fechacrearfin)
SELECT v.sub, v.elemento, v.descargo, v.region, (now() AT TIME ZONE 'America/Bogota') - v.horas * interval '1 hour',
       CASE WHEN v.est = 2 THEN (now() AT TIME ZONE 'America/Bogota') - (v.horas - 1) * interval '1 hour' END, '[PRUEBA INFORME] ' || v.obs,
       2, v.sec, 'MAÑANA', CASE WHEN v.est = 2 THEN 'MAÑANA' END, CASE WHEN v.recibida THEN :otro ELSE :usuario END, CASE WHEN v.est = 2 THEN :usuario END, :usuario,
       CASE WHEN v.recibida THEN :usuario END, CASE WHEN v.recibida THEN :otro END, CASE WHEN v.recibida THEN now() AT TIME ZONE 'America/Bogota' END,
       CASE WHEN v.recibida THEN NULL ELSE 0 END, v.inf, v.est, v.prio, now(), CASE WHEN v.est = 2 THEN now() END
FROM (VALUES
  ('VILLANUEVA',   'SEC-4545', 'DES-2026-1187', 1, 4, 1, 1, 2, false, 4, 'Descargo coordinado con la cuadrilla de mantenimiento'),
  ('SABANAGRANDE', 'SEC-122',  'DES-2026-1201', 2, 6, 1, 1, 3, true,  3, 'Coordinación recibida del turno anterior'),
  ('CARTAGENA',    'INT-91',   'DES-2026-1190', 1, 8, 0, 1, 3, false, 4, 'Coordinación fuera del informe diario')
) AS v(sub, elemento, descargo, region, horas, inf, est, prio, recibida, sec, obs);

COMMIT;

SELECT 'transferencias' AS modulo, count(*) AS filas_de_prueba FROM "SphaerAI_turnos_transferencias" WHERE motivo LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'eventos', count(*) FROM "SphaerAI_turnos_eventos" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'rtu_perturbadas', count(*) FROM "SphaerAI_turnos_rtu_perturbadas" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'sobrecargas', count(*) FROM "SphaerAI_turnos_sobrecargas" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'actuaciones', count(*) FROM "SphaerAI_turnos_actuaciones" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'alarmas_activas', count(*) FROM "SphaerAI_turnos_alarmas_activas" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'fallos_sistemas', count(*) FROM "SphaerAI_turnos_fallos_sistemas" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'personal_scd', count(*) FROM "SphaerAI_turnos_personal_scd" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'hechos_relevantes', count(*) FROM "SphaerAI_turnos_hechos_relevantes" WHERE observaciones LIKE '[PRUEBA INFORME]%'
UNION ALL SELECT 'coordinacion_oms', count(*) FROM "SphaerAI_turnos_coordinacion_oms" WHERE observaciones LIKE '[PRUEBA INFORME]%';
