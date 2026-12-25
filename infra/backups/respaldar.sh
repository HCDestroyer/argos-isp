#!/bin/sh
# Respaldo de la base de ArgosIsp (tarea 9). Una ejecución = un respaldo.
#
#   respaldar.sh                 # usa las variables de abajo
#
# Lo corre el servicio `backup` del compose (programar.sh, una vez al día) y se puede correr a mano:
#   docker compose -f infra/docker-compose.yml exec backup respaldar.sh
#
# Produce en BACKUP_DIR (<clave> = <base>-<AAAAMMDDTHHMMSSZ>, o <base>-<marca>-manual si BACKUP_ORIGEN=manual):
#   <clave>.dump[.age]                     pg_dump formato custom (comprimido), cifrado si hay destinatarios
#   ...dump[.age].sha256                   suma para verificar la copia
#   ...dump.conteos                        filas por tabla según el propio dump (restaurar.sh las compara)
#   ...dump.meta                           JSON (meta.mjs, R2): versión de ArgosIsp, última migración, fecha,
#                                          filas por schema y huella de AAA_PPP_KEY (nunca la clave). Sin
#                                          cifrar a propósito: restaurar.sh lo lee antes de descifrar
#   <base>-<marca>.comprobantes.tar.gz[.age]  archivos de COMPROBANTES_DIR (tar comprimido, cifrado igual
#                                          que el dump), con su .sha256
#   ...comprobantes.conteo                 cantidad de archivos dentro del tar (restaurar.sh la compara)
#   ...dump.remoto                         marca de que el juego ya está en BACKUP_RCLONE_DESTINO (si falta
#                                          con destino configurado, el respaldo está «solo local» y la
#                                          siguiente corrida reintenta la copia)
#   .trabajos/<BACKUP_TRABAJO>.json        estado del trabajo (en_curso, listo, fallido) si BACKUP_TRABAJO
#                                          tiene valor: lo lee el agente (agente.mjs) y de ahí la API
#
# Variables:
#   PGHOST, PGPORT, PGUSER, PGPASSWORD   conexión (superusuario o el dueño de la base)
#   BACKUP_BASE            base a respaldar (argosisp)
#   BACKUP_DIR             directorio destino; móntalo en un disco externo o NFS (/backups)
#   BACKUP_RETENCION_DIAS  borra respaldos con más días que esto, local y remoto (14)
#   BACKUP_AGE_RECIPIENTS  claves públicas de age separadas por espacio (vacío = sin cifrar)
#   BACKUP_RCLONE_DESTINO  destino de rclone (p. ej. s3:argosisp-respaldos/prod); vacío = solo local.
#                          La configuración del remoto va en RCLONE_CONFIG_* o rclone.conf montado.
#                          Al remoto solo sale lo cifrado (INF-7, auditoría 2026-12): sin
#                          BACKUP_AGE_RECIPIENTS el respaldo queda solo local, con aviso, y no se
#                          sube nada; un respaldo viejo sin cifrar nunca se sube aunque después haya
#                          clave. La clave se genera o se carga con `argosisp clave-respaldos`.
#   ARGOSISP_VERSION       versión instalada (la trae la imagen `backup`); va al .meta
#   AAA_PPP_KEY            solo para calcular la huella del .meta; sin ella la huella queda en null
#   COMPROBANTES_DIR       carpeta de los comprobantes de depósito (los archivos no están en Postgres).
#                          Vacía = no se respaldan archivos; con valor, la carpeta debe existir.
#                          El tar se hace DESPUÉS del dump: todo comprobante del dump tiene su archivo.
#   ALMACENAMIENTO_CONTROLADOR  s3 = los archivos viven en un bucket (ALMACENAMIENTO_S3_*, almacen_s3.sh):
#                          se copian con rclone a BACKUP_DIR/.archivos-s3 (espejo incremental) y ese
#                          espejo es el que va al tar, en lugar de COMPROBANTES_DIR.
#   BACKUP_ORIGEN          programado (por defecto) o manual (pedido desde el panel, fase E). Los manuales
#                          llevan -manual en el nombre: la retención no los borra (se borran desde el panel)
#   BACKUP_TRABAJO         id del trabajo ([a-z0-9-]); con valor se escribe .trabajos/<id>.json
#   BACKUP_BLOQUEO         esperar (por defecto): si hay otro respaldo en curso en BACKUP_DIR, espera a que
#                          termine; no_esperar: sale con 75 («ya hay un respaldo en curso»)
#   BACKUP_RESULTADO       archivo donde dejar la clave del respaldo al terminar bien (lo usa el agente)
#
# Retención: los automáticos con más de BACKUP_RETENCION_DIAS días se borran, salvo los 3 más nuevos
# (nunca se queda sin respaldos aunque el servicio haya estado parado). Los manuales no se tocan.
# Salida: 0 bien (aunque la copia remota falle: queda «solo local» y se reintenta), 75 ocupado, otro
# código si el respaldo falló (no deja nada a medias: los .parcial se borran).
set -eu

