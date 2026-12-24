<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Mapa IP por IP de una red IPv4 (tablero RedIps, panel derecho): una cuadrícula de 32 columnas por
 * bloque de 256 direcciones, una celda por dirección (asignada, libre, reservada, gateway; en rojo la
 * asignada a un servicio suspendido), con el bloque elegible cuando la red es mayor que un /24 y el
 * detalle de la dirección tocada (a quién es, su plan y desde cuándo). Lee `GET /redes-ipv4/:id/mapa`
 * en cada cambio de red o de bloque; si falla, error con «Reintentar» y ninguna celda inventada.
 * Colores con texto en la leyenda y en `aria-label` de cada celda: el color nunca va solo.
 */
const props = withDefaults(defineProps<{
    red: RedIpv4
    /**
     * Vista rápida (tablero `Redes1216RouterRed`): las primeras 4 filas del bloque, con el rango que
     * se ve junto al título y «Ver completo» para el bloque entero.
     */
    compacto?: boolean
}>(), {
    compacto: false,
})

const FILAS_COMPACTO = 4
const completo = ref(false)

const TAMANO_BLOQUE = 256
const COLUMNAS = 32

const { puede } = usePermisos()
const redes = useRedesIpv4()

function numero(ip: string): number {
    return ip.split('.').reduce((total, octeto) => total * 256 + Number(octeto), 0)
}

function texto(n: number): string {
    return [24, 16, 8, 0].map(bits => Math.floor(n / 2 ** bits) % 256).join('.')
}

/** Bloques de 256 direcciones que cubren la red. */
const bloques = computed(() => {
    const [ip = '0.0.0.0', largoTexto = '32'] = props.red.cidr.split('/')
    const tamano = 2 ** (32 - Number(largoTexto))
    const inicio = Math.floor(numero(ip) / tamano) * tamano
    return Array.from({ length: Math.max(1, Math.ceil(tamano / TAMANO_BLOQUE)) }, (_, i) => {
        const desde = inicio + i * TAMANO_BLOQUE
        return { desde, etiqueta: `${texto(desde)}/${tamano > TAMANO_BLOQUE ? 24 : largoTexto}`, valor: String(i) }
    })
})
const bloque = ref('0')
const itemsBloque = computed(() => bloques.value.map(b => ({ label: b.etiqueta, value: b.valor })))
const actual = computed(() => bloques.value[Number(bloque.value)] ?? bloques.value[0]!)

const celdas = shallowRef<CeldaMapaIpv4[]>([])
const cargando = ref(true)
const problema = ref<Problem | null>(null)
const elegida = shallowRef<CeldaMapaIpv4 | null>(null)
let peticion = 0

async function cargar() {
    const esta = ++peticion
    cargando.value = true
    problema.value = null
    const bloqueActual = actual.value
    const resultado = await redes.mapa(props.red.id, { desde: texto(bloqueActual.desde), limit: TAMANO_BLOQUE })
    if (esta !== peticion) {
        return
    }
    cargando.value = false
    if (!resultado.ok) {
        celdas.value = []
        problema.value = resultado.problema
        return
    }
    // La página puede pasar del bloque (el primero empieza en .1): lo que sobra es del bloque siguiente.
    celdas.value = resultado.data.data.filter(c => numero(c.ip) < bloqueActual.desde + TAMANO_BLOQUE)
    elegida.value = null
}

watch(() => props.red.id, () => {
    bloque.value = '0'
    completo.value = false
    void cargar()
})
watch(bloque, () => void cargar())
// Editar la red (rango, gateway) cambia lo que es libre o reservada.
watch(() => props.red.version, () => void cargar())
onMounted(cargar)

/** Las celdas que se dibujan: en compacto, solo las primeras filas hasta «Ver completo». */
const recortado = computed(() => props.compacto && !completo.value && huecos.value + celdas.value.length > FILAS_COMPACTO * COLUMNAS)
const visibles = computed(() => (recortado.value ? celdas.value.slice(0, FILAS_COMPACTO * COLUMNAS - huecos.value) : celdas.value))
/** «10.20.4.0 – 10.20.4.127»: lo que se ve del mapa. */
const rangoVisible = computed(() => {
    const desde = actual.value.desde
    const cuantas = recortado.value ? FILAS_COMPACTO * COLUMNAS : Math.min(TAMANO_BLOQUE, huecos.value + celdas.value.length + 1)
    return `${texto(desde)} – ${texto(desde + Math.max(1, cuantas) - 1)}`
})

/** Huecos antes de la primera celda para que cada dirección caiga en su columna (la .0 no es utilizable). */
const huecos = computed(() => (celdas.value[0] ? numero(celdas.value[0].ip) - actual.value.desde : 0))

type Clase = 'asignada' | 'libre' | 'reservada' | 'gateway' | 'suspendida'

function claseDe(c: CeldaMapaIpv4): Clase {
    return c.estado === 'asignada' && c.servicio_estado === 'suspendido' ? 'suspendida' : c.estado
}

const COLORES: Record<Clase, string> = {
    asignada: 'bg-primary hover:bg-primary/70 active:bg-primary/70',
    libre: 'bg-accented hover:bg-accented/60 active:bg-accented/60',
    reservada: 'bg-warning hover:bg-warning/70 active:bg-warning/70',
    gateway: 'bg-secondary hover:bg-secondary/70 active:bg-secondary/70',
    suspendida: 'bg-error hover:bg-error/70 active:bg-error/70',
}

