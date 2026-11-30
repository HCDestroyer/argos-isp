import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId, type BaseFixtures } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, deLaEmpresa, empresaActivaDe, idDe, noEncontrado, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'
import { ajustesDe, certificaAlEmitir } from './efectivo'

/**
 * Caja sin factura y recibos de pago (B11, A3: `ledger/cajas.ts`, `billing/recibos.ts`). Siembra la
 * «Ventanilla interna» de ArgosNet (sin factura, solo para Carlos y Ana) con dos cobros de Rosa
 * Elena Cifuentes ya cubiertos por recibo, y un recibo anulado. Las rutas imitan `PUT /cajas/:id`,
 * `PUT /cajas/ajustes`, `GET /recibos`, `GET /recibos/:id` y `GET /pagos/:id/recibo`; la regla del
 * pago mixto (`exigirSinPagoMixto`) y la emisión del recibo al cobrar las llama `procesarPago`.
 */

type Recibo = Schema<'Recibo'>
type Caja = Schema<'Caja'>
type Factura = Schema<'Factura'>
type Pago = Schema<'Pago'>

export const CAJA_SIN_FACTURA_ID = 6
const CUENTA_SIN_FACTURA_ID = 9601

/** `AVISO_SIN_FACTURA` de la API (`ledger/cajas.ts`, texto del tablero: decisión 5 del PM). */
export const AVISO_SIN_FACTURA = 'Lo que se cobre en esta caja no va a la SAT: el cliente recibe un recibo, no una factura.'

type DatosRecibo = Pick<BaseFixtures, 'facturas' | 'servicios' | 'planes'> & { lineasCargoUnico?: Record<number, readonly { concepto: string }[]> }

/**
 * Como `SQL_FACTURAS_DEL_RECIBO` (A3): número a la vista, conceptos, lo que el pago les aplicó y el
 * servicio de la factura («S-000412» y el nombre de su plan; null sin servicio).
 */
