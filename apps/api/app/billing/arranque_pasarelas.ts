import logger from '@adonisjs/core/services/logger'
import { contextoSistema } from '#shared/contexto'
import env from '#start/env'
import SembrarCuentaPasarela from '#billing/actions/sembrar_cuenta_pasarela'
import { motivoPasarelaFalsaApagada, proveedorConfigurado } from '#billing/pasarelas/pasarela'
import type { Componente } from '#monitoreo/salud'

/**
 * Aviso de arranque (auditoría 2026-12, DINERO-4). En producción la pasarela falsa del entorno deja
 * pagar cualquier cobro con su página pública, así que solo se enciende con
 * `PASARELA_FALSA_PERMITIR_PRODUCCION=si` y un `PASARELA_FALSA_SECRETO` propio (ver
 * `motivoPasarelaFalsaApagada`). Sin eso queda apagada (503) y se avisa por qué; con eso queda
 * encendida y se avisa igual, porque una instalación con dinero real no debería tenerla. Devuelve el
 * aviso (o null) para las pruebas.
 */
export function avisoPasarelaFalsaEnProduccion(): string | null {
    if (env.get('NODE_ENV') !== 'production' || proveedorConfigurado() !== 'falsa') return null
    const motivo = motivoPasarelaFalsaApagada()
    return motivo
        ? `billing: PASARELA_PROVEEDOR=falsa en producción y la pasarela falsa queda apagada (los cobros responden 503). ${motivo}`
        : 'billing: pasarela falsa ENCENDIDA en producción (PASARELA_FALSA_PERMITIR_PRODUCCION=si): cualquiera con el enlace de un cobro lo marca pagado; solo para el laboratorio'
}

/**
 * El mismo aviso como componente de la salud del sistema (`GET /api/v1/sistema/salud`,
 * `contratos/salud.md`): `degradado` mientras la pasarela falsa esté configurada en producción,
 * encendida o apagada. `null` cuando no aplica (fuera de producción o con otro proveedor). Lo agrega
 * A6 a `saludSistema` (`.claude/integration/a3.md`).
 */
export function componenteSaludPasarelaFalsa(): Componente | null {
    const aviso = avisoPasarelaFalsaEnProduccion()
    if (!aviso) return null
    const apagada = motivoPasarelaFalsaApagada()
    return {
        id: 'pasarela_falsa',
        grupo: 'procesos',
        nombre: 'Pasarela de pago de laboratorio',
        estado: 'degradado',
        detalle: apagada
            ? `${apagada}. Configure la pasarela real (Pasarelas) o, solo en un laboratorio, las dos variables.`
            : 'Encendida en producción: cualquiera con el enlace de un cobro lo marca pagado. Solo para un laboratorio.',
        latencia_ms: null,
        desde: null,
        metricas: { encendida: apagada ? 'no' : 'si' },
    }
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
