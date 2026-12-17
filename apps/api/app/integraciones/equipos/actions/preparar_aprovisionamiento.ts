import { DomainAction, type Transaccion } from '#shared/domain_action'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { descifrar } from '#shared/cifrado'
import type { CausaAprovisionamiento } from '#shared/eventos'
import { acsDeEmpresa, type AcsEmpresa } from '#integraciones/equipos/acs'
import {
    instanciaParaServicio,
    leerInstancia,
    oltDeInstancia,
    perfilPara,
    type InstanciaSmartOlt,
} from '#integraciones/equipos/smartolt_instancias'
import { ErrorEquipos } from '#integraciones/equipos/http'
import * as smartolt from '#integraciones/equipos/smartolt'
import * as genieacs from '#integraciones/equipos/genieacs'
import {
    ESPERAS_REINTENTO_S,
    estadoPaso,
    leerAprovisionamiento,
    marcarPaso,
    type FilaAprovisionamiento,
    type NombrePaso,
    type Paso,
} from '#integraciones/equipos/aprovisionamientos'
import { terminarFallido } from '#integraciones/equipos/actions/fallar_aprovisionamiento'
import { detectarTr069, usaTr069 } from '#integraciones/equipos/tr069'
import { capacidadesDeModelo, OnuSinCapacidad } from '#integraciones/equipos/tipos_onu'
import { capacidadesDe, type ComponenteServicio, type TipoServicio } from '#core/tipos_servicio'

/** Tope de vueltas (reintentos de pasos y de la activación) antes de darlo por fallido. */
export const MAX_INTENTOS = ESPERAS_REINTENTO_S.length + 4

/** Un paso no se pudo hacer: con qué causa y si vale la pena reintentar solo. */
export class FalloPaso extends Error {
    constructor(
        readonly paso: NombrePaso,
        readonly causa: CausaAprovisionamiento,
        message: string,
        /** se reintenta solo (`ESPERAS_REINTENTO_S`) */
        readonly transitorio: boolean,
        /** `reintentable` del contrato si se da por perdido */
        readonly reintentable = transitorio,
    ) {
        super(message)
    }
}

export interface ResultadoPreparar {
    resultado: 'activar' | 'reintentar' | 'fallido' | 'omitido'
}

/**
 * `equipos.preparar_aprovisionamiento` (worker, actor sistema): hace los pasos `equipo` y `wifi` de
 * un aprovisionamiento (A32) con SmartOLT y GenieACS. Cada comando queda en `audit.red`.
 *
 * - **ONT** (SmartOLT): si la serie ya está autorizada con el id externo de Argos (`argos<servicio>`),
 *   el paso ya estaba hecho (reintento); con otro id externo → `equipo_en_uso`. Si no, la busca entre
 *   las no configuradas (`equipo_no_encontrado`, se reintenta: puede no haber encendido aún), toma el
 *   perfil de su OLT y plan (`perfil_sin_mapear`) y la autoriza en línea (`sin_puerto` si el PON está
 *   lleno; `olt_sin_respuesta` si SmartOLT no responde). Lee la señal al final, si puede.
 * - **ACS** (GenieACS), cuando el equipo es un router TR-069, cuando hay Wi-Fi inicial o cuando la
 *   empresa configura PPPoE por el ACS: busca el dispositivo por serie o MAC (`equipo_no_encontrado`
 *   si no contactó al ACS, se reintenta), y con `setParameterValues` pone PPPoE (paso `equipo`) y el
 *   Wi-Fi (paso `wifi`), en TR-098 o TR-181 según el modelo de datos del equipo (`acs_sin_respuesta`).
 * - Un fallo transitorio se reintenta a los 30 s, 1, 2 y 4 min (antes de los 10 min en que Iris
 *   consulta); después queda `fallido` con `reintentable: true`. Uno de negocio termina en el acto.
 * - Con los pasos listos devuelve `activar`: IP, comodato y activación los hace
 *   `equipos.activar_aprovisionamiento` en su propia transacción.
 */
