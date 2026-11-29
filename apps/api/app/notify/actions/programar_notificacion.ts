import { DateTime } from 'luxon'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    bloquearOrigen,
    crearEnvio,
    elegirCanales,
    type EleccionCanal,
    enviosExistentes,
    plantillasActivas,
    type EnvioCreado,
} from '#notify/envios'
import {
    avisoDePagoYaProgramado,
    bloquearAvisoDePago,
    EVENTO_PAGO_TERCERO,
    EVENTOS_AVISO_PAGO,
    pagoCubiertoPorComprobante,
    tercerosDelPago,
} from '#notify/avisos_pago'
import {
    cargarDestinatario,
    construirVariables,
    resolverCliente,
    type Destinatario,
    type Variables,
} from '#notify/variables'
import {
    EVENTOS_AVISO_TITULAR,
    avisoAlTitular,
    contactosConAvisos,
    esAvisoDeCobro,
    type ContactoAviso,
} from '#notify/contactos'
import { configPara, empresaDelEvento } from '#notify/configuracion'
import { CONTRATO_CAPACIDADES_EQUIPOS, tieneCapacidad } from '#integraciones/equipos/capacidades'
import { chatTelegramPara } from '#notify/telegram/vinculos'
import { avisoCubierto, payloadDelAviso } from '#notify/lealtad'
import { EVENTO_BIENVENIDA, avisoNoAplicaPorInstalacion, eventoDelAviso } from '#notify/instalacion'
import { avisoDeSoporte, esEventoSoporte, origenMasivo } from '#notify/soporte'
import { origenIrisDe, registrarBienvenida, seguirBienvenida } from '#notify/bienvenida'
import { conectorAdmite } from '#integraciones/iris/configuracion'
import type { CanalNotificacion } from '#shared/eventos'
import { servicioEliminado } from '#notify/eliminados'
import { renderizar } from '#notify/plantillas'
import { CONTRATO_ENTREGA_AUTO, decidirEntregaIris, type AvisoIrisGuardado } from '#notify/entrega_iris'
import {
    bajaIris,
    bajaWhatsapp,
    destinoWhatsapp,
    esCodigoIris,
    estadoConectorWhatsapp,
    nacioEnIris,
    variablesParaIris,
    type EstadoWhatsapp,
} from '#notify/whatsapp'

export interface EntradaProgramar {
    /** `outbox:<id>` para eventos; otro prefijo para recordatorios */
    origen: string
    /** evento de la plantilla (`factura.emitida`, `recordatorio.1`…) */
    evento: string
    payload: Record<string, unknown>
    /** instante ISO con el que se calculan días al vencimiento (por defecto, ahora) */
    ahora?: string
    /** solo estos canales (reenvío de la bienvenida, §12.5); sin él, todos los que sirvan */
    canales?: CanalNotificacion[]
}

export interface ResultadoProgramar {
    /** destinatario principal del evento (en `pago.registrado`, el pagador) */
    clienteId: number | null
    envios: EnvioCreado[]
    /** ids en `encolado` que hay que poner en la cola (nuevos o pendientes de una entrega anterior) */
    encolar: number[]
}

/** Canal elegido con las variables de su envío (WhatsApp suma `iris`). */
type EleccionWhatsapp = EleccionCanal & { variables: Variables }

/** Un aviso a un cliente: la plantilla (`evento`) y el payload con el que se arman las variables. */
interface Aviso {
    clienteId: number
    evento: string
    payload: Record<string, unknown>
    /** avisos de soporte con `aviso_por_correo`: Iris ya mandó el correo (`soporte.ts`) */
    sinCorreo?: boolean
}

/** Desde esta versión del contrato Iris la bienvenida por WhatsApp es `bienvenida_servicio` (§12.5). */
const CONTRATO_BIENVENIDA_SERVICIO = '0.9.0'

/** Evento interno del reenvío de la bienvenida (lo emite `ReenviarBienvenida`). */
export const EVENTO_BIENVENIDA_SOLICITADA = 'servicio.bienvenida_solicitada'

