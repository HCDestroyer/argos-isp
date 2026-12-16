/**
 * Sugerencias del extracto y «pareja con retención» (B3 y B10, A3), como
 * `ledger/sugerencias_conciliacion.ts` y `ledger/actions/conciliar_con_retencion.ts`:
 *
 * - `segura`: un solo candidato del libro, depósito o traslado con el mismo monto y la misma
 *   referencia; `para_decidir`: mismo monto sin confirmar.
 * - `con_retencion`: sin pareja en Argos, un abono igual a `pendiente − retención de IVA − retención
 *   de ISR` de una factura de un cliente que retiene (perfil fiscal B4; IVA desde `ret_iva_minimo`).
 * - `regla`: la reconoce una regla activa; `sin_pareja`: lo demás.
 *
 * Aceptar la pareja registra el pago (método depósito a la cuenta del extracto) con las retenciones
 * «por recibir», deja la factura pagada completa y concilia la línea. 422
 * `sin_pareja_con_retencion` si ya no cuadra; 409 `linea_conciliada`.
 */
import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import type { LineaGuardada, MovimientoBancoFixture } from '../cobros/datos'
import { conflicto, invalido, regla422, siguienteMovimientoBanco } from '../cobros/rutas'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, idDe, noEncontrado, registrarAccion, usuariosPorToken } from '../comun'
import { nuevaConciliacion, sinConciliar, vigentes } from './rutas'
import { RET_IVA_ESP_TASA, RET_IVA_MINIMO, perfilesFiscales } from './datosRetencion'

type Sugerencias = Schema<'SugerenciasExtracto'>
type SugerenciaLinea = Sugerencias['lineas'][number]
type Pareja = SugerenciaLinea['con_retencion'][number]
type Candidato = SugerenciaLinea['candidatos'][number]

function pendienteDe(factura: Schema<'Factura'>): Decimal {
    return new Decimal(factura.total).minus(factura.pagado).minus(factura.acreditado ?? '0')
}

/** Qué se facturó, como la API: el concepto de la primera línea y «y N más» (las de `GET /facturas/:id`). */
function descripcionFactura(factura: Schema<'Factura'>): string {
    const cargo = factura.cargo_unico ? bd.lineasCargoUnico[factura.id] : undefined
    if (cargo?.length) {
        return cargo.length > 1 ? `${cargo[0]!.concepto} y ${cargo.length - 1} más` : cargo[0]!.concepto
    }
    if (factura.tipo === 'mora') {
        return `Recargo por mora de la factura ${factura.factura_origen_id ?? ''}`.trim()
    }
    const servicio = bd.servicios.find(s => s.id === factura.servicio_id)
    const plan = bd.planes.find(p => p.id === servicio?.plan_id)
    return `Internet ${plan?.nombre ?? 'residencial'} · periodo ${factura.periodo.slice(0, 7)}`
}

/** Fecha contable (Guatemala) de la emisión. */
function emitidaDe(factura: Schema<'Factura'>): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date(factura.emitida_en))
}

/** Retenciones esperadas de una factura según el perfil fiscal del cliente (solo IVA en la semilla). */
function parejaDe(factura: Schema<'Factura'>): Pareja | null {
    const perfil = perfilesFiscales[factura.cliente_id]
    if (!perfil || perfil.tipo_impuesto !== 'agente_retenedor_iva') {
        return null
    }
    const iva = new Decimal(factura.iva)
    if (!iva.gt(0) || new Decimal(factura.total).lt(RET_IVA_MINIMO)) {
        return null
    }
    const retencionIva = iva.times(RET_IVA_ESP_TASA).div(100).toDecimalPlaces(2)
    const pendiente = pendienteDe(factura)
    return {
        factura_id: factura.id,
        cliente_id: factura.cliente_id,
        cliente_nombre: bd.clientes.find(c => c.id === factura.cliente_id)?.nombre ?? null,
        fel_serie: factura.fel_serie,
        fel_numero: factura.fel_numero,
        emitida: emitidaDe(factura),
        descripcion: descripcionFactura(factura),
        vence_en: factura.vence_en,
        total: new Decimal(factura.total).toFixed(2),
        pendiente: pendiente.toFixed(2),
        retencion_iva: retencionIva.toFixed(2),
        retencion_isr: '0.00',
        a_recibir: pendiente.minus(retencionIva).toFixed(2),
        retenciones: [{ impuesto: 'iva', codigo: 'RET_IVA_ESP', base: iva.toFixed(2), tasa: new Decimal(RET_IVA_ESP_TASA).toFixed(2), monto: retencionIva.toFixed(2) }],
    }
}

