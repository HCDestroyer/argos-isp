# Importar, restaurar y exportar (diseño)

Estado: **diseño para revisión del PM**. Complementa `contratos/importacion.md` e `contratos/importar-otros.md` (importar desde otros sistemas, que ya existe) y `docs/runbooks/respaldos.md` y `restaurar-backup.md` (respaldos, que ya existen).

Pedido del PM (2026-12-08): además de importar desde otros sistemas, poder **importar una base desde un respaldo propio** y **exportar un respaldo**.

Son tres cosas distintas y conviene no mezclarlas:

| | Qué mueve | Para qué | Estado hoy |
| --- | --- | --- | --- |
| **A. Importar desde otro sistema** | Datos de Mikrowisp, SmartISP, WispHub o CSV, traducidos al formato canónico y cargados **por las acciones** | Dejar otro sistema | Hecho (CLI `pnpm importar` y panel «Importar») |
| **B. Restaurar un respaldo propio** | La base completa tal cual, con su libro contable | Recuperarse de un desastre o mudar de servidor | Hecho por línea de comandos (`restaurar.sh`); falta guía en el panel y control de versiones |
| **C. Exportar** | Respaldo completo, o datos en formato portable | Llevarse los datos, auditar, mudar | Respaldo nocturno hecho; E1–E4 (pedirlo, listarlo, bajarlo y borrarlo por la API) hechos el 13 dic; exportación portable (X) por la API y consola el 14 dic; falta su pantalla (A4) |

## 1. Lo que ya existe (revisado en el repositorio)

- **Importar (A):** `apps/api/app/importacion/`. Adaptadores en `origenes/`: `mikrowisp`, `smartisp`, `wisphub` (por API), `csv`. Todo pasa por las acciones de A1 y A3, es idempotente por `(origen, id externo)`, con vista previa en seco y cuadre obligatorio por tabla y de dinero. Desde el panel: subir el volcado, conexiones guardadas a APIs y corridas con su reporte (`/configuracion/importar`).
- **Respaldar (C):** `infra/backups/respaldar.sh` hace un `pg_dump` en formato custom, lo cifra con `age` si hay claves, deja su `.sha256` y los conteos por tabla, respalda los comprobantes en un `tar` (con `ALMACENAMIENTO_CONTROLADOR=s3`, el bucket copiado antes a un espejo local; `contratos/almacenamiento.md` §6) y sube a un destino `rclone`. Corre una vez al día (`programar.sh`) y se puede lanzar a mano. Retención de 14 días.
- **Restaurar (B):** `infra/backups/restaurar.sh` restaura en una base nueva, **verifica** que las filas por tabla coincidan con las del dump y que cada comprobante esté en el `tar`, y puede correr las migraciones después. `ensayo.sh` ensaya el ciclo completo en CI.
- **Salud:** el panel ya muestra el último respaldo (`contratos/salud.md`, componente `respaldos`).

## 2. Hallazgo importante: el respaldo solo sirve con sus claves

`AAA_PPP_KEY` cifra las contraseñas PPPoE, los secretos RADIUS y las credenciales guardadas, y `APP_KEY` cifra otros datos. **El respaldo no incluye el `.env`** (está documentado en `respaldos.md`). Un respaldo sin esas claves restaura la base pero no las contraseñas.

Consecuencias para este diseño:

1. **Exportar un respaldo no debe traer las claves dentro.** Queda así por diseño: quien tiene el respaldo no tiene las contraseñas de los clientes.
2. **Al restaurar** (B) la herramienta debe **comprobar** que la `AAA_PPP_KEY` del servidor nuevo descifra una fila de prueba y avisar claramente si no, en vez de dejar un sistema que parece sano pero no autentica.
3. **Hecho (R1, 2026-12-09):** `restaurar.sh` ya hace la comprobación (ver §4.2, R1).

## 3. A. Importar desde otros sistemas: qué falta

Lo hecho cubre los tres sistemas que pidió el PM y cualquiera que exporte a hoja de cálculo. Propuesta:

- **Un origen nuevo es un archivo** en `origenes/<sistema>.ts` que traduce al formato canónico (`canonico.ts`); el núcleo no cambia. Se agrega solo cuando haya un cliente real con ese sistema, con datos reales para confirmar el esquema (regla del contrato: «un código desconocido nunca se adivina»).
- **Pregunta al PM:** ¿qué otros sistemas hay que cubrir (por ejemplo, el que usan los ISP que quiere captar)? No agrego ninguno por intuición.
- **Plantillas CSV** ya cubren el caso general. Se mantiene como salida de emergencia.

