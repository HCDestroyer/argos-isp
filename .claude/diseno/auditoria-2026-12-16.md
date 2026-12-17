# Auditoría de pantallas del panel (16 dic 2026)

Pedida por el PM el 16 dic 2026: «algunas pantallas aún no están centradas, formularios largos o mal pensados, vistas inconclusas o que no se entienden bien como el de generar facturas». Ampliada el mismo día con tres pedidos del PM: la carga y la paginación de las listas, los mensajes según su gravedad y el estilo de los avisos de la esquina (decisión del PM con su ajuste, ver `decisiones-pm.md`). **Propuesta, pendiente de aprobación del PM**, salvo el estilo de los avisos, que el PM ya decidió.

- Alcance: `apps/web` en `main` (`98bdd69d`), con fixtures (`NUXT_PUBLIC_USE_FIXTURES=true`), rol `admin`, tema claro, 1280 × 860 y 390 × 844. Revisado contra `auditoria-2026-11-30.md` (fuente de verdad del sistema visual), `README.md`, `decisiones-pm.md` y los tableros aprobados de cada pantalla.
- Pantallas revisadas: **176** (los 169 archivos de `apps/web/app/pages` menos `sso/entrar` y `restablecer-contrasena`, más los 11 reportes de `reportes/[reporte]`), en las dos medidas: **352 capturas**, más 60 de interacciones (generar facturas, carga lenta, empresa requerida). Las que piden id usan los de los fixtures (cliente 1 y 29, servicio 1 y 29, factura 9601, pago 9101…).
- Tableros: página «Auditoría de pantallas 16 dic (por aprobar)» de `tableros/canvas.json`, generador `generadores/auditoria_1216.py` (14 tableros). Imágenes en `capturas/auditoria-1216/` (`antes/` = panel de hoy, `despues/` = propuesta).
- Preguntas para el PM y API que falta: «Auditoría de pantallas (16 dic, pendiente de aprobar)» en `decisiones-pm.md`.

## Resumen: los 10 problemas más graves

