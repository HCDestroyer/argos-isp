<script setup lang="ts">
import type { SelectMenuItem } from '@nuxt/ui'

/**
 * «Empresa [Redes del Valle ▾] · De cada empresa» dentro de la tarjeta de un ajuste agrupado
 * (tableros Bancos y PortalCliente, PM 13 dic 2026): elige la empresa activa de todo el panel
 * (`useEmpresaActiva`; la página se vuelve a montar con su `X-Empresa-Id`). Con una sola empresa, o
 * llegando desde Empresas (`fija`), la empresa queda escrita y no se cambia aquí. Sin empresas no se
 * muestra (multiempresa: con una sola todo se comporta igual que antes).
 */
const props = withDefaults(defineProps<{
    /** Llegó desde Empresas con la empresa ya elegida: solo se muestra. */
    fija?: boolean
}>(), {
    fija: false,
})

const { eleccion, empresas, empresa, conSelector, elegir } = useEmpresaActiva()

const items = computed<SelectMenuItem[]>(() => empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id, icon: 'i-lucide-building' })))

const modelo = computed<number | undefined>({
    get: () => (typeof eleccion.value === 'number' ? eleccion.value : undefined),
    set: (valor) => {
        if (valor !== undefined) {
            elegir(valor)
        }
    },
})
</script>

<template>
    <div
        v-if="empresas.length"
        class="flex min-w-0 flex-wrap items-center gap-2"
        data-prueba="empresa-ajuste"
    >
        <span class="text-sm text-muted">Empresa</span>
        <USelectMenu
            v-if="conSelector && !props.fija"
            v-model="modelo"
            :items="items"
            value-key="value"
            :search-input="false"
            icon="i-lucide-building"
            placeholder="Elige una empresa"
            color="neutral"
            variant="outline"
            aria-label="Empresa"
            class="w-48 sm:w-56"
            data-prueba="empresa-ajuste-selector"
        />
        <UBadge
            v-else
            :label="empresa?.nombre_comercial ?? 'Todas las empresas'"
            icon="i-lucide-building"
            color="neutral"
            variant="outline"
            size="lg"
            class="border border-dashed border-(--ax-borde) font-semibold ring-0"
            data-prueba="empresa-ajuste-fija"
        />
        <UBadge
            label="De cada empresa"
            icon="i-lucide-building-2"
            color="neutral"
            variant="soft"
            class="rounded-full"
        />
    </div>
</template>
