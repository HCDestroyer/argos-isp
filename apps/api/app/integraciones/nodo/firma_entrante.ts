import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { Problema, SolicitudInvalida } from '#shared/errores'
import { verificarFirma } from '#integraciones/horus/firma'
import { configNodo } from '#integraciones/nodo/configuracion'

/**
 * Firma de las llamadas Nodo → Argos (`contratos/nodo-iptv.md` §3): `X-Webhook-Signature: v1=<hex
 * HMAC-SHA256 de "timestamp.cuerpo">` con el secreto que generó Argos para la empresa de `X-Empresa-Id`
 * (`secreto_entrada` del conector), timestamp a ±5 min. Para las rutas `/iptv/*` (A1, N-A4): la ruta
 * declara `firmaNodo: true` y `montarRuta` pone este middleware después de `auth` y `empresa` y antes de
 * `autorizar` e idempotencia (una firma mala nunca recibe una respuesta guardada).
 *
 * - Sin `X-Empresa-Id` (o el usuario con varias empresas y ninguna activa): 400.
 * - Conector de esa empresa apagado o sin secreto de entrada: 503 `nodo_apagado`.
 * - Firma que no coincide: 401 `firma_invalida`; timestamp fuera de ventana: 401 `timestamp_fuera_de_ventana`.
 *
 * El cuerpo firmado es el crudo (`request.raw()`), vacío en un GET.
 */

export class NodoApagado extends Problema {
    constructor() {
        super(
            503,
            'nodo_apagado',
            'Conector Nodo apagado',
            'El conector con Nodo de esta empresa está apagado en Argos',
        )
    }
}

export class FirmaNodoInvalida extends Problema {
    constructor(motivo: 'firma_invalida' | 'timestamp_fuera_de_ventana') {
        super(
            401,
            motivo,
            motivo === 'firma_invalida' ? 'Firma inválida' : 'Timestamp fuera de ventana',
            motivo === 'firma_invalida'
                ? 'X-Webhook-Signature no coincide con el cuerpo y el secreto de la empresa'
                : 'X-Webhook-Timestamp tiene más de 5 minutos de desfase',
        )
    }
}

/** Verifica la firma de Nodo de una petición; lanza el problema que toque. */
export async function exigirFirmaNodo(ctx: HttpContext): Promise<void> {
    const empresaId = ctx.empresa?.activa ?? null
    if (!empresaId) throw new SolicitudInvalida('Nodo debe mandar X-Empresa-Id')
    const config = await configNodo(empresaId)
    if (!config.activo || !config.secretoEntrada) throw new NodoApagado()
    const r = verificarFirma({
        secreto: config.secretoEntrada,
        cuerpo: ctx.request.raw() ?? '',
        timestamp: ctx.request.header('x-webhook-timestamp'),
        firma: ctx.request.header('x-webhook-signature'),
    })
    if (!r.ok) throw new FirmaNodoInvalida(r.motivo)
}

/** Middleware con nombre `firmaNodo` (`start/kernel.ts`). */
export default class FirmaNodoMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        await exigirFirmaNodo(ctx)
        return next()
    }
}
