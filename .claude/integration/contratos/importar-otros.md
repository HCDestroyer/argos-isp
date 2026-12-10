# Importar desde SmartISP, WispHub y otros sistemas por Excel o CSV (A6)

Dueño: A6 (`apps/api/app/importacion/`). Pedido del PM (2026-12-03): además de Mikrowisp, migrar desde **SmartISP** y **WispHub**. Este contrato amplía `contratos/importacion.md` (acciones de A3, idempotencia, modo B, periodos cerrados), que sigue mandando para todo lo financiero.

Estado: el PM aprobó las 7 recomendaciones el 2026-12-03 (§9, «Respuestas del PM»). Implementado: el adaptador **WispHub por API** (§4), su conexión guardada (§6) y las claves PPPoE desde el `/ppp secret` del router (§5), para WispHub y SmartISP. SmartISP por API queda en diseño (§3).

Marcas: **confirmado** = lo dice la documentación pública citada; **sin confirmar** = no está en la documentación o es ambiguo, y el adaptador no lo adivina (fila omitida o aviso con el valor real en el reporte).

## 1. Un solo núcleo, un adaptador por origen

```
fuente del origen ──adaptador──▶ tablas del origen ──traducción──▶ formato canónico ──normalizarFuente──▶ importar()
(volcado, CSV, API)  leer         (Map tabla → filas)  origenes/<x>.ts   (canonico.ts)                         acciones A1/A3 + reporte
```

| `--origen` | Fuente | Adaptador | Estado |
| --- | --- | --- | --- |
| `mikrowisp` | volcado SQL | `origenes/mikrowisp.ts` | En `main`, confirmado con datos reales |
| `smartisp` | volcado SQL | `origenes/smartisp.ts` | En `main`, confirmado con datos reales |
| `smartisp` (API) | API REST de la instalación | — | **Diseño** (§3): la API publicada no lista clientes |
| `wisphub` | API REST (`api.wisphub.net`) | `origenes/wisphub.ts` + `origenes/wisphub_api.ts` | **Implementado** (§4) |
| `csv` + `--sistema=wisphub` | Excel/CSV exportado de WispHub, pasado a las plantillas | `origenes/csv.ts` | En `main` (plantillas canónicas) |

Reglas que no cambian con el origen (las pone el núcleo, `importador.ts`):

1. **Leer → traducir → vista previa → importar.** El adaptador solo lee y traduce; no toca la base. La vista previa es la corrida en seco (`--dry-run`): todo en una transacción que se revierte, con el reporte completo (cuadre por tabla, dinero, saldo cliente por cliente, conflictos). La importación real es la misma corrida confirmada.
2. **Todo por acciones** (A1: `CrearRouter`, `CrearPlan`, `ImplementarPlan`, `CrearZona`, `CrearCliente`, `CrearServicio`; A3: `ImportarFacturaPendiente`, `RegistrarPagoHistorico`, `RegistrarSaldoInicial`, `ImportarPromesa`; A6: `ArchivarFilasOrigen`, `FijarFacturarDesde`). Auditoría y outbox como siempre; nunca `INSERT` directo.
3. **Idempotencia por (origen, id externo).** `core.ids_externos (sistema, entidad_tipo, externo_id)` para routers, planes, clientes y servicios; `<origen>:factura:<id>`, `<origen>:pago:<id>`, `<origen>:saldo:<cliente>`, `<origen>:promesa:<id>` en A3. Una segunda corrida no crea nada.
4. **Reanudable.** Una corrida es una transacción (todo o nada); cada acción en su savepoint. Si se corta (red, proceso), se vuelve a correr: lo ya confirmado se reconoce por su id externo y lo demás se crea. Con API, **toda la lectura termina antes de abrir la transacción**: un corte a media descarga no deja nada a medias en ArgosIsp.
5. **Saldos de apertura en el libro.** Nunca una columna de saldo. Modo B: facturas por su total → pagos históricos (`2.9.01 / CxC + Anticipos`) → `RegistrarSaldoInicial` por la diferencia que quede con el saldo del origen (positivo = factura de apertura `CxC / 2.9.01`; negativo = anticipo `2.9.01 / Anticipos`) → promesas vigentes. Cuadre por cliente: `saldoCliente − saldoAnticipos` = saldo del origen.
6. **Archivo del origen.** Cada fila de cada tabla (o de cada endpoint) va a `importacion.filas_origen` tal cual, con credenciales como `***`, y el cuadre por tabla exige que cada fila quede contada.
7. **Un código desconocido nunca se adivina:** la fila se omite con el valor en el mensaje.
8. **Origen distinto = entidad distinta.** Si un ISP exportó primero CSV de WispHub y luego usa la API, los dos deben llevar `sistema = wisphub` y los mismos ids (`id_servicio`, `id_factura`); si no, se duplica.

## 2. Qué deja sacar cada sistema

### 2.1 WispHub

Fuentes públicas:

- Documentación de la API (Redoc): https://wisphub.net/api-docs/ y su especificación OpenAPI 3.0, versión 1.2.0: https://wisphub.net/static/yaml/api/api-main.yaml (con los archivos que referencia bajo `https://wisphub.net/static/yaml/api/`, p. ej. `Clientes/components/Clientes.yaml`, `Facturas/components/Invoice.yaml`, `Facturas/paths/list_facturas.yaml`, `Sistema/paths/list_router.yaml`, `Sistema/paths/get_update_delete_plan_pppoe.yaml`).
- Artículo «API de WispHub»: https://wisphub.net/documentacion/articulo/api-de-wisphub-383/
- Exportación a Excel/CSV de la lista de clientes: https://wisphub.net/documentacion/articulo/como-realizar-un-backup-de-mis-clientes-correctamente-en-excel-243/
- Saldo a favor / pendiente por Excel: https://wisphub.net/documentacion/articulo/actualizar-saldo-de-clientes-desde-excel-240/

