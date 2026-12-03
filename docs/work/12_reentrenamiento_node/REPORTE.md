# REPORTE Node - Reentrenamiento GMR
Rama feat/gmr-reentrenamiento, sin commit. `npm test`: 99/99 ok (4 nuevos en tests/gmr_reentreno.test.js). node --check ok en todos; routers y cron importan bien. NO probado contra ML real (ML/REPORTE.md no existia al cerrar) ni contra BD real.

## Archivos
Nuevos: src/querys/gmr_reentreno.query.js, src/models/gmr_reentreno.model.js, src/utils/gmrReentreno.js (logica pura), src/services/gmr_reentreno_cron.service.js, tests/gmr_reentreno.test.js.
Modificados: src/services/demanda.service.js, src/api/routes/v1/admin/dashboard/demanda/{index.js,access/index.js,access/schema.js}, src/loaders/index.js.

## Rutas (base /api/v1/admin/dashboard/demanda/reentrenamiento, auth normal)
Exito: `{success:true,message,data}`. Error: `{statusCode:200,message,success:false}` con HTTP 422 (409/404/400 se propagan del ML; 409 = job activo). Validacion Joi: 400 `{success:false,message}`.
- GET status -> data = JSON ML tal cual (contrato).
- POST check -> data = JSON ML.
- POST run `{modelos?:[1..4]}` -> data `{job_id,estado:"en_cola"}`. Trigger manual, usuario = nombre del usuario de sesion (usu_usuario) o `usuario-<id>`.
- GET jobs/:jobId -> data = JSON ML del job. Si estado terminal, cierra el historial (idempotente).
- POST rollback `{modelo, version?}` -> data `{ok,modelo,version_activa}`.
- GET config -> data `{auto_activo,hora,margen_promocion,umbral_mape,meses_monitoreo,modelos:[..],updated_at}` (defaults: false,"03:30",0.02,7.0,6,[1,2,3,4]).
- PUT config body requerido: `{auto_activo, margen_promocion(0-0.5), umbral_mape(0-100), meses_monitoreo(1-24), modelos[1..4]}`, `hora` opcional "HH:MM" (si falta se conserva). Guarda en BD tenant y empuja (mejor esfuerzo) al ML PUT /v1/retrain/config. data = config + `ml_sincronizado:boolean`.
- GET historial?limit=20 (1-200) -> data = array `[{id,job_id,trigger:"manual|auto",usuario,estado:"en_cola|completado|error",inicio,fin,resultados:[...del ML],mejor_modelo,error}]` ordenado por inicio desc.

## Comportamiento
- GET al ML manda `database_url` por query; POST/PUT en el body.
- Tablas gmr_reentreno_config (fila unica id=1, sembrada) y gmr_reentreno_historial (job_id unico) con ensure perezoso por tenant.
- reentrenoRun inserta historial y lanza un seguidor en background (poll 10 s, tope 45 min; al vencer marca error "Tiempo de espera agotado"). Dedupe por job. Si el proceso Node se reinicia a medias, el historial queda "en_cola" hasta que alguien consulte jobs/:id (ahi se cierra).
- Cron: tick cada 10 min America/Bogota; por tenant con auto_activo procesa una vez al dia dentro de [hora, hora+60 min) (def 03:30): check -> si should_retrain -> run trigger "auto" usuario "cron" con modelos de config -> espera final. Flag enCurso por tenant anti-solape; error por tenant aislado. "Un intento por dia" vive en memoria (un reinicio dentro de la ventana puede repetir el check; el ML responde 409 si hay job activo).
- Alerta categoria "modelo" al fallar: NO implementada (el esquema de alertas exige ucp/metrica_valor; solo se loguea error).

## Notas para Front
- Los errores del ML llegan en `message` (ya extraido de `detail`, sin credenciales).
- `config` local no incluye `ml` real; si el ML estaba caido al guardar, `ml_sincronizado=false`.
- Pendiente: contrastar con gmr_en_sphere/docs/work/12_reentrenamiento/ml/REPORTE.md cuando exista (campos de job/resultados se pasan sin transformar, asi que cambios de forma no rompen el proxy).
