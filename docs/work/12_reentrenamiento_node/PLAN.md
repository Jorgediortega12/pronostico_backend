# Plan Node - Reentrenamiento GMR
Fuente: gmr_en_sphere/docs/work/12_reentrenamiento/PLAN.md (CONTRATO ML / NODE). Rama feat/gmr-reentrenamiento. Sin commit/push.
Archivos:
- src/querys/gmr_reentreno.query.js, src/models/gmr_reentreno.model.js (ensure perezoso gmr_reentreno_config / gmr_reentreno_historial)
- src/services/demanda.service.js: proxy /v1/retrain/* (GET con database_url por query), historial, seguimiento de job
- src/api/routes/v1/admin/dashboard/demanda/{index.js,access/index.js,access/schema.js}: rutas /reentrenamiento/*
- src/services/gmr_reentreno_cron.service.js + registro en src/loaders/index.js
- tests/gmr_reentreno.test.js (logica pura)
Decisiones: cron tick cada 10 min (America/Bogota), ventana de 60 min desde la hora configurada (def 03:30), 1 intento/dia/tenant, flag anti-solape; historial se escribe al lanzar y se cierra al terminar el job (seguimiento en background, tambien para manuales). Alerta "modelo": no se implementa (esquema de alertas exige ucp/metrica).
