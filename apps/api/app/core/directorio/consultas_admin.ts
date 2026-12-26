import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { MASCARA } from '#shared/enmascarar'
import { CONTRATO_DIRECTORIO, estadoUidInstalacion, leerAjustesDirectorio } from '#core/directorio/ajustes'
import { servidoresVivos, vistaServidor } from '#core/directorio/servidores'
import { versionInstalada } from '#monitoreo/version'

/** Lecturas de administración del directorio (panel de A4): sin secretos ni datos de clientes. */

export interface VistaAlcanceSujeto {
    sujeto_tipo: 'rol' | 'usuario'
    sujeto_id: number
    excluir_propio: boolean | null
    pares: Array<{ servidor_id: number; empresa_id: number; nivel: string }>
    version: number
}

export async function verAlcanceSujeto(
    sujetoTipo: 'rol' | 'usuario',
    sujetoId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<VistaAlcanceSujeto> {
    const opciones = (await cliente
        .from('core.directorio_alcance_opciones')
        .where({ sujeto_tipo: sujetoTipo, sujeto_id: sujetoId })
        .select('excluir_propio', 'version')
        .first()) as { excluir_propio: boolean | null; version: number } | null
    const pares = (await cliente
        .from('core.directorio_alcances')
        .where({ sujeto_tipo: sujetoTipo, sujeto_id: sujetoId })
        .orderBy(['servidor_id', 'empresa_id'])
        .select('servidor_id', 'empresa_id', 'nivel')) as Array<{
        servidor_id: number
        empresa_id: number
        nivel: string
    }>
    return {
        sujeto_tipo: sujetoTipo,
        sujeto_id: sujetoId,
        excluir_propio: opciones?.excluir_propio ?? null,
        pares: pares.map((p) => ({
            servidor_id: Number(p.servidor_id),
            empresa_id: Number(p.empresa_id),
            nivel: p.nivel,
        })),
        version: opciones?.version ?? 0,
    }
}

export async function listarConexiones() {
    const servidores = await servidoresVivos()
    return { data: servidores.map(vistaServidor) }
}

export async function verAjustesDirectorio() {
    const [ajustes, uid] = await Promise.all([leerAjustesDirectorio(), estadoUidInstalacion()])
    return {
        ...ajustes,
        servidor_uid: uid.uid,
        uid_estado: uid.estado,
        contrato_directorio: CONTRATO_DIRECTORIO,
    }
}

/** Credenciales emitidas por este servidor dueño (nunca el token ni el secreto). */
export async function listarCredencialesDirectorio() {
    const filas = (await db
        .from('core.directorio_credenciales')
        .orderBy('id', 'desc')
        .select(
            'id',
            'usuario_id',
            'directorio_nombre',
            'directorio_url_base',
            'directorio_version_argos',
            'directorio_contrato',
            'empresas',
            'nivel_maximo',
            'limite_por_minuto',
            'revocada_en',
            'motivo_revocacion',
            'created_at',
        )) as Array<Record<string, any>>
    return {
        data: filas.map((f) => ({
            id: Number(f.id),
            usuario_id: Number(f.usuario_id),
            directorio_nombre: f.directorio_nombre,
            directorio_url_base: f.directorio_url_base,
            directorio_version_argos: f.directorio_version_argos,
            directorio_contrato: f.directorio_contrato,
            empresas: (f.empresas as Array<number | string>).map(Number),
            nivel_maximo: f.nivel_maximo,
            limite_por_minuto: Number(f.limite_por_minuto),
            credencial: MASCARA,
            secreto_firma: MASCARA,
            revocada_en: f.revocada_en ? new Date(f.revocada_en).toISOString() : null,
            motivo_revocacion: f.motivo_revocacion,
            created_at: new Date(f.created_at).toISOString(),
        })),
    }
}

/** `GET …/directorio/servidor/version` del dueño (§16.9). */
export async function versionDueno() {
    const [uid, ajustes, version] = await Promise.all([
        estadoUidInstalacion(),
        leerAjustesDirectorio(),
        versionInstalada(),
    ])
    return {
        servidor_uid: uid.uid,
        contrato_directorio: CONTRATO_DIRECTORIO,
        version_argos: version.version,
        expone: ajustes.expone,
        huella_versiones: [] as number[],
    }
}
