# STATUS.md — Estado diario

Cada líder, al final del día, tres líneas por agente.

## 2026-10-15 · Día 1 adelantado (líderes y PM)

### Líder BE
- Hecho: `apps/api` en AdonisJS 6: migraciones de los seis schemas (cuadre del libro por trigger diferido, ledger y audit inmutables, audit particionado por mes, rol `argosisp_app`), `DomainAction` con auditoría y outbox, errores RFC 9457, `Idempotency-Key`, `X-Request-Id`, paginación por cursor, login, logout y `/me`, seed de 55 permisos y 6 roles, OpenAPI con 78 operaciones (501 donde falta handler) y `packages/contracts` regenerado. 41 pruebas Japa contra Postgres real.
- Bloqueado: nada.
- Siguiente: revisar PRs de A1, A2 y A3.

### Líder FE
- Hecho: `apps/web` (layout de dashboard, login, menú por permisos, fixtures, formato GTQ y America/Guatemala, badge de estados) y `apps/portal` (móvil primero, sin recursos externos, `/corte` placeholder). 22 y 12 pruebas Vitest; capturas a 390 y 1280 px en claro y oscuro.
- Bloqueado: nada.
- Siguiente: revisar PRs de A4 y A5.

### PM
- Hecho: `infra/docker-compose.yml` (Postgres, Redis, Mailpit, migrate, api, web, portal; perfil `lab` con FreeRADIUS 3.2.10, aaa y coa), CI en GitHub Actions, esqueletos de `services/aaa` y `services/coa`, FreeRADIUS con `rlm_rest`, `infra/mikrotik/lab.rsc` probado en RouterOS 7.24.5 (CHR). Compose verificado de punta a punta: migrate, seed, api healthy, login y `/me`.
- Bloqueado: nada.
- Siguiente: aplicar `lab.rsc` en el MikroTik físico, crear `infra/.env`, pedir sandbox de INFILE y credenciales de la pasarela (anotar fechas aquí).

## 2026-10-15 · Día 2 adelantado (agentes A1 a A6, PRs #3 a #8 mergeadas)

### A1
- Hecho: tareas 1 a 6: ACL completo (usuarios, roles, tokens `atk_`, alcance router/zona/caja), clientes con NIT/CUI, routers y redes IPv4, planes, servicios con IPv4 + /64 + /56 y eventos. Corrigió el CHECK de coordenadas del día 1. 100 pruebas.
- Bloqueado: nada.
- Siguiente: tareas 8 a 10 (endpoints de estado, `aaa:user:*` + endpoint interno, relay de outbox) y filtros avanzados.

### A2
- Hecho: tareas 1 a 3: `/aaa/authorize` con Redis y respaldo a la API, `pnpm aaa:clients`, radtest PAP/CHAP en Docker para todos los estados.
- Bloqueado: endpoint interno y Redis de A1 (usa fixtures).
- Siguiente: tareas 4 a 6 (accounting, coa-dispatcher; reactivar con Disconnect).

### A3
- Hecho: tareas 1 a 3: plan de cuentas, `registrarAsiento`/`revertirAsiento` con cuadre visible, plantillas con reglas de promesa.
- Bloqueado: nada (`cambiarEstadoServicio` adelantado por el líder BE).
- Siguiente: tareas 4 a 7 (facturas, vencimiento, `evaluarEstadoServicio`, cron de corte), cobro rápido y estado de cuenta.

### A4
- Hecho: pantallas 1 a 4: lista, ficha, alta/edición de cliente y asistente de alta de servicio. 71 pruebas. Probadas contra la API real con datos de demostración.
- Bloqueado: estado de cuenta (501 hasta A3).
- Siguiente: filtros avanzados, lista y ficha de servicio, cobro rápido; corregir los fallos de las capturas 06 y 07.

### A5
- Hecho: tareas 1 a 3: `/corte`, captive portal, `quien-soy` por IPv4/IPv6 con proxy en el mismo origen.
- Bloqueado: nada.
- Siguiente: límite de peticiones en `quien-soy`, botón de pago apagado, estado en vivo.

### A6
- Hecho: tareas 5 y 6: notificaciones por correo y Telegram (los dos canales, decisión del PM), recordatorios; compose para aaa y portal.
- Bloqueado: relay de A1 para recibir eventos reales.
- Siguiente: importador de Mikrowisp en seco.

### Líderes y PM
- Hecho: integración de las 6 ramas; preparación del día 3 (`cambiarEstadoServicio`, `.claude/integration/` por agente, contratos de `aaa` y del bus de eventos, reglas de trabajo en paralelo en `CLAUDE.md`, `scripts/integrar.sh`, `pnpm verificar:permisos` en CI, `pnpm demo:datos`).
- Bloqueado: credenciales de INFILE y pasarela; `lab.rsc` en el MikroTik físico; `infra/.env`.
- Siguiente: revisar e integrar el día 3.