/**
 * Decide a quién, por qué canal y con qué texto se notifica un evento, y lo registra en
 * `notify.envios` como `encolado`. No envía: el worker lo hace con `EnviarNotificacion`.
 *
 * - Idempotente por `origen` + cliente: si el evento llega dos veces no se crea otro envío; se
 *   devuelven los que sigan `encolado` para volver a encolarlos (la cola deduplica por id).
 * - Canales: todos los que el cliente tiene disponibles (correo y Telegram), el preferido primero
 *   (`elegirCanales`). Un envío por canal.
 * - Sin plantilla activa para el evento: no hace nada (el evento no se notifica).
 * - Hay plantilla pero el cliente no tiene destino en ningún canal: registra un envío `fallido`
 *   ("sin destino") para que se vea en el panel y emite `notificacion.enviada` con estado fallido.
 * - Configuración (`configuracion.ts`): la de la empresa del evento (`empresaDelEvento`) si tiene
 *   la suya, si no la global. Telegram sale por el bot de esa configuración y solo si el cliente
 *   lo tiene vinculado (`telegram/vinculos.ts`); si no, el aviso va por los demás canales. Un canal o un tipo de aviso apagado no se envía: queda un envío `omitido` con el
 *   motivo (sin `notificacion.enviada`).
 * - `pago.registrado` (`avisos_pago.ts`): el pagador recibe un solo aviso por pago. Si el pago
 *   salió de aprobar un comprobante, el aviso es el de `comprobante.aprobado` y aquí se omite.
 *   Cada dueño de factura distinto del pagador (`clientes[]`) recibe `pago.registrado.tercero`.
 * - Cobro repartido (multiempresa): un cobro de caja con facturas de varias empresas llega como un
 *   `pago.registrado` por empresa con el mismo `cobro_id`. Decisión de A6: **un aviso por
 *   empresa** (cada pago es de un NIT distinto, con su marca, su configuración y su bot); la
 *   plantilla dice que es parte de un cobro mayor con `{{#cobro.repartido}}` (`variables.ts`).
 *   Idempotente igual que cualquier evento: por `origen` (`outbox:<id>`) + cliente y por `pago_id`.
 * - Servicio `pendiente_instalacion` (`instalacion.ts`): sin `factura.vencida` ni recordatorios, y
 *   al activar la instalación, la bienvenida (`servicio.instalacion_activada`) en vez de «servicio
 *   reactivado».
 * - Servicio eliminado (`eliminados.ts`): un `servicio.*` atrasado de un servicio que ya no existe
 *   no se avisa (ni error ni envío).
 * - Lealtad (`lealtad.ts`): `lealtad.referido_calificado` va al referidor; el
 *   `lealtad.puntos_acumulados` del crédito del referidor no se avisa (ya lo dice el del referido).
 * - WhatsApp por Iris (`whatsapp.ts`, contrato Iris 0.6.0 §6): solo con el interruptor encendido y
 *   sin baja del cliente; el cuerpo es el código de la plantilla de Iris y las variables de Iris
 *   quedan fijas en el envío (`variables.iris`). Sin conector o con contrato < 0.6.0: `omitido`.
 * - Lo que nace en Iris (comprobantes, su pago, promesas y la reactivación que traen) no se avisa
 *   por ningún canal: ya lo contestó Iris en la conversación (`nacioEnIris`, decisión del PM).
 */
export default class ProgramarNotificacion extends DomainAction<EntradaProgramar, ResultadoProgramar> {
    readonly nombre = 'notificaciones.programar'

