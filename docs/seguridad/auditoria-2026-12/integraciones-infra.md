# Auditoría de seguridad 2026-12 · Integraciones e infraestructura (A6)

Pedido del PM del 25 dic 2026: «Audita seguridad, implementa, parchea y estructura» y «Además mejora e implementa». Rama `agente/a6-seguridad`.

**Resultado:** no hay nada crítico ni explotable sin credenciales. Las entradas públicas (webhooks y canjes) están bien firmadas y las salidas solo van por HTTPS y sin redirecciones. Lo más serio es INF-13 (alta, hallado por A2): `aaa` entregaba la contraseña PPPoE a quien llegara a su puerto. Queda cerrado con el código de A2, mezclado en esta rama, y la parte de infraestructura de esta rama. Le siguen dos fallos de alcance multiempresa de severidad media: los respaldos (INF-1, corregido) y la bitácora de red de los equipos (INF-12, corregido en su mayor parte por A2). Además se hicieron tres endurecimientos que no cambian nada para el usuario: cabeceras en el proxy, más campos ocultos en el log y destinos prohibidos en las URLs del panel.

## Alcance

| Área | Qué se revisó |
| --- | --- |
| Webhooks entrantes | Horus (`integraciones/horus/receptor.ts`), Iris (`integraciones/iris/receptor.ts`), Nodo (`integraciones/nodo/firma_entrante.ts`), Telegram (`notify/telegram`), pasarela Recurrente (`billing/pasarelas/recurrente.ts`, solo lectura: es de A3) y los canjes de enlace de Horus e Iris |
| SSRF | URLs que se configuran en el panel: SmartOLT, GenieACS, Nodo, Horus, Iris y SMTP. Telegram usa `TELEGRAM_API_ROOT`, que solo viene del entorno. La URL del router es de A2 (`network/routeros`) y no se tocó |
| Secretos guardados | Cifrado (`shared/cifrado.ts`, AES-256-GCM con `AAA_PPP_KEY`); qué devuelven las vistas de Horus, Iris, Nodo, SmartOLT, ACS y notificaciones; enmascarado en `audit.acciones` (`shared/enmascarar.ts`), en `audit.red` (`equipos/http.ts`) y en el log (`config/logger.ts`) |
| Notify | Plantillas Mustache, correo (nodemailer) y Telegram |
| Infra | `infra/produccion` (compose, `instalar.sh`, `argosisp`, Caddyfile), `infra/backups`, `infra/wireguard` |
| CI | `.github/workflows/*.yml`: disparadores, permisos del `GITHUB_TOKEN`, secretos y entradas interpoladas |

Se descartó lo que no se puede trazar desde una entrada real.

## Hallazgos

| Id | Severidad | Hallazgo | Estado |
| --- | --- | --- | --- |
| INF-1 | Media | Un admin con alcance de una sola empresa puede pedir, descargar y borrar los respaldos de toda la instalación | Corregido |
| INF-2 | Baja | La API y el panel salen sin cabeceras de seguridad (`X-Frame-Options`, `nosniff`, `Referrer-Policy`, HSTS) y con `Server: Caddy` | Mejorado |
| INF-3 | Baja | El log no oculta los campos secretos con nombre en español (`secreto`, `clave`, `contrasena`) ni las cabeceras con credenciales (firma de webhook, token del nodo, Telegram, CSRF; NUC-6 de A1) | Mejorado |
| INF-4 | Baja | Las URLs de integraciones aceptan `https://127.0.0.1`, `https://[::1]`, `localhost` y `169.254.x.x` (SSRF al propio servidor y a los metadatos de la nube) | Mejorado |
| INF-5 | Baja | Si el cuerpo no trae `id`, el id de deduplicación del webhook queda fuera de la firma (Iris y Horus) | Corregido (tercera ronda; firma v2 propuesta) |
| INF-6 | Baja | Una llamada firmada de Nodo se puede repetir dentro de la ventana de 5 min | Corregido con `X-Webhook-Id` (tercera ronda; obligatorio en el próximo contrato) |
| INF-7 | Media | Sin `BACKUP_AGE_RECIPIENTS` y con `BACKUP_RCLONE_DESTINO`, el respaldo sale sin cifrar al almacenamiento remoto | Corregido (segunda ronda) |
| INF-8 | Baja | `/api/v1/internal/*` se puede alcanzar desde internet a través del proxy (lo protege solo `INTERNAL_TOKEN`) | Corregido (con NUC-5 de A1) |
| INF-9 | Baja | Redis no tiene contraseña dentro de la red de compose | Pendiente (decisión del PM) |
| INF-10 | Baja | La suma `.sha256` del paquete se baja del mismo origen que el paquete: comprueba la integridad, no la autoría | Corregido (tercera ronda; falta el par de claves del PM) |
| INF-11 | Baja | `aaa`, `coa` y el agente WireGuard usan el mismo token interno | Corregido (segunda ronda; el compartido vale hasta la próxima versión) |
| INF-12 | Media | `GET /red/eventos` devuelve también las filas `smartolt` y `genieacs` de `audit.red` de todas las empresas | Corregido en parte por A2 (RADIUS-5); queda un resto |
| INF-13 | Alta (de A2) | `aaa` responde en `/aaa/*` sin credencial: quien llegue al puerto 3100 recibe la contraseña PPPoE en claro | Corregido junto con A2 (infra de `AAA_REST_TOKEN`) |
| INF-14 | Baja (PORTAL-8 de A5) | Si `PORTAL_PROXIES_CONFIABLES` se solapa con una red de clientes, un cliente puede suplantar otra IP con `X-Forwarded-For` | Mejorado (aviso en la salud) |
| INF-15 | Baja | Con Docker anterior a 28, un equipo de la LAN que agregue una ruta a la subred de compose llega a `aaa:3100` y `redis:6379` sin pasar por un puerto publicado | Corregido (tercera ronda) |
| INF-16 | Baja | Seis tablas de `inventario` con trigger contra UPDATE y DELETE conservan el GRANT de UPDATE a la aplicación | Corregido (segunda ronda) |
| INF-17 | Baja (NUC-5 de A1) | `INTERNAL_TOKEN` vacío, de ejemplo o corto pasa sin aviso, y `argosisp actualizar` no lo corrige | Mejorado |
| INF-18 | Media (DINERO-5/6 de A3) | ¿Puede la API desactivar los triggers de inmutabilidad o truncar particiones de `audit`? | Verificado: no puede; queda vigilado en CI |

### INF-1 · Respaldos sin control de alcance multiempresa (media, corregido)

