import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto, dec, tieneCentavosExactos } from '#ledger/dinero'
import { fechaValida, hoyGuatemala } from '#ledger/fechas'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { resolverOrigenEgreso, type MetodoEgreso } from '#ledger/egresos'
import { exigirSalidaDeCaja } from '#ledger/caja_chica'
import { verProveedor } from '#ledger/proveedores'
import { verAnticipoProveedor, type AnticipoProveedorVista } from '#ledger/anticipos_proveedores'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'

/**
 * `compras.registrar_anticipo` (`POST /anticipos-proveedores`; B8 del plan de contabilidad): dinero
 * que se le paga a un proveedor antes de su factura (tránsito de internet, postes).
 *
 * - De dónde sale: caja (con su turno abierto: baja el esperado del cierre), banco del libro o
 *   cuenta bancaria propia, igual que un pago a proveedor y con sus mismas reglas (la caja chica no
 *   paga proveedores; 422 `cuenta_de_otra_empresa`).
 * - Asiento `anticipo_proveedor`: `1.1.16 Anticipos a proveedores (proveedor) / Caja | Banco`.
 * - Se aplica después a sus compras al crédito (`compras.aplicar_anticipo`). Evento
 *   `anticipo_proveedor.registrado`.
 */

export interface EntradaRegistrarAnticipoProveedor {
    proveedor_id: number
    monto: string
    metodo: MetodoEgreso
    caja_id?: number | null
    banco_id?: number | null
    cuenta_bancaria_id?: number | null
    fecha?: string | null
    referencia?: string | null
    descripcion?: string | null
}

export default class RegistrarAnticipoProveedor extends DomainAction<
    EntradaRegistrarAnticipoProveedor,
    AnticipoProveedorVista
> {
    readonly nombre = 'compras.registrar_anticipo'

    protected async handle(
        input: EntradaRegistrarAnticipoProveedor,
        t: Transaccion,
    ): Promise<AnticipoProveedorVista> {
        const errores: ErrorCampo[] = []
        const monto = dec(input.monto)
        if (monto.lte(0) || !tieneCentavosExactos(monto)) {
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

        const proveedor = await verProveedor(input.proveedor_id, t.trx)
        const empresaId = proveedor.empresa_id
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        const origen = await resolverOrigenEgreso(t.trx, t.ctx, input)
        if (origen.empresa_id !== empresaId) {
            throw new ValidacionFallida([
                {
                    field:
                        input.metodo === 'caja'
                            ? 'caja_id'
                            : input.metodo === 'banco'
                              ? 'banco_id'
                              : 'cuenta_bancaria_id',
                    message: `El anticipo sale de la empresa ${origen.empresa_id} y el proveedor es de la empresa ${empresaId}`,
                    rule: 'cuenta_de_otra_empresa',
                },
            ])
        }
        if (origen.caja_id !== null) await exigirSalidaDeCaja(t.trx, origen.caja_id, monto, 'pago_proveedor')

        const [fila] = (await t.trx
            .insertQuery()
            .table('ledger.anticipos_proveedores')
            .insert({
                empresa_id: empresaId,
                proveedor_id: proveedor.id,
                fecha,
                metodo: input.metodo,
                caja_id: origen.caja_id,
                turno_id: origen.turno_id,
                banco_id: origen.banco_id,
                cuenta_bancaria_id: origen.cuenta_bancaria_id,
                cuenta_id: origen.cuenta_id,
                monto: aTexto(monto),
                referencia: input.referencia?.trim() || null,
                descripcion: input.descripcion?.trim() || null,
                registrado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        const anticipoId = Number(fila!.id)
        t.fijarEntidad('anticipo_proveedor', anticipoId)

        await new RegistrarAsiento().execute(
            {
                empresa_id: empresaId,
                fecha,
                descripcion:
                    `Anticipo ${anticipoId} a ${proveedor.nombre} · ${origen.nombre}` +
                    (input.referencia?.trim() ? ` · ref. ${input.referencia.trim()}` : ''),
                origen_tipo: 'anticipo_proveedor',
                origen_id: anticipoId,
                movimientos: [
                    {
                        cuenta: CUENTAS_GT.ANTICIPOS_PROVEEDORES,
                        debe: aTexto(monto),
                        proveedor_id: proveedor.id,
                    },
                    { cuenta: origen.cuenta_id, haber: aTexto(monto) },
                ],
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.emit('anticipo_proveedor.registrado', {
            anticipo_id: anticipoId,
            empresa_id: empresaId,
            proveedor_id: proveedor.id,
            monto: aTexto(monto),
            metodo: input.metodo,
            cuenta_id: origen.cuenta_id,
        })
        return verAnticipoProveedor(anticipoId, t.trx)
    }
}
