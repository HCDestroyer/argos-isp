# infra/produccion · distribución e instalación (A6)

ArgosIsp como producto instalable (PLAN, "Distribución e instalación"): imágenes compiladas en GHCR, instalador de un comando, actualización con respaldo y reversión, versiones desde Conventional Commits. Runbooks: `docs/runbooks/instalacion.md` y `docs/runbooks/actualizacion.md`.

| Archivo | Qué es |
| --- | --- |
| `docker-compose.produccion.yml` | Compose de producción: solo imágenes publicadas (`${ARGOSISP_REGISTRO}/argosisp-*:${ARGOSISP_VERSION}`), nada publicado salvo el proxy (80/443) y FreeRADIUS (1812/1813 UDP) |
| `.env.example` | Referencia de las variables del `.env` de producción (el real lo genera `instalar.sh`); `nodo-portal.env.example`, la del `.env` de un nodo portal |
| `docker-compose.nodo-portal.yml` | Compose de un nodo portal remoto: solo `portal` y `proxy` (`instalar.sh --rol portal`) |
| `config/` | Init de Postgres sin base de pruebas, Caddyfile de producción (API, panel, portal por HTTPS y `/corte` por HTTP), `Caddyfile.nodo-portal` y `clients.conf` de FreeRADIUS sin el cliente del laboratorio |
| `instalar.sh` | Instalador para Ubuntu/Debian |
| `argosisp` | CLI del servidor: `estado`, `actualizar`, `revertir`, `respaldar`, `levantar`, `reparar-red` (`docs/runbooks/red-compose.md`), `auto`, `radius-clientes`, `nodo-portal`, `almacenamiento`, `logs`, `compose` |
| `systemd/` | Timer de parches automáticos (apagado por defecto) |
| `empaquetar.sh` | Arma `argosisp-<v>.tar.gz` (reproducible) con todo lo anterior + `mods-enabled` y `sites-enabled` de `services/aaa/freeradius` |

Workflows: `.github/workflows/release.yml` (release-please: versión, `CHANGELOG.md`, Release), `.github/workflows/imagenes.yml` (imágenes amd64/arm64, `estable`, paquete en la Release) y el job `distribucion` de `ci.yml` (`infra/ci/probar-distribucion.sh`: instalar → actualizar → reversión automática → revertir, sin publicar). Con lo ya publicado: workflow `E2E final` (`.github/workflows/e2e-final.yml`, a mano) con `infra/ci/e2e-final.sh <versión> [<siguiente>]`: instala la versión de la Release, carga la demo, humo por la API y el portal, actualiza y revierte con los datos comprobados.

Versión instalada en la API: `GET /api/v1/version` (`apps/api/app/monitoreo/version.ts`): `ARGOSISP_VERSION`, `ARGOSISP_COMMIT` y `ARGOSISP_COMPILADA` de la imagen y la sección de esa versión en el `CHANGELOG.md` que la imagen trae.

## Decisiones

