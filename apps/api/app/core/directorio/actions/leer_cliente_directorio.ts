import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { ContextoAccion } from '#shared/contexto'
import { leerAjustesDirectorio } from '#core/directorio/ajustes'
import {
    leerEnDirectorio,
    validarLectura,
    type FichaDirectorio,
    type PeticionLectura,
    type ResultadoLectura,
} from '#core/directorio/consulta'
import { guardarMarcas } from '#core/directorio/marcas'
import RegistrarMarcasDirectorio from '#core/directorio/actions/registrar_marcas_directorio'
import { RechazoPersona, resolverPersona, type OrigenDirectorio } from '#core/directorio/persona'
import { clavePersona, exigirTopes } from '#core/directorio/topes'

interface Preparado {
    peticion?: PeticionLectura
    resultado?: ResultadoLectura
    error?: unknown
}

/**
 * `directorio.leer_cliente` (contrato Iris 0.20.0 §16.5; permiso de la ruta `directorio.buscar`): la ficha
 * de un cliente al nivel `basica` o `servicios`, limitada por el alcance de la persona, lo que el dueño
 * permite a la credencial (segundo candado) y el tope de Iris. Como `directorio.buscar`, consulta al dueño
 * fuera de la transacción y audita después: el trío (`servidor_uid`, `empresa_id`, `cliente_id`), el
 * `servidor_id`, el nivel y el estado del servidor. Nunca el cuerpo de la ficha.
 */
export default class LeerClienteDirectorio extends DomainAction<Preparado, FichaDirectorio> {
    readonly nombre = 'directorio.leer_cliente'

    async leer(cuerpo: unknown, origen: OrigenDirectorio, ctxBase: ContextoAccion): Promise<FichaDirectorio> {
        let ctx = ctxBase
        let preparado: Preparado
        try {
            const resuelta = await resolverPersona(origen, ctxBase, this.nombre)
            ctx = resuelta.ctx
            const ajustes = await leerAjustesDirectorio()
            await exigirTopes([
                {
                    alcance: 'persona',
                    clave: clavePersona('lecturas', resuelta.persona.clavePersona),
                    tope: ajustes.lecturas_persona_minuto,
                    ventanaS: 60,
                },
            ])
            const peticion = validarLectura(cuerpo)
            preparado = { peticion, resultado: await leerEnDirectorio(resuelta.persona, peticion) }
        } catch (error) {
            if (error instanceof RechazoPersona) {
                ctx = error.ctx
                preparado = { error: error.error }
            } else {
                preparado = { error }
            }
        }
        const marcas = preparado.resultado?.marcas ?? []
        if (preparado.resultado?.error && marcas.length > 0) {
            // la lectura falla (503) pero la marca de `sin_acceso` queda: en su propia transacción
            await new RegistrarMarcasDirectorio().execute({ marcas }, { ...ctx, via: null })
        }
        return this.execute(preparado, ctx)
    }

    protected override ajustarEntradaAuditada(entrada: unknown): unknown {
        const e = entrada as Preparado
        const r = e.resultado
        return {
            servidor_uid: r?.servidor?.servidor_uid ?? e.peticion?.servidor_uid ?? null,
            servidor_id: r?.servidor?.id ?? e.peticion?.servidor_id ?? null,
            empresa_id: e.peticion?.empresa_id ?? null,
            cliente_id: e.peticion?.cliente_id ?? null,
            nivel: e.peticion?.nivel ?? null,
            estado: r?.estado?.estado ?? null,
            motivo: r?.estado?.motivo ?? null,
        }
    }

    protected async handle(input: Preparado, t: Transaccion): Promise<FichaDirectorio> {
        t.fijarEmpresa(null)
        if (input.error !== undefined) throw input.error
        const r = input.resultado!
        if (r.servidor?.propio && input.peticion) t.fijarEntidad('cliente', input.peticion.cliente_id)
        if (r.error) throw r.error
        await guardarMarcas(t, r.marcas)
        return r.ficha!
    }
}
