<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Ajustes › Facturación y cobro › Cuentas de ingreso (tableros `CuentasIngreso` y
 * `CuentasIngresoMovil`, aprobados por el PM el 16 dic 2026; contrato `contratos/cuentas-ingreso.md`):
 * a qué cuenta del libro va lo que se cobra, por empresa.
 *
 * - **La de siempre:** una cuenta por tipo de cobro con cuántos la siguen y «Cambiar»; abajo, las
 *   fijas del sistema con candado.
 * - **Planes · Conceptos de cargo · Adicionales:** la cuenta de cada uno («Propia» o «La de
 *   siempre»), buscador, filtro y «Cambiar»; en planes, casillas y la isla para varios a la vez.
 * - Cambiar es nivel 0: se guarda y la isla ofrece «Deshacer»; el 409 de versión lo dice en la isla
 *   con «Volver a cargar». Lo ya facturado no cambia: el aviso de arriba lo dice siempre.
 * - Con `libro.ver` sin `libro.asignar_cuentas`, todo es de lectura. Si la API falla no se muestra
 *   ninguna cuenta, solo el error con «Reintentar».
 */
definePageMeta({ permiso: 'libro.ver' })

useHead({ title: 'Cuentas de ingreso · Ajustes · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { puede, enlace } = usePermisos()
const { eleccion, empresaId, empresa } = useEmpresaActiva()
const { avisarHecho } = useIsla()

const enTodas = computed(() => eleccion.value === 'todas' || empresaId.value === null)
const puedeAsignar = computed(() => puede('libro.asignar_cuentas'))
const nombreEmpresa = computed(() => empresa.value?.nombre_comercial ?? 'esta empresa')

/* ── Pestañas y filtros (en la URL) ─────────────────────────────────────────────────────────── */

const pestana = computed<PestanaCuentasIngreso>({
    get: () => {
        const valor = String(route.query.pestana ?? '')
        return (PESTANAS_CUENTAS_INGRESO as readonly string[]).includes(valor) ? valor as PestanaCuentasIngreso : 'siempre'
    },
    set: (valor) => {
        void router.replace({ query: { ...route.query, pestana: valor === 'siempre' ? undefined : valor } })
    },
})

const busqueda = ref('')
const filtro = ref<FiltroPropia>('todos')
const busquedaAplicada = ref('')
let temporizadorBusqueda: ReturnType<typeof setTimeout> | null = null
watch(busqueda, (valor) => {
    if (temporizadorBusqueda) {
        clearTimeout(temporizadorBusqueda)
    }
    temporizadorBusqueda = setTimeout(() => {
        busquedaAplicada.value = valor.trim()
    }, 300)
})

/* ── Lo de siempre (resumen) ────────────────────────────────────────────────────────────────── */

const resumen = shallowRef<ResumenCuentasIngreso | null>(null)
const problemaResumen = ref<Problem | null>(null)
const cargandoResumen = ref(false)

async function cargarResumen() {
    if (enTodas.value || empresaId.value === null) {
        return
    }
    cargandoResumen.value = true
    const resultado = await useCuentasIngreso().resumen(empresaId.value)
    cargandoResumen.value = false
    resumen.value = resultado.ok ? resultado.data : null
    problemaResumen.value = resultado.ok ? null : resultado.problema
}

const defectoDe = (clave: ClaveDefectoIngreso) => resumen.value?.defectos.find(d => d.clave === clave) ?? null

/* ── Listas por pestaña ─────────────────────────────────────────────────────────────────────── */

const planes = shallowRef<PlanCuentaIngreso[] | null>(null)
const conceptos = shallowRef<ConceptoCuentaIngreso[] | null>(null)
const adicionales = shallowRef<AdicionalCuentaIngreso[] | null>(null)
const siguiente = ref<string | null>(null)
const problemaLista = ref<Problem | null>(null)
const cargandoLista = ref(false)
const cargandoMas = ref(false)
/** Sube con cada lectura: una respuesta vieja (otra búsqueda u otra pestaña) se descarta. */
let lectura = 0

function filtros(): FiltrosCuentasIngreso {
    return { q: busquedaAplicada.value || undefined, propia: propiaDeFiltro(filtro.value) }
}

async function leerPagina(cursor?: string): Promise<Resultado<Pagina<PlanCuentaIngreso | ConceptoCuentaIngreso | AdicionalCuentaIngreso>> | null> {
    const id = empresaId.value
    if (id === null) {
        return null
    }
    const api = useCuentasIngreso()
    if (pestana.value === 'planes') {
        return api.planes(id, filtros(), cursor)
    }
    if (pestana.value === 'conceptos') {
        return api.conceptos(id, filtros(), cursor)
    }
    return pestana.value === 'adicionales' ? api.adicionales(id, filtros(), cursor) : null
}

function ponerFilas(filas: (PlanCuentaIngreso | ConceptoCuentaIngreso | AdicionalCuentaIngreso)[], agregar: boolean) {
    if (pestana.value === 'planes') {
        const nuevas = filas as PlanCuentaIngreso[]
        planes.value = agregar ? [...(planes.value ?? []), ...nuevas] : nuevas
    }
    else if (pestana.value === 'conceptos') {
        const nuevas = filas as ConceptoCuentaIngreso[]
        conceptos.value = agregar ? [...(conceptos.value ?? []), ...nuevas] : nuevas
    }
    else {
        const nuevas = filas as AdicionalCuentaIngreso[]
        adicionales.value = agregar ? [...(adicionales.value ?? []), ...nuevas] : nuevas
    }
}

async function cargarLista() {
    if (enTodas.value || pestana.value === 'siempre') {
        return
    }
    const actual = ++lectura
    cargandoLista.value = true
    problemaLista.value = null
    const resultado = await leerPagina()
    if (actual !== lectura || !resultado) {
        return
    }
    cargandoLista.value = false
    if (!resultado.ok) {
        planes.value = null
        conceptos.value = null
        adicionales.value = null
        problemaLista.value = resultado.problema
        return
    }
    siguiente.value = resultado.data.nextCursor
    ponerFilas(resultado.data.data, false)
}

async function cargarMas() {
    if (!siguiente.value) {
        return
    }
    const actual = lectura
    cargandoMas.value = true
    const resultado = await leerPagina(siguiente.value)
    cargandoMas.value = false
    if (actual !== lectura || !resultado) {
        return
    }
    if (!resultado.ok) {
        problemaLista.value = resultado.problema
        return
    }
    siguiente.value = resultado.data.nextCursor
    ponerFilas(resultado.data.data, true)
}

function limpiarListas() {
    planes.value = null
    conceptos.value = null
    adicionales.value = null
    siguiente.value = null
    problemaLista.value = null
    elegidos.value = new Set()
}

function recargarTodo() {
    void cargarResumen()
    void cargarLista()
}

watch(pestana, () => {
    busqueda.value = ''
    busquedaAplicada.value = ''
    filtro.value = 'todos'
    limpiarListas()
    void cargarLista()
})
watch([busquedaAplicada, filtro], () => {
    elegidos.value = new Set()
    void cargarLista()
})
watch(empresaId, () => {
    resumen.value = null
    problemaResumen.value = null
    limpiarListas()
    recargarTodo()
})
onMounted(recargarTodo)
onBeforeUnmount(() => {
    if (temporizadorBusqueda) {
        clearTimeout(temporizadorBusqueda)
    }
})

const pestanas = computed<PestanaItem[]>(() => [
    { label: 'La de siempre', value: 'siempre', icon: 'i-lucide-chart-no-axes-combined' },
    { label: 'Planes', value: 'planes', icon: 'i-lucide-wifi', contador: resumen.value?.totales.planes },
    { label: 'Conceptos de cargo', value: 'conceptos', icon: 'i-lucide-file-text', contador: resumen.value?.totales.conceptos },
    { label: 'Adicionales', value: 'adicionales', icon: 'i-lucide-gift', contador: resumen.value?.totales.adicionales },
])

const filtrosPropia = computed<PestanaItem[]>(() => [
    { label: 'Todos', value: 'todos' },
    { label: 'Con cuenta propia', value: 'propia' },
    { label: 'La de siempre', value: 'siempre' },
])

const NOMBRE_LISTA: Record<Exclude<PestanaCuentasIngreso, 'siempre'>, { buscar: string, uno: string, varios: string, nota: string }> = {
    planes: { buscar: 'Buscar plan…', uno: 'plan', varios: 'planes', nota: '' },
    conceptos: { buscar: 'Buscar concepto…', uno: 'concepto', varios: 'conceptos', nota: 'Los conceptos se crean en Conceptos y adicionales.' },
    adicionales: { buscar: 'Buscar adicional…', uno: 'adicional', varios: 'adicionales', nota: 'Los adicionales se crean en Adicionales.' },
}
const lista = computed(() => (pestana.value === 'siempre' ? null : NOMBRE_LISTA[pestana.value]))

const filasActuales = computed(() => (pestana.value === 'planes' ? planes.value : pestana.value === 'conceptos' ? conceptos.value : adicionales.value))

/** Vacío de la pestaña: con filtro «propia», ninguno tiene su propia cuenta; con búsqueda, nada coincide. */
const vacio = computed(() => {
    const nombres = lista.value
    if (!nombres) {
        return null
    }
    if (busquedaAplicada.value) {
        return { titulo: `Ningún ${nombres.uno} coincide con «${busquedaAplicada.value}»`, texto: 'Prueba con otra parte del nombre o con el código.' }
    }
    if (filtro.value === 'propia') {
        return { titulo: `Ningún ${nombres.uno} tiene su propia cuenta`, texto: `Todos los ${nombres.varios} van a la de siempre de su tipo. Dale a «Cambiar» en un ${nombres.uno} para mandarlo a otra cuenta.` }
    }
    if (filtro.value === 'siempre') {
        return { titulo: `Todos los ${nombres.varios} tienen su propia cuenta`, texto: 'Ninguno sigue la de siempre.' }
    }
    return { titulo: `No hay ${nombres.varios} en ${nombreEmpresa.value}`, texto: nombres.nota || 'Cuando los haya, aquí eliges a qué cuenta va cada uno.' }
})

/* ── Cambiar una cuenta ─────────────────────────────────────────────────────────────────────── */

type Objetivo
    = { tipo: 'defecto', clave: ClaveDefectoIngreso }
        | { tipo: 'plan', planes: PlanCuentaIngreso[] }
        | { tipo: 'concepto', concepto: ConceptoCuentaIngreso }
        | { tipo: 'adicional', adicional: AdicionalCuentaIngreso }

const objetivo = shallowRef<Objetivo | null>(null)
const modalAbierto = ref(false)
const otraCuenta = ref(false)

function abrir(nuevo: Objetivo, otra = false) {
    if (!puedeAsignar.value) {
        return
    }
    objetivo.value = nuevo
    otraCuenta.value = otra
    modalAbierto.value = true
}

/** La de fábrica de un tipo (su nombre sale de otro tipo que siga en ella, si lo hay). */
function deFabrica(clave: ClaveDefectoIngreso): Pick<CuentaIngreso, 'codigo' | 'nombre'> {
    const codigo = CODIGO_DE_FABRICA[clave]
    const igual = resumen.value?.defectos.find(d => d.de_fabrica && d.cuenta.codigo === codigo)
    return { codigo, nombre: igual?.cuenta.nombre ?? '(la de fábrica)' }
}

function laDeSiempre(clave: ClaveDefectoIngreso): Pick<CuentaIngreso, 'codigo' | 'nombre'> {
    return defectoDe(clave)?.cuenta ?? deFabrica(clave)
}

const modal = computed(() => {
    const o = objetivo.value
    const empresaTexto = `en ${nombreEmpresa.value}`
    if (!o) {
        return null
    }
    if (o.tipo === 'defecto') {
        const defecto = defectoDe(o.clave)
        return {
            titulo: `¿A qué cuenta va «${DEFECTOS_INGRESO[o.clave].titulo}»?`,
            detalle: `${defecto ? textoSiguen(o.clave, defecto.siguen) : DEFECTOS_INGRESO[o.clave].detalle} · ${empresaTexto}`,
            ambito: 'defecto' as const,
            alcance: 'Para todo lo que siga la de siempre',
            destinos: [{ id: o.clave, etiqueta: DEFECTOS_INGRESO[o.clave].titulo, laDeSiempre: deFabrica(o.clave), actual: defecto && !defecto.de_fabrica ? defecto.cuenta : null }],
        }
    }
    if (o.tipo === 'plan') {
        if (o.planes.length > 1) {
            const servicios = o.planes.reduce((suma, p) => suma + p.servicios, 0)
            return {
                titulo: `¿A qué cuenta van los ${o.planes.length} planes?`,
                detalle: `${servicios.toLocaleString('es-GT')} servicios · ${empresaTexto}. En un combo, cada parte va a esta cuenta.`,
                ambito: 'plan' as const,
                alcance: `Para los ${o.planes.length} planes elegidos`,
                destinos: [{ id: 'todos', etiqueta: 'Todos', laDeSiempre: { codigo: '', nombre: 'la de siempre de cada tipo' }, actual: null }],
            }
        }
        const plan = o.planes[0]!
        const tipo = tipoPlanIngreso(plan.tipo_servicio, plan.componentes.map(c => c.componente))
        return {
            titulo: `¿A qué cuenta va «${plan.nombre}»?`,
            detalle: `${tipo.etiqueta} · ${plan.servicios.toLocaleString('es-GT')} servicios · ${empresaTexto}`,
            ambito: 'plan' as const,
            alcance: 'Solo para este plan',
            destinos: plan.componentes.map(c => ({ id: c.componente, etiqueta: NOMBRE_COMPONENTE[c.componente], laDeSiempre: laDeSiempre(c.componente), actual: c.propia ? c.cuenta : null })),
        }
    }
    if (o.tipo === 'concepto') {
        return {
            titulo: `¿A qué cuenta va «${o.concepto.nombre}»?`,
            detalle: `Concepto de cargo · ${empresaTexto}`,
            ambito: 'concepto' as const,
            alcance: 'Solo para este concepto',
            destinos: [{ id: 'unico', etiqueta: o.concepto.nombre, laDeSiempre: laDeSiempre('concepto'), actual: o.concepto.propia ? o.concepto.cuenta : null }],
        }
    }
    return {
        titulo: `¿A qué cuenta va «${o.adicional.nombre}»?`,
        detalle: `Adicional ${o.adicional.codigo} · ${empresaTexto}`,
        ambito: 'adicional' as const,
        alcance: 'Solo para este adicional',
        destinos: [{ id: 'unico', etiqueta: o.adicional.nombre, laDeSiempre: laDeSiempre('adicional'), actual: o.adicional.propia ? o.adicional.cuenta : null }],
    }
})

/** Cuentas conocidas por código (para «Deshacer»: la respuesta trae el código de la anterior). */
function cuentasConocidas(): Map<string, CuentaIngreso> {
    const mapa = new Map<string, CuentaIngreso>()
    const poner = (cuenta: CuentaIngreso) => mapa.set(cuenta.codigo, cuenta)
    resumen.value?.defectos.forEach(d => poner(d.cuenta))
    planes.value?.forEach(p => p.componentes.forEach(c => poner(c.cuenta)))
    conceptos.value?.forEach(c => poner(c.cuenta))
    adicionales.value?.forEach(a => poner(a.cuenta))
    return mapa
}

/** «Deshacer»: vuelve cada uno a su cuenta anterior (`de`) con la `version` nueva, agrupados por cuenta. */
function deshacerCon(respuesta: CuentasIngresoAsignadas, conocidas: Map<string, CuentaIngreso>): (() => Promise<void>) | undefined {
    const grupos = new Map<string | null, CuentasIngresoAsignadas['cambios']>()
    for (const cambio of respuesta.cambios) {
        if (cambio.de !== null && !conocidas.has(cambio.de)) {
            return undefined
        }
        grupos.set(cambio.de, [...(grupos.get(cambio.de) ?? []), cambio])
    }
    if (!grupos.size) {
        return undefined
    }
    return async () => {
        const api = useCuentasIngreso()
        for (const [de, cambios] of grupos) {
            const cuentaId = de === null ? null : conocidas.get(de)!.id
            const resultado = respuesta.ambito === 'defecto'
                ? await api.cambiarDefecto(cambios[0]!.clave!, { cuenta_id: cuentaId, version: cambios[0]!.version, empresa_id: respuesta.empresa_id }, nuevaClaveIdempotencia())
                : await api.asignar({
                        ambito: respuesta.ambito,
                        empresa_id: respuesta.empresa_id,
                        cuenta_id: cuentaId,
                        referencias: cambios.map(c => ({ id: c.referencia_id!, version: c.version, ...(c.componente ? { componente: c.componente } : {}) })),
                    }, nuevaClaveIdempotencia())
            if (!resultado.ok) {
                avisarConflictoOError(resultado.problema)
                recargarTodo()
                return
            }
        }
        avisarHecho('Se deshizo el cambio')
        recargarTodo()
    }
}

function avisarConflictoOError(problema: Problem) {
    if (esConflictoVersion(problema)) {
        avisarHecho('No se guardó: otra persona cambió esta cuenta hace un momento.', {
            error: true,
            accion: { etiqueta: 'Volver a cargar', icono: 'i-lucide-refresh-cw', color: 'primario', alElegir: recargarTodo, prueba: 'volver-a-cargar' },
        })
        return
    }
    avisarHecho(`No se guardó: ${mensajeErrorCuenta(problema, null)}`, { error: true })
}

/** Lo que se avisa al guardar: «Hogar 50 Mbps va a 4.1.09 desde la próxima factura». */
function textoHecho(o: Objetivo, cuenta: CuentaIngreso | null): string {
    const quien = o.tipo === 'defecto'
        ? DEFECTOS_INGRESO[o.clave].titulo
        : o.tipo === 'plan'
            ? (o.planes.length > 1 ? `Los ${o.planes.length} planes` : o.planes[0]!.nombre)
            : o.tipo === 'concepto' ? o.concepto.nombre : o.adicional.nombre
    const varios = o.tipo === 'plan' && o.planes.length > 1
    if (!cuenta) {
        return o.tipo === 'defecto'
            ? `${quien} vuelve a la de fábrica desde la próxima factura`
            : `${quien} ${varios ? 'usan' : 'usa'} la de siempre desde la próxima factura`
    }
    return `${quien} ${varios ? 'van' : 'va'} a ${cuenta.codigo} desde la próxima factura`
}

async function ejecutar(o: Objetivo, destino: string, cuenta: CuentaIngreso | null, clave: string): Promise<Resultado<CuentasIngresoAsignadas>> {
    const api = useCuentasIngreso()
    const empresa = empresaId.value ?? undefined
    const cuentaId = cuenta?.id ?? null
    if (o.tipo === 'defecto') {
        return api.cambiarDefecto(o.clave, { cuenta_id: cuentaId, version: defectoDe(o.clave)?.version ?? 0, empresa_id: empresa }, clave)
    }
    if (o.tipo === 'plan') {
        const referencias = destino === 'todos'
            ? o.planes.flatMap(p => p.componentes.map(c => ({ id: p.plan_id, componente: c.componente, version: c.version })))
            : o.planes[0]!.componentes.filter(c => c.componente === destino).map(c => ({ id: o.planes[0]!.plan_id, componente: c.componente, version: c.version }))
        return api.asignar({ ambito: 'plan', empresa_id: empresa, cuenta_id: cuentaId, referencias }, clave)
    }
    const fila = o.tipo === 'concepto' ? { id: o.concepto.concepto_id, version: o.concepto.version } : { id: o.adicional.adicional_id, version: o.adicional.version }
    return api.asignar({ ambito: o.tipo, empresa_id: empresa, cuenta_id: cuentaId, referencias: [fila] }, clave)
}

async function guardarModal(destino: string, cuenta: CuentaIngreso | null, clave: string): Promise<Resultado<unknown>> {
    const o = objetivo.value
    if (!o) {
        return { ok: true, data: null }
    }
    const conocidas = cuentasConocidas()
    if (cuenta) {
        conocidas.set(cuenta.codigo, cuenta)
    }
    const resultado = await ejecutar(o, destino, cuenta, clave)
    if (resultado.ok) {
        avisarHecho(textoHecho(o, cuenta), { deshacer: deshacerCon(resultado.data, conocidas) })
        if (o.tipo === 'plan') {
            elegidos.value = new Set()
        }
        recargarTodo()
    }
    return resultado
}

function alConflicto(problema: Problem) {
    avisarConflictoOError(problema)
    recargarTodo()
}

/* ── Varios planes a la vez (casillas y la isla) ────────────────────────────────────────────── */

const elegidos = ref(new Set<number>())
const planesElegidos = computed(() => (planes.value ?? []).filter(p => elegidos.value.has(p.plan_id)))

function alternar(planId: number, valor: boolean | 'indeterminate') {
    const nuevos = new Set(elegidos.value)
    if (valor === true) {
        nuevos.add(planId)
    }
    else {
        nuevos.delete(planId)
    }
    elegidos.value = nuevos
}

/** «Usar la de siempre» de la isla: sin ventana (nivel 0), con «Deshacer». */
async function usarSiempreVarios() {
    objetivo.value = { tipo: 'plan', planes: planesElegidos.value }
    const resultado = await guardarModal('todos', null, nuevaClaveIdempotencia())
    if (!resultado.ok) {
        avisarConflictoOError(resultado.problema)
    }
}

useSeleccionIsla(() => {
    if (pestana.value !== 'planes' || !puedeAsignar.value || !planesElegidos.value.length) {
        return null
    }
    const cantidad = planesElegidos.value.length
    const servicios = planesElegidos.value.reduce((suma, p) => suma + p.servicios, 0)
    return {
        texto: cantidad === 1 ? '1 plan elegido' : `${cantidad} planes elegidos`,
        resumen: `${servicios.toLocaleString('es-GT')} servicios`,
        acciones: [
            { etiqueta: 'Cambiar cuenta', icono: 'i-lucide-network', color: 'primario', prueba: 'varios-cambiar', alElegir: () => abrir({ tipo: 'plan', planes: planesElegidos.value }, true) },
            {
                etiqueta: 'Usar la de siempre',
                icono: 'i-lucide-chart-no-axes-combined',
                prueba: 'varios-siempre',
                alElegir: () => void usarSiempreVarios(),
            },
        ],
        quitar: () => {
            elegidos.value = new Set()
        },
    }
})

/* ── Presentación ───────────────────────────────────────────────────────────────────────────── */

function notaComponente(componente: ComponentePlanIngreso): string | undefined {
    if (componente.propia || componente.componente === 'internet') {
        return undefined
    }
    return defectoDe(componente.componente)?.falta_cuenta_contador ? `Falta la de ${componente.componente === 'cable' ? 'cable' : 'IPTV'}: va con internet` : undefined
}

function comoSeCobra(concepto: ConceptoCuentaIngreso): string {
    if (!concepto.facturable) {
        return 'No se factura (recibo)'
    }
    return concepto.tipo === 'producto' ? 'Bien' : 'Servicio'
}
</script>

<template>
    <ConfiguracionMarco
        id="cuentas-ingreso"
        :descripcion="`A qué cuenta del libro va lo que cobras · ${nombreEmpresa}`"
    >
        <template #acciones>
            <ContaSelectorEmpresa />
        </template>

        <UAlert
            v-if="enTodas"
            color="info"
            variant="subtle"
            icon="i-lucide-building"
            title="Elige una empresa"
            description="Cada empresa tiene sus cuentas de ingreso, también para los planes que comparten: elige una arriba."
            data-prueba="cuentas-ingreso-elige-empresa"
        />

        <template v-else>
            <UAlert
                color="primary"
                variant="subtle"
                icon="i-lucide-info"
                title="Solo cambia lo que se facture desde ahora."
                description="Lo ya facturado se queda en su cuenta: el libro no se edita. Una nota de crédito de una factura vieja usa la cuenta de esa factura."
                :ui="{ title: 'inline font-semibold', description: 'inline' }"
                data-prueba="aviso-ya-facturado"
            />

            <div class="flex flex-wrap items-center justify-between gap-3">
                <Pestanas
                    v-model="pestana"
                    :items="pestanas"
                    etiqueta="Cuentas de ingreso"
                    class="max-sm:w-full"
                    data-prueba="pestanas-cuentas-ingreso"
                />
                <ULink
                    :to="enlace('/libro?tab=cuentas')"
                    class="inline-flex items-center gap-1.5 text-sm font-medium text-primary max-sm:hidden"
                    data-prueba="ver-plan-cuentas"
                >
                    <UIcon
                        name="i-lucide-network"
                        class="size-4"
                    />
                    Ver el plan de cuentas
                </ULink>
            </div>

            <UAlert
                v-if="!puedeAsignar"
                color="neutral"
                variant="subtle"
                icon="i-lucide-eye"
                title="Solo puedes ver."
                description="Cambiar a qué cuenta va lo que se cobra necesita «Asignar cuentas de ingreso» (libro.asignar_cuentas). Lo tienen admin y contabilidad."
                :ui="{ title: 'inline font-semibold', description: 'inline' }"
                class="border-s-4 border-(--ax-borde)"
                data-prueba="solo-lectura"
            />

            <!-- Error: ninguna cuenta hasta leerlas. -->
            <UAlert
                v-if="problemaResumen || problemaLista"
                color="error"
                variant="subtle"
                icon="i-lucide-circle-x"
                title="No se pudieron leer las cuentas de ingreso."
                :description="`No se muestra ninguna cuenta hasta leerlas: así nadie cambia una cuenta sin ver la que tiene. ${(problemaResumen ?? problemaLista)?.detail ?? ''}`.trim()"
                :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: cargandoResumen || cargandoLista, onClick: recargarTodo }]"
                class="border-s-4 border-error"
                data-prueba="error-cuentas-ingreso"
            />

            <!-- La de siempre -->
            <template v-else-if="pestana === 'siempre'">
                <p class="text-sm text-muted">
                    Lo que no tenga su propia cuenta va a la de siempre de su tipo. Si cambias la de siempre, lo siguen todos los que la usan.
                </p>
                <div
                    v-if="!resumen"
                    class="flex flex-col gap-2"
                    data-prueba="cargando-cuentas-ingreso"
                >
                    <USkeleton
                        v-for="n in 5"
                        :key="n"
                        class="h-14"
                    />
                </div>
                <div
                    v-else
                    class="flex flex-col"
                    data-prueba="lista-defectos"
                >
                    <div class="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] gap-4 border-b border-(--ax-borde) pb-2 text-xs font-semibold uppercase tracking-wide text-muted lg:grid">
                        <span>Qué se cobra</span>
                        <span>Va a la cuenta</span>
                    </div>
                    <div
                        v-for="defecto in resumen.defectos"
                        :key="defecto.clave"
                        class="grid gap-3 border-b border-(--ax-borde) py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] lg:items-center lg:gap-4"
                        :data-defecto="defecto.clave"
                    >
                        <div class="flex min-w-0 items-start gap-3">
                            <span class="pastilla-icono bg-(--ax-panel) text-muted max-lg:hidden">
                                <UIcon
                                    :name="DEFECTOS_INGRESO[defecto.clave].icono"
                                    class="size-4"
                                />
                            </span>
                            <div class="min-w-0">
                                <p class="font-semibold text-highlighted">
                                    {{ DEFECTOS_INGRESO[defecto.clave].titulo }}
                                </p>
                                <p class="text-sm text-muted">
                                    {{ DEFECTOS_INGRESO[defecto.clave].detalle }}
                                </p>
                            </div>
                        </div>
                        <div class="flex min-w-0 flex-col gap-1">
                            <p class="flex min-w-0 items-baseline gap-2">
                                <span class="shrink-0 font-semibold tabular-nums text-primary">{{ defecto.cuenta.codigo }}</span>
                                <span class="font-medium break-words text-highlighted">{{ defecto.cuenta.nombre }}</span>
                            </p>
                            <p class="text-sm text-muted">
                                {{ defecto.falta_cuenta_contador ? 'Hoy va con internet (P-N14)' : textoSiguen(defecto.clave, defecto.siguen) }}
                            </p>
                            <UBadge
                                v-if="defecto.falta_cuenta_contador"
                                label="Falta la cuenta del contador"
                                icon="i-lucide-triangle-alert"
                                color="warning"
                                variant="subtle"
                                class="self-start"
                                data-prueba="falta-cuenta-contador"
                            />
                        </div>
                        <div
                            v-if="puedeAsignar"
                            class="lg:justify-self-end"
                        >
                            <UButton
                                label="Cambiar"
                                icon="i-lucide-pencil"
                                color="neutral"
                                variant="outline"
                                class="rounded-full"
                                :data-cambiar="`defecto-${defecto.clave}`"
                                @click="abrir({ tipo: 'defecto', clave: defecto.clave })"
                            />
                        </div>
                    </div>

                    <p
                        class="flex flex-wrap items-center gap-x-2 gap-y-1 bg-(--ax-panel) px-3 py-2.5 text-sm"
                        data-prueba="fijas-sistema"
                    >
                        <UIcon
                            name="i-lucide-lock"
                            class="size-4"
                        />
                        <span class="font-semibold text-highlighted">Fijas del sistema</span>
                        <span class="text-xs text-muted">· no se cambian aquí: las pide la ley o la contabilidad de Argos</span>
                    </p>
                    <div
                        v-for="fija in resumen.fijas"
                        :key="fija.clave"
                        class="grid gap-1 border-b border-(--ax-borde) py-3 text-muted lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] lg:items-center lg:gap-4"
                        :data-fija="fija.clave"
                    >
                        <p class="flex min-w-0 items-center gap-3">
                            <span class="pastilla-icono bg-(--ax-panel) max-lg:hidden">
                                <UIcon
                                    :name="fijaIngreso(fija.clave, fija.motivo).icono"
                                    class="size-4"
                                />
                            </span>
                            <span class="truncate">{{ fijaIngreso(fija.clave, fija.motivo).titulo }}</span>
                        </p>
                        <p class="text-sm">
                            <template v-if="fija.cuenta">
                                <span class="font-semibold tabular-nums text-default">{{ fija.cuenta.codigo }}</span> {{ fija.cuenta.nombre }}
                            </template>
                            <template v-else>
                                La de la mensualidad de su plan
                            </template>
                        </p>
                    </div>
                </div>
            </template>

            <!-- Planes, conceptos y adicionales -->
            <template v-else-if="lista">
                <div class="flex flex-col gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                        <UInput
                            v-model="busqueda"
                            icon="i-lucide-search"
                            :placeholder="lista.buscar"
                            class="w-full sm:w-64"
                            data-prueba="buscar-cuentas-ingreso"
                        />
                        <Pestanas
                            v-model="filtro"
                            :items="filtrosPropia"
                            etiqueta="Filtrar por cuenta"
                            class="max-sm:w-full"
                            data-prueba="filtro-propia"
                        />
                    </div>
                    <p class="text-xs text-muted">
                        <template v-if="pestana === 'planes'">
                            Los planes son de todas las empresas; esta cuenta es solo de {{ nombreEmpresa }}.
                        </template>
                        <template v-else-if="pestana === 'conceptos'">
                            Los conceptos se crean en <ULink
                                :to="enlace('/configuracion/plantillas-conceptos')"
                                class="text-primary"
                            >Conceptos y adicionales</ULink>.
                        </template>
                        <template v-else>
                            Los adicionales se crean en <ULink
                                :to="enlace('/adicionales')"
                                class="text-primary"
                            >Adicionales</ULink>.
                        </template>
                    </p>
                </div>

                <div
                    v-if="!filasActuales"
                    class="flex flex-col gap-2"
                    data-prueba="cargando-cuentas-ingreso"
                >
                    <USkeleton
                        v-for="n in 5"
                        :key="n"
                        class="h-14"
                    />
                </div>

                <UEmpty
                    v-else-if="!filasActuales.length && vacio"
                    icon="i-lucide-network"
                    :title="vacio.titulo"
                    :description="vacio.texto"
                    variant="naked"
                    class="py-10"
                    data-prueba="vacio-cuentas-ingreso"
                />

                <!-- Planes -->
                <div
                    v-else-if="pestana === 'planes' && planes"
                    class="flex flex-col"
                    data-prueba="lista-planes"
                >
                    <div
                        class="hidden gap-4 border-b border-(--ax-borde) pb-2 text-xs font-semibold uppercase tracking-wide text-muted lg:grid"
                        :class="puedeAsignar ? 'grid-cols-[1.5rem_minmax(7rem,1fr)_7.5rem_4.5rem_minmax(0,1.6fr)_7rem]' : 'grid-cols-[minmax(7rem,1fr)_7.5rem_4.5rem_minmax(0,1.6fr)]'"
                    >
                        <span v-if="puedeAsignar" />
                        <span>Plan</span>
                        <span>Tipo</span>
                        <span>Servicios</span>
                        <span>Va a la cuenta</span>
                    </div>
                    <div
                        v-for="plan in planes"
                        :key="plan.plan_id"
                        class="grid gap-2 border-b border-(--ax-borde) py-3 lg:items-center lg:gap-4"
                        :class="[
                            puedeAsignar ? 'grid-cols-[1.5rem_minmax(0,1fr)_auto] lg:grid-cols-[1.5rem_minmax(7rem,1fr)_7.5rem_4.5rem_minmax(0,1.6fr)_7rem]' : 'lg:grid-cols-[minmax(7rem,1fr)_7.5rem_4.5rem_minmax(0,1.6fr)]',
                            elegidos.has(plan.plan_id) ? 'bg-primary/5' : '',
                        ]"
                        :data-plan="plan.plan_id"
                    >
                        <UCheckbox
                            v-if="puedeAsignar"
                            :model-value="elegidos.has(plan.plan_id)"
                            :aria-label="`Elegir ${plan.nombre}`"
                            class="pt-0.5 lg:pt-0"
                            :data-elegir="plan.plan_id"
                            @update:model-value="valor => alternar(plan.plan_id, valor)"
                        />
                        <div class="min-w-0">
                            <p class="font-semibold break-words text-highlighted">
                                {{ plan.nombre }}
                            </p>
                            <p
                                v-if="!plan.activo"
                                class="text-xs text-muted"
                            >
                                Ya no se vende
                            </p>
                            <p class="flex flex-wrap items-center gap-2 text-xs text-muted lg:hidden">
                                <UBadge
                                    :label="tipoPlanIngreso(plan.tipo_servicio, plan.componentes.map(c => c.componente)).etiqueta"
                                    :icon="tipoPlanIngreso(plan.tipo_servicio, plan.componentes.map(c => c.componente)).icono"
                                    color="neutral"
                                    variant="soft"
                                    size="sm"
                                />
                                {{ plan.servicios.toLocaleString('es-GT') }} servicios
                            </p>
                        </div>
                        <UBadge
                            :label="tipoPlanIngreso(plan.tipo_servicio, plan.componentes.map(c => c.componente)).etiqueta"
                            :icon="tipoPlanIngreso(plan.tipo_servicio, plan.componentes.map(c => c.componente)).icono"
                            :color="plan.componentes.length > 1 ? 'info' : 'neutral'"
                            variant="soft"
                            class="self-center justify-self-start max-lg:hidden"
                        />
                        <span class="text-sm tabular-nums text-muted max-lg:hidden">{{ plan.servicios.toLocaleString('es-GT') }}</span>
                        <div
                            class="flex min-w-0 flex-col gap-2 max-lg:order-last"
                            :class="puedeAsignar ? 'max-lg:col-span-3 max-lg:ps-9' : ''"
                        >
                            <CuentaIngresoCelda
                                v-for="componente in plan.componentes"
                                :key="componente.componente"
                                :cuenta="componente.cuenta"
                                :propia="componente.propia"
                                :actualizado-por="componente.actualizado_por"
                                :actualizado-en="componente.actualizado_en"
                                :nota="notaComponente(componente)"
                                :componente="plan.componentes.length > 1 ? NOMBRE_COMPONENTE[componente.componente] : undefined"
                            />
                        </div>
                        <UButton
                            v-if="puedeAsignar"
                            label="Cambiar"
                            icon="i-lucide-pencil"
                            color="neutral"
                            variant="outline"
                            class="self-start rounded-full lg:self-center lg:justify-self-end"
                            :data-cambiar="`plan-${plan.plan_id}`"
                            @click="abrir({ tipo: 'plan', planes: [plan] })"
                        />
                    </div>
                </div>

                <!-- Conceptos de cargo -->
                <div
                    v-else-if="pestana === 'conceptos' && conceptos"
                    class="flex flex-col"
                    data-prueba="lista-conceptos"
                >
                    <div class="hidden grid-cols-[minmax(0,1.2fr)_10rem_minmax(0,2fr)_7rem] gap-4 border-b border-(--ax-borde) pb-2 text-xs font-semibold uppercase tracking-wide text-muted lg:grid">
                        <span>Concepto</span>
                        <span>Cómo se cobra</span>
                        <span>Va a la cuenta</span>
                    </div>
                    <div
                        v-for="concepto in conceptos"
                        :key="concepto.concepto_id"
                        class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-(--ax-borde) py-3 lg:grid-cols-[minmax(0,1.2fr)_10rem_minmax(0,2fr)_7rem] lg:items-center lg:gap-4"
                        :data-concepto="concepto.concepto_id"
                    >
                        <div class="min-w-0">
                            <p
                                class="truncate font-semibold"
                                :class="concepto.activo ? 'text-highlighted' : 'text-muted line-through'"
                            >
                                {{ concepto.nombre }}
                            </p>
                            <p class="text-xs text-muted lg:hidden">
                                {{ comoSeCobra(concepto) }}
                            </p>
                        </div>
                        <span class="text-sm text-muted max-lg:hidden">{{ comoSeCobra(concepto) }}</span>
                        <div class="min-w-0 max-lg:order-last max-lg:col-span-2">
                            <div
                                v-if="!concepto.facturable"
                                class="flex flex-col gap-0.5 text-sm text-muted"
                                data-prueba="concepto-no-facturable"
                            >
                                <p class="flex items-center gap-2">
                                    <UIcon
                                        name="i-lucide-lock"
                                        class="size-3.5"
                                    />
                                    <span class="font-semibold tabular-nums">{{ concepto.cuenta.codigo }}</span>
                                    <span>{{ concepto.cuenta.nombre }}, fija</span>
                                </p>
                                <p class="text-xs">
                                    No se factura: va a la cuenta interna (B11)
                                </p>
                            </div>
                            <CuentaIngresoCelda
                                v-else
                                :cuenta="concepto.cuenta"
                                :propia="concepto.propia"
                                :actualizado-por="concepto.actualizado_por"
                                :actualizado-en="concepto.actualizado_en"
                            />
                        </div>
                        <UButton
                            v-if="puedeAsignar && concepto.facturable"
                            label="Cambiar"
                            icon="i-lucide-pencil"
                            color="neutral"
                            variant="outline"
                            class="self-start rounded-full lg:self-center lg:justify-self-end"
                            :data-cambiar="`concepto-${concepto.concepto_id}`"
                            @click="abrir({ tipo: 'concepto', concepto })"
                        />
                    </div>
                </div>

                <!-- Adicionales -->
                <div
                    v-else-if="pestana === 'adicionales' && adicionales"
                    class="flex flex-col"
                    data-prueba="lista-adicionales"
                >
                    <div class="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_7rem] gap-4 border-b border-(--ax-borde) pb-2 text-xs font-semibold uppercase tracking-wide text-muted lg:grid">
                        <span>Adicional</span>
                        <span>Va a la cuenta</span>
                    </div>
                    <div
                        v-for="adicional in adicionales"
                        :key="adicional.adicional_id"
                        class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-(--ax-borde) py-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_7rem] lg:items-center lg:gap-4"
                        :data-adicional="adicional.adicional_id"
                    >
                        <div class="min-w-0">
                            <p
                                class="truncate font-semibold"
                                :class="adicional.activo ? 'text-highlighted' : 'text-muted line-through'"
                            >
                                {{ adicional.nombre }}
                            </p>
                            <p class="text-xs text-muted">
                                {{ adicional.codigo }}
                            </p>
                        </div>
                        <div class="min-w-0 max-lg:order-last max-lg:col-span-2">
                            <CuentaIngresoCelda
                                :cuenta="adicional.cuenta"
                                :propia="adicional.propia"
                                :actualizado-por="adicional.actualizado_por"
                                :actualizado-en="adicional.actualizado_en"
                            />
                        </div>
                        <UButton
                            v-if="puedeAsignar"
                            label="Cambiar"
                            icon="i-lucide-pencil"
                            color="neutral"
                            variant="outline"
                            class="self-start rounded-full lg:self-center lg:justify-self-end"
                            :data-cambiar="`adicional-${adicional.adicional_id}`"
                            @click="abrir({ tipo: 'adicional', adicional })"
                        />
                    </div>
                </div>

                <UButton
                    v-if="siguiente && filasActuales?.length"
                    label="Cargar más"
                    icon="i-lucide-chevrons-down"
                    color="neutral"
                    variant="outline"
                    class="self-center"
                    :loading="cargandoMas"
                    data-prueba="cargar-mas"
                    @click="cargarMas"
                />
            </template>
        </template>

        <CuentaIngresoModal
            v-if="modal && empresaId !== null"
            v-model:open="modalAbierto"
            :titulo="modal.titulo"
            :detalle="modal.detalle"
            :ambito="modal.ambito"
            :alcance="modal.alcance"
            :destinos="modal.destinos"
            :empresa-id="empresaId"
            :empresa-nombre="nombreEmpresa"
            :otra-cuenta="otraCuenta"
            :guardar="guardarModal"
            @conflicto="alConflicto"
        />
    </ConfiguracionMarco>
</template>
