<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import * as z from 'zod'

/**
 * «¿A qué cuenta va …?» (tablero `CuentasIngreso`, estados `cambiar`, `crear` y `e422`; aprobado
 * por el PM el 16 dic 2026): «Usar la de siempre» u «Otra cuenta» con un buscador de las cuentas
 * permitidas (las del plan de cuentas y las de la empresa por separado) y, si no está, «Crear una
 * subcuenta en 4.1» en la misma ventana (`POST /libro/cuentas`, `libro.crear_cuenta`) que se usa
 * al guardar. Nivel 0 de confirmación: se guarda y la isla ofrece «Deshacer» (lo hace la página).
 *
 * El 422 de la cuenta (inactiva, no permitida, de otra empresa) se ve arriba y en el campo; el 409
 * de versión cierra la ventana y la página lo dice en la isla con «Volver a cargar».
 */
export interface DestinoCuentaIngreso {
    /** `internet`, `cable`… en un combo; `unico` en lo demás. */
    id: string
    etiqueta: string
    /** La que usa si no tiene propia (en «La de siempre», la de fábrica). */
    laDeSiempre: Pick<CuentaIngreso, 'codigo' | 'nombre'>
    /** La propia (null = sigue la de siempre). */
    actual: CuentaIngreso | null
}

const props = withDefaults(defineProps<{
    titulo: string
    /** «Internet · 388 servicios · en Redes del Valle». */
    detalle?: string
    ambito: AmbitoIngreso
    destinos: DestinoCuentaIngreso[]
    empresaId: number
    empresaNombre: string
    /** «Solo para este plan» / «Para los 3 planes elegidos». */
    alcance: string
    /** Abre directo en «Otra cuenta» (varios planes: «Cambiar cuenta»). */
    otraCuenta?: boolean
    guardar: (destino: string, cuenta: CuentaIngreso | null, claveIdempotencia: string) => Promise<Resultado<unknown>>
}>(), {
    detalle: undefined,
    otraCuenta: false,
})

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [destino: string, cuenta: CuentaIngreso | null]
    conflicto: [problema: Problem]
}>()

const { puede } = usePermisos()

type Modo = 'siempre' | 'otra'
const destinoId = ref('')
const modo = ref<Modo>('siempre')
const elegida = ref<CuentaIngreso | null>(null)
const busqueda = ref('')
const creando = ref(false)
const estado = reactive<{ nombre: string }>({ nombre: '' })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const errorCampo = ref<string | null>(null)
const inactivas = ref(new Set<number>())
let claveIdempotencia = nuevaClaveIdempotencia()
let claveCrear = nuevaClaveIdempotencia()

const destino = computed(() => props.destinos.find(d => d.id === destinoId.value) ?? props.destinos[0])
const enDefecto = computed(() => props.ambito === 'defecto')

/* Cuentas permitidas (selector) y, del plan de cuentas, de quién es cada una y el grupo 4.1. */
const permitidas = shallowRef<CuentaIngreso[] | null>(null)
const problemaLista = ref<Problem | null>(null)
const cargandoLista = ref(false)
const empresaDeCuenta = shallowRef(new Map<number, number | null>())
const inactivasLibro = shallowRef(new Set<number>())
const grupoId = ref<number | null>(null)
const grupoNombre = ref('Ingresos de operación')

async function cargarLista() {
    cargandoLista.value = true
    problemaLista.value = null
    const [lista, libro] = await Promise.all([
        useCuentasIngreso().cuentas(props.empresaId),
        useLibro().cuentas(),
    ])
    cargandoLista.value = false
    permitidas.value = lista.ok ? lista.data : null
    problemaLista.value = lista.ok ? null : lista.problema
    if (libro.ok) {
        empresaDeCuenta.value = new Map(libro.data.map(c => [c.id, c.empresa_id ?? null]))
        inactivasLibro.value = new Set(libro.data.filter(c => !c.activa).map(c => c.id))
        const grupo = libro.data.find(c => c.codigo === GRUPO_SUBCUENTAS_INGRESO)
        grupoId.value = grupo?.id ?? null
        if (grupo) {
            grupoNombre.value = grupo.nombre
        }
    }
}

