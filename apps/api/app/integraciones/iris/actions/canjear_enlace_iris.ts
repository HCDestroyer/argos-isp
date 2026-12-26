import { createHash } from 'node:crypto'
import { capacidadesIris, type CapacidadesIris } from '#integraciones/equipos/equipos'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { cifrar, descifrar } from '#shared/cifrado'
import { generarSecretoWebhook } from '#integraciones/horus/firma'
import { EnlaceVencido } from '#integraciones/horus/errores'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { hashTokenApi } from '#core/auth/token_api_guard'
import {
    cifrarPendienteIris,
    descartarPendienteIris,
    revocarTokenIrisSiVigente,
} from '#integraciones/iris/desconexion'
import { alcanceEmpresasDeUsuario } from '#core/alcance_empresas'
import { usuarioIris } from '#core/integraciones_iris'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ContextoAccion } from '#shared/contexto'
import { urlPanel } from '#core/sso'
import {
    CodigoInvalido,
    WebhookInvalido,
    gastarCodigoIris,
    reglaReceptorIris,
    verifierCoincide,
} from '#integraciones/iris/autorizacion'
import {
    FORMATO_TOKEN_IRIS,
    RUTA_RECEPTOR_IRIS,
    bloquearConectorIris,
    compararSemver,
    contratoArgos,
    conectorIrisEnUso,
    errorUrlIris,
    guardarConectorIris,
    origenIris,
    versionesIris,
    type FilaConectorIris,
    type JuegoPendienteIris,
} from '#integraciones/iris/configuracion'

export interface EntradaCanjearEnlaceIris {
    /** SHA-256 del código (la ruta lo calcula: el código nunca llega a la auditoría) */
    codigo_sha256: string
    sistema: string
    /** origen de la API de Iris */
    base_url: string
    /** `iris_pat_…` que Iris emitió para Argos (§1.2) */
    token: string
    /** receptor de Iris para los webhooks de Argos (§2.3) */
    webhook: { url: string; secreto: string }
    /** PKCE (§1.4): obligatorio si el código nació con `code_challenge` (Conectar con un botón) */
    code_verifier?: string | null
    /** versión del contrato que habla Iris (semver, 0.5.0); se guarda en el conector. Ausente: null */
    contrato?: string | null
    /**
     * contrato 0.6.2: si Iris guardó la URL y el secreto del receptor de Argos de esta respuesta (con
     * B1, siempre true). Se guarda en el conector; ausente: null (desconocido, un Iris anterior)
     */
    receptor_argos?: boolean | null
    /**
     * Contrato 0.9.0 §1.2: segundo `iris_pat_` recortado a `portal_argos.*` para el servidor del portal
     * del cliente. Se guarda cifrado (`token_portal_cifrado`) y se rota con cada canje; ausente: null.
     * Se audita como `***` (su nombre empieza por `token`).
     */
    token_portal?: string | null
}

export interface SalidaCanjearEnlaceIris {
    /** `atk_…` del usuario técnico Iris (§1.1) */
    token: string
    /** receptor de Argos para webhooks de Iris (reservado) y su secreto */
    webhook: { url: string; secreto: string }
    conector_id: string
    /**
     * true: el usuario técnico Iris ve todas las empresas activas, también las que se creen después;
     * false: solo las de `empresas` (asignadas a mano en Argos). Contrato Iris 0.3.1.
     */
    alcance_global: boolean
    /** empresas activas del alcance del token al canjear, en orden de id (contrato Iris 0.3.1) */
    empresas: EmpresaDelAlcance[]
    /** URL pública del panel de Argos (`PANEL_URL_PUBLICA`): «Ver en Argos» y volver a autorizar (0.4.0) */
    panel_url: string
    /** versión instalada de Argos (contrato Iris 0.5.0, «Versión y compatibilidad») */
    version_argos: string
    /** versión del contrato que habla este Argos (`CONTRATO_IRIS`) */
    contrato: string
    /** 0.9.0 §4.3: qué puede aprovisionar Argos por empresa y tecnología */
    capacidades: CapacidadesIris
}

export interface EmpresaDelAlcance {
    id: number
    /** nombre comercial */
    nombre: string
    /** NIT sin guiones; null si la empresa aún no lo tiene */
    nit: string | null
    /** empresa de demostración (§15): se fija al crearla y nunca cambia */
    es_demo: boolean
}