function parejasConRetencion(linea: LineaGuardada): Pareja[] {
    if (!new Decimal(linea.monto).gt(0)) {
        return []
    }
    return bd.facturas
        .filter(f => f.empresa_id === linea.empresa_id && ['emitida', 'vencida', 'parcial'].includes(f.estado) && pendienteDe(f).gt(0))
        .map(parejaDe)
        .filter((p): p is Pareja => p !== null && new Decimal(p.a_recibir).equals(linea.monto))
        .slice(0, 5)
}

function candidatosDe(linea: LineaGuardada): Candidato[] {
    const movimientos = sinConciliar(linea.cuenta_id).map((m): Candidato => ({ tipo: 'movimiento', id: m.movimiento_id, origen_tipo: m.origen_tipo, origen_id: m.origen_id, fecha: m.fecha, descripcion: m.descripcion, referencia: null, monto: m.monto, diferencia: new Decimal(linea.monto).minus(m.monto).toFixed(2), referencia_coincide: Boolean(linea.referencia && m.descripcion.includes(linea.referencia)) }))
    const depositos = bd.depositos.filter(d => d.cuenta_id === linea.cuenta_id && d.estado === 'en_transito').map((d): Candidato => ({ tipo: 'deposito', id: d.id, origen_tipo: 'deposito', origen_id: d.id, fecha: d.fecha, descripcion: `Depósito #${d.id} · boleta ${d.boleta}`, referencia: d.boleta, monto: d.monto, diferencia: new Decimal(linea.monto).minus(d.monto).toFixed(2), referencia_coincide: d.boleta === linea.referencia }))
    return [...movimientos, ...depositos].filter(c => new Decimal(c.diferencia).isZero())
}

function sugerencia(linea: LineaGuardada): SugerenciaLinea {
    const candidatos = candidatosDe(linea)
    const regla = bd.reglasConciliacion.find(r => r.activa && (r.cuenta_id === null || r.cuenta_id === linea.cuenta_id) && r.tipo_condicion === 'contiene' && linea.descripcion.toLowerCase().includes(r.patron.toLowerCase()))
    const parejas = candidatos.length ? [] : parejasConRetencion(linea)
    let nivel: SugerenciaLinea['nivel'] = 'sin_pareja'
    if (candidatos.length === 1 && candidatos[0]?.referencia_coincide) {
        nivel = 'segura'
    }
    else if (candidatos.length) {
        nivel = 'para_decidir'
    }
    else if (parejas.length) {
        nivel = 'con_retencion'
    }
    else if (regla) {
        nivel = 'regla'
    }
    return {
        linea_id: linea.id,
        fecha: linea.fecha,
        descripcion: linea.descripcion,
        referencia: linea.referencia,
        monto: linea.monto,
        nivel,
        candidatos,
        regla_id: nivel === 'regla' ? (regla?.id ?? null) : null,
        motivos: [],
        por_identificar: null,
        diferencia_pendiente_id: null,
        con_retencion: parejas,
    }
}

function sugerencias(solicitud: SolicitudFixture): RespuestaFixture {
    const extracto = bd.extractos.find(e => e.id === idDe(solicitud))
    if (!extracto) {
        return noEncontrado('el extracto')
    }
    const lineas = bd.lineasExtracto.filter(l => l.extracto_id === extracto.id).sort((a, b) => a.orden - b.orden)
    const abiertas = lineas.filter(l => !vigentes().some(c => c.linea_id === l.id)).map(sugerencia)
    const contar = (nivel: SugerenciaLinea['nivel']) => abiertas.filter(s => s.nivel === nivel).length
    const cuerpo: Sugerencias = {
        extracto_id: extracto.id,
        empresa_id: extracto.empresa_id,
        cuenta_id: extracto.cuenta_id,
        lineas: abiertas,
        resumen: {
            segura: contar('segura'),
            para_decidir: contar('para_decidir'),
            con_diferencia: contar('con_diferencia'),
            con_retencion: contar('con_retencion'),
            regla: contar('regla'),
            sin_pareja: contar('sin_pareja'),
            por_identificar: contar('por_identificar'),
            esperando_aprobacion: contar('esperando_aprobacion'),
            conciliadas: lineas.length - abiertas.length,
            en_extracto: lineas.length,
        },
        tope: { tope_linea: '10.00', tope_dia: '50.00', usado_hoy: '0.00', disponible_hoy: '50.00' },
    }
    return { status: 200, cuerpo }
}

