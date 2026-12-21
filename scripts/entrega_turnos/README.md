# Entrega de turnos: paquete SQL por empresa

Esquema y migración de datos del sistema original de Entrega de Turnos (Caribe Mar / Afinia) hacia SphaerAI.
Sigue la misma estructura que `scripts/gmr_afinia/`.

## Orden de ejecución (en la base de la empresa, con `psql`)

| Paso | Archivo | Qué hace |
|---|---|---|
| 1 | `01_crear_tablas.sql` | Crea las 26 tablas `SphaerAI_turnos_*` (idempotente) |
| 2 | `00_precheck.sql` | Debe mostrar 0 filas y todo `OK`. Si no, no cargues |
| 3 | `02_datos.sql` | Carga los datos en **una sola transacción** (si algo falla, no queda nada) |
| 4 | `03_ajustar_secuencias.sql` | Deja los contadores listos para los registros nuevos |
| 5 | `04_verificar.sql` | Compara contra el respaldo original; todo debe decir `OK` |
| 6 | `06_menu.sql` | Da de alta «Entrega de turnos» en el menú y da acceso a los 4 perfiles con rol de turnos (idempotente) |
| – | `05_deshacer.sql` | Borra solo lo que cargó el paso 3 (no toca el menú) |

### Colaboración por tarea (nuevo)

`08_colaboracion.sql` (después del paquete base, tanto con datos migrados como en instalación limpia): crea los equipos de un jefe de turno, los permisos por tarea y un índice del historial.
Es idempotente y no toca datos. Sin ejecutarlo, el módulo de colaboración responde error en las pantallas que lo usan (equipos, compartir, historial). Prueba: `probar_colaboracion.mjs`.

**Sesión de un evento y co-responsables.** El responsable de una tarea es quien la creó (o quien la tiene a cargo si se transfirió) y no cambia por invitar a otros.
Un jefe de turno puede invitar a otro jefe (de la misma zona) con la plantilla **Co-responsable** (ver, editar, finalizar, historial y «delegar», sin transferir): ese jefe trabaja la tarea y suma a su propio
equipo o personas. Cada persona o equipo guarda **quién lo agregó**: quien colabora solo cambia lo que él agregó, el responsable cambia todo, y al quitar a una persona también se quita a quienes ella agregó
(se informa). Qué roles pueden invitar a cuáles se edita en Configuración → Permisos por rol («A quién puede dar permisos»; de fábrica el jefe invita a jefes y operadores). Prueba: `probar_sesion.mjs`.

### Confirmación de recepción del turno (nuevo)

`13_recepcion.sql` (después de `01_crear_tablas.sql`): agrega a la entrega `informe_id` (el informe diario generado al transferir) y `recibida_en` (cuándo confirmó quien recibe).
Idempotente. **Es opcional correrlo a mano**: el backend agrega las dos columnas solo la primera vez que se usa la empresa.
Qué hace: al transferir el turno el informe diario sale con quien recibe «Pendiente de recibir»; cada persona que recibe confirma en Entregas → Recibidas y el informe se rehace
con su nombre, fecha, hora y firma (la de su perfil; sin firma guardada igual se confirma y el informe lo dice). Junto al Excel se guarda `<informe>.xlsx.datos.json`, la copia de
lo que se dibujó, para rehacerlo sin volver a consultar las tareas. Solo quien entregó descarga el informe firmado (desde Entregas → Enviadas): quien recibe confirma, no lo descarga.
Prueba: `node scripts/entrega_turnos/probar_recepcion.mjs` (base de pruebas con zona, sección, turno «TARDE» y al menos 2 jefes de turno y un operador).

### Catálogo de activos y carga inicial de una empresa (nuevo)

`14_catalogo_activos.sql` (después de `01_crear_tablas.sql`): tablas `SphaerAI_turnos_subestacion` (cada una en una sección = sector eléctrico) y `SphaerAI_turnos_activo`
(circuitos, líneas y transformadores de la subestación). Idempotente y **opcional a mano**: el backend crea las tablas la primera vez que se importa.
Se llena desde **Configuración → Catálogo de activos** (sube el Excel «Catálogo de activos»; crea las zonas y secciones que falten; se puede repetir sin duplicar).
Los formularios de registros lo ofrecen como ayuda: subestación (primero las de la sección del turno), y circuito/línea o elemento de la subestación escrita. Se sigue pudiendo
escribir otro valor. Qué campos lo usan: la propiedad `activo` en `src/utils/turnosModulos.js`.
Prueba: `CATALOGO_XLSX=/ruta/Catalogo.xlsx node scripts/entrega_turnos/probar_catalogo.mjs` (base de pruebas).

