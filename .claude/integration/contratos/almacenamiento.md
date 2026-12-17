# Contrato · Almacenamiento de archivos

Dueño: A6 (`apps/api/app/shared/almacenamiento/`, `infra/backups/almacen_s3.sh`, `infra/produccion`). Pedido del líder, aprobado por el PM el 16 dic 2026 como base de «adjuntar comprobante al cobrar». Regla 14 de CLAUDE.md: archivos y adjuntos en almacenamiento compartido, nunca en el disco de una instancia.

## 1. Una sola capa

Todo módulo que guarda o lee un archivo subido o generado pasa por `#shared/almacenamiento/index`:

- `almacenamiento()`: el controlador del proceso (`local` o `s3`), elegido por `ALMACENAMIENTO_CONTROLADOR`.
- `espacio(carpeta, { invalida, noEsta })`: una subcarpeta con los mensajes del módulo. Sus métodos (`guardar`, `leer`, `leerTexto`, `leerFlujo`, `info`, `existe`, `borrar`, `aRutaLocal`) traducen la clave inválida y el archivo ausente a `NoEncontrado` (404), igual que antes con el disco.

Prohibido en `apps/api/app`: `writeFile`, `createWriteStream`, `readFile` o `rm` sobre `COMPROBANTES_DIR` o una subcarpeta suya. `directorioComprobantes()` queda solo para el controlador local, la medición del disco y las pruebas.

## 2. Claves