- **Ruta de ataque:** el atacante es un usuario del panel con un rol que tiene `respaldos.crear`, `respaldos.descargar` o `respaldos.borrar` (el rol `admin` o uno propio), pero con alcance de una sola empresa (`alcance_global = false`) en una instalación con varias. Con eso:
    - borra con `POST /api/v1/respaldos/:id/borrar` los respaldos manuales de toda la instalación, que también son de las otras empresas;
    - pide respaldos completos con `POST /api/v1/respaldos`;
    - baja con `GET /api/v1/respaldos/:id/descarga` la base entera de todas las empresas. Va cifrada con `age` para los destinatarios del operador, así que sin la clave privada no se puede leer; aun así sale de la instalación.

    Todo esto rompe la regla 13 («el consolidado solo con alcance global»).
- **Dónde:** `apps/api/app/operacion/actions/solicitar_respaldo.ts`, `descargar_respaldo.ts` y `borrar_respaldo.ts`. Ninguna revisaba `ctx.empresasPermitidas`.
- **Arreglo:** `apps/api/app/operacion/respaldos/alcance.ts` (`exigirAccesoTotalRespaldos`) exige alcance global o acceso a todas las empresas activas, el mismo criterio que `empresasDeLaLista(…, 'todas')`. Si no se cumple, responde 403 `empresa_no_permitida`, deja la petición auditada como error y no pide ni borra nada en el agente. Con una sola empresa activa, quien la ve tiene acceso total y nada cambia. La lista (`respaldos.ver`) solo muestra fechas y tamaños y sigue como estaba.
- **Prueba:** `tests/operacion/respaldos.spec.ts`, «seguridad INF-1». Sin el arreglo falla (verificado): el pedido responde 202. Con el arreglo responde 403 en pedir, descargar y borrar, y al dejar una sola empresa activa el mismo usuario descarga con 200.

### INF-2 · Cabeceras de seguridad en el proxy (baja, mejorado)

- **Ruta de ataque:** el atacante consigue un sitio del mismo *site* (por ejemplo, un XSS en otro subdominio del ISP) y enmarca el panel para el *clickjacking*. Desde un sitio de otro dominio la cookie `argos_sesion` (`SameSite=Strict`) no viaja, por eso la severidad es baja. El portal ya traía sus cabeceras (`apps/portal/server/utils/cabecerasSeguridad.ts`); la API y el panel no traían ninguna.
- **Arreglo:** `infra/produccion/config/Caddyfile`, y también `infra/proxy/Caddyfile` (desarrollo y laboratorio), tiene el snippet `(cabeceras_seguridad)`, importado con `DENY` en la API y con `SAMEORIGIN` en el panel. El panel muestra sus PDF con URLs `blob:`, que no dependen de esta cabecera. El snippet pone:
    - `nosniff`;
    - `Referrer-Policy: strict-origin-when-cross-origin`;
    - HSTS de un año (`ARGOSISP_HSTS_MAX_AGE`, 31536000 por defecto; pedido de A4), sin `preload` ni `includeSubDomains`. La API y el panel solo van por HTTPS (su 80 redirige). El portal conserva su `PORTAL_HSTS_MAX_AGE` propio, que empieza en 300;
    - quita la cabecera `Server`.

    Usa `?`, así que solo pone una cabecera si la aplicación no mandó la suya.
- **Prueba:** `infra/proxy/cabeceras.test.mjs` (`node --test`, nuevo paso en CI). Con `CADDY=<binario>` además corre `caddy adapt`. Se probó a mano con Caddy 2.10.0: la API responde `X-Frame-Options: DENY` sin `Server`, y una cabecera que pone la aplicación no se pisa. El paso de CI `probar-detras-de-proxy.sh` levanta el Caddyfile real. **Verificación automática:** el paso nuevo de CI falla si alguien quita el snippet o su `import`.
- **No se hizo:** `Permissions-Policy` y CSP en el panel. Pueden romper funciones futuras, como la cámara para escanear series o los mapas, y se dejan como recomendación.

### INF-3 · Enmascarado en el log (baja, mejorado)

- **Ruta de ataque:** quien lee los logs (soporte con acceso al servidor o un agregador externo de logs) ve un secreto si algún día alguien registra un objeto con `secreto`, `clave` o `webhook_secreto`, o las cabeceras de una petición. Hoy no se encontró ninguna llamada que lo haga; es defensa en profundidad.
- **Arreglo:** `apps/api/config/logger.ts` exporta `RUTAS_OCULTAS_LOG`. Cubre los campos en inglés y en español (`password`, `pass_ppp`, `radius_secret`, `api_password`, `secret`, `secreto`, `webhook_secreto`, `clave`, `contrasena`, `token`, `access_token`, `refresh_token`, `api_key`, `credenciales`, `authorization`, `cookie`) más su variante anidada, y las cabeceras `authorization`, `cookie`, `x-webhook-signature`, `x-argos-nodo-token`, `x-telegram-bot-api-secret-token`, `x-api-key` y `x-csrf-token` (NUC-6) en `req.headers`, `headers` y `*.headers`. El único log que tenía un campo `clave` legítimo (el id de trabajo en `integraciones/nodo/cola.ts`) pasó a llamarse `trabajo`.
- **Prueba:** `tests/monitoreo/log_redaccion.spec.ts` arma un logger con la misma redacción y comprueba que ningún valor de ejemplo sale en claro y que lo que no es secreto se conserva.

### INF-4 · Destinos prohibidos en las URLs del panel (baja, mejorado)

- **Ruta de ataque:** el atacante es un usuario con `acs.configurar`, `smartolt.*`, `horus.configurar`, `iris.*` o el permiso de Nodo, quizá acotado a una empresa. Guarda como URL `https://127.0.0.1:<puerto>` o `https://169.254.169.254` y pulsa «Probar». Argos se conecta a sí mismo o al servicio de metadatos del proveedor de nube. El riesgo ya era bajo:
    - fuera del laboratorio solo se acepta `https://` (`*_PERMITIR_HTTP=false` en producción), y los metadatos de las nubes solo hablan HTTP;
    - no se siguen redirecciones (`redirect: 'error'`, `node:http` sin seguirlas);
    - el error de la prueba recorta el cuerpo a 200 caracteres.

    Aun así, una respuesta 2xx de GenieACS o SmartOLT queda en `audit.red` (hasta 6000 caracteres) y se puede leer con `red.ver`.
