# Módulo `portal` (A5)

Endpoints públicos y del cliente para `apps/portal`. Rutas en `start/routes/portal.ts`.

## Qué hace

| Endpoint                                 | Acción                                                 | Qué devuelve                                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/quien-soy` (público) | `actions/identificar_por_ip.ts` (`portal.quien_soy`)   | `QuienSoy`: identificado, ip, nombre parcial ("Juan P."), estado, promesa activa, monto adeudado y facturas vencidas (cantidad y total)     |
| `GET /api/v1/portal/estado` (público)    | `actions/consultar_estado_por_ip.ts` (`portal.estado`) | `EstadoPortal`: identificado, estado y monto adeudado. Sin nombre ni IP: la página de corte lo consulta cada 5 s tras un pago o una promesa |

### Identificación en la página de corte: código de corte o IP

Contrato: `.claude/integration/contratos/corte-identificacion.md`. Bug del PM (v1.12.0): el router hace
masquerade hacia el portal y la API veía la IP pública del router (o la de Docker detrás de NPM).

- **Precedencia** (`identificacion.ts`, `identificarOrigen`):
    1. el **código de corte** vigente (`X-Argos-Corte` o `?c=`), que pone el proxy del router en modo `codigo`;
    2. la **IP**, salvo que sea de un router, del servidor (`PORTAL_IPS_SERVIDOR`) o de un proxy (`PORTAL_PROXIES_CONFIABLES`);
    3. si no, `identificado: false` con `motivo`.
- **Códigos** (`codigos_corte.ts`, `core.codigos_corte`): uno por suspensión, de 13 caracteres base32 (65 bits). Los crea o cierra `sincronizarCodigoCorte` dentro de `routeros.aplicar_servicio` / `routeros.reconciliar`, y al crear uno se emite `portal.codigo_corte_emitido` (nunca con el código). Resuelve hasta `PORTAL_CODIGO_CORTE_GRACIA_MIN` (30) minutos después de cerrado.
- **Qué permite:** el código da lo mismo que la IP (nombre parcial, estado, montos, promesa y comprobante). En la auditoría queda `***`, y en `audit.red` el `?c=` también va enmascarado.
- **Límite:** con código vigente se cuenta por código, no por IP; los códigos que fallan cuentan en `PORTAL_LIMITE_CODIGOS_FALLIDOS` por IP.
- `GET /portal/eco-ip` (público): la IP que ve la API y si es de infraestructura. Lo usa el diagnóstico `portal_ip_cliente`.
- **Primer salto por IP (fase 2, `contratos/corte-identificacion.md` §5 ter):** si `GET /portal/destino-corte` identifica a un suspendido por una IP de cliente (túnel WireGuard, LAN del ISP o IPv6, sin NAT) y su empresa no tiene `url_corte`, devuelve también el `codigo` de su suspensión (`portal.codigo_corte.emitir`, `actions/emitir_codigo_corte_ip.ts`: lo reutiliza o lo crea con `portal.codigo_corte_emitido`, y audita solo al crearlo o al marcarlo). Si la IP no está en una sesión PPPoE vigente del servicio, lo marca `entregado_sin_sesion_en` (PORTAL-2): «Ver mi cuenta» con ese código pide lo mismo que por IP. El portal redirige a `/corte?c=`, así el segundo salto puede salir por Internet. La IP de una red registrada solo identifica servicios del router de esa red (`servicioDeLaIp`, desambiguación de IPs repetidas entre routers).
- `GET /servicios/:id/codigo-corte` (`servicios.ver`): estado del código en la ficha, sin el código.

### Acceso por código y portal autenticado (tarea 7)

| Endpoint                                                 | Acción / lectura                                                                  | Qué hace                                                                                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/portal/codigo` (público, límite por IP)    | `actions/solicitar_codigo.ts` (`portal.solicitar_codigo`)                         | Código de 6 dígitos al correo o Telegram **registrado** del cliente, identificado por NIT/CUI, usuario PPPoE o (`por_ip: true`) la IP de origen. 202 `PortalSolicitudCodigo` |
| `POST /api/v1/portal/verificar` (público, límite por IP) | `actions/verificar_codigo.ts` (`portal.verificar_codigo`)                         | Verifica y pone la cookie httpOnly `argos_portal`. 200 `PortalSesion`; 422 `codigo_invalido`                                                                                 |
| `POST /api/v1/portal/salir`                              | `actions/cerrar_sesion.ts` (`portal.cerrar_sesion`)                               | Revoca la sesión y borra la cookie                                                                                                                                           |
| `GET /api/v1/portal/cuenta`                              | `cuenta.ts`                                                                       | Contacto, servicios con estado y saldo                                                                                                                                       |
| `GET /api/v1/portal/facturas`, `/facturas/:id`           | `cuenta.ts`                                                                       | Facturas del cliente (`PortalFactura`, sin datos internos); una ajena responde 404                                                                                           |
| `GET /api/v1/portal/pagos`, `/promesas`                  | `cuenta.ts`                                                                       | Pagos (con depósitos en verificación) y promesas, solo lectura                                                                                                               |
| `PUT /api/v1/portal/contacto`                            | `actions/editar_contacto.ts` (`portal.editar_contacto` → `clientes.editar` de A1) | Correo, teléfono, móvil y canal preferido; diff en `audit.cambios`, 409 por `version`                                                                                        |

Reglas:

- **Destino.** El código va solo a `core.clientes.email` o `telegram_chat_id` (Telegram si es el canal
  preferido y está vinculado, si no correo). La petición no puede elegir destino.
- **Sin enumeración.** Por identificador la respuesta es idéntica exista o no el cliente (la solicitud
  falsa nunca verifica). Un NIT compartido por varios clientes o `CF` no identifica a nadie. Por IP sí
  se informa el destino enmascarado (`m***a@e***.com`) o 422 `no_identificado`/`sin_destino`, porque
  `/corte` ya identifica al cliente por la IP.
- **Código.** `core.portal_codigos`: solo `HMAC-SHA256(APP_KEY, solicitud:código)`, vigencia
  `PORTAL_CODIGO_VIGENCIA_S` (600), `PORTAL_CODIGO_INTENTOS` (5) por código, `PORTAL_CODIGO_MAX_HORA` (5)
  por cliente (por IP responde 429 con `Retry-After`; por identificador, silencio). Uno nuevo reemplaza
  a los anteriores. El intento se cuenta con un `UPDATE` atómico antes de comparar y fuera de la
  transacción de la acción, así un intento fallido queda contado aunque la acción se revierta. En la
  auditoría el código viaja como `secreto` (`***`).
- **Envío.** `EnviarMensajeDirecto` de notify (A6, `notificaciones.enviar_directo`, motivo
  `portal.codigo_acceso`): un canal configurado (`SMTP_*`, `TELEGRAM_BOT_TOKEN`), el destino registrado
  y el código como `secreto` (`{{secreto}}` en asunto y cuerpo; ni `notify.envios` ni la auditoría lo
  guardan). Emite `notificacion.enviada`. Corre en su propia transacción: si el canal falla, la fila
  `fallido` de `notify.envios` queda y el código no queda. Por **identificador** (PORTAL-6) el envío no
  ocurre en la petición: si el NIT o usuario PPPoE es de un cliente, `portal.solicitar_codigo` encola el job
  `enviar` en la cola BullMQ `portal-codigos` (`cola_codigos.ts`, `jobId = codigo-<solicitud>`; nunca el
  código, que se genera en el worker) y anota `envio: encolado` en su auditoría; si no, hace la misma ida
  y vuelta a Redis sin encolar. Mismo cuerpo, mismo 202 y tiempo parecido en los dos casos, nunca 503 por
  el canal. El worker corre dentro de `node ace notify:worker` y ejecuta `portal.enviar_codigo`
  (`actions/enviar_codigo.ts`): idempotente por `solicitud`, no envía si la solicitud venció, aplica el
  límite por hora y, si el canal falla, audita el error, no deja código y BullMQ reintenta
  (`PORTAL_CODIGO_ENVIO_INTENTOS`, 3). Por IP y en la primera entrada con la contraseña de la empresa el
  envío sigue en la petición (503 `envio_codigo_fallido` si el canal falla): ahí el cliente ya está
  identificado.
  Las pruebas registran canales falsos en `#notify/canales/registro` (`EnviadorFalso` de `tests/portal/ayudas_portal.ts`).
- **Sesión.** `core.portal_sesiones`: token `pcs_…` (solo su SHA-256) en la cookie `argos_portal`
  (`HttpOnly`, `SameSite=Strict`, `Path=/api/v1/portal`, `Secure` con HTTPS o `PORTAL_COOKIE_SEGURA=siempre`). Inactividad
  `PORTAL_SESION_INACTIVIDAD_S` (1800), máximo `PORTAL_SESION_MAX_S` (14400). Alcance: un cliente;
  todas las lecturas filtran por el `clienteId` de la sesión (`acceso/sesion.ts`).
- **Actor.** Canal `portal` siempre. Con la sesión, actor `cliente` (`ctx.contextoCliente`, id de
  `core.clientes`): `portal.cerrar_sesion`, `portal.editar_contacto`, `portal.desvincular_telegram`,
  `notificaciones.telegram_codigo`, `portal.registrar_whatsapp` (y `notificaciones.registrar_consentimiento`
  anidada) y `promesas.crear` con `servicio_id`; `portal.verificar_codigo`
  se audita como `cliente` al acertar (`t.identificarActor`, como `auth.login`). Por IP (sin sesión)
  y al pedir el código, actor `sistema`: la IP no autentica a nadie. `comprobantes.registrar` y
  `pasarela.crear_cobro` siguen como `sistema` aun con la sesión porque A3 guarda `actor.id` en
  `registrado_por` / `creado_por` (`core.usuarios`); pasan a `cliente` cuando usen `usuarioDelActor`.

### Acceso con documento y contraseña, y «Ver mi cuenta» en `/corte` (pedido del PM)

