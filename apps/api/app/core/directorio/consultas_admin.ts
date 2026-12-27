import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { MASCARA } from '#shared/enmascarar'
import { CONTRATO_DIRECTORIO, estadoUidInstalacion, leerAjustesDirectorio } from '#core/directorio/ajustes'
import { servidoresVivos, vistaServidor } from '#core/directorio/servidores'
import { leerUltimosEstados } from '#core/directorio/circuito'
import { UNION_ALCANCE_SERVIDOR_VIVO } from '#core/directorio/alcance'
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
    // 0.20.1: el par se muestra con la conexión viva del mismo `servidor_uid` (reconectar lo devuelve);
    // sin conexión viva con ese uid, con la conexión con la que se dio
    const filas = (await cliente
        .from('core.directorio_alcances as a')
        .joinRaw(`LEFT ${UNION_ALCANCE_SERVIDOR_VIVO}`)
        .where({ 'a.sujeto_tipo': sujetoTipo, 'a.sujeto_id': sujetoId })
        .orderByRaw('(a.servidor_id = s.id) ASC NULLS FIRST, a.id ASC')
        .select(
            cliente.raw('coalesce(s.id, a.servidor_id) AS servidor_id'),
            'a.empresa_id',
            'a.nivel',
        )) as Array<{
        servidor_id: number
        empresa_id: number
        nivel: string
    }>
    const porPar = new Map<string, { servidor_id: number; empresa_id: number; nivel: string }>()
    for (const f of filas) {
        const par = { servidor_id: Number(f.servidor_id), empresa_id: Number(f.empresa_id), nivel: f.nivel }
        porPar.set(`${par.servidor_id}:${par.empresa_id}`, par)
    }
    const pares = [...porPar.values()].sort(
        (a, b) => a.servidor_id - b.servidor_id || a.empresa_id - b.empresa_id,
    )
    return {
        sujeto_tipo: sujetoTipo,
        sujeto_id: sujetoId,
        excluir_propio: opciones?.excluir_propio ?? null,
        pares,
        version: opciones?.version ?? 0,
    }
}

export async function listarConexiones() {
    const servidores = await servidoresVivos()
    const ultimos = await leerUltimosEstados(servidores.map((s) => s.id))
    return { data: servidores.map((s) => vistaServidor(s, ultimos.get(s.id) ?? null)) }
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

/**
 * Credenciales emitidas por este servidor dueño (nunca el token ni el secreto), con las empresas que comparte
 * cada una (`{ id, nombre, es_demo }`). Las empresas no se borran; si faltara una, «Empresa <id>».
 */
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
    const ids = [...new Set(filas.flatMap((f) => (f.empresas as Array<number | string>).map(Number)))]
    const empresas = ids.length
        ? ((await db
              .from('core.empresas')
              .whereIn('id', ids)
              .select('id', 'nombre_comercial', 'es_demo')) as Array<{
              id: number
              nombre_comercial: string
              es_demo: boolean
          }>)
        : []
    const porId = new Map(empresas.map((e) => [Number(e.id), e]))
    return {
        data: filas.map((f) => ({
            id: Number(f.id),
            usuario_id: Number(f.usuario_id),
            directorio_nombre: f.directorio_nombre,
            directorio_url_base: f.directorio_url_base,
            directorio_version_argos: f.directorio_version_argos,
            directorio_contrato: f.directorio_contrato,
            // ◆ 4: con su nombre en este servidor (el panel ya no las resuelve con las que ve)
            empresas: (f.empresas as Array<number | string>).map(Number).map((id) => {
                const e = porId.get(id)
                return { id, nombre: e?.nombre_comercial ?? `Empresa ${id}`, es_demo: e?.es_demo === true }
            }),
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