    protected async handle(input: EntradaProgramar, t: Transaccion): Promise<ResultadoProgramar> {
        // `lealtad.referido_calificado` va al referidor, no al referido (`lealtad.ts`)
        let payload = payloadDelAviso(input.evento, input.payload)
        let eventoAviso = input.evento
        let origen = input.origen
        let canalesPedidos = input.canales
        // Reenvío de la bienvenida (`ReenviarBienvenida`, §12.5): la bienvenida por los canales pedidos,
        // con el origen de envíos que ya registró la acción
        if (input.evento === EVENTO_BIENVENIDA_SOLICITADA) {
            if (typeof payload.origen_envios !== 'string') return { clienteId: null, envios: [], encolar: [] }
            origen = payload.origen_envios
            eventoAviso = EVENTO_BIENVENIDA
            if (Array.isArray(payload.canales)) canalesPedidos = payload.canales as CanalNotificacion[]
        }
        // Avisos de soporte de Iris (`soporte.ts`, contrato 0.9.0 §6.6)
        const soporte = esEventoSoporte(input.evento) ? avisoDeSoporte(input.evento, payload) : null
        if (esEventoSoporte(input.evento)) {
            if (!soporte) return { clienteId: null, envios: [], encolar: [] }
            eventoAviso = soporte.evento
            payload = soporte.payload
        }
        // Avisos al titular (`contactos.ts`): contacto agregado, servicio a su nombre, intento de recuperación
        if ((EVENTOS_AVISO_TITULAR as readonly string[]).includes(input.evento)) {
            const titular = await avisoAlTitular(t.trx, input.evento, payload)
            if (!titular) return { clienteId: null, envios: [], encolar: [] }
            eventoAviso = titular.evento
            payload = titular.payload
        }
        // Servicio eliminado (`contratos/eliminar.md`): nada que avisar sobre él
        if (await servicioEliminado(t.trx, input.evento, payload)) {
            return { clienteId: null, envios: [], encolar: [] }
        }
        // Nació en Iris: Iris ya avisó en la conversación (contrato Iris 0.6.0 §7, PM 9.2.2)
        if (nacioEnIris(payload)) {
            return { clienteId: null, envios: [], encolar: [] }
        }
        // Servicio pendiente de instalación: sin mora ni recordatorios (`#notify/instalacion`)
        if (await avisoNoAplicaPorInstalacion(t.trx, input.evento, payload)) {
            return { clienteId: null, envios: [], encolar: [] }
        }
        const clienteId = await resolverCliente(t.trx, payload)
        if (!clienteId) return { clienteId: null, envios: [], encolar: [] }
        // Auditoría: la empresa del evento (la del pago, la factura, el servicio…), no la activa
        const empresaEvento = await empresaDelEvento(t.trx, payload)
        if (empresaEvento !== null) t.fijarEmpresa(empresaEvento)

        const ahora = input.ahora ? DateTime.fromISO(input.ahora, { zone: 'utc' }) : DateTime.utc()
        // Respuesta masiva de soporte: un solo aviso por cliente en la ventana (`soporte.ts`)
        if (soporte?.masivo) {
            const masivo = await origenMasivo(t.trx, origen, clienteId, ahora)
            if (!masivo) return { clienteId: null, envios: [], encolar: [] }
            origen = masivo
        }

        // La activación de la instalación se avisa con la bienvenida (`instalacion.ts`)
        const avisos: Aviso[] = [
            {
                clienteId,
                evento: eventoDelAviso(eventoAviso, payload),
                payload,
                sinCorreo: soporte?.sinCorreo ?? false,
            },
        ]
        // Bienvenida con seguimiento (`bienvenida.ts`, contrato Iris 0.9.0 §12.5)
        const servicioBienvenida = Number(payload.servicio_id)
        const esBienvenida =
            avisos[0]!.evento === EVENTO_BIENVENIDA && Number.isSafeInteger(servicioBienvenida)
        if (esBienvenida) {
            const origenIris = origenIrisDe(payload)
            await registrarBienvenida(t.trx, {
                origen,
                servicioId: servicioBienvenida,
                empresaId: empresaEvento,
                clienteId,
                origenTipo: origenIris ? 'iris_orden' : null,
                origenId: origenIris?.id ?? null,
                reenvio: false,
                canales: (canalesPedidos as never) ?? null,
                requestId: t.ctx.requestId,
            })
        }
        if (input.evento === 'pago.registrado') {
            for (const tercero of tercerosDelPago(input.payload, clienteId)) {
                avisos.push({
                    clienteId: tercero,
                    evento: EVENTO_PAGO_TERCERO,
                    payload: { ...payload, cliente_id: tercero, pagador_id: clienteId },
                })
            }
        }

        await bloquearOrigen(t.trx, origen)

        let principal: number | null = null
        const envios: EnvioCreado[] = []
        for (const aviso of avisos) {
            const programados = await this.programar(t, origen, aviso, ahora, canalesPedidos)
            if (programados === null) continue
            if (principal === null && aviso.clienteId === clienteId) {
                principal = clienteId
                t.fijarEntidad('cliente', clienteId)
            }
            envios.push(...programados)
        }
        // Avisos de cobro también a los contactos con `avisos` (contrato Iris 0.10.0 §3.5, A42)
        const principalAviso = avisos[0]!
        // 0.15.0 (C13, C2): con `auto` los contactos reciben solo por WhatsApp, y eso lo hace Iris con el
        // permiso de cada número: Argos no les manda su correo ni su Telegram
        if (
            principal !== null &&
            esAvisoDeCobro(principalAviso.evento, payload) &&
            !(await this.avisoAuto(t, origen, clienteId))
        ) {
            const servicioId = await this.servicioDelAviso(t, payload)
            for (const contacto of await contactosConAvisos(t.trx, clienteId, servicioId)) {
                envios.push(...(await this.programarContacto(t, origen, principalAviso, contacto, ahora)))
            }
        }
        if (esBienvenida) await seguirBienvenida(t, origen)
        return {
            clienteId: principal,
            envios,
            encolar: envios.filter((e) => e.estado === 'encolado').map((e) => e.id),
        }
    }

