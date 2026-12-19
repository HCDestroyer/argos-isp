<script setup lang="ts">
import type { RadioGroupItem } from '@nuxt/ui'

/**
 * Qué vende el plan (`contratos/tipos-servicio.md`): las mismas 4 tarjetas que el alta de servicio
 * (tablero `ServAlta`, «¿Qué servicio?»: Internet, Cable, IPTV y Mixto) y, en un mixto, sus componentes
 * y el desglose de la factura (`precio_cable`, `precio_iptv`; internet es el resto). Va dentro del
 * `UForm` del plan: los errores salen junto a `tipo_servicio`, `componentes`, `precio_cable` y
 * `precio_iptv`, del esquema o del 422 de la API.
 */
const tipo = defineModel<TipoServicio>('tipo', { required: true })
const componentes = defineModel<ComponenteServicio[]>('componentes', { required: true })
const precioCable = defineModel<string>('precioCable', { required: true })
const precioIptv = defineModel<string>('precioIptv', { required: true })
defineProps<{
    /** Al editar un plan con servicios: cambiar el tipo puede dar 422 (cable con servicios, sin router). */
    conServicios?: boolean
}>()

const itemsTipo = computed<RadioGroupItem[]>(() => ORDEN_TIPOS_SERVICIO.map(t => ({
    label: TIPOS_SERVICIO[t].etiqueta,
    description: TIPOS_SERVICIO[t].descripcion,
    value: t,
})))

function presentacion(valor: unknown): PresentacionTipoServicio {
    return TIPOS_SERVICIO[ORDEN_TIPOS_SERVICIO.find(t => t === valor) ?? 'internet']
}

const COMPONENTES: ComponenteServicio[] = ['internet', 'cable', 'iptv']
function alternar(c: ComponenteServicio, marcado: boolean | 'indeterminate') {
    const resto = componentes.value.filter(x => x !== c)
    // Se guardan en el orden de siempre (internet, cable, iptv), como la API.
    componentes.value = COMPONENTES.filter(x => (x === c ? marcado === true : resto.includes(x)))
    if (c === 'cable' && marcado !== true) {
        precioCable.value = ''
    }
    if (c === 'iptv' && marcado !== true) {
        precioIptv.value = ''
    }
}

function alCambiarTipo(valor: unknown) {
    const elegido = ORDEN_TIPOS_SERVICIO.find(t => t === valor)
    if (!elegido) {
        return
    }
    tipo.value = elegido
    if (elegido !== 'mixto') {
        componentes.value = []
        precioCable.value = ''
        precioIptv.value = ''
    }
    else if (componentes.value.length < 2) {
        componentes.value = ['internet', 'cable']
    }
}
</script>

<template>
    <div
        class="flex flex-col gap-4"
        data-prueba="plan-tipo-servicio"
    >
        <UFormField
            name="tipo_servicio"
            label="¿Qué servicio?"
            required
            :help="conServicios ? 'El plan ya tiene servicios: pasarlo a cable no se puede todavía y los que no tienen router no pasan a internet o IPTV.' : undefined"
        >
            <URadioGroup
                :model-value="tipo"
                :items="itemsTipo"
                variant="card"
                orientation="horizontal"
                indicator="hidden"
                class="w-full"
                :ui="{
                    fieldset: 'grid grid-cols-2 gap-2 sm:grid-cols-4',
                    item: 'items-start rounded-xl p-3 has-data-[state=checked]:bg-primary/5',
                    wrapper: 'w-full items-start text-start',
                    label: 'flex flex-col items-start gap-2',
                    description: 'text-xs',
                }"
                data-prueba="plan-tipo-servicio-opciones"
                @update:model-value="alCambiarTipo"
            >
                <template #label="{ item }">
                    <span
                        class="flex size-8 items-center justify-center rounded-lg"
                        :class="presentacion(item.value).clasesIcono"
                    >
                        <UIcon
                            :name="presentacion(item.value).icono"
                            class="size-4"
                        />
                    </span>
                    <span class="font-semibold text-highlighted">{{ item.label }}</span>
                </template>
            </URadioGroup>
        </UFormField>

        <template v-if="tipo === 'mixto'">
            <UFormField
                name="componentes"
                label="Qué incluye"
                required
                help="Dos o tres. El precio de arriba es el del paquete completo."
            >
                <div
                    class="flex flex-wrap gap-4"
                    data-prueba="plan-componentes"
                >
                    <UCheckbox
                        v-for="c in COMPONENTES"
                        :key="c"
                        :model-value="componentes.includes(c)"
                        :label="TIPOS_SERVICIO[c].etiqueta"
                        :data-componente="c"
                        @update:model-value="v => alternar(c, v)"
                    />
                </div>
            </UFormField>
            <div class="grid gap-4 sm:grid-cols-2">
                <UFormField
                    v-if="componentes.includes('cable')"
                    name="precio_cable"
                    label="Línea de cable"
                    help="Lo que dice la factura por el cable."
                >
                    <UInput
                        v-model="precioCable"
                        inputmode="decimal"
                        placeholder="60.00"
                        class="w-full"
                        data-prueba="plan-precio-cable"
                    >
                        <template #trailing>
                            <span class="text-sm text-muted">Q</span>
                        </template>
                    </UInput>
                </UFormField>
                <UFormField
                    v-if="componentes.includes('iptv')"
                    name="precio_iptv"
                    label="Línea de IPTV"
                    :help="componentes.includes('internet') ? 'Lo que dice la factura por la TV por internet.' : 'Vacío: la IPTV es el resto del precio.'"
                >
                    <UInput
                        v-model="precioIptv"
                        inputmode="decimal"
                        placeholder="50.00"
                        class="w-full"
                        data-prueba="plan-precio-iptv"
                    >
                        <template #trailing>
                            <span class="text-sm text-muted">Q</span>
                        </template>
                    </UInput>
                </UFormField>
            </div>
        </template>
    </div>
</template>
