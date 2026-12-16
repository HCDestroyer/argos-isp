import { mountSuspended } from '@nuxt/test-utils/runtime'
import Decimal from 'decimal.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import { CLIENTE_RETENEDOR, CLIENTE_SALDO_A_FAVOR, PROVEEDOR_SIN_COMPRAS } from '~~/fixtures/contaB5b10/datos'
import { HOY_FIXTURES } from '~~/fixtures/facturacion/datos'
import PaginaConstancias from '~/pages/constancias.vue'
import PaginaPagosProveedores from '~/pages/pagos-proveedores.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Contabilidad B5–B10 (diseño aprobado por el PM el 14 dic 2026): composables contra los fixtures
 * (mismos errores que la API de A3) y la lógica de presentación de `utils/contaB5b10.ts`.
 */
describe('contabilidad B5–B10', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
        useEmpresaActiva().elegir(1)
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
        localStorage.clear()
    })

    describe('B5 · anular depósito', () => {
        it('la lista trae solo los vigentes de fábrica; «solo» los anulados e «incluir» todos', async () => {
            const vigentes = await useDepositos().listar('vig')
            const anulados = await useDepositos().listar('anu')
            const todos = await useDepositos().listar('tod')
            expect(vigentes.ok && vigentes.data.data.every(d => !d.anulado)).toBe(true)
            expect(anulados.ok && anulados.data.data.map(d => d.boleta)).toEqual(['55100987'])
            expect(todos.ok && vigentes.ok && anulados.ok && todos.data.data.length).toBe(vigentes.ok && anulados.ok ? vigentes.data.data.length + anulados.data.data.length : -1)
        })

        it('anula con motivo e idempotencia; uno en el banco responde 409 deposito_acreditado', async () => {
            // Un depósito de la custodia en camino al banco (como el que deja «Depositar»).
            bd.depositos.push({ ...structuredClone(bd.depositos.find(d => d.id === 901)!), id: 4, boleta: '88213490', monto: '5200.00', anulado: false, anulado_en: null, motivo_anulacion: null })
            const sinMotivo = await useDepositos().anular(4, 'no', 'k-1')
            expect(!sinMotivo.ok && sinMotivo.problema.status).toBe(422)
            const hecho = await useDepositos().anular(4, 'La boleta se registró dos veces', 'k-2')
            expect(hecho.ok && hecho.data.anulado).toBe(true)
            const repetido = await useDepositos().anular(4, 'La boleta se registró dos veces', 'k-2')
            expect(repetido.ok).toBe(true)
            const enBanco = await useDepositos().anular(902, 'Ya no aplica', 'k-3')
            expect(!enBanco.ok && codigoProblema(enBanco.problema)).toBe('deposito_acreditado')
            expect(!enBanco.ok && problemaAnularDeposito(enBanco.problema).title).toBe('No se anuló: el banco ya lo muestra.')
        })

        it('estado y cifras: en camino, en el banco y anulados del mes', () => {
            const depositos = bd.depositos
            const resumen = resumenDepositos(depositos, HOY_FIXTURES)
            expect(resumen.anulados.cantidad).toBe(1)
            expect(resumen.enBanco.cantidad).toBe(1)
            expect(estadoDepositoCaja(depositos.find(d => d.id === 901)!, HOY_FIXTURES)).toMatchObject({ etiqueta: 'Anulado', color: 'neutral' })
            expect(estadoDepositoCaja(depositos.find(d => d.id === 902)!, HOY_FIXTURES)).toMatchObject({ etiqueta: 'En el banco', color: 'success' })
            expect(estadoDepositoCaja({ ...depositos.find(d => d.id === 1)!, fecha: HOY_FIXTURES }, HOY_FIXTURES)).toMatchObject({ etiqueta: 'En camino al banco', detalle: 'depositado hoy' })
        })
    })

    describe('B5 · devolver saldo a favor', () => {
        it('el saldo a favor descuenta lo ya devuelto y la devolución lo baja a cero', async () => {
            const cuenta = await useClientes().estadoCuenta(CLIENTE_SALDO_A_FAVOR)
            expect(cuenta.ok && cuenta.data.saldo_a_favor).toBe('350.00')
            const datos = { empresa_id: 1, monto: '350.00', metodo: 'transferencia' as const, cuenta_bancaria_id: 2, referencia: 'TRX-77812', motivo: 'Retiró el servicio', fecha: HOY_FIXTURES }
            const mas = await useDevolucionesSaldo().devolver(CLIENTE_SALDO_A_FAVOR, { ...datos, monto: '351.00' }, 'd-1')
            expect(!mas.ok && mas.problema.errors?.[0]?.rule).toBe('devolucion_excede_saldo')
            const repetida = await useDevolucionesSaldo().devolver(CLIENTE_SALDO_A_FAVOR, { ...datos, referencia: 'TRX-61877' }, 'd-2')
            expect(!repetida.ok && codigoProblema(repetida.problema)).toBe('devolucion_duplicada')
            expect(!repetida.ok && repetida.problema.errors?.[0]?.field).toBe('referencia')
            const hecha = await useDevolucionesSaldo().devolver(CLIENTE_SALDO_A_FAVOR, datos, 'd-3')
            expect(hecha.ok && hecha.data.estado).toBe('vigente')
            const despues = await useClientes().estadoCuenta(CLIENTE_SALDO_A_FAVOR)
            expect(despues.ok && despues.data.saldo_a_favor).toBe('0.00')
        })

        it('anular devuelve el saldo; una conciliada responde 409 devolucion_conciliada', async () => {
            const anulada = await useDevolucionesSaldo().anular(1, 'El banco rechazó la transferencia', 'a-1')
            expect(anulada.ok && anulada.data.estado).toBe('anulada')
            const cuenta = await useClientes().estadoCuenta(CLIENTE_SALDO_A_FAVOR)
            expect(cuenta.ok && cuenta.data.saldo_a_favor).toBe('550.00')
            const conciliada = await useDevolucionesSaldo().anular(4, 'No llegó', 'a-2')
            expect(!conciliada.ok && codigoProblema(conciliada.problema)).toBe('devolucion_conciliada')
        })
    })

    describe('B6 · cartera a una fecha', () => {
        it('un día pasado sale del libro con «Sin factura»; hoy sale de las facturas', async () => {
            const hoy = await useReportes().reporte('cartera-vencida', { corte: HOY_FIXTURES, agrupar_cartera: 'cliente' })
            expect(hoy.ok && (hoy.data.filtros as { fuente?: string }).fuente).toBe('facturas')
            const pasado = await useReportes().reporte('cartera-vencida', { corte: finMesPasado(HOY_FIXTURES), agrupar_cartera: 'cliente' })
            expect(pasado.ok && (pasado.data.filtros as { fuente?: string }).fuente).toBe('libro')
            expect(pasado.ok && pasado.data.totales.sin_factura).toBe('180.00')
        })

        it('opciones de «Al día» y su etiqueta', () => {
            expect(opcionesAlDia('2026-12-14').map(o => o.valor)).toEqual(['2026-12-14', '2026-11-30', '2025-12-31'])
            expect(etiquetaAlDia('2026-12-14', '2026-12-14')).toBe('Al día: hoy, 14 dic 2026')
            expect(etiquetaAlDia('2026-11-30', '2026-12-14')).toBe('Al día: 30 nov 2026')
        })
    })

    describe('B7 · subcuentas', () => {
        it('crea con el siguiente número libre; nombre repetido es 409 cuenta_duplicada', async () => {
            const padre = bd.cuentas.find(c => c.codigo === '5.2')!
            expect(siguienteCodigo(bd.cuentas, padre)).toBe('5.2.17')
            const creada = await useLibro().crearCuenta({ padre_id: padre.id, nombre: 'Mantenimiento de torres', categoria_fiscal: 'deducible' }, 'c-1')
            expect(creada.ok && creada.data.codigo).toBe('5.2.17')
            expect(creada.ok && creada.data.categoria_fiscal).toBe('deducible')
            const repetida = await useLibro().crearCuenta({ padre_id: padre.id, nombre: 'Alquiler de torres' }, 'c-2')
            expect(!repetida.ok && codigoProblema(repetida.problema)).toBe('cuenta_duplicada')
            const raiz = await useLibro().crearCuenta({ padre_id: 14, nombre: 'En la raíz' }, 'c-3')
            expect(!raiz.ok && codigoProblema(raiz.problema)).toBe('padre_no_admite_subcuentas')
        })

        it('desactivar con saldo es 409; reactivar con la versión vieja es conflicto', async () => {
            const conSaldo = bd.cuentas.find(c => c.codigo === '5.2.15')!
            const r = await useLibro().desactivarCuenta(conSaldo.id, { version: conSaldo.version }, 'x-1')
            expect(!r.ok && codigoProblema(r.problema)).toBe('cuenta_con_saldo')
            const inactiva = bd.cuentas.find(c => c.codigo === '5.2.16')!
            const vieja = await useLibro().reactivarCuenta(inactiva.id, { version: 1 }, 'x-2')
            expect(!vieja.ok && vieja.problema.status).toBe(409)
            const bien = await useLibro().reactivarCuenta(inactiva.id, { version: inactiva.version }, 'x-3')
            expect(bien.ok && bien.data.activa).toBe(true)
            const balance = await useLibro().comprobacion('2026-01-01', HOY_FIXTURES)
            expect(balance.ok && saldoDelAnio(balance.data, conSaldo.id)?.toFixed(2)).toBe('8915.50')
        })
    })

    describe('B8 · anticipos', () => {
        it('«Caja» no se ofrece; banco o cuenta bancaria sí; aplicar y deshacer mueven el saldo', async () => {
            const caja = await useAnticiposProveedores().registrar({ proveedor_id: 1, monto: '100.00', metodo: 'caja', caja_id: 1 }, 'n-1')
            expect(caja.ok).toBe(false)
            const nuevo = await useAnticiposProveedores().registrar({ proveedor_id: 1, monto: '600.00', metodo: 'cuenta_bancaria', cuenta_bancaria_id: 2 }, 'n-2')
            expect(nuevo.ok && nuevo.data.saldo).toBe('600.00')
            const id = nuevo.ok ? nuevo.data.id : 0
            const aplicado = await useAnticiposProveedores().aplicar(id, { compras: [1] }, 'n-3')
            expect(aplicado.ok && aplicado.data.saldo).toBe('0.00')
            const aplicacion = aplicado.ok ? aplicado.data.aplicaciones[0]! : null
            const anular = await useAnticiposProveedores().anular(id, 'Ya no aplica', 'n-4')
            expect(!anular.ok && codigoProblema(anular.problema)).toBe('anticipo_aplicado')
            const deshecho = await useAnticiposProveedores().anularAplicacion(aplicacion!.id, 'Compra equivocada', 'n-5')
            expect(deshecho.ok && deshecho.data.saldo).toBe('600.00')
        })

        it('un proveedor sin compras responde 422 proveedor_sin_compras', async () => {
            const anticipo = bd.anticiposProveedores.find(a => a.proveedor_id === PROVEEDOR_SIN_COMPRAS)!
            const r = await useAnticiposProveedores().aplicar(anticipo.id, {}, 's-1')
            expect(!r.ok && codigoProblema(r.problema)).toBe('proveedor_sin_compras')
        })

        it('la pestaña Anticipos lista con su vista rápida', async () => {
            const vista = await mountSuspended(PaginaPagosProveedores, { route: '/pagos-proveedores?pestana=anticipos' })
            await esperar(() => expect(vista.find('[data-prueba="anticipos-filas"]').exists()).toBe(true))
            expect(vista.text()).toContain('Ciclo Sport')
            await esperar(() => expect(vista.find('[data-prueba="anticipo-vista-rapida"]').exists()).toBe(true))
        })
    })

    describe('B10 · constancias por recibir y cobrar', () => {
        it('ámbar desde los 30 días y marcar recibida con número repetido es 409', async () => {
            const lista = await useConstanciasPorRecibir().listar({ estado: 'por_recibir' })
            const atrasadas = lista.ok ? lista.data.data.filter(constanciaAtrasada) : []
            expect(atrasadas).toHaveLength(2)
            const repetida = await useConstanciasPorRecibir().recibir(3, { numero: 'CR-2026-003318' }, 'r-1')
            expect(!repetida.ok && codigoProblema(repetida.problema)).toBe('constancia_duplicada')
            const bien = await useConstanciasPorRecibir().recibir(3, { numero: 'CR-2026-004512', fecha: HOY_FIXTURES }, 'r-2')
            expect(bien.ok && bien.data.estado).toBe('recibida')
        })

        it('cobrar sin la constancia deja la retención por recibir y la factura pagada completa', async () => {
            const retenciones = await usePerfilFiscal().retenciones(CLIENTE_RETENEDOR, '450.00')
            expect(retenciones.ok && retenciones.data.a_recibir).toBe('430.71')
            const factura = bd.facturas.find(f => f.cliente_id === CLIENTE_RETENEDOR && f.estado !== 'pagada')
            expect(factura).toBeDefined()
            const total = factura ? new Decimal(factura.total).minus(factura.pagado) : new Decimal(0)
            const r = await usePerfilFiscal().retenciones(CLIENTE_RETENEDOR, total.toFixed(2))
            const esperada = r.ok ? r.data : null
            const antes = bd.constanciasPorRecibir.length
            const pago = await usePagos().registrar({
                cliente_id: CLIENTE_RETENEDOR,
                metodo: 'caja',
                monto: esperada!.a_recibir,
                facturas: [factura!.id],
                retenciones_por_recibir: esperada!.retenciones.map(x => ({ codigo: x.codigo, monto: x.monto })),
            }, 'p-1')
            expect(pago.ok).toBe(true)
            expect(bd.constanciasPorRecibir).toHaveLength(antes + 1)
            expect(bd.facturas.find(f => f.id === factura!.id)?.estado).toBe('pagada')
        })

        it('la pestaña «Por recibir» muestra el error con «Reintentar» y sin cifras', async () => {
            simularFalla('GET /api/v1/constancias/por-recibir', 503)
            const vista = await mountSuspended(PaginaConstancias, { route: '/constancias?pestana=por-recibir' })
            await esperar(() => expect(vista.text()).toContain('No se pudieron leer las constancias por recibir.'))
            expect(vista.text()).toContain('Reintentar')
            expect(vista.find('[data-prueba="constancias-kpis"]').exists()).toBe(false)
        })
    })

    describe('datos de A3 en pantalla (16 dic)', () => {
        it('depósito: el turno con el nombre del cajero, quién lo anuló y «Diferencia por aprobar»', () => {
            const anulado = bd.depositos.find(d => d.id === 901)!
            expect(estadoDepositoCaja(anulado, HOY_FIXTURES).detalle).toContain('Ana Administradora')
            const deTurno = { ...structuredClone(anulado), id: 5, origen: 'turno' as const, turno_id: 40, caja_nombre: 'Caja Central', turno_cajero_id: 2, turno_cajero_nombre: 'Karla Ruiz', anulado: false, anulado_en: null }
            expect(origenDeposito(deTurno).titulo).toBe('Turno de Karla Ruiz')
            expect(origenDeposito({ ...deTurno, turno_cajero_nombre: null }).titulo).toBe('Turno #40')
            expect(coincideDeposito(deTurno, 'karla')).toBe(true)
            const enAprobacion = { ...deTurno, estado: 'en_transito' as const, diferencia_pendiente_id: 3 }
            expect(estadoDepositoCaja(enAprobacion, HOY_FIXTURES)).toMatchObject({ etiqueta: 'Diferencia por aprobar', color: 'warning' })
            expect(estadoDepositoCaja({ ...enAprobacion, diferencia_pendiente_id: null }, HOY_FIXTURES).etiqueta).toBe('En camino al banco')
        })

        it('anular un depósito con una diferencia por aprobar responde 409 deposito_en_aprobacion', async () => {
            bd.depositos.push({ ...structuredClone(bd.depositos.find(d => d.id === 901)!), id: 6, boleta: '77120045', anulado: false, anulado_en: null, motivo_anulacion: null, diferencia_pendiente_id: 3 })
            const r = await useDepositos().anular(6, 'La boleta se registró dos veces', 'k-dif')
            expect(!r.ok && codigoProblema(r.problema)).toBe('deposito_en_aprobacion')
            expect(!r.ok && problemaAnularDeposito(r.problema).title).toBe('No se anuló: una diferencia por aprobar lo usa.')
        })

        it('al anular queda quién lo anuló y el asiento de reverso', async () => {
            bd.depositos.push({ ...structuredClone(bd.depositos.find(d => d.id === 901)!), id: 7, boleta: '88213499', anulado: false, anulado_en: null, motivo_anulacion: null, anulado_por: null, anulado_por_nombre: null, asiento_reverso_id: null })
            const r = await useDepositos().anular(7, 'La boleta se registró dos veces', 'k-anu')
            expect(r.ok && [r.data.anulado_por_nombre, r.data.asiento_reverso_id !== null]).toEqual([meAdmin.nombre, true])
        })

        it('devolución: quién la registró por nombre, el código del cliente y el motivo en la ficha', () => {
            const vigente = bd.devolucionesSaldo.find(d => d.id === 1)!
            expect(vigente.cliente_codigo).toBe('C-000015')
            expect(detalleDevolucion(vigente, false)).toBe('Ana Administradora')
            expect(detalleDevolucion(vigente, true)).toBe('Ana Administradora · «Pidió la devolución al retirar el servicio»')
            expect(quienRegistro({ registrado_por: 8, registrado_por_nombre: null })).toBe('usuario #8')
            expect(quienRegistro({ registrado_por: null, registrado_por_nombre: null })).toBeNull()
            const anulada = bd.devolucionesSaldo.find(d => d.id === 2)!
            expect(detalleDevolucion(anulada, false)).toBe(estadoDevolucion(anulada).detalle)
        })

        it('subcuenta: uso para confirmar «Desactivar» y retención con su tasa', () => {
            expect(textoMovimientosCuenta(14, '2026-06-30')).toBe('14 · el último el 30 jun')
            expect(textoMovimientosCuenta(0, null)).toBe('Ninguno')
            expect(bd.cuentas.find(c => c.id === 906)).toMatchObject({ movimientos: 14, ultimo_movimiento: '2026-06-30' })
            expect(etiquetaRetencion({ impuesto: 'iva', tasa: '15.00' })).toBe('Retención de IVA (15 % del IVA)')
            expect(etiquetaRetencion({ impuesto: 'isr', tasa: '5.00' })).toBe('Retención de ISR (5 % de lo facturado sin IVA)')
            expect(etiquetaRetencion({ impuesto: 'iva', tasa: null })).toBe('Retención de IVA')
        })

        it('el diario filtra por los orígenes de devolución y anticipo', async () => {
            const r = await useLibro().diario({ desde: '2026-01-01', hasta: HOY_FIXTURES, origen_tipo: 'devolucion_saldo' })
            expect(r.ok).toBe(true)
        })
    })
})
