#!/bin/sh
# Funciones para respaldar y restaurar el almacenamiento de archivos cuando es S3
# (ALMACENAMIENTO_CONTROLADOR=s3; .claude/integration/contratos/almacenamiento.md §6). Las cargan
# respaldar.sh y restaurar.sh con `. almacen_s3.sh`; no se ejecuta sola.
#
# El remoto de rclone se define solo con variables RCLONE_CONFIG_ARGOSARCHIVOS_* puestas en el entorno
# de cada llamada (nunca en la línea de comandos, que se ve en `ps`, ni en un archivo): no toca el
# remoto de BACKUP_RCLONE_DESTINO ni su rclone.conf.

almacen_es_s3() { [ "${ALMACENAMIENTO_CONTROLADOR:-local}" = s3 ]; }

# Ruta del bucket con su prefijo: <bucket>[/<prefijo>]
almacen_ruta() {
    : "${ALMACENAMIENTO_S3_BUCKET:?Falta ALMACENAMIENTO_S3_BUCKET con ALMACENAMIENTO_CONTROLADOR=s3}"
    prefijo="$(printf '%s' "${ALMACENAMIENTO_S3_PREFIJO:-}" | sed 's#^/*##; s#/*$##')"
    if [ -n "$prefijo" ]; then
        printf 'argosarchivos:%s/%s' "$ALMACENAMIENTO_S3_BUCKET" "$prefijo"
    else
        printf 'argosarchivos:%s' "$ALMACENAMIENTO_S3_BUCKET"
    fi
}

# almacen_rclone <args de rclone...> con el remoto argosarchivos: definido por el entorno
almacen_rclone() {
    if [ -n "${ALMACENAMIENTO_S3_ENDPOINT:-}" ]; then proveedor=Other; else proveedor=AWS; fi
    case "${ALMACENAMIENTO_S3_FORZAR_RUTA:-true}" in
        false | 0 | no) ruta_forzada=false ;;
        *) ruta_forzada=true ;;
    esac
    RCLONE_CONFIG_ARGOSARCHIVOS_TYPE=s3 \
        RCLONE_CONFIG_ARGOSARCHIVOS_PROVIDER="$proveedor" \
        RCLONE_CONFIG_ARGOSARCHIVOS_ENDPOINT="${ALMACENAMIENTO_S3_ENDPOINT:-}" \
        RCLONE_CONFIG_ARGOSARCHIVOS_REGION="${ALMACENAMIENTO_S3_REGION:-us-east-1}" \
        RCLONE_CONFIG_ARGOSARCHIVOS_ACCESS_KEY_ID="${ALMACENAMIENTO_S3_ACCESS_KEY:-}" \
        RCLONE_CONFIG_ARGOSARCHIVOS_SECRET_ACCESS_KEY="${ALMACENAMIENTO_S3_SECRET_KEY:-}" \
        RCLONE_CONFIG_ARGOSARCHIVOS_FORCE_PATH_STYLE="$ruta_forzada" \
        RCLONE_CONFIG_ARGOSARCHIVOS_NO_CHECK_BUCKET=true \
        rclone "$@"
}

# almacen_espejo <carpeta>: deja en <carpeta> una copia exacta del bucket (incremental: solo baja lo
# nuevo o cambiado y quita lo que ya no está). Sin las marcas de salud ni subidas a medias.
almacen_espejo() {
    mkdir -p "$1"
    almacen_rclone sync "$(almacen_ruta)" "$1" --exclude '.salud/**' --exclude '*.parcial' --fast-list
}

# almacen_subir <carpeta>: copia al bucket los archivos de <carpeta> (nunca borra nada del bucket) y
# comprueba que todos quedaron (rclone check --one-way: tamaño y suma)
almacen_subir() {
    almacen_rclone copy "$1" "$(almacen_ruta)" --no-update-modtime
    almacen_rclone check "$1" "$(almacen_ruta)" --one-way
}