/** Fila de `core.empresas` con las columnas de `EmpresaDelAlcance`. */
export interface FilaEmpresaDelAlcance {
    id: number
    nombre_comercial: string
    nit: string | null
    es_demo: boolean
}

export function empresaDelAlcance(f: FilaEmpresaDelAlcance): EmpresaDelAlcance {
    return { id: Number(f.id), nombre: f.nombre_comercial, nit: f.nit, es_demo: Boolean(f.es_demo) }
}

/** Empresas activas que ve el usuario (por su alcance), con nombre comercial y NIT. */
export async function empresasDelAlcance(
    usuarioId: number,
    trx: QueryClientContract,
): Promise<{ alcance_global: boolean; empresas: EmpresaDelAlcance[] }> {
    const alcance = await alcanceEmpresasDeUsuario(usuarioId, trx)
    if (alcance.empresas.length === 0) return { alcance_global: alcance.alcanceGlobal, empresas: [] }
    const filas = (await trx
        .from('core.empresas')
        .whereIn('id', alcance.empresas)
        .orderBy('id', 'asc')
        .select('id', 'nombre_comercial', 'nit', 'es_demo')) as FilaEmpresaDelAlcance[]
    return { alcance_global: alcance.alcanceGlobal, empresas: filas.map(empresaDelAlcance) }
}

/**
 * `iris.canjear_enlace`: Iris canjea, servidor a servidor, el enlace que generó Argos (contrato
 * Iris §1.3 → Horus §1.4). Lo autentica el código (un solo uso, 15 min; 410 si venció, se usó, se
 * anuló o no existe).
 *
 * - Guarda cifrados el `iris_pat_`, el origen de Iris y su receptor con el secreto.
 * - Emite el `atk_` del usuario técnico Iris (`GenerarTokenIris`, que crea usuario y rol la primera
 *   vez); genera el secreto del receptor de Argos. El `atk_` anterior se revoca al momento solo si
 *   el conector no estaba en uso; si lo estaba, al confirmar el canje nuevo (0.6.3).
 * - El conector nuevo queda **apagado** hasta que un administrador lo encienda (en una reconexión,
 *   `activo` se conserva). Todo en una transacción. Contrato 0.8.0: si el código nació del botón
 *   (§1.4), el canje directo queda marcado (`encender_al_confirmar`) y se enciende al confirmarlo
 *   (`iris.confirmar_canje`), no al canjear: si Iris rechaza el canje y lo revoca, nunca se encendió.
 * - Contrato 0.8.0: el host de `webhook.url` debe ser el de `base_url` y, con un código del botón,
 *   `origen(base_url)` el `origen_iris` aprobado. Si no, 422 `webhook_invalido` (`errors[0]` con
 *   `rule` `mismo_host` o `origen_aprobado`) y el código queda gastado (410 si se repite). Los
 *   errores de formato (422 `validacion`) no lo gastan.
 * - La MISMA petición repetida antes de que el enlace venza recibe la misma respuesta (guardada
 *   cifrada) sin emitir otro token; cualquier otra con un código usado → 410.
 * - Informa las empresas del alcance del token (`empresas[]` con `id`, `nombre` y `nit`, y
 *   `alcance_global`), para que Iris sepa de qué empresas recibirá datos (contrato Iris 0.3.1).
 * - Código de «Conectar con un botón» (§1.4, con `code_challenge`): exige `code_verifier` con
 *   `base64url(SHA-256(verifier)) = challenge` (tiempo constante); si falta o no coincide, 401
 *   `codigo_invalido` y el código queda gastado. Un código de §1.3 no lo pide.
 * - Responde además `panel_url` (`PANEL_URL_PUBLICA`, contrato Iris 0.4.0 §1.4 paso 6).
 * - Contrato 0.5.0 («Versión y compatibilidad»): guarda en el conector el `contrato` que informa Iris
 *   (o null si no lo manda: un Iris anterior, que no recibe los webhooks nuevos) y responde
 *   `version_argos` y `contrato` (la versión de Argos y la del contrato que habla). En una
 *   repetición salen con el valor actual, no el guardado.
 * - Contrato 0.20.1: negociación hacia abajo (`contratoNegociado`). Si Iris informa una versión mayor que
 *   la de Argos, el conector guarda la de Argos (que es también la que responde `contrato`) y las
 *   capacidades se calculan con ella.
 * - Contrato 0.6.2: guarda `receptor_argos` (si Iris guardó el receptor de Argos; ausente → null).
 * - Contrato 0.6.3: el canje queda **pendiente de confirmar** (`canje_confirmado_en = null`) hasta
 *   el primer uso autenticado del `atk_`; sin uso en 24 h, el cron `iris_canjes_sin_uso` lo revoca.
 *   Si Iris rechaza el canje, revoca el token con `POST /integraciones/iris/conexion/revocar`. La
 *   repetición de un canje cuyo token ya se revocó responde 410.
 * - Contrato 0.6.3, **reconexión**: si el conector está en uso (`conectorIrisEnUso`), el canje no lo
 *   toca: deja el juego nuevo en `pendiente_*` (cifrado) y el conector sigue con su `atk_`, URL y
 *   secretos. La primera llamada autenticada del `atk_` nuevo lo aplica y revoca el anterior
 *   (`iris.confirmar_canje`); si se revoca o vence sin uso, se descarta. Un canje nuevo reemplaza a
 *   la reconexión pendiente anterior (revoca su `atk_`). `activo` no cambia en la reconexión.
 */
