# integraciones/iris · Conector con Iris (A1)

Iris (operación de campo: tickets, órdenes, agenda y comercial) lee y escribe en Argos con el token
del usuario técnico «Iris», y Argos abre sus tickets, órdenes y prospectos con autologin. Contrato
espejo: `.claude/integration/contratos/iris.md` (§1; pedidos A2 y A8). Mismo patrón que el conector
Horus (`app/integraciones/horus`, contrato `horus.md` §1), con sus propias tablas.

## Reglas

- **Argos funciona completo sin Iris.** El conector viene **apagado**; nada de AAA, facturación,
  corte ni portal llama a este módulo.
- **Secretos** (`iris_pat_`, secreto del receptor de Iris, secreto del receptor de Argos) cifrados
  con `app/shared/cifrado.ts`; salen como `***` en la API y en la auditoría.
- **Sin caché**: la configuración se lee de la base en cada uso (`configIris`), así no hay nada que
  invalidar (regla 5).
- `IRIS_PERMITIR_HTTP=true` (laboratorio) permite `http://`; en producción solo `https://`.

## Piezas

| Archivo                                                            | Qué hace                                                                                                                                                   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `configuracion.ts`                                                 | Fila única `integraciones.iris_conector`, vista del panel, escritura con diff y `destinoWebhooksIris()` para A6                                            |
| `actions/configurar_iris.ts`                                       | `iris.configurar`: URL, token y receptor a mano (alternativa al enlace)                                                                                    |
| `actions/generar_enlace_iris.ts`, `actions/canjear_enlace_iris.ts` | Enlace de conexión: Argos genera, Iris canjea (15 min, un uso, un enlace nuevo anula los anteriores, la misma petición repetida recibe la misma respuesta). Desde el contrato 0.3.1 el canje informa `alcance_global` y `empresas[]` (`id`, `nombre` comercial, `nit` o null) del alcance del usuario técnico Iris |
| `actions/autorizar_iris.ts`, `autorizacion.ts`                     | «Conectar con un botón» (contrato 0.4.0 §1.4): origen de Iris, PKCE S256, `crearCodigoIris` (el mismo código del enlace, compartido con `generar_enlace_iris.ts`) y la vista previa de la pantalla. Ver abajo |
| `actions/informar_contrato_iris.ts`                                | `PUT /integraciones/iris/contrato` (contrato 0.5.0): Iris informa la versión del contrato que habla; ver «Versión y compatibilidad» |
| `actions/abrir_en_iris.ts`                                         | «Ver en Iris»: el servidor pide el ticket a `POST <iris>/api/v1/integraciones/argosisp/sso/tickets` con el `iris_pat_`; `usuario.correo_verificado` siempre `false` (0.3.1)                                  |
| `#core/integraciones_iris.ts`, `#core/usuario_tecnico.ts`          | Usuario técnico «Iris» (rol `integracion_iris`, `PERMISOS_IRIS` = §1.1 que existen en `permisos.ts`); el helper es el mismo que usa Horus                  |
| `#core/actions/emitir_ticket_sso.ts`                               | Autologin con Argos de destino, compartido con Horus (`conector: 'iris'`)                                                                                  |

Reutiliza de Horus, sin cambiarlo: `hashCodigo` y la vigencia del enlace, `generarSecretoWebhook`,
`EnlaceVencido`, `urlPublicaApi` y la acción `ResolverIps` del núcleo. El canje tiene su propio
validador (`canjearEnlaceIrisValidator`: el de Horus más `code_verifier`); el canje de Horus no cambia
(ni `code_verifier` ni `panel_url`).

## Rutas y permisos

| Ruta                                                               | Permiso                                                | Acción                                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------ |
| `GET /integraciones/iris`                                          | `iris.ver`                                             | vista (secretos `***`, `requiere_reconectar`, 0.6.2)   |
| `GET /integraciones/iris/estado`                                   | `iris.abrir` o el `atk_` de Iris                       | `{ activo, version_argos, contrato }` (botón «Ver en Iris»; Iris lee las versiones) |
| `PUT /integraciones/iris/contrato`                                 | `sso.emitir` (solo el `atk_` de Iris)                  | `iris.informar_contrato`                               |
| `PUT /integraciones/iris/sincronizacion`                           | `sso.emitir` (solo el `atk_` de Iris)                  | `iris.informar_sincronizacion` (0.8.0)                 |
| `PUT /integraciones/iris`                                          | `iris.configurar`                                      | `iris.configurar` (con `version`)                      |
| `POST /integraciones/iris/enlace`                                  | `iris.configurar`                                      | `iris.generar_enlace`                                  |
| `GET /integraciones/iris/autorizar/vista-previa?iris=`             | `iris.configurar`                                      | lectura (sin auditoría): origen, `origen_conocido`, empresas |
| `POST /integraciones/iris/autorizar`                               | `iris.configurar`                                      | `iris.autorizar`                                       |
| `POST /integraciones/iris/conexion/canjear`                        | público (código del enlace)                            | `iris.canjear_enlace`                                  |
| `POST /integraciones/iris/conexion/revocar`                        | `sso.emitir` (solo el `atk_` de Iris, que se revoca)   | `iris.revocar_conexion` (204; repetido → 401, 0.6.3)   |
| `POST /integraciones/iris/abrir`                                   | `iris.abrir`                                           | `iris.abrir` (destinos `ticket`, `orden`, `prospecto` con `id_externo`; `plantilla_whatsapp` con `ruta`, 0.16.1) |
| `POST /integraciones/iris/sso/tickets`                             | `sso.emitir` (solo el `atk_` de Iris)                  | `sso.emitir` (destinos `cliente`, `servicio`)          |
| `POST /integraciones/iris/resolver`                                | `ip.resolver`                                          | `ip.resolver` (pedido A8, igual que Horus)             |
| `GET/POST /integraciones/iris/tokens`, `POST …/tokens/:id/revocar` | `iris.ver`, `iris.generar_token`, `iris.revocar_token` | tokens del usuario técnico                             |

Los permisos `iris.*` son solo del `admin`.

## Conectar con un botón (contrato 0.4.0 §1.4)

Alternativa al enlace de §1.3 (que sigue igual): el admin pulsa «Conectar con Argos» en Iris, Iris
abre `<panel>/integraciones/iris/autorizar?iris=&state=&code_challenge=&code_challenge_method=S256`
y el admin aprueba en Argos.

- **Origen.** `iris` se normaliza a `https://host[:puerto]` (`normalizarOrigenIris`; `http://` solo
  con `IRIS_PERMITIR_HTTP`; sin usuario, ruta, consulta ni fragmento → 422 `iris_origen_invalido`).
  Es **conocido** si coincide con el origen de la URL del conector Iris o con `ARGOSISP_IRIS_ORIGENES`
  (lista separada por espacios). Si no, `confirmar_origen` debe ser su host (con puerto si lo lleva,
  sin distinguir mayúsculas): si falta o no coincide, 422 `iris_origen_no_confirmado`.
- **PKCE.** `code_challenge` base64url de 43 caracteres (422 `code_challenge_invalido`);
  `code_challenge_method` solo `S256`. `state`: 16 a 256 caracteres `A-Z a-z 0-9 . _ ~ -` (422 de
  validación).
- **Código.** `crearCodigoIris`: el mismo de §1.3 (15 min, un uso, anula los anteriores sin usar de
  los dos tipos, solo su SHA-256), con `code_challenge` y `origen_iris` en `integraciones.iris_enlaces`.
- **Respuesta.** `{ redirigir_a: <iris>/administracion/integraciones/argos/vuelta#codigo=…&api=<API_PUBLIC_URL>&state=… }`,
  valores codificados para URL y todo en el fragmento. La auditoría (`iris.autorizar`) guarda
  `codigo: ***`, el origen y si era conocido; no emite evento (como el enlace).
- **Canje.** Un código con `code_challenge` exige `code_verifier` (43 a 128 caracteres) y compara
  `base64url(SHA-256(verifier))` en tiempo constante. Si falta o no coincide: 401 `codigo_invalido`,
  el error queda auditado y el código queda gastado (`rechazado_en`; después, 410). El enlace de §1.3
  no lo pide. `code_verifier` se audita como `***`.