    /** Envíos de un aviso, o `null` si el aviso no corresponde (sin plantilla, cliente o ya cubierto). */
    private async programar(
        t: Transaccion,
        origen: string,
        aviso: Aviso,
        ahora: DateTime,
        canales?: CanalNotificacion[],
    ): Promise<EnvioCreado[] | null> {
        const plantillas = await plantillasActivas(t.trx, aviso.evento)
        // Iris ya mandó el correo (soporte) o el reenvío pidió solo algunos canales
        if (aviso.sinCorreo) plantillas.delete('correo')
        if (canales) {
            for (const canal of [...plantillas.keys()]) if (!canales.includes(canal)) plantillas.delete(canal)
        }
        if (plantillas.size === 0) return null

        const existentes = await enviosExistentes(t.trx, origen, aviso.clienteId)
        if (existentes.length > 0) return existentes

        // Lealtad: el crédito del referidor lo avisa `lealtad.referido_calificado` (`lealtad.ts`)
        if (await avisoCubierto(t.trx, aviso.evento, aviso.payload)) return null

        // Un solo aviso de pago por pago y cliente (pago.registrado o comprobante.aprobado)
        if (EVENTOS_AVISO_PAGO.has(aviso.evento)) {
            const pagoId = await bloquearAvisoDePago(t.trx, aviso.payload)
            if (pagoId !== null) {
                if (aviso.evento === 'pago.registrado' && (await pagoCubiertoPorComprobante(t.trx, pagoId))) {
                    return null
                }
                if (await avisoDePagoYaProgramado(t.trx, pagoId, aviso.clienteId, origen)) return null
            }
        }

        const destinatario = await cargarDestinatario(t.trx, aviso.clienteId)
        if (!destinatario) return null

        const empresaId = await empresaDelEvento(t.trx, aviso.payload)
        const config = await configPara(empresaId)
        // WhatsApp apagado: su plantilla no cuenta (sin ella, un aviso solo de WhatsApp no deja nada)
        if (!config.whatsapp.activo) plantillas.delete('whatsapp')
        if (plantillas.size === 0) return null
        // Telegram por empresa: el chat que el bot de esta configuración tiene vinculado (o ninguno)
        destinatario.telegramChatId = await chatTelegramPara(t.trx, aviso.clienteId, config)
        // WhatsApp por Iris: solo con el canal encendido y sin baja del cliente (`whatsapp.ts`)
        let conector: EstadoWhatsapp | null = null
        if (plantillas.has('whatsapp')) {
            if (!(await bajaWhatsapp(t.trx, aviso.clienteId))) {
                destinatario.whatsapp = destinoWhatsapp(aviso.clienteId)
                conector = await estadoConectorWhatsapp(t.trx)
            }
        }
        const variables = await construirVariables(t.trx, aviso.evento, aviso.payload, destinatario, ahora)
        // sin respaldo por correo (`EnviarNotificacion`): Iris ya lo mandó
        if (aviso.sinCorreo) variables.sin_correo = true
        const elegidos: EleccionWhatsapp[] = []
        for (const eleccion of elegirCanales(destinatario, plantillas, config, aviso.evento)) {
            if (eleccion.canal !== 'whatsapp') {
                elegidos.push({ ...eleccion, variables })
                continue
            }
            const preparada = await this.prepararWhatsapp(
                t,
                eleccion,
                variables,
                conector,
                aviso.payload,
                empresaId,
            )
            if (preparada) elegidos.push(preparada)
        }

        await this.entregaIris(t, elegidos, aviso.clienteId, empresaId)

        if (elegidos.length === 0) {
            // soporte sin correo: que el cliente no tenga otro canal no es una falla (Iris ya avisó)
            if (aviso.sinCorreo) return null
            const canal = destinatario.canalPreferido
            const plantilla =
                (canal !== 'whatsapp' ? plantillas.get(canal) : undefined) ??
                plantillas.get('correo') ??
                [...plantillas.values()][0]!
            const envio = await crearEnvio(t.trx, {
                origen,
                evento: aviso.evento,
                clienteId: aviso.clienteId,
                canal: plantilla.canal,
                destino: '-',
                variables,
                plantilla,
                requestId: t.ctx.requestId,
                error: 'El cliente no tiene destino en su canal preferido ni correo',
                empresaId,
            })
            if (envio.nuevo) {
                await t.emit('notificacion.enviada', {
                    cliente_id: aviso.clienteId,
                    canal: plantilla.canal,
                    evento_origen: aviso.evento,
                    estado: 'fallido',
                })
            }
            return [envio]
        }

        const envios: EnvioCreado[] = []
        for (const eleccion of elegidos) {
            envios.push(
                await crearEnvio(t.trx, {
                    origen,
                    evento: aviso.evento,
                    clienteId: aviso.clienteId,
                    canal: eleccion.canal,
                    destino: eleccion.destino,
                    variables: eleccion.variables,
                    plantilla: eleccion.plantilla,
                    requestId: t.ctx.requestId,
                    omitido: eleccion.omitido,
                    empresaId,
                }),
            )
        }
        return envios
    }

