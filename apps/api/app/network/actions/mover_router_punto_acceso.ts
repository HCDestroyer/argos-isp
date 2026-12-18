import { usuarioDelActor } from '#shared/contexto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, Problema, ValidacionFallida } from '#shared/errores'
import { verificarVersion } from '#shared/version'
import { exigirVisible } from '#network/red_acceso/reglas'
import { emitirRedAcceso } from '#network/red_acceso/reglas'
import { emitirRedesCambiadas } from '#network/conexion/tunel_corte'
import {
    emitirPuntoAcceso,
    fijarRangoPunto,
    puntoParaAuditoria,
    verPuntoAcceso,
    type PuntoAccesoVista,
} from '#network/red_acceso/puntos_acceso'
import { abrirTramoRouter, entidadPunto } from '#network/red_acceso/puntos_acceso_edicion'
import { libresDeRed, libresSinPunto } from '#network/red_acceso/movimientos'
import { verVlan, vlanParaAuditoria } from '#network/red_acceso/consultas'
import { encolarMovimientos } from '#network/red_acceso/cola_movimientos'

export interface EntradaMoverRouterPunto {
    id: number
    version: number
    router_id: number
    /** solo cuenta si el punto tiene rango; por defecto `automatico`; `red` usa `red_id` */
    rango?: 'automatico' | 'red' | 'mover_red'
    red_id?: number
    motivo: string
}

export interface SalidaMoverRouterPunto {
    movimiento_id: number
    estado: 'en_curso'
    total: number
    movidos: number
}

const rangoInsuficiente = (servicios: number, libres: number, redId: number | null) =>
    new Problema(
        422,
        'rango_insuficiente',
        'El rango no alcanza',
        `Hay ${servicios} servicios que necesitan IPv4 y ${redId ? `la red ${redId}` : 'el router nuevo'} solo tiene ${libres} libres: no se movió nada`,
        [
            { field: 'servicios', message: String(servicios), rule: 'rango_insuficiente' },
            { field: 'libres', message: String(libres), rule: 'rango_insuficiente' },
            ...(redId ? [{ field: 'red_id', message: String(redId), rule: 'rango_insuficiente' }] : []),
        ],
    )

/**
 * Mueve un punto de acceso (puerto PON o antena) a otro router (`contratos/antenas.md` §8, pedido del PM
 * del 3 dic 2026). **Nada lo limita**: no consulta al router anterior (puede estar caído; `routeros` lo
 * limpia cuando vuelve). Todo o nada antes de empezar: el rango se elige y se valida aquí (422
 * `rango_insuficiente` con los números si no caben; nada cambia). Luego, en esta transacción, el punto
 * pasa al router nuevo con su historial y su rango, las VLAN del router anterior se desligan, y cada
 * servicio queda `pendiente` en el movimiento. El job (`procesarMovimientosPuntos`) mueve cada servicio
 * con su propia `servicios.editar` (diff, `servicio.config_cambiada` con `router` e `ips`).
 *
 * Un movimiento abierto por punto (409 `movimiento_en_curso`). Las IP públicas nunca detienen nada.
 */
export default class MoverRouterPuntoAcceso extends DomainAction<
    EntradaMoverRouterPunto,
    SalidaMoverRouterPunto
