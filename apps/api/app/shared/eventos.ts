/**
 * Catálogo de eventos de dominio (ver `.claude/CLAUDE.md`).
 *
 * Los eventos se escriben en `audit.outbox` con `t.emit(evento, payload)` dentro de la misma
 * transacción que el cambio; un relay (A1) los publica a Redis Streams. Los consumidores deben
 * ser idempotentes: un evento puede llegar dos veces.
 *
 * Convenciones del payload: claves en snake_case, ids numéricos, dinero como string decimal
 * ("150.00"), fechas como ISO 8601 (UTC para instantes, YYYY-MM-DD para fechas).
 */

import type { ComponenteServicio, TipoServicio } from '#core/tipos_servicio'

/**
 * Estados del servicio (`core.servicios.estado`). `pendiente_instalacion` (vendido desde Iris, aún sin
 * instalar; `contratos/instalacion.md`) solo sale con `servicios.activar_instalacion` o `servicios.retirar`.
 */
export const ESTADOS_SERVICIO = [
    'pendiente_instalacion',
    'activo',
    'limitado',
    'suspendido',
    'retirado',
] as const
export type EstadoServicioConPendiente = (typeof ESTADOS_SERVICIO)[number]
/**
 * Estados sin `pendiente_instalacion`: los que ven hoy billing, portal y lealtad. Se mantiene
 * mientras A3 y A5 adoptan el pendiente (`.claude/integration/a1.md`); el núcleo usa
 * `EstadoServicioConPendiente` donde un pendiente puede aparecer.
 */
export type EstadoServicio = Exclude<EstadoServicioConPendiente, 'pendiente_instalacion'>
/** Métodos de pago (`billing.pagos.metodo`). transferencia, ach y remesa: decisión del PM 2026-10-16. */
export const METODOS_PAGO = [
    'caja',
    'pasarela',
    'deposito',
    'transferencia',
    'ach',
    'remesa',
    'agente',
    'debito',
] as const
export type MetodoPago = (typeof METODOS_PAGO)[number]
export type CanalNotificacion = 'correo' | 'telegram' | 'whatsapp'

/** Monto decimal serializado, p. ej. "150.00". Nunca `number`. */
export type Dinero = string

/**
 * Multiempresa (A3, 2026-10-17): todos los eventos de billing y ledger llevan `empresa_id`, la
 * empresa (NIT) del documento. Aditivo: los consumidores que no lo lean no cambian.
 */
interface PayloadFactura {
    factura_id: number
    empresa_id: number
    servicio_id: number | null
    cliente_id: number
    total: Dinero
    /** fecha de vencimiento YYYY-MM-DD */
    vence: string
    /**
     * A36 (contrato Iris 0.9.0): solo en facturas de una orden de Iris (`origen_tipo = iris_orden`, el cargo
     * único de la orden); ausentes en las demás (`#billing/iris_eventos`)
     */
    origen_tipo?: 'iris_orden'
    origen_id?: string
    numero?: string | null
    estado?: string
    saldo?: Dinero
    moneda?: 'GTQ'
}

interface PayloadPago {
    pago_id: number
    /** un pago es de una sola empresa; un cobro de caja que cubre varias emite un evento por pago */
    empresa_id: number
    /** cobro de caja repartido por empresa (`billing.cobros`); null si el pago no vino de un cobro */
    cobro_id: number | null
    /** quien paga */
    cliente_id: number
    monto: Dinero
    metodo: MetodoPago
    facturas: number[]
    /**
     * el pagador y los dueños de las facturas aplicadas (pago de terceros: una persona paga la
     * factura de un familiar). Siempre lo envía billing desde 2026-10-16; opcional por eventos
     * anteriores.
     */
    clientes?: number[]
    /**
     * `iris`: el pago nace de aprobar un comprobante que llegó por Iris (contrato Iris 0.6.0 §7.2):
     * Iris confirma al cliente en la conversación y notify no avisa al pagador. Ausente en los demás.
     */
    origen?: 'iris'
    /**
     * Certificación al cobrar (`contratos/certificacion-en-caja.md` §2), solo en `pago.registrado`:
     * `automatica` (manda la caja o la empresa: certifica si corresponde, como siempre), `solicitada` (el
     * operador con `pagos.elegir_certificacion` pidió certificar) u `omitida` (la factura queda sin
     * certificar: caja «Después», el operador no la pidió o el interruptor venía apagado). Aditivo: los
     * eventos anteriores no lo traen y equivalen a `automatica`.
     */
    certificacion?: 'automatica' | 'solicitada' | 'omitida'
}

/** Nota de crédito interna (A3, semana 3): reduce el saldo de `factura_id` y la CxC del cliente. */
interface PayloadNotaCredito {
    nota_credito_id: number
    empresa_id: number
    factura_id: number
    servicio_id: number | null
    cliente_id: number
    monto: Dinero
    motivo: string
}

/**
 * Promesa de pago (A3). Payload común del contrato Iris 0.6.0 §7.4: `cliente_id`, `tipo`, `canal`,
 * `comprobante_id` (solo en una reconexión temporal) y `origen` (`iris` si la creó Iris: notify no
 * avisa al cliente por su cuenta). Los eventos anteriores al 0.6.0 no traen esas claves.
 */
export interface PayloadPromesa {
    promesa_id: number
    empresa_id: number
    cliente_id: number
    servicio_id: number
    tipo: 'promesa' | 'reconexion_temporal'
    canal: 'portal' | 'ia' | 'operador' | 'supervisor'
    comprobante_id: number | null
    /**
     * Solo en una reconexión temporal: por qué la pidió Iris (`fuera_de_horario` o `sin_personal`);
     * null en las demás. Desde el 17 nov 2026; los eventos anteriores no lo traen.
     */
    motivo_reconexion?: 'fuera_de_horario' | 'sin_personal' | null
    /** instante ISO 8601 */
    vence: string
    monto: Dinero
    origen: 'iris' | null
}

/** Motivos de `promesa.cancelada` (contrato Iris 0.6.0 §7.3 y §7.4). */
export const MOTIVOS_CANCELACION_PROMESA = [
    'cancelada_por_supervisor',
    'rechazada_por_supervisor',
    'vencida_sin_aprobacion',
    'comprobante_rechazado',
    'vencida_sin_revisar',
] as const
export type MotivoCancelacionPromesa = (typeof MOTIVOS_CANCELACION_PROMESA)[number]

/** `promesa.cancelada`: la promesa dejó de estar activa o pendiente sin cumplirse ni incumplirse. */
export interface PayloadPromesaCancelada extends PayloadPromesa {
    /** estado en que quedó: `cancelada` o `rechazada` (un supervisor rechazó una pendiente) */
    estado: 'cancelada' | 'rechazada'
    motivo: MotivoCancelacionPromesa
    /** texto del supervisor (o null en los cierres automáticos) */
    detalle: string | null
}

/** Causas de rechazo de un comprobante (contrato Iris 0.6.0 §7.2). */
export const CAUSAS_RECHAZO_COMPROBANTE = [
    'no_aparece',
    'monto_distinto',
    'ilegible',
    'falta_dato',
    'duplicado',
    'otro',
] as const
export type CausaRechazoComprobante = (typeof CAUSAS_RECHAZO_COMPROBANTE)[number]

/**
 * Comprobante de depósito (A3, día 4). `pago_id` solo al aprobar; `motivo` y `causa` solo al
 * rechazar. Desde el contrato Iris 0.6.0 §7.2 trae además `servicio_id`, `canal`, `monto`,
 * `servicio_estado` (estado del servicio después de aplicar el pago o el rechazo; null sin
 * servicio) y `origen` (`iris` con `canal = iris`: notify no avisa al cliente por su cuenta).
 */
export interface PayloadComprobante {
    comprobante_id: number
    empresa_id: number
    cliente_id: number
    servicio_id: number | null
    canal: 'portal' | 'panel' | 'iris'
    monto: Dinero
    pago_id: number | null
    motivo: string | null
    causa: CausaRechazoComprobante | null
    servicio_estado: EstadoServicioConPendiente | null
    origen: 'iris' | null
    /**
     * Contrato Iris 0.7.1: `X-Iris-Actor` de quien aprobó o rechazó desde Iris (actuación
     * vinculada); null desde el panel y siempre null en `comprobante.recibido`. Billing siempre lo
     * envía; opcional en el tipo porque los eventos anteriores a 0.7.1 no lo traen
     */
    verificado_iris_actor?: string | null
}

/** Equipo del cliente (contrato Iris 0.9.0 §12). */
export type TipoEquipoCliente = 'ont' | 'cpe_wireless' | 'router_tr069'
export const CAUSAS_APROVISIONAMIENTO = [
    'equipo_no_encontrado',
    'equipo_en_uso',
    'sin_puerto',
    'perfil_sin_mapear',
    'sin_ip_disponible',
    'olt_sin_respuesta',
    'acs_sin_respuesta',
    'servicio_no_pendiente',
    /** paso Nodo (contrato Iris 0.17.0 §12.2): Nodo no respondió o no confirmó a tiempo; reintentable */
    'nodo_no_disponible',
    /** paso Nodo: Nodo rechazó el alta (definitiva, con su `code` en `codigo_nodo`) */
    'nodo_rechazo',
    'otro',
] as const
export type CausaAprovisionamiento = (typeof CAUSAS_APROVISIONAMIENTO)[number]

interface PayloadInstalacion {
    aprovisionamiento_id: number
    /** Iris 0.17.0: `instalacion` o `iptv` (solo el paso Nodo: reintento o `activar-instalacion` con `iptv`) */
    tipo?: 'instalacion' | 'iptv'
    servicio_id: number
    empresa_id: number
    cliente_id: number
    /** `argos_panel` (0.14.3): lo inició el panel de Argos; no va a Iris */
    origen_tipo: 'iris_orden' | 'argos_panel' | null
    origen_id: string | null
    idempotency_key: string | null
}

interface PayloadSesion {
    servicio_id: number | null
    /** null solo en una sesión de sondeo de un router sin RADIUS y sin `nas_ip` */
    nas_ip: string | null
    acct_session_id: string
    ipv4: string | null
    prefijos_v6: string[]
    /**
     * `accounting` (RADIUS) o `sondeo` (router sin RADIUS: la abrió o cerró el sondeo de `/ppp/active`,
     * `contratos/pppoe-local.md` §6). Agregado el 30 oct; ausente = `accounting`.
     */
    origen?: 'accounting' | 'sondeo'
}

/**
 * Campos de identidad del cliente: los que Horus muestra (`nombre`, `tipo`, `codigo`) y la
 * identificación del receptor FEL (`nit_cui`, `tipo_documento_fiscal`). Son los únicos que el
 * conector Horus reenvía (contrato Horus §2.3).
 */
export const CAMPOS_CLIENTE_IDENTIDAD = [
    'nombre',
    'tipo',
    'codigo',
    'nit_cui',
    'tipo_documento_fiscal',
] as const

/**
 * Campos de `core.clientes` que emiten `cliente.actualizado`: los de identidad y, desde el contrato
 * Iris 0.3.1, los de contacto y ubicación de la instantánea de Iris (§2.2): `telefono`, `movil`,
 * `direccion`, `coordenadas` (`"lat,lng"`) y `zona_id`; desde el contrato Iris 0.5.0, `email`
 * (pedido A11) y `referencia` (A12). El evento lleva solo los nombres, nunca los valores.
 */
export const CAMPOS_CLIENTE_ACTUALIZADO = [
    ...CAMPOS_CLIENTE_IDENTIDAD,
    'telefono',
    'movil',
    'direccion',
    'coordenadas',
    'zona_id',
    'email',
    'referencia',
] as const
export type CampoClienteActualizado = (typeof CAMPOS_CLIENTE_ACTUALIZADO)[number]

/**
 * Contrato Iris 0.15.1 (A57, §7.5): `cliente.actualizado` suma este nombre en `campos[]` cuando cambia
 * cualquiera de los tres booleanos de `contactos_registrados` (no es una columna: se compara aparte).
 */
export const CAMPO_CONTACTOS_REGISTRADOS = 'contactos_registrados'

/**
 * Campos del perfil fiscal del cliente (lote B4 del plan de contabilidad, `#billing/perfil_fiscal`)
 * que también viajan en `cliente.actualizado` cuando `clientes.asignar_perfil_fiscal` los cambia.
 * No son de `core.clientes`: Horus no los recibe (solo identidad) e Iris relee al cliente.
 */
export const CAMPOS_CLIENTE_FISCAL = ['tipo_impuesto', 'retiene_isr'] as const
export type CampoClienteFiscal = (typeof CAMPOS_CLIENTE_FISCAL)[number]

export const MODALIDADES_ADICIONAL = ['incluido', 'cortesia', 'cobrado'] as const
export type ModalidadAdicional = (typeof MODALIDADES_ADICIONAL)[number]
export const CAMPOS_ADICIONAL_CAMBIADO = [
    'modalidad',
    'identificador',
    'credencial',
    'precio',
    'motivo',
    'primer_periodo',
] as const
export type CampoAdicionalCambiado = (typeof CAMPOS_ADICIONAL_CAMBIADO)[number]

/** Primer periodo de un adicional `cobrado` agregado a mitad de periodo (lo factura A3). */
export const PRIMEROS_PERIODOS_ADICIONAL = ['prorrateado', 'sin_costo'] as const
export type PrimerPeriodoAdicional = (typeof PRIMEROS_PERIODOS_ADICIONAL)[number]

/** Bloqueo o desbloqueo de un adicional por el estado del servicio (`contratos/adicionales.md`). */
interface PayloadBloqueoAdicional {
    servicio_id: number
    cliente_id: number
    empresa_id: number
    asignacion_id: number
    adicional_id: number
    /** usuario de IPTV, correo de la cuenta… (nunca la credencial) */
    identificador: string | null
    modalidad: ModalidadAdicional
    /** estado del servicio que lo causó (`suspendido` al bloquear; `activo` o `limitado` al desbloquear) */
    estado_servicio: EstadoServicio
    /** motivo del cambio de estado del servicio */
    motivo: string | null
}

/** Asignación de un adicional a un servicio (`core.servicios_adicionales`). */
interface PayloadAdicional {
    servicio_id: number
    cliente_id: number
    empresa_id: number
    adicional_id: number
    asignacion_id: number
    modalidad: ModalidadAdicional
}

/**
 * Campos de `catalogo.cambiado` (contrato Iris 0.5.0 §2.3); `coordenadas` solo en routers; `precio`
 * solo en planes (contrato Iris 0.8.0: Iris relee `GET /servicios?plan_id=`).
 */
export type CampoCatalogoCambiado =
    | 'nombre'
    | 'activo'
    | 'coordenadas'
    | 'precio'
    | 'modo'
    | 'routers'
    /** solo planes (plan v3, `contratos/tipos-servicio.md`): cambió el tipo de servicio o sus componentes */
    | 'tipo_servicio'
    | 'componentes'
    /** solo zonas (directorio de clientes, contrato Iris 0.20.0 §16.4): cambió el municipio de la zona */
    | 'municipio'

/** Campos de `cuenta_bancaria.cambiada` (contrato Iris 0.8.0 §7.8); `empresa_id` no se edita. */
export const CAMPOS_CUENTA_BANCARIA_CAMBIADA = [
    'banco_id',
    'numero',
    'alias',
    'titular',
    'tipo',
    'moneda',
    'activa',
] as const
export type CampoCuentaBancariaCambiada = (typeof CAMPOS_CUENTA_BANCARIA_CAMBIADA)[number]

