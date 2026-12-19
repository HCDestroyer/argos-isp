<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

/**
 * Sección IPv6 de «Red e IPs» (tablero `Redes1216RouterRed`, sección IPv6): sin bloque, el vacío con
 * la explicación corta y «Leer más en el manual»; con bloque, su barra partida en enlace y
 * delegación, cuántos clientes caben y cada pool con lo que entrega y su uso. Editar, agregar pool
 * y mover con los permisos de cada acción (`ipv6.editar`, `ipv6.crear`, `ipv6.migrar`).
 */
type BloqueConPools = DireccionamientoRouter['bloques_ipv6'][number]

defineProps<{
    bloques: BloqueConPools[]
    /** Planes que piden IPv6 y cuántos quedan pendientes (para «Listo para 17 planes»). */
    planesIpv6: number
    planesPendientes: number
}>()

const emit = defineEmits<{
    agregarBloque: []
    editarBloque: [bloque: BloqueConPools]
    moverBloque: [bloque: BloqueConPools]
    agregarPool: [bloque: BloqueConPools]
    editarPool: [bloque: BloqueConPools, pool: Ipv6Pool]
}>()

const { puede } = usePermisos()
const config = useRuntimeConfig()
const manual = computed(() => urlAyuda(String(config.public.docsUrl), '/routers/[id]'))

const TIPOS_POOL: Record<Ipv6Pool['tipo'], { etiqueta: string, icono: string, color: 'info' | 'primary', barra: string }> = {
    enlace: { etiqueta: 'Enlace', icono: 'i-lucide-link', color: 'info', barra: 'bg-info' },
    delegacion: { etiqueta: 'Delegación', icono: 'i-lucide-network', color: 'primary', barra: 'bg-primary' },
}

/** Pools dibujados a escala dentro del bloque (al menos un 2 % para que se vean). */
function tramos(b: BloqueConPools) {
    const propio = prefijoV6(b.prefijo)
    if (!propio) {
        return []
    }
    return b.pools.map((p) => {
        const prefijo = prefijoV6(p.prefijo)
        const fraccion = prefijo ? fraccionDelBloque(propio, prefijo) : 0
        return { id: p.id, tipo: p.tipo, ancho: `${Math.max(2, fraccion * 100)}%`, etiqueta: `${TIPOS_POOL[p.tipo].etiqueta} ${p.prefijo}` }
    })
}

function clientesDeBloque(b: BloqueConPools): number {
    const enlace = b.pools.filter(p => p.tipo === 'enlace').reduce((s, p) => s + p.ocupacion.libres + p.ocupacion.asignadas, 0)
    const delegacion = b.pools.filter(p => p.tipo === 'delegacion').reduce((s, p) => s + p.ocupacion.libres + p.ocupacion.asignadas, 0)
    return Math.min(enlace, delegacion)
}

function lineaBloque(b: BloqueConPools): string {
    const partes = [
        b.proveedor ? `De ${b.proveedor}` : (b.nombre ?? null),
        `${b.espacio.porcentaje_en_pools.toLocaleString('es-GT')} % repartido en pools`,
        clientesDeBloque(b) > 0 ? `caben ${formatearEntero(clientesDeBloque(b))} clientes` : 'falta un pool de enlace o de delegación',
    ]
    return partes.filter(Boolean).join(' · ')
}

function accionesBloque(b: BloqueConPools): AccionFila[] {
    const lista: AccionFila[] = []
    if (puede('ipv6.crear')) {
        lista.push({ etiqueta: 'Agregar pool', icono: 'i-lucide-plus', descripcion: 'Enlace o delegación dentro del bloque', alElegir: () => emit('agregarPool', b) })
    }
    if (puede('ipv6.migrar')) {
        lista.push({ etiqueta: 'Mover a otro router', icono: 'i-lucide-arrow-right-left', descripcion: 'Con simulación antes de mover nada', alElegir: () => emit('moverBloque', b) })
    }
    return lista
}

function accionesPool(b: BloqueConPools, p: Ipv6Pool): AccionFila[] {
    return puede('ipv6.editar') ? [{ etiqueta: 'Editar el pool', icono: ICONOS.editar, descripcion: 'Prefijo, tamaño que entrega y nombre en el router', alElegir: () => emit('editarPool', b, p) }] : []
}

