import { usuarioDelActor } from '#shared/contexto'
import type { Transaccion } from '#shared/domain_action'
import { Conflicto, Problema, ValidacionFallida } from '#shared/errores'
import { actualizarConVersion } from '#shared/version'
import { exigirUnico, exigirVisible, exigirEmpresa } from '#network/red_acceso/reglas'
import {
    CAMPOS_ANTENA,
    emitirPuntoAcceso,
    exigirEditableEnArgos,
    fijarRangoPunto,
    puntoParaAuditoria,
    verPuntoAcceso,
    type DatosAntena,
    type PuntoAccesoVista,
} from '#network/red_acceso/puntos_acceso'

/**
 * Lo común de crear y editar un punto de acceso (`contratos/antenas.md` §4), para los dos tipos: las
 * acciones de antena y de puerto PON solo validan lo suyo y llaman aquí. Diff en `audit.cambios` con la
 * entidad `antena` o `puerto_pon` y `red_acceso.cambiada` con los campos que cambiaron.
 */

export interface CambiosComunesPunto {
    /** solo si el punto aún no tiene router (un PON); cambiarlo después es `puntos_acceso.mover_router` */
    router_id?: number | null
    nombre?: string
    empresa_id?: number | null
    zona_id?: number | null
    activo?: boolean
    descripcion?: string | null
    origen?: string
    id_externo?: string | null
    /** reemplazo completo del rango (redes IPv4 del router del punto) */
    redes_ipv4_ids?: number[]
}

export type CambiosAntena = Partial<Omit<DatosAntena, 'tiene_clave'>>

export const entidadPunto = (tipo: 'pon' | 'antena') => (tipo === 'pon' ? 'puerto_pon' : 'antena')

async function exigirRouterExiste(t: Transaccion, routerId: number) {
    const r = await t.trx.from('network.routers').where('id', routerId).select('id').first()
    if (!r) {
        throw new ValidacionFallida([{ field: 'router_id', message: 'El router no existe', rule: 'exists' }])
    }
}

async function exigirZonaExiste(t: Transaccion, zonaId: number) {
    const z = await t.trx.from('core.zonas').where('id', zonaId).select('id').first()
    if (!z) throw new ValidacionFallida([{ field: 'zona_id', message: 'La zona no existe', rule: 'exists' }])
}

async function exigirNombreLibre(t: Transaccion, routerId: number, nombre: string, exceptoId?: number) {
    await exigirUnico(
        t.trx,
        'network.puntos_acceso',
        (q) =>
            q
                .where('tipo', 'antena')
                .where('router_id', routerId)
                .whereRaw('lower(nombre) = lower(?)', [nombre]),
        'punto_duplicado',
        `El router ya tiene una antena «${nombre}»`,
        exceptoId,
    )
}

async function exigirExternoLibre(t: Transaccion, origen: string, idExterno: string, exceptoId?: number) {
    await exigirUnico(
        t.trx,
        'network.puntos_acceso',
        (q) => q.where('origen', origen).where('id_externo', idExterno),
        'externo_duplicado',
        `Ya hay un punto de acceso con id externo ${idExterno} de ${origen}`,
        exceptoId,
    )
}

/** Inserta o actualiza la fila 1:1 de la antena con lo que vino. */
async function guardarAntena(t: Transaccion, puntoId: number, datos: CambiosAntena, alta: boolean) {
    const columnas = Object.fromEntries(
        CAMPOS_ANTENA.filter((c) => datos[c] !== undefined).map((c) => [c, datos[c]]),
    )
    if (alta) {
        await t.trx
            .insertQuery()
            .table('network.puntos_acceso_antena')
            .insert({ punto_acceso_id: puntoId, ...columnas })
    } else if (Object.keys(columnas).length > 0) {
        await t.trx.from('network.puntos_acceso_antena').where('punto_acceso_id', puntoId).update(columnas)
    }
}

