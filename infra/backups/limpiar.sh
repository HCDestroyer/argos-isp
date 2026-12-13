#!/bin/sh
# Vacía la operación de la base de ArgosIsp y conserva la configuración (`sudo argosisp limpiar`).
#
#   limpiar.sh verificar  [--base B]
#       sale con 3 (y lo explica) si la base tiene DTE de FEL certificados en producción: son
#       documentos fiscales reales y no se borran. 0 si se puede limpiar.
#   limpiar.sh preparar   [--base B] [--nueva N] --respaldo ARCHIVO --salida RESUMEN.json
#       arma la base N (por defecto <base>_limpia) a partir de B, que no se toca:
#         1. pg_dump de B (con la aplicación detenida);
#         2. base N con el mismo dueño y zona (como restaurar.sh) y pg_restore del esquema completo;
#         3. datos solo de las tablas que limpiar-tablas.txt manda conservar (o filtrar);
#         4. referencias de lo conservado a lo vaciado: NULL si la columna lo admite; si no, se
#            detiene (hay que clasificar mejor esa tabla) y borra N;
#         5. índices, llaves, triggers (post-data): las llaves foráneas comprueban que no quedó nada
#            colgando; y conteos: lo conservado igual que en B, lo vaciado en 0.
#       Escribe el RESUMEN (JSON: respaldo, conservadas, vaciadas, descartadas, anuladas) para la fila
#       de auditoría `sistema.base_limpiada`.
#   limpiar.sh cambiar    [--base B] [--nueva N] --anterior A
#       B pasa a llamarse A y N pasa a llamarse B (corta las conexiones a B).
#   limpiar.sh deshacer   [--base B] --anterior A
#       vuelve atrás un `cambiar`: borra la B nueva y A vuelve a llamarse B.
#   limpiar.sh descartar  --anterior A
#       borra A (la base de antes) cuando el sistema ya arrancó con la nueva.
#
# Así la base se reinicia entera, como en una reinstalación, y nunca se borra ni se edita una fila
# del libro ni de la auditoría (CLAUDE.md, regla 4). Lo de antes queda en el respaldo que toma
# `argosisp limpiar` antes de empezar.
#
# Variables: PGHOST, PGPORT, PGUSER, PGPASSWORD (superusuario), DB_OWNER_USER (argosisp_owner),
#   BACKUP_DIR (/backups: ahí va el volcado temporal), ARGOSISP_VERSION (va al resumen),
#   LIMPIAR_TABLAS (por defecto limpiar-tablas.txt junto a este script).
set -eu

uso() { sed -n '2,31p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
log() { printf '%s limpiar: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
morir() { log "ERROR: $*"; exit 1; }

[ $# -ge 1 ] || uso
ACCION="$1"
shift
BASE=argosisp
NUEVA=""
ANTERIOR=""
RESPALDO=""
SALIDA=""
while [ $# -gt 0 ]; do
    case "$1" in
        --base) BASE="$2"; shift 2 ;;
        --nueva) NUEVA="$2"; shift 2 ;;
        --anterior) ANTERIOR="$2"; shift 2 ;;
        --respaldo) RESPALDO="$2"; shift 2 ;;
        --salida) SALIDA="$2"; shift 2 ;;
        -h | --help) uso ;;
        *) echo "opción desconocida: $1" >&2; uso ;;
    esac
done
NUEVA="${NUEVA:-${BASE}_limpia}"
DUENO="${DB_OWNER_USER:-argosisp_owner}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
TABLAS="${LIMPIAR_TABLAS:-$AQUI/limpiar-tablas.txt}"

for n in "$BASE" "$NUEVA" "$ANTERIOR"; do
    case "$n" in
        *[!a-z0-9_]*) morir "nombre de base inválido: $n" ;;
    esac
done

psql_en() {
    base="$1"
    shift
    psql -X -v ON_ERROR_STOP=1 --no-password -At -d "$base" "$@"
}
existe_base() { [ "$(psql_en postgres -c "SELECT 1 FROM pg_database WHERE datname = '$1'")" = 1 ]; }
cortar_conexiones() {
    psql_en postgres -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = '$1' AND pid <> pg_backend_pid()" > /dev/null
}