export interface CatalogoEventos {
    /**
     * Directorio de clientes (contrato Iris 0.20.0 §16, `directorio-de-clientes.md` §10.4; internos, no
     * van a Iris): cambió una conexión del Argos directorio (`conectada`, `probada`, `baja`, `sin_acceso`
     * con el motivo en campos, `incompatible`, `recuperada` al volver a responder tras sin acceso o
     * incompatible, `ajustes`). Una vez por cambio de estado: abre o cierra el aviso de la campana
     * (`GET /directorio/avisos`). Nunca credenciales ni secretos.
     */
    'directorio.conexion_cambiada': {
        servidor_id: number | null
        accion: 'conectada' | 'probada' | 'baja' | 'sin_acceso' | 'incompatible' | 'recuperada' | 'ajustes'
        campos: string[]
    }
    /** Cambió el alcance de directorio de un rol o de un usuario (`campos`: `pares`, `excluir_propio`). */
    'directorio.alcance_cambiado': {
        rol_id: number | null
        usuario_id: number | null
        campos: string[]
    }
    // núcleo (A1). `empresa_id` (multiempresa, 2026-10-17): la empresa del servicio; aditivo.
    'servicio.creado': {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        /** null solo en un servicio de `cable` (plan v3, `contratos/tipos-servicio.md`) */
        router_id: number | null
        plan_id: number
        /** siempre presentes desde el lote T1 (`internet` y `['internet']` en lo que no los trae) */
        tipo_servicio: TipoServicio
        componentes: ComponenteServicio[]
    }
    'servicio.estado_cambiado': {
        servicio_id: number
        empresa_id: number
        de: EstadoServicioConPendiente
        a: EstadoServicio
        motivo: string
        /**
         * Solo en la activación de la instalación (`motivo: 'instalacion'`, `contratos/instalacion.md`)
         * cuando viene de otro sistema: p. ej. `iris_orden` y el id de la orden. Aditivo.
         */
        origen_tipo?: string
        origen_id?: string
        /**
         * `iris` (contrato Iris 0.6.0, pedido de A6): el cambio lo provocó algo que nació en Iris (una
         * promesa o reconexión temporal de Iris, su cierre, o el pago de un comprobante de Iris).
         * Notify no avisa al cliente: Iris le explica en la conversación. Ausente en los demás.
         */
        origen?: 'iris'
        /**
         * Solo con `a: 'retirado'` (decisión del PM 17, aditivo): si se piden la orden de retiro a Iris y
         * los equipos «por recuperar». false con la casilla «el equipo ya se entregó» o con el ajuste
         * global `retiro.orden_iris` apagado.
         */
        recuperar_equipo?: boolean
        /** Solo con `a: 'retirado'`: el usuario marcó «el equipo ya se entregó» */
        equipo_entregado?: boolean
    }
    /**
     * `tipo_conexion`, `mac` y `amarre_ip_mac` (semana 2, WISP): el dispatcher de RouterOS (A2)
     * recalcula el estado deseado del servicio y limpia lo del tipo anterior.
     * `empresa` (multiempresa): el servicio pasó a otra empresa (`servicios.cambiar_empresa`);
     * `empresa_anterior_id` solo viene en ese caso. No cambia nada en la red.
     * `motivo: 'plan_temporal'` (lealtad, aditivo): inicio, fin o cancelación de un plan temporal
     * (`core.servicios_planes_temporales`, `plan_temporal_id`); llega con `campos: ['plan']` y se
     * aplica como cualquier cambio de plan (CoA de velocidad, sin cortar la sesión).
     * `motivo: 'promocion_velocidad'` (decisión del PM 34, aditivo): un tramo de promoción de velocidad
     * en un router con velocidad por plan (`pcq_plan`, `arbol_pcq`) pasa el servicio al plan destino al
     * abrir y lo devuelve al cerrar (`promocion_id`, `tramo_id`); llega con `campos: ['plan']` y se
     * aplica como el plan temporal (sin cortar la sesión). No cambia el precio.
     * `motivo: 'union_routers'` (aditivo, `contratos/routers.md`): `routers.unir` pasó el servicio al
     * router que queda, que es **el mismo equipo**; llega con `campos: ['router']`, las direcciones no
     * cambian y la sesión no se corta (el NAS es el mismo). RouterOS lo aplica como siempre.
     * `motivo: 'clave_importada'` (aditivo, `contratos/importar-otros.md` §5.2):
     * `servicios.fijar_clave_importada` escribió en un servicio importado la clave del `/ppp secret`
     * de su router, **la misma que ya usa el CPE**; llega con `campos: ['credenciales']` y `coa` no
     * desconecta. RouterOS reescribe el secret como siempre (mismo valor).
     */
    'servicio.config_cambiada': {
        servicio_id: number
        empresa_id: number
        campos: Array<
            | 'plan'
            | 'ips'
            | 'prefijo_v6'
            | 'router'
            | 'tipo_conexion'
            | 'mac'
            | 'amarre_ip_mac'
            | 'empresa'
            /** cambió `servidor_pppoe_id` (`contratos/red-acceso.md` §3) */
            | 'servidor_pppoe'
            /** cambió `user_ppp` o `pass_ppp` de un PPPoE que sigue PPPoE (nunca los valores; pedido del PM, 5 nov) */
            | 'credenciales'
            /**
             * cambió el precio efectivo (`precio_mensual`: `costo_override` o el plan, también al empezar o
             * terminar un plan temporal con otro precio). Contrato Iris 0.8.0; sin valores. No cambia nada
             * en la red: `coa` lo ignora y RouterOS no tiene nada que corregir
             */
            | 'precio'
            /**
             * cambió el tipo de servicio (plan v3, T1): al pasar a un plan de otro tipo o al cambiar el
             * tipo del plan del servicio. Nunca valores: se relee el servicio. Va con `plan` si cambió el plan
             */
            | 'tipo_servicio'
            /**
             * cambió el punto de acceso (puerto PON o antena, `contratos/antenas.md` §3). Solo inventario: sin
             * Disconnect salvo que venga también `ips` (la IP pasó al rango del punto nuevo)
             */
            | 'punto_acceso'
            /**
             * cambió el usuario o la contraseña de TV de un servicio con IPTV (`contratos/nodo-iptv.md` §7,
             * N-A2): alta de credenciales al pasar a un plan con IPTV, restablecer o ligar un abonado de Nodo.
             * Nunca valores. Distinto de `credenciales` (PPPoE): `coa` y RouterOS lo ignoran (la sesión PPPoE
             * no cambia)
             */
            | 'credenciales_iptv'
        >
        empresa_anterior_id?: number
        /**
         * Router que tenía el servicio, cuando `campos` trae `router` (cambio de router o pasar a cable;
         * null si no tenía, al salir de cable). `routeros` lo limpia también, aunque no tenga en `audit.red`
         * objetos con el `servicio_id` (padres y perfiles del plan). No va con `motivo: 'union_routers'`
         * (el anterior es el mismo equipo). `coa` lo ignora
         */
        router_anterior_id?: number | null
        motivo?: 'plan_temporal' | 'union_routers' | 'promocion_velocidad' | 'clave_importada'
        plan_temporal_id?: number
        /** con `motivo: 'promocion_velocidad'` (decisión del PM 34): la promoción y su tramo */
        promocion_id?: number
        tramo_id?: number
        /** cambio de plan de un pendiente pedido por Iris (contrato 0.10.0 §3.4.5): la orden */
        origen_tipo?: string
        origen_id?: string
    }
    /**
     * Cambiaron datos de ubicación o contacto del servicio (contrato Iris 0.5.0, pedidos A10, A12 y
     * A13): `direccion`, `coordenadas`, `referencia`, `contacto_nombre`, `contacto_telefono`. Solo
     * nombres, nunca valores. Evento propio y no `servicio.config_cambiada`: no cambian nada en la
     * red, y así RouterOS, coa y aaa-cache no reaccionan. No se emite al crear (va en `servicio.creado`).
     * `empresas` = `[empresa_id]`, con la misma forma que `cliente.actualizado` (contrato Iris 0.5.0).
     * Desde Iris 0.10.0 también `nombre` (A45: nombre del servicio) y, con `completar-datos` (A43),
     * `precision_m` y `origen_tipo`/`origen_id` de la orden de Iris.
     */
    'servicio.datos_cambiados': {
        servicio_id: number
        empresa_id: number
        empresas: number[]
        cliente_id: number
        campos: Array<
            | 'nombre'
            | 'direccion'
            | 'coordenadas'
            | 'referencia'
            | 'contacto_nombre'
            | 'contacto_telefono'
            | 'precision_m'
        >
        origen_tipo?: string
        origen_id?: string
    }
    /**
     * Cambió una zona, un plan o un router en lo que otros sistemas muestran (contrato Iris 0.5.0,
     * pedido A15): `nombre` (los tres), `activo` (desactivar o reactivar, los tres) y `coordenadas`
     * (router). Un solo evento para los tres; `catalogo` dice cuál e `id` su id. `empresa_id`: la
     * sugerida de la zona o del router (null = compartido); en `plan` siempre null (los planes no son
     * de una empresa). `campos`: solo nombres, nunca valores (aditivo: se pueden sumar otros).
     */
    'catalogo.cambiado': {
        catalogo: 'zona' | 'plan' | 'router'
        id: number
        empresa_id: number | null
        campos: CampoCatalogoCambiado[]
    }
    /**
     * Cambió algo que altera las colas de un plan (semana 2, `contratos/velocidad.md`): velocidades,
     * reuso, garantizado, ráfaga o prioridad del plan (`router_id: null`, afecta todos los routers)
     * o su excepción en un router (`router_id`), o el `rate_limit_override`. A2 recalcula los
     * padres y perfiles PPP del plan; `aaa-cache` reescribe `aaa:user:*` de sus servicios.
     */
    'plan.velocidad_cambiada': {
        plan_id: number
        router_id: number | null
        campos: string[]
    }
    /**
     * Cambió el control de velocidad de un router (`routers.cambiar_control_velocidad`) o la
     * capacidad del enlace (`routers.editar`). `de`/`a` iguales si solo cambió la capacidad. A2
     * ejecuta el cambio en el router (padres, árbol, PCQ) por lotes.
     */
    /**
     * Servicio eliminado porque nunca se usó (decisión del PM, 29 oct; `contratos/eliminar.md`).
     * La fila de `core.servicios` ya no existe: RouterOS borra lo que le haya creado, Iris lo quita.
     */
    'servicio.eliminado': {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        router_id: number
        /** usuario PPPoE que tenía (null si no era PPPoE); nunca la contraseña */
        user_ppp: string | null
    }
    /**
     * Router eliminado sin historial (`contratos/eliminar.md`). FreeRADIUS regenera sus clientes y
     * el agente WireGuard borra el peer. `empresa_id` = `empresa_sugerida_id` (o null).
     */
    'router.eliminado': {
        router_id: number
        empresa_id: number | null
    }
    'router.control_cambiado': {
        router_id: number
        de: 'simple' | 'arbol_pcq'
        a: 'simple' | 'arbol_pcq'
        capacidad_bajada_kbps: number | null
        capacidad_subida_kbps: number | null
        campos: Array<'control_velocidad' | 'capacidad'>
        motivo: string | null
    }
    /**
     * Cambió la estrategia de control de velocidad de un router o de un plan en él
     * (`routers.cambiar_control_velocidad`, `contratos/control-velocidad.md` §4). A2 la ejecuta por
     * lotes sin cortar (crear → mover → borrar); `aaa-cache` reescribe `aaa:user:*` del router o del plan.
     */
    /**
     * Cambió un perfil de QoS por clases o el perfil de un router (`contratos/qos.md` §4). `routers`:
     * los que lo usan y tienen algún plan con `qos`; el grupo `routeros` los reconcilia.
     */
    'qos.config_cambiada': {
        perfil_id: number
        empresa_id: number | null
        clase_id: number | null
        router_id: number | null
        campos: string[]
        routers: number[]
    }
    /**
     * Terminó el job de mover un punto de acceso a otro router (`contratos/antenas.md` §8): cuántos
     * servicios se movieron, fallaron o quedaron con la IP pública pendiente. Lo lee el panel (isla).
     */
    'punto_acceso.movido': {
        movimiento_id: number
        punto_acceso_id: number
        tipo: 'pon' | 'antena'
        empresa_id: number | null
        de_router_id: number | null
        a_router_id: number
        estado: 'terminado' | 'con_fallos'
        total: number
        movidos: number
        fallidos: number
        ip_publica_pendiente: number
    }
    /**
     * Un servicio con IP pública cambió de router y el router nuevo no tiene IP pública libre (decisión
     * del PM, 3 dic 2026): el servicio se movió igual y conserva su IP pública anterior hasta que alguien
     * decida (`core.servicios.ip_publica_pendiente_desde`). Nunca detiene nada. Lo lee el panel y
     * «Registro de fallos» (advertencia).
     */
    'servicio.ip_publica_pendiente': {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        router_id: number
        de_router_id: number | null
        ipv4: string | null
        motivo: 'sin_ip_publica_libre'
    }
    /**
     * Cambió la red de acceso (`contratos/red-acceso.md` §5): OLT, punto de acceso (puerto PON o
     * antena), VLAN o servidor PPPoE.
     * `routeros` aplica las VLAN y servidores `administrado`; ignora `adoptado`, OLT y puntos de acceso.
     * `campos` solo nombres (más `local_address` cuando cambió el gateway de la red del servidor).
     */
    'red_acceso.cambiada': {
        router_id: number | null
        empresa_id: number | null
        /** `puerto_pon` y `antena` son puntos de acceso (`contratos/antenas.md`) */
        entidad: 'olt' | 'puerto_pon' | 'antena' | 'vlan' | 'servidor_pppoe'
        entidad_id: number
        /** `movida`: el punto de acceso pasó a otro router (`contratos/antenas.md` §8) */
        accion: 'creada' | 'editada' | 'eliminada' | 'adoptada' | 'tomar_control' | 'movida'
        estado: 'administrado' | 'adoptado' | null
        campos: string[]
    }
    /**
     * Cambió el tipo de conexión de un router (decisión del PM, 5 nov; `contratos/tipo-conexion-router.md`):
     * `routers.cambiar_tipo_conexion` (`motivo: 'cambio'`, o `'unificar'` con el mismo tipo: solo pasaron
     * los servicios que diferían) o `routers.editar` sin servicios que cambien (`motivo: 'edicion'`). Cada
     * servicio de `servicios[]` emitió antes su `servicio.config_cambiada` con `tipo_conexion`: la red
     * reacciona por esos; este evento es informativo (panel, Iris, catálogos).
     */
    'router.tipo_conexion_cambiado': {
        router_id: number
        /** empresa sugerida del router; null = compartido */
        empresa_id: number | null
        de: 'pppoe' | 'ip_estatica' | 'dhcp_fija'
        a: 'pppoe' | 'ip_estatica' | 'dhcp_fija'
        /** servicios que pasaron a `a` */
        servicios: number[]
        motivo: 'cambio' | 'unificar' | 'edicion'
    }
    'router.estrategia_cambiada': {
        router_id: number
        /** null = la estrategia del router; un id = la excepción de ese plan en el router */
        plan_id: number | null
        /** Del router: `{ pppoe, ip_estatica, dhcp_fija }` completas; de un plan: la parcial o null */
        de: Record<string, unknown> | null
        a: Record<string, unknown> | null
        capas: Array<'aplicacion' | 'padre' | 'tipo_cola' | 'extras'>
        /** Disconnect por lotes a las sesiones PPPoE (opcional; por defecto conservan lo anterior) */
        reconectar: boolean
        motivo: string | null
    }
    /**
     * Se generó un script de conexión del router (`routers.generar_script`, también al rotar):
     * nuevo token de registro, el anterior deja de valer (`contratos/conexion-routers.md`). Nunca
     * lleva el token, la clave de la API ni el secreto RADIUS.
     */
    'router.conexion_generada': {
        router_id: number
        /** empresa sugerida del router; null si es compartido */
        empresa_id: number | null
        actor: { tipo: string; id: number | null }
    }
    /**
     * El router registró su clave pública WireGuard (por token o pegada a mano). El servicio
     * `wireguard` (A6) relee los peers (`GET /internal/routers/conexion/peers`) y aplica `wg syncconf`.
     * Desde aquí `host` y `nas_ip` del router son `ip_tunel` (RADIUS y CoA por el túnel).
     */
    'router.conexion_registrada': {
        router_id: number
        empresa_id: number | null
        ip_tunel: string
    }
    /** Se invalidó el peer del router (`routers.rotar_conexion`): `wireguard` lo quita. */
    'router.conexion_rotada': {
        router_id: number
        empresa_id: number | null
        ip_tunel: string
    }
    /**
     * El router con túnel dejó de estar vigente (se desactivó, `routers.editar` con `activo: false`,
     * o se eliminó sin historial, `routers.eliminar`). El `wireguard-agente` quita su peer (contrato
     * §6.3). Al reactivarlo se emite otra vez `router.conexion_registrada`.
     */
    'router.conexion_eliminada': {
        router_id: number
        empresa_id: number | null
    }
    /**
     * Cambiaron las redes de clientes de un router (`contratos/corte-identificacion.md` §5 ter.10): el
     * `wireguard-agente` vuelve a pedir los peers, porque un router que manda el corte por el túnel
     * lleva sus redes IPv4 en AllowedIPs. Lo emiten las acciones de redes (A1, pedido en `a6.md`) y, de
     * respaldo, `routeros.reconciliar` cuando corrige `argos-clientes` en un router con túnel.
     */
    'router.redes_cambiadas': {
        router_id: number
        empresa_id: number | null
    }
    /**
     * Cambió la dirección del NAS o el secreto RADIUS de un router (`routers.crear`, `routers.editar`,
     * registro por el túnel) o, en la edición, su `modo_seguridad` (`api` lo saca de FreeRADIUS). A2 regenera
     * los clientes de FreeRADIUS. Nunca lleva el valor del secreto.
     */
    'router.radius_cambiado': {
        router_id: number
        empresa_id: number | null
        campos: Array<'nas_ip' | 'radius_secret' | 'modo_seguridad'>
    }
    /**
     * Servicios adicionales de un servicio (decisión del PM, 19 oct; `contratos/adicionales.md`):
     * streaming, IPTV… Nunca llevan la credencial. A3 factura los `cobrado`; A5 los muestra en el
     * portal. No cambian nada en la red (`aaa-cache` y `routeros` los ignoran).
     */
    'servicio.adicional_agregado': PayloadAdicional & {
        /** `manual`: lo agregó alguien; `plan`: lo trajo el plan al crear el servicio o cambiar de plan */
        origen: 'manual' | 'plan'
        /** solo con `cobrado`: cómo se cobra el periodo en curso (A3) */
        primer_periodo: PrimerPeriodoAdicional | null
        /** nace bloqueado si el servicio está suspendido (se emite además `adicional.bloqueado`) */
        bloqueo: 'vigente' | 'bloqueado'
    }
    'servicio.adicional_cambiado': PayloadAdicional & {
        /** campos que cambiaron; `credencial` solo dice que cambió (nunca el valor) */
        campos: CampoAdicionalCambiado[]
        modalidad_anterior: ModalidadAdicional
    }
    /**
     * El servicio pasó a `suspendido` (o se le agregó un adicional estando suspendido): la cuenta
     * externa (streaming, IPTV) debe bloquearse. Lo consume quien integre esos proveedores; hoy nadie.
     */
    'adicional.bloqueado': PayloadBloqueoAdicional
    /** El servicio salió de `suspendido` (`activo` o `limitado`): la cuenta externa se reactiva. */
    'adicional.desbloqueado': PayloadBloqueoAdicional
    'servicio.adicional_quitado': PayloadAdicional & {
        /** `manual` (quitado a mano), `cambio_plan`, `retiro` o `cambio_empresa` */
        origen: 'manual' | 'cambio_plan' | 'retiro' | 'cambio_empresa'
        motivo: string | null
    }
    'asignacion.cambiada': {
        servicio_id: number
        empresa_id: number
        ipv4: string[]
        prefijo_enlace_v6: string | null
        prefijo_delegado_v6: string | null
        inicio: string
        fin: string | null
    }

