import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { leerSaldosAFavor } from '#importacion/origenes/wisphub'
import {
    leerDelAlmacenamiento,
    TABLA_ARCHIVOS,
    vistaArchivo,
    type FilaArchivo,
    type TipoArchivo,
    type VistaArchivo,
} from '#importacion/corridas'

export interface EntradaSubirArchivo {
    tipo: TipoArchivo
    /** nombre con que lo subió la persona (solo para mostrarlo) */
    nombre: string
    /** ya escrito en el almacenamiento compartido (`guardarEnAlmacenamiento`) */
    ruta: string
    tamano: number
    sha256: string
}

/**
 * `importacion.subir_archivo` (`POST /importacion/archivos`, solo admin): registra el volcado SQL
 * (Mikrowisp, SmartISP) o el CSV de saldos a favor (WispHub) que el panel subió al almacenamiento
 * compartido (`contratos/importar-otros.md` §7). El CSV se revisa aquí: sin las columnas
 * `cliente_id` (o `id_servicio`) y `saldo_a_favor` (o `saldo`), o sin filas, `422` en `archivo`; los
 * problemas fila por fila salen en el reporte (`errores_csv`). Un archivo sirve para la vista previa
 * y para la importación real. Sin evento: solo lo lee la corrida.
 */
export default class SubirArchivo extends DomainAction<EntradaSubirArchivo, VistaArchivo> {
    readonly nombre = 'importacion.subir_archivo'

    protected async handle(input: EntradaSubirArchivo, t: Transaccion): Promise<VistaArchivo> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        if (input.tipo === 'saldos_a_favor') {
            let filas = 0
            try {
                filas = leerSaldosAFavor(await leerDelAlmacenamiento(input.ruta)).length
            } catch (error) {
                throw new ValidacionFallida([
                    { field: 'archivo', rule: 'csv', message: (error as Error).message },
                ])
            }
            if (filas === 0) {
                throw new ValidacionFallida([
                    { field: 'archivo', rule: 'csv', message: 'El CSV de saldos a favor no trae filas' },
                ])
            }
        }
        const [fila] = (await t.trx
            .knexQuery()
            .table(TABLA_ARCHIVOS)
            .insert({
                empresa_id: empresaId,
                tipo: input.tipo,
                nombre: input.nombre.slice(0, 255),
                ruta: input.ruta,
                tamano: input.tamano,
                sha256: input.sha256,
                subido_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('*')) as FilaArchivo[]
        t.fijarEntidad('archivo_importacion', Number(fila!.id))
        return vistaArchivo(fila!)
    }
}
