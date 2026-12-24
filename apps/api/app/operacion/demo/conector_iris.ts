import db from '@adonisjs/lucid/services/db'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import RevocarTokenIris from '#core/actions/revocar_token_iris'
import { usuarioIris } from '#core/integraciones_iris'
import { ctxSistema } from '#operacion/demo/contexto'

/**
 * `demo:operacion --conector-iris` (pedido del PM vía Iris, 23 dic 2026): deja listo el lado de
 * Argos para que un Iris de demostración haga su primera sincronización sobre la demo.
 *
 * - Usa la acción de siempre, `iris.generar_token`: la primera vez crea el usuario técnico «Iris»
 *   con el rol `integracion_iris` y sus permisos normales (`PERMISOS_IRIS`, alcance por empresas:
 *   todas las activas) y emite un `atk_`. Auditada como cualquier generación de token (sin el valor).
 * - El token se devuelve **una sola vez** a quien llama (la consola lo imprime). Nunca va a un
 *   archivo, al log, a la auditoría (Argos guarda solo su sha256) ni al resumen JSON.
 * - Revoca antes (`iris.revocar_token`) los tokens de la demo que sigan vivos (mismo nombre): queda
 *   uno solo válido por corrida.
 * - **No toca el conector** (`integraciones.iris_conector`): sin URL de Iris configurada, Argos no
 *   le manda nada. Por eso la revisión de integraciones reales no se detiene por esto: solo mira un
 *   conector encendido con URL. Iris se conecta después con la URL de la API y este token.
 */

export const NOMBRE_TOKEN_IRIS_DEMO = 'Iris · demo'

export interface ConectorIrisDemo {
    usuario_id: number
    token_id: number
    /** valor en claro: solo para imprimirlo en la consola, una vez */
    token: string
    revocados: number
}

export async function prepararConectorIris(): Promise<ConectorIrisDemo> {
    const usuarioId = await usuarioIris()
    let revocados = 0
    if (usuarioId !== null) {
        const vivos = (await db
            .from('core.tokens_api')
            .where({ usuario_id: usuarioId, nombre: NOMBRE_TOKEN_IRIS_DEMO })
            .whereNull('revocado_en')
            .select('id')) as Array<{ id: number }>
        for (const t of vivos) {
            await new RevocarTokenIris().execute({ id: Number(t.id) }, ctxSistema())
            revocados++
        }
    }
    const creado = await new GenerarTokenIris().execute({ nombre: NOMBRE_TOKEN_IRIS_DEMO }, ctxSistema())
    return {
        usuario_id: Number(creado.usuario_id),
        token_id: Number(creado.datos.id),
        token: creado.token,
        revocados,
    }
}
