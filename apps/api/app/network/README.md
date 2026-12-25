# network (A1)

Routers, IPAM IPv4 e IPv6, planes y su implementación por router.

## Routers

- `api_password` y `radius_secret` se guardan cifrados con el formato `v1` (`app/shared/cifrado.ts`, AES-256-GCM, clave `AAA_PPP_KEY`), el mismo que descifran `services/aaa` y `services/coa`. Nunca salen por la API: la respuesta trae `tiene_api_password` / `tiene_radius_secret`. En `audit.cambios` aparecen como `***`.
- Alcance del ACL por router: listas filtradas y 403 en recursos de otro router.
- Conexión de la API REST de RouterOS (`api_url`, `api_tls_verificar`, `api_ca`, `dhcp_servidor`, `interfaz_clientes`): columnas y precedencias en `.claude/integration/contratos/routeros.md`, "Conexión del router". La CA nunca sale por la API (fila 57 de `a4.md`): la vista solo trae `tiene_api_ca`; el dispatcher la lee de su propia consulta. En `audit.cambios` va como `***`, también cuando se reemplaza por otra.
- En línea y último contacto (`contacto_router.ts`, pedido de A4): `Router.ultimo_contacto` = lo más reciente entre `network.routers_contacto` (fuentes periódicas: accounting del NAS y sondeo de RouterOS, escritas con `registrarContactoRouter(trx, { routerId } | { nasIp }, fuente, en?)` dentro de la acción que las recibe; nunca retrocede y reescribe a lo sumo cada 30 s; sin auditoría, es telemetría) y la última respuesta buena del router en `audit.red` (CoA/Disconnect con ACK, comando de RouterOS con `ok`). `Router.en_linea`: null si ninguna fuente periódica lo mide (sin fila: no se sabe); si no, `ultimo_contacto` dentro de `SESIONES_COLGADAS_INTERVALOS` × `AAA_INTERIM_SEGUNDOS` (15 min). Quién escribe las fuentes periódicas (A2): `.claude/integration/a1.md`.
- **Eliminar sin historial** (`contratos/eliminar.md`): `EliminarRouter` (`routers.eliminar`, solo admin; `DELETE /routers/:id?version=`) borra un router sin servicios (ni retirados), sesiones, historial, asignaciones en sus redes, comandos de escritura en `audit.red`, bodegas ni alcances; se lleva sus redes IPv4, bloques y pools IPv6, `planes_routers`, contacto, migración AAA y conexión. Si no, 422 `router_con_historial`. `GET /routers/:id/eliminable` (`eliminacion.ts`). Emite `router.eliminado`. Los desactivados: `GET /routers?activo=false`.

### Servicios y conectados por router en el listado (Inicio, 16 dic)

`GET /routers` agrega a cada router `servicios_activos` (servicios `activo` o `limitado`: los que se quedan sin navegar si no responde), `servicios_pppoe_activos` (de ellos, los PPPoE, los únicos con sesión) y `servicios_conectados` (`activo`/`limitado` con una sesión abierta), con la empresa activa y el alcance del usuario sobre los servicios (router o zona), igual que `GET /servicios` (`serviciosPorRouter` en `consultas/routers.ts`). Lectura en vivo, sin caché. Solo en el listado: `GET /routers/:id` y las respuestas de las acciones no los traen (esquema propio `RouterListado` = `Router` + los tres conteos, obligatorios; `Router` no los lleva). En el Inicio: sin navegar = Σ `servicios_activos` de los routers con `en_linea: false`; conectados ahora = Σ `servicios_conectados`; % en línea = Σ `servicios_conectados` / Σ `servicios_pppoe_activos`.

### Modo de seguridad: router con RADIUS o sin RADIUS (`modo_seguridad`, `modo_seguridad.ts`)

Revisión del 30 oct (bug del PM, Argos 1.4.0: el alta exigía `nas_ip` aunque el router no usara RADIUS). Lo que `modo_seguridad = 'api'` significaba hasta hoy en el código: solo tres cosas. `services/aaa` no lo incluye en los clients de FreeRADIUS (`leerRouters`: `activo AND modo_seguridad = 'radius'`); «Probar conexión» se salta el chequeo `/radius`; y la verificación de migración PPPoE lo marca como falla. El dispatcher de RouterOS (`app/network/routeros`, A2) aprovisiona, limita y corta los servicios `ip_estatica` y `dhcp_fija` por la API REST en **cualquier** router, sin mirar el modo; `coa` solo actúa sobre sesiones RADIUS (que un router sin RADIUS no tiene); `evaluar_estado` y el corte solo cambian el estado, y el dispatcher lo lleva al equipo (address-list `suspendidos`). Nada impedía un PPPoE en un router `api`, que quedaba sin autenticar. La regla, desde ahora:

|                              | `radius` (por defecto)                                                                          | `api` (router sin RADIUS)                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Servicios                    | `pppoe` (RADIUS + CoA) y `ip_estatica` / `dhcp_fija` (API REST)                                 | todos por la API REST: `pppoe` con un `/ppp/secret` local por servicio (`contratos/pppoe-local.md`, 30 oct), `ip_estatica` y `dhcp_fija` con colas y listas |
| `nas_ip`                     | obligatoria (422 en `nas_ip`; CHECK `routers_nas_ip_radius_check`)                              | opcional (null). Si viene, se guarda y cuenta para duplicados, pero no se usa                                                                               |
| `radius_secret`              | opcional como siempre (sin él FreeRADIUS lo omite y el script da 422 `radius_secret_requerido`) | opcional; no se usa                                                                                                                                         |
| FreeRADIUS / CoA             | cliente en `clients.d`                                                                          | no es cliente; no recibe CoA                                                                                                                                |
| Script de conexión WireGuard | sí                                                                                              | variante sin RADIUS (`conexion-sin-radius.rsc.tpl`): `use-radius=no`, `sensitive`, sin `radius_secret`                                                      |

- **PPPoE sin RADIUS** (pedido del PM, 30 oct; A2, `contratos/pppoe-local.md`): crear o mover un servicio `pppoe` a un router `api`, o pasar a `pppoe` uno de un router `api`, se admite si el router tiene `api_usuario` y `api_password`; si no, 422 `pppoe_local_requiere_api` (`errors[0].field = router_id`). El dispatcher de RouterOS crea el `/ppp/secret` (`comment = argosisp:servicio:<id>`), los perfiles `plan-<id>[-limitado]`, cambia el perfil al limitar o cortar y quita la sesión viva; el sondeo de `/ppp/active` abre y cierra `network.sesiones` (`origen = 'sondeo'`, sin contadores).
- `PUT /routers/:id` de `radius` a `api` con servicios `pppoe` no retirados: sigue en 422 `servicios_pppoe_en_router` (no es seguro con clientes conectados por RADIUS, `contratos/pppoe-local.md` §9), con un `errors[]` por servicio (`field: servicios.<id>`, `rule: servicios_pppoe_en_router`, hasta 50) y el total en `detail`. De `api` a `radius` se admite: el reconciliador borra los secrets sin cortar las sesiones. La edición toma la fila del router `FOR UPDATE` y el alta o cambio de servicio la lee `FOR SHARE`: no se cruzan.
- `nas_ip: null` en la edición la quita (solo si el router queda en `api`). Volver a `radius` exige `nas_ip`.
- Cambiar `modo_seguridad` emite `router.radius_cambiado` con `modo_seguridad` en `campos` (A2 regenera los clients: pasar a `api` borra `router-<id>.conf`). Al crear, el evento sale solo si vino `nas_ip` o `radius_secret`.
- Sin `nas_ip`, el router no choca por esa clave en duplicados ni en la unión, y `eliminable` solo cuenta sus propias sesiones. Pruebas: `tests/network/routers_sin_radius.spec.ts`.