> {
    readonly nombre = 'puntos_acceso.mover_router'

    protected async handle(input: EntradaMoverRouterPunto, t: Transaccion): Promise<SalidaMoverRouterPunto> {
        await t.trx.from('network.puntos_acceso').where('id', input.id).forUpdate().first()
        const antes = await verPuntoAcceso(input.id, t.trx)
        t.fijarEntidad(entidadPunto(antes.tipo), antes.id)
        exigirVisible(t.ctx, antes.empresa_id)
        t.fijarEmpresa(antes.empresa_id ?? t.ctx.empresaId ?? null)
        verificarVersion('network.puntos_acceso', antes.id, antes.version, input.version)
        if (antes.movimiento_en_curso_id !== null) {
            throw new Conflicto(
                `«${antes.etiqueta}» ya se está moviendo (movimiento ${antes.movimiento_en_curso_id})`,
                'movimiento_en_curso',
                'Movimiento en curso',
            )
        }
        const router = await t.trx.from('network.routers').where('id', input.router_id).select('id').first()
        if (!router) {
            throw new ValidacionFallida([
                { field: 'router_id', message: 'El router no existe', rule: 'exists' },
            ])
        }
        if (antes.router_id === input.router_id) {
            throw new ValidacionFallida([
                { field: 'router_id', message: 'El punto ya está en ese router', rule: 'mismo_router' },
            ])
        }

        const servicios = (await t.trx
            .from('core.servicios as s')
            .where('s.punto_acceso_id', antes.id)
            .whereNot('s.estado', 'retirado')
            .orderBy('s.id')
            .select(
                's.id',
                's.router_id',
                t.trx.raw(
                    `(SELECT a.ip FROM network.ipv4_asignaciones a WHERE a.servicio_id = s.id AND a.fin IS NULL LIMIT 1) AS ipv4`,
                ),
                t.trx
                    .raw(`EXISTS (SELECT 1 FROM network.ipv4_asignaciones a JOIN network.redes_ipv4 r ON r.id = a.red_id
                                    WHERE a.servicio_id = s.id AND a.fin IS NULL AND NOT r.publica) AS ipv4_privada`),
            )) as Array<{ id: number; router_id: number | null; ipv4: string | null; ipv4_privada: boolean }>
        // los que tendrán que tomar una IPv4 privada en el router nuevo (los de IP pública siguen otra regla)
        const necesitan = servicios.filter((s) => s.ipv4_privada).length

        const { rango, redIds } = await this.resolverRango(t, antes, input, necesitan)

        // el punto pasa al router nuevo
        await t.trx
            .from('network.puntos_acceso')
            .where('id', antes.id)
            .update({
                router_id: input.router_id,
                version: t.trx.knexRawQuery('version + 1'),
                updated_at: t.trx.knexRawQuery('now()'),
            } as Record<string, unknown>)
        if (rango.modo !== 'mover_red') {
            await fijarRangoPunto(t, { id: antes.id, router_id: input.router_id }, redIds)
        }
        // sus VLAN de otro router se desligan (son configuración del router anterior)
        for (const vlan of antes.vlans.filter((v) => v.router_id !== input.router_id)) {
            const vAntes = await verVlan(vlan.id, t.trx)
            await t.trx
                .from('network.vlans')
                .where('id', vlan.id)
                .update({
                    puerto_pon_id: null,
                    version: t.trx.knexRawQuery('version + 1'),
                    updated_at: t.trx.knexRawQuery('now()'),
                } as Record<string, unknown>)
            const vDespues = await verVlan(vlan.id, t.trx)
            await t.registrarCambios(
                { tipo: 'vlan', id: vlan.id },
                vlanParaAuditoria(vAntes),
                vlanParaAuditoria(vDespues),
            )
            await emitirRedAcceso(t, {
                router_id: vDespues.router_id,
                empresa_id: vDespues.empresa_id,
                entidad: 'vlan',
                entidad_id: vlan.id,
                accion: 'editada',
                estado: vDespues.estado,
                campos: ['punto_acceso_id'],
            })
        }

        const [mov] = (await t.trx
            .insertQuery()
            .table('network.puntos_acceso_movimientos')
            .insert({
                punto_acceso_id: antes.id,
                empresa_id: antes.empresa_id,
                de_router_id: antes.router_id,
                a_router_id: input.router_id,
                rango: JSON.stringify(rango),
                motivo: input.motivo,
                iniciado_por: usuarioDelActor(t.ctx.actor),
                actor: JSON.stringify(t.ctx.actor),
                request_id: t.ctx.requestId,
                empresa_activa_id: t.ctx.empresaId ?? null,
            })
            .returning('id')) as Array<{ id: number }>
        const movimientoId = Number(mov!.id)
        if (servicios.length > 0) {
            await t.trx
                .insertQuery()
                .table('network.puntos_acceso_movimientos_servicios')
                .multiInsert(
                    servicios.map((s) => ({
                        movimiento_id: movimientoId,
                        servicio_id: s.id,
                        de_router_id: s.router_id,
                        ipv4_anterior: s.ipv4,
                    })),
                )
        }
        await abrirTramoRouter(t, antes.id, input.router_id, {
            motivo: input.motivo,
            movimiento_id: movimientoId,
        })

        const despues = await verPuntoAcceso(antes.id, t.trx)
        const campos = await t.registrarCambios(
            { tipo: entidadPunto(antes.tipo), id: antes.id },
            puntoParaAuditoria(antes),
            puntoParaAuditoria(despues),
        )
        await emitirPuntoAcceso(t, despues, 'movida', campos)
        if (antes.router_id !== null) {
            // el router anterior también reconcilia (sus objetos del punto sobran) y relee sus redes
            await t.emit('red_acceso.cambiada', {
                router_id: antes.router_id,
                empresa_id: antes.empresa_id,
                entidad: antes.tipo === 'pon' ? 'puerto_pon' : 'antena',
                entidad_id: antes.id,
                accion: 'movida',
                estado: null,
                campos,
            })
        }
        if (rango.modo === 'mover_red') {
            await emitirRedesCambiadas(t, [input.router_id, ...(antes.router_id ? [antes.router_id] : [])])
        }
        t.anotarAuditoria({ movimiento_id: movimientoId, servicios: servicios.length, rango })
        t.alConfirmar(() => encolarMovimientos())
        if (servicios.length === 0) {
            // nada que mover: el movimiento termina aquí mismo
            await t.trx
                .from('network.puntos_acceso_movimientos')
                .where('id', movimientoId)
                .update({ estado: 'terminado', terminado_en: t.trx.knexRawQuery('now()') } as Record<
                    string,
                    unknown
                >)
            await t.emit('punto_acceso.movido', {
                movimiento_id: movimientoId,
                punto_acceso_id: antes.id,
                tipo: antes.tipo,
                empresa_id: antes.empresa_id,
                de_router_id: antes.router_id,
                a_router_id: input.router_id,
                estado: 'terminado',
                total: 0,
                movidos: 0,
                fallidos: 0,
                ip_publica_pendiente: 0,
            })
        }
        return { movimiento_id: movimientoId, estado: 'en_curso', total: servicios.length, movidos: 0 }
    }

    /**
     * Rango en el router nuevo (§8 regla 2). Sin rango (bridge) basta con que el router nuevo tenga IPv4
     * libres fuera de los rangos de sus puntos. Con rango: `{ red_id }`, la primera red libre que alcance
     * (`automatico`) o las mismas redes, que pasan al router nuevo (`mover_red`, solo si nadie más las usa).
     */
    private async resolverRango(
        t: Transaccion,
        punto: PuntoAccesoVista,
        input: EntradaMoverRouterPunto,
        necesitan: number,
    ): Promise<{
        rango: { modo: 'red' | 'automatico' | 'mover_red' | 'sin_rango'; red_ids: number[] }
        redIds: number[]
    }> {
        if (punto.redes_ipv4.length === 0) {
            const libres = await libresSinPunto(t.trx, input.router_id)
            if (libres < necesitan) throw rangoInsuficiente(necesitan, libres, null)
            return { rango: { modo: 'sin_rango', red_ids: [] }, redIds: [] }
        }
        const pedido = input.rango ?? 'automatico'
        if (pedido === 'mover_red') {
            const ids = punto.redes_ipv4.map((r) => r.id)
            const ajenas = (await t.trx
                .from('network.ipv4_asignaciones as a')
                .join('core.servicios as s', 's.id', 'a.servicio_id')
                .whereIn('a.red_id', ids)
                .whereNull('a.fin')
                .where((w) => w.whereNull('s.punto_acceso_id').orWhereNot('s.punto_acceso_id', punto.id))
                .count('* as n')) as Array<{ n: string | number }>
            const servidores = (await t.trx
                .from('network.servidores_pppoe')
                .whereIn('red_ipv4_id', ids)
                .count('* as n')) as Array<{ n: string | number }>
            if (Number(ajenas[0]?.n ?? 0) > 0 || Number(servidores[0]?.n ?? 0) > 0) {
                throw new Problema(
                    422,
                    'red_en_uso',
                    'Red en uso en el router anterior',
                    'Otra cosa del router anterior usa el rango (servicios de otro punto o un servidor PPPoE): elige un rango del router nuevo',
                    [{ field: 'rango', message: 'red en uso', rule: 'red_en_uso' }],
                )
            }
            for (const id of ids) {
                await t.trx.from('network.redes_ipv4').where('id', id).update({ router_id: input.router_id })
                await t.registrarCambios(
                    { tipo: 'red_ipv4', id },
                    { router_id: punto.router_id },
                    { router_id: input.router_id },
                )
            }
            return { rango: { modo: 'mover_red', red_ids: ids }, redIds: ids }
        }
        if (pedido === 'red') {
            if (!input.red_id) {
                throw new ValidacionFallida([
                    { field: 'red_id', message: 'Indica la red del router nuevo', rule: 'required' },
                ])
            }
            const red = (await t.trx
                .from('network.redes_ipv4')
                .where('id', input.red_id)
                .forUpdate()
                .select('id', 'router_id', 'punto_acceso_id')
                .first()) as { id: number; router_id: number; punto_acceso_id: number | null } | null
            if (!red || Number(red.router_id) !== input.router_id) {
                throw new ValidacionFallida([
                    {
                        field: 'red_id',
                        message: 'La red no existe o no es del router nuevo',
                        rule: 'red',
                    },
                ])
            }
            if (red.punto_acceso_id !== null && Number(red.punto_acceso_id) !== punto.id) {
                throw new Conflicto('La red ya es el rango de otro punto de acceso', 'red_de_otro_punto')
            }
            const libres = await libresDeRed(t.trx, red.id)
            if (libres < necesitan) throw rangoInsuficiente(necesitan, libres, red.id)
            return { rango: { modo: 'red', red_ids: [Number(red.id)] }, redIds: [Number(red.id)] }
        }
        const candidatas = (await t.trx
            .from('network.redes_ipv4')
            .where('router_id', input.router_id)
            .whereNull('punto_acceso_id')
            .where('publica', false)
            .where('gestion', false)
            .orderBy('id')
            .select('id')) as Array<{ id: number }>
        let mejor = 0
        for (const c of candidatas) {
            const libres = await libresDeRed(t.trx, Number(c.id))
            if (libres >= necesitan && libres > 0) {
                return { rango: { modo: 'automatico', red_ids: [Number(c.id)] }, redIds: [Number(c.id)] }
            }
            mejor = Math.max(mejor, libres)
        }
        throw rangoInsuficiente(necesitan, mejor, null)
    }
}
