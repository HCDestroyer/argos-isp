<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Ajustes › Empresa y fiscal › Empresas (tablero PlanEmpresaConfig, aprobado por el PM el 30 nov
 * 2026): la empresa en un solo lugar. Arriba, su avance («Lista para facturar · 7 de 8» y
 * «Completar lo que falta»); a la izquierda, sus 8 secciones con su estado (✓, falta u opcional);
 * a la derecha, el resumen con lo que falta y una tarjeta por sección. Todo sale de
 * `GET /empresas/:id/configuracion`; cada sección abre su pantalla de siempre con la empresa ya
 * elegida. La empresa se elige con `?empresa=` (de fábrica, la activa).
 */
definePageMeta({ permiso: 'empresas.ver' })

useHead({ title: 'Empresas · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()
const { empresaId: activaId, elegir } = useEmpresaActiva()

const empresas = shallowRef<EmpresaGrupo[]>([])
const problemaEmpresas = ref<Problem | null>(null)
const configuracion = shallowRef<ConfiguracionEmpresa | null>(null)
const cargando = ref(true)
const problema = ref<Problem | null>(null)

const elegida = computed<number | null>(() => {
    const deRuta = Number(route.query.empresa)
    if (Number.isInteger(deRuta) && deRuta > 0) {
        return deRuta
    }
    return activaId.value ?? empresas.value.find(e => e.principal)?.id ?? empresas.value[0]?.id ?? null
})
const empresa = computed(() => empresas.value.find(e => e.id === elegida.value) ?? null)

async function cargarEmpresas() {
    const resultado = await useEmpresas().listar(true)
    empresas.value = resultado.ok ? resultado.data : []
    problemaEmpresas.value = resultado.ok ? null : resultado.problema
    if (resultado.ok) {
        useEmpresasDemo().registrar(resultado.data)
    }
}

async function cargar() {
    const id = elegida.value
    if (!id) {
        cargando.value = false
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await useEmpresas().configuracion(id)
    cargando.value = false
    configuracion.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
}

onMounted(async () => {
    await cargarEmpresas()
    await cargar()
})
watch(elegida, (nuevo, anterior) => {
    if (nuevo !== anterior) {
        void cargar()
    }
})

const itemsEmpresas = computed(() => empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id, demo: e.es_demo })))
function cambiarEmpresa(id: number) {
    void router.replace({ query: { ...route.query, empresa: String(id) } })
}

const avance = computed(() => (configuracion.value ? Math.round((configuracion.value.completas / Math.max(configuracion.value.total, 1)) * 100) : 0))
const faltantes = computed(() => configuracion.value?.secciones.filter(s => s.estado === 'falta') ?? [])
const bloquean = computed(() => faltantes.value.filter(s => s.bloquea))

/** Abre la sección con la empresa ya elegida (las pantallas por empresa leen la empresa activa). */
function abrir(seccion: SeccionEmpresa) {
    const destino = SECCIONES_EMPRESA[seccion.seccion]
    if (!puede(destino.permiso)) {
        return
    }
    if (elegida.value !== null && elegida.value !== activaId.value) {
        elegir(elegida.value)
    }
    void navigateTo(destino.conEmpresa && elegida.value !== null ? `${destino.ruta}${destino.ruta.includes('?') ? '&' : '?'}empresa=${elegida.value}` : destino.ruta)
}

function completar() {
    const primera = bloquean.value[0] ?? faltantes.value[0]
    if (primera) {
        abrir(primera)
    }
}

function textoFaltan(seccion: SeccionEmpresa): string {
    return seccion.faltan.map(f => f.texto).join(' · ') || seccion.resumen
}

const ICONO_ESTADO: Record<SeccionEmpresa['estado'], { icono: string, tono: string, texto: string }> = {
    completa: { icono: 'i-lucide-check', tono: 'tono-exito', texto: 'Completa' },
    falta: { icono: 'i-lucide-triangle-alert', tono: 'tono-aviso', texto: 'Falta' },
    opcional: { icono: 'i-lucide-minus', tono: 'tono-neutro', texto: 'Opcional' },
}
</script>

