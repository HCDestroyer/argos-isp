import type { Schema } from '@argosisp/contracts'

/**
 * «Otro sistema · Excel o CSV» como la API de A6 (`contratos/importar-otros.md` §7.2 y
 * `apps/api/app/importacion/canonico.ts`): las columnas de cada entidad (obligatorias y conocidas),
 * la lectura de un CSV (coma o punto y coma, comillas RFC 4180) y la revisión de cada fila con el
 * separador decimal pedido. Un Excel no se abre en los fixtures: se toma con su hoja y 6 filas sin
 * problemas. Un monto dudoso nunca entra como 0: la fila no entra.
 */
type Entidad = NonNullable<Schema<'ArchivoImportacion'>['entidad']>
type Decimal = Schema<'RevisionArchivoImportacion'>['decimal']
type Problema = Schema<'ProblemaFormatoImportacion'>
export type Revision = Schema<'RevisionArchivoImportacion'>

interface Definicion {
    obligatorias: string[]
    opcionales: string[]
    montos?: string[]
    fechas?: string[]
    correos?: string[]
    macs?: string[]
}

export const COLUMNAS_CSV: Record<Entidad, Definicion> = {
    routers: { obligatorias: ['id', 'nombre', 'host', 'nas_ip'], opcionales: ['api_usuario', 'api_password', 'radius_secret', 'modo_seguridad'] },
    redes: { obligatorias: ['router_id', 'cidr'], opcionales: ['gateway', 'tipo'] },
    planes: { obligatorias: ['id', 'nombre', 'precio', 'bajada', 'subida'], opcionales: ['bajada_limitada', 'subida_limitada', 'perfil_ppp', 'pool_ipv4', 'equivale_a'], montos: ['precio'] },
    clientes: { obligatorias: ['id', 'nombre'], opcionales: ['tipo', 'nit', 'nombre_fiscal', 'direccion_fiscal', 'email', 'telefono', 'movil', 'direccion', 'coordenadas', 'zona'], correos: ['email'] },
    servicios: { obligatorias: ['id', 'cliente_id', 'router_id', 'plan_id'], opcionales: ['tipo_conexion', 'user_ppp', 'pass_ppp', 'ip', 'mac', 'amarre_ip_mac', 'direccion', 'coordenadas', 'fecha_instalacion', 'estado'], fechas: ['fecha_instalacion'], macs: ['mac'] },
    facturas: { obligatorias: ['id', 'cliente_id', 'total'], opcionales: ['servicio_id', 'periodo', 'pagado', 'vence', 'emitida', 'concepto', 'fecha_pago', 'nota'], montos: ['total', 'pagado'], fechas: ['vence', 'emitida', 'fecha_pago'] },
    saldos: { obligatorias: ['cliente_id', 'saldo'], opcionales: [], montos: ['saldo'] },
    pagos: { obligatorias: ['id', 'cliente_id', 'monto'], opcionales: ['factura_id', 'fecha', 'metodo'], montos: ['monto'], fechas: ['fecha'] },
    promesas: { obligatorias: ['id', 'cliente_id', 'vence'], opcionales: ['factura_id', 'fecha', 'monto', 'descripcion'], montos: ['monto'], fechas: ['vence', 'fecha'] },
}

/** Filas de un CSV (comillas RFC 4180; el separador es el que más aparece en el encabezado). */
export function leerCsv(texto: string): string[][] {
    const limpio = texto.replace(/^\uFEFF/, '')
    const primera = limpio.split(/\r?\n/, 1)[0] ?? ''
    const separador = (primera.match(/;/g)?.length ?? 0) > (primera.match(/,/g)?.length ?? 0) ? ';' : ','
    const filas: string[][] = []
    let fila: string[] = []
    let celda = ''
    let comillas = false
    for (let i = 0; i < limpio.length; i++) {
        const c = limpio[i]!
        if (comillas) {
            if (c === '"' && limpio[i + 1] === '"') {
                celda += '"'
                i++
            }
            else if (c === '"') {
                comillas = false
            }
            else {
                celda += c
            }
            continue
        }
        if (c === '"') {
            comillas = true
        }
        else if (c === separador) {
            fila.push(celda)
            celda = ''
        }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && limpio[i + 1] === '\n') {
                i++
            }
            fila.push(celda)
            filas.push(fila)
            fila = []
            celda = ''
        }
        else {
            celda += c
        }
    }
    if (celda !== '' || fila.length) {
        fila.push(celda)
        filas.push(fila)
    }
    return filas.filter(f => f.some(v => v.trim() !== ''))
}

type Lectura = { valido: true } | { valido: false, codigo: Problema['codigo'], motivo: string }

function leerMonto(valor: string, decimal: Decimal, archivo: string): Lectura {
    const v = valor.trim().replace(/^Q\s*/i, '')
    const miles = decimal === 'punto' ? ',' : '.'
    const coma = decimal === 'punto' ? '.' : ','
    const simple = decimal === 'punto' ? /^-?\d+(\.\d+)?$/ : /^-?\d+(,\d+)?$/
    const agrupado = decimal === 'punto' ? /^-?\d{1,3}(,\d{3})+(\.\d+)?$/ : /^-?\d{1,3}(\.\d{3})+(,\d+)?$/
    if (simple.test(v) || (agrupado.test(v) && v.includes(coma))) {
        const decimales = v.split(coma)[1] ?? ''
        return decimales.length > 2 ? { valido: false, codigo: 'monto_decimales', motivo: 'Tiene más de dos decimales.' } : { valido: true }
    }
    if (v.includes(miles) && !v.includes(coma) && /^-?[\d.,]+$/.test(v)) {
        return decimal === 'punto'
            ? { valido: false, codigo: 'monto_ambiguo', motivo: `Con punto decimal, una sola coma es ambigua: ¿miles o decimales? Escríbelo sin la coma o con punto (1250 o 1.25), o marca ${archivo} con coma.` }
            : { valido: false, codigo: 'monto_ambiguo', motivo: `Con coma decimal (como marcaste este archivo), un solo punto es ambiguo: ¿miles o decimales? Escríbelo 1250,00 o 1,25.` }
    }
    return { valido: false, codigo: 'monto_ilegible', motivo: decimal === 'punto' && /^\d{1,3}(\.\d{3})+,\d+$/.test(v) ? `Con punto decimal no se lee. Escríbelo con punto (1250.50) o marca ${archivo} con coma.` : 'No es un monto que se pueda leer.' }
}

