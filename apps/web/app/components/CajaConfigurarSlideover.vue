<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Configurar una caja (tablero B11CajaSinFactura, aprobado por el PM el 30 nov 2026): «¿Esta caja
 * da factura?», el aviso cuando la empresa tiene la FEL obligatoria, cómo funciona una caja sin
 * factura, «Quiénes pueden usarla» y su cajera (en la caja chica, su encargado). Al marcarla sin
 * factura se sugiere «Solo estas personas» con la cajera ya puesta (decisión 10); al guardarla así,
 * una ventana corta lo confirma. `PUT /cajas/:id` (`cajas.editar`) manda solo lo que cambió con su
 * `version`: 409 `conflicto_version` (otro la cambió) y 409 `caja_turno_abierto` (con el turno
 * abierto no cambia «con o sin factura», decisión 2) se muestran arriba con «No se guardó nada».
 */
const props = defineProps<{
    caja: Caja
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [caja: Caja]
}>()

const { puede } = usePermisos()
const { empresas } = useEmpresaActiva()
const toast = useToast()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaConfigCaja>({ fiscal: true, solo_algunos: false, usuarios: [], cajero_id: null, certificacion: 'automatica', certificar_por_defecto: true })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const confirmar = ref(false)
let clave = nuevaClaveIdempotencia()

const chica = computed(() => esCajaChica(props.caja))
const empresa = computed(() => empresas.value.find(e => e.id === props.caja.empresa_id)?.nombre_comercial ?? 'La empresa')
const titulo = computed(() => `${chica.value ? 'Caja chica' : 'Caja de cobros'} · ${empresa.value} · versión ${props.caja.version}`)

/* Personas: de Usuarios si se puede leer; si no, las que ya tiene la caja (por su número). */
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
const empresaId = computed(() => props.caja.empresa_id ?? null)
const usuariosDeLaEmpresa = computed(() => usuarios.value.filter(u => u.activo && (empresaId.value === null || u.alcance_global || (u.empresas ?? []).includes(empresaId.value))))
function nombreDe(id: number): string {
    return usuarios.value.find(u => u.id === id)?.nombre ?? (id === props.caja.cajero_id ? (props.caja.cajero_nombre ?? `Usuario ${id}`) : `Usuario ${id}`)
}
function etiquetaPersona(id: number): string {
    if (id === estado.cajero_id) {
        return `${nombreDe(id)} · ${chica.value ? 'encargado' : 'cajera'}`
    }
    const rol = usuarios.value.find(u => u.id === id)?.roles?.[0]?.rol
    return rol ? `${nombreDe(id)} · ${rol}` : nombreDe(id)
}
const itemsAgregar = computed(() => usuariosDeLaEmpresa.value
    .filter(u => !estado.usuarios.includes(u.id))
    .map(u => ({ label: u.nombre, description: u.email, value: u.id })))
const itemsCajero = computed(() => usuariosDeLaEmpresa.value.map(u => ({ label: u.nombre, description: u.email, value: u.id })))
const agregar = ref<number | undefined>(undefined)
watch(agregar, (id) => {
    if (id !== undefined && !estado.usuarios.includes(id)) {
        estado.usuarios.push(id)
    }
    agregar.value = undefined
})
function quitar(id: number) {
    estado.usuarios = estado.usuarios.filter(u => u !== id)
}
const cajero = computed<number | undefined>({
    get: () => estado.cajero_id ?? undefined,
    set: (valor) => {
        estado.cajero_id = valor ?? null
    },
})

/* FEL obligatoria: la dice la API en la caja ya sin factura; para avisar antes de guardar se lee la FEL de la empresa. */
const felObligatoria = ref(false)
async function cargarFel() {
    felObligatoria.value = false
    if (!puede('fel.ver')) {
        return
    }
    const resultado = await useFel().configuracion(props.caja.empresa_id ?? undefined)
    felObligatoria.value = resultado.ok && resultado.data.modo === 'obligatoria'
}
const avisoFel = computed(() => !estado.fiscal && (Boolean(props.caja.aviso_sin_factura) || felObligatoria.value))
/* Decisión 3 del PM (30 nov): si la empresa certifica al emitir, la caja sin factura solo cobra cargos que no se facturan. */
const alEmitir = computed(() => !estado.fiscal && !chica.value && props.caja.certifica_al_emitir === true)

