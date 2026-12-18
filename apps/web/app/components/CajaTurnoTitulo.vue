<script setup lang="ts">
/**
 * Título de las ventanas de abrir y cerrar caja (diseño «Abrir y cerrar caja», aprobado por el PM
 * el 16 dic 2026, pieza 1): el ícono de caja, «Abrir Caja Central» / «Cerrar Caja Central» en
 * todos los pasos y quién y cuándo debajo. Va en el slot `#title` de `UModal` (es el nombre
 * accesible del diálogo); el centro, la ayuda y cerrar van en `CajaTurnoAcciones`.
 */
defineProps<{
    texto: string
    /** «Karla Ruiz (tú) · mar 16 dic · 07:58» / «… · abierta 07:58 · 8 h 44 min». */
    subtitulo: string
    /** En el teléfono: «Karla Ruiz (tú) · 07:58 · antes de cobrar» / «Paso 1 de 3 · Contar · abierta 07:58». */
    subtituloMovil?: string
}>()
</script>

<template>
    <span class="flex min-w-0 items-center gap-3">
        <span
            class="pastilla-icono hidden bg-(--ax-success-fondo) text-success sm:flex"
            aria-hidden="true"
        >
            <UIcon
                name="i-lucide-wallet-cards"
                class="size-5"
            />
        </span>
        <span class="flex min-w-0 flex-col">
            <span class="truncate">{{ texto }}</span>
            <span
                class="truncate text-xs font-normal text-muted"
                data-prueba="turno-subtitulo"
            >
                <span :class="subtituloMovil ? 'max-sm:hidden' : ''">{{ subtitulo }}</span>
                <span
                    v-if="subtituloMovil"
                    class="sm:hidden"
                >{{ subtituloMovil }}</span>
            </span>
        </span>
    </span>
</template>
