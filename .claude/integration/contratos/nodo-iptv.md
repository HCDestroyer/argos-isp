# Contrato: Argos ↔ Nodo (plataforma IPTV)

Versión **0.4.6** (18 dic 2026; 0.4.6: en `estado-cuenta`, `cliente_id` y `empresa_id` van como consulta, y se aclara a dónde lleva `enlace_pago`; 0.4.5: el cambio de credenciales de TV sale en `servicio.config_cambiada` como `credenciales_iptv`, interno de Argos, sin efecto para Nodo; 0.4.4 fija la conciliación desde Nodo; 0.4.3 fija la respuesta de `estado-cuenta`; 0.4.2 detalla `POST /iptv/vincular` como lo construyó Nodo; 0.4.0 aceptada por Nodo; 0.4.1 recoge su confirmación del formato de credenciales, cómo se leen las respuestas, los cuerpos de §4.2 y `equipos[]` en la lectura del abonado) · Lado Argos: líder (contrato), A1 (servicios y credenciales), A6 (conector y webhooks), A3 (estado de cuenta), A4 (pantallas) · Lado Nodo: sesión de Nodo.

No confundir con `nodo-portal.md`, que trata del servidor remoto del portal del cliente de Argos.

Nodo es la plataforma IPTV del operador: headend, apps de TV y portal de operación. Este contrato se espeja palabra por palabra en el repositorio de Nodo y se cambia con PRs enlazadas en los dos lados.

## 0. Decisiones del PM (17 dic 2026)

1. **Argos controla lo que factura.** Para un abonado que factura Argos, Argos es el dueño de:
   - los datos del abonado;
   - el paquete;
   - el estado comercial;
   - **las credenciales de TV**: Argos las genera y las restablece, porque es quien cobra.
2. **Nodo también puede tener abonados propios** que no existen en Argos, por ejemplo los que factura Nodo o las cortesías. Argos los ignora: no los concilia, no los factura y no los corta.
3. **Los planes de IPTV se arman en Argos y se sincronizan con Nodo** (§5): los dos sistemas tienen la misma información del plan.
4. **El técnico puede crear el usuario y la contraseña de TV desde Iris y asignar el plan**, igual que en la instalación de internet (§7). Si Iris no los manda, Argos los genera.
5. **Enviar las credenciales al cliente es opcional y lo decide el operador.** Iris puede enviarlas (§7).
6. **Hoteles (0.4.0): fuera de la integración.** Cada hotel tiene su propia instancia de Nodo, operada por el equipo de Nodo, sin conector de Argos y con abonados solo de Nodo (§0.2). En Argos el hotel se factura como cliente corporativo, sin IPTV ligado: no hay `servicio_id` de IPTV ni sincronización. Si hay que suspender la TV de un hotel, lo hace el equipo de Nodo en su instancia.

## 1. Quién es dueño de qué

| Dato | Abonado ligado a Argos | Abonado solo de Nodo |
| --- | --- | --- |
| Nombre, contacto, dirección y empresa | Argos | Nodo |
| Plan de IPTV (nombre, pantallas y grupos de canales) | Argos (se sincroniza a Nodo, §5) | Nodo |
| Catálogo de canales y grupos de canales | Nodo | Nodo |
| Estado comercial (activo, aviso de mora, corte, baja) | Argos | Nodo |
| Usuario y contraseña de TV | Argos (genera y restablece) | Nodo |
| Facturas, pagos y saldo | Argos | Nodo (fuera de este contrato) |
| Equipos (MAC, modo, entrega) y datos técnicos | Nodo | Nodo |
| Primer ingreso y última conexión | Nodo | Nodo |

- Si un lado necesita cambiar un dato del otro, se lo pide al dueño por su API y aplica lo que el dueño confirme.
- Nodo nunca cambia por su cuenta el estado comercial de un abonado ligado.

## 2. Llave

