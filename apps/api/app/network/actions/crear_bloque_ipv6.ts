import { DomainAction, type Transaccion } from '#shared/domain_action'
import { emitirRedesCambiadas } from '#network/conexion/tunel_corte'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { prefijoNormalizado } from '#network/ipam_v6'
import { bloqueParaAuditoria, verBloque, type BloqueVista, type PoolVista } from '#network/consultas/ipv6'
import { divisionSugeridaBloque } from '#network/consultas/direccionamiento'
import CrearPoolIpv6 from '#network/actions/crear_pool_ipv6'

export interface EntradaCrearBloqueIpv6 {
    router_id: number
    prefijo: string
    nombre?: string | null
    proveedor?: string | null
    /** crea también los 2 pools sugeridos (los de la vista previa) en la misma transacción */
    crear_pools_sugeridos?: boolean
    /** prefijo delegado por cliente del pool de delegación sugerido (/56 por defecto) */
    tamano_delegado?: 64 | 56 | 48
}

/** El bloque creado y, con `crear_pools_sugeridos`, sus pools (si no, `pools: []`). */
export type BloqueCreado = BloqueVista & { pools: PoolVista[] }

/**
 * Agrega un bloque IPv6 (p. ej. el /40 o /32 de un proveedor) a un router; de él se recortan los
 * pools. Un router puede tener varios bloques, de proveedores distintos; no pueden traslaparse.
 * Con `crear_pools_sugeridos` crea además los 2 pools de la vista previa (enlace /64 y delegación
 * de `tamano_delegado`) en la misma transacción: si uno falla (p. ej. 409 `pool_traslapado`), nada queda.
 */
export default class CrearBloqueIpv6 extends DomainAction<EntradaCrearBloqueIpv6, BloqueCreado> {
    readonly nombre = 'ipv6.crear'

    protected async handle(input: EntradaCrearBloqueIpv6, t: Transaccion): Promise<BloqueCreado> {
        const router = await t.trx.from('network.routers').where('id', input.router_id).first()
        if (!router) throw new NoEncontrado(`El router ${input.router_id} no existe`)
        const prefijo = await prefijoNormalizado(t.trx, input.prefijo)
        await exigirBloqueSinTraslape(t, prefijo)

        const [fila] = (await t.trx
            .insertQuery()
            .table('network.ipv6_bloques')
            .insert({
                router_id: input.router_id,
                prefijo,
                nombre: input.nombre ?? null,
                proveedor: input.proveedor ?? null,
            })
            .returning('id')) as Array<{ id: number }>
        t.fijarEntidad('ipv6_bloque', fila!.id)
        const bloque = await verBloque(fila!.id, t.trx)
        await t.registrarCambios({ tipo: 'ipv6_bloque', id: bloque.id }, null, bloqueParaAuditoria(bloque))
        // prefijos del router (`contratos/corte-identificacion.md` §5 ter.10)
        await emitirRedesCambiadas(t, [input.router_id])
        const pools: PoolVista[] = []
        if (input.crear_pools_sugeridos) {
            // «Agregar bloque IPv6» del rediseño de Redes (decisión del PM, 17 dic): cada pool con su
            // fila de `ipv6.crear` y su diff; un solo `router.redes_cambiadas` por transacción
            const division = divisionSugeridaBloque(bloque.prefijo, input.tamano_delegado ?? 56)
            for (const sugerido of division.pools_sugeridos) {
                const pool = await new CrearPoolIpv6().execute(
                    {
                        bloque_id: bloque.id,
                        prefijo: sugerido.prefijo,
                        tipo: sugerido.tipo,
                        tamano_entrega: sugerido.tamano_entrega as 64 | 56 | 48,
                    },
                    t.ctx,
                    { trx: t.trx },
                )
                pools.push(pool)
            }
        }
        return { ...bloque, pools }
    }
}

/** 409 `bloque_traslapado` si el prefijo se traslapa con otro bloque (sin contar `excluirId`). */
export async function exigirBloqueSinTraslape(t: Transaccion, prefijo: string, excluirId?: number) {
    const consulta = t.trx
        .from('network.ipv6_bloques')
        .whereRaw('prefijo && ?::cidr', [prefijo])
        .select(t.trx.raw('prefijo::text AS prefijo'))
    if (excluirId) consulta.whereNot('id', excluirId)
    const traslape = (await consulta.first()) as { prefijo: string } | null
    if (traslape) {
        throw new Conflicto(`El bloque se traslapa con ${traslape.prefijo}`, 'bloque_traslapado')
    }
}
