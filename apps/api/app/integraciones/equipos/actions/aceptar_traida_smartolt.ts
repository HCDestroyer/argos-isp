import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { encolarEquipos } from '#integraciones/equipos/cola'
import { CompartidaSinAlcance, alcanceGlobal } from '#integraciones/equipos/smartolt_instancias'
import {
    TABLA_BORRADORES,
    TABLA_ELEMENTOS,
    TABLA_LECTURAS,
    TABLA_TRAIDAS,
    compararLectura,
    instanciaParaTraer,
    leerLectura,
    type ElementoComparado,
} from '#integraciones/equipos/smartolt_configuracion'
import {
    ORDEN_TIPOS,
    type AccionElemento,
    type ElementoTraer,
    type TipoElementoTraida,
} from '#integraciones/equipos/smartolt_traidas'

export interface EntradaTraer {
    instancia_id: number
    lectura_id: number
    huella: string
    /** dónde se crea lo nuevo: ausente = la empresa activa; null = compartido (solo con alcance global) */
    empresa_id?: number | null
    elementos: ElementoTraer[]
    /** `…/traer/simular`: no encola ni borra el borrador (la transacción se revierte igual) */
    simulacion?: boolean
}

export interface TraidaAceptada {
    traida_id: number
    estado: 'en_proceso'
}

/** 409 `smartolt_cambio`: lo leído ya no es lo que hay (en SmartOLT o en Argos). Nada se guardó. */
export class SmartOltCambio extends Conflicto {
    constructor(detalle: string) {
        super(detalle, 'smartolt_cambio', 'Algo cambió desde la lectura')
    }
}

const ACCIONES: Record<TipoElementoTraida, AccionElemento[]> = {
    olt: ['ligar', 'crear', 'omitir'],
    puerto_pon: ['ligar', 'crear', 'omitir'],
    vlan: ['ligar', 'crear', 'adoptar', 'omitir'],
    zona: ['ligar', 'crear', 'omitir'],
    plan_perfil: ['ligar', 'omitir'],
    plan_nuevo: ['crear', 'omitir'],
}

/**
 * `smartolt.traer_configuracion` (`POST /integraciones/smartolt/instancias/:id/traer`, pedido 2):
 * valida y acepta la traída (202 `{ traida_id, estado: en_proceso }`); el worker lleva cada
 * elemento por su acción de dominio (`smartolt.traer_elemento`).
 *
 * - `lectura_id` + `huella`: se compara otra vez la misma lectura con Argos (sin llamar a SmartOLT);
 *   si la huella no coincide, o hay una lectura más nueva con otro SmartOLT, 409 `smartolt_cambio`
 *   («No se guardó nada · Leer otra vez»).
 * - Una traída en curso por cuenta (409 `traida_en_curso`). Una cuenta compartida solo con alcance
 *   global. `empresa_id: null` (compartido) solo con alcance global.
 * - 422 por elemento: id de SmartOLT que no está en la lectura, acción que no aplica, `destino_id`
 *   al ligar, router e interfaz al crear una VLAN (se escribe en el MikroTik), precio del plan nuevo
 *   (obligatorio: SmartOLT no lo tiene), lo de IPTV o gestión (`no_aplica`).
 * - Lo que no se manda se omite esta vez. Traer borra el borrador de la cuenta.
 */
export default class AceptarTraidaSmartOlt extends DomainAction<EntradaTraer, TraidaAceptada> {
    readonly nombre = 'smartolt.traer_configuracion'

