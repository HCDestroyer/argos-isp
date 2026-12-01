import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { simularEnTransaccion } from '#shared/domain_action'
import type { ContextoAccion } from '#shared/contexto'
import type { ProblemaJson } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import AceptarTraidaSmartOlt, {
    claveTipo,
    type EntradaTraer,
} from '#integraciones/equipos/actions/aceptar_traida_smartolt'
import TraerElementoSmartOlt from '#integraciones/equipos/actions/traer_elemento_smartolt'
import DeshacerTraidaSmartOlt, {
    type ResultadoDeshacer,
} from '#integraciones/equipos/actions/deshacer_traida_smartolt'
import { TABLA_OLTS } from '#integraciones/equipos/smartolt_instancias'
import {
    compararLectura,
    leerLectura,
    sistemaSmartOlt,
    type ElementoComparado,
} from '#integraciones/equipos/smartolt_configuracion'
import {
    elementosDe,
    traidaVisible,
    type FilaTraida,
    type TipoElementoTraida,
} from '#integraciones/equipos/smartolt_traidas'

/**
 * Simulaciones (pedidos 8 y 12): corren la lógica real de las acciones (aceptar, traer cada elemento,
 * deshacer) dentro de una transacción que **siempre se revierte** (`simularEnTransaccion`): nada se
 * guarda, ni auditoría ni eventos, y el panel no copia reglas. No llaman a SmartOLT ni al router.
 */

export interface LineaSimulada {
    tipo: TipoElementoTraida
    smartolt_id: string
    nombre: string
    accion: 'ligar' | 'crear' | 'adoptar' | 'omitir'
    destino: { id: number; nombre: string | null } | null
    motivo: string
}

export interface SimulacionTraida {
    se_crea: LineaSimulada[]
    se_liga: LineaSimulada[]
    se_omite: LineaSimulada[]
    /** lo que fallaría hoy (nombre repetido, puerto lleno…) con su problema */
    fallaria: Array<LineaSimulada & { causa: string | null; problema: ProblemaJson | null }>
    /** lo que pide un dato tuyo y no elegiste (precio del plan, router de la VLAN): se omite esta vez */
    falta_decidir: Array<{
        tipo: string
        smartolt_id: string
        nombre: string
        requiere_dato: string
        motivo: string
    }>
    /** lo único que se escribe en un equipo: VLAN nuevas en el MikroTik (sin cortar sesiones) */
    escribe_en_router: Array<{ smartolt_id: string; router_id: number; interfaz_padre: string; vlan: number }>
    /** «Cómo queda cada OLT»: hoy en Argos → al terminar, y las ONU que esperan la etapa 2 */
    por_olt: Array<{
        smartolt_olt_id: string
        nombre: string
        hoy: { olt: { id: number; nombre: string } | null; puertos: number; vlans: number }
        al_terminar: {
            olt: { id: number | null; nombre: string } | null
            puertos: number
            puertos_nuevos: number
            vlans: number
            vlans_nuevas: number
        }
        onus_esperan: number
    }>
    total_cambios: number
    /** el verbo y el número del botón: «Traer 20 cambios» */
    boton: string
}

async function oltArgosDe(
    c: QueryClientContract,
    instanciaId: number,
    smartoltOltId: string,
): Promise<{ id: number; nombre: string } | null> {
    const ref = (await c
        .from(TABLA_OLTS)
        .where({ instancia_id: instanciaId, smartolt_olt_id: smartoltOltId })
        .select('olt_id')
        .first()) as {
        olt_id: number | null
    } | null
    let id = ref?.olt_id ?? null
    if (id === null) {
        const x = (await c
            .from('core.ids_externos')
            .where({ sistema: sistemaSmartOlt(instanciaId), entidad_tipo: 'olt', externo_id: smartoltOltId })
            .select('entidad_id')
            .first()) as { entidad_id: number } | null
        id = x ? Number(x.entidad_id) : null
    }
    if (id === null) return null
    const olt = (await c.from('network.olts').where('id', id).select('id', 'nombre').first()) as {
        id: number
        nombre: string
    } | null
    return olt ? { id: Number(olt.id), nombre: olt.nombre } : null
}

