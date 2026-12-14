<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormError, FormSubmitEvent, SelectItem, TabsItem } from '@nuxt/ui'
import Decimal from 'decimal.js'
import * as z from 'zod'

/**
 * «Devolver saldo a favor» (B5, tableros ContaB5DevolverFicha y ContaB5DevolverMovil; decisión 1 del
 * PM, 14 dic 2026): panel lateral con el monto (hasta el saldo a favor de la empresa), transferencia o
 * cheque, la cuenta propia de la que sale, el número, la fecha y el motivo. Confirma con un resumen
 * (nivel 1) y manda `POST /clientes/:id/devolver-saldo` con su `Idempotency-Key`. Un 409
 * `devolucion_duplicada` marca el número; nada se guarda. En el teléfono, a pantalla completa.
 */
const props = defineProps<{
    clienteId: number
    clienteNombre: string
    /** Empresa del saldo a favor (cada NIT devuelve lo suyo). */
    empresaId: number
    empresaNombre: string
    /** Saldo a favor del cliente en esa empresa. */
    disponible: string
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [devolucion: DevolucionSaldo]
}>()

const isla = useIsla()
const { puede } = usePermisos()
const hoy = hoyGuatemala()

const esquema = computed(() => z.object({
    monto: z.string().trim()
        .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Escribe el monto con hasta 2 decimales')
        .refine(v => new Decimal(v || '0').gt(0), 'Mayor que cero')
        .refine(v => !/^\d/.test(v) || new Decimal(v).lte(props.disponible), `Hasta ${formatearQuetzales(props.disponible)}`),
    metodo: z.enum(['transferencia', 'cheque']),
    cuenta_bancaria_id: z.number({ message: 'Elige la cuenta de la que sale' }).int().positive('Elige la cuenta de la que sale'),
    referencia: z.string().trim().min(1, 'Escribe el número').max(100, 'Máximo 100 caracteres'),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elige la fecha').refine(v => v <= hoy, 'Hoy o antes, nunca después'),
    motivo: z.string().trim().min(3, 'Escribe el motivo (al menos 3 caracteres)').max(500, 'Máximo 500 caracteres'),
}))

type Datos = z.output<typeof esquema.value>

function vacio() {
    return { monto: new Decimal(props.disponible).toFixed(2), metodo: 'transferencia' as DevolucionSaldo['metodo'], cuenta_bancaria_id: undefined as number | undefined, referencia: '', fecha: hoy, motivo: '' }
}

const estado = reactive(vacio())
const formulario = useTemplateRef<{ setErrors: (errores: FormError[]) => void }>('formulario')
const problema = ref<Problem | null>(null)
const enviando = ref(false)
let clave = nuevaClaveIdempotencia()

const cuentas = shallowRef<CuentaBancaria[]>([])
const problemaCuentas = ref<Problem | null>(null)

async function cargarCuentas() {
    problemaCuentas.value = null
    if (!puede('cuentas_bancarias.ver')) {
        return
    }
    const resultado = await useCuentasBancarias().listar({ activa: true })
    cuentas.value = resultado.ok ? resultado.data.filter(c => c.empresa_id === props.empresaId && c.moneda === 'GTQ') : []
    problemaCuentas.value = resultado.ok ? null : resultado.problema
    if (!estado.cuenta_bancaria_id && cuentas.value.length === 1) {
        estado.cuenta_bancaria_id = cuentas.value[0]!.id
    }
}

const itemsCuenta = computed<SelectItem[]>(() => cuentas.value.map(c => ({ label: `${c.banco_nombre} · ${c.numero} · ${c.alias}`, value: c.id })))
const cuentaElegida = computed(() => cuentas.value.find(c => c.id === estado.cuenta_bancaria_id) ?? null)

const itemsMetodo: TabsItem[] = [
    { label: 'Transferencia', value: 'transferencia', icon: 'i-lucide-arrow-left-right' },
    { label: 'Cheque', value: 'cheque', icon: 'i-lucide-banknote' },
]

const montoValido = computed(() => (/^\d{1,12}(\.\d{1,2})?$/.test(estado.monto.trim()) ? new Decimal(estado.monto) : null))
const quedaAFavor = computed(() => (montoValido.value ? new Decimal(props.disponible).minus(montoValido.value) : null))

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(estado, vacio())
        problema.value = null
        confirmando.value = false
        clave = nuevaClaveIdempotencia()
        void cargarCuentas()
    }
})