- La llave de un abonado ligado es **`servicio_id` de Argos**, no el cliente: un cliente puede tener varios servicios, y el estado y el paquete son de cada servicio.
- Cada llamada lleva además `cliente_id` y `empresa_id`. Argos es multiempresa: un NIT por empresa.
- En Nodo, `argos_servicio_id` es nulo en los abonados solo de Nodo.
- Ligar un abonado de Nodo que ya existe a un servicio de Argos se hace con `POST /iptv/vincular` (§4.2). Desde ese momento manda Argos.

## 3. Conexión y seguridad

- **Sentido Argos → Nodo:** token de sistema `Authorization: Bearer`, TLS y lista de IPs.
- **Sentido Nodo → Argos:** token de un usuario de integración de Argos, recortado a los permisos de §4.2. Pasa por el mismo control de permisos y la misma auditoría que una persona. La empresa va en `X-Empresa-Id`.
- **Llamadas y avisos** en los dos sentidos, con el mismo esquema que Iris y Horus:
  - cabeceras `X-Webhook-Id`, `X-Webhook-Timestamp` y `X-Webhook-Signature: v1=<hex HMAC-SHA256 de "timestamp.cuerpo">`;
  - el secreto lo genera el receptor;
  - se rechaza un timestamp con más de 5 min de diferencia;
  - reintentos a 1 min, 5 min, 30 min, 2 h y 12 h, en una cola persistente; los de un mismo servicio salen en orden;
  - `Idempotency-Key` igual a `X-Webhook-Id`, la misma en cada reintento (0.4.1).
  - **`X-Webhook-Id` en las llamadas Nodo → Argos (auditoría de seguridad 2026-12, INF-6):** recomendado en 0.4.x y **obligatorio en la próxima versión del contrato**. En un `POST`, `PUT`, `PATCH` o `DELETE` firmado que lo trae, Argos lo usa como `Idempotency-Key` si esta no viene: la repetición del mismo id devuelve la respuesta guardada (`Idempotent-Replayed: true`) sin volver a ejecutar. Argos guarda además el contenido firmado (método, ruta, timestamp y cuerpo) con su clave; esa misma firma con otra `X-Webhook-Id` o `Idempotency-Key` responde `409 firma_repetida` (cada reintento de Nodo se firma de nuevo, con otra hora). Un id que no sea ASCII visible de 1 a 200 caracteres: `400 webhook_id_invalido`. Sin id, Argos lo acepta como hoy. Propuesta de firma v2 con el id dentro de la firma: `propuesta-firma-v2.md`.
  - **Firma v2 (nota de Argos, 26 dic 2026; no cambia la versión de este contrato):** Argos ya **acepta** la firma v2 de `propuesta-firma-v2.md`, acordada con Iris en su contrato 0.19.0: `X-Webhook-Signature: v2=<hex HMAC-SHA256 de "id.timestamp.cuerpo">`, con `id` = `X-Webhook-Id` (1 a 200 caracteres ASCII visibles, sin `.`) y el cuerpo crudo (vacío en un `GET`), mismo secreto y misma ventana. Se pueden mandar varias firmas separadas por coma (`v1=…,v2=…`). Si llega al menos una `v2`, al menos una `v2` tiene que ser válida y las `v1` ya no cuentan (`401 firma_invalida`); sin `v2`, rige v1 como hoy. Nodo puede empezar a mandar `v1=…,v2=…` cuando quiera; Argos → Nodo sigue con v1 hasta que Nodo acepte v2 y se acuerde en este contrato.
- **Cómo se lee la respuesta** (0.4.1, igual en los dos sentidos):
  - cualquier `2xx`: entregado;
  - `408`, `429` (respetando `Retry-After`) y `5xx`: se reintenta;
  - cualquier otro `4xx`: rechazado, no se reintenta solo y queda a la vista con «Reintentar» (panel de Nodo o de Argos).
  - Por eso cada lado responde `4xx` solo cuando repetir no sirve, en RFC 9457 y con `code`.
  - «Reintentar» a mano (después de un rechazo o de agotar la cola) manda el mismo cuerpo y la misma `version` con un `X-Webhook-Id` nuevo, porque el receptor pudo guardar la respuesta 4xx bajo el id anterior. La `version` evita aplicar dos veces.
