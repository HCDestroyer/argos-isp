# integraciones/equipos · equipos del cliente (A6)

Contrato Iris 0.9.0 §12 (bloque E): aprovisionar (A32), estado del equipo (A33) y cambio de Wi-Fi
(A35). Decisión del PM (21 nov 2026): **SmartOLT** para la fibra (ONU/ONT) y **GenieACS** (TR-069,
servidor propio) para configurar routers, CPE y Wi-Fi. Iris nunca ve credenciales de ninguno.

## Configuración: SmartOLT y ACS por separado (`contratos/equipos-olt-acs.md`)

SmartOLT y el ACS son **independientes**: una empresa puede tener uno, otro, los dos o ninguno.

| Ruta                                                 | Permiso                       | Qué hace                                                                                        |
| ---------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /integraciones/smartolt/instancias` (`/:id`)    | `smartolt.ver`                | Instancias de la empresa activa y compartidas, con sus OLT, vínculos y perfiles; token `***`    |
| `POST /integraciones/smartolt/instancias`            | `smartolt.crear_instancia`    | Nombre, subdominio, token, nota, encendida; compartida solo con alcance global                  |
| `PUT /integraciones/smartolt/instancias/:id`         | `smartolt.editar_instancia`   | Con `version` (409); token omitido = se conserva; `perfiles[]` (OLT + plan → preset)            |
| `DELETE /integraciones/smartolt/instancias/:id`      | `smartolt.eliminar_instancia` | `409 instancia_en_uso` si un equipo o un pedido en curso la usa                                 |
| `POST /integraciones/smartolt/instancias/:id/probar` | `smartolt.probar_instancia`   | Una llamada a `get_olts`: prueba y sincroniza las OLT; liga solas las del mismo nombre          |
| `POST /integraciones/smartolt/olts/:id/vincular`     | `smartolt.vincular_olt`       | Liga la OLT de SmartOLT con la OLT de Argos (`409 olt_ya_vinculada`, `422 olt_de_otra_empresa`) |
| `GET`/`PUT /integraciones/acs`                       | `acs.ver` / `acs.configurar`  | El ACS (GenieACS) de la empresa: URL, usuario, clave `***`, certificado propio, `pppoe_por_acs` |
| `POST /integraciones/acs/probar`                     | `acs.probar`                  | Prueba el NBI con lo guardado; no llama a SmartOLT                                              |

- Tablas: `integraciones.smartolt_instancias` (0..n por empresa; `empresa_id` null = compartida, decisión
  del PM), `integraciones.smartolt_olts` (las OLT de cada instancia, ligadas o no a `network.olts`),
  `integraciones.equipos_perfiles` (por OLT de SmartOLT y plan) y `integraciones.acs_config` (uno por
  empresa). Secretos cifrados con `#shared/cifrado` (`AAA_PPP_KEY`); nunca salen en respuestas, auditoría
  (`***`), eventos, `audit.red` ni logs.
- **Capacidad = encendida + probada**, por sistema (`gestionDe`): `ftth` con al menos una instancia
  operativa (propia o compartida), `tr069` con el ACS operativo, `wireless = ftth || tr069` (P2 abierta).
  Cambiar URL o secreto borra la prueba.
- **La instancia de un servicio** (`instanciaParaServicio`, §4.2): la guardada en el equipo o el pedido;
  si no, la de la OLT del servicio en Argos (servidor PPPoE → VLAN → puerto PON → OLT, o `planta.olt` por
  nombre) ligada a una OLT de SmartOLT; si no, la única operativa o la que tenga la serie (en dos:
  `fallido`, causa `otro`). La autorización usa la OLT que dice SmartOLT; si no es la esperada queda
  `olt_distinta` en la auditoría.
- Wi-Fi y PPPoE de la ONU **solo con el ACS** (decisión del PM, P3). `pppoe_por_acs` se decide al aceptar.
- Solo `https://`; `http://` con `EQUIPOS_PERMITIR_HTTP=true` (laboratorio). Fuera del laboratorio la URL no puede apuntar al propio servidor ni a enlace local (`127.0.0.0/8`, `::1`, `localhost`, `169.254.0.0/16`, metadatos de la nube): `#integraciones/destino_seguro`, igual en Nodo, Horus e Iris (auditoría de seguridad 2026-12, INF-4).
- **GenieACS va en otro servidor** (decisión del PM): su NBI detrás de un proxy con HTTPS, autenticación
  básica y lista de IP (`infra/genieacs/`). Si el certificado del proxy es de una autoridad propia, Argos
  confía en el certificado raíz guardado (PEM, solo para ese ACS). Errores claros en «Probar conexión».
- El equipo gestionado guarda su instancia: si el servicio cambia de empresa, el id del ACS deja de valer
  y la parte de SmartOLT solo vale si la instancia es compartida.

**Evento** `equipos.config_cambiada` (`sistema`, `empresa_id`, `instancia_id`, `accion`, `campos[]`,
`operativa`; nunca valores). Sin consumidores obligatorios; no va a Iris.