- **Arreglo:** `apps/api/app/integraciones/destino_seguro.ts` (`errorDestinoProhibido`) rechaza loopback (`127/8`, `::1`), `0.0.0.0`, `::`, enlace local (`169.254/16`, `fe80::/10`), las IPv4 mapeadas a esas, `fd00:ec2::254`, `100.100.100.200`, `localhost`, `*.localhost` y `metadata.google.internal`. Atrapa también las formas alternativas que `URL` normaliza (`2130706433`, `0x7f.1`). Se aplica en `normalizarUrl` (SmartOLT y GenieACS), `normalizarUrlNodo`, `errorUrl`/`origenHorus` y `normalizarOrigenIris`. Las redes privadas (LAN y VPN) siguen permitidas, y el modo laboratorio de cada integración lo desactiva porque ahí los simulados escuchan en `127.0.0.1`.
- **Prueba:** `tests/integraciones/destino_seguro.spec.ts`. Comprueba las cinco integraciones con 12 destinos prohibidos y 5 permitidos, y el modo laboratorio.
- **Límite:** no resuelve DNS. Un nombre que resuelva a `127.0.0.1` pasa, aunque igual necesita TLS válido para ese nombre en el destino. Ver recomendaciones.

### INF-5 · Id del webhook fuera de la firma (baja, corregido en la tercera ronda)

La firma v1 cubre `timestamp.cuerpo` y no `X-Webhook-Id`. Iris usaba la cabecera como clave de deduplicación (`iris/receptor.ts`) y aceptaba un cuerpo sin `id`; Horus tomaba el `id` del cuerpo y, si faltaba, la cabecera, sin comprobar que coincidieran. Quien capture un webhook (por ejemplo, del log de un proxy de delante) podía repetirlo dentro de los 5 min con otra cabecera y saltarse la deduplicación.

- **Contrato:** los dos vigentes ya mandan el `id` en el cuerpo igual a la cabecera: Iris §6.6 («`X-Webhook-Id` (= `id`)»; el emisor de Iris lo confirma en `mensajeria/webhooks.go`) y `horus.md` §2.4 (`{ "id", "event", … }`; el OpenAPI de Horus dice «`X-Webhook-Id` (= `id`, estable entre reintentos)»). Exigirlo no rompe a ninguno.
- **Arreglo:** `idWebhookFirmado` (`apps/api/app/integraciones/horus/firma.ts`), usado por los dos receptores: el `id` del cuerpo es obligatorio (texto de 1 a 200) e igual a `X-Webhook-Id`. Si falta, 400 `webhook_id_requerido`; si no coincide (o falta la cabecera), 400 `webhook_id_no_coincide`; los dos en `application/problem+json`. Telegram (token secreto) y Recurrente (Svix, que firma su id; es de A3) no usan esta firma.
- **Prueba:** `tests/integraciones/seguridad_webhook_id.spec.ts` (Horus e Iris: sin `id`, con otra cabecera, sin cabecera y el caso bueno). Sin el arreglo fallan las dos (verificado). Siguen pasando `horus_webhooks`, `iris_webhooks`, `iris_soporte_090` y `notify/whatsapp_iris`.
- **Firma v2 (propuesta):** `.claude/integration/contratos/propuesta-firma-v2.md`, `v2=HMAC(id.timestamp.cuerpo)` aceptada junto a v1 durante la transición. No cambia el texto vigente de `iris.md` ni `horus.md` (son espejo; PRs enlazadas que coordina el líder).

### INF-6 · Repetición de llamadas de Nodo (baja, corregido en la tercera ronda)

`firma_entrante.ts` verificaba la firma y la ventana de ±5 min, sin nonce. Las cabeceras `X-Webhook-Id` e `Idempotency-Key` no van firmadas, así que quien capturara una llamada (con el token de Nodo) podía repetirla dentro de la ventana cambiando la clave y volver a ejecutarla.

- **Arreglo** (`apps/api/app/integraciones/nodo/firma_entrante.ts`), solo en POST, PUT, PATCH y DELETE con `X-Webhook-Id` (los GET no cambian nada):
    - el id debe ser ASCII visible de 1 a 200 (400 `webhook_id_invalido`);
    - sin `Idempotency-Key`, el id hace de clave (el contrato §3 las fija iguales): la reserva de `core.idempotency_keys` devuelve la respuesta guardada con `Idempotent-Replayed: true` sin volver a ejecutar, también en un reintento de Nodo con otra hora. Con `Idempotency-Key` propia (`POST /iptv/vincular`) manda esa, como antes;
    - el contenido firmado (método, ruta, timestamp y cuerpo, en SHA-256) se guarda en `integraciones.nodo_webhooks_recibidos` (migración `1798234991312`) con clave única por empresa y la clave efectiva con que llegó. La misma firma con otra clave responde 409 `firma_repetida`. Las filas de más de una hora se borran al insertar: no es un TTL de consistencia, la ventana de la firma es la que decide (CLAUDE.md §5).
    - Sin `X-Webhook-Id` sigue como antes (compatibilidad). `contratos/nodo-iptv.md` §3 dice ahora que el id es recomendado y obligatorio en la próxima versión del contrato.
- **Prueba:** `tests/integraciones/seguridad_nodo_repeticion.spec.ts` (4): mismo id con otra hora no vuelve a ejecutar; la captura repetida con otro id, o con otro id y otra clave, es 409; con clave propia, la captura con otra clave es 409 e id inválido 400; sin id, como antes. Sin el arreglo fallan tres (verificado). Siguen pasando `nodo_conector`, `core/iptv_nodo` y `billing/iptv_estado_cuenta`.
- **Queda:** mientras el id no sea obligatorio, quien quite la cabecera cae en el camino de compatibilidad. La firma v1 tampoco cubre la ruta (el `servicio_id` de `/iptv/abonados/:id/…` va en la URL); la clave única incluye la ruta, pero una captura llevada a otra ruta con el mismo cuerpo no se detecta. Las dos cosas las cierra la firma v2 cuando se acuerde (agregar método y ruta a la cadena firmada es una mejora a discutir en esa propuesta).

### INF-7 · Respaldo remoto sin cifrar (media, corregido en la segunda ronda)

