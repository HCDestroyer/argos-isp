<script setup lang="ts">
/**
 * Isla dinámica (aprobada por el PM el 3 dic 2026; tableros `IslaDinamica*` de `.claude/diseno/`):
 * una cápsula oscura abajo y al centro del contenido que aparece solo cuando hay algo pendiente
 * (`useIsla`). En el teléfono va justo encima de la navegación de abajo (`PanelIsla`).
 *
 * Estados: cambios sin guardar, guardando, guardado (con «Deshacer» donde existe), error con
 * «Reintentar», selección en una lista, cobro y proceso largo. Si hay dos cosas a la vez manda la
 * que pide acción y el proceso queda como un punto con su avance.
 *
 * - Sin `control`: la del layout, con todo lo que registró la pantalla.
 * - Con `control`: la de una ventana o panel lateral (editar un servicio), dentro de él y solo con
 *   sus cambios, porque la del layout queda detrás del panel.
 *
 * La de un panel se pega abajo con `position: sticky`, que solo funciona si su contenedor con
 * desplazamiento es el del panel: un envoltorio con `overflow: hidden` entre los dos (la tarjeta del
 * formulario del cliente) se vuelve ese contenedor, no se desplaza nunca y la isla quedaba al final
 * del contenido (PM, 17 dic 2026). Por eso, al montarse, se lleva (`Teleport`) al final del
 * contenedor que de verdad se desplaza (el cuerpo del panel), sin importar dónde la ponga la pantalla.
 *
 * `role="status"` y `aria-live="polite"` siempre presentes (la región existe antes de que cambie su
 * contenido). Botones de 44 px en el teléfono y 36 px en escritorio. Entra con un resorte corto y,
 * con `prefers-reduced-motion`, sin animación.
 */
const props = defineProps<{
    control?: ControlCambios
}>()

const { estado, cerrarAviso, cerrarProceso } = useIsla()
const local = computed(() => props.control !== undefined)

/**
 * Isla de un panel: el ancestro más cercano que se desplaza de verdad (`overflow-y: auto | scroll`),
 * sin contar los que solo recortan (`hidden`, `clip`), que rompen el `sticky`. Sin uno, se queda
 * donde la pone la pantalla.
 */
const ancla = useTemplateRef<HTMLElement>('ancla')
const destinoLocal = shallowRef<HTMLElement | null>(null)

function contenedorConDesplazamiento(desde: HTMLElement): HTMLElement | null {
    let nodo = desde.parentElement
    while (nodo && nodo !== document.body) {
        const { overflowY } = getComputedStyle(nodo)
        if (overflowY === 'auto' || overflowY === 'scroll') {
            return nodo
        }
        nodo = nodo.parentElement
    }
    return null
}

onMounted(() => {
    if (local.value && ancla.value) {
        destinoLocal.value = contenedorConDesplazamiento(ancla.value)
    }
})

const cambios = computed(() => {
    const control = props.control ?? estado.cambios
    return control && (control.cantidad > 0 || control.fase !== 'editando') ? control : null
})
const seleccion = computed(() => (local.value ? null : estado.selecciones.at(-1)?.datos ?? null))
const cobro = computed(() => (local.value ? null : estado.cobros.at(-1)?.datos ?? null))
const aviso = computed(() => (local.value ? null : estado.aviso))
const proceso = computed(() => (local.value ? null : estado.proceso))

type Vista = 'cambios' | 'guardando' | 'error' | 'seleccion' | 'cobro' | 'aviso' | 'proceso'

const vista = computed<Vista | null>(() => {
    if (cambios.value) {
        return cambios.value.fase === 'guardando' ? 'guardando' : cambios.value.fase === 'error' ? 'error' : 'cambios'
    }
    if (seleccion.value) {
        return 'seleccion'
    }
    if (cobro.value) {
        return 'cobro'
    }
    if (aviso.value) {
        return 'aviso'
    }
    return proceso.value ? 'proceso' : null
})

/** Un proceso corriendo mientras otra cosa pide acción: se reduce a un punto con su avance. */
const puntoProceso = computed(() => vista.value !== 'proceso' && vista.value !== 'aviso' && proceso.value?.estado === 'corriendo')

const porcentaje = computed(() => {
    const p = proceso.value
    return p && p.total ? Math.round(((p.hechos ?? 0) / p.total) * 100) : null
})
const textoProceso = computed(() => {
    const p = proceso.value
    if (!p) {
        return ''
    }
    return p.total !== null && p.hechos !== null
        ? `${p.texto.replace(/…$/, '')} ${formatearEntero(p.hechos)} de ${formatearEntero(p.total)}${p.unidad ? ` ${p.unidad}` : ''}`
        : p.texto
})

/* Sacudida al intentar salir con cambios. */
const sacude = ref(false)
watch(() => cambios.value?.sacudidas, (valor, anterior) => {
    if (valor && valor !== anterior) {
        sacude.value = true
        setTimeout(() => {
            sacude.value = false
        }, 450)
    }
})

