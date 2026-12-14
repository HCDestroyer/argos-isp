import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { TABLA_EXPORTACIONES, type FilaExportacion } from '#importacion/exportacion/registro'

export interface EntradaDescargarExportacion {
    exportacion_id: number
    ip: string | null
    user_agent: string | null
}

/**
 * `exportaciones.descargar` (la ruta exige `exportar.datos`): deja auditada cada descarga del archivo
 * (quién, desde qué IP y con qué navegador; el archivo lleva datos personales de los clientes) y
 * devuelve la fila para que la ruta lo copie en flujo. Solo una `lista` de la empresa activa: otra
 * empresa responde 404; en cola, generándose, fallida o expirada, 409 `exportacion_no_disponible`.
 */
export default class DescargarExportacion extends DomainAction<EntradaDescargarExportacion, FilaExportacion> {
    readonly nombre = 'exportaciones.descargar'

    protected async handle(input: EntradaDescargarExportacion, t: Transaccion): Promise<FilaExportacion> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        t.fijarEntidad('exportacion', input.exportacion_id)
        const fila = (await t.trx
            .from(TABLA_EXPORTACIONES)
            .where('id', input.exportacion_id)
            .where('empresa_id', empresaId)
            .first()) as FilaExportacion | null
        if (!fila) throw new NoEncontrado('La exportación no existe')
        if (fila.estado !== 'lista' || !fila.ruta) {
            throw new Conflicto(
                `La exportación está ${fila.estado.replace('_', ' ')}: solo se descarga una lista`,
                'exportacion_no_disponible',
                'Exportación no disponible',
            )
        }
        return fila
    }
}