- **Ruta de ataque:** quien lee el almacenamiento remoto (una credencial de S3 filtrada, un bucket mal compartido) se llevaba el `.dump` en claro: clientes, NIT, teléfonos y facturas. Las contraseñas PPPoE no, porque van cifradas con `AAA_PPP_KEY`.
- **Arreglo (decisión del PM: el remoto exige cifrado, sin interruptor para subir en claro):**
    - `respaldar.sh`: con `BACKUP_RCLONE_DESTINO` y sin `BACKUP_AGE_RECIPIENTS` no corre `rclone` (ni la copia ni la retención remota, para no borrar las copias que ya hay allá mientras no llegan nuevas). El respaldo local queda completo y el trabajo termina `listo` con el aviso «Sin clave de cifrado (age): el respaldo no se copió…». Con clave, `copiar_remoto` solo sube el `.dump.age`, el `.tar.gz.age`, sus sumas, los conteos y el `.meta`; un respaldo viejo sin cifrar nunca se sube aunque después haya clave.
    - `agente.mjs`: cada respaldo `solo_local` trae `ubicacion_motivo` (`sin_cifrar` o `copia_pendiente`) y `/salud` trae `remoto_sin_cifrar`.
    - API: columna `core.respaldos.ubicacion_motivo` (migración `1798191665831`), en `GET /respaldos` y en el OpenAPI; `servicio.remoto_sin_cifrar`; el componente `respaldos` de `GET /sistema/salud` queda `degradado` con el aviso y `metricas.remoto: sin_cifrar`.
    - `argosisp clave-respaldos estado|generar|cargar`: `generar` crea el par con `age-keygen` (el del servidor o el de la imagen de backup), muestra la privada **una vez** en la terminal (nunca en el registro ni en un archivo), pide escribir `GUARDADA` y solo entonces agrega la pública a `BACKUP_AGE_RECIPIENTS` y recrea `backup`. `cargar age1…` agrega una pública hecha en otra máquina y rechaza una privada. `levantar`, `actualizar` y `estado` avisan si hay remoto sin clave.
    - `instalar.sh`: `--clave-respaldos age1…` (o `ARGOSISP_BACKUP_AGE_RECIPIENTS`); sin ella, al final pregunta si genera la clave ahora (no con `--si` ni sin terminal) y la nota final lo explica.
- **Instalación existente con remoto y sin clave:** al actualizar deja de subir en claro y avisa en la salud, en el respaldo, en `argosisp estado`, `levantar` y `actualizar`. Los respaldos locales no se tocan y la retención local sigue igual. Las copias en claro que ya están en el remoto quedan allá hasta que la retención las borre (cuando vuelva a haber clave) o el operador las borre a mano; está en `docs/runbooks/respaldos.md`.
- **Visible para el usuario:** el panel ya muestra «Solo local» y el aviso del trabajo; la salud pasa a «degradado» con el texto «Sin clave de cifrado (age): los respaldos no se copian al almacenamiento remoto…». Mostrar `ubicacion_motivo` en la fila del respaldo es de A4 (abajo).
- **Pruebas:** `infra/backups/agente.test.mjs` (3 nuevas: sin clave no corre rclone y el respaldo queda `solo_local`/`sin_cifrar` con aviso; con clave el viejo en claro no sube y nada en claro sale; copia fallida = `copia_pendiente`; salud del agente), `tests/operacion/respaldos.spec.ts` (INF-7: lista, servicio y salud) e `infra/produccion/clave_respaldos.test.mjs` (9). Sin el arreglo fallan las nuevas.

### INF-8 · Endpoints internos alcanzables desde internet (baja, corregido)

- **Ruta de ataque:** el atacante está en internet. El Caddyfile reenviaba todo `DOMINIO_API` a `api:3333`, incluido `/api/v1/internal/*` (datos de `aaa` con `pass_ppp`, peers de WireGuard, estado del corte). Lo único que lo protegía era `INTERNAL_TOKEN`, comparado en tiempo constante (`interno_middleware.ts`). Un token débil o de ejemplo (INF-17) lo dejaba abierto.
- **Arreglo:** en `infra/produccion/config/Caddyfile`, el sitio de la API responde 404 a `/api/v1/internal` y `/api/v1/internal/*` si `client_ip` no está en `ARGOSISP_INTERNO_PERMITIDOS`. La variable va en el `proxy` del compose de producción, vale `127.0.0.1/32` por defecto (nadie de fuera) y está documentada en `.env.example`. Es un `handle` propio, el primero del sitio: un `respond` suelto nunca correría, porque Caddy evalúa los `handle` antes. `aaa`, `coa` y el agente WireGuard siguen llamando a `api:3333` por la red de compose. Un `aaa` en otro servidor (regla 14) se habilita con su IP.
- **Prueba:** `infra/proxy/cabeceras.test.mjs` (en CI) comprueba el matcher, el `handle` y su orden. A mano, con Caddy 2.10.0 y el Caddyfile real (las salidas `api:3333` y `web:3000` apuntando a un servidor local): `/api/v1/internal/aaa/servicio` da 404 con las cabeceras de seguridad y `/api/v1/clientes` da 200.

### INF-17 · `INTERNAL_TOKEN` débil (baja, mejorado; NUC-5 de A1)

- `instalar.sh` ya generaba `AAA_INTERNAL_TOKEN` (48 caracteres), que el compose pasa como `INTERNAL_TOKEN` a la API. Ahora, además:
    - `fijar_token_interno` (`argosisp levantar` y `argosisp actualizar`) lo regenera si falta, si es de ejemplo (`marcador`, `*ejemplo*`, `cambia*`, `changeme`, `token-interno-de-*`) o si tiene menos de 32 caracteres; uno bueno no se toca;
    - la API avisa al arrancar (`app/monitoreo/token_interno.ts`, llamado desde `start/integraciones.ts`) si el token está vacío, es de ejemplo, tiene menos de 32 caracteres o casi no varía. El aviso da el motivo, nunca el valor, y la API no se niega a arrancar.
- **Pruebas:** `tests/monitoreo/token_interno.spec.ts` e `infra/produccion/tokens.test.mjs` (en CI). La segunda corre las funciones reales de `argosisp` con `leer_env` y `fijar_env` simulados: genera y regenera cuando toca, conserva los buenos, `levantar` y `actualizar` las llaman, e `instalar.sh` genera los dos tokens.

### INF-18 · Rol de la aplicación sin poder sobre el libro ni la auditoría (DINERO-5 y DINERO-6 de A3: verificado)

La propuesta de A3 ya está implementada desde la semana 1, así que no hubo que cambiar la instalación ni las migraciones:

- `infra/postgres/usuarios.sh` crea `DB_OWNER_USER`, dueño de la base y de todo lo que crean las migraciones, que solo usa el servicio `migrate`. También crea `DB_APP_USER`, sin permisos propios y miembro de `argosisp_app`, que es el usuario de api, workers, aaa y coa.
- Los dos compose usan `DB_APP_USER` en la API y `DB_OWNER_USER` en `migrate`.
- La migración `crear_rol_app` y las de cada tabla inmutable revocan UPDATE, DELETE y TRUNCATE en `ledger.asientos`, `ledger.movimientos` y el resto del libro sellado, y dejan `audit.*` en solo SELECT e INSERT. La excepción es `audit.outbox`, con UPDATE solo de `publicado_en` e `intentos`.
- Las particiones de `audit` las crea `audit.crear_particiones`, con SECURITY DEFINER y `search_path` fijo. Así su dueño es el de migraciones y heredan solo SELECT e INSERT.
- Como la aplicación no es dueña de nada, no puede `ALTER TABLE … DISABLE TRIGGER`, `DROP` ni `TRUNCATE`. Eso cubre DINERO-6: solo el dueño puede truncar las particiones.