- **`panel_url`.** El canje responde además `panel_url` (`PANEL_URL_PUBLICA`, la misma variable del
  autologin; en `docker-compose.produccion.yml` es `https://${DOMINIO_PANEL}`). Una respuesta guardada
  antes de 0.4.0 se completa con el valor actual al repetirse.
- **Vista previa** (`vistaPreviaAutorizacionIris`): `{ origen_normalizado, origen_conocido,
  alcance_global, empresas[] }` con las mismas empresas que el canje (`empresasDelAlcance` del usuario
  Iris; si aún no existe, nacerá global: todas las activas).
- Rechazar no llama a la API: el panel navega a `<iris>/…/vuelta#error=rechazado&state=…`.

## Versión y compatibilidad (contrato 0.5.0, §3.3)

- **`version_argos` y `contrato`.** El canje (las dos variantes, §1.3 y §1.4) y
  `GET /integraciones/iris/estado` responden `version_argos` (la versión instalada,
  `ARGOSISP_VERSION` de la imagen vía `versionInstalada()` de `#monitoreo/version`, la misma de
  `GET /version`; `desarrollo` fuera de una imagen publicada) y `contrato` (`CONTRATO_IRIS`, hoy
  `"0.15.0"`: la versión del contrato que habla este Argos). Desde 0.9.0 (§4.3) también
  `capacidades: { aprovisionamiento: [{ empresa_id, ftth, wireless, tr069 }] }` (una fila por empresa
  activa; hoy todo `false`: Argos no tiene SmartOLT ni ACS, ver `#integraciones/equipos`). Una repetición del canje sale con los
  valores actuales.
- **Contrato del conector.** El canje acepta `contrato` opcional (semver, `FORMATO_SEMVER`; 422 si no
  lo es) y lo guarda en `integraciones.iris_conector.contrato` (diff en `audit.cambios`). Sin él queda
  null: un Iris anterior a 0.5.0. Reconectar sin `contrato` lo vuelve a null. Entra en el hash de
  idempotencia del canje solo si viene (el de una petición sin él no cambia).
- **`PUT /integraciones/iris/contrato { contrato }`** (`iris.informar_contrato`): lo actualiza, p. ej.
  cuando Iris se actualiza sin reconectar. Solo el `atk_` del usuario técnico Iris (403 a cualquier
  otra credencial, aunque sea admin; con conector preparado por enlace, solo el `atk_` de ese canje,
  como el autologin); funciona con el conector apagado. Permiso de la ruta: **`sso.emitir`**, el mínimo
  que el token de Iris ya tiene (§1.1): un permiso nuevo no llegaría a los tokens ya emitidos (el
  token recorta a `PERMISOS_IRIS` al crearse) y obligaría a reconectar cada Iris. Responde
  `{ contrato_iris, version_argos, contrato }`.
- **`GET /integraciones/iris/estado`** acepta `iris.abrir` (panel) o el `atk_` de Iris (que no tiene
  `iris.abrir`); la ruta es `permiso: null` y lo comprueba `exigirEstadoIris`. Cualquier otro: 403.
- **`conectorAdmite(version)`** (`configuracion.ts`, para A6): true si el contrato guardado es ≥
  `version` (semver con prerelease: `0.5.0-rc.1 < 0.5.0`); sin conector, sin contrato o con uno que
  no es semver, false. Los webhooks nuevos de 0.5.0 (`servicio.datos_cambiados`,
  `catalogo.cambiado`, `inventario.traslado_*`) solo deben salir con `conectorAdmite('0.5.0')`.
  `compararSemver` y `contratoAdmite` son las funciones puras.

## Receptor de Argos y «hay que volver a conectar» (contrato 0.6.2)

- **`receptor_argos`** (boolean, opcional) en el cuerpo del canje (§1.3 y §1.4) y de
  `PUT /integraciones/iris/contrato`: si Iris tiene guardados la `url` y el `secreto` del receptor
  de Argos que entrega el canje. Se guarda en `integraciones.iris_conector.receptor_argos`
  (migración `1793889354405_alter_iris_conector_receptor_argos_table`, diff en `audit.cambios`).
  - Canje: con B1, Iris siempre manda `true`. Sin el campo (un Iris anterior) queda **null**; un
    canje nuevo siempre reemplaza el valor anterior. Entra en el hash de idempotencia solo si viene.
  - `PUT`: Iris manda `false` en los conectores canjeados antes de B1. Sin el campo se **conserva**
    el último informado (un Iris que solo informa su contrato no lo borra).
  - Otro tipo (`"si"`, `1`): 422 en `receptor_argos`.
- **`GET /integraciones/iris`** responde `requiere_reconectar` (boolean) y `motivo_reconectar`
  (string o null, `MOTIVO_RECONECTAR_RECEPTOR`). `true` **solo** cuando el último `receptor_argos`
  es `false`; null (nunca informado), `true` o sin conector → `false` y `null`. No se infiere nada del
  contrato ni de la fecha del canje (`reconexionIris(fila)` en `configuracion.ts`). Se quita al volver a
  conectar con B1 (el canje deja `true`) o con un `PUT { receptor_argos: true }`.
- **Host del receptor.** El canje arma `webhook.url` como `<base>/api/v1/integraciones/iris/webhook`
  con la **misma** `base` guardada en el enlace al generarlo (`baseArgos`: `API_PUBLIC_URL`, si no
  `NOTIFY_API_URL`, si no protocolo + host de la petición). Esa base es la que Iris recibe: el enlace
  de §1.3 es `<base>/conectar#…` y en §1.4 va como `api=<base>` en el fragmento. Por eso el host
  coincide siempre con la base de Argos que conoce Iris; **no** coincide con `panel_url` (en
  producción el panel y la API tienen dominios distintos). Prueba: `tests/core/iris_receptor_062.spec.ts`.

## Token huérfano de un canje y reconexión (contrato 0.6.3)

Si Iris rechaza la respuesta de un canje (por ejemplo `422 webhook_invalido`), el `atk_` y el
conector ya existían en Argos. Y al reconectar, Iris sigue usando su conector anterior hasta activar
el nuevo. Reglas:

- **Confirmación = primera llamada autenticada** del `atk_` de un canje (cualquiera). La hace el guard
  de tokens (`token_api_guard.ts` → `esCanjeIrisPorConfirmar` → `actions/confirmar_canje_iris.ts`,
  `iris.confirmar_canje`) **antes** de atender esa llamada, así la llamada ya ve el conector nuevo.
  Excepción: la primera llamada a `POST /integraciones/iris/conexion/revocar` no confirma. Si el guard
  falla, el cron la confirma después (ve `core.tokens_api.ultimo_uso`).
- **Canje directo** (no hay conector en uso: sin fila, desconectado, sin `iris_pat_`, o con un canje
  que nadie confirmó): reemplaza el conector al momento, como antes: apagado, `atk_` anterior
  revocado, canje pendiente de confirmar (`canje_confirmado_en = null`).
- **Reconexión** (`conectorIrisEnUso`: conector con `iris_pat_`, no desconectado y, si vino de un
  enlace, ya confirmado; también uno configurado a mano): el canje **no toca** el conector. Guarda el
  juego nuevo en `pendiente_token_argos_id`, `pendiente_canjeado_en` y `pendiente_secreto_cifrado`
  (`JuegoPendienteIris` cifrado entero: `url_base`, `iris_pat_`, receptor de Iris y su secreto,
  secreto del receptor de Argos, `contrato`, `receptor_argos`; en `audit.cambios` sale `***`).
  - Hasta confirmar, el conector sigue con su `atk_`, URL, `iris_pat_`, secretos, `contrato`,
    `receptor_argos` y `activo`.
  - Al confirmar (primera llamada del `atk_` nuevo) se aplica todo el juego, `token_argos_id` pasa al
    nuevo, `conectado_por_enlace_en` = hora del canje nuevo, `canje_confirmado_en` = ahora, y se
    **revoca el `atk_` anterior**. `activo` no cambia: la integración no se corta.
  - Si el `atk_` nuevo se revoca (endpoint) o vence sin uso (24 h), el juego se descarta y el
    conector anterior queda vivo y sin cambios.
  - Un canje nuevo con una reconexión pendiente la reemplaza (revoca su `atk_`).
  - `GET /integraciones/iris`: `reconexion_pendiente_desde` y `reconexion_vence_en` (opcionales).
