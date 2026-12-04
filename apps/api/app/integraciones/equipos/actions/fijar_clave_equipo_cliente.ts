import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { cifrar } from '#shared/cifrado'
import { ConflictoVersion, Problema, ValidacionFallida } from '#shared/errores'
import { ProblemaConExtensiones } from '#integraciones/equipos/equipos'
import { normalizarMac, normalizarSerie } from '#inventario/unidades'
import {
    equipoDelServicio,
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
    /** Iris (o el panel sin id): el equipo por su rol y **exactamente uno** de serie o MAC */
    rol?: RolEquipo | null
    serie?: string | null
    mac?: string | null
    /** Iris: el equipo que este reemplaza (el que Argos tiene en ese rol), por serie o MAC */
    reemplaza?: { serie?: string | null; mac?: string | null } | null
    usuario?: string | null
    clave?: unknown
    /** `iris` cuando lo anota el técnico desde Iris (lo pone la ruta con el token de Iris) */
    origen?: 'iris' | null
}

/** 422 con su código y el campo; nunca lleva el valor (la clave no vuelve en un error). */
function invalido(codigo: string, field: string, message: string): Problema {
    return new Problema(422, codigo, 'Datos inválidos', message, [{ field, rule: codigo, message }])
}

// sin caracteres de control (C0, DEL y C1)
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

/** Reglas de §14 (Iris 0.16.0) para la clave y el usuario. */
export function validarClaveYUsuario(clave: unknown, usuario: unknown): void {
    if (
        typeof clave !== 'string' ||
        [...clave].length < 1 ||
        [...clave].length > 128 ||
        CONTROL.test(clave)
    ) {
        throw invalido(
            'clave_invalida',
            'clave',
            'La clave lleva de 1 a 128 caracteres, sin caracteres de control',
        )
    }
    if (usuario !== undefined && usuario !== null) {
        const u = String(usuario)
        if ([...u].length < 1 || [...u].length > 64 || CONTROL.test(u)) {
            throw invalido('usuario_invalido', 'usuario', 'El usuario lleva de 1 a 64 caracteres')
        }
    }
}

/** Exactamente uno de serie o MAC, normalizado. */
function identificador(
    datos: { serie?: string | null; mac?: string | null } | null | undefined,
    campo: string,
): { serie: string | null; mac: string | null } {
    const serie = normalizarSerie(datos?.serie)
    const crudo = datos?.mac?.trim() || null
    if (!serie && !crudo) {
        throw invalido(
            'identificador_requerido',
            campo === '' ? 'serie' : `${campo}.serie`,
            'Manda la serie o la MAC del equipo',
        )
    }
    if (serie && crudo) {
        throw invalido(
            'identificador_doble',
            campo === '' ? 'mac' : `${campo}.mac`,
            'Manda la serie o la MAC, no las dos',
        )
    }
    if (crudo) {
        const mac = normalizarMac(crudo)
        if (!mac) throw invalido('mac_invalida', campo === '' ? 'mac' : `${campo}.mac`, 'La MAC no es válida')
        return { serie: null, mac }
    }
    return { serie, mac: null }
}

function coincide(
    f: Pick<FilaEquipoCliente, 'serie' | 'mac'>,
    id: { serie: string | null; mac: string | null },
) {
    return Boolean((id.serie && f.serie?.toUpperCase() === id.serie) || (id.mac && f.mac === id.mac))
}

