import { DomainAction, type Transaccion } from '#shared/domain_action'
import { TABLA_CONECTOR_IRIS } from '#integraciones/iris/configuracion'
import {
    normalizarCapacidadesIris,
    type CapacidadesIrisGuardadas,
    type MotivoRelecturaIris,
} from '#integraciones/iris/capacidades_iris'

export interface EntradaRegistrarCapacidadesIris extends CapacidadesIrisGuardadas {
    motivo: MotivoRelecturaIris
}

export interface SalidaRegistrarCapacidadesIris {
    cambio: boolean
}

/**
 * `iris.registrar_capacidades` (contrato Iris 0.15.0 §4.6, G1 a G3): guarda en el conector las marcas
 * que Iris declaró en `GET …/argosisp/capacidades` (`tipo_servicio`, `corte_manual`, `mensajeria[]`),
 * con diff en `audit.cambios`. La llama `releerCapacidadesIris` solo cuando la lectura difiere de lo
 * guardado; con la fila bloqueada vuelve a comparar, así dos copias del worker no escriben dos veces
 * (la segunda sale `cambio: false` y no deja fila). Sin conector, no hace nada. No emite eventos: los
 * envíos y notify leen las marcas de la base en cada uso.
 */
export default class RegistrarCapacidadesIris extends DomainAction<
    EntradaRegistrarCapacidadesIris,
    SalidaRegistrarCapacidadesIris
> {
    readonly nombre = 'iris.registrar_capacidades'

    protected override auditarExito(salida: SalidaRegistrarCapacidadesIris): boolean {
        return salida.cambio
    }

    protected async handle(
        input: EntradaRegistrarCapacidadesIris,
        t: Transaccion,
    ): Promise<SalidaRegistrarCapacidadesIris> {
        t.fijarEmpresa(null)
        const fila = (await t.trx
            .from(TABLA_CONECTOR_IRIS)
            .where('id', 1)
            .forUpdate()
            .select('capacidades_iris')
            .first()) as { capacidades_iris: unknown } | null
        if (!fila) return { cambio: false }
        t.fijarEntidad('conector_iris', 1)
        const nuevas: CapacidadesIrisGuardadas = {
            contrato_conector: input.contrato_conector,
            contrato_iris: input.contrato_iris,
            capacidades: normalizarCapacidadesIris(input.capacidades),
        }
        const antes = fila.capacidades_iris
            ? ((typeof fila.capacidades_iris === 'string'
                  ? JSON.parse(fila.capacidades_iris)
                  : fila.capacidades_iris) as CapacidadesIrisGuardadas)
            : null
        const plano = (v: CapacidadesIrisGuardadas | null) =>
            v
                ? JSON.stringify({
                      contrato_conector: v.contrato_conector ?? null,
                      contrato_iris: v.contrato_iris ?? null,
                      capacidades: normalizarCapacidadesIris(v.capacidades),
                  })
                : null
        if (plano(antes) === plano(nuevas)) return { cambio: false }
        await t.trx
            .from(TABLA_CONECTOR_IRIS)
            .where('id', 1)
            .update({ capacidades_iris: JSON.stringify(nuevas), capacidades_iris_en: new Date() })
        await t.registrarCambios(
            { tipo: 'conector_iris', id: 1 },
            { capacidades_iris: antes ? plano(antes) : null },
            { capacidades_iris: plano(nuevas) },
        )
        return { cambio: true }
    }
}
