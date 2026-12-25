import { hostname } from 'node:os'
import { fileURLToPath } from 'node:url'
import { leerTokenRest } from './autenticacion.ts'
import type { ModoDegradado } from './fuentes.ts'
import { leerModoNas, type ModoNas } from './nas.ts'
import type { PerfilSuspendido } from './perfil.ts'

/** Configuración del servicio desde el entorno. Documentada en `.env.example`. */
export interface Config {
    port: number
    host: string
    logLevel: string
    /** `password`: `REDIS_PASSWORD` (requirepass, INF-9); undefined = Redis sin contraseña */
    redis: { host: string; port: number; db: number; password: string | undefined; prefijo: string }
    /** Prefijo de BullMQ: el mismo `COLAS_PREFIJO` que el worker de `apps/api`. */
    colasPrefijo: string
    respaldo: 'api' | 'fixtures'
    api: { url: string; token: string; timeoutMs: number; conexiones: number; lotes: boolean }
    fixturesRuta: string
    claveSecretos: string | undefined
    /** `AAA_REST_TOKEN`: credencial que FreeRADIUS manda a `/aaa/*` (`autenticacion.ts`). */
    restToken: string | undefined
    /** `RADIUS_NAS_MODO` (RADIUS-9, `nas.ts`): por defecto `registrar` */
    nasModo: ModoNas
    suspendido: PerfilSuspendido
    interimSegundos: number
    /** Modo degradado (Redis y API sin respuesta): `README.md`, "Modo degradado". */
    degradado: {
        modo: ModoDegradado
        /** Archivo del último perfil conocido; vacío = solo en memoria. */
        ruta: string | undefined
        /** Cada cuántos segundos se copia `aaa:user:*` (0 = nunca, solo lo visto al autorizar). */
        espejoSegundos: number
        max: number
    }
    /**
     * Clientes de FreeRADIUS por evento (`src/clientes/consumidor.ts`). Apagado sin
     * `AAA_CLIENTES_EVENTOS=1`: entonces se regeneran a mano (`argosisp radius-clientes`).
     */
    clientes: {
        activo: boolean
        dir: string
        stream: string
        grupo: string
        consumidor: string
        excluirNasIps: string[]
        db: { host: string; port: number; user: string; password: string | undefined; database: string }
    }
}

function numero(valor: string | undefined, porDefecto: number): number {
    if (valor === undefined || valor === '') return porDefecto
    const n = Number(valor)
    if (!Number.isFinite(n)) throw new Error(`valor numérico inválido: ${valor}`)
    return n
}

/**
 * Velocidad del suspendido si `AAA_SUSPENDIDO_RATE_LIMIT` falta o está vacía (igual que
 * `RATE_LIMIT_SUSPENDIDO_DEFECTO` de apps/api). El corte lo hace el firewall; con 256k/256k la
 * página de corte tardaba casi 2 minutos en cargar.
 */
export const RATE_LIMIT_SUSPENDIDO_DEFECTO = '2M/2M'

export function leerConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const respaldo = env.AAA_RESPALDO ?? 'api'
    if (respaldo !== 'api' && respaldo !== 'fixtures') throw new Error('AAA_RESPALDO debe ser api o fixtures')
    const modoDegradado = env.AAA_DEGRADADO || 'aceptar'
    if (modoDegradado !== 'aceptar' && modoDegradado !== 'rechazar')
        throw new Error('AAA_DEGRADADO debe ser aceptar o rechazar')
    return {
        port: numero(env.PORT, 3100),
        host: env.HOST ?? '0.0.0.0',
        logLevel: env.LOG_LEVEL ?? 'info',
        redis: {
            host: env.REDIS_HOST ?? 'localhost',
            port: numero(env.REDIS_PORT, 6379),
            db: numero(env.REDIS_DB, 0),
            password: env.REDIS_PASSWORD || undefined,
            prefijo: env.AAA_REDIS_PREFIJO ?? 'aaa:user:',
        },
        colasPrefijo: env.COLAS_PREFIJO || 'argosisp',
        respaldo,
        api: {
            url: env.API_INTERNAL_URL ?? 'http://localhost:3333/api/v1/',
            token: env.AAA_INTERNAL_TOKEN ?? '',
            // rlm_rest espera 0,8 s: 150 ms de Redis + 600 ms de API dejan margen para responder.
            timeoutMs: numero(env.AAA_API_TIMEOUT_MS, 600),
            conexiones: numero(env.AAA_API_CONEXIONES, 16),
            // Consultas del mismo instante en un POST /internal/aaa/servicios (README, "Prueba de carga").
            lotes: env.AAA_API_LOTES !== '0',
        },
        fixturesRuta:
            env.AAA_FIXTURES_RUTA ?? fileURLToPath(new URL('../fixtures/servicios.json', import.meta.url)),
        claveSecretos: env.AAA_PPP_KEY,
        restToken: leerTokenRest(env.AAA_REST_TOKEN),
        nasModo: leerModoNas(env.RADIUS_NAS_MODO),
        suspendido: {
            rateLimit: env.AAA_SUSPENDIDO_RATE_LIMIT?.trim() || RATE_LIMIT_SUSPENDIDO_DEFECTO,
            grupo: env.AAA_SUSPENDIDO_GRUPO ?? 'suspendido',
            addressList: env.AAA_SUSPENDIDO_ADDRESS_LIST ?? 'suspendidos',
            filterId: env.AAA_SUSPENDIDO_FILTER_ID ?? 'argos-corte.in',
        },
        interimSegundos: numero(env.AAA_INTERIM_SEGUNDOS, 300),
        degradado: {
            modo: modoDegradado,
            ruta: env.AAA_DEGRADADO_RUTA || undefined,
            espejoSegundos: numero(env.AAA_DEGRADADO_ESPEJO_S, 300),
            max: numero(env.AAA_DEGRADADO_MAX, 200_000),
        },
        clientes: {
            activo: env.AAA_CLIENTES_EVENTOS === '1',
            dir: env.AAA_CLIENTS_DIR || fileURLToPath(new URL('../freeradius/clients.d', import.meta.url)),
            stream: env.AAA_CLIENTES_STREAM || 'argos:eventos',
            // Un grupo por nodo: cada nodo aaa tiene su FreeRADIUS y su clients.d.
            grupo: env.AAA_CLIENTES_GRUPO || `radius-clientes:${env.AAA_NODO || hostname()}`,
            consumidor: env.AAA_NODO || hostname(),
            excluirNasIps: env.RADIUS_LAB_NAS_IP ? [env.RADIUS_LAB_NAS_IP] : [],
            db: {
                host: env.DB_HOST ?? '127.0.0.1',
                port: numero(env.DB_PORT, 5432),
                user: env.DB_USER ?? 'argosisp',
                password: env.DB_PASSWORD,
                database: env.DB_DATABASE ?? 'argosisp',
            },
        },
    }
}