BASE="${BACKUP_BASE:-argosisp}"
DIR="${BACKUP_DIR:-/backups}"
RETENCION="${BACKUP_RETENCION_DIAS:-14}"
RECIPIENTES="${BACKUP_AGE_RECIPIENTS:-}"
REMOTO="${BACKUP_RCLONE_DESTINO:-}"
COMPROBANTES="${COMPROBANTES_DIR:-}"
ORIGEN="${BACKUP_ORIGEN:-programado}"
TRABAJO="${BACKUP_TRABAJO:-}"
BLOQUEO="${BACKUP_BLOQUEO:-esperar}"
# Respaldos automáticos que la retención nunca borra (los más nuevos)
CONSERVAR=3

log() { printf '%s respaldar: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
ahora() { date -u +%Y-%m-%dT%H:%M:%SZ; }

case "$RETENCION" in
    '' | *[!0-9]*) log "BACKUP_RETENCION_DIAS debe ser un número de días"; exit 2 ;;
esac
case "$BASE" in
    '' | *[!a-z0-9_]*) log "BACKUP_BASE solo admite minúsculas, dígitos y _"; exit 2 ;;
esac
case "$ORIGEN" in
    programado | manual) ;;
    *) log "BACKUP_ORIGEN debe ser programado o manual"; exit 2 ;;
esac
case "$TRABAJO" in
    *[!a-z0-9-]*) log "BACKUP_TRABAJO solo admite minúsculas, dígitos y -"; exit 2 ;;
esac
mkdir -p "$DIR"

# Estado del trabajo para el agente (agente.mjs): JSON con valores que salen de este script (nunca
# texto de un comando externo), así no hace falta escapar nada.
inicio_trabajo="$(ahora)"
fase="preparación"
trabajo_json() { # estado clave causa
    [ -n "$TRABAJO" ] || return 0
    mkdir -p "$DIR/.trabajos"
    {
        printf '{"id":"%s","origen":"%s","estado":"%s","inicio":"%s",' "$TRABAJO" "$ORIGEN" "$1" "$inicio_trabajo"
        if [ "$1" = en_curso ]; then printf '"fin":null,'; else printf '"fin":"%s",' "$(ahora)"; fi
        if [ -n "$2" ]; then printf '"clave":"%s",' "$2"; else printf '"clave":null,'; fi
        if [ -n "$3" ]; then printf '"causa":"%s",' "$3"; else printf '"causa":null,'; fi
        printf '"aviso":%s}\n' "${aviso_json:-null}"
    } > "$DIR/.trabajos/.$TRABAJO.json.tmp"
    mv -f "$DIR/.trabajos/.$TRABAJO.json.tmp" "$DIR/.trabajos/$TRABAJO.json"
}
aviso_json=null
terminado=false
al_salir() {
    rc=$?
    rm -f "${parcial:-}" "${tarparcial:-}"
    if ! $terminado; then
        if [ "$rc" -eq 75 ]; then
            trabajo_json fallido "" "Ya hay un respaldo en curso; intenta cuando termine"
        else
            trabajo_json fallido "" "Falló: $fase (código $rc). Detalle en el registro del servicio backup"
        fi
    fi
}
trap al_salir EXIT

# shellcheck source=infra/backups/almacen_s3.sh disable=SC1091
. "$(dirname "$0")/almacen_s3.sh"
if almacen_es_s3; then
    command -v rclone > /dev/null || { log "ALMACENAMIENTO_CONTROLADOR=s3 necesita rclone"; exit 2; }
    COMPROBANTES="$DIR/.archivos-s3"
    mkdir -p "$COMPROBANTES"
fi

if [ -n "$COMPROBANTES" ] && [ ! -d "$COMPROBANTES" ]; then
    fase="comprobantes: COMPROBANTES_DIR no existe"
    log "COMPROBANTES_DIR=$COMPROBANTES no existe (¿falta montar el volumen?)"
    exit 2
fi

# Un solo respaldo a la vez por carpeta (programado, manual o `argosisp respaldar`). flock suelta el
# bloqueo solo si el proceso muere. Sin flock (otro sistema) se sigue como antes.
if command -v flock > /dev/null; then
    exec 9> "$DIR/.respaldo.bloqueo"
    if ! flock -n 9; then
        if [ "$BLOQUEO" = no_esperar ]; then
            log "ya hay un respaldo en curso en $DIR"
            exit 75
        fi
        log "hay otro respaldo en curso en $DIR: espero a que termine"
        flock 9
    fi
