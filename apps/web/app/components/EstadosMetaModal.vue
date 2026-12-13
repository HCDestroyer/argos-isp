<script setup lang="ts">
/**
 * «¿Qué significa cada estado?» (tablero `Avisos`, estado `m: ley`): los estados de Meta de una
 * plantilla de WhatsApp en palabras, con el código en gris y si se puede usar.
 */
const abierto = defineModel<boolean>('open', { default: false })
const estados = estadosMetaParaLeyenda()
</script>

<template>
    <UModal
        v-model:open="abierto"
        title="Qué significa cada estado de una plantilla"
        description="Los pone Meta (la empresa de WhatsApp). Solo «Aprobada» y «Aprobada, con aviso de calidad» se pueden usar para avisar; la segunda cuenta como «por revisar»."
        :ui="{ content: 'sm:max-w-2xl' }"
    >
        <template #body>
            <ul
                class="flex flex-col divide-y divide-default"
                data-prueba="leyenda-estados"
            >
                <li
                    v-for="estado in estados"
                    :key="estado.codigo"
                    class="flex flex-col gap-2 py-2.5 text-sm sm:flex-row sm:gap-3"
                    :data-estado-meta="estado.codigo"
                >
                    <div class="flex shrink-0 flex-col items-start gap-1 sm:w-56">
                        <UBadge
                            :label="estado.etiqueta"
                            :icon="estado.icono"
                            :color="estado.color"
                            variant="subtle"
                        />
                        <span class="font-mono text-xs text-muted">Meta: {{ estado.codigo }}</span>
                    </div>
                    <p class="min-w-0 flex-1 text-default">
                        {{ estado.descripcion }} <span
                            v-if="!estado.utilizable"
                            class="font-semibold"
                        >No se usa.</span>
                    </p>
                </li>
            </ul>
        </template>
        <template #footer>
            <div class="flex w-full justify-end">
                <UButton
                    label="Entendido"
                    @click="abierto = false"
                />
            </div>
        </template>
    </UModal>
</template>
