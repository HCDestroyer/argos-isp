# Auditoría de seguridad 2026-12 · Núcleo (A1)

Pedido del PM (25 dic 2026): «Audita seguridad, implementa, parchea y estructura» y «además mejora e implementa».

No hay nada crítico ni explotado. El hallazgo más serio (NUC-1, alta) solo afecta a instalaciones con varias empresas y a un usuario con permisos de administración acotado a una de ellas. Está corregido.

## Alcance

Carpetas `apps/api/app/core`, `app/network`, `app/shared` y `start/` (rutas de `core.ts`, `network.ts`, `operacion_pm.ts` y la cadena de middleware). Modelo de amenazas:

| Actor                                                                        | Desde dónde                                                    | Credencial       |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------- |
| Anónimo                                                                      | Internet (login, recuperación, autologin, registro de routers) | ninguna          |
| Usuario del panel con un rol base o a la medida                              | navegador, cookie `argos_sesion` + CSRF                        | sesión           |
| Administrador **acotado** a una o varias empresas (`alcance_global = false`) | panel                                                          | sesión           |
| Token de API o de integración (`atk_`, Iris, Horus)                          | otro servidor                                                  | Bearer           |
| Servicio interno (`aaa`, `coa`, agente WireGuard)                            | red interna                                                    | `INTERNAL_TOKEN` |

Qué se revisó, y qué ya estaba bien:

- **Autenticación.** Login con `verifyCredentials` (hash scrypt; un correo que no existe tarda lo mismo), límite por IP y por usuario en Redis con 429 y `Retry-After`; tokens de login opacos con vencimiento (12 h Bearer; cookie deslizante 12 h con tope de 72 h); cookie `HttpOnly`, `SameSite=Strict`, `Secure`, `Path=/api`; CSRF por HMAC ligado a la sesión, con comparación de tiempo constante y control de `Origin`; logout revoca el token. Los tokens `atk_` guardan solo su sha256, se revocan al momento y un usuario desactivado deja de entrar con cualquiera de sus tokens. Recuperación de contraseña: token de un uso, guardado como sha256, 30 min, la misma respuesta exista o no el correo, límites por IP y por correo, y cierra las sesiones al cambiarla.
- **ACL.** Toda ruta con sesión pasa por `autorizar(permiso)`; `permiso: null` solo en `/me`, `/me/vinculaciones*` y `/auth/logout`, que actúan sobre el propio usuario. No hay escalada al crear o editar usuarios, roles o tokens (`#core/cobertura_permisos`). Los alcances de un token recortan los permisos en el mismo middleware.
- **Multiempresa e IDOR.** Las rutas `/clientes/:id`, `/servicios/:id`, `/routers/:id`, redes, IPv6, promociones, incidentes, búsquedas guardadas y revisiones de titular comprueban empresa y alcance (`exigirServicio`, `exigirCliente`, `exigirAlcance`, `exigirAccesoEmpresa`). Huecos: NUC-1 y NUC-2.
- **Endpoints internos.** `/internal/*` exige `INTERNAL_TOKEN`, comparado en tiempo constante (sha256 + `timingSafeEqual`). El relay de outbox es un worker y no tiene ruta HTTP. `/metrics` pide su propio token.
- **Entrada.** Las consultas con `whereRaw`, `raw` o `rawQuery` en núcleo y red solo interpolan fragmentos SQL del código; los datos del usuario van siempre como parámetros. No hay orden por columna elegida por el usuario. El login acota la contraseña a 200 caracteres, así que no se puede gastar CPU con scrypt.
- **Auditoría y logs.** `enmascarar` pone `***` en contraseñas PPPoE, secretos, tokens, tickets, hashes y `api_ca`. Las acciones con códigos de un uso los ocultan con `camposEntradaOcultos`. Las lecturas de routers solo devuelven `tiene_api_password` y `tiene_radius_secret`. El logger censura `password`, `pass_ppp`, `radius_secret`, `token`, `authorization` y `cookie`.

## Hallazgos

