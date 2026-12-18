import { randomUUID } from 'node:crypto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import {
    TABLA_ENVIOS_NODO,
    vistaEnvio,
    type FilaEnvioNodo,
    type VistaEnvioNodo,
} from '#integraciones/nodo/envios'
import { despertarNodo } from '#integraciones/nodo/cola'

/**
 * `nodo.reintentar_envio` (`POST /integraciones/nodo/envios/:id/reintentar`, §3 0.4.1): vuelve a poner
 * en la cola una llamada `rechazada` (4xx de Nodo) o `fallida` (agotó los reintentos), de la empresa
 * activa. Empieza de cero (intentos 0, ya) con un `X-Webhook-Id` nuevo: es un pedido nuevo, no un
 * reintento automático, y Nodo pudo guardar la respuesta del anterior con su `Idempotency-Key`. El
 * cuerpo y su `version` son los mismos: si otra llamada más nueva del mismo servicio o plan ya llegó,
 * Nodo la descarta con `200` sin cambiar nada (§4.1) y nunca se retrocede. Sale en orden detrás de lo
 * pendiente de su servicio o plan.
 */
export default class ReintentarEnvioNodo extends DomainAction<{ id: number }, VistaEnvioNodo> {
    readonly nombre = 'nodo.reintentar_envio'

    protected async handle(input: { id: number }, t: Transaccion): Promise<VistaEnvioNodo> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        const envio = (await t.trx
            .from(TABLA_ENVIOS_NODO)
            .where({ id: input.id, empresa_id: empresaId })
            .forUpdate()
            .first()) as FilaEnvioNodo | null
        if (!envio) throw new NoEncontrado(`La llamada a Nodo ${input.id} no existe`)
        t.fijarEntidad('envio_nodo', Number(envio.id))
        if (envio.estado !== 'rechazado' && envio.estado !== 'fallido') {
            throw new ReglaNegocio(
                'Solo se reintenta una llamada rechazada o fallida; las pendientes ya se reintentan solas',
                'envio_no_reintentable',
            )
        }
        const [fila] = (await t.trx
            .from(TABLA_ENVIOS_NODO)
            .where('id', envio.id)
            .update(
                {
                    estado: 'pendiente',
                    intentos: 0,
                    proximo_intento_en: new Date(),
                    webhook_id: randomUUID(),
                    reintentos_manuales: envio.reintentos_manuales + 1,
                    request_id: t.ctx.requestId,
                    updated_at: new Date(),
                },
                ['*'],
            )) as FilaEnvioNodo[]
        await t.registrarCambios(
            { tipo: 'envio_nodo', id: Number(envio.id) },
            { estado: envio.estado },
            { estado: 'pendiente' },
        )
        t.alConfirmar(() => despertarNodo(empresaId, envio.clave_orden))
        return vistaEnvio(fila!)
    }
}