1. **«Generar las del mes» no hace lo que dice.** El sistema ya emite solo cada hora (`billing.generar`), así que el botón casi siempre da «0 facturas emitidas»; la ventana dice algo falso («lo mismo que hace el cron el día 1»), no dice cuántas ni cuánto, y el resultado pone un ✓ verde a «0 emitidas · 3 detenidas» sin decir qué hacer (en el teléfono ni se lee).
2. **Las listas no muestran que están cargando.** Al cambiar de pestaña quedan los datos viejos con una línea de 2 px (Facturas › Pendientes enseña «Todas»), o sale el vacío de verdad mientras carga («Ningún cliente coincide», «No hay usuarios activos», «Todavía no hay routers» con «Redes casi llenas 0»). Con la red lenta, la primera carga deja la pantalla entera en blanco.
3. **Mensajes sin motivo o técnicos.** 12 avisos muestran solo el título del problema («Conflicto», «Error inesperado») y 51 caen a él cuando la API no manda `detail`; «Empresa requerida · Elige la empresa activa (X-Empresa-Id)» con un «Reintentar» que no arregla nada; «Código: empresa_requerida · 422».
4. **Pantallas por empresa vacías con «Todas».** 11 pantallas (FEL, Cajas y efectivo, Reglas de cobro, Ajustes de reportes, Inventario, Portal de corte, Portal del cliente, SmartOLT ×3, Libros legales, Periodos y cierres) se quedan casi en blanco, con 5 estilos de aviso distintos (azul, ámbar en «usted», rojo con «Reintentar», vacío con código y nada).
5. **Emitir facturas por periodo no es el tablero aprobado.** Lista sola pegada a la izquierda, párrafo de 4 líneas, título encima de las migas, sin «Así queda», sin total ni botón con el monto; el servicio sin instalar solo dice que no se puede.
6. **Datos crudos a la vista.** «Factura manual · true» en Facturas (`cargo_unico` es booleano), «14/10/2026 · falso» en Conciliación de la pasarela y «falso · Pruebas» en DTE, «Cliente #15», «Usuario #1», «Servicio 12», «4.1.03Otros ingresos» (sin espacio), sha256, «Regex /^CREDITO TRANSF/», «puente 1.1.10.01», «code_challenge».
7. **Vistas rotas o sin salida.** «Mover el pago #9101» dice «No existe la factura» (el pago existe); «Borrador de compra» dice «No encontrado» con «Reintentar»; Lealtad «Cómo se ganan puntos» y Plan «Así lo recibe el router» quedan en un recuadro gris vacío sin explicación.
8. **Teléfono.** Tablas cortadas a la derecha (Clientes pierde «Cobrar», Campos personalizados pierde «Desactivar», Bitácora corta el texto), indicadores truncados en Cajas («Cajas abie…», «Cobrado h…»), filtros que ocupan la primera pantalla (Bitácora, Facturas), la acción fija tapa la paginación (Adicionales, Reporte de conciliación) y el resultado de generar facturas se corta.
9. **Formularios mal pensados.** Registrar compra en 3 columnas sin secciones con «Mes del IVA» nativo («-------») y «UUID»; Agregar instancia de SmartOLT con 3 columnas apretadas; Nueva promoción con fecha nativa en inglés («mm/dd/yyyy, --:-- --»), 16 campos de fecha nativos en total; Apariencia con «Choose File · No file chosen»; plantillas de documento editando HTML.
10. **Encabezados y anchos distintos.** Sin migas ni «?» (Reglas de conciliación, Reporte de conciliación, Liquidación, Conteo); título encima de las migas (Emitir por periodo); contenido angosto pegado a la izquierda (Editar cliente a 570 px, Fondos en tránsito, Mover pago, Planes con 376 px libres) o angosto centrado (Traslado, Nuevo traslado, Mi bodega, Mi cuenta); «Compras y gastos» como título en las 6 pestañas con los botones de compras también en Activos fijos y Diferidos.

## Tabla por pantalla (ordenada por gravedad)