### Seguridad de la conexión y de RADIUS (auditoría dic-2026)

- **URL de la API REST** (`errorDestinoRouter`, `routeros/router.ts`): `host`/`api_url` no pueden apuntar a
  loopback, `localhost`, `0.0.0.0` ni `169.254.0.0/16` (`#integraciones/destino_seguro`). Al guardar: 422
  `destino_seguro` en el campo que decide la URL (en la edición, solo si cambia). Al conectar:
  `RouterDestinoProhibido` (hereda de `RouterSinCredenciales`), sin contactar. La LAN, el túnel y
  `http://` siguen permitidos. Laboratorio: `ROUTEROS_DESTINO_LOCAL=true`.
- **`permitir_otros_nas`** (RADIUS-9, por defecto false): con false, otro NAS registrado no puede
  autorizar ni mandar accounting de los clientes de este router (`services/aaa/src/nas.ts`,
  `sesiones/nas.ts`). Se cambia con `PUT /routers/:id` (diff en `audit.cambios`) y reescribe `aaa:user:*`
  de sus servicios al confirmar.

### Routers duplicados y unión (`routers_duplicados.ts`, `actions/unir_routers.ts`; `contratos/routers.md`)

- El mismo MikroTik no se registra dos veces: `routers.crear` y `routers.editar` responden 409 `router_duplicado` si chocan con otro router activo por el extremo de la API (`host:puerto`) o con cualquiera por `nas_ip`; `errors[]` nombra al otro. La edición solo revisa lo que cambia (o todo, también el serial, al reactivar).
- `routeros.sondear` guarda el número de serie del equipo (`serial`: RouterBOARD `serial-number` o `software-id` de un CHR), con su diff, sin bloquear.
- `GET /routers/duplicados?router_id=` agrupa los activos que comparten API, `nas_ip` o serial, con sus servicios.
- `routers.unir` (`POST /routers/:id/unir`, solo admin, `simular`): pasan planes (gana la implementación del que queda), redes, bloques y pools, servicios (con `servicios.editar` anidada, `servicio.config_cambiada` con `router` y `motivo: 'union_routers'`, sin cambiar direcciones) y sesiones abiertas; el absorbido queda inactivo con `unido_a_id`. El dispatcher de RouterOS no limpia en un router unido y el accounting con su `nas_ip` se atribuye al que queda.
- Emite: `servicio.config_cambiada`, `plan.velocidad_cambiada` (implementaciones que llegan). Pruebas: `tests/network/routers_duplicados.spec.ts`.
- Edición desde el panel (`PUT /routers/:id`, pedido del PM 28 oct): nombre, `host`, `api_url` (`https://host:puerto`; null = `https://<host>`), `api_usuario`, `api_password`, `radius_secret`, `zona_id` (opcional; 422 en `zona_id` si no existe; no cambia el alcance del ACL), `empresa_sugerida_id` y capacidad. En la edición una credencial vacía o null **no cambia** (el bodyparser convierte `""` en null); se borra con `quitar_api_password` / `quitar_radius_secret` (422 si llega también el valor).
- Ubicación (contrato Iris 0.3.1, factibilidad desde el catálogo de `GET /routers`): `coordenadas` opcional en el alta y la edición, `"lat,lng"` en grados decimales como en clientes y servicios (latitud −90…90, longitud −180…180; 422 en `coordenadas` fuera de rango o mal formada; null la quita). Se guarda en `network.routers.coordenadas` (`text` con el mismo CHECK de formato que clientes y servicios; el rango lo valida VineJS), sin espacios, y sale igual en `Router.coordenadas`. No es `numeric`: en el modelo, `numeric` es dinero. El diff queda en `audit.cambios` (`coordenadas`); no emite evento (Iris lee el catálogo).

## Conexión por WireGuard (`conexion/`, `contratos/conexion-routers.md`)

Script `.rsc` que conecta un MikroTik a Argos: túnel WireGuard, usuario `argosisp-api` (grupo `read,write,api,rest-api`), cliente RADIUS y puertos de gestión cerrados. Las plantillas y `variables.json` son de A6 (`infra/mikrotik`); la API las rellena.

- `network.routers_conexion`: una fila por router con `ip_tunel` (/32 de `ARGOSISP_WG_RED`, única y estable: `ipam_tunel.ts`, salta la `.1` del servidor y las `nas_ip` de otros routers), `public_key`, `estado`, `ultimo_handshake`, `routeros_version`, token de registro (hash sha256, 24 h, un uso) y `api_password_pendiente` (cifrada). `network.wireguard_servidor`: la clave pública que publicó el agente.
- **Generar** (`GET /routers/:id/script-conexion?admin=&incluir=servicio`, `routers.generar_script`): rota el token y crea una clave aleatoria de 32 caracteres para la API, pendiente hasta que el router se registra con ese script. La plantilla sale de `plantillaConexion(modo_seguridad, incluir_servicio)` (`render.ts`). En modo `radius`, el secreto RADIUS es el `radius_secret` del router (el de FreeRADIUS); sin él o fuera del patrón (16 a 128), 422 `radius_secret_requerido`. Un router sin RADIUS (`modo_seguridad = 'api'`) recibe la variante de A6 (`conexion-sin-radius.rsc.tpl` / `conexion-servicio-sin-radius.rsc.tpl`): mismo túnel y registro, sin `/radius` ni CoA, `/ppp aaa use-radius=no` y el grupo `argosisp-api` con `sensitive`; no se lee ni se exige su `radius_secret` (`contratos/conexion-routers.md` §3). Rotar usa la misma elección. Con `incluir=servicio`, los datos de `servicio.ts` (422 `servicio_incompleto` si faltan). 503 `wireguard_no_configurado` sin `ARGOSISP_WIREGUARD=1`, sin `ARGOSISP_WG_ENDPOINT`, sin clave publicada o sin `API_PUBLIC_URL` https; 503 `plantillas_no_disponibles` si faltan los archivos.
- **Registrar** (`POST /routers/conexion/registrar`, público): `{ token, public_key, routeros_version, api_ca }` → `{ router_id, ip_tunel, servidor: { public_key, endpoint, puerto, ip } }`; 410 `token_invalido`; 409 `clave_en_uso`; límite por IP (`ROUTERS_REGISTRO_LIMITE`, `ROUTERS_REGISTRO_VENTANA_S`). Al registrarse: `host` y `nas_ip` = IP del túnel (dirección del NAS en FreeRADIUS y destino del CoA), `api_url = https://<ip_tunel>`, `api_usuario = argosisp-api`, `api_tls_verificar = true`, `api_ca` la del router y la clave pendiente pasa a `api_password`.
- **Pegar la clave** (`POST /routers/:id/conexion/clave`, `routers.conexion_clave`): igual que el registro, para un router sin internet. 422 `script_no_generado`.
- **Rotar** (`POST /routers/:id/conexion/rotar`, `routers.rotar_conexion`): borra la clave registrada y responde un script nuevo. La IP no cambia.
- **Estado** (`GET /routers/:id/conexion`, `routers.ver`): `sin_configurar`, `pendiente` o `conectado` (handshake de menos de 3 min), IP del túnel, clave pública, último handshake, `routeros_version` y vencimiento del token.
- **Desactivar** un router con túnel (`PUT /routers/:id { activo: false }`) lo saca de los peers y emite `router.conexion_eliminada`; reactivarlo emite `router.conexion_registrada`.
- **wireguard-agente (A6)**: `GET /internal/wireguard/peers` → `{ data: [{ router_id, public_key, ip_tunel }] }` (routers activos con clave) y `POST /internal/wireguard/estado` → 204 (`routers.registrar_estado_wireguard`: guarda la clave del servidor y el handshake, que solo avanza; el cambio `pendiente` ↔ `conectado` va a `audit.cambios` y la acción solo deja fila en `audit.acciones` si cambió algún estado o la clave).
- **Corte por el túnel** (`conexion/tunel_corte.ts`, `contratos/corte-identificacion.md` §5 ter): `corteTunelDeRouter` decide si el dst-nat del corte va a la IP del servidor en el túnel; `motivoSinCorteTunel` es la misma regla sobre una fila leída y alimenta `corte_por_tunel` y `corte_por_tunel_motivo` (`wireguard_apagado`, `tunel_corte_apagado`, `router_inactivo`, `modo_codigo`, `sin_tunel`) en `GET /routers` y `GET /routers/:id` (solo lectura, no se auditan). **`router.redes_cambiadas`** (`emitirRedesCambiadas`, un evento por router y transacción aunque lo pidan acciones anidadas): `redes.crear`, `redes.editar` (si cambia el CIDR), `redes.eliminar`, `redes.migrar` e `ipv6.migrar` (los dos routers), `ipv6.crear` e `ipv6.editar` (bloques y pools; editar solo si cambia el prefijo) y `routers.unir` (los dos, si se movió alguna red o bloque). `routers.eliminar` no lo emite: el agente ya relee con `router.eliminado`. Pruebas: `tests/network/redes_cambiadas.spec.ts`.
- Render (`render.ts`): port de `infra/mikrotik/render.mjs` (espejo de su prueba en `tests/network/conexion_render.spec.ts`): todas las variables deben venir y cumplir su patrón, se escapan `\ " $ ?` y un carácter de control es error. Archivos en `ROUTERS_MIKROTIK_DIR` o `infra/mikrotik`.
- Ni la auditoría ni los eventos llevan el token, la clave de la API ni el secreto RADIUS; el script no se guarda.

