---
orden: 3
pantallas:
    - /caja
---

# Caja

Aquí abres y cierras el turno de tu caja, ves los cobros en efectivo del turno, depositas el efectivo al banco y revisas los turnos anteriores. El paso a paso del día, con qué hacer si no cuadra, está en el [runbook de cierre de caja](../../runbooks/cierre-de-caja.md).

## Quién la usa

- **Ver:** `cajas.ver` (`admin`, `cajero`, `contabilidad`, `lectura`).
- **Abrir turno:** `cajas.abrir` (`admin`, `cajero`). **Cerrar turno:** `cajas.cerrar` (`admin`, `cajero`).
- **Depositar al banco:** `cajas.depositar` (`admin`, `cajero`, `contabilidad`).
- **Recibir lo que entrega una caja («Recibí»):** `cajas.recibir_entrega` (`admin`, `contabilidad`).
- **Crear cajas:** `cajas.crear` (`admin`, `contabilidad`).

Un cajero con el rol acotado a su caja **solo ve y opera esa caja**: no puede abrir, cerrar ni cobrar en otra.

Se llega desde **Accesos directos → Caja**.

## Qué ves

- **Las cajas:** un botón por caja con su nombre, de quién es («Tu caja», el nombre del cajero o «Sin cajero asignado»), la empresa si hay varias, y «Turno abierto» o «Cerrada». Por defecto se elige tu caja.
- **Caja cerrada:** el mensaje «… está cerrada» y los tres pasos: abrir caja, cobrar y cerrar caja.
- **Turno abierto:** «… abierta», el número de turno y desde cuándo, y estos datos:
    - **Fondo inicial**
    - **Cobros en efectivo** y **Efectivo cobrado**
    - **Egresos en efectivo** (gastos pagados con el efectivo de la caja)
    - **Depositado al banco**, con cada depósito y su estado («En tránsito» o «Acreditado»)
    - **Esperado en caja**: fondo + efectivo cobrado − egresos − depósitos. Es **provisional**; el oficial lo calcula el sistema al cerrar.
- **Cobros del turno:** cada pago del turno con su cliente, monto y estado.
- **Turnos:** el historial de la caja con apertura y cierre, fondo, esperado, contado y la diferencia («Cuadra», «Faltante Q …» o «Sobrante Q …»), con el motivo si lo hubo.

Si no se pudieron leer los cobros, egresos o depósitos, no verás un esperado provisional: verás «Sin esperado provisional» con la razón. El sistema calcula el oficial al cerrar de todas formas.

## Acciones

### Crear y administrar cajas