const factura = computed<'con' | 'sin'>({
    get: () => (estado.fiscal ? 'con' : 'sin'),
    set: (valor) => {
        estado.fiscal = valor === 'con'
        Object.assign(estado, sugerenciaSinFactura(estado))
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

function rellenar() {
    estado.fiscal = props.caja.fiscal ?? true
    estado.usuarios = [...(props.caja.usuarios ?? [])]
    estado.solo_algunos = estado.usuarios.length > 0
    estado.cajero_id = props.caja.cajero_id ?? null
    estado.certificacion = props.caja.certificacion ?? 'automatica'
    estado.certificar_por_defecto = props.caja.certificar_por_defecto ?? true
    problema.value = null
    confirmar.value = false
    clave = nuevaClaveIdempotencia()
    formulario.value?.clear()
}

watch(abierto, (valor) => {
    if (valor) {
        rellenar()
        void cargarUsuarios()
        void cargarFel()
    }
}, { immediate: true })

/*
 * Certificación al cobrar (C2, tablero `CertCajaAjuste`): solo en caja de cobros con factura y con la
 * FEL de la empresa activa u opcional. Con la FEL obligatoria solo queda Automática y se explica; con
 * la FEL apagada el ajuste no aparece.
 */
const felModoCaja = computed(() => props.caja.fel_modo ?? (felObligatoria.value ? 'obligatoria' : null))
const conCertificacion = computed(() => estado.fiscal && !chica.value && felModoCaja.value !== null && felModoCaja.value !== 'desactivada')
const certificacionBloqueada = computed(() => felModoCaja.value === 'obligatoria')
const itemsCertificacion = computed(() => OPCIONES_CERTIFICACION_CAJA.map(opcion => ({
    value: opcion.valor,
    label: opcion.etiqueta,
    description: opcion.descripcion,
    disabled: certificacionBloqueada.value && opcion.valor !== 'automatica',
})))
const certificacionCaja = computed<CertificacionCaja>({
    get: () => estado.certificacion ?? 'automatica',
    set: (valor) => {
        estado.certificacion = valor
    },
})
const interruptorCaja = computed<'on' | 'off'>({
    get: () => (estado.certificar_por_defecto === false ? 'off' : 'on'),
    set: (valor) => {
        estado.certificar_por_defecto = valor === 'on'
    },
})

const pasaASinFactura = computed(() => (props.caja.fiscal ?? true) && !estado.fiscal)
const textoQuienes = computed(() => (estado.solo_algunos ? estado.usuarios.map(nombreDe).join(' y ') || 'Nadie' : 'Todos los que tienen permiso de caja'))

/* El formato de impresión se cambia aquí mismo (`PUT /cajas/:id/impresion`). */
const formatoRecibo = ref<'pos_80' | 'carta'>('pos_80')
watch(() => props.caja, (caja) => {
    formatoRecibo.value = caja.formato_recibo ?? 'pos_80'
}, { immediate: true })
async function cambiarFormato(valor: unknown) {
    if (valor !== 'pos_80' && valor !== 'carta') {
        return
    }
    const resultado = await useImpresionCajas().configurar(props.caja, { formato_recibo: valor })
    if (!resultado.ok) {
        toast.add({ title: resultado.problema.title, description: resultado.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    useImpresionCaja().recordar(resultado.data)
    formatoRecibo.value = valor
    emit('hecho', resultado.data)
}

function alEnviar(_evento: FormSubmitEvent<EntradaConfigCaja>) {
    if (!puede('cajas.editar')) {
        return
    }
    if (pasaASinFactura.value) {
        confirmar.value = true
        return
    }
    void guardar()
}

async function guardar() {
    confirmar.value = false
    const cambios = cambiosCaja(props.caja, estado)
    if (Object.keys(cambios).length === 1) {
        abierto.value = false
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await useCajas().editar(props.caja.id, cambios, clave)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        clave = nuevaClaveIdempotencia()
        if (resultado.problema.status === 422) {
            formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
        }
        return
    }
    abierto.value = false
    toast.add({
        title: `${resultado.data.nombre} guardada`,
        description: resultado.data.fiscal === false ? 'Caja sin factura: sus cobros entregan un recibo.' : undefined,
        icon: 'i-lucide-circle-check',
        color: 'success',
    })
    emit('hecho', resultado.data)
}

const conflicto = computed(() => (problema.value ? codigoProblema(problema.value) : null))
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[35rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="caja.nombre"
                :icono="chica ? 'i-lucide-wallet' : 'i-lucide-banknote'"
            />
        </template>
        <template #description>
            <span
                class="ps-13"
                data-prueba="caja-config-version"
            >{{ titulo }}</span>
        </template>
        <template #body>
            <UForm
                id="form-configurar-caja"
                ref="formulario"
                :schema="esquemaConfigCaja"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-5"
                @submit="alEnviar"
            >
                <UAlert
                    v-if="conflicto === 'conflicto_version'"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-alert"
                    title="Alguien cambió esta caja mientras la editabas."
                    description="No se guardó nada. Ciérrala y ábrela otra vez para ver lo nuevo."
                    data-prueba="caja-config-409"
                />
                <UAlert
                    v-else-if="conflicto === 'caja_turno_abierto'"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-lock-open"
                    title="Esta caja tiene un turno abierto."
                    description="No se guardó nada. «Con o sin factura» solo se cambia con el turno cerrado: ciérralo y vuelve a guardar."
                    data-prueba="caja-config-turno-abierto"
                />
                <ProblemaAlerta
                    v-else-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />

                <URadioGroup
                    v-model="factura"
                    :legend="chica ? '¿Esta caja chica da factura?' : '¿Esta caja da factura?'"
                    variant="card"
                    orientation="horizontal"
                    :items="[
                        { value: 'con', label: 'Con factura', description: chica ? 'Lo que sale va a la contabilidad fiscal.' : 'Cada cobro se certifica en la SAT (FEL).' },
                        { value: 'sin', label: 'Sin factura', description: chica ? 'Solo paga gastos sin factura. No va a la SAT.' : 'Cada cobro entrega un recibo. No va a la SAT.' },
                    ]"
                    :ui="{ fieldset: 'grid grid-cols-2 gap-2.5', legend: 'mb-2 text-sm font-semibold text-highlighted', label: 'font-semibold' }"
                    data-prueba="caja-factura"
                />

                <UAlert
                    v-if="avisoFel || alEmitir"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    data-prueba="aviso-fel"
                >
                    <template #description>
                        <template v-if="avisoFel">
                            <strong>{{ empresa }} tiene la factura electrónica obligatoria.</strong>
                            {{ chica ? 'Lo de esta caja no va a la SAT: solo paga gastos sin factura.' : 'Lo que se cobre en esta caja no va a la SAT: el cliente recibe un recibo, no una factura.' }}
                        </template>
                        <span
                            v-if="alEmitir"
                            data-prueba="aviso-al-emitir"
                        >{{ AVISO_CERTIFICA_AL_EMITIR }}</span>
                    </template>
                </UAlert>

                <UFormField
                    v-if="conCertificacion"
                    name="certificacion"
                    data-prueba="caja-certificacion"
                >
                    <template #label>
                        <span class="flex items-center gap-2 text-sm font-semibold text-highlighted">
                            <UIcon
                                name="i-lucide-shield-check"
                                class="size-4"
                            />
                            Certificación al cobrar
                        </span>
                    </template>
                    <template #description>
                        Cuándo se manda a la SAT la factura de lo que se cobra en esta caja.
                    </template>
                    <URadioGroup
                        v-model="certificacionCaja"
                        :items="itemsCertificacion"
                        variant="card"
                        :ui="{ fieldset: 'flex flex-col gap-2', label: 'font-semibold' }"
                        aria-label="Certificación al cobrar"
                    />
                    <div
                        v-if="certificacionCaja === 'elige_operador'"
                        class="mt-2 flex flex-col gap-1.5 rounded-2xl border border-(--ax-borde) px-4 py-3"
                        data-prueba="caja-como-viene"
                    >
                        <span class="text-sm font-semibold text-highlighted">Cómo viene el interruptor al abrir cada cobro</span>
                        <UTabs
                            v-model="interruptorCaja"
                            :items="[{ label: 'Encendido', value: 'on', icon: 'i-lucide-check' }, { label: 'Apagado', value: 'off', icon: 'i-lucide-clock' }]"
                            :content="false"
                            size="sm"
                            aria-label="Cómo viene el interruptor"
                        />
                        <span class="text-xs text-muted">{{ interruptorCaja === 'on' ? 'Encendido: se certifica salvo que el cajero lo apague.' : 'Apagado: no se certifica salvo que el cajero lo encienda.' }} Lo cambia en cada cobro quien tenga el permiso «Elegir si se certifica al cobrar»; los demás cobran con este valor y no ven el interruptor.</span>
                    </div>
                    <UAlert
                        v-if="certificacionBloqueada"
                        class="mt-2"
                        color="info"
                        variant="subtle"
                        icon="i-lucide-info"
                        :description="`${empresa} tiene la factura electrónica obligatoria: cada cobro se certifica al cobrar. «El cajero elige» y «Después» solo están con la FEL opcional.`"
                        data-prueba="caja-certificacion-obligatoria"
                    />
                    <div
                        v-else
                        class="mt-2 rounded-2xl bg-(--ax-panel) px-4 py-3 text-xs text-muted"
                    >
                        <p class="mb-1 text-sm font-semibold text-highlighted">
                            Lo que no cambia
                        </p>
                        <p>No certificar no borra la factura: queda pagada y se puede certificar después.</p>
                        <p>Lo que quede sin certificar aparece en Fiscal › Por certificar, por caja y por cajero, con sus días.</p>
                        <p>Las cajas sin factura no tienen este ajuste: nunca certifican.</p>
                    </div>
                </UFormField>

                <section
                    v-if="!estado.fiscal && !chica"
                    class="rounded-2xl border border-(--ax-borde) bg-(--ax-panel) px-4 py-3"
                    data-prueba="como-funciona"
                >
                    <h3 class="mb-1 flex items-center gap-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        <UIcon
                            name="i-lucide-info"
                            class="size-4"
                        />
                        Así funciona una caja sin factura
                    </h3>
                    <dl class="flex flex-col divide-y divide-(--ax-borde) text-sm">
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="flex shrink-0 items-center gap-1.5 text-muted">
                                <UIcon
                                    name="i-lucide-receipt-text"
                                    class="size-3.5"
                                />Al cobrar
                            </dt>
                            <dd class="text-end text-highlighted">
                                entrega un recibo con número de la empresa
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="flex shrink-0 items-center gap-1.5 text-muted">
                                <UIcon
                                    name="i-lucide-lock"
                                    class="size-3.5"
                                />Una factura
                            </dt>
                            <dd class="text-end text-highlighted">
                                se cobra completa aquí o completa en una caja con factura, nunca repartida
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="flex shrink-0 items-center gap-1.5 text-muted">
                                <UIcon
                                    name="i-lucide-tag"
                                    class="size-3.5"
                                />Cargos que no se facturan
                            </dt>
                            <dd class="text-end text-highlighted">
                                se cobran en cualquier caja
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="flex shrink-0 items-center gap-1.5 text-muted">
                                <UIcon
                                    name="i-lucide-shield-check"
                                    class="size-3.5"
                                />El efectivo
                            </dt>
                            <dd class="text-end text-highlighted">
                                sigue el mismo camino: entrega, custodia y banco
                            </dd>
                        </div>
                    </dl>
                </section>

                <UFormField
                    name="usuarios"
                    :ui="{ help: 'text-xs' }"
                    help="Solo ellos la ven y cobran en ella. Contabilidad y el dueño la ven siempre."
                >
                    <URadioGroup
                        v-model="quienes"
                        legend="Quiénes pueden usarla"
                        variant="card"
                        :items="[
                            { value: 'todos', label: 'Todos los que tienen permiso de caja', description: 'Como las demás cajas' },
                            { value: 'algunos', label: 'Solo estas personas', description: estado.fiscal ? 'Para una caja de pocas personas' : 'Recomendado en una caja sin factura' },
                        ]"
                        :ui="{ fieldset: 'flex flex-col gap-2', legend: 'mb-2 text-sm font-semibold text-highlighted', label: 'font-semibold' }"
                        data-prueba="caja-quienes"
                    />
                    <div
                        v-if="estado.solo_algunos"
                        class="mt-2.5 flex flex-wrap items-center gap-1.5"
                        data-prueba="caja-personas"
                    >
                        <UBadge
                            v-for="id in estado.usuarios"
                            :key="id"
                            color="neutral"
                            variant="subtle"
                            class="rounded-full ps-2.5"
                            :data-persona="id"
                        >
                            {{ etiquetaPersona(id) }}
                            <UButton
                                icon="i-lucide-x"
                                color="neutral"
                                variant="link"
                                size="xs"
                                class="p-0"
                                :aria-label="`Quitar a ${nombreDe(id)}`"
                                @click="quitar(id)"
                            />
                        </UBadge>
                        <USelectMenu
                            v-if="puede('usuarios.ver')"
                            v-model="agregar"
                            :items="itemsAgregar"
                            value-key="value"
                            :loading="cargandoUsuarios"
                            placeholder="Agregar persona"
                            icon="i-lucide-plus"
                            size="sm"
                            class="w-48"
                            data-prueba="caja-agregar-persona"
                        />
                    </div>
                </UFormField>
                <ProblemaAlerta
                    v-if="problemaUsuarios"
                    :problema="problemaUsuarios"
                    :reintentar="cargarUsuarios"
                    :reintentando="cargandoUsuarios"
                />

                <UFormField
                    :label="chica ? 'Encargado' : 'Cajera asignada'"
                    name="cajero_id"
                    :required="chica"
                    :help="chica ? 'Responde por el efectivo y los comprobantes de la caja chica.' : 'Abre el turno y responde por el efectivo hasta entregarlo.'"
                >
                    <USelectMenu
                        v-if="puede('usuarios.ver')"
                        v-model="cajero"
                        :items="itemsCajero"
                        value-key="value"
                        :loading="cargandoUsuarios"
                        icon="i-lucide-user"
                        :placeholder="chica ? 'Elige al encargado' : 'Sin cajera asignada'"
                        :clear="!chica"
                        class="w-full"
                        data-prueba="caja-cajero"
                    />
                    <p
                        v-else
                        class="text-sm text-highlighted"
                    >
                        {{ caja.cajero_nombre ?? 'Sin asignar' }}
                    </p>
                </UFormField>

                <section>
                    <h3 class="mb-2 text-sm font-semibold text-highlighted">
                        No cambia después de crearla
                    </h3>
                    <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) px-4 text-sm">
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-muted">
                                Para qué es
                            </dt>
                            <dd>
                                <UBadge
                                    :label="chica ? 'Caja chica' : 'Cobros'"
                                    :icon="chica ? 'i-lucide-wallet' : 'i-lucide-banknote'"
                                    color="neutral"
                                    variant="subtle"
                                    size="sm"
                                />
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-muted">
                                {{ chica ? 'Fondo fijo' : 'Fondo de cambio' }}
                            </dt>
                            <dd>
                                <strong class="tabular-nums text-highlighted">{{ caja.fondo_fijo_efectivo ? formatearQuetzales(caja.fondo_fijo_efectivo) : '—' }}</strong>
                                <span class="text-muted"> · {{ caja.fondo_fijo ? 'propio' : 'el de la empresa' }}</span>
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-muted">
                                Imprime
                            </dt>
                            <dd>
                                <USelect
                                    v-if="puede('cajas.configurar_impresion')"
                                    :model-value="formatoRecibo"
                                    :items="[{ label: 'Ticket 80 mm', value: 'pos_80' }, { label: 'Carta', value: 'carta' }]"
                                    size="sm"
                                    class="w-36"
                                    :aria-label="`Impresión de ${caja.nombre}`"
                                    data-prueba="caja-imprime"
                                    @update:model-value="cambiarFormato"
                                />
                                <span v-else>{{ formatoRecibo === 'carta' ? 'Carta' : 'Ticket 80 mm' }}</span>
                            </dd>
                        </div>
                    </dl>
                </section>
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
                form="form-configurar-caja"
                label="Guardar"
                icon="i-lucide-check"
                :loading="enviando"
                class="glow-brand"
                data-prueba="caja-config-guardar"
            />
        </template>
    </USlideover>

    <UModal
        v-model:open="confirmar"
        :title="`¿Guardar ${caja.nombre} como caja sin factura?`"
        :ui="{ footer: 'justify-end gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="`¿Guardar ${caja.nombre} como caja sin factura?`"
                icono="i-lucide-receipt-text"
                tipo="advertencia"
            />
        </template>
        <template #body>
            <div
                class="flex flex-col gap-3"
                data-prueba="confirmar-sin-factura"
            >
                <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl bg-(--ax-panel) px-4 text-sm">
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Desde ahora
                        </dt>
                        <dd class="text-end text-highlighted">
                            {{ chica ? 'solo paga gastos sin factura' : 'sus cobros entregan recibo, no factura' }}
                        </dd>
                    </div>
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Lo ya cobrado
                        </dt>
                        <dd class="text-highlighted">
                            no cambia
                        </dd>
                    </div>
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Quiénes la usan
                        </dt>
                        <dd class="text-end text-highlighted">
                            {{ textoQuienes }}
                        </dd>
                    </div>
                </dl>
                <UAlert
                    v-if="!chica"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                >
                    <template #description>
                        Una factura que ya tiene un abono en una caja con factura <strong>no se podrá cobrar aquí</strong>. Termínala en la caja donde empezó.
                    </template>
                </UAlert>
            </div>
        </template>
        <template #footer>
            <UButton
                label="Atrás"
                color="neutral"
                variant="ghost"
                @click="confirmar = false"
            />
            <UButton
                label="Sí, guardar"
                icon="i-lucide-check"
                class="glow-brand"
                data-prueba="confirmar-sin-factura-si"
                @click="guardar"
            />
        </template>
    </UModal>
</template>
