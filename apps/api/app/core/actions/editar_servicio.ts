import { exigirSinNuncaObligatoria } from '#fiscal/fel/configuracion'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { exigirPppoeAdmitido } from '#network/modo_seguridad'
import { cifrar } from '#shared/cifrado'
import { actualizarConVersion, verificarVersion } from '#shared/version'
import type { CatalogoEventos } from '#shared/eventos'
import { obtenerImplementacionPlan } from '#network/actions/obtener_implementacion_plan'
import { exigirPlanIptvSincronizado } from '#core/iptv'
import { verServicio, type ModoIpv6, type ServicioVista, type TipoConexion } from '#core/consultas/servicios'
import { exigirReferencia, exigirUserPppLibre } from '#core/actions/crear_servicio'
import {
    asignacionesVigentes,
    generarPassPpp,
    generarUserPpp,
    liberarAsignaciones,
    modoIpv6PorDefecto,
    modoIpv6PorRadius,
    reconciliarAsignaciones,
    requiereIpPublica,
    validarModoIpv6,
    validarTipoConexion,
} from '#core/asignaciones_servicio'
import { refrescarAaaAlConfirmar, type ObjetivoAaa } from '#core/aaa'
import {
    CAMPOS_QUE_AFECTAN_CORTE,
    guardarExcepciones,
    paraAuditoriaServicio,
    validarExcepciones,
} from '#core/excepciones_servicio'
import { registrarTramo } from '#network/historial'
import EvaluarEstadoServicio from '#billing/actions/evaluar_estado_servicio'
import { planTemporalActivo } from '#core/planes_temporales'
import { reconciliarIncluidos } from '#core/adicionales'
import { advertenciasServicio } from '#network/tipos_plan'
import type { ServicioConAdvertencias } from '#core/actions/crear_servicio'
import { capacidadesDe, type ComponenteServicio, type TipoServicio } from '#core/tipos_servicio'
import { telefonoParaGuardar } from '#core/telefonos'
import { leerServidorServicio, resolverServidorServicio } from '#network/red_acceso/servicio'
import { exigirPuntoServicio, puntoIpam } from '#network/red_acceso/puntos_acceso'
import { exigirTipoDelRouter, tipoConexionRouter } from '#network/tipo_conexion_router'

export interface EntradaEditarServicio {
    id: number
    version: number
    router_id?: number
    plan_id?: number
    /**
     * Opcional: el tipo es el del plan. Pasar a un plan de otro tipo exige mandarlo igual al del plan
     * nuevo (422 `tipo_servicio_distinto` si falta o no coincide); emite `servicio.config_cambiada` con
     * `tipo_servicio`.
     */
    tipo_servicio?: TipoServicio
    /** televisores o decodificadores (informativo) */
    puntos?: number | null
    plantilla_facturacion_id?: number | null
    tipo_conexion?: TipoConexion
    amarre_ip_mac?: boolean
    /**
     * Usuario PPPoE: al pasar a `pppoe` (si no viene se genera) o para cambiarlo en un `pppoe` (409
     * `user_ppp_duplicado` si ya existe). Cambiar `user_ppp` o `pass_ppp` emite `servicio.config_cambiada`
     * con `credenciales` (sin valores).
     */
    user_ppp?: string
    pass_ppp?: string
    mac?: string | null
    /** nombre del servicio (A45); el `codigo` es inmutable */
    nombre?: string | null
    direccion?: string | null
    /** cómo llegar, texto libre (pedido A12 de Iris) */
    referencia?: string | null
    /** contacto en sitio (pedido A13); el teléfono se valida y normaliza solo si cambia */
    contacto_nombre?: string | null
    contacto_telefono?: string | null
    coordenadas?: string | null
    fecha_instalacion?: string | null
    costo_override?: string | null
    excluir_firewall?: boolean
    /**
     * IPv4 fija nueva. `null` (solo `pppoe`) la quita: se libera en IPAM y el servicio toma su IP del
     * pool (Framed-Pool del plan o el del perfil PPP); las ediciones siguientes no la vuelven a fijar.
     * En `ip_estatica`/`dhcp_fija` la IPv4 es obligatoria: `null` → 422 en `ipv4`.
     */
    ipv4?: string | null
    /**
     * Servidor PPPoE (`contratos/red-acceso.md` §3). Ausente: se conserva, salvo al cambiar de router o
     * pasar a PPPoE, donde se deriva de la red (varios candidatos → 422 `servidor_pppoe_requerido`).
     */
    servidor_pppoe_id?: number | null
    /**
     * Punto de acceso (puerto PON o antena, `contratos/antenas.md` §3); `null` lo quita. Ausente: se
     * conserva, salvo al cambiar de router a uno que no es el del punto (se quita solo). Cambiarlo emite
     * `servicio.config_cambiada` con `punto_acceso`, y con `ips` si la IP tuvo que pasar al rango nuevo.
     */
    punto_acceso_id?: number | null
    ipv6_modo?: ModoIpv6
    ipv6_duid?: string | null
    prefijo_delegado_v6?: string
    /** `{ campo: valor }`; `null` borra la excepción, un campo ausente no se toca */
    excepciones?: Record<string, unknown>
    /**
     * Solo interno (`routers.unir`, nunca por la API): el router nuevo es el mismo equipo que el
     * anterior y sus redes y pools ya pasaron a él. Conserva las asignaciones tal cual y el evento
     * sale con `motivo: 'union_routers'` (`contratos/routers.md`).
     */
    mismo_equipo?: boolean
    /**
     * Solo interno (`servicios.cambiar_plan_pendiente`, contrato Iris 0.10.0 §3.4.5): la orden de Iris
     * que pidió el cambio; va en `servicio.config_cambiada` (`origen_tipo`/`origen_id`).
     */
    origen?: { origen_tipo: string; origen_id: string }
}

