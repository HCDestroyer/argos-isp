import type { Schema } from '@argosisp/contracts'

/**
 * «Configuración de TV» (diseño aprobado el 18 dic 2026): conector con Nodo (IPTV) por empresa, su cola
 * de envíos, las conciliaciones, los tokens del usuario «Nodo», el catálogo de grupos de canales, la
 * entrega de la clave de TV por empresa y el cable por modelo de ONU en el ACS. Tipado con `Schema<'X'>`
 * y con los valores por defecto de la API (A6 y A1).
 */
type ConectorNodo = Schema<'ConectorNodo'>

/** El conector como lo guarda la fixture: la vista de la API y los secretos en claro (nunca salen). */
export interface ConectorNodoFixture {
    vista: Omit<ConectorNodo, 'comparten' | 'comparten_total' | 'envios'>
    token: string | null
    secretoSalida: string | null
    secretoEntrada: string | null
}

export interface TvFixtures {
    nodo: Record<number, ConectorNodoFixture>
    envios: Schema<'EnvioNodo'>[]
    conciliaciones: Schema<'ConciliacionNodo'>[]
    tokens: Schema<'TokenApi'>[]
    /** Usuario de integración «Nodo» de la fixture (dueño de los tokens). */
    usuarioNodoId: number
    grupos: Schema<'GrupoCanalesNodo'>[]
    /** Nodo «no responde» al leer el catálogo (502): para el estado de error del plan. */
    gruposFallan: boolean
    iptvEmpresas: Record<number, Schema<'AjustesIptvEmpresa'>>
    modelosCatv: Schema<'ModeloCatvAcs'>[]
    vistos: Schema<'ModeloVistoAcs'>[]
    /** Servicios de cable con una ONU de cada modelo (`GET /servicios?modelo_onu=`). */
    serviciosPorModelo: Record<string, number[]>
}

/** `GET /integraciones/nodo` de una empresa que nunca lo guardó (`version: 0`). */
export function conectorNodoVacio(empresaId: number): ConectorNodoFixture {
    return {
        vista: { empresa_id: empresaId, activo: false, url_base: null, token: null, secreto_salida: null, secreto_entrada: null, operativo: false, probado_en: null, prueba_ok: null, prueba_error: null, prueba_latencia_ms: null, version: 0 },
        token: null,
        secretoSalida: null,
        secretoEntrada: null,
    }
}

const hoy = '2026-12-18T15:41:00.000Z'

/** Plan con IPTV (A1, `contratos/nodo-iptv.md` §5) para el formulario y la lista de planes. */
export const planesIptv: Schema<'Plan'>[] = [
    {
        id: 40,
        nombre: 'TV Plus',
        tipo: 'residencial',
        tipo_servicio: 'iptv',
        componentes: ['iptv'],
        precio: '150.00',
        precio_cable: null,
        precio_iptv: null,
        bajada_kbps: 20_000,
        subida_kbps: 5_000,
        bajada_limitada_kbps: 1_000,
        subida_limitada_kbps: 512,
        reuso: 1,
        garantizado_pct: null,
        rafaga_bajada_kbps: null,
        rafaga_subida_kbps: null,
        rafaga_umbral_pct: 75,
        rafaga_segundos: 16,
        prioridad: 8,
        dual_stack: 'ambos',
        tamano_prefijo_delegado: 56,
        pantallas: 2,
        equipos_max: null,
        grupos: [1, 2, 3, 4],
        nodo: { estado: 'enviado', envio_id: 11, sincronizado: true, code: null, actualizado_en: '2026-12-18T16:12:00.000Z' },
        global: true,
        activo: true,
        version: 1,
        created_at: '2026-12-01T15:00:00.000Z',
        updated_at: '2026-12-18T16:12:00.000Z',
    },
    {
        id: 41,
        nombre: 'TV Esencial',
        tipo: 'residencial',
        tipo_servicio: 'iptv',
        componentes: ['iptv'],
        precio: '95.00',
        precio_cable: null,
        precio_iptv: null,
        bajada_kbps: 10_000,
        subida_kbps: 2_000,
        bajada_limitada_kbps: 1_000,
        subida_limitada_kbps: 512,
        reuso: 1,
        garantizado_pct: null,
        rafaga_bajada_kbps: null,
        rafaga_subida_kbps: null,
        rafaga_umbral_pct: 75,
        rafaga_segundos: 16,
        prioridad: 8,
        dual_stack: 'ambos',
        tamano_prefijo_delegado: 56,
        pantallas: 1,
        equipos_max: null,
        grupos: [1, 9],
        // Nunca llegó a Nodo: «Aún no está en Nodo» en la lista (pregunta 7 del PM).
        nodo: { estado: 'rechazado', envio_id: 12, sincronizado: false, code: 'grupo_inexistente', actualizado_en: '2026-12-18T14:02:00.000Z' },
        global: true,
        activo: true,
        version: 1,
        created_at: '2026-12-10T15:00:00.000Z',
        updated_at: '2026-12-18T14:02:00.000Z',
    },
]

