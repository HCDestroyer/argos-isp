# CLAUDE.md — ArgosIsp

Este archivo lo leen todos los agentes. Es la ley del repositorio. Si una tarea te obliga a romper una regla de aquí, detente y pregunta al líder; no la rompas.

## Qué estamos construyendo

ArgosIsp es el sistema de gestión para un ISP en Guatemala, alternativa a Mikrowisp: clientes, servicios PPPoE (IPv4 + IPv6) controlados por RADIUS, facturación con libro contable de doble partida, cobros, promesas de pago, corte y reactivación automáticos, notificaciones, ACL, auditoría. Integraciones posteriores: FEL (INFILE), SmartOLT, Horus (tráfico), MCP para agentes de IA.

Plan completo en `.claude/PLAN.md`. Tu frente específico está en `.claude/agents/<tu-agente>.md` (`a1-nucleo` … `a6-infra`). El modelo de datos base está en `.claude/modelo-datos.md`. Lee los cuatro antes de escribir código.

## Stack (fijo, no se discute)

| Capa | Tecnología |
| --- | --- |
| Backend | AdonisJS 6 (TypeScript), Lucid ORM, VineJS |
| Base de datos | PostgreSQL 16, un schema por módulo: `core`, `network`, `billing`, `ledger`, `notify`, `audit` |
| Caché, colas, eventos | Redis 7, BullMQ |
| RADIUS | FreeRADIUS 3.2 con `rlm_rest` → servicio `aaa` (Node) |
| CoA / Disconnect | servicio `coa` (Node, paquete `radius`) |
| Router | MikroTik RouterOS 7, API REST para lo que no pasa por RADIUS |
| Frontend | Nuxt 4 + @nuxt/ui v4 + Tailwind CSS, tipos generados desde OpenAPI |
| Infra | Docker Compose (dev y lab), GitHub Actions |
| Node | 22 LTS, pnpm workspaces |

## Estructura del monorepo

```
apps/api         AdonisJS (paquete @argosisp/api): módulos de dominio, API REST, workers y crons (BullMQ)
apps/web         Nuxt: panel de administración (@argosisp/web)
apps/portal      Nuxt: portal del cliente y página de corte (@argosisp/portal)
services/aaa     Endpoints /aaa/authorize y /aaa/accounting para FreeRADIUS + config de FreeRADIUS
services/coa     coa-dispatcher: consume eventos y envía CoA/Disconnect al NAS
packages/contracts  OpenAPI generado desde apps/api y tipos TS para los frontends
infra/           docker-compose, scripts de MikroTik (.rsc), CI, seeds de laboratorio
.claude/         reglas (CLAUDE.md), plan, estado, integración, modelo de datos y agentes (agents/)
```

Cada agente es dueño de las carpetas que indica su brief. No toques carpetas de otro agente; si necesitas algo de otro módulo, pídelo por su interfaz pública (acción, evento o endpoint) y anótalo en tu propio archivo `.claude/integration/<tu-agente>.md` (reglas en `.claude/integration/README.md`; nunca edites el archivo de otro agente).

## Reglas de arquitectura

### 1. Toda la lógica vive en acciones de dominio

- `apps/api/app/<modulo>/actions/<verbo_sustantivo>.ts`. Una acción = una clase con `execute(input, ctx)`.
- Controladores, crons, webhooks, workers y el MCP solo validan entrada y llaman acciones. Cero lógica de negocio fuera de `actions/`.
- Toda acción recibe `ctx` con `actor` (usuario, token, agente, sistema), `canal` y `requestId`.
- Toda acción escribe su registro de auditoría dentro de la misma transacción. La clase base `DomainAction` ya lo hace; extiéndela.

### 2. Acciones explícitas, no PATCH de estados

`POST /servicios/:id/suspender`, `POST /facturas/:id/anular`, `POST /promesas`. Nunca `PATCH { estado: 'suspendido' }`. Cada acción tiene su permiso en el ACL con el mismo nombre (`servicios.suspender`).

### 3. Eventos con outbox

- Cambios de estado y hechos de negocio emiten eventos del catálogo (abajo). El evento se escribe en `audit.outbox` en la **misma transacción** que el cambio. Un relay lo publica a Redis.
- Consumidores idempotentes: un evento puede llegar dos veces.
- Las reactivaciones viajan por evento, nunca esperan al cron.

### 4. Libro contable inmutable

- Todo lo que mueve dinero genera un asiento de doble partida en `ledger`. Debe = Haber siempre; hay una restricción en base de datos que lo verifica.
- Nunca `UPDATE` ni `DELETE` sobre `ledger.*` ni `audit.*`. Errores se corrigen con asiento de reverso o nota de crédito.
- El saldo de un cliente es la suma de su auxiliar; no existe una columna `saldo`.
- Montos en `numeric(14,2)`; en TypeScript usar `decimal.js`. Prohibido `number` para dinero.

### 5. Invalidación explícita, nunca TTL

Cualquier caché (autorización RADIUS en Redis, mapa `ip → servicio_id`, catálogos) se invalida por evento cuando cambia el dato. No se configuran TTL como mecanismo de consistencia.

### 6. Idempotencia y concurrencia

- Toda operación que mueve dinero o estado acepta `Idempotency-Key` (header). Se guarda en `core.idempotency_keys` con la respuesta.
- Los crons procesan "todo lo pendiente hasta ahora", nunca "lo de hoy", con claves únicas (ej. factura = `servicio_id + periodo`).
- Ediciones de entidades llevan `version`; conflicto → 409.
- Cada job repetible de BullMQ corre con lock (solo una instancia).

### 7. API

- Rutas REST bajo `/api/v1`, recursos en español en plural: `/clientes`, `/servicios`, `/facturas`, `/pagos`, `/promesas`.
- Errores en formato RFC 9457 (`application/problem+json`) con `type`, `title`, `status`, `detail`, `errors[]`.
- Listas con paginación por cursor: `?cursor=&limit=`; respuesta `{ data, nextCursor }`.
- Token en `Authorization: Bearer`, nunca en el body.
- Todo endpoint tiene validador VineJS; el OpenAPI se genera de ahí (`pnpm contracts:build`). Si cambias un validador, regenera y commitea `packages/contracts`.

### 8. ACL

- Permiso = nombre de la acción (`facturas.crear`). Roles agrupan permisos. Alcance opcional por router, zona o caja.
- Roles base en seed: `admin`, `cajero`, `soporte`, `tecnico`, `contabilidad`, `lectura`.
- Un token de API o un agente de IA es un usuario con alcances acotados; pasa por el mismo ACL.

### 9. Auditoría

