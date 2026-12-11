// Envío de una corrida aprobada de la Mesa a Pronósticos (preview o sesión): mapeo puro, servicio/endpoint y escritura en BD.
import { test } from "node:test";
import assert from "node:assert/strict";
import { levantar, pedir, UUID, epmFalso, curva } from "./ajustes.helpers.js";
import { curvasAFilas, nombrePronostico, rangoDeFilas, tipoFilaSesion, inicioVentanaReportada } from "../src/utils/ajustesEnvio.js";
import { guardarEnPronosticos } from "../src/services/ajustes.envio.js";
import { asegurarColumnaOrigen } from "../src/utils/origenPronostico.js";

const dias = Array.from({ length: 7 }, (_, i) => `2026-11-${String(23 + i).padStart(2, "0")}`);
const curvas = (c = curva()) => Object.fromEntries(dias.map((d) => [d, c]));
const corrida = (extra = {}, meta = {}) => ({
  meta: { ucp: "Antioquia", semana_inicio: "2026-11-23", version: 3, estado: "aprobada", ...meta },
  steps: [],
  final_curves: curvas(),
  bloqueos: [],
  eventos: [],
  ...extra,
});

async function con(fn, opts) {
  const ctx = await levantar(opts);
  try {
    await fn(ctx);
  } finally {
    await ctx.cerrar();
  }
}

test("curvasAFilas: ordena por fecha y devuelve 24 valores numéricos", () => {
  const filas = curvasAFilas({ "2026-11-24": curva(2), "2026-11-23": curva(1) });
  assert.deepEqual(filas.map((f) => f.fecha), ["2026-11-23", "2026-11-24"]);
  assert.equal(filas[0].valores.length, 24);
  assert.equal(filas[0].valores[0], 1);
  assert.deepEqual(rangoDeFilas(filas), { fechainicio: "2026-11-23", fechafin: "2026-11-24" });
});

test("curvasAFilas: rechaza vacío, fechas inválidas, largo distinto de 24 y valores no finitos", () => {
  for (const malo of [null, undefined, [], {}, { "23/11/2026": curva() }, { "2026-11-23": curva().slice(0, 23) }, { "2026-11-23": [...curva().slice(0, 23), null] }, { "2026-11-23": [...curva().slice(0, 23), "x"] }, { "2026-11-23": [...curva().slice(0, 23), Infinity] }]) {
    assert.throws(() => curvasAFilas(malo), Error);
  }
});

test("nombrePronostico: igual que Pronósticos (dd/mm del primer día)", () => {
  const filas = curvasAFilas(curvas());
  assert.equal(nombrePronostico({ ucp: "Antioquia", destino: "sesion" }, filas), "AntioquiaAGTE2311");
  assert.equal(nombrePronostico({ ucp: "Antioquia", destino: "preview" }, filas), "PREVIEWAntioquiaAGTE2311");
});

test("curva de 15 días (corte+1 hasta el domingo): nombre por la ventana reportada y P/PM como Pronósticos", () => {
  const quince = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`2026-12-${String(6 + i).padStart(2, "0")}`, curva()]));
  const filas = curvasAFilas(quince);
  assert.equal(inicioVentanaReportada(filas), "2026-12-14");
  assert.equal(nombrePronostico({ ucp: "Antioquia", destino: "sesion" }, filas), "AntioquiaAGTE1412");
  assert.equal(nombrePronostico({ ucp: "Antioquia", destino: "preview" }, filas), "PREVIEWAntioquiaAGTE1412");
  const tipos = filas.map((f) => tipoFilaSesion(f.fecha, filas));
  assert.deepEqual(tipos, [...Array(8).fill("PM"), ...Array(7).fill("P")]);
  // una semana sola (7 días): todo reportado
  assert.deepEqual(curvasAFilas(curvas()).map((f, _i, a) => tipoFilaSesion(f.fecha, a)), Array(7).fill("P"));
});

