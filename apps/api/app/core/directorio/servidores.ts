import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { leerAjustesDirectorio, uidInstalacion } from '#core/directorio/ajustes'
import type { EmpresaDirectorio } from '#core/directorio/dueno'
import { esNivel, type Nivel } from '#core/directorio/errores'
import { MASCARA } from '#shared/enmascarar'
import { estadoDeIntento, leerUltimosEstados, type UltimoEstadoConexion } from '#core/directorio/circuito'
import type { EstadoServidor } from '#core/directorio/errores'

/**
 * Servidores del Argos directorio (`core.directorio_servidores`, contrato Iris 0.20.0 §16.4 y §16.9).
 * La fila `propio` es este servidor: se consulta en proceso, su nombre es el de los ajustes y su uid el
 * de `core.instalacion`. Las demás son conexiones canjeadas; el id no se reutiliza (una baja y un canje
 * nuevo dan otro `servidor_id` con el mismo `servidor_uid`).
 */

export interface FilaServidor {
    id: number
    propio: boolean
    nombre: string
    url_base: string | null
    servidor_uid: string | null
    credencial_cifrada: string | null
    secreto_firma_cifrado: string | null
    conexion_remota_id: number | null
    version_argos: string | null
    contrato_directorio: string | null
    empresas: EmpresaDirectorio[]
    nivel_maximo: Nivel
    limite_por_minuto: number | null
    sin_acceso_motivo: 'credencial_revocada' | 'no_expuesto' | 'uid_cambiado' | null
    sin_acceso_desde: Date | null
    incompatible_desde: Date | null
    uid_rechazado: string | null
    dado_de_baja_en: Date | null
    version: number
    created_at: Date
}

const COLUMNAS = [
    'id',
    'propio',
    'nombre',
    'url_base',
    'servidor_uid',
    'credencial_cifrada',
    'secreto_firma_cifrado',
    'conexion_remota_id',
    'version_argos',
    'contrato_directorio',
    'empresas',
    'nivel_maximo',
    'limite_por_minuto',
    'sin_acceso_motivo',
    'sin_acceso_desde',
    'incompatible_desde',
    'uid_rechazado',
    'dado_de_baja_en',
    'version',
    'created_at',
]

function normalizarFila(f: FilaServidor): FilaServidor {
    return {
        ...f,
        id: Number(f.id),
        conexion_remota_id: f.conexion_remota_id === null ? null : Number(f.conexion_remota_id),
        servidor_uid: f.servidor_uid ? String(f.servidor_uid).toLowerCase() : null,
        nivel_maximo: esNivel(f.nivel_maximo) ? f.nivel_maximo : 'resultado',
        empresas: Array.isArray(f.empresas) ? f.empresas : [],
    }
}

/** Servidores vivos (sin baja), el propio primero y luego en orden de id. */
export async function servidoresVivos(
    cliente: QueryClientContract = db.connection(),
): Promise<FilaServidor[]> {
    const filas = (await cliente
        .from('core.directorio_servidores')
        .whereNull('dado_de_baja_en')
        .orderBy([
            { column: 'propio', order: 'desc' },
            { column: 'id', order: 'asc' },
        ])
        .select(COLUMNAS)) as FilaServidor[]
    return completarPropio(filas.map(normalizarFila), cliente)
}

export async function servidorPorId(
    id: number,
    cliente: QueryClientContract = db.connection(),
    opciones: { bloquear?: boolean } = {},
): Promise<FilaServidor | null> {
    const consulta = cliente.from('core.directorio_servidores').where('id', id).select(COLUMNAS)
    if (opciones.bloquear) consulta.forUpdate()
    const fila = (await consulta.first()) as FilaServidor | null
    if (!fila) return null
    const [completa] = await completarPropio([normalizarFila(fila)], cliente)
    return completa ?? null
}

/** El propio lleva el nombre de los ajustes, el uid de la instalación y todas las empresas activas. */
async function completarPropio(filas: FilaServidor[], cliente: QueryClientContract): Promise<FilaServidor[]> {
    if (!filas.some((f) => f.propio)) return filas
    // en serie: `cliente` puede ser una transacción (una sola conexión)
    const ajustes = await leerAjustesDirectorio(cliente)
    const uid = await uidInstalacion(cliente)
    const empresas = (await cliente
        .from('core.empresas')
        .where('activa', true)
        .orderBy('id')
        .select('id', 'nombre_comercial', 'es_demo')) as Array<{
        id: number
        nombre_comercial: string
        es_demo: boolean
    }>
    return filas.map((f) =>
        f.propio
            ? {
                  ...f,
                  nombre: ajustes.nombre_servidor,
                  servidor_uid: uid,
                  nivel_maximo: 'servicios',
                  empresas: empresas.map((e) => ({
                      id: Number(e.id),
                      nombre: e.nombre_comercial,
                      es_demo: e.es_demo === true,
                  })),
              }
            : f,
    )
}

/**
 * Estado efectivo de una conexión, igual que `GET /directorio/servidores`: las marcas guardadas (`sin_acceso`,
 * versión incompatible) mandan sobre el último intento; sin intentos, null («Sin probar»).
 */
export function estadoEfectivo(f: FilaServidor, ultimo: UltimoEstadoConexion | null): EstadoServidor | null {
    if (f.sin_acceso_motivo) return 'sin_acceso'
    if (!contratoCompatible(f.contrato_directorio)) return 'incompatible'
    return ultimo ? estadoDeIntento(ultimo) : null
}

/** Vista de una conexión para el panel (`directorio.conexiones`): nunca la credencial ni el secreto. */
export function vistaServidor(f: FilaServidor, ultimo: UltimoEstadoConexion | null) {
    return {
        id: f.id,
        propio: f.propio,
        nombre: f.nombre,
        url_base: f.url_base,
        servidor_uid: f.servidor_uid,
        credencial: f.credencial_cifrada ? MASCARA : null,
        secreto_firma: f.secreto_firma_cifrado ? MASCARA : null,
        version_argos: f.version_argos,
        contrato_directorio: f.contrato_directorio,
        empresas: f.empresas,
        nivel_maximo: f.nivel_maximo,
        limite_por_minuto: f.limite_por_minuto,
        sin_acceso_motivo: f.sin_acceso_motivo,
        sin_acceso_desde: f.sin_acceso_desde ? new Date(f.sin_acceso_desde).toISOString() : null,
        incompatible_desde: f.incompatible_desde ? new Date(f.incompatible_desde).toISOString() : null,
        uid_rechazado: f.uid_rechazado,
        dado_de_baja_en: f.dado_de_baja_en ? new Date(f.dado_de_baja_en).toISOString() : null,
        version: f.version,
        created_at: new Date(f.created_at).toISOString(),
        ultimo_estado: ultimo ? { estado: estadoEfectivo(f, ultimo), ...ultimo } : null,
    }
}

/** Vista de una conexión con su último estado leído ahora (fuera o dentro de una transacción). */
export async function vistaServidorConEstado(
    f: FilaServidor,
    cliente: QueryClientContract = db.connection(),
): Promise<VistaServidor> {
    const estados = await leerUltimosEstados([f.id], cliente)
    const ultimo = estados.get(f.id) ?? null
    return vistaServidor(f, ultimo)
}

export type VistaServidor = ReturnType<typeof vistaServidor>

/** ¿La versión mayor de `contrato_directorio` es la que habla este Argos (1.x)? null/ausente = sí. */
export function contratoCompatible(contrato: string | null | undefined): boolean {
    if (!contrato) return true
    const mayor = /^(\d+)\./.exec(contrato)?.[1]
    return mayor === '1'
}
