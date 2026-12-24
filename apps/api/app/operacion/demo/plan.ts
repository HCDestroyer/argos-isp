import { DateTime } from 'luxon'
import { Azar } from '#operacion/demo/azar'
import {
    APELLIDOS,
    FORMAS_SOCIEDAD,
    GIROS_EMPRESA,
    LOCALIDADES,
    LOCALIDADES_SEGUNDA,
    NOMBRES_HOMBRE,
    NOMBRES_MUJER,
    calleGt,
    type Localidad,
} from '#operacion/demo/datos_gt'
import { TRAMO_CONTACTOS, correoDemo, cuiDemo, nitDemo, telefonoDemo } from '#operacion/demo/ficticios'

/**
 * El "mundo" de `demo:operacion`, generado solo a partir de la semilla y el tamaño: empresas,
 * red, planes, clientes con sus servicios y su forma de pagar. No toca la base: el cargador
 * (`operacion.ts`) lo recorre y crea todo por las acciones. Como es determinista, una corrida
 * reanudada vuelve a generar exactamente lo mismo.
 */

export type Tecnologia = 'fibra' | 'inalambrico' | 'corporativo'

export interface RouterDemo {
    clave: string
    nombre: string
    empresa: 'principal' | 'segunda'
    zona: string
    tecnologia: Tecnologia
    tipo_conexion: 'pppoe' | 'ip_estatica' | 'dhcp_fija'
    /** tercer octeto de 10.255.x.1 (gestión) */
    n: number
    /** IP de gestión del router (host y NAS) */
    host: string
    /** red de clientes */
    cidr: string
    gateway: string
    publica: boolean
    /** con IPv6 (bloque /40 y pools de enlace y delegación) */
    ipv6: boolean
    /** puertos PON de su OLT (0 = sin OLT) */
    puertos_pon: number
}

export interface PlanDemo {
    clave: string
    nombre: string
    precio: string
    bajada_mb: number
    subida_mb: number
    tipo: 'residencial' | 'empresarial' | 'dedicado'
    tecnologias: Tecnologia[]
    dual_stack: 'ambos' | 'v4'
    reuso: number
    /** `internet` (por defecto), `cable` (sin router ni velocidad) o `mixto` (internet + cable) */
    tipo_servicio: 'internet' | 'cable' | 'mixto'
    /** línea de cable de un combo (`mixto`) */
    precio_cable: string | null
}

export const ROUTERS_PRINCIPAL: readonly Omit<RouterDemo, 'empresa'>[] = [
    r('z18-ftth', 'CCR2116 Zona 18 · FTTH', 'Zona 18', 'fibra', 'pppoe', 1, 4),
    r('mixco-ftth', 'CCR2116 Mixco · FTTH', 'Mixco', 'fibra', 'pppoe', 2, 8),
    r('mixco-corp', 'CCR2004 Corporativo Mixco', 'Mixco', 'corporativo', 'ip_estatica', 3, 0),
    r('vnueva-ftth', 'CCR2116 Villa Nueva · FTTH', 'Villa Nueva', 'fibra', 'pppoe', 4, 8),
    r('vnueva-wisp', 'RB5009 Villa Nueva · Inalámbrico', 'Villa Nueva', 'inalambrico', 'dhcp_fija', 5, 0),
    r('petapa-wisp', 'RB5009 Petapa · Inalámbrico', 'San Miguel Petapa', 'inalambrico', 'pppoe', 6, 0),
    r('amatitlan-ftth', 'CCR2004 Amatitlán · FTTH', 'Amatitlán', 'fibra', 'pppoe', 7, 4),
    r('chimal-wisp', 'CCR1036 Chimaltenango · Inalámbrico', 'Chimaltenango', 'inalambrico', 'pppoe', 8, 0),
    r('chimal-rural', 'RB4011 Chimaltenango Rural', 'Chimaltenango', 'inalambrico', 'dhcp_fija', 9, 0),
    r('antigua-ftth', 'CCR2116 Antigua · FTTH', 'Antigua Guatemala', 'fibra', 'pppoe', 10, 8),
    r('escuintla-wisp', 'CCR1036 Escuintla · Inalámbrico', 'Escuintla', 'inalambrico', 'pppoe', 11, 0),
    r('escuintla-ftth', 'CCR2004 Escuintla · FTTH', 'Escuintla', 'fibra', 'pppoe', 12, 4),
]

