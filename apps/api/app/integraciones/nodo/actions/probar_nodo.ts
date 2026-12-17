import { DomainAction, type Transaccion } from '#shared/domain_action'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import {
    TABLA_CONECTOR_NODO,
    configDesdeFila,
    type FilaConectorNodo,
} from '#integraciones/nodo/configuracion'
import { leerDeNodo } from '#integraciones/nodo/http'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { operativoDeFila, vistaDeFila, type VistaConectorNodo } from '#integraciones/nodo/panel'

export interface ResultadoProbarNodo {
    ok: boolean
    latencia_ms: number | null
    error: string | null
    /** cuántos grupos de canales devolvió Nodo (null si falló) */
    grupos_canales: number | null
    config: VistaConectorNodo
}

/**
 * `nodo.probar` (`POST /integraciones/nodo/probar`): «Probar conexión» con la configuración **guardada**
 * de la empresa activa: `GET /integracion/grupos-canales` con el token y la firma de Argos. Una respuesta
 * 2xx prueba URL, token, lista de IPs y que Nodo acepta la firma.
 *
 * - Guarda el resultado sin tocar la `version`. No lanza si Nodo falla: devuelve el error (sin secretos).
 * - Sin URL, token o secreto: `ok: false` sin llamar.
 * - Emite `nodo.config_cambiada` (`accion: probada`) solo si cambió `operativo`.
 */
export default class ProbarNodo extends DomainAction<Record<string, never>, ResultadoProbarNodo> {
    readonly nombre = 'nodo.probar'

    protected async handle(_input: Record<string, never>, t: Transaccion): Promise<ResultadoProbarNodo> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        t.fijarEntidad('conector_nodo', empresaId)
        const fila = ((await t.trx
            .from(TABLA_CONECTOR_NODO)
            .where('empresa_id', empresaId)
            .forUpdate()
            .first()) ?? null) as FilaConectorNodo | null
        const config = configDesdeFila(fila, empresaId)
        if (!fila || !config.urlBase || !config.token || !config.secretoSalida) {
            return {
                ok: false,
                latencia_ms: null,
                error: 'Falta la URL de Nodo, su token o su secreto de firma',
                grupos_canales: null,
                config: await vistaDeFila(fila, empresaId, t.ctx, t.trx),
            }
        }
        const operativoAntes = operativoDeFila(fila, empresaId)
        const inicio = Date.now()
        let error: string | null = null
        let grupos: number | null = null
        try {
            // la prueba vale aunque el conector esté apagado: se prueba antes de encender
            const json = await leerDeNodo<unknown>({ ...config, activo: true }, '/integracion/grupos-canales')
            const lista = Array.isArray(json) ? json : (json as { data?: unknown } | null)?.data
            grupos = Array.isArray(lista) ? lista.length : 0
        } catch (e) {
            error = mensajeErrorSeguro(e).slice(0, 500)
        }
        const latencia = Date.now() - inicio
        const cambios = {
            probado_en: new Date(),
            prueba_ok: error === null,
            prueba_error: error,
            prueba_latencia_ms: latencia,
            probado_por_id: t.ctx.actor.tipo === 'usuario' ? t.ctx.actor.id : null,
        }
        await t.trx.from(TABLA_CONECTOR_NODO).where('empresa_id', empresaId).update(cambios)
        const despues = { ...fila, ...cambios } as FilaConectorNodo
        const operativo = operativoDeFila(despues, empresaId)
        if (operativo !== operativoAntes) {
            await t.emit('nodo.config_cambiada', {
                empresa_id: empresaId,
                accion: 'probada',
                campos: ['prueba_ok'],
                activo: despues.activo,
                operativo,
            })
        }
        return {
            ok: error === null,
            latencia_ms: latencia,
            error,
            grupos_canales: grupos,
            config: await vistaDeFila(despues, empresaId, t.ctx, t.trx),
        }
    }
}
