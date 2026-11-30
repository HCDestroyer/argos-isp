---
orden: 3
pantallas:
    - /reportes/recibos
---

# Cobros en cajas sin factura

Los **recibos de pago**: lo cobrado en cajas sin factura y los cargos que no se facturan. Estos cobros no van a la SAT ni a la declaración.

## Quién la usa

- **Ver:** `contabilidad.ver_cuentas_internas`. Sin ese permiso el reporte no aparece en Reportes.

Se llega desde **Reportes → Ingresos y clientes → Cobros en cajas sin factura**.

## Qué ves

- **Pestañas:** Todos, Caja sin factura y Cargos que no se facturan.
- **Filtros:** cliente, periodo (de fábrica, el mes en curso) y caja.
- **Columnas:** número de recibo, fecha, caja, cliente, qué pagó, por qué, monto y estado (**Vigente** o **Anulado**). Un recibo anulado sale tachado y no suma.
- **Abajo:** cuántos se muestran, del número al número y si van sin saltos (la numeración es por empresa), y la **suma de lo mostrado** sin anulados.
- **Exportar** descarga en CSV lo que se muestra.

## Un recibo

Toca un recibo: monto, si está vigente o anulado, cliente, caja, quién cobró, cómo pagó, el pago y las facturas que pagó. **Carta** y **80 mm** abren el recibo para imprimirlo.

## Relacionado

- [Cobrar](../cobros/cobrar.md#recibo-de-pago)
- [Facturas](../facturacion/facturas.md#pagada-con-recibo-pagada-recibo-n)
