// Deja la parte de Entrega de turnos de una empresa lista desde cero con los dos Excel del Centro de Control:
//   1. (--limpiar) borra todo lo operativo de turnos (registros, entregas, informes, auditoría, colaboración, zonas, secciones, STR, catálogo de
//      activos) y las personas con rol de turnos que no son Responsable COR. Se conservan: turnos (horarios), regiones, prioridades y alarmas,
//      roles y permisos por rol, y las personas con rol 1 (administración) y las que no usan turnos.
//   2. Crea un rol por cada cargo de la lista de personal (con los permisos de un rol existente como punto de partida) y su perfil.
//   3. Crea a cada persona de la empresa como usuario de SphaerAI: usuario = cédula, contraseña inicial = cédula, perfil según su cargo.
//   4. Importa el catálogo de activos: zonas, secciones (sectores eléctricos), subestaciones, circuitos, líneas y transformadores.
// Es repetible: lo que ya existe no se duplica (ni roles, ni perfiles, ni personas, ni activos).
//
// Sin --aplicar solo MUESTRA lo que haría (no cambia nada). Con --aplicar lo hace, dentro de una transacción por paso.
// Los Excel se leen en el momento: no se guardan en el repositorio (traen cédulas y correos).
//
// Credenciales de la base solo por variables de entorno: TURNOS_PGHOST TURNOS_PGPORT TURNOS_PGUSER TURNOS_PGPASSWORD TURNOS_PGDATABASE
// El usuario de base necesita permisos de escritura sobre usu_usuario, usu_usuarioperfil y las tablas SphaerAI_turnos_*.
//
// Uso:
//   node scripts/entrega_turnos/cargar_afinia.mjs --personal=LISTA.xlsx --catalogo=CATALOGO.xlsx --empresa=AFINIA --admin=jefecor2 [--limpiar] [--aplicar]
//     --empresa   empresa del Excel a cargar (por defecto AFINIA; las demás filas se ignoran)
//     --admin     usuario con rol Responsable COR que figura en la auditoría y crea los roles
//     --copiar    cargo=rol del que se copian los permisos, p. ej. "PROFESIONAL TURNO CENTRO DE CONTROL=2,PROFESIONAL JR CENTRO DE CONTROL=3"
//                 (por defecto: un cargo cuyo nombre contenga «TURNO» copia al rol 2 y los demás al rol 3)
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import TurnosAdminService from "../../src/services/turnos.admin.service.js";
import TurnosCatalogoService from "../../src/services/turnos.catalogo.service.js";
import { cargarRoles } from "../../src/services/turnos.rolesEmpresa.js";
import { createConectionPG } from "../../src/helpers/connections.js";
import { leerPersonal, nombreDeRolDeCargo } from "../../src/utils/turnosPersonalExcel.js";
import { normalizar } from "../../src/utils/turnosCatalogoExcel.js";

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.length ? v.join("=") : true]; }));
const e = process.env;
const S = { host: e.TURNOS_PGHOST, puerto: e.TURNOS_PGPORT, usuario: e.TURNOS_PGUSER, contrasenia: e.TURNOS_PGPASSWORD, basededatos: e.TURNOS_PGDATABASE };
const aplicar = args.aplicar === true;
const empresa = String(args.empresa ?? "AFINIA");
if (!args.personal || !args.catalogo || !args.admin) {
  console.error("Faltan argumentos. Uso: node scripts/entrega_turnos/cargar_afinia.mjs --personal=LISTA.xlsx --catalogo=CATALOGO.xlsx --admin=USUARIO [--empresa=AFINIA] [--limpiar] [--aplicar]");
  process.exit(2);
}
const q = async (sql, params = []) => (await createConectionPG(S).query(sql, params)).rows;
const uno = async (sql, params = []) => (await q(sql, params))[0];
const titulo = (t) => console.log(`\n== ${t}`);

