import { DomainAction, type Transaccion } from '#shared/domain_action'
import { origenContrasenaIptv } from '#core/iptv'
import { configPara } from '#notify/configuracion'
import {
    bloquearOrigen,
    crearEnvio,
    elegirCanales,
    plantillasActivas,
    type EnvioCreado,
} from '#notify/envios'
import { cargarDestinatario, construirVariables } from '#notify/variables'
import {
    CANALES_DATOS_TV,
    EVENTO_DATOS_TV,
    contrasenaTv,
    debeAvisarDatosTv,
    leerEntregaIptv,
    type PlantillaDatosTv,
} from '#notify/datos_tv'

export interface EntradaProgramarDatosTv {
    /** `outbox:<id>` del `servicio.config_cambiada` (idempotencia por `origen, cliente, canal`) */
    origen: string
    servicio_id: number
}

export interface ResultadoProgramarDatosTv {
    /** por qué no se programó nada (`entrega_no_argos`, `sin_contrasena`, `servicio_retirado`…) o null */
    omitido: string | null
    envios: EnvioCreado[]
    encolar: number[]
}

/**
 * `notificaciones.programar_datos_tv` (diseño «Configuración de TV», ◆1): programa el aviso «Datos de
 * tu TV» al titular del servicio cuando su empresa entrega la clave por Argos (`datos_tv.ts`).
 *
 * - Relee el ajuste de la empresa del servicio (`debeAvisarDatosTv`): `argos` programa; `iris` programa
 *   salvo que la contraseña la haya escrito el técnico en Iris (`origen_contrasena = iris`); otro, no.
 * - Solo si Argos tiene la contraseña (no la puesta en Nodo).
 * - Un envío por canal de `CANALES_DATOS_TV` (correo) con su plantilla activa; sin correo del cliente,
 *   un envío `fallido` con destino `-` y `notificacion.enviada` (como los demás avisos).
 * - El envío guarda el texto con la contraseña como `***` y la plantilla sin renderizar en
 *   `variables.datos_tv`; `EnviarNotificacion` pone la contraseña al entregar. Idempotente por `origen`.
 */
export default class ProgramarDatosTv extends DomainAction<
    EntradaProgramarDatosTv,
    ResultadoProgramarDatosTv
> {
    readonly nombre = 'notificaciones.programar_datos_tv'

    protected async handle(
        input: EntradaProgramarDatosTv,
        t: Transaccion,
    ): Promise<ResultadoProgramarDatosTv> {
        t.fijarEntidad('servicio', input.servicio_id)
        const nada = (omitido: string): ResultadoProgramarDatosTv => ({ omitido, envios: [], encolar: [] })
        const servicio = (await t.trx
            .from('core.servicios')
            .where('id', input.servicio_id)
            .select('empresa_id', 'cliente_id', 'estado')
            .first()) as { empresa_id: number; cliente_id: number | null; estado: string } | null
        if (!servicio?.cliente_id) return nada('servicio_no_existe')
        const empresaId = Number(servicio.empresa_id)
        t.fijarEmpresa(empresaId)
        if (servicio.estado === 'retirado') return nada('servicio_retirado')
        const ajuste = await leerEntregaIptv(empresaId, t.trx)
        if (!debeAvisarDatosTv(ajuste, await origenContrasenaIptv(t.trx, input.servicio_id))) {
            return nada(ajuste === 'iris' ? 'contrasena_en_iris' : 'entrega_no_argos')
        }
        const credenciales = await contrasenaTv(t.trx, input.servicio_id)
        if (!credenciales) return nada('sin_contrasena')

        await bloquearOrigen(t.trx, input.origen)
        const clienteId = Number(servicio.cliente_id)
        const destinatario = await cargarDestinatario(t.trx, clienteId)
        if (!destinatario) return nada('cliente_no_existe')
        const plantillas = await plantillasActivas(t.trx, EVENTO_DATOS_TV)
        for (const canal of [...plantillas.keys()]) {
            if (!(CANALES_DATOS_TV as readonly string[]).includes(canal)) plantillas.delete(canal)
        }
        if (plantillas.size === 0) return nada('sin_plantilla')

        const variables = await construirVariables(
            t.trx,
            EVENTO_DATOS_TV,
            { servicio_id: input.servicio_id, empresa_id: empresaId },
            destinatario,
        )
        // la contraseña nunca se guarda: el texto queda con `***` y la plantilla, para entregarla
        variables.iptv = { usuario: credenciales.usuario, contrasena: '***' }
        const config = await configPara(empresaId)
        const elegidos = elegirCanales(destinatario, plantillas, config, EVENTO_DATOS_TV)
        const envios: EnvioCreado[] = []
        if (elegidos.length === 0) {
            const plantilla = plantillas.get('correo') ?? [...plantillas.values()][0]!
            const envio = await crearEnvio(t.trx, {
                origen: input.origen,
                evento: EVENTO_DATOS_TV,
                clienteId,
                canal: plantilla.canal,
                destino: '-',
                variables,
                plantilla,
                requestId: t.ctx.requestId,
                error: 'El cliente no tiene correo',
                empresaId,
            })
            if (envio.nuevo) {
                await t.emit('notificacion.enviada', {
                    cliente_id: clienteId,
                    canal: plantilla.canal,
                    evento_origen: EVENTO_DATOS_TV,
                    estado: 'fallido',
                })
            }
            return { omitido: null, envios: [envio], encolar: [] }
        }
        for (const eleccion of elegidos) {
            const datosTv: PlantillaDatosTv = {
                servicio_id: input.servicio_id,
                asunto: eleccion.plantilla.asunto,
                cuerpo: eleccion.plantilla.cuerpo,
            }
            envios.push(
                await crearEnvio(t.trx, {
                    origen: input.origen,
                    evento: EVENTO_DATOS_TV,
                    clienteId,
                    canal: eleccion.canal,
                    destino: eleccion.destino,
                    variables: { ...variables, datos_tv: datosTv },
                    plantilla: eleccion.plantilla,
                    requestId: t.ctx.requestId,
                    omitido: eleccion.omitido,
                    empresaId,
                }),
            )
        }
        return {
            omitido: null,
            envios,
            encolar: envios.filter((e) => e.estado === 'encolado').map((e) => e.id),
        }
    }
}
