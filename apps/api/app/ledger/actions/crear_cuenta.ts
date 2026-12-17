import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { exigirEmpresaActiva, resolverEmpresaActiva } from '#core/empresas'
import { verCuenta } from '#ledger/consultas'
import { CODIGOS_RESERVADOS_PAQUETE } from '#ledger/plan_cuentas'

/**
 * `libro.crear_cuenta` (`POST /libro/cuentas`). B7 del plan de contabilidad (decisión 11 del PM:
 * contabilidad crea subcuentas; se desactivan, no se borran): una cuenta de gasto o de ingreso nueva
 * dentro de un grupo del plan (p. ej. «5.2 Gastos de operación» → `5.2.08 Mantenimiento de torres`).
 *
 * - El padre es una cuenta de **agrupación** (no imputable) de tipo `gasto` o `ingreso`, ni interna
 *   (B11) ni la raíz (`4`, `5`): 422 `padre_no_admite_subcuentas`.
 * - Código = el del padre + el siguiente número libre de dos dígitos (sin usar `99`, que es «Otros»,
 *   ni los reservados del paquete fiscal: `4.1.97` cable y `4.1.98` IPTV, `CODIGOS_RESERVADOS_PAQUETE`);
 *   422 `sin_numeros_libres` si ya no hay.
 * - La cuenta es de la empresa activa (`empresa_id`): las otras empresas no la ven. Es imputable, del
 *   tipo del padre, sin auxiliar; `categoria_fiscal` opcional (solo en gastos).
 * - Nombre único entre las cuentas del padre visibles para la empresa (409 `cuenta_duplicada`).
 * - Diff en `audit.cambios` (`cuenta`).
 */

export interface EntradaCrearCuenta {
    padre_id: number
    nombre: string
    empresa_id?: number | null
    categoria_fiscal?: string | null
}

/** Mismo lock que las subcuentas de cajas y bancos: numeración sin carreras. */
const LOCK_SUBCUENTAS = 3005

export default class CrearCuenta extends DomainAction<
    EntradaCrearCuenta,
    Awaited<ReturnType<typeof verCuenta>>
> {
    readonly nombre = 'libro.crear_cuenta'

    protected async handle(input: EntradaCrearCuenta, t: Transaccion) {
        const nombre = input.nombre?.trim() ?? ''
        if (nombre.length < 3) {
            throw new ValidacionFallida([
                { field: 'nombre', message: 'Al menos 3 letras', rule: 'minLength' },
            ])
        }
        let empresaId: number
        if (input.empresa_id) {
            await exigirEmpresaActiva(t.trx, input.empresa_id)
            empresaId = input.empresa_id
        } else {
            empresaId = await resolverEmpresaActiva(t.ctx, t.trx)
        }
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)

        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?)', [LOCK_SUBCUENTAS])
        const padre = (await t.trx
            .from('ledger.cuentas')
            .where('id', input.padre_id)
            .select('id', 'codigo', 'nombre', 'tipo', 'imputable', 'interna', 'activa', 'pais', 'empresa_id')
            .first()) as {
            id: number
            codigo: string
            nombre: string
            tipo: string
            imputable: boolean
            interna: boolean
            activa: boolean
            pais: string
            empresa_id: number | null
        } | null
        if (!padre) throw new NoEncontrado(`La cuenta ${input.padre_id} no existe`)
        if (
            padre.imputable ||
            padre.interna ||
            !padre.activa ||
            !['gasto', 'ingreso'].includes(padre.tipo) ||
            !padre.codigo.includes('.') ||
            (padre.empresa_id !== null && Number(padre.empresa_id) !== empresaId)
        ) {
            throw new ReglaNegocio(
                `${padre.codigo} ${padre.nombre} no admite subcuentas: el padre es un grupo activo de gastos o ingresos (p. ej. 5.2 o 4.1)`,
                'padre_no_admite_subcuentas',
            )
        }
        const categoria = input.categoria_fiscal ?? null
        if (categoria !== null && padre.tipo !== 'gasto') {
            throw new ValidacionFallida([
                {
                    field: 'categoria_fiscal',
                    message: 'Solo las cuentas de gasto llevan categoría fiscal',
                    rule: 'no_aplica',
                },
            ])
        }

        const hermanas = (await t.trx
            .from('ledger.cuentas')
            .where('padre_id', padre.id)
            .select('codigo', 'nombre', 'empresa_id')) as Array<{
            codigo: string
            nombre: string
            empresa_id: number | null
        }>
        const repetida = hermanas.find(
            (h) =>
                (h.empresa_id === null || Number(h.empresa_id) === empresaId) &&
                h.nombre.trim().toLocaleLowerCase('es') === nombre.toLocaleLowerCase('es'),
        )
        if (repetida) {
            throw new Conflicto(
                `Ya existe ${repetida.codigo} ${repetida.nombre} en ${padre.codigo}`,
                'cuenta_duplicada',
                'Cuenta duplicada',
            )
        }
        const usados = new Set(
            hermanas.map((h) => Number(h.codigo.slice(padre.codigo.length + 1))).filter(Number.isFinite),
        )
        // los códigos que reserva el paquete fiscal (cable e IPTV en 4.1) no se dan a una subcuenta
        const reservado = (n: number) =>
            `${padre.codigo}.${String(n).padStart(2, '0')}` in CODIGOS_RESERVADOS_PAQUETE
        let numero = 1
        while (numero < 99 && (usados.has(numero) || reservado(numero))) numero++
        if (numero >= 99) {
            throw new ReglaNegocio(
                `${padre.codigo} ya no tiene números libres para subcuentas`,
                'sin_numeros_libres',
            )
        }
        const codigo = `${padre.codigo}.${String(numero).padStart(2, '0')}`
        const [fila] = (await t.trx
            .insertQuery()
            .table('ledger.cuentas')
            .insert({
                codigo,
                nombre,
                tipo: padre.tipo,
                padre_id: padre.id,
                imputable: true,
                auxiliar_cliente: false,
                empresa_id: empresaId,
                pais: padre.pais,
                categoria_fiscal: categoria,
            })
            .returning('id')) as Array<{ id: number }>
        const id = Number(fila!.id)
        t.fijarEntidad('cuenta', id)
        await t.registrarCambios({ tipo: 'cuenta', id }, null, {
            codigo,
            nombre,
            tipo: padre.tipo,
            padre_id: padre.id,
            empresa_id: empresaId,
            categoria_fiscal: categoria,
            activa: true,
        })
        return verCuenta(id, t.trx)
    }
}
