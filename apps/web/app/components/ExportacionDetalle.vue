<script setup lang="ts">
/**
 * Detalle de una exportación (panel lateral, mismo patrón que `RespaldoDetalle`): estado, fecha,
 * quién la pidió, cuánto duró, archivo y tamaño; las filas de cada CSV, los totales de dinero del
 * archivo (los mismos del LEEME) y el SHA-256 para verificar la descarga. Abajo, Descargar: la
 * página confirma.
 */
const props = defineProps<{
    exportacion: Exportacion | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
    descargar: []
    reintentar: []
}>()

const { puede } = usePermisos()
const toast = useToast()

const fecha = computed(() => (props.exportacion ? fechaExportacion(props.exportacion) : null))
const estado = computed(() => (props.exportacion ? estadoExportacion(props.exportacion) : null))

const datos = computed<{ etiqueta: string, valor: string, mono?: boolean }[]>(() => {
    const e = props.exportacion
    if (!e) {
        return []
    }
    return [
        { etiqueta: 'Pedida por', valor: e.solicitada_por ? `${e.solicitada_por.nombre} · ${formatearHora(e.solicitada_en)}` : 'Desde la consola' },
        { etiqueta: 'Duró', valor: duracionExportacion(e) ?? '—' },
        { etiqueta: 'Archivo', valor: e.archivo ?? '—', mono: true },
        { etiqueta: 'Tamaño', valor: formatearTamanoExportacion(e.tamano_bytes) },
        { etiqueta: 'Filas', valor: filasExportacion(e) === null ? '—' : formatearEntero(filasExportacion(e) ?? 0) },
    ]
})

const totales = computed<{ etiqueta: string, valor: string }[]>(() => {
    const t = props.exportacion?.totales
    if (!t) {
        return []
    }
    return [
        { etiqueta: 'Saldo de clientes', valor: formatearQuetzales(t.saldo_total) },
        { etiqueta: 'Facturado', valor: formatearQuetzales(t.facturado) },
        { etiqueta: 'Pagado en facturas', valor: formatearQuetzales(t.pagado_en_facturas) },
        { etiqueta: 'Pagos', valor: formatearQuetzales(t.pagos) },
        { etiqueta: 'Promesas vigentes', valor: formatearQuetzales(t.promesas) },
    ]
})

async function copiarSha() {
    const sha = props.exportacion?.sha256
    if (!sha) {
        return
    }
    try {
        await navigator.clipboard.writeText(sha)
        toast.add({ title: 'SHA-256 copiado', color: 'success', icon: 'i-lucide-copy-check' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar', description: 'Selecciónalo y cópialo a mano.', color: 'error', icon: 'i-lucide-circle-alert' })
    }
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :title="fecha ? `Exportación del ${fecha.dia} · ${fecha.hora}` : 'Exportación'"
        description="CSV en el formato de «Importar», con LEEME y manifiesto"
        :ui="{ content: 'sm:max-w-[32.5rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]' }"
    >
        <template #body>
            <div
                v-if="exportacion && estado"
                class="flex flex-col gap-4"
                data-prueba="detalle-exportacion"
            >
                <div class="flex flex-wrap items-center gap-2">
                    <UBadge
                        :label="estado.etiqueta"
                        :icon="estado.icono"
                        :color="estado.color"
                        variant="subtle"
                        :ui="{ leadingIcon: exportacion.estado === 'generando' ? 'animate-spin' : '' }"
                    />
                    <span class="text-sm text-muted">{{ estado.nota }}</span>
                </div>
                <dl class="grid grid-cols-[8.75rem_minmax(0,1fr)] gap-x-3.5 gap-y-2 text-sm">
                    <template
                        v-for="fila in datos"
                        :key="fila.etiqueta"
                    >
                        <dt class="text-muted">
                            {{ fila.etiqueta }}
                        </dt>
                        <dd
                            class="break-all text-highlighted"
                            :class="fila.mono ? 'font-mono text-xs/5' : 'font-semibold tabular-nums'"
                        >
                            {{ fila.valor }}
                        </dd>
                    </template>
                </dl>

                <section
                    v-if="exportacion.filas"
                    class="flex flex-col gap-2 border-t border-(--ax-borde) pt-3"
                >
                    <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                        Filas de cada archivo
                    </h3>
                    <dl
                        class="grid grid-cols-2 gap-x-3.5 gap-y-1.5 text-sm sm:grid-cols-3"
                        data-prueba="filas-exportacion"
                    >
                        <div
                            v-for="a in ARCHIVOS_EXPORTACION"
                            :key="a.entidad"
                            class="flex items-baseline justify-between gap-2 rounded-lg bg-(--ax-panel) px-2.5 py-1.5"
                        >
                            <dt class="text-muted">
                                {{ a.etiqueta }}
                            </dt>
                            <dd class="font-semibold text-highlighted tabular-nums">
                                {{ formatearEntero(exportacion.filas[a.entidad]) }}
                            </dd>
                        </div>
                    </dl>
                </section>

                <section
                    v-if="totales.length"
                    class="flex flex-col gap-2 border-t border-(--ax-borde) pt-3"
                >
                    <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                        Totales del archivo
                    </h3>
                    <dl
                        class="grid grid-cols-[8.75rem_minmax(0,1fr)] gap-x-3.5 gap-y-2 text-sm"
                        data-prueba="totales-exportacion"
                    >
                        <template
                            v-for="t in totales"
                            :key="t.etiqueta"
                        >
                            <dt class="text-muted">
                                {{ t.etiqueta }}
                            </dt>
                            <dd class="font-semibold text-highlighted tabular-nums">
                                {{ t.valor }}
                            </dd>
                        </template>
                    </dl>
                    <p class="text-xs text-muted">
                        Son los mismos del LEEME: al importar el archivo en otra instalación deben quedar iguales.
                    </p>
                </section>

                <section
                    v-if="exportacion.sha256"
                    class="flex flex-col gap-2 border-t border-(--ax-borde) pt-3"
                >
                    <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                        Para verificar la descarga
                    </h3>
                    <div class="flex items-center gap-2 rounded-xl bg-(--ax-panel) px-3.5 py-2.5">
                        <span
                            class="min-w-0 flex-1 font-mono text-xs break-all text-highlighted"
                            :title="exportacion.sha256"
                            data-prueba="sha-exportacion"
                        >SHA-256 {{ shaCorto(exportacion.sha256) }}</span>
                        <UButton
                            icon="i-lucide-copy"
                            color="neutral"
                            variant="ghost"
                            size="sm"
                            aria-label="Copiar el SHA-256"
                            @click="copiarSha"
                        />
                    </div>
                </section>
            </div>
        </template>
        <template
            v-if="exportacion"
            #footer
        >
            <div class="flex w-full flex-wrap items-center justify-end gap-2">
                <UButton
                    v-if="exportacion.descargable && puede('exportar.datos')"
                    label="Descargar"
                    icon="i-lucide-download"
                    data-prueba="detalle-descargar-exportacion"
                    @click="emit('descargar')"
                />
                <UButton
                    v-else-if="exportacion.estado === 'fallida' && puede('exportar.datos')"
                    label="Reintentar"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="outline"
                    @click="emit('reintentar')"
                />
            </div>
        </template>
    </USlideover>
</template>
