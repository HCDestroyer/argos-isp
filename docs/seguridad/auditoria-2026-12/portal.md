# Auditoría de seguridad: portal del cliente y página de corte (dic. 2026)

A5, 25 dic 2026 (pedido del PM: «Audita seguridad, implementa, parchea y estructura»; «Además mejora e
implementa»). Rama `agente/a5-seguridad`. La revisión anterior (semana 3) está en `docs/seguridad/portal.md`;
aquí va lo nuevo y lo que se volvió a comprobar.

## Alcance

- `apps/portal` (Nuxt + Nitro): proxy `/api/v1/portal/**`, portal cautivo, cabeceras y CSP, páginas
  `/corte`, `/entrar`, `/cuenta`, `/comprobante`.
- `apps/api/app/portal` y `start/routes/portal.ts`: identificación por IP y por código de corte, códigos de
  acceso, entrada con documento y contraseña, «Ver mi cuenta», sesión, comprobantes, promesas, pago en
  línea, anuncios, nodo portal y plantillas de documentos (PDF).

Modelo de amenazas: el portal es público y lo alcanza cualquiera conectado a la red del ISP (también los
suspendidos, que solo ven el walled garden). Atacantes considerados:

1. **Vecino o invitado en la red del cliente**: comparte la IP pública de la sesión PPPoE del cliente (está en
   su Wi-Fi) o, en routers `ip_estatica`/`dhcp_fija` sin amarre IP-MAC, se pone la IP de otro.
2. **Quien obtiene el enlace `/corte?c=<código>`** (captura, historial de un equipo compartido, enlace
   reenviado).
3. **Cualquier cliente** que conoce la contraseña por defecto de su empresa y el NIT/DPI de otro.
4. **Sitio de terceros** que el cliente visita (CSRF) y **operador del panel** con permiso de plantillas.

## Hallazgos

| Id | Severidad | Hallazgo | Estado |
| --- | --- | --- | --- |
| PORTAL-1 | Alta | La sesión de «Ver mi cuenta» (solo IP o código de corte) podía cambiar el correo, los teléfonos, Telegram y WhatsApp: toma de la cuenta persistente | Corregido |
| PORTAL-2 | Media | `GET /portal/destino-corte` entrega el código de corte a una IP identificada solo por asignación (sin PPPoE), y con ese código «Ver mi cuenta» abre la sesión que por IP se negaba | Corregido (2.ª ronda) |
| PORTAL-3 | Baja | Las plantillas de documentos podían sacar datos sin escapar cambiando los delimitadores de Mustache (`{{=<% %>=}}<%& x %>`) | Corregido (mejorado) |
| PORTAL-4 | Alta (diseño) | Contraseña por defecto común a todos los clientes de una empresa + documento = entrar como otro cliente que no la cambió, y fijarle una contraseña | Corregido (2.ª ronda) |
| PORTAL-5 | Baja | La CSP del portal calcula el hash de **todos** los scripts en línea del HTML, así que no protege contra una inyección de HTML | Corregido (3.ª ronda) |
| PORTAL-6 | Baja | `POST /portal/codigo` por identificador: el tiempo de respuesta (y un 503 si el canal falla) dice si el NIT o usuario PPPoE existe | Corregido (3.ª ronda) |
| PORTAL-7 | Baja | `POST /portal/anuncios/:id/eventos` acepta cualquier `visitante`: con 30 peticiones por minuto por IP se inflan vistas y clics | Aceptado |
| PORTAL-8 | Baja | Si `PORTAL_PROXIES_CONFIABLES` se solapa con la red de los clientes, un cliente escribe su `X-Forwarded-For` y suplanta otra IP | Pendiente (recomendación, A6) |
| PORTAL-9 | Baja (doc) | `docs/seguridad/portal.md` decía que HSTS, el límite antes del validador, la `Idempotency-Key` acotada y el actor `cliente` estaban abiertos; ya estaban hechos | Corregido |

Comprobado sin hallazgo (ya cubierto por pruebas de la semana 3 o nuevas lecturas del código):

