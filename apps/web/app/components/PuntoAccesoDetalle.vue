<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Ref } from 'vue'

/**
 * Detalle de un punto de acceso a la derecha de la lista (tablero `Pend1203PuntosAcceso`): rango con
 * su ocupación, equipo (antena), VLAN y PPPoE y servicios, con «Editar», «Mover a otro router» y «⋯»
 * (Desactivar; Eliminar deshabilitado con su motivo si tiene servicios). El historial por router se
 * abre en un panel lateral. En un puerto PON, el detalle de VLAN y servidores PPPoE es la vista por
 * OLT (`/red/acceso/olts?puerto=`, respuesta 9 del PM).
 */
const props = defineProps<{
    punto: PuntoAcceso
    empresa: string | null
}>()

const emit = defineEmits<{
    editar: []
    mover: []
    cambiado: [punto: PuntoAcceso | null]
    volver: []
}>()

const { puede } = usePermisos()

const esAntena = computed(() => props.punto.tipo === 'antena')
const estado = computed(() => estadoPunto(props.punto))
const a = computed(() => props.punto.antena)
const soloLectura = computed(() => props.punto.solo_lectura)

const historialAbierto = ref(false)
const claveAbierta = ref(false)

async function leerClave(): Promise<Resultado<string | null>> {
    const r = await usePuntosAcceso().verClave(props.punto.id)
    return r.ok ? { ok: true, data: r.data.clave } : r
}
let actualizado: PuntoAcceso | null = null
async function guardarClave(_usuario: string | null, clave: string) {
    const r = await usePuntosAcceso().fijarClave(props.punto.id, props.punto.version, clave)
    actualizado = r.ok ? r.data : null
    return r
}
function alGuardarClave() {
    useToast().add({ title: 'Clave anotada', description: 'Quedó en la bitácora sin el valor.', icon: 'i-lucide-check', color: 'success' })
    if (actualizado) {
        emit('cambiado', actualizado)
    }
}
const desactivarAbierto = ref(false)
const eliminarAbierto = ref(false)

const puedeEditar = computed(() => esAntena.value ? puede('antenas.editar') : puede('olts.editar'))
const puedeMover = computed(() => puede('puntos_acceso.mover_router') && props.punto.router_id !== null && !soloLectura.value)

/** «Eliminar» solo sin historial (`contratos/eliminar.md`): con servicios, deshabilitado con su motivo. */
const motivoNoEliminar = computed(() => (props.punto.servicios > 0 ? `No se puede: tiene ${formatearEntero(props.punto.servicios)} servicios e historial. Desactívala.` : null))

function abrirCon(bandera: Ref<boolean>): () => void {
    return () => {
        bandera.value = true
    }
}

const menu = computed<DropdownMenuItem[][]>(() => {
    if (!esAntena.value || soloLectura.value) {
        return []
    }
    const grupo: DropdownMenuItem[] = []
    if (props.punto.activo && puede('antenas.desactivar')) {
        grupo.push({ label: 'Desactivar', description: `No se ofrece a servicios nuevos; los ${formatearEntero(props.punto.servicios)} la conservan.`, icon: 'i-lucide-circle-pause', onSelect: abrirCon(desactivarAbierto) })
    }
    if (!props.punto.activo && puede('antenas.activar')) {
        grupo.push({ label: 'Activar', description: 'Vuelve a ofrecerse a servicios nuevos.', icon: 'i-lucide-circle-play', onSelect: abrirCon(desactivarAbierto) })
    }
    if (puede('antenas.eliminar')) {
        grupo.push({
            label: 'Eliminar',
            description: motivoNoEliminar.value ?? 'Solo si nunca tuvo servicios. Libera su rango.',
            icon: 'i-lucide-x',
            color: 'error',
            disabled: Boolean(motivoNoEliminar.value),
            onSelect: abrirCon(eliminarAbierto),
        })
    }
    return grupo.length ? [grupo] : []
})

function cambiarActiva(): Promise<Resultado<PuntoAcceso>> {
    return props.punto.activo
        ? usePuntosAcceso().desactivarAntena(props.punto.id, props.punto.version)
        : usePuntosAcceso().activarAntena(props.punto.id, props.punto.version)
}

