<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormError, FormSubmitEvent, SelectItem, SelectMenuItem, TabsItem } from '@nuxt/ui'
import Decimal from 'decimal.js'
import * as z from 'zod'

/**
 * Anticipos a proveedores (B8, tableros ContaB8Anticipos y ContaB8AnticiposMovil): lo que se le pagó a
 * un proveedor antes de su factura, lo aplicado y lo que falta. Vista rápida con sus aplicaciones
 * («Deshacer» con motivo), «Pagar por adelantado» (banco o cuenta bancaria; «Caja» apagado por la
 * decisión 5 del PM), «Aplicar a compras» y «Anular anticipo» (con motivo, solo sin aplicaciones).
 * En el teléfono se consulta (decisión 8): pagar y aplicar van solo en la computadora.
 */
const props = withDefaults(defineProps<{
    telefono?: boolean
}>(), {
    telefono: false,
})

const { puede } = usePermisos()
const isla = useIsla()
const hoy = hoyGuatemala()

const puedeAlgo = computed(() => ['compras.registrar_anticipo', 'compras.aplicar_anticipo', 'compras.anular_anticipo', 'compras.anular_aplicacion_anticipo'].some(p => puede(p)))

const filtro = ref<'aplicar' | 'vigentes' | 'anulados' | 'todos'>('aplicar')
const busqueda = ref('')
const itemsFiltro = computed<TabsItem[]>(() => (props.telefono
    ? [{ label: 'Por aplicar', value: 'aplicar' }, { label: 'Todos', value: 'todos' }]
    : [{ label: 'Por aplicar', value: 'aplicar' }, { label: 'Vigentes', value: 'vigentes' }, { label: 'Anulados', value: 'anulados' }, { label: 'Todos', value: 'todos' }]))