const columnas: TableColumn<Ipv6Pool>[] = [
    { accessorKey: 'prefijo', header: 'Pool' },
    { id: 'entrega', header: 'Entrega', meta: { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell' } } },
    { id: 'uso', header: 'Uso', meta: { class: { td: 'min-w-36' } } },
    { id: 'acciones', header: '', meta: { class: { th: 'w-12', td: 'text-end' } } },
]
</script>

<template>
    <div
        class="flex flex-col gap-4"
        data-prueba="seccion-ipv6"
    >
        <div
            v-if="!bloques.length"
            class="flex flex-col items-center gap-4 px-4 py-6"
        >
            <UEmpty
                icon="i-lucide-globe"
                title="Este router no entrega IPv6 todavía"
                description="Agrega el bloque que te dio tu proveedor y Argos crea los dos pools que piden tus planes. Mientras tanto, los servicios solo reciben IPv4."
                variant="naked"
                data-prueba="ipv6-vacio"
            >
                <template
                    v-if="puede('ipv6.crear')"
                    #actions
                >
                    <UButton
                        label="Agregar bloque IPv6"
                        icon="i-lucide-plus"
                        class="rounded-full"
                        data-prueba="agregar-bloque"
                        @click="emit('agregarBloque')"
                    />
                </template>
            </UEmpty>
            <p class="max-w-xl rounded-xl border border-dashed border-(--ax-borde) px-3.5 py-2.5 text-xs text-default">
                <b>Cómo funciona, en corto.</b> Tu proveedor te da un bloque (por ejemplo un /40). Argos lo parte en dos pools:
                <b>enlace /64</b> (la dirección del router del cliente, Framed-IPv6-Prefix) y <b>delegación /56</b> (las redes de su casa,
                Delegated-IPv6-Prefix). Con un /40 caben 32,768 clientes.
                <ULink
                    :to="manual"
                    target="_blank"
                    class="font-semibold text-primary"
                >Leer más en el manual</ULink>
            </p>
        </div>

        <section
            v-for="b in bloques"
            :key="b.id"
            class="flex flex-col gap-3"
            :data-bloque="b.id"
            :aria-label="`Bloque ${b.prefijo}`"
        >
            <div class="flex flex-wrap items-center gap-2 px-4">
                <div class="flex min-w-0 flex-1 flex-col">
                    <span class="font-mono text-base font-semibold text-highlighted">{{ b.prefijo }}</span>
                    <span
                        class="text-xs text-muted"
                        :data-prueba="`clientes-bloque-${b.id}`"
                    >{{ lineaBloque(b) }}</span>
                </div>
                <UBadge
                    v-if="planesIpv6 && !planesPendientes"
                    :label="`Listo para ${planesIpv6} ${planesIpv6 === 1 ? 'plan' : 'planes'}`"
                    icon="i-lucide-check"
                    color="success"
                    variant="subtle"
                    size="sm"
                    class="rounded-full"
                />
                <UButton
                    v-if="puede('ipv6.editar')"
                    :icon="ICONOS.editar"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :aria-label="`Editar el bloque ${b.prefijo}`"
                    :title="`Editar el bloque ${b.prefijo}`"
                    :data-prueba="`editar-bloque-${b.id}`"
                    @click="emit('editarBloque', b)"
                />
                <ContaMenuFila
                    :acciones="accionesBloque(b)"
                    :nombre="b.prefijo"
                />
            </div>
            <div class="flex flex-col gap-1.5 px-4">
                <div
                    class="flex h-3 w-full overflow-hidden rounded-full bg-elevated"
                    role="img"
                    :aria-label="b.pools.length ? `Bloque ${b.prefijo}: ${tramos(b).map(t => t.etiqueta).join(', ')}; el resto, libre` : `Bloque ${b.prefijo} sin pools`"
                    :data-prueba="`barra-bloque-${b.id}`"
                >
                    <span
                        v-for="t in tramos(b)"
                        :key="t.id"
                        class="h-full border-e border-default last:border-e-0"
                        :class="TIPOS_POOL[t.tipo].barra"
                        :style="{ width: t.ancho }"
                    />
                </div>
                <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-info" />Enlace /64</span>
                    <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-primary" />Delegación</span>
                    <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-elevated ring-1 ring-default" />Libre</span>
                </p>
            </div>
            <UTable
                v-if="b.pools.length"
                :data="b.pools"
                :columns="columnas"
                :ui="{ thead: 'bg-(--ax-cabecera-tabla)', th: 'text-xs', td: 'py-2.5' }"
                :data-prueba="`pools-bloque-${b.id}`"
            >
                <template #prefijo-cell="{ row }">
                    <div
                        class="flex min-w-0 flex-col"
                        :data-pool="row.original.id"
                    >
                        <span class="font-mono text-sm font-semibold text-highlighted">{{ row.original.prefijo }}</span>
                        <span class="text-xs text-muted">{{ row.original.nombre_en_router ? `«${row.original.nombre_en_router}» en el router` : TIPOS_POOL[row.original.tipo].etiqueta }}</span>
                    </div>
                </template>
                <template #entrega-cell="{ row }">
                    <div
                        class="flex flex-col gap-1"
                        :data-prueba="`entrega-pool-${row.original.id}`"
                    >
                        <UBadge
                            :label="TIPOS_POOL[row.original.tipo].etiqueta"
                            :icon="TIPOS_POOL[row.original.tipo].icono"
                            :color="TIPOS_POOL[row.original.tipo].color"
                            variant="subtle"
                            size="sm"
                            class="self-start rounded-full"
                        />
                        <span class="text-xs text-muted">un /{{ row.original.tamano_entrega }} por cliente{{ row.original.tipo === 'delegacion' ? ` · ${formatearEntero(row.original.entrega.redes_lan_por_cliente)} redes en su casa` : '' }}</span>
                    </div>
                </template>
                <template #uso-cell="{ row }">
                    <RedUso
                        :ocupacion="row.original.ocupacion"
                        :data-prueba="`ocupacion-pool-${row.original.id}`"
                    />
                </template>
                <template #acciones-cell="{ row }">
                    <ContaMenuFila
                        :acciones="accionesPool(b, row.original)"
                        :nombre="row.original.prefijo"
                    />
                </template>
            </UTable>
            <p
                v-else
                class="px-4 text-xs text-muted"
            >
                Sin pools: agrega uno de enlace y uno de delegación.
            </p>
        </section>
    </div>
</template>