function fechaValida(valor: string): boolean {
    const v = valor.trim()
    if (v === '0000-00-00') {
        return true
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?: \d{2}:\d{2}(?::\d{2})?)?$/.exec(v)
    const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v)
    const [anio, mes, dia] = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : local ? [Number(local[3]), Number(local[2]), Number(local[1])] : [0, 0, 0]
    if (!anio) {
        return false
    }
    const fecha = new Date(Date.UTC(anio, mes - 1, dia))
    return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia
}

/** Revisión de un archivo (`revision` de `ArchivoImportacionRevisado`) y todos sus problemas. */
export function revisarCsv(entidad: Entidad, texto: string, decimal: Decimal): { revision: Revision, problemas: Problema[], filas: number } {
    const definicion = COLUMNAS_CSV[entidad]
    const archivo = `${entidad}.csv`
    const [encabezado = [], ...filas] = leerCsv(texto)
    const columnas = encabezado.map(c => c.trim().toLowerCase())
    const faltantes = definicion.obligatorias.filter(c => !columnas.includes(c))
    const conocidas = new Set([...definicion.obligatorias, ...definicion.opcionales])
    const desconocidas = columnas.filter(c => c && !conocidas.has(c))
    const problemas: Problema[] = desconocidas.map(c => ({ archivo, entidad, linea: 1, id_origen: null, columna: c, valor: null, motivo: 'Columna que no se conoce: se ignora.', codigo: 'columna_desconocida', omitida: false }))
    let ambiguos = 0
    filas.forEach((fila, i) => {
        const linea = i + 2
        const dato = (columna: string) => {
            const indice = columnas.indexOf(columna)
            return indice < 0 ? null : (fila[indice] ?? '').trim()
        }
        const id = dato('id') ?? dato('cliente_id')
        const agregar = (columna: string, valor: string, codigo: Problema['codigo'], motivo: string, omitida: boolean) => {
            problemas.push({ archivo, entidad, linea, id_origen: id || null, columna, valor, motivo, codigo, omitida })
        }
        for (const columna of definicion.obligatorias) {
            const valor = dato(columna)
            if (valor === '') {
                agregar(columna, '', 'falta_dato', 'Es obligatorio y viene vacío.', true)
            }
        }
        for (const columna of definicion.montos ?? []) {
            const valor = dato(columna)
            if (!valor) {
                continue
            }
            const lectura = leerMonto(valor, decimal, archivo)
            if (!lectura.valido) {
                ambiguos += lectura.codigo === 'monto_ambiguo' ? 1 : 0
                agregar(columna, valor, lectura.codigo, lectura.motivo, true)
            }
        }
        for (const columna of definicion.fechas ?? []) {
            const valor = dato(columna)
            if (valor && !fechaValida(valor)) {
                const obligatoria = definicion.obligatorias.includes(columna)
                agregar(columna, valor, 'fecha_invalida', `Fecha que no existe. Usa 2025-02-28 o 28/02/2025.${obligatoria ? '' : ' Entra sin la fecha.'}`, obligatoria)
            }
        }
        for (const columna of definicion.correos ?? []) {
            const valor = dato(columna)
            if (valor && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(valor)) {
                agregar(columna, valor, 'correo_invalido', 'No es un correo válido: entra sin correo.', false)
            }
        }
        for (const columna of definicion.macs ?? []) {
            const valor = dato(columna)
            if (valor && valor.replace(/[^0-9a-f]/gi, '').length !== 12) {
                agregar(columna, valor, 'mac_invalida', 'MAC incompleta: entra sin MAC.', false)
            }
        }
    })
    const filasCon = (omitida: boolean) => new Set(problemas.filter(p => p.linea > 1 && p.omitida === omitida).map(p => p.linea))
    const omitidas = filasCon(true)
    const conAviso = [...filasCon(false)].filter(l => !omitidas.has(l))
    const revision: Revision = {
        decimal,
        filas: filas.length,
        columnas,
        columnas_faltantes: faltantes,
        columnas_desconocidas: desconocidas,
        filas_con_problemas: omitidas.size,
        filas_con_avisos: conAviso.length,
        montos_ambiguos: ambiguos,
        problemas: problemas.slice(0, 200),
        problemas_cuantos: problemas.length,
    }
    return { revision, problemas, filas: filas.length }
}

/** Un Excel en los fixtures: su hoja con todas las columnas y 6 filas sin problemas. */
export function revisarXlsx(entidad: Entidad, decimal: Decimal): { revision: Revision, problemas: Problema[], filas: number } {
    const definicion = COLUMNAS_CSV[entidad]
    const revision: Revision = {
        decimal,
        filas: 6,
        columnas: [...definicion.obligatorias, ...definicion.opcionales],
        columnas_faltantes: [],
        columnas_desconocidas: [],
        filas_con_problemas: 0,
        filas_con_avisos: 0,
        montos_ambiguos: 0,
        problemas: [],
        problemas_cuantos: 0,
    }
    return { revision, problemas: [], filas: 6 }
}