- **`POST /integraciones/iris/conexion/revocar`** (`actions/revocar_conexion_iris.ts`,
  `iris.revocar_conexion`): con el mismo `atk_`, sin cuerpo, 204. Revoca ese token. Si es el de una
  reconexión pendiente, la descarta (conector sin cambios). Si es el del conector, lo desconecta
  (`desconexion.ts`): apagado, sin el `iris_pat_` ni los dos secretos de webhooks, `desconectado_en` y
  `motivo_desconexion = revocado_por_iris`; conserva URL, receptor, `conector_id`, `token_argos_id` y
  contrato. Repetido → 401 (ya no autentica). Otra credencial → 403. Sin evento: nadie consume el
  estado del conector por evento y los envíos lo leen de la base. Repetir el canje cuyo token ya se
  revocó → 410.
- **Cron `iris_canjes_sin_uso`** (`app/core/jobs.ts`, cada 5 min, con lock) →
  `actions/vencer_canje_iris.ts` (`iris.vencer_canje`): confirma lo que el guard no alcanzó, descarta
  la reconexión sin uso a las 24 h (`PLAZO_CONFIRMAR_CANJE_IRIS_MS`) y desconecta el canje directo
  sin uso a las 24 h (`motivo_desconexion = canje_sin_uso`). Solo llama a la acción (y solo audita)
  si hay algo que hacer. No es un TTL de caché (regla 5): es el vencimiento auditado de una
  credencial que nadie aceptó.
- Migraciones `1793893516316_alter_iris_conector_canje_063_table` (las filas existentes quedan
  confirmadas) y `1793894670907_alter_iris_conector_reconexion_table` (columnas `pendiente_*`).
- **Compatibilidad.** Un Iris anterior nunca llama a revocar y usa el `atk_` al activar su conector
  (PUT del contrato y primera carga de catálogos), antes de que venza su propio `iris_pat_` (15 min).
- `GET /integraciones/iris` responde `estado_canje` (`pendiente` | `confirmado` | `desconectado` |
  null sin enlace), `canje_vence_en`, `desconectado_en` y `motivo_desconexion` (opcionales en el
  OpenAPI). Encender a mano un conector desconectado (`PUT /integraciones/iris` con `activo: true` y
  un `iris_pat_` nuevo) lo deja **configurado a mano**: sin `conectado_por_enlace_en`, `token_argos_id`
  ni `canje_confirmado_en` (`estado_canje: null`, `canje_vence_en: null`) y sin reconexión pendiente;
  el barrido no lo vuelve a tomar. Iris usa entonces un `atk_` creado en el panel.
- Prueba: `tests/core/iris_revocar_063.spec.ts`.

## Conexión de un paso (contrato 0.8.0, §1.5 y §2.5; parte de A1)

- **Host del receptor y origen aprobado** (`canjear_enlace_iris.ts`, `reglaReceptorIris` y
  `WebhookInvalido` en `autorizacion.ts`): el host (sin puerto, sin distinguir mayúsculas) de
  `webhook.url` debe ser el de `base_url`; y si el código nació del botón (tiene `code_challenge`),
  `origen(base_url)` debe ser el `origen_iris` que aprobó el admin (`iris_enlaces`). Si no:
  `422 urn:argosisp:problema:webhook_invalido` con `errors[0]` `{ field: "webhook.url", rule:
  "mismo_host" }` o `{ field: "base_url", rule: "origen_aprobado" }`, y el código **queda gastado**
  (`gastarCodigoIris`, como un `code_verifier` que no coincide): repetirlo responde `410`. Los
  errores de formato (`422 validacion`) se revisan antes y no lo gastan. Un enlace de §1.3 no tiene
  origen aprobado: solo se exige el mismo host.
- **El botón enciende al confirmar** (columna `encender_al_confirmar`): un canje **directo** de un
  código del botón queda apagado y marcado; la primera llamada autenticada de su `atk_`
  (`iris.confirmar_canje`, también el cron si el guard no alcanzó) pone `activo = true` y quita la
  marca (diff en `audit.cambios`, `encendido_al_confirmar` en la auditoría). Con el enlace (§1.3) y en
  una reconexión `activo` no cambia. Si el admin decide `activo` a mano antes (`PUT
  /integraciones/iris`), la marca se quita. Sin evento: no existe `iris.config_cambiada` (nadie
  consume el estado del conector por evento; los envíos lo leen de la base).
- **`PUT /integraciones/iris/sincronizacion`** (`actions/informar_sincronizacion_iris.ts`,
  `iris.informar_sincronizacion`): Iris informa el avance de su primera sincronización. Solo su
  `atk_` (`exigirTokenIris` en `token_iris.ts`, compartido con el PUT del contrato); funciona con el
  conector apagado. Cuerpo: `sincronizacion_id` (UUID v7), `estado` (`en_curso` | `completa` |
  `con_errores`), `iniciada_en`, `actualizada_en`, `etapas[]` (`recurso` ∈ empresas, zonas, planes,
  routers, cuentas_bancarias, bancos, clientes, servicios, sin repetir; `estado` ∈ pendiente,
  en_curso, completa, con_errores; `procesados`, `total` o null, `error` ≤ 300 o null,
  `terminada_en` o null). Se guarda tal cual (más `recibida_en`) en `iris_conector.sincronizacion`
  (jsonb) y sale en `GET /integraciones/iris` (`sincronizacion`, null si nunca). Misma
  `sincronizacion_id` y mismo `actualizada_en`: 200 con lo guardado, sin escribir. `409
  sincronizacion_vieja` si `actualizada_en` es menor que el guardado para esa sincronización o si la
  `sincronizacion_id` es menor que la guardada (los UUID v7 se comparan como texto en minúsculas).
  Una más nueva reemplaza. Respuesta `{ sincronizacion_id, estado, actualizada_en }`.
- Migración `1794968994910_alter_iris_conector_080_table`. Pruebas: `tests/core/iris_080.spec.ts`.

## Pagos y atención (contrato 0.6.0, §1.1, §7.1, §7.5, §7.6; parte de A1)

- **Permisos del usuario técnico** (§1.1 con los nombres de §9.1): `PERMISOS_IRIS_CONTRATO` suma
  `cuentas_bancarias.ver`, `comprobantes.registrar`, `comprobantes.ver`,
  `comprobantes.reconexion_temporal`, `promesas.ver`, `promesas.crear` y
  `clientes.verificar_identidad` (`PERMISOS_IRIS_060`). `pagos.reportar`,
  `servicios.reconexion_temporal` y `clientes.buscar_por_telefono` no existen en Argos. La migración
  `1793862211681_alter_permisos_iris_060` los suma al rol `integracion_iris` y a los tokens vigentes
  que recortan permisos (idempotente, con diff en `audit.cambios`), como la de 0.5.0.
- **Webhooks de 0.6.0** (`comprobante.aprobado` / `.rechazado`, `promesa.creada` / `.cumplida` /
  `.incumplida` / `.cancelada`): `EVENTOS_IRIS_DESDE_060` y `CONTRATO_EVENTOS_060` en
  `configuracion.ts`; solo a conectores con `conectorAdmite('0.6.0')` (lo aplica A6 en `envios.ts`;
  `contratoMinimoEventoIris(evento)` dice la versión mínima).
- **Cabeceras de atención** (`atencion.ts`): con el `atk_` de Iris, las rutas que declaran
  `cabecerasIris` en `definirRuta` exigen `X-Iris-Actor` (`asistente_ia` | `usuario:<id>`, id de hasta
  64 `A-Z a-z 0-9 _ -`) y `X-Iris-Conversacion` (hasta 128 `A-Z a-z 0-9 . _ : -`); si faltan o están mal
  formadas, `400 cabecera_iris_requerida`. Quedan en `ctx.iris` → `ContextoAccion.iris` y en
  `audit.acciones.iris_actor` / `iris_conversacion` (buscables con
  `GET /bitacora/acciones?iris_conversacion=`). Canal: `ia` con `asistente_ia`, `api` con
  `usuario:<id>` (no existe un canal `integracion`). Otros actores no las necesitan y se ignoran.
