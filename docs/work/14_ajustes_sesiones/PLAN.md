# 14 — Mesa de ajustes: enviar la corrida aprobada a Pronósticos (preview o sesión)

Estado: **solo diseño, sin código** (2026-12-10). Rama de trabajo: `feat/ajustes-enviar-a-pronosticos` (desde `test`, en backend y frontend). Quien lo retome debe leer este archivo y `../13_ajustes_descargas/REPORTE.md`.

> Reemplaza el diseño anterior de este archivo ("Sesiones guardadas" dentro de la Mesa: listar corridas y reabrirlas en EPM). Se descartó el 2026-12-10: el pedido real es llevar el resultado de la Mesa al módulo **Pronósticos (horario)**, que ya tiene previews y sesiones. EPM casi no se toca.

## Qué se quiere
Hoy, al **aprobar** una corrida en la Mesa, el backend guarda un Excel en Descargas (`Mesa de ajustes` > UCP > año > mes). Lo nuevo: al aprobar, la Mesa pregunta qué hacer con el resultado:

1. **Enviar a Pronósticos como preview**: se guarda en `previews` / `previews_periodos` para cargarlo en Pronósticos y seguir editándolo allí.
2. **Guardar como sesión**: se guarda en `sesiones` / `sesiones_periodos` como si se exportara un pronóstico directamente (más el Excel en Descargas, que ya existe).

En el modal de cargar sesión de Pronósticos (`ModalSelectSesion.tsx`) se distingue visualmente lo que viene de la Mesa de ajustes.