## Probar conexión, reconciliar y sincronizar (pedidos del PM, 28 y 29 oct)

- `api_ca` (alta, edición y registro por el túnel) debe ser el certificado de una CA (`basicConstraints CA:TRUE`, `exigirCaValida`): pegar el del servicio da 422 en `api_ca` con lo que hay que revisar.
- `POST /servicios/:id/sincronizar-router` (`servicios.sincronizar_router`: admin, técnico, soporte; `actions/sincronizar_router_servicio.ts`): corre `routeros.aplicar_servicio` en el acto (anidada) y responde `{ servicio_id, router_id, cambios[] (router_id, ruta, comment, accion), ya_estaba_bien, avisos[], error }`. Candado por servicio, idempotente, cada comando en `audit.red`. 422 `servicio_pendiente_instalacion` y `router_sin_api` (inactivo o sin usuario/clave de la API). Router caído: 200 con `error { motivo, detalle }`.

- `POST /routers/:id/probar-conexion` (`routers.probar_conexion`: admin, técnico, soporte): chequeos `{ clave, ok, detalle, ms, motivo?, datos? }` en este orden: `tunel` (solo con conexión WireGuard), `api` (`GET /rest/system/resource`; si falla, `motivo` y `detalle` en lenguaje simple con los comandos de RouterOS, de `diagnostico_routeros.ts`: `sin_certificado` (alerta TLS 40: www-ssl sin certificado → crear la CA `argos-ca`, firmar con `ca=argos-ca` y asignarlo), `certificado_no_confiable` (autofirmado o emisor desconocido → desactivar la verificación o pegar la CA), `certificado_proposito` (`unsuitable certificate purpose`: la `api_ca` no es la CA o el certificado de www-ssl no tiene `tls-server`), `puerto_cerrado` (ECONNREFUSED o timeout), `protocolo` (wrong version number: HTTPS a un puerto HTTP), `credenciales` (401), `politicas` («not allowed»: faltan `api`/`rest-api`), `no_responde`, `respuesta` o `sin_credenciales`; el texto de OpenSSL solo en `datos.error_tecnico`. El sondeo guarda el mismo `motivo` y `detalle` en `audit.red`), `equipo` (`datos`: `version`, `modelo`, `uptime`, `cpu_pct`; exige RouterOS 7) y `radius` (modo radius: un `/radius` con servicio `ppp` hacia la IP del servidor en el túnel o `ROUTERS_RADIUS_DIRECCIONES`; el secreto se compara solo si el router lo devuelve y nunca sale). Reutiliza `sondearRouter` (`routeros/actions/sondear_routers.ts`): cada GET va a `audit.red` y una respuesta buena actualiza `en_linea`/`ultimo_contacto` (fuente `sondeo`). `ok: null` = no se pudo comprobar.
- `POST /routers/:id/reconciliar` (`routers.reconciliar`: admin, técnico): 202 `{ router_id, job_id, encolado }`. Job `reconciliar_router` en la cola `routeros-cron` (worker de concurrencia 1, lock por router de la acción); `jobId = reconciliar-<id>`: mientras uno espera, otro pedido devuelve `encolado: false`.

| Acción                                                                                                                    | Permiso                                           | Eventos                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GenerarScript`                                                                                                           | `routers.generar_script`                          | `router.conexion_generada`                                                                                                                                                                   |
| `RegistrarConexion`                                                                                                       | público con token                                 | `router.conexion_registrada`                                                                                                                                                                 |
| `ConexionClave`                                                                                                           | `routers.conexion_clave`                          | `router.conexion_registrada`                                                                                                                                                                 |
| `RotarConexion`                                                                                                           | `routers.rotar_conexion`                          | `router.conexion_rotada`, `router.conexion_generada`                                                                                                                                         |
| `RegistrarEstadoWireguard`                                                                                                | interno                                           | —                                                                                                                                                                                            |
| `EditarRouter` (activo)                                                                                                   | `routers.editar`                                  | `router.conexion_eliminada` / `router.conexion_registrada`                                                                                                                                   |
| `EditarRouter`, `EditarPlan` (y `EditarZona` en `core`) si cambia el nombre, `activo`, (router) las coordenadas o (plan) el precio | `routers.editar`, `planes.editar`, `zonas.editar` | `catalogo.cambiado { catalogo: 'router' \| 'plan' \| 'zona', id, empresa_id, campos[] }` con `campos` ⊂ `nombre`, `activo`, `coordenadas`, `precio` (plan, Iris 0.8.0) (Iris 0.5.0, pedido A15; `empresa_id` = la sugerida del router o la zona, siempre null en planes). `routers.unir` desactiva el absorbido con `EditarRouter`: también sale |
| `CrearRouter`, `EditarRouter`, registro por el túnel (`nas_ip` o `radius_secret`; en la edición también `modo_seguridad`) | `routers.crear`, `routers.editar`                 | `router.radius_cambiado { router_id, empresa_id, campos[] }` (nunca el secreto; A2 regenera el cliente de FreeRADIUS)                                                                        |
| `ProbarConexion`                                                                                                          | `routers.probar_conexion`                         | — (`audit.red`)                                                                                                                                                                              |
| `ReconciliarAhora`                                                                                                        | `routers.reconciliar`                             | — (encola `routeros.reconciliar`)                                                                                                                                                            |

## Red de acceso: OLT, puertos PON, VLAN y servidores PPPoE (`red_acceso/`, `contratos/red-acceso.md`)

Pedido del PM (5 nov): un servidor PPPoE por VLAN, una o dos VLAN por puerto PON y el `local-address` que sale del gateway de la red.

- **Tablas:** `network.olts`, `network.olt_puertos_pon` (datos para ordenar; Argos no habla con la OLT), `network.vlans` (router, interfaz padre, vlan_id, puerto PON; máximo 2 por puerto) y `network.servidores_pppoe` (uno por interfaz o VLAN, red IPv4 con gateway, pools IPv6, MTU/MRU, autenticación). `estado`: `administrado` (Argos lo escribe con `comment = argosisp:vlan:<id>` / `argosisp:pppoe:<id>`, perfil `argosisp-pppoe-<id>`) o `adoptado` (existía en el router; Argos no lo toca y solo edita sus campos propios).
- **Acciones** (`actions/`): `olts.crear|editar|eliminar` (los puertos van con `olts.editar`), `vlans.crear|editar|eliminar`, `servidores_pppoe.crear|editar|eliminar`, `red_acceso.adoptar` (relee el inventario y crea filas `adoptado`). Cada una audita, deja diff y emite `red_acceso.cambiada`.
- **`local-address`** (`red_acceso/local_address.ts`): `localAddressServicio` / `localAddressServidor` = gateway **efectivo** de la red de la IPv4 del servicio o de la red de su servidor: el `gateway` o, sin él, la primera IP utilizable (`sqlGatewayEfectivo` en `ocupacion.ts`, `derivado: true`). Nunca el del perfil `default`. La IPAM nunca entrega el gateway efectivo (la vista de la red avisa `gateway_ocupado_por` en datos viejos); quitar el gateway si el derivado ya es de un servicio → 422 `gateway_derivado_ocupado`. Si el efectivo cambia: `red_acceso.cambiada` (`campos: ['local_address']`) por servidor y `aaa:user:*` del router. Migrar una red o un bloque que usa un servidor → 422.
- **Tomar control** (`actions/tomar_control_red_acceso.ts`): vista previa con el diff de A2 (`vistaPreviaTomarControl`, 501 mientras no exista) y `red_acceso.tomar_control` que pasa lo adoptado a administrado (409 `router_cambio` si la `huella` cambió).
- **Servicio PPPoE** (`red_acceso/servicio.ts`): `core.servicios.servidor_pppoe_id`. Se deriva de la red en el alta, al cambiar de router o al pasar a PPPoE (varios candidatos → 422 `servidor_pppoe_requerido`); la IPv4 sale de la red del servidor y los prefijos de sus pools (`reservarPrefijo` con `poolPreferido`). Cambiarlo emite `servicio.config_cambiada` con `servidor_pppoe`. `aaa:user:*` lleva `red_acceso: { servidor_pppoe_id, local_address }`.
- **Descubrir** (`red_acceso/inventario.ts`): lee el router con `leerInventarioAcceso` de A2 (`#network/routeros/inventario_acceso`, import dinámico; 501 mientras no exista) y marca cada VLAN y servidor `nuevo`, `adoptado` o `administrado` con sus diferencias y la red sugerida.
- **Unir routers** (`red_acceso/unir.ts`): VLAN y servidores pasan al que queda; los duplicados (misma VLAN o interfaz) se resuelven a los del que queda. **Eliminar router** borra sus VLAN y servidores.
- Rutas en `start/routes/red_acceso.ts`; permisos `red_acceso.ver|descubrir|adoptar`, `olts.*`, `vlans.*`, `servidores_pppoe.*` (`admin` y `tecnico`; `red_acceso.ver` también `soporte` y `lectura`).