# DTE de FEL certificados en producción (documentos fiscales reales)
dte_produccion() {
    psql_en "$BASE" -c "SELECT CASE WHEN to_regclass('fiscal.dte') IS NULL THEN 0 ELSE (
        SELECT count(*) FROM fiscal.dte WHERE ambiente = 'produccion'
           AND estado IN ('certificado', 'contingencia', 'anulacion_pendiente', 'anulado')) END"
}

verificar() {
    existe_base "$BASE" || morir "no existe la base $BASE"
    n="$(dte_produccion)"
    if [ "$n" != 0 ]; then
        log "la base tiene $n documentos de FEL certificados en PRODUCCIÓN (facturas o notas con validez fiscal)."
        log "Esos documentos ya existen ante la SAT: borrar la base no los anula y perder su registro deja la"
        log "contabilidad sin respaldo. argosisp limpiar es para servidores de prueba; aquí no se limpia."
        exit 3
    fi
}

# Clasificación de una tabla según limpiar-tablas.txt: conservar, vaciar, filtrar <condición> o
# sin_clasificar. Manda la primera línea que coincide.
clasificar() {
    while IFS= read -r linea || [ -n "$linea" ]; do
        case "$linea" in '' | '#'*) continue ;; esac
        accion="${linea%% *}"
        resto="${linea#* }"
        patron="${resto%% *}"
        # shellcheck disable=SC2254 # el patrón es un comodín a propósito
        case "$1" in
            $patron)
                if [ "$accion" = filtrar ]; then echo "filtrar ${resto#* }"; else echo "$accion"; fi
                return 0
                ;;
        esac
    done < "$TABLAS"
    echo sin_clasificar
}

# Tablas de la base: «tabla<TAB>tabla madre» (la madre solo en particiones)
tablas_de() {
    psql_en "$1" -F "$(printf '\t')" <<'SQL'
SELECT n.nspname || '.' || c.relname, coalesce(pn.nspname || '.' || p.relname, '')
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_inherits i ON c.relispartition AND i.inhrelid = c.oid
  LEFT JOIN pg_class p ON p.oid = i.inhparent
  LEFT JOIN pg_namespace pn ON pn.oid = p.relnamespace
 WHERE c.relkind IN ('r', 'p')
   AND n.nspname NOT IN ('pg_catalog', 'information_schema')
   AND n.nspname NOT LIKE 'pg_toast%'
 ORDER BY 1
SQL
}

