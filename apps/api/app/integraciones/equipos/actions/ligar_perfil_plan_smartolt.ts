import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado } from '#shared/errores'
import {
    TABLA_OLTS,
    TABLA_PERFILES,
    instanciaDesdeFila,
    leerFilaInstancia,
} from '#integraciones/equipos/smartolt_instancias'
import { TABLA_PLANES_PERFILES } from '#integraciones/equipos/smartolt_configuracion'

export interface ParPerfiles {
    bajada: { id: string; nombre: string; kbps: number }
    subida: { id: string; nombre: string; kbps: number }
    /** presets de autorización que usan este par, por OLT de SmartOLT */
    presets: Array<{ olt_id: string; preset_id: number; pon_type: 'gpon' | 'epon' }>
}

export interface EntradaLigarPerfilPlan {
    instancia_id: number
    plan_id: number
    par: ParPerfiles
    traida_id?: number | null
}

export interface ResultadoLigarPerfilPlan {
    /** se escribió `smartolt_planes_perfiles` (no estaba) */
    plan_perfil: boolean
    /** `equipos_perfiles.id` creados (OLT ligada sin perfil para ese plan) */
    perfiles_creados: number[]
}

/**
 * `smartolt.ligar_perfil_plan` (anidada en la traída de configuración, pedido 4): guarda qué perfiles
 * de velocidad de SmartOLT (bajada y subida) corresponden al plan en esta cuenta y, por cada OLT que
 * tiene un preset con ese par, el preset de autorización del plan (`equipos_perfiles`) si esa OLT aún
 * no tenía uno para el plan. Lo que ya estaba en Argos se conserva. Un plan ligado a otro par en la
 * misma cuenta: 409 `plan_ya_ligado`. Emite `equipos.config_cambiada` (`campos: ['perfiles']`) si
 * cambió algo.
 */
export default class LigarPerfilPlanSmartOlt extends DomainAction<
    EntradaLigarPerfilPlan,
    ResultadoLigarPerfilPlan
> {
    readonly nombre = 'smartolt.ligar_perfil_plan'

    protected async handle(input: EntradaLigarPerfilPlan, t: Transaccion): Promise<ResultadoLigarPerfilPlan> {
        const instancia = await leerFilaInstancia(input.instancia_id, t.trx)
        if (!instancia) throw new NoEncontrado(`La instancia ${input.instancia_id} de SmartOLT no existe`)
        const plan = await t.trx
            .from('network.planes')
            .where('id', input.plan_id)
            .select('id', 'nombre')
            .first()
        if (!plan) throw new NoEncontrado(`El plan ${input.plan_id} no existe`)
        t.fijarEntidad('plan', input.plan_id)
        t.fijarEmpresa(instancia.empresa_id === null ? null : Number(instancia.empresa_id))

        const resultado: ResultadoLigarPerfilPlan = { plan_perfil: false, perfiles_creados: [] }
        const previo = (await t.trx
            .from(TABLA_PLANES_PERFILES)
            .where({ instancia_id: input.instancia_id, plan_id: input.plan_id })
            .forUpdate()
            .first()) as { perfil_bajada_id: string; perfil_subida_id: string } | null
        if (
            previo &&
            (previo.perfil_bajada_id !== input.par.bajada.id ||
                previo.perfil_subida_id !== input.par.subida.id)
        ) {
            throw new Conflicto(
                `${plan.nombre} ya tiene otros perfiles de velocidad de esta cuenta de SmartOLT`,
                'plan_ya_ligado',
                'Plan ya ligado',
            )
        }
        if (!previo) {
            const fila = {
                instancia_id: input.instancia_id,
                plan_id: input.plan_id,
                perfil_bajada_id: input.par.bajada.id,
                perfil_bajada_nombre: input.par.bajada.nombre,
                perfil_bajada_kbps: input.par.bajada.kbps,
                perfil_subida_id: input.par.subida.id,
                perfil_subida_nombre: input.par.subida.nombre,
                perfil_subida_kbps: input.par.subida.kbps,
                traida_id: input.traida_id ?? null,
            }
            await t.trx.table(TABLA_PLANES_PERFILES).insert(fila)
            await t.registrarCambios({ tipo: 'plan_perfil_smartolt', id: input.plan_id }, null, fila)
            resultado.plan_perfil = true
        }
        const vistos = new Set<string>()
        for (const p of input.par.presets) {
            if (vistos.has(p.olt_id)) continue
            vistos.add(p.olt_id)
            const ref = (await t.trx
                .from(TABLA_OLTS)
                .where({ instancia_id: input.instancia_id, smartolt_olt_id: p.olt_id })
                .select('id')
                .first()) as { id: number } | null
            if (!ref) continue
            const existe = await t.trx
                .from(TABLA_PERFILES)
                .where({ smartolt_olt_ref_id: ref.id, plan_id: input.plan_id })
                .first()
            if (existe) continue
            const fila = {
                smartolt_olt_ref_id: Number(ref.id),
                plan_id: input.plan_id,
                authorization_preset_id: p.preset_id,
                pon_type: p.pon_type,
            }
            const [nuevo] = (await t.trx.table(TABLA_PERFILES).insert(fila).returning('id')) as Array<{
                id: number
            }>
            await t.registrarCambios({ tipo: 'perfil_equipos', id: Number(nuevo!.id) }, null, fila)
            resultado.perfiles_creados.push(Number(nuevo!.id))
        }
        if (resultado.plan_perfil || resultado.perfiles_creados.length > 0) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'smartolt',
                empresa_id: instancia.empresa_id === null ? null : Number(instancia.empresa_id),
                instancia_id: input.instancia_id,
                accion: 'editada',
                campos: ['perfiles'],
                operativa: instanciaDesdeFila(instancia).operativa,
            })
        }
        return resultado
    }
}