<template>
    <ConfiguracionMarco
        id="configuracion-empresa-resumen"
        sin-tarjeta
    >
        <template #accion-principal>
            <UButton
                v-if="puede('empresas.crear')"
                to="/configuracion/empresas?nueva=1"
                label="Nueva empresa"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                class="rounded-full"
                data-prueba="nueva-empresa"
            />
        </template>

        <ProblemaAlerta
            v-if="problemaEmpresas"
            :problema="problemaEmpresas"
            :reintentar="cargarEmpresas"
        />

        <div
            v-else
            class="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1"
            data-prueba="empresa-resumen"
        >
            <!-- La empresa: logo, nombre, NIT y selector. -->
            <div class="flex flex-wrap items-center gap-3">
                <span class="pastilla-icono pastilla-tono tono-marca size-12 shrink-0 overflow-hidden rounded-2xl">
                    <img
                        v-if="empresa?.logo_url"
                        :src="empresa.logo_url"
                        alt=""
                        class="size-full object-contain"
                    >
                    <UIcon
                        v-else
                        name="i-lucide-building-2"
                        class="size-6"
                    />
                </span>
                <div class="flex min-w-0 flex-1 flex-col">
                    <span class="flex min-w-0 items-center gap-2">
                        <span class="truncate text-xl font-bold text-highlighted">{{ configuracion?.nombre ?? empresa?.nombre_comercial ?? 'Empresa' }}</span>
                        <EmpresaDemoBadge v-if="empresa?.es_demo" />
                    </span>
                    <span class="text-meta text-muted">{{ empresa?.nit ? `NIT ${empresa.nit}` : 'Sin NIT' }}</span>
                </div>
                <USelect
                    v-if="itemsEmpresas.length > 1"
                    :model-value="elegida ?? undefined"
                    :items="itemsEmpresas"
                    icon="i-lucide-building"
                    aria-label="Empresa"
                    class="w-full sm:w-60"
                    data-prueba="elegir-empresa"
                    @update:model-value="valor => cambiarEmpresa(Number(valor))"
                >
                    <template #item-label="{ item }">
                        <span class="flex min-w-0 items-center gap-1.5">
                            <span class="truncate">{{ item.label }}</span>
                            <EmpresaDemoBadge
                                v-if="item.demo"
                                size="xs"
                            />
                        </span>
                    </template>
                </USelect>
            </div>

            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <USkeleton
                v-else-if="cargando || !configuracion"
                class="h-96 w-full rounded-isla"
            />

            <template v-else>
                <!-- Avance. -->
                <div
                    class="surface-card flex flex-wrap items-center gap-3 rounded-isla px-4 py-3"
                    data-prueba="empresa-avance"
                >
                    <span class="font-semibold text-highlighted">
                        {{ configuracion.lista_para_facturar ? 'Lista para facturar' : 'Aún no puede facturar' }}
                    </span>
                    <UProgress
                        :model-value="avance"
                        :color="configuracion.lista_para_facturar ? 'primary' : 'warning'"
                        size="sm"
                        class="min-w-32 flex-1"
                        :aria-label="`${configuracion.completas} de ${configuracion.total} secciones completas`"
                    />
                    <span
                        class="font-bold tabular-nums text-highlighted"
                        data-prueba="empresa-completas"
                    >{{ configuracion.completas }} de {{ configuracion.total }}</span>
                    <UButton
                        v-if="faltantes.length"
                        label="Completar lo que falta"
                        variant="link"
                        class="px-0"
                        data-prueba="completar-falta"
                        @click="completar"
                    />
                </div>

                <div class="grid min-w-0 gap-4 lg:min-h-0 lg:flex-1 xl:grid-cols-[17rem_minmax(0,1fr)]">
                    <!-- Las 8 secciones. -->
                    <nav
                        class="surface-card flex flex-col gap-0.5 rounded-isla p-2 max-xl:hidden"
                        aria-label="Secciones de la empresa"
                    >
                        <span class="flex items-center gap-2.5 rounded-xl bg-primary/10 px-3 py-2 text-primary">
                            <UIcon
                                name="i-lucide-house"
                                class="size-4"
                            />
                            <span class="flex flex-col">
                                <span class="text-sm font-semibold">Resumen</span>
                                <span class="text-xs text-muted">Lo que falta para facturar</span>
                            </span>
                        </span>
                        <UButton
                            v-for="seccion in configuracion.secciones"
                            :key="seccion.seccion"
                            color="neutral"
                            variant="ghost"
                            class="justify-start gap-2.5 px-3 py-2 text-start"
                            :disabled="!puede(SECCIONES_EMPRESA[seccion.seccion].permiso)"
                            :data-seccion-lista="seccion.seccion"
                            @click="abrir(seccion)"
                        >
                            <UIcon
                                :name="SECCIONES_EMPRESA[seccion.seccion].icono"
                                class="size-4 shrink-0 text-muted"
                            />
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="truncate text-sm font-semibold text-highlighted">{{ seccion.titulo }}</span>
                                <span class="truncate text-xs text-muted">{{ seccion.estado === 'falta' ? textoFaltan(seccion) : seccion.resumen }}</span>
                            </span>
                            <span
                                class="pastilla-icono pastilla-tono size-6 shrink-0 rounded-full"
                                :class="ICONO_ESTADO[seccion.estado].tono"
                                :title="ICONO_ESTADO[seccion.estado].texto"
                            >
                                <UIcon
                                    :name="ICONO_ESTADO[seccion.estado].icono"
                                    class="size-3.5"
                                />
                            </span>
                        </UButton>
                    </nav>

                    <!-- Resumen. -->
                    <section
                        class="surface-card flex min-h-0 flex-col gap-4 overflow-y-auto rounded-isla p-4"
                        aria-labelledby="titulo-resumen-empresa"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <h2
                                id="titulo-resumen-empresa"
                                class="text-lg font-semibold text-highlighted"
                            >
                                Resumen
                            </h2>
                            <span class="text-meta text-muted">{{ configuracion.total }} secciones · {{ configuracion.completas }} completas</span>
                        </div>

                        <UAlert
                            v-if="faltantes.length"
                            :color="bloquean.length ? 'warning' : 'info'"
                            variant="subtle"
                            icon="i-lucide-triangle-alert"
                            :title="bloquean.length ? `Falta${bloquean.length === 1 ? '' : 'n'} ${bloquean.length} ${bloquean.length === 1 ? 'cosa' : 'cosas'} para facturar` : 'Falta completar algo'"
                            :description="faltantes.map(textoFaltan).join(' · ')"
                            :actions="[{ label: 'Completar', onClick: completar }]"
                            data-prueba="empresa-falta"
                        />
                        <UAlert
                            v-else
                            color="success"
                            variant="subtle"
                            icon="i-lucide-check"
                            title="Todo completo"
                            description="La empresa tiene todo lo que necesita para facturar."
                        />
                        <UAlert
                            v-if="configuracion.agente_retencion_iva.activo"
                            color="info"
                            variant="subtle"
                            icon="i-lucide-badge-percent"
                            title="Agente de retención del IVA"
                            :description="`Desde el ${formatearFecha(configuracion.agente_retencion_iva.vigente_desde ?? '')}${configuracion.agente_retencion_iva.resolucion?.numero ? ` · resolución ${configuracion.agente_retencion_iva.resolucion.numero}` : ''}. La frase tipo 2 se agrega sola a sus facturas.`"
                            data-prueba="empresa-agente-retencion"
                        />

                        <ul
                            class="grid gap-3 sm:grid-cols-2"
                            data-prueba="empresa-secciones"
                        >
                            <li
                                v-for="seccion in configuracion.secciones"
                                :key="seccion.seccion"
                                :data-seccion="seccion.seccion"
                                :data-estado="seccion.estado"
                            >
                                <UButton
                                    color="neutral"
                                    variant="ghost"
                                    class="w-full items-start gap-3 rounded-xl bg-(--ax-panel) p-3 text-start"
                                    :disabled="!puede(SECCIONES_EMPRESA[seccion.seccion].permiso)"
                                    :title="puede(SECCIONES_EMPRESA[seccion.seccion].permiso) ? undefined : 'No tienes permiso para abrir esta sección'"
                                    @click="abrir(seccion)"
                                >
                                    <span
                                        class="pastilla-icono pastilla-tono size-10 shrink-0 rounded-xl"
                                        :class="seccion.estado === 'falta' ? 'tono-aviso' : 'tono-marca'"
                                    >
                                        <UIcon
                                            :name="SECCIONES_EMPRESA[seccion.seccion].icono"
                                            class="size-5"
                                        />
                                    </span>
                                    <span class="flex min-w-0 flex-1 flex-col">
                                        <span class="font-semibold text-highlighted">{{ seccion.titulo }}</span>
                                        <span class="text-xs whitespace-normal text-muted">{{ seccion.estado === 'falta' ? textoFaltan(seccion) : seccion.resumen }}</span>
                                    </span>
                                    <span
                                        class="pastilla-icono pastilla-tono size-6 shrink-0 rounded-full"
                                        :class="ICONO_ESTADO[seccion.estado].tono"
                                        :aria-label="ICONO_ESTADO[seccion.estado].texto"
                                    >
                                        <UIcon
                                            :name="ICONO_ESTADO[seccion.estado].icono"
                                            class="size-3.5"
                                        />
                                    </span>
                                </UButton>
                            </li>
                        </ul>
                        <p class="flex items-start gap-2 text-xs text-muted">
                            <UIcon
                                name="i-lucide-info"
                                class="mt-0.5 size-3.5 shrink-0"
                            />
                            Cada tarjeta abre su sección con esta empresa elegida. Lo que es de todas las empresas (plantillas, conceptos, bancos de origen) sigue en su lugar de Ajustes.
                        </p>
                    </section>
                </div>
            </template>
        </div>
    </ConfiguracionMarco>
</template>
