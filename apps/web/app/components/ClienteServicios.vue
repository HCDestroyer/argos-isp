<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'

/**
 * Pestaña «Servicios» de la ficha del cliente (tableros `ServCliente` y `ServClienteMovil`,
 * aprobados el 17 dic 2026). Arriba, «Servicios · 4 · 3 activos, 1 suspendido» con «Agregar
 * servicio» siempre a la vista (en el teléfono va fijo abajo, en la barra de la página). Cada fila:
 * tipo (ícono + texto + color; en mixto lo que incluye), servicio (nombre y código, con el router y
 * la IP o «Sin router» en cable), plan con su precio al mes, adicionales (hasta 3 cápsulas y «+N
 * más») con «+ Adicional», estado y el menú ⋯.
 *
 * Estados: cargando, error con «Reintentar» (sin ningún estado, plan ni precio), vacío con el botón
 * (también con varias empresas: antes la pestaña quedaba en blanco) y solo lectura (sin el botón ni
 * «+ Adicional», con el permiso que falta).
 *
 * Los adicionales vienen resumidos en cada `Servicio` (`adicionales[]`, A1); con una API que aún no
 * los trae, se leen por servicio (`GET /servicios/:id/adicionales`, `servicios.ver`). En IPTV y
 * mixto con IPTV, la conexión con Nodo se ve en la fila solo cuando no está al día, y la fila abre
 * la vista rápida con Nodo, el acceso a la TV y los decodificadores (`ServicioIptvVistaRapida`).
 */
const props = withDefaults(defineProps<{
    /** `null` mientras no se leyeron (o si falló la lectura). */
    servicios: Servicio[] | null
    cargando?: boolean
    problema?: Problem | null
}>(), {
    cargando: false,
    problema: null,
})

const emit = defineEmits<{
    agregar: []
    reintentar: []
}>()

const { puede, enlace } = usePermisos()
const { conSelector: porEmpresa } = useEmpresaActiva()
const isla = useIsla()

const puedeAgregar = computed(() => puede('servicios.crear'))
/** Agregar un adicional pide además el catálogo (`adicionales.ver`), que la ventana lee al abrirse. */
const puedeAdicional = computed(() => puede('servicios.agregar_adicional') && puede('adicionales.ver'))

const lista = computed(() => props.servicios ?? [])
const grupos = computed(() => (porEmpresa.value
    ? agruparPorEmpresa(lista.value, servicio => servicio.empresa_id)
    : [{ empresaId: null, filas: lista.value }]))

const resumen = computed(() => {
    const total = lista.value.length
    return total ? `${total} · ${resumenEstados(lista.value)}` : ''
})

/** Aviso de solo lectura: dice qué permiso falta, con su nombre del catálogo. */
const avisoLectura = computed(() => {
    if (puedeAgregar.value && puedeAdicional.value) {
        return null
    }
    if (!puedeAgregar.value && !puedeAdicional.value) {
        return 'Agregar servicios necesita el permiso «Crear servicios»; agregar adicionales, «Agregar adicional».'
    }
    return puedeAgregar.value
        ? 'Agregar adicionales necesita el permiso «Agregar adicional».'
        : 'Agregar servicios necesita el permiso «Crear servicios».'
})

/*
|--------------------------------------------------------------------------
| Adicionales por servicio
|--------------------------------------------------------------------------
*/

interface AdicionalesFila {
    cargando: boolean
    lista: AdicionalServicioResumen[] | null
}

const adicionales = ref(new Map<number, AdicionalesFila>())
const MAX_CAPSULAS = 3

/** Texto de la conexión con Nodo en la fila (ámbar enviando, rojo rechazado o sin respuesta, gris apagado). */
const COLOR_NODO: Record<PresentacionNodo['color'], string> = {
    success: 'text-success',
    warning: 'text-warning',
    error: 'text-error',
    neutral: 'text-muted',
}

async function cargarAdicionales(servicio: Servicio) {
    if (!puede('servicios.ver')) {
        adicionales.value.set(servicio.id, { cargando: false, lista: null })
        return
    }
    adicionales.value.set(servicio.id, { cargando: true, lista: adicionales.value.get(servicio.id)?.lista ?? null })
    const resultado = await useAdicionalesServicio().listar(servicio.id, 'activo')
    adicionales.value.set(servicio.id, { cargando: false, lista: resultado.ok ? resultado.data.data.map(resumenAdicional) : null })
}

