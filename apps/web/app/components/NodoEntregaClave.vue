<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Pestaña «Entrega de la clave» de Nodo (tablero `TvNodo`, `{"t":"entrega"}`; pregunta 1 del PM): el
 * ajuste por empresa `iptv.entrega_credenciales` (en persona, por Iris o por Argos) con `GET/PUT
 * /empresas/:id/iptv` y su `version` (409). En Ajustes › Empresas se ve de solo lectura con un enlace
 * aquí. Con `soloLectura` se pinta sin «Guardar» (sin `empresas.configurar_iptv`).
 */
const props = defineProps<{
    empresaId: number
}>()

const { puede, enlace } = usePermisos()
const toast = useToast()

const ajustes = shallowRef<AjustesIptvEmpresa | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const elegida = ref<EntregaCredencialesIptv>('ninguno')

async function cargar() {
    if (!puede('empresas.ver')) {
        return
    }
    cargando.value = true
    problema.value = null
    const r = await useEmpresas().iptv(props.empresaId)
    cargando.value = false
    ajustes.value = r.ok ? r.data : null
    problema.value = r.ok ? null : r.problema
    if (r.ok) {
        elegida.value = r.data.entrega_credenciales
    }
}
onMounted(cargar)
watch(() => props.empresaId, cargar)

const editable = computed(() => puede('empresas.configurar_iptv'))
/** Teléfono (`TvNodoMovil`, `{"p":"entrega"}`): «Guardar» fija abajo. */
const telefono = useTelefono()
const cambio = computed(() => ajustes.value !== null && elegida.value !== ajustes.value.entrega_credenciales)
const empresa = computed(() => useEmpresaActiva().empresas.value.find(e => e.id === props.empresaId)?.nombre_comercial ?? 'esta empresa')
const opciones = (Object.keys(ENTREGAS_CLAVE_TV) as EntregaCredencialesIptv[]).map(valor => ({ value: valor, label: ENTREGAS_CLAVE_TV[valor].etiqueta, description: ENTREGAS_CLAVE_TV[valor].texto }))

const guardando = ref(false)
const problemaGuardar = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()
async function guardar() {
    const actual = ajustes.value
    if (!actual) {
        return
    }
    guardando.value = true
    problemaGuardar.value = null
    const r = await useEmpresas().configurarIptv(props.empresaId, actual.version, elegida.value, clave)
    guardando.value = false
    if (!r.ok) {
        problemaGuardar.value = r.problema
        return
    }
    clave = nuevaClaveIdempotencia()
    ajustes.value = r.data
    toast.add({ title: 'Entrega de la clave guardada', description: ENTREGAS_CLAVE_TV[r.data.entrega_credenciales].etiqueta, color: 'success', icon: 'i-lucide-check' })
}
</script>

<template>
    <div
        class="flex min-w-0 max-w-3xl flex-col gap-3"
        data-prueba="nodo-entrega"
    >
        <h3 class="text-xs font-semibold uppercase tracking-wide text-muted">
            ¿Cómo recibe el cliente su usuario y contraseña de TV?
        </h3>
        <p class="text-sm text-muted">
            Vale para <b class="text-highlighted">{{ empresa }}</b> en las altas nuevas y al restablecer la contraseña. La contraseña nunca viaja a Iris si la generó Argos.
        </p>
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!ajustes"
            class="h-40 w-full"
        />
        <template v-else>
            <URadioGroup
                v-model="elegida"
                :items="opciones"
                variant="card"
                :disabled="!editable"
                :ui="{ fieldset: 'gap-2', item: 'w-full' }"
                data-prueba="nodo-entrega-opciones"
            />
            <UAlert
                v-if="elegida === 'argos'"
                color="info"
                variant="subtle"
                icon="i-lucide-bell"
                title="El aviso «Datos de tu TV» sale por correo"
                description="Usa la plantilla de Avisos de la empresa; revisa que esté activa en Ajustes › Avisos."
                :actions="enlace('/configuracion/avisos') ? [{ label: 'Ir a Avisos', to: enlace('/configuracion/avisos'), color: 'info', variant: 'link' }] : []"
            />
            <p class="text-sm text-muted">
                Cambiarlo no vuelve a mandar nada a los clientes que ya tienen su clave.
            </p>
            <ProblemaAlerta
                v-if="problemaGuardar"
                :problema="problemaGuardar"
                :reintentar="problemaGuardar.status === 409 ? cargar : undefined"
            />
            <p
                v-if="ajustes.actualizado_en"
                class="text-xs text-muted"
            >
                Último cambio {{ formatearFechaHora(ajustes.actualizado_en) }}{{ ajustes.actualizado_por ? ` · ${ajustes.actualizado_por.nombre}` : '' }}
            </p>
            <PanelBarraAccion
                v-if="editable && telefono && cambio"
                estirar
            >
                <UButton
                    label="Descartar"
                    color="neutral"
                    variant="ghost"
                    size="lg"
                    @click="elegida = ajustes.entrega_credenciales"
                />
                <UButton
                    label="Guardar"
                    icon="i-lucide-save"
                    size="lg"
                    class="justify-center rounded-full"
                    :loading="guardando"
                    data-prueba="nodo-entrega-guardar"
                    @click="guardar"
                />
            </PanelBarraAccion>
            <div
                v-if="editable && !telefono"
                class="flex items-center justify-end gap-2 border-t border-default pt-3"
            >
                <span class="flex-1 text-xs text-muted">Queda en la bitácora.</span>
                <UButton
                    label="Descartar"
                    color="neutral"
                    variant="ghost"
                    :disabled="!cambio"
                    @click="elegida = ajustes.entrega_credenciales"
                />
                <UButton
                    label="Guardar"
                    icon="i-lucide-save"
                    :disabled="!cambio"
                    :loading="guardando"
                    data-prueba="nodo-entrega-guardar"
                    @click="guardar"
                />
            </div>
        </template>
    </div>
</template>
