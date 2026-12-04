import { DomainAction, type Transaccion } from '#shared/domain_action'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import {
    limitesDeFabrica,
    PERFILES_DE,
    type LimitesEfectivos,
    type TecnologiaSenal,
} from '#integraciones/equipos/limites_senal'
import { guardarLimitesSenal } from '#integraciones/equipos/actions/cambiar_limites_senal'

/**
 * `limites_senal.restablecer` (`POST /integraciones/equipos/limites-senal/restablecer`, solo
 * admin; §10.14): la empresa activa vuelve a los valores de fábrica de la tecnología (fibra: clase B+ de
 * ITU-T G.984.2 con temperatura y CATV del tablero; inalámbrico: los umbrales de uso común). Con `version`
 * (409), diff y `equipos.config_cambiada`.
 */
export default class RestablecerLimitesSenal extends DomainAction<
    { tecnologia: TecnologiaSenal; version: number },
    LimitesEfectivos
> {
    readonly nombre = 'limites_senal.restablecer'

    protected async handle(
        input: { tecnologia: TecnologiaSenal; version: number },
        t: Transaccion,
    ): Promise<LimitesEfectivos> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        return guardarLimitesSenal(
            t,
            empresaId,
            input.tecnologia,
            input.version,
            PERFILES_DE[input.tecnologia][0]!,
            limitesDeFabrica(input.tecnologia),
        )
    }
}
