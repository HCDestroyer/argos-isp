<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Paso 4 · Revisar y traer (tableros PlanSmartoltImportarConfirmar y PlanSmartoltImportarMovil
 * `p=4`). Lo dice la simulación de la API (`…/traer/simular`), el panel no copia reglas: pestañas
 * «Qué cambia» (Se crea · Se liga · Se omite, en paneles) y «Cómo queda cada OLT» (hoy → al terminar,
 * con las ONU que esperan la etapa 2), «Te falta decidir · opcional» y lo único que se escribe en un
 * equipo. El resumen es la confirmación (nivel 1 de la regla): el botón dice el verbo y el número.
 * Si algo cambió desde la lectura, 409: «No se guardó nada · Leer otra vez».
 */
const props = defineProps<{
    simulacion: SimulacionTraida | null
    problema: Problem | null
    cargando: boolean
    trayendo: boolean
    recomendado: boolean
    leidoEn: string
    routers: RouterNas[]
    puedeTraer: boolean
}>()

const emit = defineEmits<{
    traer: []
    ir: [paso: PasoTraida, pestana?: 'olt' | 'puerto_pon' | 'vlan' | 'zona']
    leer: []
    simular: []
    dejarSinPlan: [smartoltId: string]
    guardar: []
}>()

const pestana = ref<'cambia' | 'olts'>('cambia')
const cambio = computed(() => esCambioDesdeLectura(props.problema))

const pestanas = computed<PestanaItem[]>(() => [
    { value: 'cambia', label: 'Qué cambia', icon: 'i-lucide-list', contador: props.simulacion?.total_cambios ?? null },
    { value: 'olts', label: 'Cómo queda cada OLT', icon: 'i-lucide-server', contador: props.simulacion?.por_olt.length ?? null },
])

const columnas = computed(() => {
    const s = props.simulacion
    if (!s) {
        return []
    }
    return [
        { clave: 'crea', titulo: 'Se crea', icono: 'i-lucide-plus', color: 'info' as const, total: s.se_crea.length, grupos: agruparLineas(s.se_crea) },
        { clave: 'liga', titulo: 'Se liga', icono: 'i-lucide-link', color: 'success' as const, total: s.se_liga.length, grupos: agruparLineas(s.se_liga) },
        { clave: 'omite', titulo: 'Se omite', icono: 'i-lucide-circle-x', color: 'neutral' as const, total: s.se_omite.length, grupos: agruparLineas(s.se_omite) },
    ]
})

const nombreRouter = (id: number) => props.routers.find(r => r.id === id)?.nombre ?? `router ${id}`

const escribe = computed(() => (props.simulacion?.escribe_en_router ?? []).map(v => `VLAN ${v.vlan} en ${nombreRouter(v.router_id)} (${v.interfaz_padre})`))

function decidir(item: SimulacionTraida['falta_decidir'][number]) {
    if (item.requiere_dato === 'precio') {
        emit('ir', 3)
    }
    else {
        emit('ir', 2, tipoLecturaDe(item.tipo) === 'vlan' ? 'vlan' : tipoLecturaDe(item.tipo) as 'olt' | 'puerto_pon' | 'zona')
    }
}

function etiquetaDecidir(item: SimulacionTraida['falta_decidir'][number]): string {
    return item.requiere_dato === 'precio' ? 'Crear plan…' : item.requiere_dato === 'router' ? 'Elegir router…' : 'Elegir…'
}

function tituloDecidir(item: SimulacionTraida['falta_decidir'][number]): string {
    if (item.requiere_dato === 'precio') {
        return `Velocidad ${item.nombre} sin plan`
    }
    return item.requiere_dato === 'router' ? `${item.nombre} nueva` : item.nombre
}

function textoDecidir(item: SimulacionTraida['falta_decidir'][number]): string {
    if (item.requiere_dato === 'precio') {
        return 'Si no decides, queda sin plan (no se crea nada).'
    }
    if (item.requiere_dato === 'router') {
        return 'Para crearla se escribe en el MikroTik; eliges router e interfaz.'
    }
    return item.motivo
}

