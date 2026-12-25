---
orden: 4
---

# Runbook · Respaldos

Para el operador del servidor. Cómo se respalda ArgosIsp, dónde quedan los respaldos y cómo comprobar que sirven. Restaurar uno: [Restaurar un respaldo](./restaurar-backup.md).

## Qué se respalda y cuándo

El servicio `backup` (siempre encendido) hace **una vez al día** un respaldo de la base completa y de los comprobantes de depósito que suben los clientes:

- Hora: `BACKUP_HORA` del `.env`, en UTC. Por defecto `03:13` UTC (21:13 en Guatemala). Si el servidor estaba apagado a esa hora, respalda al volver; si falla, lo reintenta cada 15 minutos.
- Retención: `BACKUP_RETENCION_DIAS` (por defecto 14). Los respaldos automáticos más viejos se borran, en el servidor y en la copia remota, **salvo los 3 más nuevos** (nunca te quedas sin respaldos aunque el servicio haya estado parado). Los respaldos manuales del panel no los borra la retención: se borran desde el panel.
- Un solo respaldo a la vez: si el diario encuentra uno manual corriendo, espera a que termine.
- Redis no se respalda: las colas se reconstruyen solas (los eventos sin publicar siguen en la base) y la caché de RADIUS se vuelve a llenar.

Además, `argosisp actualizar` hace un respaldo propio justo antes de cada actualización, en `respaldos/actualizaciones/`, **sin cifrar y sin copia remota**: sirve para revertir en ese mismo servidor.

::: warning
El respaldo no incluye el archivo `/opt/argosisp/.env`. Ahí están `AAA_PPP_KEY` (cifra las contraseñas PPPoE, los secretos RADIUS y las credenciales guardadas) y `APP_KEY`. **Sin esas claves un respaldo no sirve para recuperar todo.** Guarda una copia del `.env` fuera del servidor (gestor de contraseñas o bóveda) desde el día de la instalación.
:::

## Dónde quedan

