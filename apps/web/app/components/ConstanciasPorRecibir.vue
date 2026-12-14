<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormError, FormSubmitEvent, TabsItem } from '@nuxt/ui'
import Decimal from 'decimal.js'
import * as z from 'zod'

/**
 * Constancias de retención por recibir (B10, tableros ContaB10Constancias y ContaB10ConstanciasMovil):
 * retenciones de clientes que pagaron sin traer su constancia. Filtros por estado e impuesto, los días
 * desde el pago en ámbar desde los 30 (decisión 6 del PM) y «Marcar recibida» con número y fecha
 * (nivel 1). También en el teléfono (decisión 8). La acción ◆ «pasarla a gasto» no tiene API: no se
 * construye.
 */
const props = withDefaults(defineProps<{
    telefono?: boolean
}>(), {
    telefono: false,
})

const emit = defineEmits<{
    pendientes: [cantidad: number]
}>()

const { puede } = usePermisos()
const isla = useIsla()
const hoy = hoyGuatemala()
const puedeMarcar = computed(() => puede('constancias.marcar_recibida'))

const estado = ref<'rec' | 'ok' | 'anu' | 'tod'>('rec')
const impuesto = ref<'todos' | 'iva' | 'isr'>('todos')
const busqueda = ref('')
const itemsEstado = computed<TabsItem[]>(() => (props.telefono
    ? [{ label: 'Por recibir', value: 'rec' }, { label: 'Recibidas', value: 'ok' }]
    : [{ label: 'Por recibir', value: 'rec' }, { label: 'Recibidas', value: 'ok' }, { label: 'Anuladas', value: 'anu' }, { label: 'Todas', value: 'tod' }]))
const itemsImpuesto: TabsItem[] = [{ label: 'IVA e ISR', value: 'todos' }, { label: 'IVA', value: 'iva' }, { label: 'ISR', value: 'isr' }]