- **release-please** para versiones y CHANGELOG: lee Conventional Commits (los que ya usa el repo), deja la versión en una PR revisable antes de publicar (encaja con "una PR se mergea con CI en verde" de CLAUDE.md), secciones del CHANGELOG configurables en español y la Release con las mismas notas. Solo `GITHUB_TOKEN`; no agrega dependencias al workspace. semantic-release publica en cada push sin revisión y necesita plugins de npm; changesets exige un archivo por cambio.
- **Paquete en la Release** además de las imágenes: el compose monta configuración (Postgres, Caddy, FreeRADIUS) que no está en ninguna imagen. Cada versión trae la suya en `versiones/<v>/`, así revertir también vuelve a la configuración anterior. El paquete se sube al final: una versión existe para los servidores solo cuando sus siete imágenes ya están.
- **Respaldo previo sin cifrar** en `respaldos/actualizaciones/`: la reversión automática tiene que poder restaurar sin la clave privada de age (que no debe vivir en el servidor). El servidor ya tiene la base en claro; el respaldo diario sigue cifrado y con copia remota como esté configurado.
- **`backup` sin root** (uid 1000, el de `node` en las otras imágenes): lee y restaura los comprobantes. El servicio `permisos` deja `/comprobantes`, `/backups` y los clientes de FreeRADIUS a nombre de ese uid. En el compose de desarrollo corre como root (`BACKUP_USUARIO`), como antes.
- **Detrás de otro proxy** (Nginx Proxy Manager en 80/443): `ARGOSISP_HTTP_PORT=8080 ARGOSISP_HTTPS_PORT=8443 ARGOSISP_TLS=interno ARGOSISP_PROXIES_CONFIABLES=<IP de NPM>`. Caddy acepta `X-Forwarded-For`/`X-Real-IP` solo de esa lista (`trusted_proxies static`, estricto, de derecha a izquierda) y a la API le pasa solo `{client_ip}`; vacía = como siempre. Runbook: `docs/runbooks/detras-de-proxy.md`; prueba: `infra/ci/probar-detras-de-proxy.sh`.
- **Salud propia en vez de `up --wait`**: compose espera indefinidamente a una dependencia que se reinicia en bucle; `argosisp` vigila los contenedores mientras corre `up` y declara la falla en segundos (unhealthy, salida con error o 3 reinicios).

- **FreeRADIUS propio (`argosisp-freeradius`, `infra/freeradius/Dockerfile`):** la imagen oficial `freeradius/freeradius-server` se publica solo para amd64 (todas sus etiquetas) y no corre en un Raspberry Pi. La nuestra es la misma receta con la que FreeRADIUS arma la oficial (`scripts/docker/dists/ubuntu22` de su release): Ubuntu 22.04, sus `.deb` compilados desde el tarball firmado de 3.2.10 (sha256 fijo), `/etc/freeradius`, el usuario `freerad` y el mismo entrypoint. Rutas, comandos y configuración no cambian. Desarrollo y laboratorio siguen con la oficial. En `imagenes.yml` cada arquitectura se compila en su runner nativo (`ubuntu-24.04` y `ubuntu-24.04-arm`, sin QEMU), igual que las demás imágenes; sin caché sigue siendo la más lenta (timeout de 120 min para esa imagen).

## Raspberry Pi

Las siete imágenes son amd64 y arm64, y el job `distribucion` del CI corre la prueba completa (instalar, actualizar, versión rota que revierte, revertir, `api-portal` y nodo portal) en `ubuntu-24.04-arm`, en paralelo a la de amd64. Lo que hay que saber del equipo (detalle en `docs/runbooks/instalacion.md`, "Raspberry Pi"):

- 64 bits obligatorio: Raspberry Pi OS de 64 bits o Ubuntu Server 24.04 arm64.
- Nunca en la tarjeta SD: SSD NVMe (Pi 5) o USB 3 (Pi 4), de preferencia arrancando desde él. `instalar.sh` avisa si `$DIR` o el directorio de datos de Docker están en un `mmcblk`.
- 8 GB recomendados. Con 4 GB funciona con margen justo: la regla (menos de 3 GB) deja `api-portal` encendido; si falta memoria, `ARGOSISP_API_PORTAL=no`. Con 2 GB se apaga solo.
- UPS y respaldo fuera del equipo.
- Capacidad orientativa: ISP pequeño o mediano.

## API del portal (`api-portal`)

Decisión del PM (19 oct): el tráfico de los clientes (portal y página de corte) no debe frenar la API del panel.

