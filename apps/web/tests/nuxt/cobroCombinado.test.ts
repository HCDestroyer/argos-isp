import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'

/**
 * Cobrar combinado y Pagos (diseños del 16 dic 2026; API #446, #449 y #460): la regla de qué muestra
 * la confirmación del cobro según empresa, caja y permiso; el comprobante (subir, ligar al cobrar,
 * agregar después y reemplazar con motivo); la lista con sus filtros, el detalle con `acciones[]`,
 * el historial, la reimpresión y Fiscal › Por certificar.
 */
type CajaPrueba = Parameters<typeof modoCertificacion>[0]

const JPEG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01])
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34])

function caja(datos: Partial<NonNullable<CajaPrueba>>): CajaPrueba {
    return { id: 1, fiscal: true, tipo: 'cobros', certificacion: 'automatica', certificar_por_defecto: null, fel_modo: 'opcional', ...datos }
}

async function depositoConComprobante(adjuntoId?: number) {
    const factura = bd.facturas.find(f => f.estado === 'emitida' && (f.empresa_id ?? 1) === 1)
    const cuenta = bd.cuentasBancarias.find(c => (c.empresa_id ?? 1) === 1 && c.activa)
    if (!factura || !cuenta) {
        throw new Error('faltan datos de fixtures')
    }
    return usePagos().registrar({
        cliente_id: factura.cliente_id,
        metodo: 'deposito',
        monto: factura.total,
        referencia: `B-${Math.floor(Math.random() * 1e9)}`,
        cuenta_bancaria_id: cuenta.id,
        facturas: [factura.id],
        ...(adjuntoId ? { comprobante_adjunto_id: adjuntoId } : {}),
    }, nuevaClaveIdempotencia())
}

describe('certificación al cobrar: qué ve la confirmación', () => {
    it('FEL apagada, caja sin factura o sin caja: nada', () => {
        expect(modoCertificacion(null, true)).toBe('nada')
        expect(modoCertificacion(caja({ fel_modo: 'desactivada' }), true)).toBe('nada')
        expect(modoCertificacion(caja({ fiscal: false, certificacion: 'elige_operador' }), true)).toBe('nada')
    })

    it('obligatoria o automática: se certifica al cobrar', () => {
        expect(modoCertificacion(caja({ fel_modo: 'obligatoria', certificacion: 'elige_operador' }), true)).toBe('al_cobrar')
        expect(modoCertificacion(caja({}), true)).toBe('al_cobrar')
    })

    it('«El cajero elige»: interruptor solo con el permiso; sin él manda la caja', () => {
        expect(modoCertificacion(caja({ certificacion: 'elige_operador' }), true)).toBe('interruptor')
        expect(modoCertificacion(caja({ certificacion: 'elige_operador', certificar_por_defecto: true }), false)).toBe('sin_permiso')
        expect(modoCertificacion(caja({ certificacion: 'elige_operador', certificar_por_defecto: false }), false)).toBe('despues')
        expect(modoCertificacion(caja({ certificacion: 'manual' }), true)).toBe('despues')
        expect(interruptorPorDefecto(caja({ certificacion: 'elige_operador', certificar_por_defecto: false }))).toBe(false)
        expect(interruptorPorDefecto(caja({ certificacion: 'elige_operador', certificar_por_defecto: null }))).toBe(true)
    })

    it('la caja entra al cobro con otro método solo cuando decide algo', () => {
        expect(cajaDecideCertificacion(caja({ certificacion: 'elige_operador' }))).toBe(true)
        expect(cajaDecideCertificacion(caja({ certificacion: 'automatica' }))).toBe(false)
        expect(cajaDecideCertificacion(caja({ certificacion: 'manual', fel_modo: 'obligatoria' }))).toBe(false)
    })
})

