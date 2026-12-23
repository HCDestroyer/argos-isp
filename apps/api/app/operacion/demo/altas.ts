import CrearCliente from '#core/actions/crear_cliente'
import CrearContactoCliente from '#core/actions/crear_contacto_cliente'
import CrearServicio from '#core/actions/crear_servicio'
import AgregarAdicionalServicio from '#core/actions/agregar_adicional_servicio'
import FijarFacturarDesde from '#importacion/actions/fijar_facturar_desde'
import AsignarComodato from '#inventario/actions/asignar_comodato'
import db from '@adonisjs/lucid/services/db'
import { entidadPorExterno } from '#core/ids_externos'
import { CERO, dec, type Dec } from '#ledger/dinero'
import { ctxSistema, type EstadoDemo } from '#operacion/demo/contexto'
import { PLANES, esPlanCable, type ClienteDemo, type ServicioDemo } from '#operacion/demo/plan'

/**
 * Altas de `demo:operacion`: cliente (con su contacto) y sus servicios, por las acciones de A1
 * (`clientes.crear`, `servicios.crear`, `clientes.crear_contacto`, `servicios.agregar_adicional`),
 * A3/A6 (`importacion.fijar_facturar_desde`) e inventario (`inventario.asignar_comodato`).
 * Idempotente por el id externo `demo` de cliente y servicio.
 */

/** Altas de cliente en curso: dos servicios del mismo cliente en paralelo esperan la misma alta. */
const enCurso = new Map<string, Promise<number>>()

export function altaCliente(e: EstadoDemo, c: ClienteDemo): Promise<number> {
    const ya = e.clientes.get(c.externo)
    if (ya) return Promise.resolve(ya)
    let alta = enCurso.get(c.externo)
    if (!alta) {
        alta = crearCliente(e, c).finally(() => enCurso.delete(c.externo))
        enCurso.set(c.externo, alta)
    }
    return alta
}

async function crearCliente(e: EstadoDemo, c: ClienteDemo): Promise<number> {
    const empresaId = e.empresaId(c.empresa)
    const externo = { sistema: e.mundo.sistema, id: c.externo }
    let id = await entidadPorExterno('cliente', externo)
    if (!id) {
        const conDocumento = c.nit_cui !== 'CF'
        const creado = await new CrearCliente().execute(
            {
                nombre: c.nombre,
                tipo: c.tipo,
                nit_cui: c.nit_cui,
                nombre_fiscal: conDocumento ? c.nombre : null,
                direccion_fiscal: conDocumento ? c.direccion : 'Ciudad',
                email: c.email,
                ...(c.tipo === 'empresa' ? { telefono: c.telefono } : { movil: c.telefono }),
                direccion: c.direccion,
                coordenadas: c.coordenadas,
                zona_id: e.zonas.get(c.zona) ?? null,
                canal_preferido: c.canal,
                externo,
            },
            ctxSistema(empresaId),
        )
        id = Number(creado.id)
        e.contar('clientes')
        if (c.contacto) {
            await new CrearContactoCliente().execute(
                {
                    cliente_id: id,
                    nombre: c.contacto.nombre,
                    relacion: c.contacto.relacion,
                    telefonos: [{ numero: c.contacto.telefono, whatsapp: true, principal: true }],
                },
                ctxSistema(empresaId),
            )
            e.contar('contactos')
        }
    }
    e.clientes.set(c.externo, id)
    return id
}