## Puntos de acceso: puertos PON y antenas (`red_acceso/puntos_acceso*.ts`, `contratos/antenas.md`)

Decisiones del PM y del líder (3 dic 2026): la antena es el gemelo inalámbrico del puerto PON, con **un solo mecanismo** para los dos.

- **Tablas:** `network.puntos_acceso` (la de los puertos PON renombrada, con `tipo` `pon` | `antena`, `router_id`, `nombre`, `empresa_id`, `zona_id`, `activo`, `origen`, `id_externo`) y `network.puntos_acceso_antena` (1:1: tipo, marca, modelo, IP de gestión, frecuencia, canal, SSID, coordenadas, azimut, altura, puerto y usuario de gestión y la contraseña cifrada; la vista solo dice `tiene_clave`). `network.olt_puertos_pon` queda como **vista actualizable** (solo `tipo = 'pon'`), así el código de SmartOLT sigue igual.
- **Comunes a los dos tipos:**
  - `vlans.puerto_pon_id` (la VLAN cuelga de un PON o de una antena; en la API, `punto_acceso_id`);
  - `redes_ipv4.punto_acceso_id` (el **rango**: la red queda reservada para el punto);
  - `servicios.punto_acceso_id`;
  - historial de router (`puntos_acceso_routers`) y movimientos (`puntos_acceso_movimientos*`).
- **IPAM** (`ipam_v4.ts`, `PuntoIpam`): un punto con rango entrega la IPv4 privada solo de sus redes (409 `punto_sin_ipv4` si está lleno). Sin rango (bridge) o sin punto, la IPv4 sale de las redes del router que no son de ningún punto. La IP pública manda sobre el rango (`rangoDelPuntoAplica`, aviso `punto_rango_no_usado`). Un cambio de router sin IP pública libre nunca bloquea: conserva la anterior y marca `ip_publica_pendiente_desde` (`servicio.ip_publica_pendiente`, aviso `ip_publica_pendiente`).
- **Acciones:**
  - antenas: `antenas.crear|editar|desactivar|activar|eliminar`;
  - puertos PON: `olts.editar`, que ahora edita también lo común;
  - mover: `puntos_acceso.mover_router` (acepta y valida el rango, todo o nada) y, en el job (cron del núcleo `puntos_acceso_movimientos`, lock por punto), `puntos_acceso.mover_servicio` (uno por servicio, con `servicios.editar` anidada) y `puntos_acceso.cerrar_movimiento`; `puntos_acceso.reintentar_movimiento`.
  - Lo común vive en `puntos_acceso_edicion.ts` (`crearAntena`, `editarPunto`, `eliminarPunto`) y `puntos_acceso.ts` (`fijarRangoPunto`, `emitirPuntoAcceso`, `exigirPuntoServicio`).
- **Eventos:**
  - emite `red_acceso.cambiada` (`entidad` `puerto_pon` | `antena`, `accion` también `movida`), `servicio.config_cambiada` con `punto_acceso` (sin Disconnect salvo que venga `ips`), `punto_acceso.movido` y `servicio.ip_publica_pendiente`;
  - no consume eventos.
- **Dueño del dato:** con `origen` en `ORIGENES_DUENOS` (hoy vacía), el punto es de solo lectura en Argos (409 `punto_de_sistema_externo`). Lo escribe solo su sincronización.
- Rutas en `start/routes/puntos_acceso.ts`. Para ver: `red_acceso.ver`.
- **Movimientos del punto** (`listarMovimientosPunto`, `GET /puntos-acceso/:id/movimientos`): los movimientos del punto, el más reciente primero, con sus cuentas y los nombres de los routers y de quien lo pidió; desde el historial de la antena se llega a uno viejo (tableros `Pend1203AntenaMovimiento`).
- **Para las pantallas** (`Pend1203*`): el detalle del movimiento lleva por servicio `codigo`, `cliente_nombre`, `ipv4_anterior` e `ipv4_nueva` (columnas de `puntos_acceso_movimientos_servicios`: la anterior al crear el movimiento, la nueva en `puntos_acceso.mover_servicio`); el historial, `movido_por_nombre`; el punto, `servicios_ip_publica`; y `GET /puntos-acceso/:id/destinos` (`destinosPunto`) da el selector de «Mover» con `en_linea` e IPv4 libres de cada router.
- **Clave de gestión de la antena** (decisión del PM, 4 dic 2026): `puntos_acceso_antena.puerto_gestion`, `usuario_gestion` y `contrasena_gestion` (cifrada `v1`, como `routers.api_password`). La vista solo dice `antena.tiene_clave`. `puntos_acceso.fijar_clave` (`POST /puntos-acceso/:id/fijar-clave`, con `version`; diff `***` y `red_acceso.cambiada` con `contrasena_gestion`) y `puntos_acceso.ver_clave` (`POST /puntos-acceso/:id/ver-clave`; cada lectura en `audit.acciones`, nunca la clave). De fábrica admin y técnico; el token de Iris recibe 403; un PON, 422 `punto_sin_gestion`.
- **IP pública pendiente** (respuesta 11 del PM): contador por router en `GET /servicios/ip-publica-pendiente/resumen` y la lista en `GET /servicios?ip_publica_pendiente=true` (Red › Direcciones IP; `core/consultas/servicios.ts`).

