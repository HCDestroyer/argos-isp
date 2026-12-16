import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Prohibido } from '#shared/errores'
import {
    validarCriterios,
    verBusquedaPropia,
    type BusquedaGuardadaVista,
    type ListaBusqueda,
} from '#core/consultas/busquedas_guardadas'
import { exigirSinNombreRepetido, usuarioDeLaAccion } from '#core/actions/busquedas_comun'

export interface EntradaGuardarBusqueda {
    lista: ListaBusqueda
    nombre: string
    criterios: Record<string, unknown>
    compartida: boolean
    /** quien la guarda puede compartir (`busquedas.compartir`); lo decide la ruta */
    puedeCompartir: boolean
}

/**
 * `busquedas.guardar`: guarda los criterios de una búsqueda con nombre (búsqueda avanzada, 16 dic
 * 2026). Pide `busquedas.guardar` (todos los roles base) y ver la lista; guardarla ya compartida pide
 * `busquedas.compartir`. Nombre único por persona, lista y empresa (409 `busqueda_repetida`).
 */
export default class GuardarBusqueda extends DomainAction<EntradaGuardarBusqueda, BusquedaGuardadaVista> {
    readonly nombre = 'busquedas.guardar'

    protected ajustarEntradaAuditada(entrada: unknown): unknown {
        const resto: Partial<EntradaGuardarBusqueda> = { ...(entrada as EntradaGuardarBusqueda) }
        delete resto.puedeCompartir
        return resto
    }

    protected async handle(input: EntradaGuardarBusqueda, t: Transaccion) {
        const usuarioId = usuarioDeLaAccion(t)
        if (input.compartida && !input.puedeCompartir) {
            throw new Prohibido('Compartir con el equipo requiere el permiso busquedas.compartir')
        }
        const criterios = await validarCriterios(input.lista, input.criterios)
        const empresaId = t.ctx.empresaId ?? null
        await exigirSinNombreRepetido(t, usuarioId, input.lista, empresaId, input.nombre, null)
        const [fila] = (await t.trx
            .table('core.busquedas_guardadas')
            .insert({
                usuario_id: usuarioId,
                empresa_id: empresaId,
                lista: input.lista,
                nombre: input.nombre.trim(),
                criterios: JSON.stringify(criterios),
                compartida: input.compartida,
            })
            .returning('id')) as Array<{ id: number }>
        const id = Number(fila!.id)
        t.fijarEntidad('busqueda_guardada', id)
        return verBusquedaPropia(t.trx, id, usuarioId)
    }
}
