import { test } from '@japa/runner'
import { kbpsDeVelocidad } from '#integraciones/equipos/smartolt'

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
