# Importar desde SmartISP y WispHub (A6)

Dueño: A6 (`apps/api/app/importacion/`). Pedido del PM (2026-12-03): además de Mikrowisp, migrar desde **SmartISP** y **WispHub**. Este contrato amplía `contratos/importacion.md` (acciones de A3, idempotencia, modo B, periodos cerrados), que sigue mandando para todo lo financiero.

Estado: diseño aprobado por A6, pendiente de las preguntas al PM (§9). Implementado: el adaptador **WispHub por API** (§4) y su conexión guardada (§6). SmartISP por API queda en diseño (§3).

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
| «Se Transfirió» | ¿El monto pasó a otra factura? | Solo archivo (no suma deuda: evitaría contarla dos veces); pregunta al PM |
| «En Revisión» | Pago reportado sin verificar | Entra pendiente, con aviso |
| «Gratis» | Servicio sin cobro | Entra activo, con aviso (en ArgosIsp: plan o precio 0, decisión del PM) |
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

**Hallazgo (pregunta 1 al PM):** el ejemplo de la API muestra `client_services.pass_hot` con 88 caracteres en base64 (`Iu8laQX…YnnNA==`), el mismo formato que `routers.password`, que ya sabemos cifrada. El adaptador del volcado hoy pasa `pass_hot` tal cual como clave PPPoE. Si en los datos reales también viene cifrada, cada cliente PPPoE importado quedaría con una clave que su equipo no conoce. Hay que correr la consulta nueva S2-8 de `docs/importacion/diagnostico2-smartisp.sql` (solo longitudes y forma, nunca el valor) antes de la importación real; si sale cifrada, `pass_hot` pasa a «clave pendiente» (§5).

### 2.3 Resumen por entidad

| Entidad | Mikrowisp (volcado) | SmartISP (volcado) | WispHub (API) |
| --- | --- | --- | --- |
| Routers | sí (credenciales cifradas: pendientes) | sí (clave cifrada: pendiente; secreto RADIUS sí) | id, nombre, IP; sin credenciales ni secreto |
| Redes IPv4 | sí | sí | **no** (§4.3) |
| Planes | sí | sí | sí (detalle exige «Agregar Registros») |
| Zonas | sí | sí | sí |
| Clientes | sí | sí | uno por servicio (pregunta 3) |
| Servicios PPPoE | sí, con clave | sí; clave **en duda** (pregunta 1) | sí; clave sin confirmar |
| IPs, MAC | sí | sí | sí |
| Facturas | todas | todas | todas, por ventanas de fecha (§4.2) |
| Pagos | sí, uno por pago | sí | **no** como lista: uno por factura cobrada |
| Saldo a favor | sí | `wallet_balance` | **no** confiable (pregunta 4) |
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
| clientes | `clientes`: id = `id_servicio`; `nombre`; `nit` = `rfc` o, sin él, `cedula`; `nombre_fiscal` = `razon_social`; `email`; `telefono`; `direccion` (+ `localidad`, `ciudad`); `coordenadas`; `zona.nombre`; `tipo` = `empresa` si `tipo_persona` dice moral/jurídica, si no `persona` | Un cliente por servicio (pregunta 3) |
| servicios | id y cliente = `id_servicio`; `router.id`; `plan_internet.id`; `tipo_conexion` del tipo del plan; `user_ppp` = `cliente_rb`; `pass_ppp` = `password_servicio`; `ip`; `mac` = `mac_cpe`; `fecha_instalacion`; `estado` | Cancelado → retirado (no se importa, sus facturas sí); `precio_plan` distinto del plan → aviso |
| facturas | id = `id_factura`; cliente y servicio = el `id_servicio` del `cliente.usuario`; `periodo` = mes de `fecha_emision`; `total`; pagado (abajo); `vence` = `fecha_vencimiento`; `emitida` = `fecha_emision`; `concepto` = descripciones de `articulos` (o `folio`) | `usuario` que no está en `clientes` → omitida con el usuario |
| pagos | uno por factura con `total_cobrado` > 0 y `fecha_pago`: id `f<id_factura>`, monto = `total_cobrado` (acotado al total), `metodo` = `forma_pago.nombre` | Pagada sin `total_cobrado` → sin pago: entra `saldada_en_origen` |
| saldos | — | El saldo del origen es lo pendiente de las facturas; `clientes.saldo` solo se compara (aviso) |
| promesas | — | No se pueden leer |

Estados de factura: Pendiente de Pago → pendiente (pagado = `total_cobrado` acotado); Pagada → pagada (pagado = total); En Revisión → pendiente con aviso; Cancelada → solo archivo; Se Transfirió → solo archivo con aviso (pregunta 5).