## 4. B. Restaurar un respaldo propio

### 4.1 Los casos

| Caso | Qué pasa | Cómo |
| --- | --- | --- |
| **Desastre** | El servidor se perdió; hay respaldo y `.env` | `restaurar.sh --base argosisp --reemplazar --migrar …` (hecho) |
| **Mudanza** | Mover todo a un servidor nuevo | Igual, con el `.env` copiado; después apuntar el dominio |
| **Ensayo** | Comprobar que el respaldo sirve | `ensayo.sh` (hecho) y restaurar en una base aparte (`--base argosisp_restaurada`) |
| **Traer una sola empresa a otra instalación** | Multiempresa: llevar una empresa a otro servidor | **No incluido ahora** (ver §4.3) |

### 4.2 Qué se agrega

| Id | Cambio | Criterio |
| --- | --- | --- |
| R1 (**hecho**) | `restaurar.sh` comprueba que `AAA_PPP_KEY` descifra una fila real (`core.servicios.pass_ppp` o `network.routers.radius_secret`) y termina con error claro si no | Con la clave equivocada falla; con la correcta pasa. Prueba en `ensayo.sh` |
| R2 (**hecho**) | `respaldar.sh` escribe un archivo `.meta` junto al dump: versión de ArgosIsp, última migración, fecha, base, conteo de filas por schema, huella de la clave (hash, nunca la clave) | `restaurar.sh` lo lee y **rechaza** un respaldo de una versión más nueva que el código instalado (restaurar hacia atrás no está soportado); con una más vieja corre las migraciones |
| R3 (**hecho**) | Comando nuevo `argosisp restaurar` (hoy el comando solo tiene `actualizar`; la restauración es el script `restaurar.sh` a mano) con asistente: elige respaldo, descifra, verifica, restaura, migra, comprueba claves y salud | Cubre el runbook entero sin pasos manuales |
| R4 (**hecho**) | Después de restaurar: reglas de consistencia del libro (`apps/api/tests/contabilidad/` como comando `pnpm contabilidad:verificar`): Debe = Haber, saldo del cliente = auxiliar, sello de integridad | El reporte queda guardado; si algo no cuadra, avisa antes de abrir el sistema |
| R5 (**hecho**) | Antes de **reemplazar** una base viva se hace un respaldo automático de la actual | No se pierde nada por un error del operador |

**Cómo funciona R1** (`infra/backups/restaurar.sh` y `verificar_clave.mjs`):

- El respaldo no trae el `.env`; la `AAA_PPP_KEY` (y `APP_KEY`) deben venir de la copia del `.env` del servidor de origen. El servicio `backup` del compose la recibe como variable de entorno (`AAA_PPP_KEY`, del `.env`), y la imagen `backup` ahora incluye `nodejs` solo para esta comprobación.
- **Antes de tocar la base:** si `AAA_PPP_KEY` falta o no es de 32 bytes en base64, aborta con código 1 y un mensaje que dice que el respaldo no trae el `.env`.
- **Después de restaurar:** toma hasta 20 `core.servicios.pass_ppp` y 10 `network.routers.radius_secret` y `api_password` en formato `v1.` y los descifra con la clave. Si alguno falla, aborta con código 1 («AAA_PPP_KEY NO coincide…, no abras el sistema»). Si la base no tiene secretos para probar, solo avisa.
- `--sin-verificar-clave` salta ambas comprobaciones (solo para consultar un respaldo); en `ensayo.sh` el equivalente es `ENSAYO_SIN_CLAVE=1`.
- Pruebas: `node --test infra/backups/verificar_clave.test.mjs` (clave correcta, distinta, ausente, sin valores) y, en `ensayo.sh`, un segundo intento con una clave al azar que debe ser rechazado. El paso «Respaldo y restauración» de CI pasa la `AAA_PPP_KEY` de `apps/api/.env.test`.


**Cómo funcionan R2 a R5** (hechos el 2026-12-09):