conteos() {
    psql_en "$1" -F "$(printf '\t')" <<'SQL' | LC_ALL=C sort
SELECT n.nspname || '.' || c.relname,
       (xpath('/row/c/text()',
              query_to_xml(format('SELECT count(*) AS c FROM ONLY %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind = 'r'
   AND n.nspname NOT IN ('pg_catalog', 'information_schema')
   AND n.nspname NOT LIKE 'pg_toast%'
SQL
}

# Sentencias que se corren en la base nueva, antes de crear las llaves: por cada llave foránea, si
# todas sus columnas admiten NULL, un UPDATE que anula las referencias a filas que no se copiaron
# («anuladas|tabla|llave|n»); si no, la cuenta de esas filas («huerfanas|tabla|llave|n»).
sentencias_llaves() {
    psql_en "$BASE" <<'SQL'
WITH fk AS (
    SELECT c.conname,
           format('%I.%I', n.nspname, t.relname) AS tabla,
           format('%I.%I', rn.nspname, r.relname) AS ref,
           string_agg(format('%I = NULL', ka.attname), ', ' ORDER BY k.i) AS anular,
           string_agg(format('k.%I IS NOT NULL', ka.attname), ' AND ' ORDER BY k.i) AS presentes,
           string_agg(format('r.%I = k.%I', ra.attname, ka.attname), ' AND ' ORDER BY k.i) AS cruce,
           bool_and(NOT ka.attnotnull) AS anulable
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_class r ON r.oid = c.confrelid
      JOIN pg_namespace rn ON rn.oid = r.relnamespace
      CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(col, refcol, i)
      JOIN pg_attribute ka ON ka.attrelid = c.conrelid AND ka.attnum = k.col
      JOIN pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.refcol
     WHERE c.contype = 'f' AND c.conparentid = 0
     GROUP BY c.oid, c.conname, n.nspname, t.relname, rn.nspname, r.relname
)
SELECT CASE WHEN anulable THEN
    format('WITH u AS (UPDATE %s k SET %s WHERE %s AND NOT EXISTS (SELECT 1 FROM %s r WHERE %s) RETURNING 1) SELECT %L || count(*) FROM u;',
           tabla, anular, presentes, ref, cruce, 'anuladas|' || tabla || '|' || conname || '|')
ELSE
    format('SELECT %L || count(*) FROM %s k WHERE %s AND NOT EXISTS (SELECT 1 FROM %s r WHERE %s);',
           'huerfanas|' || tabla || '|' || conname || '|', tabla, presentes, ref, cruce)
END
  FROM fk ORDER BY tabla, conname
SQL
}

crear_base_vacia() {
    for rol in "$DUENO" argosisp_app; do
        [ "$(psql_en postgres -c "SELECT 1 FROM pg_roles WHERE rolname = '$rol'")" = 1 ] ||
            morir "falta el rol $rol: corre infra/postgres/usuarios.sh en este servidor"
    done
    psql_en postgres -c "CREATE DATABASE \"$1\" OWNER \"$DUENO\"" > /dev/null
    psql_en postgres -c "ALTER DATABASE \"$1\" SET timezone TO 'UTC'" > /dev/null
    psql_en "$1" -c "REVOKE CREATE ON SCHEMA public FROM PUBLIC" > /dev/null
}

preparar() {
    [ -n "$RESPALDO" ] || morir "falta --respaldo (el respaldo tomado antes de limpiar)"
    [ -n "$SALIDA" ] || morir "falta --salida"
    [ -f "$TABLAS" ] || morir "no encuentro $TABLAS"
    verificar
    if existe_base "$NUEVA"; then
        log "borrando $NUEVA (quedó de una limpieza que no terminó)"
        psql_en postgres -c "DROP DATABASE \"$NUEVA\" WITH (FORCE)" > /dev/null
    fi
    TMP="$(mktemp -d "${BACKUP_DIR:-/tmp}/.limpiar.XXXXXX")"
    exito=false
    # shellcheck disable=SC2064 # se expande ahora a propósito
    trap "rm -rf '$TMP'; \$exito || psql -X --no-password -d postgres -c 'DROP DATABASE IF EXISTS \"$NUEVA\" WITH (FORCE)' > /dev/null 2>&1 || true" EXIT

    # Clasificación de las tablas de la base actual
    tablas_de "$BASE" > "$TMP/tablas"
    : > "$TMP/conservar"
    : > "$TMP/vaciar"
    : > "$TMP/filtrar"
    : > "$TMP/sin_clasificar"
    while IFS="$(printf '\t')" read -r tabla madre; do
        clase="$(clasificar "${madre:-$tabla}")"
        case "$clase" in
            conservar) echo "$tabla" >> "$TMP/conservar" ;;
            vaciar) echo "$tabla" >> "$TMP/vaciar" ;;
            filtrar\ *) echo "$tabla" >> "$TMP/conservar"; printf '%s\t%s\n' "$tabla" "${clase#filtrar }" >> "$TMP/filtrar" ;;
            *) echo "$tabla" >> "$TMP/conservar"; echo "$tabla" >> "$TMP/sin_clasificar" ;;
        esac
    done < "$TMP/tablas"
    if [ -s "$TMP/sin_clasificar" ]; then
        log "aviso: tablas sin clasificar en limpiar-tablas.txt (se conservan): $(tr '\n' ' ' < "$TMP/sin_clasificar")"
    fi
    log "$(wc -l < "$TMP/conservar" | tr -d ' ') tablas se conservan y $(wc -l < "$TMP/vaciar" | tr -d ' ') quedan vacías"

    # 1. Volcado de la base actual (la aplicación está detenida)
    log "pg_dump de $BASE"
    pg_dump --format=custom --compress=1 --no-password --dbname="$BASE" --file="$TMP/base.dump"
    pg_restore --list "$TMP/base.dump" > "$TMP/toc"
    # Sin los datos de las tablas que se vacían (las líneas «TABLE DATA esquema tabla dueño»)
    awk -v lista="$TMP/vaciar" '
        BEGIN { while ((getline t < lista) > 0) vaciar[t] = 1 }
        $4 == "TABLE" && $5 == "DATA" && (($6 "." $7) in vaciar) { print ";" $0; next }
        { print }
    ' "$TMP/toc" > "$TMP/toc.limpio"

    # 2. Base nueva: esquema completo y datos de lo conservado
    log "base nueva $NUEVA"
    crear_base_vacia "$NUEVA"
    pg_restore --exit-on-error --no-password --dbname="$NUEVA" --section=pre-data -L "$TMP/toc.limpio" "$TMP/base.dump"
    pg_restore --exit-on-error --no-password --dbname="$NUEVA" --section=data -L "$TMP/toc.limpio" "$TMP/base.dump"

    # 3. Filas que no se copian (referencias sin llave foránea a lo vaciado)
    : > "$TMP/resultados"
    while IFS="$(printf '\t')" read -r tabla condicion; do
        [ -n "$tabla" ] || continue
        psql_en "$NUEVA" -c "WITH d AS (DELETE FROM $tabla WHERE $condicion RETURNING 1) SELECT 'descartadas|$tabla||' || count(*) FROM d" >> "$TMP/resultados"
    done < "$TMP/filtrar"

    # 4. Referencias de lo conservado a lo vaciado
    sentencias_llaves > "$TMP/llaves.sql"
    psql_en "$NUEVA" -f "$TMP/llaves.sql" >> "$TMP/resultados"
    if grep -E '^huerfanas\|' "$TMP/resultados" | grep -vE '\|0$' > "$TMP/huerfanas"; then
        log "estas tablas conservadas apuntan a filas que se vacían y la columna no admite NULL:"
        sed 's/^huerfanas|/  /' "$TMP/huerfanas" >&2
        morir "la limpieza se detuvo sin tocar $BASE: hay que clasificar esas tablas en limpiar-tablas.txt"
    fi
    grep -E '^anuladas\|' "$TMP/resultados" | grep -vE '\|0$' | while IFS='|' read -r _ tabla llave n; do
        log "$tabla: $n referencias a datos vaciados quedan en NULL ($llave)"
    done || true

    # 5. Índices, llaves foráneas y triggers: aquí fallaría cualquier referencia colgando
    log "índices, llaves y triggers"
    pg_restore --exit-on-error --no-password --dbname="$NUEVA" --section=post-data -L "$TMP/toc.limpio" "$TMP/base.dump"

    # Comprobación: lo conservado igual que en la base actual (menos lo descartado), lo vaciado en 0
    conteos "$BASE" > "$TMP/conteos_antes"
    conteos "$NUEVA" > "$TMP/conteos_despues"
    errores=0
    while IFS="$(printf '\t')" read -r tabla despues; do
        antes="$(awk -F '\t' -v t="$tabla" '$1 == t { print $2 }' "$TMP/conteos_antes")"
        if grep -qxF "$tabla" "$TMP/vaciar"; then
            [ "$despues" = 0 ] || { log "$tabla debía quedar vacía y tiene $despues filas"; errores=$((errores + 1)); }
        else
            descartadas="$(awk -F '|' -v t="$tabla" '$1 == "descartadas" && $2 == t { print $4 }' "$TMP/resultados")"
            esperado=$((${antes:-0} - ${descartadas:-0}))
            [ "$despues" = "$esperado" ] || { log "$tabla: $despues filas y se esperaban $esperado"; errores=$((errores + 1)); }
        fi
    done < "$TMP/conteos_despues"
    [ "$errores" = 0 ] || morir "la base nueva no quedó como se esperaba ($errores tablas): $BASE no se tocó"

    # Resumen para la auditoría (sistema.base_limpiada)
    {
        printf '{\n  "respaldo": "%s",\n  "version": "%s",\n  "vaciadas": %s,\n  "conservadas": [' \
            "$RESPALDO" "${ARGOSISP_VERSION:-desarrollo}" "$(wc -l < "$TMP/vaciar" | tr -d ' ')"
        sep=""
        while IFS="$(printf '\t')" read -r tabla madre; do
            [ -z "$madre" ] || continue
            grep -qxF "$tabla" "$TMP/conservar" || continue
            printf '%s"%s"' "$sep" "$tabla"
            sep=", "
        done < "$TMP/tablas"
        printf '],\n  "descartadas": {'
        # shellcheck disable=SC2030 # el separador vive dentro del pipeline
        sep=""
        grep -E '^descartadas\|' "$TMP/resultados" | while IFS='|' read -r _ tabla _ n; do
            printf '%s"%s": %s' "$sep" "$tabla" "$n"
            sep=", "
        done
        printf '},\n  "anuladas": {'
        # shellcheck disable=SC2030,SC2031 # cada pipeline lleva su propio separador
        sep=""
        grep -E '^anuladas\|' "$TMP/resultados" | grep -vE '\|0$' | while IFS='|' read -r _ tabla llave n; do
            printf '%s"%s.%s": %s' "$sep" "$tabla" "$llave" "$n"
            sep=", "
        done
        printf '}\n}\n'
    } > "$TMP/resumen.json"
    mkdir -p "$(dirname "$SALIDA")"
    cp "$TMP/resumen.json" "$SALIDA"
    exito=true
    log "base $NUEVA lista: $(awk -F '\t' '{ s += $2 } END { print s + 0 }' "$TMP/conteos_despues") filas de configuración (antes $(awk -F '\t' '{ s += $2 } END { print s + 0 }' "$TMP/conteos_antes") en total)"
}

