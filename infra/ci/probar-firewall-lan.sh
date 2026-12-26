#!/usr/bin/env bash
# Prueba de red real de INF-15 (auditoría de seguridad 2026-12) con espacios de red aislados: nunca toca el
# firewall del equipo. Corre `argosisp firewall-lan aplicar` (con un `docker` de mentira que dice 27.5.1)
# dentro de un servidor simulado y comprueba con tráfico de verdad que:
#   - un equipo de la LAN con ruta a la subred de compose ya no llega a un puerto sin publicar (aaa:3100);
#   - el puerto publicado (DNAT, como Caddy o RADIUS) sigue llegando;
#   - una conexión que abre el contenedor hacia la LAN (el CoA a 3799) recibe su respuesta;
#   - aplicar dos veces no duplica la regla, y con Docker 28 no se crea nada.
#
#   sudo infra/ci/probar-firewall-lan.sh       (root, iproute2, iptables, curl y python3)
set -Eeuo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
ARGOSISP="$AQUI/../produccion/argosisp"
P="argfw$$"
LAN="${P}lan" SRV="${P}srv" CTR="${P}ctr"
TMP="$(mktemp -d)"
UNIDAD=/etc/systemd/system/argosisp-firewall-lan.service
unidad_previa=false
[ ! -e "$UNIDAD" ] || unidad_previa=true

limpiar() {
    for ns in "$LAN" "$SRV" "$CTR"; do
        ip netns pids "$ns" 2> /dev/null | xargs -r kill 2> /dev/null || true
        ip netns del "$ns" 2> /dev/null || true
    done
    # la unidad que deja `aplicar` en un equipo con systemd (CI) no es de esta prueba
    if ! $unidad_previa && [ -e "$UNIDAD" ]; then rm -f "$UNIDAD"; fi
    rm -rf "$TMP"
}
trap limpiar EXIT

fallo() { echo "FALLO: $*" >&2; exit 1; }
ok() { echo "ok: $*"; }
en() { local ns="$1"; shift; ip netns exec "$ns" "$@"; }
llega() { en "$1" curl -fsS -m 3 -o /dev/null "$2" 2> /dev/null; }

for ns in "$LAN" "$SRV" "$CTR"; do ip netns add "$ns"; en "$ns" ip link set lo up; done

# LAN 10.99.0.0/24 (lan0 .2 ↔ eth0 .1 del servidor) y red de compose 172.30.0.0/24 (puente brc .1, contenedor .2)
ip link add "${P}a" type veth peer name "${P}b"
ip link set "${P}a" netns "$LAN"
ip link set "${P}b" netns "$SRV"
en "$LAN" ip link set "${P}a" name lan0
en "$SRV" ip link set "${P}b" name eth0
en "$LAN" ip addr add 10.99.0.2/24 dev lan0
en "$LAN" ip link set lan0 up
en "$SRV" ip addr add 10.99.0.1/24 dev eth0
en "$SRV" ip link set eth0 up
en "$SRV" ip route add default via 10.99.0.254 dev eth0 onlink
en "$SRV" ip link add brc type bridge
en "$SRV" ip addr add 172.30.0.1/24 dev brc
en "$SRV" ip link set brc up
ip link add "${P}c" type veth peer name "${P}d"
ip link set "${P}c" netns "$CTR"
ip link set "${P}d" netns "$SRV"
en "$CTR" ip link set "${P}c" name ctr0
en "$CTR" ip addr add 172.30.0.2/24 dev ctr0
en "$CTR" ip link set ctr0 up
en "$CTR" ip route add default via 172.30.0.1
en "$SRV" ip link set "${P}d" master brc
en "$SRV" ip link set "${P}d" up
en "$SRV" sysctl -qw net.ipv4.ip_forward=1
# El atacante de la LAN agrega una ruta a la subred de compose por la IP del servidor
en "$LAN" ip route add 172.30.0.0/24 via 10.99.0.1

