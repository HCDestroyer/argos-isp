import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, Problema, Prohibido } from '#shared/errores'
import { instaladorLocalizacion, paisesSoportados, paisSoportado } from '#core/localizacion'
import {
    CAMPOS_DATOS_EMPRESA,
    normalizarNitEmpresa,
    verEmpresaCompleta,
    type DatosEmpresaCompleta,
    type EmpresaCompleta,
} from '#core/empresas'

export type EntradaCrearEmpresa = Partial<DatosEmpresaCompleta> & {
    nit: string
    razon_social: string
    nombre_comercial: string
    /** país de la localización fiscal; por defecto GT */
    pais?: string
    /**
     * Empresa de demostración (`demo:operacion --empresa-demo`, `#shared/empresa_demo`). Solo por
     * consola (403 desde el panel o la API: no está en el validador) y solo al crear: nunca cambia.
     */
    es_demo?: boolean
}

/** 422 `pais_no_soportado` si el país no tiene paquete de localización. */
export function exigirPaisSoportado(pais: string): void {
    if (paisSoportado(pais)) return
    throw new Problema(
        422,
        'pais_no_soportado',
        'País no soportado',
        `No hay localización fiscal para ${pais}; países disponibles: ${paisesSoportados().join(', ')}`,
        [{ field: 'pais', message: `País sin localización fiscal: ${pais}`, rule: 'pais_no_soportado' }],
    )
}

/** Limpia los campos enviados: texto recortado, vacío = null, NIT normalizado. */
export function limpiarDatosEmpresa(input: Partial<DatosEmpresaCompleta>): Record<string, unknown> {
    const datos: Record<string, unknown> = {}
    for (const campo of CAMPOS_DATOS_EMPRESA) {
        const valor = input[campo]
        if (valor === undefined) continue
        const limpio = typeof valor === 'string' ? valor.trim() : valor
        datos[campo] = limpio === '' ? null : limpio
    }
    if (datos.nit !== undefined) datos.nit = normalizarNitEmpresa(datos.nit as string | null)
    if (typeof datos.color_marca === 'string') datos.color_marca = datos.color_marca.toUpperCase()
    return datos
}

/** 409 `nit_duplicado` si otra empresa activa ya tiene ese NIT. */
export async function exigirNitLibre(t: Transaccion, nit: string | null | undefined, excepto?: number) {
    if (!nit) return
    const consulta = t.trx
        .from('core.empresas')
        .where('activa', true)
        .whereRaw(`upper(regexp_replace(nit, '[\\s-]', '', 'g')) = ?`, [nit])
    if (excepto) consulta.whereNot('id', excepto)
    if (await consulta.first()) {
        throw new Conflicto(`Ya existe una empresa activa con el NIT ${nit}`, 'nit_duplicado')
    }
}

/** Instantánea auditable (sin campos derivados). */
export function sinDerivados(empresa: EmpresaCompleta) {
    const { logo_url: url, principal, nit_valido: nitValido, ...resto } = empresa
    void principal
    void nitValido
    return { ...resto, logo: url }
}

/**
 * Alta de una empresa (NIT) de la instalación (`empresas.crear`). Exige NIT válido, razón social y
 * nombre comercial; el NIT es único entre las empresas activas (409 `nit_duplicado`). El logo se
 * sube aparte (`empresas.cambiar_logo`).
 *
 * `pais` (por defecto GT; 422 `pais_no_soportado` si no hay paquete) elige la localización fiscal:
 * el instalador registrado por `fiscal` corre en esta misma transacción (`#core/localizacion`).
 * `regimen_isr` y `codigo_establecimiento` solo se aceptan aquí, como semilla de esa instalación.
 */
export default class CrearEmpresa extends DomainAction<EntradaCrearEmpresa, EmpresaCompleta> {
    readonly nombre = 'empresas.crear'

    protected async handle(input: EntradaCrearEmpresa, t: Transaccion): Promise<EmpresaCompleta> {
        const datos = limpiarDatosEmpresa(input)
        if (input.es_demo) {
            if (t.ctx.canal !== 'consola') {
                throw new Prohibido('Una empresa de demostración solo se crea por consola (demo:operacion)')
            }
            datos.es_demo = true
        }
        const pais = (input.pais ?? 'GT').toUpperCase()
        exigirPaisSoportado(pais)
        datos.pais = pais
        await t.trx.rawQuery('LOCK TABLE core.empresas IN SHARE ROW EXCLUSIVE MODE')
        await exigirNitLibre(t, datos.nit as string | null)
        const [fila] = (await t.trx
            .insertQuery()
            .table('core.empresas')
            .insert(datos)
            .returning('id')) as Array<{ id: number }>
        const id = Number(fila!.id)
        t.fijarEntidad('empresa', id)
        t.fijarEmpresa(id)
        await instaladorLocalizacion()?.instalar({
            trx: t.trx,
            ctx: t.ctx,
            empresaId: id,
            pais,
            paisAnterior: null,
        })
        const empresa = await verEmpresaCompleta(id, t.trx)
        await t.registrarCambios({ tipo: 'empresa', id }, null, sinDerivados(empresa))
        if (empresa.url_corte) {
            await t.emit('portal.config_cambiada', { empresa_id: id, campos: ['url_corte'] })
        }
        return empresa
    }
}