- **R2** (`infra/backups/meta.mjs`, `meta.test.mjs`): `respaldar.sh` deja `<dump>.meta` (JSON, sin cifrar, se sube con rclone y la retención lo borra con el dump): `formato`, `base`, `fecha`, `version` (`ARGOSISP_VERSION` de la imagen `backup`; `desarrollo` fuera de una imagen publicada), `ultima_migracion` (la última fila de `adonis_schema`), `filas_por_schema`, `filas_total` y `huella_clave` (sha256 truncado con un prefijo fijo de `AAA_PPP_KEY`; nunca la clave). `restaurar.sh`, antes de tocar la base: rechaza (código 1) un respaldo de versión **más nueva** que `ARGOSISP_VERSION` y uno cuya huella no coincide con `AAA_PPP_KEY` (R1 sigue comprobando después contra los secretos reales); con una versión más vieja avisa que hay que migrar. Si falta el `.meta` (respaldos anteriores) o alguna versión es `desarrollo`, avisa y sigue. `--sin-verificar-version` lo omite.
- **R3** (`infra/produccion/argosisp`, `cmd_restaurar`): `argosisp restaurar [archivo] [--si]`: elige respaldo (lista con su `.meta`), comprueba clave y `age.key`, confirma, detiene la app, restaura con `restaurar.sh`, migra, corre R4 con el sistema cerrado, levanta, repuebla `aaa` y regenera los clientes de FreeRADIUS. Runbook: `docs/runbooks/restaurar-backup.md`.
- **R4** (`apps/api/app/ledger/verificacion_restauracion.ts`, comando `node ace contabilidad:verificar [--empresa=ID] [--salida=ARCHIVO] [--json]`, `pnpm contabilidad:verificar`): solo lee. Reglas: todo asiento cuadra y tiene al menos 2 movimientos; Σ Debe = Σ Haber por empresa; auxiliar de clientes sin partidas sin cliente (`cxc_auxiliar`); saldo por cliente según facturas = 1.1.03 (`cxc_antiguedad`); cadena de sellos intacta (los asientos aún sin sellar solo avisan). Sale con 1 si algo no cuadra o no se pudo calcular; `argosisp restaurar` entonces no abre el sistema y deja el informe en `registros/`. No reutiliza `tests/contabilidad/verificar_libro.ts` (5 700 líneas de pruebas, fuera de la imagen); usa los checks de cierre (`calcularChecksPorClave`) y los sellos.
- **R5** (`restaurar.sh`): con `--reemplazar` y la base viva, antes del `DROP` corre `respaldar.sh` sobre ella (y sobre `--comprobantes-dir` si tiene archivos) en `$BACKUP_DIR/previos`, sin copia remota; si falla, aborta sin tocar nada. `--sin-respaldo-previo` lo omite (el ensayo, y la vuelta atrás automática de una actualización fallida: ahí la base descartada es la que no quedó sana y no debe dejar el servidor detenido). `argosisp revertir` manual sí respalda antes.

Importante: **restaurar no pasa por las acciones.** Es la base completa tal cual, con su libro y su auditoría; por eso nunca se mezcla con una base que ya tiene datos. Solo a una base nueva o reemplazada.

### 4.3 Por qué no «importar un respaldo en una instalación con datos»

Mezclar dos bases rompería lo que más cuidamos: libro inmutable, secuencias de documentos, ids y sellos de integridad. Si se necesita traer **una empresa** a otra instalación, el camino correcto es otro: exportar sus datos en formato canónico (§5.2) e importarlos con el importador (idempotente, por acciones, con cuadre). Pierde la auditoría histórica original y se avisa en el reporte; es una decisión del PM si se quiere más (paquete de empresa con ids remapeados), y es trabajo grande.

## 5. C. Exportar

### 5.1 Respaldo completo bajo demanda

| Id | Cambio | Criterio |
| --- | --- | --- |
| E1 | «Respaldar ahora» en el panel (`POST /respaldos`, permiso `respaldos.crear`): encola un respaldo y devuelve su estado. Lo ejecuta el servicio `backup`, no la API (la API no tiene `pg_dump`) | Aparece en la lista al terminar; falla visible con «Reintentar» |
| E2 | Lista de respaldos con fecha, tamaño, si está cifrado, si pasó la verificación y dónde está (local, remoto) (`GET /respaldos`, `respaldos.ver`) | Coincide con lo que ve `respaldar.sh` |
| E3 | Descargar un respaldo (`GET /respaldos/:id/descarga`, permiso `respaldos.descargar`): en flujo, sin pasar por memoria, con su `.sha256`. **Solo cifrados con `age`**: sin destinatarios configurados, la descarga se rechaza | Cada descarga queda en `audit.acciones` con quién y desde dónde |
| E4 | Borrar un respaldo manual (los automáticos los limpia la retención) | Pide confirmación; deja auditoría |

