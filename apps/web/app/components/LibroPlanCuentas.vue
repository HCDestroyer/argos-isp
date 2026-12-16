<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormError, FormSubmitEvent, SelectItem, TabsItem } from '@nuxt/ui'
import type Decimal from 'decimal.js'
import * as z from 'zod'

/**
 * Plan de cuentas con las subcuentas de gasto e ingreso de la empresa (B7, tableros ContaB7Cuentas y
 * ContaB7CuentasMovil). Las del plan llevan candado («Del plan»); las de la empresa se crean aquí
 * («Nueva subcuenta»: grupo, nombre y «Cómo cuenta para el ISR», obligatorio en gastos y con
 * «Deducible» ya elegido, decisión 4 del PM), se desactivan sin saldo del año (nivel 1, motivo
 * opcional) y se reactivan sin confirmar, con «Deshacer» en la isla. «Nueva subcuenta» va solo en la
 * computadora (decisión 8); en el teléfono el plan se consulta.
 */
const props = withDefaults(defineProps<{
    cuentas: Cuenta[]
    busqueda?: string
    telefono?: boolean
}>(), {
    busqueda: '',
    telefono: false,
})

const emit = defineEmits<{
    recargar: []
}>()

const { puede, enlace } = usePermisos()
const isla = useIsla()
const { empresas, empresaId } = useEmpresaActiva()
const HOY = hoyGuatemala()

const empresaNombre = computed(() => empresas.value.find(e => e.id === (empresaId.value ?? empresas.value[0]?.id))?.nombre_comercial ?? 'la empresa')
const puedeGestionar = computed(() => puede('libro.crear_cuenta') || puede('libro.desactivar_cuenta') || puede('libro.reactivar_cuenta'))

const alcance = ref<'gi' | 'todo'>('gi')
const estado = ref<'activas' | 'inactivas' | 'todas'>('activas')
const itemsAlcance: TabsItem[] = [{ label: 'Gastos e ingresos', value: 'gi' }, { label: 'Todo el plan', value: 'todo' }]
const itemsEstado = computed<TabsItem[]>(() => (props.telefono
    ? [{ label: 'Activas', value: 'activas' }, { label: 'Inactivas', value: 'inactivas' }]
    : [{ label: 'Activas', value: 'activas' }, { label: 'Inactivas', value: 'inactivas' }, { label: 'Todas', value: 'todas' }]))

/* Saldo del año: balance de comprobación del 1 de enero a hoy (sin el cierre anual). */
const balance = shallowRef<BalanceComprobacion | null>(null)
const problemaSaldos = ref<Problem | null>(null)

async function cargarSaldos() {
    problemaSaldos.value = null
    if (!puede('libro.ver')) {
        return
    }
    const resultado = await useLibro().comprobacion(`${HOY.slice(0, 4)}-01-01`, HOY)
    balance.value = resultado.ok ? resultado.data : null
    problemaSaldos.value = resultado.ok ? null : resultado.problema
}

onMounted(cargarSaldos)

function saldo(cuenta: Cuenta): Decimal | null {
    return saldoDelAnio(balance.value, cuenta.id)
}

const esDeEmpresa = (cuenta: Cuenta) => cuenta.empresa_id !== null && cuenta.empresa_id !== undefined

interface GrupoPlan {
    grupo: Cuenta | null
    cuentas: Cuenta[]
}

/** Grupos con sus cuentas (gastos e ingresos) o todo el plan en orden de código. */
const grupos = computed<GrupoPlan[]>(() => {
    const q = sinAcentos(props.busqueda)
    const pasa = (c: Cuenta) => (estado.value === 'activas' ? c.activa : estado.value === 'inactivas' ? !c.activa : true)
        && (!q || sinAcentos(`${c.codigo} ${c.nombre}`).includes(q))
    if (alcance.value === 'todo') {
        const lista = [...props.cuentas].filter(pasa).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
        return lista.length ? [{ grupo: null, cuentas: lista }] : []
    }
    return gruposConSubcuentas(props.cuentas)
        .map(g => ({ grupo: g, cuentas: props.cuentas.filter(c => c.padre_id === g.id && pasa(c)).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })) }))
        .filter(g => g.cuentas.length || (!q && estado.value !== 'inactivas'))
})

const propias = computed(() => props.cuentas.filter(esDeEmpresa))

