import { test } from '@japa/runner'
import { errorDestinoProhibido } from '#integraciones/destino_seguro'
import { normalizarUrl } from '#integraciones/equipos/configuracion'
import { normalizarUrlNodo } from '#integraciones/nodo/configuracion'
import { origenHorus } from '#integraciones/horus/configuracion'
import { normalizarOrigenIris } from '#integraciones/iris/autorizacion'

/**
 * Auditoría de seguridad 2026-12, INF-4: las URLs de integraciones que se configuran en el panel
 * (SmartOLT, GenieACS, Nodo, Horus, Iris) no pueden apuntar al propio servidor ni a direcciones de
 * enlace local (metadatos de la nube). Fuera del modo laboratorio (`*_PERMITIR_HTTP`).
 */

const BANDERAS = [
    'EQUIPOS_PERMITIR_HTTP',
    'NODO_PERMITIR_HTTP',
    'HORUS_PERMITIR_HTTP',
    'IRIS_PERMITIR_HTTP',
    'INTEGRACIONES_DESTINO_LOCAL',
]

const PROHIBIDAS = [
    'https://127.0.0.1:7557',
    'https://localhost',
    'https://api.localhost',
    'https://169.254.169.254',
    'https://[::1]:8443',
    'https://[::ffff:127.0.0.1]',
    'https://[fe80::1]',
    'https://[fd00:ec2::254]',
    'https://metadata.google.internal',
    'https://0.0.0.0',
    // formas alternativas del mismo 127.0.0.1 que `URL` normaliza
    'https://2130706433',
    'https://0x7f.1',
]

const PERMITIDAS = [
    'https://acs.isp.example',
    'https://10.0.0.5:7557',
    'https://192.168.88.10',
    'https://172.30.0.12',
    'https://[fd12:3456::10]',
]

test.group('integraciones · destinos prohibidos en URLs del panel', (group) => {
    const previas: Record<string, string | undefined> = {}
    group.each.setup(() => {
        for (const b of BANDERAS) {
            previas[b] = process.env[b]
            process.env[b] = 'false'
        }
        return () => {
            for (const b of BANDERAS) {
                if (previas[b] === undefined) delete process.env[b]
                else process.env[b] = previas[b]
            }
        }
    })

    test('loopback, localhost y enlace local se rechazan; la LAN y los dominios se aceptan', ({ assert }) => {
        for (const url of PROHIBIDAS) {
            assert.isNotNull(errorDestinoProhibido(new URL(url).hostname), url)
        }
        for (const url of PERMITIDAS) {
            assert.isNull(errorDestinoProhibido(new URL(url).hostname), url)
        }
    })

    test('SmartOLT, GenieACS, Nodo, Horus e Iris rechazan esos destinos al normalizar', ({ assert }) => {
        for (const url of PROHIBIDAS) {
            assert.match(normalizarUrl(url, 'genieacs').error ?? '', /propio servidor/, `genieacs ${url}`)
            assert.match(normalizarUrl(url, 'smartolt').error ?? '', /propio servidor/, `smartolt ${url}`)
            assert.match(normalizarUrlNodo(url).error ?? '', /propio servidor/, `nodo ${url}`)
            assert.match(origenHorus(url).error ?? '', /propio servidor/, `horus ${url}`)
            assert.match(normalizarOrigenIris(url).error ?? '', /propio servidor/, `iris ${url}`)
        }
        for (const url of PERMITIDAS) {
            assert.isNull(normalizarUrl(url, 'genieacs').error, url)
            assert.isNull(normalizarUrlNodo(url).error, url)
            assert.isNull(origenHorus(url).error, url)
            assert.isNull(normalizarOrigenIris(url).error, url)
        }
    })

    test('en modo laboratorio (simulados en 127.0.0.1) se permite', ({ assert }) => {
        for (const b of BANDERAS.slice(0, 4)) process.env[b] = 'true'
        assert.isNull(normalizarUrl('http://127.0.0.1:7557', 'genieacs').error)
        assert.isNull(normalizarUrlNodo('http://127.0.0.1:9000').error)
        assert.isNull(origenHorus('http://127.0.0.1:9000').error)
        assert.isNull(normalizarOrigenIris('http://127.0.0.1:9000').error)
    })
})