watch(() => props.servicios, (servicios) => {
    adicionales.value = new Map()
    for (const servicio of servicios ?? []) {
        if (servicio.adicionales) {
            adicionales.value.set(servicio.id, { cargando: false, lista: servicio.adicionales.filter(a => a.estado === 'activo') })
        }
        else {
            void cargarAdicionales(servicio)
        }
    }
}, { immediate: true })

function textoModalidad(asignacion: AdicionalServicioResumen): string {
    if (asignacion.modalidad === 'cobrado') {
        return `cobrado ${formatearQuetzales(asignacion.precio)}`
    }
    return asignacion.modalidad === 'incluido' ? 'incluido en el plan' : 'cortesía'
}

/*
|--------------------------------------------------------------------------
| Textos de la fila
|--------------------------------------------------------------------------
*/

function tipoDe(servicio: Servicio): TipoServicio {
    return tipoServicioDe(servicio)
}

/** «Casa» (con el código aparte) o, sin nombre, el código o el usuario PPP. */
function tituloServicio(servicio: Servicio): string {
    return servicio.nombre || servicio.codigo || etiquetaServicio(servicio)
}

function codigoAparte(servicio: Servicio): string | null {
    return servicio.nombre && servicio.codigo ? servicio.codigo : null
}

/** Router, IP y conexión; en cable «Sin router» y los televisores. */
function detalleServicio(servicio: Servicio): string {
    const tipo = tipoDe(servicio)
    if (!usaRouter(tipo, servicio.componentes)) {
        return ['Sin router', servicio.puntos ? `${servicio.puntos} ${servicio.puntos === 1 ? 'televisor' : 'televisores'}` : null].filter(Boolean).join(' · ')
    }
    if (tipo === 'iptv' && servicio.iptv) {
        return [`Usuario de TV ${servicio.iptv.usuario}`, servicio.router_id ? nombreRouter(servicio) : null].filter(Boolean).join(' · ')
    }
    return [
        servicio.router_id ? nombreRouter(servicio) : null,
        servicio.ipv4,
        TIPOS_CONEXION[tipoConexionDe(servicio)].corta,
    ].filter(Boolean).join(' · ')
}

function precio(servicio: Servicio): string {
    return `${formatearQuetzales(servicio.precio_mensual)} al mes`
}

/*
|--------------------------------------------------------------------------
| Menú ⋯ y agregar adicional
|--------------------------------------------------------------------------
*/

const servicioAdicional = shallowRef<Servicio | null>(null)
const adicionalAbierto = ref(false)

function abrirAdicional(servicio: Servicio) {
    servicioAdicional.value = servicio
    adicionalAbierto.value = true
}

function puedeAdicionalEn(servicio: Servicio): boolean {
    return puedeAdicional.value && servicio.estado !== 'retirado'
}

async function alAgregarAdicional(asignacion: AdicionalServicio) {
    const servicio = servicioAdicional.value
    if (!servicio) {
        return
    }
    void cargarAdicionales(servicio)
    const deshacer = puede('servicios.quitar_adicional')
        ? async () => {
            const resultado = await useAdicionalesServicio().quitar(servicio.id, asignacion.id, asignacion.version, 'Deshecho al agregarlo', nuevaClaveIdempotencia())
            void cargarAdicionales(servicio)
            if (!resultado.ok) {
                isla.avisarHecho(mensajeIsla(resultado.problema), { error: true })
            }
        }
        : undefined
    isla.avisarHecho(`${asignacion.adicional_nombre} agregado a ${servicio.codigo ?? etiquetaServicio(servicio)} · ${textoModalidad(resumenAdicional(asignacion))}`, { deshacer })
}

