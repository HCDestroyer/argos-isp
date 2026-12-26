# Rediseño de ArgosIsp: diseño aprobado y decisiones

Esta carpeta guarda **el diseño que el PM fue aprobando (21 nov 2026)** para que no se pierda y para que el código lo siga **fielmente**. Regla del PM: el panel en código debe verse y comportarse igual que estos tableros. Si algo del diseño no puede hacerse igual (accesibilidad, Nuxt UI, una regla de CLAUDE.md), se corrige el diseño para que los dos vuelvan a coincidir, nunca se deja una diferencia sin avisar.

- Artifact vivo (canvas de diseño): https://claude.ai/artifact/23h8ugCpjc33ue1KxYnsM5
- `tableros/`: copia de cada tablero (`*.dc.html`) y del índice `canvas.json` (páginas: Propuesta visual, Día a día, Lo nuevo, Inventario y bodegas, Red, Reportes y contabilidad, Operación, Portal del cliente y Pendientes del backend).
- `generadores/`: los scripts Python que generan los tableros (`c3.py` ficha, `c4.py` alta, `c8.py` cobro POS, `c9.py` cierre de caja, `c10.py` cajas, `c11.py` abrir caja y conciliación, `c12.py` importar extracto, `c13.py` inventario, `red*.py` red, `crons.py` tareas programadas). Escriben en una carpeta temporal; cambia la ruta de `os.chdir` antes de usarlos.
- `generadores/pend*.py` (página «Pendientes del backend»): cargan `pend_base.py`, que reúne `red_base.py`, `oper_base.py` y los íconos de `conta_base.py` de la misma carpeta sin tocar su `os.chdir`, y escriben en `tableros/` (o en `SALIDA_TABLEROS`). Sus tableros traen modo oscuro con el estado `{"tema":"osc"}` y el botón de la luna.
- `generadores/conta_plan.py` (página «Contabilidad: propuesta», **aprobada por el PM el 26 nov 2026**): inicio de contabilidad, conciliación guiada y su configuración de diferencias, cajas y efectivo (cobros, custodia y caja chica), ficha del cliente con «Nueva factura» y tipo de impuesto, y el patrón de indicador con ayuda. Sus imágenes y las del panel de hoy están en `capturas/contabilidad/`. Plan: `.claude/integration/contratos/plan-contabilidad.md`.
- `generadores/cajas_b11.py` (página «Cajas sin factura: aprobada», aprobada por el PM el 30 nov 2026): caja sin factura (marcarla, quiénes la usan, aviso con FEL obligatoria y cobrar en ella sin pago mixto), recibo de pago no fiscal en ticket de 80 mm y en carta con número por empresa, «Pagada · Recibo #N» en facturas, «Este cargo no se factura» en conceptos y en Nueva factura, reporte «Cobros en cajas sin factura», Ajustes › Cajas y efectivo y «Nueva caja» con tipo, factura y fondo. Tableros `B11*` (escritorio y `*Movil`); `python3 cajas_b11.py` escribe en `tableros/` (o en `SALIDA_TABLEROS`). Imágenes en `capturas/cajas-b11/` (claro y oscuro, 1280 y 390). Propuesta y preguntas: «Cajas sin factura» en `decisiones-pm.md`.
- `generadores/smartolt_importar.py` (página «SmartOLT: traer configuración v2: aprobada», **aprobada por el PM el 1 dic 2026**; la v1 quedó «semiaprobada» el 30 nov): asistente para copiar a Argos la configuración de una cuenta de SmartOLT (OLT, puertos PON, VLAN, zonas y perfiles de velocidad ↔ planes), dibujado con el sistema visual de `auditoria-2026-11-30.md`: comparar con barras por categoría, «Usar lo recomendado» o «Revisar uno por uno», planes como tabla de emparejamiento con confianza y precio sugerido, antes/después por OLT, guardar y retomar, «Omitir siempre», deshacer lo creado mientras nada se use y la etapa 2 (ONU y servicios) como siguiente paso. Tableros `PlanSmartoltImportar*` (escritorio y `PlanSmartoltImportarMovil` con `{"p":"1"…"5"}`); `python3 smartolt_importar.py` escribe en `tableros/` (o en `SALIDA_TABLEROS`). Imágenes de la v2 en `capturas/smartolt-importar/v2/` (las de la v1 quedan en `capturas/smartolt-importar/`). Propuesta, pedidos a la API y preguntas: «SmartOLT: traer configuración» en `decisiones-pm.md`.
- `generadores/importar_csv.py` (página «Importar por Excel/CSV: aprobada (10 dic)», **aprobada por el PM el 10 dic 2026**): cuarta opción «Otro sistema · Excel o CSV» en Importar datos (sistema de origen, plantillas, un archivo por cosa con su estado y decimales, y «Problemas de formato» en la vista previa). Tableros `Pend1210ImportarCsv*`; imágenes en `capturas/importar-csv/`. Propuesta, API que falta y preguntas: «Importar desde otro sistema por Excel/CSV» en `decisiones-pm.md`.
- `generadores/graficas.py` (página «Gráficas: aprobada (11 dic)», **aprobada por el PM el 11 dic 2026**, con Inicio compacto): paleta viva del canvas aprobado (índigo, cian, rosa, naranja, violeta; antigüedad en naranjas), guía de gráficas, Inicio y Finanzas, y una gráfica arriba de la tabla en cada reporte. Tableros `Graficas*`; imágenes en `capturas/graficas/` (`antes/` = panel de hoy). Propuesta, API y preguntas: «Gráficas con colores vivos y reportes con gráfica» en `decisiones-pm.md`.
- `generadores/ajustes_agrupar.py` (página «Ajustes agrupados: aprobada (13 dic)», **aprobada por el PM el 13 dic 2026**): en Ajustes, lo relacionado en una sola entrada con pestañas: «Bancos» (Cuentas propias · Bancos de origen), «Portal del cliente» (Contraseña del portal · Nodos del portal, cada pestaña con su permiso) y «Respaldos e importación» en Sistema (respaldos desde el panel, Importar y Exportar «Próximamente»). Tableros `AjustesAgrupados*`, `Bancos*`, `PortalCliente*` y `Respaldos*` (escritorio y `*Movil`; `{"notas":"no"}` oculta las anotaciones); imágenes en `capturas/ajustes-agrupados/`. Inventario, redirecciones y API que falta: «Ajustes agrupados (13 dic)» en `decisiones-pm.md`.
- `generadores/avisos.py` (página «Avisos (canales, textos y WhatsApp de Iris): aprobada (13 dic)», **aprobada por el PM el 13 dic 2026**; reemplaza a la propuesta «Plantillas de WhatsApp de Iris» del 12 dic): una sola entrada «Avisos» en Ajustes › Comunicación e integraciones (`/configuracion/avisos`) en lugar de «Canales de aviso» y «Plantillas de avisos», con pestañas Canales · Avisos y textos · Recordatorios · Envíos; el canal WhatsApp por Iris trae su interruptor, uno por aviso y las plantillas de Iris (A52: estados de Meta en palabras con el código en gris, vista previa, por revisar, solo lectura, Iris apagado, errores con «Reintentar» y cargando). Las rutas viejas redirigen. Tableros `Avisos` y `AvisosMovil`; imágenes en `capturas/avisos/`. Respuestas del PM, inventario y API: «Avisos: canales, textos y WhatsApp de Iris» en `decisiones-pm.md`.
- `generadores/certificacion_caja.py` (página «Certificación opcional al cobrar: aprobado (16 dic)», **pendiente de aprobar**): la certificación opcional al cobrar del contrato `certificacion-en-caja.md`: ajuste de la caja, Cobrar combinado con el adjunto aprobado, «Certificar ahora» en el recibo y el pago, Fiscal › Por certificar con el cuadre de 2.1.11 y el cierre de caja. Tableros `CertCaja*`; imágenes en `capturas/certificacion-caja/`. Ver la sección del mismo nombre abajo y en `decisiones-pm.md`.
- `generadores/conta_b5b10.py` (página «Contabilidad B5–B10 (aprobado 14 dic)», **aprobado por el PM el 14 dic 2026, con las recomendaciones**): las pantallas de contabilidad que ya tienen la API en `main` y no tenían tablero. Tableros `ContaB5Depositos` (anular depósito en Cajas y efectivo › Custodia y depósitos), `ContaB5DevolverFicha` y `ContaB5Devoluciones` (devolver saldo a favor desde la ficha y la lista en Facturación › Pagos), `ContaB6Cartera` (cartera a una fecha con «Sin factura»), `ContaB7Cuentas` (subcuentas de gasto e ingreso en Libro › Plan de cuentas), `ContaB8Anticipos` (anticipos a proveedores en Pagos a proveedores), `ContaB10Constancias` y `ContaB10Cobrar` (constancias por recibir y cobrar sin la constancia), cada uno con su `*Movil`. Estados: `{"e":"ok|vacio|error|cargando"}`, `{"pm":"lectura"}`, ventanas en `{"m":…}`, teléfono en `{"p":…}`, `{"tema":"osc"}` y `{"notas":"no"}`; las preguntas para el PM van en una nota de cada tablero. `python3 conta_b5b10.py` escribe en `tableros/` (o en `SALIDA_TABLEROS`). Imágenes en `capturas/conta-b5b10/` (`1280-claro` y `390-claro` con todos los estados; `*-oscuro` con los principales). Propuesta, API y preguntas: «Contabilidad B5–B10 (aprobado 14 dic)» en `decisiones-pm.md`.
- `generadores/adjunto_cobro.py` (página «Adjunto al cobrar (propuesta 16 dic)», **pendiente de aprobar**; con las respuestas del PM del 16 dic ya aplicadas): adjuntar la foto o el PDF del comprobante al cobrar en Cobrar y después desde el pago. Tableros `AdjCobro`, `AdjCobroMovil`, `AdjPago` y `AdjPagoMovil`; `python3 adjunto_cobro.py` escribe en `tableros/` (o en `SALIDA_TABLEROS`). Imágenes en `capturas/adjunto-cobro/`. Propuesta, preguntas y API: «Adjuntar comprobante al cobrar (aprobado 16 dic)» en `decisiones-pm.md`.