`15_regiones_secciones.sql`: secciones donde se ofrece cada región (tabla `SphaerAI_turnos_region_seccion`, también opcional a mano). Se configura en Configuración → Regiones; al importar el catálogo se ligan
solas las regiones cuyo nombre es el departamento de las subestaciones de cada sección (revisa el resultado: p. ej. una subestación de Sucre dentro de Córdoba Sur liga SUCRE a esa sección).
Mientras ninguna región esté ligada se ofrecen todas; desde que alguna se liga, cada región solo se ofrece en las zonas de sus secciones.

### Diligenciamiento rápido y plantillas (nuevo)

En los módulos de registro, **«Usar como base»** (detalle y listado) y **«Copiar del último registro mío»** (formulario nuevo) llenan un registro nuevo con los campos de otro. No se copian fechas, estado,
responsable, permisos ni nada del ciclo de vida. Las **plantillas** («Guardar como plantilla» / «Usar plantilla») son personales; quien tiene `tareas.compartir` (de fábrica, Responsable COR y Jefe de turno)
puede hacerlas visibles para todos, y solo su dueño o el Responsable COR las modifican o eliminan. Todo exige `registros.crear` y el permiso del módulo, y no se puede reutilizar una tarea restringida que no se puede ver.
Los valores se revisan contra la definición del módulo: lo desconocido se descarta y las opciones que ya no existen quedan vacías con un aviso. Crear, editar y eliminar plantillas queda en la auditoría. Si los datos vienen de una tarea restringida, al copiarlos o guardarlos como plantilla se avisa que lo nuevo nace abierto.

`16_plantillas.sql` (después de `01_crear_tablas.sql`): tabla `"SphaerAI_turnos_plantilla"`. Idempotente y **opcional a mano**: el backend la crea la primera vez que se guarda una plantilla (si ya existe no ejecuta DDL).
Si se corre a mano, hazlo con el usuario de la aplicación; con otro usuario, dale permisos: `GRANT SELECT, INSERT, UPDATE, DELETE ON "SphaerAI_turnos_plantilla" TO <usuario de la aplicación>;`
Rutas: `GET /registros/:modulo/:id/base`, `GET /registros/:modulo/ultimo-mio`, `GET|POST /plantillas/:modulo`, `GET|PUT|DELETE /plantillas/:modulo/:id`. Reglas puras: `src/utils/turnosPlantillas.js`.

### Módulos de registro por rol (nuevo)

En Configuración → Permisos por rol hay un grupo «Módulos de registro que ve cada rol» con un permiso `modulo.<clave>` por cada módulo (Eventos, Transferencia por zona…). De fábrica todos los roles ven todos
(como el original). Sin el permiso, el módulo desaparece del menú y también se bloquea por la dirección y por la API (listar, ver, crear, editar, finalizar, sugerencias, colaboración y Consultas dan 403).
Un rol creado antes de esta función (sin filas de módulos) sigue viendo todos los que ya veía. No cambia la transferencia ni el cierre de sesión: lo que ya te transfirieron o compartieron se sigue pudiendo revisar.
Prueba: `node scripts/entrega_turnos/probar_modulos_rol.mjs` (restablece los permisos de fábrica al terminar).

### Zonas para varias personas a la vez (nuevo)

Configuración → Personas y zonas: marca varias personas y «Asignar zonas a las elegidas» (reemplazar o sumar a lo que tienen). Una sola operación, todo o nada: `PUT /admin/usuarios/asignaciones`.
Prueba: `node scripts/entrega_turnos/probar_asignaciones_lote.mjs`. Una persona sin zonas asignadas puede operar en todas.

### Plantilla del catálogo

Configuración → Catálogo de activos → «Descargar plantilla»: Excel con las hojas que lee la importación y una fila de ejemplo en cada una (empresa «EJEMPLO», que no se importa a menos que se pida esa empresa).

