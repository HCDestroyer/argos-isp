<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import * as z from 'zod'

/**
 * «Editar» de Avisos y textos (tablero `Avisos`, estado `d: txt`): panel lateral con una pestaña por
 * canal (Correo · Telegram · WhatsApp (Iris)). En correo y Telegram: Activa, Asunto, Mensaje
 * Mustache en texto plano con las variables del evento para insertar donde está el cursor y la
 * vista previa con los datos de ejemplo (`POST /notificaciones/plantillas/vista-previa`, sin
 * guardar), que avisa de las variables que el evento no trae. La API valida el Mustache (422 junto
 * al campo) y la `version` (409). WhatsApp: el texto es la plantilla aprobada de Iris; lleva a
 * Canales › WhatsApp por Iris.
 */
const props = withDefaults(defineProps<{
    /** Las plantillas del evento, una por canal. */
    plantillas: PlantillaNotificacion[]
    /** Evento del catálogo (`GET /notificaciones/eventos`); `null` si no se pudo leer. */
    evento: EventoNotificacion | null
    /** Pestaña con la que abre. */
    canal?: CanalAviso
    /** Sin `notificaciones.editar`: se ve, no se cambia. */
    soloLectura?: boolean
}>(), {
    canal: undefined,
    soloLectura: false,
})

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
    guardado: [plantillas: PlantillaNotificacion[]]
    whatsapp: []
}>()

/** Espejo de `editarPlantillaValidator` (A6): asunto ≤ 300 (vacío = sin asunto), cuerpo 1–4000. */
const esquema = z.object({
    asunto: z.string().max(300, 'Máximo 300 caracteres'),
    cuerpo: z.string().min(1, 'Escribe el texto del aviso').max(4000, 'Máximo 4000 caracteres'),
    activa: z.boolean(),
})
type Entrada = z.input<typeof esquema>

const ORDEN: CanalAviso[] = ['correo', 'telegram', 'whatsapp']
const canales = computed(() => ORDEN.filter(c => props.plantillas.some(p => p.canal === c)))
const pestana = ref<CanalAviso>('correo')
const itemsPestanas = computed<PestanaItem[]>(() => canales.value.map(c => ({
    label: c === 'whatsapp' ? 'WhatsApp (Iris)' : CANALES_AVISO[c].etiqueta,
    value: c,
    icon: CANALES_AVISO[c].icono,
})))

const plantilla = computed(() => props.plantillas.find(p => p.canal === pestana.value) ?? null)
const esWhatsapp = computed(() => pestana.value === 'whatsapp')

const formulario = useTemplateRef('formulario')
const textarea = useTemplateRef<{ textareaRef?: HTMLTextAreaElement | null }>('textarea')
const estados = reactive<Partial<Record<CanalAviso, Entrada>>>({})
const estado = computed<Entrada>(() => estados[pestana.value] ?? { asunto: '', cuerpo: '', activa: true })
const enviando = ref(false)
const problema = ref<Problem | null>(null)

const previa = shallowRef<VistaPreviaPlantilla | null>(null)
const cargandoPrevia = ref(false)
const problemaPrevia = ref<Problem | null>(null)

watch(abierto, (valor) => {
    if (!valor) {
        return
    }
    for (const p of props.plantillas) {
        estados[p.canal] = { asunto: p.asunto ?? '', cuerpo: p.cuerpo, activa: p.activa }
    }
    pestana.value = props.canal && canales.value.includes(props.canal) ? props.canal : (canales.value[0] ?? 'correo')
    problema.value = null
    previa.value = null
    problemaPrevia.value = null
}, { immediate: true })

watch(pestana, () => {
    previa.value = null
    problemaPrevia.value = null
})

const grupos = computed(() => props.evento?.variables ?? [])

/** La vista previa deja de valer en cuanto cambia el texto. */
watch(() => [estado.value.asunto, estado.value.cuerpo], () => {
    previa.value = null
})

async function verPrevia() {
    if (!plantilla.value) {
        return
    }
    cargandoPrevia.value = true
    problemaPrevia.value = null
    const resultado = await usePlantillasNotificacion().vistaPrevia({
        evento: plantilla.value.evento,
        canal: plantilla.value.canal,
        asunto: estado.value.asunto.trim() === '' ? null : estado.value.asunto,
        cuerpo: estado.value.cuerpo,
    })
    cargandoPrevia.value = false
    if (resultado.ok) {
        previa.value = resultado.data
        return
    }
    const errores = erroresDeFormulario(resultado.problema)
    if (errores.length) {
        formulario.value?.setErrors(errores)
    }
    problemaPrevia.value = resultado.problema
}