test("endpoint: preview y sesión de una corrida aprobada", () => {
  const recibidos = [];
  return con(
    async ({ url }) => {
      for (const destino of ["preview", "sesion"]) {
        const r = await pedir(url, "POST", `/corridas/${UUID}/enviar-a-pronosticos`, { destino });
        assert.equal(r.status, 201);
        assert.equal(r.json.success, true);
        assert.equal(r.json.data.destino, destino);
      }
      assert.equal(recibidos.length, 2);
      const [preview, sesion] = recibidos;
      assert.equal(preview.destino, "preview");
      assert.equal(preview.ucp, "Antioquia");
      assert.equal(preview.usuario, "Analista Prueba");
      assert.equal(preview.filas.length, 7);
      assert.equal(sesion.nombrearchivo, "MA_Antioquia_2026-11-23_v3.xlsx");
      assert.match(sesion.observacion, /Mesa de ajustes/);
    },
    {
      epm: epmFalso(() => ({ status: 200, json: corrida() })),
      guardarEnPronosticos: async (_u, datos) => {
        recibidos.push(datos);
        return { codigo: recibidos.length, nombre: "n", version: 1, destino: datos.destino };
      },
    },
  );
});

test("endpoint: corrida no aprobada -> 409, UCP no habilitada -> 422, curva incompleta -> 422, sin guardar", () => {
  let guardados = 0;
  const guardarEnPronosticos = async () => {
    guardados++;
    return {};
  };
  const casos = [
    [corrida({}, { estado: "borrador" }), 409],
    [corrida({}, { ucp: "Narnia" }), 422],
    [corrida({ final_curves: { "2026-11-23": [1, 2] } }), 422],
    [corrida({ final_curves: {} }), 422],
  ];
  return (async () => {
    for (const [cuerpo, esperado] of casos) {
      await con(
        async ({ url }) => {
          const r = await pedir(url, "POST", `/corridas/${UUID}/enviar-a-pronosticos`, { destino: "sesion" });
          assert.equal(r.status, esperado);
          assert.equal(r.json.success, false);
        },
        { epm: epmFalso(() => ({ status: 200, json: cuerpo })), guardarEnPronosticos },
      );
    }
    assert.equal(guardados, 0);
  })();
});

test("endpoint: destino inválido o cuerpo con claves extra -> 422; error de BD -> 500 con mensaje fijo", () =>
  con(
    async ({ url }) => {
      for (const body of [{}, { destino: "otro" }, { destino: "sesion", ucp: "X" }]) {
        const r = await pedir(url, "POST", `/corridas/${UUID}/enviar-a-pronosticos`, body);
        assert.equal(r.status, 422);
      }
      const r = await pedir(url, "POST", `/corridas/${UUID}/enviar-a-pronosticos`, { destino: "preview" });
      assert.equal(r.status, 500);
      assert.equal(r.json.message, "No se pudo enviar la corrida a Pronósticos");
      assert.doesNotMatch(JSON.stringify(r.json), /secreto/);
    },
    {
      epm: epmFalso(() => ({ status: 200, json: corrida() })),
      guardarEnPronosticos: async () => {
        throw new Error("secreto de la base");
      },
    },
  ));

// --- escritura en BD con un cliente pg falso --------------------------------------------------------------
function pgFalso({ tieneOrigen = true, versionPrevia = null, falla = null } = {}) {
  const consultas = [];
  const client = {
    connect: async () => {},
    end: async () => {},
    query: async (sql, params) => {
      consultas.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      if (falla && falla(sql)) throw new Error("boom");
      if (/information_schema/.test(sql)) return { rows: tieneOrigen ? [{}] : [] };
      if (/SELECT version FROM/.test(sql)) return { rows: versionPrevia === null ? [] : [{ version: String(versionPrevia) }] };
      if (/^\s*INSERT INTO (previews|sesiones) /.test(sql)) return { rows: [{ codigo: 55 }] };
      return { rows: [] };
    },
  };
  return { client, consultas };
}

const datosBase = (destino) => ({ destino, ucp: "Antioquia", usuario: "Ana", filas: curvasAFilas(curvas()), observacion: "obs", nombrearchivo: "MA_Antioquia_2026-11-23_v3.xlsx" });
const ahora = () => new Date("2026-12-10T15:30:00Z");

