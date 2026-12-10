# 14 — "Sesiones guardadas" en la Mesa de ajustes (PENDIENTE DE IMPLEMENTAR)

Estado: **solo diseño, sin código** (2026-12-10). Se implementa en otra sesión. Quien lo retome debe leer este archivo y `../13_ajustes_descargas/REPORTE.md`.

## Contexto
- Ya está hecho y desplegado (sphere_backend `test`, e33bb83): al aprobar una corrida, Node guarda un Excel en Descargas (`Mesa de ajustes` > UCP > año > mes). Ver `docs/work/13_ajustes_descargas/`.
- Pedido nuevo del usuario: que la Mesa se comporte "como las sesiones de Pronóstico diario": volver a abrir una sesión guardada y, al abrirla, poder **las dos cosas**: (A) verla en **solo lectura** y (B) **crear un borrador nuevo a partir de ella**.

## Hallazgos de la exploración
- EPM ya guarda cada corrida con versiones (tablas `ajustes.corrida`, `corrida_paso`, `corrida_evento`, `corrida_version`; estados `borrador`, `aprobada`, `reemplazada`; índice único parcial: una sola `aprobada` por (ucp, semana_inicio)). La Mesa **no necesita tablas de sesión nuevas** en Node; Pronóstico diario las tiene (`sesiones_diario`, `sesiones_diario_periodos`) porque no tiene otro almacén.
- (A) no requiere código nuevo: el front ya carga una corrida por id (`cargarCorrida`, `verAprobada` en `useMesaAjustes.ts`) y una aprobada queda sin edición (`editable=false`).
- (B) no existe: `POST /adjustments/run` recalcula desde cero (modelo, lock por UCP, 180 s) y no puede copiar pasos omitidos ni curvas editadas.
- Falta un endpoint para **listar** corridas (el `CONTRATO_BACKEND.md` del front lo declara pendiente: "listar corridas por (ucp, semana)"). `store.list_runs` existe en EPM pero solo lo usan `/aprendizaje` y `/acumulado-anual`.
- Pronóstico diario no filtra por usuario (cualquiera en la BD del mercado lee todo). La Mesa debe filtrar por UCP habilitada (`verificarUcp` en `ajustes.service.js`).
- Cómo carga Diario una sesión (referencia): modal `ModalSelectSesionDiario.tsx` (cascada MC > año > mes > versión sobre el árbol de `carpetas`) + `GET /pronostico_diario/carpeta/:codcarpeta/ejecuciones` y `GET /pronostico_diario/ejecucion/:codigo`. Para la Mesa no se replica la cascada de carpetas: se lista por UCP y semana.

## Diseño recomendado
### EPM (`EPM/src/adjustments/`)
1. `GET /adjustments?ucp=&estado=&desde=&hasta=&limite=`: lista liviana (id, ucp, semana_inicio, estado, version, creado_por, created_at, approved_by, approved_at, perfil, modelo_version, origen_run_id) con `store.list_runs`. Declararla antes de `/{run_id}`.
2. `POST /adjustments/{run_id}/reabrir` body `{usuario, motivo?}`:
   - exige estado `aprobada` (409 si no; 404 si no existe; 503 sin store, como `/run`);
   - copia records (`pl.migrar_records`) y meta (ucp, semana_inicio, fecha_corte, fecha_emision, modelo_version, params_iniciales, `extras` completo + `origen_run_id` y `origen_version`);
   - `store.create_run(meta, records, evento={"accion":"reabrir","usuario","motivo","detalle":{...}})`; responde 201 con `RunOut`;
   - sin recalcular modelo, sin lock, sin migración SQL (el vínculo va en `extras`, jsonb);
   - la aprobada original sigue vigente hasta aprobar el borrador, momento en que pasa a `reemplazada` (ya implementado en `store.approve`);
   - decisión pendiente: un solo borrador abierto por (ucp, semana); si hay uno, `reabrir` responde 409 con el id existente (validación en el endpoint con `list_runs(estado="borrador")`, sin índice nuevo).
3. Tests (`EPM/tests/test_adjustments_router.py`, reusar fixtures `client`, `_crear`, `_approve_reemplaza_flow`): reabrir copia steps y final_curves; original intacta y vigente; 409 no aprobada; 404; 503; reabrir > PATCH > aprobar reemplaza a la original; listado con filtros; equivalente Postgres si hay `AJUSTES_DATABASE_URL`.

### Node (`sphere_backend`)
4. `ajustes.whitelist.js` (`RUTAS_EPM`): `listar` (GET `/adjustments`, `TIMEOUT_CORTO`) y `reabrir` (POST `/adjustments/:id/reabrir`, `exito: 201`). `ajustes.service.js`: `listarCorridas` (valida UCP) y `reabrirCorrida` (usuario con `usuarioDeSesion`). `access/schema.js`, `access/index.js`, `ajustes/index.js`: `GET /corridas` y `POST /corridas/:id/reabrir`. Tests en `tests/ajustes.proxy.test.js` y `ajustes.whitelist.test.js` (helpers `levantar`, `epmFalso`).
5. Al aprobar el borrador, el Excel nuevo ya se guarda en Descargas (versión en el nombre): sin cambios.

### Front (`Sphere`; partir de `origin/main`, el checkout local está desactualizado)
6. `types/ajustes.d.ts` (`ResumenCorrida`), `constants/ajustes`, `providers/ajustes/index.ts` (interfaz + Real + Mock + Demo + simulador `listar` y `reabrir`).
7. `useMesaAjustes.ts`: `listarSesiones`, `abrirSesion(id)` (reusa `cargarCorrida`, solo lectura), `crearBorradorDesde(id)` (llama `reabrir` + `aplicarCorrida`; confirmar si hay un borrador abierto, como `calcular`).
8. `components/seleccion/ModalSesionesGuardadas.tsx` (`Dialog` + tokens `--mesa-*`, tabla accesible como `Historial.tsx`, por fila "Ver" y "Crear borrador") y botón "Sesiones guardadas" en `PanelSeleccion.tsx` junto a Calcular y Crear corrida. Cuidado: `setUcp`/`setSemana` ejecutan `limpiarSeleccion`; `cargarCorrida` lo evita fijando `seleccionRef`.
9. El front no tiene tests ni runner: verificar con `VITE_AJUSTES_MOCK=true` (ruta `/dev/mesa_ajustes`), `npm run lint`, `npm run build` y en producción con el navegador.

## Metodología (CLAUDE.md global)
Implementación por subagentes (EPM, Node y front en paralelo una vez fijado el contrato de endpoints), ronda de revisión multi-ángulo + regresión (+ `better-interface` en el front), commit por repo en rama propia. Despliegue (pull + restart de `pronosticos_modelo`, `pronosticos_backend` y build del front) solo con OK del usuario. La prueba en producción crea/aprueba corridas reales de EPM: la hace el usuario o la autoriza.

## Referencias de código verificadas
- EPM: `router.py` (`run` 848, `/{run_id}` 997, `/aprobada` 868, versiones 1004/1013, `approve` 1143), `store.py` (`create_run` 240 memoria / 539 Postgres, `list_runs` 369/702, `approve` 312/615), `sql/002_versionado.sql:36-37`.
- Node: `ajustes.service.js` (`aprobar`, `guardarEnDescargas`), `ajustes.whitelist.js:25-58`.
- Front (`origin/main`): `useMesaAjustes.ts` (`cargarCorrida` 358, `aplicarCorrida` 297, `verAprobada` 586, `crearCorrida` 526, `construirRequest` 474), `PanelSeleccion.tsx:100-122`, `providers/ajustes/CONTRATO_BACKEND.md:147-148`.
