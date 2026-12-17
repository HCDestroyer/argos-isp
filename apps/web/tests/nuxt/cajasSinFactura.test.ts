import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { Schema } from '@argosisp/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import { CAJA_SIN_FACTURA_ID } from '~~/fixtures/cajas/recibos'
import PaginaEfectivo from '~/pages/caja/efectivo.vue'
import PaginaCobro from '~/pages/cobro/index.vue'
import PaginaFacturas from '~/pages/facturas/index.vue'
import PaginaRecibo from '~/pages/recibos/pago/[id].vue'
import PaginaReporte from '~/pages/reportes/recibos.vue'
import PaginaAjustes from '~/pages/configuracion/cajas.vue'
import PaginaConceptos from '~/pages/configuracion/plantillas-conceptos.vue'
import { sinGlobos } from '../ayudas/cobro'
import { esperar } from '../ayudas/esperar'

type Factura = Schema<'Factura'>

function factura(extra: Partial<Factura>): Factura {
    return {
        id: 1, empresa_id: 1, cliente_id: 1, servicio_id: 1, periodo: '2026-10-01', clave_unica: '1-1', emitida_en: '2026-10-01T14:00:00.000Z', vence_en: '2026-10-10',
        estado: 'vencida', subtotal: '250.00', iva: '0.00', total: '250.00', pagado: '0.00', fel_uuid: null, fel_serie: null, fel_numero: null, fel_estado: null,
        fel_modo: 'obligatoria', fel_accion: 'al_cobrar', no_fiscal: null, recibo_numero: null, recibo_anulado_numero: null, abonos: [], tipo: 'servicio', factura_origen_id: null, vencida_en: null,
        version: 1, created_at: '2026-10-01T14:00:00.000Z', updated_at: '2026-10-01T14:00:00.000Z', ...extra,
    }
}

/** Abre un turno en la ventanilla sin factura (como `POST /cajas/:id/abrir`). */
function abrirVentanilla() {
    const caja = bd.cajas.find(c => c.id === CAJA_SIN_FACTURA_ID)
    if (!caja) {
        throw new Error('Sin la ventanilla sin factura en los fixtures')
    }
    const id = Math.max(...bd.turnos.map(t => t.id)) + 1
    bd.turnos.push({ id, caja_id: caja.id, abierto_en: '2026-10-15T13:00:00.000Z', fondo_inicial: '200.00', cerrado_en: null, esperado: null, contado: null, diferencia: null, motivo: null, abierto_por: 2, cerrado_por: null, abierto_por_nombre: 'Carlos Cajero', version: 1, created_at: '2026-10-15T13:00:00.000Z', updated_at: '2026-10-15T13:00:00.000Z' })
    caja.turno_abierto_id = id
    caja.turno_abierto_por = 2
    caja.turno_abierto_por_nombre = 'Carlos Cajero'
}