## 2026-10-24 · Versión 1.0.0 publicada

### Líderes y PM
- Hecho: versión 1.0.0 publicada (7 imágenes amd64 y arm64, paquete, canal estable; las imágenes se descargan sin credenciales). Contabilidad completa: fases 1 a 8 auditadas. Revisión de todas las anotaciones abiertas del repositorio.
- En curso: inventario interno (A3, contrato `contratos/inventario.md`); pantallas que faltan en el panel (A4); consumidores y recordatorios de notify (A6); facturas castigadas en el portal (A5); cierre de apertura 2.9.01 y huecos de la API (A3); contratos requeridos (A1); guía de laboratorio físico (A2).
- Bloqueado (externo): sandbox de INFILE (lo tramita el PM); cuenta de Recurrente; pruebas en el MikroTik físico y de carga en hardware real (guía para el PM); importación con datos reales.

## 2026-12-09 · Estado hasta la versión 1.33.1

Resumen reconstruido de `CHANGELOG.md`, `git log`, `PLAN.md` y los contratos de `.claude/integration/contratos/`. Ya no se lleva por día; el detalle de cada versión vive en el CHANGELOG.

### Hecho desde 1.0.0 (24 oct) hasta 1.33.1 (9 dic)
- **Red y RouterOS (1.2 a 1.22):** Argos detrás de Nginx Proxy Manager, script de conexión WireGuard, routers duplicados (impedir, detectar, unir), eliminar servicios y routers sin historial, routers sin RADIUS (modo api, PPPoE con secrets locales), control de velocidad por capas, QoS por protocolo, tipo de conexión por router, portal de corte configurable e identificación del cliente cortado por código del router o por el túnel, bypass de velocidad del suspendido.
- **Iris (contratos 0.3 a 0.16):** conector con un botón, webhooks Argos → Iris, comprobantes y reconexión temporal, cuentas bancarias, precio del servicio, tipo de servicio y corte manual, tarjeta Equipo (1.33.0). Pendiente de instalación como estado.
- **Inventario:** completo (productos, bodegas, kardex, comodato, ventas, conteos), fase D y equipos A47/A48.
- **Contabilidad y cobro:** cierre de saldos de apertura, pasarela Recurrente (D0: cuentas por empresa), disputas, cajas de cobro con custodia (B1), conciliación con tope (B3), caja chica y caja sin factura (B9, B11), perfil fiscal del cliente (B4), acciones de la factura y reasignar pagos, FEL por empresa, agente retenedor de IVA.
- **Notify y portal:** recordatorios por empresa (R1), avisos a contactos, portal del cliente rediseñado, tickets y solicitudes con Iris.
- **Equipos:** SmartOLT (varias instancias, traer configuración, TR-069) y GenieACS en servidor aparte, puntos de acceso (PON y antenas).
- **Importación:** Mikrowisp, SmartISP, WispHub (por API) y CSV; importar desde el panel con corridas y avance por fase (1.32.0).
- **Panel:** rediseño completo aprobado (menú isla, listas, fichas, contabilidad, red, configuración, inventario) y salud, tareas programadas y accesos rápidos del sistema.
- **Seguridad y operación:** sin escalada de privilegios en tokens, usuarios y roles; `pnpm demo:operacion`; workers de equipos e importación en producción (1.33.0).

### En curso o pendiente
- Respaldos: R1 (comprobación de `AAA_PPP_KEY`) y R2 a R5 hechos (9 dic): `.meta` con versión y huella de clave, `argosisp restaurar`, `pnpm contabilidad:verificar` y respaldo previo al reemplazar. Faltan el respaldo bajo demanda desde el panel (E1 a E4) y la exportación portable (X): `contratos/respaldos-y-migracion.md`, orden R → E → X (decisión del PM, 9 dic).
- Respaldos: `restaurar.sh` ahora comprueba `AAA_PPP_KEY` (R1, PR de esta fecha). Faltan R2 (versión y huella de clave en `.meta`), R3 a R5, el respaldo bajo demanda desde el panel (E1 a E4) y la exportación portable (X): `contratos/respaldos-y-migracion.md`, orden R → E → X (decisión del PM, 9 dic).
- Contabilidad: lo que quede de los bloques B y de las auditorías AU (ver contrato `plan-contabilidad.md`).
- Tableros aprobados del 3 dic (importar, tarjeta Equipo, antenas): su implementación sigue las PRs de A4 y A6.

### Bloqueado (externo, sin cambios en el repositorio; confirmar con el PM)
- Sandbox de INFILE (lo tramita el PM) y primera factura real certificada.
- Pruebas en el MikroTik físico y de carga en hardware real.
- Importación en real con los datos de la base de producción de origen y migración de routers por grupos.