function lineaHoy(o: SimulacionTraida['por_olt'][number]): string[] {
    if (!o.hoy.olt) {
        return ['No existe']
    }
    return [`${o.hoy.olt.nombre} · sin cuenta de SmartOLT`, `${o.hoy.puertos} ${o.hoy.puertos === 1 ? 'puerto' : 'puertos'}`, o.hoy.vlans ? `${o.hoy.vlans} VLAN` : 'Sin VLAN registrada']
}

function etiquetaOlt(o: SimulacionTraida['por_olt'][number]): { etiqueta: string, icono: string, color: 'info' | 'warning' | 'success' | 'neutral' } {
    if (!o.hoy.olt && o.al_terminar.olt) {
        return { etiqueta: 'Nueva', icono: 'i-lucide-plus', color: 'info' }
    }
    if (o.hoy.olt && o.al_terminar.puertos_nuevos === 0 && o.al_terminar.vlans_nuevas === 0) {
        return { etiqueta: 'Ya en Argos', icono: 'i-lucide-check', color: 'success' }
    }
    if (o.hoy.olt) {
        return { etiqueta: 'Se liga', icono: 'i-lucide-link', color: 'warning' }
    }
    return { etiqueta: 'Se omite', icono: 'i-lucide-circle-x', color: 'neutral' }
}
</script>

