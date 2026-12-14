<script setup lang="ts">
/**
 * Panel de un aviso de WhatsApp por Iris (tablero `Avisos`, estados `pla` y `plr`; teléfono, pantalla
 * completa): qué pasa con ese aviso, «Avisar por WhatsApp», la vista previa como burbuja de chat con
 * lo que llena Argos resaltado y la plantilla de Iris (nombre, idioma, tipo y estado de Meta en
 * palabras con el código en gris debajo). El texto se cambia solo en Iris; «Abrir en Iris» abre la
 * plantilla con autologin (contrato Iris 0.16.1) y solo aparece si trae `ruta` y se puede abrir.
 */
const props = defineProps<{
    fila: FilaAvisoWhatsapp | null
    /** «Avisos a clientes por WhatsApp»; `null` si no se pudo leer la configuración. */
    canalActivo: boolean | null
    editable: boolean
    /** `iris.ver` e `iris.abrir`: sin ellos no hay «Abrir en Iris». */
    puedeAbrir: boolean
    /** Se está pidiendo el ticket de autologin de esta plantilla. */
    abriendo?: boolean
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ cambiar: [fila: FilaAvisoWhatsapp, valor: boolean], abrir: [ruta: string] }>()

const explicacion = computed(() => {
    const fila = props.fila
    if (!fila) {
        return null
    }
    if (fila.comoSale === 'apagado') {
        return { color: 'neutral' as const, icono: 'i-lucide-ban', titulo: 'WhatsApp apagado para este aviso.', texto: 'Sale por correo y Telegram con el texto de «Avisos y textos».' }
    }
    if (fila.comoSale === 'whatsapp' && fila.estado?.codigo === 'APPROVED') {
        return { color: 'success' as const, icono: 'i-lucide-message-circle', titulo: 'Sale por WhatsApp.', texto: 'Iris lo manda con esta plantilla aprobada por Meta. Iris elige un solo canal: Argos no repite el aviso por correo ni Telegram.' }
    }
    if (fila.comoSale === 'whatsapp') {
        return { color: 'warning' as const, icono: 'i-lucide-triangle-alert', titulo: 'Sale por WhatsApp, pero está por revisar.', texto: fila.estado?.descripcion ?? '' }
    }
    const color = fila.estado?.color === 'error' ? 'error' as const : fila.estado?.color === 'warning' ? 'warning' as const : 'info' as const
    return {
        color,
        icono: fila.estado?.icono ?? 'i-lucide-info',
        titulo: 'Este aviso sale con el texto de Argos.',
        texto: `Mientras la plantilla no esté aprobada, el cliente lo recibe por correo y Telegram con el texto de «Avisos y textos». ${fila.estado?.descripcion ?? 'Iris no tiene plantilla para este aviso.'}`,
    }
})

const partes = computed(() => partesVistaPrevia(props.fila?.plantilla?.vista_previa ?? ''))

/** `ruta` de la plantilla en Iris (0.16.1) si se puede abrir; sin ella, no hay botón. */
const rutaIris = computed(() => (props.puedeAbrir ? props.fila?.plantilla?.ruta ?? null : null))

