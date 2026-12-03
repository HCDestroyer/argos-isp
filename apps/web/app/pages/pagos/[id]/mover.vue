<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import Decimal from 'decimal.js'
import { z } from 'zod'

/**
 * Mover un pago (pedido 5 del PM, tableros «Factura, servicio y empresa»): lo que el pago aplicó a
 * una factura (`?factura=`) pasa al saldo a favor del cliente (`POST /pagos/:id/desaplicar`,
 * `pagos.desaplicar`) o a otra factura del mismo cliente y empresa (`POST /pagos/:id/reasignar`,
 * `pagos.reasignar`), con motivo. Formulario de más de 3 campos: página propia. Confirmación nivel
 * 2: el resumen está arriba y el botón dice el verbo y el monto; el motivo queda en la bitácora. La
 * caja no cambia: el pago sigue registrado.
 */
definePageMeta({ permiso: ['pagos.desaplicar', 'pagos.reasignar'] })

const route = useRoute()
const router = useRouter()
const { puede, enlace, destinoPermitido } = usePermisos()
const toast = useToast()
const nombres = useNombresClientes()

const pagoId = computed(() => Number(route.params.id))
const facturaId = computed(() => Number(route.query.factura) || 0)

useHead(() => ({ title: `Mover el pago #${route.params.id} · ArgosIsp` }))

const pago = shallowRef<Pago | null>(null)
const origen = shallowRef<FacturaDetalle | null>(null)
const destinos = shallowRef<Factura[]>([])
const cargando = ref(true)
const problema = ref<Problem | null>(null)

/** Lo que el pago tiene aplicado a la factura de origen (neto). */
const aplicado = computed(() => (pago.value
    ? pago.value.aplicaciones.filter(a => a.factura_id === facturaId.value).reduce((s, a) => s.plus(a.monto), new Decimal(0))
    : new Decimal(0)))

type Destino = 'saldo_a_favor' | 'factura'
const destinosPermitidos = computed<Destino[]>(() => [
    ...(puede('pagos.desaplicar') ? ['saldo_a_favor' as const] : []),
    ...(puede('pagos.reasignar') ? ['factura' as const] : []),
])

const esquema = computed(() => z.object({
    destino: z.enum(['saldo_a_favor', 'factura']),
    factura_destino_id: z.number().int().positive().optional(),
    monto: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Monto con hasta dos decimales')
        .refine(valor => new Decimal(valor).gt(0), 'Debe ser mayor que cero')
        .refine(valor => new Decimal(valor).lte(aplicado.value), `No puede pasar de lo aplicado (${formatearQuetzales(aplicado.value)})`),
    motivo: z.string().trim().min(3, 'Explica por qué (queda en la bitácora)').max(500),
}).refine(datos => datos.destino !== 'factura' || datos.factura_destino_id !== undefined, { path: ['factura_destino_id'], message: 'Elige la factura que recibe el pago' }))
type Datos = z.output<typeof esquema.value>

const estado = reactive<{ destino: Destino, factura_destino_id: number | undefined, monto: string, motivo: string }>({
    destino: 'saldo_a_favor',
    factura_destino_id: undefined,
    monto: '',
    motivo: '',
})
const formulario = useTemplateRef<{ setErrors: (errores: ReturnType<typeof erroresDeFormulario>) => void }>('formulario')
const enviando = ref(false)
const problemaEnvio = ref<Problem | null>(null)
const hecho = shallowRef<MovimientoPago | null>(null)
let clave = nuevaClaveIdempotencia()

async function cargar() {
    cargando.value = true
    problema.value = null
    // Leer el pago y la factura pide sus permisos (la página se abre con desaplicar o reasignar).
    if (!puede('pagos.ver') || !puede('facturas.ver')) {
        cargando.value = false
        problema.value = problemaSinPermiso(puede('pagos.ver') ? 'facturas.ver' : 'pagos.ver')
        return
    }
    const [leidoPago, leidaFactura] = await Promise.all([usePagos().ver(pagoId.value), useFacturas().ver(facturaId.value)])
    if (!leidoPago.ok || !leidaFactura.ok) {
        cargando.value = false
        problema.value = !leidoPago.ok ? leidoPago.problema : (!leidaFactura.ok ? leidaFactura.problema : null)
        return
    }
    pago.value = leidoPago.data
    origen.value = leidaFactura.data
    void nombres.cargar([leidaFactura.data.cliente_id])
    estado.destino = destinosPermitidos.value[0] ?? 'saldo_a_favor'
    estado.monto = aplicado.value.toFixed(2)
    if (puede('pagos.reasignar')) {
        const lista = await useFacturas().listar({ cliente_id: leidaFactura.data.cliente_id, pestana: 'pendientes', limit: 50 })
        if (!lista.ok) {
            problema.value = lista.problema
            cargando.value = false
            return
        }
        destinos.value = lista.data.data.filter(f => f.id !== facturaId.value && f.empresa_id === leidaFactura.data.empresa_id)
        estado.factura_destino_id = destinos.value[0]?.id
    }
    cargando.value = false
}

