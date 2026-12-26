<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * Día a día › Directorio (tableros `DirBuscador` y `DirBuscadorMovil`, aprobados por el PM el 26 dic
 * 2026; contrato Iris §16.4–§16.5 bis): buscar a un cliente en todos los servidores Argos a la vez,
 * por nombre, teléfono o código; nunca por NIT ni DPI.
 *
 * - Busca solo al pulsar «Buscar» o Enter, con el botón apagado mientras busca: cada búsqueda
 *   pregunta a todos los servidores y cuenta para el tope por minuto.
 * - Un solo «Buscando…» para toda la búsqueda (sin goteo, decisión del PM).
 * - Resultados agrupados por servidor, cada grupo con su estado, cuántos dio y hasta qué nivel ve la
 *   persona ahí. Un servidor que no respondió queda con su aviso y su «Reintentar», nunca como
 *   «0 resultados»; con servidores sin responder nunca se dice «no existe».
 * - Vista rápida al lado de la lista (a pantalla completa en el teléfono), en su propio chunk.
 */
definePageMeta({ permiso: 'directorio.buscar' })
useHead({ title: 'Directorio de clientes · ArgosIsp' })

const directorio = useDirectorio()
const buscador = useBuscadorDirectorio()
const fichas = useFichasDirectorio()
const { texto, buscando, busqueda, problema, elegidos, puedeBuscar } = buscador

/* Servidores del alcance: nombres, nivel de cada uno y si la persona puede buscar (sin auditoría). */
const servidores = shallowRef<ServidorAlcance[] | null>(null)
const problemaServidores = ref<Parameters<typeof tipoErrorBuscador>[0] | null>(null)
const cargandoServidores = ref(true)

async function cargarServidores() {
    cargandoServidores.value = true
    problemaServidores.value = null
    const r = await directorio.servidores()
    cargandoServidores.value = false
    if (!r.ok) {
        problemaServidores.value = r.problema
        return
    }
    servidores.value = r.data
}

const pendiente = useTerminoDirectorioPendiente()
onMounted(async () => {
    await cargarServidores()
    // Viene de Ctrl K («Buscar en todos los servidores»): esa fue la búsqueda pedida.
    if (pendiente.value) {
        texto.value = pendiente.value
        pendiente.value = null
        if (servidores.value) {
            void buscar()
        }
    }
})

// Ctrl K estando ya aquí: la página no se vuelve a montar.
watch(pendiente, (termino) => {
    if (termino && servidores.value) {
        texto.value = termino
        pendiente.value = null
        void buscar()
    }
})

const errorGeneral = computed(() => problemaServidores.value ?? problema.value)
const tipoError = computed(() => (errorGeneral.value ? tipoErrorBuscador(errorGeneral.value) : null))

const nombresServidores = computed(() => listaNombres((servidores.value ?? []).map(s => s.nombre)))
const cuantosElegidos = computed(() => (elegidos.value.length || servidores.value?.length) ?? 0)

const menuServidores = computed<DropdownMenuItem[]>(() => (servidores.value ?? []).map(servidor => ({
    label: servidor.nombre,
    type: 'checkbox' as const,
    checked: !elegidos.value.length || elegidos.value.includes(servidor.id),
    onUpdateChecked: (marcado: boolean) => {
        const todos = (servidores.value ?? []).map(s => s.id)
        const actuales = elegidos.value.length ? elegidos.value : todos
        const siguiente = marcado ? [...new Set([...actuales, servidor.id])] : actuales.filter(id => id !== servidor.id)
        elegidos.value = siguiente.length === todos.length || !siguiente.length ? [] : siguiente
    },
    onSelect: (evento: Event) => evento.preventDefault(),
})))

function nivelEn(servidorId: number): NivelDirectorio | null {
    return servidores.value?.find(s => s.id === servidorId)?.nivel_maximo ?? null
}

/* ---------------------------------------------------------------- buscar */
const elegida = shallowRef<FilaDirectorio | null>(null)