# Lo que pone Docker < 28: DOCKER-USER desde FORWARD y el puerto publicado 8443 → contenedor:80 (DNAT)
en "$SRV" iptables -N DOCKER-USER
en "$SRV" iptables -A DOCKER-USER -j RETURN
en "$SRV" iptables -A FORWARD -j DOCKER-USER
en "$SRV" iptables -t nat -A PREROUTING -i eth0 -p tcp --dport 8443 -j DNAT --to-destination 172.30.0.2:80

# Servicios: el contenedor escucha en 80 (publicado) y 3100 (aaa, sin publicar); la LAN en 3799 (el NAS)
for puerto in 80 3100; do
    en "$CTR" python3 -m http.server "$puerto" --bind 172.30.0.2 > /dev/null 2>&1 &
done
en "$LAN" python3 -m http.server 3799 --bind 10.99.0.2 > /dev/null 2>&1 &
escucha() { [ -n "$(en "$1" ss -Hltn "sport = :$2")" ]; }
for _ in $(seq 1 50); do
    escucha "$CTR" 80 && escucha "$CTR" 3100 && escucha "$LAN" 3799 && break
    sleep 0.2
done

# Sin la regla: el hueco de INF-15 existe
llega "$LAN" http://172.30.0.2:3100/ || fallo "la red simulada no funciona: sin la regla la LAN debería llegar a 3100"
llega "$LAN" http://10.99.0.1:8443/ || fallo "la red simulada no funciona: el puerto publicado no llega"
ok "sin la regla, la LAN llega a aaa:3100 (el hueco de INF-15)"

# Instalación de mentira: .env y un docker que dice 27.5.1 (o 28.0.1)
mkdir -p "$TMP/inst" "$TMP/bin"
printf 'COMPOSE_SUBNET_V4=172.30.0.0/24\n' > "$TMP/inst/.env"
version_docker() {
    # shellcheck disable=SC2016 # el $1 es del docker de mentira, no de aquí
    printf '#!/bin/sh\n[ "$1" = version ] && printf %%s %s\nexit 0\n' "$1" > "$TMP/bin/docker"
    chmod +x "$TMP/bin/docker"
}
aplicar() { en "$SRV" env PATH="$TMP/bin:$PATH" ARGOSISP_DIR="$TMP/inst" bash "$ARGOSISP" firewall-lan aplicar; }

version_docker 27.5.1
aplicar
aplicar
[ "$(en "$SRV" iptables -S DOCKER-USER | grep -c -- '-j ARGOSISP-LAN')" = 1 ] || fallo "el salto a ARGOSISP-LAN no quedó una sola vez"
[ "$(en "$SRV" iptables -S ARGOSISP-LAN | grep -c -- '-j DROP')" = 1 ] || fallo "la regla DROP no quedó una sola vez"
ok "aplicar dos veces deja un solo salto y una sola regla"

if llega "$LAN" http://172.30.0.2:3100/; then fallo "con la regla, la LAN todavía llega a aaa:3100"; fi
ok "con la regla, la LAN ya no llega a aaa:3100"
llega "$LAN" http://10.99.0.1:8443/ || fallo "con la regla, el puerto publicado (DNAT) dejó de llegar"
ok "el puerto publicado sigue llegando"
llega "$CTR" http://10.99.0.2:3799/ || fallo "con la regla, el contenedor no recibe la respuesta de la LAN (CoA)"
ok "una conexión que abre el contenedor hacia la LAN recibe su respuesta"

# Docker 28: no crea nada
en "$SRV" env PATH="$TMP/bin:$PATH" ARGOSISP_DIR="$TMP/inst" bash "$ARGOSISP" firewall-lan quitar
version_docker 28.0.1
aplicar
if en "$SRV" iptables -S ARGOSISP-LAN > /dev/null 2>&1; then fallo "con Docker 28 se creó la cadena"; fi
ok "con Docker 28 no se toca el firewall"
echo "firewall-lan: todo bien"