export default class PrepararAprovisionamiento extends DomainAction<{ id: number }, ResultadoPreparar> {
    readonly nombre = 'equipos.preparar_aprovisionamiento'

    protected async handle(input: { id: number }, t: Transaccion): Promise<ResultadoPreparar> {
        const fila = await leerAprovisionamiento(input.id, t.trx, { bloquear: true })
        if (!fila || fila.estado !== 'en_proceso') return { resultado: 'omitido' }
        t.fijarEmpresa(fila.empresa_id)
        t.fijarEntidad('aprovisionamiento', fila.id)
        const servicio = (await t.trx
            .from('core.servicios as s')
            .leftJoin('network.planes as p', 'p.id', 's.plan_id')
            .where('s.id', fila.servicio_id)
            .select('s.estado', 's.plan_id', 's.user_ppp', 's.pass_ppp', 's.tipo_servicio', 'p.componentes')
            .first()) as {
            estado: string
            plan_id: number
            user_ppp: string | null
            pass_ppp: string | null
            tipo_servicio: TipoServicio
            componentes: ComponenteServicio[] | null
        } | null
        if (!servicio || servicio.estado !== 'pendiente_instalacion') {
            await terminarFallido(t, fila, fila.pasos, {
                causa: 'servicio_no_pendiente',
                reintentable: false,
                detalle: `El servicio ya no está pendiente de instalación (está ${servicio?.estado ?? 'eliminado'})`,
            })
            return { resultado: 'fallido' }
        }
        if (fila.intentos >= MAX_INTENTOS) {
            await terminarFallido(t, fila, fila.pasos, {
                causa: 'otro',
                reintentable: true,
                detalle:
                    'No se pudo terminar después de varios intentos; revisa la bitácora y vuelve a intentarlo',
            })
            return { resultado: 'fallido' }
        }
        const acs = await acsDeEmpresa(fila.empresa_id, t.trx)
        let pasos = fila.pasos
        const datos = {
            smartolt_external_id: fila.smartolt_external_id,
            smartolt_instancia_id: fila.smartolt_instancia_id,
            acs_device_id: fila.acs_device_id,
            senal: fila.senal,
            onu_tipo: (fila.equipo.onu_tipo ?? null) as string | null,
        }
        try {
            await this.revisarEnUso(t, fila)
            if (estadoPaso(pasos, 'equipo') === 'pendiente') {
                if (fila.equipo.tipo === 'ont') {
                    const cable = capacidadesDe(servicio.tipo_servicio, servicio.componentes).corteSmartolt
                    const r = await this.autorizarOnt(t, fila, Number(servicio.plan_id), cable)
                    datos.smartolt_external_id = r.externo
                    datos.smartolt_instancia_id = r.instanciaId
                    if (r.onuTipo) datos.onu_tipo = r.onuTipo
                    await this.tr069Ont(t, fila, r.instanciaId, r.externo, servicio, r.onuTipo)
                }
                if (this.usaAcs(fila, acs)) {
                    const disp = await this.dispositivo(fila, acs)
                    datos.acs_device_id = disp.id
                    if (this.pppoePorAcs(fila, acs) && servicio.user_ppp && servicio.pass_ppp) {
                        const p = genieacs.PARAMETROS[disp.modelo_datos ?? 'tr098']
                        await this.aplicar(fila, acs, disp, 'equipo', [
                            [p.pppUsuario, servicio.user_ppp],
                            [p.pppClave, descifrar(servicio.pass_ppp)],
                        ])
                    }
                }
                pasos = marcarPaso(pasos, 'equipo', 'hecho')
            }
            if (estadoPaso(pasos, 'wifi') === 'pendiente' && fila.equipo.wifi_por === 'smartolt') {
                // §10.4: Wi-Fi de la ONT por el TR-069 de SmartOLT; si la ONU no lo tiene, el ACS
                const hecho = await this.wifiSmartOlt(
                    t,
                    fila,
                    datos.smartolt_instancia_id,
                    datos.smartolt_external_id,
                    datos.onu_tipo,
                )
                if (hecho) pasos = marcarPaso(pasos, 'wifi', 'hecho')
            }
            if (estadoPaso(pasos, 'wifi') === 'pendiente') {
                const disp = await this.dispositivo(fila, acs)
                datos.acs_device_id = disp.id
                const p = genieacs.PARAMETROS[disp.modelo_datos ?? 'tr098']
                const valores: Array<[string, string]> = []
                if (fila.wifi_ssid_cifrado) valores.push([p.ssid, descifrar(fila.wifi_ssid_cifrado)])
                if (fila.wifi_clave_cifrada) valores.push([p.clave, descifrar(fila.wifi_clave_cifrada)])
                if (valores.length > 0) await this.aplicar(fila, acs, disp, 'wifi', valores)
                pasos = marcarPaso(pasos, 'wifi', 'hecho')
            }
            const instancia = datos.smartolt_instancia_id
                ? await leerInstancia(datos.smartolt_instancia_id, t.trx)
                : null
            if (
                fila.equipo.tipo === 'ont' &&
                datos.smartolt_external_id &&
                instancia?.config &&
                !datos.senal
            ) {
                datos.senal = await smartolt
                    .senal(instancia.config, datos.smartolt_external_id, fila.servicio_id)
                    .catch(() => null)
            }
        } catch (error) {
            if (!(error instanceof FalloPaso)) throw error
            return this.fallo(t, fila, pasos, datos, error)
        }

        await t.trx
            .from('integraciones.aprovisionamientos')
            .where('id', fila.id)
            .update({
                pasos: JSON.stringify(pasos),
                smartolt_external_id: datos.smartolt_external_id,
                smartolt_instancia_id: datos.smartolt_instancia_id,
                acs_device_id: datos.acs_device_id,
                senal: datos.senal ? JSON.stringify(datos.senal) : null,
                equipo: JSON.stringify({ ...fila.equipo, onu_tipo: datos.onu_tipo }),
                intentos: fila.intentos + 1,
                // si la activación se cae sin respuesta (proceso caído), el cron la retoma en 1 min
                proximo_intento_en: new Date(Date.now() + 60_000),
                updated_at: new Date(),
            })
        return { resultado: 'activar' }
    }

