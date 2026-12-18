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
  `NODO_SIN_COLA` (pruebas) son de entorno.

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

## Acciones, permisos y rutas

| Acción / lectura | Permiso | Ruta |
| --- | --- | --- |
| lectura | `nodo.ver` | `GET /integraciones/nodo` |
| `nodo.configurar` | `nodo.configurar` | `PUT /integraciones/nodo` |
| `nodo.probar` | `nodo.probar` | `POST /integraciones/nodo/probar` |
| lectura | `nodo.ver` | `GET /integraciones/nodo/envios?estado=&servicio_id=&plan_id=&cursor=&limit=` |
| `nodo.reintentar_envio` | `nodo.reintentar_envio` | `POST /integraciones/nodo/envios/:id/reintentar` |
| lectura | `nodo.ver` | `GET /integraciones/nodo/grupos-canales` |

## Eventos

- Emite `nodo.config_cambiada` (`empresa_id`, `accion`, `campos[]`, `activo`, `operativo`; nunca
  valores). No va a Iris.
- No consume eventos.