/** Abre el primer tramo del historial de router del punto. */
export async function abrirTramoRouter(
    t: Transaccion,
    puntoId: number,
    routerId: number | null,
    extra: { motivo: string; movimiento_id?: number | null } = { motivo: 'alta' },
) {
    await t.trx
        .from('network.puntos_acceso_routers')
        .where('punto_acceso_id', puntoId)
        .whereNull('hasta')
        .update({ hasta: t.trx.knexRawQuery('now()') } as Record<string, unknown>)
    await t.trx
        .insertQuery()
        .table('network.puntos_acceso_routers')
        .insert({
            punto_acceso_id: puntoId,
            router_id: routerId,
            movido_por: usuarioDelActor(t.ctx.actor),
            motivo: extra.motivo,
            movimiento_id: extra.movimiento_id ?? null,
        })
}

/** Crea una antena (el PON se sigue creando en su OLT con `olts.editar`). */
export async function crearAntena(
    t: Transaccion,
    entrada: CambiosComunesPunto &
        CambiosAntena & { router_id: number; nombre: string; tipo_antena: DatosAntena['tipo_antena'] },
): Promise<PuntoAccesoVista> {
    exigirEmpresa(t.ctx, entrada.empresa_id)
    await exigirRouterExiste(t, entrada.router_id)
    if (entrada.zona_id) await exigirZonaExiste(t, entrada.zona_id)
    await exigirNombreLibre(t, entrada.router_id, entrada.nombre)
    const origen = entrada.origen ?? 'argos'
    if (entrada.id_externo) await exigirExternoLibre(t, origen, entrada.id_externo)
    const [fila] = (await t.trx
        .insertQuery()
        .table('network.puntos_acceso')
        .insert({
            tipo: 'antena',
            router_id: entrada.router_id,
            nombre: entrada.nombre,
            empresa_id: entrada.empresa_id ?? null,
            zona_id: entrada.zona_id ?? null,
            activo: entrada.activo ?? true,
            descripcion: entrada.descripcion ?? null,
            origen,
            id_externo: entrada.id_externo ?? null,
        })
        .returning('id')) as Array<{ id: number }>
    const id = Number(fila!.id)
    t.fijarEntidad('antena', id)
    await guardarAntena(t, id, entrada, true)
    await abrirTramoRouter(t, id, entrada.router_id)
    if (entrada.redes_ipv4_ids?.length) {
        await fijarRangoPunto(t, { id, router_id: entrada.router_id }, entrada.redes_ipv4_ids)
    }
    const punto = await verPuntoAcceso(id, t.trx)
    t.fijarEmpresa(punto.empresa_id ?? t.ctx.empresaId ?? null)
    await t.registrarCambios({ tipo: 'antena', id }, null, puntoParaAuditoria(punto))
    await emitirPuntoAcceso(t, punto, 'creada', [])
    return punto
}

/**
 * Edita lo común de un punto (y los datos de antena si es antena) con control optimista por `version`.
 * `columnasPropias`: columnas del tipo que ya validó quien llama (p. ej. `identificador` del PON).
 */