function itemsMenu(servicio: Servicio): DropdownMenuItem[][] {
    const ruta = `/servicios/${servicio.id}`
    const principales: DropdownMenuItem[] = [
        {
            label: 'Abrir el servicio',
            description: [servicio.codigo, servicio.nombre].filter(Boolean).join(' · ') || etiquetaServicio(servicio),
            icon: 'i-lucide-external-link',
            to: enlace(ruta),
        },
    ]
    if (puedeAdicionalEn(servicio)) {
        principales.push({ label: 'Agregar adicional', description: 'Streaming, IP pública, canales…', icon: 'i-lucide-tag', onSelect: () => abrirAdicional(servicio) })
    }
    if (puede('servicios.editar') && servicio.estado !== 'retirado') {
        principales.push({ label: 'Cambiar de plan', description: `Solo planes de ${TIPOS_SERVICIO[tipoDe(servicio)].etiqueta}`, icon: 'i-lucide-arrow-right-left', to: enlace(`${ruta}?accion=cambiar_plan`) })
    }
    if (puede('facturas.ver')) {
        principales.push({ label: 'Ver sus facturas', icon: 'i-lucide-receipt', to: enlace(`${ruta}?pestana=facturas`) })
    }
    const grupos: DropdownMenuItem[][] = [principales]
    if (puede('servicios.retirar') && servicio.estado !== 'retirado') {
        grupos.push([{ label: 'Retirar servicio', description: 'Con fecha y motivo', icon: 'i-lucide-circle-x', color: 'error', to: enlace(`${ruta}?accion=retirar`) }])
    }
    return grupos
}

/*
| Vista rápida de un servicio con IPTV (tablero ServClienteIptv): al tocar su fila, sin salir de la lista.
*/
const servicioIptv = shallowRef<Servicio | null>(null)
const iptvAbierto = ref(false)

function abrirIptv(servicio: Servicio) {
    if (!conIptv(servicio)) {
        return
    }
    servicioIptv.value = servicio
    iptvAbierto.value = true
}

