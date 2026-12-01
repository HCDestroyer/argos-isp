import { mountSuspended } from '@nuxt/test-utils/runtime'
import Decimal from 'decimal.js'
import { UApp } from '#components'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import PaginaFactura from '~/pages/facturas/[id].vue'
import PaginaFacturas from '~/pages/facturas/index.vue'
import PaginaMover from '~/pages/pagos/[id]/mover.vue'
import PaginaEmpresa from '~/pages/configuracion/empresas/resumen.vue'
import PaginaServicio from '~/pages/servicios/[id]/index.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Tableros «Factura, servicio y empresa» (aprobados por el PM el 30 nov 2026) sobre la API de A3
 * (#369): los dos estados de una factura (Cobro y SAT), sus acciones con el motivo de lo que no se
 * puede, anular con el pago en un paso (saldo a favor, otra factura, anular el pago) y su
 * simulación, mover un pago, la mensualidad y la promesa desde el servicio y la empresa en un solo
 * lugar con su avance.
 */
const conApp = (pagina: object) => defineComponent({ render: () => h(UApp, null, { default: () => h(pagina) }) })

const montadas: { unmount: () => void }[] = []
async function montar(pagina: object, route: string) {
    const vista = await mountSuspended(conApp(pagina), { route })
    montadas.push(vista)
    return vista
}

function enBody(prueba: string): HTMLElement | null {
    return document.body.querySelector<HTMLElement>(`[data-prueba="${prueba}"]`)
}

function botonPorTexto(texto: string | RegExp): HTMLButtonElement | undefined {
    return [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(b => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? '')))
}

/** Una factura pagada con un pago vigente aplicado (de la empresa 1), sin FEL certificada. */
function pagadaConPago() {
    const pago = bd.pagos.find(p => p.estado === 'registrado' && p.aplicaciones.some((a) => {
        const f = bd.facturas.find(x => x.id === a.factura_id)
        return f?.estado === 'pagada' && f.fel_estado !== 'certificado' && (f.empresa_id ?? 1) === 1 && !f.no_fiscal && new Decimal(f.acreditado ?? '0').isZero()
    }))
    const factura = bd.facturas.find(f => f.id === pago?.aplicaciones.find(a => bd.facturas.find(x => x.id === a.factura_id)?.estado === 'pagada')?.factura_id)
    if (!pago || !factura) {
        throw new Error('sin factura pagada con pago')
    }
    return { pago, factura }
}

/** Otra factura pendiente del mismo cliente y empresa (para pasarle el pago); la crea si no hay. */
function otraPendiente(clienteId: number, sin: number) {
    const existente = bd.facturas.find(f => f.cliente_id === clienteId && f.id !== sin && ['emitida', 'parcial', 'vencida'].includes(f.estado) && (f.empresa_id ?? 1) === 1)
    if (existente) {
        return existente
    }
    const base = bd.facturas.find(f => f.id === sin)!
    const nueva = { ...structuredClone(base), id: Math.max(...bd.facturas.map(f => f.id)) + 1, periodo: '2026-11-01', clave_unica: `x-${sin}`, estado: 'emitida' as const, pagado: '0.00', vence_en: '2026-11-10', recibo_numero: null }
    bd.facturas.push(nueva)
    return nueva
}

beforeEach(() => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
})

afterEach(async () => {
    // Lo pendiente de la pantalla (navegación, cargas) termina antes de desmontarla.
    await new Promise(listo => setTimeout(listo, 300))
    for (const vista of montadas.splice(0)) {
        try {
            vista.unmount()
        }
        catch {
            // Ya desmontada.
        }
    }
    // Las transiciones del desmontaje terminan antes de limpiar el DOM.
    await new Promise(listo => setTimeout(listo, 100))
    sesionFixture(null)
    useUsuarioActual().value = null
})

