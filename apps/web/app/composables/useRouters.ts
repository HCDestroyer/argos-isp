import type { Schema, paths } from '@argosisp/contracts'

/** `Router` a secas choca con el tipo de vue-router. */
export type RouterNas = Schema<'Router'>
/** Fila de `GET /routers` (el listado): el router más sus conteos de servicios (Inicio). */
export type RouterListado = Schema<'RouterListado'>
export type RedIpv4 = Schema<'RedIpv4'>
export type EstadoRedRouter = Schema<'EstadoRedRouter'>
export type FiltrosEstadoRed = Omit<NonNullable<paths['/api/v1/routers/estado-red']['get']['parameters']['query']>, 'cursor'>
export type Ipv6Bloque = Schema<'Ipv6Bloque'>
export type Ipv6BloqueCreado = Schema<'Ipv6BloqueCreado'>
export type FiltrosRouters = Omit<NonNullable<paths['/api/v1/routers']['get']['parameters']['query']>, 'cursor'>
export type PlanEfectivo = Schema<'PlanEfectivo'>
export type CambiosRouter = paths['/api/v1/routers/{id}']['put']['requestBody']['content']['application/json']
export type VistaPreviaControl = Schema<'VistaPreviaControl'>
export type InterfacesRouter = Schema<'InterfacesRouter'>
export type CambioControlVelocidad = paths['/api/v1/routers/{id}/cambiar-control-velocidad']['post']['requestBody']['content']['application/json']
export type MigracionAaa = Schema<'MigracionAaaRouter'>
export type DatosMarcarMigrado = paths['/api/v1/routers/{id}/marcar-migrado']['post']['requestBody']['content']['application/json']
export type ResumenSesionesRouter = Schema<'ResumenSesionesRouter'>
export type DatosRouter = paths['/api/v1/routers']['post']['requestBody']['content']['application/json']
export type DatosRedIpv4 = paths['/api/v1/routers/{id}/redes-ipv4']['post']['requestBody']['content']['application/json']
export type DatosIpv6Bloque = paths['/api/v1/routers/{id}/ipv6-bloques']['post']['requestBody']['content']['application/json']
export type ServicioSinSesion = Schema<'ServicioSinSesion'>
export type GrupoRoutersDuplicados = Schema<'GrupoRoutersDuplicados'>
export type RouterDuplicado = GrupoRoutersDuplicados['routers'][number]
export type UnionRouters = Schema<'UnionRouters'>
export type DatosUnirRouters = paths['/api/v1/routers/{id}/unir']['post']['requestBody']['content']['application/json']
export type DireccionamientoRouter = Schema<'DireccionamientoRouter'>
export type OcupacionPool = Schema<'OcupacionPool'>
export type ConexionRouter = Schema<'ConexionRouter'>
export type PruebaConexion = Schema<'PruebaConexion'>
export type ChequeoConexion = Schema<'ChequeoConexion'>
export type ReconciliacionEncolada = Schema<'ReconciliacionEncolada'>
/** `GET …/reconciliaciones/:job_id`: en qué va un trabajo de «Reconciliar ahora». */
export type ReconciliacionEstado = Schema<'ReconciliacionEstado'>
export type EstadoReconciliacion = ReconciliacionEstado['estado']
export type OpcionesScript = NonNullable<paths['/api/v1/routers/{id}/script-conexion']['get']['parameters']['query']>
/** `GET …/vista-previa-tipo-conexion` (`contratos/tipo-conexion-router.md` §3). */
export type VistaPreviaTipoConexion = Schema<'VistaPreviaTipoConexion'>
export type ServicioVistaPreviaTipo = VistaPreviaTipoConexion['servicios'][number]
export type DatosCambiarTipoConexion = paths['/api/v1/routers/{id}/cambiar-tipo-conexion']['post']['requestBody']['content']['application/json']
export type ResultadoCambiarTipoConexion = Schema<'ResultadoCambiarTipoConexion'>
/** `GET …/eliminable` (`contratos/eliminar.md` §1): si se puede eliminar y por qué no. */
export type Eliminable = Schema<'Eliminable'>

