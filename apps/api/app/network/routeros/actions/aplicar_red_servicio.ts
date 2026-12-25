import { DETALLE_EMPRESA_DEMO, MOTIVO_EMPRESA_DEMO, servicioEsDemo } from '#shared/empresa_demo'
import logger from '@adonisjs/core/services/logger'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ErrorRouterOS, RouterOSInalcanzable, type TipoErrorRouterOS } from '#network/routeros/errores'
import { RouterSinCredenciales } from '#network/routeros/router'
import { estadoDeseado, estadoVacio, type EstadoDeseado } from '#network/routeros/estado_deseado'
import {
    necesitaVelocidad,
    planesDeRouter,
    routerDispatcher,
    routersConHistorial,
    servicioRed,
    serviciosVigentesDeRouter,
} from '#network/routeros/consultas'
import { estadoVelocidadRouter } from '#network/routeros/velocidad_router'
import { sincronizarGruposPadre, type CambioGrupo } from '#network/routeros/grupos_padre'
import {
    asegurarPerfilCorte,
    asegurarSecret,
    llevaSecret,
    passwordDe,
    secretDeseado,
    sesionesQuitadas,
    type SecretDeseado,
} from '#network/routeros/pppoe_local'
import { cerrarSesionesQuitadas } from '#network/sesiones/sesiones'
import { sincronizarCodigoCorte } from '#portal/codigos_corte'
import { corteUrlVigente } from '#network/routeros/corte_vigente'
import {
    MENSAJE_PROXY_DEVICE_MODE,
    PUERTO_PROXY_CORTE,
    puertosProxy,
    urlCorteConCodigo,
} from '#network/routeros/corte_router'
import {
    aplicarEstado,
    liberarAccesoProxy,
    ordenarAccesoProxy,
    ordenarColasSueltas,
    cortarConexionesSiSuspendio,
    asegurarVelocidad,
    enTransicion,
    leerVelocidadRouter,
    limpiarVelocidad,
    fabricaPorDefecto,
    LOCK_ROUTEROS,
    LOCK_ROUTEROS_SERVICIO,
    marcarPendiente,
    perfilSuspendido,
    registrarFallo,
    reportarReglasOro,
    proxyCorteBloqueado,
    type Cambio,
    type ErrorOperacion,
    type FabricaClientes,
    type OpcionesDispatcher,
} from '#network/routeros/dispatcher'

export interface EntradaAplicarRed {
    servicio_id: number
    /** id del evento que lo disparó (va a `audit.red`) */
    evento_id?: string | null
    evento?: string | null
    /** `campos` de `servicio.config_cambiada` (con `credenciales` se fuerza el secret, `pppoe-local.md` §2 ter) */
    campos?: string[]
    /**
     * `router_anterior_id` de `servicio.config_cambiada` (cambio de router o pasar a cable): se agrega como
     * `limpieza` aunque no tenga historial del servicio en `audit.red` (padres `argosisp-plan-<id>`,
     * perfiles `plan-<id>` y nodos del árbol se escriben con `servicio_id` null)
     */
    router_anterior_id?: number | null
}

/** ¿Este evento ya escribió el secret del servicio en el router? (`audit.red`, escritura aceptada) */
async function secretYaEscrito(
    t: Transaccion,
    routerId: number,
    servicioId: number,
    eventoId: string | null,
): Promise<boolean> {
    if (!eventoId) return false
    const fila = await t.trx
        .from('audit.red')
        .where('router_id', routerId)
        .where('servicio_id', servicioId)
        .where('tipo', 'routeros')
        .where('ok', true)
        .whereRaw(`comando->>'evento_id' = ?`, [eventoId])
        .whereRaw(`comando->>'ruta' = '/ppp/secret'`)
        .whereRaw(`comando->>'metodo' IN ('PUT', 'PATCH')`)
        .first()
    return Boolean(fila)
}

