import logger from '@adonisjs/core/services/logger'
import { contextoSistema } from '#shared/contexto'
import env from '#start/env'
import SembrarCuentaPasarela from '#billing/actions/sembrar_cuenta_pasarela'
import { proveedorConfigurado } from '#billing/pasarelas/pasarela'

/**
 * Aviso de arranque (auditoría 2026-12, DINERO-4): en producción, la pasarela falsa del entorno deja
 * pagar cualquier cobro con la página pública de laboratorio y, sin `PASARELA_FALSA_SECRETO`, firma
 * con un secreto que está en el repositorio. Vale para el laboratorio; en una instalación con
 * dinero real es un error de configuración. Devuelve el aviso (o null) para las pruebas.
 */
export function avisoPasarelaFalsaEnProduccion(): string | null {
    if (env.get('NODE_ENV') !== 'production' || proveedorConfigurado() !== 'falsa') return null
    return env.get('PASARELA_FALSA_SECRETO')
        ? 'billing: PASARELA_PROVEEDOR=falsa en producción: cualquiera con el enlace de un cobro lo marca pagado (solo laboratorio)'
        : 'billing: PASARELA_PROVEEDOR=falsa en producción y sin PASARELA_FALSA_SECRETO: los webhooks se firman con el secreto público del repositorio (solo laboratorio)'
}

/**
 * Siembra la cuenta de pasarela de la empresa principal desde el entorno si falta (una sola vez).
 * Un fallo (base caída al arrancar) queda en el log y no detiene el proceso: mientras no exista la
 * cuenta, las variables de entorno siguen siendo el respaldo.
 */
export async function sembrarCuentaPasarelaDelEntorno(): Promise<void> {
    const aviso = avisoPasarelaFalsaEnProduccion()
    if (aviso) logger.warn(aviso)
    try {
        const resultado = await new SembrarCuentaPasarela().execute(
            {},
            contextoSistema('consola', 'arranque-pasarelas'),
        )
        if (resultado.sembrada) {
            logger.info(
                { cuenta_id: resultado.cuenta_id, variables: resultado.variables },
                'billing: cuenta de pasarela de la empresa principal sembrada desde el entorno (una sola vez; desde ahora manda la cuenta)',
            )
        }
    } catch (error) {
        logger.error({ err: error }, 'billing: no se pudo sembrar la cuenta de pasarela')
    }
}
