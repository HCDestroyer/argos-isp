<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Pestaña «Conexión» de Nodo (tablero `TvNodo`): URL, token y secreto de salida enmascarados con
 * «Cambiar» (un modal con un campo: escribe uno nuevo encima), secreto de entrada con «Regenerar»
 * (confirmación roja; el nuevo se ve una sola vez con «Copiar»), la última prueba, las empresas que
 * comparten el Nodo («y N más» que no ves) y lo que hay en la cola.
 */
const props = defineProps<{
    conector: ConectorNodo
    /** Grupos que leyó la última prueba de esta visita; null si no se sabe. */
    grupos: number | null
}>()
const emit = defineEmits<{ guardado: [conector: ConectorNodo], verEnvios: [] }>()

const { puede } = usePermisos()
const toast = useToast()
/** Teléfono (`TvNodoMovil`, `{"p":"conexion"}`): una sola tarjeta con los campos y lo esencial. */
const telefono = useTelefono()

type Campo = 'url_base' | 'token' | 'secreto_salida'
const CAMPOS: { campo: Campo, etiqueta: string, ayuda: string, secreto: boolean }[] = [
    { campo: 'url_base', etiqueta: 'Dirección de Nodo (URL)', ayuda: 'La da el equipo de Nodo', secreto: false },
    { campo: 'token', etiqueta: 'Token de Nodo', ayuda: 'Argos lo manda en cada llamada', secreto: true },
    { campo: 'secreto_salida', etiqueta: 'Secreto de salida', ayuda: 'Lo genera Nodo; Argos firma con él', secreto: true },
]

function valorDe(campo: Campo): string | null {
    return props.conector[campo]
}

const editando = ref<Campo | null>(null)
const abierto = computed({
    get: () => editando.value !== null,
    set: (v) => {
        if (!v) {
            editando.value = null
        }
    },
})
const estado = reactive<{ valor: string }>({ valor: '' })
const problema = ref<Problem | null>(null)
const enviando = ref(false)
const definicion = computed(() => CAMPOS.find(c => c.campo === editando.value) ?? null)
const esquema = computed(() => esquemaCampoNodo(editando.value ?? 'token'))

function cambiar(campo: Campo) {
    estado.valor = campo === 'url_base' ? (props.conector.url_base ?? '') : ''
    problema.value = null
    editando.value = campo
}

async function guardar(_evento: FormSubmitEvent<unknown>) {
    const campo = editando.value
    if (!campo) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await useNodo().configurar({ version: props.conector.version, [campo]: estado.valor.trim() })
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        return
    }
    emit('guardado', resultado.data)
    editando.value = null
    toast.add({ title: `${definicion.value?.etiqueta ?? 'Conexión'} guardado`, color: 'success', icon: 'i-lucide-check' })
}

/** «Regenerar» el secreto de entrada: confirmación roja; el nuevo vuelve una sola vez. */
const regenerarAbierto = ref(false)
const secretoNuevo = ref<string | null>(null)
const secretoAbierto = ref(false)
function regenerar(): Promise<Resultado<ConectorNodoGuardado>> {
    return useNodo().configurar({ version: props.conector.version, regenerar_secreto_entrada: true })
}
function alRegenerar(guardado: ConectorNodoGuardado) {
    emit('guardado', guardado)
    secretoNuevo.value = guardado.secreto_entrada_nuevo
    secretoAbierto.value = guardado.secreto_entrada_nuevo !== null
}

const otras = computed(() => Math.max(0, props.conector.comparten_total - props.conector.comparten.length))
</script>

