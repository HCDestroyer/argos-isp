---
orden: 7
pantallas:
    - /red/acceso
    - /red/acceso/olts#olt-puertos-y-vlan
    - /red/acceso/movimientos/[id]#movimiento-de-un-punto-de-acceso
---

# Red de acceso

Por dónde llega cada cliente: OLT → puerto PON → VLAN → servidor PPPoE → red. Sirve para ordenar y filtrar; ArgosIsp no se conecta a las OLT.

## Quién la usa

- Ver la pantalla: `red_acceso.ver` (`admin`, `soporte`, `tecnico`).

## Qué ves

Tres columnas:

1. **OLT:** cada OLT registrada y «Sin OLT» para lo que no cuelga de ninguna.
2. **Puertos:** los puertos PON de la OLT elegida, con sus VLAN y cuántos clientes tiene cada una.
3. **Camino:** para cada VLAN del puerto elegido, el servidor PPPoE y la red por la que salen sus clientes.

Lo **adoptado** (lo que ya estaba configurado en el router y ArgosIsp no toca) va aparte. Para que ArgosIsp lo administre, usa «Tomar control» en la [ficha del router](ficha-del-router.md#red-de-acceso).

## OLT, puertos y VLAN

La pantalla **OLT y VLAN** lista las OLT con su marca y modelo, sus puertos PON y las VLAN de cada puerto, con el servidor PPPoE y la red por la que salen. Desde aquí puedes **Agregar OLT** a mano, **Traer de SmartOLT** o **Detectar en un router** lo que ya está configurado. Si no se pudo leer un router, lo dice arriba y sus VLAN no aparecen.

## Movimiento de un punto de acceso

Cuando un punto de acceso (antena) se mueve a otro router, su movimiento tiene su propia pantalla: qué servicios se movieron, cuáles no (con **Reintentar los fallidos**), los que quedaron con **IP pública pendiente**, la limpieza pendiente del router anterior y el historial del punto. Mientras el movimiento corre, la pantalla se actualiza sola. **Descargar (CSV)** baja la lista de servicios con su resultado.

## Relacionado

- [Ficha del router: red de acceso](ficha-del-router.md#red-de-acceso)
- [Direcciones IP](direcciones-ip.md)