## Traer configuración de SmartOLT (v2 aprobada por el PM, 1 dic 2026)

Asistente de `.claude/diseno/decisiones-pm.md` («SmartOLT: traer configuración», pedidos 1 a 12). Rutas en
`start/routes/smartolt_traer.ts`; pruebas en `tests/integraciones/smartolt_traer.spec.ts` (SmartOLT simulado).
**Solo a pedido**: nada periódico; en SmartOLT nunca se escribe.

| Ruta                                                                           | Permiso                        | Qué hace                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /integraciones/smartolt/instancias/:id/configuracion`                     | `smartolt.traer_configuracion` | Lee SmartOLT (3 + 3 por OLT llamadas), guarda la lectura y la compara: por elemento `argos { estado, id, ligado, diferencias }` y `recomendado { accion, destino_id, motivo, requiere_dato }`; por categoría `{ total, ya, nuevas, distintas, no_aplica, ocultos, frase, recomendado }`; planes con `confianza`, `diferencia_pct`, `precio_sugerido`; `lectura_id`, `huella`, `leido_en` y `leido_por { id, nombre }`, `token_restringido`, `ocultos`, `solo_argos`, ONU; borrador con `cambio_desde_borrador`. 403/429 (`retry_after`)/502 sin datos a medias |
| `POST …/instancias/:id/traer/simular`                                          | `smartolt.traer_configuracion` | Mismo cuerpo que traer, en una transacción que se revierte: se crea, se liga, se omite, fallaría, falta decidir, VLAN que se escriben en el router y vista por OLT                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST …/instancias/:id/traer`                                                  | `smartolt.traer_configuracion` | `202 { traida_id }` (`Idempotency-Key` obligatoria); `409 smartolt_cambio`, `409 traida_en_curso`, 422 por elemento                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /integraciones/smartolt/traidas/:id`, `POST …/reintentar`                 | `smartolt.traer_configuracion` | Seguimiento (`hecho`, `fallido` con causa, problema y `reintentable`, `omitido`) y reintentar lo fallido: todo, o solo `elementos[]` (el «Reintentar» de una fila); `cambios[]` = otro nombre                                                                                                                                                                                                                                                                                                                                                                  |
| `GET …/instancias/:id/traidas`                                                 | `smartolt.traer_configuracion` | Historial; solo la última se puede deshacer y dice por qué no                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /integraciones/smartolt/traidas/:id/deshacer/simular`, `POST …/deshacer` | `smartolt.deshacer_traida`     | Elimina lo creado que nadie usa y suelta lo ligado; lo usado se queda con su motivo                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET`/`PUT`/`DELETE …/instancias/:id/borrador`                                 | `smartolt.traer_configuracion` | Una traída a medias por cuenta, con quién la guardó y `version` (409)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET`/`POST`/`DELETE …/instancias/:id/omitidos`                                | `smartolt.traer_configuracion` | «Omitir siempre» y «volver a sugerir»; no cambian la `huella` (la lectura y el borrador siguen valiendo)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /routers/:id/interfaces`                                                  | `red_acceso.descubrir`         | Interfaces del router para el desplegable «Interfaz» de una VLAN nueva: un `GET /rest/interface` (fila en `audit.red`, `operacion: interfaces_router`), sin dinámicas; `502 router_no_responde`                                                                                                                                                                                                                                                                                                                                                                |

- **Cada elemento por su acción de dominio** (`smartolt.traer_elemento`, worker `equipos`, job `traer`; el cron
  `pendientes` recoge lo que se perdió en Redis): `olts.crear` + `smartolt.vincular_olt`, puertos con
  `olts.editar`, `vlans.crear` (administrada: A2 la escribe en el MikroTik; solo con router e interfaz elegidos) o
  `red_acceso.adoptar`, `zonas.crear`, `planes.crear` (global, precio obligatorio, limitada 1 Mbps / 512 kbps por
  defecto) y `smartolt.ligar_perfil_plan`. Cada uno con su savepoint: un fallo no deshace lo demás.
- **Idempotencia por origen:** `core.ids_externos` con `sistema = smartolt:<instancia_id>` y tipos `olt`,
  `puerto_pon`, `vlan`, `zona` y `plan` (el plan creado desde un par de perfiles). Repetir no duplica.
- **Huella:** la lectura guarda lo dicho por SmartOLT; traer y simular la comparan otra vez con Argos de hoy. Si la
  huella cambió (o hay una lectura más nueva con otro SmartOLT): `409 smartolt_cambio`, nada se guarda. La huella
  **no cuenta los ocultos** (se calcula sobre todos los elementos, omitidos o no): «Omitir siempre» y «Volver a
  sugerir» no la cambian, así que a media traída el panel no vuelve a leer SmartOLT (pedido de A4, 1 dic 2026).
  Elegir un elemento oculto en traer o simular sigue siendo 422 `omitido_siempre`.
- **Simulador para pruebas:** `infra/smartolt-simulado` (un puerto por cuenta, los datos del e2e del panel;
  token con «403» o «429» para los errores). Pruebas: `tests/integraciones/smartolt_huecos.spec.ts`.
- **Puertos:** el identificador de Argos lleva el marco que usa la OLT (`0/1/3` para el `1/3` de SmartOLT); la
  comparación ignora el marco 0 (o el único marco de la OLT).
- **Perfiles por plan** (`integraciones.smartolt_planes_perfiles`): bajada y subida de SmartOLT por plan y cuenta
  (de los presets de autorización), más el preset de cada OLT en `equipos_perfiles` si esa OLT no tenía uno.
- **Deshacer:** solo la última traída, sin plazo, en orden inverso, cada elemento en su savepoint:
  `vlans.eliminar`, `smartolt.soltar_perfil_plan`, `planes.eliminar`, `olts.editar`/`olts.eliminar`,
  `zonas.eliminar` (las dos últimas, de A1, solo sin historial). La auditoría queda.
- Tablas: `smartolt_lecturas` (lecturas de más de 7 días sin uso se borran), `smartolt_borradores`,
  `smartolt_omitidos`, `smartolt_traidas`, `smartolt_traida_elementos`, `smartolt_planes_perfiles`;
  `smartolt_olts.subscription_expired` (se guarda al probar) y `smartolt_instancias.token_restringido`.
- **Eventos:** emite `smartolt.configuracion_traida` (al cerrar la traída) y `smartolt.traida_deshecha`, además
  de los de cada acción anidada. No consume ninguno.

## Rutas del contrato

| Ruta                               | Permiso                  | Qué hace                                                                                                                                                         |
| ---------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /servicios/:id/aprovisionar` | `servicios.aprovisionar` | Valida y acepta (`202 { aprovisionamiento_id, estado: en_proceso }`); repetir la clave ya terminada da `200` con el estado final (`releerRepeticion` de la ruta) |
| `GET /aprovisionamientos/:id`      | `servicios.aprovisionar` | Estado, `pasos[]` (`ip`, `equipo`, `wifi`, `activacion`), `causa`, `reintentable`, `detalle`, `equipo`, `senal`                                                  |
| `GET /servicios/:id/equipo`        | `servicios.ver_equipo`   | Estado en vivo (SmartOLT + GenieACS), lectura de menos de 60 s guardada; asistente: solo lo que permite §12.3                                                    |
| `POST /servicios/:id/wifi`         | `servicios.cambiar_wifi` | Valida, verifica al titular, tope 3 por día, acepta (`202 { solicitud_id }`)                                                                                     |

