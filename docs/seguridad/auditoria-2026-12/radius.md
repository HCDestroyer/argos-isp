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
| RADIUS-9  | Media (diseño) | Un NAS registrado puede autorizar y reportar accounting de cualquier `user_ppp` de otro router  | Pendiente: decisión del PM                               |
| RADIUS-10 | Baja           | Dependencias: `fastify` 5.12.5 y `fast-uri` con avisos                                          | Aceptado (no explotable)                                 |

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
`seguridad.test.ts`). Desde un NAS registrado sigue siendo posible: ver RADIUS-9.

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

### RADIUS-9 · Un NAS registrado habla por cualquier usuario (media, diseño)

**Ruta.** Cualquier router dado de alta como cliente RADIUS (de cualquier empresa) puede pedir
`Access-Request` con el `user_ppp` de un servicio de otro router y recibe el Accept con su perfil, y puede
mandar accounting de ese usuario (los efectos de RADIUS-2). `aaa` no compara el NAS de la petición con el
router del servicio, y el worker liga la sesión por `user_ppp` sin mirar `router_id`.

**Por qué no se corrige aquí.** Cambia el comportamiento visible: hoy un cliente puede conectarse desde
otro router del ISP (cambios de router, routers unidos, pruebas en campo), y el registro de Redis tendría
que llevar la `nas_ip` permitida. **Recomendación (decisión del PM):** modo opcional por empresa o global
«solo desde su router»: `aaa` rechaza si `NAS-IP-Address` no es la del router del servicio (o de los
unidos a él) y el worker marca la sesión como `nas_inesperado` sin cerrar la anterior.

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
3. **PM:** decidir el modo «solo desde su router» (RADIUS-9).
4. **A6:** Redis con contraseña y red de Docker separada para `aaa`/`coa`/`freeradius`: quien escribe en
   el stream `argos:eventos` puede pedir CoA y Disconnect de cualquier sesión (el `coa` ya acepta
   `REDIS_PASSWORD`).
5. Subir `fastify` a ≥ 5.12.6 (RADIUS-10).