Acceso (confirmado): REST con JSON; producción `https://api.wisphub.net/api/`, pruebas `https://sandbox-api.wisphub.net/api/`. Cabecera `Authorization: Api-Key <clave>`. **Una sola clave por empresa**, ligada a un usuario del personal y con sus permisos; se ve solo al crearla. Listas paginadas `?limit=&offset=` con respuesta `{ count, next, previous, results }`. Errores 400, 401, 403, 404, 422, 500. Límite de peticiones: **sin confirmar** (no está publicado; el cliente reintenta 429 y 5xx con espera).

| Endpoint (GET) | Permiso de WispHub | Qué trae (campos confirmados) |
| --- | --- | --- |
| `/clientes/` | «Lista de Clientes» | **Una fila por servicio**: `id_servicio`, `usuario` (`texto@empresa`), `nombre`, `email`, `cedula`, `direccion`, `localidad`, `ciudad`, `telefono`, `saldo`, `rfc`, `razon_social`, `tipo_persona`, `cliente_rb` (nombre en el router: PPPoE, cola, hotspot), `password_servicio` («Password Hotspot/PPPoE»), `ip`, `ip_local`, `estado`, `mac_cpe`, `coordenadas`, `precio_plan`, `fecha_instalacion`, `fecha_cancelacion`, `plan_internet {id, nombre}`, `zona {id, nombre}`, `router {id, nombre}`, `sectorial`, `tecnico`, más datos de antena y router wifi del cliente. Filtro `estado`: 1 Activo, 2 Suspendido, 3 Cancelado, 4 Gratis |
| `/clientes/{id_servicio}/saldo/` | — | `saldo` («saldo pendiente»), `facturas[] {id, fecha_emision, fecha_vencimiento, total}`, `estado` |
| `/plan-internet/` | — | `id`, `nombre`, `tipo` |
| `/plan-internet/pppoe/{id}/` y `/plan-internet/queue/{id}/` | «Planes Internet» **y** «Agregar Registros» | `nombre`, `precio`, `bajada`, `subida` (`10M`, `512k`), `perfil` (solo PPPoE), `address_list`, `dhcpv6_pd_pool`, ráfagas, colas |
| `/router/` | — | `id`, `nombre`, `ip` («router wifi» en la documentación) |
| `/zonas/` | — | `id`, `nombre` |
| `/facturas/` | «Lista de Facturas» | `id_factura`, `folio`, `fecha_emision`, `fecha_vencimiento`, `fecha_pago`, `estado`, `tipo`, `sub_total`, `descuento`, `saldo`, `saldo_nuevo`, `impuestos_total`, `total_cobrado`, `total`, `referencia`, `forma_pago {id, nombre}`, `cajero`, `zona`, `cliente {usuario, nombre, cedula, rfc…}`, `articulos[] {descripcion, cantidad, precio}`. **Exige un filtro de fecha**; sin él, solo los últimos 3 meses de emisión. Filtro `estado`: 1 Pendiente de Pago, 2 Pagada, 3 Cancelada, 4 En Revisión, 5 Se Transfirió |
| `/formas-de-pago/` | «Formas de Pagos Facturas» | `id`, `nombre` |

Lo que **no** trae la API (confirmado por ausencia en la especificación):

- **Pagos** como lista: no hay `GET` de pagos. Solo lo pagado dentro de cada factura (`fecha_pago`, `total_cobrado`, `forma_pago`, `referencia`).
- **Promesas de pago**: solo `POST /promesa-pago/` (crear). No se pueden leer.
- **Redes IPv4 / pools** del router: no hay endpoint (solo `/ips-disponibles/...`, IPs libres).
- **Credenciales del router** (usuario y clave de la API de MikroTik, secreto RADIUS): no vienen.
- **Notas de crédito, abonos sueltos, movimientos de saldo**: no vienen.
- **Servicio de la factura**: la factura dice el cliente (`cliente.usuario`) pero no el `id_servicio` (en `Article.yaml` el campo `servicio` está comentado). Como en WispHub cada `usuario` es un servicio, se enlaza por `usuario`.

Sin confirmar (el adaptador no lo adivina):

| Dato | Duda | Qué hace el adaptador |
| --- | --- | --- |
| `clientes[].estado` | El filtro es numérico (1–4); la respuesta es `string` sin ejemplos | Acepta `1`–`4` y los textos `Activo`, `Suspendido`, `Cancelado`, `Gratis` (sin tildes ni mayúsculas); otro valor → servicio omitido con el valor |
| `facturas[].estado` | Igual: filtro 1–5, respuesta `string` | Acepta `1`–`5` y `Pendiente de Pago`, `Pagada`, `Cancelada`, `En Revision`, `Se Transfirio`; otro → omitida |
| `facturas[].tipo` | Entero sin valores documentados | Solo al archivo; no decide nada |
| `clientes[].saldo` | ¿Positivo = debe o a favor? El endpoint `/saldo/` dice «saldo pendiente» | No es la fuente del saldo: el saldo del origen es lo pendiente de sus facturas; si `saldo` no coincide, aviso con los dos montos (como `clients.balance` de SmartISP) |
| `password_servicio` | El esquema lo devuelve en la lista (no en el detalle); no sabemos si viene en claro, vacío o enmascarado | Se usa si parece una clave (texto sin espacios, ≤ 64); vacío o enmascarado (`***`, solo `*`) → sin clave, con el aviso «clave PPPoE pendiente» en el reporte (§5) |
| `nombre` | ¿Incluye apellidos? (el perfil trae `apellidos` aparte) | Se usa tal cual |
| `plan_internet.tipo` | Valores no documentados | `pppoe` (sin distinguir mayúsculas) → detalle PPPoE y servicios PPPoE; `queue`, `simple queue`, `cola`… → detalle de cola y servicios por IP estática; otro → plan omitido con el valor |
| `/router/` | La documentación lo llama «router wifi» pero los clientes apuntan a `router {id, nombre}` | Se toman como los routers del ISP; `ip` = host y `nas_ip` |
| «Se Transfirió» | La deuda pasó a otra factura (respuesta 5 del PM) | Solo archivo: no se cuenta |
| «En Revisión» | Deuda pendiente (respuesta 5 del PM) | Entra pendiente, con aviso |
| «Gratis» | Servicio sin cobro (respuesta 6 del PM) | Entra activo en el plan «Cortesía · <plan>» a precio 0, con la velocidad y el perfil de su plan; lo crea la importación si no existe |
| `total_cobrado` en una pendiente | ¿Abono parcial? | Pendiente = total − `total_cobrado` (acotado a [0, total]); el abono entra como pago histórico si trae `fecha_pago` |
| Límite de peticiones | No publicado | Pausa entre páginas (`WISPHUB_PAUSA_MS`), reintentos con espera para 429 y 5xx (respeta `Retry-After`) |