Errores: `409 servicio_no_pendiente`, `409 aprovisionamiento_en_curso` (`extensions.aprovisionamiento_id` e
`iniciado_por`), `422 capacidad_no_disponible` (0.14.3),
`409 unidad_en_otra_bodega` (simulando el comodato), `422 equipo_invalido`, `422 wifi_invalido`,
`422 wifi_no_disponible`, `422 aprovisionamiento_no_disponible`, `422 plan_no_permitido`,
`409 equipo_sin_gestion` (con `extensions.equipos[]` del inventario en A33, salvo al asistente),
`503 equipo_sin_respuesta`, `422 verificacion_requerida`, `429 demasiados_cambios_wifi` (`Retry-After`
hasta la medianoche de Guatemala).

## Contrato Iris 0.14.3 (`capacidades.ts`)

Solo con el token de Iris y un conector con contrato ≥ 0.14.3 (con uno anterior, todo como en la 0.14.2):

- **`capacidades.equipos[]`** en el canje y en `GET /integraciones/iris/estado`: una fila por empresa del
  token `{ empresa_id, estado_equipo, wifi, bienvenida, cobro_equipo }` (con Iris < 0.9.0, todas en false).
  `estado_equipo` = una instancia de SmartOLT o el ACS operativos; `wifi` = ACS operativo; `bienvenida` = aviso de
  bienvenida encendido y un canal con plantilla activa y configurado (también decide si notify pide
  `bienvenida_servicio` con `origen` o `bienvenida`); `cobro_equipo` = el concepto con
  `codigo_sistema = 'instalacion'` activo (columna de A3).
- **Orden**: alcance (`exigirServicioIris`: servicio de otra empresa = el 404 de uno que no existe),
  capacidad (`422 capacidad_no_disponible`, sin `extensions` ni datos de SmartOLT o del ACS) y después
  los errores de la ruta. Antes de todo eso corre el middleware de idempotencia: una clave guardada con
  la misma huella devuelve su `2xx` original aunque la marca ya esté en false, y una en curso
  `409 idempotencia_en_curso`; un `4xx` (también el `422`) no guarda la clave. Lo aplican `GET …/equipo`, `POST …/wifi`, el `wifi` de `aprovisionar`,
  `…/bienvenida/reenviar` y, en `cargo-unico`, solo las líneas del concepto de instalación.