- `generadores/asignar_cuentas.py` (página «Asignar cuentas de ingreso (aprobado 16 dic)», **aprobado por el PM el 16 dic 2026, con las recomendaciones**): Ajustes › Facturación y cobro › «Cuentas de ingreso» con la de siempre por tipo, planes, conceptos de cargo y adicionales con su cuenta, crear la subcuenta ahí mismo y el campo «Cuenta de ingreso» con «Usar la de siempre» en los formularios. Tableros `CuentasIngreso`, `CuentasIngresoFormularios` y `CuentasIngresoMovil`; imágenes en `capturas/asignar-cuentas/`. Propuesta, API y preguntas: «Asignar cuentas de ingreso (aprobado 16 dic)» en `decisiones-pm.md`.
- `generadores/servicios_cliente_1217.py` (página «Servicios del cliente (propuesta 17 dic, pendiente de aprobar)», **pendiente de aprobar**): la pestaña Servicios de la ficha del cliente con «Agregar servicio» visible, el tipo de cada servicio (Internet, Cable, IPTV, Mixto), sus adicionales y el trabajo con Nodo (IPTV). Tableros `ServCliente`, `ServClienteIptv`, `ServAlta` y `ServAltaIptv` (+`Movil`); `python3 servicios_cliente_1217.py` escribe en `tableros/` (o en `SALIDA_TABLEROS`). Imágenes en `capturas/servicios-cliente-1217/` (`antes/` el panel de hoy, `despues/` los tableros). Propuesta, preguntas y API: «Servicios del cliente (propuesta 17 dic, pendiente de aprobar)» en `decisiones-pm.md`.

- `generadores/pagos_1216.py` (página «Pagos (propuesta 16 dic)», **aprobado 16 dic** con las 8 recomendaciones): Facturación › Pagos con menú «⋯» por fila, vista rápida al lado de la lista, página propia del pago (Resumen, Contabilidad, Historial) y las acciones cortas en ventanas (anular, mover en panel, reimprimir, adjuntar, reemplazar, certificar, cerrar diferencia, 409), sobre los diseños aprobados del adjunto, la certificación opcional y el patrón de listas. Tableros `Pagos1216*` (escritorio y `*Movil`); imágenes en `capturas/pagos-1216/` (`antes/` = la pantalla de hoy). Ver «Pagos (aprobado 16 dic)» abajo y en `decisiones-pm.md`.
- `auditoria-2026-11-30.md` (**aprobada por el PM el 30 nov 2026; fuente de verdad del sistema visual**): auditoría del sistema visual del panel (pestañas, paleta viva de estados, alertas, agrupación, confirmaciones que faltan), con el tablero `AuditoriaTokens` (generador `generadores/auditoria_1130.py`) e imágenes en `capturas/auditoria-1130/` (`antes/` tiene el panel de hoy en 1280 y 390, claro y oscuro).
- `auditoria-2026-12-16.md` (**pendiente de aprobación del PM**): auditoría de todas las pantallas del panel (1280 y 390, claro, admin, con fixtures) por centrado, formularios, vistas inconclusas, comprensión y teléfono, con la tabla por pantalla y el rediseño de las cuatro peores en `generadores/auditoria_1216.py` (tableros `Aud1216*`, página «Auditoría de pantallas 16 dic (aprobado)»: Facturación del mes, Emitir por periodo, Elegir empresa y Registrar compra), más tres patrones para todo el panel pedidos por el PM: listas (carga, «Actualizando…», «Ver 25/50/100»), mensajes según su gravedad y avisos de la esquina (vidrio de rutina, sólido si pide atención, color por gravedad: **decidido por el PM el 16 dic**). Imágenes en `capturas/auditoria-1216/` (`antes/` y `despues/`). Preguntas: «Auditoría de pantallas (aprobado 16 dic)» en `decisiones-pm.md`.
- `generadores/factura_servicio_empresa.py` (página «Factura, servicio y empresa: aprobada», aprobada por el PM el 30 nov 2026): estados de cobro y SAT juntos, barra de acciones de la factura, «Anular factura» guiado con el pago, barra del servicio (Cobrar, Nueva factura del servicio, Promesa) y la empresa en un solo lugar con «Agente de retención del IVA». Tableros `PlanFactura*`, `PlanServicioAcciones*`, `PlanEmpresaConfig*`; imágenes en `capturas/factura-servicio-empresa/`. Propuesta, pedidos a la API y preguntas: «Factura, servicio y empresa» en `decisiones-pm.md`.
- `generadores/dashboard_1216.py` (página «Dashboard: aprobado (16 dic)», **aprobado por el PM el 16 dic 2026**): se construye `Dashboard1216Final` (estados `{"e":"datos|cargando|error|parcial|vacio"}`) y `Dashboard1216FinalMovil`: franja en degradado compacta con el saludo, Cobro, Cartera, Clientes y servicios (con limitados, cortados y retirados) y Red en tarjetas separadas del mismo alto, «Para hoy» y «Últimos pagos», las gráficas de 12 meses y, al fondo, Salud del sistema y Salud de los routers. `{"notas":"no"}` oculta la caja de estados. Imágenes `capturas/dashboard-1216/final-*`; los demás `Dashboard1216*` son la historia de la propuesta. Respuestas del PM, lista final y API: «Dashboard (aprobado 16 dic)» en `decisiones-pm.md`.
- `generadores/tv_config_1218.py` (página «Configuración de TV (propuesta 18 dic, pendiente de aprobar)», **pendiente de aprobar**): Nodo (IPTV) en Ajustes › Integraciones (conexión, envíos, conciliación, tokens y entrega de la clave), el plan con IPTV, lo que cambia en la ficha del servicio IPTV y el cable por modelo de ONU en el ACS. Tableros `TvNodo*` y `TvCatvModelos*`; imágenes en `capturas/tv-config-1218/despues/`. Propuesta, preguntas y API: «Configuración de TV» abajo y en `decisiones-pm.md`.
- `generadores/directorio_1226.py` (página «Directorio de clientes (propuesta 26 dic, pendiente de aprobar)», **pendiente de aprobar**): el directorio de clientes entre varios Argos (contrato Iris §16): buscador en Día a día › Directorio (`DirBuscador`), y en Ajustes › Comunicación e integraciones › «Directorio de clientes» las pestañas Servidores (`DirServidores`), Quién puede buscar (`DirAlcance`) y Este servidor comparte (`DirCompartir`); más Zonas con Municipio (`DirZonas`). Todos con `*Movil`, `{"tema":"osc"}` y `{"notas":"no"}`; estados en la cabecera del generador. Imágenes en `capturas/directorio-1226/`. Lugar en el menú, textos, preguntas y API: «Directorio de clientes» en `decisiones-pm.md`.
- `herramientas/render.js`: dibuja un tablero en PNG con Playwright para revisarlo: `node render.js <tablero> <png> <ancho> <alto> '<estado json>'` (el estado activa pestañas, pasos y ventanas; ver `renderVals()` de cada tablero).

## Sistema visual

> **Fuente de verdad (PM, 30 nov 2026):** las reglas de `auditoria-2026-11-30.md` y el tablero `AuditoriaTokens` mandan sobre cualquier pantalla y tablero anterior: paleta viva de estados (verde, ámbar, rojo, celeste para información y gris), un solo estilo de pestañas segmentadas (barra gris, activa blanca), alertas con barra de color a la izquierda, un solo nivel de tarjeta (una tabla nunca lleva su propia caja dentro de otra) y la regla de confirmación de 4 niveles (0 sin confirmar con «Deshacer», 1 confirmar con resumen, 2 confirmar con motivo, 3 escribir para confirmar). Donde un tablero viejo contradiga estas reglas, gana la regla.

