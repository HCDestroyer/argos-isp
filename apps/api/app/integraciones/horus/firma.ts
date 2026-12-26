import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { Problema } from '#shared/errores'

/**
 * Firma de webhooks en los dos sentidos (`contratos/horus.md` §1.3, `contratos/iris.md` §1.3 y
 * `contratos/nodo-iptv.md` §3):
 *
 * ```
 * X-Webhook-Id: <id estable del evento>
 * X-Webhook-Timestamp: <unix segundos>
 * X-Webhook-Signature: v1=<hex(HMAC-SHA256(secreto, timestamp + "." + cuerpo))>
 * ```
 *
 * Firma v2 (contrato Iris 0.19.0, `contratos/propuesta-firma-v2.md`):
 * `v2=<hex(HMAC-SHA256(secreto, id + "." + timestamp + "." + cuerpo))>`, con `id` = `X-Webhook-Id`
 * (1 a 200 caracteres ASCII visibles, sin "."), el mismo secreto, la misma ventana y los mismos
 * reintentos. La cabecera puede llevar varias firmas separadas por coma (`v1=…,v1=…,v2=…,v2=…`,
 * también al rotar el secreto).
 *
 * El receptor rechaza firmas inválidas y timestamps con más de 5 min de desfase. El secreto lo
 * genera el receptor.
 */

export const DESFASE_MAXIMO_S = 300

/** Largo máximo del id de un webhook (`X-Webhook-Id` y `id` del cuerpo). */
export const ID_WEBHOOK_MAXIMO = 200

/** Id que puede ir dentro de la firma v2: ASCII visible sin "." (la cadena firmada no es ambigua). */
const ID_FIRMA_V2 = new RegExp(`^[\\x21-\\x2D\\x2F-\\x7E]{1,${ID_WEBHOOK_MAXIMO}}$`)

export function idValidoParaFirmaV2(id: string | null | undefined): id is string {
    return typeof id === 'string' && ID_FIRMA_V2.test(id)
}

export function firmar(secreto: string, timestamp: number | string, cuerpo: string): string {
    return `v1=${createHmac('sha256', secreto).update(`${timestamp}.${cuerpo}`).digest('hex')}`
}

/** Firma v2: cubre también el id. Lanza con un id que no vale para v2 (error del emisor). */
export function firmarV2(secreto: string, id: string, timestamp: number | string, cuerpo: string): string {
    if (!idValidoParaFirmaV2(id)) throw new Error('id de webhook inválido para la firma v2')
    return `v2=${createHmac('sha256', secreto).update(`${id}.${timestamp}.${cuerpo}`).digest('hex')}`
}

/**
 * Qué firmas manda el emisor: `v1` (el otro lado no declara `firma_v2`), `v1+v2` (lo declara) o `v2`
 * (la versión acordada del contrato deja v1 **y** el otro lado declara `firma_v2`; ningún contrato
 * vigente lo dice todavía: en la 0.19.0 se manda `v1+v2`).
 */
export type ModoFirma = 'v1' | 'v1+v2' | 'v2'

export function cabecerasFirmadas(
    secreto: string,
    id: string,
    cuerpo: string,
    ahora: Date = new Date(),
    modo: ModoFirma = 'v1',
): Record<string, string> {
    const timestamp = Math.floor(ahora.getTime() / 1000)
    const firmas: string[] = []
    if (modo !== 'v2') firmas.push(firmar(secreto, timestamp, cuerpo))
    if (modo !== 'v1') firmas.push(firmarV2(secreto, id, timestamp, cuerpo))
    return {
        'content-type': 'application/json',
        'x-webhook-id': id,
        'x-webhook-timestamp': String(timestamp),
        'x-webhook-signature': firmas.join(','),
    }
}

export type ResultadoFirma =
    { ok: true } | { ok: false; motivo: 'firma_invalida' | 'timestamp_fuera_de_ventana' }

