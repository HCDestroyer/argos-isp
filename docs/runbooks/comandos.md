---
orden: 3
---

# Runbook · Comandos del servidor (`argosisp`)

Para el operador de un servidor instalado con `instalar.sh` ([Instalar](./instalacion.md)). El instalador deja el comando `argosisp` en `/usr/local/bin` (enlace a `/opt/argosisp/actual/argosisp`). Se corre con `sudo`: lee el `.env` (permisos `600`, solo root) y maneja Docker.

```sh
sudo argosisp ayuda      # esta lista, desde el propio comando (también -h y --help)
```

Origen: [`infra/produccion/argosisp`](../../infra/produccion/argosisp).

## Resumen

| Comando                                                          | Para qué                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| `argosisp estado`                                                | Ver cómo está todo                                                    |
| `argosisp version`                                               | Versión instalada                                                     |
| `argosisp actualizar [--version X.Y.Z] [--si] [--auto]`          | Pasar a una versión nueva, con respaldo y reversión automática        |
| `argosisp revertir [--si]`                                       | Volver a la versión anterior a la última actualización                |
| `argosisp respaldar`                                             | Hacer un respaldo ahora                                               |
| `argosisp restaurar [archivo] [--si]`                            | Volver a un respaldo (asistente)                                      |
| `argosisp limpiar [--si]`                                        | Servidor de pruebas: vaciar la operación y conservar la configuración |
| `argosisp demo [--router X] [--clientes N] [--agregar N] [--si] [--acepto-integraciones-reales]` | Servidor de pruebas: clientes de prueba en un router ya agregado      |
| `argosisp levantar`                                              | Levantar todo después de editar el `.env`                             |
| `argosisp reparar-red [--si]`                                    | Rehacer la red de Docker cuando quedó rota                            |
| `argosisp auto activar\|desactivar\|estado`                      | Parches automáticos                                                   |
| `argosisp radius-clientes`                                       | Regenerar los clientes de FreeRADIUS desde los routers                |
| `argosisp admin-clave <correo> [--stdin]`                        | Clave nueva para un usuario del panel                                 |
| `argosisp nodo-portal crear <nombre>\|listar\|revocar <nombre>`  | Nodos portal remotos                                                  |
| `argosisp desinstalar [--borrar-datos] [--si]`                   | Quitar ArgosIsp del servidor                                          |
| `argosisp logs [servicio...]`                                    | Registros en vivo                                                     |
| `argosisp compose <args...>`                                     | `docker compose` del proyecto con la versión instalada                |

`--si` responde que sí a todas las confirmaciones (incluido un cambio mayor de versión). Úsalo solo en scripts que ya probaste.

En un **nodo portal** (`instalar.sh --rol portal`) solo tienen sentido `estado`, `version`, `actualizar`, `revertir`, `levantar`, `logs`, `compose` y `desinstalar`; los que tocan la base (`respaldar`, `restaurar`, `limpiar`, `demo`, `radius-clientes`, `admin-clave`, `nodo-portal`) responden «esto no aplica en un nodo portal: se hace en el servidor principal».

## Cada comando

### `estado`

```sh
sudo argosisp estado
```

Muestra la versión instalada y la última publicada (y si el cambio es parche, menor o mayor), si los parches automáticos están activos, el estado de cada servicio, el túnel WireGuard (IP, puerto y cuántos routers) y avisos: puertos abiertos de más, `PORTAL_IPS_SERVIDOR` incompleta, datos de `ROUTERS_SERVICIO_*` que faltan, DNS de documentación en el `.env`. En un nodo portal avisa si su versión no coincide con la del servidor principal.

### `version`

Imprime la versión instalada (`ARGOSISP_VERSION` del `.env`).

### `actualizar`

```sh
sudo argosisp actualizar                  # a la última del canal estable
sudo argosisp actualizar --version 1.15.0
```

Respaldo previo, imágenes nuevas, migraciones y verificación; si algo falla, vuelve sola a la versión anterior con su respaldo. Pide confirmación; un cambio mayor pide escribir la versión. Nunca baja de versión. `--auto` lo usa el timer: solo aplica parches. Detalle, pasos y qué pasa si falla cada uno: [Actualizar y revertir](./actualizacion.md).

