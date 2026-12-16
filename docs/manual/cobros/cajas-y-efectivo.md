---
orden: 3
pantallas:
    - /caja/efectivo
---

# Cajas y efectivo

Aquí ves dónde está cada quetzal en efectivo y quién lo tiene: en las cajas de cobros, en custodia, en la caja chica o en camino al banco. También recibes el efectivo que te entrega un cajero, depositas lo que tienes en custodia y llevas la caja chica (gastos con comprobante, reposición y conteo).

## Quién la usa

- **Ver:** `cajas.ver`. Sin `cajas.ver_custodia` solo ves tu custodia y tus entregas.
- **Recibir una entrega («Recibí»):** `cajas.recibir_entrega` (`admin`, `contabilidad`). **«No lo recibí»:** `cajas.rechazar_entrega`.
- **Depositar tu custodia:** `cajas.depositar`.
- **Anular un depósito:** `cajas.anular_deposito` (`admin`, `contabilidad`). Sin él ves los depósitos y el aviso «Solo puedes ver».
- **Caja chica:** registrar gasto `caja_chica.registrar_gasto`; reponer `caja_chica.reponer`; contar `caja_chica.contar`.
- **En camino al banco:** necesita `bancos.ver`; sin él, el indicador dice «Sin acceso».

Se llega desde **Finanzas → Bancos → Cajas y efectivo**.

## Qué ves

- **Cuatro indicadores:** en cajas de cobros, en custodia, en caja chica y en camino al banco. Cada uno tiene su «?» con qué es y cómo se calcula. Si uno no se pudo leer, dice «No se pudo leer» con «Reintentar» y el total «Efectivo fuera del banco» queda en «—».
- **Camino del efectivo:** el efectivo solo se mueve por cuatro caminos: **entrega** (caja de cobros → custodia, al cerrar el turno), **depósito** (custodia → banco, con boleta), **reposición** (custodia o banco → caja chica, por lo gastado) y **gasto** (caja chica → gasto, con comprobante). La lista muestra cada uno con su número (`E-`, `D-`, `R-`, `G-`), de dónde a dónde, cuándo, el monto y su estado.
- **Caja chica:** siempre se cumple «efectivo + comprobantes sin reponer = fondo fijo». Ves los gastos que aún no se reponen, la encargada, el fondo, la última reposición y el último conteo. Se avisa para reponer al bajar del 30 % del fondo.
- **Custodia y depósitos** (en el teléfono, **Recibir**): quién tiene efectivo, cuánto, desde cuándo y si pasa del plazo o del tope (solo avisa, no bloquea), y las entregas que siguen a nombre del cajero porque nadie dijo «Recibí».
- **Depósitos** (debajo de la custodia, con `bancos.ver`): tres cifras (en camino al banco, los que llegaron al banco este mes y los anulados del mes) y la lista con fecha, boleta y cuenta, de dónde salió el efectivo (la custodia de una persona o el turno de una caja), monto y estado: «En camino al banco» (cian), «Diferencia por aprobar» (ámbar: el banco mostró otro monto y esa diferencia espera aprobación en la conciliación), «En el banco» (verde, ya conciliado) o «Anulado» (gris, tachado, con quién y el motivo). Un depósito de un turno dice de quién era el turno («Turno de Karla Ruiz»). «Ver el asiento en el libro» abre directo su asiento. La lista muestra los **vigentes**; los anulados no se borran y se ven con el filtro **Anulados** (o **Todos**). En el teléfono solo hay Vigentes y Anulados; toca un depósito para ver su detalle.
- **Cajas:** todas las cajas de la empresa con para qué es (**Cobros** o **Caja chica**), si da factura (**Con factura** o **Sin factura**), a cargo de quién, quiénes la usan, su fondo (el de la empresa o uno propio) y cómo imprime (ticket de 80 mm o carta). Debajo del nombre, el estado: «Turno abierto desde 08:05» o, si está cerrada, cuándo se cerró por última vez («Cerrada · ayer 18:10»). Reemplaza el panel «Cajas e impresión» de la pantalla Caja. El efectivo de cada caja está siempre a nombre de una persona: el cajero del turno o el encargado de la caja chica.

## Acciones

### Recibir una entrega

