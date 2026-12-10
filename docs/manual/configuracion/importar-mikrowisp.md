---
orden: 6
pantallas:
    - /configuracion/importar
---

# Importar desde otro sistema

Trae a ArgosIsp los datos de tu sistema anterior (Mikrowisp, SmartISP o WispHub): routers, redes, planes, clientes, servicios con sus credenciales PPPoE, facturas, pagos, promesas activas y saldos, con una vista previa antes de guardar nada.

## Quién la usa

- Solo usuarios con el rol `admin`.

Se llega desde **Ajustes → Comunicación e integraciones → Importar desde otro sistema**.

## Antes de empezar

Agrega primero tus routers en Argos: así la importación puede tomar las claves PPPoE del router y ligar cada servicio a su equipo.

## Pasos

1. **Origen:** elige Mikrowisp, SmartISP o WispHub.
2. **Conexión:**
    - Mikrowisp y SmartISP: sube el respaldo de su base (archivo `.sql`, o comprimido). En SmartISP las claves PPPoE vienen cifradas y se toman del router.
    - WispHub: escribe su dirección y la clave de API, y pulsa **Probar**. La clave se guarda y no se vuelve a mostrar.
3. **Vista previa:** cuánto hay en el sistema anterior y cuánto entra, el cuadre de saldos, los routers y sus claves PPPoE, los clientes con el mismo DPI o NIT y las diferencias. No guarda nada.
4. **Importar:** corre en segundo plano; el avance se ve abajo en la isla aunque cambies de pantalla.
5. **Resultado:** qué entró, qué se omitió y por qué, y de dónde salió cada clave PPPoE.

Las importaciones anteriores quedan en **Corridas anteriores**.

::: info Se puede repetir
Correr la importación otra vez no duplica lo que ya entró. No avisa a los clientes ni corta a nadie: el siguiente corte decide con todo cargado.
:::

::: tip Otro sistema
Si tu sistema no está en la lista pero exporta a hoja de cálculo, el equipo técnico puede importarlo desde el servidor con las plantillas CSV de Argos.
:::

## Relacionado

- [Clientes](../clientes-y-servicios/clientes.md)
- [Servicios](../clientes-y-servicios/servicios.md)