**Verificación automática nueva:** `tests/operacion/roles_base_datos.spec.ts` (Japa, en CI) comprueba que:

1. `argosisp_app` y sus miembros no son dueños de ninguna tabla, función, secuencia ni schema;
2. ninguna tabla de `audit`, particiones incluidas (también una recién creada por la función), concede UPDATE, DELETE ni TRUNCATE;
3. lo que prohíbe un trigger `audit.rechazar_modificacion` tampoco lo concede el GRANT;
4. con `SET ROLE argosisp_app`, `TRUNCATE audit.acciones_default`, `ALTER TABLE ledger.asientos DISABLE TRIGGER USER` y `DROP TABLE audit.red_default` fallan con 42501.

El punto 3 encontró INF-16.

**Lo que queda del pedido (recomendación):** los respaldos (`pg_dump`) usan el superusuario, y `restaurar.sh` restaura con el dueño. Está bien así, pero conviene documentar en `docs/runbooks/respaldos.md` que nunca se restaure con `DB_APP_USER`.

### INF-16 · UPDATE concedido en tablas append-only de inventario (baja, corregido en la segunda ronda)

`inventario.alertas_tecnico`, `avisos_recuperacion`, `cambios_equipo`, `contactos_recuperacion`, `intentos_recuperacion` y `unidades_historial` tienen un trigger `BEFORE DELETE OR UPDATE` → `rechazar_modificacion`, pero el `ALTER DEFAULT PRIVILEGES` de `inventario` le dejaba UPDATE a `argosisp_app`. No era explotable (la aplicación no es dueña y no puede quitar el trigger); era una capa menos.

- **Arreglo:** migración `1798191671384_revocar_update_inventario_append_only` (`REVOKE UPDATE … FROM argosisp_app`, sin hacer nada si el rol no existe) y `PENDIENTES_INF16` fuera de `tests/operacion/roles_base_datos.spec.ts`: ya no hay excepciones.
- **Antes se comprobó** que ningún camino de la API las actualiza: solo hacen INSERT (los `ON CONFLICT … DO NOTHING` de `alertas_tecnico` y `avisos_recuperacion` no piden UPDATE) y SELECT sin `FOR UPDATE` ni `FOR SHARE`, que sí lo pedirían. Las 69 pruebas de `tests/inventario` pasan; como el trigger rechaza cualquier UPDATE para todos los roles, un camino que actualizara ya fallaría ahí.
- **Prueba:** con la migración sin el `REVOKE`, `roles_base_datos.spec.ts` falla con las seis tablas; con ella pasa.
- **Queda (recomendación al dueño de `inventario`):** el `ALTER DEFAULT PRIVILEGES IN SCHEMA inventario` sigue dando UPDATE a cada tabla nueva. Una tabla de solo agregar nueva necesita su `REVOKE UPDATE` en la misma migración; la prueba lo detecta.

### INF-9 · Redis sin contraseña (baja, pendiente)

Redis no se publica en el host (bien), pero dentro de la red de compose cualquier contenedor comprometido (por ejemplo, el portal, que está expuesto a los clientes) puede escribir `aaa:user:*` y autorizar a cualquiera en RADIUS, o leer las colas. **Recomendación:** `requirepass` con `REDIS_PASSWORD` generado por `instalar.sh` y pasado a api, aaa, coa y al agente WireGuard. Toca los servicios de A2, así que queda como decisión del PM y coordinación con A2.

### INF-10 · Autoría del paquete de instalación (baja, corregido en la tercera ronda)

`instalar.sh` verificaba `sha256sum -c` con una suma que baja del mismo release de GitHub, así que detectaba corrupción pero no un release alterado. El `.env` queda en 600 (`instalar.sh` y `fijar_env` en `argosisp`), y `curl | sudo bash` se ejecuta desde stdin, con los hijos sin stdin.

- **Arreglo:**
    - `imagenes.yml` (paso «Paquete de instalación») firma `argosisp-<v>.tar.gz` con minisign y el secreto `ARGOSISP_MINISIGN_KEY` (desde `release.yml` llega con `secrets: inherit`), comprueba la firma con la clave pública de `instalar.sh` antes de subir nada y sube `argosisp-<v>.tar.gz.minisig` a la Release. Sin el secreto publica sin firma y deja un `::warning::`. Si el secreto no corresponde a la clave pública de los scripts, falla sin publicar.
    - `instalar.sh` y `argosisp actualizar` (`verificar_firma_paquete`, la misma función en los dos) verifican, después del `sha256`, la firma con `openssl` (Ed25519, con o sin prehash BLAKE2b-512, y la firma global del comentario de confianza): no hace falta minisign en el servidor. Firma válida, sigue; sin `.minisig` o con la clave aún en el marcador `PENDIENTE-…`, sigue con aviso; con firma que no verifica, se detiene.
    - Procedimiento del par de claves, carga del secreto, orden de la transición y rotación: `docs/seguridad/firma-paquete.md` (y los runbooks de instalación y actualización).
- **Dependencia nueva, solo en CI:** el paquete `minisign` de Ubuntu (apt), para firmar en `imagenes.yml` y para la prueba de compatibilidad en `ci.yml`.
- **Prueba:** `infra/produccion/firma_paquete.test.mjs` (6, en CI con minisign instalado): las dos copias y la clave son idénticas; **con el marcador, una firma cae en «sin firma» y no en «inválida»**; con clave real, firma buena (con y sin prehash) 0 y alterada, de otra clave, con el comentario cambiado o rota 1; una firma hecha por el comando minisign verifica; y los dos scripts siguen con aviso o se detienen. El paso del workflow se probó en local con y sin una clave de prueba.
- **Falta (PM y líder):** generar el par, cargar la privada en el secreto y poner la pública en `CLAVE_FIRMA_PAQUETE` de los dos scripts. Cuando todas las versiones salgan firmadas, conviene exigir la firma (hoy «sin firma» sigue con aviso para no romper la transición).

### INF-11 · Token interno compartido (baja, corregido en la segunda ronda)

`aaa`, `coa` y `wireguard-agente` usaban el mismo `AAA_INTERNAL_TOKEN`, así que comprometer cualquiera de los tres daba acceso a todo `/internal` (las contraseñas PPPoE de `/internal/aaa/*`, los peers de WireGuard y la gestión de nodos portal).

