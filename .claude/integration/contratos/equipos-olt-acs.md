# Contrato · Equipos: SmartOLT multi-instancia y ACS por separado

Dueño: **A6** (`apps/api/app/integraciones/equipos/`). Lo consumen **A4** (panel: Configuración › Integraciones), **A1** (red de acceso: `network.olts`) e Iris por el contrato de siempre (`contratos/iris.md` §4.3 y §12, que **no cambia**).

Estado: **versión 1 (25 nov 2026): análisis y plan.** Quien lo ejecute cambia el estado de cada lote aquí mismo, en la PR del lote.

| Lote | Estado |
| --- | --- |
| 1 · Modelo y migración | Hecho (25 nov 2026). Mientras llegan los lotes 2 y 3, `GET`/`PUT /integraciones/equipos` y `POST …/probar` siguen con la forma de antes sobre las tablas nuevas (compatibilidad: la instancia propia de id menor + el ACS), con los permisos `smartolt.ver`, `smartolt.editar_instancia` y `smartolt.probar_instancia` |
| 2 · ACS independiente | Hecho (25 nov 2026): `GET`/`PUT /integraciones/acs`, `POST /integraciones/acs/probar`, evento `equipos.config_cambiada`. El PPPoE por ACS se decide al aceptar y queda en `aprovisionamientos.equipo.pppoe_por_acs` (interno, no sale en la vista) en vez de en `pasos`, para no cambiar la forma pública de `pasos` (§12.2 de Iris) |
| 3 · SmartOLT multi-instancia | Hecho (25 nov 2026). Desviación: `GET`/`PUT /integraciones/equipos` y `POST …/probar` (compatibilidad, la instancia propia de id menor + el ACS) se quitan en el lote 4 junto con su pantalla, para no romper el panel entre lotes. `PUT …/instancias/:id` admite además `compartida` (alcance global) y `nota` (tablero aprobado) |
| 4 · Panel | Hecho (25 nov 2026), fiel a los tableros aprobados (`PendSmartolt*`, `PendAcs*`, `PendEquipoServicio*`). Se quitaron `GET`/`PUT /integraciones/equipos` y `POST …/probar` con su pantalla. Agregados para los tableros: `nota`, `empresa_id` al crear o editar una instancia, `prueba_latencia_ms` y `probado_por` en instancia y ACS (migración `1795641078261_alter_smartolt_acs_prueba`) y `GET /servicios/:id/equipo/gestion` (ficha del servicio › Equipo, `servicios.ver_equipo`, solo lee Argos, 403 al token de Iris). Rutas del panel: `/configuracion/integraciones/smartolt/nueva`, `…/smartolt/:id` (detalle) y `…/smartolt/:id/editar` (el tablero separa detalle y formulario) |
| 5 · Cierre | Hecho (25 nov 2026): `a6.md`, `infra/genieacs/README.md`. `CHANGELOG.md` lo escribe el flujo de versiones del líder (release-please) al mergear |
| 6 · TR-069 de SmartOLT (§10), P2 y P4 (3 dic 2026) | Hecho en la API (rama `agente/a6-smartolt-tr069`, 3 dic 2026, #373). Sin pantallas: esperan el diseño del PM (§10.9) |
| 7 · Respuestas a §10.8 y tipos de ONU (§10.10) (3 dic 2026) | Hecho en la API (rama `agente/a6-smartolt-tr069-2`). Sin pantallas (§10.9) |

Pedido del PM: «SmartOLT y ACS pueden estar separados, ya que ahora depende uno del otro; además SmartOLT, al ser el sistema multi agente, puede tener varias instancias/subdominios de SmartOLT y a su vez tener en cada uno varias OLTs».

---

## 1. Diagnóstico: qué está acoplado hoy

Código leído en `origin/main` 3d5d1221.

| # | Dónde | Acoplamiento | Efecto |
| --- | --- | --- | --- |
| D1 | `integraciones.equipos_config` (migración `1795283605195`) | Una fila por empresa con las columnas de SmartOLT y de GenieACS juntas, **un solo `activo`** y **una sola `version`** | No se puede apagar uno sin el otro. Guardar el ACS da 409 a quien edita SmartOLT al mismo tiempo |
| D2 | `actions/configurar_equipos.ts` (`equipos.configurar`) | Una acción y un `PUT /integraciones/equipos` para los dos. «Encender exige SmartOLT (URL y token) **o** GenieACS (URL)» | Se enciende «la integración» con uno solo completo; el otro queda encendido a medias |
| D3 | `actions/probar_equipos.ts` (`equipos.probar`) | Una acción prueba los dos y guarda los dos resultados | Probar el ACS gasta una llamada a `get_olts` de SmartOLT, que su documentación pide no usar como latido |
| D4 | `configuracion.ts` `gestionDe()` | `if (!config.activo) → todo false`; `wireless = ftth \|\| tr069` | Una empresa con solo SmartOLT probado informa `wireless: true`, que no tiene relación con SmartOLT. Una empresa sin ninguno informa `wireless: false` aunque un CPE sin TR-069 solo necesita IP y activación |
| D5 | `capacidades.ts` `marcasDeEmpresa()` | `estado_equipo = ftth \|\| tr069`, `wifi = tr069`, las dos detrás del `activo` compartido | Correcto como regla, pero depende de D1 y D4 |
| D6 | `actions/aprovisionar_servicio.ts` | `disponible` por tipo sale de `gestionDe`; `usaAcs = router_tr069 \|\| wifi \|\| (pppoePorAcs && tr069)` | `cpe_wireless` exige «cualquiera de los dos» (D4). `pppoe_por_acs` vive en la fila compartida |
| D7 | `actions/preparar_aprovisionamiento.ts` | `autorizarOnt()` usa `config.smartolt` (el único de la empresa) y `perfilesDeEmpresa(empresa_id)`; el perfil se busca por `onu.olt_id` | Con dos subdominios, el `olt_id` «1» existe en los dos: el perfil es ambiguo. No hay forma de elegir instancia |
| D8 | `equipos.ts` `descubrirEquipo()` y `estadoEquipo()` | Un SmartOLT y un ACS por empresa; `integraciones.equipos_servicio` guarda `smartolt_external_id` sin decir de qué instancia | Con varias instancias no se sabe a cuál preguntar por `argos<servicio_id>` |
| D9 | `integraciones.equipos_perfiles` | Clave `(empresa_id, smartolt_olt_id, plan_id)` | Mismo problema que D7 |
| D10 | Permisos `equipos.ver`, `equipos.configurar`, `equipos.probar` (`core/permisos.ts`) | Un permiso para los dos sistemas | No se puede dar el ACS a soporte sin dar el token de SmartOLT |
| D11 | Panel `ConfiguracionEquipos.vue`, `utils/equiposIntegracion.ts`, `useIntegracionesConfiguracion.ts` | Dos tarjetas (`?ver=smartolt`, `?ver=genieacs`) sobre el mismo recurso y la misma `version`; el interruptor dice «SmartOLT y GenieACS se encienden juntos» | Lo mismo que D1 a la vista del usuario |
| D12 | Red de acceso (`contratos/red-acceso.md`) | `network.olts` son «datos para ordenar y filtrar; Argos nunca habla con la OLT». No hay relación entre una OLT de Argos y una de SmartOLT | No se puede saber a qué instancia va un servicio |
| D13 | Cron `equipos.pendientes` (`monitoreo/crons/catalogo.ts`) | Un cron reintenta aprovisionamientos y cambios de Wi-Fi | Solo es de la cola: **no hay acoplamiento**. Cambia el texto y nada más |
| D14 | Manual (`docs/manual/integraciones/integraciones.md`), bitácora (`apps/web/app/utils/bitacora.ts`) | Textos «SmartOLT y GenieACS» juntos | Se reescriben |

No existe hoy un evento `equipos.config_cambiada`: `equipos.configurar` no emite nada (falta frente a la regla 3; ver §6).

Lo que **ya está bien** y se conserva: secretos cifrados con `#shared/cifrado` que nunca salen; cada llamada en `audit.red`; «capacidad = encendido + probado»; cambiar URL o secreto borra la prueba; `http://` solo con `EQUIPOS_PERMITIR_HTTP`; worker con varias copias y lock por pedido.

## 2. Qué dice la API de SmartOLT

Fuentes, leídas el 25 nov 2026:

- Especificación oficial OpenAPI 3.0.3 «SmartOLT API 1.0»: <https://www.smartolt.com/openapi.json>
- Documentación para personas: <https://api.smartolt.com/>

| Tema | Lo que dice la especificación |
| --- | --- |
| Un subdominio por cuenta | `servers: https://{subdomain}.smartolt.com` («Your SmartOLT subdomain»). «Send each request to `https://<your-subdomain>.smartolt.com/api/...`» |
| Credencial | Cabecera `X-Token` (`securitySchemes.ApiKeyAuth`). La clave se administra en **General > API key** de esa cuenta. Hay claves **restringidas** por zona: lo que queda fuera responde `403 forbidden` |
| Varias OLT por cuenta | `GET /api/system/get_olts` → `response[]: { id, name, olt_hardware_version, ip, telnet_port, snmp_port }`. «Do NOT use this endpoint as a heartbeat» |
| Puertos PON de una OLT | `GET /api/system/get_olt_pon_ports_details/{olt_id}` → `board`, `pon_port`, `pon_type`, estado, `onus_count`, `description` |
| Identidad de una ONU | `unique_external_id` (alfanumérico, **único en la cuenta**: «the ONU external ID is already existing») y `sn`. Argos usa `argos<servicio_id>` |
| Dónde está una ONU | `GET /api/onu/get_onu_details/{onu_external_id}` → `olt_id`, `olt_name`, `board`, `port`, `onu`, `sn`, `onu_type_name`, `tr069`, `wifi_ports[]`. Por serie: `GET /api/onu/get_onus_details_by_sn/{sn}` |
| ONU sin autorizar | `GET /api/onu/unconfigured_onus?sn=` («on all OLTs», búsqueda «contains») → `olt_id`, `pon_type`, `board`, `port`, `sn`, `onu_type_name`. Por OLT: `…/unconfigured_onus_for_olt/{olt_id}` |
| Perfiles de autorización | Son **de una OLT**: `GET /api/onu/get_authorization_presets?olt_id=` → `authorization_presets[]: { id, name, olt_id, is_default, criteria, applies }`. Solo se crean en la web de SmartOLT |
| Autorizar | `POST /api/onu/authorize_onu` con `olt_id`, `pon_type`, `sn`, `authorization_preset_id`, `board`, `port`, `onu_external_id` |
| Límites | **Por cuenta**: 1,000 llamadas por hora y 15 por segundo (429 con `Retry-After`) |
| Lo que SmartOLT hace sin ACS | `POST /api/onu/set_onu_wan_mode_pppoe/{id}` (usuario y clave PPPoE por OMCI o TR-069) y `POST /api/onu/set_wifi_port_lan/{id}` (`ssid`, `password`). Un perfil puede traer `sets_wan`, `sets_wifi`, `sets_tr069` |
| Eventos | Webhook o SSE por cuenta (`onu.status_changed`, `onu.unconfigured_detected`, `olt.outage_started`…), configurado en la clave de API |

Consecuencias para el diseño:

1. **La instancia es la unidad de configuración**: subdominio + token + su propio presupuesto de llamadas.
2. **El `olt_id` solo vale dentro de su instancia.** Toda referencia a una OLT de SmartOLT lleva la instancia.
3. **El id externo es único por cuenta, no entre cuentas.** `argos<servicio_id>` puede existir en dos instancias; hay que guardar en cuál.
4. **Los perfiles son por OLT**, así que cuelgan de la OLT de SmartOLT, no de la empresa.
5. `get_olts` sirve a la vez de prueba y de sincronización: una sola llamada, solo a pedido.

## 3. Modelo nuevo

```
core.empresas ─┬─ integraciones.acs_config            (0..1 por empresa: GenieACS)
               └─ integraciones.smartolt_instancias   (0..n por empresa; empresa_id null = compartida)
                        └─ integraciones.smartolt_olts        (las OLT que devuelve get_olts)
                                 ├─ olt_id → network.olts     (la OLT de la red de acceso de Argos, 0..1)
                                 └─ integraciones.equipos_perfiles (OLT + plan → preset)

core.servicios ── servidor_pppoe ── vlan ── puerto PON ── network.olts ── smartolt_olts ── instancia
```

### 3.1 `integraciones.smartolt_instancias`

| Columna | Tipo | Regla |
| --- | --- | --- |
| `id` | bigint identity PK | |
| `empresa_id` | bigint NULL → `core.empresas` | dueña; **null = compartida** entre las empresas de la instalación (igual que `network.olts`). Ver §3.6 |
| `nombre` | text NOT NULL | etiqueta en Argos («Zona norte»); único por empresa sin distinguir mayúsculas (409 `instancia_duplicada`) |
| `nota` | text NULL | nota libre del formulario (decisión del PM, 25 nov 2026, tableros `PendSmartolt*`) |
| `url` | text NOT NULL | `https://<subdominio>.smartolt.com` (`normalizarUrl(…, 'smartolt')`); **única en toda la instalación** (409 `subdominio_duplicado`): una cuenta, un token, un presupuesto de llamadas |
| `token_cifrado` | text NOT NULL | `cifrar()`; nunca sale (`***`) |
| `activo` | boolean NOT NULL DEFAULT false | |
| `probado_en`, `prueba_ok`, `prueba_error` | timestamptz, boolean, text NULL | cambiar `url` o token los borra |
| `olts_sincronizadas_en` | timestamptz NULL | |
| `version` | integer NOT NULL DEFAULT 1 | 409 `conflicto_version` |
| `created_at`, `updated_at` | timestamptz | |

**Operativa** = `activo` y `prueba_ok = true`.

### 3.2 `integraciones.smartolt_olts`

| Columna | Tipo | Regla |
| --- | --- | --- |
| `id` | bigint identity PK | |
| `instancia_id` | bigint NOT NULL → instancias, ON DELETE CASCADE | |
| `smartolt_olt_id` | text NOT NULL | el `id` de `get_olts`; UNIQUE `(instancia_id, smartolt_olt_id)` |
| `nombre`, `hardware`, `ip` | text NULL | de `get_olts` (`name`, `olt_hardware_version`, `ip`) |
| `olt_id` | bigint NULL → `network.olts`, ON DELETE SET NULL | la OLT de Argos. UNIQUE parcial `WHERE olt_id IS NOT NULL`: una OLT de Argos está en una sola OLT de SmartOLT |
| `presente` | boolean NOT NULL DEFAULT true | false si ya no vino en la última sincronización (no se borra: puede tener perfiles) |
| `origen` | text NOT NULL | `sincronizada` o `manual` (migrada de un perfil antes de la primera sincronización) |
| `sincronizada_en` | timestamptz NULL | |

### 3.3 `integraciones.equipos_perfiles` (cambia)

Hoy `(empresa_id, smartolt_olt_id text, plan_id, authorization_preset_id, pon_type)`. Queda `(smartolt_olt_ref_id bigint NOT NULL → smartolt_olts ON DELETE CASCADE, plan_id, authorization_preset_id, pon_type)` con UNIQUE `(smartolt_olt_ref_id, coalesce(plan_id, 0))`. Se quitan `empresa_id` y `smartolt_olt_id`.

### 3.4 `integraciones.acs_config`

Una fila por empresa (`empresa_id` PK): `activo`, `url`, `usuario`, `clave_cifrada`, `ca`, `probado_en`, `prueba_ok`, `prueba_error`, `pppoe_por_acs`, `version`, `created_at`, `updated_at`. Las mismas reglas de hoy para GenieACS.

**Recomendación: un ACS por empresa, sin instancias.** Razones: (1) un CPE tiene una sola URL de ACS de fábrica o por DHCP opción 43, así que la empresa reparte una; (2) GenieACS crece hacia los lados por dentro (varios `genieacs-cwmp` tras un balanceador y un solo NBI), que es lo que pide la regla 14; (3) el dispositivo se busca por serie o MAC en todo el ACS, sin necesidad de elegir. Dos empresas que usan el mismo servidor registran la misma URL cada una (no hay unicidad de URL en el ACS). Si algún día hay un ACS por región, se repite el patrón de §3.1.

### 3.5 Columnas nuevas en tablas existentes

- `integraciones.equipos_servicio.smartolt_instancia_id` bigint NULL → instancias, ON DELETE SET NULL.
- `integraciones.aprovisionamientos.smartolt_instancia_id`, igual.
- `equipoGestionado()` deja de exigir la misma `empresa_id` para la parte de SmartOLT cuando la instancia es compartida; para el ACS se conserva la regla de hoy (el `acs_device_id` solo vale en el ACS de la empresa con la que se guardó).

### 3.6 ¿Una instancia compartida entre empresas?

Propuesta: **sí, con `empresa_id` null, y solo quien tiene alcance global la crea o edita.** Justificación con la regla 13:

- La regla 13 exige `empresa_id` en «todo lo de un servicio y todo lo financiero». La instancia no es de un servicio ni mueve dinero: es infraestructura, como `network.olts`, `network.vlans` y los routers, que ya admiten `empresa_id` null = compartido (`contratos/red-acceso.md` §1).
- Una OLT física compartida (`network.olts.empresa_id` null) vive en una sola cuenta de SmartOLT. Si la instancia fuera de una sola empresa, los servicios de la otra en esa misma OLT no tendrían a quién pedir la autorización, o habría que guardar el mismo token dos veces y repartir entre dos filas el mismo presupuesto de 1,000 llamadas por hora.
- No hay choque de identificadores: `argos<servicio_id>` es único en la instalación.
- Lo de cada servicio sigue con su empresa: `equipos_servicio`, `aprovisionamientos`, `wifi_solicitudes` y `audit.red` llevan `empresa_id`.
- Riesgo: el token de una instancia compartida ve las ONU de todas las empresas de esa cuenta. Por eso solo se administra con alcance global y la lista de OLT que ve un usuario de una empresa se limita a las vinculadas a OLT de su empresa o compartidas.

Es decisión de negocio: **pregunta P1 para el PM** (§9). Si responde que no, se quita el null (CHECK `empresa_id IS NOT NULL`) y no cambia nada más.

### 3.7 Migración de datos (una migración, `node ace make:migration separar_smartolt_acs`)

En una sola transacción, idempotente, con `this.defer` para los datos:

1. Crea `smartolt_instancias`, `smartolt_olts`, `acs_config` y las dos columnas de §3.5.
2. Por cada fila de `equipos_config`:
   - **ACS**: si `genieacs_url` no es null o `pppoe_por_acs` es true → fila en `acs_config` con `activo = equipos_config.activo AND genieacs_url IS NOT NULL`, `url`, `usuario`, `clave_cifrada` (**el mismo texto cifrado, sin descifrar**), `ca`, la prueba completa (`probado_en`, `prueba_ok`, `prueba_error`), `pppoe_por_acs` y `version`.
   - **SmartOLT**: si `smartolt_url` y `smartolt_token_cifrado` no son null → una instancia con `empresa_id` de la fila, `nombre = 'SmartOLT'`, `url`, `token_cifrado` (mismo texto cifrado), `activo = equipos_config.activo`, la prueba completa y `version = 1`. Si dos empresas tenían la misma URL, la segunda **no** crea instancia: la primera pasa a `empresa_id = null` (compartida) y se deja una fila en `audit.acciones` (actor `sistema`, `request_id = 'migracion:<nombre>'`) que lo dice. Con P1 = no, en su lugar la migración falla con un mensaje claro.
   - Una fila con `smartolt_url` pero sin token (a medio configurar) no se puede migrar a `token_cifrado NOT NULL`: se anota en `audit.acciones` y se descarta la URL.
3. Por cada `smartolt_olt_id` distinto de `equipos_perfiles` de la empresa: fila en `smartolt_olts` (`origen = 'manual'`, `nombre = null`, `presente = true`) de su instancia; el perfil pasa a `smartolt_olt_ref_id`. Perfiles de una empresa sin instancia (no debería haber) se borran dejando su resumen en `audit.cambios`.
4. `equipos_servicio.smartolt_instancia_id` y `aprovisionamientos.smartolt_instancia_id` = la instancia de su `empresa_id` donde `smartolt_external_id IS NOT NULL`.
5. Permisos (§5): crea los nuevos, los da a cada rol que tenía el viejo equivalente, ajusta `alcances.permisos` de los tokens vigentes y borra `equipos.*`. Cada cambio con su diff en `audit.cambios`, como en `1795279364216_create_permisos_iris_090_s_table.ts`.
6. Borra `equipos_config` y las columnas viejas de `equipos_perfiles`. `GRANT` a `argosisp_app` como en la migración original.
7. `down()`: recrea `equipos_config` y vuelve a juntar (una instancia por empresa: la de id menor). Documentar que con más de una instancia el reverso pierde las demás.

La auditoría anterior (`entidad = configuracion_equipos`) no se toca: `audit.*` es inmutable.

## 4. Reglas explícitas de cada flujo

### 4.1 Capacidades (lo que ve Iris; el contrato no cambia de forma)

| Marca | Regla nueva |
| --- | --- |
| `aprovisionamiento.ftth` | la empresa tiene al menos una instancia de SmartOLT **operativa** (suya o compartida) |
| `aprovisionamiento.tr069` | el ACS de la empresa está encendido y probado |
| `aprovisionamiento.wireless` | **P2 (PM, 3 dic 2026): `true` siempre** que el conector de Iris admita 0.9.0 (antes `ftth \|\| tr069`). Un CPE sin TR-069 solo recibe IP y activación; los pasos que piden gestión salen `no_aplica` |
| `equipos.estado_equipo` | `ftth \|\| tr069` (cualquiera de los dos da estado) |
| `equipos.wifi` | `tr069 \|\| smartolt_tr069` (§10.4: el ACS, o una instancia operativa con TR-069 de SmartOLT). Antes de P3 nueva: solo `tr069` |

`gestionDe()` deja de recibir un `activo` común: cada marca mira solo su sistema.

### 4.2 Elegir la instancia de SmartOLT para un servicio

Función única `instanciaParaServicio(servicio, planta, cliente)` en `integraciones/equipos/smartolt_instancias.ts`, usada al aceptar, al preparar, al descubrir y al leer el estado:

1. **Ya se sabe**: `equipos_servicio.smartolt_instancia_id` o `aprovisionamientos.smartolt_instancia_id` → esa.
2. **Por la OLT del servicio en Argos**: `core.servicios.servidor_pppoe_id → network.servidores_pppoe.vlan_id → network.vlans.puerto_pon_id → network.olt_puertos_pon.olt_id`; si no hay, `planta.olt` del pedido cuando coincide (sin distinguir mayúsculas) con el `nombre` de una `network.olts` visible para la empresa. Si esa OLT tiene fila en `smartolt_olts` → su instancia y su `smartolt_olt_id` esperado.
3. **Sin OLT conocida**: candidatas = instancias operativas visibles para la empresa. Una → esa. Varias → se busca la serie en cada una (`get_onus_details_by_sn` y `unconfigured_onus?sn=`, como hoy, una vez por instancia); la que la tenga gana. En dos a la vez → `FalloPaso('equipo', 'otro', 'La ONT aparece en más de una instancia de SmartOLT', false)`.
4. Instancia elegida pero no operativa → al aceptar `422 aprovisionamiento_no_disponible`; en el worker `FalloPaso('equipo', 'olt_sin_respuesta', 'La instancia «<nombre>» de SmartOLT está apagada o sin probar', false, true)`.

La autorización usa siempre el `olt_id`, `board` y `port` **que devuelve SmartOLT** para esa ONU (la planta física manda). Si no coincide con la OLT esperada del paso 2, no falla: se anota `olt_distinta: { esperada, real }` con `t.anotarAuditoria`. El perfil se busca en `equipos_perfiles` de la fila `smartolt_olts` (instancia + `olt_id` real); sin fila o sin perfil → `perfil_sin_mapear`, como hoy.

### 4.3 Flujos que usan los dos sistemas

| Flujo | Regla |
| --- | --- |
| ONT con `wifi` inicial | SmartOLT autoriza (paso `equipo`). El Wi-Fi (paso `wifi`) va por el **TR-069 de SmartOLT** si la instancia lo usa (§10.4), con el ACS de respaldo; si no, por el ACS. Sin ninguno de los dos: `422 wifi_no_disponible` (o `capacidad_no_disponible` con 0.14.3) al aceptar. La ONT sin `wifi` se aprovisiona solo con SmartOLT |
| ONT con `pppoe_por_acs` | El ajuste es **del ACS** (`acs_config.pppoe_por_acs`). Solo aplica si el ACS está operativo al aceptar; si no, se ignora y la ONT se autoriza sola. Se decide al aceptar (queda en `pasos`); si el ACS deja de estar operativo antes de que corra el worker: `acs_sin_respuesta`, reintentable |
| `router_tr069` | Solo ACS. No mira SmartOLT |
| `cpe_wireless` | Ninguno, salvo `wifi` o `pppoe_por_acs`, que piden el ACS. Disponibilidad según P2 |
| Estado del equipo (A33) | Cada sistema aporta lo suyo si el equipo tiene su id y el sistema está operativo: SmartOLT estado y señal, ACS firmware, SSID y último contacto. Uno caído no tumba al otro; `503` solo si no respondió ninguno de los que aplicaban |
| Descubrir un equipo viejo | SmartOLT (todas las instancias candidatas, §4.2 paso 3) y ACS por separado; guarda lo que encuentre y la instancia |
| Cambio de Wi-Fi (A35) | Por la fuente del equipo (§10.2): TR-069 de SmartOLT o ACS |
| Cron `equipos.pendientes` | Sin cambios de lógica; texto: «Reintenta los aprovisionamientos (SmartOLT y ACS) y los cambios de Wi-Fi (ACS) en proceso» |
| Apagar o borrar una instancia con pedidos `en_proceso` | Apagar: permitido, los pedidos fallan reintentables (§4.2 paso 4). Borrar: `409 instancia_en_uso` si hay `equipos_servicio` o pedidos `en_proceso` que la usan |

## 5. API, permisos y eventos

### 5.1 Rutas (`start/routes/equipos_iris.ts`; todas en `packages/contracts`)

Se **quitan** `GET`/`PUT /integraciones/equipos` y `POST /integraciones/equipos/probar` (solo las usa el panel).

| Método y ruta | Permiso = acción | Cuerpo | Respuesta |
| --- | --- | --- | --- |
| `GET /integraciones/smartolt/instancias` | `smartolt.ver` | `?cursor&limit` | `{ data: InstanciaSmartOlt[], nextCursor }` (de la empresa activa y compartidas) |
| `GET /integraciones/smartolt/instancias/:id` | `smartolt.ver` | | `InstanciaSmartOlt` |
| `POST /integraciones/smartolt/instancias` | `smartolt.crear_instancia` | `nombre, url, token, compartida?, activo?` | 201 `InstanciaSmartOlt` |
| `PUT /integraciones/smartolt/instancias/:id` | `smartolt.editar_instancia` | `version, nombre?, url?, token? (omitido = se conserva), activo?, perfiles?[]` | `InstanciaSmartOlt` |
| `DELETE /integraciones/smartolt/instancias/:id` | `smartolt.eliminar_instancia` | | 204; `409 instancia_en_uso` |
| `POST /integraciones/smartolt/instancias/:id/probar` | `smartolt.probar_instancia` | | `{ ok, latencia_ms, error, instancia: InstanciaSmartOlt }`. Guarda la prueba y **sincroniza las OLT** con la misma llamada |
| `POST /integraciones/smartolt/olts/:id/vincular` | `smartolt.vincular_olt` | `olt_id: number \| null` | `OltSmartOlt`; `409 olt_ya_vinculada`; `422 olt_de_otra_empresa` |
| `GET /integraciones/acs` | `acs.ver` | | `ConfigAcs` (`version` 0 = nunca guardada) |
| `PUT /integraciones/acs` | `acs.configurar` | `version, activo?, url?, usuario?, clave?, ca?, pppoe_por_acs?` | `ConfigAcs` |
| `POST /integraciones/acs/probar` | `acs.probar` | | `{ ok, latencia_ms, error, config: ConfigAcs }` |

`InstanciaSmartOlt`: `id, empresa_id (o null), compartida, nombre, url, token ('***'), activo, operativa, probado_en, prueba_ok, prueba_error, olts_sincronizadas_en, version, olts[]`.
`OltSmartOlt`: `id, smartolt_olt_id, nombre, hardware, ip, presente, origen, olt (null o { id, nombre }), perfiles[]: { plan_id, authorization_preset_id, pon_type }`.
`ConfigAcs`: `empresa_id, activo, operativo, url, usuario, clave ('***' o null), ca (boolean), probado_en, prueba_ok, prueba_error, pppoe_por_acs, version`.

Reglas: `activo: true` exige URL y token (SmartOLT) o URL (ACS), 422 en `activo`. `compartida: true` y editar una compartida exigen alcance global (403 `empresa_no_permitida`). `perfiles[].smartolt_olt_id` debe ser una OLT de esa instancia (se crea `origen: manual` si aún no se sincronizó). Al sincronizar, una OLT nueva cuyo `name` coincide exactamente (sin mayúsculas) con una sola `network.olts` visible y sin vínculo se vincula sola y la respuesta lo dice en `vinculadas_por_nombre[]`.

### 5.2 Permisos (`core/permisos.ts` y migración §3.7 paso 5)

| Nuevo | Quién lo hereda en la migración | Roles base |
| --- | --- | --- |
| `smartolt.ver` | quien tenía `equipos.ver` | `admin`, `tecnico`, `soporte`, `lectura` (los que hoy tengan `equipos.ver`) |
| `smartolt.crear_instancia`, `smartolt.editar_instancia`, `smartolt.eliminar_instancia`, `smartolt.vincular_olt` | quien tenía `equipos.configurar` | `admin` |
| `smartolt.probar_instancia` | quien tenía `equipos.probar` | `admin` |
| `acs.ver` | `equipos.ver` | igual que `smartolt.ver` |
| `acs.configurar` | `equipos.configurar` | `admin` |
| `acs.probar` | `equipos.probar` | `admin` |

Se eliminan `equipos.ver`, `equipos.configurar`, `equipos.probar`. `pnpm verificar:permisos` debe pasar (el menú de Integraciones pide `['horus.ver', 'iris.ver', 'smartolt.ver', 'acs.ver']`).

### 5.3 Evento nuevo `equipos.config_cambiada` (por outbox, regla 3)

| Evento | Emite | Payload |
| --- | --- | --- |
| `equipos.config_cambiada` | A6 (`smartolt.*_instancia`, `smartolt.probar_instancia` solo si cambió `operativa` o la lista de OLT, `smartolt.vincular_olt`, `acs.configurar`, `acs.probar` solo si cambió `operativo`) | `sistema` (`smartolt` \| `acs`), `empresa_id` (null = instancia compartida), `instancia_id` (null en `acs`), `accion` (`creada`, `editada`, `eliminada`, `probada`, `olts_sincronizadas`, `olt_vinculada`), `campos[]` (solo nombres; nunca valores ni secretos), `operativa` (después del cambio) |

Consumidores hoy: ninguno obligatorio (las capacidades se calculan en cada lectura, regla 5). Se agrega a `#shared/eventos`, a `contratos/eventos.md` y se pide al líder la fila del catálogo de `CLAUDE.md` (A6 no lo edita). **No** va a Iris: su contrato no lo conoce (P5).

## 6. Plan de trabajo por lotes

Cada lote es una PR con CI en verde. Comando de pruebas de la API (un archivo por corrida):
`DB_DATABASE=argosisp_test_a6olt PORT=3416 COLAS_PREFIJO=a6olt AAA_REDIS_PREFIJO=a6olt:aaa:user: NODE_ENV=test node ace test --files=<archivo>`. Al final de cada lote: `pnpm lint`, `pnpm typecheck`, `pnpm verificar:permisos` y `NODE_ENV=development pnpm contracts:build`.

### Lote 1 · Modelo y migración (API, sin cambio de comportamiento visible)

Archivos:
- `apps/api/database/migrations/<marca>_separar_smartolt_acs.ts` (nueva, con `node ace make:migration`): §3.7 completo.
- `apps/api/app/integraciones/equipos/configuracion.ts`: se parte en `acs.ts` (`TABLA_ACS`, `leerFilaAcs`, `acsDeEmpresa`, `vistaAcs`), `smartolt_instancias.ts` (`leerInstancia`, `instanciasDeEmpresa(empresaId)` = propias + compartidas, `vistaInstancia`, `perfilPara(oltRefId, planId)`, `instanciaParaServicio` de §4.2) y `configuracion.ts` queda con `normalizarUrl`, `permiteHttp` y `gestionDe(empresaId)` según §4.1.
- `apps/api/app/core/permisos.ts`: §5.2.
- `apps/api/tests/integraciones/equipos_simulado.ts`: `configurarEquipos()` de las pruebas pasa a crear instancia y ACS por separado; el SmartOLT simulado acepta varias copias (una por puerto) con OLT distintas.

Pruebas (`tests/integraciones/equipos_migracion.spec.ts`, nueva; corre el `up` de la migración sobre filas viejas insertadas a mano tras un `down`):
1. Empresa con SmartOLT y ACS probados y `activo = true` → una instancia operativa y un ACS operativo; `descifrar(token_cifrado)` y `descifrar(clave_cifrada)` devuelven los secretos originales; `probado_en` idéntico.
2. Empresa con solo ACS → `acs_config` y ninguna instancia.
3. Empresa con `activo = false` y los dos probados → los dos `activo = false`, pruebas conservadas.
4. Dos perfiles (`olt 1`/plan A → 31, `olt 1`/cualquier plan → 32) → una fila `smartolt_olts` `manual` y dos perfiles con `smartolt_olt_ref_id`.
5. `equipos_servicio` con `smartolt_external_id = 'argos7'` → `smartolt_instancia_id` de su empresa.
6. Rol con `equipos.configurar` → queda con los cuatro `smartolt.*` de escritura y `acs.configurar`; `equipos.*` ya no existe en `core.permisos`.
7. Dos empresas con la misma URL de SmartOLT → una instancia con `empresa_id` null.

### Lote 2 · ACS independiente (API)

Archivos:
- `actions/configurar_acs.ts` (`acs.configurar`) y `actions/probar_acs.ts` (`acs.probar`): lo de GenieACS de `configurar_equipos.ts` y `probar_equipos.ts`, entidad de auditoría `configuracion_acs`, emite §5.3.
- Se borran `actions/configurar_equipos.ts` y `actions/probar_equipos.ts` al terminar el lote 3.
- `validators.ts`: `configurarAcsValidator`. `start/routes/equipos_iris.ts`: rutas de ACS de §5.1.
- `capacidades.ts`, `equipos.ts`, `actions/aprovisionar_servicio.ts`, `actions/preparar_aprovisionamiento.ts`, `actions/aplicar_wifi.ts`, `actions/cambiar_wifi_servicio.ts`: leen el ACS con `acsDeEmpresa()`; `pppoe_por_acs` sale del ACS.

Pruebas (`tests/integraciones/equipos_acs_independiente.spec.ts`, nueva; se actualizan `equipos_acs_aparte.spec.ts`, `iris_equipos_090.spec.ts`, `iris_equipos_0143.spec.ts`):
1. Empresa **solo con ACS** probado: `capacidades.aprovisionamiento` = `{ ftth: false, tr069: true }`; `equipos` = `{ estado_equipo: true, wifi: true }`.
2. Solo ACS: aprovisionar `router_tr069` con `wifi` termina `listo`; `audit.red` no tiene ninguna fila `smartolt`.
3. Solo ACS: aprovisionar `ont` → `422 aprovisionamiento_no_disponible`.
4. `PUT /integraciones/acs` con `activo: true` sin URL → 422 en `activo`; cambiar la clave borra la prueba; la respuesta y `audit.cambios` traen `***`.
5. `POST /integraciones/acs/probar` no llama a SmartOLT (el simulado cuenta 0 peticiones).
6. Versión vieja → 409; el ACS de la empresa A no se ve con `X-Empresa-Id` de B.
7. Emite `equipos.config_cambiada` con `sistema: 'acs'` y sin valores.

### Lote 3 · SmartOLT multi-instancia (API)

Archivos:
- `actions/crear_instancia_smartolt.ts`, `editar_instancia_smartolt.ts`, `eliminar_instancia_smartolt.ts`, `probar_instancia_smartolt.ts`, `vincular_olt_smartolt.ts` (nombres de acción de §5.1).
- `smartolt.ts`: `listarOlts` devuelve también `hardware` e `ip`; nada más cambia (ya recibe `ConfigSmartOlt` por parámetro).
- `actions/preparar_aprovisionamiento.ts` `autorizarOnt()`: §4.2; guarda `smartolt_instancia_id`. `actions/activar_aprovisionamiento.ts`: lo pasa a `guardarEquipoGestionado`.
- `equipos.ts` `descubrirEquipo()` y `estadoEquipo()`: instancia del equipo (§4.2, §4.3).
- `actions/aprovisionar_servicio.ts`: `ftth` y §4.2 paso 4 al aceptar.
- `validators.ts`, `start/routes/equipos_iris.ts`: rutas de SmartOLT; se quitan las de `/integraciones/equipos`.
- `monitoreo/crons/catalogo.ts`: texto de `equipos.pendientes` (y `tests/monitoreo/crons_catalogo.spec.ts` si compara el texto).
- `#shared/eventos`, `contratos/eventos.md`: §5.3. `README.md` del módulo reescrito. `contratos/red-acceso.md`: la frase «SmartOLT queda para después» pasa a remitir a este contrato (pedirlo a A1 en `a6.md` si no se puede tocar).

Pruebas (`tests/integraciones/equipos_smartolt_instancias.spec.ts`, nueva; se actualiza `equipos_smartolt_genieacs.spec.ts`):
1. Empresa **solo con SmartOLT**: `{ ftth: true, tr069: false }`, `wifi: false`; aprovisionar `ont` sin `wifi` termina `listo` sin filas `genieacs` en `audit.red`; con `wifi` → `422 wifi_no_disponible`.
2. Dos instancias (A con OLT `1` «Norte», B con OLT `1` «Sur») y dos simulados: `probar` de cada una guarda sus OLT; las dos tienen `smartolt_olt_id = '1'` sin chocar.
3. Probar la instancia A no llama al simulado de B; la prueba fallida de B (token malo, 403) no cambia `operativa` de A.
4. Servicio cuya OLT de Argos está vinculada a la OLT de B: la ONT se autoriza en B (el simulado de A recibe 0 peticiones) con el perfil de B; `equipos_servicio.smartolt_instancia_id = B`.
5. Servicio sin OLT en Argos y la serie solo en A: se autoriza en A. Serie en las dos → `fallido`, causa `otro`.
6. Mismo `olt_id` y plan con presets distintos en A (31) y en B (77): cada servicio recibe el suyo.
7. OLT vinculada a una instancia apagada → `422 aprovisionamiento_no_disponible` al aceptar.
8. `GET /servicios/:id/equipo` lee el estado en la instancia guardada, no en la otra.
9. `vincular`: una OLT de Argos ya vinculada → 409; OLT de otra empresa → 422; `olt_id: null` desvincula. Sincronizar vincula sola la del mismo nombre.
10. Borrar una instancia con un equipo gestionado → `409 instancia_en_uso`; sin uso → 204 y sus OLT y perfiles se van.
11. Instancia compartida: la crea solo un usuario con alcance global (403 al de una empresa); la ven las dos empresas; `ftth: true` en las dos.
12. Mismo subdominio dos veces → `409 subdominio_duplicado`. El token nunca aparece en respuestas, `audit.acciones`, `audit.cambios` ni `audit.red`.
13. Con una sola instancia y un ACS, todo `equipos_smartolt_genieacs.spec.ts` sigue pasando (regla 13: con un solo elemento nada cambia).

### Lote 4 · Panel (apps/web)

No hay tablero para estas pantallas: `OperConfigIntegraciones.dc.html` muestra SmartOLT como «Próximamente». Regla 10: se sigue la distribución de ese tablero (lista a la izquierda, detalle a la derecha) y **se avisa al líder para sumar el tablero** (P6).

Archivos:
- `app/composables/useSmartOlt.ts` y `app/composables/useAcs.ts` (un recurso por composable); se borra `useEquiposIntegracion.ts`.
- `app/utils/smartOlt.ts` y `app/utils/acs.ts` (esquemas `zod` espejo y `estado…()` con icono, texto y color); se borra `utils/equiposIntegracion.ts`.
- `app/components/ConfiguracionSmartOlt.vue`: lista de instancias (nombre, subdominio, estado, «N OLT», marca «Compartida») con buscador si hay más de 6; cada una se abre para ver sus OLT (nombre, hardware, IP, OLT de Argos vinculada con `USelectMenu`, perfiles por plan) y los botones «Probar y sincronizar», «Apagar» o «Encender» y «Eliminar» (ventana de confirmación).
- `app/pages/configuracion/integraciones/smartolt/nueva.vue` y `…/smartolt/[id].vue`: alta y edición en página propia (formulario largo, no modal), `CampoSecreto` para el token.
- `app/components/ConfiguracionAcs.vue`: la mitad GenieACS de `ConfiguracionEquipos.vue`, con su propio interruptor y su propia prueba. Se borra `ConfiguracionEquipos.vue`.
- `app/pages/configuracion/integraciones/index.vue`, `useIntegracionesConfiguracion.ts`: dos filas independientes; SmartOLT dice «2 de 3 conectadas» o el estado de la única.
- `app/utils/navegacion.ts`, `app/utils/configuracionSecciones.ts`: permisos nuevos. `app/utils/bitacora.ts`: textos de las nueve acciones nuevas; quitar los dos viejos.
- `app/pages/red/acceso.vue`: la nota «Argos no se conecta a ellas (SmartOLT llegará después)» cambia a mostrar, por OLT, la instancia vinculada (solo lectura, enlace a Integraciones).
- `fixtures/operacionPm/equipos.ts`: fixtures `Schema<'InstanciaSmartOlt'>` y `Schema<'ConfigAcs'>` con los valores por defecto de la API.
- `docs/manual/integraciones/integraciones.md` y `pnpm --filter @argosisp/web ayuda:indice`.

Pruebas:
- Vitest (`tests/nuxt/equiposA6.test.ts` reescrita, `pendientesConfig.test.ts`, `aclPantallas.test.ts`): dos instancias con estados distintos; sin `smartolt.editar_instancia` no hay «Guardar» ni «Eliminar»; con solo `acs.ver` no aparece la fila SmartOLT; el token y la clave nunca están en el DOM; un 500 de la lista muestra el error con «Reintentar» y ningún conteo; «Todas las empresas» pide elegir una.
- Playwright (`tests/e2e/pendientes-config.spec.ts` y `tests/e2e/integraciones-smartolt.spec.ts` nueva, `--trace off`), en 1280 px y 390 px, claro y oscuro: alta de una instancia, probar, ver sus OLT, vincular una a una OLT de Argos, apagar; guardar el ACS sin tocar SmartOLT.
- `pnpm demo:datos` carga una instancia y un ACS por la API para revisar contra el backend real.

### Lote 5 · Cierre

`.claude/integration/a6.md` (pedidos a A1 y A4 y a quién toca `CLAUDE.md`), `infra/genieacs/README.md` si nombra la configuración conjunta, `CHANGELOG.md` por el flujo de versiones del líder, y `scripts/integrar.sh agente/a6-olt-acs` contra `main`.

## 7. Fuera de alcance (anotado para después)

- Webhook o SSE de SmartOLT por instancia (estado de ONU y cortes de PON sin sondeo).
- PPPoE por SmartOLT para empresas sin ACS (P3 nueva solo pidió Wi-Fi, diagnóstico y funciones TR-069; ver §10.8, Q3).
- Sincronizar los puertos PON de SmartOLT con `network.olt_puertos_pon`.
- Traer los perfiles de autorización con `get_authorization_presets?olt_id=` para elegirlos por nombre en vez de escribir el número (pequeño y útil: candidato a ir dentro del lote 3 si el PM lo quiere, P4).

## 8. Riesgos

- **Migración con secretos**: se copia el texto cifrado tal cual; si `AAA_PPP_KEY` cambió antes, el secreto ya era ilegible y lo sigue siendo (se ve como «Sin probar»).
- **Presupuesto de SmartOLT**: descubrir por serie en N instancias cuesta 2 llamadas por instancia, una sola vez por equipo. Aceptable hasta decenas de instancias.
- **Permisos renombrados**: tokens de API con `equipos.*` en `alcances.permisos` se ajustan en la migración; un token creado entre el despliegue de la migración y el del código no existe (la migración corre antes del arranque).

## 9. Preguntas para el PM

- **P1 · Instancia compartida.** ¿Una cuenta de SmartOLT puede servir a varias empresas de la instalación (propuesta: sí, la administra solo quien ve todas las empresas), o cada empresa registra siempre la suya?
- **P2 · Wireless sin integraciones.** Hoy Iris solo ofrece «Activar servicio» para un CPE inalámbrico si la empresa tiene SmartOLT o ACS probado, aunque ese CPE no use ninguno. ¿Se ofrece siempre, o solo con ACS?
- **P3 · Wi-Fi y PPPoE sin ACS.** SmartOLT puede poner el Wi-Fi y el PPPoE de una ONT por sí solo. ¿Lo quieres para empresas que solo tienen SmartOLT, o el Wi-Fi sigue siendo solo por ACS?
- **P4 · Perfiles por nombre.** ¿Traemos los perfiles de autorización desde SmartOLT para elegirlos de una lista en vez de escribir su número?
- **P5 · Aviso a Iris.** Cuando se apaga una instancia o el ACS, Iris se entera la próxima vez que consulta el estado. ¿Hace falta avisarle en el momento (cambio de contrato con Iris)?
- **P6 · Tablero.** No hay diseño aprobado para SmartOLT con varias instancias ni para ACS aparte. ¿Lo dibujamos antes del lote 4, o se construye siguiendo el tablero de Integraciones y se revisa después?
- **P7 · Un ACS por empresa.** Recomendación: uno por empresa (§3.4). ¿De acuerdo, o hay alguna empresa con más de un ACS?

### Respuestas (25 nov 2026, decisión del PM)

- **P1:** sí. Una cuenta de SmartOLT puede compartirse entre empresas: `empresa_id` null y solo la administra quien tiene alcance global. Una instancia es de **una** empresa o compartida con **todas** (como en el tablero).
- **P3:** no. El Wi-Fi y el PPPoE de la ONU se configuran solo con ACS; sin ACS, SmartOLT no los configura.
- **P7:** un ACS por empresa.
- **P6:** tableros aprobados (`PendSmartolt*`, `PendAcs*`, `PendEquipoServicio*`, `decisiones-pm.md` «SmartOLT y ACS»). El formulario lleva el campo «Nota»: columna `nota` en la instancia (§3.1).
- ~~**P2, P4 y P5:** siguen abiertas.~~ Respondidas el 3 dic 2026 (abajo).

### Respuestas del PM (3 dic 2026)

- **P3 cambia: «SmartOLT con TR-069 activo».** En palabras del PM: «cuando SmartOLT tiene activo su server TR-069 … él ya trae cómo está el wifi, si tiene problemas y otras funciones adicionales». Cuando una cuenta de SmartOLT tiene su TR-069 integrado activo para una ONU, Argos usa SmartOLT para leer el Wi-Fi, sus problemas y diagnóstico y las funciones TR-069 extra que SmartOLT expone, sin exigir GenieACS. Detalle en §10.
- **Coexistencia: «Pueden coexistir ambos. Ejemplo que un router trabaje ftth y el otro wireless».** La fuente se elige por servicio y equipo, nunca por empresa (§10.2).
- **Aclaración: «Si es SmartOLT, se sobreentiende que es fibra».** La tecnología decide: FTTH (SmartOLT) usa SmartOLT, TR-069 si está activo y si no OMCI; inalámbrico usa siempre GenieACS. Sin precedencia por empresa; el único respaldo es la ONU sin TR-069 de SmartOLT hacia el ACS que la conoce (§10.2).
- **P2 · Wireless sin integraciones: sí, siempre.** `aprovisionamiento.wireless = true` cuando el conector de Iris admite 0.9.0; se quita la dependencia `ftth || tr069`. En la API sale `true` siempre (como el resto de `aprovisionamiento`, no se filtra por contrato: un Iris anterior a 0.9.0 no tiene `aprovisionar`). Los pasos que piden gestión salen `no_aplica`, como hoy. Es aditivo para Iris (ofrece activar en más casos): aviso en `a6.md`. El pedido de `aprovisionar` deja lugar a `wireless.antena_id` (opcional, reservado para el catálogo de antenas de A1; hoy Argos lo guarda en el pedido y no lo valida).
- **P4 · Perfiles por nombre: sí.** Argos lee los perfiles de autorización de SmartOLT (`GET /api/onu/get_authorization_presets?olt_id=`) con una ruta por instancia y OLT (§10.5) y el `PUT …/instancias/:id` acepta `perfiles[].authorization_preset_nombre` además del número (compatibilidad). El nombre queda guardado junto al número.
- **P5 · Aviso a Iris: no.** Como hoy: Iris se entera en su siguiente consulta.

## 10. TR-069 de SmartOLT (PM, 3 dic 2026)

Cambia P3 (ver «Respuestas del PM (3 dic 2026)»). Código: `apps/api/app/integraciones/equipos/tr069.ts`, `smartolt.ts` (adaptador), acciones `cambiar_wifi_equipo.ts`, `reiniciar_equipo.ts`, `restaurar_equipo.ts`; migración `1796276864115_alter_smartolt_tr069`. Pruebas: `tests/integraciones/equipos_smartolt_tr069.spec.ts`.

### 10.1 Qué ofrece de verdad la API de SmartOLT

Fuente: especificación oficial OpenAPI 3.0.3 «SmartOLT API 1.0», <https://www.smartolt.com/openapi.json> (actualizada el 1 dic 2026, leída el 3 dic 2026), sección «TR-069: change settings inside the ONU» y la descripción de cada ruta; documentación para personas en <https://api.smartolt.com/>; página de producto <https://smartolt.com/> («TR-069 ACS included») y guía <https://www.smartolt.com/setup_instructions_tr069.html>.

**Cómo se activa.** (1) Se crea un perfil TR-069 en SmartOLT (Settings › VPN & TR069) y se liga a la OLT; (2) se activa en la ONU con `POST /api/onu/enable_tr069/{id}` (`tr069_profile`, `tr069_interface`: `wan` \| `mgmt` \| `dhcp`); la mayoría de las OLT piden IP de gestión en la ONU. Solo cuenta un perfil **de SmartOLT (integrado)**: «A profile of an external TR-069 server does not count».

**Cómo se sabe si una ONU lo tiene.** `GET /api/onu/get_onu_details/{id}` → `tr069` (`Enabled` \| `Disabled`), `tr069_profile` (nombre) y `tr069_device_id` (se llena cuando la ONU ya se conectó al ACS de SmartOLT, «usually within a few minutes»). Los detalles **no dicen si el perfil es integrado o externo**: eso solo lo dice el `409 tr069_not_enabled_integrated` de las rutas TR-069. A nivel de **cuenta** no hay un dato en la API que diga «TR-069 activo» (sin confirmar): por eso Argos lo marca por instancia (`tr069`, §10.3).

| Uso | Ruta | Pide | Respuesta y límites |
| --- | --- | --- | --- |
| ¿TR-069 activo en la ONU? | `GET /api/onu/get_onu_details/{id}` | — | `tr069`, `tr069_profile`, `tr069_device_id`, `status`, `signal` (`Very good`/`Warning`/`Critical`), `wan_mode`, `mgmt_ip_mode`, `administrative_status`, `is_failed_resync_config`, `wifi_ports[]` (`port`, `band`, `ssid`, `reported_ssid`, `ssid_reported_at`) |
| Wi-Fi (SSID por banda) | `GET /api/onu/get_wifi_settings/{id}[?live=1]` | TR-069 integrado (si no, `409 tr069_not_enabled_integrated`) | `source` (`cached` \| `live`), `read_at` (hora de la cuenta, sin zona), `pending`, `warning`, `wifi_settings[]`: `port`, `band` (`2.4GHz`/`5GHz`), `primary`, `status` (`enabled`/`disabled`), `ssid`, `ssid_source`, `reported_ssid`, `ssid_reported_at`, `channel`, `channel_width` (`20MHz`…`320MHz`, `Auto`), `authentication_mode` (`WPA2`, `Auto`, `WPA3`, `Open-system`). **Nunca la clave.** Sin `live`, lo que SmartOLT guarda (lo lee de la ONU cada hora). `live=1`: una por ONU cada 60 s, 5 a la vez y 60 por minuto en la cuenta; si no lee, responde lo guardado con `warning` |
| Cambiar SSID o clave | `POST /api/onu/set_wifi_settings/{id}` | form `band` (`2.4` \| `5`), `ssid`, `password`; clave de API con escritura, TR-069 integrado, ONU ligada al ACS y en línea | Cambia el SSID **principal** de esa banda (con «Same SSID for 2.4 & 5 GHz», los dos). `response` = `WiFi settings changed on <puertos>…` o `…already match…`. El 200 no confirma que la ONU lo aplicó. **5 cambios por ONU y hora** (`429 wifi_settings_onu_limit`). SSID 1 a 32 sin `&` ni tildes; clave 8 a 32 ASCII imprimible. Errores: `tr069_device_not_connected`, `onu_offline`, `onu_busy` (409); `incorrect_band`, `invalid_ssid`, `invalid_password`, `nothing_to_change`, `wifi_band_not_found`, `wifi_mesh_backhaul_managed_by_cpe`, `ssid_required`, `password_required`, `duplicate_ssid_same_radio` (400) |
| Wi-Fi con claves guardadas | `GET /api/onu/get_onu_wifi_ports/{id}` | — | Igual que arriba **con la clave** que guarda SmartOLT, más `mode` y `vlan`. **Argos no la usa** (nunca lee claves) |
| Equipos conectados (LAN y Wi-Fi) | `GET /api/onu/get_onu_router_hosts/{id}` | TR-069 integrado y ONU en línea | `response.hostlist` (objeto por índice) con el `Hosts.Host` crudo de TR-069 (`HostName`, `IPAddress`, `MACAddress`, `Active`, `AddressSource`, `Layer2Interface`…) y `wifi_signal_dbm`. **Solo para diagnóstico** de una ONU; una llamada a la vez en la cuenta (`429 already_a_request_in_progress`); `400 tr069_unable_to_process_command` |
| Clave web de la ONU | `POST /api/onu/change_web_user_pass/{id}` | TR-069 integrado (`tr069_not_enabled_on_onu`) | `web_user` 5 a 16, `web_pass` 8 a 16 alfanuméricos. Argos no lo implementa (Q4) |
| WAN por TR-069 | `POST /api/onu/set_onu_wan_mode_pppoe/{id}` (y `_dhcp`, `_static_ip`) con `configuration_method=TR069`; `set_onu_wan_ip_version` | Perfil TR-069 de SmartOLT e IP de gestión (`tr069_mgmt_ip_required`) | Puede quedar `queued: true`. Argos no lo implementa (Q3) |
| Historial de estado | `GET /api/onu/get_onu_status_history/{id}` | — | Sale de la base de SmartOLT (no manda comandos a la OLT): 24 h por defecto o `from`/`to` hasta 365 días; `summary.online_percent`, `summary.seconds` (online, los, power_fail, offline, login, unknown), `summary.interruptions`, `periods[]` (`status`, `from`, `to`, `seconds`, `cause`) |
| Estado y señal en vivo | `GET /api/onu/get_onu_status/{id}`, `GET /api/onu/get_onu_signal/{id}` | — | Van a la OLT; SmartOLT pide no usarlos en sondeos (ya los usa A33) |
| Diagnóstico completo | `GET /api/onu/get_onu_full_status_info/{id}` | — | Texto crudo de la OLT (~5 s, «resource-intensive»). Argos no lo usa |
| Reiniciar | `POST /api/onu/reboot/{id}` | — | Por la OLT (OMCI); no necesita TR-069. `400` si la OLT no pudo |
| Restaurar de fábrica | `POST /api/onu/restore_factory_defaults/{id}` | — | Por la OLT |
| Resincronizar configuración | `POST /api/onu/resync_config/{id}` | — | Por la OLT. Argos no lo implementa (Q5) |
| Activar o apagar TR-069 | `POST /api/onu/enable_tr069/{id}`, `POST /api/onu/disable_tr069/{id}` | perfil ligado a la OLT | Argos no lo implementa (Q2) |
| Presets de configuración | `GET /api/onu/get_configuration_presets`, `POST /api/onu/apply_configuration_preset/{id}` | — | Con TR-069 activo, el preset manda WAN, VoIP, DNS, NTP, Wi-Fi… por TR-069. Argos no lo implementa |

**Solo en la web de SmartOLT (no en la API):** actualizar firmware, port forwarding, DHCP de la LAN, firewall, **prueba de velocidad** y el reinicio o la restauración **por TR-069** (cita: «Only in the SmartOLT web interface: firmware upgrade, port forwarding, the LAN DHCP server, the firewall, the speed test, and reboot or factory reset over TR-069»). **Ping, traceroute** y un listado de «problemas» del equipo: **sin confirmar**; no aparecen en la especificación. La pantalla «TR069 Stat» de la web muestra «todos los parámetros que la ONU reporta», pero no tiene ruta en la API.

**Límites de la cuenta** (introducción de la especificación): 1,000 llamadas por hora y 15 por segundo (pasarse bloquea todo 10 s); 5,000 por hora para las llamadas `async=1`; 429 con `Retry-After`, `violation_type` (`per_hour`, `per_10min`, `per_second`) y `response_code: rate_limit_exceeded`; cabeceras `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`. Algunas rutas tienen su propio límite (arriba).

### 10.2 Fuente por servicio y equipo (PM: «pueden coexistir ambos»)

En una misma empresa conviven el TR-069 de SmartOLT y GenieACS. **La tecnología decide la fuente** (PM: «Si es SmartOLT, se sobreentiende que es fibra»): FTTH, es decir todo lo que se gestiona por SmartOLT, usa SmartOLT (su TR-069 si está activo en la ONU; si no, solo lo que SmartOLT hace por OMCI); lo inalámbrico usa siempre el GenieACS de la empresa. No hay regla de precedencia por empresa. El **único respaldo** es una ONU FTTH sin TR-069 de SmartOLT que pasa a GenieACS, solo si la empresa tiene ACS operativo y el ACS conoce el equipo. Se elige por servicio y equipo (`resolverFuente` en `tr069.ts`); `fuente` de `GET /servicios/:id/equipo/gestion` sigue esta regla:

| Equipo del servicio | Fuente |
| --- | --- |
| ONU en SmartOLT (servicio FTTH), su instancia operativa con `tr069` y la ONU con TR-069 activo (o aún sin leer) | `smartolt_tr069` |
| Esa ONU sin TR-069 de SmartOLT (`tr069 = Disabled` o perfil no integrado), la empresa con ACS operativo **y** el ACS conoce el equipo (`acs_device_id`) | `acs` (respaldo) |
| Esa ONU sin lo anterior | `smartolt_omci`: estado, señal, reinicio y restauración por la OLT; sin Wi-Fi |
| `cpe_wireless` o `router_tr069` (servicio inalámbrico), o cualquier equipo que solo está en el ACS | `acs` |
| Ninguno | null (`409 equipo_sin_gestion`) |

La lectura que decide (`get_onu_details`) se hace en cada operación que escribe en la ONU; lo último leído queda en `integraciones.equipos_servicio.smartolt_tr069` (`activo`, `sin_conexion`, `apagado`, `no_integrado`) y `smartolt_tr069_leido_en`, solo para mostrarlo sin llamar a nadie (no es una caché que decida; regla 5).

### 10.3 Modelo

- `integraciones.smartolt_instancias.tr069` boolean NOT NULL DEFAULT false: la cuenta usa su TR-069 integrado. **Se detecta sola** (Q1, PM 3 dic 2026): cuando una ONU de la cuenta dice `tr069 = Enabled` con `tr069_device_id` y su `get_wifi_settings` responde (o un `set_wifi_settings` sale bien), la acción de sistema `smartolt.detectar_tr069` la enciende (fila en `audit.acciones` con la evidencia, diff en `audit.cambios`, `equipos.config_cambiada` con `accion: tr069_detectada`). También se pone a mano (`POST`/`PUT …/instancias`, campo `tr069`).
- `smartolt_instancias.tr069_bloqueado` boolean: **apagarla a mano se queda**: `tr069: false` por la API pone `tr069_bloqueado = true` y la detección ya no la enciende; `tr069: true` a mano lo quita. Los dos cambios quedan en `audit.cambios`.
- `smartolt_instancias.tr069_perfil` (nombre del perfil TR-069 en SmartOLT, ligado a la OLT) y `tr069_interfaz` (`wan`, `mgmt`, `dhcp`; null = la de la OLT): con perfil y sin apagado a mano, Argos llama a `enable_tr069` en cada ONT que aprovisiona (Q2). Con perfil, la cuenta cuenta como «usa TR-069» aunque la marca aún no se haya detectado (`usaTr069`).
- `smartolt_instancias.pppoe_por_tr069` boolean DEFAULT false: PPPoE de la ONU por el TR-069 de SmartOLT al aprovisionar, para empresas **sin ACS** (Q3). Por defecto apagado: se enciende por cuenta, como `pppoe_por_acs` en el ACS.
- `integraciones.equipos_servicio.smartolt_tr069`, `smartolt_tr069_leido_en` (arriba).
- `integraciones.equipos_perfiles.authorization_preset_nombre` text NULL (P4).

### 10.4 Capacidades y aprovisionamiento

| Marca | Regla |
| --- | --- |
| `equipos.wifi` | el ACS operativo **o** una instancia operativa con `tr069` que vea la empresa (al menos una fuente maneja el Wi-Fi de algún tipo de equipo) |
| `equipos.estado_equipo` | sin cambios: `ftth \|\| tr069` |
| `aprovisionamiento.wireless` | siempre `true` (P2). Como el resto de `aprovisionamiento`, no depende del contrato: un Iris anterior a 0.9.0 no tiene `aprovisionar` |
| `aprovisionamiento.ftth` / `tr069` | sin cambios |

`aprovisionar` elige la fuente del Wi-Fi por tecnología al aceptar y la guarda en el pedido (`equipo.wifi_por`, interno): una `ont` con `wifi` va por el TR-069 de SmartOLT si su instancia (la de §4.2, o alguna operativa visible si aún no se sabe) tiene `tr069`; si no, por el ACS. Un `cpe_wireless` o `router_tr069` con `wifi` va por el ACS. Sin ninguna: `422 wifi_no_disponible` (o `capacidad_no_disponible` con 0.14.3). Si solo queda SmartOLT, el `wifi` se valida con sus reglas al aceptar (`422 wifi_invalido`).

En el worker, paso `wifi` por SmartOLT: lee `get_onu_details`; con TR-069 activo, `set_wifi_settings` en 2.4 GHz y en 5 GHz (una ONU sin 5 GHz responde `wifi_band_not_found` y se sigue). Recién autorizada, la ONU tarda minutos en conectarse al ACS de SmartOLT (`sin_conexion`, `tr069_device_not_connected`, `onu_offline`, `onu_busy`): se reintenta con la causa `acs_sin_respuesta` (30 s, 1, 2 y 4 min). Si la ONU no tiene el TR-069 de SmartOLT y la empresa tiene ACS, el paso sigue por el ACS (respaldo; `wifi_por: acs` en la auditoría); sin ACS, falla `acs_sin_respuesta` con `reintentable: true`.

### 10.5 API (todo en `packages/contracts`; solo el panel: el token de Iris recibe `403 solo_panel`)

| Método y ruta | Permiso = acción | Qué hace |
| --- | --- | --- |
| `GET /servicios/:id/equipo/gestion` | `servicios.ver_equipo` | además: `fuente` (`smartolt_tr069` \| `acs` \| `smartolt_omci` \| null) y `tr069 { smartolt, estado_onu, leido_en }`. Sigue sin llamar a nadie |
| `GET /servicios/:id/equipo/tr069?vivo=` | `servicios.ver_equipo` | `DiagnosticoTr069`: `fuente`, `instancia`, `onu { modelo, generica, estado, senal, tr069, perfil_tr069, wan }`, `capacidades { wifi, bandas[], puertos_lan, catv, telefono }` y `url_smartolt` (§10.12), `wifi { lectura, leido_en, pendiente, aviso, redes[] }` (nunca la clave), `historial` (24 h), `problemas[]`. Llamadas: `get_onu_details` y, con TR-069 activo, `get_wifi_settings` (`live=1` con `vivo`) y `get_onu_status_history` |
| `GET /servicios/:id/equipo/hosts` | `servicios.ver_equipo` | `get_onu_router_hosts`: `{ data: HostEquipo[] }` (nombre, ip, mac, activo, interfaz, origen_direccion, senal_wifi_dbm). Solo `smartolt_tr069`; una lectura por servicio cada 60 s (`429 lectura_reciente`) |
| `POST /servicios/:id/equipo/wifi` | `servicios.cambiar_wifi_equipo` | `{ banda: '2.4' \| '5' \| 'ambas', ssid?, clave? }` en el acto por la fuente del equipo; `WifiEquipoCambiado { fuente, puertos[], sin_cambios, aviso }`. `409 equipo_fuera_de_linea`, `409 equipo_ocupado`, `409 equipo_sin_gestion`, `422 wifi_invalido`, `429 demasiados_cambios_wifi` |
| `POST /servicios/:id/equipo/reiniciar` | `servicios.reiniciar_equipo` | `reboot` por la OLT; `AccionEquipo { accion, encolada, mensaje }` |
| `POST /servicios/:id/equipo/restaurar` | `servicios.restaurar_equipo` | `{ confirmar: true, motivo }` (`422 confirmacion_requerida`; sin `motivo`, `422` en el campo); `restore_factory_defaults`. Admin y técnico (Q8); el motivo queda en `audit.acciones` |
| `GET /integraciones/smartolt/instancias/:id/olts/:olt_id/perfiles` | `smartolt.ver` | P4: los presets de autorización de esa OLT leídos de SmartOLT (una llamada, cuenta en el presupuesto) |
| `POST /servicios/:id/equipo/reaplicar` | `servicios.reaplicar_equipo` | Q5: «Volver a aplicar configuración», `resync_config`; `AccionEquipo` (`accion: reaplicar`). Admin, soporte y técnico |
| `POST /servicios/:id/equipo/clave-web` | `servicios.cambiar_clave_onu` | Q4: `{ usuario?, clave? }` → `{ cambiado: true }`. Solo admin y técnico; Argos no guarda la clave (`***` en la auditoría) |
| `GET /integraciones/smartolt/instancias/:id/tipos-onu` | `smartolt.ver` | §10.10: el catálogo guardado de tipos de ONU de la cuenta |
| `POST /integraciones/smartolt/instancias/:id/tipos-onu/sincronizar` | `smartolt.sincronizar_tipos_onu` | §10.10: `get_onu_types` a pedido (una llamada) |
| `GET /integraciones/smartolt/equipos?modelo=&generica=&sin_catv=` | `servicios.ver_equipo` | §10.10: las ONU de la empresa con su modelo y lo que puede cada una, por cursor |

Errores de SmartOLT para la persona (`problemaDeSmartOlt`): perfil no integrado → `409 equipo_sin_gestion`; `onu_offline`, `tr069_device_not_connected`, `tr069_unable_to_process_command` → `409 equipo_fuera_de_linea`; `onu_busy`, `already_a_request_in_progress` → `409 equipo_ocupado`; `wifi_settings_onu_limit` → `429 demasiados_cambios_wifi` (`Retry-After: 3600`); validaciones → `422 wifi_invalido`; otro 429 → `429 smartolt_limite`; 403 → `403 smartolt_acceso_negado`; sin respuesta → `503 equipo_sin_respuesta`.

Permisos nuevos (migración `1796276864115`): `servicios.cambiar_wifi_equipo` y `servicios.reiniciar_equipo` (`admin`, `soporte`, `tecnico`), `servicios.restaurar_equipo` (`admin`, `tecnico`). Migración `1796313756809`: `servicios.cambiar_clave_web_equipo` (`admin`, `tecnico`), `servicios.resincronizar_equipo` (`admin`, `soporte`, `tecnico`) y `smartolt.sincronizar_tipos_onu` (`admin`); la migración `1796337052218` (tarjeta «Equipo», 3 dic 2026) los renombra a `servicios.cambiar_clave_onu` y `servicios.reaplicar_equipo` en roles y tokens. Todas las acciones sobre la ONU aceptan `Idempotency-Key`. `equipo.accion_realizada.accion` suma `reaplicar` y `cambiar_clave_onu`; `equipos.config_cambiada.accion` suma `tr069_detectada`. Evento nuevo `equipo.accion_realizada` (`servicio_id`, `empresa_id`, `cliente_id`, `accion`: `cambiar_wifi` \| `reiniciar` \| `restaurar`, `fuente`, `encolada`; nunca SSID ni clave; no va a Iris).

A35 (`POST /servicios/:id/wifi`, Iris) acepta un equipo con cualquiera de las dos fuentes y `equipos.aplicar_wifi` decide al aplicar: SmartOLT TR-069 (2.4 y 5 GHz) o el ACS. `equipo.wifi_resuelto` no cambia de forma. Con solo SmartOLT, el SSID y la clave se validan con sus reglas al aceptar.

### 10.6 Problemas (derivados por Argos)

La API no tiene una lista de «problemas» (sin confirmar). Argos los deriva de lo que sí da (`problemasDe`), con `codigo`, `severidad` (`critico` \| `aviso` \| `info`) y `mensaje`:

| Código | Severidad | De |
| --- | --- | --- |
| `onu_los`, `onu_sin_energia`, `onu_fuera_de_linea` | crítico | `status` de `get_onu_details` (`LOS`, `Power fail`, otro distinto de `Online`) |
| `onu_deshabilitada` | aviso | `administrative_status = Disabled` |
| `senal_critica` / `senal_baja` | crítico / aviso | `signal` (`Critical` / `Warning`) |
| `resync_fallido` | aviso | `is_failed_resync_config` |
| `tr069_apagado`, `tr069_no_integrado`, `tr069_sin_conexion` | aviso | cuenta con `tr069` y la ONU sin TR-069, con perfil externo o sin sesión en el ACS |
| `wifi_cambio_pendiente` | info | `pending` de `get_wifi_settings` |
| `wifi_sin_lectura_en_vivo` | info | `warning` de `get_wifi_settings` |
| `wifi_red_apagada` / `wifi_sin_clave` | aviso | SSID principal `disabled` / `Open-system` |
| `caidas_24h` | aviso | `interruptions ≥ 3` en `get_onu_status_history` |

### 10.7 Presupuesto de llamadas por cuenta (regla 14)

Toda llamada a SmartOLT pasa por `presupuesto()` (`smartolt.ts`): un contador en Redis por cuenta (hash de la URL) y hora (`<COLAS_PREFIJO>:limite:smartolt:<cuenta>:hora`), compartido por todas las copias de la API y del worker. Pasado `SMARTOLT_PRESUPUESTO_HORA` (900 por defecto) Argos no llama (`429 smartolt_limite`, código interno `presupuesto_argos`). Si SmartOLT responde 429 por el límite de la cuenta, la cuenta queda frenada los `retry_after` segundos (máximo una hora; código interno `freno_smartolt`). Si Redis no responde, se llama igual (queda en el log). Cada llamada queda en `audit.red` (`tipo smartolt`), con `password`, `token` y claves como `***`; la cabecera `X-Token` nunca se guarda.

### 10.8 Preguntas (PM) — respondidas el 3 dic 2026 (abajo, «Respuestas»)

- **Q1 · Marca `tr069` por cuenta.** La API no dice si una cuenta tiene el TR-069 integrado activo: Argos lo marca a mano por instancia (por defecto **no**). ¿Así, o se enciende sola la primera vez que una ONU de la cuenta responde `tr069 = Enabled`?
- **Q2 · Activar TR-069 desde Argos.** SmartOLT permite `enable_tr069` con el nombre del perfil. ¿Argos lo activa al aprovisionar una ONT (con un perfil por instancia), o se deja al perfil de autorización y a la web de SmartOLT?
- **Q3 · PPPoE por SmartOLT.** `set_onu_wan_mode_pppoe` con `configuration_method=TR069` pondría el usuario y la clave PPPoE sin ACS. ¿Lo hacemos para empresas sin ACS (hoy el «PPPoE por ACS» es solo del ACS)?
- **Q4 · Clave web de la ONU.** ¿Exponemos `change_web_user_pass` (cambiar el usuario y la clave de la página de la ONU)?
- **Q5 · Resincronizar.** ¿Un botón «Resincronizar configuración» (`resync_config`) cuando aparece `resync_fallido`?
- **Q6 · Restaurar de fábrica.** ¿Lo dejamos a `admin` y `tecnico` (hoy) o solo `admin`?
- **Q7 · Lo que solo está en la web de SmartOLT** (firmware, prueba de velocidad, reinicio por TR-069): ¿un enlace directo a la ONU en SmartOLT (`https://<subdominio>.smartolt.com/onu/details/<id>`) desde la ficha?

**Respuestas (PM, 3 dic 2026): aprobadas las 7 recomendaciones.**

- **Q1:** se detecta sola; se puede apagar a mano y el apagado se queda (§10.3). Los dos cambios se auditan.
- **Q2:** al aprovisionar una ONT de una cuenta que usa el TR-069 de SmartOLT, `enable_tr069` con el perfil de la instancia. Si falla no tumba la instalación: queda en la auditoría.
- **Q3:** sí, PPPoE por `set_onu_wan_mode_pppoe` con `configuration_method=TR069` para empresas sin ACS, con `pppoe_por_tr069` en la cuenta. SmartOLT solo acepta usuario y clave con letras y dígitos (hasta 64): si no, el paso `equipo` falla con un texto claro (`reintentable`). La clave va como `***` en `audit.red`.
- **Q4:** sí, `servicios.cambiar_clave_onu` (antes `servicios.cambiar_clave_web_equipo`), **solo personal** (admin y técnico): nunca el portal ni Iris (403 `solo_panel`; el permiso no está en los alcances del token de Iris). La clave nunca se guarda ni se registra (`***`).
- **Q5:** sí, «Volver a aplicar configuración»: `servicios.reaplicar_equipo` (antes `servicios.resincronizar_equipo`; admin, soporte, técnico) con `resync_config`, en `POST /servicios/:id/equipo/reaplicar`.
- **Q6:** restaurar de fábrica para admin y técnico (sin cambios). Tableros del 3 dic (Q8): nivel 3, con `motivo` obligatorio.
- **Q7:** sí: `smartolt.enlace_onu` en `GET /servicios/:id/equipo/gestion` y `url_smartolt` en `GET /servicios/:id/equipo/tr069`, solo la URL de la ONU en el subdominio de su cuenta, nunca el token.

### 10.9 Lo que debe mostrar el panel (cuando haya diseño; la tarjeta «Equipo» completa está en §10.11)

Ficha del servicio › Equipo: la fuente (`smartolt_tr069` «TR-069 de SmartOLT», `acs` «ACS», `smartolt_omci` «SmartOLT sin TR-069») con su estado TR-069; una tarjeta Wi-Fi por banda (SSID, canal, ancho, seguridad, encendida, «leído hace…», aviso de cambio pendiente) con «Leer ahora» (`vivo`) y «Cambiar nombre o clave» (formulario corto: banda, SSID, clave; reglas de SmartOLT a la vista); la lista de problemas con icono, texto y color por severidad; el historial de 24 h (porcentaje en línea y caídas); «Ver equipos conectados» a pedido (tabla con nombre, IP, MAC, cable o Wi-Fi y señal; aviso de una lectura por minuto); botones «Reiniciar» y «Restaurar de fábrica» (este con confirmación escrita). Configuración › SmartOLT: el interruptor «Usar el TR-069 de SmartOLT» por instancia, y en los perfiles por OLT y plan un selector de presets por nombre (P4) en vez del número. Errores con «Reintentar» y nunca datos inventados.

### 10.10 Tipos de ONU y lo que puede cada modelo (PM, 3 dic 2026)

Pedido del PM: tener en cuenta lo que puede cada tipo o modelo de ONU (perfil «genérico», el modelo, si tiene CATV).

**Lo que da SmartOLT** (especificación oficial, <https://www.smartolt.com/openapi.json>): `GET /api/system/get_onu_types` (y `GET /api/system/get_onu_types_by_pon_type/{pon_type}`) → `response[]`: `id`, `name`, `pon_type` (`gpon` \| `epon`), `capability` (`Bridging` \| `Bridging/Routing`), `ethernet_ports`, `wifi_ports` (número de SSID), `voip_ports`, `catv` (`"0"`/`"1"`), `allow_custom_profiles` (`"0"`/`"1"`) y la distribución de bandas (`wifi_radios`: null, 1 o 2; `wifi_5g_first_slot`, `wifi_first_radio_band`, `wifi_ssid_bands`). Además `POST /api/system/add_onu_type` y `GET /api/system/get_onu_type_image/{id}` (Argos no los usa). La ONU dice su tipo en `onu_type_name` (`get_onu_details`, `get_onus_details_by_sn`, `unconfigured_onus`). `enable_catv` responde 400 «CATV not supported by ONU-Type».

**Sin confirmar** (no está en la especificación): un campo que diga «genérico» y si un tipo admite TR-069 o configurar Wi-Fi. Argos los **deduce** y lo dice en el esquema:
- `generica`: el nombre del tipo dice «generic» / «genérica»;
- `wifi`: `wifi_ports > 0` y no genérica;
- `tr069` y `pppoe`: `capability` con `Routing` y no genérica.

**Dónde se guarda:** `integraciones.smartolt_tipos_onu` (`instancia_id`, `smartolt_id`, `nombre`, `pon_type`, `capacidad`, `puertos_ethernet`, `ssids_wifi`, `puertos_voip`, `catv`, `perfiles_propios`, `wifi_radios`, `generica`, `presente`, `sincronizado_en`; único por instancia e id). Se lee al **probar** la cuenta (una llamada más; si falla, la prueba vale igual) y a pedido (`POST …/tipos-onu/sincronizar`); nunca por sondeo, siempre en el presupuesto. El tipo de la ONU de cada servicio queda en `equipos_servicio.smartolt_onu_tipo` (al autorizarla, al descubrirla y en cada lectura de `get_onu_details`) y se liga al catálogo **de su cuenta** por nombre, sin mayúsculas. Un tipo que no está en el catálogo es **desconocido**: todo `null` y Argos no bloquea nada (queda el respaldo reactivo, p. ej. `catv_no_soportado`).

**Antes de actuar:**

| Dónde | Regla |
| --- | --- |
| `aprovisionar` (panel e Iris §12.2) con `equipo.modelo` de un tipo conocido | servicio con cable y modelo sin CATV → `422 onu_sin_catv` (código nuevo, aditivo para Iris; `extensions`: `capacidad`, `modelo`, `generica`); `wifi` con un modelo sin Wi-Fi o genérico → `422 wifi_no_disponible` (o `capacidad_no_disponible` con 0.14.3), los códigos de siempre |
| Worker de `aprovisionar` (el tipo lo dice SmartOLT al encontrar la ONU) | cable y modelo sin CATV → `fallido` antes de autorizar, causa `otro` con el texto; Wi-Fi en un modelo sin Wi-Fi → paso `wifi` fallido; modelo genérico o sin ruteo → no se llama `enable_tr069` ni PPPoE por TR-069 (queda en la auditoría) |
| `POST …/equipo/wifi`, `…/clave-web` | modelo sin Wi-Fi / sin TR-069 o genérico → `422 onu_sin_capacidad` sin llamar a SmartOLT |
| A35 (`POST /servicios/:id/wifi`, Iris) | un modelo sin Wi-Fi no va por SmartOLT: sin ACS → `409 equipo_sin_gestion` (código de siempre) |
| Agregar el componente `cable` a un servicio (A1, `core`) | `exigirCatvDeServicio(servicio_id)` de `#integraciones/equipos/tipos_onu` → `422 onu_sin_catv` (pedido a A1 en `a6.md`) |

**Lectura:** `GET /servicios/:id/equipo/gestion` → `equipo.capacidades` (`CapacidadesOnu`: `conocido`, `modelo`, `generica`, `catv`, `wifi`, `tr069`, `pppoe`, `voip`, `puertos_ethernet`, `ssids_wifi`, `puertos_voip`, `capacidad`); `GET /integraciones/smartolt/instancias/:id/tipos-onu` (catálogo); `GET /integraciones/smartolt/equipos` (lista filtrable por `modelo`, `generica` y `sin_catv`).

### 10.11 La tarjeta «Equipo» de la ficha del servicio (para el diseño)

Todo sale de `GET /servicios/:id/equipo/gestion` (sin llamar a nadie) salvo lo marcado «en vivo».

1. **Encabezado:** tipo de equipo (ONT, router TR-069, CPE), **modelo** y la marca «Genérica» si aplica; serie y MAC; la **fuente** («TR-069 de SmartOLT», «ACS», «SmartOLT sin TR-069») con el estado TR-069 de la ONU (activo, sin conexión al ACS, apagado, perfil no integrado) y hace cuánto se leyó.
2. **Lo que puede este modelo** (`equipo.capacidades`): CATV, Wi-Fi (con número de SSID), puertos Ethernet, VoIP, TR-069/PPPoE. Modelo desconocido: «Modelo no está en el catálogo de SmartOLT» y un enlace a «Leer tipos de ONU».
3. **Dónde está:** cuenta (instancia) de SmartOLT, OLT de Argos y de SmartOLT, puerto PON, perfil de autorización (nombre si se eligió por nombre); botón **«Abrir en SmartOLT»** (`smartolt.enlace_onu`), para firmware y prueba de velocidad.
4. **Estado en vivo** (`GET /servicios/:id/equipo`, A33): en línea, señal rx/tx, último contacto.
5. **Wi-Fi** (en vivo, `GET …/equipo/tr069`; solo si `capacidades.wifi` no es `false` y la fuente tiene Wi-Fi): una tarjeta por banda con SSID, canal, ancho, seguridad, encendida; «Leer ahora» (`vivo=true`) y aviso de cambio pendiente; botón «Cambiar nombre o clave» (`servicios.cambiar_wifi_equipo`).
6. **Problemas** (en vivo, `problemas[]`): icono, texto y color por severidad; con `resync_fallido`, botón **«Volver a aplicar configuración»** (`servicios.reaplicar_equipo`).
7. **Historial 24 h:** porcentaje en línea y caídas.
8. **Equipos conectados** a pedido (`GET …/equipo/hosts`): nombre, IP, MAC, cable o Wi-Fi y señal; aviso de una lectura por minuto.
9. **Acciones** (cada una con su permiso; se ocultan si la fuente o el modelo no lo permiten): Reiniciar, Restaurar de fábrica (confirmación escrita), **Cambiar clave web de la ONU** (solo admin y técnico; nunca muestra la clave actual).
10. Errores con «Reintentar» y nunca datos inventados; con el token de Iris o en el portal del cliente nada de esto aparece.


### 10.12 Tarjeta «Equipo» aprobada (tableros `Pend1203Equipo*`, PM 3 dic 2026)

Lo que la tira del equipo necesita y no estaba en §10.5 sale de `GET /servicios/:id/equipo/tr069`:

| Campo | Qué es |
| --- | --- |
| `onu.modelo` | el tipo de ONU que dice SmartOLT (`onu_type_name`) |
| `onu.generica` | `true`: tipo genérico («Genérica» en ámbar); `null`: no se sabe |
| `capacidades.wifi` | del catálogo de la cuenta (`get_onu_types`): `true`, `false` o `null` (no se sabe) |
| `capacidades.bandas[]` | `2.4` y/o `5`: por `wifi_radios` del tipo; lo leído del Wi-Fi de la ONU manda. Vacía = sin Wi-Fi o no se sabe |
| `capacidades.puertos_lan` | `ethernet_ports` del tipo |
| `capacidades.catv` | `catv` del tipo |
| `capacidades.telefono` | `voip_ports > 0` |
| `url_smartolt` | la ONU en la web de su cuenta («Abrir en SmartOLT»); nunca lleva el token |

Una genérica o un modelo que la cuenta no conoce: todas las capacidades en `null` y `bandas` vacía (Q7: «no se sabe», nunca un Wi-Fi inventado); el Wi-Fi de una genérica no se lee.

Acciones de «Más acciones» (todas con `Idempotency-Key`, auditoría y `equipo.accion_realizada`; solo el panel):

| Acción | Ruta | Permiso | Roles |
| --- | --- | --- | --- |
| Volver a aplicar configuración (Q5) | `POST /servicios/:id/equipo/reaplicar` | `servicios.reaplicar_equipo` | admin, soporte, técnico |
| Reiniciar | `POST /servicios/:id/equipo/reiniciar` | `servicios.reiniciar_equipo` | admin, soporte, técnico |
| Cambiar usuario y clave de la ONU (Q4) | `POST /servicios/:id/equipo/clave-web` | `servicios.cambiar_clave_onu` | admin, técnico. Nunca el cliente ni Iris; Argos no guarda la clave |
| Restaurar de fábrica (Q8) | `POST /servicios/:id/equipo/restaurar` `{ confirmar: true, motivo }` | `servicios.restaurar_equipo` | admin, técnico |


### 10.13 Gestión integrada: volver a aprovisionar, desaprovisionar y niveles (PM, 4 dic 2026)

Tarjeta «Equipo» integrada (`Pend1203EquipoGestion`): pestañas Estado y Configuración, y en «Más acciones» aprovisionar, **volver a aprovisionar**, **desaprovisionar** y cambiar el equipo en comodato. Todo por servicio (su ONU); solo el panel (token de Iris: `403 solo_panel`); `Idempotency-Key`, auditoría y `equipo.accion_realizada`.

| Acción | Ruta | Permiso | Roles | Qué hace en SmartOLT |
| --- | --- | --- | --- | --- |
| Volver a aprovisionar | `POST /servicios/:id/equipo/reaprovisionar` `{ serie?, motivo? }` | `servicios.reaprovisionar_equipo` | admin, técnico | ONU aún autorizada y otra serie → `POST /api/onu/update_sn/{id}` (`new_sn`; la nueva toma la configuración) → `modo: cambiar_onu`. ONU que ya no está → `unconfigured_onus` + `authorize_onu` con el perfil de su OLT y el plan, mismo id externo → `modo: autorizar` |
| Desaprovisionar | `POST /servicios/:id/equipo/desaprovisionar` `{ confirmar: true, motivo }` | `servicios.desaprovisionar_equipo` | admin, técnico | `POST /api/onu/delete/{id}`. El cliente se queda sin internet. Argos guarda serie y cuenta y olvida el id externo |

Respuestas: `ReaprovisionarEquipo { accion, modo, serie, serie_anterior, mensaje, comodato }` y `DesaprovisionarEquipo { accion, ya_no_estaba, mensaje, comodato }`. Errores: `409 equipo_ya_autorizado` (misma serie y autorizada: es «Volver a aplicar»), `equipo_no_encontrado`, `equipo_en_uso`, `perfil_sin_mapear`, `equipo_sin_gestion`; `422` en `serie` (formato de SmartOLT: 12 mayúsculas o dígitos, o MAC; o lo que diga `update_sn`), `onu_sin_capacidad` (cable y modelo sin CATV), `motivo`, `confirmacion_requerida`. **El comodato no se mueve aquí**: `comodato { unidad_id, serie, estado, coincide }` sale de la lectura pública de inventario; con `coincide: false` el panel ofrece «Cambiar el equipo en comodato…» (`POST /servicios/:id/equipos/cambiar`, `servicios.cambiar_equipo`). Desaprovisionar no cambia el estado del servicio ni el comodato.

**Niveles (`DiagnosticoTr069.senal`).** Qué da la especificación oficial (`https://www.smartolt.com/openapi.json`, revisada el 4 dic 2026):

| Endpoint | Da | Cuándo lo usa Argos |
| --- | --- | --- |
| `get_onu_details` | `signal` (Very good / Warning / Critical), `signal_1490` (recepción en la ONU), `signal_1310` (recepción en la OLT); lo guardado por SmartOLT | cada lectura del diagnóstico (ya se llamaba) |
| `get_onu_signal` | lo mismo, fresco: `onu_signal`, `onu_signal_1490`, `onu_signal_1310`, `onu_signal_value` | no lo usa en el diagnóstico (daría lo mismo que el anterior) |
| `get_onu_full_status_info` | **texto** de la consola de la OLT (~5 s, en vivo). El único ejemplo (Huawei) trae `Rx optical power(dBm)`, `Tx optical power(dBm)`, `Temperature(C)`, `OLT Rx ONT optical power(dBm)` y `CATV Rx optical power(dBm)` (potencia **óptica** de CATV), además de MAC, IP y WAN | solo con `vivo=true` («Leer ahora»), uno por servicio y minuto; nunca en sondeo |

**No existen** en la API para una ONU: voltaje, corriente de polarización y nivel de RF de CATV (dBmV); el voltaje y la temperatura de la especificación son de la OLT (`get_olt_uptime_and_env_temperature`). Por eso el contrato **no** tiene un campo de RF de CATV (se quitó `catv_rf_dbmv` el 4 dic: el cliente tipado lo perdía y SmartOLT nunca lo da). **Sin confirmar:** el texto de otras marcas (ZTE, etc.): Argos lee solo las etiquetas del ejemplo y deja en null lo que no reconoce. Nunca devuelve el texto crudo.

`senal { calidad, rx_onu_dbm, rx_olt_dbm, tx_dbm, temperatura_c, catv_rx_dbm, estados, limites, lectura: guardada | vivo, leido_en, aviso }` (`estados` y `limites`: §10.14); null sin ONU en SmartOLT. Los usuarios conectados siguen en `GET /servicios/:id/equipo/hosts`.


### 10.14 Límites de la señal por empresa y tecnología (PM, 4 dic 2026)

PM: «los limites pueden ser configurables, ademas como base es segun el estandar» y «en antenas es otro estándar». Los límites son **por empresa y por tecnología** (CLAUDE.md §14) y los aplica **el servidor**: el diagnóstico, los problemas y cualquier alerta usan el mismo cálculo; el panel no lleva límites propios.

**Tabla** `integraciones.limites_senal`: `empresa_id` (null = los de fábrica globales, sembrados por la migración `1796347600817`), `tecnologia` (`fibra` \| `inalambrico`), `perfil`, `valores` (jsonb), `version`. Efectivos = los de la empresa → los globales → los de fábrica del código (`origen`: `empresa` \| `global` \| `fabrica`).

**Tecnología del servicio:** puerto PON → `fibra`; antena → `inalambrico`. Mientras no esté el catálogo de antenas de A1 (`contratos/antenas.md`), Argos la deduce del equipo: `ont` → fibra, `cpe_wireless` → inalámbrico (`tecnologiaDelServicio`). Cuando llegue, se elige por el punto de acceso.

**Fibra** (perfiles `clase_b_plus` de fábrica, `clase_c_plus`, `personalizado`). Recepción: bajo `min` es `mal`, entre `min` y `min + aviso_margen` es `aviso`, sobre `max` es `saturada`; transmisión fuera de `min`..`max` es `aviso`; temperatura desde `aviso` es `aviso` y desde `critico` es `mal`.

| Nivel | B+ (fábrica) | C+ | Fuente |
| --- | --- | --- | --- |
| Recepción en la ONU (1490 nm) | −27 a −8 dBm, aviso 2 dB | −30 a −8 dBm, aviso 2 dB | ITU-T G.984.2 (B+: Enmienda 1; C+: Enmienda 2): sensibilidad mínima y sobrecarga del receptor de la ONU |
| Recepción en la OLT (1310 nm) | −28 a −8 dBm, aviso 2 dB | −32 a −12 dBm, aviso 2 dB | ídem, receptor de la OLT |
| Transmisión de la ONU (1310 nm) | +0.5 a +5 dBm | +0.5 a +5 dBm | ídem, potencia media lanzada de la ONU |
| Temperatura de la ONU | aviso 60, crítico 70 °C | igual | **No** es de G.984.2: tablero aprobado por el PM (rango de operación habitual de las ONU) |
| CATV óptico (1550 nm) | −10 a +2 dBm, aviso 2 dB (bien desde −8) | igual | **No** es de G.984.2: tablero aprobado por el PM (receptor de un overlay CATV) |

El margen de aviso de 2 dB es de Argos (no del estándar). Con un perfil de clase solo se editan temperatura y CATV; con `personalizado`, todo.

**Inalámbrico** (perfiles `estandar` de fábrica, `personalizado`). Más es mejor: desde `bien` es `bien`, entre `mal` y `bien` es `aviso`, bajo `mal` es `mal`.

| Nivel | Fábrica | Fuente |
| --- | --- | --- |
| Señal del cliente (RSSI) | bien ≥ −65 dBm, aviso −65 a −75, mal < −75 | Sin estándar formal para punto a multipunto: umbrales de uso común en las guías de alineación de los fabricantes (Ubiquiti airMAX, MikroTik Wireless) |
| SNR | bien ≥ 25 dB, aviso 15 a 25, mal < 15 | ídem |
| Calidad del enlace (CCQ o equivalente) | bien ≥ 80 %, aviso 60 a 80, mal < 60 | ídem |
| Piso de ruido | informativo, sin estado | — |

**API** (empresa activa):

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /integraciones/equipos/limites-senal?tecnologia=` | `servicios.ver_equipo` | `{ data: LimitesSenal[] }`, uno por tecnología: `tecnologia`, `perfil`, `origen`, `version` (0 = la empresa no tiene los suyos), `valores`, `actualizado_en` |
| `POST /integraciones/equipos/limites-senal` | `limites_senal.cambiar` (admin) | `{ tecnologia, version, perfil, valores? }`. 409 `conflicto_version`; 422 por perfil de otra tecnología, nivel ajeno, nivel fijo del perfil o rangos sin sentido |
| `POST /integraciones/equipos/limites-senal/restablecer` | `limites_senal.restablecer` (admin) | `{ tecnologia, version }`: vuelve a los de fábrica |

Las dos escrituras dejan el diff por campo en `audit.cambios` (`entidad_tipo: limites_senal`) y emiten `equipos.config_cambiada` con `sistema: senal`, `accion: limites_senal`, `instancia_id: null`, `campos: ['limites_senal', …niveles que cambiaron]` y `tecnologia`.

**Diagnóstico:**

- Fibra (`GET /servicios/:id/equipo/tr069`): `senal.estados { rx_onu, rx_olt, tx, temperatura, catv_rx }` (`bien` \| `aviso` \| `mal` \| `saturada` \| null sin valor) y `senal.limites { tecnologia, perfil, origen, valores }`. Problemas: con algún nivel de recepción en dBm, por los límites (`senal_critica`, `senal_baja`, `senal_saturada`, y en vivo `tx_fuera_de_rango`, `temperatura_alta`/`temperatura_critica`, `catv_baja`/`catv_alta`); sin dBm, por la calidad de SmartOLT (`Critical`/`Warning`).
- Inalámbrico (`GET /servicios/:id/equipo/inalambrico`, `DiagnosticoInalambrico`): **Argos no lee la señal de las antenas**: las antenas las maneja otro sistema (decisión del PM, 14 dic 2026). El endpoint queda como está: `senal { rssi_dbm, snr_db, ccq_pct, ruido_dbm, estados { rssi, snr, ccq }, limites, lectura, leido_en, aviso }` con los niveles en null y `aviso: «Sin fuente de lectura para esta antena»`. Un servicio sin equipo inalámbrico: `409 equipo_sin_gestion`.


### 10.15 Equipos en casa del cliente y sus claves (PM, 4 dic 2026)

PM: «la clave se puede guardar, ejemplo el tecnico le deja una contraseña diferente y en la instalacion, ademas … el servicio del cliente lleva 2 cosas 1 antena y la otra 1 router»; «1. en base a permisos»; «2. si las puede anotar».

**Tabla** `integraciones.equipos_cliente` (no `equipos_servicio`, que es uno por servicio y es la ONT/CPE gestionada): uno por rol y servicio (`antena_cliente`, `router_cliente`, `onu`), con marca, modelo, serie, MAC, `ip_gestion`, puerto, usuario, **clave cifrada en reposo** (`cifrar()` de `#shared/cifrado`, como las credenciales de routers y SmartOLT), `clave_cambiada_en`/`clave_cambiada_por`, `unidad_id` del comodato (se valida con la lectura pública `equiposDelServicio` de inventario) y `version`.

| Ruta | Permiso (= acción) | Roles de fábrica | Qué hace |
| --- | --- | --- | --- |
| `GET /servicios/:id/equipos-cliente` | `equipos_cliente.ver` | admin, soporte, técnico (y `lectura`) | `{ data: EquipoCliente[] }` sin la clave: `tiene_clave`, `clave_cambiada_en` |
| `POST /servicios/:id/equipos-cliente` | `equipos_cliente.agregar` | admin, técnico | `{ rol, marca?, modelo?, serie?, mac?, ip_gestion?, puerto?, usuario?, unidad_id? }`; `409 equipo_cliente_repetido`; `422 unidad_id` si no está en comodato en el servicio |
| `PUT /servicios/:id/equipos-cliente/:equipo_id` | `equipos_cliente.editar` | admin, técnico | Los mismos datos (no rol ni clave) con `version` (409) |
| `POST /servicios/:id/equipos-cliente/clave` | `equipos_cliente.fijar_clave` | admin, técnico (e Iris, propuesta 0.16.0) | Panel: `{ equipo_id, version, usuario?, clave }`. Por rol (Iris y panel): `{ rol, serie \| mac (exactamente uno), reemplaza?, usuario?, clave }`; `409 equipo_cliente_distinto` con `extensions.actual`; códigos `clave_invalida`, `usuario_invalido`, `identificador_requerido`, `identificador_doble`, `mac_invalida` (`contratos/iris.md` §14) |
| `POST /servicios/:id/equipos-cliente/:equipo_id/ver-clave` | `equipos_cliente.ver_clave` | admin, técnico (asignable a cualquier rol) | `{ equipo_id, rol, usuario, clave }` en claro, `Cache-Control: no-store`, sin idempotencia (la respuesta no se guarda). Token de Iris: `403 solo_panel`. `404` sin clave |

Reglas:
- La clave **nunca** sale en listas, eventos, bitácora, avisos ni en el portal; la respuesta idempotente de `fijar_clave` no la lleva.
- `audit.acciones` la registra como `***` (`camposEntradaOcultos`). En `audit.cambios` va como el campo `password` (`***`).
- Cada `ver_clave` deja siempre su fila en `audit.acciones`: quién, cuándo y qué equipo, con resultado `ok` y nunca la clave.
- **Comodato:** el grupo `equipos_cliente` del outbox (`equipos:worker`, `equipos_cliente.seguir_comodato`) consume `inventario.equipo_cambiado` (el equipo pasa a la unidad que entra y pierde la clave) e `inventario.comodato_asignado` (liga la unidad si coincide la serie o la MAC), de forma idempotente (`iris.md` §14.4).
- Todas las escrituras dejan el diff en `audit.cambios` (`entidad_tipo: equipo_cliente`) y emiten `servicio.equipos_cliente_cambiado`: `servicio_id`, `empresa_id`, `cliente_id`, `equipo_id`, `rol`, `accion` (`agregado` \| `editado` \| `clave` \| `reemplazado`), `campos[]` (`clave` si cambió), `clave_cambiada`, `origen` (`iris` \| `inventario` \| null). Nunca la clave ni el usuario. No va a Iris.
