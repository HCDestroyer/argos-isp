<script setup lang="ts">
import type { NivelSenal, LimitesEvaluados } from '~/utils/equipoTarjeta'

/**
 * Sección «Señal» de la tarjeta Equipo (tablero `Pend1203EquipoGestion`, aprobada por el PM el 4 dic
 * 2026): cada nivel con su valor y el estado que calculó el servidor con los límites de la empresa
 * (§10.14). El «?» explica qué se lee y con qué límites («Límites: Estándar B+ (de fábrica) · Cambiar»,
 * el enlace solo para quien puede cambiarlos). Sirve para la ONU (fibra) y para la antena del cliente.
 */
const props = defineProps<{
    tecnologia: 'fibra' | 'inalambrico'
    niveles: NivelSenal[]
    /** «Guardada por SmartOLT · hace 12 min», «Sin lectura». */
    leido: string | null
    aviso: { titulo: string, texto: string | null, icono: string, color: 'warning' | 'neutral' } | null
    limites: Pick<LimitesEvaluados, 'perfil' | 'origen'> | null
    ayuda: string
    /** Sin niveles: por qué no hay señal. */
    vacio?: string
}>()

const { puede } = usePermisos()
const enlaceLimites = computed(() => `/configuracion/integraciones/smartolt/limites-senal?tecnologia=${props.tecnologia}`)
</script>

<template>
    <section
        class="flex flex-col gap-1 border-b border-(--ax-borde) p-4"
        data-prueba="equipo-senal"
        :data-tecnologia="tecnologia"
    >
        <div class="mb-1 flex items-center gap-2">
            <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                Señal
            </h3>
            <span
                v-if="leido"
                class="text-xs text-muted"
                data-prueba="equipo-senal-leido"
            >{{ leido }}</span>
            <UPopover :content="{ align: 'end' }">
                <UButton
                    icon="i-lucide-circle-help"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    class="rounded-full"
                    aria-label="Ayuda: señal"
                    data-prueba="equipo-senal-ayuda"
                />
                <template #content>
                    <div class="flex max-w-72 flex-col gap-2 p-3 text-xs">
                        <p>{{ ayuda }}</p>
                        <p
                            v-if="limites"
                            class="flex flex-wrap items-center gap-1 border-t border-(--ax-borde) pt-2"
                            data-prueba="equipo-senal-limites"
                        >
                            <span class="text-muted">Límites:</span>
                            <b class="flex-1 text-highlighted">{{ textoLimites(limites) }}</b>
                            <UButton
                                v-if="puede('limites_senal.cambiar') && puede('servicios.ver_equipo')"
                                label="Cambiar"
                                variant="link"
                                size="xs"
                                class="p-0"
                                :to="enlaceLimites"
                                data-prueba="equipo-senal-cambiar-limites"
                            />
                        </p>
                    </div>
                </template>
            </UPopover>
        </div>
        <UAlert
            v-if="aviso"
            :color="aviso.color"
            variant="subtle"
            :icon="aviso.icono"
            :title="aviso.titulo"
            :description="aviso.texto ?? undefined"
            class="mb-1"
            data-prueba="equipo-senal-aviso"
        />
        <template v-if="niveles.length">
            <DatoPar
                v-for="n in niveles"
                :key="n.clave"
                :etiqueta="n.detalle ? `${n.etiqueta} · ${n.detalle}` : n.etiqueta"
                :data-nivel="n.clave"
            >
                <span class="inline-flex items-center gap-2">
                    <b class="font-mono text-[0.8rem]">{{ n.valor }}</b>
                    <UBadge
                        :label="n.estado.label"
                        :icon="n.estado.icon"
                        :color="n.estado.color"
                        variant="soft"
                        size="sm"
                    />
                </span>
            </DatoPar>
        </template>
        <p
            v-else-if="vacio"
            class="text-sm text-muted"
        >
            {{ vacio }}
        </p>
        <slot />
    </section>
</template>
