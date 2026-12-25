/**
 * Rutas del modo fixtures del portal (`NUXT_PUBLIC_USE_FIXTURES=true`).
 * Las respuestas se tipan contra `@argosisp/contracts`.
 *
 * El portal usa sesión por cookie httpOnly (sin Bearer). En fixtures la sesión es un estado en
 * memoria: se abre con el código `123456` (`POST /portal/verificar`) y se cierra con `salir`.
 */
import type { Problem, Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { ESCENARIOS_CORTE, ESTADO_REACTIVADO, estadoDe, type EscenarioCorte } from './corte'
import {
    BONIFICACIONES_FIXTURE,
    CODIGO_FIXTURE,
    CONTACTO_FIXTURE,
    CUENTA_DOS_EMPRESAS_FIXTURE,
    CUENTA_FIXTURE,
    CUENTA_PENDIENTE_FIXTURE,
    FACTURAS_FIXTURE,
    NOTAS_CREDITO_FIXTURE,
    PAGOS_FIXTURE,
    PROMESAS_FIXTURE,
    SESION_FIXTURE,
    CONTRASENA_DEFECTO_FIXTURE,
    CONTRASENA_PROPIA_FIXTURE,
    DOCUMENTO_FIXTURE,
    SOLICITUD_FIXTURE,
    SOLICITUD_POR_IP_FIXTURE,
} from './cuenta'
import { EMPRESA_FIXTURE, EMPRESA_SUR_FIXTURE, MARCA_SUR_FIXTURE } from './empresa'
import { BANCOS_FIXTURE, COMPROBANTES_FIXTURE, comprobanteFixture } from './comprobantes'
import { PAGO_EN_LINEA_ID_FIXTURE, pagoEnLineaFixture } from './pagos'
import { ANUNCIOS_FIXTURE } from './anuncios'
import { CANJES_FIXTURE, PREMIOS_FIXTURE, PUNTOS_FIXTURE } from './puntos'
import {
    AVISO_SORTEO_FIXTURE,
    SORTEO_ABIERTO_FIXTURE,
    SORTEO_EJECUTADO_FIXTURE,
    SORTEOS_PUBLICOS_FIXTURE,
} from './sorteos'
import {
    condicionesConPagoPrevioFixture,
    condicionesConPromesaFixture,
    condicionesSinVencidoFixture,
    condicionesFixture,
    promesaSolicitadaFixture,
    type EscenarioResultadoFixture,
} from './promesas'
import { rutasSoporte } from './soporte'

/**
 * Escenario de `/corte` en fixtures: `?fixture=activo|suspendido|desconocido|pendiente` en la URL del
 * portal (solo desarrollo). Por defecto, suspendido. En `reactivacion`, `/portal/estado` responde
 * `activo` desde la segunda consulta.
 */
function escenarioCorte(): EscenarioCorte {
    const pedido = typeof window === 'undefined' ? null : new URL(window.location.href).searchParams.get('fixture')
    return pedido && pedido in ESCENARIOS_CORTE ? pedido as EscenarioCorte : 'suspendido'
}

let consultasEstado = 0

/**
 * Promesa de pago en fixtures: `?promesa=aprobada|rechazada|rechazada_fecha|pendiente_aprobacion|con_promesa|con_pago_previo|sin_vencido` en la
 * URL (solo desarrollo) o `fijarPromesaFixture` en pruebas. Por defecto, aprobada. Tras una
 * aprobada, `/portal/estado` responde `activo` y la cuenta muestra el servicio activo.
 */
type EscenarioPromesa = EscenarioResultadoFixture | 'con_promesa' | 'con_pago_previo' | 'sin_vencido'
const ESCENARIOS_PROMESA: readonly EscenarioPromesa[] = ['aprobada', 'rechazada', 'rechazada_fecha', 'pendiente_aprobacion', 'con_promesa', 'con_pago_previo', 'sin_vencido']
const promesa: { escenario: EscenarioPromesa | null, aprobada: boolean } = { escenario: null, aprobada: false }

export function fijarPromesaFixture(escenario: EscenarioPromesa | null): void {
    promesa.escenario = escenario
    promesa.aprobada = false
}

function escenarioPromesa(): EscenarioPromesa {
    if (promesa.escenario) {
        return promesa.escenario
    }
    const pedido = typeof window === 'undefined' ? null : new URL(window.location.href).searchParams.get('promesa')
    return ESCENARIOS_PROMESA.find(e => e === pedido) ?? 'aprobada'
}

/** Pruebas: qué responde `GET /portal/empresa` (o un 500 con `null`). */
const empresa: { respuesta: Schema<'EmpresaPublica'> | null } = { respuesta: EMPRESA_FIXTURE }

export function fijarEmpresaFixture(respuesta: Schema<'EmpresaPublica'> | null): void {
    empresa.respuesta = respuesta
}

/**
 * Comprobante en fixtures: `fijarComprobanteFixture` en pruebas o `?comprobante=duplicada|archivo|otra_empresa`
 * en la URL (solo desarrollo). Por defecto se recibe; los recibidos se agregan a la lista.
 * `otra_empresa`: el 422 `cuenta_de_otra_empresa` de la API (cuenta de otro NIT que el servicio).
 */
type EscenarioComprobante = 'recibido' | 'duplicada' | 'archivo' | 'otra_empresa'
const comprobantes: { escenario: EscenarioComprobante | null, recibidos: Schema<'PortalComprobante'>[] } = {
    escenario: null,
    recibidos: [],
}

export function fijarComprobanteFixture(escenario: EscenarioComprobante | null): void {
    comprobantes.escenario = escenario
    comprobantes.recibidos = []
}

function escenarioComprobante(): EscenarioComprobante {
    if (comprobantes.escenario) {
        return comprobantes.escenario
    }
    const pedido = typeof window === 'undefined' ? null : new URL(window.location.href).searchParams.get('comprobante')
    return pedido === 'duplicada' || pedido === 'archivo' || pedido === 'otra_empresa' ? pedido : 'recibido'
}

/**
 * Pago en línea en fixtures: `fijarPagoFixture` en pruebas o `?pago_fixture=pagado|fallido|expirado|pendiente|sin_pasarela|varias_empresas`
 * en la URL (solo desarrollo). Por defecto `pagado`: el cobro responde `pendiente` en la primera
 * consulta y `pagado` desde la segunda, y entonces `/portal/estado` responde `activo` (el webhook
 * reactivó). `url_pago` de los fixtures vuelve a `/corte?pago=<id>&estado=…` (no hay pasarela).
 */
type EscenarioPago = 'pagado' | 'fallido' | 'expirado' | 'pendiente' | 'sin_pasarela' | 'varias_empresas'
const ESCENARIOS_PAGO: readonly EscenarioPago[] = ['pagado', 'fallido', 'expirado', 'pendiente', 'sin_pasarela', 'varias_empresas']
const pagos: { escenario: EscenarioPago | null, consultas: number, pagado: boolean, iniciados: number } = {
    escenario: null,
    consultas: 0,
    pagado: false,
    iniciados: 0,
}

export function fijarPagoFixture(escenario: EscenarioPago | null): void {
    pagos.escenario = escenario
    pagos.consultas = 0
    pagos.pagado = false
    pagos.iniciados = 0
}

/** Pruebas: cuántas veces se llamó `POST /portal/pagos/iniciar`. */
export function pagosIniciadosFixture(): number {
    return pagos.iniciados
}

function escenarioPago(): EscenarioPago {
    if (pagos.escenario) {
        return pagos.escenario
    }
    const pedido = typeof window === 'undefined' ? null : new URL(window.location.href).searchParams.get('pago_fixture')
    return ESCENARIOS_PAGO.find(e => e === pedido) ?? 'pagado'
}

/** `url_pago` del cobro creado: vuelve a `/corte` como lo haría el proveedor (con `estado` si pagó o rechazó). */
function urlRetornoFixture(escenario: EscenarioPago): string {
    const estado = escenario === 'pagado' || escenario === 'fallido' ? `&estado=${escenario}` : ''
    return `/corte?pago=${PAGO_EN_LINEA_ID_FIXTURE}${estado}&pago_fixture=${escenario}`
}

/** Sesión del portal simulada. */
const sesion = {
    abierta: false,
    contacto: { ...CONTACTO_FIXTURE },
    origen: 'codigo' as Schema<'PortalSesion'>['origen'],
    /** entró con la contraseña por defecto: todo lo demás responde 403 hasta cambiarla */
    debeCambiar: false,
    propia: CONTRASENA_PROPIA_FIXTURE as string | null,
    /** se pidió el código de la primera entrada con la contraseña de la empresa (PORTAL-4) */
    primeraEntrada: false,
}

function abrirSesion(origen: Schema<'PortalSesion'>['origen'], debeCambiar = false): RespuestaFixture {
    sesion.abierta = true
    sesion.origen = origen
    sesion.debeCambiar = debeCambiar
    cuentaDeLaUrl()
    return { status: 200, cuerpo: { ...SESION_FIXTURE, origen, debe_cambiar_contrasena: debeCambiar } }
}

/**
 * Telegram en fixtures (contrato de A6): tras `POST /portal/telegram/vincular`, la segunda consulta de
 * `GET /portal/telegram` lo da por vinculado (como si el bot hubiera recibido `/start`).
 * `fijarTelegramFixture(false)` simula un portal sin bot configurado.
 */
const telegram = {
    disponible: true,
    pendienteHasta: null as string | null,
    consultas: 0,
    /** empresa del código pendiente (null = sin `empresa_id`: todas las del cliente) */
    pendienteEmpresa: null as number | null,
    /** empresas cuyo bot ya le escribe al cliente */
    vinculadas: new Set<number>(),
}

/** Pruebas: abre o cierra la sesión simulada y restablece el contacto. */
export function fijarSesionFixture(abierta: boolean): void {
    sesion.abierta = abierta
    sesion.contacto = { ...CONTACTO_FIXTURE }
    sesion.origen = 'codigo'
    sesion.debeCambiar = false
    sesion.propia = CONTRASENA_PROPIA_FIXTURE
    sesion.primeraEntrada = false
    telegram.pendienteHasta = null
    telegram.consultas = 0
    telegram.vinculadas.clear()
    whatsapp.marcado = null
}

/** Pruebas: con o sin bot configurado. */
export function fijarTelegramFixture(disponible: boolean): void {
    telegram.disponible = disponible
    telegram.pendienteHasta = null
    telegram.consultas = 0
    telegram.vinculadas.clear()
}

/**
 * WhatsApp en fixtures (contrato Iris 0.6.0 §6.4): `?whatsapp=nuevo|acepta|baja_iris|apagado|sin_conector|fallido`
 * en la URL (solo desarrollo) o `fijarWhatsappFixture` en pruebas. Por defecto, `nuevo` (encendido y sin
 * elegir). `POST /portal/whatsapp` deja el estado pedido con la entrega `pendiente`, como la API.
 */
export type EscenarioWhatsapp = 'nuevo' | 'acepta' | 'baja_iris' | 'apagado' | 'sin_conector' | 'fallido'
const ESCENARIOS_WHATSAPP: readonly EscenarioWhatsapp[] = ['nuevo', 'acepta', 'baja_iris', 'apagado', 'sin_conector', 'fallido']
export const WHATSAPP_OCURRIDO_FIXTURE = '2026-11-02T15:30:00.000Z'
const whatsapp: { escenario: EscenarioWhatsapp | null, marcado: Schema<'PortalWhatsapp'> | null } = { escenario: null, marcado: null }

export function fijarWhatsappFixture(escenario: EscenarioWhatsapp | null): void {
    whatsapp.escenario = escenario
    whatsapp.marcado = null
}

function escenarioWhatsapp(): EscenarioWhatsapp {
    if (whatsapp.escenario) {
        return whatsapp.escenario
    }
    const pedido = typeof window === 'undefined' ? null : new URL(window.location.href).searchParams.get('whatsapp')
    return ESCENARIOS_WHATSAPP.find(e => e === pedido) ?? 'nuevo'
}

/** Mismos valores por defecto que `whatsappPortal` de la API (`visible: false` con todo vacío). */
const WHATSAPP_OCULTO: Schema<'PortalWhatsapp'> = {
    visible: false,
    disponible: false,
    motivo: null,
    empresas: [],
    estado: null,
    ocurrido_en: null,
    origen: null,
    baja_de_iris: false,
    entrega: null,
}

function whatsappFixture(): Schema<'PortalWhatsapp'> {
    if (whatsapp.marcado) {
        return whatsapp.marcado
    }
    const escenario = escenarioWhatsapp()
    if (escenario === 'apagado') {
        return WHATSAPP_OCULTO
    }
    const base: Schema<'PortalWhatsapp'> = { ...WHATSAPP_OCULTO, visible: true, disponible: true, empresas: empresasDelCliente() }
    switch (escenario) {
        case 'sin_conector':
            return {
                ...base,
                disponible: false,
                motivo: 'Los avisos por WhatsApp no están disponibles en este momento. Inténtalo de nuevo más tarde.',
                estado: 'acepta',
                ocurrido_en: WHATSAPP_OCURRIDO_FIXTURE,
                origen: 'argos_portal',
                entrega: 'enviado',
            }
        case 'acepta':
            return { ...base, estado: 'acepta', ocurrido_en: WHATSAPP_OCURRIDO_FIXTURE, origen: 'argos_panel', entrega: 'enviado' }
        case 'baja_iris':
            return { ...base, estado: 'baja', ocurrido_en: WHATSAPP_OCURRIDO_FIXTURE, origen: 'iris_cliente', baja_de_iris: true }
        case 'fallido':
            return { ...base, estado: 'acepta', ocurrido_en: WHATSAPP_OCURRIDO_FIXTURE, origen: 'argos_portal', entrega: 'fallido' }
        default:
            return base
    }
}

export const BOT_FIXTURE = 'ArgosIspBot'
export const CODIGO_TELEGRAM_FIXTURE = 'K7QX2M9PTA'

/** Fibra Sur tiene su propio bot; las demás empresas usan el global. */
export const BOT_SUR_FIXTURE = 'FibraSurBot'

function botDe(empresaId: number): string {
    return empresaId === MARCA_SUR_FIXTURE.id ? BOT_SUR_FIXTURE : BOT_FIXTURE
}

/** Empresas de los servicios vigentes del cliente de la sesión (como `telegramPorEmpresa`). */
function empresasDelCliente(): Schema<'PortalMarcaEmpresa'>[] {
    const marcas = new Map<number, Schema<'PortalMarcaEmpresa'>>()
    for (const servicio of cuentaActual().servicios) {
        if (servicio.estado !== 'retirado') {
            marcas.set(servicio.empresa.id, servicio.empresa)
        }
    }
    return [...marcas.values()].sort((a, b) => a.id - b.id)
}

function estadoTelegramFixture(): Schema<'PortalTelegram'> {
    return {
        vinculado: sesion.contacto.telegram_vinculado,
        disponible: telegram.disponible,
        bot: telegram.disponible ? BOT_FIXTURE : null,
        empresas: empresasDelCliente().map(empresa => ({
            empresa,
            disponible: telegram.disponible,
            bot: telegram.disponible ? botDe(empresa.id) : null,
            vinculado: sesion.contacto.telegram_vinculado && telegram.vinculadas.has(empresa.id),
        })),
    }
}

function problema(status: number, codigo: string, title: string, detail: string): RespuestaFixture {
    const cuerpo: Problem = { type: `urn:argosisp:problema:${codigo}`, title, status, detail }
    return { status, cuerpo }
}

const SIN_SESION = () => problema(
    401,
    'no_autenticado',
    'No autenticado',
    'Entra a tu cuenta para ver esta información.',
)

const CAMBIO_REQUERIDO = () => problema(
    403,
    'cambio_contrasena_requerido',
    'Cambia tu contraseña',
    'Entraste con la contraseña que te dio la empresa. Elige una propia para seguir.',
)

function conSesion(responder: () => RespuestaFixture): () => RespuestaFixture {
    return () => !sesion.abierta ? SIN_SESION() : sesion.debeCambiar ? CAMBIO_REQUERIDO() : responder()
}

/** `conSesion` para manejadores que leen la solicitud (soporte y contactos). */
function conSesionSolicitud(responder: (s: SolicitudFixture) => RespuestaFixture): (s: SolicitudFixture) => RespuestaFixture {
    return s => !sesion.abierta ? SIN_SESION() : sesion.debeCambiar ? CAMBIO_REQUERIDO() : responder(s)
}

/** Pruebas: el cliente de fixtures ya usa la contraseña por defecto (`null`) o una propia. */
export function fijarContrasenaFixture(propia: string | null): void {
    sesion.propia = propia
}

function pagina<T>(data: T[]): { status: number, cuerpo: { data: T[], nextCursor: string | null } } {
    return { status: 200, cuerpo: { data, nextCursor: null } }
}

/**
 * Pruebas de robustez: una ruta (`'GET /api/v1/portal/estado'`) responde un error fijo
 * (`RespuestaFixture`, p. ej. un 429 o un 502 del proxy) o `'sin_conexion'` (el `fetch` falla
 * como sin red). `null` la devuelve a la normalidad; `limpiarFallasFixture()` las quita todas.
 */
export type FallaFixture = RespuestaFixture | 'sin_conexion'
const fallas = new Map<string, FallaFixture>()

export function fijarFallaFixture(ruta: string, falla: FallaFixture | null): void {
    if (falla === null) {
        fallas.delete(ruta)
    }
    else {
        fallas.set(ruta, falla)
    }
}

export function limpiarFallasFixture(): void {
    fallas.clear()
}

/** Pruebas: cuenta del cliente de la sesión (p. ej. con varios servicios); `null` = la de siempre. */
const cuentaFija: { respuesta: Schema<'PortalCuenta'> | null } = { respuesta: null }

export function fijarCuentaFixture(respuesta: Schema<'PortalCuenta'> | null): void {
    cuentaFija.respuesta = respuesta
}

/**
 * Desarrollo: `?cuenta=dos_empresas` en la URL muestra un cliente con servicios en dos empresas y
 * `?cuenta=pendiente`, uno con el servicio pendiente de instalación. Se
 * recuerda en la pestaña (`sessionStorage`): entrar con el código navega a `/cuenta` sin la query.
 */
const CLAVE_CUENTA = 'argos:fixture:cuenta'
function cuentaDeLaUrl(): Schema<'PortalCuenta'> | null {
    if (typeof window === 'undefined') {
        return null
    }
    let pedido = new URL(window.location.href).searchParams.get('cuenta')
    try {
        if (pedido) {
            sessionStorage.setItem(CLAVE_CUENTA, pedido)
        }
        else {
            pedido = sessionStorage.getItem(CLAVE_CUENTA)
        }
    }
    catch {
        // Sin almacenamiento: solo cuenta la URL.
    }
    if (pedido === 'pendiente') {
        return CUENTA_PENDIENTE_FIXTURE
    }
    return pedido === 'dos_empresas' ? CUENTA_DOS_EMPRESAS_FIXTURE : null
}

function cuentaActual(): Schema<'PortalCuenta'> {
    return cuentaFija.respuesta ?? cuentaDeLaUrl() ?? CUENTA_FIXTURE
}

/** Error del proxy de Nitro cuando la API no responde (`server/api/v1/portal/[...ruta].ts`). */
export const API_CAIDA_FIXTURE: RespuestaFixture = {
    status: 502,
    cuerpo: {
        type: 'urn:argosisp:problema:api_no_disponible',
        title: 'Servicio no disponible',
        status: 502,
        detail: 'No pudimos contactar al sistema. Intenta de nuevo en unos segundos.',
    } satisfies Problem,
}

function conFallas(rutas: RutasFixture): RutasFixture {
    return Object.fromEntries(Object.entries(rutas).map(([clave, manejador]) => [
        clave,
        (solicitud: Parameters<typeof manejador>[0]) => {
            const falla = fallas.get(clave)
            if (falla === 'sin_conexion') {
                throw new TypeError('Failed to fetch')
            }
            return falla ?? manejador(solicitud)
        },
    ]))
}

/**
 * Anuncios: `fijarAnunciosFixture(lista)` en pruebas o `?anuncios=1|3` en la URL (desarrollo; se
 * recuerda en la pestaña). Por defecto ninguno: el portal y `/corte` quedan como sin esta función.
 * Los eventos (vistas y clics) se anotan para las pruebas.
 */
const CLAVE_ANUNCIOS = 'argos:fixture:anuncios'
const anuncios: {
    lista: Schema<'PortalAnuncio'>[] | null
    eventos: Array<{ id: number, tipo: string, visitante: string, lugar: string }>
} = { lista: null, eventos: [] }

export function fijarAnunciosFixture(lista: Schema<'PortalAnuncio'>[] | null): void {
    anuncios.lista = lista
    anuncios.eventos = []
}

export function eventosAnunciosFixture() {
    return anuncios.eventos
}

function anunciosDeLaUrl(): Schema<'PortalAnuncio'>[] {
    if (typeof window === 'undefined') {
        return []
    }
    let pedido = new URL(window.location.href).searchParams.get('anuncios')
    try {
        if (pedido) {
            sessionStorage.setItem(CLAVE_ANUNCIOS, pedido)
        }
        else {
            pedido = sessionStorage.getItem(CLAVE_ANUNCIOS)
        }
    }
    catch {
        // Sin almacenamiento: solo cuenta la URL.
    }
    const cuantos = Number(pedido)
    return Number.isInteger(cuantos) && cuantos > 0 ? ANUNCIOS_FIXTURE.slice(0, cuantos) : []
}

/**
 * Puntos de lealtad: `fijarPuntosFixture` en pruebas o `?puntos=visible|canje` en la URL (desarrollo;
 * se recuerda en la pestaña). Por defecto el programa no está visible en el portal (así viene de
 * fábrica): ni la sección ni la pestaña aparecen. `visible`: se ven los puntos pero el canje está
 * apagado (403 `canje_portal_inactivo`); `canje`: también se canjea. Cada canje descuenta el saldo.
 */
type EscenarioPuntos = 'oculto' | 'visible' | 'canje'
const CLAVE_PUNTOS = 'argos:fixture:puntos'
const puntos: {
    escenario: EscenarioPuntos | null
    saldo: number
    canjes: Schema<'PortalCanje'>[]
    movimientos: Schema<'PortalPuntosEmpresa'>['movimientos']
} = { escenario: null, saldo: PUNTOS_FIXTURE.saldo, canjes: [], movimientos: [] }

export function fijarPuntosFixture(escenario: EscenarioPuntos | null, saldo = PUNTOS_FIXTURE.saldo): void {
    puntos.escenario = escenario
    puntos.saldo = saldo
    puntos.canjes = []
    puntos.movimientos = []
}

function escenarioPuntos(): EscenarioPuntos {
    if (puntos.escenario) {
        return puntos.escenario
    }
    if (typeof window === 'undefined') {
        return 'oculto'
    }
    let pedido = new URL(window.location.href).searchParams.get('puntos')
    try {
        if (pedido) {
            sessionStorage.setItem(CLAVE_PUNTOS, pedido)
        }
        else {
            pedido = sessionStorage.getItem(CLAVE_PUNTOS)
        }
    }
    catch {
        // Sin almacenamiento: solo cuenta la URL.
    }
    return pedido === 'visible' || pedido === 'canje' ? pedido : 'oculto'
}

// Se lee al cargar: `/entrar?puntos=canje` debe recordarse aunque la primera consulta de puntos
// llegue después de entrar con el código (ya sin la query).
escenarioPuntos()

function puntosActuales(): Schema<'PortalPuntosEmpresa'> {
    return {
        ...PUNTOS_FIXTURE,
        saldo: puntos.saldo,
        programa: { ...PUNTOS_FIXTURE.programa, canje_portal: escenarioPuntos() === 'canje' },
        movimientos: [...puntos.movimientos, ...PUNTOS_FIXTURE.movimientos].slice(0, 20),
    }
}

/** Lo mismo que calcula la API (`app/portal/puntos.ts`): cuánto falta y por qué no se canjea. */
function premiosActuales(): Schema<'PortalPremio'>[] {
    const canje = escenarioPuntos() === 'canje'
    return PREMIOS_FIXTURE.map((p) => {
        const faltan = Math.max(0, Math.max(p.costo_puntos, PUNTOS_FIXTURE.programa.minimo_canje) - puntos.saldo)
        const motivo = !canje
            ? 'canje_desactivado'
            : p.motivo_no_canjeable === 'no_disponible_en_portal'
                ? 'no_disponible_en_portal'
                : p.agotado ? 'agotado' : faltan > 0 ? 'puntos_insuficientes' : null
        return { ...p, faltan, canjeable: motivo === null, motivo_no_canjeable: motivo }
    })
}

/**
 * Sorteos: `fijarSorteosFixture(true)` en pruebas o `?sorteos=1` en la URL (desarrollo; se recuerda
 * en la pestaña). Por defecto ninguno publicado: ni aviso en el carrusel ni sorteos en la cuenta.
 * La página pública de un sorteo responde siempre (es pública, como en la API).
 */
const CLAVE_SORTEOS = 'argos:fixture:sorteos'
const sorteos: { activos: boolean | null } = { activos: null }

export function fijarSorteosFixture(activos: boolean | null): void {
    sorteos.activos = activos
}

function sorteosActivos(): boolean {
    if (sorteos.activos !== null) {
        return sorteos.activos
    }
    if (typeof window === 'undefined') {
        return false
    }
    let pedido = new URL(window.location.href).searchParams.get('sorteos')
    try {
        if (pedido) {
            sessionStorage.setItem(CLAVE_SORTEOS, pedido)
        }
        else {
            pedido = sessionStorage.getItem(CLAVE_SORTEOS)
        }
    }
    catch {
        // Sin almacenamiento: solo cuenta la URL.
    }
    return pedido === '1'
}

// Se lee al cargar, como `?puntos=`: debe recordarse aunque la consulta llegue después de entrar.
sorteosActivos()

const rutasBase: RutasFixture = {
    ...rutasSoporte(conSesionSolicitud),
    'GET /api/v1/portal/anuncios': () => ({
        status: 200,
        cuerpo: { data: anuncios.lista ?? anunciosDeLaUrl() },
    }),
    'POST /api/v1/portal/anuncios/:id/eventos': ({ params, cuerpo }) => {
        const evento = cuerpo as { tipo: string, visitante: string, lugar: string }
        anuncios.eventos.push({ id: Number(params.id), ...evento })
        return { status: 204 }
    },
    'GET /api/v1/portal/puntos': conSesion(() => ({
        status: 200,
        cuerpo: { data: escenarioPuntos() === 'oculto' ? [] : [puntosActuales()] },
    })),
    'GET /api/v1/portal/premios': conSesion(() => ({
        status: 200,
        cuerpo: { data: escenarioPuntos() === 'oculto' ? [] : premiosActuales() },
    })),
    'GET /api/v1/portal/canjes': conSesion(() => pagina([...puntos.canjes, ...CANJES_FIXTURE])),
    'POST /api/v1/portal/canjes': ({ cuerpo }) => {
        if (!sesion.abierta) {
            return SIN_SESION()
        }
        const pedido = cuerpo as { premio_id: number, servicio_id: number }
        const premio = escenarioPuntos() === 'oculto' ? undefined : premiosActuales().find(p => p.id === pedido.premio_id)
        if (!premio) {
            return problema(404, 'no_encontrado', 'No encontrado', 'Ese premio no está disponible en el portal')
        }
        if (premio.motivo_no_canjeable === 'canje_desactivado') {
            return problema(403, 'canje_portal_inactivo', 'Canje no disponible', 'El canje de puntos desde el portal no está activo.')
        }
        if (premio.motivo_no_canjeable === 'puntos_insuficientes') {
            return problema(422, 'saldo_insuficiente', 'Saldo insuficiente', `Te faltan ${premio.faltan} puntos para este premio.`)
        }
        if (premio.motivo_no_canjeable) {
            return problema(422, 'recompensa_no_disponible', 'Premio no disponible', 'Este premio se canjea en nuestras oficinas.')
        }
        puntos.saldo -= premio.costo_puntos
        const ahora = new Date().toISOString()
        const reservado = premio.tipo === 'descuento_factura' || premio.tipo === 'mes_gratis'
        const canje: Schema<'PortalCanje'> = {
            id: 900 + puntos.canjes.length,
            empresa_id: premio.empresa_id,
            servicio_id: pedido.servicio_id,
            premio_nombre: premio.nombre,
            tipo: premio.tipo,
            puntos: premio.costo_puntos,
            estado: reservado ? 'reservado' : 'aplicado',
            descuento: null,
            aplicado_en: reservado ? null : ahora,
            created_at: ahora,
        }
        puntos.canjes.unshift(canje)
        puntos.movimientos.unshift({
            id: 9900 + puntos.movimientos.length,
            tipo: 'canje',
            origen_tipo: 'canje',
            puntos: -premio.costo_puntos,
            servicio_id: pedido.servicio_id,
            vence_en: null,
            created_at: ahora,
        })
        return { status: 201, cuerpo: canje }
    },
    'GET /api/v1/portal/avisos-sorteo': ({ query }) => {
        // en el inicio hace falta la sesión; en la página de corte basta la IP
        const identificado = query.get('lugar') === 'pagina_corte' || sesion.abierta
        return { status: 200, cuerpo: { data: sorteosActivos() && identificado ? [AVISO_SORTEO_FIXTURE] : [] } }
    },
    'GET /api/v1/portal/sorteos': conSesion(() => ({
        status: 200,
        cuerpo: sorteosActivos() ? [SORTEO_ABIERTO_FIXTURE, SORTEO_EJECUTADO_FIXTURE] : [],
    })),
    'GET /api/v1/portal/sorteos/:id/publico': ({ params }) => {
        const sorteo = SORTEOS_PUBLICOS_FIXTURE[Number(params.id)]
        return sorteo
            ? { status: 200, cuerpo: sorteo }
            : problema(404, 'no_encontrado', 'No encontrado', 'Ese sorteo no está disponible. Revisa los sorteos vigentes en tu cuenta.')
    },
    'GET /api/v1/portal/quien-soy': () => {
        consultasEstado = 0
        return { status: 200, cuerpo: ESCENARIOS_CORTE[escenarioCorte()] }
    },
    'GET /api/v1/portal/estado': () => {
        consultasEstado += 1
        const escenario = escenarioCorte()
        if (promesa.aprobada || pagos.pagado || (escenario === 'reactivacion' && consultasEstado >= 2)) {
            return { status: 200, cuerpo: ESTADO_REACTIVADO }
        }
        return { status: 200, cuerpo: estadoDe(ESCENARIOS_CORTE[escenario]) }
    },

    // Multiempresa: `empresa_id=2` es Fibra Sur; lo demás (la 1, `de=cliente` y por IP), Red Altiplano.
    'GET /api/v1/portal/empresa': ({ query }) => {
        if (!empresa.respuesta) {
            return problema(500, 'interno', 'Error interno', 'No se pudo leer la configuración.')
        }
        if (query.get('de') === 'cliente' && !sesion.abierta) {
            return SIN_SESION()
        }
        if (query.get('empresa_id') === String(EMPRESA_SUR_FIXTURE.id)) {
            return { status: 200, cuerpo: EMPRESA_SUR_FIXTURE }
        }
        if (query.has('empresa_id') && query.get('empresa_id') !== String(empresa.respuesta.id)) {
            return problema(404, 'no_encontrado', 'No encontrado', 'La empresa no existe')
        }
        return { status: 200, cuerpo: empresa.respuesta }
    },

    'POST /api/v1/portal/codigo': ({ cuerpo }) => {
        const datos = (cuerpo ?? {}) as { identificador?: string, por_ip?: boolean }
        if (datos.por_ip) {
            return { status: 202, cuerpo: SOLICITUD_POR_IP_FIXTURE }
        }
        if (!datos.identificador) {
            return {
                status: 422,
                cuerpo: {
                    type: 'urn:argosisp:problema:validacion',
                    title: 'Datos inválidos',
                    status: 422,
                    errors: [{ field: 'identificador', message: 'Escribe tu NIT, CUI o usuario de conexión' }],
                } satisfies Problem,
            }
        }
        return { status: 202, cuerpo: SOLICITUD_FIXTURE }
    },
    'POST /api/v1/portal/verificar': ({ cuerpo }) => {
        const datos = (cuerpo ?? {}) as { codigo?: string }
        if (datos.codigo !== CODIGO_FIXTURE) {
            return problema(422, 'codigo_invalido', 'Código no válido', 'El código no es correcto. Te quedan 4 intentos.')
        }
        // `?cuenta=dos_empresas` de /entrar queda recordado para /cuenta (se navega sin la query).
        if (sesion.primeraEntrada) {
            sesion.primeraEntrada = false
            return abrirSesion('contrasena', true)
        }
        return abrirSesion('codigo')
    },
    'POST /api/v1/portal/entrar': ({ cuerpo }) => {
        const datos = (cuerpo ?? {}) as { documento?: string, contrasena?: string }
        // `/entrar?contrasena=defecto` (desarrollo y e2e): el cliente aún usa la de la empresa.
        const pedido = typeof window === 'undefined' ? null : new URL(window.location.href).searchParams.get('contrasena')
        if ((pedido === 'defecto' || pedido === 'sin_canal') && sesion.propia === CONTRASENA_PROPIA_FIXTURE) {
            sesion.propia = null
        }
        const documento = (datos.documento ?? '').replace(/[\s-]/g, '').toUpperCase()
        if (documento === DOCUMENTO_FIXTURE) {
            if (sesion.propia !== null && datos.contrasena === sesion.propia) {
                const abierta = abrirSesion('contrasena')
                return {
                    status: 200,
                    cuerpo: { resultado: 'sesion', sesion: abierta.cuerpo as Schema<'PortalSesion'>, codigo: null } satisfies Schema<'PortalEntrada'>,
                }
            }
            if (sesion.propia === null && datos.contrasena === CONTRASENA_DEFECTO_FIXTURE) {
                // `/entrar?contrasena=sin_canal`: el cliente no tiene correo ni Telegram registrado.
                if (pedido === 'sin_canal') {
                    const nombre = empresa.respuesta?.nombre ?? 'la empresa'
                    return problema(
                        403,
                        'sin_canal_registrado',
                        'Pide ayuda para entrar',
                        `Es tu primera vez con la contraseña que te dio ${nombre}. Para confirmar que eres tú te enviamos un código a tu correo o Telegram, pero no tienes ninguno registrado. Comunícate con ${nombre} para que registren tu correo o tu Telegram y vuelve a intentarlo.`,
                    )
                }
                sesion.primeraEntrada = true
                return {
                    status: 200,
                    cuerpo: { resultado: 'codigo_requerido', sesion: null, codigo: SOLICITUD_POR_IP_FIXTURE } satisfies Schema<'PortalEntrada'>,
                }
            }
        }
        return problema(
            422,
            'credenciales_invalidas',
            'Datos de acceso incorrectos',
            'El documento o la contraseña no son correctos. Revisa y vuelve a intentar, o entra con un código.',
        )
    },
    'POST /api/v1/portal/corte/sesion': () => {
        if (!ESCENARIOS_CORTE[escenarioCorte()].identificado) {
            return problema(
                422,
                'no_identificado',
                'Regla de negocio',
                'No pudimos confirmar tu conexión. Entra con tu documento y contraseña o pide un código.',
            )
        }
        return abrirSesion('corte')
    },
    'GET /api/v1/portal/sesion': () => sesion.abierta
        ? { status: 200, cuerpo: { ...SESION_FIXTURE, origen: sesion.origen, debe_cambiar_contrasena: sesion.debeCambiar } }
        : SIN_SESION(),
    'POST /api/v1/portal/contrasena': ({ cuerpo }) => {
        if (!sesion.abierta) {
            return SIN_SESION()
        }
        const datos = (cuerpo ?? {}) as { contrasena_actual?: string, contrasena_nueva?: string }
        const actual = sesion.propia ?? CONTRASENA_DEFECTO_FIXTURE
        const campo = (field: string, message: string): RespuestaFixture => ({
            status: 422,
            cuerpo: {
                type: 'urn:argosisp:problema:validacion',
                title: 'Datos inválidos',
                status: 422,
                detail: message,
                errors: [{ field, message }],
            } satisfies Problem,
        })
        if (datos.contrasena_actual !== actual) {
            return campo('contrasena_actual', 'La contraseña actual no es correcta')
        }
        if (datos.contrasena_nueva === CONTRASENA_DEFECTO_FIXTURE) {
            return campo('contrasena_nueva', 'Elige una contraseña distinta a la que te dio la empresa')
        }
        sesion.propia = datos.contrasena_nueva ?? null
        sesion.debeCambiar = false
        return {
            status: 200,
            cuerpo: { actualizada_en: '2026-10-20T15:00:00.000Z', sesiones_cerradas: 0 } satisfies Schema<'PortalContrasenaCambiada'>,
        }
    },
    'POST /api/v1/portal/salir': () => {
        sesion.abierta = false
        sesion.debeCambiar = false
        return { status: 204 }
    },
    'GET /api/v1/portal/cuenta': conSesion(() => cuentaFija.respuesta ?? cuentaDeLaUrl()
        ? { status: 200, cuerpo: cuentaFija.respuesta ?? cuentaDeLaUrl() }
        : {
                status: 200,
                cuerpo: {
                    ...CUENTA_FIXTURE,
                    cliente: sesion.contacto,
                    servicios: CUENTA_FIXTURE.servicios.map(servicio => promesa.aprobada
                        ? { ...servicio, estado: 'activo' as const, promesa_activa: true, adicionales: servicio.adicionales.map(a => ({ ...a, bloqueado: false })) }
                        : servicio),
                } satisfies Schema<'PortalCuenta'>,
            }),
    'GET /api/v1/portal/facturas': conSesion(() => pagina(FACTURAS_FIXTURE)),
    'GET /api/v1/portal/bonificaciones': conSesion(() => pagina(BONIFICACIONES_FIXTURE)),
    'GET /api/v1/portal/notas-credito': conSesion(() => pagina(NOTAS_CREDITO_FIXTURE)),
    'GET /api/v1/portal/pagos': conSesion(() => pagina(PAGOS_FIXTURE)),
    'GET /api/v1/portal/promesas': conSesion(() => pagina(PROMESAS_FIXTURE)),
    'GET /api/v1/portal/promesas/condiciones': ({ query }) => {
        if (query.has('servicio_id') && !sesion.abierta) {
            return SIN_SESION()
        }
        return {
            status: 200,
            cuerpo: escenarioPromesa() === 'con_promesa' || promesa.aprobada
                ? condicionesConPromesaFixture()
                : escenarioPromesa() === 'con_pago_previo'
                    ? condicionesConPagoPrevioFixture()
                    : escenarioPromesa() === 'sin_vencido'
                        ? condicionesSinVencidoFixture()
                        : condicionesFixture(),
        }
    },
    'POST /api/v1/portal/promesas': ({ cuerpo }) => {
        // `monto` ya no se envía: la promesa cubre todo lo vencido (Argos lo calcula)
        const datos = (cuerpo ?? {}) as { vence_el?: string, servicio_id?: number }
        if (datos.servicio_id !== undefined && !sesion.abierta) {
            return SIN_SESION()
        }
        const escenario = escenarioPromesa()
        if (escenario === 'con_promesa' || promesa.aprobada) {
            return problema(409, 'promesa_abierta', 'Promesa abierta', 'Ya tienes una promesa de pago en curso. Puedes verla en tu cuenta; paga antes de su fecha para mantener tu servicio.')
        }
        if (escenario === 'sin_vencido') {
            return problema(422, 'sin_deuda', 'Sin deuda vencida', 'No tienes facturas vencidas: no necesitas una promesa de pago.')
        }
        if (escenario === 'aprobada') {
            promesa.aprobada = true
        }
        return {
            status: 201,
            cuerpo: promesaSolicitadaFixture(escenario === 'con_pago_previo' ? 'rechazada' : escenario, { vence_el: datos.vence_el ?? '' }),
        }
    },
    'POST /api/v1/portal/pagos/iniciar': ({ cuerpo }) => {
        const datos = (cuerpo ?? {}) as { servicio_id?: number }
        if (datos.servicio_id !== undefined && !sesion.abierta) {
            return SIN_SESION()
        }
        pagos.iniciados += 1
        if (escenarioPago() === 'varias_empresas') {
            return problema(
                422,
                'pago_de_varias_empresas',
                'Regla de negocio',
                'Esas facturas son de empresas distintas y cada una se paga por separado. Elige las facturas de una sola empresa (o paga un servicio a la vez).',
            )
        }
        if (escenarioPago() === 'sin_pasarela') {
            return problema(
                503,
                'pasarela_no_configurada',
                'Pago en línea no disponible',
                'El pago en línea no está disponible en este momento. Paga por depósito o en nuestra oficina.',
            )
        }
        pagos.consultas = 0
        return {
            status: 201,
            // Simula la ida y vuelta: el "proveedor" devuelve a /corte con el estado, como url_retorno.
            cuerpo: pagoEnLineaFixture({ url_pago: urlRetornoFixture(escenarioPago()) }),
        }
    },
    'GET /api/v1/portal/pagos/en-linea/:id': ({ params }) => {
        if (Number(params.id) !== PAGO_EN_LINEA_ID_FIXTURE) {
            return problema(404, 'no_encontrado', 'No encontrado', 'No encontramos ese pago en línea')
        }
        pagos.consultas += 1
        const escenario = escenarioPago()
        // Sin cobro creado (sin pasarela o facturas de varias empresas): queda pendiente.
        if (escenario === 'pendiente' || escenario === 'sin_pasarela' || escenario === 'varias_empresas' || pagos.consultas < 2) {
            return { status: 200, cuerpo: pagoEnLineaFixture() }
        }
        if (escenario === 'pagado') {
            pagos.pagado = true
            return { status: 200, cuerpo: pagoEnLineaFixture({ estado: 'pagado', url_pago: null, pagado_en: '2026-10-16T18:05:00.000Z' }) }
        }
        return { status: 200, cuerpo: pagoEnLineaFixture({ estado: escenario, url_pago: null }) }
    },
    'GET /api/v1/portal/bancos': () => ({ status: 200, cuerpo: BANCOS_FIXTURE }),
    'GET /api/v1/portal/comprobantes': conSesion(() => pagina([...comprobantes.recibidos, ...COMPROBANTES_FIXTURE])),
    'POST /api/v1/portal/comprobantes': ({ cuerpo }) => {
        const datos = (cuerpo ?? {}) as Record<string, string | File | undefined>
        if (datos.servicio_id !== undefined && !sesion.abierta) {
            return SIN_SESION()
        }
        const escenario = escenarioComprobante()
        if (escenario === 'duplicada') {
            return problema(
                409,
                'referencia_duplicada',
                'Referencia duplicada',
                'Ya recibimos un pago o comprobante con esa referencia para esa cuenta. Si ya lo enviaste, espera la revisión; si no, revisa el número de la boleta.',
            )
        }
        if (escenario === 'otra_empresa') {
            return {
                status: 422,
                cuerpo: {
                    type: 'urn:argosisp:problema:cuenta_de_otra_empresa',
                    title: 'Cuenta de otra empresa',
                    status: 422,
                    detail: 'Esa cuenta es de otra empresa, no de la que te factura este servicio. Elige una de las cuentas que aparecen para tu servicio; si ya depositaste ahí, comunícate con nosotros.',
                    errors: [{ field: 'cuenta_bancaria_id', rule: 'cuenta_de_otra_empresa', message: 'Esa cuenta es de otra empresa. Elige una de las cuentas de tu servicio.' }],
                } satisfies Problem,
            }
        }
        if (escenario === 'archivo') {
            return {
                status: 422,
                cuerpo: {
                    type: 'urn:argosisp:problema:validacion',
                    title: 'Datos inválidos',
                    status: 422,
                    detail: 'Revisa los datos del comprobante',
                    errors: [{ field: 'archivo', rule: 'tipo', message: 'Sube una foto (JPG, PNG o WebP) o un PDF del comprobante.' }],
                } satisfies Problem,
            }
        }
        const cuenta = EMPRESA_FIXTURE.cuentas_deposito.find(c => String(c.id) === datos.cuenta_bancaria_id)
        const banco = BANCOS_FIXTURE.find(b => String(b.id) === datos.banco_origen_id)
        const archivo = datos.archivo instanceof File ? datos.archivo : null
        const recibido = comprobanteFixture({
            id: 100 + comprobantes.recibidos.length,
            metodo: (datos.metodo as Schema<'PortalComprobante'>['metodo'] | undefined) ?? 'deposito',
            cuenta_destino: cuenta ? `${cuenta.banco} · ${cuenta.alias}` : 'Cuenta',
            banco_origen: banco?.nombre ?? null,
            referencia: String(datos.referencia ?? ''),
            monto: String(datos.monto ?? '0.00'),
            fecha_deposito: String(datos.fecha_deposito ?? ''),
            archivo_tipo: archivo?.type === 'application/pdf' ? 'application/pdf' : 'image/jpeg',
            archivo_nombre: archivo?.name ?? null,
            created_at: new Date().toISOString(),
        })
        comprobantes.recibidos.unshift(recibido)
        return { status: 201, cuerpo: recibido }
    },
    'GET /api/v1/portal/whatsapp': conSesion(() => ({ status: 200, cuerpo: whatsappFixture() })),
    'POST /api/v1/portal/whatsapp': ({ cuerpo: pedido }) => {
        if (!sesion.abierta) {
            return SIN_SESION()
        }
        const actual = whatsappFixture()
        if (!actual.visible) {
            return problema(422, 'whatsapp_no_disponible', 'Regla de negocio', 'Los avisos por WhatsApp no están activos para tu servicio')
        }
        const valor = (pedido as { estado?: string } | undefined)?.estado
        if (valor !== 'acepta' && valor !== 'baja') {
            return problema(422, 'validacion', 'Validación fallida', 'El estado debe ser acepta o baja')
        }
        whatsapp.marcado = {
            ...actual,
            estado: valor,
            ocurrido_en: new Date().toISOString(),
            origen: 'argos_portal',
            baja_de_iris: false,
            entrega: 'pendiente',
        }
        return { status: 200, cuerpo: whatsapp.marcado }
    },
    'GET /api/v1/portal/telegram': conSesion(() => {
        if (telegram.pendienteHasta) {
            telegram.consultas += 1
            if (telegram.consultas >= 2) {
                telegram.pendienteHasta = null
                const empresas = telegram.pendienteEmpresa === null
                    ? empresasDelCliente().map(e => e.id)
                    : [telegram.pendienteEmpresa]
                for (const id of empresas) {
                    telegram.vinculadas.add(id)
                }
                sesion.contacto = { ...sesion.contacto, telegram_vinculado: true, version: sesion.contacto.version + 1 }
            }
        }
        return { status: 200, cuerpo: estadoTelegramFixture() }
    }),
    'POST /api/v1/portal/telegram/vincular': ({ cuerpo: pedido }) => {
        if (!sesion.abierta) {
            return SIN_SESION()
        }
        if (!telegram.disponible) {
            return problema(503, 'telegram_no_configurado', 'Telegram no disponible', 'La vinculación con Telegram no está disponible en este momento')
        }
        const empresaId = (pedido as { empresa_id?: number } | undefined)?.empresa_id ?? null
        if (empresaId !== null && !empresasDelCliente().some(e => e.id === empresaId)) {
            return problema(404, 'no_encontrado', 'No encontrado', 'No tienes servicios con esa empresa')
        }
        telegram.pendienteHasta = new Date(Date.now() + 15 * 60_000).toISOString()
        telegram.pendienteEmpresa = empresaId
        telegram.consultas = 0
        const bot = empresaId === null ? BOT_FIXTURE : botDe(empresaId)
        const cuerpo: Schema<'PortalVinculoTelegram'> = {
            codigo: CODIGO_TELEGRAM_FIXTURE,
            enlace: `https://t.me/${bot}?start=${CODIGO_TELEGRAM_FIXTURE}`,
            bot,
            vence_en: telegram.pendienteHasta,
            empresa_id: empresaId,
        }
        return { status: 201, cuerpo }
    },
    'POST /api/v1/portal/telegram/desvincular': conSesion(() => {
        telegram.pendienteHasta = null
        telegram.vinculadas.clear()
        if (sesion.contacto.telegram_vinculado) {
            sesion.contacto = {
                ...sesion.contacto,
                telegram_vinculado: false,
                canal_preferido: sesion.contacto.canal_preferido === 'telegram' ? 'correo' : sesion.contacto.canal_preferido,
                version: sesion.contacto.version + 1,
            }
        }
        return { status: 200, cuerpo: estadoTelegramFixture() }
    }),
    'PUT /api/v1/portal/contacto': ({ cuerpo }) => {
        if (!sesion.abierta) {
            return SIN_SESION()
        }
        const datos = (cuerpo ?? {}) as Partial<Schema<'PortalContacto'>>
        if (datos.version !== sesion.contacto.version) {
            return problema(409, 'conflicto_version', 'Conflicto de versión', 'Tus datos cambiaron; recarga e intenta de nuevo.')
        }
        if (datos.canal_preferido === 'telegram' && !sesion.contacto.telegram_vinculado) {
            return problema(
                422,
                'telegram_no_vinculado',
                'Regla de negocio',
                'Para recibir avisos por Telegram primero vincula tu cuenta con nuestro bot.',
            )
        }
        sesion.contacto = {
            ...sesion.contacto,
            ...datos,
            version: sesion.contacto.version + 1,
        }
        return { status: 200, cuerpo: sesion.contacto }
    },
}

export const rutasFixture: RutasFixture = conFallas(rutasBase)

export { fijarSoporteFixture } from './soporte'
