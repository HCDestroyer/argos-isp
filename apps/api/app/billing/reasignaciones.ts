import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto, dec, type Dec } from '#ledger/dinero'
import { CUENTAS } from '#ledger/plan_cuentas'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import { sumarAPagado, type FacturaPendiente } from '#billing/cobros'
import { pendienteDe } from '#billing/facturas'
import { revertirDiferencias } from '#billing/diferencias'
import { devolverALaSat, exigirSinPagoMixto } from '#billing/recibos'
import { subirVersionPago } from '#billing/pagos'

/**
 * Desaplicar y reasignar pagos (tableros «Factura, servicio y empresa», aprobados por el PM el 30 nov
 * 2026; pedidos 2 y 3 a la API). Una parte de lo que un pago aplicó a una factura sale de ella y pasa:
 *
 * - al **saldo a favor** del cliente (`destino = saldo_a_favor`): asiento `CxC / Anticipos` del cliente;
 * - a **otra factura** del mismo cliente y empresa (`destino = factura`): el asiento anterior y otro
 *   `Anticipos / CxC` (la parte pasa por el saldo a favor y entra a la otra factura).
 *
 * Nada se edita: la salida es una fila negativa en `billing.pagos_aplicaciones` con su
 * `reasignacion_id` (`billing.pagos_reasignaciones`, solo inserción) y la entrada, una fila positiva. Los
 * asientos llevan origen `pago` con el id del pago: anular el pago después los revierte con todo lo
 * demás del pago. `pagado` y el estado de cada factura se recalculan con `sumarAPagado`.
 *
 * Reglas (422 salvo que se diga): el pago debe estar `registrado` (`pago_no_registrado`), ser del
 * mismo cliente que la factura (`pago_de_tercero`: un pago de terceros se corrige anulándolo) y no
 * llevar retenciones (`pago_con_retencion`); la factura no puede estar castigada (409
 * `factura_castigada`) y el monto no puede pasar lo que el pago le aplicó (`monto_mayor_al_aplicado`).
 * La factura destino: del mismo cliente y empresa, viva y con saldo (`factura_destino_invalida`), sin
 * anulación en proceso (409 `anulacion_en_proceso`), el monto hasta su saldo
 * (`monto_mayor_al_saldo_destino`), y un pago de caja sin factura no pasa a otra factura
 * (`pago_caja_sin_factura`). Al salir dinero de la factura se revierten sus diferencias de cobro y, si
 * estaba fuera de la SAT por una caja sin factura, vuelve a ser un aviso (como al anular el pago).
 *
 * Quien llama bloquea al cliente (`bloquearCliente`) y re-evalúa los servicios.
 */

export type DestinoReasignacion = 'saldo_a_favor' | 'factura'

export interface DatosReasignacion {
    pago_id: number
    factura_id: number
    monto: Dec
    destino: DestinoReasignacion
    factura_destino_id?: number | null
    motivo: string
    origen: 'manual' | 'anulacion_factura'
    anulacion_factura_id?: number | null
}

export interface Reasignacion {
    reasignacion_id: number
    pago_id: number
    empresa_id: number
    cliente_id: number
    factura_origen_id: number
    destino: DestinoReasignacion
    factura_destino_id: number | null
    monto: string
    servicios: number[]
}

interface PagoFila {
    id: number
    empresa_id: number
    cliente_id: number
    estado: string
    retenido: string
    caja_fiscal: boolean | null
    caja_id: number | null
}

interface FacturaFila extends FacturaPendiente {
    estado: string
    tipo: string
}

const COLUMNAS = [
    'id',
    'empresa_id',
    'cliente_id',
    'servicio_id',
    'total',
    'pagado',
    'vencida_en',
    'estado',
    'tipo',
]

/** Lo que el pago tiene aplicado neto a la factura (Σ filas, también las negativas). */
export async function aplicadoNeto(
    cliente: QueryClientContract,
    pagoId: number,
    facturaId: number,
): Promise<Dec> {
    const fila = (await cliente
        .from('billing.pagos_aplicaciones')
        .where({ pago_id: pagoId, factura_id: facturaId })
        .select(cliente.raw('coalesce(sum(monto), 0)::text as monto'))
        .first()) as { monto: string }
    return dec(fila.monto)
}