Se mantiene la regla de que el respaldo **no lleva las claves** (§2). La descarga es de un archivo que sin `AAA_PPP_KEY` no sirve para sacar contraseñas.

**Hecho (E1–E4, backend, 2026-12-13; la pantalla `/configuracion/respaldos` es de A4 y espera tablero):**

- **API ↔ `backup`.** La API no ve la carpeta ni tiene `pg_dump`: el servicio `backup` corre un agente HTTP (`infra/backups/agente.mjs`, red interna, `BACKUP_AGENTE_TOKEN`) que es lo único que toca los archivos; la API lo alcanza por `BACKUP_AGENTE_URL`. Pedidos y estado viven en `core.respaldos` (Postgres), nunca en memoria: varias instancias de API piden y leen igual (regla 14).
- **E1** `POST /respaldos` → `respaldos.crear`: comprueba que el agente responde (si no, 503 visible y nada pedido), deja `solicitado` (índice único parcial: un manual activo a la vez, 409 `respaldo_en_curso`) y lo despacha (`POST /trabajos m-<id>`, idempotente). `respaldar.sh` toma un `flock`: manual y diario nunca corren a la vez (el diario espera; el manual espera en `solicitado` con aviso). El cron `sistema.sincronizar_respaldos` (cada minuto) registra el resultado: `respaldo.creado` / `respaldo.fallido`; un pedido no aceptado en 10 min (servicio caído) o 6 h (ocupado) falla visible.
- **E2** `GET /respaldos`: sincroniza con el agente y lista fecha, tamaño, cifrado, verificado (`pg_restore --list` pasó), ubicación (`local`, `local_y_remoto`, `solo_local` con `ubicacion_motivo`: `sin_cifrar` si falta la clave age, porque al remoto solo sale lo cifrado, o `copia_pendiente`), manual o automático, quién lo pidió y la causa si falló. Los diarios también se registran (trabajos `p-*`); lo que borró la retención pasa a `expirado`.
- **E3** `GET /respaldos/:id/descarga`: en flujo desde el agente (con `Range`, 206) y `X-Sha256`; `GET /respaldos/:id/sha256`. Solo `.age` y con destinatarios configurados (409 `respaldo_sin_cifrar` / `respaldo_sin_destinatarios`). Cada petición en `audit.acciones` con quién, IP y navegador; `respaldo.descargado`.
- **E4** `POST /respaldos/:id/borrar { confirmacion: <clave>, motivo }`: solo manuales (`argosisp-<marca>-manual.*`), local y remoto; `motivo` obligatorio (5 a 500 caracteres) queda en la auditoría y en `respaldo.borrado`. Los automáticos: 409; la retención ya no toca los manuales.
- **Hora del diario** (13 dic, para «Respaldos e importación»): `servicio.hora_diaria` en `GET /respaldos` es `HH:MM` (24 h) en hora de Guatemala, convertida de `BACKUP_HORA` (UTC) que el agente informa en `/salud` (`hora_diaria_utc`, la misma que usa `programar.sh`); null si el servicio no respondió o la hora no es válida.
- **§9 cubierto:** respaldo incompleto nunca cuenta (`.parcial`), dos a la vez (flock), la retención nunca borra los 3 automáticos más nuevos, la copia remota fallida deja «solo local» y se reintenta en la siguiente corrida, descarga reanudable con `.sha256`, `respaldo.fallido` avisa al chat del equipo (`alerta.respaldo.fallido`) y salud usa el registro cuando la API no ve `BACKUP_DIR`. **Pendiente:** comprobar el espacio libre antes de empezar y el ensayo semanal automático en producción.

### 5.2 Exportación portable (formato canónico)

Es el espejo del importador: el mismo `COLUMNAS` de `canonico.ts`, una tabla por entidad (`routers`, `redes`, `planes`, `clientes`, `servicios`, `facturas`, `saldos`, `pagos`), en CSV con LEEME.

- **`pnpm exportar --formato=csv --empresa=<id|nit>`** y botón en el panel (permiso `exportar.datos`). Una empresa a la vez.
- **Ida y vuelta como prueba:** exportar de una instalación e importar el resultado (`--origen=csv`) en una instalación vacía debe dejar **el mismo saldo por cliente y los mismos totales de dinero**. Es una prueba automática en CI y es el criterio de «hecho».
- **No lleva** contraseñas PPPoE, secretos RADIUS ni credenciales (salen vacías, como en el archivo del origen). Se avisa en el LEEME.
- Sirve para: mudar una empresa a otra instalación (§4.3), entregar los datos a un cliente que se va (derecho a llevárselos), y como copia legible fuera de Postgres.
- La contabilidad completa (libro, balance) sigue por los reportes y libros legales de la fase fiscal; esto es de gestión, no sustituye el libro.