- **Arreglo:**
    - `app/middleware/interno_middleware.ts`: `INTERNAL_TOKEN_AAA`, `INTERNAL_TOKEN_COA` e `INTERNAL_TOKEN_WIREGUARD` abren solo sus rutas (por patrón y método de la ruta): `aaa` → `GET /internal/aaa/servicio` y `POST /internal/aaa/servicios`; `coa` → `GET /internal/aaa/servicio` y `GET /internal/corte/configuracion`; WireGuard → `GET /internal/wireguard/peers` y `POST /internal/wireguard/estado`. En otra ruta, 403. Comparación en tiempo constante. Un token de servicio igual al compartido no cuenta como propio.
    - **Compatibilidad:** `INTERNAL_TOKEN` (el compartido) sigue abriendo todo hasta la próxima versión. En una ruta de servicio deja un aviso en el log (una vez por ruta y proceso), y la API avisa al arrancar qué servicios no tienen token propio (`avisarTokensPorServicio`). La consola (`argosisp nodo-portal`, dentro del contenedor de la API) sigue usando el compartido, que ya no llega a los contenedores de `aaa`, `coa` ni del agente cuando tienen el suyo.
    - Compose (producción y desarrollo): la API recibe los tres; `aaa` y `coa` reciben el suyo en `AAA_INTERNAL_TOKEN` y el agente en `INTERNAL_TOKEN`, con `${INTERNAL_TOKEN_X:-${AAA_INTERNAL_TOKEN}}`: un `.env` sin los nuevos sigue igual que antes. No hubo que tocar el código de `aaa`, `coa` ni del agente.
    - `instalar.sh` genera los tres; `argosisp levantar` y `actualizar` generan el que falte (`fijar_tokens_servicio`) y nunca reemplazan uno existente.
- **Instalación existente:** `argosisp actualizar` genera los tres y recrea api, aaa, coa y el agente con ellos a la vez. Un `aaa` o `coa` en otro servidor (regla 14) sigue con el compartido y funciona, con aviso; para pasarlo a su token, poner `INTERNAL_TOKEN_AAA` del central en el `AAA_INTERNAL_TOKEN` de ese servidor.
- **Próxima versión (pendiente):** que el compartido deje de abrir las rutas de servicio (403) y quede solo para la consola.
- **Pruebas:** `tests/monitoreo/token_interno_servicios.spec.ts` (5: alcance de cada token, compartido con aviso, 401, igual al compartido, aviso al arrancar) y `infra/produccion/tokens.test.mjs` (2 nuevas: generación y compose). Con el middleware anterior fallan.

### INF-12 · `audit.red` de equipos visible entre empresas (media, pendiente para A2)

- **Ruta de ataque:** el atacante es un usuario con `red.ver` y alcance de una sola empresa. Llama a `GET /api/v1/red/eventos` sin `tipo` y recibe también las filas `smartolt` y `genieacs` que escribe `integraciones/equipos/http.ts`, con la respuesta del equipo (hasta 6000 caracteres; las contraseñas van como `***`, pero no las series de las ONU, las MAC, los SSID ni el estado de los clientes de otras empresas).
- **Por qué pasa:** esas filas tienen `router_id` null. `listarEventosRed` (`network/sesiones/eventos_red.ts`) solo filtra por alcance de router y zona y no por empresa, y el validador limita `tipo` a `coa`, `disconnect` y `routeros`, pero sin `tipo` no se filtra nada.
- **Estado:** A2 lo corrigió en `agente/a2-seguridad`, que está mezclada en esta rama: `listarEventosRed` ahora filtra por la empresa del servicio o del router (`network/sesiones/empresa.ts`). **Resto:** las filas sin servicio ni router (la prueba de conexión de una instancia de SmartOLT o del ACS, la sincronización de OLT) las sigue viendo cualquier empresa. Recomendación para A2: guardar `empresa_id` en esas filas de `audit.red`, que `equipos/http.ts` (A6) puede pasar desde la instancia, y filtrar por ella. Para la empresa actual, el arreglo de INF-4 ya impide usar ese canal para leer respuestas del propio servidor o de los metadatos.

### INF-13 · Credencial de FreeRADIUS hacia `aaa` (alta, hallazgo de A2; infra de A6)

- **Ruta de ataque:** quien llega al puerto 3100 de `aaa` (otro contenedor de la red de compose, un equipo con ruta a esa red, ver INF-15, o un `aaa` remoto expuesto) llama a `/aaa/authorize` y recibe la contraseña PPPoE en claro.
- **Arreglo:** A2 hizo que `aaa` exija `Authorization: Bearer <AAA_REST_TOKEN>` y que FreeRADIUS la mande con `$ENV{AAA_REST_TOKEN}` (`agente/a2-seguridad`, SHA eac688e5b). La parte de A6 en esta rama:
    - `AAA_REST_TOKEN` en `aaa` y `freeradius` de `infra/docker-compose.yml` y de `infra/produccion/docker-compose.produccion.yml`, la misma variable en los dos;
    - `infra/produccion/.env.example` e `infra/.env.example` documentan la variable y su formato (32 a 256 caracteres `[A-Za-z0-9_-]`);
    - `instalar.sh` la genera con `openssl rand -hex 32` (64 hex, con respaldo en `/dev/urandom` si no hay `openssl`);
    - `argosisp actualizar` y `argosisp levantar` la generan con `fijar_token_aaa` solo si falta: nunca reemplazan una que ya existe y el `.env` sigue en 600;
    - `infra/ci/freeradius-check.sh` la pasa a `radiusd -XC`.
- **Puerto 3100:** en producción no se publica. En `infra/docker-compose.yml` (desarrollo y laboratorio) se publica solo en `127.0.0.1`. Ningún compose lo deja fuera del host.
- **Decisión de integración:** se mezcló `origin/agente/a2-seguridad` en esta rama (merge, sin rebase), porque el token solo funciona con el código de A2. Si el líder integra primero la PR de A2, la mezcla de esta rama no deja diferencias. El compose usa `${AAA_REST_TOKEN:-}`, así que si falta la variable `aaa` arranca igual que antes (abierto) y no se rompe una actualización a medias; la siguiente `argosisp levantar` o `argosisp actualizar` la genera.
- **Prueba:** `bash -n` y `shellcheck -x` de `instalar.sh` y `argosisp`, sin advertencias nuevas; la generación se probó dentro del heredoc del `.env` (64 hex con `openssl` y sin él); YAML de los dos compose leído con las variables en `aaa` y `freeradius`. En CI corren `docker compose config` con los `.env.example`, `freeradius-check.sh`, `probar-distribucion.sh` (instalación y actualización reales) y las pruebas de A2 (`services/aaa/test/seguridad.test.ts`).
- **No se hizo:**
    - Una red de Docker aparte para `aaa`, `coa` y `freeradius`: `aaa` necesita Redis, Postgres y la API, así que separar la red no aísla Redis, que es lo que importa (INF-9). Se recomienda junto con la contraseña de Redis.
    - La contraseña de Redis. Quien escribe en el stream de eventos puede pedir un CoA, o escribir `aaa:user:*`, que es más grave. Queda como INF-9 porque toca la configuración de Redis de api, aaa, coa, el agente WireGuard y BullMQ a la vez. Pide una PR coordinada con A2 y un `argosisp actualizar` que la genere y reinicie todo.

