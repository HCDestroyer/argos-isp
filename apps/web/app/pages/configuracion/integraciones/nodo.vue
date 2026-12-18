<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Ajustes › Integraciones › Nodo (IPTV) (tablero `TvNodo` y `TvNodoMovil`, aprobados el 18 dic 2026):
 * franja con el estado del conector, «Encendido» y «Probar conexión», y las pestañas Conexión, Envíos,
 * Conciliación, Acceso de Nodo y Entrega de la clave (`?pestana=`). El conector es de la empresa activa:
 * con «Todas las empresas» se pide elegir una.
 */
definePageMeta({ permiso: ['nodo.ver', 'nodo.conciliar'] })

useHead({ title: 'Nodo (IPTV) · ArgosIsp' })

const { puede } = usePermisos()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const { empresaId } = useEmpresaActiva()
/** Teléfono (`TvNodoMovil`): una pantalla por pestaña y la acción principal fija abajo. */
const telefono = useTelefono()

const conector = shallowRef<ConectorNodo | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
/** Grupos de canales que leyó la última «Probar conexión» de esta visita (la API no los guarda). */
const gruposProbados = ref<number | null>(null)

async function cargar() {
    if (empresaId.value === null || !puede('nodo.ver')) {
        conector.value = null
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await useNodo().ver()
    cargando.value = false
    conector.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
}
onMounted(cargar)
watch(empresaId, cargar)

const clase = computed(() => (conector.value ? claseConectorNodo(conector.value) : null))
const chip = computed(() => (clase.value ? ESTADOS_CONECTOR_NODO[clase.value] : null))
const revisar = computed(() => (conector.value ? porRevisarNodo(conector.value) : 0))

type Pestana = 'conexion' | 'envios' | 'conciliacion' | 'acceso' | 'entrega'
const PESTANAS: Pestana[] = ['conexion', 'envios', 'conciliacion', 'acceso', 'entrega']
const pestana = computed<Pestana>({
    get: () => {
        const pedida = route.query.pestana
        return typeof pedida === 'string' && (PESTANAS as string[]).includes(pedida) ? pedida as Pestana : (puede('nodo.ver') ? 'conexion' : 'conciliacion')
    },
    set: (valor) => {
        void router.replace({ query: { ...route.query, pestana: valor === 'conexion' ? undefined : valor } })
    },
})

const tokensVigentes = ref<number | null>(null)
/** En el teléfono, sin íconos y con nombres cortos (la barra se desplaza dentro de sí, como en el tablero). */
const pestanas = computed<PestanaItem[]>(() => [
    ...(puede('nodo.ver') ? [{ label: 'Conexión', value: 'conexion', icon: telefono.value ? undefined : 'i-lucide-plug' }] : []),
    ...(puede('nodo.ver') ? [{ label: 'Envíos', value: 'envios', icon: telefono.value ? undefined : 'i-lucide-send', contador: revisar.value || null, tono: 'error' as const }] : []),
    { label: 'Conciliación', value: 'conciliacion', icon: telefono.value ? undefined : 'i-lucide-scale' },
    ...(puede('nodo.ver') ? [{ label: telefono.value ? 'Acceso' : 'Acceso de Nodo', value: 'acceso', icon: telefono.value ? undefined : 'i-lucide-key-round', contador: tokensVigentes.value || null }] : []),
    ...(puede('empresas.ver') ? [{ label: telefono.value ? 'Entrega' : 'Entrega de la clave', value: 'entrega', icon: telefono.value ? undefined : 'i-lucide-lock' }] : []),
])

/** «Encendido»: apagar pide confirmación (deja de mandar a Nodo; la TV sigue con su último estado). */
const apagarAbierto = ref(false)
const cambiandoActivo = ref(false)
async function guardarActivo(activo: boolean): Promise<Resultado<ConectorNodoGuardado>> {
    const actual = conector.value
    if (!actual) {
        return { ok: false, problema: { type: 'about:blank', title: 'Sin datos', status: 0, detail: 'Vuelve a cargar la pantalla.' } }
    }
    cambiandoActivo.value = true
    const resultado = await useNodo().configurar({ version: actual.version, activo })
    cambiandoActivo.value = false
    if (resultado.ok) {
        conector.value = resultado.data
        toast.add({ title: activo ? 'Nodo encendido' : 'Nodo apagado', color: 'success', icon: 'i-lucide-check' })
    }
    return resultado
}
async function alCambiarActivo(valor: boolean) {
    if (!valor) {
        apagarAbierto.value = true
        return
    }
    const resultado = await guardarActivo(true)
    if (!resultado.ok) {
        toast.add({ title: 'No se pudo encender', description: resultado.problema.detail ?? resultado.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
    }
}

const probando = ref(false)
async function probar() {
    probando.value = true
    const resultado = await useNodo().probar()
    probando.value = false
    if (!resultado.ok) {
        toast.add({ title: 'No se pudo probar', description: resultado.problema.detail ?? resultado.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
        return
    }
    conector.value = resultado.data.config
    gruposProbados.value = resultado.data.grupos_canales
    toast.add(resultado.data.ok
        ? { title: 'Nodo respondió', description: lineaPruebaNodo(resultado.data.config, resultado.data.grupos_canales), color: 'success', icon: 'i-lucide-check' }
        : { title: 'Nodo no respondió', description: resultado.data.error ?? undefined, color: 'error', icon: 'i-lucide-triangle-alert' })
}
</script>

<template>
    <ConfiguracionMarco
        id="integracion-nodo"
        titulo="Nodo (IPTV)"
        descripcion="Conector con la plataforma de TV · por empresa"
        volver="/configuracion/integraciones?ver=nodo"
        sin-tarjeta
    >
        <UAlert
            v-if="empresaId === null"
            color="info"
            variant="subtle"
            icon="i-lucide-building-2"
            title="Elige una empresa"
            description="El conector con Nodo es de cada empresa: elige una arriba para verlo."
            data-prueba="nodo-sin-empresa"
        />
        <section
            v-else
            class="surface-card flex min-w-0 flex-col rounded-2xl lg:min-h-0 lg:flex-1"
            data-prueba="nodo"
        >
            <ProblemaAlerta
                v-if="problema"
                class="m-4"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <div
                v-else-if="puede('nodo.ver') && !conector"
                class="flex flex-col gap-3 p-4"
            >
                <USkeleton class="h-14 w-full" />
                <USkeleton class="h-48 w-full" />
            </div>
            <template v-else>
                <!-- Franja: estado, encendido y prueba. -->
                <div
                    v-if="conector && chip"
                    class="flex flex-wrap items-center gap-3 border-b border-default p-3 sm:p-4"
                    data-prueba="nodo-franja"
                >
                    <span class="pastilla-icono grid size-11 shrink-0 place-items-center rounded-xl bg-(--ui-primary)/10 text-primary">
                        <UIcon
                            name="i-lucide-tv"
                            class="size-5"
                        />
                    </span>
                    <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                            <b class="text-lg text-highlighted">Nodo</b>
                            <UBadge
                                v-if="!telefono"
                                :label="chip.etiqueta"
                                :icon="chip.icono"
                                :color="chip.color"
                                variant="subtle"
                                data-prueba="nodo-estado"
                            />
                            <span class="hidden text-sm text-muted sm:inline">la plataforma de TV por internet (IPTV)</span>
                        </div>
                        <p class="text-sm text-muted">
                            {{ telefono ? 'la plataforma de TV por internet' : lineaPruebaNodo(conector, gruposProbados) }}
                        </p>
                    </div>
                    <UBadge
                        v-if="telefono"
                        :label="chip.etiqueta"
                        :icon="chip.icono"
                        :color="chip.color"
                        variant="subtle"
                        class="shrink-0"
                        data-prueba="nodo-estado"
                    />
                    <div
                        class="flex items-center gap-3"
                        :class="telefono ? 'w-full justify-end' : ''"
                    >
                        <USwitch
                            v-if="clase !== 'sinconf'"
                            :model-value="conector.activo"
                            label="Encendido"
                            :disabled="!puede('nodo.configurar') || cambiandoActivo"
                            :ui="{ root: 'flex-row-reverse gap-2' }"
                            data-prueba="nodo-activo"
                            @update:model-value="alCambiarActivo"
                        />
                        <UButton
                            v-if="puede('nodo.probar') && clase !== 'sinconf' && !telefono"
                            label="Probar conexión"
                            icon="i-lucide-refresh-cw"
                            class="glow-brand"
                            :loading="probando"
                            data-prueba="nodo-probar"
                            @click="probar"
                        />
                    </div>
                </div>
                <!-- Teléfono: «Probar conexión» fija abajo en la pantalla de Conexión (`TvNodoMovil`). -->
                <PanelBarraAccion
                    v-if="telefono && pestana === 'conexion' && conector && puede('nodo.probar') && clase !== 'sinconf'"
                    estirar
                >
                    <UButton
                        label="Probar conexión"
                        icon="i-lucide-refresh-cw"
                        size="lg"
                        class="glow-brand justify-center rounded-full"
                        :loading="probando"
                        data-prueba="nodo-probar"
                        @click="probar"
                    />
                </PanelBarraAccion>

                <div class="flex min-w-0 flex-col gap-4 p-3 sm:p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                    <Pestanas
                        v-model="pestana"
                        :items="pestanas"
                        etiqueta="Nodo (IPTV)"
                        data-prueba="nodo-pestanas"
                    />
                    <NodoConexion
                        v-if="pestana === 'conexion' && conector"
                        :conector="conector"
                        :grupos="gruposProbados"
                        @guardado="c => conector = c"
                        @ver-envios="pestana = 'envios'"
                    />
                    <NodoEnvios
                        v-else-if="pestana === 'envios'"
                        @cambio="cargar"
                    />
                    <NodoConciliacion
                        v-else-if="pestana === 'conciliacion'"
                        :apagado="conector ? !conector.activo || clase === 'sinconf' : false"
                    />
                    <NodoAcceso
                        v-else-if="pestana === 'acceso'"
                        @vigentes="n => tokensVigentes = n"
                    />
                    <NodoEntregaClave
                        v-else-if="pestana === 'entrega' && empresaId !== null"
                        :empresa-id="empresaId"
                    />
                </div>
            </template>
        </section>

        <ConfirmacionModal
            v-model:open="apagarAbierto"
            titulo="¿Apagar Nodo?"
            efecto="Argos deja de mandar a Nodo los cambios de los abonados y los planes. La TV de cada cliente sigue con su último estado; al encender, la conciliación pone todo al día."
            confirmar="Apagar"
            icono="i-lucide-power-off"
            :ejecutar="() => guardarActivo(false)"
        />
    </ConfiguracionMarco>
</template>