describe('caja sin factura y recibo de pago (B11)', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    /** Pantallas montadas: se desmontan al final aunque la prueba falle (sin arrastrar el DOM). */
    const montadas: { unmount: () => void }[] = []
    async function montar(...args: Parameters<typeof mountSuspended>) {
        const vista = await mountSuspended(...args)
        montadas.push(vista)
        return vista
    }

    afterEach(() => {
        for (const vista of montadas.splice(0)) {
            try {
                vista.unmount()
            }
            catch {
                // ya desmontada
            }
        }
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('la regla del pago mixto: qué no se cobra en cada tipo de caja', () => {
        expect(porQueNoSeCobraEn(factura({ fel_estado: 'certificado', fel_numero: '123' }), true)?.codigo).toBe('certificada')
        expect(porQueNoSeCobraEn(factura({ pagado: '100.00' }), true)?.texto).toBe('Ya se cobró una parte en una caja con factura. Termínala en una caja con factura.')
        expect(porQueNoSeCobraEn(factura({ pagado: '100.00', recibo_numero: 7 }), true)).toBeNull()
        expect(porQueNoSeCobraEn(factura({ pagado: '100.00', recibo_numero: 7 }), false)?.codigo).toBe('abono_sin_factura')
        expect(porQueNoSeCobraEn(factura({ acreditado: '50.00' }), true)?.codigo).toBe('notas_credito')
        // Un cargo que no se factura se cobra en cualquier caja.
        expect(porQueNoSeCobraEn(factura({ no_fiscal: 'cargo_no_facturable', pagado: '10.00' }), true)).toBeNull()
        expect(porQueNoSeCobraEn(factura({}), true)).toBeNull()
    })

    it('textos de la factura fuera de la SAT, del recibo y de la configuración', () => {
        expect(numeroSinSat({ no_fiscal: 'caja_sin_factura' })).toBe('Sin factura SAT')
        expect(numeroSinSat({ no_fiscal: 'cargo_no_facturable' })).toBe('No se factura')
        expect(numeroSinSat({ no_fiscal: null })).toBeNull()
        expect(etiquetaPagadaConRecibo({ estado: 'pagada', recibo_numero: 128 })).toBe('Pagada · Recibo #128')
        expect(etiquetaPagadaConRecibo({ estado: 'vencida', recibo_numero: 128 })).toBeNull()
        // (h): bajo cada línea, «S-000412 · Fibra 50»; sin servicio, el número de la factura.
        expect(lineasRecibo({ facturas: [
            { factura_id: 809, numero: '#809', descripcion: 'Mensualidad septiembre de 2026', monto: '200.00', servicio_codigo: 'S-000412', servicio_descripcion: 'Fibra 50' },
            { factura_id: 810, numero: '#810', descripcion: 'Instalación', monto: '50.00', servicio_codigo: null, servicio_descripcion: null },
        ] })).toEqual([
            { facturaId: 809, descripcion: 'Mensualidad septiembre de 2026', numero: '#809', detalle: 'S-000412 · Fibra 50', monto: '200.00' },
            { facturaId: 810, descripcion: 'Instalación', numero: '#810', detalle: '#810', monto: '50.00' },
        ])
        // (f): «Pendiente · Recibo #122 anulado» solo sin recibo vigente y con la factura debiéndose.
        expect(etiquetaReciboAnulado({ recibo_numero: null, recibo_anulado_numero: 122 }, 'emitida')).toBe('Pendiente · Recibo #122 anulado')
        expect(etiquetaReciboAnulado({ recibo_numero: null, recibo_anulado_numero: 122 }, 'vencida')).toBe('Vencida · Recibo #122 anulado')
        expect(etiquetaReciboAnulado({ recibo_numero: 128, recibo_anulado_numero: 122 }, 'pagada')).toBeNull()
        expect(etiquetaReciboAnulado({ recibo_numero: null, recibo_anulado_numero: 122 }, 'pagada')).toBeNull()
        expect(etiquetaReciboAnulado({ recibo_numero: null, recibo_anulado_numero: null }, 'emitida')).toBeNull()
        // (d): «abonó Q 100.00 el 12 oct en Caja Central», fecha en hora de Guatemala (UTC-6).
        const ahora = new Date('2026-11-30T18:00:00Z')
        const abono = { pago_id: 1, monto: '100.00', fecha: '2026-10-13T03:00:00.000Z', caja_id: 1, caja_nombre: 'Caja Central' }
        expect(textoAbono({ pagado: '100.00', abonos: [abono] }, ahora)).toBe('abonó Q 100.00 el 12 oct en Caja Central')
        expect(textoAbono({ pagado: '150.00', abonos: [{ ...abono, caja_id: null, caja_nombre: null, fecha: '2026-10-01T15:00:00.000Z' }, { ...abono, pago_id: 2, monto: '50.00' }] }, ahora))
            .toBe('abonó Q 150.00 en 2 pagos, el último el 12 oct en Caja Central')
        expect(textoAbono({ pagado: '100.00', abonos: [{ ...abono, caja_id: null, caja_nombre: null }] }, ahora)).toBe('abonó Q 100.00 el 12 oct')
        expect(textoAbono({ pagado: '100.00' }, ahora)).toBe('abonó Q 100.00')
        // (e): «Cerrada · ayer 18:10».
        expect(textoCajaCerrada({ ultimo_cierre: '2026-11-30T00:10:00.000Z' }, ahora)).toBe('Cerrada · ayer 18:10')
        expect(textoCajaCerrada({ ultimo_cierre: null }, ahora)).toBe('Cerrada')
        expect(rangoRecibos([{ numero: 3 }, { numero: 1 }, { numero: 2 }])).toEqual({ desde: 1, hasta: 3, sinSaltos: true })
        expect(rangoRecibos([{ numero: 5 }, { numero: 1 }])?.sinSaltos).toBe(false)
        // Decisión 10: al marcarla sin factura se sugiere «Solo estas personas» con la cajera.
        expect(sugerenciaSinFactura({ fiscal: false, solo_algunos: false, usuarios: [], cajero_id: 2 })).toEqual({ fiscal: false, solo_algunos: true, usuarios: [2], cajero_id: 2 })
        expect(sugerenciaSinFactura({ fiscal: false, solo_algunos: true, usuarios: [1], cajero_id: 2 }).usuarios).toEqual([1])
    })

    it('API: editar la caja manda solo lo que cambió; 409 de versión y con turno abierto', async () => {
        const caja = bd.cajas.find(c => c.id === 3)!
        expect(cambiosCaja(caja, { fiscal: false, solo_algunos: true, usuarios: [2], cajero_id: null })).toEqual({ version: caja.version, fiscal: false, usuarios: [2] })
        const editada = await useCajas().editar(3, { version: caja.version, fiscal: false, usuarios: [2] }, nuevaClaveIdempotencia())
        expect(editada.ok && editada.data).toMatchObject({ fiscal: false, usuarios: [2] })
        // ArgosNet tiene la FEL obligatoria: la caja sin factura trae su aviso.
        expect(editada.ok && editada.data.aviso_sin_factura).toBeTruthy()
        const vieja = await useCajas().editar(3, { version: 1, fiscal: true }, nuevaClaveIdempotencia())
        expect(!vieja.ok && codigoProblema(vieja.problema)).toBe('conflicto_version')
        // Caja Central tiene turno abierto: no cambia «con o sin factura» (decisión 2).
        const central = bd.cajas.find(c => c.id === 1)!
        const abierta = await useCajas().editar(1, { version: central.version, fiscal: false }, nuevaClaveIdempotencia())
        expect(!abierta.ok && codigoProblema(abierta.problema)).toBe('caja_turno_abierto')
    })

    it('API: la caja chica sin encargado es 422; con tipo, fondo y sin factura se crea', async () => {
        const sinEncargado = await useCajas().crear({ nombre: 'Chica 2', empresa_id: 1, tipo: 'gastos', cajero_id: null }, nuevaClaveIdempotencia())
        expect(!sinEncargado.ok && sinEncargado.problema.errors?.[0]?.field).toBe('cajero_id')
        const datos = esquemaNuevaCaja.parse({ nombre: 'Chica interna', empresa_id: 1, tipo: 'gastos', fiscal: false, fondo_propio: true, fondo_fijo: '500.00', cajero_id: 1, solo_algunos: true, usuarios: [1] })
        const creada = await useCajas().crear(cuerpoNuevaCaja(datos), nuevaClaveIdempotencia())
        expect(creada.ok && creada.data).toMatchObject({ tipo: 'gastos', fiscal: false, fondo_fijo: '500.00', fondo_fijo_efectivo: '500.00', usuarios: [1], cajero_id: 1 })
        expect(esquemaNuevaCaja.safeParse({ ...datos, cajero_id: null }).success).toBe(false)
    })

    it('API: cobrar en la caja sin factura da recibo; el pago mixto es 422 y anular deja el recibo anulado', async () => {
        abrirVentanilla()
        const mixto = await usePagos().registrar({ cliente_id: 22, metodo: 'caja', caja_id: CAJA_SIN_FACTURA_ID, monto: '125.00', facturas: [2309] }, nuevaClaveIdempotencia())
        expect(!mixto.ok && codigoProblema(mixto.problema)).toBe('pago_mixto_fiscal')

        const pago = await usePagos().registrar({ cliente_id: 2, metodo: 'caja', caja_id: CAJA_SIN_FACTURA_ID, monto: '150.00', facturas: [209] }, nuevaClaveIdempotencia())
        expect(pago.ok).toBe(true)
        if (!pago.ok) {
            return
        }
        const recibo = await useRecibos().dePago(pago.data.id)
        expect(recibo.ok && recibo.data).toMatchObject({ numero: 4, motivo: 'caja_sin_factura', anulado: false, facturas: [{ factura_id: 209, numero: '#209', monto: '150.00' }] })
        expect(bd.facturas.find(f => f.id === 209)).toMatchObject({ estado: 'pagada', no_fiscal: 'caja_sin_factura', recibo_numero: 4 })

        await usePagos().anular(pago.data.id, 'Cobrado por error', nuevaClaveIdempotencia())
        const anulado = await useRecibos().dePago(pago.data.id)
        expect(anulado.ok && anulado.data.anulado).toBe(true)
        expect(bd.facturas.find(f => f.id === 209)).toMatchObject({ no_fiscal: null, recibo_numero: null })
    })

    it('API: reporte de recibos con filtros, sin el permiso 403; ajustes con 409 de versión', async () => {
        const todos = await useRecibos().listar({ desde: '2026-09-01', hasta: '2026-10-31' })
        expect(todos.ok && todos.data.data.map(r => r.numero)).toEqual([3, 2, 1])
        // El resumen es de todo el filtro: lo vigente suma, lo anulado va aparte (decisión 7).
        expect(todos.ok && todos.data.resumen).toEqual({ total_vigente: '400.00', anulados: '200.00', cantidad: 3, cantidad_anulados: 1 })
        const caja = await useRecibos().listar({ motivo: 'cargo_no_facturable' })
        expect(caja.ok && caja.data.data).toEqual([])

        const ajustes = await useAjustesCajas().ver(1)
        expect(ajustes.ok).toBe(true)
        if (!ajustes.ok) {
            return
        }
        const guardado = await useAjustesCajas().guardar(1, ajustes.data.version, { fondo_cobros: '250.00' })
        expect(guardado.ok && guardado.data).toMatchObject({ fondo_cobros: '250.00', version: ajustes.data.version + 1 })
        const tarde = await useAjustesCajas().guardar(1, ajustes.data.version, { fondo_cobros: '300.00' })
        expect(!tarde.ok && tarde.problema.status).toBe(409)

        sesionFixture('fixture-cajero')
        useUsuarioActual().value = meCajero
        const sinPermiso = await useRecibos().listar({})
        expect(!sinPermiso.ok && sinPermiso.problema.status).toBe(403)
    })

    it('API: un cargo que mezcla conceptos es 422 cargo_mixto; solo los que no se facturan nace fuera de la SAT', async () => {
        const mixto = await useCargoUnico().emitir({ cliente_id: 1, empresa_id: 1, lineas: [{ concepto_id: 6, cantidad: '1', precio_unitario: '25.00' }, { concepto_id: 3, cantidad: '1', precio_unitario: '50.00' }] }, nuevaClaveIdempotencia())
        expect(!mixto.ok && codigoProblema(mixto.problema)).toBe('cargo_mixto')
        const solo = await useCargoUnico().emitir({ cliente_id: 1, empresa_id: 1, lineas: [{ concepto_id: 6, cantidad: '1', precio_unitario: '25.00' }] }, nuevaClaveIdempotencia())
        expect(solo.ok && solo.data.factura).toMatchObject({ no_fiscal: 'cargo_no_facturable', iva: '0.00', total: '25.00' })
    })

    it('pantalla: la pestaña Cajas lista la ventanilla sin factura y la configura con la sugerencia y la confirmación', async () => {
        const vista = await montar(PaginaEfectivo, { route: '/caja/efectivo?vista=cajas' })
        await esperar(() => expect(vista.find(`[data-caja="${CAJA_SIN_FACTURA_ID}"]`).exists()).toBe(true))
        expect(vista.get('[data-prueba="vista-cajas"]').text()).toContain('Sin factura')
        expect(vista.get('[data-prueba="resumen-cajas"]').text()).toContain('1 caja chica')

        const mixco = bd.cajas.find(c => c.id === 3)!
        mixco.cajero_id = 2
        mixco.cajero_nombre = 'Carlos Cajero'
        const estado = (vista.vm as unknown as { $: { setupState: { configurarCaja: (caja: Caja) => void } } }).$.setupState
        estado.configurarCaja(mixco)
        await esperar(() => expect(document.querySelector('#form-configurar-caja')).not.toBeNull())
        document.querySelector<HTMLButtonElement>('[data-prueba="caja-factura"] button[value="sin"], [data-prueba="caja-factura"] [value="sin"]')?.click()
        await esperar(() => expect(document.querySelector('[data-prueba="caja-personas"]')).not.toBeNull())
        await esperar(() => expect(document.querySelector('[data-prueba="aviso-fel"]')?.textContent).toContain('tiene la factura electrónica obligatoria'))
        // (g) decisión 3: ArgosNet tiene servicios con «certificar al emitir» (plantilla de empresas).
        expect(mixco.certifica_al_emitir).toBe(true)
        expect(document.querySelector('[data-prueba="aviso-al-emitir"]')?.textContent).toBe('Esta empresa certifica sus facturas al emitirlas, así que esta caja solo cobra cargos que no se facturan.')
        document.querySelector('#form-configurar-caja')?.dispatchEvent(new Event('submit'))
        await esperar(() => expect(document.querySelector('[data-prueba="confirmar-sin-factura"]')).not.toBeNull())
        document.querySelector<HTMLButtonElement>('[data-prueba="confirmar-sin-factura-si"]')?.click()
        await esperar(() => expect(bd.cajas.find(c => c.id === 3)?.fiscal).toBe(false))
    })

    it('pantalla: cobrar en la caja sin factura avisa, apaga lo que no se puede cobrar y entrega el recibo', async () => {
        abrirVentanilla()
        // Juan Carlos Ramírez (cliente 2): septiembre ya tiene un abono en una caja con factura.
        const septiembre = bd.facturas.find(f => f.id === 209)!
        septiembre.pagado = '50.00'
        const base = bd.pagos.find(p => p.estado === 'registrado')!
        bd.pagos.push({ ...structuredClone(base), id: 9901, cliente_id: 2, monto: '50.00', caja_id: 1, aplicaciones: [{ factura_id: 209, monto: '50.00' }], created_at: '2026-10-12T16:00:00.000Z' })
        sesionFixture('fixture-cajero')
        useUsuarioActual().value = meCajero
        await flushPromises()
        const vista = await montar(PaginaCobro, { route: '/cobro?cliente=2', ...sinGlobos })
        await esperar(() => expect(vista.find('[data-factura="209"]').exists()).toBe(true))
        const estado = (vista.vm as unknown as { $: { setupState: { estado: { caja_id: number | null } } } }).$.setupState
        estado.estado.caja_id = CAJA_SIN_FACTURA_ID
        await esperar(() => expect(vista.find('[data-prueba="aviso-caja-sin-factura"]').exists()).toBe(true))
        expect(vista.get('[data-prueba="aviso-caja-sin-factura"]').text()).toContain('Esta caja no da factura.')
        expect(vista.get('[data-factura="209"]').attributes('data-no-cobrable')).toBe('abono_con_factura')
        expect(vista.get('[data-factura="209"]').text()).toContain('No se puede cobrar aquí')
        // (d): fecha y caja del abono, como el tablero.
        expect(vista.get('[data-factura="209"]').text()).toContain('abonó Q 50.00 el 12 oct en Caja Central')
        expect(vista.find('[data-factura="210"]').attributes('data-no-cobrable')).toBeUndefined()
        expect(vista.get('[data-prueba="cobrables-aqui"]').text()).toBe('1 de 2 se pueden cobrar aquí')
        expect(vista.get('[data-prueba="cobrar"]').text()).toContain('y dar recibo')
    })

    it('pantalla: el recibo del pago en ticket y carta, y el anulado con su sello', async () => {
        const vista = await montar(PaginaRecibo, { route: '/recibos/pago/5810' })
        await esperar(() => expect(vista.find('[data-prueba="recibo-no-fiscal"]').exists()).toBe(true))
        expect(vista.get('[data-prueba="recibo-titulo"]').text()).toBe('Cobro registrado · Recibo #2')
        expect(vista.get('[data-prueba="recibo-no-fiscal"]').text()).toContain('RECIBO DE PAGO N.º 2')
        expect(vista.get('[data-prueba="recibo-no-fiscal"]').text()).toContain('NO ES FACTURA')
        // (h): código del cliente y «S-000412 · Fibra 50» bajo cada línea, sin leer cada factura.
        const recibo = bd.recibos.find(r => r.pago_id === 5810)!
        const [linea] = recibo.facturas
        expect(recibo.cliente_codigo).toMatch(/^C-\d{6}$/)
        expect(linea?.servicio_codigo).toMatch(/^S-\d{6}$/)
        expect(vista.get('[data-prueba="recibo-no-fiscal"]').text()).toContain(recibo.cliente_codigo!)
        expect(vista.get('[data-prueba="recibo-no-fiscal"]').text()).toContain(`${linea!.servicio_codigo} · ${linea!.servicio_descripcion}`)

        const anulado = await montar(PaginaRecibo, { route: '/recibos/pago/5611?formato=carta' })
        await esperar(() => expect(anulado.find('[data-prueba="sello-anulado"]').exists()).toBe(true))
        expect(anulado.get('[data-prueba="recibo-no-fiscal"]').attributes('data-formato')).toBe('carta')
        expect(anulado.get('[data-prueba="recibo-no-fiscal"]').text()).toContain('pídala en una caja con factura antes de pagar')
        expect(anulado.get('[data-prueba="recibo-titulo"]').text()).toBe('Recibo #3 · su pago se anuló')
    })

    it('pantalla: «Pagada · Recibo #N» y «Sin factura SAT» en la lista de facturas', async () => {
        const vista = await montar(PaginaFacturas, { route: '/facturas?cliente=7' })
        // PlanFacturaEstados: la columna Cobro dice «Pagada · Recibo #N».
        await esperar(() => expect(vista.findAll('[data-cobro="pagada_recibo"]').length).toBeGreaterThan(0))
        const textos = vista.findAll('[data-cobro="pagada_recibo"]').map(b => b.text())
        expect(textos).toContain('Pagada · Recibo #2')
        expect(vista.findAll('[data-sat="no_fiscal"]').length).toBeGreaterThan(0)
        expect(vista.text()).not.toContain('Por certificar · Recibo')
        expect(vista.find('[data-prueba="nota-recibo"]').exists()).toBe(true)
    })

    it('pantalla: la factura del recibo anulado dice «Vencida · Recibo #3 anulado»', async () => {
        expect(bd.facturas.find(f => f.id === 610)).toMatchObject({ recibo_numero: null, recibo_anulado_numero: 3 })
        const vista = await montar(PaginaFacturas, { route: '/facturas?cliente=5' })
        await esperar(() => expect(vista.findAll('[data-cobro]').some(b => b.text().includes('Recibo #3 anulado'))).toBe(true))
        const textos = vista.findAll('[data-cobro]').map(b => b.text())
        expect(textos.some(t => /^(Pendiente|Vencida)( · \d+ días?)? · Recibo #3 anulado$/.test(t))).toBe(true)
    })

    it('API: las cajas traen su último cierre y si la empresa certifica al emitir; la factura, sus abonos', async () => {
        const cajas = await useCajas().listar()
        expect(cajas.ok).toBe(true)
        if (!cajas.ok) {
            return
        }
        for (const caja of cajas.data) {
            expect(typeof caja.certifica_al_emitir).toBe('boolean')
            expect(caja.ultimo_cierre === null || typeof caja.ultimo_cierre === 'string').toBe(true)
        }
        expect(cajas.data.some(c => typeof c.ultimo_cierre === 'string')).toBe(true)
        const factura = await useFacturas().ver(809)
        expect(factura.ok && factura.data.abonos).toEqual([expect.objectContaining({ pago_id: 5809, caja_id: CAJA_SIN_FACTURA_ID, caja_nombre: 'Ventanilla interna' })])
    })

    it('pantalla: el reporte muestra los recibos, tacha el anulado y suma sin él', async () => {
        const vista = await montar(PaginaReporte, { route: '/reportes/recibos?desde=2026-09-01&hasta=2026-10-31' })
        await esperar(() => expect(vista.find('[data-recibo="3"]').exists()).toBe(true))
        expect(vista.get('[data-prueba="rango-recibos"]').text()).toContain('del #1 al #3, sin saltos')
        expect(vista.get('[data-prueba="suma-recibos"]').text()).toContain('Q 400.00')
        expect(vista.get('[data-prueba="suma-recibos"]').text()).toContain('1 anulado (Q 200.00)')
    })

    it('pantalla: Ajustes › Cajas y efectivo muestra el 409 arriba y carga lo nuevo', async () => {
        useEmpresaActiva().elegir(1)
        await flushPromises()
        const vista = await montar(PaginaAjustes, { route: '/configuracion/cajas' })
        await esperar(() => expect(vista.find('[data-prueba="ajuste-fondo-cobros"]').exists()).toBe(true))
        // Otro guarda antes.
        const actual = await useAjustesCajas().ver(1)
        await useAjustesCajas().guardar(1, actual.ok ? actual.data.version : 0, { custodia_tope: '6000.00' })
        const estado = (vista.vm as unknown as { $: { setupState: { estado: { fondo_cobros: string } } } }).$.setupState
        estado.estado.fondo_cobros = '300.00'
        await flushPromises()
        vista.get('form').trigger('submit')
        await esperar(() => expect(vista.find('[data-prueba="ajustes-cajas-409"]').exists()).toBe(true))
        expect(vista.get('[data-prueba="ajustes-cajas-409"]').text()).toContain('No se guardó nada')
    })

    it('pantalla: conceptos con «¿Se factura?» y el concepto que no se factura', async () => {
        useEmpresaActiva().elegir(1)
        await flushPromises()
        const vista = await montar(PaginaConceptos, { route: '/configuracion/plantillas-conceptos' })
        await esperar(() => expect(vista.find('[data-concepto="6"]').exists()).toBe(true))
        expect(vista.findAll('[data-facturable="no"]')).toHaveLength(1)
        expect(vista.get('[data-prueba="tabla-conceptos"]').text()).toContain('4.3.01 Ingresos sin factura')
        expect(vista.get('[data-prueba="tabla-conceptos"]').text()).toContain('No aplica')
    })
})
