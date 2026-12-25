# Auditoría de seguridad dic-2026 · RADIUS (`aaa`, `coa`, sesiones)

Agente A2, rama `agente/a2-seguridad`. Pedido del PM del 25 dic 2026: «Audita seguridad, implementa,
parchea y estructura», ampliado con «Además mejora e implementa».

## Alcance

- `services/aaa`: `/aaa/authorize`, `/aaa/post-auth`, `/aaa/accounting`, `/metrics`, `/health`; claves de
  Redis y respaldo por la API; generador de `clients.d` (`src/clientes/`) y la configuración de FreeRADIUS
  (`freeradius/`).
- `services/coa`: origen de los CoA y Disconnect, destino (`nas_ip`), firma y verificación, logs, `/metrics`.
- `apps/api/app/network/sesiones`: job de accounting (`registro.ts`), `GET /sesiones`,
  `GET /routers/:id/resumen-sesiones`, `GET /red/eventos`, `POST /sesiones/:id/desconectar`.
- Dependencias de producción de `services/aaa` y `services/coa`.

Fuera de alcance (otros agentes): `infra/` (compose, instalador, CI), validadores de `apps/api/app/network`
que no son de sesiones, la API interna `/internal/aaa/*` (A1).

Modelo de amenazas: (a) alguien que alcanza la red interna de Docker o la red entre servidores cuando
`aaa`/`coa` van en su propio servidor (CLAUDE.md §14): otro contenedor comprometido, una SSRF de la API o
del portal, un equipo en la LAN de gestión; (b) un usuario del panel con permisos de red, pero acotado a
una empresa (multiempresa, §13); (c) un router registrado como cliente RADIUS; (d) un administrador que
escribe valores raros en un router.

## Hallazgos

| Id        | Severidad      | Hallazgo                                                                                        | Estado                                                   |
| --------- | -------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| RADIUS-1  | Alta           | `/aaa/authorize` entrega la contraseña PPPoE en claro a quien lo llame, sin credencial          | Corregido (falta activarlo en infra, A6)                 |
| RADIUS-2  | Media          | `/aaa/accounting` sin credencial: sesiones falsas (IP ↔ servicio, CoA al NAS equivocado)        | Corregido (mismo arreglo)                                |
| RADIUS-3  | Baja           | `User-Name` / `Acct-Session-Id` sin límite y cuerpo de hasta 1 MiB                              | Mejorado                                                 |
| RADIUS-4  | Media          | Un `radius_secret` con `${…}` o `$ENV{…}` deja a FreeRADIUS sin arrancar en el próximo reinicio | Corregido en `aaa` (validación de entrada pendiente, A1) |
| RADIUS-5  | Media          | Sesiones, resumen y eventos de red sin filtro por empresa; desconectar sesiones de otra empresa | Corregido                                                |
| RADIUS-6  | Baja           | Job de accounting sin cota de largo ni de duración (fallos repetidos del worker)                | Mejorado                                                 |
| RADIUS-7  | Baja           | Log de `coa` sin enmascarado                                                                    | Mejorado                                                 |
| RADIUS-8  | Baja           | Tokens de `/metrics` comparados con fuga de largo; identificador RADIUS con `Math.random`       | Mejorado                                                 |
| RADIUS-9  | Media (diseño) | Un NAS registrado puede autorizar y reportar accounting de cualquier `user_ppp` de otro router  | Corregido (segunda ronda)                                |
| RADIUS-10 | Baja           | Dependencias: `fastify` 5.12.5 y `fast-uri` con avisos                                          | Aceptado (no explotable)                                 |
| INF-9     | Baja (de A6)   | Redis sin contraseña dentro de la red de compose                                                | Corregido (segunda ronda, con permiso del líder en infra) |
| INF-12    | Media (de A6)  | Resto: filas de `audit.red` de SmartOLT/ACS sin servicio visibles para todas las empresas       | Corregido (segunda ronda)                                |
| RADIUS-11 | Media (de A6)  | La URL REST del router no pasaba por `destino_seguro` (SSRF a 127.0.0.1 o 169.254.169.254)      | Corregido (segunda ronda)                                |

