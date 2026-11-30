<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Nueva caja (tableros B11NuevaCaja y B11NuevaCajaMovil, aprobados por el PM el 30 nov 2026):
 * panel lateral con nombre, empresa, «¿Para qué es?» (Cobros / Caja chica), «¿Da factura?», el
 * fondo (el de la empresa, de Ajustes › Cajas y efectivo, o uno propio), el cajero (cobros,
 * opcional) o el encargado (caja chica, obligatorio: decisión 6) y quiénes la usan. `POST /cajas`
 * (`cajas.crear`): 409 `caja_duplicada` en el nombre; 422 en su campo. El tipo, la empresa y el
 * fondo no se cambian después (la API no los edita).
 */
const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [caja: Caja]
}>()

const { puede } = usePermisos()
const { empresas, empresaId } = useEmpresaActiva()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaNuevaCaja>({ nombre: '', empresa_id: null, tipo: 'cobros', fiscal: true, fondo_propio: false, fondo_fijo: '', cajero_id: null, solo_algunos: false, usuarios: [] })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

const chica = computed(() => estado.tipo === 'gastos')
const itemsEmpresa = computed(() => empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id })))
const nombreEmpresa = computed(() => empresas.value.find(e => e.id === estado.empresa_id)?.nombre_comercial ?? 'La empresa')
const empresa = computed<number | undefined>({
    get: () => estado.empresa_id ?? undefined,
    set: (valor) => {
        estado.empresa_id = valor ?? null
    },
})

/* Fondo de la empresa (Ajustes › Cajas y efectivo) para el texto de la opción. */
const ajustes = shallowRef<AjustesCajas | null>(null)
async function cargarAjustes() {
    ajustes.value = null
    if (!puede('cajas.ver')) {
        return
    }
    const resultado = await useAjustesCajas().ver(estado.empresa_id)
    ajustes.value = resultado.ok ? resultado.data : null
}
const fondoEmpresa = computed(() => {
    if (!ajustes.value) {
        return null
    }
    return formatearQuetzales(chica.value ? ajustes.value.fondo_caja_chica : ajustes.value.fondo_cobros)
})

/* FEL obligatoria: el aviso de la caja sin factura. */
const felObligatoria = ref(false)
async function cargarFel() {
    felObligatoria.value = false
    if (!puede('fel.ver') || estado.empresa_id === null) {
        return
    }
    const resultado = await useFel().configuracion(estado.empresa_id)
    felObligatoria.value = resultado.ok && resultado.data.modo === 'obligatoria'
}

/* Personas: de Usuarios si se puede leer. */
const usuarios = shallowRef<UsuarioPanel[]>([])
const problemaUsuarios = ref<Problem | null>(null)
const cargandoUsuarios = ref(false)
async function cargarUsuarios() {
    if (!puede('usuarios.ver')) {
        return
    }
    cargandoUsuarios.value = true
    const resultado = await useUsuarios().listar()
    cargandoUsuarios.value = false
    usuarios.value = resultado.ok ? resultado.data.data : []
    problemaUsuarios.value = resultado.ok ? null : resultado.problema
}
const itemsPersona = computed(() => usuarios.value
    .filter(u => u.activo && (estado.empresa_id === null || u.alcance_global || (u.empresas ?? []).includes(estado.empresa_id)))
    .map(u => ({ label: u.nombre, description: u.email, value: u.id })))
const cajero = computed<number | undefined>({
    get: () => estado.cajero_id ?? undefined,
    set: (valor) => {
        estado.cajero_id = valor ?? null
    },
})

const tipo = computed<'cobros' | 'gastos'>({
    get: () => estado.tipo,
    set: (valor) => {
        estado.tipo = valor
    },
})
const factura = computed<'con' | 'sin'>({
    get: () => (estado.fiscal ? 'con' : 'sin'),
    set: (valor) => {
        estado.fiscal = valor === 'con'
        // Decisión 10: sin factura se sugiere «Solo estas personas» con quien la tiene a cargo.
        if (!estado.fiscal && !estado.solo_algunos) {
            estado.solo_algunos = true
            estado.usuarios = estado.cajero_id ? [estado.cajero_id] : []
        }
    },
})
const fondo = computed<'empresa' | 'propio'>({
    get: () => (estado.fondo_propio ? 'propio' : 'empresa'),
    set: (valor) => {
        estado.fondo_propio = valor === 'propio'
    },
})
const quienes = computed<'todos' | 'algunos'>({
    get: () => (estado.solo_algunos ? 'algunos' : 'todos'),
    set: (valor) => {
        estado.solo_algunos = valor === 'algunos'
        if (estado.solo_algunos && !estado.usuarios.length && estado.cajero_id) {
            estado.usuarios = [estado.cajero_id]
        }
    },
})

