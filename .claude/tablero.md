# Tablero de ArgosISP — fuente única de verdad

Pedido del PM (9 dic 2026): todo lo que se trabaja en ArgosISP se anota aquí, con quién lo lleva, su PR, el avance y lo que falta. Rama `tablero` del repo `argos-isp`; se sube directo a esta rama, sin PR y sin forzar.

**Cuándo se actualiza (obligatorio para toda sesión o agente que trabaje en Argos):**
1. Al **tomar** una tarea: la mueve a «En curso» con su dueño y la fecha.
2. Al **abrir su PR**: anota el número y el estado del CI.
3. Al **integrarla** (mezclada a `main`): la mueve a «Hecho» con la versión en que sale.
4. Si se bloquea: «Bloqueado», con el motivo y qué hace falta.

Antes de empezar algo, léelo: si la tarea ya tiene dueño, no la tomes. Avance = porcentaje del frente, no de la tarea.

Última actualización: 2026-12-13 · Líder (versión 1.38.0 publicada).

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
| SmartOLT y equipos | 100 % | Cerrado: la señal de las antenas la maneja otro sistema (PM, 14 dic) |
| Respaldos y migración (R → E → X) | 100 % | R2–R5 en 1.35.0; E1–E4 y pantalla en 1.40.0; X (exportar) en curso con A6 (`agente/a6-exportar`) |
| Mapa de IPs (fase 2, punto 2) | 100 % | Publicado en 1.35.0 |
| Regla del tablero en CLAUDE.md §12 | 100 % | #400 en main |
| Versión 1.34.0 | 100 % | Publicada (10 dic); #397 y #398 quedan para la siguiente |
| Versión 1.35.0 | 100 % | Publicada (10 dic): mapa de IPs y respaldos R2–R5 |
| Versión 1.36.0 | 100 % | Publicada (11 dic): importar por Excel/CSV (API y pantalla); paquete de instalación revisado |
| Versión 1.37.0 | 100 % | Publicada (11 dic): gráficas con colores vivos, Inicio compacto y gráfica en cada reporte; paquete de instalación revisado |
| Versión 1.38.0 | 100 % | Publicada (13 dic): `argosisp limpiar` y `argosisp demo`, lectura de plantillas de WhatsApp de Iris, contabilidad B5–B7 y permisos de deshacer; paquete revisado |

## En curso

| Tarea | Dueño | PR | Estado | Avance | Falta |
| --- | --- | --- | --- | --- | --- |
| Contabilidad: B8 (anticipo a proveedor) y B10 (retenciones al conciliar), backend | A3 + auditor | #424 | Integrada (111df0d); auditor: 345 pruebas de contabilidad en verde; H80 arreglado; H81 abierto (anular pago a proveedor en efectivo con turno cerrado, anterior a B8) | 100 % | H81 (A3) y pantallas de B5–B10 (A4); publicada en 1.39.0 (paquete verificado) |
| Contabilidad: H81 (anular pago a proveedor en efectivo con turno cerrado → 409) | A3 + auditor | #425 | Integrada; auditor cerró H81 (8/8 en verde); publicada en 1.40.0 | 100 % | — |
| Respaldo desde el panel (E1–E4), backend | A6 | #422 | Integrada (13 dic) | 100 % | Diseño y pantalla `/configuracion/respaldos` (A4) |
| Avisos en una sola entrada (canales, textos, recordatorios, envíos) con las plantillas de WhatsApp de Iris dentro del canal WhatsApp (A52) | A4 / Líder | #428 | Integrada (2d50611); publicada en 1.40.0 (paquete verificado) | 100 % | — |
| Ajustes agrupados: «Bancos» (cuentas + bancos de origen), «Portal del cliente» (contraseña + nodos), «Respaldos e importación» en Sistema (importar + respaldos E1–E4 + exportar) | A4 / Líder | #429 | PM aprobó (13 dic); tableros listos (44 imágenes, `lider/diseno-ajustes-agrupar`); A4 construye en `agente/a4-ajustes-agrupar`; A6: hora del respaldo diario y motivo al borrar integrados (#426); integrada (7e202d7); publicada en 1.40.0 (paquete verificado) | 100 % | — |