export async function editarPunto(
    t: Transaccion,
    entrada: {
        id: number
        version: number
        comunes: CambiosComunesPunto
        antena?: CambiosAntena
        columnasPropias?: Record<string, unknown>
        /** la sincronización del sistema dueño (§5) puede editar lo que en Argos es de solo lectura */
        sincronizacion?: boolean
    },
): Promise<{ antes: PuntoAccesoVista; despues: PuntoAccesoVista }> {
    const { id, version, comunes } = entrada
    const antes = await verPuntoAcceso(id, t.trx)
    t.fijarEntidad(entidadPunto(antes.tipo), id)
    exigirVisible(t.ctx, antes.empresa_id)
    t.fijarEmpresa(antes.empresa_id ?? t.ctx.empresaId ?? null)
    exigirEditableEnArgos(antes, entrada.sincronizacion)
    if (comunes.empresa_id !== undefined) exigirEmpresa(t.ctx, comunes.empresa_id)
    if (antes.tipo === 'pon' && comunes.empresa_id !== undefined) {
        throw new ValidacionFallida([
            { field: 'empresa_id', message: 'La empresa de un puerto PON es la de su OLT', rule: 'pon' },
        ])
    }
    const routerId = comunes.router_id !== undefined ? comunes.router_id : antes.router_id
    if (comunes.router_id !== undefined && comunes.router_id !== antes.router_id) {
        if (antes.router_id !== null) {
            throw new Conflicto(
                `«${antes.etiqueta}» ya está en un router: muévelo con «Mover a otro router»`,
                'punto_con_router',
                'Usa mover a otro router',
            )
        }
        if (comunes.router_id === null) {
            throw new ValidacionFallida([{ field: 'router_id', message: 'Obligatorio', rule: 'required' }])
        }
        await exigirRouterExiste(t, comunes.router_id)
    }
    if (comunes.zona_id) await exigirZonaExiste(t, comunes.zona_id)
    if (antes.tipo === 'antena' && comunes.nombre && routerId !== null) {
        await exigirNombreLibre(t, routerId, comunes.nombre, id)
    }
    const origen = comunes.origen ?? antes.origen
    const idExterno = comunes.id_externo !== undefined ? comunes.id_externo : antes.id_externo
    if (idExterno && (comunes.origen !== undefined || comunes.id_externo !== undefined)) {
        await exigirExternoLibre(t, origen, idExterno, id)
    }
    const { redes_ipv4_ids: redes, nombre, ...resto } = comunes
    const columnas: Record<string, unknown> = Object.fromEntries(
        Object.entries({
            ...resto,
            ...(antes.tipo === 'antena' && nombre ? { nombre } : {}),
            ...entrada.columnasPropias,
        }).filter(([, v]) => v !== undefined),
    )
    await actualizarConVersion(t.trx, 'network.puntos_acceso', id, version, columnas)
    if (antes.tipo === 'antena' && entrada.antena) await guardarAntena(t, id, entrada.antena, false)
    if (antes.router_id === null && routerId !== null) {
        await abrirTramoRouter(t, id, routerId, { motivo: 'router_asignado' })
    }
    if (redes !== undefined) await fijarRangoPunto(t, { id, router_id: routerId }, redes)
    const despues = await verPuntoAcceso(id, t.trx)
    const campos = await t.registrarCambios(
        { tipo: entidadPunto(antes.tipo), id },
        puntoParaAuditoria(antes),
        puntoParaAuditoria(despues),
    )
    if (campos.length > 0) await emitirPuntoAcceso(t, despues, 'editada', campos)
    return { antes, despues }
}

/**
 * Eliminar solo sin historial (`contratos/eliminar.md`): con servicios (también retirados) o
 * movimientos → 422 `punto_con_historial`; con VLAN → 409 `punto_con_vlans`. Libera su rango con diff.
 */
export async function eliminarPunto(t: Transaccion, punto: PuntoAccesoVista) {
    exigirEditableEnArgos(punto)
    const [servicios] = (await t.trx
        .from('core.servicios')
        .where('punto_acceso_id', punto.id)
        .count('* as n')) as Array<{ n: string | number }>
    const [movimientos] = (await t.trx
        .from('network.puntos_acceso_movimientos')
        .where('punto_acceso_id', punto.id)
        .count('* as n')) as Array<{ n: string | number }>
    const errores = []
    if (Number(servicios?.n ?? 0) > 0) {
        errores.push({
            field: 'servicios',
            message: `tiene ${servicios!.n} servicios (también cuentan los retirados)`,
            rule: 'historial',
        })
    }
    if (Number(movimientos?.n ?? 0) > 0) {
        errores.push({
            field: 'movimientos',
            message: `tiene ${movimientos!.n} movimientos de router`,
            rule: 'historial',
        })
    }
    if (errores.length > 0) {
        throw new Problema(
            422,
            'punto_con_historial',
            'Punto de acceso con historial',
            `«${punto.etiqueta}» ${errores.map((e) => e.message).join(', ')}: desactívalo en lugar de eliminarlo`,
            errores,
        )
    }
    if (punto.vlans.length > 0) {
        throw new Conflicto(
            `«${punto.etiqueta}» tiene ${punto.vlans.length} VLAN: quítalas primero`,
            punto.tipo === 'pon' ? 'puerto_con_vlans' : 'punto_con_vlans',
        )
    }
    await fijarRangoPunto(t, { id: punto.id, router_id: punto.router_id }, [])
    await t.trx.from('network.puntos_acceso').where('id', punto.id).delete()
    await t.registrarCambios(
        { tipo: entidadPunto(punto.tipo), id: punto.id },
        puntoParaAuditoria(punto),
        null,
    )
    await emitirPuntoAcceso(t, punto, 'eliminada', [])
}
