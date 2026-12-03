import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, Prohibido, ReglaNegocio } from '#shared/errores'
import { cifrar, descifrar } from '#shared/cifrado'
import { refrescarAaaAlConfirmar } from '#core/aaa'

export interface EntradaFijarClaveImportada {
    servicio_id: number
    /** clave leída del `/ppp secret` del router (la que ya usa el CPE) */
    pass_ppp: string
    /** sistema de origen de la importación (`core.ids_externos.sistema`): `smartisp`, `wisphub`… */
    origen: string
}

export interface ResultadoFijarClaveImportada {
    servicio_id: number
    /** false si el servicio ya tenía esa misma clave (no se escribe ni se emite nada) */
    cambiada: boolean
}

export const MOTIVO_CLAVE_IMPORTADA = 'clave_importada'

/** Campo de `audit.cambios` que deja `servicios.editar` al cambiar la clave a mano. */
const CAMPO_CLAVE_A_MANO = 'clave_ppp_cambiada'

/**
 * `servicios.fijar_clave_importada` (`contratos/importar-otros.md` §5.2, pedido de A6): escribe en
 * un servicio **importado** la clave PPPoE leída del `/ppp secret` de su router, cuando el servicio
 * se importó antes de agregar el router a ArgosIsp (el origen la daba cifrada, vacía o enmascarada).
 *
 * - Solo admin (o el sistema: el importador corre como `sistema`). Sin ruta HTTP.
 * - El servicio tiene que estar vinculado al `origen` en `core.ids_externos` (422 `servicio_no_importado`)
 *   y ser PPPoE no retirado (422 `sin_credenciales_ppp`, `servicio_retirado`).
 * - 409 `clave_cambiada_a_mano` si después de la importación alguien cambió la clave en ArgosIsp
 *   (`servicios.editar` deja `clave_ppp_cambiada` en `audit.cambios`): nunca la pisa.
 * - Guarda la clave cifrada (`cifrar`) e incrementa `version`. `audit.cambios` lleva `pass_ppp` como `***`.
 * - Emite `servicio.config_cambiada` con `credenciales` y `motivo: 'clave_importada'`: es la misma
 *   clave que ya usa el CPE, así que `coa` **no desconecta**; RouterOS reescribe el secret igual (mismo
 *   valor) y `aaa:user:<user_ppp>` se refresca al confirmar.
 * - Misma clave que la guardada: no cambia nada (`cambiada: false`).
 */
export default class FijarClaveImportada extends DomainAction<
    EntradaFijarClaveImportada,
    ResultadoFijarClaveImportada
> {
    readonly nombre = 'servicios.fijar_clave_importada'

    protected async handle(
        input: EntradaFijarClaveImportada,
        t: Transaccion,
    ): Promise<ResultadoFijarClaveImportada> {
        const id = input.servicio_id
        t.fijarEntidad('servicio', id)
        await this.#exigirPermiso(t)

        const clave = input.pass_ppp
        if (typeof clave !== 'string' || clave.length === 0 || clave.length > 64 || /\s/.test(clave)) {
            throw new ReglaNegocio('La clave PPPoE no es válida', 'pass_ppp_invalida', [
                { field: 'pass_ppp', message: 'Texto sin espacios de 1 a 64 caracteres', rule: 'pass_ppp' },
            ])
        }

        const antes = (await t.trx
            .from('core.servicios')
            .where('id', id)
            .forUpdate()
            .select('id', 'empresa_id', 'estado', 'tipo_conexion', 'pass_ppp')
            .first()) as {
            id: number
            empresa_id: number
            estado: string
            tipo_conexion: string
            pass_ppp: string | null
        } | null
        if (!antes) throw new NoEncontrado(`El servicio ${id} no existe`)
        const empresaId = Number(antes.empresa_id)
        t.fijarEmpresa(empresaId)

        const importado = await t.trx
            .from('core.ids_externos')
            .where({ entidad_tipo: 'servicio', entidad_id: id, sistema: input.origen })
            .select('id')
            .first()
        if (!importado) {
            throw new ReglaNegocio(
                `El servicio ${id} no se importó de ${input.origen}: su clave se cambia en el panel`,
                'servicio_no_importado',
            )
        }
        if (antes.estado === 'retirado') {
            throw new ReglaNegocio('El servicio está retirado: no se edita', 'servicio_retirado')
        }
        if (antes.tipo_conexion !== 'pppoe') {
            throw new ReglaNegocio('El servicio no es PPPoE', 'sin_credenciales_ppp')
        }

        const aMano = await t.trx
            .from('audit.cambios')
            .where({ entidad_tipo: 'servicio', entidad_id: id, campo: CAMPO_CLAVE_A_MANO })
            .select('id')
            .first()
        if (aMano) {
            throw new Conflicto(
                `La clave PPPoE del servicio ${id} se cambió en ArgosIsp después de importarlo: no se reemplaza ` +
                    'con la del router',
                'clave_cambiada_a_mano',
                'Clave cambiada a mano',
            )
        }

        let actual: string | null = null
        try {
            actual = antes.pass_ppp ? descifrar(antes.pass_ppp) : null
        } catch {
            actual = null
        }
        if (actual === clave) return { servicio_id: id, cambiada: false }

        const nueva = cifrar(clave)
        await t.trx
            .from('core.servicios')
            .where('id', id)
            .update({
                pass_ppp: nueva,
                version: t.trx.knexRawQuery('version + 1'),
                updated_at: t.trx.knexRawQuery('now()'),
            })
        // `pass_ppp` es sensible: `audit.cambios` lo guarda como `***` (antes y después)
        await t.registrarCambios({ tipo: 'servicio', id }, { pass_ppp: antes.pass_ppp }, { pass_ppp: nueva })
        await t.emit('servicio.config_cambiada', {
            servicio_id: id,
            empresa_id: empresaId,
            campos: ['credenciales'],
            motivo: MOTIVO_CLAVE_IMPORTADA,
        })
        refrescarAaaAlConfirmar(t, { servicioId: id })
        return { servicio_id: id, cambiada: true }
    }

    /** El sistema (importador) pasa; una persona, token o agente necesita el permiso (solo admin). */
    async #exigirPermiso(t: Transaccion): Promise<void> {
        const actor = t.ctx.actor
        if (actor.tipo === 'sistema') return
        if (actor.tipo === 'cliente' || actor.id === null) {
            throw new Prohibido(`Se requiere el permiso ${this.nombre}`)
        }
        const permiso = await t.trx
            .from('core.usuarios_roles as ur')
            .join('core.roles_permisos as rp', 'rp.role_id', 'ur.role_id')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .where('ur.usuario_id', actor.id)
            .where('p.nombre', this.nombre)
            .select('p.id')
            .first()
        if (!permiso) throw new Prohibido(`Se requiere el permiso ${this.nombre}`)
    }
}