- **Suplantar la IP con cabeceras**: Nitro agrega la IP del socket al final de `X-Forwarded-For` y borra
  `X-Argos-Nodo-Token`, `X-Argos-Cliente-Ip` y `X-Argos-Cliente-Proto` del navegador; la API recorre la
  cadena desde la derecha y solo cree proxies de `PORTAL_PROXIES_CONFIABLES` (`ip_origen.ts`). Una IP de
  router, servidor o proxy nunca identifica (`identificacion.ts`). `X-Forwarded-Host` no se usa para armar
  URLs en el portal.
- **Cambiar un id en la URL**: facturas, PDF, XML, notas, pagos, cobros en línea, comprobantes y promesas
  filtran por el cliente de la sesión o el servicio de la IP/código (`seguridad.spec.ts`, `varios_servicios.spec.ts`).
- **Código de corte**: 13 símbolos base32 (65 bits de `randomBytes`), uno por suspensión, vence a los 30 min
  de reactivar; un código inexistente cuenta en `PORTAL_LIMITE_CODIGOS_FALLIDOS` por IP; nunca va en
  eventos ni auditoría (`camposEntradaOcultos`), el log de acceso solo escribe el patrón de la ruta y el
  portal lo quita de la barra de direcciones.
- **Código de acceso**: 6 dígitos (`randomInt`), HMAC con `APP_KEY` y la solicitud, comparación en tiempo
  constante, 10 min, 5 intentos por código con `UPDATE` atómico antes de comparar, 5 códigos por cliente y
  hora, destino siempre el registrado (nunca uno de la petición) y el código va como `secreto` (ni
  `notify.envios` ni la auditoría lo guardan).
- **Comprobantes**: tipo por la firma de los bytes (JPG, PNG, WebP, PDF), 5 MB antes de leer a memoria, un
  solo archivo, el nombre original es un dato; la ruta la arma A3 en el almacenamiento compartido; el
  portal no sirve archivos subidos. Logos SVG con `Content-Security-Policy: sandbox` y `nosniff`; imágenes
  de anuncios solo PNG/JPEG/WebP.
- **Promesas y pagos**: el monto no se acepta del cliente (A3 lo calcula; `dinero()` no admite negativos);
  CSRF bloqueado por `Origin`/`Sec-Fetch-Site` en el proxy y `SameSite=Strict` en la cookie.
- **XSS en el portal**: ningún `v-html` ni `innerHTML`; `?volver=` solo admite dos rutas fijas; el botón de
  un anuncio solo `http(s)://` o ruta propia que no empieza con `//`.
- **PDF**: `htmlAPdf` (pdfkit) no ejecuta scripts ni descarga nada (`<img>` solo del mapa de imágenes).

### PORTAL-1 · Alta · Corregido

**Ruta de ataque.** Un invitado en el Wi-Fi de un cliente suspendido (comparte la IP pública de su sesión
PPPoE), o quien tenga el enlace `/corte?c=<código>`, pulsa «Ver mi cuenta» (`POST /portal/corte/sesion`,
decisión del PM: «Sí, directo») y recibe la sesión del cliente. Con ella llamaba a
`PUT /portal/contacto { email: "atacante@…" }` (o `POST /portal/telegram/vincular` con su propio Telegram),
y después `POST /portal/codigo` con el NIT del cliente: el código de acceso llega al atacante y abre sesiones
normales de 4 h, repetibles, aunque el servicio ya esté activo. Con la sesión veía facturas, NIT, dirección
y teléfonos; además podía dar de baja los avisos por Telegram o WhatsApp.

**Archivos.** `apps/api/start/routes/portal.ts` (rutas `PUT /portal/contacto`,
`POST /portal/telegram/vincular`, `POST /portal/telegram/desvincular`, `POST /portal/whatsapp`), que solo
pedían `exigirSesionPortal`.