- `audit.acciones`: actor, canal, acción, entidad, entrada, resultado, request_id. Automática por `DomainAction`.
- Excepciones, declaradas con `auditarExito()` en la acción (los errores se auditan siempre):
    - Telemetría de alta frecuencia que no es una acción de nadie: el Interim-Update de accounting (`sesiones.actualizar`) cuando solo actualiza contadores.
    - Evaluaciones sin efecto: `servicios.evaluar_estado` solo deja fila cuando cambió el estado (decisión del PM, día 4). La acción que la llamó (pago, promesa, corte) queda auditada igual, y el corte deja su corrida en `registrar_corrida`.
    - Barrido de sesiones colgadas: `sesiones.cerrar_colgadas` (cron cada 5 min) solo deja fila cuando cerró alguna sesión; cada sesión cerrada deja su diff (`fin`, `causa_fin`) en `audit.cambios`.
    - Sondeo de sesiones PPPoE de routers sin RADIUS: `sesiones.sondear_ppp` (cron cada minuto) solo deja fila si abrió o cerró alguna sesión o falló.
    - Sondeo de contacto de los routers: `routeros.sondear` (cron cada 5 min) solo deja fila si algún router no respondió o falló; cada GET enviado queda igual en `audit.red`.
    - Proyecciones derivadas que se refrescan por evento (el refresco del dashboard): no dejan fila; son una caché del dato, no una acción de nadie.
    - Estado deseado de RouterOS sin cambios: `routeros.aplicar_servicio` y `routeros.reconciliar` solo dejan fila si corrigieron algo, fallaron o la validación de velocidad rechazó la configuración. Cada comando que sí se envía queda igual en `audit.red`.
    - Estado del túnel WireGuard: `routers.registrar_estado_wireguard` (el agente reporta el último handshake cada pocos segundos) solo deja fila cuando un router pasa de pendiente a conectado o al revés, o cuando cambia la clave del servidor; el registro, la rotación y la clave pegada a mano se auditan siempre.
    - Conciliación con Nodo (IPTV): `nodo.conciliar` (cron nocturno y «Conciliar ahora») deja una fila por lote solo si ese lote reenvió algo o falló; cada corrida queda igual en `integraciones.nodo_conciliaciones` y cada llamada reenviada en la cola `integraciones.nodo_envios`.
- `audit.cambios`: diff por campo en clientes, servicios, planes, plantillas, reglas. Datos sensibles (contraseñas PPPoE, credenciales, tokens) se registran como `***`.
- Actualizaciones masivas nunca usan `Model.query().update()`; pasan por una acción que registra cada fila.
- `audit.red`: cada CoA, Disconnect o comando a RouterOS con la respuesta del equipo.

### 10. Frontend

- Solo componentes de Nuxt UI (`UButton`, `UTable`, `UForm`, `UModal`…). Nunca `<button>`, `<input>` o `<table>` crudos.
- Indentación de 4 espacios en `<script>`, `<template>` y objetos `:ui`.
- Tipos y cliente HTTP desde `packages/contracts`; nada de interfaces duplicadas a mano.
- Composables en `composables/`, un recurso por composable (`useClientes`, `useFacturas`).
- Formularios con `UForm` + esquema `valibot` o `zod` espejo del validador del backend.
- Modo claro y oscuro funcionando; revisar en 390px y 1280px.
- **El diseño aprobado por el PM vive en `.claude/diseno/`** (tableros, decisiones y la herramienta para verlos en imagen). Panel y portal deben ser fieles a esos tableros: misma distribución, espaciado, componentes, textos y comportamiento. Si algo no puede hacerse igual, se avisa al líder para corregir el diseño; nunca se deja una diferencia callada.

### 11. Pruebas y Definition of Done

Una tarea está terminada solo si:

- [ ] La acción tiene pruebas de integración (Japa) contra Postgres real en Docker, y pasan en CI
- [ ] El endpoint está en el OpenAPI y `packages/contracts` se regeneró
- [ ] La acción registra auditoría y, si cambia estado, emite su evento por outbox
- [ ] `pnpm lint` y `pnpm typecheck` pasan en todo el workspace
- [ ] Hay un `README.md` corto en el módulo: qué hace, qué eventos emite y consume
- [ ] Actualizaste `.claude/integration/<tu-agente>.md` si dependes de otro agente

Prohibido marcar como terminado algo que "funciona en mi máquina" sin pruebas.

### 12. Trabajo en paralelo

Reglas que salen de los errores reales de los días 1 y 2. Son tan obligatorias como las anteriores.

- **Una sola fuente de verdad: el tablero.** Todo lo que se trabaja en ArgosISP está en `.claude/tablero.md` de la rama `tablero` (pedido del PM, 9 dic 2026): quién lleva cada tarea, su PR, el avance por frente, lo que falta y lo que está en lista. Antes de empezar, léelo; si la tarea ya tiene dueño, no la tomes. Actualízalo al tomar una tarea, al abrir su PR y al integrarla (o si se bloquea, con el motivo). Se sube directo a `tablero`, sin PR y sin forzar.
- **Rama correcta antes de tocar nada.** Empieza siempre con `git fetch origin && git checkout -B agente/<tu-agente> origin/agente/<tu-agente>` y comprueba que existen `.claude/CLAUDE.md` y `apps/api`. Un worktree puede nacer en un commit viejo.
- **Base de datos y puerto propios.** Las pruebas de `apps/api` corren con `DB_DATABASE=argosisp_test_<a1…a6>` y `PORT=34<n>` como variables de entorno (sin commitearlas). Nunca uses `argosisp_test` mientras otros agentes prueban: se borran las tablas entre sí. Lo mismo con Redis: `COLAS_PREFIJO=<agente>` y `AAA_REDIS_PREFIJO=<agente>:aaa:user:`; con el prefijo por defecto, `limpiarClavesAaa()` y `aaa:repoblar` de una suite borran las claves AAA de otra (así falló `tests/core/aaa_lotes.spec.ts` el día 5).
- **Archivos generados nunca a mano.** `packages/contracts/*` y `pnpm-lock.yaml` se regeneran (`pnpm install`, `pnpm contracts:build`). Para traer `main` a una rama usa `scripts/integrar.sh <rama>`: mezcla, regenera, corre lint, typecheck y pruebas, y solo sube con `--push`.
- **Una PR se mergea solo con CI en verde contra el `main` actual.** Si `main` cambió, se vuelve a integrar antes de mergear. Las PRs se mergean de una en una.
- **Fixtures fieles a la API.** Se tipan con `Schema<'X'>` de `packages/contracts` y llevan los mismos valores por defecto que devuelve la API. Nunca `{}` para un objeto tipado.
- **Errores visibles, nunca datos inventados.** Si un endpoint falla o responde 501, la pantalla muestra el error con "Reintentar" y no muestra totales, saldos ni estados calculados sobre datos vacíos (nada de "Q 0.00 · Al día" cuando no se pudo leer la cuenta).
- **Permisos con su nombre exacto.** El frontend usa los nombres de `apps/api/app/core/permisos.ts`. `pnpm verificar:permisos` (también en CI) falla si una ruta o menú pide un permiso que no existe.
- **Migraciones con `node ace make:migration`.** El nombre lleva la marca de tiempo real; nunca la inventes a mano (el día 3, A1, A3 y A6 crearon tres migraciones `1761100000001_*` distintas y su orden dependía del nombre).
- **Contratos entre módulos por escrito.** Formatos, nombres de claves y payloads compartidos viven en `.claude/integration/contratos/`. Se cambian en la misma PR que el código que los cumple.
- **Datos de demostración por la API.** `pnpm demo:datos` carga clientes, routers, planes y servicios pasando por las acciones (auditoría y eventos incluidos). Úsalo para probar pantallas contra el backend real antes de entregar.

