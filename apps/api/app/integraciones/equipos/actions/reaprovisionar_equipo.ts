import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, ValidacionFallida } from '#shared/errores'
import { normalizarSerie } from '#inventario/unidades'
import { capacidadesDe, type ComponenteServicio, type TipoServicio } from '#core/tipos_servicio'
import * as smartolt from '#integraciones/equipos/smartolt'
import type { ConfigSmartOlt } from '#integraciones/equipos/configuracion'
import { oltDeInstancia, perfilPara } from '#integraciones/equipos/smartolt_instancias'
import { capacidadesDeModelo, guardarTipoOnu, OnuSinCapacidad } from '#integraciones/equipos/tipos_onu'
import { problemaDeSmartOlt, servicioDelEquipo } from '#integraciones/equipos/tr069'
import { comodatoDe, onuDelServicio, type ComodatoOnu } from '#integraciones/equipos/gestion_onu'

export interface EntradaReaprovisionar {
    servicio_id: number
    /** la serie (o MAC) de la ONU nueva; sin ella, la misma de antes (repetir la autorización) */
    serie?: string | null
    motivo?: string | null
}

export interface SalidaReaprovisionar {
    accion: 'reaprovisionar'
    /** `cambiar_onu`: la ONU autorizada pasó a otra serie; `autorizar`: se autorizó otra vez en SmartOLT */
    modo: 'cambiar_onu' | 'autorizar'
    serie: string
    serie_anterior: string | null
    mensaje: string | null
    comodato: ComodatoOnu | null
}

/**
 * `servicios.reaprovisionar_equipo` (`POST /servicios/:id/equipo/reaprovisionar`, panel; contrato
 * `equipos-olt-acs.md` §10.13; tarjeta «Equipo» integrada, PM 4 dic 2026): volver a aprovisionar la ONU
 * de un servicio ya instalado, en el acto. Admin y técnico.
 *
 * - **La ONU sigue autorizada en SmartOLT y llega otra serie** → `update_sn` (`cambiar_onu`): la nueva
 *   toma la configuración de la anterior. Con la misma serie: `409 equipo_ya_autorizado` (eso es «Volver
 *   a aplicar configuración»).
 * - **La ONU ya no está en SmartOLT** (desaprovisionada o borrada en su web) → se busca la serie entre
 *   las no configuradas y se autoriza con el perfil de la OLT y el plan, con el mismo id externo
 *   (`autorizar`). `409 equipo_no_encontrado`, `409 equipo_en_uso` (autorizada para otro),
 *   `409 perfil_sin_mapear`, `422 onu_sin_capacidad` (servicio con cable y modelo sin CATV).
 * - El comodato no se mueve aquí: la respuesta dice si la unidad en comodato es la ONU nueva
 *   (`comodato.coincide`); si no, el panel ofrece «Cambiar el equipo en comodato…».
 * - Emite `equipo.accion_realizada` (`reaprovisionar`).
 */
export default class ReaprovisionarEquipo extends DomainAction<EntradaReaprovisionar, SalidaReaprovisionar> {
    readonly nombre = 'servicios.reaprovisionar_equipo'

