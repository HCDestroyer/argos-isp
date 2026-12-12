import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, ReglaNegocio } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto, dec } from '#ledger/dinero'
import { verCuenta } from '#ledger/consultas'

/**
 * `libro.desactivar_cuenta` (`POST /libro/cuentas/:id/desactivar`) y, con `activar: true`,
 * `libro.reactivar_cuenta` (`POST /libro/cuentas/:id/reactivar`). B7 del plan de contabilidad
 * (decisión 11 del PM): las subcuentas creadas por contabilidad se desactivan, nunca se borran.
 *
 * - Solo subcuentas de una empresa de tipo gasto o ingreso (las que crea `libro.crear_cuenta`); las
 *   del plan común las usa el sistema: 422 `cuenta_del_sistema`.
 * - Desactivar exige saldo cero (el cierre del ejercicio la deja en cero; una cuenta inactiva no
 *   recibe movimientos, ni el del cierre ni un reverso): 409 `cuenta_con_saldo`. 409
 *   `cuenta_inactiva` / `cuenta_activa` si ya estaba así.
 * - Una cuenta inactiva se sigue viendo en el plan y en los reportes; solo no recibe asientos.
 * - `version` (409 `conflicto_version`) y diff en `audit.cambios` (`cuenta`, `activa`).
 */

export interface EntradaDesactivarCuenta {
    cuenta_id: number
    motivo?: string | null
    version?: number | null
}

abstract class CambiarActivaCuenta extends DomainAction<
    EntradaDesactivarCuenta,
    Awaited<ReturnType<typeof verCuenta>>
> {
    protected abstract readonly activar: boolean

    protected async handle(input: EntradaDesactivarCuenta, t: Transaccion) {
        t.fijarEntidad('cuenta', input.cuenta_id)
        const cuenta = (await t.trx
            .from('ledger.cuentas')
            .where('id', input.cuenta_id)
            .forUpdate()
            .select('id', 'codigo', 'nombre', 'tipo', 'empresa_id', 'activa', 'version')
            .first()) as {
            id: number
            codigo: string
            nombre: string
            tipo: string
            empresa_id: number | null
            activa: boolean
            version: number
        } | null
        if (!cuenta) throw new NoEncontrado(`La cuenta ${input.cuenta_id} no existe`)
        if (cuenta.empresa_id === null || !['gasto', 'ingreso'].includes(cuenta.tipo)) {
            throw new ReglaNegocio(
                `${cuenta.codigo} ${cuenta.nombre} es del plan común o no es de gasto ni de ingreso: no se desactiva`,
                'cuenta_del_sistema',
            )
        }
        const empresaId = Number(cuenta.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        if (input.version !== undefined && input.version !== null && input.version !== cuenta.version) {
            throw new Conflicto(
                `La cuenta ${cuenta.codigo} cambió (versión ${cuenta.version})`,
                'conflicto_version',
                'Conflicto de versión',
            )
        }
        if (cuenta.activa === this.activar) {
            throw new Conflicto(
                `La cuenta ${cuenta.codigo} ya está ${this.activar ? 'activa' : 'inactiva'}`,
                this.activar ? 'cuenta_activa' : 'cuenta_inactiva',
                this.activar ? 'Cuenta activa' : 'Cuenta inactiva',
            )
        }
        if (!this.activar) {
            const fila = (await t.trx
                .from('ledger.movimientos')
                .where('cuenta_id', cuenta.id)
                .select(t.trx.raw('coalesce(sum(debe - haber), 0)::text as saldo'))
                .first()) as { saldo: string }
            if (!dec(fila.saldo).isZero()) {
                throw new Conflicto(
                    `La cuenta ${cuenta.codigo} tiene saldo Q${aTexto(dec(fila.saldo).abs())}: se desactiva después del cierre del ejercicio`,
                    'cuenta_con_saldo',
                    'Cuenta con saldo',
                )
            }
        }
        await t.trx
            .from('ledger.cuentas')
            .where('id', cuenta.id)
            .update({ activa: this.activar, version: cuenta.version + 1, updated_at: new Date() })
        await t.registrarCambios(
            { tipo: 'cuenta', id: cuenta.id },
            { activa: cuenta.activa },
            { activa: this.activar },
        )
        return verCuenta(cuenta.id, t.trx)
    }
}

export default class DesactivarCuenta extends CambiarActivaCuenta {
    readonly nombre = 'libro.desactivar_cuenta'
    protected readonly activar = false
}

export class ReactivarCuenta extends CambiarActivaCuenta {
    readonly nombre = 'libro.reactivar_cuenta'
    protected readonly activar = true
}