- Todo lo que cambia algo lleva `Idempotency-Key`. Repetir una llamada nunca duplica nada.
- Errores en RFC 9457 (`application/problem+json`) en los dos lados.
- **Credenciales:**
  - la contraseña de TV viaja **solo** en el sentido Argos → Nodo (§4.1);
  - nunca va en avisos, nunca va hacia Iris y nunca entra en la bitácora: la auditoría muestra `***`;
  - Argos la guarda cifrada, igual que la contraseña PPPoE.

## 4. Operaciones

### 4.1 Argos llama a Nodo

| Operación | Cuándo | Cuerpo mínimo |
| --- | --- | --- |
| `PUT /integracion/abonados/{servicio_id}` | Alta, o cambio de datos o paquete de un servicio `iptv` o `mixto` con IPTV | `servicio_id`, `cliente_id`, `empresa_id`, nombre, contacto, zona, `plan_id` (el paquete en Nodo es el plan de Argos, §5), `estado` (§6), `version`, y `credenciales {usuario, contrasena}` solo en el alta y al restablecer |
| `POST /integracion/abonados/{servicio_id}/estado` | Cada cambio de estado o de la marca de mora | `estado`, `aviso_mora` (bool), `version` |
| `POST /integracion/abonados/{servicio_id}/credenciales` | Restablecer la contraseña (botón en Argos, o a pedido de Nodo §4.2) | `usuario`, `contrasena`, `version` |
| `DELETE /integracion/abonados/{servicio_id}` | Servicio eliminado sin historial en Argos | — |
| `PUT /integracion/paquetes/{plan_id}` | Al crear o cambiar un plan `iptv` o `mixto` con IPTV (§5) | `plan_id`, `empresa_id` (o null = compartido), nombre, `pantallas`, `equipos_max` (o null), `grupos[]` (ids de Nodo), `activo`, `version` (por plan) |
| `GET /integracion/grupos-canales` | Al armar el plan en Argos | — |
| `GET /integracion/abonados/{servicio_id}` | Conciliación, y para leer equipos y primer ingreso | — (responde además `equipos[]` con los activos: `equipo_id`, `mac`, `serie`, `modo`, `tipo`, `habilitado_en`, `ultima_conexion`; 0.4.1) |

**`version`**
- Es un número de Argos que solo sube, por servicio.
- Nodo descarta una llamada con `version` menor o igual a la última que aplicó y responde `200` sin cambiar nada.
- Así un corte que llega después de una reconexión nunca corta a un cliente que ya pagó.

**Si Nodo no responde**
- Argos reintenta con la cola de arriba.
- Nodo conserva el último estado: nunca corta por falta de comunicación.

### 4.2 Nodo llama a Argos

