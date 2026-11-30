# Auditoría del sistema visual del panel (30 nov 2026)

Pedida por el PM el 30 nov 2026. **Aprobada por el PM el 30 nov 2026 y fuente de verdad del sistema visual** (las preguntas quedan respondidas con las recomendaciones; antes decía: «nada de esto es regla hasta que la apruebe. Alcance: `apps/web` (Nuxt 4 + Nuxt UI v4) en `main` (`1b504ec1`), corrido con fixtures (`NUXT_PUBLIC_USE_FIXTURES=true`) y comparado con los tableros de `tableros/`.

- Tablero: `tableros/AuditoriaTokens.dc.html` (página «Auditoría visual 30 nov (por aprobar)» de `canvas.json`), generador `generadores/auditoria_1130.py`.
- Imágenes: `capturas/auditoria-1130/AuditoriaTokens.png` (todo el tablero) y una por sección: `pestanas.png`, `badges.png`, `alertas.png`, `agrupacion.png`, `confirmar.png`.
- Panel de hoy («antes»): `capturas/auditoria-1130/antes/<pantalla>-<1280|390>-<light|dark>.png` para inicio, clientes, ficha del cliente, servicios (lista, vista rápida y ficha), facturas (lista, vista rápida y ficha), cobro, caja, Cajas y efectivo, Ajustes (empresas, régimen e impuestos, reglas de cobro, conceptos) y reportes. `pestanas-esquinas-negras-zoom.png` muestra el defecto de las pestañas ampliado.

## Design System Audit — Summary

| | |
| --- | --- |
| Componentes revisados | 9 de Nuxt UI (Tabs 36 usos, Badge 546, Alert 403, Card 21 + 132 archivos con `surface-card`, PageCard 37, Table 150, Modal 149, Slideover 54, Button 1 356) y 6 envoltorios propios (`OperPestanas`, `RedPestanas`, `ContaPestanas`, `LealtadPestanas`, `ConfiguracionBloque`, `VistaRapida`) |
| Pantallas capturadas | 16, en 1280 y 390 px, claro y oscuro (63 imágenes) |
| Problemas | **31**: 6 de tema (se arreglan en `app.config.ts` y `main.css`), 13 de pantalla, 12 confirmaciones que faltan |
| Puntuación | **61 / 100** |

Desglose de la puntuación:

| Criterio | Puntos | Por qué |
| --- | --- | --- |
| Nombres y tokens | 12 / 20 | Tokens `--ax-*` bien pensados y AA, pero 113 tamaños de texto y 106 medidas arbitrarias, 3 radios de tarjeta distintos y 408 `:ui` sueltos que reescriben el tema pantalla por pantalla. |
| Componentes completos y consistentes | 13 / 25 | Pestañas en 4 estilos (2 con negro), estados «apagados», tabla con caja propia en todas partes, modales con 43 tamaños a mano. Botón y formulario, bien. |
| Agrupación y orden | 8 / 15 | Tarjeta › tarjeta › tabla en Ajustes, ficha del cliente, ficha del servicio y Cajas y efectivo; tablas más anchas que su tarjeta en Servicios y Facturas. |
| Accesibilidad y contraste | 9 / 10 | Todo pasa AA; precisamente por eso los estados se oscurecieron hasta verse grises. Foco visible, cursores por lugar. |
| Confirmaciones | 5 / 10 | Las acciones con motivo están bien (`AccionMotivoModal`, 36 usos); faltan en 12 acciones de un clic que mandan a la SAT, escriben en el libro o emiten un periodo entero. |
| Fidelidad a los tableros | 7 / 10 | Distribución fiel; colores de estado y botón «Cobrar» más oscuros que los tableros (tablero `#16A34A` y tinte `#DCFCE7`, panel `#166534` sobre gris verdoso). |
| Elementos nativos | 7 / 10 | Cero `<button>`, `<input>`, `<table>`, `<select>` o `<textarea>` crudos (ver abajo); se restan puntos por 7 «tablas» hechas con `div` y grid. |

### Lo que reportó el PM, verificado

| Punto | Resultado |
| --- | --- |
| **3 · Pestañas con fondo negro y redondeo inconsistente** | **Confirmado.** Hay 4 estilos. El negro sale de Nuxt UI: `UTabs color="neutral" variant="pill"` pinta el indicador con `bg-inverted` (negro en claro, blanco en oscuro) y el activo con `text-inverted`. 16 usos lo tapan con `:ui.indicator`; 7 solo pintan el botón y el indicador negro `rounded-md` asoma en las esquinas del botón `rounded-lg` (y se ve entero mientras se desliza); `pages/index.vue:386` lo deja negro del todo. Otros 9 usan el índigo sólido de fábrica y 2 el subrayado. Detalle en §Component Completeness › Tabs. |
| **3 · Alertas y etiquetas apagadas** | **Confirmado.** `main.css:33-36` oscurece los estados a 700–800 para pasar AA sobre su tinte, y la variante `subtle` tiñe al 10 % con ese mismo tono oscuro: el verde queda `#166534` sobre `#E8F0EB` (gris verdoso), el ámbar se lee café. El tablero usa tinte 100 (`#DCFCE7`) y botón `#16A34A`. Propuesta: paleta viva (§Paleta). |
| **6 · En Servicios el clic «intenta abrir algo que no se ve»** | **No se reproduce que no abra**: con fixtures, el clic en la fila abre la vista rápida en 390, 768, 1024, 1280, 1366 y 1920 px (claro y oscuro). Sí hay tres defectos que producen exactamente esa sensación: (1) `main.css:180-182` pone `cursor: context-menu` a toda la tabla marcada `data-menu-contextual` (`servicios/index.vue:490`): sobre cada fila el puntero es la flecha con el menú, que anuncia una ventana; (2) la tabla mide 1 312 px dentro de una tarjeta de 1 139 px a 1280 (`servicios/index.vue:126-131`: Router y Direcciones visibles desde `lg`), así que la columna Estado queda cortada y la de acciones (donde está el ícono «Vista rápida») fuera de la vista; en 390 la fila mide 763 px; (3) la vista rápida es flotante y sin velo (`VistaRapida.vue:30-31`, decisión del tablero `NuevoClientes`) y se abre encima del borde derecho de la tabla, justo sobre la columna Estado que ya estaba cortada. Además `app.config.ts:65` pinta el hover en las filas de **todas** las tablas, también en las que no hacen nada al clic (p. ej. Servicios de la ficha del cliente, `ClienteServicios.vue:69`). Corrección en la lista priorizada (T4, T5, P1). Si el PM lo vio con el backend real y la ventana no aparece del todo, hace falta el navegador y el ancho donde pasó. |
| **7 · Tarjeta dentro de tarjeta; tabla de un grupo dibujada como otro grupo** | **Confirmado.** Origen de tema: `app.config.ts:62` da a toda `UTable` fondo, borde, radio y sombra (otra caja). Ejemplo extremo: Ajustes › Régimen e impuestos (`configuracion/fiscal.vue` › `ConfiguracionBloque` › `FiscalFeriados.vue:184`): tres cajas. También ficha del cliente (`ClienteResumen.vue:204, 269`), Resumen del servicio y Cajas y efectivo. Reglas en §Patrones de agrupación. |
| **7 · Contenido no centrado, orden visual inconsistente** | Confirmado en parte: vacíos con `py-10` fijos en tablas altas (el «Sin cierres en este mes» de Caja queda arriba de un hueco), alerta «Elige una empresa» recortada en Ajustes › Régimen e impuestos (`configuracion/fiscal.vue:37`), avisos que unas pantallas ponen antes de los filtros y otras entre tabla y paginación. |
| **7 · Confirmaciones** | Corrección del PM: **faltan**, no sobran. 12 acciones de un clic sin confirmar (§Confirmaciones). |
| **7 · Elementos nativos** | **No se encontraron.** Búsqueda en las 680 plantillas de `apps/web/app`: 0 `<button>`, 0 `<input>`, 0 `<table>`, 0 `<select>`, 0 `<textarea>`, 0 `h('button'…)`, y un solo `<li>` con clic (`CobroFacturasLista.vue:66`, dentro de un `UCheckbox`). Lo que sí hay son 7 tablas hechas con `div` y grid, sin semántica de tabla: `LibroBorradorDetalle.vue:116`, `ContaAsientoDetalle.vue:113`, `ConfiguracionSmartOlt.vue:196`, `caja/efectivo.vue:852`, `configuracion/integraciones/smartolt/[id]/index.vue:518`, `red/acceso.vue:340`, `sistema/tareas.vue:289`. |

## Naming

- **Tokens:** tres familias que conviven sin regla escrita: `--ax-*` (sistema Argos, compartido con el portal), `--hf-*` (identidad Horus) y `--argos-*` (alias, `main.css:428-433`, 13 usos). Propuesta: `--ax-*` es el único nombre que usan las pantallas; `--hf-*` y `--argos-*` quedan solo dentro de `main.css`.
- **Estados:** el mismo color tiene tres nombres: `success` (Nuxt UI), `tono-exito` (`main.css:377`) y `ok`/`verde` en utilidades. Propuesta: los cinco nombres de Nuxt UI (`success`, `warning`, `error`, `info`, `neutral`) en todo; `tono-exito`/`tono-aviso`/`tono-error` pasan a leer los tokens nuevos `--ax-<estado>-punto`.
- **Pestañas:** cinco envoltorios para lo mismo (`OperPestanas`, `RedPestanas`, `ContaPestanas`, `LealtadPestanas` → `OperPestanas`, `ContaComprasPestanas` → `ContaPestanas`) que repiten el mismo `:ui`. Con el tema arreglado, uno solo basta (`Pestanas`).
- **Componentes:** español y PascalCase, consistentes (`Estado*Badge`, `*Modal`, `*Slideover`). Solo `VistaRapida` es un slideover sin el sufijo (aceptable: es un patrón).
- **Radios:** `--ax-radio` (12 px), `rounded-2xl` (16 px, 226 usos) y `rounded-[1.375rem]` (22 px, 112 usos) para la misma «isla». Falta un nombre: `--ax-radio-isla`.

## Token Coverage

| Tipo | Usos | Archivos | Ejemplos (`apps/web/app/…`) |
| --- | --- | --- | --- |
| Hex en componentes | 16 (9 legítimos: impresión, firma, color de marca por defecto) | 13 | `components/EmpresaFormulario.vue:297` `#4F46E5`, `components/FirmaCanvas.vue:42` `#111827`, `components/CajaCorteImpresion.vue:102-103` `#000`/`#fff` (papel, correcto) |
| Clases de paleta cruda de Tailwind | 11 | 3 | `components/ContaAntiguedad.vue:23-27` `bg-slate-300 … bg-orange-950` (tramos de antigüedad: deberían ser `--viz-*`), `components/ComprobanteArchivo.vue:59` `bg-slate-900` |
| `text-white`/`bg-white`/`text-black` | 41 | 10 | `components/ComprobanteArchivo.vue:59-76` (visor de foto, correcto sobre negro), el resto sobre degradado de bienvenida |
| Tamaños de texto arbitrarios `text-[…]` | 113 | 56 | `text-[0.8125rem]` ×44, `text-[0.6875rem]` ×27, `text-[11px]` ×5, `text-[13px]` ×2, `text-[11.5px]` ×2 (px y rem mezclados). Ej.: `components/AjustesNavegacion.vue:152-153, 188`, `components/AccesosRapidosBarra.vue:115`, `components/VistaRapida.vue:64` |
| Tamaños de la escala | 2 844 | 423 | `text-xs` 1 331, `text-sm` 1 241, `text-base` 86, `text-lg` 87, `text-xl` 58, `text-2xl` 36 (sano) |
| Medidas arbitrarias (`p-[…]`, `w-[…]`, `h-[…]`, `size-[…]`, `max-*-[…]`) | 106 | 58 | `max-h-[calc(100dvh-11rem)]` ×13, `h-[calc(100dvh-2rem)]` ×10, `max-w-[32.5rem]` ×6, `size-[1.125rem]` ×3, `min-h-[3.625rem]` (`AjustesNavegacion.vue:178`) |
| Radios | 1 286 | 294 | `rounded-full` 474, `rounded-2xl` 226, `rounded-xl` 187, `rounded-lg` 153, `rounded-[1.375rem]` 112, `rounded-md` 63, otros 11 arbitrarios (`rounded-[0.625rem]`, `rounded-[0.5625rem]`, `rounded-[1.75rem]`, `rounded-b-[2.5rem]`) |
| `:ui` en componentes | 408 de 6 436 | — | `UTabs` 27/36, `UTable` 90/150, `USlideover` 43/54, `UModal` 43/149, `UPageCard` 17/37, `UCard` 13/21 |

Propuesta de escala tipográfica (cerrar las 113 arbitrarias en 3 tokens): `--ax-texto-mini: 0.6875rem` (11 px, contadores y versalitas), `--ax-texto-meta: 0.8125rem` (13 px, subtítulos y metadatos), `--ax-texto-cifra: 1.75rem` (28 px, montos grandes). Se declaran en `@theme` de `main.css` como `--text-mini`, `--text-meta`, `--text-cifra` y se usan `text-mini`, `text-meta`, `text-cifra`.

## Component Completeness

| Componente | Estados | Variantes en uso | Consistencia | Qué falta |
| --- | --- | --- | --- | --- |
| **Tabs** | activo, inactivo, hover, foco, deshabilitado ✓; contador ✓ | 4: negra, «esquinas negras», índigo sólido, subrayado | ❌ | Un estilo de tema (abajo). |
| **Badge** | — | `subtle` 352, `outline` 61, `soft` 52, `solid` 7 | ⚠️ colores | Paleta viva; `outline` solo para «etiqueta de tipo» (Residencial/Empresarial), nunca para estado. |
| **Alert** | con y sin acción ✓, cerrable ✓ | `subtle` 397, `soft` 1, `outline` 1 | ⚠️ colores | Barra de color + título neutro (abajo). 147 ámbar, 77 rojas, 58 azules, 53 grises. |
| **Card** | — | `UCard` 21, `UPageCard` 37, `div.surface-card` en 132 archivos, `ConfiguracionBloque` | ⚠️ | Tres radios (12/16/22 px) y tres maneras de hacer la misma tarjeta. Un solo nivel (abajo). |
| **Table** | vacío ✓, cargando ✓, hover ✓, seleccionable ✓ | 1 (tema) + 90 `:ui` | ⚠️ | Hover solo si la fila hace algo; sin caja propia; no más ancha que su tarjeta. |
| **Modal / Slideover** | error ✓, cargando ✓; hoja inferior en teléfono ✓ | anchos a mano: `max-w-[32.5rem]`, `[56.25rem]`, `[61.25rem]`, `[21.25rem]`, `[28.75rem]`… | ⚠️ | 3 anchos con nombre: corto 28 rem, medio 40 rem, ancho 61 rem. `ConfirmacionModal` y `AccionMotivoModal` sin resumen estructurado ni «escribir para confirmar». |
| **Button** | hover, activo, foco, cargando, deshabilitado ✓ | `neutral ghost` 411, por defecto 332, `neutral outline` 286, `link` 108, `error` 74, `success` 23 | ✓ | «Cobrar» (`success` sólido) en `#166534`: pasa a `#15803D` con la paleta. |

### Tabs: inventario de los 36 usos

- **Correcto (indicador blanco con `:ui`), 16:** `OperPestanas.vue:19`, `RedPestanas.vue:18`, `ContaPestanas.vue:40`, `InventarioMarco.vue:185`, `AjusteOperacionFila.vue:130`, `IntentoDecidirModal.vue:81`, `PromocionFormulario.vue:211, 325`, `ServicioIpAlta.vue:170`, `clientes/[id]/index.vue:640`, `clientes/titulares/index.vue:61`, `configuracion/apariencia.vue:230`, `configuracion/aviso-cobro.vue:157`, `configuracion/notificaciones.vue:231`, `configuracion/portal-corte.vue:368`, `inventario/tecnicos-iris.vue:102`, `reportes/envios.vue:222`.
- **Esquinas negras (pintan el botón, no el indicador), 7:** `caja/index.vue:400`, `cobro/index.vue:1501, 1611, 1759`, `pagos/[id].vue:363`, `bancos/transito.vue:181`, `CajaChicaGastoModal.vue:238`.
- **Negra entera, 1:** `pages/index.vue:386` (Últimos pagos del inicio).
- **Índigo sólido de fábrica (radio 6 px sobre barra de 8 px), 9:** `facturas/[id].vue:873`, `declaraciones/[id].vue:423`, `fiscal/calendario.vue:294`, `libros/index.vue:340`, `proveedores/[id].vue:251`, `recibos/pago/[id].vue:255`, `sistema/tareas.vue:271`, `NotaCreditoModal.vue:170`, `EstrategiaVelocidadEditor.vue:232`.
- **Subrayado, 2:** `configuracion/cuentas-bancarias.vue:120`, `libros/index.vue:459`.

### Estilo único de pestañas (segmentadas, como dice el README)

Barra gris, activa blanca, dentro de la misma tarjeta que su contenido.

| | Claro | Oscuro |
| --- | --- | --- |
| Barra | `--ax-panel` #F3F5F7, radio 12, relleno 4 | #0F1424 |
| Activa | #FFFFFF, radio 9, borde 1 px #E7EAEE, sombra `0 1px 2px rgb(16 24 40 / .08)` | #1E2440 (token nuevo `--ax-pestana-activa`), borde #2A3350 |
| Texto activo | #4F46E5 semibold, **6.29:1** sobre blanco | #A5B4FC, **7.62:1** |
| Texto inactivo | #475569, **6.93:1** sobre la barra | #94A3B8, **7.15:1** |
| Contador | gris #E2E8F0/#334155; rojo #FEE2E2/#B91C1C solo si pide acción | #222A40/#CBD5E1; #3A1F2B/#F87171 |
| Teléfono | la barra se desplaza dentro de sí (`overflow-x-auto`), la página nunca | igual |

En `app.config.ts` (reemplaza `tabs` en la línea 81):

```ts
tabs: {
    slots: {
        list: 'rounded-xl bg-(--ax-panel) p-1 gap-0.5',
        indicator: 'rounded-lg bg-(--ax-pestana-activa) shadow-xs ring ring-(--ax-borde)',
        trigger: 'cursor-pointer rounded-lg px-3 data-[state=inactive]:text-muted data-[state=active]:font-semibold',
    },
    compoundVariants: [
        {
            color: 'neutral',
            variant: 'pill',
            // Quita el bg-inverted de Nuxt UI (fondo negro) también en el pseudo-elemento del SSR.
            class: {
                indicator: 'bg-(--ax-pestana-activa)',
                trigger: 'data-[state=active]:text-primary before:rounded-lg before:bg-(--ax-pestana-activa)',
            },
        },
    ],
    defaultVariants: { color: 'neutral', variant: 'pill' },
},
```

Y en `main.css`: `--ax-pestana-activa: #ffffff` en `:root` y `#1e2440` en `.dark`. Después se borra el `:ui` de las 27 pestañas: quedan solo `content: false` y, en barras que pueden crecer, `list: 'w-auto max-w-full self-start overflow-x-auto'`. El subrayado desaparece.

## Paleta viva de estados

Regla igual que hoy (ícono o punto + texto + color); cambian los tonos. Claro: tinte 100 + texto 700 + punto 500 (+ fondo de alerta 50); sólido 700 (rojo 600) con texto blanco. Oscuro: tinte = tono base al 16 % sobre la tarjeta #121828, texto 400, sólido 400/500 con texto muy oscuro. Contraste WCAG 2.x para texto normal (mínimo 4.5:1), calculado en el generador:

| Estado | Nuxt UI | Claro tinte / texto / punto / alerta | AA | Claro sólido | AA | Oscuro tinte / texto | AA | Oscuro sólido | AA |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| success | `green` | #DCFCE7 / #15803D / #22C55E / #F0FDF4 | 4.57 | #15803D + blanco | 5.02 | #153431 / #4ADE80 | 7.69 | #22C55E + #052E16 | 6.54 |
| warning | `amber` | #FEF3C7 / #B45309 / #F59E0B / #FFFBEB | 4.51 | #B45309 + blanco | 5.02 | #362D23 / #FBBF24 | 8.08 | #F59E0B + #451A03 | 6.97 |
| error | `red` | #FEE2E2 / #B91C1C / #EF4444 / #FEF2F2 | 5.30 | #DC2626 + blanco | 4.83 | #351F2C / #F87171 | 5.49 | #F87171 + #450A0A | 5.84 |
| info | **`sky`** (hoy `blue`) | #E0F2FE / #0369A1 / #0EA5E9 / #F0F9FF | 5.17 | #0369A1 + blanco | 5.93 | #112F47 / #38BDF8 | 6.44 | #38BDF8 + #082F49 | 6.48 |
| neutral | `slate` | #F1F5F9 / #475569 / #64748B / #F8FAFC | 6.92 | #334155 + blanco | 10.35 | #272E3F / #CBD5E1 | 9.13 | #CBD5E1 + #0F172A | 12.02 |

- Info pasa de `blue` a `sky` para que no se confunda con el índigo de la marca (hoy «Por instalar» y un botón primario se ven del mismo color).
- El punto acompaña siempre a texto e ícono: no es la única señal (WCAG 1.4.1), así que no necesita 3:1 contra el tinte.
- En las alertas el título va en #0F172A y el texto en #334155 (≥ 10:1); el color vive en la barra izquierda de 4 px y en el círculo del ícono.

En `main.css`:

```css
:root, .light {
    --ui-success: var(--ui-color-success-700);   /* antes 800 */
    --ui-warning: var(--ui-color-warning-700);   /* antes 800 */
    --ui-info: var(--ui-color-info-700);
    --ui-error: var(--ui-color-error-700);
    --ax-success-fondo: #dcfce7; --ax-success-texto: #15803d; --ax-success-punto: #22c55e; --ax-success-alerta: #f0fdf4;
    --ax-warning-fondo: #fef3c7; --ax-warning-texto: #b45309; --ax-warning-punto: #f59e0b; --ax-warning-alerta: #fffbeb;
    --ax-error-fondo:   #fee2e2; --ax-error-texto:   #b91c1c; --ax-error-punto:   #ef4444; --ax-error-alerta:   #fef2f2;
    --ax-info-fondo:    #e0f2fe; --ax-info-texto:    #0369a1; --ax-info-punto:    #0ea5e9; --ax-info-alerta:    #f0f9ff;
    --ax-neutral-fondo: #f1f5f9; --ax-neutral-texto: #475569; --ax-neutral-punto: #64748b; --ax-neutral-alerta: #f8fafc;
}
.dark {
    --ax-success-fondo: color-mix(in oklab, #22c55e 16%, var(--ax-tarjeta)); --ax-success-texto: #4ade80; --ax-success-punto: #4ade80; --ax-success-alerta: color-mix(in oklab, #22c55e 10%, var(--ax-tarjeta));
    /* … igual con #f59e0b/#fbbf24, #ef4444/#f87171, #0ea5e9/#38bdf8, #94a3b8/#cbd5e1 */
}
```

En `app.config.ts`: `colors.info: 'sky'`; en `badge`, `compoundVariants` para `variant: 'subtle' | 'soft'` de cada color con `bg-(--ax-<c>-fondo) text-(--ax-<c>-texto) ring-0` y el ícono `text-(--ax-<c>-punto)`; en `alert`, `variant: 'subtle'` con `root: 'bg-(--ax-<c>-alerta) ring-0 shadow-[inset_4px_0_0_var(--ax-<c>-punto)]'`, `title: 'text-highlighted'`, `description: 'text-toned'` e `icon: 'text-(--ax-<c>-texto)'`. Ninguna pantalla cambia: los 546 badges y 403 alertas toman el tema.

## Patrones de agrupación (reglas propuestas)

1. **Un solo nivel de tarjeta.** La página tiene islas. Dentro de una isla no hay otra caja con borde: los subgrupos son secciones separadas por una línea (`border-t border-(--ax-borde)`) con su encabezado, y los indicadores son paneles grises sin borde (`bg-(--ax-panel) rounded-xl`). **Esto cambia tableros aprobados** (`NuevoClienteFicha`, `OperServicioFicha`, `OperConfig*`, `PlanCajas` dibujan tarjetas con borde dentro de la tarjeta de pestañas): si el PM lo aprueba, se corrigen los tableros en la misma PR.
2. **La tabla va dentro de su tarjeta, sin otra caja.** El tema deja de dar caja a la tabla (`table.root` sin `bg`, `ring`, `rounded` ni sombra); la cabecera gris va de borde a borde. Una tabla suelta en la página va dentro de un `UCard` con `body: 'p-0'`. Una tabla que es parte de un grupo nunca lleva su propio título de grupo.
3. **Encabezado de grupo.** Título corto (12 px, versalitas) a la izquierda y su acción a la derecha en la misma fila (`ConfiguracionBloque` ya lo hace; se le quita el borde).
4. **Centrado.** Vacíos, cargas y errores, centrados en el área del grupo (vertical y horizontal) con `UEmpty` y la altura del área, nunca con un `py-10` suelto. Los datos se alinean a la izquierda y las cifras a la derecha.
5. **Orden fijo.** Encabezado › avisos › filtros › contenido › paginación, en la página y en cada tarjeta.
6. **Ancho.** Una tabla nunca es más ancha que su tarjeta: lo que no cabe se esconde por ancho (`hidden xl:table-cell`) o pasa a la vista rápida. Se prueba en 1280 con la vista rápida abierta y en 390.
7. **Hover = clic.** Solo las filas que hacen algo al clic cambian de fondo y muestran la mano (`cursor-pointer`).

## Confirmaciones

Corrección del PM (30 nov): el problema no es confirmar de más sino de menos. El panel ya tiene las dos piezas: `ConfirmacionModal` (20 archivos) y `AccionMotivoModal` (36), y casi todas las acciones con motivo pasan por ellas (suspender, retirar, reactivar, desconectar, anular factura, pago, nota de crédito y compra, revertir asiento, reabrir mes, cerrar ejercicio, rotar conexión, eliminar router y servicio, revocar tokens, desvincular Telegram). Estas **no** confirman hoy y deberían:

| # | Acción | Dónde | Qué hace al clic | Nivel propuesto |
| --- | --- | --- | --- | --- |
| C1 | «Generar las del mes» | `pages/facturas/index.vue:346` → `generarDelMes` (`:211`) | Emite las facturas de todo el periodo | 1, con empresa, servicios, total y si certifica |
| C2 | «Certificar» / «Certificar (opcional)» | `components/DteDocumento.vue:210` → `certificar` (`:123`) | Manda la factura a la SAT; luego solo se anula | 1, con número, cliente y total |
| C3 | «Aprobar y registrar» (borrador de asiento) | `components/LibroBorradorDetalle.vue:230` → `aprobar` (`:49`) | Escribe en el libro inmutable | 1, con fecha, cuentas y monto |
| C4 | «Aprobar y registrar el pago» | `components/ComprobanteRevision.vue:719` → `aprobar` (`:195`) | Registra el pago y puede reactivar el servicio | 1 compacta (Enter confirma, para no frenar la revisión en serie de la decisión 13); el resumen dice monto, cliente y si se reactiva |
| C5 | «Quitar contacto» | `components/ClienteContactos.vue:186` → `quitar` (`:73`) | Quita el contacto y sus permisos; sale a Iris | 1, con nombre y servicios a su cargo |
| C6 | «Instalar paquete» / «Actualizar a …» | `components/FiscalGeneral.vue:200` → `actualizarPaquete` | Cambia impuestos y parámetros fiscales de la empresa | 1, con qué versión y desde cuándo rige |
| C7 | «Apagar» instancia de SmartOLT | `pages/configuracion/integraciones/smartolt/[id]/index.vue:245` → `cambiar` (`:64`) | Deja de cortar y reconectar cable por esa instancia | 1 al apagar; encender no confirma |
| C8 | «Automático» (aplicar reglas a un extracto) | `pages/bancos/extractos/[id].vue:528` → `aplicarReglas` (`:177`) | Concilia en lote todas las líneas que coinciden | 1, con cuántas líneas y cuánto dinero |
| C9 | «Quitar logo» / «Quitar fondo» | `pages/configuracion/apariencia.vue:320` → `quitar` (`:111`) | Borra el archivo; el portal se queda sin logo | 1 corta (o 0 con «Deshacer» si se guarda el anterior) |
| C10 | Guardar «Cambiar plan», router o IP del servicio | `components/ServicioEditar.vue:282` (`@submit="enviar"`) | Desconecta al cliente (Disconnect por `servicio.config_cambiada`) | 1 solo cuando cambia algo de red: «El cliente se desconecta unos segundos» |
| C11 | «Conciliar» una línea | `pages/bancos/extractos/[id].vue:513` → `conciliar` (`:157`) | Concilia la línea con lo elegido | 0: es la acción principal de esa pantalla y se anula con motivo; el botón dice el monto («Conciliar Q 450.00») |
| C12 | Eliminar router, servicio o instancia | `EliminarRegistroModal.vue`, `smartolt/[id]/index.vue:664` | Ya confirman, pero con un clic más | Subir a 3: escribir el nombre (`RB-Centro`, `S-000412`) |

### Regla única

| Nivel | Cuándo | Cómo se ve |
| --- | --- | --- |
| **0 · Sin confirmar** | Se deshace igual de fácil: interruptores, favoritos, filtros, orden, quitar de una lista que aún no se guardó, la acción principal de una pantalla que ya es el resumen (Cobrar en el POS, Conciliar). | Actúa al momento; si cambió algo guardado, el aviso trae «Deshacer». |
| **1 · Confirmar** | Mueve dinero o el estado de muchos, sale del sistema (SAT, router, Iris) o no se deshace con un clic. | `ConfirmacionModal`: título en pregunta con el verbo («¿Generar las facturas de noviembre?»), resumen en pares (cliente, monto, cuántos, empresa), una línea con la consecuencia y el botón con el mismo verbo y el número («Generar 412 facturas»): primario, o **rojo** si destruye. «Volver» a la izquierda. |
| **2 · Confirmar con motivo** | Anular, retirar, suspender, cortar, revertir, rechazar, desconectar, cancelar, revocar, desactivar algo con historial. El motivo queda en la auditoría. | `AccionMotivoModal` con el mismo resumen arriba; botón rojo con el verbo («Anular factura»). |
| **3 · Escribir para confirmar** | Afecta un periodo o la empresa entera y no tiene reverso simple: cerrar ejercicio, eliminar router/servicio/instancia, rotar la conexión WireGuard, desactivar una empresa. | Nivel 2 + «Escriba *2026* / *RB-Centro* para confirmar»; el botón se habilita al coincidir. Ya existe en `CerrarEjercicioModal`, `BloqueoDuroModal` y `CarteraCastigoModal`. |

Cambios a las piezas: `ConfirmacionModal` y `AccionMotivoModal` reciben `resumen?: { etiqueta: string, valor: string }[]` (se dibuja como el panel gris del tablero) y `escribir?: string` (nivel 3). Así las 12 correcciones son de una línea cada una en su pantalla.

## Lista priorizada de correcciones

### Solo tema (`app.config.ts` y `main.css`): arreglan todo el panel de una vez

| # | Archivo | Qué cambiar | Resuelve |
| --- | --- | --- | --- |
| T1 | `app.config.ts:81` + `main.css` (`--ax-pestana-activa`) | Pestañas segmentadas de tema (bloque de arriba): `defaultVariants` neutral/pill y `compoundVariants` que reemplaza `bg-inverted`. | Punto 3: fondo negro y esquinas negras en 8 pantallas. |
| T2 | `main.css:33-36` + tokens `--ax-<estado>-*`; `app.config.ts:10-11, 33` | Paleta viva: estados a 700 en claro, tinte 100, punto 500; `info: 'sky'`; `badge.compoundVariants` para `subtle`/`soft`. | Punto 3: etiquetas apagadas (546). Botón «Cobrar» a #15803D. |
| T3 | `app.config.ts` (`alert`, nuevo) | `variant: 'subtle'`: fondo 50, barra de 4 px, título neutro, ícono en el tono. | Punto 3: alertas apagadas (403). |
| T4 | `app.config.ts:62, 65` | `table.root` sin `bg`, `ring`, `rounded` ni sombra; `tbody` con hover y `cursor-pointer` solo en `tr[data-selectable=true]`. | Punto 7 (tabla como otro grupo) y punto 6 (filas que parecen clicables). |
| T5 | `main.css:180-182` | `[data-menu-contextual]` deja de poner `cursor: context-menu`; la fila seleccionable lleva `pointer` (el menú contextual sigue con clic derecho). | Punto 6: el puntero anunciaba una ventana. |
| T6 | `main.css` `@theme` y `--ax-radio*` | `--ax-radio-isla: 1.375rem` y `--ax-radio: 0.75rem`; escala `text-mini`, `text-meta`, `text-cifra`; tres anchos de modal con nombre. | Radios de 12/16/22 px mezclados, 113 textos y 106 medidas arbitrarias (se cambian por pantalla, después). |

### Por pantalla

| # | Archivo | Qué cambiar | Resuelve |
| --- | --- | --- | --- |
| P1 | `pages/servicios/index.vue:126-131` (y `pages/facturas/index.vue`, columnas) | Router y Direcciones desde `xl` (`SOLO_ESCRITORIO` → nuevo `SOLO_XL`); con la vista rápida abierta, esconder también Direcciones. En 390, sin columnas ocultas que ensanchen la fila (763 px hoy). | Punto 6: Estado cortado y acciones fuera de la vista; vista rápida encima. |
| P2 | Las 27 `UTabs` con `:ui` (lista en §Tabs) y `pages/index.vue:386` | Borrar el `:ui` que repite el tema; `cuentas-bancarias.vue:120` y `libros/index.vue:459` a segmentadas. Unificar los 5 envoltorios en `Pestanas`. | Punto 3. |
| P3 | `components/ConfiguracionBloque.vue` (borde) y `pages/configuracion/fiscal.vue:56-93` | Bloque sin borde: sección con línea arriba. `FiscalFeriados.vue:184`, `FiscalFrases.vue:158` sin caja propia. | Punto 7: tres cajas en Ajustes (y todas las pantallas `OperConfig*`). |
| P4 | `components/ClienteResumen.vue:204, 269` y el resumen de `pages/servicios/[id]/index.vue` | Indicadores y «Servicios»/«Actividad» como paneles grises sin borde dentro de la tarjeta de pestañas. | Punto 7 en las dos fichas. |
| P5 | `pages/caja/efectivo.vue` (nodos del camino del efectivo, `:852` tabla en grid) | Nodos como paneles sin borde; la tabla de movimientos como `UTable` a sangre. | Punto 7 y tabla hecha con `div`. |
| P6 | Confirmaciones C1–C10, C12 | Una línea cada una con `ConfirmacionModal`/`AccionMotivoModal` y su `resumen`. | Punto 7 corregido por el PM. |
| P7 | `components/ConfirmacionModal.vue`, `components/AccionMotivoModal.vue` | Props `resumen` y `escribir`. | Base de P6. |
| P8 | `pages/configuracion/fiscal.vue:37` | La alerta «Elige una empresa» se recorta: quitar el alto fijo del contenedor. | Contenido cortado. |
| P9 | `pages/caja/index.vue` (vacío de la tabla de cierres) y demás `empty: 'py-10'` | `UEmpty` centrado en el alto del área. | Contenido no centrado. |
| P10 | 7 tablas con `div` y grid (§Lo que reportó el PM) | `UTable` (o `role="table"` si el diseño de fila lo impide). | Semántica y consistencia de tablas. |
| P11 | `components/ContaAntiguedad.vue:23-27`, `ComprobanteArchivo.vue:59` | Paleta cruda a `--viz-*` y tokens. | Token coverage. |

### Top 10, en orden

1. T1 · pestañas segmentadas en el tema.
2. T2 · paleta viva de estados (badges y botón «Cobrar»).
3. T3 · alertas con barra de color.
4. P6 + P7 · las 12 confirmaciones que faltan, con resumen y verbo.
5. T4 · tabla sin caja propia y hover solo si hay clic.
6. T5 + P1 · Servicios: puntero correcto y tabla que cabe con la vista rápida.
7. P3 · Ajustes sin tarjeta dentro de tarjeta.
8. P4 · fichas del cliente y del servicio sin tarjetas internas.
9. P2 · borrar los `:ui` de pestañas y unificar los 5 envoltorios.
10. T6 · radios y escala tipográfica con nombre.

## Preguntas al PM

1. ¿Aprueba la paleta viva (tabla de arriba), incluido que «información» pase de azul a celeste para no confundirse con el índigo?
2. ¿Aprueba las pestañas segmentadas como único estilo, también en pantallas que hoy usan subrayado?
3. ¿Aprueba «un solo nivel de tarjeta»? Cambia tableros ya aprobados (fichas del cliente y del servicio, Ajustes, Cajas y efectivo): se corrigen los tableros en la misma PR.
4. ¿Aprueba la regla de 4 niveles de confirmación y la lista C1–C12? En C4 (aprobar comprobantes en serie), ¿confirmación compacta con Enter, o sin confirmar porque la pantalla ya es el resumen?
5. Punto 6: ¿en qué navegador y ancho vio que la vista rápida no aparecía? Con fixtures abre siempre; con el backend real puede haber algo más.
