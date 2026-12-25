import { DomainAction, type Transaccion } from '#shared/domain_action'
import { LOCK_ROUTEROS_SERVICIO } from '#network/routeros/dispatcher'
import { sincronizarCodigoCorte } from '#portal/codigos_corte'
import { ipEnSesionVigente } from '#portal/actions/abrir_sesion_corte'

export interface EntradaEmitirCodigoCorteIp {
    servicio_id: number
    /** IP con la que el portal identificó al servicio (auditoría y marca de entrega sin PPPoE) */
    ip: string
}

export interface CodigoCorteEmitido {
    /** código abierto de la suspensión; null si el servicio ya no está suspendido */
    codigo: string | null
    /** se creó ahora (con `portal.codigo_corte_emitido`) */
    creado: boolean
    /** se marcó ahora como entregado a una IP sin sesión PPPoE (PORTAL-2) */
    marcado: boolean
}

/**
 * Primer salto del corte (`contratos/corte-identificacion.md` §5 ter.1): el portal identificó al
 * suspendido por una IP de cliente (túnel WireGuard, LAN del ISP o IPv6, sin NAT) y le entrega el código
 * de su suspensión para el segundo salto (`/corte?c=`), que puede volver a salir por Internet.
 *
 * - Solo un servicio `suspendido` (P5: un código por suspensión). Reutiliza el abierto o crea uno con
 *   `sincronizarCodigoCorte` (emite `portal.codigo_corte_emitido`, nunca el código).
 * - Toma el candado del servicio de `routeros.aplicar_servicio` y relee el estado: un código nunca queda
 *   abierto en un servicio reactivado (si ganó la carrera, el `servicio.estado_cambiado` siguiente lo cierra).
 * - Si la IP no está en una sesión PPPoE vigente del servicio (router `ip_estatica` o `dhcp_fija`), marca
 *   el código con `entregado_sin_sesion_en` (PORTAL-2): «Ver mi cuenta» con ese código exigirá lo mismo que
 *   por IP (`AbrirSesionCorte`). La marca no se quita: el código ya salió hacia esa IP.
 * - Auditoría solo cuando crea un código o lo marca (reutilizar el abierto es una lectura que se repite en
 *   cada sonda del sistema operativo). La entrada no lleva el código.
 */
export default class EmitirCodigoCortePorIp extends DomainAction<
    EntradaEmitirCodigoCorteIp,
    CodigoCorteEmitido
> {
    readonly nombre = 'portal.codigo_corte.emitir'

    protected auditarExito(salida: CodigoCorteEmitido): boolean {
        return salida.creado || salida.marcado
    }

    protected async handle(input: EntradaEmitirCodigoCorteIp, t: Transaccion): Promise<CodigoCorteEmitido> {
        t.fijarEntidad('servicio', input.servicio_id)
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [
            LOCK_ROUTEROS_SERVICIO,
            input.servicio_id,
        ])
        const servicio = (await t.trx
            .from('core.servicios')
            .where('id', input.servicio_id)
            .select('estado', 'router_id', 'empresa_id')
            .first()) as { estado: string; router_id: number | string; empresa_id: number | string } | null
        if (!servicio || servicio.estado !== 'suspendido') {
            return { codigo: null, creado: false, marcado: false }
        }
        t.fijarEmpresa(Number(servicio.empresa_id))
        const abierto = (await t.trx
            .from('core.codigos_corte')
            .where('servicio_id', input.servicio_id)
            .whereNull('cerrado_en')
            .select('codigo')
            .first()) as { codigo: string } | null
        let codigo = abierto?.codigo ?? null
        if (!abierto) {
            const creado = await sincronizarCodigoCorte(
                t,
                {
                    servicio_id: input.servicio_id,
                    estado: servicio.estado,
                    router_id: Number(servicio.router_id),
                },
                true,
            )
            codigo = creado.codigo
        }
        if (codigo === null) return { codigo: null, creado: false, marcado: false }
        const marcado = (await ipEnSesionVigente(t.trx, input.servicio_id, input.ip))
            ? false
            : await marcarEntregaSinSesion(t, codigo)
        if (marcado) t.anotarAuditoria({ entregado_sin_sesion_pppoe: true })
        return { codigo, creado: !abierto, marcado }
    }
}

/** Marca el código como entregado sin sesión PPPoE; true solo la primera vez. */
async function marcarEntregaSinSesion(t: Transaccion, codigo: string): Promise<boolean> {
    const filas = (await t.trx
        .from('core.codigos_corte')
        .where('codigo', codigo)
        .whereNull('entregado_sin_sesion_en')
        .update({ entregado_sin_sesion_en: t.trx.knexRawQuery('now()') })) as unknown as number
    return Number(filas) > 0
}
