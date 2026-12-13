---
orden: 8
pantallas:
    - /configuracion/respaldos
    - /configuracion/respaldos?pestana=respaldos
    - /configuracion/respaldos?pestana=exportar
---

# Respaldos e importación

Las copias de la base de datos para no perder nada, y la entrada para traer datos de otro sistema. Tiene tres pestañas: **Respaldos**, **Importar** ([Importar desde otro sistema](./importar-mikrowisp.md)) y **Exportar** (próximamente).

## Quién la usa

- Solo el administrador: ver, pedir, descargar y borrar respaldos son permisos de `admin` (`respaldos.ver`, `respaldos.crear`, `respaldos.descargar`, `respaldos.borrar`). Importar también es solo del rol `admin`.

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

Todavía no está disponible: traerá tus datos en archivos que se abren en Excel, una empresa a la vez, sin contraseñas ni credenciales. Mientras tanto, un respaldo completo guarda todo, pero solo se abre con Argos.

## Preguntas frecuentes y errores

| Ves | Qué pasa |
| --- | --- |
| «No se pudo leer la lista de respaldos» | El servidor de Argos no respondió. No se muestra ningún respaldo ni su estado hasta leerla: usa «Reintentar». |
| «El servicio de respaldos no responde» | La lista es la última conocida y no se puede pedir un respaldo ahora. El automático sigue su horario cuando el servicio vuelva. |
| «Ya hay un respaldo manual en curso» | Espera a que termine: la lista se actualiza sola. |

## Relacionado

- [Importar desde otro sistema](./importar-mikrowisp.md)
- [Salud del sistema](../general/salud-del-sistema.md)
