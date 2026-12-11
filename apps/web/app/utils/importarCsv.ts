import type { Problem, Schema, paths } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * «Otro sistema · Excel o CSV» de Importar (tableros `Pend1210ImportarCsv*`, aprobados por el PM el
 * 10 dic 2026; `contratos/importar-otros.md` §7.2): las 9 entidades con su archivo, el sistema de
 * origen (la clave que evita duplicar), el estado de cada archivo subido, lo que detiene la vista
 * previa (solo un archivo o una columna obligatoria que falta) y los problemas de formato.
 */
type Corrida = Schema<'CorridaImportacion'>
type Resultado = Schema<'ResultadoImportacion'>
export type ArchivoCsvRevisado = Schema<'ArchivoImportacionRevisado'>
export type ProblemaFormato = Schema<'ProblemaFormatoImportacion'>
export type FilaPorArchivo = Resultado['por_archivo'][number]
export type EntidadCsv = NonNullable<Schema<'ArchivoImportacion'>['entidad']>
export type DecimalCsv = NonNullable<paths['/api/v1/importacion/archivos']['post']['parameters']['query']['decimal']>
type PedidoCorrida = paths['/api/v1/importacion/corridas']['post']['requestBody']['content']['application/json']
export type ArchivoPlantilla = keyof NonNullable<Corrida['decimal']>['archivos']

/** Tope por archivo (respuesta 5 del PM): la API responde 413 `archivo_muy_grande` pasado este tamaño. */
export const MAXIMO_MB_CSV = 50

export interface EntidadArchivo {
    entidad: EntidadCsv
    titulo: string
    archivo: ArchivoPlantilla
    obligatorio: boolean
    icono: string
    /** Opcionales: qué pasa si no se sube (tablero, fila «Sin subir»). */
    siFalta: string | null
}

/** Las 9 entidades en el orden de las plantillas; routers, planes, clientes y servicios son obligatorias. */
export const ENTIDADES_CSV: readonly EntidadArchivo[] = [
    { entidad: 'routers', titulo: 'Routers', archivo: 'routers.csv', obligatorio: true, icono: 'i-lucide-server', siFalta: null },
    { entidad: 'redes', titulo: 'Redes', archivo: 'redes.csv', obligatorio: false, icono: 'i-lucide-network', siFalta: 'Si falta, se usan las redes que cada router ya tiene en Argos.' },
    { entidad: 'planes', titulo: 'Planes', archivo: 'planes.csv', obligatorio: true, icono: 'i-lucide-gauge', siFalta: null },
    { entidad: 'clientes', titulo: 'Clientes', archivo: 'clientes.csv', obligatorio: true, icono: 'i-lucide-users', siFalta: null },
    { entidad: 'servicios', titulo: 'Servicios', archivo: 'servicios.csv', obligatorio: true, icono: 'i-lucide-wifi', siFalta: null },
    { entidad: 'facturas', titulo: 'Facturas', archivo: 'facturas.csv', obligatorio: false, icono: 'i-lucide-receipt', siFalta: 'Si falta, no entra historial ni deuda.' },
    { entidad: 'saldos', titulo: 'Saldos', archivo: 'saldos.csv', obligatorio: false, icono: 'i-lucide-wallet', siFalta: 'Si falta, el saldo es el pendiente de sus facturas.' },
    { entidad: 'pagos', titulo: 'Pagos', archivo: 'pagos.csv', obligatorio: false, icono: 'i-lucide-banknote', siFalta: 'Si falta, lo pagado sale de la columna «pagado» de facturas.' },
    { entidad: 'promesas', titulo: 'Promesas', archivo: 'promesas.csv', obligatorio: false, icono: 'i-lucide-calendar-clock', siFalta: 'Si falta, no entran promesas de pago.' },
]

export function entidadCsv(entidad: EntidadCsv): EntidadArchivo {
    return ENTIDADES_CSV.find(e => e.entidad === entidad) ?? ENTIDADES_CSV[0]!
}