const NOMBRES: Record<Clase, string> = {
    asignada: 'Asignada',
    libre: 'Libre',
    reservada: 'Reservada',
    gateway: 'Gateway',
    suspendida: 'Suspendido',
}

const leyenda = (Object.keys(NOMBRES) as Clase[]).map(clase => ({ clase, etiqueta: NOMBRES[clase] }))

const detalle = computed(() => {
    const c = elegida.value
    if (!c) {
        return null
    }
    const corta = c.ip.split('.').slice(-1)[0]
    if (c.estado === 'asignada') {
        return c.restringida
            ? { corta, titulo: 'Asignada a un servicio de otra empresa', linea: null, abrir: null }
            : {
                    corta,
                    titulo: c.cliente_nombre ?? `Servicio ${c.servicio_id}`,
                    complemento: [c.user_ppp, c.plan_nombre].filter(Boolean).join(' · '),
                    linea: `${c.servicio_estado === 'suspendido' ? 'Suspendido · ' : ''}asignada desde ${formatearFecha(c.desde)}`,
                    abrir: c.servicio_id,
                }
    }
    const explicacion: Record<string, string> = {
        libre: 'Libre: el sistema la puede entregar',
        gateway: 'Gateway de la red: nunca se asigna',
        reservada: 'Reservada: está fuera del rango que se entrega',
    }
    return { corta, titulo: explicacion[c.estado] ?? c.estado, complemento: '', linea: null, abrir: null }
})
</script>

<template>
    <section
        class="flex min-w-0 flex-col gap-3"
        aria-label="Mapa de la red"
        data-prueba="mapa-red"
    >
        <div class="flex items-center gap-2">
            <span class="text-xs font-semibold tracking-wide text-muted uppercase">Mapa<template v-if="compacto && !cargando && celdas.length"> · <span class="font-mono normal-case">{{ rangoVisible }}</span></template></span>
            <UButton
                v-if="compacto && (recortado || completo)"
                :label="completo ? 'Ver menos' : 'Ver completo'"
                variant="link"
                size="xs"
                class="ms-auto px-0"
                data-prueba="mapa-completo"
                @click="completo = !completo"
            />
            <USelect
                v-if="bloques.length > 1"
                v-model="bloque"
                :items="itemsBloque"
                size="sm"
                aria-label="Bloque de direcciones"
                class="w-44 font-mono"
                :class="compacto && (recortado || completo) ? '' : 'ms-auto'"
                data-prueba="mapa-bloque"
            />
        </div>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <template v-else>
            <div
                v-if="cargando"
                class="grid gap-0.5"
                :style="{ gridTemplateColumns: `repeat(${COLUMNAS}, minmax(0, 1fr))` }"
                aria-busy="true"
                data-prueba="mapa-cargando"
            >
                <USkeleton
                    v-for="n in (compacto ? FILAS_COMPACTO * COLUMNAS : TAMANO_BLOQUE)"
                    :key="n"
                    class="aspect-square rounded-xs"
                />
            </div>
            <div
                v-else
                class="grid gap-0.5"
                :style="{ gridTemplateColumns: `repeat(${COLUMNAS}, minmax(0, 1fr))` }"
                data-prueba="mapa-celdas"
            >
                <span
                    v-for="n in huecos"
                    :key="`hueco-${n}`"
                    aria-hidden="true"
                />
                <UButton
                    v-for="celda in visibles"
                    :key="celda.ip"
                    color="neutral"
                    variant="ghost"
                    :aria-label="`${celda.ip}: ${NOMBRES[claseDe(celda)].toLowerCase()}`"
                    :title="`${celda.ip} · ${NOMBRES[claseDe(celda)]}`"
                    :aria-pressed="elegida?.ip === celda.ip"
                    :data-estado="claseDe(celda)"
                    :ui="{ base: 'aspect-square min-w-0 rounded-xs p-0' }"
                    :class="[COLORES[claseDe(celda)], elegida?.ip === celda.ip ? 'ring-2 ring-highlighted ring-offset-1 ring-offset-default' : '']"
                    @click="elegida = celda"
                />
            </div>
            <ul
                class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted"
                aria-label="Leyenda"
            >
                <li
                    v-for="item in leyenda"
                    :key="item.clase"
                    class="flex items-center gap-1.5"
                >
                    <span
                        class="size-2.5 rounded-xs"
                        :class="COLORES[item.clase].split(' ')[0]"
                    />
                    {{ item.etiqueta }}
                </li>
            </ul>
            <div
                v-if="detalle && elegida"
                class="flex items-center gap-3 rounded-xl border border-(--ax-borde) px-3 py-2.5 text-sm"
                data-prueba="mapa-detalle"
            >
                <span
                    class="shrink-0 font-mono font-bold text-highlighted"
                    :title="elegida.ip"
                >.{{ detalle.corta }}</span>
                <div class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate">
                        <span class="font-semibold text-highlighted">{{ detalle.titulo }}</span>
                        <span
                            v-if="detalle.complemento"
                            class="text-muted"
                        > · {{ detalle.complemento }}</span>
                    </span>
                    <span
                        v-if="detalle.linea"
                        class="truncate text-xs text-muted"
                    >{{ detalle.linea }}</span>
                </div>
                <UButton
                    v-if="detalle.abrir && puede('servicios.ver')"
                    :to="`/servicios/${detalle.abrir}`"
                    label="Abrir"
                    variant="link"
                    size="sm"
                    class="shrink-0"
                />
            </div>
        </template>
    </section>
</template>