/** Inserta `{{variable}}` en el mensaje, donde está el cursor (o al final). */
function insertar(variable: string) {
    const actual = estados[pestana.value]
    if (!actual) {
        return
    }
    const etiqueta = `{{${variable}}}`
    const elemento = textarea.value?.textareaRef ?? null
    const inicio = elemento?.selectionStart ?? actual.cuerpo.length
    const fin = elemento?.selectionEnd ?? actual.cuerpo.length
    actual.cuerpo = actual.cuerpo.slice(0, inicio) + etiqueta + actual.cuerpo.slice(fin)
    nextTick(() => {
        elemento?.focus()
        elemento?.setSelectionRange(inicio + etiqueta.length, inicio + etiqueta.length)
    })
}

function cambio(p: PlantillaNotificacion): Entrada | null {
    const e = estados[p.canal]
    if (!e || (e.asunto === (p.asunto ?? '') && e.cuerpo === p.cuerpo && e.activa === p.activa)) {
        return null
    }
    return e
}

/** Guarda cada canal con cambios (el visible primero); el que falla queda a la vista con su error. */
async function guardar() {
    problema.value = null
    const pendientes = props.plantillas
        .map(p => ({ plantilla: p, entrada: cambio(p) }))
        .filter((x): x is { plantilla: PlantillaNotificacion, entrada: Entrada } => x.entrada !== null)
        .sort((a, b) => Number(b.plantilla.canal === pestana.value) - Number(a.plantilla.canal === pestana.value))
    for (const { plantilla: p, entrada } of pendientes) {
        const valido = esquema.safeParse(entrada)
        if (!valido.success) {
            pestana.value = p.canal
            await nextTick()
            await formulario.value?.validate({}).catch(() => null)
            return
        }
    }
    enviando.value = true
    const guardadas: PlantillaNotificacion[] = []
    for (const { plantilla: p, entrada } of pendientes) {
        const resultado = await usePlantillasNotificacion().editar(p.id, {
            version: p.version,
            asunto: entrada.asunto.trim() === '' ? null : entrada.asunto,
            cuerpo: entrada.cuerpo,
            activa: entrada.activa,
        })
        if (!resultado.ok) {
            enviando.value = false
            if (guardadas.length) {
                emit('guardado', guardadas)
            }
            pestana.value = p.canal
            await nextTick()
            const errores = erroresDeFormulario(resultado.problema)
            if (errores.length) {
                formulario.value?.setErrors(errores)
                return
            }
            problema.value = resultado.problema
            return
        }
        guardadas.push(resultado.data)
    }
    enviando.value = false
    abierto.value = false
    if (guardadas.length) {
        emit('guardado', guardadas)
    }
}

