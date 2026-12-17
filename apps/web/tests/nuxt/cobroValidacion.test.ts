import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import { avisoCombinado, duracionAviso, esSolido } from '~/utils/avisoCombinado'
import { PROBLEMA_COBRO_SIN_RESPUESTA, esquemaCobro, explicarErrorCobro, revisarRecibido } from '~/utils/cobro'
import { PROBLEMA_SIN_CONEXION } from '~/utils/resultado'

/**
 * Errores de Cobrar que reportó el PM el 16 dic 2026: «no valida si ingresé lo recibido» y
 * «muestra un mensaje que dice conflicto, pero no indica por qué».
 */
describe('cobro · lo recibido en efectivo y el vuelto', () => {
    const total = new Decimal('300.00')

    it('vacío o en 0 no alcanza: nunca se cobra «exacto» por omisión', () => {
        const vacio = revisarRecibido('', total)
        expect(vacio.ok).toBe(false)
        expect(!vacio.ok && vacio.error).toBe('Escribe cuánto te dio el cliente (mínimo Q 300.00)')
        const cero = revisarRecibido('0', total)
        expect(!cero.ok && cero.error).toBe('Falta Q 300.00')
        expect(!cero.ok && cero.falta?.toFixed(2)).toBe('300.00')
    })

    it('si falta dinero dice cuánto («Falta Q 25.00»)', () => {
        const corto = revisarRecibido('275', total)
        expect(corto.ok).toBe(false)
        expect(!corto.ok && corto.error).toBe('Falta Q 25.00')
    })

    it('exacto da vuelto cero y de más da el vuelto con centavos', () => {
        const exacto = revisarRecibido('300', total)
        expect(exacto.ok && exacto.vuelto.toFixed(2)).toBe('0.00')
        const conVuelto = revisarRecibido('500.50', new Decimal('299.67'))
        expect(conVuelto.ok && conVuelto.vuelto.toFixed(2)).toBe('200.83')
        // El punto final del teclado («500.») cuenta como 500.
        expect(revisarRecibido('500.', total).ok).toBe(true)
    })

    it('rechaza comas, letras y más de 2 decimales', () => {
        for (const texto of ['1,000', 'abc', '10.123', '-5']) {
            const revision = revisarRecibido(texto, total)
            expect(revision.ok, texto).toBe(false)
            expect(!revision.ok && revision.error, texto).toContain('hasta 2 decimales')
        }
    })
})

describe('cobro · referencia obligatoria por método', () => {
    const base = { monto: '150.00', caja_id: null, banco_origen_id: null, nota: '' }

    it('depósito y remesa piden la boleta o el código; transferencia, la referencia', () => {
        for (const metodo of ['deposito', 'remesa', 'transferencia'] as const) {
            const sin = esquemaCobro.safeParse({ ...base, metodo, cuenta_bancaria_id: 1, banco_origen_id: 2, referencia: '' })
            expect(sin.success, metodo).toBe(false)
            expect(sin.error?.issues.some(i => i.path[0] === 'referencia'), metodo).toBe(true)
            const con = esquemaCobro.safeParse({ ...base, metodo, cuenta_bancaria_id: 1, banco_origen_id: 2, referencia: 'BOL-1' })
            expect(con.success, metodo).toBe(true)
        }
    })

    it('efectivo no pide referencia', () => {
        expect(esquemaCobro.safeParse({ ...base, metodo: 'caja', cuenta_bancaria_id: null, referencia: '' }).success).toBe(true)
    })
})