const columnas: TableColumn<Servicio>[] = [
    { id: 'tipo', header: 'Tipo' },
    { id: 'servicio', header: 'Servicio' },
    { id: 'plan', header: 'Plan' },
    { id: 'adicionales', header: 'Adicionales' },
    { id: 'estado', header: 'Estado' },
    { id: 'acciones', header: '', meta: { class: { th: 'w-10', td: 'w-10 text-right' } } },
]
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="cliente-servicios"
    >
        <div class="flex min-h-8 items-center gap-2.5">
            <h2 class="hidden text-base font-semibold text-highlighted sm:block">
                Servicios
            </h2>
            <span
                v-if="resumen && !problema"
                class="text-sm text-muted"
                data-prueba="servicios-resumen"
            >
                <span class="sm:hidden">{{ lista.length === 1 ? '1 servicio' : `${lista.length} servicios` }} · {{ resumenEstados(lista) }}</span>
                <span class="hidden sm:inline">{{ resumen }}</span>
            </span>
            <span class="flex-1" />
            <UButton
                v-if="puedeAgregar"
                label="Agregar servicio"
                icon="i-lucide-plus"
                size="sm"
                class="hidden rounded-full sm:inline-flex"
                data-prueba="agregar-servicio"
                @click="emit('agregar')"
            />
        </div>

        <UAlert
            v-if="avisoLectura && !problema"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            :description="avisoLectura"
            class="max-w-3xl"
            :ui="{ wrapper: 'flex-row flex-wrap items-baseline gap-x-1', description: 'mt-0' }"
            data-prueba="servicios-solo-lectura"
        />

        <UAlert
            v-if="problema"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            title="No se pudieron leer los servicios."
            description="No se muestra ningún estado, plan ni precio hasta leerlos."
            :ui="{ wrapper: 'flex-row flex-wrap items-baseline gap-x-1', description: 'mt-0' }"
            :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: cargando, onClick: () => emit('reintentar') }]"
            orientation="horizontal"
            data-prueba="servicios-error"
        />

        <div
            v-else-if="servicios === null || (cargando && !lista.length)"
            class="flex flex-col gap-3"
            aria-busy="true"
            data-prueba="servicios-cargando"
        >
            <USkeleton
                v-for="n in 4"
                :key="n"
                class="h-14 w-full"
            />
        </div>

        <UEmpty
            v-else-if="!lista.length"
            icon="i-lucide-wifi"
            title="Este cliente no tiene servicios"
            description="Agrega internet, cable, IPTV o un paquete mixto. Los adicionales (streaming, IP pública, canales premium…) se agregan después a un servicio."
            variant="naked"
            class="py-16"
            :actions="puedeAgregar ? [{ label: 'Agregar servicio', icon: 'i-lucide-plus', class: 'rounded-full', onClick: () => emit('agregar') }] : []"
            data-prueba="servicios-vacio"
        />

        <template v-else>
            <section
                v-for="grupo in grupos"
                :key="grupo.empresaId ?? 'todas'"
                class="flex min-w-0 flex-col gap-2"
                :data-prueba="porEmpresa ? `servicios-empresa-${grupo.empresaId}` : undefined"
            >
                <EncabezadoEmpresa
                    v-if="porEmpresa"
                    :empresa-id="grupo.empresaId"
                    :detalle="grupo.filas.length === 1 ? '1 servicio' : `${grupo.filas.length} servicios`"
                />

                <!-- Escritorio: tabla con tipo, servicio, plan, adicionales, estado y ⋯. -->
                <UTable
                    :data="grupo.filas"
                    :columns="columnas"
                    class="hidden sm:block"
                    :ui="{ td: 'align-top' }"
                    @select="(_evento, fila) => abrirIptv(fila.original)"
                >
                    <template #tipo-cell="{ row }">
                        <div class="flex min-w-24 flex-col items-start gap-1">
                            <TipoServicioBadge :tipo="tipoDe(row.original)" />
                            <span
                                v-if="textoComponentes(row.original)"
                                class="max-w-32 text-xs text-muted"
                            >{{ textoComponentes(row.original) }}</span>
                        </div>
                    </template>

                    <template #servicio-cell="{ row }">
                        <div
                            class="flex min-w-40 flex-col"
                            :data-prueba="`servicio-fila-${row.original.id}`"
                        >
                            <ULink
                                :to="enlace(`/servicios/${row.original.id}`)"
                                class="text-sm font-semibold text-highlighted hover:text-primary"
                            >
                                {{ tituloServicio(row.original) }}
                                <span
                                    v-if="codigoAparte(row.original)"
                                    class="font-mono text-xs font-medium text-muted"
                                >{{ codigoAparte(row.original) }}</span>
                            </ULink>
                            <span class="max-w-64 truncate text-xs text-muted">{{ detalleServicio(row.original) }}</span>
                        </div>
                    </template>

                    <template #plan-cell="{ row }">
                        <div class="flex min-w-32 flex-col">
                            <span class="text-sm font-semibold text-highlighted">{{ nombrePlan(row.original) }}</span>
                            <span class="text-xs text-muted">
                                {{ precio(row.original) }}
                                <template v-if="row.original.costo_override"> · precio especial</template>
                            </span>
                        </div>
                    </template>

                    <template #adicionales-cell="{ row }">
                        <ClienteServicioAdicionales
                            :servicio="row.original"
                            :fila="adicionales.get(row.original.id)"
                            :maximo="MAX_CAPSULAS"
                            :puede-agregar="puedeAdicionalEn(row.original)"
                            :texto-modalidad="textoModalidad"
                            @agregar="abrirAdicional(row.original)"
                            @reintentar="cargarAdicionales(row.original)"
                        />
                    </template>

                    <template #estado-cell="{ row }">
                        <div class="flex flex-col items-start gap-1">
                            <EstadoServicioBadge
                                :estado="row.original.estado"
                                size="sm"
                            />
                            <UBadge
                                v-if="row.original.promesa_activa"
                                :label="PROMESA_ACTIVA.etiqueta"
                                :icon="PROMESA_ACTIVA.icono"
                                :color="PROMESA_ACTIVA.color"
                                variant="outline"
                                size="sm"
                            />
                            <SuspensionManualBadge
                                :servicio="row.original"
                                size="sm"
                                con-motivo
                            />
                            <span
                                v-if="nodoEnFila(row.original)"
                                class="flex max-w-40 items-start gap-1 text-xs font-medium"
                                :class="COLOR_NODO[nodoEnFila(row.original)!.color]"
                                :data-prueba="`nodo-servicio-${row.original.id}`"
                            >
                                <UIcon
                                    :name="nodoEnFila(row.original)!.icono"
                                    class="mt-0.5 size-3.5 shrink-0"
                                />
                                {{ nodoEnFila(row.original)!.etiqueta }}
                            </span>
                        </div>
                    </template>

                    <template #acciones-cell="{ row }">
                        <UDropdownMenu
                            :items="itemsMenu(row.original)"
                            :content="{ align: 'end' }"
                            :ui="{ content: 'w-64' }"
                        >
                            <UButton
                                icon="i-lucide-ellipsis"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                aria-label="Más acciones del servicio"
                                :data-prueba="`menu-servicio-${row.original.id}`"
                            />
                        </UDropdownMenu>
                    </template>
                </UTable>

                <!-- Teléfono: una tarjeta por servicio (tablero ServClienteMovil). -->
                <ul class="flex flex-col divide-y divide-default overflow-hidden rounded-xl border border-default sm:hidden">
                    <li
                        v-for="servicio in grupo.filas"
                        :key="servicio.id"
                        class="flex flex-col gap-2 p-3"
                        :data-prueba="`servicio-tarjeta-${servicio.id}`"
                    >
                        <div class="flex items-center gap-2">
                            <TipoServicioBadge :tipo="tipoDe(servicio)" />
                            <ULink
                                :to="enlace(`/servicios/${servicio.id}`)"
                                class="min-w-0 flex-1 truncate font-semibold text-highlighted"
                            >
                                {{ tituloServicio(servicio) }}
                                <span
                                    v-if="codigoAparte(servicio)"
                                    class="font-mono text-xs font-medium text-muted"
                                >{{ codigoAparte(servicio) }}</span>
                            </ULink>
                            <UDropdownMenu
                                :items="itemsMenu(servicio)"
                                :content="{ align: 'end' }"
                                :ui="{ content: 'w-64' }"
                            >
                                <UButton
                                    icon="i-lucide-ellipsis"
                                    color="neutral"
                                    variant="ghost"
                                    size="sm"
                                    aria-label="Más acciones del servicio"
                                />
                            </UDropdownMenu>
                        </div>
                        <div
                            class="flex items-baseline gap-2"
                            :class="conIptv(servicio) ? 'cursor-pointer' : ''"
                            :data-prueba="conIptv(servicio) ? `abrir-iptv-${servicio.id}` : undefined"
                            @click="abrirIptv(servicio)"
                        >
                            <span class="min-w-0 flex-1 truncate text-sm text-highlighted">
                                {{ nombrePlan(servicio) }}
                                <span
                                    v-if="textoComponentes(servicio)"
                                    class="text-xs text-muted"
                                >· {{ textoComponentes(servicio) }}</span>
                            </span>
                            <span class="text-sm font-semibold tabular-nums text-highlighted">{{ formatearQuetzales(servicio.precio_mensual) }}</span>
                        </div>
                        <div class="flex flex-wrap items-center gap-1.5">
                            <EstadoServicioBadge
                                :estado="servicio.estado"
                                size="sm"
                            />
                            <UBadge
                                v-if="servicio.promesa_activa"
                                :label="PROMESA_ACTIVA.etiqueta"
                                :icon="PROMESA_ACTIVA.icono"
                                :color="PROMESA_ACTIVA.color"
                                variant="outline"
                                size="sm"
                            />
                            <SuspensionManualBadge
                                :servicio="servicio"
                                size="sm"
                                con-motivo
                            />
                            <span
                                v-if="nodoEnFila(servicio)"
                                class="flex items-center gap-1 text-xs font-medium"
                                :class="COLOR_NODO[nodoEnFila(servicio)!.color]"
                            >
                                <UIcon
                                    :name="nodoEnFila(servicio)!.icono"
                                    class="size-3.5 shrink-0"
                                />
                                {{ nodoEnFila(servicio)!.etiqueta }}
                            </span>
                        </div>
                        <ClienteServicioAdicionales
                            :servicio="servicio"
                            :fila="adicionales.get(servicio.id)"
                            :maximo="MAX_CAPSULAS"
                            :puede-agregar="puedeAdicionalEn(servicio)"
                            :texto-modalidad="textoModalidad"
                            ocultar-vacio
                            @agregar="abrirAdicional(servicio)"
                            @reintentar="cargarAdicionales(servicio)"
                        />
                    </li>
                </ul>
            </section>
        </template>

        <ServicioIptvVistaRapida
            v-if="servicioIptv"
            v-model:open="iptvAbierto"
            :servicio="servicioIptv"
            @cambiado="emit('reintentar')"
        />

        <AdicionalServicioModal
            v-if="servicioAdicional"
            v-model:open="adicionalAbierto"
            :servicio="servicioAdicional"
            :asignacion="null"
            @guardado="alAgregarAdicional"
        />
    </div>
</template>
