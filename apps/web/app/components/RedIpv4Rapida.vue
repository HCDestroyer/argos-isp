<script setup lang="ts">
/**
 * Vista rápida de una red IPv4 (tableros `Redes1216RouterRed` y `Redes1216Direcciones`): uso con su
 * barra, las reservadas, el mapa IP por IP (`RedIpv4Mapa`, compacto con «Ver completo»), gateway, lo
 * que se entrega, DNS y los planes que la usan; al pie, «Mover». En escritorio va al lado de la lista
 * (`sinCabecera` en falso, con su ×); en el teléfono la monta quien la abre a pantalla completa.
 */
const props = withDefaults(defineProps<{
    red: RedIpv4
    routerNombre: string | null
    /** Planes del router que toman IP de sus redes (null: no se sabe, no se muestra la fila). */
    planes?: string[] | null
    /** Sin cabecera ni pie: el panel del teléfono pone los suyos. */
    sinCabecera?: boolean
}>(), {
    planes: null,
    sinCabecera: false,
})

const emit = defineEmits<{
    editar: []
    mover: []
    cerrar: []
}>()

const { puede } = usePermisos()

/** «Además, 2 reservadas: el gateway y la que queda fuera del rango.» */
const reservadas = computed(() => {
    const n = props.red.ocupacion.reservadas
    if (!n) {
        return null
    }
    const fuera = n - 1
    const detalle = fuera <= 0 ? 'el gateway' : `el gateway y ${fuera === 1 ? 'la que queda' : `las ${formatearEntero(fuera)} que quedan`} fuera del rango`
    return { n: formatearEntero(n), detalle }
})

const entrega = computed(() => (props.red.rango_inicio && props.red.rango_fin ? `${props.red.rango_inicio} – ${props.red.rango_fin}` : 'Toda la red'))
const dns = computed(() => [props.red.dns_primario, props.red.dns_secundario].filter(Boolean).join(' · ') || 'Los del router')

/** «Ver sus 796 servicios» (`GET /servicios?red_ipv4_id=`). */
const textoServicios = computed(() => {
    const n = props.red.ocupacion.asignadas
    return n === 1 ? 'Ver su servicio' : `Ver sus ${formatearEntero(n)} servicios`
})

/** «Fibra 50, Fibra 100 y 4 más»; las redes estáticas se eligen en el alta de cada servicio. */
const planesTexto = computed(() => {
    if (props.red.tipo === 'estatico') {
        return 'Se elige en el alta de cada servicio'
    }
    const lista = props.planes
    if (!lista) {
        return null
    }
    if (!lista.length) {
        return 'Ninguno'
    }
    return lista.length <= 2 ? unirY(lista) : `${lista.slice(0, 2).join(', ')} y ${lista.length - 2} más`
})
</script>

<template>
    <!-- min-w-0: en la columna de 23rem el detalle de la IP elegida (nombre, user PPP y plan en una
         línea) empujaba la vista rápida a su ancho natural y desbordaba la ficha (bug del PM, 24 dic). -->
    <div
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        :aria-label="`Vista rápida de la red ${red.cidr}`"
        data-prueba="vista-rapida-red"
    >
        <div
            v-if="!sinCabecera"
            class="flex flex-col gap-2 border-b border-(--ax-borde) px-4 pt-3.5 pb-2.5"
        >
            <div class="flex items-start gap-2">
                <div class="flex min-w-0 flex-1 flex-col">
                    <span class="font-mono text-lg font-semibold text-highlighted">{{ red.cidr }}</span>
                    <span class="truncate text-xs text-muted">{{ [red.nombre, routerNombre].filter(Boolean).join(' · ') }}</span>
                </div>
                <UButton
                    v-if="puede('redes.editar')"
                    :icon="ICONOS.editar"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :aria-label="`Editar la red ${red.cidr}`"
                    :title="`Editar la red ${red.cidr}`"
                    data-prueba="rapida-editar"
                    @click="emit('editar')"
                />
                <UButton
                    icon="i-lucide-x"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    aria-label="Cerrar vista rápida"
                    title="Cerrar"
                    @click="emit('cerrar')"
                />
            </div>
            <span class="flex flex-wrap gap-1.5">
                <RedTipoBadge :red="red" />
                <RedEstadoBadge :ocupacion="red.ocupacion" />
            </span>
        </div>
        <div
            v-else
            class="flex flex-wrap gap-1.5"
        >
            <RedTipoBadge :red="red" />
            <RedEstadoBadge :ocupacion="red.ocupacion" />
        </div>

        <div
            class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto"
            :class="sinCabecera ? 'pt-3' : 'px-4 py-3'"
        >
            <RedUso :ocupacion="red.ocupacion" />
            <p
                v-if="reservadas"
                class="text-xs text-muted"
            >
                Además, <b class="text-highlighted tabular-nums">{{ reservadas.n }}</b> {{ red.ocupacion.reservadas === 1 ? 'reservada' : 'reservadas' }}: {{ reservadas.detalle }}.
            </p>
            <RedIpv4Mapa
                v-if="puede('redes.ver')"
                :red="red"
                compacto
            />
            <dl>
                <RedFila
                    etiqueta="Gateway"
                    mono
                >
                    {{ red.gateway_efectivo ?? red.gateway ?? '—' }}{{ red.gateway_derivado ? ' (derivado)' : '' }}
                </RedFila>
                <RedFila
                    etiqueta="Se entrega"
                    :valor="entrega"
                    :mono="Boolean(red.rango_inicio)"
                />
                <RedFila
                    etiqueta="DNS"
                    :valor="dns"
                    :mono="Boolean(red.dns_primario)"
                />
                <RedFila
                    v-if="planesTexto"
                    etiqueta="Planes que la usan"
                    :valor="planesTexto"
                />
            </dl>
            <p
                v-if="red.gateway_ocupado_por"
                class="text-xs text-warning"
                :data-prueba="`gateway-ocupado-${red.id}`"
            >
                El servicio {{ red.gateway_ocupado_por }} ya tenía {{ red.gateway_efectivo }}: la conserva, pero conviene moverlo a otra IP.
            </p>
        </div>

        <UButton
            v-if="sinCabecera && puede('servicios.ver')"
            :label="textoServicios"
            icon="i-lucide-users"
            color="neutral"
            variant="outline"
            class="mt-3 justify-center rounded-full"
            :to="`/servicios?red=${red.id}`"
            data-prueba="rapida-servicios"
        />
        <div
            v-if="!sinCabecera && (puede('redes.migrar') || puede('servicios.ver'))"
            class="flex items-center gap-2 border-t border-(--ax-borde) px-4 py-2.5"
        >
            <UButton
                v-if="puede('servicios.ver')"
                :label="textoServicios"
                icon="i-lucide-users"
                color="neutral"
                variant="outline"
                size="sm"
                class="rounded-full"
                :to="`/servicios?red=${red.id}`"
                data-prueba="rapida-servicios"
            />
            <span class="flex-1" />
            <UButton
                v-if="puede('redes.migrar')"
                label="Mover"
                icon="i-lucide-arrow-right-left"
                color="neutral"
                variant="ghost"
                size="sm"
                data-prueba="rapida-mover"
                @click="emit('mover')"
            />
        </div>
    </div>
</template>