fi
trabajo_json en_curso "" ""

# Cifra con age si hay destinatarios: cifrar <origen> <destino>. Borra el origen.
cifrar() {
    args=""
    for r in $RECIPIENTES; do args="$args -r $r"; done
    # shellcheck disable=SC2086
    age $args -o "$2" "$1"
    rm -f "$1"
}

marca="$(date -u +%Y%m%dT%H%M%SZ)"
clave="$BASE-$marca"
[ "$ORIGEN" = programado ] || clave="$clave-manual"
nombre="$clave.dump"
parcial="$DIR/.$nombre.parcial"
tarparcial="$DIR/.$clave.comprobantes.tar.gz.parcial"

log "pg_dump de $BASE ($ORIGEN)"
fase="pg_dump de la base"
pg_dump --format=custom --compress=6 --no-password --dbname="$BASE" --file="$parcial"
# El archivo debe poder leerse antes de darlo por bueno.
fase="verificación del dump (pg_restore --list)"
pg_restore --list "$parcial" > /dev/null

# Filas por tabla tal como quedaron en el dump (los COPY de cada tabla, una fila por línea).
"$(dirname "$0")/conteos_dump.sh" "$parcial" > "$DIR/$nombre.conteos"

# Metadatos (R2): versión, última migración, filas por schema y huella de la clave. Un fallo aquí avisa
# pero no tumba el respaldo: sin .meta restaurar.sh solo se salta la comprobación de versión.
if command -v node > /dev/null; then
    migracion="$(psql -X --no-password -At -d "$BASE" \
        -c 'SELECT name FROM adonis_schema ORDER BY id DESC LIMIT 1' 2> /dev/null || true)"
    node "$(dirname "$0")/meta.mjs" escribir --base "$BASE" --version "${ARGOSISP_VERSION:-desarrollo}" \
        --migracion "$migracion" --conteos "$DIR/$nombre.conteos" --salida "$DIR/$nombre.meta" \
        --origen "$ORIGEN" --trabajo "${TRABAJO:-}" ||
        log "aviso: no se pudo escribir $nombre.meta"
else
    log "aviso: sin node no se escribe $nombre.meta"
fi

final="$DIR/$nombre"
fase="cifrado con age"
if [ -n "$RECIPIENTES" ]; then
    final="$final.age"
    cifrar "$parcial" "$final"
else
    mv "$parcial" "$final"
fi
(cd "$DIR" && sha256sum "$(basename "$final")" > "$(basename "$final").sha256")
log "listo $(basename "$final") ($(du -h "$final" | cut -f1), $(wc -l < "$DIR/$nombre.conteos") tablas)"

# Archivos de los comprobantes: tar comprimido con dueños numéricos (el usuario node de la imagen de
# api), contado desde el propio tar y cifrado igual que el dump.
tarfinal=""
if almacen_es_s3; then
    # Después del dump, igual que la carpeta: todo archivo que la base nombra ya está en el bucket
    fase="copia del almacenamiento S3"
    log "copiando el bucket $(almacen_ruta | sed 's/^argosarchivos://') a $COMPROBANTES"
    almacen_espejo "$COMPROBANTES"
fi
if [ -n "$COMPROBANTES" ]; then
    fase="tar de los comprobantes"
    tarnombre="$clave.comprobantes.tar.gz"
    tar -czf "$tarparcial" -C "$COMPROBANTES" --numeric-owner .
    tar -tzf "$tarparcial" | grep -vc '/$' > "$DIR/$clave.comprobantes.conteo" || true
    tarfinal="$DIR/$tarnombre"
    if [ -n "$RECIPIENTES" ]; then
        tarfinal="$tarfinal.age"
        cifrar "$tarparcial" "$tarfinal"
    else
        mv "$tarparcial" "$tarfinal"
    fi
    (cd "$DIR" && sha256sum "$(basename "$tarfinal")" > "$(basename "$tarfinal").sha256")
    log "listo $(basename "$tarfinal") ($(du -h "$tarfinal" | cut -f1), $(cat "$DIR/$clave.comprobantes.conteo") archivos)"
fi

# Desde aquí el respaldo está completo: lo que falle después (retención, copia remota) avisa y no lo
# invalida.
fase="retención"
terminado=true
[ -z "${BACKUP_RESULTADO:-}" ] || printf '%s\n' "$clave" > "$BACKUP_RESULTADO"

