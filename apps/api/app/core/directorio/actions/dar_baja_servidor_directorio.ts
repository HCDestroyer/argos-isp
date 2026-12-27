import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { descifrar } from '#shared/cifrado'
import { usuarioDelActor } from '#shared/contexto'
import { olvidarServidor } from '#core/directorio/circuito'
import { llamarDueno } from '#core/directorio/cliente_http'
import { servidorPorId, vistaServidorConEstado, type VistaServidor } from '#core/directorio/servidores'

/**
 * `directorio.dar_baja_servidor` (permiso `directorio.conexiones`, contrato Iris 0.20.0 §16.9): da de baja
 * una conexión y le pide al dueño que revoque la credencial (`POST …/directorio/conexion/revocar`, mejor
 * esfuerzo: si no responde, su admin la revoca en su panel). El id no se reutiliza: un canje nuevo da otro
 * `servidor_id` con el mismo `servidor_uid`, y el alcance de la conexión vieja deja de contar.
 */
export default class DarBajaServidorDirectorio extends DomainAction<{ id: number }, VistaServidor> {
    readonly nombre = 'directorio.dar_baja_servidor'

    protected async handle(input: { id: number }, t: Transaccion): Promise<VistaServidor> {
        t.fijarEmpresa(null)
        t.fijarEntidad('directorio_servidor', input.id)
        const antes = await servidorPorId(input.id, t.trx, { bloquear: true })
        if (!antes || antes.dado_de_baja_en) {
            throw new NoEncontrado(`El servidor ${input.id} no existe o ya se dio de baja`)
        }
        if (antes.propio) {
            throw new ReglaNegocio(
                'El servidor propio no se da de baja: se excluye en el alcance',
                'servidor_propio',
            )
        }
        await t.trx
            .from('core.directorio_servidores')
            .where('id', input.id)
            .update({
                dado_de_baja_en: t.trx.knexRawQuery('now()'),
                dado_de_baja_por: usuarioDelActor(t.ctx.actor),
                updated_at: t.trx.knexRawQuery('now()'),
            })
        let revocada = false
        try {
            const r = await llamarDueno({
                urlBase: antes.url_base!,
                ruta: '/conexion/revocar',
                metodo: 'POST',
                credencial: descifrar(antes.credencial_cifrada!),
                secreto: descifrar(antes.secreto_firma_cifrado!),
                cuerpo: {},
            })
            revocada = r.status === 204 || r.status === 401
        } catch {
            revocada = false
        }
        t.anotarAuditoria({ revocada_en_dueno: revocada })
        const despues = (await servidorPorId(input.id, t.trx))!
        await t.registrarCambios(
            { tipo: 'directorio_servidor', id: input.id },
            { dado_de_baja_en: null },
            { dado_de_baja_en: despues.dado_de_baja_en },
        )
        await t.emit('directorio.conexion_cambiada', {
            servidor_id: input.id,
            accion: 'baja',
            campos: ['dado_de_baja_en'],
        })
        t.alConfirmar(() => olvidarServidor(input.id))
        return vistaServidorConEstado(despues, t.trx)
    }
}
