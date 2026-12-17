# Contrato: tipos de servicio (internet, cable, IPTV y mixto)

Lote L0 del plan v3 (`plan-servicios-suscripciones-recordatorios.md`, §2.1, §2.2 y §3.1). Respuestas del PM del 25 y 26 nov 2026 (plan §6). Es la fuente de verdad para los lotes T1 a T6. Cambios a este contrato: en la misma PR que el código que lo cumple (regla 12 de `CLAUDE.md`).

Dueños: A1 (modelo y alta), A2 (red sin router), A3 (facturación y estado), A6 (corte por SmartOLT o el ACS y aviso a Iris), A4 y A5 (pantallas). El contrato con Iris (bloques A y B) está en `iris.md` 0.15.0, propuesta aceptada por Iris con ajustes y pendiente de la PR espejo (la versión vigente sigue en 0.14.3).

## 1. Tipos

| Tipo | Qué es | Router, IP y RADIUS | Velocidad | Estado `limitado` | Cómo se corta |
| --- | --- | --- | --- | --- | --- |
| `internet` (por defecto) | Datos por PPPoE, IP estática o DHCP fija | Sí | Sí | Sí | Red (`aaa`, `coa`, `routeros`), como hoy |
| `cable` | CATV por fibra, siempre con ONU. No existe TV por coaxial | No | No | No | SmartOLT `disable_catv` / `enable_catv` (§5); si no, el ACS por TR-069 (§5 bis). Respaldo: aviso a Iris (§6) |
| `iptv` | Servicio de datos con router y plan propios (decisión del PM, P-N10). Va sobre IP | Sí | Sí, la del perfil de IPTV | **Nunca** se limita: pasa directo de `activo` a `suspendido` | Red, igual que internet. No hay código nuevo de corte |
| `mixto` | Combinación de dos o tres componentes: `internet`, `cable`, `iptv` | Sí (siempre tiene internet o IPTV) | Sí | Solo si incluye `internet` | Cada componente por su vía: lo que va sobre IP por red, el cable por SmartOLT |

- Las capacidades viven en un solo archivo de código, `apps/api/app/core/tipos_servicio.ts` (nuevo), que es la única fuente para validadores, facturación, corte y pantallas. Nadie compara `tipo_servicio === 'cable'` fuera de ese módulo: pregunta por la capacidad (`requiereRouter`, `admiteLimitado`, `componentes`, `corteSmartolt`).
- **Mixto con deuda: se corta todo** (decisión del PM, 25 nov). Al pasar a `suspendido`, lo que va sobre IP se corta por red y el cable por SmartOLT. En `limitado` no se toca el CATV: respeta la restricción de SmartOLT de no deshabilitar la misma ONU varias veces por semana.
- **Qué tiene router y velocidad (A1 de Iris).** Un servicio tiene router y velocidad si sus `componentes` incluyen `internet` o `iptv`. Iris trata un tipo que no conoce como `internet`, salvo con `router_id` null: ahí no tiene router.
- Telefonía (VoIP) no entra en esta ronda (P-N6 sigue abierta, recomendado: no). SmartOLT tiene `enable_onu_voip_port` y `disable_onu_voip_port`; se sumarían después como un tipo más con el mismo patrón del cable.

## 2. Modelo de datos

