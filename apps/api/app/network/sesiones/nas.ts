import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { RegistroAccounting } from '#network/sesiones/registro'
import { limpiarErroresEnValor } from '#shared/error_seguro'

/**
 * RADIUS-9 (auditoría de seguridad dic-2026, `docs/seguridad/auditoria-2026-12/radius.md`): un NAS solo
 * manda accounting de los `user_ppp` de sus propios servicios.
 *
 * `nas_router_id` lo pone `aaa` con el cliente RADIUS que FreeRADIUS eligió por la IP de origen y verificó
 * con el secret (`services/aaa/src/nas.ts`). Se compara, con los routers unidos resueltos al que quedó:
 *
 * - `nas_ip_ajena`: el `NAS-IP-Address` del paquete es la `nas_ip` de **otro** router. Un NAS registrado
 *   que la falsifique podría cerrar las sesiones de otro (Stop, Accounting-On) o pisar las suyas.
 * - `nas_distinto`: el servicio del `user_ppp` es de otro router y ese router no tiene
 *   `permitir_otros_nas`.
 *
 * Sin `nas_router_id` (clientes fijos de `clients.conf`, jobs anteriores) o con un router que ya no existe
 * no se compara nada: lo de antes.
 */

export type MotivoNasAjeno = 'nas_distinto' | 'nas_ip_ajena'

/**
 * `RADIUS_NAS_MODO` (la misma variable en `aaa`): `rechazar` aplica RADIUS-9; `registrar` solo deja la fila
 * en `audit.red` (`modo: registrar`) para ver quién quedaría afuera, sin rechazar ni ignorar nada. Sin la
 * variable (o con otro valor): `registrar`, que nunca corta a nadie. `instalar.sh` pone `rechazar` en las
 * instalaciones nuevas y `argosisp actualizar` `registrar` en las que ya existían. `nas_ip_ajena` se ignora
 * en los dos modos (`ignorarSiempre`).
 */
export type ModoNas = 'registrar' | 'rechazar'

export function modoNas(): ModoNas {
    return process.env.RADIUS_NAS_MODO === 'rechazar' ? 'rechazar' : 'registrar'
}

/**
 * ¿Se ignora el paquete? `nas_ip_ajena` siempre: la sesión se identifica por `(nas_ip, acct_session_id)`,
 * así que un Stop o un Accounting-On con la `nas_ip` de otro router cierra sesiones ajenas, y ningún NAS
 * legítimo manda la IP de otro router registrado. `nas_distinto` solo en modo `rechazar`.
 */
export function ignorarPaquete(ajeno: NasAjeno, modo: ModoNas = modoNas()): boolean {
    return ajeno.motivo === 'nas_ip_ajena' || modo === 'rechazar'
}

export interface NasAjeno {
    motivo: MotivoNasAjeno
    /** Router del NAS que mandó el paquete (el que quedó, si estaba unido) */
    nasRouterId: number
    /** Servicio del `user_ppp` (solo con `nas_distinto`) */
    servicioId: number | null
    /** Router dueño: el del servicio (`nas_distinto`) o el de la `nas_ip` (`nas_ip_ajena`) */
    routerDuenoId: number
    /** Empresa del servicio o, sin servicio, la sugerida del NAS (para `audit.red.empresa_id`) */
    empresaId: number | null
}

interface FilaRouter {
    id: number | string
    empresa_sugerida_id: number | string | null
}

async function routerEfectivo(
    cliente: QueryClientContract,
    donde: { id: number } | { nasIp: string },
): Promise<{ id: number; empresaId: number | null } | null> {
    const q = cliente
        .from('network.routers as r')
        .leftJoin('network.routers as u', 'u.id', 'r.unido_a_id')
        .select(
            cliente.raw('coalesce(u.id, r.id) AS id'),
            cliente.raw('coalesce(u.empresa_sugerida_id, r.empresa_sugerida_id) AS empresa_sugerida_id'),
        )
    if ('id' in donde) q.where('r.id', donde.id)
    else q.whereRaw('r.nas_ip = ?::inet', [donde.nasIp])
    const fila = (await q.first()) as FilaRouter | null
    if (!fila) return null
    return {
        id: Number(fila.id),
        empresaId: fila.empresa_sugerida_id === null ? null : Number(fila.empresa_sugerida_id),
    }
}