- **Documento oculto**: `despachar` (`#shared/rutas`) pasa toda respuesta JSON del `atk_` de Iris por
  `ocultarDocumentoIris`: `nit_cui` sale `"***"` (null sigue null). `GET /clientes?q=` con ese token no
  compara contra el documento. Los webhooks a Iris no llevan valores de documento (solo el nombre
  `nit_cui` en `campos[]` de `cliente.actualizado`).
- **`POST /integraciones/iris/verificar-identidad`** (`clientes.verificar_identidad`, acción
  `#core/actions/verificar_identidad_cliente`): `{ cliente_id, metodo, valor }` → `{ coincide }`.
  Ver `app/core/README.md`.
- **`GET /clientes?telefono=`** (A20): filtro exacto con `coincide_en[]`; con el `atk_` de Iris exige
  las cabeceras. Ver `app/core/README.md`.

## Actor `sistema` y capacidades (contrato 0.14.2, §7.1 y §4.3; parte de A6)

- **`X-Iris-Actor: sistema`**: formato `^(asistente_ia|sistema|usuario:[A-Za-z0-9_-]{1,64})$`. Solo vale
  en la lista cerrada `RUTAS_ACTOR_SISTEMA` (`atencion.ts`): `GET /clientes/:id/contactos`,
  `GET /cuentas-bancarias` y `GET /bancos`, que declaran `actorSistemaIris: true` en `definirRuta`
  (`montarRuta` falla al arrancar si lo declara otra ruta). `despachar` y el middleware
  `actuarComoVinculado` llaman `exigirActorSistemaIris`: en otra lectura `403 actor_no_permitido`, en
  una escritura `422 actor_no_permitido`; con `X-Iris-Conversacion` o `X-Iris-Contacto`,
  `400 cabecera_iris_requerida`. Se audita como el token del conector, canal `sistema`,
  `iris_actor = sistema` y sin conversación.
- **Capacidades de Iris**: el portal (`#portal/soporte/iris_portal`) las lee de
  `GET <iris>/api/v1/integraciones/argosisp/capacidades` (`{ contrato_iris, capacidades }`) con el token
  del panel cuando el conector informa contrato ≥ 0.14.2; antes, de `…/estado`. `403` y `404` son
  error visible (`sin_respuesta`), nunca capacidades supuestas.
- `CONTRATO_IRIS` se subió a `0.14.3` con todas las piezas (ver «Contrato 0.14.3 anunciado») y después a
  `0.15.0` (ver «Contrato 0.15.0 anunciado»).

## Aprobar y rechazar desde la conversación (contrato 0.7.0 §7.7, A23)

`CONTRATO_IRIS = '0.7.0'`. Una persona que atiende la conversación en Iris aprueba o rechaza una
boleta de Iris como su usuario de Argos vinculado, por las rutas de caja:
`POST /comprobantes/:id/aprobar` (`{ facturas?, nota? }`) y `POST /comprobantes/:id/rechazar`
(`{ motivo, causa? }`). Las dos declaran `actuarComoVinculado` (el mismo permiso), `cabecerasIris` e
`antes: exigirIdempotenciaIris` en `start/routes/billing.ts`.

- **Quién decide** (A1, `#core/actuacion_vinculada`): el usuario de Argos vinculado a
  `X-Iris-Actor: usuario:<id>` (vínculo creado solo por el autologin Iris → Argos), activo, con el
  permiso y con la empresa del comprobante entre las suyas ∩ las del token. 403 `actor_ia_no_permitido`,
  `actor_sin_vinculo`, `actor_inactivo`, `actor_sin_permiso`, `actor_sin_empresa`; 409 `iris_apagado`.
- **Cabeceras e idempotencia:** con el token de Iris, `X-Iris-Actor`, `X-Iris-Conversacion` (400
  `cabecera_iris_requerida`) e `Idempotency-Key` (400 `idempotency_key_requerida`; Iris usa
  `iris:aprobar:<id>` / `iris:rechazar:<id>`). La huella incluye `X-Iris-Actor`: la misma clave con otro
  actor es 422 `idempotency_key_reutilizada`, nunca un replay. Desde el panel la clave sigue opcional.
- **Solo comprobantes de Iris** (billing, `exigirComprobanteParaIris` en `app/billing/iris.ts`, desde
  `bloquearComprobante`): con la fila bloqueada (`FOR UPDATE`) y antes de mirar su estado, 403
  `actor_sin_empresa` si la empresa no es del vinculado y 409 `comprobante_no_es_de_iris` si
  `canal ≠ iris`; después, el 409 `comprobante_revisado` de siempre. Por eso, de dos operadores sobre el
  mismo comprobante, uno gana y el otro recibe `comprobante_revisado`.
- **Qué queda:** auditoría con el vinculado como actor (canal `api`), `via_token_id` = token Iris,
  `iris_actor` e `iris_conversacion` (también en las acciones anidadas); `verificado_por` del
  comprobante y `registrado_por` del pago = el vinculado. Pago, asiento, reactivación,
  `CumplirPromesa` y la reconexión temporal (cumplida o cancelada) van en la misma transacción.
- **Webhooks:** `comprobante.aprobado` / `comprobante.rechazado` con la forma de siempre; desde 0.7.1
  (A24) traen además `verificado_iris_actor` (ver Eventos).
- Pruebas: `tests/billing/iris_aprobar_070.spec.ts` (billing) y `tests/core/iris_actuacion_070.spec.ts`
  (mecanismo de A1).

## Eventos

No emite ni consume eventos propios. Los webhooks salientes Argos → Iris (§2.3: `cliente.actualizado`,
`servicio.*`, `asignacion.cambiada`, `inventario.equipo_por_recuperar`) los envía A6 desde `notify`
con `destinoWebhooksIris()` (`{ url, secreto, conector_id }` o null si está apagado o sin receptor),
firmados con `cabecerasFirmadas` de `#integraciones/horus/firma`. El receptor Iris → Argos
(`/api/v1/integraciones/iris/webhook`) está reservado: el canje entrega su URL y secreto, pero el
contrato aún no define eventos de Iris hacia Argos.

## Webhooks Argos → Iris (A6)

Contrato §1.3 y §2.3. `node ace iris:worker` (servicio `iris-worker` del compose) consume el grupo
`iris` del bus y entrega cada 5 s, con el motor común con Horus (`../webhooks_salientes.ts`).

| Archivo | Qué hace |
| --- | --- |
| `envios.ts` | Eventos `cliente.actualizado`, `servicio.creado`, `servicio.config_cambiada`, `asignacion.cambiada`, `servicio.estado_cambiado`, `inventario.equipo_por_recuperar`, `servicio.caidas_repetidas`, `servicio.eliminado`, `router.eliminado`, `servicio.datos_cambiados`, `catalogo.cambiado`, `inventario.traslado_enviado` / `_recibido` / `_cancelado`, `comprobante.*`, `promesa.*` y `cuenta_bancaria.cambiada` → tabla `integraciones.iris_envios`. Payload con lista cerrada de campos y `empresa_id` (nunca `user_ppp`, contraseñas ni secretos); `id = argos-evt-<outbox>` estable; reintentos 1 min, 5 min, 30 min, 2 h, 12 h y luego `fallido` |
| `consumidor.ts` | `ConsumidorIris` (grupo `iris`) |
| `envios_panel.ts` | `GET /integraciones/iris/envios` y `GET /integraciones/iris/envios/resumen` (`iris.ver`): estado, pendientes, fallidos, último error, destino y alcance |

- Solo con `destinoWebhooksIris()` (conector activo con receptor). Un pendiente que encuentra el
  conector apagado queda `descartado`.
- **Alcance:** solo eventos de las empresas del usuario técnico «Iris» (`core.usuarios_empresas` o
  alcance global); sin usuario técnico activo no se envía nada. `cliente.actualizado` no trae
  empresa: se usan las de los servicios no retirados del cliente (`empresas[]`, y `empresa_id` = la
  primera), recortadas al alcance. Un cambio de empresa (`campos: ['empresa']`) sale si la nueva o
  la anterior está en el alcance.
