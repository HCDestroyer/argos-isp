---
orden: 6
pantallas:
    - /configuracion/respaldos/importar
    - /configuracion/respaldos?pestana=importar
---

# Importar desde otro sistema

Trae a ArgosIsp los datos de tu sistema anterior (Mikrowisp, SmartISP, WispHub o cualquier otro por Excel o CSV): clientes, servicios, planes, facturas pendientes, pagos y promesas activas, con una vista previa antes de guardar nada.

## Quién la usa

- Solo usuarios con el rol `admin`.

Se llega desde **Ajustes → Sistema → Respaldos e importación**, pestaña **Importar**: ahí están los orígenes, lo que conviene hacer antes (agregar los routers y hacer un respaldo) y las **corridas anteriores**. **Empezar importación** abre el asistente.

## Pasos

1. **Origen:** de qué sistema vienes: Mikrowisp o SmartISP (el respaldo de la base, archivo `.sql`), WispHub (por su API, con una clave) u **Otro sistema · Excel o CSV** (un archivo por cosa con nuestras plantillas).
2. **Conexión:** sube el respaldo, prueba la clave de WispHub o sube los archivos de Excel o CSV.
3. **Vista previa:** corre la importación completa en seco y la deshace al final: ves cuánto entra, los routers y sus claves PPPoE, los clientes con el mismo DPI o NIT y el cuadre del saldo por cobrar. No se guarda nada.
4. **Importar:** es todo o nada. El avance va en la isla de abajo y te sigue a cualquier pantalla.
5. **Resultado:** lo que entró, las claves PPPoE nuevas y lo que falta revisar. Queda en **Corridas anteriores**.

::: info Se puede repetir
Correr la importación otra vez no duplica lo que ya entró: se reconoce por su id en el sistema anterior. No avisa a los clientes ni corta a nadie: el siguiente corte decide con todo cargado.
:::

## Otro sistema (Excel o CSV)

Para cualquier sistema que no sea Mikrowisp, SmartISP ni WispHub, o si prefieres exportar tú los datos.

1. **De qué sistema salen los archivos:** elige Mikrowisp, SmartISP o WispHub si los archivos salieron de uno de ellos, u **Otro sistema** y escribe su nombre (por ejemplo «Gestión Pro»). Ese nombre evita duplicar: si importas otra vez con el mismo nombre, lo que ya entró no se repite. Si ya importaste de ese sistema, la pantalla te lo avisa.
2. **Descargar plantillas (.zip):** trae un archivo por cosa (routers, redes, planes, clientes, servicios, facturas, saldos, pagos y promesas), cada uno con una fila de ejemplo, y un **LEEME** que explica cada columna. Llénalas desde tu sistema y guárdalas como «CSV UTF-8» o como Excel (.xlsx).
3. **Archivos:** suéltalos todos a la vez (se reconocen por su nombre, como `clientes.csv` o `facturas.xlsx`) o súbelos uno por uno en su fila. Cada archivo puede pesar hasta 50 MB.
    - **Obligatorios:** routers, planes, clientes y servicios.
    - **Opcionales:** redes, facturas, saldos, pagos y promesas. Cada fila dice qué pasa si falta.
4. **Estado de cada archivo:** **Listo**, **Listo con aviso** (trae una columna que no se conoce y se ignora), **Faltan columnas** (súbelo otra vez con la columna que falta) o **Filas con problemas** («Ver» muestra cuáles).
5. **Decimales:** de fábrica, punto (`1,250.50`). Si un archivo trae los montos con coma (`1.250,50`), márcalo con «Coma» en su fila. Un monto dudoso, como `1,250`, nunca entra como 0.
6. **Ver la vista previa:** se habilita cuando están los cuatro archivos obligatorios con todas sus columnas; mientras tanto, el pie dice qué falta.

En la vista previa, la pestaña **Problemas de formato** lista cada fila con problema: archivo, fila, columna, valor y por qué. **No entra** quiere decir que esa fila no se importa; **Entra sin el dato**, que entra sin ese campo (por ejemplo, un correo mal escrito). Las filas con problemas no detienen la importación: corrige el archivo y súbelo otra vez, o importa sin ellas y súbelas después, sin duplicar lo que ya entró. «Descargar la lista (CSV)» te da la lista para corregirlas.

::: warning Antes de importar
Agrega tus routers a Argos (túnel WireGuard y API REST con permiso `sensitive`): así cada clave PPPoE se toma del router y nadie se desconecta. Si un router no está agregado, la vista previa lo dice y no deja importar hasta que lo agregues o marques «Importar igual».
:::

## Relacionado

- [Clientes](../clientes-y-servicios/clientes.md)
- [Servicios](../clientes-y-servicios/servicios.md)