/** De qué sistema salen los archivos (respuesta 2 del PM). «Otro» lleva su nombre. */
export type SistemaElegido = 'mikrowisp' | 'smartisp' | 'wisphub' | 'otro'
export const SISTEMAS_CSV: { value: SistemaElegido, label: string, icon: string }[] = [
    { value: 'mikrowisp', label: 'Mikrowisp', icon: 'i-lucide-database' },
    { value: 'smartisp', label: 'SmartISP', icon: 'i-lucide-database' },
    { value: 'wisphub', label: 'WispHub', icon: 'i-lucide-cloud' },
    { value: 'otro', label: 'Otro sistema', icon: 'i-lucide-file' },
]

/** «Gestión Pro» → `gestion_pro` (`^[a-z0-9_]{1,40}$`, la clave de idempotencia de la API). */
export function claveSistema(nombre: string): string {
    return nombre
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40)
        .replace(/_+$/g, '')
}

/** La clave del sistema que se manda (null mientras «Otro» no tenga nombre). */
export function sistemaDe(elegido: SistemaElegido, nombreOtro: string): string | null {
    if (elegido !== 'otro') {
        return elegido
    }
    const clave = claveSistema(nombreOtro)
    return clave || null
}

/** Nombre para mostrar de una corrida: en csv, el sistema que exportó los archivos. */
export function nombreSistemaCorrida(corrida: Pick<Corrida, 'origen'> & Partial<Pick<Corrida, 'sistema' | 'sistema_nombre'>>): string {
    if (corrida.origen !== 'csv') {
        return NOMBRE_ORIGEN[corrida.origen]
    }
    if (corrida.sistema_nombre) {
        return corrida.sistema_nombre
    }
    const conocido = SISTEMAS_CSV.find(s => s.value === corrida.sistema)
    return conocido?.label ?? corrida.sistema ?? 'Excel o CSV'
}

/**
 * Aviso «Ya importaste de “Gestión Pro” el 2 dic (corrida #5)…» con `GET /importacion/sistemas`. Sin
 * `ultima_importacion` e `importado`, entró por consola. Null si es la primera vez.
 */
export function avisoSistemaUsado(sistemas: readonly Schema<'SistemaImportacion'>[], sistema: string | null, nombreEscrito: string | null): string | null {
    if (!sistema) {
        return null
    }
    const usado = sistemas.find(s => s.sistema === sistema)
    if (!usado || (!usado.importado && !usado.ultima_importacion)) {
        return null
    }
    const nombre = usado.nombre ?? nombreEscrito ?? SISTEMAS_CSV.find(s => s.value === sistema)?.label ?? sistema
    const cuando = usado.ultima_importacion
        ? `el ${formatearFechaCorta(usado.ultima_importacion.terminada_en)} (corrida #${usado.ultima_importacion.corrida_id})`
        : 'por consola'
    return `Ya importaste de «${nombre}» ${cuando}.`
}

/**
 * Reconoce la entidad por el nombre del archivo soltado: `clientes.csv`, `Facturas.xlsx`, `pagos (2).csv`.
 * La extensión no decide: un `pagos.xls` va a su fila y la API responde el 422 que se ve ahí.
 */
