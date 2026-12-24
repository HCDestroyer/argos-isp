import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import IniciarSesion from '#network/sesiones/actions/iniciar_sesion'
import ProgramarNotificacion from '#notify/actions/programar_notificacion'
import EnviarNotificacion from '#notify/actions/enviar_notificacion'
import { calcularChecks } from '#ledger/checks'
import { contextoSistema } from '#shared/contexto'
import { sqlEmpresaDemo } from '#shared/empresa_demo'
import { generarMundo, type AislamientoDemo, type MundoDemo } from '#operacion/demo/plan'
import { ahoraReal, fijarDia, hoyReal, restaurarReloj } from '#operacion/demo/reloj'
import { EstadoDemo, ctxSistema, enParalelo, type Progreso } from '#operacion/demo/contexto'
import {
    empresasDelMundo,
    faseEmpresas,
    faseInventario,
    fasePlanes,
    faseRed,
    faseTesoreria,
} from '#operacion/demo/preparacion'
import {
    ETIQUETA_EMPRESA_DEMO,
    NOMBRE_EMPRESA_DEMO,
    empresasDemoExistentes,
    incluirEnAlcanceIris,
    marcarCargaTerminada,
    revisarIntegracionesEmpresaDemo,
    type AlcanceIrisDemo,
} from '#operacion/demo/empresa_demo'
import { altaServicio, cargarIdsExistentes } from '#operacion/demo/altas'
import { Historia, sellarTodo } from '#operacion/demo/historia'
import { faseComprobantes } from '#operacion/demo/comprobantes'
import { prepararConectorIris } from '#operacion/demo/conector_iris'
import {
    IntegracionesReales,
    exigirFelDeLaboratorio,
    exigirSinIntegracionesReales,
    nombreInstalacion,
    type AceptacionIntegracionesReales,
    type IntegracionReal,
} from '#operacion/demo/integraciones_reales'

/**
 * `demo:operacion`: arma una operación de ISP realista (por defecto 1 empresa grande, 12 routers,
 * 11 planes, 2 500 clientes, ~2 800 servicios y 6 meses de historia) pasando por las acciones de
 * dominio. Detalle y excepciones en `app/operacion/README.md`.
 */

export interface OpcionesDemo {
    clientes: number
    empresas: 1 | 2
    semilla: number
    meses: number
    concurrencia: number
    /** correr aunque la base ya tenga datos */
    forzar: boolean
    /** seguir una corrida interrumpida (archivo de avance) */
    reanudar: boolean
    /** enviar las notificaciones de muestra (SMTP/mailpit); si no, solo se programan */
    enviar: boolean
    /** día que cuenta como hoy (pruebas); por defecto hoy en Guatemala */
    hoy?: string
    /**
     * Crear la empresa principal en lugar de completar la primera empresa activa (pruebas: no tocar
     * la empresa que usan las demás suites). También acota los crons a las empresas de la demo.
     */
    empresaNueva?: boolean
    /**
     * Corrida aislada con esta etiqueta (minúsculas y dígitos): empresa nueva, nombres de catálogo
     * con sufijo, ids externos `demo_<etiqueta>` y redes IPv4/IPv6 en rangos libres de la base. La
     * usan las pruebas, que comparten la base con las demás suites.
     */
    aislar?: string
    /** archivo del avance (para `--reanudar`) */
    archivoAvance?: string
    /**
     * Seguir aunque la instalación tenga integraciones reales (FEL, correo, Telegram, Iris, Horus,
     * routers en la red de la demo), con el nombre de la instalación escrito por la persona
     * (`--acepto-integraciones-reales`). Sin esto, la demo se detiene antes de tocar nada
     * (`IntegracionesReales`). Con FEL real, la demo usa su propia empresa con el certificador falso.
     */
    aceptarIntegracionesReales?: AceptacionIntegracionesReales | null
    /**
     * Al terminar, preparar el lado de Argos para Iris (`--conector-iris`, `conector_iris.ts`):
     * usuario técnico «Iris» y un token `atk_` que se entrega una sola vez a `alTokenIris`.
     */
    conectorIris?: boolean
    /**
     * Demo para Iris (`--demo-iris`): implica `conectorIris`, no envía las notificaciones de muestra
     * (solo las programa) y se detiene ante cualquier integración real aunque se haya aceptado.
     */
    demoIris?: boolean
    /** recibe el token de Iris en claro (una vez); la consola lo imprime y no se guarda en ningún lado */
    alTokenIris?: (token: string) => void
    /**
     * Empresa demo dentro de una instalación real (`--empresa-demo`, `empresa_demo.ts`): agrega 1 o 2
     * empresas nuevas con `es_demo` sin tocar las existentes; no usa `--conector-iris` ni `--demo-iris`.
     */
    empresaDemo?: boolean
    /**
     * Con `empresaDemo` y `NODE_ENV=production`: el nombre de la instalación escrito por la persona
     * (`--confirmar-instalacion` o la pregunta de la consola). Sin él, o distinto, no corre.
     */
    confirmacionInstalacion?: string | null
    log?: Progreso
}

