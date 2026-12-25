# Auditoría de seguridad 2026-12 · Integraciones e infraestructura (A6)

Pedido del PM del 25 dic 2026: «Audita seguridad, implementa, parchea y estructura» y «Además mejora e implementa». Rama `agente/a6-seguridad`.

**Resultado:** no hay nada crítico ni explotable sin credenciales. Las entradas públicas (webhooks y canjes) están bien firmadas y las salidas solo van por HTTPS y sin redirecciones. Lo más serio son dos fallos de alcance multiempresa de severidad media: los respaldos (INF-1, corregido) y la bitácora de red de los equipos (INF-12, pendiente para A2, que es el dueño de esa carpeta). Además se hicieron tres endurecimientos que no cambian nada para el usuario: cabeceras en el proxy, más campos ocultos en el log y destinos prohibidos en las URLs del panel.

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
| INF-3 | Baja | El log no oculta los campos secretos con nombre en español (`secreto`, `clave`, `contrasena`) ni las cabeceras con credenciales (firma de webhook, token del nodo, Telegram) | Mejorado |
| INF-4 | Baja | Las URLs de integraciones aceptan `https://127.0.0.1`, `https://[::1]`, `localhost` y `169.254.x.x` (SSRF al propio servidor y a los metadatos de la nube) | Mejorado |
| INF-5 | Baja | Si el cuerpo no trae `id`, el id de deduplicación del webhook queda fuera de la firma (Iris y Horus) | Pendiente (contrato) |
| INF-6 | Baja | Una llamada firmada de Nodo se puede repetir dentro de la ventana de 5 min | Pendiente (contrato) |
| INF-7 | Media | Sin `BACKUP_AGE_RECIPIENTS` y con `BACKUP_RCLONE_DESTINO`, el respaldo sale sin cifrar al almacenamiento remoto | Pendiente (decisión del PM) |
| INF-8 | Baja | `/api/v1/internal/*` se puede alcanzar desde internet a través del proxy (lo protege solo `INTERNAL_TOKEN`) | Pendiente (decisión del PM) |
| INF-9 | Baja | Redis no tiene contraseña dentro de la red de compose | Pendiente (decisión del PM) |
| INF-10 | Baja | La suma `.sha256` del paquete se baja del mismo origen que el paquete: comprueba la integridad, no la autoría | Aceptado (recomendación) |
| INF-11 | Baja | `aaa`, `coa` y el agente WireGuard usan el mismo token interno | Pendiente (diseño) |
| INF-12 | Media | `GET /red/eventos` devuelve también las filas `smartolt` y `genieacs` de `audit.red` de todas las empresas | Pendiente (A2) |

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
- **Arreglo:** `infra/produccion/config/Caddyfile` tiene el snippet `(cabeceras_seguridad)`, importado con `DENY` en la API y con `SAMEORIGIN` en el panel. El panel muestra sus PDF con URLs `blob:`, que no dependen de esta cabecera. El snippet pone:
    - `nosniff`;
    - `Referrer-Policy: strict-origin-when-cross-origin`;
    - HSTS con el mismo `PORTAL_HSTS_MAX_AGE` del portal (300 al instalar);
    - quita la cabecera `Server`.

    Usa `?`, así que solo pone una cabecera si la aplicación no mandó la suya.
- **Prueba:** `infra/proxy/cabeceras.test.mjs` (`node --test`, nuevo paso en CI). Con `CADDY=<binario>` además corre `caddy adapt`. Se probó a mano con Caddy 2.10.0: la API responde `X-Frame-Options: DENY` sin `Server`, y una cabecera que pone la aplicación no se pisa. El paso de CI `probar-detras-de-proxy.sh` levanta el Caddyfile real. **Verificación automática:** el paso nuevo de CI falla si alguien quita el snippet o su `import`.
- **No se hizo:** `Permissions-Policy` y CSP en el panel. Pueden romper funciones futuras, como la cámara para escanear series o los mapas, y se dejan como recomendación.

### INF-3 · Enmascarado en el log (baja, mejorado)

- **Ruta de ataque:** quien lee los logs (soporte con acceso al servidor o un agregador externo de logs) ve un secreto si algún día alguien registra un objeto con `secreto`, `clave` o `webhook_secreto`, o las cabeceras de una petición. Hoy no se encontró ninguna llamada que lo haga; es defensa en profundidad.
- **Arreglo:** `apps/api/config/logger.ts` exporta `RUTAS_OCULTAS_LOG`. Cubre los campos en inglés y en español (`password`, `pass_ppp`, `radius_secret`, `api_password`, `secret`, `secreto`, `webhook_secreto`, `clave`, `contrasena`, `token`, `access_token`, `refresh_token`, `api_key`, `credenciales`, `authorization`, `cookie`) más su variante anidada, y las cabeceras `authorization`, `cookie`, `x-webhook-signature`, `x-argos-nodo-token`, `x-telegram-bot-api-secret-token` y `x-api-key` en `req.headers`, `headers` y `*.headers`. El único log que tenía un campo `clave` legítimo (el id de trabajo en `integraciones/nodo/cola.ts`) pasó a llamarse `trabajo`.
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

### INF-5 · Id del webhook fuera de la firma (baja, pendiente)

La firma v1 cubre `timestamp.cuerpo` y no `X-Webhook-Id`. Iris usa la cabecera como clave de deduplicación (`iris/receptor.ts`): si el cuerpo trae `id` y no coincide con la cabecera, responde 400, así que con la forma del contrato 0.6.1 no hay hueco. Si un emisor manda el cuerpo sin `id`, quien capture un webhook (por ejemplo, de un log de un proxy de delante) puede repetirlo dentro de los 5 min con otra cabecera y saltarse la deduplicación. En Horus manda el `id` del cuerpo. **Recomendación:** exigir el `id` en el cuerpo en una versión del contrato, o firmar `id.timestamp.cuerpo` (v2). Es un cambio de contrato con Iris y Horus, así que no se implementó.

