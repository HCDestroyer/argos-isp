<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'

/**
 * «Aprovisionar la ONU…» en panel lateral (tablero `Pend1203EquipoGestion`): para un servicio pendiente
 * de instalación. Tipo de equipo, serie (o un equipo disponible de la bodega, que hace el comodato),
 * MAC, modelo y el Wi-Fi inicial por el ACS. `POST /servicios/:id/aprovisionar`
 * (`servicios.aprovisionar`): 202 y el worker sigue en segundo plano; la isla lleva los pasos (IP,
 * equipo, Wi-Fi, activación) en cualquier pantalla. Argos no guarda la clave del Wi-Fi.
 */
const props = defineProps<{
    servicioId: number
    codigo: string
    cliente: string
    gestion: GestionEquipo | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ aceptado: [] }>()

const { puede } = usePermisos()
const toast = useToast()

const esquema = z.object({
    tipo: z.enum(['ont', 'cpe_wireless', 'router_tr069']),
    serie: z.string().trim().max(64, 'Hasta 64 caracteres'),
    unidad_id: z.number().int().nullable(),
    mac: z.string().trim().refine(v => v === '' || /^([0-9A-Fa-f]{2}[:-]?){5}[0-9A-Fa-f]{2}$/.test(v), 'Una MAC, por ejemplo 4C:5E:0C:12:AB:34'),
    modelo: z.string().trim().max(80, 'Hasta 80 caracteres'),
    ssid: z.string().trim().max(32, 'Hasta 32 caracteres'),
    clave: z.string().refine(v => v === '' || (v.length >= 8 && v.length <= 32), 'De 8 a 32 caracteres'),
}).refine(d => d.serie !== '' || d.mac !== '' || d.unidad_id !== null, { path: ['serie'], message: 'Escribe la serie, la MAC o elige un equipo de la bodega' })
type Entrada = z.input<typeof esquema>

const formulario = useTemplateRef('formulario')
const estado = reactive<Entrada>({ tipo: 'ont', serie: '', unidad_id: null, mac: '', modelo: '', ssid: '', clave: '' })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

/* Equipos disponibles de la bodega (con `inventario.ver`): elegir uno llena la serie y la MAC. */
const unidades = shallowRef<UnidadInventario[]>([])
const buscarUnidad = ref('')
async function cargarUnidades() {
    if (!puede('inventario.ver')) {
        return
    }
    const r = await useUnidadesInventario().listar({ estado: 'disponible', limit: 50, ...(buscarUnidad.value.trim() ? { q: buscarUnidad.value.trim() } : {}) })
    unidades.value = r.ok ? r.data.data : []
}
const itemsUnidad = computed(() => unidades.value.map(u => ({ label: [u.producto_nombre, u.serie ? `serie ${u.serie}` : u.mac].filter(Boolean).join(' · '), value: u.id })))
const unidad = computed<number | undefined>({
    get: () => estado.unidad_id ?? undefined,
    set: (v) => {
        estado.unidad_id = v ?? null
        const u = unidades.value.find(x => x.id === v)
        if (u) {
            estado.serie = u.serie ?? estado.serie
            estado.mac = u.mac ?? estado.mac
        }
    },
})
let temporizador: ReturnType<typeof setTimeout> | undefined
watch(buscarUnidad, () => {
    clearTimeout(temporizador)
    temporizador = setTimeout(() => void cargarUnidades(), 300)
})

watch(abierto, (v) => {
    if (v) {
        Object.assign(estado, { tipo: 'ont', serie: '', unidad_id: null, mac: '', modelo: '', ssid: '', clave: '' })
        problema.value = null
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
        void cargarUnidades()
    }
})

const so = computed(() => props.gestion?.smartolt ?? null)
const resumenConfig = computed(() => {
    const s = so.value
    if (!s) {
        return null
    }
    const olt = s.olt_argos?.nombre ?? s.olt_smartolt?.nombre
    return {
        titulo: [s.instancia?.nombre ?? (s.origen === 'sin_buscar' ? `Se busca en ${s.cuentas.length} cuentas` : 'Sin cuenta de SmartOLT'), olt, s.puerto_pon ? `PON ${s.puerto_pon}` : null].filter(Boolean).join(' · '),
        detalle: [s.perfil ? `Perfil ${s.perfil.authorization_preset_id} · ${s.perfil.pon_type.toUpperCase()}` : 'Perfil de su OLT para el plan', props.gestion?.acs.operativo ? 'Wi-Fi inicial por el ACS' : 'Sin ACS: sin Wi-Fi inicial'].join(' · '),
    }
})

/** La isla sigue el aprovisionamiento en el servidor, en cualquier pantalla. */
function seguir(id: number) {
    seguirProcesoIsla<Aprovisionamiento>({
        texto: `Aprovisionando ${props.codigo} ·`,
        unidad: 'pasos',
        leer: () => useEquipoGestionado().aprovisionamiento(id),
        avance: (a) => {
            const pasos = (a.pasos ?? []).filter(p => p.estado !== 'no_aplica')
            return { hechos: pasos.filter(p => p.estado === 'hecho').length, total: pasos.length || 4, terminado: a.estado !== 'en_proceso' }
        },
        resultado: a => (a.estado === 'listo'
            ? `Listo · ${props.codigo} aprovisionado`
            : resultadoFalloAprovisionamiento(a)),
        // El paso de la TV (N-A6) se reintenta solo con Nodo caído; el servicio ya quedó activo.
        reintentoAlTerminar: a => (puedeReintentarIptv(a) && puede('servicios.aprovisionar')
            ? { etiqueta: 'Reintentar TV', accion: () => void reintentarTv(a.aprovisionamiento_id) }
            : null),
        ...(puede('servicios.ver') ? { ver: { etiqueta: 'Ver', to: `/servicios/${props.servicioId}?pestana=equipo` } } : {}),
        alTerminar: () => emit('aceptado'),
    })
}