    /**
     * Contrato Iris 0.15.0 §13.3 (bloque C), sobre las elecciones ya hechas:
     * - Bajas de correo y Telegram informadas por Iris (C3): Argos las respeta cuando envía él (`omitido`).
     * - Con `auto` (`decidirEntregaIris`): el envío de WhatsApp pasa a `canal_preferido: "auto"` con
     *   `canales_permitidos` y se quitan los envíos propios de Argos por esos canales (no sale dos veces).
     * - Un código que Iris no declara: el WhatsApp queda `omitido` con el motivo y el resto sale de Argos.
     */
    private async entregaIris(
        t: Transaccion,
        elegidos: EleccionWhatsapp[],
        clienteId: number,
        empresaId: number | null,
    ): Promise<void> {
        for (const e of elegidos) {
            if ((e.canal === 'correo' || e.canal === 'telegram') && !e.omitido) {
                if (await bajaIris(t.trx, clienteId, e.canal)) {
                    e.omitido = `${e.canal}: baja informada por Iris`
                }
            }
        }
        const wa = elegidos.find((e) => e.canal === 'whatsapp' && !e.omitido)
        const iris = wa?.variables.iris as AvisoIrisGuardado | undefined
        if (!wa || !iris || !esCodigoIris(iris.plantilla)) return
        const paso = elegidos.filter((e) => !e.omitido).map((e) => e.canal)
        const decision = await decidirEntregaIris(t.trx, empresaId, iris.plantilla, paso)
        if (decision.modo === 'no') {
            wa.omitido = decision.motivo
            return
        }
        if (decision.modo === 'whatsapp') return
        wa.variables = {
            ...wa.variables,
            iris: { ...iris, canal_preferido: 'auto', canales_permitidos: decision.canales_permitidos },
        }
        for (let i = elegidos.length - 1; i >= 0; i--) {
            const e = elegidos[i]!
            if (e !== wa && decision.canales_permitidos.includes(e.canal)) elegidos.splice(i, 1)
        }
    }