| Id    | Severidad | Hallazgo                                                                                                                        | Estado                              |
| ----- | --------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| NUC-1 | Alta      | Un admin acotado a una empresa podía editar, desactivar, cambiar el logo o el país de **otra** empresa                          | Corregido                           |
| NUC-2 | Media     | Un usuario acotado veía los usuarios (correo y roles) y los tokens de empresas que no son suyas                                 | Corregido                           |
| NUC-3 | Media     | Cambiar o restablecer la contraseña no revoca los tokens `atk_` del usuario                                                     | Corregido (2.ª ronda)               |
| NUC-4 | Baja      | Sin cabeceras `nosniff`, `Referrer-Policy` ni `no-store` en las respuestas con credenciales                                     | Mejorado                            |
| NUC-5 | Baja      | `INTERNAL_TOKEN` acepta cualquier valor en producción (incluso el de ejemplo)                                                   | Pendiente (recomendación)           |
| NUC-6 | Baja      | El logger no censura `api_password` ni `x-csrf-token`                                                                           | Pendiente (A6 / dueño de `config/`) |
| NUC-7 | Media     | Un `radius_secret` con `${`, `$ENV{` o caracteres de control tumba FreeRADIUS en el siguiente reinicio (pedido de A2, RADIUS-4) | Corregido                           |

### NUC-1 · Empresas de otro alcance (alta, corregido)

**Ruta de ataque.** En una instalación con las empresas A y B, un usuario con el rol `admin` acotado a A (`alcance_global = false`, `usuarios_empresas = {A}`) llamaba a:

- `PUT /api/v1/empresas/B`: cambiaba NIT, razón social, contactos y `url_corte`, que es a donde los routers mandan a los clientes cortados de B.
- `POST /api/v1/empresas/B/desactivar`: sacaba a B del selector.
- `POST /api/v1/empresas/B/logo`: cambiaba el logo de B en facturas y portal.
- `POST /api/v1/empresas/B/cambiar-pais`: la ruta sí comprobaba el alcance, pero la acción no (por MCP o consola quedaba abierta).

`GET /empresas/:id` y `PUT /empresas/:id/iptv` ya comprobaban el alcance; las otras cuatro acciones no. El middleware `empresa` solo valida `X-Empresa-Id`, no el `:id` de la ruta.

**Código.** `app/core/actions/editar_empresa.ts`, `desactivar_empresa.ts`, `cambiar_logo_empresa.ts` y `cambiar_pais_empresa.ts`: llamaban `t.fijarEmpresa(id)`, que solo fija la empresa de la auditoría, sin `exigirAccesoEmpresa`.

**Arreglo.** Las cuatro acciones llaman `exigirAccesoEmpresa(t.ctx, id)` antes de leer la empresa: 403 `empresa_no_permitida`. El control va antes del 404, así que tampoco se puede saber qué ids existen. El control está en la acción y no en la ruta: vale también para MCP, consola y workers.

**Prueba.** `tests/core/seguridad_nucleo.spec.ts`, grupo «empresas de otro alcance (NUC-1)». Comprueba el 403 en editar, desactivar y logo; que la empresa ajena quedó igual; que el acotado sí edita la suya; y que el admin global sigue editando cualquiera. Sin el arreglo, la prueba falla.

**Verificación permanente (CI).** En el mismo archivo, la prueba «toda acción `empresas.*` sobre una empresa existente exige el alcance de empresa» revisa `app/core/actions/` y falla si una acción `empresas.*` (salvo `crear`) no llama `exigirAccesoEmpresa`. Corre en CI con el resto de la suite.

### NUC-2 · Usuarios y tokens de otra empresa (media, corregido)

**Ruta de ataque.** Un usuario acotado a A con `usuarios.ver` o `tokens.ver` (el `admin` acotado, o un rol a la medida) llamaba a `GET /usuarios`, `GET /usuarios/:id` y `GET /tokens`. Recibía nombre, correo, roles y empresas de los usuarios que solo trabajan en B, y los nombres y alcances de sus tokens de integración. No podía editarlos (`cobertura_permisos` ya lo impide), pero los datos personales se filtraban entre empresas, en contra de §13 de `CLAUDE.md`.

**Código.** `app/core/consultas/acl.ts`: `listarUsuarios`, `verUsuario` y `listarTokens` no filtraban.

**Arreglo.** `empresasVisiblesAcl(ctx.empresa)` y una subconsulta de usuarios visibles. Un usuario acotado, si no tiene acceso a todas las empresas activas, ve:

- los usuarios de alcance global (también operan sus empresas);
- los usuarios que comparten al menos una empresa con él;
- los tokens de esos usuarios.

