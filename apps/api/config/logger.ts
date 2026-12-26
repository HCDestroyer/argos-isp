import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, targets } from '@adonisjs/core/logger'

/**
 * Rutas que el log nunca escribe en claro (`***`). Nombres en inglés y en español (`secreto`, `clave`,
 * `contrasena`), con su variante anidada un nivel, y las cabeceras que llevan una credencial: la
 * firma de los webhooks, el token del nodo portal, el secreto del webhook de Telegram y el token CSRF
 * (NUC-6) (auditoría
 * de seguridad 2026-12, INF-3). La prueba `tests/monitoreo/log_redaccion.spec.ts` lo vigila.
 */
const CAMPOS_SECRETOS = [
    'password',
    'pass_ppp',
    'radius_secret',
    'api_password',
    'secret',
    'secreto',
    'webhook_secreto',
    'clave',
    'contrasena',
    'token',
    'access_token',
    'refresh_token',
    'api_key',
    'credenciales',
    // directorio de clientes (contrato Iris 0.20.0 §16.9): la credencial `atk_` y el secreto de firma
    'credencial',
    'secreto_firma',
    'authorization',
    'cookie',
] as const

const CABECERAS_SECRETAS = [
    'authorization',
    'cookie',
    'x-webhook-signature',
    'x-directorio-firma',
    'x-argos-nodo-token',
    'x-telegram-bot-api-secret-token',
    'x-api-key',
    'x-csrf-token',
] as const

export const RUTAS_OCULTAS_LOG: readonly string[] = [
    ...CAMPOS_SECRETOS.flatMap((campo) => [campo, `*.${campo}`]),
    ...CABECERAS_SECRETAS.flatMap((cabecera) => [
        `req.headers["${cabecera}"]`,
        `headers["${cabecera}"]`,
        `*.headers["${cabecera}"]`,
    ]),
]

const loggerConfig = defineConfig({
    default: 'app',

    loggers: {
        app: {
            enabled: true,
            name: 'argosisp-api',
            level: env.get('LOG_LEVEL'),
            // el log interno conserva el error completo, pero nunca un secreto (regla 9)
            redact: { paths: [...RUTAS_OCULTAS_LOG], censor: '***' },
            transport: {
                targets: targets()
                    .pushIf(!app.inProduction && !app.inTest, targets.pretty())
                    .pushIf(app.inProduction || app.inTest, targets.file({ destination: 1 }))
                    .toArray(),
            },
        },
    },
})

export default loggerConfig

declare module '@adonisjs/core/types' {
    export interface LoggersList extends InferLoggers<typeof loggerConfig> {}
}
