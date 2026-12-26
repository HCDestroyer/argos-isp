import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { alcanceDePermiso } from '#core/acl'
import { alcanceEmpresasDeUsuario } from '#core/alcance_empresas'
import { conectorVigente, resolverActorIris } from '#core/vinculo_externo'
import { contratoAdmite, leerFilaIris } from '#integraciones/iris/configuracion'
import {
    CABECERA_IRIS_ACTOR,
    CABECERA_IRIS_CONVERSACION,
    CabeceraIrisRequerida,
    FORMATO_IRIS_ACTOR,
    FORMATO_IRIS_CONVERSACION,
    esTokenIris,
} from '#integraciones/iris/atencion'
import { Prohibido } from '#shared/errores'
import type { ContextoAccion, OrigenIris } from '#shared/contexto'
import type { EmpresaPeticion } from '#shared/empresa_activa'
import { directorioActivo } from '#core/directorio/ajustes'
import { alcanceDirectorioDeUsuario, type AlcanceDirectorio } from '#core/directorio/alcance'
import { CapacidadNoDisponible, IrisApagado, RechazoDirectorio } from '#core/directorio/errores'

/**
 * Quién busca en el directorio de clientes (contrato Iris 0.20.0 §16.3) y si puede, en este orden, cada
 * paso con su error:
 *
 * 0. Con el token de Iris de un conector < 0.20.0: `403` (su token no debería tener el permiso).
 * 1. `X-Iris-Actor` obligatorio con el formato de §7.1 (`400 cabecera_iris_requerida`; también
 *    `X-Iris-Conversacion` mal formada); `asistente_ia` → `403 actor_ia_no_permitido`; `sistema` →
 *    `403 actor_no_permitido`.
 * 2. Conector vigente y encendido (§7.7): si no, `409 iris_apagado` (también con el token de otro canje).
 * 3. Vínculo vigente (`403 actor_sin_vinculo`) con un usuario activo (`403 actor_inactivo`).
 * 4. El usuario vinculado tiene `directorio.buscar` aquí (`403 actor_sin_permiso`).
 * 5. Tiene algún par (servidor, empresa) en su alcance de directorio (`403 sin_alcance_directorio`).
 * 6. El directorio está encendido (`422 capacidad_no_disponible`).
 *
 * Con el panel u otro token, la persona es el usuario autenticado (el permiso ya lo exigió la ruta) y
 * siguen los pasos 5 y 6. En el servidor propio cuenta además la intersección con las empresas del token
 * de Iris y con las del usuario vinculado (como en §7.7).
 */

/** Lo que la ruta toma de la petición para resolver a la persona. */
export interface OrigenDirectorio {
    esIris: boolean
    /** `core.usuarios.id` del autenticado (usuario técnico Iris o la persona del panel) */
    usuarioId: number
    tokenApiId: number | null
    actorIris: string | undefined
    conversacionIris: string | undefined
    empresa: EmpresaPeticion | undefined
}

export function origenDirectorio(ctx: HttpContext): OrigenDirectorio {
    const token = ctx.auth.authenticatedViaGuard === 'tokens' ? ctx.auth.use('tokens').token : undefined
    return {
        esIris: esTokenIris(ctx),
        usuarioId: Number(ctx.auth.user!.id),
        tokenApiId: token ? Number(token.id) : null,
        actorIris: ctx.request.header(CABECERA_IRIS_ACTOR),
        conversacionIris: ctx.request.header(CABECERA_IRIS_CONVERSACION),
        empresa: ctx.empresa,
    }
}

export interface PersonaDirectorio {
    /** usuario de Argos que busca (el vinculado al operador de Iris, o el del panel) */
    usuarioId: number
    nombre: string
    /** `usuario:<id>` de Iris si la búsqueda nació en Iris */
    actorIris: string | null
    /** empresas del servidor propio que puede ver además de su alcance de directorio */
    empresasPropio: number[]
    alcance: AlcanceDirectorio
    /** clave de los topes por persona */
    clavePersona: string
}

export interface PersonaResuelta {
    persona: PersonaDirectorio
    /** contexto de la acción con el actor resuelto (y la vía Iris) */
    ctx: ContextoAccion
}

/** Error de una comprobación, con el contexto que ya se conocía (para auditarlo con ese actor). */
export class RechazoPersona extends Error {
    constructor(
        readonly causa: unknown,
        readonly ctx: ContextoAccion,
    ) {
        super('rechazo del directorio')
    }
}

/** Contrato desde el que Iris tiene el directorio (§16.2). */
export const CONTRATO_DIRECTORIO_IRIS = '0.20.0'

/**
 * Resuelve a la persona o lanza `RechazoPersona` con el error de §16.7 y el contexto conocido hasta ese
 * paso. `permiso` es la acción que correrá con la vía Iris (`directorio.buscar` o
 * `directorio.leer_cliente`).
 */