### 4.3 Redes IPv4

WispHub no las publica y el núcleo omite el servicio cuya IP no cae en una red del router (importarlo le daría otra IP). Dos caminos, a elección del operador:

- **Recomendado:** crear las redes en ArgosIsp antes de la corrida (al adoptar el router o a mano); el núcleo las busca en `network.redes_ipv4`.
- `--inferir-redes=<prefijo>` (p. ej. `24`): el adaptador agrupa las IPs de los servicios de cada router en redes de ese prefijo, con aviso «red inferida» por cada una. Nunca por defecto.

### 4.4 Uso

```sh
pnpm importar --origen=wisphub --dry-run --salida=reporte/                  # con la conexión guardada de la empresa (§6)
pnpm importar --origen=wisphub --desde=2021-01-01 --inferir-redes=24 --dry-run
pnpm importar --origen=wisphub --empresa=<id|nit>                            # real
```

`--fuente` no aplica a `wisphub` (se lee de la API). Variables: `WISPHUB_PAUSA_MS` (pausa entre peticiones, por defecto 200), `WISPHUB_PERMITIR_HTTP=true` solo para el simulado de pruebas.

## 5. Claves PPPoE

| Origen | ¿Se puede recuperar? |
| --- | --- |
| Mikrowisp | Sí: `tblservicios.ppppass` o `radcheck` (`Cleartext-Password`) |
| SmartISP | **Duda**: `pass_hot` parece cifrada (pregunta 1) |
| WispHub | Sin confirmar: `password_servicio` viene en la lista de clientes según el esquema |

Hoy, si `pass_ppp` falta, `CrearServicio` **genera una nueva**, y el equipo del cliente (que tiene la vieja) deja de conectarse al pasar el router a RADIUS de ArgosIsp. Eso no puede pasar en silencio. Diseño:

1. El adaptador marca el servicio sin clave utilizable (vacía, enmascarada o con forma de cifrado) con el aviso «clave PPPoE pendiente» en el reporte (`formato_campo`, una línea por servicio en `diferencias.csv`). Implementado en WispHub; en SmartISP, cuando la pregunta 1 lo confirme. Siguiente: una lista propia `claves_pendientes` en el reporte, por router.
2. **Fuente de respaldo: el router.** WispHub y SmartISP suelen escribir `/ppp secret` en el MikroTik. Antes de pasar un router a RADIUS, ArgosIsp lee `/rest/ppp/secret` por la API REST (lo mismo que ya hace el sondeo de routers sin RADIUS, `contratos/pppoe-local.md`) y completa la clave de cada servicio importado por su `name`, con una acción auditada de A1 (`servicios.fijar_clave_importada`, pedida en `integration/a6.md`). El diff queda como `***`.
3. Si el router no tiene el secreto (el origen usaba su propio RADIUS): la clave nueva se lleva al equipo por el ACS (GenieACS) o en visita, y el router no se migra hasta que no le queden claves pendientes o el PM lo apruebe.
4. Alternativa a decidir (pregunta 2): con PAP, FreeRADIUS recibe la clave en claro; `aaa` podría aceptar el primer inicio de un usuario importado sin clave y guardarla. Es más rápido pero abre una ventana en la que cualquier clave entra para esos usuarios. No se implementa sin decisión del PM y de A2.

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

1. **Paso «Origen»**: tres tarjetas, Mikrowisp (sube `.sql`), SmartISP (sube `.sql`) y WispHub (conexión). Para WispHub: URL, clave de API (campo de contraseña; «guardada» si ya hay), botón «Probar» con el resultado («Conectado: 1,234 servicios en 0.8 s» o el motivo), y la fecha «Traer facturas desde».
2. **Paso «Qué traer»**: igual para todos, con lo que el origen no trae marcado como «no disponible en WispHub» (pagos sueltos, promesas, redes) y la opción «Inferir redes /24».
3. **Paso «Revisar»**: el reporte de la corrida en seco (resumen por entidad, dinero, cuadre de saldos, claves PPPoE pendientes, `ips_fuera_de_red`, diferencias con su acción).
4. **Paso «Importar»** y lista de corridas.

API que falta para los pasos 2 a 4 (siguiente tarea de A6): `POST /importacion/corridas` (`origen`, `en_seco`, opciones) que encola un job de BullMQ con lock por empresa y devuelve el id; `GET /importacion/corridas/:id` con estado y reporte JSON; `GET /importacion/corridas`. Permisos `importacion.correr_en_seco` e `importacion.correr`. Hasta entonces la importación corre por consola.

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
