import { DomainAction, type Transaccion } from '#shared/domain_action'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { usuarioDelActor } from '#shared/contexto'
import { ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { leerSaldosAFavor } from '#importacion/origenes/wisphub'
import { ErrorCsv } from '#importacion/csv'
import type { Entidad } from '#importacion/canonico'
import type { SeparadorDecimal } from '#importacion/montos'
import type { ArchivoEntidadLeido } from '#importacion/origenes/csv'
import {
    leerArchivoCsv,
    leerDelAlmacenamiento,
    revision,
    TABLA_ARCHIVOS,
    vistaArchivo,
    type FilaArchivo,
    type RevisionArchivo,
    type TipoArchivo,
    type VistaArchivo,
} from '#importacion/corridas'

export interface EntradaSubirArchivo {
    tipo: TipoArchivo
    /** solo `csv`: entidad del formato canónico que trae el archivo */
    entidad?: Entidad | null
    /** solo `csv`: separador decimal con que se revisa (por defecto punto; la corrida elige el suyo) */
    decimal?: SeparadorDecimal | null
    /** nombre con que lo subió la persona (solo para mostrarlo) */
    nombre: string
    /** ya escrito en el almacenamiento compartido (`guardarEnAlmacenamiento`) */
    ruta: string
    tamano: number
    sha256: string
}

/**
 * `importacion.subir_archivo` (`POST /importacion/archivos`, solo admin): registra el volcado SQL
 * (Mikrowisp, SmartISP), el CSV de saldos a favor (WispHub) o el archivo de una entidad del formato
 * canónico (`csv`: .csv o .xlsx, §7.2) que el panel subió al almacenamiento compartido
 * (`contratos/importar-otros.md` §7). El de una entidad se lee aquí (ilegible, sin encabezado o sin
 * filas: `422` en `archivo`), se guardan su encabezado y sus filas, y vuelve con su `revision`
 * (columnas obligatorias que faltan, desconocidas y filas con problemas); una columna obligatoria
 * que falta no impide subirlo: lo impide la corrida. El de saldos a favor se revisa: sin las columnas
 * `cliente_id` (o `id_servicio`) y `saldo_a_favor` (o `saldo`), o sin filas, `422` en `archivo`; los
 * problemas fila por fila salen en el reporte (`errores_csv`). Un archivo sirve para la vista previa
 * y para la importación real. Sin evento: solo lo lee la corrida.
 */
export type SalidaSubirArchivo = VistaArchivo & { revision: RevisionArchivo | null }

export default class SubirArchivo extends DomainAction<EntradaSubirArchivo, SalidaSubirArchivo> {
    readonly nombre = 'importacion.subir_archivo'

    protected async handle(input: EntradaSubirArchivo, t: Transaccion): Promise<SalidaSubirArchivo> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        const csv = input.tipo === 'csv'
        if (csv !== Boolean(input.entidad)) {
            throw new ValidacionFallida([
                csv
                    ? { field: 'entidad', rule: 'required', message: 'Di qué entidad trae el archivo' }
                    : { field: 'entidad', rule: 'tipo', message: 'Solo aplica a tipo=csv' },
            ])
        }
        let leido: ArchivoEntidadLeido | null = null
        if (csv) {
            try {
                leido = await leerArchivoCsv({ ...input, entidad: input.entidad! }, input.decimal ?? 'punto')
            } catch (error) {
                if (!(error instanceof ErrorCsv)) throw error
                throw new ValidacionFallida([{ field: 'archivo', rule: 'csv', message: error.message }])
            }
            if (leido.columnas.filter(Boolean).length === 0) {
                throw new ValidacionFallida([
                    { field: 'archivo', rule: 'csv', message: 'El archivo no trae encabezado' },
                ])
            }
            if (leido.filas.length === 0) {
                throw new ValidacionFallida([
                    {
                        field: 'archivo',
                        rule: 'csv',
                        message: 'El archivo no trae filas (solo el encabezado)',
                    },
                ])
            }
        }
        if (input.tipo === 'saldos_a_favor') {
            let filas = 0
            try {
                filas = leerSaldosAFavor(await leerDelAlmacenamiento(input.ruta)).length
            } catch (error) {
                throw new ValidacionFallida([
                    { field: 'archivo', rule: 'csv', message: mensajeErrorSeguro(error) },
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
                entidad: csv ? input.entidad : null,
                formato: leido?.formato ?? null,
                hoja: leido?.hoja ?? null,
                columnas: leido ? leido.columnas.filter(Boolean) : null,
                filas: leido?.filas.length ?? null,
            })
            .returning('*')) as FilaArchivo[]
        t.fijarEntidad('archivo_importacion', Number(fila!.id))
        return {
            ...vistaArchivo(fila!),
            revision: leido ? revision(input.entidad!, leido, input.decimal ?? 'punto') : null,
        }
    }
}
