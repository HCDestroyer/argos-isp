import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import logger from '@adonisjs/core/services/logger'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, Problema, ReglaNegocio, type ProblemaJson } from '#shared/errores'
import CrearOlt from '#network/actions/crear_olt'
import CrearPuertoPon from '#network/actions/crear_puerto_pon'
import CrearVlan from '#network/actions/crear_vlan'
import AdoptarRedAcceso from '#network/actions/adoptar_red_acceso'
import CrearPlan from '#network/actions/crear_plan'
import CrearZona from '#core/actions/crear_zona'
import { verVlan } from '#network/red_acceso/consultas'
import { verZona } from '#core/consultas/clientes'
import { leerInventario } from '#network/red_acceso/inventario'
import VincularOltSmartOlt from '#integraciones/equipos/actions/vincular_olt_smartolt'
import LigarPerfilPlanSmartOlt, {
    type ParPerfiles,
} from '#integraciones/equipos/actions/ligar_perfil_plan_smartolt'
import { TABLA_OLTS } from '#integraciones/equipos/smartolt_instancias'
import {
    LIMITADA_SUGERIDA,
    TABLA_ELEMENTOS,
    identificadorArgos,
    marcaModelo,
    marcoDeOlt,
    sistemaSmartOlt,
} from '#integraciones/equipos/smartolt_configuracion'
import {
    entidadDeExterno,
    idDeExterno,
    leerTraida,
    ligarExterno,
    type FilaElemento,
    type FilaTraida,
    type ResultadoElemento,
} from '#integraciones/equipos/smartolt_traidas'

export interface EntradaTraerElemento {
    elemento_id: number
    /** simulación (`…/traer/simular`): no lee el router para adoptar una VLAN */
    simulacion?: boolean
}

export interface ResultadoTraerElemento {
    estado: 'hecho' | 'fallido' | 'pendiente' | 'omitido' | 'deshecho'
    resultado: ResultadoElemento | null
    causa: string | null
}

/** Problema con su código corto para `fallido[].causa`. */
class FalloElemento extends ReglaNegocio {}

const codigoDe = (p: Problema) => p.tipo.split(':').pop() ?? 'error'

/** Causas que se arreglan solas al reintentar (lo que faltaba se trae o el sistema vuelve). */
const CAUSAS_REINTENTABLES = new Set([
    'olt_sin_traer',
    'puerto_sin_traer',
    'descubrir_no_disponible',
    'router_no_responde',
])

/**
 * `smartolt.traer_elemento` (worker de la cola `equipos`, job `traer`): lleva un elemento de una
 * traída por la acción de dominio que ya existe, anidada y con su auditoría y su evento:
 *
 * | Tipo | crear | ligar |
 * | --- | --- | --- |
 * | `olt` | `olts.crear` + `smartolt.vincular_olt` | `smartolt.vincular_olt` |
 * | `puerto_pon` | `olts.editar` (puerto, con el marco de su OLT) | id externo |
 * | `vlan` | `vlans.crear` (administrada: A2 la crea en el MikroTik) o `red_acceso.adoptar` | id externo |
 * | `zona` | `zonas.crear` | id externo |
 * | `plan_nuevo` | `planes.crear` (global, precio obligatorio) + `smartolt.ligar_perfil_plan` | — |
 * | `plan_perfil` | — | `smartolt.ligar_perfil_plan` |
 *
 * Todo queda con su id de SmartOLT en `core.ids_externos` (`smartolt:<instancia_id>`): repetir no
 * duplica (lo ya traído se reutiliza). Un fallo deja el elemento `fallido` con su causa y su problema
 * y no deshace lo demás (savepoint propio). Nunca escribe en SmartOLT.
 */
export default class TraerElementoSmartOlt extends DomainAction<
    EntradaTraerElemento,
    ResultadoTraerElemento