## Modo de velocidad único por router (`contratos/control-velocidad.md` §11)

Decisión del PM (5 nov): no hay excepciones de estrategia por plan nuevas (`POST /planes/:id/routers/:routerId/estrategia-velocidad` y `planes[]` de la vista previa solo aceptan `null`; un objeto → 422 `estrategia_por_router`). Las que existen siguen aplicándose hasta `routers.unificar_control_velocidad` (`POST /routers/:id/unificar-control-velocidad`, solo admin), con la vista previa `GET /routers/:id/vista-previa-unificar-velocidad` (`consultas/unificar_velocidad.ts`): qué planes, qué capas cambian y cuántas sesiones reconectan. Emite un `router.estrategia_cambiada` por plan con `motivo: 'unificar'`.

## Tipo de conexión por router (`tipo_conexion_router.ts`, `contratos/tipo-conexion-router.md`)

Decisión del PM (5 nov): `network.routers.tipo_conexion` (`pppoe` por defecto) define el tipo de todos sus servicios. El alta toma el del router (otro: 422 `tipo_conexion_del_router`); mover un servicio de router adopta el del destino. `PUT /routers/:id` lo cambia solo sin servicios que cambien (422 `tipo_conexion_con_servicios`). Con servicios: `GET /routers/:id/vista-previa-tipo-conexion?tipo=` (qué cambia, qué falta, `difiere_del_router`) y `routers.cambiar_tipo_conexion` (`POST /routers/:id/cambiar-tipo-conexion`), que pasa cada servicio por `servicios.editar` (diff y `servicio.config_cambiada` con `tipo_conexion`) y emite `router.tipo_conexion_cambiado` (`cambio`, `unificar` o `edicion`). Los servicios anteriores que difieren se quedan como están hasta unificarlos.

## IPAM IPv4 (`ipam_v4.ts`)

- `asignarIpv4(trx, { servicioId, routerId, ip?, redId? })`: la IP pedida (debe estar en una red del router, no ser red/broadcast/gateway y estar libre: 422/409) o la primera libre, prefiriendo redes `estatico` sobre `pool`. Con `redId`, solo de esa red: 422 en `red_ipv4_id` si no es del router o está llena (`rule: llena`), y 422 en `ipv4` si la IP pedida no es de esa red. Advisory lock por router.
- `liberarIpv4(trx, servicioId)`: cierra la asignación vigente (`fin = now()`); el historial queda en `network.ipv4_asignaciones`.
- **Unicidad en la base** (5 nov, «reúso a prueba de bugs»): `ipv4_asignaciones_ip_vigente` (una IP vigente, un servicio) y `ipv4_asignaciones_servicio_vigente` (un servicio, a lo sumo una IPv4 vigente). Si una carrera se salta el lock, el 23505 sale como 409 `ip_ocupada` (`app/exceptions/handler.ts`).
- **Cuarentena sin TTL**: una IP liberada no se entrega a otro servicio mientras haya una sesión abierta (`network.sesiones.fin IS NULL`) con esa IPv4: a mano 409 `ip_en_sesion`, en la automática se salta. Queda libre en cuanto la sesión se cierra (Stop, Disconnect o `sesiones.cerrar_colgadas`). Las sesiones del propio servicio no cuentan (puede volver a su IP). Motivo: el NAS no cerró todavía la sesión vieja y dos clientes quedarían con la misma IP; un plazo fijo («N minutos») no garantiza nada y sería un TTL.
- Redes: no se traslapan (409 `red_traslapada`), el CIDR debe venir normalizado y el gateway dentro de la red.
- El 409 `red_traslapada` (al crear y al editar) dice el motivo en palabras simples: `detail` y `errors[]` con `field: cidr` («Esta red ya está agregada en el router «X»» o «Se traslapa con 10.0.0.0/22 del router «X»»), y la extensión `traslape` (`red_id`, `cidr`, `router_id`, `router_nombre`, `relacion`: `igual`, `contiene` o `dentro`). Antes el panel lo confundía con un conflicto de versión (reporte del PM, 16 dic; cambio de A4 con permiso del líder).
- `GET /redes-ipv4/traslapes?cidr=&excluir_id=` (`redes.ver`): las redes de cualquier router que chocan con `cidr` (con bits de host se revisa su red), para avisar mientras se escribe. Un router fuera del alcance sale con `fuera_de_alcance: true`, sin red ni router. Lectura sin auditoría.
- El CIDR IPv4 de los validadores exige octetos de 0 a 255: `999.1.1.0/24` es 422 en `cidr` y no un 500 de Postgres.

## Rediseño de Redes (decisión del PM, 17 dic; `.claude/diseno/decisiones-pm.md` ◆1 a ◆6)

- **Traslapes con nombre y siguiente libre** (◆1): cada choque de `GET /redes-ipv4/traslapes` y la extensión `traslape` del 409 traen `nombre` (de la otra red; null fuera del alcance) y `siguiente_libre`: la siguiente red alineada del mismo tamaño, después de la revisada, que no choca con ninguna red de la instalación (`siguienteRedLibre` en `reglas_pools.ts`; sin contar `excluir_id`). Una red privada no sale de su rango (10/8, 172.16/12, 192.168/16, 100.64/10); null si no queda. El `detail` dice «… en el router «X» como «Clientes fibra»».
- **Servicios de una red** (◆3): `GET /servicios?red_ipv4_id=` (IPv4 vigente en esa red), con alcance y empresa activa como el resto de la lista.
- **No usar IPv6 en este router** (◆4): `network.routers.ipv6_desactivado` (por defecto false), se cambia con `PUT /routers/:id` (`version`, diff en `audit.cambios`; sin evento: no toca la red ni el catálogo de Iris). Con true, `GET /routers/:id/direccionamiento` expone `ipv6_desactivado: true` y `planes[].avisos` sale sin los avisos de IPv6 (los de IPv4 siguen).
- **Uso de la red** (◆5): la red tiene `uso` = `clientes` | `publica` | `gestion`. Lo mínimo sobre el modelo de antes: `publica` sigue siendo su columna (todo lo que ya la lee no cambia) y se agrega `gestion` (CHECK: nunca las dos); `uso` sale calculado y se escribe con `uso` en el alta y la edición (`publica` sigue aceptado; si contradice a `uso`, 422 en `publica`). `tipo` (`estatico` / `pool`) es otra cosa: cómo se entrega, no para qué es. Una red de `gestion` nunca se asigna a servicios (automática: se salta; elegida o IP a mano: 422 `red_de_gestion`), no cuenta en `ocupacion.ipv4` ni en `planes[].ipv4.libres` del direccionamiento, ni en los libres de los destinos de un punto de acceso. Pasar a `gestion` una red con IPs asignadas: 422 `red_gestion_con_servicios` con la lista.
- **Bloque con sus pools** (◆6): `POST /routers/:id/ipv6-bloques` con `crear_pools_sugeridos: true` (y `tamano_delegado`, /56 por defecto) crea el bloque y los 2 pools de `POST /ipv6-bloques/vista-previa` (`divisionSugeridaBloque`) en una transacción: `CrearPoolIpv6` anidada, una fila `ipv6.crear` por bloque y por pool y un solo `router.redes_cambiadas`. Si un pool falla, no queda nada. La respuesta (`Ipv6BloqueCreado`) trae `pools` (vacío sin la opción).

## IPAM IPv6 (`ipam_v6.ts`, `ipv6.ts`)

