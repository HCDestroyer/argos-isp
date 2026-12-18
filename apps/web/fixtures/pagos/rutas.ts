/**
 * Facturación › Pagos (#449) y el comprobante adjunto al pago (#460) en modo fixtures:
 * - `GET /pagos` y `GET /pagos/:id` con cliente, caja y cajero, procedencia, comprobante y resumen
 *   SAT; filtros `q`, `comprobante`, `sat`, `cajero_id` y `con_cantidad`; el detalle con
 *   `acciones[]` (el rol esconde, el estado apaga con motivo), `fel_facturas[]` y `documento`.
 * - `GET /pagos/:id/historial` y `POST /pagos/:id/recibo/reimpresion`.
 * - `POST /pagos/adjuntos`, `POST /pagos/:id/comprobante`, `/comprobante/reemplazar` y
 *   `GET /pagos/:id/comprobante`.
 * - `POST /pagos` con `comprobante_adjunto_id` y la certificación al cobrar (`certificar`).
 */
import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { ManejadorFixture, RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { parcheCaja, procesarPago } from '../facturacion/rutas'
import { configuracionFel, solicitarDteFactura } from '../fel/rutas'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, deLaEmpresa, empresaActivaDe, idDe, noEncontrado, numeroQuery, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'

type Pago = Schema<'Pago'>
type PagoDetalle = Schema<'PagoDetalle'>
type AccionPago = Schema<'AccionPago'>
type ComprobantePago = Schema<'ComprobantePago'>
type AdjuntoPago = Schema<'AdjuntoPago'>

const METODOS_CON_COMPROBANTE: readonly string[] = ['transferencia', 'ach', 'deposito', 'agente', 'remesa']
const TIPOS: readonly AdjuntoPago['tipo'][] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
const TOPE = 5 * 1024 * 1024

/** Archivos subidos (`POST /pagos/adjuntos`): bytes, dueño y si ya se ligó. */
const adjuntos = new Map<number, { adjunto: AdjuntoPago, bytes: Uint8Array, usuario: number | null, usado: boolean }>()
/** Bytes de cada comprobante ligado a un pago (vigente y anteriores). */
const archivos = new Map<number, { bytes: Uint8Array, tipo: AdjuntoPago['tipo'] }>()
let siguienteAdjunto = 500
let siguienteComprobante = 900

function usuarioDe(solicitud: SolicitudFixture): Schema<'Me'> | undefined {
    return solicitud.token ? usuariosPorToken[solicitud.token] : undefined
}

function nombreUsuario(id: number | null | undefined): string | null {
    if (!id) {
        return null
    }
    return bd.usuarios.find(u => u.id === id)?.nombre ?? Object.values(usuariosPorToken).find(u => u.id === id)?.nombre ?? null
}

function conflicto(codigo: string, titulo: string, detalle: string): RespuestaFixture {
    return problemaTipado(409, codigo, titulo, detalle)
}

/** Tipo por la firma del archivo (como la API), no por la extensión. */
function tipoPorFirma(bytes: Uint8Array): AdjuntoPago['tipo'] | null {
    const inicio = Array.from(bytes.slice(0, 12))
    if (inicio[0] === 0xFF && inicio[1] === 0xD8) {
        return 'image/jpeg'
    }
    if (inicio[0] === 0x89 && inicio[1] === 0x50 && inicio[2] === 0x4E && inicio[3] === 0x47) {
        return 'image/png'
    }
    if (inicio[0] === 0x25 && inicio[1] === 0x50 && inicio[2] === 0x44 && inicio[3] === 0x46) {
        return 'application/pdf'
    }
    if (String.fromCharCode(...inicio.slice(0, 4)) === 'RIFF' && String.fromCharCode(...inicio.slice(8, 12)) === 'WEBP') {
        return 'image/webp'
    }
    return null
}

/** Resumen SAT de las facturas que cubre el pago (como `resumenSat` de la API). */
function satDe(pago: Pago): NonNullable<Pago['sat']> {
    const facturas = [...new Set(pago.aplicaciones.map(a => a.factura_id))]
        .map(id => bd.facturas.find(f => f.id === id))
        .filter((f): f is Schema<'Factura'> => f !== undefined)
    const caja = pago.caja_id ? bd.cajas.find(c => c.id === pago.caja_id) : undefined
    if (caja && caja.fiscal === false) {
        return { estado: 'solo_recibo', certificadas: 0, facturas: 0, rechazadas: 0 }
    }
    if (!facturas.length) {
        return { estado: 'sin_facturas', certificadas: 0, facturas: 0, rechazadas: 0 }
    }
    const modo = bd.fel.configuraciones[pago.empresa_id]?.modo ?? 'desactivada'
    if (modo === 'desactivada') {
        return { estado: 'no_aplica', certificadas: 0, facturas: 0, rechazadas: 0 }
    }
    const certificadas = facturas.filter(f => f.fel_estado === 'certificado').length
    const rechazadas = facturas.filter(f => f.fel_estado === 'rechazado').length
    const estado = rechazadas ? 'rechazada' : certificadas === facturas.length ? 'certificada' : 'sin_certificar'
    return { estado, certificadas, facturas: facturas.length, rechazadas }
}

/** De dónde vino un pago sin caja (columna «Caja o cajero»). */
function procedenciaDe(pago: Pago): NonNullable<Pago['procedencia']> {
    if (pago.caja_id) {
        return { tipo: 'caja', texto: bd.cajas.find(c => c.id === pago.caja_id)?.nombre ?? `Caja #${pago.caja_id}` }
    }
    if (pago.historico) {
        return { tipo: 'importado', texto: `Importado · ${pago.origen ?? 'otro sistema'}` }
    }
    if (pago.metodo === 'pasarela') {
        return { tipo: 'en_linea', texto: 'En línea · Portal' }
    }
    if (pago.comprobante_id) {
        return { tipo: 'comprobante', texto: 'Comprobante aprobado · Portal' }
    }
    if (pago.metodo === 'debito') {
        return { tipo: 'debito', texto: 'Débito automático' }
    }
    return { tipo: 'banco', texto: 'Banco · conciliación' }
}

/** El pago como lo lista la API (#449). */
export function vistaPago(pago: Pago): Pago {
    const cliente = bd.clientes.find(c => c.id === pago.cliente_id)
    const caja = pago.caja_id ? bd.cajas.find(c => c.id === pago.caja_id) : undefined
    return {
        ...pago,
        cliente_nombre: pago.cliente_nombre ?? cliente?.nombre ?? `Cliente #${pago.cliente_id}`,
        cliente_codigo: pago.cliente_codigo ?? cliente?.codigo ?? `C-${String(pago.cliente_id).padStart(6, '0')}`,
        caja_nombre: caja?.nombre ?? null,
        turno_id: pago.turno_id ?? caja?.turno_abierto_id ?? null,
        cajero_id: pago.registrado_por,
        cajero_nombre: nombreUsuario(pago.registrado_por),
        procedencia: procedenciaDe(pago),
        recibo_numero: pago.recibo_numero ?? null,
        tiene_comprobante: Boolean(pago.comprobante || pago.comprobante_id),
        comprobante: pago.comprobante ?? null,
        comprobantes_anteriores: pago.comprobantes_anteriores ?? [],
        sat: satDe(pago),
    }
}

function accion(accion: AccionPago['accion'], grupo: AccionPago['grupo'], permiso: string, motivo: AccionPago['motivo'] = null, detalle: string | null = null): AccionPago {
    return { accion, grupo, permiso, permitida: motivo === null, motivo, detalle }
}

/** `acciones[]` de `GET /pagos/:id`: lo que el rol no permite no aparece; lo que el estado no permite sale apagado. */
function accionesDe(pago: Pago, permisos: Set<string>): AccionPago[] {
    const anulado = pago.estado === 'anulado' ? { codigo: 'pago_anulado', texto: 'El pago está anulado.' } : null
    const sat = satDe(pago)
    const lista: AccionPago[] = [
        accion('reimprimir', 'principal', 'pagos.ver'),
        accion('historial', 'principal', 'pagos.ver'),
    ]
    if ((permisos.has('fel.certificar') || permisos.has('pagos.elegir_certificacion')) && (sat.estado === 'sin_certificar' || sat.estado === 'rechazada')) {
        lista.push(accion(sat.estado === 'rechazada' ? 'reintentar_sat' : 'certificar', 'principal', 'fel.certificar', anulado))
    }
    if (permisos.has('pagos.registrar')) {
        lista.push(accion('cobrar_otra_vez', 'cuenta', 'pagos.registrar'))
    }
    if (permisos.has('libro.ver')) {
        lista.push(accion('contabilidad', 'principal', 'libro.ver'))
    }
    if (permisos.has('pagos.desaplicar')) {
        lista.push(accion('mover_a_favor', 'cuidado', 'pagos.desaplicar', anulado ?? (pago.aplicaciones.length ? null : { codigo: 'sin_aplicaciones', texto: 'El pago no aplicó a ninguna factura.' })))
    }
    if (permisos.has('pagos.reasignar')) {
        lista.push(accion('mover_a_factura', 'cuidado', 'pagos.reasignar', anulado ?? (pago.aplicaciones.length ? null : { codigo: 'sin_aplicaciones', texto: 'El pago no aplicó a ninguna factura.' })))
    }
    if (permisos.has('pagos.anular')) {
        lista.push(accion('anular', 'cuidado', 'pagos.anular', anulado))
    }
    return lista
}

function detalleDe(pago: Pago, solicitud: SolicitudFixture): PagoDetalle {
    const permisos = new Set(usuarioDe(solicitud)?.permisos ?? [])
    const caja = pago.caja_id ? bd.cajas.find(c => c.id === pago.caja_id) : undefined
    const modo = bd.fel.configuraciones[pago.empresa_id]?.modo ?? 'desactivada'
    return {
        ...vistaPago(pago),
        acciones: accionesDe(pago, permisos),
        fel_facturas: [...new Set(pago.aplicaciones.map(a => a.factura_id))].map((id) => {
            const factura = bd.facturas.find(f => f.id === id)
            const noFiscal = caja?.fiscal === false || factura?.no_fiscal === 'cargo_no_facturable'
            return {
                factura_id: id,
                fel_estado: factura?.fel_estado ?? null,
                fel_accion: noFiscal || modo === 'desactivada' || factura?.fel_estado === 'certificado' ? 'ninguna' : 'certificar_opcional',
                no_fiscal: Boolean(noFiscal),
            }
        }),
        documento: caja?.fiscal === false ? 'recibo' : pago.cobro_id ? 'comprobante_cobro' : 'pago',
    }
}

function pagoDe(solicitud: SolicitudFixture): Pago | RespuestaFixture {
    const pago = bd.pagos.find(p => p.id === idDe(solicitud))
    return pago ?? noEncontrado('el pago')
}

function esPago(valor: Pago | RespuestaFixture): valor is Pago {
    return 'aplicaciones' in valor
}

/** El comprobante de un adjunto subido, ligado al pago. */
function ligar(pago: Pago, adjuntoId: number, origen: ComprobantePago['origen'], usuario: Schema<'Me'> | undefined, motivo: string | null = null): ComprobantePago {
    const subido = adjuntos.get(adjuntoId)
    if (!subido) {
        throw new Error('adjunto inexistente')
    }
    subido.usado = true
    const comprobante: ComprobantePago = {
        id: siguienteComprobante++,
        adjunto_id: adjuntoId,
        nombre: subido.adjunto.nombre,
        tipo: subido.adjunto.tipo,
        tamano: subido.adjunto.tamano,
        sha256: subido.adjunto.sha256,
        origen,
        subido_por: usuario?.id ?? null,
        subido_por_nombre: usuario?.nombre ?? null,
        subido_en: ahora(),
        reemplaza_id: origen === 'reemplazo' ? (pago.comprobante?.id ?? null) : null,
        motivo,
    }
    archivos.set(comprobante.id, { bytes: subido.bytes, tipo: subido.adjunto.tipo })
    return comprobante
}

/** Revisa `comprobante_adjunto_id` del cobro: 422 como la API. */
function problemaAdjunto(cuerpo: Record<string, unknown>, solicitud: SolicitudFixture): RespuestaFixture | null {
    const id = cuerpo.comprobante_adjunto_id
    if (id === undefined || id === null) {
        return null
    }
    if (!METODOS_CON_COMPROBANTE.includes(String(cuerpo.metodo))) {
        return problemaTipado(422, 'comprobante_no_permitido_metodo', 'Método sin comprobante', 'Solo transferencia, ACH, depósito, agente y remesa llevan comprobante.', [{ field: 'comprobante_adjunto_id', message: 'Este método no lleva comprobante', rule: 'comprobante_no_permitido_metodo' }])
    }
    const subido = typeof id === 'number' ? adjuntos.get(id) : undefined
    if (!subido || subido.usuario !== (usuarioDe(solicitud)?.id ?? null)) {
        return problemaTipado(422, 'adjunto_no_encontrado', 'Adjunto no encontrado', 'El archivo no existe o es de otro usuario.', [{ field: 'comprobante_adjunto_id', message: 'Súbelo otra vez', rule: 'adjunto_no_encontrado' }])
    }
    return subido.usado ? conflicto('adjunto_usado', 'Adjunto usado', 'Ese archivo ya se ligó a otro pago.') : null
}

/**
 * `POST /pagos` con el comprobante y la certificación al cobrar: valida el adjunto, registra el pago
 * con `procesar` y liga el comprobante; con `certificar` apagado la factura queda sin certificar.
 */
export function conComprobanteYCertificacion(procesar: ManejadorFixture): ManejadorFixture {
    return async (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const fallo = problemaAdjunto(cuerpo, solicitud)
        if (fallo) {
            return fallo
        }
        const respuesta = await procesar(solicitud)
        if (respuesta.status !== 201 || typeof respuesta.cuerpo !== 'object' || respuesta.cuerpo === null) {
            return respuesta
        }
        const creado = respuesta.cuerpo as Pago
        const pago = bd.pagos.find(p => p.id === creado.id)
        if (!pago) {
            return respuesta
        }
        if (typeof cuerpo.comprobante_adjunto_id === 'number') {
            pago.comprobante = ligar(pago, cuerpo.comprobante_adjunto_id, 'cobro', usuarioDe(solicitud))
        }
        certificarAlCobrar(pago, cuerpo, solicitud)
        return { ...respuesta, cuerpo: { ...creado, ...vistaPago(pago), pagos: creado.pagos, servicios: creado.servicios } }
    }
}

/**
 * Como `RegistrarPago` (C1): la caja decide si la factura pagada se certifica al cobrar. Con caja
 * «El cajero elige», FEL opcional y el permiso manda `certificar`; sin el permiso,
 * `certificar_por_defecto`; con caja «Después», no se certifica. Si no, se certifica (la cola FEL).
 */
function certificarAlCobrar(pago: Pago, cuerpo: Record<string, unknown>, solicitud: SolicitudFixture): void {
    const configuracion = configuracionFel(pago.empresa_id)
    const cajaId = pago.caja_id ?? (typeof cuerpo.caja_id === 'number' ? cuerpo.caja_id : null)
    const guardada = cajaId ? bd.cajas.find(c => c.id === cajaId) : undefined
    const caja = guardada ? { ...guardada, ...parcheCaja(guardada.id) } : undefined
    if (caja?.fiscal === false) {
        return
    }
    const modo = caja?.fel_modo ?? configuracion.modo
    if (modo === 'desactivada' || !configuracion.proveedor) {
        return
    }
    if (modo === 'opcional' && caja) {
        if (caja.certificacion === 'manual') {
            return
        }
        if (caja.certificacion === 'elige_operador') {
            const elige = usuarioDe(solicitud)?.permisos.includes('pagos.elegir_certificacion') ?? false
            const certificar = elige && typeof cuerpo.certificar === 'boolean' ? cuerpo.certificar : caja.certificar_por_defecto !== false
            if (!certificar) {
                return
            }
        }
    }
    for (const aplicacion of pago.aplicaciones) {
        const factura = bd.facturas.find(f => f.id === aplicacion.factura_id)
        if (factura && factura.estado === 'pagada' && !factura.dte_id && factura.no_fiscal !== 'cargo_no_facturable') {
            solicitarDteFactura(factura, 'automatico')
        }
    }
}

function historialDe(pago: Pago): Schema<'HistorialPago'> {
    const caja = pago.caja_id ? bd.cajas.find(c => c.id === pago.caja_id) : undefined
    const cajaRef = caja ? { id: caja.id, nombre: caja.nombre } : null
    const entradas: Schema<'EntradaHistorialPago'>[] = bd.acciones
        .filter(a => a.entidad_tipo === 'pago' && a.entidad_id === pago.id && a.resultado === 'ok')
        .map((a) => {
            const entrada = (typeof a.entrada === 'object' && a.entrada !== null ? a.entrada : {}) as Record<string, unknown>
            const titulos: Record<string, string> = {
                'pagos.registrar': `Registró el cobro de Q ${new Decimal(pago.monto).toFixed(2)}`,
                'pagos.anular': 'Anuló el pago',
                'pagos.adjuntar_comprobante': 'Agregó el comprobante',
                'pagos.reemplazar_comprobante': 'Reemplazó el comprobante',
                'pagos.reimprimir_recibo': 'Reimprimió el recibo (marcado «REIMPRESIÓN»)',
                'pagos.cerrar_diferencia': 'Cerró la diferencia',
                'pagos.desaplicar': 'Movió una parte al saldo a favor',
                'pagos.reasignar': 'Movió una parte a otra factura',
            }
            return {
                accion: a.accion,
                titulo: titulos[a.accion] ?? a.accion,
                actor: { tipo: a.actor_tipo, id: a.actor_id, nombre: a.actor_nombre },
                caja: cajaRef,
                turno_id: pago.turno_id ?? caja?.turno_abierto_id ?? null,
                detalle: {
                    motivo: typeof entrada.motivo === 'string' ? entrada.motivo : null,
                    monto: a.accion === 'pagos.registrar' ? new Decimal(pago.monto).toFixed(2) : null,
                    factura_id: typeof entrada.factura_id === 'number' ? entrada.factura_id : null,
                    factura_destino_id: typeof entrada.factura_destino_id === 'number' ? entrada.factura_destino_id : null,
                },
                en: a.created_at,
                tecnico: { canal: a.canal, request_id: a.request_id },
            }
        })
    if (!entradas.some(e => e.accion === 'pagos.registrar')) {
        entradas.push({
            accion: 'pagos.registrar',
            titulo: `Registró el cobro de Q ${new Decimal(pago.monto).toFixed(2)}`,
            actor: { tipo: pago.registrado_por ? 'usuario' : 'sistema', id: pago.registrado_por, nombre: nombreUsuario(pago.registrado_por) },
            caja: cajaRef,
            turno_id: pago.turno_id ?? caja?.turno_abierto_id ?? null,
            detalle: { motivo: null, monto: new Decimal(pago.monto).toFixed(2), factura_id: null, factura_destino_id: null },
            en: pago.created_at,
            tecnico: { canal: 'panel', request_id: null },
        })
    }
    return { pago_id: pago.id, data: entradas.sort((a, b) => b.en.localeCompare(a.en)) }
}

function textoBusqueda(pago: Pago): string {
    const vista = vistaPago(pago)
    return [`#${pago.id}`, String(pago.id), vista.recibo_numero ? `Recibo #${vista.recibo_numero}` : '', pago.referencia ?? '', vista.cliente_nombre ?? '', vista.cliente_codigo ?? ''].join(' ').toLowerCase()
}

type Pendientes = Schema<'PendientesCertificar'>
type FilaPendiente = NonNullable<Pendientes['facturas']>[number]
type Tramo = FilaPendiente['tramo']

function tramoDe(dias: number): Tramo {
    return dias <= 7 ? '0_7' : dias <= 15 ? '8_15' : dias <= 30 ? '16_30' : 'mas_30'
}

function sumar<T extends { total: string, iva: string }>(filas: T[]): { cantidad: number, total: string, iva: string } {
    return {
        cantidad: filas.length,
        total: filas.reduce((s, f) => s.plus(f.total), new Decimal(0)).toFixed(2),
        iva: filas.reduce((s, f) => s.plus(f.iva), new Decimal(0)).toFixed(2),
    }
}

function tramos(filas: FilaPendiente[]): Pendientes['resumen']['tramos'] {
    return (['0_7', '8_15', '16_30', 'mas_30'] as const).map(tramo => ({ tramo, ...sumar(filas.filter(f => f.tramo === tramo)) }))
}

/** `GET /fel/pendientes` (C3): facturas pagadas sin DTE certificado, de la empresa activa. */
function pendientesCertificar(solicitud: SolicitudFixture): Pendientes {
    const empresaId = empresaActivaDe(solicitud) ?? 1
    const agrupar = (['caja', 'cajero', 'factura'] as const).find(a => a === solicitud.query.get('agrupar')) ?? 'caja'
    const hoy = Date.now()
    const filas: FilaPendiente[] = []
    for (const factura of bd.facturas) {
        if ((factura.empresa_id ?? 1) !== empresaId || factura.estado !== 'pagada' || factura.fel_estado === 'certificado' || factura.no_fiscal) {
            continue
        }
        const modo = bd.fel.configuraciones[empresaId]?.modo ?? 'desactivada'
        const pago = bd.pagos.filter(p => p.estado === 'registrado' && p.aplicaciones.some(a => a.factura_id === factura.id)).sort((a, b) => b.id - a.id)[0]
        if (modo === 'desactivada' || !pago) {
            continue
        }
        const dias = Math.max(0, Math.floor((hoy - Date.parse(pago.created_at)) / 86_400_000))
        const caja = pago.caja_id ? bd.cajas.find(c => c.id === pago.caja_id) : undefined
        filas.push({
            factura_id: factura.id,
            tipo: factura.tipo === 'mora' ? 'mora' : 'servicio',
            periodo: factura.periodo,
            cliente_id: factura.cliente_id,
            cliente_nombre: bd.clientes.find(c => c.id === factura.cliente_id)?.nombre ?? `Cliente #${factura.cliente_id}`,
            total: new Decimal(factura.total).toFixed(2),
            iva: new Decimal(factura.iva).toFixed(2),
            pago_id: pago.id,
            cobrada_en: pago.created_at,
            dias,
            tramo: tramoDe(dias),
            en_alerta: dias >= 7,
            mes_cerrado: pago.created_at.slice(0, 7) < new Date().toISOString().slice(0, 7),
            caja_id: caja?.id ?? null,
            caja_nombre: caja?.nombre ?? null,
            cajero_id: pago.registrado_por,
            cajero_nombre: nombreUsuario(pago.registrado_por),
            certificacion: factura.fel_estado ? 'automatica' : 'omitida',
            motivo: null,
            dte_estado: factura.fel_estado ?? null,
            dte_error: factura.fel_error ?? null,
        })
    }
    filas.sort((a, b) => a.cobrada_en.localeCompare(b.cobrada_en))
    const masAntigua = filas[0]?.cobrada_en ?? null
    const porCaja = [...new Set(filas.map(f => f.caja_id))].map((id) => {
        const deCaja = filas.filter(f => f.caja_id === id)
        return { caja_id: id, caja_nombre: deCaja[0]?.caja_nombre ?? null, ...sumar(deCaja), mas_antigua: deCaja[0]?.cobrada_en ?? ahora(), tramos: tramos(deCaja) }
    })
    const porCajero = [...new Set(filas.map(f => f.cajero_id))].map((id) => {
        const deCajero = filas.filter(f => f.cajero_id === id)
        const omitidas = deCajero.filter(f => f.certificacion === 'omitida')
        return { cajero_id: id, cajero_nombre: deCajero[0]?.cajero_nombre ?? null, ...sumar(deCajero), mas_antigua: deCajero[0]?.cobrada_en ?? ahora(), omitidas: omitidas.length, motivos: omitidas.length ? [{ motivo: null, cantidad: omitidas.length }] : [] }
    })
    const ivaCobrado = sumar(filas).iva
    return {
        empresa_id: empresaId,
        agrupar,
        hasta: solicitud.query.get('hasta'),
        alerta_dias: 7,
        plazo_dias: null,
        resumen: {
            ...sumar(filas),
            tramos: tramos(filas),
            en_alerta: sumar(filas.filter(f => f.en_alerta)),
            mes_cerrado: sumar(filas.filter(f => f.mes_cerrado)),
            mas_antigua: masAntigua,
        },
        cajas: agrupar === 'caja' ? porCaja : null,
        cajeros: agrupar === 'cajero' ? porCajero : null,
        facturas: agrupar === 'factura' ? filas : null,
        nextCursor: null,
        cuadre: { iva_cobrado_sin_certificar: ivaCobrado, iva_avisos_sin_pagar: '0.00', saldo_2111: ivaCobrado, diferencia: '0.00' },
    }
}

export const rutasPagos: RutasFixture = {
    'GET /api/v1/fel/pendientes': conPermiso('fel.ver', solicitud => ({ status: 200, cuerpo: pendientesCertificar(solicitud) })),

    'POST /api/v1/pagos': conPermiso('pagos.registrar', conIdempotencia(conComprobanteYCertificacion(procesarPago))),

    'GET /api/v1/pagos': conPermiso('pagos.ver', (solicitud) => {
        const cliente = numeroQuery(solicitud, 'cliente_id')
        const caja = numeroQuery(solicitud, 'caja_id')
        const cajero = numeroQuery(solicitud, 'cajero_id')
        const factura = numeroQuery(solicitud, 'factura_id')
        const metodo = solicitud.query.get('metodo')
        const estado = solicitud.query.get('estado')
        const desde = solicitud.query.get('desde')
        const hasta = solicitud.query.get('hasta')
        const q = (solicitud.query.get('q') ?? '').trim().toLowerCase()
        const comprobante = solicitud.query.get('comprobante')
        const sat = solicitud.query.get('sat')
        if (comprobante && comprobante !== 'con' && comprobante !== 'sin') {
            return datosInvalidos([{ field: 'comprobante', message: 'con o sin', rule: 'enum' }])
        }
        if (sat && sat !== 'sin_certificar' && sat !== 'rechazada') {
            return datosInvalidos([{ field: 'sat', message: 'sin_certificar o rechazada', rule: 'enum' }])
        }
        const filas = deLaEmpresa(bd.pagos, solicitud)
            .filter(p => cliente === undefined || p.cliente_id === cliente)
            .filter(p => caja === undefined || p.caja_id === caja)
            .filter(p => cajero === undefined || p.registrado_por === cajero)
            .filter(p => factura === undefined || p.aplicaciones.some(a => a.factura_id === factura))
            .filter(p => !metodo || p.metodo === metodo)
            .filter(p => !estado || p.estado === estado)
            .filter(p => !desde || new Date(p.created_at) >= new Date(desde))
            .filter(p => !hasta || new Date(p.created_at) <= new Date(hasta))
            .filter(p => !q || textoBusqueda(p).includes(q))
            .map(vistaPago)
            .filter(p => !comprobante || (comprobante === 'con') === Boolean(p.tiene_comprobante))
            .filter(p => !sat || (p.estado !== 'anulado' && (sat === 'rechazada' ? p.sat?.estado === 'rechazada' : (p.sat?.estado === 'sin_certificar' || p.sat?.estado === 'rechazada'))))
            .sort((a, b) => b.id - a.id)
        const pagina = paginar(filas, solicitud)
        const conCantidad = ['1', 'true'].includes(solicitud.query.get('con_cantidad') ?? '')
        return { status: 200, cuerpo: conCantidad ? { ...pagina, cantidad: filas.length } : pagina }
    }),

    'GET /api/v1/pagos/:id': conPermiso('pagos.ver', (solicitud) => {
        const pago = pagoDe(solicitud)
        return esPago(pago) ? { status: 200, cuerpo: detalleDe(pago, solicitud) } : pago
    }),

    'GET /api/v1/pagos/:id/historial': conPermiso('pagos.ver', (solicitud) => {
        const pago = pagoDe(solicitud)
        return esPago(pago) ? { status: 200, cuerpo: historialDe(pago) } : pago
    }),

    'POST /api/v1/pagos/:id/recibo/reimpresion': conPermiso('pagos.ver', (solicitud) => {
        const pago = pagoDe(solicitud)
        if (!esPago(pago)) {
            return pago
        }
        const usuario = usuarioDe(solicitud)
        const momento = ahora()
        const fecha = new Intl.DateTimeFormat('es-GT', { timeZone: 'America/Guatemala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(momento)).replace(',', '')
        const formato = cuerpoObjeto(solicitud).formato
        registrarAccion(solicitud, 'pagos.reimprimir_recibo', { tipo: 'pago', id: pago.id }, { formato: formato ?? null })
        const detalle = detalleDe(pago, solicitud)
        const respuesta: Schema<'ReimpresionRecibo'> = {
            pago_id: pago.id,
            documento: detalle.documento ?? 'pago',
            recibo_numero: detalle.recibo_numero ?? null,
            cobro_id: pago.cobro_id,
            reimpresion: { en: momento, usuario_id: usuario?.id ?? null, usuario_nombre: usuario?.nombre ?? null, marca: `REIMPRESIÓN · ${fecha} · ${usuario?.nombre ?? 'usuario'}` },
            recibo: null,
            cobro: null,
            pago: vistaPago(pago),
        }
        return { status: 200, cuerpo: respuesta }
    }),

    'POST /api/v1/pagos/adjuntos': conPermiso('pagos.registrar', async (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const archivo = cuerpo.archivo
        if (!(archivo instanceof Blob) || archivo.size === 0) {
            return datosInvalidos([{ field: 'archivo', message: 'Elige la foto o el PDF', rule: 'required' }])
        }
        const bytes = new Uint8Array(await archivo.arrayBuffer())
        const tipo = tipoPorFirma(bytes)
        if (!tipo || !TIPOS.includes(tipo)) {
            return problemaTipado(422, 'archivo_tipo_no_permitido', 'Tipo no permitido', 'Solo JPG, PNG, WebP o PDF.', [{ field: 'archivo', message: 'No es una foto JPG, PNG o WebP ni un PDF', rule: 'archivo_tipo_no_permitido' }])
        }
        if (bytes.length > TOPE) {
            return problemaTipado(422, 'archivo_muy_grande', 'Archivo muy grande', 'El máximo es 5 MB.', [{ field: 'archivo', message: 'Más de 5 MB', rule: 'archivo_muy_grande' }])
        }
        const adjunto: AdjuntoPago = {
            adjunto_id: siguienteAdjunto++,
            nombre: archivo instanceof File ? archivo.name : 'comprobante',
            tipo,
            tamano: bytes.length,
            sha256: `fixture${String(bytes.length).padStart(57, '0')}`,
        }
        adjuntos.set(adjunto.adjunto_id, { adjunto, bytes, usuario: usuarioDe(solicitud)?.id ?? null, usado: false })
        registrarAccion(solicitud, 'pagos.subir_adjunto', { tipo: 'adjunto_pago', id: adjunto.adjunto_id }, { nombre: adjunto.nombre, tipo, tamano: adjunto.tamano })
        return { status: 201, cuerpo: adjunto }
    }),

    'POST /api/v1/pagos/:id/comprobante': conPermiso('pagos.adjuntar_comprobante', conIdempotencia((solicitud) => {
        const pago = pagoDe(solicitud)
        if (!esPago(pago)) {
            return pago
        }
        const adjuntoId = cuerpoObjeto(solicitud).adjunto_id
        if (pago.estado === 'anulado') {
            return conflicto('pago_anulado', 'Pago anulado', 'El comprobante de un pago anulado se puede ver, no cambiar.')
        }
        if (pago.comprobante) {
            return conflicto('pago_con_comprobante', 'Ya tiene comprobante', 'Se reemplaza con motivo.')
        }
        const fallo = problemaAdjunto({ metodo: pago.metodo, comprobante_adjunto_id: adjuntoId }, solicitud)
        if (fallo || typeof adjuntoId !== 'number') {
            return fallo ?? datosInvalidos([{ field: 'adjunto_id', message: 'Requerido', rule: 'required' }])
        }
        pago.comprobante = ligar(pago, adjuntoId, 'despues', usuarioDe(solicitud))
        pago.version += 1
        registrarAccion(solicitud, 'pagos.adjuntar_comprobante', { tipo: 'pago', id: pago.id }, { adjunto_id: adjuntoId })
        return { status: 200, cuerpo: vistaPago(pago) }
    })),

    'POST /api/v1/pagos/:id/comprobante/reemplazar': conPermiso('pagos.reemplazar_comprobante', conIdempotencia((solicitud) => {
        const pago = pagoDe(solicitud)
        if (!esPago(pago)) {
            return pago
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const motivo = typeof cuerpo.motivo === 'string' ? cuerpo.motivo.trim() : ''
        if (motivo.length < 5 || motivo.length > 500) {
            return datosInvalidos([{ field: 'motivo', message: 'Escribe el motivo (5 a 500 caracteres)', rule: 'minLength' }])
        }
        if (pago.estado === 'anulado') {
            return conflicto('pago_anulado', 'Pago anulado', 'El comprobante de un pago anulado se puede ver, no cambiar.')
        }
        if (!pago.comprobante) {
            return conflicto('pago_sin_comprobante', 'Sin comprobante', 'Este pago no tiene comprobante que reemplazar.')
        }
        if (cuerpo.comprobante_id !== pago.comprobante.id) {
            return conflicto('comprobante_cambio', 'El comprobante cambió', 'Otra persona ya cambió el comprobante.')
        }
        const fallo = problemaAdjunto({ metodo: pago.metodo, comprobante_adjunto_id: cuerpo.adjunto_id }, solicitud)
        if (fallo || typeof cuerpo.adjunto_id !== 'number') {
            return fallo ?? datosInvalidos([{ field: 'adjunto_id', message: 'Requerido', rule: 'required' }])
        }
        const anterior = pago.comprobante
        pago.comprobante = ligar(pago, cuerpo.adjunto_id, 'reemplazo', usuarioDe(solicitud), motivo)
        pago.comprobantes_anteriores = [{ ...anterior, reemplazado_por_id: pago.comprobante.id }, ...(pago.comprobantes_anteriores ?? [])]
        pago.version += 1
        registrarAccion(solicitud, 'pagos.reemplazar_comprobante', { tipo: 'pago', id: pago.id }, { adjunto_id: cuerpo.adjunto_id, motivo })
        return { status: 200, cuerpo: vistaPago(pago) }
    })),

    'GET /api/v1/pagos/:id/comprobante': conPermiso('pagos.ver_comprobante', (solicitud) => {
        const pago = pagoDe(solicitud)
        if (!esPago(pago)) {
            return pago
        }
        const pedido = numeroQuery(solicitud, 'comprobante_id')
        const id = pedido ?? pago.comprobante?.id
        const existe = id !== undefined && (pago.comprobante?.id === id || (pago.comprobantes_anteriores ?? []).some(c => c.id === id))
        const archivo = existe ? archivos.get(id) : undefined
        if (!archivo) {
            return noEncontrado('el comprobante del pago')
        }
        return { status: 200, cuerpo: archivo.bytes, contentType: archivo.tipo }
    }),
}
