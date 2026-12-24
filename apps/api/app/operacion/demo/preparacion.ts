import db from '@adonisjs/lucid/services/db'
import EditarEmpresa from '#core/actions/editar_empresa'
import CrearEmpresa from '#core/actions/crear_empresa'
import CrearUsuario from '#core/actions/crear_usuario'
import EditarUsuario from '#core/actions/editar_usuario'
import CrearRol from '#core/actions/crear_rol'
import CrearZona from '#core/actions/crear_zona'
import CrearAdicional from '#core/actions/crear_adicional'
import ConfigurarFel from '#fiscal/actions/configurar_fel'
import GuardarCredencialesFel from '#fiscal/actions/guardar_credenciales_fel'
import { configuracionFel } from '#fiscal/fel/configuracion'
import { exigirFelDeLaboratorio } from '#operacion/demo/integraciones_reales'
import CrearCaja from '#ledger/actions/crear_caja'
import EditarCaja from '#ledger/actions/editar_caja'
import CrearProveedor from '#ledger/actions/crear_proveedor'
import RegistrarCompra from '#ledger/actions/registrar_compra'
import CrearCuentaBancaria from '#billing/actions/crear_cuenta_bancaria'
import CrearPlantilla from '#billing/actions/crear_plantilla'
import CrearRouter from '#network/actions/crear_router'
import CrearRedIpv4 from '#network/actions/crear_red_ipv4'
import CrearBloqueIpv6 from '#network/actions/crear_bloque_ipv6'
import CrearPoolIpv6 from '#network/actions/crear_pool_ipv6'
import CrearOlt from '#network/actions/crear_olt'
import CrearPuertoPon from '#network/actions/crear_puerto_pon'
import CrearAntena from '#network/actions/crear_antena'
import CrearPlan from '#network/actions/crear_plan'
import ImplementarPlan from '#network/actions/implementar_plan'
import CrearBodega from '#inventario/actions/crear_bodega'
import CrearProducto from '#inventario/actions/crear_producto'
import { entidadPorExterno } from '#core/ids_externos'
import { LOCALIDADES, LOCALIDADES_SEGUNDA } from '#operacion/demo/datos_gt'
import { TELEFONOS_EMPRESAS_DEMO, correoDemo, nitDemo, telefonoDemo } from '#operacion/demo/ficticios'
import { PLANES, PLANTILLAS, type RouterDemo } from '#operacion/demo/plan'
import { ctxSistema, type ClaveEmpresa, type EstadoDemo, type Progreso } from '#operacion/demo/contexto'
import { contrasenaAlAzar, secretoAlAzar } from '#operacion/demo/empresa_demo'

/** `.etiqueta` en los correos de una corrida aislada (sufijo `· etiqueta`); '' si no. */
function etiquetaCorreo(e: EstadoDemo): string {
    return e.mundo.sufijo ? `.${e.mundo.sufijo.replace(' · ', '').toLowerCase()}` : ''
}

/** Id de lo que devuelve una acción de alta. */
async function idDe(alta: Promise<{ id: number | string }>): Promise<number> {
    const creado = await alta
    return Number(creado.id)
}

/**
 * Fases de catálogo de `demo:operacion` (empresas, usuarios, tesorería, red, planes, inventario).
 * Cada paso busca primero lo que ya existe (nombre, NIT, correo o id externo `demo`) y solo crea lo
 * que falta: una corrida reanudada pasa por aquí sin duplicar nada.
 */

const EMPRESAS = {
    principal: {
        // NIT, teléfono y correo de demostración (`ficticios.ts`): no son de ninguna empresa real
        nit: nitDemo(900_000_001),
        razon_social: 'Conecta Altiplano, Sociedad Anónima',
        nombre_comercial: 'Conecta Altiplano',
        direccion_fiscal: '7a. avenida 12-45 zona 4 de Mixco, Guatemala',
        municipio: 'Mixco',
        departamento: 'Guatemala',
        telefono: telefonoDemo(TELEFONOS_EMPRESAS_DEMO.principal),
        correo: correoDemo('facturacion.conecta-altiplano'),
    },
    segunda: {
        nit: nitDemo(900_000_002),
        razon_social: 'Señal Verapaz, Sociedad Anónima',
        nombre_comercial: 'Señal Verapaz',
        direccion_fiscal: '1a. calle 4-18 zona 1, Cobán, Alta Verapaz',
        municipio: 'Cobán',
        departamento: 'Alta Verapaz',
        telefono: telefonoDemo(TELEFONOS_EMPRESAS_DEMO.segunda),
        correo: correoDemo('cobros.senal-verapaz'),
    },
} as const

/**
 * Datos de la empresa. En una corrida aislada el nombre lleva el sufijo y el NIT sale de la
 * etiqueta (con su dígito verificador), para no encontrar la empresa de otra corrida.
 */