async function buscar() {
    if (!puedeBuscar.value) {
        return
    }
    elegida.value = null
    fichas.olvidar()
    await buscador.buscar()
}

const grupos = computed(() => (busqueda.value ? agruparPorServidor(busqueda.value) : []))
const resumen = computed(() => (busqueda.value ? resumenBusqueda(busqueda.value) : null))
const colorResumen = computed(() => (resumen.value?.tipo === 'completa' ? 'success' : resumen.value?.tipo === 'vacia' ? 'neutral' : 'warning'))

function claveFila(fila: FilaDirectorio): string {
    return `${fila.servidor_id}:${fila.empresa.id}:${fila.cliente_id}`
}

function abrir(fila: FilaDirectorio) {
    elegida.value = fila
}

const servidorElegido = computed(() => busqueda.value?.servidores.find(s => s.id === elegida.value?.servidor_id) ?? null)
</script>

<template>
    <PanelPagina
        id="directorio"
        titulo="Directorio"
        encabezado-propio
    >
        <div class="flex min-w-0 gap-0 lg:min-h-0 lg:flex-1">
            <section
                class="surface-card flex min-w-0 flex-1 flex-col rounded-[1.25rem] lg:min-h-0"
                :class="[elegida ? 'max-lg:hidden lg:rounded-e-none' : '']"
                data-prueba="buscador-directorio"
            >
                <div class="flex items-start gap-3 px-4 pt-4 pb-3 lg:px-5">
                    <div class="flex min-w-0 flex-1 flex-col">
                        <h1 class="text-lg font-semibold text-highlighted">
                            Buscar en todos los servidores
                        </h1>
                        <p
                            class="text-[0.8125rem] text-muted"
                            data-prueba="nunca-nit"
                        >
                            Por nombre, teléfono o código del cliente. Nunca por NIT ni DPI.
                        </p>
                    </div>
                    <AyudaBoton
                        solo-icono
                        class="boton-flotante boton-circulo"
                    />
                </div>

                <!-- Buscar al pulsar: Enter o el botón, nunca mientras escribe. -->
                <div class="flex flex-col gap-2.5 px-4 pb-3 sm:flex-row sm:items-center lg:px-5">
                    <UInput
                        v-model="texto"
                        icon="i-lucide-search"
                        size="xl"
                        placeholder="Nombre, teléfono o código…"
                        aria-label="Nombre, teléfono o código del cliente"
                        autocomplete="off"
                        maxlength="100"
                        class="min-w-0 flex-1"
                        :disabled="!servidores"
                        data-prueba="texto-directorio"
                        @keydown.enter.prevent="buscar"
                    />
                    <div class="flex items-center gap-2.5">
                        <UDropdownMenu
                            v-if="servidores && servidores.length > 1"
                            :items="menuServidores"
                            :content="{ align: 'end' }"
                        >
                            <UButton
                                :label="`${cuantosElegidos} ${cuantosElegidos === 1 ? 'servidor' : 'servidores'}`"
                                icon="i-lucide-server"
                                trailing-icon="i-lucide-chevron-down"
                                color="neutral"
                                variant="outline"
                                size="lg"
                                class="rounded-full"
                                data-prueba="elegir-servidores"
                            />
                        </UDropdownMenu>
                        <UButton
                            label="Buscar"
                            icon="i-lucide-search"
                            size="lg"
                            class="max-lg:hidden"
                            :loading="buscando"
                            :disabled="!puedeBuscar"
                            data-prueba="buscar-directorio"
                            @click="buscar"
                        />
                    </div>
                </div>

                <div
                    class="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
                    data-prueba="resultados-directorio"
                >
                    <!-- Errores que no son de un servidor: sin alcance, tope, apagado u otro. -->
                    <div
                        v-if="tipoError === 'sin_alcance'"
                        class="px-4 py-10 lg:px-5"
                    >
                        <UEmpty
                            icon="i-lucide-lock"
                            title="Todavía no puedes buscar en otros servidores"
                            description="Un administrador tiene que darte el permiso y elegir en qué servidores y empresas buscas (Ajustes › Directorio de clientes › Quién puede buscar)."
                            variant="naked"
                            data-prueba="sin-alcance"
                        />
                    </div>
                    <div
                        v-else-if="tipoError === 'apagado'"
                        class="px-4 py-10 lg:px-5"
                    >
                        <UEmpty
                            icon="i-lucide-pause"
                            title="El directorio está apagado"
                            description="Quien administra el directorio lo puede encender en Ajustes › Directorio de clientes › Servidores."
                            variant="naked"
                            data-prueba="directorio-apagado"
                        />
                    </div>
                    <div
                        v-else-if="tipoError === 'limite' && problema"
                        class="px-4 lg:px-5"
                    >
                        <UAlert
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-clock"
                            title="Llegaste al tope de búsquedas por minuto."
                            description="Espera un momento y vuelve a buscar. El tope es para que nadie saque la cartera completa."
                            data-prueba="limite-directorio"
                        />
                    </div>
                    <div
                        v-else-if="errorGeneral"
                        class="px-4 lg:px-5"
                    >
                        <ProblemaAlerta
                            :problema="errorGeneral"
                            :reintentar="problemaServidores ? cargarServidores : buscar"
                            :reintentando="cargandoServidores || buscando"
                        />
                    </div>

                    <!-- Un solo «Buscando…» para toda la búsqueda. -->
                    <div
                        v-else-if="buscando && !busqueda"
                        class="flex flex-col gap-3 px-4 py-2 lg:px-5"
                        aria-busy="true"
                        data-prueba="buscando"
                    >
                        <p
                            class="flex items-center gap-2 text-sm text-muted"
                            role="status"
                        >
                            <UIcon
                                name="i-lucide-loader-circle"
                                class="size-4 animate-spin motion-reduce:animate-none"
                            />
                            Buscando en {{ cuantosElegidos }} {{ cuantosElegidos === 1 ? 'servidor' : 'servidores' }}…
                        </p>
                        <USkeleton
                            v-for="n in 4"
                            :key="n"
                            class="h-12 w-full"
                        />
                    </div>

                    <div
                        v-else-if="!busqueda"
                        class="flex flex-1 items-center justify-center px-4 py-12 lg:px-5"
                    >
                        <USkeleton
                            v-if="cargandoServidores"
                            class="h-24 w-80"
                        />
                        <UEmpty
                            v-else
                            icon="i-lucide-globe"
                            :title="`Busca en ${nombresServidores} a la vez`"
                            description="Escribe al menos 3 letras del nombre, el teléfono completo o el código, y pulsa «Buscar». Cada servidor manda sus resultados; ninguno se copia aquí."
                            variant="naked"
                            data-prueba="inicio-directorio"
                        />
                    </div>

                    <template v-else>
                        <div
                            v-if="resumen"
                            class="px-4 lg:px-5"
                        >
                            <UAlert
                                :color="colorResumen"
                                variant="subtle"
                                :icon="resumen.tipo === 'completa' ? 'i-lucide-circle-check' : resumen.tipo === 'vacia' ? 'i-lucide-search' : 'i-lucide-triangle-alert'"
                                :title="resumen.titulo"
                                :description="resumen.detalle"
                                :actions="resumen.faltan.some(servidorReintentable) ? [{ label: 'Reintentar los que faltan', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: buscando, onClick: () => buscador.reintentar(resumen?.faltan.filter(servidorReintentable).map(s => s.id) ?? []) }] : undefined"
                                :data-resumen="resumen.tipo"
                                data-prueba="resumen-busqueda"
                            />
                        </div>

                        <div
                            v-if="resumen && resumen.tipo !== 'vacia' && resumen.tipo !== 'vacia_parcial'"
                            class="flex flex-col border-t border-(--ax-borde)"
                        >
                            <div class="hidden grid-cols-[minmax(0,1.9fr)_7.25rem_minmax(0,1.1fr)_minmax(0,1.1fr)_1rem] gap-3.5 bg-elevated/50 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted lg:grid">
                                <span>Cliente</span>
                                <span>Estado</span>
                                <span>Empresa y servicios</span>
                                <span>Municipio o zona</span>
                                <span />
                            </div>
                            <template
                                v-for="grupo in grupos"
                                :key="grupo.servidor.id"
                            >
                                <div
                                    class="flex flex-wrap items-center gap-2 border-y border-(--ax-borde) bg-elevated/50 px-4 py-2.5 text-[0.8125rem] lg:px-5"
                                    :data-grupo="grupo.servidor.nombre"
                                >
                                    <UIcon
                                        name="i-lucide-server"
                                        class="size-4 text-muted"
                                    />
                                    <span class="text-sm font-semibold text-highlighted">{{ grupo.servidor.nombre }}</span>
                                    <UBadge
                                        v-if="grupo.servidor.propio"
                                        label="Este servidor"
                                        color="primary"
                                        variant="soft"
                                        size="sm"
                                    />
                                    <UBadge
                                        :label="ESTADOS_SERVIDOR[estadoServidor(grupo.servidor.estado, grupo.servidor.motivo)].etiqueta"
                                        :icon="ESTADOS_SERVIDOR[estadoServidor(grupo.servidor.estado, grupo.servidor.motivo)].icono"
                                        :color="ESTADOS_SERVIDOR[estadoServidor(grupo.servidor.estado, grupo.servidor.motivo)].color"
                                        variant="subtle"
                                        size="sm"
                                    />
                                    <span class="text-muted">· {{ grupo.servidor.estado === 'ok' ? `${grupo.servidor.resultados ?? grupo.filas.length} ${(grupo.servidor.resultados ?? grupo.filas.length) === 1 ? 'resultado' : 'resultados'}${grupo.servidor.truncado ? ', hay más' : ''}` : 'sin respuesta' }}</span>
                                    <span class="flex-1" />
                                    <span
                                        v-if="nivelEn(grupo.servidor.id)"
                                        class="text-muted max-sm:hidden"
                                    >Ves hasta <b class="text-default">{{ NIVELES[nivelEn(grupo.servidor.id) ?? 'resultado'].etiqueta }}</b></span>
                                </div>

                                <div
                                    v-if="avisoServidor(grupo.servidor)"
                                    class="px-4 py-3 lg:px-5"
                                >
                                    <UAlert
                                        :color="grupo.servidor.estado === 'en_pausa' ? 'neutral' : grupo.servidor.estado === 'sin_acceso' ? 'error' : 'warning'"
                                        variant="subtle"
                                        :icon="ESTADOS_SERVIDOR[estadoServidor(grupo.servidor.estado, grupo.servidor.motivo)].icono"
                                        :title="avisoServidor(grupo.servidor)?.titulo"
                                        :description="avisoServidor(grupo.servidor)?.detalle"
                                        :actions="servidorReintentable(grupo.servidor) ? [{ label: `Reintentar ${grupo.servidor.nombre}`, icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: buscando, onClick: () => buscador.reintentar([grupo.servidor.id]) }] : undefined"
                                        data-prueba="aviso-servidor"
                                    />
                                </div>
                                <p
                                    v-else-if="!grupo.filas.length"
                                    class="px-4 py-3 text-[0.8125rem] text-muted lg:px-5"
                                >
                                    Ningún cliente coincide en {{ grupo.servidor.nombre }}.
                                </p>
                                <div
                                    v-if="grupo.servidor.truncado"
                                    class="px-4 pt-3 lg:px-5"
                                >
                                    <UAlert
                                        color="info"
                                        variant="subtle"
                                        icon="i-lucide-info"
                                        :title="`${grupo.servidor.nombre} tiene más de 20 coincidencias.`"
                                        description="Escribe más del nombre, el teléfono o el código para encontrarlo. El directorio no tiene «ver más», a propósito."
                                    />
                                </div>

                                <UButton
                                    v-for="fila in grupo.filas"
                                    :key="claveFila(fila)"
                                    color="neutral"
                                    variant="ghost"
                                    class="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1 rounded-none border-b border-(--ax-borde) px-4 py-3 text-start font-normal last:border-b-0 lg:grid-cols-[minmax(0,1.9fr)_7.25rem_minmax(0,1.1fr)_minmax(0,1.1fr)_1rem] lg:px-5"
                                    :class="elegida && claveFila(elegida) === claveFila(fila) ? 'bg-primary/5 shadow-[inset_3px_0_0_var(--ui-primary)]' : ''"
                                    :aria-label="`Ver ${fila.nombre}, ${fila.empresa.nombre}`"
                                    :data-fila="fila.nombre"
                                    @click="abrir(fila)"
                                >
                                    <span class="flex min-w-0 items-center gap-3">
                                        <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-elevated text-muted max-sm:hidden">
                                            <UIcon
                                                :name="fila.tipo === 'empresa' ? 'i-lucide-building-2' : 'i-lucide-user'"
                                                class="size-4"
                                            />
                                        </span>
                                        <span class="flex min-w-0 flex-col gap-0.5">
                                            <span class="truncate text-sm font-semibold text-highlighted">{{ fila.nombre }}</span>
                                            <span class="text-xs text-muted max-lg:hidden">{{ detalleFila(fila) }}</span>
                                            <span class="text-xs text-muted lg:hidden">{{ fila.empresa.nombre }} · {{ lugarFila(fila).principal }} · {{ textoServicios(fila) }}</span>
                                            <UBadge
                                                v-if="rotuloGrupo(fila)"
                                                :label="rotuloGrupo(fila) ?? ''"
                                                icon="i-lucide-link"
                                                color="info"
                                                variant="outline"
                                                size="sm"
                                                class="self-start"
                                                data-prueba="rotulo-grupo"
                                            />
                                        </span>
                                    </span>
                                    <span>
                                        <UBadge
                                            :label="ESTADOS_CLIENTE[fila.estado_general].etiqueta"
                                            :icon="ESTADOS_CLIENTE[fila.estado_general].icono"
                                            :color="ESTADOS_CLIENTE[fila.estado_general].color"
                                            variant="subtle"
                                            size="sm"
                                            data-prueba="estado-cliente"
                                        />
                                    </span>
                                    <span class="flex min-w-0 flex-col max-lg:hidden">
                                        <span class="truncate text-sm font-semibold text-default">{{ fila.empresa.nombre }}</span>
                                        <span class="text-xs text-muted">{{ textoServicios(fila) }}</span>
                                    </span>
                                    <span class="flex min-w-0 flex-col max-lg:hidden">
                                        <span class="text-sm font-semibold text-default">{{ lugarFila(fila).principal }}</span>
                                        <span
                                            v-if="lugarFila(fila).secundario"
                                            class="text-xs text-muted"
                                        >{{ lugarFila(fila).secundario }}</span>
                                    </span>
                                    <UIcon
                                        name="i-lucide-chevron-right"
                                        class="size-4 text-dimmed max-lg:hidden"
                                    />
                                </UButton>
                            </template>
                        </div>
                    </template>
                </div>
            </section>

            <LazyDirectorioVistaRapida
                v-if="elegida && servidorElegido"
                :key="claveFila(elegida)"
                :fila="elegida"
                :servidor="servidorElegido"
                :nivel="nivelEn(elegida.servidor_id)"
                :leer="fichas.leer"
                class="lg:w-[25rem] lg:shrink-0 lg:rounded-s-none lg:border-s lg:border-(--ax-borde)"
                @cerrar="elegida = null"
            />
        </div>

        <!-- Teléfono: «Buscar» fijo abajo (tablero DirBuscadorMovil). -->
        <PanelBarraAccion
            v-if="!elegida"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Buscar"
                icon="i-lucide-search"
                :loading="buscando"
                :disabled="!puedeBuscar"
                data-prueba="buscar-directorio-movil"
                @click="buscar"
            />
        </PanelBarraAccion>
    </PanelPagina>
</template>
