# @argosisp/coa

coa-dispatcher. Lee el bus de eventos y, cuando cambia el estado o la configuración de un servicio, manda CoA-Request o Disconnect-Request (RFC 5176) a cada sesión abierta del servicio, a la `nas_ip` **actual** del router de la sesión (`network.sesiones.router_id`; UDP 3799, `/radius incoming` del MikroTik) y con su secret; solo una sesión sin router va a su propia `nas_ip`. Así, una sesión abierta antes de que el router se registrara por el túnel WireGuard recibe el CoA por la IP del túnel (`contratos/conexion-routers.md` §6.4). Registra cada envío y su respuesta en `audit.red`. Dueño: A2 (`.claude/agents/a2-radius.md`).

## Eventos

| Consume (grupo `coa` sobre `argos:eventos`) | Emite (por `audit.outbox`)                                                                          |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `servicio.estado_cambiado`                  | `coa.fallido` `{servicio_id, nas_ip, tipo: coa\|disconnect, error}` cuando una sesión no recibe ACK |
| `servicio.config_cambiada`                  |                                                                                                     |
| `sesion.desconexion_solicitada`             | (mismo `coa.fallido`; `servicio_id` null si la sesión no tiene servicio)                            |
| `portal.config_cambiada`                    | — (relee el modo de suspensión; ver abajo)                                                          |

Consumo según `.claude/integration/contratos/eventos.md`: `XREADGROUP` + `XACK`; si el proceso cae relee sus pendientes al arrancar; lo que lleva 60 s sin confirmar se reclama con `XAUTOCLAIM`. Un evento que falla por Postgres no se confirma y se reintenta; los siguientes del mismo servicio esperan detrás de él. Un payload ilegible o fuera del catálogo se confirma y se descarta.

## Qué manda en cada caso

Decisión del PM, probada en RouterOS 7.24.5 (`infra/mikrotik/README.md`). Código en `src/decision.ts`.

