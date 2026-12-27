/**
 * Rutas del modo fixtures del panel. Cada respuesta se tipa contra `@argosisp/contracts`
 * para que un cambio de contrato rompa el typecheck aquí y no en pantalla.
 *
 * Usuarios: `admin@argos.test` y `cajero@argos.test`, cualquier contraseña.
 * Para agregar un recurso: crea `fixtures/<recurso>/datos.ts` (tipado con `Schema<'X'>`),
 * sus rutas en `fixtures/<recurso>/rutas.ts` y regístralas abajo. Los datos mutables viven
 * en `bd.ts` (`reiniciarFixtures()` en pruebas).
 */
import type { Problem, Schema, paths } from '@argosisp/contracts'
import type { ManejadorFixture, RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from './bd'
import { loginAdmin, loginCajero } from './auth/sesiones'
import login401 from './auth/login.401.json'
import { rutasBancos } from './bancos/rutas'
import { rutasBitacora } from './bitacora/rutas'
import { rutasCajas } from './cajas/rutas'
import { rutasEfectivo } from './cajas/efectivo'
import { rutasRecibos } from './cajas/recibos'
import { rutasVersion } from './version/rutas'
import { rutasSistema } from './sistema/rutas'
import { rutasCartera } from './cartera/rutas'
import { rutasGestionesCobro } from './cartera/gestiones'
import { rutasCobros } from './cobros/rutas'
import { rutasArchivoExtracto } from './conciliacion/archivo'
import { rutasConciliacion } from './conciliacion/rutas'
import { rutasContaB5b10 } from './contaB5b10/rutas'
import { rutasRetencionesConciliacion } from './conciliacion/retenciones'
import { rutasLealtad } from './lealtad/rutas'
import { rutasCanjesLealtad } from './lealtad/canjes'
import { rutasSorteos } from './sorteos/rutas'
import { rutasCompras } from './compras/rutas'
import { rutasBonificaciones } from './bonificaciones/rutas'
import { rutasAnuncios } from './anuncios/rutas'
import { rutasAdicionales } from './adicionales/rutas'
import { rutasBusquedas } from './busquedas/rutas'
import { rutasClientes } from './clientes/rutas'
import { rutasComprobantes } from './comprobantes/rutas'
import { rutasDocumentos } from './documentos/rutas'
import { rutasEgresos } from './egresos/rutas'
import { empresaDemo, resumenEmpresa } from './empresas/datos'
import { rutasEmpresas } from './empresas/rutas'
import { rutasFiscal } from './fiscal/rutas'
import { rutasCalendario } from './calendario/rutas'
import { rutasTablero } from './tablero/rutas'
import { rutasComparador } from './comparador/rutas'
import { rutasConsejos } from './consejos/rutas'
import { rutasDeclaraciones } from './declaraciones/rutas'
import { rutasEjercicios } from './libro/ejercicios'
import { rutasNotificaciones } from './notificaciones/rutas'
import { rutasWhatsapp } from './notificaciones/whatsapp'
import { rutasFacturacion } from './facturacion/rutas'
import { rutasPagos } from './pagos/rutas'
import { rutasEstadosFinancieros } from './libro/estados'
import { rutasBorradoresLibro } from './libro/borradores'
import { rutasLibro } from './libro/rutas'
import { rutasLibros } from './libros/rutas'
import { rutasBloqueosLibro, rutasCorridasConBloqueo } from './libro/bloqueos'
import { rutasChecksCierre, rutasCorridasFacturacion } from './libro/checks'
import { empresaActivaDe, empresaNoPermitida, problemaTipado, sinSesion, usuariosPorToken } from './comun'
import { CANJES_SIN_VINCULAR, TICKET_SIN_VINCULAR, TICKET_VINCULADO } from './horus/datos'
import { rutasHorus } from './horus/rutas'
import { rutasTvConfig } from './tvConfig/rutas'
import { rutasIris } from './iris/rutas'
import { rutasPlantillasIris } from './iris/plantillasWhatsapp'
import { rutasImplementacionesPlan } from './planes/implementaciones'
import { rutasPlanes } from './planes/rutas'
import { rutasNodosPortal } from './nodosPortal/rutas'
import { rutasRespaldos } from './respaldos/rutas'
import { rutasExportaciones } from './exportaciones/rutas'
import { rutasPortalCorte } from './portalCorte/rutas'
import { rutasOperacionPm } from './operacionPm/rutas'
import { rutasEquiposTr069 } from './equiposTr069/rutas'
import { rutasLimitesSenal } from './limitesSenal/rutas'
import { rutasEquiposCliente } from './equiposCliente/rutas'
import { rutasImportacion } from './importacion/rutas'
import { rutasSmartoltTraer } from './smartoltTraer/rutas'
import { rutasPromocionesVelocidad } from './promociones/rutas'
import { rutasPortalContrasena } from './portalContrasena/rutas'
import { rutasCuentasIngreso } from './cuentasIngreso/rutas'
import { rutasContactos } from './contactos/rutas'
import { rutasTitularesEmpresa } from './titularesEmpresa/rutas'
import { rutasCamposPersonalizados } from './camposPersonalizados/rutas'
import { rutasInventario } from './inventario/rutas'
import { rutasEquipos } from './inventario/equipos'
import { rutasInventarioFaseD } from './inventario/faseD'
import { rutasBorradoresCompra } from './compras/borradores'
import { rutasProcesosFacturacion } from './facturacion/procesos'
import { rutasPlantillas } from './plantillas/rutas'
import { rutasPromesas } from './promesas/rutas'
import { rutasRed } from './red/rutas'
import { rutasRedAcceso } from './redAcceso/rutas'
import { rutasPuntosAcceso } from './puntosAcceso/rutas'
import { rutasQos } from './qos/rutas'
import { rutasSimulador } from './promesas/simulador'
import { rutasCatalogoReportes } from './reportes/catalogo'
import { rutasReportes } from './reportes/rutas'
import { CLAVE_PLAN_MASIVO, agregarPlanMasivoFixture, rutasEstrategias } from './routers/estrategias'
import { rutasConexionRouters } from './routers/conexion'
import { rutasPools } from './routers/pools'
import { rutasRouters } from './routers/rutas'
import { rutasEliminacion } from './eliminacion'
import { rutasAsignaciones } from './servicios/asignaciones'
import { rutasPlanesTemporales } from './servicios/planesTemporales'
import { rutasCodigoCorte } from './servicios/codigoCorte'
import { rutasFacturasPeriodo } from './servicios/facturasPeriodo'
import { rutasIptv } from './servicios/iptv'
import { rutasServicios } from './servicios/rutas'
import { rutasSesiones } from './sesiones/rutas'
import { rutasUsuarios } from './usuarios/rutas'
import { rutasZonas } from './zonas/rutas'
import { rutasDirectorio } from './directorio/rutas'

export { reiniciarFixtures } from './bd'

type RespuestaLogin = paths['/api/v1/auth/login']['post']['responses'][200]['content']['application/json']

const logins: Record<string, RespuestaLogin> = {
    'admin@argos.test': loginAdmin,
    'cajero@argos.test': loginCajero,
}

const credencialesInvalidas: Problem = login401

function emailDe(cuerpo: unknown): string {
    if (typeof cuerpo === 'object' && cuerpo !== null && 'email' in cuerpo && typeof cuerpo.email === 'string') {
        return cuerpo.email.trim().toLowerCase()
    }
    return ''
}

function passwordDe(cuerpo: unknown): string {
    return typeof cuerpo === 'object' && cuerpo !== null && 'password' in cuerpo && typeof cuerpo.password === 'string' ? cuerpo.password : ''
}

/**
 * Contraseña que los fixtures rechazan (cualquier otra entra). Tras `LIMITE_FALLIDOS` fallos
 * seguidos con la misma cuenta responde 429 con `Retry-After`, como `limite_login.ts` de A1.
 */
export const PASSWORD_INCORRECTA_FIXTURE = 'incorrecta'
const LIMITE_FALLIDOS = 5
const VENTANA_LIMITE_S = 900

const DEMASIADOS_INTENTOS: Problem = {
    type: 'urn:argosisp:problema:demasiados_intentos',
    title: 'Demasiados intentos de inicio de sesión',
    status: 429,
    detail: `Demasiados intentos fallidos con esta cuenta; intenta de nuevo en ${VENTANA_LIMITE_S} s`,
}

/** Credenciales del login de los fixtures: la respuesta, o el 401/429 que daría la API. */
function revisarCredenciales(cuerpo: unknown): { ok: true, respuesta: RespuestaLogin } | { ok: false, falla: RespuestaFixture } {
    const email = emailDe(cuerpo)
    const fallidos = bd.loginFallidos[email] ?? 0
    if (fallidos >= LIMITE_FALLIDOS) {
        return { ok: false, falla: { status: 429, cuerpo: DEMASIADOS_INTENTOS, headers: { 'Retry-After': String(VENTANA_LIMITE_S) } } }
    }
    const respuesta = logins[email]
    if (!respuesta || passwordDe(cuerpo) === PASSWORD_INCORRECTA_FIXTURE) {
        bd.loginFallidos[email] = fallidos + 1
        return { ok: false, falla: { status: 401, cuerpo: credencialesInvalidas } }
    }
    bd.loginFallidos[email] = 0
    return { ok: true, respuesta }
}

/**
 * Solo en el navegador en modo fixtures (no en Vitest): la cookie simulada sobrevive a recargar la
 * página, como la de verdad. Es una simulación de desarrollo; con la API real el token vive en la
 * cookie `HttpOnly` y el panel no lo ve.
 */
const CLAVE_COOKIE_SIMULADA = 'argos_fixtures_cookie_sesion'
const persistir = typeof window !== 'undefined' && !import.meta.test
let restaurada = false

function guardarCookieSimulada(): void {
    if (!persistir) {
        return
    }
    try {
        globalThis.sessionStorage?.setItem(CLAVE_COOKIE_SIMULADA, JSON.stringify(bd.sesion))
    }
    catch {
        // Sin sessionStorage: la sesión simulada dura hasta recargar.
    }
}

function restaurarCookieSimulada(): void {
    if (restaurada || !persistir) {
        return
    }
    restaurada = true
    try {
        const valor: unknown = JSON.parse(globalThis.sessionStorage?.getItem(CLAVE_COOKIE_SIMULADA) ?? 'null')
        if (typeof valor === 'object' && valor !== null && 'token' in valor && 'csrf' in valor
            && (typeof valor.token === 'string' || valor.token === null) && (typeof valor.csrf === 'string' || valor.csrf === null)) {
            const expiraEn = 'expiraEn' in valor && typeof valor.expiraEn === 'string' ? valor.expiraEn : null
            const expiraMaxEn = 'expiraMaxEn' in valor && typeof valor.expiraMaxEn === 'string' ? valor.expiraMaxEn : null
            bd.sesion = { token: valor.token, csrf: valor.csrf, expiraEn, expiraMaxEn }
        }
    }
    catch {
        // Valor dañado: sin sesión.
    }
}

/** La cookie `argos_sesion` simulada que manda el navegador (`credentials: 'include'`). */
export function cookieSesionFixture(): string | null {
    restaurarCookieSimulada()
    return bd.sesion.token
}

/**
 * Para pruebas: deja una sesión del panel (como si la API hubiera puesto la cookie) con el token
 * de un usuario de los fixtures (`fixture-admin`, `fixture-cajero`), o la quita con `null`. No
 * comprueba CSRF; el flujo con `POST /auth/sesion` sí lo comprueba.
 */
export function sesionFixture(token: string | null): void {
    bd.sesion = { token, csrf: null, expiraEn: null, expiraMaxEn: null }
}

/** Como `PANEL_SESION_INACTIVIDAD_H` y `PANEL_SESION_MAXIMA_H` de la API (12 h y 72 h). */
const SESION_INACTIVIDAD_MS = 12 * 3_600_000
const SESION_MAXIMA_MS = 72 * 3_600_000

/**
 * Para pruebas: mueve los vencimientos de la sesión simulada. `expiraMaxEn` en el pasado hace
 * que la siguiente petición con la cookie responda 401 `sesion_expirada`, como la API.
 */
export function vencimientosSesionFixture(expiraEn: string | null, expiraMaxEn: string | null): void {
    bd.sesion = { ...bd.sesion, expiraEn, expiraMaxEn }
    guardarCookieSimulada()
}

/**
 * Clave de `localStorage` para Playwright: si existe, la siguiente petición con la cookie vence la
 * sesión (401 `sesion_expirada`) y la clave se borra. Así se prueba sin recargar la página. Con un
 * método como valor (`POST`), solo la vence la siguiente petición de ese método (las lecturas de
 * fondo, como el contador de comprobantes, no la consumen).
 */
export const CLAVE_VENCER_SESION = 'argos_fixtures_vencer_sesion'

/**
 * Clave de `localStorage` para Playwright: minutos hasta el tope absoluto de la sesión. La
 * siguiente petición con la cookie lo aplica a `bd.sesion` (y lo guarda en la cookie simulada) y
 * la clave se borra. Escribir la cookie simulada a mano antes de recargar no es fiable: una
 * petición en vuelo de la página vieja (los fixtures responden 150 ms después) la vuelve a
 * escribir con el tope anterior.
 */
export const CLAVE_TOPE_SESION = 'argos_fixtures_tope_sesion'

function topePedido(): number | null {
    try {
        const almacen = globalThis.localStorage
        const valor = almacen?.getItem(CLAVE_TOPE_SESION) ?? null
        if (!almacen || valor === null) {
            return null
        }
        almacen.removeItem(CLAVE_TOPE_SESION)
        const minutos = Number(valor)
        return Number.isFinite(minutos) && minutos > 0 ? minutos : null
    }
    catch {
        return null
    }
}

function vencimientoPedido(metodo: string): boolean {
    try {
        const almacen = globalThis.localStorage
        const valor = almacen?.getItem(CLAVE_VENCER_SESION) ?? null
        if (!almacen || valor === null || (valor !== '1' && valor.toUpperCase() !== metodo)) {
            return false
        }
        almacen.removeItem(CLAVE_VENCER_SESION)
        return true
    }
    catch {
        return false
    }
}

const PROBLEMA_SESION_EXPIRADA: Problem = {
    type: 'urn:argosisp:problema:sesion_expirada',
    title: 'Sesión expirada',
    status: 401,
    detail: 'La sesión del panel venció. Vuelve a iniciar sesión.',
}

/**
 * Como el guard `panel` de A1 (`contratos/sesion-panel.md` §4): con la cookie vencida responde 401
 * `sesion_expirada` y la borra; si sigue vigente, la renueva hasta `min(ahora + 12 h, tope)`.
 */
function revisarVencimiento(solicitud: SolicitudFixture): RespuestaFixture | null {
    if (!solicitud.porCookie) {
        return null
    }
    // Una petición que salió con la cookie antes de que otra la venciera trae el token vencido.
    if (solicitud.token && bd.sesionesVencidas.includes(solicitud.token) && solicitud.token !== bd.sesion.token) {
        return { status: 401, cuerpo: PROBLEMA_SESION_EXPIRADA }
    }
    if (bd.sesion.expiraEn === null) {
        return null
    }
    if (vencimientoPedido(solicitud.metodo)) {
        bd.sesion.expiraEn = new Date(0).toISOString()
    }
    const minutosTope = topePedido()
    if (minutosTope !== null) {
        bd.sesion.expiraMaxEn = new Date(Date.now() + minutosTope * 60_000).toISOString()
    }
    const ahora = Date.now()
    const tope = bd.sesion.expiraMaxEn ? new Date(bd.sesion.expiraMaxEn).getTime() : Number.POSITIVE_INFINITY
    if (Math.min(new Date(bd.sesion.expiraEn).getTime(), tope) <= ahora) {
        if (bd.sesion.token) {
            bd.sesionesVencidas.push(bd.sesion.token)
        }
        bd.sesion = { token: null, csrf: null, expiraEn: null, expiraMaxEn: null }
        guardarCookieSimulada()
        return { status: 401, cuerpo: PROBLEMA_SESION_EXPIRADA }
    }
    bd.sesion.expiraEn = new Date(Math.min(ahora + SESION_INACTIVIDAD_MS, tope)).toISOString()
    guardarCookieSimulada()
    return null
}

/** Pone la cookie simulada (token + `csrf` + vencimientos) y devuelve la `SesionPanel`, como la API. */
function abrirSesion(respuesta: RespuestaLogin): Schema<'SesionPanel'> {
    const csrf = `csrf-${respuesta.token}-${Date.now().toString(36)}`
    const ahora = Date.now()
    const expiraEn = new Date(ahora + SESION_INACTIVIDAD_MS).toISOString()
    const expiraMaxEn = new Date(ahora + SESION_MAXIMA_MS).toISOString()
    bd.sesion = { token: respuesta.token, csrf, expiraEn, expiraMaxEn }
    guardarCookieSimulada()
    return {
        usuario: { ...respuesta.usuario, empresas: empresasDeMe(respuesta.usuario), csrf, expira_en: expiraEn, expira_max_en: expiraMaxEn },
        csrf,
        expira_en: expiraEn,
        expira_max_en: expiraMaxEn,
    }
}

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Como `sesion_panel.ts` (A1): con la cookie, POST/PUT/DELETE llevan el `X-CSRF-Token` de la sesión. */
function csrfInvalido(solicitud: SolicitudFixture, clave: string): boolean {
    return solicitud.porCookie
        && clave !== 'POST /api/v1/auth/sesion'
        && !clave.startsWith('POST /api/v1/auth/sso/')
        && !METODOS_SEGUROS.has(solicitud.metodo)
        && bd.sesion.csrf !== null
        && solicitud.headers.get('X-CSRF-Token') !== bd.sesion.csrf
}

const PROBLEMA_CSRF: Problem = {
    type: 'urn:argosisp:problema:csrf_invalido',
    title: 'CSRF inválido',
    status: 403,
    detail: 'Falta o no coincide la cabecera X-CSRF-Token de la sesión del panel.',
}

/**
 * Clave de `localStorage` para Playwright: con cualquier valor, la instalación tiene además la
 * empresa demo (`empresaDemo`, PR #493 de A6) y `GET /me` la trae a quien tiene alcance global,
 * como la API (las empresas activas de su alcance).
 */
export const CLAVE_EMPRESA_DEMO = 'argos_fixtures_empresa_demo'

/** Para pruebas: agrega la empresa demo a la instalación (una sola vez; `reiniciarFixtures` la quita). */
export function agregarEmpresaDemoFixture(): void {
    if (!bd.empresas.some(e => e.id === empresaDemo.id)) {
        bd.empresas.push(structuredClone(empresaDemo))
    }
}

function empresaDemoGuardada(): void {
    try {
        if (globalThis.localStorage?.getItem(CLAVE_EMPRESA_DEMO)) {
            agregarEmpresaDemoFixture()
        }
        if (globalThis.localStorage?.getItem(CLAVE_PLAN_MASIVO)) {
            agregarPlanMasivoFixture()
        }
    }
    catch {
        // Sin localStorage: solo las empresas y los servicios de siempre.
    }
}

/** `EmpresaResumen` de `GET /me`: con alcance global, también la empresa demo activa si la hay. */
function empresasDeMe(usuario: Schema<'Me'>): Schema<'EmpresaResumen'>[] {
    if (!usuario.alcance_global) {
        return usuario.empresas
    }
    const demos = bd.empresas.filter(e => e.es_demo && e.activa && !usuario.empresas.some(propia => propia.id === e.id))
    return [...usuario.empresas, ...demos.map(resumenEmpresa)]
}

/** Clave de `localStorage` con fallas simuladas para Playwright: `{"GET /api/v1/pagos": 501}`. */
export const CLAVE_FALLAS = 'argos_fixtures_fallas'

/**
 * Hace que una ruta responda `status` con el mismo Problem que la API real (`NoImplementado`
 * para 501). Sirve para probar que la pantalla muestra el error y no datos inventados.
 */
export { CLAVE_CADENA_ROTA, DEMORA_WORKER_MS } from './fel/rutas'

/**
 * Para pruebas: rompe la cadena de hash del libro de una empresa (`GET /libro/integridad` la
 * reporta y el cierre del mes responde 409 `integridad_rota`), o la repara con `null`.
 */
export function romperCadenaFixture(empresaId: number, ruptura: Schema<'IntegridadLibro'>['ruptura']): void {
    if (ruptura) {
        bd.fel.rupturas[empresaId] = ruptura
    }
    else {
        bd.fel.rupturas = Object.fromEntries(Object.entries(bd.fel.rupturas).filter(([id]) => Number(id) !== empresaId))
    }
}

export function simularFalla(ruta: string, status = 501): void {
    bd.fallas[ruta] = status
}

function fallasGuardadas(): Record<string, number> {
    try {
        const texto = globalThis.localStorage?.getItem(CLAVE_FALLAS)
        const valor: unknown = texto ? JSON.parse(texto) : null
        if (typeof valor !== 'object' || valor === null) {
            return {}
        }
        return Object.fromEntries(Object.entries(valor).filter((par): par is [string, number] => typeof par[1] === 'number'))
    }
    catch {
        return {}
    }
}

/**
 * Clave de `localStorage` con un problema RFC 9457 completo por ruta, para Playwright:
 * `{"POST /api/v1/pagos": {"type": "urn:argosisp:problema:caja_no_abierta", "status": 409, …}}`.
 * Sirve para ver cómo explica la pantalla cada código (el 409 del cobro, por ejemplo).
 */
export const CLAVE_PROBLEMAS = 'argos_fixtures_problemas'

function problemasGuardados(): Record<string, Problem> {
    try {
        const texto = globalThis.localStorage?.getItem(CLAVE_PROBLEMAS)
        const valor: unknown = texto ? JSON.parse(texto) : null
        if (typeof valor !== 'object' || valor === null) {
            return {}
        }
        return Object.fromEntries(Object.entries(valor).filter((par): par is [string, Problem] => {
            const problema: unknown = par[1]
            return typeof problema === 'object' && problema !== null
                && typeof (problema as Problem).status === 'number' && typeof (problema as Problem).title === 'string'
        }))
    }
    catch {
        return {}
    }
}

function respuestaFalla(ruta: string, status: number): RespuestaFixture {
    // Como la API: el 501 ya no nombra la ruta; la falla simulada sí (solo se ve en pruebas).
    const cuerpo: Problem = status === 501
        ? { type: 'urn:argosisp:problema:no_implementado', title: 'Operación no disponible', status, detail: 'Esta operación no está disponible en este servidor. Si la necesitas, avisa al administrador del sistema' }
        : { type: 'urn:argosisp:problema:error_interno', title: 'Error interno', status, detail: `Falla simulada en ${ruta}` }
    return { status, cuerpo }
}

function conFallasSimuladas(rutas: RutasFixture): RutasFixture {
    return Object.fromEntries(Object.entries(rutas).map(([clave, manejador]): [string, ManejadorFixture] => [
        clave,
        (solicitud) => {
            const status = bd.fallas[clave] ?? fallasGuardadas()[clave]
            if (status) {
                return respuestaFalla(clave, status)
            }
            const problema = problemasGuardados()[clave]
            if (problema) {
                return { status: problema.status, cuerpo: problema }
            }
            const demora = demoraGuardada(clave)
            if (demora) {
                return new Promise<RespuestaFixture>((resolve) => {
                    setTimeout(() => resolve(seguirFixture(clave, manejador, solicitud)), demora)
                })
            }
            return seguirFixture(clave, manejador, solicitud)
        },
    ]))
}

/** El resto de `conFallasSimuladas`: sesión vencida, CSRF y empresa antes del manejador. */
function seguirFixture(clave: string, manejador: ManejadorFixture, solicitud: SolicitudFixture): RespuestaFixture | Promise<RespuestaFixture> {
    empresaDemoGuardada()
    const vencida = clave === 'POST /api/v1/auth/sesion' || clave.startsWith('POST /api/v1/auth/sso/') ? null : revisarVencimiento(solicitud)
    if (vencida) {
        return vencida
    }
    if (csrfInvalido(solicitud, clave)) {
        return { status: 403, cuerpo: PROBLEMA_CSRF }
    }
    return empresaNoPermitida(solicitud) ?? manejador(solicitud)
}

/**
 * Clave de `localStorage` con una demora extra por ruta, para Playwright: `{"POST /api/v1/pagos": 1500}`
 * (un cobro lento: el doble clic y Enter no deben registrarlo dos veces).
 */
export const CLAVE_DEMORAS = 'argos_fixtures_demoras'

function demoraGuardada(clave: string): number {
    try {
        const texto = globalThis.localStorage?.getItem(CLAVE_DEMORAS)
        const valor: unknown = texto ? JSON.parse(texto) : null
        const demora: unknown = typeof valor === 'object' && valor !== null ? (valor as Record<string, unknown>)[clave] : null
        return typeof demora === 'number' && demora > 0 ? demora : 0
    }
    catch {
        return 0
    }
}

export const rutasFixture: RutasFixture = conFallasSimuladas({
    'POST /api/v1/auth/login': ({ cuerpo }) => {
        const revision = revisarCredenciales(cuerpo)
        return revision.ok ? { status: 200, cuerpo: revision.respuesta } : revision.falla
    },

    /**
     * Como `POST /auth/sesion` (A1, `contratos/sesion-panel.md`): mismas credenciales que el login,
     * pero el token va a la cookie `argos_sesion` (aquí, `bd.sesion`) y el cuerpo trae el `csrf`.
     */
    'POST /api/v1/auth/sesion': ({ cuerpo }) => {
        const revision = revisarCredenciales(cuerpo)
        if (!revision.ok) {
            return revision.falla
        }
        return { status: 200, cuerpo: abrirSesion(revision.respuesta) }
    },

    /**
     * Autologin desde Horus (A1, `contratos/horus.md` §1.5): un ticket de un solo uso. Con
     * vinculación abre la sesión como `POST /auth/sesion`; sin ella pide el login normal.
     */
    'POST /api/v1/auth/sso/canjear': ({ cuerpo }) => {
        const ticket = typeof cuerpo === 'object' && cuerpo !== null && 'ticket' in cuerpo && typeof cuerpo.ticket === 'string' ? cuerpo.ticket : ''
        const sinVincular = CANJES_SIN_VINCULAR[ticket]
        if (bd.horus.usados.includes(ticket) || (ticket !== TICKET_VINCULADO && !sinVincular)) {
            return problemaTipado(410, 'ticket_invalido', 'Ticket inválido', 'El ticket de autologin venció, ya se usó o el conector ya no está conectado')
        }
        bd.horus.usados.push(ticket)
        if (ticket === TICKET_VINCULADO && loginAdmin.usuario.id === bd.horus.vinculaciones.find(v => v.revocada_en === null)?.usuario_id) {
            const canje: Schema<'CanjeSso'> = { resultado: 'sesion', ruta: '/servicios/1', conector: 'horus', sesion: abrirSesion(loginAdmin), vinculacion: null }
            return { status: 200, cuerpo: canje }
        }
        // El ticket vinculado de otro usuario pide vincular como el de Horus sin vinculación.
        const datos = sinVincular ?? CANJES_SIN_VINCULAR[TICKET_SIN_VINCULAR]
        if (!datos) {
            return problemaTipado(410, 'ticket_invalido', 'Ticket inválido', 'El ticket de autologin venció, ya se usó o el conector ya no está conectado')
        }
        const canje: Schema<'CanjeSso'> = {
            resultado: 'vinculacion_requerida',
            ruta: '/clientes/1',
            conector: datos.conector,
            sesion: null,
            vinculacion: {
                token: datos.token,
                expira_en: new Date(Date.now() + 10 * 60_000).toISOString(),
                instalacion: datos.instalacion,
                usuario_externo: { ...datos.usuario_externo },
            },
        }
        return { status: 200, cuerpo: canje }
    },

    /** Login normal con el token de vinculación (10 min, un uso): guarda la vinculación. */
    'POST /api/v1/auth/sso/vincular': ({ cuerpo }) => {
        const token = typeof cuerpo === 'object' && cuerpo !== null && 'token_vinculacion' in cuerpo && typeof cuerpo.token_vinculacion === 'string' ? cuerpo.token_vinculacion : ''
        const datos = Object.values(CANJES_SIN_VINCULAR).find(c => c.token === token)
        if (!datos || bd.horus.usados.includes(token)) {
            return problemaTipado(410, 'vinculacion_invalida', 'Vinculación inválida', 'El token de vinculación venció o ya se usó')
        }
        const revision = revisarCredenciales(cuerpo)
        if (!revision.ok) {
            return revision.falla
        }
        bd.horus.usados.push(token)
        bd.horus.vinculaciones.push({
            id: siguienteId(bd.horus.vinculaciones),
            conector: datos.conector,
            id_externo: datos.usuario_externo.id_externo,
            usuario_id: revision.respuesta.usuario.id,
            correo_externo: datos.usuario_externo.correo,
            nombre_externo: datos.usuario_externo.nombre,
            revocada_en: null,
            created_at: new Date().toISOString(),
        })
        const canje: Schema<'CanjeSso'> = { resultado: 'sesion', ruta: '/clientes/1', conector: datos.conector, sesion: abrirSesion(revision.respuesta), vinculacion: null }
        return { status: 200, cuerpo: canje }
    },

    /** Como `POST /auth/logout`: revoca el token, borra la cookie y responde 204; sin sesión, 401. */
    'POST /api/v1/auth/logout': ({ token, porCookie }) => {
        if (!token || !usuariosPorToken[token]) {
            return sinSesion()
        }
        bd.sesionesCerradas.push(token)
        if (porCookie) {
            bd.sesion = { token: null, csrf: null, expiraEn: null, expiraMaxEn: null }
            guardarCookieSimulada()
        }
        return { status: 204, cuerpo: undefined }
    },

    /** Con la cookie, `Me` trae el `csrf` (así el panel lo recupera tras recargar). */
    'GET /api/v1/me': (solicitud) => {
        const { token, porCookie } = solicitud
        const usuario = token ? usuariosPorToken[token] : undefined
        if (!usuario) {
            return sinSesion()
        }
        // Multiempresa: la empresa activa de esta petición (`X-Empresa-Id` o la única del usuario).
        const empresaActiva = { empresa_activa_id: empresaActivaDe(solicitud), empresas: empresasDeMe(usuario) }
        if (!porCookie) {
            return { status: 200, cuerpo: { ...usuario, ...empresaActiva } }
        }
        // Con la cookie: `csrf` y los vencimientos (ya renovados por esta misma petición).
        const me: Schema<'Me'> = {
            ...usuario,
            ...empresaActiva,
            expira_en: bd.sesion.expiraEn,
            expira_max_en: bd.sesion.expiraMaxEn,
        }
        if (bd.sesion.csrf) {
            me.csrf = bd.sesion.csrf
        }
        return { status: 200, cuerpo: me }
    },

    // Inventario fase D: antes que `GET /compras/:id` (los borradores) y que las rutas de siempre del inventario.
    ...rutasInventarioFaseD,
    ...rutasBorradoresCompra,
    // Antes que `POST /facturas/:id/…` y que los reportes genéricos (`GET /reportes/:reporte`).
    ...rutasBonificaciones,
    // Fase 4 primero: `GET /cobros/por-liquidar` antes que el recibo `GET /cobros/:id`, y
    // `GET /reportes/conciliacion-bancaria` antes que los reportes genéricos.
    ...rutasCobros,
    ...rutasConciliacion,
    ...rutasRetencionesConciliacion,
    ...rutasArchivoExtracto,
    ...rutasCartera,
    ...rutasGestionesCobro,
    // Antes que los reportes genéricos (GET /reportes/:reporte).
    ...rutasLealtad,
    ...rutasSorteos,
    // Antes que las compras: `GET /libros/compras` es de los libros legales.
    ...rutasLibros,
    ...rutasCompras,
    ...rutasAnuncios,
    ...rutasVersion,
    ...rutasSistema,
    // Antes que servicios y planes: `/servicios/:id/adicionales` y `/planes/:id/adicionales`.
    ...rutasAdicionales,
    ...rutasEmpresas,
    ...rutasFiscal,
    ...rutasTablero,
    ...rutasComparador,
    ...rutasConsejos,
    ...rutasCalendario,
    ...rutasDeclaraciones,
    ...rutasEjercicios,
    ...rutasNotificaciones,
    ...rutasWhatsapp,
    ...rutasZonas,
    ...rutasDirectorio,
    ...rutasPortalContrasena,
    ...rutasCuentasIngreso,
    ...rutasContactos,
    ...rutasTitularesEmpresa,
    ...rutasBusquedas,
    ...rutasClientes,
    // Antes que servicios: `GET /servicios/ip-publica-pendiente/resumen`.
    ...rutasPuntosAcceso,
    ...rutasServicios,
    ...rutasIptv,
    ...rutasAsignaciones,
    ...rutasRouters,
    ...rutasEstrategias,
    ...rutasPools,
    ...rutasConexionRouters,
    ...rutasEliminacion,
    ...rutasRed,
    ...rutasRedAcceso,
    ...rutasQos,
    ...rutasPlanes,
    ...rutasPlantillas,
    ...rutasBitacora,
    ...rutasSesiones,
    // Antes que `GET /facturas/:id`.
    ...rutasCorridasFacturacion,
    ...rutasFacturacion,
    // Pagos (#449) y comprobante adjunto (#460): reemplazan la lista, el detalle y el cobro de arriba.
    ...rutasPagos,
    // Antes que las rutas genéricas del libro y que `POST /facturas/:id/…`.
    ...rutasBloqueosLibro,
    ...rutasChecksCierre,
    ...rutasCorridasConBloqueo,
    ...rutasLibro,
    ...rutasBorradoresLibro,
    ...rutasEstadosFinancieros,
    ...rutasCajas,
    ...rutasEfectivo,
    ...rutasRecibos,
    ...rutasComprobantes,
    ...rutasSimulador,
    ...rutasPromesas,
    ...rutasUsuarios,
    ...rutasPlanesTemporales,
    ...rutasCodigoCorte,
    ...rutasFacturasPeriodo,
    ...rutasImplementacionesPlan,
    ...rutasNodosPortal,
    ...rutasRespaldos,
    ...rutasExportaciones,
    ...rutasPortalCorte,
    ...rutasCamposPersonalizados,
    ...rutasInventario,
    // Equipos del cliente (A48) y cuadrilla (A47): después, para que el detalle de la unidad sea el completo.
    ...rutasEquipos,
    ...rutasProcesosFacturacion,
    ...rutasCanjesLealtad,
    ...rutasBancos,
    ...rutasDocumentos,
    ...rutasCatalogoReportes,
    ...rutasReportes,
    ...rutasEgresos,
    ...rutasHorus,
    ...rutasTvConfig,
    ...rutasIris,
    ...rutasPlantillasIris,
    ...rutasSmartoltTraer,
    ...rutasOperacionPm,
    ...rutasEquiposTr069,
    ...rutasLimitesSenal,
    ...rutasEquiposCliente,
    ...rutasImportacion,
    ...rutasPromocionesVelocidad,
    // Al final: la cartera a una fecha envuelve a la de `rutasReportes` (agrega `sin_factura` y `fuente`).
    ...rutasContaB5b10,
})