    // aaa (A2)
    'sesion.iniciada': PayloadSesion
    /**
     * `motivo` = `causa_fin` de la sesión: `Acct-Terminate-Cause` del NAS (`User-Request`,
     * `Lost-Carrier`…), `NAS-Reboot`, `Sesion-Reemplazada` o `sin_interim` (cierre del cron de
     * sesiones colgadas). Agregado en la semana 3; los consumidores que no lo lean no cambian.
     */
    'sesion.terminada': PayloadSesion & { motivo: string | null }
    /**
     * Caídas repetidas (A2, pedido A6 de Iris): el servicio acumuló `sesiones` sesiones terminadas
     * (sin contar las causas ignoradas: Disconnect de Argos, reinicio del router, cierre del cron)
     * entre `desde` y `hasta`, dentro de `ventana_minutos`, con `umbral` como mínimo. A lo sumo uno
     * por servicio y ventana. Lo reenvía A6 por webhook a Iris (ticket proactivo).
     */
    'servicio.caidas_repetidas': {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        router_id: number
        /** Sesión cuyo cierre cruzó el umbral */
        sesion_id: number
        sesiones: number
        /** ISO: fin de la primera sesión contada / de la última (la que cruzó el umbral) */
        desde: string
        hasta: string
        umbral: number
        ventana_minutos: number
        /** Sesiones contadas por `causa_fin` (`Lost-Carrier`, `User-Request`, …) */
        causas: Record<string, number>
    }
    /**
     * Falla general de red (decisión del PM 31, contrato Iris 0.13.0): muchos servicios del mismo
     * `alcance` cayeron a la vez. Uno por empresa afectada con el mismo `incidente_id`; cada uno lleva
     * solo los servicios de esa empresa (`ids` hasta 5000; el resto por `GET /incidentes-red/:id/servicios`).
     * Nunca nombres ni direcciones.
     */
    'red.falla_general_abierta': PayloadFallaGeneral
    /** El incidente se cerró (los servicios volvieron o se cerró a mano); `hasta` lleno. */
    'red.falla_general_cerrada': PayloadFallaGeneral
    /**
     * Respaldo del corte de cable (A6, `contratos/tipos-servicio.md` §6, Iris 0.15.0 §13.2): SmartOLT no
     * puede cortar o reconectar el CATV y se pide a Iris. `estado_argos` es interno (no sale a Iris):
     * `sin_iris` cuando no hay un Iris ≥ 0.15.0 con la marca `corte_manual` (alerta interna).
     */
    'servicio.corte_manual_solicitado': PayloadCorteManual
    /**
     * CATV por SmartOLT (T3b) o por el ACS (T3c), `contratos/tipos-servicio.md` §5 y §5 bis: cambió lo
     * confirmado del CATV del servicio (`equipos_servicio.catv_estado`). No va a Iris.
     */
    'catv.estado_cambiado': {
        servicio_id: number
        empresa_id: number
        cliente_id: number | null
        de: 'habilitado' | 'deshabilitado' | 'no_soportado' | null
        a: 'habilitado' | 'deshabilitado' | 'no_soportado' | null
        orden_id: number
        via: 'smartolt' | 'acs'
    }
    /**
     * Una orden de CATV no se pudo hacer (SmartOLT dijo «CATV not supported», el equipo rechazó el
     * parámetro o se agotaron los intentos); sale antes del respaldo a Iris. No va a Iris.
     */
    'catv.fallido': {
        servicio_id: number
        empresa_id: number
        orden_id: number
        accion: 'cortar' | 'reconectar'
        via: 'smartolt' | 'acs'
        error: string
    }
    /** La misma solicitud cancelada (el servicio se reactivó antes de que Iris la resolviera). */
    'servicio.corte_manual_cancelado': PayloadCorteManual
    /**
     * Interno (A6): Argos aplicó un `corte_manual.estado_cambiado` de Iris (§6.6). Lo consumen las
     * alertas (`no_realizada`) y el panel. Nunca sale a Iris.
     */
    'corte_manual.estado_aplicado': {
        solicitud_id: number
        servicio_id: number
        empresa_id: number
        cliente_id: number | null
        accion: 'corte' | 'reconexion'
        de: string
        a: 'en_curso' | 'resuelta' | 'cancelada' | 'no_realizada'
        motivo_codigo: 'sin_acceso' | 'equipo_no_encontrado' | 'otro' | null
        referencia: string | null
        referencia_tipo: 'orden' | 'ticket' | null
    }
    /**
     * Promoción de velocidad (decisión del PM 18): empezó un tramo (días completos o franja horaria) y el
     * servicio tiene la velocidad de la promoción. `coa` no lo consume: la API ya pidió el CoA con
     * `sesion.velocidad_solicitada`; RouterOS recalcula la cola del servicio. `cambia_precio` sin valores.
     */
    'servicio.promocion_velocidad_iniciada': PayloadTramoPromocion
    /** Terminó el tramo (fin, cancelación, se quitó del servicio o retiro): vuelve la velocidad del plan. */
    'servicio.promocion_velocidad_terminada': PayloadTramoPromocion & { motivo: string }
    /** Se creó, asignó, quitó o canceló una promoción de velocidad (catálogo; sin cambios de red). */
    'promocion_velocidad.cambiada': {
        promocion_id: number
        empresa_id: number
        accion: 'creada' | 'asignada' | 'quitada' | 'cancelada'
        servicios: number[]
    }
    /**
     * Ajustes de operación (`ajustes_operacion.editar`): `empresa_id` null = globales; solo los nombres
     * de las claves (`retiro.orden_iris`, `caidas.umbral`…), nunca valores.
     */
    'operacion.config_cambiada': { empresa_id: number | null; claves: string[] }
    /** Se generó un código para identificarse en el portal (decisión del PM 19). Nunca el código. */
    'servicio.codigo_identificacion_emitido': { servicio_id: number; empresa_id: number; expira_en: string }
    /**
     * Se pidió recuperar la contraseña del panel y existe el usuario (decisión del PM 22). Nunca el
     * token ni el correo. Solo para la bitácora y alertas; el correo ya salió al confirmar.
     */
    'usuario.recuperacion_solicitada': { usuario_id: number }
    /**
     * La contraseña se cambió con un enlace de recuperación: sus sesiones se cerraron y sus tokens
     * `atk_` se revocaron (NUC-3; los del usuario técnico de una integración se conservan).
     */
    'usuario.contrasena_restablecida': {
        usuario_id: number
        sesiones_cerradas: number
        tokens_revocados: number
        tokens_conservados: number
    }
    /**
     * Respaldos (A6, fase E de `contratos/respaldos-y-migracion.md` §6): el servicio `backup` terminó un
     * respaldo (manual o diario) y quedó en la lista. Nunca contenido ni rutas del servidor.
     */
    'respaldo.creado': {
        respaldo_id: number
        clave: string
        tamano_bytes: number | null
        cifrado: boolean
        origen: 'manual' | 'programado'
        ubicacion: 'local' | 'local_y_remoto' | 'solo_local'
    }
    /** El respaldo falló (o no se pudo pedir al servicio): `causa` en español, sin rutas ni secretos. */
    'respaldo.fallido': {
        respaldo_id: number
        origen: 'manual' | 'programado'
        causa: string
    }
    /** Alguien descargó un respaldo cifrado (también cada reanudación por rango que empieza en 0). */
    'respaldo.descargado': {
        respaldo_id: number
        usuario_id: number | null
        parte: 'dump' | 'comprobantes'
    }
    /** Se borró un respaldo manual (local y, si había, la copia remota). Nombre propuesto por A6. */
    'respaldo.borrado': {
        respaldo_id: number
        clave: string
        usuario_id: number | null
        /** por qué se borró (5 a 500 caracteres, escrito en el panel) */
        motivo: string
    }
    /**
     * Terminó una exportación portable de una empresa (fase X de `contratos/respaldos-y-migracion.md`
     * §5.2): el .zip con un CSV por entidad está listo para descargar. Nunca contenido ni rutas.
     */
    'exportacion.generada': {
        exportacion_id: number
        empresa_id: number
        formato: 'csv'
        /** entidades que lleva el archivo (todas las del formato canónico, también las vacías) */
        entidades: string[]
        /** filas por entidad (`clientes`, `servicios`, `facturas`…) */
        filas: Record<string, number>
        tamano_bytes: number
        /** quien la pidió (null: consola o sistema) */
        usuario_id: number | null
    }
    /** Desconexión manual pedida desde el panel o la API; la ejecuta `coa` (Disconnect-Request). */
    'sesion.desconexion_solicitada': {
        sesion_id: number
        servicio_id: number | null
        nas_ip: string | null
        acct_session_id: string
        user_ppp: string
        motivo: string
        /**
         * `sondeo` (router sin RADIUS): no la ejecuta `coa` sino el dispatcher de RouterOS con
         * `/ppp active remove` (`contratos/pppoe-local.md` §4). Ausente = `accounting`.
         */
        origen?: 'accounting' | 'sondeo'
    }
    /**
     * Sincronizar plan (`planes.sincronizar`, `contratos/control-velocidad.md` §5): `coa` manda un CoA
     * (nunca Disconnect) con `Mikrotik-Rate-Limit = rate_limit` si la sesión sigue abierta y el servicio
     * sigue en `estado`.
     */
    'sesion.velocidad_solicitada': {
        sesion_id: number
        servicio_id: number
        nas_ip: string
        acct_session_id: string
        user_ppp: string
        estado: 'activo' | 'limitado'
        rate_limit: string
        motivo: string
    }
    /** `servicio_id` null solo en una desconexión manual de una sesión sin servicio conocido. */
    'coa.fallido': { servicio_id: number | null; nas_ip: string; tipo: 'coa' | 'disconnect'; error: string }
    /**
     * El dispatcher de RouterOS (A2, `app/network/routeros`) agotó los reintentos contra la API
     * REST del router. `servicio_id` null en una reconciliación del router completo. El
     * reconciliador vuelve a aplicar el estado deseado cuando el router responde.
     */
    'routeros.fallido': {
        servicio_id: number | null
        router_id: number
        /** Comando legible que falló (`queue/simple add`, `ip/firewall/address-list remove`…) o `reconciliar` */
        operacion: string
        error: string
    }
    /** `aaa` no respondió su health check durante el umbral (60 s). `desde` = primer fallo. */
    'aaa.caido': { nodo: string; desde: string; ultimo_error?: string | null }
    /** `aaa` volvió a responder. `desde` = inicio de la caída, `hasta` = primer health check bueno. */
    'aaa.recuperado': { nodo: string; desde: string; hasta: string; ultimo_error: string | null }