### INF-14 · Proxies de confianza solapados con redes de clientes (baja, mejorado; PORTAL-8 de A5)

- **Ruta de ataque:** el atacante es un cliente PPPoE. Si su red (`network.redes_ipv4` o un pool IPv6) cae dentro de `PORTAL_PROXIES_CONFIABLES`, que por defecto es la subred de compose (`172.30.0.0/24` y `fd00:a6:30::/64`), y su tráfico llega a la API sin pasar por el proxy, la API cree el `X-Forwarded-For` que mande. Con eso puede hacerse pasar por otra IP en la identificación del portal de corte o en los límites por IP.
- **Arreglo:** `chequeoProxiesConfiables` (`apps/api/app/monitoreo/salud.ts`) agrega el componente `proxies_confiables` (grupo `red`) a `GET /sistema/salud`, solo si `PORTAL_PROXIES_CONFIABLES` está puesta. Queda degradado con las redes que chocan y su router, y dice qué cambiar (`COMPOSE_SUBNET` o la red del router). Ignora las entradas inválidas y las redes de gestión. Se eligió la salud y no `argosisp` porque la salud ya ve la base, cada instancia de la API valida la variable que de verdad usa, y el panel ya la muestra.
- **Prueba:** `tests/monitoreo/proxies_confiables.spec.ts` (5 casos): sin variable no hay componente; una lista sin solape queda ok; un solape IPv4 (red completa o una IP suelta) y uno IPv6 (pool de delegación) salen degradados con la red y el router; `saludSistema` lo incluye.

### INF-15 · Acceso directo a la red de compose desde la LAN (baja, corregido en la tercera ronda)

Con Docker anterior a 28, un host de la misma LAN (o un router comprometido) que agregue una ruta a `COMPOSE_SUBNET_V4` por la IP del servidor llega a los contenedores sin puerto publicado (`aaa:3100`, `redis:6379`), porque Docker deja `ip_forward` encendido. Docker 28 bloquea ese acceso directo. Con WireGuard, el firewall del túnel (`ARGOSISP_WG_FIREWALL=1`) solo deja pasar RADIUS.

- **Arreglo** (`infra/produccion/argosisp`, comando nuevo `argosisp firewall-lan aplicar|quitar|estado`): con Docker < 28, `argosisp levantar`, `argosisp actualizar` e `instalar.sh` (antes de levantar) ponen la cadena `ARGOSISP-LAN`, saltada una sola vez desde `DOCKER-USER`, con el mismo backend de iptables que Docker. Por cada interfaz externa (las de la ruta por defecto v4 y v6, o `ARGOSISP_FIREWALL_INTERFACES` del `.env`; nunca `lo`, puentes de Docker, veth ni WireGuard): `RETURN` con `--ctstate ESTABLISHED,RELATED,DNAT` y `DROP` hacia la subred de compose. Lo publicado (Caddy, corte, RADIUS 1812/1813) entra por DNAT y la vuelta (por ejemplo, la respuesta del CoA a 3799) por ESTABLISHED. Con `COMPOSE_IPV6=true` o `COMPOSE_SUBNET_V6`, la regla espejo va en ip6tables. La cadena se rehace en cada aplicación (sin duplicados) y `argosisp-firewall-lan.service` (After, PartOf y WantedBy de `docker.service`) la vuelve a poner cada vez que arranca Docker. Con Docker ≥ 28 no hace nada. `desinstalar` la quita. Nunca detiene el arranque: si algo falla, avisa.
- **Pruebas:** `infra/produccion/firewall_lan.test.mjs` (6, con iptables de mentira): reglas y salto, idempotencia, IPv6, nodo portal e interfaces del `.env`, nada con Docker 28 y 29, la unidad de systemd y que levantar, actualizar, instalar.sh y desinstalar lo llamen. `infra/ci/probar-firewall-lan.sh` (en CI con `sudo`), con tráfico real en espacios de red aislados y el `argosisp` de verdad: sin la regla la LAN llega a `:3100`; con ella ya no, el puerto publicado por DNAT sigue llegando y una conexión que abre el contenedor hacia la LAN recibe su respuesta; dos aplicaciones dejan una sola regla, y con Docker 28 no se crea nada. Se corrió en local y pasó.
- **No probado:** un servidor real con Docker 27 (iptables de Docker de verdad, reinicio y la unidad de systemd arrancando con `docker.service`). Queda para el laboratorio.
- **Nota:** el `argosisp` que corre `actualizar` es el de la versión instalada. Al actualizar desde una versión anterior a esta, la cadena se pone en el siguiente `argosisp levantar` o `argosisp actualizar`, o a mano con `sudo argosisp firewall-lan aplicar` (`docs/runbooks/red-compose.md`).

### Dependencias actualizadas (pedido de A4, avisos de seguridad)

`nuxt` pasa de 4.6.1 a 4.6.4 en `apps/web` y `apps/portal`, y `vite` (transitiva de `@nuxt/vite-builder`, `^8.3.5`) de 8.3.4 a 8.4.6. Se hizo con `pnpm update nuxt@4.6.4` y `pnpm-lock.yaml` regenerado, sin editarlo a mano. Arrastra las dependencias de nitro y nuxt dentro de sus rangos (`archiver` 8, `glob` 14, `croner` 11…). `vite` 5.4.21 de `apps/docs` (vitepress 1.6.4) no se tocó: pasar a 8 rompe vitepress y el sitio de documentación no se sirve a clientes. Pasaron con las versiones nuevas: Vitest de web y portal (incluido `vitest.servidor.config.ts`), `typecheck`, `lint`, el build de los dos y `pnpm install --frozen-lockfile`.

### Apoyo a DINERO-4 de A3 (pasarela falsa en producción)

Pedido de A3 (`agente/a3-seguridad-2`, mezclada en esta rama): `PASARELA_FALSA_PERMITIR_PRODUCCION` llega al contenedor de la API en los dos compose y está documentada en `infra/.env.example` e `infra/README.md`; sin ella, un laboratorio con la imagen de producción quedaba con la falsa apagada aunque la variable estuviera en su `.env`. `saludSistema` agrega `componenteSaludPasarelaFalsa()` (componente `pasarela_falsa`, `degradado`, solo cuando aplica), con su fila en `contratos/salud.md` §2.2. Prueba: `tests/monitoreo/salud.spec.ts` (con `NODE_ENV=production` y la falsa aparece degradado; fuera de producción no aparece).

