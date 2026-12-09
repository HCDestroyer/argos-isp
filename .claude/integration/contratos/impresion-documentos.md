# Imprimir facturas y recibos: formato a elegir y sin ventana nueva (diseño)

Estado: **diseño para decisión del PM**. Nada construido. Pedido del PM (2026-12-09): al imprimir una factura o un comprobante de pago se abre otra ventana, y no deja elegir entre ticket y media carta.

## 1. Qué hay hoy (revisado en el código)

| Tema | Hoy |
| --- | --- |
| Formatos | Solo `carta` y `pos_80` (ticket de 80 mm) (`FORMATOS_DOCUMENTO` en `portal/documentos/render.ts`). **No existe media carta** ni ticket de 58 mm |
| Formato por caja | Cada caja recuerda uno para el recibo (`formato_recibo`, de fábrica `pos_80`) y otro para la factura (`formato_factura`, de fábrica `carta`). Lo cambia un administrador de la caja (`cajas.configurar_impresion`) |
| Elegir al imprimir | La **ficha de la factura** sí ofrece «Carta» o «POS 80 mm» con vista previa (`FacturaImpresion.vue`). **El recibo del cobro y del pago no**: salen con el formato fijo de la caja |
| Ventana | «Imprimir» abre el PDF en **otra pestaña** (`utils/abrirPdf.ts`, `window.open`). Algunos recibos ya imprimen en la misma pantalla con `window.print()` y su hoja de estilos de ticket |
| Plantillas | Varias por tipo (`aviso_cobro`, `recibo_cobro`, `nota_credito`), cada una con su formato; la predeterminada de cada formato es la que se usa |

## 2. Propuesta

### 2.1 Más formatos

| Formato | Medida | Uso típico |
| --- | --- | --- |
| `carta` | 215.9 × 279.4 mm | Factura completa (como hoy) |
| `media_carta` (**nuevo**) | 139.7 × 215.9 mm (5.5 × 8.5 pulgadas) | Factura o recibo en hoja cortada o formulario continuo |
| `pos_80` | 80 mm de ancho, largo variable | Ticket (como hoy) |
| `pos_58` (**nuevo**, opcional) | 58 mm de ancho | Impresoras térmicas pequeñas |

Cada formato nuevo necesita su **plantilla base** por tipo de documento (se instalan con el paquete fiscal, editables como las demás). Un formato sin plantilla no se ofrece (ya es así en la ficha de factura).

### 2.2 Elegir al imprimir, en todas partes

- Un solo **botón «Imprimir» dividido**: el principal imprime con el formato por defecto; la flecha despliega los formatos con plantilla (Carta, Media carta, Ticket 80 mm, Ticket 58 mm). Se usa igual en factura, recibo del cobro, recibo del pago, nota de crédito y estado de cuenta. Componente único (`ImprimirDocumento`), no uno por pantalla.
- **Valor por defecto por caja y por tipo:** los dos que ya existen (`formato_recibo`, `formato_factura`) más `formato_nota_credito`; ahora con los cuatro valores. Se administra en la caja, como hoy.
- **Lo último que eligió esa persona** se recuerda en sus preferencias de usuario (no en el navegador) y manda sobre el de la caja, salvo que el administrador lo fije («Formato fijo» en la caja, para quien no deba cambiarlo).

### 2.3 Sin ventana nueva

- **Vista previa en un modal** con el documento, y «Imprimir» lo manda a la impresora **desde la misma pantalla**. Para eso la API devuelve el documento como **HTML** (la misma plantilla que ya genera el PDF) además del PDF, y el panel lo imprime en un marco aislado con `@page { size: … }` según el formato (`80mm auto`, `5.5in 8.5in`, `letter`). Es más fiable que imprimir un PDF incrustado en distintos navegadores.
- El **PDF** queda para descargar, enviar por correo o por Iris, no para imprimir.
- **Si el navegador bloquea la impresión** del marco, se ofrece «Abrir en otra pestaña» como último recurso (lo de hoy), con un aviso claro.
- **Impresión directa sin diálogo** (la caja que no quiere ver el cuadro de impresión): es una opción del navegador del puesto (`--kiosk-printing` en Chrome) y se documenta en el runbook de cajas. No se construye nada propio.

## 3. Cuidados

| Tema | Regla |
| --- | --- |
| Factura certificada (FEL) | Todos los formatos deben llevar lo que exige la representación del DTE (autorización, serie, número, NIT, datos del certificador). **Por confirmar** con el contador y el certificador que media carta y ticket los cumplen; la plantilla base se arma con esos campos |
| Mismos datos en todos los formatos | Las variables de las plantillas son las mismas; un formato nuevo no cambia datos ni montos |
| Márgenes del ticket | Sin márgenes del navegador (`@page { margin: 0 }`) y largo automático; probado en 80 y 58 mm |
| Plantillas de un tipo sin formato | No aparece en el botón; si no hay ninguna, se usa la predeterminada del sistema (como hoy) |
| Permisos | `documentos.ver` para ver las plantillas; imprimir sigue con el permiso de ver el documento. Sin permiso de plantillas se imprime con la predeterminada |
| Auditoría | Imprimir no cambia datos. Reimprimir un recibo fiscal sigue dejando la marca «reimpresión» como hoy, si ya la tiene |
| Pruebas | Prueba visual por formato (capturas del HTML a cada tamaño) y de que `@page` tenga la medida correcta; claro y oscuro no aplica a la hoja impresa |

## 4. Fases

| Fase | Entrega | Criterio |
| --- | --- | --- |
| P1 | Formatos `media_carta` y `pos_58`, plantillas base y `formato_nota_credito` | Cada documento se genera en cada formato con los mismos datos |
| P2 | Endpoint del documento en HTML y `ImprimirDocumento` con vista previa e impresión en la misma pantalla | Sin ventana nueva en factura, recibo de cobro, recibo de pago y nota de crédito |
| P3 | Botón dividido con formatos, «último elegido» por usuario y «formato fijo» por caja | El cajero cambia de ticket a media carta en un clic |

## 5. Decisiones para el PM

1. ¿Media carta y ticket de 58 mm, o solo media carta?
2. ¿El cajero puede cambiar el formato al imprimir, o lo fija siempre el administrador (opción «formato fijo»)?
3. ¿Qué medida de «media carta» usan: 139.7 × 215.9 mm (5.5 × 8.5 pulgadas) u otra?