**Hecho (X, backend, 2026-12-14; rama `agente/a6-exportar`; la pestaña Exportar de `/configuracion/respaldos` es de A4).** Lo que el diseño no decía, decidido lo más simple y seguro:

- **API** (permiso `exportar.datos`, empresa activa por `X-Empresa-Id`): `POST /exportaciones` `{ formato?: 'csv' }` → 202 `Exportacion` `en_cola` (con `Idempotency-Key`); `GET /exportaciones?estado=&cursor=&limit=` → `ExportacionesPagina`; `GET /exportaciones/:id`; `GET /exportaciones/:id/descarga` (.zip en flujo con `Content-Length` y `X-Sha256`). Otra empresa: 404. Consola: `pnpm exportar --empresa=<id|nit> [--salida=<archivo.zip>]`, por la misma acción (canal `consola`).
- **Quién la genera**: `importacion-worker` (cola `importacion`, job `exportacion`, que ya monta el almacenamiento compartido); el barrido de 30 s recoge las que Redis perdió y cierra `fallida` (`interrumpida`) la que se quedó `generando` sin worker. Advisory lock por exportación (regla 14).
- **Estados**: `en_cola` → `generando` → `lista` | `fallida` (`error_codigo`: `interrumpida`, `sin_espacio`, `exportacion_muy_grande`, `error`); `expirada` cuando su archivo se borró. **Una a la vez por empresa** (índice único parcial; 409 `exportacion_en_curso`). **Retención**: se conservan las 5 listas más nuevas por empresa; al terminar otra, las más viejas pasan a `expirada` y su archivo se borra (no hay borrado a mano ni cron).
- **Archivo** (almacenamiento compartido, `contratos/almacenamiento.md`; clave `exportaciones/<empresa>/argosisp-e<empresa>-<AAAAMMDDTHHMMSSZ>-<id>.zip`): los nueve CSV del formato (`routers`, `redes`, `planes`, `clientes`, `servicios`, `facturas`, `saldos`, `pagos`, `promesas`; vacíos con su encabezado), UTF-8 con BOM, coma, CRLF; `LEEME.md` y `manifiesto.json` (`formato: argosisp-exportacion-csv`, `version: 1`, empresa, `sistema_sugerido: argosisp_e<id>`, filas, totales de dinero y SHA-256 de cada archivo). Escrito en flujo y publicado solo al terminar bien (§9); sin ZIP64, tope 4 GiB. Lectura en una sola transacción `REPEATABLE READ READ ONLY`, por páginas.
- **Contenido**: routers que usan sus servicios o sugeridos a la empresa y sus redes IPv4; los planes de sus servicios; clientes con servicios, facturas, pagos, promesas o movimientos de CxC o anticipos en la empresa; todos sus servicios (estado `limitado` → `suspendido`, `pendiente_instalacion` → `activo`; la IPv4 asignada hoy); facturas no anuladas con `total` y `pagado` (`periodo` solo en la mensualidad, lo demás cargo único); pagos registrados (un pago con varias facturas sale en una fila por factura, `<id>-n`, y lo que quedó a favor en `<id>-a`); `saldos.csv` con el saldo de cada cliente en la empresa (CxC 1.1.03 − anticipos 2.1.01, lo que manda al importar); promesas vigentes con su factura más antigua (el formato lleva una).
- **Sin secretos**: `pass_ppp`, `api_password` y `radius_secret` vacíos; nada de tokens ni credenciales. El usuario de la API de RouterOS (`api_usuario`) sí va: no es un secreto.
- **Ida y vuelta** (criterio de hecho): `tests/importacion/exportacion.spec.ts` importa un Mikrowisp sintético en una empresa, la exporta, importa el .zip con `--origen=csv --sistema=argosisp_e<id>` en la base sin esos datos y comprueba el mismo saldo por cliente, el cuadre del importador y los mismos totales y filas al volver a exportar. Corre en CI con el resto de las pruebas de la API.
- **Evento** `exportacion.generada` (§6) al quedar lista; sin evento al fallar (el estado lo dice). Cada descarga queda en `audit.acciones` (`exportaciones.descargar`, IP y navegador).

## 6. Permisos y eventos