Cuenta el efectivo y escribe cuánto contaste. Si es distinto de lo entregado, escribe el motivo: la diferencia queda a cargo de quien entregó. Al confirmar, el efectivo pasa a tu nombre hasta que lo deposites. Si no lo recibiste, usa **No lo recibí** y explica por qué.

### Depositar lo que tienes en custodia

Escribe el monto (no puede pasar de lo que tienes), la boleta, la cuenta y la fecha. El depósito queda «en camino» hasta que se concilia con el estado de cuenta.

### Anular un depósito

En el menú «⋯» del depósito (en el teléfono, en su detalle, con el botón de abajo), **Anular depósito**. Se anula solo mientras el banco no lo muestra: si ya está conciliado, la opción aparece apagada con el motivo y primero se anula esa conciliación. Confirma con el motivo (obligatorio, queda en la bitácora). Al anularlo:

- el efectivo vuelve a quien lo tenía (su custodia o el turno de la caja) y deja de estar «en camino al banco»;
- la boleta queda libre para registrar el depósito correcto;
- en el libro queda un asiento de reverso con fecha de hoy; el original no se borra.

Si al confirmar el banco ya lo mostró, sale «No se anuló: el banco ya lo muestra.» y nada cambia. Tampoco se anula un depósito que salió de un turno ya cerrado (se corrige con un asiento de ajuste). Mientras una diferencia por aprobar lo usa, «Anular depósito» aparece apagado: primero se aprueba o se rechaza esa diferencia.

### Registrar un gasto de caja chica

Monto, tipo de gasto, en qué se gastó y el comprobante (foto o PDF), que es obligatorio. No hay tope por gasto: el único límite es el efectivo de la caja. Si trae factura a nombre de la empresa, márcalo y regístralo después como compra para aprovechar el IVA.

### Reponer la caja chica

Se repone siempre por lo gastado, desde tu custodia o desde el banco, nunca desde una caja de cobros. Los comprobantes quedan sellados como «repuestos».

### Configurar una caja (con o sin factura)

- **Permiso:** `cajas.editar`.
- **Dónde:** pestaña **Cajas**, toca la caja (en el teléfono, la flecha de la fila).
- **¿Esta caja da factura?:** **Con factura** (cada cobro se certifica en la SAT) o **Sin factura** (cada cobro entrega un **recibo de pago** con número de la empresa y no va a la SAT). Si la empresa tiene la factura electrónica obligatoria, un aviso lo recuerda. Si la empresa certifica sus facturas al emitirlas, el aviso agrega que esa caja solo cobra cargos que no se facturan (sus facturas ya están certificadas).
- **Quiénes pueden usarla:** todos los que tienen permiso de caja, o **solo estas personas**. Al marcarla sin factura se sugiere «Solo estas personas» con la cajera ya puesta. Contabilidad y el dueño la ven siempre.
- **Cajera asignada** (en la caja chica, **Encargado**).
- **Qué pasa:** al guardarla como sin factura, una ventana corta lo confirma: desde ahora sus cobros entregan recibo; lo ya cobrado no cambia. «Con o sin factura» solo se cambia con el **turno cerrado**; con el turno abierto dice «No se guardó nada». Si otra persona la cambió mientras la editabas, también lo dice: ciérrala y ábrela otra vez.
- **Una factura se cobra completa en un solo tipo de caja.** Una factura que ya tiene un abono en una caja con factura, o que ya está certificada, no se puede cobrar en una caja sin factura; los **cargos que no se facturan** se cobran en cualquier caja.

### Crear una caja

- **Permiso:** `cajas.crear`.
- **Dónde:** pestaña **Cajas** → **Nueva caja** (también desde **Caja → Más → Nueva caja**).
- **Qué pide:** **Nombre** (único en la empresa), **Empresa**, **¿Para qué es?** (Cobros o Caja chica), **¿Da factura?**, el **fondo** (el de la empresa, de [Ajustes › Cajas y efectivo](../configuracion/cajas-y-efectivo.md), o uno propio), el **cajero** (opcional en cobros) o el **encargado** (obligatorio en la caja chica) y quiénes la usan.
- **Qué pasa:** Argos le abre su cuenta en el libro. El tipo, la empresa y el fondo no se cambian después.

### Contar la caja chica

Contabilidad puede contarla sin aviso. Si falta o sobra, el motivo es obligatorio y la diferencia queda a cargo de la encargada; la siguiente reposición la cubre.