Exportación (confirmado): la lista de clientes se descarga a Excel o CSV con las columnas que el usuario active (ID, Usuario, Servicio, Estado, Plan, Router, Dirección, Teléfono, Saldo, Fecha Cancelación, Estado Facturas, Plan Precio, Pagos Pendientes…). No trae clave PPPoE ni el detalle de facturas y pagos: sirve para `--origen=csv --sistema=wisphub` cuando no hay clave de API.

### 2.2 SmartISP

Fuentes públicas:

- Documentación de la API: https://api.smartisp.us/ («SmartISP API v1.0»). URL base: `http://<su-instalación>/api/SmartIPS-v1/` (cada ISP tiene **su propia instalación**). Clave en «Config / SmartISP API»; la tabla de la documentación la pone en la cabecera `Authorization` y el ejemplo de curl en `X-Authorization` (**sin confirmar** cuál).
- Sitio: https://www.smartisp.us/ (menciona importar desde Excel e integraciones por API con Alegra, Contifico y Perseo).
- Lo que ya tenemos: el esquema real de la base (`scripts/importacion/esquemas/smartisp.sql`, 112 tablas) y los diagnósticos con datos reales (`docs/importacion/mapeo-smartisp.md`).

Endpoints de lectura publicados (confirmado): `GET plans`, `GET routers` (con `login` y `password` **cifrada**), `GET get-user/{dni}` (cliente con sus facturas y servicios, buscado por DNI), `GET getInvoiceCliente/{num_bill}`, `GET InvoiceClientStatus3/{userId}` (impagas), `GET InvoiceClientStatus1/{userId}` (pagadas). El menú muestra «List Clients» pero **no tiene contenido** en la documentación (sin confirmar que exista). Sin paginación documentada.

Lo que no trae: lista completa de clientes (sin confirmar), pagos (`payment_news`), redes (`address_routers`), secreto RADIUS, saldo a favor como movimiento.

**Decisión de diseño:** SmartISP se importa **por el volcado SQL** (lo que ya está en `main` y está confirmado con datos reales). La API publicada sirve para consultar cliente por cliente (por DNI), no para migrar una base: no lista clientes ni pagos. Se reabre si SmartISP confirma un endpoint de lista paginada.

**Hallazgo (respuesta 1 del PM: se completa desde el router, §5):** el ejemplo de la API muestra `client_services.pass_hot` con 88 caracteres en base64 (`Iu8laQX…YnnNA==`), el mismo formato que `routers.password`, que ya sabemos cifrada. Desde el 2026-12-03 el adaptador del volcado no usa una `pass_hot` con esa forma (ni vacía): la marca como clave pendiente y la importación la toma del `/ppp secret` del router. La consulta S2-8 de `docs/importacion/diagnostico2-smartisp.sql` (solo longitudes y forma, nunca el valor) dice cuántas vienen así en la copia real.

### 2.3 Resumen por entidad

| Entidad | Mikrowisp (volcado) | SmartISP (volcado) | WispHub (API) |
| --- | --- | --- | --- |
| Routers | sí (credenciales cifradas: pendientes) | sí (clave cifrada: pendiente; secreto RADIUS sí) | id, nombre, IP; sin credenciales ni secreto |
| Redes IPv4 | sí | sí | **no** (§4.3) |
| Planes | sí | sí | sí (detalle exige «Agregar Registros») |
| Zonas | sí | sí | sí |
| Clientes | sí | sí | uno por servicio; aviso de los que comparten DPI o NIT |
| Servicios PPPoE | sí, con clave | sí; la cifrada o vacía se completa desde el router | sí; la vacía o enmascarada se completa desde el router |
| IPs, MAC | sí | sí | sí |
| Facturas | todas | todas | todas, por ventanas de fecha (§4.2) |
| Pagos | sí, uno por pago | sí | **no** como lista: uno por factura cobrada |
| Saldo a favor | sí | `wallet_balance` | del CSV que sube el ISP (`--saldos-a-favor`) |
| Promesas vigentes | sí | **no** (solo `POST`) | **no** (solo `POST`) |

## 3. SmartISP por API (solo diseño)

Si SmartISP confirma una lista de clientes paginada, el adaptador `origenes/smartisp_api.ts` haría: `plans`, `routers`, la lista de clientes, y por cliente `get-user/{dni}` (trae facturas y servicios). Los pagos no se pueden leer: cada factura pagada entraría como `saldada_en_origen` (sin pago), y los abonos parciales se perderían (el saldo inicial los compensa, con su diferencia en el reporte). La clave de la API del router y `pass_hot` vienen cifradas: credenciales y claves pendientes (§5). Hasta entonces: volcado SQL.

## 4. WispHub por API (implementado)

### 4.1 Lectura

`origenes/wisphub_api.ts` (cliente HTTP, solo `GET`; cualquier otro método es un error de programación):