/* Nueva subcuenta. */
const crearAbierto = ref(false)
const gruposItems = computed<SelectItem[]>(() => gruposConSubcuentas(props.cuentas).map(g => ({ label: `${g.codigo} · ${g.nombre}`, value: g.id, description: g.tipo === 'gasto' ? 'Gastos' : 'Ingresos' })))
const categoriasItems: SelectItem[] = Object.entries(CATEGORIAS_FISCALES).map(([value, label]) => ({ label, value }))
const formulario = useTemplateRef<{ setErrors: (errores: FormError[]) => void }>('formulario')
const crear = reactive<{ padre_id: number | undefined, nombre: string, categoria_fiscal: CategoriaFiscalCuenta | undefined }>({ padre_id: undefined, nombre: '', categoria_fiscal: 'deducible' })
const problemaCrear = ref<Problem | null>(null)
const creando = ref(false)
let claveCrear = nuevaClaveIdempotencia()

const padreElegido = computed(() => props.cuentas.find(c => c.id === crear.padre_id) ?? null)
const codigoNuevo = computed(() => (padreElegido.value ? siguienteCodigo(props.cuentas, padreElegido.value) : null))

const esquemaCrear = computed(() => z.object({
    padre_id: z.number({ message: 'Elige el grupo' }).int().positive('Elige el grupo'),
    nombre: z.string().trim().min(3, 'Mínimo 3 letras').max(120, 'Máximo 120 caracteres'),
    // Decisión 4 del PM: obligatoria en gastos (la API la deja opcional).
    categoria_fiscal: padreElegido.value?.tipo === 'gasto'
        ? z.enum(Object.keys(CATEGORIAS_FISCALES) as [CategoriaFiscalCuenta, ...CategoriaFiscalCuenta[]], { message: 'Elige cómo cuenta para el ISR' })
        : z.enum(Object.keys(CATEGORIAS_FISCALES) as [CategoriaFiscalCuenta, ...CategoriaFiscalCuenta[]]).optional(),
}))

function abrirCrear(grupo?: Cuenta) {
    crear.padre_id = grupo?.id ?? gruposConSubcuentas(props.cuentas)[0]?.id
    crear.nombre = ''
    crear.categoria_fiscal = 'deducible'
    problemaCrear.value = null
    claveCrear = nuevaClaveIdempotencia()
    crearAbierto.value = true
}

function verPlan() {
    alcance.value = 'gi'
    estado.value = 'activas'
}

async function guardarCuenta(evento: FormSubmitEvent<z.output<typeof esquemaCrear.value>>) {
    const padre = props.cuentas.find(c => c.id === evento.data.padre_id)
    creando.value = true
    problemaCrear.value = null
    const resultado = await useLibro().crearCuenta({
        padre_id: evento.data.padre_id,
        nombre: evento.data.nombre,
        empresa_id: empresaId.value ?? undefined,
        categoria_fiscal: padre?.tipo === 'gasto' ? (evento.data.categoria_fiscal ?? null) : null,
    }, claveCrear)
    creando.value = false
    if (!resultado.ok) {
        problemaCrear.value = problemaCuenta(resultado.problema)
        formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
        return
    }
    crearAbierto.value = false
    isla.avisarHecho(`Subcuenta ${resultado.data.codigo} ${resultado.data.nombre} creada`, {
        accion: { etiqueta: 'Ver en el plan', alElegir: verPlan },
    })
    emit('recargar')
}

/* Desactivar (nivel 1, motivo opcional) y reactivar (sin confirmar, con «Deshacer»). */
const aDesactivar = shallowRef<Cuenta | null>(null)
const desactivando = computed({
    get: () => aDesactivar.value !== null,
    set: (valor) => {
        if (!valor) {
            aDesactivar.value = null
        }
    },
})
const motivoDesactivar = ref('')
const problemaDesactivar = ref<Problem | null>(null)
const enviandoDesactivar = ref(false)
let claveDesactivar = nuevaClaveIdempotencia()

function abrirDesactivar(cuenta: Cuenta) {
    motivoDesactivar.value = ''
    problemaDesactivar.value = null
    claveDesactivar = nuevaClaveIdempotencia()
    aDesactivar.value = cuenta
}

function avisarConflicto(problema: Problem): boolean {
    if (problema.status === 409 && codigoProblema(problema) !== 'cuenta_con_saldo') {
        isla.avisarHecho('No se guardó: otra persona cambió esta cuenta hace un momento.', {
            error: true,
            accion: { etiqueta: 'Volver a cargar', icono: 'i-lucide-rotate-cw', color: 'primario', alElegir: () => emit('recargar') },
        })
        return true
    }
    return false
}