const anticipos = shallowRef<AnticipoProveedor[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const cuentas = shallowRef<CuentaBancaria[]>([])

async function cargar() {
    cargando.value = true
    problema.value = null
    const [resultado, rCuentas] = await Promise.all([
        useAnticiposProveedores().listar({}, undefined, 200),
        puede('cuentas_bancarias.ver') && !cuentas.value.length ? useCuentasBancarias().listar() : null,
    ])
    cargando.value = false
    anticipos.value = resultado.ok ? resultado.data.data : null
    problema.value = resultado.ok ? null : resultado.problema
    if (rCuentas?.ok) {
        cuentas.value = rCuentas.data
    }
    if (elegido.value) {
        elegido.value = anticipos.value?.find(a => a.id === elegido.value?.id) ?? null
    }
    else if (!props.telefono) {
        elegido.value = visibles.value[0] ?? null
    }
}

onMounted(cargar)

const visibles = computed(() => (anticipos.value ?? [])
    .filter((a) => {
        switch (filtro.value) {
            case 'aplicar': return a.estado === 'vigente' && new Decimal(a.saldo).gt(0)
            case 'vigentes': return a.estado === 'vigente'
            case 'anulados': return a.estado === 'anulado'
            default: return true
        }
    })
    .filter(a => !busqueda.value.trim() || sinAcentos(a.proveedor_nombre).includes(sinAcentos(busqueda.value))))

const porAplicar = computed(() => {
    const lista = (anticipos.value ?? []).filter(a => a.estado === 'vigente' && new Decimal(a.saldo).gt(0))
    return { monto: lista.reduce((s, a) => s.plus(a.saldo), new Decimal(0)), cantidad: lista.length }
})

const elegido = shallowRef<AnticipoProveedor | null>(null)
const detalleAbierto = computed({
    get: () => props.telefono && elegido.value !== null,
    set: (valor) => {
        if (!valor) {
            elegido.value = null
        }
    },
})

function origen(anticipo: AnticipoProveedor): string {
    return origenAnticipo(anticipo, cuentas.value)
}

/* Anular y deshacer una aplicación (nivel 2, con motivo). */
const aAnular = shallowRef<AnticipoProveedor | null>(null)
const anulando = abiertoMientras(aAnular)
const aDeshacer = shallowRef<{ anticipo: AnticipoProveedor, aplicacion: AplicacionAnticipo } | null>(null)
const deshaciendo = abiertoMientras(aDeshacer)

async function anular(motivo: string, clave: string): Promise<Resultado<AnticipoProveedor>> {
    if (!aAnular.value) {
        return { ok: false, problema: { type: 'about:blank', title: 'Sin anticipo', status: 0 } }
    }
    const r = await useAnticiposProveedores().anular(aAnular.value.id, motivo, clave)
    return r.ok ? r : { ok: false, problema: problemaAnticipo(r.problema) }
}

async function deshacer(motivo: string, clave: string): Promise<Resultado<AnticipoProveedor>> {
    if (!aDeshacer.value) {
        return { ok: false, problema: { type: 'about:blank', title: 'Sin aplicación', status: 0 } }
    }
    const r = await useAnticiposProveedores().anularAplicacion(aDeshacer.value.aplicacion.id, motivo, clave)
    return r.ok ? r : { ok: false, problema: problemaAnticipo(r.problema) }
}

function alAnular(anticipo: AnticipoProveedor) {
    isla.avisarHecho(`Anticipo a ${anticipo.proveedor_nombre} anulado · ${formatearQuetzales(anticipo.monto)} volvieron al banco`)
    elegido.value = anticipo
    void cargar()
}

function alDeshacer(anticipo: AnticipoProveedor) {
    isla.avisarHecho(`Aplicación deshecha · el anticipo tiene ${formatearQuetzales(anticipo.saldo)} por aplicar`)
    elegido.value = anticipo
    void cargar()
}

function acciones(anticipo: AnticipoProveedor): AccionFila[] {
    const lista: AccionFila[] = []
    if (anticipo.estado === 'vigente' && new Decimal(anticipo.saldo).gt(0) && puede('compras.aplicar_anticipo') && !props.telefono) {
        lista.push({ etiqueta: 'Aplicar a compras', icono: 'i-lucide-arrow-right-to-line', descripcion: `${formatearQuetzales(anticipo.saldo)} por aplicar`, alElegir: () => abrirAplicar(anticipo) })
    }
    if (anticipo.asiento_id && puede('libro.ver')) {
        lista.push({ etiqueta: 'Ver el asiento', icono: 'i-lucide-book-open', descripcion: `Asiento #${anticipo.asiento_id}`, to: `/libro?asiento=${anticipo.asiento_id}` })
    }
    if (anticipo.estado === 'vigente' && puede('compras.anular_anticipo') && !props.telefono) {
        const vigente = anticipo.aplicaciones.find(a => a.estado === 'vigente')
        lista.push({
            etiqueta: 'Anular anticipo',
            icono: vigente ? 'i-lucide-lock' : 'i-lucide-x',
            color: 'error',
            apagada: !!vigente,
            descripcion: vigente ? `Está aplicado a ${vigente.documento}. Deshaz antes esa aplicación.` : 'El dinero vuelve a la cuenta de donde salió',
            alElegir: vigente ? undefined : () => (aAnular.value = anticipo),
        })
    }
    return lista
}

/* ── Pagar por adelantado ───────────────────────────────────────────────────────────────────── */
const nuevoAbierto = ref(false)
const proveedores = shallowRef<Proveedor[]>([])
const bancosLibro = shallowRef<BancoLibro[]>([])
const problemaCatalogos = ref<Problem | null>(null)
const nuevo = reactive({ proveedor_id: undefined as number | undefined, monto: '', metodo: 'cuenta_bancaria' as 'cuenta_bancaria' | 'banco', cuenta_bancaria_id: undefined as number | undefined, banco_id: undefined as number | undefined, referencia: '', fecha: hoy, descripcion: '' })
const problemaNuevo = ref<Problem | null>(null)
const guardandoNuevo = ref(false)
const formNuevo = useTemplateRef<{ setErrors: (e: FormError[]) => void }>('formNuevo')
let claveNuevo = nuevaClaveIdempotencia()

const esquemaNuevo = z.object({
    proveedor_id: z.number({ message: 'Elige el proveedor' }).int().positive('Elige el proveedor'),
    monto: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Escribe el monto con hasta 2 decimales').refine(v => new Decimal(v || '0').gt(0), 'Mayor que cero'),
    metodo: z.enum(['cuenta_bancaria', 'banco']),
    cuenta_bancaria_id: z.number().int().positive().optional(),
    banco_id: z.number().int().positive().optional(),
    referencia: z.string().trim().max(100, 'Máximo 100 caracteres'),
    fecha: z.string().refine(v => !v || v <= hoy, 'Hoy o antes'),
    descripcion: z.string().trim().max(500, 'Máximo 500 caracteres'),
}).superRefine((d, ctx) => {
    if (d.metodo === 'cuenta_bancaria' && !d.cuenta_bancaria_id) {
        ctx.addIssue({ code: 'custom', path: ['cuenta_bancaria_id'], message: 'Elige la cuenta bancaria' })
    }
    if (d.metodo === 'banco' && !d.banco_id) {
        ctx.addIssue({ code: 'custom', path: ['banco_id'], message: 'Elige el banco' })
    }
})

const itemsProveedor = computed<SelectMenuItem[]>(() => proveedores.value.filter(p => p.activo).map(p => ({ label: p.nombre, value: p.id, description: `NIT ${p.nit}` })))
const proveedorNuevo = computed(() => proveedores.value.find(p => p.id === nuevo.proveedor_id) ?? null)
const itemsCuenta = computed<SelectItem[]>(() => cuentas.value
    .filter(c => c.activa && c.moneda === 'GTQ' && (!proveedorNuevo.value || c.empresa_id === proveedorNuevo.value.empresa_id))
    .map(c => ({ label: `${c.banco_nombre} · ${c.numero} · ${c.alias}`, value: c.id })))
const itemsBanco = computed<SelectItem[]>(() => bancosLibro.value.map(b => ({ label: b.nombre, value: b.id, description: `${b.cuenta_codigo} · ${b.cuenta_nombre}` })))
const montoNuevo = computed(() => (/^\d{1,12}(\.\d{1,2})?$/.test(nuevo.monto.trim()) ? new Decimal(nuevo.monto) : null))

async function abrirNuevo() {
    Object.assign(nuevo, { proveedor_id: undefined, monto: '', metodo: 'cuenta_bancaria', cuenta_bancaria_id: undefined, banco_id: undefined, referencia: '', fecha: hoy, descripcion: '' })
    problemaNuevo.value = null
    claveNuevo = nuevaClaveIdempotencia()
    nuevoAbierto.value = true
    const [rProv, rBancos] = await Promise.all([
        puede('proveedores.ver') ? useProveedores().listar({ activo: true, limit: 200 }) : null,
        puede('egresos.ver') ? useLibro().bancos() : null,
    ])
    proveedores.value = rProv?.ok ? rProv.data.data : []
    bancosLibro.value = rBancos?.ok ? rBancos.data : []
    problemaCatalogos.value = (rProv && !rProv.ok ? rProv.problema : null) ?? (rBancos && !rBancos.ok ? rBancos.problema : null)
}

async function pagarAdelantado(evento: FormSubmitEvent<z.output<typeof esquemaNuevo>>) {
    const d = evento.data
    guardandoNuevo.value = true
    problemaNuevo.value = null
    const r = await useAnticiposProveedores().registrar({
        proveedor_id: d.proveedor_id,
        monto: new Decimal(d.monto).toFixed(2),
        metodo: d.metodo,
        cuenta_bancaria_id: d.metodo === 'cuenta_bancaria' ? (d.cuenta_bancaria_id ?? null) : null,
        banco_id: d.metodo === 'banco' ? (d.banco_id ?? null) : null,
        fecha: d.fecha || null,
        referencia: d.referencia || null,
        descripcion: d.descripcion || null,
    }, claveNuevo)
    guardandoNuevo.value = false
    if (!r.ok) {
        problemaNuevo.value = { ...r.problema, title: 'No se guardó nada.', detail: r.problema.detail ?? 'Corrige lo marcado y vuelve a intentar.' }
        formNuevo.value?.setErrors(erroresDeFormulario(r.problema))
        return
    }
    nuevoAbierto.value = false
    isla.avisarHecho(`Anticipo a ${r.data.proveedor_nombre} registrado · ${formatearQuetzales(r.data.monto)} por aplicar`)
    elegido.value = r.data
    filtro.value = 'aplicar'
    void cargar()
}

/* ── Aplicar a compras ──────────────────────────────────────────────────────────────────────── */
const aAplicar = shallowRef<AnticipoProveedor | null>(null)
const aplicarAbierto = abiertoMientras(aAplicar)
const compras = shallowRef<Compra[] | null>(null)
const problemaCompras = ref<Problem | null>(null)
const marcadas = ref<number[]>([])
const montoAplicar = ref('')
const fechaAplicar = ref(hoy)
const problemaAplicar = ref<Problem | null>(null)
const aplicando = ref(false)
let claveAplicar = nuevaClaveIdempotencia()

async function abrirAplicar(anticipo: AnticipoProveedor) {
    aAplicar.value = anticipo
    compras.value = null
    problemaCompras.value = null
    problemaAplicar.value = null
    marcadas.value = []
    montoAplicar.value = new Decimal(anticipo.saldo).toFixed(2)
    fechaAplicar.value = hoy
    claveAplicar = nuevaClaveIdempotencia()
    const r = await useCompras().listar({ proveedor_id: anticipo.proveedor_id, pendientes: true, estado: 'vigente', limit: 100 })
    compras.value = r.ok ? r.data.data.filter(c => new Decimal(c.saldo).gt(0)).sort((a, b) => a.fecha.localeCompare(b.fecha)) : null
    problemaCompras.value = r.ok ? null : r.problema
    if (compras.value?.[0]) {
        marcadas.value = [compras.value[0].id]
    }
}

function documento(compra: Compra): string {
    return `${compra.tipo_documento} ${compra.serie ? `${compra.serie}-` : ''}${compra.numero}`
}

/** Cuánto le toca a cada compra: primero las marcadas en ese orden, luego la más vieja (como la API). */
const reparto = computed(() => {
    const lista = compras.value ?? []
    const orden = [...marcadas.value.map(id => lista.find(c => c.id === id)).filter((c): c is Compra => !!c), ...lista.filter(c => !marcadas.value.includes(c.id))]
    let resto = /^\d{1,12}(\.\d{1,2})?$/.test(montoAplicar.value.trim()) ? Decimal.min(montoAplicar.value, aAplicar.value?.saldo ?? '0') : new Decimal(0)
    const mapa = new Map<number, Decimal>()
    for (const c of orden) {
        if (resto.lte(0)) {
            break
        }
        const parte = Decimal.min(resto, c.saldo)
        mapa.set(c.id, parte)
        resto = resto.minus(parte)
    }
    return mapa
})
const totalAplicar = computed(() => [...reparto.value.values()].reduce((s, v) => s.plus(v), new Decimal(0)))
const totalPosible = computed(() => Decimal.min(aAplicar.value?.saldo ?? '0', (compras.value ?? []).reduce((s, c) => s.plus(c.saldo), new Decimal(0))))

function alternar(id: number, valor: boolean | 'indeterminate') {
    marcadas.value = valor === true ? [...marcadas.value.filter(m => m !== id), id] : marcadas.value.filter(m => m !== id)
}

async function aplicar() {
    if (!aAplicar.value || totalAplicar.value.lte(0)) {
        return
    }
    aplicando.value = true
    problemaAplicar.value = null
    const r = await useAnticiposProveedores().aplicar(aAplicar.value.id, { monto: totalAplicar.value.toFixed(2), compras: marcadas.value, fecha: fechaAplicar.value || null }, claveAplicar)
    aplicando.value = false
    if (!r.ok) {
        problemaAplicar.value = problemaAnticipo(r.problema)
        return
    }
    const nuevas = r.data.aplicaciones.filter(a => a.estado === 'vigente' && !(aAplicar.value?.aplicaciones ?? []).some(x => x.id === a.id))
    const aplicado = totalAplicar.value
    aAplicar.value = null
    isla.avisarHecho(`Anticipo aplicado · ${formatearQuetzales(aplicado)}${nuevas[0] ? ` a ${nuevas[0].documento}` : ''}`, {
        accion: nuevas[0] && puede('compras.ver') ? { etiqueta: 'Ver la compra', to: `/compras/${nuevas[0].compra_id}` } : undefined,
    })
    elegido.value = r.data
    void cargar()
}

defineExpose({ abrirNuevo })
</script>

<template>
    <section
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        aria-label="Anticipos a proveedores"
        data-prueba="anticipos"
    >
        <div class="flex flex-wrap items-center gap-2.5 px-3 pt-3 sm:px-4">
            <UTabs
                v-model="filtro"
                :items="itemsFiltro"
                :content="false"
                size="xs"
                :class="telefono ? 'w-full' : ''"
                :ui="{ trigger: telefono ? 'flex-1' : '' }"
                aria-label="Anticipos por aplicar, vigentes, anulados o todos"
                data-prueba="filtro-anticipos"
            />
            <UInput
                v-if="!telefono"
                v-model="busqueda"
                icon="i-lucide-search"
                placeholder="Proveedor…"
                aria-label="Buscar proveedor"
                class="w-full sm:w-64"
                :ui="{ base: 'rounded-full' }"
            />
            <span class="flex-1" />
            <span
                v-if="anticipos && !telefono"
                class="text-xs text-muted"
            >Por aplicar: <strong class="tabular-nums text-highlighted">{{ formatearQuetzales(porAplicar.monto) }}</strong> en {{ porAplicar.cantidad }} {{ porAplicar.cantidad === 1 ? 'anticipo' : 'anticipos' }}</span>
            <UButton
                v-if="!telefono && puede('compras.registrar_anticipo')"
                label="Pagar por adelantado"
                icon="i-lucide-clock-arrow-up"
                size="sm"
                class="rounded-full"
                data-prueba="pagar-adelantado"
                @click="abrirNuevo"
            />
        </div>

        <UAlert
            v-if="!puedeAlgo"
            class="mx-3 mt-3 sm:mx-4"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            description="Registrar, aplicar o anular anticipos necesita los permisos de compras («Registrar anticipo», «Aplicar anticipo», «Anular anticipo», «Deshacer aplicación»)."
        />

        <div
            v-if="problema"
            class="p-3 sm:p-4"
        >
            <ProblemaAlerta
                :problema="{ ...problema, title: 'No se pudieron leer los anticipos.', detail: `${problema.detail ?? problema.title}. No se muestra ningún saldo hasta leerlos.` }"
                :reintentar="cargar"
                :reintentando="cargando"
            />
        </div>
        <div
            v-else-if="!anticipos"
            class="flex flex-col gap-2 p-3 sm:p-4"
            aria-busy="true"
        >
            <USkeleton
                v-for="n in 5"
                :key="n"
                class="h-10 w-full"
            />
        </div>
        <template v-else>
            <ContaKpi
                v-if="telefono"
                class="mx-3 mt-3"
                titulo="Por aplicar"
                icono="i-lucide-clock-arrow-up"
                :valor="formatearQuetzales(porAplicar.monto)"
                :detalle="`${porAplicar.cantidad} ${porAplicar.cantidad === 1 ? 'anticipo' : 'anticipos'}`"
            />
            <UEmpty
                v-if="!visibles.length"
                class="py-10"
                icon="i-lucide-clock-arrow-up"
                title="No hay pagos por adelantado"
                description="Cuando le pagues a un proveedor antes de que llegue su factura, regístralo aquí. Al llegar la compra, se aplica el anticipo."
                variant="naked"
                data-prueba="anticipos-vacio"
            />
            <div
                v-else
                class="mt-3 flex min-h-0 flex-1"
            >
                <div
                    role="table"
                    aria-label="Anticipos"
                    class="flex min-h-0 min-w-0 flex-1 flex-col"
                >
                    <div
                        role="row"
                        class="hidden grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1.1fr)_6.5rem_6.5rem_7.5rem_2rem] gap-x-4 border-y border-(--ax-borde) bg-(--ax-cabecera-tabla) px-4 py-2 text-xs font-semibold text-muted uppercase lg:grid"
                    >
                        <span role="columnheader">Fecha</span>
                        <span role="columnheader">Proveedor</span>
                        <span role="columnheader">De dónde salió</span>
                        <span
                            role="columnheader"
                            class="text-end"
                        >Monto</span>
                        <span
                            role="columnheader"
                            class="text-end"
                        >Por aplicar</span>
                        <span role="columnheader">Estado</span>
                        <span role="columnheader"><span class="sr-only">Acciones</span></span>
                    </div>
                    <ul
                        role="rowgroup"
                        class="min-h-0 flex-1 divide-y divide-(--ax-borde) overflow-y-auto max-lg:mx-3 max-lg:rounded-2xl max-lg:ring max-lg:ring-(--ax-borde)"
                        data-prueba="anticipos-filas"
                    >
                        <li
                            v-for="a in visibles"
                            :key="a.id"
                            role="row"
                            class="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 lg:grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1.1fr)_6.5rem_6.5rem_7.5rem_2rem]"
                            :class="[a.estado === 'anulado' ? 'bg-(--ax-panel)' : '', elegido?.id === a.id && !telefono ? 'shadow-[inset_3px_0_0_var(--ui-primary)]' : '']"
                            :data-anticipo="a.id"
                            @click="elegido = a"
                        >
                            <span
                                role="cell"
                                class="hidden text-sm lg:block"
                            >{{ formatearFechaCorta(a.fecha) }}</span>
                            <span
                                role="cell"
                                class="min-w-0"
                            >
                                <span
                                    class="block truncate font-semibold"
                                    :class="a.estado === 'anulado' ? 'text-dimmed line-through' : 'text-highlighted'"
                                >{{ a.proveedor_nombre }}</span>
                                <span class="block truncate text-xs text-muted max-lg:hidden">{{ a.descripcion ?? '—' }}</span>
                            </span>
                            <span
                                role="cell"
                                class="min-w-0 max-lg:hidden"
                            >
                                <span class="block truncate text-sm">{{ origen(a) }}</span>
                                <span class="block font-mono text-xs text-muted">{{ a.referencia ?? '—' }}</span>
                            </span>
                            <span
                                role="cell"
                                class="text-end font-bold tabular-nums"
                                :class="a.estado === 'anulado' ? 'text-dimmed line-through' : 'text-highlighted'"
                            >{{ formatearQuetzales(a.monto) }}</span>
                            <span
                                role="cell"
                                class="text-end font-bold tabular-nums max-lg:hidden"
                            >{{ new Decimal(a.saldo).gt(0) ? formatearQuetzales(a.saldo) : '—' }}</span>
                            <span
                                role="cell"
                                class="col-span-2 flex flex-wrap items-center gap-x-2 lg:col-span-1"
                            >
                                <UBadge
                                    :label="estadoAnticipo(a).etiqueta"
                                    :icon="estadoAnticipo(a).icono"
                                    :color="estadoAnticipo(a).color"
                                    variant="soft"
                                    class="rounded-full"
                                />
                                <span class="text-xs text-muted lg:hidden">{{ formatearFechaCorta(a.fecha) }} · por aplicar {{ formatearQuetzales(a.saldo) }}</span>
                            </span>
                            <span
                                role="cell"
                                class="text-end max-lg:hidden"
                                @click.stop
                            >
                                <ContaMenuFila
                                    :acciones="acciones(a)"
                                    :nombre="`Anticipo a ${a.proveedor_nombre}`"
                                />
                            </span>
                        </li>
                    </ul>
                </div>

                <!-- Vista rápida (escritorio). -->
                <aside
                    v-if="elegido && !telefono"
                    class="flex w-[21rem] shrink-0 flex-col border-l border-(--ax-borde)"
                    aria-label="Detalle del anticipo"
                    data-prueba="anticipo-vista-rapida"
                >
                    <AnticipoDetalle
                        :anticipo="elegido"
                        :origen="origen(elegido)"
                        :puede-deshacer="puede('compras.anular_aplicacion_anticipo')"
                        @cerrar="elegido = null"
                        @deshacer="(aplicacion) => elegido && (aDeshacer = { anticipo: elegido, aplicacion })"
                    />
                    <div class="flex items-center gap-2 border-t border-(--ax-borde) p-3">
                        <UDropdownMenu
                            v-if="acciones(elegido).length"
                            :items="[acciones(elegido).filter(x => x.etiqueta !== 'Aplicar a compras').map(x => ({ label: x.etiqueta, icon: x.icono, to: x.to, color: x.apagada ? undefined : x.color, disabled: x.apagada, description: x.descripcion, onSelect: x.alElegir }))]"
                            :content="{ align: 'start' }"
                            :ui="{ content: 'max-w-80', itemDescription: 'whitespace-normal' }"
                        >
                            <UButton
                                label="Más"
                                icon="i-lucide-ellipsis"
                                color="neutral"
                                variant="outline"
                                size="sm"
                            />
                        </UDropdownMenu>
                        <span class="flex-1" />
                        <UButton
                            v-if="elegido.estado === 'vigente' && new Decimal(elegido.saldo).gt(0) && puede('compras.aplicar_anticipo')"
                            label="Aplicar a compras"
                            icon="i-lucide-arrow-right-to-line"
                            size="sm"
                            data-prueba="aplicar-anticipo"
                            @click="abrirAplicar(elegido)"
                        />
                    </div>
                </aside>
            </div>
        </template>

        <p
            v-if="!telefono"
            class="mt-auto flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted"
        >
            <UIcon
                name="i-lucide-info"
                class="size-4 shrink-0"
            />
            Un anticipo se anula solo si no está aplicado a ninguna compra. El dinero vuelve a la cuenta de donde salió con un reverso de hoy.
        </p>

        <!-- Teléfono: detalle a pantalla completa (solo consulta). -->
        <UModal
            v-model:open="detalleAbierto"
            fullscreen
            :title="elegido ? `Anticipo a ${elegido.proveedor_nombre}` : 'Anticipo'"
        >
            <template #content>
                <AnticipoDetalle
                    v-if="elegido"
                    :anticipo="elegido"
                    :origen="origen(elegido)"
                    :puede-deshacer="false"
                    @cerrar="elegido = null"
                />
            </template>
        </UModal>

        <AccionMotivoModal
            v-model:open="anulando"
            :titulo="`¿Anular el anticipo a ${aAnular?.proveedor_nombre ?? ''}?`"
            :efecto="aAnular ? `Los ${formatearQuetzales(aAnular.monto)} vuelven a ${origen(aAnular)} con un reverso de hoy. El anticipo queda anulado en la lista; no se borra.` : ''"
            confirmar="Anular anticipo"
            icono="i-lucide-x"
            :resumen="aAnular ? [{ etiqueta: 'Monto', valor: formatearQuetzales(aAnular.monto) }, { etiqueta: 'Salió de', valor: `${origen(aAnular)}${aAnular.referencia ? ` · ${aAnular.referencia}` : ''}` }, { etiqueta: 'Fecha', valor: formatearDiaMes(aAnular.fecha) }] : []"
            placeholder="Ej.: el proveedor nunca cobró el cheque"
            :ejecutar="anular"
            @hecho="alAnular"
        />
        <AccionMotivoModal
            v-model:open="deshaciendo"
            :titulo="`¿Deshacer la aplicación a ${aDeshacer?.aplicacion.documento ?? ''}?`"
            :efecto="aDeshacer ? `La compra vuelve a deber ${formatearQuetzales(aDeshacer.aplicacion.monto)} y el anticipo recupera ese saldo (quedaría con ${formatearQuetzales(new Decimal(aDeshacer.anticipo.saldo).plus(aDeshacer.aplicacion.monto))} por aplicar). En el libro queda un reverso de hoy.` : ''"
            confirmar="Deshacer aplicación"
            icono="i-lucide-undo-2"
            color="warning"
            :resumen="aDeshacer ? [{ etiqueta: 'Aplicado', valor: formatearQuetzales(aDeshacer.aplicacion.monto) }, { etiqueta: 'Compra', valor: `${aDeshacer.aplicacion.documento} · ${formatearFechaCorta(aDeshacer.aplicacion.fecha)}` }, { etiqueta: 'Anticipo', valor: `${aDeshacer.anticipo.proveedor_nombre} · ${formatearFechaCorta(aDeshacer.anticipo.fecha)}` }] : []"
            placeholder="Ej.: se aplicó a la factura equivocada"
            :ejecutar="deshacer"
            @hecho="alDeshacer"
        />

        <!-- Pagar por adelantado (computadora). -->
        <USlideover
            v-model:open="nuevoAbierto"
            title="Pagar por adelantado"
            description="Sale del banco: banco o cuenta bancaria."
            :ui="{ content: 'max-w-[520px]' }"
        >
            <template #title>
                <ModalTitulo
                    texto="Pagar por adelantado"
                    icono="i-lucide-clock-arrow-up"
                    tipo="info"
                />
            </template>
            <template #body>
                <UForm
                    id="form-anticipo"
                    ref="formNuevo"
                    :schema="esquemaNuevo"
                    :state="nuevo"
                    class="flex flex-col gap-4"
                    @submit="pagarAdelantado"
                >
                    <UAlert
                        v-if="problemaNuevo"
                        color="error"
                        variant="subtle"
                        icon="i-lucide-circle-x"
                        :title="problemaNuevo.title"
                        :description="problemaNuevo.detail"
                    />
                    <ProblemaAlerta
                        v-if="problemaCatalogos"
                        :problema="problemaCatalogos"
                        :reintentar="abrirNuevo"
                    />
                    <UFormField
                        label="Proveedor"
                        name="proveedor_id"
                        required
                    >
                        <USelectMenu
                            v-model="nuevo.proveedor_id"
                            :items="itemsProveedor"
                            value-key="value"
                            icon="i-lucide-search"
                            placeholder="Busca el proveedor"
                            class="w-full"
                            data-prueba="anticipo-proveedor"
                        />
                    </UFormField>
                    <UFormField
                        label="Monto"
                        name="monto"
                        required
                    >
                        <UInput
                            v-model="nuevo.monto"
                            inputmode="decimal"
                            size="xl"
                            class="w-full"
                            :ui="{ base: 'text-xl font-bold tabular-nums' }"
                            data-prueba="anticipo-monto"
                        >
                            <template #leading>
                                <span class="text-lg font-bold text-muted">Q</span>
                            </template>
                        </UInput>
                    </UFormField>
                    <UFormField
                        label="De dónde sale el dinero"
                        name="metodo"
                        required
                    >
                        <URadioGroup
                            v-model="nuevo.metodo"
                            :items="[
                                { label: 'Cuenta bancaria', value: 'cuenta_bancaria', description: 'Transferencia o cheque de una cuenta propia' },
                                { label: 'Banco del libro', value: 'banco', description: 'Una cuenta de banco sin número registrado' },
                                { label: 'Caja', value: 'caja', description: 'Apagado: el cajero no paga gastos de su caja', disabled: true },
                            ]"
                            variant="card"
                            orientation="horizontal"
                            :ui="{ fieldset: 'grid gap-2 sm:grid-cols-3', item: 'items-start' }"
                            data-prueba="anticipo-origen"
                        />
                    </UFormField>
                    <UFormField
                        v-if="nuevo.metodo === 'cuenta_bancaria'"
                        label="Cuenta bancaria"
                        name="cuenta_bancaria_id"
                        required
                        help="De la misma empresa que el proveedor."
                    >
                        <USelect
                            v-model="nuevo.cuenta_bancaria_id"
                            :items="itemsCuenta"
                            icon="i-lucide-landmark"
                            placeholder="Elige la cuenta"
                            class="w-full"
                            data-prueba="anticipo-cuenta"
                        />
                    </UFormField>
                    <UFormField
                        v-else
                        label="Banco del libro"
                        name="banco_id"
                        required
                    >
                        <USelect
                            v-model="nuevo.banco_id"
                            :items="itemsBanco"
                            icon="i-lucide-book-open"
                            placeholder="Elige el banco"
                            class="w-full"
                        />
                    </UFormField>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Cheque o transferencia"
                            name="referencia"
                        >
                            <UInput
                                v-model="nuevo.referencia"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Fecha"
                            name="fecha"
                            help="Hoy o antes."
                        >
                            <CampoFecha
                                v-model="nuevo.fecha"
                                :max="hoy"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                    <UFormField
                        label="Descripción"
                        name="descripcion"
                    >
                        <UInput
                            v-model="nuevo.descripcion"
                            class="w-full"
                            placeholder="Ej.: adelanto del alquiler de postes de enero a marzo"
                        />
                    </UFormField>
                    <p class="rounded-xl bg-(--ax-panel) px-3 py-2.5 text-sm text-muted">
                        Queda como dinero a favor de la empresa con {{ proveedorNuevo?.nombre ?? 'el proveedor' }}. Cuando llegue su factura, la aplicas desde aquí o desde la compra.
                    </p>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full items-center gap-2">
                    <span class="flex-1 truncate text-sm text-muted">{{ nuevo.referencia || '—' }}</span>
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        @click="nuevoAbierto = false"
                    />
                    <UButton
                        type="submit"
                        form="form-anticipo"
                        :label="`Pagar ${montoNuevo ? formatearQuetzales(montoNuevo) : ''}`.trim()"
                        icon="i-lucide-clock-arrow-up"
                        :loading="guardandoNuevo"
                        data-prueba="anticipo-pagar"
                    />
                </div>
            </template>
        </USlideover>

        <!-- Aplicar a compras (computadora). -->
        <USlideover
            v-model:open="aplicarAbierto"
            title="Aplicar a compras"
            :description="aAplicar ? `${aAplicar.proveedor_nombre} · anticipo ${aAplicar.referencia ?? formatearFechaCorta(aAplicar.fecha)}` : undefined"
            :ui="{ content: 'max-w-[520px]' }"
        >
            <template #title>
                <ModalTitulo
                    texto="Aplicar a compras"
                    icono="i-lucide-arrow-right-to-line"
                    tipo="info"
                />
            </template>
            <template #body>
                <div
                    v-if="aAplicar"
                    class="flex flex-col gap-4"
                    data-prueba="aplicar-panel"
                >
                    <ProblemaAlerta
                        v-if="problemaCompras"
                        :problema="problemaCompras"
                        :reintentar="() => aAplicar && abrirAplicar(aAplicar)"
                    />
                    <USkeleton
                        v-else-if="!compras"
                        class="h-32 w-full"
                    />
                    <UEmpty
                        v-else-if="!compras.length"
                        icon="i-lucide-receipt"
                        :title="`${aAplicar.proveedor_nombre} no tiene compras por pagar`"
                        description="Registra primero su factura en Compras y gastos. Después vuelve aquí para aplicar el anticipo."
                        :actions="puede('compras.registrar') ? [{ label: 'Registrar su compra', icon: 'i-lucide-plus', color: 'neutral', variant: 'outline', to: '/compras/nueva' }] : []"
                        variant="naked"
                        data-prueba="aplicar-sin-compras"
                    />
                    <template v-else>
                        <UAlert
                            color="info"
                            variant="subtle"
                            icon="i-lucide-clock-arrow-up"
                            :title="`Anticipo del ${formatearFechaCorta(aAplicar.fecha)}: ${formatearQuetzales(aAplicar.saldo)} por aplicar.`"
                            description="Se aplica como un pago a la compra, sin mover dinero."
                        />
                        <p class="text-xs font-semibold tracking-wide text-muted uppercase">
                            Compras de {{ aAplicar.proveedor_nombre }} con saldo
                        </p>
                        <ul class="divide-y divide-(--ax-borde)">
                            <li
                                v-for="c in compras"
                                :key="c.id"
                                class="flex items-center gap-3 py-2.5"
                            >
                                <UCheckbox
                                    :model-value="marcadas.includes(c.id)"
                                    :aria-label="`Aplicar a ${documento(c)}`"
                                    @update:model-value="(v: boolean | 'indeterminate') => alternar(c.id, v)"
                                />
                                <span class="min-w-0 flex-1">
                                    <span class="block font-mono font-semibold">{{ documento(c) }}</span>
                                    <span class="block text-xs text-muted">{{ c.vence_en ? `${c.vence_en < hoy ? 'vencida' : 'vence'} ${formatearFechaCorta(c.vence_en)}` : formatearFechaCorta(c.fecha) }}{{ c.descripcion ? ` · ${c.descripcion}` : '' }}</span>
                                </span>
                                <span class="text-end">
                                    <span class="block font-bold tabular-nums">{{ formatearQuetzales(c.saldo) }}</span>
                                    <span
                                        v-if="reparto.get(c.id)"
                                        class="block text-xs text-info"
                                    >se aplican {{ formatearQuetzales(reparto.get(c.id)) }}</span>
                                </span>
                            </li>
                        </ul>
                        <UFormField
                            label="Cuánto aplicar"
                            help="Primero a las que marcaste, en ese orden; luego a la más vieja."
                        >
                            <div class="flex items-center gap-2">
                                <UInput
                                    v-model="montoAplicar"
                                    inputmode="decimal"
                                    size="xl"
                                    class="flex-1"
                                    :ui="{ base: 'text-xl font-bold tabular-nums' }"
                                    data-prueba="aplicar-monto"
                                >
                                    <template #leading>
                                        <span class="text-lg font-bold text-muted">Q</span>
                                    </template>
                                </UInput>
                                <UButton
                                    label="Todo lo posible"
                                    color="neutral"
                                    variant="outline"
                                    size="sm"
                                    @click="montoAplicar = totalPosible.toFixed(2)"
                                />
                            </div>
                        </UFormField>
                        <UFormField
                            label="Fecha de la aplicación"
                            help="No antes del anticipo ni de la compra."
                        >
                            <CampoFecha
                                v-model="fechaAplicar"
                                :max="hoy"
                                class="w-full"
                            />
                        </UFormField>
                        <ConfirmacionResumen
                            :filas="[
                                { etiqueta: 'Le queda al anticipo', valor: formatearQuetzales(new Decimal(aAplicar.saldo).minus(totalAplicar)) },
                                ...[...reparto.entries()].slice(0, 1).map(([id, parte]) => {
                                    const c = compras?.find(x => x.id === id)
                                    return { etiqueta: `${c ? documento(c) : 'La compra'} queda debiendo`, valor: formatearQuetzales(new Decimal(c?.saldo ?? '0').minus(parte)) }
                                }),
                            ]"
                        />
                        <UAlert
                            v-if="problemaAplicar"
                            color="error"
                            variant="subtle"
                            icon="i-lucide-circle-x"
                            :title="problemaAplicar.title"
                            :description="problemaAplicar.detail"
                        />
                    </template>
                </div>
            </template>
            <template #footer>
                <div class="flex w-full items-center gap-2">
                    <span class="flex-1 text-sm text-muted">{{ reparto.size }} {{ reparto.size === 1 ? 'compra' : 'compras' }} · {{ formatearQuetzales(totalAplicar) }}</span>
                    <UButton
                        :label="compras?.length ? 'Cancelar' : 'Cerrar'"
                        color="neutral"
                        variant="ghost"
                        @click="aAplicar = null"
                    />
                    <UButton
                        v-if="compras?.length"
                        :label="`Aplicar ${formatearQuetzales(totalAplicar)}`"
                        icon="i-lucide-arrow-right-to-line"
                        :loading="aplicando"
                        :disabled="totalAplicar.lte(0)"
                        data-prueba="aplicar-confirmar"
                        @click="aplicar"
                    />
                </div>
            </template>
        </USlideover>
    </section>
</template>
