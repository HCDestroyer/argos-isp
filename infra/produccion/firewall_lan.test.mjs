// Auditoría de seguridad 2026-12, INF-15: con Docker anterior a 28, `argosisp` (levantar, actualizar y
// `firewall-lan aplicar`, que también llama instalar.sh) cierra la red de compose a la LAN con la cadena
// ARGOSISP-LAN saltada desde DOCKER-USER: DROP de lo que entra por la interfaz externa hacia la subred de
// compose, salvo lo publicado (DNAT) y la vuelta (ESTABLISHED,RELATED). Idempotente; con Docker ≥ 28 no
// toca nada. iptables, docker e ip son sustitutos: la prueba nunca toca el firewall del equipo.
// node --test infra/produccion/firewall_lan.test.mjs (CI).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const argosisp = readFileSync(fileURLToPath(new URL('./argosisp', import.meta.url)), 'utf8')
const instalar = readFileSync(fileURLToPath(new URL('./instalar.sh', import.meta.url)), 'utf8')

function funcion(nombre) {
    const m = new RegExp(`^${nombre}\\(\\) \\{\\n[\\s\\S]*?^\\}`, 'm').exec(argosisp)
    assert.ok(m, `falta ${nombre} en argosisp`)
    return m[0]
}

const constantes = ['CADENA_LAN', 'DOCKER_AISLA_DESDE', 'UNIDAD_FIREWALL_LAN'].map((c) => {
    const m = new RegExp(`^${c}=.*$`, 'm').exec(argosisp)
    assert.ok(m, `falta ${c}`)
    return m[0]
})

/**
 * iptables de mentira con estado en una carpeta (una línea por regla, un archivo por cadena): -N, -F, -X,
 * -A, -I, -C, -D y -S. DOCKER-USER existe si la carpeta tiene su archivo.
 */
const IPTABLES_FALSO = `#!/usr/bin/env bash
set -u
d="$ESTADO_IPT/$(basename "$0")"
mkdir -p "$d"
op="$1"; cadena="\${2:-}"; shift 2 || true
f="$d/$cadena"
echo "$(basename "$0") $op $cadena $*" >> "$ESTADO_IPT/llamadas"
case "$op" in
    -N) [ -e "$f" ] && exit 1; : > "$f" ;;
    -F) [ -e "$f" ] || exit 1; : > "$f" ;;
    -X) [ -e "$f" ] || exit 1; rm -f "$f" ;;
    -A) [ -e "$f" ] || exit 1; echo "$*" >> "$f" ;;
    -I) [ -e "$f" ] || exit 1; pos="$1"; shift; { echo "$*"; cat "$f"; } > "$f.n"; mv "$f.n" "$f" ;;
    -C) [ -e "$f" ] && grep -qxF -- "$*" "$f"; exit $? ;;
    -D) [ -e "$f" ] && grep -qxF -- "$*" "$f" || exit 1; grep -vxF -- "$*" "$f" > "$f.n"; mv "$f.n" "$f" ;;
    -S) if [ -z "$cadena" ]; then echo "-N DOCKER"; exit 0; fi; [ -e "$f" ] || exit 1; sed "s/^/-A $cadena /" "$f" ;;
esac
`

function entorno({ docker = '27.5.1', env = '', ipv6DockerUser = true } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'firewall-lan-'))
    const bin = join(dir, 'bin')
    const estado = join(dir, 'ipt')
    spawnSync('mkdir', ['-p', bin, join(estado, 'iptables'), join(estado, 'ip6tables')])
    for (const nombre of ['iptables', 'ip6tables']) {
        writeFileSync(join(bin, nombre), IPTABLES_FALSO)
        chmodSync(join(bin, nombre), 0o755)
    }
    writeFileSync(join(estado, 'iptables', 'DOCKER-USER'), 'RETURN\n')
    if (ipv6DockerUser) writeFileSync(join(estado, 'ip6tables', 'DOCKER-USER'), 'RETURN\n')
    writeFileSync(join(dir, '.env'), env)
    return { dir, bin, estado, docker }
}