export default class CanjearEnlaceIris extends DomainAction<
    EntradaCanjearEnlaceIris,
    SalidaCanjearEnlaceIris
> {
    readonly nombre = 'iris.canjear_enlace'

    /**
     * PKCE (§1.4): si el verifier falta o no coincide, la transacción del canje se revierte (y el
     * error queda auditado), y el código se marca gastado aparte: no admite un segundo intento.
     */
    override async execute(
        input: EntradaCanjearEnlaceIris,
        ctx: ContextoAccion,
        opciones: { trx?: TransactionClientContract } = {},
    ): Promise<SalidaCanjearEnlaceIris> {
        try {
            return await super.execute(input, ctx, opciones)
        } catch (error) {
            if (
                (error instanceof CodigoInvalido || error instanceof WebhookInvalido) &&
                error.gastar &&
                !opciones.trx
            ) {
                await gastarCodigoIris(error.enlaceId)
            }
            throw error
        }
    }

    protected async handle(
        input: EntradaCanjearEnlaceIris,
        t: Transaccion,
    ): Promise<SalidaCanjearEnlaceIris> {
        t.fijarEmpresa(null)
        const enlace = (await t.trx
            .from('integraciones.iris_enlaces')
            .where('codigo_sha256', input.codigo_sha256)
            .forUpdate()
            .select(
                'id',
                'base_url',
                'vence_en',
                'usado_en',
                'anulado_en',
                'peticion_sha256',
                'respuesta_cifrada',
                'code_challenge',
                'origen_iris',
                'rechazado_en',
            )
            .first()) as FilaEnlaceIris | null
        if (
            !enlace ||
            enlace.anulado_en ||
            enlace.rechazado_en ||
            new Date(enlace.vence_en).getTime() <= Date.now()
        ) {
            throw new EnlaceVencido()
        }
        t.fijarEntidad('enlace_iris', Number(enlace.id))
        if (enlace.code_challenge) {
            t.anotarAuditoria({ pkce: true })
            if (!verifierCoincide(input.code_verifier, enlace.code_challenge)) {
                throw new CodigoInvalido(Number(enlace.id), !enlace.usado_en)
            }
        }
        const peticion = hashPeticionIris(input)
        if (enlace.usado_en) {
            if (enlace.peticion_sha256 !== peticion || !enlace.respuesta_cifrada) throw new EnlaceVencido()
            t.anotarAuditoria({ repeticion: true })
            const guardada = JSON.parse(descifrar(enlace.respuesta_cifrada)) as Omit<
                SalidaCanjearEnlaceIris,
                'panel_url' | 'version_argos' | 'contrato' | 'capacidades'
            > & { panel_url?: string }
            // 0.6.3: si Iris ya revocó ese token (rechazó el canje) o venció sin uso, el canje no se repite
            if (await tokenRevocado(t, guardada.token)) throw new EnlaceVencido()
            const completa = {
                ...guardada,
                panel_url: guardada.panel_url ?? urlPanel(),
                ...(await versionesIris()),
                capacidades: await capacidadesIris(t.trx, {
                    ...(guardada.empresas ? { empresas: guardada.empresas.map((e) => e.id) } : {}),
                    contratoIris: contratoNegociado(input.contrato),
                }),
            }
            if (completa.empresas) return completa
            // canje guardado antes de 0.3.1: se completa con el alcance actual del usuario Iris
            const usuarioId = await usuarioIris(t.trx)
            if (usuarioId === null) return { ...completa, alcance_global: false, empresas: [] }
            return { ...completa, ...(await empresasDelAlcance(usuarioId, t.trx)) }
        }

        const errores = validarDatosDeIris(input)
        if (errores.length > 0) throw new ValidacionFallida(errores)
        // 0.8.0: el receptor en el host de base_url y, con el botón, base_url = el origen aprobado.
        // Los errores de formato (arriba) no gastan el código; estos sí.
        const regla = reglaReceptorIris(
            input.base_url,
            input.webhook.url,
            enlace.code_challenge ? (enlace.origen_iris ?? null) : null,
        )
        if (regla) {
            t.anotarAuditoria({ webhook_invalido: regla })
            throw new WebhookInvalido(Number(enlace.id), regla)
        }

        let antes = await bloquearConectorIris(t)
        // 0.6.3: una reconexión pendiente anterior la reemplaza esta (se revoca su atk_)
        if (antes?.pendiente_token_argos_id) antes = await descartarPendienteIris(t, antes, 'reemplazado')
        const emitido = await new GenerarTokenIris().execute(
            { nombre: `Iris (enlace de conexión ${new Date().toISOString().slice(0, 10)})` },
            t.ctx,
            { trx: t.trx },
        )
        const secretoEntrada = generarSecretoWebhook()
        const urlBase = origenIris(input.base_url).origen!
        let despues: FilaConectorIris
        if (conectorIrisEnUso(antes)) {
            // 0.6.3, reconexión: el conector en uso sigue igual (su atk_, URL y secretos) hasta la primera
            // llamada autenticada del atk_ nuevo, que aplica este juego y revoca el anterior
            t.anotarAuditoria({ reconexion: true })
            const juego: JuegoPendienteIris = {
                url_base: urlBase,
                token: input.token,
                webhook_salida_url: input.webhook.url,
                webhook_salida_secreto: input.webhook.secreto,
                webhook_entrada_secreto: secretoEntrada,
                contrato: contratoNegociado(input.contrato),
                receptor_argos: input.receptor_argos ?? null,
                token_portal: input.token_portal ?? null,
            }
            despues = await guardarConectorIris(t, antes, {
                pendiente_token_argos_id: Number(emitido.datos.id),
                pendiente_canjeado_en: t.trx.knexRawQuery('now()'),
                pendiente_secreto_cifrado: cifrarPendienteIris(juego),
            })
        } else {
            // sin conector en uso (nuevo, desconectado o con un canje que nadie usó): se reemplaza ya
            if (antes?.token_argos_id) await revocarTokenIrisSiVigente(t, Number(antes.token_argos_id))
            despues = await guardarConectorIris(t, antes, {
                activo: false,
                url_base: urlBase,
                token_cifrado: cifrar(input.token),
                token_portal_cifrado: input.token_portal ? cifrar(input.token_portal) : null,
                webhook_salida_url: input.webhook.url,
                webhook_salida_secreto_cifrado: cifrar(input.webhook.secreto),
                webhook_entrada_secreto_cifrado: cifrar(secretoEntrada),
                token_argos_id: Number(emitido.datos.id),
                conectado_por_enlace_en: t.trx.knexRawQuery('now()'),
                contrato: contratoNegociado(input.contrato),
                receptor_argos: input.receptor_argos ?? null,
                // 0.6.3: pendiente de confirmar hasta el primer uso del atk_
                canje_confirmado_en: null,
                // 0.8.0: con el botón (§1.4) se enciende al confirmar; con el enlace (§1.3), no
                encender_al_confirmar: Boolean(enlace.code_challenge),
                desconectado_en: null,
                motivo_desconexion: null,
            })
        }
        const alcance = await empresasDelAlcance(emitido.usuario_id, t.trx)
        const salida: SalidaCanjearEnlaceIris = {
            token: emitido.token,
            webhook: { url: `${enlace.base_url}${RUTA_RECEPTOR_IRIS}`, secreto: secretoEntrada },
            conector_id: despues.conector_id,
            ...alcance,
            panel_url: urlPanel(),
            ...(await versionesIris()),
            // 0.14.3 §4.3: `equipos` por empresa del token nuevo, con el contrato que informa este canje
            capacidades: await capacidadesIris(t.trx, {
                empresas: alcance.empresas.map((e) => e.id),
                contratoIris: contratoNegociado(input.contrato),
            }),
        }
        await t.trx
            .from('integraciones.iris_enlaces')
            .where('id', enlace.id)
            .update({
                usado_en: t.trx.knexRawQuery('now()'),
                peticion_sha256: peticion,
                respuesta_cifrada: cifrar(JSON.stringify(salida)),
            })
        return salida
    }
}

