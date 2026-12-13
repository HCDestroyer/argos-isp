#!/bin/sh
# Proceso del servicio `backup`: un respaldo al día a BACKUP_HORA (UTC). Sigue la regla de los crons
# (procesar lo pendiente hasta ahora): si el contenedor estuvo apagado a esa hora, respalda al volver.
# Un respaldo fallido se reintenta cada BACKUP_REINTENTO_MIN minutos.
#
#   BACKUP_HORA          HH:MM en UTC (03:13 = 21:13 de Guatemala); el agente la informa en /salud
#   BACKUP_AL_ARRANCAR   true = un respaldo al iniciar el contenedor, aunque ya haya uno de hoy
#
# Estado en BACKUP_DIR/.estado ("ok <instante> <archivo>" o "error <instante>"): lo usa el healthcheck.
# Cada corrida es un trabajo `p-<marca>` (BACKUP_TRABAJO): su estado queda en BACKUP_DIR/.trabajos y la
# API lo registra (respaldo.creado / respaldo.fallido con origen programado).
#
# Con BACKUP_AGENTE_TOKEN, además corre el agente HTTP (agente.mjs) que la API usa para pedir respaldos
# manuales, listarlos, descargarlos y borrarlos (fase E, docs/runbooks/respaldos.md). Si se cae, se
# reinicia a los 5 s; el respaldo diario no depende de él.
set -u

DIR="${BACKUP_DIR:-/backups}"
HORA="${BACKUP_HORA:-03:13}"
REINTENTO="${BACKUP_REINTENTO_MIN:-15}"
AQUI="$(cd "$(dirname "$0")" && pwd)"

case "$HORA" in
    [01][0-9]:[0-5][0-9] | 2[0-3]:[0-5][0-9]) ;;
    *) echo "BACKUP_HORA debe ser HH:MM (UTC): $HORA" >&2; exit 2 ;;
esac
objetivo="$(echo "$HORA" | tr -d :)"
mkdir -p "$DIR"

if [ -n "${BACKUP_AGENTE_TOKEN:-}" ]; then
    if command -v node > /dev/null; then
        (while :; do
            node "$AQUI/agente.mjs" || echo "programar: el agente de respaldos terminó (código $?); lo reinicio en 5 s" >&2
            sleep 5
        done) &
    else
        echo "programar: BACKUP_AGENTE_TOKEN sin node: el agente de respaldos no arranca" >&2
    fi
fi

respaldar() {
    # Los programados esperan a un respaldo manual en curso en vez de pisarlo (BACKUP_BLOQUEO=esperar)
    if BACKUP_ORIGEN=programado BACKUP_TRABAJO="p-$(date -u +%Y%m%dt%H%M%Sz)" BACKUP_BLOQUEO=esperar \
        "$AQUI/respaldar.sh"; then
        date -u +%F > "$DIR/.ultimo"
        # shellcheck disable=SC2010 # nombres de respaldar.sh, sin espacios
        echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ) $(ls -t "$DIR" | grep -m1 -E '\.dump(\.age)?$' || true)" > "$DIR/.estado"
        return 0
    fi
    echo "error $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$DIR/.estado"
    return 1
}

if [ "${BACKUP_AL_ARRANCAR:-false}" = true ]; then respaldar || sleep $((REINTENTO * 60)); fi

while :; do
    hoy="$(date -u +%F)"
    ahora="$(date -u +%H%M)"
    if [ "$ahora" -ge "$objetivo" ] && [ "$(cat "$DIR/.ultimo" 2> /dev/null)" != "$hoy" ]; then
        respaldar || { sleep $((REINTENTO * 60)); continue; }
    fi
    sleep 30
done