    /**
     * Cambiaron datos del cliente que muestran otros sistemas (contrato Horus §2.3): `nombre`,
     * `tipo` o `codigo` (hoy inmutable; se reserva para un cambio futuro), o su identificación de
     * receptor FEL: `nit_cui` y `tipo_documento_fiscal` (reclasificado al editar); y, para la
     * instantánea de Iris (contrato Iris 0.3.1 §2.2), `telefono`, `movil`, `direccion`,
     * `coordenadas` y `zona_id`; desde Iris 0.5.0, `email` (A11) y `referencia` (A12). Solo nombres de
     * campos, nunca valores. Sin `empresa_id`: el cliente
     * no es de una empresa, sus servicios sí. Lo consumen los workers de webhooks a Horus (solo los
     * campos de identidad; sin ellos no envía) y a Iris (todos) (A6).
     */
    'cliente.actualizado': {
        cliente_id: number
        /** también `tipo_impuesto` y `retiene_isr` (perfil fiscal, B4) y `contactos_registrados` (Iris 0.15.1) */
        campos: Array<CampoClienteActualizado | CampoClienteFiscal | typeof CAMPO_CONTACTOS_REGISTRADOS>
    }
    /**
     * Contrato Iris 0.9.0 §6.6 (A30): un ticket del cliente cambió de estado en Iris (webhook
     * `ticket.estado_cambiado`). Para notify: con `a = resuelto` («revisa y confirma»,
     * `puede_confirmar`) o `cerrado`, avisa al cliente. Nunca el cuerpo de un mensaje ni un motivo
     * escrito por una persona. `ticket_id` es el id de Iris (texto).
     */
    'soporte.ticket_estado_cambiado': {
        ticket_id: string
        numero: string | null
        empresa_id: number | null
        cliente_id: number
        servicio_id: number | null
        origen: string | null
        de: string | null
        a: string
        puede_confirmar: boolean
        webhook_id: string
    }
    /**
     * Contrato Iris 0.9.0 §6.6 (A30): hay una respuesta en el ticket (webhook `ticket.respondido`).
     * Para notify: «tienes una respuesta en tu ticket TK-…»; con `aviso_por_correo` no manda correo
     * (Iris ya lo mandó); con `masivo` (falla general), un solo aviso por cliente.
     */
    'soporte.ticket_respondido': {
        ticket_id: string
        numero: string | null
        empresa_id: number | null
        cliente_id: number
        mensaje_id: string | null
        autor_tipo: 'agente' | 'sistema'
        masivo: boolean
        aviso_por_correo: boolean
        webhook_id: string
    }
    /**
     * Contrato Iris 0.9.0 §6.6 y §11.7 (A31): una solicitud de servicio del cliente cambió de estado
     * (webhook `solicitud_servicio.estado_cambiado`, `a` = `estado_cliente`). Para notify: avisa al cliente.
     */
    'soporte.solicitud_estado_cambiado': {
        solicitud_id: string
        numero: string | null
        empresa_id: number | null
        cliente_id: number
        tipo: string | null
        servicio_id: number | null
        de: string | null
        a: string
        webhook_id: string
    }
    /**
     * Contrato Iris 0.10.0 §3.5 (A42) y 0.10.1 §3.8 (A46): se creó, editó o quitó un contacto del
     * cliente. `campos[]` solo nombres (`nombre`, `relacion`, `servicios`, `permisos`, `telefonos`,
     * `persona_cliente_id`); nunca números ni documentos. `persona_anterior_id` y `motivo:
     * vinculo_roto` cuando el vínculo se rompe (los dos titulares reciben aviso). `numeros_agregados`:
     * cuántos números nuevos hay (notify avisa al titular con los números enmascarados).
     */
    'cliente.contactos_cambiados': {
        cliente_id: number
        empresa_id: number | null
        contacto_id: number
        accion: 'creado' | 'editado' | 'quitado'
        campos: Array<'nombre' | 'relacion' | 'servicios' | 'permisos' | 'telefonos' | 'persona_cliente_id'>
        persona_cliente_id: number | null
        persona_anterior_id?: number | null
        motivo?: 'vinculo_roto'
        numeros_agregados?: number
    }
    /**
     * Contrato Iris 0.10.0 §3.4.3 (A41): se registró una identidad del titular (versión nueva). Nunca
     * el número del documento ni la foto.
     */
    'cliente.identidad_registrada': {
        cliente_id: number
        empresa_id: number | null
        identidad_id: number
        documento_tipo: 'dpi' | 'pasaporte'
        metodo: 'foto_documento' | 'revision_panel'
        origen_tipo: string | null
        origen_id: string | null
    }
    /**
     * Contrato Iris 0.10.0 §3.4.4 (A39): el servicio pendiente pasó a otro titular. `existente`: el
     * titular ya era cliente (documento y nombre normalizado iguales); notify le manda un aviso
     * informativo. `motivo_codigo` sin el texto (queda en la auditoría). Nunca documento ni identidad.
     * `tipo_titular` (Iris 0.14.1): `persona` o `empresa` (con representante).
     */
    'servicio.titular_cambiado': {
        servicio_id: number
        empresa_id: number
        de_cliente_id: number
        a_cliente_id: number
        existente: boolean
        posible_duplicado: boolean
        de_cliente_eliminado: boolean
        motivo_codigo: 'menor_de_edad' | 'otro'
        origen_tipo: string | null
        origen_id: string | null
        tipo_titular: 'persona' | 'empresa'
    }

    // billing (A3)
    'factura.emitida': PayloadFactura
    'factura.vencida': PayloadFactura
    'factura.anulada': PayloadFactura
    'pago.registrado': PayloadPago
    'pago.anulado': PayloadPago
    /**
     * B: el saldo pequeño que dejó el pago se cerró como gasto (`5.3.05 / CxC`, sin tocar IVA ni DTE);
     * las facturas quedaron cubiertas y sus servicios ya se reevaluaron en la acción
     */
    'pago.diferencia_cerrada': {
        pago_id: number
        empresa_id: number
        /** pagador */
        cliente_id: number
        facturas: number[]
        monto: Dinero
    }
    /**
     * Contracargo abierto en la pasarela sobre un pago registrado (Recurrente `dispute.*`): sin acción
     * automática; A6 avisa a contabilidad. Una vez por pago (los `dispute.update` no lo repiten)
     */
    /**
     * Una parte de un pago salió de una factura al saldo a favor del cliente (Anticipos) o a otra
     * factura del mismo cliente y empresa (`pagos.desaplicar`, `pagos.reasignar` o `facturas.anular`
     * con `pagos.modo`). Los servicios ya se re-evaluaron en la acción; `facturas` = origen y destino
     * (el consumidor FEL certifica el aviso destino si quedó cubierto)
     */
    'pago.reasignado': {
        reasignacion_id: number
        pago_id: number
        empresa_id: number
        /** pagador (= dueño de las facturas: un pago de terceros no se reasigna) */
        cliente_id: number
        factura_origen_id: number
        destino: 'saldo_a_favor' | 'factura'
        factura_destino_id: number | null
        facturas: number[]
        monto: Dinero
        motivo: string
        origen: 'manual' | 'anulacion_factura'
        /** la factura anulada que movió el pago (solo con `origen = anulacion_factura`) */
        anulacion_factura_id: number | null
        servicios: number[]
    }
    'pago.disputa_abierta': {
        pago_id: number
        empresa_id: number
        /** cobro en línea (`billing.pasarela_cobros.id`) */
        cobro_id: number
        /** pagador */
        cliente_id: number
        monto: Dinero
        proveedor: string
        /** razón del emisor o del tarjetahabiente (`fraudulent`, `duplicate`…); null si no viene */
        motivo: string | null
    }
    /**
     * Decisión del PM (19 oct): lo que sería una factura de Q0 (mes gratis, descuento del 100 %, cargo
     * sin costo, canje) es una bonificación interna; sin CxC ni documento para el cliente
     */
    'bonificacion.registrada': {
        bonificacion_id: number
        empresa_id: number
        cliente_id: number
        servicio_id: number | null
        /** YYYY-MM-DD */
        periodo: string
        origen: 'mes_gratis' | 'descuento_100' | 'cargo_sin_costo' | 'canje'
        /** valor con IVA de lo bonificado */
        bruto: Dinero
    }
    /** nota de crédito sobre el saldo de una factura; el servicio ya se re-evaluó en la acción */
    'nota_credito.emitida': PayloadNotaCredito
    /** la NCRE de la nota la rechazó la SAT en definitivo y la nota se anuló con su reverso (fase 3) */
    'nota_credito.anulada': {
        nota_credito_id: number
        empresa_id: number
        factura_id: number
        cliente_id: number
        monto: Dinero
        motivo: string
    }
    'promesa.creada': PayloadPromesa
    'promesa.cumplida': PayloadPromesa
    'promesa.incumplida': PayloadPromesa
    /** cancelada (supervisor, vencida sin aprobar, reconexión sin pago) o rechazada por un supervisor */
    'promesa.cancelada': PayloadPromesaCancelada
    /** el cliente (portal) o un operador (panel) subió un comprobante; queda pendiente de revisión */
    'comprobante.recibido': PayloadComprobante
    /** se aprobó y ya es un pago (`pago_id`); el pago emite además `pago.registrado` */
    'comprobante.aprobado': PayloadComprobante
    /** se rechazó con `motivo`; la referencia queda libre para subirlo de nuevo */
    'comprobante.rechazado': PayloadComprobante

    /**
     * billing (A3, D0): cambió una cuenta de pasarela (alta, edición, prueba, activación). `campos`
     * son columnas, nunca valores: las credenciales y el secreto del webhook no viajan.
     */
    'pasarela.config_cambiada': {
        pasarela_cuenta_id: number
        empresa_id: number
        proveedor: string
        campos: string[]
    }

    // ledger (A3)
    /**
     * Se abrió un turno de caja (diseño «Abrir y cerrar caja», aprobado el 16 dic 2026). `esperado`
     * = lo que debía haber (lo que dejó el turno anterior o el fondo fijo), `contado` = lo contado al
     * abrir, `diferencia` = contado − esperado (no se carga a nadie). `motivo` = código de
     * `MOTIVOS_APERTURA` (null si cuadra); la nota no viaja. `turno_anterior_id` y
     * `entrega_recibe_id` (quien recibió o debe recibir la entrega del turno anterior) son para el
     * aviso de notify cuando hay diferencia.
     */
    'caja.abierta': {
        caja_id: number
        empresa_id: number
        turno_id: number
        cajero_id: number | null
        esperado: Dinero
        contado: Dinero
        diferencia: Dinero
        motivo: 'falto_al_cerrar' | 'se_tomo_cambio' | 'error_al_contar' | 'otro' | null
        turno_anterior_id: number | null
        entrega_recibe_id: number | null
    }
    'caja.cerrada': {
        caja_id: number
        empresa_id: number
        cajero_id: number | null
        esperado: Dinero
        contado: Dinero
        diferencia: Dinero
    }
    /**
     * La cadena de hash del libro de la empresa no verifica (contrato de localización fiscal
     * §10.10): el sello `sello` guarda `esperado` y el recálculo dio `obtenido`. Lo emite el
     * sellador o la verificación diaria, una vez por (empresa, sello).
     */
    'libro.integridad_rota': {
        empresa_id: number
        sello: number
        asiento_id: number | null
        esperado: string
        obtenido: string
    }
    /**
     * Cambió el bloqueo `tipo` del libro de la empresa (contrato de localización fiscal §10.4):
     * `hasta` es el vigente nuevo (null = sin bloqueo de ese tipo) y `anterior` el que había.
     */
    'libro.bloqueo_cambiado': {
        empresa_id: number
        tipo: 'global' | 'ventas' | 'compras' | 'impuestos' | 'duro'
        hasta: string | null
        anterior: string | null
    }
    /**
     * Cambió a qué cuenta de ingreso va lo que se cobra en la empresa (`libro.asignar_cuentas`,
     * `contratos/cuentas-ingreso.md`). Defecto: `clave`, `de` y `a`; plan, concepto o adicional: una
     * entrada por cada uno en `referencias[]`. Códigos de la cuenta propia (null = la de siempre o, en
     * defecto, la de fábrica); nunca montos. Solo afecta las facturas que se emitan desde ahora.
     */
    'libro.cuentas_ingreso_cambiadas': {
        empresa_id: number
        ambito: 'defecto' | 'plan' | 'concepto' | 'adicional'
        clave: 'internet' | 'cable' | 'iptv' | 'adicional' | 'concepto' | null
        referencias: Array<{
            id: number
            componente: 'internet' | 'cable' | 'iptv' | null
            de: string | null
            a: string | null
        }>
        componente: 'internet' | 'cable' | 'iptv' | null
        de: string | null
        a: string | null
    }
    /**
     * Un cron (`proceso`: `facturas.generar`, `facturas.vencer_pendientes`) no pudo contabilizar
     * `documentos` porque `fecha` cae bajo el bloqueo `tipo` (hasta `hasta`). Quedan pendientes y
     * se reintentan en la siguiente corrida. Uno por corrida, empresa y tipo.
     */
    /**
     * `cierres.verificar` corrió la lista de verificación de cierre de la empresa (§10.5):
     * `periodo` AAAA-MM o AAAA; `anomalias` = claves en anomalía sin supervisar.
     */
    'libro.checks_verificados': {
        empresa_id: number
        tipo: 'mensual' | 'impuestos' | 'anual'
        periodo: string
        anomalias: string[]
    }
    'libro.proceso_bloqueado': {
        empresa_id: number
        proceso: string
        tipo: 'global' | 'ventas' | 'compras' | 'impuestos' | 'duro'
        hasta: string | null
        fecha: string
        documentos: number
        ejemplos: number[]
    }
    /**
     * Cierre anual (§9.1, fase 6 PR C): el ejercicio `anio` de la empresa quedó cerrado (resultados
     * en cero, traslado a 3.3.01, reserva legal y diciembre cerrado). Montos con 2 decimales.
     */
    'ejercicio.cerrado': {
        empresa_id: number
        cierre_id: number
        anio: number
        resultado: string
        isr: string
        reserva_legal: string
    }
    /** Un admin reabrió el ejercicio: los asientos del cierre se revirtieron y diciembre quedó abierto. */
    'ejercicio.reabierto': {
        empresa_id: number
        cierre_id: number
        anio: number
        motivo: string
    }
    /**
     * Emisión oficial con folio de un libro legal (§7, fase 6 PR D): `desde`/`hasta` meses completos,
     * folios usados y SHA-256 del archivo guardado. `reimpresion_de` = la emisión anterior que cubría
     * el rango (null si es la primera).
     */
    'libro.emitido': {
        emision_id: number
        empresa_id: number
        libro: 'diario' | 'mayor' | 'compras' | 'ventas'
        desde: string
        hasta: string
        folio_inicial: number
        folio_final: number
        formato: 'pdf' | 'xlsx'
        sha256: string
        reimpresion_de: number | null
    }

