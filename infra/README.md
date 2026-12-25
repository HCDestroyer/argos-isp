# infra

| Ruta                     | Qué es                                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`     | Stack completo: postgres, redis, mailpit, migrate, api, procesos de fondo (relay, billing-worker, fiscal-worker, sesiones-worker, routeros-worker, worker), web, portal y, con el perfil `lab`, freeradius, aaa y coa |
| `.env.example`           | Variables del compose; cópialo a `infra/.env`                                                                                                                                         |
| `produccion/`            | Distribución: compose de producción (solo imágenes de GHCR), `instalar.sh`, CLI `argosisp` (actualizar y revertir), empaquetado de cada versión. `produccion/README.md`, `docs/runbooks/instalacion.md` y `actualizacion.md` |
| `mikrotik/`              | `lab.rsc` y su README: RouterOS del laboratorio (PPPoE, RADIUS, corte IPv4/IPv6, WireGuard)                                                                                           |
| `docker/daemon.lab.json` | Configuración del daemon de Docker para el servidor del laboratorio (IP real del cliente por IPv6)                                                                                    |
| `ci/`                    | Verificaciones de CI de infraestructura (FreeRADIUS)                                                                                                                                  |
| `postgres/`              | Inicialización de Postgres: base de pruebas (`init.sql`) y usuarios dueño y aplicación (`usuarios.sh`)                                                                                |
| `backups/`               | Servicio `backup`: `pg_dump` y tar de comprobantes diarios con retención, cifrado (age) y copia remota (rclone) opcionales; `restaurar.sh` verificado por conteo de filas y de archivos (ver "Respaldos") |

```sh
cp infra/.env.example infra/.env        # completa los secretos
docker compose -f infra/docker-compose.yml up -d
```

## Operación de demostración (dev y laboratorio)

`pnpm demo:datos` carga 8 clientes por la API; `pnpm demo:operacion` arma una operación grande (2 500 clientes, ~2 800 servicios, 12 routers, 6 meses de facturación, cobros, cajas y cortes) por las acciones de dominio, en proceso (`node ace`). Detalle, fases y excepciones en `apps/api/app/operacion/README.md`.

La imagen de la API corre con `NODE_ENV=production` y el comando se niega ahí: se carga **desde el checkout** contra el Postgres del compose, que escucha en `127.0.0.1:${DB_PORT_HOST:-5432}`.

```sh
docker compose -f infra/docker-compose.yml up -d postgres redis mailpit migrate   # base migrada y con seed
docker compose -f infra/docker-compose.yml stop relay billing-worker worker       # sin workers mientras carga
# apps/api/.env: DB_HOST=127.0.0.1, DB_USER/DB_PASSWORD del dueño (DB_OWNER_USER) o el superusuario, DB_DATABASE=argosisp
pnpm demo:operacion --resumen /tmp/demo-resumen.json                             # ~15 min en una máquina de desarrollo
docker compose -f infra/docker-compose.yml up -d                                 # todo arriba
```

- Base vacía (recién migrada): con clientes se niega salvo `--forzar`. Si se corta, `pnpm demo:operacion --reanudar` sigue desde el último día terminado.
- Más chico para probar pantallas: `--clientes 300`; multiempresa: `--empresas 2`.
- El outbox queda con los eventos de los 6 meses sin publicar: al levantar el relay, notify manda un correo a mailpit por cada factura y pago, y coa y routeros intentan llegar a los routers de la demo (`10.255.x.1`, inexistentes) y registran el fallo. En el laboratorio, revisa que ningún router real use esas direcciones.
- Usuarios creados: cajeros `<nombre>@demo.ejemplo.gt` y tesorería `tesoreria.principal@demo.ejemplo.gt`, contraseña `demo-operacion-2026` (solo para demostración; cámbiala o desactívalos si la base sale de tu máquina).

## Postgres: usuarios

| Usuario                                                | Lo usa                                                               | Permisos                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `argosisp` (`POSTGRES_USER`, contraseña `DB_PASSWORD`) | Administración y base de pruebas `argosisp_test`                     | Superusuario. Ninguna app del compose lo usa                                                                                                                                                                                                                                        |
| `DB_OWNER_USER` (`argosisp_owner`)                     | `migrate` (migraciones y seed)                                       | Dueño de la base `argosisp` y de schemas, tablas, funciones y secuencias. Sin superusuario ni `CREATEROLE`                                                                                                                                                                          |
| `DB_APP_USER` (`argosisp_api`)                         | `api`, `relay`, `billing-worker`, `fiscal-worker`, `sesiones-worker`, `routeros-worker`, `worker`, `coa` | Solo los del rol `argosisp_app` (migración `crear_rol_app`): DML en `core`, `network`, `billing`, `ledger`, `fiscal` y `notify`; en `ledger.asientos`, `ledger.movimientos` y `audit.*` solo `SELECT` e `INSERT` (en `audit.outbox`, además `UPDATE` de `publicado_en` e `intentos`); sin DDL |

- `postgres/usuarios.sh` los crea al iniciar un volumen nuevo (después de `init.sql`), junto con el rol `argosisp_app`, y deja la base a nombre del dueño. Es idempotente: vuelve a correrlo para cambiar contraseñas.

    ```sh
    docker compose -f infra/docker-compose.yml exec postgres /docker-entrypoint-initdb.d/20-usuarios.sh
    ```

- Las migraciones dan los permisos a `argosisp_app` sobre lo que crean (`ALTER DEFAULT PRIVILEGES` del dueño). Como `audit.crear_particiones` es `SECURITY DEFINER`, el cron de particiones funciona con el usuario de la aplicación.
- **Volumen anterior a este cambio.** Las tablas son del superusuario y los usuarios nuevos no existen. Recrea el volumen (`docker compose -f infra/docker-compose.yml down -v` y `up -d`) y vuelve a cargar los datos de prueba con `pnpm demo:datos`. Todavía no hay servidores con datos reales; la importación de semana 3 ya parte de un volumen con estos usuarios.
- En producción cambia las tres contraseñas en `infra/.env` (`openssl rand -hex 24`).
- Verificado con el compose (`postgres` en un volumen nuevo): `usuarios.sh` crea los usuarios, `migrate` corre como dueño, y la API como `argosisp_api` carga `pnpm demo:datos` y el cron de particiones; `argosisp_api` recibe `permission denied` en `UPDATE audit.acciones` y en `CREATE TABLE`.

## Procesos de fondo

Estos servicios corren con la imagen de api (`argosisp/api`), sin puerto HTTP, cada uno con un solo comando de ace. Comparten el entorno de la API (`x-api-env`) y arrancan después de `migrate` (migraciones terminadas) con Postgres y Redis sanos.

| Servicio          | Comando                    | Dueño | Qué hace                                                                                                                                                                                                                                                                             |
| ----------------- | -------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `relay`           | `node ace eventos:relay`   | A1    | Lee `audit.outbox` sin publicar y lo publica al stream de Redis `argos:eventos`; marca `publicado_en`. Una sola instancia activa (lock en Redis). Contrato en `.claude/integration/contratos/eventos.md`                                                                             |
| `billing-worker`  | `node ace billing:worker`  | A3    | Consumidor del grupo `billing` (`pago.registrado`, `servicio.creado`) y crons de facturación: generar facturas por periodo, vencerlas y evaluar el corte                                                                                                                             |
| `fiscal-worker`   | `node ace fiscal:worker`   | A3    | FEL (contrato de localización fiscal §8.3): cola `fel-cron` cada minuto con lock; pide la certificación de los avisos de cobro cubiertos, envía los DTE pendientes, reintenta los de error temporal (1, 5, 15, 60 min y luego cada hora) y envía las anulaciones. Necesita HTTPS saliente hacia el certificador. Sin variables nuevas (credenciales en `fiscal.fel_credenciales`, cifradas con `AAA_PPP_KEY`; XML y PDF en Postgres). Una réplica (`deploy.replicas: 1`; el lock evita dobles) |
| `sesiones-worker` | `node ace sesiones:worker` | A2    | Procesa la cola de accounting que llena `aaa` (Start, Interim-Update, Stop): escribe `network.sesiones` y emite `sesion.iniciada` / `sesion.terminada`                                                                                                                               |
| `routeros-worker` | `node ace routeros:worker` | A2    | Servicios sin PPPoE por la API REST de RouterOS: consume el grupo `routeros` del bus, corre los crons del reconciliador (cola `routeros-cron`: `recuperar` cada 30 s, `reconciliar` cada 15 min) y completa el prefijo delegado de las sesiones en modo `radius_pool` (cola `routeros-prefijos`). Una réplica (`deploy.replicas: 1`; los crons llevan lock). Debe alcanzar `www-ssl` de los routers. Variables `ROUTEROS_*` en `infra/.env.example` |
| `aaa-vigia`       | `node ace aaa:vigilar`     | A2    | Perfil lab. Sondea `/health` de los nodos `aaa` (`AAA_SALUD_NODOS`) y emite `aaa.caido` / `aaa.recuperado` |
| `worker`          | `node ace notify:worker`   | A6    | Consumidor del grupo `notify`, cola de envíos (correo, Telegram), cron de recordatorios de pago, cron mensual de particiones de `audit`, alertas internas al chat del equipo y vigilancia de los crons de billing (ver `apps/api/app/notify/README.md`). Depende además de `mailpit` |

- **Healthcheck por proceso vivo.** El contenedor ejecuta el comando con `exec`, así que el PID 1 es el propio proceso de ace; el healthcheck comprueba que `/proc/1/cmdline` sigue siendo ese comando. La imagen trae un `HEALTHCHECK` HTTP de la API que en estos procesos no aplica y se reemplaza.
- **Varias réplicas.** Los crons de BullMQ y el relay toman lock, así que escalar (`docker compose up -d --scale billing-worker=2`) no duplica trabajo; los consumidores de streams reparten mensajes dentro de su grupo.
- **Reinicio.** `docker compose restart relay billing-worker fiscal-worker sesiones-worker routeros-worker worker`. Un evento que se estaba procesando sin `XACK` se reintenta (entrega al menos una vez; los consumidores son idempotentes).
- **Logs.** `docker compose logs -f relay` (JSON de pino).

## Portal: IP real del cliente

La página de corte identifica al cliente por su IP de origen (`GET /api/v1/portal/quien-soy`). La cadena es:

```
cliente suspendido ──dst-nat TCP/80 (MikroTik)──▶ PORTAL_BIND_IP:PORTAL_CORTE_PORT_HOST ──▶ portal:3001
portal (Nitro) ──/api/v1/portal/** + X-Forwarded-For──▶ api:3333
```

- El MikroTik conserva la IP de origen al hacer dst-nat.
- El portal agrega la IP de su socket al final de `X-Forwarded-For`. La API acepta esa cabecera (`PORTAL_CABECERA_IP=x-forwarded-for`) solo si la conexión viene de `PORTAL_PROXIES_CONFIABLES`, que por defecto es la subred fija de la red de compose (`COMPOSE_SUBNET_V4`/`COMPOSE_SUBNET_V6`). Si pones un proxy inverso delante del portal, agrega su IP a `PORTAL_PROXIES_CONFIABLES`.
- **Docker debe entregar al portal la IP real del cliente.** Por IPv4, los puertos publicados con las reglas DNAT de iptables la conservan. Esto deja de cumplirse cuando entra en juego `userland-proxy`: Docker lo usa por defecto en las conexiones a IPv6 del host y para loopback, y en esos casos el portal ve la IP del puente y `quien-soy` no identifica a nadie.
- **Portal por HTTPS** (`docker-compose.portal-https.yml`): el proxy `portal-proxy` se pone delante del portal en los mismos puertos y la cadena sigue funcionando (Caddy pasa la IP real; ver `infra/proxy/README.md`, "Portal por HTTPS").

### Perfil lab (IPv4 + IPv6)

En el servidor del laboratorio:

1. Daemon de Docker sin `userland-proxy` y con IPv6. Copia `infra/docker/daemon.lab.json` a `/etc/docker/daemon.json` (o combínalo con el que ya tengas) y reinicia Docker con `systemctl restart docker`.
2. En `infra/.env`:
    - `COMPOSE_PROFILES=lab`
    - `COMPOSE_IPV6=true`: la red de compose recibe `COMPOSE_SUBNET_V6`.
    - `PORTAL_BIND_IP` = `portalV4` de `lab.rsc`.
    - `PORTAL_CORTE_PORT_HOST` = `portalCortePuerto` (80). En el panel, Configuración → Portal de corte debe tener la misma IP y puerto: de ahí sale el dst-nat que reconcilia ArgosIsp y el `portalCortePuerto` del script de conexión.
    - `PORTAL_URL_PUBLICA=http://<portalFqdn>`: la usan el portal (302 a `/corte`) y la API (retorno del pago en línea a `/corte?pago=<id>`). `PASARELA_RETORNO_ORIGENES` toma ese origen por defecto; si el cliente también entra por otro origen (HTTPS, la IP), agrégalo separado por coma.
    - `PORTAL_HOSTS=<portalV4>,<portalV6>`.
3. Para publicar también por IPv6, agrega una línea `"[<portalV6>]:80:3001"` a `ports` del servicio `portal`. `PORTAL_BIND_IP` acepta una sola dirección.
4. Si el host no puede desactivar `userland-proxy`, la alternativa es correr el portal con `network_mode: host`, en un archivo override solo del laboratorio. En ese caso el portal escucha directo en el host, `NUXT_API_BASE_INTERNAL` debe apuntar a la API publicada (`http://127.0.0.1:3333`) y `PORTAL_PROXIES_CONFIABLES` debe incluir `127.0.0.1` y `::1`.

`COMPOSE_IPV6=false` es el valor por defecto porque `enable_ipv6` falla en hosts sin IPv6 en el kernel (por ejemplo, contenedores de CI).

## Respaldos

El servicio `backup` (imagen `infra/backups/Dockerfile`, `postgres:16.15-alpine` + `age` + `rclone`) hace un `pg_dump` diario de `argosisp`:

| Variable (`infra/.env`) | Por defecto        | Qué hace                                                                                                                                                      |
| ----------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_HORA`           | `03:13`            | Hora UTC (21:13 en Guatemala). Si el contenedor estaba apagado a esa hora, respalda al volver; un fallo se reintenta cada 15 min                              |
| `BACKUP_HOST_DIR`       | `./backups/datos`  | Directorio del host (relativo a `infra/`) montado en `/backups`. En producción, un disco externo o un NFS: nunca el mismo disco que el volumen de Postgres    |
| `BACKUP_RETENCION_DIAS` | `14`               | Borra respaldos más viejos, local y remoto                                                                                                                    |
| `BACKUP_AGE_RECIPIENTS` | vacío              | Claves públicas de [age](https://age-encryption.org) separadas por espacio. Con valor, el dump queda `.dump.age`. La clave privada **no** vive en el servidor |
| `BACKUP_RCLONE_DESTINO` | vacío              | Copia remota con rclone (`s3:bucket/ruta`, `b2:...`, `sftp:...`), remoto definido en `BACKUP_CONFIG_DIR/rclone.conf`                                          |
| `BACKUP_CONFIG_DIR`     | `./backups/config` | Montado en `/config` (solo lectura): `rclone.conf` y, solo para restaurar, `age.key`                                                                          |

Cada respaldo deja `argosisp-<AAAAMMDDTHHMMSSZ>.dump[.age]`, su `.sha256` y un `.conteos` con las filas por tabla leídas del propio dump y un `.meta` (JSON, `meta.mjs`) con la versión de ArgosIsp, la última migración, la fecha, las filas por schema y la huella de `AAA_PPP_KEY` (nunca la clave). `restaurar.sh` lo lee antes de tocar la base: rechaza un respaldo de una versión más nueva que la instalada o de otra clave, y con `--reemplazar` respalda antes la base que borra en `previos/` (R5). Además, con la misma marca, `argosisp-<marca>.comprobantes.tar.gz[.age]` (los archivos de los comprobantes de depósito, ver abajo), su `.sha256` y un `.comprobantes.conteo` con la cantidad de archivos del tar. Mismo cifrado, misma copia remota y misma retención que el dump. El estado del último intento queda en `/backups/.estado` y el healthcheck del servicio falla si fue un error.

**Fase E (respaldos desde el panel).** Con `BACKUP_AGENTE_TOKEN` (mínimo 32 caracteres, el mismo en `api` y `backup`), `programar.sh` corre también `agente.mjs`: un servidor HTTP en la red interna (`:8790`, sin puerto publicado) por el que la API pide respaldos manuales (`POST /trabajos`), lista la carpeta (`GET /respaldos`), lee el estado de los trabajos (`GET /trabajos`), descarga en flujo con `Range` solo los `.age` y borra los manuales. `respaldar.sh` toma un `flock` sobre `/backups/.respaldo.bloqueo` (uno a la vez; el diario espera, el manual sale con 75), escribe `.trabajos/<id>.json` si recibe `BACKUP_TRABAJO`, nombra los manuales `argosisp-<marca>-manual.*` (la retención no los toca), conserva siempre los 3 automáticos más nuevos y, si la copia remota falla, deja el respaldo «solo local» (sin `.dump.remoto`) y la reintenta en la siguiente corrida. Pruebas: `node --test infra/backups/agente.test.mjs` (sin Postgres: sustitutos de `pg_dump`, `age` y `rclone`). Diseño y API: `docs/runbooks/respaldos.md` y `apps/api/app/operacion/README.md`.

```sh
# Respaldo a mano (además del diario)
docker compose -f infra/docker-compose.yml exec backup respaldar.sh
# Clave para cifrar: generarla FUERA del servidor y guardar la privada en un gestor de secretos
age-keygen -o age.key        # imprime la pública: va a BACKUP_AGE_RECIPIENTS
```

### Comprobantes de depósito

Las fotos y PDF que suben los clientes (A3, `COMPROBANTES_DIR`) no viven en Postgres. En el compose:

- Volumen `comprobantes` (o una ruta del host con `COMPROBANTES_HOST_DIR`) montado en `/comprobantes` en `api` (los guarda y los sirve; el portal los sube y los pide por la API) y en `backup`. Ningún otro proceso los lee.
- `comprobantes-permisos` (imagen de api, como root, una vez por `up`) deja la carpeta a nombre de `node` (uid 1000, el usuario de la imagen de api) con `u=rwX,g=rX,o=`: un volumen nuevo o una ruta del host nacen de root, y una restauración trae los permisos del tar. `api` y `backup` esperan a que termine.
- `respaldar.sh` hace el tar **después** del dump: todo comprobante del dump tiene su archivo (los archivos nuevos que lleguen en medio quedan en el tar sin fila, lo cual es inofensivo). Si `COMPROBANTES_DIR` tiene valor y la carpeta no existe, el respaldo falla (volumen sin montar).
- `restaurar.sh` encuentra el tar de la misma marca junto al dump (o `--comprobantes ARCHIVO`), lo verifica siempre (sha256, descifrado, archivos del tar = su `.conteo`) y, después de restaurar la base, comprueba que cada `billing.comprobantes.archivo` está en el tar. Con `--comprobantes-dir /comprobantes` los deja en el volumen (vacío, o con `--reemplazar` lo vacía antes) y vuelve a contar.

- **Almacenamiento S3** (`ALMACENAMIENTO_CONTROLADOR=s3`, `contratos/almacenamiento.md`): los archivos viven en un bucket y no en el volumen. `respaldar.sh` copia el bucket con rclone a `$BACKUP_DIR/.archivos-s3` (espejo incremental, sin `.salud/`) después del dump y empaqueta ese espejo en el mismo tar; `restaurar.sh --comprobantes-s3` sube los archivos del tar al bucket y comprueba que estén todos (`rclone check --one-way`), sin borrar nada del bucket. El remoto de rclone se arma con variables `RCLONE_CONFIG_ARGOSARCHIVOS_*` (`almacen_s3.sh`), aparte del de `BACKUP_RCLONE_DESTINO`. Para probarlo en desarrollo: `--profile minio` y `ALMACENAMIENTO_CONTROLADOR=s3`.

### Restaurar

`restaurar.sh` restaura en una base **nueva** y comprueba que quedó completa: verifica el `.sha256`, descifra si es `.age`, crea la base con el dueño (`DB_OWNER_USER`) y zona UTC, corre `pg_restore --exit-on-error` (conserva dueños y permisos: los roles los crea `postgres/usuarios.sh`) y compara las filas de **cada tabla** con las del dump; cualquier diferencia termina con error y la lista de tablas. Con `--migrar` pone las migraciones al día con el código actual.

Prueba sin tocar producción (base aparte, en el mismo servidor):

```sh
docker compose -f infra/docker-compose.yml run --rm backup \
  restaurar.sh /backups/argosisp-20261016T031300Z.dump.age --base argosisp_prueba --comparar-con argosisp
```

**Desastre: entorno limpio** (servidor nuevo o volumen perdido). Copia el respaldo a `BACKUP_HOST_DIR` y la clave privada a `BACKUP_CONFIG_DIR/age.key`, y:

```sh
docker compose -f infra/docker-compose.yml up -d --wait postgres          # volumen nuevo: init.sql y usuarios.sh
docker compose -f infra/docker-compose.yml run --rm --no-deps backup \
  restaurar.sh /backups/argosisp-<marca>.dump.age --base argosisp --reemplazar --comprobantes-dir /comprobantes
docker compose -f infra/docker-compose.yml up -d --wait                   # migrate pone las migraciones al día
rm infra/backups/config/age.key
```

Redis no se respalda: las colas y streams se reconstruyen (el relay vuelve a publicar lo que quedó en `audit.outbox` sin `publicado_en`, y los crons procesan lo pendiente hasta ahora). La caché `aaa:user:*` se repuebla por evento y con el respaldo de `aaa` a la API.

**Ensayo de restauración** (semana 3): `infra/backups/ensayo.sh` hace todo el ciclo en un compose limpio aparte (restaurar, `migrate`, API, smoke test con login, clientes y estado de cuenta), imprime los tiempos y borra el entorno. Runbook completo, con el desastre paso a paso: `docs/runbooks/restaurar-backup.md`. En CI corre con `--demo` (job `ensayo-restauracion`).

**Probado (día 4):**

- Local, contra la base de pruebas con datos de toda la suite (90 tablas, 4 191 filas, particiones de `audit` incluidas): respaldo cifrado → `restaurar.sh --comparar-con` = filas iguales al dump y al origen. Con una base a la que le faltaba la última migración: restauración + `--migrar` aplicó `notify_alertas`. Una comparación contra una base distinta termina con código 1 y lista las tablas.
- Compose en entorno limpio (proyecto aparte): `pnpm demo:datos`, respaldo con el servicio `backup`, `down -v`, `up postgres`, `restaurar.sh --base argosisp --reemplazar`, `up --wait`: `migrate` "Already up to date", api, relay, billing-worker, worker y backup `healthy`, y la API devuelve los 8 clientes y 7 servicios con el login del admin restaurado.
- Retención: un respaldo con fecha de hace 20 días se borra con `BACKUP_RETENCION_DIAS=14`.
- CI: el paso "Respaldo y restauración" repite el ciclo sobre la base que dejan las pruebas.

**Probado (día 4, comprobantes):**

- Compose en entorno limpio (proyecto aparte): `comprobantes-permisos` deja `/comprobantes` a nombre de `node`; la API (usuario `node`) escribe tres archivos; respaldo cifrado con el servicio `backup` (dump + tar, `.conteo` = 3); `down -v` (sin volúmenes); `up postgres`; `restaurar.sh --base argosisp --reemplazar --comprobantes-dir /comprobantes` = 98 tablas iguales al dump y 3 archivos; `up --wait`: api y backup `healthy`, los archivos son de uid 1000 con `u=rwX,g=rX,o=`, la API los lee, escribe uno nuevo y `GET /comprobantes` responde 200.
- Local: un comprobante de la base sin archivo en el tar, un `.conteo` alterado y un destino no vacío sin `--reemplazar` terminan con código 1; la retención borra también los tar viejos.

## Proxy público y webhook de la pasarela

Perfil `wireguard` (`COMPOSE_PROFILES=lab,wireguard`; en producción `ARGOSISP_WIREGUARD=1`): servidor WireGuard de los routers en la red del host (`wg-argos`, la `.1` de `ARGOSISP_WG_RED`) y `wireguard-agente`, que aplica los peers que registra el script de conexión. Con el túnel, `RADIUS_BIND_IP` es la `.1`. Ruteo, firewall y prueba (`infra/wireguard/probar.sh`) en `infra/wireguard/README.md`; el script del router en `infra/mikrotik/README.md`, «Conectar un router».

Perfil `publico`: Caddy con TLS delante de la API y del panel; el webhook de la pasarela pasa con el cuerpo crudo (la firma HMAC va sobre él). Configuración, puertos y prueba en `infra/proxy/README.md`. Variables de la pasarela (`PASARELA_PROVEEDOR`, `PASARELA_FALSA_PERMITIR_PRODUCCION`, `PASARELA_FALSA_SECRETO`, `PASARELA_URL_PUBLICA`) en `infra/.env.example`; la imagen de la API corre en producción, así que sin `PASARELA_PROVEEDOR` no hay pasarela (503). La pasarela falsa del laboratorio, además, solo se enciende con `PASARELA_FALSA_PERMITIR_PRODUCCION=si` y un `PASARELA_FALSA_SECRETO` propio de 32 caracteres o más (`openssl rand -hex 32`); si falta algo queda apagada (503) y la salud muestra el componente `pasarela_falsa` en degradado (DINERO-4, `docs/seguridad/auditoria-2026-12/dinero.md`).

## Walled garden

`walledGarden` de `mikrotik/lab.rsc` trae `app.recurrente.com` (página de pago y API de Recurrente, la pasarela real; `contratos/pago-en-linea.md`, § Recurrente). El portal no carga nada externo: no usa fuentes, CDN ni iconos remotos, y llama a la API por su propio origen. Falta confirmar en el laboratorio, con un checkout del Sandbox, los dominios de recursos que cargue la página de pago y los del 3-D Secure del banco emisor (`docs/laboratorio/validacion-fisica.md`, 2.5b): se agregan a `walledGarden`. En un router que ya tiene `lab.rsc` aplicado, sin reimportar: `/ip firewall address-list add list=argos-walled address=<dominio>` y lo mismo en `/ipv6 firewall address-list`. El webhook de Recurrente no pasa por el walled garden: llega de Svix al servidor, cuyo firewall debe aceptar las IP de Svix (https://docs.svix.com/webhook-ips).