**Arreglo.** `exigirSesionVerificada` (`app/portal/acceso/sesion.ts`): una sesión `origen = corte` responde
403 `sesion_insuficiente` («Para cambiar tus datos de contacto o tus avisos entra con tu código o tu
contraseña»), el mismo código que ya usaban los contactos (`exigirDocumento`), así que la pantalla muestra
el detalle de la API en su aviso de error. Ver la cuenta sigue siendo directo. OpenAPI regenerado (las
descripciones nombran el 403).

**Prueba.** `apps/api/tests/portal/seguridad_auditoria.spec.ts`, grupo PORTAL-1: por IP y por código de
corte, cambiar correo, móvil, Telegram y WhatsApp responde 403 y el cliente no cambia; con una sesión por
código o contraseña el cambio sí pasa. Sin el arreglo fallan 2 de las 3 pruebas.

### PORTAL-2 · Media · Corregido (2.ª ronda)

**Ruta de ataque.** En un router `ip_estatica` o `dhcp_fija` sin amarre IP-MAC, un vecino se pone la IP de un
cliente suspendido. `POST /portal/corte/sesion` por IP lo rechaza (exige sesión PPPoE vigente,
`abrir_sesion_corte.ts`), pero `GET /portal/destino-corte` (lo llama el portal cautivo en cada 302) lo
identifica por la asignación estática y le entrega el código de la suspensión
(`start/routes/portal.ts`, ruta `/portal/destino-corte`; `actions/emitir_codigo_corte_ip.ts`). Con
`?c=<código>`, «Ver mi cuenta» abre la sesión sin mirar la IP. Desde PORTAL-1 esa sesión ya no cambia los
canales; sigue viendo los datos completos de la cuenta.

**Por qué no se corrige aquí.** Las dos salidas cambian lo que ve un cliente legítimo: (a) que
`destino-corte` solo dé el código con una sesión PPPoE vigente (los clientes de IP estática perderían el
segundo salto con código y verían «no identificado» si su segundo salto sale por Internet); (b) que la
sesión por código exija lo mismo que por IP cuando el código se entregó por IP (los de IP estática no
podrían usar «Ver mi cuenta»). Es la misma decisión de «Ver mi cuenta» del PM, ahora con el caso de IP
estática a la vista. Recomendación: (b), guardando en `core.codigos_corte` cómo se entregó el código.

**Arreglo (2.ª ronda, rama `agente/a5-seguridad-2`; se siguió la recomendación (b) por la instrucción
permanente del PM).** `EmitirCodigoCortePorIp` mira si la IP de la petición está en una sesión PPPoE vigente del
servicio; si no, marca el código con `core.codigos_corte.entregado_sin_sesion_en` (columna nueva, migración
`1798191615901_portal_seguridad_2`; la primera marca deja su fila de auditoría, sin el código). `AbrirSesionCorte`
trata un código marcado como la IP: exige que la IP de la petición esté en una sesión PPPoE vigente del servicio;
si no, 422 `no_identificado` con el texto «Con esta conexión no podemos abrir tu cuenta directamente. Entra con tu
documento y contraseña o pide un código a tu correo o Telegram.» (el mismo texto vale ahora para la IP sin sesión).
La página `/corte` ya muestra ese detalle en su aviso «No pudimos abrir tu cuenta desde aquí» con el botón «Entrar
con documento o código»; no cambia la pantalla. El monto, el estado en vivo, el comprobante y la promesa siguen
funcionando con el código (no muestran datos personales). Los clientes PPPoE no cambian: su código no se marca y
el segundo salto por Internet sigue abriendo la cuenta.

**Instalación existente.** La columna nace vacía: los códigos ya abiertos no quedan marcados hasta que
`destino-corte` los vuelva a entregar (la siguiente sonda del teléfono del cliente), así que nada se rompe al
actualizar.

**Prueba.** `tests/portal/seguridad_auditoria_2.spec.ts`, grupo PORTAL-2: router de IP estática → el código
queda marcado y «Ver mi cuenta» responde 422 desde otra IP y desde la misma; con una sesión PPPoE vigente de la IP
de la petición sí entra; un cliente PPPoE no queda marcado y entra desde el segundo salto. Sin el arreglo falla la
primera.

### PORTAL-3 · Baja · Corregido (mejorado)