| Ruta | Problema | Gravedad | Propuesta |
| --- | --- | --- | --- |
| `/facturas` › «Generar las del mes» | El cron ya emite cada hora; el botón casi siempre emite 0, la ventana dice «lo mismo que hace el cron el día 1» (falso) y no da números | alta | «Facturación del mes» (tablero `Aud1216Facturacion`): lo emitido, lo que falta con su motivo y «Emitir ahora» con vista previa |
| `/facturas` (resultado de generar) | «Listo · 0 facturas emitidas · 25 ya existían · 3 detenidas por el bloqueo del libro» con ✓ verde, sin qué hacer; «Ver facturas» lleva a la misma lista sin filtro; en 390 se corta en «25 ya…» | alta | Resultado con KPIs y «Qué hacer ahora» por motivo (`Aud1216Facturacion` estado `res`) |
| Todas las listas (65 con `usePaginacionCursor`) | Al cambiar pestaña o filtro quedan los datos viejos sin atenuar; solo una línea de 2 px de `UTable` lo indica | alta | Barra visible, datos atenuados y «Actualizando…» (`Aud1216Listas`) |
| `/clientes`, `/usuarios`, `/routers`, `/servicios`, `/bitacora` | Mientras carga muestra el vacío de verdad («Ningún cliente coincide», «No hay usuarios activos», «Todavía no hay routers», «Sin cambios registrados») y KPIs en 0 («Redes casi llenas 0») | alta | Esqueleto mientras carga; el vacío solo con la respuesta en la mano |
| Todo el panel (red lenta) | La primera carga deja la pantalla en blanco, sin menú ni esqueleto | alta | Marco del panel al instante y esqueletos en el contenido |
| `usePaginacionCursor` (todas las listas) | Un error al pedir otra página borra lo que se veía (`filas.value = []`) | alta | Conservar lo mostrado y alerta con «Reintentar» abajo (`Aud1216Listas` estado `errorpag`) |
| 12 avisos con `title: problema.title`; 51 con `detail ?? title` | «Conflicto» o «Error inesperado» sin motivo | alta | Patrón de mensajes por gravedad y traducción de `problem+json` (`Aud1216Mensajes`) |
| `/configuracion/integraciones/smartolt/1`, `/editar`, `/traer`, `/configuracion/portal-corte`, `/configuracion/portal-cliente` | «Empresa requerida · Elige la empresa activa (X-Empresa-Id)» en rojo con «Reintentar» | alta | Lista de empresas con su estado y «Abrir» (`Aud1216ElegirEmpresa`) |
| `/configuracion/fel`, `/cajas`, `/reglas-cobro`, `/reportes`, `/inventario`, `/libros`, `/libro/cierres`, `/anuncios` | Con «Todas», pantalla casi vacía con un aviso (azul, ámbar o en «usted») | alta | El mismo patrón de elegir empresa |
| `/configuracion/plantillas-whatsapp` (390) | «Código: empresa_requerida · 422» a la vista | alta | Sin código; el patrón de elegir empresa |
| `/servicios/:id/facturas-periodo` | Distinta del tablero aprobado `OperFacturasPeriodo`: lista sola a la izquierda, párrafo largo, sin «Así queda» ni total ni monto en el botón | alta | Volver al tablero (`Aud1216EmitirPeriodo`) |
| `/servicios/:id/facturas-periodo` (sin instalar) | Solo «No se pueden emitir facturas de periodos» | media | Explicar y ofrecer «Activar instalación» y «Ver la orden en Iris» |
| `/facturas` | «Factura manual · true» en el concepto (el booleano `cargo_unico` se imprime) | alta | Mostrar el concepto de la primera línea |
| `/pagos/9101/mover` | «No encontrado · No existe la factura» con un pago que existe | alta | Revisar la carga (busca una factura en vez del pago) y mostrar el pago |
| `/cobros/pasarela`, `/dte/:id` | «falso» (clave interna del proveedor de pruebas) como nombre | media | Nombre del proveedor; «Pruebas» como etiqueta |
| `/pagos`, `/pagos/:id` | «Cliente #15», «Registrado por Usuario #1» en lugar de nombres | media | Nombre del cliente y del usuario (como en Facturas) |
| `/facturas` (vista rápida) | «Servicio 12» (id) y el monto partido en dos líneas («Q / 3,360.00») | media | Código del servicio (`S-000012 · Casa`) y monto en una línea |
| `/facturas` | «Correr corte» al lado de los botones de facturas | media | Al menú «⋯» con su confirmación |
| `/facturas` | Pestañas cortadas («Anuladas 0» fuera) y el menú «⋯» de la fila cortado a la derecha con la vista rápida | media | Pestañas con desplazamiento y columna de acciones fija |
| `/configuracion/plantillas-conceptos` | «4.1.03Otros ingresos» sin espacio | baja | «4.1.03 · Otros ingresos», o solo el nombre |
| `/libro/integridad`, `/cobros/liquidaciones/:id`, `/bonificaciones/:id`, `/configuracion/respaldos` | Huellas sha256, claves UUID, «Cifrado con age» | media | «Detalle técnico» plegado |
| `/bancos/reglas` | «Regex /^CREDITO TRANSF/» y cuenta «5.3.07» a la vista; sin migas ni «?» | media | «Empieza con «CREDITO TRANSF»» y el nombre de la cuenta; encabezado estándar |
| `/cobros/por-liquidar` | «puente 1.1.10.01», hashes de referencia «falsa_ce79…»; tabla con caja dentro de tarjeta | media | Nombre de la cuenta; referencia corta; un nivel de tarjeta |
| `/integraciones/iris/autorizar` | «faltan datos (iris, state, code_challenge, code_challenge_method)» | media | «El enlace está incompleto: vuelve a pulsar «Conectar con Argos» en Iris» |
| `/configuracion/integraciones/horus`, `/iris` | «Nada del cobro, el corte o el AAA espera a Horus», «Contrato 0.8.0 · Argos desarrollo» | baja | Texto simple; la versión en «Detalle técnico» |
| `/bitacora` | Códigos de acción (`comprobantes.reconexion_temporal`), «req-fixture-04», «wa:conv-7731» a la vista; en 390 el texto se corta | media | El texto legible arriba y el código en el detalle; filas que saltan de línea |
| `/compras/nueva` | 3 columnas sin secciones, «Mes del IVA» nativo («-------»), «UUID…», la línea en caja dentro de caja, el total y el botón al final | alta | Tres secciones, XML primero y «Así queda» (`Aud1216RegistrarCompra`) |
| `/configuracion/integraciones/smartolt/nueva` | 3 columnas apretadas, etiquetas partidas, «Subdominio» cortado | media | Secciones numeradas a una columna con la ayuda a la derecha |
| `/planes/promociones/nueva`, `/compras/nueva`, `/red/ips`, `/routers/migracion` y 12 modales | Fechas nativas del navegador en inglés («mm/dd/yyyy, --:-- --», «-------») | media | `UInputDate` / selector de mes en español |
| `/configuracion/apariencia` | «Choose File · No file chosen» (input de archivo nativo) | media | `UFileUpload` con texto en español |
| `/configuracion/plantillas-documentos/:id` | Se edita el HTML de la plantilla con variables `{{…}}` | media | Editor por bloques; el HTML solo en «Avanzado» |
| `/servicios/nuevo` | Paso 1 con un solo campo pegado a la izquierda y el resumen vacío a la derecha | baja | Cliente y conexión en el mismo paso |
| `/clientes/:id/editar` | Formulario de 570 px pegado a la izquierda con 700 px vacíos | media | Centrar a 48 rem o ir a dos columnas con secciones |
| `/bancos/transito`, `/pagos/9101/mover`, `/planes`, `/planes/promociones`, `/usuarios/roles`, `/conectar` | Contenido pegado a la izquierda con 250–630 px libres a la derecha | media | Ancho del contenido igual al del resto, o centrado |
| `/inventario/traslados/:id`, `/inventario/traslados/nueva`, `/inventario/mi-bodega`, `/perfil` | Tarjeta angosta centrada, distinta del resto | baja | Mismo ancho que las demás fichas |
| `/bancos/conciliacion`, `/bancos/reglas`, `/cobros/liquidaciones/:id`, `/inventario/conteos/:id` | Sin migas ni «?» del manual; título con ícono distinto | media | `PanelPagina` estándar |
| `/servicios/:id/facturas-periodo`, `/adicionales/motivos`, `/declaraciones/:id` | Título encima de las migas o «← Volver» además de las migas | baja | Migas, título y una sola forma de volver |
| `/activos`, `/diferimientos`, `/pagos-proveedores`, `/compras/cargar` | Título «Compras y gastos» en todas las pestañas; «Cargar factura», «Pagar a proveedor» y «Registrar a mano» también en Activos fijos y Diferidos (en 390, «Cargar factura» es la acción fija de Activos) | media | Título y acción principal según la pestaña |
| `/inventario` y sus pestañas | Las migas cambian para la misma pantalla («Movimientos › Inventario» y «Catálogos y kardex › Inventario») | baja | Unas migas por pantalla |
| `/lealtad` | «Cómo se ganan puntos» es un recuadro gris vacío | media | Vacío con explicación y «Nueva regla» |
| `/planes/:id` | «Así lo recibe el router» vacío sin explicación | media | Esqueleto mientras carga o «Sin router de prueba» |
| `/compras/borradores/:id` | «No encontrado · No existe el borrador» con «Reintentar» | media | 404 con «Volver a Borradores», sin «Reintentar» |
| `/proveedores-cobro` (390) | Con «Todas», «Sin proveedores de cobro» aunque hay 2 | media | Patrón de elegir empresa, no un vacío |
| `/clientes` (390) | La columna de «Cobrar» se sale de la pantalla | alta | En el teléfono, la fila como tarjeta |
| `/campos-personalizados` (390) | «Desactivar» cortado a la derecha | media | Acciones en el menú «⋯» |
| `/bitacora` (390) | 5 filtros ocupan la primera pantalla; el texto de la fila se corta | media | Filtros en una hoja; filas que saltan de línea |
| `/caja` (390) | Indicadores truncados («Cajas abie…», «Cobrado h…») y pestañas cortadas («Depósi…») | media | Indicadores en 2 columnas con texto completo; pestañas desplazables |
| `/bonificaciones` (390) | La columna Cliente parte el nombre palabra por palabra | media | Fila como tarjeta |
| `/adicionales`, `/bancos/conciliacion` (390) | La acción fija tapa la paginación o el contenido | media | Reservar el alto de la acción fija |
| `/facturas` (390) | Filtros en 4 filas antes de la primera factura; solo 2 filas a la vista | media | Buscador y «Filtros» en una fila |
| Ajustes (390) | El «?» queda solo en su propia fila bajo el título | baja | «?» junto al título |
| `/plantillas-documentos/nueva`, `/proveedores-cobro` (390) | La navegación de abajo pierde Clientes y Servicios en algunas pantallas | baja | La misma navegación en todo el panel |
| Textos de «usted» (Libros legales, Nueva factura, Feriados) | Mezcla «usted» y «tú» | baja | «Tú» en todo el panel |