<template>
    <SmartoltTraerTarjeta
        titulo="4 · Revisar y traer"
        subtitulo="Esto es todo lo que va a pasar. El botón de abajo es la confirmación."
    >
        <!-- 409: algo cambió desde la lectura. -->
        <div
            v-if="cambio"
            class="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center"
            role="alert"
            data-prueba="traer-cambio-409"
        >
            <span class="pastilla-icono size-16 rounded-2xl bg-(--ax-warning-fondo) text-warning">
                <UIcon
                    name="i-lucide-refresh-cw"
                    class="size-7"
                />
            </span>
            <p class="text-lg font-bold text-highlighted">
                Algo cambió desde la lectura
            </p>
            <p class="max-w-md text-sm text-muted">
                {{ props.problema?.detail ?? 'Otra persona trajo algo, o SmartOLT cambió.' }} <b>No se guardó nada.</b> Lee otra vez: tus elecciones se conservan donde sigan valiendo.
            </p>
            <UButton
                label="Leer otra vez"
                icon="i-lucide-refresh-cw"
                class="glow-brand"
                data-prueba="traer-leer-409"
                @click="emit('leer')"
            />
        </div>

        <ProblemaAlerta
            v-else-if="props.problema"
            :problema="props.problema"
            :reintentar="() => emit('simular')"
            :reintentando="props.cargando"
            con-errores
        />

        <template v-else>
            <UAlert
                v-if="props.recomendado"
                color="info"
                variant="subtle"
                icon="i-lucide-zap"
                data-prueba="traer-usaste-recomendado"
            >
                <template #description>
                    <b>Usaste lo recomendado.</b> Revisa y cambia aquí lo que quieras; o vuelve a
                    <UButton
                        label="Red"
                        variant="link"
                        class="p-0 align-baseline"
                        @click="emit('ir', 2)"
                    />
                    o
                    <UButton
                        label="Planes"
                        variant="link"
                        class="p-0 align-baseline"
                        @click="emit('ir', 3)"
                    />
                    para verlo uno por uno.
                </template>
            </UAlert>

            <USkeleton
                v-if="!props.simulacion"
                class="h-64 w-full"
            />
            <template v-else>
                <Pestanas
                    v-model="pestana"
                    :items="pestanas"
                    etiqueta="Resumen"
                />

                <div
                    v-if="pestana === 'cambia'"
                    class="grid gap-3 lg:grid-cols-3"
                    data-prueba="traer-que-cambia"
                >
                    <div
                        v-for="c in columnas"
                        :key="c.clave"
                        class="flex flex-col gap-2 rounded-xl bg-(--ax-panel) p-3"
                        :data-columna="c.clave"
                    >
                        <div class="flex items-center justify-between">
                            <UBadge
                                :label="c.titulo"
                                :icon="c.icono"
                                :color="c.color"
                                variant="subtle"
                            />
                            <span class="text-xl font-bold text-highlighted tabular-nums">{{ c.total }}</span>
                        </div>
                        <p
                            v-if="!c.grupos.length"
                            class="text-sm text-muted"
                        >
                            Nada
                        </p>
                        <ul class="flex flex-col divide-y divide-(--ax-borde)">
                            <li
                                v-for="g in c.grupos"
                                :key="g.clave"
                                class="flex gap-2 py-2"
                            >
                                <UIcon
                                    :name="ICONO_TIPO[g.tipo]"
                                    class="mt-0.5 size-4 shrink-0 text-muted"
                                />
                                <span class="flex min-w-0 flex-col">
                                    <span class="font-semibold text-highlighted">{{ g.titulo }}</span>
                                    <span class="text-xs text-muted">{{ g.detalle }}</span>
                                </span>
                            </li>
                        </ul>
                    </div>
                </div>

                <div
                    v-else
                    class="flex flex-col gap-4"
                    data-prueba="traer-por-olt"
                >
                    <div
                        v-for="o in props.simulacion.por_olt"
                        :key="o.smartolt_olt_id"
                        class="flex flex-col gap-2"
                    >
                        <div class="flex flex-wrap items-center gap-2">
                            <UIcon
                                name="i-lucide-server"
                                class="size-4 text-muted"
                            />
                            <span class="font-bold text-highlighted">{{ o.al_terminar.olt?.nombre ?? o.nombre }}</span>
                            <UBadge
                                :label="etiquetaOlt(o).etiqueta"
                                :icon="etiquetaOlt(o).icono"
                                :color="etiquetaOlt(o).color"
                                variant="subtle"
                                size="sm"
                            />
                            <span class="ms-auto text-xs text-muted">{{ formatearEntero(o.onus_esperan) }} ONU esperan la etapa 2</span>
                        </div>
                        <div class="grid items-center gap-2 lg:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)]">
                            <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3 text-sm">
                                <span class="text-xs font-semibold tracking-wide text-muted uppercase">Hoy en Argos</span>
                                <ul class="list-disc ps-5">
                                    <li
                                        v-for="l in lineaHoy(o)"
                                        :key="l"
                                    >
                                        {{ l }}
                                    </li>
                                </ul>
                            </div>
                            <UIcon
                                name="i-lucide-arrow-right"
                                class="size-4 justify-self-center text-muted max-lg:rotate-90"
                            />
                            <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3 text-sm">
                                <span class="text-xs font-semibold tracking-wide text-muted uppercase">Al terminar</span>
                                <ul class="list-disc ps-5">
                                    <li v-if="o.al_terminar.olt">
                                        Ligada a <b>{{ o.nombre }}</b>
                                    </li>
                                    <li v-else>
                                        Sigue sin OLT en Argos
                                    </li>
                                    <li :class="o.al_terminar.puertos_nuevos ? 'font-semibold text-info' : ''">
                                        {{ o.al_terminar.puertos }} {{ o.al_terminar.puertos === 1 ? 'puerto' : 'puertos' }}<template v-if="o.al_terminar.puertos_nuevos">
                                            (+{{ o.al_terminar.puertos_nuevos }})
                                        </template>
                                    </li>
                                    <li :class="o.al_terminar.vlans_nuevas ? 'font-semibold text-info' : ''">
                                        {{ o.al_terminar.vlans ? `${o.al_terminar.vlans} VLAN` : 'Sin VLAN' }}<template v-if="o.al_terminar.vlans_nuevas">
                                            (+{{ o.al_terminar.vlans_nuevas }})
                                        </template>
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </div>
                </div>

                <UAlert
                    v-if="props.simulacion.fallaria.length"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    :title="`${props.simulacion.fallaria.length} ${props.simulacion.fallaria.length === 1 ? 'cosa fallaría' : 'cosas fallarían'} hoy`"
                    data-prueba="traer-fallaria"
                >
                    <template #description>
                        <ul class="list-disc ps-5">
                            <li
                                v-for="f in props.simulacion.fallaria"
                                :key="`${f.tipo}:${f.smartolt_id}`"
                            >
                                <b>{{ f.nombre }}:</b> {{ f.problema?.detail ?? f.problema?.title ?? f.causa ?? f.motivo }}
                            </li>
                        </ul>
                        Lo demás sí se trae. Cámbialo o déjalo: un fallo no deshace lo demás.
                    </template>
                </UAlert>

                <div
                    v-if="props.simulacion.falta_decidir.length"
                    class="flex flex-col"
                    data-prueba="traer-falta-decidir"
                >
                    <span class="pb-1 text-xs font-semibold tracking-wide text-muted uppercase">Te falta decidir · opcional</span>
                    <div
                        v-for="item in props.simulacion.falta_decidir"
                        :key="`${item.tipo}:${item.smartolt_id}`"
                        class="flex flex-wrap items-center gap-3 border-b border-(--ax-borde) py-3 last:border-b-0"
                    >
                        <span class="pastilla-icono size-9 rounded-xl bg-(--ax-warning-fondo) text-warning">
                            <UIcon
                                :name="ICONO_TIPO[tipoLecturaDe(item.tipo)]"
                                class="size-4"
                            />
                        </span>
                        <span class="flex min-w-0 flex-1 flex-col">
                            <span class="font-semibold text-highlighted">{{ tituloDecidir(item) }}</span>
                            <span class="text-xs text-muted">{{ textoDecidir(item) }}</span>
                        </span>
                        <UButton
                            v-if="item.requiere_dato === 'precio'"
                            label="Dejar sin plan"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            @click="emit('dejarSinPlan', item.smartolt_id)"
                        />
                        <UButton
                            :label="etiquetaDecidir(item)"
                            :icon="item.requiere_dato === 'precio' ? 'i-lucide-plus' : 'i-lucide-router'"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            :data-prueba="`traer-decidir-${item.requiere_dato}`"
                            @click="decidir(item)"
                        />
                    </div>
                </div>

                <UAlert
                    v-if="escribe.length"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-router"
                    data-prueba="traer-escribe-router"
                >
                    <template #description>
                        <b>Lo único que se escribe en un equipo:</b> {{ escribe.join(' · ') }}, en el MikroTik y sin cortar sesiones. Nada se borra: ni en SmartOLT (no se escribe nada allí) ni en Argos.
                    </template>
                </UAlert>
                <UAlert
                    v-else
                    color="success"
                    variant="subtle"
                    icon="i-lucide-shield-check"
                    data-prueba="traer-nada-se-borra"
                >
                    <template #description>
                        <b>Nada se borra.</b> No se escribe en ningún router ni en SmartOLT.
                    </template>
                </UAlert>
            </template>
        </template>

        <template #pie>
            <template v-if="cambio">
                <UButton
                    label="Atrás"
                    icon="i-lucide-chevron-left"
                    color="neutral"
                    variant="outline"
                    size="lg"
                    @click="emit('ir', 3)"
                />
            </template>
            <template v-else>
                <p class="min-w-0 flex-1 text-sm text-muted max-lg:hidden">
                    Lectura {{ cuandoFue(props.leidoEn) }} · si SmartOLT cambió, te avisamos antes de guardar
                </p>
                <UButton
                    label="Guardar y salir"
                    icon="i-lucide-save"
                    color="neutral"
                    variant="ghost"
                    size="lg"
                    class="max-lg:order-2 max-lg:basis-full max-lg:justify-center lg:hidden"
                    @click="emit('guardar')"
                />
                <UButton
                    v-if="props.puedeTraer"
                    :label="props.simulacion?.boton ?? 'Traer'"
                    icon="i-lucide-download"
                    size="lg"
                    class="glow-brand max-lg:order-1 max-lg:basis-full max-lg:justify-center"
                    :disabled="!props.simulacion || props.cargando || props.simulacion.total_cambios === 0"
                    :loading="props.trayendo"
                    data-prueba="traer-confirmar"
                    @click="emit('traer')"
                />
            </template>
        </template>
    </SmartoltTraerTarjeta>
</template>