- Bloques por router (`/routers/:id/ipv6-bloques`) y pools dentro del bloque (`/ipv6-bloques/:id/pools`): `enlace` entrega /64, `delegacion` /56 o /48. Prefijos normalizados y sin traslapes.
- `reservarPrefijo(trx, { servicioId, routerId, tipo, tamano })`: conserva el vigente si sigue en un pool válido del router; si no, recupera el anterior del servicio en ese pool si está libre; si no, el primer subprefijo libre (saltando cualquier vigente que se traslape). Advisory lock por pool.
- `asignarPrefijoEstatico` (modo `estatico`) y `liberarPrefijos` (retiro, cambio de modo). Historial en `network.ipv6_asignaciones`. El estático toma un advisory lock global de estáticos y el de cada pool que toca (antes no tomaba ninguno: dos estáticos que se traslapaban entraban a la vez).
- **Sin traslapes en la base**: `ipv6_asignaciones_sin_traslape` (EXCLUDE gist `prefijo &&` entre vigentes); 23P01 → 409 `prefijo_ocupado`. Misma cuarentena que IPv4: un prefijo de una sesión abierta de otro servicio no se entrega (estático: 409 `prefijo_en_sesion`).
- Migración `1793922389658_create_network_reuso_restricciones_table`: revisa los datos antes; si hay servicios con dos IPv4 vigentes o prefijos vigentes traslapados, falla con la lista (no borra nada). Consultas para detectarlos en su comentario.

## Pools editables, ocupación y migración (`contratos/pools.md`)

- Redes IPv4 con `nombre`, `rango_inicio`/`rango_fin` (solo se entregan IPs del rango, también a mano; fuera quedan reservadas) y DNS. Bloques IPv6 con `nombre` y `proveedor`; un router admite varios bloques y pools de cada tipo.
- Editar (`PUT /redes-ipv4/:id`, `/ipv6-bloques/:id`, `/ipv6-pools/:id`, con `version`): achicar dejando direcciones asignadas fuera responde 422 con la lista (`reglas_pools.ts`).
- Eliminar una red IPv4 (`DELETE /redes-ipv4/:id`, `redes.eliminar`: admin y técnico, alcance por router; `EliminarRedIpv4`): con IPs asignadas vigentes (también reservas) responde 422 `red_con_ips` con una línea por IP en `errors[]` (hasta 100); si un servidor PPPoE la usa como pool, 409 `red_con_servidor`. El historial (`ipv4_asignaciones` cerradas) se conserva con `red_id` null (una asignación vigente sigue exigiendo red, CHECK `ipv4_asignaciones_vigente_con_red`). Diff de la red a null en `audit.cambios` y `router.redes_cambiadas`. Pruebas: `tests/network/eliminar_red_ipv4.spec.ts`.
- Ocupación (`ocupacion.ts`) en SQL: `total`, `asignadas`, `libres`, `reservadas`, `porcentaje` en cada red y pool; `GET /routers/:id/direccionamiento` lo resume con lo que recibe cada plan (`consultas/direccionamiento.ts`).
- Migrar (`migrar_pools.ts`): 422 `pool_con_servicios` si hay servicios y no se pidió `mover_servicios`; con él, `EditarServicio` anidada por servicio (conserva las direcciones de lo que se muda); `simular` revierte todo (`simularEnTransaccion`).
- Vistas previas IPv6: `POST /ipv6-pools/vista-previa`, `POST /ipv6-bloques/vista-previa`.
- Mensajes de los campos obligatorios con su motivo (`conMensajes` de `#shared/mensajes_validacion`).

## Mapa IP por IP (`consultas/mapa_ips.ts`, fase 2 punto 2; tablero RedIps)

- `GET /redes-ipv4/:id/mapa` (`redes.ver`, alcance por router): una fila por dirección utilizable de la red (sin red ni broadcast) en orden: `ip`, `estado` (`libre`, `asignada`, `reservada` = fuera del rango que se entrega, `gateway`), `servicio_id`, `cliente_id`, `cliente_nombre`, `user_ppp`, `plan_nombre`, `tipo_conexion`, `servicio_estado` y `desde` (inicio de la asignación vigente). Paginado por cursor: `?cursor=&limit=` (por defecto 256, máximo 1024) → `{ data, nextCursor }`; `desde=<ip>` salta a una dirección (el cursor manda). Filtros `estado` (también `suspendido` = asignadas con servicio suspendido) y `q` (parte de la IP, usuario PPPoE, cliente o plan).
- Las definiciones son las de `ocupacion.ts`: asignadas = `ocupacion.asignadas`, libres = `ocupacion.libres`, reservadas + gateway = `ocupacion.reservadas` (prueba `tests/network/mapa_ips.spec.ts`). Una IP asignada fuera del rango, o el gateway derivado que ya tenía un servicio, sale `asignada`.
- Multiempresa: el router es compartido, así que una IP de un servicio de otra empresa (fuera de la empresa activa o de `?empresas=`) sale `asignada` con `restringida: true` y sin servicio, cliente ni usuario; tampoco la encuentra `q` por nombre.
- `GET /ipv6-pools/:id/mapa` (`ipv6.ver`): los prefijos IPv6 vigentes dentro del pool (`prefijo`, `tipo`, servicio, cliente, `desde`) por orden de asignación; los libres no se listan (son una cuenta enorme: van en `ocupacion`).
- Lectura de alta frecuencia: es una consulta, no una acción (como `listarRedesIpv4`): no escribe `audit.acciones` ni emite eventos, y no usa caché ni TTL, así que nunca queda desfasada de la ocupación.

## Historial de asignaciones (`historial.ts`, tarea 12)

- `network.asignaciones_historial`: tramos `inicio`/`fin` de (router, plan, IPv4, `/64` de enlace en `prefijo_enlace_v6`, delegado en `prefijo_v6`). Un solo tramo abierto por servicio (`fin IS NULL`, índice único).
- `registrarTramo(trx, servicioId, motivo)`: si la foto vigente cambió, cierra el tramo abierto y abre otro; un retirado solo cierra. Lo llaman `CrearServicio` (`alta`), `EditarServicio` (`edicion: plan, router, ips, prefijo_v6`) y `RetirarServicio` (`retiro: <motivo>`). Usa `now()` de la transacción: el `fin` de un tramo es el `inicio` del siguiente.
- La migración `1792132594124_network_asignaciones_historial_v6` siembra un tramo `inicial` para los servicios no retirados.
- `GET /servicios/:id/asignaciones` (`listarTramos`): del más reciente al más viejo, con `router_nombre` y `plan_nombre`, cursor por `id`.
- `ipv4_asignaciones` e `ipv6_asignaciones` siguen siendo la fuente del IPAM y de `GET /ip/{ip}`; esta tabla es la vista por servicio para la ficha.

## Planes

- `global = true`: disponible en todos los routers; si no, solo donde tenga fila en `planes_routers`. Inactivos no se ofrecen.
- `obtenerImplementacionPlan(plan_id, router_id)` (`actions/obtener_implementacion_plan.ts`, interfaz pública, solo lectura): plantilla del plan + excepciones del router (`profile_ppp`, pools, `local_address`, `rate_limit_override`). `rate_limit` y `rate_limit_limitado` = `Mikrotik-Rate-Limit` completo de `rateLimitServicio` (ver "Velocidad"). Los campos de velocidad del resultado ya traen las excepciones del router aplicadas. 422 `plan_no_disponible` si el plan no aplica al router.
- Velocidades limitadas obligatorias y > 0 (las usa `aaa` al limitar).
- **IPTV con Nodo** (`paquete_nodo.ts`, `contratos/nodo-iptv.md` §5, N-A3): un plan `iptv` o `mixto` con IPTV guarda `pantallas` (1 por defecto), `equipos_max` (null = Nodo usa `pantallas + 2`; nunca menos que las pantallas) y `grupos[]` (ids de grupos de canales de Nodo, texto o entero, sin repetir); en los demás tipos quedan vacíos. Crear el plan, o cambiar algo que Nodo usa (nombre, pantallas, equipos, grupos, activo, tipo), encola `PUT /integracion/paquetes/{plan_id}` en la misma transacción a cada Nodo con un conector encendido (los planes son compartidos: `empresa_id: null`); uno que pierde la IPTV va con `activo: false`. `Plan.nodo` (en `GET /planes` y `GET /planes/:id`) trae el último envío al Nodo de la empresa activa y `sincronizado` (alguno llegó). `POST /planes/:id/sincronizar-nodo` (`planes.sincronizar_nodo`) lo vuelve a mandar («Reintentar»; también para planes creados antes de encender el conector).
- **Servicio de cable**: `historial.ts` guarda `router_id` null en sus tramos.