Sin problemas notables (cumplen el sistema visual en 1280 y 390): Inicio, Cobrar, Comprobantes, Cartera, Cajas y efectivo, Inventario (existencias, equipos, kardex, revisión), Traslados, Sorteos, Declaraciones, Calendario fiscal, Panel financiero, Reportes con gráfica, Red de acceso, OLT, Respaldos, Avisos, Empresas, Datos de la empresa, Bancos.

## Listas: carga, actualización y paginación (pedido del PM)

### Inventario

| Qué | Hoy |
| --- | --- |
| Paginación | 65 páginas usan `usePaginacionCursor` + `PaginacionCursor`: «Anterior / Siguiente» con la pila de cursores en el panel y «Página N · X filas», **sin total**. 7 usan «Cargar más» (Conectados ahora, Recibos, Tareas programadas, Promociones, detalle de promoción, Exportar, Respaldos). Ninguna con desplazamiento infinito |
| Tamaño de página | Fijo por composable: Clientes y Titulares 20; Facturas, Pagos, Promesas, Notas de crédito, Servicios, Comprobantes y DTE 25; Bitácora e Inventario 50; Libro 25–100; catálogos (Routers, Productos, Técnicos, pagos de un cliente, QoS, puntos de acceso) **200 de una vez sin «Siguiente»**: con más de 200 se pierden sin aviso. No hay selector |
| API | Ya acepta `limit` de 1 a 200 (`reglasPaginacion`, `apps/api/app/shared/paginacion.ts`, 50 por defecto) en 28 validadores; ninguna respuesta trae total |
| Carga inicial | 117 de 164 `UTable` usan `:loading`, que en Nuxt UI es una línea de 2 px arriba de la cabecera; las otras 47 no muestran nada. Hay `USkeleton` en 194 lugares, pero no en las tablas. Con la red lenta, la pantalla entera queda en blanco |
| Cambio de pestaña o filtro | `usePaginacionCursor` no borra las filas: quedan las viejas sin atenuar (Facturas › Pendientes muestra las de «Todas»). Donde la lista se vacía, sale el vacío de verdad mientras carga (Clientes, Usuarios, Routers, Servicios, Bitácora) |
| Error | Un error en otra página borra lo que se veía y deja el error de la pantalla entera |