export interface ResumenDemo {
    mundo: { inicio: string; hoy: string; clientes: number; servicios: number }
    contadores: Record<string, number>
    estados_servicio: Record<string, number>
    facturas_por_periodo: Record<string, number>
    libro: Array<{ empresa_id: number; asientos: number; debe: string; haber: string; descuadrados: number }>
    checks: Array<{ empresa_id: number; periodo: string; anomalias: string[] }>
    errores: { total: number; por_accion: Record<string, number>; ejemplos: string[] }
    duracion_s: number
    fases_s: Record<string, number>
    /** segundos reales por acción de la historia (llamadas y total) */
    tiempos_s: Record<string, { n: number; s: number }>
    /** con `--conector-iris`: el usuario y el token creados (nunca el valor del token) */
    conector_iris?: { usuario_id: number; token_id: number; tokens_demo_revocados: number }
    /** con `--demo-iris`: qué garantiza la corrida sobre los envíos */
    demo_iris?: {
        envios_reales: 'apagados'
        notificaciones: 'solo_programadas'
        integraciones_revisadas: string[]
        datos_de_contacto: string
    }
    /** con `--empresa-demo`: las empresas demo (sus ids), el alcance de Iris y el fin de la carga */
    empresa_demo?: {
        empresas: Array<{ clave: string; id: number; nombre: string; demo_cargada_en: string | null }>
        /** la carga ya estaba terminada: esta corrida no creó nada */
        ya_cargada: boolean
        alcance_iris: AlcanceIrisDemo
        /** recordatorio: lo escrito en `ledger.*` y `audit.*` es permanente */
        permanente: string
    }
}

/** La base ya tiene clientes o servicios y no se pidió `--forzar` ni `--reanudar`. */
export class BaseConDatos extends Error {}
/** `NODE_ENV=production`: nunca. */
export class EntornoProduccion extends Error {}

interface Avance {
    semilla: number
    clientes: number
    empresas: number
    meses: number
    hoy: string
    fases: string[]
    dia: string | null
    aislar: AislamientoDemo | null
}

export function enProduccion(): boolean {
    return process.env.NODE_ENV === 'production' || app.inProduction
}

export function exigirFueraDeProduccion() {
    if (enProduccion()) {
        throw new EntornoProduccion('demo:operacion nunca corre con NODE_ENV=production')
    }
}

/** La empresa demo se cargó antes y quedó a medias, sin archivo de avance para seguirla. */
export class EmpresaDemoInterrumpida extends Error {}

function normalizarNombre(texto: string): string {
    return texto
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
}

/**
 * `--empresa-demo` en producción: solo con el nombre de la instalación escrito (como `--router` con
 * `argosisp demo`). Fuera de producción no pide nada.
 */
async function exigirConfirmacionEmpresaDemo(confirmacion: string | null | undefined) {
    if (!enProduccion()) return
    const nombre = await nombreInstalacion()
    if (!confirmacion || normalizarNombre(confirmacion) !== normalizarNombre(nombre)) {
        throw new EntornoProduccion(
            `demo:operacion --empresa-demo en producción pide el nombre de la instalación («${nombre}»): ` +
                'escríbalo cuando se le pregunte o use --confirmar-instalacion. No se cargó nada.',
        )
    }
}

