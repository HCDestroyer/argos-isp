import { createHash } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import db from '@adonisjs/lucid/services/db'
import { Problema, SolicitudInvalida } from '#shared/errores'
import { ID_WEBHOOK_MAXIMO, verificarFirma } from '#integraciones/horus/firma'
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
 *
 * Firma v2 (aceptada por Argos con el contrato Iris 0.19.0, `contratos/propuesta-firma-v2.md`): Argos ya
 * acepta `v2=<hex HMAC-SHA256 de "id.timestamp.cuerpo">` con `id` = `X-Webhook-Id` (sin "."). Si llega alguna
 * `v2`, al menos una tiene que ser válida y las `v1` ya no cuentan (401 `firma_invalida`); sin `v2`, rige v1.
 *
 * Repetición (auditoría 2026-12, INF-6; el id es recomendado en 0.4.x y obligatorio en la versión
 * siguiente del contrato, §3): en un POST, PUT, PATCH o DELETE que trae `X-Webhook-Id`,
 * - el id debe ser texto ASCII visible de 1 a 200 caracteres (400 `webhook_id_invalido`). Sin
 *   `Idempotency-Key`, el id hace de clave (en la cola el contrato las fija iguales): la reserva de
 *   `core.idempotency_keys` (middleware `idempotencia`, que corre después) guarda la respuesta y una
 *   repetición del mismo id la devuelve con `Idempotent-Replayed: true` sin volver a ejecutar, también un
 *   reintento de Nodo con otra hora. Con `Idempotency-Key` propia (p. ej. `POST /iptv/vincular`, síncrona)
 *   manda esa clave, como antes.
 * - el contenido firmado (método, ruta, hora y cuerpo) se guarda en `integraciones.nodo_webhooks_recibidos`
 *   con clave única por empresa, junto con el id y la clave efectiva (`Idempotency-Key` o, sin ella, el id).
 *   Esas cabeceras no van firmadas: quien capture una llamada y la repita dentro de los 5 min con otra clave
 *   efectiva recibe 409 `firma_repetida`; con la misma, la reserva de idempotencia devuelve lo guardado.
 *
 * Sin `X-Webhook-Id` sigue como antes (compatibilidad), y los GET no se registran: no cambian nada.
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
        // v2 (`propuesta-firma-v2.md`) firma también el id
        id: ctx.request.header('x-webhook-id'),
    })
    if (!r.ok) throw new FirmaNodoInvalida(r.motivo)
    await registrarIdWebhook(ctx, empresaId)
}

const METODOS_CON_EFECTO = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const ID_VALIDO = new RegExp(`^[\\x21-\\x7E]{1,${ID_WEBHOOK_MAXIMO}}$`)
/** Pasada la ventana de ±5 min la firma ya no vale: las filas de más de una hora sobran. */
const CONSERVAR_FIRMAS = '1 hour'

/** INF-6: id de la llamada como clave de idempotencia y firma vista una sola vez por id. */
async function registrarIdWebhook(ctx: HttpContext, empresaId: number): Promise<void> {
    const metodo = ctx.request.method()
    const id = ctx.request.header('x-webhook-id')
    if (id === undefined || !METODOS_CON_EFECTO.has(metodo)) return
    if (!ID_VALIDO.test(id)) {
        throw new Problema(
            400,
            'webhook_id_invalido',
            'X-Webhook-Id inválido',
            `Debe tener 1 a ${ID_WEBHOOK_MAXIMO} caracteres ASCII visibles`,
        )
    }
    const clave = ctx.request.header('idempotency-key')
    if (clave === undefined) {
        // el middleware `idempotencia` (después de este) lee la clave de la cabecera
        ctx.request.request.headers['idempotency-key'] = id
    }

    const firma = createHash('sha256')
        .update(`${metodo} ${ctx.request.url(true)}\n`)
        .update(`${ctx.request.header('x-webhook-timestamp')}.${ctx.request.raw() ?? ''}`)
        .digest('hex')
    const insertadas = (await db
        .knexQuery()
        .table('integraciones.nodo_webhooks_recibidos')
        .insert({ empresa_id: empresaId, firma_sha256: firma, webhook_id: id, clave: clave ?? id })
        .onConflict(['empresa_id', 'firma_sha256'])
        .ignore()
        .returning('id')) as Array<{ id: number }>
    if (insertadas.length === 0) {
        const previa = (await db
            .from('integraciones.nodo_webhooks_recibidos')
            .where({ empresa_id: empresaId, firma_sha256: firma })
            .select('clave')
            .first()) as { clave: string } | null
        // con la misma clave efectiva la reserva de idempotencia devuelve la respuesta guardada; con otra,
        // alguien cambió las cabeceras sin firmar de una llamada capturada
        if (previa && previa.clave !== (clave ?? id)) {
            throw new Problema(
                409,
                'firma_repetida',
                'Llamada repetida',
                'Esta firma ya se recibió con otra clave (X-Webhook-Id o Idempotency-Key): Nodo firma de nuevo cada reintento',
            )
        }
        return
    }
    await db
        .from('integraciones.nodo_webhooks_recibidos')
        .where('empresa_id', empresaId)
        .where('recibido_en', '<', db.raw(`now() - interval '${CONSERVAR_FIRMAS}'`))
        .delete()
}

/** Middleware con nombre `firmaNodo` (`start/kernel.ts`). */
export default class FirmaNodoMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        await exigirFirmaNodo(ctx)
        return next()
    }
}
