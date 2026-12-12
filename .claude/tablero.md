# Tablero de ArgosISP — fuente única de verdad

Pedido del PM (9 dic 2026): todo lo que se trabaja en ArgosISP se anota aquí, con quién lo lleva, su PR, el avance y lo que falta. Rama `tablero` del repo `argos-isp`; se sube directo a esta rama, sin PR y sin forzar.

**Cuándo se actualiza (obligatorio para toda sesión o agente que trabaje en Argos):**
1. Al **tomar** una tarea: la mueve a «En curso» con su dueño y la fecha.
2. Al **abrir su PR**: anota el número y el estado del CI.
3. Al **integrarla** (mezclada a `main`): la mueve a «Hecho» con la versión en que sale.
4. Si se bloquea: «Bloqueado», con el motivo y qué hace falta.

Antes de empezar algo, léelo: si la tarea ya tiene dueño, no la tomes. Avance = porcentaje del frente, no de la tarea.

Última actualización: 2026-12-12 · Líder (#411 integrada: pruebas intermitentes).

## Sesiones que trabajan en Argos

| Sesión | Qué lleva |
| --- | --- |
| Líder Argos `session_01LR5MgcLBWcMfgyGxrw4PYs` | Integración, versiones, pantallas del 3 y 4 dic, contratos con Iris y Horus |
| Sesión de mejoras `session_019CScJS3zDdYRrnT5BuCPkq` | Terminó (10 dic); su trabajo lo tomó el líder. Llevaba SmartOLT (planes y perfiles), respaldos R1–R5, mapa de IPs, pruebas e2e |
| Líder Iris `session_01C2YHUnSMzJbaskfmvdMtp8` | Lado Iris de los contratos (su tablero: rama `tablero` de `iris`) |

## Avance por frente

| Frente | Avance | Falta |
| --- | --- | --- |
| Tableros del 3 y 4 dic (antenas, importar, tarjeta Equipo, señal, claves) | 100 % | Pantallas en main (#401) |
| SmartOLT y equipos | 95 % | e2e con simulador en main (#396); falta lectura de señal de antenas |
| Respaldos y migración (R → E → X) | 50 % | R2–R5 publicados en 1.35.0; faltan E1–E4 y X |
| Mapa de IPs (fase 2, punto 2) | 100 % | Publicado en 1.35.0 |
| Regla del tablero en CLAUDE.md §12 | 100 % | #400 en main |
| Versión 1.34.0 | 100 % | Publicada (10 dic); #397 y #398 quedan para la siguiente |
| Versión 1.35.0 | 100 % | Publicada (10 dic): mapa de IPs y respaldos R2–R5 |
| Versión 1.36.0 | 100 % | Publicada (11 dic): importar por Excel/CSV (API y pantalla); paquete de instalación revisado |
| Versión 1.37.0 | 100 % | Publicada (11 dic): gráficas con colores vivos, Inicio compacto y gráfica en cada reporte; paquete de instalación revisado |

## En curso

| Tarea | Dueño | PR | Estado | Avance | Falta |
| --- | --- | --- | --- | --- | --- |
| Servidor de pruebas: `argosisp limpiar` (vacía la base y conserva empresa, usuarios y routers) y `argosisp demo` (clientes de prueba sobre un router ya agregado, por escalones para medir cuántos aguanta el router) | A6 | #419 | Hecha (limpiar con base nueva, demo por escalones, guía); pruebas locales en verde; la prueba de punta a punta corre por primera vez en CI | 90 % | CI verde e integrar; luego versión |
| Contabilidad pendiente: B5 (anular depósito, devolver saldo), B6 (cartera a una fecha), B7 (subcuentas), B8 parcial (permisos de deshacer) | A3 + auditor | — | Hecho por A3 (B1–B4 y B9 ya estaban); el auditor ajusta `tests/contabilidad` para B5 | 70 % | Auditor; luego PR. Faltan B8 (anticipo a proveedor), B10 y las pantallas (A4) |
| Plantillas de WhatsApp de Iris (A52): lectura en el backend | A6 | #417 | Hecha (endpoint, permiso `notificaciones.ver_plantillas_iris`, 6 pruebas; 85/85 en local); CI corriendo. Pregunta a Iris: valores de `estado` y si B32 ya está | 90 % | Integrar #417; luego diseño y pantalla (A4) |
| Plantillas de WhatsApp de Iris (A52): diseño de la pantalla | A4 / Líder | #418 | Tableros listos (36 capturas); esperando aprobación del PM (4 preguntas en decisiones-pm.md) | 50 % | Aprobación; luego A4 construye |
| Filas del catálogo de eventos en CLAUDE.md (equipos, antenas, IP pública pendiente) | Líder | #416 | Abierta; CI corriendo | 90 % | Integrar después de #411 |

## En lista (sin dueño todavía)

| Tarea | Notas |
| --- | --- |
| Respaldo bajo demanda desde el panel (E1–E4) | `contratos/respaldos-y-migracion.md`, después de R |
| Exportación portable (X) | Después de E |

## Bloqueado (externo)

| Tarea | Qué hace falta |
| --- | --- |
| Prueba del corte y la reconexión en un MikroTik físico, y de carga | Un MikroTik de prueba (RouterOS 7) con un cliente PPPoE; Argos solo controla el corte (decisión del PM, 12 dic: los equipos los maneja otro sistema) |
| Importación en real | Datos de la base de producción de origen |

## Hecho (desde 1.31.0)

| Versión | Qué |
| --- | --- |
| 1.32.0 (4 dic) | Antenas y puertos PON, importar desde el panel, perfiles y modelos de ONU, datos de demostración, adoptar VLAN, clave PPPoE importada |
| 1.33.0 (8 dic) | Tarjeta Equipo (acciones, señal y límites por empresa y tecnología, claves de equipos del cliente, Iris 0.16.0), historial de movimientos, IP pública pendiente, posibles duplicados, clave de la antena de la torre, workers en producción |
| 1.33.1–1.33.2 (9 dic) | Planes de SmartOLT desde perfiles de velocidad, panel lateral colgado, cuentas sin presets |
| 1.34.0 (10 dic) | Prueba del menú del panel (#402); archivo de estado y revisión de `AAA_PPP_KEY` al restaurar (#395); regla del tablero en CLAUDE.md (#400); e2e de SmartOLT con el simulador (#396); pantallas de antenas, importar, tarjeta Equipo y límites de señal (#401) |
| 1.35.0 (10 dic) | Mapa de IPs (#397); respaldos R2–R5: restaurar desde el instalador y comprobar el libro después (#398); prueba de límites de señal estable (#403) |
| 1.36.0 (11 dic) | Importar por Excel o CSV: diseño (#406), API (#408) y pantalla con manual (#410) |
| 1.37.0 (11 dic) | Gráficas: diseño aprobado (#412), resultados por mes e IVA de compras (#413), paleta nueva, Inicio compacto y gráfica en cada reporte (#414) |
| main (12 dic, después de 1.37.0) | Pruebas de API intermitentes: orden fijo de archivos y estado filtrado entre archivos (token Iris, outbox `iris.*`, VLAN de SmartOLT) (#411, 8f2c46b) |
| main (9 dic) | Emparejar perfiles de SmartOLT con planes asimétricos (#394) |