El acceso por código sigue igual. Se suman dos entradas que abren la **misma** sesión (`core.portal_sesiones`,
cookie `argos_portal`), con `origen` (`codigo` | `contrasena` | `corte`) y `debe_cambiar_contrasena`.

| Endpoint | Acción / lectura | Qué hace |
| --- | --- | --- |
| `POST /api/v1/portal/entrar` (público, límite) | `actions/entrar_con_contrasena.ts` (`portal.entrar_con_contrasena`) | Documento + contraseña. 200 `PortalEntrada`: `resultado: sesion` y cookie (contraseña propia) o `resultado: codigo_requerido` con la solicitud del código enviado (la por defecto); 403 `sin_canal_registrado`; 422 `credenciales_invalidas` (un solo texto); 429 `demasiados_intentos` o códigos agotados; 503 `envio_codigo_fallido` |
| `POST /api/v1/portal/corte/sesion` (público, límite) | `actions/abrir_sesion_corte.ts` (`portal.abrir_sesion_corte`) | «Ver mi cuenta»: sesión corta del cliente que `/corte` identificó, en el momento. 422 `no_identificado` |
| `GET /api/v1/portal/sesion` | lectura | La sesión: `origen`, `debe_cambiar_contrasena`, `expira_en` (no da 403) |
| `POST /api/v1/portal/contrasena` | `actions/cambiar_contrasena.ts` (`portal.cambiar_contrasena`) | Pide la actual; quita `debe_cambiar_contrasena` y cierra las demás sesiones del cliente |
| `GET /api/v1/empresa/contrasena-portal` (`empresa.ver`) | `verContrasenaDefecto` | `PortalContrasenaDefecto`: `configurada`, `actualizada_en`, `version` de la empresa activa |
| `PUT /api/v1/empresa/contrasena-portal` (`portal.configurar_contrasena_defecto`) | `actions/configurar_contrasena_defecto.ts` | La contraseña por defecto de la empresa activa; `version` 0 la crea, 409 si cambió |
| `GET /api/v1/clientes/:id/contrasena-portal` (`clientes.ver`) | `verContrasenaPortalCliente` | `ClienteContrasenaPortal`: si tiene propia y si su empresa tiene por defecto |
| `POST /api/v1/clientes/:id/restaurar-contrasena-portal` (`clientes.restaurar_contrasena_portal`) | `actions/restaurar_contrasena_portal.ts` | Borra la propia (vuelve a la por defecto) y cierra sus sesiones del portal |

Reglas:

- **Usuario = documento** (`core.clientes.nit_cui`): sin espacios ni guiones y en mayúsculas en los dos lados
  (índice `clientes_documento_portal`). `CF` no es un documento.
- **Contraseñas:** hash de Adonis (`hash.make`, scrypt). La propia en `core.portal_credenciales` (tabla aparte de
  `core.clientes`: ninguna lectura del cliente la arrastra); la por defecto por empresa en
  `core.portal_contrasenas_defecto`. En `audit.acciones` la entrada queda `***` (también el documento, que es
  dato personal) y en `audit.cambios` los campos `portal_contrasena` / `portal_contrasena_defecto` siempre `***`.
- **Primera entrada con la por defecto (PORTAL-4).** La por defecto es la misma para todos los clientes de la
  empresa, así que sola no identifica a nadie: `POST /portal/entrar` no abre sesión, envía un código
  (`core.portal_codigos.proposito = contrasena_defecto`, `emitirCodigoAcceso` de `actions/solicitar_codigo.ts`:
  el mismo mecanismo, destino, límite por hora y texto «si no fuiste tú, ignóralo») al correo o Telegram
  registrado y responde `codigo_requerido` con el destino enmascarado. `POST /portal/verificar` con ese código abre
  la sesión `origen: contrasena` con `debe_cambiar_contrasena`. Sin correo ni Telegram (o sin el canal configurado)
  responde 403 `sin_canal_registrado` («Comunícate con <empresa>…»); solo después de acertar la contraseña, así que
  no revela nada a quien no la sabe. La contraseña acertada no cuenta como intento fallido aunque falte el código.
  Hasta verificar, el actor de la auditoría es `sistema`. Con la sesión de «Ver mi cuenta» no se puede fijar la
  contraseña (`POST /portal/contrasena` → 403 `sesion_insuficiente`).
- **Cambio obligatorio.** Quien entra con la por defecto (tras el código) recibe `debe_cambiar_contrasena: true` y el resto de
  rutas con sesión responde 403 `cambio_contrasena_requerido` (lo aplica `exigirSesionPortal`, no la
  pantalla). Solo `GET /portal/sesion`, `POST /portal/contrasena`, `POST /portal/salir` y la marca
  (`/portal/empresa?de=cliente`) la admiten. La nueva no puede ser la por defecto ni el documento.
- **Documento repetido.** Con varios clientes con el mismo documento, la por defecto no entra (sería la misma
  para todos y no dice quién es); entra quien tenga contraseña propia que coincida, si coincide uno solo. Esos
  clientes ponen la suya entrando antes por código (usuario PPPoE) o con «Ver mi cuenta».
- **Empresa del portal.** El portal de la instalación es uno para todas las empresas (el cliente no tiene
  empresa; sus servicios sí). Sin `empresa_id`, el documento se busca en toda la instalación y la por defecto
  vale la de cualquiera de las empresas de sus servicios sin retirar (o su principal). Con `empresa_id`
  (`/entrar?empresa=<id>`, enlace del sitio de esa empresa) solo entran clientes con servicios en ella y con su
  contraseña por defecto.
- **Sin enumeración.** Documento inexistente, ambiguo, `CF`, sin contraseña configurada o contraseña errada dan
  el mismo 422; si no hubo ninguna comparación se compara contra un hash señuelo (mismo tiempo).
- **Límite** (`acceso/contrasenas.ts`, en Postgres para no depender de Redis): el intento se inserta antes de
  verificar y fuera de la transacción. `PORTAL_CONTRASENA_FALLOS_DOCUMENTO` (5, desde el último acierto) por
  HMAC del documento y `PORTAL_CONTRASENA_FALLOS_IP` (20) por IP o /64, en `PORTAL_CONTRASENA_VENTANA_S` (900).
  Al pasarse, 429 sin verificar y sin decir cuál. El cambio de contraseña cuenta por `cliente:<id>`. Además
  corre el límite general por IP de todas las rutas `/portal/*`.
- **«Ver mi cuenta»** rehace la identificación de `/corte` en el momento: código de corte que resuelve ahora
  (abierto o en la gracia) o IP de cliente que además esté en una sesión PPPoE **vigente** del servicio (una
  asignación sin sesión no basta). Un código de corte que `GET /portal/destino-corte` entregó a una IP sin sesión
  PPPoE (`core.codigos_corte.entregado_sin_sesion_en`, routers `ip_estatica`/`dhcp_fija`; PORTAL-2) exige lo mismo
  que la IP: sin una sesión PPPoE vigente de la IP de la petición, 422 `no_identificado` («Con esta conexión no
  podemos abrir tu cuenta directamente…»). Sesión `origen: corte`, con `servicio_id`, de `PORTAL_SESION_CORTE_MAX_S`
  (900 s) como máximo. Actor `cliente`, canal `portal`; el código de corte queda `***`.
  Con ella se ve la cuenta, pero no se cambian los canales de la cuenta: `PUT /portal/contacto`,
  `POST /portal/telegram/vincular|desvincular` y `POST /portal/whatsapp` responden 403 `sesion_insuficiente`
  (`exigirSesionVerificada`; quien tuviera el Wi-Fi o el enlace `/corte?c=` cambiaría el correo y se quedaría con
  la cuenta). Auditoría de seguridad dic. 2026, `docs/seguridad/auditoria-2026-12/portal.md`.
- **Restaurar** es idempotente, cierra las sesiones abiertas y avisa con `defecto_configurada: false` si su
  empresa no tiene contraseña por defecto (el cliente solo podría entrar con código).
- **Eventos:** ninguno. Son credenciales de acceso, no hechos de negocio del catálogo; quedan en la auditoría.

Pruebas: `tests/portal/acceso_contrasena.spec.ts` y `tests/portal/seguridad_auditoria_2.spec.ts`.

### PDF del aviso de cobro y plantillas de documentos (tarea 8)

