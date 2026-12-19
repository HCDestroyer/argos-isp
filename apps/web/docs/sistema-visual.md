# Sistema visual Argos

Rediseño del panel (decisiones del PM, noviembre de 2026): interfaz más fresca y entendible, menú
con jerarquía clara y componentes congruentes. Se construye **sobre Nuxt UI** (nada de HTML crudo)
con tokens CSS propios (`--ax-*`), la configuración de `app.config.ts` y componentes compartidos.
Solo el panel de ArgosIsp: Iris y Horus conservan su teal; el portal (A5) usa los mismos tokens.

## Color

Los tokens `--ax-*` tienen **los mismos nombres y valores que el portal** (`apps/portal`, su
«Sistema visual»); el panel solo agrega `--ax-panel`.

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `primary` (Nuxt UI `indigo`) | 600 `#4f46e5` (6,3:1 sobre blanco) | 400 `#818cf8` | Acción primaria, enlaces, ítem activo, foco |
| `secondary` (`cyan`) | 700 | 300 | Acentos secundarios |
| `--ax-gradiente` | `#4f46e5` → `#06b6d4` | `#818cf8` → `#22d3ee` | Acento de marca sin texto encima: logo, filete del menú, tarjeta KPI destacada |
| `--ax-gradiente-texto` | `#4f46e5` → `#4338ca` → `#0e7490` | igual | El único degradado con texto blanco encima (4,5:1 en todo el recorrido): bienvenida del inicio, panel de marca del login |
| `--ax-tinte` | índigo y cian al 10 % | al 16 % y 10 % | Fondos suaves de marca |
| `--ax-fondo` | `#f8f9fa` | `#0b0f1a` (azul noche, nunca negro) | Fondo de página |
| `--ax-tarjeta` | `#ffffff` | `#121828` | Tarjetas, tablas, menús |
| `--ax-borde` | `#e7eaee` | `#222a40` | Bordes de tarjetas, tablas y separadores |
| `--ax-cabecera-tabla` / `--ax-fila-hover` | `#f8f9fa` / `#f8f9fb` | `#0f1424` / `#161c2e` | Cabecera y hover de tablas y listas |
| `--ax-radio` / `--ax-radio-modal` | 12 px / 16 px | igual | Tarjetas y tablas / modales |
| `--ax-sombra` / `--ax-sombra-flotante` | casi nada / flotante | más densas | Tarjetas / menús y modales |
| `--ax-panel` (solo panel) | `#f3f5f7` | `#0f1424` | Panel interno (mini gráficas, métricas) |
| `--viz-1…5` + `.tono-n` | paleta categórica | paleta categórica | Color de cada métrica (pastilla, mini barras, tendencia); nunca un estado |

- Texto blanco **nunca** sobre `--ax-gradiente` (el cian puro no da 4,5:1): donde hay texto va
  `--ax-gradiente-texto`.
- Estados: activo verde, limitado ámbar, suspendido rojo, retirado gris, pendiente de instalación
  celeste (`info` = `sky`), siempre color + icono + texto (`EstadoServicioBadge`, `utils/estadoServicio.ts`).
- **Paleta viva** (auditoría visual del 30 nov 2026, fuente de verdad): `--ax-<estado>-fondo`
  (tinte 100), `-texto` (700), `-punto` (500) y `-alerta` (50) para `success`, `warning`, `error`,
  `info` y `neutral`; en oscuro, tinte al 16 % sobre la tarjeta y texto 400. Los badges `subtle` y
  `soft` y las alertas `subtle` los toman del tema: ninguna pantalla pinta estados a mano.
- `--tono-texto` oscurece (claro) o aclara (oscuro) el tono de la métrica para que el texto pase AA.

## Auditoría visual del 30 nov 2026 (fuente de verdad)

Reglas de `.claude/diseno/auditoria-2026-11-30.md`, ya en el tema y en las piezas compartidas:

- **Pestañas:** un solo estilo, segmentadas (barra `--ax-panel`, activa `--ax-pestana-activa` con
  borde fino y texto índigo), desde `app.config.ts`. Un solo envoltorio, `Pestanas` (contadores
  grises, rojos con `tono: 'error'`, `to` para navegar). Ninguna `UTabs` lleva `:ui` de color o radio.
