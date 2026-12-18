import type { Transaccion } from '#shared/domain_action'
import { Prohibido, ValidacionFallida } from '#shared/errores'
import { resolverEmpresaActiva } from '#core/empresas'
import AsignarCuentasIngreso, {
    type ReferenciaCuenta,
    type ResultadoAsignarCuentas,
} from '#billing/actions/asignar_cuentas_ingreso'
import type { Componente } from '#billing/cuentas_ingreso'

/**
 * `cuenta_ingreso` en el `POST`/`PUT` de planes y adicionales (pedido de A3 del 16 dic,
 * `contratos/cuentas-ingreso.md` §3): la cuenta de ingreso propia se guarda en la misma transacción
 * que el plan o el adicional, con `AsignarCuentasIngreso` (A3) como acción anidada.
 *
 * - `cuenta_id`: la del adicional o la del componente principal del plan (internet si lo trae; si no,
 *   su único componente). null = «usar la de siempre».
 * - `componentes[]` (solo planes; en combos, una por componente): `{ componente, cuenta_id }`.
 * - `empresa_id` (solo planes, que son compartidos): la empresa de la asignación; por defecto la activa.
 *   El adicional usa siempre la suya.
 */
export interface CuentaIngresoFormulario {
    empresa_id?: number | null
    cuenta_id?: number | null
    componentes?: Array<{ componente: Componente; cuenta_id: number | null }>
}

interface Opciones {
    ambito: 'plan' | 'adicional'
    referenciaId: number
    /** empresa del adicional; en planes, null (se toma de la entrada o la activa) */
    empresaId: number | null
    /** componentes del plan ya guardado (en adicionales, vacío) */
    componentes: readonly Componente[]
    entrada: CuentaIngresoFormulario
    /** la ruta lo fija con `libro.asignar_cuentas`: sin él, cambiar la cuenta responde 403 */
    puedeAsignar: boolean
}

/**
 * Asigna lo que cambió. Lo que llega igual a lo guardado no hace nada (no pide permiso: el formulario
 * devuelve lo que leyó). 422 en `cuenta_ingreso.componentes.N.componente` si el plan no trae ese
 * componente; las reglas de la cuenta (`cuenta_no_permitida`, `cuenta_inactiva`,
 * `cuenta_de_otra_empresa`) son las de A3, en `cuenta_id`.
 */
export async function aplicarCuentaIngreso(
    t: Transaccion,
    opciones: Opciones,
): Promise<ResultadoAsignarCuentas[]> {
    const pedidos = pedidosDe(opciones)
    if (pedidos.length === 0) return []
    const empresaId =
        opciones.empresaId ?? opciones.entrada.empresa_id ?? (await resolverEmpresaActiva(t.ctx, t.trx))

    // agrupa por cuenta: `AsignarCuentasIngreso` asigna una cuenta a varias referencias a la vez
    const porCuenta = new Map<number | null, ReferenciaCuenta[]>()
    for (const p of pedidos) {
        const actual = (await t.trx
            .from('billing.cuentas_ingreso')
            .where({ empresa_id: empresaId, ambito: opciones.ambito, referencia_id: opciones.referenciaId })
            .whereRaw(`coalesce(componente, '') = ?`, [p.componente ?? ''])
            .select('cuenta_id', 'version')
            .first()) as { cuenta_id: number | null; version: number } | null
        const cuentaActual = actual?.cuenta_id === null || actual === null ? null : Number(actual.cuenta_id)
        if (cuentaActual === p.cuenta_id) continue
        if (!opciones.puedeAsignar) {
            throw new Prohibido('Cambiar la cuenta de ingreso requiere el permiso libro.asignar_cuentas')
        }
        const lista = porCuenta.get(p.cuenta_id) ?? []
        lista.push({
            id: opciones.referenciaId,
            componente: p.componente,
            version: actual ? Number(actual.version) : 0,
        })
        porCuenta.set(p.cuenta_id, lista)
    }
    const resultados: ResultadoAsignarCuentas[] = []
    for (const [cuentaId, referencias] of porCuenta) {
        resultados.push(
            await new AsignarCuentasIngreso().execute(
                { empresa_id: empresaId, ambito: opciones.ambito, referencias, cuenta_id: cuentaId },
                t.ctx,
                { trx: t.trx },
            ),
        )
    }
    return resultados
}

/** Qué componente y qué cuenta pide el formulario (sin repetir componentes). */
function pedidosDe(opciones: Opciones): Array<{ componente: Componente | null; cuenta_id: number | null }> {
    const { entrada, ambito, componentes } = opciones
    const pedidos = new Map<Componente | null, number | null>()
    if (entrada.cuenta_id !== undefined) {
        pedidos.set(ambito === 'plan' ? principal(componentes) : null, entrada.cuenta_id ?? null)
    }
    if (ambito === 'plan') {
        for (const [i, c] of (entrada.componentes ?? []).entries()) {
            if (!componentes.includes(c.componente)) {
                const mensaje = `El plan no trae ${c.componente} (trae ${componentes.join(', ')})`
                throw new ValidacionFallida(
                    [
                        {
                            field: `cuenta_ingreso.componentes.${i}.componente`,
                            message: mensaje,
                            rule: 'componente_inexistente',
                        },
                    ],
                    mensaje,
                )
            }
            pedidos.set(c.componente, c.cuenta_id)
        }
    }
    return [...pedidos].map(([componente, cuenta_id]) => ({ componente, cuenta_id }))
}

/** Componente principal: internet si lo trae; si no, el primero (cable, IPTV). */
function principal(componentes: readonly Componente[]): Componente {
    if (componentes.length === 0 || componentes.includes('internet')) return 'internet'
    return (['cable', 'iptv'] as const).find((c) => componentes.includes(c)) ?? componentes[0]!
}
