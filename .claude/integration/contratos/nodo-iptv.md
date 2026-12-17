# Contrato: Argos ↔ Nodo (plataforma IPTV)

Versión **0.1.0-propuesta** (17 dic 2026) · Lado Argos: líder (contrato), A1 (servicios y credenciales), A6 (conector y webhooks), A3 (estado de cuenta), A4 (pantallas) · Lado Nodo: sesión de Nodo.

No confundir con `nodo-portal.md`, que trata del servidor remoto del portal del cliente de Argos.

Nodo es la plataforma IPTV del operador: headend, apps de TV y portal de operación. Este contrato se espeja palabra por palabra en el repositorio de Nodo y se cambia con PRs enlazadas en los dos lados.

## 0. Decisiones del PM (17 dic 2026)

1. **Argos controla lo que factura.** Para un abonado que factura Argos, Argos es el dueño de:
   - los datos del abonado;
   - el paquete;
   - el estado comercial;
   - **las credenciales de TV**: Argos las genera y las restablece, porque es quien cobra.
2. **Nodo también puede tener abonados propios** que no existen en Argos, por ejemplo los que factura Nodo o las cortesías. Argos los ignora: no los concilia, no los factura y no los corta.

## 1. Quién es dueño de qué

| Dato | Abonado ligado a Argos | Abonado solo de Nodo |
| --- | --- | --- |
| Nombre, contacto, dirección y empresa | Argos | Nodo |
| Paquete (el plan del servicio en Argos) | Argos | Nodo |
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
  - reintentos a 1 min, 5 min, 30 min, 2 h y 12 h.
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
| `PUT /integracion/abonados/{servicio_id}` | Alta, o cambio de datos o paquete de un servicio `iptv` o `mixto` con IPTV | `servicio_id`, `cliente_id`, `empresa_id`, nombre, contacto, zona, `paquete_id` (de la tabla §5), `estado` (§6), `version`, y `credenciales {usuario, contrasena}` solo en el alta y al restablecer |
| `POST /integracion/abonados/{servicio_id}/estado` | Cada cambio de estado o de la marca de mora | `estado`, `aviso_mora` (bool), `version` |
| `POST /integracion/abonados/{servicio_id}/credenciales` | Restablecer la contraseña (botón en Argos, o a pedido de Nodo §4.2) | `usuario`, `contrasena`, `version` |
| `DELETE /integracion/abonados/{servicio_id}` | Servicio eliminado sin historial en Argos | — |
| `GET /integracion/paquetes` | Al configurar la tabla §5 | — |
| `GET /integracion/abonados/{servicio_id}` | Conciliación, y para leer equipos y primer ingreso | — |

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
| `GET /iptv/abonados/{servicio_id}/estado-cuenta` | `iptv.ver` | Pantalla de pago de la TV: saldo, facturas vencidas (número, total, vencimiento), referencia de pago y `enlace_pago` (o null si la empresa no tiene pasarela) |
| `POST /iptv/abonados/{servicio_id}/equipos` | `iptv.reportar` | Decodificador o app habilitado, configurado o revocado: `mac`, `serie` (o null), `modo` (`stb` \| `app`), `accion` (`habilitado` \| `configurado` \| `revocado`), `ocurrido_en` |
| `POST /iptv/abonados/{servicio_id}/primer-ingreso` | `iptv.reportar` | Fecha del primer ingreso, una sola vez (idempotente) |
| `POST /iptv/abonados/{servicio_id}/restablecer-credenciales` | `iptv.solicitar` | Pedir a Argos una contraseña nueva. Argos la genera y la manda por §4.1 |
| `POST /iptv/vincular` | `iptv.solicitar` | Ligar un abonado propio de Nodo a un `servicio_id`: Argos responde con sus datos y desde ahí manda Argos |

Nodo no tiene ruta para dar de alta en Argos ni para cambiar el estado o el paquete.
Un alta hecha en el portal de Nodo queda como abonado solo de Nodo (§0.2), hasta que alguien la vincule.

### 4.3 Avisos de Argos que le sirven a Nodo

Argos ya emite estos eventos y los puede mandar como webhook a Nodo:

- `servicio.creado`, `servicio.estado_cambiado`, `servicio.config_cambiada` (`plan`, `credenciales`) y `servicio.eliminado`;
- `pago.registrado` y `factura.vencida`.

Solo traen ids y nombres de campos. Las llamadas de §4.1 ya llevan el estado completo, así que los avisos son opcionales para Nodo.

## 5. Tabla de paquetes

- Se configura en Argos por empresa: `plan_id` → `paquete_id` de Nodo.
- Un plan `iptv` o `mixto` con IPTV sin paquete asignado no se puede usar en un servicio: Argos responde `422 iptv_sin_paquete`.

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
- Si el técnico debe entregarle la contraseña al cliente, la pantalla del servicio en Argos la muestra a quien tenga `iptv.ver_credenciales`, o se le manda al cliente por notify.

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
| N-A2 | Credenciales de TV: generar, guardar cifrada, restablecer, `iptv.ver_credenciales`; `servicio.config_cambiada` con `credenciales` | A1 |
| N-A3 | Tabla plan → paquete por empresa y `422 iptv_sin_paquete` | A1 |
| N-A4 | Rutas `/iptv/*` de §4.2, permisos `iptv.*` y usuario de integración | A1 (equipos y vincular), A3 (estado de cuenta) |
| N-A5 | Rol de equipo `decodificador` (equipos del cliente e inventario) | A1 |
| N-A6 | Paso Nodo en el aprovisionamiento (§7) | A1 |
| N-A7 | Pantallas: conector, tabla de paquetes, bloque IPTV en la ficha del servicio, conciliación | A4 |

### A Nodo
| # | Pedido |
| --- | --- |
| N-N1 | API de §4.1 con `version`, firma e idempotencia; OpenAPI publicado |
| N-N2 | Abonados solo de Nodo con `argos_servicio_id` nulo, y vinculación |
| N-N3 | Llamadas de §4.2 cuando cambian equipos o hay primer ingreso |
| N-N4 | Pantallas de la TV de §6 (recordatorio y pantalla de pago con `estado-cuenta`) |
| N-N5 | Entorno de prueba y credenciales por canal seguro |

## 10. Preguntas abiertas

- P1: ¿Cuántas pantallas por abonado? ¿Las fija el paquete de Nodo o hacen falta en el plan de Argos?
- P2: ¿Cómo entrega Argos la contraseña al cliente: ficha del servicio, aviso por WhatsApp o correo, o los dos?
