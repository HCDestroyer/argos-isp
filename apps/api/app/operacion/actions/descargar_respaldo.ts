import { exigirAccesoTotalRespaldos } from '#operacion/respaldos/alcance'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, Problema } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { agente, AgenteNoResponde } from '#operacion/respaldos/agente'
import type { FilaRespaldo } from '#operacion/respaldos/registro'

/**
 * `respaldos.descargar` (E3): abre la descarga en flujo de un respaldo cifrado con `age` desde el agente
 * del servicio `backup` y la deja auditada (quién, desde qué IP y con qué navegador, qué parte y qué
 * rango). La ruta copia el cuerpo a la respuesta sin cargarlo en memoria.
 *
 * - Solo `listo` y cifrado (409 `respaldo_sin_cifrar`), y solo si el servicio tiene destinatarios `age`
 *   configurados (409 `respaldo_sin_destinatarios`): sin ellos no se baja nada (contrato §5.1, §8).
 * - `Range` se pasa al agente (descarga reanudable, 206). Toda petición queda en `audit.acciones`; el
 *   evento `respaldo.descargado` solo cuando la descarga empieza desde el byte 0.
 */
export interface EntradaDescargarRespaldo {
    respaldo_id: number
    parte: 'dump' | 'comprobantes'
    ip: string | null
    user_agent: string | null
    rango: string | null
}

export interface SalidaDescargarRespaldo {
    respuesta: Response
    archivo: string
    sha256: string | null
}

export default class DescargarRespaldo extends DomainAction<
    EntradaDescargarRespaldo,
    SalidaDescargarRespaldo
> {
    readonly nombre = 'respaldos.descargar'

    protected async handle(
        input: EntradaDescargarRespaldo,
        t: Transaccion,
    ): Promise<SalidaDescargarRespaldo> {
        t.fijarEntidad('respaldo', input.respaldo_id)
        await exigirAccesoTotalRespaldos(t.ctx, t.trx)
        const fila = (await t.trx
            .from('core.respaldos')
            .where('id', input.respaldo_id)
            .first()) as FilaRespaldo | null
        if (!fila) throw new NoEncontrado('El respaldo no existe')
        if (fila.estado !== 'listo' || !fila.clave) {
            throw new Conflicto(
                `El respaldo está ${fila.estado.replace('_', ' ')}: solo se descarga uno listo`,
                'respaldo_no_disponible',
                'Respaldo no disponible',
            )
        }
        const comprobantes = input.parte === 'comprobantes' ? fila.comprobantes : null
        if (input.parte === 'comprobantes' && !comprobantes) {
            throw new NoEncontrado('Este respaldo no tiene archivo de comprobantes')
        }
        const cifrado = input.parte === 'dump' ? fila.cifrado === true : comprobantes!.cifrado
        if (!cifrado) {
            throw new Conflicto(
                'Solo se descargan respaldos cifrados con age; este se hizo sin destinatarios (BACKUP_AGE_RECIPIENTS)',
                'respaldo_sin_cifrar',
                'Respaldo sin cifrar',
            )
        }
        const salud = await agente.salud()
        if (!salud.cifrado) {
            throw new Conflicto(
                'El servicio de respaldos no tiene destinatarios age (BACKUP_AGE_RECIPIENTS): la descarga está desactivada',
                'respaldo_sin_destinatarios',
                'Respaldos sin cifrado configurado',
            )
        }

        const respuesta = await agente.archivo(fila.clave, input.parte, input.rango)
        if (respuesta.status !== 200 && respuesta.status !== 206) {
            const cuerpo = (await respuesta.json().catch(() => ({}))) as { codigo?: string }
            if (respuesta.status === 404) {
                throw new NoEncontrado(
                    'El archivo ya no está en el servicio de respaldos (¿lo borró la retención?)',
                )
            }
            if (respuesta.status === 416) {
                throw new Problema(
                    416,
                    'rango_invalido',
                    'Rango no válido',
                    'El rango pedido no está en el archivo',
                )
            }
            if (cuerpo.codigo === 'sin_cifrar') {
                throw new Conflicto(
                    'El archivo no está cifrado con age',
                    'respaldo_sin_cifrar',
                    'Respaldo sin cifrar',
                )
            }
            throw new AgenteNoResponde(`El agente respondió ${respuesta.status} a la descarga`)
        }

        const archivo = respuesta.headers.get('x-archivo') ?? fila.archivo ?? fila.clave
        const sha256 =
            respuesta.headers.get('x-sha256') || (input.parte === 'dump' ? fila.sha256 : comprobantes!.sha256)
        t.anotarAuditoria({ clave: fila.clave, archivo, status: respuesta.status })
        if (!input.rango || /^bytes=0-/.test(input.rango)) {
            await t.emit('respaldo.descargado', {
                respaldo_id: Number(fila.id),
                usuario_id: usuarioDelActor(t.ctx.actor),
                parte: input.parte,
            })
        }
        return { respuesta, archivo, sha256 }
    }
}
