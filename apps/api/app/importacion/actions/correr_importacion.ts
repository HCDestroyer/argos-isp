import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, Problema, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { leerConexion } from '#importacion/conexiones'
import { leerArchivo, TABLA_CORRIDAS, type FilaCorrida, type OrigenPanel } from '#importacion/corridas'
import { ENTIDADES, type Entidad } from '#importacion/canonico'
import type { FormatoDecimal, SeparadorDecimal } from '#importacion/montos'
import { ARCHIVOS, OBLIGATORIAS, revisarColumnas } from '#importacion/origenes/csv'

export interface EntradaCorrerImportacion {
    origen: OrigenPanel
    /** vista previa: todo en una transacción que se revierte (`--dry-run`) */
    en_seco: boolean
    /** WispHub: primer día de facturas (AAAA-MM-DD) */
    desde?: string | null
    /** WispHub: prefijo para inferir las redes IPv4 (16 a 30); null = usar las de ArgosIsp */
    inferir_redes?: number | null
    /** importación real aunque haya routers que dejarían servicios sin clave PPPoE (§5) */
    aceptar_claves_nuevas?: boolean
    /** Mikrowisp y SmartISP: el volcado subido (`POST /importacion/archivos`) */
    volcado_id?: number | null
    /** WispHub: el CSV de saldos a favor subido (opcional) */
    saldos_a_favor_id?: number | null
    /** `csv`: sistema que exportó los archivos (`[a-z0-9_]`), la clave de idempotencia */
    sistema?: string | null
    /** `csv`: el nombre como lo escribió la persona («Gestión Pro»), solo para mostrar */
    sistema_nombre?: string | null
    /** `csv`: el archivo subido (`tipo=csv`) de cada entidad */
    archivos?: Partial<Record<Entidad, number | null | undefined>> | null
    /** `csv`: separador decimal general (punto por defecto) y por archivo (`facturas.csv`) */
    decimal?: {
        general?: SeparadorDecimal | null
        archivos?: Partial<Record<string, SeparadorDecimal | null | undefined>> | null
    } | null
}

export interface SalidaCorrerImportacion {
    id: number
    estado: 'en_cola'
}

/**
 * `importacion.correr` (`POST /importacion/corridas`, solo admin; `contratos/importar-otros.md` §7):
 * pide una corrida del importador en la empresa activa (vista previa con `en_seco` o real). La deja
 * `en_cola` y la ruta la encola en BullMQ (`importacion-worker`), que la corre con lock. Una sola
 * corrida en cola o corriendo por empresa (`409 importacion_en_curso`).
 *
 * - Mikrowisp y SmartISP piden `volcado_id`; WispHub, la conexión guardada (`409
 *   wisphub_sin_conexion`) y admite `desde`, `inferir_redes` y `saldos_a_favor_id`.
 * - `csv` («Otro sistema · Excel o CSV», §7.2) pide `sistema` (la clave de idempotencia) y
 *   `archivos` (entidad → archivo subido con `tipo=csv`), y admite `sistema_nombre` y `decimal`
 *   (general y por archivo, como `--decimal`). Si falta un archivo obligatorio o una columna
 *   obligatoria (del encabezado guardado al subir): `422 importacion_incompleta` con un error por
 *   archivo en `archivos.<entidad>`, y no se guarda nada. Las filas con problemas no la detienen.
 * - Los archivos deben ser de la empresa activa y del tipo que toca (`422`).
 * - **Nunca cambia el modo del router** (`radius` o `api`): no hay opción para eso; lo elige el
 *   administrador por router (respuesta del PM).
 */
export default class CorrerImportacion extends DomainAction<
    EntradaCorrerImportacion,
    SalidaCorrerImportacion
