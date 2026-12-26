import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { ContextoAccion } from '#shared/contexto'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { reclasificarIva } from '#billing/fel_facturas'
import ConfirmarEmision from '#billing/actions/confirmar_emision'
import { configuracionFel } from '#fiscal/fel/configuracion'
import { certificadorDelDte } from '#fiscal/fel/demo'
import {
    ERROR_AVISO_SIN_CUBRIR,
    ERROR_DOCUMENTO_ANULADO,
    TOPE_REINTENTOS,
    dteParaEnviar,
    esperaReintento,
    fechaGt,
    huboEnvio,
    registrarIntento,
    verDte,
    type DteFila,
} from '#fiscal/fel/dte'
import type {
    CredencialesFel,
    DteParaEnviar,
    ProveedorFel,
    ResultadoCertificacion,
} from '#fiscal/fel/proveedor'
import { frasesObligatoriasFaltantes, traducirErroresCertificador } from '#fiscal/agente_retenedor'

/**
 * `fel.certificar_dte`: envía un DTE `pendiente`, `error_temporal` o `contingencia` (ya sin
 * contingencia activa) al certificador y aplica la respuesta (contrato §8.2). La llama el worker
 * `fiscal:worker` (cola `fel`), varios DTE en paralelo con un tope por empresa.
 *
 * En tres pasos, para no tener una transacción (ni la conexión del pool) abierta mientras se habla
 * con el certificador:
 *
 * 1. `PrepararEnvioDte` (`fel.certificar_dte`, transacción corta): toma el DTE con
 *    `FOR NO KEY UPDATE SKIP LOCKED`, valida, arma el envío y lo deja `enviando` con un plazo
 *    (`proximo_intento = now() + PLAZO_ENVIO_MIN`). El intento `certificar/enviando` queda en
 *    `fiscal.dte_intentos` en el mismo COMMIT, antes de enviar.
 * 2. Sin transacción: consulta o certifica con el certificador; cada intento se anota en
 *    `fiscal.dte_intentos` en autocommit.
 * 3. `AplicarRespuestaDte` (`fel.aplicar_respuesta_dte`, transacción corta): aplica la respuesta solo
 *    si el DTE sigue `enviando` con la misma `version` que dejó el paso 1.
 *
 * **Nunca certifica dos veces.** Un DTE `enviando` con plazo vigente no lo toma nadie (otra copia lo
 * está enviando). Si el proceso cae entre los pasos, al vencer el plazo la cola lo retoma: como el
 * intento ya quedó anotado, **consulta primero** por `identificador` y, si ya estaba certificado, lo
 * toma; con un certificador `reenvioIdempotente` (INFILE: el mismo `Identificador` devuelve el
 * resultado anterior) se reenvía en vez de consultar. El plazo es mucho mayor que el tiempo máximo de
 * una llamada al certificador (30 s en INFILE), así que nadie retoma un envío que sigue en curso; y si
 * llegara a pasar, el paso 3 del envío viejo ve otra `version` y no pisa nada. Mientras está
 * `enviando`, anular la factura responde 409 `dte_en_proceso`.
 *
 * - `certificado`: guarda autorización, serie, número y XML; si la factura estaba `por_certificar`
 *   la emite (`facturas.confirmar_emision`, asiento con la fecha de certificación); si era un aviso
 *   de cobro, reclasifica su IVA `2.1.11 / 2.1.02` (§10.1). Evento `dte.certificado`.
 * - `rechazado` (definitivo): la factura sigue como estaba con el error visible; se corrige el dato y
 *   `POST /dte/:id/reintentar` crea un DTE nuevo. Evento `dte.rechazado`.
 * - `error_temporal`: reintento a los 1, 5, 15 y 60 minutos y luego cada hora; agotado el tope,
 *   `dte.rechazado` con `definitivo: false` (se reintenta a mano).
 * - Antes de enviar: con la empresa marcada como agente de retención del IVA, un DTE sin la frase
 *   2-1 no se envía (`rechazado` local con el mensaje de `#fiscal/agente_retenedor`); el rechazo 2615
 *   del certificador se traduce a ese mismo mensaje (el texto crudo queda en `dte_intentos`).
 * - Antes de enviar: un aviso que dejó de estar cubierto (pago anulado) o un documento anulado no se
 *   envía: el DTE queda `rechazado` local (`aviso_sin_cubrir`, `documento_anulado`). Si ya se había
 *   enviado alguna vez (intento `certificar` anotado), primero se consulta al certificador (también
 *   con INFILE): si lo tiene certificado se toma; solo si responde «no encontrado» se rechaza local.
 * - Empresa demo: siempre el certificador falso (`#fiscal/fel/demo`), decidido en el paso 1.
 */

