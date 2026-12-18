import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import { verificarVersion } from '#shared/version'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { generarSecretoWebhook } from '#integraciones/horus/firma'
import {
    TABLA_CONECTOR_NODO,
    normalizarUrlNodo,
    type FilaConectorNodo,
} from '#integraciones/nodo/configuracion'
import {
    conectorSinSecretos,
    operativoDeFila,
    vistaDeFila,
    type VistaConectorNodo,
} from '#integraciones/nodo/panel'

export interface EntradaConfigurarNodo {
    /** `version` leída; 0 si la empresa nunca guardó su conector */
    version: number
    activo?: boolean
    /** URL base de la API de integración de Nodo (`https://nodo.isp.example`) */
    url_base?: string | null
    /** token de sistema de Nodo. Omitido: se conserva; null: se borra; texto: se reemplaza */
    token?: string | null
    /** secreto que generó Nodo para validar las firmas de Argos. Omitido: se conserva; null: se borra */
    secreto_salida?: string | null
    /** genera otro secreto para validar las firmas de Nodo (el anterior deja de valer) */
    regenerar_secreto_entrada?: boolean
}

export interface SalidaConfigurarNodo extends VistaConectorNodo {
    /**
     * Secreto con el que Argos valida las firmas de Nodo, en claro **solo** cuando se acaba de generar
     * (primer guardado o `regenerar_secreto_entrada`). Se copia a Nodo; después solo se ve `***`.
     */
    secreto_entrada_nuevo: string | null
}

function limpio(valor: string | null | undefined): string | null | undefined {
    if (valor === undefined) return undefined
    const texto = valor?.trim() ?? ''
    return texto === '' ? null : texto
}

/**
 * `nodo.configurar` (`PUT /integraciones/nodo`, `contratos/nodo-iptv.md` §3): guarda el conector con
 * Nodo de la empresa activa (uno por empresa, regla 14).
 *
 * - Control optimista por `version` (409); sin fila, `version: 0` la crea (apagada por defecto).
 * - URL solo `https://` (salvo `NODO_PERMITIR_HTTP`, laboratorio), normalizada: varias empresas con la
 *   misma URL comparten Nodo (y el espacio del usuario de TV).
 * - Token y secretos cifrados; en la respuesta, la auditoría y el evento nunca sale su valor. El secreto
 *   de entrada lo genera Argos (el receptor) y se muestra una sola vez.
 * - Cambiar URL, token o secreto de salida borra la última prueba. `activo: true` exige URL, token y
 *   secreto de salida (422 en `activo`).
 * - Emite `nodo.config_cambiada` si algo cambió.
 */
export default class ConfigurarNodo extends DomainAction<EntradaConfigurarNodo, SalidaConfigurarNodo> {
    readonly nombre = 'nodo.configurar'
    protected override readonly camposEntradaOcultos = ['token', 'secreto_salida']

    protected async handle(input: EntradaConfigurarNodo, t: Transaccion): Promise<SalidaConfigurarNodo> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        t.fijarEntidad('conector_nodo', empresaId)
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?))', [`integraciones:nodo:${empresaId}`])
        const antes = ((await t.trx
            .from(TABLA_CONECTOR_NODO)
            .where('empresa_id', empresaId)
            .forUpdate()
            .first()) ?? null) as FilaConectorNodo | null
        verificarVersion(TABLA_CONECTOR_NODO, empresaId, antes?.version ?? 0, input.version)

        const errores: ErrorCampo[] = []
        const cambios: Record<string, unknown> = {}
        const url = limpio(input.url_base)
        if (url !== undefined) {
            if (url === null) cambios.url_base = null
            else {
                const r = normalizarUrlNodo(url)
                if (r.error) errores.push({ field: 'url_base', rule: 'url', message: r.error })
                cambios.url_base = r.url
            }
        }
        const token = limpio(input.token)
        if (token !== undefined) {
            if (token !== null && token.length < 16) {
                errores.push({
                    field: 'token',
                    rule: 'minLength',
                    message: 'El token de Nodo tiene al menos 16 caracteres',
                })
            }
            cambios.token_cifrado = token === null ? null : cifrar(token)
        }
        const secretoSalida = limpio(input.secreto_salida)
        if (secretoSalida !== undefined) {
            if (secretoSalida !== null && secretoSalida.length < 16) {
                errores.push({
                    field: 'secreto_salida',
                    rule: 'minLength',
                    message: 'El secreto de firma de Nodo tiene al menos 16 caracteres',
                })
            }
            cambios.secreto_salida_cifrado = secretoSalida === null ? null : cifrar(secretoSalida)
        }
        if (input.activo !== undefined) cambios.activo = input.activo

        const final = <K extends keyof FilaConectorNodo>(k: K) =>
            (k in cambios ? cambios[k] : (antes?.[k] ?? null)) as FilaConectorNodo[K] | null
        if (
            final('activo') &&
            (!final('url_base') || !final('token_cifrado') || !final('secreto_salida_cifrado'))
        ) {
            errores.push({
                field: 'activo',
                rule: 'requerido',
                message:
                    'Para encender el conector hacen falta la URL de Nodo, su token y su secreto de firma',
            })
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)

        let secretoNuevo: string | null = null
        if (input.regenerar_secreto_entrada || !antes?.secreto_entrada_cifrado) {
            secretoNuevo = generarSecretoWebhook()
            cambios.secreto_entrada_cifrado = cifrar(secretoNuevo)
        }

        // solo lo que de verdad cambia (un secreto nuevo siempre cuenta: no se puede comparar)
        const SECRETOS = ['token_cifrado', 'secreto_salida_cifrado', 'secreto_entrada_cifrado']
        for (const k of Object.keys(cambios) as Array<keyof FilaConectorNodo>) {
            if (!SECRETOS.includes(k) && antes && cambios[k] === antes[k]) delete cambios[k]
        }
        const campos = Object.keys(cambios).map((k) => k.replace(/_cifrado$/, ''))
        if (['url_base', 'token_cifrado', 'secreto_salida_cifrado'].some((k) => k in cambios)) {
            Object.assign(cambios, {
                probado_en: null,
                prueba_ok: null,
                prueba_error: null,
                prueba_latencia_ms: null,
                probado_por_id: null,
            })
        }

        const ahora = new Date()
        if (antes) {
            await t.trx
                .from(TABLA_CONECTOR_NODO)
                .where('empresa_id', empresaId)
                .update({ ...cambios, version: antes.version + 1, updated_at: ahora })
        } else {
            await t.trx
                .insertQuery()
                .table(TABLA_CONECTOR_NODO)
                .insert({ empresa_id: empresaId, ...cambios })
        }
        const despues = (await t.trx
            .from(TABLA_CONECTOR_NODO)
            .where('empresa_id', empresaId)
            .first()) as FilaConectorNodo
        await t.registrarCambios(
            { tipo: 'conector_nodo', id: empresaId },
            conectorSinSecretos(antes),
            conectorSinSecretos(despues, {
                token: 'token_cifrado' in cambios,
                secreto_salida: 'secreto_salida_cifrado' in cambios,
                secreto_entrada: 'secreto_entrada_cifrado' in cambios,
            }),
        )
        if (campos.length > 0 || !antes) {
            await t.emit('nodo.config_cambiada', {
                empresa_id: empresaId,
                accion: antes ? 'editada' : 'creada',
                campos,
                activo: despues.activo,
                operativo: operativoDeFila(despues, empresaId),
            })
        }
        return {
            ...(await vistaDeFila(despues, empresaId, t.ctx, t.trx)),
            secreto_entrada_nuevo: secretoNuevo,
        }
    }
}
