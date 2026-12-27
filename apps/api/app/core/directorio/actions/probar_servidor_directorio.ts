import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { descifrar } from '#shared/cifrado'
import { registrarResultado, type Intento } from '#core/directorio/circuito'
import { FalloConexion, llamarDueno } from '#core/directorio/cliente_http'
import { clasificarRespuesta, estadoComoResultado, type EstadoConsulta } from '#core/directorio/consulta'
import { estadoAviso } from '#core/directorio/avisos'
import {
    contratoCompatible,
    servidorPorId,
    vistaServidorConEstado,
    type VistaServidor,
} from '#core/directorio/servidores'

export interface SalidaProbar extends EstadoConsulta {
    servidor: VistaServidor
}

/**
 * `directorio.probar_servidor` (permiso `directorio.conexiones`, contrato Iris 0.20.0 §16.9): lee
 * `GET …/directorio/servidor/version` del dueño con la firma del directorio. Si responde con el uid
 * guardado, un contrato 1.x y el directorio expuesto, limpia la marca de `sin_acceso` (credencial
 * revocada o no expuesto) y guarda su versión. Un uid distinto sigue en `uid_cambiado`: solo un canje
 * nuevo guarda otro uid. El evento dice si el aviso de la campana se abrió (`sin_acceso`, `incompatible`)
 * o se cerró (`recuperada`).
 */
export default class ProbarServidorDirectorio extends DomainAction<{ id: number }, SalidaProbar> {
    readonly nombre = 'directorio.probar_servidor'

    protected async handle(input: { id: number }, t: Transaccion): Promise<SalidaProbar> {
        t.fijarEmpresa(null)
        t.fijarEntidad('directorio_servidor', input.id)
        const antes = await servidorPorId(input.id, t.trx, { bloquear: true })
        if (!antes || antes.dado_de_baja_en) throw new NoEncontrado(`El servidor ${input.id} no existe`)
        if (antes.propio) {
            throw new ReglaNegocio(
                'El servidor propio no se prueba: se consulta en proceso',
                'servidor_propio',
            )
        }

        let estado: EstadoConsulta
        let negocio: string | null | undefined
        let contratoVisto: string | null = null
        const cambios: Record<string, unknown> = {}
        try {
            const r = await llamarDueno({
                urlBase: antes.url_base!,
                ruta: '/servidor/version',
                metodo: 'GET',
                credencial: descifrar(antes.credencial_cifrada!),
                secreto: descifrar(antes.secreto_firma_cifrado!),
            })
            const clasificada = clasificarRespuesta(antes, r)
            estado = { estado: clasificada.estado, motivo: clasificada.motivo }
            contratoVisto = r.cabeceras['x-directorio-contrato'] ?? null
            if (clasificada.negocio) {
                const tipo = (r.cuerpo as { type?: unknown } | null)?.type
                negocio = typeof tipo === 'string' ? tipo.replace(/^urn:argosisp:problema:/, '') : null
            }
            const cuerpo = (r.cuerpo ?? {}) as Record<string, unknown>
            if (clasificada.estado === 'ok') {
                const contrato =
                    typeof cuerpo.contrato_directorio === 'string' ? cuerpo.contrato_directorio : null
                if (contrato) {
                    cambios.contrato_directorio = contrato
                    contratoVisto = contrato
                }
                if (typeof cuerpo.version_argos === 'string') cambios.version_argos = cuerpo.version_argos
                if (!contratoCompatible(contrato)) estado = { estado: 'incompatible', motivo: 'version' }
                else if (cuerpo.expone !== true) {
                    estado = { estado: 'sin_acceso', motivo: 'no_expuesto' }
                    cambios.sin_acceso_motivo = 'no_expuesto'
                } else if (antes.sin_acceso_motivo !== 'uid_cambiado') {
                    cambios.sin_acceso_motivo = null
                    cambios.uid_rechazado = null
                }
            } else if (clasificada.marca?.sin_acceso_motivo) {
                cambios.sin_acceso_motivo = clasificada.marca.sin_acceso_motivo
                if (clasificada.marca.uid_rechazado !== undefined) {
                    cambios.uid_rechazado = clasificada.marca.uid_rechazado
                }
            } else if (clasificada.marca?.contrato_directorio) {
                cambios.contrato_directorio = clasificada.marca.contrato_directorio
            }
        } catch (error) {
            estado = {
                estado: 'sin_respuesta',
                motivo: error instanceof FalloConexion && error.tipo === 'timeout' ? 'timeout' : 'error',
            }
        }
        if (antes.sin_acceso_motivo === 'uid_cambiado' && estado.estado === 'ok') {
            estado = { estado: 'sin_acceso', motivo: 'uid_cambiado' }
        }
        // el intento ocurrió aunque la acción se revierta: circuito y último estado van por su conexión
        const intento: Intento =
            negocio !== undefined
                ? { resultado: 'error_negocio', motivo: null, problema: negocio, origen: 'prueba' }
                : {
                      resultado: estadoComoResultado(estado.estado),
                      motivo: estado.motivo,
                      origen: 'prueba',
                      contrato: contratoVisto,
                  }
        await registrarResultado(input.id, intento).catch(() => {})
        if ('sin_acceso_motivo' in cambios && cambios.sin_acceso_motivo !== antes.sin_acceso_motivo) {
            cambios.sin_acceso_desde = cambios.sin_acceso_motivo ? t.trx.knexRawQuery('now()') : null
        }
        if ('contrato_directorio' in cambios) {
            const compatible = contratoCompatible(cambios.contrato_directorio as string)
            if (compatible) cambios.incompatible_desde = null
            else if (contratoCompatible(antes.contrato_directorio)) {
                cambios.incompatible_desde = t.trx.knexRawQuery('now()')
            }
        }
        if (Object.keys(cambios).length > 0) {
            await t.trx
                .from('core.directorio_servidores')
                .where('id', input.id)
                .update({ ...cambios, updated_at: t.trx.knexRawQuery('now()') })
        }
        const despues = (await servidorPorId(input.id, t.trx))!
        const campos = await t.registrarCambios(
            { tipo: 'directorio_servidor', id: input.id },
            {
                sin_acceso_motivo: antes.sin_acceso_motivo,
                contrato_directorio: antes.contrato_directorio,
                version_argos: antes.version_argos,
            },
            {
                sin_acceso_motivo: despues.sin_acceso_motivo,
                contrato_directorio: despues.contrato_directorio,
                version_argos: despues.version_argos,
            },
        )
        const avisoAntes = estadoAviso(antes)
        const avisoDespues = estadoAviso(despues)
        if (campos.length > 0) {
            // una vez por cambio de estado (aviso de la campana, ◆ 1): entra en sin acceso o incompatible,
            // o vuelve a responder (`recuperada`); si el estado del aviso no cambió, `probada`
            const accion =
                avisoDespues && avisoDespues !== avisoAntes
                    ? (avisoDespues.split(':')[0] as 'sin_acceso' | 'incompatible')
                    : avisoAntes && !avisoDespues
                      ? 'recuperada'
                      : 'probada'
            await t.emit('directorio.conexion_cambiada', { servidor_id: input.id, accion, campos })
        }
        t.anotarAuditoria({ estado: estado.estado, motivo: estado.motivo })
        return { ...estado, servidor: await vistaServidorConEstado(despues, t.trx) }
    }
}
