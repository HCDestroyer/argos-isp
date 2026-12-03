import type { Schema } from '@argosisp/contracts'

type Traida = Schema<'TraidaSmartOlt'>
type ElementoTraida = Traida['hecho'][number]

export interface Entrada {
    tipo: ElementoTraida['tipo']
    smartolt_id: string
    accion: ElementoTraida['accion']
    destino_id?: number | null
    router_id?: number | null
    interfaz_padre?: string | null
    nombre?: string | null
    plan?: { nombre: string, precio: string } | null
}

export interface TraidaGuardada {
    instanciaId: number
    traida: Traida
    /** lo que dejó cada elemento hecho (para deshacer): clave de la lectura → registro de Argos */
    externos: Array<{ clave: string, entidad_tipo: string, entidad_id: number, accion: 'eliminar' | 'soltar', elemento_id: number }>
}

/** Estado mutable del asistente en fixtures (se reinicia con `reiniciarFixtures()`). */
export interface SmartoltTraerFixtures {
    lectura: number
    /** última lectura por instancia: su id y la huella con la que se leyó */
    lecturas: Record<number, { id: number, huella: string }>
    /** lo ya traído por instancia: clave de la lectura (`zona:2`) → registro de Argos */
    externos: Record<number, Record<string, { id: number, nombre: string }>>
    borradores: Record<number, Schema<'BorradorSmartOlt'>>
    omitidos: Record<number, Schema<'OmitidoSmartOlt'>[]>
    traidas: TraidaGuardada[]
    /** pruebas: ms que tarda la traída en segundo plano */
    demoraMs: number
}

export function smartoltTraerInicial(): SmartoltTraerFixtures {
    return { lectura: 0, lecturas: {}, externos: {}, borradores: {}, omitidos: {}, traidas: [], demoraMs: 1200 }
}
