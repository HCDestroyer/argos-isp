import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado, Problema, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { CERO, aTexto, dec, tieneCentavosExactos, type Dec } from '#ledger/dinero'
import { fechaValida, hoyGuatemala } from '#ledger/fechas'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { comprasPendientes } from '#ledger/pagos_proveedores'
import {
    saldoAnticipo,
    verAnticipoProveedor,
    type AnticipoProveedorVista,
} from '#ledger/anticipos_proveedores'
import { LOCK_COMPRA } from '#ledger/actions/registrar_pago_proveedor'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'

/**
 * `compras.aplicar_anticipo` (`POST /anticipos-proveedores/:id/aplicar`; B8): usa el saldo de un
 * anticipo para cubrir compras al crédito del mismo proveedor, total o parcialmente.
 *
 * - Sin `monto`, aplica todo lo que pueda (el menor entre el saldo del anticipo y lo pendiente). Con
 *   `monto`, no pasa del saldo del anticipo (422 `aplicacion_excede_anticipo`) ni de lo pendiente
 *   (422 `aplicacion_excede_pendiente`).
 * - Orden: las `compras` pedidas y luego la más antigua por vencimiento (igual que un pago).
 * - Una fila y un asiento `aplicacion_anticipo` por compra: `2.1.03 Proveedores / 1.1.16 Anticipos
 *   a proveedores`, los dos con el proveedor. Fecha: la pedida o hoy; nunca antes del anticipo ni de
 *   la compra (422 `aplicacion_anterior`).
 * - 409 `anticipo_anulado`; 422 `anticipo_sin_saldo`, `proveedor_sin_compras`. Evento
 *   `anticipo_proveedor.aplicado`.
 */

export interface EntradaAplicarAnticipoProveedor {
    anticipo_id: number
    monto?: string | null
    compras?: number[] | null
    fecha?: string | null
}

/** Lock por anticipo: sus aplicaciones y su anulación no corren a la vez. */
export const LOCK_ANTICIPO = 3021

export default class AplicarAnticipoProveedor extends DomainAction<
    EntradaAplicarAnticipoProveedor,
    AnticipoProveedorVista