/** Minutos que un DTE queda `enviando` antes de que la cola lo retome (muy por encima del tiempo máximo de una llamada). */
export const PLAZO_ENVIO_MIN = 10

export interface EntradaCertificarDte {
    dte_id: number
}

export interface ResultadoCertificarDte {
    dte_id: number
    estado: DteFila['estado'] | null
    omitido: string | null
}

/** Qué hacer si la consulta previa dice que el certificador no lo tiene. */
type SiNoEsta = { tipo: 'enviar' } | { tipo: 'rechazar'; error: string; frases: string[] | null }

type Preparacion =
    | { tipo: 'fin'; resultado: ResultadoCertificarDte }
    | {
          tipo: 'enviar'
          dte: DteFila
          version: number
          proveedor: ProveedorFel
          cred: CredencialesFel
          /** null si no se va a enviar (documento ya no válido: solo se consulta) */
          envio: DteParaEnviar | null
          consultarPrimero: boolean
          siNoEsta: SiNoEsta
      }

/** Respuesta del paso 2: la del certificador o un rechazo local tras consultar que no lo tiene. */
type Respuesta =
    ResultadoCertificacion | { resultado: 'rechazo_local'; error: string; frases: string[] | null }

export default class CertificarDte {
    readonly nombre = 'fel.certificar_dte'

    async execute(input: EntradaCertificarDte, ctx: ContextoAccion): Promise<ResultadoCertificarDte> {
        const preparacion = await new PrepararEnvioDte().execute(input, ctx)
        if (preparacion.tipo === 'fin') return preparacion.resultado
        const respuesta = await hablarConCertificador(preparacion)
        try {
            return await new AplicarRespuestaDte(respuesta).execute(
                { dte_id: input.dte_id, version: preparacion.version },
                ctx,
            )
        } catch (error) {
            // el DTE queda `enviando` y la cola lo retoma al vencer el plazo; si vuelve a fallar, alerta
            await alertarRespuestaSinAplicar(input.dte_id, error)
            throw error
        }
    }
}

/** Respuestas del certificador sin aplicar a partir de las cuales se alerta (log de error y `ultimo_error`). */
export const RESPUESTAS_SIN_APLICAR_ALERTA = 3

/**
 * El paso 3 falló: el certificador respondió pero la respuesta no se pudo aplicar. Cuenta las
 * respuestas que ya dio para este DTE (`fiscal.dte_intentos`) mientras sigue `enviando`; desde
 * `RESPUESTAS_SIN_APLICAR_ALERTA` deja un log de error y lo escribe en `ultimo_error` (visible en el
 * panel), sin tocar el estado, la versión ni el plazo.
 */
async function alertarRespuestaSinAplicar(dteId: number, error: unknown): Promise<void> {
    try {
        const { rows } = (await db.rawQuery(
            `SELECT count(*)::int AS n FROM fiscal.dte_intentos
              WHERE dte_id = ? AND operacion IN ('certificar', 'consultar') AND resultado <> 'enviando'`,
            [dteId],
        )) as { rows: Array<{ n: number }> }
        const respuestas = rows[0]?.n ?? 0
        if (respuestas < RESPUESTAS_SIN_APLICAR_ALERTA) return
        const detalle = mensajeErrorSeguro(error)
        logger.error(
            { dte_id: dteId, respuestas, err: error },
            'fel: el certificador respondió pero la respuesta no se pudo aplicar; el DTE sigue enviando',
        )
        await db.rawQuery(`UPDATE fiscal.dte SET ultimo_error = ? WHERE id = ? AND estado = 'enviando'`, [
            `respuesta_sin_aplicar (${respuestas} respuestas del certificador): ${detalle}`.slice(0, 2000),
            dteId,
        ])
    } catch (alerta) {
        logger.error({ dte_id: dteId, err: alerta }, 'fel: no se pudo alertar la respuesta sin aplicar')
    }
}