describe('cobro · cada error en palabras simples, nunca solo «Conflicto»', () => {
    const problema = (codigo: string, status: number, detail?: string) => ({ type: `urn:argosisp:problema:${codigo}`, title: 'Conflicto', status, detail })

    it('409 idempotencia_en_curso: se reintenta con la misma clave', () => {
        const error = explicarErrorCobro(problema('idempotencia_en_curso', 409, 'Una petición con esta Idempotency-Key sigue en curso'))
        expect(error.titulo).toBe('Este cobro todavía se está registrando')
        expect(error.accion).toBe('reintentar')
        expect(error.mismaClave).toBe(true)
    })

    it('409 referencia_duplicada: ver el pago ya registrado y estrenar clave', () => {
        const error = explicarErrorCobro(problema('referencia_duplicada', 409, 'La referencia BOL-55 ya está registrada en el pago 12 (deposito, cuenta bancaria 1)'))
        expect(error.titulo).toBe('Esa referencia ya se registró')
        expect(error.detalle).toContain('La referencia BOL-55 ya está registrada en el pago 12')
        expect(error.accion).toBe('ver_pagos')
        expect(error.mismaClave).toBe(false)
    })

    it('422 caja_no_abierta: abrir caja', () => {
        expect(explicarErrorCobro(problema('caja_no_abierta', 422, 'No tienes una caja abierta en ArgosNet')).accion).toBe('abrir_caja')
    })

    it('409 anulacion_en_proceso y conflicto_version: recargar las facturas', () => {
        expect(explicarErrorCobro(problema('anulacion_en_proceso', 409)).accion).toBe('recargar')
        expect(explicarErrorCobro(problema('conflicto_version', 409)).accion).toBe('recargar')
    })

    it('409 bloqueo_duro y constancia_duplicada explican qué pasó', () => {
        expect(explicarErrorCobro(problema('bloqueo_duro', 409)).titulo).toBe('La contabilidad de esta fecha está cerrada')
        expect(explicarErrorCobro(problema('constancia_duplicada', 409)).titulo).toBe('Esa constancia ya está en otro pago')
    })

    it('un 409 desconocido con título «Conflicto» no se muestra como «Conflicto»', () => {
        const error = explicarErrorCobro({ type: 'about:blank', title: 'Conflicto', status: 409, detail: 'Algo pasó' })
        expect(error.titulo).toBe('No se pudo registrar el cobro')
        expect(error.detalle).toBe('Algo pasó. No se cobró nada. Recarga las facturas y vuelve a intentarlo.')
    })

    it('sin respuesta, sin conexión y 5xx conservan la clave para no cobrar dos veces', () => {
        for (const p of [PROBLEMA_COBRO_SIN_RESPUESTA, PROBLEMA_SIN_CONEXION, { type: 'about:blank', title: 'Error interno', status: 500 }]) {
            const error = explicarErrorCobro(p)
            expect(error.accion, p.title).toBe('reintentar')
            expect(error.mismaClave, p.title).toBe(true)
        }
    })
})

describe('avisos de la esquina · «Combinado» (PM, 16 dic)', () => {
    it('rutina = vidrio que se va solo; importante y error = sólido que se queda', () => {
        expect(esSolido({ gravedad: 'exito' })).toBe(false)
        expect(duracionAviso({ gravedad: 'exito' })).toBe(5_000)
        expect(duracionAviso({ gravedad: 'info' })).toBe(5_000)
        expect(duracionAviso({ gravedad: 'advertencia' })).toBe(8_000)
        expect(esSolido({ gravedad: 'error' })).toBe(true)
        expect(duracionAviso({ gravedad: 'error' })).toBe(Number.POSITIVE_INFINITY)
        expect(esSolido({ gravedad: 'exito', importante: true })).toBe(true)
    })

    it('el botón principal va del color de su gravedad', () => {
        const vidrio = avisoCombinado({ gravedad: 'advertencia', titulo: 'Se cobró, pero no se imprimió el recibo', accion: { etiqueta: 'Imprimir otra vez', alElegir: () => {} } })
        expect(vidrio.actions?.[0]?.color).toBe('warning')
        expect(vidrio.ui?.root).toContain('aviso-vidrio')
        const solido = avisoCombinado({ gravedad: 'exito', importante: true, titulo: 'Caja cerrada y cuadrada', accion: { etiqueta: 'Ver', alElegir: () => {} } })
        expect(solido.ui?.root).toContain('aviso-solido')
        expect(solido.actions?.[0]?.class).toContain('text-success')
        expect(solido.progress).toBe(false)
    })
})