/** NIT y nombre de las empresas que crearía la demo (para buscar las de una corrida anterior). */
export function empresasDelMundo(
    e: EstadoDemo,
    empresas: 1 | 2,
): Array<{ clave: ClaveEmpresa; nit: string; nombre: string }> {
    const claves: ClaveEmpresa[] = empresas === 2 ? ['principal', 'segunda'] : ['principal']
    return claves.map((clave) => {
        const d = datosEmpresa(e, clave)
        return { clave, nit: d.nit, nombre: d.nombre_comercial }
    })
}

function datosEmpresa(e: EstadoDemo, clave: ClaveEmpresa) {
    const base = EMPRESAS[clave]
    if (!e.mundo.sufijo) return { ...base }
    let h = 0
    for (const c of e.mundo.sufijo) h = (h * 31 + c.charCodeAt(0)) % 900_000
    return {
        ...base,
        nit: nitDemo((clave === 'principal' ? 910_000_000 : 920_000_000) + h),
        razon_social: `${base.razon_social}${e.mundo.sufijo}`,
        nombre_comercial: `${base.nombre_comercial}${e.mundo.sufijo}`,
    }
}

/** Datos del alta: en `--empresa-demo`, con la marca `es_demo` (solo por consola, nunca cambia). */
function altaEmpresa<T extends object>(e: EstadoDemo, datos: T): T & { es_demo?: true } {
    return e.mundo.empresaDemo ? { ...datos, es_demo: true as const } : datos
}

export async function faseEmpresas(e: EstadoDemo, empresas: 1 | 2, log: Progreso, nueva = false) {
    const datos = (clave: ClaveEmpresa) => datosEmpresa(e, clave)
    if (nueva) {
        const nit = datos('principal').nit
        const existente = (await db.from('core.empresas').where('nit', nit).select('id').first()) as {
            id: number
        } | null
        const id = existente
            ? Number(existente.id)
            : Number(await idDe(new CrearEmpresa().execute(altaEmpresa(e, datos('principal')), ctxSistema())))
        if (!existente) e.contar('empresas')
        e.empresas.set('principal', id)
    }
    const principal = (await db
        .from('core.empresas')
        .where('activa', true)
        .orderBy('id', 'asc')
        .select('id', 'nit', 'version')
        .first()) as { id: number; nit: string | null; version: number }
    // sin `nueva`, la principal es la primera empresa activa; se completa si no tiene NIT
    if (!nueva && !principal.nit) {
        await new EditarEmpresa().execute(
            { id: Number(principal.id), version: principal.version, ...datos('principal') },
            ctxSistema(),
        )
        e.contar('empresas_editadas')
    }
    if (!nueva) e.empresas.set('principal', Number(principal.id))
    if (empresas === 2) {
        const nit = datos('segunda').nit
        const existente = (await db.from('core.empresas').where('nit', nit).select('id').first()) as {
            id: number
        } | null
        const id = existente
            ? Number(existente.id)
            : await idDe(new CrearEmpresa().execute(altaEmpresa(e, datos('segunda')), ctxSistema()))
        if (!existente) e.contar('empresas')
        e.empresas.set('segunda', Number(id))
    }
    // FEL con el certificador falso (ambiente de pruebas): nunca INFILE ni producción. Una empresa
    // con otro certificador detiene la demo (`FelRealEnEmpresaDemo`), aunque se hayan aceptado las
    // integraciones reales: sus facturas irían a ese certificador.
    await exigirFelDeLaboratorio(e.empresas.values())
    for (const [, empresaId] of e.empresas) {
        const fel = await configuracionFel(empresaId)
        if (fel.proveedor === 'falso') continue
        await new ConfigurarFel().execute(
            {
                empresa_id: empresaId,
                proveedor: 'falso',
                ambiente: 'pruebas',
                modo: 'opcional',
                version: fel.version,
            },
            ctxSistema(empresaId),
        )
        await new GuardarCredencialesFel().execute(
            {
                empresa_id: empresaId,
                ambiente: 'pruebas',
                proveedor: 'falso',
                secreto: { usuario: 'demo', llave: 'demo-no-secreta' },
            },
            ctxSistema(empresaId),
        )
        e.contar('fel_configurada')
    }
    log(`empresas: ${[...e.empresas.values()].join(', ')} (FEL falsa en pruebas, modo opcional)`)
}

/** Cajeros por caja, un tesorero por empresa (recibe las entregas y deposita). */
const CAJAS: ReadonlyArray<{ empresa: ClaveEmpresa; nombre: string; cajero: string; zonas: string[] }> = [
    {
        empresa: 'principal',
        nombre: 'Oficina Central Mixco',
        cajero: 'Lesly Orellana',
        zonas: ['Mixco', 'Zona 18'],
    },
    {
        empresa: 'principal',
        nombre: 'Agencia Villa Nueva',
        cajero: 'Byron Estrada',
        zonas: ['Villa Nueva', 'San Miguel Petapa', 'Amatitlán'],
    },
    {
        empresa: 'principal',
        nombre: 'Agencia Chimaltenango',
        cajero: 'Mayra Cuxil',
        zonas: ['Chimaltenango', 'Antigua Guatemala', 'Escuintla'],
    },
    {
        empresa: 'segunda',
        nombre: 'Agencia Cobán',
        cajero: 'Edwin Coyoy',
        zonas: ['Cobán', 'San Pedro Carchá'],
    },
]

