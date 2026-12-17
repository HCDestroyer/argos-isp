import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { join } from 'node:path'
import {
    columnasDeEncabezado,
    ErrorCsv,
    escribirCsv,
    leerCsvConEncabezado,
    type FilaCsv,
} from '#importacion/csv'
import * as XLSX from 'xlsx'
import { leerHoja, textoDe, tipoDeArchivo } from '#importacion/extractos/hoja'
import {
    COLUMNAS,
    ENTIDADES,
    OPCIONALES,
    normalizarFuente,
    type ArchivoOrigen,
    type Entidad,
    type FilasPorEntidad,
    type FuenteCanonica,
    type ProblemaFila,
} from '#importacion/canonico'
import { FORMATO_PUNTO, type FormatoDecimal, type SeparadorDecimal } from '#importacion/montos'

/**
 * Adaptador de origen `csv`: un directorio con un CSV por entidad en el formato canónico
 * (`COLUMNAS` de `canonico.ts`). Sirve para cualquier sistema que exporte a hoja de cálculo
 * (Excel: "Guardar como → CSV UTF-8"). `generarPlantillas` deja las plantillas vacías con su
 * encabezado, una fila de ejemplo y un LEEME con cada columna.
 *
 * Como el formato del archivo ya es el canónico, este adaptador no traduce nada: lee, avisa de
 * columnas que no conoce (un nombre mal escrito se ignoraría en silencio) y valida.
 */

export const ARCHIVOS: Record<Entidad, string> = {
    routers: 'routers.csv',
    redes: 'redes.csv',
    planes: 'planes.csv',
    clientes: 'clientes.csv',
    servicios: 'servicios.csv',
    facturas: 'facturas.csv',
    saldos: 'saldos.csv',
    pagos: 'pagos.csv',
    promesas: 'promesas.csv',
}

/** Entidades sin las que no hay importación (`routers`, `planes`, `clientes`, `servicios`). */
export const OBLIGATORIAS: readonly Entidad[] = ENTIDADES.filter((e) => !OPCIONALES.includes(e))

/** Un archivo ya leído: su encabezado (en minúsculas) y sus filas con el número de línea. */
export interface TablaLeida {
    columnas: string[]
    filas: FilaCsv[]
}

/** Columnas que la entidad exige siempre (`obligatoria: 'si'` en `COLUMNAS`). */
export function columnasObligatorias(entidad: Entidad): string[] {
    return COLUMNAS[entidad].filter((c) => c.obligatoria === 'si').map((c) => c.nombre)
}

/** Columnas obligatorias que faltan en el encabezado y columnas que el formato no conoce. */
export function revisarColumnas(
    entidad: Entidad,
    columnas: string[],
): { faltantes: string[]; desconocidas: string[] } {
    const conocidas = new Set(COLUMNAS[entidad].map((c) => c.nombre))
    const presentes = new Set(columnas.filter(Boolean))
    return {
        faltantes: columnasObligatorias(entidad).filter((c) => !presentes.has(c)),
        desconocidas: [...presentes].filter((c) => !conocidas.has(c)),
    }
}

/**
 * Lee y valida el directorio. `redes`, `facturas`, `saldos` y `pagos` son opcionales.
 * `decimal`: separador decimal de los montos (por defecto punto en todos los archivos; con
 * `--decimal=coma` o `--decimal=facturas.csv:coma`, coma en todos o en esos).
 */
export async function leerDirectorio(
    directorio: string,
    opciones: { decimal?: FormatoDecimal } = {},
): Promise<FuenteCanonica> {
    const decimal = opciones.decimal ?? FORMATO_PUNTO
    validarDecimal(decimal)
    const tablas: Partial<Record<Entidad, TablaLeida>> = {}
    for (const entidad of ENTIDADES) {
        const archivo = ARCHIVOS[entidad]
        let contenido: string
        try {
            contenido = await readFile(join(directorio, archivo), 'utf8')
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                if (OPCIONALES.includes(entidad)) continue
                throw new Error(
                    `Falta ${archivo} en ${directorio} (plantillas: node ace importar:plantillas <directorio>)`,
                    { cause: error },
                )
            }
            throw error
        }
        try {
            tablas[entidad] = leerCsvConEncabezado(contenido)
        } catch (error) {
            throw new Error(`${archivo}: ${mensajeErrorSeguro(error)}`, { cause: error })
        }
    }
    return fuenteDeTablas(tablas, decimal)
}