async function leerAvance(ruta: string): Promise<Avance | null> {
    try {
        return JSON.parse(await readFile(ruta, 'utf8')) as Avance
    } catch {
        return null
    }
}

async function guardarAvance(ruta: string, avance: Avance) {
    await mkdir(dirname(ruta), { recursive: true })
    await writeFile(ruta, JSON.stringify(avance, null, 2))
}

/**
 * Rangos libres para una corrida aislada: el primer 10.X.0.0/16 (X de 150 a 250) sin redes que se
 * traslapen ni routers con su NAS dentro, y el primer /32 de IPv6 2001:dc0…2001:dff sin bloques ni pools dentro.
 */
async function rangosLibres(etiqueta: string, ignorarDemo = false): Promise<AislamientoDemo> {
    if (!/^[a-z0-9]{1,20}$/.test(etiqueta)) {
        throw new Error('La etiqueta de aislamiento lleva de 1 a 20 minúsculas o dígitos')
    }
    let octeto: number | null = null
    for (let x = 150; x <= 250 && octeto === null; x++) {
        const red = `10.${x}.0.0/16`
        // empresa demo: lo que ya usan sus propios routers (corrida anterior) cuenta como libre, así la
        // misma semilla vuelve a dar los mismos rangos
        const noDemo = `NOT ${sqlEmpresaDemo('r.empresa_sugerida_id')}`
        const usada = ignorarDemo
            ? ((await db
                  .from('network.redes_ipv4 as x')
                  .join('network.routers as r', 'r.id', 'x.router_id')
                  .whereRaw('x.cidr && ?::cidr', [red])
                  .whereRaw(noDemo)
                  .first()) ??
              (await db
                  .from('network.routers as r')
                  .whereRaw('r.nas_ip << ?::cidr', [red])
                  .whereRaw(noDemo)
                  .first()))
            : ((await db.from('network.redes_ipv4').whereRaw('cidr && ?::cidr', [red]).first()) ??
              (await db.from('network.routers').whereRaw('nas_ip << ?::cidr', [red]).first()))
        if (!usada) octeto = x
    }
    let v6: string | null = null
    for (let h = 0xdc0; h <= 0xdff && v6 === null; h++) {
        const raiz = `2001:${h.toString(16)}`
        const red = `${raiz}::/32`
        const noDemo = `NOT ${sqlEmpresaDemo('r.empresa_sugerida_id')}`
        const usada = ignorarDemo
            ? ((await db
                  .from('network.ipv6_bloques as b')
                  .join('network.routers as r', 'r.id', 'b.router_id')
                  .whereRaw('b.prefijo && ?::cidr', [red])
                  .whereRaw(noDemo)
                  .first()) ??
              (await db
                  .from('network.ipv6_pools as p')
                  .join('network.ipv6_bloques as b', 'b.id', 'p.bloque_id')
                  .join('network.routers as r', 'r.id', 'b.router_id')
                  .whereRaw('p.prefijo && ?::cidr', [red])
                  .whereRaw(noDemo)
                  .first()))
            : ((await db.from('network.ipv6_bloques').whereRaw('prefijo && ?::cidr', [red]).first()) ??
              (await db.from('network.ipv6_pools').whereRaw('prefijo && ?::cidr', [red]).first()))
        if (!usada) v6 = raiz
    }
    if (octeto === null || v6 === null) throw new Error('No hay rangos libres para una corrida aislada')
    return { etiqueta, octeto, v6 }
}

/** Aislamiento de la empresa demo: etiqueta fija, nombre «Demo» y los rangos de una corrida anterior. */
async function aislamientoEmpresaDemo(): Promise<AislamientoDemo> {
    const rangos = await rangosLibres(ETIQUETA_EMPRESA_DEMO, true)
    return { ...rangos, nombre: NOMBRE_EMPRESA_DEMO, empresaDemo: true }
}