export interface ResultadoRouter {
    router_id: number
    /** `deseado`: el router actual del servicio; `limpieza`: uno anterior (cambio de router) */
    papel: 'deseado' | 'limpieza'
    cambios: Cambio[]
    avisos: string[]
    error: string | null
    /** Reglas de oro incumplidas (no se escribió el padre o el árbol; `routeros.fallido`) */
    errores_velocidad: string[]
    /** Pasos que no se intentaron por un problema del router (`proxy_corte`: device-mode sin proxy web) */
    errores: ErrorOperacion[]
    /**
     * El error de `error`, estructurado (para `diagnosticarErrorRouterOS`): `tipo` del cliente
     * (`inalcanzable`, `credenciales`, `solicitud`, `respuesta`, o `sin_credenciales`), código de Node,
     * status HTTP, el comando que falló (`ip/proxy/access add`) y el texto de RouterOS. null si no hubo.
     */
    fallo: FalloRouterOS | null
    /** `empresa_demo`: router o servicio de una empresa demo; no se contactó (`#shared/empresa_demo`) */
    omitido?: typeof MOTIVO_EMPRESA_DEMO
}

export interface FalloRouterOS {
    tipo: TipoErrorRouterOS | 'sin_credenciales'
    codigo: string | null
    status: number | null
    operacion: string | null
    mensaje: string
}

export interface ResultadoAplicarRed {
    servicio_id: number
    routers: ResultadoRouter[]
    /** Servicios que cambiaron de grupo del padre del plan (§14.3) */
    grupos_padre: CambioGrupo[]
}

/**
 * Dispatcher WISP (semana 2, `contratos/routeros.md`): con cada evento de un servicio calcula su
 * estado deseado completo con los datos vigentes y lo aplica en el router de forma idempotente
 * (`estado_deseado.ts`). Lo llama el consumidor `routeros` del bus de eventos; no decide estados.
 *
 * - Router actual: crea, corrige o borra la cola, la address-list `suspendidos`, el lease y el ARP.
 *   Un servicio `pppoe`, `retirado` o `pendiente_instalacion` no tiene nada (el pendiente, hasta que
 *   `servicio.estado_cambiado` con `motivo: instalacion` lo pasa a activo).
 * - Routers anteriores (donde `audit.red` dice que el dispatcher escribió): se limpian los objetos
 *   del servicio (cambio de router o de tipo de conexión).
 * - Cada escritura queda en `audit.red` en el acto (`bitacoraRed`).
 * - Si el router no responde tras los reintentos del cliente, o no tiene credenciales: emite
 *   `routeros.fallido` por outbox, marca el router como pendiente (lo repone el job `recuperar`
 *   del reconciliador cuando vuelva) y **no lanza**: reintentar el evento no arregla un router caído.
 * - Serializa por servicio (`LOCK_ROUTEROS_SERVICIO`, antes de leer) y por router con
 *   `pg_advisory_xact_lock` (el reconciliador toma el mismo del router).
 * - Auditoría: solo cuando hubo cambios o errores. Un evento de un servicio PPPoE (la mayoría) no
 *   toca el router ni deja fila: es una evaluación sin efecto (regla 9; pedido al Líder BE en
 *   `.claude/integration/a2.md`).
 */
export default class AplicarRedServicio extends DomainAction<EntradaAplicarRed, ResultadoAplicarRed> {
    readonly nombre = 'routeros.aplicar_servicio'
    readonly #fabrica: FabricaClientes
    readonly #red: OpcionesDispatcher['red']

    constructor(opciones: OpcionesDispatcher = {}) {
        super()
        this.#fabrica = opciones.clientes ?? fabricaPorDefecto
        this.#red = opciones.red
    }

    protected auditarExito(salida: ResultadoAplicarRed): boolean {
        return (
            salida.grupos_padre.length > 0 ||
            salida.routers.some(
                (r) =>
                    r.cambios.length > 0 ||
                    r.error !== null ||
                    r.errores_velocidad.length > 0 ||
                    r.errores.length > 0 ||
                    r.omitido !== undefined,
            )
        )
    }

