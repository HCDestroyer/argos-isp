---
orden: 4
pantallas:
    - /configuracion/integraciones/nodo#nodo-iptv
    - /configuracion/integraciones/acs/cable-por-modelo#cable-por-modelo-catv
---

# Configuración de TV

La TV de los clientes se controla desde dos lugares: **Nodo**, para la TV por internet (IPTV), y el **ACS**, para el cable que llega por la fibra (CATV). Las dos son por empresa: elige la empresa arriba antes de configurar.

## Nodo (IPTV)

En **Configuración › Integraciones › Nodo (IPTV)** se conecta ArgosIsp con Nodo para dar de alta, cortar y reconectar la TV de cada servicio con IPTV.

- **Encendido:** con el conector apagado, los servicios se crean y se cobran igual; la TV se activa en Nodo cuando lo enciendas.
- **Probar conexión:** comprueba que Nodo responde con los datos guardados. La dirección y las claves no se muestran después de guardarlas.
- **Envíos:** lo que ArgosIsp le mandó a Nodo, con su estado. Los rechazados o fallidos tienen «Reintentar».
- **Conciliación:** compara lo que tiene Nodo con lo que dice ArgosIsp y corrige las diferencias; la barra muestra cuánto falta.
- **Apagar Nodo** pide confirmación: mientras esté apagado no se envía nada.

## Cable por modelo (CATV)

En **Configuración › Integraciones › ACS › Cable por modelo** se indica, para cada modelo de ONU, la ruta del ACS que enciende o apaga el puerto de cable. Con esa ruta, el corte y la reconexión del cable son automáticos.

- **Agregar modelo:** elige el modelo y escribe su ruta; luego pruébala con un equipo de ese modelo.
- **Modelos sin ruta:** el aviso lista los modelos que el ACS ve y que aún no tienen ruta, con cuántos servicios de cable usan cada uno.
- **Quitar una ruta** pide confirmación: los servicios de ese modelo vuelven al corte manual.
- Si el ACS no está operativo no se puede probar ni cortar el cable por el ACS: los cortes se mandan a Iris como orden de campo.