- `network.planes.tipo_servicio` y `core.servicios.tipo_servicio`: `internet` (por defecto), `cable`, `iptv`, `mixto`. Un trigger exige que el del servicio coincida con el del plan. `planes.tipo` (`residencial`, `empresarial`, `dedicado`) es comercial y no cambia.
- `network.planes.componentes text[]`: en los tipos simples es el mismo tipo; en `mixto`, dos o tres de `internet`, `cable`, `iptv`. `core.servicios` no la duplica: se lee del plan.
- `network.planes.precio_cable` y `precio_iptv` (`numeric(14,2)` nulos): solo en `mixto`, para desglosar la factura. La línea de internet es el precio del plan menos esas dos. En un mixto sin internet (cable + IPTV), `precio_iptv` es el resto. La suma de las líneas es siempre el precio del plan.
- `network.planes.bajada_kbps` y `subida_kbps` anulables solo en `cable`: en un plan de cable pueden ser null (A2 de Iris).
- `core.servicios.router_id` anulable, con CHECK: obligatorio en todo tipo salvo `cable`.
- `core.servicios.puntos smallint NULL` (televisores o decodificadores; informativo).
- Migración: todo lo existente queda `internet` con `componentes = {internet}`. Ninguna prueba ni pantalla actual cambia.
- Validaciones (422): tipo distinto al del plan; plan `mixto` con menos de dos componentes; `precio_cable + precio_iptv` mayor o igual al precio habiendo internet; velocidad nula en un plan que no sea `cable`; router en un `cable` no se exige y, si llega, se ignora con aviso (el cable no usa router); router ausente en cualquier otro tipo.

## 3. Alta y ciclo de vida

- **Cable:** se da de alta sin router, IP ni PPPoE. Sin clave AAA y sin filas en `audit.red`. `pendiente_instalacion` y `activar-instalacion` funcionan igual, sin IPAM. La ONU la registra la instalación por el flujo de equipos que ya existe (`integraciones.equipos_servicio` con `smartolt_external_id`). **El alta no se bloquea** si aún no tiene ONU: la ficha lo advierte.
- **IPTV y mixto:** se dan de alta como un internet (router, IP, usuario PPP, velocidad).
- **ACL:** un usuario con alcance por router no ve servicios de cable (no tienen router). Por zona y por empresa sí. Se documenta en `core/README.md`.
- **Consumidores de red:** `coa` y `routeros` ignoran `servicio.estado_cambiado` de un cable sin fallar y sin emitir `coa.fallido`.
- **Eventos con el tipo:** `servicio.creado` suma `tipo_servicio` y `componentes[]` (`router_id` puede ser null). `servicio.config_cambiada` admite `tipo_servicio` en `campos[]`. `catalogo.cambiado` de plan admite `tipo_servicio` y `componentes` en `campos[]`. **Si cambia el tipo de un plan o de un servicio, cada servicio afectado emite `servicio.config_cambiada` con `tipo_servicio` en `campos[]`** (A5 de Iris): `catalogo.cambiado` solo no alcanza. Todo aditivo; el detalle está en `eventos.md`.
- **Lecturas y rutas con Iris (A3, A6 de Iris).** `GET /planes` suma el filtro `tipo_servicio` (`GET /planes?tipo_servicio=cable` lista los planes de cable). `GET /servicios` (lista, ficha y relectura de la primera sincronización) trae siempre `tipo_servicio` y `componentes[]`. Con un servicio de cable, `POST /servicios/:id/reservar-ip`, `POST /servicios/:id/aprovisionar`, `GET /planes?router_id=` y `POST /servicios/:id/cambiar-plan` responden `422 tipo_sin_router` y no hacen ningún cambio. La factibilidad de un cable en Iris es `indeterminado` con motivo `tipo_sin_router` hasta que Argos exponga la planta CATV.

## 4. Facturación y estado (T4)

- Misma plantilla de facturación y mismo IVA. El concepto de la línea sale del tipo: «Servicio de internet …», «Servicio de cable …», «Servicio de IPTV …». El mixto emite **una línea por componente**.
- Cuentas de ingreso: internet `4.1.01` (sin cambios). Cable e IPTV necesitan **cuentas nuevas**: `4.1.05` y `4.1.06` ya son de lealtad en la localización de Guatemala. Las confirma el contador (P-N14); **T4 no se fusiona sin ellas**. El paquete fiscal sube de versión al agregarlas y instalarlo dos veces no agrega nada.
- Prorrateo y descuentos de lealtad van proporcionales a cada línea; la suma de las líneas es el precio del plan. Una factura de internet queda idéntica a la actual (regresión byte a byte de líneas y asiento).
- **`evaluarEstadoServicio` sigue siendo la única que decide el estado.** Lee las capacidades del tipo: en `cable` e `iptv` no existe `limitado` y `facturas_para_limitar` se ignora; al llegar a `facturas_para_cortar` pasan a `suspendido`.
- FEL y libro: sin cambios de mecanismo, solo descripción y cuenta por línea. Cualquier tratamiento fiscal distinto para la TV lo confirma el contador.
- Los avisos de un cable o un IPTV no mencionan plan de velocidad (T6).