Un usuario fuera de su alcance responde 404, igual que uno que no existe. El alcance global y las instalaciones de una sola empresa no cambian.

**Prueba.** Grupo «usuarios y tokens de otra empresa (NUC-2)»:

- el usuario de B no aparece en la lista y responde 404;
- el usuario de A sí aparece, y los globales también;
- el token del usuario de B no aparece en la lista de tokens;
- el admin global ve a todos;
- con una sola empresa nada cambia.

### NUC-3 · Los tokens `atk_` sobreviven al cambio de contraseña (media, corregido en la 2.ª ronda)

**Ruta de ataque.** Quien toma una cuenta con `tokens.crear` puede crearse un token `atk_` para ese mismo usuario. Si el dueño restablecía la contraseña (`POST /auth/restablecer-contrasena`) o un admin se la cambiaba (`PUT /usuarios/:id`), solo se borraban las sesiones de login (`core.auth_access_tokens`). El `atk_` seguía valiendo hasta que alguien lo revocara a mano, y no vencía nunca.

**Decisión.** El PM pidió seguir la recomendación de la auditoría (instrucción permanente «sigue las recomendaciones, asume y recomienda»). Se tomó la versión completa: se revocan **todos** los `atk_` vigentes del usuario, no solo los de las últimas 72 h, porque un token creado antes del robo tampoco es de fiar. Las integraciones no se rompen: Iris, Horus y Nodo usan usuarios técnicos aparte (confirmado: `iris@`, `horus@` y `nodo@integraciones.argosisp.local`, con una contraseña aleatoria que nadie conoce), y sus tokens no se tocan.

**Código.**

- `app/core/auth/credenciales_usuario.ts` (`revocarCredencialesUsuario`): cierra las sesiones del usuario y revoca sus `atk_` vigentes. Cada token revocado deja su diff en `audit.cambios` (`revocado_en`, `motivo: contrasena_cambiada`). Con un usuario técnico (`app/core/usuarios_tecnicos.ts`) no revoca nada y cuenta los conservados.
- `RestablecerContrasena` (enlace por correo) y `EditarUsuario` (panel y `node ace usuarios:clave`) lo llaman al cambiar la contraseña.
- Quien se cambia **su propia** contraseña conserva la sesión con la que lo hizo; las demás se cierran. El id de esa sesión viaja en `ctx.sesionId` (`request_id_middleware`).
- `usuario.contrasena_restablecida` lleva además `tokens_revocados` y `tokens_conservados`; la respuesta de `POST /auth/restablecer-contrasena` también.
- Cambiar otro dato del usuario (nombre, correo, roles) no toca tokens ni sesiones. Desactivarlo sigue igual: cierra sus sesiones y sus tokens dejan de valer porque el usuario está inactivo.

**Vencimiento opcional.** Migración `1798191557239_tokens_api_vence_en`: columna `core.tokens_api.vence_en` (null = no vence).

- `POST /tokens` acepta `vence_en` (ISO 8601). Debe estar en el futuro: si no, 422 `vence_en_pasado`. No cambia después de crearlo.
- El guard `tokens` responde 401 `token_vencido` con un token vencido (`TokenVencido`), distinto del genérico `no_autenticado`, para que la integración sepa que debe pedir uno nuevo.
- `vence_en` sale en `TokenApi` (lista, creación y tokens de Iris, Horus y Nodo).
- **Instalaciones existentes:** la migración solo agrega una columna nula. Todos los tokens actuales quedan sin vencimiento y siguen funcionando igual.

**Último uso.** Ya existía como `core.tokens_api.ultimo_uso` (no hacía falta `ultimo_uso_en`): el guard lo actualiza como mucho una vez por minuto, con un `UPDATE` condicionado, y no deja fila en `audit.*`. Se documentó en el esquema y quedó cubierto por una prueba.

**Visible para el usuario.**

- Al restablecer o cambiar la contraseña de alguien, sus integraciones propias con `atk_` (scripts, agentes de IA creados con su usuario) dejan de funcionar y hay que crear tokens nuevos. Texto sugerido en el panel: «Al cambiar la contraseña se cierran las demás sesiones y se revocan los tokens de API de este usuario. Las integraciones de Iris, Horus y Nodo no se ven afectadas».
- La pantalla de tokens puede mostrar «Vence» y «Último uso», y ofrecer el vencimiento al crear. Pedido a A4 (abajo).

