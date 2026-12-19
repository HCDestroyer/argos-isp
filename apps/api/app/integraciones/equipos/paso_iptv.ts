import type { Transaccion } from '#shared/domain_action'
import {
    leerAprovisionamiento,
    marcarPaso,
    pasosSoloIptv,
    type EquipoPedido,
} from '#integraciones/equipos/aprovisionamientos'
import { terminarFallido } from '#integraciones/equipos/actions/fallar_aprovisionamiento'
import { ejecutarPasoNodo, type CredencialesIris } from '#core/iptv_aprovisionamiento'

/** Equipo de un pedido sin equipo (el paso Nodo de `activar-instalacion`): todo null. */
export const EQUIPO_SIN_DATOS = {
    tipo: null,
    serie: null,
    mac: null,
    unidad_id: null,
    modelo: null,
    gestionado: false,
} as unknown as EquipoPedido

/** El equipo gestionado del servicio (si Argos lo conoce), para el pedido del paso Nodo de `activar-instalacion`. */
export async function equipoDelServicio(t: Transaccion, servicioId: number): Promise<EquipoPedido> {
    const e = (await t.trx
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .select('tipo', 'serie', 'mac', 'modelo', 'unidad_id')
        .first()) as Record<string, any> | null
    if (!e) return EQUIPO_SIN_DATOS
    return {
        tipo: e.tipo,
        serie: e.serie ?? null,
        mac: e.mac ?? null,
        unidad_id: e.unidad_id === null || e.unidad_id === undefined ? null : Number(e.unidad_id),
        modelo: e.modelo ?? null,
        gestionado: true,
    }
}

/**
 * Crea un aprovisionamiento `tipo: iptv` (solo el paso Nodo, contrato Iris 0.17.0 §12.2) sobre un
 * servicio ya activado y encola el alta a Nodo en la transacción del llamador. Lo usan el reintento
 * (`reintentar-iptv`) y `activar-instalacion` con `iptv`. No mira la orden de Iris: se acepta con la orden
 * cerrada. Con el conector de Nodo apagado queda `fallido` con `nodo_no_disponible` en el acto (con su
 * `instalacion.fallida`). Devuelve el id y el estado.
 */
export async function crearPasoIptv(
    t: Transaccion,
    datos: {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        origen_tipo: string | null
        origen_id: string | null
        idempotency_key: string | null
        equipo: EquipoPedido
        tecnico_id_externo?: string | null
        credenciales: CredencialesIris
        origen_contrasena: 'iris' | 'argos'
    },
): Promise<{ aprovisionamiento_id: number; estado: 'en_proceso' | 'fallido' }> {
    const ahora = new Date()
    const [fila] = (await t.trx
        .insertQuery()
        .table('integraciones.aprovisionamientos')
        .insert({
            tipo: 'iptv',
            empresa_id: datos.empresa_id,
            servicio_id: datos.servicio_id,
            cliente_id: datos.cliente_id,
            origen_tipo: datos.origen_tipo,
            origen_id: datos.origen_id,
            idempotency_key: datos.idempotency_key,
            pasos: JSON.stringify(pasosSoloIptv()),
            equipo: JSON.stringify(datos.equipo),
            iptv: JSON.stringify({ usuario: datos.credenciales.usuario ?? null, envios: null, desde: null }),
            tecnico_id_externo: datos.tecnico_id_externo ?? null,
            iris_actor: t.ctx.iris?.actor ?? null,
            proximo_intento_en: ahora,
            creado_por_tipo: t.ctx.actor.tipo,
            creado_por_id: t.ctx.actor.id,
            request_id: t.ctx.requestId,
        })
        .returning('id')) as Array<{ id: number }>
    const id = Number(fila!.id)
    const nuevo = (await leerAprovisionamiento(id, t.trx, { bloquear: true }))!
    const paso = await ejecutarPasoNodo(t, datos.servicio_id, datos.credenciales, datos.origen_contrasena)
    if (!paso) {
        await terminarFallido(t, nuevo, marcarPaso(nuevo.pasos, 'iptv', 'fallido', ahora), {
            causa: 'nodo_no_disponible',
            reintentable: true,
            detalle:
                'El conector con Nodo de la empresa está apagado o incompleto: no se pudo dar de alta la TV',
        })
        return { aprovisionamiento_id: id, estado: 'fallido' }
    }
    await t.trx
        .from('integraciones.aprovisionamientos')
        .where('id', id)
        .update({
            iptv: JSON.stringify({ usuario: paso.usuario, envios: paso.envios, desde: ahora.toISOString() }),
            updated_at: ahora,
        })
    // import diferido: la cola importa la activación, que a su vez usa esta función (ciclo de módulos)
    t.alConfirmar(async () => {
        const { encolarEquipos } = await import('#integraciones/equipos/cola')
        await encolarEquipos('aprovisionar', id)
    })
    return { aprovisionamiento_id: id, estado: 'en_proceso' }
}