**Ruta de ataque.** Quien tiene `documentos.editar` en el panel guarda una plantilla con
`{{=<% %>=}}<p><%& cliente.nombre %></p>`. La regla de `validarPlantilla` solo buscaba `{{{` y `{{&` en el
texto, así que pasaba y el nombre del cliente (que el cliente no edita, pero sí la oficina o una importación)
salía sin escapar en el HTML del aviso de cobro, el recibo o la nota. El impacto es limitado: `htmlAPdf` no
ejecuta scripts ni descarga nada; solo deja meter marcas en el PDF.

**Archivo.** `apps/api/app/portal/documentos/render.ts` (`validarPlantilla`).

**Arreglo.** Además del texto, se recorren los tokens de `Mustache.parse` (también dentro de secciones) y se
rechazan `&`, `{`, `=` (cambio de delimitadores) y `>` (parciales, que no existen): 422 en `html`.

**Prueba.** `seguridad_auditoria.spec.ts`, grupo PORTAL-3 (delimitadores con `&` y `{`, dentro de una
sección, triple bigote, `{{ &`, parcial; un nombre con marcas sale escapado). Sin el arreglo fallan las dos.
Pendiente para A4: el espejo del panel (`apps/web/app/utils/esquemasConfiguracion.ts`) aún valida solo
`{{{` y `{{&`; la API responde 422 igual.

### PORTAL-4 · Alta (diseño) · Corregido (2.ª ronda)

**Ruta de ataque.** La contraseña por defecto de una empresa (`core.portal_contrasenas_defecto`) es la misma
para todos sus clientes y se les entrega a todos. Un cliente que la conoce y sabe el NIT o DPI de otro (sale
en facturas, contratos, recibos) entra con `POST /portal/entrar` como ese otro, si nunca la cambió. La
sesión exige cambiarla, pero el cambio pide la actual (la por defecto, que el atacante conoce): fija una
propia, el dueño queda fuera y el atacante ve sus datos cuando quiera. El límite (5 fallos por documento, 20
por IP en 15 min) no ayuda: basta un intento por víctima.

**Archivos.** `app/portal/acceso/contrasenas.ts`, `actions/entrar_con_contrasena.ts`,
`actions/cambiar_contrasena.ts`.

**Recomendación (cambia el comportamiento, por eso no se implementa).** Contraseña inicial **por cliente**
(generada al crear el cliente y entregada en el contrato o por el canal registrado) en vez de una por
empresa; o, como mínimo, que la primera entrada con la por defecto pida además un código de acceso al
correo o Telegram registrado antes de dejar fijar la propia.

**Arreglo (2.ª ronda, la opción «como mínimo» de la recomendación).** Con la contraseña por defecto,
`POST /portal/entrar` ya no abre sesión: envía un código de acceso (el mismo mecanismo de `POST /portal/codigo`:
6 dígitos, HMAC, 10 min, 5 intentos, `PORTAL_CODIGO_MAX_HORA`, destino siempre el registrado) con
`core.portal_codigos.proposito = contrasena_defecto` y responde `200 PortalEntrada { resultado: codigo_requerido,
codigo: { solicitud, expira_en, destino enmascarado } }`. El mensaje dice «Alguien está entrando por primera vez…
Si no fuiste tú, ignora este mensaje». `POST /portal/verificar` con ese código abre la sesión `origen: contrasena`
con `debe_cambiar_contrasena`, y el cliente fija la suya. Sin correo ni Telegram registrado (o sin el canal
configurado en el servidor): 403 `sin_canal_registrado`, «Es tu primera vez con la contraseña que te dio <empresa>.
Para confirmar que eres tú te enviamos un código a tu correo o Telegram, pero no tienes ninguno registrado.
Comunícate con <empresa> para que registren tu correo o tu Telegram y vuelve a intentarlo.» Solo se responde tras
acertar la contraseña (sin enumeración) y no cuenta como intento fallido. Además, la sesión de «Ver mi cuenta» en
`/corte` ya no puede llamar `POST /portal/contrasena` (403 `sesion_insuficiente`): quien estuviera en el Wi-Fi del
cliente y supiera la contraseña de la empresa fijaba una propia. Archivos:
`actions/entrar_con_contrasena.ts`, `actions/solicitar_codigo.ts` (`emitirCodigoAcceso`), `actions/verificar_codigo.ts`,
`acceso/sesion.ts`, `start/routes/portal.ts`, `esquemas.ts` (`PortalEntrada`); portal: `pages/entrar.vue`,
`composables/useAccesoPortal.ts`.