> {
    readonly nombre = 'smartolt.traer_elemento'

    protected async handle(input: EntradaTraerElemento, t: Transaccion): Promise<ResultadoTraerElemento> {
        const el = (await t.trx
            .from(TABLA_ELEMENTOS)
            .where('id', input.elemento_id)
            .forUpdate()
            .first()) as FilaElemento | null
        if (!el) throw new NoEncontrado(`El elemento ${input.elemento_id} no existe`)
        const traida = (await leerTraida(Number(el.traida_id), t.trx))!
        t.fijarEntidad('traida_smartolt', traida.id)
        t.fijarEmpresa(traida.empresa_id === null ? null : Number(traida.empresa_id))
        t.anotarAuditoria({
            elemento_id: Number(el.id),
            tipo: el.tipo,
            smartolt_id: el.smartolt_id,
            accion: el.accion,
        })
        if (el.estado !== 'pendiente') return { estado: el.estado, resultado: el.resultado, causa: el.causa }

        let resultado: ResultadoElemento | null = null
        let problema: ProblemaJson | null = null
        let causa: string | null = null
        let reintentable: boolean | null = null
        try {
            await t.trx.transaction(async (sp) => {
                resultado = await this.traer(sp, t, el, traida, Boolean(input.simulacion))
            })
        } catch (error) {
            if (error instanceof Problema) {
                problema = error.toJSON()
                causa = codigoDe(error)
                reintentable = error.status >= 500 || error.status === 429 || CAUSAS_REINTENTABLES.has(causa)
            } else {
                logger.error({ err: error, elemento: el.id }, 'smartolt: falló un elemento de la traída')
                problema = {
                    type: 'urn:argosisp:problema:error_interno',
                    title: 'Error interno',
                    status: 500,
                    detail: mensajeErrorSeguro(error),
                }
                causa = 'error_interno'
                reintentable = true
            }
        }
        const estado = resultado ? 'hecho' : 'fallido'
        await t.trx
            .from(TABLA_ELEMENTOS)
            .where('id', el.id)
            .update({
                estado,
                resultado: resultado ? JSON.stringify(resultado) : null,
                causa,
                reintentable,
                problema: problema ? JSON.stringify(problema) : null,
                intentos: Number(el.intentos) + 1,
                actualizado_en: new Date(),
            })
        t.anotarAuditoria({ estado, causa })
        return { estado, resultado, causa }
    }

    private async traer(
        sp: TransactionClientContract,
        t: Transaccion,
        el: FilaElemento,
        traida: FilaTraida,
        simulacion: boolean,
    ): Promise<ResultadoElemento> {
        const sistema = sistemaSmartOlt(traida.instancia_id)
        const s = (el.entrada.smartolt ?? {}) as Record<string, any>
        const e = el.entrada
        const anidada = { trx: sp }
        const empresaId = traida.empresa_id === null ? null : Number(traida.empresa_id)

        switch (el.tipo) {
            case 'zona': {
                let id = await entidadDeExterno(sp, sistema, 'zona', el.smartolt_id)
                let creado = false
                if (id === null) {
                    if (e.accion === 'crear') {
                        const zona = await new CrearZona().execute(
                            {
                                nombre: (e.nombre ?? s.nombre ?? el.nombre ?? '').trim(),
                                empresa_sugerida_id: empresaId,
                            },
                            t.ctx,
                            anidada,
                        )
                        id = Number(zona.id)
                        creado = true
                    } else {
                        const zona = await verZona(Number(e.destino_id), sp)
                        id = Number(zona.id)
                    }
                }
                const externo = await ligarExterno(sp, sistema, 'zona', id, el.smartolt_id)
                return {
                    entidad_tipo: 'zona',
                    entidad_id: id,
                    creado,
                    ligado: !creado && externo !== null,
                    externo_id: externo,
                }
            }

            case 'olt': {
                const ref = await this.refOlt(sp, traida.instancia_id, el.smartolt_id, s)
                let id = ref.olt_id ?? (await entidadDeExterno(sp, sistema, 'olt', el.smartolt_id))
                let creado = false
                if (e.accion === 'ligar' && id !== null && id !== Number(e.destino_id)) {
                    throw new FalloElemento(
                        'Esta OLT de SmartOLT ya está ligada a otra OLT de Argos',
                        'olt_ya_ligada',
                    )
                }
                if (id === null) {
                    if (e.accion === 'crear') {
                        const { marca, modelo } = marcaModelo(s.hardware ?? null)
                        const olt = await new CrearOlt().execute(
                            {
                                nombre: (e.nombre ?? s.nombre ?? el.nombre ?? '').trim(),
                                marca,
                                modelo,
                                empresa_id: empresaId,
                                descripcion: s.ip ? `Traída de SmartOLT (IP ${s.ip})` : 'Traída de SmartOLT',
                            },
                            t.ctx,
                            anidada,
                        )
                        id = olt.id
                        creado = true
                    } else {
                        id = Number(e.destino_id)
                    }
                }
                let refLigado: number | null = null
                if (ref.olt_id !== id) {
                    await new VincularOltSmartOlt().execute({ id: ref.id, olt_id: id }, t.ctx, anidada)
                    refLigado = ref.id
                }
                const externo = await ligarExterno(sp, sistema, 'olt', id, el.smartolt_id)
                return {
                    entidad_tipo: 'olt',
                    entidad_id: id,
                    creado,
                    ligado: !creado && (refLigado !== null || externo !== null),
                    externo_id: externo,
                    smartolt_olt_ref_id: refLigado,
                }
            }

            case 'puerto_pon': {
                const oltSmartOlt = String(s.olt_id)
                const ref = (await sp
                    .from(TABLA_OLTS)
                    .where({ instancia_id: traida.instancia_id, smartolt_olt_id: oltSmartOlt })
                    .select('olt_id')
                    .first()) as { olt_id: number | null } | null
                const oltArgos = ref?.olt_id ?? (await entidadDeExterno(sp, sistema, 'olt', oltSmartOlt))
                if (oltArgos === null || oltArgos === undefined) {
                    throw new FalloElemento('Primero trae o liga su OLT', 'olt_sin_traer')
                }
                let id = await entidadDeExterno(sp, sistema, 'puerto_pon', el.smartolt_id)
                let creado = false
                if (id === null) {
                    if (e.accion === 'crear') {
                        const propios = (await sp
                            .from('network.olt_puertos_pon')
                            .where('olt_id', oltArgos)
                            .select('identificador')) as Array<{
                            identificador: string
                        }>
                        const marco = marcoDeOlt(propios.map((p) => p.identificador))
                        const puerto = await new CrearPuertoPon().execute(
                            {
                                olt_id: Number(oltArgos),
                                identificador: identificadorArgos(String(s.board), String(s.port), marco),
                                descripcion: s.descripcion ?? null,
                            },
                            t.ctx,
                            anidada,
                        )
                        id = puerto.id
                        creado = true
                    } else {
                        const destino = (await sp
                            .from('network.olt_puertos_pon')
                            .where('id', Number(e.destino_id))
                            .select('olt_id')
                            .first()) as {
                            olt_id: number
                        } | null
                        if (!destino) throw new NoEncontrado(`El puerto PON ${e.destino_id} no existe`)
                        if (Number(destino.olt_id) !== Number(oltArgos)) {
                            throw new FalloElemento(
                                'Ese puerto de Argos es de otra OLT',
                                'puerto_de_otra_olt',
                            )
                        }
                        id = Number(e.destino_id)
                    }
                }
                const externo = await ligarExterno(sp, sistema, 'puerto_pon', id, el.smartolt_id)
                return {
                    entidad_tipo: 'puerto_pon',
                    entidad_id: id,
                    creado,
                    ligado: !creado && externo !== null,
                    externo_id: externo,
                }
            }

            case 'vlan': {
                let puertoId: number | null = null
                if (e.puerto_smartolt_id) {
                    puertoId = await entidadDeExterno(sp, sistema, 'puerto_pon', e.puerto_smartolt_id)
                    if (puertoId === null) {
                        throw new FalloElemento('Primero trae o liga su puerto PON', 'puerto_sin_traer')
                    }
                }
                let id = await entidadDeExterno(sp, sistema, 'vlan', el.smartolt_id)
                let creado = false
                let nota: string | null = null
                if (id === null) {
                    if (e.accion === 'crear') {
                        const vlan = await new CrearVlan().execute(
                            {
                                router_id: Number(e.router_id),
                                interfaz_padre: String(e.interfaz_padre),
                                vlan_id: Number(s.vlan),
                                ...(e.nombre ? { nombre: e.nombre } : {}),
                                puerto_pon_id: puertoId,
                                empresa_id: empresaId,
                                descripcion: s.descripcion ?? 'Traída de SmartOLT',
                            },
                            t.ctx,
                            anidada,
                        )
                        id = vlan.id
                        creado = true
                    } else if (e.accion === 'adoptar') {
                        if (simulacion) {
                            return {
                                entidad_tipo: 'vlan',
                                entidad_id: 0,
                                creado: true,
                                ligado: false,
                                externo_id: null,
                                nota: 'Se lee el router al traer: se adopta si tiene esa VLAN',
                            }
                        }
                        const inventario = await leerInventario(Number(e.router_id), t.ctx.requestId)
                        const candidatas = inventario.vlans.filter(
                            (v) =>
                                v.vlan_id === Number(s.vlan) &&
                                (!e.interfaz_padre || v.interfaz_padre === e.interfaz_padre),
                        )
                        if (candidatas.length === 0) {
                            throw new FalloElemento(
                                `El router no tiene la VLAN ${s.vlan}: elige «Crear» con su interfaz`,
                                'vlan_no_en_router',
                            )
                        }
                        if (candidatas.length > 1) {
                            throw new FalloElemento(
                                `El router tiene la VLAN ${s.vlan} en varias interfaces: elige una`,
                                'vlan_ambigua',
                            )
                        }
                        const r = await new AdoptarRedAcceso().execute(
                            {
                                router_id: Number(e.router_id),
                                vlans: [
                                    {
                                        ros_id: candidatas[0]!.ros_id,
                                        puerto_pon_id: puertoId,
                                        empresa_id: empresaId,
                                        descripcion: s.descripcion ?? null,
                                    },
                                ],
                            },
                            t.ctx,
                            anidada,
                        )
                        id = r.vlans[0]!.id
                        creado = true
                        nota = 'Adoptada: Argos no la toca en el router'
                    } else {
                        const vlan = await verVlan(Number(e.destino_id), sp)
                        id = vlan.id
                    }
                }
                const externo = await ligarExterno(sp, sistema, 'vlan', id, el.smartolt_id)
                return {
                    entidad_tipo: 'vlan',
                    entidad_id: id,
                    creado,
                    ligado: !creado && externo !== null,
                    externo_id: externo,
                    nota,
                }
            }

            case 'plan_nuevo':
            case 'plan_perfil': {
                const par: ParPerfiles = {
                    bajada: s.bajada,
                    subida: s.subida,
                    presets: (s.presets ?? []).map((p: any) => ({
                        olt_id: String(p.olt_id),
                        preset_id: Number(p.preset_id),
                        pon_type: p.pon_type === 'epon' ? 'epon' : 'gpon',
                    })),
                }
                let planId: number
                let creado = false
                let externo: number | null = null
                if (el.tipo === 'plan_nuevo') {
                    const previo = await entidadDeExterno(sp, sistema, 'plan', el.smartolt_id)
                    if (previo !== null) {
                        planId = previo
                    } else {
                        const plan = await new CrearPlan().execute(
                            {
                                nombre: String(e.plan!.nombre).trim(),
                                precio: String(e.plan!.precio),
                                bajada_kbps: Number(par.bajada.kbps),
                                subida_kbps: Number(par.subida.kbps),
                                bajada_limitada_kbps:
                                    e.plan!.bajada_limitada_kbps ?? LIMITADA_SUGERIDA.bajada_limitada_kbps,
                                subida_limitada_kbps:
                                    e.plan!.subida_limitada_kbps ?? LIMITADA_SUGERIDA.subida_limitada_kbps,
                                global: true,
                                externo: { sistema, id: el.smartolt_id },
                            },
                            t.ctx,
                            anidada,
                        )
                        planId = plan.id
                        creado = true
                        externo = await idDeExterno(sp, sistema, 'plan', el.smartolt_id)
                    }
                } else {
                    planId = Number(e.destino_id)
                }
                const r = await new LigarPerfilPlanSmartOlt().execute(
                    { instancia_id: traida.instancia_id, plan_id: planId, par, traida_id: traida.id },
                    t.ctx,
                    anidada,
                )
                return {
                    entidad_tipo: 'plan',
                    entidad_id: planId,
                    creado,
                    ligado: !creado && (r.plan_perfil || r.perfiles_creados.length > 0),
                    externo_id: externo,
                    plan_perfil: r.plan_perfil,
                    perfiles_creados: r.perfiles_creados,
                }
            }
        }
    }

    /** La fila de `smartolt_olts` de esa OLT; si la cuenta nunca se sincronizó, se crea con lo leído. */
    private async refOlt(
        sp: TransactionClientContract,
        instanciaId: number,
        smartoltOltId: string,
        s: Record<string, any>,
    ) {
        const fila = (await sp
            .from(TABLA_OLTS)
            .where({ instancia_id: instanciaId, smartolt_olt_id: smartoltOltId })
            .select('id', 'olt_id')
            .first()) as { id: number; olt_id: number | null } | null
        if (fila) return { id: Number(fila.id), olt_id: fila.olt_id === null ? null : Number(fila.olt_id) }
        const [nueva] = (await sp
            .insertQuery()
            .table(TABLA_OLTS)
            .insert({
                instancia_id: instanciaId,
                smartolt_olt_id: smartoltOltId,
                nombre: s.nombre ?? null,
                hardware: s.hardware ?? null,
                ip: s.ip ?? null,
                subscription_expired: Boolean(s.subscription_expired),
                presente: true,
                origen: 'sincronizada',
                sincronizada_en: new Date(),
            })
            .returning('id')) as Array<{ id: number }>
        return { id: Number(nueva!.id), olt_id: null }
    }
}
