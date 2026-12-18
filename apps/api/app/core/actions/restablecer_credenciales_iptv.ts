import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import {
    anotarServicioNodo,
    conIptv,
    crearCredencialesIptv,
    filaIptv,
    generarContrasenaIptv,
    vistaIptvServicio,
    TABLA_IPTV,
    type VistaIptvServicio,
} from '#core/iptv'
import { enviarCredencialesNodo, validarCredencialesIptv } from '#integraciones/nodo/cliente'

export interface EntradaRestablecerCredencialesIptv {
    id: number
    /** contraseña nueva (§7: `^[!-~]{8,64}$`); sin ella, Argos genera una */
    contrasena?: string
}

/**
 * Restablece la contraseña de TV de un servicio con IPTV (`contratos/nodo-iptv.md` §4.1 y §7; botón en
 * Argos o pedido de Nodo por `POST /iptv/abonados/{id}/restablecer-credenciales`):
 * - genera una contraseña (o toma la que viene: 422 `credenciales_invalidas`), la guarda cifrada y desde
 *   ahí es de Argos (también si el abonado se había ligado con la contraseña puesta en Nodo);
 * - si Nodo ya tiene el abonado, encola `POST /integracion/abonados/{id}/credenciales` en esta misma
 *   transacción; si el alta todavía no salió (conector apagado al crear), la manda el alta con las
 *   credenciales nuevas;
 * - un servicio con IPTV sin credenciales (anterior a N-A2) las recibe ahora, con usuario generado;
 * - emite `servicio.config_cambiada` con `credenciales_iptv` (nunca valores). La contraseña queda `***`
 *   en la auditoría y nunca vuelve en la respuesta.
 * 422 `servicio_sin_iptv` (el plan no trae IPTV) o `servicio_retirado`.
 */
export default class RestablecerCredencialesIptv extends DomainAction<
    EntradaRestablecerCredencialesIptv,
    VistaIptvServicio
> {
    readonly nombre = 'iptv.restablecer_credenciales'

    protected async handle(
        input: EntradaRestablecerCredencialesIptv,
        t: Transaccion,
    ): Promise<VistaIptvServicio> {
        t.fijarEntidad('servicio', input.id)
        const s = (await t.trx
            .from('core.servicios as s')
            .join('network.planes as p', 'p.id', 's.plan_id')
            .join('core.clientes as c', 'c.id', 's.cliente_id')
            .where('s.id', input.id)
            .forUpdate('s')
            .select(
                's.empresa_id',
                's.cliente_id',
                's.estado',
                'p.tipo_servicio',
                'p.componentes',
                'c.nombre',
            )
            .first()) as Record<string, any> | null
        if (!s) throw new NoEncontrado(`El servicio ${input.id} no existe`)
        const empresaId = Number(s.empresa_id)
        t.fijarEmpresa(empresaId)
        if (s.estado === 'retirado') throw new ReglaNegocio('El servicio está retirado', 'servicio_retirado')
        if (!conIptv(s.tipo_servicio, s.componentes)) {
            throw new ReglaNegocio(`El servicio ${input.id} no tiene IPTV`, 'servicio_sin_iptv')
        }
        if (input.contrasena !== undefined) validarCredencialesIptv({ contrasena: input.contrasena })
        const contrasena = input.contrasena ?? generarContrasenaIptv()

        const fila = await filaIptv(input.id, t.trx, true)
        if (!fila) {
            await crearCredencialesIptv(
                t.trx,
                {
                    id: input.id,
                    empresa_id: empresaId,
                    cliente_id: Number(s.cliente_id),
                    cliente_nombre: s.nombre,
                },
                { contrasena },
            )
            await t.registrarCambios({ tipo: 'servicio', id: input.id }, null, { iptv_password: 'definida' })
            anotarServicioNodo(t, input.id)
        } else {
            const cifrada = cifrar(contrasena)
            await t.trx
                .from(TABLA_IPTV)
                .where('servicio_id', input.id)
                .update({
                    contrasena_cifrada: cifrada,
                    origen_contrasena: 'argos',
                    credenciales_cambiadas_en: t.trx.knexRawQuery('now()'),
                    actualizado_en: t.trx.knexRawQuery('now()'),
                    updated_at: t.trx.knexRawQuery('now()'),
                })
            await t.registrarCambios(
                { tipo: 'servicio', id: input.id },
                {
                    iptv_password: fila.contrasena_cifrada ?? 'puesta_en_nodo',
                    iptv_origen_contrasena: fila.origen_contrasena,
                },
                { iptv_password: cifrada, iptv_origen_contrasena: 'argos' },
            )
            if (fila.credenciales_enviadas) {
                await enviarCredencialesNodo(t, {
                    empresa_id: empresaId,
                    servicio_id: input.id,
                    usuario: fila.usuario,
                    contrasena,
                })
            } else {
                // el alta todavía no salió: la manda con las credenciales nuevas
                anotarServicioNodo(t, input.id)
            }
        }
        await t.emit('servicio.config_cambiada', {
            servicio_id: input.id,
            empresa_id: empresaId,
            campos: ['credenciales_iptv'],
        })
        return vistaIptvServicio(input.id, t.trx)
    }
}
