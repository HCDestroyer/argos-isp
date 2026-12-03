import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { ErrorWisphub, probarWisphub } from '#importacion/origenes/wisphub_api'
import {
    clienteDeConexion,
    leerConexion,
    TABLA_CONEXIONES,
    vistaConexion,
    type SistemaConexion,
    type VistaConexion,
} from '#importacion/conexiones'

export interface EntradaProbarConexion {
    sistema: SistemaConexion
}

export interface ResultadoProbarConexion {
    ok: boolean
    /** código de `contratos/importar-otros.md` §8 (`wisphub_clave_invalida`…) o null */
    codigo: string | null
    error: string | null
    /** servicios que reporta WispHub (`count` de `/clientes/`) */
    servicios: number | null
    latencia_ms: number | null
    conexion: VistaConexion
}

/**
 * `importacion.probar_conexion` (`POST /importacion/conexiones/:sistema/probar`): una página de un
 * elemento de `/clientes/` con la clave guardada. Un fallo de WispHub no es un error de la
 * petición: vuelve `ok: false` con el motivo y queda guardado en la conexión. Solo lectura en
 * WispHub.
 */
export default class ProbarConexion extends DomainAction<EntradaProbarConexion, ResultadoProbarConexion> {
    readonly nombre = 'importacion.probar_conexion'

    protected async handle(input: EntradaProbarConexion, t: Transaccion): Promise<ResultadoProbarConexion> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        const fila = await leerConexion(t.trx, empresaId, input.sistema)
        if (!fila) throw new NoEncontrado(`La empresa no tiene conexión a ${input.sistema}: guárdela primero`)
        t.fijarEntidad('conexion_origen', Number(fila.id))

        let ok = false
        let codigo: string | null = null
        let error: string | null = null
        let servicios: number | null = null
        let latencia: number | null = null
        try {
            const r = await probarWisphub(
                clienteDeConexion(fila, { reintentos: 1, pausaMs: 0, timeoutMs: 15_000 }),
            )
            ok = true
            servicios = r.servicios
            latencia = r.latencia_ms
        } catch (e) {
            if (!(e instanceof ErrorWisphub)) throw e
            codigo = e.codigo
            error = e.message
        }
        await t.trx
            .from(TABLA_CONEXIONES)
            .where('id', fila.id)
            .update({
                probado_en: t.trx.knexRawQuery('now()'),
                prueba_ok: ok,
                prueba_error: error,
                prueba_servicios: servicios,
                prueba_latencia_ms: latencia,
            })
        const despues = (await leerConexion(t.trx, empresaId, input.sistema))!
        return { ok, codigo, error, servicios, latencia_ms: latencia, conexion: vistaConexion(despues) }
    }
}