    // notify (A6)
    'notificacion.enviada': {
        cliente_id: number
        canal: CanalNotificacion
        evento_origen: string
        estado: 'enviado' | 'fallido'
    }
    /**
     * Contrato Iris 0.9.0 §12.5 (A37): cambió el estado de la bienvenida de un servicio en algún
     * canal (al programarla, al enviarse o fallar, y con el acuse de WhatsApp de Iris). Uno por cambio.
     * `canales[]` siempre trae los tres canales. Nunca el texto ni las cuentas.
     */
    'servicio.bienvenida_cambiada': {
        bienvenida_id: number
        servicio_id: number
        empresa_id: number | null
        cliente_id: number
        origen_tipo: 'iris_orden' | null
        origen_id: string | null
        canales: Array<{
            canal: 'whatsapp' | 'correo' | 'telegram'
            estado: 'pendiente' | 'enviada' | 'fallida' | 'omitida'
            motivo: string | null
            aviso_id: string | null
        }>
        reenvio: boolean
    }
    /**
     * Contrato Iris 0.9.0 §12.2 (A32, A6): terminó un aprovisionamiento pedido desde Iris (uno final
     * por aprovisionamiento). Nunca la clave Wi-Fi ni credenciales. `senal` con ONT: rx/tx en dBm.
     */
    'instalacion.aprovisionada': PayloadInstalacion & {
        servicio_estado: string
        equipo: {
            tipo: TipoEquipoCliente
            serie: string | null
            mac: string | null
            unidad_id: number | null
        }
        senal: { rx_dbm: number | null; tx_dbm: number | null } | null
        activado_en: string
        /**
         * 0.17.0 (paso Nodo, `contratos/nodo-iptv.md` §7): solo si el aprovisionamiento tuvo paso Nodo.
         * Usuario de TV, estado en Nodo y decodificadores; **nunca** la contraseña.
         */
        iptv?: {
            usuario: string | null
            estado: string | null
            equipos: Array<{
                equipo_id: string
                mac: string | null
                serie: string | null
                modo: 'stb' | 'app' | null
                tipo: string | null
            }>
        }
    }
    'instalacion.fallida': PayloadInstalacion & {
        causa: CausaAprovisionamiento
        reintentable: boolean
        /** texto para la persona, sin secretos */
        detalle: string | null
        /** 0.17.0: el `code` del problema de Nodo, solo con `nodo_rechazo` */
        codigo_nodo?: string | null
    }
    /**
     * Contrato Iris 0.9.0 §12.4 (A35, A6): se resolvió un cambio de Wi-Fi. Nunca el SSID ni la clave.
     * Con `aplicado`, notify avisa al titular por sus canales registrados.
     */
    'equipo.wifi_resuelto': {
        solicitud_id: number
        servicio_id: number
        empresa_id: number
        cliente_id: number
        origen_tipo: 'iris_orden' | 'iris_ticket' | 'iris_conversacion'
        origen_id: string
        idempotency_key: string | null
        estado: 'aplicado' | 'fallido'
        causa: 'equipo_sin_gestion' | 'equipo_sin_respuesta' | 'rechazado_por_equipo' | 'otro' | null
    }
    /**
     * Contrato Iris 0.9.0 §12.5 (A37): se pidió reenviar la bienvenida de un servicio
     * (`servicios.reenviar_bienvenida`). Interno de notify: su worker la programa por los canales
     * pedidos (`canales` null = todos) con el origen de envíos `origen_envios`. No va a Iris (Iris recibe
     * `servicio.bienvenida_cambiada`).
     */
    'servicio.bienvenida_solicitada': {
        bienvenida_id: number
        servicio_id: number
        empresa_id: number | null
        cliente_id: number
        origen_tipo: 'iris_orden' | null
        origen_id: string | null
        origen_envios: string
        canales: Array<'whatsapp' | 'correo' | 'telegram'> | null
    }
    /**
     * Cambió la configuración de canales de notificación (global si `empresa_id` es null). Los
     * procesos que envían recargan la suya (regla 5). `campos` son columnas, nunca valores.
     */
    'notificaciones.config_cambiada': {
        configuracion_id: number
        empresa_id: number | null
        campos: string[]
    }
    /**
     * notify (R1, `contratos/recordatorios.md`): se creó, editó, retiró, se fijó por defecto (o dejó de
     * serlo) una plantilla de recordatorio, o se personalizaron o quitaron los recordatorios de un
     * servicio. `campos` son nombres, nunca valores; `pasos` = cambiaron los pasos.
     */
    'recordatorios.plantilla_cambiada': {
        plantilla_id: number
        empresa_id: number
        campos: string[]
        pasos: boolean
    }
    /**
     * notify (R1): cambió la plantilla de recordatorio de un servicio o de una suscripción (uno de los
     * dos, el otro null). `plantilla_id` null = vuelve a la por defecto de la empresa; `personalizada`
     * = la que rige es la personalizada del servicio.
     */
    'recordatorios.asignacion_cambiada': {
        empresa_id: number
        servicio_id: number | null
        suscripcion_id: number | null
        plantilla_id: number | null
        personalizada: boolean
    }

    /**
     * portal (A5, `contratos/control-velocidad.md` §10.6–10.7): la URL de corte de una empresa
     * (`empresa_id`, campos `['url_corte']`) o la configuración global del portal de corte
     * (`empresa_id: null`; `portal_v4`, `portal_v6`, `portal_puerto`, `modo_suspension`). Solo nombres,
     * nunca valores: quien los necesite relee (`GET /internal/corte/configuracion`).
     */
    'portal.config_cambiada': {
        empresa_id: number | null
        campos: string[]
        /**
         * Solo con `campos: ['corte_identificacion']` (`routers.editar`): el router cuyo modo de
         * identificación cambió. `routeros` reconcilia solo ese router (`contratos/corte-identificacion.md`).
         */
        router_id?: number
    }

    /**
     * portal (A5, `contratos/corte-identificacion.md`): se emitió el código de corte de una suspensión
     * en un router en modo `codigo` (la regla `/ip proxy access` del suspendido lo lleva). **Nunca el
     * código**: es lo que da acceso a la página de corte de ese servicio.
     */
    'portal.codigo_corte_emitido': {
        codigo_corte_id: number
        servicio_id: number
        empresa_id: number
        cliente_id: number
        router_id: number
    }