function conciliarConRetencion(solicitud: SolicitudFixture): RespuestaFixture {
    const linea = bd.lineasExtracto.find(l => l.id === idDe(solicitud))
    if (!linea) {
        return noEncontrado('la línea del extracto')
    }
    if (vigentes().some(c => c.linea_id === linea.id)) {
        return conflicto('linea_conciliada', 'Línea conciliada', `La línea ${linea.id} ya está conciliada`)
    }
    const cuerpo = cuerpoObjeto(solicitud)
    if (typeof cuerpo.factura_id !== 'number') {
        return invalido([{ field: 'factura_id', message: 'El campo factura_id es obligatorio', rule: 'required' }])
    }
    const factura = bd.facturas.find(f => f.id === cuerpo.factura_id)
    const pareja = factura ? parejaDe(factura) : null
    if (!factura || !pareja || !pendienteDe(factura).gt(0) || !new Decimal(pareja.a_recibir).equals(linea.monto)) {
        return regla422('sin_pareja_con_retencion', 'Sin pareja con retención', `La línea de Q${new Decimal(linea.monto).toFixed(2)} no es lo que debe llegar de la factura ${String(cuerpo.factura_id)}`)
    }
    const cuentaBancaria = bd.cuentasBancarias.find(c => c.cuenta_id === linea.cuenta_id)
    if (!cuentaBancaria) {
        return regla422('cuenta_sin_cuenta_bancaria', 'Cuenta sin cuenta bancaria', `La cuenta del extracto no tiene una cuenta bancaria propia`)
    }
    const momento = ahora()
    const pagoId = siguienteId(bd.pagos)
    const porRecibir = pareja.retenciones.map((r, indice) => ({ id: pagoId * 10 + indice, impuesto: r.impuesto, impuesto_codigo: r.codigo, monto: r.monto }))
    const plantilla = bd.pagos[0]
    if (!plantilla) {
        return noEncontrado('un pago de referencia')
    }
    const pago: Schema<'Pago'> = {
        ...structuredClone(plantilla),
        id: pagoId,
        empresa_id: linea.empresa_id,
        cobro_id: null,
        cliente_id: factura.cliente_id,
        cliente_nombre: pareja.cliente_nombre ?? '',
        metodo: 'deposito',
        monto: pareja.a_recibir,
        comision: '0.00',
        retenido: new Decimal(pareja.retencion_iva).plus(pareja.retencion_isr).toFixed(2),
        constancias: [],
        por_recibir: porRecibir,
        referencia: linea.referencia,
        caja_id: null,
        pasarela: null,
        estado: 'registrado',
        nota: `Conciliación con retención · línea ${linea.orden} del extracto ${linea.extracto_id}`,
        registrado_por: solicitud.token ? usuariosPorToken[solicitud.token]?.id ?? null : null,
        aplicaciones: [{ factura_id: factura.id, monto: pareja.pendiente }],
        anulado_en: null,
        motivo_anulacion: null,
        cuenta_bancaria_id: cuentaBancaria.id,
        cuenta_bancaria_nombre: `${cuentaBancaria.banco_nombre} · ${cuentaBancaria.alias}`,
        historico: false,
        origen: null,
        id_externo: null,
        version: 1,
        created_at: momento,
        updated_at: momento,
    }
    bd.pagos.push(pago)
    Object.assign(factura, { pagado: new Decimal(factura.pagado).plus(pareja.pendiente).toFixed(2), estado: 'pagada', updated_at: momento })
    const movimiento: MovimientoBancoFixture = { movimiento_id: siguienteMovimientoBanco(), asiento_id: siguienteId(bd.asientos), origen_tipo: 'pago', origen_id: pago.id, fecha: linea.fecha, descripcion: `Pago ${pago.id} · depósito · ref. ${linea.referencia ?? '—'} · factura ${factura.id} con retención por recibir`, monto: linea.monto, cuenta_id: linea.cuenta_id, empresa_id: linea.empresa_id }
    bd.movimientosBanco.push(movimiento)
    const conciliacion = nuevaConciliacion(linea, [movimiento], null, solicitud)
    registrarAccion(solicitud, 'bancos.conciliar_con_retencion', { tipo: 'conciliacion', id: conciliacion.id }, cuerpo)
    const cuerpoRespuesta: Schema<'ResultadoConciliarConRetencion'> = { conciliacion, pago_id: pago.id, pareja, por_recibir: porRecibir.map(p => p.id) }
    return { status: 201, cuerpo: cuerpoRespuesta }
}

export const rutasRetencionesConciliacion: RutasFixture = {
    'GET /api/v1/bancos/extractos/:id/sugerencias': conPermiso('bancos.ver', sugerencias),
    'POST /api/v1/bancos/extractos/lineas/:id/conciliar-con-retencion': conPermiso('bancos.conciliar_con_retencion', conIdempotencia(conciliarConRetencion)),
}