- **Alertas** `subtle`: fondo 50, barra de 4 px a la izquierda, título oscuro y el ícono en un
  círculo del tono (`.alerta-estado` en `main.css`).
- **Un solo nivel de tarjeta:** dentro de una isla no hay otra caja con borde; los subgrupos son
  secciones con línea arriba (`ConfiguracionBloque`) y los indicadores, paneles grises sin borde
  (`TarjetaDato variante="panel"`, `RedTarjeta`). `UTable` no trae caja propia: vive en su tarjeta.
- **Ancho:** una tabla nunca es más ancha que su tarjeta, también con la vista rápida abierta
  (`SOLO_XL`, columnas que se esconden) y en 390 px.
- **Confirmación de 4 niveles** (`utils/confirmacion.ts`): 0 sin confirmar (con «Deshacer»), 1
  `ConfirmacionModal` con `resumen`, 2 `AccionMotivoModal` con `resumen`, 3 cualquiera de los dos con
  `escribir` (el botón se habilita al teclear el nombre o el año). `compacta` deja el foco en el
  botón para que Enter confirme (revisión en serie).
- **Medidas con nombre:** `rounded-isla` (22 px), `text-mini` (11 px), `text-meta` (13 px),
  `text-cifra` (28 px), `max-w-modal-corto|medio|ancho` (28, 40 y 61 rem).

## Iconos y botones

- Todo botón, ítem de menú, pestaña, acción de fila y encabezado lleva **icono Lucide + texto**. Solo
  las acciones de fila van con icono solo, y siempre con tooltip (`title`) y `aria-label`.
- La misma acción lleva siempre el mismo icono: mapa único en `utils/iconosAcciones.ts` (`ICONOS`):
  cobrar = billete, promesa = calendario, reactivar = encender, retirar/eliminar = basurero, ver =
  ojo, editar = lápiz, exportar = descarga, subir = flecha arriba, guardar = check, cancelar = x,
  volver = chevron izquierda.
- Botones en pastilla (radio completo). Una sola acción primaria por pantalla (sólida, con
  `glow-brand`); secundarias `outline`/`soft`; destructivas `error`, al final y separadas. El color
  dice la intención: verde cobrar o reactivar, rojo lo destructivo, índigo navegación y lo principal.
- Textos con verbo + objeto («Registrar pago», «Suspender servicio»), nunca «Aceptar» o «Procesar».

## Cursores (globales, `main.css`)

`pointer` en lo clicable (enlaces, pestañas, opciones, interruptores, `[data-clicable]`);
`not-allowed` en deshabilitados; `text` en campos; `help` en ayudas (`[data-ayuda]`);
mano solo en las filas de tabla que hacen algo al clic (`tr[data-selectable]`; las listas con menú
contextual ya no ponen `context-menu`, auditoría del 30 nov);
`copy` (`[data-copiar]`); `zoom-in` (`[data-ampliar]`); `grab`/`grabbing` en lo arrastrable;
`col-resize` (`[data-redimensionar]`); `progress` mientras algo procesa (`aria-busy`).

## Layout «islas»

El menú lateral es una isla flotante (separada 16 px del borde, radio 22 px, vidrio con
desenfoque y sombra suave sobre el aura). El encabezado no tiene barra ni pastillas: cada control
es un botón flotante suelto (`.boton-flotante`: fondo de tarjeta, borde fino, sombra corta y se
eleva 1 px al pasar el puntero; `.boton-circulo` para los de solo icono y `.boton-pastilla` /
`.boton-acceso` para los de icono y texto: 42 px de alto desde `lg`, 36 px en el teléfono, donde
los accesos quedan en círculo). Cobrar usa `.boton-exito` (verde claro) y la cuenta
`.boton-cuenta` (índigo claro con las iniciales). Los puntos de estado (`PUNTO_FLOTANTE`) miden
8 px con borde de 2 px, a 9 px del borde del círculo: caja verde, sistema ámbar o rojo, avisos cian.
Medidas de la isla (IslasA5/A6): 244 px expandida y 76 px compacta (`rem` en el layout), sin
redimensionar; logo de 36 px; secciones sin icono alineadas con el texto del área (42 px, 13 px). Diseño final
aprobado por el PM (maquetas IslasA5 y IslasA6). Con `prefers-reduced-transparency` todo pasa a
sólido y sin desenfoque.