# Respaldos completos en DIR (el dump final), uno por línea: `respaldos_en_dir automaticos|todos`
respaldos_en_dir() {
    for f in "$DIR/$BASE"-*.dump "$DIR/$BASE"-*.dump.age; do
        [ -f "$f" ] && printf '%s\n' "${f##*/}"
    done | if [ "$1" = automaticos ]; then
        grep -E "^$BASE-[0-9]{8}T[0-9]{6}Z\.dump(\.age)?\$"
    else
        grep -E "^$BASE-[0-9]{8}T[0-9]{6}Z(-manual)?\.dump(\.age)?\$"
    fi || true
}

# Retención local: automáticos (respaldos, comprobantes, sumas, conteos y marcas) más viejos que
# RETENCION días, salvo los CONSERVAR más nuevos. Los manuales (-manual) no se tocan.
set --
for f in $(respaldos_en_dir automaticos | sort -r | head -n "$CONSERVAR"); do
    set -- "$@" ! -name "${f%%.dump*}.*"
done
find "$DIR" -maxdepth 1 -type f \( -name "$BASE-*.dump*" -o -name "$BASE-*.comprobantes.*" \) \
    ! -name "$BASE-*-manual.*" "$@" -mtime "+$RETENCION" -print -delete |
    sed 's/^/retención: borrado /' || log "aviso: la retención local falló"

# Copia remota del juego <clave>.*: si falla, el respaldo queda «solo local» (sin .dump.remoto) y la
# siguiente corrida la reintenta junto con los demás que estén solo en local.
# Solo sale lo cifrado (INF-7): el dump y el tar .age con sus sumas, y los conteos y el .meta, que no
# llevan datos de clientes (nombres de tabla, filas, versión y huella de la clave). Nunca un .dump ni
# un .tar.gz en claro.
copiar_remoto() { # clave
    for f in "$DIR/$1".dump.age "$DIR/$1".dump.age.sha256 "$DIR/$1".dump.conteos "$DIR/$1".dump.meta \
        "$DIR/$1".comprobantes.tar.gz.age "$DIR/$1".comprobantes.tar.gz.age.sha256 \
        "$DIR/$1".comprobantes.conteo; do
        [ -f "$f" ] || continue
        rclone copy "$f" "$REMOTO" || return 1
    done
    printf '%s %s\n' "$(ahora)" "$REMOTO" > "$DIR/$1.dump.remoto"
}
if [ -n "$REMOTO" ] && [ -z "$RECIPIENTES" ]; then
    # Antes de la auditoría 2026-12 se copiaba en claro: ahora se avisa y no se sube nada. Los respaldos
    # locales siguen igual y la retención remota no corre (no borra las copias que ya hay allá mientras
    # no llegan nuevas).
    log "aviso: hay destino remoto pero no hay clave age (BACKUP_AGE_RECIPIENTS): el respaldo NO se copia a $REMOTO y queda solo en este servidor. Configura la clave con: argosisp clave-respaldos generar"
    aviso_json='"Sin clave de cifrado (age): el respaldo no se copió al almacenamiento remoto y quedó solo en este servidor. Configúrala con argosisp clave-respaldos generar"'
elif [ -n "$REMOTO" ]; then
    fase="copia remota"
    log "copiando a $REMOTO"
    fallidas=0
    sin_cifrar=0
    for f in $(respaldos_en_dir todos); do
        c="${f%%.dump*}"
        [ ! -f "$DIR/$c.dump.remoto" ] || continue
        # Un respaldo de antes de tener clave nunca sale en claro: queda solo local
        if [ ! -f "$DIR/$c.dump.age" ]; then
            sin_cifrar=$((sin_cifrar + 1))
            continue
        fi
        if copiar_remoto "$c"; then
            [ "$c" = "$clave" ] || log "copia remota reintentada: $c"
        else
            fallidas=$((fallidas + 1))
            log "aviso: la copia remota de $c falló (queda solo local; se reintenta en la siguiente corrida)"
        fi
    done
    [ "$sin_cifrar" -eq 0 ] ||
        log "aviso: $sin_cifrar respaldo(s) anteriores sin cifrar quedan solo en este servidor: no se suben en claro"
    if [ "$fallidas" -gt 0 ]; then
        aviso_json='"La copia remota falló: el respaldo quedó solo local y se reintenta en la siguiente corrida"'
    fi
    # Retención remota con las mismas reglas: ni los manuales ni los CONSERVAR más nuevos
    set -- --filter "- $BASE-*-manual.*"
    for f in $(respaldos_en_dir automaticos | sort -r | head -n "$CONSERVAR"); do
        set -- "$@" --filter "- ${f%%.dump*}.*"
    done
    rclone delete "$REMOTO" --min-age "${RETENCION}d" "$@" --filter "+ $BASE-*.dump*" \
        --filter "+ $BASE-*.comprobantes.*" --filter "- *" || log "aviso: la retención remota falló"
fi
trabajo_json listo "$clave" ""
