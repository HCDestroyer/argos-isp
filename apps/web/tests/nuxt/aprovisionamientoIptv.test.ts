import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

/**
 * Paso de la TV en el aprovisionamiento (N-A6, contrato Iris 0.17.0 §12.2): el nombre del paso, las
 * causas nuevas de Nodo y cuándo se ofrece «Reintentar TV».
 */
describe('aprovisionamiento · paso TV (Nodo)', () => {
    const base = { estado: 'fallido' as const, reintentable: true, detalle: null, codigo_nodo: null }

    it('nombra el paso y explica las causas de Nodo', () => {
        expect(PASOS_APROVISIONAMIENTO.iptv).toBe('TV (Nodo)')
        expect(textoCausaAprovisionamiento({ ...base, causa: 'nodo_no_disponible' })).toBe('Nodo no respondió; se puede reintentar')
        expect(textoCausaAprovisionamiento({ ...base, causa: 'nodo_rechazo', codigo_nodo: 'iptv_usuario_ocupado' })).toBe('Nodo rechazó el alta («iptv_usuario_ocupado»)')
        expect(textoCausaAprovisionamiento({ ...base, causa: 'equipo_sin_senal', detalle: 'La ONU no tiene señal' })).toBe('La ONU no tiene señal')
        expect(resultadoFalloAprovisionamiento({ ...base, causa: 'nodo_rechazo', pasos: [{ paso: 'activacion', estado: 'hecho', en: null }, { paso: 'iptv', estado: 'fallido', en: null }] })).toBe('No se aprovisionó: Nodo rechazó el alta (TV (Nodo))')
    })

    it('«Reintentar TV» solo con el paso iptv fallido porque Nodo no respondió', () => {
        const pasos = [{ paso: 'iptv' as const, estado: 'fallido' as const, en: null }]
        expect(puedeReintentarIptv({ ...base, causa: 'nodo_no_disponible', pasos })).toBe(true)
        expect(puedeReintentarIptv({ ...base, causa: 'nodo_rechazo', pasos })).toBe(false)
        expect(puedeReintentarIptv({ ...base, causa: 'nodo_no_disponible', reintentable: false, pasos })).toBe(false)
        expect(puedeReintentarIptv({ ...base, causa: 'nodo_no_disponible', pasos: [{ paso: 'equipo', estado: 'fallido', en: null }] })).toBe(false)
    })

    it('la isla termina en error con «Reintentar TV» cuando el seguimiento lo pide; si no, queda lista', async () => {
        const { estado, cerrarProceso } = useIsla()
        const accion = vi.fn()
        seguirProcesoIsla({
            texto: 'Aprovisionando ·',
            leer: async () => ({ ok: true, data: { terminado: true } }),
            avance: () => ({ hechos: 4, total: 5, terminado: true }),
            resultado: () => 'No se aprovisionó: Nodo no respondió; se puede reintentar (TV (Nodo))',
            reintentoAlTerminar: () => ({ etiqueta: 'Reintentar TV', accion }),
        })
        await flushPromises()
        expect(estado.proceso).toMatchObject({ estado: 'error', etiquetaReintentar: 'Reintentar TV' })
        estado.proceso?.reintentar?.()
        expect(accion).toHaveBeenCalledOnce()
        cerrarProceso()
        seguirProcesoIsla({
            texto: 'Aprovisionando ·',
            leer: async () => ({ ok: true, data: {} }),
            avance: () => ({ hechos: 5, total: 5, terminado: true }),
            resultado: () => 'Listo',
            reintentoAlTerminar: () => null,
        })
        await flushPromises()
        expect(estado.proceso).toMatchObject({ estado: 'listo', resultado: 'Listo' })
        expect(estado.proceso?.etiquetaReintentar).toBeUndefined()
        cerrarProceso()
    })
})