/**
 * Rol propio de la demo con `pagos.elegir_certificacion`: con él los cajeros ven el interruptor
 * «Certificar factura (FEL)» y deciden en cada cobro (`contratos/certificacion-en-caja.md` §1). Sin
 * él, la caja `elige_operador` aplicaría siempre su valor por defecto.
 */
const ROL_ELIGE_FACTURA = 'cajero_elige_factura'

async function rolEligeFactura(): Promise<number> {
    const existente = (await db
        .from('core.roles')
        .where('nombre', ROL_ELIGE_FACTURA)
        .select('id')
        .first()) as {
        id: number
    } | null
    if (existente) return Number(existente.id)
    const creado = await new CrearRol().execute(
        {
            nombre: ROL_ELIGE_FACTURA,
            descripcion: 'Demo: el cajero decide al cobrar si certifica la factura (FEL opcional)',
            permisos: ['pagos.elegir_certificacion'],
        },
        ctxSistema(),
    )
    return Number(creado.id)
}

async function usuario(
    e: EstadoDemo,
    nombre: string,
    email: string,
    rol: string,
    extras: number[] = [],
    empresaId: number | null = null,
): Promise<number> {
    const existente = (await db
        .from('core.usuarios')
        .where('email', email)
        .select('id', 'version')
        .first()) as {
        id: number
        version: number
    } | null
    if (existente) {
        // corridas anteriores: suma los roles que falten (sin quitar los que ya tenga)
        const actuales = (await db
            .from('core.usuarios_roles')
            .where('usuario_id', existente.id)
            .select('role_id', 'alcance_tipo', 'alcance_id')) as Array<{
            role_id: number
            alcance_tipo: 'router' | 'zona' | 'caja' | null
            alcance_id: number | null
        }>
        const faltan = extras.filter((id) => !actuales.some((a) => Number(a.role_id) === id))
        if (faltan.length > 0) {
            await new EditarUsuario().execute(
                {
                    id: Number(existente.id),
                    version: Number(existente.version),
                    roles: [
                        ...actuales.map((a) => ({
                            role_id: Number(a.role_id),
                            alcance_tipo: a.alcance_tipo,
                            alcance_id: a.alcance_id === null ? null : Number(a.alcance_id),
                        })),
                        ...faltan.map((role_id) => ({ role_id })),
                    ],
                },
                ctxSistema(),
            )
        }
        return Number(existente.id)
    }
    const rolFila = (await db.from('core.roles').where('nombre', rol).select('id').firstOrFail()) as {
        id: number
    }
    const roleId = rolFila.id
    // empresa demo (instalación real): el usuario solo ve su empresa demo y su contraseña es al azar
    // (no se imprime: quien quiera entrar como cajero de la demo la restablece desde Usuarios)
    const demo = e.mundo.empresaDemo && empresaId !== null
    const creado = await new CrearUsuario().execute(
        {
            nombre,
            email,
            password: demo ? contrasenaAlAzar() : 'demo-operacion-2026',
            roles: [{ role_id: Number(roleId) }, ...extras.map((role_id) => ({ role_id }))],
        },
        demo ? { ...ctxSistema(empresaId), empresasPermitidas: [empresaId] } : ctxSistema(),
    )
    e.contar('usuarios')
    return Number(creado.id)
}

/**
 * Certificación de las cajas de la demo (`contratos/certificacion-en-caja.md`): con la FEL
 * `opcional` de la empresa, «El cajero elige» con el interruptor apagado; el cajero lo enciende
 * cuando el cliente da su NIT o CUI (`HistoriaDemo.pagar`). Así la demo no manda a certificar todo:
 * lo que la caja deja sin certificar queda en «Por certificar». Con la FEL obligatoria o
 * desactivada la caja queda `automatica` (la única que esas empresas permiten).
 */
async function certificacionDeCaja(e: EstadoDemo, empresaId: number) {
    // empresa demo: sin el rol global `cajero_elige_factura` (no se crean catálogos globales); la caja
    // queda `automatica` y la FEL opcional certifica como siempre
    if (e.mundo.empresaDemo) return null
    const fel = await configuracionFel(empresaId)
    return fel.modo === 'opcional'
        ? { certificacion: 'elige_operador' as const, certificar_por_defecto: false }
        : null
}

