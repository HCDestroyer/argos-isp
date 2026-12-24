import db from '@adonisjs/lucid/services/db'
import { randomBytes } from 'node:crypto'
import AsignarEmpresasUsuario from '#core/actions/asignar_empresas_usuario'
import { verUsuario } from '#core/consultas/acl'
import { usuarioIris } from '#core/integraciones_iris'
import MarcarCargaDemo from '#operacion/actions/marcar_carga_demo'
import { ctxSistema } from '#operacion/demo/contexto'
import type { IntegracionReal } from '#operacion/demo/integraciones_reales'

/**
 * `demo:operacion --empresa-demo` (decisión del PM vía Iris, 23 dic 2026): la demo vive como 1 o 2
 * **empresas de prueba dentro de una instalación real** (Argos e Iris de producción), sin tocar nada
 * de las empresas existentes. Detalle en `app/operacion/README.md`, «Empresa demo».
 *
 * - Empresas nuevas con `es_demo` (`empresas.crear` por consola): nada de ellas sale a personas ni a
 *   equipos reales (`#shared/empresa_demo`).
 * - Corrida aislada con la etiqueta fija `demo` (sufijo «· Demo» en los catálogos, ids externos
 *   `demo_demo`, redes en rangos libres): misma semilla, mismo mundo; volver a correrla no duplica.
 * - Al terminar: la empresa entra al alcance del conector de Iris que ya existe (automático,
 *   `incluirEnAlcanceIris`) y se marca el fin de la carga (`empresas.marcar_carga_demo`): los
 *   webhooks a Iris y Horus descartan la historia y dejan pasar lo nuevo.
 */

/** Etiqueta de la corrida aislada de la empresa demo (ids externos `demo_demo`). */
export const ETIQUETA_EMPRESA_DEMO = 'demo'
/** Lo que se ve en los nombres de catálogo: «Conecta Altiplano · Demo». */
export const NOMBRE_EMPRESA_DEMO = 'Demo'

/** Contraseña al azar para los usuarios de la demo (cajeros, tesorería): no se imprime ni se guarda. */
export function contrasenaAlAzar(): string {
    return randomBytes(24).toString('base64url')
}

/** Secreto al azar para routers inventados (API y RADIUS): nunca el de un repositorio público. */
export function secretoAlAzar(): string {
    return randomBytes(18).toString('base64url')
}

/** Empresas demo ya creadas por una corrida anterior (por NIT), con su marca de carga. */
export async function empresasDemoExistentes(
    nits: string[],
): Promise<Array<{ id: number; nit: string; es_demo: boolean; demo_cargada_en: Date | null }>> {
    if (nits.length === 0) return []
    const filas = (await db
        .from('core.empresas')
        .whereIn('nit', nits)
        .orderBy('id')
        .select('id', 'nit', 'es_demo', 'demo_cargada_en')) as Array<{
        id: number
        nit: string
        es_demo: boolean
        demo_cargada_en: Date | null
    }>
    return filas.map((f) => ({ ...f, id: Number(f.id) }))
}

/**
 * Lo que detiene la empresa demo: FEL con un certificador real, Nodo, ACS o SmartOLT **configurados
 * para esas empresas** (como son nuevas, solo pasa si alguien los configuró después). Iris, Horus,
 * correo, Telegram, una instancia de SmartOLT compartida o los routers de la instalación no detienen:
 * en producción están encendidos a propósito y las guardas de `#shared/empresa_demo` impiden que
 * algo de la demo salga por ellos. Solo lee.
 */
