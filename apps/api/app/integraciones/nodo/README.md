# integraciones/nodo · Conector con Nodo, la plataforma IPTV (A6, N-A1)

Argos manda a Nodo el abonado, su estado, sus credenciales de TV y los paquetes (planes de IPTV), y
valida las llamadas firmadas que Nodo le hace. Contrato: `.claude/integration/contratos/nodo-iptv.md`
(0.4.1, §3 y §4.1). Quién decide **cuándo** llamar es A1 (N-A2, N-A3, N-A6); las rutas `/iptv/*` que
llama Nodo son de A1 (N-A4); las pantallas, de A4 (N-A7).

## Reglas

- **Un conector por empresa** (regla 14): URL base, token de sistema, secreto con el que Argos firma
  (lo genera Nodo), secreto con el que Argos valida a Nodo (lo genera Argos y se muestra una vez) y
  encendido. Viene **apagado**; sin él no se encola nada y las rutas firmadas responden 503.
- **Varias empresas pueden compartir Nodo** (misma URL normalizada). El usuario de TV es único por
  Nodo: `empresasQueCompartenNodo(empresaId)` (en `configuracion.ts`) da el espacio donde A1 revisa que
  no esté ocupado.
- **Secretos cifrados** (`app/shared/cifrado.ts`), `***` en la API, la auditoría y el evento. La
  contraseña de TV va cifrada en la cola, solo se pone en claro al mandar y se quita de las respuestas
  de Nodo antes de guardarlas. Nunca en el log, la auditoría ni el outbox.
- **Sin caché en memoria**: cada llamada lee la fila de la base (nada que invalidar entre procesos).
- `NODO_PERMITIR_HTTP=true` permite `http://` (laboratorio). `NODO_PENDIENTES_CADA_MS` (30 s) y
  `NODO_SIN_COLA` (pruebas) y `NODO_CONCILIAR_HORA` (02:50) son de entorno.

## Cola de llamadas (`envios.ts`, `cola.ts`, `node ace nodo:worker`)

- Cada llamada que cambia algo es una fila de `integraciones.nodo_envios`, escrita **en la transacción
  de la acción de A1** (si se revierte, no sale nada). El worker se despierta al confirmar.
- `X-Webhook-Id` = `Idempotency-Key`, el mismo en cada reintento automático. Firma
  `X-Webhook-Signature: v1=<hex HMAC-SHA256 de "timestamp.cuerpo">`, Bearer con el token.
- **Orden** por `servicio:<id>` o `plan:<id>` dentro de la empresa: no sale una llamada mientras otra
  anterior de la misma clave esté pendiente. Advisory lock por clave: varias instancias del worker
  nunca trabajan la misma clave a la vez.
- **`version`** monótona por servicio y por plan en `integraciones.nodo_versiones`, en la misma
  transacción. El DELETE sube la del servicio pero no la manda (no lleva cuerpo).
- **Respuesta** (§3, 0.4.1): 2xx `enviado`; 408, 429 (respeta `Retry-After`, tope 12 h), 5xx o sin
  conexión → reintento a 1 min, 5 min, 30 min, 2 h y 12 h, después `fallido`; otro 4xx `rechazado` con
  el `code` de Nodo. Rechazadas y fallidas se reintentan a mano (`nodo.reintentar_envio`) con un
  `X-Webhook-Id` nuevo, el mismo cuerpo y la misma `version` (Nodo descarta lo viejo sin retroceder).
  Conector apagado al entregar: `descartado` (Nodo conserva el último estado; lo corrige la
  conciliación de §8).
- La tabla es la bitácora de las entregas: no se escribe `audit.acciones` por entrega.

## Cliente para A1 (`cliente.ts`)

Escrituras (reciben la `Transaccion` de la acción o `null`; devuelven `EnvioEncolado` o null si el
conector está apagado):

