import { readFile } from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Identidad de la instalación y ajustes del directorio de clientes (contrato Iris 0.20.0 §16.2, §16.8
 * y §16.9). Todo se lee de la base en cada llamada: varias copias de la API comparten el valor (regla 14)
 * y no hay caché que invalidar.
 */

/**
 * Versión del contrato entre servidores Argos (`contrato_directorio`, §16.9). 1.1.0 (contrato Iris 0.20.1):
 * el dueño distingue `404 cliente_no_encontrado` de `404 cliente_fuera_de_empresa` al leer.
 */
export const CONTRATO_DIRECTORIO = '1.1.0'

/** Desde esta versión el dueño distingue `cliente_no_encontrado` de `cliente_fuera_de_empresa`. */
export const CONTRATO_DIRECTORIO_FUERA_DE_EMPRESA = '1.1.0'

/** Ruta de la marca por máquina que escribe el instalador (Q10, A6). Se puede cambiar por entorno. */
export const MARCA_INSTALACION_POR_DEFECTO = '/etc/argosisp/instalacion'

export function rutaMarcaInstalacion(): string {
    return process.env.ARGOSISP_MARCA_INSTALACION || MARCA_INSTALACION_POR_DEFECTO
}

export interface AjustesDirectorio {
    activo: boolean
    expone: boolean
    nombre_servidor: string
    busquedas_persona_minuto: number
    busquedas_persona_dia: number
    lecturas_persona_minuto: number
    busquedas_conector_minuto: number
    version: number
}

export const COLUMNAS_AJUSTES = [
    'activo',
    'expone',
    'nombre_servidor',
    'busquedas_persona_minuto',
    'busquedas_persona_dia',
    'lecturas_persona_minuto',
    'busquedas_conector_minuto',
    'version',
] as const

export async function leerAjustesDirectorio(
    cliente: QueryClientContract = db.connection(),
): Promise<AjustesDirectorio> {
    const fila = (await cliente
        .from('core.directorio_ajustes')
        .where('id', 1)
        .select([...COLUMNAS_AJUSTES])
        .first()) as AjustesDirectorio | null
    if (!fila) throw new Error('Falta la fila de core.directorio_ajustes (migración del directorio)')
    return fila
}

/** ¿Este Argos tiene el rol de directorio encendido? (`capacidades.directorio_clientes`, §16.2). */
export async function directorioActivo(cliente: QueryClientContract = db.connection()): Promise<boolean> {
    const fila = (await cliente.from('core.directorio_ajustes').where('id', 1).select('activo').first()) as {
        activo: boolean
    } | null
    return fila?.activo === true
}

/** `servidor_uid` de esta instalación (`core.instalacion`). */
export async function uidInstalacion(cliente: QueryClientContract = db.connection()): Promise<string> {
    const fila = (await cliente.from('core.instalacion').where('id', 1).select('servidor_uid').first()) as {
        servidor_uid: string
    } | null
    if (!fila) throw new Error('Falta core.instalacion (migración del directorio)')
    return String(fila.servidor_uid).toLowerCase()
}

/** Lee la marca de la máquina (`/etc/argosisp/instalacion`): el uid en minúsculas, o null si no hay. */
export async function leerMarcaInstalacion(): Promise<string | null> {
    try {
        const crudo = await readFile(rutaMarcaInstalacion(), 'utf8')
        const texto = crudo.trim().toLowerCase()
        return texto === '' ? null : texto
    } catch {
        return null
    }
}

/**
 * Estado del uid frente a la marca de la máquina (§16.9, «copia restaurada en otra máquina»):
 * - `sin_marca`: la máquina no tiene marca (instalación anterior al instalador que la escribe, o
 *   desarrollo): el uid de la base vale.
 * - `confirmado`: la marca y la base dicen lo mismo.
 * - `por_confirmar`: son distintos (una base restaurada en otra máquina): no se expone el directorio
 *   hasta `node ace directorio:servidor_uid --regenerar | --adoptar`.
 */
export async function estadoUidInstalacion(
    cliente: QueryClientContract = db.connection(),
): Promise<{ uid: string; marca: string | null; estado: 'sin_marca' | 'confirmado' | 'por_confirmar' }> {
    const uid = await uidInstalacion(cliente)
    const marca = await leerMarcaInstalacion()
    if (marca === null) return { uid, marca, estado: 'sin_marca' }
    return { uid, marca, estado: marca === uid ? 'confirmado' : 'por_confirmar' }
}
