<script setup lang="ts">
/**
 * Un solo aviso de IPv6 agrupado por lo que falta (pregunta 1 del PM, 17 dic; tablero
 * `Redes1216RouterRed`), en lugar de un aviso por plan: «Faltan 2 pools IPv6 para 15 planes: enlace
 * /64 y delegación /56», con la acción para crearlos (sin bloque, «Agregar bloque IPv6»; con bloque,
 * «Agregar pool /64» y «Agregar pool /56») y los planes desplegables, agrupados por lo que piden. El
 * «?» explica IPv6 en corto, con «Leer más en el manual».
 */
const props = withDefaults(defineProps<{
    aviso: AvisoIpv6
    tieneBloque: boolean
    /** Guardando «No usar IPv6 en este router». */
    apagando?: boolean
}>(), {
    apagando: false,
})

const emit = defineEmits<{
    agregarBloque: []
    agregarPool: [tipo: 'enlace' | 'delegacion', tamano: 64 | 56 | 48]
    /** «No usar IPv6 en este router» (pregunta 2 del PM): apaga el aviso para él. */
    noUsarIpv6: []
}>()

const { puede } = usePermisos()
const config = useRuntimeConfig()

const abierto = ref(false)
const ayudaAbierta = ref(false)
const manual = computed(() => urlAyuda(String(config.public.docsUrl), '/routers/[id]'))

/** Con bloque: un botón por cada pool que falta en el grupo principal. */
const poolsQueFaltan = computed(() => {
    const grupo = props.aviso.principal
    if (grupo.llenos) {
        return []
    }
    const lista: { tipo: 'enlace' | 'delegacion', tamano: 64 | 56 | 48 }[] = []
    if (grupo.enlace) {
        lista.push({ tipo: 'enlace', tamano: 64 })
    }
    if (grupo.delegacion === 64 || grupo.delegacion === 56 || grupo.delegacion === 48) {
        lista.push({ tipo: 'delegacion', tamano: grupo.delegacion })
    }
    return lista
})

const explicacion = computed(() => {
    if (props.aviso.principal.llenos) {
        return 'Mientras sigan llenos, los servicios nuevos de esos planes solo reciben IPv4. Agranda el pool o agrega otro.'
    }
    return props.tieneBloque
        ? 'Mientras falten, esos planes solo reciben IPv4. Agrégalos en el bloque del router.'
        : 'Mientras falten, esos planes solo reciben IPv4. Un bloque IPv6 los crea los dos.'
})

/** Lo que explica un grupo que no es el principal (por ejemplo, planes que piden /48). */
function notaGrupo(grupo: GrupoAvisoIpv6): string | null {
    const principal = props.aviso.principal
    if (grupo.clave === principal.clave || grupo.llenos || grupo.delegacion === null || principal.delegacion === null || grupo.delegacion === principal.delegacion) {
        return null
    }
    return `El bloque sugerido entrega /${principal.delegacion}; ${grupo.planes.length === 1 ? 'este pide' : `estos ${grupo.planes.length === 2 ? 'dos' : grupo.planes.length} piden`} /${grupo.delegacion}. Se agrega un pool /${grupo.delegacion} aparte.`
}
</script>

<template>
    <div
        class="flex flex-col gap-3 rounded-2xl border border-warning/40 border-s-4 border-s-warning bg-warning/10 px-3.5 py-3"
        role="status"
        data-prueba="aviso-ipv6"
    >
        <div class="flex flex-wrap items-center gap-3">
            <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-warning/20 text-warning">
                <UIcon
                    name="i-lucide-triangle-alert"
                    class="size-4"
                />
            </span>
            <p class="min-w-0 flex-1 basis-64 text-sm text-default">
                <b class="text-highlighted">{{ tituloAvisoIpv6(aviso) }}</b>
                <span class="hidden sm:inline">{{ ` ${explicacion}` }}</span>
            </p>
            <div class="flex flex-wrap items-center gap-2">
                <template v-if="puede('ipv6.crear')">
                    <UButton
                        v-if="!tieneBloque"
                        label="Agregar bloque IPv6"
                        icon="i-lucide-plus"
                        size="sm"
                        class="rounded-full"
                        data-prueba="aviso-agregar-bloque"
                        @click="emit('agregarBloque')"
                    />
                    <template v-else>
                        <UButton
                            v-for="pool in poolsQueFaltan"
                            :key="`${pool.tipo}-${pool.tamano}`"
                            :label="`Agregar pool /${pool.tamano}`"
                            icon="i-lucide-plus"
                            size="sm"
                            class="rounded-full"
                            :data-prueba="`aviso-agregar-pool-${pool.tipo}`"
                            @click="emit('agregarPool', pool.tipo, pool.tamano)"
                        />
                    </template>
                </template>
                <UButton
                    :label="abierto ? 'Ocultar los planes' : `Ver ${aviso.planes === 1 ? 'el plan' : `los ${aviso.planes} planes`}`"
                    :icon="abierto ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :aria-expanded="abierto"
                    data-prueba="aviso-ver-planes"
                    @click="abierto = !abierto"
                />
                <UPopover v-model:open="ayudaAbierta">
                    <UButton
                        icon="i-lucide-circle-help"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        aria-label="Cómo funciona IPv6"
                        title="Cómo funciona IPv6 en este router"
                    />
                    <template #content>
                        <p class="max-w-80 p-3 text-xs text-default">
                            <b>Cómo funciona, en corto.</b> Tu proveedor te da un bloque (por ejemplo un /40). Argos lo parte en dos pools:
                            <b>enlace /64</b> (la dirección del router del cliente, Framed-IPv6-Prefix) y <b>delegación /56</b> (las redes de su casa,
                            Delegated-IPv6-Prefix).
                            <ULink
                                :to="manual"
                                target="_blank"
                                class="font-semibold text-primary"
                            >Leer más en el manual</ULink>
                        </p>
                    </template>
                </UPopover>
            </div>
        </div>
        <div
            v-if="abierto"
            class="grid gap-2.5 border-t border-warning/30 pt-3 md:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]"
            data-prueba="aviso-ipv6-planes"
        >
            <div
                v-for="grupo in aviso.grupos"
                :key="grupo.clave"
                class="flex flex-col gap-2 rounded-xl border border-warning/30 bg-default px-3 py-2.5"
            >
                <b class="text-xs text-highlighted">{{ tituloGrupoIpv6(grupo) }}</b>
                <span class="flex flex-wrap gap-1.5">
                    <UBadge
                        v-for="plan in grupo.planes"
                        :key="plan"
                        :label="plan"
                        color="neutral"
                        variant="soft"
                        size="sm"
                    />
                </span>
                <span
                    v-if="notaGrupo(grupo)"
                    class="text-xs text-muted"
                >{{ notaGrupo(grupo) }}</span>
            </div>
            <div
                v-if="puede('routers.editar')"
                class="flex flex-wrap items-center gap-2 text-xs md:col-span-full"
            >
                <span class="flex-1 text-muted">¿Este router no va a dar IPv6? Puedes apagar el aviso para él.</span>
                <UButton
                    label="No usar IPv6 en este router"
                    variant="link"
                    size="sm"
                    class="px-0"
                    :loading="apagando"
                    data-prueba="aviso-no-usar-ipv6"
                    @click="emit('noUsarIpv6')"
                />
            </div>
        </div>
    </div>
</template>
