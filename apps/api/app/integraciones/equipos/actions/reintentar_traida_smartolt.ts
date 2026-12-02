import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, ValidacionFallida } from '#shared/errores'
import { encolarEquipos } from '#integraciones/equipos/cola'
import {
    CompartidaSinAlcance,
    alcanceGlobal,
    leerFilaInstancia,
} from '#integraciones/equipos/smartolt_instancias'
import { TABLA_ELEMENTOS, TABLA_TRAIDAS } from '#integraciones/equipos/smartolt_configuracion'
import { elementosDe, traidaVisible } from '#integraciones/equipos/smartolt_traidas'

export interface EntradaReintentarTraida {
    traida_id: number
    /** solo estos elementos (ids de la traída que fallaron); sin él, todo lo fallido */
    elementos?: number[]
    /** arreglos antes de reintentar: otro nombre para lo que falló por nombre repetido */
    cambios?: Array<{ elemento_id: number; nombre: string }>
}

/**
 * `smartolt.reintentar_traida` (`POST /integraciones/smartolt/traidas/:id/reintentar`): vuelve a
 * poner en cola **solo lo fallido** (con el nombre nuevo si se cambió): todo, o solo `elementos` (el
 * «Reintentar» de una fila; lo demás fallido se queda fallido). 422 si un elemento elegido no falló;
 * 409 `traida_en_curso`, `traida_ya_deshecha` o `nada_que_reintentar`.
 */
export default class ReintentarTraidaSmartOlt extends DomainAction<
    EntradaReintentarTraida,
    { traida_id: number; estado: 'en_proceso'; elementos: number }
> {
    readonly nombre = 'smartolt.reintentar_traida'

    protected async handle(input: EntradaReintentarTraida, t: Transaccion) {
        const traida = await traidaVisible(t.ctx, input.traida_id, t.trx, { bloquear: true })
        t.fijarEntidad('traida_smartolt', traida.id)
        t.fijarEmpresa(traida.empresa_id === null ? null : Number(traida.empresa_id))
        const instancia = await leerFilaInstancia(traida.instancia_id, t.trx)
        if (instancia?.empresa_id === null && !alcanceGlobal(t.ctx)) throw new CompartidaSinAlcance()
        if (traida.estado === 'en_proceso') {
            throw new Conflicto('La traída todavía está en curso', 'traida_en_curso', 'Traída en curso')
        }
        if (traida.deshecha_en) {
            throw new Conflicto('La traída ya se deshizo', 'traida_ya_deshecha', 'Traída deshecha')
        }
        const otra = await t.trx
            .from(TABLA_TRAIDAS)
            .where({ instancia_id: traida.instancia_id, estado: 'en_proceso' })
            .first()
        if (otra) {
            throw new Conflicto(
                'Ya se está trayendo otra configuración de esta cuenta',
                'traida_en_curso',
                'Traída en curso',
            )
        }
        const todos = await elementosDe(traida.id, t.trx)
        const todosFallidos = todos.filter((e) => e.estado === 'fallido')
        if (todosFallidos.length === 0) {
            throw new Conflicto(
                'No hay nada que falló en esta traída',
                'nada_que_reintentar',
                'Nada que reintentar',
            )
        }
        const idsFallidos = new Set(todosFallidos.map((e) => e.id))
        const errores = (input.elementos ?? []).flatMap((id, i) =>
            idsFallidos.has(id)
                ? []
                : [
                      {
                          field: `elementos.${i}`,
                          rule: 'fallido',
                          message: todos.some((e) => e.id === id)
                              ? 'Ese elemento no falló'
                              : 'Ese elemento no es de esta traída',
                      },
                  ],
        )
        if (errores.length > 0) throw new ValidacionFallida(errores, errores[0]!.message)
        const elegidos = input.elementos ? new Set(input.elementos) : null
        const fallidos = elegidos ? todosFallidos.filter((e) => elegidos.has(e.id)) : todosFallidos
        const ids = new Set(fallidos.map((e) => e.id))
        for (const [i, c] of (input.cambios ?? []).entries()) {
            if (!ids.has(c.elemento_id)) {
                throw new ValidacionFallida([
                    {
                        field: `cambios.${i}.elemento_id`,
                        rule: 'fallido',
                        message: idsFallidos.has(c.elemento_id)
                            ? 'Ese elemento no se reintenta: agrégalo a `elementos`'
                            : 'Ese elemento no falló',
                    },
                ])
            }
        }
        for (const e of fallidos) {
            const cambio = input.cambios?.find((c) => c.elemento_id === e.id)
            const entrada = cambio
                ? {
                      ...e.entrada,
                      nombre: cambio.nombre,
                      ...(e.entrada.plan ? { plan: { ...e.entrada.plan, nombre: cambio.nombre } } : {}),
                  }
                : e.entrada
            await t.trx
                .from(TABLA_ELEMENTOS)
                .where('id', e.id)
                .update({
                    estado: 'pendiente',
                    entrada: JSON.stringify(entrada),
                    nombre: cambio ? cambio.nombre : e.nombre,
                    actualizado_en: new Date(),
                })
            if (cambio) {
                await t.registrarCambios(
                    { tipo: 'traida_elemento_smartolt', id: e.id },
                    { nombre: e.nombre },
                    { nombre: cambio.nombre },
                )
            }
        }
        await t.trx
            .from(TABLA_TRAIDAS)
            .where('id', traida.id)
            .update({
                estado: 'en_proceso',
                terminada_en: null,
                proximo_intento_en: new Date(Date.now() + 30_000),
            })
        t.anotarAuditoria({ elementos: fallidos.length })
        t.alConfirmar(() => encolarEquipos('traer', traida.id))
        return { traida_id: traida.id, estado: 'en_proceso' as const, elementos: fallidos.length }
    }
}
