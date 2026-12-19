<script setup lang="ts">
import type { SelectItem } from '@nuxt/ui'

/**
 * Búsqueda avanzada de clientes (tablero `Busqueda1216Avanzada`, aprobado por el PM el 16 dic):
 * panel lateral con la lista detrás, por secciones Dónde, Servicio, Cuenta, Contacto y datos y
 * Empresa. Todos los criterios se cumplen a la vez (Y); dentro de uno, varias opciones valen como
 * «o». Arriba, los chips de lo elegido; cada sección dice cuántos tiene puestos; el botón dice
 * cuántos clientes va a mostrar antes de aplicar (`GET /clientes/contar`). En el teléfono es la
 * hoja de filtros a pantalla completa con «Ver N clientes» fijo abajo.
 *
 * Se trabaja sobre una copia: nada cambia en la lista hasta «Ver N clientes».
 */
interface Opcion {
    id: number
    nombre: string
}

const props = withDefaults(defineProps<{
    filtros: EstadoFiltrosClientes
    nombres: NombresCriterios
    zonas?: Opcion[]
    routers?: Opcion[]
    planes?: Opcion[]
    empresas?: Opcion[]
    campos?: { clave: string, etiqueta: string }[]
    puedeGuardar?: boolean
}>(), {
    zonas: () => [],
    routers: () => [],
    planes: () => [],
    empresas: () => [],
    campos: () => [],
    puedeGuardar: false,
})

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    aplicar: [filtros: EstadoFiltrosClientes]
    guardar: [filtros: EstadoFiltrosClientes]
}>()

const { puede } = usePermisos()
const clientesApi = useClientes()

/** Saldo y antigüedad piden `clientes.estado_cuenta`; «paga con», `pagos.ver` (403 sin ellos). */
const verCuenta = computed(() => puede('clientes.estado_cuenta'))
const verMetodos = computed(() => puede('pagos.ver'))

const TODOS = 'todos'
const borrador = reactive<EstadoFiltrosClientes>(clonarFiltrosClientes(props.filtros))

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(borrador, clonarFiltrosClientes(props.filtros))
    }
})

const criterios = computed(() => criteriosClientes(borrador, props.nombres))

/** Cuántos criterios tiene puestos cada sección (el número junto a su título). */
const porSeccion = computed(() => {
    const claves = new Set(criterios.value.map(c => c.clave))
    const cuenta = (lista: string[]) => lista.filter(c => claves.has(c)).length
    return {
        donde: cuenta(['direccion', 'zonas', 'router']),
        servicio: cuenta(['estados', 'tipos', 'plan', 'alta']),
        cuenta: cuenta(['saldo', 'deuda_dias', 'deuda', 'promesa', 'metodos']),
        contacto: cuenta(['correo', 'telefono', 'cliente_desde', 'campo', 'nit_invalido', 'duplicados']),
        empresa: cuenta(['empresas']),
    }
})

const MONTO = /^\d{1,12}(\.\d{1,2})?$/
const errorSaldo = computed(() => {
    const min = borrador.saldoMin.trim()
    const max = borrador.saldoMax.trim()
    if ((min && !MONTO.test(min)) || (max && !MONTO.test(max))) {
        return 'Escribe el monto en quetzales, con hasta dos decimales (ej. 300 o 300.50)'
    }
    if (min && max && Number(min) > Number(max)) {
        return '«Desde» no puede ser mayor que «Hasta»'
    }
    return null
})
const errorDireccion = computed(() => (borrador.direccion.trim().length === 1 ? 'Escribe al menos 2 letras' : null))
const errorFechas = computed(() => {
    if (borrador.altaDesde && borrador.altaHasta && borrador.altaDesde > borrador.altaHasta) {
        return 'alta'
    }
    if (borrador.clienteDesde && borrador.clienteHasta && borrador.clienteDesde > borrador.clienteHasta) {
        return 'cliente'
    }
    return null
})
const valido = computed(() => !errorSaldo.value && !errorDireccion.value && !errorFechas.value)