- **Unidad del aprovisionamiento** (§12.2): se busca por `unidad_id`, `serie` o `mac` en todo el
  inventario. Con `tecnico`, vínculo I1 en la empresa (`403 actor_desconocido`) y la unidad en su bodega
  personal o de cuadrilla (se guarda en `bodega_id` y el comodato sale de ahí al activar, sin volver a
  mirar el actor: con la orden cerrada lo pide un agente) o ya asignada al servicio; sin `tecnico`, ya
  asignada. Otro lugar, también otra empresa: `409 unidad_en_otra_bodega` sin decir dónde.
- **Ajeno**: lo que pide el panel de Argos queda con `origen_tipo: argos_panel` y `origen_id: null`; el
  `409 aprovisionamiento_en_curso` lleva `iniciado_por` (`argos` | `iris`); `GET /aprovisionamientos/:id`
  suma `iniciado_por` y al token de Iris le recorta uno que no inició Iris; nunca `instalacion.*` a Iris
  de un `argos_panel`. Un comodato de Iris de una unidad ya en comodato en ese servicio responde como
  hecho (`inventario.asignar_comodato`), sin movimiento.

## Flujo asíncrono (`node ace equipos:worker`, cola BullMQ `equipos`)

```
servicios.aprovisionar ──▶ integraciones.aprovisionamientos (en_proceso, Wi-Fi cifrado)
        │ job aprovisionar (lock por id)       │ cron `pendientes` cada 30 s (reintentos, Redis perdido)
        ▼
equipos.preparar_aprovisionamiento: ONT en SmartOLT (por serie, perfil de su OLT y plan) y
        PPPoE / Wi-Fi por GenieACS (TR-098 o TR-181)        ── transitorio → reintenta 30 s, 1, 2, 4 min
        ▼
equipos.activar_aprovisionamiento: comodato + servicios.activar_instalacion (IP, activo, cobro)
        │ listo → instalacion.aprovisionada          error de negocio → equipos.fallar_aprovisionamiento
        ▼                                                          → instalacion.fallida
servicios.cambiar_wifi ──▶ integraciones.wifi_solicitudes ──▶ equipos.aplicar_wifi ──▶ equipo.wifi_resuelto
```

- Cada llamada a SmartOLT o GenieACS queda en `audit.red` (tipo `smartolt` o `genieacs`) con la
  respuesta del equipo, sin secretos (`limpiarSecretos` en `http.ts`).
- Timeouts y reintentos acotados (`http.ts`): lecturas con 2 reintentos (0,5 s, 1 s); autorizar una ONT
  y las tareas TR-069 sin reintento automático (el siguiente intento del pedido primero revisa si ya
  quedó hecho: ONU ya autorizada con `argos<servicio_id>`).
- Una tarea TR-069 que el equipo no ejecutó en la sesión se **borra** del ACS (`DELETE /tasks/:id`):
  nunca se aplica sola después de que Argos dijo «fallido».
- El SSID y la clave del Wi-Fi viven cifrados en la fila solo mientras está `en_proceso`.
- **Varias instancias de `equipos-worker`** (crecimiento horizontal): BullMQ reparte los jobs y el advisory
  lock de Postgres por pedido (`LOCK_EQUIPOS`/`LOCK_WIFI` + id) hace que solo una trabaje cada pedido;
  la otra lo omite. Además cada acción bloquea la fila del pedido (`FOR UPDATE`) y no hace nada si ya
  no está `en_proceso`.

## Paso Nodo (IPTV; contrato Iris 0.17.0 §12.2, N-A6 de A1)

En un servicio con IPTV, `aprovisionar` suma el paso `iptv` (con el token de Iris: si manda `iptv { usuario?, contrasena? }`
o habla ≥ 0.17.0). La contraseña va cifrada en `iptv_contrasena_cifrada` hasta usarla (CHECK: vacía al terminar). Después
de activar, `equipos.activar_aprovisionamiento` llama a `ejecutarPasoNodo` (`#core/iptv_aprovisionamiento`, de A1): encola el
alta en la cola de Nodo de A6 y guarda los ids en `iptv.envios`; el pedido queda `en_proceso`. El worker solo **lee** el
resultado de esos envíos mientras siguen en la cola y, cuando es final, `equipos.resolver_paso_iptv` lo cierra: `listo` con
`instalacion.aprovisionada` + `iptv { usuario, estado, equipos[] }`, o `fallido` con `nodo_rechazo` (`codigo_nodo`) o
`nodo_no_disponible` (10 min sin confirmar). `POST /aprovisionamientos/:id/reintentar-iptv` crea otro pedido `tipo: iptv`
(solo el paso Nodo, sin ONU, comodato ni activación; no mira la orden de Iris). `activar-instalacion` con `iptv` crea
uno igual (`paso_iptv.ts`, `crearPasoIptv`). `instalacion.*` llevan `tipo` (`instalacion` | `iptv`).