1. `GET /clientes/`, `/plan-internet/`, `/router/`, `/zonas/`, `/formas-de-pago/` página por página (`limit` 200 y `offset` hasta `count`; si WispHub devuelve menos por página, se sigue igual). Sin el permiso «Formas de Pagos Facturas» se sigue: el nombre ya viene en cada factura.
2. Por cada plan, su detalle (`/plan-internet/pppoe/{id}/` o `/queue/{id}/` según `tipo`). 403 o 404 en un detalle: el plan queda sin precio ni velocidades y se omite con el motivo (los servicios de ese plan salen en «planes sin equivalente», o se mapean con `equivale_a` en un CSV).
3. `GET /facturas/?fecha_emision__range_0=<desde>&fecha_emision__range_1=<hasta>` por **ventanas de un mes** desde `--desde` (por defecto, la `fecha_instalacion` más antigua de los clientes; sin ninguna, error que pide `--desde`) hasta hoy. Una factura repetida entre ventanas se toma una vez.
4. Reintentos: 429 y 5xx hasta 5 veces con espera exponencial (respeta `Retry-After`); 401 → «la clave de API no es válida»; 403 → «al usuario de la clave le falta el permiso X de WispHub» (el nombre del permiso de la tabla de §2.1). Tiempo máximo por petición: 30 s.
5. Cada endpoint es una **tabla del origen** para el archivo (`clientes`, `plan_internet`, `plan_internet_detalle`, `router`, `zonas`, `formas_de_pago`, `facturas`): los objetos anidados se guardan como JSON en su columna; `password_servicio`, `password_cpe`, `password_router_wifi` y `password_ssid_router_wifi` como `***`.

La clave de API nunca sale en logs, errores, reporte ni archivo.

### 4.2 Traducción (`origenes/wisphub.ts`)

| Canónico | WispHub | Notas |
| --- | --- | --- |
| routers | `router`: `id`, `nombre`, `ip` → host y `nas_ip` | Sin credenciales: `router_sin_credenciales` (cargarlas en el panel) |
| redes | — | §4.3 |
| planes | `plan_internet` + detalle: `precio`, `bajada`, `subida`, `perfil` → `perfil_ppp` | Velocidades `10M`/`512k` las entiende el formato canónico |
| clientes | `clientes`: id = `id_servicio`; `nombre`; `nit` = `rfc` o, sin él, `cedula`; `nombre_fiscal` = `razon_social`; `email`; `telefono`; `direccion` (+ `localidad`, `ciudad`); `coordenadas`; `zona.nombre`; `tipo` = `empresa` si `tipo_persona` dice moral/jurídica, si no `persona` | Un cliente por servicio; aviso por cliente que comparte DPI (`cedula`) o NIT (`rfc`) con otros, para unirlos a mano |
| servicios | id y cliente = `id_servicio`; `router.id`; `plan_internet.id`; `tipo_conexion` del tipo del plan; `user_ppp` = `cliente_rb`; `pass_ppp` = `password_servicio`; `ip`; `mac` = `mac_cpe`; `fecha_instalacion`; `estado` | Cancelado → retirado (no se importa, sus facturas sí); `precio_plan` distinto del plan → aviso |
| facturas | id = `id_factura`; cliente y servicio = el `id_servicio` del `cliente.usuario`; `periodo` = mes de `fecha_emision`; `total`; pagado (abajo); `vence` = `fecha_vencimiento`; `emitida` = `fecha_emision`; `concepto` = descripciones de `articulos` (o `folio`) | `usuario` que no está en `clientes` → omitida con el usuario |
| pagos | uno por factura con `total_cobrado` > 0 y `fecha_pago`: id `f<id_factura>`, monto = `total_cobrado` (acotado al total), `metodo` = `forma_pago.nombre` | Pagada sin `total_cobrado` → sin pago: entra `saldada_en_origen` |
| saldos | CSV del ISP (`--saldos-a-favor`): `cliente_id` (= `id_servicio`) y `saldo_a_favor` > 0 | Saldo del origen = pendiente − a favor; la diferencia entra por `RegistrarSaldoInicial` (negativo = anticipo). Sin CSV, lo pendiente de las facturas; `clientes.saldo` solo se compara (aviso). Nunca se adivina |
| promesas | — | No se pueden leer |

Estados de factura: Pendiente de Pago → pendiente (pagado = `total_cobrado` acotado); Pagada → pagada (pagado = total); En Revisión → pendiente con aviso; Cancelada → solo archivo; Se Transfirió → solo archivo, no se cuenta.

### 4.3 Redes IPv4

WispHub no las publica y el núcleo omite el servicio cuya IP no cae en una red del router (importarlo le daría otra IP). Dos caminos, a elección del operador:

- **Recomendado:** crear las redes en ArgosIsp antes de la corrida (al adoptar el router o a mano); el núcleo las busca en `network.redes_ipv4`.
- `--inferir-redes=<prefijo>` (p. ej. `24`): el adaptador agrupa las IPs de los servicios de cada router en redes de ese prefijo, con aviso «red inferida» por cada una. Nunca por defecto.

### 4.4 Uso

```sh
pnpm importar --origen=wisphub --dry-run --salida=reporte/                  # con la conexión guardada de la empresa (§6)
pnpm importar --origen=wisphub --desde=2021-01-01 --inferir-redes=24 --dry-run
pnpm importar --origen=wisphub --saldos-a-favor=saldos.csv --dry-run         # con los saldos a favor del ISP
pnpm importar --origen=wisphub --empresa=<id|nit>                            # real
pnpm importar --origen=wisphub --aceptar-claves-nuevas                       # real aunque haya routers sin agregar (§5)
```

`--fuente` no aplica a `wisphub` (se lee de la API). Variables: `WISPHUB_PAUSA_MS` (pausa entre peticiones, por defecto 200), `WISPHUB_PERMITIR_HTTP=true` solo para el simulado de pruebas.

## 5. Claves PPPoE (implementado)

| Origen | ¿Se puede recuperar del origen? |
| --- | --- |
| Mikrowisp | Sí: `tblservicios.ppppass` o `radcheck` (`Cleartext-Password`) |
| SmartISP | No si `pass_hot` viene cifrada (base64 de 44 caracteres o más que termina en `=`) o vacía |
| WispHub | Sí si `password_servicio` viene en claro; no si viene vacía o enmascarada |

Sin la clave real, `CrearServicio` genera una nueva y el equipo del cliente (que tiene la vieja) deja de conectarse. Por eso, **flujo del PM** («primero se agrega el router y luego se migra»):