    /**
     * TR-069 de SmartOLT en la ONT recién autorizada (§10.4, PM 3 dic 2026):
     * - con un perfil TR-069 en la cuenta y sin apagado a mano, `enable_tr069` con ese perfil e interfaz.
     *   Si falla no tumba la instalación (la ONU navega igual): queda en la auditoría y el Wi-Fi o el
     *   PPPoE por TR-069 caen a su respaldo o fallan en su paso;
     * - sin ACS al aceptar y la cuenta con `pppoe_por_tr069`: usuario y clave PPPoE del servicio por
     *   `set_onu_wan_mode_pppoe` con `configuration_method=TR069` (SmartOLT solo acepta letras y dígitos).
     */
    private async tr069Ont(
        t: Transaccion,
        fila: FilaAprovisionamiento,
        instanciaId: number,
        externo: string,
        servicio: { user_ppp: string | null; pass_ppp: string | null },
        onuTipo: string | null,
    ): Promise<void> {
        const instancia = await leerInstancia(instanciaId, t.trx)
        if (!instancia?.operativa || !instancia.config) return
        // §10.10: un modelo genérico o sin ruteo no recibe TR-069 ni PPPoE (se anota y no se llama)
        const caps = await capacidadesDeModelo(instanciaId, onuTipo, t.trx)
        if (caps.tr069 === false) {
            t.anotarAuditoria({ tr069_omitido: { modelo: caps.modelo, generica: caps.generica } })
            return
        }
        if (instancia.tr069Perfil && !instancia.tr069Bloqueado) {
            try {
                const r = await smartolt.activarTr069(
                    instancia.config,
                    externo,
                    instancia.tr069Perfil,
                    instancia.tr069Interfaz,
                    fila.servicio_id,
                )
                t.anotarAuditoria({ tr069_activado: { perfil: instancia.tr069Perfil, encolado: r.encolada } })
            } catch (error) {
                if (!(error instanceof smartolt.ErrorSmartOlt || error instanceof ErrorEquipos)) throw error
                t.anotarAuditoria({ tr069_activado: { error: mensajeErrorSeguro(error) } })
            }
        }
        if (!fila.equipo.pppoe_por_smartolt || !instancia.pppoePorTr069 || !usaTr069(instancia)) return
        if (caps.pppoe === false) return
        if (!servicio.user_ppp || !servicio.pass_ppp) return
        const clave = descifrar(servicio.pass_ppp)
        if (!smartolt.pppoeValidoSmartOlt(servicio.user_ppp, clave)) {
            throw new FalloPaso(
                'equipo',
                'otro',
                'SmartOLT solo acepta usuario y clave PPPoE con letras y dígitos (hasta 64): cámbialos en el servicio o apaga «PPPoE por TR-069» en la cuenta',
                false,
                true,
            )
        }
        try {
            const r = await smartolt.pppoePorTr069(
                instancia.config,
                externo,
                servicio.user_ppp,
                clave,
                fila.servicio_id,
            )
            t.anotarAuditoria({ pppoe_por: 'smartolt_tr069', encolado: r.encolada })
        } catch (error) {
            if (error instanceof ErrorEquipos) {
                throw new FalloPaso(
                    'equipo',
                    'olt_sin_respuesta',
                    mensajeErrorSeguro(error),
                    error.transitorio,
                    true,
                )
            }
            if (!(error instanceof smartolt.ErrorSmartOlt)) throw error
            if (error.codigo === 'onu_busy' || error.status === 429) {
                throw new FalloPaso('equipo', 'olt_sin_respuesta', mensajeErrorSeguro(error), true, true)
            }
            throw new FalloPaso('equipo', 'otro', mensajeErrorSeguro(error), false, true)
        }
    }