export function facturasDelRecibo(pago: Pick<Pago, 'aplicaciones'>, datos: DatosRecibo): Schema<'ReciboFactura'>[] {
    const { facturas, servicios, planes } = datos
    const lineasCargo = datos.lineasCargoUnico ?? {}
    const porFactura = new Map<number, Decimal>()
    for (const a of pago.aplicaciones) {
        porFactura.set(a.factura_id, (porFactura.get(a.factura_id) ?? new Decimal(0)).plus(a.monto))
    }
    return [...porFactura.entries()].sort(([a], [b]) => a - b).map(([id, monto]) => {
        const factura = facturas.find(f => f.id === id)
        const lineas = lineasCargo[id]
        const servicio = factura?.servicio_id ? servicios.find(x => x.id === factura.servicio_id) : undefined
        const periodo = factura ? new Date(`${factura.periodo}T12:00:00Z`).toLocaleDateString('es-GT', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''
        return {
            factura_id: id,
            numero: factura?.fel_serie && factura.fel_numero ? `${factura.fel_serie} ${factura.fel_numero}` : `#${id}`,
            descripcion: lineas?.length ? lineas.map(l => l.concepto).join(' · ') : (factura ? `Mensualidad ${periodo}` : `Factura #${id}`),
            monto: monto.toFixed(2),
            servicio_codigo: servicio?.codigo ?? null,
            servicio_descripcion: servicio ? (planes.find(p => p.id === servicio.plan_id)?.nombre ?? null) : null,
        }
    })
}

/** `AVISO_SIN_FACTURA_AL_EMITIR` de la API: lo que agrega el aviso si la empresa certifica al emitir (decisión 3 del PM). */
export const AVISO_SIN_FACTURA_AL_EMITIR = 'Esta empresa certifica sus facturas al emitirlas, así que esta caja solo cobra cargos que no se facturan.'

/** Como la API: el aviso solo con FEL obligatoria y la caja sin factura; si certifica al emitir, con lo que agrega. */
export function avisoSinFactura(caja: Pick<Caja, 'fiscal' | 'empresa_id'>, datos: Pick<BaseFixtures, 'servicios' | 'plantillas' | 'fel'> = bd): string | null {
    if (caja.fiscal !== false || datos.fel.configuraciones[caja.empresa_id ?? 1]?.modo !== 'obligatoria') {
        return null
    }
    return certificaAlEmitir(caja.empresa_id, datos) ? `${AVISO_SIN_FACTURA} ${AVISO_SIN_FACTURA_AL_EMITIR}` : AVISO_SIN_FACTURA
}

function nombreUsuario(id: number | null): string | null {
    return id === null ? null : (bd.usuarios.find(u => u.id === id)?.nombre ?? null)
}

/** Siembra la caja sin factura, sus recibos y las facturas que quedaron fuera de la SAT. */
export function sembrarRecibos(datos: BaseFixtures): void {
    const creada = '2026-09-01T15:00:00.000Z'
    datos.cuentas.push({
        id: CUENTA_SIN_FACTURA_ID,
        codigo: '1.1.01.06',
        nombre: 'Caja · Ventanilla interna',
        tipo: 'activo',
        padre_id: datos.cuentas.find(c => c.codigo === '1.1.01')?.id ?? null,
        imputable: true,
        auxiliar_cliente: false,
        empresa_id: 1,
        activa: true,
        version: 1,
        created_at: creada,
        updated_at: creada,
    })
    datos.cajas.push({
        id: CAJA_SIN_FACTURA_ID,
        empresa_id: 1,
        nombre: 'Ventanilla interna',
        cajero_id: 2,
        cajero_nombre: 'Carlos Cajero',
        cuenta_id: CUENTA_SIN_FACTURA_ID,
        activa: true,
        turno_abierto_id: null,
        turno_abierto_por: null,
        turno_abierto_por_nombre: null,
        formato_recibo: 'pos_80',
        formato_factura: 'carta',
        tipo: 'cobros',
        fondo_fijo: null,
        fiscal: false,
        usuarios: [1, 2],
        aviso_sin_factura: avisoSinFactura({ fiscal: false, empresa_id: 1 }, datos),
        certifica_al_emitir: certificaAlEmitir(1, datos),
        ultimo_cierre: null,
        fondo_fijo_efectivo: '200.00',
        version: 4,
        created_at: creada,
        updated_at: '2026-10-01T15:00:00.000Z',
    })
    // Los dos cobros de Rosa Elena Cifuentes (cliente 7) fueron en la ventanilla sin factura.
    const recibos: Recibo[] = []
    for (const [numero, pagoId, facturaId] of [[1, 5809, 809], [2, 5810, 810]] as const) {
        const pago = datos.pagos.find(p => p.id === pagoId)
        const factura = datos.facturas.find(f => f.id === facturaId)
        if (!pago || !factura) {
            continue
        }
        pago.caja_id = CAJA_SIN_FACTURA_ID
        factura.no_fiscal = 'caja_sin_factura'
        factura.recibo_numero = numero
        recibos.push({
            id: numero,
            empresa_id: 1,
            numero,
            pago_id: pago.id,
            caja_id: CAJA_SIN_FACTURA_ID,
            caja_nombre: 'Ventanilla interna',
            cliente_id: pago.cliente_id,
            cliente_nombre: datos.clientes.find(c => c.id === pago.cliente_id)?.nombre ?? null,
            cliente_codigo: datos.clientes.find(c => c.id === pago.cliente_id)?.codigo ?? null,
            monto: pago.monto,
            motivo: 'caja_sin_factura',
            anulado: false,
            metodo: pago.metodo,
            facturas: facturasDelRecibo(pago, datos),
            facturas_no_fiscales: [factura.id],
            emitido_por: 2,
            emitido_por_nombre: 'Carlos Cajero',
            created_at: pago.created_at,
        })
    }
    // Un cobro de Pedro Antonio Xicará (cliente 5) en la ventanilla que después se anuló: su recibo
    // queda «Anulado» y la factura de octubre sigue vencida.
    const momento = '2026-10-08T15:30:00.000Z'
    const anulado: Pago = {
        id: 5611,
        empresa_id: 1,
        cobro_id: null,
        cliente_id: 5,
        metodo: 'caja',
        monto: '200.00',
        comision: '0.00',
        referencia: null,
        caja_id: CAJA_SIN_FACTURA_ID,
        pasarela: null,
        estado: 'anulado',
        nota: null,
        registrado_por: 2,
        historico: false,
        aplicaciones: [{ factura_id: 610, monto: '200.00' }],
        anulado_en: '2026-10-08T16:00:00.000Z',
        motivo_anulacion: 'Cobrado dos veces',
        banco_origen_id: null,
        banco_origen_nombre: null,
        cuenta_bancaria_id: null,
        cuenta_bancaria_nombre: null,
        proveedor_cobro_id: null,
        proveedor_cobro_nombre: null,
        liquidacion_id: null,
        version: 2,
        created_at: momento,
        updated_at: '2026-10-08T16:00:00.000Z',
    }
    datos.pagos.push(anulado)
    recibos.push({
        id: 3,
        empresa_id: 1,
        numero: 3,
        pago_id: anulado.id,
        caja_id: CAJA_SIN_FACTURA_ID,
        caja_nombre: 'Ventanilla interna',
        cliente_id: 5,
        cliente_nombre: datos.clientes.find(c => c.id === 5)?.nombre ?? null,
        cliente_codigo: datos.clientes.find(c => c.id === 5)?.codigo ?? null,
        monto: anulado.monto,
        motivo: 'caja_sin_factura',
        anulado: true,
        metodo: 'caja',
        facturas: facturasDelRecibo(anulado, datos),
        facturas_no_fiscales: [610],
        emitido_por: 2,
        emitido_por_nombre: 'Carlos Cajero',
        created_at: momento,
    })
    datos.recibos = recibos
    // Como `columnasFactura` (A3): toda factura trae los datos B11, null o vacíos si no aplican.
    for (const factura of datos.facturas) {
        factura.no_fiscal ??= null
        factura.recibo_numero ??= null
        Object.assign(factura, datosB11Factura(factura.id, datos))
    }
}

/**
 * Como `columnasFactura` (A3, B11): los abonos vigentes de la factura (un renglón por pago no
 * anulado, por `pago_id`, con su fecha UTC y su caja) y el número del último recibo anulado.
 */
export function datosB11Factura(facturaId: number, datos: Pick<BaseFixtures, 'pagos' | 'cajas' | 'recibos'> = bd): Pick<Factura, 'abonos' | 'recibo_anulado_numero'> {
    const abonos = datos.pagos
        .filter(p => p.estado !== 'anulado' && p.aplicaciones.some(a => a.factura_id === facturaId))
        .sort((a, b) => a.id - b.id)
        .map(p => ({
            pago_id: p.id,
            monto: p.aplicaciones.filter(a => a.factura_id === facturaId).reduce((suma, a) => suma.plus(a.monto), new Decimal(0)).toFixed(2),
            fecha: new Date(p.created_at).toISOString(),
            caja_id: p.caja_id ?? null,
            caja_nombre: datos.cajas.find(c => c.id === p.caja_id)?.nombre ?? null,
        }))
    const anulado = datos.recibos
        .filter(r => datos.pagos.some(p => p.id === r.pago_id && p.estado === 'anulado' && p.aplicaciones.some(a => a.factura_id === facturaId)))
        .sort((a, b) => b.id - a.id)[0]
    return { abonos, recibo_anulado_numero: anulado?.numero ?? null }
}

/** La factura como la devuelve la API, con sus abonos y su recibo anulado al día. */
export function conDatosB11<T extends Factura>(factura: T): T {
    return { ...factura, ...datosB11Factura(factura.id) }
}

function cargoNoFacturable(factura: Factura): boolean {
    return factura.no_fiscal === 'cargo_no_facturable'
}

/** Si la factura tiene cobros vigentes en una caja con factura (o sin caja), como `otrosCobros(true)`. */
function conCobroFiscal(factura: Factura): boolean {
    const vigentes = bd.pagos.filter(p => p.estado !== 'anulado' && p.aplicaciones.some(a => a.factura_id === factura.id))
    if (!vigentes.length) {
        // Semilla sin el pago del abono: lo pagado sin recibo vigente vino de una caja con factura.
        return new Decimal(factura.pagado).gt(0) && (factura.recibo_numero ?? null) === null
    }
    return vigentes.some(p => bd.cajas.find(c => c.id === p.caja_id)?.fiscal ?? true)
}

function conCobroSinFactura(factura: Factura): boolean {
    return bd.pagos.some(p => p.estado !== 'anulado'
        && p.aplicaciones.some(a => a.factura_id === factura.id)
        && bd.cajas.find(c => c.id === p.caja_id)?.fiscal === false)
}

/**
 * Pago mixto prohibido (`exigirSinPagoMixto`, A3): en una caja sin factura no entra una factura con
 * cobros en caja fiscal, ya certificada o con notas de crédito; en una caja fiscal no entra una con
 * cobros en caja sin factura. Los cargos que no se facturan se cobran en cualquier caja.
 */
export function exigirSinPagoMixto(cajaId: number | null, facturas: readonly Factura[]): RespuestaFixture | null {
    const cajaFiscal = bd.cajas.find(c => c.id === cajaId)?.fiscal ?? true
    for (const factura of facturas.filter(f => !cargoNoFacturable(f))) {
        if (!cajaFiscal) {
            const certificada = Boolean(factura.fel_uuid || factura.fel_numero) || factura.fel_estado === 'certificado'
            const conNotas = new Decimal(factura.acreditado ?? '0').gt(0)
            if (conCobroFiscal(factura) || certificada || conNotas) {
                const porque = conCobroFiscal(factura) ? 'ya se cobró una parte en una caja con factura' : certificada ? 'ya se certificó ante la SAT' : 'tiene notas de crédito'
                return problemaTipado(422, 'pago_mixto_fiscal', 'Regla de negocio', `La factura ${factura.id} ${porque}. Una misma factura no se puede cobrar una parte en una caja con factura y otra en una caja sin factura: la SAT no debe quedar con una factura a medias. Cóbrala completa en una caja con factura, o completa en una caja sin factura desde el principio.`)
            }
        }
        else if (conCobroSinFactura(factura)) {
            return problemaTipado(422, 'pago_mixto_fiscal', 'Regla de negocio', `La factura ${factura.id} ya tiene cobros en una caja sin factura. Una misma factura no se puede cobrar una parte en una caja con factura y otra en una caja sin factura: la SAT no debe quedar con una factura a medias. Termina de cobrarla en la misma caja sin factura, o anula esos cobros y cóbrala completa en una caja con factura.`)
        }
    }
    return null
}

/**
 * Recibo de pago al cobrar en una caja sin factura o al cubrir un cargo que no se factura: número
 * siguiente de la empresa, sin saltos. Las facturas cubiertas por completo quedan fuera de la SAT.
 */
export function emitirReciboSiToca(pago: Pago): Recibo | null {
    const caja = bd.cajas.find(c => c.id === pago.caja_id)
    const facturas = pago.aplicaciones.map(a => bd.facturas.find(f => f.id === a.factura_id)).filter((f): f is Factura => Boolean(f))
    const sinFactura = caja?.fiscal === false
    if (!sinFactura && !facturas.some(cargoNoFacturable)) {
        return null
    }
    const numero = Math.max(0, ...bd.recibos.filter(r => r.empresa_id === (pago.empresa_id ?? 1)).map(r => r.numero)) + 1
    const fueraDeSat: number[] = []
    for (const factura of facturas) {
        if (sinFactura || cargoNoFacturable(factura)) {
            factura.recibo_numero = numero
            if (cargoNoFacturable(factura) || factura.estado === 'pagada') {
                factura.no_fiscal ??= 'caja_sin_factura'
                fueraDeSat.push(factura.id)
            }
        }
    }
    const recibo: Recibo = {
        id: siguienteId(bd.recibos),
        empresa_id: pago.empresa_id ?? 1,
        numero,
        pago_id: pago.id,
        caja_id: pago.caja_id,
        caja_nombre: caja?.nombre ?? null,
        cliente_id: pago.cliente_id,
        cliente_nombre: bd.clientes.find(c => c.id === pago.cliente_id)?.nombre ?? null,
        cliente_codigo: bd.clientes.find(c => c.id === pago.cliente_id)?.codigo ?? null,
        monto: pago.monto,
        motivo: sinFactura ? 'caja_sin_factura' : 'cargo_no_facturable',
        anulado: false,
        metodo: pago.metodo,
        facturas: facturasDelRecibo(pago, bd),
        facturas_no_fiscales: fueraDeSat,
        emitido_por: pago.registrado_por ?? null,
        emitido_por_nombre: nombreUsuario(pago.registrado_por ?? null),
        created_at: pago.created_at,
    }
    bd.recibos.push(recibo)
    return recibo
}

/** Al anular el pago su recibo queda «Anulado» (el número no se reusa) y la factura vuelve a pendiente. */
export function anularReciboDe(pago: Pago): void {
    const recibo = bd.recibos.find(r => r.pago_id === pago.id && !r.anulado)
    if (!recibo) {
        return
    }
    recibo.anulado = true
    for (const factura of bd.facturas.filter(f => recibo.facturas.some(x => x.factura_id === f.id))) {
        if (factura.recibo_numero === recibo.numero) {
            factura.recibo_numero = null
        }
        factura.recibo_anulado_numero = recibo.numero
        if (factura.no_fiscal === 'caja_sin_factura') {
            factura.no_fiscal = null
        }
    }
}

function verInternas(solicitud: SolicitudFixture): boolean {
    const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
    return Boolean(usuario?.permisos.includes('contabilidad.ver_cuentas_internas'))
}

/**
 * B11 (visibilidad por usuario, `listarCajas`): con `contabilidad.ver_cuentas_internas` se ven
 * todas; sin él, una caja con lista solo la ven los de la lista y su cajero.
 */
export function cajasVisibles(cajas: readonly Caja[], solicitud: SolicitudFixture): Caja[] {
    if (verInternas(solicitud)) {
        return [...cajas]
    }
    const yo = solicitud.token ? usuariosPorToken[solicitud.token]?.id : undefined
    return cajas.filter(c => !(c.usuarios ?? []).length || (yo !== undefined && ((c.usuarios ?? []).includes(yo) || c.cajero_id === yo)))
}

const MONTO = /^\d{1,12}(\.\d{1,2})?$/

function fechaGuatemala(momento: string): string {
    return new Date(Date.parse(momento) - 6 * 3_600_000).toISOString().slice(0, 10)
}

export const rutasRecibos: RutasFixture = {
    // `/cajas/ajustes` antes que `/cajas/:id`: gana la primera ruta que coincide.
    /** Como `ConfigurarCajas` (B1/B9): solo lo enviado, con `version` (409 `conflicto_version`). */
    'PUT /api/v1/cajas/ajustes': conPermiso('cajas.configurar', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const empresaId = typeof cuerpo.empresa_id === 'number' ? cuerpo.empresa_id : (empresaActivaDe(solicitud) ?? 1)
        const actual = ajustesDe(empresaId)
        if (cuerpo.version !== actual.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', `Los ajustes de cajas de la empresa ${empresaId} cambiaron en otra sesión; recarga y vuelve a intentar`)
        }
        const errores: { field: string, message: string, rule: string }[] = (['fondo_cobros', 'custodia_tope', 'fondo_caja_chica'] as const)
            .filter(campo => campo in cuerpo && (typeof cuerpo[campo] !== 'string' || !MONTO.test(cuerpo[campo] as string)))
            .map(campo => ({ field: campo, message: 'Monto con hasta 2 decimales, sin comas', rule: 'regex' }))
        const plazo = cuerpo.custodia_plazo_dias
        if (plazo !== undefined && (typeof plazo !== 'number' || !Number.isInteger(plazo) || plazo < 0 || plazo > 30)) {
            errores.push({ field: 'custodia_plazo_dias', message: 'De 0 a 30 días hábiles', rule: 'range' })
        }
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const nuevo: Schema<'AjustesCajas'> = {
            ...actual,
            ...(typeof cuerpo.fondo_cobros === 'string' ? { fondo_cobros: new Decimal(cuerpo.fondo_cobros).toFixed(2) } : {}),
            ...(typeof cuerpo.fondo_caja_chica === 'string' ? { fondo_caja_chica: new Decimal(cuerpo.fondo_caja_chica).toFixed(2) } : {}),
            ...(typeof cuerpo.custodia_tope === 'string' ? { custodia_tope: new Decimal(cuerpo.custodia_tope).toFixed(2) } : {}),
            ...(typeof plazo === 'number' ? { custodia_plazo_dias: plazo } : {}),
            ...(typeof cuerpo.autoentrega === 'boolean' ? { autoentrega: cuerpo.autoentrega } : {}),
            empresa_id: empresaId,
            de_fabrica: false,
            version: actual.version + 1,
            updated_at: ahora(),
        }
        bd.efectivo.ajustes = [...bd.efectivo.ajustes.filter(a => a.empresa_id !== empresaId), nuevo]
        for (const caja of bd.cajas.filter(c => c.empresa_id === empresaId && !c.fondo_fijo)) {
            caja.fondo_fijo_efectivo = caja.tipo === 'gastos' ? nuevo.fondo_caja_chica : nuevo.fondo_cobros
        }
        registrarAccion(solicitud, 'cajas.configurar', { tipo: 'empresa', id: empresaId }, cuerpo)
        return { status: 200, cuerpo: nuevo }
    })),

    /**
     * Como `EditarCaja` (B11): solo lo que se envía, con `version` (409 `conflicto_version`); «con o
     * sin factura» no cambia con un turno abierto (409 `caja_turno_abierto`, decisión 2 del PM, A3).
     */
    'PUT /api/v1/cajas/:id': conPermiso('cajas.editar', conIdempotencia((solicitud) => {
        const caja = bd.cajas.find(c => c.id === idDe(solicitud))
        if (!caja) {
            return noEncontrado('la caja')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (typeof cuerpo.version !== 'number') {
            return datosInvalidos([{ field: 'version', message: 'La versión es obligatoria', rule: 'required' }])
        }
        if (cuerpo.version !== caja.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', `La caja ${caja.id} cambió en otra sesión; recarga y vuelve a intentar`)
        }
        const usuarios = Array.isArray(cuerpo.usuarios) ? cuerpo.usuarios.filter((u): u is number => typeof u === 'number') : undefined
        const desconocido = usuarios?.find(id => !bd.usuarios.some(u => u.id === id))
        if (desconocido !== undefined) {
            return datosInvalidos([{ field: 'usuarios', message: `El usuario ${desconocido} no existe`, rule: 'exists' }])
        }
        const fiscal = typeof cuerpo.fiscal === 'boolean' ? cuerpo.fiscal : undefined
        if (fiscal !== undefined && fiscal !== (caja.fiscal ?? true) && caja.turno_abierto_id !== null) {
            return problemaTipado(409, 'caja_turno_abierto', 'Turno abierto', `La caja ${caja.nombre} tiene un turno abierto: cierra el turno antes de cambiar si da factura`)
        }
        const cajero = 'cajero_id' in cuerpo ? (typeof cuerpo.cajero_id === 'number' ? cuerpo.cajero_id : null) : undefined
        if (cajero === null && caja.tipo === 'gastos') {
            return datosInvalidos([{ field: 'cajero_id', message: 'La caja chica siempre tiene encargado', rule: 'required' }])
        }
        if (fiscal !== undefined) {
            caja.fiscal = fiscal
        }
        if (usuarios !== undefined) {
            caja.usuarios = [...usuarios].sort((a, b) => a - b)
        }
        if (cajero !== undefined) {
            caja.cajero_id = cajero
            caja.cajero_nombre = nombreUsuario(cajero)
        }
        caja.aviso_sin_factura = avisoSinFactura(caja)
        caja.certifica_al_emitir = certificaAlEmitir(caja.empresa_id)
        caja.version += 1
        caja.updated_at = ahora()
        registrarAccion(solicitud, 'cajas.editar', { tipo: 'caja', id: caja.id }, cuerpo)
        return { status: 200, cuerpo: caja }
    })),

    'GET /api/v1/recibos': conPermiso('contabilidad.ver_cuentas_internas', (solicitud) => {
        const desde = solicitud.query.get('desde')
        const hasta = solicitud.query.get('hasta')
        const caja = Number(solicitud.query.get('caja_id')) || null
        const cliente = Number(solicitud.query.get('cliente_id')) || null
        const motivo = solicitud.query.get('motivo')
        if (motivo && motivo !== 'caja_sin_factura' && motivo !== 'cargo_no_facturable') {
            return datosInvalidos([{ field: 'motivo', message: 'Motivo inválido', rule: 'enum' }])
        }
        const filas = deLaEmpresa(bd.recibos, solicitud)
            .filter(r => !desde || fechaGuatemala(r.created_at) >= desde)
            .filter(r => !hasta || fechaGuatemala(r.created_at) <= hasta)
            .filter(r => caja === null || r.caja_id === caja)
            .filter(r => cliente === null || r.cliente_id === cliente)
            .filter(r => !motivo || r.motivo === motivo)
            .sort((a, b) => b.numero - a.numero)
        // Como `listarRecibos` (A3): el resumen cuenta todo el filtro, no solo la página.
        const vigentes = filas.filter(r => !r.anulado)
        const anulados = filas.filter(r => r.anulado)
        const resumen: Schema<'ResumenRecibos'> = {
            total_vigente: vigentes.reduce((s, r) => s.plus(r.monto), new Decimal(0)).toFixed(2),
            anulados: anulados.reduce((s, r) => s.plus(r.monto), new Decimal(0)).toFixed(2),
            cantidad: filas.length,
            cantidad_anulados: anulados.length,
        }
        const cuerpo: Schema<'PaginaRecibos'> = { ...paginar(filas, solicitud), resumen }
        return { status: 200, cuerpo }
    }),

    'GET /api/v1/recibos/:id': conPermiso('contabilidad.ver_cuentas_internas', (solicitud) => {
        const recibo = bd.recibos.find(r => r.id === idDe(solicitud))
        return recibo ? { status: 200, cuerpo: recibo } : noEncontrado('el recibo')
    }),

    'GET /api/v1/pagos/:id/recibo': conPermiso('pagos.ver', (solicitud) => {
        const recibo = bd.recibos.find(r => r.pago_id === idDe(solicitud))
        return recibo ? { status: 200, cuerpo: recibo } : noEncontrado('el recibo del pago')
    }),
}