async function cuenta(c: QueryClientContract, oltId: number | null) {
    if (oltId === null) return { puertos: 0, vlans: 0 }
    const p = (await c.from('network.olt_puertos_pon').where('olt_id', oltId).count('* as n').first()) as {
        n: string | number
    }
    const v = (await c
        .from('network.vlans as v')
        .join('network.olt_puertos_pon as p', 'p.id', 'v.puerto_pon_id')
        .where('p.olt_id', oltId)
        .count('* as n')
        .first()) as { n: string | number }
    return { puertos: Number(p.n), vlans: Number(v.n) }
}

/** `POST /integraciones/smartolt/instancias/:id/traer/simular`: mismo cuerpo que traer; no guarda. */
export async function simularTraida(ctx: ContextoAccion, input: EntradaTraer): Promise<SimulacionTraida> {
    return simularEnTransaccion(ctx, async (t) => {
        const lectura = await leerLectura(input.lectura_id, t.trx)
        const empresaId = exigirEmpresaActivaDelContexto(ctx)
        const comparacion =
            lectura && lectura.instancia_id === input.instancia_id
                ? await compararLectura(t.trx, input.instancia_id, lectura, empresaId)
                : null
        const porClave = new Map<string, ElementoComparado>(
            (comparacion?.elementos ?? []).map((e) => [`${e.tipo}:${e.smartolt_id}`, e]),
        )
        const datos = lectura?.datos
        const hoy = new Map<
            string,
            { olt: { id: number; nombre: string } | null; puertos: number; vlans: number }
        >()
        for (const o of datos?.olts ?? []) {
            // la OLT de Argos con la que se compara hoy (ligada o del mismo nombre)
            const comparada = porClave.get(`olt:${o.id}`)?.argos
            const olt =
                comparada?.id && comparada.nombre
                    ? { id: comparada.id, nombre: comparada.nombre }
                    : await oltArgosDe(t.trx, input.instancia_id, o.id)
            hoy.set(o.id, { olt, ...(await cuenta(t.trx, olt?.id ?? null)) })
        }

        const { traida_id: traidaId } = await new AceptarTraidaSmartOlt().execute(
            { ...input, simulacion: true },
            ctx,
            {
                trx: t.trx,
            },
        )
        for (const e of await elementosDe(traidaId, t.trx)) {
            if (e.estado === 'pendiente') {
                await new TraerElementoSmartOlt().execute({ elemento_id: e.id, simulacion: true }, ctx, {
                    trx: t.trx,
                })
            }
        }
        const sim: SimulacionTraida = {
            se_crea: [],
            se_liga: [],
            se_omite: [],
            fallaria: [],
            falta_decidir: [],
            escribe_en_router: [],
            por_olt: [],
            total_cambios: 0,
            boton: '',
        }
        const elegidos = new Set<string>()
        for (const e of await elementosDe(traidaId, t.trx)) {
            const comparado = porClave.get(`${claveTipo(e.tipo)}:${e.smartolt_id}`)
            if (e.accion !== 'omitir') elegidos.add(`${claveTipo(e.tipo)}:${e.smartolt_id}`)
            const destinoId =
                e.resultado?.entidad_id ?? (e.entrada.destino_id ? Number(e.entrada.destino_id) : null)
            const linea: LineaSimulada = {
                tipo: e.tipo,
                smartolt_id: e.smartolt_id,
                nombre: e.nombre ?? comparado?.nombre ?? e.smartolt_id,
                accion: e.accion,
                destino:
                    e.accion === 'ligar' && destinoId
                        ? {
                              id: destinoId,
                              nombre: comparado?.argos.id === destinoId ? comparado.argos.nombre : null,
                          }
                        : null,
                motivo:
                    e.resultado?.nota ??
                    (comparado && comparado.recomendado.accion === e.accion
                        ? comparado.recomendado.motivo
                        : e.accion === 'omitir'
                          ? 'Lo omites esta vez'
                          : 'Elegido por ti'),
            }
            if (e.estado === 'omitido') sim.se_omite.push(linea)
            else if (e.estado === 'fallido') {
                sim.fallaria.push({ ...linea, causa: e.causa, problema: e.problema })
            } else if (e.accion === 'ligar' || (e.resultado && !e.resultado.creado)) sim.se_liga.push(linea)
            else sim.se_crea.push(linea)
            if (e.tipo === 'vlan' && e.accion === 'crear' && e.estado === 'hecho') {
                sim.escribe_en_router.push({
                    smartolt_id: e.smartolt_id,
                    router_id: Number(e.entrada.router_id),
                    interfaz_padre: String(e.entrada.interfaz_padre),
                    vlan: Number((e.entrada.smartolt as { vlan?: number } | null)?.vlan),
                })
            }
        }
        for (const c of comparacion?.elementos ?? []) {
            if (c.recomendado.requiere_dato && !elegidos.has(`${c.tipo}:${c.smartolt_id}`)) {
                sim.falta_decidir.push({
                    tipo: c.tipo,
                    smartolt_id: c.smartolt_id,
                    nombre: c.nombre,
                    requiere_dato: c.recomendado.requiere_dato,
                    motivo: c.recomendado.motivo,
                })
            }
        }
        for (const o of datos?.olts ?? []) {
            const antes = hoy.get(o.id)!
            const olt = await oltArgosDe(t.trx, input.instancia_id, o.id)
            const despues = await cuenta(t.trx, olt?.id ?? null)
            sim.por_olt.push({
                smartolt_olt_id: o.id,
                nombre: o.name,
                hoy: antes,
                al_terminar: {
                    olt: olt ? { id: olt.id, nombre: olt.nombre } : null,
                    puertos: despues.puertos,
                    puertos_nuevos: Math.max(0, despues.puertos - antes.puertos),
                    vlans: despues.vlans,
                    vlans_nuevas: Math.max(0, despues.vlans - antes.vlans),
                },
                onus_esperan: (datos?.puertos ?? [])
                    .filter((p) => p.olt_id === o.id)
                    .reduce((s, p) => s + p.onus, 0),
            })
        }
        sim.total_cambios = sim.se_crea.length + sim.se_liga.length
        sim.boton = `Traer ${sim.total_cambios} ${sim.total_cambios === 1 ? 'cambio' : 'cambios'}`
        return sim
    })
}

/** `POST /integraciones/smartolt/traidas/:id/deshacer/simular`: qué se desharía y qué se queda. */
export async function simularDeshacer(
    ctx: ContextoAccion,
    traidaId: number,
): Promise<ResultadoDeshacer & { boton: string }> {
    await traidaVisible(ctx, traidaId)
    const r = await simularEnTransaccion(ctx, (t) =>
        new DeshacerTraidaSmartOlt().execute({ traida_id: traidaId, simulacion: true }, ctx, { trx: t.trx }),
    )
    const n = r.deshechos.length
    return { ...r, boton: `Deshacer ${n} ${n === 1 ? 'cambio' : 'cambios'}` }
}

/** Para el historial: el resumen del deshacer simulado de la última traída. */
export async function resumenDeshacer(ctx: ContextoAccion, traida: FilaTraida) {
    try {
        const r = await simularDeshacer(ctx, traida.id)
        return {
            deshacibles: r.deshechos.length,
            conservados: r.conservados.map((c) => ({ motivo: c.motivo ?? '' })),
        }
    } catch {
        return { deshacibles: 0, conservados: [] }
    }
}