describe('dos estados por factura (PlanFacturaEstados)', () => {
    const base = { total: '575.00', pagado: '0.00', vence_en: '2026-10-25', recibo_numero: null, recibo_anulado_numero: null }

    it('Cobro: pendiente, vencida con días, abonada con lo que falta, pagada con recibo y acreditada con su nota', () => {
        expect(estadoCobroFactura({ ...base, estado: 'emitida' }, '2026-10-20').etiqueta).toBe('Pendiente')
        expect(estadoCobroFactura({ ...base, estado: 'vencida' }, '2026-11-14')).toMatchObject({ etiqueta: 'Vencida · 20 días', color: 'error' })
        expect(estadoCobroFactura({ ...base, estado: 'parcial', pagado: '375.00' }, '2026-10-20')).toMatchObject({ etiqueta: 'Abonada · falta Q 200.00', color: 'warning' })
        expect(estadoCobroFactura({ ...base, estado: 'pagada', pagado: '575.00', recibo_numero: 127 }, '2026-10-20').etiqueta).toBe('Pagada · Recibo #127')
        expect(estadoCobroFactura({ ...base, estado: 'acreditada' }, '2026-10-20', 31).etiqueta).toBe('Acreditada · NC #31')
        expect(estadoCobroFactura({ ...base, estado: 'por_certificar' }, '2026-10-20').etiqueta).toBe('Aún no es deuda')
    })

    it('SAT: gris cuando está bien; se pinta solo cuando hay que actuar o esperar', () => {
        const sat = (cambios: Partial<Parameters<typeof estadoSatFactura>[0]>) => estadoSatFactura({ estado: 'pagada', fel_estado: null, fel_accion: 'ninguna', fel_modo: 'obligatoria', no_fiscal: null, ...cambios })
        expect(sat({ fel_estado: 'certificado' })).toMatchObject({ etiqueta: 'Certificada', color: 'neutral', actuar: false })
        expect(sat({ fel_estado: 'rechazado' })).toMatchObject({ etiqueta: 'Rechazada por la SAT', color: 'error', actuar: true })
        expect(sat({ fel_estado: 'error_temporal' }).etiqueta).toBe('Reintentando sola')
        expect(sat({ fel_estado: 'anulacion_pendiente' }).etiqueta).toBe('Anulación en proceso')
        expect(sat({ fel_estado: 'anulado' }).etiqueta).toBe('Anulada en la SAT')
        expect(sat({ fel_estado: 'contingencia' }).etiqueta).toBe('En contingencia')
        expect(sat({ fel_accion: 'al_cobrar' }).etiqueta).toBe('Se certifica al cobrar')
        expect(sat({ no_fiscal: 'caja_sin_factura' })).toMatchObject({ etiqueta: 'No va a la SAT', color: 'info' })
        expect(sat({ fel_modo: 'desactivada' }).etiqueta).toBe('Sin factura electrónica')
    })

    it('lista: pestañas con conteos solo en la primera página y filtro SAT', async () => {
        const primera = await useFacturas().listar({ limit: 5 })
        expect(primera.ok && primera.data.conteos).toMatchObject({ todas: expect.any(Number), vencidas: expect.any(Number) })
        const vencidas = await useFacturas().listar({ pestana: 'vencidas', limit: 200 })
        expect(vencidas.ok && vencidas.data.data.every(f => f.estado === 'vencida')).toBe(true)
        expect(primera.ok && vencidas.ok && vencidas.data.data.length).toBe(primera.ok ? primera.data.conteos?.vencidas : -1)
        if (primera.ok && primera.data.nextCursor) {
            const siguiente = await useFacturas().listar({ limit: 5 }, primera.data.nextCursor)
            expect(siguiente.ok && siguiente.data.conteos).toBeNull()
        }
        const certificadas = await useFacturas().listar({ sat: 'certificada', limit: 200 })
        expect(certificadas.ok && certificadas.data.data.every(f => f.fel_estado === 'certificado')).toBe(true)

        const vista = await mountSuspended(PaginaFacturas, { route: '/facturas' })
        montadas.push(vista)
        await esperar(() => expect(vista.find('[data-cobro]').exists()).toBe(true))
        expect(vista.findAll('[data-sat]').length).toBeGreaterThan(0)
        expect(vista.find('[data-prueba="filtro-sat"]').exists()).toBe(true)
    })
})