export const ROUTERS_SEGUNDA: readonly Omit<RouterDemo, 'empresa'>[] = [
    r('coban-wisp', 'RB5009 Cobán · Inalámbrico', 'Cobán', 'inalambrico', 'pppoe', 21, 0),
    r('carcha-ftth', 'CCR2004 Carchá · FTTH', 'San Pedro Carchá', 'fibra', 'pppoe', 22, 4),
]

function r(
    clave: string,
    nombre: string,
    zona: string,
    tecnologia: Tecnologia,
    tipo: RouterDemo['tipo_conexion'],
    n: number,
    puertos: number,
): Omit<RouterDemo, 'empresa'> {
    const corporativo = tecnologia === 'corporativo'
    return {
        clave,
        nombre,
        zona,
        tecnologia,
        tipo_conexion: tipo,
        n,
        // CGNAT para PPPoE (/22 = 1022 clientes), redes privadas para DHCP fija y la corporativa
        cidr: corporativo
            ? `172.16.${n}.0/24`
            : tipo === 'dhcp_fija'
              ? `10.${100 + n}.0.0/22`
              : `100.${64 + Math.floor(n / 16)}.${(n % 16) * 16}.0/22`,
        gateway: corporativo
            ? `172.16.${n}.1`
            : tipo === 'dhcp_fija'
              ? `10.${100 + n}.0.1`
              : `100.${64 + Math.floor(n / 16)}.${(n % 16) * 16}.1`,
        publica: false,
        ipv6: tecnologia === 'fibra',
        puertos_pon: puertos,
        host: `10.255.${n}.1`,
    }
}

export const PLANES: readonly PlanDemo[] = [
    p('fibra-30', 'Fibra Hogar 30 Mb', '199.00', 30, 15, 'residencial', ['fibra'], 'ambos', 8),
    p('fibra-60', 'Fibra Hogar 60 Mb', '259.00', 60, 30, 'residencial', ['fibra'], 'ambos', 8),
    p('fibra-100', 'Fibra Hogar 100 Mb', '329.00', 100, 50, 'residencial', ['fibra'], 'ambos', 8),
    p('fibra-200', 'Fibra Hogar 200 Mb', '449.00', 200, 100, 'residencial', ['fibra'], 'ambos', 8),
    p('inal-8', 'Inalámbrico 8 Mb', '150.00', 8, 4, 'residencial', ['inalambrico'], 'v4', 8),
    p('inal-15', 'Inalámbrico 15 Mb', '199.00', 15, 6, 'residencial', ['inalambrico'], 'v4', 8),
    p('inal-25', 'Inalámbrico 25 Mb', '249.00', 25, 10, 'residencial', ['inalambrico'], 'v4', 8),
    p(
        'pyme-100',
        'Pyme Fibra 100 Mb',
        '650.00',
        100,
        100,
        'empresarial',
        ['fibra', 'corporativo'],
        'ambos',
        4,
    ),
    p(
        'pyme-300',
        'Pyme Fibra 300 Mb',
        '1200.00',
        300,
        300,
        'empresarial',
        ['fibra', 'corporativo'],
        'ambos',
        4,
    ),
    p(
        'empresa-inal-30',
        'Empresa Inalámbrico 30 Mb',
        '550.00',
        30,
        15,
        'empresarial',
        ['inalambrico'],
        'v4',
        4,
    ),
    p('dedicado-50', 'Dedicado 50 Mb 1:1', '2500.00', 50, 50, 'dedicado', ['corporativo'], 'v4', 1),
    // televisión por fibra (CATV con la ONU): combos internet + cable y cable solo. Sin IPTV como
    // plan: un plan con IPTV exige estar sincronizado con Nodo y la demo nunca le habla a Nodo (el
    // IPTV va como adicional, sin credenciales en Nodo)
    {
        ...p(
            'combo-60-tv',
            'Combo Fibra 60 Mb + Cable TV',
            '329.00',
            60,
            30,
            'residencial',
            ['fibra'],
            'ambos',
            8,
        ),
        tipo_servicio: 'mixto',
        precio_cable: '80.00',
    },
    {
        ...p(
            'combo-100-tv',
            'Combo Fibra 100 Mb + Cable TV',
            '399.00',
            100,
            50,
            'residencial',
            ['fibra'],
            'ambos',
            8,
        ),
        tipo_servicio: 'mixto',
        precio_cable: '80.00',
    },
    {
        ...p('cable-tv', 'Cable TV Básico', '95.00', 0, 0, 'residencial', ['fibra'], 'v4', 1),
        tipo_servicio: 'cable',
    },
]