/* Servicios activos del punto (para el indicador): con `servicios.ver`. */
const activos = ref<number | null>(null)
async function cargarActivos() {
    activos.value = null
    if (!puede('servicios.ver') || !props.punto.servicios) {
        activos.value = props.punto.servicios ? null : 0
        return
    }
    const r = await leerTodas(cursor => useServicios().listar({ punto_acceso_id: props.punto.id, excluir_retirados: true, limit: 200 }, cursor), 5)
    activos.value = r.ok && r.data.completa ? r.data.filas.filter(s => s.estado === 'activo').length : null
}
watch(() => [props.punto.id, props.punto.servicios], cargarActivos, { immediate: true })

const ubicacion = computed(() => {
    const coord = a.value?.coordenadas?.replace(',', ', ').replace(/-/g, '−')
    return [coord, a.value?.azimut_grados !== null && a.value?.azimut_grados !== undefined ? `${a.value.azimut_grados}°` : null, a.value?.altura_m ? `${a.value.altura_m} m` : null].filter(Boolean).join(' · ')
})
const frecuencia = computed(() => [a.value?.frecuencia_mhz ? `${formatearEntero(a.value.frecuencia_mhz)} MHz` : null, a.value?.ancho_canal_mhz ? `${a.value.ancho_canal_mhz} MHz` : null].filter(Boolean).join(' · '))
const libres = computed(() => props.punto.ocupacion ? `${textoOcupacion(props.punto.ocupacion)} · ${formatearEntero(props.punto.ocupacion.libres)} libres` : '')
</script>