/* Confirmación con resumen (nivel 1). */
const confirmando = ref(false)
const datosConfirmar = shallowRef<Datos | null>(null)

const resumen = computed<ResumenConfirmacion[]>(() => {
    const d = datosConfirmar.value
    if (!d || !puede('pagos.devolver_saldo')) {
        return []
    }
    const cuenta = cuentas.value.find(c => c.id === d.cuenta_bancaria_id)
    return [
        { etiqueta: 'Cómo', valor: `${METODOS_DEVOLUCION[d.metodo].etiqueta} ${d.referencia}` },
        { etiqueta: 'Sale de', valor: cuenta ? `${cuenta.banco_nombre} · ${cuenta.numero}` : '—' },
        { etiqueta: 'Fecha', valor: formatearDiaMes(d.fecha) },
        { etiqueta: 'Saldo a favor después', valor: formatearQuetzales(new Decimal(props.disponible).minus(d.monto)) },
    ]
})

function revisar(evento: FormSubmitEvent<Datos>) {
    datosConfirmar.value = evento.data
    confirmando.value = true
}

async function devolver(): Promise<Resultado<DevolucionSaldo>> {
    const d = datosConfirmar.value
    if (!d) {
        return { ok: false, problema: { type: 'about:blank', title: 'Sin datos', status: 0 } }
    }
    enviando.value = true
    problema.value = null
    const resultado = await useDevolucionesSaldo().devolver(props.clienteId, {
        empresa_id: props.empresaId,
        monto: new Decimal(d.monto).toFixed(2),
        metodo: d.metodo,
        cuenta_bancaria_id: d.cuenta_bancaria_id,
        referencia: d.referencia,
        motivo: d.motivo,
        fecha: d.fecha,
    }, clave)
    enviando.value = false
    if (resultado.ok) {
        return resultado
    }
    // El error va al formulario (con el campo marcado), no a la confirmación.
    confirmando.value = false
    problema.value = problemaDevolucion(resultado.problema)
    formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
    return { ok: false, problema: problemaDevolucion(resultado.problema) }
}

function alDevolver(devolucion: DevolucionSaldo) {
    abierto.value = false
    isla.avisarHecho(`Devolución registrada · ${formatearQuetzales(devolucion.monto)} por ${METODOS_DEVOLUCION[devolucion.metodo].etiqueta.toLowerCase()} ${devolucion.referencia}`, {
        accion: puede('libro.ver') ? { etiqueta: 'Ver en el libro', to: `/libro?asiento=${devolucion.asiento_id}` } : undefined,
    })
    emit('hecho', devolucion)
}

const idFormulario = useId()
</script>

