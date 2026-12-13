<script setup lang="ts">
/**
 * Ajustes › Facturación y cobro › Bancos (tableros `Bancos` y `BancosMovil`, aprobados por el PM el
 * 13 dic 2026): una entrada con dos pestañas, «Cuentas propias» (de cada empresa; antes
 * `/configuracion/cuentas-bancarias`) y «Bancos de origen» (el catálogo para todas las empresas;
 * antes `/configuracion/bancos-origen`). La pestaña va en `?pestana=`. Desde Empresas › «Cuentas
 * bancarias» se llega con `?pestana=cuentas&empresa=<id>`: la empresa ya elegida, el aviso «Vienes
 * de Empresas › …» y «Volver a Empresas». La lista resalta «Bancos»: es siempre la misma pantalla.
 */
definePageMeta({ permiso: 'cuentas_bancarias.ver' })

const route = useRoute()
const { puede, enlace } = usePermisos()
const { empresas, empresa: empresaActiva, eleccion, elegir } = useEmpresaActiva()
const { pestanas, pestana } = usePestanaAjuste('bancos')

useHead(() => ({ title: `${pestana.value === 'origen' ? 'Bancos de origen' : 'Cuentas propias'} · Bancos · ArgosIsp` }))

const ICONOS_PESTANA: Record<string, string> = { cuentas: 'i-lucide-landmark', origen: 'i-lucide-list' }
const itemsPestanas = computed(() => pestanas.value.map(p => ({ id: p.id, etiqueta: p.etiqueta, icono: ICONOS_PESTANA[p.id] ?? 'i-lucide-circle' })))

/** Llegó desde Empresas con `empresa=<id>`: esa empresa queda elegida en todo el panel. */
const desdeEmpresa = computed(() => {
    const id = Number(route.query.empresa)
    return Number.isInteger(id) && id > 0 ? empresas.value.find(e => e.id === id) ?? null : null
})
watch(desdeEmpresa, (empresa) => {
    if (empresa && eleccion.value !== empresa.id) {
        elegir(empresa.id)
    }
}, { immediate: true })

/** «Volver a Empresas» solo si se puede abrir Empresas. */
const volverEmpresas = computed(() => (desdeEmpresa.value ? enlace(`${RUTA_EMPRESA_CONFIG}?empresa=${desdeEmpresa.value.id}`) : undefined))

const cuentas = useTemplateRef<{ nueva: () => void }>('cuentas')
const origen = useTemplateRef<{ nuevo: () => void }>('origen')

const accion = computed(() => (pestana.value === 'origen'
    ? (puede('bancos_origen.crear') ? { etiqueta: 'Agregar banco', prueba: 'agregar-banco', alElegir: () => origen.value?.nuevo() } : null)
    : (puede('cuentas_bancarias.editar') ? { etiqueta: 'Agregar cuenta', prueba: 'agregar-cuenta', alElegir: () => cuentas.value?.nueva() } : null)))
</script>

<template>
    <ConfiguracionMarco id="bancos">
        <template
            v-if="desdeEmpresa"
            #alcance
        >
            <UAlert
                color="info"
                variant="subtle"
                icon="i-lucide-building-2"
                :actions="volverEmpresas ? [{ label: 'Volver a Empresas', icon: 'i-lucide-chevron-left', color: 'neutral', variant: 'outline', to: volverEmpresas }] : []"
                orientation="horizontal"
                data-prueba="vienes-de-empresas"
            >
                <template #description>
                    <strong class="font-semibold">Vienes de Empresas › {{ desdeEmpresa.nombre_comercial }}.</strong> Estás en sus cuentas propias, con la empresa ya elegida.
                </template>
            </UAlert>
        </template>

        <template #cabecera>
            <AjustesPestanas
                v-model="pestana"
                :items="itemsPestanas"
            />
            <UButton
                v-if="accion"
                :label="accion.etiqueta"
                icon="i-lucide-plus"
                class="glow-brand max-lg:hidden"
                :data-prueba="accion.prueba"
                @click="accion.alElegir"
            />
        </template>

        <BancosCuentasPropias
            v-if="pestana === 'cuentas'"
            ref="cuentas"
            :empresa-fija="desdeEmpresa !== null"
        />
        <BancosOrigenCatalogo
            v-else
            ref="origen"
        />

        <template #nota>
            <UIcon
                name="i-lucide-info"
                class="size-3.5"
            />
            <template v-if="pestana === 'cuentas'">
                También se abre desde Empresas ›<template v-if="empresaActiva">
                    {{ empresaActiva.nombre_comercial }} ›
                </template> «Cuentas bancarias», con la empresa ya elegida.
            </template>
            <template v-else>
                El catálogo es uno para todas las empresas; ocultar un banco solo cambia la empresa elegida.
            </template>
        </template>

        <!-- Teléfono: la acción de la pestaña, fija abajo (tablero BancosMovil). -->
        <PanelBarraAccion
            v-if="accion"
            estirar
            class="lg:hidden"
        >
            <UButton
                :label="accion.etiqueta"
                icon="i-lucide-plus"
                :data-prueba="`${accion.prueba}-movil`"
                @click="accion.alElegir"
            />
        </PanelBarraAccion>
    </ConfiguracionMarco>
</template>
