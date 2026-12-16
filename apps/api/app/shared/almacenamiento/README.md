# Almacenamiento de archivos (`#shared/almacenamiento`)

Capa única para los archivos subidos o generados por la API (CLAUDE.md §14; contrato `.claude/integration/contratos/almacenamiento.md`). Ningún módulo escribe ni lee en `COMPROBANTES_DIR` por su cuenta: todos usan `espacio('<carpeta>', mensajes)`.

- `tipos.ts`: interfaz `ControladorAlmacenamiento` (`guardar` con bytes o flujo, `leer`, `leerFlujo` con rango, `info`, `borrar`, `listar`, `aRutaLocal`, `probar`), errores (`ArchivoNoEncontrado`, `ArchivoExistente`, `ClaveInvalida`) y `validarClave`.
- `local.ts`: la carpeta `COMPROBANTES_DIR` (por defecto; desarrollo y pruebas). Un flujo se escribe en `.parcial` y se publica con un enlace duro al terminar.
- `s3.ts`: cualquier S3 compatible (`@aws-sdk/client-s3` + `@aws-sdk/lib-storage` para subir en flujo por partes). `asegurarBucket` para el MinIO incluido.
- `index.ts`: `almacenamiento()` según `ALMACENAMIENTO_CONTROLADOR`, `fijarAlmacenamiento()` (pruebas), `espacio()` (traduce clave inválida o archivo ausente a 404 con el texto del módulo).
- `migrar.ts`: copia idempotente entre controladores (`node ace almacenamiento:migrar`).

Comandos: `node ace almacenamiento:preparar` (servicio `migrate` de producción) y `node ace almacenamiento:migrar [--dry-run] [--verificar]`.

No emite ni consume eventos: los módulos que guardan archivos emiten los suyos.

Pruebas: `tests/shared/almacenamiento.spec.ts` corre el mismo contrato con `local` y con `s3` (servidor S3 falso en memoria, `tests/shared/s3_falso.ts`; con `S3_PRUEBAS_ENDPOINT` usa un MinIO real, p. ej. `docker compose -f infra/docker-compose.yml --profile minio up -d minio`), la migración y los módulos (comprobantes, logos, anuncios, inventario, importación y exportación) contra S3.
