/**
 * Generador del paquete SQL de "Entrega de turnos" (migración del sistema original a SphaerAI).
 *
 * Lee la base RESTAURADA del respaldo del sistema original (solo lectura) y escribe en esta carpeta:
 *   00_precheck.sql, 01_crear_tablas.sql, 02_datos.sql, 03_ajustar_secuencias.sql, 04_verificar.sql, 05_deshacer.sql
 *
 * 02_datos.sql contiene datos de personas (nombres, correos, hashes de contraseña): NO se versiona (ver .gitignore).
 * Los demás archivos no tienen datos personales y sí se versionan.
 *
 * Uso (las credenciales van solo por variables de entorno, nunca en archivos):
 *   LEGACY_PGHOST=localhost LEGACY_PGPORT=5432 LEGACY_PGUSER=... LEGACY_PGPASSWORD=... LEGACY_PGDATABASE=turnos_local \
 *   node scripts/entrega_turnos/generar_paquete.js
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const DIR = path.dirname(fileURLToPath(import.meta.url));
// Las fechas se copian tal cual (texto), sin que JavaScript las reinterprete por zona horaria.
pg.types.setTypeParser(1114, (v) => v); // timestamp
pg.types.setTypeParser(1184, (v) => v); // timestamptz

const P = "SphaerAI_turnos_";
const T = (n) => `"${P}${n}"`;

// Módulos de registro ACTIVOS en el menú del sistema original (legacy -> nombre nuevo).
// Novedades, Esquemas suplementarios, Transferencias de carga y ET Transferencias están desactivados en el original y no se migran.
const MODULOS = [
  { legacy: "et_seccionamientos", nuevo: "eventos", titulo: "Eventos" },
  { legacy: "transferencias_zonas", nuevo: "transferencias", titulo: "Transferencia por zona" },
  { legacy: "rtu_perturbadas", nuevo: "rtu_perturbadas", titulo: "RTU perturbadas" },
  { legacy: "et_sobrecargas", nuevo: "sobrecargas", titulo: "Sobrecargas" },
  { legacy: "et_actuaciones", nuevo: "actuaciones", titulo: "Actuaciones" },
  { legacy: "et_alarmas_activas", nuevo: "alarmas_activas", titulo: "Alarmas activas" },
  { legacy: "et_fallos_sistemas_corporativos", nuevo: "fallos_sistemas", titulo: "Fallos de sistemas corporativos" },
  { legacy: "et_personal_scd", nuevo: "personal_scd", titulo: "Personal en subestaciones (SCD)" },
  { legacy: "et_hechos_relevantes", nuevo: "hechos_relevantes", titulo: "Hechos relevantes" },
  { legacy: "et_coordinacion_oms", nuevo: "coordinacion_oms", titulo: "Coordinación OMS" },
  { legacy: "consignaciones_ejecutar", nuevo: "consignaciones_ejecutar", titulo: "Consignaciones por ejecutar" },
  { legacy: "consignaciones_ejecutadas", nuevo: "consignaciones_ejecutadas", titulo: "Consignaciones ejecutadas" },
];

// Columnas de ciclo de vida que todo registro comparte; se estandarizan y no se tratan como "específicas" del módulo.
const CICLO = new Set([
  "id", "zona_id", "seccion_id", "turnocrear", "turnofinalizar", "usuariocrear_id", "usuariofinaliza_id", "usuariorevisado_id",
  "usuarioinformediario_id", "usuarioentregatur_id", "usuariorecibetur_id", "fechaentregatur", "revisado", "informediario",
  "estado", "fechacrearinicial", "fechacrearfin",
]);
const COLS_USUARIO = ["usuariocrear_id", "usuariofinaliza_id", "usuariorevisado_id", "usuarioinformediario_id", "usuarioentregatur_id", "usuariorecibetur_id"];
// Parámetros del original que guardan credenciales: no se migran.
const PARAMETROS_EXCLUIDOS = ["UserSMTP", "Password"];

const lit = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return `'${String(v).replace(/'/g, "''")}'`;
};
// zona/sección 0 significa "sin asignar" en el original; en SphaerAI es NULL (permite claves foráneas).
const idONull = (v) => (v === null || v === undefined || Number(v) === 0 ? null : Number(v));
// Defecto del original: el informe diario fija ciudad_evento 4 = Cesar, pero el catálogo actual tiene Cesar con id 9. Los registros
// guardados con 4 (hoy huérfanos) se pasan a 9. En SphaerAI el informe se arma por nombre de región, no por un id fijo.
const CIUDAD_REMAP = { 4: 9 };
const ciudad = (v) => (v === null || v === undefined ? null : CIUDAD_REMAP[v] ?? v);

function tipoPg(c) {
  switch (c.data_type) {
    case "integer": return "INTEGER";
    case "text": return "TEXT";
    case "character varying": return c.character_maximum_length ? `VARCHAR(${c.character_maximum_length})` : "VARCHAR";
    case "character": return "VARCHAR(10)";
    case "timestamp without time zone": return "TIMESTAMP";
    case "timestamp with time zone": return "TIMESTAMPTZ";
    default: throw new Error(`Tipo no previsto: ${c.data_type} (${c.column_name})`);
  }
}

const cliente = new pg.Client({
  host: process.env.LEGACY_PGHOST, port: process.env.LEGACY_PGPORT, user: process.env.LEGACY_PGUSER,
  password: process.env.LEGACY_PGPASSWORD, database: process.env.LEGACY_PGDATABASE,
});
await cliente.connect();
const q = async (sql, params) => (await cliente.query(sql, params)).rows;

const columnas = async (tabla) =>
  q(`SELECT column_name, data_type, character_maximum_length, is_nullable FROM information_schema.columns
     WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [tabla]);
const contar = async (tabla, where = "") => Number((await q(`SELECT count(*)::int AS n FROM ${tabla} ${where}`))[0].n);

// ────────────────────────────────────────────────────────────────────────────────────────────────
// 01_crear_tablas.sql
// ────────────────────────────────────────────────────────────────────────────────────────────────
const ddl = [];
ddl.push(`-- 01_crear_tablas.sql — Entrega de turnos (esquema por empresa). Generado por generar_paquete.js; no editar a mano.
-- Requisitos: existen usu_usuario y usu_usuarioperfil (módulo de usuarios de SphaerAI).
-- Convención: tablas "SphaerAI_turnos_*". zona_id / seccion_id NULL = "sin asignar" (0 en el sistema original).
\\set ON_ERROR_STOP on
BEGIN;

-- Catálogos -------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ${T("zona")} (
    id      INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre  VARCHAR(100) NOT NULL,
    estado  INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ${T("seccion")} (
    id       INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre   VARCHAR(100) NOT NULL,
    zona_id  INTEGER REFERENCES ${T("zona")}(id),
    estado   INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ${T("turno")} (
    id           INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre       VARCHAR(100) NOT NULL,
    hora_inicio  TIME NOT NULL,
    hora_fin     TIME NOT NULL
);
-- Los roles del módulo son perfiles de SphaerAI (usu_usuarioperfil). Esta tabla dice qué perfil equivale a qué rol
-- (1 Responsable COR, 2 Jefe de turno COR, 3 Operador MT, 4 Operador Descargo); así renombrar un perfil no rompe el acceso.
CREATE TABLE IF NOT EXISTS ${T("perfil_rol")} (
    codperfil  INTEGER PRIMARY KEY REFERENCES usu_usuarioperfil(cod),
    rol_id     SMALLINT NOT NULL CHECK (rol_id BETWEEN 1 AND 4)
);
CREATE TABLE IF NOT EXISTS ${T("ciudad_evento")} (
    id         INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre     VARCHAR(100) NOT NULL,
    mesas_ids  VARCHAR(500)
);
CREATE TABLE IF NOT EXISTS ${T("parametro")} (
    id      INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre  VARCHAR(200) NOT NULL,
    valor   TEXT,
    tipo    VARCHAR(100),
    estado  INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ${T("str")} (
    id                 INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre             VARCHAR(100) NOT NULL,
    zona_id            INTEGER REFERENCES ${T("zona")}(id),
    seccion_id         INTEGER REFERENCES ${T("seccion")}(id),
    estado             INTEGER NOT NULL DEFAULT 1,
    fechacrearinicial  TIMESTAMPTZ DEFAULT now(),
    fechacrearfin      TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS ${T("str_detalle")} (
    id                 INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    str_id             INTEGER NOT NULL REFERENCES ${T("str")}(id),
    porcentaje_carga   VARCHAR,
    etapa_actuada      VARCHAR,
    tiempo_disparo     VARCHAR,
    estado             INTEGER NOT NULL DEFAULT 1,
    fechacrearinicial  TIMESTAMPTZ DEFAULT now(),
    fechacrearfin      TIMESTAMPTZ
);

-- Datos propios del módulo por persona. Identidad, contraseña, estado y ROL (perfil) viven en usu_usuario / usu_usuarioperfil.
CREATE TABLE IF NOT EXISTS ${T("usuario")} (
    usuario_cod   BIGINT PRIMARY KEY REFERENCES usu_usuario(cod),
    extension     VARCHAR(10),
    direccion     VARCHAR(150),
    departamento  VARCHAR(100),
    ciudad        VARCHAR(100),
    firma_imagen  VARCHAR(500),   -- firma que sale en el informe diario
    legacy_id     INTEGER UNIQUE  -- id del usuario en el sistema original (trazabilidad de la migración)
);
CREATE TABLE IF NOT EXISTS ${T("asignacion")} (
    id           INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    usuario_cod  BIGINT NOT NULL REFERENCES usu_usuario(cod),
    zona_id      INTEGER REFERENCES ${T("zona")}(id),
    seccion_id   INTEGER REFERENCES ${T("seccion")}(id),
    estado       INTEGER NOT NULL DEFAULT 1
);

-- Entregas de turno (NUEVO: el original solo guardaba la última entrega en cada registro) ---------------------------
CREATE TABLE IF NOT EXISTS ${T("entrega")} (
    id               BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    numero           INTEGER NOT NULL,                      -- consecutivo visible: ET-###
    fecha            TIMESTAMPTZ NOT NULL DEFAULT now(),
    turno            VARCHAR(100),
    zona_id          INTEGER REFERENCES ${T("zona")}(id),
    seccion_id       INTEGER REFERENCES ${T("seccion")}(id),
    usuario_entrega  BIGINT NOT NULL REFERENCES usu_usuario(cod),
    usuario_recibe   BIGINT NOT NULL REFERENCES usu_usuario(cod),
    nota             TEXT,
    estado           INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_turnos_entrega_numero ON ${T("entrega")} (numero);
CREATE TABLE IF NOT EXISTS ${T("entrega_detalle")} (
    id               BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    entrega_id       BIGINT NOT NULL REFERENCES ${T("entrega")}(id),
    modulo           VARCHAR(50) NOT NULL,                  -- nombre del módulo: eventos, transferencias, ...
    registro_id      INTEGER NOT NULL,
    prioridad_tarea  SMALLINT
);
CREATE INDEX IF NOT EXISTS idx_turnos_entrega_detalle_entrega ON ${T("entrega_detalle")} (entrega_id);

-- Auditoría (NUEVO: base de la vista "Auditoría COR") ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ${T("auditoria")} (
    id           BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    fecha        TIMESTAMPTZ NOT NULL DEFAULT now(),
    usuario_cod  BIGINT REFERENCES usu_usuario(cod),
    rol_id       SMALLINT,                                  -- rol del módulo al momento de la acción
    accion       VARCHAR(30) NOT NULL,                      -- creacion, edicion, transferencia, revision, ...
    modulo       VARCHAR(50),
    registro_id  INTEGER,
    entrega_id   BIGINT REFERENCES ${T("entrega")}(id),
    detalle      JSONB
);
CREATE INDEX IF NOT EXISTS idx_turnos_auditoria_fecha ON ${T("auditoria")} (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_turnos_auditoria_usuario ON ${T("auditoria")} (usuario_cod);

-- Histórico de informes diarios generados (los archivos viven en disco; aquí solo la referencia) -------------------------
CREATE TABLE IF NOT EXISTS ${T("informes_diarios")} (
    id              INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    usuario_cod     BIGINT NOT NULL REFERENCES usu_usuario(cod),
    ruta            VARCHAR(500) NOT NULL,
    fecha_generado  TIMESTAMPTZ NOT NULL
);

-- Módulos de registro ------------------------------------------------------------------------------------------------`);

const esquemaModulos = {};
for (const m of MODULOS) {
  const cols = await columnas(m.legacy);
  const especificas = cols.filter((c) => !CICLO.has(c.column_name));
  esquemaModulos[m.nuevo] = especificas.map((c) => c.column_name);
  const faltan = [...CICLO].filter((k) => !cols.some((c) => c.column_name === k));
  if (faltan.length) throw new Error(`${m.legacy}: faltan columnas de ciclo de vida: ${faltan.join(", ")}`);
  const lineas = especificas.map((c) => {
    const ref = c.column_name === "ciudad_evento_id" ? ` REFERENCES ${T("ciudad_evento")}(id)` : "";
    return `    ${c.column_name.padEnd(28)} ${tipoPg(c)}${c.is_nullable === "NO" ? " NOT NULL" : ""}${ref}`;
  });
  ddl.push(`
-- ${m.titulo} (original: ${m.legacy})
CREATE TABLE IF NOT EXISTS ${T(m.nuevo)} (
    id                        INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
${lineas.join(",\n")},
    zona_id                   INTEGER REFERENCES ${T("zona")}(id),
    seccion_id                INTEGER REFERENCES ${T("seccion")}(id),
    turnocrear                VARCHAR(100),
    turnofinalizar            VARCHAR(100),
${COLS_USUARIO.map((u) => `    ${u.padEnd(28)} BIGINT REFERENCES usu_usuario(cod)`).join(",\n")},
    fechaentregatur           TIMESTAMP,
    entrega_id                BIGINT REFERENCES ${T("entrega")}(id),   -- última entrega que movió este registro (NUEVO)
    revisado                  INTEGER,
    informediario             INTEGER,
    estado                    INTEGER NOT NULL DEFAULT 1,              -- 1 abierto, 2 finalizado, -1 anulado
    prioridad_tarea           SMALLINT NOT NULL DEFAULT 2 CHECK (prioridad_tarea BETWEEN 1 AND 3),  -- 1 alta, 2 media, 3 baja (NUEVO)
    fechacrearinicial         TIMESTAMPTZ DEFAULT now(),
    fechacrearfin             TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_turnos_${m.nuevo}_zs_estado ON ${T(m.nuevo)} (zona_id, seccion_id, estado);
CREATE INDEX IF NOT EXISTS idx_turnos_${m.nuevo}_recibe    ON ${T(m.nuevo)} (usuariorecibetur_id);
CREATE INDEX IF NOT EXISTS idx_turnos_${m.nuevo}_crea      ON ${T(m.nuevo)} (usuariocrear_id);`);
}
ddl.push("\nCOMMIT;\n");
fs.writeFileSync(path.join(DIR, "01_crear_tablas.sql"), ddl.join("\n"));

// ────────────────────────────────────────────────────────────────────────────────────────────────
// 02_datos.sql
// ────────────────────────────────────────────────────────────────────────────────────────────────
const out = [];
const emitir = (s) => out.push(s);
const insertar = (tabla, cols, filas, lote = 100) => {
  for (let i = 0; i < filas.length; i += lote) {
    const parte = filas.slice(i, i + lote).map((f) => `  (${f.join(", ")})`);
    emitir(`INSERT INTO ${tabla} (${cols.join(", ")}) VALUES\n${parte.join(",\n")};`);
  }
};
const esperados = {}; // tabla nueva -> filas esperadas tras la carga

emitir(`-- 02_datos.sql — Entrega de turnos: datos migrados del sistema original. GENERADO; contiene datos de personas: NO versionar.
-- Ejecutar DESPUÉS de 01_crear_tablas.sql y 00_precheck.sql (todo en 0). Una sola transacción: si algo falla, no queda nada a medias.
\\set ON_ERROR_STOP on
BEGIN;
`);

// Perfil de SphaerAI para los usuarios que solo usan este módulo
const ROL_PERFIL = {
  1: "Entrega de turnos - Responsable COR",
  2: "Entrega de turnos - Jefe de turno COR",
  3: "Entrega de turnos - Operador MT",
  4: "Entrega de turnos - Operador Descargo",
};
const rolesLegacy = await q("SELECT id, nombre FROM rol ORDER BY id");
const sinPerfil = rolesLegacy.filter((r) => !ROL_PERFIL[r.id]);
if (sinPerfil.length) throw new Error(`Roles del original sin perfil definido: ${sinPerfil.map((r) => `${r.id} ${r.nombre}`).join(", ")}`);
const rolesPerfil = Object.entries(ROL_PERFIL);
emitir(`-- Roles = perfiles de SphaerAI (uno por rol del original) y la tabla que dice qué perfil equivale a qué rol.
INSERT INTO usu_usuarioperfil (nombre)
SELECT v.nombre FROM (VALUES ${rolesPerfil.map(([, n]) => `(${lit(n)})`).join(", ")}) AS v(nombre)
WHERE NOT EXISTS (SELECT 1 FROM usu_usuarioperfil p WHERE p.nombre = v.nombre);

INSERT INTO ${T("perfil_rol")} (codperfil, rol_id)
SELECT p.cod, v.rol_id FROM (VALUES ${rolesPerfil.map(([id, n]) => `(${lit(n)}, ${id})`).join(", ")}) AS v(nombre, rol_id)
JOIN usu_usuarioperfil p ON p.nombre = v.nombre;
`);
esperados.perfil_rol = rolesPerfil.length;

// Catálogos
const zonas = await q("SELECT id, nombre, estado FROM zonas ORDER BY id");
insertar(T("zona"), ["id", "nombre", "estado"], zonas.map((r) => [lit(r.id), lit(r.nombre), lit(r.estado ?? 1)]));
esperados.zona = zonas.length;
const secciones = await q("SELECT id, nombre, zona_id, estado FROM secciones ORDER BY id");
insertar(T("seccion"), ["id", "nombre", "zona_id", "estado"], secciones.map((r) => [lit(r.id), lit(r.nombre), lit(idONull(r.zona_id)), lit(r.estado ?? 1)]));
esperados.seccion = secciones.length;
const turnos = await q("SELECT id, nombre, horainicio::text AS hi, horafin::text AS hf FROM turnos ORDER BY id");
insertar(T("turno"), ["id", "nombre", "hora_inicio", "hora_fin"], turnos.map((r) => [lit(r.id), lit(r.nombre), lit(r.hi), lit(r.hf)]));
esperados.turno = turnos.length;
const ciudades = await q("SELECT id, nombre, mesas_ids FROM ciudad_evento ORDER BY id");
insertar(T("ciudad_evento"), ["id", "nombre", "mesas_ids"], ciudades.map((r) => [lit(r.id), lit(r.nombre), lit(r.mesas_ids)]));
esperados.ciudad_evento = ciudades.length;
const params = await q("SELECT id, nombre, valor, tipo, estado FROM parametros WHERE nombre <> ALL($1) ORDER BY id", [PARAMETROS_EXCLUIDOS]);
insertar(T("parametro"), ["id", "nombre", "valor", "tipo", "estado"], params.map((r) => [lit(r.id), lit(r.nombre), lit(r.valor), lit(r.tipo), lit(r.estado ?? 1)]));
esperados.parametro = params.length;
const strs = await q("SELECT id, nombre, zona_id, seccion_id, estado, fechacrearinicial, fechacrearfin FROM str ORDER BY id");
insertar(T("str"), ["id", "nombre", "zona_id", "seccion_id", "estado", "fechacrearinicial", "fechacrearfin"],
  strs.map((r) => [lit(r.id), lit(r.nombre), lit(idONull(r.zona_id)), lit(idONull(r.seccion_id)), lit(r.estado ?? 1), lit(r.fechacrearinicial), lit(r.fechacrearfin)]));
esperados.str = strs.length;
const strDet = await q("SELECT id, str_id, porcentaje_carga, etapa_actuada, tiempo_disparo, estado, fechacrearinicial, fechacrearfin FROM str_detalle ORDER BY id");
insertar(T("str_detalle"), ["id", "str_id", "porcentaje_carga", "etapa_actuada", "tiempo_disparo", "estado", "fechacrearinicial", "fechacrearfin"],
  strDet.map((r) => [lit(r.id), lit(r.str_id), lit(r.porcentaje_carga), lit(r.etapa_actuada), lit(r.tiempo_disparo), lit(r.estado ?? 1), lit(r.fechacrearinicial), lit(r.fechacrearfin)]));
esperados.str_detalle = strDet.length;

// Usuarios: se crean en usu_usuario (identidad) con el MISMO hash MD5 (SphaerAI también valida con MD5: misma contraseña) y se enlazan al módulo.
const usuarios = await q("SELECT * FROM usuarios ORDER BY id");
emitir(`
-- Usuarios -------------------------------------------------------------------------------------------------------------
CREATE TEMP TABLE _turnos_usuarios_legacy (
    legacy_id INTEGER PRIMARY KEY, usuario VARCHAR, pass VARCHAR, pnombre VARCHAR, papellido VARCHAR, email VARCHAR,
    telefono VARCHAR, celular VARCHAR, estado VARCHAR(3), rol_id INTEGER, extension VARCHAR, direccion VARCHAR,
    departamento VARCHAR, ciudad VARCHAR, firma_imagen VARCHAR
);`);
insertar("_turnos_usuarios_legacy",
  ["legacy_id", "usuario", "pass", "pnombre", "papellido", "email", "telefono", "celular", "estado", "rol_id", "extension", "direccion", "departamento", "ciudad", "firma_imagen"],
  usuarios.map((u) => [
    lit(u.id), lit(String(u.email).trim()), lit(u.password), lit((u.nombre ?? "").trim() || String(u.email).trim()), lit((u.apellido ?? "").trim()),
    lit(u.emailrestablecer ?? ""), lit(u.telefono ?? ""), lit(u.celular ?? ""), lit(Number(u.estado) === 1 ? "On" : "Off"), lit(u.rol_id),
    lit(u.extension), lit(u.direccion), lit(u.departamento), lit(u.ciudad), lit(u.firma_imagen),
  ]));
emitir(`
-- Si ya existe en SphaerAI un usuario con el mismo nombre de ingreso, se REUTILIZA (no se pisa su contraseña); 04_verificar.sql lo informa.
INSERT INTO usu_usuario (usuario, pass, identificacion, pnombre, papellido, email, telefono, celular, estado, codperfil)
SELECT l.usuario, l.pass, 'TURNOS-' || l.legacy_id, l.pnombre, l.papellido, l.email, l.telefono, l.celular, l.estado,
       (SELECT codperfil FROM ${T("perfil_rol")} WHERE rol_id = l.rol_id)
FROM _turnos_usuarios_legacy l
ON CONFLICT (usuario) DO NOTHING;

CREATE TEMP TABLE _turnos_map_usuario AS
SELECT l.legacy_id, u.cod FROM _turnos_usuarios_legacy l JOIN usu_usuario u ON u.usuario = l.usuario;

CREATE FUNCTION pg_temp._tu(INTEGER) RETURNS BIGINT LANGUAGE sql STABLE AS
$$ SELECT cod FROM _turnos_map_usuario WHERE legacy_id = $1 $$;

INSERT INTO ${T("usuario")} (usuario_cod, extension, direccion, departamento, ciudad, firma_imagen, legacy_id)
SELECT m.cod, l.extension, l.direccion, l.departamento, l.ciudad, l.firma_imagen, l.legacy_id
FROM _turnos_usuarios_legacy l JOIN _turnos_map_usuario m ON m.legacy_id = l.legacy_id;
`);
esperados.usuario = usuarios.length;
const usuariosPorRol = Object.keys(ROL_PERFIL).map((id) => [Number(id), usuarios.filter((u) => Number(u.rol_id) === Number(id)).length]);

const asig = await q("SELECT id, usuario_id, zona_id, seccion_id, estado FROM usuario_asignaciones ORDER BY id");
insertar(T("asignacion"), ["id", "usuario_cod", "zona_id", "seccion_id", "estado"],
  asig.map((r) => [lit(r.id), `pg_temp._tu(${r.usuario_id})`, lit(idONull(r.zona_id)), lit(idONull(r.seccion_id)), lit(r.estado ?? 1)]));
esperados.asignacion = asig.length;

// Registros de los 12 módulos
const mu = (v) => (v === null || v === undefined ? "NULL" : `pg_temp._tu(${Number(v)})`);
for (const m of MODULOS) {
  const esp = esquemaModulos[m.nuevo];
  const filas = await q(`SELECT * FROM ${m.legacy} ORDER BY id`);
  esperados[m.nuevo] = filas.length;
  if (!filas.length) { emitir(`-- ${m.titulo}: sin filas en el original.`); continue; }
  emitir(`-- ${m.titulo} (${filas.length} filas)`);
  insertar(T(m.nuevo),
    ["id", ...esp, "zona_id", "seccion_id", "turnocrear", "turnofinalizar", ...COLS_USUARIO, "fechaentregatur", "revisado", "informediario", "estado", "fechacrearinicial", "fechacrearfin"],
    filas.map((r) => [
      lit(r.id), ...esp.map((c) => lit(c === "ciudad_evento_id" ? ciudad(r[c]) : r[c])), lit(idONull(r.zona_id)), lit(idONull(r.seccion_id)), lit(r.turnocrear), lit(r.turnofinalizar),
      ...COLS_USUARIO.map((u) => mu(r[u])), lit(r.fechaentregatur), lit(r.revisado), lit(r.informediario), lit(r.estado ?? 1), lit(r.fechacrearinicial), lit(r.fechacrearfin),
    ]));
}

const hist = await q("SELECT id, user_id, ruta, fecha_generado FROM historicos_informes_diarios ORDER BY id");
insertar(T("informes_diarios"), ["id", "usuario_cod", "ruta", "fecha_generado"],
  hist.map((r) => [lit(r.id), mu(r.user_id), lit(r.ruta), lit(r.fecha_generado)]));
esperados.informes_diarios = hist.length;

emitir("\nCOMMIT;\n");
fs.writeFileSync(path.join(DIR, "02_datos.sql"), out.join("\n"));

// ────────────────────────────────────────────────────────────────────────────────────────────────
// 00 / 03 / 04 / 05 (sin datos personales; se versionan)
// ────────────────────────────────────────────────────────────────────────────────────────────────
const nuevas = ["zona", "seccion", "turno", "perfil_rol", "ciudad_evento", "parametro", "str", "str_detalle", "usuario", "asignacion", "entrega", "entrega_detalle", "auditoria", "informes_diarios", ...MODULOS.map((m) => m.nuevo)];
const conIdentidadConDatos = ["zona", "seccion", "turno", "ciudad_evento", "parametro", "str", "str_detalle", "asignacion", "informes_diarios", ...MODULOS.map((m) => m.nuevo)];
const valoresTablas = (lista) => lista.map((n) => `('${P}${n}')`).join(", ");

fs.writeFileSync(path.join(DIR, "00_precheck.sql"), `-- 00_precheck.sql: ejecutar DESPUÉS de 01_crear_tablas.sql y ANTES de 02_datos.sql.
-- Todas las filas deben decir 0 y los "chequeos" deben decir OK. Si no, NO cargues: revisa antes.
SELECT t.tabla, COALESCE((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', t.tabla), false, true, '')))[1]::text::int, -1) AS filas
FROM (VALUES ${valoresTablas(nuevas)}) AS t(tabla)
ORDER BY filas DESC, t.tabla;

SELECT 'los perfiles "Entrega de turnos - ..." aún no existen' AS chequeo,
       CASE WHEN NOT EXISTS (SELECT 1 FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %') THEN 'OK' ELSE 'REVISAR: ya existen' END AS resultado
UNION ALL
SELECT 'no hay usuarios migrados antes (identificacion TURNOS-%)',
       CASE WHEN NOT EXISTS (SELECT 1 FROM usu_usuario WHERE identificacion LIKE 'TURNOS-%') THEN 'OK' ELSE 'REVISAR: ya hay' END;
`);

fs.writeFileSync(path.join(DIR, "03_ajustar_secuencias.sql"), `-- 03_ajustar_secuencias.sql: ejecutar DESPUÉS de 02_datos.sql. Las filas se cargaron con id explícito; esto deja la identidad lista
-- para que los próximos registros no choquen con los migrados.
${conIdentidadConDatos.map((n) => `SELECT setval(pg_get_serial_sequence('"${P}${n}"', 'id'), COALESCE((SELECT MAX(id) FROM "${P}${n}"), 0) + 1, false);`).join("\n")}
`);

fs.writeFileSync(path.join(DIR, "04_verificar.sql"), `-- 04_verificar.sql: ejecutar al final. Compara lo cargado con lo que había en el respaldo del sistema original
-- (generado el ${new Date().toISOString().slice(0, 10)}) y revisa la integridad. Todo debe decir OK.
SELECT e.tabla, e.esperado, a.actual, CASE WHEN e.esperado = a.actual THEN 'OK' ELSE 'REVISAR' END AS resultado
FROM (VALUES ${nuevas.filter((n) => n in esperados).map((n) => `('${P}${n}', ${esperados[n]})`).join(", ")}) AS e(tabla, esperado)
CROSS JOIN LATERAL (SELECT COALESCE((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', e.tabla), false, true, '')))[1]::text::int, -1) AS actual) a
ORDER BY (e.esperado = a.actual), e.tabla;

-- Usuarios por rol (el rol sale del perfil de SphaerAI) --------------------------------------------------------------
SELECT 'usuarios con rol ' || v.rol_id AS chequeo, v.esperado, COALESCE(c.actual, 0) AS actual,
       CASE WHEN v.esperado = COALESCE(c.actual, 0) THEN 'OK' ELSE 'REVISAR' END AS resultado
FROM (VALUES ${usuariosPorRol.map(([id, n]) => `(${id}, ${n})`).join(", ")}) AS v(rol_id, esperado)
LEFT JOIN (SELECT pr.rol_id, count(*) AS actual FROM ${T("usuario")} tu JOIN usu_usuario u ON u.cod = tu.usuario_cod
           JOIN ${T("perfil_rol")} pr ON pr.codperfil = u.codperfil WHERE u.identificacion LIKE 'TURNOS-%' GROUP BY pr.rol_id) c ON c.rol_id = v.rol_id
ORDER BY v.rol_id;

-- Integridad ----------------------------------------------------------------------------------------------------------
SELECT 'usuarios del módulo sin usuario en usu_usuario' AS chequeo, count(*) AS cantidad FROM ${T("usuario")} u LEFT JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.cod IS NULL
UNION ALL SELECT 'usuarios migrados sin perfil de SphaerAI', count(*) FROM ${T("usuario")} u JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.identificacion LIKE 'TURNOS-%' AND x.codperfil IS NULL
UNION ALL SELECT 'usuarios que YA existían en SphaerAI con el mismo nombre de ingreso (se reutilizaron y conservan su perfil: NO tendrán acceso a turnos hasta que se les asigne un perfil de turnos)', count(*)
  FROM ${T("usuario")} u JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.identificacion NOT LIKE 'TURNOS-%'
UNION ALL SELECT 'contraseñas migradas que no son MD5 de 32 caracteres', count(*) FROM ${T("usuario")} u JOIN usu_usuario x ON x.cod = u.usuario_cod
  WHERE x.identificacion LIKE 'TURNOS-%' AND x.pass !~ '^[0-9a-f]{32}$'
UNION ALL SELECT 'usuarios migrados inactivos en el original (quedan con estado Off y sin acceso al módulo)', count(*)
  FROM ${T("usuario")} u JOIN usu_usuario x ON x.cod = u.usuario_cod WHERE x.identificacion LIKE 'TURNOS-%' AND x.estado <> 'On'
UNION ALL SELECT 'secciones sin zona', count(*) FROM ${T("seccion")} WHERE zona_id IS NULL;
`);

fs.writeFileSync(path.join(DIR, "05_deshacer.sql"), `-- 05_deshacer.sql: SOLO si 00_precheck.sql confirmó que todo estaba vacío antes de cargar. Borra únicamente lo que cargó 02_datos.sql.
-- No borra las tablas (para eso, ver el final) y no toca ningún otro dato de SphaerAI.
\\set ON_ERROR_STOP on
BEGIN;
-- Plantillas de diligenciamiento (16_plantillas.sql): la tabla puede no existir.
DO $$ BEGIN
  IF to_regclass('"${P}plantilla"') IS NOT NULL THEN DELETE FROM ${T("plantilla")}; END IF;
END $$;
${[...MODULOS.map((m) => m.nuevo)].reverse().map((n) => `DELETE FROM ${T(n)};`).join("\n")}
DELETE FROM ${T("auditoria")};
DELETE FROM ${T("entrega_detalle")};
DELETE FROM ${T("entrega")};
DELETE FROM ${T("informes_diarios")};
DELETE FROM ${T("asignacion")};
DELETE FROM ${T("str_detalle")};
DELETE FROM ${T("str")};
DELETE FROM ${T("parametro")};
DELETE FROM ${T("ciudad_evento")};
-- Usuarios: solo los que creó esta carga (identificacion TURNOS-%); los que ya existían y se reutilizaron NO se tocan.
DELETE FROM ${T("usuario")} WHERE legacy_id IS NOT NULL;
DELETE FROM usu_usuario WHERE identificacion LIKE 'TURNOS-%';
-- Perfiles de rol: se quitan solo si ya nadie los usa.
DELETE FROM ${T("perfil_rol")} WHERE codperfil IN (SELECT cod FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %')
  AND NOT EXISTS (SELECT 1 FROM usu_usuario WHERE codperfil = ${T("perfil_rol")}.codperfil);
DELETE FROM ${T("turno")};
DELETE FROM ${T("seccion")};
DELETE FROM ${T("zona")};
-- Acceso al menú de esos perfiles (lo dio 06_menu.sql). La entrada del menú se conserva: 06 es idempotente y la reutiliza.
DELETE FROM usu_usuarioacceso WHERE codperfil IN (SELECT cod FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %')
  AND NOT EXISTS (SELECT 1 FROM usu_usuario WHERE codperfil = usu_usuarioacceso.codperfil);
DELETE FROM usu_usuarioperfil WHERE nombre LIKE 'Entrega de turnos - %'
  AND NOT EXISTS (SELECT 1 FROM usu_usuario WHERE codperfil = usu_usuarioperfil.cod)
  AND NOT EXISTS (SELECT 1 FROM ${T("perfil_rol")} WHERE codperfil = usu_usuarioperfil.cod);
COMMIT;
-- Para eliminar también las tablas (solo en una base de pruebas), borrar a mano las tablas "${P}*" en orden inverso a su creación.
`);

await cliente.end();
console.log("Paquete generado en", DIR);
console.log("Filas esperadas:", JSON.stringify(esperados));