export async function faseTesoreria(e: EstadoDemo, log: Progreso) {
    const eligeFactura = e.mundo.empresaDemo ? null : await rolEligeFactura()
    for (const [clave, empresaId] of e.empresas) {
        const certificacion = await certificacionDeCaja(e, empresaId)
        e.tesoreros.set(
            clave,
            await usuario(
                e,
                `Tesorería ${clave === 'principal' ? 'Conecta' : 'Verapaz'}`,
                correoDemo(`tesoreria.${clave}${etiquetaCorreo(e)}`),
                'contabilidad',
                [],
                empresaId,
            ),
        )
        for (const c of CAJAS.filter((x) => x.empresa === clave)) {
            const slug = c.cajero
                .toLowerCase()
                .normalize('NFD')
                .replace(/[^a-z ]/g, '')
                .replace(/ /g, '.')
            const cajeroId = await usuario(
                e,
                c.cajero,
                correoDemo(`${slug}${etiquetaCorreo(e)}`),
                'cajero',
                eligeFactura === null ? [] : [eligeFactura],
                empresaId,
            )
            const existente = (await db
                .from('ledger.cajas')
                .where({ empresa_id: empresaId, nombre: `${c.nombre}${e.mundo.sufijo}` })
                .select('id', 'version', 'certificacion', 'certificar_por_defecto')
                .first()) as {
                id: number
                version: number
                certificacion: string
                certificar_por_defecto: boolean | null
            } | null
            const id = existente
                ? Number(existente.id)
                : Number(
                      await idDe(
                          new CrearCaja().execute(
                              {
                                  nombre: `${c.nombre}${e.mundo.sufijo}`,
                                  cajero_id: cajeroId,
                                  empresa_id: empresaId,
                                  fondo_fijo: '500.00',
                                  usuarios: [cajeroId],
                                  ...certificacion,
                              },
                              ctxSistema(empresaId),
                          ),
                      ),
                  )
            if (!existente) e.contar('cajas')
            // corridas anteriores: la caja pasa a decidir la certificación
            if (
                existente &&
                certificacion &&
                (existente.certificacion !== certificacion.certificacion ||
                    existente.certificar_por_defecto !== certificacion.certificar_por_defecto)
            ) {
                await new EditarCaja().execute(
                    { caja_id: id, version: Number(existente.version), ...certificacion },
                    ctxSistema(empresaId),
                )
                e.contar('cajas_certificacion')
            }
            e.cajas.push({ id, empresa: clave, nombre: c.nombre, cajeroId, zonas: c.zonas })
        }
        // cuentas bancarias propias: la primera recibe transferencias y depósitos de los clientes
        const bancos = (await db.from('billing.bancos').select('id', 'nombre')) as Array<{
            id: number
            nombre: string
        }>
        const banco = (n: string) => Number(bancos.find((b) => b.nombre === n)!.id)
        const cuentas =
            clave === 'principal'
                ? [
                      { banco_id: banco('Banrural'), numero: '3-445-10021-7', alias: 'Banrural Monetaria' },
                      { banco_id: banco('Banco Industrial'), numero: '0-987-65432-1', alias: 'BI Monetaria' },
                      { banco_id: banco('BAM'), numero: '30-4512-998-0', alias: 'BAM Ahorro' },
                  ]
                : [{ banco_id: banco('Banrural'), numero: '3-201-77810-2', alias: 'Banrural Cobán' }]
        const ids: number[] = []
        for (const base of cuentas) {
            // el número es único por banco en toda la instalación: si otra empresa ya lo tiene (otra
            // corrida aislada, o la empresa propia de la demo con FEL real en la instalación), lleva
            // el id de la empresa
            const propio = `${base.numero}-${empresaId}`
            const deOtra = await db
                .from('billing.cuentas_bancarias')
                .where({ banco_id: base.banco_id, numero: base.numero })
                .whereNot('empresa_id', empresaId)
                .first()
            const c = { ...base, numero: deOtra ? propio : base.numero }
            const existente = (await db
                .from('billing.cuentas_bancarias')
                .where({ empresa_id: empresaId })
                .whereIn('numero', [base.numero, propio])
                .select('id')
                .first()) as { id: number } | null
            ids.push(
                existente
                    ? Number(existente.id)
                    : Number(
                          await idDe(
                              new CrearCuentaBancaria().execute(
                                  { empresa_id: empresaId, ...c },
                                  ctxSistema(empresaId),
                              ),
                          ),
                      ),
            )
            if (!existente) e.contar('cuentas_bancarias')
        }
        e.cuentas.set(clave, ids)
    }
    // plantillas de facturación (compartidas por las empresas)
    for (const p of PLANTILLAS) {
        const existente = (await db
            .from('billing.plantillas_facturacion')
            .where('nombre', `${p.nombre}${e.mundo.sufijo}`)
            .select('id')
            .first()) as { id: number } | null
        const id = existente
            ? Number(existente.id)
            : Number(
                  await idDe(
                      new CrearPlantilla().execute(
                          { nombre: `${p.nombre}${e.mundo.sufijo}`, ...p.datos },
                          ctxSistema(),
                      ),
                  ),
              )
        if (!existente) e.contar('plantillas')
        e.plantillas.set(p.clave, id)
    }
    log(
        `tesorería: ${e.cajas.length} cajas, ${[...e.cuentas.values()].flat().length} cuentas bancarias, ${e.plantillas.size} plantillas (las cajas con FEL opcional: «El cajero elige», interruptor apagado)`,
    )
}