## Eventos

**Emite** (por outbox): `instalacion.aprovisionada`, `instalacion.fallida`, `equipo.wifi_resuelto`
(payloads en `contratos/eventos.md`; a Iris con contrato ≥ 0.9.0, salvo los de `origen_tipo: argos_panel`). La activación emite además los de
siempre (`servicio.estado_cambiado`, `asignacion.cambiada`, `inventario.comodato_asignado`…).
**Consume**: nada. notify consume `equipo.wifi_resuelto` (`aplicado` → aviso al titular
`equipo.wifi_cambiado`).
Desde el 3 dic 2026 también `equipo.accion_realizada` (panel: cambiar Wi-Fi, reiniciar, restaurar; no va a
Iris).

## TR-069 de SmartOLT junto al ACS (PM, 3 dic 2026; `contratos/equipos-olt-acs.md` §10)

- `tr069.ts`: `resolverFuente` elige la fuente **por servicio y equipo**: `smartolt_tr069` (ONU de una
  instancia con la marca `tr069` y la ONU con TR-069 activo según `get_onu_details`), `acs` (router o CPE
  inalámbrico, o respaldo de una ONU sin TR-069 que el ACS conoce) o `smartolt_omci` (ONU sin TR-069:
  estado, señal, reinicio). También `diagnosticoTr069` (Wi-Fi, historial y problemas derivados) y
  `hostsDelEquipo`.
- Acciones del panel: `servicios.cambiar_wifi_equipo`, `servicios.reiniciar_equipo`,
  `servicios.restaurar_equipo` (`POST /servicios/:id/equipo/wifi|reiniciar|restaurar`). Lecturas:
  `GET /servicios/:id/equipo/tr069` y `…/equipo/hosts`; `…/equipo/gestion` dice `fuente`.
- `aprovisionar` (A32) y `equipos.aplicar_wifi` (A35) usan SmartOLT TR-069 para el Wi-Fi de una ONT cuando
  aplica y el ACS para lo demás.
- Presupuesto por cuenta de SmartOLT en Redis (`SMARTOLT_PRESUPUESTO_HORA`, 900) y freno tras un 429.
- P4: `GET /integraciones/smartolt/instancias/:id/olts/:olt_id/perfiles` y
  `perfiles[].authorization_preset_nombre` en `PUT …/instancias/:id`.
- Respuestas a §10.8: la marca `tr069` de la cuenta se detecta sola (`smartolt.detectar_tr069`) y el
  apagado a mano se queda (`tr069_bloqueado`); `enable_tr069` con el perfil de la cuenta al aprovisionar;
  PPPoE por TR-069 sin ACS (`pppoe_por_tr069`); `servicios.cambiar_clave_onu` (solo admin y técnico);
  `servicios.reaplicar_equipo`; `smartolt.enlace_onu` en la ficha.
- Tarjeta «Equipo» (tableros `Pend1203Equipo*`, PM 3 dic 2026; contrato §10.12): `DiagnosticoTr069` trae
  `onu.modelo`, `onu.generica`, `capacidades { wifi, bandas[], puertos_lan, catv, telefono }` (del catálogo
  de tipos; genérica o desconocida = `null`) y `url_smartolt`. Acciones con `Idempotency-Key`, auditoría y
  `equipo.accion_realizada`: `POST …/equipo/reaplicar` (`resync_config`, `servicios.reaplicar_equipo`),
  `POST …/equipo/clave-web` (`change_web_user_pass`, `servicios.cambiar_clave_onu`, la clave como `***`
  y nunca guardada) y `POST …/equipo/restaurar` con `motivo` (admin y técnico). La migración
  `1796337052218` renombra los permisos viejos en roles y tokens.
- Gestión integrada (PM, 4 dic 2026; contrato §10.13, `gestion_onu.ts`): `POST …/equipo/reaprovisionar`
  (`servicios.reaprovisionar_equipo`: `update_sn` si la ONU sigue autorizada, o `authorize_onu` otra vez si
  ya no está) y `POST …/equipo/desaprovisionar` (`servicios.desaprovisionar_equipo`: `delete` con motivo).
  Admin y técnico. El comodato no se mueve: la respuesta dice si coincide. `DiagnosticoTr069.senal`: niveles
  guardados de `get_onu_details` y, con `vivo`, los de `get_onu_full_status_info` (uno por minuto).
- Límites de la señal por empresa y tecnología (`limites_senal.ts`, contrato §10.14): fibra (G.984.2 B+ de
  fábrica, C+ o personalizado; temperatura y CATV) e inalámbrico (RSSI, SNR, CCQ de uso común).
  `GET/POST /integraciones/equipos/limites-senal` y `…/restablecer` (`limites_senal.cambiar`,
  `limites_senal.restablecer`), con `version`, diff y `equipos.config_cambiada` (`sistema: senal`). El
  diagnóstico trae `senal.estados` y `senal.limites`; `GET /servicios/:id/equipo/inalambrico` (sin fuente
  de lectura todavía).
