---
orden: 1
---

# Abrir la caja

Al terminar, tu caja tiene un turno abierto con el efectivo que contaste y ya puedes cobrar en efectivo.

## Antes de empezar

- Permiso: `cajas.abrir` (lo trae el rol `cajero`).
- Ten a mano el efectivo de la caja: lo vas a contar billete por billete. No se escribe el total.

## Pasos

1. Entra al panel. Si tu rol es `cajero`, entras directo a **Caja**; si no, ábrela en el menú.
2. Si tu caja está cerrada, toca «Abrir caja» (en la barra de arriba o en el centro de la pantalla). Desde **Cobrar** la ventana aparece sola si no tienes caja abierta; si tienes varias cajas, elige cuál arriba del conteo.
3. Mira **Efectivo en caja**, a la derecha (arriba en el teléfono): **Debe haber** es lo que dejó el turno anterior (con su número, quién lo cerró y cuándo) o, si es el primer turno de la caja, su fondo fijo.
4. En **Cuenta el efectivo**, pon cuántos billetes y monedas hay de cada uno (con «−» y «+» o escribiendo la cantidad). El panel suma y abajo ves **Contado** con «Cuadra», «Falta» o «Sobra».
5. Si no cuadra, vuelve a contar. Si sigue la diferencia, en «Hay una diferencia de …: explica por qué» elige el motivo (**Faltó al cerrar el turno anterior**, **Se tomó cambio**, **Error al contar** u **Otro**) y escribe la nota. Sin los dos no se puede abrir.
6. Toca «Abrir caja con Q …» (el monto es lo que contaste).

![Caja abierta con el fondo inicial, los cobros en efectivo y el esperado en caja](/capturas/cajero/caja.png)

## Qué pasa después

- La ventana muestra **Caja abierta** con tres cifras: **Debía haber · Contaste · Diferencia**. Toca «Empezar a cobrar».
- Si abriste con diferencia, no se le carga a nadie: queda en el turno, en el corte del cierre («Abrió con − Q 20.00 · Se tomó cambio») y en el libro. El aviso de la esquina sale en ámbar con «Ver el turno».
- Al abrir no se imprime nada: la apertura sale en el corte cuando cierres.
- Desde ahora, cada cobro en efectivo entra a este turno. En la barra de arriba de cualquier pantalla verás «Caja abierta» en verde.
- Al cerrar usas la misma ventana, con los mismos pasos de contar: ver [Cerrar la caja y cuadrar](./cerrar-caja.md).

## Si algo sale mal

| Mensaje                             | Causa                                           | Qué hacer                                                                 |
| ----------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| «Esta caja ya está abierta»         | Otra persona la abrió (dice quién y a qué hora) | No abras otro turno: que esa persona cierre el suyo o avisa al supervisor |
| «No se pudo leer lo que debe haber» | No se pudo consultar el turno anterior          | Toca «Reintentar». Puedes contar igual; el sistema calcula la diferencia  |
| «Hay diferencia: elige el motivo…»  | Lo contado no es lo que debía haber             | Recuenta; si sigue, elige el motivo y escribe la nota                     |
| La caja está inactiva               | La desactivaron                                 | Pide al administrador que la active o te asigne otra                      |
| «No puedes abrir cajas»             | No tienes `cajas.abrir`                         | Pide el permiso; mientras, cobra por transferencia o depósito             |

## Relacionado

- [Cerrar la caja y cuadrar](./cerrar-caja.md)
- [Cobrar una o varias facturas](./cobrar-facturas.md)
- [Runbook de cierre de caja](../../runbooks/cierre-de-caja.md)
- [Manual de cobros](../../manual/cobros/)
