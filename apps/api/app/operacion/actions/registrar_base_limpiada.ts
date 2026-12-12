import { DomainAction, type Transaccion } from '#shared/domain_action'

/**
 * `sistema.base_limpiada` (solo consola: `node ace operacion:base-limpiada`, que llama `sudo
 * argosisp limpiar`): deja en la base nueva la fila de auditoría de la limpieza. `argosisp limpiar`
 * rehace la base entera (como una reinstalación que conserva la configuración: `infra/backups/
 * limpiar.sh`), así que la auditoría anterior quedó solo en el respaldo previo; esta fila dice quién
 * la vació, cuándo, qué se conservó y con qué respaldo se vuelve atrás.
 *
 * No cambia nada: la entrada es el resumen de `limpiar.sh` y queda en `audit.acciones.entrada`.
 * No emite eventos (no hay a quién avisar: el outbox también empezó vacío).
 */
export interface EntradaBaseLimpiada {
    /** archivo del respaldo tomado justo antes (`argosisp-<marca>.dump[.age]`) */
    respaldo: string
    /** tablas copiadas con sus filas (configuración) */
    conservadas: string[]
    /** tablas que quedaron vacías */
    vaciadas: number
    /** filas de tablas conservadas que no se copiaron por apuntar a datos vaciados (tabla → filas) */
    descartadas?: Record<string, number>
    /** versión de ArgosIsp instalada */
    version?: string | null
}

export interface SalidaBaseLimpiada {
    respaldo: string
    conservadas: number
    vaciadas: number
}

export default class RegistrarBaseLimpiada extends DomainAction<EntradaBaseLimpiada, SalidaBaseLimpiada> {
    readonly nombre = 'sistema.base_limpiada'

    protected async handle(input: EntradaBaseLimpiada, _t: Transaccion): Promise<SalidaBaseLimpiada> {
        return {
            respaldo: input.respaldo,
            conservadas: input.conservadas.length,
            vaciadas: input.vaciadas,
        }
    }
}