1. **Agregar el router a ArgosIsp**: su túnel WireGuard y su API REST alcanzable, con un usuario de la API con la política `sensitive` (sin ella RouterOS no devuelve las claves). El administrador elige su `modo_seguridad` (`radius` o `api`, `contratos/pppoe-local.md`) al agregarlo.
2. **Importar**: ArgosIsp lee el `/ppp secret` de cada router ya agregado que tenga servicios con la clave pendiente y completa cada una por su `name` (sin distinguir mayúsculas). Solo lectura: nunca escribe en el router.
3. **El administrador mantiene o elige el modo del router.** La importación **nunca** cambia `modo_seguridad` ni sugiere uno: deja el que el router tiene en ArgosIsp, y un router que crea la propia corrida queda con el del origen (`radius` por defecto en el formato canónico). En modo `api`, ArgosIsp administra después los `/ppp secret` en el propio router.

Cómo lo hace (`importador.ts`, `secretos_router.ts`, `origenes/claves.ts`):

- El adaptador marca `clave_pendiente` en cada servicio PPPoE con la clave vacía, enmascarada o cifrada, con un aviso por servicio que nunca lleva la clave.
- Después de los routers, `clavesDeRouters` agrupa esos servicios por router. Un router creado por la misma corrida **no está agregado**. Para cada router ya agregado lee `GET /rest/ppp/secret` (`lectorSecretosRouterOS`); estados `listo`, `no_agregado`, `sin_credenciales`, `inalcanzable` y `sin_permiso`.
- El reporte trae `claves_routers[]` (`router_origen`, `router_id`, `nombre`, `estado`, `motivo`, `servicios`, `del_router`, `sin_clave`), una línea por router en el texto y en `diferencias.csv` (`claves_pendientes` o `claves_sin_secret`): «router X: no está agregado a ArgosIsp (agregarlo con su túnel WireGuard y su API REST antes de importar); N de M servicios quedarían sin clave PPPoE utilizable».
- **En seco** solo avisa. **En real**, si algún router no `listo` deja servicios sin clave, la corrida falla antes de crear servicios (`ClavesPendientes`, nada se guarda), salvo `--aceptar-claves-nuevas`.
- Servicio nuevo: con la clave del router, `CrearServicio` la recibe y la cifra (lo mismo que hará `servicios.fijar_clave_importada` para los ya creados). Sin secret en un router `listo`: clave nueva, en `diferencias.claves_nuevas` (llevarla por el ACS y, si no hay, en visita).
- Servicio ya importado (otra corrida, antes de agregar el router): si su clave no es la del router, se escribe con `servicios.fijar_clave_importada` (A1, 2026-12-03): `{ servicio_id, pass_ppp, origen }`; solo admin o el sistema (el importador), sin ruta HTTP; exige el vínculo en `core.ids_externos` con ese `origen` (422 `servicio_no_importado`) y un PPPoE no retirado; cifra con `cifrar()`, incrementa `version`, diff `pass_ppp: ***` en `audit.cambios` y emite `servicio.config_cambiada` con `campos: ['credenciales']` y `motivo: 'clave_importada'`: **`coa` no desconecta** (es la clave que ya usa el CPE) y RouterOS reescribe el secret con el mismo valor. Nunca pisa una clave cambiada a mano: si `audit.cambios` tiene `clave_ppp_cambiada` del servicio (`servicios.editar`), 409 `clave_cambiada_a_mano`. El reporte separa `diferencias.claves_fijadas` (escritas) de `diferencias.claves_por_fijar` (rechazadas, con `motivo`). No toca `modo_seguridad`.
- Sin captura de claves por PAP en `aaa` (descartada por el PM).

## 6. Credenciales de la conexión (implementado)

Tabla `importacion.conexiones_origen` (A6): una conexión por empresa y sistema.

| Columna | Qué es |
| --- | --- |
| `id`, `empresa_id`, `sistema` (`wisphub`) | únicos (`empresa_id`, `sistema`) |
| `url` | base de la API (por defecto `https://api.wisphub.net`; `https` obligatorio salvo `WISPHUB_PERMITIR_HTTP`) |
| `api_key_cifrada` | `cifrar()` de `#shared/cifrado` (AES-256-GCM, `v1.<iv>.<tag>.<datos>`). Nunca vuelve por la API |
| `version` | 409 `conflicto_version` |
| `probado_en`, `prueba_ok`, `prueba_error` | última prueba; se borran al cambiar URL o clave |

Acciones (permiso = nombre):

| Acción | Ruta | Qué hace |
| --- | --- | --- |
| `importacion.ver_conexiones` | `GET /api/v1/importacion/conexiones` | Conexiones de la empresa activa, sin la clave (`tiene_clave: true`) |
| `importacion.guardar_conexion` | `PUT /api/v1/importacion/conexiones/:sistema` | Crea o edita la de la empresa activa: `url`, `api_key` (omitida = se conserva), `version` (obligatoria al editar). Diff en `audit.cambios` con la clave como `***` |
| `importacion.probar_conexion` | `POST /api/v1/importacion/conexiones/:sistema/probar` | `GET /clientes/?limit=1` con la clave guardada; guarda resultado, cantidad de servicios y latencia. Errores de WispHub como 200 con `ok: false` y el motivo |

Sin eventos: es configuración que solo lee el importador (nadie la consume). Si alguien la necesita, se agrega `importacion.conexion_cambiada` al catálogo.

## 7. Qué necesita el panel (sin pantallas todavía)

Tablero `OperConfigImportar` (hoy solo Mikrowisp):

1. **Paso «Origen»**: tres tarjetas, Mikrowisp (sube `.sql`), SmartISP (sube `.sql`) y WispHub (conexión). Para WispHub: URL, clave de API (campo de contraseña; «guardada» si ya hay), botón «Probar» con el resultado («Conectado: 1,234 servicios en 0.8 s» o el motivo), la fecha «Traer facturas desde» y el CSV opcional «Saldos a favor». Texto de ayuda de la clave (respuesta 7 del PM, el mismo del manual `docs/importacion/wisphub.md`):

   > Cree en WispHub un usuario de personal solo para ArgosIsp con los permisos «Lista de Clientes», «Lista de Facturas», «Formas de Pagos Facturas», «Planes de Internet» y «Agregar Registros» (WispHub lo exige para leer el detalle de los planes), y genere con él la clave de API («Generar Mi APIKey» en la Lista de Personal). WispHub permite una sola clave por empresa y la muestra una sola vez. ArgosIsp solo lee: nunca escribe en WispHub.