| Cambio                                                     | Paquete    | Atributos además de `User-Name` y `Acct-Session-Id` de la sesión                                                                                   |
| ---------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activo` o `limitado` → `suspendido`                       | CoA        | `Mikrotik-Rate-Limit = 2M/2M`, `Mikrotik-Address-List = suspendidos`, `Filter-Id = argos-corte.in`                                                 |
| `activo` → `limitado`                                      | CoA        | `Mikrotik-Rate-Limit` = velocidad limitada del plan                                                                                                |
| `limitado` → `activo`                                      | CoA        | `Mikrotik-Rate-Limit` del plan (o `rate_limit_override` del router)                                                                                |
| `suspendido` → `activo` o `limitado` (reactivar)           | Disconnect | — (un CoA deja el IPv6 cortado; al reconectar `aaa` entrega el perfil normal)                                                                      |
| → `retirado`                                               | Disconnect | — (al reconectar `aaa` lo rechaza)                                                                                                                 |
| `pendiente_instalacion` → `activo` (`motivo: instalacion`) | Disconnect | — (`aaa` rechazaba al pendiente: normalmente no hay sesión y no se envía nada; si quedó una del RADIUS anterior, reconecta con el perfil del plan) |
| config con `ips`, `prefijo_v6` o `router`                  | Disconnect | — (al reconectar trae la IP, el prefijo o el NAS nuevos)                                                                                           |
| config con `credenciales` (cambió `user_ppp` o `pass_ppp`) | Disconnect | — (sesiones del servicio por `servicio_id`, solo las abiertas antes del evento: reconecta con las credenciales nuevas)                             |
| config con `router` y `motivo: union_routers`              | nada       | — (`routers.unir`: el mismo MikroTik con dos registros; la sesión sigue y A1 reatribuye su accounting)                                             |
| config solo con `plan`                                     | CoA        | `Mikrotik-Rate-Limit` del estado actual; nada si está suspendido (se aplica al reactivar)                                                          |
| config con `plan`, reuso > 1 en `simple`                   | Disconnect | — (el perfil `plan-<id>` con la cola padre solo se asigna al conectar)                                                                             |
| velocidad o plan con el router en `arbol_pcq`              | —          | nada: sin cola por sesión, el dispatcher de RouterOS mueve sus direcciones entre las listas del plan                                               |
| `sesion.desconexion_solicitada` (panel o API)              | Disconnect | — a esa sesión, solo si sigue abierta (`network.sesiones.fin IS NULL`); `razon` = `manual: <motivo>`                                               |

- La velocidad del suspendido es `2M/2M` por defecto (`COA_SUSPENDIDO_RATE_LIMIT`; vacía = defecto): el corte lo hace el firewall, y con `256k/256k` la página de corte tardaba casi 2 minutos en cargar.
- Con el modo de suspensión `desconectar` (por defecto) toda suspensión va por Disconnect; la fila `→ suspendido` de la tabla aplica con el modo `coa` (ver «Modo de suspensión»).
- Con el modo `coa`, suspender una sesión con IPv6 depende de `COA_SUSPENDER_CON_IPV6`: `coa` manda el CoA de la tabla; `disconnect` (por defecto desde v1.9.1) manda Disconnect-Request a las sesiones con /64 o /56 para que reconecten con el perfil `suspendido` (address-list IPv6 y redirect a `/corte`, ver `infra/mikrotik/README.md`, "Corte IPv6 hacia `/corte`"). Las sesiones solo IPv4 van siempre por CoA.
- `coa` no decide estados: un `servicio.estado_cambiado` cuyo `a` ya no es el estado actual del servicio se ignora (llegó tarde; otro evento describe el estado vigente).
- Sin sesión abierta en `network.sesiones` no manda nada (el próximo login ya sale de `aaa` con el perfil correcto).
- Velocidades: la cadena completa de `Mikrotik-Rate-Limit` que calcula A1 con `apps/api/app/network/velocidad.ts` (`plan.rate_limit` en activo, `plan.rate_limit_limitado` en limitado), la misma que entrega `aaa`. Sale de Redis `aaa:user:<user_ppp>` y, si falta, no es de este servicio o no trae las cadenas, de `GET ${API_INTERNAL_URL}internal/aaa/servicio?user_ppp=` con `AAA_INTERNAL_TOKEN` (`src/registro.ts`; reintentos `COA_API_REINTENTOS` ante red, timeout o 5xx). `coa` nunca arma `subida/bajada` por su cuenta: si ninguna fuente responde, no envía nada, deja `resultado = sin_rate_limit` en `audit.red` y emite `coa.fallido`.

### Modo de suspensión (configurable desde el panel)

Pedido del PM (6 nov), `contratos/control-velocidad.md` §10.7. Si suspender va por **Disconnect** a toda sesión (`desconectar`, recomendado) o por el CoA de la tabla (`coa`) ya no sale de `COA_SUSPENDER` sino de «Configuración → Portal de corte» (A5). Código en `src/modo_suspension.ts`.

- Al arrancar: `GET ${API_INTERNAL_URL}internal/corte/configuracion` con el mismo Bearer (`AAA_INTERNAL_TOKEN` o `INTERNAL_TOKEN`), timeout y reintentos que el registro (`COA_API_*`). `modo_suspension: desconectar` → `disconnect`, `coa` → `coa`. La línea `coa escuchando` muestra `modo_suspension` y su `modo_suspension_origen` (`api` o `entorno`).
- Si la API no responde al arrancar: `COA_SUSPENDER` del entorno es el respaldo y se reintenta en segundo plano (5 s, 10 s… hasta 60 s) hasta leerla. Sin `API_INTERNAL_URL` solo vale el entorno.
- `portal.config_cambiada` con `modo_suspension` en `campos` (o sin `campos`): relee el endpoint y reemplaza el valor en memoria. El payload nunca trae el valor; releer siempre da el vigente, así que un evento repetido no cambia nada. Con solo `portal_v4`, `portal_v6`, `portal_puerto` o `url_corte` no pide nada. Si la API falla al releer, conserva el último valor, lo deja en el log (`error`) y confirma el evento.
- Aplica desde la siguiente suspensión: cambiar el modo no toca sesiones ya suspendidas.
- `COA_SUSPENDER_CON_IPV6` sigue en el entorno (solo cuenta con el modo `coa`).

### Sincronizar plan y estrategia por capas (semana 4)

- `sesion.velocidad_solicitada` (`planes.sincronizar`, cambio de estrategia): **CoA-Request** (nunca Disconnect) con `Mikrotik-Rate-Limit` = `rate_limit` del evento, si la sesión sigue abierta y el servicio sigue en `estado` (si no, nada: ese cambio trae su propio CoA). Envío y respuesta en `audit.red` (`comando.evento` = el nombre), `coa.fallido` sin ACK.
- Con `velocidad` en el registro (`contratos/control-velocidad.md` §7): `pcq_plan` y `arbol_pcq` no reciben CoA de velocidad; un cambio de plan con `Mikrotik-Group = plan-<id>` (padre, tipo de cola o `perfil_ppp`) va por Disconnect. Sin `velocidad`, lo de arriba (`control_velocidad` y `reuso`).

## Envío, reintentos y auditoría

### Router caído (pedido de A1 al mover puntos de acceso entre routers)

- Un envío sin respuesta se reintenta `COA_REINTENTOS` veces (3) con backoff `COA_ESPERA_MS` · 2ⁿ, cada espera con tope `COA_ESPERA_MAX_MS` (4 s). Al agotarlos, **un** `coa.fallido` (el de esa sesión y evento) y la fila final en `audit.red`.
- Desde ahí, durante `COA_NAS_CAIDO_MS` (5 min; 0 = sin ventana) `coa` no le vuelve a enviar a ese router: cada sesión de otro evento deja una fila final `respuesta.resultado = nas_caido` (`intento: 0`, `desde` = el último intento sin respuesta), sin paquete y sin otro `coa.fallido` (la alerta de `notify` ya está abierta por `coa:<nas_ip>`). Pasada la ventana, el siguiente evento vuelve a probar una vez con sus reintentos. Se calcula de `audit.red` (último envío real del router: `ack`, `nak`, `timeout` o `error`), así que vale con varias copias de `coa`. Un NAK no abre la ventana: el router respondió.
- Si el router da señales (`network.routers_contacto.ultimo_contacto`, por accounting o sondeo, posterior a ese intento), la ventana se cierra y se envía normal.
- **Limpieza al volver** (API, `sesiones.reintentar_coa`, `app/network/sesiones/actions/reintentar_coa_pendiente.ts`): las sesiones abiertas cuyo último CoA o Disconnect quedó en `timeout`, `error` o `nas_caido` reciben **un** `sesion.desconexion_solicitada` (`motivo: coa_pendiente`); al reconectar `aaa` entrega el estado vigente. Lo pide `routeros.reconciliar` cuando lee el router por su API (cualquier motivo, `recuperado` incluido) y el cron `recuperar` para los routers que volvieron a dar señales. Una vez por sesión: si ese Disconnect tampoco tiene respuesta, queda su `coa.fallido` y no se insiste.
- Un evento cuyo procesamiento lanza (Postgres caído) sigue sin confirmarse y se reintenta como antes: no es el router.

- Todo paquete lleva `Message-Authenticator`. Las firmas (Request Authenticator y Message-Authenticator) se calculan en `src/firma.ts` como FreeRADIUS: el paquete `radius` 1.1.4 codifica los atributos pero firma mal las peticiones con Message-Authenticator (ni él mismo las acepta). `test/nas.test.ts` valida `firma.ts` contra `radclient` de FreeRADIUS 3.2 en Docker.
- Respuesta verificada con el secret (Response Authenticator y Message-Authenticator); las que no cuadran se ignoran.
- Timeout por envío `COA_TIMEOUT_MS` (2 s). Ante timeout o error de red, hasta `COA_REINTENTOS` (3) reintentos con backoff 0,5 s · 1 s · 2 s. Un NAK es respuesta definitiva y no se reintenta.
- `audit.red`: una fila por intento. `comando` = `{evento_id, evento, razon, sesion_id, nas_ip, puerto, atributos, intento}`; `respuesta` = `{resultado: ack|nak|timeout|error|sin_secret, codigo, atributos (p. ej. Error-Cause), error, rtt_ms, final}`; `ok` = ACK.
- Sin ACK al final (NAK, reintentos agotados, router sin secret) → `coa.fallido` en `audit.outbox` en la misma transacción que la última fila de `audit.red`.
- Idempotente por `id` del evento: si una sesión ya tiene una fila final para ese evento no se vuelve a enviar (un evento duplicado no desconecta dos veces).

## RouterOS (servicios sin PPPoE)

El cliente REST de RouterOS 7 y el dispatcher de servicios WISP (`ip_estatica`, `dhcp_fija`) viven en `apps/api/app/network/routeros` (semana 2): necesitan la función de velocidad compartida (`#network/velocidad`), las acciones de dominio y el outbox (`routeros.fallido`), que están en la API. `coa` sigue siendo solo RADIUS (CoA/Disconnect). Ver `apps/api/app/network/routeros/README.md`.

