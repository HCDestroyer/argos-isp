<script setup lang="ts">
/**
 * La clave guardada de un equipo (tablero `Pend1203EquiposCliente`, pendiente de aprobación, 4 dic
 * 2026): `••••••` con «Ver» y «Copiar» solo con permiso. Al verla se oculta sola a los 30 s y un aviso
 * dice que quedó registrado en la bitácora (la API audita cada lectura). Sin permiso, los botones quedan
 * deshabilitados con el motivo. Lo usan los equipos del cliente y la antena de la torre.
 */
const props = defineProps<{
    tieneClave: boolean
    puedeVer: boolean
    puedeCambiar: boolean
    /** «la antena del cliente de Rosa Méndez»: para el aviso. */
    que: string
    /** Lee la clave (auditado). */
    leer: () => Promise<Resultado<string | null>>
}>()
const emit = defineEmits<{ cambiar: [] }>()

const toast = useToast()
const visible = ref<string | null>(null)
const restante = ref(0)
const leyendo = ref(false)
let temporizador: ReturnType<typeof setInterval> | null = null

function ocultar() {
    visible.value = null
    restante.value = 0
    if (temporizador) {
        clearInterval(temporizador)
        temporizador = null
    }
}
onBeforeUnmount(ocultar)

async function obtener(): Promise<string | null> {
    if (visible.value) {
        return visible.value
    }
    leyendo.value = true
    const r = await props.leer()
    leyendo.value = false
    if (!r.ok) {
        toast.add({ title: 'No se pudo leer la clave', description: r.problema.detail ?? r.problema.title, icon: 'i-lucide-circle-alert', color: 'error' })
        return null
    }
    return r.data
}

async function ver() {
    const clave = await obtener()
    if (!clave) {
        return
    }
    visible.value = clave
    restante.value = SEGUNDOS_CLAVE_VISIBLE
    if (temporizador) {
        clearInterval(temporizador)
    }
    temporizador = setInterval(() => {
        restante.value--
        if (restante.value <= 0) {
            ocultar()
        }
    }, 1000)
    toast.add({ title: 'Quedó registrado en la bitácora', description: `Viste la clave de ${props.que}. Se oculta en ${SEGUNDOS_CLAVE_VISIBLE} s.`, icon: 'i-lucide-lock', color: 'neutral' })
}

async function copiar() {
    const clave = await obtener()
    if (!clave) {
        return
    }
    try {
        await navigator.clipboard.writeText(clave)
        toast.add({ title: 'Clave copiada', description: `La de ${props.que}. Quedó registrado en la bitácora.`, icon: 'i-lucide-copy', color: 'neutral' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar', description: 'El navegador no dio permiso para copiar. Usa «Ver».', icon: 'i-lucide-circle-alert', color: 'warning' })
    }
}

const motivo = 'Necesitas el permiso «Ver claves» para verla o copiarla'
</script>

<template>
    <span
        class="inline-flex flex-wrap items-center justify-end gap-1.5"
        data-prueba="clave-guardada"
        :data-visible="visible ? 'si' : 'no'"
    >
        <template v-if="tieneClave">
            <b
                v-if="visible"
                class="font-mono text-[0.8rem] text-highlighted"
                data-prueba="clave-valor"
            >{{ visible }}</b>
            <b
                v-else
                class="font-mono text-[0.8rem] tracking-[0.2em]"
                aria-label="Clave oculta"
            >••••••</b>
            <UBadge
                v-if="visible"
                :label="`Se oculta en ${restante} s`"
                icon="i-lucide-clock"
                color="warning"
                variant="soft"
                size="sm"
            />
            <UTooltip
                :text="puedeVer ? '' : motivo"
                :disabled="puedeVer"
            >
                <UButton
                    :label="visible ? 'Ocultar' : 'Ver'"
                    :icon="visible ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :disabled="!puedeVer"
                    :loading="leyendo && !visible"
                    :title="puedeVer ? undefined : motivo"
                    data-prueba="clave-ver"
                    @click="visible ? ocultar() : ver()"
                />
            </UTooltip>
            <UButton
                label="Copiar"
                icon="i-lucide-copy"
                color="neutral"
                variant="ghost"
                size="xs"
                :disabled="!puedeVer"
                :title="puedeVer ? undefined : motivo"
                data-prueba="clave-copiar"
                @click="copiar()"
            />
        </template>
        <span
            v-else
            class="text-sm text-muted"
        >Sin clave anotada</span>
        <UButton
            v-if="puedeCambiar"
            :label="tieneClave ? 'Cambiar clave' : 'Anotar clave'"
            variant="link"
            size="xs"
            class="px-1"
            data-prueba="clave-cambiar"
            @click="emit('cambiar')"
        />
    </span>
</template>
