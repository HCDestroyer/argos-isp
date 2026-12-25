<script setup lang="ts">
/**
 * Detalle de un respaldo (panel lateral del tablero Respaldos, PM 13 dic 2026): estado, clave,
 * fecha, quién lo pidió, cuánto duró, archivo, tamaño, filas y versión de Argos; los comprobantes;
 * el SHA-256 para verificar la descarga y su `.sha256`. Abajo, Borrar (solo manuales y listos),
 * Comprobantes y Descargar respaldo: la página confirma cada uno.
 */
const props = defineProps<{
    respaldo: Respaldo | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
    descargar: [parte: ParteRespaldo]
    borrar: []
}>()

const { puede } = usePermisos()
const toast = useToast()

const fecha = computed(() => (props.respaldo ? fechaRespaldo(props.respaldo) : null))
const tipo = computed(() => (props.respaldo ? tipoRespaldo(props.respaldo) : null))
const estado = computed(() => (props.respaldo ? estadoRespaldo(props.respaldo) : null))
const donde = computed(() => (props.respaldo ? ubicacionRespaldo(props.respaldo.ubicacion) : null))

const filas = computed<{ etiqueta: string, valor: string, mono?: boolean }[]>(() => {
    const r = props.respaldo
    if (!r) {
        return []
    }
    return [
        { etiqueta: 'Clave', valor: r.clave ?? '—', mono: true },
        { etiqueta: 'Fecha del respaldo', valor: fecha.value ? `${fecha.value.dia} · ${fecha.value.hora}` : '—' },
        { etiqueta: 'Pedido por', valor: r.solicitado_por ? `${r.solicitado_por.nombre} · ${formatearHora(r.solicitado_en)}` : 'El respaldo diario' },
        { etiqueta: 'Duró', valor: duracionRespaldo(r) ?? '—' },
        { etiqueta: 'Archivo', valor: r.archivo ?? '—', mono: true },
        { etiqueta: 'Tamaño', valor: formatearTamanoRespaldo(r.tamano_bytes) },
        { etiqueta: 'Filas', valor: r.filas_total === null ? '—' : formatearEntero(r.filas_total) },
        { etiqueta: 'Versión de Argos', valor: r.version_argosisp ? `${r.version_argosisp}${r.ultima_migracion ? ` · última migración ${r.ultima_migracion}` : ''}` : '—' },
    ]
})

async function copiarSha() {
    const sha = props.respaldo?.sha256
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
        :title="fecha ? `Respaldo del ${fecha.dia} · ${fecha.hora}` : 'Respaldo'"
        :description="tipo ? `${tipo.tipo}${respaldo?.solicitado_por ? ` · pedido por ${respaldo.solicitado_por.nombre}` : ' · el respaldo diario'}` : undefined"
        :ui="{ content: 'sm:max-w-[32.5rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]' }"
    >
        <template #body>
            <div
                v-if="respaldo && estado"
                class="flex flex-col gap-4"
                data-prueba="detalle-respaldo"
            >
                <div class="flex flex-wrap gap-2">
                    <UBadge
                        :label="estado.etiqueta"
                        :icon="estado.icono"
                        :color="estado.color"
                        variant="subtle"
                    />
                    <UBadge
                        v-if="respaldo.verificado"
                        label="Verificado"
                        icon="i-lucide-shield-check"
                        color="success"
                        variant="subtle"
                    />
                    <UBadge
                        v-if="donde"
                        :label="donde.etiqueta"
                        :icon="donde.icono"
                        :color="donde.color"
                        variant="subtle"
                    />
                </div>
                <p
                    v-if="respaldo.estado !== 'listo' || respaldo.aviso"
                    class="text-sm text-muted"
                >
                    {{ estado.nota }}
                </p>
                <p
                    v-if="motivoUbicacion(respaldo)"
                    class="flex items-start gap-1.5 text-sm text-warning"
                    data-prueba="detalle-motivo-ubicacion"
                >
                    <UIcon
                        name="i-lucide-cloud-off"
                        class="mt-0.5 size-4 shrink-0"
                    />
                    <span>{{ motivoUbicacion(respaldo) }}</span>
                </p>
                <dl class="grid grid-cols-[8.75rem_minmax(0,1fr)] gap-x-3.5 gap-y-2 text-sm">
                    <template
                        v-for="fila in filas"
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
                    v-if="respaldo.comprobantes"
                    class="flex flex-col gap-2 border-t border-(--ax-borde) pt-3"
                >
                    <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                        Comprobantes
                    </h3>
                    <dl class="grid grid-cols-[8.75rem_minmax(0,1fr)] gap-x-3.5 gap-y-2 text-sm">
                        <dt class="text-muted">
                            Archivo
                        </dt>
                        <dd class="font-mono text-xs/5 break-all text-highlighted">
                            {{ respaldo.comprobantes.archivo }}
                        </dd>
                        <dt class="text-muted">
                            Tamaño
                        </dt>
                        <dd class="font-semibold tabular-nums text-highlighted">
                            {{ formatearTamanoRespaldo(respaldo.comprobantes.tamano_bytes) }}<template v-if="respaldo.comprobantes.archivos !== null">
                                · {{ formatearEntero(respaldo.comprobantes.archivos) }} archivos
                            </template>
                        </dd>
                    </dl>
                </section>

                <section
                    v-if="respaldo.sha256"
                    class="flex flex-col gap-2 border-t border-(--ax-borde) pt-3"
                >
                    <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                        Para verificar la descarga
                    </h3>
                    <div class="flex items-center gap-2 rounded-xl bg-(--ax-panel) px-3.5 py-2.5">
                        <span
                            class="min-w-0 flex-1 font-mono text-xs break-all text-highlighted"
                            :title="respaldo.sha256"
                            data-prueba="sha-respaldo"
                        >SHA-256 {{ shaCorto(respaldo.sha256) }}</span>
                        <UButton
                            icon="i-lucide-copy"
                            color="neutral"
                            variant="ghost"
                            size="sm"
                            aria-label="Copiar el SHA-256"
                            @click="copiarSha"
                        />
                    </div>
                    <ULink
                        :to="useRespaldos().urlSha256(respaldo.id)"
                        external
                        target="_blank"
                        class="self-start text-sm font-semibold text-primary hover:underline"
                    >
                        Descargar el archivo .sha256
                    </ULink>
                </section>
            </div>
        </template>
        <template
            v-if="respaldo"
            #footer
        >
            <div class="flex w-full flex-wrap items-center gap-2">
                <UButton
                    v-if="respaldo.borrable && puede('respaldos.borrar')"
                    label="Borrar"
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="outline"
                    data-prueba="detalle-borrar"
                    @click="emit('borrar')"
                />
                <span class="flex-1" />
                <template v-if="respaldo.descargable && puede('respaldos.descargar')">
                    <UButton
                        v-if="respaldo.comprobantes"
                        label="Comprobantes"
                        icon="i-lucide-download"
                        color="neutral"
                        variant="outline"
                        @click="emit('descargar', 'comprobantes')"
                    />
                    <UButton
                        label="Descargar respaldo"
                        icon="i-lucide-download"
                        data-prueba="detalle-descargar"
                        @click="emit('descargar', 'dump')"
                    />
                </template>
                <span
                    v-else-if="respaldo.estado === 'listo' && respaldo.cifrado === false"
                    class="inline-flex items-center gap-1.5 text-sm text-muted"
                >
                    <UIcon
                        name="i-lucide-lock"
                        class="size-4"
                    />No se descarga: no está cifrado con age
                </span>
            </div>
        </template>
    </USlideover>
</template>
