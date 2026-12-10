import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'

/**
 * Importar desde otro sistema (tableros `Pend1203Importar*`): fases, el bloqueo de «Importar» con
 * routers sin clave (respuesta 2 del PM) y `useImportacion` contra los fixtures (conexión de WispHub,
 * vista previa en seco por fases y la corrida real que falla con `claves_pendientes`).
 */
describe('importar · reglas', () => {
    it('las fases en orden: hechas, la actual y en espera', () => {
        const corrida = { fase: 'servicios' as const, estado: 'corriendo' as const }
        expect(estadoFase(corrida, 'clientes')).toBe('hecha')
        expect(estadoFase(corrida, 'servicios')).toBe('actual')
        expect(estadoFase(corrida, 'facturas')).toBe('espera')
        expect(textoIslaImportar({ origen: 'wisphub', fase: 'servicios', fase_detalle: null })).toBe('Importando de WispHub · Servicios')
    })

    it('«Importar» bloqueado con servicios sin clave, salvo «Importar igual»', () => {
        expect(importarBloqueado({ sin_clave: 217 }, false)).toBe(true)
        expect(importarBloqueado({ sin_clave: 217 }, true)).toBe(false)
        expect(importarBloqueado({ sin_clave: 0 }, false)).toBe(false)
    })

    it('cada router con su estado y la acción que lo arregla; nunca cambiar el modo', () => {
        expect(estadoClavesRouter({ estado: 'no_agregado' })).toMatchObject({ label: 'No agregado a Argos', accion: 'agregar' })
        expect(estadoClavesRouter({ estado: 'inalcanzable' }).accion).toBe('leer')
        expect(estadoClavesRouter({ estado: 'sin_permiso' }).accion).toBe('revisar')
        expect(estadoClavesRouter({ estado: 'listo' }).accion).toBeNull()
    })
})

describe('importar · useImportacion (fixtures)', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
    })

    afterEach(() => {
        sesionFixture(null)
    })

    it('WispHub: guardar la clave (nunca vuelve) y probar; 401 con una clave mala', async () => {
        const g = await useImportacion().guardarConexion('wisphub', { url: 'https://api.wisphub.net', api_key: 'mala-clave' })
        expect(g.ok && g.data.tiene_clave).toBe(true)
        const mala = await useImportacion().probarConexion('wisphub')
        expect(mala.ok && mala.data).toMatchObject({ ok: false, codigo: 'wisphub_clave_invalida' })
        await useImportacion().guardarConexion('wisphub', { api_key: 'buena', version: g.ok ? g.data.version : 0 })
        const buena = await useImportacion().probarConexion('wisphub')
        expect(buena.ok && buena.data).toMatchObject({ ok: true, servicios: 1341 })
    })

    it('vista previa en seco por fases; la real sin aceptar claves nuevas se detiene', async () => {
        await useImportacion().guardarConexion('wisphub', { api_key: 'buena' })
        const r = await useImportacion().correr({ origen: 'wisphub', en_seco: true }, nuevaClaveIdempotencia())
        expect(r.ok && r.data.estado).toBe('en_cola')
        if (!r.ok) {
            return
        }
        let corrida: CorridaImportacion | null = null
        for (let i = 0; i < 20; i++) {
            const c = await useImportacion().corrida(r.data.id)
            corrida = c.ok ? c.data : null
            if (corrida && !enCurso(corrida)) {
                break
            }
        }
        expect(corrida?.estado).toBe('terminada')
        expect(corrida?.resultado?.sin_clave).toBe(217)
        const real = await useImportacion().correr({ origen: 'wisphub', en_seco: false }, nuevaClaveIdempotencia())
        expect(real.ok).toBe(true)
        let fin: CorridaImportacion | null = null
        for (let i = 0; i < 20 && real.ok; i++) {
            const c = await useImportacion().corrida(real.data.id)
            fin = c.ok ? c.data : null
            if (fin && !enCurso(fin)) {
                break
            }
        }
        expect(fin?.error?.codigo).toBe('claves_pendientes')
    })
})
