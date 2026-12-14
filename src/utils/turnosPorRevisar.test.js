// Consultas de «tareas por revisar» que bloquean el cierre de sesión. Ejecutar: npm run test:turnos
import { test } from "node:test";
import assert from "node:assert/strict";
import { porRevisarRecibidas, revisarRecibidas } from "../querys/turnos.registros.query.js";
import { MODULOS } from "./turnosModulos.js";

test("cuenta, por módulo, solo lo que me transfirieron y sigue sin revisar, de cualquier zona", () => {
  const modulos = Object.values(MODULOS);
  const { sql, params } = porRevisarRecibidas(modulos, 7);
  assert.deepEqual(params, [7]);
  assert.equal(sql.split("UNION ALL").length, modulos.length);
  for (const m of modulos) assert.ok(sql.includes(`'${m.clave}' AS modulo`));
  assert.match(sql, /r\.estado = 1 AND r\.revisado IS NULL AND r\.usuariorevisado_id IS NULL AND r\.usuariorecibetur_id = \$1/);
  assert.ok(!/zona_id/.test(sql), "no se filtra por zona, como en el original");
});

test("«marcar todas» solo toca lo recibido y sin revisar, y lo deja a mi nombre", () => {
  const sql = revisarRecibidas(Object.values(MODULOS)[0]);
  assert.match(sql, /SET revisado = 1, usuariorevisado_id = \$1/);
  assert.match(sql, /estado = 1 AND revisado IS NULL AND usuariorevisado_id IS NULL AND usuariorecibetur_id = \$1/);
});
