import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { evaluarComprobaciones, type Comprobacion } from '#core/eliminacion'
import { verZona } from '#core/consultas/clientes'

/**
 * Elimina una zona **que nunca se usó** (`contratos/eliminar.md`): sin clientes, routers ni bodegas.
 * Con algo de eso: 422 `zona_con_historial` con la lista en `errors[]` (se desactiva con
 * `zonas.editar`). Borra también sus ids externos (`core.ids_externos`).
 *
 * Hoy solo la usa «Deshacer» de la traída de SmartOLT (A6), anidada; no tiene ruta propia.
 * Emite `catalogo.cambiado` (`catalogo: 'zona'`, `campos: ['activo']`): deja de ofrecerse.
 */
export function comprobacionesZona(id: number): Comprobacion[] {
    return [
        {
            codigo: 'clientes',
            nombre: ['cliente', 'clientes'],
            consulta: (c) => c.from('core.clientes').where('zona_id', id),
        },
        {
            codigo: 'routers',
            nombre: ['router', 'routers'],
            consulta: (c) => c.from('network.routers').where('zona_id', id),
        },
        {
            codigo: 'bodegas',
            nombre: ['bodega', 'bodegas'],
            consulta: (c) => c.from('inventario.bodegas').where('zona_id', id),
        },
        {
            codigo: 'puntos_acceso',
            nombre: ['antena o puerto PON', 'antenas o puertos PON'],
            consulta: (c) => c.from('network.puntos_acceso').where('zona_id', id),
        },
    ]
}

export default class EliminarZona extends DomainAction<{ id: number }, void> {
    readonly nombre = 'zonas.eliminar'

    protected async handle(input: { id: number }, t: Transaccion): Promise<void> {
        t.fijarEntidad('zona', input.id)
        const zona = await verZona(input.id, t.trx)
        await t.trx.from('core.zonas').where('id', input.id).forUpdate()
        const r = await evaluarComprobaciones(comprobacionesZona(input.id), t.trx)
        if (!r.eliminable) {
            throw new Problema(
                422,
                'zona_con_historial',
                'Zona con historial',
                `La zona «${zona.nombre}» ${r.motivos.map((m) => m.mensaje).join(', ')}`,
                r.motivos.map((m) => ({ field: m.codigo, message: m.mensaje, rule: 'historial' })),
            )
        }
        await t.trx.from('core.ids_externos').where({ entidad_tipo: 'zona', entidad_id: input.id }).delete()
        await t.trx.from('core.zonas').where('id', input.id).delete()
        await t.registrarCambios({ tipo: 'zona', id: input.id }, zona, null)
        await t.emit('catalogo.cambiado', {
            catalogo: 'zona',
            id: input.id,
            empresa_id: zona.empresa_sugerida_id === null ? null : Number(zona.empresa_sugerida_id),
            campos: ['activo'],
        })
    }
}