**Lo que ve el cliente.** En `/entrar`, tras escribir documento y la contraseña de la empresa pasa al paso del
código con el aviso «Confirma que eres tú · Es tu primera vez con la contraseña que te dio la empresa. Escribe el
código que te enviamos y después elegirás tu propia contraseña.» y «Te lo enviamos a m***a@e***.com». Después,
`/cambiar-contrasena` como antes. La ayuda del campo dice que se le enviará un código. Sin canal, el aviso de error
con el texto de arriba. Quien ya tiene contraseña propia no nota nada.

**Instalación existente.** Las filas de `core.portal_codigos` quedan `acceso`; las sesiones ya abiertas siguen
valiendo. Un cliente sin contraseña propia ni canal registrado ya no entra con la de la empresa: la oficina le
registra el correo o el Telegram. Cambia el contrato de `POST /portal/entrar` (`PortalSesion` → `PortalEntrada`):
el portal de esta misma versión es el único cliente; un nodo portal remoto debe actualizarse a la vez.

**Prueba.** `tests/portal/seguridad_auditoria_2.spec.ts`, grupo PORTAL-4 (sin código no hay sesión ni cambio de
contraseña, un código inventado no sirve, el titular sí entra; sin canal 403 y la contraseña errada sigue genérica;
la acertada no suma fallos; límite de códigos; la sesión de `/corte` no fija la contraseña) y
`acceso_contrasena.spec.ts` actualizado. Portal: `tests/nuxt/contrasena.test.ts` y `tests/e2e/acceso.spec.ts`
(paso del código y caso sin canal, 390 y 1280 px, claro y oscuro, axe).

### PORTAL-5 · Baja · Corregido (3.ª ronda)

`apps/portal/server/utils/cabecerasSeguridad.ts` (`cspDeHtml`) calcula el hash de cada `<script>` en línea
del HTML ya renderizado, venga de Nuxt o no. Hoy no hay inyección posible (Vue escapa todo y no hay
`v-html`), pero si un día la hubiera, el script inyectado quedaría permitido por su propio hash: la CSP no es
una segunda barrera. `docs/seguridad/portal.md` dice «el hash de cada script en línea que pone Nuxt».
Recomendación: hashear solo los scripts que emite Nuxt (estado, modo de color, importmap), reconocidos por
sus atributos o su contenido fijo, o pasar a `nonce`; necesita una prueba en navegador de las cuatro
páginas, por eso no va en esta tanda.

**Arreglo (3.ª ronda, rama `agente/a5-seguridad-3`).** `nonce` por petición (128 bits de `randomBytes`). El
plugin `server/plugins/seguridad.ts` lo pone en el hook `render:html` solo en las partes que arma Nuxt
(`head`: modo de color e importmap; `bodyAppend`: `window.__NUXT__.config` y el payload) con
`marcarScriptsDeNuxt`, y `render:response` manda `script-src 'self' 'nonce-…'`. Lo que renderizan los
componentes (`body`, con `#teleports`) y los teleports a `body` (`bodyPrepend`) nunca reciben el nonce: un
`<script>` inyectado ahí no corre. `cspDeHtml` y los hashes desaparecen. Nuxt reconoce ese nonce en el
`head` (`extractCspNonce`) y lo reutiliza en sus scripts de streaming. `docs/seguridad/portal.md` corregido.