## En lista (sin dueño todavía)

| Tarea | Notas |
| --- | --- |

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
| 1.41.0 (15 dic) | Exportación portable (X, #432); pantallas de contabilidad B5–B10 (#431, #439); WhatsApp para 6 avisos (#430); «Abrir en Iris» directo a la plantilla, contrato 0.16.1 (#435, #438); H81 restaurado (#436); prueba de crons estable (#437); antenas fuera de Argos (#434) |
| 1.38.0 (13 dic) | Servidor de pruebas: limpiar y demo por escalones (#419); plantillas de WhatsApp de Iris, backend (#417); contabilidad B5, B6, B7 y permisos de B8 (#421); pruebas intermitentes (#411); catálogo de eventos (#416) |
| main (12 dic, después de 1.37.0) | Pruebas de API intermitentes: orden fijo de archivos y estado filtrado entre archivos (token Iris, outbox `iris.*`, VLAN de SmartOLT) (#411, 8f2c46b) |
| main (9 dic) | Emparejar perfiles de SmartOLT con planes asimétricos (#394) |

## En curso (14 dic, pedido del PM: «ejecuta todo lo pendiente en paralelo»)

| Tarea | Dueño | Rama | Estado | Avance | Falta |
| --- | --- | --- | --- | --- | --- |
| Pantallas de contabilidad B5–B10 | A4 / Líder | #431 integrada (f2bd958); pantallas aprobadas en `agente/a4-conta-pantallas` | B10 pareja con retención integrada; B9 y B8 (permisos) ya estaban; B5, B6, B7, B8 anticipos y constancias B10 sin tablero: PM aprobó los diseños (14 dic); pantallas integradas (#439, b5c57e7) | 100 % | Fusionar #431; aprobar tableros; construir el resto |
| Exportación portable (X) | A6 + A4 | #432 integrada (153ef76) | API y pestaña Exportar; PM dejó las 3 decisiones como se recomendó | 100 % | Publicada en 1.41.0 |
| WhatsApp para 6 avisos sin plantilla | A6 | #430 | Integrada (2730dda); Iris confirmó las 6 sugeridas | 100 % | Publicada en 1.41.0; se disparan con R2 y R5 |
| Señal de antenas | Líder | #434 | Cerrada: el PM decidió que las antenas las maneja otro sistema (14 dic); #434 integrada | 100 % | — |
| Pruebas que se ensucian entre archivos | A6 | #437 integrada | Las «regression» eran hallazgos abiertos del auditor; corregida la prueba de cron atrasado que dependía del reloj | 100 % | Publicada en 1.41.0 |
| «Abrir en Iris» directo a la plantilla | Líder / A6 | #435 + #438 integradas (49adece) | Autologin a la plantilla; sin `ruta` el botón no aparece | 100 % | Publicada en 1.41.0 |
| Restaurar H81 (la #429 deshizo la corrección de #425; salió así en 1.40.0) | Líder | #436 integrada | Restaurados los 4 archivos de #425 | 100 % | Publicada en 1.41.0 |

## En curso (16 dic, pedido del PM: «arranca las tres en paralelo»)

| Tarea | Dueño | Rama | Estado | Avance | Falta |
| --- | --- | --- | --- | --- | --- |
| Hallazgos contables H72 y H73 | A3 → auditor | #440 | Corregidos (A3) y cerrados por el auditor; #440 integrada | 100 % | Próxima versión |
| Disparadores de los 6 avisos (R2 recordatorios; R5 débito y suscripciones) | A6 | #441 integrada | R2 listo; R5 no existe en main (débito y suscripciones: 3–4 semanas de A3) | 60 % | Fusionar #441; PM: pasos por defecto en «Estándar» y si se arranca R5 |
| Datos que faltan en las pantallas de contabilidad (nombres, asiento, orígenes) | A3 | #442 integrada | API y panel listos | 100 % | Próxima versión |
| Asignar cuentas de ingreso a planes, cargos y adicionales | Líder (diseño) | `lider/diseno-asignar-cuentas` | PM aprobó con las recomendaciones (16 dic, 79101f2); API integrada (#447, 17 dic); pantalla en curso (A4, `agente/a4-cuentas-ingreso`, 17 dic) | API integrada (#447); pantalla hecha (PR #465); falta el campo en los formularios del plan, concepto y adicional, ; los 3 datos de A3 en PR #469 | 85 % | · 18 dic: fusionada. · 18 dic: fusionada.
| Dashboard: ordenar los totales que quedaron abajo en una franja | Líder (diseño) | `lider/diseno-dashboard` | Diseño final aprobado (b543e1d); PR #454 con la pantalla y los datos de A1 (ad1f050); CI corregida por A1 (1487a19: esquema RouterListado, limpieza de empresas en la prueba); main mezclado de nuevo (17 dic), en cola tras #460 | PR #454 integrada (87e71c65b, 17 dic): la franja de totales y los datos de A1; CI de Playwright en cuatro partes por proyecto | 100 % | Hecho; sale en 1.42.0 
| CI arm64: la prueba de instalación falla porque el puerto 443 está ocupado en el runner | A6 | #443 integrada | Diagnóstico en el log y puertos alternativos si el de siempre está ocupado | 100 % | Próxima versión |
| Auditoría de todas las pantallas del panel (centrado, formularios largos, vistas inconclusas; «Generar facturas»; carga visible y paginación con selector 25/50/100) | Líder (diseño) | `lider/auditoria-pantallas` | PM aprobó todo con las recomendaciones y los avisos «Combinado» (16 dic, 0ee115e) | 40 % | Construcción por lotes (A4 y API) |
| Adjuntar comprobante (foto o PDF) al cobrar en caja | Líder (diseño) | `lider/diseno-adjunto-cobro` | PM aprobó todo (16 dic, 523f068); almacenamiento compartido integrado (#445, 16 dic); API del adjunto integrada (#460, 17 dic); pantalla en curso (A4, `agente/a4-cobro-combinado`, 17 dic) | 80 %; pantalla hecha por A4 (PR #471, 18 dic) | 90 % | · 18 dic: integrada con main y ACL de Pagos corregida (eb9b6ef23); pendiente A3: aceptar pagos.adjuntar_comprobante/reemplazar_comprobante en POST /pagos/adjuntos. · 18 dic: fusionada.
| Certificación opcional al cobrar (empresa, caja y operador; contrato `certificacion-en-caja.md` del 9 dic, nunca aprobado ni construido) | A3 → A4 | `agente/a3-certificacion-caja` | PM aprobó con las 8 recomendaciones (16 dic, dac53f9); API C1 y C3 integrada (#446, 17 dic); C2 pantallas en curso (A4, `agente/a4-cobro-combinado`, 17 dic) | 65 %; pantalla hecha por A4 (PR #471, 18 dic) | 90 % | · 18 dic: integrada con main y ACL de Pagos corregida (eb9b6ef23); pendiente A3: aceptar pagos.adjuntar_comprobante/reemplazar_comprobante en POST /pagos/adjuntos. · 18 dic: fusionada.
| Redes: avisar red repetida o traslapada, calculadora que rellena gateway y rango, y error con motivo al guardar | A4 (+ API A1 mínima) | `agente/a4-redes-pool` | Integrado (#453, 17 dic); el rediseño completo de Redes ya está aprobado (fila siguiente) | 100 % | — |
| Redes: reorganizar la vista completa | A1 (API) y A4 (pantallas) | `agente/a1-redes-api`, `agente/a4-redes-vista` | PR #464 (API A1), PR #467 (pantallas A4) | API y pantallas hechas; #464 en cola, #467 detrás. Pendiente menor: «Eliminar la red» (DELETE y permiso `redes.eliminar`, A1, después de Nodo) | 85 % | Integrar #464 y #467  · 19 dic: fusionada.
| Integración con Nodo (plataforma IPTV): abonados, paquete, estado, decodificadores y pantalla de pago; alta en Nodo dentro de la activación de la instalación de Iris (§12.2, contrato 0.17.0) | Líder (contrato) | Líder (contrato), A6 (N-A1, conciliación), A1 (N-A2…N-A5), A3 (estado de cuenta), A4 (pantallas) | #463 integrada (N-A1), #470 (N-A2…N-A5), #473 (estado de cuenta), #476 (conciliación), apiladas en ese orden | Contrato 0.4.6; Nodo terminó su lado; Argos tiene hecho N-A1…N-A5, estado de cuenta y conciliación; pendiente N-A6 (aprovisionamiento desde Iris, con el espejo 0.17.0 en Iris) y N-A7 (pantallas: conector, paquetes, conciliación); N-A6 hecho por A1 (PR #480, apilada sobre #478; contrato Iris 0.17.0 espejado en iris#422; ajustes por 8 dudas de Iris en curso (A1 en #480, A6 en #479)); N-A7 en PR #479 | 90 % | Integrar #463 → #470 → #473 → #476; N-A6; diseño y pantallas N-A7; prueba conjunta N-N5  · 18 dic: repuesto filtro red_ipv4_id perdido al integrar; 36 pruebas OK; cola reiniciada desde #478. · 18 dic: integrada con main (a20fb3abe), en cola. · 18 dic: integrada con main (2566acfc3), en cola. · 18 dic: integrada con main (4be332845), en cola. · 18 dic: fusionada; Iris avisado (0.16.2 y 0.17.0). · 18 dic: fusionada. · 18 dic: fusionada. · 19 dic: fusionada (con ayuda del manual de Configuración de TV).
| Cobrar: indicador de caja desbordado, falta confirmar el cobro y validar lo recibido | A4 | `agente/a4-cobro-fixes` | PR #450 integrada (3d132bc2d, 17 dic): confirmación, validación, errores explicados, teclado numérico y contraste del indicador | 100 % | Hecho; el interruptor FEL va en ese indicador (diseño de certificación) |

> 16 dic: el PM interrumpió la sesión y se detuvieron sin subir nada los agentes de: API de cuentas de ingreso (A3), construcción del Inicio (A4), almacenamiento compartido (A6), arreglos de Redes (A4), API de certificación opcional (A3) y bugs de Cobrar (A4). Se reanudan solo cuando el PM lo pida.
> (Resuelto) 16 dic, 21:10: la CI de `main` y de las PRs falla desde las 20:23 porque los runners de GitHub no pueden bajar imágenes de Docker Hub («unauthorized: incorrect username or password»); no es de ninguna PR. #445 y #446 esperan a que se recupere para volver a correr.
> 16 dic (después): el PM pidió reanudar todo empezando por Cobrar. Primera tanda en curso: bugs de Cobrar (A4), API de certificación (A3) y almacenamiento compartido (A6), sobre el trabajo local que dejaron los agentes detenidos. Segunda tanda al terminar la primera: cuentas de ingreso (A3), arreglos de Redes (A4) y el Inicio (A4); luego la construcción de la auditoría.
| Clientes: búsqueda y filtros fijos con scroll solo en la lista (decisión del PM) y ficha del cliente desbordada (bug) | A4 | `agente/a4-clientes-lista` | PR #458 integrada (e68846dc7, 17 dic): ListaFija reutilizable; franja, resumen, vista rápida, migas y datos sin desborde | 100 % | Hecho |
| URGENTE seguridad: la bitácora guarda el SQL de los errores de base de datos (describirError en DomainAction); auditar toda salida de errores (bitácora, respuestas, outbox, webhooks a Iris y Horus, notify, MCP) | A1 | `agente/a1-errores-seguros` | Integrada (#452, 17 dic). Limpieza del SQL viejo (aprobada por el PM) integrada (#459, 2d18044e9, 17 dic) | 100 % | Hecho |
| URGENTE: la demo certificó 4800+ facturas con las credenciales de INFILE de la instalación; debe detenerse si hay cualquier integración real (FEL, avisos, routers, pasarelas…) | A6 | `agente/a6-demo-segura` | Integrada (#451, 17 dic) | 100 % | — |
| Reserva de idempotencia colgada (409 «Conflicto» sin fin tras una petición cortada), recibido/vuelto en el cobro, turno_abierto_en, types del cobro | A3 | `agente/a3-idempotencia` | Integrada (#456, 17 dic) | 90 % | A4 usa recibido/vuelto y los 409 nuevos |
| Accesos rápidos: Alt + teclado numérico no abre el acceso (bug del PM, 16 dic) | A4 | `agente/a4-atajos-numpad` | Integrado (#448, 17 dic) | 100 % | — |
| Abrir caja y cerrar caja sin coherencia entre sí (pedido del PM, 16 dic) | Líder (diseño) | `lider/diseno-caja-turno` | PR #466 (pantalla), PR #462 (aviso) | Pantalla hecha por A4 (PR #466); aviso de notify integrado (#462); A3 hizo los 3 datos que faltaban (PR #469); A4 los usa al entrar | 85 % | · 18 dic: fusionada. · 18 dic: fusionada.
| Búsqueda avanzada de clientes (y de servicios, facturas y pagos); búsqueda por dirección y número de factura | Líder (diseño) | `lider/diseno-busqueda` | PM aprobó con las 8 recomendaciones (16 dic, 112ea73); API de clientes integrada (#457, 98944d6c6, 17 dic) ; pantalla de Clientes en curso (A4, `agente/a4-busqueda-clientes`, 17 dic, junto con filtros fijos y la ficha); después Facturas y Pagos, Servicios al final | API (#457) integrada; pantalla de Clientes hecha por A4 (PR #474, 18 dic); falta Ctrl K con datos (con Facturas y Pagos) y dos datos de A1; después Facturas, Pagos y Servicios | 70 % | · 19 dic: fusionada.
| Pagos: menú contextual, ficha del pago y acciones en ventanas | Líder (diseño) | `lider/diseno-pagos` | PM aprobó con las 8 recomendaciones (16 dic, 96f0f9a); API integrada (#449, 522e2c129, 17 dic); pantalla en curso (A4, `agente/a4-cobro-combinado`, 17 dic) | 65 %; pantalla hecha por A4 (PR #471, 18 dic); datos de A3 en PR #469 (certificación del cobro, diferencia); falta la marca «REIMPRESIÓN» en el PDF (A5) | 90 % | · 18 dic: fusionada. · 18 dic: integrada con main y ACL de Pagos corregida (eb9b6ef23); pendiente A3: aceptar pagos.adjuntar_comprobante/reemplazar_comprobante en POST /pagos/adjuntos. · 18 dic: fusionada.

| Demo: la caja decide la certificación (no certificar todo) | A6 | `agente/a6-caja-demo` | PR #462 | PR #462 integrada (18 dic), con el aviso de caja abierta con diferencia | 100 % | Hecho 
| Servicios del cliente: «Agregar servicio» visible y alta de cable, IPTV (con Nodo), mixto y adicionales (pedido del PM, 17 dic) | Líder (diseño) | Líder (diseño), A4 (pantalla), A1 (API) | PR #477 (apilada sobre #470) | Pestaña, alta por tipo (cable sin router, IPTV con Nodo, mixto) y adicionales hechos por A4; arreglada la pestaña en blanco; falta el CATV (tras #468) y dos datos de A1 en `agente/a1-pendientes-1218` | 85 % | Integrar tras #470; CATV en la fila  · 18 dic: #478 fusionada; #477 integrada con main (velocidad nula en cable) y en cola. · 18 dic: fusionada. · 19 dic: fusionada.
| Corte de TV por fibra en cable y combo: CATV por SmartOLT (T3b) y por GenieACS con el parámetro TR-069 del modelo de ONU (T3c, nuevo); hoy un servicio con ONU en SmartOLT no se corta (recordatorio del PM, 17 dic) | A6 | A6 | PR #468 | API T3b y T3c hecha por A6 (12 pruebas con simuladores); propuesta a Iris de las causas `acs_sin_parametro` y `acs_fallo`; faltan las pantallas: tarjeta CATV (va en Servicios del cliente) y «CATV por modelo» en Configuración › ACS, sin tablero; contrato Iris 0.16.2 espejado en iris#419 (en revisión): iris#419 fusionada (18 dic, 01:05): #468 vuelve a la cola | 70 % | Integrar #468; diseño corto de «CATV por modelo»; probar con equipos reales | · 18 dic: fusionada.
| Clientes › Editar: la isla con Guardar y Cancelar no flota (reporte del PM vía Iris, 17 dic) | A4 | `agente/a4-isla-fija` | PR #472 | Causa: tarjeta con overflow-hidden encima del sticky del panel; arreglo en IslaDinamica (teleport al contenedor que se desplaza) y prueba guardiana isla-fija en 4 pantallas | 90 % | · 18 dic: fusionada.

> 17 dic, 22:35: **Versión 1.42.0 publicada** (#444, e149106bc), con el paquete verificado (sha256 OK). Trae: Inicio (#454), Pagos y comprobante adjunto (API), Cobrar, Clientes, búsqueda (API), certificación opcional (API), cuentas de ingreso (API), abrir caja (API), Redes (arreglos), seguridad de la bitácora y demo segura.
| Configuración de TV: pantallas de Nodo (conector, envíos, tokens, conciliación, plan con IPTV, entrega de credenciales) y CATV por modelo de ONU en ACS | Líder (diseño) | Líder (diseño), A6 y A1 (API), A4 (pantallas) | PR #479 (apilada sobre #476, #468 y #478) | API (A6) y pantallas (A4) hechas, con la segunda vuelta (943872aa9): ya se crean planes de cable, IPTV y mixto desde el panel; teléfono como el tablero; ficha IPTV tras #477; aviso «Datos de tu TV» conectado al ajuste de entrega (613f51ece) | 85 % | Segunda vuelta A4; integrar al final de la cola  · 18 dic: repuesto filtro red_ipv4_id perdido al integrar; 36 pruebas OK; cola reiniciada desde #478. · 18 dic: #478 fusionada; #477 integrada con main (velocidad nula en cable) y en cola. · 18 dic: fusionada. · 18 dic: integrada con main (2566acfc3), en cola. · 18 dic: integrada con main (4be332845), en cola. · 18 dic: fusionada. · 19 dic: fusionada (con ayuda del manual de Configuración de TV). · 19 dic: fusionada.

> 18–19 dic: cola de integración terminada. Fusionadas una por una: #462, #463, #464, #470, #478, #472, #465, #466, #469, #468, #471, #480, #473, #476, #479, #474, #467, #477. **Versión 1.43.0 publicada y verificada (19 dic, 09:13 UTC; sha256 OK, imágenes amd64/arm64, canal estable).** Iris avisado (contrato 0.16.2 y 0.17.0). #481 fusionada (19 dic): main en verde (aviso «Enlace copiado» y desborde de la lista de clientes). #482 fusionada (A3: adjuntar o reemplazar comprobante sin pagos.registrar). #484 fusionada (A4: el campo de comprobante pide el permiso según su uso). **Versión 1.43.1 publicada y verificada (19 dic, 16:48 UTC; sha256 OK, 27 jobs de imágenes en verde).** #485 fusionada (A1: nas_ip único en las specs de RouterOS; el runner ya no se cuelga tras una falla). #486 fusionada (A6: prueba datos_tv por acciones y filtro q en envíos a Nodo; la pantalla no tiene buscador porque el diseño no lo incluye).  **Versión 1.44.0 publicada y verificada (19 dic; sha256 OK, 27 jobs de imágenes en verde).** Sin trabajo abierto del equipo; pendiente del PM: credenciales del Nodo de pruebas (N-N5), OLT para probar CATV real, y si agrega el buscador a la pantalla de envíos a Nodo. Antes: aceptar pagos.adjuntar_comprobante/reemplazar_comprobante en POST /pagos/adjuntos.
| Pendientes de A1 (18 dic): eliminar red, factura exacta completa, cuenta de ingreso en plan y adicional, pasar servicio a cable (T2), router_id nulo, estado de Nodo sin conector o sin envíos, entrega de la clave de TV por empresa, motivo al revocar token | A1 (+ A4 fixtures, A2 revisión) | `agente/a1-pendientes-1218` (apilada sobre #470) | PR #478 (apilada sobre #470) | Hecho por A1, con el arreglo de A4 (panel sin router) y el de A2 (coa); además router_anterior_id para limpiar el router anterior | 95 % | Integrar tras #470  · 18 dic: repuesto filtro red_ipv4_id perdido al integrar; 36 pruebas OK; cola reiniciada desde #478.
> 18 dic, 03:05: #463 (conector y cola de Nodo, con el contrato 0.4.4) integrada.
> 18 dic, 04:50: #464 (API de Redes) integrada. #470 chocó con main tras #463; resuelto por el líder (634c0e990) y de nuevo en la cola. Iris 0.17.0: ajustes por sus 8 dudas hechos en #480 (c443486ba) y mandados a Iris. · 18 dic: integrada con main (a20fb3abe), en cola. · 18 dic: fusionada; Iris avisado (0.16.2 y 0.17.0).
> 18 dic, 06:10: iris#422 (espejo 0.17.0 con sus ajustes) fusionada; #480 entra a la cola detrás de #468 (para resolver juntos 0.16.2 y 0.17.0 en iris.md). Orden: #470 → #478 → #477 → #472 → #465 → #466 → #469 → #471 → #467 → #468 → #480 → #474 → #473 → #476 → #479. · 18 dic: repuesto filtro red_ipv4_id perdido al integrar; 36 pruebas OK; cola reiniciada desde #478. · 18 dic: #478 fusionada; #477 integrada con main (velocidad nula en cable) y en cola. · 18 dic: fusionada. · 18 dic: fusionada. · 18 dic: fusionada. · 18 dic: fusionada. · 18 dic: integrada con main y ACL de Pagos corregida (eb9b6ef23); pendiente A3: aceptar pagos.adjuntar_comprobante/reemplazar_comprobante en POST /pagos/adjuntos. · 18 dic: fusionada. · 18 dic: integrada con main (a20fb3abe), en cola. · 18 dic: integrada con main (2566acfc3), en cola. · 18 dic: integrada con main (4be332845), en cola. · 18 dic: fusionada. · 18 dic: fusionada; Iris avisado (0.16.2 y 0.17.0). · 18 dic: fusionada. · 18 dic: fusionada. · 19 dic: fusionada (con ayuda del manual de Configuración de TV). · 19 dic: fusionada. · 19 dic: fusionada. · 19 dic: fusionada.
> 18 dic, 07:00: #470 (Nodo N-A2…N-A5) integrada tras dos arreglos del líder (decodificador en el panel y manejador de errores). #478 chocó con main; resuelto (b4fe52293), 50 pruebas clave y typecheck del panel en verde; de nuevo en la cola. · 18 dic: repuesto filtro red_ipv4_id perdido al integrar; 36 pruebas OK; cola reiniciada desde #478.

> 23 dic: bug reportado por el PM: PATCH /queue/simple rechazado («target should have no more than 128 elements») en la reconciliación de colas. Causa: el target de las colas padre es la unión de los de sus hijas, sin tope. #488 fusionada (A1: ninguna cola con target >128). #490 (A1: el padre cubre las sesiones PPPoE por sus direcciones; colas -pcq partidas en hermanas) en cola.

> 23 dic: Iris pide un demo Argos + Iris con más de 1000 clientes. Base: `pnpm demo:operacion`. #491 (A6: `--demo-iris`, datos ficticios —teléfonos de ficción Ofcom, correos .invalid, NIT/CUI de demo—, comprobantes, sectores con coordenadas, conector de Iris con token solo en consola, Nodo/SmartOLT/ACS detienen la demo) abierta, en cola tras #490.

> 23 dic: decisión del PM (vía Iris): el demo va como empresa de prueba en los servidores de producción. #493 (A6) abierta, en cola tras #492: marca `es_demo`; guard sin salidas (notify, FEL, Nodo, ACS, SmartOLT, RouterOS, CoA, pasarelas) y RADIUS que rechaza sus servicios; `--empresa-demo` sin tocar las empresas reales; alcance del conector actual; la historia no sale como webhooks. #492 (A4: prueba navegar robusta) en cola tras #491.
> 24 dic: #491 fusionada. A4 (agente/a4-empresa-demo): etiqueta «Demo» en empresas. Contrato Iris §15 (es_demo) enviado a Iris.
> 24 dic: #492 fusionada. Rama agente/a1-me-es-demo (A4 etiqueta «Demo» + A1 es_demo en /me): PR tras #493. Rama agente/a6-iris-empresas (A6: GET /integraciones/iris/empresas, contrato 0.18.0): PR después. Pendientes Iris en Argos: implementar la 0.15.1 (cambiar-tipo, aviso.bloqueado, motivo baja, contactos_registrados) para poder anunciar más allá de 0.15.0; es_demo en empresas[] del canje.
> 24 dic (mañana): #493 fusionada (la prueba de FEL de la demo elegía a veces una mora; corregida). #494 (etiqueta «Demo» + es_demo en /me) fusionada. #495 (GET /integraciones/iris/empresas, contrato 0.18.0 acordado y espejado en iris#430) en cola, luego #489 (versión 1.44.1).
> 24 dic: #495 fusionada (falla intermitente de au_b5 en su CI: causa en anular_deposito, corregida en #496, en cola). **Versión 1.45.0 publicada y verificada** (sha256, VERSION, instalar.sh, imágenes). Iris avisado. Siguiente: el PM carga la empresa demo en producción; luego ids a Iris.
> 24 dic: #496 fusionada (anular depósito toma la salida). A6 en `agente/a6-demo-pendientes`: es_demo en empresas[] del canje de Iris y guarda de empresa demo en la llamada a Horus.
> 24 dic (tarde): #498 fusionada (es_demo en el canje de Iris, espejo iris#436; guarda demo en llamarHorus). **Versión 1.45.1 publicada y verificada.** Iris avisado. Pendientes: el PM carga la empresa demo en producción (ids a Iris); contrato Iris 0.15.1 en Argos; demo:datos no revisa Nodo/SmartOLT/ACS.
> 24 dic (noche): #499 (demo:datos revisa Nodo/SmartOLT/ACS) y #500 (contrato Iris 0.15.1 completo; CONTRATO_IRIS=0.18.0; espejo iris#437) fusionadas. **Versión 1.46.0 publicada y verificada**; Iris avisado para probar y subir de 0.15.0. En cola: #502 (desborde Red e IPs) y #503 (padre de plan en grupos ≤128, decisión del PM; incluye aviso en vista previa y X de modales en teléfono; verificar en laboratorio el target por redes de argosisp-router). Pendiente: código de confirmación A57 (versión aparte), carga de la empresa demo en producción (PM).
> 25 dic: #502 (desborde Red e IPs) y #503 (padre de plan en grupos de 120, sin desconectar; aviso en vista previa; X de modales en teléfono) fusionadas. **Versión 1.47.0 publicada y verificada.** Iris: B36 en iris#442; al fusionarla informará 0.18.0. Pendiente: probar en laboratorio el target por redes de argosisp-router (A6); código de confirmación A57; empresa demo en producción (PM).
> 25 dic (mañana): #505 (espejo iris#442) y #506 (CHR 7.24.5: colas sueltas tras argosisp-router y sesiones fuera del target del padre quedaban sin límite; corregido y verificado en CHR) fusionadas. **Versión 1.47.1 publicada y verificada.** Decisión asumida (recomendación del líder, sin respuesta del PM): la ventana de segundos sin límite de una sesión nueva del pool queda como está. Iris 0.57.0 informará 0.18.0.
> 25 dic: **Auditoría de seguridad (pedido del PM: «Audita seguridad, implementa, parchea y estructura» + «mejora e implementa»)**, en paralelo, cada uno en su área y rama `agente/<aN>-seguridad`: A1 núcleo (auth, ACL, multiempresa/IDOR, SQL), A2 RADIUS/CoA, A3 dinero (pasarelas, idempotencia, FEL, libro), A4 panel (XSS, sesión, CSP), A5 portal (IP, códigos, adjuntos, CSP), A6 integraciones e infra (webhooks, SSRF, secretos, compose, CI). Informes en `docs/seguridad/auditoria-2026-12/`; el líder arma el índice.