/** `--decimal` solo con archivos del formato. */
function validarDecimal(decimal: FormatoDecimal) {
    const conocidos = Object.values(ARCHIVOS)
    const ajenos = Object.keys(decimal.archivos).filter((a) => !conocidos.includes(a))
    if (ajenos.length > 0) {
        throw new Error(
            `--decimal: ${ajenos.join(', ')} no es un archivo del formato (archivos: ${conocidos.join(', ')})`,
        )
    }
}

/**
 * Fuente canónica de los archivos ya leídos (directorio de la consola o archivos subidos al
 * panel): avisa de las columnas desconocidas, valida con `normalizarFuente` y arma el archivo del
 * origen. Cada entidad se reporta con su nombre de plantilla (`facturas.csv`), también si vino de
 * un Excel: así el `--decimal` por archivo, el archivo del origen y la idempotencia son los mismos
 * por consola y por el panel. Falta una entidad obligatoria: error.
 */
export function fuenteDeTablas(
    tablas: Partial<Record<Entidad, TablaLeida>>,
    decimal: FormatoDecimal = FORMATO_PUNTO,
): FuenteCanonica {
    validarDecimal(decimal)
    const faltan = OBLIGATORIAS.filter((e) => !tablas[e])
    if (faltan.length > 0) {
        throw new Error(`Faltan archivos obligatorios: ${faltan.map((e) => ARCHIVOS[e]).join(', ')}`)
    }
    const sinColumnas = ENTIDADES.flatMap((e) => {
        const tabla = tablas[e]
        const { faltantes } = tabla ? revisarColumnas(e, tabla.columnas) : { faltantes: [] }
        return faltantes.length > 0 ? [`${ARCHIVOS[e]} (${faltantes.join(', ')})`] : []
    })
    if (sinColumnas.length > 0) {
        throw new Error(`Faltan columnas obligatorias: ${sinColumnas.join('; ')}`)
    }
    const filas = {} as FilasPorEntidad
    const avisos: ProblemaFila[] = []
    for (const entidad of ENTIDADES) {
        const archivo = ARCHIVOS[entidad]
        const tabla = tablas[entidad]
        filas[entidad] = { origen: archivo, filas: tabla?.filas ?? [] }
        if (!tabla) continue
        avisos.push(...avisosColumnas(entidad, tabla.columnas))
    }
    const fuente = normalizarFuente(filas, { decimal })
    fuente.problemas.unshift(...avisos)
    fuente.archivo = archivoCsv(filas)
    return fuente
}

function avisosColumnas(entidad: Entidad, columnas: string[]): ProblemaFila[] {
    const archivo = ARCHIVOS[entidad]
    const validas = COLUMNAS[entidad].map((c) => c.nombre).join(', ')
    return revisarColumnas(entidad, columnas).desconocidas.map((columna) => ({
        archivo,
        linea: 1,
        id: null,
        mensaje: `columna "${columna}" desconocida; se ignora (columnas válidas: ${validas})`,
        aviso: true,
        columna,
        valor: null,
        motivo: 'columna desconocida; se ignora',
        codigo: 'columna_desconocida' as const,
    }))
}

// ── Archivos subidos al panel: un .csv o .xlsx por entidad ────────────────────────────────────

/** Tope de cada archivo del panel (decisión 5 del PM, 10 dic 2026). */
export const TAMANO_MAXIMO_ARCHIVO_ENTIDAD = 50 * 1024 * 1024

/** Filas máximas que se leen de una hoja de Excel (un CSV no tiene tope de filas). */
export const FILAS_MAXIMAS_EXCEL = 1_000_000

