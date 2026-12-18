import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    TABLA_CORTES_MANUALES,
    corteAbierto,
    payloadCorteManual,
    type FilaCorteManual,
} from '#integraciones/equipos/cortes_manuales'

export interface EntradaCancelarCorteManual {
    solicitud_id: number
    /**
     * por qué: `reactivado` (el servicio volvió a navegar), `suspendido` (una reconexión que ya no toca),
     * `hecho_remoto` (SmartOLT o el ACS lo hizo después de pedirlo a Iris, T3b/T3c)
     */
    motivo: 'reactivado' | 'suspendido' | 'retirado' | 'hecho_remoto'
}

export interface SalidaCancelarCorteManual {
    cambio: boolean
}

/**
 * `cortes_manuales.cancelar` (lote T3a; contrato Iris 0.15.0 §13.2, B4): Argos ya no necesita la
 * solicitud abierta. Anidada (consumidor de `servicio.estado_cambiado` y `cortes_manuales.solicitar`).
 *
 * - Solo una abierta (`solicitada`, `en_curso` o `sin_iris`, sin cancelación pedida); otra: sin cambio.
 * - `sin_iris`: queda `cancelada` al momento (nadie la estaba haciendo).
 * - Con Iris: `cancelada_en` y `version` + 1; el estado sigue siendo el de Iris hasta que conteste
 *   `cancelada` o, si ya cortó, `resuelta` (entonces Argos pide la reconexión).
 * - Emite `servicio.corte_manual_cancelado` con la `version` nueva y la misma `accion`.
 */
export default class CancelarCorteManual extends DomainAction<
    EntradaCancelarCorteManual,
    SalidaCancelarCorteManual
> {
    readonly nombre = 'cortes_manuales.cancelar'

    protected async handle(
        input: EntradaCancelarCorteManual,
        t: Transaccion,
    ): Promise<SalidaCancelarCorteManual> {
        const fila = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('id', input.solicitud_id)
            .forUpdate()
            .first()) as FilaCorteManual | null
        if (!fila) return { cambio: false }
        t.fijarEmpresa(Number(fila.empresa_id))
        t.fijarEntidad('servicio', Number(fila.servicio_id))
        if (!corteAbierto(fila)) return { cambio: false }
        const cambios: Partial<FilaCorteManual> =
            fila.estado === 'sin_iris'
                ? { estado: 'cancelada', cancelada_en: new Date(), resuelta_en: new Date() }
                : { cancelada_en: new Date() }
        const [despues] = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('id', fila.id)
            .update(
                {
                    ...cambios,
                    version: t.trx.knexRawQuery('version + 1'),
                    updated_at: t.trx.knexRawQuery('now()'),
                },
                ['*'],
            )) as FilaCorteManual[]
        await t.registrarCambios(
            { tipo: 'corte_manual', id: Number(fila.id) },
            { estado: fila.estado, cancelada_en: null, version: fila.version },
            { estado: despues!.estado, cancelada_en: despues!.cancelada_en, version: despues!.version },
        )
        await t.emit('servicio.corte_manual_cancelado', payloadCorteManual(despues!))
        return { cambio: true }
    }
}