**Prueba.** `tests/core/seguridad_tokens.spec.ts` (8 pruebas):

- restablecer por enlace revoca el `atk_`, cierra la sesión, deja el diff por token, la auditoría con el usuario como actor y el evento con los contadores; un token ya revocado conserva su fecha y el de otro usuario sigue valiendo;
- un admin cambia la contraseña de otro: tokens y sesiones de ese usuario mueren, la del admin no;
- cambiar la propia contraseña conserva la sesión actual y cierra la otra;
- cambiar el nombre no toca nada;
- el usuario técnico de Horus conserva su token;
- `vence_en` al crear, 401 `token_vencido` al pasar la fecha, sin `vence_en` no vence;
- `vence_en` en el pasado o mal formado: 422 y no se crea nada;
- `ultimo_uso`: se registra, no se reescribe dentro del minuto, se actualiza después y no audita.

Sin el arreglo fallan cinco; las tres que pasan igual (cambiar el nombre, usuario técnico, último uso) protegen lo que no debe cambiar.

**Pedido a A4 (panel).** En `/usuarios/tokens`: campo opcional «Vence» al crear (fecha futura, `vence_en`); columnas «Vence» y «Último uso» en la lista; estado «Vencido» cuando `vence_en` ya pasó; aviso de los tokens con más de 90 días sin usarse. En el formulario de usuario, junto a la contraseña, el texto de arriba. Tipos ya regenerados en `packages/contracts` (`TokenApi.vence_en`, `ContrasenaRestablecida.tokens_revocados` y `tokens_conservados`). La API siempre los devuelve, pero en el contrato van opcionales para no romper los fixtures del panel (`fixtures/usuarios`, `tvConfig`, `horus`, `iris`, `operacionPm/recuperacion.ts` y `tests/nuxt/iris.test.ts`), que son de A4: conviene agregarles `vence_en: null` y los dos contadores. Cuando estén, se pueden volver obligatorios.

### NUC-4 · Cabeceras de seguridad (baja, mejorado)

**Arreglo.** `app/shared/cabeceras_seguridad.ts` está registrado en `server.use` de `start/kernel.ts`, así que corre también en 404 y en errores. Pone:

- `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer` en todas las respuestas;
- `Cache-Control: no-store` en las peticiones con `Authorization` o con la cookie del panel.

Se aplica con `safeHeader` antes del handler, así que un handler que pone su propio `Cache-Control` lo reemplaza (logo con `ETag`, reportes, archivos de apariencia). No cambia ningún cuerpo ni ningún estado.

Cubre también el pedido de A3 (DINERO-7): las dos cabeceras salen de un solo middleware global y ya no hace falta ponerlas a mano en cada ruta. Las rutas que ya las ponían pueden quitarlas cuando su dueño lo decida; no estorban.

**Prueba.** Grupo «cabeceras (NUC-4)»: `/me` con Bearer lleva las tres cabeceras; un 401 y una ruta inexistente llevan `nosniff`; el logo conserva su `Cache-Control` aunque la petición traiga credenciales. Además se corrieron sin cambios las pruebas que comprueban `Cache-Control`: sorteos, apariencia, anuncios, marca, FEL y conexión de routers.

`X-Frame-Options` y `Content-Security-Policy` globales no se pusieron a propósito. Las únicas respuestas HTML de la API son la pasarela de prueba y los archivos, y alguna podría verse en un `iframe` del portal. Se recomienda revisarlo con A5.

### NUC-5 · `INTERNAL_TOKEN` débil en producción (baja, pendiente)

`start/env.ts` valida `INTERNAL_TOKEN` como `string()`. En producción aceptaría `token-interno-de-desarrollo` (el de `.env.example`) o un valor corto.

El riesgo depende de que `/api/v1/internal/*` sea alcanzable desde fuera. Con ese token, alguien de fuera leería `pass_ppp`, la configuración AAA y los peers WireGuard.

No se corrigió porque exigir 32 caracteres al arrancar podría dejar sin servicio una instalación que hoy funciona con un valor corto.

**Recomendación (A6):**

1. Que el instalador genere el token con `openssl rand -base64 32`.
2. Que la API registre un aviso al arrancar en producción si el valor mide menos de 32 caracteres o es el de ejemplo.
3. En una versión siguiente, que lo rechace.
4. Que el proxy no publique `/api/v1/internal/` hacia Internet.

