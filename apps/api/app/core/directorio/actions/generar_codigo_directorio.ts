import { createHash, randomBytes } from 'node:crypto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ValidacionFallida } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { empresasActivas } from '#core/directorio/dueno'
import type { Nivel } from '#core/directorio/errores'

/** Vigencia del código de conexión de directorio (§16.9). */
export const VIGENCIA_CODIGO_MIN = 15
/** Tope por minuto de la credencial si no se elige otro (§16.8). */
export const LIMITE_CREDENCIAL_POR_DEFECTO = 600

export interface EntradaGenerarCodigo {
    empresas: number[]
    nivel_maximo: Nivel
    limite_por_minuto?: number
    /** URL pública de este Argos (la del enlace); la pone la ruta */
    base_url: string
}

export interface SalidaGenerarCodigo {
    /** `https://<dueño>/conectar#<codigo>`: se muestra una sola vez */
    enlace: string
    vence_en: string
}

export function hashCodigoDirectorio(codigo: string): string {
    return createHash('sha256').update(codigo, 'utf8').digest('hex')
}

/**
 * `directorio.generar_codigo` (permiso `directorio.exponer`, contrato Iris 0.20.0 §16.9): en el servidor
 * dueño, un código de conexión de directorio de un solo uso que vence a los 15 min, con las empresas que
 * se exponen, el nivel máximo y el tope por minuto. En la base solo queda su SHA-256; el código va en el
 * fragmento del enlace y no queda en la auditoría (la salida no se audita).
 */
export default class GenerarCodigoDirectorio extends DomainAction<EntradaGenerarCodigo, SalidaGenerarCodigo> {
    readonly nombre = 'directorio.generar_codigo'

    protected async handle(input: EntradaGenerarCodigo, t: Transaccion): Promise<SalidaGenerarCodigo> {
        t.fijarEmpresa(null)
        const activas = await empresasActivas(input.empresas, t.trx)
        const faltan = input.empresas.filter((id) => !activas.some((e) => e.id === id))
        if (faltan.length > 0) {
            throw new ValidacionFallida([
                {
                    field: 'empresas',
                    rule: 'empresa_activa',
                    message: `Empresas que no existen o están inactivas: ${faltan.join(', ')}`,
                },
            ])
        }
        const codigo = randomBytes(32).toString('base64url')
        const vence = new Date(Date.now() + VIGENCIA_CODIGO_MIN * 60_000)
        const [fila] = (await t.trx
            .table('core.directorio_codigos')
            .insert({
                codigo_sha256: hashCodigoDirectorio(codigo),
                empresas: `{${input.empresas.join(',')}}`,
                nivel_maximo: input.nivel_maximo,
                limite_por_minuto: input.limite_por_minuto ?? LIMITE_CREDENCIAL_POR_DEFECTO,
                vence_en: vence,
                creado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        t.fijarEntidad('directorio_codigo', Number(fila!.id))
        const base = input.base_url.replace(/\/+$/, '')
        return { enlace: `${base}/conectar#${codigo}`, vence_en: vence.toISOString() }
    }
}