### 13. Multiempresa

- Una instalación atiende varias empresas (NIT). Contrato completo: `.claude/integration/contratos/multiempresa.md`.
- Todo lo de un servicio y todo lo financiero lleva `empresa_id`; un asiento, un pago o una caja nunca mezclan empresas.
- Las consultas se filtran por la empresa activa (`ctx.empresaId`, cabecera `X-Empresa-Id`) y el alcance del usuario; el consolidado solo con alcance global.
- Con una sola empresa el sistema se comporta igual que antes: ninguna prueba ni pantalla cambia.
- **Empresa demo** (decisión del PM, 23 dic 2026): `core.empresas.es_demo` (inmutable, solo por consola con `demo:operacion --empresa-demo`) y `demo_cargada_en` (lo fija la acción de consola `empresas.marcar_carga_demo`). Nada de una empresa demo sale a personas ni a equipos: toda salida nueva (aviso, certificador, pasarela, equipo, router, RADIUS, webhook) pasa por `app/shared/empresa_demo.ts` y deja `omitido` con motivo `empresa_demo`. Lo que escribe en `ledger.*` y `audit.*` es permanente: se desactiva, no se borra.

### 14. Crecimiento horizontal (regla principal del PM)

- El sistema crece agregando servidores, no agrandando uno. Ningún componente puede asumir una sola instancia: API, workers, crons y consumidores corren en varias copias a la vez (locks de BullMQ, claves únicas e idempotencia, nada de estado en memoria compartido entre peticiones).
- Los servicios pesados o expuestos a la red de los clientes van en su propio servidor y Argos los alcanza por URL con credenciales: FreeRADIUS/`aaa`, `coa`, GenieACS (decisión del PM, 21 nov 2026) y lo que venga.
- La configuración de un servicio externo es por empresa cuando puede haber más de uno (un ACS, una OLT, una pasarela por empresa); nunca un único global implícito.
- Archivos y adjuntos en almacenamiento compartido, no en el disco de una instancia.

### 15. Seguridad (auditoría del 25 dic 2026, `docs/seguridad/index.md`)

- Toda acción que recibe el id de una entidad de empresa (empresa, cliente, servicio, caja, sesión, respaldo…) llama `exigirAccesoEmpresa` o filtra por `empresasDeLaLista(ctx.empresa)` **en la acción**, no solo en la ruta. Fuera del alcance: 403 `empresa_no_permitida` o 404.
- Toda salida HTTP a una URL que configura un usuario (integraciones, router, webhooks) pasa por `app/integraciones/destino_seguro.ts`: nada de loopback, `localhost` ni `169.254.0.0/16`.
- Los servicios internos exigen su token: `aaa` con `AAA_REST_TOKEN` y la API interna con `INTERNAL_TOKEN`. Los generan el instalador y `argosisp actualizar`; nunca un valor de ejemplo en producción. `/api/v1/internal/*` no se publica en el proxy.
- Webhooks entrantes: firma HMAC con comparación de tiempo constante, ventana de tiempo e idempotencia por id. Todo token o secreto se compara en tiempo constante.
- Secretos y credenciales nunca en respuestas, logs ni `audit.*`. Si aparece un campo sensible nuevo, va en `RUTAS_OCULTAS_LOG` (`config/logger.ts`) y en el enmascarado de `audit.cambios`.
- Panel y portal: sin `v-html`, `innerHTML` ni `javascript:` (lo vigila ESLint), CSV con `sinFormula` y redirecciones solo internas (`urlSegura.ts`). Las cabeceras de seguridad y la CSP están en `apps/web/server`, `apps/portal/server`, `app/shared/cabeceras_seguridad.ts` y los Caddyfile.
- Un hallazgo de seguridad se corrige con una prueba que falla sin el arreglo, y si el control puede volver a romperse, con una verificación automática en CI.

## Catálogo de eventos (nombre, payload mínimo)

