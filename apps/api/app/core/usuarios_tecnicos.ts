import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Correos de los usuarios técnicos de las integraciones (Iris, Horus, Nodo). No son buzones: nadie
 * inicia sesión con ellos (contraseña aleatoria que nadie conoce, `asegurarUsuarioTecnico`) y sus
 * tokens `atk_` son la conexión de la integración. Sin imports a propósito: lo usan las acciones de
 * usuarios y de tokens sin crear ciclos.
 */
export const EMAIL_USUARIO_IRIS = 'iris@integraciones.argosisp.local'
export const EMAIL_USUARIO_HORUS = 'horus@integraciones.argosisp.local'
export const EMAIL_USUARIO_NODO = 'nodo@integraciones.argosisp.local'

export const EMAILS_USUARIOS_TECNICOS: readonly string[] = [
    EMAIL_USUARIO_IRIS,
    EMAIL_USUARIO_HORUS,
    EMAIL_USUARIO_NODO,
]

/** ¿El usuario es el técnico de una integración? */
export async function esUsuarioTecnico(cliente: QueryClientContract, usuarioId: number): Promise<boolean> {
    const fila = (await cliente.from('core.usuarios').where('id', usuarioId).select('email').first()) as {
        email: string
    } | null
    return fila !== null && EMAILS_USUARIOS_TECNICOS.includes(fila.email.toLowerCase())
}