| Acción                                            | Permiso                           | Eventos                                          |
| ------------------------------------------------- | --------------------------------- | ------------------------------------------------ |
| `CrearRouter`, `EditarRouter`                     | `routers.crear`, `routers.editar` | ver "Velocidad"                                  |
| `CrearRedIpv4`                                    | `redes.crear`                     | —                                                |
| `CrearPlan`, `EditarPlan`                         | `planes.crear`, `planes.editar`   | ver "Velocidad"                                  |
| `ImplementarPlan` (crea o edita `planes_routers`) | `planes.editar`                   | —                                                |
| `CrearBloqueIpv6`, `CrearPoolIpv6`                | `ipv6.crear`                      | —                                                |
| `EditarRedIpv4`                                   | `redes.editar`                    | —                                                |
| `EliminarRedIpv4`                                 | `redes.eliminar`                  | `router.redes_cambiadas`                         |
| `EditarBloqueIpv6`, `EditarPoolIpv6`              | `ipv6.editar`                     | —                                                |
| `MigrarRedIpv4`                                   | `redes.migrar`                    | los de `EditarServicio` por cada servicio movido |
| `MigrarBloqueIpv6`                                | `ipv6.migrar`                     | los de `EditarServicio` por cada servicio movido |

**Router anterior en la limpieza** (pedido de A2, 18 dic): `servicio.config_cambiada` con `router` lleva `router_anterior_id` (no con `routers.unir`); `ConsumidorRouterOS` lo pasa a `AplicarRedServicio`, que lo agrega a los objetivos como `limpieza` aunque no tenga historial del servicio en `audit.red`, para recalcular o borrar los padres y perfiles del plan en el router que el servicio dejó (cambio de router o pasar a cable). Prueba: `tests/network/routeros_reuso.spec.ts` («pasar a cable…»).

**Cuenta de ingreso en el formulario** (pedido de A3 del 16 dic, `contratos/cuentas-ingreso.md` §3): `POST /planes` y `PUT /planes/:id` aceptan `cuenta_ingreso { empresa_id?, cuenta_id?, componentes?[] { componente, cuenta_id } }` (`cuenta_id`: el componente principal; en combos, una por componente; null = la de siempre; ausente = sin cambio). `aplicarCuentaIngreso` (`app/core/cuenta_ingreso_formulario.ts`) llama a `AsignarCuentasIngreso` de A3 como acción anidada en la misma transacción (su fila `libro.asignar_cuentas`, su diff y `libro.cuentas_ingreso_cambiadas`). Lo que llega igual a lo guardado no hace nada; cambiarla sin `libro.asignar_cuentas` responde 403 y no guarda el plan. 422 `componente_inexistente` en `cuenta_ingreso.componentes.N.componente`; los errores de la cuenta son los de A3 (`cuenta_no_permitida`, …, en `cuenta_id`). Pruebas: `tests/network/planes_cuenta_ingreso.spec.ts`.

Lecturas en `consultas/routers.ts` y `consultas/planes.ts`.

Eventos: salvo los de velocidad (sección "Velocidad"), los cambios de asignación de un servicio salen de las acciones de `core` (`servicio.config_cambiada`, `asignacion.cambiada`). `EditarPlan` e `ImplementarPlan` reescriben `aaa:user:*` de los servicios afectados. No consume eventos.

### Tipo de plan (`tipos_plan.ts`, decisión del PM 19 oct)

- `network.planes.tipo` ∈ `residencial` (por defecto; los planes que ya existían quedaron así), `empresarial`, `dedicado`. Se crea y edita con el plan (`version`, diff en `audit.cambios`). No cambia la velocidad: no emite `plan.velocidad_cambiada` ni otro evento.
- Visible en `Plan.tipo`, `PlanEfectivo.tipo` y, de solo lectura, en `Servicio.plan_tipo`. Filtro `?tipo=` en `GET /planes` y `GET /servicios` (tipo del plan del servicio).
- **Reglas, solo advertencias** (`warnings[]` = `{ codigo, mensaje }` en las respuestas de crear y editar; nunca 422):
    - `plan_dedicado_asimetrico`: plan `dedicado` con `bajada_kbps` ≠ `subida_kbps`.
    - `plan_dedicado_compartido`: plan `dedicado` con `reuso` (compartición 1:N) ≠ 1.
    - `servicio_cliente_cf`: servicio (`POST /servicios`, `PUT /servicios/:id`) de un plan `empresarial` o `dedicado` cuyo cliente factura como CF (`tipo_documento_fiscal = 'cf'`).

### Adicionales incluidos en el plan

`GET/PUT /planes/:id/adicionales` (`DefinirAdicionalesPlan`, permiso `planes.editar`): lista de adicionales con su cantidad; el PUT reemplaza la lista y sube la `version` del plan. Reglas en `.claude/integration/contratos/adicionales.md` y `app/core/README.md`.

## Velocidad (`velocidad.ts`, semana 2)

Contrato: `.claude/integration/contratos/velocidad.md`. Única fuente del rate-limit para PPPoE y WISP.

- Plan: `reuso` (1..64), `garantizado_pct` (null = `100 / reuso`), `rafaga_bajada_kbps` / `rafaga_subida_kbps` (null = sin ráfaga), `rafaga_umbral_pct` (75), `rafaga_segundos` (16), `prioridad` (8). `planes_routers` los puede sobrescribir (null hereda).
- Router: `control_velocidad` (`simple` | `arbol_pcq`, reemplaza `modo_velocidad`, que sigue en la vista derivado y obsoleto), `capacidad_bajada_kbps`, `capacidad_subida_kbps`.
- `rateLimitServicio(planEfectivo, estado)` → `rx/tx ráfaga umbral tiempo prioridad limit-at`; `limitesPadrePlan(plan, activos)` → `max_limit` y `limit_at` del padre; `validarVelocidad` → 422 por campo (CIR ≤ MIR / reuso, umbral < MIR < ráfaga, rangos).
- Cambio de comportamiento: un plan sin campos nuevos conserva su velocidad, pero `rate_limit` pasa de `5000k/20000k` a la cadena completa `5M/20M 0/0 0/0 0/0 8 5M/20M` (el `limit-at` sale del reuso; con reuso 1 es el MIR).

| Acción                                                                           | Permiso                                          | Eventos                                             |
| -------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- |
| `EditarPlan` (campos de velocidad)                                               | `planes.editar`                                  | `plan.velocidad_cambiada` (`router_id: null`)       |
| `ImplementarPlan` (excepción de velocidad, `rate_limit_override`, `profile_ppp`) | `planes.editar`                                  | `plan.velocidad_cambiada` (`router_id`)             |
| `CambiarControlVelocidad` (`POST /routers/:id/cambiar-control-velocidad`)        | `routers.cambiar_control_velocidad` (solo admin) | `router.control_cambiado`                           |
| `EditarRouter` (capacidad)                                                       | `routers.editar`                                 | `router.control_cambiado` (`campos: ['capacidad']`) |

