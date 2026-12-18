<script setup lang="ts">
/**
 * Visor del comprobante de un pago (tableros `AdjPago` y `AdjPagoMovil`, estado `visor`): la foto
 * con acercar y girar, o el PDF; «Descargar» guarda el archivo. En el teléfono, a pantalla completa.
 * Recibe una URL de objeto (`URL.createObjectURL`) que libera quien la creó.
 */
const props = withDefaults(defineProps<{
    url: string | null
    nombre: string
    tipo: string
    /** Línea bajo el nombre: «JPG · 1.8 MB · lo subió Karla Ruiz al cobrar». */
    detalle?: string
    /** Con `false`, sin «Descargar» (el archivo aún no es del pago). */
    descargable?: boolean
}>(), {
    detalle: undefined,
    descargable: true,
})

const abierto = defineModel<boolean>('open', { default: false })
const telefono = useTelefono()

const zoom = ref(1)
const giro = ref(0)
const esPdf = computed(() => esPdfComprobante(props.tipo))

watch(abierto, (valor) => {
    if (valor) {
        zoom.value = 1
        giro.value = 0
    }
})

function descargar() {
    if (!props.url) {
        return
    }
    const enlace = document.createElement('a')
    enlace.href = props.url
    enlace.download = props.nombre
    enlace.click()
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="nombre"
        :description="detalle ?? etiquetaTipoComprobante(tipo)"
        :fullscreen="telefono"
        :ui="{ content: telefono ? '' : 'sm:max-w-3xl', body: 'flex min-h-0 flex-1 items-center justify-center overflow-auto bg-(--ax-panel) p-2 sm:p-4', footer: 'justify-between gap-2' }"
        data-prueba="visor-comprobante"
    >
        <template #body>
            <USkeleton
                v-if="!url"
                class="h-80 w-full"
            />
            <iframe
                v-else-if="esPdf"
                :src="url"
                :title="nombre"
                class="h-[70vh] w-full rounded-lg bg-white"
            />
            <img
                v-else
                :src="url"
                :alt="`Comprobante ${nombre}`"
                class="max-h-[70vh] max-w-full rounded-lg object-contain transition-transform motion-reduce:transition-none"
                :style="{ transform: `scale(${zoom}) rotate(${giro}deg)` }"
            >
        </template>
        <template #footer>
            <div
                v-if="!esPdf"
                class="flex items-center gap-1"
            >
                <UButton
                    icon="i-lucide-zoom-out"
                    color="neutral"
                    variant="outline"
                    aria-label="Alejar"
                    :disabled="zoom <= 0.5"
                    @click="zoom = Math.max(0.5, zoom - 0.25)"
                />
                <UButton
                    icon="i-lucide-zoom-in"
                    color="neutral"
                    variant="outline"
                    aria-label="Acercar"
                    :disabled="zoom >= 3"
                    @click="zoom = Math.min(3, zoom + 0.25)"
                />
                <UButton
                    icon="i-lucide-rotate-cw"
                    color="neutral"
                    variant="outline"
                    aria-label="Girar"
                    @click="giro = (giro + 90) % 360"
                />
            </div>
            <span v-else />
            <div class="flex items-center gap-2">
                <UButton
                    v-if="descargable && url"
                    label="Descargar"
                    icon="i-lucide-download"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    data-prueba="descargar-comprobante"
                    @click="descargar"
                />
                <UButton
                    label="Cerrar"
                    color="neutral"
                    variant="ghost"
                    @click="abierto = false"
                />
            </div>
        </template>
    </UModal>
</template>