| Operación | Permiso en Argos | Para qué |
| --- | --- | --- |
| `GET /iptv/abonados?empresa=&cursor=&limit=&actualizado_desde=` | `iptv.ver` | Conciliación: servicios con IPTV con su estado, `aviso_mora`, paquete y `version` |
| `GET /iptv/abonados/{servicio_id}/estado-cuenta` | `iptv.ver` | Pantalla de pago de la TV: saldo, facturas vencidas (número, total, vencimiento), referencia de pago y `enlace_pago` (o null si la empresa no tiene pasarela). Nodo la llama solo al mostrar el recordatorio o la pantalla de pago y la guarda unos minutos. Si Argos no responde, la TV muestra el último dato y el teléfono de soporte. Límite: 1200 por minuto por token y 30 por minuto por servicio; si se pasa, `429` con `Retry-After` |
| `POST /iptv/abonados/{servicio_id}/equipos` | `iptv.reportar` | Decodificador o app habilitado, configurado o revocado: `equipo_id` (el id de Nodo, siempre), `mac` (o null: en teléfonos no hay MAC legible), `serie` (o null), `modo` (`stb` \| `app`), `tipo` (opcional: `android_tv`, `fire_tv`, `webos`, `tizen`, `roku`, `ios`, `android_movil`, `otro`), `accion` (`habilitado` \| `configurado` \| `revocado`), `ocurrido_en`, `cliente_id`, `empresa_id`. Argos usa `equipo_id` como llave del equipo (0.3.0). Si el equipo pasa a otro abonado, Nodo manda `revocado` al anterior y `habilitado` al nuevo; los equipos en espera o precargados no se avisan hasta que funcionan |
| `POST /iptv/abonados/{servicio_id}/primer-ingreso` | `iptv.reportar` | `ocurrido_en`, `cliente_id`, `empresa_id`. Una sola vez (idempotente) |
| `POST /iptv/abonados/{servicio_id}/restablecer-credenciales` | `iptv.solicitar` | `solicitado_en`, `solicitado_por`, `cliente_id`, `empresa_id`, sin contraseña. Argos responde `202`, genera una contraseña y la manda por `POST /integracion/abonados/{servicio_id}/credenciales` (§4.1) |
| `POST /iptv/vincular` | `iptv.solicitar` | Ligar un abonado propio de Nodo a un `servicio_id`: Argos responde con sus datos y desde ahí manda Argos (detalle abajo, 0.4.2) |

**`GET /iptv/abonados` (conciliación desde Nodo, 0.4.4)**
- `GET /iptv/abonados?limit=&cursor=&actualizado_desde=`, firmada v1 con cuerpo vacío, Bearer y `X-Empresa-Id`. La empresa sale de la cabecera; si además viene `empresa=` en la consulta y no coincide, `422 servicio_no_coincide`. `limit` de 1 a 200 (de fábrica 100). `actualizado_desde` en RFC 3339; sin él, el barrido completo.
- Nodo la llama cada 15 min con `actualizado_desde` = inicio del último barrido bueno menos 5 min, y una vez al día o con «Conciliar ahora» sin él.
- Respuesta `200` con la forma de listas de toda la API de Argos: `{ "data": [...], "nextCursor": "…" | null }`. Nodo sigue `nextCursor` hasta que viene `null`.
- Cada elemento tiene la forma del cuerpo de `PUT /integracion/abonados/{servicio_id}` sin credenciales (`servicio_id`, `cliente_id`, `empresa_id`, `nombre`, `contacto`, `zona`, `plan_id`, `estado`, `aviso_mora`, `version`) y además `usuario` (el de TV, sin contraseña), `abonado_id` (el id en Nodo, o null si aún no se dio de alta), `plan_sincronizado` (bool) y `actualizado_en`.
- Con `actualizado_desde`, los servicios que pasaron a `baja` (retirados) en ese lapso vienen con `estado: "baja"`. Los eliminados sin historial no vienen: para esos ya salió `DELETE` (§4.1).
- Nodo aplica solo los de `version` mayor a la suya, no crea abonados ni corta a nadie, y anota en su panel los servicios que no tiene, los planes sin sincronizar y, en el barrido completo, los abonados ligados que Argos no lista.

**`GET /iptv/abonados/{servicio_id}/estado-cuenta` (0.4.3)**
- Nodo la llama firmada v1 con cuerpo vacío, Bearer y `X-Empresa-Id`, sin `Idempotency-Key`; solo al mostrar el recordatorio (`activo` con `aviso_mora`) o la pantalla de pago (`corte`); una a la vez por servicio y con caché de 5 min. Si no responde `200`, la TV muestra la última respuesta marcada como vieja y el teléfono de soporte.
- Respuesta `200`:
  ```json
  {
    "servicio_id": 123,
    "estado": "activo",
    "aviso_mora": true,
    "saldo": "450.50",
    "moneda": "GTQ",
    "facturas_vencidas": [{ "numero": "A-100", "total": "225.25", "vencimiento": "2026-11-30" }],
    "referencia_pago": "CLI-0031",
    "enlace_pago": "https://…",
    "telefono_soporte": "+502 2222-3333",
    "generado_en": "2026-12-17T21:40:00Z"
  }
  ```