`cargar_afinia.mjs` deja una empresa lista desde cero con dos Excel (lista de personal del Centro de Control y catálogo de activos): `--limpiar` borra lo operativo de turnos y las personas
con rol de turnos que no son Responsable COR; crea un rol y un perfil por cargo; crea a cada persona (usuario = cédula, contraseña inicial = cédula); e importa el catálogo.
Sin `--aplicar` solo muestra lo que haría. Los Excel no se guardan en el repositorio (traen cédulas y correos). Haz una copia de la base antes de usar `--limpiar`.

### Avisos y tiempo real (nuevo)

`09_avisos.sql` (después de `08_colaboracion.sql`): tabla de notificaciones (avisos). Sin ejecutarlo, todo funciona igual pero no se guardan las notificaciones (los eventos en vivo sí llegan).
Prueba: `node --env-file=.env scripts/entrega_turnos/probar_tiempo_real.mjs` (usa el Redis real del `.env`).

Qué hace: cuando alguien edita, finaliza, anula, transfiere o comparte una tarea, quien la tiene a cargo y quienes tienen permiso reciben un aviso (en vivo y guardado);
las pantallas abiertas se actualizan solas; se ve quién está mirando o editando una tarea; y si dos personas editan la misma, la segunda ve el conflicto en vez de pisar los cambios.

**Para el despliegue (importante):**
- El flujo en vivo es una conexión HTTP larga (`GET /api/v1/admin/dashboard/turnos/eventos`, Server-Sent Events). El proxy inverso **no debe acumular (buffering) ni cortar** esa respuesta.
  En nginx: `proxy_buffering off; proxy_read_timeout 3600s; proxy_http_version 1.1;` en esa ruta (el servidor ya envía `X-Accel-Buffering: no` y un latido cada 25 s).
  Si el proxy acumula, las notificaciones llegan tarde o en bloque; el resto del módulo no se afecta.
- Con **varias instancias del backend**, los eventos y la presencia viajan por Redis (canal `turnos:eventos`, claves `turnos:presencia:*`): usa el mismo Redis del `.env`. Sin Redis funciona, pero solo entre las personas conectadas a la misma instancia.

### Roles dinámicos (nuevo)

Los roles ya no son 4 fijos. Nacen los 4 de siempre (ids 1 a 4: Responsable COR, Jefe de turno COR, Operador MT y Operador Descargo; **de fábrica**, no se pueden eliminar, sí renombrar) y desde Configuración → **Roles** se pueden crear más,
renombrar, cambiarles la descripción y eliminar los creados. Un rol nuevo (id 5 en adelante) puede **empezar con los permisos de otro rol** o sin ninguno; después se ajusta en «Permisos por rol» (que muestra una columna por rol y una casilla
«a quién puede dar permisos» por cada rol) y se asigna a un perfil en «Perfiles y roles». No se puede eliminar un rol que algún perfil use (el mensaje dice cuáles); al eliminarlo se borran sus permisos y las casillas que otros roles tenían sobre él.

- Tabla `"SphaerAI_turnos_rol"` (`11_roles.sql`; el backend la crea sola la primera vez que se crea un rol, y también quita el límite «rol_id entre 1 y 4» de `perfil_rol` y `rol_permiso` que traían las versiones anteriores del paquete).
  Sin la tabla todo funciona con los 4 de fábrica. Rutas: `POST /admin/roles`, `PUT /admin/roles/:id`, `DELETE /admin/roles/:id` (todas con `admin.editar`).
- Un rol creado no tiene «permisos de fábrica»: todo lo que tiene queda guardado. **«Restablecer valores de fábrica»** solo afecta a los 4 de fábrica.
- Lo que antes dependía del número del rol ahora se decide por permisos: el aviso en vivo a quien ve todas las tareas usa `tareas.acceso_total` (de fábrica, el Responsable COR), no «rol 1»; el nombre del rol sale de la tabla; el rol 1 sigue sin poder quitarse la Configuración.
  Quien recibe un turno debe tener el mismo rol que quien lo entrega, también con roles nuevos.
- Pruebas: `probar_roles.mjs` (24 comprobaciones) y las reglas puras en `src/utils/turnosRoles.js` y `turnosPermisos.js`.

### Todo lo del turno y constancia de lo finalizado (nuevo)