**Prueba.** `apps/portal/tests/nuxt/seguridad.test.ts` (PORTAL-5: un `<script>` ajeno en el cuerpo o en un
teleport no recibe el nonce y la CSP no tiene ni su hash ni `unsafe-inline`; con el código anterior ese
script entraba por su hash), `tests/servidor/portal.test.ts` (servidor de producción: cada script de
`/corte`, `/entrar`, `/cuenta` y `/contacto` lleva el nonce de la cabecera y cambia en cada petición) y
`tests/e2e/csp.spec.ts` (`pnpm test:e2e:csp`, servidor de producción en Chromium: entrada, código, corte y
cuenta, 390 y 1280 px, claro y oscuro, sin evento `securitypolicyviolation` ni mensaje de CSP en consola, la
página hidrata y el modo de color se aplica). Sin el nonce en `head` la prueba de navegador falla (el
importmap queda bloqueado y la página no hidrata).

### PORTAL-6 · Baja · Corregido (3.ª ronda)

`POST /portal/codigo` con `identificador`: si el cliente no existe responde al instante con la respuesta
ciega; si existe, envía el correo o el Telegram dentro de la petición (cientos de ms) y responde 503 si el
canal falla (`actions/solicitar_codigo.ts`). Con el límite por IP (30 por minuto) se puede confirmar si un
NIT o usuario PPPoE es cliente. Recomendación: encolar el envío y responder igual en los dos casos.

**Arreglo (3.ª ronda, rama `agente/a5-seguridad-3`).** Por identificador, `portal.solicitar_codigo` solo
busca al cliente y, si existe, encola el job `enviar` en la cola BullMQ `portal-codigos`
(`app/portal/cola_codigos.ts`: `jobId = codigo-<solicitud>`, sin el código, 3 intentos con backoff); si no
existe, hace la misma ida y vuelta a esa cola sin encolar. Responde siempre 202 con la solicitud ciega
(mismo cuerpo, mismo status, tiempo parecido) y nunca 503 por el canal; si Redis falla tampoco cambia la
respuesta (queda en el log y como `envio: no_encolado` en la auditoría). El worker (dentro de
`node ace notify:worker`, que ya carga los canales) corre la acción nueva `portal.enviar_codigo`
(`actions/enviar_codigo.ts`): genera el código, guarda el hash con esa solicitud y lo envía al destino
registrado; es idempotente por `solicitud` (UNIQUE), no envía una solicitud vencida, respeta
`PORTAL_CODIGO_MAX_HORA` y, si el canal falla, audita el error y no deja código (el fallo queda en la cola
y en `audit.acciones`). Las dos filas de auditoría comparten el `request_id` de la petición. Por IP y en la
primera entrada con la contraseña de la empresa el envío sigue en la petición: ahí el cliente ya está
identificado y la respuesta lo dice a propósito.

**Prueba.** `apps/api/tests/portal/seguridad_auditoria_3.spec.ts`: con el canal caído, cliente existente e
inexistente dan la misma respuesta (status, cabecera, claves, destino, vigencia), el error queda en
`portal.enviar_codigo` con el `request_id` de la petición y no hay código; el job existe solo para el
cliente existente y no lleva el código, la petición no envía nada ni escribe en `notify.envios`; procesar
dos veces envía una sola vez; encolar dos veces deja un job; vencida no se envía; la mediana de tiempo de
los dos casos difiere menos de 150 ms. Sin el arreglo fallan 2 de las 4 (503 contra 202 y sin job).
`acceso.spec.ts` y las demás suites que piden código por identificador procesan la cola con
`procesarCodigosEncolados()`.

### PORTAL-7 · Baja · Aceptado

Las métricas de anuncios son informativas; el límite por IP y la clave única por visitante bastan.

### PORTAL-8 · Baja · Pendiente (recomendación para A6)

`resolverIpOrigen` (`app/portal/ip_origen.ts`) sigue la cadena mientras la IP sea un proxy confiable. Si
`PORTAL_PROXIES_CONFIABLES` incluyera la red de los clientes (p. ej. `172.16.0.0/12` con un pool PPPoE en
`172.20.0.0/16`), el `X-Forwarded-For` que escribe el cliente se tomaría como su IP. Producción usa la /24 de
compose y el síntoma sería visible (esos clientes saldrían «ip_de_proxy»), por eso es baja. Recomendación
para A6: que el diagnóstico de corte avise si alguna red de `network.redes_ipv4` se solapa con
`PORTAL_PROXIES_CONFIABLES`.