function reiniciar() {
    destinoId.value = props.destinos[0]?.id ?? ''
    const actual = destino.value?.actual ?? null
    modo.value = actual || props.otraCuenta ? 'otra' : 'siempre'
    elegida.value = actual
    busqueda.value = ''
    creando.value = false
    estado.nombre = ''
    problema.value = null
    errorCampo.value = null
    inactivas.value = new Set()
    claveIdempotencia = nuevaClaveIdempotencia()
    claveCrear = nuevaClaveIdempotencia()
}

watch(abierto, (valor) => {
    if (valor) {
        reiniciar()
        void cargarLista()
    }
}, { immediate: true })

watch(destinoId, () => {
    const actual = destino.value?.actual ?? null
    modo.value = actual ? 'otra' : 'siempre'
    elegida.value = actual
    problema.value = null
    errorCampo.value = null
})

watch([modo, elegida], () => {
    errorCampo.value = null
})

const opcionesModo = computed(() => {
    const deSiempre = destino.value?.laDeSiempre
    return [
        {
            value: 'siempre',
            label: enDefecto.value ? 'Volver a la de fábrica' : 'Usar la de siempre',
            description: enDefecto.value
                ? `${textoCuenta(deSiempre)}. La que trae Argos para este tipo de cobro.`
                : `${textoCuenta(deSiempre)}. Si alguien cambia la de siempre, ${props.alcance.startsWith('Para') ? 'la siguen' : 'la sigue'}.`,
        },
        {
            value: 'otra',
            label: 'Otra cuenta',
            description: `${props.alcance}, en esta empresa.`,
        },
    ]
})

const pestanasDestino = computed<PestanaItem[]>(() => props.destinos.map(d => ({ label: d.etiqueta, value: d.id })))

const esInactiva = (cuenta: CuentaIngreso | null) => cuenta !== null && (inactivas.value.has(cuenta.id) || inactivasLibro.value.has(cuenta.id))

/** La elegida no está entre las permitidas (inactiva o del sistema): se ve aparte con su aviso. */
const elegidaFuera = computed(() => {
    const cuenta = elegida.value
    return cuenta !== null && permitidas.value !== null && !permitidas.value.some(c => c.id === cuenta.id)
})

const grupos = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => {
    const lista = permitidas.value ?? []
    const item = (cuenta: CuentaIngreso): CommandPaletteItem => ({
        id: cuenta.id,
        label: cuenta.nombre,
        prefix: cuenta.codigo,
        active: elegida.value?.id === cuenta.id,
        onSelect: () => {
            elegida.value = cuenta
        },
    })
    const comunes = lista.filter(c => (empresaDeCuenta.value.get(c.id) ?? null) === null)
    const propias = lista.filter(c => (empresaDeCuenta.value.get(c.id) ?? null) !== null)
    return [
        { id: 'comunes', label: 'Del plan de cuentas', items: comunes.map(item) },
        { id: 'empresa', label: `De ${props.empresaNombre}`, items: propias.map(item) },
    ].filter(g => g.items.length)
})

const puedeCrear = computed(() => puede('libro.crear_cuenta') && grupoId.value !== null)

function abrirCrear() {
    creando.value = true
    estado.nombre = busqueda.value.trim()
}

/** Espejo de `crearCuentaValidator` (3 a 120); sin crear, el nombre no se valida. */
const esquema = computed(() => z.object({
    nombre: creando.value ? z.string().trim().min(3, 'Mínimo 3 letras').max(120, 'Máximo 120 caracteres') : z.string(),
}))

const resumen = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Desde', valor: 'La próxima factura que se emita' },
    { etiqueta: 'Lo ya facturado', valor: 'No cambia' },
    { etiqueta: 'Empresa', valor: `Solo ${props.empresaNombre}` },
])

function mostrarError(error: Problem, codigo: string | null) {
    if (esConflictoVersion(error)) {
        abierto.value = false
        emit('conflicto', error)
        return
    }
    problema.value = error
    if (errorEnCampoCuenta(error)) {
        if (codigoProblema(error) === 'cuenta_inactiva' && elegida.value) {
            inactivas.value = new Set([...inactivas.value, elegida.value.id])
        }
        errorCampo.value = mensajeErrorCuenta(error, codigo)
    }
}

