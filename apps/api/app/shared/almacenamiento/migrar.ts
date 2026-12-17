import { createHash } from 'node:crypto'
import type { ControladorAlmacenamiento } from '#shared/almacenamiento/tipos'
import { mensajeErrorSeguro } from '#shared/error_seguro'

/**
 * Copia de archivos entre dos controladores (`node ace almacenamiento:migrar`,
 * `contratos/almacenamiento.md` §5). Idempotente: un archivo que ya está en el destino con el mismo
 * tamaño se omite, así que se puede correr las veces que haga falta (y otra vez justo antes del
 * cambio de controlador, para recoger lo subido mientras tanto). Nunca borra el origen ni
 * sobrescribe en el destino un archivo distinto (sale en `distintos`).
 */

export interface OpcionesMigracion {
    /** solo cuenta lo que haría */
    simulacro?: boolean
    /** además del tamaño, compara el sha256 de los archivos que ya estaban */
    verificar?: boolean
    /** solo bajo este prefijo (`logos`, `2026/12`…) */
    prefijo?: string
    /** avance cada N archivos */
    alAvanzar?: (r: ResultadoMigracion) => void
    cadaCuantos?: number
}

export interface ResultadoMigracion {
    revisados: number
    copiados: number
    omitidos: number
    bytes_copiados: number
    distintos: string[]
    fallidos: Array<{ clave: string; error: string }>
}

async function huella(c: ControladorAlmacenamiento, clave: string): Promise<string> {
    const hash = createHash('sha256')
    const { flujo } = await c.leerFlujo(clave)
    for await (const trozo of flujo) hash.update(trozo as Buffer)
    return hash.digest('hex')
}

export async function migrarArchivos(
    origen: ControladorAlmacenamiento,
    destino: ControladorAlmacenamiento,
    opciones: OpcionesMigracion = {},
): Promise<ResultadoMigracion> {
    const r: ResultadoMigracion = {
        revisados: 0,
        copiados: 0,
        omitidos: 0,
        bytes_copiados: 0,
        distintos: [],
        fallidos: [],
    }
    const cada = opciones.cadaCuantos ?? 500
    for await (const archivo of origen.listar(opciones.prefijo ?? '')) {
        r.revisados++
        // marcas de salud que quedaron de una prueba interrumpida
        if (archivo.clave.startsWith('.salud/')) {
            r.omitidos++
            continue
        }
        try {
            const ya = await destino.info(archivo.clave)
            if (ya) {
                const igual =
                    ya.tamano === archivo.tamano &&
                    (!opciones.verificar ||
                        (await huella(origen, archivo.clave)) === (await huella(destino, archivo.clave)))
                if (igual) r.omitidos++
                else r.distintos.push(archivo.clave)
            } else if (opciones.simulacro) {
                r.copiados++
                r.bytes_copiados += archivo.tamano
            } else {
                const { flujo } = await origen.leerFlujo(archivo.clave)
                const bytes = await destino.guardar(archivo.clave, flujo)
                if (bytes !== archivo.tamano) {
                    throw new Error(`se copiaron ${bytes} bytes de ${archivo.tamano}`)
                }
                r.copiados++
                r.bytes_copiados += bytes
            }
        } catch (error) {
            r.fallidos.push({ clave: archivo.clave, error: mensajeErrorSeguro(error) })
        }
        if (opciones.alAvanzar && r.revisados % cada === 0) opciones.alAvanzar(r)
    }
    return r
}