### PORTAL-9 · Corregido

`docs/seguridad/portal.md` actualizado: HSTS (Caddy), límite antes del validador, `Idempotency-Key`
acotada, actor `cliente` y la regla nueva de PORTAL-1.

### Páginas HTML de la API (pendiente del índice y de NUC-4) · Corregido (3.ª ronda)

`apps/api` no ponía `X-Frame-Options` ni `frame-ancestors`: en un despliegue sin el Caddy del instalador (el
Caddyfile de producción sí pone `X-Frame-Options: DENY` en el dominio de la API) la página de la pasarela de
prueba (`GET /pasarela/falsa/:cobro`, la única respuesta HTML de la API) y los PDF (aviso de cobro, recibo,
nota de crédito) podían meterse en un iframe ajeno. Se revisó quién los muestra en un iframe: el panel
muestra los PDF y los comprobantes desde una URL `blob:` (`FacturaImpresion`, `ComprobanteArchivo`,
plantillas, libros) y el portal no usa iframes, así que `DENY` no rompe nada.

**Arreglo.** `app/shared/cabeceras_seguridad.ts` (el middleware de NUC-4) pone en toda respuesta
`X-Frame-Options: DENY` y `Content-Security-Policy: frame-ancestors 'none'` (si el handler pone su propia CSP,
como los logos SVG y los adjuntos con `sandbox`, se respeta), y al terminar el handler, si la respuesta es
`text/html`, cambia la CSP por `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:;
base-uri 'none'; frame-ancestors 'none'` (sin scripts ni recursos; sin `form-action` porque el formulario de
la pasarela de prueba termina en un 303 al portal y Chrome aplica `form-action` a esa redirección). Los PDF
solo llevan `frame-ancestors` para no tocar el visor del navegador.

**Prueba.** `tests/portal/seguridad_auditoria_3.spec.ts`, grupo «páginas HTML de la API»: la pasarela de
prueba (CSP HTML completa y el formulario sigue ahí), el PDF del aviso de cobro del portal y del panel, un
JSON del portal y un 404 llevan `DENY` y `frame-ancestors 'none'`. Sin el arreglo fallan las dos. Se
corrieron sin cambios las suites que miran cabeceras propias: `core/seguridad_nucleo`, `core/empresas`,
`core/apariencia`, `portal/marca_empresas`, `portal/soporte_iris`, `portal/anuncios`, `billing/pasarela` y
`portal/documentos`.

## Verificación automática

`apps/api/tests/portal/seguridad_auditoria_3.spec.ts` corre en CI con `tests/portal`: falla si la respuesta
de `POST /portal/codigo` por identificador vuelve a depender de si el cliente existe o si una respuesta de la
API pierde `X-Frame-Options`. En el portal, `tests/nuxt/seguridad.test.ts` y `tests/servidor/portal.test.ts`
(CI) fallan si un script que no es de Nuxt recibe el nonce o si la CSP vuelve a hashes;
`pnpm test:e2e:csp` revisa las cuatro páginas en el navegador (no está en CI: los e2e del portal no corren
ahí).

`apps/api/tests/portal/seguridad_auditoria.spec.ts` corre en CI con el resto de `tests/portal`: si una ruta
vuelve a dejar cambiar los canales con la sesión de `/corte`, o una plantilla vuelve a admitir delimitadores
o `&`, falla. `tests/portal/seguridad.spec.ts` sigue exigiendo límite de peticiones en cada ruta `/portal/*`.

## Pendientes para otros

| Qué | Quién |
| --- | --- |
| Espejo de la validación de plantillas (`{{=`, `{{>`) en `apps/web/app/utils/esquemasConfiguracion.ts` | A4 |
| Aviso de solapamiento de `PORTAL_PROXIES_CONFIABLES` con redes de clientes | A6 |
