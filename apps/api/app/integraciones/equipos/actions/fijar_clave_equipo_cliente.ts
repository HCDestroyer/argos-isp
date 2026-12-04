import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { cifrar } from '#shared/cifrado'
import { Conflicto, ConflictoVersion, ValidacionFallida } from '#shared/errores'
import {
    equipoDelServicio,
    normalizarDatos,
    planoAuditable,
    servicioDeEquipos,
    TABLA_EQUIPOS_CLIENTE,
    vistaEquipoCliente,
    type FilaEquipoCliente,
    type RolEquipo,
    type VistaEquipoCliente,
} from '#integraciones/equipos/equipos_cliente'

export interface EntradaFijarClave {
    servicio_id: number
    /** panel: el equipo y su `version` (409) */
    equipo_id?: number | null
    version?: number | null
    /** Iris (o el panel sin id): el equipo por su rol y su serie o MAC; si el servicio no lo tiene, se crea */
    rol?: RolEquipo | null
    serie?: string | null
    mac?: string | null
    usuario?: string | null
    clave: string
    /** `iris` cuando lo anota el técnico desde Iris (lo pone la ruta con el token de Iris) */
    origen?: 'iris' | null
}

/**
 * `equipos_cliente.fijar_clave` (`POST /servicios/:id/equipos-cliente/clave`; §10.15): anota o cambia el
 * usuario y la clave de un equipo del cliente. La clave se guarda cifrada (`cifrar()`), **nunca** vuelve
 * en la respuesta ni en eventos, y en la auditoría queda como `***`.
 *
 * - Panel: `equipo_id` + `version` (409).
 * - Iris (propuesta de contrato, `contratos/iris.md`): `rol` + `serie` o `mac`, sin id ni versión, con
 *   `Idempotency-Key`. Si el servicio no tiene equipo con ese rol, se crea con esa serie o MAC; si lo tiene
 *   con otra serie o MAC, `409 equipo_cliente_distinto` (no se pisa la clave de otro equipo).
 * - Emite `servicio.equipos_cliente_cambiado` con `clave_cambiada: true` (sin la clave).
 */
export default class FijarClaveEquipoCliente extends DomainAction<EntradaFijarClave, VistaEquipoCliente> {
    readonly nombre = 'equipos_cliente.fijar_clave'
    protected override readonly camposEntradaOcultos = ['clave']

    protected async handle(input: EntradaFijarClave, t: Transaccion): Promise<VistaEquipoCliente> {
        if (!input.clave || input.clave.length < 1) {
            throw new ValidacionFallida([{ field: 'clave', rule: 'required', message: 'Escribe la clave' }])
        }
        const servicio = await servicioDeEquipos(t, input.servicio_id)
        let antes: FilaEquipoCliente | null = null
        let creado = false
        if (input.equipo_id) {
            antes = await equipoDelServicio(t, input.servicio_id, input.equipo_id)
            if (input.version === undefined || input.version === null) {
                throw new ValidacionFallida([
                    { field: 'version', rule: 'required', message: 'Falta la versión que leíste' },
                ])
            }
            if (Number(antes.version) !== input.version) {
                throw new ConflictoVersion('equipo_cliente', input.equipo_id)
            }
        } else {
            if (!input.rol || (!input.serie && !input.mac)) {
                throw new ValidacionFallida([
                    {
                        field: input.rol ? 'serie' : 'rol',
                        rule: 'required',
                        message: 'Sin equipo_id, manda el rol y la serie o la MAC del equipo',
                    },
                ])
            }
            const id = await normalizarDatos(input.servicio_id, {
                serie: input.serie ?? null,
                mac: input.mac ?? null,
            })
            antes = (await t.trx
                .from(TABLA_EQUIPOS_CLIENTE)
                .where({ servicio_id: input.servicio_id, rol: input.rol })
                .forUpdate()
                .first()) as FilaEquipoCliente | null
            if (antes) {
                const distintaSerie = id.serie && antes.serie && antes.serie.toUpperCase() !== id.serie
                const distintaMac = id.mac && antes.mac && antes.mac !== id.mac
                const sinCoincidir = !(
                    (id.serie && antes.serie && antes.serie.toUpperCase() === id.serie) ||
                    (id.mac && antes.mac === id.mac)
                )
                if (distintaSerie || distintaMac || (sinCoincidir && (antes.serie || antes.mac))) {
                    throw new Conflicto(
                        `El ${input.rol} del servicio tiene otra serie o MAC: revisa el equipo antes de anotar su clave`,
                        'equipo_cliente_distinto',
                        'Otro equipo',
                    )
                }
                t.fijarEntidad('equipo_cliente', Number(antes.id))
            } else {
                const [nuevo] = (await t.trx
                    .knexQuery()
                    .table(TABLA_EQUIPOS_CLIENTE)
                    .insert({
                        servicio_id: input.servicio_id,
                        empresa_id: servicio.empresa_id,
                        rol: input.rol,
                        serie: id.serie,
                        mac: id.mac,
                    })
                    .returning('*')) as FilaEquipoCliente[]
                antes = nuevo!
                creado = true
                t.fijarEntidad('equipo_cliente', Number(antes.id))
                await t.registrarCambios(
                    { tipo: 'equipo_cliente', id: Number(antes.id) },
                    null,
                    planoAuditable({ rol: input.rol, serie: id.serie, mac: id.mac }),
                )
            }
        }
        const cambios: Partial<FilaEquipoCliente> = {
            clave_cifrada: cifrar(input.clave),
            clave_cambiada_en: new Date(),
            clave_cambiada_por: usuarioDelActor(t.ctx.actor),
        }
        if (input.usuario !== undefined && input.usuario !== null) {
            cambios.usuario = input.usuario.trim() || null
        }
        if (!input.equipo_id) {
            const id = await normalizarDatos(input.servicio_id, {
                serie: input.serie ?? null,
                mac: input.mac ?? null,
            })
            if (id.serie && !antes.serie) cambios.serie = id.serie
            if (id.mac && !antes.mac) cambios.mac = id.mac
        }
        const campos = await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(antes.id) },
            planoAuditable(creado ? { ...antes, clave_cifrada: null } : antes),
            planoAuditable({ ...antes, ...cambios }),
        )
        const [fila] = (await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where('id', antes.id)
            .update({ ...cambios, version: Number(antes.version) + 1, updated_at: new Date() })
            .returning('*')) as FilaEquipoCliente[]
        t.anotarAuditoria({ equipo_id: Number(antes.id), rol: antes.rol, creado })
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(antes.id),
            rol: antes.rol,
            accion: creado ? 'agregado' : 'clave',
            campos: campos.map((c) => (c === 'password' ? 'clave' : c)),
            clave_cambiada: true,
            origen: input.origen ?? null,
        })
        return vistaEquipoCliente(fila!)
    }
}
