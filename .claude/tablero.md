# Tablero de ArgosISP — fuente única de verdad

Pedido del PM (9 dic 2026): todo lo que se trabaja en ArgosISP se anota aquí, con quién lo lleva, su PR, el avance y lo que falta. Rama `tablero` del repo `argos-isp`; se sube directo a esta rama, sin PR y sin forzar.

**Cuándo se actualiza (obligatorio para toda sesión o agente que trabaje en Argos):**
1. Al **tomar** una tarea: la mueve a «En curso» con su dueño y la fecha.
2. Al **abrir su PR**: anota el número y el estado del CI.
3. Al **integrarla** (mezclada a `main`): la mueve a «Hecho» con la versión en que sale.
4. Si se bloquea: «Bloqueado», con el motivo y qué hace falta.

Antes de empezar algo, léelo: si la tarea ya tiene dueño, no la tomes. Avance = porcentaje del frente, no de la tarea.

Última actualización: 2026-12-11 · Líder (PR #414 de A4, gráficas en el panel).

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

## En curso

| Tarea | Dueño | PR | Estado | Avance | Falta |
| --- | --- | --- | --- | --- | --- |
| Importar desde «Otro sistema (Excel/CSV)»: diseño | A4 | #406 | Aprobado por el PM (10 dic) con las 5 respuestas recomendadas; CI corriendo | 100 % | Integrar #406 |
| Importar por Excel/CSV: API | A6 | #408 | Hecha (Excel y CSV, 50 MB, plantillas, sistemas usados, problemas de formato); CI corriendo | 90 % | Integrar #408 |
| Importar por Excel/CSV: pantalla | A4 | #410 | Hecha (sobre #408); pruebas locales en verde; CI corriendo. PM aprobó la lista a 1280 (11 dic) | 90 % | Integrar después de #406 y #408 |
| Gráficas: colores vivos y gráficas en reportes (diseño) | Líder | #412 | Tableros y capturas hechos con la paleta del Rediseño (índigo, cian, rosa, naranja, violeta); esperando aprobación del PM. Falta de A3: resultados por mes e IVA de compras | 50 % | Aprobación del PM; luego A4 construye |
| Gráficas: resultados por mes (`estado-resultados?agrupar=mes`) e IVA de compras en el reporte `iva` (API) | A3 | #413 | Hecha; pruebas locales, lint y typecheck en verde; CI corriendo | 90 % | Integrar #413; luego A4 dibuja las gráficas de resultados e IVA |
| Gráficas: paleta aprobada, Inicio compacto y gráfica en cada reporte (panel) | A4 | #414 | Hecha sobre #412 y #413; lint, typecheck, Vitest y Playwright en verde en local; CI corriendo. Diferencias con el diseño anotadas en la PR | 90 % | Integrar después de #412 y #413 |
| Manual de Importar al día | Líder | #405 cerrada | Lo lleva #410 (página reescrita con Excel/CSV) | 90 % | Integrar #410 |
| Paquete de instalación de 1.35.0 | Líder | #407 | Paquete publicado; #407 integrada (43f2b1b5) | 100 % | — |
| Pruebas de API intermitentes en CI (estado que se filtra entre archivos: tokens Iris, outbox `iris.*`, SmartOLT traer) | Sesión `session_01C2YHUqp2KeTqhKWYAnnLBy` | #411 | Hecha: orden alfabético fijo y los tres filtrados arreglados; CI en verde (11 dic), suite completa en local 3137/3137 | 95 % | Integrar #411 |

## En lista (sin dueño todavía)

| Tarea | Notas |
| --- | --- |
| Respaldo bajo demanda desde el panel (E1–E4) | `contratos/respaldos-y-migracion.md`, después de R |
| Exportación portable (X) | Después de E |
| Lectura de señal de antenas | Preparado, sin fuente; espera que el PM diga las marcas |
| Filas nuevas del catálogo de eventos en CLAUDE.md | `equipo.accion_realizada` (reaprovisionar, desaprovisionar), `servicio.equipos_cliente_cambiado`, `equipos.config_cambiada` (limites_senal), `punto_acceso.movido`, `servicio.ip_publica_pendiente`; lo hace el líder |
| Plantillas de WhatsApp de Iris en el panel (A52) | Pendiente de antes |
| Lo que quede de contabilidad (bloques B y auditorías AU) | `contratos/plan-contabilidad.md` |

## Bloqueado (externo)

| Tarea | Qué hace falta |
| --- | --- |
| Primera factura FEL real | Sandbox de INFILE (lo tramita el PM) |
| Pruebas en MikroTik físico y de carga | Hardware real |
| Importación en real | Datos de la base de producción de origen |

## Hecho (desde 1.31.0)

| Versión | Qué |
| --- | --- |
| 1.32.0 (4 dic) | Antenas y puertos PON, importar desde el panel, perfiles y modelos de ONU, datos de demostración, adoptar VLAN, clave PPPoE importada |
| 1.33.0 (8 dic) | Tarjeta Equipo (acciones, señal y límites por empresa y tecnología, claves de equipos del cliente, Iris 0.16.0), historial de movimientos, IP pública pendiente, posibles duplicados, clave de la antena de la torre, workers en producción |
| 1.33.1–1.33.2 (9 dic) | Planes de SmartOLT desde perfiles de velocidad, panel lateral colgado, cuentas sin presets |
| 1.34.0 (10 dic) | Prueba del menú del panel (#402); archivo de estado y revisión de `AAA_PPP_KEY` al restaurar (#395); regla del tablero en CLAUDE.md (#400); e2e de SmartOLT con el simulador (#396); pantallas de antenas, importar, tarjeta Equipo y límites de señal (#401) |
| 1.35.0 (10 dic) | Mapa de IPs (#397); respaldos R2–R5: restaurar desde el instalador y comprobar el libro después (#398); prueba de límites de señal estable (#403) |
| main (9 dic) | Emparejar perfiles de SmartOLT con planes asimétricos (#394) |