## Decisiones tomadas (usuario, 2026-12-10)
- Destino: Pronósticos **horario** (`Pronosticos.tsx`), no el diario. Las curvas de la Mesa son por fecha con 24 valores, igual que P1..P24.
- La pregunta sale **solo al aprobar** (no se puede enviar un borrador).
- Los previews de la Mesa siguen las reglas actuales de previews: solo se listan los 4 más recientes y se borran pasadas 24 h. Son para usarlos en el momento.
- Al editar y guardar en Pronósticos lo cargado desde la Mesa, se guarda como **sesión normal con la versión siguiente** (flujo actual, sin cambios).
- La marca de origen va en una columna nueva `origen`, con `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (patrón ya usado en `menu_areas.model.js` y `epm_gce_config.model.js`), en `previews` y `sesiones`.

## Hallazgos de la exploración
- **Curvas de la Mesa**: `final_curves` de EPM es `Dict[fecha, List[24 floats|None]]` (`router.py:247`, `CurvasOut`). Se mapea directo a `p1..p24` de una fila por fecha. Un `None` bloquea la aprobación en EPM, así que en una corrida aprobada no debería haberlos (aun así hay que validarlo y tratarlo).
- **Previews hoy** (`pronosticos.service.js`, ~líneas 560-710): nombre `PREVIEW{ucp}AGTE{dd}{mm}`, versión = máxima existente + 1; una fila en `previews` (`fecha, ucp, fechainicio, fechafin, nombre, version, usuario`) y una por día en `previews_periodos` con `tipo` `'P'` (pronóstico) o `'D'` (histórico). Modelos: `configuracion.model.js` `agregarVersionPreview` (176) y `agregarDatosPronosticoxPreview` (251); queries en `configuracion.query.js` (~42-60).
- **Listar y cargar previews**: `GET /sesiones/cargarVrPreviews` (`sesion.query.js`: `LIMIT 4`, ordenado por fecha desc, y borra los de más de 24 h con `eliminarVrPreviews` cada vez que se lista) y `GET /sesiones/cargarPreview/:codigo` (`sesion.service.js` ~587).
- **Sesiones hoy** (`pronosticos.service.js` ~232-515, `exportarBulk` ~727): nombre `{ucp}AGTE{dd}{mm}`, versión +1, fila en `sesiones` con muchos campos de edición (`tipodatos, tendencia, dias, edicion*, p1_diario..p24_diario, nombrearchivo, cargaindustrial, observacion`) y filas en `sesiones_periodos` (`tipo` `'P'` los últimos 7 días reportados, `'PM'` el resto del modelo, `'D'` histórico). `exportarBulk` además genera el `.txt`/`.xlsx` y registra el archivo en carpetas.
- **Cargar sesión**: `ModalSelectSesion.tsx` (708 líneas). Arriba la sección de previews; abajo la cascada MC > año > mes > versión, que lista sesiones por `archivos` ↔ `sesiones.nombrearchivo` dentro de una carpeta (`cargarArchivoVrSesiones`).
- **No existe** en el código `CREATE TABLE`/`ALTER TABLE` de `previews` ni de `sesiones` (las crea el sistema original). La columna `origen` debe agregarse de forma idempotente y tolerante a tablas ausentes.
- **Mesa en el backend**: `ajustes.service.js` → `aprobar()` llama a EPM y luego `guardarEnDescargas` (no deshace la aprobación si falla; la respuesta lleva `data.descarga`). Esa es la zona de enganche.
- **Riesgo de realimentación**: las consultas de la Mesa leen `sesiones`/`sesiones_periodos` como "pronóstico emitido" (`ajustes.query.js`: `sesionEmitida` toma la última sesión que cruza la semana; `emisionesRetro` usa filas `tipo='P'` con `s.fecha < fecha - 2 días`). Una sesión guardada desde la Mesa pasaría a ser lo que la Mesa y "Lo que aprendió" leen como emitido. Ver decisión pendiente 1.

## Diseño
### Backend (`backend`)
1. **Migración idempotente** de `origen` (`VARCHAR`, `NULL` = Pronósticos normal; valor `'mesa_ajustes'`) en `previews` y `sesiones`, ejecutada una vez por conexión antes de insertar/listar (patrón de `crearTablasSesionDiaria`). Opcional: `origen_ref` (id de corrida EPM) para trazabilidad; si no se necesita, omitirlo.
2. **Servicio de envío** (nuevo, p. ej. `ajustes.envio.service.js`, o función en `ajustes.service.js`): recibe la corrida aprobada de EPM y el destino (`preview` | `sesion`).
   - Convierte `final_curves` a filas `{fecha, p1..p24, tipo:'P'}` (ordenadas, con coma→punto y NaN→error claro, como el resto del módulo).
   - `preview`: reutiliza `buscarVersionPreview` / `agregarVersionPreview` / `agregarDatosPronosticoxPreview` con `origen`.
   - `sesion`: reutiliza `buscarVersionSesion` / `agregarVersionSesion` / `agregarDatosPronosticoxSesion` con `origen`; `nombrearchivo` = el Excel que ya se guarda en Descargas (así la fila de `archivos` enlaza la sesión). Campos de edición de `sesiones` sin equivalente en la Mesa: vacíos, como en `pronosticos.service.js`.
   - Sin histórico `'D'` salvo que la Mesa ya lo tenga a mano; si no, se omite (ver pendiente 3).
3. **Endpoint** `POST /ajustes/corridas/:id/enviar-a-pronosticos` con `{destino: "preview"|"sesion"}`: vuelve a pedir la corrida a EPM (`corrida`), exige estado `aprobada`, verifica la UCP (`verificarUcp`) sobre `meta.ucp` (las rutas por id hoy **no** validan UCP: hacerlo aquí), usa `usuarioDeSesion`, y devuelve `{codigo, nombre, version, destino}`. Alta en `ajustes.whitelist.js` solo si hace falta una ruta EPM nueva (no hace falta: usa `corrida`).
4. **Marcar origen al listar/cargar**: `cargarVrPreviews` y las consultas de versiones de sesión devuelven `origen`; `cargarPreview` / carga de sesión lo propagan al front. El borrado y el límite de 4 de previews no cambian.
5. Pruebas en `tests/` (helpers `levantar`, `epmFalso`, cliente pg falso como en `ajustes.descargas.test.js`): mapeo curvas→filas, nombre/versión, no-aprobada → 409, UCP no habilitada → 422, `origen` guardado, fallo de BD sin romper la aprobación.

### Frontend (`frontend`)
6. Mesa de ajustes: tras aprobar con éxito, diálogo "¿Qué quieres hacer con esta corrida?" con **Enviar a Pronósticos (preview)**, **Guardar como sesión** y **Ahora no**. Llama al endpoint nuevo; muestra el resultado y, para preview, un acceso directo a Pronósticos. Un fallo del envío no deshace la aprobación y se informa aparte.
7. Pronósticos (`ModalSelectSesion.tsx` y tipos): etiqueta/ícono "Mesa de ajustes" en los previews (y en las sesiones) con `origen = 'mesa_ajustes'`; al cargar, se aplica igual que cualquier preview.
8. Verificación en navegador (preview y sesión, carga en Pronósticos, edición y guardado como versión siguiente), `npm run lint`, `npm run build`.

### EPM (`pronosticos_modelos`)
Sin cambios previstos. Se descartan `GET /adjustments` (listado) y `POST /adjustments/{id}/reabrir` del diseño anterior.

## Estado de la implementación (2026-12-10)
Hecho en backend y frontend (rama `feat/ajustes-enviar-a-pronosticos`); probado con pruebas automáticas (cliente pg falso) y el diálogo en modo mock. **Falta probarlo contra una BD real.**
- Backend: `utils/ajustesEnvio.js`, `utils/origenPronostico.js`, `services/ajustes.envio.js`, `enviarAPronosticos` en `ajustes.service.js`, ruta `POST /ajustes/corridas/:id/enviar-a-pronosticos`, `origen` en los listados de previews y de versiones de sesión, `tests/ajustes.envio.test.js`.
- Frontend: `DialogoEnvioPronosticos.tsx` (se abre tras aprobar), `enviarAPronosticos` en provider/hook/mock/demo, chip "Mesa de ajustes" en `ModalSelectSesion.tsx`.
- Decisiones tomadas al implementar (valores propuestos): (1) sin excluir las sesiones de la Mesa de `sesionEmitida`/`emisionesRetro`; (2) la sesión se enlaza a la cascada registrando el Excel también en `reportes > pronosticos > UCP > año > mes` (misma ruta, sin copiar); (3) sin histórico `'D'`; (4) **corregido con datos reales**: EPM entrega la curva final desde el día siguiente al corte hasta el domingo (p. ej. 15 días, no 7), así que como en `exportarBulk` solo los últimos 7 días son `'P'` y los anteriores `'PM'`, y el nombre usa el día de la ventana reportada (última fecha − 6) y el mes de la primera fecha (`AntioquiaAGTE1412`, la misma sesión que la Mesa lee como emitida); (5) reenviar la misma corrida crea una versión nueva.

## Decisiones pendientes
1. **Realimentación de la Mesa**: ¿una sesión guardada desde la Mesa debe contar como "pronóstico emitido" para `sesionEmitida` / `emisionesRetro` (probable, es lo emitido) o excluirse con `origen IS DISTINCT FROM 'mesa_ajustes'`? Revisar con quien definió "Lo que aprendió" antes de implementar.
2. **Dónde aparece la sesión en la cascada** MC > año > mes: depende de la carpeta del `archivo`. La Excel de la Mesa cuelga de "Mesa de ajustes" > UCP > año > mes, que quizá no es el árbol que recorre el modal. Verificar en la BD real y, si no aparece, registrar el archivo también en la carpeta de Pronósticos o listar por `origen`.
3. **Histórico `'D'`**: Pronósticos lo muestra junto al pronóstico. La Mesa tiene reales en `ajustes.service.js` (`reales`); decidir si se incluyen en el preview o se deja solo `'P'`.
4. **Tipo `'P'` vs `'PM'`** en la sesión: `'P'` es lo reportado y `'PM'` lo modificado; para la Mesa se propone todo `'P'` (es lo reportado), pendiente de confirmar.
5. Si se guarda una segunda vez la misma corrida: ¿versión nueva (propuesto, como Pronósticos) o se rechaza?

## Metodología (CLAUDE.md global)
Implementación por subagentes (backend y front en paralelo una vez fijado el contrato del endpoint), ronda de revisión multi-ángulo y regresión, commit por repo en rama propia (`feat/ajustes-enviar-a-pronosticos`, desde `test`). Las PR y los merges los hace el usuario. Despliegue solo con OK del usuario; la prueba con datos reales crea sesiones reales: la hace el usuario o la autoriza. Ramas de salida siempre desde `test`.

## Referencias de código verificadas
- Backend: `ajustes.service.js` (`guardarEnDescargas` ~93, `aprobar` ~260, `verificarUcp` ~163, `usuarioDeSesion` ~222), `ajustes.whitelist.js` (`RUTAS_EPM`), `ajustes.query.js` (`sesionEmitida`, `emisionesRetro`), `pronosticos.service.js` (preview ~560-710, sesión ~232-515, `exportarBulk` ~727), `configuracion.model.js` (176, 251), `configuracion.query.js` (~42-60), `sesion.query.js` (previews), `sesion.service.js` (`cargarPreview` ~587), `api/routes/v1/admin/dashboard/sesiones/index.js` (`cargarVrPreviews`, `cargarPreview`).
- Frontend: `views/pages/pronosticos/Pronosticos.tsx`, `views/pages/pronosticos/components/ModalSelectSesion.tsx`.
- EPM: `src/adjustments/router.py:247` (`CurvasOut`), `store.py` (`Store`).