| Función | Llamada |
| --- | --- |
| `guardarAbonadoNodo(t, AbonadoNodo)` | `PUT /integracion/abonados/{servicio_id}` (credenciales opcionales: alta o restablecer) |
| `cambiarEstadoAbonadoNodo(t, { empresa_id, servicio_id, estado, aviso_mora })` | `POST …/estado` |
| `enviarCredencialesNodo(t, { empresa_id, servicio_id, usuario, contrasena })` | `POST …/credenciales` |
| `eliminarAbonadoNodo(t, { empresa_id, servicio_id })` | `DELETE /integracion/abonados/{servicio_id}` |
| `guardarPaqueteNodo(t, PaqueteNodo)` → `EnvioEncolado[]` | `PUT /integracion/paquetes/{plan_id}` (compartido: una vez por Nodo distinto) |

Lecturas síncronas (503 `nodo_no_configurado`, 502 `nodo_no_disponible`, 502 `nodo_rechazo`):
`leerGruposCanalesNodo(empresaId)` y `leerAbonadoNodo(empresaId, servicioId)` (null si Nodo responde 404).

Ayudas: `estadoAbonadoNodo(estadoArgos)` (tabla de §6), `validarCredencialesIptv` (422
`credenciales_invalidas` en `iptv.usuario` / `iptv.contrasena`), `versionActualNodo(tipo, id)`.

## Firma entrante (`firma_entrante.ts`)

La ruta declara `firmaNodo: true`: `montarRuta` pone el middleware `firmaNodo` después de `auth` y
`empresa` y antes de `autorizar` e idempotencia. Exige `X-Empresa-Id`, conector encendido con secreto
de entrada (503 `nodo_apagado`) y firma v1 válida sobre el cuerpo crudo a ±5 min (401 `firma_invalida`
o `timestamp_fuera_de_ventana`). También exporta `exigirFirmaNodo(ctx)`.

Repetición (INF-6, auditoría 2026-12): en un POST, PUT, PATCH o DELETE con `X-Webhook-Id`, el id hace de
`Idempotency-Key` si esta no viene (la reserva de `core.idempotency_keys` devuelve lo guardado sin volver a
ejecutar), y el contenido firmado queda en `integraciones.nodo_webhooks_recibidos` con su clave: la misma
firma con otra clave es 409 `firma_repetida`. Sin id, como antes. Una ruta firmada nueva con efecto debe
declarar `idempotente: true` para que el id tenga efecto.

## Acciones, permisos y rutas

| Acción / lectura | Permiso | Ruta |
| --- | --- | --- |
| lectura | `nodo.ver` | `GET /integraciones/nodo` |
| `nodo.configurar` | `nodo.configurar` | `PUT /integraciones/nodo` |
| `nodo.probar` | `nodo.probar` | `POST /integraciones/nodo/probar` |
| lectura | `nodo.ver` | `GET /integraciones/nodo/envios?estado=&servicio_id=&plan_id=&q=&cursor=&limit=` (`estado` acepta varios: `rechazado,fallido`; `q`: parte del código o nombre del servicio, del titular o del plan, los nombres de `nombres.ts`) |
| `nodo.reintentar_envio` | `nodo.reintentar_envio` | `POST /integraciones/nodo/envios/:id/reintentar` |
| lectura | `nodo.ver` | `GET /integraciones/nodo/grupos-canales` |
| `nodo.conciliar` | `nodo.conciliar` (admin y soporte) | `POST /integraciones/nodo/conciliar` (con `Idempotency-Key`) |
| lectura | `nodo.ver` o `nodo.conciliar` | `GET /integraciones/nodo/conciliaciones?cursor=&limit=` |

## Lo que pide el panel «Configuración de TV» (diseño aprobado el 18 dic)

- **Nombres (◆2, `nombres.ts`):** cada `EnvioNodo` y cada ejemplo de `ConciliacionNodo` traen
  `servicio_codigo`, `servicio_nombre`, `cliente_id`, `cliente_nombre` y `plan_nombre` (el del `plan_id`
  de la fila en un paquete; si no, el plan actual del servicio). Se leen al responder, en una consulta por
  página; un servicio eliminado («solo en Nodo») sale en null.