### NUC-6 · Censura del logger incompleta (baja, pendiente)

`config/logger.ts` no censura `api_password`, `*.api_password` ni `req.headers["x-csrf-token"]`.

Hoy no se encontró ningún `logger.*` que registre esos campos. Las credenciales de router van cifradas y los errores pasan por `error_seguro`. La censura falta como defensa en profundidad.

`config/` no es carpeta de A1, así que queda para su dueño (A6). Basta con agregar esas rutas a `redact.paths`.

### NUC-7 · Secreto RADIUS que FreeRADIUS expande (media, corregido)

Pedido de A2 (RADIUS-4).

**Ruta de ataque.** Un usuario con `routers.crear` o `routers.editar` (el rol `tecnico`, por ejemplo), o un archivo de importación, guardaba un `radius_secret` como `abc${HOME}`, `x$ENV{PATH}` o con un salto de línea. Al escribir `clients.d`, FreeRADIUS expande esas secuencias y rechaza los caracteres de control. En el siguiente reinicio no arranca y **ningún** router de la instalación autentica. Es una caída general provocada con un solo campo. `aaa` ya lo bloquea al escribir `clients.d`; faltaba cortarlo al guardar.

**Código.** `app/network/validators.ts`: `radius_secret` en `POST /routers` y `PUT /routers/:id` solo limitaba el largo.

**Arreglo.**

- `app/network/secreto_radius.ts` (`motivoSecretoRadiusInvalido`) rechaza `${`, `$ENV{` y los caracteres de control (U+0000–U+001F y U+007F).
- Se aplica con una regla VineJS en el alta y la edición: 422 con `rule: secreto_radius` y el motivo en `errors[]`.
- También se aplica en `columnasRouter` (`crear_router.ts`), que usan el alta y la edición. Así cubre la importación y la consola, que no pasan por HTTP.
- Un `$` o unas llaves sueltas (`pa$$w{rd}`) siguen valiendo.
- Se regeneró `packages/contracts`: solo cambia la descripción del campo.

**Prueba.** `tests/network/secreto_radius.spec.ts`:

- seis valores malos dan 422 en el alta y en la edición;
- el secreto guardado y la `version` no cambian;
- un secreto con `$` y llaves sueltas sí se guarda;
- `CrearRouter` llamado sin HTTP lanza `ValidacionFallida`.

Sin el arreglo, las dos pruebas fallan.

## Recomendaciones pendientes

1. **NUC-5 (A6).** Generar `INTERNAL_TOKEN` en el instalador, avisar al arrancar si es débil y no publicar `/internal/` hacia Internet.
2. **NUC-6 (A6).** Agregar `api_password` y `x-csrf-token` a `redact.paths`.
3. **`X-Frame-Options` y CSP (A5).** Decidir las cabeceras de las páginas HTML de la API según se usen o no en un `iframe`.
4. **Pantalla de tokens (A4).** Mostrar `vence_en` y `ultimo_uso`, ofrecer el vencimiento al crear y avisar de los tokens con más de 90 días sin usarse (la API ya lo expone desde NUC-3).
5. **Vigilar en CI.** La prueba estática de NUC-1 queda en la suite. Si se agregan más acciones que reciben el id de un recurso con empresa (por ejemplo `zonas.*` cuando tengan dueño), conviene sumarlas al mismo patrón.

## Pruebas

```bash
DB_DATABASE=argosisp_test_a1 PORT=3401 COLAS_PREFIJO=a1 AAA_REDIS_PREFIJO=a1:aaa:user: \
    node ace test --files tests/core/seguridad_nucleo.spec.ts
```

- `tests/core/seguridad_nucleo.spec.ts`: 7 pruebas. Sin los arreglos fallan las de NUC-1, NUC-2 y NUC-4.
- `tests/network/secreto_radius.spec.ts`: 2 pruebas (NUC-7). Sin el arreglo fallan las dos.
- `tests/core/seguridad_tokens.spec.ts`: 8 pruebas (NUC-3, 2.ª ronda). Sin el arreglo fallan cinco.
- Suites completas `tests/core` y `tests/network`: 1259 pasan y 7 se omiten; ninguna falla.
- Pruebas que ya existían del área tocada (empresas, usuarios, ACL, tokens, sesión del panel, login, recuperación, IPTV y logo): pasan.