/** null si el NAS puede mandar este paquete; si no, por qué (el paquete se ignora). */
export async function nasAjeno(
    cliente: QueryClientContract,
    r: Pick<RegistroAccounting, 'tipo' | 'nas_ip' | 'user_ppp' | 'nas_router_id'>,
): Promise<NasAjeno | null> {
    if (!r.nas_router_id) return null
    const nas = await routerEfectivo(cliente, { id: r.nas_router_id })
    if (!nas) return null

    const porIp = r.nas_ip ? await routerEfectivo(cliente, { nasIp: r.nas_ip }) : null
    if (porIp && porIp.id !== nas.id) {
        return {
            motivo: 'nas_ip_ajena',
            nasRouterId: nas.id,
            servicioId: null,
            routerDuenoId: porIp.id,
            empresaId: nas.empresaId,
        }
    }
    if (r.tipo === 'Accounting-On' || r.tipo === 'Accounting-Off' || !r.user_ppp) return null

    const servicio = (await cliente
        .from('core.servicios as s')
        .join('network.routers as r', 'r.id', 's.router_id')
        .where('s.user_ppp', r.user_ppp)
        .select('s.id', 's.router_id', 's.empresa_id', 'r.permitir_otros_nas')
        .first()) as {
        id: number | string
        router_id: number | string
        empresa_id: number | string | null
        permitir_otros_nas: boolean
    } | null
    if (!servicio || Number(servicio.router_id) === nas.id || servicio.permitir_otros_nas) return null
    return {
        motivo: 'nas_distinto',
        nasRouterId: nas.id,
        servicioId: Number(servicio.id),
        routerDuenoId: Number(servicio.router_id),
        empresaId: servicio.empresa_id === null ? null : Number(servicio.empresa_id),
    }
}

/**
 * Fila de `audit.red` (tipo `radius`) de un paquete rechazado o ignorado por RADIUS-9. `router_id` es el
 * NAS que lo mandó (el que se ve en «Eventos de red» de ese router) y `servicio_id` el servicio ajeno.
 */
export async function registrarNasAjeno(
    cliente: QueryClientContract,
    ajeno: NasAjeno,
    datos: {
        operacion: 'access-request' | 'accounting'
        tipo?: string
        user_ppp: string
        nas_ip: string | null
        request_id?: string | null
        /** Modo con el que se decidió (por defecto el vigente) */
        modo?: ModoNas
    },
): Promise<void> {
    const modo = datos.modo ?? modoNas()
    const ignorado = ignorarPaquete(ajeno, modo)
    await cliente
        .insertQuery()
        .table('audit.red')
        .insert({
            tipo: 'radius',
            router_id: ajeno.nasRouterId,
            servicio_id: ajeno.servicioId,
            empresa_id: ajeno.empresaId,
            comando: JSON.stringify(
                limpiarErroresEnValor({
                    operacion: datos.operacion,
                    ...(datos.tipo ? { tipo: datos.tipo } : {}),
                    user_ppp: datos.user_ppp,
                    nas_ip: datos.nas_ip,
                    nas_router_id: ajeno.nasRouterId,
                    router_dueno_id: ajeno.routerDuenoId,
                    request_id: datos.request_id ?? null,
                }),
            ),
            respuesta: JSON.stringify(
                limpiarErroresEnValor({
                    // registrar: el paquete siguió su curso normal (aaa decidió como siempre; el worker lo procesó)
                    resultado: !ignorado
                        ? 'registrado'
                        : datos.operacion === 'access-request'
                          ? 'Access-Reject'
                          : 'ignorado',
                    motivo: ajeno.motivo,
                    modo,
                }),
            ),
            ok: false,
        })
}