    protected async handle(input: EntradaTraer, t: Transaccion): Promise<TraidaAceptada> {
        const { fila, empresaId } = await instanciaParaTraer(t.ctx, input.instancia_id, t.trx, {
            bloquear: true,
        })
        t.fijarEntidad('instancia_smartolt', input.instancia_id)
        if (fila.empresa_id === null && !alcanceGlobal(t.ctx)) throw new CompartidaSinAlcance()
        let destino: number | null = empresaId
        if (input.empresa_id === null) {
            if (!alcanceGlobal(t.ctx)) throw new CompartidaSinAlcance()
            destino = null
        } else if (input.empresa_id !== undefined) {
            exigirAccesoEmpresa(t.ctx, input.empresa_id)
            destino = input.empresa_id
        }
        t.fijarEmpresa(destino)

        const lectura = await leerLectura(input.lectura_id, t.trx)
        if (!lectura || lectura.instancia_id !== input.instancia_id) {
            throw new NoEncontrado(`La lectura ${input.lectura_id} de esta cuenta no existe: lee otra vez`)
        }
        const enCurso = await t.trx
            .from(TABLA_TRAIDAS)
            .where({ instancia_id: input.instancia_id, estado: 'en_proceso' })
            .select('id')
            .first()
        if (enCurso) {
            throw new Conflicto(
                `Ya se está trayendo la configuración de esta cuenta (traída ${enCurso.id})`,
                'traida_en_curso',
                'Traída en curso',
            )
        }
        const masNueva = (await t.trx
            .from(TABLA_LECTURAS)
            .where('instancia_id', input.instancia_id)
            .where('id', '>', lectura.id)
            .whereNot('huella_smartolt', lectura.huella_smartolt)
            .select('id')
            .first()) as { id: number } | null
        if (masNueva) {
            throw new SmartOltCambio(
                'Desde esta lectura SmartOLT cambió (hay una lectura más nueva). No se guardó nada: lee otra vez',
            )
        }
        const comparacion = await compararLectura(t.trx, input.instancia_id, lectura, empresaId)
        if (comparacion.huella !== input.huella) {
            throw new SmartOltCambio(
                'Algo cambió en Argos o en SmartOLT desde la lectura. No se guardó nada: lee otra vez',
            )
        }

        const porClave = new Map<string, ElementoComparado>()
        for (const e of comparacion.elementos) porClave.set(`${e.tipo}:${e.smartolt_id}`, e)
        const errores = this.validar(
            input.elementos,
            porClave,
            comparacion.ocultos.map((o) => `${o.tipo}:${o.smartolt_id}`),
        )
        if (errores.length > 0) throw new ValidacionFallida(errores, errores[0]!.message)

        const [traida] = (await t.trx
            .insertQuery()
            .table(TABLA_TRAIDAS)
            .insert({
                instancia_id: input.instancia_id,
                empresa_id: destino,
                empresa_activa_id: empresaId,
                lectura_id: lectura.id,
                huella: input.huella,
                estado: 'en_proceso',
                creada_por_id:
                    t.ctx.actor.tipo === 'sistema' || t.ctx.actor.tipo === 'cliente' ? null : t.ctx.actor.id,
                proximo_intento_en: new Date(Date.now() + 30_000),
                request_id: t.ctx.requestId,
            })
            .returning('id')) as Array<{ id: number }>
        const traidaId = Number(traida!.id)
        const ordenados = input.elementos
            .map((e, i) => ({ e, i }))
            .sort((a, b) => ORDEN_TIPOS.indexOf(a.e.tipo) - ORDEN_TIPOS.indexOf(b.e.tipo) || a.i - b.i)
        let orden = 0
        for (const { e } of ordenados) {
            const comparado = porClave.get(`${claveTipo(e.tipo)}:${e.smartolt_id}`)
            await t.trx.table(TABLA_ELEMENTOS).insert({
                traida_id: traidaId,
                orden: orden++,
                tipo: e.tipo,
                smartolt_id: e.smartolt_id,
                nombre: e.plan?.nombre ?? e.nombre ?? comparado?.nombre ?? null,
                accion: e.accion,
                entrada: JSON.stringify({ ...e, smartolt: comparado?.smartolt ?? null }),
                estado: e.accion === 'omitir' ? 'omitido' : 'pendiente',
            })
        }
        t.anotarAuditoria({
            traida_id: traidaId,
            lectura_id: lectura.id,
            elementos: input.elementos.length,
            omitidos: input.elementos.filter((e) => e.accion === 'omitir').length,
        })
        if (!input.simulacion) {
            await t.trx.from(TABLA_BORRADORES).where('instancia_id', input.instancia_id).delete()
            t.alConfirmar(() => encolarEquipos('traer', traidaId))
        }
        return { traida_id: traidaId, estado: 'en_proceso' }
    }

