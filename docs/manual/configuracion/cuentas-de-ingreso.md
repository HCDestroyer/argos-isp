---
orden: 5
pantallas:
    - /configuracion/cuentas-ingreso
---

# Cuentas de ingreso

A qué cuenta del libro va lo que se cobra: «la instalación va a esta cuenta», «el IPTV a esta otra». Cada empresa tiene las suyas, también para los planes que se comparten entre empresas.

## Quién la usa

- **Ver:** `libro.ver`. **Cambiar:** `libro.asignar_cuentas` (admin y contabilidad); sin él todo se ve de solo lectura.
- **Crear una subcuenta desde aquí:** además `libro.crear_cuenta`.

Se llega desde **Ajustes → Facturación y cobro → Cuentas de ingreso**. Con «Todas las empresas» pide elegir una (arriba, junto al «?»).

## Lo ya facturado no cambia

El aviso de arriba lo dice siempre: **solo cambia lo que se facture desde ahora**. Cada línea de factura guarda su cuenta al emitirse y el libro no se edita; una nota de crédito de una factura vieja usa la cuenta de esa factura.

## Qué ves

- **La de siempre:** una cuenta por tipo de cobro (mensualidad de internet, de cable y de IPTV, servicios adicionales y conceptos de cargo) con cuántos la siguen. Cable e IPTV dicen «Falta la cuenta del contador» mientras sigan con la de internet. Abajo, **Fijas del sistema** con candado (mora, promoción de velocidad, cargo que no se factura, descuentos, sobrantes y lealtad): no se cambian aquí.
- **Planes, Conceptos de cargo y Adicionales:** cada uno con su cuenta, «Propia» (con quién y cuándo la cambió) o «La de siempre». Un combo tiene una cuenta por parte (Internet, IPTV…). Hay buscador y el filtro Todos · Con cuenta propia · La de siempre. Un concepto que no se factura va siempre a la cuenta interna 4.3.01.

## Acciones

### Cambiar una cuenta

- **Dónde:** **Cambiar** en la fila.
- **Qué pide:** «Usar la de siempre» u «Otra cuenta», con un buscador de las cuentas que se pueden usar (las de 4.1 que no son del sistema, del plan de cuentas y de la empresa por separado). En un combo eliges primero la parte.
- Se guarda sin confirmar: abajo aparece «… va a 4.1.09 desde la próxima factura» con **Deshacer**.
- **Si la cuenta no está:** «Crear una subcuenta en 4.1» abre el nombre en la misma ventana; **Crear y usar** la crea (con el siguiente número libre, solo para esta empresa) y la asigna.
- **Errores:** una cuenta inactiva o de otra empresa no se guarda y lo dice en la ventana. Si otra persona la cambió mientras tanto, abajo dice «No se guardó» con **Volver a cargar**.

### Varios planes a la vez

Marca las casillas de los planes: abajo aparece «N planes elegidos» con **Cambiar cuenta** y **Usar la de siempre**. En un combo, todas sus partes van a la cuenta elegida.

## Relacionado

- [Conceptos y adicionales](plantillas-y-conceptos.md)
- [Libro contable](../contabilidad/libro.md)
