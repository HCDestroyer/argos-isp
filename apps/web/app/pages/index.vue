<script setup lang="ts">
import type { Problem, Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/*
| Inicio (tableros `Dashboard1216Final` y `Dashboard1216FinalMovil`, aprobados por el PM el 16 dic
| 2026). De arriba abajo: franja compacta con el saludo; Cobro, Cartera, Clientes y servicios y Red
| en tarjetas separadas del mismo alto; «Para hoy» y «Últimos pagos»; las dos gráficas de 12 meses;
| al fondo «Salud del sistema» y «Salud de los routers». Cada tarjeta con su permiso; admin y dueño
| ven los contadores arriba, los demás «Para hoy» primero; en el teléfono «Para hoy» va siempre
| primero. Mismo alto en cada fila, en todos los estados: cada fila es una rejilla (las celdas se
| estiran) y cada tarjeta llena su celda con el pie empujado abajo.
|
| Lo que la API todavía no da (◆ del diseño, `.claude/integration/a4.md`) queda oculto o en «—».
*/

// El cajero entra directo a su caja (`rutaInicio`); el resto ve Inicio.
definePageMeta({
    middleware: [() => {
        const destino = rutaInicio(useUsuarioActual().value)
        if (destino !== '/') {
            return navigateTo(destino, { replace: true })
        }
    }],
})

type FilaAltasBajas = Schema<'ReporteAltasBajas'>['filas'][number]

const { usuario } = useAuth()
const { puede, enlace } = usePermisos()
const { eleccion, empresas, nombre: nombreEmpresa } = useEmpresaActiva()

const ahora = new Date()
const saludo = computed(() => saludoInicio(usuario.value?.nombre, ahora))
const fecha = fechaInicio(ahora)
const fechaCorta = fechaInicio(ahora, true)
const empresa = computed(() => {
    if (eleccion.value === 'todas') {
        return 'Todas las empresas'
    }
    if (typeof eleccion.value === 'number') {
        return nombreEmpresa(eleccion.value)
    }
    return empresas.value.length === 1 ? (empresas.value[0]?.nombre_comercial ?? null) : null
})

/** Decisión 2 del PM: admin y dueño con los contadores arriba; los demás con «Para hoy» primero. */
const ROLES_PANEL_FINANCIERO = ['admin', 'dueno']
const panelFinanciero = computed(() => (usuario.value?.roles ?? []).some(rol => ROLES_PANEL_FINANCIERO.includes(rol)))

const verResumen = computed(() => puede('reportes.ver'))
const verRed = computed(() => puede('routers.ver'))
const verSalud = computed(() => puede('sistema.ver_salud'))
const verPagos = computed(() => puede('pagos.ver'))

/* ---------------------------------------------------------------- Resumen (`reportes.ver`) */
const resumen = shallowRef<ResumenDashboard | null>(null)
const problema = ref<Problem | null>(null)
const cargandoResumen = ref(false)

/** Lo cobrado del 1 al mismo día del mes anterior (tendencia de Cobro); `null` si no se pudo leer. */
const cobroAnterior = shallowRef<{ monto: string, etiqueta: string } | null>(null)
const altasBajas = shallowRef<FilaAltasBajas[] | null>(null)
const cartera60 = shallowRef<Decimal | null>(null)

async function cargarResumen() {
    if (!verResumen.value) {
        return
    }
    cargandoResumen.value = true
    const resultado = await useReportes().resumenDashboard()
    cargandoResumen.value = false
    // Con error no queda nada del resumen anterior: nunca cifras viejas o en cero junto al aviso.
    resumen.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
    if (resultado.ok) {
        void cargarExtras(resultado.data)
    }
}

/** Lecturas de apoyo (otros reportes): si una falla, solo su dato queda oculto o en «—». */
async function cargarExtras(datos: ResumenDashboard) {
    const reportes = useReportes()
    const tramo = tramoMesAnterior(datos.hoy.fecha)
    const [cobranza, altas, cartera] = await Promise.all([
        reportes.reporte('cobranza-diaria', { desde: tramo.desde, hasta: tramo.hasta }),
        reportes.reporte('altas-bajas'),
        reportes.reporte('cartera-vencida'),
    ])
    cobroAnterior.value = cobranza.ok && cobranza.data.totales.monto !== null ? { monto: cobranza.data.totales.monto, etiqueta: tramo.etiqueta } : null
    altasBajas.value = altas.ok ? altas.data.filas : null
    cartera60.value = cartera.ok ? vencidoMas60(cartera.data.totales) : null
}

const vacio = computed(() => (resumen.value ? resumenVacio(resumen.value) : false))
const series = computed(() => (resumen.value ? seriesDashboard(resumen.value) : null))
const conSerie = computed(() => (resumen.value ? haySerie(resumen.value) : false))
const actualizado = computed(() => (resumen.value ? actualizacionDashboard(resumen.value) : null))
const mesAB = computed(() => (resumen.value && altasBajas.value ? altasBajasDelMes(altasBajas.value, resumen.value.mes.periodo) : null))
/** Servicios y clientes por estado: del resumen o, sin `reportes.ver`, de `GET /servicios/por-estado`. */
const porEstado = shallowRef<ServiciosPorEstado | null>(null)
const problemaPorEstado = ref<Problem | null>(null)
const cargandoPorEstado = ref(false)
const conteoSinResumen = computed(() => !verResumen.value && puede('servicios.ver'))

async function cargarPorEstado() {
    if (!conteoSinResumen.value) {
        return
    }
    cargandoPorEstado.value = true
    problemaPorEstado.value = null
    const resultado = await useServicios().porEstado()
    cargandoPorEstado.value = false
    porEstado.value = resultado.ok ? resultado.data : null
    problemaPorEstado.value = resultado.ok ? null : resultado.problema
}

const conteo = computed(() => resumen.value ?? porEstado.value)
const partes = computed(() => (conteo.value ? partesServicios(conteo.value.servicios) : null))

/** Teléfono: una sola gráfica corta con el cambio Montos/Conteos (tablero GraficasMovil). */
const OPCIONES_MOVIL = [
    { valor: 'montos', etiqueta: 'Montos' },
    { valor: 'conteos', etiqueta: 'Conteos' },
] as const
const graficaMovil = ref<'montos' | 'conteos'>('montos')

/** En el teléfono la cápsula lleva solo la variación («+6.4 %», tablero `Dashboard1216FinalMovil`). */
function tendenciaDe(variacion: Variacion, texto: string, subirEsBueno: boolean): TendenciaContador {
    const bueno = variacion.direccion === 'igual' ? null : (variacion.direccion === 'sube') === subirEsBueno
    return {
        texto,
        textoMovil: variacion.texto,
        color: bueno === null ? 'neutral' : bueno ? 'success' : 'error',
        icono: variacion.direccion === 'baja' ? 'i-lucide-trending-down' : variacion.direccion === 'sube' ? 'i-lucide-trending-up' : 'i-lucide-minus',
    }
}

const cobro = computed(() => {
    const r = resumen.value
    if (!r) {
        return null
    }
    const pct = porcentajeCobranza(r.mes.cobranza_pct)
    const mes = nombreMesPeriodo(r.mes.periodo)
    const facturado = new Decimal(r.mes.facturado)
    const variacion = cobroAnterior.value ? variacionMonto(r.mes.cobrado, cobroAnterior.value.monto) : null
    const ultimo = r.series.at(-1)
    return {
        valor: formatearQuetzales(r.mes.cobrado),
        unidad: mes,
        unidadMovil: `${mesCorto(r.mes.periodo)}.`,
        barra: pct.barra,
        pct: pct.texto,
        tendencias: variacion && cobroAnterior.value ? [tendenciaDe(variacion, `${variacion.texto} vs. ${cobroAnterior.value.etiqueta}`, true)] : [],
        detalle: facturado.gt(0)
            ? `Cobrado el ${pct.texto} de ${formatearQuetzales(r.mes.facturado)} facturado · faltan ${formatearQuetzales(pendienteMes(r.mes))}`
            : `Sin facturación en ${mes}`,
        detalleMovil: facturado.gt(0)
            ? `El ${pct.texto} de lo facturado · hoy ${formatearQuetzales(r.hoy.cobrado)}`
            : `Hoy ${formatearQuetzales(r.hoy.cobrado)}`,
        filas: [
            { etiqueta: 'Hoy', valor: `${formatearQuetzales(r.hoy.cobrado)} · ${cantidad(r.hoy.pagos, 'pago', 'pagos')}`, prueba: 'cobro-hoy' },
            { etiqueta: 'Facturas del mes', valor: ultimo?.periodo === r.mes.periodo ? `${ultimo.facturas.toLocaleString('es-GT')} emitidas` : '—', prueba: 'cobro-facturas' },
        ],
    }
})

const cartera = computed(() => {
    const r = resumen.value
    if (!r) {
        return null
    }
    const c = r.cartera_vencida
    // Tendencia (A1): contra el vencido al cierre del mes anterior; que suba es malo (rojo).
    const variacion = variacionMonto(c.monto, c.mes_anterior)
    const vencidos = r.series.map(m => m.vencido)
    return {
        valor: formatearQuetzales(c.monto),
        tendencias: variacion ? [tendenciaDe(variacion, `${variacion.texto} vs. fin de ${mesCorto(periodoAnterior(r.mes.periodo))}.`, false)] : [],
        serie: vencidos.every((v): v is string => typeof v === 'string') ? vencidos : null,
        detalle: `${cantidad(c.facturas, 'factura', 'facturas')} de ${cantidad(c.clientes, 'cliente', 'clientes')} · por cobrar en total ${formatearQuetzales(c.pendiente_total)}`,
        detalleMovil: `${cantidad(c.facturas, 'factura', 'facturas')} · ${cantidad(r.promesas_activas.cantidad, 'promesa activa', 'promesas activas')}`,
        acento: new Decimal(c.monto).gt(0) ? 'aviso' as const : null,
        filas: [
            { etiqueta: 'Promesas activas', valor: `${r.promesas_activas.cantidad.toLocaleString('es-GT')} · ${formatearQuetzales(r.promesas_activas.monto)}`, prueba: 'cartera-promesas' },
            { etiqueta: 'Más de 60 días', valor: cartera60.value ? formatearQuetzales(cartera60.value) : '—', prueba: 'cartera-60' },
        ],
    }
})

const servicios = computed(() => {
    const r = conteo.value
    if (!r) {
        return null
    }
    const sinResumen = !resumen.value && porEstado.value
    const neto = mesAB.value?.neto
    const variacion: Variacion | null = neto === undefined ? null : { texto: '', direccion: neto > 0 ? 'sube' : neto < 0 ? 'baja' : 'igual' }
    return {
        valor: r.servicios.activos.toLocaleString('es-GT'),
        tendencias: variacion && neto !== undefined ? [tendenciaDe(variacion, `${neto > 0 ? '+' : neto < 0 ? '−' : ''}${Math.abs(neto).toLocaleString('es-GT')} en el mes`, true)] : [],
        serie: altasBajas.value ? netoAcumulado(altasBajas.value) : null,
        chips: [
            { estado: 'limitado', texto: 'limitados', cantidad: r.servicios.limitados, punto: 'bg-(--ax-warning-punto)' },
            { estado: 'suspendido', texto: 'cortados', cantidad: r.servicios.suspendidos, punto: 'bg-(--ax-error-punto)' },
            { estado: 'retirado', texto: 'retirados', cantidad: r.servicios.retirados, punto: 'bg-(--ui-text-dimmed)' },
        ],
        filas: sinResumen
            ? [
                    { etiqueta: 'Instalaciones pendientes', valor: sinResumen.servicios.pendientes_instalacion.toLocaleString('es-GT'), prueba: 'servicios-instalaciones' },
                    { etiqueta: 'Clientes al día', valor: r.clientes.activos.toLocaleString('es-GT'), prueba: 'servicios-clientes' },
                ]
            : [
                    { etiqueta: 'Clientes al día', valor: r.clientes.activos.toLocaleString('es-GT'), prueba: 'servicios-clientes' },
                    { etiqueta: 'Altas y bajas del mes', valor: mesAB.value ? `${mesAB.value.altas.toLocaleString('es-GT')} · ${mesAB.value.bajas.toLocaleString('es-GT')}` : '—', prueba: 'servicios-altas' },
                ],
    }
})

/* ---------------------------------------------------------------- Routers (`routers.ver`) */
const routers = shallowRef<RouterListado[] | null>(null)
const routersMas = ref(false)
const problemaRouters = ref<Problem | null>(null)
const cargandoRouters = ref(false)

async function cargarRouters() {
    if (!verRed.value) {
        return
    }
    cargandoRouters.value = true
    problemaRouters.value = null
    const resultado = await useRouters().listar()
    cargandoRouters.value = false
    routers.value = resultado.ok ? resultado.data.data : null
    routersMas.value = resultado.ok && Boolean(resultado.data.nextCursor)
    problemaRouters.value = resultado.ok ? null : resultado.problema
}

const contacto = computed(() => (routers.value ? contactoRouters(routers.value) : null))

const red = computed(() => {
    const c = contacto.value
    if (!c) {
        return null
    }
    const mas = routersMas.value ? '+' : ''
    const tendencias: TendenciaContador[] = []
    if (c.caidos.length) {
        tendencias.push({ texto: `${c.caidos.length} sin respuesta`, color: 'error', icono: 'i-lucide-circle-x' })
    }
    else if (c.sinMedir) {
        tendencias.push({ texto: `${c.sinMedir} sin medir`, color: 'neutral', icono: 'i-lucide-circle-help' })
    }
    else if (c.total) {
        tendencias.push({ texto: 'Todos en línea', color: 'success', icono: 'i-lucide-circle-check' })
    }
    // Servicios por router (A1): sin navegar, conectados y % en línea.
    const s = serviciosRed(c.ordenados)
    let detalle = 'Todavía no hay routers.'
    let detalleMovil: string | null = null
    if (c.caidos.length) {
        const routerTexto = c.caidos.length === 1 ? 'el router que no responde' : 'los routers que no responden'
        detalle = s.sinNavegar === null ? 'El detalle está abajo, en Salud de los routers.' : `${cantidad(s.sinNavegar, 'servicio sin navegar', 'servicios sin navegar')} por ${routerTexto}`
        detalleMovil = s.sinNavegar === null ? null : `${cantidad(s.sinNavegar, 'servicio sin navegar', 'servicios sin navegar')} · detalle abajo, en Salud de los routers`
    }
    else if (c.sinMedir) {
        detalle = `${cantidad(c.sinMedir, 'router sin RADIUS ni sondeo', 'routers sin RADIUS ni sondeo')} todavía.`
    }
    else if (c.total) {
        detalle = 'Todos los routers responden.'
    }
    return {
        valor: `${c.enLinea} de ${c.total}${mas}`,
        tendencias,
        detalle,
        detalleMovil,
        sinNavegar: s.sinNavegar,
        acento: c.caidos.length ? 'error' as const : null,
        // Sin PPPoE no hay sesiones que contar: el % queda en «—».
        filas: [
            { etiqueta: 'Conectados ahora', valor: s.conectados === null ? '—' : s.conectados.toLocaleString('es-GT'), prueba: 'red-conectados' },
            { etiqueta: 'Servicios en línea', valor: s.pctEnLinea === null ? '—' : `${s.pctEnLinea} %`, prueba: 'red-servicios' },
        ],
    }
})

function verSaludRouters() {
    document.getElementById('salud-routers')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/* ---------------------------------------------------------------- Para hoy */
const promesasHoy = shallowRef<{ porAprobar: number, porAprobarMas: boolean, vencen: number, vencenMas: boolean, montoVencen: Decimal } | null>(null)
const problemaPromesas = ref<Problem | null>(null)
const cargandoPromesas = ref(false)
const salud = shallowRef<SaludSistema | null>(null)

async function cargarPromesas() {
    if (!puede('promesas.ver')) {
        return
    }
    cargandoPromesas.value = true
    problemaPromesas.value = null
    const [pendientes, activas] = await Promise.all([
        usePromesas().listar({ estado: 'pendiente_aprobacion', limit: 200 }),
        usePromesas().listar({ estado: 'activa', limit: 200 }),
    ])
    cargandoPromesas.value = false
    if (!pendientes.ok || !activas.ok) {
        promesasHoy.value = null
        problemaPromesas.value = !pendientes.ok ? pendientes.problema : !activas.ok ? activas.problema : null
        return
    }
    const hoy = hoyGuatemala()
    const vencen = activas.data.data.filter(p => fechaGuatemala(p.vence_en) === hoy)
    promesasHoy.value = {
        porAprobar: pendientes.data.data.length,
        porAprobarMas: Boolean(pendientes.data.nextCursor),
        vencen: vencen.length,
        vencenMas: Boolean(activas.data.nextCursor),
        montoVencen: vencen.reduce((suma, p) => suma.plus(p.monto), new Decimal(0)),
    }
}

const comprobantes = computed(() => (puede('comprobantes.ver') ? useComprobantes().contador.value : null))

const pendientes = computed<PendienteHoy[]>(() => {
    const lista: PendienteHoy[] = []
    const caidos = contacto.value?.caidos ?? []
    const primero = caidos[0]
    if (primero) {
        const desde = primero.ultimo_contacto
            ? ` · desde ${fechaGuatemala(primero.ultimo_contacto) === hoyGuatemala() ? formatearHora(primero.ultimo_contacto) : formatearFechaCorta(primero.ultimo_contacto)}`
            : ''
        lista.push({
            clave: 'routers',
            tono: 'error',
            icono: 'i-lucide-router',
            titulo: cantidad(caidos.length, 'router sin respuesta', 'routers sin respuesta'),
            detalle: `${caidos.length === 1 ? `${primero.nombre}${desde}` : caidos.map(r => r.nombre).join(', ')}${red.value?.sinNavegar ? ` · ${cantidad(red.value.sinNavegar, 'servicio sin navegar', 'servicios sin navegar')}` : ''}`,
            accion: 'Abrir',
            to: caidos.length === 1 ? `/routers/${primero.id}` : '/routers',
            permiso: 'sesiones.desconectar',
        })
    }
    const colas = verSalud.value ? fallosColas(salud.value) : null
    if (colas) {
        lista.push({
            clave: 'colas',
            tono: 'error',
            icono: 'i-lucide-activity',
            titulo: colas.fallidos ? `${cantidad(colas.fallidos, 'trabajo falló', 'trabajos fallaron')} en la cola` : 'Una cola necesita revisión',
            detalle: `${colas.colas.join(', ')} · última hora`,
            accion: 'Ver detalle',
            to: '/sistema/salud',
            permiso: 'sistema.ver_salud',
        })
    }
    if (problemaPromesas.value) {
        lista.push({
            clave: 'promesas',
            tono: 'aviso',
            icono: 'i-lucide-triangle-alert',
            titulo: 'No se pudieron leer las promesas',
            detalle: problemaPromesas.value.detail ?? problemaPromesas.value.title,
            accion: 'Reintentar',
            to: '/promesas',
            permiso: 'promesas.ver',
            error: true,
        })
    }
    const p = promesasHoy.value
    if (p?.vencen) {
        lista.push({
            clave: 'promesas-vencen',
            tono: 'aviso',
            icono: 'i-lucide-clock',
            titulo: `${p.vencen.toLocaleString('es-GT')}${p.vencenMas ? '+' : ''} ${p.vencen === 1 ? 'promesa vence hoy' : 'promesas vencen hoy'}`,
            detalle: `${formatearQuetzales(p.montoVencen)} · si no pagan, se cortan en el próximo corte`,
            accion: 'Ver',
            to: '/promesas?pestana=por_vencer',
            permiso: 'promesas.crear',
        })
    }
    if (p?.porAprobar) {
        lista.push({
            clave: 'promesas-aprobar',
            tono: 'aviso',
            icono: 'i-lucide-hand',
            titulo: `${p.porAprobar.toLocaleString('es-GT')}${p.porAprobarMas ? '+' : ''} ${p.porAprobar === 1 ? 'promesa por aprobar' : 'promesas por aprobar'}`,
            detalle: 'Fuera de la política de la plantilla',
            accion: 'Revisar',
            to: '/promesas?pestana=por_aprobar',
            permiso: 'promesas.aprobar',
        })
    }
    if (comprobantes.value) {
        lista.push({
            clave: 'comprobantes',
            tono: 'info',
            icono: 'i-lucide-file-check-2',
            titulo: cantidad(comprobantes.value, 'comprobante por revisar', 'comprobantes por revisar'),
            detalle: 'Esperan que alguien los apruebe o rechace',
            accion: 'Revisar',
            to: '/comprobantes',
            permiso: 'comprobantes.aprobar',
        })
    }
    return lista
})

/** «Para hoy» espera a sus lecturas principales para no saltar de 0 a N renglones. */
const cargandoHoy = computed(() => (puede('promesas.ver') && !promesasHoy.value && !problemaPromesas.value)
    || (verRed.value && !routers.value && !problemaRouters.value))

function reintentarPendiente(clave: string) {
    if (clave === 'promesas') {
        void cargarPromesas()
    }
}

/* ---------------------------------------------------------------- Disposición */
const ultimosPagos = ref<{ cargar: () => Promise<void> } | null>(null)

/** Contadores visibles (cada uno con su permiso); con error del resumen o empresa nueva, ninguno. */
const contadores = computed(() => {
    if (verResumen.value && (problema.value || vacio.value)) {
        return { resumen: false, servicios: false, red: false, total: 0 }
    }
    const conResumen = verResumen.value
    const conServicios = conResumen || conteoSinResumen.value
    const conRed = verRed.value
    return { resumen: conResumen, servicios: conServicios, red: conRed, total: (conResumen ? 2 : 0) + (conServicios ? 1 : 0) + (conRed ? 1 : 0) }
})
const COLUMNAS_CONTADORES: Record<number, string> = {
    1: 'sm:grid-cols-2 xl:grid-cols-4',
    2: 'sm:grid-cols-2 xl:grid-cols-4',
    3: 'sm:grid-cols-2 xl:grid-cols-3',
    4: 'sm:grid-cols-2 xl:grid-cols-4',
}
const estadoResumen = computed(() => (resumen.value ? 'datos' : 'cargando'))
const estadoServicios = computed(() => (conteo.value ? 'datos' : problemaPorEstado.value ? 'error' : 'cargando'))
const estadoRed = computed(() => (problemaRouters.value ? 'error' : routers.value ? 'datos' : 'cargando'))

const conSalud = computed(() => verSalud.value || verRed.value)

async function cargar() {
    await Promise.all([
        cargarResumen(),
        cargarPorEstado(),
        cargarRouters(),
        cargarPromesas(),
        puede('comprobantes.ver') ? useComprobantes().actualizarContador() : Promise.resolve(),
        verPagos.value ? ultimosPagos.value?.cargar() : Promise.resolve(),
    ])
}

const cargandoTodo = computed(() => cargandoResumen.value || cargandoPorEstado.value || cargandoRouters.value || cargandoPromesas.value)

onMounted(() => {
    void cargarResumen()
    void cargarPorEstado()
    void cargarRouters()
    void cargarPromesas()
})
</script>

<template>
    <PanelPagina
        id="inicio"
        titulo="Inicio"
        icono="i-lucide-house"
        titulo-oculto
    >
        <div
            class="flex flex-col gap-2.5 lg:gap-3"
            :data-orden="panelFinanciero ? 'contadores' : 'para-hoy'"
        >
            <UBreadcrumb
                :items="[{ label: 'Inicio', icon: 'i-lucide-house' }]"
                class="-mt-1 max-lg:hidden"
                :ui="{ link: 'text-meta', linkLeadingIcon: 'size-3.5' }"
            />

            <InicioFranja
                :saludo="saludo"
                :fecha="fecha"
                :fecha-corta="fechaCorta"
                :empresa="empresa"
                :actualizado="actualizado"
                :con-actualizar="verResumen || verRed"
                :cargando="cargandoTodo"
                @actualizar="cargar"
            />

            <!-- Error del resumen: en lugar de los contadores y las gráficas, sin ningún total. -->
            <ProblemaAlerta
                v-if="verResumen && problema"
                :problema="{ ...problema, title: 'No se pudieron leer los indicadores', detail: `${problema.detail ?? problema.title} (${problema.status}). No mostramos cobro, cartera ni servicios hasta poder leerlos.` }"
                :reintentar="cargarResumen"
                :reintentando="cargandoResumen"
                :class="panelFinanciero ? 'lg:order-1' : 'lg:order-2'"
                class="order-2"
                data-prueba="tablero-error"
            />

            <!-- Empresa nueva: qué va a aparecer aquí. -->
            <section
                v-else-if="verResumen && vacio"
                class="order-2 flex flex-col items-center gap-2 surface-card p-6 text-center"
                :class="panelFinanciero ? 'lg:order-1' : 'lg:order-2'"
                data-prueba="tablero-vacio"
            >
                <span class="pastilla-icono pastilla-tono tono-marca size-11! rounded-[0.875rem]!">
                    <UIcon
                        name="i-lucide-trending-up"
                        class="size-5"
                    />
                </span>
                <h2 class="text-[0.9375rem] font-bold text-highlighted">
                    Aquí verás cobro, cartera, servicios y red
                </h2>
                <p class="max-w-xl text-sm text-muted">
                    Todavía no hay facturas ni servicios{{ empresa ? ` en ${empresa}` : '' }}. Los indicadores aparecen solos cuando se crea el primer servicio y se emiten las primeras facturas.
                </p>
                <div class="mt-1.5 flex flex-wrap justify-center gap-2">
                    <UButton
                        v-if="puede('clientes.crear')"
                        to="/clientes/nuevo"
                        label="Nuevo cliente"
                        icon="i-lucide-user-plus"
                    />
                    <UButton
                        v-if="enlace(RUTA_RESPALDOS)"
                        :to="enlace(RUTA_RESPALDOS)"
                        label="Importar datos"
                        icon="i-lucide-upload"
                        color="neutral"
                        variant="outline"
                    />
                </div>
            </section>

            <!-- Contadores: Cobro, Cartera, Clientes y servicios y Red, del mismo alto. -->
            <div
                v-if="contadores.total"
                class="order-2 grid items-stretch gap-2.5 lg:gap-3"
                :class="[COLUMNAS_CONTADORES[contadores.total], panelFinanciero ? 'lg:order-1' : 'lg:order-2']"
                data-prueba="fila-contadores"
            >
                <template v-if="contadores.resumen">
                    <InicioContador
                        etiqueta="Cobro"
                        icono="i-lucide-banknote"
                        tono="tono-exito"
                        tono-linea="tono-2"
                        :estado="estadoResumen"
                        :to="enlace('/reportes/facturado-vs-cobrado')"
                        :valor="cobro?.valor"
                        :unidad="cobro?.unidad"
                        :unidad-movil="cobro?.unidadMovil"
                        :tendencias="cobro?.tendencias"
                        :serie="resumen?.series.map(m => m.cobrado)"
                        :detalle="cobro?.detalle"
                        :detalle-movil="cobro?.detalleMovil"
                        :filas="cobro?.filas"
                        data-prueba="contador-cobro"
                    >
                        <template #extra>
                            <UProgress
                                v-if="cobro"
                                :model-value="cobro.barra"
                                size="sm"
                                color="primary"
                                :aria-label="`Cobrado el ${cobro.pct} de lo facturado`"
                            />
                        </template>
                    </InicioContador>
                    <InicioContador
                        etiqueta="Cartera"
                        icono="i-lucide-clock"
                        tono="tono-aviso"
                        :estado="estadoResumen"
                        :to="enlace('/cartera')"
                        :valor="cartera?.valor"
                        unidad="vencido"
                        tono-linea="tono-4"
                        :tendencias="cartera?.tendencias"
                        :serie="cartera?.serie"
                        :detalle="cartera?.detalle"
                        :detalle-movil="cartera?.detalleMovil"
                        :filas="cartera?.filas"
                        :acento="cartera?.acento"
                        data-prueba="contador-cartera"
                    />
                </template>
                <InicioContador
                    v-if="contadores.servicios"
                    :etiqueta="verResumen ? 'Clientes y servicios' : 'Servicios'"
                    icono="i-lucide-wifi"
                    tono="tono-2"
                    tono-linea="tono-2"
                    :estado="estadoServicios"
                    :to="enlace('/servicios')"
                    :valor="servicios?.valor"
                    unidad="activos"
                    :valor-to="enlace('/servicios?estado=activo')"
                    :tendencias="servicios?.tendencias"
                    :serie="servicios?.serie"
                    :filas="servicios?.filas"
                    error-titulo="No se pudieron leer los servicios"
                    :reintentando="cargandoPorEstado"
                    data-prueba="contador-servicios"
                    @reintentar="cargarPorEstado"
                >
                    <template #extra>
                        <template v-if="servicios && conteo">
                            <div
                                v-if="partes"
                                class="flex h-2 overflow-hidden rounded-full bg-(--viz-track)"
                                role="img"
                                :aria-label="`${conteo.servicios.activos} activos, ${conteo.servicios.limitados} limitados y ${conteo.servicios.suspendidos} cortados`"
                                data-prueba="servicios-partes"
                            >
                                <span
                                    class="bg-(--ax-success-punto)"
                                    :style="{ width: `${partes.activo}%` }"
                                />
                                <span
                                    class="border-s-2 border-(--hf-card) bg-(--ax-warning-punto)"
                                    :style="{ width: `${partes.limitado}%` }"
                                />
                                <span
                                    class="border-s-2 border-(--hf-card) bg-(--ax-error-punto)"
                                    :style="{ width: `${partes.suspendido}%` }"
                                />
                            </div>
                            <ul class="flex flex-wrap gap-1.5">
                                <li
                                    v-for="chip in servicios.chips"
                                    :key="chip.estado"
                                >
                                    <ULink
                                        :to="enlace(`/servicios?estado=${chip.estado}`)"
                                        class="inline-flex items-center gap-1.5 rounded-full bg-elevated px-2 py-0.5 text-xs text-default hover:bg-accented"
                                        :data-prueba="`servicios-${chip.estado}`"
                                    >
                                        <span
                                            class="size-2 rounded-full"
                                            :class="chip.punto"
                                        />
                                        <span class="font-bold tabular-nums text-highlighted">{{ chip.cantidad.toLocaleString('es-GT') }}</span>
                                        {{ chip.texto }}
                                    </ULink>
                                </li>
                            </ul>
                        </template>
                    </template>
                </InicioContador>
                <InicioContador
                    v-if="contadores.red"
                    etiqueta="Red"
                    icono="i-lucide-router"
                    tono="tono-error"
                    :estado="estadoRed"
                    :al-ver="verSaludRouters"
                    :valor="red?.valor"
                    unidad="routers en línea"
                    unidad-movil="en línea"
                    :tendencias="red?.tendencias"
                    :detalle="red?.detalle"
                    :detalle-movil="red?.detalleMovil"
                    :filas="red?.filas"
                    :acento="red?.acento"
                    error-titulo="No se pudo leer el estado de los routers"
                    :reintentando="cargandoRouters"
                    data-prueba="contador-red"
                    @reintentar="cargarRouters"
                />
            </div>

            <!-- «Para hoy» y «Últimos pagos», del mismo alto. En el teléfono, «Para hoy» primero y los
                 pagos después de las gráficas (la fila se deshace con `contents`). -->
            <div
                class="contents lg:grid lg:items-stretch lg:gap-3"
                :class="[verPagos ? 'lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]' : '', panelFinanciero ? 'lg:order-2' : 'lg:order-1']"
                data-prueba="fila-hoy"
            >
                <InicioParaHoy
                    :pendientes="pendientes"
                    :cargando="cargandoHoy"
                    class="order-1 lg:order-none"
                    @reintentar="reintentarPendiente"
                />
                <InicioUltimosPagos
                    v-if="verPagos"
                    ref="ultimosPagos"
                    class="order-4 lg:order-none"
                />
            </div>

            <!-- Gráficas de 12 meses (aprobadas el 11 dic): dos en una fila; en el teléfono, una con Montos/Conteos. -->
            <template v-if="verResumen && !problema && !vacio">
                <div
                    class="order-3 hidden items-stretch gap-3 lg:grid lg:grid-cols-2"
                    data-prueba="graficas-inicio"
                >
                    <USkeleton
                        v-if="!resumen"
                        class="h-52 w-full rounded-(--ax-radio)"
                    />
                    <USkeleton
                        v-if="!resumen"
                        class="h-52 w-full rounded-(--ax-radio)"
                    />
                    <template v-if="resumen">
                        <GraficaTarjeta
                            compacta
                            nivel="h3"
                            class="h-full"
                            :titulo="fraseMontos(resumen)"
                            :leyenda="series?.montos"
                            :tabla="series ? { encabezado: 'Mes', categorias: series.categoriasLargas, series: series.montos } : undefined"
                            :vacio="conSerie ? null : 'Sin facturación ni cobros en los últimos 12 meses'"
                            vacio-detalle="Cuando se emitan avisos de cobro y se registren pagos, aparecen aquí."
                            :alto="150"
                            data-prueba="grafica-montos"
                        >
                            <GraficaColumnas
                                v-if="series"
                                titulo="Facturado y cobrado por mes"
                                :categorias="series.categorias"
                                :categorias-largas="series.categoriasLargas"
                                :series="series.montos"
                                :extras="[series.pendiente]"
                                :alto="150"
                            />
                        </GraficaTarjeta>
                        <GraficaTarjeta
                            compacta
                            nivel="h3"
                            class="h-full"
                            :titulo="fraseConteos(resumen)"
                            :leyenda="series?.conteos"
                            :tabla="series ? { encabezado: 'Mes', categorias: series.categoriasLargas, series: series.conteos, formato: 'entero' } : undefined"
                            :vacio="conSerie ? null : 'Sin movimientos en los últimos 12 meses'"
                            :alto="150"
                            data-prueba="grafica-conteos"
                        >
                            <GraficaColumnas
                                v-if="series"
                                titulo="Facturas y pagos por mes"
                                :categorias="series.categorias"
                                :categorias-largas="series.categoriasLargas"
                                :series="series.conteos"
                                formato="entero"
                                :alto="150"
                            />
                        </GraficaTarjeta>
                    </template>
                </div>
                <GraficaTarjeta
                    v-if="resumen"
                    compacta
                    nivel="h3"
                    class="order-3 lg:hidden"
                    :titulo="graficaMovil === 'montos' ? fraseMontos(resumen, true) : fraseConteos(resumen, true)"
                    :leyenda="graficaMovil === 'montos' ? series?.montos : series?.conteos"
                    :vacio="conSerie ? null : 'Sin facturación ni cobros en los últimos 12 meses'"
                    :alto="110"
                    data-prueba="grafica-inicio-movil"
                >
                    <template #acciones>
                        <div
                            class="inline-flex shrink-0 gap-0.5 rounded-lg bg-elevated p-0.5"
                            role="group"
                            aria-label="Qué gráfica ver"
                        >
                            <UButton
                                v-for="opcion in OPCIONES_MOVIL"
                                :key="opcion.valor"
                                :label="opcion.etiqueta"
                                size="xs"
                                :color="graficaMovil === opcion.valor ? 'primary' : 'neutral'"
                                :variant="graficaMovil === opcion.valor ? 'outline' : 'ghost'"
                                :class="graficaMovil === opcion.valor ? 'bg-default' : ''"
                                :aria-pressed="graficaMovil === opcion.valor"
                                :data-prueba="`grafica-movil-${opcion.valor}`"
                                @click="graficaMovil = opcion.valor"
                            />
                        </div>
                    </template>
                    <GraficaColumnas
                        v-if="series"
                        :titulo="graficaMovil === 'montos' ? 'Facturado y cobrado por mes' : 'Facturas y pagos por mes'"
                        :categorias="series.categorias"
                        :categorias-largas="series.categoriasLargas"
                        :series="graficaMovil === 'montos' ? series.montos : series.conteos"
                        :extras="graficaMovil === 'montos' ? [series.pendiente] : undefined"
                        :formato="graficaMovil === 'montos' ? 'quetzales' : 'entero'"
                        :alto="110"
                    />
                </GraficaTarjeta>
                <USkeleton
                    v-else
                    class="order-3 h-44 w-full rounded-(--ax-radio) lg:hidden"
                />
            </template>

            <!-- Al fondo: Salud del sistema y Salud de los routers, del mismo alto; con un solo
                 permiso, esa tarjeta ocupa la fila entera. -->
            <div
                v-if="conSalud"
                class="order-5 grid items-stretch gap-2.5 lg:order-4 lg:gap-3"
                :class="verSalud && verRed ? 'lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]' : ''"
                data-prueba="fila-salud"
            >
                <SaludSistemaTarjeta
                    v-if="verSalud"
                    compacto
                    @salud="salud = $event"
                />
                <InicioSaludRouters
                    v-if="verRed"
                    :routers="routers"
                    :hay-mas="routersMas"
                    :problema="problemaRouters"
                    :reintentando="cargandoRouters"
                    @reintentar="cargarRouters"
                />
            </div>
        </div>
    </PanelPagina>
</template>