- **Permiso:** `cajas.crear` para crear; `cajas.editar` para marcar una caja sin factura o decir quiénes la usan.
- **Dónde:** **Más → Cajas** o **Más → Nueva caja** llevan a [Cajas y efectivo › Cajas](cajas-y-efectivo.md#crear-una-caja), donde están todas las cajas con su tipo, si dan factura, su fondo e impresión. Cada empresa (NIT) tiene sus propias cajas y cada caja cobra solo facturas de su empresa.

### Abrir caja

Abrir y cerrar usan la misma ventana: arriba la caja, quién y cuándo; a la izquierda el conteo por billete y moneda; a la derecha **Efectivo en caja**; abajo lo contado y el botón con el monto.

- **Permiso:** `cajas.abrir`.
- **Dónde:** botón «Abrir caja» (arriba o en el mensaje de la caja cerrada). También desde **Cobrar** si intentas cobrar en efectivo sin caja abierta; si tienes varias cajas, primero eliges cuál.
- **Debe haber:** lo que dejó el turno anterior (con su número, quién lo cerró y cuándo) o, en el primer turno de la caja, su **fondo fijo**. No se escribe a mano.
- **Qué pide:** **cuenta el efectivo billete por billete y moneda por moneda** (con «−» y «+» o escribiendo la cantidad). El panel suma y muestra **Contado** y si **Cuadra** (verde), **Falta** (rojo) o **Sobra** (ámbar). «Poner en cero» borra el conteo.
- **Si no cuadra:** aparece «Hay una diferencia de …: explica por qué». Elige el motivo (**Faltó al cerrar el turno anterior**, **Se tomó cambio**, **Error al contar** u **Otro**) y escribe una nota; sin los dos no se puede abrir. La caja se abre igual: la diferencia no se carga a nadie, queda en el turno y en el corte de cierre, y deja su asiento en el libro (faltante a gasto, sobrante a ingreso).
- **Qué pasa:** se abre el turno con lo contado («Abrir caja con Q …»). La ventana termina en **Caja abierta** con tres cifras: **Debía haber · Contaste · Diferencia**, y el botón «Empezar a cobrar». Desde ese momento, cada cobro en efectivo en esta caja entra a este turno. Al abrir no se imprime nada: la apertura sale en el corte del cierre.
- **Si ya estaba abierta:** la ventana dice quién la abrió y a qué hora; no se abre otro turno ni se guarda tu conteo.
- **Si sales con algo contado:** «Cancelar» pide confirmar para no perder el conteo.

### Depositar al banco

- **Permiso:** `cajas.depositar`.
- **Dónde:** botón «Depositar al banco», con el turno abierto.
- **Qué pide:** **Monto**, **Boleta** (número del banco), **Cuenta que recibe** y **Fecha** (vacía = hoy; no puede ser futura).
- **Qué pasa:** el dinero sale de la caja y queda **en tránsito** hasta que el extracto del banco lo acredite (ver [Fondos en tránsito](../bancos/fondos-en-transito.md)). Baja el esperado del cierre igual que un egreso. No puede ser mayor que el efectivo del turno.

### Cerrar caja

- **Permisos:** `cajas.cerrar` para cerrar y `cajas.entregar` para entregar el efectivo (`admin`, `cajero`).
- **Dónde:** botón «Cerrar caja». Es la misma ventana que al abrir, con tres pasos: **Contar → Revisar → Entregar**.
- **1. Contar:** el mismo conteo que al abrir, billete por billete. **Efectivo en caja** muestra el fondo inicial (y cómo se abrió: «abriste con − Q 20.00 · Se tomó cambio» si hubo diferencia), los cobros en efectivo, los depósitos y pagos en efectivo, **Debe haber**, **Contado** y si **Cuadra**, **Falta** o **Sobra**. No se escribe el total.
- **2. Revisar:** lo cobrado por método. Si hay diferencia, el mismo bloque que al abrir: motivo (**Faltó cambio**, **Error al cobrar**, **Billete falso** u **Otro**) y nota, obligatorios.
- **3. Entregar:** el fondo del turno siguiente ya no se escribe a mano. En la caja queda su **fondo fijo** (el de la caja o, si no tiene, el `fondo_cobros` de los ajustes de cajas) y **todo lo demás se entrega**:
    - **A una persona** que pueda recibir efectivo (permiso `cajas.recibir_entrega`, por ejemplo contabilidad). La lista de personas sale de **GET /cajas/receptores** y solo trae usuarios activos de la empresa de la caja. El efectivo sigue a tu nombre hasta que esa persona diga **«Recibí»**; entonces pasa a su custodia. Si cuenta distinto, la diferencia exige motivo y queda a cargo de quien entregó. Si no lo recibe, se puede entregar otra vez.
    - **«Lo deposito yo»:** te entregas a ti mismo; se recibe en el acto y el efectivo queda en tu custodia para llevarlo al banco. Solo aparece si los ajustes de cajas de la empresa lo permiten.
- **Qué pasa:** el sistema calcula el esperado oficial: fondo + cobros vigentes del turno − egresos en efectivo − depósitos del turno. Si hay diferencia, deja un asiento en el libro: el faltante va a gasto (faltantes de caja) y el sobrante a ingreso (sobrantes de caja). Se avisa a los responsables. El turno cerrado ya no se puede cambiar.
- **Al terminar:** **Caja cerrada** con las mismas tres cifras que al abrir (**Debía haber · Contaste · Diferencia**), a quién entregaste y lo que queda para el turno siguiente, «Imprimir corte (POS)», «Carta» y «Listo». El corte lleva también cómo se abrió el turno.

::: warning Un turno cerrado no se reabre
Si encuentras un error antes de cerrar, corrígelo primero (anulando el pago mal registrado). Un pago anulado después del cierre no cambia ese cierre: el reverso sale de la caja en el libro.
:::

## Preguntas frecuentes y errores

**El esperado provisional no coincide con el oficial.** El oficial es el que vale. Revisa los egresos y depósitos del turno. Más pasos en el [runbook de cierre de caja](../../runbooks/cierre-de-caja.md).

**Cobro para dos empresas.** Abre una caja en cada empresa. El cobro reparte el efectivo en la caja de cada una.

| Mensaje                                                          | Qué significa y qué hacer                                                                                                                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| «Esta caja ya está abierta»                                      | La ventana dice quién la abrió y a qué hora. No abras otro turno; si esa persona ya no está, que cierre su turno o pide al supervisor que lo cierre. |
| «Este turno ya está cerrado»                                     | La ventana dice quién lo cerró y a qué hora. No se guardó tu conteo; si era distinto, habla con esa persona.                                         |
| «Hay una diferencia de …: explica por qué»                       | Recuenta; si sigue, elige el motivo y escribe la nota (al abrir y al cerrar).                                                                        |
| «No se pudo leer lo que debe haber»                              | Pulsa «Reintentar». Puedes contar igual; al confirmar, el sistema calcula la diferencia.                                                             |
| «Esta empresa ya tiene una caja con ese nombre.»                 | Usa otro nombre.                                                                                                                                     |
| El depósito excede el efectivo del turno                         | Deposita como máximo lo que hay en la caja.                                                                                                          |
| «El turno #… está abierto pero no aparece en la lista de turnos» | Pulsa «Reintentar».                                                                                                                                  |
| 403 al abrir, cerrar o cobrar                                    | La caja no es tuya: pide al administrador que te asigne.                                                                                             |

## Relacionado

- [Runbook: cierre de caja](../../runbooks/cierre-de-caja.md)
- [Cobrar](./cobrar.md)
- [Fondos en tránsito](../bancos/fondos-en-transito.md)