function envio(parcial: Partial<Schema<'EnvioNodo'>> & Pick<Schema<'EnvioNodo'>, 'id' | 'operacion' | 'estado'>): Schema<'EnvioNodo'> {
    return {
        empresa_id: 1,
        metodo: 'PUT',
        ruta: '/integracion/abonados/1',
        servicio_id: 1,
        plan_id: null,
        version: 1,
        webhook_id: `wh-${parcial.id}`,
        cuerpo: null,
        intentos: 1,
        proximo_intento_en: null,
        ultimo_status: null,
        ultimo_codigo: null,
        ultimo_error: null,
        enviado_en: null,
        reintentos_manuales: 0,
        reintentable: false,
        created_at: hoy,
        servicio_codigo: null,
        servicio_nombre: null,
        cliente_id: null,
        cliente_nombre: null,
        plan_nombre: null,
        ...parcial,
    }
}

function conciliacion(parcial: Partial<Schema<'ConciliacionNodo'>> & Pick<Schema<'ConciliacionNodo'>, 'id' | 'estado' | 'iniciada_en'>): Schema<'ConciliacionNodo'> {
    return {
        empresa_id: 1,
        origen: 'programado',
        revisados: 0,
        iguales: 0,
        reenviados: 0,
        creados: 0,
        en_cola: 0,
        contrasena_en_nodo: 0,
        fallidos: 0,
        solo_en_nodo: 0,
        ejemplos: [],
        lotes: 0,
        total: null,
        lotes_total: null,
        error: null,
        usuario_id: null,
        terminada_en: null,
        ...parcial,
    }
}