/** El plan es solo de cable (sin router, IP ni velocidad). */
export function esPlanCable(clave: string): boolean {
    return PLANES.find((x) => x.clave === clave)?.tipo_servicio === 'cable'
}

function p(
    clave: string,
    nombre: string,
    precio: string,
    bajada: number,
    subida: number,
    tipo: PlanDemo['tipo'],
    tecnologias: Tecnologia[],
    dual: PlanDemo['dual_stack'],
    reuso: number,
): PlanDemo {
    return {
        clave,
        nombre,
        precio,
        bajada_mb: bajada,
        subida_mb: subida,
        tipo,
        tecnologias,
        dual_stack: dual,
        reuso,
        tipo_servicio: 'internet',
        precio_cable: null,
    }
}

/** Plantillas de facturación de cada empresa. */
export const PLANTILLAS = [
    {
        clave: 'res-1',
        nombre: 'Residencial · día 1',
        datos: {
            ciclo: 'dia_fijo' as const,
            dia: 1,
            prorrateo: true,
            dias_gracia: 5,
            facturas_para_limitar: 1,
            facturas_para_cortar: 2,
            mora_tipo: 'fija' as const,
            mora_valor: '25.00',
            hora_corte: '08:00',
            certificar_al: 'pagar' as const,
        },
    },
    {
        clave: 'res-15',
        nombre: 'Residencial · día 15',
        datos: {
            ciclo: 'dia_fijo' as const,
            dia: 15,
            prorrateo: true,
            dias_gracia: 5,
            facturas_para_limitar: 1,
            facturas_para_cortar: 2,
            mora_tipo: 'fija' as const,
            mora_valor: '25.00',
            hora_corte: '08:00',
            certificar_al: 'pagar' as const,
        },
    },
    {
        clave: 'emp-1',
        nombre: 'Empresas · día 1',
        datos: {
            ciclo: 'dia_fijo' as const,
            dia: 1,
            prorrateo: true,
            dias_gracia: 15,
            facturas_para_limitar: 2,
            facturas_para_cortar: 3,
            mora_tipo: 'ninguna' as const,
            hora_corte: '09:00',
            certificar_al: 'pagar' as const,
        },
    },
] as const

export type ClavePlantilla = (typeof PLANTILLAS)[number]['clave']

/**
 * Cómo paga el cliente:
 * - `puntual`: del día 0 al 4 del periodo, todo lo que debe.
 * - `tardio`: del día 6 al 22 (después del vencimiento: limitado un rato, mora y reconexión).
 * - `abonos`: dos abonos por periodo.
 * - `adelantado`: paga tres meses de una vez (saldo a favor).
 * - `cronico`: paga un mes sí y otro no; cuando lo cortan, a veces promete pagar.
 * - `desertor`: paga bien y deja de pagar en los últimos dos o tres periodos (termina limitado o
 *   suspendido; la mitad promete pagar en los últimos días).
 */
export type PerfilPago = 'puntual' | 'tardio' | 'abonos' | 'adelantado' | 'cronico' | 'desertor'

export type MetodoDemo = 'caja' | 'transferencia' | 'deposito' | 'pasarela'

export interface ServicioDemo {
    /** id externo estable (`demo` · `s-<cliente>-<n>`) */
    externo: string
    router: string
    plan: string
    plantilla: ClavePlantilla
    /** día de instalación (YYYY-MM-DD) */
    instalacion: string
    /** nace `pendiente_instalacion` (vendido, sin instalar) */
    pendiente: boolean
    /** día en que se retira (o null) */
    retiro: string | null
    adicional: 'IPTV' | 'CABLE' | null
    comodato: boolean
    /** mejora temporal de velocidad (plan temporal) a mitad de la historia */
    plan_temporal: boolean
    direccion: string
    coordenadas: string
    mac: string
}

export interface ClienteDemo {
    externo: string
    empresa: 'principal' | 'segunda'
    tipo: 'persona' | 'empresa'
    nombre: string
    nit_cui: string
    email: string
    telefono: string
    zona: string
    direccion: string
    coordenadas: string
    canal: 'correo' | 'whatsapp' | 'telegram'
    perfil: PerfilPago
    metodo: MetodoDemo
    /** el cliente entra en la historia (día del alta de su primer servicio) */
    alta: string
    /** ya era cliente antes de la ventana: factura desde el primer periodo de la historia */
    antiguo: boolean
    servicios: ServicioDemo[]
    contacto: { nombre: string; relacion: 'familiar' | 'inquilino' | 'empleado'; telefono: string } | null
    /** desfase en días para escalonar los pagos de cada periodo */
    semilla_pago: number
}

