---
orden: 7
pantallas:
    - /constancias
    - /constancias?pestana=por-recibir#constancias-por-recibir
---

# Constancias de retención

Las constancias de las retenciones de IVA e ISR: las que te entregan los clientes al pagarte y las que tú emites a tus proveedores en una compra.

Está en **Finanzas → Compras → Constancias de retención**.

## Quién la usa

- Ver: `compras.ver` (**admin**, **contabilidad** y **lectura**).
- Registrar la constancia de una compra: `compras.registrar`, desde la ficha de la compra.

## Qué ves

Filtra por dirección (**Recibidas de clientes**, **Emitidas a proveedores** o ambas) y por impuesto (**IVA**, **ISR** o ambos).

Cada fila muestra la fecha, el número de constancia y:

- En las emitidas: «A» el proveedor, con enlace a su compra.
- En las recibidas: «De» el cliente, con el número de pago.
- «Su compra se anuló» o «Su pago se anuló» si el documento ya no está vigente.
- El monto.

## Acciones

Esta pantalla solo consulta. La constancia de una retención emitida se registra desde su compra: ver [Compras → Registrar la constancia de retención](../compras-y-activos/compras.md#registrar-la-constancia-de-retencion).

| Mensaje                            | Qué hacer                                  |
| ---------------------------------- | ------------------------------------------ |
| La retención ya tiene constancia   | Nada; búscala en esta lista                |
| Ese número de constancia ya se usó | Revisa el número; cada constancia es única |

## Constancias por recibir

La pestaña **Por recibir** (con su contador en rojo) muestra las retenciones de clientes que pagaron sin traer su constancia. La factura ya está pagada completa; mientras no llegue la constancia, esa retención no se usa en la declaración. Cuenta en el mes en que la marcas recibida.

- Filtros por estado (**Por recibir**, **Recibidas**, **Anuladas**, **Todas**) e impuesto (IVA, ISR).
- Cifras: lo que falta por recibir (IVA e ISR), las que tienen **más de 30 días** (en ámbar) y las recibidas en el mes.
- Los días desde el pago se ponen en ámbar a partir de los 30. El Panel financiero también avisa desde los 30 días.

### Marcar una constancia recibida

Con `constancias.marcar_recibida`: **Marcar recibida**, escribe el número de la constancia y su fecha (hoy si la dejas vacía). El monto es el que se retuvo en el pago. Si el número ya está registrado en otra constancia, se marca el campo y no se guarda. También se puede hacer desde el teléfono. Si el pago se anula, la constancia por recibir se anula con él.

## Relacionado

- [Compras](../compras-y-activos/compras.md)
- [Declaraciones](./declaraciones.md): retenciones de IVA e ISR.