Controles revisados que están bien (sin hallazgo):

- **Destino de los CoA (`coa`).** El secret sale de `network.routers` y la IP a la que se envía es la
  `nas_ip` actual de ese router (`services/coa/src/almacen.ts`, `sesionesActivas`). Una sesión cuyo NAS no
  está registrado queda `sin_secret` y no se envía nada (`dispatcher.ts`). No se puede dirigir un CoA a una
  IP arbitraria con una sesión falsa.
- **Respuestas del NAS.** `verificarRespuesta` (`services/coa/src/firma.ts`) comprueba el Response
  Authenticator y el Message-Authenticator con `timingSafeEqual`; además se descartan paquetes de otra IP.
- **Quién pide un CoA.** Solo eventos del stream de Redis que escribe el relay del outbox; desde el panel,
  `POST /sesiones/:id/desconectar` con permiso `sesiones.desconectar`, alcance y (ahora) empresa.
- **Claves de Redis.** `aaa:user:<user_ppp>` se lee con `GET` y se cachea con `SET NX`: no hay patrones ni
  comandos construidos con texto del usuario. El respaldo arma la URL con `searchParams.set`.
- **Inyección en `clients.d` por nombre o IP.** `nas_ip` pasa por `isIP`, el nombre se reduce a
  `[\p{L}\p{N} ._()/-]` y solo va en un comentario, el secret se escapa (`\` y `"`) y no admite caracteres
  de control. Archivos 0640 y escritura atómica (`rename`). El hueco que quedaba es RADIUS-4.
- **Secretos en logs.** Ni `aaa` ni `coa` registran secrets, `pass_ppp` ni el cuerpo de las peticiones
  (`aaa` ya tenía `redact`); `audit.red` y `coa.fallido` pasan por `error_seguro`.

### RADIUS-1 · Contraseñas PPPoE en claro sin credencial (alta)

**Ruta de ataque.** Cualquiera que alcance el puerto 3100 de `aaa` hace
`POST /aaa/authorize` con `{"User-Name":{"value":["<user_ppp>"]}}` y recibe
`control:Cleartext-Password` (la contraseña PPPoE descifrada; CHAP la necesita en claro). No hace falta
ninguna credencial. Con el `user_ppp` (sale en el panel, en facturas de soporte, o se prueba por
diccionario: `404` vs `200` dice si existe) se obtiene la contraseña y se puede suplantar al cliente en
cualquier punto PPPoE del ISP. `aaa` escucha en `0.0.0.0` (`src/config.ts`, `HOST`); en compose no se
publica fuera del host, pero lo alcanza todo contenedor de la red (`portal`, expuesto a los suspendidos;
`web`; `genieacs`), una SSRF de la API, y la red entre servidores cuando `aaa` va aparte (§14).

**Evidencia.** `services/aaa/src/app.ts` (antes del arreglo): las rutas `/aaa/*` no tenían ningún hook de
autenticación; la respuesta 200 lleva `'control:Cleartext-Password': password`.

**Arreglo.** Credencial compartida `AAA_REST_TOKEN` (`services/aaa/src/autenticacion.ts`):

- `aaa` exige `Authorization: Bearer <token>` en `/aaa/*` en un hook `onRequest` (antes de leer el cuerpo
  o tocar Redis) y responde 401 `problem+json` con `WWW-Authenticate: Bearer`. Comparación de los SHA-256
  con `timingSafeEqual` (ni contenido ni largo por tiempo). Las peticiones rechazadas no cuentan como
  Reject en las métricas.
- FreeRADIUS la manda en las tres llamadas (`freeradius/sites-enabled/default`:
  `&REST-HTTP-Header += "Authorization: Bearer $ENV{AAA_REST_TOKEN}"`). Con 401, rlm_rest da `reject`; en
  accounting no hay Accounting-Response y el NAS reintenta (no se pierde nada).
- El token se valida al arrancar: 32 a 256 caracteres de `[A-Za-z0-9_-]` (va dentro de una cadena de unlang
  con xlat: `%` o `{` se interpretarían).
- Sin la variable, `aaa` no exige nada y avisa al arrancar: así una actualización no deja sin RADIUS a una
  instalación que aún no la definió. FreeRADIUS expande un `$ENV{}` inexistente a vacío.

**Pruebas.** `services/aaa/test/seguridad.test.ts` (RADIUS-1/2: 401 sin token y con token equivocado del
mismo largo sin llamar al resolutor, 200 con token, `post-auth` 401, `/health` abierto, comportamiento
igual sin token, validación del token, `credencialValida`) y una verificación de la configuración: cada
`rest` de `sites-enabled/default` va precedido de la cabecera (corre en CI con `pnpm test`).
`services/aaa/test/freeradius.test.ts` ahora levanta FreeRADIUS en Docker con `AAA_REST_TOKEN` y `aaa` con
`restToken`: en CI comprueba el camino completo (PAP, CHAP y accounting autenticados). Sin el arreglo la
suite nueva falla (no existe el módulo ni el control).

**Pendiente para A6 (infra), necesario para que el arreglo proteja producción:** agregar
`AAA_REST_TOKEN` a los servicios `aaa` y `freeradius` en `infra/docker-compose.yml` y
`infra/produccion/docker-compose.produccion.yml`, a `infra/produccion/.env.example`, generarlo en
`instalar.sh` (`openssl rand -hex 32`) y pasarlo en `infra/ci/freeradius-check.sh`. Hasta entonces, el
log de `aaa` avisa en cada arranque.

### RADIUS-2 · Accounting falso (media)

**Ruta de ataque.** Con el mismo acceso de RADIUS-1, `POST /aaa/accounting` con un `Start` inventado:
`NAS-IP-Address` = la de un router registrado, `User-Name` = el `user_ppp` de la víctima y
`Framed-IP-Address` = una IP elegida. El worker (`apps/api/app/network/sesiones/sesiones.ts`,
`resolverContexto`) liga la sesión al servicio por `user_ppp` y cierra la sesión real anterior con
`Sesion-Reemplazada`. Efectos: el portal de corte (A5) identifica por IP a otro cliente; los CoA de un
corte se mandan al `acct_session_id` falso y la sesión real queda sin suspender; `sesion.iniciada` falsos
hacia notify e Iris.

**Arreglo y prueba.** El mismo de RADIUS-1 (accounting sin credencial: 401 y nada encolado,
`seguridad.test.ts`). Desde un NAS registrado lo cierra RADIUS-9 (segunda ronda).

### RADIUS-3 · Identificadores y cuerpo sin cota (baja, mejorado)

Sin credencial, un `User-Name` de cientos de KB viajaba a Redis y a la API, y un `Acct-Session-Id` enorme
no cabe en el índice único `(nas_ip, acct_session_id)` de `network.sesiones`: el job fallaba en cada uno de
sus 8 reintentos. Ningún NAS puede mandar más de 253 bytes por atributo (RFC 2865 §5).

**Mejora.** `aaa` responde 404 a un `User-Name` de más de 253 bytes o con caracteres de control sin buscar
el servicio, descarta (204, como cualquier paquete inservible) un accounting con `Acct-Session-Id` o
`User-Name` así, y limita el cuerpo a 64 KiB (`LIMITE_CUERPO`, 413). Pruebas en `seguridad.test.ts`
(«RADIUS-3»), incluido el borde de 253 bytes.

### RADIUS-4 · `radius_secret` que FreeRADIUS expande (media)

**Ruta de ataque.** Quien puede editar un router (permiso de routers, o por error de tipeo) guarda un
secret como `abc${x}def`. `aaa` lo escribe en `clients.d/router-<id>.conf` entre comillas dobles, y
FreeRADIUS 3.2 expande `${…}` y `$ENV{…}` al leer la configuración: con una referencia inexistente,
`radiusd -C` falla. `recargar.sh` conserva el proceso viejo, pero el archivo queda en disco: en el próximo
reinicio del contenedor (despliegue, reinicio del servidor) FreeRADIUS no arranca y **ningún router
autentica**. Con `$ENV{RADIUS_LOCAL_SECRET}` el secret del router cambia en silencio por otro valor.

**Evidencia.** `services/aaa/src/clientes/generar.ts`, `renderCliente`: solo escapaba `\` y `"`;
`apps/api/app/network/validators.ts` acepta cualquier texto de hasta 200 caracteres.

**Arreglo.** `renderCliente` rechaza `${` y `$ENV{` en el secret: el router queda en `errores`, se
conserva su archivo anterior (comportamiento ya existente para secrets inválidos) y `pnpm aaa:clients`
sale con 1. Un `$` suelto sigue valiendo. Prueba: `seguridad.test.ts` («RADIUS-4»).

**Pendiente para A1:** rechazar esas secuencias (y caracteres de control) en el validador de
`radius_secret` (`apps/api/app/network/validators.ts`, `credencialRouter`) para que quien edita vea un 422
en lugar de un router que se queda con su secret anterior en FreeRADIUS.

### RADIUS-5 · Multiempresa en sesiones y eventos de red (media)

**Ruta de ataque.** Un usuario con `sesiones.ver` asignado solo a la empresa A (`alcance_global = false`)
listaba con `GET /sesiones?router_id=` las sesiones de los clientes de la empresa B que comparten router
(`user_ppp`, IPv4, prefijos, bytes), veía con `GET /routers/:id/resumen-sesiones` los servicios de B (nombre
del cliente, `user_ppp`, estado) y con `GET /red/eventos` sus CoA y comandos. Con `sesiones.desconectar`
podía desconectar sesiones de B con `POST /sesiones/:id/desconectar` (interrupción del servicio de otra
empresa). Solo se aplicaba el alcance por router y zona.

**Evidencia.** `apps/api/app/network/sesiones/consultas.ts` (`listarSesiones`, `resumenSesionesRouter`),
`eventos_red.ts` (`listarEventosRed`) y `actions/desconectar_sesion.ts` no usaban la empresa;
`start/routes/network.ts` no les pasaba `ctx.empresa`.

**Arreglo.** `apps/api/app/network/sesiones/empresa.ts`: una sesión (o fila de `audit.red`) es de la
empresa de su servicio; sin servicio, compartida si su router no tiene empresa sugerida (la misma regla que
`listarRouters`). Las tres consultas filtran con `empresasDeLaLista(ctx.empresa)` y la acción
`sesiones.desconectar` responde 403 `empresa_no_permitida` (auditado como error). Con una sola empresa
nada cambia (todas las pruebas anteriores pasan).

**Pruebas.** `apps/api/tests/network/seguridad_sesiones.spec.ts` («RADIUS-5»): usuario de la empresa 1 no
ve la sesión ajena y el global ve las dos; 403 al desconectar la ajena sin evento en el outbox y 202 con la
propia; resumen y eventos sin datos de la otra empresa. Sin el arreglo fallan las tres.

### RADIUS-6 · Job de accounting sin cotas (baja, mejorado)

El worker vuelve a validar el job porque llega por Redis (`registro.ts`). Ahora `acct_session_id`,
`user_ppp` y `nas_ip` tienen como máximo 253 bytes y sin caracteres de control, `duracion_s` como máximo
2^32 − 1 (Acct-Session-Time es de 32 bits; antes `1e300` hacía lanzar a `inicioEstimado`) y `evento_en`
hasta 64 caracteres. Un job así es `UnrecoverableError` y no se reintenta. Prueba: «RADIUS-6» en
`seguridad_sesiones.spec.ts`.

### RADIUS-7 · Enmascarado en el log de `coa` (baja, mejorado)

No se encontró ningún log con secretos, pero `src/log.ts` escribía el objeto tal cual. Ahora enmascara como
`***` toda clave que contenga `secret`, `password`, `pass_ppp`, `token`, `authorization` o `clave`, también
anidada. Prueba: `services/coa/test/seguridad.test.ts`.

### RADIUS-8 · Comparaciones y aleatoriedad (baja, mejorado)

`scrapeAutorizado` (`/metrics` de `aaa` y `coa`) comparaba con `timingSafeEqual` solo si los largos
coincidían (filtraba el largo del token); ahora compara los SHA-256. El identificador de los CoA salía de
`Math.random`; ahora de `crypto.randomInt` (la protección real sigue siendo el autenticador firmado).
Pruebas: `seguridad.test.ts` de `aaa` y `coa`.

### RADIUS-9 · Un NAS registrado habla por cualquier usuario (media, corregido en la segunda ronda)

**Ruta.** Cualquier router dado de alta como cliente RADIUS (de cualquier empresa) podía pedir
`Access-Request` con el `user_ppp` de un servicio de otro router y recibía el Accept con su perfil (y la
contraseña se comprobaba con CHAP/PAP en FreeRADIUS), y podía mandar accounting de ese usuario (los efectos
de RADIUS-2). Además, poniendo en `NAS-IP-Address` la IP de otro router, podía cerrarle todas las sesiones
con un `Accounting-On`. `aaa` no comparaba el NAS con el router del servicio y el worker ligaba la sesión
por `user_ppp` y el router por `NAS-IP-Address`.

**Decisión** (pedido del PM del 25 dic, «sigue las recomendaciones», con la salvaguarda pedida por el
líder): se controla por router con `network.routers.permitir_otros_nas` (bool, false) para redes con varios
NAS que comparten clientes; la bandera va en el router **del servicio** («sus clientes pueden entrar por
otros NAS»). Y un modo global `RADIUS_NAS_MODO` (variable de entorno, la misma en `aaa` y en la API):

- `registrar`: no rechaza ni ignora; deja la fila en `audit.red` con `modo: registrar` para ver quién
  quedaría afuera. Es lo que deja `argosisp levantar`/`actualizar` en una instalación anterior que no tiene la
  variable, y el valor si falta: encender el rechazo de golpe cortaría a clientes reales cuyo router en
  Argos no coincide con el NAS por el que entran (datos migrados, routers unidos, concentradores
  redundantes).
- `rechazar`: Access-Reject y accounting ignorado. Lo escribe `instalar.sh` en las instalaciones nuevas.
- Diagnóstico para decidir el paso: `GET /api/v1/red/nas-distintos?dias=7` (permiso `routers.ver`,
  filtrado por empresa y alcance): servicios distintos con `nas_distinto` por router actual del servicio,
  con los NAS por los que entraron. Se pasa a `rechazar` cuando queda vacío, o tras corregir el router de
  esos servicios o encender `permitir_otros_nas`.
- `nas_ip_ajena` (el paquete trae la `nas_ip` de otro router registrado) se ignora **en los dos modos**,
  y no solo en Accounting-On/Off sino también en Start, Interim y Stop: la sesión se identifica por
  `(nas_ip, acct_session_id)`, así que un Stop con la `nas_ip` de otro cierra o pisa sesiones ajenas igual
  que un Accounting-On. Ignorar accounting no corta a ningún cliente (la autorización no depende de él), y
  un NAS que reportara la `nas_ip` de otro router ya dejaba las sesiones mal ligadas (el CoA iba al router
  equivocado), así que no se pierde nada que funcionara.

**Arreglo.**

- Identidad del NAS: FreeRADIUS manda `X-Argos-Nas: %{client:shortname}` en las tres llamadas
  (`sites-enabled/default`). Es el bloque `client router-<id>` de `clients.d` que aceptó el paquete por la
  IP de origen y el secret; no se usa `NAS-IP-Address`, que el NAS escribe y puede falsificar.
- `aaa` (`src/nas.ts`, `app.ts`): si el registro es de otro router y no trae `permitir_otros_nas`, job
  `nas_distinto` a la cola de accounting (deduplicado por NAS, usuario y 10 min) y, con
  `RADIUS_NAS_MODO=rechazar`, Access-Reject (401) con `motivo: nas_distinto` en el log. El registro de Redis lleva `permitir_otros_nas`
  (`app/core/aaa.ts`); `EditarRouter` reescribe los registros del router al cambiarlo (sin TTL).
- Worker (`app/network/sesiones/nas.ts`): con `nas_router_id` en el job, ignora el paquete si la `nas_ip`
  es de otro router (`nas_ip_ajena`, siempre) o, en modo `rechazar`, si el servicio es de otro router sin la
  bandera (`nas_distinto`). Ni sesión, ni eventos, ni contacto del router. En modo `registrar` lo procesa.
- `audit.red` tipo `radius` (nuevo): el Access-Reject (por el job, `sesiones.registrar_nas_distinto`,
  vuelto a comprobar en Postgres), el Start ignorado y el Accounting-On/Off ignorado, con `router_id` = el
  NAS, `servicio_id`, `empresa_id` y el motivo. `GET /red/eventos?tipo=radius`.
- Clientes fijos de `clients.conf` (`localhost`, `mikrotik-lab`) y jobs sin `nas_router_id`: sin cambios.

**Pruebas.** `services/aaa/test/nas.test.ts` (modo `rechazar`: Reject y job desde otro router; modo
`registrar`: 200 y job con `modo: registrar`; sin modo = `registrar`; `RADIUS_NAS_MODO` inválido no arranca; Accept desde el suyo o con
la bandera, clientes fijos, fallo al encolar, `nas_router_id` en el accounting, registro viejo = false,
jobId, la cabecera antes de cada `rest`); `freeradius.test.ts` (la cabecera llega expandida con FreeRADIUS
real, en CI con Docker); `apps/api/tests/network/seguridad_red_2.spec.ts` (Start/Interim/Stop ignorados
con su fila, propio y sin cabecera abren, la bandera abre, Accounting-On con `nas_ip` ajena no cierra,
job `nas_distinto` comprobado en Postgres, `PUT /routers/:id` reescribe Redis, alta con la bandera; en
modo `registrar` Start/Interim/Stop se procesan con su fila, `nas_ip_ajena` se sigue ignorando, sin la
variable = `registrar`; diagnóstico `GET /red/nas-distintos` con ventana, empresa, permiso y validación);
`infra/produccion/tokens.test.mjs` (`actualizar` deja `registrar` si falta y no toca una fijada,
`instalar.sh` escribe `rechazar`, los compose pasan la variable a `aaa` y a la API).

**Visible para el usuario.** Al actualizar, nada (modo `registrar`): los casos solo aparecen en «Eventos
de red» del router que preguntó y en `GET /red/nas-distintos`. En una instalación nueva, o al pasar a
`rechazar`, un cliente que se conecta por un router distinto al de su servicio queda rechazado hasta que se
le cambia el router en el servicio o se enciende «Permitir clientes de otros NAS» en el router de su
servicio.

### INF-9 · Redis con contraseña (baja, corregido en la segunda ronda; coordinado con infra)

`REDIS_PASSWORD` en `aaa` (sus tres conexiones), `coa` (ya la leía), la API (ya la leía) y el agente
WireGuard (`REDISCLI_AUTH`). Redis arranca con `--requirepass` solo si la variable tiene valor
(`sh -c … ${REDIS_PASSWORD:+--requirepass …}`), con el healthcheck autenticado. `instalar.sh` la genera
(64 hex) y `argosisp levantar`/`actualizar` la crean si falta o es el marcador del ejemplo
(`fijar_redis_password`); el `up` que sigue recrea Redis y todos sus clientes a la vez, y el AOF conserva
colas y streams. Durante la transición no se rompe nada: ioredis acepta mandar una contraseña a un Redis
que aún no la pide, y `redis-cli` con `REDISCLI_AUTH` contra uno sin contraseña solo avisa. Desarrollo: sin
contraseña por defecto. Pruebas: `services/aaa/test/redis_password.test.ts` (config, las tres conexiones,
y un `redis-server --requirepass` real: con la clave encola, sin ella falla) e
`infra/produccion/tokens.test.mjs` (generación, levantar/actualizar, instalar.sh, cada cliente de Redis
de los dos compose recibe la variable y el agente WireGuard).

### INF-12 (resto) · `audit.red` de equipos por empresa (media, corregido en la segunda ronda)

`audit.red.empresa_id` (migración `1798191777720`): `integraciones/equipos/http.ts` la guarda desde la
instancia de SmartOLT o el ACS (`ConfigSmartOlt.empresaId`, `ConfigGenieAcs.empresaId`), y RADIUS-9 desde
el servicio. `GET /red/eventos` filtra con `filtrarPorEmpresaDeEventoRed`: con servicio, su empresa; sin
servicio, `empresa_id`; sin ella, la regla de los routers; y una fila de SmartOLT/ACS sin servicio ni
empresa (las anteriores, inmutables, o de una instancia compartida) solo con alcance global. Prueba:
«INF-12» en `seguridad_red_2.spec.ts`.

### RADIUS-11 · URL REST del router sin `destino_seguro` (media, de A6; corregido en la segunda ronda)

`host`/`api_url` del router podían ser `127.0.0.1`, `localhost` o `169.254.169.254`: Argos mandaba la
clave de la API del router a sí mismo o a los metadatos de la nube. Ahora `errorDestinoRouter`
(`routeros/router.ts`, con `errorDestinoProhibido` de A6) da 422 `destino_seguro` al crear y al editar (si
cambia la URL) y `conexionDeRouter` lanza `RouterDestinoProhibido` al conectar (routers ya guardados). La
LAN, el túnel y `http://` siguen valiendo. `ROUTEROS_DESTINO_LOCAL=true` solo en laboratorio y pruebas
(`.env.test`). Prueba: «destino_seguro» en `seguridad_red_2.spec.ts`.

### RADIUS-10 · Dependencias (aceptado)

`pnpm audit --prod`, filtrado a `services/aaa` y `services/coa`: `coa` sin avisos; `aaa` con `fastify`
5.12.5 (baja: validación de cabeceras con esquema; `aaa` no declara esquemas de cabeceras) y `fast-uri` por
`@fastify/ajv-compiler` (moderadas: formato `uri` de ajv; `aaa` no valida URIs con esquemas). Ninguno es
alcanzable. Recomendación: subir `fastify` a ≥ 5.12.6 en la próxima actualización de dependencias.

## Verificaciones automáticas

- `services/aaa/test/seguridad.test.ts` (en `pnpm test` de `aaa`, CI): credencial, cotas, secret de
  `clients.d` y que **toda llamada a `rest` de `sites-enabled/default` lleve la cabecera** (si alguien agrega
  un `rest` sin ella, falla).
- `services/aaa/test/freeradius.test.ts` (CI con Docker): FreeRADIUS real con la credencial.
- `services/coa/test/seguridad.test.ts`: enmascarado del log y token de métricas.
- `apps/api/tests/network/seguridad_sesiones.spec.ts`: multiempresa en sesiones y cotas del job.

## Recomendaciones pendientes

1. **A6:** cablear `AAA_REST_TOKEN` en compose, producción, instalador y `freeradius-check.sh`
   (RADIUS-1). Cuando esté en todas las instalaciones, hacerlo obligatorio en `NODE_ENV=production`.
2. **A1:** validar `radius_secret` contra `${`, `$ENV{` y caracteres de control en la entrada (RADIUS-4).
3. ~~PM: decidir el modo «solo desde su router» (RADIUS-9)~~: hecho en la segunda ronda.
4. ~~Redis con contraseña~~ (INF-9, hecho en la segunda ronda). Queda la red de Docker separada para
   `aaa`/`coa`/`freeradius` (INF-15, A6).
6. **A4:** casilla «Permitir clientes de otros NAS» (`permitir_otros_nas`) en la edición del router y el
   tipo `radius` en «Eventos de red» (filtro y texto del motivo `nas_distinto` / `nas_ip_ajena`).
5. Subir `fastify` a ≥ 5.12.6 (RADIUS-10).