## Menú lateral (`layouts/default.vue`, `utils/navegacion.ts`)

Dos modos que elige cada usuario (`useMenuCompacto`, recordado). Los alterna un círculo de 28 px
sobre el borde derecho de la isla, a la altura del logo, en el mismo lugar en los dos modos (‹
compacta, › expande; `data-prueba="alternar-menu"`). No hay otro botón de plegar:

- **Compacto (rail, de fábrica):** un icono con etiqueta corta (`GrupoSecciones.corta`) por área:
  Inicio, Día a día, Facturas, Red, Inventario, Lealtad, Finanzas, Contable, Reportes y, abajo,
  Ajustes. El área de la página se resalta y lleva un punto si algo suyo tiene pendientes. Al
  tocarla (o Enter) se abre a su derecha un menú flotante (`MenuArea`) con sus secciones agrupadas
  con separadores, iconos y contadores (Comprobantes 4, Caja «Abierta»); flechas, Tab, Enter y Esc.
- **Expandido (244 px):** Inicio y cada área como acordeón (solo la de la página abierta; la
  flecha y el contador del área solo cuando hace falta: flecha abierta, contador cerrada), con
  subgrupos dentro cuando pasan de ~7 secciones y la descripción en tooltip. **Ajustes** va abajo,
  aparte, en su propio acordeón (`data-prueba="menu-ajustes"`), como en el compacto.

En el teléfono y la tableta (< 1024 px) no hay menú lateral ni botón de menú: manda la **isla de
navegación abajo** (abajo). El buscador Ctrl/Cmd+K encuentra todas las secciones permitidas.

## Teléfono: navegación abajo (`PanelIsla`)

Cápsula aprobada por el PM el 3 dic 2026 (tablero `MarcoMovil`; antes `PanelIslaMovil`, una barra a
lo ancho). Solo bajo `lg`; desde 1024 px manda el menú lateral.

- **Cápsula flotante centrada**, sin barra de fondo, a 12 px del borde y del área segura
  (`env(safe-area-inset-bottom)`), con el vidrio y la sombra del menú lateral.
- **Se compacta al bajar** por el contenido (48 px; solo íconos, más baja) y **vuelve a crecer al
  subir** (12 px), al llegar arriba o al cambiar de pantalla (`useIslaCompacta`, que escucha el
  `scroll` de `.panel-cuerpo` en captura). Con el ratón encima o el foco del teclado dentro se ve
  completa; un toque no cuenta. Con `prefers-reduced-motion` cambia sin animación.
  `--ax-isla-reserva` no cambia al compactarse: el contenido no salta.
- **Teléfono:** cinco destinos de 64 × 56 px (48 × 44 compacta), ícono Lucide con texto corto debajo: **Inicio**, los **2 primeros
  accesos rápidos** del usuario (los mismos del encabezado de escritorio; Cobrar en verde), **Avisos**
  con su punto cian y **Más**. Todo según permisos (sin `comprobantes.ver` no hay Avisos). El activo va
  en índigo (700 claro, 300 oscuro, para pasar AA a 11 px) con fondo suave.
- **Más** abre el menú completo a pantalla completa (el mismo `UDashboardSidebar`, `mode="modal"`):
  marca y cerrar arriba, «Buscar una sección…» (abre el buscador), «Personalizar mis accesos», las
  áreas en acordeón con la de la página abierta, Ayuda y Ajustes abajo.
- En el teléfono el encabezado lleva la marca a la izquierda y, a la derecha, caja, sistema y la
  cuenta; los accesos y los avisos se mudan a la isla.
- `--ax-isla-reserva` (`main.css`) es el alto que la isla le quita a la pantalla (0 en escritorio):
  el contenedor que se desplaza (`.panel-cuerpo`) termina encima de la isla, así que nada queda
  debajo; también lo usan las barras fijas (`PanelBarraAccion`) y los avisos emergentes (`toaster`
  en `app.config.ts`, que suben además el alto de la barra, `--ax-barra-accion`).