Dos permisos nuevos, editables en Configuración → Permisos por rol (de fábrica: Responsable COR y Jefe de turno; no requieren script SQL):

- **`turno.reportar_todo` · «Reportar y transferir todo lo del turno»**: en el Informe diario y en Transferir turno la persona puede incluir, además de lo suyo, las tareas
  pendientes de la zona que otra persona **creó desde que inició el turno** (`desde`, máximo 24 h atrás) y **nadie tiene a cargo**, siempre que sean **abiertas**. Lo que ya estaba pendiente antes del turno no entra: es historia de la zona, no lo hecho en este turno. No entran las que ya tiene otra persona ni las restringidas de otra persona
  (esas se transfieren solo con su propio permiso, por «compartidas conmigo»). Se pide con `todas=1` en `GET /mi-turno` y `GET /informe-diario`, o `todas: true` en `POST /transferir`.
  Para que una tarea de otra persona salga en el informe hay que marcarla (`POST /informe-diario/marcas`, con `desde`), que con este permiso también aplica a ellas.
- **`turno.constancia` · «Dejar constancia de lo finalizado en el turno»**: suma las tareas **finalizadas** desde el inicio del turno (`desde`, máximo 24 h atrás) solo para la trazabilidad.
  En el Excel salen con **fondo verde claro** (más una leyenda); en la transferencia quedan en `entrega_detalle` de cada entrega y en `detalle.constancias` de la auditoría, **sin cambiar el estado ni el responsable**
  de la tarea. En el historial de la tarea aparece «Quedó como constancia en la entrega del turno». Se pide con `constancia=1` / `constancia: true`.

Pedir cualquiera de los dos sin el permiso responde 403. Prueba: `probar_turno_completo.mjs`; reglas puras: `src/utils/turnosAlcanceTurno.js`.

### Permisos de una tarea ya creada: avisos e historial (nuevo)

Al cambiar quién accede a una tarea (`PUT .../acceso`) el historial muestra cada cambio como «Persona: Solo lectura → Colaborador» (o «Sin acceso → …» / «… → Sin acceso») y a quien le cambian el nivel o le quitan el acceso le llega un aviso, igual que a quien se le comparte.
Al compartir con un equipo se puede elegir el permiso de **cada integrante** por separado: `candidatos.equipos[].integrantes` trae las personas del equipo que se pueden agregar; la pantalla las agrega como personas (si luego se suma alguien al equipo, no recibe acceso solo).

### Instalación limpia (empresa nueva, sin datos migrados)

Sin `02_datos.sql`: `01_crear_tablas.sql` → `07_instalacion_limpia.sql` → `06_menu.sql`. Crea los 4 perfiles «Entrega de turnos - ...» con su rol,
pone al perfil **Administrador** como Responsable COR (rol 1) y da acceso al menú. No crea zonas, turnos, regiones ni personas: quien administre
entra a **Entrega de turnos → Administración COR** y lo configura desde la pantalla (el asistente de primera configuración deja los turnos y prioridades del original en un clic).
Es idempotente. Probado sobre una base sin tablas de turnos: deja 5 perfiles con rol y los 5 con acceso al menú.

## Pruebas

- Reglas de permisos, turno vigente y alcance (sin base de datos): `npm run test:turnos`.
- Servicio y middleware contra una base con el paquete cargado: `node scripts/entrega_turnos/probar_modulo.mjs`
  con `TURNOS_PGHOST`, `TURNOS_PGPORT`, `TURNOS_PGUSER`, `TURNOS_PGPASSWORD`, `TURNOS_PGDATABASE` (y opcionalmente `TURNOS_PGDATABASE_SIN_PAQUETE` para probar el 404).

## Permisos por rol

Definidos en `src/utils/turnosPermisos.js`, leídos del código del original: todos los roles registran, revisan y transfieren; solo el rol 1 anula, rehabilita y administra;
informe diario, su histórico y gráficos son de los roles 1 y 2; las consultas, de todos. `GET .../dashboard/turnos/contexto` entrega al frontend el rol, los permisos, el alcance por zona/sección, los turnos y el turno vigente.

### Editables desde la pantalla (nuevo)