| Endpoint                                                      | Permiso                      | Qué hace                                                                                                                           |
| ------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/facturas/:id/pdf`                         | sesión del portal            | PDF de una factura del cliente (ajena: 404)                                                                                        |
| `GET /api/v1/documentos/aviso-cobro/:facturaId`               | `facturas.ver` (con alcance) | El mismo PDF desde el panel                                                                                                        |
| `GET /api/v1/documentos/plantillas/aviso_cobro`               | `documentos.ver`             | HTML vigente, `version` (0 = de fábrica) y la lista de variables                                                                   |
| `PUT /api/v1/documentos/plantillas/aviso_cobro`               | `documentos.editar`          | Acción `documentos.editar` (`actions/editar_plantilla_documento.ts`): valida, guarda con `version` (409) y diff en `audit.cambios` |
| `POST /api/v1/documentos/plantillas/aviso_cobro/vista-previa` | `documentos.editar`          | PDF con datos de ejemplo, sin guardar                                                                                              |

El PDF responde `Content-Type: application/pdf` y `Content-Disposition: inline; filename="aviso-cobro-<número>.pdf"`
(`factura-<serie>-<número>.pdf` cuando su DTE está certificado en `fiscal.dte`: el documento pasa a
llamarse "Factura", o "Nota de débito" en la mora, y muestra serie, número, autorización y fecha de
certificación). Ver "FEL en el portal" abajo.

**Generación** (`documentos/`): Mustache (`render.ts`, ya era dependencia) sobre la plantilla de
`core.plantillas_documentos` o la de fábrica (`plantilla_base.ts`), y el HTML resultante a PDF con
`html_a_pdf.ts` (**pdfkit** + **htmlparser2**, dependencias nuevas). Motivo: la imagen de la API es
`node:22-alpine`; Chromium suma unos 300 MB y un proceso por PDF, y un aviso de cobro es texto, tablas y
líneas. pdfkit es JavaScript puro y usa las fuentes estándar del PDF (Helvetica, WinAnsi: tildes, ñ, ¿¡).

**Variables** (para el editor de A4; también las devuelve `GET /documentos/plantillas/aviso_cobro`).
Montos ya formateados en quetzales con `decimal.js`; fechas en `America/Guatemala`.

| Variable                                                                                                                                                                                        | Ejemplo                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `{{empresa.razon_social}}`, `{{#empresa.logo}}…{{/empresa.logo}}` (sección: hay logo)                                                                                                           | Empresa de la factura (multiempresa)                                             |
| `{{empresa.nombre}}`, `{{empresa.nit}}`, `{{empresa.direccion}}`, `{{empresa.telefono}}`, `{{empresa.whatsapp}}`, `{{empresa.correo}}`, `{{empresa.horario}}`, `{{empresa.instrucciones_pago}}` | Configuración de empresa (tarea 9)                                               |
| `{{cliente.nombre}}`                                                                                                                                                                            | Nombre fiscal o, si no hay, el nombre                                            |
| `{{cliente.nit}}`                                                                                                                                                                               | NIT/CUI o `CF`                                                                   |
| `{{cliente.direccion}}`, `{{cliente.email}}`                                                                                                                                                    | Dirección fiscal (o la del cliente), correo                                      |
| `{{servicio.plan}}`, `{{servicio.direccion}}`                                                                                                                                                   | Plan y dirección de instalación                                                  |
| `{{factura.documento}}`                                                                                                                                                                         | `Aviso de cobro` o `Factura` (con FEL)                                           |
| `{{factura.numero}}`                                                                                                                                                                            | `1203`, o `ABCD1234-1449658872` con FEL                                          |
| `{{factura.periodo}}`                                                                                                                                                                           | `octubre 2026` (`Recargo por mora` en una mora)                                  |
| `{{factura.emitida}}`, `{{factura.vence}}`                                                                                                                                                      | `01/10/2026`, `10/10/2026`                                                       |
| `{{factura.estado}}`                                                                                                                                                                            | `Pendiente`, `Abono parcial`, `Vencida`, `Pagada`, `Anulada`                     |
| `{{factura.subtotal}}`, `{{factura.iva}}`, `{{factura.total}}`, `{{factura.pagado}}`, `{{factura.saldo}}`                                                                                       | `Q 1,234.50`                                                                     |
| `{{factura.lineas}}`                                                                                                                                                                            | Tabla de líneas ya armada (concepto, cantidad, precio, total)                    |
| `{{#lineas}}…{{/lineas}}`                                                                                                                                                                       | Para una tabla propia: `concepto`, `cantidad`, `precio_unitario`, `iva`, `total` |
| `{{#factura.tiene_pagos}}…{{/factura.tiene_pagos}}`                                                                                                                                             | Sección si hay abonos                                                            |
| `{{#factura.fel}}…{{/factura.fel}}`, `{{factura.fel_uuid}}`, `{{factura.fel_serie}}`, `{{factura.fel_numero}}`                                                                                  | Datos del DTE certificado (`fiscal.dte`)                                         |
| `{{factura.fel_fecha}}`, `{{factura.fel_tipo}}`, `{{#factura.fel_anulado}}…{{/factura.fel_anulado}}`                                                                                            | Fecha de certificación, tipo de DTE en palabras, sección si la SAT lo anuló      |
| `{{generado}}`                                                                                                                                                                                  | Fecha y hora de generación                                                       |

Una variable vacía se oculta con su sección: `{{#empresa.nit}}NIT {{empresa.nit}}{{/empresa.nit}}`.

Logo: `{{#empresa.logo}}<img src="empresa:logo" height="48">{{/empresa.logo}}` como bloque propio (no
dentro de una tabla), `height` en pt (12 a 120), `width` opcional, `class="centro"` o `"derecha"`.
El renderizador solo dibuja imágenes que recibe en `imagenes` (el logo de la empresa del documento:
PNG con pdfkit, SVG con `svg-to-pdfkit`); un `src` cualquiera se ignora, nunca se descarga nada.
Una plantilla guardada antes de multiempresa no trae el logo: se agrega desde el editor del panel.
Mustache escapa el HTML de cada dato; `{{{ }}}` y `{{& }}` se rechazan (422) para que un dato del
cliente nunca agregue marcas.

**HTML que entiende el generador:** `h1`–`h3`, `p`, `div`, `section`, `header`, `footer`, `ul`/`ol`/`li`,
`hr`, `br`, `table` (`thead`, `tbody`, `tfoot`, `tr`, `th`, `td` con `width="40%"` y `colspan`), `strong`/`b`,
`em`/`i`, `small`, `span`. Clases: `derecha`, `centro`, `tenue`, `grande`, `negrita`; en tablas `caja` (con
bordes) y `sin-borde`. `style` admite `text-align`, `font-weight`, `font-style`, `font-size` y `color`
(`#rgb`). Imágenes, CSS externo y scripts se ignoran. Página carta con márgenes de 48 pt; las tablas
largas siguen en otra página.

### Varias plantillas por documento y POS 80 mm (pedido del PM)

Cada tipo de documento (`aviso_cobro`, `nota_credito` y `recibo_cobro`) tiene **varias plantillas** en
`core.plantillas_documentos`, cada una con `nombre` (único por tipo), `formato` (`carta` o `pos_80`),
`activa` y `predeterminada` (una por tipo, índice único parcial; nunca inactiva). `html` NULL = la de
fábrica de su tipo y formato, que sigue a la versión instalada hasta que alguien la edita.

- **Predeterminada**: la que usan el portal, el correo y cualquier proceso automático. Sin ninguna
  guardada, la de fábrica en carta (`id` null, `version` 0).
- **Al imprimir desde el panel** se puede elegir otra activa del mismo tipo con `?plantilla_id=`
  (otro tipo, inexistente o desactivada: 422 en `plantilla_id`).
- **Migración** `1795226874225`: la fila que ya tenía cada tipo queda como predeterminada «Carta»; los
  tipos sin fila reciben su «Carta» de fábrica, y el aviso y el comprobante su «POS 80 mm» de fábrica.
- **POS 80 mm** (`html_a_pdf.ts`, `formato: 'pos_80'`): 80 mm de ancho, márgenes de 3 mm, letra base de
  8 pt (los encabezados escalan con ella), todo en negro y sin fondos (la térmica no imprime grises). El
  alto sale del contenido: se dibuja una vez en una página de 200 pulgadas para medir y otra con el alto
  exacto, así la impresora corta donde termina. El tamaño lo pone el `formato` de la plantilla, no el
  HTML (`<style>` y `@page` se ignoran).
- **Comprobante de cobro** (`recibo_cobro`, `documentos/variables_recibo.ts`): datos de `verCobro` (A3,
  `GET /cobros/:id`), una sección por empresa (`{{#secciones}}` con `empresa.*`, `pago.*`,
  `{{#aplicaciones}}` y anticipo); `{{empresa.*}}` fuera de las secciones es la primera empresa.
  Variables: `cobro.numero`, `cobro.fecha`, `cobro.metodo`, `cobro.total`, `cobro.cajero`,
  `cobro.empresas`, `{{#cobro.varias_empresas}}`, `cliente.nombre`, `cliente.nit`, `generado`.

| Endpoint                                                | Permiso                    | Qué hace                                                                                         |
| ------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /api/v1/plantillas-documentos?tipo=&activa=`       | `documentos.ver`           | Lista sin HTML, predeterminada primero (`{ data, nextCursor: null }`: son pocas)                 |
| `POST /api/v1/plantillas-documentos`                    | `documentos.crear`         | Acción `documentos.crear`: desde la de fábrica del formato, copiando otra (`copiar_de_id`) o con HTML |
| `GET /api/v1/plantillas-documentos/:id`                 | `documentos.ver`           | Con HTML y variables                                                                             |
| `PUT /api/v1/plantillas-documentos/:id`                 | `documentos.editar`        | Nombre, formato y HTML (`html: null` = volver a la de fábrica); 409 por `version`                |
| `POST /api/v1/plantillas-documentos/:id/predeterminar`  | `documentos.predeterminar` | La anterior deja de serlo; 422 `plantilla_inactiva`                                              |
| `POST /api/v1/plantillas-documentos/:id/desactivar`     | `documentos.desactivar`    | Nunca la predeterminada (422 `plantilla_predeterminada`)                                         |
| `POST /api/v1/plantillas-documentos/:id/activar`        | `documentos.activar`       | Vuelve a ofrecerla al imprimir                                                                   |
| `GET /api/v1/documentos/recibo-cobro/:cobroId`          | `pagos.ver`                | PDF del comprobante de un cobro (solo las secciones de las empresas del usuario; 403 si ninguna)      |

Las rutas anteriores siguen igual: `GET/PUT /documentos/plantillas/:tipo` operan sobre la
predeterminada (versión 0 = guardar la de fábrica como «Carta»), `…/fabrica` acepta `?formato=` y
`…/vista-previa` acepta `formato` en el cuerpo. `GET /documentos/aviso-cobro/:facturaId`,
`/documentos/nota-credito/:notaId` y `/documentos/recibo-cobro/:cobroId` aceptan `?plantilla_id=`.
`/documentos/recibo-cobro/:cobroId` acepta además `?reimpresion_id=` (la fila que devuelve
`POST /pagos/:id/recibo/reimpresion` de A3, leída con `reimpresionDeCobro`): estampa «REIMPRESIÓN · fecha ·
usuario» arriba y como marca de agua tenue, en carta y en POS 80 mm, sobre cualquier plantilla; 422 en
`reimpresion_id` si no existe o es de otro cobro.
Todas las acciones auditan el diff por campo (entidad `plantilla_documento`). **Eventos:** ninguno (una
plantilla no es un hecho de negocio del catálogo; el PDF se genera al pedirlo). `documentos.ver` pasa a
`cajero`, `soporte` y `contabilidad` para que elijan con qué plantilla imprimir.

### Configuración de empresa (tarea 9)

| Endpoint                     | Permiso                  | Qué hace                                                                                                                                                                                                                                     |
| ---------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/empresa` | público (límite por IP)  | `EmpresaPublica`: contacto, horario, instrucciones de pago y `cuentas_deposito`                                                                                                                                                              |
| `GET /api/v1/empresa`        | `empresa.ver`            | `Empresa` de la empresa activa (`X-Empresa-Id` o la única del usuario o de la instalación; 422 `empresa_requerida`, 403 `empresa_no_permitida`) con `version` (0 = nunca se guardó) |
| `PUT /api/v1/empresa`        | `empresa.editar` (admin) | Acción `empresa.editar` (`actions/editar_empresa.ts`): nombre, NIT, dirección, teléfono y teléfono alterno, WhatsApp, correo, horario, instrucciones de pago. 409 por `version`, diff por campo en `audit.cambios` (entidad `empresa`, id de la empresa). Edita la empresa activa, como el `GET`; nunca cae en la 1 en silencio |

- Multiempresa (A1): los datos son la empresa 1 de `core.empresas` (antes `core.empresa`, una fila). Sin
  guardar (versión 0): `nombre` de `NOTIFY_EMPRESA_NOMBRE`, `telefono` de
  `NOTIFY_EMPRESA_TELEFONO`, lo demás vacío. Un campo `null` o vacío se borra (salvo `nombre`).
- La usan `/corte`, `/contacto`, el encabezado del portal, el mensaje del código de acceso y `{{empresa.*}}`
  de los documentos (`empresa.ts`).
- **Cuentas para depósito**: no se guardan aquí. Su fuente única es `billing.cuentas_bancarias` (A3);
  el portal las lee por el puerto `cuentas_deposito.ts` con `listarCuentasDeposito()` de A3 (solo
  lectura; salen id, banco, alias, número y moneda, nada del libro; el `id` es el `cuenta_bancaria_id`
  del comprobante). Sin cuentas activas, `[]` y
  `/corte` no muestra la sección (nunca inventadas).
- **Las cuentas en USD no se muestran** (decisión de la tarea 9): los avisos y los pagos son en
  quetzales y un depósito a una cuenta en dólares lo convierte el banco a su tipo de cambio, así que lo
  acreditado no cuadra con la deuda. Ocultarlas es más claro en el teléfono que marcarlas.

### FEL en el portal (localización fiscal, fase 3)

Contrato: `.claude/integration/contratos/localizacion-fiscal.md` §8 y §14 (fila de A5). Código:
`fel.ts` (solo lectura de `fiscal.dte`, `billing.notas_credito` y `billing.sustituciones` de A3).

| Endpoint                                   | Qué hace                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/facturas`              | Cada factura con `documento`, `dte`, `acreditado`, `sustituida`, `sustituida_por`, `sustituye_a`                                                   |
| `GET /api/v1/portal/facturas/:id/xml`      | XML certificado (descarga). 404 si es ajena, `por_certificar` o sin DTE certificado                                                                |
| `GET /api/v1/portal/notas-credito`         | Notas de crédito del cliente: internas (`nota_credito`) o certificadas (`ncre`), vigentes o anuladas                                               |
| `GET /api/v1/portal/notas-credito/:id/xml` | XML de la NCRE certificada (404 si es ajena o no está certificada)                                                                                 |
| `GET /api/v1/portal/notas-credito/:id/pdf` | PDF de la nota (plantilla `nota_credito`, marca de la empresa de su factura, datos de la NCRE, factura de origen, «ANULADA» si aplica). Ajena: 404 |

- Las facturas `por_certificar` (FEL obligatoria con `emitir`) no salen en ninguna lectura del portal
  (lista, detalle, PDF, XML ni cuenta): todavía no son deuda ni documento.
- «Factura» solo con el DTE **certificado**: estado `certificado`, `anulacion_pendiente` (vigente
  hasta que la SAT confirme) o `anulado`. Pendiente, en contingencia, con error o rechazado: sigue
  siendo aviso de cobro. Las columnas `billing.facturas.fel_*` ya no se leen (A3 dejó de escribirlas).
- Sustitución: la original dice `sustituida`; el enlace a la nueva aparece cuando la nueva es visible
  (no `por_certificar`).
- Todas las lecturas filtran por el cliente de la sesión: lo ajeno responde 404, como lo inexistente.
- Ningún certificador devuelve PDF (`capacidades.pdf = false`): la representación gráfica de la
  factura y de la NCRE la genera el portal con sus plantillas (decisión del líder).

Plantillas (editor de A4): `aviso_cobro` y `nota_credito` (`documentos/plantilla_base.ts`,
variables en `documentos/variables.ts` y `documentos/variables_nota.ts`). `GET/PUT
/documentos/plantillas/:tipo` y `POST …/vista-previa` aceptan los dos tipos;
`GET /documentos/plantillas/:tipo/fabrica` (`documentos.ver`) devuelve la de fábrica de esta versión
(con el bloque FEL) para restaurarla o compararla sin copiar HTML; restaurar = `PUT` con ese `html` y
la `version` vigente. Panel: `GET /documentos/nota-credito/:notaId` (`facturas.ver`, con alcance).

### Multiempresa: la marca de la empresa de cada servicio

Contrato: `.claude/integration/contratos/multiempresa.md` § Marca. Código: `marca.ts`.

| Dónde                                                            | Qué empresa                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /portal/quien-soy` (`/corte`)                               | `empresa`: la del servicio de esa IP (null sin identificar)                                                                                                                                                                                                                                                                                                                                          |
| `GET /portal/cuenta`                                             | `empresa` en cada servicio; `empresa_principal` = la que tiene más servicios sin retirar (a igualdad, la del servicio más antiguo); sin servicios, la 1. `empresas[]` (`PortalCuentaEmpresa`): una sección por empresa con `saldo` (auxiliar CxC de su libro), `saldo_a_favor` y `facturas_pendientes` (`PortalFacturaPendiente`), de `estadoCuenta(clienteId).empresas` de A3; la principal primero |
| `POST /portal/verificar`                                         | `empresa_principal` en la sesión                                                                                                                                                                                                                                                                                                                                                                     |
| `GET /portal/facturas`, `/portal/facturas/:id`                   | `empresa` de cada factura: `SQL_EMPRESA_FACTURA` = `coalesce(f.empresa_id, s.empresa_id, 1)` (la que la emitió: una factura vieja de un servicio que cambió de empresa conserva su NIT)                                                                                                                                                                                                              |
| Cuentas de depósito (`GET /portal/empresa` → `cuentas_deposito`) | `listarCuentasDeposito(trx, empresaId)` de A3: solo las de esa empresa, activas y en quetzales; una empresa sin cuentas da `[]`                                                                                                                                                                                                                                                                      |
| `POST /portal/comprobantes`                                      | La cuenta debe ser de la empresa del servicio: A3 responde 422 `cuenta_de_otra_empresa` y el portal lo reescribe para el cliente (campo `cuenta_bancaria_id`, sin ids internos)                                                                                                                                                                                                                      |
| `POST /portal/pagos/iniciar`                                     | Un cobro es de una sola empresa: facturas de varias → 422 `pago_de_varias_empresas` (el portal lo revisa antes de A3 y reescribe el de A3); por servicio o por IP, la empresa del servicio                                                                                                                                                                                                           |
| `GET /portal/telegram`, `POST /portal/telegram/vincular`         | Vinculación por bot ("Varios bots" de `contratos/telegram.md`): `empresas[]` con `telegramPorEmpresa` de A6 y `empresa_id` opcional al pedir el código (404 si el cliente no tiene servicios en ella)                                                                                                                                                                                                |
| `POST /portal/codigo` por Telegram                               | Sale por un bot que el cliente inició (el de la empresa del servicio de la IP o de su principal; si ese no lo tiene, el de otra empresa suya) y con la marca de esa empresa (`EnviarMensajeDirecto` con `empresa_id`)                                                                                                                                                                                |
| `GET /portal/empresa`                                            | `?empresa_id=` (404 si no existe), `?de=cliente` (principal de la sesión, 401 sin ella) o, sin parámetros, la de la IP → la principal de la sesión → la 1. Agrega `id` y `logo_url`                                                                                                                                                                                                                  |
| `GET /portal/empresas/:id/logo`                                  | El logo (PNG o SVG saneado) por el walled garden, con `ETag` y caché larga (`logo_url` lleva `?v=`)                                                                                                                                                                                                                                                                                                  |
| Aviso de cobro (PDF)                                             | Logo, razón social, NIT y dirección fiscal de la empresa de la factura                                                                                                                                                                                                                                                                                                                               |

`PortalMarcaEmpresa` = `id`, `nombre_comercial`, `logo_url`, `nit`, `direccion_fiscal`, `telefono`, `whatsapp`
(datos públicos de la empresa, los del aviso de cobro: pueden salir por la IP). La empresa 1 sin
guardar (`version = 0`) da los valores por defecto del entorno.

La pasarela es una sola: `pago_en_linea` es igual para todas las empresas. Pruebas con dos empresas:
`tests/portal/multiempresa.spec.ts` (cuentas por empresa, comprobante a cuenta ajena, pago mezclado,
`/cuenta` por empresa, Telegram por bot y código de acceso por el bot vinculado).

### Promesa de pago desde el portal (tarea 4)

| Endpoint                                  | Identifica                               | Qué hace                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/promesas/condiciones` | IP o sesión (`?servicio_id=`)            | `PortalCondicionesPromesa`: si se puede pedir ahora (y por qué no), fecha mínima y máxima, plazo máximo del canal portal, `monto_promesa` (todo lo vencido, que cubriría la promesa) y sus `facturas`, abono inicial (porcentaje, requerido, abonado, faltante), deuda máxima (máximo, vencida, faltante), `pago_previo` (lo que debe pagar antes de prometer) y si requiere aprobación. Cupo del periodo agotado, nada vencido o suspendido a mano por un operador (la promesa no lo reactivaría; crear responde 422 `suspension_manual`): no disponible |
| `POST /api/v1/portal/promesas`            | IP o sesión (`servicio_id` en el cuerpo) | `vence_el` (YYYY-MM-DD de Guatemala, vence a las 23:59:59); `monto` es obsoleto y se ignora: la promesa cubre todo lo vencido (`contratos/promesas.md`, «Monto y cumplimiento») y se cumple al pagar todas sus facturas. Llama `CrearPromesaPago` de A3 (`promesas.crear`) con canal `portal` (actor `cliente` con la sesión, `sistema` por IP). Responde `PortalPromesaSolicitada`: `resultado` (`aprobada`, `rechazada`, `pendiente_aprobacion`), `monto` (calculado), `facturas`, `motivo` en palabras del cliente y `servicio_estado`. `GET /portal/promesas` trae además `regla_cumplimiento` y `facturas` (con su saldo de hoy)                                          |

- **Sin lógica de promesas en el portal.** La decisión, la auditoría (`promesas.crear`, canal `portal`), el
  evento `promesa.creada` y la reactivación son de `CrearPromesaPago`. `promesas.ts` solo identifica el
  servicio, traduce el resultado y lee los límites para mostrarlos antes de enviar con
  `limitesPromesa(servicio, 'portal')` de A3 (la misma evaluación que crear; solo el porcentaje del
  abono sale de `configuracionDeServicio`). Las reglas de historial (cumplimiento, bloqueo tras
  incumplida, antigüedad) no se adelantan: las dice el resultado.
- Identificación: sin `servicio_id`, la IP de origen (422 `no_identificado` si no es de ningún servicio);
  con `servicio_id`, la sesión del portal (401 sin ella) y el servicio debe ser del cliente (404).
- `motivo` sale de `resultado_evaluacion.regla` y su límite (`motivoParaCliente`): "La fecha de pago debe
  estar dentro de los próximos 3 días.", nunca `plazo_max_dias`. Una regla nueva cae en el `motivo` de A3.
- La respuesta no lleva `cliente_id`, reglas, historial ni deuda detallada. El 409 `promesa_abierta` de A3
  (que nombra ids) se reescribe como "Ya tienes una promesa de pago en curso."
- `Idempotency-Key` (middleware común) y límite por IP propio (`promesas`, `promesas-condiciones`).
- **Pendiente de instalación** (`contratos/instalacion.md` §3): sin corte no hay promesa. Las condiciones
  responden `disponible: false` con el motivo, y `POST /portal/promesas` responde 422
  `servicio_pendiente_instalacion` (en palabras del cliente) antes de llamar a A3 (`rechazarSiPendiente`
  de `#core/instalacion`; respaldo hasta que `CrearPromesaPago` lo rechace, y `errorParaCliente` ya
  traduce ese código). `quien-soy`, `estado` y `GET /portal/cuenta` devuelven el estado tal cual y el
  saldo de sus cargos únicos (`EstadoServicio` del portal = `EstadoServicioConPendiente`).

### Comprobante de depósito desde el portal (tarea 5)

| Endpoint                           | Identifica                               | Qué hace                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/bancos`        | público (límite por IP)                  | `PortalBanco[]`: bancos de origen activos (`listarBancos()` de A3), solo id y nombre                                                                                                                                                                                                                                                                                                                                                              |
| `POST /api/v1/portal/comprobantes` | IP o sesión (`servicio_id` en el cuerpo) | **multipart**: `metodo` (`deposito`, `transferencia`, `ach`, `remesa`), `cuenta_bancaria_id` (de `cuentas_deposito`), `banco_origen_id` (solo transferencia y ACH), `referencia`, `monto`, `fecha_deposito` (YYYY-MM-DD, no futura), `nota?` y el archivo `archivo` (JPG, PNG, WebP o PDF, 5 MB). Llama `RegistrarComprobante` de A3 (`comprobantes.registrar`) con canal `portal`, actor `cliente` con la sesión o `sistema` por la IP. 201 `PortalComprobante` (`estado: pendiente`) |
| `GET /api/v1/portal/comprobantes`  | sesión                                   | Comprobantes del cliente de la sesión (`listarComprobantes({ cliente_id })` de A3), con estado y `motivo_rechazo`                                                                                                                                                                                                                                                                                                                                 |

- **Sin lógica de comprobantes en el portal.** Validación del archivo por contenido, unicidad de la
  referencia, auditoría (el archivo solo con nombre y tamaño), evento `comprobante.recibido` y el
  guardado en `COMPROBANTES_DIR` son de A3. No reactiva nada: eso pasa cuando el panel lo aprueba, y
  `/corte` lo ve con el estado en vivo.
- `comprobantes.ts` identifica al titular (como la promesa), lee el archivo del multipart (sin archivo
  pasa contenido vacío y A3 responde 422 `archivo` `required` junto con los demás campos) y traduce los
  errores: cada 422 por campo lleva el texto para el cliente (`mensajeCampo`), y el 409
  `referencia_duplicada` de A3, que nombra el pago o comprobante que ya la tiene (quizá de otro
  cliente), se reescribe sin ids.
- La respuesta no lleva `cliente_id`, nombre, ruta del archivo ni quién lo revisó.
- `Idempotency-Key` (la huella son los campos, no el archivo) y límite por IP propio (`comprobantes`,
  `bancos`).
- El OpenAPI declara el cuerpo `multipart/form-data` (`multipart` en `DefinicionRuta`): los campos del
  validador más `archivo` (`format: binary`, obligatorio).

**OpenAPI del portal.** Las rutas que solo funcionan con la sesión (`/cuenta`, facturas, PDF, pagos,
promesas y comprobantes de la sesión, contacto, Telegram, salir) son `seguridad: 'portal'`: el OpenAPI
declara la cookie `argos_portal` y su 401; el handler la exige igual (`exigirSesionPortal`). Las de
"IP o sesión" (promesas, comprobante, pago en línea) y las de IP siguen `publico`. Los PDF se declaran
`application/pdf` (`respuesta.contenido`). Prueba: `tests/portal/openapi_portal.spec.ts`.

**Saldo de una factura** (`saldoCobrable` en `consultas.ts`, la regla de A3): `total − pagado` solo
si está `emitida`, `parcial` o `vencida` (`ESTADOS_PENDIENTES` de `#billing/facturas`); en cualquier
otro estado, 0.00. Así una `castigada` (incobrable; lo castigado está en `ledger.castigos_facturas` y lo
que el cliente pague después va a recuperación `4.2.03`, nunca a la factura) o una `acreditada`
(cubierta por notas internas) salen con su estado y sin deuda en la lista, el detalle, el PDF del
aviso, `/corte`, la cuenta y el pago en línea. Las `por_certificar` no salen. Pruebas:
`tests/portal/estados_factura.spec.ts`.

Límite de peticiones: las rutas con cuerpo o query lo cuentan en el gancho `antes` (antes de VineJS:
un 422 también consume el cupo) y el handler no lo cuenta otra vez (`limitarAntesDeValidar`).

Las de IP son lecturas puras (`consultas.ts`: resolución de la IP, saldo y nombre parcial): no cambian
estado ni emiten eventos. Se auditan en `audit.acciones` (canal `portal`, entidad `servicio`, entrada
`{ ip }`) porque son públicas y revelan información de un cliente.

### Vincular Telegram desde el portal (semana 2)

Contrato de A6 en `.claude/integration/contratos/telegram.md`: el código, su tabla
(`notify.telegram_codigos`), el webhook y el canje son de A6; el portal solo pide el código y muestra el estado.

| Ruta                                                            | Acción                                                                         | Qué hace                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/telegram` (sesión)                          | `acceso/telegram.ts` (`estadoTelegram`, lectura)                               | `PortalTelegram`: vinculado (general), bot global disponible y su usuario, y `empresas[]` (`PortalTelegramEmpresa`: marca, `disponible`, `bot`, `vinculado` del bot de esa empresa, de `telegramPorEmpresa`)                                                            |
| `POST /api/v1/portal/telegram/vincular` (sesión, límite por IP) | `GenerarCodigoTelegram` de A6 (`notificaciones.telegram_codigo`, canal portal) | Cuerpo opcional `{ empresa_id }` (el bot de esa empresa; 404 si el cliente no tiene servicios en ella). 201 `{ codigo, enlace, bot, vence_en, empresa_id }` con `enlace = https://t.me/<bot>?start=<código>`; 503 `telegram_no_configurado`                             |
| `POST /api/v1/portal/telegram/desvincular` (sesión)             | `actions/desvincular_telegram.ts` (`portal.desvincular_telegram`)              | `clientes.desvincular_telegram` de A1 y `notificaciones.telegram_anular_codigos` de A6 (anula los códigos pendientes: un enlace viejo no vuelve a vincular); si el canal preferido era Telegram pasa a correo (`clientes.editar`). Todo en una transacción. Idempotente |

### Avisos por WhatsApp desde el portal (contrato Iris 0.6.0 §6.4)

El registro de permisos de contacto vive solo en Iris (§9.2.8). El portal lee lo que sabe Argos con
`verWhatsappCliente` de A6 y registra la marca del cliente con `RegistrarConsentimientoWhatsapp`
(`origen: argos_portal`), que la deja en la cola hacia Iris.

| Ruta                                                    | Acción                                                                  | Qué hace                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/portal/whatsapp` (sesión)                  | `whatsapp.ts` (`whatsappPortal`, lectura)                               | `PortalWhatsapp`: `visible` solo si `whatsapp.activo` está encendido para alguna empresa con servicios vigentes del cliente (si no, todo vacío); `disponible` si además el conector Iris permite enviar (si no, `motivo` para el cliente, sin detalles internos); `estado`, `ocurrido_en`, `origen`, `baja_de_iris` (baja dada en el chat) y `entrega` de la última marca de Argos |
| `POST /api/v1/portal/whatsapp` (sesión, límite por IP)  | `actions/registrar_whatsapp.ts` (`portal.registrar_whatsapp`)           | `{ estado: 'acepta' \| 'baja' }`. Llama `notificaciones.registrar_consentimiento` de A6 en la misma transacción, una vez por empresa visible con el mismo `ocurrido_en` (en Iris el permiso lleva empresa, y la `Idempotency-Key` también). 422 `whatsapp_no_disponible` sin empresa visible. Acepta `Idempotency-Key`. Actor `cliente`, canal `portal` |

### Pago en línea desde el portal (semana 2)

Contrato en `.claude/integration/contratos/pago-en-linea.md`. El cobro, el webhook firmado, el pago y la
reactivación son de A3; el portal solo identifica al pagador, elige las facturas y lee el estado.

| Ruta                                                                                | Acción                                                                           | Qué hace                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/portal/pagos/iniciar` (IP o sesión, límite por IP, `Idempotency-Key`) | `CrearCobroPasarela` de A3 (`pasarela.crear_cobro`, canal portal, actor `cliente` con la sesión o `sistema` por la IP) | Sin `facturas`: las vencidas con saldo del servicio (o todo lo pendiente del servicio). Con `facturas` (sesión): deben ser del cliente (404). 201 `PortalPagoEnLinea` con `url_pago`; 422 `sin_deuda` / `no_identificado` / `facturas.<i>`; 503 `pasarela_no_configurada` en palabras del cliente |
| `GET /api/v1/portal/pagos/en-linea/:id` (límite por IP)                             | `pagos_en_linea.ts` (`cobroDeLaPeticion`, lectura con `verCobroPasarela` de A3)  | Estado del cobro para la página de retorno `/corte?pago=<id>`; solo si es del cliente de la sesión o del servicio de la IP (si no, 404). `url_pago` solo mientras está pendiente                                                                                                                  |

`GET /portal/empresa` agrega `pago_en_linea` (hay pasarela configurada, `proveedorConfigurado()` de A3).

**Retorno.** El cobro lleva `url_retorno = <PORTAL_URL_PUBLICA>/corte?pago={cobro_id}` (`urlRetornoPortal`;
vacía = `NOTIFY_PORTAL_URL`, sin ninguna no se manda). El proveedor devuelve al cliente con `&estado=pagado`
o `&estado=fallido`; `/corte` lo muestra mientras el cobro siga `pendiente` y luego manda la API. El
origen debe estar en `PASARELA_RETORNO_ORIGENES` (A3); si no, 503 `pasarela_no_configurada` y error en el log.

### Auditoría una vez por ventana

Cada visita a `/corte` y cada consulta del estado en vivo (cada 5 s) escribían una fila y llenaban la
línea de tiempo del cliente. `ConsultaPortalAuditada` (`actions/consulta_auditada.ts`) responde
siempre, pero audita solo la primera consulta de cada IP + servicio + acción dentro de
`PORTAL_AUDITORIA_VENTANA_S` (600 s; `0` audita todas). La fila la escribe `RegistrarConsultaPortal`
(un `DomainAction`), así que actor, canal y request id son los de siempre.

- La marca vive en Redis (`auditoria_unica.ts`, `SET NX PX`):
  `<prefijo>:portal:auditado:<accion>:<ip>:<servicio|ninguno>`. Es una ventana, no una caché de
  datos: la identificación se calcula siempre contra Postgres.
- Una IP que cambia de servicio se audita en el acto (cambia la clave). Una IP sin servicio también
  se audita una vez por ventana.
- Si Redis no responde, se audita. Si la auditoría falla, se libera la marca y la consulta falla.
- Si la lectura falla, el error se audita (sin ventana) y se relanza.

### Resolución de la IP

`resolverIp` de A1 (`#network/consultas/ip`, la misma regla que `GET /ip/{ip}`): sesiones activas y
asignaciones vigentes, gana el prefijo más largo y, a igual longitud, la sesión activa.

### Montos

`monto_adeudado` = suma de `total - pagado` de las facturas del servicio en `emitida`, `parcial` o
`vencida` (con `decimal.js`, sin `number`). Vencidas: estado `vencida` o `vence_en` anterior a hoy en
`America/Guatemala`. Nunca se devuelven nombre completo, contacto, NIT, dirección ni usuario PPPoE.

### IP de origen y proxies

`ip_origen.ts` toma la IP del socket. Solo si la conexión viene de un proxy listado en
`PORTAL_PROXIES_CONFIABLES` usa la cabecera `PORTAL_CABECERA_IP` y la recorre desde la derecha
saltando proxies confiables. El portal (Nitro) agrega la IP de su socket al final de `X-Forwarded-For`.

| Variable                    | Ejemplo                     | Qué es                                                                                                 |
| --------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `PORTAL_PROXIES_CONFIABLES` | `172.16.0.0/12,fd00::/8`    | IPs/CIDR del contenedor del portal y de cualquier proxy inverso delante. Vacía = la cabecera se ignora |
| `PORTAL_CABECERA_IP`        | `x-forwarded-for` (defecto) | Cabecera con la IP del cliente                                                                         |

Se leen de `process.env` en cada petición; declaradas en `start/env.ts` y `.env.example`.

### Límite de peticiones

`limite_peticiones.ts`, aplicado en la ruta después de resolver la IP y antes de la acción.
Ventana fija en Redis (`INCR` + `PEXPIRE` atómicos en un script Lua) por endpoint e IP: la IPv4 tal
cual y la IPv6 por su /64 (un cliente puede rotar direcciones dentro del prefijo). La expiración es la
del contador de la ventana, no una caché de datos, así que no choca con la regla 5.

- Respuestas con `RateLimit-Limit` y `RateLimit-Remaining`.
- Al pasarse: 429 `application/problem+json` (`urn:argosisp:problema:demasiadas_peticiones`) con
  `Retry-After` en segundos. La acción no corre (no identifica ni audita).
- Si Redis no responde (500 ms), la petición pasa y se registra un aviso: la página de corte no se cae
  por el limitador.

| Variable                     | Defecto                      | Qué es                                                                                                                                   |
| ---------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `PORTAL_LIMITE_PETICIONES`   | `30`                         | Peticiones por ventana y por IP; `0` lo apaga                                                                                            |
| `PORTAL_LIMITE_VENTANA_S`    | `60`                         | Largo de la ventana en segundos                                                                                                          |
| `PORTAL_REDIS_PREFIJO`       | `COLAS_PREFIJO` o `argosisp` | Prefijo de las claves del portal en Redis (`redis_portal.ts`): `<prefijo>:portal:limite:<endpoint>:<ip>` y `<prefijo>:portal:auditado:…` |
| `PORTAL_AUDITORIA_VENTANA_S` | `600`                        | Ventana de auditoría de las consultas públicas; `0` audita todas                                                                         |

### Anuncios (contrato `contratos/anuncios.md`)

Promociones por empresa en el inicio del portal y la página de corte. Panel: `GET/POST /anuncios`,
`GET/PUT /anuncios/:id`, `POST /anuncios/:id/imagen` (PNG, JPEG o WebP por firma, hasta 1 MB, con
`alt`), `POST /anuncios/:id/publicar` y `/archivar`, `GET /anuncios/:id/metricas`; permisos
`anuncios.ver` y `anuncios.administrar`. Acciones `anuncios.crear`, `anuncios.editar`,
`anuncios.cambiar_imagen`, `anuncios.publicar` y `anuncios.archivar` (auditadas, con `version`).
Portal: `GET /portal/anuncios?lugar=` (publicados, vigentes y de la audiencia del cliente),
`GET /portal/anuncios/:id/imagen` y `POST /portal/anuncios/:id/eventos` (vistas y clics por
visitante anónimo, idempotentes; `anuncios.registrar_evento` es telemetría y solo audita errores).
Tablas `core.anuncios` y `core.anuncios_eventos`. Lecturas en `anuncios.ts`, imagen en
`anuncios_imagenes.ts`. Pruebas: `tests/portal/anuncios.spec.ts`. No emite eventos: nadie consume
un cambio de anuncio y el portal lo lee en la siguiente consulta.

### Nodo portal remoto (contrato `contratos/nodo-portal.md`)

El portal puede correr en otro servidor sin base de datos. Llama a `/api/v1/portal/**` con
`X-Argos-Nodo-Token: argn_…` y la IP del cliente en `X-Argos-Cliente-Ip` (opcional:
`X-Argos-Cliente-Proto`). Solo con un token válido la API cree esa IP (`nodo_portal.ts`, que llaman
`ipOrigenDelCliente` en todas las rutas `/portal/*` y `opcionesCookie`). Sin token se ignora siempre;
con un token inventado o revocado responde 401 `nodo_portal_invalido`. `GET /version` acepta el token
(`nodoPortal: true`, `sesion_o_nodo_middleware.ts`).

| Endpoint | Acción | Permiso |
| --- | --- | --- |
| `POST /api/v1/nodos-portal`, `POST /api/v1/internal/nodos-portal` | `actions/crear_nodo_portal.ts` (`nodos_portal.crear`) | `nodos_portal.administrar` / token interno |
| `GET /api/v1/nodos-portal`, `GET /api/v1/internal/nodos-portal` | `nodos_portal.ts` | ídem |
| `POST /api/v1/nodos-portal/:id/revocar`, `POST /api/v1/internal/nodos-portal/:nombre/revocar` | `actions/revocar_nodo_portal.ts` (`nodos_portal.revocar`) | ídem |

Tabla `core.nodos_portal` (solo el sha256 del token; `nombre` único). Pruebas: `tests/portal/nodo_portal.spec.ts`.

### Puntos de lealtad (contrato `contratos/lealtad.md` §12)

Solo con la sesión y solo de las empresas cuyo programa activo tiene `visible_portal` (el panel lo
enciende; sin ninguna, listas vacías y el portal no muestra la sección). Lecturas en `puntos.ts`
sobre `lealtad.*` de A3, sin motivos internos ni valores contables:

- `GET /portal/puntos`: por empresa, saldo, lo que vence dentro del aviso (por fecha), los últimos
  20 movimientos y los términos (`PortalPuntosEmpresa`).
- `GET /portal/premios`: activos con `en_portal`, con `faltan`, `canjeable` y
  `motivo_no_canjeable` para pintar la tarjeta (`PortalPremio`).
- `GET /portal/canjes` y `POST /portal/canjes` (`Idempotency-Key`): el canje lo hace
  `lealtad.canjear` (A3) con actor `cliente` y canal `portal`, que exige además `canje_portal`. Un
  premio sin `en_portal`, de un tipo que no se canjea en el portal (`bien`, `boletos`) o de un
  programa no visible responde 404 antes de llamar la acción: el portal no depende de que la acción
  lo bloquee.

Pruebas: `tests/portal/puntos.spec.ts`.

### Sorteos (contrato `contratos/lealtad.md` §7 y §12)

La lista con boletos, seudónimo y ganadores es `GET /portal/sorteos` (A3). Aquí, en `sorteos.ts`:

- `GET /portal/avisos-sorteo?lugar=`: sorteos próximos que el panel ya abrió al público (bases
  publicadas o participación abierta, fecha futura) para el carrusel del inicio (sesión) y de la
  página de corte (IP), con el mismo criterio de identificación que los anuncios. Sin imágenes.
- `GET /portal/sorteos/:id/publico` y `/verificacion`: página pública (sin sesión) de bases,
  premios, compromiso y ganadores por seudónimo; datos para recalcular el resultado. Bajo `/portal`
  para que pasen por el proxy del portal y por un nodo remoto.

Pruebas: `tests/portal/sorteos.spec.ts`.

### Bonificaciones (decisión del PM: nunca una factura de Q0)

Un periodo en cero (mes gratis, descuento del 100 %, canje, cargo sin costo) es una fila de
`billing.bonificaciones` (A3), no una factura. Lectura propia en `bonificaciones.ts`, filtrada por el
cliente de la sesión, sin montos, líneas, asiento ni el motivo interno (`motivo_id`, `motivo_texto`):

- `GET /portal/bonificaciones` (paginada, `PortalBonificacion`: empresa, servicio, periodo, concepto
  sin «· periodo …», origen).
- `GET /portal/cuenta`: cada sección de `empresas[]` trae `bonificaciones` del mes actual y los dos
  anteriores (estado de cuenta).

El portal las muestra como «Mes bonificado: <concepto>», sin monto a pagar ni PDF. Pruebas:
`tests/portal/bonificaciones.spec.ts`.
### Adicionales y tipo de plan en la cuenta (contrato `contratos/adicionales.md`)

`GET /portal/cuenta` trae en cada servicio `plan_tipo` (`residencial`, `empresarial`, `dedicado`) y
`adicionales[]` (schema `PortalAdicional`: `id`, `nombre`, `identificador`, `modalidad` y `precio`
solo con `cobrado`, y `bloqueado`: suspendido el servicio, A1 los bloquea y el portal dice «Bloqueado
por suspensión»). Solo los activos (bloqueados incluidos) de los servicios del cliente de la sesión; lectura propia de
`core.servicios_adicionales` (`cuenta.ts`, sin tocar `app/core`) que **nunca selecciona la
credencial** ni el motivo interno de la cortesía. Por la IP no sale nada de esto (el identificador
puede ser un correo). Pruebas: `tests/portal/adicionales.spec.ts`.

## Soporte con Iris, mis contactos y servicios a cargo (contrato Iris 0.9.0 §11 y 0.10.x §3.5, §3.8)

Pedidos A30 (tickets), A31 (solicitudes de servicio), A42 (contactos desde el portal; decisión del PM
«También el titular desde el portal») y A46 (un cliente a cargo del servicio de otro). Código en
`soporte/` (`iris_portal.ts`, `sesion.ts`, `adjuntos.ts`, `vistas.ts`, `validators.ts`,
`esquemas.ts`, `rutas.ts`) y `contactos.ts`.

- **Argos → Iris, servidor a servidor** (`soporte/iris_portal.ts`): `Authorization: Bearer
  <token_portal>`, `X-Iris-Empresa` (empresa de un servicio vigente del cliente de la sesión, nunca
  la que diga el navegador sin validar), `X-Argos-Portal-Sesion: <documento|ip>:<HMAC del id de la
  sesión con APP_KEY>` (nunca el documento, la IP ni la cookie) e `Idempotency-Key:
  argos:portal:<ticket|respuesta|solicitud>:<uuid>` (el UUID lo genera el portal por envío; confirmar:
  `argos:portal:confirmar:<ticket_id>:<version>`). Sesión `codigo` o `contrasena` → `documento`;
  «Ver mi cuenta» en `/corte` (`origen = corte`, un único servicio por PPPoE vigente o código) → `ip`.
- **Disponibilidad** (`GET /portal/soporte`): conector activo con URL, contrato ≥ 0.9.0
  (`contratoAdmite`), `token_portal` y `capacidades.portal_argos` leído en cada consulta de
  `GET <iris>/api/v1/integraciones/argosisp/estado` con el token del panel (sin caché). Estados:
  `disponible`, `sin_iris` (el portal no muestra Soporte), `apagado`, `version`, `sin_token`,
  `sin_respuesta` (el portal muestra el error con «Reintentar»).
- **`token_portal`**: el conector de A1 aún no lo guarda (pedido en `a5.md`). Se lee de la columna
  `integraciones.iris_conector.token_portal_cifrado` en cuanto exista y, mientras tanto, de
  `IRIS_TOKEN_PORTAL` (solo laboratorio; `.env.example`).
- **Errores**: los de Iris salen con su mismo código (`urn:argosisp:problema:<codigo>`) y texto para el
  cliente (`traducirProblemaIris`); los `429` con `Retry-After`; `solicitud_abierta` con
  `solicitud_id`. Credencial, empresa fuera de alcance, conector apagado en Iris, `404` de un Iris sin
  §11, red o `5xx`: `503 soporte_no_disponible`, sin detalles internos.
- **Lo que pasa al navegador**: solo los campos del contrato (`soporte/vistas.ts`): un campo nuevo de
  Iris no pasa hasta agregarlo aquí y al OpenAPI. Con sesión `ip` la lista va sin `asunto` aunque Iris
  lo mande, y detalle, mensajes, adjuntos, responder, confirmar, solicitudes y contactos responden
  `403 sesion_insuficiente`. Abrir ticket con sesión `ip`: sin adjuntos y con el servicio de la sesión.
- **Adjuntos** (`soporte/adjuntos.ts`): hasta 3, 10 MB, JPEG, PNG o PDF por la firma de
  los primeros bytes (desde 0.14.2 §11.6 Iris no acepta WebP ni HEIC: el navegador los convierte a
  JPEG y el servidor rechaza los que lleguen igual) (413 `tamano_excedido`, 422 `mime_no_permitido`, `demasiados_adjuntos`); el total
  lo acota el bodyparser (20 MB). Descarga por Argos con `Content-Disposition: attachment`,
  `nosniff` y `Content-Security-Policy: sandbox`.
- **Contrato 0.12.1 (§11.10, B28)**: toda llamada lleva `X-Iris-Contacto` (`titular`, o el `contacto_id`
  con `X-Iris-Contacto-Version` = su `version` en `core.contactos_cliente`). Una petición como contacto
  (`contacto_id` + `servicio_id` en la consulta o el cuerpo) se valida antes en Argos
  (`quienPide` → `servicioACargo`): contacto vigente que apunta a la persona, servicio entre los suyos y
  `reportar` o `consultar` para ver (`reportar` para crear, responder y confirmar); sin `servicio_id`, 422.
  Con un Iris < 0.12.1 Argos no manda sesiones de contactos: `503 soporte_no_disponible` y
  `GET /portal/soporte` responde `contactos: false`. La lista como contacto va siempre con
  `?servicio_id=`; Iris manda completos solo los tickets que abrió el contacto (los demás, sin asunto).
  Solicitudes: siempre `titular`. `servicio_fuera_del_contacto`, `permiso_de_contacto` y `solo_titular`
  salen con su código; `cabecera_iris_requerida` como `503 soporte_no_disponible`.
- **A cargo** (A46): `GET /portal/a-cargo` lista los contactos con `persona_cliente_id` = cliente de la
  sesión y sus servicios (código, nombre, estado y saldo solo con `consultar`). `POST
  /portal/soporte/tickets` con `contacto_id` abre el ticket en la cuenta del dueño si el contacto
  apunta a la persona, el servicio está entre los suyos y tiene `reportar` (404 / 403
  `permiso_de_contacto`).

| Ruta | Acción | Notas |
| --- | --- | --- |
| `GET /portal/soporte` | lectura | Disponibilidad, capacidades, `sesion` y empresas |
| `GET /portal/soporte/categorias` | lectura | Categorías de Iris |
| `GET /portal/soporte/tickets`, `/:ticketId`, `/:ticketId/mensajes`, `/:ticketId/adjuntos/:adjunto` | lectura | La lista con `?estado=a,b`; el resto solo `documento` |
| `POST /portal/soporte/tickets` (multipart) | `portal.abrir_ticket` | Hasta 3 `archivos`; `contacto_id` para un servicio a cargo |
| `POST /portal/soporte/tickets/:ticketId/responder` (multipart) | `portal.responder_ticket` | `version` opcional |
| `POST /portal/soporte/tickets/:ticketId/confirmar-solucion` | `portal.confirmar_solucion` | `version` |
| `GET /portal/soporte/solicitudes`, `/:solicitudId` | lectura | Solo `estado_cliente` |
| `POST /portal/soporte/solicitudes` | `portal.solicitar_servicio` | Reglas por tipo de §11.7 |
| `GET /portal/soporte/planes` | lectura | Planes activos para «plan de interés» |
| `GET /portal/contactos` | lectura | Titular primero |
| `POST /portal/contactos` | `portal.agregar_contacto` → `contactos.gestionar` (A1) | `Idempotency-Key` |
| `PUT /portal/contactos/:contactoId` | `portal.cambiar_contacto` → `contactos.gestionar` | `version` |
| `POST /portal/contactos/:contactoId/quitar` | `portal.quitar_contacto` → `contactos.gestionar` | `version`; rompe el vínculo A46 |
| `GET /portal/a-cargo` | lectura | Vacía con sesión `ip` |

Todas con sesión, límite por IP y actor `cliente`, canal `portal`. Las acciones de Iris no cambian
nada en Argos (Iris emite `ticket.creado`, `ticket.mensaje_cliente`, `ticket.estado_cambiado` y
`prospecto.creado`); las de contactos emiten `cliente.contactos_cambiados` por la acción de A1.
Pruebas: `tests/portal/soporte_iris.spec.ts` (Iris falso con `fijarFetchPortalIris` y
`fijarConectorPortalIris`) y `tests/portal/contactos_portal.spec.ts`.

## Portal de corte configurable (pedido del PM, 6 nov)

`core.portal_corte` (una fila global; `corte.ts`): IPv4, IPv6 y puerto a los que el dst-nat de los routers
manda el HTTP de los suspendidos, y el modo de suspensión (`desconectar` | `coa`) que aplica `services/coa`.
Global porque un router sirve a varias empresas; la página por empresa es `empresas.url_corte`.

| Endpoint                                                      | Acción / lectura                     | Qué hace                                                                                                          |
| ------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/corte/configuracion` (`portal_corte.ver`)        | `verPortalCorte`                     | `PortalCorte`: los cuatro campos, `origen` (`entorno` \| `configuracion`), `portal_url`, `version`, `updated_at` |
| `PUT /api/v1/corte/configuracion` (`portal_corte.configurar`) | `actions/configurar_portal_corte.ts` | Solo los campos enviados; `version` 0 la crea, 409 si cambió; diff en `audit.cambios` (`portal_corte`, 1)         |
| `GET /api/v1/internal/corte/configuracion` (`INTERNAL_TOKEN`) | `verPortalCorte`                     | Lo mismo, para `coa`                                                                                              |

Con `version = 0` la vista sale de `ROUTERS_SERVICIO_PORTAL_V4/_V6/_PUERTO` y `COA_SUSPENDER` (siembra);
desde la primera edición el entorno ya no se lee. Sin caché: el reconciliador y el diagnóstico leen la fila
en cada pasada (`configCorteVigente` de `#network/routeros/corte_vigente`). Contrato:
`contratos/control-velocidad.md` §10.7. Pruebas: `tests/portal/portal_corte.spec.ts`.

## Eventos

Emite `portal.config_cambiada` (`empresa_id: null`, `campos` de `portal_v4`, `portal_v6`, `portal_puerto`,
`modo_suspension`) al cambiar el portal de corte: `routeros` reconcilia todos los routers con API (si
cambió algo de red) y `coa` relee el modo de suspensión. Emite `portal.codigo_corte_emitido` (`codigo_corte_id`,
`servicio_id`, `empresa_id`, `cliente_id`, `router_id`; nunca el código) cuando un suspendido de un router en modo
`codigo` recibe su código (`codigos_corte.ts`, dentro de las acciones de `routeros`). Fuera de eso no emite ni consume eventos propios (`portal.registrar_whatsapp` tampoco: el permiso de WhatsApp no
cambia estado de negocio de Argos). Las acciones de A3 que llama emiten los suyos
(`promesa.creada`, `comprobante.recibido`; el webhook de la pasarela emite `pago.registrado` y
`servicio.estado_cambiado`).

## Pruebas

`tests/portal/whatsapp.spec.ts` (Postgres y Redis reales): 401 sin sesión, oculto y 422 con WhatsApp
apagado, conector apagado o contrato < 0.6.0 (no disponible, sin detalles internos), acepta y baja con la
fila en `notify.consentimientos_iris` (`argos_portal`, empresa) y auditoría del cliente, baja de Iris,
entrega fallida, `Idempotency-Key`, 422 por estado inválido y una marca por empresa en multiempresa.

`tests/portal/acceso.spec.ts` (Postgres y Redis reales, enviador falso): código al correo registrado por
NIT y por usuario PPPoE, sin enumeración, destino que no sale de la petición, Telegram preferido, por IP
con destino enmascarado y 422, intentos agotados, vencido/usado/reemplazado, límite por cliente, canal
caído (202 igual, error en `portal.enviar_codigo` y sin código guardado), 401 sin sesión, datos solo del cliente de la sesión (factura ajena 404),
salir y sesión vencida, extensión hasta el máximo, edición de contacto con auditoría, 409 y 422.

`tests/portal/seguridad_auditoria_3.spec.ts` (PORTAL-6): con el canal caído el cliente existente responde
igual que el inexistente, el job se encola solo si el cliente existe y la petición no toca el canal, envío
idempotente y vencido, y tiempo parecido. Las pruebas procesan la cola en el mismo proceso con
`procesarCodigosEncolados()` (`tests/portal/ayudas_portal.ts`).

`tests/portal/plantillas_documentos.spec.ts`: migración (conserva la guardada como predeterminada),
varias por tipo, una sola predeterminada, no desactivar la predeterminada, imprimir con y sin
`plantilla_id` (otro tipo o desactivada: 422), PDF de 80 mm con alto según contenido, comprobante de un
cobro de dos empresas (y de un usuario de una sola) y lectura con `SET LOCAL ROLE argosisp_app`.
`tests/portal/documentos.spec.ts`: HTML a PDF (tildes, tablas, listas, salto de página), escape de
datos, PDF del portal con datos, montos y fechas de Guatemala, factura ajena 404 y sin sesión 401, FEL,
PDF del panel con y sin `facturas.ver`, plantilla editable (versión 0, diff, 409, el PDF usa la nueva),
Mustache inválido y triple bigote (422), vista previa y 403 sin `documentos.editar`. Con
`PDF_SALIDA=/ruta` deja los PDF para revisarlos.

`tests/portal/comprobantes.spec.ts`: por IP con archivo válido (pendiente, sin datos internos,
auditoría con canal portal y el archivo solo con nombre y tamaño), archivo de otro tipo, de más de 5 MB
o ausente (422 en `archivo` con texto claro), fecha futura, transferencia sin banco y con el catálogo
público, referencia duplicada (409 sin ids) e idempotencia, IP sin servicio (422), servicio de otro
cliente con sesión (404) y sin sesión (401), lista de la sesión con el motivo del rechazo y el `id` de
las cuentas públicas.

`tests/portal/telegram.spec.ts` (con `CanjearCodigoTelegram` de A6 como lo llama el bot): código y
enlace al bot, solo el hash guardado y sin código en la auditoría, "vinculado" y canal preferido
Telegram, uso único (otro chat 422, reintento del mismo chat), vencido, reemplazado al pedir otro,
código de otro cliente (vincula a su dueño) y sesión ajena que no lo toca, 401 sin sesión, desvincular
con canal a correo e idempotente, 503 sin bot y límite por IP.

`tests/portal/empresa.spec.ts`: valores por defecto con versión 0 y sin cuentas, guardado con auditoría
y diff, lectura pública con las cuentas de la fuente (falsa), documentos con `{{empresa.*}}`, borrar
campos, 409, 422 y 403. Con dos empresas: sin empresa activa 422 `empresa_requerida` (la 1 no cambia),
`X-Empresa-Id` lee y guarda esa empresa con auditoría a su nombre, un usuario acotado usa su única empresa
y recibe 403 en otra, y `/portal/empresa` sigue resolviendo la suya.

`tests/portal/auditoria_unica.spec.ts`: misma IP y servicio auditan una vez (quien-soy y estado por
separado), otra IP u otro servicio se auditan, IP sin servicio, fin de la ventana, ventana `0`, Redis
caído audita, auditoría fallida libera la marca.

`tests/portal/estado.spec.ts`: solo estado y monto (sin datos personales ni IP), IPv6 delegada, IP
desconocida, refleja la reactivación (`CambiarEstadoServicio`), auditoría y contador de límite propio.
Datos de prueba compartidos en `tests/portal/ayudas_portal.ts`.

`tests/portal/limite_peticiones.spec.ts` (Redis real): 429 con `Retry-After` y sin auditoría, contadores
por IPv4 y por /64, fin de la ventana, `0` lo apaga, Redis caído deja pasar, configuración y claves.

`tests/portal/quien_soy.spec.ts`: IPv4, IPv6 en /56 delegado y /64 de enlace, asignaciones sin sesión,
sesión cerrada, X-Forwarded-For falso, sin proxies confiables, cabecera configurable, auditoría y que
no se filtren datos personales.

`tests/portal/promesas.spec.ts`: condiciones por IP sin datos personales (plazo del canal portal, deuda),
abono inicial, aprobación y fecha máxima antes de la siguiente factura; aprobada por IP reactiva y
`/portal/estado` la ve, auditada como sistema/portal con `promesa.creada`; rechazada con motivo legible;
pendiente de aprobación, condiciones no disponibles y 409 legible; IP desconocida 422; monto mayor que la
deuda y fecha pasada 422; `Idempotency-Key`; 429; por sesión (401 sin cookie, 404 servicio ajeno).