- **Acción principal fija** (`PanelBarraAccion`, por ejemplo «Promesa» y «Cobrar Q …» de la ficha del
  cliente): otra cápsula de vidrio centrada justo encima de la de navegación, sin taparla (del ancho
  de sus botones; con `estirar`, a lo ancho menos 12 px por lado). La barra publica su
  alto real en `--ax-barra-accion` y el contenido lo reserva abajo, así que se puede desplazar hasta
  el último campo o la última fila. Desde `lg` va en su lugar, dentro del flujo.
- **Cómo la adopta una pantalla:** el botón principal va en el slot `#accion-principal` de
  `PanelPagina` (o de `ConfiguracionMarco`), siempre con su texto (nada de `label: 'hidden
  sm:inline'`); las demás acciones siguen en `#acciones`. En escritorio sale a la derecha del
  encabezado; en el teléfono, en la isla fija a lo ancho. Si el botón queda fuera por permiso, la
  isla no aparece. Un componente de acciones compartido (`InventarioAcciones`,
  `ContaComprasAcciones`) envuelve su botón principal en `PanelBarraAccion estirar`.
- **«Descartar / Guardar»:** `FormularioAcciones` y el `#pie` de `ConfiguracionMarco` son la misma
  isla fija en el teléfono (la primaria a lo ancho, la nota corta arriba en dos renglones) y, en
  escritorio, la barra pegada al final del formulario o de la tarjeta. Dentro de un panel lateral
  se pega al final del panel.
- **Fechas:** `CampoFecha` (nunca `UInput type="date"`, que sale en «mm/dd/yyyy»): se escribe en
  dd/mm/aaaa con las barras solas y trae su calendario; recibe y devuelve `YYYY-MM-DD`.

## Isla dinámica de lo pendiente (`IslaDinamica`, `useIsla`)

Aprobada por el PM el 3 dic 2026 (tableros `IslaDinamica*`). Aparece **solo cuando hay algo
pendiente** y desaparece cuando no; no es una barra de accesos.

- Cápsula oscura (`#0F172A`, texto `#F8FAFC`, radio completo, sombra) abajo y al centro del área del
  contenido; en el teléfono, a lo ancho (16 px por lado) justo encima de la navegación y de la
  acción fija. Igual en claro y oscuro. Entra con un resorte corto (`isla-entra`); con
  `prefers-reduced-motion`, sin animación. `role="status"` y `aria-live="polite"` en una región
  que siempre existe. Botones de 36 px (escritorio) y 44 px (teléfono). «Guardar» en `#4F46E5` y «Cobrar» en `#15803D` (contraste AA con texto blanco).
- **Solo con algo tocado:** `useCambiosIsla` cuenta cambios después de un `input`, `change`, `pointerdown` o `keydown` dentro de un formulario, un panel o el contenido; lo que la pantalla cambia sola al cargar no cuenta ni detiene la navegación.
- **Cambios** (`useCambiosIsla`; en un formulario de página `useCambiosFormulario`, que valida con el
  `UForm`): «N cambios sin guardar · Descartar · Guardar» → «Guardando…» → «Guardado» (con
  «Deshacer» 4 s si la pantalla da cómo deshacer; si no, 2 s) o el error de la API con
  «Reintentar» (los cambios se conservan; al tocar un campo vuelve a «Guardar»). Salir con cambios
  (`onBeforeRouteLeave`) no sale: la isla se sacude y dice «Tienes cambios sin guardar»; cerrar la
  pestaña pide confirmar al navegador. En un panel lateral (`local: true`) la pinta el propio
  formulario con `<IslaDinamica :control>` al final del panel.
- **Selección** (`useSeleccionIsla`), **cobro** (`useCobroIsla`) y **proceso largo**
  (`iniciarProcesoIsla`, vive en el módulo y sigue al cambiar de pantalla).