    // fiscal (A3, `contratos/localizacion-fiscal.md` §10.3)
    'fiscal.localizacion_instalada': {
        empresa_id: number
        pais: string
        /** versión instalada, p. ej. `gt-2026.1` */
        codigo: string
        /** versión anterior; null en la primera instalación */
        de_codigo: string | null
    }
    /** invalida la caché de parámetros (regla 5); null = valor global de la instalación */
    'fiscal.parametros_cambiados': {
        empresa_id: number | null
        claves: string[]
        /** YYYY-MM-DD: la vigencia más antigua de lo insertado */
        vigente_desde: string
    }
    /** nunca lleva valores secretos */
    'fiscal.config_cambiada': {
        empresa_id: number
        campos: Array<
            | 'regimen'
            | 'fel_modo'
            | 'proveedor'
            | 'credenciales'
            | 'establecimientos'
            | 'frases'
            /** marca «agente de retención del IVA» (designación SAT): siempre junto con `frases` */
            | 'agente_retenedor_iva'
        >
    }
    /**
     * Calendario fiscal (fase 7 PR A, §11.3 y §21): una obligación sin presentar alcanzó un umbral
     * (`umbral` 7, 3, 1 o 0 días). Una vez por obligación y umbral; `dias` = días calendario que
     * faltan (igual al umbral salvo que el cron haya estado detenido). Lo emite el cron.
     */
    'fiscal.vencimiento_proximo': {
        obligacion_id: number
        empresa_id: number
        impuesto: string
        periodo_desde: string
        periodo_hasta: string
        formulario: string | null
        vence_en: string
        dias: number
        umbral: number
    }
    /**
     * Pequeño contribuyente: lo facturado del año (libro de ventas) alcanzó `umbral_pct` del
     * `pc_limite_anual`. Una vez por umbral y año. Montos con 2 decimales.
     */
    'fiscal.limite_pc': {
        empresa_id: number
        umbral_pct: string
        acumulado: string
        limite: string
        anio: number
    }
    /**
     * Declaraciones (fase 7 PR B, §9.3, §10.6 y §11.3): borradores que el sistema nunca presenta.
     * `monto` = `a_pagar` del borrador (en `pagada`, lo pagado con mora y multa). `version` 1, 2…
     */
    'declaracion.calculada': PayloadDeclaracion
    'declaracion.revisada': PayloadDeclaracion
    'declaracion.presentada': PayloadDeclaracion
    'declaracion.pagada': PayloadDeclaracion
    'declaracion.pago_anulado': PayloadPagoDeclaracionAnulado
    // FEL (A3, `contratos/localizacion-fiscal.md` §11.3)
    'dte.certificado': {
        dte_id: number
        empresa_id: number
        documento_tipo: 'factura' | 'nota_credito' | 'nota_debito'
        documento_id: number
        tipo_dte: string
        autorizacion: string
        serie: string | null
        numero: string | null
        contingencia: boolean
    }
    /** `definitivo: false` = se agotaron los reintentos automáticos (sigue en error_temporal) */
    'dte.rechazado': {
        dte_id: number
        empresa_id: number
        documento_tipo: 'factura' | 'nota_credito' | 'nota_debito'
        documento_id: number
        error: string
        definitivo: boolean
    }
    'dte.anulado': {
        dte_id: number
        empresa_id: number
        documento_tipo: 'factura' | 'nota_credito' | 'nota_debito'
        documento_id: number
        motivo: string
    }
    'fel.contingencia_cambiada': {
        empresa_id: number
        activa: boolean
        motivo: string
    }
    'factura.sustituida': {
        factura_id: number
        nueva_factura_id: number
        empresa_id: number
        servicio_id: number | null
        cliente_id: number
        motivo: string
    }
    /**
     * Cobros y bancos (contrato de localización fiscal §10.3 y §10.9, fase 4). `proveedor` es el código
     * del proveedor de cobro (`falsa`, `agente`, `debito`); `pagos` los ids incluidos (sin contracargos).
     */
    'cobros.liquidados': {
        liquidacion_id: number
        empresa_id: number
        proveedor: string
        bruto: Dinero
        comision: Dinero
        neto: Dinero
        pagos: number[]
    }
    /**
     * Efectivo depositado en el banco (queda en 1.1.11 hasta conciliarse): de un turno abierto
     * (`origen = turno`) o, desde B1, de la custodia de quien deposita (`origen = custodia`, sin caja).
     */
    'caja.depositada': {
        deposito_id: number
        empresa_id: number
        /** null si salió de la custodia */
        caja_id: number | null
        origen: 'turno' | 'custodia'
        /** persona de cuya custodia salió (null desde un turno) */
        custodio_id: number | null
        /** cuenta bancaria propia (null si el depósito fue a un banco del libro sin cuenta propia) */
        cuenta_bancaria_id: number | null
        /** subcuenta del libro (1.1.02.NN) que recibe el depósito */
        cuenta_id: number
        monto: Dinero
    }
    /** B5: depósito anulado antes de llegar al banco; el efectivo vuelve a la custodia o al turno */
    'caja.deposito_anulado': {
        deposito_id: number
        empresa_id: number
        caja_id: number | null
        origen: 'turno' | 'custodia'
        custodio_id: number | null
        cuenta_bancaria_id: number | null
        cuenta_id: number
        monto: Dinero
        motivo: string
    }
    /** B5: saldo a favor devuelto al cliente desde una cuenta bancaria (Anticipos / Banco) */
    'pago.saldo_devuelto': {
        devolucion_id: number
        empresa_id: number
        cliente_id: number
        monto: Dinero
        metodo: 'transferencia' | 'cheque'
        cuenta_bancaria_id: number
        /** pagos cuyo remanente se devolvió */
        pagos: number[]
    }
    /** B5: devolución de saldo a favor anulada; el saldo vuelve al cliente */
    'pago.devolucion_anulada': {
        devolucion_id: number
        empresa_id: number
        cliente_id: number
        monto: Dinero
        motivo: string
    }
    'banco.extracto_importado': {
        extracto_id: number
        empresa_id: number
        cuenta_bancaria_id: number | null
        cuenta_id: number
        /** número de líneas importadas */
        lineas: number
        /** Σ de las líneas (con signo) */
        monto: Dinero
    }
    'banco.conciliado': {
        /** primera fila de la conciliación (su `id` en `POST /bancos/conciliaciones/:id/anular`) */
        conciliacion_id: number
        empresa_id: number
        cuenta_bancaria_id: number | null
        cuenta_id: number
        /** línea del extracto conciliada */
        linea_id: number
        lineas: number
        monto: Dinero
    }
    /**
     * Plan de contabilidad B3 (§5.8): una diferencia al conciliar pasó del tope de quien concilia (o
     * su motivo siempre pide aprobación) y espera a otro usuario con `bancos.aprobar_diferencia`. No
     * hay asiento todavía. `aprobadores`: usuarios que pueden aprobarla (para avisarles).
     */
    'banco.diferencia_pendiente': {
        diferencia_id: number
        empresa_id: number
        cuenta_id: number
        linea_id: number
        sentido: 'menos' | 'mas'
        monto: Dinero
        /** ⊂ motivo, tope_linea, tope_dia */
        razones: string[]
        solicitado_por: number | null
        aprobadores: number[]
    }
    /** B3: otro usuario aprobó la diferencia; ya tiene su asiento y la línea quedó conciliada. */
    'banco.diferencia_aprobada': {
        diferencia_id: number
        empresa_id: number
        cuenta_id: number
        linea_id: number
        conciliacion_id: number
        monto: Dinero
        solicitado_por: number | null
        aprobado_por: number
    }
    /** B3: la diferencia no entra al libro; la línea queda libre. */
    'banco.diferencia_rechazada': {
        diferencia_id: number
        empresa_id: number
        cuenta_id: number
        linea_id: number
        monto: Dinero
        solicitado_por: number | null
        rechazado_por: number | null
        motivo: string
    }
    /**
     * B3: cambió el tope de quien concilia (`motivo_id` null, campos ⊂ tope_linea, tope_dia) o un
     * motivo de diferencia de la empresa (campos: solo nombres, nunca valores).
     */
    'banco.diferencias_config_cambiada': {
        empresa_id: number
        motivo_id: number | null
        campos: string[]
    }
    /**
     * Se creó o editó una cuenta bancaria propia (contrato Iris 0.8.0 §7.8, pedido A26). Al crear,
     * `creada: true` y `campos` = todo lo que se guardó; al editar, solo los campos que cambiaron.
     * `activa` es el valor después del cambio. `campos`: solo nombres, nunca valores. Las cuentas
     * nunca se borran.
     */
    'cuenta_bancaria.cambiada': {
        cuenta_bancaria_id: number
        empresa_id: number
        campos: CampoCuentaBancariaCambiada[]
        activa: boolean
        creada: boolean
    }
    /**
     * Gestión de cobro registrada (decisión del PM 8, contrato Iris 0.13.0). Solo informativa:
     * nunca cambia servicio, facturas ni promesas. Sin nota, montos ni teléfonos. `origen: iris` si la
     * registró Iris (notify no avisa); `iris_gestion_id` es el UUID v7 de Iris (null desde el panel).
     */
    'gestion_cobro.registrada': {
        gestion_id: number
        empresa_id: number
        cliente_id: number
        servicio_id: number | null
        contacto_id: number | null
        tipo: string
        resultado: string
        ocurrido_en: string
        origen_tipo: string
        origen_id: string | null
        origen: 'iris' | null
        iris_gestion_id: string | null
    }
    /** Se adjuntó el archivo de una gestión (una sola vez; nunca el contenido). */
    'gestion_cobro.adjunto_agregado': {
        gestion_id: number
        empresa_id: number
        cliente_id: number
        tipo_archivo: string
        tamano: number
    }
    /** Ajustes de cobro y libro de una empresa cambiados (`ajustes_cobro.editar`); solo nombres. */
    'ajustes_cobro.cambiados': {
        empresa_id: number
        campos: Array<'asientos_requieren_aprobacion' | 'pausa_tope_dias'>
    }
    /**
     * Asiento manual de ajuste (decisión del PM 10). `libro.asiento_pendiente`: quedó como borrador
     * (la empresa exige aprobación; no toca el libro). `libro.asiento_manual_registrado`: entró al
     * libro, directo (`borrador_id` y `aprobado_por` null) o al aprobar el borrador otro usuario.
     * `libro.asiento_rechazado`: el borrador se rechazó con motivo.
     */
    'libro.asiento_pendiente': {
        borrador_id: number
        empresa_id: number
        creado_por: number | null
        fecha: string | null
        total: Dinero
    }
    'libro.asiento_manual_registrado': {
        asiento_id: number
        empresa_id: number
        borrador_id: number | null
        total: Dinero
        registrado_por: number | null
        aprobado_por: number | null
    }
    'libro.asiento_rechazado': {
        borrador_id: number
        empresa_id: number
        creado_por: number | null
        decidido_por: number | null
        motivo: string
    }
    /**
     * Pausa sin cobro (decisión del PM 16). Iniciada: el servicio queda suspendido a mano (sale además
     * `servicio.estado_cambiado`) y los periodos que empiezan antes de `hasta` no se facturan.
     * Terminada: `fin_motivo` vencida (cron), manual, reactivado o retirado; si correspondía, el
     * servicio ya se reactivó (`servicio.estado_cambiado`).
     */
    'servicio.pausa_iniciada': {
        pausa_id: number
        servicio_id: number
        empresa_id: number
        cliente_id: number
        desde: string
        hasta: string
        dias: number
    }
    'servicio.pausa_terminada': {
        pausa_id: number
        servicio_id: number
        empresa_id: number
        cliente_id: number
        fin_motivo: 'vencida' | 'manual' | 'reactivado' | 'retirado'
    }
    /**
     * B1 del plan de contabilidad (§5.7): el efectivo de un turno cerrado sale de la caja de cobros hacia
     * una persona. Sin asiento hasta que diga «Recibí» (con `autoentrega` se recibe en el acto).
     */
    'caja.entregada': {
        entrega_id: number
        empresa_id: number
        caja_id: number
        turno_id: number
        entregado_por: number | null
        recibe_id: number
        monto: Dinero
        autoentrega: boolean
    }
    /** «Recibí»: el efectivo pasa a la custodia de quien recibe (`1.1.15 / Caja`). */
    'caja.entrega_recibida': {
        entrega_id: number
        empresa_id: number
        caja_id: number
        entregado_por: number | null
        recibido_por: number
        monto: Dinero
        contado: Dinero
        /** contado − monto, a cargo de quien entregó */
        diferencia: Dinero
        /** custodia de quien recibe después de recibir */
        custodia: Dinero
        /** pasó el tope de custodia por persona (avisa, no bloquea) */
        sobre_tope: boolean
    }
    /** «No lo recibí»: sin asiento; el efectivo sigue a nombre del cajero y el turno se puede entregar otra vez. */
    'caja.entrega_rechazada': {
        entrega_id: number
        empresa_id: number
        caja_id: number
        turno_id: number
        entregado_por: number | null
        recibe_id: number
        monto: Dinero
        motivo: string
    }
    /** Ajustes de cajas y custodia de la empresa (fondo de cambio, plazo, tope, «lo deposito yo»). */
    'cajas.ajustes_cambiados': {
        empresa_id: number
        campos: Array<
            'fondo_cobros' | 'custodia_plazo_dias' | 'custodia_tope' | 'autoentrega' | 'fondo_caja_chica'
        >
    }
    /**
     * B9 (caja chica, §5.7): un gasto pagado con el efectivo de la caja chica, con su comprobante.
     * `bajo_minimo`: el efectivo quedó bajo el 30 % del fondo (avisa para reponer).
     */
    'caja_chica.gasto_registrado': {
        egreso_id: number
        empresa_id: number
        caja_id: number
        categoria: string
        monto: Dinero
        /** trae factura a nombre de la empresa: pasa a Compras */
        con_factura: boolean
        /** efectivo de la caja chica después del gasto */
        efectivo: Dinero
        bajo_minimo: boolean
    }
    /** B9: la caja chica se repuso por lo gastado desde la custodia o el banco (sella sus gastos). */
    'caja_chica.repuesta': {
        reposicion_id: number
        empresa_id: number
        caja_id: number
        origen: 'custodia' | 'banco'
        /** persona de cuya custodia salió (null desde el banco) */
        custodio_id: number | null
        /** cuenta del libro de la que salió (1.1.15 o el banco) */
        cuenta_id: number
        monto: Dinero
        /** fondo fijo con el que queda */
        fondo: Dinero
        gastos: number
        gastos_monto: Dinero
        conteos: number
    }
    /** B9: conteo sorpresa de una caja chica; la diferencia queda a cargo de su encargado. */
    'caja.contada': {
        conteo_id: number
        empresa_id: number
        caja_id: number
        responsable_id: number | null
        esperado: Dinero
        contado: Dinero
        /** contado − esperado */
        diferencia: Dinero
    }
    /**
     * B11: cambió una caja (caja sin factura, lista de usuarios que la ven, cajero o encargado). Solo
     * nombres de campos.
     */
    'caja.cambiada': {
        caja_id: number
        empresa_id: number
        campos: Array<'fiscal' | 'cajero_id' | 'usuarios' | 'certificacion' | 'certificar_por_defecto'>
        /** después del cambio */
        fiscal: boolean
        tipo: 'cobros' | 'gastos'
    }
    /**
     * B11: recibo no fiscal de un pago (caja sin factura o cargo no facturable), con numeración propia
     * por empresa; `facturas_no_fiscales`: las que este cobro dejó fuera de la SAT.
     */
    'recibo.emitido': {
        recibo_id: number
        empresa_id: number
        numero: number
        pago_id: number
        caja_id: number | null
        cliente_id: number
        monto: Dinero
        motivo: 'caja_sin_factura' | 'cargo_no_facturable'
        facturas_no_fiscales: number[]
    }
    /** B9: el archivo del comprobante de un egreso (una vez por egreso). */
    'egreso.comprobante_adjuntado': {
        egreso_id: number
        empresa_id: number
        caja_id: number | null
        tipo_archivo: string
        tamano: number
    }
    /** Decisión del PM 20: la caja cambió su formato de impresión (`pos_80` o `carta`). */
    'caja.impresion_cambiada': {
        caja_id: number
        empresa_id: number
        campos: Array<'formato_recibo' | 'formato_factura'>
        formato_recibo: 'pos_80' | 'carta'
        formato_factura: 'pos_80' | 'carta'
    }
    /**
     * Catálogo único de bancos de origen (decisión del PM 23). Del catálogo (`empresa_id` null): alta
     * (`creado: true`) o edición de nombre, orden o activo. De una empresa: `campos: ['oculto']` y
     * `oculto` (la empresa lo ocultó o lo volvió a mostrar). Solo nombres de campos.
     */
    'banco_origen.cambiado': {
        banco_id: number
        empresa_id: number | null
        campos: Array<'nombre' | 'orden' | 'activo' | 'oculto'>
        creado: boolean
        activo: boolean | null
        oculto: boolean | null
    }
    'cartera.castigada': {
        castigo_id: number
        empresa_id: number
        cliente_id: number
        facturas: number[]
        monto: Dinero
    }
    /**
     * Compras, activos y diferidos (contrato de localización fiscal §3.4 y §10.10, fase 5).
     * `periodo_iva` es el mes del libro de compras (YYYY-MM).
     */
    'compra.registrada': {
        compra_id: number
        empresa_id: number
        proveedor_id: number
        total: Dinero
        iva: Dinero
        periodo_iva: string
    }
    'compra.anulada': {
        compra_id: number
        empresa_id: number
        proveedor_id: number
        total: Dinero
        iva: Dinero
        periodo_iva: string
    }
    /** B8: anticipo a un proveedor antes de su factura (1.1.16 Anticipos a proveedores / Caja | Banco) */
    'anticipo_proveedor.registrado': {
        anticipo_id: number
        empresa_id: number
        proveedor_id: number
        monto: Dinero
        metodo: 'caja' | 'banco' | 'cuenta_bancaria'
        /** cuenta del libro de donde salió (caja o banco) */
        cuenta_id: number
    }
    /** B8: anticipo aplicado a compras al crédito del proveedor (2.1.03 / 1.1.16); uno por aplicación pedida */
    'anticipo_proveedor.aplicado': {
        anticipo_id: number
        empresa_id: number
        proveedor_id: number
        /** Σ de las aplicaciones */
        monto: Dinero
        aplicaciones: Array<{ aplicacion_id: number; compra_id: number; monto: Dinero }>
        /** lo que le queda al anticipo después de aplicar */
        saldo: Dinero
    }
    /** B8: anticipo anulado (sin aplicaciones vigentes); el dinero vuelve a la caja o al banco */
    'anticipo_proveedor.anulado': {
        anticipo_id: number
        empresa_id: number
        proveedor_id: number
        monto: Dinero
        motivo: string
    }
    /** B8: aplicación deshecha; la compra vuelve a quedar con saldo y el anticipo lo recupera */
    'anticipo_proveedor.aplicacion_anulada': {
        aplicacion_id: number
        anticipo_id: number
        empresa_id: number
        proveedor_id: number
        compra_id: number
        monto: Dinero
        motivo: string
    }
    /**
     * B10 (N6 del PM): el pago cubrió una retención del cliente cuya constancia aún no llega; queda
     * «por recibir» y no entra a la declaración hasta tenerla. Una por retención.
     */
    'constancia.por_recibir': {
        por_recibir_id: number
        empresa_id: number
        cliente_id: number
        pago_id: number
        /** factura a la que se aplicó el pago (la primera; null si fue anticipo) */
        factura_id: number | null
        impuesto: 'iva' | 'isr'
        impuesto_codigo: string
        monto: Dinero
    }
    /** B10: llegó la constancia «por recibir»: entra a las constancias y a la declaración del mes en que llegó */
    'constancia.recibida': {
        por_recibir_id: number
        constancia_id: number
        empresa_id: number
        cliente_id: number
        pago_id: number
        impuesto: 'iva' | 'isr'
        monto: Dinero
        /** asiento que pasa la etiqueta de la retención al mes de recepción */
        asiento_id: number
    }
    /** Baja (venta, retiro o anulación de su compra) de un activo fijo; `valor_libros` al darlo de baja. */
    'activo.dado_de_baja': {
        activo_id: number
        empresa_id: number
        motivo: string
        valor_libros: Dinero
    }
    /**
     * Inventario (A3, `contratos/inventario.md` §7, fase A). `cantidad` con signo (+ entra, − sale)
     * y hasta 3 decimales, como texto; `costo_total` con signo.
     */
    'inventario.movimiento_registrado': {
        movimiento_id: number
        empresa_id: number
        tipo: string
        producto_id: number
        bodega_id: number
        cantidad: string
        costo_total: Dinero
        unidad_id: number | null
        servicio_id: number | null
        origen_tipo: string | null
        origen_id: number | null
        /** orden de Iris que lo originó (`iris_orden`, `contratos/iris.md` §5.1 A3); null sin ella */
        origen_externo_tipo: string | null
        origen_externo_id: string | null
    }
    /** Una unidad de serie se prestó en comodato a un servicio (fase B). */
    'inventario.comodato_asignado': PayloadComodato & OrigenExternoPayload
    /** La unidad volvió del servicio a una bodega, a su valor en libros. */
    'inventario.comodato_devuelto': PayloadComodato &
        OrigenExternoPayload & { condicion: 'nuevo' | 'usado'; bodega_id: number }
    /** El servicio se retiró con la unidad en comodato: queda por recuperar. */
    'inventario.equipo_por_recuperar': PayloadComodato
    'inventario.unidad_estado_cambiado': PayloadUnidadEstado
    'inventario.equipo_cambiado': PayloadEquipoCambiado
    'inventario.recuperacion_intentada': PayloadRecuperacionIntentada
    /**
     * Iris 0.14.0 §3.10: terminó la verificación de un intento de recuperación o de un cambio con cobro
     * propuesto (verificado o no). Nunca la foto, la nota ni la clave.
     */
    'inventario.operacion_verificada': {
        verificacion_id: number
        empresa_id: number
        operacion: 'no_recuperado' | 'cambio'
        intento_id: number | null
        cambio_id: number | null
        unidad_id: number | null
        servicio_id: number | null
        estado: 'verificado' | 'no_verificado'
        motivo: string | null
    }
    /** Iris respondió 401/403 a la verificación (aviso al admin en el registro del sistema; R-03). */
    'inventario.verificacion_sin_acceso': {
        verificacion_id: number
        empresa_id: number
        operacion: 'no_recuperado' | 'cambio'
        status: number | null
    }
    /** Cambió el vínculo de un técnico de Iris con su usuario de Argos (§6.6, R-10). Solo inventario. */
    'inventario.vinculo_tecnico_cambiado': {
        vinculo_id: number
        empresa_id: number
        iris_usuario_id: string
        usuario_id: number | null
        estado: 'vinculado' | 'rechazado' | 'desvinculado'
        anterior: 'vinculado' | 'rechazado' | 'desvinculado' | null
        motivo: string | null
        version: number
        origen: 'webhook' | 'conciliacion'
    }
    /**
     * Riesgo aceptado T-12: un técnico vinculado registró movimientos fuera de una orden informada por Iris
     * o más que el volumen diario configurado (aviso al admin en el registro del sistema).
     */
    'inventario.alerta_tecnico': {
        alerta_id: number
        empresa_id: number
        usuario_id: number
        actor_tecnico: string
        motivo: 'sin_orden' | 'volumen_diario'
        dia: string
        movimientos: number
        umbral: number | null
        idempotency_key: string | null
    }
    /** Iris informó un contrato menor que el último aceptado (409 contrato_regresivo; aviso al admin). */
    'iris.contrato_regresivo': {
        empresa_id: null
        aceptado: string
        informado: string
    }
    /** La existencia total del producto cruzó su mínimo hacia abajo; `bodega_id` null = total. */
    'inventario.existencia_minima': {
        empresa_id: number
        producto_id: number
        bodega_id: number | null
        cantidad: string
        minimo: string
    }
    /** Se cerró un conteo físico (fase C): valor del faltante y del sobrante ajustados, y líneas contadas. */
    'inventario.conteo_cerrado': {
        conteo_id: number
        empresa_id: number
        bodega_id: number
        faltante: Dinero
        sobrante: Dinero
        lineas: number
    }
    /** Orden de traslado enviada (fase D, `contratos/inventario.md` D.1; contrato Iris 0.5.0 §2.3). */
    'inventario.traslado_enviado': PayloadTraslado
    /** El destino recibió la orden; `faltantes` volvieron al origen. */
    'inventario.traslado_recibido': PayloadTraslado & {
        recibido_en: string
        /** el técnico que recibió (o el usuario, en una bodega que no es de técnico) */
        recibido_por: { id_externo: string; correo: string } | null
        registrado_por: number | null
        metodo_recepcion: 'firma_digital' | 'firma_papel' | 'aceptacion_sistema'
        origen: 'iris' | 'panel'
        faltantes: Array<{ producto_id: number; cantidad: string; unidad_ids: number[] }>
    }
    /** Se canceló una orden en tránsito: todo volvió al origen. */
    'inventario.traslado_cancelado': PayloadTraslado & { cancelado_en: string; motivo: string }
    /** Cambió la configuración de la IA que lee facturas de compra (nunca valores ni la clave). */
    'inventario.ia_config_cambiada': {
        configuracion_id: number
        /** null = global */
        empresa_id: number | null
        campos: string[]
    }
    // lealtad (A3, `contratos/lealtad.md` §13). Puntos enteros (no dinero); fechas YYYY-MM-DD.
    /** cambió el programa o sus reglas: quien guarde reglas en caché las relee (regla 5) */
    'lealtad.programa_cambiado': {
        programa_id: number
        empresa_id: number
        /** columnas del programa, o `reglas` si cambió una regla */
        campos: string[]
    }
    /** acumulación (o ajuste positivo): un lote nuevo */
    'lealtad.puntos_acumulados': {
        movimiento_id: number
        empresa_id: number
        cliente_id: number
        servicio_id: number | null
        /** null en un ajuste manual */
        regla_id: number | null
        puntos: number
        /** null = el programa no vence puntos */
        vence_en: string | null
    }
    /** reverso de lo otorgado (pago o factura anulada…) o ajuste negativo; `puntos` es positivo */
    'lealtad.puntos_revertidos': {
        movimiento_id: number
        empresa_id: number
        cliente_id: number
        puntos: number
        origen_tipo: string
        origen_id: number | null
    }
    /** una vez por lote, `aviso_vencimiento_dias` antes de `vence_en` (A6 avisa al cliente) */
    'lealtad.puntos_por_vencer': {
        empresa_id: number
        cliente_id: number
        puntos: number
        vence_en: string
        /** aditivo: el lote (`lealtad.movimientos.id`) */
        lote_id: number
    }
    'lealtad.puntos_vencidos': {
        movimiento_id: number
        empresa_id: number
        cliente_id: number
        puntos: number
    }
    /** canje de puntos (fase 2): reservado para la próxima factura, aplicado (nota o plan temporal) o revertido */
    'lealtad.canje_reservado': PayloadCanjeLealtad
    'lealtad.canje_aplicado': PayloadCanjeLealtad
    'lealtad.canje_revertido': PayloadCanjeLealtad
    // sorteos (lealtad fase 3, `contratos/lealtad.md` §7 y §13)
    /** bases congeladas y compromiso de la semilla publicados */
    'sorteo.bases_publicadas': {
        sorteo_id: number
        empresa_id: number
        bases_hash: string
        compromiso: string
        /** ISO 8601 */
        fecha_sorteo: string
    }
    /** foto del corte: participantes, boletos y `lista_hash` */
    'sorteo.corte_cerrado': {
        sorteo_id: number
        empresa_id: number
        participantes: number
        boletos: number
        lista_hash: string
    }
    /** resultado calculado con `argos-sorteo-v1`; A6 avisa a los titulares */
    'sorteo.ejecutado': {
        sorteo_id: number
        empresa_id: number
        ganadores: Array<{ cliente_id: number; tipo: 'titular' | 'suplente'; posicion: number }>
    }
    'sorteo.premio_entregado': {
        sorteo_id: number
        empresa_id: number
        cliente_id: number
        posicion: number
    }
    'sorteo.cancelado': { sorteo_id: number; empresa_id: number; motivo: string }
    /** §7.4: se avisó a un ganador (titular o suplente que tomó un premio); notify avisa al cliente */
    'sorteo.ganador_notificado': {
        sorteo_id: number
        empresa_id: number
        ganador_id: number
        cliente_id: number
        posicion: number
        tipo: 'titular' | 'suplente'
        /** código público (seudónimo) del participante */
        codigo: string
        premio: { posicion: number; nombre: string; valor: Dinero; tipo: string }
        /** ISO 8601: fin del plazo para reclamar */
        reclamar_antes: string
        /** el ganador cuyo premio no reclamado toma (suplente), o null */
        sustituye_a: number | null
    }
    /** §7.4: venció el plazo de reclamo; el premio pasó al siguiente suplente (o quedó sin reclamar) */
    'sorteo.premio_no_reclamado': {
        sorteo_id: number
        empresa_id: number
        ganador_id: number
        cliente_id: number
        posicion: number
        premio_posicion: number
        /** el suplente que lo toma, o null si no quedan */
        suplente_id: number | null
        motivo: string
    }
    /** §7.3 punto 6: se cerró el acta (PDF con su SHA-256) */
    'sorteo.acta_cerrada': { sorteo_id: number; empresa_id: number; acta_hash: string }
    /** H22: se deshizo la entrega de un premio (egreso, asiento o canje, e ISR) con `sorteos.anular_entrega` */
    'sorteo.entrega_anulada': {
        sorteo_id: number
        empresa_id: number
        cliente_id: number
        posicion: number
        motivo: string
    }
    'lealtad.referido_calificado': {
        /** `lealtad.referidos.id` */
        referido_id: number
        empresa_id: number
        referidor_id: number
        /** el cliente referido */
        cliente_id: number
    }
    // integraciones · Horus Flow (A6, `contratos/horus.md`). Horus no decide cortes: ningún
    // consumidor cambia el estado de un servicio por estos eventos (ADR-0030).
    /** Cambió la configuración del conector Horus: los procesos la releen (regla 5). Nunca valores. */
    'horus.config_cambiada': { activo: boolean; campos: string[] }
    /**
     * Cambió la configuración de SmartOLT (una instancia) o del ACS de una empresa
     * (`contratos/equipos-olt-acs.md` §5.3). Solo nombres de campos, nunca valores ni secretos. Sin
     * consumidores obligatorios (las capacidades se calculan en cada lectura); no va a Iris.
     */
    'equipos.config_cambiada': {
        /** `senal`: los límites de los niveles ópticos de la empresa (§10.14) */
        sistema: 'smartolt' | 'acs' | 'senal'
        /** null = instancia compartida */
        empresa_id: number | null
        /** null en `acs` */
        instancia_id: number | null
        /** `tr069_detectada`: la marca `tr069` se encendió sola (§10.3) */
        accion:
            | 'creada'
            | 'editada'
            | 'eliminada'
            | 'probada'
            | 'olts_sincronizadas'
            | 'olt_vinculada'
            | 'tr069_detectada'
            | 'limites_senal'
            | 'modelo_catv'
        campos: string[]
        /** operativa (encendida y probada) después del cambio; en `senal` siempre true */
        operativa: boolean
        /** solo con `sistema: senal`: la tecnología cuyos límites cambiaron */
        tecnologia?: 'fibra' | 'inalambrico'
        /** solo con `accion: modelo_catv` (T3c): la fila de `acs_modelos_catv` y qué le pasó */
        modelo_catv_id?: number
        cambio?: 'creado' | 'editado' | 'eliminado' | 'probado'
    }
    /**
     * Cambió el conector con Nodo (IPTV) de una empresa (`contratos/nodo-iptv.md` §3, N-A1): se creó,
     * se editó o una prueba cambió `operativo`. Solo nombres de campos, nunca la URL ni secretos. Sin
     * consumidores obligatorios (el conector se lee de la base en cada llamada); no va a Iris.
     */
    /**
     * Cambió un ajuste de la TV de la empresa (`empresas.configurar_iptv`, diseño «Configuración de TV» ◆1):
     * hoy solo `entrega_credenciales`. Solo nombres, nunca valores. Sin consumidores obligatorios (el
     * ajuste se lee de la base en cada aviso); no va a Iris.
     */
    'iptv.config_cambiada': {
        empresa_id: number
        /** `entrega_credenciales` */
        campos: string[]
    }
    'nodo.config_cambiada': {
        empresa_id: number
        accion: 'creada' | 'editada' | 'probada'
        /** `activo`, `url_base`, `token`, `secreto_salida`, `secreto_entrada`, `prueba_ok` */
        campos: string[]
        activo: boolean
        /** encendido, completo y con la última prueba en ok, después del cambio */
        operativo: boolean
    }
    /**
     * Se hizo una acción sobre el equipo del cliente desde el panel (`contratos/equipos-olt-acs.md` §10.5):
     * cambiar el Wi-Fi, reiniciar, restaurar de fábrica, volver a aplicar la configuración o cambiar el
     * usuario y la clave web de la ONU. Nunca el SSID ni la clave. Sin consumidores
     * obligatorios; no va a Iris (su contrato no lo conoce).
     */
    /**
     * Cambió un equipo en casa del cliente (antena, router u ONU) o su clave (`contratos/equipos-olt-acs.md`
     * §10.15; PM, 4 dic 2026). **Nunca** la clave ni el usuario: solo los nombres de los campos y si cambió
     * la clave. Sin consumidores obligatorios; no va a Iris.
     */
    'servicio.equipos_cliente_cambiado': {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        equipo_id: number
        /** `decodificador`: decodificador o app de TV que reporta Nodo (`contratos/nodo-iptv.md` §4.2, N-A5) */
        rol: 'antena_cliente' | 'router_cliente' | 'onu' | 'decodificador'
        /**
         * `reemplazado`: otro aparato en el mismo rol (por `reemplaza` o por un cambio de comodato).
         * `revocado`: Nodo revocó el decodificador o la app (o pasó a otro abonado)
         */
        accion: 'agregado' | 'editado' | 'clave' | 'reemplazado' | 'revocado'
        /** nombres de los campos que cambiaron (`clave` si cambió la clave) */
        campos: string[]
        clave_cambiada: boolean
        /**
         * `iris` si lo anotó el técnico desde Iris; `inventario` si siguió un cambio de comodato; `nodo` si lo
         * avisó Nodo (decodificadores); null desde el panel
         */
        origen: 'iris' | 'inventario' | 'nodo' | null
    }
    'equipo.accion_realizada': {
        servicio_id: number
        empresa_id: number
        cliente_id: number
        accion:
            | 'cambiar_wifi'
            | 'reiniciar'
            | 'restaurar'
            | 'reaplicar'
            | 'cambiar_clave_onu'
            | 'reaprovisionar'
            | 'desaprovisionar'
        fuente: 'smartolt_tr069' | 'acs' | 'smartolt_omci'
        /** SmartOLT la puso en cola detrás de otras acciones de la ONU (`queued`) */
        encolada: boolean
    }
    /**
     * Terminó una traída de configuración de SmartOLT (asistente «Traer configuración», v2 aprobada el
     * 1 dic 2026): `terminada` o `con_fallos` (se reintenta lo fallido). Cada cosa creada o ligada ya
     * emitió su propio evento (`red_acceso.cambiada`, `equipos.config_cambiada`…). Sin consumidores
     * obligatorios; no va a Iris.
     */
    'smartolt.configuracion_traida': {
        traida_id: number
        instancia_id: number
        /** dónde se creó lo nuevo; null = compartido */
        empresa_id: number | null
        estado: 'terminada' | 'con_fallos'
        hechos: number
        fallidos: number
        omitidos: number
    }
    /**
     * Se deshizo la última traída de SmartOLT: lo creado que nadie usaba se eliminó y lo ligado se soltó
     * (cada uno con su evento: `red_acceso.cambiada` `eliminada`, `catalogo.cambiado`…); lo ya usado se
     * conservó. Sin consumidores obligatorios; no va a Iris.
     */
    'smartolt.traida_deshecha': {
        traida_id: number
        instancia_id: number
        empresa_id: number | null
        deshechos: number
        conservados: number
    }
    /** Horus abrió un hallazgo de seguridad de un cliente (§3.4 `finding.opened`). */
    'horus.hallazgo_abierto': PayloadHallazgoHorus
    /** Horus resolvió un hallazgo (§3.4 `finding.resolved`). */
    'horus.hallazgo_resuelto': PayloadHallazgoHorus
    /** Cambió el estado de seguridad de un cliente en Horus (§3.4 `customer.security_state_changed`). */
    'horus.estado_seguridad_cambiado': PayloadClienteHorus & {
        estado: string
        estado_anterior: string | null
        hallazgos_abiertos: number | null
    }
    /** Un router que vigila Horus cambió de estado (§3.4 `router.status_changed`). */
    'horus.router_estado_cambiado': {
        webhook_id: string
        router: {
            id: string
            nombre: string | null
            estado: string
            estado_anterior: string | null
            motivo: string | null
        }
    }
    /** Un servicio de infraestructura (IPTV, HTTP…) cambió de estado (§3.4 `infra_service.state_changed`). */
    'horus.servicio_infra_cambiado': {
        webhook_id: string
        servicio_infra: {
            id: string
            nombre: string | null
            estado: string
            estado_anterior: string | null
            motivo: string | null
        }
    }
    /**
     * Panel financiero y reportes (A3, `contratos/reportes.md`). `panel_financiero.ajustes_cambiados`:
     * ajustes del panel de una empresa: `dias_baja` (decisión 4 del PM) y `aviso_pc_activo` (decisión
     * 12). Los umbrales del aviso viajan en `fiscal.parametros_cambiados` (`pc_alertas`).
     */
    'panel_financiero.ajustes_cambiados': {
        empresa_id: number
        campos: string[]
        dias_baja: number
        aviso_pc_activo: boolean
    }
    /** Pantalla de inicio de un rol o de un usuario (decisión 2 del PM); null = la de fábrica o la del rol. */
    'inicio.cambiado': {
        alcance: 'rol' | 'usuario'
        role_id: number | null
        usuario_id: number | null
        de: 'panel_financiero' | 'dia_a_dia' | null
        a: 'panel_financiero' | 'dia_a_dia' | null
    }
    /** Favoritos y vistas guardadas del catálogo de reportes de un usuario. */
    'reportes.preferencias_cambiadas': {
        usuario_id: number
        tipo: 'favorito' | 'vista'
        accion: 'agregado' | 'quitado' | 'guardada' | 'eliminada'
        reporte: string
        vista_id: number | null
    }
    /** Lista de correos externos aprobados por el admin (decisión 6). Nunca la dirección. */
    'reportes.correo_externo_cambiado': {
        correo_externo_id: number
        accion: 'aprobado' | 'reactivado' | 'retirado'
        envios_afectados: number
    }
    /** Envío programado creado, editado, pausado o reanudado. `campos`: solo nombres. */
    'reportes.envio_cambiado': {
        envio_id: number
        empresa_id: number | null
        reporte: string
        accion: 'creado' | 'editado' | 'pausado' | 'reanudado'
        campos: string[]
        activo: boolean
        proximo_en: string
    }
    /** Una corrida de un envío programado: cuántos recibieron el reporte, cuántos se omitieron o fallaron. */
    'reportes.envio_ejecutado': {
        envio_id: number
        corrida_id: number
        empresa_id: number | null
        reporte: string
        formato: 'pdf' | 'xlsx' | 'csv'
        programado_para: string
        enviados: number
        omitidos: number
        fallidos: number
    }
}

