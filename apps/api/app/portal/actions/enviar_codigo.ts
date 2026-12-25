import { DateTime } from 'luxon'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { emitirCodigoAcceso, type CanalCodigo } from '#portal/actions/solicitar_codigo'

export interface EntradaEnviarCodigo {
    cliente_id: number
    /** la `solicitud` que ya recibió el cliente en la respuesta de `POST /portal/codigo` */
    solicitud: string
    /** ISO; pasado este momento el código ya no sirve y no se envía */
    expira_en: string
    /** IP de la petición original */
    ip: string
}

export type ResultadoEnviarCodigo =
    | { resultado: 'enviado'; canal: CanalCodigo }
    | { resultado: 'limite' | 'sin_destino' | 'vencida' | 'ya_emitido' }

/**
 * Envía el código de acceso que pidió `POST /portal/codigo` por identificador (PORTAL-6). Corre en
 * el worker de la cola `portal-codigos` (`#portal/cola_codigos`), nunca dentro de la petición, así
 * que la respuesta no dice si el cliente existe ni si su canal funciona.
 *
 * - Idempotente por `solicitud`: si ya hay un código con ella (un reintento tras un envío que sí
 *   salió), no hace nada.
 * - Vencida la solicitud no envía (un código que llega tarde no sirve).
 * - Lo demás es `emitirCodigoAcceso`: límite por cliente y hora, destino registrado, solo el hash.
 *   Si el canal falla lanza `EnvioCodigoFallido`: queda auditado como error, la transacción se
 *   revierte (no queda código) y BullMQ reintenta.
 * - Audita el resultado (`auditoria.resultado`, y el canal si salió); nunca el código.
 */
export default class EnviarCodigoPortal extends DomainAction<EntradaEnviarCodigo, ResultadoEnviarCodigo> {
    readonly nombre = 'portal.enviar_codigo'

    protected async handle(input: EntradaEnviarCodigo, t: Transaccion): Promise<ResultadoEnviarCodigo> {
        t.fijarEntidad('cliente', input.cliente_id)
        const resultado = await this.enviar(input, t)
        t.anotarAuditoria(resultado)
        return resultado
    }

    private async enviar(input: EntradaEnviarCodigo, t: Transaccion): Promise<ResultadoEnviarCodigo> {
        const expira = DateTime.fromISO(input.expira_en, { zone: 'utc' })
        if (!expira.isValid || expira <= DateTime.utc()) return { resultado: 'vencida' }

        const existente = await t.trx
            .from('core.portal_codigos')
            .where('solicitud', input.solicitud)
            .select('id')
            .first()
        if (existente) return { resultado: 'ya_emitido' }

        const emitido = await emitirCodigoAcceso(t, {
            clienteId: input.cliente_id,
            servicioId: null,
            ip: input.ip,
            solicitud: input.solicitud,
            expira,
            proposito: 'acceso',
        })
        if (emitido.resultado === 'enviado') return { resultado: 'enviado', canal: emitido.canal }
        return { resultado: emitido.resultado }
    }
}