export type FormatoArchivoEntidad = 'csv' | 'xlsx'

export interface ArchivoEntidadLeido extends TablaLeida {
    formato: FormatoArchivoEntidad
    /** hoja leída de un Excel (la que se llama como la entidad o, si no hay, la primera con datos) */
    hoja: string | null
}

/**
 * Lee el archivo de una entidad subido al panel: CSV (UTF-8 o Windows-1252, coma o punto y coma,
 * el mismo lector que la consola) o Excel .xlsx (`extractos/hoja.ts`: la hoja que se llama como la
 * entidad, o la primera con datos; la primera fila con algo es el encabezado; las celdas numéricas
 * se escriben con el separador `decimal` del archivo y las fechas como AAAA-MM-DD). Un .xls (Excel
 * 97) no se acepta: hay que guardarlo como .xlsx o CSV. Error (`ErrorCsv` o `Problema` 422) si no
 * se puede leer.
 */
export function leerArchivoEntidad(
    contenido: Buffer,
    nombre: string,
    entidad: Entidad,
    decimal: SeparadorDecimal = 'punto',
): ArchivoEntidadLeido {
    if (contenido.length === 0) throw new ErrorCsv('El archivo está vacío')
    const tipo = tipoDeArchivo(contenido, nombre)
    if (tipo === 'xls') {
        throw new ErrorCsv('Excel 97-2003 (.xls) no se lee: guárdalo como Excel (.xlsx) o como CSV UTF-8')
    }
    if (tipo === 'csv') return { formato: 'csv', hoja: null, ...leerCsvConEncabezado(textoDe(contenido)) }
    const leida = leerHoja(contenido, nombre, null, {
        maximoBytes: TAMANO_MAXIMO_ARCHIVO_ENTIDAD,
        filasMaximas: FILAS_MAXIMAS_EXCEL,
        columnasMaximas: 200,
        decimal: decimal === 'coma' ? ',' : '.',
        hojasPreferidas: [entidad, ARCHIVOS[entidad].replace(/\.csv$/, '')],
    })
    const inicio = leida.filas.findIndex((f) => f.some((c) => c !== null))
    if (inicio < 0) return { formato: 'xlsx', hoja: leida.hoja, columnas: [], filas: [] }
    const columnas = columnasDeEncabezado(leida.filas[inicio]!)
    const filas: FilaCsv[] = []
    for (let i = inicio + 1; i < leida.filas.length; i++) {
        const celdas = leida.filas[i]!
        if (celdas.every((c) => c === null)) continue
        const sobra = celdas.findIndex((c, j) => c !== null && !columnas[j])
        if (sobra >= 0) {
            throw new ErrorCsv(`Fila ${i + 1}: hay datos en la columna ${sobra + 1}, que no tiene encabezado`)
        }
        const valores: Record<string, string> = {}
        for (const [j, columna] of columnas.entries()) if (columna) valores[columna] = celdas[j] ?? ''
        filas.push({ linea: i + 1, valores })
    }
    return { formato: 'xlsx', hoja: leida.hoja, columnas, filas }
}

/** Revisión de un archivo subido: lo que el panel pinta en su fila de la lista de archivos. */
export interface RevisionArchivoEntidad {
    decimal: SeparadorDecimal
    filas: number
    columnas: string[]
    columnas_faltantes: string[]
    columnas_desconocidas: string[]
    /** filas que no entrarían */
    filas_con_problemas: number
    /** filas que entrarían sin algún dato */
    filas_con_avisos: number
    /** montos ambiguos (`1,250` con punto decimal): ¿el archivo viene con coma decimal? */
    montos_ambiguos: number
    /** los problemas de cada fila (sin los de una columna obligatoria que falta: ya se dice arriba) */
    problemas: ProblemaFila[]
}