export interface MundoDemo {
    hoy: string
    /** primer día de la historia (inicio del primer periodo facturado) */
    inicio: string
    /** día de la carga inicial (catálogos y clientes antiguos) */
    preparacion: string
    meses: number
    routers: RouterDemo[]
    clientes: ClienteDemo[]
    /** se agrega a los nombres de catálogo (zonas, routers, planes, plantillas…); '' por defecto */
    sufijo: string
    /** `core.ids_externos.sistema` de lo que crea la demo */
    sistema: string
    /** empresa demo dentro de una instalación real (`AislamientoDemo.empresaDemo`) */
    empresaDemo: boolean
    /** /32 de IPv6 de los bloques de los routers (`2001:db8` por defecto) */
    v6: string
}

/**
 * Corrida aislada (pruebas, o una demo sobre una base que ya tiene datos): nombres de catálogo con
 * sufijo, ids externos propios y redes en rangos libres que elige quien llama (`operacion.ts` los
 * busca en la base), para no chocar con lo que ya existe.
 */
export interface AislamientoDemo {
    /** minúsculas y dígitos */
    etiqueta: string
    /** segundo octeto de 10.X.0.0/16, libre */
    octeto: number
    /** /32 de IPv6 libre, p. ej. `2001:dc3` */
    v6: string
    /** lo que se ve en los nombres (`· Demo`); sin él, la etiqueta */
    nombre?: string
    /**
     * Empresa demo dentro de una instalación real (`--empresa-demo`, `empresa_demo.ts`): empresas con
     * `es_demo`, planes sin `global`, usuarios acotados a la demo y secretos al azar
     */
    empresaDemo?: boolean
}

export interface OpcionesMundo {
    semilla: number
    clientes: number
    empresas: 1 | 2
    meses: number
    hoy: string
    aislar?: AislamientoDemo | null
}

/** Genera el mundo completo. */
export function generarMundo(op: OpcionesMundo): MundoDemo {
    const azar = new Azar(op.semilla)
    const hoyDt = DateTime.fromISO(op.hoy, { zone: 'utc' })
    const inicioDt = hoyDt.startOf('month').minus({ months: op.meses - 1 })
    const inicio = inicioDt.toISODate()!
    const preparacion = inicioDt.minus({ days: 3 }).toISODate()!
    const diasVentana = Math.round(hoyDt.diff(inicioDt, 'days').days)

    const aislar = op.aislar ?? null
    const routers: RouterDemo[] = [
        ...ROUTERS_PRINCIPAL.map((x) => ({ ...x, empresa: 'principal' as const })),
        ...(op.empresas === 2 ? ROUTERS_SEGUNDA.map((x) => ({ ...x, empresa: 'segunda' as const })) : []),
    ].map((x, k) =>
        aislar
            ? {
                  ...x,
                  nombre: `${x.nombre} · ${aislar.nombre ?? aislar.etiqueta}`,
                  // un /22 por router dentro de 10.X.0.0/16 y la gestión en el último /24 de su bloque
                  cidr: `10.${aislar.octeto}.${k * 16}.0/22`,
                  gateway: `10.${aislar.octeto}.${k * 16}.1`,
                  host: `10.${aislar.octeto}.${k * 16 + 15}.254`,
              }
            : x,
    )
    const nSegunda = op.empresas === 2 ? Math.max(3, Math.round(op.clientes * 0.08)) : 0
    const clientes: ClienteDemo[] = []
    const az = azar.derivar('clientes')
    const usados = new Set<string>()
    for (let i = 0; i < op.clientes; i++) {
        const segunda = i >= op.clientes - nSegunda
        const localidades = segunda ? LOCALIDADES_SEGUNDA : LOCALIDADES
        // más clientes en las zonas grandes
        const loc = az.ponderado(localidades.map((l, k) => [l, k < 3 ? 3 : 2] as const))
        clientes.push(
            cliente(
                az,
                i,
                segunda ? 'segunda' : 'principal',
                loc,
                routers,
                inicio,
                hoyDt,
                diasVentana,
                usados,
            ),
        )
    }
    return {
        hoy: op.hoy,
        inicio,
        preparacion,
        meses: op.meses,
        routers,
        clientes,
        sufijo: aislar ? ` · ${aislar.nombre ?? aislar.etiqueta}` : '',
        sistema: aislar ? `demo_${aislar.etiqueta}` : 'demo',
        empresaDemo: aislar?.empresaDemo === true,
        v6: aislar ? aislar.v6 : '2001:db8',
    }
}