- **Eliminados** (`contratos/eliminar.md` §A6, espejo `iris.md` 0.3.1): `servicio.eliminado`
  (`servicio_id`, `empresa_id`, `cliente_id`, `router_id`) y `router.eliminado` (`router_id`,
  `empresa_id` o null) se arman solo con el payload del evento: la fila ya no existe y no se busca.
  Iris quita su instantánea. Un `router.eliminado` sin empresa (router compartido) llega a
  cualquier conector, como `GET /routers` muestra esos routers a cualquier alcance; con empresa,
  solo si está en el alcance.
- **Datos del servicio y catálogos** (contrato 0.5.0, pedidos A10 a A15):
  `servicio.datos_cambiados` (`servicio_id`, `empresa_id`, `empresas[]` = `[empresa_id]`,
  `cliente_id`, `campos[]` ⊂ `direccion`, `coordenadas`, `referencia`, `contacto_nombre`,
  `contacto_telefono`; solo nombres) sigue el alcance de la empresa del servicio.
  `catalogo.cambiado` (`catalogo`: `zona`·`plan`·`router`, `id`, `empresa_id`, `campos[]`:
  `nombre`, `activo` y, en routers, `coordenadas`; se reenvían todos los que traiga) no trae
  servicio: con `empresa_id` null (zona o router compartido; los planes siempre) llega a cualquier
  conector, como `router.eliminado`; con empresa, solo si está en el alcance. Un `catalogo`
  desconocido no se envía. `cliente.actualizado` reenvía todos sus `campos[]` (también `email` y
  `referencia` desde 0.5.0); nunca valores.
- **Traslados** (contrato 0.5.0, §2.3 y §3.3; los emite A3): `inventario.traslado_enviado`
  (`traslado_id`, `empresa_id`, `bodega_destino_id`, `tecnico` `{ id_externo, correo }` o null,
  `estado`, `lineas[]` `{ producto_id, cantidad, series[] }`, `enviado_en`), `_recibido` (más
  `recibido_en`, `recibido_por`, `metodo_recepcion`, `origen` `iris`·`panel`) y `_cancelado` (más
  `cancelado_en`, `motivo`). Lista cerrada de §2.3 con los valores tal cual los emite A3: no salen
  `numero`, `registrado_por` ni `faltantes` (Iris lee la orden con `GET /inventario/traslados/:id`),
  y nunca la firma. Siguen el alcance de la empresa de la orden.
- **Filtro por contrato** (0.5.0): `servicio.datos_cambiados`, `catalogo.cambiado` y los tres de
  traslado (`EVENTOS_DESDE_050`) solo se registran si `conectorAdmite('0.5.0')` (contrato informado
  por Iris ≥ 0.5.0); con un conector sin contrato (Iris anterior) o con uno menor no salen, como un
  evento fuera de alcance. Los demás eventos no cambian. Un envío ya registrado sale aunque el
  contrato cambie después (el contrato solo sube).
- **Pagos y atención** (contrato 0.6.0, §7.2 y §7.4; `EVENTOS_DESDE_060`, solo con
  `conectorAdmite('0.6.0')`): `comprobante.aprobado` / `.rechazado` (`comprobante_id`, `empresa_id`,
  `cliente_id`, `servicio_id`, `canal`, `monto`, `pago_id`, `motivo`, `causa`, `servicio_estado` y, desde 0.7.1 (A24, §7.2),
  `verificado_iris_actor`: el `X-Iris-Actor` de quien decidió desde Iris, o null si decidió caja en
  el panel; aditivo, sin filtro de versión, y de la fila si el evento es anterior) y
  `promesa.creada` / `.cumplida` / `.incumplida` / `.cancelada` (`promesa_id`, `empresa_id`,
  `cliente_id`, `servicio_id`, `tipo`, `canal`, `comprobante_id`, `motivo_reconexion`, `vence`,
  `monto`; `motivo` solo en `cancelada`), de cualquier canal dentro del alcance. `motivo_reconexion`
  (desde el 17 nov 2026): `fuera_de_horario` | `sin_personal` en una reconexión temporal, null en una
  promesa común; aditivo, sin filtro de versión, y de `billing.promesas.motivo_reconexion` si el
  evento es anterior (sin la clave). Lo que el evento no trae se completa con
  `billing.comprobantes` / `billing.promesas`; sin `causa` el rechazo sale `otro`, sin `tipo` es
  `promesa`. Nunca la imagen ni la referencia bancaria.
- **Cuentas bancarias** (contrato 0.8.0, §7.8; `EVENTOS_DESDE_080`, solo con
  `conectorAdmite('0.8.0')`; lo emite A3 al crear y al editar): `cuenta_bancaria.cambiada`
  (`cuenta_bancaria_id`, `empresa_id`, `campos[]`, `activa` después del cambio, `creada`). `campos[]`
  es una lista cerrada (`CAMPOS_CUENTA_BANCARIA_CAMBIADA`: `banco_id`, `numero`, `alias`,
  `titular`, `tipo`, `moneda`, `activa`), sin repetidos; un nombre fuera de la lista no sale.
  Nunca valores: ni el número, ni el alias, ni el titular (Iris relee `GET /cuentas-bancarias/:id`).
  Sigue el alcance de la empresa de la cuenta; si el evento no trae `empresa_id` o `activa`, salen de
  `billing.cuentas_bancarias`. Un conector 0.7.x o sin contrato no lo recibe.
- **Precio** (contrato 0.8.0, §2.4): `"precio"` en `campos[]` de `servicio.config_cambiada`
  (cambió `costo_override` o un plan temporal con otro precio) y de `catalogo.cambiado` de plan
  (cambió el precio) llega tal cual: `campos[]` se reenvía completo, sin filtro de versión (es
  aditivo). Lo emite A1; prueba en `tests/integraciones/iris_webhooks_080.spec.ts`.
- **Cobro de las órdenes de Iris** (contrato 0.9.0 §2.3, A36; `EVENTOS_DESDE_090`, solo con
  `conectorAdmite('0.9.0')`): `factura.emitida` / `.anulada` (`factura_id`, `numero` = serie-número del
  DTE o el id, `empresa_id`, `cliente_id`, `servicio_id`, `origen_tipo` `iris_orden`, `origen_id`,
  `estado`, `total`, `saldo` con `verFactura` de A3, `moneda` `GTQ`) y `pago.registrado` / `.anulado`
  (`pago_id`, `factura_id`, `origen_tipo`, `origen_id`, `empresa_id`, `monto` aplicado a esa factura,
  `fecha` del pago). **Solo** facturas con `origen_externo_tipo = iris_orden`; un pago que cubre varias
  facturas de Iris sale con la primera (un webhook por evento del outbox).
- **Contactos y titular** (contrato 0.10.0 §2.3, A42 y A39; `EVENTOS_DESDE_0100`):
  `cliente.contactos_cambiados` (`cliente_id`, `empresa_id`, `contacto_id`, `accion`, `campos[]` de la
  lista cerrada `nombre`, `relacion`, `servicios`, `permisos`, `telefonos`, `persona_cliente_id`; nunca
  números) y `persona_cliente_id` (A46) solo con `conectorAdmite('0.10.1')`.
  `servicio.titular_cambiado` (`servicio_id`, `empresa_id`, `de_cliente_id`, `a_cliente_id`,
  `existente`, `posible_duplicado`, `de_cliente_eliminado`, `motivo_codigo` `menor_de_edad`·`otro`,
  `origen_tipo`, `origen_id`); nunca el texto del motivo ni el documento.
- **Equipos del cliente** (contrato 0.12.0 §2.3 y §3.10, A48; `EVENTOS_DESDE_0120`):
  `inventario.equipo_cambiado` (`servicio_id`, `empresa_id`, `cliente_id`, `sale_unidad_id`,
  `entra_unidad_id`, `motivo`, `destino_sale`, `origen`, `origen_id`; nunca `nota` ni
  `cobro_propuesto`) e `inventario.unidad_estado_cambiado` (`unidad_id`, `empresa_id`, `servicio_id`,
  `de`, `a`, `motivo`; sin costos, proveedor ni RMA). Los emiten A1 y A3 (`.claude/integration/a6.md`);
  las pruebas usan eventos de muestra (`tests/integraciones/iris_webhooks_0120.spec.ts`).
