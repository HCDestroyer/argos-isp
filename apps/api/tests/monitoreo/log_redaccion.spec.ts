import { test } from '@japa/runner'
import { Writable } from 'node:stream'
import { Logger } from '@adonisjs/core/logger'
import { RUTAS_OCULTAS_LOG } from '#config/logger'

/**
 * Auditoría de seguridad 2026-12, INF-3: el log nunca escribe un secreto, tampoco con nombres en
 * español ni en las cabeceras que llevan una credencial. Se arma un logger con la misma redacción que
 * `config/logger.ts` y se lee lo que escribe.
 */

function loggerDePrueba() {
    const lineas: string[] = []
    const destino = new Writable({
        write(trozo, _codificacion, listo) {
            lineas.push(trozo.toString())
            listo()
        },
    })
    const logger = new Logger({
        enabled: true,
        name: 'prueba',
        level: 'info',
        redact: { paths: [...RUTAS_OCULTAS_LOG], censor: '***' },
        desination: destino,
    })
    return { logger, lineas }
}

test.group('monitoreo · redacción del log', () => {
    test('campos secretos en inglés y en español, y anidados, salen como ***', async ({ assert }) => {
        const { logger, lineas } = loggerDePrueba()
        logger.info(
            {
                secreto: 'whsec_ejemplo',
                clave: 'clave-wifi-ejemplo',
                contrasena: 'contrasena-ejemplo',
                token: 'atk_ejemplo',
                password: 'p-ejemplo',
                api_password: 'api-raiz-ejemplo',
                conector: { webhook_secreto: 'whsec_anidado', api_password: 'api-ejemplo', url: 'https://x' },
                empresa_id: 7,
            },
            'prueba',
        )
        await new Promise((r) => setImmediate(r))
        const salida = lineas.join('')
        for (const valor of [
            'whsec_ejemplo',
            'clave-wifi-ejemplo',
            'contrasena-ejemplo',
            'atk_ejemplo',
            'p-ejemplo',
            'whsec_anidado',
            'api-ejemplo',
            'api-raiz-ejemplo',
        ]) {
            assert.notInclude(salida, valor)
        }
        const linea = JSON.parse(lineas[0]!)
        assert.equal(linea.secreto, '***')
        assert.equal(linea.conector.webhook_secreto, '***')
        // lo que no es secreto se conserva
        assert.equal(linea.empresa_id, 7)
        assert.equal(linea.conector.url, 'https://x')
    })

    test('cabeceras con credenciales (firma de webhook, token del nodo, Telegram, cookie) salen como ***', async ({
        assert,
    }) => {
        const { logger, lineas } = loggerDePrueba()
        const headers = {
            authorization: 'Bearer atk_ejemplo',
            cookie: 'argos_sesion=ejemplo',
            'x-webhook-signature': 'v1=firma-ejemplo',
            'x-argos-nodo-token': 'nodo-ejemplo',
            'x-telegram-bot-api-secret-token': 'tg-ejemplo',
            'x-csrf-token': 'csrf-ejemplo',
            'user-agent': 'navegador',
        }
        logger.info({ req: { headers } }, 'peticion')
        logger.info({ headers }, 'cabeceras')
        logger.info({ respuesta: { headers } }, 'anidadas')
        await new Promise((r) => setImmediate(r))
        const salida = lineas.join('')
        for (const valor of [
            'atk_ejemplo',
            'argos_sesion=ejemplo',
            'firma-ejemplo',
            'nodo-ejemplo',
            'tg-ejemplo',
            'csrf-ejemplo',
        ]) {
            assert.notInclude(salida, valor)
        }
        assert.include(salida, 'navegador')
    })
})