function irAWhatsapp() {
    abierto.value = false
    emit('whatsapp')
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :title="evento?.nombre ?? plantillas[0]?.evento ?? 'Aviso'"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-xl', body: 'flex flex-col gap-4' }"
    >
        <template #description>
            <span>{{ soloLectura ? 'Solo lectura · ' : '' }}<span class="font-mono text-xs">{{ plantillas[0]?.evento }}</span></span>
        </template>
        <template #body>
            <Pestanas
                v-if="itemsPestanas.length > 1"
                v-model="pestana"
                :items="itemsPestanas"
                etiqueta="Canal del aviso"
                data-prueba="aviso-canales"
            />
            <UForm
                v-if="plantilla"
                id="form-aviso-texto"
                ref="formulario"
                :key="pestana"
                :schema="esquema"
                :state="estado"
                :disabled="soloLectura"
                class="flex flex-col gap-4"
                @submit="guardar"
            >
                <template v-if="esWhatsapp">
                    <USwitch
                        v-model="estado.activa"
                        color="success"
                        label="Activa"
                        description="Apagada, este aviso no sale por WhatsApp aunque la plantilla de Iris esté aprobada."
                        data-prueba="aviso-activa"
                    />
                    <DatoFicha
                        etiqueta="Código de la plantilla de Iris"
                        :valor="plantilla.cuerpo"
                        mono
                        data-prueba="aviso-codigo-iris"
                    />
                    <p
                        class="text-sm text-muted"
                        data-prueba="aviso-whatsapp"
                    >
                        Por WhatsApp sale la plantilla aprobada de Iris; su texto se ve en
                        <UButton
                            label="Canales › WhatsApp por Iris"
                            variant="link"
                            class="p-0 align-baseline"
                            data-prueba="ir-whatsapp"
                            @click="irAWhatsapp"
                        />.
                    </p>
                </template>
                <template v-else>
                    <USwitch
                        v-model="estado.activa"
                        color="success"
                        label="Activa"
                        :description="`Apagada, este aviso no se envía por ${pestana === 'correo' ? 'correo' : 'Telegram'}.`"
                        data-prueba="aviso-activa"
                    />
                    <UFormField
                        label="Asunto"
                        name="asunto"
                        :help="pestana === 'correo' ? undefined : 'En Telegram va como primera línea; vacío = sin ella.'"
                    >
                        <UInput
                            v-model="estado.asunto"
                            class="w-full"
                            data-prueba="aviso-asunto"
                        />
                    </UFormField>
                    <UFormField
                        label="Mensaje"
                        name="cuerpo"
                        help="Texto plano con variables {{…}}; para condicionar: {{#estado.es_suspendido}}…{{/estado.es_suspendido}}."
                        required
                    >
                        <UTextarea
                            ref="textarea"
                            v-model="estado.cuerpo"
                            :rows="6"
                            autoresize
                            :maxrows="16"
                            class="w-full font-mono"
                            data-prueba="aviso-cuerpo"
                        />
                    </UFormField>

                    <section
                        v-if="grupos.length && !soloLectura"
                        class="flex flex-col gap-2"
                        data-prueba="aviso-variables"
                    >
                        <span class="text-xs text-muted">Insertar (toca una para ponerla donde está el cursor; los montos con <code>_q</code> ya vienen en quetzales):</span>
                        <div
                            v-for="grupo in grupos"
                            :key="grupo.grupo"
                            class="flex flex-wrap items-center gap-1.5"
                        >
                            <span class="text-xs font-medium text-muted">{{ grupo.etiqueta }}</span>
                            <UTooltip
                                v-for="variable in grupo.variables"
                                :key="variable.nombre"
                                :text="`Ejemplo: ${variable.ejemplo || '(vacío)'}`"
                            >
                                <UButton
                                    :label="variable.nombre"
                                    color="neutral"
                                    variant="outline"
                                    size="xs"
                                    class="rounded-full"
                                    :aria-label="`Insertar ${variable.nombre}`"
                                    @click="insertar(variable.nombre)"
                                />
                            </UTooltip>
                        </div>
                    </section>
                    <UAlert
                        v-else-if="!evento"
                        color="neutral"
                        variant="subtle"
                        icon="i-lucide-info"
                        description="No se pudo leer el catálogo de eventos: las variables no están a la vista. La vista previa y el guardado siguen funcionando."
                    />

                    <section
                        class="flex flex-col gap-2"
                        data-prueba="aviso-vista-previa"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <h3 class="text-xs font-semibold tracking-wide text-muted uppercase">
                                Vista previa
                            </h3>
                            <UButton
                                label="Ver vista previa"
                                variant="link"
                                size="sm"
                                class="px-0"
                                :loading="cargandoPrevia"
                                :disabled="false"
                                data-prueba="aviso-ver-previa"
                                @click="verPrevia"
                            />
                        </div>
                        <ProblemaAlerta
                            v-if="problemaPrevia && !problemaPrevia.errors?.length"
                            :problema="problemaPrevia"
                            :reintentar="verPrevia"
                            :reintentando="cargandoPrevia"
                        />
                        <template v-else-if="previa">
                            <div
                                class="rounded-xl border border-dashed border-default bg-elevated/50 p-3 text-sm whitespace-pre-wrap text-default"
                                data-prueba="previa-mensaje"
                            >
                                <p
                                    v-if="pestana === 'correo' && previa.asunto"
                                    data-prueba="previa-asunto"
                                >
                                    <span class="font-semibold">Asunto:</span> {{ previa.asunto }}
                                </p>{{ previa.mensaje }}
                            </div>
                            <UAlert
                                v-if="previa.variables_desconocidas.length"
                                color="warning"
                                variant="subtle"
                                icon="i-lucide-triangle-alert"
                                title="Variables que este aviso no trae (salen vacías)"
                                :description="previa.variables_desconocidas.join(', ')"
                                data-prueba="previa-desconocidas"
                            />
                        </template>
                        <p class="text-xs text-muted">
                            Con datos de ejemplo. Si una variable no existe en este aviso, sale vacía y se avisa aquí.
                        </p>
                    </section>
                    <p
                        v-if="canales.includes('whatsapp')"
                        class="text-sm text-muted"
                    >
                        Por WhatsApp sale la plantilla aprobada de Iris; su texto se ve en
                        <UButton
                            label="Canales › WhatsApp por Iris"
                            variant="link"
                            class="p-0 align-baseline"
                            @click="irAWhatsapp"
                        />.
                    </p>
                </template>

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    data-prueba="aviso-error"
                />
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="soloLectura ? 'Cerrar' : 'Cancelar'"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    v-if="!soloLectura"
                    type="submit"
                    form="form-aviso-texto"
                    label="Guardar"
                    icon="i-lucide-save"
                    :loading="enviando"
                    data-prueba="aviso-guardar"
                />
            </div>
        </template>
    </USlideover>
</template>