describe('comprobante del pago: reglas del panel', () => {
    it('solo con transferencia, ACH, depósito, agente y remesa', () => {
        expect(['transferencia', 'ach', 'deposito', 'agente', 'remesa'].every(aceptaComprobante)).toBe(true)
        expect(['caja', 'debito', 'pasarela'].some(aceptaComprobante)).toBe(false)
    })

    it('tipo y tamaño antes de subir; textos por método', () => {
        expect(revisarArchivoComprobante({ type: 'image/heic', size: 10 })).toBe('tipo')
        expect(revisarArchivoComprobante({ type: 'application/pdf', size: TOPE_COMPROBANTE + 1 })).toBe('tamano')
        expect(revisarArchivoComprobante({ type: 'image/jpeg', size: 1000 })).toBeNull()
        expect(ayudaComprobante('deposito')).toBe('La foto de la boleta sellada por el banco.')
        expect(ayudaComprobante('remesa')).toBe('El recibo o la captura de la remesadora.')
        expect(etiquetaTipoComprobante('application/pdf')).toBe('PDF')
    })

    it('SAT de la fila: estado con texto y la línea de abajo', () => {
        expect(presentacionSat({ estado: 'sin_certificar', certificadas: 0, facturas: 2, rechazadas: 0 })).toMatchObject({ etiqueta: 'Sin certificar', color: 'warning', detalle: '0 de 2' })
        expect(presentacionSat({ estado: 'solo_recibo', certificadas: 0, facturas: 0, rechazadas: 0 })?.detalle).toBe('caja sin factura')
        expect(presentacionSat({ estado: 'certificada', certificadas: 1, facturas: 1, rechazadas: 0 }, true)?.etiqueta).toBe('Sigue certificada')
        expect(presentacionSat({ estado: 'no_aplica', certificadas: 0, facturas: 0, rechazadas: 0 })).toBeNull()
        expect(referenciaPago({ metodo: 'deposito', referencia: '88213490', pasarela: null })).toBe('boleta 88213490')
    })
})