async function reintentarTv(id: number) {
    const r = await useEquipoGestionado().reintentarIptv(id, nuevaClaveIdempotencia())
    if (!r.ok) {
        toast.add({ title: 'No se pudo reintentar la TV', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
        return
    }
    seguir(r.data.aprovisionamiento_id)
}

async function enviar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    enviando.value = true
    problema.value = null
    const d = evento.data
    const r = await useEquipoGestionado().aprovisionar(props.servicioId, {
        equipo: { tipo: d.tipo, serie: d.serie || null, mac: d.mac || null, unidad_id: d.unidad_id, modelo: d.modelo || null },
        wifi: d.ssid || d.clave ? { ssid: d.ssid || null, clave: d.clave || null } : null,
    }, clave)
    enviando.value = false
    if (!r.ok) {
        problema.value = r.problema
        if (r.problema.status === 422) {
            formulario.value?.setErrors(erroresDeFormulario(r.problema).map(e => ({ ...e, name: e.name?.replace(/^(equipo|wifi)\./, '') })))
        }
        if (r.problema.status >= 400 && r.problema.status < 500 && r.problema.status !== 409) {
            clave = nuevaClaveIdempotencia()
        }
        return
    }
    abierto.value = false
    seguir(r.data.aprovisionamiento_id)
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[35rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="`Aprovisionar la ONU de ${codigo}`"
                icono="i-lucide-router"
            />
        </template>
        <template #description>
            <span class="ps-13">{{ cliente }} · pendiente de instalación</span>
        </template>
        <template #body>
            <UForm
                id="form-aprovisionar"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-5"
                data-prueba="form-aprovisionar"
                @submit="enviar"
            >
                <div
                    v-if="resumenConfig"
                    class="flex items-center gap-3 rounded-xl bg-(--ax-panel) px-3 py-2.5"
                >
                    <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ax-tarjeta) text-muted">
                        <UIcon
                            name="i-lucide-router"
                            class="size-4"
                        />
                    </span>
                    <div class="min-w-0 text-sm">
                        <p class="font-semibold text-highlighted">
                            {{ resumenConfig.titulo }}
                        </p>
                        <p class="text-muted">
                            {{ resumenConfig.detalle }}
                        </p>
                    </div>
                </div>

                <section class="flex flex-col gap-4">
                    <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Equipo
                    </h3>
                    <UFormField
                        label="Tipo"
                        name="tipo"
                        required
                    >
                        <URadioGroup
                            v-model="estado.tipo"
                            :items="[{ value: 'ont', label: 'ONU (fibra)' }, { value: 'cpe_wireless', label: 'CPE inalámbrico' }, { value: 'router_tr069', label: 'Router TR-069' }]"
                            orientation="horizontal"
                            variant="table"
                            :ui="{ fieldset: 'flex-wrap' }"
                        />
                    </UFormField>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Serie de la ONU"
                            name="serie"
                            help="Como la imprime la etiqueta."
                        >
                            <UInput
                                v-model="estado.serie"
                                autocomplete="off"
                                class="w-full font-mono"
                                data-prueba="aprovisionar-serie"
                            />
                        </UFormField>
                        <UFormField
                            v-if="puede('inventario.ver')"
                            label="Equipo de la bodega"
                            name="unidad_id"
                            help="Hace el comodato con esa unidad."
                        >
                            <USelectMenu
                                v-model="unidad"
                                v-model:search-term="buscarUnidad"
                                :items="itemsUnidad"
                                value-key="value"
                                placeholder="Elegir (opcional)"
                                icon="i-lucide-package"
                                clear
                                ignore-filter
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="MAC"
                            name="mac"
                        >
                            <UInput
                                v-model="estado.mac"
                                placeholder="Opcional"
                                class="w-full font-mono"
                            />
                        </UFormField>
                        <UFormField
                            label="Modelo"
                            name="modelo"
                        >
                            <UInput
                                v-model="estado.modelo"
                                placeholder="Opcional"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                </section>

                <section class="flex flex-col gap-4 border-t border-(--ax-borde) pt-4">
                    <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Wi-Fi inicial <span class="font-normal tracking-normal normal-case">· por el ACS; opcional</span>
                    </h3>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Nombre de la red"
                            name="ssid"
                        >
                            <UInput
                                v-model="estado.ssid"
                                :disabled="!gestion?.acs.operativo"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Clave"
                            name="clave"
                            help="Argos no la guarda."
                        >
                            <UInput
                                v-model="estado.clave"
                                type="password"
                                icon="i-lucide-lock"
                                placeholder="8 a 32 caracteres"
                                autocomplete="new-password"
                                :disabled="!gestion?.acs.operativo"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                </section>

                <p class="flex gap-1.5 text-sm text-muted">
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-4 shrink-0"
                    />
                    Corre en segundo plano: autoriza la ONU en SmartOLT, aplica el Wi-Fi, asigna IP, hace el comodato y activa el servicio. El avance va en la isla.
                </p>
                <ProblemaAlerta
                    v-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                    data-prueba="aprovisionar-error"
                />
            </UForm>
        </template>
        <template #footer>
            <span class="hidden flex-1 text-sm text-muted sm:block">Sigue en segundo plano; el avance va en la isla.</span>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                type="submit"
                form="form-aprovisionar"
                label="Aprovisionar"
                icon="i-lucide-check"
                :loading="enviando"
                class="glow-brand"
                data-prueba="aprovisionar-confirmar"
            />
        </template>
    </USlideover>
</template>