- **Varios estados (◆3):** `?estado=rechazado,fallido` («Por revisar») o repitiendo el parámetro.
- **Avance (◆5):** `total` (servicios a revisar) y `lotes_total` en la corrida, fijados al empezar a
  recorrer (migración `1797554982559_nodo_conciliaciones_total`); las corridas viejas, null.
- **Canales por grupo (◆6):** `GrupoCanalesNodo.canales` si Nodo los informa (`canales` numérico o
  lista, `canales_total`, `total_canales`; `cantidadCanales` de `cliente.ts`); null si no. El contrato
  aún no fija el campo (pregunta a Nodo en `a6.md`).

## Conciliación Argos → Nodo (§8; `conciliacion.ts`, `actions/conciliar_nodo.ts`)

- **Cuándo**: cada noche (`nodo.conciliar` en la cola `nodo`, a `NODO_CONCILIAR_HORA`, 02:50 de
  Guatemala) y con «Conciliar ahora». Locks **de sesión** (`pg_try_advisory_lock(4115, hashtext(…))`
  en una conexión propia, no en la de las transacciones): uno de toda la vuelta del cron (con varias
  instancias corre una sola y las demás quedan `omitido`) y uno por empresa (`empresa:<id>`): «Conciliar
  ahora» con otra corrida en curso responde `409 conciliacion_en_curso`. Conector apagado: el cron la
  salta y «Conciliar ahora» responde `503 nodo_no_configurado`.
- **Por lotes** (`conciliarEmpresaNodo`, `NODO_CONCILIAR_LOTE`, 100): la corrida se crea `en_curso`;
  por lote, las lecturas a Nodo van **fuera de toda transacción** (8 a la vez, 10 s cada una) y después
  la acción `ConciliarNodo` abre una transacción corta que compara, encola y suma sus contadores a la
  corrida. Al final queda `completa` o `con_fallos`; si algo se corta, `interrumpida` con su `error` y
  los lotes ya hechos.
- **Qué recorre**: los servicios de la empresa con plan con IPTV no retirados y los que tienen
  credenciales de TV (`core.servicios_iptv`, aunque estén retirados o su plan ya no tenga IPTV: Nodo
  debe tenerlos en `baja`).
- **Por servicio**: sin credenciales (IPTV de antes de N-A2) → `sincronizarNodoServicio` de A1 las
  genera y encola el alta (`creados`); con una llamada pendiente → no se lee (`en_cola`); si no, lee
  `GET /integracion/abonados/{servicio_id}` (8 a la vez) y lo compara con `calcularAbonado` de A1
  (`estado`, `aviso_mora`, `plan_id`, `nombre`, `contacto`, `zona`; solo los que Nodo devuelve). Si
  difiere, `olvidarUltimoEnvioNodo` de A1 (`datos`, `estado` o `credenciales`) y
  `sincronizarNodoServicio` encolan el `PUT` completo o el `POST …/estado` con `version` nueva
  (`reenviados`). 404 → alta otra vez con credenciales, salvo contraseña puesta en Nodo
  (`contrasena_en_nodo`, sin reenviar); con `baja` esperada un 404 es lo correcto. Lectura fallida →
  `fallidos` (estado `con_fallos`).
- **Solo en Nodo**: servicios eliminados en Argos (llegaron a Nodo y ya no existen) que Nodo aún
  tiene: se cuentan y no se tocan. Los abonados propios de Nodo no entran y nunca se borra nada.
- **Bitácora**: `integraciones.nodo_conciliaciones`, una fila por corrida y empresa con sus contadores
  y hasta 20 ejemplos (`servicio_id`, `resultado`, `diferencias[]`, `detalle`). Cada lote solo deja
  fila en `audit.acciones` si reenvió algo o falló (la entrada auditada no lleva lo leído en Nodo) (como `routeros.reconciliar`); cada llamada
  reenviada queda en la cola con su `request_id`.

## Eventos

- Emite `nodo.config_cambiada` (`empresa_id`, `accion`, `campos[]`, `activo`, `operativo`; nunca
  valores). No va a Iris.
- No consume eventos. La conciliación emite, por la sincronización de A1, `servicio.config_cambiada`
  (`credenciales_iptv`) cuando crea las credenciales de un servicio viejo.