    protected async handle(input: EntradaReaprovisionar, t: Transaccion): Promise<SalidaReaprovisionar> {
        const servicio = await servicioDelEquipo(t, input.servicio_id)
        const { fila, instancia } = await onuDelServicio(t, {
            id: input.servicio_id,
            empresa_id: servicio.empresa_id,
        })
        const config = instancia.config
        const serieAnterior = normalizarSerie(fila.serie)
        const serie = normalizarSerie(input.serie) ?? serieAnterior
        if (!serie) {
            throw new ValidacionFallida([
                { field: 'serie', rule: 'required', message: 'Escribe la serie de la ONU' },
            ])
        }
        if (!smartolt.serieValidaSmartOlt(serie)) {
            throw new ValidacionFallida([
                {
                    field: 'serie',
                    rule: 'formato',
                    message: 'La serie de SmartOLT son 12 letras mayúsculas o dígitos (o una MAC en EPON)',
                },
            ])
        }
        const externo = fila.smartolt_external_id ?? smartolt.idExternoOnu(input.servicio_id)
        let modo: SalidaReaprovisionar['modo']
        let mensaje: string | null = null
        let tipoOnu: string | null = null
        try {
            let actual: smartolt.DetalleOnu | null = null
            if (fila.smartolt_external_id) {
                try {
                    actual = await smartolt.detalles(config, externo, input.servicio_id)
                } catch (error) {
                    if (!smartolt.esOnuInexistente(error)) throw error
                }
            }
            if (actual) {
                if (actual.sn.toUpperCase() === serie) {
                    throw new Conflicto(
                        'La ONU ya está autorizada en SmartOLT con esa serie: usa «Volver a aplicar configuración»',
                        'equipo_ya_autorizado',
                        'La ONU ya está autorizada',
                    )
                }
                try {
                    const r = await smartolt.cambiarSerie(config, externo, serie, input.servicio_id)
                    mensaje = r.mensaje
                } catch (error) {
                    if (error instanceof smartolt.ErrorSmartOlt && error.status === 400) {
                        throw new ValidacionFallida([
                            { field: 'serie', rule: 'smartolt', message: error.message },
                        ])
                    }
                    throw error
                }
                modo = 'cambiar_onu'
            } else {
                tipoOnu = await this.autorizar(t, input.servicio_id, instancia.id, config, serie, externo)
                modo = 'autorizar'
            }
        } catch (error) {
            throw problemaDeSmartOlt(error)
        }
        await t.trx.from('integraciones.equipos_servicio').where('servicio_id', input.servicio_id).update({
            serie,
            smartolt_external_id: externo,
            smartolt_instancia_id: instancia.id,
            smartolt_onu_tipo: tipoOnu,
            smartolt_tr069: null,
            smartolt_tr069_leido_en: null,
            actualizado_en: new Date(),
        })
        if (tipoOnu) await guardarTipoOnu(input.servicio_id, tipoOnu, t.trx)
        await t.trx.from('integraciones.equipos_lecturas').where('servicio_id', input.servicio_id).delete()
        t.anotarAuditoria({ modo, serie_anterior: serieAnterior, instancia_id: instancia.id })
        await t.emit('equipo.accion_realizada', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            accion: 'reaprovisionar',
            fuente: 'smartolt_omci',
            encolada: false,
        })
        return {
            accion: 'reaprovisionar',
            modo,
            serie,
            serie_anterior: serieAnterior,
            mensaje,
            comodato: await comodatoDe(input.servicio_id, serie),
        }
    }

    /** Autoriza la serie con el perfil de su OLT y el plan (como el aprovisionamiento) y devuelve su tipo. */
    private async autorizar(
        t: Transaccion,
        servicioId: number,
        instanciaId: number,
        config: ConfigSmartOlt,
        serie: string,
        externo: string,
    ): Promise<string | null> {
        const autorizadas = await smartolt.detallesPorSerie(config, serie, servicioId)
        const ya = autorizadas.find((o) => o.unique_external_id)
        if (ya && ya.unique_external_id !== externo) {
            throw new Conflicto(
                'La ONU ya está autorizada en SmartOLT para otro cliente',
                'equipo_en_uso',
                'Equipo en uso',
            )
        }
        if (ya) return ya.onu_type_name
        const onu = await smartolt.buscarSinConfigurar(config, serie, servicioId)
        if (!onu) {
            throw new Conflicto(
                'La ONU no aparece sin autorizar en la OLT: revisa que esté conectada y encendida',
                'equipo_no_encontrado',
                'ONU no encontrada',
            )
        }
        const servicio = (await t.trx
            .from('core.servicios as s')
            .leftJoin('network.planes as p', 'p.id', 's.plan_id')
            .where('s.id', servicioId)
            .select('s.plan_id', 's.tipo_servicio', 'p.componentes')
            .first()) as {
            plan_id: number
            tipo_servicio: TipoServicio
            componentes: ComponenteServicio[] | null
        }
        const caps = await capacidadesDeModelo(instanciaId, onu.onu_type_name, t.trx)
        if (
            capacidadesDe(servicio.tipo_servicio, servicio.componentes).corteSmartolt &&
            caps.catv === false
        ) {
            throw new OnuSinCapacidad('catv', caps)
        }
        const ref = await oltDeInstancia(instanciaId, onu.olt_id, t.trx)
        const perfil = ref ? await perfilPara(Number(ref.id), Number(servicio.plan_id), t.trx) : null
        if (!perfil) {
            throw new Conflicto(
                `La OLT ${onu.olt_id} de SmartOLT no tiene perfil de autorización para el plan del servicio`,
                'perfil_sin_mapear',
                'Sin perfil de autorización',
            )
        }
        const entrada: smartolt.EntradaAutorizar = {
            olt_id: onu.olt_id,
            pon_type: onu.pon_type,
            sn: onu.sn,
            board: onu.board,
            port: onu.port,
            authorization_preset_id: perfil.authorization_preset_id,
            onu_external_id: externo,
        }
        try {
            await smartolt.autorizar(config, entrada, servicioId)
        } catch (error) {
            if (
                !(error instanceof smartolt.ErrorSmartOlt) ||
                error.codigo !== 'specify_onu_type' ||
                !onu.onu_type_name
            ) {
                throw error
            }
            await smartolt.autorizar(config, { ...entrada, onu_type: onu.onu_type_name }, servicioId)
        }
        return onu.onu_type_name
    }
}
