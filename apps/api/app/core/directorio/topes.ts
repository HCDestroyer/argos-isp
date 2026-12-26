import { claveLimite, contarEnVentana } from '#core/limite_ventana'
import { LimiteBusquedas } from '#core/directorio/errores'

/**
 * Topes del directorio de clientes (contrato Iris 0.20.0 §16.8), con contadores de ventana fija en Redis
 * que comparten todas las copias de la API (`#core/limite_ventana`). Al pasar uno: `429 limite_busquedas`
 * con `Retry-After` y `extensions.alcance` (`persona`, `conector` o, en el dueño, `credencial`).
 */

interface Tope {
    alcance: 'persona' | 'conector' | 'credencial'
    clave: string
    tope: number
    ventanaS: number
}

/** Cuenta una vez en cada tope y lanza el `429` del primero que se pasó (el de espera más larga). */
export async function exigirTopes(topes: Tope[]): Promise<void> {
    let peor: { alcance: Tope['alcance']; espera: number } | null = null
    for (const tope of topes) {
        const r = await contarEnVentana(tope.clave, tope.ventanaS)
        if (r.cuenta > tope.tope && (!peor || r.reiniciaEnS > peor.espera)) {
            peor = { alcance: tope.alcance, espera: r.reiniciaEnS }
        }
    }
    if (peor) throw new LimiteBusquedas(peor.alcance, peor.espera)
}

export function clavePersona(tipo: 'busquedas' | 'busquedas_dia' | 'lecturas', persona: string): string {
    return claveLimite('directorio', tipo, persona)
}

export function claveConector(): string {
    return claveLimite('directorio', 'conector_iris')
}

export function claveCredencial(credencialId: number): string {
    return claveLimite('directorio', 'credencial', credencialId)
}

export function claveActorDeclarado(
    tipo: 'busquedas' | 'lecturas',
    credencialId: number,
    actor: string,
): string {
    return claveLimite('directorio', 'dueno', tipo, credencialId, actor)
}