## Lo que se revisó y está bien

- **Webhooks entrantes:** Horus, Iris y Nodo usan `verificarFirma` (`horus/firma.ts`): HMAC-SHA256 comparado con `timingSafeEqual`, ventana de ±5 min, rotación con varias firmas, 401 sin firma o con timestamp viejo y 503 con el conector apagado. Horus e Iris deduplican por id. Telegram compara `X-Telegram-Bot-Api-Secret-Token` en tiempo constante. Recurrente usa Svix con `timingSafeEqual` y ventana de 5 min.
- **Canjes:** el código de enlace es de 32 bytes aleatorios, se guarda solo su SHA-256, vence a los 15 min y es de un solo uso. El botón de Iris usa PKCE.
- **Salidas:** solo `https://` en producción, sin credenciales en la URL, sin consulta ni fragmento, sin redirecciones y con timeout. El error se pasa por `mensajeErrorSeguro`.
- **Secretos en reposo:** los de Horus, Iris, Nodo, SmartOLT, ACS, SMTP y Telegram se guardan cifrados con AES-256-GCM. Las vistas devuelven `***`, `audit.acciones` enmascara por nombre de campo y `audit.red` limpia el cuerpo y no guarda cabeceras.
- **Notify:** todo el texto es plano. El correo va por `text:`, nodemailer codifica el asunto y `conNombre` quita CR, LF, comillas y `<>` del remitente. Telegram va sin `parse_mode`. No se encontró inyección de cabeceras ni de marcado.
- **Infra:** Postgres y Redis no se publican. Los únicos puertos abiertos son 80, 443, el del corte, 1812/1813 UDP (con `RADIUS_BIND_IP`) y el de WireGuard. Los contenedores de Node no corren como root, salvo el de permisos de un solo uso. La clave privada de WireGuard queda en 600 con `umask 077`. Los respaldos tienen la carpeta en `o=`. La descarga exige `respaldos.descargar` y `age`, y queda auditada con IP.
- **CI:** no hay `pull_request_target`. Los permisos son `contents: read` en CI, y escritura solo en los workflows de publicación, que se disparan por push a `main`, tag o a mano. Las entradas de `workflow_dispatch` pasan por `env:` y se validan antes de usarlas.

## Pendiente para otros agentes

- **A2 (`network/routeros`):** aplicar `errorDestinoProhibido` a la URL de la API REST del router en modo no laboratorio. Ahí se permite `http://` en la LAN, así que el riesgo de SSRF hacia `127.0.0.1`/`169.254.x.x` es mayor que en las integraciones. También coordinar INF-9 (contraseña de Redis en `aaa` y `coa`).
- **A3 (`billing/pasarelas`):** nada que corregir; verificado.
- **A2 (`network/sesiones/eventos_red.ts`, `GET /red/eventos`):** el resto de INF-12 (columna `empresa_id` en `audit.red` para las filas de equipos sin servicio).
- **A2 (`services/aaa`, `services/coa`):** INF-9 (contraseña de Redis). INF-15 quedó cerrado en el host (tercera ronda); una red de Docker aparte para `aaa` sigue siendo opcional.
- **Dueño de `inventario`:** INF-16 quedó corregido; una tabla de solo agregar nueva necesita su `REVOKE UPDATE` en la misma migración.
- **A4 (panel, respaldos):** para que `typecheck` pase se agregó `ubicacion_motivo` y `remoto_sin_cifrar` a los fixtures `apps/web/fixtures/respaldos/datos.ts` y `rutas.ts` (solo los campos nuevos, con los valores que da la API). Falta mostrar `ubicacion_motivo` en la fila del respaldo («Solo local · sin cifrar: falta la clave» o «copia pendiente») y `servicio.remoto_sin_cifrar` como aviso arriba de la lista, con el comando `argosisp clave-respaldos generar`. Los campos ya están en `packages/contracts`.
- **A2 (`services/aaa`, `services/coa`, `infra/wireguard`):** nada que cambiar en el código por INF-11; en los README conviene decir que `AAA_INTERNAL_TOKEN` es ahora el token propio del servicio (`INTERNAL_TOKEN_AAA`/`_COA` del central).
- **A5 (portal):** si quiere el aviso de INF-14 también en la pantalla de diagnóstico del corte, puede leer el componente `proxies_confiables` de `GET /sistema/salud`.

## Pruebas

| Prueba | Resultado |
| --- | --- |
| `tests/operacion/respaldos.spec.ts` (15, con la nueva INF-1) | Pasa. Sin el arreglo, INF-1 falla |
| `tests/monitoreo/log_redaccion.spec.ts` (2) | Pasa |
| `tests/integraciones/destino_seguro.spec.ts` (3) | Pasa |
| `node --test infra/proxy/cabeceras.test.mjs` (4, con `CADDY`) | Pasa. Con el Caddyfile anterior fallan las de cabeceras |
| `tests/monitoreo/proxies_confiables.spec.ts` (5) | Pasa |
| `tests/monitoreo/token_interno.spec.ts` (2) | Pasa |
| `tests/operacion/roles_base_datos.spec.ts` (4) | Pasa |
| `node --test infra/produccion/tokens.test.mjs` (4) | Pasa |
| `services/aaa` (`pnpm test`, con el código de A2 mezclado) | 124 pasan, 1 se omite |
| Segunda ronda: `node --test infra/backups/agente.test.mjs` (13) | Pasa. Sin el arreglo fallan las 3 de INF-7 |
| Segunda ronda: `node --test infra/produccion/clave_respaldos.test.mjs infra/produccion/tokens.test.mjs` (15) | Pasa |
| Segunda ronda: `tests/operacion/respaldos.spec.ts`, `roles_base_datos.spec.ts`, `tests/monitoreo/salud.spec.ts` | Pasa. Sin la migración de INF-16 falla la de roles con las seis tablas |
| Segunda ronda: `tests/inventario` (69) | Pasa con la migración de INF-16 |
| Segunda ronda: `tests/monitoreo/token_interno_servicios.spec.ts` (5) y `token_interno.spec.ts` (2) | Pasa |
| `shellcheck -x` de `instalar.sh` y `argosisp` | Sin advertencias nuevas (las 3 de antes siguen) |
| Regresión de `tests/integraciones`, `notify`, `operacion`, `monitoreo` y las de Iris y Nodo en `core` | Ver la entrega |