/**
 * Negociación hacia abajo (contrato Iris 0.20.1): el conector guarda la **menor** entre la versión que
 * informa Iris y la que habla Argos (`contratoArgos()`, `CONTRATO_IRIS`). Un Iris más nuevo que se conecta
 * queda en la versión de Argos, en lugar de guardar una que Argos no habla y rechazar después todo con
 * 422 o 409. Sin versión (o una que no es semver, que la validación ya rechaza) queda tal cual.
 */
export function contratoNegociado(contratoIris: string | null | undefined): string | null {
    if (!contratoIris) return null
    const argos = contratoArgos()
    const comparacion = compararSemver(contratoIris, argos)
    return comparacion !== null && comparacion > 0 ? argos : contratoIris
}

interface FilaEnlaceIris {
    id: number
    base_url: string
    vence_en: Date
    usado_en: Date | null
    anulado_en: Date | null
    peticion_sha256: string | null
    respuesta_cifrada: string | null
    code_challenge: string | null
    /** origen de Iris aprobado con el botón (§1.4); null en un enlace de §1.3 */
    origen_iris: string | null
    rechazado_en: Date | null
}

async function tokenRevocado(t: Transaccion, token: string): Promise<boolean> {
    const fila = (await t.trx
        .from('core.tokens_api')
        .where('hash', hashTokenApi(token))
        .select('revocado_en')
        .first()) as { revocado_en: Date | null } | null
    return !fila || fila.revocado_en !== null
}