export async function altaServicio(e: EstadoDemo, c: ClienteDemo, s: ServicioDemo): Promise<number> {
    const ya = e.servicios.get(s.externo)
    if (ya) return ya
    const clienteId = await altaCliente(e, c)
    const empresaId = e.empresaId(c.empresa)
    const ctx = ctxSistema(empresaId)
    const router = e.mundo.routers.find((r) => r.clave === s.router)!
    const externo = { sistema: e.mundo.sistema, id: s.externo }
    let id = await entidadPorExterno('servicio', externo)
    if (!id) {
        // el cable va por la fibra (ONU) sin router, IP ni PPPoE
        const cable = esPlanCable(s.plan)
        const creado = await new CrearServicio().execute(
            {
                cliente_id: clienteId,
                empresa_id: empresaId,
                router_id: cable ? null : e.routers.get(s.router)!,
                plan_id: e.planes.get(s.plan)!,
                plantilla_facturacion_id: e.plantillas.get(s.plantilla)!,
                fecha_instalacion: s.pendiente ? null : s.instalacion,
                direccion: s.direccion,
                coordenadas: s.coordenadas,
                ...(cable || router.tipo_conexion === 'pppoe' ? {} : { mac: s.mac }),
                ...(s.pendiente ? { estado_inicial: 'pendiente_instalacion' as const } : {}),
                externo,
            },
            ctx,
        )
        id = Number(creado.id)
        e.contar(s.pendiente ? 'servicios_pendientes' : 'servicios')
        // ya era cliente antes de la historia: factura desde el primer periodo de la ventana (sin cobrar
        // hacia atrás lo que se cobró en su "sistema anterior")
        if (c.antiguo && !s.pendiente && s.instalacion < e.mundo.inicio) {
            await new FijarFacturarDesde().execute({ servicio_id: id }, ctx)
        }
        if (s.adicional) {
            const precio = s.adicional === 'IPTV' ? '45.00' : '95.00'
            await new AgregarAdicionalServicio().execute(
                {
                    servicio_id: id,
                    adicional_id: e.adicionales.get(`${c.empresa}:${s.adicional}`)!,
                    modalidad: 'cobrado',
                    precio,
                    identificador: `${s.adicional.toLowerCase()}-${s.externo}`,
                },
                ctx,
            )
            e.contar(`adicional_${s.adicional.toLowerCase()}`)
        }
        if (s.comodato) {
            const sku = router.tecnologia === 'inalambrico' ? 'CPE-LHG5' : 'ONU-HG8145'
            const productoId = e.productos.get(`${c.empresa}:${sku}`)
            const unidad = productoId ? e.unidadesLibres.get(productoId)?.shift() : undefined
            if (unidad) {
                await new AsignarComodato().execute(
                    {
                        servicio_id: id,
                        unidad_id: unidad,
                        fecha: s.instalacion > e.mundo.preparacion ? s.instalacion : e.mundo.preparacion,
                        bodega_id: e.bodegas.get(c.empresa)!,
                    },
                    ctx,
                )
                e.contar('comodatos')
            }
        }
    }
    e.servicios.set(s.externo, id)
    return id
}

/** Precio mensual aproximado de los servicios vigentes del cliente (para adelantos). */
export function mensualidad(c: ClienteDemo): Dec {
    return c.servicios
        .filter((s) => !s.pendiente && !s.retiro)
        .reduce(
            (suma, s) =>
                suma
                    .plus(dec(PLANES.find((p) => p.clave === s.plan)!.precio))
                    .plus(dec(s.adicional === 'IPTV' ? '45.00' : s.adicional === 'CABLE' ? '95.00' : '0')),
            CERO,
        )
}

/** Recarga los ids ya creados (reanudación): clientes y servicios por su id externo `demo`. */
export async function cargarIdsExistentes(e: EstadoDemo) {
    const filas = (await db
        .from('core.ids_externos')
        .where('sistema', e.mundo.sistema)
        .whereIn('entidad_tipo', ['cliente', 'servicio'])
        .select('entidad_tipo', 'externo_id', 'entidad_id')) as Array<{
        entidad_tipo: string
        externo_id: string
        entidad_id: number
    }>
    for (const f of filas) {
        if (f.entidad_tipo === 'cliente') e.clientes.set(f.externo_id, Number(f.entidad_id))
        else e.servicios.set(f.externo_id, Number(f.entidad_id))
    }
}