// Tablas que se vacían con --limpiar (lo operativo) y las que se conservan (configuración). Si aparece una tabla de turnos que no está en ninguna
// lista, el script se detiene: así una tabla nueva nunca se borra ni se conserva por descuido.
const BORRAR = ["actuaciones", "alarmas_activas", "consignaciones_ejecutadas", "consignaciones_ejecutar", "coordinacion_oms", "eventos", "fallos_sistemas", "hechos_relevantes", "personal_scd", "rtu_perturbadas", "sobrecargas", "transferencias",
  "entrega_detalle", "entrega", "informes_diarios", "auditoria", "aviso", "tarea_acceso", "tarea_permiso", "tarea_revision", "equipo_miembro", "equipo", "asignacion", "str_detalle", "str", "activo", "subestacion", "seccion", "zona"];
const CONSERVAR = ["turno", "ciudad_evento", "parametro", "perfil_rol", "rol", "rol_permiso", "usuario"];

const adminUsuario = await uno(`SELECT cod FROM usu_usuario WHERE usuario = $1 AND estado = 'On'`, [String(args.admin)]);
if (!adminUsuario) { console.error(`No existe el usuario administrador «${args.admin}».`); process.exit(2); }
const adminCod = Number(adminUsuario.cod);

// ── Lee los Excel ──────────────────────────────────────────────────────────────────────────────────────────────────────
const libroPersonal = new ExcelJS.Workbook();
await libroPersonal.xlsx.load(readFileSync(String(args.personal)));
const hoja = libroPersonal.worksheets[0];
const filas = [];
hoja.eachRow({ includeEmpty: false }, (row) => filas.push(Array.from({ length: Math.max(0, row.values.length - 1) }, (_u, i) => row.values[i + 1])));
const { personas: todas, avisos } = leerPersonal(filas);
const personas = todas.filter((p) => normalizar(p.empresa) === normalizar(empresa));
const cargos = [...new Set(personas.map((p) => p.cargo).filter(Boolean))];

const copiaDe = new Map();
if (typeof args.copiar === "string") for (const par of args.copiar.split(",")) { const [c, r] = par.split("="); copiaDe.set(normalizar(c), Number(r)); }
const rolBase = (cargo) => copiaDe.get(normalizar(cargo)) ?? (/turno/i.test(cargo) ? 2 : 3);

titulo(`Personal de ${empresa}`);
console.log(`${personas.length} personas de ${todas.length} en el archivo (se ignoran las de otras empresas).`);
for (const c of cargos) console.log(`  cargo «${c}»: ${personas.filter((p) => p.cargo === c).length} personas → rol «${nombreDeRolDeCargo(c)}» (permisos de partida: rol ${rolBase(c)})`);
for (const a of avisos) console.log(`  aviso: ${a}`);

// ── 1. Limpieza ────────────────────────────────────────────────────────────────────────────────────────────────────────
const existentes = (await q(`SELECT relname FROM pg_class WHERE relkind = 'r' AND starts_with(relname, 'SphaerAI_turnos_')`)).map((r) => r.relname.replace("SphaerAI_turnos_", ""));
const sinClasificar = existentes.filter((t) => !BORRAR.includes(t) && !CONSERVAR.includes(t));
if (sinClasificar.length) { console.error(`Hay tablas de turnos sin clasificar (${sinClasificar.join(", ")}): agrégalas a BORRAR o CONSERVAR en este script.`); process.exit(2); }

