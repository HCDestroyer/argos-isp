# Propuesta: §16 de `iris.md` · Directorio de clientes entre varios Argos (0.20.0)

**Estado: ACORDADA (26 dic 2026; espejo iris#452). El texto vive en `iris.md` §16.** Antes: PROPUESTA (A1, 26 dic 2026, fase F0 de `directorio-de-clientes.md` §10). No cambia el texto vigente de `iris.md`: ese contrato es espejo de `HCDestroyer/iris` y solo se cambia con PRs enlazadas en los dos repositorios, que coordina el líder. La versión vigente en `main` es la 0.18.0; la 0.19.0 (firma v2, PR #525) va en camino, así que esta es la **0.20.0**. Si la 0.19.0 no entra antes, esta sección solo depende de ella en la firma entre servidores (§16.9), que usa el formato v2 de `propuesta-firma-v2.md`.

Abajo va primero el texto literal de la sección, listo para pegar al final de `iris.md`, y después las líneas que hay que sumar en «Gobierno», §1.1 y §4.

---

## 16. Directorio de clientes entre varios Argos (0.20.0, propuesta)

**Estado: propuesta de Argos (26 dic 2026) sobre la revisión de Iris contra Argos 1.48.0; pendiente de acuerdo.** Pedido del PM (9 dic 2026): un operador con varios servidores Argos busca a un cliente en todos a la vez. Base acordada: el directorio vive en **el Argos conectado a Iris**, la búsqueda se reparte sin copiar datos y cada servidor manda sobre sus clientes. **Iris pregunta a su Argos y ese Argos pregunta a los otros**; Iris nunca habla con los otros servidores. Minor aditiva sobre la 0.19.0 (o sobre la 0.18.0). Iris lo usa solo cuando Argos informa un contrato ≥ 0.20.0 y la capacidad `directorio_clientes: true` (§16.2). Plan completo, correcciones C1–C6 y preguntas abiertas: `argos-isp/.claude/integration/contratos/directorio-de-clientes.md` §10.

### 16.1 Principios

| Regla | Detalle |
| --- | --- |
| Dueño | Cada servidor Argos es dueño de sus clientes, de su ACL y de su libro. El directorio no escribe nada en ningún servidor, no guarda resultados y no fusiona fichas. |
| Sin copias | Cada búsqueda va en vivo a cada servidor, con tope de tiempo. Iris no guarda resultados de búsqueda, grupos ni fichas leídas, salvo la del cliente que una persona **asocia a un ticket**. De ese cliente guarda solo el trío (`servidor_uid`, `empresa.id`, `cliente_id`), con `servidor_id` solo como dato de la sesión (puede cambiar al reconectar, §16.4), el nombre del servidor y de la empresa, `codigo`, `nombre`, `tipo`, `zona`/`municipio`, el teléfono y el correo de `basica` (si el nivel lo permitió), el `servicio` elegido (id, código, plan y estado, si el nivel lo permitió) y `leido_en`. Nunca guarda la dirección exacta ni la referencia, salvo para una visita de atención (fase F4). Se refresca con `leer` (por `servidor_uid`) cuando alguien abre el ticket, si esa persona puede leerlo y la copia tiene más de 15 minutos; quien no tenga vínculo o permiso ve la copia, sin gastar lecturas ni recibir un error. Si el dueño responde `404 cliente_no_encontrado`, Iris anonimiza la copia; con cualquier otro error, Iris conserva la copia y lo dice. No entra en la instantánea de §2.2 ni se usa como `cliente_id` en ninguna otra ruta. Además queda su auditoría (§16.8). |
| Datos mínimos (C6) | Ningún nivel lleva saldos, deuda, facturas, promesas ni montos. Tampoco documentos (NIT, CUI, pasaporte, identidad), credenciales (PPPoE, IPTV, equipos), IPs, `user_ppp` ni la dirección exacta en el resultado. |
| Sin documentos para Iris | Iris busca por **nombre, teléfono y código**. El NIT/CUI no coincide en `q` y nunca viene en la respuesta, igual que en §2.1. |
| Coincidir no es fusionar (C1) | Las fichas parecidas se agrupan **en pantalla** con un número de grupo de esa respuesta (§16.6). Nada se une ni se mueve. |
| Dos candados (C5) | Lo que el Argos directorio le permite a la persona (alcance de servidor × empresa × nivel) ∩ lo que cada servidor dueño le permite a la credencial del directorio (empresas, nivel máximo y cantidad). Por defecto **nadie** puede buscar. |
| Nivel `detallada` | No tiene API. Se abre en el panel del servidor dueño, con autologin y el usuario propio de allí (fase F4, fuera de esta versión). |

### 16.2 Capacidad y versión

- `GET /integraciones/iris/estado` y la respuesta del canje (§1.3) suman `capacidades.directorio_clientes: boolean`. Es una sola marca por instalación, no por empresa, y vale `true` cuando este Argos tiene el rol de directorio encendido. Con `false`, sin el campo o con un contrato informado < 0.20.0, Iris no muestra el buscador.
- Las dos rutas de §16.4 y §16.5 responden `422 capacidad_no_disponible` a un conector con contrato ≥ 0.20.0 cuando la marca está en `false`, después de comprobar el token. A un conector < 0.20.0 le responden `403`, porque su token no tiene el permiso (§16.3).
- El contrato entre servidores Argos tiene **su propia versión** (`contrato_directorio`, semver, empieza en `1.0.0`; §16.9). A Iris no le afecta: solo lo ve como el estado `incompatible` de un servidor.

### 16.3 Permisos y actor

**Token de Iris.** Suma `directorio.buscar`, un permiso nuevo que Argos agrega a los tokens vigentes con una migración idempotente y su diff en `audit.cambios`. Como en §7.7, **el token solo abre la ruta**: decide el usuario de Argos vinculado al `X-Iris-Actor`.

**Quién puede.** Se comprueba en este orden, cada paso con su error (§16.7):

1. `X-Iris-Actor` es obligatorio, con el formato de §7.1. Con `asistente_ia`, `403 actor_ia_no_permitido` (en esta versión el asistente no busca en el directorio). Con `sistema`, `403 actor_no_permitido`. `X-Iris-Conversacion` es opcional; si viene, lleva el formato de §7.1 y queda en la auditoría.
2. El conector está vigente y encendido (la misma regla de §7.7). Si no, `409 iris_apagado`.
3. `usuario:<id>` tiene un vínculo vigente (conector `iris`, nacido del autologin Iris → Argos de §1.3). Si no, `403 actor_sin_vinculo`. El usuario vinculado está activo; si no, `403 actor_inactivo`.
4. El usuario vinculado tiene `directorio.buscar` **en el Argos directorio**. Lo asigna un admin a la persona o a su rol, y nadie lo tiene por defecto. Si no, `403 actor_sin_permiso`.
5. El usuario vinculado tiene un **alcance de directorio** con al menos un par (servidor, empresa). Si no, `403 sin_alcance_directorio`.
6. Para cada servidor, el par (servidor, empresa) y el nivel tienen que estar en el alcance de la persona **y** en lo que ese servidor permite a la credencial del directorio (§16.9). En el propio servidor directorio cuenta además la intersección con las empresas del token de Iris (§1.1) y con las del usuario vinculado, como en §7.7.

**Tope de nivel de Iris:** `servicios`, aunque el alcance de la persona diga más. Los niveles van de menos a más: `resultado` < `basica` < `servicios`.

**Alcance de directorio.** Lo administra quien tiene `directorio.alcance` en el Argos directorio, por rol y por usuario (el usuario ajusta lo que da el rol). Es una lista de (servidor, empresa, nivel máximo), con la opción «excluir el propio servidor». Las empresas demo (§15) quedan fuera salvo que el alcance las liste una por una.

### 16.4 Buscar

`POST /api/v1/directorio/buscar` (`directorio.buscar`). Es la misma ruta que usa el panel del Argos directorio. **Siempre `POST`**: el texto buscado nunca va en la URL (C4).

**Petición:**

| Campo | Regla | Error |
| --- | --- | --- |
| `q` | string; se recorta; de 3 a 100 caracteres, sin caracteres de control | `422 validacion` (`field: q`, `rule: min_length` / `max_length`) |
| `servidores` | opcional; ids enteros de servidores del alcance de la persona, sin repetir, como mucho 20. Sin el campo, todos los de su alcance | Un id que no existe **o** que está fuera de su alcance: `422 validacion` (`field: servidores`, `rule: servidor_no_disponible`). Es el mismo código en los dos casos, para no revelar qué servidores existen |
| `limite` | opcional; entero de 1 a 20, **por servidor**; por defecto 20 | `422 validacion` (`field: limite`) |

**Cómo coincide `q`** (cada servidor aplica la misma regla):

- Si `q` es un teléfono según `normalizarTelefono` de Argos (8 dígitos de Guatemala con `+502` opcional, o internacional con `+` y de 8 a 15 dígitos): coincidencia **exacta** contra `telefono` y `movil` normalizados del cliente. Un teléfono viejo que se guardó sin normalizar puede no encontrarse.
- Si no: coincidencia **exacta** con el código del cliente (sin distinguir mayúsculas), o el nombre que **contiene** `q`, sin tildes ni mayúsculas.
- Nunca por NIT/CUI, dirección, IP, `user_ppp` ni factura.

**Respuesta `200`:**

```json
{
    "data": [
        {
            "servidor_id": 2,
            "servidor_uid": "0193f5a2-7c41-7b9e-9d3a-5e2f1c8b4a17",
            "empresa": { "id": 1, "nombre": "Internet Sur", "es_demo": false },
            "cliente_id": 877,
            "codigo": "C-000877",
            "nombre": "Juan Pérez López",
            "tipo": "persona",
            "estado_general": "suspendido",
            "servicios_total": 2,
            "servicios_total_cliente": 3,
            "zona": { "id": 4, "nombre": "Escuintla centro" },
            "municipio": "Escuintla",
            "telefono_final": "3344",
            "coincidencia": "nombre",
            "grupo": null,
            "grupo_tipo": null
        }
    ],
    "servidores": [
        { "id": 1, "servidor_uid": "0193f5a0-1d22-7a10-8c55-0b7e6f9d2c31", "nombre": "Norte", "propio": true, "estado": "ok", "motivo": null, "resultados": 0, "truncado": false },
        { "id": 2, "servidor_uid": "0193f5a2-7c41-7b9e-9d3a-5e2f1c8b4a17", "nombre": "Sur", "propio": false, "estado": "ok", "motivo": null, "resultados": 1, "truncado": false },
        { "id": 3, "servidor_uid": "0193f5a3-4e08-7f61-a2c9-3d6b8e1f0a95", "nombre": "Este", "propio": false, "estado": "sin_respuesta", "motivo": "timeout", "resultados": null, "truncado": false }
    ],
    "completa": false
}
```

- **Una fila por (servidor, empresa, cliente).** Un cliente con servicios en dos empresas visibles del mismo servidor da dos filas con el mismo `cliente_id`, que comparten `grupo` con `grupo_tipo: "misma_ficha"` (§16.6). `empresa.id` es el id **en ese servidor**: la clave de una ficha es siempre el trío (`servidor_uid`, `empresa.id`, `cliente_id`), nunca `cliente_id` ni `empresa_id` solos.
- **`servidor_uid` y `servidor_id`.** `servidor_uid` es el UUID estable de esa instalación de Argos (§16.9): no cambia al reconectar y es **el que se guarda**. `servidor_id` es el id de la conexión en el Argos directorio: no se reutiliza, pero cambia si el servidor se da de baja y se vuelve a conectar, así que vale solo para la sesión (para `servidores: [...]` y «Reintentar»). Los dos vienen en cada fila y en cada `servidores[]`. Solo en el servidor con `propio: true` esos ids son los mismos que Iris conoce por §2.
- `tipo`: `persona` \| `empresa`.
- `estado_general`: el peor estado de los servicios del cliente en esa empresa, en este orden: `suspendido` > `limitado` > `pendiente_instalacion` > `activo` > `retirado`. Si no tiene ninguno, `sin_servicios`.
- `servicios_total`: servicios no retirados del cliente en esa empresa. `servicios_total_cliente`: servicios no retirados del cliente en todas las empresas **del alcance de la persona** en ese servidor (las que no ve no cuentan). Sirven para distinguir a dos clientes con el mismo nombre.
- **Lugar, para distinguir homónimos; nunca la dirección exacta.**
    - `zona { id, nombre }` (o `null`): la zona del cliente en ese servidor. Hoy es el único dato de lugar que Argos guarda aparte de la dirección: un catálogo que nombra cada operador (`core.zonas`), que puede coincidir con un municipio o no. Iris lo muestra tal cual, con el rótulo «Zona».
    - `municipio` (string o `null`): sale del catálogo de zonas: en F1 cada zona (`core.zonas`) gana un campo `municipio` opcional que llena el operador, y el resultado lleva el de la zona del cliente. Va `null` si el cliente no tiene zona o la zona no lo tiene. Nunca se deduce de la dirección libre. Iris muestra la zona cuando `municipio` es `null`.
    - La dirección, la referencia y las coordenadas nunca vienen en el resultado. La dirección aparece solo desde el nivel `basica` (§16.5).
- `telefono_final`: los últimos 4 dígitos del primer teléfono normalizado (`movil` antes que `telefono`), o `null`.
- `coincidencia`: `nombre` \| `telefono` \| `codigo`. Dice qué campo coincidió, nunca el texto.
- `grupo` y `grupo_tipo`: §16.6. En la fase F1 solo se llenan para `misma_ficha`; el resto va `null` hasta la fase F3, e Iris lo tolera desde el inicio.
- **Orden:** primero las coincidencias exactas (`codigo`, `telefono`), luego por `nombre`. Las filas de un mismo grupo van juntas.
- `servidores[]`: cada servidor consultado, en el orden del alcance, con su `id` y su `servidor_uid`.
    - `estado`: `ok` \| `sin_respuesta` \| `sin_acceso` \| `incompatible` \| `en_pausa` (§16.9).
    - `motivo` (`null` con `ok`): `timeout`, `error`, `limite`, `credencial_revocada`, `no_expuesto`, `uid_cambiado` (§16.9), `version` o `circuito_abierto`.
    - `resultados`: filas que dio, o `null` si no respondió.
    - `truncado`: llegó a `limite` y hay más; hay que afinar la búsqueda.
- `completa`: `true` solo si todos los servidores consultados están en `ok`. **Con `false`, Iris nunca muestra «sin resultados» ni un total como completos**: muestra lo que llegó, qué servidores faltan y «Reintentar».
- **Sin paginación, a propósito:** tope de 20 filas por servidor y sin cursor, para que el directorio no sirva para extraer la cartera. Es una excepción a la regla de listas de §0.
- Un servidor que falla **nunca** hace fallar la búsqueda: la respuesta sigue siendo `200`, con su estado. Aunque fallen todos.

### 16.5 Leer una ficha

`POST /api/v1/directorio/clientes/leer` (`directorio.buscar`; el nivel lo limita el alcance).

**Petición:** `{ servidor_uid | servidor_id, empresa_id, cliente_id, nivel }`. Lleva **uno** de `servidor_uid` (UUID, el preferido: es el que Iris guarda) o `servidor_id` (el de la sesión); sin ninguno o con los dos, `422 validacion` (`field: servidor_uid`, `rule: uno_de_dos`). Un `servidor_uid` o un `servidor_id` desconocido o fuera del alcance de la persona responde `403 fuera_de_alcance` (el mismo código en los dos casos). Los ids son enteros positivos (`^[1-9]\d{0,17}$`). `nivel` es `basica` \| `servicios`; cualquier otro valor, `detallada` incluido, responde `422 validacion` (`field: nivel`). Para la fila de resultado basta la búsqueda.

**Respuesta `200`:**

```json
{
    "servidor_id": 2,
    "servidor_uid": "0193f5a2-7c41-7b9e-9d3a-5e2f1c8b4a17",
    "empresa": { "id": 1, "nombre": "Internet Sur", "es_demo": false },
    "nivel": "servicios",
    "cliente": {
        "id": 877,
        "codigo": "C-000877",
        "nombre": "Juan Pérez López",
        "tipo": "persona",
        "estado_general": "suspendido",
        "servicios_total": 2,
        "servicios_total_cliente": 3,
        "zona": { "id": 4, "nombre": "Escuintla centro" },
        "municipio": "Escuintla",
        "telefono": "+502 2233-4455",
        "movil": "+502 5512-3344",
        "email": "juan@example.com",
        "direccion": "4a calle 3-21 zona 1, Escuintla",
        "referencia": "Portón negro"
    },
    "servicios": [
        {
            "id": 1203,
            "codigo": "S-001203",
            "tipo_servicio": "internet",
            "estado": "suspendido",
            "plan": { "id": 7, "nombre": "Hogar 20 Mbps" },
            "direccion": "4a calle 3-21 zona 1, Escuintla",
            "desde": "2025-03-14"
        }
    ],
    "leido_en": "2026-12-26T16:04:11Z"
}
```

**Qué lleva cada nivel** (siempre de esa empresa en ese servidor):

| Nivel | Campos |
| --- | --- |
| `resultado` (la búsqueda) | `servidor_id`, `servidor_uid`, `empresa { id, nombre, es_demo }`, `cliente_id`, `codigo`, `nombre`, `tipo`, `estado_general`, `servicios_total`, `servicios_total_cliente`, `zona { id, nombre }`, `municipio` (de la zona, o `null`), `telefono_final`, `coincidencia`, `grupo`, `grupo_tipo` |
| `basica` | lo anterior, sin `coincidencia` ni grupo, más `telefono`, `movil`, `email`, `direccion` y `referencia`. `servicios` no viene |
| `servicios` | lo de `basica` más `servicios[] { id, codigo, tipo_servicio, estado, plan { id, nombre }, direccion, desde }` de esa empresa, retirados incluidos. Sin router en esta versión: en §2.4 el router solo se da con `servicios.ver_red` |
| **Nunca, en ningún nivel** | `nit_cui`, tipo y país del documento, identidad (A41), saldo, deuda, facturas, promesas, precios, montos, coordenadas, contactos (§3.5), router, IPs, `user_ppp`, contraseñas PPPoE o IPTV, claves de equipos, huellas, notas internas |

- Iris no guarda resultados de búsqueda, grupos ni fichas leídas, salvo la del cliente que una persona **asocia a un ticket**. De ese cliente guarda solo el trío (`servidor_uid`, `empresa.id`, `cliente_id`), con `servidor_id` solo como dato de la sesión (puede cambiar al reconectar, §16.4), el nombre del servidor y de la empresa, `codigo`, `nombre`, `tipo`, `zona`/`municipio`, el teléfono y el correo de `basica` (si el nivel lo permitió), el `servicio` elegido (id, código, plan y estado, si el nivel lo permitió) y `leido_en`. Nunca guarda la dirección exacta ni la referencia, salvo para una visita de atención (fase F4). Se refresca con `leer` (por `servidor_uid`) cuando alguien abre el ticket, si esa persona puede leerlo y la copia tiene más de 15 minutos; quien no tenga vínculo o permiso ve la copia, sin gastar lecturas ni recibir un error. Si el dueño responde `404 cliente_no_encontrado`, Iris anonimiza la copia; con cualquier otro error, Iris conserva la copia y lo dice. No entra en la instantánea de §2.2 ni se usa como `cliente_id` en ninguna otra ruta. No mezcla la ficha con su instantánea de §2.2, salvo en el servidor `propio`, donde puede enlazarla con el cliente que ya conoce.
- El servidor dueño vuelve a comprobar empresa y nivel al leer (el segundo candado). Si ya no los permite, responde `403 fuera_de_alcance` o `403 nivel_no_permitido`, aunque la búsqueda anterior mostrara la ficha.
- Si el servidor no responde o no deja leer: `503 servidor_no_disponible` con `extensions.servidor { id, servidor_uid, estado, motivo }` (los mismos valores de §16.4; con `uid_cambiado`, el servidor ya no es el que Iris guardó y no se devuelve ningún dato).

### 16.5 bis Servidores del alcance

`GET /api/v1/directorio/servidores` (`directorio.buscar`). Sirve para que Iris busque **solo en los otros servidores** con `servidores: [...]` en §16.4: su servidor propio lo sigue buscando por §2.1.

- **Cabeceras y errores:** `X-Iris-Actor` obligatorio y los mismos `400`, `403`, `409` y `422` de §16.3, en el mismo orden (`cabecera_iris_requerida`, `actor_ia_no_permitido`, `actor_no_permitido`, `iris_apagado`, `actor_sin_vinculo`, `actor_inactivo`, `actor_sin_permiso`, `sin_alcance_directorio`, `capacidad_no_disponible`).
- **Respuesta `200`:** `{ data[] { id, servidor_uid, nombre, propio, nivel_maximo, estado } }`, solo con los servidores del alcance de la persona (con «excluir el propio», el propio no viene). Sin paginación: son pocos.
- **`nivel_maximo`** es el **efectivo**: el menor entre el nivel de la persona para ese servidor (el más alto entre sus empresas de ese servidor), el que el dueño le dio a la credencial del directorio y el tope de Iris (`servicios`). Para una empresa concreta puede ser menor; `leer` lo vuelve a comprobar.
- **`estado`** es el **último conocido**, sin consultar a los dueños: `ok`, `sin_respuesta`, `sin_acceso`, `incompatible`, `en_pausa`, o `null` si nadie lo ha consultado desde que se conectó. Sale de Redis: el interruptor de circuito (§16.9) y el estado de la última respuesta de ese dueño (a una búsqueda, una lectura o «Probar»), que cada copia de la API escribe al recibirla y la siguiente respuesta reemplaza. **No es una caché de datos de clientes**: no guarda nada de ningún cliente, y no decide nada (la búsqueda consulta igual a cada servidor y da su estado real).
- **Auditoría: no deja fila.** Es una lectura de la configuración propia del Argos directorio (el alcance de la persona y el estado de sus conexiones), como `GET /integraciones/iris/estado`: no consulta a otro servidor ni devuelve datos de clientes. Las búsquedas y lecturas que se hagan después sí dejan su fila (§16.8).

### 16.6 Grupo efímero y huellas

- **`grupo`** es un entero (1, 2, 3…) que vale **solo dentro de esa respuesta**: las filas con el mismo número son posiblemente la misma persona o la misma empresa. En otra búsqueda, la misma persona puede llevar otro número. Iris no lo guarda, no lo compara entre búsquedas y no lo manda de vuelta.
- **`grupo_tipo`:**
    - `misma_ficha`: el mismo cliente (`servidor_uid` y `cliente_id`) en dos empresas del mismo servidor.
    - `misma_persona` (F3): la misma huella de documento (NIT/CUI, o pasaporte con país) y ninguna ficha del grupo es `tipo = empresa`.
    - `misma_empresa` (F3): la misma huella de NIT y alguna ficha del grupo es `tipo = empresa`. Se muestra «misma empresa», nunca «misma persona».
    - `posible` (F3): la misma huella de teléfono normalizado, sin que coincida el documento.
- **Nunca se agrupa por documento** (C1) con consumidor final (`CF`), documento vacío, NIT marcado inválido o un valor que Argos no acepta como NIT, CUI o pasaporte. Esas fichas solo pueden quedar en `posible` por teléfono.
- **La huella nunca sale de los servidores Argos** (C3). La calculan los servidores dueños (HMAC-SHA256 con una clave del operador, versionada) y solo viaja de cada dueño al Argos directorio (§16.9), que la usa para numerar los grupos y la **quita** antes de responder. Iris nunca recibe huellas, versiones de clave ni la clave, y Argos no las escribe en logs, auditoría, errores ni respuestas al navegador.

### 16.7 Errores

Todos van en `application/problem+json` con `type = urn:argosisp:problema:<code>`. Son de negocio y no se reintentan, salvo el `429` (después de `Retry-After`) y los `5xx`.

| Status | `code` | Cuándo |
| --- | --- | --- |
| 400 | `cabecera_iris_requerida` | Falta `X-Iris-Actor` o tiene otro formato; `X-Iris-Conversacion` con otro formato |
| 403 | — | El token no tiene `directorio.buscar` (conector < 0.20.0) |
| 403 | `actor_ia_no_permitido` | `X-Iris-Actor: asistente_ia` |
| 403 | `actor_no_permitido` | `X-Iris-Actor: sistema` |
| 403 | `actor_sin_vinculo` | `usuario:<id>` sin vínculo vigente con un usuario de Argos |
| 403 | `actor_inactivo` | El usuario de Argos vinculado está desactivado |
| 403 | `actor_sin_permiso` | El usuario vinculado no tiene `directorio.buscar` |
| 403 | `sin_alcance_directorio` | El usuario vinculado no tiene ningún par (servidor, empresa) en su alcance |
| 403 | `fuera_de_alcance` | Leer: el servidor (por `servidor_uid` o `servidor_id`, desconocido o fuera del alcance) o la empresa no están en el alcance de la persona, o el servidor dueño ya no los permite |
| 403 | `nivel_no_permitido` | Leer: el nivel supera el de la persona, el del servidor dueño o el tope de Iris (`servicios`) |
| 404 | `cliente_no_encontrado` | Leer: el cliente no existe en ese servidor o no tiene presencia en esa empresa |
| 409 | `iris_apagado` | Conector apagado o desconectado, o token de otro canje (§7.7) |
| 422 | `capacidad_no_disponible` | Conector ≥ 0.20.0 con `directorio_clientes: false` |
| 422 | `validacion` | `q`, `servidores`, `limite`, ids o `nivel` fuera de regla, o `leer` sin `servidor_uid` ni `servidor_id` o con los dos (`rule: uno_de_dos`) (con `errors[] { field, rule }`) |
| 429 | `limite_busquedas` | Tope de §16.8; `Retry-After` en segundos y `extensions.alcance`: `persona` \| `conector` |
| 503 | `servidor_no_disponible` | Leer: el servidor dueño no respondió, no dejó leer o cambió de `servidor_uid` (`motivo: uid_cambiado`); `extensions.servidor { id, servidor_uid, estado, motivo }` |

`GET /directorio/servidores` (§16.5 bis) responde con los `400`, `403`, `409` y `422` de §16.3 (no tiene `404`, `429` ni `503`: no consulta a los dueños).

Ningún error lleva el texto buscado, documentos, huellas ni datos de la ficha. El orden de comprobación es el de §16.3: un actor sin vínculo recibe `actor_sin_vinculo` aunque además le falte el permiso.

### 16.8 Topes y auditoría

**Topes.** Los fija el admin del Argos directorio; estos son los valores por defecto:

| Tope | Valor |
| --- | --- |
| `q` | De 3 a 100 caracteres |
| Resultados | 20 por servidor (`limite`) |
| Tiempo | 2 s por servidor, en paralelo; la búsqueda completa responde en 2,5 s como mucho. Iris espera hasta 4 s a su Argos |
| Por persona (`X-Iris-Actor`) | 30 búsquedas por minuto y 300 por día; 60 lecturas por minuto |
| Por conector Iris | 300 búsquedas por minuto en total |
| En cada servidor dueño | Por credencial del directorio, lo que fije ese servidor (por defecto 600 peticiones por minuto); por actor declarado, por defecto el mismo tope por persona |

Los contadores viven en Redis y los comparten todas las copias de la API (regla 14 de Argos). Al pasar un tope, `429 limite_busquedas`.

**Auditoría en los dos lados, desde la primera versión. Nunca el texto buscado.**

- **Iris** audita cada búsqueda y cada lectura con el actor y los servidores consultados, con su estado y su número de resultados. En una lectura, además, el trío (`servidor_uid`, `empresa_id`, `cliente_id`) y el nivel.
- **Argos directorio** deja la acción `directorio.buscar` en `audit.acciones`, con actor = el usuario de Argos vinculado, el token de Iris como «vía», canal `api` y `X-Iris-Actor` y `X-Iris-Conversacion` guardados. La entrada es `{ tipo_q (nombre | telefono | codigo), limite, servidores[] { id, estado, motivo, resultados } }`. Leer deja `directorio.leer_cliente` con el trío y el nivel. Un error de §16.7 también deja fila (regla 9).
- **Cada servidor dueño** deja `directorio.responder_busqueda` y `directorio.responder_lectura`, con actor = el usuario técnico de la credencial del directorio y canal `directorio`. La entrada lleva el actor declarado (`servidor`, `usuario_id`, `nombre` y `via`: `iris` y su `usuario:<id>` cuando la búsqueda nació en Iris), las empresas consultadas y cuántos resultados dio. En una lectura, la entidad es el cliente local.
- `GET /directorio/servidores` no deja fila en ningún lado (§16.5 bis): es una lectura de configuración propia, sin datos de clientes ni consulta a otros servidores.
- Ninguna auditoría guarda huellas, versiones de clave, documentos ni el cuerpo de la respuesta.
- La pantalla propia de la bitácora del directorio (P6) y el motivo de consulta (L7) quedan para después.

### 16.9 Entre servidores Argos (informativo para Iris)

Es un contrato interno entre instalaciones de Argos, con su propia versión (`contrato_directorio` `1.0.0`). Iris no lo llama; está aquí para que sepa qué significa cada estado de §16.4.

**Conexión.** En el servidor dueño, un admin con `directorio.exponer` genera un **código de conexión de directorio** (15 min, un solo uso) y elige las empresas que expone, el nivel máximo (`resultado`, `basica` o `servicios`) y el tope por minuto. En el Argos directorio, un admin con `directorio.conexiones` pega el enlace `https://<dueño>/conectar#<codigo>`. El canje es de servidor a servidor:

- `POST <dueño>/api/v1/directorio/conexion/canjear { codigo, directorio { nombre, url_base, version_argos, contrato_directorio } }` responde `201 { credencial, secreto_firma, conexion_id, servidor { servidor_uid, nombre, version_argos, contrato_directorio }, empresas[] { id, nombre, es_demo }, nivel_maximo, limite_por_minuto }`.
- `credencial` es un `atk_` de un usuario técnico «Directorio · <nombre>» del dueño, con solo `directorio.responder` y alcance por las empresas elegidas (nunca por zona ni router). `secreto_firma` lo genera el dueño. El directorio guarda los dos cifrados y de solo escritura; nunca se muestran ni se escriben en logs.
- La `url_base` del dueño pasa por `errorDestinoProhibido` (`app/integraciones/destino_seguro.ts`) y tiene que ser HTTPS, salvo en el modo laboratorio.
- **Revocar.** El dueño revoca la credencial en su panel (el directorio recibe `401` y marca `sin_acceso` / `credencial_revocada`), o apaga `directorio.exponer` para todos (`403 directorio_no_expuesto`, que se ve como `sin_acceso` / `no_expuesto`). El directorio da de baja la conexión con `POST <dueño>/api/v1/directorio/conexion/revocar` (`204`; repetirlo responde `401`).

**Cada petición del directorio al dueño:**

```
Authorization: Bearer atk_…
X-Directorio-Contrato: 1.0.0
X-Directorio-Id: <uuid v7, uno por petición>
X-Directorio-Timestamp: <unix segundos>
X-Directorio-Firma: v2=<hex(HMAC-SHA256(secreto_firma, id + "." + timestamp + "." + cuerpo))>
```

- La firma usa el formato v2 (`propuesta-firma-v2.md`), se compara en tiempo constante y tiene una ventana de ±5 min. Un `X-Directorio-Id` repetido en 10 min responde `401 firma_repetida`; una firma inválida, `401 firma_invalida`.
- El **actor declarado** va en el cuerpo, para que quede firmado: `actor { usuario_id, nombre, via: null | { sistema: "iris", actor: "usuario:<id>" } }`. Sin actor, `422 validacion`. Solo sirve para auditoría y topes; **no da permisos**: el dueño autoriza por la credencial.

**Rutas del dueño:**

| Ruta | Cuerpo | Respuesta |
| --- | --- | --- |
| `GET /api/v1/directorio/servidor/version` | — | `{ servidor_uid, contrato_directorio, version_argos, expone, huella_versiones[] }` |
| `POST /api/v1/directorio/servidor/buscar` | `{ q, empresas?[], limite, actor }` | `{ servidor_uid, data[], truncado }`. Cada fila es la de §16.4 sin `servidor_id`, `servidor_uid` ni grupo, más `huellas { documento: [{ v, h }] \| null, telefono: [{ v, h }] \| null }` |
| `POST /api/v1/directorio/servidor/clientes/leer` | `{ empresa_id, cliente_id, nivel, actor }` | La de §16.5 sin `servidor_id` (con `servidor_uid`) |

- El dueño filtra por las empresas de la credencial y recorta al nivel máximo que fijó. `empresas` fuera de ellas responde `403 empresa_no_permitida`; un nivel por encima, `403 nivel_no_permitido`.
- **Huella (F3):** `HMAC-SHA256(clave_operador_vN, entrada)` en base64url, con `v = N`. `entrada` es:
    - `doc:GT:<limpiarDocumento(nit_cui)>` para NIT y CUI. El mismo número da la misma huella, se haya guardado como NIT o como CUI.
    - `pas:<pais_fiscal>:<limpiarDocumento(numero)>` para pasaporte.
    - `tel:<E.164 sin separadores>` para el teléfono normalizado.
    - No hay huella de documento en los casos de §16.6 (C1).
    - La clave del operador es la misma en todos sus servidores, se carga cifrada en cada uno y nunca se devuelve. Al rotarla, el dueño manda las huellas de las versiones activas (dos como mucho) y el directorio agrupa si comparten alguna.
- **`servidor_uid`.** Cada instalación de Argos genera **una sola vez** un UUID (v7) que la identifica: lo crea la migración que instala el directorio en `core.instalacion` y nunca cambia solo. Lo entrega en el canje, en `GET …/version` y en cada respuesta (`servidor_uid` en el cuerpo y la cabecera `X-Directorio-Servidor-Uid`).
    - **Sobrevive a reconectar:** dar de baja la conexión y volver a canjear da otro `servidor_id` en el directorio, pero el mismo `servidor_uid`.
    - **El directorio lo comprueba en cada respuesta del dueño.** Si no es el que guardó en el canje, descarta la respuesta (no muestra ni un dato), marca el servidor `sin_acceso` con `motivo: uid_cambiado` y avisa al admin del directorio. Solo un canje nuevo, aprobado por el admin, guarda el uid nuevo. Un canje cuyo uid ya tiene otra conexión viva responde `409 servidor_uid_duplicado` (dos máquinas con la misma base).
    - **Copia restaurada en otra máquina (nota).** El instalador escribe en cada máquina de la instalación una marca con el uid (`/etc/argosisp/instalacion`, el mismo valor en todas). Al arrancar, si la base trae un uid distinto de la marca (una base restaurada en otra máquina), Argos **no expone el directorio** (las rutas `…/directorio/servidor/*` responden `503 uid_por_confirmar`) hasta que un admin elige con el comando de consola `node ace directorio:servidor_uid`: `--regenerar` (es una copia: nuevo uid, se revocan las credenciales de directorio que tenía y la marca se reescribe) o `--adoptar` (es el mismo servidor en otra máquina: la marca toma el uid de la base). El restaurador (`argosisp restaurar`) pregunta lo mismo y llama al comando. Las dos opciones quedan auditadas.
- **Versión.** El directorio lee `GET …/version` al canjear, con «Probar» y cuando el dueño responde `422 contrato_incompatible` o devuelve otra `X-Directorio-Contrato`. Con otra versión mayor, el servidor queda `incompatible` (`motivo: version`) y no se adivinan campos. Una versión menor más nueva se acepta.

**Estados de un servidor en §16.4:**

| `estado` | Cuándo |
| --- | --- |
| `ok` | Respondió `200` a tiempo |
| `sin_respuesta` | Sin conexión, timeout (1 s para conectar y 2 s en total), `5xx` (`timeout` o `error`), o `429` del dueño (`limite`) |
| `sin_acceso` | `401` (`credencial_revocada`), `403 directorio_no_expuesto` (`no_expuesto`), o un `servidor_uid` distinto del guardado (`uid_cambiado`). Se avisa al admin del directorio y no se reintenta en cada búsqueda |
| `incompatible` | Otra versión mayor de `contrato_directorio` (`version`) |
| `en_pausa` | Interruptor de circuito (`circuito_abierto`): tras 3 `sin_respuesta` seguidos, el servidor se salta durante 30 s y luego va una sola petición de prueba. El estado vive en Redis y lo comparten todas las copias de la API. Es disponibilidad, no consistencia, así que no es una caché con TTL |

### 16.10 Pruebas clave (las dos partes)

En Argos, Japa contra Postgres real con **tres servidores simulados** (el directorio y dos dueños, con bases separadas). En Iris, contra un Argos simulado que responde lo de §16.4 y §16.5.

1. **Mismo `cliente_id` y `empresa_id` en dos servidores** (cliente 5, empresa 1, en Norte y en Sur, personas distintas): salen dos filas distintas, cada una con su `servidor_uid` (y su `servidor_id`). Leer con el trío (`servidor_uid`, `empresa_id`, `cliente_id`) devuelve cada una; un trío con el uid del otro servidor nunca devuelve la ficha equivocada. No se agrupan sin huella. Un ticket de Iris asociado al cliente 5 de Sur nunca muestra ni refresca los datos del cliente 5 de Norte.
2. **Servidor caído:** respuesta `200` con los otros servidores, `estado: sin_respuesta`, `motivo: error` y `completa: false`. Iris no muestra «sin resultados».
3. **Servidor lento** (responde a los 3 s): `sin_respuesta` / `timeout`, y la búsqueda total tarda 2,5 s como mucho. Tras 3 seguidos, `en_pausa`; a los 30 s, una sola petición de prueba.
4. **Otra versión mayor** de `contrato_directorio`: `incompatible`; los demás responden.
5. **Credencial revocada** en el dueño: `sin_acceso` / `credencial_revocada`. Con `directorio.exponer` apagado: `sin_acceso` / `no_expuesto`.
6. **Alcance, quitando una comprobación cada vez** (con todo lo demás permitido, cada caso por separado deja ver menos o falla):
    - sin vínculo (`actor_sin_vinculo`); usuario inactivo (`actor_inactivo`); sin `directorio.buscar` en el usuario vinculado (`actor_sin_permiso`); sin alcance (`sin_alcance_directorio`);
    - servidor fuera del alcance de la persona: no se consulta ni aparece, y con `servidores: [id]` responde `422 servidor_no_disponible`;
    - empresa fuera del alcance de la persona: sus filas no salen;
    - empresa que el dueño no expone: sus filas no salen, y leer responde `fuera_de_alcance`;
    - nivel por encima del de la persona, del dueño o del tope de Iris: `nivel_no_permitido`;
    - empresa del propio servidor fuera del token de Iris: no sale;
    - conector apagado (`iris_apagado`), `asistente_ia` y `sistema` (`403`);
    - el segundo candado: con el directorio forzado a pedir una empresa o un nivel de más (simulando un fallo suyo), el dueño responde `403` y no devuelve datos.
7. **Documentos:** dos fichas `CF` con el mismo nombre no se agrupan; documento vacío no agrupa; NIT marcado inválido no agrupa; el mismo CUI guardado como NIT en un servidor y como CUI en otro agrupa como `misma_persona`; el mismo NIT con una ficha `tipo = empresa` sale `misma_empresa`, nunca `misma_persona`; el mismo pasaporte con países distintos no agrupa; el mismo teléfono con documentos distintos sale `posible`.
8. **La huella nunca sale:** ningún campo `huellas`, `h` ni `v` en la respuesta a Iris ni al panel (prueba de esquema y búsqueda de cadena sobre el cuerpo crudo), ni en `audit.acciones`, `audit.cambios`, los logs capturados de la petición, los errores o los eventos. Lo mismo con el texto de `q`, la credencial y `secreto_firma`.
9. **NIT/CUI fuera de Iris:** con `q` igual al NIT o al CUI exacto de un cliente, la búsqueda no lo encuentra por documento, y ninguna respuesta trae `nit_cui`.
10. **C6:** ningún nivel trae saldo, deuda, facturas, precios ni montos (prueba de esquema contra la lista «Nunca» de §16.5).
11. **Homónimos:** dos clientes con el mismo nombre en zonas distintas o con distinto número de servicios se distinguen por `zona` y `servicios_total_cliente`. La fila de resultado nunca trae `direccion`, `referencia` ni coordenadas, y `municipio` es el de la zona (o `null`).
12. **Firma entre servidores:** firma inválida, hora fuera de la ventana e id repetido responden `401` y no devuelven datos; alterar el actor en el cuerpo invalida la firma.
13. **Topes:** la búsqueda número 31 de una persona en un minuto responde `429 limite_busquedas` con `Retry-After` y `alcance: persona`, y las de otra persona siguen. Dos copias de la API comparten el contador.
14. **Grupo efímero:** el mismo par de fichas da el mismo `grupo` dentro de una respuesta y puede dar otro en la siguiente. Dos filas del mismo cliente en dos empresas del mismo servidor salen con `misma_ficha`.
15. **Auditoría:** una fila por búsqueda en el directorio y una por cada servidor dueño consultado, con el actor (y la vía Iris) y los resultados. Ninguna con el texto buscado. `GET /directorio/servidores` no deja fila.
16. **`servidor_uid` estable:** dar de baja Norte y Sur y reconectarlos en otro orden cambia sus `servidor_id` pero no sus uid; leer con el uid viejo de Sur devuelve la ficha de Sur, y leer con un `servidor_id` viejo nunca devuelve la ficha de otro servidor (`403 fuera_de_alcance` si ya no existe). Un dueño que empieza a responder con otro uid queda `sin_acceso` / `uid_cambiado`, sin datos, y `leer` responde `503` con ese motivo. Un canje con un uid que ya tiene conexión viva responde `409 servidor_uid_duplicado`. Una base restaurada en otra máquina no expone el directorio hasta `directorio:servidor_uid --regenerar` o `--adoptar`.
17. **`GET /directorio/servidores`:** devuelve solo los servidores del alcance (sin el propio con «excluir el propio»), con `nivel_maximo` = el menor de persona, dueño y tope de Iris (un caso por cada uno siendo el menor); `estado` es el último conocido sin llamar a ningún dueño (un dueño simulado no recibe peticiones), `null` antes de la primera consulta; los errores de §16.3 salen en el mismo orden.

### 16.11 En Iris (informativo para Argos)

- Buscador con un campo; Iris busca **al pulsar un botón**, no mientras se escribe. Mientras espera muestra un solo estado «Buscando» para toda la búsqueda; al responder, cada servidor muestra el suyo («Listo», «No respondió · Reintentar», «Sin acceso», «Versión incompatible», «En pausa»). «Reintentar» repite la búsqueda solo en ese servidor, con `servidores: [id]`. Para buscar solo en los otros servidores, Iris toma la lista de `GET /directorio/servidores` (§16.5 bis) y busca su servidor propio por §2.1. Cada fila muestra el nombre, el servidor y la empresa, la zona (o el municipio, cuando exista) y el número de servicios, para distinguir homónimos. Las filas con el mismo `grupo` van juntas con su rótulo («Posiblemente la misma persona», «Misma empresa», «Mismo cliente en otra empresa», «Posible mismo cliente»), nunca como una sola ficha.
- Vista rápida con «Información básica» y «Servicios» según el nivel que permita Argos. Un `403 nivel_no_permitido` oculta la pestaña y muestra el motivo. Nunca saldos ni «Al día».
- Iris no guarda resultados de búsqueda, grupos ni fichas leídas, salvo la del cliente que una persona **asocia a un ticket**. De ese cliente guarda solo el trío (`servidor_uid`, `empresa.id`, `cliente_id`), con `servidor_id` solo como dato de la sesión (puede cambiar al reconectar, §16.4), el nombre del servidor y de la empresa, `codigo`, `nombre`, `tipo`, `zona`/`municipio`, el teléfono y el correo de `basica` (si el nivel lo permitió), el `servicio` elegido (id, código, plan y estado, si el nivel lo permitió) y `leido_en`. Nunca guarda la dirección exacta ni la referencia, salvo para una visita de atención (fase F4). Se refresca con `leer` (por `servidor_uid`) cuando alguien abre el ticket, si esa persona puede leerlo y la copia tiene más de 15 minutos; quien no tenga vínculo o permiso ve la copia, sin gastar lecturas ni recibir un error. Si el dueño responde `404 cliente_no_encontrado`, Iris anonimiza la copia; con cualquier otro error, Iris conserva la copia y lo dice. No entra en la instantánea de §2.2 ni se usa como `cliente_id` en ninguna otra ruta. Además queda su auditoría.
- Los `403` de §16.3 se le muestran a quien buscó, con qué hacer: por ejemplo, vincular su usuario con `actor_sin_vinculo`, o pedir el permiso a un admin de Argos con `actor_sin_permiso` o `sin_alcance_directorio`.
- «Abrir en su Argos» llega en la fase F4 (autologin al servidor dueño). En esta versión solo existe para el servidor `propio`, con el autologin de siempre de §1.3.

### 16.12 Compatibilidad

- Es aditiva: ninguna ruta, campo ni webhook anterior cambia, y no hay webhooks nuevos para Iris.
- Un Iris < 0.20.0 no tiene la capacidad ni el permiso, así que no ve nada del directorio. Un Argos anterior a la versión que lo implemente no informa `directorio_clientes`, e Iris no muestra el buscador.
- Fases: F0, este texto y las maquetas; F1, Argos (conexión entre servidores, alcances, buscar y leer con C1–C6, auditoría); F2, Iris; F3, Argos (agrupar por persona: `misma_persona`, `misma_empresa`, `posible`); F4, «Abrir en su Argos» con autologin. Los campos `servidor_uid`, `grupo`, `grupo_tipo` y `municipio` y la ruta `GET /directorio/servidores` existen desde F1; los tipos de F3 se llenan sin cambiar el contrato.

---

## Líneas para sumar fuera de §16

**«Gobierno», después de la línea de la 0.18.0 (y de la 0.19.0 si ya entró):**

- **0.20.0 (26 dic 2026): propuesta de Argos sobre la revisión de Iris (C1–C6), minor y aditiva; pendiente de acuerdo.** Directorio de clientes entre varios Argos (§16): `capacidades.directorio_clientes`, `GET /directorio/servidores`, `POST /directorio/buscar` y `POST /directorio/clientes/leer` con el permiso nuevo `directorio.buscar` (el token solo abre la ruta; deciden el usuario de Argos vinculado al `X-Iris-Actor` y su alcance de servidores y empresas), niveles `resultado`, `basica` y `servicios` sin saldos, documentos ni credenciales, zona y número de servicios en el resultado para distinguir homónimos (nunca la dirección exacta), `servidor_uid` estable por instalación (el que Iris guarda en la copia mínima del cliente asociado a un ticket), número de grupo efímero (la huella nunca sale de Argos), topes y auditoría en los dos lados.

**§1.1, al final de la lista de permisos:**

- **0.20.0 (§16):** `directorio.buscar` (nuevo; Argos lo suma a los tokens vigentes por migración). Solo abre la ruta: el permiso real y el alcance de servidores y empresas son los del usuario de Argos vinculado al `X-Iris-Actor`, con tope de nivel `servicios`. Vale para `GET /directorio/servidores`, `POST /directorio/buscar` y `POST /directorio/clientes/leer`. Nunca saldos, documentos ni credenciales.

**§4, al principio de la lista de versiones:**

- **0.20.0** (26 dic 2026; propuesta de Argos sobre la revisión de Iris, minor aditiva; §16): directorio de clientes entre varios Argos. Iris pregunta a su Argos (el directorio) y ese Argos pregunta a los otros servidores en paralelo (2 s por servidor), sin copiar datos. `GET /directorio/servidores` → `{ data[] { id, servidor_uid, nombre, propio, nivel_maximo, estado } }` (nivel efectivo y último estado conocido, sin consultar a los dueños; no deja auditoría). `POST /directorio/buscar { q, servidores?, limite }` → `{ data[], servidores[] { id, servidor_uid, nombre, propio, estado: ok | sin_respuesta | sin_acceso | incompatible | en_pausa, motivo, resultados, truncado }, completa }`; cada fila lleva `zona`, `municipio` (de la zona, o `null`), `servicios_total` y `servicios_total_cliente`, sin dirección. `POST /directorio/clientes/leer { servidor_uid | servidor_id, empresa_id, cliente_id, nivel: basica | servicios }`; `servidor_uid` es el UUID estable de cada instalación (sobrevive a reconectar; si un dueño responde con otro, `sin_acceso` / `uid_cambiado`) y el que Iris guarda; `servidor_id` vale solo para la sesión. Nivel `servicios` sin router. `X-Iris-Actor` obligatorio, sin `asistente_ia` ni `sistema`. Errores `actor_sin_vinculo`, `actor_inactivo`, `actor_sin_permiso`, `sin_alcance_directorio`, `fuera_de_alcance`, `nivel_no_permitido`, `cliente_no_encontrado`, `limite_busquedas` (429), `servidor_no_disponible` (503) y `capacidad_no_disponible`. Sin NIT/CUI en `q` ni en la respuesta; `grupo` efímero y `grupo_tipo` (`misma_ficha`; `misma_persona`, `misma_empresa` y `posible` desde la fase F3).