- Equipos en casa del cliente y sus claves (`equipos_cliente.ts`, contrato §10.15): antena, router y ONU
  por servicio con la clave cifrada; `GET/POST /servicios/:id/equipos-cliente`, `PUT …/:equipo_id`,
  `POST …/clave` (`equipos_cliente.fijar_clave`, también Iris por rol y serie o MAC) y `POST …/:equipo_id/
  ver-clave` (`equipos_cliente.ver_clave`, siempre auditado, nunca el token de Iris). Emite
  `servicio.equipos_cliente_cambiado` sin la clave. Consume `inventario.equipo_cambiado` e
  `inventario.comodato_asignado` (grupo `equipos_cliente` en `equipos:worker`) para dejar la serie y la MAC
  del rol al día antes de que Iris anote la clave (`iris.md` §14.4).
- `tipos_onu.ts` (§10.10): catálogo de tipos de ONU por cuenta (`get_onu_types`, al probar y a pedido),
  capacidades por modelo (CATV, Wi-Fi, TR-069, PPPoE, genérica) y los rechazos `onu_sin_catv` /
  `onu_sin_capacidad` antes de llamar a SmartOLT; lista `GET /integraciones/smartolt/equipos`.

## De dónde sale cada llamada (sin inventar endpoints)

**SmartOLT** — especificación oficial `https://www.smartolt.com/openapi.json` (OpenAPI 3.0.3 «SmartOLT
API 1.0», enlazada desde `https://api.smartolt.com`). Base `https://<subdominio>.smartolt.com`,
cabecera `X-Token`, cuerpos `application/x-www-form-urlencoded`, respuesta `{ status, response | error,
error_code }`.

| Uso                  | Ruta                                                                                                                                                                 | Verificado                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Probar               | `GET /api/system/get_olts`                                                                                                                                           | en la especificación (la doc pide no usarla como latido: solo a pedido) |
| Buscar ONU por serie | `GET /api/onu/unconfigured_onus?sn=`                                                                                                                                 | especificación                                                          |
| ¿Ya autorizada?      | `GET /api/onu/get_onus_details_by_sn/{sn}`                                                                                                                           | especificación                                                          |
| Autorizar            | `POST /api/onu/authorize_onu` (`olt_id`, `pon_type`, `sn`, `board`, `port`, `authorization_preset_id`, `onu_external_id`; `onu_type` si responde `specify_onu_type`) | especificación                                                          |
| Estado               | `GET /api/onu/get_onu_status/{onu_external_id}`                                                                                                                      | especificación                                                          |
| Señal                | `GET /api/onu/get_onu_signal/{onu_external_id}` (`onu_signal_1490` → `rx_dbm`, `onu_signal_1310` → `tx_dbm`)                                                         | especificación; el mapeo de `tx_dbm` está por confirmar                 |

**GenieACS** — `https://docs.genieacs.com/en/latest/api-reference.html` (NBI, puerto 7557),
`environment-variables.html` y `virtual-parameters.html`, más el código del NBI
(`lib/nbi.ts`, `lib/db/synth.ts`, `lib/cwmp/db.ts` de `genieacs/genieacs`).

| Uso             | Ruta o parámetro                                                                                                                       | Verificado                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Probar / buscar | `GET /devices/?query=<JSON>&projection=&limit=`                                                                                        | referencia del API; `limit` en `lib/nbi.ts`                                                                             |
| Por serie       | `query {"_deviceId._SerialNumber": …}`                                                                                                 | `DeviceID.SerialNumber` ↔ `_deviceId._SerialNumber` en `lib/db/synth.ts`                                                |
| Por MAC         | `…WANIPConnection.1.MACAddress` (ejemplo de la referencia), `…WANPPPConnection.1.MACAddress`, `Device.Ethernet.Interface.1.MACAddress` | solo la primera está en la doc                                                                                          |
| Tarea           | `POST /devices/<id>/tasks?connection_request&timeout=<ms>` con `setParameterValues`                                                    | referencia; `200` aplicada, `202` «Task queued but not processed» o «Task faulted» en `lib/nbi.ts`                      |
| Limpiar         | `DELETE /tasks/<id>`, `DELETE /faults/<device>:task_<id>`                                                                              | referencia y `lib/nbi.ts`                                                                                               |
| Wi-Fi TR-098    | `InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID` y `.KeyPassphrase`                                                        | referencia y `virtual-parameters.html`                                                                                  |
| Wi-Fi TR-181    | `Device.WiFi.SSID.1.SSID` y `Device.WiFi.AccessPoint.1.Security.KeyPassphrase`                                                         | la clave en `virtual-parameters.html`; el SSID es del modelo TR-181 (Broadband Forum), **pendiente** con equipos reales |
| PPPoE           | `…WANPPPConnection.1.Username/Password` (TR-098), `Device.PPP.Interface.1.Username/Password` (TR-181)                                  | modelo de datos BBF, **pendiente** con equipos reales                                                                   |
| Autenticación   | El NBI **no tiene**; Argos manda `Authorization: Basic` si la empresa guarda usuario y clave (proxy delante)                           | `environment-variables.html` (`NBI_INTERFACE`)                                                                          |