    /** ¿El paso `equipo` pasa por el ACS? (el Wi-Fi por SmartOLT no lo pide, §10.4) */
    private usaAcs(fila: FilaAprovisionamiento, acs: AcsEmpresa): boolean {
        return (
            fila.equipo.tipo === 'router_tr069' ||
            (Boolean(fila.wifi_clave_cifrada || fila.wifi_ssid_cifrado) &&
                fila.equipo.wifi_por !== 'smartolt') ||
            this.pppoePorAcs(fila, acs)
        )
    }

    /**
     * Paso `wifi` por el TR-069 de SmartOLT (§10.4): lee `get_onu_details`; con TR-069 activo cambia el
     * SSID principal de 2.4 GHz y de 5 GHz (si la ONU no tiene 5 GHz, SmartOLT responde
     * `wifi_band_not_found` y se sigue). Devuelve false si la ONU no tiene el TR-069 de SmartOLT y la
     * empresa tiene ACS: entonces el paso sigue por el ACS (respaldo). Recién autorizada, la ONU tarda
     * unos minutos en conectarse al ACS de SmartOLT: se reintenta (`acs_sin_respuesta`).
     */
    private async wifiSmartOlt(
        t: Transaccion,
        fila: FilaAprovisionamiento,
        instanciaId: number | null,
        externo: string | null,
        onuTipo: string | null,
    ): Promise<boolean> {
        const instancia = instanciaId ? await leerInstancia(instanciaId, t.trx) : null
        const acs = await acsDeEmpresa(fila.empresa_id, t.trx)
        const respaldo = (motivo: string): boolean => {
            if (acs.operativo) {
                t.anotarAuditoria({ wifi_por: 'acs', motivo_respaldo: motivo })
                return false
            }
            throw new FalloPaso('wifi', 'acs_sin_respuesta', motivo, false, true)
        }
        if (!instancia?.operativa || !instancia.config || !externo) {
            return respaldo('La instancia de SmartOLT de la ONT no está operativa')
        }
        if (!usaTr069(instancia)) return respaldo('La cuenta de SmartOLT no usa su TR-069')
        const caps = await capacidadesDeModelo(instancia.id, onuTipo, t.trx)
        if (caps.wifi === false) {
            throw new FalloPaso('wifi', 'otro', new OnuSinCapacidad('wifi', caps).message, false)
        }
        try {
            const detalle = await smartolt.detalles(instancia.config, externo, fila.servicio_id)
            const estado = detalle ? smartolt.estadoTr069(detalle) : 'apagado'
            if (estado === 'apagado') return respaldo('La ONU no tiene TR-069 activo en SmartOLT')
            if (estado === 'sin_conexion') {
                throw new FalloPaso(
                    'wifi',
                    'acs_sin_respuesta',
                    'La ONU todavía no se conectó al TR-069 de SmartOLT',
                    true,
                    true,
                )
            }
            const ssid = fila.wifi_ssid_cifrado ? descifrar(fila.wifi_ssid_cifrado) : null
            const clave = fila.wifi_clave_cifrada ? descifrar(fila.wifi_clave_cifrada) : null
            await smartolt.cambiarWifi(
                instancia.config,
                externo,
                { banda: '2.4', ssid, clave },
                fila.servicio_id,
            )
            try {
                await smartolt.cambiarWifi(
                    instancia.config,
                    externo,
                    { banda: '5', ssid, clave },
                    fila.servicio_id,
                )
            } catch (error) {
                if (!(error instanceof smartolt.ErrorSmartOlt && error.codigo === 'wifi_band_not_found')) {
                    throw error
                }
            }
            t.anotarAuditoria({ wifi_por: 'smartolt' })
            await detectarTr069(instancia, fila.servicio_id, 'set_wifi_settings')
            return true
        } catch (error) {
            if (error instanceof FalloPaso) throw error
            if (error instanceof ErrorEquipos) {
                throw new FalloPaso(
                    'wifi',
                    'olt_sin_respuesta',
                    mensajeErrorSeguro(error),
                    error.transitorio,
                    true,
                )
            }
            if (error instanceof smartolt.ErrorSmartOlt) {
                const c = error.codigo ?? ''
                if (smartolt.CODIGOS_NO_INTEGRADO.includes(c)) {
                    return respaldo('El perfil TR-069 de la ONU no es el integrado de SmartOLT')
                }
                if (
                    ['onu_offline', 'tr069_device_not_connected', 'onu_busy'].includes(c) ||
                    error.status === 429
                ) {
                    throw new FalloPaso('wifi', 'acs_sin_respuesta', mensajeErrorSeguro(error), true, true)
                }
                throw new FalloPaso('wifi', 'otro', mensajeErrorSeguro(error), false)
            }
            throw error
        }
    }

