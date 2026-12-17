---
orden: 13
---

# Runbook · Servidor de pruebas

Para practicar con ArgosIsp en un servidor de prueba, con un router MikroTik también de prueba: cargar clientes de mentira, revisar el panel, respaldar, vaciar la base y volver atrás con el respaldo. Y para medir cuántos clientes aguanta el router.

::: danger Solo en un servidor de pruebas
`argosisp limpiar` borra todos los clientes, servicios, facturas, pagos y el libro contable. Se niega si la base tiene facturas certificadas con FEL en producción, pero no sabe si tus clientes son de verdad. No lo corras en el servidor con el que trabaja tu ISP.
:::

## Lo que necesitas

- ArgosIsp instalado ([Instalar](./instalacion.md)) y entrar al servidor por SSH.
- Tu router agregado en el panel (**Red → Routers**), conectado (por WireGuard o en la misma red) y con su **red IPv4 de clientes** en la ficha del router (**Redes IPv4**). Sin esa red la demo se niega y te dice dónde agregarla.

Cada comando se escribe en el servidor y empieza con `sudo`.

## Del principio al final

1. **Carga clientes de prueba en tu router.**

    ```sh
    sudo argosisp demo
    ```

    Antes de crear nada revisa que el servidor no tenga conexiones reales (facturación electrónica con INFILE, correo real, Telegram, Iris u Horus). Si las tiene, **no carga nada** y te dice qué quitar: la demo crea facturas inventadas y no deben llegar a la SAT ni a clientes.

    Crea 50 clientes, cada uno con un servicio PPPoE en tu router y 3 meses de facturas y pagos. Si tienes varios routers te pregunta cuál (o dilo con `--router <id o nombre>`). Te muestra lo que va a hacer y pregunta «¿Seguir?»: escribe `s`.

    Al terminar imprime cuántos clientes, servicios, facturas y pagos creó, y el total de servicios de prueba en el router.

    - Los usuarios PPPoE son `demo-0001`, `demo-0002`… con una contraseña al azar (la ves en la ficha de cada servicio).
    - Los clientes no tienen correo ni teléfono: nadie recibe avisos.
    - De cada 20 clientes, 14 quedan al día, 3 deben el último mes y 3 deben dos meses (esos quedan cortados en el router).
    - No cambia la configuración del router (modo, control de velocidad, RADIUS). Si el router no tenía planes, crea e implementa «Demo 10 Mb» y «Demo 25 Mb».

2. **Revisa el panel.** Entra a ArgosIsp en el navegador y mira **Clientes**, **Servicios**, **Facturación** y la ficha de tu router. Si tienes un equipo cliente, conéctalo por PPPoE con un usuario `demo-…` y su contraseña.

3. **Haz un respaldo.**

    ```sh
    sudo argosisp respaldar
    ```

    Anota el nombre del archivo que dice `listo argosisp-….dump` (por ejemplo `argosisp-20261212T150000Z.dump`). Queda en `/opt/argosisp/respaldos/`.

4. **Vacía la base.**

    ```sh
    sudo argosisp limpiar
    ```

    Dice cuántos clientes, servicios, facturas y pagos se van a borrar y pide escribir `LIMPIAR`. Antes de tocar nada hace **otro respaldo** y te dice dónde quedó. Tarda unos minutos: ArgosIsp se detiene y vuelve a arrancar solo.

    Se conserva: empresas y su configuración fiscal, usuarios y roles (tu clave sigue igual), routers con sus redes y su conexión WireGuard (el router sigue conectado, sin script nuevo), planes, plantillas de facturación y de avisos, bancos y el plan de cuentas. El `.env` y las claves no cambian.

    Se borra: clientes, servicios, facturas, pagos, cajas y turnos, el libro contable, la auditoría, las sesiones y los historiales. En la auditoría nueva queda una sola fila, `sistema.base_limpiada`, con el respaldo de antes.

