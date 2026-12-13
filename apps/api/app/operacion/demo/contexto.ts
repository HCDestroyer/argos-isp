import { randomUUID } from 'node:crypto'
import type { ContextoAccion } from '#shared/contexto'
import { ahoraReal } from '#operacion/demo/reloj'
import type { ClienteDemo, MundoDemo, ServicioDemo } from '#operacion/demo/plan'

/** Sistema de los ids externos de la demo (`core.ids_externos.sistema`). */
export const SISTEMA_DEMO = 'demo'

export type ClaveEmpresa = 'principal' | 'segunda'

export interface CajaDemo {
    id: number
    empresa: ClaveEmpresa
    nombre: string
    cajeroId: number
    zonas: string[]
}

export interface Progreso {
    (mensaje: string): void
}

/** Errores de acciones que no detienen la carga: se cuentan por acción y se guardan los primeros. */
export class Errores {
    readonly porAccion = new Map<string, number>()
    readonly ejemplos: string[] = []

    anotar(accion: string, error: unknown) {
        this.porAccion.set(accion, (this.porAccion.get(accion) ?? 0) + 1)
        if (this.ejemplos.length < 25) {
            const e = error as { message?: string; codigo?: string; errors?: unknown; errores?: unknown }
            const campos = e.errors ?? e.errores
            const detalle = campos ? ` ${JSON.stringify(campos).slice(0, 300)}` : ''
            this.ejemplos.push(
                `${accion}: ${e.codigo ? `[${e.codigo}] ` : ''}${e.message ?? String(error)}${detalle}`,
            )
        }
    }

    get total(): number {
        let n = 0
        for (const v of this.porAccion.values()) n += v
        return n
    }
}

/** Estado compartido de una corrida: ids de lo creado, contadores y errores. */
export class EstadoDemo {
    readonly empresas = new Map<ClaveEmpresa, number>()
    readonly zonas = new Map<string, number>()
    readonly routers = new Map<string, number>()
    readonly redes = new Map<string, number>()
    readonly planes = new Map<string, number>()
    /** plantilla por clave (las plantillas son compartidas) */
    readonly plantillas = new Map<string, number>()
    /** `${empresa}:${codigo}` → adicional */
    readonly adicionales = new Map<string, number>()
    readonly cajas: CajaDemo[] = []
    readonly tesoreros = new Map<ClaveEmpresa, number>()
    /** cuentas bancarias por empresa (la primera recibe transferencias y depósitos de clientes) */
    readonly cuentas = new Map<ClaveEmpresa, number[]>()
    readonly bodegas = new Map<ClaveEmpresa, number>()
    /** `${empresa}:${sku}` → producto */
    readonly productos = new Map<string, number>()
    /** unidades disponibles para comodato por producto */
    readonly unidadesLibres = new Map<number, number[]>()
    readonly clientes = new Map<string, number>()
    readonly servicios = new Map<string, number>()
    /** servicio externo → su definición y su cliente */
    readonly servicioDe = new Map<string, { cliente: ClienteDemo; servicio: ServicioDemo }>()
    readonly contadores = new Map<string, number>()
    readonly errores = new Errores()
    /** tiempo real por acción (ms y llamadas), para el resumen */
    readonly tiempos = new Map<string, { n: number; ms: number }>()
    readonly inicioReal = ahoraReal()

    constructor(readonly mundo: MundoDemo) {}

    contar(que: string, n = 1) {
        this.contadores.set(que, (this.contadores.get(que) ?? 0) + n)
    }

    medir(accion: string, ms: number) {
        const t = this.tiempos.get(accion) ?? { n: 0, ms: 0 }
        t.n++
        t.ms += ms
        this.tiempos.set(accion, t)
    }

    empresaId(clave: ClaveEmpresa): number {
        const id = this.empresas.get(clave)
        if (!id) throw new Error(`Empresa ${clave} sin cargar`)
        return id
    }
}

export function ctxSistema(empresaId: number | null = null): ContextoAccion {
    return {
        actor: { tipo: 'sistema', id: null },
        canal: 'consola',
        requestId: `demo-operacion-${randomUUID()}`,
        empresaId,
    }
}

export function ctxUsuario(usuarioId: number, empresaId: number | null): ContextoAccion {
    return {
        actor: { tipo: 'usuario', id: usuarioId },
        canal: 'panel',
        requestId: `demo-operacion-${randomUUID()}`,
        empresaId,
    }
}

/** Corre `fn` sobre `items` con a lo sumo `n` a la vez. */
export async function enParalelo<T>(
    items: readonly T[],
    n: number,
    fn: (item: T, i: number) => Promise<void>,
) {
    let siguiente = 0
    const trabajadores = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
        while (siguiente < items.length) {
            const i = siguiente++
            await fn(items[i]!, i)
        }
    })
    await Promise.all(trabajadores)
}