<template>
    <div
        class="min-w-0"
        data-prueba="nodo-conexion"
    >
        <div
            v-if="telefono"
            class="flex flex-col rounded-2xl border border-default"
            data-prueba="nodo-conexion-movil"
        >
            <div
                v-for="c in CAMPOS"
                :key="c.campo"
                class="flex items-center gap-3 border-b border-default px-3.5 py-3"
            >
                <div class="min-w-0 flex-1">
                    <p class="text-xs text-muted">
                        {{ c.etiqueta }}
                    </p>
                    <p class="truncate font-mono text-sm text-highlighted">
                        {{ valorDe(c.campo) === null ? 'Sin escribir' : (c.secreto ? '•••••••••' : valorDe(c.campo)) }}
                    </p>
                </div>
                <UButton
                    v-if="puede('nodo.configurar')"
                    :label="valorDe(c.campo) === null ? 'Escribir' : 'Cambiar'"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    :data-prueba="`nodo-cambiar-${c.campo}`"
                    @click="cambiar(c.campo)"
                />
            </div>
            <div class="flex items-center gap-3 border-b border-default px-3.5 py-3">
                <div class="min-w-0 flex-1">
                    <p class="text-xs text-muted">
                        Secreto de entrada
                    </p>
                    <p class="font-mono text-sm text-highlighted">
                        {{ conector.secreto_entrada === null ? 'Sin generar' : '•••••••••' }}
                    </p>
                </div>
                <UButton
                    v-if="puede('nodo.configurar')"
                    :label="conector.secreto_entrada === null ? 'Generar' : 'Regenerar'"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    data-prueba="nodo-regenerar"
                    @click="regenerarAbierto = true"
                />
            </div>
            <div class="flex flex-col gap-1 border-b border-default px-3.5 py-3">
                <p class="text-xs text-muted">
                    Última prueba
                </p>
                <p
                    v-if="!conector.probado_en"
                    class="text-sm text-muted"
                >
                    Todavía no se ha probado.
                </p>
                <span
                    v-else
                    class="flex flex-wrap items-center gap-2 text-xs text-muted"
                >
                    <UBadge
                        :label="conector.prueba_ok ? 'Bien' : 'Falló'"
                        :icon="conector.prueba_ok ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                        :color="conector.prueba_ok ? 'success' : 'error'"
                        variant="subtle"
                        data-prueba="nodo-prueba-resultado"
                    />
                    {{ [conector.prueba_latencia_ms === null ? null : `${formatearEntero(conector.prueba_latencia_ms)} ms`, formatearFechaHora(conector.probado_en), conector.prueba_error].filter(Boolean).join(' · ') }}
                </span>
            </div>
            <div class="flex flex-col gap-1 px-3.5 py-3">
                <p class="text-xs text-muted">
                    Comparten este Nodo
                </p>
                <p class="text-sm">
                    <b class="text-highlighted">{{ conector.comparten.map(e => e.nombre).join(', ') || 'Ninguna otra empresa' }}</b>
                    <span
                        v-if="otras"
                        class="text-xs text-muted"
                        data-prueba="nodo-comparten-otras"
                    > y {{ otras }} más que no ves</span>
                </p>
            </div>
        </div>
        <div
            v-else
            class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]"
        >
            <div class="flex min-w-0 flex-col gap-5">
                <section class="flex flex-col">
                    <h3 class="text-xs font-semibold uppercase tracking-wide text-muted flex items-center gap-2 pb-2">
                        <UIcon
                            name="i-lucide-link"
                            class="size-4"
                        />
                        Cómo habla Argos con Nodo
                    </h3>
                    <div
                        v-for="c in CAMPOS"
                        :key="c.campo"
                        class="flex flex-wrap items-center gap-3 border-b border-default py-3"
                        :data-prueba="`nodo-campo-${c.campo}`"
                    >
                        <div class="min-w-48 flex-1">
                            <p class="text-sm text-highlighted">
                                {{ c.etiqueta }}
                            </p>
                            <p class="text-xs text-muted">
                                {{ c.ayuda }}
                            </p>
                        </div>
                        <span class="min-w-0 flex-1 truncate font-mono text-sm">{{ valorDe(c.campo) === null ? 'Sin escribir' : (c.secreto ? '•••••••••' : valorDe(c.campo)) }}</span>
                        <UButton
                            v-if="puede('nodo.configurar')"
                            :label="valorDe(c.campo) === null ? 'Escribir' : 'Cambiar'"
                            icon="i-lucide-pencil"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            :data-prueba="`nodo-cambiar-${c.campo}`"
                            @click="cambiar(c.campo)"
                        />
                    </div>
                    <div class="flex flex-wrap items-center gap-3 border-b border-default py-3">
                        <div class="min-w-48 flex-1">
                            <p class="text-sm text-highlighted">
                                Secreto de entrada
                            </p>
                            <p class="text-xs text-muted">
                                Lo genera Argos; Nodo firma con él
                            </p>
                        </div>
                        <span class="min-w-0 flex-1 font-mono text-sm">{{ conector.secreto_entrada === null ? 'Sin generar' : '•••••••••' }}</span>
                        <UButton
                            v-if="puede('nodo.configurar')"
                            :label="conector.secreto_entrada === null ? 'Generar' : 'Regenerar'"
                            icon="i-lucide-refresh-cw"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            data-prueba="nodo-regenerar"
                            @click="regenerarAbierto = true"
                        />
                    </div>
                    <p class="flex items-start gap-1.5 pt-2 text-xs text-muted">
                        <UIcon
                            name="i-lucide-lock"
                            class="mt-0.5 size-3.5 shrink-0"
                        />
                        Los secretos y el token se guardan cifrados y nunca se vuelven a mostrar. «Cambiar» escribe uno nuevo encima.
                    </p>
                </section>

                <section class="flex flex-col">
                    <h3 class="text-xs font-semibold uppercase tracking-wide text-muted flex items-center gap-2 pb-2">
                        <UIcon
                            name="i-lucide-refresh-cw"
                            class="size-4"
                        />
                        Última prueba
                    </h3>
                    <p
                        v-if="!conector.probado_en"
                        class="text-sm text-muted"
                    >
                        Todavía no se ha probado la conexión.
                    </p>
                    <template v-else>
                        <DatoPar etiqueta="Resultado">
                            <UBadge
                                :label="conector.prueba_ok ? 'Respondió bien' : 'No respondió'"
                                :icon="conector.prueba_ok ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                                :color="conector.prueba_ok ? 'success' : 'error'"
                                variant="subtle"
                                data-prueba="nodo-prueba-resultado"
                            />
                        </DatoPar>
                        <DatoPar
                            v-if="conector.prueba_latencia_ms !== null"
                            etiqueta="Respondió en"
                            :valor="`${formatearEntero(conector.prueba_latencia_ms)} ms`"
                        />
                        <DatoPar
                            v-if="conector.prueba_error"
                            etiqueta="Qué dijo"
                            :valor="conector.prueba_error"
                        />
                        <DatoPar
                            v-if="grupos !== null"
                            etiqueta="Grupos de canales que leyó"
                            :valor="formatearEntero(grupos)"
                        />
                        <DatoPar
                            etiqueta="Cuándo"
                            :valor="formatearFechaHora(conector.probado_en)"
                        />
                    </template>
                </section>
            </div>

            <aside class="flex min-w-0 flex-col gap-5 lg:border-s lg:border-default lg:ps-4">
                <section class="flex flex-col gap-2">
                    <h3 class="text-xs font-semibold uppercase tracking-wide text-muted flex items-center gap-2">
                        <UIcon
                            name="i-lucide-building-2"
                            class="size-4"
                        />
                        Empresas que comparten este Nodo
                    </h3>
                    <p class="text-sm text-muted">
                        Las empresas cuya URL apunta al mismo Nodo. Entre ellas el <b class="text-highlighted">usuario de TV no se repite</b>: el inicio de sesión de la TV no lleva empresa.
                    </p>
                    <p
                        v-if="!conector.comparten.length && !otras"
                        class="text-sm text-muted"
                    >
                        Ninguna otra empresa usa este Nodo.
                    </p>
                    <div
                        v-for="e in conector.comparten"
                        :key="e.empresa_id"
                        class="flex items-center gap-2.5 border-b border-default py-2"
                    >
                        <UIcon
                            name="i-lucide-building"
                            class="size-4 text-muted"
                        />
                        <span class="text-sm font-medium text-highlighted">{{ e.nombre }}</span>
                    </div>
                    <div
                        v-if="otras"
                        class="flex items-center gap-2.5 py-2"
                        data-prueba="nodo-comparten-otras"
                    >
                        <UIcon
                            name="i-lucide-lock"
                            class="size-4 text-muted"
                        />
                        <div>
                            <span class="block text-sm font-medium text-highlighted">Y {{ otras }} {{ otras === 1 ? 'empresa más' : 'empresas más' }}</span>
                            <span class="text-xs text-muted">no tienes acceso a {{ otras === 1 ? 'ella' : 'ellas' }}</span>
                        </div>
                    </div>
                </section>

                <section class="flex flex-col gap-2">
                    <h3 class="text-xs font-semibold uppercase tracking-wide text-muted flex items-center gap-2">
                        <UIcon
                            name="i-lucide-send"
                            class="size-4"
                        />
                        Lo que va a Nodo
                    </h3>
                    <p class="text-sm text-muted">
                        Argos manda el abonado, su estado, su usuario y contraseña de TV y los planes. Si Nodo no responde, se reintenta a 1 min, 5 min, 30 min, 2 h y 12 h. <b class="text-highlighted">La TV nunca se corta por falta de comunicación.</b>
                    </p>
                    <div
                        class="grid grid-cols-3 gap-2"
                        data-prueba="nodo-cola"
                    >
                        <div class="rounded-xl bg-(--ax-panel) p-3">
                            <span class="text-xs text-muted">En cola</span>
                            <b class="block text-xl text-highlighted">{{ formatearEntero(conector.envios.pendientes) }}</b>
                        </div>
                        <div class="rounded-xl bg-(--ax-panel) p-3">
                            <span class="text-xs text-muted">Rechazados</span>
                            <b class="block text-xl text-highlighted">{{ formatearEntero(conector.envios.rechazados) }}</b>
                        </div>
                        <div class="rounded-xl bg-(--ax-panel) p-3">
                            <span class="text-xs text-muted">No respondió</span>
                            <b class="block text-xl text-highlighted">{{ formatearEntero(conector.envios.fallidos) }}</b>
                        </div>
                    </div>
                    <UButton
                        label="Ver envíos"
                        variant="link"
                        class="self-start px-0"
                        data-prueba="nodo-ver-envios"
                        @click="emit('verEnvios')"
                    />
                </section>
            </aside>
        </div>

        <UModal
            v-model:open="abierto"
            :title="definicion ? `${valorDe(definicion.campo) === null ? 'Escribir' : 'Cambiar'}: ${definicion.etiqueta.toLocaleLowerCase('es-GT')}` : ''"
            :description="definicion?.secreto ? 'Escribe el nuevo encima: el anterior no se vuelve a mostrar.' : definicion?.ayuda"
        >
            <template #body>
                <UForm
                    :schema="esquema"
                    :state="estado"
                    class="flex flex-col gap-4"
                    data-prueba="nodo-form-campo"
                    @submit="guardar"
                >
                    <UFormField
                        name="valor"
                        :label="definicion?.etiqueta"
                        required
                    >
                        <UInput
                            v-model="estado.valor"
                            :type="definicion?.secreto ? 'password' : 'url'"
                            autocomplete="off"
                            class="w-full"
                            :placeholder="editando === 'url_base' ? 'https://nodo.ejemplo.com' : ''"
                            data-prueba="nodo-campo-valor"
                        />
                    </UFormField>
                    <ProblemaAlerta
                        v-if="problema"
                        :problema="problema"
                    />
                    <div class="flex justify-end gap-2">
                        <UButton
                            label="Cancelar"
                            color="neutral"
                            variant="ghost"
                            @click="editando = null"
                        />
                        <UButton
                            type="submit"
                            label="Guardar"
                            icon="i-lucide-save"
                            :loading="enviando"
                            data-prueba="nodo-guardar-campo"
                        />
                    </div>
                </UForm>
            </template>
        </UModal>

        <ConfirmacionModal
            v-model:open="regenerarAbierto"
            titulo="¿Regenerar el secreto de entrada?"
            efecto="El secreto actual deja de valer al instante. Mientras el equipo de Nodo no pegue el nuevo, Nodo no puede avisarle nada a Argos. El nuevo se ve una sola vez."
            confirmar="Regenerar"
            icono="i-lucide-refresh-cw"
            :ejecutar="regenerar"
            @hecho="alRegenerar"
        />
        <ValorUnaVezModal
            v-model:open="secretoAbierto"
            titulo="Secreto de entrada nuevo"
            descripcion="Cópialo y pásalo al equipo de Nodo. No se vuelve a mostrar."
            :valores="secretoNuevo ? [{ etiqueta: 'Secreto de entrada', valor: secretoNuevo, secreto: true }] : []"
            @cerrado="secretoNuevo = null"
        />
    </div>
</template>
