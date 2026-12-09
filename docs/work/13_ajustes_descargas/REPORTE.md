# 13 - Mesa de ajustes: Excel de la corrida aprobada en Descargas

## Que hace
Tras el 200 de EPM en `aprobar()`, el backend genera `MA_{ucp}_{semana_inicio}_v{version}.xlsx`, lo escribe en
`REPORT_DIR/mesa_ajustes/{UCP}/{año}/{Mes}` y registra la fila en `archivos` (carpeta "Mesa de ajustes" > UCP > año > mes).
Un fallo al guardar NO rompe la aprobacion: la respuesta es `{success, data: {...corrida, descarga}}` con
`descarga = {ok:true, archivo, ruta}` o `{ok:false, error}` (el resto de `data` no cambia; el front ignora campos extra).

## Archivos
- `src/utils/ajustesInformeExcel.js` (nuevo): `construirLibro(corrida)` puro; hojas Resumen, Curva final, una por paso, Eventos.
- `src/utils/folders.js`: `getOrCreateAjustesMonthFolder`.
- `src/services/ajustes.service.js`: `guardarEnDescargas` (export) + dep inyectable `deps.guardarEnDescargas`; hook en `aprobar()`.
- `tests/ajustes.helpers.js`: `levantar` acepta `guardarEnDescargas` (por defecto stub, para que los tests viejos no toquen BD/disco).
- `tests/ajustes.descargas.test.js` (nuevo, 11 tests).

## Pruebas
`npm test`: 110/110. `npm run test:turnos`: 98/98. Smoke del guardado real con cliente pg falso: escribe el xlsx y devuelve nombre/ruta.
(`npm ci` hizo falta: no habia node_modules.)

## Riesgos
- Archivo escrito antes del insert: puede quedar huerfano si falla el insert (patron heredado).
- `REPORT_DIR` fuera de cwd rompe la ruta logica `~/` (patron heredado).
- Reaprobar crea otro archivo (version en el nombre); misma version reaprobada sobrescribe el fisico y duplica la fila.
- Alertas vigentes del Resumen se leen de `detalle.warnings_vigentes|alertas_vigentes|alertas` del evento `aprobar`; EPM hoy solo
  guarda `excepciones_justificadas` ahi, asi que suele salir "sin informacion" (las alertas por paso si estan en cada hoja).
- No se verifico contra BD real ni servidor.

## Decisiones de la revision (aplicadas)
- UCP saneado una sola vez (`soloSeguro`: solo `[A-Za-z0-9._-]`, sin `..` ni puntos en los extremos; vacio -> "UCP") y usado en archivo y carpeta
  (la carpeta pierde tildes/espacios). `getOrCreateAjustesMonthFolder` verifica con `path.relative` que el destino quede dentro de
  `REPORT_DIR/mesa_ajustes`; si no, lanza Error.
- `descarga.error` al cliente es texto fijo "No se pudo guardar el Excel en Descargas"; el detalle va a Logger (id de corrida, ucp, archivo).
  Logger.info en exito con id y archivo.
- `data` no objeto: se devuelve intacto sin guardar. Objeto sin `meta`: no se guarda y `descarga:{ok:false,error:"Corrida sin datos para guardar"}`.
- Excel: `nombreHoja` compara sin distinguir mayusculas, reserva "Eventos" y "History", quita apostrofos en los extremos; `texto` trunca a 32000
  caracteres; congelado de paneles por opcion (`congelar`) en vez de anular `views`.

## Aceptados (no aplicados)
Generalizar `getOrCreateDiarioMonthFolder`, compartir `nombreHoja` con `generarXlsxSensacionTermica`, import estatico de `path`,
prefijo anti-formula en celdas de texto: refactors/mejoras opcionales fuera de alcance.