Esos son los permisos **de fábrica** (`CATALOGO_PERMISOS`). Desde Configuración → **Permisos por rol** el Responsable COR los cambia con casillas (registros: ver, crear, editar, finalizar, anular, habilitar;
turno y entregas; informes; colaboración por tarea: compartir, acceso total, transferir ajenas; a qué roles puede dar permisos cada rol; administración). Solo se guardan las **diferencias** contra lo de fábrica en
`"SphaerAI_turnos_rol_permiso"` (`10_permisos_rol.sql`; el backend también la crea sola al guardar). Sin la tabla o sin filas, todo funciona como siempre.
Salvaguardas: el Responsable COR no puede quitarse `admin.ver` ni `admin.editar`; los permisos de crear, editar, finalizar, anular y habilitar exigen poder ver; cada cambio queda en la auditoría (`admin_permisos_rol`).
Los permisos **sobre una tarea concreta** (ver, editar, finalizar, transferir, historial, compartir) se dan en la propia tarea y se combinan con estos. Prueba: `probar_permisos_rol.mjs`.

`02_datos.sql` **no está en git** (trae nombres, correos y hashes de contraseña). Se regenera:

```powershell
$env:LEGACY_PGHOST="localhost"; $env:LEGACY_PGPORT="5432"; $env:LEGACY_PGUSER="..."; $env:LEGACY_PGPASSWORD="..."; $env:LEGACY_PGDATABASE="turnos_local"
node scripts/entrega_turnos/generar_paquete.js
```

El generador solo lee la base restaurada del respaldo (`turnos.backup`) y reescribe los seis archivos.

## Decisiones de migración

- **Solo los 12 módulos activos** del menú original. Novedades, Esquemas suplementarios, Transferencias de carga y ET Transferencias están desactivados allí y no se migran (sus datos siguen en el respaldo).
- **Usuarios y roles = lo que ya tiene SphaerAI.** Las personas van a `usu_usuario` con el **mismo hash MD5** (SphaerAI también valida con MD5, así que entran con su contraseña de siempre). `identificacion` = `TURNOS-<id original>`.
  **Los 4 roles del original son 4 perfiles de SphaerAI** (`usu_usuarioperfil`): «Entrega de turnos - Responsable COR / Jefe de turno COR / Operador MT / Operador Descargo». El rol de una persona es su perfil; se cambia con la pantalla de Gestión de usuarios que ya existe.
  `SphaerAI_turnos_perfil_rol` solo dice qué perfil equivale a qué rol (1 a 4), para que renombrar un perfil no rompa el acceso. `SphaerAI_turnos_usuario` guarda únicamente lo que `usu_usuario` no tiene: firma del informe, extensión, dirección, departamento y ciudad.
  El estado (`On`/`Off`) también es el de SphaerAI: los 3 usuarios inactivos del original quedan `Off` y sin acceso al módulo.
  Si ya existe un usuario de SphaerAI con el mismo nombre de ingreso, se reutiliza sin tocar su contraseña **ni su perfil** (no tendrá acceso a turnos hasta que se le asigne un perfil de turnos); `04_verificar.sql` lo cuenta.
  **Una persona tiene un solo perfil en SphaerAI, así que un solo rol de turnos.** Para dar acceso a otro perfil (por ejemplo, Administrador como Responsable COR): `INSERT INTO "SphaerAI_turnos_perfil_rol" (codperfil, rol_id) VALUES (1, 1);` y volver a ejecutar `06_menu.sql`.
- **Zona / sección 0 = «sin asignar»** en el original; aquí es `NULL` (permite claves foráneas). La regla de visibilidad pasa a `zona_id IS NULL OR zona_id = :zona`.
- **Cesar:** el informe diario original fija `ciudad_evento = 4` para Cesar, pero el catálogo lo tiene como `9`. Las 3 filas guardadas con 4 pasan a 9.
- **No se migran** las credenciales SMTP de la tabla de parámetros (`UserSMTP`, `Password`).
- **Histórico de informes:** se migra la referencia (`ruta`); los archivos `.xls` hay que copiarlos aparte.
- **Entregas pasadas:** el original solo guardaba la última entrega en cada registro, así que no hay historial que reconstruir; las tablas `entrega`/`entrega_detalle` arrancan vacías.

## Tablas nuevas respecto al original

`entrega`, `entrega_detalle` (historial de entregas, ET-###), `auditoria` (Auditoría COR) y las columnas `prioridad_tarea` y `entrega_id` en los 12 módulos.