/**
 * `equipos_cliente.fijar_clave` (`POST /servicios/:id/equipos-cliente/clave`; §10.15 e `iris.md` §14):
 * anota o cambia el usuario y la clave de un equipo del cliente. La clave se guarda cifrada (`cifrar()`),
 * **nunca** vuelve en la respuesta, en un error ni en eventos, y en la auditoría queda como `***`.
 *
 * - Panel: `equipo_id` + `version` (409).
 * - Por rol (Iris, y el panel sin id): `rol` y exactamente uno de `serie` o `mac`
 *   (`422 identificador_requerido` / `identificador_doble`). Sin equipo en ese rol, se crea. Con el mismo
 *   aparato (serie o MAC), le pone la clave. Con **otro**: `409 equipo_cliente_distinto` con
 *   `extensions.actual { rol, serie, mac }`, salvo `reemplaza { serie | mac }` igual al actual: entonces
 *   el equipo pasa al aparato nuevo (serie y MAC nuevas) con la clave (`accion: reemplazado`).
 * - `clave` de 1 a 128 caracteres sin caracteres de control (`422 clave_invalida`); `usuario` de 1 a 64
 *   (`422 usuario_invalido`).
 * - Emite `servicio.equipos_cliente_cambiado` con `clave_cambiada: true` (sin la clave).
 */
export default class FijarClaveEquipoCliente extends DomainAction<EntradaFijarClave, VistaEquipoCliente> {
    readonly nombre = 'equipos_cliente.fijar_clave'
    protected override readonly camposEntradaOcultos = ['clave']

    protected async handle(input: EntradaFijarClave, t: Transaccion): Promise<VistaEquipoCliente> {
        validarClaveYUsuario(input.clave, input.usuario)
        const servicio = await servicioDeEquipos(t, input.servicio_id)
        let antes: FilaEquipoCliente | null
        let creado = false
        let reemplazado = false
        const cambios: Partial<FilaEquipoCliente> = {}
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
            if (!input.rol) throw invalido('rol_requerido', 'rol', 'Sin equipo_id, manda el rol del equipo')
            const id = identificador(input, '')
            antes = (await t.trx
                .from(TABLA_EQUIPOS_CLIENTE)
                .where({ servicio_id: input.servicio_id, rol: input.rol })
                .forUpdate()
                .first()) as FilaEquipoCliente | null
            if (antes) {
                t.fijarEntidad('equipo_cliente', Number(antes.id))
                const conIdentidad = Boolean(antes.serie || antes.mac)
                if (conIdentidad && !coincide(antes, id)) {
                    const anterior = input.reemplaza ? identificador(input.reemplaza, 'reemplaza') : null
                    if (!anterior || !coincide(antes, anterior)) {
                        throw new ProblemaConExtensiones(
                            409,
                            'equipo_cliente_distinto',
                            'Otro equipo',
                            `El ${input.rol} del servicio es otro aparato: para sustituirlo manda reemplaza con su serie o MAC`,
                            { actual: { rol: antes.rol, serie: antes.serie, mac: antes.mac } },
                        )
                    }
                    reemplazado = true
                    cambios.serie = id.serie
                    cambios.mac = id.mac
                } else {
                    if (id.serie && !antes.serie) cambios.serie = id.serie
                    if (id.mac && !antes.mac) cambios.mac = id.mac
                }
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
        cambios.clave_cifrada = cifrar(input.clave as string)
        cambios.clave_cambiada_en = new Date()
        cambios.clave_cambiada_por = usuarioDelActor(t.ctx.actor)
        if (input.usuario !== undefined && input.usuario !== null) cambios.usuario = input.usuario
        if (reemplazado && input.usuario === undefined) cambios.usuario = null
        const campos = await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(antes.id) },
            planoAuditable(creado ? { ...antes, clave_cifrada: null } : antes),
            planoAuditable({ ...antes, ...cambios }),
        )
        const [fila] = (await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where('id', antes.id)
            .update({
                ...cambios,
                ...(reemplazado ? { unidad_id: null } : {}),
                version: Number(antes.version) + 1,
                updated_at: new Date(),
            })
            .returning('*')) as FilaEquipoCliente[]
        t.anotarAuditoria({ equipo_id: Number(antes.id), rol: antes.rol, creado, reemplazado })
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(antes.id),
            rol: antes.rol,
            accion: creado ? 'agregado' : reemplazado ? 'reemplazado' : 'clave',
            campos: campos.map((c) => (c === 'password' ? 'clave' : c)),
            clave_cambiada: true,
            origen: input.origen ?? null,
        })
        return vistaEquipoCliente(fila!)
    }
}
