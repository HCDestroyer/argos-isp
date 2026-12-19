<script setup lang="ts">
/**
 * «En Nodo» de un plan con IPTV (tablero `TvNodoPlan`, `{"s":…}`): al día, enviando, rechazado, no
 * respondió, nunca enviado o Nodo apagado, con «Reintentar» o «Enviar a Nodo»
 * (`POST /planes/:id/sincronizar-nodo`, `planes.sincronizar_nodo`) y el enlace a sus envíos.
 */
const props = defineProps<{
    plan: Plan
}>()
const emit = defineEmits<{ sincronizado: [plan: Plan] }>()

const { puede } = usePermisos()
const toast = useToast()

const estado = computed(() => estadoPlanNodo(props.plan.nodo, (props.plan.componentes ?? []).includes('iptv')))
const enviando = ref(false)
let clave = nuevaClaveIdempotencia()

async function sincronizar() {
    enviando.value = true
    const r = await usePlanes().sincronizarNodo(props.plan.id, clave)
    enviando.value = false
    if (!r.ok) {
        toast.add({ title: 'No se pudo enviar a Nodo', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
        return
    }
    clave = nuevaClaveIdempotencia()
    emit('sincronizado', r.data.plan)
    toast.add(r.data.encolado
        ? { title: 'Enviando a Nodo', description: props.plan.nombre, color: 'success', icon: 'i-lucide-send' }
        : { title: 'Nodo está apagado', description: 'Enciéndelo en Ajustes › Integraciones › Nodo para mandar el plan.', color: 'warning', icon: 'i-lucide-power-off' })
}
</script>

<template>
    <div
        v-if="estado"
        class="flex flex-col gap-2 rounded-2xl border border-(--ax-borde) bg-(--ax-tarjeta) p-4"
        data-prueba="plan-nodo"
    >
        <span class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon
                name="i-lucide-cloud"
                class="size-4"
            />
            En Nodo
        </span>
        <UBadge
            :label="estado.etiqueta"
            :icon="estado.icono"
            :color="estado.color"
            variant="subtle"
            class="self-start"
            data-prueba="plan-nodo-estado"
        />
        <p class="text-sm text-muted">
            {{ estado.texto }}
        </p>
        <div class="flex flex-wrap items-center gap-3">
            <UButton
                v-if="estado.reintentar && puede('planes.sincronizar_nodo')"
                :label="plan.nodo ? 'Reintentar' : 'Enviar a Nodo'"
                icon="i-lucide-refresh-cw"
                size="sm"
                :loading="enviando"
                data-prueba="plan-nodo-reintentar"
                @click="sincronizar"
            />
            <UButton
                v-if="puede('nodo.ver')"
                label="Ver envíos del plan"
                variant="link"
                size="sm"
                class="px-0"
                to="/configuracion/integraciones/nodo?pestana=envios"
            />
        </div>
    </div>
</template>