export function tvInicial(): TvFixtures {
    return {
        nodo: {
            1: {
                vista: { empresa_id: 1, activo: true, url_base: 'https://nodo.ejemplo.com/api', token: '***', secreto_salida: '***', secreto_entrada: '***', operativo: true, probado_en: hoy, prueba_ok: true, prueba_error: null, prueba_latencia_ms: 180, version: 3 },
                token: 'nodo-token-fixture',
                secretoSalida: 'salida-fixture',
                secretoEntrada: 'entrada-fixture',
            },
        },
        envios: [
            envio({ id: 1, operacion: 'abonado_guardar', estado: 'rechazado', servicio_id: 1, ultimo_status: 422, ultimo_codigo: 'iptv_usuario_ocupado', ultimo_error: 'El usuario ya existe', reintentable: true, servicio_codigo: 'S-000001', servicio_nombre: 'Sala', cliente_id: 1, cliente_nombre: 'Ana Lucía Morales', plan_nombre: 'TV Plus', created_at: '2026-12-18T16:02:00.000Z' }),
            envio({ id: 2, operacion: 'abonado_estado', estado: 'fallido', servicio_id: 2, metodo: 'POST', ruta: '/integracion/abonados/2/estado', cuerpo: { estado: 'corte' }, intentos: 6, reintentable: true, servicio_codigo: 'S-000002', servicio_nombre: 'Casa', cliente_id: 2, cliente_nombre: 'Pedro Xicará', plan_nombre: 'TV Plus', created_at: '2026-12-17T22:12:00.000Z' }),
            envio({ id: 3, operacion: 'abonado_credenciales', estado: 'pendiente', servicio_id: 3, metodo: 'POST', ruta: '/integracion/abonados/3/credenciales', proximo_intento_en: '2026-12-18T16:30:00.000Z', servicio_codigo: 'S-000003', servicio_nombre: null, cliente_id: 3, cliente_nombre: 'Comercial El Progreso', plan_nombre: 'TV Plus' }),
            envio({ id: 4, operacion: 'paquete_guardar', estado: 'pendiente', servicio_id: null, plan_id: 40, ruta: '/integracion/paquetes/40', plan_nombre: 'TV Plus' }),
            envio({ id: 11, operacion: 'paquete_guardar', estado: 'enviado', servicio_id: null, plan_id: 40, ruta: '/integracion/paquetes/40', enviado_en: '2026-12-18T16:12:00.000Z', plan_nombre: 'TV Plus', created_at: '2026-12-18T16:12:00.000Z' }),
        ],
        conciliaciones: [
            conciliacion({
                id: 3,
                estado: 'completa',
                iniciada_en: '2026-12-18T08:50:00.000Z',
                terminada_en: '2026-12-18T08:52:00.000Z',
                revisados: 412,
                iguales: 405,
                reenviados: 5,
                en_cola: 2,
                solo_en_nodo: 1,
                lotes: 5,
                total: 412,
                lotes_total: 5,
                ejemplos: [
                    { servicio_id: 1, resultado: 'reenviado', diferencias: ['estado', 'aviso_mora'], detalle: 'Nodo lo tenía activo sin aviso; Argos dice activo con aviso de mora.', servicio_codigo: 'S-000001', servicio_nombre: 'Sala', cliente_id: 1, cliente_nombre: 'Ana Lucía Morales', plan_nombre: 'TV Plus' },
                    { servicio_id: 2, resultado: 'en_cola', diferencias: [], detalle: 'Tenía una llamada pendiente: no se leyó.', servicio_codigo: 'S-000002', servicio_nombre: 'Casa', cliente_id: 2, cliente_nombre: 'Pedro Xicará', plan_nombre: 'TV Plus' },
                    { servicio_id: 999, resultado: 'solo_en_nodo', diferencias: [], detalle: 'Borrado en Argos; Nodo todavía lo tiene.', servicio_codigo: null, servicio_nombre: null, cliente_id: null, cliente_nombre: null, plan_nombre: null },
                ],
            }),
            conciliacion({ id: 2, estado: 'con_fallos', origen: 'manual', usuario_id: 1, iniciada_en: '2026-12-17T21:12:00.000Z', terminada_en: '2026-12-17T21:14:00.000Z', revisados: 410, iguales: 404, reenviados: 3, fallidos: 3, lotes: 5, total: 410, lotes_total: 5 }),
            conciliacion({ id: 1, estado: 'interrumpida', iniciada_en: '2026-12-16T08:50:00.000Z', terminada_en: '2026-12-16T08:51:00.000Z', revisados: 180, iguales: 180, lotes: 2, error: 'Nodo dejó de responder' }),
        ],
        tokens: [
            { id: 501, usuario_id: 90, nombre: 'Nodo IPTV', alcances: { permisos: ['iptv.ver', 'iptv.reportar', 'iptv.solicitar'] }, ultimo_uso: '2026-12-18T16:02:00.000Z', vence_en: null, revocado_en: null, created_at: '2026-12-12T15:00:00.000Z' },
            { id: 500, usuario_id: 90, nombre: 'Nodo IPTV (prueba)', alcances: { permisos: ['iptv.ver', 'iptv.reportar', 'iptv.solicitar'] }, ultimo_uso: '2026-12-09T15:00:00.000Z', vence_en: null, revocado_en: '2026-12-12T15:00:00.000Z', created_at: '2026-12-02T15:00:00.000Z' },
        ],
        usuarioNodoId: 90,
        grupos: [
            { id: 1, nombre: 'Nacionales', canales: 18 },
            { id: 2, nombre: 'Noticias', canales: 9 },
            { id: 3, nombre: 'Infantiles', canales: 7 },
            { id: 4, nombre: 'Películas', canales: 12 },
            { id: 5, nombre: 'Deportes', canales: 8 },
            { id: 6, nombre: 'Música', canales: 6 },
            { id: 7, nombre: 'Cultura', canales: 5 },
        ],
        gruposFallan: false,
        iptvEmpresas: {},
        modelosCatv: [
            { id: 1, empresa_id: 1, modelo: 'HG8247H', ruta: 'InternetGatewayDevice.X_HW_CATV.Enable', valor_encendido: 'true', valor_apagado: 'false', tipo_valor: 'xsd:boolean', nota: 'Probada en la ONU de la abuela, zona 3.', probado_en: '2026-12-18T15:12:00.000Z', prueba_ok: true, prueba_error: null, prueba_valor: 'true', version: 2 },
            { id: 2, empresa_id: 1, modelo: 'F670L', ruta: 'InternetGatewayDevice.X_ZTE-COM_CATV.Enable', valor_encendido: '1', valor_apagado: '0', tipo_valor: 'xsd:unsignedInt', nota: null, probado_en: '2026-12-17T15:00:00.000Z', prueba_ok: true, prueba_error: null, prueba_valor: '1', version: 1 },
            { id: 3, empresa_id: 1, modelo: 'EG8143A5', ruta: 'Device.X_HW_CATV.RFEnable', valor_encendido: 'true', valor_apagado: 'false', tipo_valor: 'xsd:boolean', nota: 'Ruta copiada del manual; falta confirmar.', probado_en: '2026-12-18T14:40:00.000Z', prueba_ok: false, prueba_error: 'el parámetro no existe en este equipo', prueba_valor: null, version: 1 },
            { id: 4, empresa_id: 1, modelo: 'XPON-CATV genérica', ruta: 'InternetGatewayDevice.X_CT-COM_CATV.Status', valor_encendido: 'on', valor_apagado: 'off', tipo_valor: 'xsd:string', nota: null, probado_en: null, prueba_ok: null, prueba_error: null, prueba_valor: null, version: 1 },
        ],
        vistos: [
            { modelo: 'HG8145V5', fabricante: 'Huawei', equipos: 12, servicios_cable: 4 },
            { modelo: 'F601', fabricante: 'ZTE', equipos: 3, servicios_cable: 0 },
            { modelo: 'V2802RH', fabricante: null, equipos: 1, servicios_cable: 1 },
        ],
        serviciosPorModelo: { 'hg8247h': [1, 2], 'f670l': [3], 'eg8143a5': [], 'xpon-catv genérica': [] },
    }
}

/** `servicios_cable` de cada modelo: cuántos servicios de cable tienen una ONU de ese modelo. */
export function serviciosCableDe(tv: TvFixtures, modelo: string): number {
    return tv.serviciosPorModelo[modelo.trim().toLowerCase()]?.length ?? 0
}
