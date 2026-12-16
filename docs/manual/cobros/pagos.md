---
orden: 2
pantallas:
    - /pagos
    - /pagos?pestana=devoluciones#devoluciones-de-saldo
    - /pagos/[id]#detalle-de-un-pago
    - /pagos/[id]/mover#mover-un-pago-a-saldo-a-favor-o-a-otra-factura
---

# Pagos

La lista de todos los pagos recibidos, de cualquier método, y el detalle de cada uno: a qué facturas se aplicó, su asiento y las acciones para corregirlo.

Los pagos se registran en [Cobrar](./cobrar.md), al aprobar un comprobante o solos cuando el cliente paga en línea.

## Quién la usa

- **Ver:** `pagos.ver` (`admin`, `cajero`, `soporte`, `contabilidad`, `lectura`).
- **Anular:** `pagos.anular` (`admin`, `contabilidad`).
- **Cerrar diferencia:** `pagos.cerrar_diferencia` (`admin`, `contabilidad`).
- **Devolver saldo a favor:** `pagos.devolver_saldo`; **anular una devolución:** `pagos.anular_devolucion` (`admin`, `contabilidad`).

Se llega desde **Facturación → Pagos**. Con `pagos.registrar`, el botón «Cobrar» lleva a la pantalla de cobro (con el cliente ya elegido si filtraste por uno).

## Qué ves

Filtros: **cliente**, **método** (incluye «Pago en línea»), **estado**, **caja** (con `cajas.ver`) y fechas **desde / hasta** (días en hora de Guatemala). «Limpiar filtros» los quita.

| Columna     | Qué muestra                                                                            |
| ----------- | -------------------------------------------------------------------------------------- |
| **Pago**    | Número (enlace al detalle) y fecha y hora.                                             |
| **Cliente** | Quien pagó (enlace a su estado de cuenta).                                             |
| **Método**  | El método, la referencia o la caja, e «Importado (histórico)» si vino de otro sistema. |
| **Monto**   | Lo pagado.                                                                             |
| **Estado**  | «Registrado» (verde), «Por verificar» (amarillo) o «Anulado» (gris).                   |

## Detalle de un pago

- **Datos del pago:** monto, comisión (en pagos en línea), método, referencia, banco de origen, cuenta de destino, caja, pasarela, proveedor de cobro y su liquidación (o «Por liquidar»), saldo que quedó pendiente en sus facturas, quién lo registró, anticipo sin aplicar y nota.
- **Facturas pagadas:** cada factura y cuánto se le aplicó. Si está vacía, todo el monto quedó como anticipo (saldo a favor) del cliente.
- **Asientos del libro:** con `libro.ver`.
- Un pago importado de otro sistema dice «Pago histórico de otro sistema, con su fecha original: no pasó por caja ni bancos».

## Acciones

### Anular un pago

- **Permiso:** `pagos.anular`.
- **Dónde:** botón «Anular pago».
- **Qué pide:** el motivo (3 a 500 caracteres). Queda en la bitácora con tu usuario.
- **Qué revierte:**
    - Se registra un **asiento de reverso**. El pago original queda en el historial como «Anulado», con fecha y motivo.
    - Las facturas vuelven a deber lo que este pago cubría. Las que ya habían vencido vuelven a «Vencida».
    - Si con el pago se había cerrado una diferencia pequeña, también se revierte.
    - Si el pago cubría facturas de otros clientes (responsable de pago), se revierte en la cuenta de cada uno.
    - El saldo a favor que tengan el que pagó o los dueños de las facturas se vuelve a aplicar a lo que quedó debiendo.
    - Se vuelven a evaluar los servicios: **pueden limitarse o suspenderse** (la bajada de estado se aplica a la hora de corte de su plantilla). El detalle muestra cómo quedó cada servicio.
- **Lo que no cambia:** si el pago era en efectivo y su turno de caja ya se cerró, ese cierre no cambia; el reverso sale de la caja en el libro. Si era un pago en línea ya liquidado por el proveedor, queda como **contracargo** que la siguiente liquidación descuenta.

::: danger No se puede deshacer
Un pago anulado no se reactiva. Si el pago era bueno, regístralo de nuevo.
:::

### Mover un pago a saldo a favor o a otra factura

Cuando un pago se aplicó a la factura equivocada, no hace falta anularlo. En «Pagos aplicados» de la factura, o en la tabla del detalle del pago, el botón **Mover** abre una página con:

- el resumen del pago, del cliente y de cuánto tiene aplicado esa factura;
- a dónde pasa: **al saldo a favor del cliente** (`pagos.desaplicar`), que se aplica enseguida a sus otras facturas pendientes, o **a otra factura** del mismo cliente y empresa (`pagos.reasignar`), hasta su saldo;
- el monto (de fábrica, todo lo aplicado) y el **motivo**, que queda en la bitácora.