    protected async handle(input: EntradaAplicarRed, t: Transaccion): Promise<ResultadoAplicarRed> {
        t.fijarEntidad('servicio', input.servicio_id)
        // Dos aplicar del mismo servicio a la vez (evento repetido, evento y «Sincronizar», dos workers):
        // se serializan antes de leer, así el segundo lee lo que dejó confirmado el primero y nunca
        // escribe un estado más viejo encima de uno nuevo. Orden de locks: servicio → routers (por id).
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [
            LOCK_ROUTEROS_SERVICIO,
            input.servicio_id,
        ])
        const servicio = await servicioRed(input.servicio_id, t.trx)
        const historial = await routersConHistorial(input.servicio_id, t.trx)
        const servicioDemo = await servicioEsDemo(input.servicio_id, t.trx)

        const objetivos = new Map<number, 'deseado' | 'limpieza'>()
        if (servicio) objetivos.set(servicio.router_id, 'deseado')
        for (const routerId of historial) if (!objetivos.has(routerId)) objetivos.set(routerId, 'limpieza')
        const anterior = input.router_anterior_id ?? null
        if (anterior !== null && !objetivos.has(anterior)) {
            const existe = await t.trx.from('network.routers').where('id', anterior).select('id').first()
            if (existe) objetivos.set(anterior, 'limpieza')
        }