### Patrón propuesto (tableros `Aud1216Listas` y `Aud1216ListasMovil`, claro y oscuro)

- **Carga inicial:** filas esqueleto del mismo alto que las reales (44 px en la tabla, la tarjeta en el teléfono) y el pie con «Cargando facturas…». El marco del panel aparece al instante.
- **Cambio de vista o filtro:** barra fina de 3 px arriba de la tabla, las filas viejas al 45 % con «Actualizando: Vencidas…» en una cápsula y los botones de página apagados hasta que llegan los datos nuevos. Nunca el vacío mientras carga.
- **Paginación:** «Ver 25 / 50 / 100» (50 de fábrica), recordado por usuario y por lista; «Mostrando 51–100 de 1,284» si la API da el total, o «Página 3 · 50 facturas · hay más» si no; «Anterior / Siguiente» por cursor. En el teléfono, la misma barra compacta (‹ 51–100 de 1,284 ›).
- **Error en la página siguiente:** lo mostrado se queda y abajo va la alerta con el motivo y «Reintentar».
- **Vacío por filtro** («Ninguna factura con estos filtros · Hay 1,284 en total» + «Quitar filtros») distinto del **vacío de verdad** («Todavía no hay facturas» + la acción para crear).
- **Recomendación: páginas con «Anterior / Siguiente»**, no «Cargar más» ni desplazamiento infinito: la tabla nunca pasa de 100 filas (rápida en el teléfono y con la vista rápida abierta), la selección y la posición no se pierden, es lo que ya usan 65 listas y en el teléfono la barra va arriba de la navegación. Los catálogos de 200 pasan al mismo patrón.