    /**
     * PPPoE por el ACS: se decidió al aceptar (`equipo.pppoe_por_acs`, §4.3). Los pedidos aceptados antes
     * del lote 2 no lo traen: entonces vale el ajuste actual del ACS si está operativo.
     */
    private pppoePorAcs(fila: FilaAprovisionamiento, acs: AcsEmpresa): boolean {
        if (typeof fila.equipo.pppoe_por_acs === 'boolean') return fila.equipo.pppoe_por_acs
        return acs.operativo && acs.pppoePorAcs
    }

    /** La serie o la MAC ya están en otro servicio (inventario o equipo gestionado). */
    private async revisarEnUso(t: Transaccion, fila: FilaAprovisionamiento) {
        const { serie, mac, unidad_id: unidadId } = fila.equipo
        if (unidadId) {
            const u = (await t.trx
                .from('inventario.unidades')
                .where('id', unidadId)
                .select('estado', 'servicio_id')
                .first()) as { estado: string; servicio_id: number | null } | null
            if (
                u &&
                u.servicio_id !== null &&
                Number(u.servicio_id) !== fila.servicio_id &&
                u.estado === 'en_comodato'
            ) {
                throw new FalloPaso(
                    'equipo',
                    'equipo_en_uso',
                    'El equipo está en comodato en otro servicio',
                    false,
                )
            }
        }
        const otro = await t.trx
            .from('integraciones.equipos_servicio as e')
            .join('core.servicios as s', 's.id', 'e.servicio_id')
            .whereNot('e.servicio_id', fila.servicio_id)
            .whereNot('s.estado', 'retirado')
            .where((q) => {
                if (serie) q.orWhereRaw('upper(e.serie) = ?', [serie])
                if (mac) q.orWhere('e.mac', mac)
            })
            .select('e.servicio_id')
            .first()
        if ((serie || mac) && otro) {
            throw new FalloPaso(
                'equipo',
                'equipo_en_uso',
                'La serie o la MAC ya están en otro servicio',
                false,
            )
        }
    }