async function crearYUsar(): Promise<CuentaIngreso | null> {
    if (grupoId.value === null) {
        return null
    }
    const creada = await useLibro().crearCuenta({ padre_id: grupoId.value, nombre: estado.nombre.trim(), empresa_id: props.empresaId }, claveCrear)
    if (!creada.ok) {
        problema.value = creada.problema
        return null
    }
    const cuenta: CuentaIngreso = { id: creada.data.id, codigo: creada.data.codigo, nombre: creada.data.nombre }
    permitidas.value = [...(permitidas.value ?? []), cuenta]
    empresaDeCuenta.value = new Map([...empresaDeCuenta.value, [cuenta.id, props.empresaId]])
    creando.value = false
    elegida.value = cuenta
    return cuenta
}

async function enviar() {
    if (enviando.value || !destino.value) {
        return
    }
    problema.value = null
    errorCampo.value = null
    enviando.value = true
    let cuenta: CuentaIngreso | null = null
    if (modo.value === 'otra') {
        cuenta = creando.value ? await crearYUsar() : elegida.value
        if (!cuenta) {
            enviando.value = false
            if (!problema.value) {
                errorCampo.value = 'Elige una cuenta o crea una subcuenta.'
            }
            return
        }
    }
    const actual = destino.value.actual
    if ((cuenta?.id ?? null) === (actual?.id ?? null)) {
        enviando.value = false
        abierto.value = false
        return
    }
    const resultado = await props.guardar(destino.value.id, cuenta, claveIdempotencia)
    enviando.value = false
    if (resultado.ok) {
        abierto.value = false
        emit('hecho', destino.value.id, cuenta)
        return
    }
    claveIdempotencia = nuevaClaveIdempotencia()
    mostrarError(resultado.problema, cuenta?.codigo ?? null)
}