function cliente(
    az: Azar,
    i: number,
    empresa: 'principal' | 'segunda',
    loc: Localidad,
    routers: RouterDemo[],
    inicio: string,
    hoy: DateTime,
    diasVentana: number,
    usados: Set<string>,
): ClienteDemo {
    const esEmpresa = az.probable(0.1)
    let nombre: string
    let nitCui: string
    if (esEmpresa) {
        const [giro, nombres] = az.elegir(GIROS_EMPRESA)
        const base = `${giro} ${az.elegir(nombres)}`
        nombre = usados.has(base) ? `${base} ${loc.municipio}` : base
        if (usados.has(nombre)) nombre = `${base} ${az.elegir(APELLIDOS)}`
        usados.add(nombre)
        if (az.probable(0.6)) nombre = `${nombre}, ${az.elegir(FORMAS_SOCIEDAD)}`
        // documentos de demostración (`ficticios.ts`): pasan la validación y no son de nadie
        nitCui = nitDemo(i * 2 + 1)
    } else {
        const mujer = az.probable(0.5)
        const pila = az.elegir(mujer ? NOMBRES_MUJER : NOMBRES_HOMBRE)
        nombre = `${pila} ${az.elegir(APELLIDOS)} ${az.elegir(APELLIDOS)}`
        const doc = az.ponderado([
            ['cf', 55],
            ['cui', 30],
            ['nit', 15],
        ] as const)
        nitCui =
            doc === 'cf'
                ? 'CF'
                : doc === 'cui'
                  ? cuiDemo(10_000_000 + i * 37 + az.entero(0, 36), loc)
                  : nitDemo(i * 2)
    }
    const usuario = nombre
        .toLowerCase()
        .normalize('NFD')
        .replace(/[^a-z ]/g, '')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .join('.')
    // correo y teléfono de demostración (`ficticios.ts`): nunca de una persona real
    const email = correoDemo(`${usuario}.${i + 1}`)
    const telefono = telefonoDemo(i)
    const colonia = az.elegir(loc.colonias)
    const direccion = `${calleGt(az.entero(0, 99), az.entero(0, 99), az.entero(0, 99))}, ${colonia}, ${loc.municipio}, ${loc.departamento}`
    const coordenadas = az.cerca(loc.lat, loc.lon, 3)

    // alta: 82 % ya eran clientes; 15 % entran durante la historia; 3 % recién vendidos (pendientes)
    const momento = az.ponderado([
        ['antiguo', 82],
        ['nuevo', 15],
        ['pendiente', 3],
    ] as const)
    const alta =
        momento === 'antiguo'
            ? DateTime.fromISO(inicio)
                  .minus({ days: az.entero(30, 1500) })
                  .toISODate()!
            : momento === 'nuevo'
              ? DateTime.fromISO(inicio)
                    .plus({ days: az.entero(3, Math.max(4, diasVentana - 12)) })
                    .toISODate()!
              : hoy.minus({ days: az.entero(0, 9) }).toISODate()!

    const perfil: PerfilPago = esEmpresa
        ? az.ponderado([
              ['puntual', 60],
              ['tardio', 30],
              ['abonos', 5],
              ['desertor', 5],
          ] as const)
        : az.ponderado([
              ['puntual', 55],
              ['tardio', 20],
              ['abonos', 6],
              ['adelantado', 4],
              ['cronico', 5],
              ['desertor', 5],
          ] as const)
    const metodo: MetodoDemo = az.ponderado([
        ['caja', esEmpresa ? 10 : 45],
        ['transferencia', esEmpresa ? 60 : 20],
        ['deposito', 10],
        ['pasarela', esEmpresa ? 20 : 25],
    ] as const)

    const cantidad = az.ponderado([
        [1, 90],
        [2, 8],
        [3, 2],
    ] as const)
    const delaZona = routers.filter((x) => x.zona === loc.zona && x.empresa === empresa)
    const servicios: ServicioDemo[] = []
    for (let k = 0; k < cantidad; k++) {
        const router =
            esEmpresa && empresa === 'principal' && az.probable(0.4)
                ? routers.find((x) => x.clave === 'mixco-corp')!
                : az.elegir(delaZona.filter((x) => x.tecnologia !== 'corporativo'))
        const opciones = PLANES.filter(
            (x) =>
                x.tipo_servicio !== 'cable' &&
                x.tecnologias.includes(router.tecnologia) &&
                (esEmpresa ? x.tipo !== 'residencial' : x.tipo === 'residencial'),
        )
        // en fibra residencial: el segundo servicio es a veces solo cable (TV en otra casa o local)
        const soloCable =
            router.tecnologia === 'fibra' && !esEmpresa && (k > 0 ? az.probable(0.35) : az.probable(0.015))
        const plan = soloCable
            ? PLANES.find((x) => x.clave === 'cable-tv')!
            : router.tecnologia === 'corporativo'
              ? az.ponderado(opciones.map((x) => [x, x.tipo === 'dedicado' ? 1 : 3] as const))
              : az.ponderado(opciones.map((x, n) => [x, opciones.length - n] as const))
        const extra =
            k === 0
                ? alta
                : DateTime.fromISO(alta)
                      .plus({ days: az.entero(0, 60) })
                      .toISODate()!
        const instalacion = extra > hoy.toISODate()! ? alta : extra
        const pendiente = momento === 'pendiente'
        // 3 % de los servicios (no los pendientes) se retiran durante la historia
        const retiro =
            !pendiente && az.probable(0.035)
                ? (() => {
                      const desde = DateTime.fromISO(instalacion > inicio ? instalacion : inicio).plus({
                          days: 20,
                      })
                      const dias = Math.round(hoy.minus({ days: 5 }).diff(desde, 'days').days)
                      return dias > 0 ? desde.plus({ days: az.entero(0, dias) }).toISODate()! : null
                  })()
                : null
        servicios.push({
            externo: `s-${i + 1}-${k + 1}`,
            router: router.clave,
            plan: plan.clave,
            plantilla: esEmpresa ? 'emp-1' : az.probable(0.25) ? 'res-15' : 'res-1',
            instalacion,
            pendiente,
            retiro,
            adicional:
                router.tecnologia === 'fibra' && !esEmpresa && plan.tipo_servicio === 'internet'
                    ? az.ponderado([
                          [null, 86],
                          ['IPTV', 9],
                          ['CABLE', 5],
                      ] as const)
                    : null,
            comodato: !pendiente && (momento === 'nuevo' || az.probable(0.12)),
            plan_temporal:
                !pendiente &&
                plan.tipo_servicio === 'internet' &&
                router.tecnologia === 'fibra' &&
                az.probable(0.02) &&
                plan.clave !== 'fibra-200',
            direccion:
                k === 0
                    ? direccion
                    : `${calleGt(az.entero(0, 99), az.entero(0, 99), az.entero(0, 99))}, ${az.elegir(loc.colonias)}, ${loc.municipio}`,
            coordenadas: k === 0 ? coordenadas : az.cerca(loc.lat, loc.lon, 3),
            mac: mac(i, k),
        })
    }
    // todos los servicios de un cliente con la misma plantilla (un solo pago por periodo)
    for (const s of servicios) s.plantilla = servicios[0]!.plantilla

    const contacto = az.probable(0.15)
        ? {
              nombre: `${az.elegir(az.probable(0.5) ? NOMBRES_MUJER : NOMBRES_HOMBRE)} ${az.elegir(APELLIDOS)}`,
              relacion: esEmpresa ? ('empleado' as const) : az.elegir(['familiar', 'inquilino'] as const),
              telefono: telefonoDemo(TRAMO_CONTACTOS + i),
          }
        : null

    return {
        externo: `c-${i + 1}`,
        empresa,
        tipo: esEmpresa ? 'empresa' : 'persona',
        nombre,
        nit_cui: nitCui,
        email,
        telefono,
        zona: loc.zona,
        direccion,
        coordenadas,
        canal: az.ponderado([
            ['correo', 70],
            ['whatsapp', 25],
            ['telegram', 5],
        ] as const),
        perfil,
        metodo,
        alta,
        antiguo: momento === 'antiguo',
        servicios,
        contacto,
        semilla_pago: az.entero(0, 1_000_000),
    }
}

function mac(i: number, k: number): string {
    const n = i * 4 + k + 1
    const b = [0x02, 0xa6, 0xde, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
    return b.map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':')
}