2. **Antes de importar**: la lista de routers del origen con su estado en ArgosIsp (agregado y alcanzable o no) y cuántos servicios quedarían sin clave PPPoE utilizable (§5). Nunca un botón de cambiar el modo del router.
3. **Paso «Qué traer»**: igual para todos, con lo que el origen no trae marcado como «no disponible en WispHub» (pagos sueltos, promesas, redes) y la opción «Inferir redes /24».
4. **Paso «Revisar»**: el reporte de la corrida en seco (resumen por entidad, dinero, cuadre de saldos, `claves_routers`, `claves_nuevas`, `ips_fuera_de_red`, diferencias con su acción).
5. **Paso «Importar»** (con la casilla «Aceptar claves nuevas» solo si hay routers sin agregar) y lista de corridas.

### 7.1 API del panel (implementada; tableros `Pend1203Importar*`, PM 3 dic 2026)

Todo solo admin; la empresa es la activa (`X-Empresa-Id`).

| Acción | Ruta | Qué hace |
| --- | --- | --- |
| `importacion.subir_archivo` | `POST /importacion/archivos?tipo=volcado\|saldos_a_favor` (multipart, campo `archivo`) | Escribe el archivo en el almacenamiento compartido mientras llega (`COMPROBANTES_DIR/importacion/`, CLAUDE.md §14) → `201 ArchivoImportacion { id, tipo, nombre, tamano, sha256, subido_en }`. Volcado hasta `IMPORTACION_VOLCADO_MAX_MB` (2048), CSV hasta 5 MB (`413 archivo_muy_grande`). CSV sin columnas o sin filas: `422` en `archivo`. Un archivo sirve para la vista previa y para la real |
| `importacion.correr` | `POST /importacion/corridas` (`Idempotency-Key`) | `{ origen: mikrowisp\|smartisp\|wisphub, en_seco, desde?, inferir_redes?, aceptar_claves_nuevas?, volcado_id?, saldos_a_favor_id? }` → `202 { id, estado: en_cola }`. Mikrowisp y SmartISP piden `volcado_id`; `desde`, `inferir_redes` y `saldos_a_favor_id` solo WispHub (`422` en el campo). `409 importacion_en_curso` (una activa por empresa), `409 wisphub_sin_conexion`. **Sin opción de modo del router: la importación nunca lo cambia** |
| `importacion.ver_corridas` | `GET /importacion/corridas?estado=&cursor=&limit=` | `{ data: CorridaImportacion[], nextCursor }`, la más nueva primero, sin el reporte completo |
| `importacion.ver_corridas` | `GET /importacion/corridas/:id` | `CorridaImportacionDetalle`: lo de la lista más `reporte` (el JSON de `pnpm importar --reporte`). 404 de otra empresa |

`CorridaImportacion`: `estado` (`en_cola`, `corriendo`, `terminada`, `fallida`); para la isla, `fase` (`leyendo`, `routers`, `redes`, `planes`, `zonas`, `clientes`, `servicios`, `facturas`, `pagos`, `saldos`, `promesas`, `cuadre`), `fase_detalle` (WispHub: qué va leyendo), `fase_hechos` y `fase_total` de la fase en curso (`fase_total: null` = barra indeterminada; se llamaban `hechos` y `total` hasta el 4 dic, renombrados para que no parezcan dinero), `avance_en`; `error { codigo, mensaje }` solo en `fallida` (`claves_pendientes`: una real con routers que dejarían servicios sin clave y sin `aceptar_claves_nuevas`; `interrumpida`: el worker murió; `archivo_no_disponible`; `wisphub_*`; `error`). Una real fallida no guardó nada. `resultado` (al terminar): `resumen`, `saldos`, `dinero`, `claves_routers[]`, `claves_nuevas[] { servicio_origen, servicio_id (null en seco), router_origen, user_ppp, entrega: acs\|visita, motivo }` (`entrega`: `acs` si la empresa tiene el ACS operativo con PPPoE por ACS; si no, `visita`), `claves_fijadas`, `claves_por_fijar[]`, `sin_clave` (servicios que quedarían con clave nueva), `mismo_documento[] { tipo: dpi\|nit, documento, clientes_origen[] }` (nunca se unen solos; respuesta 3) y `errores_csv[] { linea, cliente_origen, mensaje, aviso }`. `wisphub { clave_guardada }` (solo WispHub; nunca la clave) dice si la empresa tiene la clave de API guardada. `desde` es una fecha `AAAA-MM-DD` (`format: date`).

La corre `importacion-worker` (cola BullMQ `importacion`, `node ace importacion:worker`): un advisory lock por corrida, una corrida a la vez por instancia, y cada 30 s (`importacion.pendientes`) lo que Redis perdió o quedó `corriendo` sin dueño. Las acciones del importador se auditan con la persona que pidió la corrida, canal `worker`. Sin eventos nuevos.

### 7.2 «Otro sistema · Excel o CSV» (implementada; tableros `Pend1210ImportarCsv*`, PM 10 dic 2026)

Decisiones del PM (10 dic): Excel (.xlsx) y CSV, un archivo por entidad; se pide el sistema de origen (Mikrowisp, SmartISP, WispHub u «Otro» con su nombre en `[a-z0-9_]`), que es la clave de idempotencia; las filas con problemas no entran y el resto sí; solo se detiene si falta un archivo obligatorio o una columna obligatoria; punto decimal de fábrica y coma por archivo (como `--decimal`); 50 MB por archivo. Mismos permisos que §7.1 (solo admin). Todo por la empresa activa (`X-Empresa-Id`).