- **Qué es:** un segundo contenedor de la **misma** imagen de la API, con las mismas variables, la misma base y el mismo Redis. Solo atiende HTTP; no corre migraciones (las corre `migrate`), workers, crons ni relay. No duplica datos: es otro proceso sobre la única fuente de verdad. El límite por IP del portal (`PORTAL_LIMITE_PETICIONES`) vive en Redis y lo comparten los dos procesos.
- **Por dónde llega:** el navegador llama a `/api/v1/portal/**` en el host del portal y Nitro lo reenvía (control de origen, `X-Canal: portal`, `X-Forwarded-For`) a `NUXT_API_BASE_INTERNAL` = `api-portal`. En el host de la API, Caddy manda `/api/v1/portal/*` a `api-portal`. El resto, a `api`, como siempre.
- **Interruptor:** `ARGOSISP_API_PORTAL=si|no` en el `.env`. `instalar.sh` escribe `si`, salvo con menos de 3 GB de RAM (`MemTotal` < 2900 MB): `no`, con un aviso. En una instalación anterior sin la variable, `argosisp actualizar` y `levantar` aplican la misma regla y la escriben en el `.env`. Con `si`, `argosisp` activa el perfil `api-portal` del compose y apunta el portal y Caddy a él (`ARGOSISP_API_PORTAL_DESTINO`); con `no`, el contenedor no se levanta (y se quita si estaba) y todo va a `api`. Para cambiarlo: editar el `.env` y `sudo argosisp levantar`. Un `docker compose` a mano sin `argosisp` usa siempre `api`.
- **CLI:** `esperar_sano`, `estado`, `actualizar` y `revertir` lo incluyen cuando está activo; `verificar_version` comprueba `/health` y la versión de `api` y de `api-portal`.
- **Límite por IP:** lo hace la API en Redis (`PORTAL_LIMITE_PETICIONES` por ventana de `PORTAL_LIMITE_VENTANA_S`, compartido por `api` y `api-portal`, antes de validar el cuerpo: un cuerpo inválido también consume el cupo). Caddy no limita, por decisión del PM (24 oct): la imagen oficial `caddy:2.10.0-alpine` no trae rate limit y agregarlo exigiría una octava imagen propia con un módulo externo (`caddy-ratelimit`), que hay que publicar en dos arquitecturas y mantener, para repetir lo que la API ya hace.

## Almacenamiento de archivos (local, MinIO o S3)

Comprobantes, fotos de caja chica y de depósitos, logos, anuncios, sorteos, inventario, libros, importaciones y exportaciones (contrato `.claude/integration/contratos/almacenamiento.md`). Las rutas de la API no cambian con el almacenamiento.

- **Local (por defecto):** volumen `comprobantes` de este servidor. Sirve mientras haya un solo servidor de API.
- **Desde la instalación:** `instalar.sh --almacenamiento minio` (o `ARGOSISP_ALMACENAMIENTO=minio`) deja el MinIO incluido activo desde el primer arranque: no hay archivos que copiar y `migrate` crea el bucket.
- **MinIO incluido:** `sudo argosisp almacenamiento minio`. Escribe en el `.env` `ARGOSISP_MINIO=1`, `ALMACENAMIENTO_S3_ENDPOINT=http://minio:9000`, bucket `argosisp` y credenciales generadas; activa el perfil `minio` del compose (sin puertos publicados, volumen `minio-datos`), y pasa a S3 (abajo).
- **S3 externo** (AWS, Backblaze B2, Wasabi, R2…): poner en el `.env` `ALMACENAMIENTO_S3_ENDPOINT` (vacío = AWS por región), `ALMACENAMIENTO_S3_REGION`, `ALMACENAMIENTO_S3_BUCKET` (ya creado), `ALMACENAMIENTO_S3_PREFIJO` (opcional), `ALMACENAMIENTO_S3_ACCESS_KEY`, `ALMACENAMIENTO_S3_SECRET_KEY` y `ALMACENAMIENTO_S3_FORZAR_RUTA` (`true` salvo que el proveedor pida estilo `bucket.endpoint`), y correr `sudo argosisp almacenamiento s3`. La clave solo va al `.env` (600), nunca a la línea de comandos.
- **Qué hace el cambio:** prepara el bucket (`node ace almacenamiento:preparar`), copia los archivos del volumen al bucket (`almacenamiento:migrar`, idempotente), pone `ALMACENAMIENTO_CONTROLADOR=s3`, levanta y repite la copia para lo que llegó en medio. Si la copia falla o encuentra archivos distintos, no cambia nada. El volumen `comprobantes` queda como copia.
- **Migrar otra vez:** `sudo argosisp almacenamiento migrar [--dry-run] [--verificar]` (no duplica: omite lo que ya está con el mismo tamaño). **Estado:** `sudo argosisp almacenamiento estado`.
- **Arranque:** el servicio `migrate` corre `almacenamiento:preparar` al final: con S3 espera al bucket (60 s) y, si no responde, la API no arranca y `argosisp actualizar` revierte.
- **Respaldos:** con S3, `respaldar.sh` copia el bucket a `respaldos/.archivos-s3` (espejo incremental con rclone) y lo empaqueta en el mismo `.comprobantes.tar.gz`; `argosisp restaurar` lo devuelve al bucket (`restaurar.sh --comprobantes-s3`, solo agrega). Con MinIO incluido, el bucket también vive en este servidor: el respaldo remoto (`BACKUP_RCLONE_DESTINO`) es lo que lo protege de perder el disco.
- **Volver a local:** `sudo argosisp compose run --rm -T --no-deps api node ace.js almacenamiento:migrar --desde=s3 --hacia=local`, después `ALMACENAMIENTO_CONTROLADOR=local` en el `.env` y `sudo argosisp levantar`.