**Pendientes:** solo la primera red Wi-Fi (índice 1; una segunda banda de 5 GHz no se toca);
confirmar con equipos reales el formato de la serie de la ONT en el ACS (puede diferir del SN de
SmartOLT); la tecnología del servicio no se compara con `equipo.tipo` (Argos no la guarda); un equipo
viejo que no pasó por A32 se descubre por la serie o MAC de su comodato, sin pantalla para vincularlo
a mano.

Pruebas: `tests/integraciones/equipos_acs_aparte.spec.ts` (NBI por HTTPS con autenticación básica y
certificados generados con `openssl`, un ACS por empresa, dos workers sobre la misma cola),
`tests/integraciones/equipos_smartolt_genieacs.spec.ts` (SmartOLT y GenieACS simulados con
servidores HTTP locales, `equipos_simulado.ts`) y `tests/integraciones/iris_equipos_090.spec.ts`
(empresa sin integraciones).

## Corte manual de respaldo avisado a Iris (lote T3a; Iris 0.15.0 §13.2)

Argos **solo avisa**; Iris lleva la orden (`corte_catv` / `reconexion_catv`) y Argos guarda el estado
que devuelve (`cortes_manuales.ts`, tabla `integraciones.cortes_manuales`). Sin cola de cortes.

- **Cuándo:** `ConsumidorCortesManuales` (grupo `cortes_manuales` en `iris:worker`) toma cada
  `servicio.estado_cambiado` de un servicio con el componente `cable` y llama a
  `cortes_manuales.seguir_servicio`, que mira el estado **actual** del servicio: `suspendido` → pide el
  corte si SmartOLT no puede (`sin_onu`: sin equipo con ONU registrada; `instancia_no_operativa`);
  `activo` o `limitado` → cancela el corte abierto o, si ya está `resuelta`, pide la reconexión. Si SmartOLT
  o el ACS pueden (T3b/T3c, abajo), aquí no hay nada (`sin_respaldo`): la decisión es la misma función
  `resolverViaCatv` de `catv.ts`.
- **Acciones** (anidadas, no por API): `cortes_manuales.solicitar` (una abierta por servicio y acción;
  cancela la contraria; `solicitada` con un Iris ≥ 0.15.0 con la marca `corte_manual`, si no `sin_iris`),
  `cortes_manuales.cancelar` (`sin_iris` → `cancelada`; con Iris, `cancelada_en` y `version` + 1 hasta que
  Iris confirme `cancelada` o `resuelta`), `cortes_manuales.aplicar_estado` (webhook de Iris; tras un
  `resuelta`, vuelve a `seguir_servicio`: un corte hecho después de reactivar pide la reconexión) y
  `cortes_manuales.seguir_servicio`. Todas auditan; diff en `audit.cambios` (`corte_manual`).
- **Eventos:** emite `servicio.corte_manual_solicitado`, `servicio.corte_manual_cancelado` (con
  `estado_argos` interno) y `corte_manual.estado_aplicado` (interno). Consume `servicio.estado_cambiado`.
  Alertas internas (notify): solicitud `sin_iris` y `no_realizada`.
- **Ficha:** `GET /servicios/:id/cortes-manuales` (`servicios.ver`): las 20 más nuevas con `estado`
  calculado (`sin_respuesta` a las 24 h de `solicitada_en` sin `en_curso`, no terminal;
  `cancelacion_pedida` mientras Iris no confirma).

## Corte y reconexión del CATV por SmartOLT o el ACS (lotes T3b y T3c)

Contrato: `contratos/tipos-servicio.md` §5 y §5 bis. Código: `catv.ts`, `consumidor_catv.ts`, acciones
`seguir_catv_servicio.ts`, `procesar_ordenes_catv.ts`, `reintentar_catv.ts` y el catálogo
`*_modelo_catv_acs.ts`; tabla `integraciones.catv_ordenes`, `equipos_servicio.catv_estado` y
`integraciones.acs_modelos_catv` (migración `1797547874105`).

- **Cuándo:** `ConsumidorCatv` (grupo `catv` en `equipos:worker`) toma cada `servicio.estado_cambiado` de un
  servicio con el componente `cable` (en un `mixto`, solo esa parte) y llama a `catv.seguir_servicio`,
  idempotente por el id del outbox: `suspendido` corta; `activo` o `limitado` reconecta solo si Argos lo
  cortó (pasar a `limitado` no hace ninguna llamada: SmartOLT pide no cortar la misma ONU varias veces por
  semana). Una orden contraria aún `pendiente` se cancela.
