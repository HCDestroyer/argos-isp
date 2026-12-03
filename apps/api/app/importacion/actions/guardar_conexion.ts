import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { cifrar } from '#shared/cifrado'
import { ConflictoVersion, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { ErrorWisphub, normalizarUrlWisphub, URL_WISPHUB } from '#importacion/origenes/wisphub_api'
import {
    leerConexion,
    permitirHttpWisphub,
    TABLA_CONEXIONES,
    vistaConexion,
    type SistemaConexion,
    type VistaConexion,
} from '#importacion/conexiones'

export interface EntradaGuardarConexion {
    sistema: SistemaConexion
    /** base de la API; por defecto `https://api.wisphub.net` */
    url?: string | null
    /** clave de API; omitida al editar = se conserva. Nunca vuelve */
    api_key?: string | null
    /** obligatoria al editar (409 si no es la guardada) */
    version?: number | null
}

/**
 * `importacion.guardar_conexion` (`PUT /importacion/conexiones/:sistema`): crea o edita la conexión
 * de la empresa activa a la API de otro sistema (`contratos/importar-otros.md` §6). La clave se
 * guarda cifrada; cambiar URL o clave borra la última prueba. Diff en `audit.cambios` con la clave
 * como `***`. Sin evento: solo la lee el importador.
 */
export default class GuardarConexion extends DomainAction<EntradaGuardarConexion, VistaConexion> {
    readonly nombre = 'importacion.guardar_conexion'
    protected override readonly camposEntradaOcultos = ['api_key']

    protected async handle(input: EntradaGuardarConexion, t: Transaccion): Promise<VistaConexion> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?), ?::int)', [
            `${TABLA_CONEXIONES}:${input.sistema}`,
            empresaId,
        ])
        const antes = await leerConexion(t.trx, empresaId, input.sistema)

        const errores: ErrorCampo[] = []
        let url: string | null = null
        try {
            url = normalizarUrlWisphub(input.url ?? antes?.url ?? URL_WISPHUB, permitirHttpWisphub())
        } catch (error) {
            if (!(error instanceof ErrorWisphub)) throw error
            errores.push({ field: 'url', rule: 'url', message: error.message })
        }
        const apiKey = input.api_key?.trim() ?? ''
        if (input.api_key !== undefined && input.api_key !== null && apiKey.length < 8) {
            errores.push({
                field: 'api_key',
                rule: 'minLength',
                message: 'La clave de API de WispHub es más larga',
            })
        }
        if (!antes && !apiKey) {
            errores.push({ field: 'api_key', rule: 'required', message: 'Pega la clave de API de WispHub' })
        }
        if (antes && (input.version === undefined || input.version === null)) {
            errores.push({ field: 'version', rule: 'required', message: 'Falta la versión que leíste' })
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)
        if (antes && input.version !== antes.version) {
            throw new ConflictoVersion('conexion_origen', Number(antes.id))
        }

        const usuario = usuarioDelActor(t.ctx.actor)
        const cambiaClave = apiKey !== ''
        let id: number
        if (antes) {
            id = Number(antes.id)
            const cambiaUrl = url !== antes.url
            if (!cambiaUrl && !cambiaClave) {
                t.fijarEntidad('conexion_origen', id)
                return vistaConexion(antes)
            }
            await t.trx
                .from(TABLA_CONEXIONES)
                .where('id', id)
                .update({
                    url,
                    ...(cambiaClave ? { api_key_cifrada: cifrar(apiKey) } : {}),
                    version: antes.version + 1,
                    probado_en: null,
                    prueba_ok: null,
                    prueba_error: null,
                    prueba_servicios: null,
                    prueba_latencia_ms: null,
                    actualizado_por: usuario,
                    updated_at: t.trx.knexRawQuery('now()'),
                })
        } else {
            const [fila] = (await t.trx
                .insertQuery()
                .table(TABLA_CONEXIONES)
                .insert({
                    empresa_id: empresaId,
                    sistema: input.sistema,
                    url,
                    api_key_cifrada: cifrar(apiKey),
                    actualizado_por: usuario,
                })
                .returning('id')) as Array<{ id: number | string }>
            id = Number(fila!.id)
        }
        t.fijarEntidad('conexion_origen', id)
        await t.registrarCambios(
            { tipo: 'conexion_origen', id },
            antes ? { sistema: antes.sistema, url: antes.url, api_key: 'guardada' } : null,
            { sistema: input.sistema, url, api_key: cambiaClave ? 'nueva' : 'guardada' },
        )
        return vistaConexion((await leerConexion(t.trx, empresaId, input.sistema))!)
    }
}