- Índigo `#4F46E5` con acento cian; tarjetas blancas «isla» (borde `#E6E8F0`, sombra suave, radio 16–22); fondo con degradado suave; modo claro y oscuro.
- **Menú:** isla flotante a 16 px del borde. Compacto (de fábrica) y expandido. El botón para expandir y compactar es un círculo de 28 px **sobre el borde derecho, a la altura del logo, en los dos modos** (‹ y ›).
- **Encabezado** (escritorio, cambio aprobado por el PM el 3 dic 2026; antes eran botones sueltos): sin barra. Los botones flotantes van agrupados en **dos cápsulas flotantes** de vidrio. A la izquierda, «lo que haces»: Buscar (Ctrl K, ⌘K en Mac), Cobrar, Cliente y «Más». En medio, aire. A la derecha, «lo que vigilas»: caja, sistema, avisos y la cuenta. Dentro de la cápsula los botones no llevan fondo ni sombra propios (salvo Cobrar en verde y el círculo de la cuenta). En el teléfono siguen sueltos.
- **Accesos rápidos:** 2 directos y «Más», según permisos; el usuario los elige (de fábrica, los de su rol). Atajos Alt+1…9 (⌥1…9 en Mac), también con el foco en un campo. Van en la cápsula del encabezado (escritorio) y en la navegación de abajo (teléfono); no hay barra de accesos abajo en escritorio.
- **Caja:** ícono con menú contextual: ir a caja, cerrar caja (abre una ventana) y el resumen del turno con montos.
- Íconos en todo; estados con ícono, texto y color; pestañas segmentadas (barra gris, activa blanca) **dentro de la misma tarjeta** que su contenido.
- Listas en lugar de cuadros cuando hay muchos elementos. Buscador y filtros cuando una lista puede crecer.
- Ventanas (modales) solo para acciones cortas; páginas o paneles laterales para formularios largos.
- **Un solo campo destacado a la vez.**
- El desplazamiento ocurre dentro del contenedor, nunca en la página.
- Botón principal con aire alrededor; ayuda «?» del manual en cada pantalla.
- **Teléfono (390 px):** por pantallas y a pantalla completa, con la acción principal fija abajo.
- **Navegación del teléfono** (tablero `MarcoMovil`, cápsula aprobada por el PM el 3 dic 2026; antes una barra a lo ancho): cápsula flotante centrada, sin barra de fondo, a 12 px del borde, con Inicio, los 2 accesos rápidos del usuario (Cobrar en verde), Avisos con su punto y «Más», que abre el menú completo a pantalla completa con el buscador. Se compacta al bajar por el contenido (solo íconos) y vuelve a crecer al subir; con `prefers-reduced-motion`, sin animación. La acción principal fija de cada pantalla va como otra cápsula justo encima. Desde 1024 px no aparece y manda el menú lateral.
- **Isla dinámica** (aprobada por el PM el 3 dic 2026, tableros `IslaDinamicaEditar`, `IslaDinamicaMovil`, `IslaDinamicaEstados`, `IslaDinamicaSeleccion` e `IslaDinamicaProceso`; capturas en `capturas/isla-dinamica/`). **Es para lo pendiente:** aparece solo cuando hay algo pendiente y desaparece cuando no. No es una barra de accesos.
  - Cápsula oscura (`#0F172A`, texto `#F8FAFC`, radio completo, sombra), abajo y al centro del área del contenido; en el teléfono, justo encima de la navegación de abajo (y de la acción fija, si la hay). Entra con un resorte corto (sin animación con `prefers-reduced-motion`). `role="status"` y `aria-live="polite"`; botones de 36 px en escritorio y 44 px en el teléfono. Para pasar AA con texto blanco de 14 px, «Guardar» va en índigo `#4F46E5` y «Cobrar» en verde `#15803D` (el `#6366F1` y el `#16A34A` de los tableros dan 4.5:1 y 3.3:1). Un formulario solo cuenta cambios después de que la persona toca algo: lo que la pantalla ajusta sola al cargar no muestra la isla ni detiene la salida.
  - **Cambios sin guardar:** punto ámbar, «N cambios sin guardar», «Descartar» (contorno) y «Guardar». Reemplaza el pie fijo «Descartar / Guardar» de los formularios de edición (editar cliente, editar servicio, roles y los Ajustes Datos de la empresa, Contacto y pagos, Factura electrónica, Cajas y efectivo y Reglas de cobro) y, en el teléfono, la barra de guardar. Intentar salir con cambios no sale: la isla se sacude y dice «Tienes cambios sin guardar». Dentro de un panel lateral (editar servicio, editar cliente desde la ficha) la isla va al final del panel.
  - **Guardando…** con su rueda; **Guardado** con «Deshacer» 4 s donde se puede deshacer (editar cliente, roles) y, si no, «Guardado» 2 s; luego se va. **Error:** ícono rojo, el mensaje de la API (409 «otro usuario lo cambió») y «Reintentar»; los cambios se conservan.
  - **Selección** en listas con casillas (Cartera por cobrar): «N clientes elegidos», el resumen, las acciones de esa lista y «Quitar selección» (✕). Las acciones destructivas siguen con su ventana de confirmación.
  - **Cobro** (teléfono, lista del cobro): «N facturas · Q total» y «Cobrar Q …» en verde, que lleva a la pantalla del cobro. En escritorio el cobro ya está a la vista con su «Cobrar»: la isla no lo repite.
  - **Proceso largo** («Generar las del mes»): vive en el layout, así sigue visible al cambiar de pantalla, y termina con «Listo · N facturas emitidas · Ver facturas». La API no da avance: barra indeterminada con «Generando facturas…».
  - Dos cosas a la vez: manda la que pide acción (cambios, luego selección, luego cobro) y el proceso se reduce a un punto con su avance dentro de la isla.

## Decisiones por pantalla

- **Clientes:** contadores que filtran; vista rápida **flotante** que no le quita espacio a la lista; menú contextual.
- **Ficha del cliente:**
  - franja compacta con contadores (saldo, próximo vencimiento, servicios) que al bajar se reduce a nombre, estado, saldo y Cobrar;
  - pestañas segmentadas dentro de la tarjeta, incluida **Contactos**, con «A cargo de sus servicios» y «Está a cargo de»;
  - en el teléfono, la barra de abajo lleva Promesa y «Cobrar Q …»;
  - el saldo aparece una sola vez, en la franja; acciones en la misma fila, Cobrar con el monto y menú Más (Promesa, Cargo único, Nuevo servicio, datos y edición). El aviso de mora no repite el monto ni otro Cobrar, y el Resumen muestra lo que la franja no tiene (pagado en el año, cliente desde, promesas).
- **Alta de cliente:**
  - 3 pasos (Cliente, Servicio, Cobro) con el progreso compacto arriba y el resumen en una línea junto a los botones;
  - varios teléfonos y contactos del servicio;
  - el router va antes que el plan, y la lista de planes se filtra por modo (residencial o empresarial) y por router (todos o específico), con buscador;
  - el router se elige con buscador y lista desplegable (igual con 2 o con 50; en el teléfono, hoja a pantalla completa), con sugeridos arriba (zona del cliente y últimos usados); cada opción dice zona, tipo de conexión, si está en línea y las IP libres; sin IP libres se ve deshabilitado con el motivo;
  - IP del servicio con control segmentado debajo del router: Automática (de fábrica), Elegir red (con su ocupación; una llena, deshabilitada) y Escribir IP («Libre» u «Ocupada por S-…» antes de guardar; el 409 en el mismo campo); IPv6 plegada en «Avanzado: IPv6»; el resumen dice qué IP o qué modo quedó;
  - código automático del servicio (`S-000412`) y nombre opcional;
  - «Programar instalación» crea la orden en Iris; la IP se asigna al activar;
  - interruptores grandes en «Al crear el servicio»;
  - «Registrar prospecto» en un panel lateral que lo envía a Iris, con varios números.
- **Cobro (POS):**
  - lista de facturas por servicio, incluidas las cuentas «a su cargo» (plegadas hasta «Verifiqué el DPI»);
  - pestañas **Pago completo / Abono**, sin mezclarse;
  - métodos Efectivo, Tarjeta, Transferencia (mismo banco o ACH, con banco de origen de un catálogo) y Depósito, cada uno con sus campos;
  - «Recibido» destacado, con el **cambio justo debajo**;
  - teclado con **punto** y uso del teclado físico (números, punto, Tab y Enter);
  - en escritorio no hay texto «Ticket» ni lista arriba de las pestañas;
  - en el teléfono, dos pantallas: lista y cobro a pantalla completa.
- **Caja:**
  - abrir caja con fondo inicial;
  - cierre en 3 pasos (contar por denominaciones, revisar por método, cerrada);
  - pantalla Cajas con cierres, depósitos con boleta y retiros o ingresos.
- **Bancos:**
  - conciliación con dos columnas, la del banco y la de Argos;
  - importar el estado de cuenta tal como lo baja el banco, con un paso de columnas **solo si no se reconoce** y la opción de recordarlo por cuenta.
- **Inventario:**
  - existencias, equipos por serie o MAC con su historial, kardex, por recuperar y no recuperados;
  - **Revisión y garantía**;
  - **Cambiar equipo** en un paso, con motivo y destino del que sale;
  - bodegas, **bodega de cuadrilla** con jefe, traslados, conteo físico y «Mi bodega» del técnico.