function abrirIris() {
    if (rutaIris.value) {
        emit('abrir', rutaIris.value)
    }
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :title="fila?.nombre ?? 'Aviso'"
        :ui="{ content: 'sm:max-w-md', body: 'flex flex-col gap-5' }"
    >
        <template #description>
            <span v-if="fila">{{ fila.cuando }} · <span class="font-mono text-xs">{{ fila.codigo }}</span></span>
        </template>
        <template #body>
            <template v-if="fila && explicacion">
                <UAlert
                    :color="explicacion.color"
                    variant="subtle"
                    :icon="explicacion.icono"
                    :title="explicacion.titulo"
                    :description="explicacion.texto"
                    data-prueba="explicacion-aviso"
                />
                <USwitch
                    v-if="fila.whatsapp !== null && canalActivo !== null"
                    color="success"
                    :model-value="fila.whatsapp"
                    :disabled="!editable"
                    label="Avisar por WhatsApp"
                    description="Apagado, este aviso no sale por WhatsApp aunque la plantilla esté aprobada; sale por correo y Telegram."
                    data-prueba="avisar-por-whatsapp"
                    @update:model-value="emit('cambiar', fila, $event)"
                />

                <section class="flex flex-col gap-2">
                    <h3 class="text-xs font-semibold tracking-wide text-muted uppercase">
                        Vista previa
                    </h3>
                    <div
                        v-if="fila.plantilla?.vista_previa"
                        class="flex flex-col rounded-2xl bg-[#EFEAE2] p-3 dark:bg-[#0B141A]"
                        aria-label="Vista previa del mensaje"
                        data-prueba="vista-previa-whatsapp"
                    >
                        <p class="max-w-[92%] self-start rounded-[4px_14px_14px_14px] bg-white px-3 py-2 text-sm leading-relaxed text-[#111B21] shadow-sm dark:bg-[#1F2C34] dark:text-[#E9EDEF] dark:shadow-none">
                            <template
                                v-for="(parte, i) in partes"
                                :key="i"
                            >
                                <span
                                    v-if="parte.variable"
                                    class="rounded-md bg-primary/15 px-1 text-[13px] font-semibold text-primary dark:text-primary-300"
                                >{{ parte.texto }}</span>
                                <template v-else>
                                    {{ parte.texto }}
                                </template>
                            </template>
                        </p>
                    </div>
                    <p
                        v-else
                        class="text-sm text-muted"
                    >
                        Iris no mandó vista previa de esta plantilla.
                    </p>
                    <p
                        v-if="fila.plantilla?.vista_previa"
                        class="text-xs text-muted"
                    >
                        Así lo ve el cliente. Lo resaltado lo llena Argos con sus datos.
                    </p>
                </section>

                <section class="flex flex-col gap-2">
                    <h3 class="text-xs font-semibold tracking-wide text-muted uppercase">
                        Lo que llena Argos
                    </h3>
                    <dl
                        v-if="fila.variables.length"
                        class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-sm"
                    >
                        <template
                            v-for="variable in fila.variables"
                            :key="variable"
                        >
                            <dt>
                                <span class="inline-block min-w-16 rounded-md bg-primary/15 px-1.5 font-mono text-[13px] font-semibold text-primary dark:text-primary-300">{{ variable }}</span>
                            </dt>
                            <dd class="text-muted">
                                {{ VARIABLES_AVISO_WHATSAPP[variable] ?? variable }}
                            </dd>
                        </template>
                    </dl>
                    <p
                        v-else
                        class="text-sm text-muted"
                    >
                        Este aviso no lleva datos del cliente: el texto sale igual para todos.
                    </p>
                </section>

                <section class="flex flex-col">
                    <h3 class="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
                        La plantilla en Iris
                    </h3>
                    <dl
                        v-if="fila.plantilla && fila.estado"
                        class="flex flex-col divide-y divide-default text-sm"
                        data-prueba="plantilla-iris"
                    >
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Nombre
                            </dt>
                            <dd class="font-mono text-[13px] break-all">
                                {{ fila.plantilla.nombre }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Idioma
                            </dt>
                            <dd>{{ fila.plantilla.idioma ? (IDIOMAS_PLANTILLA[fila.plantilla.idioma] ?? fila.plantilla.idioma) : '—' }}</dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Tipo
                            </dt>
                            <dd>{{ fila.plantilla.categoria ? (CATEGORIAS_PLANTILLA[fila.plantilla.categoria] ?? fila.plantilla.categoria) : '—' }}</dd>
                        </div>
                        <div class="flex items-start justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Estado
                            </dt>
                            <dd class="flex flex-col items-end gap-1">
                                <UBadge
                                    :label="fila.estado.etiqueta"
                                    :icon="fila.estado.icono"
                                    :color="fila.estado.color"
                                    variant="subtle"
                                />
                                <span
                                    class="font-mono text-xs text-muted"
                                    data-prueba="codigo-meta"
                                >Meta: {{ fila.estado.codigo }}</span>
                            </dd>
                        </div>
                    </dl>
                    <p
                        v-else
                        class="text-sm text-muted"
                    >
                        Iris no tiene plantilla para este aviso: sale con el texto de Argos.
                    </p>
                </section>
            </template>
        </template>
        <template #footer>
            <div class="flex w-full items-center gap-3">
                <p class="flex-1 text-xs text-muted">
                    {{ rutaIris ? 'El texto se cambia solo en Iris. «Abrir en Iris» abre esta plantilla con tu usuario de Iris.' : 'El texto se cambia solo en Iris.' }}
                </p>
                <UButton
                    v-if="rutaIris"
                    label="Abrir en Iris"
                    icon="i-lucide-external-link"
                    color="neutral"
                    variant="outline"
                    :loading="abriendo"
                    data-prueba="abrir-en-iris"
                    @click="abrirIris"
                />
            </div>
        </template>
    </USlideover>
</template>