export async function cargarOperacionDemo(op: OpcionesDemo): Promise<ResumenDemo> {
    if (op.empresaDemo) {
        if (op.demoIris || op.conectorIris) {
            throw new Error(
                '--empresa-demo no usa --conector-iris ni --demo-iris: la empresa demo entra al alcance del conector de Iris que ya existe',
            )
        }
        if (op.aislar) throw new Error('--empresa-demo ya es una corrida aislada (etiqueta «demo»)')
        await exigirConfirmacionEmpresaDemo(op.confirmacionInstalacion)
    } else {
        exigirFueraDeProduccion()
    }
    const log = op.log ?? (() => {})
    // antes de crear o tocar nada: integraciones reales (FEL, correo, Telegram, Iris, Horus, routers)
    // `--demo-iris`: nada real, ni aceptándolo. `--empresa-demo`: en una instalación real todo está
    // encendido a propósito y las guardas de `#shared/empresa_demo` impiden que la demo salga; solo
    // detiene lo configurado para las empresas demo (abajo, `revisarIntegracionesEmpresaDemo`)
    const reales: IntegracionReal[] = op.empresaDemo
        ? []
        : await exigirSinIntegracionesReales({
              modo: 'operacion',
              aceptar: op.demoIris ? null : op.aceptarIntegracionesReales,
              routers: !op.aislar,
          })
    // aceptadas: con FEL real en alguna empresa, la demo factura solo en su propia empresa (con el
    // certificador falso) y, con canales reales, no manda las notificaciones de muestra
    const felReal = reales.some((h) => h.tipo === 'fel')
    const canalesReales = reales.some((h) => ['correo', 'telegram', 'iris'].includes(h.tipo))
    if (reales.length > 0) {
        log(`integraciones reales aceptadas: ${reales.map((h) => h.titulo).join('; ')}`)
        if (felReal) {
            log('FEL real en la instalación: la demo usa su propia empresa con el certificador falso')
        }
        if (canalesReales && op.enviar) log('canales reales: las notificaciones de muestra solo se programan')
    }
    const enviar = op.enviar && !canalesReales && !op.demoIris && !op.empresaDemo
    const inicioReal = ahoraReal()
    const ruta = op.archivoAvance ?? app.makePath('tmp', 'demo-operacion', `${env.get('DB_DATABASE')}.json`)
    let avance = op.reanudar ? await leerAvance(ruta) : null
    if (op.reanudar && !avance) throw new Error(`No hay avance que reanudar en ${ruta}`)
    if (
        avance &&
        (avance.semilla !== op.semilla || avance.clientes !== op.clientes || avance.empresas !== op.empresas)
    ) {
        throw new Error(
            `El avance de ${ruta} es de otra corrida (semilla ${avance.semilla}, ${avance.clientes} clientes, ${avance.empresas} empresas)`,
        )
    }
    if (!avance) {
        const datos = (await db.rawQuery(
            `SELECT (SELECT count(*) FROM core.clientes)::int AS clientes, (SELECT count(*) FROM core.servicios)::int AS servicios`,
        )) as { rows: Array<{ clientes: number; servicios: number }> }
        const { clientes, servicios } = datos.rows[0]!
        // `--empresa-demo`: la instalación tiene datos reales a propósito; no se tocan
        if ((clientes > 0 || servicios > 0) && !op.forzar && !op.empresaDemo) {
            throw new BaseConDatos(
                `La base ya tiene ${clientes} clientes y ${servicios} servicios. Usa una base vacía (migrada y con seed), --reanudar para seguir una corrida interrumpida o --forzar para cargar encima`,
            )
        }
        avance = {
            semilla: op.semilla,
            clientes: op.clientes,
            empresas: op.empresas,
            meses: op.meses,
            hoy: op.hoy ?? hoyReal(),
            fases: [],
            dia: null,
            aislar: op.empresaDemo
                ? await aislamientoEmpresaDemo()
                : op.aislar
                  ? await rangosLibres(op.aislar)
                  : null,
        }
        await guardarAvance(ruta, avance)
    }
    const a = avance
    const mundo: MundoDemo = generarMundo({
        semilla: a.semilla,
        clientes: a.clientes,
        empresas: a.empresas === 2 ? 2 : 1,
        meses: a.meses,
        hoy: a.hoy,
        aislar: a.aislar,
    })
    const e = new EstadoDemo(mundo)
    const nueva = Boolean(a.aislar) || (op.empresaNueva ?? false) || felReal
    const fases: Record<string, number> = {}
    const fase = async (nombre: string, fn: () => Promise<void>, siempre = false) => {
        if (!siempre && a.fases.includes(nombre)) {
            log(`${nombre}: ya hecha (reanudación)`)
            return
        }
        const t0 = ahoraReal()
        await fn()
        fases[nombre] = Math.round((ahoraReal() - t0) / 1000)
        if (!a.fases.includes(nombre)) a.fases.push(nombre)
        await guardarAvance(ruta, a)
    }
    // `--empresa-demo`: las empresas de una corrida anterior (por NIT). Terminada → no se crea nada;
    // a medias sin archivo de avance → se detiene (repetir la historia duplicaría cobros)
    let yaCargada = false
    if (op.empresaDemo) {
        const esperadas = empresasDelMundo(e, a.empresas === 2 ? 2 : 1)
        const existentes = await empresasDemoExistentes(esperadas.map((x) => x.nit))
        const ajena = existentes.find((x) => !x.es_demo)
        if (ajena) {
            throw new Error(
                `La empresa ${ajena.id} tiene el NIT ${ajena.nit} de la empresa demo pero no es de demostración: no se toca`,
            )
        }
        const hallazgos = await revisarIntegracionesEmpresaDemo(existentes.map((x) => x.id))
        if (hallazgos.length > 0) {
            const nombre = await nombreInstalacion()
            throw new IntegracionesReales(
                [
                    'La empresa demo NO se cargó: tiene conexiones reales configuradas para ella.',
                    ...hallazgos.map((h) => `  • ${h.titulo}: ${h.riesgo}`),
                    'Quítelas en la pantalla de cada integración de la empresa demo y repita.',
                ].join('\n'),
                hallazgos,
                nombre,
                false,
            )
        }
        yaCargada =
            existentes.length === esperadas.length && existentes.every((x) => x.demo_cargada_en !== null)
        if (!yaCargada && existentes.length > 0 && !op.reanudar) {
            throw new EmpresaDemoInterrumpida(
                `La empresa demo (${existentes.map((x) => x.id).join(', ')}) quedó a medias. Siga con --reanudar en el mismo servidor (archivo de avance ${ruta}); repetirla desde cero duplicaría la historia.`,
            )
        }
    }
    log(
        `demo:operacion · semilla ${a.semilla} · ${mundo.clientes.length} clientes · ${mundo.clientes.flatMap((c) => c.servicios).length} servicios · historia ${mundo.inicio} → ${mundo.hoy}`,
    )

    try {
        // catálogos: siempre (buscan o crean), para tener los ids a mano al reanudar
        fijarDia(mundo.preparacion, '08:00')
        if (yaCargada) {
            // empresa demo ya cargada: solo se buscan sus empresas (no se crea ni se marca nada)
            await faseEmpresas(e, a.empresas === 2 ? 2 : 1, log, true)
            throw new CargaYaHecha()
        }
        await fase('empresas', () => faseEmpresas(e, a.empresas === 2 ? 2 : 1, log, nueva), true)
        // última barrera: ninguna empresa de la demo factura con un certificador FEL real
        await exigirFelDeLaboratorio(e.empresas.values())
        await fase('tesoreria', () => faseTesoreria(e, log), true)
        await fase('red', () => faseRed(e, log), true)
        await fase('planes', () => fasePlanes(e, log), true)
        await fase('inventario', () => faseInventario(e, log), true)
        await cargarIdsExistentes(e)

        // clientes que ya existían antes de la historia
        await fase('clientes', async () => {
            fijarDia(mundo.preparacion, '10:00')
            const antiguos = mundo.clientes.flatMap((c) =>
                c.servicios
                    .filter((s) => !s.pendiente && s.instalacion < mundo.inicio)
                    .map((s) => ({ c, s })),
            )
            let hechos = 0
            await enParalelo(antiguos, op.concurrencia, async ({ c, s }) => {
                try {
                    await altaServicio(e, c, s)
                } catch (error) {
                    e.errores.anotar('servicios.crear', error)
                }
                hechos++
                if (hechos % 250 === 0) log(`clientes: ${hechos}/${antiguos.length} servicios`)
            })
            log(`clientes: ${e.clientes.size} clientes, ${e.servicios.size} servicios antes de la historia`)
        })

        await fase('historia', async () => {
            const historia = new Historia(e, a.semilla, log, op.forzar || nueva)
            const siguiente = a.dia
                ? new Date(Date.parse(`${a.dia}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
                : null
            if (siguiente && siguiente > mundo.hoy) return
            await historia.correr({
                concurrencia: op.concurrencia,
                desdeDia: siguiente,
                alTerminarDia: async (d) => {
                    a.dia = d
                    await guardarAvance(ruta, a)
                },
            })
        })

        // la cola de comprobantes de hoy (portal y panel): aprobados, rechazados y pendientes
        fijarDia(mundo.hoy, '17:00')
        await fase('comprobantes', () => faseComprobantes(e, a.semilla, log))
        fijarDia(mundo.hoy, '20:00')
        await sellarTodo(e)
        await fase('sesiones', () => sesionesDeHoy(e, op.concurrencia, log))
        await fase('notificaciones', () => notificacionesDeMuestra(e, enviar, log))
    } catch (error) {
        if (!(error instanceof CargaYaHecha)) throw error
        log('empresa demo: la carga ya estaba terminada; no se crea nada')
    } finally {
        restaurarReloj()
    }

    const t0 = ahoraReal()
    const resumen = await resumir(e, mundo)
    fases.verificacion = Math.round((ahoraReal() - t0) / 1000)
    resumen.fases_s = fases
    if (op.conectorIris || op.demoIris) {
        const conector = await prepararConectorIris()
        op.alTokenIris?.(conector.token)
        resumen.conector_iris = {
            usuario_id: conector.usuario_id,
            token_id: conector.token_id,
            tokens_demo_revocados: conector.revocados,
        }
        log(`conector Iris: usuario técnico ${conector.usuario_id}, token ${conector.token_id}`)
    }
    if (op.demoIris) {
        resumen.demo_iris = {
            envios_reales: 'apagados',
            notificaciones: 'solo_programadas',
            integraciones_revisadas: [
                'fel',
                'correo',
                'telegram',
                'iris',
                'horus',
                'nodo',
                'smartolt',
                'acs',
                ...(op.aislar ? [] : ['routers']),
            ],
            datos_de_contacto:
                'teléfonos en rangos de ficción de Ofcom (+44), correos @argos-demo.invalid, NIT de 12 caracteres con 99 y CUI con municipio 99 (app/operacion/demo/ficticios.ts)',
        }
    }
    if (op.empresaDemo) {
        const ids = [...e.empresas.values()]
        // la empresa entra al alcance del conector de Iris que ya existe y la carga se da por
        // terminada: desde aquí, lo que pase en ella sí sale a Iris (la historia no)
        const alcance = await incluirEnAlcanceIris(ids)
        const marcas = yaCargada ? null : await marcarCargaTerminada(ids)
        const empresas = (await db
            .from('core.empresas')
            .whereIn('id', ids)
            .select('id', 'nombre_comercial', 'demo_cargada_en')) as Array<{
            id: number
            nombre_comercial: string
            demo_cargada_en: Date | null
        }>
        resumen.empresa_demo = {
            empresas: [...e.empresas.entries()].map(([clave, id]) => {
                const f = empresas.find((x) => Number(x.id) === id)
                const marca =
                    marcas?.[id] ?? (f?.demo_cargada_en ? new Date(f.demo_cargada_en).toISOString() : null)
                return { clave, id, nombre: f?.nombre_comercial ?? '', demo_cargada_en: marca }
            }),
            ya_cargada: yaCargada,
            alcance_iris: alcance,
            permanente:
                'lo que la demo escribió en ledger.* y audit.* es permanente (las reglas del libro prohíben borrarlo): la empresa demo se puede desactivar, no borrar',
        }
        log(
            `empresa demo: ${resumen.empresa_demo.empresas.map((x) => `${x.nombre} (id ${x.id})`).join(', ')}`,
        )
    }
    resumen.duracion_s = Math.round((ahoraReal() - inicioReal) / 1000)
    return resumen
}

/** Señal interna: la empresa demo ya estaba cargada (se salta a resumir). */
class CargaYaHecha extends Error {}

/**
 * Sesiones PPPoE abiertas hoy (accounting `Start`, acción `sesiones.iniciar` de A2) para ~70 % de
 * los servicios PPPoE activos: el panel muestra clientes conectados.
 */
async function sesionesDeHoy(e: EstadoDemo, concurrencia: number, log: Progreso) {
    const filas = (await db
        .from('core.servicios as s')
        .join('network.routers as r', 'r.id', 's.router_id')
        .leftJoin('network.ipv4_asignaciones as a', (q) => q.on('a.servicio_id', 's.id').andOnNull('a.fin'))
        .whereIn('s.id', [...e.servicios.values()])
        .where('s.estado', 'activo')
        .where('s.tipo_conexion', 'pppoe')
        .whereRaw('s.id % 10 < 7')
        .select('s.id', 's.user_ppp', 'r.nas_ip', db.raw('host(a.ip) as ipv4'))) as Array<{
        id: number
        user_ppp: string
        nas_ip: string
        ipv4: string | null
    }>
    let abiertas = 0
    await enParalelo(filas, concurrencia, async (f) => {
        const inicio = new Date(Date.now() - ((Number(f.id) * 7919) % (36 * 3600)) * 1000)
        try {
            await new IniciarSesion().execute(
                {
                    tipo: 'Start',
                    nas_ip: f.nas_ip,
                    acct_session_id: `demo-${Number(f.id).toString(16).padStart(8, '0')}`,
                    user_ppp: f.user_ppp,
                    ipv4: f.ipv4,
                    prefijo_enlace_v6: null,
                    prefijo_delegado_v6: null,
                    bytes_in: '0',
                    bytes_out: '0',
                    duracion_s: null,
                    causa_fin: null,
                    evento_en: inicio.toISOString(),
                },
                ctxSistema(),
            )
            abiertas++
        } catch (error) {
            e.errores.anotar('sesiones.iniciar', error)
        }
    })
    e.contar('sesiones', abiertas)
    log(`sesiones: ${abiertas} sesiones PPPoE abiertas`)
}

/**
 * Avisos al cliente de los últimos 400 eventos notificables (factura emitida, pago registrado,
 * cambio de estado, promesas): `notificaciones.programar` como lo haría el consumidor de notify
 * (idempotente por `outbox:<id>`) y, con `enviar`, `notificaciones.enviar` de cada envío
 * (correo a mailpit en desarrollo). Los eventos anteriores quedan en el outbox sin avisar.
 */
async function notificacionesDeMuestra(e: EstadoDemo, enviar: boolean, log: Progreso) {
    const eventos = (await db
        .from('audit.outbox')
        .whereIn('evento', [
            'factura.emitida',
            'pago.registrado',
            'servicio.estado_cambiado',
            'promesa.creada',
        ])
        .whereRaw(`(payload->>'empresa_id')::bigint = any(?)`, [[...e.empresas.values()]])
        .orderBy('id', 'desc')
        .limit(400)
        .select('id', 'evento', 'payload')) as Array<{
        id: number
        evento: string
        payload: Record<string, unknown>
    }>
    let programados = 0
    let enviados = 0
    for (const ev of eventos.reverse()) {
        try {
            const r = await new ProgramarNotificacion().execute(
                { origen: `outbox:${ev.id}`, evento: ev.evento, payload: ev.payload },
                contextoSistema('consola'),
            )
            programados += r.envios.length
            if (!enviar) continue
            for (const envio of r.encolar) {
                try {
                    await new EnviarNotificacion().execute(
                        { envioId: envio, intento: 1, maxIntentos: 1 },
                        contextoSistema('consola'),
                    )
                    enviados++
                } catch (error) {
                    e.errores.anotar('notificaciones.enviar', error)
                }
            }
        } catch (error) {
            e.errores.anotar('notificaciones.programar', error)
        }
    }
    e.contar('notificaciones_programadas', programados)
    e.contar('notificaciones_enviadas', enviados)
    log(`notificaciones: ${programados} programadas, ${enviados} enviadas`)
}

async function resumir(e: EstadoDemo, mundo: MundoDemo): Promise<ResumenDemo> {
    const empresas = [...e.empresas.values()]
    const estados = (await db
        .from('core.servicios')
        .whereIn('empresa_id', empresas)
        .groupBy('estado')
        .select('estado', db.raw('count(*)::int as n'))) as Array<{ estado: string; n: number }>
    const conPromesa = (await db
        .from('billing.promesas')
        .where('estado', 'activa')
        .whereIn('empresa_id', empresas)
        .countDistinct('servicio_id as n')
        .first()) as { n: string } | null
    const periodos = (await db
        .from('billing.facturas')
        .whereIn('empresa_id', empresas)
        .whereNotNull('servicio_id')
        .groupByRaw(`to_char(periodo, 'YYYY-MM')`)
        .orderByRaw(`to_char(periodo, 'YYYY-MM')`)
        .select(db.raw(`to_char(periodo, 'YYYY-MM') as mes`), db.raw('count(*)::int as n'))) as Array<{
        mes: string
        n: number
    }>
    const libro = (await db.rawQuery(
        `SELECT a.empresa_id::int AS empresa_id, count(DISTINCT a.id)::int AS asientos,
                sum(p.debe)::text AS debe, sum(p.haber)::text AS haber,
                (SELECT count(*)::int FROM (SELECT a2.id FROM ledger.asientos a2 JOIN ledger.movimientos p2 ON p2.asiento_id = a2.id
                   WHERE a2.empresa_id = a.empresa_id GROUP BY a2.id HAVING sum(p2.debe) <> sum(p2.haber)) x) AS descuadrados
           FROM ledger.asientos a JOIN ledger.movimientos p ON p.asiento_id = a.id
          WHERE a.empresa_id = ANY(?) GROUP BY a.empresa_id ORDER BY a.empresa_id`,
        [empresas],
    )) as { rows: ResumenDemo['libro'] }
    const checks: ResumenDemo['checks'] = []
    for (const empresaId of empresas) {
        for (let m = 0; m < mundo.meses; m++) {
            const periodo = new Date(Date.parse(`${mundo.inicio}T12:00:00Z`))
            periodo.setUTCMonth(periodo.getUTCMonth() + m)
            const texto = periodo.toISOString().slice(0, 7)
            try {
                const calculados = await calcularChecks(db.connection(), empresaId, 'mensual', `${texto}-01`)
                checks.push({
                    empresa_id: empresaId,
                    periodo: texto,
                    anomalias: calculados.filter((c) => c.resultado === 'anomalia').map((c) => c.clave),
                })
            } catch (error) {
                e.errores.anotar('libro.checks', error)
            }
        }
    }
    const estadosServicio = Object.fromEntries(estados.map((x) => [x.estado, x.n]))
    estadosServicio.con_promesa_activa = Number(conPromesa?.n ?? 0)
    return {
        mundo: {
            inicio: mundo.inicio,
            hoy: mundo.hoy,
            clientes: mundo.clientes.length,
            servicios: mundo.clientes.flatMap((c) => c.servicios).length,
        },
        contadores: Object.fromEntries([...e.contadores.entries()].sort()),
        estados_servicio: estadosServicio,
        facturas_por_periodo: Object.fromEntries(periodos.map((p) => [p.mes, p.n])),
        libro: libro.rows,
        checks,
        errores: {
            total: e.errores.total,
            por_accion: Object.fromEntries(e.errores.porAccion),
            ejemplos: e.errores.ejemplos,
        },
        duracion_s: 0,
        fases_s: {},
        tiempos_s: Object.fromEntries(
            [...e.tiempos.entries()]
                .sort((x, y) => y[1].ms - x[1].ms)
                .map(([k, v]) => [k, { n: v.n, s: Math.round(v.ms / 100) / 10 }]),
        ),
    }
}