## Mensajes según su gravedad (pedido del PM)

### Inventario

- 12 avisos usan `title: problema.title` y salen como «Conflicto», «Error inesperado» o «Validación fallida» sin motivo; 51 usan `detail ?? title`, así que caen a la palabra sola cuando la API no manda `detail`; 11 plantillas pintan `problema.title` directo.
- Los errores que bloquean salen como toast (`useToast`, 5 s) y se van solos aunque la acción no se hizo.
- «Empresa requerida · Elige la empresa activa (X-Empresa-Id)» con «Reintentar» (SmartOLT ×3, Portal de corte, Portal del cliente); «Código: empresa_requerida · 422» (Plantillas de WhatsApp); «No encontrado · No existe la factura» al mover un pago que existe.
- Cobrar ya lo corrige A4 en `agente/a4-cobro-fixes` con esta misma regla.

### Patrón propuesto (tableros `Aud1216Mensajes` y `Aud1216MensajesMovil`, claro y oscuro)

| Gravedad | Cómo se ve | Computadora | Teléfono |
| --- | --- | --- | --- |
| Error de un campo | Rojo, debajo del campo, con qué corregir; el formulario baja al primero y le pone el foco | En el campo (de `errors[]` del 422) | Igual |
| Bloquea la acción (409, 422 sin campo, 403, sin turno) | Alerta roja con barra dentro de la tarjeta o del formulario, arriba del botón, con el motivo en palabras y la acción para resolverlo; no se va sola. Además, el aviso sólido rojo de la esquina | Dentro de la tarjeta | Dentro del contenido, arriba de la acción fija |
| Error del sistema (5xx, sin red) | Alerta con «Reintentar» (misma `Idempotency-Key`); no muestra datos inventados | En la isla (acción) o en el área de la lista (lectura) | En la isla, encima de la navegación |
| Advertencia (salió a medias) | Ámbar, con la acción que falta | Aviso de vidrio con borde ámbar (8 s) o banner arriba | Igual, arriba de la navegación |
| Éxito | La isla («Guardado», «Deshacer») o aviso de vidrio de 5 s | Isla o esquina | Isla |