- **Prospectos desde Argos** (contrato 0.10.0 §3.6, A44; `prospectos.ts`,
  `actions/registrar_prospecto_iris.ts`, rutas en `start/routes/iris_prospectos.ts`):
  `POST /integraciones/iris/prospectos` (`prospectos.registrar`: admin, cajero y soporte) valida los
  teléfonos como el contrato (1 a 5 E.164 sin repetir, un `principal`, `titular` solo en el principal;
  422 `telefonos_invalidos` sin repetir el número), deja el pedido en `integraciones.iris_prospectos`
  con `Idempotency-Key = argos:prospecto:<uuid>` y lo entrega al momento a
  `POST <iris>/api/v1/integraciones/argosisp/prospectos` (`X-Iris-Empresa`, `X-Iris-Actor:
  usuario:<id>`). `201` → `enviado` con `prospecto_id`, `numero`, `estado_iris`, `asignado` y
  `url_iris` (enlace plano, sin fragmento); `409 prospecto_duplicado` → `duplicado` con `url_iris`;
  `422` → `rechazado` con `codigo_error`; red, `5xx`, `429`, `409 idempotencia_en_proceso` y
  `409 argos_apagado` se reintentan en `iris:worker` (1 min … 12 h) con la misma clave y los mismos
  bytes. Con el conector apagado o un Iris < 0.10.0, 409 `iris_no_disponible` (y
  `GET /integraciones/iris/prospectos/disponible` para ocultar el botón). **Solo el vínculo:** el
  cuerpo se borra al terminar y la auditoría guarda nombre, teléfonos, dirección, coordenadas y
  comentario como `***`. `GET /integraciones/iris/prospectos` y `/:id` listan los vínculos. El
  webhook `prospecto.estado_cambiado` (`prospecto_id`, `empresa_id`, `de`, `a`, `motivo_codigo`)
  actualiza `estado_iris` (un atrasado no cambia nada) con su diff en `audit.cambios`.
- **Receptor Iris → Argos** (contrato 0.6.0 §6.6, A6): `POST /integraciones/iris/webhook` (ya no
  reservado; `receptor.ts`, `actions/recibir_webhook_iris.ts`, tabla `integraciones.iris_recibidos`).
  Misma firma `v1=` que Horus con el secreto de entrada del canje, ±5 min, 503 `iris_apagado` con el
  conector apagado, deduplicado por `X-Webhook-Id`. `aviso.entregado` / `aviso.fallido` cierran el
  envío de notify por `idempotency_key`; `contacto.baja` deja de pedir WhatsApp a ese cliente
  (`app/notify/README.md`, «WhatsApp por la mensajería de Iris»).
- **Eventos atrasados:** un `servicio.*` o `asignacion.cambiada` que llega después del
  `servicio.eliminado` sale igual con el `empresa_id` de su payload (sin la fila, `cliente_id`
  queda null si el evento no lo trae); Iris lo trata como «no existe».

## Portal del cliente con Iris (contrato 0.9.0 §1.2, §6.6 y §11)

- **`token_portal`**: el segundo `iris_pat_` de Iris, recortado a `portal_argos.*`, para el servidor del portal (A5, `app/portal/soporte/iris_portal.ts`). Llega en el canje (`token_portal`, opcional; formato `iris_pat_` y distinto del token del panel, si no `422` en el campo) y en `PUT /integraciones/iris/contrato` con contrato ≥ 0.9.0 (con uno anterior se ignora; omitido se conserva; `null` lo borra). Se guarda cifrado en `integraciones.iris_conector.token_portal_cifrado` (migración `1795277619707`), se rota con cada canje (también la reconexión pendiente de 0.6.3, al confirmarse) y se borra al desconectar. Nunca sale en una respuesta: `GET /integraciones/iris` muestra `token_portal: '***' | null`; en `audit.acciones` y `audit.cambios` queda como `***`.
- **Webhooks de soporte** (`RecibirWebhookIris`): `ticket.estado_cambiado`, `ticket.respondido` y `solicitud_servicio.estado_cambiado`, deduplicados por `X-Webhook-Id` como los demás. Si el cliente existe, se reemiten al bus como `soporte.ticket_estado_cambiado`, `soporte.ticket_respondido` y `soporte.solicitud_estado_cambiado` (resultado `aviso_emitido`) para que notify avise al cliente; un cliente inexistente o un payload incompleto quedan `ignorado` (`cliente_no_encontrado`, `payload_invalido`). El portal no guarda nada: relee de Iris al abrir cada pantalla.

## Contrato 0.9.0 completo y versión anunciada (A6)

Entonces `CONTRATO_IRIS = '0.12.0'` (hoy `0.15.0`, abajo). De la 0.9.0, además de lo de arriba: bienvenida con seguimiento (§12.5,
`#notify/bienvenida`; webhook `servicio.bienvenida_cambiada` solo a conectores ≥ 0.9.0), avisos de
tickets y solicitudes (`#notify/soporte`), `capacidades` en el canje y el estado, y A32, A33 y A35 en
`#integraciones/equipos` (rutas con la forma del contrato que responden su error de «sin capacidad»:
Argos no tiene SmartOLT ni ACS). 0.10.0 a 0.12.0 ya estaban en main. No se anuncia 0.12.1: la clave
del consentimiento por número usa sha256 y 0.12.1 pide HMAC con el secreto del receptor, y el portal no
manda `X-Iris-Contacto` en §11 (B28).

## Lectura de una factura de origen Iris (contrato 0.14.3 §3, A6)

`GET /facturas/origen-iris` (`start/routes/facturas_iris.ts`, `facturas_origen.ts`,
`actions/leer_factura_origen_iris.ts`), permiso `facturas.leer_origen_iris`: solo el token de Iris
(`PERMISOS_IRIS_0143`, migración `1795329374595_create_permisos_iris_0143_s_table` para el rol
`integracion_iris` y los tokens vigentes) y `admin`. Iris valida con ella el número que da un supervisor
al conciliar un «cobro por confirmar».