- **Los montos van como texto con 2 decimales** (`"450.50"`), el mismo formato `Dinero` de toda la API de Argos: dinero nunca como número JSON, para no perder centavos. Nodo los muestra tal cual.
- `moneda` es ISO 4217 (`GTQ` hoy). `saldo` es lo que debe el cliente (`"0.00"` si nada; nunca negativo: el saldo a favor no se muestra). `facturas_vencidas` es la lista exacta (puede ir vacía); Argos no manda el alias `facturas`. `vencimiento` es fecha sin hora (zona de Guatemala).
- `enlace_pago` es `https://` o `null` (sin pasarela). `telefono_soporte` es el de la empresa en Argos (o `null`; entonces Nodo usa el suyo). `generado_en` en UTC.
- Errores: los mismos de §4.2 (`404 servicio_desconocido`, `422 servicio_sin_iptv`, `422 servicio_no_coincide`, `410 servicio_retirado`) y `429` con `Retry-After`.
- Como es un GET sin cuerpo, `cliente_id` y `empresa_id` van como consulta opcional (`?cliente_id=&empresa_id=`); si vienen y no coinciden con el servicio, `422 servicio_no_coincide` (0.4.6).
- `enlace_pago` (0.4.6) lleva al portal del cliente de Argos (`/cuenta`, donde está «Pagar en línea»); el cliente entra con su acceso del portal. Un enlace directo sin inicio de sesión queda para una versión siguiente.

**`POST /iptv/vincular` (0.4.2)**
- Llamada síncrona: la dispara el operador en el panel de Nodo y no pasa por la cola. Va firmada v1, con Bearer, `X-Empresa-Id` e `Idempotency-Key`.
- Cuerpo: `servicio_id`, `usuario` (el de TV que ya tiene en Nodo), `abonado_id` (id en Nodo), `nombre` y `contacto` (opcionales, solo para comparar).
- Respuesta `200`, con la misma forma que el cuerpo de `PUT /integracion/abonados/{servicio_id}` y sin credenciales: `servicio_id`, `cliente_id`, `empresa_id`, `nombre`, `contacto`, `zona`, `plan_id`, `estado`, `aviso_mora`, `version`. Además `coincide_nombre` (bool), para que Nodo avise al operador si el nombre que tenía es otro. Argos no rechaza por el nombre.
- Argos guarda `usuario` y `abonado_id` en el servicio, sin contraseña: la ficha muestra «Contraseña puesta en Nodo» con «Restablecer», que manda una nueva por §4.1. La línea no se corta.
- Nodo aplica nombre, plan, estado, `aviso_mora` y `version`, y quita los grupos propios, las pantallas y la fecha de fin. Desde ahí manda Argos. Después avisa por la cola los equipos que ya funcionan (`habilitado`) y el primer ingreso, si lo hubo.
- Errores, todos definitivos (RFC 9457; Nodo muestra `code` y `detail`):
  - `404 servicio_desconocido` (el mismo código del resto de §4.2);
  - `409 servicio_ya_vinculado` (el servicio ya tiene otro abonado o credenciales de TV propias de Argos);
  - `409 iptv_usuario_ocupado` (ese usuario ya está ligado a otro servicio de una empresa que comparte este Nodo);
  - `422 servicio_sin_iptv`;
  - `422 iptv_plan_sin_sincronizar` (el plan del servicio aún no está en Nodo; Nodo dice «sincronicen el plan primero»);
  - `410 servicio_retirado`.
- Con la misma `Idempotency-Key` y el mismo cuerpo, Argos devuelve la misma respuesta; con otro cuerpo, `409 clave_reutilizada`.
- Los hoteles no se vinculan (§0).