/** Revisa un archivo de una entidad con el separador decimal elegido, como lo haría la corrida. */
export function revisarArchivoEntidad(
    entidad: Entidad,
    tabla: TablaLeida,
    decimal: SeparadorDecimal = 'punto',
): RevisionArchivoEntidad {
    const archivo = ARCHIVOS[entidad]
    const { faltantes, desconocidas } = revisarColumnas(entidad, tabla.columnas)
    const filas = Object.fromEntries(
        ENTIDADES.map((e) => [e, { origen: ARCHIVOS[e], filas: e === entidad ? tabla.filas : [] }]),
    ) as FilasPorEntidad
    const { problemas } = normalizarFuente(filas, {
        decimal: { general: 'punto', archivos: { [archivo]: decimal } },
    })
    const deFilas = problemas.filter((p) => !p.columna || !faltantes.includes(p.columna))
    const lineas = (aviso: boolean) => new Set(deFilas.filter((p) => p.aviso === aviso).map((p) => p.linea))
    const omitidas = lineas(false)
    return {
        decimal,
        filas: tabla.filas.length,
        columnas: tabla.columnas.filter(Boolean),
        columnas_faltantes: faltantes,
        columnas_desconocidas: desconocidas,
        filas_con_problemas: omitidas.size,
        filas_con_avisos: [...lineas(true)].filter((l) => !omitidas.has(l)).length,
        montos_ambiguos: deFilas.filter((p) => p.codigo === 'monto_ambiguo').length,
        problemas: [...avisosColumnas(entidad, tabla.columnas), ...deFilas],
    }
}

/**
 * Archivo del origen de un directorio CSV: cada archivo es una tabla y cada fila va a su entidad
 * (redes por línea, saldos por cliente). Las líneas son las del archivo (1 = encabezado).
 */
function archivoCsv(filas: FilasPorEntidad): ArchivoOrigen {
    const vinculos = new Map<string, { entidad: Entidad; id: string }>()
    const tablas: ArchivoOrigen['tablas'] = []
    for (const entidad of ENTIDADES) {
        const { origen, filas: lista } = filas[entidad]
        if (lista.length === 0) continue
        tablas.push({
            tabla: origen,
            columnas: Object.keys(lista[0]!.valores),
            filas: lista.map((f) => f.valores),
            lineas: lista.map((f) => f.linea),
        })
        for (const f of lista) {
            const id =
                entidad === 'redes'
                    ? `L${f.linea}`
                    : entidad === 'saldos'
                      ? (f.valores.cliente_id ?? '').trim()
                      : (f.valores.id ?? '').trim()
            vinculos.set(`${origen}#${f.linea}`, { entidad, id })
        }
    }
    return { tablas, vinculos, notasFila: new Map(), notasTabla: {} }
}

/** Las plantillas: una por entidad (encabezado + una fila de ejemplo) y `LEEME.md`. */
export function contenidoPlantillas(): Array<{ nombre: string; contenido: string }> {
    const archivos = ENTIDADES.map((entidad) => {
        const columnas = COLUMNAS[entidad]
        const ejemplo = Object.fromEntries(columnas.map((c) => [c.nombre, c.ejemplo]))
        return {
            nombre: ARCHIVOS[entidad],
            contenido: escribirCsv(
                columnas.map((c) => c.nombre),
                [ejemplo],
            ),
        }
    })
    return [...archivos, { nombre: 'LEEME.md', contenido: leemePlantillas() }]
}

/**
 * Escribe en `directorio` una plantilla por entidad (encabezado + una fila de ejemplo) y
 * `LEEME.md` con las columnas. Devuelve los archivos escritos. No sobrescribe nada salvo que
 * `sobrescribir` sea true.
 */
export async function generarPlantillas(directorio: string, sobrescribir = false): Promise<string[]> {
    await mkdir(directorio, { recursive: true })
    const escritos: string[] = []
    for (const { nombre, contenido } of contenidoPlantillas()) {
        const ruta = join(directorio, nombre)
        await writeFile(ruta, contenido, { flag: sobrescribir ? 'w' : 'wx' })
        escritos.push(ruta)
    }
    return escritos
}