<template>
    <USlideover
        v-model:open="abierto"
        title="Devolver saldo a favor"
        :description="`${clienteNombre} · ${empresaNombre}`"
        :ui="{ content: 'max-w-[500px] max-sm:max-w-none' }"
        data-prueba="panel-devolver-saldo"
    >
        <template #title>
            <ModalTitulo
                texto="Devolver saldo a favor"
                icono="i-lucide-undo-2"
                tipo="info"
            />
        </template>
        <template #body>
            <UForm
                :id="idFormulario"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                class="flex flex-col gap-4"
                @submit="revisar"
            >
                <UAlert
                    v-if="problema"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-x"
                    :title="problema.title"
                    :description="problema.detail"
                    data-prueba="devolver-error"
                />
                <UAlert
                    v-else
                    color="info"
                    variant="subtle"
                    icon="i-lucide-wallet"
                    :title="`${clienteNombre} tiene ${formatearQuetzales(disponible)} a favor en ${empresaNombre}.`"
                    description="Se devuelve solo lo de esta empresa."
                />

                <UFormField
                    label="Monto a devolver"
                    name="monto"
                    required
                    :help="`Hasta ${formatearQuetzales(disponible)}. Sale primero del excedente más antiguo: pagos, saldos iniciales y notas de crédito.`"
                >
                    <div class="flex items-center gap-2">
                        <UInput
                            v-model="estado.monto"
                            inputmode="decimal"
                            size="xl"
                            class="flex-1"
                            :ui="{ base: 'text-xl font-bold tabular-nums' }"
                            data-prueba="devolver-monto"
                        >
                            <template #leading>
                                <span class="text-lg font-bold text-muted">Q</span>
                            </template>
                        </UInput>
                        <UButton
                            label="Todo"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            @click="estado.monto = new Decimal(disponible).toFixed(2)"
                        />
                    </div>
                </UFormField>

                <UFormField
                    label="Cómo se devuelve"
                    name="metodo"
                    required
                >
                    <UTabs
                        v-model="estado.metodo"
                        :items="itemsMetodo"
                        :content="false"
                        size="sm"
                        class="w-full"
                        :ui="{ trigger: 'flex-1' }"
                        aria-label="Transferencia o cheque"
                        data-prueba="devolver-metodo"
                    />
                </UFormField>

                <ProblemaAlerta
                    v-if="problemaCuentas"
                    :problema="problemaCuentas"
                    :reintentar="cargarCuentas"
                />
                <UFormField
                    label="Cuenta de la que sale"
                    name="cuenta_bancaria_id"
                    required
                    :help="`Una cuenta propia de ${empresaNombre}.`"
                >
                    <USelect
                        v-model="estado.cuenta_bancaria_id"
                        :items="itemsCuenta"
                        icon="i-lucide-landmark"
                        placeholder="Elige la cuenta"
                        class="w-full"
                        data-prueba="devolver-cuenta"
                    />
                </UFormField>

                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        :label="METODOS_DEVOLUCION[estado.metodo].referencia"
                        name="referencia"
                        required
                    >
                        <UInput
                            v-model="estado.referencia"
                            class="w-full"
                            :placeholder="estado.metodo === 'cheque' ? 'Ej.: 1051' : 'Ej.: TRX-77812'"
                            data-prueba="devolver-referencia"
                        />
                    </UFormField>
                    <UFormField
                        label="Fecha"
                        name="fecha"
                        required
                        help="Hoy o antes, nunca después."
                    >
                        <CampoFecha
                            v-model="estado.fecha"
                            :max="hoy"
                            class="w-full"
                        />
                    </UFormField>
                </div>

                <UFormField
                    label="Motivo"
                    name="motivo"
                    required
                    help="Queda en la bitácora junto con tu nombre. Mínimo 3 letras."
                >
                    <UTextarea
                        v-model="estado.motivo"
                        :rows="3"
                        class="w-full"
                        placeholder="Ej.: retiró el servicio y pidió lo que pagó de más"
                        data-prueba="devolver-motivo"
                    />
                </UFormField>

                <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) px-3 py-2.5 text-sm">
                    <span class="font-semibold text-highlighted">Qué pasa al devolverlo</span>
                    <span class="text-muted">
                        El saldo a favor baja a {{ quedaAFavor ? formatearQuetzales(quedaAFavor) : '—' }}<template v-if="cuentaElegida"> y sale de {{ cuentaElegida.banco_nombre }}</template>.
                        Los pagos y notas de donde sale ya no se podrán anular sin anular antes esta devolución.
                    </span>
                </div>
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full items-center gap-2">
                <span class="flex-1 truncate text-sm text-muted max-sm:hidden">{{ METODOS_DEVOLUCION[estado.metodo].etiqueta }} · {{ montoValido ? formatearQuetzales(montoValido) : '—' }}</span>
                <UButton
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    class="max-sm:hidden"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    :form="idFormulario"
                    :label="`Devolver ${montoValido ? formatearQuetzales(montoValido) : ''}`.trim()"
                    icon="i-lucide-undo-2"
                    class="max-sm:flex-1 max-sm:justify-center"
                    data-prueba="devolver-revisar"
                />
            </div>
        </template>
    </USlideover>

    <ConfirmacionModal
        v-model:open="confirmando"
        :titulo="`¿Devolver ${datosConfirmar ? formatearQuetzales(datosConfirmar.monto) : ''} a ${clienteNombre}?`"
        :resumen="resumen"
        :efecto="`El saldo a favor queda en ${datosConfirmar ? formatearQuetzales(new Decimal(disponible).minus(datosConfirmar.monto)) : '—'}. Para corregirlo después, se anula la devolución.`"
        confirmar="Sí, devolver"
        icono="i-lucide-check"
        color="primary"
        :ejecutar="devolver"
        @hecho="alDevolver"
    />
</template>
