import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, Problema } from '#shared/errores'
import EliminarOlt from '#network/actions/eliminar_olt'
import EliminarPuertoPon from '#network/actions/eliminar_puerto_pon'
import EliminarVlan from '#network/actions/eliminar_vlan'
import EliminarPlan from '#network/actions/eliminar_plan'
import EliminarZona from '#core/actions/eliminar_zona'
import VincularOltSmartOlt from '#integraciones/equipos/actions/vincular_olt_smartolt'
import { SoltarPerfilPlanSmartOlt } from '#integraciones/equipos/actions/ligar_perfil_plan_smartolt'
import {
    CompartidaSinAlcance,
    alcanceGlobal,
    leerFilaInstancia,
} from '#integraciones/equipos/smartolt_instancias'
import { TABLA_ELEMENTOS, TABLA_TRAIDAS } from '#integraciones/equipos/smartolt_configuracion'
import {
    ORDEN_TIPOS,
    elementosDe,
    traidaVisible,
    ultimaTraida,
    type FilaElemento,
    type FilaTraida,
    type TipoElementoTraida,
} from '#integraciones/equipos/smartolt_traidas'

export interface LineaDeshacer {
    elemento_id: number
    tipo: TipoElementoTraida
    smartolt_id: string
    nombre: string | null
    /** `eliminar` (lo creó la traída) o `soltar` (lo ligó) */
    accion: 'eliminar' | 'soltar'
    entidad_tipo: string
    entidad_id: number
    /** solo en `conservados`: por qué se queda («Fibra 25 tiene 38 servicios») */
    motivo: string | null
}

export interface ResultadoDeshacer {
    traida_id: number
    deshechos: LineaDeshacer[]
    conservados: LineaDeshacer[]
}

/**
 * `smartolt.deshacer_traida` (`POST /integraciones/smartolt/traidas/:id/deshacer`, pedido 12; con
 * `simulacion` lo usa `…/deshacer/simular`, que no guarda nada).
 *
 * - Solo la **última** traída de la cuenta, terminada y no deshecha (409 `traida_no_es_la_ultima`,
 *   `traida_en_curso`, `traida_ya_deshecha`), sin plazo de días (decisión del PM).
 * - Al revés del orden de traer, cada elemento hecho pasa por su acción de dominio en su savepoint:
 *   lo **creado** se elimina solo si nadie lo usa (`vlans.eliminar` sin servidor PPPoE: A2 la quita
 *   del MikroTik con su comando en `audit.red`; `olts.editar`/`olts.eliminar` sin VLAN ni puertos;
 *   `planes.eliminar` y `zonas.eliminar` sin historial) y lo **ligado** se suelta
 *   (`smartolt.vincular_olt` con null, el id externo, `smartolt.soltar_perfil_plan`).
 * - Lo que ya se usa se queda y la respuesta lo dice (`conservados[].motivo`). Lo que ya estaba en
 *   Argos nunca se borra, la auditoría queda (se trajo y se deshizo) y en SmartOLT no se escribe nada.
 * - Sin nada que deshacer: 409 `nada_que_deshacer`. Emite `smartolt.traida_deshecha`.
 */
export default class DeshacerTraidaSmartOlt extends DomainAction<
    { traida_id: number; simulacion?: boolean },
    ResultadoDeshacer