Permisos nuevos (con `pnpm verificar:permisos`): `respaldos.ver`, `respaldos.crear`, `respaldos.descargar`, `respaldos.borrar`, `exportar.datos`. Rol base: solo `admin` los tiene al inicio.

Eventos nuevos (catálogo): `respaldo.creado` (id, tamaño, cifrado, origen `programado` o `manual`), `respaldo.descargado` (id, usuario), `respaldo.fallido` (id, causa), `respaldo.borrado` (id, clave, usuario, motivo: el texto obligatorio que escribe quien borra, 5 a 500 caracteres, también en la auditoría de `respaldos.borrar`), `exportacion.generada` (exportacion_id, empresa_id, formato, entidades, filas por entidad, tamano_bytes, usuario_id). Nunca contenido.

## 7. Fases

| Fase | Entrega | Dueño sugerido |
| --- | --- | --- |
| **R** | R1 a R5 (restaurar con comprobación de claves, versión y consistencia) | A6 (infra) + A3 (verificación contable) |
| **E** | E1 a E4 (respaldo bajo demanda y descarga) + pantalla en `/configuracion/respaldos` | A6 + A4 |
| **X** | Exportación portable e ida y vuelta (backend hecho el 14 dic; falta la pestaña Exportar de A4) | A6 + A3 |
| **A+** | Adaptadores nuevos, cuando haya un cliente real con datos | A6 |

Orden recomendado: **R primero** (es lo que protege contra perder el negocio y hoy el hueco más serio es el de las claves), luego E, luego X.

## 8. Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Restaurar con una clave distinta y no darse cuenta | R1 lo detecta y se niega |
| Un respaldo de una versión más nueva restaurado en una más vieja | R2 lo rechaza |
| Descargar respaldos sin cifrar | E3 lo prohíbe; los destinatarios `age` son obligatorios para bajar |
| Restaurar encima de datos vivos | Solo a base nueva o con `--reemplazar` y R5 hace antes un respaldo |
| Que lo exportado no vuelva a importar igual | Prueba de ida y vuelta en CI |

## 9. Fallas previstas (robusto, pero práctico)

| Falla | Qué pasa | Cómo se evita el daño |
| --- | --- | --- |
| El respaldo falla (disco lleno, base ocupada, red) | `respaldo.fallido`, el componente `respaldos` de salud pasa a rojo y avisa por los canales de notify | Antes de empezar se comprueba el espacio libre; un respaldo incompleto se marca `.parcial` y **no cuenta** como respaldo ni se sube |
| Dos respaldos a la vez (programado y manual) | El segundo espera o se rechaza con «ya hay uno en curso» | Bloqueo de un solo respaldo; los programados no pisan a los manuales |
| La retención borra el respaldo bueno | No ocurre | **Nunca se borran los 3 últimos respaldos verificados**, aunque pasen de 14 días |
| El respaldo existe pero no se puede restaurar (se descubre en el desastre) | — | **Ensayo semanal automático** en producción: restaura el último en una base temporal, compara conteos y comprueba las claves; si falla, salud en rojo |
| La subida al destino remoto falla | Queda el respaldo local y se reintenta en la siguiente corrida | El estado «solo local» se ve en la lista (E2) |
| Descarga interrumpida | Se reanuda por rango | Cada archivo trae su `.sha256`; el panel lo muestra para verificar |
| Restauración a medias | La base viva no se toca | Siempre se restaura a una base **nueva**; solo se cambia a ella tras verificar. `--reemplazar` es la excepción y exige el respaldo previo de R5; si ese falla, aborta |
| Clave distinta o ausente | R1 se niega y lo explica | No se abre el sistema con contraseñas ilegibles |
| Respaldo de una versión más nueva | R2 lo rechaza | Mensaje con la versión necesaria |
| Exportación enorme | Se genera en flujo, sin cargarla toda en memoria | Un archivo incompleto se marca `.parcial` y no se entrega |
| El operador lanza varias exportaciones | Una a la vez por empresa | Tope y mensaje claro |

Por practicidad **no** se construye: restauración parcial por tablas, restauración en caliente sobre la base viva, ni sincronización continua entre servidores (eso es otro tema, el de alta disponibilidad).

## 10. Decisiones (PM, 2026-12-09: «según las recomendaciones»)

1. Orden **R → E → X**.
2. Solo `admin` baja respaldos.
3. Traer una empresa a otra instalación: **exportación portable** (§4.3), sin paquete con auditoría completa por ahora.
4. Adaptadores nuevos solo cuando haya un cliente real con datos; el PM los pedirá.
