import { DomainAction, type Transaccion } from '#shared/domain_action'
import { leerDuenoValidator } from '#core/directorio/validators'
import { exigirPeticionDirectorio, type PeticionFirmada } from '#core/directorio/peticion_dueno'
import {
    ClienteFueraDeEmpresaDirectorio,
    ClienteNoEncontradoDirectorio,
    RechazoDirectorio,
    rangoNivel,
} from '#core/directorio/errores'
import { leerComoDueno, type FichaDueno } from '#core/directorio/dueno'
import { leerAjustesDirectorio, uidInstalacion } from '#core/directorio/ajustes'
import { claveActorDeclarado, claveCredencial, exigirTopes } from '#core/directorio/topes'
import { actorDeclaradoAuditado, claveDeActorDeclarado } from '#core/directorio/actor_declarado'

export interface EntradaResponderLectura {
    peticion: PeticionFirmada
    cuerpo: unknown
}

export type SalidaResponderLectura = Omit<FichaDueno, never> & { servidor_uid: string }

/**
 * `directorio.responder_lectura` (contrato Iris 0.20.0 §16.5, §16.8 y §16.9): el dueño vuelve a comprobar
 * empresa (`403 empresa_no_permitida`) y nivel (`403 nivel_no_permitido`) contra la credencial, aunque una
 * búsqueda anterior mostrara la ficha. `404 cliente_no_encontrado` si no existe en este servidor y `404
 * cliente_fuera_de_empresa` (0.20.1) si existe pero ya no tiene presencia en esa empresa. La entidad auditada es el cliente local.
 */
export default class ResponderLecturaDirectorio extends DomainAction<
    EntradaResponderLectura,
    SalidaResponderLectura
> {
    readonly nombre = 'directorio.responder_lectura'

    protected override ajustarEntradaAuditada(): unknown {
        return {}
    }

    protected async handle(input: EntradaResponderLectura, t: Transaccion): Promise<SalidaResponderLectura> {
        t.fijarEmpresa(null)
        const credencial = await exigirPeticionDirectorio(input.peticion, t.trx, { exigirExpuesto: true })
        t.fijarEntradaAuditada({ credencial_id: credencial.id })
        const cuerpo = await leerDuenoValidator.validate(input.cuerpo)
        const auditada = {
            credencial_id: credencial.id,
            actor: actorDeclaradoAuditado(credencial.directorio_nombre, cuerpo.actor),
            empresa_id: cuerpo.empresa_id,
            cliente_id: cuerpo.cliente_id,
            nivel: cuerpo.nivel,
        }
        t.fijarEntradaAuditada(auditada)
        t.fijarEntidad('cliente', cuerpo.cliente_id)
        if (!credencial.empresas.includes(cuerpo.empresa_id)) {
            throw new RechazoDirectorio(
                'empresa_no_permitida',
                'La credencial del directorio no permite esa empresa',
            )
        }
        if (cuerpo.nivel === 'resultado' || rangoNivel(cuerpo.nivel) > rangoNivel(credencial.nivel_maximo)) {
            throw new RechazoDirectorio(
                'nivel_no_permitido',
                `La credencial del directorio llega hasta el nivel ${credencial.nivel_maximo}`,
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
                clave: claveActorDeclarado('lecturas', credencial.id, claveDeActorDeclarado(cuerpo.actor)),
                tope: ajustes.lecturas_persona_minuto,
                ventanaS: 60,
            },
        ])
        const ficha = await leerComoDueno(
            {
                empresa_id: cuerpo.empresa_id,
                cliente_id: cuerpo.cliente_id,
                nivel: cuerpo.nivel,
                empresasCliente: credencial.empresas,
            },
            t.trx,
        )
        if (ficha === 'no_encontrado') throw new ClienteNoEncontradoDirectorio()
        if (ficha === 'fuera_de_empresa') throw new ClienteFueraDeEmpresaDirectorio()
        return { servidor_uid: await uidInstalacion(t.trx), ...ficha }
    }
}