/** Paso 2, sin transacción: consulta (si hubo un envío antes) y certifica. */
async function hablarConCertificador(p: Extract<Preparacion, { tipo: 'enviar' }>): Promise<Respuesta> {
    const { dte, proveedor, cred } = p
    const conexion = db.connection()
    const inicio = Date.now()
    if (p.consultarPrimero) {
        const consulta = await proveedor
            .consultar(dte.identificador, cred, dte.ambiente)
            .catch((error) => ({ encontrado: null as null, error: mensajeErrorSeguro(error), respuesta: {} }))
        await registrarIntento(
            conexion,
            dte.id,
            'consultar',
            consulta.encontrado === true
                ? 'encontrado'
                : consulta.encontrado === false
                  ? 'no_encontrado'
                  : 'error',
            consulta.respuesta,
            Date.now() - inicio,
        )
        if (consulta.encontrado === null) {
            return { resultado: 'error_temporal', error: `consulta: ${consulta.error}`, respuesta: {} }
        }
        if (consulta.encontrado) {
            return {
                resultado: 'certificado',
                autorizacion: consulta.autorizacion,
                serie: consulta.serie,
                numero: consulta.numero,
                fecha: consulta.fecha,
                xml: consulta.xml ?? '',
                pdf: null,
                respuesta: consulta.respuesta,
            }
        }
        // no estaba: se envía, salvo que el documento ya no sea válido o falten frases obligatorias
        if (p.siNoEsta.tipo === 'rechazar') {
            return { resultado: 'rechazo_local', error: p.siNoEsta.error, frases: p.siNoEsta.frases }
        }
        // el intento queda anotado antes de enviar
        await registrarIntento(conexion, dte.id, 'certificar', 'enviando', {})
    }
    if (!p.envio) throw new Error(`fel: el DTE ${dte.id} no tiene envío armado`)
    const envio = p.envio
    const resultado = await proveedor.certificar(envio, cred, dte.ambiente).catch((error) => ({
        resultado: 'error_temporal' as const,
        error: mensajeErrorSeguro(error),
        respuesta: {},
    }))
    await registrarIntento(
        conexion,
        dte.id,
        'certificar',
        resultado.resultado,
        resultado.respuesta,
        Date.now() - inicio,
    )
    return resultado
}

/**
 * Paso 1 (`fel.certificar_dte`): toma el DTE, valida y lo deja `enviando` con su plazo. Lo que se
 * resuelve sin hablar con el certificador (omitido, rechazo local, sin credenciales) termina aquí.
 */
export class PrepararEnvioDte extends DomainAction<EntradaCertificarDte, Preparacion> {
    readonly nombre = 'fel.certificar_dte'

    protected async handle(input: EntradaCertificarDte, t: Transaccion): Promise<Preparacion> {
        t.fijarEntidad('dte', input.dte_id)
        const fin = (resultado: ResultadoCertificarDte): Preparacion => ({ tipo: 'fin', resultado })
        const { rows: tomado } = (await t.trx.rawQuery(
            `SELECT id,
                    (estado = 'enviando' AND (proximo_intento IS NULL OR proximo_intento > now())) AS ocupado,
                    (estado IN ('pendiente', 'error_temporal')
                        AND (proximo_intento IS NULL OR proximo_intento > now())) AS espera
               FROM fiscal.dte WHERE id = ? FOR NO KEY UPDATE SKIP LOCKED`,
            [input.dte_id],
        )) as { rows: Array<{ ocupado: boolean; espera: boolean }> }
        if (tomado.length === 0) return fin({ dte_id: input.dte_id, estado: null, omitido: 'en_proceso' })
        const dte = await verDte(input.dte_id, t.trx)
        t.fijarEmpresa(dte.empresa_id)
        // otra copia lo está enviando (plazo vigente)
        if (tomado[0]!.ocupado) return fin({ dte_id: dte.id, estado: dte.estado, omitido: 'en_proceso' })
        // aún no le toca: la espera del reintento (o el tope agotado, sin `proximo_intento`) se respeta
        // aunque lo pida una corrida con la lista vieja; la contingencia no tiene espera
        if (tomado[0]!.espera) return fin({ dte_id: dte.id, estado: dte.estado, omitido: 'espera_reintento' })
        if (!['pendiente', 'error_temporal', 'contingencia', 'enviando'].includes(dte.estado)) {
            return fin({ dte_id: dte.id, estado: dte.estado, omitido: dte.estado })
        }
        const config = await configuracionFel(dte.empresa_id, t.trx)
        if (dte.estado === 'contingencia' && config.contingencia_activa) {
            return fin({ dte_id: dte.id, estado: dte.estado, omitido: 'contingencia_activa' })
        }

        // ¿ya se envió alguna vez? (`enviando` con el plazo vencido, o un error temporal tras enviarlo:
        // un tiempo agotado no dice si el certificador lo registró). Entonces puede estar certificado
        // en la SAT y nada se decide sin preguntarle primero
        const yaEnviado = dte.estado === 'enviando' || (await huboEnvio(t.trx, dte.id, 'certificar'))
        const local = await validarDocumento(t, dte)
        if (local && !yaEnviado) return fin(await rechazar(t, dte, local, true, false))

        // empresa demo: siempre el certificador falso (`#fiscal/fel/demo`)
        const { proveedor, cred } = await certificadorDelDte(t.trx, dte)
        if (!proveedor || !cred) {
            await registrarIntento(t.trx, dte.id, 'validar', 'fel_no_configurada', {})
            return fin(await errorTemporal(t, dte, 'fel_no_configurada: faltan proveedor o credenciales'))
        }

        let siNoEsta: SiNoEsta = { tipo: 'enviar' }
        let envio: DteParaEnviar | null = null
        if (local) {
            siNoEsta = { tipo: 'rechazar', error: local, frases: null }
        } else {
            envio = await dteParaEnviar(t.trx, dte)
            // frases obligatorias (agente de retención del IVA): sin ellas no se envía
            const faltan = await frasesObligatoriasFaltantes(
                dte.empresa_id,
                fechaGt(dte.fecha_emision),
                dte.tipo_dte,
                envio.frases,
                t.trx,
            )
            if (faltan.length && !yaEnviado) {
                await registrarIntento(t.trx, dte.id, 'validar', 'frase_obligatoria', { errores: faltan })
                return fin(await rechazar(t, dte, faltan.join(' | '), true, false))
            }
            if (faltan.length) siNoEsta = { tipo: 'rechazar', error: faltan.join(' | '), frases: faltan }
        }
        // ya enviado: se consulta primero, salvo que se vaya a reenviar tal cual a un certificador
        // `reenvioIdempotente` (INFILE: el mismo identificador devuelve lo anterior). Si no se va a
        // reenviar (documento ya no válido o sin frases), se consulta también con INFILE
        const consultarPrimero = yaEnviado && (siNoEsta.tipo === 'rechazar' || !proveedor.reenvioIdempotente)
        // el intento queda anotado en este COMMIT, antes de enviar
        if (!consultarPrimero) await registrarIntento(t.trx, dte.id, 'certificar', 'enviando', {})
        const { rows } = (await t.trx.rawQuery(
            `UPDATE fiscal.dte
                SET estado = 'enviando',
                    proximo_intento = now() + make_interval(mins => ?),
                    version = version + 1,
                    updated_at = now()
              WHERE id = ?
          RETURNING version`,
            [PLAZO_ENVIO_MIN, dte.id],
        )) as { rows: Array<{ version: number }> }
        return {
            tipo: 'enviar',
            dte,
            version: Number(rows[0]!.version),
            proveedor,
            cred,
            envio,
            consultarPrimero,
            siNoEsta,
        }
    }
}

