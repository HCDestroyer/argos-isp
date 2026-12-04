import { DomainAction, type Transaccion } from '#shared/domain_action'
import { normalizarMac, normalizarSerie, verUnidad } from '#inventario/unidades'
import {
    planoAuditable,
    servicioDeEquipos,
    TABLA_EQUIPOS_CLIENTE,
    type FilaEquipoCliente,
} from '#integraciones/equipos/equipos_cliente'

export interface EntradaSeguirComodato {
    evento: 'inventario.equipo_cambiado' | 'inventario.comodato_asignado'
    servicio_id: number
    /** la unidad que entra (cambio) o la que se prestó (asignación) */
    unidad_id: number
    /** solo en un cambio: la que sale */
    sale_unidad_id?: number | null
}

function coincide(
    f: Pick<FilaEquipoCliente, 'serie' | 'mac'>,
    u: { serie: string | null; mac: string | null },
): boolean {
    const serie = normalizarSerie(u.serie)
    const mac = u.mac ? normalizarMac(u.mac) : null
    return Boolean((serie && f.serie && f.serie.toUpperCase() === serie) || (mac && f.mac && f.mac === mac))
}

/**
 * `equipos_cliente.seguir_comodato` (sistema; consumidor `equipos_cliente` de `equipos:worker`; contrato
 * `equipos-olt-acs.md` §10.15 e `iris.md` §14): deja los equipos del cliente al día con el comodato,
 * para que la clave que Iris manda después del cierre de la orden encuentre la serie y la MAC nuevas.
 *
 * - `inventario.equipo_cambiado`: el equipo del cliente que era la unidad que sale (por `unidad_id`, serie
 *   o MAC) pasa a la unidad que entra (serie, MAC y `unidad_id` nuevos) y **pierde la clave**
 *   (`tiene_clave: false`): es otro aparato.
 * - `inventario.comodato_asignado`: si un equipo del cliente tiene la serie o la MAC de la unidad, se liga
 *   a ella (sin tocar la clave). Argos no sabe el rol de una unidad del inventario: el equipo de una
 *   instalación nueva lo crea la clave que anota Iris (por rol y serie o MAC).
 * - Idempotente: con el evento ya aplicado no cambia nada.
 */
export default class SeguirComodatoEquipoCliente extends DomainAction<
    EntradaSeguirComodato,
    { cambio: boolean }
> {
    readonly nombre = 'equipos_cliente.seguir_comodato'

    protected async handle(input: EntradaSeguirComodato, t: Transaccion): Promise<{ cambio: boolean }> {
        const servicio = await servicioDeEquipos(t, input.servicio_id)
        t.fijarEntidad('servicio', input.servicio_id)
        const filas = (await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where('servicio_id', input.servicio_id)
            .forUpdate()) as FilaEquipoCliente[]
        if (filas.length === 0) return { cambio: false }
        const entra = await verUnidad(input.unidad_id, t.trx)
        if (filas.some((f) => f.unidad_id !== null && Number(f.unidad_id) === input.unidad_id)) {
            return { cambio: false }
        }
        let fila: FilaEquipoCliente | undefined
        let otroAparato = false
        if (input.evento === 'inventario.equipo_cambiado' && input.sale_unidad_id) {
            const sale = await verUnidad(input.sale_unidad_id, t.trx)
            fila = filas.find(
                (f) => (f.unidad_id !== null && Number(f.unidad_id) === sale.id) || coincide(f, sale),
            )
            otroAparato = true
        }
        if (!fila) {
            fila = filas.find((f) => f.unidad_id === null && coincide(f, entra))
            otroAparato = false
        }
        if (!fila) return { cambio: false }
        const cambios: Partial<FilaEquipoCliente> = {
            unidad_id: entra.id,
            serie: normalizarSerie(entra.serie) ?? (otroAparato ? null : fila.serie),
            mac: (entra.mac ? normalizarMac(entra.mac) : null) ?? (otroAparato ? null : fila.mac),
        }
        if (otroAparato) {
            cambios.clave_cifrada = null
            cambios.clave_cambiada_en = null
            cambios.clave_cambiada_por = null
        }
        const campos = await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(fila.id) },
            planoAuditable(fila),
            planoAuditable({ ...fila, ...cambios }),
        )
        await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where('id', fila.id)
            .update({ ...cambios, version: Number(fila.version) + 1, updated_at: new Date() })
        t.anotarAuditoria({ evento: input.evento, equipo_id: Number(fila.id), otro_aparato: otroAparato })
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(fila.id),
            rol: fila.rol,
            accion: otroAparato ? 'reemplazado' : 'editado',
            campos: campos.map((c) => (c === 'password' ? 'clave' : c)),
            clave_cambiada: otroAparato && fila.clave_cifrada !== null,
            origen: 'inventario',
        })
        return { cambio: true }
    }
}