onMounted(cargar)

const itemsDestino = computed(() => [
    {
        value: 'saldo_a_favor',
        label: 'Al saldo a favor del cliente',
        description: puede('pagos.desaplicar') ? 'Se aplica enseguida a sus otras facturas pendientes; lo que sobre queda a favor.' : 'Pide el permiso pagos.desaplicar.',
        disabled: !puede('pagos.desaplicar'),
    },
    {
        value: 'factura',
        label: 'A otra factura',
        description: !puede('pagos.reasignar')
            ? 'Pide el permiso pagos.reasignar.'
            : destinos.value.length ? 'Del mismo cliente y empresa, hasta su saldo.' : 'El cliente no tiene otra factura pendiente en esta empresa.',
        disabled: !puede('pagos.reasignar') || !destinos.value.length,
    },
])
const itemsFacturas = computed(() => destinos.value.map(f => ({
    label: `${numeroFactura(f)} · ${etiquetaPeriodo(f.periodo)} · saldo ${formatearQuetzales(saldoFactura(f))}`,
    value: f.id,
})))

const montoValido = computed(() => /^\d{1,12}(\.\d{1,2})?$/.test(estado.monto.trim()) ? new Decimal(estado.monto.trim()) : null)
const textoBoton = computed(() => {
    const monto = montoValido.value ? formatearQuetzales(montoValido.value) : ''
    if (estado.destino === 'factura') {
        const destino = destinos.value.find(f => f.id === estado.factura_destino_id)
        return `Pasar ${monto} a ${destino ? numeroFactura(destino) : 'la otra factura'}`
    }
    return `Pasar ${monto} a saldo a favor`
})

const resumen = computed<ResumenConfirmacion[]>(() => (pago.value && origen.value
    ? [
            { etiqueta: 'Pago', valor: `#${pago.value.id} · ${etiquetaMetodoPago(pago.value.metodo)} · ${formatearQuetzales(pago.value.monto)}` },
            { etiqueta: 'Cliente', valor: nombres.nombre(origen.value.cliente_id) },
            { etiqueta: 'Sale de', valor: `${numeroFactura(origen.value)} · ${etiquetaPeriodo(origen.value.periodo)}` },
            { etiqueta: 'Aplicado ahí', valor: formatearQuetzales(aplicado.value) },
        ]
    : []))

async function enviar(evento: FormSubmitEvent<Datos>) {
    enviando.value = true
    problemaEnvio.value = null
    const monto = new Decimal(evento.data.monto).eq(aplicado.value) ? undefined : new Decimal(evento.data.monto).toFixed(2)
    const resultado = evento.data.destino === 'factura' && evento.data.factura_destino_id
        ? await usePagos().reasignar(pagoId.value, { factura_id: facturaId.value, factura_destino_id: evento.data.factura_destino_id, motivo: evento.data.motivo, ...(monto ? { monto } : {}) }, clave)
        : await usePagos().desaplicar(pagoId.value, { factura_id: facturaId.value, motivo: evento.data.motivo, ...(monto ? { monto } : {}) }, clave)
    enviando.value = false
    if (!resultado.ok) {
        problemaEnvio.value = resultado.problema
        if (resultado.problema.status === 422) {
            formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
        }
        return
    }
    hecho.value = resultado.data
    clave = nuevaClaveIdempotencia()
    toast.add({
        title: 'Pago movido',
        description: `${formatearQuetzales(resultado.data.reasignacion.monto)} ${resultado.data.reasignacion.destino === 'factura' ? `a la factura #${resultado.data.reasignacion.factura_destino_id}` : 'a saldo a favor'}`,
        icon: 'i-lucide-arrow-right-left',
        color: 'success',
    })
}

function volver() {
    void router.push(destinoPermitido(facturaId.value ? `/facturas/${facturaId.value}` : `/pagos/${pagoId.value}`, '/pagos'))
}
</script>

