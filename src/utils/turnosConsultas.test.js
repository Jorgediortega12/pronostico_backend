// Consulta global de tareas (Consultas). Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { consultar, ORDENES, TOPE_TOTAL } from "../querys/turnos.consultas.query.js";
import { MODULOS } from "./turnosModulos.js";
import { inicioDelTurno, turnoVigente } from "./turnosPermisos.js";

const base = { modulos: Object.values(MODULOS), estado: "todos", orden: "creacion", sentido: "desc", limite: 25, offset: 0 };

test("la página elige las claves de cada módulo con tope y trae el detalle solo de las elegidas", () => {
  const { sqlPagina } = consultar(base);
  assert.equal(sqlPagina.split("UNION ALL").length, 2 * base.modulos.length - 1, "un bloque de claves y uno de detalle por módulo");
  assert.match(sqlPagina, /WITH pagina AS/);
  assert.match(sqlPagina, /LIMIT 25/);
  for (const m of base.modulos) {
    assert.ok(sqlPagina.includes(`'${m.clave}' AS modulo`));
    assert.ok(sqlPagina.includes(`SELECT id FROM pagina WHERE modulo = '${m.clave}'`));
  }
});

test("el total se cuenta con tope para que una búsqueda amplia no recorra todo", () => {
  const { sqlTotal, paramsTotal } = consultar(base);
  assert.equal(sqlTotal.split(`LIMIT ${TOPE_TOTAL + 1}`).length - 1, base.modulos.length + 1);
  assert.deepEqual(paramsTotal, []);
});

test("sin filtros no hay condición de zona, de texto ni de persona; el estado trae pendientes y resueltas", () => {
  const { sqlPagina, paramsPagina } = consultar(base);
  assert.ok(!/zona_id = \$|zona_id IS NULL/.test(sqlPagina));
  assert.ok(!/ILIKE/.test(sqlPagina));
  assert.match(sqlPagina, /r\.estado IN \(1, 2\)/);
  assert.deepEqual(paramsPagina, [25, 0]);
});

test("el texto, la persona y las fechas van como parámetros, nunca dentro del SQL", () => {
  const peligro = "'; DROP TABLE x; --";
  const { sqlPagina, paramsPagina, paramsTotal } = consultar({ ...base, q: peligro, creador: "Ana", desde: "2026-01-01", hasta: "2026-12-31" });
  assert.ok(!sqlPagina.includes("DROP TABLE"));
  assert.ok(paramsPagina.includes("%'; DROP TABLE x; --%"));
  assert.ok(paramsPagina.includes("%Ana%"));
  assert.ok(paramsPagina.includes("2026-01-01") && paramsPagina.includes("2026-12-31"));
  assert.equal(paramsPagina.length, paramsTotal.length + 2, "la página solo suma el límite y el desplazamiento");
});

test("los comodines de LIKE se escapan", () => {
  const { paramsPagina } = consultar({ ...base, q: "50%_x" });
  assert.ok(paramsPagina.includes("%50\\%\\_x%"));
});

test("un número busca también por el número de tarea", () => {
  const { sqlPagina, paramsPagina } = consultar({ ...base, q: "123" });
  assert.ok(paramsPagina.includes(123));
  assert.match(sqlPagina, /r\.id = \$\d+/);
});

test("las personas se buscan por código con una subconsulta, sin unir usuarios a cada tarea", () => {
  const { sqlPagina } = consultar({ ...base, creador: "Ana", receptor: "Luis" });
  assert.match(sqlPagina, /r\.usuariocrear_id IN \(SELECT uu\.cod FROM usu_usuario uu/);
  assert.match(sqlPagina, /r\.usuariorecibetur_id IN \(SELECT uu\.cod FROM usu_usuario uu/);
  assert.ok(!/JOIN usu_usuario uc ON uc\.cod = r\.usuariocrear_id\s+WHERE/.test(sqlPagina.split("pg.pos")[0].split("pagina AS")[1] ?? ""));
});

test("el orden sale de una lista blanca", () => {
  assert.match(consultar({ ...base, orden: "algo; DROP", sentido: "x" }).sqlPagina, /ORDER BY r\.fechacrearinicial DESC/);
  assert.match(consultar({ ...base, orden: "evento", sentido: "asc" }).sqlPagina, /ORDER BY r\.fechainicio::timestamp ASC/);
  assert.deepEqual(Object.keys(ORDENES), ["creacion", "evento"]);
});

test("el turno actual limita por fecha de creación; las otras condiciones solo se agregan cuando corresponden", () => {
  assert.ok(!/fechacrearinicial >= \$/.test(consultar(base).sqlPagina));
  assert.match(consultar({ ...base, creadaDesde: "2026-12-09T11:00:00.000Z" }).sqlPagina, /r\.fechacrearinicial >= \$\d+::timestamptz/);
  assert.ok(!/SphaerAI_turnos_tarea_acceso/.test(consultar(base).sqlPagina));
  assert.match(consultar({ ...base, visiblePara: 7 }).sqlPagina, /SphaerAI_turnos_tarea_acceso/);
  assert.match(consultar({ ...base, soloTurno: { turno: "MAÑANA", yo: 7 } }).sqlPagina, /r\.turnocrear = \$\d+/);
});

test("zona: una lista de áreas filtra por zona y sección; un número, por esa zona", () => {
  assert.match(consultar({ ...base, zona: [{ zonaId: 2, seccionId: 4 }] }).sqlPagina, /zona_id = \$\d+ AND \(r\.seccion_id = \$\d+/);
  assert.match(consultar({ ...base, zona: 2, seccionId: 4 }).sqlPagina, /r\.seccion_id = \$\d+/);
});

test("rango de creación: contra el instante, en días de Colombia", () => {
  const { sqlPagina } = consultar({ ...base, desde: "2026-10-01", hasta: "2026-10-31" });
  assert.match(sqlPagina, /AT TIME ZONE 'America\/Bogota'/);
  assert.ok(!/fechacrearinicial AT TIME ZONE 'America\/Bogota'\)::date/.test(sqlPagina), "no se convierte la columna (así usaría el índice)");
});

// ── Inicio del turno en curso ──
const TURNOS = [
  { id: 1, nombre: "AMANECIDA", hora_inicio: "22:00:00", hora_fin: "06:00:00" },
  { id: 2, nombre: "MAÑANA", hora_inicio: "06:00:00", hora_fin: "14:00:00" },
  { id: 3, nombre: "TARDE", hora_inicio: "14:00:00", hora_fin: "22:00:00" },
];
const bogota = (iso) => new Date(`${iso}-05:00`);
const empieza = (ahora) => {
  const a = bogota(ahora);
  return inicioDelTurno(turnoVigente(TURNOS, a), a).toISOString();
};

test("el turno en curso empezó la última vez que el reloj marcó su hora de inicio", () => {
  assert.equal(empieza("2026-12-09T09:30:00"), bogota("2026-12-09T06:00:00").toISOString());
  assert.equal(empieza("2026-12-09T06:00:00"), bogota("2026-12-09T06:00:00").toISOString());
  assert.equal(empieza("2026-12-09T21:59:00"), bogota("2026-12-09T14:00:00").toISOString());
});

test("la AMANECIDA cruza la medianoche: a las 03:00 empezó a las 22:00 del día anterior", () => {
  assert.equal(empieza("2026-12-09T03:00:00"), bogota("2026-12-08T22:00:00").toISOString());
  assert.equal(empieza("2026-12-09T23:00:00"), bogota("2026-12-09T22:00:00").toISOString());
});