## Nodo portal remoto

El portal (y la página de corte) puede correr en otro VPS. El nodo **solo habla con la API central por HTTPS**: no tiene Postgres, Redis, migraciones ni workers, y no se le abre la base.

- **Crear el token** en el servidor principal: `sudo argosisp nodo-portal crear <nombre>` (se muestra una sola vez), `listar`, `revocar <nombre>`. Llaman a `/api/v1/internal/nodos-portal` desde el contenedor de la API con el token interno.
- **Instalar el nodo:** `instalar.sh --rol portal --central https://api.<dominio> --token <token> --dominio <d> --correo <c>`. La URL central y el token quedan en el `.env` del nodo (600). Sin `--version` instala la del central.
- **Camino de una petición:** navegador → Caddy del nodo → portal (Nitro) → Caddy del nodo (`:8081`, solo red interna) → `https://api.<dominio>` con `X-Argos-Nodo-Token`, la IP real del cliente en `X-Argos-Cliente-Ip` y `X-Argos-Cliente-Proto` (cookie `Secure` del portal) → `api-portal` del central. La API central solo cree esa IP con un token válido; con uno inválido o revocado responde 401 `nodo_portal_invalido` (contrato 1.0.0: `.claude/integration/contratos/nodo-portal.md`, A5). El portal del nodo confía en el `X-Forwarded-Proto` de su Caddy (`NUXT_PORTAL_PROXIES_CONFIABLES` = la red interna), y el Caddy del nodo confía en `X-Forwarded-For` solo en `:8081`. La IP real sale de `{client_ip}` con `trusted_proxies` limitado a la red interna del nodo; en el central, Caddy es el borde y no confía en ningún `X-Forwarded-For` entrante.
- **Actualizar:** primero el servidor principal y después cada nodo (`sudo argosisp actualizar` en el nodo). El nodo actualiza solo su imagen, sigue la versión de `GET /api/v1/version` del central y se niega a quedar más nuevo; `argosisp estado` avisa si no coinciden.
- **Red:** Postgres y Redis nunca se exponen a internet (en el central no publican puertos). Si el portal del nodo debe identificar a los clientes por IP, su tráfico tiene que llegar al nodo sin NAT (por la red del ISP o un túnel WireGuard hacia el MikroTik), igual que hoy al servidor principal. PgBouncer queda como recomendación solo si algún día se agregan procesos de API que se conecten a la base desde fuera del servidor principal; con el nodo por token no hace falta.
- **Variables para crecer:** los destinos del portal y de `api-portal` salen del `.env` (`PORTAL_API_URL_INTERNA`, `API_PORTAL_UPSTREAM`, `API_PORTAL_DB_*`, `API_PORTAL_REDIS_*`; por defecto, los del compose local) y no de nombres fijos.