export function entidadPorNombre(nombre: string): EntidadCsv | null {
    const base = nombre.toLowerCase().replace(/\.[a-z0-9]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    return ENTIDADES_CSV.find(e => base === e.entidad || base.startsWith(`${e.entidad} `) || base.startsWith(`${e.entidad}_`) || base.startsWith(`${e.entidad}-`) || base.startsWith(`${e.entidad}(`))?.entidad ?? null
}

/** El archivo de una fila mientras se sube, ya revisado o con el error de la API. */
export interface ArchivoFila {
    archivo: ArchivoCsvRevisado | null
    /** El que se eligió (para «Reintentar» sin volver a elegirlo). */
    local: File | null
    subiendo: boolean
    problema: Problem | null
}

export type ClaveEstadoArchivo = 'listo' | 'aviso' | 'faltan_columnas' | 'filas_problemas' | 'subiendo' | 'sin_subir' | 'falta' | 'error'

/** Estado de la fila (tablero, columna «Estado»), con ícono, texto y color. */
export function estadoArchivoCsv(entidad: EntidadArchivo, fila: ArchivoFila | undefined): { clave: ClaveEstadoArchivo, label: string, labelCorto: string, color: BadgeProps['color'], icon: string } {
    if (fila?.subiendo) {
        return { clave: 'subiendo', label: 'Subiendo', labelCorto: 'Subiendo', color: 'info', icon: 'i-lucide-refresh-cw' }
    }
    if (fila?.problema) {
        return fila.archivo
            ? { clave: 'error', label: 'No se revisó', labelCorto: 'No se revisó', color: 'error', icon: 'i-lucide-circle-x' }
            : { clave: 'error', label: 'No se subió', labelCorto: 'No se subió', color: 'error', icon: 'i-lucide-circle-x' }
    }
    const revision = fila?.archivo?.revision
    if (!fila?.archivo || !revision) {
        return entidad.obligatorio
            ? { clave: 'falta', label: 'Falta · obligatorio', labelCorto: 'Falta', color: 'error', icon: 'i-lucide-circle-x' }
            : { clave: 'sin_subir', label: 'Sin subir', labelCorto: 'Sin subir', color: 'neutral', icon: 'i-lucide-minus' }
    }
    if (revision.columnas_faltantes.length) {
        return { clave: 'faltan_columnas', label: 'Faltan columnas', labelCorto: 'Faltan columnas', color: 'error', icon: 'i-lucide-circle-x' }
    }
    if (revision.filas_con_problemas > 0) {
        return { clave: 'filas_problemas', label: 'Filas con problemas', labelCorto: 'Con problemas', color: 'warning', icon: 'i-lucide-triangle-alert' }
    }
    if (revision.columnas_desconocidas.length || revision.filas_con_avisos > 0) {
        return { clave: 'aviso', label: 'Listo con aviso', labelCorto: 'Con aviso', color: 'info', icon: 'i-lucide-info' }
    }
    return { clave: 'listo', label: 'Listo', labelCorto: 'Listo', color: 'success', icon: 'i-lucide-check' }
}

/** El mensaje del campo `archivo` (422) o el detalle (413 «pasa del máximo de 50 MB»). */
export function mensajeProblemaArchivo(problema: Problem): string {
    const campo = problema.errors?.find(e => e.field === 'archivo' || e.field === 'entidad')
    return campo?.message ?? problema.detail ?? problema.title
}

const lista = (valores: readonly string[]) => valores.map(v => `«${v}»`).join(', ')

/** El renglón de debajo del nombre del archivo: filas, Excel y su hoja, lo que falta o lo que se ignora. */
export function detalleArchivoCsv(entidad: EntidadArchivo, fila: ArchivoFila | undefined): string {
    if (fila?.subiendo) {
        return `Subiendo ${fila.local?.name ?? entidad.archivo}…`
    }
    if (fila?.problema) {
        return mensajeProblemaArchivo(fila.problema)
    }
    const archivo = fila?.archivo
    const revision = archivo?.revision
    if (!archivo || !revision) {
        return entidad.siFalta ?? 'Arrastra el archivo o súbelo'
    }
    const partes = [`${formatearEntero(revision.filas)} filas`]
    if (archivo.formato === 'xlsx') {
        partes.push(archivo.hoja ? `Excel, hoja «${archivo.hoja}»` : 'Excel')
    }
    if (revision.columnas_faltantes.length) {
        const conocidas = revision.columnas_desconocidas.length ? ` (trae ${lista(revision.columnas_desconocidas)}, que no se conoce${revision.columnas_desconocidas.length > 1 ? 'n' : ''})` : ''
        return `Falta${revision.columnas_faltantes.length > 1 ? 'n las columnas' : ' la columna'} ${lista(revision.columnas_faltantes)}${conocidas}`
    }
    if (revision.montos_ambiguos > 0) {
        const otro = revision.decimal === 'punto' ? '«1,250»' : '«1.250»'
        partes.push(`${formatearEntero(revision.montos_ambiguos)} montos ambiguos como ${otro}: ¿viene con ${revision.decimal === 'punto' ? 'coma' : 'punto'} decimal?`)
    }
    else if (revision.filas_con_problemas > 0) {
        partes.push(`${formatearEntero(revision.filas_con_problemas)} con problemas (no entran)`)
    }
    if (revision.columnas_desconocidas.length) {
        partes.push(`columna${revision.columnas_desconocidas.length > 1 ? 's' : ''} ${lista(revision.columnas_desconocidas)} desconocida${revision.columnas_desconocidas.length > 1 ? 's' : ''}: se ignora${revision.columnas_desconocidas.length > 1 ? 'n' : ''}`)
    }
    if (revision.filas_con_avisos > 0) {
        partes.push(`${formatearEntero(revision.filas_con_avisos)} entran sin un dato`)
    }
    return partes.join(' · ')
}

/**
 * Por qué «Ver la vista previa» está deshabilitado (respuesta 3 del PM: solo detiene un archivo o una
 * columna obligatoria que falta; las filas con problemas no). Null si se puede.
 */
export function motivoVistaBloqueada(sistema: string | null, filas: Partial<Record<EntidadCsv, ArchivoFila>>): string | null {
    const subiendo = ENTIDADES_CSV.filter(e => filas[e.entidad]?.subiendo)
    if (subiendo.length) {
        return `Esperando que termine de subir ${subiendo.map(e => e.archivo).join(', ')}.`
    }
    const faltan = ENTIDADES_CSV.filter(e => e.obligatorio && !filas[e.entidad]?.archivo)
    if (faltan.length === ENTIDADES_CSV.filter(e => e.obligatorio).length) {
        return 'Sube al menos routers, planes, clientes y servicios.'
    }
    if (faltan.length) {
        return faltan.length > 1
            ? `Faltan ${faltan.map(e => e.archivo).join(', ')}: son obligatorios.`
            : `Falta ${faltan[0]!.archivo}: es obligatorio.`
    }
    for (const e of ENTIDADES_CSV) {
        const faltantes = filas[e.entidad]?.archivo?.revision?.columnas_faltantes ?? []
        if (faltantes.length) {
            return `Falta${faltantes.length > 1 ? 'n las columnas' : ' la columna'} ${lista(faltantes)} en ${e.archivo}. Las filas con problemas no detienen: se ven en la vista previa.`
        }
    }
    if (!sistema) {
        return 'Escribe el nombre del sistema de donde salen los archivos.'
    }
    return null
}

/** El decimal de un archivo: el suyo o el general. */
export function decimalDe(entidad: EntidadCsv, general: DecimalCsv, propios: Partial<Record<EntidadCsv, DecimalCsv>>): DecimalCsv {
    return propios[entidad] ?? general
}

/** `POST /importacion/corridas` con `origen: csv` (en seco o real). */
export function pedidoCsv(datos: {
    enSeco: boolean
    sistema: string
    sistemaNombre: string | null
    filas: Partial<Record<EntidadCsv, ArchivoFila>>
    general: DecimalCsv
    propios: Partial<Record<EntidadCsv, DecimalCsv>>
    aceptarClavesNuevas: boolean
}): PedidoCorrida {
    const archivos: Partial<Record<EntidadCsv, number>> = {}
    const porArchivo: Partial<Record<ArchivoPlantilla, DecimalCsv>> = {}
    for (const e of ENTIDADES_CSV) {
        const archivo = datos.filas[e.entidad]?.archivo
        if (!archivo) {
            continue
        }
        archivos[e.entidad] = archivo.id
        const propio = datos.propios[e.entidad]
        if (propio && propio !== datos.general) {
            porArchivo[e.archivo] = propio
        }
    }
    return {
        origen: 'csv',
        en_seco: datos.enSeco,
        sistema: datos.sistema,
        sistema_nombre: datos.sistemaNombre,
        archivos,
        decimal: { general: datos.general, archivos: porArchivo },
        aceptar_claves_nuevas: !datos.enSeco && datos.aceptarClavesNuevas,
    }
}

/** El `importacion_incompleta` o el 422 de un archivo, para la fila de cada entidad (`archivos.<entidad>`). */
export function erroresPorEntidad(problema: Problem | null): Partial<Record<EntidadCsv, string>> {
    const errores: Partial<Record<EntidadCsv, string>> = {}
    for (const e of problema?.errors ?? []) {
        const entidad = /^archivos\.([a-z]+)$/.exec(e.field ?? '')?.[1]
        const conocida = ENTIDADES_CSV.find(x => x.entidad === entidad)
        if (conocida) {
            errores[conocida.entidad] = e.rule === 'required' ? `Falta ${conocida.archivo}: es obligatorio` : e.message
        }
    }
    return errores
}

/* Vista previa: problemas de formato y resumen por archivo. */

export type FiltroProblemas = 'todos' | 'no_entran' | 'sin_dato'

/** Filas distintas (archivo + línea): una fila con dos problemas cuenta una vez. */
export function contarFilasProblemas(problemas: readonly ProblemaFormato[]): { noEntran: number, sinDato: number } {
    const omitidas = new Set<string>()
    const conAviso = new Set<string>()
    for (const p of problemas) {
        if (p.codigo === 'columna_desconocida') {
            continue
        }
        const clave = `${p.archivo}:${p.linea}`
        if (p.omitida) {
            omitidas.add(clave)
        }
        else {
            conAviso.add(clave)
        }
    }
    for (const clave of omitidas) {
        conAviso.delete(clave)
    }
    return { noEntran: omitidas.size, sinDato: conAviso.size }
}

export function filtrarProblemas(problemas: readonly ProblemaFormato[], filtro: FiltroProblemas, archivo: string | null): ProblemaFormato[] {
    return problemas.filter(p => (filtro === 'todos' || (filtro === 'no_entran') === p.omitida) && (!archivo || p.archivo === archivo))
}

export function quePasaProblema(problema: Pick<ProblemaFormato, 'omitida'>): { label: string, color: BadgeProps['color'], icon: string } {
    return problema.omitida
        ? { label: 'No entra', color: 'error', icon: 'i-lucide-circle-x' }
        : { label: 'Entra sin el dato', color: 'warning', icon: 'i-lucide-minus' }
}

/** «Fila 214» (1 = encabezado). */
export function textoFila(problema: Pick<ProblemaFormato, 'linea'>): string {
    return problema.linea <= 1 ? 'Encabezado' : `Fila ${formatearEntero(problema.linea)}`
}

/** «Descargar la lista (CSV)» con los problemas del detalle de la corrida. */
export function filasProblemasFormato(problemas: readonly ProblemaFormato[]): string[][] {
    return [
        ['Archivo', 'Fila', 'Id en el origen', 'Columna', 'Valor', 'Por qué', 'Qué pasa'],
        ...problemas.map(p => [p.archivo, String(p.linea), p.id_origen ?? '', p.columna ?? '', p.valor ?? '', p.motivo, quePasaProblema(p).label]),
    ]
}

export interface FilaResumenArchivo {
    entidad: EntidadArchivo
    fila: FilaPorArchivo | null
    nota: string
    estado: { label: string, color: BadgeProps['color'], icon: string }
}

/** Resumen por archivo (tablero `Pend1210ImportarCsvRevisar`, pestaña Resumen): las 9 entidades. */
export function resumenPorArchivo(resultado: Pick<Resultado, 'por_archivo'>): FilaResumenArchivo[] {
    return ENTIDADES_CSV.map((entidad) => {
        const fila = resultado.por_archivo.find(f => f.entidad === entidad.entidad) ?? null
        if (!fila) {
            return {
                entidad,
                fila: null,
                nota: entidad.obligatorio ? `Falta ${entidad.archivo}` : `No subiste ${entidad.archivo}${entidad.entidad === 'redes' ? ': se usan las de cada router en Argos' : ''}`,
                estado: { label: 'No aplica', color: 'neutral', icon: 'i-lucide-minus' },
            }
        }
        const partes: string[] = []
        if (fila.con_problemas) {
            partes.push(`${formatearEntero(fila.con_problemas)} con problemas de formato: no entran (nunca como 0)`)
        }
        const otrasOmitidas = fila.omitidas - fila.con_problemas
        if (otrasOmitidas > 0) {
            partes.push(`${formatearEntero(otrasOmitidas)} se omiten`)
        }
        if (fila.existentes) {
            partes.push(`${formatearEntero(fila.existentes)} ya existían`)
        }
        if (fila.con_avisos) {
            partes.push(`${formatearEntero(fila.con_avisos)} entran sin un dato`)
        }
        if (fila.solo_archivo) {
            partes.push(`${formatearEntero(fila.solo_archivo)} solo como archivo`)
        }
        if (fila.al_saldo) {
            partes.push(`${formatearEntero(fila.al_saldo)} al saldo`)
        }
        const revisar = fila.omitidas > 0 || fila.con_problemas > 0
        return {
            entidad,
            fila,
            nota: partes.join(' · ') || 'Todo entra',
            estado: revisar
                ? { label: 'Revisar', color: 'warning', icon: 'i-lucide-triangle-alert' }
                : { label: 'Listo', color: 'success', icon: 'i-lucide-check' },
        }
    })
}
