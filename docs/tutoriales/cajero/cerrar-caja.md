---
orden: 6
---

# Cerrar la caja y cuadrar

Al terminar, tu turno queda cerrado con el efectivo que contaste, el esperado que calculó ArgosIsp y la diferencia, si la hubo.

## Antes de empezar

- Permiso: `cajas.cerrar` (rol `cajero`).
- Termina los cobros del turno. Si vas a depositar efectivo al banco, hazlo antes de cerrar con «Depositar al banco».
- Cuenta todo el efectivo de la caja, **fondo inicial incluido**.

## Pasos

1. Abre **Caja** y toca «Cerrar caja». Es la misma ventana que al abrir, con tres pasos: **Contar → Revisar → Entregar**.
2. **Contar:** pon cuántos billetes y monedas hay de cada uno (con «−» y «+» o escribiendo la cantidad); el total se suma solo. En **Efectivo en caja** ves el fondo inicial (y cómo se abrió el turno), los cobros en efectivo, los depósitos y pagos en efectivo, **Debe haber**, **Contado** y si **Cuadra**, **Falta** o **Sobra**. Toca «Revisar».
3. **Revisar:** lo cobrado por método. Si no cuadra, en «Hay una diferencia de …: explica por qué» elige el motivo (**Faltó cambio**, **Error al cobrar**, **Billete falso** u **Otro**) y escribe la nota; son obligatorios. Toca «Entregar».
4. **Entregar:** en la caja queda su fondo fijo para el turno siguiente y el resto se entrega. Elige a quién (o «Lo deposito yo») y toca «Cerrar y entregar Q …».

![Ventana de cierre de caja con esperado, contado, diferencia, el efectivo contado y el motivo](/capturas/cajero/cierre-caja.png)

## Qué pasa después

- La ventana muestra **Caja cerrada** con las mismas tres cifras que al abrir: **Debía haber · Contaste · Diferencia**, a quién entregaste y lo que queda en la caja. Desde ahí imprimes el corte («Imprimir corte (POS)» o «Carta»), que lleva también cómo se abrió el turno. Si hubo diferencia, el aviso de la esquina sale en ámbar con «Ver el corte».
- El turno pasa a la lista **Turnos de _caja_** con su fondo, esperado, contado y diferencia.
- Si hubo **faltante o sobrante**, ArgosIsp registra el asiento en el libro (faltantes o sobrantes de caja) con tu motivo.
- Los cobros que lleguen después ya no entran a ese turno: para cobrar en efectivo otra vez, hay que abrir la caja.

## Si algo sale mal

| Mensaje                                    | Causa                                           | Qué hacer                                                                  |
| ------------------------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------- |
| «Hay una diferencia de …: explica por qué» | Lo contado no es igual a lo que debe haber      | Vuelve a contar; si sigue, elige el motivo y escribe la nota               |
| «Este turno ya está cerrado»               | Otra persona lo cerró (dice quién y a qué hora) | No se guardó tu conteo; si era distinto, habla con esa persona             |
| «No se pudo leer…» en Efectivo en caja     | No se pudo leer el resumen del turno            | Toca «Reintentar» o cierra igual: ArgosIsp calcula la diferencia al cerrar |

::: warning Un error de cierre no se edita
Si cerraste con un monto equivocado, no se puede cambiar el cierre. Avisa a contabilidad: lo corrigen con un asiento.
:::

## Relacionado

- [Abrir la caja](./abrir-caja.md)
- [Runbook de cierre de caja](../../runbooks/cierre-de-caja.md)
- [Manual de cobros](../../manual/cobros/)