const constancias = shallowRef<ConstanciaPorRecibir[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

/** Se leen todas (`estado=todas`) para las cifras de arriba; la lista muestra lo del filtro. */
async function cargar() {
    if (!puede('compras.ver')) {
        constancias.value = []
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await useConstanciasPorRecibir().listar({ estado: 'todas' }, undefined, 200)
    cargando.value = false
    constancias.value = resultado.ok ? resultado.data.data : null
    problema.value = resultado.ok ? null : resultado.problema
    if (constancias.value) {
        emit('pendientes', constancias.value.filter(c => c.estado === 'por_recibir').length)
    }
}

onMounted(cargar)

const ESTADO_FILTRO = { rec: 'por_recibir', ok: 'recibida', anu: 'anulada' } as const

const visibles = computed(() => (constancias.value ?? [])
    .filter(c => estado.value === 'tod' || c.estado === ESTADO_FILTRO[estado.value])
    .filter(c => impuesto.value === 'todos' || c.impuesto === impuesto.value)
    .filter(c => !busqueda.value.trim() || sinAcentos(c.cliente_nombre ?? '').includes(sinAcentos(busqueda.value))))

const resumen = computed(() => {
    const lista = constancias.value ?? []
    const pendientes = lista.filter(c => c.estado === 'por_recibir')
    const atrasadas = pendientes.filter(constanciaAtrasada)
    const suma = (l: ConstanciaPorRecibir[]) => l.reduce((s, c) => s.plus(c.monto), new Decimal(0))
    const recibidasMes = lista.filter(c => c.estado === 'recibida' && (c.recibida_en ?? '').slice(0, 7) === hoy.slice(0, 7))
    return {
        pendientes: { monto: suma(pendientes), cantidad: pendientes.length, iva: suma(pendientes.filter(c => c.impuesto === 'iva')), isr: suma(pendientes.filter(c => c.impuesto === 'isr')) },
        atrasadas: { cantidad: atrasadas.length, monto: suma(atrasadas), nombres: [...new Set(atrasadas.map(c => c.cliente_nombre ?? `Cliente #${c.cliente_id}`))] },
        recibidasMes: recibidasMes.length,
    }
})

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const mesDe = (fecha: string) => MESES[Number(fecha.slice(5, 7)) - 1] ?? ''

/* Marcar recibida (nivel 1: resumen, número y fecha). */
const aMarcar = shallowRef<ConstanciaPorRecibir | null>(null)
const marcando = abiertoMientras(aMarcar)
const datos = reactive({ numero: '', fecha: hoy })
const problemaMarcar = ref<Problem | null>(null)
const enviando = ref(false)
const formulario = useTemplateRef<{ setErrors: (e: FormError[]) => void }>('formulario')
let clave = nuevaClaveIdempotencia()

const esquema = z.object({
    numero: z.string().trim().min(1, 'Escribe el número de la constancia').max(60, 'Máximo 60 caracteres'),
    fecha: z.string().refine(v => !v || v <= hoy, 'Hoy o antes'),
})

function abrirMarcar(constancia: ConstanciaPorRecibir) {
    datos.numero = ''
    datos.fecha = hoy
    problemaMarcar.value = null
    clave = nuevaClaveIdempotencia()
    aMarcar.value = constancia
}

async function marcar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    const constancia = aMarcar.value
    if (!constancia) {
        return
    }
    enviando.value = true
    problemaMarcar.value = null
    const r = await useConstanciasPorRecibir().recibir(constancia.id, { numero: evento.data.numero, fecha: evento.data.fecha || null }, clave)
    enviando.value = false
    if (!r.ok) {
        problemaMarcar.value = problemaConstancia(r.problema)
        formulario.value?.setErrors(erroresDeFormulario(r.problema))
        return
    }
    aMarcar.value = null
    isla.avisarHecho(`Constancia ${r.data.numero ?? ''} recibida · cuenta en la declaración de ${mesDe(r.data.recibida_en ?? hoy)}`, {
        accion: props.telefono ? undefined : { etiqueta: 'Ver recibidas', alElegir: () => (estado.value = 'ok'), prueba: 'ver-recibidas' },
    })
    void cargar()
}

function codigoCliente(id: number): string {
    return `C-${String(id).padStart(6, '0')}`
}
</script>

<template>
    <section
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        aria-label="Constancias por recibir"
        data-prueba="constancias-por-recibir"
    >
        <div class="flex flex-wrap items-center gap-2.5 px-3 pt-3 sm:px-4">
            <UTabs
                v-model="estado"
                :items="itemsEstado"
                :content="false"
                size="xs"
                :class="telefono ? 'w-full' : ''"
                :ui="{ trigger: telefono ? 'flex-1' : '' }"
                aria-label="Por recibir, recibidas, anuladas o todas"
                data-prueba="filtro-por-recibir"
            />
            <UTabs
                v-if="!telefono"
                v-model="impuesto"
                :items="itemsImpuesto"
                :content="false"
                size="xs"
                aria-label="Impuesto"
            />
            <UInput
                v-if="!telefono"
                v-model="busqueda"
                icon="i-lucide-search"
                placeholder="Cliente…"
                aria-label="Buscar cliente"
                class="w-full sm:w-60"
                :ui="{ base: 'rounded-full' }"
            />
        </div>

        <UAlert
            v-if="constancias && !telefono"
            class="mx-3 mt-3 sm:mx-4"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Mientras no llegue la constancia, esa retención no se usa en la declaración."
            description="Cuenta en el mes en que la marcas recibida. Al cerrar el mes, Argos avisa cuántas faltan."
        />
        <UAlert
            v-if="!puedeMarcar"
            class="mx-3 mt-3 sm:mx-4"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            description="Marcar una constancia recibida necesita el permiso «Marcar constancia recibida»."
        />

        <div
            v-if="problema"
            class="p-3 sm:p-4"
        >
            <ProblemaAlerta
                :problema="{ ...problema, title: 'No se pudieron leer las constancias por recibir.', detail: `${problema.detail ?? problema.title}. No se muestra ningún total hasta leerlas.` }"
                :reintentar="cargar"
                :reintentando="cargando"
            />
        </div>
        <div
            v-else-if="!constancias"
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
            <div
                class="flex gap-2.5 px-3 pt-3 sm:px-4"
                data-prueba="constancias-kpis"
            >
                <ContaKpi
                    titulo="Por recibir"
                    icono="i-lucide-file-check-2"
                    :valor="formatearQuetzales(resumen.pendientes.monto)"
                    :detalle="telefono ? `${resumen.pendientes.cantidad} constancias · ${resumen.atrasadas.cantidad} con más de 30 días` : `${resumen.pendientes.cantidad} constancias · IVA ${formatearQuetzales(resumen.pendientes.iva)} · ISR ${formatearQuetzales(resumen.pendientes.isr)}`"
                />
                <ContaKpi
                    v-if="!telefono"
                    titulo="Con más de 30 días"
                    icono="i-lucide-triangle-alert"
                    :valor="String(resumen.atrasadas.cantidad)"
                    :aviso="resumen.atrasadas.cantidad > 0"
                    :detalle="resumen.atrasadas.cantidad ? `${resumen.atrasadas.nombres.join(', ')} · ${formatearQuetzales(resumen.atrasadas.monto)}` : 'Ninguna atrasada'"
                    data-prueba="kpi-atrasadas"
                />
                <ContaKpi
                    v-if="!telefono"
                    :titulo="`Recibidas en ${mesDe(hoy)}`"
                    icono="i-lucide-check"
                    :valor="String(resumen.recibidasMes)"
                    :detalle="`cuentan en la declaración de ${mesDe(hoy)}`"
                />
            </div>

            <UEmpty
                v-if="!visibles.length"
                class="py-10"
                icon="i-lucide-file-check-2"
                title="No hay constancias por recibir"
                description="Cuando un cliente que retiene paga sin traer su constancia, la factura queda pagada y la constancia espera aquí."
                variant="naked"
                data-prueba="por-recibir-vacio"
            />
            <div
                v-else
                role="table"
                aria-label="Constancias por recibir"
                class="mt-3 flex min-h-0 flex-1 flex-col"
            >
                <div
                    role="row"
                    class="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_5.5rem_5rem_6.5rem_minmax(0,1.2fr)] gap-x-4 border-y border-(--ax-borde) bg-(--ax-cabecera-tabla) px-4 py-2 text-xs font-semibold text-muted uppercase lg:grid"
                >
                    <span role="columnheader">Cliente</span>
                    <span role="columnheader">Pago</span>
                    <span role="columnheader">Impuesto</span>
                    <span role="columnheader">Hace</span>
                    <span
                        role="columnheader"
                        class="text-end"
                    >Monto</span>
                    <span role="columnheader"><span class="sr-only">Estado</span></span>
                </div>
                <ul
                    role="rowgroup"
                    class="min-h-0 flex-1 divide-y divide-(--ax-borde) overflow-y-auto max-lg:mx-3 max-lg:rounded-2xl max-lg:ring max-lg:ring-(--ax-borde)"
                    data-prueba="por-recibir-filas"
                >
                    <li
                        v-for="c in visibles"
                        :key="c.id"
                        role="row"
                        class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_5.5rem_5rem_6.5rem_minmax(0,1.2fr)]"
                        :class="c.estado === 'anulada' ? 'bg-(--ax-panel)' : ''"
                        :data-por-recibir="c.id"
                    >
                        <span
                            role="cell"
                            class="min-w-0"
                        >
                            <span class="block truncate font-semibold text-highlighted">{{ c.cliente_nombre ?? `Cliente #${c.cliente_id}` }}</span>
                            <span class="block text-xs text-muted max-lg:hidden">{{ codigoCliente(c.cliente_id) }}</span>
                        </span>
                        <span
                            role="cell"
                            class="min-w-0 max-lg:hidden"
                        >
                            <span class="block font-mono text-sm">Pago #{{ c.pago_id }} · {{ formatearFechaCorta(c.fecha_pago) }}</span>
                            <span
                                v-if="c.factura_id"
                                class="block font-mono text-xs text-muted"
                            >factura #{{ c.factura_id }}</span>
                        </span>
                        <span
                            role="cell"
                            class="max-lg:col-span-2 max-lg:row-start-2 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-2"
                        >
                            <UBadge
                                :label="c.impuesto === 'iva' ? 'IVA' : 'ISR'"
                                icon="i-lucide-info"
                                :color="c.impuesto === 'iva' ? 'info' : 'neutral'"
                                variant="soft"
                                class="rounded-full"
                            />
                            <span
                                class="text-xs lg:hidden"
                                :class="constanciaAtrasada(c) ? 'font-semibold text-warning' : 'text-muted'"
                            >{{ c.estado === 'por_recibir' ? `${c.dias} días` : '' }} · Pago #{{ c.pago_id }} · {{ formatearFechaCorta(c.fecha_pago) }}</span>
                        </span>
                        <span
                            role="cell"
                            class="text-sm max-lg:hidden"
                            :class="constanciaAtrasada(c) ? 'font-semibold tabular-nums text-warning' : 'text-muted tabular-nums'"
                            :data-atrasada="constanciaAtrasada(c) ? 'si' : 'no'"
                        >
                            <template v-if="c.estado === 'por_recibir'">{{ c.dias }} días</template>
                            <template v-else-if="c.estado === 'recibida'">recibida {{ formatearFechaCorta(c.recibida_en) }}</template>
                            <template v-else>el pago se anuló</template>
                        </span>
                        <span
                            role="cell"
                            class="text-end font-bold tabular-nums max-lg:col-start-2 max-lg:row-start-1"
                            :class="c.estado === 'anulada' ? 'text-dimmed line-through' : 'text-highlighted'"
                        >{{ formatearQuetzales(c.monto) }}</span>
                        <span
                            role="cell"
                            class="flex items-center gap-2 max-lg:col-span-2 lg:justify-start"
                        >
                            <template v-if="c.estado === 'por_recibir'">
                                <UButton
                                    v-if="puedeMarcar"
                                    label="Marcar recibida"
                                    icon="i-lucide-file-check-2"
                                    color="neutral"
                                    variant="outline"
                                    size="sm"
                                    class="rounded-full max-lg:w-full max-lg:justify-center"
                                    :data-prueba="`marcar-recibida-${c.id}`"
                                    @click="abrirMarcar(c)"
                                />
                                <span
                                    v-else
                                    class="text-sm text-muted"
                                >Por recibir</span>
                            </template>
                            <template v-else-if="c.estado === 'recibida'">
                                <UBadge
                                    label="Recibida"
                                    icon="i-lucide-check"
                                    color="success"
                                    variant="soft"
                                    class="rounded-full"
                                />
                                <span class="font-mono text-xs text-muted">{{ c.numero }}</span>
                            </template>
                            <UBadge
                                v-else
                                label="Anulada"
                                icon="i-lucide-x"
                                color="neutral"
                                variant="soft"
                                class="rounded-full"
                            />
                        </span>
                    </li>
                </ul>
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
            La factura ya está pagada completa. Si el pago se anula, la constancia por recibir se anula con él.
        </p>

        <UModal
            v-model:open="marcando"
            :fullscreen="telefono"
            :title="aMarcar ? `¿Marcar recibida la constancia de ${aMarcar.cliente_nombre ?? 'el cliente'}?` : 'Marcar recibida'"
            :dismissible="!enviando"
            :ui="{ content: 'sm:max-w-[540px]' }"
        >
            <template #title>
                <ModalTitulo
                    :texto="aMarcar ? `¿Marcar recibida la constancia de ${aMarcar.cliente_nombre ?? 'el cliente'}?` : 'Marcar recibida'"
                    icono="i-lucide-file-check-2"
                    tipo="info"
                />
            </template>
            <template #body>
                <UForm
                    v-if="aMarcar"
                    id="form-marcar-recibida"
                    ref="formulario"
                    :schema="esquema"
                    :state="datos"
                    class="flex flex-col gap-4"
                    @submit="marcar"
                >
                    <UAlert
                        v-if="problemaMarcar"
                        color="error"
                        variant="subtle"
                        icon="i-lucide-circle-x"
                        :title="problemaMarcar.title"
                        :description="problemaMarcar.detail"
                        data-prueba="marcar-error"
                    />
                    <ConfirmacionResumen
                        :filas="[
                            { etiqueta: 'Cliente', valor: aMarcar.cliente_nombre ?? `#${aMarcar.cliente_id}` },
                            { etiqueta: 'Retención', valor: `${aMarcar.impuesto === 'iva' ? 'IVA' : 'ISR'} · ${formatearQuetzales(aMarcar.monto)}` },
                            { etiqueta: 'Pago', valor: `#${aMarcar.pago_id} del ${formatearFechaCorta(aMarcar.fecha_pago)}${aMarcar.factura_id ? ` · factura #${aMarcar.factura_id}` : ''}` },
                        ]"
                    />
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Número de constancia"
                            name="numero"
                            required
                        >
                            <UInput
                                v-model="datos.numero"
                                class="w-full"
                                placeholder="Ej.: CR-2026-004512"
                                autofocus
                                data-prueba="constancia-numero"
                            />
                        </UFormField>
                        <UFormField
                            label="Fecha de la constancia"
                            name="fecha"
                            help="Hoy si la dejas vacía."
                        >
                            <CampoFecha
                                v-model="datos.fecha"
                                :max="hoy"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                    <p class="flex items-start gap-2 rounded-xl bg-(--ax-panel) px-3 py-2.5 text-sm">
                        <UIcon
                            name="i-lucide-info"
                            class="mt-0.5 size-4 shrink-0"
                        />
                        <span>El monto es el que se retuvo en el pago ({{ formatearQuetzales(aMarcar.monto) }}). Cuenta en la declaración de <strong>{{ mesDe(datos.fecha || hoy) }}</strong>, el mes en que la recibes.</span>
                    </p>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="enviando"
                        @click="aMarcar = null"
                    />
                    <UButton
                        type="submit"
                        form="form-marcar-recibida"
                        label="Marcar recibida"
                        icon="i-lucide-check"
                        :loading="enviando"
                        :class="telefono ? 'flex-1 justify-center' : ''"
                        data-prueba="confirmar-recibida"
                    />
                </div>
            </template>
        </UModal>
    </section>
</template>