/**
 * Paso 3 (`fel.aplicar_respuesta_dte`): aplica la respuesta del certificador si el DTE sigue
 * `enviando` con la `version` del paso 1 (si no, otra corrida lo retomó: no pisa nada). La respuesta
 * va en el constructor, no en la entrada auditada (lleva el XML).
 */
export class AplicarRespuestaDte extends DomainAction<
    { dte_id: number; version: number },
    ResultadoCertificarDte
> {
    readonly nombre = 'fel.aplicar_respuesta_dte'

    constructor(private readonly respuesta: Respuesta) {
        super()
    }

    protected async handle(
        input: { dte_id: number; version: number },
        t: Transaccion,
    ): Promise<ResultadoCertificarDte> {
        t.fijarEntidad('dte', input.dte_id)
        await t.trx.rawQuery('SELECT id FROM fiscal.dte WHERE id = ? FOR NO KEY UPDATE', [input.dte_id])
        const dte = await verDte(input.dte_id, t.trx)
        t.fijarEmpresa(dte.empresa_id)
        if (dte.estado !== 'enviando' || Number(dte.version) !== input.version) {
            return { dte_id: dte.id, estado: dte.estado, omitido: 'retomado' }
        }
        const resultado = this.respuesta
        if (resultado.resultado === 'rechazo_local') {
            if (resultado.frases) {
                await registrarIntento(t.trx, dte.id, 'validar', 'frase_obligatoria', {
                    errores: resultado.frases,
                })
            }
            return rechazar(t, dte, resultado.error, true, false)
        }
        if (resultado.resultado === 'rechazado') {
            return rechazar(t, dte, traducirErroresCertificador(resultado.errores).join(' | '), true, true)
        }
        if (resultado.resultado === 'error_temporal') return errorTemporal(t, dte, resultado.error)

        await t.trx
            .from('fiscal.dte')
            .where('id', dte.id)
            .update({
                estado: 'certificado',
                autorizacion: resultado.autorizacion,
                serie: resultado.serie,
                numero: resultado.numero,
                certificado_en: resultado.fecha,
                xml: resultado.xml || null,
                pdf: resultado.pdf,
                ultimo_error: null,
                proximo_intento: null,
                intentos: t.trx.knexRawQuery('intentos + 1'),
                version: t.trx.knexRawQuery('version + 1'),
                updated_at: t.trx.knexRawQuery('now()'),
            } as Record<string, unknown>)
        const certificado = await verDte(dte.id, t.trx)
        await efectosContables(t, certificado)
        await t.emit('dte.certificado', {
            dte_id: dte.id,
            empresa_id: dte.empresa_id,
            documento_tipo: dte.documento_tipo,
            documento_id: dte.documento_id,
            tipo_dte: dte.tipo_dte,
            autorizacion: resultado.autorizacion,
            serie: resultado.serie,
            numero: resultado.numero,
            contingencia: dte.contingencia,
        })
        return { dte_id: dte.id, estado: 'certificado', omitido: null }
    }
}