/**
 * Lo común de los eventos de Horus sobre un cliente: el `servicio_id`, `cliente_id` y
 * `empresa_id` de Argos (de `external` del webhook, verificados contra `core.servicios`; null si
 * Horus no tiene identidad vigente) y la IP que vio Horus.
 */
interface PayloadClienteHorus {
    /** `X-Webhook-Id` / `id` del webhook de Horus (deduplicación) */
    webhook_id: string
    servicio_id: number | null
    cliente_id: number | null
    empresa_id: number | null
    ip: string | null
}

type PayloadHallazgoHorus = PayloadClienteHorus & {
    hallazgo: {
        id: string | null
        tipo: string | null
        severidad: string | null
        resumen: string | null
        abierto_en: string | null
        reabierto: boolean
    }
}

/** Canje de lealtad (`contratos/lealtad.md` §13). */
/** Orden de Iris que originó la operación (`contratos/iris.md` §5.1 A3); null sin ella. */
interface OrigenExternoPayload {
    origen_externo_tipo: string | null
    origen_externo_id: string | null
}

/** Orden de traslado (fase D; contrato Iris 0.5.0 §2.3). */
interface PayloadTraslado {
    traslado_id: number
    empresa_id: number
    numero: number
    bodega_destino_id: number
    /** técnico de la bodega destino; null si es una bodega */
    tecnico: { id_externo: string; correo: string } | null
    /** cuadrilla de Iris de la bodega destino (contrato Iris 0.11.0 §3.9); null si no es de cuadrilla */
    cuadrilla_id: string | null
    estado: 'en_transito' | 'recibida' | 'recibida_con_diferencias' | 'cancelada'
    lineas: Array<{ producto_id: number; cantidad: string; series: string[] }>
    enviado_en: string
}

