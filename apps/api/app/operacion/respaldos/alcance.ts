import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { ContextoAccion } from '#shared/contexto'
import { Problema } from '#shared/errores'

/**
 * Alcance de los respaldos (auditoría de seguridad 2026-12, INF-1): un respaldo es la base **entera**
 * de la instalación (todas las empresas). Pedir, descargar o borrar uno es una operación sobre todas
 * las empresas, así que exige el mismo alcance que el consolidado (`empresasDeLaLista` con
 * `empresas=todas`): alcance global o acceso a todas las empresas activas.
 *
 * Con una sola empresa, quien la ve ya tiene acceso total: nada cambia. Fuera de HTTP (consola, cron)
 * `empresasPermitidas` falta y no hay restricción.
 */
export class RespaldoSinAccesoTotal extends Problema {
    constructor() {
        super(
            403,
            'empresa_no_permitida',
            'Empresa no permitida',
            'Los respaldos son de toda la instalación: solo los administra quien tiene acceso a todas las empresas',
        )
    }
}

export async function exigirAccesoTotalRespaldos(
    ctx: ContextoAccion,
    trx: QueryClientContract,
): Promise<void> {
    const permitidas = ctx.empresasPermitidas
    if (permitidas === null || permitidas === undefined) return
    const activas = (await trx.from('core.empresas').where('activa', true).select('id')) as Array<{
        id: number
    }>
    if (activas.every((e) => permitidas.includes(Number(e.id)))) return
    throw new RespaldoSinAccesoTotal()
}
