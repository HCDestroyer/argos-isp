<script setup lang="ts">
/**
 * Ajustes › Sistema › Respaldos e importación (tableros `Respaldos` y `RespaldosMovil`, aprobados por
 * el PM el 13 dic 2026; ruta del contrato `respaldos-y-migracion.md` §7): pestañas Respaldos (la API
 * de A6), Importar (antes `/configuracion/importar`, la entrada y las corridas; el asistente sigue en
 * `/configuracion/respaldos/importar`) y Exportar (la exportación portable de la empresa activa, API
 * de A6 fase X, permiso `exportar.datos`). Todo es solo del admin: `respaldos.*` son de ver solo el
 * admin, Importar es del rol admin (decisión 24) y `exportar.datos` solo lo tiene el admin.
 * «Hacer respaldo ahora» y «Exportar datos de esta empresa» son nivel 0 (sin confirmar: no borran ni
 * cambian nada; pregunta 3 al PM).
 */
definePageMeta({ permiso: 'respaldos.ver' })

const { puede } = usePermisos()
const { pestanas, conBarra, pestana, actual } = usePestanaAjuste('respaldos')
const lista = useListaRespaldos()
const exportaciones = useListaExportaciones()

useHead(() => ({ title: `${actual.value?.etiqueta ?? 'Respaldos'} · Respaldos e importación · ArgosIsp` }))

const ICONOS_PESTANA: Record<string, string> = { respaldos: 'i-lucide-archive', importar: 'i-lucide-upload', exportar: 'i-lucide-share' }
const itemsPestanas = computed(() => pestanas.value.map(p => ({
    id: p.id,
    etiqueta: p.etiqueta,
    icono: ICONOS_PESTANA[p.id] ?? 'i-lucide-circle',
})))

/** La lista se lee al abrir la pestaña Respaldos (no al entrar por Importar). */
watch(pestana, (valor) => {
    if (valor === 'respaldos' && !lista.servicio.value && !lista.problema.value) {
        void lista.cargar()
    }
    if (valor === 'exportar' && !exportaciones.leida.value && !exportaciones.problema.value) {
        void exportaciones.cargar()
    }
}, { immediate: true })

/** El motivo junto al botón apagado (uno manual en curso o el servicio caído). */
const motivoBoton = computed(() => (lista.servicio.value ? lista.motivoSinRespaldar.value : null))
/** Lo mismo en Exportar: sin empresa, una en curso o la lista sin leer. */
const motivoExportar = computed(() => (exportaciones.cargando.value ? null : exportaciones.motivoSinExportar.value))
</script>

<template>
    <ConfiguracionMarco id="respaldos">
        <template #cabecera>
            <AjustesPestanas
                v-if="conBarra"
                v-model="pestana"
                :items="itemsPestanas"
            />
            <h2
                v-else
                class="text-[0.9375rem] font-semibold text-highlighted"
            >
                {{ actual?.etiqueta }}
            </h2>
            <div
                v-if="pestana === 'respaldos' && puede('respaldos.crear')"
                class="flex items-center gap-2 max-lg:hidden"
            >
                <span
                    v-if="motivoBoton"
                    class="text-xs text-muted"
                    data-prueba="motivo-sin-respaldar"
                >{{ motivoBoton }}</span>
                <UButton
                    label="Hacer respaldo ahora"
                    icon="i-lucide-archive"
                    class="glow-brand"
                    :disabled="!lista.puedeRespaldar.value"
                    :loading="lista.pidiendo.value"
                    data-prueba="respaldar-ahora"
                    @click="lista.respaldarAhora()"
                />
            </div>
            <div
                v-else-if="pestana === 'exportar' && puede('exportar.datos')"
                class="flex items-center gap-2 max-lg:hidden"
            >
                <span
                    v-if="motivoExportar"
                    class="text-xs text-muted"
                    data-prueba="motivo-sin-exportar"
                >{{ motivoExportar }}</span>
                <UButton
                    label="Exportar datos de esta empresa"
                    icon="i-lucide-upload"
                    class="glow-brand"
                    :disabled="!exportaciones.puedeExportar.value"
                    :loading="exportaciones.pidiendo.value"
                    data-prueba="exportar-ahora"
                    @click="exportaciones.exportar()"
                />
            </div>
        </template>

        <RespaldosLista
            v-if="pestana === 'respaldos'"
            :lista="lista"
        />
        <ImportarEntrada v-else-if="pestana === 'importar'" />
        <ExportarDatos
            v-else-if="pestana === 'exportar'"
            :lista="exportaciones"
        />

        <template #nota>
            <template v-if="pestana === 'respaldos'">
                <UIcon
                    name="i-lucide-shield-check"
                    class="size-3.5"
                />
                Solo el admin ve, pide, descarga y borra respaldos. Cada descarga queda en la bitácora con quién, desde dónde y con qué navegador.
            </template>
            <template v-else-if="pestana === 'exportar'">
                <UIcon
                    name="i-lucide-shield-check"
                    class="size-3.5"
                />
                Solo el admin exporta y descarga. Cada descarga queda en la bitácora con quién, desde dónde y con qué navegador.
            </template>
            <template v-else>
                <UIcon
                    name="i-lucide-info"
                    class="size-3.5"
                />
                Una importación en curso sigue en la isla de abajo aunque cambies de pantalla.
            </template>
        </template>

        <!-- Teléfono: la acción de la pestaña, fija abajo (tablero RespaldosMovil). -->
        <PanelBarraAccion
            v-if="pestana === 'respaldos' && puede('respaldos.crear')"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Hacer respaldo ahora"
                icon="i-lucide-archive"
                :disabled="!lista.puedeRespaldar.value"
                :loading="lista.pidiendo.value"
                data-prueba="respaldar-ahora-movil"
                @click="lista.respaldarAhora()"
            />
        </PanelBarraAccion>
        <PanelBarraAccion
            v-else-if="pestana === 'exportar' && puede('exportar.datos')"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Exportar datos de esta empresa"
                icon="i-lucide-upload"
                :disabled="!exportaciones.puedeExportar.value"
                :loading="exportaciones.pidiendo.value"
                data-prueba="exportar-ahora-movil"
                @click="exportaciones.exportar()"
            />
        </PanelBarraAccion>
        <PanelBarraAccion
            v-else-if="pestana === 'importar'"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Empezar importación"
                icon="i-lucide-list-ordered"
                :to="RUTA_ASISTENTE_IMPORTAR"
            />
        </PanelBarraAccion>
    </ConfiguracionMarco>
</template>
