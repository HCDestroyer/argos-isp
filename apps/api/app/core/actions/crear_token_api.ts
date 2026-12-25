import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ValidacionFallida } from '#shared/errores'
import { generarTokenApi } from '#core/auth/token_api_guard'
import { verToken, type TokenApiVista } from '#core/consultas/acl'
import type { AlcancesToken } from '#core/acl'
import {
    CODIGO_SOLO_EMPRESAS,
    rechazarAlcanceDeRed,
    usuarioSoloEmpresas,
} from '#core/alcance_usuario_tecnico'
import { exigirCoberturaToken } from '#core/cobertura_permisos'

export interface EntradaCrearTokenApi {
    usuario_id: number
    nombre: string
    alcances?: AlcancesToken
    /** vencimiento opcional (futuro); null o ausente = no vence */
    vence_en?: Date | null
}

export interface SalidaCrearTokenApi {
    /** valor en claro; solo se devuelve aquí */
    token: string
    datos: TokenApiVista
}

/**
 * Crea un token de API para un usuario (integraciones, agentes de IA). Se guarda solo su sha256;
 * el valor se devuelve una única vez. `alcances.permisos` recorta los permisos del usuario y
 * `routers`/`zonas`/`cajas` restringen su alcance, salvo en el usuario técnico de Iris, que solo
 * tiene alcance por empresas (422 `usuario_tecnico_solo_empresas`).
 *
 * `vence_en` (opcional, NUC-3) fija el vencimiento y no cambia después; debe estar en el futuro (422
 * `vence_en_pasado`). Vencido, el guard responde 401 `token_vencido`. Sin él, el token no vence.
 *
 * Sin escalada de privilegios: el actor debe tener, como mínimo, los permisos (con su alcance de
 * router/zona/caja) y las empresas que tendría el token; si no, 403 `token_excede_permisos`
 * (`#core/cobertura_permisos`). Un admin global puede crear cualquiera.
 */
export default class CrearTokenApi extends DomainAction<EntradaCrearTokenApi, SalidaCrearTokenApi> {
    readonly nombre = 'tokens.crear'

    protected async handle(input: EntradaCrearTokenApi, t: Transaccion): Promise<SalidaCrearTokenApi> {
        const usuario = await t.trx
            .from('core.usuarios')
            .where('id', input.usuario_id)
            .select('activo')
            .first()
        if (!usuario) throw new NoEncontrado(`El usuario ${input.usuario_id} no existe`)

        const venceEn = input.vence_en ?? null
        if (venceEn !== null && venceEn.getTime() <= Date.now()) {
            throw new ValidacionFallida([
                {
                    field: 'vence_en',
                    rule: 'vence_en_pasado',
                    message: 'El vencimiento del token debe estar en el futuro',
                },
            ])
        }
        const alcances = input.alcances ?? {}
        // Usuario técnico de Iris: sin `routers` ni `zonas` (contrato Iris 0.3.1 §1)
        const tecnico = await usuarioSoloEmpresas(t.trx, input.usuario_id)
        if (tecnico) {
            const deRed = (['routers', 'zonas'] as const).filter((c) => (alcances[c]?.length ?? 0) > 0)
            if (deRed.length > 0) {
                rechazarAlcanceDeRed(
                    tecnico,
                    deRed.map((c) => ({
                        field: `alcances.${c}`,
                        rule: CODIGO_SOLO_EMPRESAS,
                        message: `Un token de ${tecnico} no se restringe por ${c}: su alcance es el de sus empresas`,
                    })),
                )
            }
        }
        if (alcances.permisos) {
            const conocidos = new Set(
                (
                    (await t.trx
                        .from('core.permisos')
                        .whereIn('nombre', alcances.permisos)
                        .select('nombre')) as Array<{
                        nombre: string
                    }>
                ).map((p) => p.nombre),
            )
            const desconocidos = alcances.permisos.filter((p) => !conocidos.has(p))
            if (desconocidos.length > 0) {
                throw new ValidacionFallida(
                    desconocidos.map((p) => ({
                        field: 'alcances.permisos',
                        message: `Permiso desconocido: ${p}`,
                        rule: 'exists',
                    })),
                )
            }
        }
        await exigirCoberturaToken(t.trx, t.ctx, input.usuario_id, alcances, { verbo: 'crear' })

        const { valor, hash } = generarTokenApi()
        const [fila] = (await t.trx
            .insertQuery()
            .table('core.tokens_api')
            .insert({
                usuario_id: input.usuario_id,
                nombre: input.nombre,
                hash,
                alcances: JSON.stringify(alcances),
                vence_en: venceEn,
            })
            .returning('id')) as Array<{ id: number }>
        const id = fila!.id
        t.fijarEntidad('token_api', id)

        const datos = await verToken(id, t.trx)
        await t.registrarCambios({ tipo: 'token_api', id }, null, {
            usuario_id: datos.usuario_id,
            nombre: datos.nombre,
            alcances: datos.alcances,
            vence_en: datos.vence_en,
        })
        return { token: valor, datos }
    }
}
