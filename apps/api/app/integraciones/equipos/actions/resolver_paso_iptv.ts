import { DomainAction, type Transaccion } from '#shared/domain_action'
import { leerAprovisionamiento, marcarPaso } from '#integraciones/equipos/aprovisionamientos'
import { terminarFallido } from '#integraciones/equipos/actions/fallar_aprovisionamiento'
import { emitirAprovisionada } from '#integraciones/equipos/actions/activar_aprovisionamiento'
import { resultadoPasoNodo } from '#core/iptv_aprovisionamiento'

/**
 * `equipos.resolver_paso_iptv` (worker): cierra el paso Nodo de un aprovisionamiento (contrato Iris
 * 0.17.0 §12.2, `contratos/nodo-iptv.md` §7) leyendo el resultado de sus envíos a Nodo:
 *
 * - todos entregados → paso `iptv` hecho, `listo` e `instalacion.aprovisionada` con el bloque `iptv`;
 * - alguno rechazado → `fallido` con `nodo_rechazo` (definitiva) y el `code` de Nodo en `codigo_nodo`;
 * - fallido, descartado o pendiente más de 10 min → `fallido` con `nodo_no_disponible` (reintentable:
 *   Iris reintenta solo este paso con `POST /aprovisionamientos/:id/reintentar-iptv`).
 *
 * El worker la llama solo cuando el resultado ya es final (la espera no deja filas de auditoría): mientras
 * los envíos siguen en la cola, el worker solo lee. Aquí se vuelve a leer con el pedido bloqueado.
 */
export default class ResolverPasoIptv extends DomainAction<{ id: number }, { estado: string }> {
    readonly nombre = 'equipos.resolver_paso_iptv'

    protected async handle(input: { id: number }, t: Transaccion) {
        const fila = await leerAprovisionamiento(input.id, t.trx, { bloquear: true })
        if (!fila || fila.estado !== 'en_proceso' || !fila.iptv?.envios || !fila.iptv.desde) {
            return { estado: fila?.estado ?? 'inexistente' }
        }
        t.fijarEmpresa(fila.empresa_id)
        t.fijarEntidad('aprovisionamiento', fila.id)
        const r = await resultadoPasoNodo(t.trx, fila.iptv.envios, new Date(fila.iptv.desde))
        if (r.estado === 'pendiente') return { estado: 'en_proceso' }
        const ahora = new Date()
        if (r.estado === 'fallido') {
            await terminarFallido(t, fila, marcarPaso(fila.pasos, 'iptv', 'fallido', ahora), {
                causa: r.causa,
                reintentable: r.reintentable,
                detalle: r.detalle,
                codigoNodo: r.codigo,
            })
            t.anotarAuditoria({ causa: r.causa, codigo_nodo: r.codigo })
            return { estado: 'fallido' }
        }
        await t.trx
            .from('integraciones.aprovisionamientos')
            .where('id', fila.id)
            .update({
                estado: 'listo',
                pasos: JSON.stringify(marcarPaso(fila.pasos, 'iptv', 'hecho', ahora)),
                causa: null,
                detalle: null,
                reintentable: false,
                proximo_intento_en: null,
                terminado_en: ahora,
                updated_at: ahora,
            })
        const servicio = (await t.trx
            .from('core.servicios')
            .where('id', fila.servicio_id)
            .select('estado', 'instalado_en')
            .first()) as { estado: string; instalado_en: Date | null }
        await emitirAprovisionada(
            t,
            fila,
            String(servicio.estado),
            servicio.instalado_en ? new Date(servicio.instalado_en) : ahora,
        )
        return { estado: 'listo' }
    }
}