| Evento | Emite | Payload |
| --- | --- | --- |
| `servicio.creado` | núcleo | servicio_id, empresa_id, cliente_id, router_id, plan_id; tipo_servicio (`internet` \| `cable` \| `iptv` \| `mixto`), componentes[]; router_id puede ser null (solo cable) |
| `servicio.eliminado` / `router.eliminado` | núcleo | servicio: servicio_id, empresa_id, cliente_id, router_id, user_ppp (o null; nunca la contraseña); router: router_id, empresa_id (con túnel sale antes `router.conexion_eliminada`). Solo sin historial (`contratos/eliminar.md`); con historial se retira |
| `servicio.estado_cambiado` | núcleo | servicio_id, empresa_id, de, a, motivo (`instalacion` al activar un `pendiente_instalacion`) |
| `servicio.config_cambiada` | núcleo | servicio_id, empresa_id, campos (plan, ips, prefijo_v6, router, tipo_conexion, mac, amarre_ip_mac, empresa, servidor_pppoe, credenciales: cambió user_ppp o pass_ppp, sin valores; precio: cambió el precio efectivo por plan, `costo_override` o plan temporal; coa hace Disconnect y routeros reescribe el /ppp secret), empresa_anterior_id (solo con `empresa`); router_anterior_id (con `router`: el router que tenía, o null al volver de cable; no con `union_routers`; routeros limpia ese router); motivo (opcional: `plan_temporal` con plan_temporal_id, o `union_routers` al unir routers duplicados, que no desconecta); origen_tipo/origen_id (opcional: la orden de Iris que lo pidió); campos incluye `tipo_servicio`; `credenciales_iptv` cuando cambió el usuario o la contraseña de TV (no desconecta: `coa` y `routeros` lo ignoran; `contratos/nodo-iptv.md`) |
| `asignacion.cambiada` | núcleo/IPAM | servicio_id, empresa_id, ipv4[], prefijo_enlace_v6, prefijo_delegado_v6, inicio, fin |
| `servicio.adicional_agregado` / `servicio.adicional_cambiado` / `servicio.adicional_quitado` | núcleo | servicio_id, cliente_id, empresa_id, adicional_id, asignacion_id, modalidad; agregado: origen, primer_periodo, bloqueo; cambiado: campos[], modalidad_anterior; quitado: origen, motivo. Nunca la credencial (`contratos/adicionales.md`) |
| `adicional.bloqueado` / `adicional.desbloqueado` | núcleo | servicio_id, cliente_id, empresa_id, asignacion_id, adicional_id, identificador, modalidad, estado_servicio, motivo (`contratos/adicionales.md`) |
| `sesion.iniciada` / `sesion.terminada` | aaa (o network: sondeo de PPPoE sin RADIUS) | servicio_id, nas_ip (null en sesiones por sondeo), acct_session_id, ipv4, prefijos_v6, origen (`accounting` \| `sondeo`); `sesion.terminada` además motivo (causa de fin) |
| `servicio.caidas_repetidas` | aaa (sesiones) | servicio_id, empresa_id, cliente_id, router_id, sesion_id, sesiones, desde, hasta, umbral, ventana_minutos, causas (una vez por servicio y ventana; `contratos/eventos.md`) |
| `factura.emitida` / `factura.vencida` / `factura.anulada` | billing | factura_id, empresa_id, servicio_id, cliente_id, total, vence; solo en facturas `iris_orden` además origen_tipo, origen_id, numero, estado, saldo, moneda (A36); suscripcion_id (o null; en facturas de suscripción servicio_id va null) |
| `pago.registrado` / `pago.anulado` | billing | pago_id, empresa_id, cobro_id (o null), cliente_id (pagador), monto, metodo, facturas[], clientes[] (pagador y dueños de las facturas); origen (`iris`, solo en el pago de un comprobante de Iris); si toca facturas `iris_orden` además factura_id, origen_tipo, origen_id, fecha, facturas_iris[] (A36); suscripcion_id (o null; en facturas de suscripción servicio_id va null); solo en pago.registrado además certificacion (`automatica` \| `solicitada` \| `omitida`; solo cuando decidió la caja: `elige_operador` o `manual` con FEL `opcional`; ausente = `automatica`) (`contratos/certificacion-en-caja.md`) |
| `pago.reasignado` | billing | reasignacion_id, pago_id, empresa_id, cliente_id (pagador = dueño de las facturas), factura_origen_id, destino (`saldo_a_favor` \| `factura`), factura_destino_id (o null), facturas[], monto, motivo, origen (`manual` \| `anulacion_factura`), anulacion_factura_id (o null), servicios[]. El pago sigue `registrado`; uno por movimiento |
| `pago.disputa_abierta` | billing | pago_id, empresa_id, cobro_id, cliente_id (pagador), monto, proveedor, motivo (contracargo de la pasarela; una vez por pago) |
| `pago.diferencia_cerrada` | billing | pago_id, empresa_id, cliente_id (pagador), facturas[], monto (saldo pequeño cerrado como gasto 5.3.05) |
| `pago.saldo_devuelto` / `pago.devolucion_anulada` | billing | devolucion_id, empresa_id, cliente_id, monto; devuelto: metodo (`transferencia` \| `cheque`), cuenta_bancaria_id, pagos[]; anulada: motivo |
| `bonificacion.registrada` | billing | bonificacion_id, empresa_id, cliente_id, servicio_id, periodo, origen, bruto |
| `nota_credito.emitida` | billing | nota_credito_id, empresa_id, factura_id, servicio_id (o null), cliente_id, monto, motivo; suscripcion_id (o null; en facturas de suscripción servicio_id va null) |
| `nota_credito.anulada` | billing | nota_credito_id, empresa_id, factura_id, cliente_id, monto, motivo; suscripcion_id (o null; en facturas de suscripción servicio_id va null) |
| `promesa.creada` / `promesa.cumplida` / `promesa.incumplida` / `promesa.cancelada` | billing | promesa_id, empresa_id, cliente_id, servicio_id, tipo (`promesa` \| `reconexion_temporal`), canal, comprobante_id, vence, monto, origen; cancelada además estado (`cancelada` \| `rechazada`), motivo, detalle |
| `cuenta_bancaria.cambiada` | billing | cuenta_bancaria_id, empresa_id, campos[] (banco_id, numero, alias, titular, tipo, moneda, activa; solo nombres), activa (después del cambio), creada. A Iris solo con contrato ≥ 0.8.0 |
| `caja.abierta` | ledger | caja_id, empresa_id, turno_id, cajero_id, esperado, contado, diferencia, motivo (`falto_al_cerrar` \| `se_tomo_cambio` \| `error_al_contar` \| `otro` \| null), turno_anterior_id (o null), entrega_recibe_id (o null). Nunca la nota. Con diferencia queda el asiento `apertura_caja` (faltante 5.2.06 / Caja, sobrante Caja / 4.1.04), sin cargar a nadie |
| `caja.cerrada` | ledger | caja_id, empresa_id, cajero_id, esperado, contado, diferencia |
| `portal.config_cambiada` | núcleo (empresas) y portal (portal de corte) | empresa_id (null = configuración global del portal de corte), campos[] (`url_corte`, `portal_v4`, `portal_v6`, `portal_puerto`, `modo_suspension`, `corte_identificacion`; nunca valores), router_id (solo con `corte_identificacion`: reconcilia ese router). Lo consumen `routeros` (reconcilia el corte si cambió algo de red) y `coa` (relee el modo de suspensión) |
| `portal.codigo_corte_emitido` | portal (routeros) | codigo_corte_id, servicio_id, empresa_id, cliente_id, router_id; nunca el código (`contratos/corte-identificacion.md`) |
| `notificacion.enviada` | notify | cliente_id, canal, evento_origen, estado |
| `notificaciones.config_cambiada` | notify | configuracion_id, empresa_id (null = global), campos[] |
| `respaldo.creado` / `respaldo.fallido` / `respaldo.descargado` / `respaldo.borrado` | operación (respaldos) | respaldo_id; creado: clave, tamano_bytes, cifrado, origen (`manual` \| `programado`), ubicacion; fallido: origen, causa; descargado: usuario_id, parte (solo al empezar en el byte 0); borrado: clave, usuario_id, motivo (texto obligatorio de quien borra, 5 a 500 caracteres; también en la auditoría de `respaldos.borrar`) (`contratos/respaldos-y-migracion.md` §6) |
| `exportacion.generada` | importación (exportación portable) | exportacion_id, empresa_id, formato (`csv`), entidades[] (las nueve del formato canónico), filas (por entidad), tamano_bytes, usuario_id (o null por consola). Una por exportación lista; nunca contenido, rutas ni montos (`contratos/respaldos-y-migracion.md` §5.2) |
| `sesion.desconexion_solicitada` | network | sesion_id, servicio_id, nas_ip, acct_session_id, user_ppp, motivo |
| `sesion.velocidad_solicitada` | network (sincronizar plan) | sesion_id, servicio_id, nas_ip, acct_session_id, user_ppp, estado, rate_limit, motivo (CoA de velocidad, nunca Disconnect) |
| `coa.fallido` | coa | servicio_id (o null), nas_ip, tipo (coa/disconnect), error |
| `aaa.caido` / `aaa.recuperado` | network (vigía) | nodo, desde, hasta (recuperado), ultimo_error |
| `comprobante.recibido` / `comprobante.aprobado` / `comprobante.rechazado` | billing | comprobante_id, empresa_id, cliente_id, pago_id, motivo, servicio_id, canal (`portal` \| `panel` \| `iris`), monto, causa (solo al rechazar), servicio_estado, origen (`iris` o null). Con `origen: iris` en `comprobante.*`, `pago.registrado`, `promesa.*` o `servicio.estado_cambiado`, el hecho nació en Iris y notify no avisa al cliente (`contratos/iris.md` §9.2) |
| `plan.velocidad_cambiada` | núcleo | plan_id, router_id (null = todos), campos[] |
| `router.estrategia_cambiada` | núcleo (control de velocidad) | router_id, plan_id (null = la del router), de, a, capas[] (aplicacion, padre, tipo_cola, extras), reconectar, motivo (`unificar` al quitar las excepciones por plan: el modo es uno por router; `contratos/control-velocidad.md`) |
| `router.tipo_conexion_cambiado` | núcleo (tipo de conexión del router) | router_id, empresa_id (o null), de, a (`pppoe` \| `ip_estatica` \| `dhcp_fija`), servicios[], motivo (`cambio` \| `unificar` \| `edicion`). El tipo es uno por router y el servicio lo toma del router (`contratos/tipo-conexion-router.md`) |
| `router.redes_cambiadas` | núcleo (redes, IPv6, unir routers) y, de respaldo, routeros | router_id, empresa_id (null). Uno por router y transacción; lo consume el agente WireGuard para releer las redes de clientes del peer (`contratos/corte-identificacion.md` §5 ter) |
| `router.control_cambiado` | núcleo | router_id, de, a, capacidad_bajada_kbps, capacidad_subida_kbps, campos[], motivo |
| `router.conexion_generada` / `router.conexion_registrada` / `router.conexion_rotada` / `router.conexion_eliminada` | núcleo (conexión WireGuard) | router_id, empresa_id; generada: actor; registrada: ip_tunel. Nunca claves ni secretos (`contratos/conexion-routers.md`) |
| `router.radius_cambiado` | núcleo | router_id, empresa_id, campos[] (`nas_ip`, `radius_secret`, `modo_seguridad`; nunca el valor); al crear, editar o registrar el túnel. Lo consume `aaa` para regenerar los clientes de FreeRADIUS |
| `red_acceso.cambiada` | núcleo (red de acceso) | router_id (null en OLT y puerto PON), empresa_id (o null), entidad (olt, puerto_pon, vlan, servidor_pppoe), entidad_id, accion (creada, editada, eliminada, adoptada, tomar_control), estado (administrado, adoptado o null), campos[] (solo nombres; `local_address` cuando cambia el gateway efectivo). Lo consume `routeros` para lo administrado (`contratos/red-acceso.md`) |
| `routeros.fallido` | network (RouterOS) | servicio_id (o null), router_id, operacion, error |
| `qos.config_cambiada` | network (QoS) | perfil_id, empresa_id, clase_id, router_id, campos[], routers[] (`contratos/qos.md`) |
| `servicio.datos_cambiados` | núcleo | servicio_id, empresa_id, empresas[], cliente_id, campos[] (direccion, coordenadas, referencia, contacto_nombre, contacto_telefono; solo nombres). No lleva cambios de red; campos[] también nombre y precision_m; origen_tipo/origen_id (opcional) |
| `catalogo.cambiado` | núcleo | catalogo (`zona` \| `plan` \| `router`), id, empresa_id (o null = compartido; en plan siempre null), campos[] (nombre, activo, coordenadas, precio en plan); en plan, campos[] también modo y routers; en plan, campos[] también `tipo_servicio` y `componentes` |
| `fiscal.localizacion_instalada` | fiscal | empresa_id, pais, codigo, de_codigo |
| `fiscal.parametros_cambiados` | fiscal | empresa_id (null = global), claves[], vigente_desde |
| `fiscal.config_cambiada` | fiscal | empresa_id, campos[] (regimen, fel_modo, proveedor, credenciales, establecimientos, frases, agente_retenedor_iva); nunca valores secretos |
| `libro.integridad_rota` | ledger (sellador) | empresa_id, sello, asiento_id, esperado, obtenido |
| `libro.bloqueo_cambiado` | ledger | empresa_id, tipo, hasta, anterior |
| `libro.checks_verificados` | ledger | empresa_id, tipo, periodo, anomalias[] |
| `libro.proceso_bloqueado` | billing (crons) | empresa_id, proceso, tipo, hasta, fecha, documentos, ejemplos[] |
| `ejercicio.cerrado` / `ejercicio.reabierto` | ledger | empresa_id, cierre_id, anio; cerrado: resultado, isr, reserva_legal; reabierto: motivo |
| `libro.cuentas_ingreso_cambiadas` | ledger (cuentas de ingreso) | empresa_id, ambito (`defecto` \| `plan` \| `concepto` \| `adicional`), clave (solo en defecto: `internet` \| `cable` \| `iptv` \| `adicional` \| `concepto`), referencias[] (id, componente, de, a; vacío en defecto), componente (si fue uno solo), de (solo en defecto), a. de y a son códigos de la cuenta propia (null = la de siempre o la de fábrica); nunca montos. Uno por acción que cambió algo; solo afecta las facturas nuevas (`contratos/cuentas-ingreso.md`) |
| `libro.emitido` | fiscal (libros) | emision_id, empresa_id, libro, desde, hasta, folio_inicial, folio_final, formato, sha256, reimpresion_de |
| `fiscal.vencimiento_proximo` / `fiscal.limite_pc` | fiscal (cron calendario) | vencimiento_proximo: obligacion_id, empresa_id, impuesto, periodo_desde, periodo_hasta, formulario, vence_en, dias, umbral (7, 3, 1, 0); limite_pc: empresa_id, umbral_pct, acumulado, limite, anio |
| `declaracion.calculada` / `declaracion.revisada` / `declaracion.presentada` / `declaracion.pagada` | fiscal (declaraciones) | declaracion_id, empresa_id, impuesto, periodo_desde, periodo_hasta, vence_en, monto, version |
| `declaracion.pago_anulado` | fiscal (declaraciones) | declaracion_id, empresa_id, impuesto, periodo_desde, periodo_hasta, vence_en, monto, version, pago_id, asiento_id, motivo |
| `dte.certificado` / `dte.rechazado` / `dte.anulado` | fiscal (FEL) | dte_id, empresa_id, documento_tipo, documento_id; certificado: tipo_dte, autorizacion, serie, numero, contingencia; rechazado: error, definitivo; anulado: motivo |
| `fel.contingencia_cambiada` | fiscal (FEL) | empresa_id, activa, motivo |
| `factura.sustituida` | billing | factura_id, nueva_factura_id, empresa_id, servicio_id, cliente_id, motivo |
| `cobros.liquidados` | ledger | liquidacion_id, empresa_id, proveedor, bruto, comision, neto, pagos[] |
| `caja.depositada` | ledger | deposito_id, empresa_id, caja_id (null si salió de la custodia), cuenta_bancaria_id, cuenta_id, monto; origen (`turno` \| `custodia`), custodio_id (o null) |
| `caja.deposito_anulado` | ledger (cajas) | deposito_id, empresa_id, caja_id (o null), origen (`turno` \| `custodia`), custodio_id (o null), cuenta_bancaria_id (o null), cuenta_id, monto, motivo. El efectivo vuelve a la custodia o al turno |
| `caja.entregada` / `caja.entrega_recibida` / `caja.entrega_rechazada` | ledger (cajas y custodia) | entrega_id, empresa_id, caja_id, entregado_por, monto; entregada: turno_id, recibe_id, autoentrega; recibida: recibido_por, contado, diferencia (a cargo de quien entregó), custodia, sobre_tope; rechazada: turno_id, recibe_id, motivo |
| `cajas.ajustes_cambiados` | ledger (cajas) | empresa_id, campos[] (`fondo_cobros`, `custodia_plazo_dias`, `custodia_tope`, `autoentrega`; solo nombres) |
| `banco.extracto_importado` / `banco.conciliado` | ledger | extracto_id o conciliacion_id, empresa_id, cuenta_bancaria_id, cuenta_id, lineas, monto; conciliado: linea_id |
| `banco.diferencia_pendiente` / `banco.diferencia_aprobada` / `banco.diferencia_rechazada` | ledger (conciliación) | diferencia_id, empresa_id, cuenta_id, linea_id, monto; pendiente: sentido (`menos` \| `mas`), razones[] (`motivo`, `tope_linea`, `tope_dia`), solicitado_por, aprobadores[]; aprobada: conciliacion_id, solicitado_por, aprobado_por; rechazada: solicitado_por, rechazado_por, motivo |
| `banco.diferencias_config_cambiada` | ledger (conciliación) | empresa_id, motivo_id (null = cambió el tope), campos[] (solo nombres) |
| `cartera.castigada` | ledger | castigo_id, empresa_id, cliente_id, facturas[], monto |
| `compra.registrada` / `compra.anulada` | ledger | compra_id, empresa_id, proveedor_id, total, iva, periodo_iva |
| `anticipo_proveedor.registrado` / `anticipo_proveedor.aplicado` / `anticipo_proveedor.anulado` / `anticipo_proveedor.aplicacion_anulada` | ledger (compras) | anticipo_id, empresa_id, proveedor_id, monto; registrado: metodo (`caja` \| `banco` \| `cuenta_bancaria`), cuenta_id; aplicado: aplicaciones[] (aplicacion_id, compra_id, monto), saldo; anulado: motivo; aplicacion_anulada: aplicacion_id, compra_id, motivo |
| `constancia.por_recibir` / `constancia.recibida` | billing / ledger (retenciones, B10) | por_recibir_id, empresa_id, cliente_id, pago_id, impuesto (`iva` \| `isr`), monto; por_recibir: factura_id (o null), impuesto_codigo; recibida: constancia_id, asiento_id |
| `activo.dado_de_baja` | ledger | activo_id, empresa_id, motivo, valor_libros |
| `lealtad.programa_cambiado` | lealtad | programa_id, empresa_id, campos[] |
| `lealtad.puntos_acumulados` | lealtad | movimiento_id, empresa_id, cliente_id, servicio_id, regla_id, puntos, vence_en |
| `lealtad.puntos_revertidos` | lealtad | movimiento_id, empresa_id, cliente_id, puntos, origen_tipo, origen_id |
| `lealtad.puntos_por_vencer` / `lealtad.puntos_vencidos` | lealtad (cron) | empresa_id, cliente_id, puntos; por vencer: vence_en, lote_id; vencidos: movimiento_id |
| `lealtad.referido_calificado` | lealtad | referido_id, empresa_id, referidor_id, cliente_id |
| `lealtad.canje_reservado` / `lealtad.canje_aplicado` / `lealtad.canje_revertido` | lealtad | canje_id, empresa_id, cliente_id, servicio_id, premio_id, tipo, puntos, factura_id |
| `sorteo.bases_publicadas` | lealtad (sorteos) | sorteo_id, empresa_id, bases_hash, compromiso, fecha_sorteo |
| `sorteo.corte_cerrado` | lealtad (sorteos) | sorteo_id, empresa_id, participantes, boletos, lista_hash |
| `sorteo.ejecutado` | lealtad (sorteos) | sorteo_id, empresa_id, ganadores[] (cliente_id, tipo, posicion) |
| `sorteo.premio_entregado` | lealtad (sorteos) | sorteo_id, empresa_id, cliente_id, posicion |
| `sorteo.cancelado` | lealtad (sorteos) | sorteo_id, empresa_id, motivo |
| `sorteo.entrega_anulada` | lealtad (sorteos) | sorteo_id, empresa_id, cliente_id, posicion, motivo |
| `sorteo.ganador_notificado` | lealtad (sorteos) | sorteo_id, empresa_id, ganador_id, cliente_id, posicion, tipo, codigo, premio, reclamar_antes, sustituye_a |
| `sorteo.premio_no_reclamado` | lealtad (sorteos) | sorteo_id, empresa_id, ganador_id, cliente_id, posicion, premio_posicion, suplente_id, motivo |
| `sorteo.acta_cerrada` | lealtad (sorteos) | sorteo_id, empresa_id, acta_hash |
| `inventario.movimiento_registrado` | inventario | movimiento_id, empresa_id, tipo, producto_id, bodega_id, cantidad, costo_total, unidad_id, servicio_id, origen_tipo, origen_id (`contratos/inventario.md`) |
| `inventario.comodato_asignado` / `inventario.comodato_devuelto` | inventario | unidad_id, empresa_id, servicio_id, cliente_id, producto_id, serie, mac; devuelto: condicion, bodega_id |
| `inventario.equipo_por_recuperar` | inventario | unidad_id, empresa_id, servicio_id, cliente_id, producto_id, serie, mac |
| `inventario.unidad_estado_cambiado` | inventario | unidad_id, empresa_id, producto_id, serie, mac, de, a (disponible, en_comodato, por_recuperar, revision, garantia, dada_de_baja, no_recuperada…), motivo (código), servicio_id, origen_externo_tipo, origen_externo_id. Nunca costos, RMA ni notas (`contratos/inventario.md` A48) |
| `inventario.equipo_cambiado` | inventario | cambio_id, empresa_id, servicio_id, cliente_id, sale { unidad_id, estado }, entra { unidad_id, estado }, motivo, destino_sale, cobro_propuesto (bool), origen_externo_tipo, origen_externo_id (A48) |
| `inventario.recuperacion_intentada` | inventario | intento_id, unidad_id, empresa_id, servicio_id, cliente_id, intento_n, motivo, serie_enmascarada, origen_externo_tipo, origen_externo_id (A48) |
| `inventario.existencia_minima` | inventario | empresa_id, producto_id, bodega_id (o null), cantidad, minimo |
| `inventario.conteo_cerrado` | inventario | conteo_id, empresa_id, bodega_id, faltante, sobrante, lineas |
| `inventario.traslado_enviado` / `inventario.traslado_recibido` / `inventario.traslado_cancelado` | inventario (órdenes de traslado) | traslado_id, empresa_id, bodega_destino_id, tecnico, estado, lineas[], enviado_en; recibido: recibido_en, recibido_por, metodo_recepcion, origen; cancelado: cancelado_en, motivo (`contratos/inventario.md` Fase D); con bodega de cuadrilla además cuadrilla_id (A47) |
| `inventario.ia_config_cambiada` | inventario | empresa_id (o null), campos[] (nunca la clave) |
| `cliente.actualizado` | núcleo | cliente_id, empresa_id, empresas[], campos[] (nombre, tipo, codigo, nit_cui, tipo_documento_fiscal, telefono, movil, email, direccion, coordenadas, zona_id, referencia, contactos_registrados (Iris 0.15.1: cambió alguno de los tres booleanos); solo nombres, nunca valores); billing (perfil fiscal, B4) lo emite también con campos[] `tipo_impuesto` y `retiene_isr` |
| `cliente.contactos_cambiados` | núcleo | cliente_id, empresa_id (o null), contacto_id, accion (`creado` \| `editado` \| `quitado`), campos[] (nombre, relacion, servicios, permisos, telefonos, persona_cliente_id; solo nombres), persona_cliente_id (o null); opcionales persona_anterior_id, motivo (`vinculo_roto`), numeros_agregados. Nunca números (`contratos/iris.md` A42/A46) |
| `cliente.identidad_registrada` | núcleo | cliente_id, empresa_id, identidad_id, documento_tipo (`dpi` \| `pasaporte`), metodo (`foto_documento` \| `revision_panel`), origen_tipo, origen_id. Nunca el número ni la foto (A41) |
| `servicio.titular_cambiado` | núcleo | servicio_id, empresa_id, de_cliente_id, a_cliente_id, existente, posible_duplicado, de_cliente_eliminado, motivo_codigo (`menor_de_edad` \| `otro`), origen_tipo, origen_id. Nunca documento ni identidad (A39) |
| `horus.config_cambiada` | integraciones (Horus) | activo, campos[] (nunca valores ni secretos) |
| `horus.hallazgo_abierto` / `horus.hallazgo_resuelto` | integraciones (Horus) | webhook_id, servicio_id, cliente_id, empresa_id, ip, hallazgo |
| `horus.estado_seguridad_cambiado` | integraciones (Horus) | webhook_id, servicio_id, cliente_id, empresa_id, ip, estado, estado_anterior, hallazgos_abiertos |
| `horus.router_estado_cambiado` | integraciones (Horus) | webhook_id, router (id, nombre, estado, estado_anterior, motivo) |
| `horus.servicio_infra_cambiado` | integraciones (Horus) | webhook_id, servicio_infra (id, nombre, estado, estado_anterior, motivo) |
| `smartolt.configuracion_traida` / `smartolt.traida_deshecha` | integraciones (equipos, traer de SmartOLT) | traida_id, instancia_id, empresa_id (null = compartido); traída: estado (`terminada` \| `con_fallos`), hechos, fallidos, omitidos; deshecha: deshechos, conservados. No van a Iris |
| `equipos.config_cambiada` | integraciones (equipos) | sistema (`smartolt` \| `acs` \| `senal`), empresa_id (null = compartida), instancia_id (null en acs y senal), accion (creada, editada, eliminada, probada, olts_sincronizadas, olt_vinculada, tr069_detectada, limites_senal, modelo_catv), campos[] (solo nombres), operativa; con `limites_senal` además tecnologia (`fibra` \| `inalambrico`); con `modelo_catv` además modelo_catv_id y cambio (`creado` \| `editado` \| `eliminado` \| `probado`). Nunca valores ni secretos. No va a Iris |
| `nodo.config_cambiada` | integraciones (Nodo IPTV) | empresa_id, accion (`creada` \| `editada` \| `probada`), campos[] (solo nombres), activo, operativo. Nunca la URL ni secretos. No va a Iris (`contratos/nodo-iptv.md`) |
| `iptv.config_cambiada` | núcleo (ajustes de IPTV por empresa) | empresa_id, campos[] (`entrega_credenciales`; solo nombres, nunca valores). Lo lee notify para el aviso «Datos de tu TV» y va en `capacidades.iptv` hacia Iris (`contratos/nodo-iptv.md` §7) |
| `equipo.accion_realizada` | integraciones (equipos) | servicio_id, empresa_id, cliente_id, accion (`cambiar_wifi` \| `reiniciar` \| `restaurar` \| `reaplicar` \| `cambiar_clave_onu` \| `reaprovisionar` \| `desaprovisionar`), fuente (`smartolt_tr069` \| `acs` \| `smartolt_omci`), encolada. Nunca SSID ni clave. No va a Iris |
| `servicio.equipos_cliente_cambiado` | integraciones (equipos del cliente) | servicio_id, empresa_id, cliente_id, equipo_id, rol (`antena_cliente` \| `router_cliente` \| `onu` \| `decodificador`), accion (`agregado` \| `editado` \| `clave` \| `reemplazado` \| `revocado`), campos[] (solo nombres), clave_cambiada, origen (`iris` \| `inventario` \| `nodo` \| null). Nunca la clave ni el usuario. No va a Iris |
| `punto_acceso.movido` | núcleo (antenas y puertos PON) | movimiento_id, punto_acceso_id, tipo (`pon` \| `antena`), empresa_id (o null), de_router_id (o null), a_router_id, estado (`terminado` \| `con_fallos`), total, movidos, fallidos, ip_publica_pendiente. Uno por cierre (`contratos/antenas.md` §6). No va a Iris |
| `servicio.ip_publica_pendiente` | núcleo (servicios) | servicio_id, empresa_id, cliente_id, router_id (el nuevo), de_router_id, ipv4 (la que conserva o null), motivo (`sin_ip_publica_libre`). Una vez por marca (`contratos/antenas.md` §4). No va a Iris |
| `catv.estado_cambiado` | integraciones (equipos: CATV por SmartOLT o GenieACS) | servicio_id, empresa_id, cliente_id, de, a (`habilitado` \| `deshabilitado` \| `no_soportado` \| null), orden_id, via (`smartolt` \| `acs`) (`contratos/tipos-servicio.md` §5 y §5 bis). No va a Iris |
| `catv.fallido` | integraciones (equipos: CATV por SmartOLT o GenieACS) | servicio_id, empresa_id, orden_id, accion (`cortar` \| `reconectar`), error, via (`smartolt` \| `acs`). No va a Iris |
| `corte_manual.estado_aplicado` | integraciones (equipos, interno) | solicitud_id, servicio_id, empresa_id, cliente_id, accion (`corte` \| `reconexion`), de, a (`en_curso` \| `resuelta` \| `cancelada` \| `no_realizada`), motivo_codigo (solo con `no_realizada`), referencia, referencia_tipo. Argos aplicó un `corte_manual.estado_cambiado` de Iris; nunca sale a Iris |
| `servicio.corte_manual_solicitado` / `servicio.corte_manual_cancelado` | integraciones (equipos; respaldo del corte de cable) | solicitud_id, servicio_id, empresa_id, cliente_id, componente (`cable`), accion (`corte` \| `reconexion`), causa (`sin_onu` \| `instancia_no_operativa` \| `smartolt_fallo` \| `catv_no_soportado`). A Iris solo con contrato ≥ 0.15.0 y la marca `corte_manual` |
| `servicio.adicional_pausado` / `servicio.adicional_reanudado` | núcleo | servicio_id, cliente_id, empresa_id, adicional_id, asignacion_id, pausa_id; pausado: desde, hasta (o null), motivo; reanudado: motivo (`manual` \| `fin_pausa`). Nunca la credencial |
| `suscripcion.creada` | billing | suscripcion_id, empresa_id, cliente_id, servicio_id (o null), producto_id (`contratos/suscripciones.md`) |
| `suscripcion.cambiada` | billing | suscripcion_id, empresa_id, cliente_id, servicio_id (o null), campos[] (solo nombres; `servicio` al ligar, desligar o cambiar de servicio, `cliente` tras un cambio de titular) |
| `suscripcion.estado_cambiada` | billing | suscripcion_id, empresa_id, cliente_id, servicio_id (o null), de, a (`activa` \| `pausada` \| `suspendida` \| `cancelada`), motivo (`mora`, `pago`, `manual`, `servicio_retirado`, `pausa`, `reanudacion`, `cancelacion`) |
| `metodo_pago.guardado` / `metodo_pago.revocado` | billing | metodo_pago_id, empresa_id, cliente_id, proveedor, marca, ultimos4. Nunca el token (`contratos/debito-automatico.md`) |
| `debito.activado` / `debito.desactivado` | billing | debito_id, empresa_id, cliente_id, alcance (`cliente` \| `servicio` \| `suscripcion`), servicio_id (o null), suscripcion_id (o null); desactivado: motivo (`cliente` \| `operador` \| `rechazos` \| `metodo_revocado` \| `contracargo` \| `tarjeta_vencida`) |
| `debito.fallido` | billing | debito_id, factura_id, empresa_id, cliente_id, intento_n, codigo_rechazo (`fondos` \| `tarjeta_vencida` \| `tarjeta_invalida` \| `rechazo_banco` \| `autenticacion` \| `otro`), reintenta, proximo_intento_en (o null), rechazos_seguidos |
| `pasarela.config_cambiada` | billing | pasarela_cuenta_id, empresa_id, proveedor, campos[] (solo nombres; nunca credenciales ni valores) |
| `recordatorios.plantilla_cambiada` | notify | plantilla_id, empresa_id, campos[], pasos (bool) (`contratos/recordatorios.md`) |
| `recordatorios.asignacion_cambiada` | notify | empresa_id, servicio_id o suscripcion_id (el otro null), plantilla_id (o null = por defecto), personalizada (bool) |