/** Problema local que impide enviar (null si se puede enviar). */
async function validarDocumento(t: Transaccion, dte: DteFila): Promise<string | null> {
    if (dte.documento_tipo === 'nota_credito') return null
    const f = (await t.trx
        .from('billing.facturas')
        .where('id', dte.documento_id)
        .select('estado', 'aviso_cobro')
        .first()) as { estado: string; aviso_cobro: boolean } | null
    if (!f || f.estado === 'anulada') return ERROR_DOCUMENTO_ANULADO
    if (f.aviso_cobro && dte.solicitud === 'automatico' && f.estado !== 'pagada') {
        return ERROR_AVISO_SIN_CUBRIR
    }
    return null
}

/** Emisión diferida y reclasificación del IVA del aviso (contrato §8.3 y §10.1). */
async function efectosContables(t: Transaccion, dte: DteFila): Promise<void> {
    if (dte.documento_tipo === 'nota_credito') return
    const f = (await t.trx
        .from('billing.facturas')
        .where('id', dte.documento_id)
        .select('id', 'empresa_id', 'estado', 'aviso_cobro')
        .firstOrFail()) as { id: number; empresa_id: number; estado: string; aviso_cobro: boolean }
    const fecha = fechaGt(dte.certificado_en ?? new Date())
    if (f.estado === 'por_certificar') {
        await new ConfirmarEmision().execute({ factura_id: f.id, fecha }, t.ctx, { trx: t.trx })
    }
    if (f.aviso_cobro) {
        await reclasificarIva(t, { id: f.id, empresa_id: Number(f.empresa_id) }, dte, fecha)
    }
}

async function rechazar(
    t: Transaccion,
    dte: DteFila,
    error: string,
    definitivo: boolean,
    contarIntento: boolean,
): Promise<ResultadoCertificarDte> {
    await t.trx
        .from('fiscal.dte')
        .where('id', dte.id)
        .update({
            estado: 'rechazado',
            ultimo_error: error.slice(0, 2000),
            definitivo,
            proximo_intento: null,
            intentos: contarIntento ? t.trx.knexRawQuery('intentos + 1') : dte.intentos,
            version: t.trx.knexRawQuery('version + 1'),
            updated_at: t.trx.knexRawQuery('now()'),
        } as Record<string, unknown>)
    await t.emit('dte.rechazado', {
        dte_id: dte.id,
        empresa_id: dte.empresa_id,
        documento_tipo: dte.documento_tipo,
        documento_id: dte.documento_id,
        error: error.slice(0, 500),
        definitivo,
    })
    return { dte_id: dte.id, estado: 'rechazado', omitido: null }
}

async function errorTemporal(t: Transaccion, dte: DteFila, error: string): Promise<ResultadoCertificarDte> {
    const intentos = dte.intentos + 1
    const agotado = intentos >= TOPE_REINTENTOS
    await t.trx
        .from('fiscal.dte')
        .where('id', dte.id)
        .update({
            estado: 'error_temporal',
            ultimo_error: error.slice(0, 2000),
            intentos,
            proximo_intento: agotado
                ? null
                : t.trx.knexRawQuery(`now() + make_interval(mins => ?)`, [esperaReintento(intentos)]),
            version: t.trx.knexRawQuery('version + 1'),
            updated_at: t.trx.knexRawQuery('now()'),
        } as Record<string, unknown>)
    if (agotado) {
        await t.emit('dte.rechazado', {
            dte_id: dte.id,
            empresa_id: dte.empresa_id,
            documento_tipo: dte.documento_tipo,
            documento_id: dte.documento_id,
            error: `Se agotaron ${TOPE_REINTENTOS} reintentos: ${error.slice(0, 400)}`,
            definitivo: false,
        })
    }
    return { dte_id: dte.id, estado: 'error_temporal', omitido: null }
}