/**
 * `smartolt.soltar_perfil_plan` (deshacer una traída): quita lo que `smartolt.ligar_perfil_plan` creó
 * en esa traída (el par del plan y los presets nuevos). Nunca toca SmartOLT.
 */
export class SoltarPerfilPlanSmartOlt extends DomainAction<
    { instancia_id: number; plan_id: number; plan_perfil: boolean; perfiles_creados: number[] },
    void
> {
    readonly nombre = 'smartolt.soltar_perfil_plan'

    protected async handle(
        input: { instancia_id: number; plan_id: number; plan_perfil: boolean; perfiles_creados: number[] },
        t: Transaccion,
    ): Promise<void> {
        const instancia = await leerFilaInstancia(input.instancia_id, t.trx)
        if (!instancia) throw new NoEncontrado(`La instancia ${input.instancia_id} de SmartOLT no existe`)
        t.fijarEntidad('plan', input.plan_id)
        t.fijarEmpresa(instancia.empresa_id === null ? null : Number(instancia.empresa_id))
        let cambio = false
        if (input.plan_perfil) {
            const fila = await t.trx
                .from(TABLA_PLANES_PERFILES)
                .where({ instancia_id: input.instancia_id, plan_id: input.plan_id })
                .first()
            if (fila) {
                await t.trx.from(TABLA_PLANES_PERFILES).where('id', fila.id).delete()
                await t.registrarCambios({ tipo: 'plan_perfil_smartolt', id: input.plan_id }, fila, null)
                cambio = true
            }
        }
        for (const id of input.perfiles_creados) {
            const fila = await t.trx.from(TABLA_PERFILES).where('id', id).first()
            if (!fila) continue
            await t.trx.from(TABLA_PERFILES).where('id', id).delete()
            await t.registrarCambios({ tipo: 'perfil_equipos', id }, fila, null)
            cambio = true
        }
        if (cambio) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'smartolt',
                empresa_id: instancia.empresa_id === null ? null : Number(instancia.empresa_id),
                instancia_id: input.instancia_id,
                accion: 'editada',
                campos: ['perfiles'],
                operativa: instanciaDesdeFila(instancia).operativa,
            })
        }
    }
}
