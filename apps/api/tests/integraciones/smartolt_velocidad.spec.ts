import { test } from '@japa/runner'
import { kbpsDeVelocidad } from '#integraciones/equipos/smartolt'
import { paresDePerfiles } from '#integraciones/equipos/smartolt_configuracion'

test.group('SmartOLT · velocidad de un perfil', () => {
    test('kbps como número o texto', ({ assert }) => {
        assert.equal(kbpsDeVelocidad(10240), 10240)
        assert.equal(kbpsDeVelocidad('10240'), 10240)
    })

    test('texto con unidad', ({ assert }) => {
        assert.equal(kbpsDeVelocidad('100M'), 100_000)
        assert.equal(kbpsDeVelocidad('1 Gbps'), 1_000_000)
        assert.equal(kbpsDeVelocidad('512K'), 512)
        assert.equal(kbpsDeVelocidad('2,5 Mbps'), 2500)
    })

    test('lo ilegible da NaN (el perfil se descarta)', ({ assert }) => {
        assert.isTrue(Number.isNaN(kbpsDeVelocidad('')))
        assert.isTrue(Number.isNaN(kbpsDeVelocidad(null)))
        assert.isTrue(Number.isNaN(kbpsDeVelocidad('rápido')))
    })
})

test.group('SmartOLT · planes desde perfiles sin presets', () => {
    const perfil = (
        id: string,
        nombre: string,
        kbps: number,
        direccion: 'download' | 'upload',
        tipo = 'internet',
    ) => ({
        id,
        nombre,
        kbps,
        direccion,
        tipo,
    })

    test('sin presets, junta bajada y subida de la misma velocidad y deja fuera IPTV', ({ assert }) => {
        const datos = {
            olts: [],
            perfiles: [
                perfil('1', '100M', 100000, 'download'),
                perfil('2', '100M', 100000, 'upload'),
                perfil('3', '50M', 50000, 'download'),
                perfil('4', 'TV', 20000, 'download', 'iptv'),
                perfil('5', 'TV', 20000, 'upload', 'iptv'),
            ],
            presets: [],
        } as unknown as Parameters<typeof paresDePerfiles>[0]
        const pares = paresDePerfiles(datos)
        assert.deepEqual(
            pares.map((p) => p.clave),
            ['1:2'],
        )
        assert.lengthOf(pares[0]!.presets, 0)
    })

    test('un plan asimétrico de Argos junta la bajada y la subida que se le parecen', ({ assert }) => {
        const datos = {
            olts: [],
            perfiles: [
                perfil('1', '100M', 102400, 'download'),
                perfil('2', '50M', 51200, 'upload'),
                perfil('3', '300M', 307200, 'download'),
            ],
            presets: [],
        } as unknown as Parameters<typeof paresDePerfiles>[0]
        const sinPlanes = paresDePerfiles(datos)
        assert.lengthOf(sinPlanes, 0)
        const conPlanes = paresDePerfiles(datos, [
            { bajada_kbps: 102400, subida_kbps: 51200 },
            { bajada_kbps: 307200, subida_kbps: 153600 },
        ])
        assert.deepEqual(
            conPlanes.map((p) => p.clave),
            ['1:2'],
        )
    })
})
