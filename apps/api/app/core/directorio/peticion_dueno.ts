import type { HttpContext } from '@adonisjs/core/http'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { verificarFirma } from '#integraciones/horus/firma'
import { descifrar } from '#shared/cifrado'
import { NoAutenticado } from '#shared/errores'
import { prefijoColas, redis } from '#shared/redis'
import { FORMATO_UUID } from '#shared/uuid_v7'
import { estadoUidInstalacion, leerAjustesDirectorio } from '#core/directorio/ajustes'
import {
    ContratoIncompatible,
    FirmaDirectorioInvalida,
    RechazoDirectorio,
    UidPorConfirmar,
    esNivel,
    type Nivel,
} from '#core/directorio/errores'
import { contratoCompatible } from '#core/directorio/servidores'

/**
 * Lo que comprueba el servidor dueño en cada petición de otro Argos (contrato Iris 0.20.0 §16.9), en este
 * orden: uid confirmado (`503 uid_por_confirmar`), directorio expuesto (`403 directorio_no_expuesto`,
 * salvo `version` y `revocar`), credencial vigente (`401`), contrato 1.x (`422 contrato_incompatible`),
 * firma v2 con ventana de ±5 min (`401 firma_invalida`) e id sin repetir en 10 min (`401 firma_repetida`).
 */

/** Ventana de deduplicación de `X-Directorio-Id`. */
export const VENTANA_ID_MS = 10 * 60_000

/** Lo que la ruta toma de la petición: nada se valida antes de la acción. */
export interface PeticionFirmada {
    tokenApiId: number | null
    cuerpoCrudo: string
    contrato: string | null
    id: string | null
    timestamp: string | null
    firma: string | null
}

export function peticionFirmada(ctx: HttpContext): PeticionFirmada {
    const token = ctx.auth.use('tokens').token
    return {
        tokenApiId: token ? Number(token.id) : null,
        cuerpoCrudo: ctx.request.raw() ?? '',
        contrato: ctx.request.header('x-directorio-contrato') ?? null,
        id: ctx.request.header('x-directorio-id') ?? null,
        timestamp: ctx.request.header('x-directorio-timestamp') ?? null,
        firma: ctx.request.header('x-directorio-firma') ?? null,
    }
}

export interface CredencialDirectorio {
    id: number
    usuario_id: number
    token_api_id: number
    secreto: string
    directorio_nombre: string
    empresas: number[]
    nivel_maximo: Nivel
    limite_por_minuto: number
}

export async function credencialPorToken(
    tokenApiId: number | null,
    cliente: QueryClientContract,
): Promise<CredencialDirectorio | null> {
    if (tokenApiId === null) return null
    const fila = (await cliente
        .from('core.directorio_credenciales')
        .where('token_api_id', tokenApiId)
        .whereNull('revocada_en')
        .select(
            'id',
            'usuario_id',
            'token_api_id',
            'secreto_firma_cifrado',
            'directorio_nombre',
            'empresas',
            'nivel_maximo',
            'limite_por_minuto',
        )
        .first()) as {
        id: number
        usuario_id: number
        token_api_id: number
        secreto_firma_cifrado: string
        directorio_nombre: string
        empresas: Array<number | string>
        nivel_maximo: string
        limite_por_minuto: number
    } | null
    if (!fila) return null
    return {
        id: Number(fila.id),
        usuario_id: Number(fila.usuario_id),
        token_api_id: Number(fila.token_api_id),
        secreto: descifrar(fila.secreto_firma_cifrado),
        directorio_nombre: fila.directorio_nombre,
        empresas: fila.empresas.map(Number),
        nivel_maximo: esNivel(fila.nivel_maximo) ? fila.nivel_maximo : 'resultado',
        limite_por_minuto: Number(fila.limite_por_minuto),
    }
}

/** Comprobaciones comunes del dueño. Devuelve la credencial ya verificada. */
export async function exigirPeticionDirectorio(
    peticion: PeticionFirmada,
    cliente: QueryClientContract,
    opciones: { exigirExpuesto: boolean },
): Promise<CredencialDirectorio> {
    const uid = await estadoUidInstalacion(cliente)
    if (uid.estado === 'por_confirmar') throw new UidPorConfirmar()
    const ajustes = opciones.exigirExpuesto ? await leerAjustesDirectorio(cliente) : null
    if (ajustes && !ajustes.expone) {
        throw new RechazoDirectorio(
            'directorio_no_expuesto',
            'Este servidor no expone su directorio de clientes',
        )
    }
    const credencial = await credencialPorToken(peticion.tokenApiId, cliente)
    if (!credencial) throw new NoAutenticado('La credencial del directorio fue revocada')
    if (!peticion.contrato || !contratoCompatible(peticion.contrato)) {
        throw new ContratoIncompatible(peticion.contrato)
    }
    // solo v2: una v1 (sin el id) no vale aquí
    const firma = peticion.firma ?? ''
    if (!/(^|[\s,])v2=/.test(firma) || !peticion.id || !FORMATO_UUID.test(peticion.id)) {
        throw new FirmaDirectorioInvalida('firma_invalida')
    }
    const r = verificarFirma({
        secreto: credencial.secreto,
        cuerpo: peticion.cuerpoCrudo,
        timestamp: peticion.timestamp,
        firma,
        id: peticion.id,
    })
    if (!r.ok) throw new FirmaDirectorioInvalida('firma_invalida')
    const nueva = await redis().set(
        `${prefijoColas()}:directorio:firma:${credencial.id}:${peticion.id.toLowerCase()}`,
        '1',
        'PX',
        VENTANA_ID_MS,
        'NX',
    )
    if (nueva !== 'OK') throw new FirmaDirectorioInvalida('firma_repetida')
    return credencial
}