El botón dice el verbo y el monto («Pasar Q 250.00 a saldo a favor»). El pago sigue registrado y la caja no cambia. Si el dinero quedaría a favor mientras esa misma factura vuelve a deber, la API lo rechaza y la página muestra el porqué: pásalo a otra factura o anula la factura con «Anular factura».

### Cerrar una diferencia pequeña

Cuando un cliente paga unos centavos de menos (por redondeo, por ejemplo) y la factura queda con un saldo mínimo.

- **Permiso:** `pagos.cerrar_diferencia`.
- **Dónde:** botón «Cerrar diferencia». Aparece en pagos registrados que dejaron saldo en sus facturas.
- **Qué pasa:** pide el motivo. El saldo pequeño de cada factura se cierra como gasto (diferencias de cobro). No toca el IVA ni el DTE, y las facturas quedan pagadas. El sistema vuelve a evaluar los servicios (puede reactivarlos).
- **Tope:** solo se cierra hasta el tope de la empresa (por defecto Q 1.00; es un parámetro fiscal de la empresa). Si el saldo es mayor, el sistema no lo cierra: cóbralo o emite una nota de crédito.
- Se hace una vez por pago y factura. Anular el pago revierte la diferencia.

## Devoluciones de saldo

La pestaña **Devoluciones de saldo** junta el dinero que se le regresó a los clientes por su saldo a favor, para que contabilidad las vea todas y las anule. Se filtran por **Vigentes**, **Anuladas** o **Todas** y se buscan por cliente o por el número de la transferencia o del cheque; arriba a la derecha está lo devuelto en el mes. Cada fila muestra la fecha, el cliente con su código, cómo se devolvió (transferencia o cheque, con su número), la cuenta de la que salió, el monto, el estado y quién la registró. Al tocar una, la vista rápida muestra quién la registró y cuándo, de dónde salió (el pago, el saldo inicial o la nota de crédito), el motivo y «Anular devolución».

### Devolver saldo a favor

Desde la ficha del cliente: junto a **Saldo a favor** (o en «Más»), **Devolver**. Se devuelve solo lo de la empresa activa. En el panel:

1. **Monto a devolver:** hasta el saldo a favor («Todo» lo llena). Sale primero del excedente más antiguo: pagos, saldos iniciales y notas de crédito.
2. **Cómo se devuelve:** transferencia o cheque.
3. **Cuenta de la que sale:** una cuenta propia de la empresa.
4. **Número** de la transferencia o del cheque, **fecha** (hoy o antes) y **motivo** (obligatorio).

Al revisar, confirma con el resumen («¿Devolver Q 350.00 a …?»). Queda un asiento que baja el anticipo del cliente y sale del banco; los pagos y notas de donde salió ya no se pueden anular sin anular antes la devolución. Si el número ya está registrado en esa cuenta, sale marcado en el campo y no se guarda nada. En el teléfono el formulario va a pantalla completa.

### Anular una devolución

En el menú «⋯» de la devolución (ficha del cliente) o en la vista rápida, **Anular devolución**, con motivo. El dinero vuelve a ser saldo a favor del cliente y se aplica solo a sus facturas pendientes (si tenía un servicio cortado, puede reactivarse). En el libro queda un reverso de hoy. Si el estado de cuenta del banco ya la muestra (conciliada), primero se anula esa conciliación.

## Preguntas frecuentes y errores

**¿Por qué no puedo editar un pago?** Nada que mueva dinero se edita ni se borra. Se anula y se registra de nuevo.

**Pagó de más.** Lo que sobra queda como saldo a favor y se aplica solo a sus próximas facturas. Lo verás como «Anticipo sin aplicar».

| Mensaje o situación                                          | Qué hacer                                                                  |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| «El pago … se aplicó a facturas ya castigadas (…)»           | El pago no se puede anular: contabilidad corrige con un asiento de ajuste. |
| La diferencia supera el tope                                 | No se cierra: cobra el saldo o emite una nota de crédito.                  |
| No hay diferencia que cerrar                                 | Las facturas del pago ya no tienen saldo.                                  |
| El DTE de una factura está en anulación                      | Espera la respuesta de la SAT.                                             |
| «No se encontró el asiento de este pago en el libro diario.» | Avisa a contabilidad.                                                      |

## Relacionado

- [Cobrar](./cobrar.md)
- [Caja](./caja.md)
- [Cobros por liquidar](./cobros-por-liquidar.md)
- [El ciclo de cobro](../../guia/ciclo-de-cobro.md)
