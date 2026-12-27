<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Vista rápida de un resultado del directorio (tablero `DirBuscador`, a pantalla completa en
 * `DirBuscadorMovil`): al lado de la lista, sin quitarla. Dos pestañas, Básica y Servicios; si el
 * alcance de la persona en ese servidor no llega, la pestaña lo explica y no lee nada. «Abrir ficha»
 * solo en el servidor propio; en los otros, «Copiar código» (abrir allá es de la fase F4). Siempre
 * visible: «Sin saldos ni documentos: eso se ve en el panel de su servidor».
 */
const props = defineProps<{
    fila: FilaDirectorio
    servidor: ServidorBusqueda
    /** Hasta dónde ve la persona en ese servidor (`GET /directorio/servidores`); `null` si no se sabe. */
    nivel: NivelDirectorio | null
    leer: (fila: FilaDirectorio, nivel: 'basica' | 'servicios') => Promise<Resultado<FichaDirectorio>>
}>()
const emit = defineEmits<{ cerrar: [] }>()

const toast = useToast()
const { enlace } = usePermisos()

const pestana = ref<'basica' | 'servicios'>('basica')
const ficha = shallowRef<FichaDirectorio | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

/** El nivel pedido pasa del alcance (no se lee: la pestaña lo explica). */
const fueraDeAlcance = computed(() => props.nivel !== null && pasaDelTope(pestana.value, props.nivel))

async function cargar() {
    if (fueraDeAlcance.value) {
        return
    }
    cargando.value = true
    problema.value = null
    const r = await props.leer(props.fila, pestana.value)
    cargando.value = false
    if (!r.ok) {
        problema.value = r.problema
        return
    }
    ficha.value = r.data
}
watch(pestana, () => void cargar(), { immediate: true })

const codigoError = computed(() => (problema.value ? codigoProblema(problema.value) : null))
const cliente = computed(() => ficha.value?.cliente ?? null)
const filasBasica = computed(() => {
    const c = cliente.value
    if (!c) {
        return []
    }
    return [
        { etiqueta: 'Móvil', valor: c.movil },
        { etiqueta: 'Teléfono', valor: c.telefono },
        { etiqueta: 'Correo', valor: c.email },
        { etiqueta: 'Dirección', valor: c.direccion },
        { etiqueta: 'Referencia', valor: c.referencia },
        { etiqueta: 'Zona', valor: [c.zona?.nombre, c.municipio].filter(Boolean).join(' · ') || null },
        { etiqueta: 'Servicios', valor: `${c.servicios_total} aquí · ${c.servicios_total_cliente} en todo ${props.servidor.nombre}` },
    ].filter((f): f is { etiqueta: string, valor: string } => !!f.valor)
})

const ICONO_TIPO: Record<string, string> = { internet: 'i-lucide-wifi', cable: 'i-lucide-cable', iptv: 'i-lucide-tv', mixto: 'i-lucide-layers' }
const NOMBRE_TIPO: Record<string, string> = { internet: 'Internet', cable: 'Cable', iptv: 'IPTV', mixto: 'Mixto' }

const rutaFicha = computed(() => (props.servidor.propio ? enlace(`/clientes/${props.fila.cliente_id}`) : null))