/** Routers MikroTik y lo que cuelga de ellos: planes implementados, redes IPv4 y bloques IPv6. */
export function useRouters() {
    const api = useApi()

    function listar(filtros: FiltrosRouters = {}, cursor?: string): Promise<Resultado<Pagina<RouterListado>>> {
        const query: FiltrosRouters & { cursor?: string } = { limit: 200, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/routers', { params: { query } }))
    }

    /**
     * `GET /routers/estado-red` (`routers.ver`, A2): por router, conectados (`sesiones`, null sin
     * `sesiones.ver`), ocupación IPv4 y sus redes, con los mismos filtros que `listar`. Reemplaza el
     * `resumenSesiones` + `direccionamiento` por router de la lista.
     */
    function estadoRed(filtros: FiltrosEstadoRed = {}, cursor?: string): Promise<Resultado<Pagina<EstadoRedRouter>>> {
        const query: FiltrosEstadoRed & { cursor?: string } = { limit: 200, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/routers/estado-red', { params: { query } }))
    }

    function ver(id: number): Promise<Resultado<RouterNas>> {
        return resolver(api.GET('/api/v1/routers/{id}', { params: { path: { id } } }))
    }

    /** `PUT /routers/:id` (`routers.editar`) con `version`: datos y capacidad del enlace (no el modo de colas). */
    function editar(id: number, cambios: CambiosRouter): Promise<Resultado<RouterNas>> {
        return resolver(api.PUT('/api/v1/routers/{id}', { params: { path: { id } }, body: cambios }))
    }

    /**
     * `POST /routers/:id/cambiar-control-velocidad` (`routers.cambiar_control_velocidad`, solo
     * admin) con `version`; 409 si el router cambió. Emite `router.control_cambiado`.
     */
    function cambiarControlVelocidad(id: number, datos: CambioControlVelocidad): Promise<Resultado<RouterNas>> {
        return resolver(api.POST('/api/v1/routers/{id}/cambiar-control-velocidad', { params: { path: { id } }, body: datos }))
    }

    /**
     * `GET /routers/:id/vista-previa-control?a=` (`routers.cambiar_control_velocidad`): lo que el
     * cambio a `a` crea, corrige y borra en RouterOS, los lotes y las sesiones PPPoE que se
     * desconectan. No toca el router. Con `a` igual al modo actual todo viene vacío.
     */
    function vistaPreviaControl(id: number, a: ControlVelocidad): Promise<Resultado<VistaPreviaControl>> {
        return resolver(api.GET('/api/v1/routers/{id}/vista-previa-control', { params: { path: { id }, query: { a } } }))
    }

    /** Planes disponibles en el router (globales + implementados en él), con su rate-limit efectivo. */
    function planes(id: number): Promise<Resultado<PlanEfectivo[]>> {
        return resolver(api.GET('/api/v1/routers/{id}/planes', { params: { path: { id } } }))
    }

    /** `POST /routers` (`routers.crear`): nombre, host, NAS, secretos (se guardan cifrados) y colas. */
    function crear(datos: DatosRouter): Promise<Resultado<RouterNas>> {
        return resolver(api.POST('/api/v1/routers', { body: datos }))
    }

    /** `POST /routers/:id/redes-ipv4` (`redes.crear`): red en CIDR, estática o pool; 422 con bits de host y 409 `red_traslapada` (motivo en `errors[]` de `cidr` y la red en `traslape`) si se cruza con otra. */
    function agregarRed(id: number, datos: DatosRedIpv4): Promise<Resultado<RedIpv4>> {
        return resolver(api.POST('/api/v1/routers/{id}/redes-ipv4', { params: { path: { id } }, body: datos }))
    }

    /** `POST /routers/:id/ipv6-bloques` (`ipv6.crear`): bloque IPv6 del router, que luego se reparte en pools. */
    /** `POST /routers/:id/ipv6-bloques` (`ipv6.crear`): con `crear_pools_sugeridos`, el bloque y sus 2 pools en una transacción. */
    function agregarBloque(id: number, datos: DatosIpv6Bloque): Promise<Resultado<Ipv6BloqueCreado>> {
        return resolver(api.POST('/api/v1/routers/{id}/ipv6-bloques', { params: { path: { id } }, body: datos }))
    }

    /**
     * `GET /routers/:id/direccionamiento` (`routers.ver`): redes con su ocupación, bloques con sus
     * pools, totales por familia y qué recibe un servicio nuevo de cada plan (`contratos/pools.md` §2).
     */
    function direccionamiento(id: number): Promise<Resultado<DireccionamientoRouter>> {
        return resolver(api.GET('/api/v1/routers/{id}/direccionamiento', { params: { path: { id } } }))
    }

    /**
     * `GET /routers/:id/interfaces` (`red_acceso.descubrir`): las interfaces leídas ahora del router por su API
     * REST (desplegable «Interfaz» de una VLAN nueva al traer de SmartOLT); `502 router_no_responde`.
     */
    function interfaces(id: number): Promise<Resultado<InterfacesRouter>> {
        return resolver(api.GET('/api/v1/routers/{id}/interfaces', { params: { path: { id } } }))
    }

    /** `GET /routers/:id/conexion` (`routers.ver`): estado del túnel WireGuard (`contratos/conexion-routers.md`). */
    function conexion(id: number): Promise<Resultado<ConexionRouter>> {
        return resolver(api.GET('/api/v1/routers/{id}/conexion', { params: { path: { id } } }))
    }

    /**
     * `GET /routers/:id/script-conexion?admin=&incluir=` (`routers.generar_script`): el `.rsc` en texto.
     * Lleva secretos: no se guarda en ningún estado persistente. Cada generación invalida el token anterior.
     */
    function scriptConexion(id: number, opciones: OpcionesScript): Promise<Resultado<string>> {
        return resolver(api.GET('/api/v1/routers/{id}/script-conexion', { params: { path: { id }, query: opciones }, parseAs: 'text' }))
    }

    /** `POST /routers/:id/conexion/rotar` (`routers.rotar_conexion`): invalida el peer y devuelve el script nuevo. */
    function rotarConexion(id: number, opciones: OpcionesScript): Promise<Resultado<string>> {
        return resolver(api.POST('/api/v1/routers/{id}/conexion/rotar', { params: { path: { id }, query: opciones }, parseAs: 'text' }))
    }

    /** `POST /routers/:id/conexion/clave` (`routers.conexion_clave`): clave pública pegada a mano (RouterOS sin `:serialize`). */
    function pegarClave(id: number, publicKey: string): Promise<Resultado<ConexionRouter>> {
        return resolver(api.POST('/api/v1/routers/{id}/conexion/clave', { params: { path: { id } }, body: { public_key: publicKey } }))
    }

    /** `POST /routers/:id/probar-conexion` (`routers.probar_conexion`): 200 aunque el router esté caído. */
    function probarConexion(id: number): Promise<Resultado<PruebaConexion>> {
        return resolver(api.POST('/api/v1/routers/{id}/probar-conexion', { params: { path: { id } } }))
    }

    /** `POST /routers/:id/reconciliar` (`routers.reconciliar`): 202; `encolado: false` = ya había una en curso. */
    function reconciliar(id: number): Promise<Resultado<ReconciliacionEncolada>> {
        return resolver(api.POST('/api/v1/routers/{id}/reconciliar', { params: { path: { id } } }))
    }

    /**
     * `GET /routers/:id/reconciliaciones/:job_id` (`routers.reconciliar`): en qué va el trabajo que
     * devolvió `reconciliar` (`en_espera`, `en_curso`, `completada`, `fallida` o `desconocida`).
     */
    function estadoReconciliacion(routerId: number, jobId: string): Promise<Resultado<ReconciliacionEstado>> {
        return resolver(api.GET('/api/v1/routers/{id}/reconciliaciones/{job_id}', { params: { path: { id: routerId, job_id: jobId } } }))
    }

    function redesIpv4(id: number): Promise<Resultado<RedIpv4[]>> {
        return resolver(api.GET('/api/v1/routers/{id}/redes-ipv4', { params: { path: { id } } }))
    }

    function ipv6Bloques(id: number): Promise<Resultado<Ipv6Bloque[]>> {
        return resolver(api.GET('/api/v1/routers/{id}/ipv6-bloques', { params: { path: { id } } }))
    }

    /** `GET /routers/:id/migracion-aaa` (`routers.ver`): fecha de paso al nuevo `aaa` y el primer accounting. */
    function migracionAaa(id: number): Promise<Resultado<MigracionAaa>> {
        return resolver(api.GET('/api/v1/routers/{id}/migracion-aaa', { params: { path: { id } } }))
    }

    /**
     * `POST /routers/:id/marcar-migrado` (`routers.marcar_migrado`): `desde` omitido = ahora,
     * `null` = desmarcar; motivo obligatorio; con `version` responde 409 si cambió. No toca el router.
     */
    function marcarMigrado(id: number, datos: DatosMarcarMigrado, claveIdempotencia: string): Promise<Resultado<MigracionAaa>> {
        return resolver(api.POST('/api/v1/routers/{id}/marcar-migrado', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /**
     * `GET /routers/:id/resumen-sesiones?desde=` (`sesiones.ver`): servicios PPPoE, con sesión
     * activa y los que no tuvieron sesión desde `desde` (sin él, la fecha de migración; 422 si no hay).
     */
    function resumenSesiones(id: number, desde?: string): Promise<Resultado<ResumenSesionesRouter>> {
        return resolver(api.GET('/api/v1/routers/{id}/resumen-sesiones', { params: { path: { id }, query: desde ? { desde } : {} } }))
    }

    /**
     * `GET /routers/duplicados?router_id=` (`routers.ver`, `contratos/routers.md` §2): grupos de
     * routers activos que parecen el mismo MikroTik, con la clave compartida. Con `routerId`, solo
     * el grupo de ese router (lista vacía si no tiene duplicados).
     */
    function duplicados(routerId?: number): Promise<Resultado<GrupoRoutersDuplicados[]>> {
        return resolver(api.GET('/api/v1/routers/duplicados', { params: { query: routerId ? { router_id: routerId } : {} } }))
    }

    /**
     * `POST /routers/:id/unir` (`routers.unir`, solo admin; §3): `id` queda y absorbe a
     * `absorber_id`. `version` es la del que queda (409 si cambió). Con `simular: true` devuelve
     * lo que pasaría, sus avisos y sus `bloqueos` sin guardar nada. Los servicios pasan con
     * `motivo: 'union_routers'`: coa no desconecta a nadie.
     */
    function unir(id: number, datos: DatosUnirRouters, claveIdempotencia?: string): Promise<Resultado<UnionRouters>> {
        return resolver(api.POST('/api/v1/routers/{id}/unir', {
            params: { path: { id }, header: claveIdempotencia ? { 'Idempotency-Key': claveIdempotencia } : {} },
            body: datos,
        }))
    }

    /**
     * `GET /routers/:id/vista-previa-tipo-conexion?tipo=` (`routers.ver`; no escribe ni habla con el
     * router): qué servicios cambian, qué les falta y qué se completa solo. Sin `tipo`, el actual del
     * router: la vista de «unificar» (los que difieren).
     */
    function vistaPreviaTipoConexion(id: number, tipo?: TipoConexion): Promise<Resultado<VistaPreviaTipoConexion>> {
        return resolver(api.GET('/api/v1/routers/{id}/vista-previa-tipo-conexion', { params: { path: { id }, query: tipo ? { tipo } : {} } }))
    }

    /**
     * `POST /routers/:id/cambiar-tipo-conexion` (`routers.cambiar_tipo_conexion`, solo admin): pone el
     * tipo del router y pasa cada servicio a él. Con el tipo actual = unificar. 409 si la `version`
     * del router cambió.
     */
    function cambiarTipoConexion(id: number, datos: DatosCambiarTipoConexion, claveIdempotencia: string): Promise<Resultado<ResultadoCambiarTipoConexion>> {
        return resolver(api.POST('/api/v1/routers/{id}/cambiar-tipo-conexion', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `GET /routers/:id/eliminable` (`routers.ver`): si nunca se usó y, si no, los motivos. */
    function eliminable(id: number): Promise<Resultado<Eliminable>> {
        return resolver(api.GET('/api/v1/routers/{id}/eliminable', { params: { path: { id } } }))
    }

    /**
     * `DELETE /routers/:id?version=N` (`routers.eliminar`, solo admin): 204. 409 si otra sesión lo
     * cambió; 422 `router_con_historial` con los motivos en `errors[]`.
     */
    function eliminar(id: number, version: number, claveIdempotencia: string): Promise<Resultado<null>> {
        return resolverSinCuerpo(api.DELETE('/api/v1/routers/{id}', {
            params: { path: { id }, query: { version }, header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    return { vistaPreviaTipoConexion, cambiarTipoConexion, duplicados, unir, eliminable, eliminar, listar, estadoRed, ver, editar, cambiarControlVelocidad, vistaPreviaControl, planes, direccionamiento, interfaces, conexion, scriptConexion, rotarConexion, pegarClave, probarConexion, reconciliar, estadoReconciliacion, redesIpv4, ipv6Bloques, migracionAaa, marcarMigrado, resumenSesiones, crear, agregarRed, agregarBloque }
}