    /** ¿El aviso al titular salió a Iris con `canal_preferido: "auto"` (0.15.0 §13.3)? */
    private async avisoAuto(t: Transaccion, origen: string, clienteId: number): Promise<boolean> {
        const fila = await t.trx
            .from('notify.envios')
            .where('origen', origen)
            .where('cliente_id', clienteId)
            .whereRaw(`variables->'iris'->>'canal_preferido' = 'auto'`)
            .select('id')
            .first()
        return Boolean(fila)
    }

    private async servicioDelAviso(t: Transaccion, payload: Record<string, unknown>): Promise<number | null> {
        const directo = Number(payload.servicio_id)
        if (Number.isSafeInteger(directo) && directo > 0) return directo
        const facturaId = Number(payload.factura_id)
        if (!Number.isSafeInteger(facturaId) || facturaId <= 0) return null
        const fila = (await t.trx
            .from('billing.facturas')
            .where('id', facturaId)
            .select('servicio_id')
            .first()) as {
            servicio_id: number | null
        } | null
        return fila?.servicio_id ? Number(fila.servicio_id) : null
    }

    /**
     * El aviso de cobro a un contacto del titular: por correo o Telegram, si el contacto tiene ese
     * destino (WhatsApp no: lo reparte Iris con el permiso de cada número). Origen propio
     * (`<origen>:contacto:<id>`, idempotente igual que el del titular), `cliente_id` del titular y
     * `{{cliente.nombre}}` = el nombre del contacto; `{{titular.nombre}}` el del titular. Sin
     * respaldo por correo hacia el titular (`EnviarNotificacion`).
     */
    private async programarContacto(
        t: Transaccion,
        origen: string,
        aviso: Aviso,
        contacto: ContactoAviso,
        ahora: DateTime,
    ): Promise<EnvioCreado[]> {
        if (!contacto.email && !contacto.telegram_chat_id) return []
        const plantillas = await plantillasActivas(t.trx, aviso.evento)
        plantillas.delete('whatsapp')
        if (plantillas.size === 0) return []
        const origenContacto = `${origen}:contacto:${contacto.contacto_id}`
        const existentes = await enviosExistentes(t.trx, origenContacto, aviso.clienteId)
        if (existentes.length > 0) return existentes
        const titular = await cargarDestinatario(t.trx, aviso.clienteId)
        if (!titular) return []
        const empresaId = await empresaDelEvento(t.trx, aviso.payload)
        const config = await configPara(empresaId)
        const destinatario: Destinatario = {
            ...titular,
            nombre: contacto.nombre,
            email: contacto.email ?? null,
            telegramChatId: contacto.telegram_chat_id ?? null,
            canalPreferido: 'correo',
            whatsapp: null,
        }
        const variables = await construirVariables(t.trx, aviso.evento, aviso.payload, destinatario, ahora)
        variables.titular = { id: titular.clienteId, nombre: titular.nombre }
        variables.contacto = {
            id: contacto.contacto_id,
            nombre: contacto.nombre,
            relacion: contacto.relacion,
        }
        const envios: EnvioCreado[] = []
        for (const eleccion of elegirCanales(destinatario, plantillas, config, aviso.evento)) {
            envios.push(
                await crearEnvio(t.trx, {
                    origen: origenContacto,
                    evento: aviso.evento,
                    clienteId: aviso.clienteId,
                    canal: eleccion.canal,
                    destino: eleccion.destino,
                    variables,
                    plantilla: eleccion.plantilla,
                    requestId: t.ctx.requestId,
                    omitido: eleccion.omitido,
                    empresaId,
                }),
            )
        }
        return envios
    }

