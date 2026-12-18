import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado } from '#shared/errores'
import {
    iniciadoPor,
    leerAprovisionamiento,
    marcarPaso,
    pasosSoloIptv,
} from '#integraciones/equipos/aprovisionamientos'
import { AprovisionamientoEnCurso } from '#integraciones/equipos/equipos'
import { encolarEquipos } from '#integraciones/equipos/cola'
import { terminarFallido } from '#integraciones/equipos/actions/fallar_aprovisionamiento'
import {
    credencialesDelPedido,
    ejecutarPasoNodo,
    validarCredencialesIris,
    type CredencialesIris,
} from '#core/iptv_aprovisionamiento'

export interface EntradaReintentarPasoIptv {
    /** el aprovisionamiento cuyo paso Nodo falló */
    aprovisionamiento_id: number
    iptv?: CredencialesIris | null
    /** `Idempotency-Key` de la petición (la pone la ruta): `iris:aprovisionar-iptv:<orden_id>:<intento>` */
    idempotency_key?: string | null
}

/** 409 `reintento_iptv_no_aplica`: el aprovisionamiento no terminó por el paso Nodo. */
export class ReintentoIptvNoAplica extends Conflicto {
    constructor(detalle: string) {
        super(detalle, 'reintento_iptv_no_aplica', 'Solo se reintenta un paso Nodo fallido')
    }
}

/**
 * `servicios.aprovisionar` del reintento **solo del paso Nodo** (`POST /aprovisionamientos/:id/reintentar-iptv`,
 * contrato Iris 0.17.0 §12.2; `contratos/nodo-iptv.md` §7). Sin ONU, sin comodato y sin volver a activar.
 *
 * - El aprovisionamiento debe haber terminado `fallido` con `nodo_no_disponible` o `nodo_rechazo` (si no,
 *   `409 reintento_iptv_no_aplica`), con el servicio ya activado (no `pendiente_instalacion` ni
 *   `retirado`). Otro aprovisionamiento en curso del servicio: `409 aprovisionamiento_en_curso`.
 * - `iptv { usuario?, contrasena? }` opcional, con las mismas reglas que al aprovisionar.
 * - Crea un aprovisionamiento nuevo `tipo: iptv` (otro id, su propio `instalacion.*` final) con el equipo y
 *   el origen del original, encola el alta a Nodo en esta transacción y responde `202`. Con el conector
 *   apagado queda `fallido` con `nodo_no_disponible` en el acto.
 */
export default class ReintentarPasoIptv extends DomainAction<
    EntradaReintentarPasoIptv,
    { aprovisionamiento_id: number; estado: 'en_proceso' | 'fallido' }
> {
    readonly nombre = 'servicios.aprovisionar'

    protected async handle(input: EntradaReintentarPasoIptv, t: Transaccion) {
        const original = await leerAprovisionamiento(input.aprovisionamiento_id, t.trx)
        if (!original) throw new NoEncontrado(`El aprovisionamiento ${input.aprovisionamiento_id} no existe`)
        t.fijarEmpresa(original.empresa_id)
        t.fijarEntidad('servicio', original.servicio_id)
        const servicio = (await t.trx
            .from('core.servicios')
            .where('id', original.servicio_id)
            .forUpdate()
            .select('estado')
            .first()) as { estado: string } | null
        if (!servicio) throw new NoEncontrado(`El aprovisionamiento ${input.aprovisionamiento_id} no existe`)
        if (
            original.estado !== 'fallido' ||
            (original.causa !== 'nodo_no_disponible' && original.causa !== 'nodo_rechazo')
        ) {
            throw new ReintentoIptvNoAplica(
                `El aprovisionamiento ${original.id} no terminó por el paso Nodo: se reintenta con otro aprovisionamiento`,
            )
        }
        if (servicio.estado === 'pendiente_instalacion' || servicio.estado === 'retirado') {
            throw new ReintentoIptvNoAplica(
                `El servicio ${original.servicio_id} está ${servicio.estado}: no hay paso Nodo que reintentar`,
            )
        }
        const enCurso = (await t.trx
            .from('integraciones.aprovisionamientos')
            .where({ servicio_id: original.servicio_id, estado: 'en_proceso' })
            .select('id', 'origen_tipo')
            .first()) as { id: number; origen_tipo: string | null } | null
        if (enCurso) throw new AprovisionamientoEnCurso(Number(enCurso.id), iniciadoPor(enCurso.origen_tipo))
        const credenciales = credencialesDelPedido(input.iptv)
        await validarCredencialesIris(
            t.trx,
            { id: original.servicio_id, empresa_id: original.empresa_id },
            credenciales,
        )

        const ahora = new Date()
        const [fila] = (await t.trx
            .insertQuery()
            .table('integraciones.aprovisionamientos')
            .insert({
                tipo: 'iptv',
                empresa_id: original.empresa_id,
                servicio_id: original.servicio_id,
                cliente_id: original.cliente_id,
                origen_tipo: original.origen_tipo,
                origen_id: original.origen_id,
                idempotency_key: input.idempotency_key ?? null,
                pasos: JSON.stringify(pasosSoloIptv()),
                equipo: JSON.stringify(original.equipo),
                iptv: JSON.stringify({ usuario: credenciales.usuario ?? null, envios: null, desde: null }),
                tecnico_id_externo: original.tecnico_id_externo,
                iris_actor: t.ctx.iris?.actor ?? null,
                proximo_intento_en: ahora,
                creado_por_tipo: t.ctx.actor.tipo,
                creado_por_id: t.ctx.actor.id,
                request_id: t.ctx.requestId,
            })
            .returning('id')) as Array<{ id: number }>
        const id = Number(fila!.id)
        t.anotarAuditoria({ aprovisionamiento_id: id, tipo: 'iptv', reintenta: original.id })
        const nuevo = (await leerAprovisionamiento(id, t.trx, { bloquear: true }))!
        const paso = await ejecutarPasoNodo(t, original.servicio_id, credenciales)
        if (!paso) {
            await terminarFallido(t, nuevo, marcarPaso(nuevo.pasos, 'iptv', 'fallido', ahora), {
                causa: 'nodo_no_disponible',
                reintentable: true,
                detalle:
                    'El conector con Nodo de la empresa está apagado o incompleto: no se pudo dar de alta la TV',
            })
            return { aprovisionamiento_id: id, estado: 'fallido' as const }
        }
        await t.trx
            .from('integraciones.aprovisionamientos')
            .where('id', id)
            .update({
                iptv: JSON.stringify({
                    usuario: paso.usuario,
                    envios: paso.envios,
                    desde: ahora.toISOString(),
                }),
                updated_at: ahora,
            })
        t.alConfirmar(() => encolarEquipos('aprovisionar', id))
        return { aprovisionamiento_id: id, estado: 'en_proceso' as const }
    }
}