- Dos cosas a la vez: cambios, luego selección, luego cobro; el proceso queda como un punto cian.
- Convertidas: editar cliente (página y panel lateral, con «Deshacer»), editar servicio (panel),
  roles (con «Deshacer»), Ajustes › Datos de la empresa, Contacto y pagos, Factura electrónica,
  Cajas y efectivo y Reglas de cobro; selección en Cartera; cobro del teléfono; «Generar las del mes».
  Pendientes: Ajustes › Corte, caídas y retiro (`portal-corte`, dos guardados y su confirmación de
  red) y los formularios de alta, que siguen con su barra.

## Encabezado (`PanelPagina`)

Desde `lg`, dos cápsulas flotantes de vidrio (`.capsula-encabezado`, PM 3 dic 2026); dentro, los
botones sin fondo ni sombra propios salvo Cobrar en verde y el círculo de la cuenta. En el teléfono
siguen sueltos. En medio, aire. El título nunca va en el encabezado.

Atajos (`useAtajos` y `defineShortcuts` del layout): Ctrl K (⌘K en Mac; en Mac también Ctrl+K) abre
el buscador y Alt+1…9 (⌥1…9) los accesos rápidos, también desde un campo. Los textos de los atajos
salen de `useAtajos` o de `UKbd` con `meta` y `alt`, nunca escritos a mano.

- **Izquierda, «lo que haces»:** el buscador «Buscar…» (pastilla ancha con Ctrl K, desde `lg`) y
  los accesos rápidos (2 directos, Cobrar en verde, y «Más» en círculo). En el teléfono, la marca
  (los accesos van en la isla de abajo).
- **Derecha, «lo que vigilas»:** círculos con su punto de color: la caja (icono con punto verde abierta o gris cerrada; su menú dice la caja,
  desde cuándo, el fondo inicial, «Ir a la caja» y «Cerrar caja…» o «Abrir caja…», cada uno con su
  permiso; nunca montos en el icono), el estado del sistema (icono con punto si hay aviso, con
  `sistema.ver_salud`), los avisos y la cuenta (círculo con las iniciales; dentro: nombre, rol y correo,
  la empresa, tema, Mi cuenta, Ayuda y atajos, Qué cambió y, aparte en rojo, Cerrar sesión).
- **Página de una sección:** migas, título grande con el **?** del manual, descripción y acciones.
- **Ficha o subpágina:** migas, título con su icono y las acciones a la derecha.
- **Inicio** (`titulo-oculto`): el saludo de la bienvenida hace de título; el `h1` queda para
  lectores de pantalla.

## Inicio

Bienvenida (degradado con texto, saludo, avisos y dos acciones) → 4 KPI con mini gráfica y
tendencia → Últimos pagos (2/3) | Accesos rápidos (1/3) → Salud del sistema (2/3) | Registro del
sistema (1/3), estos dos solo con sus permisos → servicios por estado y gráficas de 12 meses.

## Sistema y apariencia

- `/sistema/salud`, `/sistema/registro` y `/sistema/almacenamiento` (Configuración → Sistema y
  apariencia), con sus permisos `sistema.*`; errores con «Reintentar», nunca cifras inventadas.
- `/configuracion/apariencia`: tema (presets validados AA por la API), modo predeterminado, marca,
  eslogan, logo y fondo del login. `useTemaApariencia` lo aplica al arrancar (también en el login,
  sin sesión): `appConfig.ui.colors.primary`, el primario exacto por modo y los `--ax-*` derivados.

## Accesos rápidos

En el encabezado, a un clic: los 2 primeros accesos del usuario (icono + etiqueta; en el teléfono
un círculo con el icono; Cobrar en verde) y «Más» (círculo con ⋯) con el resto por área, contadores, atajos **Alt+1…9** y «Personalizar
mis accesos» (panel lateral: hasta 12, arrastrar o flechas, «Usar los de mi rol»). El inicio muestra
los mismos. `GET/PUT /api/v1/me/accesos-rapidos` (`useAccesosRapidos`); sin lista guardada, los del
rol; sin permiso, el acceso no aparece.

## Componentes compartidos