watch(() => estado.empresa_id, () => {
    void cargarAjustes()
    void cargarFel()
})

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(estado, { nombre: '', tipo: 'cobros', fiscal: true, fondo_propio: false, fondo_fijo: '', cajero_id: null, solo_algunos: false, usuarios: [] })
        estado.empresa_id = empresaId.value ?? (empresas.value.length === 1 ? empresas.value[0]?.id ?? null : null)
        problema.value = null
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
        void cargarUsuarios()
        void cargarAjustes()
        void cargarFel()
    }
}, { immediate: true })

async function enviar(evento: FormSubmitEvent<SalidaNuevaCaja>) {
    enviando.value = true
    problema.value = null
    const resultado = await useCajas().crear(cuerpoNuevaCaja(evento.data), clave)
    enviando.value = false
    if (resultado.ok) {
        abierto.value = false
        emit('hecho', resultado.data)
        return
    }
    problema.value = resultado.problema
    const { status } = resultado.problema
    if (status >= 400 && status < 500 && status !== 409) {
        clave = nuevaClaveIdempotencia()
    }
    if (codigoProblema(resultado.problema) === 'caja_duplicada') {
        clave = nuevaClaveIdempotencia()
        formulario.value?.setErrors([{ name: 'nombre', message: 'Esta empresa ya tiene una caja con ese nombre.' }])
    }
    else if (status === 422) {
        formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
    }
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[37.5rem] sm:m-4 sm:rounded-[1.375rem] sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                texto="Nueva caja"
                icono="i-lucide-plus"
            />
        </template>
        <template #description>
            <span class="ps-13">Una caja es de una sola empresa</span>
        </template>
        <template #body>
            <UForm
                id="form-crear-caja"
                ref="formulario"
                :schema="esquemaNuevaCaja"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-5"
                @submit="enviar"
            >
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Nombre"
                        name="nombre"
                        required
                        help="Único en la empresa"
                    >
                        <UInput
                            v-model="estado.nombre"
                            autocomplete="off"
                            autofocus
                            class="w-full"
                            data-prueba="nueva-caja-nombre"
                        />
                    </UFormField>
                    <UFormField
                        label="Empresa"
                        name="empresa_id"
                        required
                    >
                        <USelect
                            v-model="empresa"
                            :items="itemsEmpresa"
                            icon="i-lucide-building"
                            placeholder="Elige la empresa"
                            class="w-full"
                            data-prueba="nueva-caja-empresa"
                        />
                    </UFormField>
                </div>

                <URadioGroup
                    v-model="tipo"
                    legend="¿Para qué es?"
                    variant="card"
                    orientation="horizontal"
                    :items="[
                        { value: 'cobros', label: 'Cobros', description: 'Recibe pagos de clientes. Abre turno, cierra y entrega el efectivo.' },
                        { value: 'gastos', label: 'Caja chica', description: 'Para gastos pequeños. Fondo fijo que se repone por lo gastado.' },
                    ]"
                    :ui="{ fieldset: 'grid grid-cols-1 gap-2.5 sm:grid-cols-2', legend: 'mb-2 text-sm font-semibold text-highlighted', label: 'font-semibold' }"
                    data-prueba="nueva-caja-tipo"
                />

                <div class="flex flex-col gap-2">
                    <URadioGroup
                        v-model="factura"
                        legend="¿Da factura?"
                        variant="card"
                        orientation="horizontal"
                        :items="[
                            { value: 'con', label: 'Con factura', description: 'Lo normal: lo que entra o sale va a la contabilidad fiscal.' },
                            { value: 'sin', label: 'Sin factura', description: 'Fuera de la SAT: cobros con recibo, gastos sin factura.' },
                        ]"
                        :ui="{ fieldset: 'grid grid-cols-1 gap-2.5 sm:grid-cols-2', legend: 'mb-2 text-sm font-semibold text-highlighted', label: 'font-semibold' }"
                        data-prueba="nueva-caja-factura"
                    />
                    <UAlert
                        v-if="!estado.fiscal"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-triangle-alert"
                        data-prueba="nueva-caja-aviso"
                    >
                        <template #description>
                            <template v-if="felObligatoria">
                                {{ nombreEmpresa }} tiene la factura electrónica obligatoria.
                            </template>
                            Lo de esta caja <strong>no va a la SAT</strong>: {{ chica ? 'solo paga gastos sin factura; una compra con factura sale de otra caja o del banco.' : 'sus cobros entregan un recibo.' }}
                        </template>
                    </UAlert>
                </div>

                <UFormField
                    name="fondo_fijo"
                    :label="chica ? 'Fondo fijo' : 'Fondo de cambio'"
                >
                    <URadioGroup
                        v-model="fondo"
                        variant="card"
                        :items="[
                            { value: 'empresa', label: fondoEmpresa ? `El de la empresa · ${fondoEmpresa}` : 'El de la empresa', description: 'Ajustes › Cajas y efectivo' },
                            { value: 'propio', label: 'Uno propio', description: 'Solo para esta caja' },
                        ]"
                        :ui="{ fieldset: 'flex flex-col gap-2', label: 'font-semibold' }"
                        data-prueba="nueva-caja-fondo"
                    />
                    <UInput
                        v-if="estado.fondo_propio"
                        v-model="estado.fondo_fijo"
                        inputmode="decimal"
                        placeholder="500.00"
                        class="mt-2 w-40"
                        aria-label="Fondo propio"
                        data-prueba="nueva-caja-fondo-propio"
                    >
                        <template #leading>
                            <span class="text-sm text-muted">Q</span>
                        </template>
                    </UInput>
                </UFormField>

                <UFormField
                    :label="chica ? 'Encargado' : 'Cajero asignado'"
                    name="cajero_id"
                    :required="chica"
                    :help="chica ? 'Responde por el efectivo y los comprobantes de la caja chica.' : 'Opcional: el efectivo queda a nombre de quien abre cada turno.'"
                >
                    <USelectMenu
                        v-model="cajero"
                        :items="itemsPersona"
                        value-key="value"
                        :loading="cargandoUsuarios"
                        icon="i-lucide-user"
                        :placeholder="chica ? 'Elige al encargado' : 'Sin cajero asignado'"
                        :clear="!chica"
                        :disabled="!puede('usuarios.ver')"
                        class="w-full"
                        data-prueba="nueva-caja-cajero"
                    />
                </UFormField>
                <ProblemaAlerta
                    v-if="problemaUsuarios"
                    :problema="problemaUsuarios"
                    :reintentar="cargarUsuarios"
                    :reintentando="cargandoUsuarios"
                />

                <UFormField name="usuarios">
                    <URadioGroup
                        v-model="quienes"
                        legend="Quiénes pueden usarla"
                        variant="card"
                        :items="[
                            { value: 'todos', label: 'Todos los que tienen permiso de caja', description: 'Como las demás cajas' },
                            { value: 'algunos', label: 'Solo estas personas', description: 'Solo ellas la ven y la usan' },
                        ]"
                        :ui="{ fieldset: 'flex flex-col gap-2', legend: 'mb-2 text-sm font-semibold text-highlighted', label: 'font-semibold' }"
                        data-prueba="nueva-caja-quienes"
                    />
                    <USelectMenu
                        v-if="estado.solo_algunos"
                        v-model="estado.usuarios"
                        :items="itemsPersona"
                        value-key="value"
                        multiple
                        :loading="cargandoUsuarios"
                        icon="i-lucide-users"
                        placeholder="Elegir"
                        :disabled="!puede('usuarios.ver')"
                        class="mt-2 w-full"
                        data-prueba="nueva-caja-personas"
                    />
                </UFormField>

                <p class="text-xs text-muted">
                    Al crearla, Argos le abre su cuenta en el libro (Caja · 1.1.01.NN). El tipo, la empresa y el fondo no se cambian después.
                </p>

                <ProblemaAlerta
                    v-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />
            </UForm>
        </template>
        <template #footer>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                type="submit"
                form="form-crear-caja"
                label="Crear caja"
                icon="i-lucide-check"
                :loading="enviando"
                class="glow-brand"
                data-prueba="crear-caja"
            />
        </template>
    </USlideover>
</template>
