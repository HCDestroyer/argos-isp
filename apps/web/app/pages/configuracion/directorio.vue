<script setup lang="ts">
/**
 * Ajustes › Comunicación e integraciones › Directorio de clientes (tableros `DirServidores`,
 * `DirAlcance` y `DirCompartir`, aprobados por el PM el 26 dic 2026): una sola entrada con tres
 * pestañas, cada una con su permiso, como «Portal del cliente». Una pestaña sin permiso no aparece y,
 * si queda una sola, no hay barra.
 *
 * Optimización (pedido del PM): cada pestaña es un componente `Lazy*` que va en su propio chunk y
 * solo se descarga y lee sus datos al abrirla; las que no se abren no piden nada a la API.
 */
definePageMeta({ permiso: ['directorio.conexiones', 'directorio.alcance', 'directorio.exponer'] })

const { pestanas, conBarra, pestana, actual } = usePestanaAjuste('directorio-ajustes')

useHead(() => ({ title: `${actual.value?.etiqueta ?? 'Directorio de clientes'} · ArgosIsp` }))

const ICONOS_PESTANA: Record<string, string> = { servidores: 'i-lucide-server', alcances: 'i-lucide-users', compartir: 'i-lucide-send' }
const itemsPestanas = computed(() => pestanas.value.map(p => ({ id: p.id, etiqueta: p.etiqueta, icono: ICONOS_PESTANA[p.id] ?? 'i-lucide-circle' })))
</script>

<template>
    <ConfiguracionMarco id="directorio-ajustes">
        <template #cabecera>
            <AjustesPestanas
                v-if="conBarra"
                v-model="pestana"
                :items="itemsPestanas"
            />
            <h2
                v-else
                class="text-[0.9375rem] font-semibold text-highlighted"
                data-prueba="titulo-pestana-unica"
            >
                {{ actual?.etiqueta }}
            </h2>
        </template>

        <LazyDirectorioServidores v-if="pestana === 'servidores'" />
        <LazyDirectorioAlcance v-else-if="pestana === 'alcances'" />
        <LazyDirectorioCompartir v-else-if="pestana === 'compartir'" />
    </ConfiguracionMarco>
</template>
