// Mide cuánto tarda Consultas (búsqueda de tareas en todos los módulos) en una base con mucho volumen. SOLO LEE.
// Usar con una base de PRUEBAS poblada con datos sintéticos (no con la de producción).
// Credenciales solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// Opcional: TURNOS_USUARIO_LIBRE (usuario sin restricciones, por defecto el primero con rol 1) y TURNOS_USUARIO_RESTRINGIDO.
// Uso: node scripts/entrega_turnos/medir_consultas.mjs
import TurnosConsultasService from "../../src/services/turnos.consultas.service.js";
import { MODULOS } from "../../src/utils/turnosModulos.js";
import { createConectionPG } from "../../src/helpers/connections.js";

const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const svc = TurnosConsultasService.getInstance();
const uno = async (sql) => (await createConectionPG(S).query(sql)).rows[0];

const filasTotales = (await Promise.all(Object.values(MODULOS).map(async (m) => Number((await uno(`SELECT count(*)::int AS n FROM ${m.tabla}`)).n)))).reduce((a, b) => a + b, 0);
const libre = Number(e.TURNOS_USUARIO_LIBRE ?? (await uno(`SELECT u.cod FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE pr.rol_id = 1 AND u.estado='On' AND NOT EXISTS (SELECT 1 FROM "SphaerAI_turnos_asignacion" a WHERE a.usuario_cod = u.cod AND a.estado = 1) ORDER BY u.cod LIMIT 1`)).cod);
const restringido = Number(e.TURNOS_USUARIO_RESTRINGIDO ?? (await uno(`SELECT a.usuario_cod AS cod FROM "SphaerAI_turnos_asignacion" a JOIN usu_usuario u ON u.cod=a.usuario_cod JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil=u.codperfil WHERE a.estado=1 AND u.estado='On' ORDER BY a.usuario_cod LIMIT 1`)).cod);
console.log(`Filas en los módulos: ${filasTotales.toLocaleString("es-CO")} · usuario libre=${libre} · usuario con zonas asignadas=${restringido}\n`);

const ESCENARIOS = [
  ["Sin filtros, página 1", libre, { limite: 25 }],
  ["Sin filtros, página 200", libre, { limite: 25, pagina: 200 }],
  ["Turno actual (por defecto)", libre, { limite: 25, ambito: "turno" }],
  ["Solo pendientes", libre, { estado: "1" }],
  ["Un módulo (Eventos)", libre, { modulos: "eventos" }],
  ["Texto poco común", libre, { q: "ternera" }],
  ["Texto muy común", libre, { q: "prueba" }],
  ["Texto que no existe", libre, { q: "zzzzqq" }],
  ["Número de tarea", libre, { q: "12345" }],
  ["Rango de un mes (creación)", libre, { desde: "2026-10-01", hasta: "2026-10-31" }],
  ["Rango de un mes (evento)", libre, { campo_fecha: "evento", desde: "2026-10-01", hasta: "2026-10-31", orden: "evento" }],
  ["Creada por (nombre)", libre, { creador: "herrera" }],
  ["Combinado: texto + estado + fechas + módulo", libre, { q: "linea", estado: "2", desde: "2026-01-01", modulos: "eventos,alarmas_activas" }],
  ["Persona con zonas asignadas, sin filtros", restringido, { limite: 25 }],
  ["Persona con zonas asignadas, texto", restringido, { q: "ternera" }],
];

const mediana = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
console.log("Escenario".padEnd(48), "resultados".padStart(11), "mediana".padStart(9), "peor".padStart(8));
for (const [nombre, usuario, filtros] of ESCENARIOS) {
  const tiempos = [];
  let total = 0;
  try {
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const r = await svc.consultar(S, usuario, filtros);
      tiempos.push(performance.now() - t0);
      total = r.total;
    }
    console.log(nombre.padEnd(48), total.toLocaleString("es-CO").padStart(11), `${mediana(tiempos).toFixed(0)} ms`.padStart(9), `${Math.max(...tiempos).toFixed(0)} ms`.padStart(8));
  } catch (err) {
    console.log(nombre.padEnd(48), `ERROR: ${err.message}`);
  }
}
process.exit(0);
