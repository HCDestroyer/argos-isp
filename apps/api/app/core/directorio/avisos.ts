import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { leerAjustesDirectorio } from '#core/directorio/ajustes'
import { contratoCompatible, servidoresVivos, type FilaServidor } from '#core/directorio/servidores'

/**
 * Aviso en la campana del panel (diseño del directorio aprobado el 26 dic 2026, ◆ 1), para quien tiene
 * `directorio.conexiones`: un servidor conectado que quedó «Sin acceso» (credencial revocada, no expuesto o
 * identificador cambiado) o «Versión incompatible».
 *
 * No es una tabla aparte: sale del estado guardado en `core.directorio_servidores`, que solo cambia una
 * vez por cambio de estado (`guardarMarcas` no repite la marca en cada búsqueda y «Probar» solo la limpia
 * cuando vuelve a responder). Cada aviso tiene un id estable mientras dure ese estado (servidor, estado,
 * motivo y desde): el panel lo muestra una sola vez y lo da por leído con ese id. Cuando el servidor vuelve
 * a responder el aviso desaparece (se cierra) y sale `directorio.conexion_cambiada` con `recuperada`.
 * Con el directorio apagado no hay avisos: nadie busca.
 */

export interface AvisoDirectorio {
    id: string
    servidor_id: number
    servidor_nombre: string
    estado: 'sin_acceso' | 'incompatible'
    motivo: 'credencial_revocada' | 'no_expuesto' | 'uid_cambiado' | 'version'
    contrato_directorio: string | null
    desde: string
}

/** `sin_acceso:<motivo>`, `incompatible:version` o null (responde, o sin marca guardada). */
export function estadoAviso(
    f: Pick<FilaServidor, 'propio' | 'sin_acceso_motivo' | 'contrato_directorio'>,
): string | null {
    if (f.propio) return null
    if (f.sin_acceso_motivo) return `sin_acceso:${f.sin_acceso_motivo}`
    if (!contratoCompatible(f.contrato_directorio)) return 'incompatible:version'
    return null
}

export async function avisosDirectorio(
    cliente: QueryClientContract = db.connection(),
): Promise<{ data: AvisoDirectorio[] }> {
    const ajustes = await leerAjustesDirectorio(cliente)
    if (!ajustes.activo) return { data: [] }
    const data: AvisoDirectorio[] = []
    for (const f of await servidoresVivos(cliente)) {
        const aviso = estadoAviso(f)
        if (!aviso) continue
        const [estado, motivo] = aviso.split(':') as [AvisoDirectorio['estado'], AvisoDirectorio['motivo']]
        // la marca vieja sin fecha (antes de la migración) toma el alta de la conexión
        const desde = new Date(
            (estado === 'sin_acceso' ? f.sin_acceso_desde : f.incompatible_desde) ?? f.created_at,
        ).toISOString()
        data.push({
            id: `directorio:${f.id}:${estado}:${motivo}:${desde}`,
            servidor_id: f.id,
            servidor_nombre: f.nombre,
            estado,
            motivo,
            contrato_directorio: estado === 'incompatible' ? f.contrato_directorio : null,
            desde,
        })
    }
    data.sort((a, b) => b.desde.localeCompare(a.desde) || a.servidor_id - b.servidor_id)
    return { data }
}