- **Red** (diseño de Fable 5.2):
  - routers y su ficha;
  - conectar un router en 4 pasos;
  - planes y su formulario en página;
  - direcciones IP, red de acceso y conectados ahora;
  - control de velocidad con **3 opciones visibles y «Ver las otras»**;
  - tipo de cola con su **«?»** que explica cómo funciona.

- **Pendientes del backend** (funciones que ya estaban en `main` sin tablero; generadores `pend1.py`–`pend3.py` y ampliaciones de los generadores existentes):
  - **Promociones de velocidad** (decisiones 18 y 34): pestaña «Promociones de velocidad» junto a «Planes» en Red › Planes (`PendPromociones`): Vigentes, Programadas, Terminadas y Canceladas; detalle a la derecha con sus servicios y el estado de cada uno con ícono (aplicada ahora, fuera de su horario, sin sesión, quitada); asignar servicios, quitar y cancelar en ventanas cortas. Crear en página (`PendPromocionForm`): multiplicar el plan o pasar a otro plan, días completos o franja diaria en hora de Guatemala con días de la semana, precio opcional (apagado = gratis; con precio se cobra la diferencia con su plan, proporcional a los días, en una línea aparte) y los 422 en el mismo formulario: aviso arriba con «no se guardó nada» y la marca en el servicio que falla (capacidad, se encima, requiere plan destino, plan incompatible, plan temporal, router sin RADIUS). Teléfono: `PendPromocionesMovil`.
  - **Ficha del servicio** (`OperServicioFicha`): pestañas nuevas **Promociones** (la vigente con su tramo, anteriores, agregar a una promoción, quitar) y **Pausas** (la activa con «Terminar pausa» y el historial); «Pausa sin cobro» en el menú Más (días con tope y motivo); la ventana Suspender ya no tiene «Seguir facturando» (la suspensión siempre factura; la pausa sin cobro es la acción aparte, decisión 16); el código para identificarse muestra los 6 dígitos con cuenta regresiva, «Generar otro (anula este)» y el estado vencido (decisión 19); «Agregar adicional» explica la IP pública y no deja una segunda.
  - **Fallas generales** (decisión 31): Red › Conectados ahora › Fallas generales (`PendIncidentes`, `PendIncidentesMovil`): abiertas y cerradas, detalle con los afectados por páginas y por empresa, abrir por router, OLT, puerto PON o zona (el 409 si ya hay una abierta) y cerrar con motivo. Aviso rojo en Conectados ahora (`RedSesiones`) y en la ficha del router con «Abrir falla general» en su menú (`RedRouterFicha`). El texto de caídas repetidas ahora dice 3 en 60 minutos, como el backend.
  - **Configuración › Red y portal** (`OperConfigRed`): ajustes «para todas las empresas» o por empresa, con la etiqueta de cada uno; pestañas Portal de corte (más la vigencia del código, 5 a 60 min), Caídas y fallas generales (umbral por empresa; falla general solo global, con un ejemplo en servicios) y Retiro, historial de IP y acceso (orden de retiro a Iris, días de historial de IP, recuperar contraseña).
  - **Configuración › Facturación y cobro** (`OperConfigCobro`): pestaña Reglas de cobro y libro (aprobación de asientos por otro usuario, tope de la pausa sin cobro) y tarjeta Adicionales con el tipo «IP pública».
  - **Libro** (`ContaLibro`): pestaña Por aprobar con los borradores, su detalle, Aprobar y registrar, y Rechazar con motivo.
  - **Direcciones IP** (`RedIps`): el selector de fecha busca quién tenía la IP (por su sesión o por su asignación), avisa que la consulta queda registrada y, fuera de la retención, remite a Horus; en IPs fijas y públicas, la columna «Por qué la tiene» (adicional cobrado, incluida en el plan o privada fija). El formulario del plan (`RedPlanForm`) tiene «Incluye IP pública».
  - **Emitir por periodo** (`OperFacturasPeriodo`): «Días de gracia antes del corte» para los periodos anteriores (decisión 21).
  - **Envíos programados** (`PendEnviosReportes`): lista con corridas (enviado, omitido y por qué, fallido), pausar y editar; pestaña Correos externos aprobados con aprobar y retirar.
  - **Inventario 0.14.0**: declarar no recuperado con los intentos y su verificación de Iris, decidir los anteriores y el progreso hacia el mínimo (`PendIntentosRecuperacion`); técnicos de Iris con sus vínculos y «Conciliar» (`PendVinculosTecnicos`).
  - **Inicio de sesión** (`OperLogin`, `OperLoginMovil`): recuperar (correo), enviado (misma respuesta exista o no), demasiadas solicitudes, nueva contraseña (cierra las sesiones), listo, enlace vencido y recuperación apagada.

## Menú lateral, Ajustes y perfil (aprobado por el PM el 26 nov 2026)

- Tableros `MenuLateral`, `AjustesEscritorio`, `AjustesMovil` y `PerfilDrawer` (página «Menú lateral, Ajustes y perfil» de `canvas.json`). Generador: `generadores/menu_ajustes.py` (`python3 menu_ajustes.py` escribe en `tableros/`).
- Imágenes ya dibujadas en `imagenes/menu-ajustes/`; en `antes/`, las capturas del panel real con las que se hizo el diagnóstico.
- Estados para `render.js`: `{"tema":"osc"}` en los cuatro; `MenuLateral` `{"modo":"expandido"}`; `AjustesEscritorio` `{"v":"buscar"}` y `{"v":"rol"}`; `AjustesMovil` `{"p":"buscar"}` y `{"p":"pagina"}`; `PerfilDrawer` `{"p":"mas"}` y `{"p":"una"}` (una sola empresa).
- Diagnóstico del corte, auditoría de Ajustes, justificación y lotes: `plan-menu-ajustes.md`. Respuestas del PM: «Respuestas del PM (26 nov 2026)» al final de `decisiones-pm.md`, que mandan sobre el plan donde difieren.
- Aprobado con un cambio: en la computadora, «Ajustes» abre una **página de tarjetas** por grupo con el buscador arriba (no la última pantalla usada, como dibuja `AjustesEscritorio`). Esa página no tiene tablero propio: sigue la lista agrupada de `AjustesMovil`, con una tarjeta por grupo desde 1024 px. Dentro de cada ajuste sí es `AjustesEscritorio`.
- Todo se llama «Ajustes»; las rutas siguen en `/configuracion/…`.
- Cambia respecto a lo aprobado el 21 nov: en los tableros `OperConfig*` la isla de la izquierda listaba secciones y sus pantallas iban en pestañas; ahora la isla lista las pantallas por grupo (`AjustesNavegacion`) y esas pestañas ya no existen. Quedan solo las que dividen una misma pantalla (las tres de «Corte, caídas y retiro»).
- Implementado en el panel (lotes 1 a 6 de `plan-menu-ajustes.md`): `configuracionSecciones.ts`, `AjustesNavegacion`, `ConfiguracionMarco`, `useMenuCuenta` y `CuentaDrawer`.

## Portal del cliente

- Tableros: `Portal` (teléfono: inicio, corte y entrar), `NuevoPortal` (escritorio) y los de la página «Portal del cliente» del artifact: `PortalFacturas` (Facturas y pagos con pestañas segmentadas y el corte con la acción fija abajo), `PortalSoporte` (tickets y solicitudes, reportar un problema, conversación) y `PortalContactos` («Mis contactos», un contacto con sus permisos, «Está a tu cargo»). Generador: `generadores/portal_tableros.py`.
- **Saldo una sola vez** por pantalla: en el banner. Ni los indicadores ni el botón de pagar lo repiten («Pagar en línea», no «Pagar Q …»).
- Escritorio: **el mismo menú isla del panel** (pedido del PM): compacto (76 px, de fábrica) o expandido (244 px), logo de 36 px y el botón ‹ › de 28 px sobre el borde derecho a la altura del logo, en el mismo lugar en los dos modos. Secciones: «Inicio, Facturas y pagos, Soporte, Mis puntos, Mi cuenta» (en el compacto, los nombres cortos) y el tema abajo; sin barra superior. Hoy es una réplica en el portal; pendiente extraerlo con el del panel a `packages/`. Teléfono: barra inferior (Inicio, Facturas, Soporte, Puntos, Cuenta) y la acción principal fija abajo en corte y formularios.
- «Facturas y pagos» es una tarjeta con dos pestañas segmentadas, Facturas y Pagar (`?seccion=facturas|pagar`).
- «Mi WiFi» del tablero `NuevoPortal` queda fuera hasta que exista la API (nombre de la red y cambio de clave); «Solicitar servicio» va como tarjeta del inicio, no en el menú.

## Decisiones de negocio que acompañan al diseño (contrato con Iris 0.9.0–0.12.0)