type CampoConfig = CatalogoEventos['servicio.config_cambiada']['campos'][number]
type CampoDatos = CatalogoEventos['servicio.datos_cambiados']['campos'][number]

/** Datos de ubicación y contacto que emiten `servicio.datos_cambiados` (pedidos A10, A12, A13). */
export const CAMPOS_DATOS_SERVICIO = [
    'nombre',
    'direccion',
    'coordenadas',
    'referencia',
    'contacto_nombre',
    'contacto_telefono',
] as const satisfies readonly CampoDatos[]

/**
 * Tipo de conexión que queda (`contratos/tipo-conexion-router.md`; el tipo lo define el router):
 * - al cambiar de router, el del router destino (otro `tipo_conexion` → 422 `tipo_conexion_del_router`);
 * - en el mismo router, el que tiene (un servicio anterior a la regla que difiere se queda así) o el del
 *   router si se pide pasar a él; cualquier otro → 422 `tipo_conexion_del_router`;
 * - `routers.unir` (`mismoEquipo`) conserva el suyo: es el mismo MikroTik.
 */
async function tipoEfectivo(
    t: Transaccion,
    antes: ServicioVista,
    routerId: number,
    pedido: TipoConexion | undefined,
    mismoEquipo: boolean | undefined,
): Promise<TipoConexion> {
    if (mismoEquipo) return pedido ?? antes.tipo_conexion
    const delRouter = (await tipoConexionRouter(t.trx, routerId)) ?? antes.tipo_conexion
    if (routerId !== antes.router_id) {
        exigirTipoDelRouter(delRouter, pedido)
        return delRouter
    }
    if (pedido === undefined || pedido === antes.tipo_conexion) return antes.tipo_conexion
    exigirTipoDelRouter(delRouter, pedido)
    return pedido
}

/**
 * IP pública pendiente (decisión del PM, 3 dic 2026): si el cambio de router dejó al servicio sin IP
 * pública en el router nuevo, marca `ip_publica_pendiente_desde` (devuelve true si es nuevo: hay que
 * avisar). Si ya tiene una IP pública de una red de su router, la marca se quita. Lo audita el diff.
 */
async function marcarIpPublicaPendiente(
    t: Transaccion,
    id: number,
    antes: ServicioVista,
    routerId: number,
    asignaciones: { ipv4: string | null; ip_publica_pendiente?: boolean },
): Promise<boolean> {
    if (asignaciones.ip_publica_pendiente) {
        if (antes.ip_publica_pendiente_desde !== null) return false
        await t.trx
            .from('core.servicios')
            .where('id', id)
            .update({ ip_publica_pendiente_desde: t.trx.knexRawQuery('now()') } as Record<string, unknown>)
        return true
    }
    if (antes.ip_publica_pendiente_desde === null || asignaciones.ipv4 === null) return false
    const publicaDelRouter = await t.trx
        .from('network.ipv4_asignaciones as a')
        .join('network.redes_ipv4 as r', 'r.id', 'a.red_id')
        .where('a.servicio_id', id)
        .whereNull('a.fin')
        .where('r.publica', true)
        .where('r.router_id', routerId)
        .first()
    if (publicaDelRouter) {
        await t.trx.from('core.servicios').where('id', id).update({ ip_publica_pendiente_desde: null })
    }
    return false
}

/**
 * Edita un servicio (control optimista por `version`: la segunda sesión con la misma versión
 * recibe 409). Cambiar router, plan, IP o modo IPv6 reconcilia las asignaciones y emite
 * `servicio.config_cambiada` (con los campos afectados) y, si cambiaron IPs o prefijos,
 * `asignacion.cambiada`. El estado no se edita aquí: tiene sus acciones propias.
 *
 * Cambiar `tipo_conexion` (`contratos/routeros.md`) es una edición más con diff y emite
 * `servicio.config_cambiada` con `tipo_conexion`. Solo hacia el tipo del router (`tipoEfectivo`); al
 * moverlo de router adopta el del destino (dhcp_fija exige MAC; a pppoe se generan credenciales):
 * - a `pppoe`: genera `user_ppp`/`pass_ppp` si no vienen;
 * - desde `pppoe`: borra las credenciales y escribe la lápida en `aaa:user:<user_ppp viejo>`;
 *   los modos IPv6 por RADIUS pasan a `ninguno` si no se pidió otro modo.
 * Cambiar `mac` o `amarre_ip_mac` emite `servicio.config_cambiada` con ese campo (lease y ARP).
 * Si cambia el precio efectivo (`precio_mensual`: `costo_override` o el plan), `campos` lleva
 * además `precio` (contrato Iris 0.8.0; sin valores, Iris relee el servicio). Solo `precio` no abre
 * un tramo en `asignaciones_historial`.
 *
 * Cambiar `direccion`, `coordenadas`, `referencia`, `contacto_nombre` o `contacto_telefono` (pedidos
 * A10, A12 y A13 de Iris) emite `servicio.datos_cambiados` con `campos[]` (solo nombres, nunca
 * valores), aparte de `servicio.config_cambiada`: no cambian nada en la red y así ningún consumidor
 * de red reacciona por ellos. `contacto_telefono` se valida y normaliza solo si cambia
 * (`#core/telefonos`).
 *
 * `excepciones` (tarea 11) se valida con `validarExcepcion` de A3 y se guarda en
 * `core.servicios_excepciones` con diff por campo (`excepcion_<campo>`). Si cambia una que afecta
 * el corte (`facturas_para_limitar`, `facturas_para_cortar`, `reglas_promesa`), se llama
 * `EvaluarEstadoServicio` anidada: A3 decide si el estado cambia, A1 no.
 *
 * Con un plan temporal activo (lealtad) el `plan_id` del servicio es el temporal: cambiarlo responde
 * 409 `plan_temporal_activo` (primero se cancela con `servicios.cancelar_plan_temporal`).
 *
 * Cambiar de plan reconcilia los adicionales `incluido` con los del plan nuevo
 * (`reconciliarIncluidos`): los que el plan nuevo no trae se dan de baja, los que faltan se agregan;
 * `cortesia` y `cobrado` se conservan (`contratos/adicionales.md`).
 */
