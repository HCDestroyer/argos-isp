#!/usr/bin/env bash
# Prueba de infra/backups/limpiar.sh (`argosisp limpiar`) sobre una copia de la base que dejaron las
# pruebas de apps/api (todas las tablas con datos reales de la suite):
#
#   1. con un DTE de FEL certificado en producción, `verificar` y `preparar` se niegan (código 3);
#   2. `preparar` arma la base limpia sin tocar la original y `cambiar` la pone en su lugar: sin
#      clientes, servicios, facturas, asientos ni auditoría; con las mismas empresas, usuarios,
#      routers (y su WireGuard), redes, planes y configuración fiscal;
#   3. sobre la base limpia la API migra, siembra, deja `sistema.base_limpiada` en la auditoría y el
#      libro cuadra (`contabilidad:verificar`);
#   4. `deshacer` devuelve la base de antes.
#
#   PGHOST=localhost PGUSER=argosisp PGPASSWORD=argosisp DB_OWNER_USER=argosisp \
#     infra/ci/probar-limpiar.sh [base_origen]          # por defecto argosisp_test
#
# Usa las bases <origen>_limpiar (copia), <origen>_limpiar_limpia y <origen>_limpiar_antes, y las
# borra al terminar.
set -Eeuo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
ORIGEN="${1:-argosisp_test}"
COPIA="${ORIGEN}_limpiar"
ANTES="${COPIA}_antes"
TMP="$(mktemp -d)"
export BACKUP_DIR="$TMP"
LIMPIAR="$RAIZ/infra/backups/limpiar.sh"

fallar() { printf '\033[31mFALLÓ:\033[0m %s\n' "$*" >&2; exit 1; }
paso() { printf '\n\033[1m%s\033[0m\n' "$*"; }
sql() { psql -X -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }
borrar_bases() {
    for b in "$COPIA" "${COPIA}_limpia" "$ANTES"; do
        psql -X -q -d postgres -c "DROP DATABASE IF EXISTS \"$b\" WITH (FORCE)" > /dev/null 2>&1 || true
    done
}
trap 'borrar_bases; rm -rf "$TMP"' EXIT

borrar_bases
sql postgres "CREATE DATABASE \"$COPIA\" TEMPLATE \"$ORIGEN\"" > /dev/null
contar() { sql "$COPIA" "SELECT count(*) FROM $1"; }
clientes="$(contar core.clientes)"
[ "$clientes" -gt 0 ] || fallar "la base $ORIGEN no tiene clientes: corre antes las pruebas"
declare -A antes
CONSERVAR=(core.empresas core.usuarios core.roles_permisos network.routers network.routers_conexion
    network.redes_ipv4 network.planes network.planes_routers fiscal.fel_configuracion ledger.cuentas public.adonis_schema)
for t in "${CONSERVAR[@]}"; do antes[$t]="$(contar "$t")"; done
echo "    copia $COPIA: $clientes clientes, ${antes[network.routers]} routers, ${antes[core.usuarios]} usuarios"

paso "1. con un DTE certificado en producción se niega"
empresa="$(sql "$COPIA" 'SELECT min(id) FROM core.empresas')"
sql "$COPIA" "INSERT INTO fiscal.dte (empresa_id, documento_tipo, documento_id, tipo_dte, estado, proveedor, ambiente,
    identificador, receptor, total, iva) VALUES ($empresa, 'factura', 999999999, 'FACT', 'certificado', 'infile',
    'produccion', gen_random_uuid(), '{}', 100, 10.71)" > /dev/null
codigo=0
"$LIMPIAR" verificar --base "$COPIA" 2> "$TMP/verificar.log" || codigo=$?
[ "$codigo" = 3 ] || fallar "verificar con un DTE de producción salió con $codigo (se esperaba 3)"
grep -q 'PRODUCCIÓN' "$TMP/verificar.log" || fallar "verificar no explica por qué se niega"
codigo=0
"$LIMPIAR" preparar --base "$COPIA" --respaldo prueba.dump --salida "$TMP/resumen.json" 2> /dev/null || codigo=$?
[ "$codigo" = 3 ] || fallar "preparar con un DTE de producción salió con $codigo (se esperaba 3)"
[ "$(sql postgres "SELECT count(*) FROM pg_database WHERE datname = '${COPIA}_limpia'")" = 0 ] ||
    fallar "preparar creó la base nueva aunque se negó"