describe('comprobante y Pagos contra los fixtures', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('sube, liga al cobrar y se ve: tiene_comprobante, clip y archivo', async () => {
        const subido = await usePagos().subirAdjunto(new File([JPEG], 'boleta.jpg', { type: 'image/jpeg' }))
        expect(subido.ok && subido.data).toMatchObject({ nombre: 'boleta.jpg', tipo: 'image/jpeg' })
        if (!subido.ok) {
            return
        }
        const pago = await depositoConComprobante(subido.data.adjunto_id)
        expect(pago.ok && pago.data.comprobante).toMatchObject({ origen: 'cobro', nombre: 'boleta.jpg', subido_por_nombre: meAdmin.nombre })
        if (!pago.ok) {
            return
        }
        const archivo = await usePagos().comprobante(pago.data.id)
        expect(archivo.ok && archivo.data.size).toBe(JPEG.length)
        const con = await usePagos().listar({ comprobante: 'con' })
        expect(con.ok && con.data.data.some(p => p.id === pago.data.id && p.tiene_comprobante)).toBe(true)
        const sin = await usePagos().listar({ comprobante: 'sin' })
        expect(sin.ok && sin.data.data.some(p => p.id === pago.data.id)).toBe(false)
        // El mismo archivo no se liga dos veces.
        const otra = await depositoConComprobante(subido.data.adjunto_id)
        expect(!otra.ok && otra.problema.type).toBe('urn:argosisp:problema:adjunto_usado')
    })

    it('tipo por la firma: un .jpg que no es foto se rechaza', async () => {
        const falso = await usePagos().subirAdjunto(new File([new Uint8Array([1, 2, 3, 4])], 'boleta.jpg', { type: 'image/jpeg' }))
        expect(!falso.ok && falso.problema.type).toBe('urn:argosisp:problema:archivo_tipo_no_permitido')
        expect(!falso.ok && falloDeProblema(falso.problema)).toBe('tipo')
    })

    it('agregar después y reemplazar con motivo: el anterior queda en el historial', async () => {
        const pago = await depositoConComprobante()
        if (!pago.ok) {
            throw new Error('no se registró')
        }
        expect(pago.data.tiene_comprobante).toBe(false)
        const primero = await usePagos().subirAdjunto(new File([PDF], 'transferencia.pdf', { type: 'application/pdf' }))
        if (!primero.ok) {
            throw new Error('no subió')
        }
        const agregado = await usePagos().adjuntarComprobante(pago.data.id, primero.data.adjunto_id, nuevaClaveIdempotencia())
        expect(agregado.ok && agregado.data.comprobante).toMatchObject({ origen: 'despues', tipo: 'application/pdf' })
        if (!agregado.ok || !agregado.data.comprobante) {
            return
        }
        const segundo = await usePagos().subirAdjunto(new File([JPEG], 'foto.jpg', { type: 'image/jpeg' }))
        if (!segundo.ok) {
            throw new Error('no subió')
        }
        const corto = await usePagos().reemplazarComprobante(pago.data.id, { adjunto_id: segundo.data.adjunto_id, comprobante_id: agregado.data.comprobante.id, motivo: 'no' }, nuevaClaveIdempotencia())
        expect(!corto.ok && corto.problema.status).toBe(422)
        const reemplazado = await usePagos().reemplazarComprobante(pago.data.id, { adjunto_id: segundo.data.adjunto_id, comprobante_id: agregado.data.comprobante.id, motivo: 'La foto salió borrosa' }, nuevaClaveIdempotencia())
        expect(reemplazado.ok && reemplazado.data.comprobante).toMatchObject({ origen: 'reemplazo', motivo: 'La foto salió borrosa' })
        expect(reemplazado.ok && reemplazado.data.comprobantes_anteriores?.[0]?.id).toBe(agregado.data.comprobante.id)
        const historial = await usePagos().historial(pago.data.id)
        expect(historial.ok && historial.data.data.map(e => e.accion)).toEqual(expect.arrayContaining(['pagos.registrar', 'pagos.adjuntar_comprobante', 'pagos.reemplazar_comprobante']))
        expect(textoProblemaComprobante({ type: 'urn:argosisp:problema:comprobante_cambio', title: 'x', status: 409 })).toContain('Otra persona')
    })

    it('detalle con acciones y FEL; reimpresión auditada con su marca', async () => {
        const pago = await depositoConComprobante()
        if (!pago.ok) {
            throw new Error('no se registró')
        }
        const detalle = await usePagos().ver(pago.data.id)
        expect(detalle.ok && detalle.data.acciones?.map(a => a.accion)).toEqual(expect.arrayContaining(['reimprimir', 'anular']))
        expect(detalle.ok && detalle.data.fel_facturas?.length).toBe(1)
        const copia = await usePagos().reimprimir(pago.data.id)
        expect(copia.ok && copia.data.reimpresion.marca).toMatch(/^REIMPRESIÓN · .+ · /)
        const anulado = await usePagos().anular(pago.data.id, 'La boleta se registró dos veces', nuevaClaveIdempotencia(), detalle.ok ? detalle.data.version : undefined)
        expect(anulado.ok && anulado.data.estado).toBe('anulado')
        const despues = await usePagos().ver(pago.data.id)
        expect(despues.ok && despues.data.acciones?.find(a => a.accion === 'anular')).toMatchObject({ permitida: false, motivo: { codigo: 'pago_anulado' } })
    })

    it('Por certificar: resumen, tramos y cuadre de lo cobrado sin certificar', async () => {
        const pendientes = await useDte().pendientes({ agrupar: 'caja' })
        expect(pendientes.ok).toBe(true)
        if (!pendientes.ok) {
            return
        }
        expect(pendientes.data.resumen.tramos.map(t => t.tramo)).toEqual(['0_7', '8_15', '16_30', 'mas_30'])
        expect(pendientes.data.cuadre.diferencia).toBe('0.00')
        expect(pendientes.data.cajas).not.toBeNull()
    })
})