### `revertir`

```sh
sudo argosisp revertir
```

Vuelve a la versión anterior a la **última** actualización y restaura el respaldo que se tomó justo antes. Pide escribir `revertir`.

::: danger
Todo lo registrado después de la actualización (pagos, facturas, cambios de servicios) se pierde. Si hay que conservarlo, respáldalo primero y anota qué se registró. Ver [Actualizar y revertir](./actualizacion.md#revertir-a-mano).
:::

### `respaldar`

```sh
sudo argosisp respaldar
```

Hace ahora el mismo respaldo que el diario (base y comprobantes, con cifrado y copia remota si están configurados). Ver [Respaldos](./respaldos.md).

### `restaurar`

```sh
sudo argosisp restaurar                                   # elige de la lista, el más nuevo primero
sudo argosisp restaurar argosisp-20261212T150000Z.dump    # ese respaldo
```

Comprueba el respaldo y la clave, respalda antes la base actual, restaura, migra, revisa que el libro cuadre y solo entonces abre el sistema. Pide escribir `restaurar`. Detalle: [Restaurar un respaldo](./restaurar-backup.md).

### `limpiar`

```sh
sudo argosisp limpiar
```

**Solo para un servidor de pruebas** ([Servidor de pruebas](./servidor-de-pruebas.md)). Deja la base sin operación, como recién instalada pero sin perder lo configurado:

- **Se borra:** clientes, servicios, facturas, pagos, cajas y turnos, libro contable, auditoría, sesiones, inventario en existencia e historiales.
- **Se conserva:** empresas y su configuración fiscal (FEL incluida), usuarios, roles y tokens, routers con sus redes, secretos RADIUS y conexión WireGuard (el router sigue conectado sin script nuevo), planes, plantillas, bancos, cuentas bancarias y plan de cuentas. El `.env`, `APP_KEY`, `AAA_PPP_KEY` y los volúmenes no cambian.

Cómo lo hace: un respaldo (el mismo de `argosisp respaldar`; dice dónde quedó), pide escribir `LIMPIAR`, detiene la aplicación, arma aparte una base nueva con solo la configuración (la de ahora no se toca), la pone en su lugar, corre migraciones, vacía Redis (colas y cachés de la operación borrada), deja en la auditoría la fila `sistema.base_limpiada` (actor sistema, canal consola, qué se conservó y el respaldo de antes), levanta todo y rehace la caché de RADIUS y los clientes de FreeRADIUS. Qué tabla se conserva y cuál se vacía: [`infra/backups/limpiar-tablas.txt`](../../infra/backups/limpiar-tablas.txt).

- Se niega si la base tiene DTE de FEL certificados en **producción** (documentos fiscales reales) y en un nodo portal.
- Si algo falla después de poner la base nueva, vuelve sola a la de antes. Si ni eso pudiera, el mensaje trae el comando exacto: `sudo argosisp restaurar <respaldo> --si`.
- Para volver a lo de antes en cualquier momento: `sudo argosisp restaurar <el respaldo que dijo limpiar>`.
- Los archivos de los comprobantes de depósito quedan en su volumen (sin pago que los use); vuelven a servir si restauras.

### `demo`

```sh
sudo argosisp demo                           # 50 clientes y 3 meses en el único router
sudo argosisp demo --router "Torre Norte"    # en ese router (id o nombre)
sudo argosisp demo --clientes 300 --meses 2
sudo argosisp demo --agregar 500             # suma 500 más a la demo que ya hay
```

Antes de crear nada revisa que la instalación no tenga conexiones reales: FEL con INFILE (en pruebas o en producción), un servidor de correo real, Telegram, Iris u Horus. Si encuentra alguna, **no carga nada** y dice qué encontró y qué hacer. Lo correcto es usar un servidor de pruebas o quitar esas conexiones; solo si estás seguro, `sudo argosisp demo --acepto-integraciones-reales` te pide escribir el nombre de la instalación. Con FEL real en la empresa del router no se puede seguir de ninguna forma.

**Solo para un servidor de pruebas.** Carga clientes de prueba, cada uno con un servicio en un router **ya agregado** en el panel, y unos meses de facturas y pagos, todo por las acciones del sistema (quedan en la auditoría y emiten sus eventos). Sin `--router`, si hay un solo router usa ese y si hay varios pregunta cuál.

- Usuarios PPPoE `demo-0001`, `demo-0002`… con contraseña al azar; clientes sin correo ni teléfono (nadie recibe avisos). De cada 20, 14 quedan al día, 3 deben un mes y 3 deben dos (cortados).
- Usa los planes que el router ya tiene implementados; si no tiene ninguno, crea e implementa «Demo 10 Mb» y «Demo 25 Mb». No cambia el modo, el control de velocidad ni el RADIUS del router.
- El router necesita su red IPv4 de clientes en el panel; sin ella se niega antes de crear nada.
- Solo en una base sin operación real: se niega si hay clientes que no son de la demo (`argosisp limpiar` primero). Si ya hay clientes de la demo, se niega salvo con `--agregar N`, que suma N más y sigue la numeración (escalones para medir el router: [Probar cuántos clientes aguanta tu router](./servidor-de-pruebas.md#probar-cuantos-clientes-aguanta-tu-router)).
- Se niega si la empresa factura con FEL en producción.
- Al terminar imprime clientes, servicios, facturas, pagos, estados, el **total de servicios de la demo en el router** y cuánto tardó. Sale con 2 si alguna acción falló (y las muestra).

### `levantar`

```sh
sudo argosisp levantar
```

Levanta la versión instalada y espera a que cada servicio quede sano. Úsalo **después de cada cambio al `.env`**. Si la red de Docker no coincide con el `.env`, la rehace antes. Si falta `ARGOSISP_API_PORTAL` en el `.env`, la escribe (`si`, o `no` con menos de 3 GB de RAM).

### `reparar-red`

```sh
sudo argosisp reparar-red
```

Baja todo el proyecto (sin tocar los volúmenes de datos), borra la red de compose y las duplicadas o huérfanas, y vuelve a levantar. Para errores como `has active endpoints` o `network … not found`: [Red de compose rota](./red-compose.md).

### `auto`

```sh
sudo argosisp auto activar      # timer diario a las 04:20 UTC (+ hasta 30 min al azar)
sudo argosisp auto desactivar
sudo argosisp auto estado
```

Parches automáticos, apagados por defecto. Solo aplican parches (misma versión mayor y menor). Ver [Actualizar y revertir](./actualizacion.md#parches-automaticos-opcional-apagado-por-defecto).

### `radius-clientes`

```sh
sudo argosisp radius-clientes
```

Regenera la lista de routers que FreeRADIUS acepta (su IP y su secreto) a partir de los routers dados de alta en el panel, y reinicia FreeRADIUS. Córrelo si un router nuevo recibe rechazos porque FreeRADIUS no lo conoce.

### `admin-clave`

```sh
sudo argosisp admin-clave admin@tu-isp.example
echo 'clave-nueva' | sudo argosisp admin-clave admin@tu-isp.example --stdin
```

Pone una clave nueva a ese usuario del panel y la muestra **una sola vez**; si el usuario no existe, lo crea con el rol `admin`. Con `--stdin` usa la clave que le pasas. Cierra las sesiones del usuario y queda en la bitácora (actor sistema, canal consola, la clave como `***`).

### `nodo-portal`

```sh
sudo argosisp nodo-portal crear portal-norte    # el token se muestra una sola vez
sudo argosisp nodo-portal listar
sudo argosisp nodo-portal revocar portal-norte  # pide confirmación
```

Solo en el servidor principal. Crea el token con que un nodo portal remoto habla con la API. Ver [Instalar](./instalacion.md#nodo-portal-otro-servidor-opcional).

### `desinstalar`

```sh
sudo argosisp desinstalar                  # quita servicios, comando y timer; conserva los datos
sudo argosisp desinstalar --borrar-datos   # además borra volúmenes, red y /opt/argosisp
```

Sin `--borrar-datos` quedan los volúmenes y `/opt/argosisp` (`.env`, respaldos); se vuelve con `/opt/argosisp/actual/argosisp levantar`.

::: danger
`--borrar-datos` borra la base, los comprobantes y los certificados. Pide escribir `BORRAR` y ofrece un respaldo final en `/var/backups/argosisp-final-<fecha>/` con una copia del `.env`. Con `--si` no pregunta nada ni hace ese respaldo.
:::

### `logs`

```sh
sudo argosisp logs                # todos los servicios
sudo argosisp logs api worker     # solo esos
```

Últimas 100 líneas y sigue en vivo (`Ctrl+C` para salir).

### `compose`

```sh
sudo argosisp compose ps
sudo argosisp compose restart worker
sudo argosisp compose exec api node ace.js <comando>
```

`docker compose` del proyecto, con el `.env` y la versión instalada. Es la forma correcta de usar `docker compose` en el servidor: un `docker compose` a mano no sabe qué versión ni qué perfiles están activos.

## Comandos de la API (dentro del contenedor)

Algunas tareas se hacen con comandos de la API. En el servidor se corren con `sudo argosisp compose exec api node ace.js <comando>` (la API tiene que estar arriba) o, para leer o escribir archivos del servidor, con un contenedor de una vez que monta una carpeta:

```sh
sudo argosisp compose run --rm --no-deps -v /root/datos:/datos api node ace.js <comando> …
```

El contenedor corre como el usuario `node` (uid 1000): la carpeta montada tiene que poder leerla (y escribirla, si el comando deja archivos) ese usuario.

| Comando                                                           | Para qué                                                                                                                               | Más                                                                          |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `telegram:webhook [--empresa=<id>] [--info] [--borrar] [--url=…]` | Registrar el webhook del bot de Telegram (una vez, después de guardar el token en el panel), ver su estado o quitarlo                  | [Avisos](../manual/notificaciones/avisos.md) |
| `importar --origen=… --fuente=… [--dry-run] [--salida=…]`         | Importar desde Mikrowisp, SmartISP o CSV                                                                                               | [Importación](./importacion.md)                                              |
| `importar:plantillas <directorio>`                                | Dejar las plantillas CSV vacías con su `LEEME.md`                                                                                      | [Importar desde CSV](../importacion/csv.md)                                  |
| `aaa:repoblar [--forzar]`                                         | Reescribir en Redis las autorizaciones RADIUS de todos los servicios (después de perder Redis; `--forzar` solo tras restaurar la base) | [RADIUS caído](./aaa-caido.md)                                               |
| `emergencia:secrets-ppp <router_id> --salida=<archivo.rsc>`       | Exportar los clientes de un router como `/ppp secret` locales, último recurso con RADIUS caído                                         | [RADIUS caído](./aaa-caido.md)                                               |
| `aaa:verificar-router <router_id>`                                | Informe de un router antes de migrarlo al RADIUS nuevo                                                                                 | [`services/aaa/RUNBOOK.md`](../../services/aaa/RUNBOOK.md)                   |
| `integraciones:horus-token`                                       | Token de la integración con Horus (se muestra una sola vez)                                                                            | [Conectar Horus](./conectar-horus.md)                                        |
| `usuarios:clave <correo>`                                         | Lo mismo que `argosisp admin-clave` (usa ese)                                                                                          | Arriba                                                                       |

En desarrollo, los mismos comandos van con `node ace <comando>` dentro de `apps/api`, o con los atajos de `pnpm` de la raíz (`pnpm importar`, `pnpm importar:plantillas`, `pnpm emergencia:secrets-ppp`, `pnpm aaa:verificar-router`).

## Archivos y carpetas

| Ruta                              | Qué es                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `/opt/argosisp/.env`              | Configuración y secretos (600). Después de editarlo: `sudo argosisp levantar` |
| `/opt/argosisp/actual`            | Enlace a la versión en uso (`versiones/<v>/`)                                 |
| `/opt/argosisp/respaldos/`        | Respaldos diarios y, en `actualizaciones/`, los previos a cada actualización  |
| `/opt/argosisp/respaldos-config/` | `rclone.conf` y, solo para restaurar un respaldo cifrado, `age.key`           |
| `/opt/argosisp/registros/`        | Registro de cada actualización y reversión (90 días)                          |
| `/opt/argosisp/estado/`           | Datos de la última actualización (para `revertir`)                            |
| `/opt/argosisp/.bloqueo`          | Solo una operación a la vez                                                   |