El detalle de cada payload vive en `.claude/integration/contratos/eventos.md`.

## Estados del servicio

`pendiente_instalacion` → `activo` → `limitado` → `suspendido` → `retirado`, más `promesa_activa` como bandera, no como estado. `pendiente_instalacion` (servicio vendido desde Iris, aún sin instalar) no navega, no factura y no se corta; solo sale con `servicios.activar_instalacion` o `servicios.retirar` (`contratos/instalacion.md`). La función `evaluarEstadoServicio(servicio_id)` en `billing/actions` es la **única** que decide el estado a partir de facturas vencidas, reglas de la plantilla y promesas. La llaman el cron de corte, `registrarPago`, `crearPromesaPago` e `incumplirPromesa`.

## Convenciones generales

- Código, nombres de tablas, rutas y mensajes en español; identificadores de código en `camelCase`/`PascalCase`, tablas y columnas en `snake_case`.
- Commits: `feat(billing): generar facturas por periodo` (Conventional Commits, alcance = módulo).
- Una PR por tarea del brief, con el número de tarea en el título. PR pequeñas.
- Variables de entorno documentadas en `.env.example` de cada app; nunca secretos en el repo.
- Fecha y hora en UTC en base de datos; zona `America/Guatemala` solo al mostrar.
- No instales dependencias nuevas sin anotarlas en la PR con el motivo.