- Ruta relativa con `/`, la misma que ya guarda la fila (`2026/12/<uuid>.jpg`, `empresas/3/<uuid>.png`), con la carpeta del módulo delante: la base **no cambia** al pasar de un controlador a otro.
- Nunca vacía, absoluta, con `..`, `.`, `//`, `\` ni NUL (`ClaveInvalida`).
- Escritura única: las claves llevan un UUID y `guardar` sin `sobrescribir` falla si ya existe (`ArchivoExistente`; local `wx`, S3 con un HEAD previo).
- Un flujo nunca deja un archivo a medias con su clave final (local: `.parcial` y enlace al terminar; S3: el objeto aparece al completar la subida multiparte, y si el flujo falla la subida se aborta).

| Carpeta | Módulo | Qué |
| --- | --- | --- |
| (raíz) `AAAA/MM/` | billing | comprobantes del portal, del panel y de Iris |
| `gestiones/`, `depositos/`, `egresos/` | billing, ledger | adjuntos de gestiones de cobro, boletas de depósito (turno y custodia), comprobantes de egreso y caja chica (siguen bajo `guardarArchivoComprobante`) |
| `pagos/` | billing | comprobantes (foto o PDF) que el cajero adjunta al pago (`billing.pagos_adjuntos`; diseño del 16 dic). En «Almacenamiento» cuentan dentro de «Comprobantes de depósito» |
| `logos/` | core | logos de empresa y archivos de apariencia |
| `anuncios/` | portal | imágenes de anuncios |
| `sorteos/` | lealtad | evidencias, actas y fotos de premios |
| `inventario/` | inventario | firmas, papeles escaneados y facturas de compra |
| `libros/` | fiscal | libros legales emitidos (PDF/XLSX) |
| `importacion/` | importación | volcados SQL y CSV subidos |
| `exportaciones/` | importación | exportaciones portables (.zip) |
| `.salud/` | almacenamiento | marcas de prueba; se ignoran al listar, medir, migrar y respaldar |

## 3. Controladores

| | `local` (por defecto) | `s3` |
| --- | --- | --- |
| Dónde | `COMPROBANTES_DIR` (desarrollo: `apps/api/storage/comprobantes`) | bucket compatible con S3: AWS, MinIO, Backblaze B2, Wasabi, R2… |
| Variables | `COMPROBANTES_DIR` | `ALMACENAMIENTO_S3_ENDPOINT` (vacío = AWS por región), `_REGION`, `_BUCKET`, `_PREFIJO`, `_ACCESS_KEY`, `_SECRET_KEY`, `_FORZAR_RUTA` (`true`, estilo `endpoint/bucket`), `_CREAR_BUCKET` |
| Varias instancias | solo con la carpeta compartida (NFS) | sí |
| Rango de lectura | sí | sí (`Range`) |

Las credenciales viven solo en el `.env` (600) o en los secretos del despliegue. El SDK (`@aws-sdk/client-s3` y `@aws-sdk/lib-storage`, 3.1180.0) pide sumas de verificación solo cuando la operación las exige (compatibilidad con MinIO y B2).

## 4. Arranque y salud

- `node ace almacenamiento:preparar` (último paso del servicio `migrate` de producción): con `local` no hace nada. Con `s3` espera hasta 60 s a que el bucket responda, lo crea si falta y `ALMACENAMIENTO_S3_CREAR_BUCKET=true` (MinIO incluido), escribe y borra una marca en `.salud/`. Si falla, sale con 1 y la API no arranca.
- `GET /sistema/salud`: con `s3` aparece el componente `almacenamiento` (grupo `nucleo`, un HEAD sin escribir). Con `local` no cambia nada (lo cubre «Disco de datos»).
- `GET /sistema/almacenamiento`: con `s3` las categorías salen del listado del bucket (una pasada, la primera carpeta de la clave decide la categoría; con presupuesto de tiempo como antes).

## 5. Migración de archivos existentes

`node ace almacenamiento:migrar [--dry-run] [--verificar] [--desde=local|s3] [--hacia=s3|local] [--dir] [--prefijo]` (en producción `argosisp almacenamiento migrar`):

- Copia todo lo de la carpeta local al bucket con la misma clave. **Idempotente**: lo que ya está con el mismo tamaño se omite (con `--verificar`, también el sha256). Se corre las veces que haga falta.
- Nunca borra el origen ni pisa en el destino un archivo distinto (sale en `distintos` y el comando termina con 1).
- No toca la base.
- `--desde=s3 --hacia=local` sirve para volver atrás.

## 6. Respaldos

- `respaldar.sh`: con `ALMACENAMIENTO_CONTROLADOR=s3`, después del dump copia el bucket con rclone a `BACKUP_DIR/.archivos-s3` (espejo incremental: solo baja lo nuevo) y ese espejo va al mismo `<clave>.comprobantes.tar.gz[.age]` de siempre. El remoto de rclone se define solo por variables `RCLONE_CONFIG_ARGOSARCHIVOS_*` en el entorno de la llamada: no toca el destino remoto de los respaldos.
- `restaurar.sh --comprobantes-s3`: después de verificar la base, sube los archivos del tar al bucket (`rclone copy`, nunca borra) y comprueba con `rclone check --one-way` que estén todos. `argosisp restaurar` y la vuelta atrás de `argosisp actualizar` lo pasan en lugar de `--comprobantes-dir` cuando el controlador es `s3`.
- Con MinIO incluido, `argosisp` levanta `minio` junto a `postgres` antes de respaldar o restaurar.

## 7. Producción

- `instalar.sh --almacenamiento minio` (o `ARGOSISP_ALMACENAMIENTO=minio`): instalación nueva con el MinIO incluido desde el primer arranque (`ARGOSISP_MINIO=1`, controlador `s3`, credenciales generadas en el `.env`); `migrate` crea el bucket.
- `argosisp almacenamiento minio`: escribe en el `.env` `ARGOSISP_MINIO=1` y las variables del MinIO incluido (perfil `minio`, solo red interna, credenciales generadas), prepara el bucket, copia los archivos, cambia a `s3`, levanta y repite la copia.
- `argosisp almacenamiento s3`: lo mismo con un S3 externo cuyas variables ya están en el `.env`.
- `argosisp almacenamiento estado` y `argosisp almacenamiento migrar`.
- El volumen `comprobantes` queda como copia; vaciarlo es decisión del operador, después de comprobar.

## 8. Fuera de este contrato

- Los respaldos (`BACKUP_DIR`) siguen en su volumen y en el destino rclone (`contratos/respaldos-y-migracion.md`); la API los pide al agente del servicio `backup`.
- URLs firmadas: no hacen falta; la API sigue sirviendo cada archivo con su permiso y auditoría.
