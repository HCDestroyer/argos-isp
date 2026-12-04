import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { ConflictoVersion, ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import {
    CLASES_OPTICAS,
    INALAMBRICO_ESTANDAR,
    NIVELES_DE,
    PERFILES_DE,
    erroresDeLimites,
    filaLimites,
    limitesDeEmpresa,
    TABLA_LIMITES_SENAL,
    type LimitesEfectivos,
    type LimitesSenal,
    type PerfilSenal,
    type TecnologiaSenal,
} from '#integraciones/equipos/limites_senal'

export interface EntradaCambiarLimitesSenal {
    tecnologia: TecnologiaSenal
    /** la versión leída (0 si la empresa usa los globales o los de fábrica): 409 si cambió */
    version: number
    perfil: PerfilSenal
    /**
     * Fibra con `clase_b_plus` o `clase_c_plus`: solo `temperatura` y `catv_rx` (los ópticos son los de la
     * clase). Inalámbrico con `estandar`: nada. Con `personalizado`, cualquiera de su tecnología; lo que
     * falte queda como estaba.
     */
    valores?: Record<string, unknown> | null
}

/** Niveles que fija el perfil (no se editan con un perfil del estándar). */
const FIJOS: Record<TecnologiaSenal, readonly string[]> = {
    fibra: ['rx_onu', 'rx_olt', 'tx'],
    inalambrico: ['rssi', 'snr', 'ccq'],
}

/**
 * Guarda los límites de la empresa activa para una tecnología (lo comparten `cambiar` y `restablecer`):
 * versión con 409, diff por campo en `audit.cambios` y `equipos.config_cambiada`
 * (`campos: ['limites_senal', …]`).
 */
export async function guardarLimitesSenal(
    t: Transaccion,
    empresaId: number,
    tecnologia: TecnologiaSenal,
    version: number,
    perfil: PerfilSenal,
    valores: LimitesSenal,
): Promise<LimitesEfectivos> {
    await t.trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?), ?::int)', [
        `${TABLA_LIMITES_SENAL}:${tecnologia}`,
        empresaId,
    ])
    const antes = await limitesDeEmpresa(empresaId, tecnologia, t.trx)
    if (version !== antes.version) throw new ConflictoVersion('limites_senal', empresaId)
    const errores = erroresDeLimites(tecnologia, valores)
    if (errores.length > 0) throw new ValidacionFallida(errores.map((e) => ({ ...e, rule: 'rango' })))

    const fila = await filaLimites(empresaId, tecnologia, t.trx, true)
    const datos = {
        perfil,
        valores: JSON.stringify(valores),
        actualizado_por: usuarioDelActor(t.ctx.actor),
        updated_at: new Date(),
    }
    let id: number
    if (fila) {
        id = Number(fila.id)
        await t.trx
            .from(TABLA_LIMITES_SENAL)
            .where('id', id)
            .update({ ...datos, version: Number(fila.version) + 1 })
    } else {
        const [nueva] = (await t.trx
            .knexQuery()
            .table(TABLA_LIMITES_SENAL)
            .insert({ ...datos, empresa_id: empresaId, tecnologia, version: 1 })
            .returning('id')) as Array<{ id: number }>
        id = Number(nueva!.id)
    }
    const campos = await t.registrarCambios(
        { tipo: 'limites_senal', id },
        { perfil: antes.perfil, ...antes.valores },
        { perfil, ...valores },
    )
    t.fijarEntidad('limites_senal', id)
    t.anotarAuditoria({ tecnologia })
    if (campos.length > 0) {
        await t.emit('equipos.config_cambiada', {
            sistema: 'senal',
            empresa_id: empresaId,
            instancia_id: null,
            accion: 'limites_senal',
            campos: ['limites_senal', ...campos],
            operativa: true,
            tecnologia,
        })
    }
    return limitesDeEmpresa(empresaId, tecnologia, t.trx)
}

/**
 * `limites_senal.cambiar` (`POST /integraciones/equipos/limites-senal`, solo admin; contrato
 * `equipos-olt-acs.md` §10.14; PM, 4 dic 2026): los límites de la señal de la empresa activa para una
 * tecnología. Fibra: `clase_b_plus` (de fábrica, ITU-T G.984.2), `clase_c_plus` o `personalizado`.
 * Inalámbrico: `estandar` (de fábrica) o `personalizado`. El servidor evalúa con ellos cada nivel.
 */
export default class CambiarLimitesSenal extends DomainAction<EntradaCambiarLimitesSenal, LimitesEfectivos> {
    readonly nombre = 'limites_senal.cambiar'

    protected async handle(input: EntradaCambiarLimitesSenal, t: Transaccion): Promise<LimitesEfectivos> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        const { tecnologia, perfil } = input
        if (!PERFILES_DE[tecnologia].includes(perfil)) {
            throw new ValidacionFallida([
                {
                    field: 'perfil',
                    rule: 'tecnologia',
                    message: `Con ${tecnologia} el perfil es ${PERFILES_DE[tecnologia].join(', ')}`,
                },
            ])
        }
        const pedidos = Object.fromEntries(
            Object.entries(input.valores ?? {}).filter(([, v]) => v !== undefined && v !== null),
        )
        const ajenos = Object.keys(pedidos).filter((k) => !NIVELES_DE[tecnologia].includes(k))
        const fijos =
            perfil === 'personalizado'
                ? []
                : Object.keys(pedidos).filter((k) => FIJOS[tecnologia].includes(k))
        if (ajenos.length + fijos.length > 0) {
            throw new ValidacionFallida([
                ...ajenos.map((k) => ({
                    field: `valores.${k}`,
                    rule: 'tecnologia',
                    message: `No es un nivel de ${tecnologia}`,
                })),
                ...fijos.map((k) => ({
                    field: `valores.${k}`,
                    rule: 'perfil',
                    message:
                        'Con un perfil del estándar este nivel es el del estándar: elige «Personalizado»',
                })),
            ])
        }
        const actuales = await limitesDeEmpresa(empresaId, tecnologia, t.trx)
        const base =
            perfil === 'clase_b_plus' || perfil === 'clase_c_plus'
                ? CLASES_OPTICAS[perfil]
                : perfil === 'estandar'
                  ? INALAMBRICO_ESTANDAR
                  : {}
        const valores = structuredClone({ ...actuales.valores, ...base, ...pedidos }) as LimitesSenal
        return guardarLimitesSenal(t, empresaId, tecnologia, input.version, perfil, valores)
    }
}