**Reglas de las llamadas de Nodo (0.4.1)**
- Nodo solo avisa de abonados ligados a un `servicio_id`.
- `cliente_id` y `empresa_id` van en el cuerpo además de `X-Empresa-Id`. Argos los acepta y comprueba que coinciden con el servicio; si no coinciden, `422 servicio_no_coincide` (repetir no sirve).
- Servicio que no existe o sin IPTV: `404 servicio_desconocido` o `422 servicio_sin_iptv`. Servicio eliminado o retirado: `410 servicio_retirado`. Argos no rechaza campos extra que no conoce.

Nodo no tiene ruta para dar de alta en Argos ni para cambiar el estado o el paquete.
Un alta hecha en el portal de Nodo queda como abonado solo de Nodo (§0.2), hasta que alguien la vincule.

### 4.3 Avisos de Argos que le sirven a Nodo

Argos ya emite estos eventos y los puede mandar como webhook a Nodo:

- `servicio.creado`, `servicio.estado_cambiado`, `servicio.config_cambiada` (`plan`, `credenciales_iptv`) y `servicio.eliminado`;
- `pago.registrado` y `factura.vencida`.

Solo traen ids y nombres de campos. Las llamadas de §4.1 ya llevan el estado completo, así que los avisos son opcionales para Nodo.

## 5. Planes de IPTV (decisión del PM, 17 dic)

- El plan de IPTV se arma en Argos, como cualquier plan:
  - nombre, precio, empresa;
  - `pantallas`: reproducciones a la vez. Un canal de más se rechaza con un mensaje en la TV;
  - `equipos_max` (opcional, 0.3.0): equipos habilitados a la vez (decodificadores y apps). Si viene null, Nodo usa `pantallas + 2`, configurable en Nodo;
  - `grupos[]`: los grupos de canales, elegidos del catálogo de Nodo (`GET /integracion/grupos-canales`).
- Argos lo sincroniza a Nodo con `PUT /integracion/paquetes/{plan_id}` cada vez que se crea o cambia. En Nodo, el paquete se identifica por `argos_plan_id`.
- Los paquetes propios de Nodo (para sus abonados propios, §0.2) siguen siendo de Nodo y Argos no los ve.
- Un plan con IPTV que todavía no se sincronizó no se puede asignar a un servicio: Argos responde `422 iptv_plan_sin_sincronizar`, y la pantalla del plan muestra el estado de la sincronización con «Reintentar».
- Si Nodo cambia o borra un grupo de canales que usa un plan, Nodo responde `409 grupo_en_uso` o avisa a Argos para que el plan se corrija. Nunca deja un plan a medias.

## 6. Estados

El estado lo decide solo `evaluarEstadoServicio` de Argos, con los días de gracia de la plantilla del servicio y las promesas de pago. Nodo no calcula mora.

| Argos | `estado` hacia Nodo | En la TV |
| --- | --- | --- |
| `pendiente_instalacion` | `pendiente` | Sin canales, con mensaje de instalación |
| `activo` sin facturas vencidas | `activo` | Canales |
| `activo` con alguna factura vencida (`aviso_mora: true`) | `activo` | Canales y recordatorio de pago |
| `activo` con `promesa_activa` | `activo` | Canales |
| `suspendido` | `corte` | Pantalla de pago (§4.2 `estado-cuenta`) |
| `retirado` | `baja` | Sin acceso |

En IPTV no existe `limitado`: el servicio pasa de `activo` a `suspendido` (`tipos-servicio.md`).


## 7. Con Iris (activación de la instalación)

- Iris nunca habla con Nodo.
- El alta en Nodo es un paso más de `activar-instalacion` / `aprovisionar` (contrato de Iris §12.2, versión 0.17.0):
  - con causas nuevas `nodo_no_disponible` y `nodo_rechazo`;
  - con un bloque `iptv` en `instalacion.aprovisionada`, que lleva usuario, estado y equipos, **nunca** la contraseña;
  - con el decodificador en `equipos[]`.