- **Prospecto:** vive en Iris; Argos lo registra con `telefonos[]`.
- **Instalación:** el técnico confirma titular, datos y plan; la foto del DPI es del cliente y se guarda en Argos; mayoría de edad por casilla.
- **Cliente que ya existe:** asignarle un servicio no pide código ni revisión, solo un aviso al titular (decisión 9).
- **Contactos:** por cliente y servicio, con permisos (todos de fábrica); también los que se crean desde Iris.
- **Promesas:** son por servicio.
- **Equipos:** el técnico nunca decide pérdidas ni cobros. Declarar no recuperado exige 2 intentos de técnicos distintos o un contacto registrado (de fábrica). Equipo dañado o en garantía no vuelve como «funciona».
- Lo que el diseño muestra se construye de verdad en el código (pedido del PM: «todo en código es posible»), sin pantallas con datos inventados.
- Decisiones del PM sobre estas pantallas: `decisiones-pm.md`.

## Contabilidad B5–B10 (aprobado 14 dic)

Propuesta del 14 dic 2026 (rama `lider/diseno-conta-b5b10`). Dónde vive cada pantalla:

- **Anular depósito (B5):** Finanzas › Bancos › Cajas y efectivo › «Custodia y depósitos». Filtro Vigentes · Anulados · Todos; «Anular depósito» en el menú ⋯ de la fila, con motivo (nivel 2). Ya en el banco, la opción sale apagada con el motivo. Teléfono: detalle con la acción fija abajo.
- **Devolver saldo a favor (B5):** botón «Devolver» junto al saldo a favor de la ficha del cliente (y en «Más»), panel lateral con monto, transferencia o cheque, cuenta, número, fecha y motivo, más una confirmación con resumen (nivel 1). La pestaña Pagos de la ficha muestra sus devoluciones; la lista de todas va en Facturación › Pagos › «Devoluciones de saldo» con vista rápida y «Anular devolución» (nivel 2).
- **Cartera a una fecha (B6):** control «Al día» en Finanzas › Cartera › Antigüedad (hoy, fin del mes pasado, fin del año pasado, otra fecha). Con un día pasado avisa que sale del libro y aparece la columna «Sin factura» con su «?».
- **Subcuentas (B7):** Libro contable › Plan de cuentas, con las del plan (candado) y las de la empresa. «Nueva subcuenta» en ventana (3 campos, código automático); desactivar con resumen y motivo opcional, solo con saldo cero; reactivar sin confirmar, con «Deshacer».
- **Anticipos a proveedores (B8):** pestaña «Anticipos» en Finanzas › Compras › Pagos a proveedores. «Pagar por adelantado» y «Aplicar a compras» en panel lateral; anular el anticipo y deshacer una aplicación, con motivo.
- **Constancias por recibir (B10):** pestaña «Por recibir» en Finanzas › Compras › Constancias de retención, con «Marcar recibida» (número y fecha). En Cobrar, con un cliente que retiene: «La trae ahora» o «La entrega después».

## Redes (aprobada 17 dic)

Propuesta del 16 dic 2026 (rama `lider/diseno-redes`, generador `generadores/redes_1216.py`, imágenes en `capturas/redes-1216/`). **Aprobada por el PM el 17 dic 2026 («apruebo como recomiendas»): es regla.** Detalle, preguntas, API (◆) y lo que cubre `agente/a4-redes-pool`: «Redes (aprobada 17 dic)» en `decisiones-pm.md`.

- **Ficha del router › Red e IPs** (`Redes1216RouterRed`, `Redes1216RouterRedMovil`): resumen de 4 cifras arriba (IPv4, redes llenas, IPv6, red de acceso); **un solo aviso de IPv6 agrupado** por lo que falta («Faltan 2 pools IPv6 para 15 planes: enlace /64 y delegación /56») con «Agregar bloque IPv6» y los planes desplegables, en lugar de un aviso por plan; secciones IPv4 · IPv6 · Red de acceso en la misma tarjeta; lista con barra de uso legible y estado con ícono y texto; vista rápida al lado con el mapa IP por IP; la explicación de IPv6 como ayuda corta y «?», no como bloque fijo. Estados: vacío, error, cargando, red agotada y solo lectura.
- **Agregar red** (`Redes1216AgregarRed`): panel lateral; la calculadora rellena gateway, primera y última IP sin pisar lo escrito; avisa en el campo si la red ya está o se cruza con otra (router y nombre, «Abrir», la siguiente libre); el 409 al guardar dice el motivo; editar con IPs fuera; «Agregar bloque IPv6» con sus 2 pools.
- **Red › Direcciones IP** (`Redes1216Direcciones`): redes agrupadas por router, filtros por estado, la misma vista rápida y «Agregar red» arriba.
- **Antes y después** (`Redes1216AntesDespues`): la captura del PM y la lista de cambios.
- Estados para `render.js`: `{"tema":"osc"}`, `{"notas":"no"}`; `Redes1216RouterRed` `{"s":"v4|v6|acc"}`, `{"av":"abierto"}`, `{"e":"ok|vacio|error|cargando|agotada"}`, `{"pm":"lectura"}`, `{"m":"menu"}`; `Redes1216AgregarRed` `{"m":"nueva|calc|mano|dup|trasl|err409|fuera|hecho|pool6"}`; `Redes1216RouterRedMovil` `{"p":"resumen|detalle|agregar|dup|v6|vacio|error|cargando"}`.

## Dashboard (aprobado 16 dic)

Respuestas del PM (16 dic 2026), textuales: «el dashboard mejorarlo ya que mando un grupo de totales hasta abajo y en 1 sola card horizontal (se ve mal, se puede mejorar y organizar)»; «el degradado se ve bien, sería de mantenerlo pero compactarlo»; «además los contadores se pueden mejorar, integrarlos»; «los contadores me refería también a los que estaban hasta abajo»; «La B, pero separada, además la salud del router abajo también junto a la salud del sistema, lo que sí veo mal es que no tengan el mismo alto algunas cards».

Se construye `Dashboard1216Final` y `Dashboard1216FinalMovil` (imágenes `final-*`), de arriba abajo:

1. Franja en degradado compacta (80 px; 52 px en el teléfono) con el saludo, la fecha y la empresa; sin Cobrar.
2. Cobro, Cartera, Clientes y servicios y Red en **tarjetas separadas del mismo alto**. Limitados, cortados y retirados dentro de «Clientes y servicios», cada uno abre su lista filtrada. Red solo como contador (cuántos en línea y la alerta); qué router falla y desde cuándo, abajo.
3. «Para hoy» y «Últimos pagos», del mismo alto.
4. Las dos gráficas de 12 meses, del mismo alto.
5. Al fondo, **Salud del sistema** y **Salud de los routers** (en línea, sin respuesta con desde cuándo, sin medir), del mismo alto.
6. Salen Accesos rápidos y Registro del sistema.
7. **Mismo alto en cada fila** (rejilla con `align-items: stretch` y pie de cada tarjeta abajo), en todos los estados y en oscuro; en el teléfono, una columna con 10 px entre tarjetas y el mismo relleno.

Preguntas: 1, 2, 5, 6, 7 y 8 con la recomendación; 3 resuelta (degradado compacto); 4 cambia (Salud se queda; Accesos rápidos y Registro se quitan); 9 la B, separada.

API que falta (◆): tendencia de Cartera (`cartera_vencida.mes_anterior`, `series[].vencido`, A3); conectados ahora (A2); servicios sin navegar por router caído (A1); conteo de servicios por estado con `servicios.ver` (A1/A3). Detalle en `decisiones-pm.md`.

### Historia de la propuesta

Pedido del PM: «el dashboard mejorarlo ya que mando un grupo de totales hasta abajo y en 1 sola card horizontal». La tarjeta es «Servicios por estado» (4 totales en una fila, al final de Inicio); no estaba en ningún tablero aprobado y quedó sola abajo cuando la PR #414 subió las gráficas. Detalle completo en `decisiones-pm.md`.

- **Arriba, 4 tarjetas por tema con tendencia:** Cobro, Cartera, Clientes y servicios (aquí van los 4 estados del servicio, como barra de partes y enlaces) y Red (routers en línea). Número grande, flecha contra el periodo anterior y línea de 12 meses; sin cajas dentro de la tarjeta. Barra de color a la izquierda cuando hay algo urgente.
- **«Para hoy»** (del Inicio compacto del 11 dic) con lo pendiente, rojo primero, y **Últimos pagos** al lado; las **gráficas de 12 meses** bajan a la tercera fila.
- **Bienvenida en degradado, compacta** (respuesta del PM, 16 dic): 80 px en lugar de 180 (52 px y una línea en el teléfono), con saludo, fecha y empresa, sin el botón Cobrar.
- **Salen de Inicio:** Accesos rápidos (están en el encabezado) y Salud y Registro del sistema (lo que falla entra en «Para hoy»).
- **Teléfono:** una columna con «Para hoy» arriba, las 4 tarjetas, una gráfica corta y los últimos pagos.
- **Estados:** cargando, error del resumen sin ningún total y con «Reintentar», falla de una sola tarjeta y empresa nueva. **Por rol:** cada tarjeta con su permiso; admin y dueño con las tarjetas arriba, los demás con «Para hoy» primero; el cajero sigue entrando a su caja.

Preguntas abiertas, con su recomendación:

1. ¿4 tarjetas por tema con tendencia en lugar de la franja de abajo? Recomiendo sí.
2. ¿Tarjetas primero para admin y dueño, y «Para hoy» primero en el teléfono y para los demás roles? Recomiendo sí.
3. Bienvenida en degradado: **resuelta** (PM, 16 dic: «el degradado se ve bien, sería de mantenerlo pero compactarlo»). Se queda compacta: 80 px, y 52 px en el teléfono.
4. ¿Quitar Accesos rápidos, Salud y Registro de Inicio? Recomiendo sí.
5. ¿Tarjeta nueva «Red»? Recomiendo sí para admin, soporte y lectura.
6. ¿Gráficas de 12 meses en la tercera fila? Recomiendo sí.
7. ¿Contabilidad y lectura ven los indicadores según su permiso? Recomiendo sí.
8. ¿«Últimos pagos» en lugar de «Lo último» (bitácora)? Recomiendo dejar «Últimos pagos».
9. Contadores integrados (PM: «además los contadores se pueden mejorar, integrarlos», también los de «Servicios por estado»): **A**, los 4 contadores dentro de la franja en degradado (120 px; en el teléfono, 2×2), con limitados, cortados y retirados como cápsulas que abren su lista, y el detalle en tarjetas bajas sin repetir el número; o **B**, franja de 80 px y los 4 contadores en una sola tarjeta con divisores. Recomiendo A. Tableros `Dashboard1216VarA`, `Dashboard1216VarB` (+`Movil`); imágenes `varA-*` y `varB-*`.

## Adjuntar comprobante al cobrar (aprobado 16 dic)

Propuesta del 16 dic 2026 (rama `lider/diseno-adjunto-cobro`); detalle, preguntas y API en `decisiones-pm.md`.

**Respuestas del PM (16 dic 2026), texto literal:** «opcional» · «en el pago, pero es cuando el pago es vía transferencias u depósitos, se puede agregar también después de haber hecho el pago» · «sí, la remesa también».

- **Cobrar** (`AdjCobro`, `AdjCobroMovil`): con Transferencia, Depósito (boleta y agente) y Remesa aparece «Comprobante (foto o PDF)» con «Opcional», debajo del número de boleta, referencia o código. Con Efectivo o Tarjeta no aparece. Arrastrar o elegir archivo (en el teléfono, «Tomar foto» y «Elegir archivo»); miniatura con Ver y Quitar; JPG, PNG, WebP o PDF hasta 5 MB, con el tipo decidido por el contenido. Mientras sube, «Cobrar» espera con el avance; si la subida falla, «Reintentar» o cobrar sin él.
- **Pago** (`AdjPago`, `AdjPagoMovil`): el clip en la lista de pagos y la sección Comprobante en la vista rápida y en `/pagos/:id`: ver (visor) y descargar con permiso, «Agregar comprobante» si no tiene (nivel 1, auditado), y con el pago anulado el archivo se queda y se puede ver.
- **No entra a Comprobantes** (`/comprobantes`): esa bandeja es para lo que manda el cliente; el cajero ya validó el pago.
- **Pendiente del PM:** reemplazar con motivo, reducir fotos grandes en el navegador, los dos permisos nuevos y (no dibujado) un ajuste para exigirlo.
- **Regla 14:** los archivos deben ir a un almacenamiento compartido; hoy `COMPROBANTES_DIR` es una carpeta local.

## Certificación opcional al cobrar (aprobado 16 dic)

Propuesta del 16 dic 2026 (rama `lider/diseno-certificacion-caja`), sobre el contrato `.claude/integration/contratos/certificacion-en-caja.md` (estado: «**aprobado por el PM el 16 dic 2026** con las 8 recomendaciones; tableros en `lider/diseno-certificacion-caja`»). Generador `generadores/certificacion_caja.py`, tableros `CertCaja*` en la página «Certificación opcional al cobrar: aprobado (16 dic)» de `canvas.json`, imágenes en `capturas/certificacion-caja/`. Detalle, 8 preguntas con su recomendación (incluida la del contador: hasta cuándo certificar para que el IVA cuente en su periodo) y la API que falta: «Certificación opcional al cobrar (aprobado 16 dic)» en `decisiones-pm.md`.

- **La caja** (`CertCajaAjuste`, `CertCajaModoFel`): «Certificación al cobrar» con Automática (de fábrica), El cajero elige (con cómo viene el interruptor) o Después. Con la empresa obligatoria solo queda Automática y se explica; pasar la empresa a obligatoria con cajas que no certifican siempre se rechaza listándolas. Con la FEL apagada el ajuste no aparece.
- **Cobrar** (`CertCajaCobrar`): el mismo Cobrar con el adjunto aprobado (`AdjCobro`). El comprobante se queda en Cobrar y depende del método; la factura electrónica depende de la empresa y la caja y se decide en la **confirmación del cobro** (cambio del PM del 16 dic, que reemplaza al del indicador de la caja: «me refería cuando cobrar y aparece el modal de confirmación, en ese paso podemos agregar ese interruptor»): debajo del resumen y de la miniatura del comprobante, el interruptor «Certificar factura (FEL)» solo con empresa opcional, caja «El cajero elige» y el permiso `pagos.elegir_certificacion`; apagado, motivo opcional y «Confirmar cobro sin certificar»; si no, «La factura se certifica al cobrar» o «… después»; con la FEL apagada, nada. En el teléfono, una hoja que sube desde abajo. El indicador de la caja es solo caja, cajero y turno, sin desborde.
- **Recibo y pago** (`CertCajaRecibo`, `CertCajaPago`): «Certificar ahora» (permiso `fel.certificar`) con certificando, certificada, rechazada por la SAT con «Reintentar», en cola y sin permiso; en la ficha del pago, junto al comprobante adjunto.
- **Fiscal › Por certificar** (`CertCajaPendientes`) y **cierre de caja** (`CertCajaCierre`): antigüedad, por caja y por cajero, certificar en lote y el cuadre con 2.1.11 (solo aquí aparece el número de cuenta); el cierre muestra certificadas y sin certificar con su total y no se detiene.

## Asignar cuentas de ingreso (aprobado 16 dic)

Propuesta del 16 dic 2026 (rama `lider/diseno-asignar-cuentas`), solo diseño. Detalle completo, diagnóstico de `main` y preguntas: misma sección en `decisiones-pm.md`.

- **Dónde:** Ajustes › Facturación y cobro › «Cuentas de ingreso» (`/configuracion/cuentas-ingreso`), por empresa. Pestañas La de siempre · Planes · Conceptos de cargo · Adicionales, con buscador y filtro; lo fijo del sistema (mora, caja sin factura 4.3.01, descuentos, lealtad) con candado.
- **Cambiar:** ventana corta con «Usar la de siempre» u «Otra cuenta» y un selector con buscador; si no existe, «Crear una subcuenta en 4.1» en la misma ventana. Se guarda sin confirmar, con «Deshacer». Varios planes a la vez con la isla.
- **Formularios:** «Cuenta de ingreso» con «Usar la de siempre» marcado de fábrica en el plan (una por componente en un combo), el concepto de cargo y el adicional.
- **Lo ya facturado no cambia** (libro inmutable): la cuenta se fija en cada línea al emitir. La pantalla lo dice.
- **Permiso propuesto:** `libro.asignar_cuentas` (admin y contabilidad); con `libro.ver`, solo lectura.
- **API que necesitaría** (no construida): `GET /libro/cuentas-ingreso`; `POST /libro/cuentas-ingreso/defecto/:clave` `{ cuenta_id, version }`; `POST /libro/cuentas-ingreso/asignar` `{ ambito, referencias[], cuenta_id | null, versiones }`; `cuenta_ingreso` en los `POST/PUT` de planes, conceptos y adicionales; `GET /libro/cuentas?tipo=ingreso&asignable=true&q=`; tabla `billing.cuentas_ingreso` (empresa, ámbito, referencia, componente, cuenta, version); 422 `cuenta_no_permitida`, `cuenta_inactiva`, `cuenta_de_otra_empresa`; 409 `conflicto_version` y, al desactivar una subcuenta asignada, `cuenta_asignada`; evento `libro.cuentas_ingreso_cambiadas`; `cuentaIngresoDeLinea` resuelve propia → la de siempre de la empresa → la de fábrica.

## Servicios del cliente (aprobada 17 dic)

**Aprobada con las 11 recomendaciones (17 dic 2026):** el PM pidió seguir las recomendaciones de lo pendiente («sigue las recomendaciones… asume y recomienda»). Si el PM cambia alguna respuesta, se ajusta aquí y en el panel.

Propuesta del 17 dic 2026 (rama `lider/diseno-servicios-cliente`), solo diseño. Pedido del PM: «el diseño de la vista de clientes en servicios el boton esta demasiado escondido, ademas que no existe opcion para servicios adicionales( como iptv, cable, y otros)», y que sirva también para trabajar con Nodo (`contratos/nodo-iptv.md` 0.4.4). Detalle, 11 preguntas con su recomendación y la API que falta: misma sección en `decisiones-pm.md`.

