/**
 * "Base de datos" en memoria de los fixtures. Las altas y ediciones hechas en modo fixtures
 * viven aquí hasta recargar la página; las pruebas llaman `reiniciarFixtures()`.
 */
import type { Schema } from '@argosisp/contracts'
import type { RespuestaFixture } from '~/utils/fetchFixtures'
import { bancos, cuentasBancarias } from './bancos/datos'
import { anticiposIniciales, constanciasPorRecibirIniciales, cuentasB7, depositosB5, devolucionesIniciales, pagoConExcedente } from './contaB5b10/datos'
import { cambios } from './bitacora/cambios'
import { comprobantes } from './comprobantes/datos'
import { versionFixture } from './version/rutas'
import { sistemaInicial, type SistemaFixtures } from './sistema/datos'
import type { LineaGuardada, MovimientoBancoFixture } from './cobros/datos'
import { asientosFase4, conciliaciones, cuentasFase4, depositos, extractos, lineasExtracto, liquidaciones, movimientosBanco, pagosProveedor, proveedoresCobro, provisiones, reglasConciliacion, traslados } from './cobros/datos'
import { limitesSenalIniciales } from './limitesSenal/datos'
import { clavesIniciales, equiposClienteIniciales } from './equiposCliente/datos'
import { lotesPuntos, movimientosPuntos, programasLealtad, referidosLealtad, reglasLealtad } from './lealtad/datos'
import { premiosLealtad, sorteos, sorteosPrivados, type SorteoPrivado } from './sorteos/datos'
import { compras } from './compras/datos'
import { activosIniciales, constanciasIniciales, diferimientosIniciales, pagosProveedoresIniciales, proveedoresIniciales } from './compras/fase5'
import type { ImagenAnuncioFixture } from './anuncios/datos'
import { anuncios, imagenesAnuncios, metricasAnuncios } from './anuncios/datos'
import type { PlanAdicionalFixture } from './adicionales/datos'
import { adicionales, adicionalesServicio, bloqueosAdicionales, credencialesAdicionales, motivosCortesia, planesAdicionales } from './adicionales/datos'
import { asientosBonificaciones, bonificaciones, conceptosCargo, motivosSinCosto } from './bonificaciones/datos'
import { cierres, egresos } from './egresos/datos'
import { sembrarEfectivo, type EfectivoFixtures } from './cajas/efectivo'
import { sembrarRecibos } from './cajas/recibos'
import { bloqueosLibro, excepcionesBloqueo, pendientesPorBloqueo, type PendientePorBloqueo } from './libro/bloqueos'
import { acciones } from './bitacora/datos'
import { emisionesLibros, habilitacionesLibros } from './libros/datos'
import { obligacionesIniciales, type ObligacionFila } from './calendario/datos'
import { datosIniciales, declaracionesIniciales, type DatosMes } from './declaraciones/datos'
import { ajustesIniciales } from './declaraciones/ajustes'
import { ejerciciosIniciales } from './libro/ejercicios'
import { accionesCorridas, calculosChecks, checksCierre, type CalculoCheck } from './libro/checks'
import { clientes } from './clientes/datos'
import { empresa, plantillasDocumentosIniciales } from './documentos/datos'
import { empresas } from './empresas/datos'
import { fiscalInicial, type FiscalFixtures } from './fiscal/datos'
import { felInicial, sembrarFel, type FelFixtures } from './fel/datos'
import { horusInicial } from './horus/datos'
import type { HorusFixtures } from './horus/datos'
import { irisInicial } from './iris/datos'
import type { IrisFixtures } from './iris/datos'
import { configuracionGlobal, enviosNotificacion, eventosNotificacion, plantillasNotificacion, recordatoriosPago } from './notificaciones/datos'
import { whatsappInicial, type WhatsappFixtures } from './notificaciones/datosWhatsapp'
import { roles, tokensApi, usuarios } from './usuarios/datos'
import { sembrarNotasCredito } from './facturacion/aplicarNotaCredito'
import { cajas, facturas, pagos, turnos } from './facturacion/datos'
import { extractoRetencion, facturaRetencion, lineasRetencion, movimientoAperturaRecaudacion } from './conciliacion/datosRetencion'
import { asientos, cuentas } from './libro/datos'
import { borradoresIniciales } from './libro/borradores'
import { promesas } from './promesas/datos'
import { planes, planesPorRouter } from './planes/datos'
import { planesIptv, tvInicial, type TvFixtures } from './tvConfig/datos'
import { implementacionesPlan } from './planes/implementaciones'
import { redAccesoInicial, sembrarServidoresServicios, type RedAccesoFixtures } from './redAcceso/datos'
import { puntosAccesoInicial, type PuntosAccesoFixtures } from './puntosAcceso/datos'
import { importacionInicial, type ImportacionFixtures } from './importacion/rutas'
import { nodosPortal } from './nodosPortal/datos'
import { respaldosIniciales, servicioRespaldosInicial } from './respaldos/datos'
import { exportacionesIniciales } from './exportaciones/datos'
import { portalCorteInicial } from './portalCorte/datos'
import { operacionPmInicial, type OperacionPmFixtures } from './operacionPm/datos'
import { smartoltTraerInicial, type SmartoltTraerFixtures } from './smartoltTraer/datos'
import { asignacionesIniciales, promocionesIniciales } from './promociones/datos'
import { portalContrasenasIniciales, type PortalContrasenasFixture } from './portalContrasena/datos'
import { cuentasIngresoAsignaciones, cuentasIngresoIniciales, type CuentasIngresoFixtures } from './cuentasIngreso/datos'
import { contactosIniciales } from './contactos/datos'
import { fotosIniciales, revisionesIniciales, servicioPendienteTitular, type FotosRevision } from './titularesEmpresa/datos'
import { camposPersonalizados } from './camposPersonalizados/datos'
import { bodegasIniciales, conteosIniciales, movimientosIniciales, productosIniciales, unidadesIniciales, type ProductoFixture } from './inventario/datos'
import { faseDInicial, type InventarioFaseDFixtures } from './inventario/faseDDatos'
import { equiposIniciales, type EquiposFixtures } from './inventario/equipos'
import { conciliacionesPasarela } from './facturacion/procesos'
import { plantillas } from './plantillas/datos'
import { conexionesRouter, ipv6Bloques, ipv6Pools, redesIpv4, routers, secretosRadius } from './routers/datos'
import { codigosCorte, servicios } from './servicios/datos'
import { facturacionServicios, type FacturacionServicioFixture } from './servicios/periodosDatos'
import { eventosRed } from './red/datos'
import { clasesQos, perfilesQos, type ClaseQosFixture, type PerfilQosFila } from './qos/datos'
import { sesiones } from './sesiones/datos'
import { zonas } from './zonas/datos'
import { directorioInicial, type DirectorioFixtures } from './directorio/datos'