const CLASE_COLOR: Record<ColorAccionIsla, string> = {
    primario: 'isla-boton-primario',
    exito: 'isla-boton-exito',
    peligro: 'isla-boton-suave isla-boton-peligro',
    neutro: 'isla-boton-suave',
}

function claseAccion(accion: AccionIsla): string {
    return `isla-boton ${CLASE_COLOR[accion.color ?? 'neutro']}`
}
</script>

<template>
    <span
        v-if="local"
        ref="ancla"
        hidden
    />
    <Teleport
        :to="destinoLocal ?? 'body'"
        :disabled="!destinoLocal"
    >
        <div
            class="isla-dinamica-region"
            :class="{ 'isla-dinamica-region-local': local }"
            role="status"
            aria-live="polite"
        >
            <Transition name="isla-entra">
                <div
                    v-if="vista"
                    class="isla-dinamica"
                    :class="{ 'isla-dinamica-local': local, 'isla-dinamica-ancha': vista === 'proceso' && proceso?.estado === 'corriendo' }"
                    data-prueba="isla-dinamica"
                    :data-estado="vista === 'proceso' ? `proceso-${proceso?.estado}` : vista"
                >
                    <p
                        v-if="cambios?.avisoSalir"
                        class="isla-aviso-salir"
                        data-prueba="isla-aviso-salir"
                    >
                        Tienes cambios sin guardar: guárdalos o descártalos antes de salir.
                    </p>
                    <div
                        class="isla-contenido"
                        :class="{ 'isla-sacude': sacude }"
                    >
                        <span
                            v-if="puntoProceso"
                            class="isla-punto-proceso"
                            :title="textoProceso"
                            :aria-label="`En curso: ${textoProceso}`"
                            role="img"
                            data-prueba="isla-punto-proceso"
                        />

                        <!-- 1. Cambios sin guardar. -->
                        <template v-if="vista === 'cambios' && cambios">
                            <span
                                class="isla-punto bg-amber-400"
                                aria-hidden="true"
                            />
                            <span
                                class="isla-texto"
                                data-prueba="isla-texto"
                            >{{ textoCambios(cambios.cantidad) }}</span>
                            <UButton
                                label="Descartar"
                                :icon="ICONOS.cancelar"
                                color="neutral"
                                variant="ghost"
                                aria-label="Descartar cambios"
                                class="isla-boton isla-boton-contorno isla-boton-solo-icono-movil"
                                :ui="{ label: 'max-sm:sr-only', leadingIcon: 'sm:hidden' }"
                                data-prueba="isla-descartar"
                                @click="cambios.descartar()"
                            />
                            <UButton
                                label="Guardar"
                                color="primary"
                                class="isla-boton isla-boton-primario"
                                data-prueba="isla-guardar"
                                @click="cambios.guardar()"
                            />
                        </template>

                        <!-- 2. Guardando. -->
                        <template v-else-if="vista === 'guardando'">
                            <UIcon
                                name="i-lucide-loader-circle"
                                class="size-4 shrink-0 animate-spin text-indigo-300"
                            />
                            <span class="isla-texto pe-3">Guardando…</span>
                        </template>

                        <!-- 4. Error: los cambios se conservan. -->
                        <template v-else-if="vista === 'error' && cambios">
                            <UIcon
                                name="i-lucide-circle-alert"
                                class="size-4 shrink-0 text-red-400"
                            />
                            <span
                                class="isla-texto isla-texto-largo"
                                data-prueba="isla-texto"
                            >{{ cambios.mensaje }}</span>
                            <UButton
                                label="Reintentar"
                                color="primary"
                                class="isla-boton isla-boton-primario"
                                data-prueba="isla-reintentar"
                                @click="cambios.guardar()"
                            />
                            <UButton
                                icon="i-lucide-x"
                                color="neutral"
                                variant="ghost"
                                aria-label="Cerrar el aviso y seguir editando"
                                class="isla-boton isla-boton-contorno isla-boton-circulo"
                                data-prueba="isla-cerrar-error"
                                @click="cambios.cerrarError()"
                            />
                        </template>

                        <!-- 5. Selección en una lista. -->
                        <template v-else-if="vista === 'seleccion' && seleccion">
                            <span
                                class="isla-texto font-semibold"
                                data-prueba="isla-texto"
                            >{{ seleccion.texto }}</span>
                            <span
                                v-if="seleccion.resumen"
                                class="isla-texto isla-texto-tenue max-lg:hidden"
                            >{{ seleccion.resumen }}</span>
                            <UButton
                                v-for="accion in seleccion.acciones"
                                :key="accion.etiqueta"
                                :label="accion.etiqueta"
                                :icon="accion.icono"
                                :to="accion.to"
                                color="neutral"
                                variant="ghost"
                                :class="claseAccion(accion)"
                                :data-prueba="accion.prueba"
                                @click="accion.alElegir?.()"
                            />
                            <UButton
                                icon="i-lucide-x"
                                color="neutral"
                                variant="ghost"
                                aria-label="Quitar selección"
                                class="isla-boton isla-boton-contorno isla-boton-circulo"
                                data-prueba="isla-quitar-seleccion"
                                @click="seleccion.quitar()"
                            />
                        </template>

                        <!-- 6. Cobro: facturas marcadas. -->
                        <template v-else-if="vista === 'cobro' && cobro">
                            <span
                                class="isla-texto"
                                data-prueba="isla-texto"
                            >{{ cobro.texto }} · <strong class="tabular-nums">{{ cobro.total }}</strong></span>
                            <UButton
                                :label="cobro.accion.etiqueta"
                                :icon="cobro.accion.icono"
                                :to="cobro.accion.to"
                                color="success"
                                class="isla-boton isla-boton-exito"
                                :data-prueba="cobro.accion.prueba"
                                @click="cobro.accion.alElegir?.()"
                            />
                        </template>

                        <!-- 3. Guardado (con «Deshacer» donde existe) o un error corto. -->
                        <template v-else-if="vista === 'aviso' && aviso">
                            <UIcon
                                :name="aviso.tipo === 'guardado' ? 'i-lucide-check' : 'i-lucide-circle-alert'"
                                class="size-4 shrink-0"
                                :class="aviso.tipo === 'guardado' ? 'text-green-400' : 'text-red-400'"
                            />
                            <span
                                class="isla-texto"
                                :class="{ 'pe-3': !aviso.deshacer && !aviso.accion }"
                                data-prueba="isla-texto"
                            >{{ aviso.texto }}</span>
                            <UButton
                                v-if="aviso.accion"
                                :label="aviso.accion.etiqueta"
                                :icon="aviso.accion.icono"
                                :to="aviso.accion.to"
                                color="neutral"
                                :variant="aviso.accion.color === 'primario' ? 'solid' : 'outline'"
                                class="isla-boton"
                                :class="aviso.accion.color === 'primario' ? 'isla-boton-primario' : 'isla-boton-contorno'"
                                :data-prueba="aviso.accion.prueba ?? 'isla-accion-aviso'"
                                @click="aviso.accion.alElegir?.()"
                            />
                            <UButton
                                v-if="aviso.deshacer"
                                label="Deshacer"
                                icon="i-lucide-undo-2"
                                color="neutral"
                                variant="ghost"
                                class="isla-boton isla-boton-suave"
                                data-prueba="isla-deshacer"
                                @click="aviso.deshacer()"
                            />
                            <UButton
                                v-else-if="aviso.tipo === 'error' && !aviso.accion"
                                icon="i-lucide-x"
                                color="neutral"
                                variant="ghost"
                                aria-label="Cerrar"
                                class="isla-boton isla-boton-contorno isla-boton-circulo"
                                @click="cerrarAviso()"
                            />
                        </template>

                        <!-- 7. Proceso largo. -->
                        <template v-else-if="vista === 'proceso' && proceso">
                            <template v-if="proceso.estado === 'corriendo'">
                                <span
                                    class="isla-texto tabular-nums"
                                    data-prueba="isla-texto"
                                >{{ textoProceso }}</span>
                                <UProgress
                                    :model-value="porcentaje"
                                    size="sm"
                                    class="isla-barra min-w-24 flex-1"
                                    :aria-label="textoProceso"
                                />
                                <UButton
                                    v-if="proceso.verEnCurso"
                                    :label="proceso.verEnCurso.etiqueta"
                                    :to="proceso.verEnCurso.to"
                                    color="neutral"
                                    variant="outline"
                                    class="isla-boton isla-boton-contorno"
                                    data-prueba="isla-ver-en-curso"
                                />
                            </template>
                            <template v-else>
                                <UIcon
                                    :name="proceso.estado === 'listo' ? 'i-lucide-check' : 'i-lucide-circle-alert'"
                                    class="size-4 shrink-0"
                                    :class="proceso.estado === 'listo' ? 'text-green-400' : 'text-red-400'"
                                />
                                <span
                                    class="isla-texto isla-texto-largo"
                                    data-prueba="isla-texto"
                                >{{ proceso.resultado }}</span>
                                <UButton
                                    v-if="proceso.estado === 'listo' && proceso.ver"
                                    :label="proceso.ver.etiqueta"
                                    :to="proceso.ver.to"
                                    color="primary"
                                    class="isla-boton isla-boton-primario"
                                    data-prueba="isla-ver"
                                    @click="cerrarProceso()"
                                />
                                <UButton
                                    v-if="proceso.estado === 'error' && proceso.reintentar"
                                    :label="proceso.etiquetaReintentar ?? 'Reintentar'"
                                    color="primary"
                                    class="isla-boton isla-boton-primario"
                                    data-prueba="isla-reintentar"
                                    @click="proceso.reintentar()"
                                />
                                <UButton
                                    icon="i-lucide-x"
                                    color="neutral"
                                    variant="ghost"
                                    aria-label="Cerrar"
                                    class="isla-boton isla-boton-contorno isla-boton-circulo"
                                    data-prueba="isla-cerrar-proceso"
                                    @click="cerrarProceso()"
                                />
                            </template>
                        </template>
                    </div>
                </div>
            </Transition>
        </div>
    </Teleport>
</template>