    /**
     * La instancia de SmartOLT del pedido (§4.2) y la ONT autorizada en ella. La autorización usa la OLT,
     * la placa y el puerto **que dice SmartOLT** para esa ONT; si no es la OLT esperada por la red de
     * acceso de Argos, no falla y queda `olt_distinta` en la auditoría.
     */
    private async elegirInstancia(
        t: Transaccion,
        fila: FilaAprovisionamiento,
    ): Promise<{
        instancia: InstanciaSmartOlt
        oltEsperada: { id: number; smartolt_olt_id: string } | null
    }> {
        const serie = fila.equipo.serie!
        const eleccion = await instanciaParaServicio(
            { id: fila.servicio_id, empresa_id: fila.empresa_id },
            (fila.planta as { olt?: string | null } | null) ?? null,
            {
                instanciaGuardada: fila.smartolt_instancia_id,
                cliente: t.trx,
                buscar: async (inst) => {
                    const so = inst.config!
                    const autorizadas = await smartolt.detallesPorSerie(so, serie, fila.servicio_id)
                    if (autorizadas.some((o) => o.unique_external_id)) return true
                    return Boolean(await smartolt.buscarSinConfigurar(so, serie, fila.servicio_id))
                },
            },
        )
        if (eleccion.origen === 'ambigua') {
            throw new FalloPaso('equipo', 'otro', 'La ONT aparece en más de una instancia de SmartOLT', false)
        }
        if (!eleccion.instancia) {
            if (eleccion.candidatas.length === 0) {
                throw new FalloPaso(
                    'equipo',
                    'olt_sin_respuesta',
                    'La empresa no tiene una instancia de SmartOLT encendida y probada',
                    false,
                    true,
                )
            }
            if (eleccion.errores.length > 0) {
                throw new FalloPaso(
                    'equipo',
                    'olt_sin_respuesta',
                    `SmartOLT no respondió: ${eleccion.errores.join(' · ')}`,
                    true,
                    true,
                )
            }
            throw new FalloPaso(
                'equipo',
                'equipo_no_encontrado',
                'La ONT no aparece en ninguna instancia de SmartOLT: revisa que esté conectada y encendida',
                true,
            )
        }
        if (!eleccion.instancia.operativa || !eleccion.instancia.config) {
            throw new FalloPaso(
                'equipo',
                'olt_sin_respuesta',
                `La instancia «${eleccion.instancia.nombre}» de SmartOLT está apagada o sin probar`,
                false,
                true,
            )
        }
        return { instancia: eleccion.instancia, oltEsperada: eleccion.oltEsperada }
    }