/** Un cobro guardado: el recibo (`GET /cobros/:id`) se arma con sus pagos. */
export interface CobroFixture {
    id: number
    cliente_id: number
    metodo: Schema<'Pago'>['metodo']
    monto: string
    registrado_por: number | null
    created_at: string
    pagos: number[]
}

/** Cookie `argos_sesion` simulada: token, `csrf` y vencimientos (ISO, o `null` si no vence). */
/**
 * Fila de `billing.diferencias_cobro` (A3, decisión B): el saldo pequeño de una factura que dejó un
 * pago, cerrado como gasto con un asiento `diferencia_cobro` (5.3.05 / CxC). `pagado` de la factura
 * no cambia; anular el pago la revierte (`revertida_en`).
 */
export interface DiferenciaCobroFixture {
    id: number
    empresa_id: number
    pago_id: number
    factura_id: number
    cliente_id: number
    monto: string
    asiento_id: number
    fecha: string
    descripcion: string
    revertida_en: string | null
}

export interface SesionSimulada {
    token: string | null
    csrf: string | null
    expiraEn: string | null
    expiraMaxEn: string | null
}

/** Fila de `core.codigos_corte` sin el código (lo que el panel puede saber). */
export type CodigoCorteFixture = Pick<Schema<'CodigoCorteServicio'>, 'servicio_id' | 'creado_en' | 'cerrado_en'>

/** Lo que cambia de un sondeo a otro de un trabajo de reconciliación (las fechas las pone la ruta). */
export type PasoReconciliacion = Pick<Schema<'ReconciliacionEstado'>, 'estado' | 'cambios' | 'errores' | 'error'>

export interface ReconciliacionFixture {
    router_id: number
    job_id: string
    encolado_en: string
    pasos: PasoReconciliacion[]
    /** Sondeos ya respondidos. */
    consultas: number
    iniciado_en: string | null
    terminado_en: string | null
}