describe('acciones de la factura (PlanFacturaAcciones)', () => {
    it('la API dice qué se puede y por qué; lo que el rol no permite no viene', async () => {
        const { factura } = pagadaConPago()
        const admin = await useFacturas().ver(factura.id)
        const acciones = admin.ok ? admin.data.acciones ?? [] : []
        expect(acciones.find(a => a.accion === 'cobrar')).toMatchObject({ permitida: false, motivo: { codigo: 'pagada', texto: 'Ya está pagada' } })
        expect(acciones.find(a => a.accion === 'anular')).toMatchObject({ permitida: true, detalle: 'Decide en el mismo paso qué pasa con el pago' })
        expect(acciones.find(a => a.accion === 'sustituir')?.motivo?.texto).toBe('Tiene un pago: usa «Anular factura»')
        expect(admin.ok && admin.data.documento).toBeTruthy()

        sesionFixture('fixture-cajero')
        const cajero = await useFacturas().ver(factura.id)
        const delCajero = cajero.ok ? (cajero.data.acciones ?? []).map(a => a.accion) : []
        expect(delCajero).not.toContain('anular')
        expect(delCajero).not.toContain('nota_credito')
    })

    it('ficha: barra con lo permitido, «Más» y «Qué se puede hacer» con el motivo de lo gris', async () => {
        const { factura } = pagadaConPago()
        const vista = await montar(PaginaFactura, `/facturas/${factura.id}`)
        await esperar(() => expect(vista.find('[data-prueba="barra-factura"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="accion-cobrar"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="accion-imprimir"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="franja-factura"] [data-cobro]').text()).toBe('Pagada')
        const tarjeta = vista.find('[data-prueba="que-se-puede"]')
        expect(tarjeta.find('[data-accion="cobrar"]').attributes('data-permitida')).toBe('no')
        expect(tarjeta.find('[data-accion="cobrar"]').text()).toContain('Ya está pagada')
        expect(tarjeta.find('[data-accion="anular"]').attributes('data-permitida')).toBe('si')

        useUsuarioActual().value = meCajero
        sesionFixture('fixture-cajero')
        const cajero = await montar(PaginaFactura, `/facturas/${factura.id}`)
        await esperar(() => expect(cajero.find('[data-prueba="barra-factura"]').exists()).toBe(true))
        expect(cajero.find('[data-prueba="que-se-puede"] [data-accion="anular"]').exists()).toBe(false)
    })

    it('enviar: por correo con el resumen; WhatsApp deshabilitado con su motivo', async () => {
        const { factura } = pagadaConPago()
        const envio = await useFacturas().enviar(factura.id, { canales: ['correo', 'whatsapp'], correo: 'cliente@ejemplo.gt' }, nuevaClaveIdempotencia())
        expect(envio.ok && envio.data.canales).toEqual([
            { canal: 'correo', estado: 'enviado', destino: 'cliente@ejemplo.gt', detalle: null },
            expect.objectContaining({ canal: 'whatsapp', estado: 'no_disponible' }),
        ])
        const vista = await montar(PaginaFactura, `/facturas/${factura.id}`)
        await esperar(() => expect(vista.find('[data-prueba="hacer-enviar"]').exists()).toBe(true))
        await vista.get('[data-prueba="hacer-enviar"]').trigger('click')
        await esperar(() => expect(enBody('enviar-whatsapp-motivo')?.textContent).toContain('Iris aún no manda documentos'))
        expect(enBody('resumen-confirmacion')?.textContent).toContain('Qué se envía')
    })
})

describe('anular con el pago en un paso (PlanFacturaAnular)', () => {
    it('simular no cambia nada y trae los pagos y las tres salidas con su permiso', async () => {
        const { factura, pago } = pagadaConPago()
        const simulacion = await useFacturas().simularAnulacion(factura.id, {})
        expect(simulacion.ok).toBe(true)
        if (!simulacion.ok) {
            return
        }
        expect(simulacion.data.pagos_aplicados.map(p => p.pago_id)).toContain(pago.id)
        expect(simulacion.data.modos.map(m => [m.modo, m.permitido])).toEqual([['saldo_a_favor', true], ['otra_factura', true], ['anular_pago', true]])
        expect(simulacion.data.anulacion.pagos[0]).toMatchObject({ modo: 'saldo_a_favor', pago_anulado: false })
        expect(bd.facturas.find(f => f.id === factura.id)?.estado).toBe('pagada')
        expect(bd.pagos.find(p => p.id === pago.id)?.estado).toBe('registrado')
    })

    it('sin elegir qué pasa con el pago responde 409; con saldo a favor anula y la caja no cambia', async () => {
        const { factura, pago } = pagadaConPago()
        const sinModo = await useFacturas().anularCon(factura.id, { motivo: 'El plan estaba mal' }, nuevaClaveIdempotencia())
        expect(!sinModo.ok && sinModo.problema.type).toMatch(/factura_con_pagos$/)
        const hecho = await useFacturas().anularCon(factura.id, { motivo: 'El plan estaba mal', pagos: { modo: 'saldo_a_favor' } }, nuevaClaveIdempotencia())
        expect(hecho.ok).toBe(true)
        if (!hecho.ok) {
            return
        }
        expect(hecho.data.estado).toBe('anulada')
        expect(hecho.data.anulacion.pagos[0]).toMatchObject({ pago_id: pago.id, modo: 'saldo_a_favor', pago_anulado: false })
        expect(new Decimal(hecho.data.anulacion.pagos[0]?.a_saldo_a_favor ?? '0').gt(0)).toBe(true)
        expect(bd.pagos.find(p => p.id === pago.id)?.estado).toBe('registrado')
    })

    it('a otra factura del mismo cliente: la destino recibe el pago; anular el pago lo deja anulado', async () => {
        const { factura } = pagadaConPago()
        const destino = otraPendiente(factura.cliente_id, factura.id)
        const pasado = await useFacturas().anularCon(factura.id, { motivo: 'Se emitió dos veces', pagos: { modo: 'otra_factura', factura_destino_id: destino.id } }, nuevaClaveIdempotencia())
        expect(pasado.ok && pasado.data.anulacion.pagos[0]?.a_factura?.factura_id).toBe(destino.id)

        reiniciarFixtures()
        const otra = pagadaConPago()
        const devuelto = await useFacturas().anularCon(otra.factura.id, { motivo: 'Se devolvió el efectivo', pagos: { modo: 'anular_pago' } }, nuevaClaveIdempotencia())
        expect(devuelto.ok && devuelto.data.anulacion.pagos[0]?.pago_anulado).toBe(true)
        expect(bd.pagos.find(p => p.id === otra.pago.id)?.estado).toBe('anulado')
    })

    it('el panel: motivo, el pago (saldo a favor de fábrica), revisar y anular; termina en «Hecho»', async () => {
        const { factura } = pagadaConPago()
        const vista = await montar(PaginaFactura, `/facturas/${factura.id}`)
        await esperar(() => expect(vista.find('[data-prueba="hacer-anular"]').exists()).toBe(true))
        await vista.get('[data-prueba="hacer-anular"]').trigger('click')
        await esperar(() => expect(enBody('anular-explicacion')).not.toBeNull())
        await esperar(() => expect(enBody('anular-siguiente')?.hasAttribute('disabled')).toBe(false))
        // Sin explicación no avanza.
        enBody('anular-siguiente')?.click()
        await esperar(() => expect(document.body.textContent).toContain('Explica en pocas palabras'))
        const texto = enBody('anular-explicacion')?.querySelector('textarea') ?? enBody('anular-explicacion') as HTMLTextAreaElement | null
        if (texto instanceof HTMLTextAreaElement) {
            texto.value = 'Se le facturó el plan equivocado'
            texto.dispatchEvent(new Event('input'))
        }
        await esperar(() => expect(enBody('anular-siguiente')?.hasAttribute('disabled')).toBe(false))
        enBody('anular-siguiente')?.click()
        await esperar(() => expect(enBody('anular-modo')).not.toBeNull())
        expect(enBody('anular-pago')?.textContent).toContain('A esta factura')
        enBody('anular-siguiente')?.click()
        await esperar(() => expect(enBody('anular-resumen')).not.toBeNull())
        expect(enBody('anular-resumen')?.textContent).toContain('saldo a favor')
        expect(enBody('anular-confirmar')?.textContent?.trim()).toBe('Anular factura')
        enBody('anular-confirmar')?.click()
        await esperar(() => expect(enBody('anular-hecho')?.textContent).toContain('Factura anulada'))
        expect(bd.facturas.find(f => f.id === factura.id)?.estado).toBe('anulada')
    })

    it('si la simulación falla, el paso muestra el error con «Reintentar» y no un resumen inventado', async () => {
        const { factura } = pagadaConPago()
        simularFalla('POST /api/v1/facturas/:id/anular/simular', 503)
        const vista = await montar(PaginaFactura, `/facturas/${factura.id}`)
        await esperar(() => expect(vista.find('[data-prueba="hacer-anular"]').exists()).toBe(true))
        await vista.get('[data-prueba="hacer-anular"]').trigger('click')
        await esperar(() => expect(botonPorTexto('Reintentar')).toBeDefined())
        expect(enBody('anular-resumen')).toBeNull()
    })
})

describe('mover un pago (desaplicar o reasignar)', () => {
    it('desaplicar deja el dinero a favor; reasignar lo pasa a otra factura del mismo cliente', async () => {
        const { factura, pago } = pagadaConPago()
        const aplicado = pago.aplicaciones.find(a => a.factura_id === factura.id)?.monto ?? '0.00'
        const destino = otraPendiente(factura.cliente_id, factura.id)
        const reasignado = await usePagos().reasignar(pago.id, { factura_id: factura.id, factura_destino_id: destino.id, monto: '10.00', motivo: 'Iba a la otra factura' }, nuevaClaveIdempotencia())
        expect(reasignado.ok && reasignado.data.reasignacion).toMatchObject({ destino: 'factura', factura_destino_id: destino.id, monto: '10.00' })
        expect(bd.facturas.find(f => f.id === factura.id)?.estado).not.toBe('pagada')

        const resto = new Decimal(aplicado).minus(10).toFixed(2)
        const desaplicado = await usePagos().desaplicar(pago.id, { factura_id: factura.id, motivo: 'Error de aplicación' }, nuevaClaveIdempotencia())
        expect(desaplicado.ok && desaplicado.data.reasignacion).toMatchObject({ destino: 'saldo_a_favor', monto: resto })
        expect(bd.pagos.find(p => p.id === pago.id)?.estado).toBe('registrado')
    })

    it('la página: resumen, destino y motivo; el botón dice el verbo y el monto', async () => {
        const { factura, pago } = pagadaConPago()
        const vista = await montar(PaginaMover, `/pagos/${pago.id}/mover?factura=${factura.id}`)
        await esperar(() => expect(vista.find('[data-prueba="mover-pago"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="resumen-confirmacion"]').text()).toContain(`#${pago.id}`)
        expect(vista.find('[data-prueba="mover-confirmar"]').text()).toMatch(/^Pasar Q [\d,.]+ a saldo a favor$/)
        await vista.find('textarea[data-prueba="mover-motivo"], [data-prueba="mover-motivo"] textarea').setValue('Se aplicó a la factura equivocada')
        await vista.find('[data-prueba="mover-pago"]').trigger('submit')
        // Sin otra deuda, el saldo a favor quedaría mientras la factura vuelve a deber: la API lo
        // rechaza (409 saldo_a_favor_con_deuda) y el error se ve en la página, sin «hecho».
        await esperar(() => expect(vista.text()).toContain('Saldo a favor con deuda'))
        expect(vista.find('[data-prueba="mover-hecho"]').exists()).toBe(false)
    })
})

describe('servicio: Cobrar, Nueva factura y Promesa (PlanServicioAcciones)', () => {
    it('la barra lleva Nueva factura (la mensualidad) y Promesa; Nueva factura abre los periodos', async () => {
        const servicio = bd.servicios.find(s => s.estado === 'activo')!
        const vista = await montar(PaginaServicio, `/servicios/${servicio.id}`)
        await esperar(() => expect(vista.find('[data-prueba="nueva-factura-servicio"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="promesa-servicio"]').exists()).toBe(true)
        await vista.get('[data-prueba="nueva-factura-servicio"]').trigger('click')
        await esperar(() => expect(enBody('periodos-mensualidad')).not.toBeNull())
        expect(enBody('emitir-mensualidad')?.textContent).toMatch(/^Emitir|Elige un mes/)
        expect(enBody('otro-cargo')).not.toBeNull()
    })

    it('la promesa ofrece 3, 5 o 7 días y muestra lo que decidirían las reglas antes de confirmar', async () => {
        const vencida = bd.facturas.find(f => f.estado === 'vencida' && f.servicio_id !== null && bd.servicios.find(s => s.id === f.servicio_id && !['retirado', 'pendiente_instalacion'].includes(s.estado) && !s.promesa_activa))
        const servicio = bd.servicios.find(s => s.id === vencida?.servicio_id)!
        const vista = await montar(PaginaServicio, `/servicios/${servicio.id}`)
        await esperar(() => expect(vista.find('[data-prueba="promesa-servicio"]').attributes('disabled')).toBeUndefined())
        await vista.get('[data-prueba="promesa-servicio"]').trigger('click')
        await esperar(() => expect(enBody('atajos-promesa')).not.toBeNull())
        enBody('promesa-5-dias')?.click()
        await esperar(() => expect(enBody('decision-promesa')).not.toBeNull())
        expect(enBody('crear-promesa')?.textContent).toContain('Dar promesa hasta el')
    })
})

describe('la empresa en un solo lugar (PlanEmpresaConfig)', () => {
    it('8 secciones con su estado, el avance y lo que falta; la sección se abre con la empresa elegida', async () => {
        const configuracion = await useEmpresas().configuracion(1)
        expect(configuracion.ok && configuracion.data.secciones.map(s => s.seccion)).toEqual(['datos_marca', 'contacto_pago', 'regimen_impuestos', 'frases', 'establecimientos', 'factura_electronica', 'cuentas_bancarias', 'cajas'])
        const vista = await montar(PaginaEmpresa, '/configuracion/empresas/resumen?empresa=1')
        await esperar(() => expect(vista.find('[data-prueba="empresa-secciones"]').exists()).toBe(true))
        expect(vista.findAll('[data-prueba="empresa-secciones"] li')).toHaveLength(8)
        expect(vista.find('[data-prueba="empresa-completas"]').text()).toMatch(/^\d de 8$/)
    })

    it('si la configuración no se lee, error con «Reintentar» y sin avance inventado', async () => {
        simularFalla('GET /api/v1/empresas/:id/configuracion', 503)
        const vista = await montar(PaginaEmpresa, '/configuracion/empresas/resumen?empresa=1')
        await esperar(() => expect(vista.text()).toContain('Reintentar'))
        expect(vista.find('[data-prueba="empresa-avance"]').exists()).toBe(false)
    })

    it('agente de retención del IVA: fecha obligatoria, número opcional; la sección lo resume', async () => {
        const sinFecha = await useParametrosFiscales().marcarAgenteRetenedor({ vigente_desde: '2099-01-01', empresa_id: 1 }, nuevaClaveIdempotencia())
        expect(!sinFecha.ok && sinFecha.problema.type).toMatch(/fecha_futura$/)
        const marcado = await useParametrosFiscales().marcarAgenteRetenedor({ activo: true, vigente_desde: '2026-10-01', empresa_id: 1, resolucion: { numero: 'R-2026-15', fecha: '2026-10-01' } }, nuevaClaveIdempotencia())
        expect(marcado.ok && marcado.data.agente_retenedor_iva.activo).toBe(true)
        const configuracion = await useEmpresas().configuracion(1)
        expect(configuracion.ok && configuracion.data.agente_retencion_iva).toMatchObject({ activo: true, vigente_desde: '2026-10-01' })
        expect(configuracion.ok && configuracion.data.secciones.find(s => s.seccion === 'regimen_impuestos')?.resumen).toContain('agente de retención del IVA')
    })
})