    private validar(
        elementos: ElementoTraer[],
        porClave: Map<string, ElementoComparado>,
        ocultos: string[],
    ): ErrorCampo[] {
        const errores: ErrorCampo[] = []
        const vistos = new Set<string>()
        const planesDestino = new Map<number, number>()
        const pares = new Set<string>()
        elementos.forEach((e, i) => {
            const campo = (c: string) => `elementos.${i}.${c}`
            const clave = `${claveTipo(e.tipo)}:${e.smartolt_id}`
            const comparado = porClave.get(clave)
            if (!comparado) {
                errores.push({
                    field: campo('smartolt_id'),
                    rule: ocultos.includes(clave) ? 'omitido_siempre' : 'existe',
                    message: ocultos.includes(clave)
                        ? 'Lo omitiste siempre: vuelve a sugerirlo antes de traerlo'
                        : 'No está en la lectura de SmartOLT',
                })
                return
            }
            const unico = `${e.tipo}:${e.smartolt_id}`
            if (vistos.has(unico)) {
                errores.push({ field: campo('smartolt_id'), rule: 'unico', message: 'Está repetido' })
            }
            vistos.add(unico)
            if (!ACCIONES[e.tipo].includes(e.accion)) {
                errores.push({
                    field: campo('accion'),
                    rule: 'accion',
                    message: `«${e.accion}» no aplica a ${e.tipo}`,
                })
                return
            }
            if (e.accion === 'omitir') return
            if (comparado.argos.estado === 'no_aplica') {
                errores.push({
                    field: campo('accion'),
                    rule: 'no_aplica',
                    message: comparado.recomendado.motivo,
                })
                return
            }
            if (e.tipo === 'plan_nuevo' || e.tipo === 'plan_perfil') {
                if (pares.has(e.smartolt_id)) {
                    errores.push({
                        field: campo('smartolt_id'),
                        rule: 'unico',
                        message: 'Ese par de perfiles ya está elegido',
                    })
                }
                pares.add(e.smartolt_id)
            }
            if (e.accion === 'ligar') {
                if (!e.destino_id) {
                    errores.push({
                        field: campo('destino_id'),
                        rule: 'required',
                        message: 'Elige con qué registro de Argos se liga',
                    })
                } else if (e.tipo === 'plan_perfil') {
                    if (planesDestino.has(e.destino_id)) {
                        errores.push({
                            field: campo('destino_id'),
                            rule: 'unico',
                            message: 'Ese plan ya recibe otro par de perfiles',
                        })
                    }
                    planesDestino.set(e.destino_id, i)
                }
            }
            if (e.tipo === 'vlan' && (e.accion === 'crear' || e.accion === 'adoptar')) {
                if (!e.router_id) {
                    errores.push({
                        field: campo('router_id'),
                        rule: 'required',
                        message: 'Elige el router donde vive la VLAN',
                    })
                }
                if (e.accion === 'crear' && !e.interfaz_padre?.trim()) {
                    errores.push({
                        field: campo('interfaz_padre'),
                        rule: 'required',
                        message: 'Elige la interfaz del router (sfp1, bridge…)',
                    })
                }
            }
            if (e.tipo === 'plan_nuevo') {
                if (!e.plan?.precio) {
                    errores.push({
                        field: campo('plan.precio'),
                        rule: 'precio_requerido',
                        message: 'Pon el precio del plan: SmartOLT no lo tiene',
                    })
                }
                if (!e.plan?.nombre?.trim()) {
                    errores.push({
                        field: campo('plan.nombre'),
                        rule: 'required',
                        message: 'Ponle nombre al plan',
                    })
                }
            }
        })
        return errores
    }
}

/** El tipo de la lectura de un elemento de la traída (los dos de plan son el mismo par). */
export function claveTipo(tipo: TipoElementoTraida): string {
    return tipo === 'plan_nuevo' || tipo === 'plan_perfil' ? 'plan' : tipo
}