export interface BaseFixtures {
    clientes: Schema<'Cliente'>[]
    servicios: Schema<'Servicio'>[]
    zonas: Schema<'Zona'>[]
    routers: Schema<'Router'>[]
    /** Secreto RADIUS en claro por router (solo fixtures; `routers.unir` los compara). */
    secretosRadius: Record<number, string | null>
    /** Routers que ya pasaron por «Reconciliar ahora» (A2): su vista previa y su chequeo del corte quedan limpios. */
    routersReconciliados: number[]
    /** Routers que no responden a la API en los fixtures (pruebas de errores de sincronizar y reconciliar). */
    routersSinRespuesta: number[]
    /**
     * Trabajos de «Reconciliar ahora» en la cola del worker. Cada `GET …/reconciliaciones/:job_id`
     * devuelve el paso siguiente de `pasos` (el último se repite), como si el worker avanzara.
     */
    reconciliaciones: ReconciliacionFixture[]
    /**
     * Routers con RouterOS 7.17+ cuyo device-mode no permite el proxy web (A1, `failure: invalid local
     * port`): en modo código el diagnóstico trae `proxy_device_mode` en rojo y la reconciliación termina
     * con el error `proxy_corte`.
     */
    routersSinProxyWeb: number[]
    /** Error de RouterOS que «Sincronizar con el router» devuelve por router (`rechazado`, `device_mode`…). */
    fallasRouterOs: Record<number, NonNullable<Schema<'SincronizacionServicio'>['error']>>
    /** Pasos del próximo trabajo que se encole (pruebas de cada estado); `null` = el recorrido normal. */
    guionReconciliacion: PasoReconciliacion[] | null
    /**
     * Códigos de corte (`core.codigos_corte`, A5): uno por suspensión en un router en modo código. El
     * código no se guarda aquí porque el panel nunca lo ve.
     */
    codigosCorte: CodigoCorteFixture[]
    /** Conexión WireGuard de cada router (`contratos/conexion-routers.md`). */
    conexionesRouter: Schema<'ConexionRouter'>[]
    redesIpv4: Schema<'RedIpv4'>[]
    ipv6Bloques: Schema<'Ipv6Bloque'>[]
    ipv6Pools: Schema<'Ipv6Pool'>[]
    planes: Schema<'Plan'>[]
    planesPorRouter: Record<number, number[]>
    /** Implementación de cada plan en un router (`GET /planes/:id/routers`). */
    implementacionesPlan: Schema<'PlanRouter'>[]
    /** Red de acceso (`contratos/red-acceso.md`): OLT, puertos PON, VLAN y servidores PPPoE. */
    redAcceso: RedAccesoFixtures
    /** Puntos de acceso (`contratos/antenas.md`): antenas, rangos, servicios por punto y movimientos. */
    puntosAcceso: PuntosAccesoFixtures
    /** Importar desde otro sistema (`contratos/importar-otros.md`): conexión, archivos y corridas. */
    importacion: ImportacionFixtures
    /** QoS por clases (A2, `contratos/qos.md`): perfiles (sin clases) y sus clases. */
    qosPerfiles: PerfilQosFila[]
    qosClases: ClaseQosFixture[]
    plantillas: Schema<'PlantillaFacturacion'>[]
    acciones: Schema<'AccionAuditoria'>[]
    cambios: Schema<'CambioAuditoria'>[]
    sesiones: Schema<'Sesion'>[]
    facturas: Schema<'Factura'>[]
    pagos: Schema<'Pago'>[]
    comprobantes: Schema<'Comprobante'>[]
    cajas: Schema<'Caja'>[]
    turnos: Schema<'CajaTurno'>[]
    promesas: Schema<'Promesa'>[]
    cuentas: Schema<'Cuenta'>[]
    asientos: Schema<'Asiento'>[]
    /** Asientos de ajuste por aprobar (`GET /libro/borradores`, A3, decisión 10 del PM). */
    borradoresAsiento: Schema<'BorradorAsiento'>[]
    /** Gestiones de cobro registradas desde el panel (`POST /clientes/:id/gestiones-cobro`, A3). */
    gestionesCobro: Schema<'GestionCobro'>[]
    egresos: Schema<'Egreso'>[]
    /** Cajas y efectivo (B1 y B9): entregas, reposiciones y conteos de caja chica, ajustes de cajas. */
    efectivo: EfectivoFixtures
    /** Recibos de pago (B11): cobros en cajas sin factura y cargos que no se facturan; número por empresa. */
    recibos: Schema<'Recibo'>[]
    cierres: Schema<'CierrePeriodo'>[]
    /* Fase 6 (A3): bloqueos del libro, excepciones y lo que una corrida dejó pendiente por un bloqueo. */
    bloqueosLibro: Schema<'BloqueoLibro'>[]
    excepcionesBloqueo: Schema<'ExcepcionBloqueo'>[]
    pendientesPorBloqueo: PendientePorBloqueo[]
    /** Lista de verificación de cierre (A3, fase 6 PR B): solo inserción; el vigente de cada clave es su última fila. */
    checksCierre: Schema<'CheckCierre'>[]
    /** Lo que el cálculo de un check da distinto de «cuadra» (empresa, tipo, periodo y clave). */
    calculosChecks: CalculoCheck[]
    /** Libros legales con folio (A3, fase 6 PR D): habilitaciones y emisiones, de solo inserción. */
    librosHabilitaciones: Schema<'HabilitacionLibro'>[]
    librosEmisiones: Schema<'EmisionLibro'>[]
    /** Emisiones cuyo archivo ya no coincide con su SHA-256 (409 `archivo_alterado`). */
    librosAlterados: number[]
    /** Calendario fiscal (A3, fase 7 PR A): filas de `fiscal.obligaciones` y feriados de solo inserción. */
    obligacionesFiscales: ObligacionFila[]
    feriadosFiscales: Schema<'FeriadoFiscal'>[]
    /** Declaraciones de IVA y pequeño contribuyente (A3, fase 7 PR B) y lo que la API leería hoy de los libros de cada mes. */
    declaraciones: Schema<'Declaracion'>[]
    datosDeclaraciones: DatosMes[]
    /** Consejos fiscales ocultos (A3, fase 8 PR C; `fiscal.consejos_ocultos`, solo inserción). */
    consejosOcultos: (Schema<'ConsejoOcultado'> & { motivo: string | null })[]
    /** Ajustes fiscales (solo inserción; anular = otra fila con `anula_a`) y cierres anuales (fase 7 PR C). */
    ajustesFiscales: Schema<'AjusteFiscal'>[]
    ejercicios: Schema<'CierreAnual'>[]
    bancos: Schema<'Banco'>[]
    cuentasBancarias: Schema<'CuentaBancaria'>[]
    empresa: Schema<'Empresa'>
    /** Multiempresa: las empresas (NIT) de la instalación. */
    empresas: Schema<'EmpresaGrupo'>[]
    /** Corridas de la conciliación de la pasarela (A3). */
    conciliacionesPasarela: Schema<'ConciliacionPasarela'>[]
    /** Nodos portal remotos (A5). */
    nodosPortal: Schema<'NodoPortal'>[]
    /** Respaldos desde el panel (A6, fase E) y el servicio `backup` que los hace. */
    respaldos: Schema<'Respaldo'>[]
    servicioRespaldos: Schema<'ServicioRespaldos'>
    /** Exportación portable de cada empresa (A6, fase X). */
    exportaciones: Schema<'Exportacion'>[]
    /** Portal de corte global (A5): destino del NAT de los routers y modo de suspensión. */
    portalCorte: Schema<'PortalCorte'>
    /** Ajustes y pantallas de «Pendientes del backend» (operación, cobro, reportes, equipos, inventario). */
    operacionPm: OperacionPmFixtures
    /** «Configuración de TV» (18 dic): Nodo (IPTV), entrega de la clave y cable por modelo del ACS. */
    tv: TvFixtures
    /** «Traer configuración de SmartOLT» (lecturas, borradores, omitidos y traídas) */
    smartoltTraer: SmartoltTraerFixtures
    /** Contraseña del portal (A5): la por defecto por empresa y la propia de cada cliente, sin hashes. */
    portalContrasenas: PortalContrasenasFixture
    /** Cuentas de ingreso (A3, `contratos/cuentas-ingreso.md`): la de siempre, planes y adicionales por empresa. */
    cuentasIngreso: CuentasIngresoFixtures
    /** Contactos de los clientes (A1, #281). */
    contactos: Schema<'ContactoCliente'>[]
    /** Revisiones de cambio de titular a una empresa (Iris 0.14.1, A1) y las fotos del representante. */
    revisionesTitularEmpresa: Schema<'RevisionTitularEmpresaDetalle'>[]
    fotosTitularEmpresa: Record<number, FotosRevision>
    /** Catálogo de campos personalizados del cliente (A1). */
    camposPersonalizados: Schema<'CampoPersonalizado'>[]
    /** Inventario interno (A3, `contratos/inventario.md`): productos, bodegas, kardex, unidades y conteos. */
    productos: ProductoFixture[]
    bodegas: Schema<'Bodega'>[]
    /** Inventario fase D: tipos de producto, órdenes de traslado, configuración, IA y borradores de compra. */
    inventarioFaseD: InventarioFaseDFixtures
    movimientosInventario: Schema<'MovimientoInventario'>[]
    unidadesInventario: Schema<'UnidadInventario'>[]
    conteosInventario: Schema<'ConteoInventarioDetalle'>[]
    /** Equipos del cliente (A48) y miembros de cuadrilla (A47): estados, garantías, intentos, contactos y cobros. */
    equipos: EquiposFixtures
    /** Planes temporales de los servicios (A1): mejoras de plan con fecha de fin. */
    planesTemporales: Schema<'PlanTemporal'>[]
    /** Promociones de velocidad (A1, decisiones del PM 18 y 34) y sus servicios. */
    promociones: { promociones: Schema<'PromocionVelocidad'>[], asignaciones: Schema<'PromocionServicio'>[] }
    /** Inicio de la facturación y `facturar_desde` por servicio (emisión manual de periodos, A3). */
    facturacionServicios: Record<number, FacturacionServicioFixture>
    /** Usuarios del panel (`GET /usuarios`) con su alcance por empresa. */
    usuarios: Schema<'Usuario'>[]
    /** Roles del ACL con sus permisos (`GET /roles`). */
    roles: Schema<'Rol'>[]
    /** Tokens de API (`GET /tokens`); el valor en claro solo sale en `POST /tokens`. */
    tokensApi: Schema<'TokenApi'>[]
    /** Configuración de canales de notificación: la global y la de cada empresa con fila propia. */
    notificaciones: { global: Schema<'ConfiguracionNotificaciones'>, empresas: Record<number, Schema<'ConfiguracionNotificaciones'>> }
    /** Plantillas de notificación por evento y canal, recordatorios de pago y registro de envíos (A6). */
    plantillasNotificacion: Schema<'PlantillaNotificacion'>[]
    /** Catálogo de eventos con plantilla y sus variables (A6, `GET /notificaciones/eventos`). */
    eventosNotificacion: Schema<'EventoNotificacion'>[]
    recordatoriosPago: Schema<'RecordatorioPago'>[]
    enviosNotificacion: Schema<'EnvioNotificacion'>[]
    /** Envíos de prueba hechos (para el `envio_id`). */
    enviosPrueba: number
    /** Permisos de contacto por WhatsApp que Argos conoce y los que mandó a Iris (contrato Iris 0.6.0 §6.4). */
    whatsapp: WhatsappFixtures
    /** Cobros de `POST /pagos` (`billing.cobros`): un pago por empresa con el mismo `cobro_id`. */
    cobros: CobroFixture[]
    /** Plantillas de documentos guardadas (A5): varias por tipo, una predeterminada por tipo. */
    plantillasDocumentos: Schema<'PlantillaDocumento'>[]
    /** Contraseñas PPPoE por servicio (la vista `Servicio` nunca las trae). */
    clavesPpp: Record<number, string>
    /** Respuestas guardadas por `Idempotency-Key`. */
    idempotencia: Record<string, RespuestaFixture>
    /**
     * Fallas simuladas: `'GET /api/v1/clientes/:id/estado-cuenta': 501` hace que esa ruta
     * responda ese status (como hoy la API real). Ver `simularFalla()` en `fixtures/index.ts`.
     */
    fallas: Record<string, number>
    /** Tokens revocados con `POST /auth/logout` (los fixtures siguen aceptando el login de nuevo). */
    sesionesCerradas: string[]
    /**
     * Cookie `argos_sesion` simulada (`HttpOnly`: el panel no la lee) y el `csrf` ligado a ella.
     * `csrf: null` = sesión puesta por una prueba con `sesionFixture()`, sin comprobar CSRF.
     * `expiraEn`/`expiraMaxEn`: vencimiento deslizante y tope (`null` = no vence, como en las pruebas).
     */
    sesion: SesionSimulada
    /** Tokens de sesión del panel que vencieron (una petición en vuelo con uno responde `sesion_expirada`). */
    sesionesVencidas: string[]
    /** Logins fallidos seguidos por correo (el límite de intentos de la API). */
    loginFallidos: Record<string, number>
    /** `GET /red/eventos` (audit.red). */
    eventosRed: Schema<'EventoRed'>[]
    /** `RADIUS_NAS_MODO` del servidor (RADIUS-9, A2): una instalación que se actualiza queda en `registrar`. */
    radiusNasModo: Schema<'NasDistintos'>['modo']
    /** Migración al nuevo `aaa` por router (sin entrada = sin marcar). */
    migracionesAaa: Record<number, Schema<'MigracionAaaRouter'>>
    /** Notas de crédito internas (A3). */
    notasCredito: Schema<'NotaCredito'>[]
    /** `GET /version` (A6): la versión instalada que ve el panel. */
    version: Schema<'VersionInstalada'>
    /** Salud, registro, almacenamiento, apariencia y accesos rápidos (A6). */
    sistema: SistemaFixtures
    /* Fase 4 · cobros y bancos (A3, §10.3 y §10.9). */
    proveedoresCobro: Schema<'ProveedorCobro'>[]
    liquidaciones: Schema<'LiquidacionCobro'>[]
    /** Contracargos ya descontados en una liquidación (id de pago). */
    contracargosLiquidados: number[]
    depositos: Schema<'Deposito'>[]
    /** Contabilidad B5–B10 (diseño del 14 dic): devoluciones de saldo, anticipos a proveedores y constancias por recibir. */
    devolucionesSaldo: Schema<'DevolucionSaldo'>[]
    anticiposProveedores: Schema<'AnticipoProveedor'>[]
    constanciasPorRecibir: Schema<'ConstanciaPorRecibir'>[]
    traslados: Schema<'Traslado'>[]
    /** Movimientos del libro en cuentas bancarias que se pueden conciliar. */
    movimientosBanco: MovimientoBancoFixture[]
    extractos: Schema<'Extracto'>[]
    lineasExtracto: LineaGuardada[]
    conciliaciones: Schema<'Conciliacion'>[]
    reglasConciliacion: Schema<'ReglaConciliacion'>[]
    provisiones: Schema<'ProvisionCartera'>[]
    castigos: Schema<'CastigoCartera'>[]
    /** Diferencias de cobro cerradas como gasto (`billing.diferencias_cobro`, decisión B). */
    diferenciasCerradas: DiferenciaCobroFixture[]
    /* Lealtad, fase 1 (A3, `contratos/lealtad.md` §15.1). */
    /* Cargo único y bonificaciones (A3, decisión del PM: nunca una factura de Q0). */
    conceptosCargo: Schema<'ConceptoCargo'>[]
    motivosSinCosto: Schema<'MotivoSinCosto'>[]
    bonificaciones: Schema<'Bonificacion'>[]
    /** Líneas de las facturas de cargo único (el detalle de las demás se arma del plan). */
    lineasCargoUnico: Record<number, Schema<'FacturaLinea'>[]>
    programasLealtad: Schema<'ProgramaLealtad'>[]
    /* Anuncios del portal (A5, `contratos/anuncios.md`). */
    anuncios: Schema<'Anuncio'>[]
    imagenesAnuncios: Record<number, ImagenAnuncioFixture>
    metricasAnuncios: Record<number, Schema<'MetricasAnuncio'>>
    /* Servicios adicionales (A1, `contratos/adicionales.md`). */
    adicionales: Schema<'Adicional'>[]
    motivosCortesia: Schema<'MotivoCortesia'>[]
    adicionalesServicio: Schema<'AdicionalServicio'>[]
    /** Acceso a la TV por servicio (A1, `contratos/nodo-iptv.md` §7): el bloque y la contraseña en claro (la API la cifra). */
    iptvServicios: Record<number, { iptv: Schema<'IptvServicio'>, contrasena: string | null }>
    /** Credencial en claro por asignación (la API la guarda cifrada y nunca la lista). */
    credencialesAdicionales: Record<number, string>
    planesAdicionales: PlanAdicionalFixture[]
    /** Bloqueos y desbloqueos de los adicionales por el estado del servicio (A1). */
    bloqueosAdicionales: Schema<'BloqueoAdicional'>[]
    reglasLealtad: Schema<'ReglaLealtad'>[]
    movimientosPuntos: Schema<'MovimientoPuntos'>[]
    /** Límites de la señal del equipo por tecnología (A6, §10.14). */
    limitesSenal: Schema<'LimitesSenal'>[]
    /** Equipos en casa del cliente (A6, §10.15) y las claves anotadas (`equipo:<id>`, `punto:<id>`). */
    equiposCliente: Schema<'EquipoCliente'>[]
    clavesEquipos: Record<string, string>
    lotesPuntos: (Schema<'LotePuntos'> & { cliente_id: number, empresa_id: number })[]
    referidosLealtad: Schema<'ReferidoLealtad'>[]
    /* Lealtad, fases 2 y 3: catálogo de premios y sorteos (A3, `contratos/lealtad.md` §7 y §15.3). */
    premiosLealtad: Schema<'PremioLealtad'>[]
    /** Canjes de puntos (A3, fase 2). */
    canjesLealtad: Schema<'CanjeLealtad'>[]
    sorteos: Schema<'SorteoDetalle'>[]
    sorteosPrivados: SorteoPrivado[]
    /** Imágenes de premios subidas en la sesión (`imagen_archivo_id` → bytes); las sembradas, en `sorteos/imagenes.ts`. */
    imagenesSorteos: Record<number, { bytes: Uint8Array, tipo: string }>
    /** Archivos de sorteo subidos (evidencias, constancias y actas): `ArchivoSorteo.id` → bytes. */
    archivosSorteos: Record<number, Uint8Array>
    /* Fase 5 (A3): compras; el panel las lee para entregar el bien de un premio de sorteo. */
    compras: Schema<'Compra'>[]
    /** Fase 5 (A3): proveedores, pagos a proveedores, constancias, activos fijos y diferimientos. */
    proveedores: Schema<'Proveedor'>[]
    pagosProveedores: Schema<'PagoProveedor'>[]
    constancias: Schema<'ConstanciaRetencion'>[]
    activos: Schema<'ActivoFijo'>[]
    diferimientos: Schema<'Diferimiento'>[]
    /** Saldo de 2.1.10 por empresa cuando no es el de los lotes (para probar el aviso de `cuadra: false`). */
    pasivoLibroLealtad: Record<number, string>
    /** Localización fiscal por empresa (A3, fase 2). */
    fiscal: FiscalFixtures
    /** FEL por empresa: configuración, credenciales sin secretos, DTE y sustituciones (A3, fase 3). */
    fel: FelFixtures
    /** Integración con Horus: conector, tokens `atk_`, vinculaciones y tickets usados. */
    horus: HorusFixtures
    /** Conector con Iris: conector, tokens `atk_` del usuario técnico y webhooks enviados. */
    iris: IrisFixtures
    /** Agente de retención del IVA por empresa (`POST /fiscal/agente-retenedor`, PlanEmpresaConfig). */
    agentesRetenedores: Record<number, { activo: boolean, desde: string, numero: string | null }>
    /** Búsquedas guardadas de las listas (búsqueda avanzada de clientes, A1 #457). */
    busquedasGuardadas: Schema<'BusquedaGuardada'>[]
    /** Directorio de clientes entre varios Argos (contrato Iris §16): ajustes, conexiones, alcance y credenciales. */
    directorio: DirectorioFixtures
}

