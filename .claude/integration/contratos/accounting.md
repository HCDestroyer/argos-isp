# Contrato accounting: `aaa` → `sesiones:worker`

Lo expone A2 (los dos extremos son suyos). Interesa a A6 (compose) y a quien lea `network.sesiones` (A4, A5). Cambios: en `a2.md` y en la misma PR que el código.

## Cola

- BullMQ, cola **`aaa-accounting`**, prefijo `COLAS_PREFIJO` (por defecto `argosisp`), mismo Redis (`REDIS_HOST`, `REDIS_PORT`, base `REDIS_DB` de `aaa` = base 0 de la API).
- Productor: `services/aaa` (`POST /aaa/accounting`, `src/accounting.ts`). Responde 204 al encolar; 503 si no pudo (FreeRADIUS no contesta Accounting-Response y el NAS reintenta).
- Consumidor: `node ace sesiones:worker` en `apps/api` (`app/network/sesiones/cola.ts`), un proceso aparte en el compose.
- Opciones del job: `attempts: 8`, backoff exponencial desde 1 s, `removeOnComplete` 1 h / 10 000, `removeOnFail` 7 días. Nombre del job = `tipo`.

## Datos del job

```json
{
  "tipo": "Start",
  "nas_ip": "192.0.2.1",
  "acct_session_id": "81a00003",
  "user_ppp": "cliente-101",
  "ipv4": "10.10.1.10",
  "prefijo_enlace_v6": "2001:db8:101:1::/64",
  "prefijo_delegado_v6": null,
  "bytes_in": "0",
  "bytes_out": "0",
  "duracion_s": null,
  "causa_fin": null,
  "evento_en": "2026-10-15T20:00:00.000Z",
  "request_id": "rad-3f2a0c9e5b7d41a6b8c0e1f2a3b4c5d6",
  "nas_router_id": 1
}
```

| Campo | Origen RADIUS |
| --- | --- |
| `tipo` | `Acct-Status-Type`: `Start`, `Interim-Update`, `Stop`, `Accounting-On`, `Accounting-Off` (otros se descartan con 204) |
| `nas_ip` | `NAS-IP-Address` (o `NAS-IPv6-Address`) |
| `acct_session_id`, `user_ppp` | `Acct-Session-Id`, `User-Name`; `""` en Accounting-On/Off |
| `ipv4` | `Framed-IP-Address` (null si no es IPv4) |
| `prefijo_enlace_v6` | `Framed-IPv6-Prefix` |
| `prefijo_delegado_v6` | `Delegated-IPv6-Prefix` (RouterOS 7.24.5 no lo manda: el worker usa la asignación vigente en modo `radius_servicio`) |
| `bytes_in` / `bytes_out` | `Acct-Input-Octets` + `Acct-Input-Gigawords`·2³² / `Acct-Output-*`, texto decimal |
| `duracion_s` | `Acct-Session-Time` |
| `causa_fin` | `Acct-Terminate-Cause` (solo Stop) |
| `evento_en` | `Event-Timestamp`, o recepción en `aaa` − `Acct-Delay-Time` (ISO 8601 UTC) |
| `nas_router_id` | Opcional (25 dic 2026, RADIUS-9). Router del cliente RADIUS que aceptó el paquete: `X-Argos-Nas: %{client:shortname}` (`router-<id>` de `clients.d`; elegido por FreeRADIUS por la IP de origen y verificado con el secret). Ausente con los clientes fijos de `clients.conf` y en jobs anteriores. Si `nas_ip` es la de otro router (`nas_ip_ajena`), el worker ignora el paquete siempre (`efecto: ignorada`, sin sesión ni eventos; un Accounting-On/Off no cierra nada). Si el servicio del `user_ppp` es de otro router sin `permitir_otros_nas` (`nas_distinto`), depende de `RADIUS_NAS_MODO`: `rechazar` lo ignora; `registrar` (por defecto) lo procesa como siempre. El Start con `nas_distinto` o `nas_ip_ajena` y el Accounting-On/Off ignorado dejan una fila `tipo = radius` en `audit.red` con `respuesta.modo` y `respuesta.resultado` (`ignorado` o `registrado`) (`app/network/sesiones/nas.ts`) |
| `request_id` | Opcional (semana 3). `X-Request-Id` de FreeRADIUS o el derivado por `aaa` (`services/aaa/src/request_id.ts`): estable por NAS + `Acct-Session-Id`. El worker lo usa como `requestId` de las acciones (`audit.*`, outbox); si falta o no cumple `^[A-Za-z0-9._:-]{1,128}$`, usa `accounting-<job>-<intento>` |

## Job `nas_distinto` (25 dic 2026, RADIUS-9)

Misma cola, nombre de job `nas_distinto`. Lo encola `aaa` cuando el NAS no es el router del servicio: con `RADIUS_NAS_MODO=rechazar` después de responder Access-Reject; con `registrar` sin cambiar la respuesta (campo `modo`; un job sin él se trata como `rechazar`). `jobId` = `nas_distinto-<sha256(nas_router_id|user_ppp)[:24]>-<ventana de 10 min>`: un PPPoE que reintenta cada pocos segundos deja una fila por ventana. Datos: `tipo` (`nas_distinto`), `user_ppp`, `nas_ip` (o null), `nas_router_id`, `servicio_id` y `router_id` (los del registro de Redis, solo diagnóstico), `evento_en`, `request_id`. El worker (`RegistrarNasDistinto`, `sesiones.registrar_nas_distinto`) lo vuelve a comprobar contra Postgres y, si sigue siendo ajeno, escribe en `audit.red` una fila `tipo = radius`, `router_id` = el NAS, `servicio_id` = el servicio, `empresa_id` = la del servicio, `respuesta` `{ resultado: "Access-Reject" | "registrado", motivo: "nas_distinto", modo }`. Un worker anterior lo descarta (`tipo` desconocido, sin reintentos).

## Modo `RADIUS_NAS_MODO` (25 dic 2026)

La misma variable en `aaa` y en la API: `registrar` | `rechazar`. Sin ella, `registrar` (nunca corta a nadie). `instalar.sh` escribe `rechazar` en las instalaciones nuevas; `argosisp levantar`/`actualizar` escriben `registrar` si falta (instalaciones anteriores). `permitir_otros_nas` vale en los dos modos y `nas_ip_ajena` se ignora en los dos. Para decidir el paso a `rechazar`: `GET /api/v1/red/nas-distintos?dias=7` (permiso `routers.ver`, filtrado por empresa y alcance), servicios distintos con `nas_distinto` por router actual del servicio, con los NAS por los que entraron.