    /**
     * El envío por WhatsApp de un aviso: el código de Iris que da la plantilla y sus variables
     * cerradas, guardadas en `variables.iris`. null si el aviso no va por WhatsApp (la plantilla da
     * vacío). `omitido` si el código no es de Iris, faltan datos o el conector no lo permite.
     */
    private async prepararWhatsapp(
        t: Transaccion,
        eleccion: EleccionCanal,
        variables: Variables,
        conector: EstadoWhatsapp | null,
        payload: Record<string, unknown>,
        empresaId: number | null,
    ): Promise<EleccionWhatsapp | null> {
        let codigo = renderizar(eleccion.plantilla.cuerpo, variables).trim()
        if (codigo === '') return null
        // 0.9.0 §12.5: con un Iris ≥ 0.9.0 la bienvenida es `bienvenida_servicio`, con `origen`
        let origenIris: ReturnType<typeof origenIrisDe> = null
        // 0.14.3 §4.3: con un Iris ≥ 0.14.3, solo si la empresa tiene la marca `bienvenida`
        if (
            codigo === 'bienvenida' &&
            (await conectorAdmite(CONTRATO_BIENVENIDA_SERVICIO, t.trx)) &&
            (!(await conectorAdmite(CONTRATO_CAPACIDADES_EQUIPOS, t.trx)) ||
                (empresaId !== null && (await tieneCapacidad(empresaId, 'bienvenida', t.trx))))
        ) {
            codigo = 'bienvenida_servicio'
            origenIris = origenIrisDe(payload)
        }
        const plantilla = { ...eleccion.plantilla, asunto: null, cuerpo: codigo }
        if (!esCodigoIris(codigo)) {
            return {
                ...eleccion,
                plantilla,
                variables,
                omitido:
                    eleccion.omitido ??
                    `WhatsApp: «${codigo.slice(0, 60)}» no es un código de plantilla de Iris`,
            }
        }
        const iris = await variablesParaIris(t.trx, codigo, variables)
        let omitido = eleccion.omitido ?? (conector && !conector.disponible ? conector.motivo : null)
        if (!omitido && !iris) omitido = `WhatsApp: faltan datos para la plantilla ${codigo} de Iris`
        // 0.15.0 §13.3: `suscripcion_id` y `recordatorio` opcionales, solo a un Iris que los conoce
        const extras: Partial<AvisoIrisGuardado> = {}
        if (await conectorAdmite(CONTRATO_ENTREGA_AUTO, t.trx)) {
            const suscripcionId = Number(payload.suscripcion_id)
            if (Number.isSafeInteger(suscripcionId) && suscripcionId > 0) {
                extras.suscripcion_id = suscripcionId
            }
            const orden = Number(payload.orden)
            if (
                eleccion.plantilla.evento.startsWith('recordatorio.') &&
                Number.isInteger(orden) &&
                orden > 0
            ) {
                const disparador =
                    typeof payload.disparador === 'string' &&
                    ['vencimiento', 'corte_proximo', 'promesa_por_vencer'].includes(payload.disparador)
                        ? payload.disparador
                        : 'vencimiento'
                extras.recordatorio = { disparador, orden }
            }
        }
        const guardado: AvisoIrisGuardado = {
            plantilla: codigo,
            variables: iris ?? {},
            ...(origenIris ? { origen: origenIris } : {}),
            ...extras,
        }
        return {
            ...eleccion,
            plantilla,
            variables: { ...variables, iris: guardado },
            omitido,
        }
    }
}