function hex(n: number) {
    return (n * 256).toString(16)
}

export async function faseRed(e: EstadoDemo, log: Progreso) {
    const localidades = [...LOCALIDADES, ...(e.empresas.has('segunda') ? LOCALIDADES_SEGUNDA : [])]
    for (const l of localidades) {
        const empresa = LOCALIDADES.includes(l) ? 'principal' : 'segunda'
        const existente = (await db
            .from('core.zonas')
            .where('nombre', `${l.zona}${e.mundo.sufijo}`)
            .select('id')
            .first()) as {
            id: number
        } | null
        const id = existente
            ? Number(existente.id)
            : Number(
                  await idDe(
                      new CrearZona().execute(
                          { nombre: `${l.zona}${e.mundo.sufijo}`, empresa_sugerida_id: e.empresaId(empresa) },
                          ctxSistema(),
                      ),
                  ),
              )
        if (!existente) e.contar('zonas')
        e.zonas.set(l.zona, id)
    }
    for (const r of e.mundo.routers) {
        await router(
            e,
            r,
            localidades.find((l) => l.zona === r.zona)!,
        )
    }
    log(`red: ${e.zonas.size} zonas, ${e.routers.size} routers`)
}

async function router(e: EstadoDemo, r: RouterDemo, loc: { lat: number; lon: number }) {
    const empresaId = e.empresaId(r.empresa)
    const ctx = ctxSistema(empresaId)
    const externo = { sistema: e.mundo.sistema, id: `r-${r.clave}` }
    let id = await entidadPorExterno('router', externo)
    if (!id) {
        const host = r.host
        const creado = await new CrearRouter().execute(
            {
                nombre: r.nombre,
                host,
                nas_ip: host,
                api_usuario: 'argos',
                // empresa demo: secretos al azar (nunca los del repositorio); su router no se contacta
                api_password: e.mundo.empresaDemo ? secretoAlAzar() : `demo-api-${r.n}`,
                radius_secret: e.mundo.empresaDemo ? secretoAlAzar() : `demo-radius-${r.n}`,
                modo_seguridad: 'radius',
                tipo_conexion: r.tipo_conexion,
                empresa_sugerida_id: empresaId,
                zona_id: e.zonas.get(r.zona) ?? null,
                coordenadas: coordenadasRouter(r, loc),
                capacidad_bajada_kbps: r.tecnologia === 'inalambrico' ? 1_000_000 : 10_000_000,
                capacidad_subida_kbps: r.tecnologia === 'inalambrico' ? 1_000_000 : 10_000_000,
                externo,
            },
            ctx,
        )
        id = Number(creado.id)
        e.contar('routers')
    }
    e.routers.set(r.clave, id)

    const red = (await db
        .from('network.redes_ipv4')
        .where({ router_id: id })
        .where('cidr', r.cidr)
        .select('id')
        .first()) as {
        id: number
    } | null
    if (red) e.redes.set(r.clave, Number(red.id))
    else {
        const creada = await new CrearRedIpv4().execute(
            {
                router_id: id,
                cidr: r.cidr,
                tipo: 'estatico',
                gateway: r.gateway,
                nombre: r.publica ? 'Públicas corporativas' : 'Clientes',
                dns_primario: '8.8.8.8',
                dns_secundario: '1.1.1.1',
                publica: r.publica,
            },
            ctx,
        )
        e.redes.set(r.clave, Number(creada.id))
        e.contar('redes_ipv4')
    }

    if (r.ipv6) {
        const prefijo = `${e.mundo.v6}:${hex(r.n)}::/40`
        let bloque = (await db
            .from('network.ipv6_bloques')
            .where({ router_id: id, prefijo })
            .select('id')
            .first()) as {
            id: number
        } | null
        if (!bloque) {
            bloque = {
                id: Number(
                    await idDe(
                        new CrearBloqueIpv6().execute(
                            { router_id: id, prefijo, nombre: 'Bloque del sitio' },
                            ctx,
                        ),
                    ),
                ),
            }
            e.contar('ipv6_bloques')
        }
        for (const pool of [
            {
                prefijo: `${e.mundo.v6}:${hex(r.n)}::/48`,
                tipo: 'enlace' as const,
                tamano_entrega: 64 as const,
                nombre_en_router: 'argos-v6-enlace',
            },
            {
                prefijo: `${e.mundo.v6}:${(r.n * 256 + 128).toString(16)}::/44`,
                tipo: 'delegacion' as const,
                tamano_entrega: 56 as const,
                nombre_en_router: 'argos-v6-pd',
            },
        ]) {
            const ya = await db
                .from('network.ipv6_pools')
                .where({ bloque_id: bloque.id, prefijo: pool.prefijo })
                .first()
            if (ya) continue
            await new CrearPoolIpv6().execute({ bloque_id: Number(bloque.id), ...pool }, ctx)
            e.contar('ipv6_pools')
        }
    }

    if (r.puertos_pon > 0) {
        const nombre = `OLT ${r.zona} (${r.nombre.split(' ')[0]})${e.mundo.sufijo}`
        let olt = (await db.from('network.olts').where('nombre', nombre).select('id').first()) as {
            id: number
        } | null
        if (!olt) {
            olt = {
                id: Number(
                    await idDe(
                        new CrearOlt().execute(
                            {
                                nombre,
                                marca: 'Huawei',
                                modelo: 'MA5800-X7',
                                empresa_id: empresaId,
                                descripcion: `Cabecera FTTH de ${r.zona}`,
                            },
                            ctx,
                        ),
                    ),
                ),
            }
            e.contar('olts')
        }
        for (let k = 1; k <= r.puertos_pon; k++) {
            const identificador = `0/1/${k}`
            const ya = await db
                .from('network.olt_puertos_pon')
                .where({ olt_id: olt.id, identificador })
                .first()
            if (ya) continue
            await new CrearPuertoPon().execute(
                { olt_id: Number(olt.id), identificador, descripcion: `PON ${k} · ${r.zona}` },
                ctx,
            )
            e.contar('puertos_pon')
        }
    }

    // inalámbricos: tres sectores (antenas) con coordenadas alrededor de la torre, para ver la
    // cobertura en el mapa y en la factibilidad de Iris
    if (r.tecnologia === 'inalambrico') {
        const [lat, lon] = coordenadasRouter(r, loc).split(',').map(Number) as [number, number]
        for (const [k, azimut] of [0, 120, 240].entries()) {
            const nombre = `Sector ${k + 1} · ${r.zona}${e.mundo.sufijo}`
            const ya = await db
                .from('network.puntos_acceso')
                .where({ tipo: 'antena', router_id: id, nombre })
                .first()
            if (ya) continue
            await new CrearAntena().execute(
                {
                    router_id: id,
                    nombre,
                    tipo_antena: 'sectorial',
                    empresa_id: empresaId,
                    zona_id: e.zonas.get(r.zona) ?? null,
                    marca: 'Ubiquiti',
                    modelo: 'AirMax AC Sector 5 GHz',
                    frecuencia_mhz: 5180 + k * 40,
                    ancho_canal_mhz: 40,
                    azimut_grados: azimut,
                    altura_m: 30,
                    // a ~300 m de la torre en la dirección del sector
                    coordenadas: `${(lat + 0.0027 * Math.cos((azimut * Math.PI) / 180)).toFixed(5)},${(lon + 0.0027 * Math.sin((azimut * Math.PI) / 180)).toFixed(5)}`,
                },
                ctx,
            )
            e.contar('antenas')
        }
    }
}