## QoS por clases: prioridad por protocolo en el árbol (`qos.ts`, pedido del PM 30 oct)

Contrato: `.claude/integration/contratos/qos.md`. Dentro del plan de cada cliente (familia árbol, `arbol_pcq`), el tráfico interactivo (DNS, VoIP, juegos) y la web van antes que las descargas pesadas, con clases que el admin define.

- Tablas: `network.qos_perfiles` (comunes o de una empresa; uno `predeterminado` con la semilla Interactivo, Streaming, Web, Descargas y Resto) y `network.qos_clases` (orden, prioridad 1–8, garantizado, tope, reglas de protocolo/puertos/DSCP/lista de destino, y para descargas `bytes_minimo` + `reclasifica_de`). `network.routers.qos_perfil_id` (null = el predeterminado).
- Se prende con el extra `qos` de la estrategia (router por tipo de conexión, o excepción por plan). Matriz: `qos_familia`, `qos_fasttrack`, `qos_costo` (máx. 1024 hojas por router) y la advertencia `qos_sin_cuello`.
- RouterOS (`objetosClasificacion`, `objetosQosPlan`, integrados en `estadoArbol` de `routeros/velocidad_router.ts`): clasificación de conexiones nuevas en cadenas de mangle por posición (sin `move`), salto por plan a su cadena (`argosisp-qos-plan-…`) que marca el paquete por clase, y hojas `plan → clase → PCQ`. IPv4 e IPv6. El reconciliador verifica lo escrito (`audit.red`, `operacion = verificar_qos`).

| Acción (`app/network/actions`)                                      | Permiso         | Eventos                                 |
| ------------------------------------------------------------------- | --------------- | --------------------------------------- |
| `CrearPerfilQos` (`POST /qos/perfiles`)                             | `qos.gestionar` | —                                       |
| `CrearClaseQos` (`POST /qos/perfiles/:id/clases`)                   | `qos.gestionar` | `qos.config_cambiada`                   |
| `EditarClaseQos` (`PUT /qos/clases/:id`)                            | `qos.gestionar` | `qos.config_cambiada`                   |
| `DesactivarClaseQos` / `ActivarClaseQos` (`POST /qos/clases/:id/…`) | `qos.gestionar` | `qos.config_cambiada`                   |
| `AsignarPerfilQos` (`POST /routers/:id/qos-perfil`)                 | `qos.gestionar` | `qos.config_cambiada` (con `router_id`) |

Lecturas: `GET /qos/perfiles` y `GET /qos/perfiles/:id` (con el costo en cada router) con `qos.ver`. Consume: el grupo `routeros` reconcilia los `routers[]` de `qos.config_cambiada`.

## Resolver una IP (`consultas/ip.ts`, tarea 13)

- `GET /ip/{ip}` (permiso `ip.resolver`) y `resolverIp(ip, cliente?)` para uso interno: busca en `network.sesiones` activas (IPv4 igual, IPv6 dentro de `prefijo_enlace_v6`/`prefijo_delegado_v6`) y en asignaciones vigentes (`ipv4_asignaciones`, `ipv6_asignaciones`). Gana el prefijo más largo (una IPv4 cuenta como /32); a igual longitud, la sesión activa y luego la más reciente. Responde `{ servicio_id, cliente_id, prefijo }`, 404 si nadie la tiene, 422 si no es IP.
- Índices GiST parciales sobre los prefijos IPv6 de sesiones activas (`1761100000001_network_indices_ip`).

## Vista previa del rate-limit (semana 3)

- `POST /api/v1/planes/vista-previa` (`planes.ver`): recibe los campos de velocidad del formulario de planes (`bajada_kbps`, `subida_kbps`, `*_limitada_kbps`, `reuso`, `garantizado_pct`, `rafaga_*`, `prioridad`, opcionales `rate_limit_override` y `activos`, por defecto 1) y devuelve `vistaPreviaVelocidad` de `velocidad.ts`: `rate_limit`, `rate_limit_limitado`, `garantizado_pct_efectivo`, `limit_at_servicio_kbps` y `padre` (`limitesPadrePlan` con `activos`). 422 por campo con `validarVelocidad`, igual que crear el plan. No guarda ni audita (es una lectura).

## Quién tenía una IP en una fecha (decisión del PM 28; `actions/buscar_historial_ip.ts`)

`GET /ip-historial?ip=&en=` (`ip.buscar_historial`, solo `admin` de fábrica): IPv4 o IPv6 en `network.sesiones` y el historial de asignaciones vigente en ese instante; devuelve servicio, cliente y sesión. Cada consulta queda en `audit.acciones` con los servicios devueltos. Retención `ip_historial.retencion_dias` (730): más atrás, 422 `fuera_de_retencion`. Es una lectura: no emite eventos. Hoy nada borra sesiones viejas (ver `.claude/integration/a1.md`).

## Falla general de red y caídas repetidas (decisión del PM 31; `incidentes_red.ts`, contrato Iris 0.13.0)

- `network.incidentes_red` (uno abierto por alcance `router`, `olt`, `pon` o `zona`) y `network.incidentes_red_servicios`. Cron `fallas_generales` (cada minuto, `incidentes_red.evaluar`): abre cuando los servicios activos o limitados sin sesión cuya última sesión terminó en la ventana (cualquier causa salvo `Admin-Reset`) cumplen el umbral (`falla_general.*`: 30 % y al menos 5 en 5 min de fábrica), amplía y cierra (`recuperado`) cuando ya no lo cumplen.
- A mano: `POST /incidentes-red` (`incidentes_red.abrir`, motivo obligatorio, afectados = servicios activos del alcance) y `POST /incidentes-red/:id/cerrar` (`incidentes_red.cerrar`).
- Lectura: `GET /incidentes-red`, `GET /incidentes-red/:id` y `GET /incidentes-red/:id/servicios?empresa_id=&cursor=&limit=` (≤ 1000, solo ids; 404 fuera del alcance), con `incidentes_red.leer` (también el usuario técnico de Iris). La de servicios pasa por la acción `incidentes_red.leer` (`actions/leer_servicios_incidente_red.ts`): cada lectura queda en `audit.acciones`, también el 404 (contrato Iris 0.13.0 §3.11, ajuste e).
- Tablero: `GET /incidentes-red/:id/afectados?cursor=&limit=&empresas=` (`incidentes_red.leer`, `limit` ≤ 200) devuelve por servicio `servicio_id, codigo (S-…), nombre, estado, empresa_id, empresa_nombre, cliente_id, cliente_nombre, plan_id, plan_nombre, router_id, conectado, conectado_desde, desconectado_desde`, por cursor `servicio_id` ascendente. Una consulta por página (joins y dos `LATERAL` sobre los índices parciales de `network.sesiones`), sin N+1. Filtra por la empresa activa (o `empresas=todas` con alcance global) y por el alcance del usuario (router o zona). `…/servicios` (solo ids) sigue igual para Iris.
- Eventos `red.falla_general_abierta` / `red.falla_general_cerrada`, uno por empresa afectada con el mismo `incidente_id`: `{ incidente_id, empresa_id, alcance, alcance_id, servicios_afectados: { cantidad, ids (≤ 5000) }, origen, desde, hasta }`. Nunca nombres ni direcciones.
- **Reapertura**: si el mismo alcance vuelve a caer después del cierre se abre un incidente **nuevo** (otro `incidente_id`); Iris reusa su ticket si la nueva falla llega dentro de los 30 minutos siguientes al cierre.
- Mientras un servicio está en un incidente abierto (o en su alcance), `servicio.caidas_repetidas` no se emite. El umbral de caídas por servicio es por empresa (`caidas.*`, 3 en 60 min); la alerta en Argos es `GET /red/caidas-repetidas` y `GET /servicios/:id/caidas-repetidas`.