export async function revisarIntegracionesEmpresaDemo(empresaIds: number[]): Promise<IntegracionReal[]> {
    if (empresaIds.length === 0) return []
    const hallazgos: IntegracionReal[] = []
    const fel = (await db
        .from('fiscal.fel_configuracion')
        .whereIn('empresa_id', empresaIds)
        .whereNotNull('proveedor')
        .whereNot('proveedor', 'falso')
        .select('empresa_id', 'proveedor', 'ambiente')) as Array<{
        empresa_id: number
        proveedor: string
        ambiente: string
    }>
    for (const f of fel) {
        hallazgos.push({
            tipo: 'fel',
            empresa_id: Number(f.empresa_id),
            titulo: `FEL con ${f.proveedor} (${f.ambiente}) en la empresa demo ${f.empresa_id}`,
            riesgo: 'la empresa demo factura solo con el certificador de laboratorio (falso).',
        })
    }
    const nodos = (await db
        .from('integraciones.nodo_conectores')
        .whereIn('empresa_id', empresaIds)
        .where('activo', true)
        .whereNotNull('url_base')
        .select('empresa_id')) as Array<{ empresa_id: number }>
    for (const n of nodos) {
        hallazgos.push({
            tipo: 'nodo',
            empresa_id: Number(n.empresa_id),
            titulo: `Conexión con Nodo (IPTV) encendida en la empresa demo ${n.empresa_id}`,
            riesgo: 'Nodo es real; la empresa demo no debe tener conector propio.',
        })
    }
    const acs = (await db
        .from('integraciones.acs_config')
        .whereIn('empresa_id', empresaIds)
        .where('activo', true)
        .whereNotNull('url')
        .select('empresa_id')) as Array<{ empresa_id: number }>
    for (const a of acs) {
        hallazgos.push({
            tipo: 'acs',
            empresa_id: Number(a.empresa_id),
            titulo: `ACS (GenieACS) encendido en la empresa demo ${a.empresa_id}`,
            riesgo: 'el ACS es real; la empresa demo no debe tener uno propio.',
        })
    }
    const smartolt = (await db
        .from('integraciones.smartolt_instancias')
        .whereIn('empresa_id', empresaIds)
        .where('activo', true)
        .select('id', 'nombre', 'empresa_id')) as Array<{ id: number; nombre: string; empresa_id: number }>
    for (const s of smartolt) {
        hallazgos.push({
            tipo: 'smartolt',
            empresa_id: Number(s.empresa_id),
            titulo: `SmartOLT «${s.nombre}» de la empresa demo ${s.empresa_id}`,
            riesgo: 'las OLT son reales; la empresa demo no debe tener instancia propia.',
        })
    }
    return hallazgos
}

export interface AlcanceIrisDemo {
    /** usuario técnico de Iris; null si la instalación no tiene conector de Iris */
    usuario_id: number | null
    /**
     * `global`: el conector ya ve todas las empresas (la demo entró sola); `agregada`: se sumó a su
     * lista (`usuarios.asignar_empresas`); `ya_estaba`; `sin_conector`: no hay usuario técnico activo
     */
    resultado: 'global' | 'agregada' | 'ya_estaba' | 'sin_conector'
}

/**
 * La empresa demo entra al alcance del conector de Iris **que ya existe** (sin conector ni token
 * nuevos): por la acción que maneja ese alcance, `usuarios.asignar_empresas`, con el actor sistema.
 * Automático (no hay opción): una empresa demo que Iris no ve no sirve para la demo de Iris.
 */
export async function incluirEnAlcanceIris(empresaIds: number[]): Promise<AlcanceIrisDemo> {
    const usuarioId = await usuarioIris()
    if (usuarioId === null) return { usuario_id: null, resultado: 'sin_conector' }
    const usuario = await verUsuario(usuarioId)
    if (!usuario.activo) return { usuario_id: usuarioId, resultado: 'sin_conector' }
    if (usuario.alcance_global) return { usuario_id: usuarioId, resultado: 'global' }
    const faltan = empresaIds.filter((id) => !usuario.empresas.includes(id))
    if (faltan.length === 0) return { usuario_id: usuarioId, resultado: 'ya_estaba' }
    await new AsignarEmpresasUsuario().execute(
        {
            id: usuarioId,
            version: usuario.version,
            alcance_global: false,
            empresas: [...usuario.empresas, ...faltan],
        },
        ctxSistema(),
    )
    return { usuario_id: usuarioId, resultado: 'agregada' }
}

/** Fin de la carga de cada empresa demo (`demo_cargada_en`): lo que pase después sí sale a Iris. */
export async function marcarCargaTerminada(empresaIds: number[]): Promise<Record<number, string | null>> {
    const marcas: Record<number, string | null> = {}
    for (const id of empresaIds) {
        const r = await new MarcarCargaDemo().execute({ empresa_id: id, estado: 'terminada' }, ctxSistema(id))
        marcas[id] = r.demo_cargada_en
    }
    return marcas
}