async function desactivar() {
    const cuenta = aDesactivar.value
    if (!cuenta) {
        return
    }
    enviandoDesactivar.value = true
    problemaDesactivar.value = null
    const resultado = await useLibro().desactivarCuenta(cuenta.id, { version: cuenta.version, motivo: motivoDesactivar.value.trim() || null }, claveDesactivar)
    enviandoDesactivar.value = false
    if (!resultado.ok) {
        if (avisarConflicto(resultado.problema)) {
            aDesactivar.value = null
            return
        }
        problemaDesactivar.value = problemaCuenta(resultado.problema)
        return
    }
    aDesactivar.value = null
    isla.avisarHecho(`${resultado.data.codigo} ${resultado.data.nombre} quedó inactiva`)
    emit('recargar')
}

async function reactivar(cuenta: Cuenta) {
    const resultado = await useLibro().reactivarCuenta(cuenta.id, { version: cuenta.version }, nuevaClaveIdempotencia())
    if (!resultado.ok) {
        if (!avisarConflicto(resultado.problema)) {
            isla.avisarHecho(`No se reactivó: ${resultado.problema.detail ?? resultado.problema.title}`, { error: true })
        }
        return
    }
    const activa = resultado.data
    isla.avisarHecho(`${activa.codigo} ${activa.nombre} está activa otra vez`, {
        deshacer: async () => {
            const vuelta = await useLibro().desactivarCuenta(activa.id, { version: activa.version, motivo: 'Deshacer la reactivación' }, nuevaClaveIdempotencia())
            if (!vuelta.ok) {
                avisarConflicto(vuelta.problema)
            }
            emit('recargar')
        },
    })
    emit('recargar')
}

function acciones(cuenta: Cuenta): AccionFila[] {
    if (!esDeEmpresa(cuenta) || props.telefono) {
        return []
    }
    const lista: AccionFila[] = [{ etiqueta: 'Ver sus movimientos', icono: 'i-lucide-book-open', descripcion: `Mayor de ${cuenta.codigo} en ${HOY.slice(0, 4)}`, to: enlace(`/libro?tab=mayor&cuenta=${cuenta.id}`) }]
    if (cuenta.activa && puede('libro.desactivar_cuenta')) {
        const conSaldo = saldo(cuenta)
        const bloqueada = conSaldo === null || !conSaldo.isZero()
        lista.push({
            etiqueta: 'Desactivar',
            icono: bloqueada ? 'i-lucide-lock' : 'i-lucide-pause',
            color: 'error',
            apagada: bloqueada,
            descripcion: conSaldo === null
                ? 'No se pudo leer su saldo del año.'
                : bloqueada ? `Tiene ${formatearQuetzales(conSaldo)} este año. Se desactiva después del cierre del ejercicio, cuando su saldo vuelve a cero.` : 'Ya no recibe asientos nuevos',
            alElegir: bloqueada ? undefined : () => abrirDesactivar(cuenta),
        })
    }
    if (!cuenta.activa && puede('libro.reactivar_cuenta')) {
        lista.push({ etiqueta: 'Volver a activar', icono: 'i-lucide-check', descripcion: 'Vuelve a recibir asientos', alElegir: () => void reactivar(cuenta) })
    }
    return lista
}

const idFormulario = useId()
</script>