## 5. Corte del cable por SmartOLT (T3b, A6)

API de SmartOLT (especificación oficial OpenAPI «SmartOLT API 1.0», <https://www.smartolt.com/openapi.json>, leída el 25 nov 2026):

| Operación | Endpoint | Notas |
| --- | --- | --- |
| Cortar CATV | `POST /api/onu/disable_catv/{onu_external_id}` | 200 `{ status: true, response: "CATV disabled" }`. 400 si no hay ONU, si «CATV not supported by ONU-Type» o si la OLT no pudo. No usar para deshabilitar repetidamente la misma ONU varias veces por semana |
| Reconectar CATV | `POST /api/onu/enable_catv/{onu_external_id}` | 200 `"CATV enabled"`; mismos 400 |
| Asíncrono | cuerpo `async=1` | Responde `"queued": true`: aceptado, no ejecutado. El resultado se lee con `check_bulk_task_status`. 409 `onu_busy` si otra petición cambia la ONU a la vez |
| Por lotes | `bulk_disable_catv` y `bulk_enable_catv` (`onus_external_ids` separados por coma) | Máximo 50 ids, o 10 000 con `async=1`. 400 si ya hay otra llamada al mismo método en curso |
| Estado | `GET /api/onu/get_onus_catv_statuses` | `catv_status`: `Enabled`, `Disabled` o `CATV not supported by ONU-Type` |

Los nombres `disable_onu_catv` / `enable_onu_catv` **no existen**. Límites por cuenta (`equipos-olt-acs.md` §2): 1 000 llamadas por hora y 15 por segundo.

### 5.1 Datos (sobre el modelo de `equipos-olt-acs.md`, ya en `main`; migración `1797547874105_create_catv_ordenes_table`)

- `integraciones.catv_ordenes`: `empresa_id`, `servicio_id`, `via` (`smartolt` | `acs`, §5 bis), `smartolt_instancia_id` y `onu_external_id` (SmartOLT) o `acs_device_id` y `acs_modelo_id` (ACS), `accion` (`cortar` | `reconectar`), `estado` (`pendiente`, `en_curso`, `aplicado`, `fallido`, `cancelada`, `derivada`), `origen` (`estado_cambiado`, `reintento`, `cambio_via`), `origen_outbox_id` (único: idempotencia), `intentos`, `error`, `tarea_smartolt` (`sincrona`, `async`, `lote`), `proximo_intento_en`, `enviado_en`, `aplicado_en`, `corte_manual_id` (la solicitud de respaldo que generó), `version`. Una abierta (`pendiente` o `en_curso`) por servicio y acción (índice único parcial).
- `integraciones.equipos_servicio.catv_estado` (`habilitado` | `deshabilitado` | `no_soportado` | null) y `catv_estado_en`: lo último que confirmó SmartOLT o el ACS. Un disparador lo borra cuando cambia el equipo del servicio (`smartolt_external_id`, `smartolt_instancia_id` o `acs_device_id`), sin TTL.
- **CATV gestionable por SmartOLT** = el servicio tiene `smartolt_external_id`, su instancia está operativa (activa y probada) y `catv_estado` no es `no_soportado`.
- Estados de la orden: `en_curso` = SmartOLT la aceptó (`queued`, lote o `409 onu_busy`) y falta confirmarla; `derivada` = no se puede por esa vía (no soportado, instancia o ACS no operativos, modelo sin ruta) y pasó a la siguiente vía o al respaldo; `fallido` = intentos agotados (4) o rechazo definitivo (ONU no encontrada, el equipo rechazó el parámetro): también pide el respaldo.

### 5.2 Flujo

1. Un consumidor de `servicio.estado_cambiado` (grupo `catv` en `equipos:worker`, `ConsumidorCatv`) llama a `catv.seguir_servicio`, idempotente por id de outbox, que crea la orden si el servicio tiene el componente `cable`. Internet e IPTV nunca llaman a SmartOLT. `suspendido` → cortar; `activo` o `limitado` → reconectar **solo si Argos lo cortó** (`catv_estado = deshabilitado` o la última orden aplicada fue un corte). Paso de `activo` a `limitado`: cero llamadas.
2. El worker (`procesarCatv` en la cola `equipos`, job `catv` y el cron de 30 s) toma un advisory lock y, dentro, las órdenes con `FOR UPDATE SKIP LOCKED` (`catv.procesar_ordenes`): dos copias nunca mandan la misma orden. Una orden de un servicio espera a la anterior abierta del mismo servicio.
3. Una orden suelta: `disable_catv` / `enable_catv` en el acto. `queued: true` o 409 `onu_busy`: no se da por hecho (`en_curso`); se confirma cada 30 s con `check_bulk_task_status` y, si la última tarea de la ONU no es la del CATV, con `get_onus_catv_statuses`. Sin confirmación en 30 min cuenta un intento fallido.
4. 429: espera lo que pide SmartOLT (`retry_after`) **sin contar el intento**; la cuenta queda frenada para todas las copias (presupuesto de `equipos-olt-acs.md` §10.7). 400 «another API call to the same method is already in progress»: espera 30 s sin contar.
5. 400 «CATV not supported» (suelta, en el lote o en la tarea): `catv_estado = no_soportado`, orden `derivada`, `catv.fallido` y la vía siguiente de §5 bis (el ACS si el modelo tiene su ruta; si no, la solicitud de respaldo a Iris con `catv_no_soportado`).
6. Reintentos (1, 2 y 4 min) agotados o rechazo definitivo: orden `fallido`, `catv.fallido` y respaldo `smartolt_fallo` (o `acs_fallo`). Instancia no operativa al salir: `derivada` y la vía siguiente o el respaldo.
7. **Corridas masivas:** el worker agrupa por instancia y acción; dos o más órdenes van en `bulk_disable_catv` / `bulk_enable_catv` con `async=1` (lotes de 1 000) para no agotar las 1 000 llamadas por hora; cada ONU queda `en_curso` (o `no_soportado` si el lote lo dice) y se confirma igual que en el punto 3.
8. **Reactivación:** viaja por evento, nunca espera al cron. Una orden de corte aún `pendiente` se cancela (nunca hubo corte); una `en_curso` se respeta y la reconexión sale cuando se confirma. Una aplicada genera la reconexión. Lo mismo con la solicitud a Iris (`servicio.corte_manual_cancelado`). Si un corte o una reconexión se hace a distancia después de pedirlo a Iris (p. ej. tras «Reintentar»), la solicitud abierta de esa acción se cancela.
9. El token de SmartOLT y la clave del ACS nunca aparecen en auditoría, eventos ni respuestas. Cada llamada queda en `audit.red`; cada cambio de orden en `audit.cambios` (`catv_orden`); el cambio de `catv_estado` en `audit.cambios` (`equipo_servicio`).

### 5.3 Eventos, permisos y endpoints

- Eventos: `catv.estado_cambiado` y `catv.fallido` (payloads en `eventos.md`; los dos suman `via`). No van a Iris.
- Permisos: `servicios.ver_equipo` para ver el estado; `catv.reintentar` (admin, soporte) para reintentar una orden `fallido` o `derivada`.
- Endpoints (solo el panel; el token de Iris recibe `403 solo_panel`):
  - `GET /servicios/:id/catv` → `CatvServicio { servicio_id, cable, estado, estado_en, via (smartolt | acs | respaldo | null), causa_respaldo, modelo, modelo_con_ruta_acs, ultima_orden: OrdenCatv | null, respaldo: CorteManual | null, puede_reintentar }`. Solo lee Argos.
  - `POST /servicios/:id/catv/reintentar` (`Idempotency-Key`) → la misma vista con la orden nueva. Errores: `422 servicio_sin_cable`, `409 catv_orden_en_curso`, `409 catv_sin_fallo`, `409 catv_sin_accion`, `409 catv_sin_via` (`extensions.causa`).

## 5 bis. Corte del cable por el ACS (TR-069, T3c, A6)

Recordatorio del PM (17 dic 2026): en FTTH el corte del CATV puede hacerlo SmartOLT **o el sistema de gestión GenieACS**. Para una ONU que no está en SmartOLT (o cuya instancia no está operativa, o cuyo tipo no soporta CATV por SmartOLT) pero sí está en el ACS de la empresa.

**El parámetro que apaga el RF de CATV depende del fabricante** (no hay una ruta estándar de Broadband Forum para eso). Por eso:

- Vive en un catálogo por empresa y modelo, `integraciones.acs_modelos_catv` (`empresa_id`, `modelo`, `ruta`, `valor_encendido`, `valor_apagado`, `tipo_valor` = `xsd:boolean` | `xsd:unsignedInt` | `xsd:int` | `xsd:string`, `nota`, la última prueba y `version`), único por empresa y modelo sin mayúsculas. El modelo del servicio es el tipo que dijo SmartOLT (`smartolt_onu_tipo`) o el guardado del equipo (la clase de producto del ACS, `_deviceId._ProductClass`). No va en `smartolt_tipos_onu`: ese catálogo es por cuenta de SmartOLT y una empresa solo con ACS no lo tiene; `capacidades.catv` de SmartOLT sigue diciendo si el modelo tiene CATV.
- **Nunca se inventa una ruta fija.** Un modelo sin fila no se corta por el ACS: cae al respaldo a Iris con la causa nueva `acs_sin_parametro`.
- La ruta se valida como parámetro TR-098 (`InternetGatewayDevice.…`) o TR-181 (`Device.…`), sin comodines; los dos valores deben ser distintos.
- «Probar» lee el parámetro **sin cambiar nada**: con un servicio, `getParameterValues` con connection request en su equipo y lectura; sin él, lo que el ACS guarda de un equipo de esa clase. `ok` si existe, se puede escribir y vale el de encendido o el de apagado. No es obligatorio para cortar (una ruta mala termina en `fallido` y respaldo `acs_fallo`).

Orden de preferencia por servicio (`resolverViaCatv`, una sola función que usan el corte remoto y el respaldo T3a):

1. **SmartOLT** si la ONU está ahí, su instancia está operativa y su CATV no es `no_soportado`.
2. Si no, el **ACS** si está operativo, conoce el equipo (`acs_device_id`) y el modelo tiene su ruta.
3. Si no, el **respaldo a Iris** (§6) con la causa: `sin_onu`, `instancia_no_operativa` (SmartOLT o el ACS no operativos), `catv_no_soportado` o `acs_sin_parametro`.

Flujo por el ACS: la misma cola `catv_ordenes` con `via: acs`; `setParameterValues` (`[[ruta, valor, tipo_valor]]`, con connection request) y confirmación leyendo el parámetro del dispositivo. `202 «Task queued but not processed»` (el equipo no abrió sesión): reintento (1, 2, 4 min), y la tarea se borra del ACS para que no se aplique sola después. Falla de TR-069 (el equipo rechazó el parámetro) o el ACS ya no tiene el equipo: `fallido` y respaldo `acs_fallo`. Si SmartOLT dice «not supported» y el modelo tiene ruta en el ACS, la orden queda `derivada` y sale una orden nueva por el ACS (`origen: cambio_via`). Mismos eventos (`via: acs`).

API del catálogo (todo en `packages/contracts`):

| Método y ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /integraciones/acs/modelos-catv` | `acs.ver` | `{ data: ModeloCatvAcs[] }` de la empresa activa |
| `POST /integraciones/acs/modelos-catv` | `acs.guardar_modelo_catv` | `{ modelo, ruta, valor_encendido, valor_apagado, tipo_valor, nota? }` → 201 `ModeloCatvAcs`; `409 modelo_catv_repetido`, 422 en `ruta` o `valor_apagado` |
| `PUT /integraciones/acs/modelos-catv/:id` | `acs.guardar_modelo_catv` | lo mismo con `version` (409); cambiar ruta, valores o tipo borra la prueba |
| `DELETE /integraciones/acs/modelos-catv/:id` | `acs.eliminar_modelo_catv` | 204; sus servicios pasan al respaldo |
| `POST /integraciones/acs/modelos-catv/:id/probar` | `acs.probar_modelo_catv` | `{ servicio_id? }` → `PruebaModeloCatv { ok, dispositivo, valor, estado (encendido \| apagado \| otro \| null), escribible, en_vivo, error, modelo }`; `409 acs_no_operativo`, `422 equipo_sin_acs` |

`ModeloCatvAcs`: `id`, `empresa_id`, `modelo`, `ruta`, `valor_encendido`, `valor_apagado`, `tipo_valor`, `nota`, `probado_en`, `prueba_ok`, `prueba_error`, `prueba_valor`, `version`. Guardar, quitar y una prueba que cambia `prueba_ok` emiten `equipos.config_cambiada` (`sistema: acs`, `accion: modelo_catv`, `modelo_catv_id`, `cambio`). Permisos: los tres de admin (migración `1797547874105`).

**Causas nuevas con Iris (contrato Iris 0.16.2, aceptado el 17 dic 2026).** `acs_sin_parametro` y `acs_fallo` se guardan en Argos y se ven en la ficha. A Iris salen tal cual solo si el conector declara `corte_manual_causas_acs: true` en `capacidades`; a los demás, como `catv_no_soportado` y `smartolt_fallo` (`causaParaIris`). En Iris la causa es un detalle del panel: al técnico se le muestra un texto sin nombres de sistemas.

## 6. Respaldo: corte manual avisado a Iris (T3a, A6; Iris 0.15.0 bloque B, aceptado con ajustes)

Decisión del PM (25 nov): Argos solo avisa a Iris; Iris lleva las órdenes; **no hay cola en Argos**, solo un registro de estado que Argos muestra.

Solo cuando ninguna vía remota puede (§5 bis): el servicio de cable no tiene ONU registrada, su instancia de SmartOLT o el ACS no están operativos, el modelo no tiene la ruta TR-069 en el ACS, el CATV no está soportado, o la orden agotó sus reintentos.

- `integraciones.cortes_manuales`: `empresa_id`, `servicio_id`, `catv_orden_id` (o null si no hubo orden), `componente` (`cable`), `accion` (`corte` | `reconexion`), `causa` (`sin_onu` | `instancia_no_operativa` | `smartolt_fallo` | `catv_no_soportado` | `acs_sin_parametro` | `acs_fallo`; las dos últimas de T3c, §5 bis), `estado` (`solicitada`, `en_curso`, `resuelta`, `cancelada`, `no_realizada`, `sin_iris`, `sin_respuesta`), `motivo_codigo` (solo con `no_realizada`: `sin_acceso`, `equipo_no_encontrado`, `otro`), `referencia` y `referencia_tipo` (`orden` | `ticket`; reemplazan a `iris_ticket_numero`), `solicitada_en`, `resuelta_en`, `version` (la de la solicitud, creciente). Único parcial: una abierta por servicio y acción. Sin pantalla de cola.
- Argos → Iris (solo a conectores con contrato ≥ 0.15.0 y la marca `corte_manual`): `servicio.corte_manual_solicitado` y `servicio.corte_manual_cancelado`, ambos con `version`, `solicitada_en` y `accion`. Sin datos personales. Iris abre una orden de trabajo nueva de tipo `corte_catv` o `reconexion_catv`.
- Iris → Argos, por el receptor existente `/integraciones/iris/webhook`: `corte_manual.estado_cambiado` (`solicitud_id`, `empresa_id`, `version`, `estado` = `en_curso` | `resuelta` | `cancelada` | `no_realizada`, `motivo_codigo`, `referencia`, `referencia_tipo`, `ocurrido_en`). Se deduplica por `X-Webhook-Id`. Argos **solo aplica una `version` mayor** que la que tiene y los estados terminales (`resuelta`, `cancelada`, `no_realizada`) no retroceden. Un `solicitud_id` de otra empresa da 404.
- Cancelaciones fuera de orden: si llega tarde y el corte ya se hizo, Iris informa `resuelta` y Argos pide la reconexión con una solicitud nueva; si llega antes que `solicitado`, Iris la guarda y no abre nada.
- `sin_respuesta` es solo de Argos: si a las 24 h de `solicitada_en` Iris no avisó `en_curso`, la ficha muestra `sin_respuesta`. Si la empresa está fuera del alcance del conector o el servicio es desconocido, Iris guarda la solicitud sin abrir nada y sin devolver error, y se ve igual como `sin_respuesta`.
- `sin_respuesta` no es terminal: lo reemplaza un `en_curso` o un estado final que llegue después. Un nuevo intento después de `no_realizada` es una solicitud nueva, con otro `solicitud_id`. Las `version` son dos contadores independientes por `solicitud_id` (el de Argos en `solicitado`/`cancelado`, el de Iris en `estado_cambiado`); cada lado solo compara entre sí los del otro.
- `no_realizada` es terminal: la ficha muestra el `motivo_codigo` y sale una alerta interna de notify.
- Sin conector de Iris o con contrato anterior: la solicitud queda `sin_iris`, se ve en la ficha del servicio y sale una alerta interna de notify.
- Reactivación con un corte `resuelta`: nueva solicitud de `reconexion` (la reconexión tiene siempre prioridad alta en Iris). Cancelar antes de resolver: `servicio.corte_manual_cancelado`.
- La orden de corte de Iris no aparece en el portal de Argos ni genera `ticket.*` hacia Argos; Iris no avisa al cliente por su cuenta (esos avisos los pide Argos); cerrar la orden no activa ni retira el servicio. En un `mixto` solo se toca el componente `cable`.

## 7. Lotes y dependencias

| Lote | Qué | Dueño | Depende de |
| --- | --- | --- | --- |
| T1 | Modelo de tipo de servicio | A1 | L0 |
| T2 | Cable sin router (`router_id` anulable, `coa`, `routeros`, ACL, Iris) | A1 + A2 | T1 |
| T3a | Respaldo: corte manual a Iris | A6 | L0, Iris 0.15.0 bloque B |
| T3b | Corte y reconexión de CATV por SmartOLT (§5) | A6 | T1, T3a, `equipos-olt-acs.md` (en `main`). Hecho en `agente/a6-catv-corte` |
| T3c | Corte y reconexión de CATV por el ACS con la ruta TR-069 del modelo (§5 bis) | A6 | T3b; pantalla del catálogo de modelos y tarjeta CATV de la ficha: A4. Hecho en `agente/a6-catv-corte` (API) |
| T4 | Facturación, libro y FEL por tipo | A3 + auditor | T1, S1, cuentas del contador |
| T5 | Panel y portal de tipos | A4 + A5 | T2, T3b, T3c, T4 |
| T6 | Bordes: textos, importación (todo se importa como `internet`), demo | A6 | T1 |

## 8. Preguntas del PM que siguen abiertas (se aplica lo recomendado)

- P-N6: ¿entra telefonía ahora? Recomendado: no.
- P-N14: cuentas contables de cable e IPTV, las confirma el contador.