    private async autorizarOnt(
        t: Transaccion,
        fila: FilaAprovisionamiento,
        planId: number,
        cable: boolean,
    ): Promise<{ externo: string; instanciaId: number; onuTipo: string | null }> {
        const { instancia, oltEsperada } = await this.elegirInstancia(t, fila)
        const so = instancia.config!
        const instanciaId = instancia.id
        const serie = fila.equipo.serie!
        const externo = smartolt.idExternoOnu(fila.servicio_id)
        try {
            const autorizadas = await smartolt.detallesPorSerie(so, serie, fila.servicio_id)
            const ya = autorizadas.find((o) => o.unique_external_id)
            if (ya?.unique_external_id === externo) {
                return { externo, instanciaId, onuTipo: ya.onu_type_name }
            }
            if (ya) {
                throw new FalloPaso(
                    'equipo',
                    'equipo_en_uso',
                    'La ONT ya está autorizada en SmartOLT para otro cliente',
                    false,
                )
            }
            const onu = await smartolt.buscarSinConfigurar(so, serie, fila.servicio_id)
            if (!onu) {
                throw new FalloPaso(
                    'equipo',
                    'equipo_no_encontrado',
                    'La ONT no aparece en la OLT: revisa que esté conectada y encendida',
                    true,
                )
            }
            // §10.10: un servicio con cable en una ONU cuyo modelo no tiene CATV falla antes de autorizarla
            const caps = await capacidadesDeModelo(instanciaId, onu.onu_type_name, t.trx)
            if (cable && caps.catv === false) {
                throw new FalloPaso('equipo', 'otro', new OnuSinCapacidad('catv', caps).message, false)
            }
            if (oltEsperada && oltEsperada.smartolt_olt_id !== onu.olt_id) {
                t.anotarAuditoria({
                    olt_distinta: { esperada: oltEsperada.smartolt_olt_id, real: onu.olt_id },
                })
            }
            const ref = await oltDeInstancia(instanciaId, onu.olt_id, t.trx)
            const perfil = ref ? await perfilPara(Number(ref.id), planId, t.trx) : null
            if (!perfil) {
                throw new FalloPaso(
                    'equipo',
                    'perfil_sin_mapear',
                    `La OLT ${onu.olt_id} de la instancia «${instancia.nombre}» de SmartOLT no tiene perfil de autorización para el plan del servicio`,
                    false,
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
                await smartolt.autorizar(so, entrada, fila.servicio_id)
            } catch (error) {
                if (
                    !(error instanceof smartolt.ErrorSmartOlt) ||
                    error.codigo !== 'specify_onu_type' ||
                    !onu.onu_type_name
                ) {
                    throw error
                }
                await smartolt.autorizar(so, { ...entrada, onu_type: onu.onu_type_name }, fila.servicio_id)
            }
            return { externo, instanciaId, onuTipo: onu.onu_type_name }
        } catch (error) {
            if (error instanceof FalloPaso) throw error
            if (error instanceof ErrorEquipos) {
                throw new FalloPaso(
                    'equipo',
                    'olt_sin_respuesta',
                    mensajeErrorSeguro(error),
                    error.transitorio,
                    true,
                )
            }
            if (error instanceof smartolt.ErrorSmartOlt) {
                const m = mensajeErrorSeguro(error)
                if (/PON port is full/i.test(m)) throw new FalloPaso('equipo', 'sin_puerto', m, false)
                if (/preset/i.test(error.codigo ?? '')) {
                    throw new FalloPaso('equipo', 'perfil_sin_mapear', m, false)
                }
                if (/in progress|not responding|unable to process/i.test(m)) {
                    throw new FalloPaso('equipo', 'olt_sin_respuesta', m, true)
                }
                throw new FalloPaso('equipo', 'otro', m, false)
            }
            throw error
        }
    }

    private async dispositivo(
        fila: FilaAprovisionamiento,
        config: AcsEmpresa,
    ): Promise<genieacs.DispositivoAcs> {
        const acs = config.genieacs
        if (!acs || !config.operativo) {
            throw new FalloPaso(
                'equipo',
                'acs_sin_respuesta',
                'El ACS de la empresa está apagado o sin probar',
                false,
                true,
            )
        }
        try {
            const { serie, mac } = fila.equipo
            const disp =
                (fila.acs_device_id
                    ? await genieacs.porId(acs, fila.acs_device_id, fila.servicio_id)
                    : null) ??
                (serie ? await genieacs.porSerie(acs, serie, fila.servicio_id) : null) ??
                (mac ? await genieacs.porMac(acs, mac, fila.servicio_id) : null)
            if (!disp) {
                throw new FalloPaso(
                    'equipo',
                    'equipo_no_encontrado',
                    'El equipo todavía no contactó al ACS (TR-069): revisa que tenga la URL del ACS y salida a internet',
                    true,
                )
            }
            return disp
        } catch (error) {
            if (error instanceof ErrorEquipos) {
                throw new FalloPaso(
                    'equipo',
                    'acs_sin_respuesta',
                    mensajeErrorSeguro(error),
                    error.transitorio,
                    true,
                )
            }
            throw error
        }
    }

    private async aplicar(
        fila: FilaAprovisionamiento,
        config: AcsEmpresa,
        disp: genieacs.DispositivoAcs,
        paso: NombrePaso,
        valores: Array<[string, string]>,
    ) {
        let r: genieacs.ResultadoTarea
        try {
            r = await genieacs.tarea(
                config.genieacs!,
                disp.id,
                genieacs.setParametros(valores),
                fila.servicio_id,
            )
        } catch (error) {
            if (error instanceof ErrorEquipos) {
                if (error.status === 404) {
                    throw new FalloPaso(
                        paso,
                        'equipo_no_encontrado',
                        'El equipo ya no está registrado en el ACS',
                        true,
                    )
                }
                throw new FalloPaso(
                    paso,
                    'acs_sin_respuesta',
                    mensajeErrorSeguro(error),
                    error.transitorio,
                    true,
                )
            }
            throw error
        }
        if (r === 'sin_respuesta') {
            throw new FalloPaso(paso, 'acs_sin_respuesta', 'El equipo no respondió al ACS a tiempo', true)
        }
        if (r === 'rechazada') {
            throw new FalloPaso(paso, 'otro', 'El equipo rechazó la configuración por TR-069', false)
        }
    }

    private async fallo(
        t: Transaccion,
        fila: FilaAprovisionamiento,
        pasos: Paso[],
        datos: {
            smartolt_external_id: string | null
            smartolt_instancia_id: number | null
            acs_device_id: string | null
            senal: unknown
        },
        error: FalloPaso,
    ): Promise<ResultadoPreparar> {
        const espera = ESPERAS_REINTENTO_S[fila.intentos]
        if (error.transitorio && espera !== undefined) {
            await t.trx
                .from('integraciones.aprovisionamientos')
                .where('id', fila.id)
                .update({
                    pasos: JSON.stringify(pasos),
                    smartolt_external_id: datos.smartolt_external_id,
                    smartolt_instancia_id: datos.smartolt_instancia_id,
                    acs_device_id: datos.acs_device_id,
                    intentos: fila.intentos + 1,
                    proximo_intento_en: new Date(Date.now() + espera * 1000),
                    // la causa es del resultado final (§12.2); mientras reintenta solo el detalle
                    causa: null,
                    detalle: `${mensajeErrorSeguro(error)} (se reintenta en ${espera} s)`,
                    updated_at: new Date(),
                })
            return { resultado: 'reintentar' }
        }
        await terminarFallido(
            t,
            { ...fila, ...datos } as FilaAprovisionamiento,
            marcarPaso(pasos, error.paso, 'fallido'),
            {
                causa: error.causa,
                reintentable: error.reintentable,
                detalle: mensajeErrorSeguro(error),
            },
        )
        return { resultado: 'fallido' }
    }
}
