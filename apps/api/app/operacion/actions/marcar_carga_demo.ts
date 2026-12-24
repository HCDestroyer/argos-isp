import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Prohibido, ReglaNegocio } from '#shared/errores'

/**
 * `empresas.marcar_carga_demo` (solo consola: la llama `demo:operacion --empresa-demo`): marca el
 * inicio o el fin de la carga de una empresa de demostración en `core.empresas.demo_cargada_en`.
 *
 * - `en_curso` (al empezar cada corrida, también al repetirla): la marca queda en null. Mientras
 *   tanto, los webhooks a Iris y Horus descartan todos los eventos de la empresa (la historia).
 * - `terminada` (al final): la marca queda en la hora de la base. Lo que ocurra después sí sale.
 *
 * Solo en una empresa demo (422 `empresa_no_demo`; la columna tiene además un CHECK). La auditoría
 * lleva el antes y el después (`audit.cambios`). No emite eventos: no es un hecho de negocio, es la
 * frontera que usa el despachador de webhooks (`#shared/empresa_demo`, `esHistoriaDemo`).
 */
export interface EntradaMarcarCargaDemo {
    empresa_id: number
    estado: 'en_curso' | 'terminada'
}

export interface SalidaMarcarCargaDemo {
    empresa_id: number
    demo_cargada_en: string | null
}

export default class MarcarCargaDemo extends DomainAction<EntradaMarcarCargaDemo, SalidaMarcarCargaDemo> {
    readonly nombre = 'empresas.marcar_carga_demo'

    protected async handle(input: EntradaMarcarCargaDemo, t: Transaccion): Promise<SalidaMarcarCargaDemo> {
        if (t.ctx.canal !== 'consola') {
            throw new Prohibido('La carga de una empresa demo solo se marca por consola (demo:operacion)')
        }
        t.fijarEntidad('empresa', input.empresa_id)
        t.fijarEmpresa(input.empresa_id)
        const antes = (await t.trx
            .from('core.empresas')
            .where('id', input.empresa_id)
            .forUpdate()
            .select('es_demo', 'demo_cargada_en')
            .first()) as { es_demo: boolean; demo_cargada_en: Date | null } | null
        if (!antes?.es_demo) {
            throw new ReglaNegocio(`La empresa ${input.empresa_id} no es de demostración`, 'empresa_no_demo')
        }
        const [fila] = (await t.trx
            .from('core.empresas')
            .where('id', input.empresa_id)
            .update({
                demo_cargada_en:
                    input.estado === 'terminada' ? t.trx.knexRawQuery('clock_timestamp()') : null,
                updated_at: t.trx.knexRawQuery('now()'),
            })
            .returning('demo_cargada_en')) as Array<{ demo_cargada_en: Date | null }>
        const despues = fila?.demo_cargada_en ? new Date(fila.demo_cargada_en).toISOString() : null
        await t.registrarCambios(
            { tipo: 'empresa', id: input.empresa_id },
            { demo_cargada_en: antes.demo_cargada_en ? new Date(antes.demo_cargada_en).toISOString() : null },
            { demo_cargada_en: despues },
        )
        return { empresa_id: input.empresa_id, demo_cargada_en: despues }
    }
}