- Iris puede reintentar **solo** el paso de Nodo, sin repetir la ONU ni el comodato ya hechos (`equipos[].aprovisionado`, clave de idempotencia por paso).
- **Credenciales desde campo (decisión del PM, 17 dic):**
  - igual que en la instalación de internet, el técnico puede escribir en Iris el usuario y la contraseña de TV y elegir o confirmar el plan de IPTV;
  - Iris los manda en el pedido de activación (`iptv.usuario`, `iptv.contrasena`, opcionales);
  - si no vienen, Argos los genera;
  - en los dos casos Argos los guarda (contraseña cifrada) y se los manda a Nodo (§4.1).
- **Formato** (confirmado por Nodo en 0.4.1; Argos, Iris y Nodo validan igual):
  - usuario: `^[a-z0-9._-]{4,32}$`, **único por Nodo** (0.3.0): el inicio de sesión de la TV y de Xtream no lleva empresa. Argos lo revisa entre todas las empresas cuyo conector apunta al mismo Nodo (misma URL), y Nodo también responde `422 iptv_usuario_ocupado`. Argos trata ese error igual que el suyo. Una empresa con su propio Nodo tiene su propio espacio de usuarios;
  - contraseña: `^[!-~]{8,64}$` (8 a 64 caracteres ASCII imprimibles sin espacios).
  Si no cumple: `422 credenciales_invalidas`, con `errors[]` en el campo `iptv.usuario` o `iptv.contrasena`. Un usuario ya tomado responde `422 iptv_usuario_ocupado` con `errors[].field = "iptv.usuario"`.
- **Reintento con la misma `Idempotency-Key` pero otras credenciales:** `409 clave_reutilizada`, como en el contrato de Iris §3.1. Para cambiar la contraseña se hace un pedido nuevo con clave nueva.
- **La contraseña viaja solo en el pedido de Iris a Argos.** Nunca de regreso, nunca en webhooks ni eventos, y en la auditoría queda como `***`. `instalacion.aprovisionada` lleva el usuario, nunca la contraseña.
- **Envío al cliente: opcional, lo decide el operador** por empresa, con el ajuste `iptv.entrega_credenciales`:
  - `ninguno`: el técnico las entrega en persona;
  - `iris`: Iris las envía por su mensajería. Solo es posible cuando el técnico las escribió en Iris, porque Iris nunca recibe una contraseña generada por Argos;
  - `argos`: notify de Argos las envía por WhatsApp o correo.
  - Dónde vive (A1, 18 dic): `core.iptv_ajustes`, sin fila = `ninguno`. `GET /empresas/:id/iptv` (`empresas.ver`) y `PUT /empresas/:id/iptv` (`empresas.configurar_iptv`, `{ version, entrega_credenciales }`, 409 con otra `version`; 0 = nunca se guardó), con su diff y `iptv.config_cambiada` (solo nombres). Iris lo lee en las `capacidades` de Argos (canje y `GET /integraciones/iris/estado`): `iptv: [{ empresa_id, entrega_credenciales }]`, una fila por empresa del token. Para el aviso «Datos de tu TV», A6 / notify llama `entregaCredencialesIptv(trx, empresaId)` (`#core/iptv_ajustes`).
- **Hecho en Argos (A1, 18 dic; contrato Iris 0.17.0 §12.2):** paso `iptv` en `POST /servicios/:id/aprovisionar` (y `iptv` en `activar-instalacion`); el alta sale por la cola de A6 y el resultado se lee de esos envíos (entregado → listo; rechazado → `nodo_rechazo` con el `code`; fallido o pendiente más de 10 min → `nodo_no_disponible`); reintento solo del paso con `POST /aprovisionamientos/:id/reintentar-iptv`; `activar-instalacion` con `iptv` crea su propio aprovisionamiento del paso. `core.servicios_iptv.origen_contrasena` vale `iris` cuando la escribió el técnico (`origenContrasenaIptv` de `#core/iptv`): con `entrega_credenciales: iris` y otro origen, el aviso lo manda Argos como `argos`. El `409 clave_reutilizada` aplica cuando el pedido trae `iptv`; sin `iptv` sigue el `422 idempotency_key_reutilizada` del contrato de Iris §3.1.
- Quien tenga `iptv.ver_credenciales` puede ver la contraseña en la ficha del servicio de Argos, y esa consulta queda auditada.