/** Unidad de serie en comodato (`contratos/inventario.md` §7). */
interface PayloadComodato {
    unidad_id: number
    empresa_id: number
    servicio_id: number
    cliente_id: number
    producto_id: number
    serie: string | null
    mac: string | null
}

/**
 * Estado del equipo (contrato Iris 0.12.0 §3.10, A48): disponible, en_comodato, por_recuperar, revision,
 * garantia, dada_de_baja, no_recuperada (y los internos vendida, anulada, devuelta_proveedor, entregada).
 * Sin costos, proveedor ni RMA; nunca la nota.
 */
interface PayloadUnidadEstado {
    unidad_id: number
    empresa_id: number
    producto_id: number
    serie: string | null
    mac: string | null
    de: string | null
    a: string
    /** código del motivo (`cambio_equipo`, `garantia`, `reparada`, `no_recuperada`…), nunca texto libre */
    motivo: string | null
    servicio_id: number | null
    origen_externo_tipo: string | null
    origen_externo_id: string | null
}

/** Cambio de equipo en una sola operación (A48): sale una unidad y entra otra. Nunca la nota. */
interface PayloadEquipoCambiado {
    cambio_id: number
    empresa_id: number
    servicio_id: number
    cliente_id: number
    sale: { unidad_id: number; estado: string }
    entra: { unidad_id: number; estado: string }
    motivo: string
    destino_sale: string
    cobro_propuesto: boolean
    origen_externo_tipo: string | null
    origen_externo_id: string | null
}

/** Intento de recuperar un equipo desde Iris (A48): para avisar al titular con la serie enmascarada. */
interface PayloadRecuperacionIntentada {
    intento_id: number
    unidad_id: number
    empresa_id: number
    servicio_id: number
    cliente_id: number
    intento_n: number
    motivo: string
    /** la serie (o MAC) enmascarada: «…1A2B» */
    serie_enmascarada: string
    origen_externo_tipo: string | null
    origen_externo_id: string | null
}

interface PayloadCanjeLealtad {
    canje_id: number
    empresa_id: number
    cliente_id: number
    servicio_id: number
    premio_id: number
    /** tipo de premio: descuento_factura, mes_gratis, mejora_plan… */
    tipo: string
    puntos: number
    /** factura con el descuento (nota de crédito o próxima factura); null si no aplica */
    factura_id: number | null
    /** aditivo (decisión del PM, 19 oct): la bonificación a la que se aplicó en lugar de una factura de Q0 */
    bonificacion_id?: number | null
}

export interface PayloadDeclaracion {
    declaracion_id: number
    empresa_id: number
    impuesto: string
    periodo_desde: string
    periodo_hasta: string
    vence_en: string
    monto: string
    version: number
    /** solo `declaracion.revisada` de una rectificación en cascada (H34): la revisión que la causó */
    motivo?: 'cascada'
    cascada_de?: number
    /** solo en la cascada (fase 8, pedido de A6): la versión sustituida estaba presentada */
    estaba_presentada?: boolean
    /** solo `declaracion.pagada` (fase 8, pedido de A6): el pago registrado */
    pago_id?: number
}

/** `declaracion.pago_anulado` (fase 7 PR C): `monto` = total del pago anulado (impuesto, mora y multa). */
export interface PayloadPagoDeclaracionAnulado extends Omit<
    PayloadDeclaracion,
    'motivo' | 'cascada_de' | 'estaba_presentada' | 'pago_id'
> {
    pago_id: number
    /** reverso del asiento `pago_impuesto` */
    asiento_id: number
    motivo: string
}

/** `red.falla_general_abierta` / `red.falla_general_cerrada` (contrato Iris 0.13.0). */
export interface PayloadFallaGeneral {
    incidente_id: number
    empresa_id: number
    alcance: 'router' | 'olt' | 'pon' | 'zona'
    alcance_id: number
    /** `cantidad` = afectados de esta empresa; `ids` hasta 5000 (el resto por la API) */
    servicios_afectados: { cantidad: number; ids: number[] }
    origen: 'automatico' | 'manual'
    desde: string
    hasta: string | null
}

/** `servicio.corte_manual_solicitado` / `servicio.corte_manual_cancelado` (Iris 0.15.0 §13.2). */
export interface PayloadCorteManual {
    solicitud_id: number
    version: number
    solicitada_en: string
    servicio_id: number
    empresa_id: number
    cliente_id: number | null
    componente: 'cable'
    accion: 'corte' | 'reconexion'
    /**
     * `acs_sin_parametro` y `acs_fallo` (T3c) salen a Iris tal cual con la marca `corte_manual_causas_acs`
     * (0.16.2); sin ella, como `catv_no_soportado` y `smartolt_fallo`
     */
    causa:
        | 'sin_onu'
        | 'instancia_no_operativa'
        | 'smartolt_fallo'
        | 'catv_no_soportado'
        | 'acs_sin_parametro'
        | 'acs_fallo'
    /** interno: `solicitada` (va a Iris) o `sin_iris`; nunca sale a Iris */
    estado_argos: 'solicitada' | 'sin_iris'
}

/** `servicio.promocion_velocidad_iniciada` / `_terminada`. */
export interface PayloadTramoPromocion {
    servicio_id: number
    empresa_id: number
    promocion_id: number
    tramo_id: number
    inicio: string
    fin: string
    cambia_precio: boolean
    /**
     * true (decisión del PM 34): router con velocidad por plan; el tramo pasó el servicio al plan
     * destino (`servicio.config_cambiada`, `motivo: 'promocion_velocidad'`) y al cerrar lo devuelve.
     */
    cambia_plan: boolean
}

export type NombreEvento = keyof CatalogoEventos
export type PayloadEvento<E extends NombreEvento> = CatalogoEventos[E]

/** Lista en tiempo de ejecución (para validar y para el relay). */
export const EVENTOS = [
    'servicio.creado',
    'servicio.estado_cambiado',
    'servicio.config_cambiada',
    'servicio.datos_cambiados',
    'asignacion.cambiada',
    'servicio.adicional_agregado',
    'servicio.adicional_cambiado',
    'servicio.adicional_quitado',
    'adicional.bloqueado',
    'adicional.desbloqueado',
    'plan.velocidad_cambiada',
    'router.control_cambiado',
    'servicio.eliminado',
    'router.eliminado',
    'router.estrategia_cambiada',
    'router.tipo_conexion_cambiado',
    'red_acceso.cambiada',
    'punto_acceso.movido',
    'servicio.ip_publica_pendiente',
    'qos.config_cambiada',
    'router.conexion_generada',
    'router.conexion_registrada',
    'router.conexion_rotada',
    'router.conexion_eliminada',
    'router.redes_cambiadas',
    'router.radius_cambiado',
    'cliente.actualizado',
    'soporte.ticket_estado_cambiado',
    'soporte.ticket_respondido',
    'soporte.solicitud_estado_cambiado',
    'cliente.contactos_cambiados',
    'cliente.identidad_registrada',
    'servicio.titular_cambiado',
    'catalogo.cambiado',
    'sesion.iniciada',
    'sesion.terminada',
    'servicio.caidas_repetidas',
    'sesion.desconexion_solicitada',
    'sesion.velocidad_solicitada',
    'coa.fallido',
    'routeros.fallido',
    'aaa.caido',
    'aaa.recuperado',
    'factura.emitida',
    'factura.vencida',
    'factura.anulada',
    'pago.registrado',
    'pago.anulado',
    'pago.diferencia_cerrada',
    'pago.reasignado',
    'pago.disputa_abierta',
    'bonificacion.registrada',
    'nota_credito.emitida',
    'nota_credito.anulada',
    'promesa.creada',
    'promesa.cumplida',
    'promesa.incumplida',
    'promesa.cancelada',
    'comprobante.recibido',
    'comprobante.aprobado',
    'comprobante.rechazado',
    'caja.abierta',
    'caja.cerrada',
    'libro.integridad_rota',
    'libro.bloqueo_cambiado',
    'libro.cuentas_ingreso_cambiadas',
    'libro.proceso_bloqueado',
    'ejercicio.cerrado',
    'ejercicio.reabierto',
    'libro.checks_verificados',
    'libro.emitido',
    'notificacion.enviada',
    'servicio.bienvenida_cambiada',
    'servicio.bienvenida_solicitada',
    'instalacion.aprovisionada',
    'instalacion.fallida',
    'equipo.wifi_resuelto',
    'notificaciones.config_cambiada',
    'recordatorios.plantilla_cambiada',
    'recordatorios.asignacion_cambiada',
    'pasarela.config_cambiada',
    'portal.config_cambiada',
    'portal.codigo_corte_emitido',
    'fiscal.localizacion_instalada',
    'fiscal.parametros_cambiados',
    'fiscal.config_cambiada',
    'fiscal.vencimiento_proximo',
    'fiscal.limite_pc',
    'declaracion.calculada',
    'declaracion.revisada',
    'declaracion.presentada',
    'declaracion.pagada',
    'declaracion.pago_anulado',
    'dte.certificado',
    'dte.rechazado',
    'dte.anulado',
    'fel.contingencia_cambiada',
    'factura.sustituida',
    'cobros.liquidados',
    'caja.depositada',
    'caja.deposito_anulado',
    'pago.saldo_devuelto',
    'pago.devolucion_anulada',
    'banco.extracto_importado',
    'banco.conciliado',
    'banco.diferencia_pendiente',
    'banco.diferencia_aprobada',
    'banco.diferencia_rechazada',
    'banco.diferencias_config_cambiada',
    'cuenta_bancaria.cambiada',
    'gestion_cobro.registrada',
    'gestion_cobro.adjunto_agregado',
    'ajustes_cobro.cambiados',
    'libro.asiento_pendiente',
    'libro.asiento_manual_registrado',
    'libro.asiento_rechazado',
    'servicio.pausa_iniciada',
    'servicio.pausa_terminada',
    'caja.impresion_cambiada',
    'caja.entregada',
    'caja.entrega_recibida',
    'caja.entrega_rechazada',
    'cajas.ajustes_cambiados',
    'caja_chica.gasto_registrado',
    'caja_chica.repuesta',
    'caja.contada',
    'egreso.comprobante_adjuntado',
    'caja.cambiada',
    'recibo.emitido',
    'banco_origen.cambiado',
    'cartera.castigada',
    'compra.registrada',
    'compra.anulada',
    'anticipo_proveedor.registrado',
    'anticipo_proveedor.aplicado',
    'anticipo_proveedor.anulado',
    'anticipo_proveedor.aplicacion_anulada',
    'constancia.por_recibir',
    'constancia.recibida',
    'activo.dado_de_baja',
    'inventario.movimiento_registrado',
    'inventario.comodato_asignado',
    'inventario.comodato_devuelto',
    'inventario.equipo_por_recuperar',
    'inventario.unidad_estado_cambiado',
    'inventario.equipo_cambiado',
    'inventario.recuperacion_intentada',
    'inventario.operacion_verificada',
    'inventario.verificacion_sin_acceso',
    'inventario.vinculo_tecnico_cambiado',
    'inventario.alerta_tecnico',
    'iris.contrato_regresivo',
    'inventario.existencia_minima',
    'inventario.conteo_cerrado',
    'inventario.traslado_enviado',
    'inventario.traslado_recibido',
    'inventario.traslado_cancelado',
    'inventario.ia_config_cambiada',
    'lealtad.programa_cambiado',
    'lealtad.puntos_acumulados',
    'lealtad.puntos_revertidos',
    'lealtad.puntos_por_vencer',
    'lealtad.puntos_vencidos',
    'lealtad.canje_reservado',
    'lealtad.canje_aplicado',
    'lealtad.canje_revertido',
    'sorteo.bases_publicadas',
    'sorteo.corte_cerrado',
    'sorteo.ejecutado',
    'sorteo.premio_entregado',
    'sorteo.cancelado',
    'sorteo.entrega_anulada',
    'sorteo.ganador_notificado',
    'sorteo.premio_no_reclamado',
    'sorteo.acta_cerrada',
    'lealtad.referido_calificado',
    'horus.config_cambiada',
    'equipos.config_cambiada',
    'nodo.config_cambiada',
    'iptv.config_cambiada',
    'equipo.accion_realizada',
    'servicio.equipos_cliente_cambiado',
    'smartolt.configuracion_traida',
    'smartolt.traida_deshecha',
    'horus.hallazgo_abierto',
    'horus.hallazgo_resuelto',
    'horus.estado_seguridad_cambiado',
    'horus.router_estado_cambiado',
    'horus.servicio_infra_cambiado',
    'panel_financiero.ajustes_cambiados',
    'inicio.cambiado',
    'reportes.preferencias_cambiadas',
    'reportes.correo_externo_cambiado',
    'reportes.envio_cambiado',
    'reportes.envio_ejecutado',
    'red.falla_general_abierta',
    'red.falla_general_cerrada',
    'servicio.corte_manual_solicitado',
    'servicio.corte_manual_cancelado',
    'corte_manual.estado_aplicado',
    'catv.estado_cambiado',
    'catv.fallido',
    'servicio.promocion_velocidad_iniciada',
    'servicio.promocion_velocidad_terminada',
    'promocion_velocidad.cambiada',
    'operacion.config_cambiada',
    'servicio.codigo_identificacion_emitido',
    'usuario.recuperacion_solicitada',
    'usuario.contrasena_restablecida',
    'respaldo.creado',
    'respaldo.fallido',
    'respaldo.descargado',
    'respaldo.borrado',
    'exportacion.generada',
    'directorio.conexion_cambiada',
    'directorio.alcance_cambiado',
] as const satisfies readonly NombreEvento[]

type Faltantes = Exclude<NombreEvento, (typeof EVENTOS)[number]>
// Si agregas un evento al catálogo y no a EVENTOS, esta línea no compila.
const eventosCompletos: Faltantes extends never ? true : Faltantes = true
void eventosCompletos

export function esEvento(nombre: string): nombre is NombreEvento {
    return (EVENTOS as readonly string[]).includes(nombre)
}