- **Pestaña Servicios** (`ServCliente`, `ServClienteMovil`): «Agregar servicio» como botón principal debajo de las pestañas, siempre visible (en el teléfono, fijo abajo con «Cobrar»). Cada servicio en una fila con tipo (ícono + texto + color), servicio, plan y precio, adicionales con «+ Adicional», estado y menú `⋯` con «Agregar adicional». Vacío, error, cargando y solo lectura.
- **IPTV y Nodo** (`ServClienteIptv`, `ServClienteIptvMovil`): en la vista rápida, la conexión con Nodo según la cola de A6 (enviado, enviando con reintentos, rechazado o no respondió con «Reintentar», apagado, sin configurar, ligado desde Nodo); usuario y contraseña de TV («Ver» auditado, «Restablecer», «Contraseña puesta en Nodo»); decodificadores y apps que reporta Nodo.
- **Nuevo servicio** (`ServAlta`, `ServAltaMovil`): primero el tipo, luego el plan filtrado por tipo; cable sin router ni IP; mixto con lo que incluye y el precio de cada parte.
- **Nuevo IPTV** (`ServAltaIptv`, `ServAltaIptvMovil`): solo planes que ya están en Nodo (los demás apagados con su motivo), usuario y contraseña de TV escritos o «Generar», usuario ocupado y formato en el campo, Nodo apagado o sin configurar, y creado con el envío a Nodo hecho o pendiente.
- **Error de hoy:** con varias empresas, un cliente sin servicios ve la pestaña en blanco (sin vacío ni botón).

## Búsqueda avanzada (aprobado 16 dic)

Pedido del PM (16 dic): búsqueda por dirección y número de factura, y búsqueda avanzada de clientes «entre otros». Rama `lider/diseno-busqueda`, generador `generadores/busqueda_1216.py` (`python3 busqueda_1216.py`), página «Búsqueda avanzada 16 dic (aprobado)» de `canvas.json`, imágenes en `capturas/busqueda-1216/`. Detalle, permisos, API que falta (◆) y las 8 preguntas: «Búsqueda avanzada (aprobado 16 dic)» en `decisiones-pm.md`.

- **Caja de Clientes:** además de nombre, NIT, teléfono, correo, PPPoE e IP, encuentra por dirección (cliente y servicios, sin tildes) y por número de factura o recibo (interno, DTE en cualquier forma, UUID, recibo, Mikrowisp); cada fila dice por qué coincidió y la factura exacta sale arriba con «Abrir factura» (`Busqueda1216Simple`).
- **Búsqueda avanzada:** panel lateral con criterios combinables (Y) por secciones y «Ver N clientes» (`Busqueda1216Avanzada`); resultado con chips, contador, Limpiar, Guardar, Compartir y Exportar, y sus estados (`Busqueda1216Resultados`).
- **Ctrl K** salta a fichas de clientes, servicios, facturas, pagos y secciones, con «Ver todos en la lista» (`Busqueda1216CtrlK`). Ctrl K = una ficha; avanzada = una lista.
- **Mismo componente** en Facturas (`Busqueda1216Facturas`), Pagos y Servicios (`Busqueda1216Alcance`); teléfono con «Filtros (n)» a pantalla completa (`Busqueda1216Movil`, `Busqueda1216FacturasMovil`). Antes: `Busqueda1216Antes`.

## Pagos (aprobado 16 dic)

Pedido del PM (16 dic): «en la vista de pagos no tiene menú contextual, no tiene ficha, hay acciones que se pueden resolver en modales». Rama `lider/diseno-pagos`, generador `generadores/pagos_1216.py`, tableros `Pagos1216*` en la página «Pagos (propuesta 16 dic)» de `canvas.json`, imágenes en `capturas/pagos-1216/`. Detalle, permisos por opción, API que falta (◆) y 8 preguntas con su recomendación: «Pagos (aprobado 16 dic)» en `decisiones-pm.md`.

- **Lista** (`Pagos1216Lista`): patrón de listas aprobado; columnas fecha, cliente, monto, método, caja o cajero, estado, comprobante y SAT; menú «⋯» por fila con las frecuentes primero y Mover y Anular al final en rojo, filtrado por permisos.
- **Ficha** (`Pagos1216Vista`, `Pagos1216Ficha`): vista rápida al lado de la lista para lo de todos los días y página propia con franja, contadores, una acción principal y pestañas Resumen, Contabilidad e Historial.
- **Acciones** (`Pagos1216Acciones`): ventanas con su nivel de confirmación (anular con motivo, reimprimir, adjuntar, reemplazar, certificar, cerrar diferencia), mover en panel lateral y el 409 con su motivo.
- **Teléfono**: `*Movil` de la lista, la ficha y las acciones (hojas desde abajo; mover a pantalla completa).

## Abrir y cerrar caja (aprobado 16 dic)

Pedido del PM: «la vista de abrir caja no tiene coherencia con la vista de cerrar caja». Detalle completo, las 16 incoherencias, la API que falta (◆) y las preguntas en `decisiones-pm.md` (sección del mismo nombre). Generador `generadores/caja_turno_1216.py`, página «Abrir y cerrar caja (aprobado 16 dic)» de `canvas.json`, imágenes en `capturas/caja-turno-1216/`.

- **Antes** (`CajaTurno1216Antes`, `CajaTurno1216AntesMovil`, `CajaTurno1216Diferencias`): las dos ventanas de hoy lado a lado, armadas desde el código, y la tabla hoy contra la propuesta.
- **El par** (`CajaTurno1216Par`): abrir y cerrar comparten cuatro piezas: encabezado (caja, cajero, fecha, pasos), el mismo conteo por billete y moneda, la misma tarjeta «Efectivo en caja» (Debe haber · Contado · Cuadra/Falta/Sobra) y el mismo pie con la acción en índigo y el monto.
- **Abrir** (`CajaTurno1216Abrir`, `+Movil`): «Debe haber» = lo que dejó el turno anterior o el fondo fijo; diferencia con motivo; resultado «Caja abierta» con las tres cifras; cargando, error, ya abierta (409), sin permiso.
- **Cerrar** (`CajaTurno1216Cerrar`, `+Movil`): el cierre aprobado (Contar · Revisar · Entregar) con las mismas piezas y la ventana sin encogerse en el paso 3.
- Estados para `render.js`: `Abrir` `{"e":"cuadra|falta|sobra|primero|elegir|cargando|error|conflicto|permiso|abriendo|hecho|hechodif"}`; `Cerrar` `{"p":"contar|revisar|entregar|hecho|cargando|error|conflicto","d":"cuadra|falta"}`; móviles `{"e":…}`; `AntesMovil` `{"v":"abrir|cerrar"}`; en todos `{"tema":"osc"}` y `{"notas":"no"}`.

## Configuración de TV (aprobada 18 dic)

**Aprobada con las 12 recomendaciones (18 dic 2026):** el PM pidió seguir las recomendaciones de lo pendiente («sigue las recomendaciones… asume y recomienda»). Si el PM cambia alguna respuesta, se ajusta aquí y en el panel.

Propuesta del 18 dic 2026 (rama `lider/diseno-tv-config`). Son las pantallas de configuración de la TV que aún no tenían tablero, con la API ya hecha en sus ramas (todavía no en `main`): el pedido **N-A7** del contrato `contratos/nodo-iptv.md` (rama `agente/a6-nodo-conciliar`: conector, envíos, conciliación y tokens de Nodo; credenciales de TV y planes con IPTV de A1) y el **CATV por modelo de ONU** en el ACS (rama `agente/a6-catv-corte`, `/integraciones/acs/modelos-catv`). Generador `generadores/tv_config_1218.py`; página «Configuración de TV (propuesta 18 dic, pendiente de aprobar)» de `canvas.json`; imágenes en `capturas/tv-config-1218/despues/` (1280 y 390, claro y oscuro; son pantallas nuevas, no hay «antes»). Sistema visual de `auditoria-2026-11-30.md`.

### Qué incluye

