import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, SolicitudInvalida } from '#shared/errores'
import {
    calcularAbonado,
    exigirPlanIptvSincronizado,
    exigirUsuarioIptvLibre,
    filaIptv,
    servicioDeNodo,
    TABLA_IPTV,
    type DatosNodo,
} from '#core/iptv'
import { validarCredencialesIptv, type EstadoAbonadoNodo } from '#integraciones/nodo/cliente'
import { siguienteVersionNodo, TABLA_ENVIOS_NODO } from '#integraciones/nodo/envios'

export interface EntradaVincularAbonadoIptv {
    servicio_id: number
    /** el usuario de TV que ya tiene en Nodo */
    usuario: string
    /** id del abonado en Nodo */
    abonado_id: string
    /** solo para comparar (`coincide_nombre`) */
    nombre?: string | null
    contacto?: unknown
    cliente_id?: number | null
    empresa_id?: number | null
}

/** Respuesta de `POST /iptv/vincular` (0.4.2): el cuerpo del `PUT` de §4.1 sin credenciales. */
export interface SalidaVincularAbonadoIptv extends DatosNodo {
    servicio_id: number
    cliente_id: number
    empresa_id: number
    estado: EstadoAbonadoNodo
    aviso_mora: boolean
    version: number
    coincide_nombre: boolean
}

const normalizar = (texto: string) =>
    texto
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()

/**
 * Liga un abonado propio de Nodo a un servicio de Argos (`contratos/nodo-iptv.md` §4.2, 0.4.2). La
 * dispara el operador en el panel de Nodo (llamada síncrona, firmada). Guarda el `usuario` y el
 * `abonado_id` en el servicio, **sin contraseña** («Contraseña puesta en Nodo»; «Restablecer» manda una
 * nueva). Desde aquí manda Argos: lo que Nodo aplicó con la respuesta queda como lo último calculado y
 * no se encola nada (Nodo ya lo tiene).
 *
 * Errores definitivos: 404 `servicio_desconocido`, 410 `servicio_retirado`, 422 `servicio_sin_iptv`,
 * `servicio_no_coincide`, `credenciales_invalidas` o `iptv_plan_sin_sincronizar`, 409
 * `servicio_ya_vinculado` (otro abonado, o credenciales de Argos ya encoladas o entregadas a Nodo) e
 * `iptv_usuario_ocupado` (otro servicio de un Nodo compartido). Repetir con el mismo abonado y usuario
 * devuelve lo mismo. No rechaza por el nombre: responde `coincide_nombre`.
 */
export default class VincularAbonadoIptv extends DomainAction<
    EntradaVincularAbonadoIptv,
    SalidaVincularAbonadoIptv
> {
    readonly nombre = 'iptv.vincular'

    protected async handle(
        input: EntradaVincularAbonadoIptv,
        t: Transaccion,
    ): Promise<SalidaVincularAbonadoIptv> {
        const empresaId = t.ctx.empresaId
        if (!empresaId) throw new SolicitudInvalida('Nodo debe mandar X-Empresa-Id')
        t.fijarEntidad('servicio', input.servicio_id)
        t.fijarEmpresa(empresaId)
        const servicio = await servicioDeNodo(t.trx, input.servicio_id, empresaId, input)
        validarCredencialesIptv({ usuario: input.usuario })
        await exigirPlanIptvSincronizado(
            t.trx,
            {
                id: servicio.plan_id,
                nombre: servicio.plan_nombre,
                tipo_servicio: servicio.tipo_servicio,
                componentes: servicio.componentes,
            },
            empresaId,
            'servicio_id',
        )
        const abonadoId = String(input.abonado_id)
        const fila = await filaIptv(servicio.id, t.trx, true)
        const mismo = fila !== null && fila.abonado_id === abonadoId && fila.usuario === input.usuario
        if (fila && !mismo) {
            if (fila.abonado_id !== null) {
                throw new Conflicto(
                    `El servicio ${servicio.id} ya está ligado a otro abonado de Nodo`,
                    'servicio_ya_vinculado',
                )
            }
            // credenciales de Argos que ya salieron (o están por salir) hacia Nodo: el abonado ya es de Argos
            const encoladas = await t.trx
                .from(TABLA_ENVIOS_NODO)
                .where('servicio_id', servicio.id)
                .whereIn('estado', ['pendiente', 'enviado'])
                .where((q) =>
                    q
                        .where('operacion', 'abonado_credenciales')
                        .orWhere((w) =>
                            w.where('operacion', 'abonado_guardar').whereNotNull('contrasena_cifrada'),
                        ),
                )
                .select('id')
                .first()
            if (encoladas) {
                throw new Conflicto(
                    `El servicio ${servicio.id} ya tiene credenciales de TV de Argos en Nodo`,
                    'servicio_ya_vinculado',
                )
            }
        }
        await exigirUsuarioIptvLibre(t.trx, empresaId, input.usuario, servicio.id, 409)

        const calculado = (await calcularAbonado(t.trx, servicio.id))!
        const cambios = {
            usuario: input.usuario,
            contrasena_cifrada: null,
            origen_contrasena: 'nodo',
            abonado_id: abonadoId,
            datos_nodo: JSON.stringify(calculado.datos),
            estado_nodo: calculado.estado,
            aviso_mora: calculado.aviso_mora,
            credenciales_enviadas: true,
        }
        let version: number
        if (mismo) {
            version = await siguienteVersionNodo(t.trx, 'servicio', servicio.id)
        } else {
            if (fila) {
                await t.trx
                    .from(TABLA_IPTV)
                    .where('servicio_id', servicio.id)
                    .update({
                        ...cambios,
                        vinculado_en: t.trx.knexRawQuery('now()'),
                        credenciales_cambiadas_en: t.trx.knexRawQuery('now()'),
                        actualizado_en: t.trx.knexRawQuery('now()'),
                        updated_at: t.trx.knexRawQuery('now()'),
                    })
            } else {
                await t.trx
                    .insertQuery()
                    .table(TABLA_IPTV)
                    .insert({
                        servicio_id: servicio.id,
                        ...cambios,
                        vinculado_en: t.trx.knexRawQuery('now()'),
                    })
            }
            await t.registrarCambios(
                { tipo: 'servicio', id: servicio.id },
                {
                    iptv_usuario: fila?.usuario ?? null,
                    iptv_abonado_id: fila?.abonado_id ?? null,
                    iptv_origen_contrasena: fila?.origen_contrasena ?? null,
                },
                { iptv_usuario: input.usuario, iptv_abonado_id: abonadoId, iptv_origen_contrasena: 'nodo' },
            )
            version = await siguienteVersionNodo(t.trx, 'servicio', servicio.id)
            await t.emit('servicio.config_cambiada', {
                servicio_id: servicio.id,
                empresa_id: empresaId,
                campos: ['credenciales_iptv'],
            })
        }
        return {
            servicio_id: servicio.id,
            cliente_id: calculado.cliente_id,
            empresa_id: calculado.empresa_id,
            ...calculado.datos,
            estado: calculado.estado,
            aviso_mora: calculado.aviso_mora,
            version,
            coincide_nombre:
                input.nombre === undefined || input.nombre === null
                    ? true
                    : normalizar(input.nombre) === normalizar(calculado.datos.nombre),
        }
    }
}