**1. Plantillas.** `GET /importacion/plantillas` (`importacion.subir_archivo`) → `200 application/zip`, `Content-Disposition: attachment; filename="plantillas-importacion.zip"`: `routers.csv`, `redes.csv`, `planes.csv`, `clientes.csv`, `servicios.csv`, `facturas.csv`, `saldos.csv`, `pagos.csv`, `promesas.csv` (encabezado + una fila de ejemplo, UTF-8 con BOM) y `LEEME.md` (cada columna, generado de `COLUMNAS`, la misma definición que valida). Obligatorios: routers, planes, clientes, servicios.

**2. Sistemas ya usados.** `GET /importacion/sistemas` (`importacion.ver_corridas`) → `{ data: SistemaImportacion[], nextCursor: null }`, por orden alfabético:

```ts
SistemaImportacion {
    sistema: string                       // gestion_pro
    nombre: string | null                 // «Gestión Pro» (el último sistema_nombre que se dio)
    ultima_importacion: { corrida_id, origen, terminada_en } | null   // real terminada desde el panel
    ultima_vista_previa: { corrida_id, origen, terminada_en } | null
    importado: boolean                    // ya entró algo (panel o consola): lo mismo no se duplica
}
```

Aviso «Ya importaste de «Gestión Pro» el 2 dic (corrida #5)» = `ultima_importacion`; si es null e `importado` es true, entró por consola. También `GET /importacion/corridas?sistema=gestion_pro`.

**3. Subir cada archivo.** `POST /importacion/archivos?tipo=csv&entidad=<entidad>[&decimal=punto|coma]` (multipart, campo `archivo`; `importacion.subir_archivo`). `entidad` ∈ routers, redes, planes, clientes, servicios, facturas, saldos, pagos, promesas. Se escribe en el almacenamiento compartido mientras llega (`COMPROBANTES_DIR/importacion/<empresa>/…`, CLAUDE.md §14). Acepta .csv (UTF-8 con o sin BOM o Windows-1252; coma o punto y coma; RFC 4180) y .xlsx (la hoja que se llama como la entidad, p. ej. «clientes» o «Clientes», o la primera con datos; la primera fila con algo es el encabezado; celdas numéricas y fechas de Excel se leen tal cual). → `201 ArchivoImportacionRevisado`:

```ts
ArchivoImportacionRevisado {
    id, tipo: 'csv', nombre /* clientes.xlsx */, tamano, sha256, subido_en,
    entidad: 'clientes', formato: 'csv' | 'xlsx', hoja: string | null, filas: number,
    revision: {
        decimal: 'punto' | 'coma'
        filas: number
        columnas: string[]                 // encabezado en minúsculas
        columnas_faltantes: string[]       // obligatorias que no están → «Faltan columnas»
        columnas_desconocidas: string[]    // se ignoran → «Listo con aviso»
        filas_con_problemas: number        // no entrarían → «Filas con problemas»
        filas_con_avisos: number           // entrarían sin un dato
        montos_ambiguos: number            // «1,250» con punto: sugerir «¿viene con coma decimal?»
        problemas: ProblemaFormatoImportacion[]   // los primeros 200
        problemas_cuantos: number
    }
}
```

Con `columnas_faltantes` no vacía el archivo se guarda igual (la fila de la pantalla dice «Faltan columnas» y «Subir otra vez»); `problemas` no repite las filas a las que solo les falta esa columna. Errores: `413 archivo_muy_grande` (más de 50 MB; no queda nada), `422` en `archivo` (ilegible, .xls de Excel 97, sin encabezado o sin filas), `422` en `entidad` (falta con `tipo=csv` o viene con otro tipo). Los tipos `volcado` y `saldos_a_favor` vuelven con `revision: null` y los campos nuevos en null.

**Cambiar el decimal de un archivo** («Decimales» de su fila): `GET /importacion/archivos/:id/revision?decimal=coma` (`importacion.subir_archivo`; solo lee) → el mismo `ArchivoImportacionRevisado` revisado con ese separador. 404 si no es un archivo `csv` de la empresa activa.

**4. Correr.** `POST /importacion/corridas` (`importacion.correr`, `Idempotency-Key`), en seco o real con el mismo núcleo `importar()`:

```json
{
    "origen": "csv",
    "en_seco": true,
    "sistema": "gestion_pro",
    "sistema_nombre": "Gestión Pro",
    "archivos": { "routers": 41, "planes": 42, "clientes": 43, "servicios": 44, "facturas": 45 },
    "decimal": { "general": "punto", "archivos": { "facturas.csv": "coma" } },
    "aceptar_claves_nuevas": false
}
```

- `sistema` obligatorio (`^[a-z0-9_]{1,40}$`): `mikrowisp`, `smartisp`, `wisphub` (archivos que salieron de ese sistema: con los mismos ids, lo ya importado de su volcado o API no se duplica) o el de «Otro». `sistema_nombre` opcional (hasta 80), solo para mostrar.
- `archivos`: entidad → id de un archivo `tipo=csv` de esa entidad y de la empresa activa. `decimal.archivos` va por nombre de plantilla (`facturas.csv`, también si se subió `facturas.xlsx`); el del archivo manda sobre el general; por defecto punto.
- `422 importacion_incompleta` (no se guarda nada) si falta routers, planes, clientes o servicios (`errors[] { field: "archivos.servicios", rule: "required" }`) o una columna obligatoria (`{ field: "archivos.clientes", rule: "columnas", message: "Faltan columnas obligatorias en clientes.csv: nombre" }`). `422 validacion` por campo: sin `sistema`, nombre inválido, archivo de otra empresa o de otra entidad (`archivos.<entidad>`), `volcado_id`/`desde`/`inferir_redes`/`saldos_a_favor_id` con csv; y `archivos`, `decimal`, `sistema_nombre` o un `sistema` distinto del origen con los demás orígenes.
- Las filas con problemas **no** la detienen: no entran (nunca un monto dudoso como 0) y el resto sí. `409 importacion_en_curso` y la isla, igual que §7.1 (`fase: leyendo` con `fase_detalle` = el archivo que va leyendo).

**5. Corrida** (`CorridaImportacion`, también para los otros orígenes): `sistema` (en los demás = el origen), `sistema_nombre`, `archivos: { <entidad>: ArchivoImportacion } | null` (solo los subidos) y `decimal: { general, archivos: { "facturas.csv": "coma" } } | null` (solo los que difieren del general). En `resultado`:

```ts
problemas_formato: ProblemaFormatoImportacion[]   // todas en GET /corridas/:id; las primeras 100 en la lista
problemas_formato_cuantos: number
por_archivo: Array<{
    archivo: 'facturas.csv'          // o la tabla del volcado
    entidad: 'facturas' | null
    nombre: 'facturas.xlsx' | null   // como se subió (solo csv)
    leidas, entran /* creadas + existentes + al_saldo */, creadas, existentes, al_saldo,
    solo_archivo, omitidas, con_problemas /* omitidas por formato */, con_avisos
}>

ProblemaFormatoImportacion {
    archivo: string            // facturas.csv
    entidad: Entidad | null
    linea: number              // línea del CSV o fila de la hoja (1 = encabezado)
    id_origen: string | null
    columna: string | null     // null en problemas de un volcado o de la API
    valor: string | null       // tal como vino ("" si faltaba)
    motivo: string             // por qué, sin repetir columna ni valor
    codigo: 'falta_dato' | 'monto_ambiguo' | 'monto_ilegible' | 'monto_negativo' | 'monto_decimales'
          | 'fecha_invalida' | 'ip_invalida' | 'red_invalida' | 'mac_invalida' | 'correo_invalido'
          | 'coordenadas_invalidas' | 'velocidad_invalida' | 'valor_no_permitido'
          | 'columna_desconocida' | 'otro'
    omitida: boolean           // true «No entra»; false «Entra sin ese dato»
}
```

`por_archivo` sale de `reporte.tablas` (cuadre por tabla: leídas = creadas + existentes + al_saldo + solo_archivo + omitidas). «Descargar la lista (CSV)» se arma con `problemas_formato` del detalle. Un archivo que no se subió no sale en `por_archivo` («No subiste redes.csv»).

**Consola.** Las mismas reglas valen para `pnpm importar --origen=csv`: un archivo obligatorio o una columna obligatoria que falta detiene la lectura con la lista (antes cada fila salía omitida con «Falta <columna>»).

## 8. Errores del adaptador WispHub

| Código | Cuándo |
| --- | --- |
| `wisphub_sin_conexion` | La empresa no tiene conexión guardada |
| `wisphub_clave_invalida` | 401 |
| `wisphub_permiso` | 403 (nombra el permiso de WispHub que falta) |
| `wisphub_no_disponible` | 5xx o 429 tras los reintentos, o tiempo agotado |
| `wisphub_respuesta_invalida` | JSON sin `results` o con una forma que no es la documentada |
| `wisphub_sin_desde` | No hay `--desde` ni `fecha_instalacion` para empezar las facturas |

## 9. Preguntas para el PM

1. **SmartISP: ¿la clave PPPoE (`pass_hot`) está cifrada?** El ejemplo público lo sugiere. Pido correr la consulta S2-8 de `diagnostico2-smartisp.sql` en la copia real. Si sí: ¿la sacamos del `/ppp secret` de cada router (§5.2)?
2. **Claves que no se puedan recuperar:** ¿router (`/ppp secret`), ACS/visita, o captura en el primer inicio con PAP (§5.4)?
3. **WispHub: un cliente por servicio o unir por cédula/NIT?** WispHub no tiene «cliente con varios servicios» en la API. Propuesta: uno por servicio (como el origen) y el reporte lista los que comparten cédula para unirlos después en el panel.
4. **WispHub: ¿saldos a favor?** La API no los distingue. Propuesta: el saldo es lo pendiente de las facturas; quien tenga saldo a favor se carga después con un saldo inicial negativo (o un CSV `saldos.csv` con `--origen=csv --sistema=wisphub`).
5. **WispHub: facturas «Se Transfirió» y «En Revisión»:** ¿«Se Transfirió» es deuda que pasó a otra factura (no contar) y «En Revisión» deuda pendiente?
6. **WispHub: servicios «Gratis»:** ¿entran con precio 0 o en un plan «Cortesía»?
7. **Clave de API de WispHub:** es una por empresa y con los permisos de un usuario. ¿El ISP crea un usuario de personal solo para ArgosIsp con los permisos de lectura de §2.1 (más «Agregar Registros», que exige el detalle del plan)?

### Respuestas del PM (2026-12-03): aprobadas las 7 recomendaciones

1. **SmartISP, `pass_hot` cifrada:** la clave se toma del `/ppp secret` de cada router. Orden: primero se agrega el router y luego se importa (§5). Implementado.
2. **Clave que no se puede recuperar:** primero el `/ppp secret` del router, después el ACS, después visita técnica. **Sin captura por PAP** (avisado a A2). Implementado lo del router; ACS y visita son operación (`claves_nuevas`).
3. **WispHub:** un cliente por servicio; el reporte avisa de los clientes que comparten DPI o NIT para unirlos a mano. Implementado.
4. **Saldo a favor de WispHub:** de un CSV que sube el ISP, como saldo inicial a favor por `RegistrarSaldoInicial`. Nunca se adivina. Implementado (`--saldos-a-favor`).
5. **«Se Transfirió»** no se cuenta (la deuda pasó a otra factura); **«En Revisión»** es deuda pendiente. Implementado.
6. **«Gratis»:** plan «Cortesía» a precio 0, que la importación crea si falta («Cortesía · <plan>», con la velocidad de su plan). Implementado.
7. **Clave de API de WispHub:** el ISP crea un usuario de personal dedicado a ArgosIsp con permisos de lectura más «Agregar Registros». Documentado en el manual (`docs/importacion/wisphub.md`), en la descripción del endpoint y en el texto de ayuda del panel (§7).

Corrección del PM: el modo del router (`radius` o `api`) lo elige el administrador por router; la importación no lo cambia ni indica que haga falta uno en particular.
