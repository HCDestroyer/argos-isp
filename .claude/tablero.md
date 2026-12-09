# Tablero de ArgosISP — fuente única de verdad

Pedido del PM (9 dic 2026): todo lo que se trabaja en ArgosISP se anota aquí, con quién lo lleva, su PR, el avance y lo que falta. Rama `tablero` del repo `argos-isp`; se sube directo a esta rama, sin PR y sin forzar.

**Cuándo se actualiza (obligatorio para toda sesión o agente que trabaje en Argos):**
1. Al **tomar** una tarea: la mueve a «En curso» con su dueño y la fecha.
2. Al **abrir su PR**: anota el número y el estado del CI.
3. Al **integrarla** (mezclada a `main`): la mueve a «Hecho» con la versión en que sale.
4. Si se bloquea: «Bloqueado», con el motivo y qué hace falta.

Antes de empezar algo, léelo: si la tarea ya tiene dueño, no la tomes. Avance = porcentaje del frente, no de la tarea.

Última actualización: 2026-12-09 (tarde) · líder Argos (sesión `session_01LR5MgcLBWcMfgyGxrw4PYs`).

## Sesiones que trabajan en Argos

| Sesión | Qué lleva |
| --- | --- |
| Líder Argos `session_01LR5MgcLBWcMfgyGxrw4PYs` | Integración, versiones, pantallas del 3 y 4 dic, contratos con Iris y Horus |
| Sesión de mejoras `session_019CScJS3zDdYRrnT5BuCPkq` | SmartOLT (planes y perfiles), respaldos R1–R5, mapa de IPs, pruebas e2e |
| Líder Iris `session_01C2YHUnSMzJbaskfmvdMtp8` | Lado Iris de los contratos (su tablero: rama `tablero` de `iris`) |

## Avance por frente

| Frente | Avance | Falta |
| --- | --- | --- |
| Tableros del 3 y 4 dic (antenas, importar, tarjeta Equipo, señal, claves) | 95 % | Mezclar las pantallas (#401) |
| SmartOLT y equipos | 90 % | e2e con simulador (#396) |
| Respaldos y migración (R → E → X) | 25 % | R2–R5 (#398), E1–E4, X |
| Mapa de IPs (fase 2, punto 2) | 80 % | Corregir CI de #397 |
| Regla del tablero en CLAUDE.md §12 | 95 % | #400, CI corriendo |
| Versión 1.34.0 | — | Esperando las PRs de arriba |

## En curso

| Tarea | Dueño | PR | Estado | Avance | Falta |
| --- | --- | --- | --- | --- | --- |
| Estado (STATUS) y `restaurar.sh` verifica `AAA_PPP_KEY` (R1) | Sesión de mejoras | #395 | La prueba del menú ya se corrigió (#402, en main); CI corriendo con main 10b67677 | 95 % | Mezclar al quedar en verde |
| e2e de SmartOLT con el simulador | Sesión de mejoras | #396 | Su prueba «cuenta sin presets» esperaba lo de antes de #394; el líder la ajustó (3994e773), CI corriendo | 95 % | Mezclar al quedar en verde |
| Mapa IP por IP de una red | Sesión de mejoras | #397 | CI rojo | 80 % | Agregar `/api/v1/redes-ipv4/{id}/mapa` e `/api/v1/ipv6-pools/{id}/mapa` a `LISTAS_CONSOLIDABLES` (`apps/web/app/composables/useEmpresaActiva.ts`) si aceptan `?empresas=todas` |
| Respaldos R2–R5 | Sesión de mejoras | #398 | CI rojo; depende de #395 | 70 % | La revisión del auditor (`tests/contabilidad/libro.spec.ts`, inv. 10) marca 2 líneas con nombres de dinero y `number`; y falló «Instalar, actualizar y revertir» |
| Pantallas del panel de los tableros del 3 y 4 dic (Antenas, Importar, tarjeta Equipo con Señal y claves, Límites de señal) | Líder Argos (A4) | #401 | Al día con main 2f19c454; CI corriendo | 95 % | Mezclar al quedar en verde. Huecos menores de API anotados en `integration/a4.md` |

## En lista (sin dueño todavía)

| Tarea | Notas |
| --- | --- |
| Versión 1.34.0 (#399) | Después de #395–#398 y las pantallas |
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
| main (9 dic) | Emparejar perfiles de SmartOLT con planes asimétricos (#394) |