| Tablero | Qué muestra | Estados |
| --- | --- | --- |
| `TvNodo` | Ajustes › Integraciones › **Nodo (IPTV)**, subpágina con «‹ Atrás» como Iris. Franja con el estado (Conectado, Encendido sin probar, La prueba falló, Apagado, Sin configurar), el interruptor y «Probar conexión». Pestañas: **Conexión** (URL, token y secreto de salida enmascarados con «Cambiar», secreto de entrada con «Regenerar» que se ve una sola vez con «Copiar», última prueba, empresas que comparten el Nodo con «y 1 más que no ves», lo que hay en cola); **Envíos** (Por revisar, En cola, Todos; «Reintentar» en rechazados y en los que Nodo no respondió; descartados sin botón porque los corrige la conciliación); **Conciliación** (corridas con su resultado, contadores de la elegida, ejemplos con sus diferencias, «Conciliar ahora» con avance en la isla, 409 si ya corre una, apagada si Nodo está apagado); **Acceso de Nodo** (tokens del usuario «Nodo»: generar, ver una sola vez, revocar); **Entrega de la clave** (ajuste por empresa `iptv.entrega_credenciales`: en persona, por Iris o por Argos) | `{"t":"conexion\|envios\|conciliacion\|acceso\|entrega"}`, `{"c":"operativo\|sinprobar\|falla\|apagado\|sinconf"}`, `{"m":"no\|regenerar\|secreto\|apagar\|probado\|conflicto\|reintentado\|conciliando\|encurso\|generar\|token\|revocar\|guardado"}`, `{"e":"ok\|vacio\|error\|cargando"}`, `{"pm":"lectura"}` |
| `TvNodoMovil` | Lo mismo en el teléfono, por pantallas, con la acción principal fija abajo | `{"p":"conexion\|secreto\|envios\|conciliacion\|corrida\|acceso\|token\|entrega\|error\|cargando\|lectura\|sinconf"}` |
| `TvNodoPlan` | El **formulario del plan con IPTV** (el de Red › Planes, `RedPlanForm`) con la sección «Televisión»: pantallas a la vez, equipos máximos («Lo de Nodo (pantallas + 2)» u «Otro número», 422 si es menor que las pantallas), grupos de canales del catálogo de Nodo (cargando, error con «Reintentar», vacío, grupo que ya no existe en Nodo) y, en «Así queda», **En Nodo** con su estado (al día, enviando, rechazado, no respondió, nunca enviado, Nodo apagado o sin configurar) y «Reintentar» o «Enviar a Nodo» | `{"s":"enviado\|pendiente\|rechazado\|fallido\|nunca\|apagado\|sinconf"}`, `{"g":"ok\|borrado\|cargando\|error\|vacio"}`, `{"v":"ok\|e422\|guardado"}`, `{"pm":"lectura"}` |
| `TvNodoPlanMovil` | El plan en el teléfono: pantallas, equipos, grupos a pantalla completa y En Nodo | `{"p":"tv\|grupos\|sinc\|error"}` |
| `TvNodoFicha` | **Solo lo que cambia** en la vista rápida del servicio IPTV: el bloque de usuario y contraseña de TV («Ver contraseña» auditado, «Restablecer», «Contraseña puesta en Nodo») y los decodificadores ya están en `ServClienteIptv` / `ServClienteIptvMovil` («Servicios del cliente», aprobada el 17 dic) y no se repiten. Aquí: primer ingreso, cómo se entrega la clave según el ajuste de la empresa y «Restablecer» con «Que la genere Argos» o «Escribirla» (la API acepta las dos) y su error de formato | `{"r":"generar\|escribir\|e422\|ninguno\|iris\|argos\|hecho"}` |
| `TvNodoFichaMovil` | Restablecer en el teléfono | `{"r":"generar\|escribir\|hecho"}` |
| `TvCatvModelos` | Ajustes › Integraciones › ACS (GenieACS) › **Cable por modelo**: ayuda corta («la ruta es el interruptor del cable dentro de la ONU; cambia según el fabricante; Argos nunca inventa una»), lista con modelo, ruta TR-069, valores de encendido y apagado, tipo, nota y última prueba; agregar y editar en panel lateral (con `version`), 422 en la ruta o en el valor de apagado, 409 por otra persona y 409 por modelo repetido; «Probar» con lo que guarda el ACS o en vivo con un servicio (no cambia nada en el equipo) y su resultado, 422 `equipo_sin_acs` y 409 `acs_no_operativo`; quitar con confirmación; aviso si el ACS no está operativo | `{"m":"no\|nuevo\|editar\|e422\|e409\|repetido\|probar\|prueba_ok\|prueba_err\|prueba_acs\|quitar\|guardado"}`, `{"a":"operativo\|apagado"}`, `{"e":"ok\|vacio\|error\|cargando"}`, `{"pm":"lectura"}` |
| `TvCatvModelosMovil` | Lo mismo en el teléfono | `{"p":"lista\|form\|e422\|probar\|resultado\|vacio\|error\|cargando\|lectura"}` |

Todos aceptan `{"tema":"osc"}` y `{"notas":"no"}`. En la computadora, las cajas oscuras cambian de estado y la caja índigo trae las preguntas.

### Preguntas para el PM (cada una con su recomendación)

1. **¿Dónde se elige cómo recibe el cliente su clave de TV?** Es un ajuste de cada empresa: en persona, la manda Iris o la manda Argos. Recomiendo ponerlo como pestaña «Entrega de la clave» en la pantalla de Nodo, que es donde se piensa en la TV, y que en Ajustes › Empresas se vea sin poder cambiarlo, con un enlace aquí.
2. **¿«Conciliar ahora» pide confirmación?** Solo vuelve a mandar a Nodo lo que no coincide; no corta ni borra a nadie. Recomiendo que no pida confirmación: la barra de abajo muestra el avance y se puede seguir trabajando.
3. **Regenerar el secreto de entrada.** Mientras el equipo de Nodo no pegue el nuevo, Nodo no puede avisarle nada a Argos. Recomiendo pedir confirmación con el botón rojo y mostrar el secreto nuevo una sola vez, con «Copiar».
4. **Revocar el token de Nodo.** La regla de la casa pide un motivo al revocar, pero hoy la API no lo guarda. Recomiendo pedir el motivo y que la API lo guarde (◆); mientras tanto, solo la confirmación.
5. **Abonados que solo están en Nodo** (los que Nodo factura o regala). Recomiendo mostrarlos en la conciliación como «Solo en Nodo», sin botón: Argos no los toca y los decide el equipo de Nodo.
6. **Equipos máximos del plan.** Si no se dice nada, Nodo deja pantallas + 2. Recomiendo dejar «Lo de Nodo» marcado de fábrica y usar «Otro número» solo para planes especiales.
7. **Un plan que todavía no llegó a Nodo** no se puede asignar a ningún cliente. Recomiendo avisarlo también en la lista de planes («Aún no está en Nodo» con «Enviar a Nodo»), no solo dentro del plan.
8. **Restablecer la contraseña de TV: ¿la inventa Argos o se escribe?** Recomiendo que Argos la genere de fábrica y que se pueda escribir una a mano cuando el cliente pide una que recuerde.
9. **¿Dónde va «Cable por modelo»?** La lista no cabe en el panel del ACS. Recomiendo una página propia con «‹ Atrás», y en el ACS una fila «Cable por modelo · 4 modelos · 1 falló» que la abre.
10. **¿Traer rutas de ejemplo por fabricante?** Ahorraría tiempo, pero una ruta equivocada simplemente no corta el cable. Recomiendo no traerlas: se cargan probándolas en una ONU real, y el manual explica dónde buscarlas.
11. **Quitar la ruta de un modelo.** Los cortes de cable de esas ONU dejan de hacerse solos y pasan a Iris como orden de campo. Recomiendo pedir confirmación con botón rojo y decir cuántos servicios de cable lo usan.
12. **Modelos que el ACS tiene y aún no tienen ruta.** Recomiendo mostrar arriba «3 modelos del ACS sin ruta» para cargarlos con un clic (◆).

### API que falta (◆)

| ◆ | Qué falta | Dónde se ve | Dueño |
| --- | --- | --- | --- |
| 1 | Ajuste por empresa `iptv.entrega_credenciales` (`ninguno` \| `iris` \| `argos`): `GET/PUT` con `version` (409), permiso propio, auditoría y evento de configuración; y el envío por notify del aviso «Datos de tu TV» (WhatsApp o correo) cuando vale `argos`. Hoy no existe en ninguna rama (N-A6) | `TvNodo` › Entrega de la clave; `TvNodoFicha` («Se entrega») | A1 (ajuste) y A6 / notify (envío) |
| 2 | `EnvioNodo` y los `ejemplos[]` de `ConciliacionNodo` traen solo `servicio_id` / `plan_id`: faltan el código y nombre del servicio, el nombre del cliente y el nombre del plan, para no leer cada servicio aparte | `TvNodo` › Envíos y Conciliación | A6 |
| 3 | `GET /integraciones/nodo/envios` acepta un solo `estado`: «Por revisar» necesita `estado=rechazado,fallido` en una consulta | `TvNodo` › Envíos | A6 |
| 4 | `POST /integraciones/nodo/tokens/:id/revocar` sin `motivo` (la regla de confirmación de nivel 2 lo pide) | `TvNodo` › Acceso de Nodo | A1 |
| 5 | Corrida `en_curso` sin el total a revisar: la barra de avance necesita `total` (o `lotes_total`) | `TvNodo` › Conciliación (isla) | A6 |
| 6 | Catálogo de grupos (`GrupoCanalesNodo`) con la cantidad de canales de cada grupo, si Nodo la da | `TvNodoPlan` | A6 (y Nodo) |
| 7 | CATV: probar una ruta **antes de guardarla** (`POST /integraciones/acs/modelos-catv/probar` con modelo, ruta, valores y tipo en el cuerpo); hoy solo se prueba una guardada (`…/:id/probar`) | `TvCatvModelos` (agregar) | A6 |
| 8 | CATV: cuántos servicios de cable usan cada modelo y buscar servicios por modelo de ONU para «Probar en vivo» (`GET /servicios?modelo_onu=&tipo_servicio=cable`) | `TvCatvModelos` (lista, probar, quitar) | A6 (con A1) |
| 9 | CATV: modelos que el ACS conoce y aún no tienen ruta (`GET /integraciones/acs/modelos-vistos`) | `TvCatvModelos` (pregunta 12) | A6 |