/** Corre funciones de argosisp con docker, ip y systemctl sustituidos; devuelve la salida. */
function correr(e, llamada) {
    const programa = [
        'set -Eeuo pipefail',
        `ARGOSISP_DIR=${JSON.stringify(e.dir)}`,
        'ENV_FILE="$ARGOSISP_DIR/.env"',
        ...constantes,
        'log() { printf "%s\\n" "$*"; }',
        'es_nodo_portal() { [ "$(leer_env ARGOSISP_ROL)" = portal ]; }',
        `docker() { [ "$1" = version ] && printf '%s' ${JSON.stringify(e.docker)}; }`,
        `ip() { case "$*" in "-o -4 route show default") echo "default via 192.168.1.1 dev eth0 proto dhcp" ;; "-o -6 route show default") echo "default via fe80::1 dev eth0 proto ra"; echo "default dev wg-argos" ;; esac; }`,
        'iptables-legacy() { return 1; }',
        'iptables-nft() { return 1; }',
        'systemctl() { return 1; }',
        ...[
            'leer_env',
            'docker_mayor',
            'firewall_lan_necesario',
            'subredes_compose',
            'interfaces_externas',
            'elegir_iptables_lan',
            'cadena_lan',
            'aplicar_firewall_lan',
            'quitar_firewall_lan',
            'contenido_unidad_firewall_lan',
            'asegurar_firewall_lan',
        ].map(funcion),
        llamada,
    ].join('\n')
    const r = spawnSync('bash', ['-c', programa], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${e.bin}:${process.env.PATH}`, ESTADO_IPT: e.estado },
    })
    assert.equal(r.status, 0, r.stderr + r.stdout)
    return r.stdout
}

const cadena = (e, ipt, nombre) => {
    const f = join(e.estado, ipt, nombre)
    return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) : null
}

test('Docker 27: DROP de la LAN a la subred de compose con excepción de DNAT y vuelta; un solo salto', () => {
    const e = entorno({ env: 'COMPOSE_SUBNET_V4=10.255.252.0/26\n' })
    try {
        correr(e, 'aplicar_firewall_lan')
        assert.deepEqual(cadena(e, 'iptables', 'ARGOSISP-LAN'), [
            '-i eth0 -d 10.255.252.0/26 -m conntrack --ctstate ESTABLISHED,RELATED,DNAT -j RETURN',
            '-i eth0 -d 10.255.252.0/26 -j DROP',
        ])
        assert.deepEqual(cadena(e, 'iptables', 'DOCKER-USER'), ['-j ARGOSISP-LAN', 'RETURN'])
        // sin IPv6 en el .env no toca ip6tables; WireGuard (wg-argos) nunca es la interfaz externa
        assert.equal(cadena(e, 'ip6tables', 'ARGOSISP-LAN'), null)

        // idempotente: otra vez (levantar, actualizar, el arranque de Docker) no duplica nada
        correr(e, 'aplicar_firewall_lan')
        correr(e, 'aplicar_firewall_lan')
        assert.deepEqual(cadena(e, 'iptables', 'ARGOSISP-LAN'), [
            '-i eth0 -d 10.255.252.0/26 -m conntrack --ctstate ESTABLISHED,RELATED,DNAT -j RETURN',
            '-i eth0 -d 10.255.252.0/26 -j DROP',
        ])
        assert.deepEqual(cadena(e, 'iptables', 'DOCKER-USER'), ['-j ARGOSISP-LAN', 'RETURN'])

        // quitar deja DOCKER-USER como estaba
        correr(e, 'quitar_firewall_lan')
        assert.deepEqual(cadena(e, 'iptables', 'DOCKER-USER'), ['RETURN'])
        assert.equal(cadena(e, 'iptables', 'ARGOSISP-LAN'), null)
    } finally {
        rmSync(e.dir, { recursive: true, force: true })
    }
})

test('Docker 27 con IPv6: regla espejo en ip6tables con la subred v6 (la de siempre o la del .env)', () => {
    const e = entorno({ env: 'COMPOSE_IPV6=true\n' })
    try {
        correr(e, 'aplicar_firewall_lan')
        assert.deepEqual(cadena(e, 'iptables', 'ARGOSISP-LAN'), [
            '-i eth0 -d 172.30.0.0/24 -m conntrack --ctstate ESTABLISHED,RELATED,DNAT -j RETURN',
            '-i eth0 -d 172.30.0.0/24 -j DROP',
        ])
        assert.deepEqual(cadena(e, 'ip6tables', 'ARGOSISP-LAN'), [
            '-i eth0 -d fd00:a6:30::/64 -m conntrack --ctstate ESTABLISHED,RELATED,DNAT -j RETURN',
            '-i eth0 -d fd00:a6:30::/64 -j DROP',
        ])
        assert.deepEqual(cadena(e, 'ip6tables', 'DOCKER-USER'), ['-j ARGOSISP-LAN', 'RETURN'])
    } finally {
        rmSync(e.dir, { recursive: true, force: true })
    }
})

test('nodo portal e interfaces fijadas en el .env', () => {
    const e = entorno({ env: 'ARGOSISP_ROL=portal\nARGOSISP_FIREWALL_INTERFACES=enp1s0 lan0 wg0 lo\n' })
    try {
        correr(e, 'aplicar_firewall_lan')
        assert.deepEqual(cadena(e, 'iptables', 'ARGOSISP-LAN'), [
            '-i enp1s0 -d 172.31.0.0/24 -m conntrack --ctstate ESTABLISHED,RELATED,DNAT -j RETURN',
            '-i enp1s0 -d 172.31.0.0/24 -j DROP',
            '-i lan0 -d 172.31.0.0/24 -m conntrack --ctstate ESTABLISHED,RELATED,DNAT -j RETURN',
            '-i lan0 -d 172.31.0.0/24 -j DROP',
        ])
    } finally {
        rmSync(e.dir, { recursive: true, force: true })
    }
})

test('Docker 28 o más nuevo: no toca el firewall', () => {
    for (const version of ['28.0.1', '29.1.0']) {
        const e = entorno({ docker: version, env: 'COMPOSE_IPV6=true\n' })
        try {
            const salida = correr(e, 'asegurar_firewall_lan')
            assert.match(salida, /ya aísla la red de compose/)
            assert.equal(existsSync(join(e.estado, 'llamadas')), false, `Docker ${version} llamó a iptables`)
        } finally {
            rmSync(e.dir, { recursive: true, force: true })
        }
    }
})

test('la unidad de systemd vuelve a aplicar la cadena cada vez que arranca Docker', () => {
    const e = entorno()
    try {
        const unidad = correr(e, 'contenido_unidad_firewall_lan')
        assert.match(unidad, /^After=docker\.service$/m)
        assert.match(unidad, /^PartOf=docker\.service$/m)
        assert.match(unidad, /^WantedBy=docker\.service$/m)
        assert.match(unidad, /^ExecStart=\/usr\/local\/bin\/argosisp firewall-lan aplicar$/m)
        assert.match(unidad, new RegExp(`^Environment=ARGOSISP_DIR=${e.dir}$`, 'm'))
    } finally {
        rmSync(e.dir, { recursive: true, force: true })
    }
})

test('levantar, actualizar e instalar.sh lo aplican; desinstalar lo quita', () => {
    for (const cmd of ['cmd_levantar', 'cmd_actualizar']) {
        assert.match(funcion(cmd), /\n\s+asegurar_firewall_lan\n/, `${cmd} sin asegurar_firewall_lan`)
    }
    assert.match(funcion('cmd_desinstalar'), /\n\s+quitar_firewall_lan\n\s+quitar_unidad_firewall_lan\n/)
    assert.match(funcion('principal'), /firewall-lan\) cmd_firewall_lan "\$@" ;;/)
    // instalar.sh, antes de levantar
    const aplica = instalar.indexOf('"$DIR/actual/argosisp" firewall-lan aplicar')
    const levanta = instalar.indexOf('"$DIR/actual/argosisp" levantar')
    assert.ok(aplica > 0 && aplica < levanta, 'instalar.sh aplica firewall-lan antes de levantar')
})