<template>
    <PanelPagina
        id="pago-mover"
        :titulo="`Mover el pago #${route.params.id}`"
        icono="i-lucide-arrow-right-left"
    >
        <template #acciones>
            <UButton
                class="rounded-full"
                icon="i-lucide-arrow-left"
                label="Atrás"
                color="neutral"
                variant="outline"
                @click="volver"
            />
        </template>

        <USkeleton
            v-if="cargando"
            class="h-96 w-full max-w-2xl rounded-isla"
        />
        <ProblemaAlerta
            v-else-if="problema"
            :problema="problema"
            :reintentar="cargar"
        />
        <UAlert
            v-else-if="!facturaId || aplicado.lte(0)"
            color="neutral"
            variant="subtle"
            icon="i-lucide-info"
            title="Este pago no tiene nada aplicado a esa factura"
            description="Abre la factura y elige el pago desde «Pagos aplicados»."
        />

        <section
            v-else-if="hecho"
            class="surface-card flex max-w-2xl flex-col gap-4 rounded-isla p-5"
            data-prueba="mover-hecho"
        >
            <div class="flex items-center gap-3">
                <span class="pastilla-icono pastilla-tono tono-exito size-10 rounded-full">
                    <UIcon
                        name="i-lucide-check"
                        class="size-5"
                    />
                </span>
                <div class="flex flex-col">
                    <span class="font-semibold text-highlighted">
                        {{ formatearQuetzales(hecho.reasignacion.monto) }} {{ hecho.reasignacion.destino === 'factura' ? `pasaron a la factura #${hecho.reasignacion.factura_destino_id}` : 'pasaron a saldo a favor' }}
                    </span>
                    <span class="text-sm text-muted">El pago sigue registrado; la caja no cambia.</span>
                </div>
            </div>
            <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-xl bg-(--ax-panel) px-4 text-sm">
                <div
                    v-for="aplicada in hecho.aplicado_a"
                    :key="aplicada.factura_id"
                    class="flex justify-between gap-3 py-2"
                >
                    <dt class="text-muted">
                        Se aplicó a la factura #{{ aplicada.factura_id }} ({{ etiquetaEstadoFactura(aplicada.estado) }})
                    </dt>
                    <dd class="tabular-nums">
                        {{ formatearQuetzales(aplicada.monto) }}
                    </dd>
                </div>
                <div class="flex justify-between gap-3 py-2">
                    <dt class="text-muted">
                        Saldo a favor del cliente
                    </dt>
                    <dd
                        class="font-semibold tabular-nums"
                        data-prueba="mover-saldo-a-favor"
                    >
                        {{ formatearQuetzales(hecho.saldo_a_favor) }}
                    </dd>
                </div>
                <div
                    v-for="servicio in hecho.servicios.filter(s => s.cambiado)"
                    :key="servicio.servicio_id"
                    class="flex justify-between gap-3 py-2"
                >
                    <dt class="text-muted">
                        Servicio #{{ servicio.servicio_id }}
                    </dt>
                    <dd>{{ servicio.de }} → {{ servicio.estado }}</dd>
                </div>
            </dl>
            <div class="flex flex-wrap justify-end gap-2">
                <UButton
                    :to="enlace(`/pagos/${pagoId}`)"
                    label="Ver el pago"
                    color="neutral"
                    variant="outline"
                />
                <UButton
                    :to="enlace(`/facturas/${facturaId}`)"
                    label="Volver a la factura"
                />
            </div>
        </section>

        <UForm
            v-else
            ref="formulario"
            :schema="esquema"
            :state="estado"
            class="surface-card flex max-w-2xl flex-col gap-5 rounded-isla p-5"
            data-prueba="mover-pago"
            @submit="enviar"
        >
            <ConfirmacionResumen :filas="resumen" />

            <UFormField
                label="¿A dónde pasa?"
                name="destino"
                required
            >
                <URadioGroup
                    v-model="estado.destino"
                    :items="itemsDestino"
                    variant="card"
                    :ui="{ fieldset: 'flex flex-col gap-2' }"
                    data-prueba="mover-destino"
                />
            </UFormField>

            <UFormField
                v-if="estado.destino === 'factura'"
                label="Factura que recibe el pago"
                name="factura_destino_id"
                required
                help="Lo que no quepa en su saldo queda a favor del cliente."
            >
                <USelect
                    v-model="estado.factura_destino_id"
                    :items="itemsFacturas"
                    class="w-full"
                    data-prueba="mover-factura"
                />
            </UFormField>

            <UFormField
                label="Monto"
                name="monto"
                required
                :help="`Todo lo aplicado es ${formatearQuetzales(aplicado)}; puedes pasar solo una parte.`"
            >
                <UInput
                    v-model="estado.monto"
                    inputmode="decimal"
                    icon="i-lucide-banknote"
                    class="w-full sm:w-52"
                    data-prueba="mover-monto"
                />
            </UFormField>

            <UFormField
                label="Motivo"
                name="motivo"
                required
                help="Queda en la bitácora con tu nombre."
            >
                <UTextarea
                    v-model="estado.motivo"
                    :rows="2"
                    autoresize
                    class="w-full"
                    data-prueba="mover-motivo"
                />
            </UFormField>

            <ProblemaAlerta
                v-if="problemaEnvio"
                :problema="problemaEnvio"
            />

            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-(--ax-borde) pt-4">
                <p class="flex items-center gap-2 text-xs text-muted">
                    <UIcon
                        name="i-lucide-lock"
                        class="size-3.5"
                    />
                    El pago sigue registrado y la caja no cambia.
                </p>
                <UButton
                    type="submit"
                    :label="textoBoton"
                    icon="i-lucide-arrow-right-left"
                    :loading="enviando"
                    :disabled="!destinosPermitidos.length"
                    data-prueba="mover-confirmar"
                />
            </div>
        </UForm>
    </PanelPagina>
</template>