### INF-6 · Repetición de llamadas de Nodo (baja, pendiente)

`firma_entrante.ts` verifica la firma y la ventana de ±5 min, pero no lleva un nonce. Repetir una llamada exige además el token de sesión de Nodo y la `Idempotency-Key` de la ruta, que devuelve la misma respuesta. **Recomendación:** en el contrato `nodo-iptv.md`, firmar con un `X-Webhook-Id` y guardarlo 10 min en Redis.

### INF-7 · Respaldo remoto sin cifrar (media, pendiente: decisión del PM)

`infra/backups/respaldar.sh`: `BACKUP_AGE_RECIPIENTS` vacío significa sin cifrar (`instalar.sh` lo deja vacío). Si además se configura `BACKUP_RCLONE_DESTINO`, `copiar_remoto` sube el `.dump` en claro (clientes, NIT, teléfonos, facturas) a S3 u otro remoto. Las contraseñas PPPoE no se leen sin la `AAA_PPP_KEY`, pero los datos personales sí. La descarga desde el panel ya exige cifrado. **Recomendación:** que `respaldar.sh` no copie al remoto sin destinatarios `age`, salvo con `BACKUP_REMOTO_SIN_CIFRAR=1`, y que el panel muestre un aviso. No se implementó porque las instalaciones que hoy copian sin cifrar dejarían de copiar.

### INF-8 · Endpoints internos alcanzables desde internet (baja, pendiente)

El Caddyfile reenvía todo `DOMINIO_API` a `api:3333`, incluido `/api/v1/internal/*`. Lo protege `INTERNAL_TOKEN`, que se compara en tiempo constante (`interno_middleware.ts`), y que genera el instalador. **Recomendación:** responder 404 en Caddy a `/api/v1/internal/*` que llegue desde fuera, con una variable para habilitarlo cuando haya un nodo `aaa` remoto (regla 14). Necesita una decisión del PM sobre cómo llega el `aaa` remoto.

### INF-9 · Redis sin contraseña (baja, pendiente)

Redis no se publica en el host (bien), pero dentro de la red de compose cualquier contenedor comprometido (por ejemplo, el portal, que está expuesto a los clientes) puede escribir `aaa:user:*` y autorizar a cualquiera en RADIUS, o leer las colas. **Recomendación:** `requirepass` con `REDIS_PASSWORD` generado por `instalar.sh` y pasado a api, aaa, coa y al agente WireGuard. Toca los servicios de A2, así que queda como decisión del PM y coordinación con A2.

### INF-10 · Autoría del paquete de instalación (baja, aceptado)

`instalar.sh` verifica `sha256sum -c` con una suma que baja del mismo release de GitHub, así que detecta corrupción pero no un release alterado. El `.env` queda en 600 (`instalar.sh` y `fijar_env` en `argosisp`), y `curl | sudo bash` se ejecuta desde stdin, con los hijos sin stdin. **Recomendación:** firmar el paquete con `cosign` o `minisign` en `imagenes.yml` y verificar la firma con una clave pública fija en `instalar.sh`.

### INF-11 · Token interno compartido (baja, pendiente)

`aaa`, `coa` y `wireguard-agente` usan el mismo `AAA_INTERNAL_TOKEN`, así que comprometer cualquiera de los tres da acceso a todo `/internal`. **Recomendación:** un token por servicio, cada uno limitado a sus rutas.

### INF-12 · `audit.red` de equipos visible entre empresas (media, pendiente para A2)

- **Ruta de ataque:** el atacante es un usuario con `red.ver` y alcance de una sola empresa. Llama a `GET /api/v1/red/eventos` sin `tipo` y recibe también las filas `smartolt` y `genieacs` que escribe `integraciones/equipos/http.ts`, con la respuesta del equipo (hasta 6000 caracteres; las contraseñas van como `***`, pero no las series de las ONU, las MAC, los SSID ni el estado de los clientes de otras empresas).
- **Por qué pasa:** esas filas tienen `router_id` null. `listarEventosRed` (`network/sesiones/eventos_red.ts`) solo filtra por alcance de router y zona y no por empresa, y el validador limita `tipo` a `coa`, `disconnect` y `routeros`, pero sin `tipo` no se filtra nada.
- **Arreglo recomendado (A2, carpeta `network`):** limitar la consulta a los tipos de `TIPOS_EVENTO_RED`, o filtrar por la empresa del servicio o del router con `empresasDeLaLista`. No se tocó porque es de A2. Para la empresa actual, el arreglo de INF-4 ya impide usar ese canal para leer respuestas del propio servidor o de los metadatos.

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
- **A2 (`network/sesiones/eventos_red.ts`, `GET /red/eventos`):** INF-12.

## Pruebas

| Prueba | Resultado |
| --- | --- |
| `tests/operacion/respaldos.spec.ts` (15, con la nueva INF-1) | Pasa. Sin el arreglo, INF-1 falla |
| `tests/monitoreo/log_redaccion.spec.ts` (2) | Pasa |
| `tests/integraciones/destino_seguro.spec.ts` (3) | Pasa |
| `node --test infra/proxy/cabeceras.test.mjs` (3, con `CADDY`) | Pasa. Con el Caddyfile anterior falla en 2 |
| Regresión de `tests/integraciones`, `notify`, `operacion`, `monitoreo` y las de Iris y Nodo en `core` | Ver la entrega |