- **Vía** (`resolverViaCatv`): SmartOLT si la ONU está ahí, su instancia está operativa y su CATV no es
  `no_soportado`; si no, el ACS si conoce el equipo y el modelo tiene su ruta TR-069 en
  `acs_modelos_catv`; si no, el respaldo a Iris (T3a) con `sin_onu`, `instancia_no_operativa`,
  `catv_no_soportado` o `acs_sin_parametro`. Nunca una ruta TR-069 inventada.
- **Worker:** `procesarCatv` (job `catv` de la cola `equipos` y el cron de 30 s) con advisory lock y
  `FOR UPDATE SKIP LOCKED`; `catv.procesar_ordenes` una vez por instancia de SmartOLT y una por orden del
  ACS. SmartOLT: una suelta en el acto, dos o más en `bulk_*_catv` con `async=1`; `queued`, lote o
  `409 onu_busy` quedan `en_curso` y se confirman con `check_bulk_task_status` (o `get_onus_catv_statuses`).
  429: espera sin contar el intento. «CATV not supported»: `no_soportado`, `derivada` y la vía siguiente.
  ACS: `setParameterValues` con el tipo del modelo y confirmación leyendo el parámetro. Cuatro intentos
  (1, 2 y 4 min) y luego `fallido` con respaldo `smartolt_fallo` / `acs_fallo`.
- **Eventos:** emite `catv.estado_cambiado` y `catv.fallido` (con `via`; no van a Iris) y, del catálogo,
  `equipos.config_cambiada` (`accion: modelo_catv`). Consume `servicio.estado_cambiado`. Las causas
  `acs_sin_parametro` y `acs_fallo` salen a Iris tal cual si declara `corte_manual_causas_acs` (contrato
  0.16.2) y, si no, como `catv_no_soportado` y `smartolt_fallo`.
- **API:** `GET /servicios/:id/catv` (`servicios.ver_equipo`), `POST /servicios/:id/catv/reintentar`
  (`catv.reintentar`, admin y soporte) y `GET|POST /integraciones/acs/modelos-catv`, `PUT|DELETE …/:id`,
  `POST …/:id/probar` (`acs.ver`, `acs.guardar_modelo_catv`, `acs.eliminar_modelo_catv`,
  `acs.probar_modelo_catv`; admin). Solo el panel.
- **Panel «Configuración de TV» (18 dic):** `POST /integraciones/acs/modelos-catv/probar` prueba una
  ruta **sin guardarla** (modelo, ruta, valores y tipo en el cuerpo, `servicio_id` opcional): la misma
  acción `acs.probar_modelo_catv` con `sin_guardar`, mismos 422, sin evento ni fila y sin escribir en el
  equipo (solo `getParameterValues`); responde `PruebaRutaCatv` con `clase_producto` (◆7). La lista trae
  `servicios_cable` por modelo (servicios con el componente `cable`, no retirados) y `GET /servicios`
  acepta `modelo_onu` (◆8). `GET /integraciones/acs/modelos-vistos` (`acs.ver`) lee las clases de
  producto del ACS (hasta `GENIEACS_MUESTRA_CLASES`, 5000; `truncado`) y devuelve las que no tienen ruta,
  con sus servicios de cable; `409 acs_no_operativo`, `502 acs_no_responde` (◆9).
- **Variables:** `CATV_MAX_INTENTOS` (4), `CATV_CONFIRMAR_CADA_S` (30) y `GENIEACS_MUESTRA_CLASES` (5000).
- **Pruebas:** `tests/integraciones/catv_corte.spec.ts` (SmartOLT y GenieACS simulados).

## CATV al cambiar el tipo de servicio (Iris 0.15.1 §13.4)

- `servicios.cambiar_tipo` llama anidada a `catv.seguir_cambio_tipo` cuando el plan nuevo agrega o quita el
  componente `cable`: `reconectar` al agregarlo (aunque Argos no lo haya cortado) y `cortar` al quitarlo,
  **aunque el servicio ya no tenga cable**. La orden lleva origen `cambio_tipo` (migración
  `1798126060827_create_catv_ordenes_cambio_tipos_table`) y la ejecuta `catv.procesar_ordenes` como cualquier
  otra (SmartOLT, o el ACS si el modelo tiene ruta).
- La derivación y el respaldo usan `accionDeseadaDeServicio`: con cable, la del estado; sin cable, `cortar`.
  Sin vía remota o con la orden fallida, `cortes_manuales.solicitar` pide el corte o la reconexión a Iris
  (`servicio.corte_manual_solicitado`); con `cable_quitado` acepta el corte de un servicio sin cable.
- Los consumidores de `servicio.estado_cambiado` siguen ignorando los servicios sin cable: después del
  cambio, un servicio que perdió el cable no recibe más órdenes por su estado.
- Prueba: `tests/integraciones/catv_cambio_tipo_0151.spec.ts`.