- `empresa_id` y `origen_id` obligatorios, más `numero` (número interno de Argos = id de la factura,
  el «Factura #n» del panel; aceptado por Iris en la 0.14.3 final) o `serie` + `numero_dte` (DTE certificado, anulación pendiente o anulado),
  excluyentes: `422 validacion` si faltan o se mezclan.
- Responde `{ factura_id, numero, empresa_id, servicio_id, cliente_id, origen_tipo, origen_id, estado,
  lineas[{ concepto_id, precio_unitario, cantidad }], total, saldo, moneda, emitida_en, dte }`, sin
  pagos, NIT, nombre ni dirección; montos como texto de `decimal.js`. `saldo` es el de `factura.*` de
  A36 (`extrasIrisFactura`: total − cubierto, `0.00` en una anulada), sin el detalle de los pagos. Una
  anulada responde 200 con `estado: anulada`, nunca 404. Las líneas `descuento` no salen.
  `concepto_id` sale de `billing.facturas_lineas.concepto_cargo_id` (migración
  `1795329379100_create_facturas_lineas_concepto_cargos_table`, lo guarda `EmitirCargoUnico` y lo copia
  la sustitución); en cargos anteriores es `null` y Iris no concilia con ellos.
- `404 factura_no_encontrada` único: no existe, no es `iris_orden`, otro `origen_id`, otra empresa o
  empresa fuera del token.
- Con el token de Iris: `X-Iris-Actor: usuario:<id>` obligatoria (`400 cabecera_iris_requerida`);
  `asistente_ia` o `sistema` → `403 actor_no_permitido`; `X-Iris-Conversacion` y `X-Iris-Contacto` se
  ignoran. 60 lecturas por minuto por token (`FACTURAS_ORIGEN_IRIS_LIMITE`, `#core/limite_ventana`):
  `429 demasiadas_peticiones` con `Retry-After`.
- Auditada siempre (también el `404`) con canal `api`, `iris_actor` y solo los parámetros como
  entrada. No emite eventos.

## Contrato 0.14.3 anunciado (A6)

Entonces `CONTRATO_IRIS = '0.14.3'` (antes `0.12.0`; hoy `0.15.0`). Desde aquí Iris pudo informar hasta 0.14.3 con
`PUT /integraciones/iris/contrato`; una versión mayor sigue en `422 contrato_no_soportado`. Revisado
contra el contrato versión por versión:

- **0.12.1**: huella HMAC del número en la clave del consentimiento (`#notify/consentimientos`) y
  `X-Iris-Contacto` en todo §11 desde el portal (`#portal/soporte/iris_portal`).
- **0.13.0**: caídas repetidas con 3 en 60 min por empresa (`#network/sesiones/caidas`, ajustes
  `caidas.*`); **`red.falla_general_abierta` / `_cerrada` a Iris** (`EVENTOS_DESDE_0130`, solo a
  conectores ≥ 0.13.0, uno por empresa del alcance, lista cerrada sin `origen`, hasta 5000 ids);
  `GET /incidentes-red/:id/servicios` con `incidentes_red.leer`, ahora **auditada** como acción
  (`#network/actions/leer_servicios_incidente_red`, también el `404`); gestiones de cobro
  (`POST /clientes/:id/gestiones-cobro`, permiso `gestiones_cobro.registrar`, el que el contrato llama
  `clientes.registrar_gestion_cobro`).
- **0.14.0**: inventario, intentos verificados con Iris, vínculos de técnicos y su carga inicial
  (`#inventario`, PR #306); sin retroceso (`409 contrato_regresivo`) y `422 contrato_no_soportado`.
- **0.14.1**: titular empresa y `tipo_titular` solo a conectores ≥ 0.14.1 (PR #309).
- **0.14.2**: actor `sistema` y capacidades de Iris (arriba); adjuntos del portal solo JPEG, PNG y PDF:
  el navegador convierte HEIC y WebP a JPEG y el servidor responde `422 mime_no_permitido` sin llamar a
  Iris si llega uno (`#portal/soporte/adjuntos`).
- **0.14.3**: bloque E (`#integraciones/equipos`, PR #313), `GET /facturas/origen-iris` y, en
  `factura.emitida` / `factura.anulada`, `numero` = serie-número del DTE o `null` sin certificar; a un
  conector anterior sale el id como antes (`CONTRATO_NUMERO_FACTURA_DTE`).
- **Fuera**: A52 (Argos lee las plantillas de WhatsApp de Iris para mostrarlas en su panel). Es una
  lectura de Argos que Iris no espera; como A7, queda pendiente sin bloquear la versión.

Prueba: `tests/integraciones/iris_contrato_0143.spec.ts`.

## Contrato 0.15.0: capacidades de Iris y bloque A (A6)

- **Marcas de Iris** (§4.6, G1 a G3; `capacidades_iris.ts`): `tipo_servicio`, `corte_manual` y
  `mensajeria[]` (`{ empresa_id, entrega_auto, canales: [{ canal, codigos[] }] }`) se leen **solo** de
  `GET <iris>/api/v1/integraciones/argosisp/capacidades` con el token del panel. `iris:worker` las relee
  cuando Iris informa un contrato ≥ 0.15.0 distinto del de la última lectura (como mucho una vez por
  minuto mientras Iris no responda) y cada hora; notify las relee ante `422 canal_no_permitido` y ante
  un `auto` `bloqueado` con `canal_no_disponible`. Se guardan en `iris_conector.capacidades_iris`
  (migración `1795974177079`) con `iris.registrar_capacidades` **solo si cambiaron** (diff en
  `audit.cambios`; compara con la fila bloqueada, así varias copias del worker no escriben dos veces).
  Valen solo con contrato ≥ 0.15.0; sin lectura o con un contrato menor, todas en `false`. Si Iris no
  responde una relectura, queda lo último declarado.
- **Bloque A** (§13.1, A53; `envios.ts`, `CONTRATO_TIPO_SERVICIO`): `servicio.creado` lleva
  `tipo_servicio` y `componentes[]` (del evento de T1 o, si faltan, de la fila y su plan) y `router_id`
  null en cable; `tipo_servicio` (y `componentes`) en `campos[]` de `servicio.config_cambiada` y de
  `catalogo.cambiado` de plan. Todo solo a un conector ≥ 0.15.0 **con** `capacidades.tipo_servicio`; a los
  demás se quitan, y un cambio que solo era de tipo no se envía. `GET /servicios`, `GET /servicios/:id`
  y `GET /planes` los traen siempre (T1, aditivos). Prueba: `tests/integraciones/iris_tipo_servicio_0150.spec.ts`.

## Contrato 0.15.0: bloque B, corte manual de respaldo (A6, lote T3a)

- **Argos → Iris** (`envios.ts`, `EVENTOS_DESDE_0150`): `servicio.corte_manual_solicitado` y
  `servicio.corte_manual_cancelado` con la lista cerrada de §13.2 (`solicitud_id`, `version`,
  `solicitada_en`, `servicio_id`, `empresa_id`, `cliente_id`, `componente`, `accion`, `causa`), solo a un
  conector ≥ 0.15.0 **con** `capacidades.corte_manual`. Una solicitud `sin_iris` nunca sale (ni su
  cancelación). Los emite `#integraciones/equipos/cortes_manuales` (README de equipos).
- **Iris → Argos** (`actions/recibir_webhook_iris.ts`): `corte_manual.estado_cambiado`, deduplicado por
  `X-Webhook-Id`, solo de un conector ≥ 0.15.0 con la marca (si no, `ignorado` con `contrato_anterior`).
  Lo aplica `cortes_manuales.aplicar_estado`: solo una `version` mayor (`version_vieja`), los terminales
  no retroceden (`terminal`), y una `solicitud_id` desconocida o de otra empresa responde `404` sin dejar
  el webhook registrado. Prueba: `tests/integraciones/iris_corte_manual_0150.spec.ts`.

## Contrato 0.15.0 anunciado (A6)

`CONTRATO_IRIS = '0.15.0'` (antes `0.14.3`). Iris puede informar 0.15.0 con
`PUT /integraciones/iris/contrato`; una versión mayor (0.15.1) sigue en `422 contrato_no_soportado`, y
un Iris 0.14.3 que la recibe vuelve a informar 0.14.3 sin perder nada. Cada bloque se usa **solo** con un
conector que informó ≥ 0.15.0 **y** la marca del bloque (§4.6), leída de `GET …/argosisp/capacidades`:

| Bloque | Marca | Qué hace Argos | Con Iris 0.14.3 o sin la marca |
| --- | --- | --- | --- |
| A (A53) | `tipo_servicio` | `tipo_servicio` y `componentes[]` en `servicio.creado`, en `campos[]` de `servicio.config_cambiada` y de `catalogo.cambiado` de plan | Se quitan; un cambio que solo era de tipo no sale. `GET /servicios` y `/planes` los traen siempre |
| B (A54) | `corte_manual` | `servicio.corte_manual_*` a Iris y `corte_manual.estado_cambiado` desde Iris | La solicitud queda `sin_iris` con alerta interna; el webhook de Iris se ignora (`contrato_anterior`) |
| 0.16.2 | `corte_manual_causas_acs` | `causa` `acs_sin_parametro` y `acs_fallo` tal cual en `servicio.corte_manual_*` | Argos las manda como `catv_no_soportado` y `smartolt_fallo` (`causaParaIris`) |
| C (A55) | `mensajeria[]` | `canal_preferido: "auto"` con `canales_permitidos`, códigos nuevos, `suscripcion_id`, `recordatorio`, canal real, C12 | WhatsApp con `canal_preferido: "whatsapp"` y solo los códigos de antes; correo y Telegram de Argos |

Fuera de esta versión: la 0.15.1 (`cambiar-tipo`, `aviso.bloqueado`, motivo `baja`,
`contactos_registrados`) y A52 (lectura de las plantillas de WhatsApp de Iris para el panel), que no
bloquea la versión. Prueba: `tests/integraciones/iris_contrato_0150.spec.ts`.

## Contrato 0.16.1: «Abrir en Iris» de una plantilla de WhatsApp (A58, A6)

- **Lectura** (§6.7): cada plantilla de `GET /integraciones/iris/plantillas-whatsapp` trae `ruta` (string o
  `null`), la de Iris tal cual si cumple `PATRON_RUTA_PLANTILLA_IRIS`
  (`^/administracion/plantillas-whatsapp/[1-9][0-9]{0,17}(\?empresa=[1-9][0-9]{0,17})?$`); si no viene
  (Iris < 0.16.1) o no lo cumple, `null` (README de notify).
- **Autologin** (§1.3, `actions/abrir_en_iris.ts`): `POST /integraciones/iris/abrir` acepta
  `destino: { tipo: "plantilla_whatsapp", ruta }`; a Iris viaja `{ tipo, ruta }` sin `id_externo`. Sin
  `ruta` o fuera del patrón, `422 validacion` en `destino.ruta` sin llamar a Iris; `ruta` con otro tipo,
  también; `ticket`, `orden` y `prospecto` siguen pidiendo `id_externo`. Si Iris responde `422` (la
  plantilla ya no existe o cambió de empresa), Argos responde `422 iris_destino_rechazado` con el `detail`
  y los `errors[]` (`field`, `message`) de Iris. Mismo permiso `iris.abrir`; el panel además pide `iris.ver`.
- `CONTRATO_IRIS` no cambia: el parche es aditivo y la presencia de `ruta` ya dice que Iris lo soporta.
- Pruebas: `tests/core/iris.spec.ts` («Abrir en Iris una plantilla de WhatsApp») y
  `tests/notify/plantillas_whatsapp_iris.spec.ts` («ruta (0.16.1, A58)»).

## Contrato 0.18.0: Iris relee sus empresas (§2.5, §15, A6)

- **Lectura** `GET /integraciones/iris/empresas` (`empresas_iris.ts`): solo el `atk_` del usuario técnico Iris
  (`esTokenIris`); una sesión del panel, aunque sea admin, u otro token: `403 prohibido`. Sin cabeceras
  `X-Iris-*`. Responde `{ data: [{ id, nombre, nit, activa, es_demo }] }` sin paginar y en orden de id: las
  empresas del alcance (con `alcance_global`, todas), **inactivas incluidas** con `activa: false` para que
  Iris las retire. Misma forma que `empresas[]` del canje (`EmpresaDelAlcance`, con `es_demo`) más `activa`.
  Solo lectura: no audita ni emite eventos.
- `CONTRATO_IRIS` quedó en `0.15.0` al publicarse esta lectura; desde la PR #500 es `0.18.0` (ver «Contrato
  0.15.1 y versión 0.18.0 anunciada»).
- **`es_demo` en `empresas[]`** (§1.3, §15): el canje (las dos variantes) y la vista previa de la
  autorización (§1.4) llevan `es_demo` en cada empresa (`EmpresaDelAlcance`). Campo aditivo: no cambia
  `CONTRATO_IRIS`. Una respuesta del canje guardada antes (repetición dentro de los 15 min) sale sin él.
- Pruebas: `tests/integraciones/iris_empresas_0180.spec.ts`.

## Contrato 0.15.1 y versión 0.18.0 anunciada (A6, PR #500)

`CONTRATO_IRIS = '0.18.0'` (antes `0.15.0`). Iris puede informar cualquier versión hasta 0.18.0 con
`PUT /integraciones/iris/contrato` (las intermedias, una a una, como antes); una mayor sigue en
`422 contrato_no_soportado`. Lo nuevo de la 0.15.1 se activa por la versión del conector donde el contrato lo
pide, y es inocuo con un Iris 0.15.0.

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Webhook `aviso.bloqueado` (§6.6, §13.3) | `actions/recibir_webhook_iris.ts`, `#notify/acuses_iris` | Solo `origen: argos`, `motivo: canal_no_disponible` y un envío `auto` `encolado`: queda `omitido`, el respaldo de C12 sale por los canales de Argos (se encola al confirmar) y se releen las `capacidades`. Repetido, cerrado, otro origen o sin `auto`: ignorado, sin error |
| Motivo `baja` en `aviso.fallido` (§6.6) | `#notify/acuses_iris` | Se guarda como cualquier motivo de Iris; sin respaldo |
| `contactos_registrados` (§7.5, A57) | `#core/consultas/clientes` (vista), `editar_cliente`, `completar_datos_servicio`, `envios.ts` | `{ telefono, movil, email }` en `GET /clientes/:id` (y la lista), `true` con valor y fuera de `campos_sin_confirmar`; `cliente.actualizado` suma `contactos_registrados` en `campos[]` cuando cambia; a un Iris < 0.15.1 se le quita (y si era lo único, no sale). El código de confirmación de un dato de A43 salió de la 0.15.1 (otra versión, por definir) |
| `cambiar-plan` en pendiente entre tipos (§3.4.5, §13.4) | `#core/actions/cambiar_plan_pendiente` | Sin `tipo_sin_router`; `router_id` obligatorio al agregar internet o IPTV a un cable (`422 router_requerido`); al quitar internet se libera la IP reservada |
| `POST /servicios/:id/cambiar-tipo` (§13.4) | `#core/actions/cambiar_tipo_servicio`, permiso `servicios.cambiar_tipo` (migración `1798124939949_create_permisos_iris_0151_s_table`) | Activo, `version`, `iris_orden`, `plan_no_permitido`, `router_requerido`; IP y PPPoE por la edición del plan; `servicio.config_cambiada` (con `componentes` a un Iris ≥ 0.15.1). Factura: el precio nuevo desde el siguiente periodo, sin nota de crédito ni cobro proporcional |
| CATV al cambiar el tipo (§13.4) | `#integraciones/equipos/actions/seguir_cambio_tipo_catv` (`catv.seguir_cambio_tipo`), origen `cambio_tipo` en `integraciones.catv_ordenes` (migración `1798126060827_create_catv_ordenes_cambio_tipos_table`) | Agregar el cable enciende el CATV y quitarlo lo apaga, con una orden explícita del motor (SmartOLT o el ACS) aunque el servicio ya no tenga el componente; sin vía o si la orden falla, el corte o la reconexión manual de §13.2. `catv.procesar_ordenes` deriva y pide el respaldo con `accionDeseadaDeServicio` (sin cable → cortar) |

Pruebas: `tests/notify/aviso_bloqueado_iris_0151.spec.ts`, `tests/core/iris_contactos_registrados_0151.spec.ts`,
`tests/core/iris_cambiar_plan_tipo_0151.spec.ts`, `tests/core/iris_cambiar_tipo_0151.spec.ts`,
`tests/integraciones/catv_cambio_tipo_0151.spec.ts` y la versión en `tests/integraciones/iris_contrato_0150.spec.ts`.

## Contrato 0.19.0: firma v2 de los webhooks (A6)

`CONTRATO_IRIS = '0.19.0'`. Iris puede informar cualquier versión hasta 0.19.0 (0.18.0 incluida); una mayor
sigue en `422 contrato_no_soportado`. Texto acordado: `contratos/iris.md` §1.6 (origen: `propuesta-firma-v2.md`).

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Recepción | `#integraciones/horus/firma` (`verificarFirma` con `id`), `receptor.ts`, `horus/receptor.ts`, `nodo/firma_entrante.ts` | `v2=<hex(HMAC-SHA256(secreto, id.timestamp.cuerpo))>` con `id` = `X-Webhook-Id` (sin "."). Con alguna `v2`, al menos una `v2` válida y las `v1` ya no cuentan (`401 firma_invalida`); sin `v2`, rige v1. Vale para Iris, Horus y Nodo |
| Envío a Iris | `capacidades_iris.ts` (`modoFirmaIris`, marca `firma_v2`), `envios.ts`, `#integraciones/webhooks_salientes` | `v1=…,v2=…` solo si Iris declara `firma_v2` (con contrato ≥ 0.15.0); si no, solo `v1`. Dejar `v1` necesita una versión acordada (`CONTRATO_SOLO_FIRMA_V2`, hoy `null`) **y** la marca |
| Capacidades de Argos | `#integraciones/equipos/equipos` (`capacidadesIris`), `esquemas.ts` | `firma_v2: true` en el canje y en `GET /integraciones/iris/estado` |

Pruebas: `tests/integraciones/seguridad_firma_v2.spec.ts` y la versión en `tests/integraciones/iris_contrato_0150.spec.ts`.
