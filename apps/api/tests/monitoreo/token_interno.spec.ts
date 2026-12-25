import { test } from '@japa/runner'
import { avisarTokenInternoDebil, debilidadTokenInterno } from '#monitoreo/token_interno'

/** Auditoría de seguridad 2026-12, NUC-5 (A1): aviso al arrancar si `INTERNAL_TOKEN` es débil. */
test.group('monitoreo · INTERNAL_TOKEN débil', () => {
    test('vacío, de ejemplo, corto o repetitivo se reporta; uno generado no', ({ assert }) => {
        assert.equal(debilidadTokenInterno(''), 'está vacío')
        assert.equal(debilidadTokenInterno(undefined), 'está vacío')
        assert.equal(debilidadTokenInterno('marcador'), 'es el valor de ejemplo')
        assert.equal(debilidadTokenInterno('token-interno-de-desarrollo'), 'es el valor de ejemplo')
        assert.equal(
            debilidadTokenInterno('marcador-de-ejemplo-de-32-caracteres-o-mas'),
            'es el valor de ejemplo',
        )
        assert.match(debilidadTokenInterno('abc123XYZ')!, /menos de 32/)
        assert.match(debilidadTokenInterno('a'.repeat(48))!, /pocos caracteres distintos/)
        assert.isNull(debilidadTokenInterno('Qm9sYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNkZmFz'))
        assert.isNull(
            debilidadTokenInterno('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'),
        )
    })

    test('el aviso devuelve el motivo y nunca el valor', ({ assert }) => {
        assert.equal(avisarTokenInternoDebil('marcador'), 'es el valor de ejemplo')
        assert.isNull(
            avisarTokenInternoDebil('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'),
        )
    })
})