/** Coordenadas del router: el centro de su localidad con un desfase fijo por router (no se encima). */
function coordenadasRouter(r: RouterDemo, loc: { lat: number; lon: number }): string {
    const dlat = ((r.n % 5) - 2) * 0.004
    const dlon = ((Math.floor(r.n / 5) % 5) - 2) * 0.004
    return `${(loc.lat + dlat).toFixed(5)},${(loc.lon + dlon).toFixed(5)}`
}

export async function fasePlanes(e: EstadoDemo, log: Progreso) {
    const ctx = ctxSistema()
    for (const p of PLANES) {
        const externo = { sistema: e.mundo.sistema, id: `p-${p.clave}` }
        let id = await entidadPorExterno('plan', externo)
        if (!id) {
            id = Number(
                await idDe(
                    new CrearPlan().execute(
                        {
                            nombre: `${p.nombre}${e.mundo.sufijo}`,
                            precio: p.precio,
                            tipo: p.tipo,
                            tipo_servicio: p.tipo_servicio,
                            ...(p.tipo_servicio === 'mixto'
                                ? {
                                      componentes: ['internet' as const, 'cable' as const],
                                      precio_cable: p.precio_cable,
                                  }
                                : {}),
                            ...(p.tipo_servicio === 'cable'
                                ? { bajada_kbps: null, subida_kbps: null }
                                : {
                                      reuso: p.reuso,
                                      bajada_kbps: p.bajada_mb * 1000,
                                      subida_kbps: p.subida_mb * 1000,
                                      bajada_limitada_kbps: 1024,
                                      subida_limitada_kbps: 512,
                                      dual_stack: p.dual_stack,
                                      tamano_prefijo_delegado: 56 as const,
                                  }),
                            // empresa demo: solo en sus routers (no aparece para los routers reales)
                            global: !e.mundo.empresaDemo,
                            externo,
                        },
                        ctx,
                    ),
                ),
            )
            e.contar('planes')
        }
        e.planes.set(p.clave, id)
        // el cable no tiene router: no se implementa
        if (p.tipo_servicio === 'cable') continue
        for (const r of e.mundo.routers.filter((x) => p.tecnologias.includes(x.tecnologia))) {
            const routerId = e.routers.get(r.clave)!
            const ya = await db
                .from('network.planes_routers')
                .where({ plan_id: id, router_id: routerId })
                .first()
            if (ya) continue
            const conV6 = r.ipv6 && p.dual_stack === 'ambos'
            await new ImplementarPlan().execute(
                {
                    plan_id: id,
                    router_id: routerId,
                    profile_ppp: 'default',
                    pool_ipv6_enlace: conV6 ? 'argos-v6-enlace' : null,
                    pool_ipv6_delegacion: conV6 ? 'argos-v6-pd' : null,
                },
                ctxSistema(e.empresaId(r.empresa)),
            )
            e.contar('implementaciones')
        }
    }
    // adicionales de televisión por empresa
    for (const [clave, empresaId] of e.empresas) {
        for (const a of [
            { codigo: 'IPTV', nombre: 'IPTV 120 canales', precio_sugerido: '45.00' },
            { codigo: 'CABLE', nombre: 'Cable TV básico', precio_sugerido: '95.00' },
        ]) {
            const ya = (await db
                .from('core.adicionales')
                .where({ empresa_id: empresaId, codigo: a.codigo })
                .select('id')
                .first()) as {
                id: number
            } | null
            const id = ya
                ? Number(ya.id)
                : Number(
                      await idDe(
                          new CrearAdicional().execute(
                              {
                                  empresa_id: empresaId,
                                  ...a,
                                  descripcion: `${a.nombre} para clientes de fibra`,
                              },
                              ctxSistema(empresaId),
                          ),
                      ),
                  )
            if (!ya) e.contar('adicionales')
            e.adicionales.set(`${clave}:${a.codigo}`, id)
        }
    }
    log(`planes: ${e.planes.size} planes (con combos y cable), adicionales IPTV y cable`)
}