function inicial(): BaseFixtures {
    const datos: BaseFixtures = structuredClone({
        clientes,
        servicios,
        zonas,
        routers,
        secretosRadius,
        routersReconciliados: [],
        routersSinRespuesta: [],
        reconciliaciones: [],
        routersSinProxyWeb: [],
        fallasRouterOs: {},
        guionReconciliacion: null,
        codigosCorte,
        conexionesRouter,
        qosPerfiles: perfilesQos,
        qosClases: clasesQos,
        redesIpv4,
        ipv6Bloques,
        ipv6Pools,
        planes: [...planes, ...planesIptv],
        planesPorRouter,
        implementacionesPlan,
        redAcceso: redAccesoInicial(),
        puntosAcceso: puntosAccesoInicial(),
        importacion: importacionInicial(),
        plantillas,
        // Las corridas del cron (facturar y vencer) van al final, con ids que siguen a la semilla.
        acciones: [...acciones, ...accionesCorridas.map((a, i) => ({ ...a, id: siguienteId(acciones) + i, request_id: `req-cron-${siguienteId(acciones) + i}` }))],
        cambios,
        sesiones,
        // B10: la factura del cliente agente retenedor de IVA (pareja con retención del extracto 2).
        facturas: [...facturas, facturaRetencion],
        pagos,
        comprobantes,
        cajas,
        turnos,
        promesas,
        cuentas,
        asientos,
        borradoresAsiento: borradoresIniciales(),
        gestionesCobro: [],
        egresos,
        efectivo: { entregas: [], reposiciones: [], conteos: [], ajustes: [] },
        recibos: [],
        cierres,
        bloqueosLibro,
        excepcionesBloqueo,
        pendientesPorBloqueo,
        checksCierre,
        calculosChecks,
        librosHabilitaciones: habilitacionesLibros,
        librosEmisiones: emisionesLibros,
        librosAlterados: [],
        obligacionesFiscales: obligacionesIniciales(),
        feriadosFiscales: [],
        declaraciones: declaracionesIniciales(datosIniciales()),
        datosDeclaraciones: datosIniciales(),
        consejosOcultos: [],
        ajustesFiscales: ajustesIniciales(),
        ejercicios: ejerciciosIniciales(),
        bancos,
        cuentasBancarias,
        empresa,
        empresas,
        usuarios,
        planesTemporales: [],
        promociones: promocionesYAsignaciones(),
        facturacionServicios,
        nodosPortal,
        respaldos: respaldosIniciales(),
        servicioRespaldos: servicioRespaldosInicial(),
        exportaciones: exportacionesIniciales(),
        portalCorte: portalCorteInicial(),
        operacionPm: operacionPmInicial(),
        smartoltTraer: smartoltTraerInicial(),
        portalContrasenas: portalContrasenasIniciales(),
        cuentasIngreso: cuentasIngresoAsignaciones(),
        contactos: contactosIniciales(),
        revisionesTitularEmpresa: [],
        fotosTitularEmpresa: {},
        camposPersonalizados,
        productos: productosIniciales,
        bodegas: bodegasIniciales,
        movimientosInventario: movimientosIniciales(),
        unidadesInventario: unidadesIniciales(),
        conteosInventario: conteosIniciales(),
        equipos: equiposIniciales(),
        tv: tvInicial(),
        inventarioFaseD: faseDInicial(),
        conciliacionesPasarela,
        roles,
        tokensApi,
        notificaciones: { global: configuracionGlobal, empresas: {} },
        plantillasNotificacion,
        eventosNotificacion,
        recordatoriosPago,
        enviosNotificacion,
        enviosPrueba: 0,
        whatsapp: whatsappInicial(),
        cobros: [],
        plantillasDocumentos: plantillasDocumentosIniciales(),
        clavesPpp: {},
        idempotencia: {},
        fallas: {},
        sesionesCerradas: [],
        sesion: { token: null, csrf: null, expiraEn: null, expiraMaxEn: null },
        sesionesVencidas: [],
        loginFallidos: {},
        eventosRed,
        radiusNasModo: 'registrar',
        migracionesAaa: {},
        notasCredito: [],
        version: versionFixture,
        sistema: sistemaInicial(),
        proveedoresCobro,
        liquidaciones,
        contracargosLiquidados: [],
        depositos,
        devolucionesSaldo: devolucionesIniciales(),
        anticiposProveedores: anticiposIniciales(),
        constanciasPorRecibir: constanciasPorRecibirIniciales(),
        traslados,
        movimientosBanco: [...movimientosBanco, movimientoAperturaRecaudacion],
        extractos: [...extractos, extractoRetencion],
        lineasExtracto: [...lineasExtracto, ...lineasRetencion],
        conciliaciones,
        reglasConciliacion,
        provisiones,
        castigos: [],
        diferenciasCerradas: [],
        fiscal: fiscalInicial(),
        fel: felInicial(),
        horus: horusInicial(),
        iris: irisInicial(),
        conceptosCargo,
        motivosSinCosto,
        bonificaciones,
        lineasCargoUnico: {},
        programasLealtad,
        anuncios,
        imagenesAnuncios,
        metricasAnuncios,
        adicionales,
        motivosCortesia,
        adicionalesServicio,
        iptvServicios: {},
        credencialesAdicionales,
        planesAdicionales,
        bloqueosAdicionales,
        reglasLealtad,
        movimientosPuntos,
        limitesSenal: limitesSenalIniciales(),
        equiposCliente: equiposClienteIniciales(),
        clavesEquipos: clavesIniciales(),
        lotesPuntos,
        referidosLealtad,
        pasivoLibroLealtad: {},
        premiosLealtad,
        canjesLealtad: [],
        sorteos,
        sorteosPrivados,
        imagenesSorteos: {},
        archivosSorteos: {},
        compras,
        proveedores: proveedoresIniciales(),
        pagosProveedores: pagosProveedoresIniciales(),
        constancias: constanciasIniciales(),
        activos: activosIniciales(),
        diferimientos: diferimientosIniciales(),
        agentesRetenedores: {},
        busquedasGuardadas: busquedasGuardadasIniciales(),
        directorio: directorioInicial(),
    })
    sembrarServidoresServicios(datos.servicios, datos.redAcceso, datos.redesIpv4)
    // Iris 0.14.1: el servicio por instalar cuyo cambio de titular a empresa quedó en revisión.
    const pendienteTitular = servicioPendienteTitular(datos.servicios)
    datos.servicios.push(pendienteTitular)
    datos.revisionesTitularEmpresa = revisionesIniciales(pendienteTitular.id)
    datos.fotosTitularEmpresa = fotosIniciales()
    sembrarNotasCredito(datos)
    sembrarFel(datos)
    // Fase 4: pagos con proveedor de cobro (anticipos), sus asientos y las cuentas nuevas.
    datos.pagos.push(...structuredClone(pagosProveedor))
    datos.asientos.push(...asientosFase4())
    datos.cuentas.push(...structuredClone(cuentasFase4))
    datos.asientos.push(...asientosBonificaciones())
    sembrarEfectivo(datos)
    sembrarRecibos(datos)
    // Contabilidad B5–B10: depósitos anulado y ya en el banco, el pago con saldo a favor y las subcuentas.
    datos.depositos.push(...depositosB5())
    datos.pagos.push(pagoConExcedente())
    datos.cuentas.push(...cuentasB7())
    // Cuentas de ingreso (16 dic): las del sistema que faltaban y tres subcuentas de 4.1 de ArgosNet.
    datos.cuentas.push(...cuentasIngresoIniciales())
    return datos
}

