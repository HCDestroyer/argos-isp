import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    TABLA_INSTANCIAS,
    instanciaDesdeFila,
    leerFilaInstancia,
} from '#integraciones/equipos/smartolt_instancias'

export interface EntradaDetectarTr069 {
    instancia_id: number
    /** el servicio cuya ONU respondió por el TR-069 integrado */
    servicio_id: number
    /** qué lo demostró: `get_wifi_settings`, `set_wifi_settings`, `enable_tr069`… */
    evidencia: string
}

/**
 * `smartolt.detectar_tr069` (sistema; contrato equipos-olt-acs §10.3, decisión del PM del 3 dic 2026):
 * enciende la marca `tr069` de una cuenta de SmartOLT cuando una de sus ONU respondió por el TR-069
 * integrado. Nunca la enciende si se apagó a mano (`tr069_bloqueado`). Solo deja fila de auditoría
 * cuando la encendió (si ya estaba encendida o bloqueada no hizo nada); el cambio queda en
 * `audit.cambios` y emite `equipos.config_cambiada` (`accion: tr069_detectada`).
 */
export default class DetectarTr069SmartOlt extends DomainAction<
    EntradaDetectarTr069,
    { encendida: boolean }
> {
    readonly nombre = 'smartolt.detectar_tr069'

    protected override auditarExito(salida: { encendida: boolean }): boolean {
        return salida.encendida
    }

    protected async handle(input: EntradaDetectarTr069, t: Transaccion): Promise<{ encendida: boolean }> {
        const fila = await leerFilaInstancia(input.instancia_id, t.trx, { bloquear: true })
        if (!fila || fila.tr069 || fila.tr069_bloqueado) return { encendida: false }
        t.fijarEntidad('instancia_smartolt', input.instancia_id)
        t.fijarEmpresa(fila.empresa_id === null ? null : Number(fila.empresa_id))
        await t.trx
            .from(TABLA_INSTANCIAS)
            .where('id', input.instancia_id)
            .update({ tr069: true, version: fila.version + 1, updated_at: new Date() })
        await t.registrarCambios(
            { tipo: 'instancia_smartolt', id: input.instancia_id },
            { tr069: false },
            { tr069: true },
        )
        t.anotarAuditoria({ servicio_id: input.servicio_id, evidencia: input.evidencia })
        await t.emit('equipos.config_cambiada', {
            sistema: 'smartolt',
            empresa_id: fila.empresa_id === null ? null : Number(fila.empresa_id),
            instancia_id: input.instancia_id,
            accion: 'tr069_detectada',
            campos: ['tr069'],
            operativa: instanciaDesdeFila(fila).operativa,
        })
        return { encendida: true }
    }
}