/** Productos de inventario por empresa. */
const PRODUCTOS = [
    {
        sku: 'ONU-HG8145',
        nombre: 'ONU GPON Huawei HG8145V5',
        tipo: 'equipo' as const,
        seguimiento: 'serie' as const,
        costo: '210.00',
    },
    {
        sku: 'CPE-LHG5',
        nombre: 'Antena CPE MikroTik LHG 5 ac',
        tipo: 'equipo' as const,
        seguimiento: 'serie' as const,
        costo: '480.00',
    },
    {
        sku: 'DROP-1H',
        nombre: 'Cable drop de fibra 1 hilo',
        tipo: 'material' as const,
        seguimiento: 'cantidad' as const,
        unidad: 'metro',
        costo: '1.85',
    },
    {
        sku: 'CON-SCAPC',
        nombre: 'Conector rápido SC/APC',
        tipo: 'material' as const,
        seguimiento: 'cantidad' as const,
        unidad: 'unidad',
        costo: '6.50',
    },
    {
        sku: 'UTP-C6',
        nombre: 'Cable UTP categoría 6 exterior',
        tipo: 'material' as const,
        seguimiento: 'cantidad' as const,
        unidad: 'metro',
        costo: '3.20',
    },
]

/**
 * Bodega central, productos y una compra de equipos al crédito (con series) para que haya
 * existencias y comodatos. Unidades: las que necesita la demo más un 30 % de reserva.
 */