/** Las mismas plantillas en un .zip (`GET /importacion/plantillas`), sin escribir en disco. */
export function zipPlantillas(): Buffer {
    const zip = XLSX.CFB.utils.cfb_new()
    for (const { nombre, contenido } of contenidoPlantillas()) {
        XLSX.CFB.utils.cfb_add(zip, nombre, Buffer.from(contenido, 'utf8'))
    }
    return XLSX.CFB.write(zip, { fileType: 'zip', type: 'buffer', compression: true }) as Buffer
}

/** Documentación de las plantillas, generada de `COLUMNAS` (la misma que valida). */
export function leemePlantillas(): string {
    const l: string[] = [
        '# Plantillas de importación a ArgosIsp',
        '',
        'Un archivo por entidad. Llena cada uno desde el sistema de origen (exportación a Excel o consultas SQL) y **borra la fila de ejemplo**. Después:',
        '',
        '- **En el panel**: Ajustes › Importar datos › «Otro sistema · Excel o CSV». Elige de qué sistema salen los archivos, súbelos (CSV o Excel .xlsx, hasta 50 MB cada uno; se reconocen por su nombre) y revisa la vista previa antes de importar.',
        '- **Por consola** (solo CSV):',
        '',
        '```sh',
        'pnpm importar --origen=csv --fuente=<este directorio> --sistema=<nombre del sistema> --dry-run --salida=<reporte>',
        '```',
        '',
        '- CSV en UTF-8 (con o sin BOM). Desde Excel: "Guardar como → CSV UTF-8 (delimitado por comas)" o, en el panel, el mismo .xlsx (la hoja que se llama como el archivo, p. ej. «clientes», o la primera con datos). Separador coma o punto y coma.',
        '- La primera fila es el encabezado; los nombres de columna no distinguen mayúsculas y el orden no importa. Una columna que no está en esta lista se ignora con un aviso.',
        '- Los `id` y las referencias (`cliente_id`, `router_id`, `plan_id`, `factura_id`) son los ids del sistema de origen, tal cual: con `--sistema` forman la clave para no importar dos veces lo mismo.',
        '- `routers`, `planes`, `clientes` y `servicios` son obligatorios; `redes`, `facturas`, `saldos`, `pagos` y `promesas` pueden faltar. Si falta un archivo obligatorio o una columna obligatoria no se importa nada; una fila con problemas no entra y el resto sí.',
        '- Dinero con punto decimal y hasta 2 decimales (`1250.50`, `Q 1,250.50`). Una sola coma sin punto (`1,50`, `1,250`) es ambigua: la fila se omite, nunca entra como 0. Con coma decimal (`1250,50`, `1.250,50`), márcalo en el panel para todos o para ese archivo (por consola, `--decimal=coma` o `--decimal=facturas.csv:coma`). Fechas `AAAA-MM-DD` o `DD/MM/AAAA`.',
        '- Saldo de cada cliente: el de `saldos.csv`; si el cliente no está ahí, la suma de lo pendiente de sus facturas.',
        '',
        'Obligatoria: **sí** siempre; *condicional* según otra columna; vacío = puede ir vacía o faltar.',
    ]
    for (const entidad of ENTIDADES) {
        l.push(
            '',
            `## ${ARCHIVOS[entidad]}${OPCIONALES.includes(entidad) ? ' (opcional)' : ''}`,
            '',
            '| Columna | Obligatoria | Qué es | Ejemplo |',
            '| --- | --- | --- | --- |',
        )
        for (const c of COLUMNAS[entidad]) {
            const obligatoria =
                c.obligatoria === 'si' ? '**sí**' : c.obligatoria === 'condicional' ? '*condicional*' : ''
            l.push(
                `| \`${c.nombre}\` | ${obligatoria} | ${c.descripcion.replace(/\|/g, '\\|')} | ${c.ejemplo ? `\`${c.ejemplo}\`` : ''} |`,
            )
        }
    }
    return l.join('\n') + '\n'
}