cambiar() {
    [ -n "$ANTERIOR" ] || morir "falta --anterior"
    existe_base "$NUEVA" || morir "no existe $NUEVA (corre antes preparar)"
    existe_base "$ANTERIOR" && morir "ya existe $ANTERIOR"
    cortar_conexiones "$BASE"
    psql_en postgres -c "ALTER DATABASE \"$BASE\" RENAME TO \"$ANTERIOR\"" > /dev/null
    if ! psql_en postgres -c "ALTER DATABASE \"$NUEVA\" RENAME TO \"$BASE\"" > /dev/null; then
        psql_en postgres -c "ALTER DATABASE \"$ANTERIOR\" RENAME TO \"$BASE\"" > /dev/null
        morir "no pude renombrar $NUEVA; $BASE quedó como estaba"
    fi
    log "$BASE es ahora la base limpia; la de antes quedó como $ANTERIOR"
}

deshacer() {
    [ -n "$ANTERIOR" ] || morir "falta --anterior"
    existe_base "$ANTERIOR" || morir "no existe $ANTERIOR: vuelve con el respaldo (argosisp restaurar)"
    if existe_base "$BASE"; then
        cortar_conexiones "$BASE"
        psql_en postgres -c "DROP DATABASE \"$BASE\" WITH (FORCE)" > /dev/null
    fi
    psql_en postgres -c "ALTER DATABASE \"$ANTERIOR\" RENAME TO \"$BASE\"" > /dev/null
    log "$BASE volvió a ser la base de antes de limpiar"
}

descartar() {
    [ -n "$ANTERIOR" ] || morir "falta --anterior"
    existe_base "$ANTERIOR" || return 0
    psql_en postgres -c "DROP DATABASE \"$ANTERIOR\" WITH (FORCE)" > /dev/null
    log "borrada $ANTERIOR (lo de antes está en el respaldo)"
}

case "$ACCION" in
    verificar) verificar ;;
    preparar) preparar ;;
    cambiar) cambiar ;;
    deshacer) deshacer ;;
    descartar) descartar ;;
    *) uso ;;
esac