async function copiarCodigo() {
    try {
        await navigator.clipboard.writeText(props.fila.codigo)
        toast.add({ title: `Código ${props.fila.codigo} copiado`, color: 'neutral', icon: 'i-lucide-clipboard-check' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar', description: 'Selecciona el texto y cópialo a mano.', color: 'warning', icon: 'i-lucide-clipboard-x' })
    }
}

const pestanas = [
    { label: 'Básica', value: 'basica' },
    { label: 'Servicios', value: 'servicios' },
]
const pestanaTexto = computed<string>({
    get: () => pestana.value,
    set: (v) => {
        pestana.value = v === 'servicios' ? 'servicios' : 'basica'
    },
})
</script>

<template>
    <aside
        class="surface-card flex min-w-0 flex-col rounded-[1.25rem] max-lg:min-h-[calc(100dvh-10rem)] lg:min-h-0"
        :aria-label="`Vista rápida de ${fila.nombre}`"
        data-prueba="vista-rapida-directorio"
    >
        <div class="flex items-start gap-3 border-b border-(--ax-borde) px-4 pt-4 pb-3 lg:px-5">
            <UButton
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="ghost"
                size="sm"
                class="-ms-2 lg:hidden"
                aria-label="Volver a los resultados"
                @click="emit('cerrar')"
            />
            <div class="flex min-w-0 flex-1 flex-col">
                <div class="flex flex-wrap items-center gap-2">
                    <span class="truncate text-lg font-semibold text-highlighted">{{ fila.nombre }}</span>
                    <UBadge
                        :label="ESTADOS_CLIENTE[fila.estado_general].etiqueta"
                        :icon="ESTADOS_CLIENTE[fila.estado_general].icono"
                        :color="ESTADOS_CLIENTE[fila.estado_general].color"
                        variant="subtle"
                        size="sm"
                    />
                </div>
                <span class="text-xs text-muted">{{ fila.codigo }} · servidor <b class="text-default">{{ servidor.nombre }}</b> · {{ fila.empresa.nombre }}</span>
            </div>
            <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="sm"
                class="max-lg:hidden"
                aria-label="Cerrar la vista rápida"
                title="Cerrar"
                @click="emit('cerrar')"
            />
        </div>

        <div class="flex min-w-0 flex-col gap-3 px-4 py-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-5">
            <UTabs
                v-model="pestanaTexto"
                :items="pestanas"
                :content="false"
                size="sm"
                :ui="{ trigger: 'grow' }"
                data-prueba="pestanas-vista-rapida"
            />

            <UAlert
                v-if="fueraDeAlcance"
                color="neutral"
                variant="subtle"
                icon="i-lucide-lock"
                :title="`Tu alcance en ${servidor.nombre} llega hasta ${NIVELES[nivel ?? 'resultado'].etiqueta}.`"
                :description="pestana === 'servicios' ? 'Para ver sus servicios, pide a un administrador que te suba el nivel en «Quién puede buscar».' : 'Para ver su teléfono y su dirección, pide a un administrador que te suba el nivel en «Quién puede buscar».'"
                data-prueba="fuera-de-alcance"
            />
            <div
                v-else-if="cargando"
                class="flex flex-col gap-2.5"
                aria-busy="true"
            >
                <USkeleton
                    v-for="n in 5"
                    :key="n"
                    class="h-6 w-full"
                />
            </div>
            <template v-else-if="problema">
                <UAlert
                    v-if="codigoError === 'cliente_fuera_de_empresa'"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    :title="`Este cliente ya no está en ${fila.empresa.nombre}.`"
                    :description="`Sigue en el servidor ${servidor.nombre}, pero en otra empresa. No se dice en cuál.`"
                    data-prueba="fuera-de-empresa"
                />
                <UAlert
                    v-else-if="codigoError === 'cliente_no_encontrado'"
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-info"
                    :title="`Este cliente ya no existe en ${servidor.nombre}.`"
                    description="Lo borraron después de tu búsqueda."
                />
                <UAlert
                    v-else-if="codigoError === 'servidor_no_disponible'"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-x"
                    :title="`${servidor.nombre} no respondió al abrir la ficha.`"
                    description="No se muestra ningún dato hasta leerla."
                    :actions="[{ label: 'Reintentar', icon: 'i-lucide-rotate-cw', color: 'error', variant: 'outline', onClick: cargar }]"
                />
                <ProblemaAlerta
                    v-else
                    :problema="problema"
                    :reintentar="cargar"
                />
            </template>
            <template v-else-if="ficha && pestana === 'basica'">
                <dl
                    class="flex flex-col"
                    data-prueba="ficha-basica"
                >
                    <div
                        v-for="dato in filasBasica"
                        :key="dato.etiqueta"
                        class="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3 border-b border-(--ax-borde) py-2 text-sm last:border-b-0 max-lg:grid-cols-1 max-lg:gap-0.5"
                    >
                        <dt class="text-muted">
                            {{ dato.etiqueta }}
                        </dt>
                        <dd class="font-semibold break-words text-highlighted">
                            {{ dato.valor }}
                        </dd>
                    </div>
                </dl>
            </template>
            <template v-else-if="ficha && pestana === 'servicios'">
                <div
                    class="flex flex-col gap-2.5"
                    data-prueba="ficha-servicios"
                >
                    <div
                        v-for="servicio in ficha.servicios ?? []"
                        :key="servicio.id"
                        class="flex flex-col gap-1 rounded-2xl border border-(--ax-borde) p-3.5"
                    >
                        <div class="flex items-center gap-2">
                            <UIcon
                                :name="ICONO_TIPO[servicio.tipo_servicio] ?? 'i-lucide-wifi'"
                                class="size-4 shrink-0 text-muted"
                            />
                            <span class="min-w-0 flex-1 truncate font-semibold text-highlighted">{{ servicio.codigo }} · {{ servicio.plan.nombre }}</span>
                            <UBadge
                                :label="presentacionEstado(servicio.estado).etiqueta"
                                :icon="presentacionEstado(servicio.estado).icono"
                                :color="presentacionEstado(servicio.estado).color"
                                variant="subtle"
                                size="sm"
                            />
                        </div>
                        <span class="text-xs text-muted">{{ NOMBRE_TIPO[servicio.tipo_servicio] ?? servicio.tipo_servicio }} · desde el {{ formatearFecha(servicio.desde) }}</span>
                        <span
                            v-if="servicio.direccion"
                            class="text-xs text-muted"
                        >{{ servicio.direccion }}</span>
                    </div>
                    <p
                        v-if="!(ficha.servicios ?? []).length"
                        class="text-sm text-muted"
                    >
                        No tiene servicios en {{ fila.empresa.nombre }}.
                    </p>
                </div>
            </template>

            <div
                class="flex items-center gap-2.5 rounded-xl bg-elevated/60 p-3 text-[0.8125rem] leading-relaxed"
                data-prueba="sin-saldos"
            >
                <UIcon
                    name="i-lucide-shield"
                    class="size-4 shrink-0 text-muted"
                />
                <span><template v-if="ficha">Leído {{ formatearFechaHora(ficha.leido_en) }}. </template>Sin saldos ni documentos: eso se ve en el panel de su servidor.</span>
            </div>
        </div>

        <div class="flex justify-end gap-2 border-t border-(--ax-borde) px-4 py-3 max-lg:sticky max-lg:bottom-0 max-lg:bg-(--ax-tarjeta) lg:px-5">
            <UButton
                label="Copiar código"
                icon="i-lucide-copy"
                :color="rutaFicha ? 'neutral' : 'primary'"
                :variant="rutaFicha ? 'outline' : 'solid'"
                class="max-lg:flex-1 max-lg:justify-center"
                data-prueba="copiar-codigo"
                @click="copiarCodigo"
            />
            <UButton
                v-if="rutaFicha"
                label="Abrir ficha"
                icon="i-lucide-external-link"
                :to="rutaFicha"
                class="max-lg:flex-1 max-lg:justify-center"
                data-prueba="abrir-ficha"
            />
        </div>
    </aside>
</template>
