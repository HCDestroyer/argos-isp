import type { Problem, Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'
import { asientoReverso } from '../libro/datos'
import { anularConFel } from '../fel/rutas'
import { aplicarNotaCredito } from './aplicarNotaCredito'
import { HOY_FIXTURES, dinero, estadoFactura } from './datos'

/**
 * Tableros «Factura, servicio y empresa» (PM, 30 nov 2026) sobre la API de A3 (PR #369), como la
 * API: `acciones[]` de la factura (`factura_acciones.ts`), anular con lo que pasa con los pagos y
 * su simulación (`anular_factura.ts`), desaplicar y reasignar pagos (`reasignaciones.ts`), PDF y
 * envío (`enviar_factura.ts`), la lista con `pestana`, `sat` y conteos (`facturas_filtros.ts`) y
 * la configuración de la empresa (`configuracion_empresa.ts`).
 */
type Factura = Schema<'Factura'>
type Pago = Schema<'Pago'>
type AccionFactura = Schema<'AccionFactura'>
type ResumenAnulacion = Schema<'FacturaAnulada'>['anulacion']
type Modo = ResumenAnulacion['pagos'][number]['modo']

const PENDIENTES: readonly Factura['estado'][] = ['emitida', 'parcial', 'vencida']
const DTE_EN_CURSO = ['pendiente', 'enviando', 'error_temporal', 'contingencia']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fechaCorta(iso: string): string {
    const [a, m, d] = iso.split('-')
    return `${Number(d)} ${MESES[Number(m) - 1]} ${a}`
}

/** Último día del mes siguiente a la emisión (`finPlazoAnulacion`). */
function finMesSiguiente(fecha: string): string {
    const d = new Date(`${fecha.slice(0, 7)}-01T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() + 2)
    d.setUTCDate(0)
    return d.toISOString().slice(0, 10)
}

function sumarMeses(fecha: string, meses: number): string {
    const d = new Date(`${fecha.slice(0, 10)}T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() + meses)
    return d.toISOString().slice(0, 10)
}

function conflicto(codigo: string, titulo: string, detalle: string): RespuestaFixture {
    return problemaTipado(409, codigo, titulo, detalle)
}
function regla(codigo: string, titulo: string, detalle: string): RespuestaFixture {
    return problemaTipado(422, codigo, titulo, detalle)
}

function permisosDe(solicitud: SolicitudFixture): ReadonlySet<string> {
    return new Set(solicitud.token ? (usuariosPorToken[solicitud.token]?.permisos ?? []) : [])
}

/** Plazos de la SAT (`plazos_sat.ts`): solo con DTE certificado o en anulación. */
export function plazosSat(factura: Factura): { anulable_hasta: string | null, nota_hasta: string | null } {
    if (!['certificado', 'anulacion_pendiente'].includes(factura.fel_estado ?? '')) {
        return { anulable_hasta: null, nota_hasta: null }
    }
    const dte = factura.dte_id ? bd.fel.dte.find(d => d.id === factura.dte_id) : undefined
    const certificado = (dte?.certificado_en ?? factura.emitida_en).slice(0, 10)
    return { anulable_hasta: finMesSiguiente(factura.emitida_en.slice(0, 10)), nota_hasta: sumarMeses(certificado, 2) }
}

export function documentoDe(factura: Factura): NonNullable<Schema<'FacturaDetalle'>['documento']> {
    if (['certificado', 'anulacion_pendiente', 'anulado'].includes(factura.fel_estado ?? '')) {
        return 'factura_sat'
    }
    if (factura.no_fiscal && factura.recibo_numero) {
        return 'recibo'
    }
    if (factura.fel_modo === 'desactivada' || factura.no_fiscal) {
        return 'factura'
    }
    return 'aviso_cobro'
}

function aplicadoVigente(facturaId: number): Decimal {
    return bd.pagos.filter(p => p.estado === 'registrado')
        .flatMap(p => p.aplicaciones.filter(a => a.factura_id === facturaId))
        .reduce((s, a) => s.plus(a.monto), new Decimal(0))
}

/** `accionesDeFactura` de A3: lo que el rol no permite no sale. */
export function accionesDeFactura(factura: Factura, permisos: ReadonlySet<string>): Pick<Schema<'FacturaDetalle'>, 'acciones' | 'anulable_hasta' | 'nota_hasta' | 'documento'> {
    const plazos = plazosSat(factura)
    const hoy = HOY_FIXTURES
    const saldo = new Decimal(factura.total).minus(factura.pagado)
    const cobrado = aplicadoVigente(factura.id)
    const anulada = factura.estado === 'anulada'
    const castigada = factura.estado === 'castigada'
    const enAnulacion = factura.fel_estado === 'anulacion_pendiente'
    const rechazada = factura.fel_estado === 'rechazado' && !anulada
    const certificada = factura.fel_estado === 'certificado'
    const enCurso = factura.fel_estado !== null && DTE_EN_CURSO.includes(factura.fel_estado)
    const documento = documentoDe(factura)
    const conNotas = new Decimal(factura.acreditado ?? '0').gt(0)
    const no = (codigo: string, texto: string) => ({ permitida: false, motivo: { codigo, texto }, detalle: null })
    const si = (detalle: string | null = null) => ({ permitida: true, motivo: null, detalle })
    const comunes = () => {
        if (anulada) {
            return no('factura_anulada', 'Ya está anulada')
        }
        if (castigada) {
            return no('factura_castigada', 'Pasó a incobrable (castigada)')
        }
        return enAnulacion ? no('anulacion_en_proceso', 'Se pidió anularla en la SAT; falta la confirmación') : null
    }
    const reglas: Record<AccionFactura['accion'], () => Pick<AccionFactura, 'permitida' | 'motivo' | 'detalle'>> = {
        cobrar: () => comunes() ?? (factura.estado === 'por_certificar'
            ? no('por_certificar', 'Se está certificando; se cobra después')
            : factura.estado === 'acreditada'
                ? no('acreditada', 'Una nota de crédito la cubrió')
                : (!PENDIENTES.includes(factura.estado) || saldo.lte(0)) ? no('pagada', 'Ya está pagada') : si(`Tiene saldo de Q ${saldo.toFixed(2)}`)),
        imprimir: () => si(anulada ? 'Con el sello «Anulada»' : documento === 'factura_sat' ? 'PDF de la SAT' : documento === 'recibo' ? `Recibo de pago #${factura.recibo_numero}` : documento === 'aviso_cobro' ? 'Aviso de cobro (aún no hay PDF de la SAT)' : null),
        enviar: () => comunes() ?? (rechazada
            ? no('rechazada_sat', 'Hasta que se certifique')
            : (enCurso || factura.estado === 'por_certificar')
                    ? no('certificando', 'Se está certificando')
                    : si(documento === 'factura_sat' ? 'La factura certificada (PDF de la SAT)' : documento === 'recibo' ? `El Recibo de pago #${factura.recibo_numero}` : documento === 'aviso_cobro' ? 'El aviso de cobro' : 'La factura')),
        reintentar_sat: () => {
            if (anulada) {
                return no('factura_anulada', 'Ya está anulada')
            }
            if (rechazada) {
                return si('Sale otra vez con el NIT de la ficha')
            }
            if (factura.no_fiscal) {
                return no('no_fiscal', 'No va a la SAT')
            }
            if (certificada || enAnulacion || factura.fel_estado === 'anulado') {
                return no('ya_certificada', 'Ya está certificada')
            }
            return factura.fel_modo === 'desactivada' ? no('fel_desactivada', 'La empresa no usa factura electrónica') : no('no_rechazada', 'La SAT no la ha rechazado')
        },
        certificar: () => {
            if (anulada) {
                return no('factura_anulada', 'Ya está anulada')
            }
            if (factura.fel_accion === 'certificar_opcional') {
                return si('Factura electrónica opcional')
            }
            if (factura.no_fiscal) {
                return no('no_fiscal', 'No va a la SAT')
            }
            if (factura.fel_modo === 'desactivada') {
                return no('fel_desactivada', 'La empresa no usa factura electrónica')
            }
            if (certificada || enAnulacion) {
                return no('ya_certificada', 'Ya está certificada')
            }
            if (rechazada) {
                return no('rechazada_sat', 'La SAT la rechazó: corrige y reintenta')
            }
            return factura.fel_accion === 'al_cobrar' ? no('al_cobrar', 'Se certifica al cobrarla') : no('certificando', 'Se está certificando')
        },
        nota_credito: () => comunes() ?? (factura.no_fiscal
            ? no('no_fiscal', 'No hay factura en la SAT')
            : rechazada
                ? no('rechazada_sat', 'No hay factura certificada: corrige y reintenta')
                : (enCurso || factura.estado === 'por_certificar')
                        ? no('certificando', 'Se está certificando')
                        : (!PENDIENTES.includes(factura.estado) || saldo.lte(0))
                                ? no('sin_saldo', 'No le queda saldo: anula y deja el dinero a favor')
                                : (certificada && plazos.nota_hasta && hoy > plazos.nota_hasta)
                                        ? no('fuera_de_ventana', `Pasó la ventana de notas (${fechaCorta(plazos.nota_hasta)})`)
                                        : si(plazos.nota_hasta ? `Hasta el ${fechaCorta(plazos.nota_hasta)}` : 'Rebaja parte o todo el saldo')),
        sustituir: () => comunes() ?? ((factura.tipo ?? 'servicio') !== 'servicio'
            ? no('es_mora', 'Un recargo se anula con su factura')
            : factura.sustituida_por
                ? no('ya_sustituida', `Ya la sustituyó la factura ${factura.sustituida_por}`)
                : cobrado.gt(0)
                    ? no('tiene_pagos', 'Tiene un pago: usa «Anular factura»')
                    : (enCurso || factura.estado === 'por_certificar')
                            ? no('certificando', 'Se está certificando')
                            : si('Cuando solo está mal el NIT o el nombre')),
        anular: () => {
            const comun = comunes()
            if (comun) {
                return comun
            }
            if (conNotas) {
                return no('factura_con_notas_credito', 'Tiene notas de crédito: acredita el resto con otra nota')
            }
            if (factura.fel_estado === 'enviando') {
                return no('certificando', 'Se está certificando')
            }
            if (certificada && plazos.anulable_hasta && hoy > plazos.anulable_hasta) {
                if (!plazos.nota_hasta || hoy > plazos.nota_hasta) {
                    return no('fuera_de_ventana', 'Ya no se puede anular ni acreditar: pásalo a contabilidad')
                }
                return si(`Con nota de crédito: el plazo de la SAT venció el ${fechaCorta(plazos.anulable_hasta)}`)
            }
            if (certificada && plazos.anulable_hasta) {
                return si(`En la SAT hasta el ${fechaCorta(plazos.anulable_hasta)}`)
            }
            if (cobrado.gt(0)) {
                return si('Decide en el mismo paso qué pasa con el pago')
            }
            return si(factura.fel_estado === 'rechazado' || !factura.fel_estado ? 'Sin plazo: no está en la SAT' : null)
        },
        descargar_xml: () => (certificada || enAnulacion || factura.fel_estado === 'anulado' ? si(null) : no('sin_xml', 'Aún no hay XML de la SAT')),
        historial: () => si(null),
    }
    const PERMISO: Record<AccionFactura['accion'], string> = {
        cobrar: 'pagos.registrar', imprimir: 'facturas.ver', enviar: 'facturas.enviar', reintentar_sat: 'fel.certificar', certificar: 'fel.certificar',
        nota_credito: 'facturas.nota_credito', sustituir: 'facturas.sustituir', anular: 'facturas.anular', descargar_xml: 'fel.ver', historial: 'facturas.ver',
    }
    const GRUPO: Record<AccionFactura['accion'], AccionFactura['grupo']> = {
        cobrar: 'principal', imprimir: 'principal', enviar: 'principal', reintentar_sat: 'principal', certificar: 'principal',
        nota_credito: 'corregir', sustituir: 'corregir', anular: 'cuidado', descargar_xml: 'documento', historial: 'documento',
    }
    const extraAnular = certificada && plazos.anulable_hasta ? (hoy > plazos.anulable_hasta ? 'facturas.nota_credito' : 'fel.anular') : null
    const acciones: AccionFactura[] = (Object.keys(PERMISO) as AccionFactura['accion'][])
        .filter(accion => permisos.has(PERMISO[accion]) && (accion !== 'anular' || !extraAnular || permisos.has(extraAnular)))
        .map(accion => ({ accion, grupo: GRUPO[accion], permiso: PERMISO[accion], ...reglas[accion]() }))
    return { acciones, ...plazos, documento }
}

/* --- Lista: pestañas, filtro SAT y conteos (`facturas_filtros.ts`). --- */

const PESTANAS: Record<NonNullable<Schema<'PaginaFacturas'>['conteos']> extends infer C ? keyof NonNullable<C> : never, (f: Factura) => boolean> = {
    todas: () => true,
    pendientes: f => f.estado === 'emitida' || f.estado === 'parcial',
    vencidas: f => f.estado === 'vencida',
    pagadas: f => f.estado === 'pagada' || f.estado === 'acreditada',
    sat_por_resolver: f => f.estado !== 'anulada' && (f.fel_estado === 'rechazado' || f.fel_estado === 'contingencia' || f.fel_estado === 'error_temporal'),
    anuladas: f => f.estado === 'anulada',
}

const FILTROS_SAT: Record<string, (f: Factura) => boolean> = {
    por_resolver: PESTANAS.sat_por_resolver,
    certificada: f => f.fel_estado === 'certificado',
    en_proceso: f => ['pendiente', 'enviando', 'error_temporal', 'contingencia'].includes(f.fel_estado ?? ''),
    anulacion_en_proceso: f => f.fel_estado === 'anulacion_pendiente',
    anulada_sat: f => f.fel_estado === 'anulado',
    al_cobrar: f => f.fel_accion === 'al_cobrar' && !f.fel_estado,
    no_fiscal: f => f.no_fiscal != null,
    sin_fel: f => f.fel_modo === 'desactivada' && !f.fel_estado,
}

/** Filtra por `pestana` y `sat`; responde `null` si alguno es inválido. */
export function filtrarPestanaSat(filas: Factura[], solicitud: SolicitudFixture): { filas: Factura[], conteos: NonNullable<Schema<'PaginaFacturas'>['conteos']> } | RespuestaFixture {
    const pestana = solicitud.query.get('pestana')
    const sat = solicitud.query.get('sat')
    if (pestana && !Object.hasOwn(PESTANAS, pestana)) {
        return datosInvalidos([{ field: 'pestana', message: 'Pestaña inválida', rule: 'enum' }])
    }
    if (sat && !Object.hasOwn(FILTROS_SAT, sat)) {
        return datosInvalidos([{ field: 'sat', message: 'Filtro SAT inválido', rule: 'enum' }])
    }
    const conteos = {
        todas: filas.length,
        pendientes: filas.filter(PESTANAS.pendientes).length,
        vencidas: filas.filter(PESTANAS.vencidas).length,
        pagadas: filas.filter(PESTANAS.pagadas).length,
        sat_por_resolver: filas.filter(PESTANAS.sat_por_resolver).length,
        anuladas: filas.filter(PESTANAS.anuladas).length,
    }
    const filtradas = filas
        .filter(f => !pestana || PESTANAS[pestana as keyof typeof PESTANAS](f))
        .filter(f => !sat || FILTROS_SAT[sat]!(f))
    return { filas: filtradas, conteos }
}

/* --- Mover pagos (`reasignaciones.ts`). --- */

function recalcular(factura: Factura): void {
    const pagado = Decimal.max(aplicadoVigente(factura.id).plus(factura.acreditado ?? '0'), 0)
    Object.assign(factura, {
        pagado: dinero(pagado),
        estado: factura.estado === 'anulada' || factura.estado === 'acreditada' ? factura.estado : estadoFactura(pagado, new Decimal(factura.total), factura.vence_en),
        version: factura.version + 1,
        updated_at: ahora(),
    })
}

/** Saca `monto` de lo que el pago aplicó a la factura (fila neta: se reduce la aplicación). */
function sacar(pago: Pago, facturaId: number, monto: Decimal): void {
    let resta = monto
    for (const aplicacion of pago.aplicaciones.filter(a => a.factura_id === facturaId)) {
        const quita = Decimal.min(resta, aplicacion.monto)
        aplicacion.monto = dinero(new Decimal(aplicacion.monto).minus(quita))
        resta = resta.minus(quita)
    }
    pago.aplicaciones = pago.aplicaciones.filter(a => new Decimal(a.monto).gt(0))
}

function poner(pago: Pago, factura: Factura, monto: Decimal): void {
    const existente = pago.aplicaciones.find(a => a.factura_id === factura.id)
    if (existente) {
        existente.monto = dinero(new Decimal(existente.monto).plus(monto))
    }
    else {
        pago.aplicaciones.push({ factura_id: factura.id, monto: dinero(monto) })
    }
}

/** Saldo a favor del cliente en la empresa: lo pagado que no está aplicado. */
export function saldoAFavor(clienteId: number, empresaId: number): Decimal {
    return bd.pagos.filter(p => p.estado === 'registrado' && p.cliente_id === clienteId && (p.empresa_id ?? 1) === empresaId)
        .reduce((s, p) => s.plus(new Decimal(p.monto).minus(p.aplicaciones.reduce((t, a) => t.plus(a.monto), new Decimal(0)))), new Decimal(0))
}

/** Aplica el saldo a favor del cliente a sus facturas pendientes (la más antigua primero), salvo `excluir`. */
function aplicarSaldoAFavor(clienteId: number, empresaId: number, excluir: number[]): { factura_id: number, monto: string, estado: string }[] {
    const aplicadas: { factura_id: number, monto: string, estado: string }[] = []
    const pendientes = bd.facturas
        .filter(f => f.cliente_id === clienteId && (f.empresa_id ?? 1) === empresaId && PENDIENTES.includes(f.estado) && !excluir.includes(f.id))
        .sort((a, b) => a.vence_en.localeCompare(b.vence_en) || a.id - b.id)
    for (const pago of bd.pagos.filter(p => p.estado === 'registrado' && p.cliente_id === clienteId && (p.empresa_id ?? 1) === empresaId)) {
        let libre = new Decimal(pago.monto).minus(pago.aplicaciones.reduce((t, a) => t.plus(a.monto), new Decimal(0)))
        for (const factura of pendientes) {
            const saldo = new Decimal(factura.total).minus(factura.pagado)
            if (libre.lte(0) || saldo.lte(0)) {
                continue
            }
            const monto = Decimal.min(libre, saldo)
            poner(pago, factura, monto)
            recalcular(factura)
            libre = libre.minus(monto)
            aplicadas.push({ factura_id: factura.id, monto: dinero(monto), estado: factura.estado })
        }
    }
    return aplicadas
}

function vistaServicios(servicioIds: number[], antes: Record<number, string>): Schema<'MovimientoPago'>['servicios'] {
    return servicioIds.flatMap((id) => {
        const servicio = bd.servicios.find(s => s.id === id)
        return servicio ? [{ servicio_id: id, estado: servicio.estado, de: antes[id] ?? servicio.estado, cambiado: (antes[id] ?? servicio.estado) !== servicio.estado, motivo: 'sin cambios' }] : []
    })
}

function validarMovimiento(solicitud: SolicitudFixture, destino: boolean): { pago: Pago, origen: Factura, monto: Decimal, motivo: string, destinoFactura: Factura | null } | RespuestaFixture {
    const pago = bd.pagos.find(p => p.id === idDe(solicitud))
    if (!pago) {
        return noEncontrado('el pago')
    }
    const cuerpo = cuerpoObjeto(solicitud)
    const errores: NonNullable<Problem['errors']> = []
    const motivo = typeof cuerpo.motivo === 'string' ? cuerpo.motivo.trim() : ''
    if (motivo.length < 3) {
        errores.push({ field: 'motivo', message: 'El motivo debe tener al menos 3 caracteres', rule: 'minLength' })
    }
    const origen = bd.facturas.find(f => f.id === cuerpo.factura_id)
    if (!origen) {
        errores.push({ field: 'factura_id', message: 'La factura no existe', rule: 'exists' })
    }
    const destinoFactura = destino ? bd.facturas.find(f => f.id === cuerpo.factura_destino_id) ?? null : null
    if (destino && !destinoFactura) {
        errores.push({ field: 'factura_destino_id', message: 'La factura destino no existe', rule: 'exists' })
    }
    if (errores.length || !origen) {
        return datosInvalidos(errores)
    }
    if (pago.estado !== 'registrado') {
        return conflicto('pago_anulado', 'Pago anulado', `El pago ${pago.id} no está vigente`)
    }
    const aplicado = pago.aplicaciones.filter(a => a.factura_id === origen.id).reduce((s, a) => s.plus(a.monto), new Decimal(0))
    if (aplicado.lte(0)) {
        return regla('pago_sin_aplicacion', 'Sin aplicación', `El pago ${pago.id} no tiene nada aplicado a la factura ${origen.id}`)
    }
    const monto = typeof cuerpo.monto === 'string' ? new Decimal(cuerpo.monto) : aplicado
    if (monto.lte(0) || monto.gt(aplicado)) {
        return datosInvalidos([{ field: 'monto', message: `Debe ser mayor que cero y no pasar de lo aplicado (Q${aplicado.toFixed(2)})`, rule: 'monto' }])
    }
    if (destinoFactura && (destinoFactura.cliente_id !== origen.cliente_id || (destinoFactura.empresa_id ?? 1) !== (origen.empresa_id ?? 1) || !PENDIENTES.includes(destinoFactura.estado) || destinoFactura.id === origen.id)) {
        return regla('factura_destino_invalida', 'Factura destino inválida', 'La factura destino debe ser otra factura pendiente del mismo cliente y empresa')
    }
    return { pago, origen, monto, motivo, destinoFactura }
}

/* --- Anular con pagos (`anular_factura.ts`) y su simulación. --- */

interface CuerpoAnular {
    motivo: string
    modo: Modo | null
    destinoId: number | null
    notaCredito: boolean
}

function leerCuerpoAnular(solicitud: SolicitudFixture, exigirMotivo: boolean): CuerpoAnular | RespuestaFixture {
    const cuerpo = cuerpoObjeto(solicitud)
    const motivo = typeof cuerpo.motivo === 'string' ? cuerpo.motivo.trim() : ''
    if (exigirMotivo && (motivo.length < 3 || motivo.length > 500)) {
        return datosInvalidos([{ field: 'motivo', message: 'El motivo debe tener entre 3 y 500 caracteres', rule: 'minLength' }])
    }
    const pagos = typeof cuerpo.pagos === 'object' && cuerpo.pagos !== null ? cuerpo.pagos as Record<string, unknown> : null
    const modo = pagos && typeof pagos.modo === 'string' ? pagos.modo : null
    if (modo !== null && !['saldo_a_favor', 'otra_factura', 'anular_pago'].includes(modo)) {
        return datosInvalidos([{ field: 'pagos.modo', message: 'Modo inválido', rule: 'enum' }])
    }
    return {
        motivo: motivo || 'Simulación',
        modo: modo as Modo | null,
        destinoId: pagos && typeof pagos.factura_destino_id === 'number' ? pagos.factura_destino_id : null,
        notaCredito: cuerpo.nota_credito === true,
    }
}

const PERMISO_MODO: Record<Modo, string> = { saldo_a_favor: 'pagos.desaplicar', otra_factura: 'pagos.reasignar', anular_pago: 'pagos.anular' }

/** Copia de lo que toca la anulación: la simulación lo restaura al final (`simularEnTransaccion`). */
function foto() {
    return {
        facturas: structuredClone(bd.facturas),
        pagos: structuredClone(bd.pagos),
        asientos: structuredClone(bd.asientos),
        notas: structuredClone(bd.notasCredito),
        servicios: structuredClone(bd.servicios),
        dte: structuredClone(bd.fel.dte),
    }
}
function restaurar(copia: ReturnType<typeof foto>): void {
    bd.facturas.splice(0, bd.facturas.length, ...copia.facturas)
    bd.pagos.splice(0, bd.pagos.length, ...copia.pagos)
    bd.asientos.splice(0, bd.asientos.length, ...copia.asientos)
    bd.notasCredito.splice(0, bd.notasCredito.length, ...copia.notas)
    bd.servicios.splice(0, bd.servicios.length, ...copia.servicios)
    bd.fel.dte.splice(0, bd.fel.dte.length, ...copia.dte)
}

function anular(solicitud: SolicitudFixture, simular: boolean, evaluar: (ids: number[]) => Schema<'ServicioEvaluado'>[]): RespuestaFixture {
    const factura = bd.facturas.find(f => f.id === idDe(solicitud))
    if (!factura) {
        return noEncontrado('la factura')
    }
    const cuerpo = leerCuerpoAnular(solicitud, !simular)
    if ('status' in cuerpo) {
        return cuerpo
    }
    const permisos = permisosDe(solicitud)
    if (factura.estado === 'anulada') {
        return conflicto('factura_anulada', 'Factura anulada', `La factura ${factura.id} ya está anulada`)
    }
    if (factura.fel_estado === 'anulacion_pendiente') {
        return conflicto('anulacion_en_proceso', 'Anulación en proceso', 'La anulación ya se pidió a la SAT')
    }
    if (new Decimal(factura.acreditado ?? '0').gt(0)) {
        return conflicto('factura_con_notas_credito', 'Factura con notas de crédito', 'Tiene notas de crédito: acredita el resto con otra nota')
    }
    const plazos = plazosSat(factura)
    const fueraDePlazo = factura.fel_estado === 'certificado' && plazos.anulable_hasta !== null && HOY_FIXTURES > plazos.anulable_hasta
    if (fueraDePlazo && plazos.nota_hasta && HOY_FIXTURES > plazos.nota_hasta) {
        return regla('nota_fuera_de_plazo', 'Fuera de la ventana de notas', 'Ya no se puede anular ni acreditar: pásalo a contabilidad')
    }
    if (fueraDePlazo && !cuerpo.notaCredito) {
        return regla('anulacion_fuera_de_plazo', 'Fuera del plazo de la SAT', `Venció el ${plazos.anulable_hasta}: anula con nota de crédito`)
    }
    if (fueraDePlazo && !permisos.has('facturas.nota_credito')) {
        return problemaTipado(403, 'sin_permiso', 'Sin permiso', 'Falta el permiso facturas.nota_credito')
    }
    if (factura.fel_estado === 'certificado' && !fueraDePlazo && !permisos.has('fel.anular')) {
        return problemaTipado(403, 'sin_permiso', 'Sin permiso', 'Falta el permiso fel.anular: la factura tiene DTE certificado')
    }
    const pagosAplicados = bd.pagos.filter(p => p.estado === 'registrado').flatMap(p => p.aplicaciones
        .filter(a => a.factura_id === factura.id && new Decimal(a.monto).gt(0))
        .map(a => ({ pago_id: p.id, factura_id: factura.id, monto: a.monto, pago_monto: p.monto, metodo: p.metodo, cliente_id: p.cliente_id })))
    const modos = (Object.keys(PERMISO_MODO) as Modo[]).map(modo => ({
        modo,
        permitido: permisos.has(PERMISO_MODO[modo]),
        motivo: permisos.has(PERMISO_MODO[modo]) ? null : `Pide el permiso ${PERMISO_MODO[modo]}`,
    }))
    let modo = cuerpo.modo
    if (pagosAplicados.length && !modo) {
        if (!simular) {
            return conflicto('factura_con_pagos', 'Factura con pagos', `La factura ${factura.id} tiene pagos aplicados: elige qué pasa con ellos`)
        }
        modo = modos.find(m => m.permitido)?.modo ?? 'saldo_a_favor'
    }
    if (modo && pagosAplicados.length && !permisos.has(PERMISO_MODO[modo])) {
        return problemaTipado(403, 'sin_permiso', 'Sin permiso', `Falta el permiso ${PERMISO_MODO[modo]}`)
    }
    const destino = modo === 'otra_factura' ? bd.facturas.find(f => f.id === cuerpo.destinoId) : undefined
    if (modo === 'otra_factura' && pagosAplicados.length) {
        if (!cuerpo.destinoId) {
            return regla('factura_destino_requerida', 'Falta la factura destino', 'Elige a qué factura pasa el pago')
        }
        if (!destino || destino.cliente_id !== factura.cliente_id || (destino.empresa_id ?? 1) !== (factura.empresa_id ?? 1) || !PENDIENTES.includes(destino.estado) || destino.id === factura.id) {
            return regla('factura_destino_invalida', 'Factura destino inválida', 'La factura destino debe ser otra factura pendiente del mismo cliente y empresa')
        }
    }

    const copia = simular ? foto() : null
    const empresaId = factura.empresa_id ?? 1
    const saldoAntes = bd.facturas.filter(f => f.cliente_id === factura.cliente_id && PENDIENTES.includes(f.estado)).reduce((s, f) => s.plus(new Decimal(f.total).minus(f.pagado)), new Decimal(0))
    const aFavorAntes = saldoAFavor(factura.cliente_id, empresaId)
    const estadosAntes = new Map(bd.facturas.filter(f => f.cliente_id === factura.cliente_id).map(f => [f.id, { estado: f.estado, saldo: new Decimal(f.total).minus(f.pagado) }]))
    const servicioAntes = bd.servicios.find(s => s.id === factura.servicio_id)?.estado ?? null
    const momento = ahora()

    // 1 · Los pagos.
    const resumenPagos: ResumenAnulacion['pagos'] = []
    for (const pago of [...new Set(pagosAplicados.map(p => p.pago_id))].map(id => bd.pagos.find(p => p.id === id)!)) {
        const aplicado = pago.aplicaciones.filter(a => a.factura_id === factura.id).reduce((s, a) => s.plus(a.monto), new Decimal(0))
        const fila: ResumenAnulacion['pagos'][number] = { pago_id: pago.id, metodo: pago.metodo, monto_pago: pago.monto, aplicado: dinero(aplicado), modo: modo ?? 'saldo_a_favor', a_factura: null, a_saldo_a_favor: '0.00', pago_anulado: false }
        if (modo === 'anular_pago') {
            const tocadas = pago.aplicaciones.map(a => a.factura_id)
            pago.aplicaciones = []
            Object.assign(pago, { estado: 'anulado', anulado_en: momento, motivo_anulacion: cuerpo.motivo, version: pago.version + 1, updated_at: momento })
            tocadas.forEach((id) => {
                const f = bd.facturas.find(x => x.id === id)
                if (f) {
                    recalcular(f)
                }
            })
            fila.pago_anulado = true
        }
        else {
            sacar(pago, factura.id, aplicado)
            if (modo === 'otra_factura' && destino) {
                const cabe = Decimal.min(aplicado, new Decimal(destino.total).minus(destino.pagado))
                poner(pago, destino, cabe)
                recalcular(destino)
                fila.a_factura = { factura_id: destino.id, monto: dinero(cabe) }
                fila.a_saldo_a_favor = dinero(aplicado.minus(cabe))
            }
            else {
                fila.a_saldo_a_favor = dinero(aplicado)
            }
        }
        resumenPagos.push(fila)
    }
    recalcular(factura)

    // 2 · La SAT y el libro.
    const dte = factura.dte_id ? bd.fel.dte.find(d => d.id === factura.dte_id) : undefined
    let camino: ResumenAnulacion['sat']['camino']
    let resultadoSat: ResumenAnulacion['sat']['resultado'] = 'anulada'
    let nota: ResumenAnulacion['sat']['nota_credito'] = null
    const asientosNuevos: ResumenAnulacion['asientos'] = []
    const revertir = () => {
        const original = bd.asientos.find(a => (a.origen_tipo === 'factura' || a.origen_tipo === 'mora') && a.origen_id === factura.id && a.reversa_de === null)
        if (original && !bd.asientos.some(r => r.reversa_de === original.id)) {
            const reverso = asientoReverso(siguienteId(bd.asientos), original, `Anulación de la factura ${factura.id} · ${cuerpo.motivo}`, ahora(), null)
            bd.asientos.push(reverso)
            asientosNuevos.push({ id: reverso.id, origen_tipo: reverso.origen_tipo, descripcion: reverso.descripcion })
        }
    }
    if (fueraDePlazo) {
        camino = 'nota_credito'
        resultadoSat = 'acreditada'
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        const emitida = aplicarNotaCredito(bd, factura, new Decimal(factura.total).minus(factura.pagado), cuerpo.motivo, usuario, momento)
        nota = { id: emitida.id, monto: emitida.monto }
        factura.estado = 'acreditada'
        asientosNuevos.push({ id: emitida.asiento_id ?? 0, origen_tipo: 'nota_credito', descripcion: `Nota de crédito #${emitida.id}` })
    }
    else if (dte && dte.estado === 'certificado') {
        camino = 'anulacion_sat'
        resultadoSat = 'esperando_confirmacion'
        if (simular) {
            asientosNuevos.push({ id: 0, origen_tipo: 'factura', descripcion: 'Reverso de la factura (al confirmar la SAT)' })
        }
        else {
            anularConFel(factura, cuerpo.motivo, solicitud, revertir)
        }
    }
    else {
        camino = dte && dte.estado !== 'rechazado' && dte.estado !== 'anulado' ? 'descartar_dte' : 'sin_dte'
        if (dte && camino === 'descartar_dte') {
            Object.assign(dte, { estado: 'anulado', anulado_en: momento })
            factura.fel_estado = 'anulado'
        }
        Object.assign(factura, { estado: 'anulada', anulada_en: momento, motivo_anulacion: cuerpo.motivo, version: factura.version + 1, updated_at: momento })
        revertir()
    }

    // 3 · El saldo a favor se aplica a las otras facturas del cliente.
    if (modo !== 'anular_pago') {
        aplicarSaldoAFavor(factura.cliente_id, empresaId, [factura.id])
    }
    const servicios = factura.servicio_id ? evaluar([factura.servicio_id]) : []
    const servicio = factura.servicio_id && servicioAntes
        ? { servicio_id: factura.servicio_id, de: servicioAntes, a: servicios[0]?.estado ?? servicioAntes, cambiado: (servicios[0]?.estado ?? servicioAntes) !== servicioAntes }
        : null
    const anulacion: ResumenAnulacion = {
        factura_id: factura.id,
        motivo: cuerpo.motivo,
        pagos: resumenPagos,
        facturas: bd.facturas.filter(f => estadosAntes.has(f.id)).flatMap((f) => {
            const antes = estadosAntes.get(f.id)!
            const saldo = new Decimal(f.total).minus(f.pagado)
            return antes.estado !== f.estado || !antes.saldo.eq(saldo)
                ? [{ factura_id: f.id, estado_antes: antes.estado, estado_despues: f.estado, saldo_antes: dinero(antes.saldo), saldo_despues: dinero(saldo) }]
                : []
        }),
        sat: { camino, resultado: resultadoSat, dte_id: dte?.id ?? null, anulable_hasta: plazos.anulable_hasta, nota_hasta: plazos.nota_hasta, nota_credito: nota },
        servicio,
        cliente: {
            cliente_id: factura.cliente_id,
            saldo_antes: dinero(saldoAntes),
            saldo_despues: dinero(bd.facturas.filter(f => f.cliente_id === factura.cliente_id && PENDIENTES.includes(f.estado)).reduce((s, f) => s.plus(new Decimal(f.total).minus(f.pagado)), new Decimal(0))),
            saldo_a_favor_antes: dinero(aFavorAntes),
            saldo_a_favor_despues: dinero(saldoAFavor(factura.cliente_id, empresaId)),
        },
        asientos: asientosNuevos,
    }
    const vista = structuredClone(factura)
    if (copia) {
        restaurar(copia)
        const cuerpoSim: Schema<'SimulacionAnulacion'> = { simulacion: true, factura: vista, anulacion, pagos_aplicados: pagosAplicados, modos }
        return { status: 200, cuerpo: cuerpoSim }
    }
    registrarAccion(solicitud, 'facturas.anular', { tipo: 'factura', id: factura.id }, { motivo: cuerpo.motivo, pagos: modo ? { modo } : undefined })
    const respuesta: Schema<'FacturaAnulada'> = { ...vista, anulacion }
    return { status: 200, cuerpo: respuesta }
}

/* --- Configuración de la empresa (`configuracion_empresa.ts`). --- */

const TITULOS: Record<Schema<'ConfiguracionEmpresa'>['secciones'][number]['seccion'], string> = {
    datos_marca: 'Datos y marca',
    contacto_pago: 'Contacto y cómo pagar',
    regimen_impuestos: 'Régimen e impuestos',
    frases: 'Frases de la factura',
    establecimientos: 'Establecimientos',
    factura_electronica: 'Factura electrónica',
    cuentas_bancarias: 'Cuentas bancarias',
    cajas: 'Cajas y efectivo',
}

/** Marca de agente de retención del IVA por empresa (fixture de `POST /fiscal/agente-retenedor`). */
export const agentesRetenedores: Record<number, { activo: boolean, desde: string, numero: string | null }> = {}

export function configuracionEmpresa(empresaId: number): Schema<'ConfiguracionEmpresa'> | null {
    const empresa = bd.empresas.find(e => e.id === empresaId)
    if (!empresa) {
        return null
    }
    const agente = agentesRetenedores[empresaId] ?? null
    const fel = bd.fel.configuraciones[empresaId]
    const felActiva = fel ? fel.modo !== 'desactivada' : false
    const cuentas = bd.cuentasBancarias.filter(c => (c.empresa_id ?? 1) === empresaId && c.activa).length
    const cajas = bd.cajas.filter(c => (c.empresa_id ?? 1) === empresaId).length
    type Seccion = Schema<'ConfiguracionEmpresa'>['secciones'][number]
    const seccion = (clave: Seccion['seccion'], faltan: Seccion['faltan'], opciones: { opcional?: boolean, bloquea?: boolean, resumen: string }): Seccion => ({
        seccion: clave,
        titulo: TITULOS[clave],
        estado: faltan.length ? (opciones.opcional ? 'opcional' : 'falta') : 'completa',
        bloquea: faltan.length > 0 && (opciones.bloquea ?? false),
        resumen: opciones.resumen,
        faltan,
    })
    const datos: Seccion['faltan'] = []
    if (!empresa.nit) {
        datos.push({ campo: 'nit', texto: 'Falta el NIT' })
    }
    if (!empresa.razon_social) {
        datos.push({ campo: 'razon_social', texto: 'Falta la razón social' })
    }
    const secciones: Seccion[] = [
        seccion('datos_marca', datos, { bloquea: true, resumen: [empresa.razon_social ?? empresa.nombre_comercial, empresa.nit ? `NIT ${empresa.nit}` : null].filter(Boolean).join(' · ') }),
        seccion('contacto_pago', empresa.telefono || empresa.correo || empresa.whatsapp ? [] : [{ campo: 'telefono', texto: 'Falta un teléfono, WhatsApp o correo' }], { resumen: [empresa.telefono, empresa.correo].filter(Boolean).join(' · ') || 'Sin contacto' }),
        seccion('regimen_impuestos', empresa.regimen_isr ? [] : [{ campo: 'regimen_isr', texto: 'Falta el régimen del ISR' }], { bloquea: true, resumen: [empresa.regimen_isr ?? 'Sin régimen', agente?.activo ? 'agente de retención del IVA' : null].filter(Boolean).join(' · ') }),
        seccion('frases', felActiva ? [] : [], { opcional: !felActiva, resumen: felActiva ? '1 frase vigente' : 'Sin factura electrónica' }),
        seccion('establecimientos', empresa.codigo_establecimiento ? [] : [{ campo: 'establecimientos', texto: 'Falta un establecimiento activo' }], { bloquea: felActiva, opcional: !felActiva, resumen: empresa.codigo_establecimiento ? '1 activo' : '0 activos' }),
        seccion('factura_electronica', felActiva ? (fel?.ambiente === 'produccion' ? [] : [{ campo: 'ambiente', texto: 'Falta probar las credenciales de producción' }]) : [{ campo: 'fel_modo', texto: 'La empresa no usa factura electrónica' }], { bloquea: felActiva, opcional: !felActiva, resumen: felActiva ? `Modo ${fel?.modo ?? ''} · ${fel?.ambiente ?? ''}` : 'Desactivada' }),
        seccion('cuentas_bancarias', cuentas ? [] : [{ campo: 'cuentas_bancarias', texto: 'Sin cuentas bancarias' }], { opcional: true, resumen: `${cuentas} ${cuentas === 1 ? 'cuenta' : 'cuentas'}` }),
        seccion('cajas', cajas ? [] : [{ campo: 'cajas', texto: 'Falta una caja de cobros' }], { resumen: `${cajas} ${cajas === 1 ? 'caja' : 'cajas'} de cobros` }),
    ]
    return {
        empresa_id: empresa.id,
        nombre: empresa.nombre_comercial,
        lista_para_facturar: !secciones.some(s => s.bloquea),
        completas: secciones.filter(s => s.estado === 'completa').length,
        total: secciones.length,
        secciones,
        agente_retencion_iva: agente
            ? { activo: agente.activo, vigente_desde: agente.desde, resolucion: agente.numero ? { numero: agente.numero, fecha: agente.desde } : null }
            : { activo: false, vigente_desde: null, resolucion: null },
    }
}

function vistaAgente(empresaId: number): Schema<'AgenteRetenedorIva'> {
    const agente = agentesRetenedores[empresaId] ?? null
    return {
        activo: agente?.activo ?? false,
        fecha: HOY_FIXTURES,
        desde: agente?.desde ?? null,
        resolucion: agente?.numero ? { numero: agente.numero, fecha: agente.desde } : null,
        frase: { tipo_frase: 2, escenario: 1, texto: 'Agente de Retención del IVA', tipos_dte: ['FACT', 'FCAM'], confirmar_contador: false },
        historial: agente ? [{ valor_id: empresaId, activo: agente.activo, vigente_desde: agente.desde, origen: 'manual', resolucion: agente.numero ? { numero: agente.numero, fecha: agente.desde } : null, motivo: null, creado_por: 1, created_at: ahora() }] : [],
    }
}

export function rutasAccionesFactura(evaluar: (ids: number[]) => Schema<'ServicioEvaluado'>[]): RutasFixture {
    return {
        'POST /api/v1/facturas/:id/anular': conPermiso('facturas.anular', conIdempotencia(solicitud => anular(solicitud, false, evaluar))),
        'POST /api/v1/facturas/:id/anular/simular': conPermiso('facturas.anular', solicitud => anular(solicitud, true, evaluar)),

        'POST /api/v1/pagos/:id/desaplicar': conPermiso('pagos.desaplicar', conIdempotencia((solicitud) => {
            const leido = validarMovimiento(solicitud, false)
            if ('status' in leido) {
                return leido
            }
            const { pago, origen, monto, motivo } = leido
            const antes = Object.fromEntries(bd.servicios.map(s => [s.id, s.estado]))
            sacar(pago, origen.id, monto)
            recalcular(origen)
            const aplicadas = aplicarSaldoAFavor(origen.cliente_id, origen.empresa_id ?? 1, [origen.id])
            if (PENDIENTES.includes(origen.estado) && saldoAFavor(origen.cliente_id, origen.empresa_id ?? 1).gt(0)) {
                return conflicto('saldo_a_favor_con_deuda', 'Saldo a favor con deuda', 'Quedaría saldo a favor mientras la factura sigue debiendo: pásalo a la factura o a otra')
            }
            const servicioIds = [...new Set([origen.servicio_id, ...aplicadas.map(a => bd.facturas.find(f => f.id === a.factura_id)?.servicio_id)].filter((id): id is number => typeof id === 'number'))]
            evaluar(servicioIds)
            registrarAccion(solicitud, 'pagos.desaplicar', { tipo: 'pago', id: pago.id }, { factura_id: origen.id, monto: dinero(monto), motivo })
            const movimiento: Schema<'MovimientoPago'> = {
                reasignacion: { reasignacion_id: siguienteId(bd.acciones), pago_id: pago.id, empresa_id: origen.empresa_id ?? 1, cliente_id: origen.cliente_id, factura_origen_id: origen.id, destino: 'saldo_a_favor', factura_destino_id: null, monto: dinero(monto), servicios: servicioIds },
                aplicado_a: aplicadas,
                saldo_a_favor: dinero(saldoAFavor(origen.cliente_id, origen.empresa_id ?? 1)),
                pago: structuredClone(pago),
                servicios: vistaServicios(servicioIds, antes),
            }
            return { status: 200, cuerpo: movimiento }
        })),

        'POST /api/v1/pagos/:id/reasignar': conPermiso('pagos.reasignar', conIdempotencia((solicitud) => {
            const leido = validarMovimiento(solicitud, true)
            if ('status' in leido) {
                return leido
            }
            const { pago, origen, monto, motivo, destinoFactura } = leido
            if (!destinoFactura) {
                return regla('factura_destino_requerida', 'Falta la factura destino', 'Elige a qué factura pasa el pago')
            }
            const antes = Object.fromEntries(bd.servicios.map(s => [s.id, s.estado]))
            const cabe = Decimal.min(monto, new Decimal(destinoFactura.total).minus(destinoFactura.pagado))
            sacar(pago, origen.id, monto)
            poner(pago, destinoFactura, cabe)
            recalcular(origen)
            recalcular(destinoFactura)
            const servicioIds = [...new Set([origen.servicio_id, destinoFactura.servicio_id].filter((id): id is number => typeof id === 'number'))]
            evaluar(servicioIds)
            registrarAccion(solicitud, 'pagos.reasignar', { tipo: 'pago', id: pago.id }, { factura_id: origen.id, factura_destino_id: destinoFactura.id, monto: dinero(monto), motivo })
            const movimiento: Schema<'MovimientoPago'> = {
                reasignacion: { reasignacion_id: siguienteId(bd.acciones), pago_id: pago.id, empresa_id: origen.empresa_id ?? 1, cliente_id: origen.cliente_id, factura_origen_id: origen.id, destino: 'factura', factura_destino_id: destinoFactura.id, monto: dinero(cabe), servicios: servicioIds },
                aplicado_a: [],
                saldo_a_favor: dinero(saldoAFavor(origen.cliente_id, origen.empresa_id ?? 1)),
                pago: structuredClone(pago),
                servicios: vistaServicios(servicioIds, antes),
            }
            return { status: 200, cuerpo: movimiento }
        })),

        'GET /api/v1/facturas/:id/pdf': conPermiso('facturas.ver', (solicitud) => {
            const factura = bd.facturas.find(f => f.id === idDe(solicitud))
            if (!factura) {
                return noEncontrado('la factura')
            }
            return { status: 200, cuerpo: new Blob([`%PDF-1.4\n% ${documentoDe(factura)} ${factura.id}\n%%EOF\n`], { type: 'application/pdf' }) }
        }),

        'POST /api/v1/facturas/:id/enviar': conPermiso('facturas.enviar', conIdempotencia((solicitud) => {
            const factura = bd.facturas.find(f => f.id === idDe(solicitud))
            if (!factura) {
                return noEncontrado('la factura')
            }
            if (factura.estado === 'anulada') {
                return regla('factura_anulada', 'Factura anulada', 'Una factura anulada solo se imprime')
            }
            if (factura.fel_estado === 'rechazado') {
                return regla('factura_rechazada_sat', 'Rechazada por la SAT', 'Hasta que se certifique')
            }
            const cuerpo = cuerpoObjeto(solicitud)
            const canales = Array.isArray(cuerpo.canales) ? cuerpo.canales.filter((c): c is 'correo' | 'whatsapp' => c === 'correo' || c === 'whatsapp') : ['correo' as const]
            const correo = typeof cuerpo.correo === 'string' && cuerpo.correo.trim() ? cuerpo.correo.trim() : (bd.clientes.find(c => c.id === factura.cliente_id)?.email ?? null)
            const resultado: Schema<'EnvioFactura'> = {
                factura_id: factura.id,
                documento: documentoDe(factura),
                enviado: canales.includes('correo') && correo !== null,
                canales: canales.map(canal => canal === 'whatsapp'
                    ? { canal, estado: 'no_disponible' as const, destino: null, detalle: 'La mensajería de Iris aún no manda documentos' }
                    : correo ? { canal, estado: 'enviado' as const, destino: correo, detalle: null } : { canal, estado: 'sin_destino' as const, destino: null, detalle: 'El cliente no tiene correo' }),
            }
            if (!resultado.enviado) {
                return regla('envio_fallido', 'No se envió', 'Ningún canal salió')
            }
            registrarAccion(solicitud, 'facturas.enviar', { tipo: 'factura', id: factura.id }, { canales })
            return { status: 200, cuerpo: resultado }
        })),

        'GET /api/v1/empresas/:id/configuracion': conPermiso('empresas.ver', (solicitud) => {
            const configuracion = configuracionEmpresa(idDe(solicitud) ?? 0)
            return configuracion ? { status: 200, cuerpo: configuracion } : noEncontrado('la empresa')
        }),

        'GET /api/v1/fiscal/agente-retenedor': conPermiso('fiscal.ver', (solicitud) => {
            const empresaId = Number(solicitud.query.get('empresa_id')) || 1
            return { status: 200, cuerpo: vistaAgente(empresaId) }
        }),

        'POST /api/v1/fiscal/agente-retenedor': conPermiso('fiscal.configurar', conIdempotencia((solicitud) => {
            const cuerpo = cuerpoObjeto(solicitud)
            const empresaId = typeof cuerpo.empresa_id === 'number' ? cuerpo.empresa_id : 1
            const desde = typeof cuerpo.vigente_desde === 'string' ? cuerpo.vigente_desde : ''
            if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
                return datosInvalidos([{ field: 'vigente_desde', message: 'Fecha inválida', rule: 'date' }])
            }
            if (desde > HOY_FIXTURES) {
                return regla('fecha_futura', 'Fecha futura', 'La vigencia no puede ser una fecha futura')
            }
            const activo = cuerpo.activo !== false
            const anterior = agentesRetenedores[empresaId]?.activo ?? false
            if (anterior === activo) {
                return regla('sin_cambio', 'Sin cambio', activo ? 'Ya es agente de retención del IVA' : 'No es agente de retención del IVA')
            }
            const resolucion = typeof cuerpo.resolucion === 'object' && cuerpo.resolucion !== null ? cuerpo.resolucion as Record<string, unknown> : null
            const numero = resolucion && typeof resolucion.numero === 'string' ? resolucion.numero : null
            agentesRetenedores[empresaId] = { activo, desde, numero }
            registrarAccion(solicitud, 'fiscal.marcar_agente_retenedor', { tipo: 'empresa', id: empresaId }, { activo, vigente_desde: desde })
            const marcado: Schema<'AgenteRetenedorMarcado'> = {
                empresa_id: empresaId,
                activo,
                vigente_desde: desde,
                anterior,
                resolucion: numero ? { numero, fecha: desde } : null,
                valor_id: empresaId,
                agente_retenedor_iva: vistaAgente(empresaId),
                frases: [],
            }
            return { status: 201, cuerpo: marcado }
        })),
    }
}