if (args.limpiar) {
  titulo("Limpieza");
  const aBorrar = BORRAR.filter((t) => existentes.includes(t));
  for (const t of aBorrar) console.log(`  ${t}: ${(await uno(`SELECT count(*)::int n FROM "SphaerAI_turnos_${t}"`)).n} filas`);
  const personasABorrar = await q(`
    SELECT u.cod, u.usuario FROM usu_usuario u JOIN "SphaerAI_turnos_perfil_rol" pr ON pr.codperfil = u.codperfil
     WHERE pr.rol_id <> 1 AND NOT (u.usuario = ANY($1))`, [personas.map((p) => p.cedula)]);
  console.log(`  personas con rol de turnos (que no son Responsable COR) que se borran: ${personasABorrar.length}`);
  if (aplicar) {
    const con = createConectionPG(S);
    await con.connect();
    try {
      await con.query("BEGIN");
      await con.query(`TRUNCATE ${aBorrar.map((t) => `"SphaerAI_turnos_${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
      const ids = personasABorrar.map((p) => p.cod);
      if (ids.length) {
        if (existentes.includes("usuario")) await con.query(`DELETE FROM "SphaerAI_turnos_usuario" WHERE usuario_cod = ANY($1)`, [ids]);
        await con.query(`DELETE FROM usu_usuario WHERE cod = ANY($1)`, [ids]);
      }
      await con.query("COMMIT");
      console.log("  listo.");
    } catch (err) {
      await con.query("ROLLBACK");
      throw err;
    }
  }
}

// ── 2. Roles y perfiles ────────────────────────────────────────────────────────────────────────────────────────────────
titulo("Roles y perfiles");
const adm = TurnosAdminService.getInstance();
const perfilPorCargo = new Map();
for (const cargo of cargos) {
  const nombreRol = nombreDeRolDeCargo(cargo);
  const nombrePerfil = `Entrega de turnos - ${nombreRol}`;
  let rol = (await cargarRoles(S)).find((r) => normalizar(r.nombre) === normalizar(nombreRol));
  if (!rol) {
    console.log(`  crear rol «${nombreRol}» (permisos del rol ${rolBase(cargo)})`);
    if (aplicar) {
      await adm.rolCrear(S, adminCod, { nombre: nombreRol, descripcion: `Cargo «${cargo}» del Centro de Control`, copiar_de: rolBase(cargo) });
      rol = (await cargarRoles(S)).find((r) => normalizar(r.nombre) === normalizar(nombreRol));
    }
  } else console.log(`  el rol «${nombreRol}» ya existe (rol ${rol.id})`);
  let perfil = await uno(`SELECT cod FROM usu_usuarioperfil WHERE nombre = $1`, [nombrePerfil]);
  if (!perfil) {
    console.log(`  crear perfil «${nombrePerfil}»`);
    if (aplicar) perfil = await uno(`INSERT INTO usu_usuarioperfil (nombre) VALUES ($1) RETURNING cod`, [nombrePerfil]);
  } else console.log(`  el perfil «${nombrePerfil}» ya existe`);
  if (aplicar && perfil && rol) {
    await adm.perfilRol(S, adminCod, perfil.cod, { rol_id: rol.id }); // asigna el rol y da acceso al menú «Entrega de turnos»
    perfilPorCargo.set(cargo, Number(perfil.cod));
  }
}

// ── 3. Personas ────────────────────────────────────────────────────────────────────────────────────────────────────────
titulo("Usuarios");
let nuevos = 0;
let existentesUsuarios = 0;
for (const p of personas) {
  const ya = await uno(`SELECT cod FROM usu_usuario WHERE usuario = $1 OR identificacion = $1`, [p.cedula]);
  if (ya) { existentesUsuarios += 1; continue; }
  nuevos += 1;
  if (!aplicar) continue;
  await q(
    `INSERT INTO usu_usuario (usuario, pass, identificacion, pnombre, snombre, papellido, sapellido, email, estado, codperfil)
     VALUES ($1::varchar, MD5($1::text), $1::varchar, $2, $3, $4, $5, $6, 'On', $7)`,
    [p.cedula, p.pnombre, p.snombre, p.papellido, p.sapellido, p.email ?? "0", perfilPorCargo.get(p.cargo)],
  );
}
console.log(`  ${aplicar ? "creados" : "por crear"}: ${nuevos} · ya existían: ${existentesUsuarios} (usuario y contraseña inicial = cédula)`);

// ── 4. Catálogo de activos ─────────────────────────────────────────────────────────────────────────────────────────────
titulo("Catálogo de activos (zonas, secciones, subestaciones, circuitos y transformadores)");
if (aplicar) {
  const r = await TurnosCatalogoService.getInstance().importar(S, adminCod, readFileSync(String(args.catalogo)), { empresa });
  console.log(`  zonas nuevas ${r.zonas_nuevas}, secciones nuevas ${r.secciones_nuevas}, subestaciones nuevas ${r.subestaciones_nuevas} (${r.subestaciones_actualizadas} ya existían), activos nuevos ${r.activos_nuevos} (${r.activos_existentes} ya existían)`);
  for (const a of r.avisos) console.log(`  aviso: ${a}`);
} else console.log("  (se importaría con --aplicar)");

console.log(`\n${aplicar ? "Hecho." : "Simulación terminada: no se cambió nada. Repite con --aplicar para hacerlo."}`);
process.exit(0);