> {
    readonly nombre = 'compras.aplicar_anticipo'

    protected async handle(
        input: EntradaAplicarAnticipoProveedor,
        t: Transaccion,
    ): Promise<AnticipoProveedorVista> {
        t.fijarEntidad('anticipo_proveedor', input.anticipo_id)
        const anticipo = (await t.trx
            .from('ledger.anticipos_proveedores as ap')
            .join('ledger.proveedores as p', 'p.id', 'ap.proveedor_id')
            .where('ap.id', input.anticipo_id)
            .select(
                'ap.id',
                'ap.empresa_id',
                'ap.proveedor_id',
                'p.nombre as proveedor_nombre',
                t.trx.raw(`to_char(ap.fecha, 'YYYY-MM-DD') as fecha`),
            )
            .first()) as {
            id: number
            empresa_id: number
            proveedor_id: number
            proveedor_nombre: string
            fecha: string
        } | null
        if (!anticipo) throw new NoEncontrado(`El anticipo a proveedor ${input.anticipo_id} no existe`)
        const empresaId = Number(anticipo.empresa_id)
        const proveedorId = Number(anticipo.proveedor_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)

        const errores: ErrorCampo[] = []
        const pedido = input.monto === undefined || input.monto === null ? null : dec(input.monto)
        if (pedido !== null && (pedido.lte(0) || !tieneCentavosExactos(pedido))) {
            errores.push({
                field: 'monto',
                message: 'El monto debe ser mayor que 0 con hasta 2 decimales',
                rule: 'monto',
            })
        }
        const hoy = hoyGuatemala()
        const fecha = input.fecha ? fechaValida(input.fecha) : hoy
        if (fecha > hoy) {
            errores.push({ field: 'fecha', message: 'La fecha no puede ser futura', rule: 'futuro' })
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)

        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCK_ANTICIPO, anticipo.id])
        const anulado = await t.trx
            .from('ledger.anticipos_proveedores_anulaciones')
            .where('anticipo_id', anticipo.id)
            .first()
        if (anulado) {
            throw new Conflicto(
                `El anticipo ${anticipo.id} está anulado`,
                'anticipo_anulado',
                'Anticipo anulado',
            )
        }
        if (fecha < anticipo.fecha) {
            throw new Problema(
                422,
                'aplicacion_anterior',
                'Aplicación anterior al anticipo',
                `El anticipo ${anticipo.id} es del ${anticipo.fecha}: no se aplica el ${fecha}`,
                [
                    {
                        field: 'fecha',
                        message: `El anticipo es del ${anticipo.fecha}`,
                        rule: 'aplicacion_anterior',
                    },
                ],
            )
        }

        const pendientes = await comprasPendientes(t.trx, proveedorId)
        const pedidas = input.compras ?? []
        for (const [i, compraId] of pedidas.entries()) {
            if (!pendientes.some((c) => c.id === compraId)) {
                throw new ValidacionFallida([
                    {
                        field: `compras.${i}`,
                        message: `La compra ${compraId} no es una compra al crédito con saldo de ${anticipo.proveedor_nombre}`,
                        rule: 'compra_sin_saldo',
                    },
                ])
            }
        }
        const orden = [
            ...pedidas.map((id) => pendientes.find((c) => c.id === id)!),
            ...pendientes.filter((c) => !pedidas.includes(c.id)),
        ]
        for (const compra of orden) {
            await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCK_COMPRA, compra.id])
        }
        const vigentes = await comprasPendientes(t.trx, proveedorId)
        const saldoDe = new Map(vigentes.map((c) => [c.id, c.saldo]))
        const pendienteTotal = vigentes.reduce((s, c) => s.plus(c.saldo), CERO)
        const disponible = await saldoAnticipo(t.trx, anticipo.id)
        if (disponible.lte(0)) {
            throw new Problema(
                422,
                'anticipo_sin_saldo',
                'Anticipo sin saldo',
                `El anticipo ${anticipo.id} ya está aplicado completo`,
            )
        }
        if (pendienteTotal.lte(0)) {
            throw new Problema(
                422,
                'proveedor_sin_compras',
                'Sin compras por pagar',
                `${anticipo.proveedor_nombre} no tiene compras al crédito con saldo: registra primero su factura`,
            )
        }
        if (pedido !== null && pedido.gt(disponible)) {
            throw new Problema(
                422,
                'aplicacion_excede_anticipo',
                'Más que el saldo del anticipo',
                `Al anticipo ${anticipo.id} le quedan Q${aTexto(disponible)}; no se aplican Q${aTexto(pedido)}`,
                [
                    {
                        field: 'monto',
                        message: `Saldo: Q${aTexto(disponible)}`,
                        rule: 'aplicacion_excede_anticipo',
                    },
                ],
            )
        }
        if (pedido !== null && pedido.gt(pendienteTotal)) {
            throw new Problema(
                422,
                'aplicacion_excede_pendiente',
                'Más que lo pendiente',
                `${anticipo.proveedor_nombre} tiene Q${aTexto(pendienteTotal)} pendientes; no se aplican Q${aTexto(pedido)}`,
                [
                    {
                        field: 'monto',
                        message: `Pendiente: Q${aTexto(pendienteTotal)}`,
                        rule: 'aplicacion_excede_pendiente',
                    },
                ],
            )
        }
        const monto = pedido ?? (disponible.lt(pendienteTotal) ? disponible : pendienteTotal)

        const aplicaciones: Array<{ compra_id: number; monto: Dec }> = []
        let restante = monto
        for (const compra of orden) {
            if (restante.lte(0)) break
            const saldo = saldoDe.get(compra.id) ?? CERO
            if (saldo.lte(0)) continue
            const usar = saldo.lt(restante) ? saldo : restante
            aplicaciones.push({ compra_id: compra.id, monto: usar })
            restante = restante.minus(usar)
        }
        const anteriores = aplicaciones
            .map((a) => vigentes.find((c) => c.id === a.compra_id)!)
            .filter((c) => fecha < c.fecha)
        if (anteriores.length > 0) {
            throw new Problema(
                422,
                'aplicacion_anterior',
                'Aplicación anterior a la compra',
                `La aplicación del ${fecha} cubriría compras posteriores: ${anteriores.map((c) => `${c.id} (${c.fecha})`).join(', ')}`,
                anteriores.map((c) => ({
                    field: 'fecha',
                    message: `La compra ${c.id} es del ${c.fecha}`,
                    rule: 'aplicacion_anterior',
                })),
            )
        }

        const hechas: Array<{ aplicacion_id: number; compra_id: number; monto: string }> = []
        for (const a of aplicaciones) {
            const [fila] = (await t.trx
                .insertQuery()
                .table('ledger.anticipos_proveedores_aplicaciones')
                .insert({
                    anticipo_id: anticipo.id,
                    compra_id: a.compra_id,
                    fecha,
                    monto: aTexto(a.monto),
                    registrado_por: usuarioDelActor(t.ctx.actor),
                })
                .returning('id')) as Array<{ id: number }>
            const aplicacionId = Number(fila!.id)
            await new RegistrarAsiento().execute(
                {
                    empresa_id: empresaId,
                    fecha,
                    descripcion: `Anticipo ${anticipo.id} de ${anticipo.proveedor_nombre} aplicado a la compra ${a.compra_id}`,
                    origen_tipo: 'aplicacion_anticipo',
                    origen_id: aplicacionId,
                    movimientos: [
                        { cuenta: CUENTAS_GT.PROVEEDORES, debe: aTexto(a.monto), proveedor_id: proveedorId },
                        {
                            cuenta: CUENTAS_GT.ANTICIPOS_PROVEEDORES,
                            haber: aTexto(a.monto),
                            proveedor_id: proveedorId,
                        },
                    ],
                },
                t.ctx,
                { trx: t.trx },
            )
            hechas.push({ aplicacion_id: aplicacionId, compra_id: a.compra_id, monto: aTexto(a.monto) })
        }
        await t.emit('anticipo_proveedor.aplicado', {
            anticipo_id: Number(anticipo.id),
            empresa_id: empresaId,
            proveedor_id: proveedorId,
            monto: aTexto(monto),
            aplicaciones: hechas,
            saldo: aTexto(disponible.minus(monto)),
        })
        return verAnticipoProveedor(Number(anticipo.id), t.trx)
    }
}