export async function faseInventario(e: EstadoDemo, log: Progreso) {
    for (const [clave, empresaId] of e.empresas) {
        const ctx = ctxSistema(empresaId)
        const nombreBodega = `${clave === 'principal' ? 'Bodega Central Mixco' : 'Bodega Cobán'}${e.mundo.sufijo}`
        const bodega = (await db
            .from('inventario.bodegas')
            .where({ empresa_id: empresaId, nombre: nombreBodega })
            .select('id')
            .first()) as {
            id: number
        } | null
        const bodegaId = bodega
            ? Number(bodega.id)
            : Number(
                  await idDe(
                      new CrearBodega().execute(
                          { empresa_id: empresaId, nombre: nombreBodega, tipo: 'bodega' },
                          ctx,
                      ),
                  ),
              )
        if (!bodega) e.contar('bodegas')
        e.bodegas.set(clave, bodegaId)
        for (const p of PRODUCTOS) {
            const ya = (await db
                .from('inventario.productos')
                .where({ empresa_id: empresaId, sku: p.sku })
                .select('id')
                .first()) as {
                id: number
            } | null
            const id = ya
                ? Number(ya.id)
                : Number(
                      await idDe(
                          new CrearProducto().execute(
                              {
                                  empresa_id: empresaId,
                                  sku: p.sku,
                                  nombre: p.nombre,
                                  tipo: p.tipo,
                                  seguimiento: p.seguimiento,
                                  ...('unidad' in p ? { unidad: p.unidad } : {}),
                              },
                              ctx,
                          ),
                      ),
                  )
            if (!ya) e.contar('productos')
            e.productos.set(`${clave}:${p.sku}`, id)
        }

        // ¿ya se compró? (reanudación) — si no, una compra con todas las unidades
        const numero = `DEMO-${clave === 'principal' ? 1 : 2}-0001`
        const compra = await db.from('ledger.compras').where({ empresa_id: empresaId, numero }).first()
        if (!compra) {
            const servicios = e.mundo.clientes.filter((c) => c.empresa === clave).flatMap((c) => c.servicios)
            const fibra = servicios.filter(
                (s) =>
                    s.comodato &&
                    e.mundo.routers.find((r) => r.clave === s.router)!.tecnologia !== 'inalambrico',
            ).length
            const inal = servicios.filter((s) => s.comodato).length - fibra
            const onus = Math.ceil(fibra * 1.3) + 5
            const cpes = Math.ceil(inal * 1.3) + 5
            const proveedorNit = nitDemo(clave === 'principal' ? 930_000_001 : 930_000_002)
            const prov =
                ((await db
                    .from('ledger.proveedores')
                    .where({ empresa_id: empresaId, nit: proveedorNit })
                    .select('id')
                    .first()) as {
                    id: number
                } | null) ??
                (await new CrearProveedor().execute(
                    {
                        empresa_id: empresaId,
                        nit: proveedorNit,
                        nombre: 'Distribuidora de Telecomunicaciones Centroamericana, S.A.',
                        dias_credito: 30,
                    },
                    ctx,
                ))
            const serie = (pref: string, n: number) =>
                Array.from({ length: n }, (_, k) => ({
                    serie: `${pref}${clave === 'principal' ? 'A' : 'B'}${String(k + 1).padStart(6, '0')}`,
                }))
            const costo = (sku: string) => PRODUCTOS.find((x) => x.sku === sku)!.costo
            const total = (sku: string, n: number) => (Number(costo(sku)) * n).toFixed(2)
            await new RegistrarCompra().execute(
                {
                    empresa_id: empresaId,
                    proveedor_id: Number(prov.id),
                    tipo_documento: 'FACT',
                    serie: 'A',
                    numero,
                    fecha_documento: e.mundo.preparacion,
                    condicion: 'credito',
                    descripcion: 'Compra de equipos y materiales para instalaciones',
                    lineas: [
                        {
                            descripcion: 'ONU GPON',
                            tipo: 'bien',
                            total: total('ONU-HG8145', onus),
                            cantidad: onus,
                            producto_id: e.productos.get(`${clave}:ONU-HG8145`)!,
                            bodega_id: bodegaId,
                            unidades: serie('48575443', onus),
                        },
                        {
                            descripcion: 'Antena CPE',
                            tipo: 'bien',
                            total: total('CPE-LHG5', cpes),
                            cantidad: cpes,
                            producto_id: e.productos.get(`${clave}:CPE-LHG5`)!,
                            bodega_id: bodegaId,
                            unidades: serie('HG70A', cpes),
                        },
                        {
                            descripcion: 'Cable drop',
                            tipo: 'bien',
                            total: total('DROP-1H', 20_000),
                            cantidad: 20_000,
                            producto_id: e.productos.get(`${clave}:DROP-1H`)!,
                            bodega_id: bodegaId,
                        },
                        {
                            descripcion: 'Conectores SC/APC',
                            tipo: 'bien',
                            total: total('CON-SCAPC', 2_000),
                            cantidad: 2_000,
                            producto_id: e.productos.get(`${clave}:CON-SCAPC`)!,
                            bodega_id: bodegaId,
                        },
                        {
                            descripcion: 'Cable UTP',
                            tipo: 'bien',
                            total: total('UTP-C6', 3_000),
                            cantidad: 3_000,
                            producto_id: e.productos.get(`${clave}:UTP-C6`)!,
                            bodega_id: bodegaId,
                        },
                    ],
                },
                ctx,
            )
            e.contar('compras')
        }
        for (const sku of ['ONU-HG8145', 'CPE-LHG5']) {
            const productoId = e.productos.get(`${clave}:${sku}`)!
            const libres = (await db
                .from('inventario.unidades')
                .where({ producto_id: productoId, estado: 'disponible' })
                .orderBy('id', 'asc')
                .select('id')) as Array<{ id: number }>
            e.unidadesLibres.set(
                productoId,
                libres.map((u) => Number(u.id)),
            )
        }
    }
    log(
        `inventario: ${e.bodegas.size} bodegas, ${e.productos.size} productos, ${[...e.unidadesLibres.values()].flat().length} equipos disponibles`,
    )
}