| Componente | Para qué |
| --- | --- |
| `PanelPagina` | Encabezado de página (migas, título, descripción, ayuda, acciones) |
| `TarjetaKpi` + `MiniBarras` | KPI: icono en pastilla del tono, título, menú de tres puntos, panel interno con cifra, tendencia y mini barras |
| `ListaItem` | Fila de lista: avatar o icono, título, subtítulo, valor y dato secundario |
| `AvatarIniciales` | Iniciales con tono derivado del nombre (`utils/sistemaVisual.ts`) |
| `AccionesFila` + `useMenuFila` | Acciones de fila con icono y el mismo juego en el menú contextual (`UContextMenu`), agrupado con etiquetas y lo destructivo al final |
| `VistaRapida`, `ClienteVistaRapida`, `ServicioVistaRapida` | Maestro-detalle en `USlideover` sin salir de la lista |
| `TarjetaAcceso` | Acceso a una sección en las páginas índice (Configuración) |
| `FormularioSeccion` + `FormularioAcciones` | Formulario en página: secciones con título y descripción a la izquierda (consulta de contenedor: se apilan en paneles angostos) y barra de acciones fija abajo |
| `ModalTitulo` | Título de modal con icono en pastilla por tipo (info, advertencia, peligro) |
| `EstadoServicioBadge`, `EstadoPagoBadge`… | Estados con color + icono + texto |
| `AvisosBoton` | Campana de la barra superior (en el teléfono, Avisos va en la isla) |
| `PanelIsla` | Navegación del teléfono: cápsula abajo con Inicio, 2 accesos, Avisos y «Más», que se compacta al bajar |
| `IslaDinamica` | Isla dinámica de lo pendiente (`useIsla`): cambios sin guardar, guardando, guardado, error, selección, cobro y proceso largo |
| `PanelBarraAccion` | Acción principal fija de una pantalla en el teléfono, encima de la isla (casi siempre por `#accion-principal` de `PanelPagina`) |
| `CampoFecha` | Fecha en dd/mm/aaaa con calendario; valor `YYYY-MM-DD` para la API y zod |

`app.config.ts` unifica: tarjetas (radio 12 px, borde `--ax-borde`), tablas (cabecera en versalitas
sobre `--ax-panel`, filas con línea fina, hover suave, sin cebra), ítem activo del menú, botones en
pastilla, campos (`rounded-lg`, error con icono), modales (`--ax-radio-modal`, 16 px, fondo desenfocado, pie a la
derecha; **hoja inferior a todo el ancho en 390 px**), toasts, estados vacíos (icono en pastilla del
primario) y skeletons.

## Ventana, panel lateral o página

| Usar | Cuándo | Ejemplos |
| --- | --- | --- |
| **Acción directa** | Lo que no necesita confirmación ni datos | Copiar IP, actualizar, filtrar |
| **Ventana (`UModal`)** | Solo para confirmar algo que no se deshace o pedir 1–4 datos sin salir de donde estás | Suspender o retirar con motivo, anular con motivo, aprobar o rechazar comprobante, crear rápido un elemento de catálogo pequeño, elegir plantilla de impresión |
| **Panel lateral (`USlideover`)** | Consultar o editar algo mientras se sigue viendo la lista | Vista rápida de cliente y servicio, filtros avanzados, edición media (5–8 campos de una sección) de catálogos, historial de un elemento, ayuda de la pantalla |
| **Página propia** | Formulario largo o crítico (más de ~8 campos o varias secciones), flujo de varios pasos, ficha con URL para compartir, vista previa grande | Nuevo/editar cliente, alta y edición de servicio, router, plantilla de facturación, empresa, FEL, roles, plantillas de documentos, emisión por periodo, cierre de caja, declaraciones, sorteos |

Un modal nunca se abre encima de otro. Formularios en página: migas, «Atrás» vuelve a donde
estabas y aviso al salir con cambios sin guardar donde ya existe.

**Cambios hechos con este criterio:** «Nuevo cliente» de la lista pasó de panel lateral a su página
(`/clientes/nuevo`, que ya existía). La consulta de clientes y servicios ganó la vista rápida en
panel lateral. Las acciones del servicio siguen en ventanas (confirmación con motivo).

## Accesibilidad