export async function resolverPersona(
    origen: OrigenDirectorio,
    ctxBase: ContextoAccion,
    permiso: string,
): Promise<PersonaResuelta> {
    let ctx = ctxBase
    try {
        let usuarioId = origen.usuarioId
        let empresasPropio: number[]
        let actorIris: string | null = null
        if (origen.esIris) {
            // 0. un conector < 0.20.0 no tiene el directorio (su token no debería tener el permiso)
            const fila = await leerFilaIris()
            if (!contratoAdmite(fila?.contrato ?? null, CONTRATO_DIRECTORIO_IRIS)) {
                throw new Prohibido(
                    'El conector Iris informa un contrato anterior a 0.20.0: no tiene el directorio',
                )
            }
            // 1. cabeceras y actor
            const actor = origen.actorIris?.trim()
            if (!actor || !FORMATO_IRIS_ACTOR.test(actor)) {
                throw new CabeceraIrisRequerida(
                    `${CABECERA_IRIS_ACTOR} es obligatoria: \`usuario:<id en Iris>\` (id de hasta 64 caracteres A-Z a-z 0-9 _ -)`,
                )
            }
            const conversacion = origen.conversacionIris?.trim()
            if (conversacion !== undefined && !FORMATO_IRIS_CONVERSACION.test(conversacion)) {
                throw new CabeceraIrisRequerida(
                    `${CABECERA_IRIS_CONVERSACION} mal formada (hasta 128 caracteres A-Z a-z 0-9 . _ : -)`,
                )
            }
            const iris: OrigenIris = { actor, conversacion: conversacion ?? null }
            ctx = {
                ...ctx,
                iris,
                canal: actor === 'asistente_ia' ? 'ia' : actor === 'sistema' ? 'sistema' : 'api',
            }
            if (actor === 'asistente_ia') {
                throw new RechazoDirectorio(
                    'actor_ia_no_permitido',
                    'En esta versión el asistente de IA de Iris no busca en el directorio de clientes',
                )
            }
            if (actor === 'sistema') {
                throw new RechazoDirectorio(
                    'actor_no_permitido',
                    'El directorio lo usa una persona de Iris, nunca `sistema`',
                )
            }
            // 2. conector vigente y encendido (§7.7)
            if (origen.tokenApiId === null || !(await conectorVigente('iris', origen.tokenApiId))) {
                throw new IrisApagado()
            }
            if (fila?.conectado_por_enlace_en) {
                if (Number(fila.token_argos_id) !== Number(origen.tokenApiId) || !fila.activo) {
                    throw new IrisApagado()
                }
            }
            // 3. vínculo y usuario activo
            const vinculo = await resolverActorIris(actor)
            if (!vinculo) {
                throw new RechazoDirectorio(
                    'actor_sin_vinculo',
                    `${actor} no tiene una cuenta de Argos vinculada; debe entrar una vez a Argos desde Iris y vincularla`,
                )
            }
            if (!vinculo.activo) {
                throw new RechazoDirectorio(
                    'actor_inactivo',
                    'El usuario de Argos vinculado está desactivado',
                )
            }
            // 4. su propio permiso, sin las restricciones del token Iris
            if (!(await alcanceDePermiso(vinculo.usuarioId, 'directorio.buscar', null))) {
                throw new RechazoDirectorio(
                    'actor_sin_permiso',
                    'El usuario de Argos vinculado no tiene el permiso directorio.buscar; pídeselo a un admin de Argos',
                )
            }
            usuarioId = vinculo.usuarioId
            actorIris = actor
            const propias = await alcanceEmpresasDeUsuario(usuarioId)
            const delToken = origen.empresa?.empresas ?? []
            empresasPropio = delToken.filter((id) => propias.empresas.includes(id))
            ctx = {
                ...ctx,
                actor: { tipo: 'usuario', id: usuarioId },
                canal: 'api',
                empresaId: null,
                empresasPermitidas: empresasPropio,
                via: {
                    conector: 'iris',
                    tokenApiId: origen.tokenApiId,
                    usuarioTecnicoId: origen.usuarioId,
                    permiso,
                },
            }
        } else {
            const propias = origen.empresa ? null : await alcanceEmpresasDeUsuario(usuarioId)
            empresasPropio = origen.empresa?.empresas ?? propias!.empresas
        }

        // 5. alcance de directorio
        const alcance = await alcanceDirectorioDeUsuario(usuarioId)
        if (alcance.pares.length === 0) {
            throw new RechazoDirectorio(
                'sin_alcance_directorio',
                'No tienes ningún servidor ni empresa en tu alcance del directorio; pídeselo a un admin de Argos',
            )
        }
        // 6. capacidad
        if (!(await directorioActivo())) throw new CapacidadNoDisponible()

        const usuario = (await db.from('core.usuarios').where('id', usuarioId).select('nombre').first()) as {
            nombre: string
        } | null
        return {
            persona: {
                usuarioId,
                nombre: usuario?.nombre ?? `Usuario ${usuarioId}`,
                actorIris,
                empresasPropio,
                alcance,
                clavePersona: actorIris ? `iris:${actorIris}` : `usuario:${usuarioId}`,
            },
            ctx,
        }
    } catch (error) {
        throw new RechazoPersona(error, ctx)
    }
}
