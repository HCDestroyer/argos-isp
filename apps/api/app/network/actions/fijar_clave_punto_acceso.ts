import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ReglaNegocio } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import { actualizarConVersion } from '#shared/version'
import { exigirVisible } from '#network/red_acceso/reglas'
import {
    emitirPuntoAcceso,
    exigirEditableEnArgos,
    verPuntoAcceso,
    type PuntoAccesoVista,
} from '#network/red_acceso/puntos_acceso'

export interface EntradaFijarClavePunto {
    id: number
    version: number
    /** null la borra */
    clave: string | null
}

/**
 * Guarda o borra la contraseña de gestión de una antena de la torre (decisión del PM, 4 dic 2026). Se
 * cifra en reposo (`v1`, `AAA_PPP_KEY`, igual que `routers.api_password`). La entrada se audita sin la
 * clave y `audit.cambios` registra `contrasena_gestion` como `***`. Solo antenas (422 `punto_sin_gestion`
 * en un puerto PON); un punto de otro sistema, 409 `punto_de_sistema_externo`. Sube la `version` del
 * punto y emite `red_acceso.cambiada` con `campos: ['contrasena_gestion']` (solo el nombre).
 */
export default class FijarClavePuntoAcceso extends DomainAction<EntradaFijarClavePunto, PuntoAccesoVista> {
    readonly nombre = 'puntos_acceso.fijar_clave'
    protected readonly camposEntradaOcultos = ['clave']

    protected async handle(input: EntradaFijarClavePunto, t: Transaccion): Promise<PuntoAccesoVista> {
        const antes = await verPuntoAcceso(input.id, t.trx)
        t.fijarEntidad(antes.tipo === 'pon' ? 'puerto_pon' : 'antena', input.id)
        exigirVisible(t.ctx, antes.empresa_id)
        t.fijarEmpresa(antes.empresa_id ?? t.ctx.empresaId ?? null)
        if (antes.tipo !== 'antena') {
            throw new ReglaNegocio(
                'Un puerto PON no guarda clave de gestión: la ONU y la OLT se manejan por SmartOLT',
                'punto_sin_gestion',
            )
        }
        exigirEditableEnArgos(antes)
        await actualizarConVersion(t.trx, 'network.puntos_acceso', input.id, input.version, {})
        const fila = (await t.trx
            .from('network.puntos_acceso_antena')
            .where('punto_acceso_id', input.id)
            .forUpdate()
            .select('contrasena_gestion')
            .first()) as { contrasena_gestion: string | null }
        const nueva = input.clave === null ? null : cifrar(input.clave)
        await t.trx
            .from('network.puntos_acceso_antena')
            .where('punto_acceso_id', input.id)
            .update({ contrasena_gestion: nueva })
        // el cifrado cambia en cada guardado: el diff queda siempre, como `***`
        await t.registrarCambios(
            { tipo: 'antena', id: input.id },
            { contrasena_gestion: fila.contrasena_gestion },
            { contrasena_gestion: nueva },
        )
        const despues = await verPuntoAcceso(input.id, t.trx)
        await emitirPuntoAcceso(t, despues, 'editada', ['contrasena_gestion'])
        return despues
    }
}