El log enmascara como `***` toda clave con `secret`, `password`, `token`, `authorization` o `clave`
(`src/log.ts`), aunque alguien la pase por error; el identificador RADIUS sale de `crypto.randomInt`.
Auditoría: `docs/seguridad/auditoria-2026-12/radius.md`.

## Observabilidad (semana 2, tarea 5)

`GET /metrics` (texto Prometheus 0.0.4; `METRICS_TOKEN` igual que `aaa`):

| Métrica                           | Tipo                   | Etiquetas                                                                                                                |
| --------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `argosisp_coa_envios_total`       | counter                | `tipo` (`coa`, `disconnect`), `resultado` (`ack`, `nak`, `timeout`, `error`, `sin_secret`, `nas_caido`); uno por intento |
| `argosisp_coa_rtt_segundos`       | histogram (0,01 a 2 s) | `tipo` (envíos con respuesta)                                                                                            |
| `argosisp_coa_eventos_pendientes` | gauge                  | eventos del grupo `coa` entregados y sin confirmar (`XPENDING`)                                                          |
| `argosisp_coa_consumidor_activo`  | gauge                  | —                                                                                                                        |

Las líneas de log del dispatcher llevan `evento_id` y `request_id` (el de la acción que emitió el evento). Las métricas del dispatcher WISP (RouterOS) están en `/metrics` de la API (`apps/api/app/network/routeros/metricas.ts`).

## Comandos

```
pnpm --filter @argosisp/coa dev
pnpm --filter @argosisp/coa test     # Redis local (base 2, stream propio); Docker opcional para radclient
docker build -f services/coa/Dockerfile .   # contexto = raíz del repo
```

Variables en `.env.example`. La prueba de punta a punta (`CambiarEstadoServicio` → evento → CoA/Disconnect contra un NAS simulado, con Postgres real) está en `apps/api/tests/network/coa.spec.ts`.

## Dependencias

| Paquete          | Motivo                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------- |
| `radius` 1.1.4   | Codificar y decodificar paquetes RADIUS (lo pide el stack de `CLAUDE.md`)              |
| `ioredis` 5.11.1 | Consumidor de Redis Streams; misma versión que `services/aaa`                          |
| `pg` 8.23.1      | Lee sesiones, servicio y router; escribe `audit.red` y `audit.outbox`. Igual que `aaa` |