test("guardarEnPronosticos preview: agrega origen, versión+1, cabecera, 7 días tipo P y COMMIT", async () => {
  const { client, consultas } = pgFalso({ tieneOrigen: false, versionPrevia: 2 });
  const r = await guardarEnPronosticos({ session: {} }, datosBase("preview"), { conectar: () => client, ahora });
  assert.deepEqual(r, { codigo: 55, nombre: "PREVIEWAntioquiaAGTE2311", version: 3, destino: "preview" });
  const sqls = consultas.map((c) => c.sql);
  assert.equal(sqls[0], "BEGIN");
  assert.ok(sqls.some((s) => /ALTER TABLE previews ADD COLUMN IF NOT EXISTS origen/.test(s)));
  const cab = consultas.find((c) => /^INSERT INTO previews \(/.test(c.sql));
  assert.deepEqual(cab.params, ["2026-12-10 15:30:00", "Antioquia", "2026-11-23", "2026-11-29", "PREVIEWAntioquiaAGTE2311", "3", "Ana"]);
  assert.ok(consultas.some((c) => /UPDATE previews SET origen/.test(c.sql) && c.params[0] === "mesa_ajustes" && c.params[1] === 55));
  const dias7 = consultas.filter((c) => /^INSERT INTO previews_periodos/.test(c.sql));
  assert.equal(dias7.length, 7);
  assert.equal(dias7[0].params.length, 27);
  assert.equal(dias7[0].params[26], "P");
  assert.equal(sqls.at(-1), "COMMIT");
});

test("guardarEnPronosticos sesión: 42 valores en la cabecera, filas P, archivo enlazado y origen", async () => {
  const { client, consultas } = pgFalso();
  const enlazados = [];
  const r = await guardarEnPronosticos({ session: {} }, datosBase("sesion"), {
    conectar: () => client,
    ahora,
    registrarArchivo: async (_c, d) => {
      enlazados.push(d);
      return true;
    },
  });
  assert.deepEqual(r, { codigo: 55, nombre: "AntioquiaAGTE2311", version: 1, destino: "sesion", en_cascada: true });
  const cab = consultas.find((c) => /^INSERT INTO sesiones \(/.test(c.sql));
  assert.equal(cab.params.length, 42);
  assert.equal(cab.params[12], "AntioquiaAGTE2311");
  assert.equal(cab.params[39], "MA_Antioquia_2026-11-23_v3.xlsx");
  assert.equal(cab.params[41], "obs");
  assert.ok(consultas.some((c) => /UPDATE sesiones SET origen/.test(c.sql)));
  const filas = consultas.filter((c) => /^INSERT INTO sesiones_periodos/.test(c.sql));
  assert.equal(filas.length, 7);
  assert.equal(filas[0].params.length, 29);
  assert.equal(filas[0].params.at(-1), "P");
  assert.deepEqual(enlazados, [{ ucp: "Antioquia", fechaInicio: "2026-11-23", nombrearchivo: "MA_Antioquia_2026-11-23_v3.xlsx" }]);
});

test("guardarEnPronosticos sesión sin Excel guardado: sigue creando la sesión y avisa en_cascada:false", async () => {
  const { client } = pgFalso();
  const r = await guardarEnPronosticos({}, datosBase("sesion"), { conectar: () => client, ahora, registrarArchivo: async () => false });
  assert.equal(r.en_cascada, false);
});

test("guardarEnPronosticos: un fallo hace ROLLBACK, relanza y cierra la conexión", async () => {
  const { client, consultas } = pgFalso({ falla: (sql) => /^\s*INSERT INTO previews_periodos/.test(sql) });
  await assert.rejects(guardarEnPronosticos({}, datosBase("preview"), { conectar: () => client, ahora }), /boom/);
  const sqls = consultas.map((c) => c.sql);
  assert.equal(sqls.at(-1), "ROLLBACK");
  assert.ok(!sqls.includes("COMMIT"));
});

test("asegurarColumnaOrigen: solo tablas permitidas y no altera si la columna ya existe", async () => {
  const { client, consultas } = pgFalso({ tieneOrigen: true });
  await asegurarColumnaOrigen(client, "sesiones");
  assert.equal(consultas.length, 1);
  await assert.rejects(asegurarColumnaOrigen(client, "usuarios; DROP TABLE x"), /no permitida/);
});