/**
 * SHA-256 de la petición de canje (sin el código, que ya identifica el enlace): idempotencia. El
 * `contrato` (0.5.0) y `receptor_argos` (0.6.2) entran solo si vienen: el hash de una petición sin
 * ellos no cambia.
 */
export function hashPeticionIris(input: EntradaCanjearEnlaceIris): string {
    const campos = [input.sistema, input.base_url, input.token, input.webhook.url, input.webhook.secreto]
    if (input.contrato) campos.push(input.contrato)
    if (input.receptor_argos !== undefined && input.receptor_argos !== null) {
        campos.push(`receptor_argos:${input.receptor_argos}`)
    }
    if (input.token_portal) campos.push(`token_portal:${input.token_portal}`)
    return createHash('sha256').update(JSON.stringify(campos), 'utf8').digest('hex')
}

export function validarDatosDeIris(input: EntradaCanjearEnlaceIris): ErrorCampo[] {
    const errores: ErrorCampo[] = []
    if (input.sistema !== 'iris') {
        errores.push({ field: 'sistema', message: 'Este enlace es para conectar Iris', rule: 'in' })
    }
    const { error } = origenIris(input.base_url)
    if (error) errores.push({ field: 'base_url', message: error, rule: 'url' })
    if (!FORMATO_TOKEN_IRIS.test(input.token)) {
        errores.push({ field: 'token', message: 'Se espera un token iris_pat_ de Iris', rule: 'formato' })
    }
    if (input.token_portal && !FORMATO_TOKEN_IRIS.test(input.token_portal)) {
        errores.push({
            field: 'token_portal',
            message: 'Se espera un token iris_pat_ de Iris',
            rule: 'formato',
        })
    }
    if (input.token_portal && input.token_portal === input.token) {
        errores.push({
            field: 'token_portal',
            message: 'El token del portal debe ser distinto del token del panel',
            rule: 'distinto',
        })
    }
    const errorWebhook = errorUrlIris(input.webhook.url)
    if (errorWebhook) errores.push({ field: 'webhook.url', message: errorWebhook, rule: 'url' })
    if (input.webhook.secreto.length < 16) {
        errores.push({
            field: 'webhook.secreto',
            message: 'Secreto de al menos 16 caracteres',
            rule: 'minLength',
        })
    }
    return errores
}
