import { DomainAction, type Transaccion } from '#shared/domain_action'
import { buscarDuenoValidator } from '#core/directorio/validators'
import { exigirPeticionDirectorio, type PeticionFirmada } from '#core/directorio/peticion_dueno'
import { RechazoDirectorio } from '#core/directorio/errores'
import { buscarComoDueno, type FilaDueno } from '#core/directorio/dueno'
import { leerAjustesDirectorio, uidInstalacion } from '#core/directorio/ajustes'
import { claveActorDeclarado, claveCredencial, exigirTopes } from '#core/directorio/topes'
import { actorDeclaradoAuditado, claveDeActorDeclarado } from '#core/directorio/actor_declarado'

export interface EntradaResponderBusqueda {
    peticion: PeticionFirmada
    cuerpo: unknown
}

export interface SalidaResponderBusqueda {
    servidor_uid: string
    data: Array<FilaDueno>
    truncado: boolean
}

/**
 * `directorio.responder_busqueda` (contrato Iris 0.20.0 §16.8 y §16.9): el servidor dueño responde una
 * búsqueda de otro Argos. Actor = el usuario técnico de la credencial, canal `directorio`.
 *
 * Comprueba la petición (`exigirPeticionDirectorio`), el cuerpo (actor declarado obligatorio), que las
 * `empresas` pedidas sean de la credencial (`403 empresa_no_permitida`, el segundo candado) y los topes
 * (por credencial y por actor declarado). La auditoría guarda el actor declarado, las empresas, el tipo
 * de búsqueda y cuántas filas dio; nunca el texto buscado ni el cuerpo de la respuesta.
 */
export default class ResponderBusquedaDirectorio extends DomainAction<
    EntradaResponderBusqueda,
    SalidaResponderBusqueda
> {
    readonly nombre = 'directorio.responder_busqueda'

    protected override ajustarEntradaAuditada(): unknown {
        return {}
    }

    protected async handle(
        input: EntradaResponderBusqueda,
        t: Transaccion,
    ): Promise<SalidaResponderBusqueda> {
        t.fijarEmpresa(null)
        const credencial = await exigirPeticionDirectorio(input.peticion, t.trx, { exigirExpuesto: true })
        t.fijarEntradaAuditada({ credencial_id: credencial.id })
        const cuerpo = await buscarDuenoValidator.validate(input.cuerpo)
        const empresas = cuerpo.empresas ?? credencial.empresas
        const fuera = empresas.filter((e) => !credencial.empresas.includes(e))
        if (fuera.length > 0) {
            throw new RechazoDirectorio(
                'empresa_no_permitida',
                'La credencial del directorio no permite consultar alguna de esas empresas',
            )
        }
        const ajustes = await leerAjustesDirectorio(t.trx)
        await exigirTopes([
            {
                alcance: 'credencial',
                clave: claveCredencial(credencial.id),
                tope: credencial.limite_por_minuto,
                ventanaS: 60,
            },
            {
                alcance: 'persona',
                clave: claveActorDeclarado('busquedas', credencial.id, claveDeActorDeclarado(cuerpo.actor)),
                tope: ajustes.busquedas_persona_minuto,
                ventanaS: 60,
            },
        ])
        const r = await buscarComoDueno({ q: cuerpo.q, empresas, limite: cuerpo.limite }, t.trx)
        t.fijarEntradaAuditada({
            credencial_id: credencial.id,
            actor: actorDeclaradoAuditado(credencial.directorio_nombre, cuerpo.actor),
            empresas,
            limite: cuerpo.limite,
            tipo_q: r.tipo,
            resultados: r.data.length,
            truncado: r.truncado,
        })
        return { servidor_uid: await uidInstalacion(t.trx), data: r.data, truncado: r.truncado }
    }
}