5. **Comprueba que quedó vacía.** En el panel, **Clientes** no tiene a nadie y tu router sigue en **Red → Routers**.

6. **Vuelve con el respaldo.**

    ```sh
    sudo argosisp restaurar
    ```

    Te muestra los respaldos, el más nuevo primero. Elige el del paso 3 (o el que hizo `limpiar`, que tiene los mismos datos) y escribe `restaurar` para confirmar. Ver [Restaurar un respaldo](./restaurar-backup.md).

7. **Comprueba.** En el panel vuelven a estar los clientes de prueba, sus facturas y sus pagos. El router vuelve a aceptar a los usuarios `demo-…`.

Puedes repetir del paso 1 al 7 las veces que quieras. Si limpias y quieres cargar otra vez la demo, corre `sudo argosisp demo` de nuevo.

## Probar cuántos clientes aguanta tu router

La demo puede subir por escalones sobre el mismo router: cada corrida suma clientes y dice el total. Así ves en qué número el router empieza a fallar.

Cada servicio de la demo recibe una IPv4 de la red de clientes del router, así que la red tiene que alcanzar: una /24 da para unos 250 clientes, una /22 para unos 1 000 y una /21 para unos 2 000. Agrándala (o agrega otra red) en la ficha del router antes de subir. Si se acaba, la demo lo dice en las acciones fallidas.

1. Empieza con la base limpia (`sudo argosisp limpiar`) y una carga chica:

    ```sh
    sudo argosisp demo --clientes 100
    ```

2. Sube de a poco. Cada corrida **suma** a lo que ya hay y los usuarios siguen la numeración (`demo-0101`, `demo-0102`…):

    ```sh
    sudo argosisp demo --agregar 400     # total 500
    sudo argosisp demo --agregar 500     # total 1000
    sudo argosisp demo --agregar 1000    # total 2000
    ```

    Cada corrida termina con `TOTAL de servicios demo en este router: …` y cuánto tardó. Mil clientes tardan unos minutos. Sin `--agregar`, `argosisp demo` se niega si ya hay clientes de la demo.

3. **En el router**, después de cada escalón (Winbox o terminal):

    - CPU y memoria: **System → Resources** (o `/system resource print`). Mira la CPU mientras se conectan los clientes.
    - Sesiones PPPoE activas: `/ppp active print count-only`. Con clientes reales (o un generador de PPPoE) debería acercarse al total de la demo, menos los cortados.
    - Que siga respondiendo a RADIUS: **RADIUS → Status** (`/radius monitor 0`), sin muchos _timeouts_.

4. **En ArgosIsp:**

    - `sudo argosisp estado`: que todos los servicios sigan sanos.
    - La ficha del router en el panel (**Red → Routers**): contacto con el router y errores de RouterOS.
    - `sudo argosisp logs aaa freeradius` si los clientes no conectan.

5. Cuando termines, `sudo argosisp limpiar` deja la base sin clientes y el router sin usuarios de la demo (RADIUS ya no los acepta).

## Si algo sale mal

- **`argosisp demo` se niega porque la base tiene clientes que no son de la demo:** es una base con datos reales. Usa otro servidor, o vacíala con `sudo argosisp limpiar` si de verdad es de prueba.
- **`argosisp limpiar` se niega por FEL en producción:** la base tiene facturas certificadas ante la SAT. No se limpia: esa base no es de prueba.
- **`argosisp limpiar` falla a mitad:** vuelve sola a la base de antes y lo dice. Si no pudiera, el mensaje trae el comando exacto: `sudo argosisp restaurar <respaldo> --si`.
- **El respaldo está cifrado** (`.dump.age`, si configuraste `BACKUP_AGE_RECIPIENTS`): para restaurarlo copia la clave privada a `/opt/argosisp/respaldos-config/age.key` ([Restaurar un respaldo](./restaurar-backup.md)).

Más sobre cada comando: [Comandos del servidor](./comandos.md).