/** Pagos vigentes con algo aplicado neto a estas facturas, el más antiguo primero. */
export async function pagosAplicadosA(
    cliente: QueryClientContract,
    facturas: number[],
): Promise<
    Array<{
        pago_id: number
        factura_id: number
        monto: string
        pago_monto: string
        metodo: string
        cliente_id: number
    }>
> {
    if (facturas.length === 0) return []
    const filas = (await cliente
        .from('billing.pagos_aplicaciones as a')
        .join('billing.pagos as p', 'p.id', 'a.pago_id')
        .whereIn('a.factura_id', facturas)
        .where('p.estado', 'registrado')
        .groupBy('a.pago_id', 'a.factura_id', 'p.monto', 'p.metodo', 'p.cliente_id')
        .havingRaw('sum(a.monto) > 0')
        .orderBy([
            { column: 'a.pago_id', order: 'asc' },
            { column: 'a.factura_id', order: 'asc' },
        ])
        .select(
            'a.pago_id',
            'a.factura_id',
            'p.metodo',
            'p.cliente_id',
            cliente.raw('sum(a.monto)::text as monto'),
            cliente.raw('p.monto::text as pago_monto'),
        )) as Array<{
        pago_id: number
        factura_id: number
        monto: string
        pago_monto: string
        metodo: string
        cliente_id: number
    }>
    return filas.map((f) => ({
        ...f,
        pago_id: Number(f.pago_id),
        factura_id: Number(f.factura_id),
        cliente_id: Number(f.cliente_id),
        monto: aTexto(f.monto),
        pago_monto: aTexto(f.pago_monto),
    }))
}

async function leerPago(t: Transaccion, pagoId: number): Promise<PagoFila> {
    const pago = (await t.trx
        .from('billing.pagos as p')
        .leftJoin('ledger.cajas as c', 'c.id', 'p.caja_id')
        .where('p.id', pagoId)
        .select(
            'p.id',
            'p.empresa_id',
            'p.cliente_id',
            'p.estado',
            'p.retenido',
            'p.caja_id',
            'c.fiscal as caja_fiscal',
        )
        .first()) as PagoFila | null
    if (!pago) throw new NoEncontrado(`El pago ${pagoId} no existe`)
    return {
        ...pago,
        id: Number(pago.id),
        empresa_id: Number(pago.empresa_id),
        cliente_id: Number(pago.cliente_id),
    }
}

async function leerFactura(t: Transaccion, id: number, campo: string): Promise<FacturaFila> {
    const fila = (await t.trx
        .from('billing.facturas')
        .where('id', id)
        .forUpdate()
        .select(COLUMNAS)
        .first()) as FacturaFila | null
    if (!fila) {
        throw new ValidacionFallida([{ field: campo, message: `La factura ${id} no existe`, rule: 'exists' }])
    }
    return fila
}

/**
 * Mueve `monto` de lo que el pago aplicó a la factura hacia el saldo a favor o hacia otra factura,
 * con sus filas, asientos y el evento `pago.reasignado`.
 */