> {
    readonly nombre = 'smartolt.deshacer_traida'

    protected async handle(
        input: { traida_id: number; simulacion?: boolean },
        t: Transaccion,
    ): Promise<ResultadoDeshacer> {
        const traida = await traidaVisible(t.ctx, input.traida_id, t.trx, { bloquear: true })
        t.fijarEntidad('traida_smartolt', traida.id)
        t.fijarEmpresa(traida.empresa_id === null ? null : Number(traida.empresa_id))
        const instancia = await leerFilaInstancia(traida.instancia_id, t.trx)
        if (instancia?.empresa_id === null && !alcanceGlobal(t.ctx)) throw new CompartidaSinAlcance()
        if (traida.deshecha_en) {
            throw new Conflicto('Esta traída ya se deshizo', 'traida_ya_deshecha', 'Traída deshecha')
        }
        if (traida.estado === 'en_proceso') {
            throw new Conflicto('La traída todavía está en curso', 'traida_en_curso', 'Traída en curso')
        }
        const ultima = await ultimaTraida(traida.instancia_id, t.trx)
        if (ultima?.id !== traida.id) {
            throw new Conflicto(
                'Solo se deshace la última traída de la cuenta',
                'traida_no_es_la_ultima',
                'No es la última traída',
            )
        }

        const todos = await elementosDe(traida.id, t.trx)
        const elementos = todos
            .filter(
                (e) =>
                    e.estado === 'hecho' &&
                    e.resultado &&
                    (e.resultado.creado || e.resultado.ligado || e.resultado.externo_id),
            )
            .sort((a, b) => ORDEN_TIPOS.indexOf(b.tipo) - ORDEN_TIPOS.indexOf(a.tipo) || b.orden - a.orden)
        const resultado: ResultadoDeshacer = { traida_id: traida.id, deshechos: [], conservados: [] }
        for (const e of elementos) {
            const r = e.resultado!
            const linea: LineaDeshacer = {
                elemento_id: e.id,
                tipo: e.tipo,
                smartolt_id: e.smartolt_id,
                nombre: e.nombre,
                accion: r.creado ? 'eliminar' : 'soltar',
                entidad_tipo: r.entidad_tipo,
                entidad_id: r.entidad_id,
                motivo: null,
            }
            try {
                await t.trx.transaction(async (sp) => this.deshacer(sp, t, e, traida))
                await t.trx
                    .from(TABLA_ELEMENTOS)
                    .where('id', e.id)
                    .update({ estado: 'deshecho', conservado_motivo: null, actualizado_en: new Date() })
                resultado.deshechos.push(linea)
            } catch (error) {
                if (!(error instanceof Problema)) throw error
                linea.motivo = `${e.nombre ?? e.smartolt_id}: ${error.detalle ?? error.message}`
                await t.trx
                    .from(TABLA_ELEMENTOS)
                    .where('id', e.id)
                    .update({ conservado_motivo: linea.motivo, actualizado_en: new Date() })
                resultado.conservados.push(linea)
            }
        }
        if (input.simulacion) return resultado
        if (resultado.deshechos.length === 0) {
            throw new Conflicto(
                resultado.conservados.length
                    ? `Nada se puede deshacer: ${resultado.conservados[0]!.motivo}`
                    : 'Esta traída no creó ni ligó nada',
                'nada_que_deshacer',
                'Nada que deshacer',
            )
        }
        await t.trx
            .from(TABLA_TRAIDAS)
            .where('id', traida.id)
            .update({
                deshecha_en: new Date(),
                deshecha_por_id:
                    t.ctx.actor.tipo === 'sistema' || t.ctx.actor.tipo === 'cliente' ? null : t.ctx.actor.id,
            })
        t.anotarAuditoria({
            deshechos: resultado.deshechos.length,
            conservados: resultado.conservados.length,
        })
        await t.emit('smartolt.traida_deshecha', {
            traida_id: traida.id,
            instancia_id: traida.instancia_id,
            empresa_id: traida.empresa_id === null ? null : Number(traida.empresa_id),
            deshechos: resultado.deshechos.length,
            conservados: resultado.conservados.length,
        })
        return resultado
    }

    private async deshacer(
        sp: TransactionClientContract,
        t: Transaccion,
        e: FilaElemento,
        traida: FilaTraida,
    ) {
        const r = e.resultado!
        const anidada = { trx: sp }
        const soltarExterno = async () => {
            if (r.externo_id) await sp.from('core.ids_externos').where('id', r.externo_id).delete()
        }
        switch (e.tipo) {
            case 'vlan':
                await soltarExterno()
                if (r.creado) await new EliminarVlan().execute({ id: r.entidad_id }, t.ctx, anidada)
                return
            case 'plan_perfil':
            case 'plan_nuevo':
                await new SoltarPerfilPlanSmartOlt().execute(
                    {
                        instancia_id: traida.instancia_id,
                        plan_id: r.entidad_id,
                        plan_perfil: Boolean(r.plan_perfil),
                        perfiles_creados: r.perfiles_creados ?? [],
                    },
                    t.ctx,
                    anidada,
                )
                await soltarExterno()
                if (r.creado) await new EliminarPlan().execute({ id: r.entidad_id }, t.ctx, anidada)
                return
            case 'puerto_pon':
                await soltarExterno()
                if (r.creado) await new EliminarPuertoPon().execute({ id: r.entidad_id }, t.ctx, anidada)
                return
            case 'olt': {
                if (r.smartolt_olt_ref_id) {
                    await new VincularOltSmartOlt().execute(
                        { id: r.smartolt_olt_ref_id, olt_id: null },
                        t.ctx,
                        anidada,
                    )
                }
                await soltarExterno()
                if (r.creado) {
                    const puertos = await sp
                        .from('network.olt_puertos_pon')
                        .where('olt_id', r.entidad_id)
                        .count('* as n')
                        .first()
                    const n = Number((puertos as { n?: string | number } | null)?.n ?? 0)
                    if (n > 0) {
                        throw new Conflicto(
                            `la OLT tiene ${n} ${n === 1 ? 'puerto PON' : 'puertos PON'} que no trajo esta traída`,
                            'olt_en_uso',
                        )
                    }
                    await new EliminarOlt().execute({ id: r.entidad_id }, t.ctx, anidada)
                }
                return
            }
            case 'zona':
                await soltarExterno()
                if (r.creado) await new EliminarZona().execute({ id: r.entidad_id }, t.ctx, anidada)
                return
        }
    }
}