<template>
    <OperPanelLateral
        data-prueba="detalle-punto"
        :data-punto="punto.id"
    >
        <template #encabezado>
            <UButton
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="ghost"
                size="sm"
                class="-ms-1 rounded-full lg:hidden"
                aria-label="Volver a la lista"
                @click="emit('volver')"
            />
            <span class="pastilla-icono size-11 shrink-0 rounded-xl bg-(--ax-panel) text-muted">
                <UIcon
                    :name="iconoPunto(punto)"
                    class="size-5"
                />
            </span>
            <div class="flex min-w-0 flex-1 flex-col">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 class="truncate text-base font-bold text-highlighted">
                        {{ punto.etiqueta }}
                    </h2>
                    <UBadge
                        :label="estado.label"
                        :icon="estado.icon"
                        :color="estado.color"
                        variant="soft"
                        size="sm"
                        data-prueba="estado-punto"
                    />
                </div>
                <p class="text-meta text-muted">
                    {{ esAntena ? ubicacionPunto(punto, empresa) : [punto.olt_nombre, punto.router_nombre ?? 'Sin router'].filter(Boolean).join(' · ') }}
                </p>
            </div>
            <UButton
                icon="i-lucide-history"
                color="neutral"
                variant="ghost"
                class="rounded-full"
                title="Historial del punto"
                aria-label="Historial del punto"
                data-prueba="historial-punto-abrir"
                @click="historialAbierto = true"
            />
        </template>

        <UAlert
            v-if="punto.movimiento_en_curso_id"
            color="info"
            variant="subtle"
            icon="i-lucide-arrow-left-right"
            title="Se está moviendo a otro router."
            description="El avance va en la isla de abajo."
            :actions="[{ label: 'Ver el movimiento', color: 'info', variant: 'outline', to: `/red/acceso/movimientos/${punto.movimiento_en_curso_id}` }]"
        />
        <UAlert
            v-if="soloLectura"
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            :title="`Lo administra ${punto.origen}.`"
            description="En Argos no se edita: lo escribe su sincronización."
        />

        <section
            class="flex flex-col gap-2"
            data-prueba="detalle-rango"
        >
            <div class="flex items-center gap-2">
                <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    Rango de IP
                </h3>
                <UButton
                    v-if="esAntena && puedeEditar && !soloLectura"
                    label="Cambiar"
                    variant="link"
                    size="sm"
                    class="p-0"
                    @click="emit('editar')"
                />
            </div>
            <template v-if="punto.ocupacion">
                <div class="flex items-baseline justify-between gap-2">
                    <span class="font-mono text-sm font-bold text-highlighted">{{ textoRango(punto) }}</span>
                </div>
                <RangoOcupacion
                    :ocupacion="punto.ocupacion"
                    :texto="libres"
                />
                <p class="text-xs text-muted">
                    Reservado para {{ esAntena ? 'esta antena' : 'este puerto' }}: la IPAM no lo da a servicios de otro punto.
                </p>
            </template>
            <RangoOcupacion
                v-else
                :ocupacion="null"
            />
        </section>

        <section
            v-if="esAntena && a"
            class="flex flex-col border-t border-(--ax-borde) pt-4"
            data-prueba="detalle-equipo"
        >
            <h3 class="mb-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                Equipo
            </h3>
            <DatoPar
                etiqueta="Tipo"
                :valor="TIPOS_ANTENA.find(t => t.value === a!.tipo_antena)?.label ?? '—'"
            />
            <DatoPar
                etiqueta="Marca y modelo"
                :valor="[a.marca, a.modelo].filter(Boolean).join(' ') || '—'"
            />
            <DatoPar etiqueta="IP de gestión">
                <span class="inline-flex items-center gap-1.5">
                    <b class="font-mono text-[0.8rem]">{{ textoGestion(a.ip_gestion, a.puerto_gestion) }}</b>
                    <UButton
                        v-if="urlGestion(a.ip_gestion, a.puerto_gestion)"
                        label="Abrir"
                        icon="i-lucide-external-link"
                        variant="link"
                        size="xs"
                        class="px-0"
                        :to="urlGestion(a.ip_gestion, a.puerto_gestion) ?? undefined"
                        target="_blank"
                    />
                </span>
            </DatoPar>
            <DatoPar
                etiqueta="Usuario"
                :valor="a.usuario_gestion ?? '—'"
                mono
            />
            <!-- Clave de gestión (PM, 4 dic 2026): el mismo patrón que los equipos del cliente. -->
            <DatoPar
                etiqueta="Clave"
                data-prueba="detalle-clave"
            >
                <ClaveGuardada
                    :tiene-clave="a.tiene_clave"
                    :puede-ver="puede('puntos_acceso.ver_clave')"
                    :puede-cambiar="puede('puntos_acceso.fijar_clave') && !soloLectura"
                    :que="`la antena ${punto.etiqueta}`"
                    :leer="leerClave"
                    @cambiar="claveAbierta = true"
                />
            </DatoPar>
            <DatoPar
                etiqueta="Frecuencia"
                :valor="frecuencia || '—'"
            />
            <DatoPar
                etiqueta="SSID"
                :valor="a.ssid ?? '—'"
            />
            <DatoPar
                etiqueta="Ubicación"
                :valor="ubicacion || '—'"
            />
        </section>

        <section
            class="flex flex-col border-t border-(--ax-borde) pt-4"
            data-prueba="detalle-vlans"
        >
            <div class="mb-1 flex items-center gap-2">
                <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    VLAN y PPPoE
                </h3>
                <UButton
                    v-if="!esAntena && puede('red_acceso.ver')"
                    label="Ver el camino"
                    variant="link"
                    size="sm"
                    class="p-0"
                    :to="`/red/acceso/olts?puerto=${punto.id}`"
                    data-prueba="ver-vlans-puerto"
                />
            </div>
            <DatoPar
                v-for="vlan in punto.vlans"
                :key="vlan.id"
                :etiqueta="`VLAN ${vlan.vlan_id}`"
                :valor="vlan.nombre"
            />
            <p
                v-if="!punto.vlans.length"
                class="text-sm text-muted"
            >
                Sin VLAN.
            </p>
        </section>

        <section
            class="flex flex-col gap-2 border-t border-(--ax-borde) pt-4"
            data-prueba="detalle-servicios"
        >
            <div class="flex items-center gap-2">
                <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    Servicios
                </h3>
                <UButton
                    v-if="punto.servicios && puede('servicios.ver')"
                    :label="`Ver los ${formatearEntero(punto.servicios)}`"
                    variant="link"
                    size="sm"
                    class="p-0"
                    :to="`/servicios?punto=${punto.id}`"
                    data-prueba="ver-servicios-punto"
                />
            </div>
            <div class="grid grid-cols-3 gap-2">
                <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                    <span class="text-xs text-muted">Servicios</span>
                    <span class="text-lg font-bold text-highlighted tabular-nums">{{ formatearEntero(punto.servicios) }}</span>
                </div>
                <div
                    v-if="activos !== null"
                    class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2"
                >
                    <span class="text-xs text-muted">Activos</span>
                    <span class="text-lg font-bold text-highlighted tabular-nums">{{ formatearEntero(activos) }}</span>
                </div>
                <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                    <span class="text-xs text-muted">Con IP pública</span>
                    <span
                        class="text-lg font-bold text-highlighted tabular-nums"
                        data-prueba="detalle-ip-publica"
                    >{{ formatearEntero(punto.servicios_ip_publica) }}</span>
                </div>
            </div>
            <p
                v-if="!esAntena"
                class="text-xs text-muted"
            >
                El puerto PON sale de SmartOLT o se crea a mano; el router y el rango se ponen aquí.
            </p>
        </section>

        <template #pie>
            <UButton
                v-if="puedeEditar && !soloLectura"
                label="Editar"
                icon="i-lucide-pencil"
                color="neutral"
                variant="outline"
                size="sm"
                class="rounded-full"
                data-prueba="editar-punto"
                v-bind="esAntena ? { onClick: () => emit('editar') } : { to: `/red/acceso/olts?puerto=${punto.id}` }"
            />
            <span class="flex-1" />
            <UButton
                v-if="puedeMover"
                label="Mover a otro router"
                icon="i-lucide-arrow-left-right"
                size="sm"
                class="glow-brand rounded-full"
                :disabled="Boolean(punto.movimiento_en_curso_id)"
                data-prueba="mover-punto"
                @click="emit('mover')"
            />
            <UDropdownMenu
                v-if="menu.length"
                :items="menu"
                :content="{ align: 'end', side: 'top' }"
                :ui="{ content: 'w-72', itemDescription: 'whitespace-normal' }"
            >
                <UButton
                    icon="i-lucide-ellipsis"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="rounded-full"
                    aria-label="Más acciones"
                    data-prueba="mas-punto"
                />
            </UDropdownMenu>
        </template>

        <USlideover
            v-model:open="historialAbierto"
            :title="`Historial de ${punto.etiqueta}`"
            description="Por qué routers pasó, quién lo movió y por qué"
            :ui="{ content: 'sm:max-w-[30rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]' }"
        >
            <template #body>
                <PuntoAccesoHistorial
                    v-if="historialAbierto"
                    :punto-id="punto.id"
                />
            </template>
        </USlideover>

        <EquipoClaveModal
            v-if="esAntena && puede('puntos_acceso.fijar_clave')"
            v-model:open="claveAbierta"
            :titulo="`Cambiar la clave de ${punto.etiqueta}`"
            :resumen="[{ etiqueta: 'Antena', valor: punto.etiqueta }, { etiqueta: 'Usuario', valor: a?.usuario_gestion ?? 'sin usuario (se edita en «Editar»)' }]"
            :usuario-inicial="a?.usuario_gestion ?? null"
            :con-usuario="false"
            :guardar="guardarClave"
            @hecho="alGuardarClave"
        />
        <ConfirmacionModal
            v-if="puede('antenas.desactivar') || puede('antenas.activar')"
            v-model:open="desactivarAbierto"
            :titulo="punto.activo ? `¿Desactivar ${punto.etiqueta}?` : `¿Activar ${punto.etiqueta}?`"
            :efecto="punto.activo ? `Deja de ofrecerse a servicios nuevos. Los ${formatearEntero(punto.servicios)} que cuelgan de ella la conservan.` : 'Vuelve a ofrecerse a servicios nuevos.'"
            :confirmar="punto.activo ? 'Desactivar' : 'Activar'"
            :icono="punto.activo ? 'i-lucide-circle-pause' : 'i-lucide-circle-play'"
            :color="punto.activo ? 'warning' : 'primary'"
            :resumen="[{ etiqueta: 'Router', valor: punto.router_nombre ?? '—' }, { etiqueta: 'Servicios', valor: formatearEntero(punto.servicios) }]"
            :ejecutar="cambiarActiva"
            @hecho="p => emit('cambiado', p)"
        />
        <ConfirmacionModal
            v-if="puede('antenas.eliminar')"
            v-model:open="eliminarAbierto"
            :titulo="`¿Eliminar ${punto.etiqueta}?`"
            efecto="Se borra la antena y se libera su rango. No se puede deshacer."
            confirmar="Eliminar"
            icono="i-lucide-trash-2"
            :resumen="[{ etiqueta: 'Router', valor: punto.router_nombre ?? '—' }]"
            :ejecutar="() => usePuntosAcceso().eliminarAntena(punto.id)"
            @hecho="emit('cambiado', null)"
        />
    </OperPanelLateral>
</template>