export async function reasignarAplicacion(t: Transaccion, datos: DatosReasignacion): Promise<Reasignacion> {
    const monto = datos.monto
    if (monto.lte(0) || monto.decimalPlaces() > 2) {
        throw new ValidacionFallida([
            { field: 'monto', message: 'El monto debe ser mayor que 0 y a centavos', rule: 'monto' },
        ])
    }
    const motivo = datos.motivo.trim()
    const pago = await leerPago(t, datos.pago_id)
    exigirAccesoEmpresa(t.ctx, pago.empresa_id)
    if (pago.estado !== 'registrado') {
        throw new ReglaNegocio(`El pago ${pago.id} no está registrado (${pago.estado})`, 'pago_no_registrado')
    }
    if (dec(pago.retenido).gt(0)) {
        throw new ReglaNegocio(
            `El pago ${pago.id} lleva constancias de retención: se corrige anulando el pago`,
            'pago_con_retencion',
        )
    }
    const factura = await leerFactura(t, datos.factura_id, 'factura_id')
    if (Number(factura.cliente_id) !== pago.cliente_id) {
        throw new ReglaNegocio(
            `El pago ${pago.id} es de otro cliente (pago de terceros): se corrige anulando el pago`,
            'pago_de_tercero',
        )
    }
    if (factura.estado === 'castigada') {
        throw new Conflicto(
            `La factura ${factura.id} está castigada`,
            'factura_castigada',
            'Factura castigada',
        )
    }
    const aplicado = await aplicadoNeto(t.trx, pago.id, factura.id)
    if (monto.gt(aplicado)) {
        throw new ReglaNegocio(
            `El pago ${pago.id} solo tiene aplicado Q${aTexto(aplicado)} a la factura ${factura.id}`,
            'monto_mayor_al_aplicado',
            [{ field: 'monto', message: `Hasta Q${aTexto(aplicado)}`, rule: 'monto_mayor_al_aplicado' }],
        )
    }

    let destino: FacturaFila | null = null
    if (datos.destino === 'factura') {
        const destinoId = datos.factura_destino_id ?? 0
        if (destinoId === factura.id) {
            throw new ReglaNegocio(
                'La factura destino es la misma de la que sale el pago',
                'factura_destino_invalida',
            )
        }
        destino = await leerFactura(t, destinoId, 'factura_destino_id')
        if (
            Number(destino.cliente_id) !== pago.cliente_id ||
            Number(destino.empresa_id) !== pago.empresa_id ||
            !['emitida', 'parcial', 'vencida'].includes(destino.estado)
        ) {
            throw new ReglaNegocio(
                `La factura ${destino.id} no es una factura con saldo del mismo cliente y empresa`,
                'factura_destino_invalida',
                [
                    {
                        field: 'factura_destino_id',
                        message: 'Factura sin saldo o de otro cliente o empresa',
                        rule: 'factura_destino_invalida',
                    },
                ],
            )
        }
        const enAnulacion = await t.trx
            .from('fiscal.dte')
            .where('documento_id', destino.id)
            .where('documento_tipo', destino.tipo === 'mora' ? 'nota_debito' : 'factura')
            .where('estado', 'anulacion_pendiente')
            .first()
        if (enAnulacion) {
            throw new Conflicto(
                `La anulación del DTE de la factura ${destino.id} está pendiente: no admite pagos`,
                'anulacion_en_proceso',
                'Anulación en proceso',
            )
        }
        const saldo = pendienteDe(destino)
        if (monto.gt(saldo)) {
            throw new ReglaNegocio(
                `La factura ${destino.id} solo debe Q${aTexto(saldo)}`,
                'monto_mayor_al_saldo_destino',
                [
                    {
                        field: 'monto',
                        message: `Hasta Q${aTexto(saldo)}`,
                        rule: 'monto_mayor_al_saldo_destino',
                    },
                ],
            )
        }
        if (pago.caja_fiscal === false) {
            throw new ReglaNegocio(
                `El pago ${pago.id} se cobró en una caja sin factura: no pasa a otra factura (déjalo como saldo a favor)`,
                'pago_caja_sin_factura',
            )
        }
    }

    // sale dinero de la factura: sus diferencias de cobro y su paso fuera de la SAT dejan de valer
    const motivoLargo = `reasignación del pago ${pago.id}: ${motivo}`
    await revertirDiferencias(t, [factura.id], motivoLargo)
    await devolverALaSat(t, pago.id, [factura.id], motivoLargo)

    // el pago cambió: quien lo veía con la versión anterior recibe 409 `pago_cambiado`
    await subirVersionPago(t.trx, pago.id)
    const [fila] = (await t.trx
        .insertQuery()
        .table('billing.pagos_reasignaciones')
        .insert({
            empresa_id: pago.empresa_id,
            pago_id: pago.id,
            cliente_id: pago.cliente_id,
            factura_origen_id: factura.id,
            destino: datos.destino,
            factura_destino_id: destino?.id ?? null,
            monto: aTexto(monto),
            motivo,
            origen: datos.origen,
            anulacion_factura_id: datos.anulacion_factura_id ?? null,
            creado_por: usuarioDelActor(t.ctx.actor),
        })
        .returning('id')) as Array<{ id: number }>
    const reasignacionId = Number(fila!.id)

    await t.trx
        .insertQuery()
        .table('billing.pagos_aplicaciones')
        .insert({
            pago_id: pago.id,
            factura_id: factura.id,
            monto: aTexto(monto.negated()),
            reasignacion_id: reasignacionId,
        })
    const antesOrigen = { estado: factura.estado, pagado: factura.pagado }
    const estadoOrigen = await sumarAPagado(t.trx, factura, monto.negated())
    await t.registrarCambios({ tipo: 'factura', id: factura.id }, antesOrigen, {
        estado: estadoOrigen,
        pagado: factura.pagado,
    })
    await new RegistrarAsiento().execute(
        {
            empresa_id: pago.empresa_id,
            descripcion: `Pago ${pago.id}: sale Q${aTexto(monto)} de la factura ${factura.id} al saldo a favor · ${motivo}`,
            origen_tipo: 'pago',
            origen_id: pago.id,
            movimientos: [
                { cuenta: CUENTAS.CXC_CLIENTES, debe: aTexto(monto), cliente_id: pago.cliente_id },
                { cuenta: CUENTAS.ANTICIPOS_CLIENTES, haber: aTexto(monto), cliente_id: pago.cliente_id },
            ],
        },
        t.ctx,
        { trx: t.trx },
    )

    if (destino) {
        await exigirSinPagoMixto(t.trx, { pago_id: pago.id, caja_fiscal: true, facturas: [destino.id] })
        await t.trx
            .insertQuery()
            .table('billing.pagos_aplicaciones')
            .insert({
                pago_id: pago.id,
                factura_id: destino.id,
                monto: aTexto(monto),
                reasignacion_id: reasignacionId,
            })
        const antesDestino = { estado: destino.estado, pagado: destino.pagado }
        const estadoDestino = await sumarAPagado(t.trx, destino, monto)
        await t.registrarCambios({ tipo: 'factura', id: destino.id }, antesDestino, {
            estado: estadoDestino,
            pagado: destino.pagado,
        })
        await new RegistrarAsiento().execute(
            {
                empresa_id: pago.empresa_id,
                descripcion: `Pago ${pago.id}: entra Q${aTexto(monto)} a la factura ${destino.id} (viene de la factura ${factura.id}) · ${motivo}`,
                origen_tipo: 'pago',
                origen_id: pago.id,
                movimientos: [
                    { cuenta: CUENTAS.ANTICIPOS_CLIENTES, debe: aTexto(monto), cliente_id: pago.cliente_id },
                    { cuenta: CUENTAS.CXC_CLIENTES, haber: aTexto(monto), cliente_id: pago.cliente_id },
                ],
            },
            t.ctx,
            { trx: t.trx },
        )
    }

    const servicios = [
        ...new Set(
            [factura.servicio_id, destino?.servicio_id ?? null]
                .filter((s): s is number => s !== null && s !== undefined)
                .map(Number),
        ),
    ]
    await t.emit('pago.reasignado', {
        reasignacion_id: reasignacionId,
        pago_id: pago.id,
        empresa_id: pago.empresa_id,
        cliente_id: pago.cliente_id,
        factura_origen_id: factura.id,
        destino: datos.destino,
        factura_destino_id: destino?.id ?? null,
        facturas: destino ? [factura.id, destino.id] : [factura.id],
        monto: aTexto(monto),
        motivo,
        origen: datos.origen,
        anulacion_factura_id: datos.anulacion_factura_id ?? null,
        servicios,
    })
    return {
        reasignacion_id: reasignacionId,
        pago_id: pago.id,
        empresa_id: pago.empresa_id,
        cliente_id: pago.cliente_id,
        factura_origen_id: factura.id,
        destino: datos.destino,
        factura_destino_id: destino?.id ?? null,
        monto: aTexto(monto),
        servicios,
    }
}

/** Reasignaciones de un pago (para `GET /pagos/:id`). */
export async function reasignacionesDePago(cliente: QueryClientContract, pagoId: number) {
    const filas = (await cliente
        .from('billing.pagos_reasignaciones')
        .where('pago_id', pagoId)
        .orderBy('id', 'asc')
        .select(
            'id',
            'factura_origen_id',
            'destino',
            'factura_destino_id',
            'monto',
            'motivo',
            'origen',
            'anulacion_factura_id',
            'creado_por',
            'created_at',
        )) as Array<Record<string, unknown>>
    return filas.map((f) => ({
        ...f,
        id: Number(f.id),
        factura_origen_id: Number(f.factura_origen_id),
        factura_destino_id: f.factura_destino_id === null ? null : Number(f.factura_destino_id),
        anulacion_factura_id: f.anulacion_factura_id === null ? null : Number(f.anulacion_factura_id),
        creado_por: f.creado_por === null ? null : Number(f.creado_por),
        monto: aTexto(String(f.monto)),
    }))
}