/** Compara en tiempo constante una firma recibida con la esperada. */
function igualEnTiempoConstante(candidata: string, esperada: string): boolean {
    const a = Buffer.from(candidata)
    const b = Buffer.from(esperada)
    return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Verifica la firma de un webhook recibido. Acepta varias firmas separadas por coma o espacio
 * (`v1=…,v1=…`, rotación de secreto del emisor). Compara en tiempo constante y revisa todas las
 * candidatas (sin cortar en la primera que coincide).
 *
 * Firma v2 (contrato Iris 0.19.0): si llega al menos una `v2=`, al menos una `v2` tiene que ser
 * válida con `id` (= `X-Webhook-Id`) y las `v1` ya no cuentan: quien quite la `v2` o cambie el id no
 * se salva con una `v1` válida. Un id ausente o que no vale para v2 (vacío, con ".", de más de 200
 * caracteres o no ASCII visible) deja inválida toda `v2`. Sin ninguna `v2`, rige v1 como siempre.
 */
export function verificarFirma(opciones: {
    secreto: string
    cuerpo: string
    timestamp: string | null | undefined
    firma: string | null | undefined
    /** `X-Webhook-Id` de la petición (lo cubre la firma v2) */
    id?: string | null
    ahora?: Date
}): ResultadoFirma {
    const { secreto, cuerpo, timestamp, firma, id } = opciones
    if (!timestamp || !/^\d{1,12}$/.test(timestamp) || !firma) return { ok: false, motivo: 'firma_invalida' }
    const candidatas = firma
        .split(/[\s,]+/)
        .map((c) => c.trim())
        .filter(Boolean)
    const v2 = candidatas.filter((c) => c.startsWith('v2='))
    let coincide = false
    if (v2.length > 0) {
        const esperada = idValidoParaFirmaV2(id) ? firmarV2(secreto, id, timestamp, cuerpo) : null
        for (const c of v2) {
            if (esperada !== null && igualEnTiempoConstante(c, esperada)) coincide = true
        }
    } else {
        const esperada = firmar(secreto, timestamp, cuerpo)
        for (const c of candidatas) {
            if (igualEnTiempoConstante(c, esperada)) coincide = true
        }
    }
    if (!coincide) return { ok: false, motivo: 'firma_invalida' }
    const ahora = Math.floor((opciones.ahora ?? new Date()).getTime() / 1000)
    if (Math.abs(ahora - Number(timestamp)) > DESFASE_MAXIMO_S) {
        return { ok: false, motivo: 'timestamp_fuera_de_ventana' }
    }
    return { ok: true }
}

/**
 * Id de deduplicación de un webhook entrante de Iris o Horus (auditoría 2026-12, INF-5). La firma v1
 * cubre `timestamp.cuerpo` y no la cabecera `X-Webhook-Id`: el id solo queda firmado si va también en
 * el cuerpo. Por eso se exige el `id` del cuerpo (los dos contratos vigentes lo mandan: Iris §6.6 e
 * `horus.md` §2.4) y que sea igual a `X-Webhook-Id`. Si falta o no coincide, 400 (problem+json): quien
 * cambie la cabecera de un webhook capturado ya no se salta la deduplicación.
 */
export function idWebhookFirmado(cabecera: string | null | undefined, cuerpoId: unknown): string {
    const id = typeof cuerpoId === 'string' ? cuerpoId : ''
    if (id === '' || id.length > ID_WEBHOOK_MAXIMO) {
        throw new Problema(
            400,
            'webhook_id_requerido',
            'Falta el id del webhook',
            `El cuerpo debe traer \`id\` (texto de 1 a ${ID_WEBHOOK_MAXIMO} caracteres), igual a X-Webhook-Id`,
        )
    }
    if (cabecera !== id) {
        throw new Problema(
            400,
            'webhook_id_no_coincide',
            'X-Webhook-Id no coincide',
            'X-Webhook-Id debe ser igual al id del cuerpo',
        )
    }
    return id
}

/** Secreto nuevo para el receptor de Argos: 32 bytes en base64url (43 caracteres), prefijo `whsec_`. */
export function generarSecretoWebhook(): string {
    return `whsec_${randomBytes(32).toString('base64url')}`
}