export default class EditarServicio extends DomainAction<EntradaEditarServicio, ServicioConAdvertencias> {
    readonly nombre = 'servicios.editar'

    protected async handle(input: EntradaEditarServicio, t: Transaccion): Promise<ServicioConAdvertencias> {
        const {
            id,
            version,
            ipv4,
            prefijo_delegado_v6: prefijoEstatico,
            pass_ppp: passPpp,
            user_ppp: userPppEntrada,
            excepciones: excepcionesEntrada,
            mismo_equipo: mismoEquipo,
            origen,
            servidor_pppoe_id: servidorEntrada,
            punto_acceso_id: puntoEntrada,
            tipo_servicio: tipoPedido,
            ...datos
        } = input
        t.fijarEntidad('servicio', id)
        const antes = await verServicio(id, t.trx)
        t.fijarEmpresa(antes.empresa_id)
        if (antes.estado === 'retirado') {
            throw new ReglaNegocio('El servicio está retirado: no se edita', 'servicio_retirado')
        }
        // 409 antes de validar: el teléfono de contacto se valida contra lo guardado en esa versión
        verificarVersion('core.servicios', id, antes.version, version)

        const planId = datos.plan_id ?? antes.plan_id
        if (datos.plan_id !== undefined) await exigirReferencia(t, 'network.planes', planId, 'plan_id')
        // T2 (`contratos/tipos-servicio.md` §3): el plan de destino decide si hay router
        const destino = (await t.trx
            .from('network.planes')
            .where('id', planId)
            .select('id', 'nombre', 'activo', 'tipo_servicio', 'componentes')
            .firstOrFail()) as PlanSinRouter
        if (!capacidadesDe(destino.tipo_servicio, destino.componentes).requiereRouter) {
            return this.editarComoCable(input, antes, destino, t)
        }
        // salir de cable: se pide router y se asigna IP como en el alta
        if (antes.router_id === null && (datos.router_id === undefined || datos.router_id === null)) {
            throw new ValidacionFallida([
                {
                    field: 'router_id',
                    message: `El plan ${destino.nombre} usa router: indica el router del servicio`,
                    rule: 'required',
                },
            ])
        }
        const routerId: number = datos.router_id ?? antes.router_id!
        if (datos.router_id !== undefined && datos.router_id !== antes.router_id) {
            const router = (await t.trx
                .from('network.routers')
                .where('id', routerId)
                .select('activo')
                .first()) as {
                activo: boolean
            } | null
            if (!router) {
                throw new ValidacionFallida([
                    { field: 'router_id', message: 'El router no existe', rule: 'exists' },
                ])
            }
            if (!router.activo) throw new ReglaNegocio('El router está desactivado', 'router_inactivo')
        }
        if (planId !== antes.plan_id) {
            const temporal = await planTemporalActivo(id, t.trx)
            if (temporal) {
                throw new Conflicto(
                    `El servicio tiene el plan temporal ${temporal.id} activo hasta ${temporal.fin}: ` +
                        'cancélalo antes de cambiar el plan',
                    'plan_temporal_activo',
                    'Plan temporal activo',
                )
            }
        }
        if (datos.plantilla_facturacion_id) {
            await exigirReferencia(
                t,
                'billing.plantillas_facturacion',
                datos.plantilla_facturacion_id,
                'plantilla_facturacion_id',
            )
        }
        const mismoPlanYRouter = planId === antes.plan_id && routerId === antes.router_id
        const plan = await obtenerImplementacionPlan(planId, routerId, t.trx, {
            aunqueNoDisponible: mismoPlanYRouter,
        })
        if (planId !== antes.plan_id && !plan.activo) {
            throw new ReglaNegocio(`El plan ${plan.nombre} está inactivo`, 'plan_inactivo')
        }
        // el tipo del servicio sigue al de su plan, pero cambiarlo es explícito (`contratos/tipos-servicio.md`)
        const cambiaTipoServicio = plan.tipo_servicio !== antes.tipo_servicio
        if (
            (cambiaTipoServicio && tipoPedido !== plan.tipo_servicio) ||
            (!cambiaTipoServicio && tipoPedido !== undefined && tipoPedido !== plan.tipo_servicio)
        ) {
            throw new ValidacionFallida([
                {
                    field: 'tipo_servicio',
                    message: cambiaTipoServicio
                        ? `El plan ${plan.nombre} es de tipo ${plan.tipo_servicio}: manda tipo_servicio=${plan.tipo_servicio} para confirmar el cambio de ${antes.tipo_servicio}`
                        : `El plan ${plan.nombre} es de tipo ${plan.tipo_servicio}, no ${tipoPedido}`,
                    rule: 'tipo_servicio_distinto',
                },
            ])
        }
        // IPTV (`contratos/nodo-iptv.md` §5): un plan con IPTV que todavía no está en Nodo no se asigna
        if (planId !== antes.plan_id) {
            await exigirPlanIptvSincronizado(t.trx, { ...plan, id: planId }, Number(antes.empresa_id))
        }
        const excepciones = excepcionesEntrada ? await validarExcepciones(excepcionesEntrada) : {}

        const tipo = await tipoEfectivo(t, antes, routerId, datos.tipo_conexion, mismoEquipo)
        const cambiaTipo = tipo !== antes.tipo_conexion
        // al salir de cable (no tenía IPv6) el modo es el del alta
        let modo =
            datos.ipv6_modo ?? (antes.router_id === null ? modoIpv6PorDefecto(plan, tipo) : antes.ipv6_modo)
        // Pasar a un plan solo IPv4 apaga IPv6 si no se pidió otro modo.
        if (datos.ipv6_modo === undefined && plan.dual_stack === 'v4') modo = 'ninguno'
        // Dejar PPPoE apaga los modos que entrega RADIUS si no se pidió otro modo.
        if (datos.ipv6_modo === undefined && tipo !== 'pppoe' && modoIpv6PorRadius(modo)) modo = 'ninguno'
        // Volver a PPPoE sin amarre: el amarre IP-MAC es solo sin PPPoE.
        const amarre = datos.amarre_ip_mac ?? (tipo === 'pppoe' ? false : antes.amarre_ip_mac)
        if (userPppEntrada !== undefined && tipo !== 'pppoe') {
            throw new ValidacionFallida([
                {
                    field: 'user_ppp',
                    message: 'Solo los servicios pppoe tienen user_ppp',
                    rule: 'tipo_conexion',
                },
            ])
        }
        if (ipv4 === null && tipo !== 'pppoe') {
            const mensaje =
                'Sin PPPoE la IPv4 es obligatoria: la cola, la address-list y el lease se identifican por ella. ' +
                'Cámbiala por otra en vez de quitarla'
            throw new ValidacionFallida([{ field: 'ipv4', message: mensaje, rule: 'required' }], mensaje)
        }
        validarTipoConexion(plan, {
            tipo,
            modo,
            mac: datos.mac !== undefined ? datos.mac : antes.mac,
            amarre,
            pass_ppp: passPpp,
        })
        validarModoIpv6(plan, modo, {
            ipv6_duid: datos.ipv6_duid !== undefined ? datos.ipv6_duid : antes.ipv6_duid,
            prefijo_delegado_v6: prefijoEstatico,
        })
        // PPPoE en un router sin RADIUS: 422 al mover el servicio o al pasarlo a pppoe (un PPPoE que ya
        // estaba en el router se sigue editando; `#network/modo_seguridad`)
        if (routerId !== antes.router_id || cambiaTipo) await exigirPppoeAdmitido(t.trx, routerId, tipo)

        // Servidor PPPoE: se conserva salvo que se pida otro, cambie el router (otro equipo) o pase a PPPoE.
        const derivar = (routerId !== antes.router_id && !mismoEquipo) || (cambiaTipo && tipo === 'pppoe')
        const servidor =
            servidorEntrada !== undefined || derivar || tipo !== 'pppoe'
                ? await resolverServidorServicio(t.trx, {
                      routerId,
                      tipo,
                      empresaId: antes.empresa_id,
                      servidorId: servidorEntrada ?? null,
                      ipv4: ipv4 ?? undefined,
                  })
                : await leerServidorServicio(t.trx, antes.servidor_pppoe_id)
        const cambiaServidor = (servidor?.id ?? null) !== antes.servidor_pppoe_id

        // Punto de acceso (`contratos/antenas.md` §3): el pedido, o el que tenía si sigue siendo del router
        const cambiaRouter = routerId !== antes.router_id && !mismoEquipo
        let puntoId = puntoEntrada !== undefined ? puntoEntrada : antes.punto_acceso_id
        if (puntoEntrada === undefined && puntoId !== null && cambiaRouter) {
            const delPunto = (await t.trx
                .from('network.puntos_acceso')
                .where('id', puntoId)
                .select('router_id')
                .first()) as { router_id: number | null } | null
            const delRouter = delPunto?.router_id ?? null
            if (delRouter !== null && Number(delRouter) !== routerId) puntoId = null
        }
        const cambiaPunto = puntoId !== antes.punto_acceso_id
        if (puntoId !== null && (cambiaPunto || cambiaRouter)) {
            await exigirPuntoServicio(t.trx, {
                puntoId,
                routerId,
                empresaId: antes.empresa_id,
                actualId: antes.punto_acceso_id,
            })
        }
        // la IP vigente debe cumplir el rango solo si cambió el punto o el router (estable al editar lo demás)
        const punto = await puntoIpam(t.trx, puntoId, cambiaPunto || cambiaRouter)

        const columnas: Record<string, unknown> = Object.fromEntries(
            Object.entries(datos).filter(([, valor]) => valor !== undefined),
        )
        if (cambiaServidor) columnas.servidor_pppoe_id = servidor?.id ?? null
        if (cambiaPunto) columnas.punto_acceso_id = puntoId
        // el teléfono de contacto se valida solo si cambia (un valor viejo reenviado pasa; `#core/telefonos`)
        delete columnas.contacto_telefono
        const contactoTelefono = telefonoParaGuardar(
            'contacto_telefono',
            datos.contacto_telefono,
            antes.contacto_telefono,
            t.ctx,
        )
        if (contactoTelefono !== undefined) columnas.contacto_telefono = contactoTelefono
        if (cambiaTipoServicio) columnas.tipo_servicio = plan.tipo_servicio
        columnas.ipv6_modo = modo
        columnas.amarre_ip_mac = amarre
        columnas.tipo_conexion = tipo
        if (passPpp !== undefined) columnas.pass_ppp = cifrar(passPpp)
        if (cambiaTipo && tipo === 'pppoe') {
            const cliente = (await t.trx
                .from('core.clientes')
                .where('id', antes.cliente_id)
                .select('nombre')
                .firstOrFail()) as { nombre: string }
            const nuevoUser =
                userPppEntrada ?? (await generarUserPpp(t.trx, antes.cliente_id, cliente.nombre))
            await exigirUserPppLibre(t, nuevoUser, id)
            columnas.user_ppp = nuevoUser
            columnas.pass_ppp = cifrar(passPpp ?? generarPassPpp())
        } else if (tipo === 'pppoe' && userPppEntrada !== undefined && userPppEntrada !== antes.user_ppp) {
            // cambiar el usuario de un PPPoE (pedido del PM, 5 nov): único; la clave vieja recibe la lápida
            await exigirUserPppLibre(t, userPppEntrada, id)
            columnas.user_ppp = userPppEntrada
        } else if (cambiaTipo && antes.tipo_conexion === 'pppoe') {
            columnas.user_ppp = null
            columnas.pass_ppp = null
        }
        await actualizarConVersion(t.trx, 'core.servicios', id, version, columnas)

        const asignacionesAntes = await asignacionesVigentes(t.trx, id)
        // PPPoE por pool: quitar la IPv4 (`ipv4: null`) o un PPPoE que ya no tenía IPv4 fija en el mismo
        // router no vuelve a recibir una de las redes del router
        const sinIpv4 =
            tipo === 'pppoe' &&
            (ipv4 === null ||
                (ipv4 === undefined &&
                    !cambiaTipo &&
                    routerId === antes.router_id &&
                    asignacionesAntes.ipv4 === null &&
                    plan.dual_stack !== 'v6' &&
                    // pasar a un punto con rango le da una IPv4 del rango
                    !(cambiaPunto && punto?.con_rango)))
        // A38 (Iris 0.10.0): un pendiente sin IP sigue sin IP al editarse (la asigna la activación);
        // con una reserva o una IP pedida a mano, se reconcilia como siempre
        const pendienteSinIp =
            antes.estado === 'pendiente_instalacion' &&
            asignacionesAntes.ipv4 === null &&
            asignacionesAntes.prefijo_enlace_v6 === null &&
            asignacionesAntes.prefijo_delegado_v6 === null &&
            !ipv4 &&
            !prefijoEstatico
        // `routers.unir`: las direcciones ya son del router que queda (mismo equipo); no se tocan
        const asignaciones =
            mismoEquipo || pendienteSinIp
                ? asignacionesAntes
                : await reconciliarAsignaciones(t.trx, {
                      servicioId: id,
                      routerId,
                      plan,
                      modo,
                      tipoConexion: tipo,
                      ipv4: ipv4 ?? undefined,
                      sinIpv4,
                      // otro servidor con su red: la IPv4 pasa a esa red (si no se pidió una IP)
                      redIpv4Id:
                          cambiaServidor && !ipv4 && !sinIpv4 && !punto?.con_rango
                              ? servidor?.red_ipv4_id
                              : undefined,
                      punto,
                      // cambio de router: sin IP pública libre no se detiene (decisión del PM, 3 dic)
                      // ni mientras siga pendiente (editar otro dato no debe fallar por eso)
                      publicaSinBloquear: cambiaRouter || antes.ip_publica_pendiente_desde !== null,
                      prefijoEstatico,
                      poolsV6: servidor
                          ? {
                                enlace: servidor.ipv6_pool_enlace_id,
                                delegacion: servidor.ipv6_pool_delegacion_id,
                            }
                          : undefined,
                      // decisión del PM 30: al salir de un plan que incluía IP pública (sin el adicional)
                      // la IP vuelve a la red y el servicio toma una privada
                      ipPublica:
                          planId !== antes.plan_id &&
                          !ipv4 &&
                          (await requiereIpPublica(t.trx, id, antes.plan_id)) &&
                          !(await requiereIpPublica(t.trx, id, planId))
                              ? false
                              : undefined,
                  })

        const excepcionesCambiadas = await guardarExcepciones(t.trx, id, excepciones)
        // FEL obligatoria: `nunca` no existe, ni por la plantilla ni por la excepción (fel-establecimientos R2)
        await exigirSinNuncaObligatoria(t.trx, { servicioId: id })

        const pendientePublica = await marcarIpPublicaPendiente(t, id, antes, routerId, asignaciones)
        const despues = await verServicio(id, t.trx)
        const claveNueva = columnas.pass_ppp !== undefined
        await t.registrarCambios(
            { tipo: 'servicio', id },
            paraAuditoriaServicio(antes),
            // la contraseña nunca se audita, ni como `***` (README «pass_ppp»): solo `clave_ppp_cambiada`
            claveNueva
                ? { ...paraAuditoriaServicio(despues), clave_ppp_cambiada: true }
                : paraAuditoriaServicio(despues),
        )
        const cambianCredenciales =
            tipo === 'pppoe' && !cambiaTipo && (despues.user_ppp !== antes.user_ppp || passPpp !== undefined)

        const campos: CampoConfig[] = []
        if (despues.plan_id !== antes.plan_id) campos.push('plan')
        if (despues.router_id !== antes.router_id) campos.push('router')
        if (despues.tipo_conexion !== antes.tipo_conexion) campos.push('tipo_conexion')
        if (despues.tipo_servicio !== antes.tipo_servicio) campos.push('tipo_servicio')
        if (despues.mac !== antes.mac) campos.push('mac')
        if (despues.amarre_ip_mac !== antes.amarre_ip_mac) campos.push('amarre_ip_mac')
        // usuario o contraseña PPPoE nuevos (sin valores): A2 desconecta la sesión RADIUS o reescribe el secret
        if (cambianCredenciales) campos.push('credenciales')
        if (despues.servidor_pppoe_id !== antes.servidor_pppoe_id) campos.push('servidor_pppoe')
        if (despues.punto_acceso_id !== antes.punto_acceso_id) campos.push('punto_acceso')
        if (asignaciones.ipv4 !== asignacionesAntes.ipv4) campos.push('ips')
        if (
            asignaciones.prefijo_enlace_v6 !== asignacionesAntes.prefijo_enlace_v6 ||
            asignaciones.prefijo_delegado_v6 !== asignacionesAntes.prefijo_delegado_v6 ||
            despues.ipv6_modo !== antes.ipv6_modo
        ) {
            campos.push('prefijo_v6')
        }
        // contrato Iris 0.8.0: cambió el precio efectivo (`costo_override` o el plan); sin valores
        if (despues.precio_mensual !== antes.precio_mensual) campos.push('precio')
        if (campos.includes('plan')) {
            await reconciliarIncluidos(
                t,
                { id, empresa_id: despues.empresa_id, cliente_id: despues.cliente_id },
                despues.plan_id,
                'cambio_plan',
            )
        }
        if (campos.length > 0) {
            // el precio no es parte de la asignación (router, plan, IPs): no abre un tramo por sí solo
            // tampoco el punto de acceso solo: es inventario (si movió la IP, `ips` abre el tramo)
            const camposTramo = campos.filter((c) => c !== 'precio' && c !== 'punto_acceso')
            if (camposTramo.length > 0) await registrarTramo(t.trx, id, `edicion: ${camposTramo.join(', ')}`)
            await t.emit('servicio.config_cambiada', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                campos,
                // el router anterior también se limpia (padres y perfiles del plan); no con `routers.unir`
                ...(campos.includes('router') && !mismoEquipo ? { router_anterior_id: antes.router_id } : {}),
                ...(mismoEquipo ? { motivo: 'union_routers' as const } : {}),
                ...(origen ? { origen_tipo: origen.origen_tipo, origen_id: origen.origen_id } : {}),
            })
        }
        if (campos.includes('ips') || campos.includes('prefijo_v6')) {
            await t.emit('asignacion.cambiada', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                ipv4: asignaciones.ipv4 ? [asignaciones.ipv4] : [],
                prefijo_enlace_v6: asignaciones.prefijo_enlace_v6,
                prefijo_delegado_v6: asignaciones.prefijo_delegado_v6,
                inicio: new Date().toISOString(),
                fin: null,
            })
        }
        if (pendientePublica) {
            await t.emit('servicio.ip_publica_pendiente', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                cliente_id: despues.cliente_id,
                router_id: routerId,
                de_router_id: antes.router_id,
                ipv4: asignaciones.ipv4,
                motivo: 'sin_ip_publica_libre',
            })
        }
        // Dirección, coordenadas, referencia y contacto: evento propio, nunca `servicio.config_cambiada`
        // (sus consumidores de red, RouterOS, coa y aaa-cache, no tienen nada que hacer con ellos).
        const camposDatos = CAMPOS_DATOS_SERVICIO.filter((campo) => despues[campo] !== antes[campo])
        if (camposDatos.length > 0) {
            await t.emit('servicio.datos_cambiados', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                empresas: [despues.empresa_id],
                cliente_id: despues.cliente_id,
                campos: camposDatos,
            })
        }
        const objetivos: ObjetivoAaa[] = [{ servicioId: id }]
        // dejó de ser PPPoE: lápida (sin credenciales) en la clave vieja; aaa lo rechaza
        if (antes.user_ppp && antes.user_ppp !== despues.user_ppp) {
            objetivos.push({ lapida: { userPpp: antes.user_ppp, servicioId: id, version: despues.version } })
        }
        refrescarAaaAlConfirmar(t, ...objetivos)

        if (excepcionesCambiadas.some((campo) => CAMPOS_QUE_AFECTAN_CORTE.includes(campo as never))) {
            await new EvaluarEstadoServicio().execute({ servicio_id: id }, t.ctx, { trx: t.trx })
            const evaluado = await verServicio(id, t.trx)
            return { ...evaluado, warnings: await advertenciasServicio(t.trx, id) }
        }
        return { ...despues, warnings: await advertenciasServicio(t.trx, id) }
    }

    /**
     * T2 (`contratos/tipos-servicio.md` §3): el plan de destino es de cable (sin router, IP ni PPPoE).
     *
     * - **Pasar a cable** (el servicio tenía router): libera la IPv4 y los prefijos IPv6, quita el PPPoE
     *   (lápida en `aaa:user:<user_ppp>`), el servidor PPPoE y el punto de acceso del router, y deja
     *   `router_id` null, `tipo_conexion: ip_estatica` e `ipv6_modo: ninguno`, como el alta de cable.
     *   Emite `asignacion.cambiada` (sin direcciones) y `servicio.config_cambiada` con `router`, `ips` y
     *   `tipo_servicio` (más `plan`, `tipo_conexion`, `prefijo_v6`… si cambiaron): `coa` desconecta y
     *   `routeros` limpia el router. Si estaba `limitado` (el cable no se limita), `EvaluarEstadoServicio`
     *   (A3) decide su estado.
     * - **Editar un cable**: datos, plantilla, precio, excepciones o pasar a otro plan de cable.
     *
     * Un `router_id` que llegue se ignora con la advertencia `router_ignorado_cable` (como en el alta). Los
     * campos de red con valor (IP, PPPoE, MAC, IPv6, servidor, punto…) responden 422 `tipo_sin_router`.
     */
    private async editarComoCable(
        input: EntradaEditarServicio,
        antes: ServicioVista,
        plan: PlanSinRouter,
        t: Transaccion,
    ): Promise<ServicioConAdvertencias> {
        const { id, version, excepciones: excepcionesEntrada, tipo_servicio: tipoPedido, origen } = input
        const errores = CAMPOS_RED_SIN_ROUTER.filter((campo) => {
            const valor = input[campo]
            // lo mismo que guarda un cable (el formulario puede reenviarlo) no es un error
            if (campo === 'tipo_conexion' && valor === 'ip_estatica') return false
            if (campo === 'ipv6_modo' && valor === 'ninguno') return false
            return valor !== undefined && valor !== null && valor !== false
        }).map((campo) => ({
            field: campo,
            message: `Un servicio de ${plan.tipo_servicio} no usa router: ${campo} no aplica`,
            rule: 'tipo_sin_router',
        }))
        if (errores.length > 0) throw new ValidacionFallida(errores, errores[0]!.message)

        const pasaACable = antes.router_id !== null
        if (plan.id !== antes.plan_id) {
            const temporal = await planTemporalActivo(id, t.trx)
            if (temporal) {
                throw new Conflicto(
                    `El servicio tiene el plan temporal ${temporal.id} activo hasta ${temporal.fin}: ` +
                        'cancélalo antes de cambiar el plan',
                    'plan_temporal_activo',
                    'Plan temporal activo',
                )
            }
            if (!plan.activo) throw new ReglaNegocio(`El plan ${plan.nombre} está inactivo`, 'plan_inactivo')
        }
        const cambiaTipoServicio = plan.tipo_servicio !== antes.tipo_servicio
        if (
            (cambiaTipoServicio && tipoPedido !== plan.tipo_servicio) ||
            (!cambiaTipoServicio && tipoPedido !== undefined && tipoPedido !== plan.tipo_servicio)
        ) {
            throw new ValidacionFallida([
                {
                    field: 'tipo_servicio',
                    message: cambiaTipoServicio
                        ? `El plan ${plan.nombre} es de tipo ${plan.tipo_servicio}: manda tipo_servicio=${plan.tipo_servicio} para confirmar el cambio de ${antes.tipo_servicio}`
                        : `El plan ${plan.nombre} es de tipo ${plan.tipo_servicio}, no ${tipoPedido}`,
                    rule: 'tipo_servicio_distinto',
                },
            ])
        }
        if (input.plantilla_facturacion_id) {
            await exigirReferencia(
                t,
                'billing.plantillas_facturacion',
                input.plantilla_facturacion_id,
                'plantilla_facturacion_id',
            )
        }
        const excepciones = excepcionesEntrada ? await validarExcepciones(excepcionesEntrada) : {}

        const columnas: Record<string, unknown> = Object.fromEntries(
            CAMPOS_CABLE.filter((campo) => input[campo] !== undefined).map((campo) => [campo, input[campo]]),
        )
        const contactoTelefono = telefonoParaGuardar(
            'contacto_telefono',
            input.contacto_telefono,
            antes.contacto_telefono,
            t.ctx,
        )
        if (contactoTelefono !== undefined) columnas.contacto_telefono = contactoTelefono
        if (cambiaTipoServicio) columnas.tipo_servicio = plan.tipo_servicio
        const asignacionesAntes = await asignacionesVigentes(t.trx, id)
        if (pasaACable) {
            // un puerto PON sin router (la ONU del cable) se conserva; lo que es del router se quita
            let puntoId = antes.punto_acceso_id
            if (puntoId !== null) {
                const delPunto = (await t.trx
                    .from('network.puntos_acceso')
                    .where('id', puntoId)
                    .select('router_id')
                    .first()) as { router_id: number | null } | null
                if (delPunto?.router_id !== null && delPunto?.router_id !== undefined) puntoId = null
            }
            Object.assign(columnas, {
                router_id: null,
                tipo_conexion: 'ip_estatica',
                amarre_ip_mac: false,
                user_ppp: null,
                pass_ppp: null,
                mac: null,
                excluir_firewall: false,
                ipv6_modo: 'ninguno',
                ipv6_duid: null,
                servidor_pppoe_id: null,
                punto_acceso_id: puntoId,
                ip_publica_pendiente_desde: null,
            })
        }
        await actualizarConVersion(t.trx, 'core.servicios', id, version, columnas)
        if (pasaACable) await liberarAsignaciones(t.trx, id)
        const excepcionesCambiadas = await guardarExcepciones(t.trx, id, excepciones)
        await exigirSinNuncaObligatoria(t.trx, { servicioId: id })

        const despues = await verServicio(id, t.trx)
        await t.registrarCambios(
            { tipo: 'servicio', id },
            paraAuditoriaServicio(antes),
            paraAuditoriaServicio(despues),
        )
        const campos: CampoConfig[] = []
        if (despues.plan_id !== antes.plan_id) campos.push('plan')
        if (pasaACable) campos.push('router')
        if (despues.tipo_conexion !== antes.tipo_conexion) campos.push('tipo_conexion')
        if (despues.tipo_servicio !== antes.tipo_servicio) campos.push('tipo_servicio')
        if (despues.mac !== antes.mac) campos.push('mac')
        if (despues.amarre_ip_mac !== antes.amarre_ip_mac) campos.push('amarre_ip_mac')
        if (despues.servidor_pppoe_id !== antes.servidor_pppoe_id) campos.push('servidor_pppoe')
        if (despues.punto_acceso_id !== antes.punto_acceso_id) campos.push('punto_acceso')
        // `ips` siempre al dejar el router: `routeros` limpia colas, address-list y lease del servicio
        if (pasaACable) campos.push('ips')
        if (
            asignacionesAntes.prefijo_enlace_v6 !== null ||
            asignacionesAntes.prefijo_delegado_v6 !== null ||
            despues.ipv6_modo !== antes.ipv6_modo
        ) {
            campos.push('prefijo_v6')
        }
        if (despues.precio_mensual !== antes.precio_mensual) campos.push('precio')
        if (campos.includes('plan')) {
            await reconciliarIncluidos(
                t,
                { id, empresa_id: despues.empresa_id, cliente_id: despues.cliente_id },
                despues.plan_id,
                'cambio_plan',
            )
        }
        if (campos.length > 0) {
            const camposTramo = campos.filter((c) => c !== 'precio' && c !== 'punto_acceso')
            if (camposTramo.length > 0) await registrarTramo(t.trx, id, `edicion: ${camposTramo.join(', ')}`)
            await t.emit('servicio.config_cambiada', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                campos,
                ...(pasaACable ? { router_anterior_id: antes.router_id } : {}),
                ...(origen ? { origen_tipo: origen.origen_tipo, origen_id: origen.origen_id } : {}),
            })
        }
        if (pasaACable) {
            const ahora = new Date().toISOString()
            await t.emit('asignacion.cambiada', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                ipv4: [],
                prefijo_enlace_v6: null,
                prefijo_delegado_v6: null,
                inicio: ahora,
                fin: ahora,
            })
        }
        const camposDatos = CAMPOS_DATOS_SERVICIO.filter((campo) => despues[campo] !== antes[campo])
        if (camposDatos.length > 0) {
            await t.emit('servicio.datos_cambiados', {
                servicio_id: id,
                empresa_id: despues.empresa_id,
                empresas: [despues.empresa_id],
                cliente_id: despues.cliente_id,
                campos: camposDatos,
            })
        }
        const objetivos: ObjetivoAaa[] = [{ servicioId: id }]
        // dejó el PPPoE: lápida en la clave vieja (aaa lo rechaza)
        if (antes.user_ppp) {
            objetivos.push({ lapida: { userPpp: antes.user_ppp, servicioId: id, version: despues.version } })
        }
        refrescarAaaAlConfirmar(t, ...objetivos)

        // el cable no se limita (§1): A3 decide el estado; también si cambió una excepción del corte
        let final = despues
        if (
            (pasaACable && antes.estado === 'limitado') ||
            excepcionesCambiadas.some((campo) => CAMPOS_QUE_AFECTAN_CORTE.includes(campo as never))
        ) {
            await new EvaluarEstadoServicio().execute({ servicio_id: id }, t.ctx, { trx: t.trx })
            final = await verServicio(id, t.trx)
        }
        const warnings = await advertenciasServicio(t.trx, id)
        if (input.router_id !== undefined && input.router_id !== null) {
            warnings.push({
                codigo: 'router_ignorado_cable',
                mensaje: 'Un servicio de cable no usa router: el router indicado se ignoró',
            })
        }
        return { ...final, warnings }
    }
}

/** Plan de destino leído antes de decidir si el servicio usa router. */
interface PlanSinRouter {
    id: number
    nombre: string
    activo: boolean
    tipo_servicio: TipoServicio
    componentes: ComponenteServicio[]
}

/** Campos de red que no aplican a un servicio sin router (422 `tipo_sin_router` si traen valor). */
const CAMPOS_RED_SIN_ROUTER = [
    'tipo_conexion',
    'amarre_ip_mac',
    'user_ppp',
    'pass_ppp',
    'mac',
    'excluir_firewall',
    'ipv4',
    'servidor_pppoe_id',
    'punto_acceso_id',
    'ipv6_modo',
    'ipv6_duid',
    'prefijo_delegado_v6',
    'mismo_equipo',
] as const satisfies ReadonlyArray<keyof EntradaEditarServicio>

/** Lo que se edita en un servicio de cable (el teléfono de contacto va aparte, normalizado). */
const CAMPOS_CABLE = [
    'plan_id',
    'puntos',
    'plantilla_facturacion_id',
    'nombre',
    'direccion',
    'referencia',
    'contacto_nombre',
    'coordenadas',
    'fecha_instalacion',
    'costo_override',
] as const satisfies ReadonlyArray<keyof EntradaEditarServicio>