<template>
    <section
        class="flex min-h-0 flex-col"
        aria-label="Plan de cuentas"
        data-prueba="plan-cuentas"
    >
        <div class="flex flex-wrap items-center gap-2.5 px-3 pt-3 sm:px-4">
            <UTabs
                v-if="!telefono"
                v-model="alcance"
                :items="itemsAlcance"
                :content="false"
                size="xs"
                aria-label="Gastos e ingresos o todo el plan"
            />
            <UTabs
                v-model="estado"
                :items="itemsEstado"
                :content="false"
                size="xs"
                :class="telefono ? 'w-full' : ''"
                :ui="{ trigger: telefono ? 'flex-1' : '' }"
                aria-label="Cuentas activas, inactivas o todas"
                data-prueba="filtro-cuentas"
            />
            <span class="flex-1" />
            <span
                v-if="!telefono"
                class="text-xs text-muted"
            >Solo se crean subcuentas de gasto o de ingreso. Las del plan no cambian.</span>
            <UButton
                v-if="!telefono && puede('libro.crear_cuenta')"
                label="Nueva subcuenta"
                icon="i-lucide-plus"
                size="sm"
                class="rounded-full"
                data-prueba="nueva-subcuenta"
                @click="abrirCrear()"
            />
        </div>

        <UAlert
            v-if="!puedeGestionar"
            class="mx-3 mt-3 sm:mx-4"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            description="Crear, desactivar o reactivar subcuentas necesita los permisos del libro («Crear cuenta», «Desactivar cuenta», «Reactivar cuenta»)."
        />
        <div
            v-if="problemaSaldos"
            class="px-3 pt-3 sm:px-4"
        >
            <ProblemaAlerta
                :problema="{ ...problemaSaldos, title: 'No se pudieron leer los saldos del año.', detail: `${problemaSaldos.detail ?? problemaSaldos.title}. No se muestra ningún saldo hasta leerlos.` }"
                :reintentar="cargarSaldos"
            />
        </div>

        <UEmpty
            v-if="alcance === 'gi' && !propias.length && estado === 'activas' && !busqueda && !grupos.some(g => g.cuentas.length)"
            class="py-10"
            icon="i-lucide-network"
            :title="`Aún no hay subcuentas de ${empresaNombre}`"
            description="Las cuentas del plan no se pueden cambiar. Si necesitas separar un gasto o un ingreso (alquiler de torres, combustible…), crea una subcuenta aquí."
            variant="naked"
        />
        <UEmpty
            v-else-if="!grupos.length"
            class="py-10"
            icon="i-lucide-search-x"
            title="Ninguna cuenta coincide"
            variant="naked"
        />
        <div
            v-else
            role="table"
            aria-label="Cuentas"
            class="mt-3 flex min-h-0 flex-1 flex-col"
        >
            <div
                role="row"
                class="hidden grid-cols-[7.5rem_minmax(0,1.6fr)_minmax(0,1fr)_7.5rem_minmax(0,.9fr)_8rem_2.25rem] gap-x-4 border-y border-(--ax-borde) bg-(--ax-cabecera-tabla) px-4 py-2 text-xs font-semibold text-muted uppercase lg:grid"
            >
                <span role="columnheader">Código</span>
                <span role="columnheader">Cuenta</span>
                <span role="columnheader">Quién la creó</span>
                <span role="columnheader">Estado</span>
                <span role="columnheader">Para el ISR</span>
                <span
                    role="columnheader"
                    class="text-end"
                >Saldo del año</span>
                <span role="columnheader"><span class="sr-only">Acciones</span></span>
            </div>
            <div
                role="rowgroup"
                class="min-h-0 flex-1 overflow-y-auto max-lg:px-3"
                data-prueba="plan-cuentas-filas"
            >
                <template
                    v-for="g in grupos"
                    :key="g.grupo?.id ?? 'todo'"
                >
                    <div
                        v-if="g.grupo"
                        role="row"
                        class="flex items-center gap-3 border-b border-(--ax-borde) bg-(--ax-panel) px-4 py-2.5 text-sm max-lg:mt-3 max-lg:rounded-t-2xl max-lg:border-0 max-lg:bg-transparent max-lg:px-1 max-lg:text-xs max-lg:font-semibold max-lg:tracking-wide max-lg:text-muted max-lg:uppercase"
                        :data-grupo="g.grupo.codigo"
                    >
                        <span
                            role="cell"
                            class="w-[7.5rem] shrink-0 font-mono font-bold max-lg:w-auto"
                        >{{ g.grupo.codigo }}</span>
                        <span
                            role="cell"
                            class="flex-1 font-semibold"
                        >{{ g.grupo.nombre }} <span class="font-normal text-muted max-lg:hidden">· {{ g.grupo.tipo === 'gasto' ? 'Gastos' : 'Ingresos' }} · grupo</span></span>
                        <UButton
                            v-if="!telefono && puede('libro.crear_cuenta')"
                            icon="i-lucide-plus"
                            color="neutral"
                            variant="ghost"
                            size="xs"
                            :aria-label="`Nueva subcuenta en ${g.grupo.codigo}`"
                            :title="`Nueva subcuenta en ${g.grupo.codigo}`"
                            @click="abrirCrear(g.grupo)"
                        />
                    </div>
                    <ul
                        class="divide-y divide-(--ax-borde) max-lg:rounded-2xl max-lg:ring max-lg:ring-(--ax-borde) lg:border-b lg:border-(--ax-borde)"
                    >
                        <li
                            v-for="c in g.cuentas"
                            :key="c.id"
                            role="row"
                            class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 lg:grid-cols-[7.5rem_minmax(0,1.6fr)_minmax(0,1fr)_7.5rem_minmax(0,.9fr)_8rem_2.25rem]"
                            :class="c.activa ? '' : 'bg-(--ax-panel)'"
                            :data-cuenta="c.codigo"
                        >
                            <span
                                role="cell"
                                class="font-mono text-meta max-lg:hidden"
                                :class="g.grupo ? 'ps-3' : ''"
                            >{{ c.codigo }}</span>
                            <span
                                role="cell"
                                class="min-w-0 truncate font-semibold text-highlighted"
                            ><span class="me-1.5 font-mono text-xs font-normal text-muted lg:hidden">{{ c.codigo }}</span>{{ c.nombre }}</span>
                            <span
                                role="cell"
                                class="max-lg:col-span-2 max-lg:row-start-2 max-lg:inline-flex max-lg:gap-1.5"
                            >
                                <UBadge
                                    :label="esDeEmpresa(c) ? `De ${empresaNombre}` : 'Del plan'"
                                    :icon="esDeEmpresa(c) ? 'i-lucide-building-2' : 'i-lucide-lock'"
                                    :color="esDeEmpresa(c) ? 'info' : 'neutral'"
                                    variant="soft"
                                    class="rounded-full"
                                />
                                <UBadge
                                    :label="c.activa ? 'Activa' : 'Inactiva'"
                                    :icon="c.activa ? 'i-lucide-check' : 'i-lucide-pause'"
                                    :color="c.activa ? 'success' : 'neutral'"
                                    variant="soft"
                                    class="rounded-full lg:hidden"
                                />
                            </span>
                            <span
                                role="cell"
                                class="max-lg:hidden"
                            >
                                <UBadge
                                    :label="c.activa ? 'Activa' : 'Inactiva'"
                                    :icon="c.activa ? 'i-lucide-check' : 'i-lucide-pause'"
                                    :color="c.activa ? 'success' : 'neutral'"
                                    variant="soft"
                                    class="rounded-full"
                                    :data-estado-cuenta="c.activa ? 'activa' : 'inactiva'"
                                />
                            </span>
                            <span
                                role="cell"
                                class="truncate text-sm text-muted max-lg:hidden"
                            >{{ c.tipo === 'gasto' && c.categoria_fiscal ? (CATEGORIAS_FISCALES[c.categoria_fiscal as CategoriaFiscalCuenta] ?? c.categoria_fiscal) : '—' }}</span>
                            <span
                                role="cell"
                                class="text-end font-bold tabular-nums max-lg:col-start-2 max-lg:row-start-1"
                            >{{ problemaSaldos ? '—' : balance ? formatearQuetzales(saldo(c) ?? '0') : '…' }}</span>
                            <span
                                role="cell"
                                class="text-end max-lg:hidden"
                            >
                                <ContaMenuFila
                                    :acciones="acciones(c)"
                                    :nombre="`${c.codigo} ${c.nombre}`"
                                />
                            </span>
                        </li>
                    </ul>
                </template>
            </div>
        </div>

        <p class="mt-auto flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted">
            <UIcon
                name="i-lucide-info"
                class="size-4 shrink-0"
            />
            Una cuenta nunca se borra. Se desactiva cuando su saldo del año es cero (después del cierre del ejercicio) y sigue en los reportes con su historial.
        </p>

        <!-- Nueva subcuenta: 3 campos, código automático. -->
        <UModal
            v-model:open="crearAbierto"
            title="Nueva subcuenta"
            :dismissible="!creando"
            :ui="{ content: 'sm:max-w-[500px]' }"
        >
            <template #title>
                <ModalTitulo
                    texto="Nueva subcuenta"
                    icono="i-lucide-network"
                    tipo="info"
                />
            </template>
            <template #body>
                <UForm
                    :id="idFormulario"
                    ref="formulario"
                    :schema="esquemaCrear"
                    :state="crear"
                    class="flex flex-col gap-4"
                    @submit="guardarCuenta"
                >
                    <UAlert
                        v-if="problemaCrear"
                        color="error"
                        variant="subtle"
                        icon="i-lucide-circle-x"
                        :title="problemaCrear.title"
                        :description="problemaCrear.detail"
                        data-prueba="crear-cuenta-error"
                    />
                    <UFormField
                        label="Grupo donde va"
                        name="padre_id"
                        required
                        help="Solo grupos de gastos o de ingresos."
                    >
                        <USelect
                            v-model="crear.padre_id"
                            :items="gruposItems"
                            icon="i-lucide-network"
                            class="w-full"
                            data-prueba="cuenta-grupo"
                        />
                    </UFormField>
                    <UFormField
                        label="Nombre"
                        name="nombre"
                        required
                        help="Como lo vas a buscar después. Mínimo 3 letras."
                    >
                        <UInput
                            v-model="crear.nombre"
                            class="w-full"
                            placeholder="Ej.: Mantenimiento de torres"
                            autofocus
                            data-prueba="cuenta-nombre"
                        />
                    </UFormField>
                    <UFormField
                        v-if="padreElegido?.tipo !== 'ingreso'"
                        label="Cómo cuenta para el ISR"
                        name="categoria_fiscal"
                        required
                        help="Solo en gastos. Si dudas, pregúntale al contador."
                    >
                        <USelect
                            v-model="crear.categoria_fiscal"
                            :items="categoriasItems"
                            class="w-full"
                            data-prueba="cuenta-isr"
                        />
                    </UFormField>
                    <p
                        v-if="codigoNuevo"
                        class="flex items-center gap-2 rounded-xl bg-(--ax-panel) px-3 py-2.5 text-sm"
                    >
                        <UIcon
                            name="i-lucide-info"
                            class="size-4 shrink-0"
                        />
                        <span>Se crea como <strong class="font-mono">{{ codigoNuevo }}</strong> (el siguiente número libre del grupo) y solo la ve {{ empresaNombre }}.</span>
                    </p>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="creando"
                        @click="crearAbierto = false"
                    />
                    <UButton
                        type="submit"
                        :form="idFormulario"
                        label="Crear subcuenta"
                        icon="i-lucide-plus"
                        :loading="creando"
                        data-prueba="crear-subcuenta"
                    />
                </div>
            </template>
        </UModal>

        <!-- Desactivar: resumen (nivel 1) y motivo opcional. -->
        <UModal
            v-model:open="desactivando"
            :title="aDesactivar ? `¿Desactivar ${aDesactivar.codigo} ${aDesactivar.nombre}?` : 'Desactivar'"
            :dismissible="!enviandoDesactivar"
            :ui="{ content: 'sm:max-w-modal-corto' }"
        >
            <template #title>
                <ModalTitulo
                    :texto="aDesactivar ? `¿Desactivar ${aDesactivar.codigo} ${aDesactivar.nombre}?` : 'Desactivar'"
                    icono="i-lucide-pause"
                    tipo="advertencia"
                />
            </template>
            <template #body>
                <div
                    v-if="aDesactivar"
                    class="flex flex-col gap-4"
                >
                    <ConfirmacionResumen
                        :filas="[
                            { etiqueta: 'Saldo del año', valor: formatearQuetzales(saldo(aDesactivar) ?? '0') },
                            ...(aDesactivar.movimientos === undefined || aDesactivar.movimientos === null ? [] : [{ etiqueta: 'Movimientos', valor: textoMovimientosCuenta(aDesactivar.movimientos, aDesactivar.ultimo_movimiento ?? null) }]),
                            { etiqueta: 'Para el ISR', valor: aDesactivar.categoria_fiscal ? (CATEGORIAS_FISCALES[aDesactivar.categoria_fiscal as CategoriaFiscalCuenta] ?? aDesactivar.categoria_fiscal) : '—' },
                        ]"
                    />
                    <p class="text-sm text-muted">
                        Ya no recibe asientos nuevos ni aparece al registrar gastos. Sigue en el plan y en los reportes con su historial. La puedes volver a activar.
                    </p>
                    <UFormField
                        label="Motivo (opcional)"
                        help="Queda en la bitácora."
                    >
                        <UInput
                            v-model="motivoDesactivar"
                            placeholder="Por qué la desactivas"
                            class="w-full"
                        />
                    </UFormField>
                    <ProblemaAlerta
                        v-if="problemaDesactivar"
                        :problema="problemaDesactivar"
                    />
                </div>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="enviandoDesactivar"
                        @click="aDesactivar = null"
                    />
                    <UButton
                        label="Desactivar"
                        icon="i-lucide-pause"
                        :loading="enviandoDesactivar"
                        data-prueba="confirmar-desactivar"
                        @click="desactivar"
                    />
                </div>
            </template>
        </UModal>
    </section>
</template>