> {
    readonly nombre = 'importacion.correr'

    protected async handle(
        input: EntradaCorrerImportacion,
        t: Transaccion,
    ): Promise<SalidaCorrerImportacion> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?), ?::int)', [TABLA_CORRIDAS, empresaId])

        const errores: ErrorCampo[] = []
        const wisphub = input.origen === 'wisphub'
        const csv = input.origen === 'csv'
        if (csv) {
            if (input.volcado_id !== undefined && input.volcado_id !== null) {
                errores.push({
                    field: 'volcado_id',
                    rule: 'origen',
                    message: 'Con csv van los archivos por entidad',
                })
            }
            if (!input.sistema) {
                errores.push({
                    field: 'sistema',
                    rule: 'required',
                    message: 'Di de qué sistema salen los archivos (Mikrowisp, SmartISP, WispHub u otro)',
                })
            }
        } else {
            for (const campo of ['archivos', 'decimal', 'sistema_nombre'] as const) {
                if (input[campo] !== undefined && input[campo] !== null) {
                    errores.push({ field: campo, rule: 'origen', message: 'Solo aplica a origen csv' })
                }
            }
            if (input.sistema && input.sistema !== input.origen) {
                errores.push({
                    field: 'sistema',
                    rule: 'origen',
                    message: `Con ${input.origen} el sistema es ${input.origen}`,
                })
            }
        }
        if (!wisphub) {
            for (const campo of ['desde', 'inferir_redes', 'saldos_a_favor_id'] as const) {
                if (input[campo] !== undefined && input[campo] !== null) {
                    errores.push({ field: campo, rule: 'origen', message: 'Solo aplica a WispHub' })
                }
            }
        } else if (input.volcado_id !== undefined && input.volcado_id !== null) {
            errores.push({
                field: 'volcado_id',
                rule: 'origen',
                message: 'WispHub se lee de su API, sin volcado',
            })
        }
        const exigirArchivo = async (campo: 'volcado_id' | 'saldos_a_favor_id', tipo: string) => {
            const id = input[campo]
            if (id === undefined || id === null) return
            const archivo = await leerArchivo(id, t.trx)
            if (!archivo || Number(archivo.empresa_id) !== empresaId) {
                errores.push({
                    field: campo,
                    rule: 'existe',
                    message: 'El archivo no existe en esta empresa',
                })
            } else if (archivo.tipo !== tipo) {
                errores.push({
                    field: campo,
                    rule: 'tipo',
                    message: `El archivo no es un ${tipo.replaceAll('_', ' ')}`,
                })
            }
        }
        const volcado = !wisphub && !csv
        if (volcado && (input.volcado_id === undefined || input.volcado_id === null)) {
            errores.push({ field: 'volcado_id', rule: 'required', message: 'Sube el volcado SQL del origen' })
        }
        if (volcado) await exigirArchivo('volcado_id', 'volcado')
        if (wisphub) await exigirArchivo('saldos_a_favor_id', 'saldos_a_favor')
        const archivos: Partial<Record<Entidad, number>> = {}
        const incompletos: ErrorCampo[] = []
        if (csv) {
            for (const entidad of ENTIDADES) {
                const id = input.archivos?.[entidad]
                if (id === undefined || id === null) {
                    if (OBLIGATORIAS.includes(entidad)) {
                        incompletos.push({
                            field: `archivos.${entidad}`,
                            rule: 'required',
                            message: `Falta ${ARCHIVOS[entidad]} (obligatorio)`,
                        })
                    }
                    continue
                }
                const archivo = await leerArchivo(id, t.trx)
                if (!archivo || Number(archivo.empresa_id) !== empresaId) {
                    errores.push({
                        field: `archivos.${entidad}`,
                        rule: 'existe',
                        message: 'El archivo no existe en esta empresa',
                    })
                } else if (archivo.tipo !== 'csv' || archivo.entidad !== entidad) {
                    errores.push({
                        field: `archivos.${entidad}`,
                        rule: 'tipo',
                        message: `El archivo no se subió como ${ARCHIVOS[entidad]}`,
                    })
                } else {
                    archivos[entidad] = Number(archivo.id)
                    const { faltantes } = revisarColumnas(entidad, archivo.columnas ?? [])
                    if (faltantes.length > 0) {
                        incompletos.push({
                            field: `archivos.${entidad}`,
                            rule: 'columnas',
                            message: `Faltan columnas obligatorias en ${ARCHIVOS[entidad]}: ${faltantes.join(', ')}`,
                        })
                    }
                }
            }
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)
        if (incompletos.length > 0) {
            throw new Problema(
                422,
                'importacion_incompleta',
                'Faltan archivos o columnas obligatorias',
                'No se importa nada mientras falte un archivo o una columna obligatoria: súbelos y vuelve a intentar',
                incompletos,
            )
        }

        if (wisphub && !(await leerConexion(t.trx, empresaId, 'wisphub'))) {
            throw new Problema(
                409,
                'wisphub_sin_conexion',
                'Sin conexión a WispHub',
                'Guarda la URL y la clave de API de WispHub antes de importar',
            )
        }
        const activa = (await t.trx
            .from(TABLA_CORRIDAS)
            .where('empresa_id', empresaId)
            .whereIn('estado', ['en_cola', 'corriendo'])
            .select('id')
            .first()) as { id: number } | null
        if (activa) {
            throw new Conflicto(
                `La corrida ${activa.id} de esta empresa todavía no termina: espera a que termine`,
                'importacion_en_curso',
                'Hay una importación en curso',
            )
        }

        const [fila] = (await t.trx
            .knexQuery()
            .table(TABLA_CORRIDAS)
            .insert({
                empresa_id: empresaId,
                origen: input.origen,
                en_seco: input.en_seco,
                desde: wisphub ? (input.desde ?? null) : null,
                inferir_redes: wisphub ? (input.inferir_redes ?? null) : null,
                aceptar_claves_nuevas: input.aceptar_claves_nuevas === true,
                volcado_id: volcado ? input.volcado_id : null,
                saldos_a_favor_id: wisphub ? (input.saldos_a_favor_id ?? null) : null,
                sistema: csv ? input.sistema : input.origen,
                sistema_nombre: csv ? input.sistema_nombre?.trim() || null : null,
                archivos: csv ? JSON.stringify(archivos) : null,
                decimales: csv ? JSON.stringify(decimales(input.decimal)) : null,
                estado: 'en_cola',
                creada_por: usuarioDelActor(t.ctx.actor),
                request_id: t.ctx.requestId,
            })
            .returning('*')) as FilaCorrida[]
        const id = Number(fila!.id)
        t.fijarEntidad('corrida_importacion', id)
        return { id, estado: 'en_cola' }
    }
}

/** El separador decimal de la corrida, sin los archivos que quedan como el general. */
function decimales(d: EntradaCorrerImportacion['decimal']): FormatoDecimal {
    const general = d?.general ?? 'punto'
    const archivos: Record<string, SeparadorDecimal> = {}
    for (const [archivo, sep] of Object.entries(d?.archivos ?? {})) {
        if (sep && sep !== general) archivos[archivo] = sep
    }
    return { general, archivos }
}