/** Una propia y una del equipo (tablero `Busqueda1216Resultados`, «Guardadas»). */
function busquedasGuardadasIniciales(): Schema<'BusquedaGuardada'>[] {
    const momento = '2026-12-10T15:00:00.000Z'
    return [
        { id: 1, usuario_id: 1, usuario_nombre: 'Ana Administradora', empresa_id: 1, lista: 'clientes', nombre: 'Con deuda y sin correo', criterios: { con_deuda_vencida: true, con_correo: false }, compartida: false, propia: true, version: 1, created_at: momento, updated_at: momento },
        { id: 2, usuario_id: 99, usuario_nombre: 'Karla Ruiz', empresa_id: 1, lista: 'clientes', nombre: 'Para cortar mañana', criterios: { estados_servicio: ['suspendido'], con_promesa_activa: false }, compartida: true, propia: false, version: 1, created_at: momento, updated_at: momento },
    ]
}

function promocionesYAsignaciones(): BaseFixtures['promociones'] {
    const promociones = promocionesIniciales()
    return { promociones, asignaciones: asignacionesIniciales(promociones) }
}

export const bd: BaseFixtures = inicial()

/** Trabajos diferidos (la reactivación por evento tras un pago); se cancelan al reiniciar. */
export const diferidos = new Set<ReturnType<typeof setTimeout>>()

/** Ejecuta `tarea` después de `ms`, como un consumidor de eventos; `reiniciarFixtures()` lo cancela. */
export function diferir(ms: number, tarea: () => void): void {
    const temporizador = setTimeout(() => {
        diferidos.delete(temporizador)
        tarea()
    }, ms)
    diferidos.add(temporizador)
}

export function reiniciarFixtures(): void {
    for (const temporizador of diferidos) {
        clearTimeout(temporizador)
    }
    diferidos.clear()
    // La cookie de sesión es del navegador, no de los datos: sobrevive al reinicio.
    const sesion = bd.sesion
    Object.assign(bd, inicial())
    bd.sesion = sesion
}

export function siguienteId(filas: readonly { id: number }[]): number {
    return filas.reduce((maximo, fila) => Math.max(maximo, fila.id), 0) + 1
}

/** Planes implementados en un router; un servicio de solo cable (sin router) no tiene ninguno. */
export function planesDelRouter(routerId: number | null): number[] {
    return routerId === null ? [] : (bd.planesPorRouter[routerId] ?? [])
}