Reglas: ancho máximo 40 rem (380 px los avisos de la esquina), el texto salta de línea y nunca se corta ni se desborda (`overflow-wrap: anywhere`), contraste AA (título #0F172A y texto #334155 sobre el tinte), ícono + texto + color, nunca tapa el botón principal ni la acción fija, `role="alert"` en lo que bloquea y `role="status"` en lo demás.

**Traducción de `problem+json`:** `errors[]` con `field` → nivel 1 en cada campo; un `type` conocido → texto propio de la pantalla (p. ej. 409 `conflicto_version`: «Ana Castillo cambió este cliente a las 10:42. Tus cambios siguen aquí» + «Ver qué cambió»); `detail` en español → se muestra tal cual con un título que pone la pantalla con el verbo («No se pudo anular la factura»); solo `title` → nunca solo: «No se pudo *verbo*. El servidor no dijo por qué (código 409)» con «Reintentar» o «Avisar a soporte» y el número de la petición; 403 → «Tu rol no puede *verbo*. Pídeselo a un administrador»; sin red o 5xx → nivel 3. Se hace en un solo lugar (`utils/resultado.ts` + un `mensajeProblema(problema, verbo)`), no pantalla por pantalla.

### Avisos de la esquina (decisión del PM, 16 dic; tableros `Aud1216Avisos` y `Aud1216AvisosMovil`)

Propuesta «combinado» de https://claude.ai/artifact/LaQve5kWpU8nAufxkSrVL2 con el ajuste del PM («también pueden haber sólido, no necesariamente por errores»): **el estilo sale de la importancia** (vidrio de la identidad Horus para lo de rutina, con ícono en círculo y barra de tiempo: éxito e información 5 s, «salió a medias» 8 s con borde ámbar, se pausan con el cursor; sólido para lo que necesita atención, que no se cierra solo) y **el color de la gravedad** (verde, azul, ámbar, rojo). El error que bloquea siempre es sólido rojo (#B91C1C con blanco, 6.5:1), con su acción y la alerta dentro de la tarjeta. El botón principal de cada aviso va del color de su gravedad. Máximo 3 apilados; en el teléfono, a lo ancho y arriba de la navegación. La lista propuesta de eventos «importantes» está en `decisiones-pm.md`.

## Tableros de propuesta

| Tablero | Qué resuelve | Imágenes (`capturas/auditoria-1216/`) |
| --- | --- | --- |
| `Aud1216Facturacion` (+`Movil`) | Problemas 1 y el «Correr corte» | `antes/facturas-lista-*`, `antes/generar-*`, `despues/facturacion-*` |
| `Aud1216EmitirPeriodo` (+`Movil`) | Problema 5 | `antes/emitir-periodo-*`, `despues/emitir-periodo-*` |
| `Aud1216ElegirEmpresa` (+`Movil`) | Problema 4 y parte del 3 | `antes/elegir-empresa-*`, `despues/elegir-empresa-*` |
| `Aud1216RegistrarCompra` (+`Movil`) | Problema 9 | `antes/registrar-compra-*`, `despues/registrar-compra-*` |
| `Aud1216Listas` (+`Movil`) | Problema 2 y el pedido de listas | `antes/listas-*`, `despues/listas-*-{claro,osc}` |
| `Aud1216Mensajes` (+`Movil`) | Problema 3 y el pedido de mensajes | `antes/mensajes-codigo-tecnico-*`, `despues/mensajes-*-{claro,osc}` |
| `Aud1216Avisos` (+`Movil`) | Decisión del PM de los avisos | `despues/avisos-*-{claro,osc}` |

Los tableros de escritorio aceptan `{"notas":"no"}` para ocultar la anotación de estados y los de listas, mensajes y avisos `{"tema":"osc"}`.

## Lo que no se pudo revisar bien

- Con la máquina cargada (dos recorridos a la vez), algunas capturas salieron a medio cargar o en blanco (`/red/conectados`, `/red/qos`, `/routers/1`, `/servicios/1`, `/sistema/salud`, `/sistema/tareas`, `/reportes/ingresos`); se volvieron a ver por separado y cargan, pero tardan. No se cuentan como defecto, salvo lo que muestran mientras cargan (problema 2).
- Solo tema claro en el recorrido; el oscuro se revisó en la auditoría del 30 nov y se dibuja en los tableros nuevos.