AA en claro y oscuro (texto ≥ 4,5:1, componentes ≥ 3:1): primario 600 en claro y 400 en oscuro,
tonos de texto de las métricas mezclados (`--tono-texto`). `prefers-reduced-motion` apaga
transiciones y el alza de tarjetas; `prefers-reduced-transparency` vuelve sólido el vidrio. Las
pruebas de axe (`tests/e2e/accesibilidad.spec.ts`) recorren las pantallas principales en ambos temas.

## Clientes (fase 2 del rediseño)

- **Lista** (NuevoClientes y búsqueda avanzada del 16 dic): `ListaFija` con pestañas «Todos / Al día /
  Con deuda / Suspendidos» (`#antes`), la caja que encuentra también por dirección y factura (ayuda al
  enfocarla vacía, `ClientesAyudaBusqueda`; por qué coincidió, `ClienteCoincidencia`; la factura exacta
  arriba), «Guardadas» y «Búsqueda avanzada» (`#junto`; panel `ClientesBusquedaAvanzada`, que en el
  teléfono es la hoja de «Filtros (n)»), chips con contador, Limpiar, Guardar, Compartir y Exportar
  (`ClientesCriteriosBarra`) y el vacío que dice qué criterio quitar (`ClientesSinResultados`). Las 4
  tarjetas de arriba y «Más filtros» se quitaron (recomendación 8 del PM). Cada fila con «Cobrar» y «⋯»
  (mismo menú del clic derecho, `useMenuFila().itemsDe`). Vista rápida **flotante** (`VistaRapida`:
  `USlideover` en recuadro, sin velo ni bloqueo, título y descripción en sus slots para no perder el
  nombre accesible).
- **Ficha** (NuevoClienteFicha): `ClienteFranja` fija arriba que se compacta al bajar (centinela con
  `IntersectionObserver`), contadores con `TarjetaDato`, acciones en círculos flotantes,
  `PromesaServicioBoton` (la promesa es por servicio), pestañas segmentadas (`UTabs` pill) dentro de
  la tarjeta y `SeccionSinApi` para lo que la API aún no da. Teléfono: barra fija abajo
  (`PanelBarraAccion`, encima de la isla de navegación).
- **Alta** (NuevoAltaCliente): tarjeta centrada con el progreso de 3 pasos; `ClienteFormulario`
  con `con-servicio` y `ServicioAltaFormulario` con `pasos-externos`.
- Tonos de estado para pastillas: `tono-exito`, `tono-aviso`, `tono-error` (además de `tono-marca`).

## Operación, facturas y cuenta (fase 3 del rediseño)

- **Lista + detalle a la derecha** (OperComprobantes, OperPromesas, OperFacturas, OperBitacora,
  OperUsuarios): tarjeta de la lista con `Pestanas` (segmentadas, dentro de la tarjeta),
  buscador y «Más filtros»; la fila abierta lleva el filete índigo (`metaFilaElegida`,
  `utils/operacion.ts`) y su detalle va en `OperPanelLateral` (encabezado, cuerpo que se desplaza
  y pie con las acciones). En el teléfono la fila abre la pantalla del elemento o un panel lateral
  a pantalla completa.
- **Comprobantes** (decisión 13): `ComprobanteRevision` junta foto (visor oscuro con ampliar,
  girar y descargar), lo declarado, a qué se aplicaría y la decisión; al decidir pasa al siguiente.
  Con menos dinero dice «Queda como abono: faltan Q …» (decisión 14).
- **Factura:** franja con número, estado, saldo y acciones; pestañas Líneas y pagos, Factura
  electrónica e Historial; `FacturaImpresion` con Carta o POS 80 mm y la vista previa real del PDF.
- **Bitácora** (decisión 25): el texto en español y, debajo, siempre el nombre técnico en mono.
- **Login** (OperLogin): fondo de la marca a todo lo ancho y la tarjeta a la derecha; en el
  teléfono, la tarjeta sobre una franja de color.
- **Lealtad:** `LealtadPestanas` (Programa y premios, Canjes, Referidos) con el interruptor del
  programa; **Usuarios, roles y tokens:** dentro de Ajustes (grupo «Usuarios y seguridad»), con la
  lista de Ajustes a la izquierda (`ConfiguracionMarco`).