# Solo en la copia de prueba: el DTE inventado se quita sin sus triggers de inmutabilidad
psql -X -v ON_ERROR_STOP=1 -q -d "$COPIA" -c "SET session_replication_role = replica;
    DELETE FROM fiscal.dte WHERE documento_id = 999999999 AND ambiente = 'produccion'" > /dev/null
echo "    se niega (código 3) y no crea nada"
# Los DTE de producción que hayan dejado las pruebas de FEL: a pruebas, igual que el inventado
psql -X -v ON_ERROR_STOP=1 -q -d "$COPIA" -c "SET session_replication_role = replica;
    UPDATE fiscal.dte SET ambiente = 'pruebas' WHERE ambiente = 'produccion'" > /dev/null

paso "2. preparar y cambiar"
"$LIMPIAR" verificar --base "$COPIA"
"$LIMPIAR" preparar --base "$COPIA" --respaldo argosisp-prueba.dump --salida "$TMP/resumen.json"
# preparar no toca la base de origen
[ "$(contar core.clientes)" = "$clientes" ] || fallar "preparar cambió la base de origen"
node -e 'const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
    if (r.respaldo !== "argosisp-prueba.dump" || !r.conservadas.includes("network.routers") || !(r.vaciadas > 100)) {
        console.error(r); process.exit(1) }' "$TMP/resumen.json" || fallar "resumen.json incompleto"
"$LIMPIAR" cambiar --base "$COPIA" --anterior "$ANTES"
for t in core.clientes core.servicios billing.facturas billing.pagos ledger.asientos ledger.movimientos audit.acciones audit.outbox network.sesiones fiscal.dte; do
    [ "$(contar "$t")" = 0 ] || fallar "$t no quedó vacía ($(contar "$t") filas)"
done
for t in "${CONSERVAR[@]}"; do
    [ "$(contar "$t")" = "${antes[$t]}" ] || fallar "$t: $(contar "$t") filas y tenía ${antes[$t]}"
done
[ "$(sql "$COPIA" "SELECT count(*) FROM core.ids_externos WHERE entidad_tipo IN ('cliente', 'servicio')")" = 0 ] ||
    fallar "quedaron ids externos de clientes o servicios"
# Las llaves y triggers están (post-data): el libro sigue protegido
[ "$(sql "$COPIA" "SELECT count(*) FROM pg_trigger WHERE tgname = 'dte_sin_borrado'")" = 1 ] || fallar "faltan los triggers"
echo "    operación vacía, configuración intacta (${antes[network.routers]} routers, ${antes[core.usuarios]} usuarios)"

paso "3. la API sobre la base limpia: migra, siembra, audita la limpieza y el libro cuadra"
(
    cd "$RAIZ/apps/api"
    export DB_DATABASE="$COPIA" NODE_ENV=test COLAS_PREFIJO=limpiar-ci AAA_REDIS_PREFIJO=limpiar-ci:aaa:user:
    node ace migration:run --force > /dev/null
    node ace db:seed > /dev/null
    node ace operacion:base-limpiada --resumen=- < "$TMP/resumen.json"
    node ace contabilidad:verificar > "$TMP/contabilidad.md" || { cat "$TMP/contabilidad.md"; exit 1; }
) || fallar "la API no funciona sobre la base limpia"
[ "$(sql "$COPIA" "SELECT count(*) FROM audit.acciones WHERE accion = 'sistema.base_limpiada' AND actor_tipo = 'sistema'
    AND canal = 'consola' AND entrada->>'respaldo' = 'argosisp-prueba.dump'")" = 1 ] ||
    fallar "no quedó la fila sistema.base_limpiada"

paso "4. deshacer devuelve la base de antes"
"$LIMPIAR" deshacer --base "$COPIA" --anterior "$ANTES"
[ "$(contar core.clientes)" = "$clientes" ] || fallar "deshacer no devolvió los clientes"
"$LIMPIAR" descartar --anterior "$ANTES"
echo "    $clientes clientes de vuelta"
echo
echo "limpiar.sh: todo bien"
