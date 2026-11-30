---
orden: 5
pantallas:
    - /configuracion/plantillas-conceptos
---

# Conceptos y adicionales

Lo que se puede cobrar aparte de la mensualidad: los **conceptos de cargo** (instalación, reconexión, equipo…) con su cuenta de ingreso, si llevan IVA y si **se facturan**, y los **adicionales** del servicio (con el tipo «IP pública»).

## Quién la usa

- **Ver:** `facturas.ver` (conceptos) o `adicionales.ver` (adicionales). Cada pestaña aparece solo si tienes su permiso.
- **Crear o editar un concepto:** `facturas.configurar_conceptos`. **Cambiar «¿Se factura?»:** además `facturas.cargo_no_facturable`.

Se llega desde **Ajustes → Facturación y cobro → Conceptos y adicionales**.

## Qué ves

| Columna               | Qué muestra                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| **Concepto**          | El nombre; «de sistema» si Argos lo usa solo (la instalación).                                  |
| **Tipo**              | Servicio o producto.                                                                            |
| **Cuenta de ingreso** | La cuenta del plan; en uno que no se factura, «4.3.01 Ingresos sin factura».                    |
| **Lleva IVA**         | Sí o No; en uno que no se factura, «No aplica».                                                 |
| **¿Se factura?**      | «Se factura» o «No se factura».                                                                 |

## Acciones

### Nuevo o editar concepto

- **Dónde:** **Nuevo concepto**, o toca un concepto.
- **Qué pide:** nombre, tipo, cuenta de ingreso, si lleva IVA y **¿Se factura?**.
- **Un concepto que no se factura** se cobra con un recibo: no va a la SAT, no lleva IVA y su ingreso va a «Ingresos sin factura» (la cuenta la pone Argos). Úsalo solo para cobros de control. Cambiarlo no toca los cargos ya emitidos.

## Relacionado

- [Facturas](../facturacion/facturas.md#un-cargo-que-no-se-factura-nueva-factura)
- [Cajas y efectivo](../cobros/cajas-y-efectivo.md)