## 8. Conciliación

- Cada noche, y con el botón «Conciliar ahora» en Argos:
  - Argos recorre sus servicios con IPTV;
  - compara con `GET /integracion/abonados/{servicio_id}` de Nodo;
  - reenvía el estado completo donde haya diferencia.
- Nodo puede hacer lo mismo con `GET /iptv/abonados?actualizado_desde=`.
- Los abonados solo de Nodo no entran.

## 9. Pedidos

### A Argos
| # | Pedido | Dueño |
| --- | --- | --- |
| N-A1 | Conector Nodo por empresa (URL, token, secreto) y cliente HTTP con cola, reintentos y `version` por servicio | A6 |
| N-A2 | Credenciales de TV: generar, guardar cifrada, restablecer, `iptv.ver_credenciales`; `servicio.config_cambiada` con `credenciales_iptv` (no `credenciales`: ese campo hace que `coa` corte la sesión PPPoE y `routeros` reescriba el `/ppp secret`) | A1 |
| N-A3 | Plan de IPTV con `pantallas` y `grupos[]`, sincronizado a Nodo; `422 iptv_plan_sin_sincronizar` | A1 |
| N-A4 | Rutas `/iptv/*` de §4.2, permisos `iptv.*` y usuario de integración | A1 (equipos y vincular), A3 (estado de cuenta) |
| N-A5 | Rol de equipo `decodificador` (equipos del cliente e inventario), con `equipo_id` de Nodo | A1 |
| N-A6 | Paso Nodo en el aprovisionamiento (§7), con credenciales opcionales desde Iris y el ajuste `iptv.entrega_credenciales` | A1 (y A6 para el envío por notify) |
| N-A7 | Pantallas: conector, tabla de paquetes, bloque IPTV en la ficha del servicio, conciliación | A4 |

### A Nodo
| # | Pedido |
| --- | --- |
| N-N1 | API de §4.1 con `version`, firma e idempotencia; paquetes por `argos_plan_id` y catálogo de grupos de canales; OpenAPI publicado. **Hecho** (17 dic): OpenAPI 3.1 en `agent/modules/iptv/openapi.yaml` del repo de Nodo y en `GET /integracion/openapi.yaml` de cada Nodo con la integración encendida |
| N-N2 | Abonados solo de Nodo con `argos_servicio_id` nulo, y vinculación. **Hecho** (17 dic) |
| N-N3 | Llamadas de §4.2 cuando cambian equipos o hay primer ingreso. **Hecho** (17 dic) |
| N-N4 | Pantallas de la TV de §6 (recordatorio y pantalla de pago con `estado-cuenta`). **Hecho** del lado de Nodo (17 dic); falta la ruta de Argos (N-A4) |
| N-N5 | Entorno de prueba: un Nodo de prueba con la integración encendida y, del lado de Argos, una URL de prueba, el usuario de integración (`iptv.reportar`, `iptv.solicitar`, `iptv.ver`), el secreto que valida las firmas de Nodo y el `empresa_id` de prueba. Todo se entrega por canal seguro a través del PM, nunca en el repo ni en mensajes entre sesiones. Se arma cuando estén N-A1 y N-A4 |

## 10. Preguntas

### Resueltas

- P3 (hoteles): los hoteles no entran en la integración: cada hotel tiene su propia instancia de Nodo, operada por el equipo de Nodo, con abonados solo de Nodo. En Argos el hotel se factura como cliente corporativo sin IPTV ligado. Decisión del PM, 17 dic.

- P1 (pantallas): van en el plan de IPTV de Argos y se sincronizan a Nodo (§5). Decisión del PM, 17 dic.
- P2 (envío de la contraseña): opcional, lo decide el operador, y puede hacerlo Iris (§7). Decisión del PM, 17 dic.
