<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'

/**
 * Pestaña «Acceso de Nodo» (tablero `TvNodo`, `{"t":"acceso"}`): los tokens `atk_` del usuario de
 * integración «Nodo» (`iptv.ver`, `iptv.reportar`, `iptv.solicitar`). «Generar token» lo muestra una
 * sola vez; «Revocar» pide el motivo (pregunta 4 del PM, ◆4: la API lo guarda).
 */
const emit = defineEmits<{ vigentes: [cantidad: number] }>()

const { puede } = usePermisos()
const toast = useToast()
/** Teléfono (`TvNodoMovil`, `{"p":"acceso"}`): tokens en tarjetas y «Generar token» fija abajo. */
const telefono = useTelefono()

const tokens = shallowRef<TokenNodo[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

async function cargar() {
    if (!puede('nodo.ver')) {
        return
    }
    cargando.value = true
    const r = await useNodo().tokens()
    cargando.value = false
    tokens.value = r.ok ? r.data : null
    problema.value = r.ok ? null : r.problema
    if (r.ok) {
        emit('vigentes', r.data.filter(t => !t.revocado_en).length)
    }
}
onMounted(cargar)

const columnas: TableColumn<TokenNodo>[] = [
    { id: 'token', header: 'Token' },
    { id: 'uso', header: 'Último uso' },
    { id: 'creado', header: 'Creado' },
    { id: 'estado', header: 'Estado' },
    { id: 'acciones', header: '' },
]

const generando = ref(false)
const creado = shallowRef<TokenNodoCreado | null>(null)
const creadoAbierto = ref(false)
async function generar() {
    generando.value = true
    const r = await useNodo().generarToken()
    generando.value = false
    if (!r.ok) {
        toast.add({ title: 'No se pudo generar', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
        return
    }
    creado.value = r.data
    creadoAbierto.value = true
    await cargar()
}

const revocando = shallowRef<TokenNodo | null>(null)
const revocarAbierto = computed({
    get: () => revocando.value !== null,
    set: (v) => {
        if (!v) {
            revocando.value = null
        }
    },
})
const estadoRevocar = reactive({ motivo: '' })
const problemaRevocar = ref<Problem | null>(null)
const enviandoRevocar = ref(false)
function pedirRevocar(t: TokenNodo) {
    estadoRevocar.motivo = ''
    problemaRevocar.value = null
    revocando.value = t
}
async function revocar() {
    const t = revocando.value
    if (!t) {
        return
    }
    enviandoRevocar.value = true
    const r = await useNodo().revocarToken(t.id, estadoRevocar.motivo.trim())
    enviandoRevocar.value = false
    if (!r.ok) {
        problemaRevocar.value = r.problema
        return
    }
    revocando.value = null
    toast.add({ title: `${t.nombre} revocado`, description: 'Nodo ya no puede usar ese token.', color: 'success', icon: 'i-lucide-check' })
    await cargar()
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="nodo-acceso"
    >
        <div class="flex flex-wrap items-start gap-3">
            <div class="min-w-60 flex-1">
                <p class="text-sm text-muted">
                    Nodo usa este token para avisarle a Argos: decodificadores y apps que se activan, el primer ingreso, pedir que se restablezca una contraseña y ligar un abonado que ya existía. Es el usuario <b class="text-highlighted">«Nodo»</b>: pasa por los mismos permisos y la bitácora que una persona.
                </p>
                <div class="flex flex-wrap gap-1.5 pt-2">
                    <UBadge
                        label="Ver abonados (iptv.ver)"
                        color="neutral"
                        variant="soft"
                        size="sm"
                    />
                    <UBadge
                        label="Reportar equipos (iptv.reportar)"
                        color="neutral"
                        variant="soft"
                        size="sm"
                    />
                    <UBadge
                        label="Pedir restablecer y ligar (iptv.solicitar)"
                        color="neutral"
                        variant="soft"
                        size="sm"
                    />
                </div>
            </div>
            <UButton
                v-if="puede('nodo.generar_token') && !telefono"
                label="Generar token"
                icon="i-lucide-plus"
                class="glow-brand"
                :loading="generando"
                data-prueba="nodo-generar-token"
                @click="generar"
            />
        </div>
        <PanelBarraAccion
            v-if="puede('nodo.generar_token') && telefono"
            estirar
        >
            <UButton
                label="Generar token"
                icon="i-lucide-plus"
                size="lg"
                class="glow-brand justify-center rounded-full"
                :loading="generando"
                data-prueba="nodo-generar-token"
                @click="generar"
            />
        </PanelBarraAccion>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!tokens"
            class="h-24 w-full"
        />
        <p
            v-else-if="!tokens.length"
            class="py-6 text-center text-sm text-muted"
            data-prueba="nodo-tokens-vacio"
        >
            Nodo todavía no tiene token: genéralo y pásalo al equipo de Nodo.
        </p>
        <div
            v-else-if="telefono"
            class="flex flex-col gap-2"
            data-prueba="nodo-lista-tokens"
        >
            <div
                v-for="t in tokens"
                :key="t.id"
                class="flex items-center gap-3 rounded-xl border border-default p-3"
            >
                <div class="min-w-0 flex-1">
                    <b class="block text-sm text-highlighted">{{ t.nombre }}</b>
                    <span class="block text-xs text-muted">{{ t.ultimo_uso ? `Último uso: ${formatearFechaHora(t.ultimo_uso)}` : 'Sin usar' }} · {{ formatearFecha(t.created_at) }}</span>
                    <UBadge
                        :label="t.revocado_en ? 'Revocado' : 'Vigente'"
                        :icon="t.revocado_en ? 'i-lucide-circle-x' : 'i-lucide-check'"
                        :color="t.revocado_en ? 'neutral' : 'success'"
                        variant="subtle"
                        size="sm"
                        class="mt-1"
                    />
                </div>
                <UButton
                    v-if="!t.revocado_en && puede('nodo.revocar_token')"
                    label="Revocar"
                    color="error"
                    variant="outline"
                    size="sm"
                    data-prueba="nodo-revocar-token"
                    @click="pedirRevocar(t)"
                />
            </div>
        </div>
        <div
            v-else
            class="min-w-0 overflow-x-auto"
        >
            <UTable
                :data="tokens"
                :columns="columnas"
                data-prueba="nodo-tabla-tokens"
            >
                <template #token-cell="{ row }">
                    <b class="block text-sm text-highlighted">{{ row.original.nombre }}</b>
                    <span class="font-mono text-xs text-muted">atk_••••••</span>
                </template>
                <template #uso-cell="{ row }">
                    <span class="text-sm text-muted">{{ row.original.ultimo_uso ? `Último uso: ${formatearFechaHora(row.original.ultimo_uso)}` : 'Sin usar' }}</span>
                </template>
                <template #creado-cell="{ row }">
                    <span class="text-sm text-muted">{{ formatearFecha(row.original.created_at) }}</span>
                </template>
                <template #estado-cell="{ row }">
                    <UBadge
                        :label="row.original.revocado_en ? 'Revocado' : 'Vigente'"
                        :icon="row.original.revocado_en ? 'i-lucide-circle-x' : 'i-lucide-check'"
                        :color="row.original.revocado_en ? 'neutral' : 'success'"
                        variant="subtle"
                    />
                </template>
                <template #acciones-cell="{ row }">
                    <UButton
                        v-if="!row.original.revocado_en && puede('nodo.revocar_token')"
                        label="Revocar"
                        color="error"
                        variant="outline"
                        size="sm"
                        data-prueba="nodo-revocar-token"
                        @click="pedirRevocar(row.original)"
                    />
                </template>
            </UTable>
        </div>

        <ValorUnaVezModal
            v-model:open="creadoAbierto"
            titulo="Token de Nodo"
            descripcion="Cópialo y pásalo al equipo de Nodo. No se vuelve a mostrar."
            :valores="creado ? [{ etiqueta: creado.datos.nombre, valor: creado.token, secreto: true }] : []"
            @cerrado="creado = null"
        />

        <UModal
            v-model:open="revocarAbierto"
            :title="revocando ? `¿Revocar ${revocando.nombre}?` : ''"
            description="Nodo deja de poder avisarle a Argos con este token al instante. Queda en la bitácora con el motivo."
        >
            <template #body>
                <UForm
                    :schema="esquemaRevocarTokenNodo"
                    :state="estadoRevocar"
                    class="flex flex-col gap-4"
                    data-prueba="nodo-form-revocar"
                    @submit="revocar"
                >
                    <UFormField
                        name="motivo"
                        label="Motivo"
                        required
                    >
                        <UTextarea
                            v-model="estadoRevocar.motivo"
                            :rows="2"
                            autoresize
                            class="w-full"
                            placeholder="Por qué se revoca"
                            data-prueba="nodo-motivo-revocar"
                        />
                    </UFormField>
                    <ProblemaAlerta
                        v-if="problemaRevocar"
                        :problema="problemaRevocar"
                    />
                    <div class="flex justify-end gap-2">
                        <UButton
                            label="Volver"
                            color="neutral"
                            variant="ghost"
                            @click="revocando = null"
                        />
                        <UButton
                            type="submit"
                            label="Revocar"
                            color="error"
                            icon="i-lucide-ban"
                            :loading="enviandoRevocar"
                            data-prueba="nodo-confirmar-revocar"
                        />
                    </div>
                </UForm>
            </template>
        </UModal>
    </div>
</template>