/* «Ver N clientes»: el conteo real con los criterios del borrador; mientras cuenta, sin número. */
const total = ref<number | null>(null)
const contando = ref(false)
const errorConteo = ref(false)
let pedido = 0
let espera: ReturnType<typeof setTimeout> | undefined

async function contar() {
    const actual = ++pedido
    contando.value = true
    const resultado = await clientesApi.contar(filtrosApiClientes(borrador))
    if (actual !== pedido) {
        return
    }
    contando.value = false
    errorConteo.value = !resultado.ok
    total.value = resultado.ok ? resultado.data : null
}

watch([abierto, () => JSON.stringify(borrador)], () => {
    clearTimeout(espera)
    if (!abierto.value || !valido.value) {
        return
    }
    contando.value = true
    espera = setTimeout(() => void contar(), 300)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(espera))

const textoVer = computed(() => {
    if (contando.value || total.value === null) {
        return 'Ver clientes'
    }
    return total.value === 1 ? 'Ver 1 cliente' : `Ver ${total.value.toLocaleString('en-US')} clientes`
})

function opciones(etiqueta: string, filas: Opcion[]): SelectItem[] {
    return [{ label: etiqueta, value: TODOS }, ...filas.map(f => ({ label: f.nombre, value: String(f.id) }))]
}

function puenteId(clave: 'routerId' | 'planId') {
    return computed({
        get: () => (borrador[clave] === null ? TODOS : String(borrador[clave])),
        set: (valor: string) => {
            borrador[clave] = valor === TODOS ? null : Number(valor)
        },
    })
}

const routerElegido = puenteId('routerId')
const planElegido = puenteId('planId')
const itemsZona = computed(() => props.zonas.map(z => ({ label: z.nombre, value: z.id })))
const itemsCampo = computed<SelectItem[]>(() => [{ label: 'Ninguno', value: TODOS }, ...props.campos.map(c => ({ label: c.etiqueta, value: c.clave }))])
const campoElegido = computed({
    get: () => borrador.campo || TODOS,
    set: (valor: string) => {
        borrador.campo = valor === TODOS ? '' : valor
        if (!borrador.campo) {
            borrador.campoValor = ''
        }
    },
})

function alternar<T>(lista: T[], valor: T): T[] {
    return lista.includes(valor) ? lista.filter(v => v !== valor) : [...lista, valor]
}

const ESTADOS_PANEL: { estado: EstadoServicio, etiqueta: string, punto: string }[] = [
    { estado: 'activo', etiqueta: 'Activo', punto: 'bg-success' },
    { estado: 'limitado', etiqueta: 'Limitado', punto: 'bg-warning' },
    { estado: 'suspendido', etiqueta: 'Suspendido', punto: 'bg-error' },
    { estado: 'retirado', etiqueta: 'Retirado', punto: 'bg-(--ui-text-dimmed)' },
    { estado: 'pendiente_instalacion', etiqueta: 'Por instalar', punto: 'bg-info' },
]

const LUGARES: { valor: LugarDireccion, etiqueta: string }[] = [
    { valor: 'cliente', etiqueta: 'Cliente' },
    { valor: 'servicio', etiqueta: 'Servicio' },
    { valor: 'ambas', etiqueta: 'Las dos' },
]

const TRES: { valor: boolean | null, etiqueta: string }[] = [
    { valor: null, etiqueta: 'Da igual' },
    { valor: true, etiqueta: 'Sí' },
    { valor: false, etiqueta: 'No' },
]

/** «Con deuda» y «Al día» son las mismas pestañas de la lista. */
const vencidas = computed<Vencidas>({
    get: () => (borrador.conDeuda ? 'con' : borrador.alDia ? 'sin' : 'igual'),
    set: (valor) => {
        borrador.conDeuda = valor === 'con'
        borrador.alDia = valor === 'sin'
    },
})

type Vencidas = 'igual' | 'con' | 'sin'
const VENCIDAS: { valor: Vencidas, etiqueta: string }[] = [
    { valor: 'igual', etiqueta: 'Da igual' },
    { valor: 'con', etiqueta: 'Con deuda' },
    { valor: 'sin', etiqueta: 'Al día' },
]
const CORREO: { valor: boolean | null, etiqueta: string }[] = [
    { valor: null, etiqueta: 'Da igual' },
    { valor: true, etiqueta: 'Con correo' },
    { valor: false, etiqueta: 'Sin correo' },
]
const TELEFONO: { valor: boolean | null, etiqueta: string }[] = [
    { valor: null, etiqueta: 'Da igual' },
    { valor: true, etiqueta: 'Con teléfono' },
    { valor: false, etiqueta: 'Sin teléfono' },
]

const tramos = computed(() => tramosDeudaElegidos(borrador))

function elegirTramo(clave: string | null) {
    const nuevos = clave === null ? [] : alternar(tramos.value, clave)
    const rangoNuevo = rangoDeTramos(TRAMOS_DEUDA.map(t => t.clave).filter(c => nuevos.includes(c)))
    borrador.deudaDiasMin = rangoNuevo.min
    borrador.deudaDiasMax = rangoNuevo.max
}

function quitar(criterio: CriterioCliente) {
    criterio.quitar(borrador)
}

function limpiar() {
    Object.assign(borrador, { ...filtrosClientesVacios(), q: borrador.q })
}

function aplicar() {
    if (!valido.value) {
        return
    }
    emit('aplicar', clonarFiltrosClientes(borrador))
    abierto.value = false
}

function guardar() {
    if (valido.value) {
        emit('guardar', clonarFiltrosClientes(borrador))
    }
}

const claseFila = 'grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-4'
const claseEtiqueta = 'text-sm font-medium text-default'
</script>

<template>
    <USlideover
        v-model:open="abierto"
        title="Búsqueda avanzada"
        description="Se cumplen todos los criterios a la vez"
        :ui="{ content: 'sm:max-w-xl', body: 'flex flex-col gap-0 p-0 sm:p-0', footer: 'flex items-center gap-2' }"
    >
        <template #title>
            <ModalTitulo
                texto="Búsqueda avanzada"
                icono="i-lucide-sliders-horizontal"
            />
        </template>

        <template #body>
            <div
                class="flex flex-col"
                data-prueba="busqueda-avanzada"
            >
                <div
                    v-if="criterios.length"
                    class="flex flex-wrap gap-1.5 border-b border-(--ax-borde) px-4 py-3 sm:px-6"
                    data-prueba="avanzada-chips"
                >
                    <ChipCriterio
                        v-for="criterio in criterios"
                        :key="criterio.clave"
                        :criterio="criterio"
                        @quitar="quitar(criterio)"
                    />
                </div>

                <!-- Dónde -->
                <section
                    class="flex flex-col gap-3 border-b border-(--ax-borde) px-4 py-4 sm:px-6"
                    aria-labelledby="avanzada-donde"
                >
                    <SeccionAvanzada
                        id="avanzada-donde"
                        titulo="Dónde"
                        icono="i-lucide-map-pin"
                        :puestos="porSeccion.donde"
                    />
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Dirección contiene</span>
                        <div class="flex flex-col gap-2">
                            <UInput
                                v-model="borrador.direccion"
                                icon="i-lucide-search"
                                placeholder="Calle, aldea, colonia, referencia…"
                                aria-label="Dirección contiene"
                                :color="errorDireccion ? 'error' : undefined"
                                class="w-full"
                                data-prueba="avanzada-direccion"
                            />
                            <p
                                v-if="errorDireccion"
                                class="text-xs text-error"
                            >
                                {{ errorDireccion }}
                            </p>
                            <BotonesOpcion
                                v-model="borrador.direccionEn"
                                :opciones="LUGARES"
                                etiqueta="Dónde busca la dirección"
                            />
                        </div>
                    </div>
                    <div
                        v-if="zonas.length"
                        :class="claseFila"
                    >
                        <span :class="claseEtiqueta">Zona</span>
                        <USelectMenu
                            v-model="borrador.zonas"
                            :items="itemsZona"
                            value-key="value"
                            multiple
                            placeholder="Todas"
                            aria-label="Zona"
                            class="w-full"
                            data-prueba="avanzada-zonas"
                        />
                    </div>
                    <div
                        v-if="routers.length"
                        :class="claseFila"
                    >
                        <span :class="claseEtiqueta">Router</span>
                        <USelect
                            v-model="routerElegido"
                            :items="opciones('Todos', routers)"
                            aria-label="Router"
                            class="w-full"
                        />
                    </div>
                </section>

                <!-- Servicio -->
                <section
                    class="flex flex-col gap-3 border-b border-(--ax-borde) px-4 py-4 sm:px-6"
                    aria-labelledby="avanzada-servicio"
                >
                    <SeccionAvanzada
                        id="avanzada-servicio"
                        titulo="Servicio"
                        icono="i-lucide-wifi"
                        :puestos="porSeccion.servicio"
                    />
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Estado</span>
                        <div
                            class="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label="Estado del servicio"
                            data-prueba="avanzada-estados"
                        >
                            <UButton
                                v-for="opcion in ESTADOS_PANEL"
                                :key="opcion.estado"
                                :label="opcion.etiqueta"
                                color="neutral"
                                :variant="borrador.estados.includes(opcion.estado) ? 'subtle' : 'outline'"
                                :aria-pressed="borrador.estados.includes(opcion.estado)"
                                size="sm"
                                class="rounded-full"
                                :class="borrador.estados.includes(opcion.estado) ? 'ring-primary/50 text-primary' : ''"
                                @click="borrador.estados = alternar(borrador.estados, opcion.estado)"
                            >
                                <template #leading>
                                    <span
                                        class="size-2 rounded-full"
                                        :class="opcion.punto"
                                        aria-hidden="true"
                                    />
                                </template>
                            </UButton>
                        </div>
                    </div>
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Tipo de servicio</span>
                        <div
                            class="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label="Tipo de servicio"
                        >
                            <UButton
                                v-for="opcion in TIPOS_SERVICIO_FILTRO"
                                :key="opcion.tipo"
                                :label="opcion.etiqueta"
                                color="neutral"
                                :variant="borrador.tipos.includes(opcion.tipo) ? 'subtle' : 'outline'"
                                :aria-pressed="borrador.tipos.includes(opcion.tipo)"
                                size="sm"
                                class="rounded-full"
                                :class="borrador.tipos.includes(opcion.tipo) ? 'text-primary' : ''"
                                @click="borrador.tipos = alternar(borrador.tipos, opcion.tipo)"
                            />
                        </div>
                    </div>
                    <div
                        v-if="planes.length"
                        :class="claseFila"
                    >
                        <span :class="claseEtiqueta">Plan</span>
                        <USelect
                            v-model="planElegido"
                            :items="opciones('Todos', planes)"
                            aria-label="Plan"
                            class="w-full"
                        />
                    </div>
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Alta del servicio</span>
                        <div class="grid grid-cols-2 gap-2">
                            <CampoFecha
                                v-model="borrador.altaDesde"
                                aria-label="Alta del servicio desde"
                                :max="borrador.altaHasta || null"
                            />
                            <CampoFecha
                                v-model="borrador.altaHasta"
                                aria-label="Alta del servicio hasta"
                                :min="borrador.altaDesde || null"
                            />
                        </div>
                    </div>
                    <p
                        v-if="errorFechas === 'alta'"
                        class="text-xs text-error"
                    >
                        «Desde» no puede ser después de «Hasta».
                    </p>
                </section>

                <!-- Cuenta -->
                <section
                    class="flex flex-col gap-3 border-b border-(--ax-borde) px-4 py-4 sm:px-6"
                    aria-labelledby="avanzada-cuenta"
                >
                    <SeccionAvanzada
                        id="avanzada-cuenta"
                        titulo="Cuenta"
                        icono="i-lucide-circle-dollar-sign"
                        :puestos="porSeccion.cuenta"
                    />
                    <template v-if="verCuenta">
                        <div :class="claseFila">
                            <span :class="claseEtiqueta">Saldo pendiente</span>
                            <div class="flex flex-col gap-1">
                                <div class="grid grid-cols-2 gap-2">
                                    <UInput
                                        v-model="borrador.saldoMin"
                                        inputmode="decimal"
                                        placeholder="Desde Q"
                                        aria-label="Saldo pendiente desde (Q)"
                                        :color="errorSaldo ? 'error' : undefined"
                                        data-prueba="avanzada-saldo-min"
                                    />
                                    <UInput
                                        v-model="borrador.saldoMax"
                                        inputmode="decimal"
                                        placeholder="Hasta Q"
                                        aria-label="Saldo pendiente hasta (Q)"
                                        :color="errorSaldo ? 'error' : undefined"
                                    />
                                </div>
                                <p
                                    v-if="errorSaldo"
                                    class="text-xs text-error"
                                >
                                    {{ errorSaldo }}
                                </p>
                            </div>
                        </div>
                        <div :class="claseFila">
                            <span :class="claseEtiqueta">Antigüedad de la deuda</span>
                            <div
                                class="flex flex-wrap gap-1.5"
                                role="group"
                                aria-label="Antigüedad de la deuda vencida"
                                data-prueba="avanzada-deuda"
                            >
                                <UButton
                                    label="Cualquiera"
                                    color="neutral"
                                    :variant="tramos.length ? 'outline' : 'subtle'"
                                    :aria-pressed="!tramos.length"
                                    size="sm"
                                    class="rounded-full"
                                    @click="elegirTramo(null)"
                                />
                                <UButton
                                    v-for="tramo in TRAMOS_DEUDA"
                                    :key="tramo.clave"
                                    :label="tramo.etiqueta"
                                    color="neutral"
                                    :variant="tramos.includes(tramo.clave) ? 'subtle' : 'outline'"
                                    :aria-pressed="tramos.includes(tramo.clave)"
                                    size="sm"
                                    class="rounded-full"
                                    :class="tramos.includes(tramo.clave) ? 'text-primary' : ''"
                                    @click="elegirTramo(tramo.clave)"
                                />
                            </div>
                        </div>
                    </template>
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Facturas vencidas</span>
                        <BotonesOpcion
                            v-model="vencidas"
                            :opciones="VENCIDAS"
                            etiqueta="Facturas vencidas"
                        />
                    </div>
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Promesa activa</span>
                        <BotonesOpcion
                            v-model="borrador.promesa"
                            :opciones="TRES"
                            etiqueta="Promesa activa"
                        />
                    </div>
                    <div
                        v-if="verMetodos"
                        :class="claseFila"
                    >
                        <span :class="claseEtiqueta">Paga con</span>
                        <div
                            class="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label="Paga con (el método que más usó en 12 meses)"
                        >
                            <UButton
                                v-for="opcion in METODOS_PAGO_FILTRO"
                                :key="opcion.metodo"
                                :label="opcion.etiqueta"
                                color="neutral"
                                :variant="borrador.metodos.includes(opcion.metodo) ? 'subtle' : 'outline'"
                                :aria-pressed="borrador.metodos.includes(opcion.metodo)"
                                size="sm"
                                class="rounded-full"
                                :class="borrador.metodos.includes(opcion.metodo) ? 'text-primary' : ''"
                                @click="borrador.metodos = alternar(borrador.metodos, opcion.metodo)"
                            />
                        </div>
                    </div>
                </section>

                <!-- Contacto y datos -->
                <section
                    class="flex flex-col gap-3 border-b border-(--ax-borde) px-4 py-4 sm:px-6"
                    aria-labelledby="avanzada-contacto"
                >
                    <SeccionAvanzada
                        id="avanzada-contacto"
                        titulo="Contacto y datos"
                        icono="i-lucide-phone"
                        :puestos="porSeccion.contacto"
                    />
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Correo</span>
                        <BotonesOpcion
                            v-model="borrador.correo"
                            :opciones="CORREO"
                            etiqueta="Correo"
                        />
                    </div>
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Teléfono</span>
                        <BotonesOpcion
                            v-model="borrador.telefono"
                            :opciones="TELEFONO"
                            etiqueta="Teléfono"
                        />
                    </div>
                    <div :class="claseFila">
                        <span :class="claseEtiqueta">Cliente desde</span>
                        <div class="grid grid-cols-2 gap-2">
                            <CampoFecha
                                v-model="borrador.clienteDesde"
                                aria-label="Cliente desde"
                                :max="borrador.clienteHasta || null"
                            />
                            <CampoFecha
                                v-model="borrador.clienteHasta"
                                aria-label="Cliente hasta"
                                :min="borrador.clienteDesde || null"
                            />
                        </div>
                    </div>
                    <p
                        v-if="errorFechas === 'cliente'"
                        class="text-xs text-error"
                    >
                        «Desde» no puede ser después de «Hasta».
                    </p>
                    <div
                        v-if="campos.length"
                        :class="claseFila"
                    >
                        <span :class="claseEtiqueta">Datos propios</span>
                        <div class="grid gap-2 sm:grid-cols-2">
                            <USelect
                                v-model="campoElegido"
                                :items="itemsCampo"
                                aria-label="Dato propio"
                                placeholder="Elegir campo"
                                class="w-full"
                            />
                            <UInput
                                v-if="borrador.campo"
                                v-model="borrador.campoValor"
                                placeholder="Cualquier valor"
                                aria-label="Valor del dato propio"
                            />
                        </div>
                    </div>
                    <div class="flex flex-col gap-3 sm:flex-row sm:gap-6">
                        <USwitch
                            v-model="borrador.nitInvalido"
                            label="NIT o CUI por corregir"
                            description="No pasó la validación fiscal"
                        />
                        <USwitch
                            v-model="borrador.posiblesDuplicados"
                            label="Posibles duplicados"
                            description="Mismo DPI o NIT: se unen a mano"
                            data-prueba="filtro-posibles-duplicados"
                        />
                    </div>
                </section>

                <!-- Empresa -->
                <section
                    v-if="empresas.length > 1"
                    class="flex flex-col gap-3 px-4 py-4 sm:px-6"
                    aria-labelledby="avanzada-empresa"
                >
                    <SeccionAvanzada
                        id="avanzada-empresa"
                        titulo="Empresa"
                        icono="i-lucide-building-2"
                        :puestos="porSeccion.empresa"
                    />
                    <div
                        class="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Empresa"
                    >
                        <UButton
                            v-for="empresa in empresas"
                            :key="empresa.id"
                            :label="empresa.nombre"
                            color="neutral"
                            :variant="borrador.empresas.includes(empresa.id) ? 'subtle' : 'outline'"
                            :aria-pressed="borrador.empresas.includes(empresa.id)"
                            size="sm"
                            class="rounded-full"
                            :class="borrador.empresas.includes(empresa.id) ? 'text-primary' : ''"
                            @click="borrador.empresas = alternar(borrador.empresas, empresa.id)"
                        />
                    </div>
                    <p class="text-xs text-muted">
                        Sin elegir: la empresa activa (o todas las que puedes ver).
                    </p>
                </section>
            </div>
        </template>

        <template #footer>
            <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center">
                <div class="flex items-center gap-2">
                    <UButton
                        label="Limpiar"
                        color="neutral"
                        variant="ghost"
                        :disabled="!criterios.length"
                        data-prueba="avanzada-limpiar"
                        @click="limpiar"
                    />
                    <UButton
                        v-if="puedeGuardar"
                        label="Guardar…"
                        icon="i-lucide-bookmark"
                        color="neutral"
                        variant="outline"
                        class="rounded-full"
                        :disabled="!criterios.length || !valido"
                        data-prueba="avanzada-guardar"
                        @click="guardar"
                    />
                </div>
                <UButton
                    :label="textoVer"
                    icon="i-lucide-check"
                    size="lg"
                    class="glow-brand w-full justify-center rounded-full sm:ms-auto sm:w-auto"
                    :loading="contando"
                    :disabled="!valido"
                    data-prueba="avanzada-ver"
                    @click="aplicar"
                />
            </div>
            <p
                v-if="errorConteo"
                class="text-xs text-muted"
                role="status"
                data-prueba="avanzada-sin-conteo"
            >
                No se pudo contar los clientes ahora; al aplicar se ve la lista.
            </p>
        </template>
    </USlideover>
</template>