| Variable del `.env`     | Por defecto                      | Qué es                                                                                                                         |
| ----------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `BACKUP_HOST_DIR`       | `/opt/argosisp/respaldos`        | Carpeta del servidor donde quedan los respaldos. **Debería ser otro disco o un NFS**, nunca el mismo disco que la base         |
| `BACKUP_CONFIG_DIR`     | `/opt/argosisp/respaldos-config` | `rclone.conf` (copia remota) y, solo mientras restauras un respaldo cifrado, `age.key`                                         |
| `BACKUP_AGE_RECIPIENTS` | vacío                            | Claves públicas de [age](https://age-encryption.org), separadas por espacio. Con valor, los respaldos quedan cifrados (`.age`) |
| `BACKUP_RCLONE_DESTINO` | vacío                            | Copia remota con rclone: `s3:bucket/ruta`, `b2:…`, `sftp:…`, con el remoto definido en `rclone.conf`                           |
| `BACKUP_AGENTE_TOKEN`   | lo genera la instalación         | Token con el que la API habla con el servicio de respaldos (panel: respaldar ahora, lista, descarga). Mínimo 32 caracteres     |

Después de cambiar cualquiera: `sudo argosisp levantar`.

Cada respaldo deja, con la misma marca de fecha y hora (UTC):

| Archivo                                                                             | Qué es                                                                                                                   |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `argosisp-<AAAAMMDDTHHMMSSZ>.dump[.age]`                                            | La base completa (`pg_dump`)                                                                                             |
| `….dump.sha256`                                                                     | Suma para detectar un archivo dañado                                                                                     |
| `….dump.conteos`                                                                    | Filas por tabla según el propio respaldo; la restauración las compara                                                    |
| `….dump.meta`                                                                       | Versión de ArgosIsp, última migración, fecha, filas por schema y huella de `AAA_PPP_KEY` (nunca la clave); sin cifrar    |
| `argosisp-<marca>.comprobantes.tar.gz[.age]`, su `.sha256` y `.comprobantes.conteo` | Los archivos de los comprobantes de depósito y cuántos son                                                               |
| `….dump.remoto`                                                                     | Marca de que el respaldo ya está en la copia remota (si falta, está «solo local» y se reintenta en la siguiente corrida) |

Los respaldos pedidos desde el panel se llaman `argosisp-<marca>-manual.dump[.age]` (mismos archivos acompañantes).

## Recomendado

1. **Otro disco:** monta un disco externo o un NFS y pon su ruta en `BACKUP_HOST_DIR`.
2. **Cifrado:** `sudo argosisp clave-respaldos generar` crea el par, muestra la clave privada **una sola vez** y pide escribir `GUARDADA` antes de activarla. Cópiala a un gestor de contraseñas o a un medio guardado **fuera del servidor**: sin ella ningún respaldo cifrado se puede restaurar. En el `.env` solo queda la pública (`BACKUP_AGE_RECIPIENTS`). Si prefieres crear el par en otra máquina:

    ```sh
    age-keygen -o age.key                      # en tu equipo: imprime la clave pública
    sudo argosisp clave-respaldos cargar age1…  # en el servidor: solo la pública
    ```

    `instalar.sh` ofrece generarla al terminar, o la recibe con `--clave-respaldos age1…`. `argosisp clave-respaldos estado` dice si los respaldos salen cifrados. La clave privada **no** vive en el servidor: solo se copia a `respaldos-config/age.key` mientras restauras, y se borra después.

3. **Copia remota:** crea el remoto con `rclone config` en otra máquina, copia el `rclone.conf` resultante a `/opt/argosisp/respaldos-config/` y pon `BACKUP_RCLONE_DESTINO`. **Al remoto solo sale lo cifrado** (auditoría de seguridad 2026-12, INF-7): sin clave age el respaldo queda solo en el servidor (`solo_local`, motivo «sin cifrar») y la salud del sistema, el panel, `argosisp estado`, `levantar` y `actualizar` lo avisan. Un respaldo hecho antes de tener clave nunca se sube; los nuevos sí. Mientras no hay clave tampoco corre la retención remota, así que las copias que ya estaban allá no se borran. Las copias en claro de versiones anteriores siguen en el remoto hasta que la retención las borre: si quieres quitarlas antes, bórralas a mano (`rclone delete` de los `argosisp-*.dump` sin `.age`).
4. En un Raspberry Pi, sobre todo: respaldo fuera del equipo y UPS.

## Respaldo a mano

```sh
sudo argosisp respaldar
```

Es el mismo respaldo del diario (cifrado y copia remota incluidos). Hazlo antes de una operación delicada: importación real, cambio grande de configuración, `argosisp revertir`.

## Respaldos desde el panel

Con el permiso `respaldos.*` (solo el rol `admin`), el panel muestra la lista de respaldos y permite **respaldar ahora**, **descargar** y **borrar** los manuales (API: `GET/POST /api/v1/respaldos`, `GET /respaldos/:id/descarga`, `POST /respaldos/:id/borrar`).

- **Cómo funciona:** la API no hace el respaldo ni ve la carpeta (puede estar en otro servidor). Se lo pide al **agente** del servicio `backup` (`infra/backups/agente.mjs`), que escucha en la red interna del compose (`http://backup:8790`, sin puerto publicado) y exige `BACKUP_AGENTE_TOKEN`. Sin token, el agente no arranca y el panel dice «Respaldos desde el panel no configurados»; el respaldo diario sigue igual.
- **Respaldar ahora:** queda pedido y empieza en segundos. Uno manual a la vez; si el diario está corriendo, el pedido espera y empieza al terminar. Si el servicio no responde, el panel lo dice en el momento y no queda nada pedido.
- **Lista:** la misma que ves en la carpeta (fecha, tamaño, cifrado, si pasó la verificación, si ya está en la copia remota o «solo local», manual o automático), y los que fallaron con su causa.
- **Descargar:** solo respaldos **cifrados con age**. Sin `BACKUP_AGE_RECIPIENTS` la descarga está desactivada (un respaldo sin cifrar no sale del servidor). Se descarga en flujo, se puede reanudar, y trae su suma `sha256` para verificarla (`sha256sum -c`). Cada descarga queda en la bitácora con quién, desde qué IP y con qué navegador. Aun así, el respaldo no lleva el `.env`: sin `AAA_PPP_KEY` no sirve para leer contraseñas.
- **Borrar:** solo los manuales, escribiendo su nombre para confirmar; borra también la copia remota. Los automáticos los borra la retención.
- **Instalaciones anteriores a los respaldos desde el panel:** `sudo argosisp actualizar` genera `BACKUP_AGENTE_TOKEN` en el `.env` si falta.

::: tip Si la API corre en otro servidor
Apunta `BACKUP_AGENTE_URL` de la API al agente (por la VPN o red privada, nunca expuesto a internet) con el mismo token. El agente es uno por carpeta de respaldos: es el único que toca los archivos.
:::

## Cómo saber si funcionan

- `sudo argosisp estado`: el servicio `backup` aparece sano. Su chequeo de salud falla si el **último intento** de respaldo terminó en error.
- `sudo ls -lh /opt/argosisp/respaldos/` (o tu `BACKUP_HOST_DIR`): hay un `.dump` (o `.dump.age`) de hoy o de anoche.
- `sudo argosisp logs backup`: qué hizo el último respaldo y, si falló, por qué.

## Probar que un respaldo se puede restaurar

Un respaldo que nunca se restauró no está probado. **Una vez al mes** y después de cambiar algo de los respaldos, restaura el más reciente en una base aparte, en el mismo servidor, sin tocar la de producción:

```sh
sudo argosisp compose run --rm backup \
  restaurar.sh /backups/argosisp-<marca>.dump --base argosisp_prueba
```

- Para un respaldo cifrado, copia antes la clave privada a `/opt/argosisp/respaldos-config/age.key`, usa el nombre con `.age`, y borra la clave al terminar.
- `restaurar.sh` verifica la suma `sha256`, descifra si hace falta, restaura en `argosisp_prueba` y compara las filas de **cada tabla** con las del respaldo. Verifica también el archivo de comprobantes de la misma marca. Cualquier diferencia con el respaldo termina con error y la lista de tablas.
- Al terminar, borra la base de prueba:

    ```sh
    sudo argosisp compose exec postgres psql -U argosisp -c 'DROP DATABASE argosisp_prueba'
    ```

En el repositorio hay además un ensayo completo en un entorno limpio (restaurar, migrar, levantar la API e iniciar sesión), `infra/backups/ensayo.sh`, que corre en CI en cada cambio: ver [Restaurar un respaldo](./restaurar-backup.md). Ese ensayo usa el compose de desarrollo, no el de un servidor instalado.

## Si algo falla

| Síntoma                                    | Causa probable                                           | Qué hacer                                                                                                                    |
| ------------------------------------------ | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `backup` no queda sano                     | El último respaldo falló                                 | `sudo argosisp logs backup` y corregir lo que diga (disco lleno, NFS sin montar, remoto de rclone)                           |
| No hay respaldos nuevos en la carpeta      | `BACKUP_HOST_DIR` apunta a un disco que no está montado  | Montarlo y `sudo argosisp levantar`                                                                                          |
| La copia remota no aparece                 | `BACKUP_RCLONE_DESTINO` o `rclone.conf` mal              | Probar el remoto con `rclone ls` desde otra máquina con el mismo `rclone.conf`                                               |
| Disco lleno                                | Retención larga, respaldos muy grandes o muchos manuales | Bajar `BACKUP_RETENCION_DIAS`, borrar manuales desde el panel o mover `BACKUP_HOST_DIR` a un disco más grande                |
| Panel: «servicio de respaldos no responde» | El agente no corre o el token no coincide                | `sudo argosisp logs backup` (busca `agente:`); `BACKUP_AGENTE_TOKEN` es el mismo para api y backup; `sudo argosisp levantar` |
| Salud: «Sin clave de cifrado (age)»        | Hay `BACKUP_RCLONE_DESTINO` y no hay clave age           | `sudo argosisp clave-respaldos generar` (guarda la privada fuera del servidor); el siguiente respaldo ya se copia cifrado     |
| Panel: «descarga desactivada»              | Sin destinatarios age                                    | Configura `BACKUP_AGE_RECIPIENTS` (ver «Recomendado») y `sudo argosisp levantar`; los respaldos nuevos salen cifrados        |
| Un respaldo aparece «solo local»           | La copia remota falló                                    | Se reintenta en la siguiente corrida; revisa el remoto si sigue                                                              |

Detalle técnico (scripts `respaldar.sh` y `restaurar.sh`, comprobantes, pruebas): [`infra/README.md`](../../infra/README.md), sección «Respaldos».