        const resultado: ResultadoAplicarRed = {
            servicio_id: input.servicio_id,
            routers: [],
            grupos_padre: [],
        }
        for (const [routerId, papel] of [...objetivos].sort((a, b) => a[0] - b[0])) {
            await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCK_ROUTEROS, routerId])
            const router = await routerDispatcher(routerId, t.trx, this.#red)
            const deseado = papel === 'deseado' && servicio !== null
            // Padre del plan partido en grupos (control-velocidad.md §14.3): dentro del lock del router y antes
            // del estado deseado. Un alta entra al grupo con lugar; nadie más se mueve.
            const servicios = router ? await serviciosVigentesDeRouter(routerId, t.trx) : []
            if (router) {
                const grupos = await sincronizarGruposPadre(t, routerId, servicios)
                resultado.grupos_padre.push(...grupos.cambios)
                const mio = servicios.find((s) => s.servicio_id === servicio?.servicio_id)
                if (servicio && mio) servicio.grupo_padre = mio.grupo_padre ?? null
            }
            const modo = router?.red.modo_seguridad ?? 'radius'
            // Secret PPPoE (router sin RADIUS, `contratos/pppoe-local.md`): en un router `api`, o donde
            // ArgosIsp escribió antes (cambio de router, de tipo, de modo; retiro, eliminación).
            const conSecret = router !== null && (modo === 'api' || historial.includes(routerId))
            // Corte por código (`contratos/corte-identificacion.md`): el código de la suspensión y la URL
            // de su regla `/ip proxy access`; al dejar de estar suspendido se cierra y la regla se borra.
            const modoCodigo =
                router !== null && router.con_credenciales && router.red.corte_identificacion === 'codigo'
            let codigoCerrado = false
            const avisosCodigo: string[] = []
            if (deseado && router) {
                const c = await sincronizarCodigoCorte(
                    t,
                    { servicio_id: servicio.servicio_id, estado: servicio.estado, router_id: routerId },
                    modoCodigo,
                )
                codigoCerrado = c.cerrado
                if (modoCodigo && c.codigo) {
                    const base = await corteUrlVigente(t.trx)
                    if (base) servicio.url_corte_codigo = urlCorteConCodigo(base, c.codigo)
                    else avisosCodigo.push('modo código sin URL del portal: no se escribe la regla del proxy')
                }
            }
            // Objetos propios del servicio: WISP en su router, o limpieza donde escribió antes.
            // (PPPoE en `arbol_pcq`: sus direcciones en la lista del plan; en `cola_simple`: su cola).
            const conObjetos = (a: string | undefined) => a === 'arbol_pcq' || a === 'cola_simple'
            const porServicio =
                !deseado ||
                servicio.tipo_conexion !== 'pppoe' ||
                modo === 'api' ||
                historial.includes(routerId) ||
                router?.red.control_velocidad === 'arbol_pcq' ||
                conObjetos(servicio.estrategia.aplicacion) ||
                conObjetos(servicio.estrategia_sesion?.aplicacion) ||
                (modoCodigo && (servicio.estado === 'suspendido' || codigoCerrado))
            let estado: EstadoDeseado = estadoVacio(input.servicio_id)
            if (deseado && router) estado = estadoDeseado(servicio, router.red, perfilSuspendido())
            if (avisosCodigo.length > 0) estado = { ...estado, avisos: [...estado.avisos, ...avisosCodigo] }

            // Control de velocidad del router (padres por plan, perfiles PPP): se recalcula con cada
            // evento que cambia quién cuenta en un plan. Un router que no lo necesita solo se revisa
            // ante un cambio que pudo dejar padres sobrantes (plan, router o tipo; retiro).
            const planes = router ? planesDeRouter(router.velocidad, servicios) : []
            const conVelocidad =
                router !== null &&
                (necesitaVelocidad(router.velocidad, planes) ||
                    (router.con_credenciales &&
                        (papel === 'limpieza' ||
                            !input.evento ||
                            input.evento === 'servicio.config_cambiada' ||
                            servicio?.estado === 'retirado')))
            if (!porServicio && !conVelocidad) continue

            const fila: ResultadoRouter = {
                router_id: routerId,
                papel,
                cambios: [],
                avisos: estado.avisos,
                error: null,
                errores_velocidad: [],
                errores: [],
                fallo: null,
            }
            resultado.routers.push(fila)
            if (!router) continue
            // empresa de demostración: ni su router ni el servicio de una demo se escriben en un equipo
            if (router.empresa_demo || servicioDemo) {
                fila.omitido = MOTIVO_EMPRESA_DEMO
                fila.avisos = [...fila.avisos, DETALLE_EMPRESA_DEMO]
                continue
            }

            try {
                const cliente = this.#fabrica(router.api)
                const ctx = {
                    servicio_id: input.servicio_id,
                    evento_id: input.evento_id ?? null,
                    request_id: t.ctx.requestId,
                    motivo: input.evento ?? undefined,
                }
                // Los objetos del plan no son del servicio: van a `audit.red` sin servicio_id.
                const ctxPlan = { ...ctx, servicio_id: null }
                // Objetos del servicio; en modo código, antes se liberan sus IPs de reglas ajenas y después
                // su regla nueva se pone antes de la final sin código.
                const aplicarServicio = async () => {
                    // RouterOS rechaza una regla de `/ip proxy access` cuyo `local-port` no está en
                    // `/ip proxy port` (`failure: invalid local port`, bug v1.16.0). Si el router aún no tiene
                    // el corte por código armado (el 3346 lo agrega el reconciliador, después del `drop` de
                    // input), la regla del servicio espera: el router queda pendiente y la reconciliación la
                    // escribe después del puerto. El suspendido sigue en `suspendidos` mientras tanto.
                    // Con el device-mode sin proxy (RouterOS 7.17+, bug v1.17.0 del PM) ninguna regla entra
                    // (`invalid local port`): no se intenta, se reporta en `errores` (`proxy_corte`) y el
                    // reconciliador corta ese router como en modo ip mientras tanto.
                    if (
                        modoCodigo &&
                        estado.presentes.some((o) => o.ruta === '/ip/proxy/access') &&
                        (await proxyCorteBloqueado(cliente))
                    ) {
                        estado = {
                            ...estado,
                            presentes: estado.presentes.filter((o) => o.ruta !== '/ip/proxy/access'),
                        }
                        fila.errores.push({ operacion: 'proxy_corte', mensaje: MENSAJE_PROXY_DEVICE_MODE })
                        await t.emit('routeros.fallido', {
                            servicio_id: input.servicio_id,
                            router_id: routerId,
                            operacion: 'proxy_corte',
                            error: MENSAJE_PROXY_DEVICE_MODE,
                        })
                    }
                    if (modoCodigo && estado.presentes.some((o) => o.ruta === '/ip/proxy/access')) {
                        const puertos = puertosProxy(await cliente.leerProxy())
                        if (!puertos.includes(PUERTO_PROXY_CORTE)) {
                            estado = {
                                ...estado,
                                presentes: estado.presentes.filter((o) => o.ruta !== '/ip/proxy/access'),
                            }
                            fila.avisos = [
                                ...fila.avisos,
                                `el proxy de corte del router aún no tiene el puerto ${PUERTO_PROXY_CORTE}: la ` +
                                    'regla del servicio se escribe al reconciliar el router',
                            ]
                            t.alConfirmar(() => marcarPendiente(routerId))
                        }
                    }
                    const hechos = [
                        ...(modoCodigo ? await liberarAccesoProxy(cliente, estado, ctx) : []),
                        ...(await aplicarEstado(cliente, estado, ctx)),
                    ]
                    if (hechos.some((c) => c.ruta === '/ip/proxy/access' && c.accion === 'creado')) {
                        hechos.push(...(await ordenarAccesoProxy(cliente, ctx)))
                    }
                    // Una cola sin padre (WISP suspendido) detrás de argosisp-router no se aplica (§14.4).
                    if (hechos.some((c) => c.ruta === '/queue/simple' && c.accion !== 'borrado')) {
                        hechos.push(...(await ordenarColasSueltas(cliente, ctx, fila.avisos)))
                    }
                    return hechos
                }
                // Suspensión de un WISP: sus conexiones abiertas (FastTrack) se cortan una vez.
                const cortar = async () => {
                    if (!porServicio) return
                    const c = await cortarConexionesSiSuspendio(
                        cliente,
                        estado,
                        fila.cambios,
                        perfilSuspendido().addressList,
                        ctx,
                    )
                    if (c) fila.cambios.push(c)
                }
                const secret = async () => {
                    if (!conSecret) return
                    let deseadoSecret: SecretDeseado | null = null
                    if (llevaSecret(deseado ? servicio : null, routerId, modo)) {
                        const clave = passwordDe(servicio!)
                        if ('error' in clave) {
                            // Sin contraseña legible no se toca el secret que haya (aviso, sin el valor).
                            fila.avisos = [...fila.avisos, clave.error]
                            return
                        }
                        deseadoSecret = secretDeseado(servicio!, perfilSuspendido(), clave.clave)
                        if (deseadoSecret.aviso) {
                            // Sin gateway no se escribe local-address (nunca el de `default`); alerta
                            // por evento (contratos/red-acceso.md §2). La pasada periódica solo avisa.
                            fila.avisos = [...fila.avisos, deseadoSecret.aviso]
                            await t.emit('routeros.fallido', {
                                servicio_id: servicio!.servicio_id,
                                router_id: routerId,
                                operacion: 'local_address',
                                error: deseadoSecret.aviso,
                            })
                        }
                        if (servicio!.estado === 'suspendido') {
                            fila.cambios.push(
                                ...(await asegurarPerfilCorte(
                                    cliente,
                                    await cliente.listar('/ppp/profile'),
                                    ctxPlan,
                                )),
                            )
                        }
                    }
                    // Un PPPoE que sigue en este router pero ahora con RADIUS (de `api` a `radius`): se
                    // borra el secret sin cortar la sesión; reconecta por RADIUS cuando se caiga.
                    const migrando = deseado && servicio.tipo_conexion === 'pppoe' && modo === 'radius'
                    // Credenciales cambiadas (A1: `servicio.config_cambiada` con `credenciales`): el router no
                    // devuelve la contraseña sin la política `sensitive`, así que se escribe a la fuerza y
                    // se corta la sesión, una sola vez por evento (si `audit.red` ya tiene el secret de
                    // este evento, una entrega repetida no vuelve a cortar la sesión reconectada).
                    const forzar =
                        deseadoSecret !== null &&
                        (input.campos ?? []).includes('credenciales') &&
                        !(await secretYaEscrito(t, routerId, input.servicio_id, input.evento_id ?? null))
                    const cambiosSecret = await asegurarSecret(
                        cliente,
                        input.servicio_id,
                        deseadoSecret,
                        ctx,
                        {
                            desconectar: !migrando,
                            credenciales: forzar,
                        },
                    )
                    fila.cambios.push(...cambiosSecret)
                    // Las sesiones quitadas se cierran ya (Admin-Reset), sin esperar al sondeo.
                    await cerrarSesionesQuitadas(t, routerId, sesionesQuitadas(cambiosSecret))
                }
                try {
                    if (conVelocidad) {
                        const lectura = await leerVelocidadRouter(cliente)
                        const velocidad = estadoVelocidadRouter(router.velocidad, planes, lectura)
                        fila.avisos = [...fila.avisos, ...velocidad.avisos]
                        fila.errores_velocidad = await reportarReglasOro(
                            t,
                            {
                                router_id: routerId,
                                servicio_id: input.servicio_id,
                                evento_id: input.evento_id ?? null,
                            },
                            velocidad,
                        )
                        fila.cambios.push(...(await asegurarVelocidad(cliente, velocidad, lectura, ctxPlan)))
                        if (porServicio) fila.cambios.push(...(await aplicarServicio()))
                        await cortar()
                        // El secret después de los perfiles a los que apunta y antes de borrar los que sobran.
                        await secret()
                        // Durante un cambio de modo, lo del modo anterior lo borra el cambio al final.
                        if (!(await enTransicion(routerId))) {
                            const despues = await leerVelocidadRouter(cliente)
                            fila.cambios.push(
                                ...(await limpiarVelocidad(cliente, velocidad, despues, ctxPlan)),
                            )
                        }
                    } else {
                        fila.cambios = await aplicarServicio()
                        await cortar()
                        await secret()
                    }
                } finally {
                    cliente.cerrar()
                }
            } catch (error) {
                if (!(error instanceof ErrorRouterOS) && !(error instanceof RouterSinCredenciales)) {
                    throw error
                }
                fila.error = mensajeErrorSeguro(error)
                fila.fallo =
                    error instanceof ErrorRouterOS
                        ? {
                              tipo: error.tipo,
                              codigo: error instanceof RouterOSInalcanzable ? error.codigo : null,
                              status: error.status,
                              operacion: error.operacion,
                              mensaje: mensajeErrorSeguro(error),
                          }
                        : {
                              tipo: 'sin_credenciales',
                              codigo: null,
                              status: null,
                              operacion: null,
                              mensaje: mensajeErrorSeguro(error),
                          }
                await registrarFallo({
                    router_id: routerId,
                    servicio_id: input.servicio_id,
                    operacion: 'aplicar',
                    evento_id: input.evento_id ?? null,
                    request_id: t.ctx.requestId,
                    error,
                })
                await t.emit('routeros.fallido', {
                    servicio_id: input.servicio_id,
                    router_id: routerId,
                    // legible para la alerta de A6: `queue/simple add`, `ip/arp remove`…
                    operacion:
                        error instanceof ErrorRouterOS && error.operacion
                            ? error.operacion
                            : 'credenciales del router',
                    error: mensajeErrorSeguro(error),
                })
                t.alConfirmar(() => marcarPendiente(routerId))
                logger.warn(
                    { servicio_id: input.servicio_id, router_id: routerId, err: error },
                    'routeros.fallido',
                )
            }
        }
        return resultado
    }
}