const idFormulario = useId()
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="titulo"
        :description="detalle ?? 'Elige a qué cuenta del libro va lo que se cobra.'"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-xl', description: detalle ? '' : 'sr-only' }"
        data-prueba="modal-cuenta-ingreso"
    >
        <template #title>
            <ModalTitulo
                :texto="titulo"
                icono="i-lucide-network"
            />
        </template>
        <template #body>
            <UForm
                :id="idFormulario"
                :schema="esquema"
                :state="estado"
                class="flex flex-col gap-3"
                @submit="enviar"
            >
                <UAlert
                    v-if="problema"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-x"
                    :title="`No se guardó. ${mensajeErrorCuenta(problema, elegida?.codigo ?? null)}`"
                    class="border-s-4 border-error"
                    data-prueba="error-cuenta-ingreso"
                />

                <Pestanas
                    v-if="destinos.length > 1"
                    v-model="destinoId"
                    :items="pestanasDestino"
                    etiqueta="Parte del combo"
                    data-prueba="destino-cuenta"
                />

                <URadioGroup
                    v-model="modo"
                    :items="opcionesModo"
                    variant="card"
                    class="w-full"
                    :ui="{ fieldset: 'grid gap-3', label: 'font-semibold' }"
                    data-prueba="modo-cuenta"
                />

                <template v-if="modo === 'otra'">
                    <div
                        v-if="elegidaFuera && elegida"
                        class="flex flex-col gap-1"
                        data-prueba="cuenta-elegida"
                    >
                        <div
                            class="flex items-center gap-2 rounded-lg px-3 py-2.5 ring"
                            :class="errorCampo ? 'ring-error' : 'ring-default'"
                        >
                            <span class="font-medium tabular-nums">{{ elegida.codigo }}</span>
                            <span class="min-w-0 flex-1 truncate">{{ elegida.nombre }}</span>
                            <UBadge
                                v-if="esInactiva(elegida)"
                                label="Inactiva"
                                icon="i-lucide-circle-off"
                                color="neutral"
                                variant="subtle"
                                size="sm"
                            />
                        </div>
                    </div>

                    <ProblemaAlerta
                        v-if="problemaLista"
                        :problema="problemaLista"
                        :reintentar="cargarLista"
                        :reintentando="cargandoLista"
                    />
                    <USkeleton
                        v-else-if="!permitidas"
                        class="h-40"
                    />
                    <div
                        v-else
                        class="overflow-hidden rounded-lg ring ring-default"
                        data-prueba="selector-cuentas"
                    >
                        <UCommandPalette
                            v-model:search-term="busqueda"
                            :groups="grupos"
                            :fuse="{ fuseOptions: { keys: ['label', 'prefix'] } }"
                            placeholder="Buscar por código o nombre…"
                            :close="false"
                            class="max-h-72"
                            :ui="{ itemLabelPrefix: 'w-12 shrink-0 tabular-nums text-muted', itemLabelBase: 'text-default', empty: 'py-3 text-start px-3 text-sm text-muted' }"
                        >
                            <template #item-trailing="{ item }">
                                <UIcon
                                    v-if="item.id === elegida?.id"
                                    name="i-lucide-check"
                                    class="size-4 text-primary"
                                    aria-label="Elegida"
                                />
                            </template>
                            <template #empty>
                                No hay una cuenta de ingreso con ese nombre.
                            </template>
                        </UCommandPalette>
                        <UButton
                            v-if="puedeCrear && !creando"
                            :label="`Crear una subcuenta en ${GRUPO_SUBCUENTAS_INGRESO} · ${grupoNombre}`"
                            icon="i-lucide-plus"
                            variant="link"
                            class="w-full border-t border-default px-3 py-2.5"
                            data-prueba="abrir-crear-subcuenta"
                            @click="abrirCrear"
                        />
                    </div>
                    <p
                        v-if="errorCampo"
                        class="flex items-center gap-1.5 text-sm text-error"
                        data-prueba="error-campo-cuenta"
                    >
                        <UIcon
                            name="i-lucide-triangle-alert"
                            class="size-4 shrink-0"
                        />
                        {{ errorCampo }}
                    </p>

                    <div
                        v-if="creando"
                        class="flex flex-col gap-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3"
                        data-prueba="crear-subcuenta"
                    >
                        <p class="flex items-center gap-2 font-semibold text-highlighted">
                            <UIcon
                                name="i-lucide-plus"
                                class="size-4"
                            />
                            Nueva subcuenta
                        </p>
                        <UFormField label="Grupo">
                            <div class="flex items-center gap-2 rounded-lg border border-dashed border-default px-3 py-2 text-sm">
                                <UIcon
                                    name="i-lucide-network"
                                    class="size-4 text-muted"
                                />
                                {{ GRUPO_SUBCUENTAS_INGRESO }} · {{ grupoNombre }}
                            </div>
                        </UFormField>
                        <UFormField
                            label="Nombre"
                            name="nombre"
                            required
                            help="Mínimo 3 letras."
                        >
                            <UInput
                                v-model="estado.nombre"
                                autofocus
                                class="w-full"
                                placeholder="Ej.: Ingresos por instalación"
                                data-prueba="nombre-subcuenta"
                            />
                        </UFormField>
                        <p class="text-xs text-muted">
                            Se crea con el siguiente número libre de {{ GRUPO_SUBCUENTAS_INGRESO }} y solo la ve {{ empresaNombre }}. Queda en el plan de cuentas como cualquier subcuenta.
                        </p>
                        <UButton
                            label="Mejor elegir una existente"
                            color="neutral"
                            variant="link"
                            size="sm"
                            class="self-start px-0"
                            @click="creando = false"
                        />
                    </div>
                </template>

                <ConfirmacionResumen :filas="resumen" />
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    :form="idFormulario"
                    :label="modo === 'otra' && creando ? 'Crear y usar' : 'Guardar'"
                    :icon="modo === 'otra' && creando ? 'i-lucide-plus' : 'i-lucide-save'"
                    :loading="enviando"
                    class="glow-brand"
                    data-prueba="guardar-cuenta-ingreso"
                />
            </div>
        </template>
    </UModal>
</template>
