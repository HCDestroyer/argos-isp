---
orden: 8
pantallas:
    - /configuracion/respaldos
    - /configuracion/respaldos?pestana=respaldos
    - /configuracion/respaldos?pestana=exportar
---

# Respaldos e importación

Las copias de la base de datos para no perder nada, y la entrada para traer datos de otro sistema. Tiene tres pestañas: **Respaldos**, **Importar** ([Importar desde otro sistema](./importar-mikrowisp.md)) y **Exportar** (tus datos de una empresa en archivos que se abren en Excel).

## Quién la usa

- Solo el administrador: ver, pedir, descargar y borrar respaldos son permisos de `admin` (`respaldos.ver`, `respaldos.crear`, `respaldos.descargar`, `respaldos.borrar`). Importar también es solo del rol `admin`, y exportar los datos de una empresa y descargarlos es el permiso `exportar.datos`, que solo tiene el `admin`.

Está en **Ajustes → Sistema → Respaldos e importación**.

## Qué ves

- **El servicio de respaldos:** si responde, si los respaldos salen cifrados con age, si hay copia fuera del servidor y cuántos días se guardan. Los 3 automáticos más nuevos nunca se borran; los manuales no se borran solos.
- **El automático:** corre una vez al día (si el servicio informa la hora, la pantalla la dice), copia la base y los comprobantes, los cifra, comprueba que el respaldo se lee completo y lo sube a la copia remota. Si el servidor estuvo apagado a esa hora, respalda al volver. Su último resultado también sale en [Salud del sistema](../general/salud-del-sistema.md).
- **La lista:** fecha y hora, si fue manual (y quién lo pidió) o automático, el estado (**Listo** y verificado, **Respaldando**, **Pedido · en espera**, **Falló** con su causa), el tamaño del respaldo y de los comprobantes y dónde está (**Local y remoto**, **Solo local** si la copia remota falló y se reintenta sola, o **Local**). El filtro cambia entre **Vigentes**, **Borrados** y **Expirados**. Un clic en la fila abre el detalle con la clave, cuánto duró, las filas, la versión de Argos y el SHA-256.

## Acciones

- **Hacer respaldo ahora:** pide un respaldo manual sin preguntar (no borra ni cambia nada). Solo puede haber uno manual a la vez; si el servicio no responde, el botón queda apagado con el motivo.
- **Descargar:** pide confirmar y baja el archivo cifrado. Queda en la bitácora quién lo descargó, desde qué IP y con qué navegador. Se abre con la clave age del servidor y no trae el `.env`. Si la descarga se corta, sigue donde quedó. Un respaldo sin cifrar no se descarga.
- **Borrar:** solo los manuales que están listos. Hay que escribir el motivo y la clave del respaldo; se borra del servidor y de la copia remota y no se puede deshacer. Los automáticos los quita la retención.

## Exportar todo para llevártelo

La pestaña **Exportar** saca los datos de **una empresa** (la que tienes elegida en «Empresa», arriba) en un archivo .zip con un CSV por cosa, que se abre en Excel. Sirve para mudarte a otra instalación, entregar los datos a quien los pida o tener una copia legible fuera de Argos. Usa el mismo formato que **Importar**: el archivo se puede volver a importar y deja el mismo saldo por cliente.

- **Qué lleva:** clientes, servicios, routers, redes y planes; facturas, pagos, promesas y el saldo de cada cliente; un `LEEME.md` que explica cada columna y un `manifiesto.json` con las filas y los totales de dinero.
- **Qué no lleva:** contraseñas PPPoE, secretos RADIUS ni credenciales (salen vacías); el libro contable, cajas, bancos ni la facturación electrónica (FEL); adjuntos como comprobantes de depósito, fotos o documentos. El libro completo sale en Reportes y libros legales.
- **Exportar datos de esta empresa:** pide una exportación sin preguntar (no borra ni cambia nada). Tarda unos segundos: la lista la muestra **En cola**, luego **Generando** y se actualiza sola hasta **Lista**; al terminar aparece el aviso «Exportación lista». Solo puede haber una en curso por empresa.
- **La lista:** fecha y hora, quién la pidió, el estado (**Lista** con cuántos clientes y servicios lleva, **En cola**, **Generando**, **Falló** con su causa, **Expirada**), las filas y el tamaño. Un clic en la fila abre el detalle con las filas de cada archivo, los totales de dinero (los mismos del LEEME) y el SHA-256 para verificar la descarga.
- **Descargar:** pide confirmar y baja el .zip. Queda en la bitácora quién lo descargó, desde qué IP y con qué navegador. Son datos de tus clientes en texto legible: guárdalo en un lugar seguro.
- **Se guardan las 5 más nuevas** de cada empresa: al terminar otra, la más vieja pasa a **Expirada** y su archivo se borra.
- Si la exportación **falló**, usa **Reintentar** en su fila para pedir otra.

## Preguntas frecuentes y errores

| Ves | Qué pasa |
| --- | --- |
| «No se pudo leer la lista de respaldos» | El servidor de Argos no respondió. No se muestra ningún respaldo ni su estado hasta leerla: usa «Reintentar». |
| «El servicio de respaldos no responde» | La lista es la última conocida y no se puede pedir un respaldo ahora. El automático sigue su horario cuando el servicio vuelva. |
| «Ya hay un respaldo manual en curso» | Espera a que termine: la lista se actualiza sola. |
| «Elige una empresa» (Exportar) | Tienes elegidas «Todas» las empresas. La exportación es de una empresa a la vez: elige una en «Empresa», arriba. |
| «Ya hay una exportación en curso» | Espera unos segundos a que termine: la lista se actualiza sola. |
| «No se pudo leer la lista» (Exportar) | El servidor de Argos no respondió. No se muestra ninguna exportación hasta leerla: usa «Reintentar». |
| «Falló · Sin espacio libre en el servidor» | El servidor no tiene espacio para el archivo. Avisa a quien administra el servidor y usa «Reintentar». |
| «Expirada» | Su archivo ya no está: se guardan las 5 más nuevas. Pide otra con «Exportar datos de esta empresa». |

## Relacionado

- [Importar desde otro sistema](./importar-mikrowisp.md)
- [Salud del sistema](../general/salud-del-sistema.md)
