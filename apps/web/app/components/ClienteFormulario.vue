<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent, SelectItem } from '@nuxt/ui'

/**
 * Alta y edición de cliente. Sin `cliente` crea (`POST /clientes` con `Idempotency-Key`);
 * con `cliente` edita (`PUT /clientes/:id` con su `version`, 409 si alguien más lo cambió).
 * "Datos adicionales": un control por cada campo activo del catálogo de campos personalizados
 * (`GET /campos-personalizados?activo=true`, A1), en su orden y con su regla; si el catálogo no se
 * pudo leer, el error se ve con "Reintentar" y el guardado no toca los valores guardados.
 * Teléfono y móvil se validan con la regla de la API (`utils/telefonos.ts`) solo si cambiaron; un
 * 422 `rule: 'telefono'` de la API se muestra junto al campo.
 * «Acepta avisos por WhatsApp» (contrato Iris 0.6.0 §6.4): si cambió, después de guardar el cliente
 * se manda `POST /notificaciones/consentimientos`; el registro vive en Iris. Al editar, la casilla
 * parte del último estado conocido (`GET /notificaciones/whatsapp/clientes/:id`); si no se pudo
 * leer, queda deshabilitada con el error y «Reintentar» (nunca se supone un estado).
 *
 * Al editar, los cambios se guardan desde la isla dinámica (`useCambiosIsla`, PM 3 dic 2026): «N
 * cambios sin guardar · Descartar · Guardar», «Guardado» con «Deshacer» 4 s (vuelve a mandar lo de
 * antes con la versión nueva) o el error con «Reintentar». Salir con cambios sacude la isla. Dentro
 * de un panel lateral (`islaLocal`) la isla va al final del panel. El alta sigue con su barra.
 */
const props = withDefaults(defineProps<{
    cliente?: Cliente | null
    /**
     * Alta en 3 pasos (tablero NuevoAltaCliente): el botón principal crea el cliente y sigue al
     * servicio («Siguiente: servicio»); «Crear cliente sin servicio» lo crea y va a su ficha.
     */
    conServicio?: boolean
    /** Al editar dentro de un panel lateral: la isla dinámica va dentro del panel. */
    islaLocal?: boolean
    /** Después de «Deshacer» en la isla: el cliente con lo de antes (y su versión nueva). */
    alDeshacer?: (cliente: Cliente) => void
}>(), {
    cliente: null,
    conServicio: false,
    islaLocal: false,
    alDeshacer: undefined,
})

const emit = defineEmits<{
    /** `seguir`: en el alta en pasos, el usuario eligió continuar con el servicio. */
    guardado: [cliente: Cliente, seguir: boolean]
    cancelar: []
    /** El usuario pidió cargar la versión actual tras un 409. */
    recargar: []
}>()

const { puede } = usePermisos()
const clientesApi = useClientes()
const toast = useToast()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaCliente>(entradaDesdeCliente(props.cliente ?? undefined))

function clonar<T>(valor: T): T {
    return JSON.parse(JSON.stringify(valor)) as T
}

/** Lo guardado, para contar los cambios de la isla y descartarlos. */
const base = shallowRef<EntradaCliente>(clonar(estado))

/** Catálogo activo: `null` mientras carga o si falló (entonces no se manda `campos_personalizados`). */
const catalogo = shallowRef<CampoPersonalizado[] | null>(null)
const cargandoCatalogo = ref(false)
const problemaCatalogo = ref<Problem | null>(null)
/** Con el cliente guardado: su teléfono y su móvil no se validan si no cambiaron (datos viejos). */
const esquema = computed(() => esquemaClienteCon(catalogo.value ?? [], props.cliente))

async function cargarCatalogo() {
    if (!puede('clientes.ver')) {
        // sin `clientes.ver` no se lee el catálogo; el alta queda sin campos y la API dirá si falta uno
        return
    }
    cargandoCatalogo.value = true
    problemaCatalogo.value = null
    const resultado = await useCamposPersonalizados().listar(true)
    cargandoCatalogo.value = false
    if (!resultado.ok) {
        problemaCatalogo.value = resultado.problema
        return
    }
    catalogo.value = resultado.data
    estado.campos_personalizados = entradaCampos(resultado.data, props.cliente?.campos_personalizados)
    base.value = { ...base.value, campos_personalizados: clonar(estado.campos_personalizados) }
}

function opcionesDe(campo: CampoPersonalizado): SelectItem[] {
    return campo.opciones.map(opcion => ({ label: opcion, value: opcion }))
}

function numeroDe(valor: ValorCampoFormulario): number | undefined {
    return typeof valor === 'number' ? valor : undefined
}

function textoDe(valor: ValorCampoFormulario): string {
    return typeof valor === 'string' ? valor : ''
}

/** Guarda el valor de un campo personalizado y quita su error (la lista y el interruptor no validan al escribir). */
function fijarCampo(clave: string, valor: ValorCampoFormulario) {
    estado.campos_personalizados[clave] = valor
    formulario.value?.clear(`campos_personalizados.${clave}`)
}
/*
 * Casilla de WhatsApp. `inicial` es lo que Argos sabe hoy (`null` = no se pudo saber): solo un
 * cambio frente a eso viaja a Iris, con una `Idempotency-Key` por formulario abierto.
 */
const puedeConsentir = computed(() => puede('notificaciones.registrar_consentimiento'))
const aceptaWhatsappCasilla = ref(false)
const whatsappInicial = ref<boolean | null>(props.cliente ? null : false)
const cargandoWhatsapp = ref(false)
const problemaWhatsapp = ref<Problem | null>(null)
const claveConsentimiento = nuevaClaveIdempotencia()
const casillaWhatsappBloqueada = computed(() => whatsappInicial.value === null)

async function cargarWhatsapp() {
    if (!props.cliente || !puedeConsentir.value) {
        return
    }
    if (!puede('notificaciones.ver')) {
        problemaWhatsapp.value = { type: 'about:blank', title: 'Sin permiso para leer el estado de WhatsApp', status: 403, detail: 'Hace falta notificaciones.ver para saber si el cliente ya acepta avisos por WhatsApp.' }
        return
    }
    cargandoWhatsapp.value = true
    problemaWhatsapp.value = null
    const resultado = await useConsentimientosWhatsapp().estadoCliente(props.cliente.id)
    cargandoWhatsapp.value = false
    if (!resultado.ok) {
        problemaWhatsapp.value = resultado.problema
        return
    }
    whatsappInicial.value = aceptaWhatsapp(resultado.data)
    aceptaWhatsappCasilla.value = whatsappInicial.value
}

/** Manda el cambio de la casilla a Iris; si falla, el cliente ya quedó guardado y se avisa con «Reintentar». */
async function registrarWhatsapp(clienteId: number): Promise<void> {
    if (!puedeConsentir.value || whatsappInicial.value === null || aceptaWhatsappCasilla.value === whatsappInicial.value) {
        return
    }
    const estadoNuevo = aceptaWhatsappCasilla.value ? 'acepta' : 'baja'
    const resultado = await useConsentimientosWhatsapp().registrar({ cliente_id: clienteId, estado: estadoNuevo }, claveConsentimiento)
    if (resultado.ok) {
        whatsappInicial.value = aceptaWhatsappCasilla.value
        return
    }
    toast.add({
        title: 'No se registró el permiso de WhatsApp',
        description: `El cliente se guardó, pero el permiso no: ${resultado.problema.detail ?? resultado.problema.title}`,
        icon: 'i-lucide-circle-alert',
        color: 'error',
        duration: 0,
        actions: [{ label: 'Reintentar', color: 'error', variant: 'outline', onClick: () => void registrarWhatsapp(clienteId) }],
    })
}

const enviando = ref(false)
const problema = ref<Problem | null>(null)
/** Una clave por formulario abierto: un doble clic o un reintento no crean dos clientes. */
const claveIdempotencia = nuevaClaveIdempotencia()

const editando = computed(() => props.cliente !== null)
const conflicto = computed(() => problema.value?.status === 409 && editando.value)

const zonas = ref<Zona[]>([])
const itemsZona = computed<SelectItem[]>(() => [
    { label: 'Sin zona', value: SIN_ZONA },
    ...zonas.value.map(zona => ({ label: zona.nombre, value: String(zona.id) })),
])

const itemsTipo: SelectItem[] = [
    { label: 'Persona', value: 'persona', icon: 'i-lucide-user' },
    { label: 'Empresa', value: 'empresa', icon: 'i-lucide-building-2' },
]

const itemsCanal: SelectItem[] = [
    { label: 'Correo', value: 'correo', icon: 'i-lucide-mail' },
    { label: 'Telegram', value: 'telegram', icon: 'i-lucide-send' },
    { label: 'WhatsApp', value: 'whatsapp', icon: 'i-lucide-message-circle' },
]

/**
 * Sin validar en `blur`/`change`: al hacer clic en "Guardar" el blur del último campo valida tarde
 * y pisa los errores del submit (UForm 4.11). Se valida al escribir en un campo ya visitado y al enviar.
 */
const VALIDAR_EN: ('input')[] = ['input']

/** Los nombres de la API que no coinciden con el campo del formulario. */
const CAMPOS_API: Record<string, keyof EntradaCliente> = {
    zona_id: 'zona',
}

function copiarAFiscal() {
    estado.nombre_fiscal = estado.nombre.trim().toUpperCase()
    estado.direccion_fiscal = estado.direccion
}

function consumidorFinal() {
    estado.tipo_documento_fiscal = 'cf'
    estado.nit_cui = ''
}

/** NIT con forma pero sin módulo 11: aviso, no bloquea Guardar (fel-establecimientos R1). */
const avisoNit = computed(() => avisoDocumentoFiscal(estado.tipo_documento_fiscal, estado.nit_cui ?? ''))
const itemsDocumento: SelectItem[] = Object.entries(TIPOS_DOCUMENTO_FISCAL).map(([value, label]) => ({ label, value }))
const PLACEHOLDER_DOCUMENTO: Record<TipoDocumentoFiscal, string> = { nit: '1234567-9', cui: '2984 56132 0101', pasaporte: 'A1234567', cf: 'Sin número' }

/** Al escribir un número con «Consumidor final» elegido, el tipo se deduce como lo hace la API. */
watch(() => estado.nit_cui, (valor) => {
    if (estado.tipo_documento_fiscal === 'cf' && valor.trim() && limpiarDocumento(valor) !== 'CF') {
        estado.tipo_documento_fiscal = deducirTipoDocumento(valor) ?? (/^\d/.test(valor.trim()) ? 'nit' : 'pasaporte')
    }
})

/** En el alta en pasos: qué botón envió el formulario. */
const seguir = ref(false)

/** Manda el cliente (alta o edición) y deja los errores en el formulario. */
async function enviarDatos(datos: SalidaCliente): Promise<Resultado<Cliente>> {
    enviando.value = true
    problema.value = null
    const cuerpo = cuerpoCliente(datos, catalogo.value ? { catalogo: catalogo.value, guardados: props.cliente?.campos_personalizados } : undefined)
    const resultado = props.cliente
        ? await clientesApi.editar(props.cliente.id, { ...cuerpo, version: props.cliente.version })
        : await clientesApi.crear(cuerpo, claveIdempotencia)
    enviando.value = false

    if (resultado.ok) {
        await registrarWhatsapp(resultado.data.id)
        return resultado
    }
    problema.value = resultado.problema
    if (resultado.problema.status === 422) {
        formulario.value?.setErrors(erroresDeFormulario(resultado.problema).map(error => ({
            ...error,
            name: error.name ? (CAMPOS_API[error.name] ?? error.name) : error.name,
        })))
    }
    return resultado
}

async function alEnviar(evento: FormSubmitEvent<SalidaCliente>) {
    if (control) {
        // Al editar, Enter en un campo guarda por la isla.
        void control.guardar()
        return
    }
    const resultado = await enviarDatos(evento.data)
    if (resultado.ok) {
        emit('guardado', resultado.data, props.conServicio && seguir.value)
    }
}

/* Isla dinámica al editar: cuántos cambios, guardar, descartar y deshacer. */
const cantidadCambios = computed(() => contarCambios(estado, base.value)
    + (whatsappInicial.value !== null && aceptaWhatsappCasilla.value !== whatsappInicial.value ? 1 : 0))

function descartarCambios() {
    Object.assign(estado, clonar(base.value))
    if (whatsappInicial.value !== null) {
        aceptaWhatsappCasilla.value = whatsappInicial.value
    }
    formulario.value?.clear()
    problema.value = null
}

/** «Deshacer»: vuelve a mandar lo de antes con la versión nueva (solo si lo de antes es válido). */
function deshacerHacia(anterior: EntradaCliente, guardado: Cliente): (() => Promise<Resultado<Cliente>>) | undefined {
    const salida = esquema.value.safeParse(anterior)
    if (!salida.success) {
        return undefined
    }
    const cuerpo = cuerpoCliente(salida.data, catalogo.value ? { catalogo: catalogo.value, guardados: guardado.campos_personalizados } : undefined)
    return async () => {
        const resultado = await clientesApi.editar(guardado.id, { ...cuerpo, version: guardado.version })
        if (resultado.ok) {
            props.alDeshacer?.(resultado.data)
        }
        return resultado
    }
}

async function guardarDesdeIsla(): Promise<ResultadoGuardarIsla> {
    const datos = await formulario.value?.validate({ silent: true, transform: true, nested: true })
    if (!datos) {
        return { ok: false, mensaje: 'No se guardó: revisa los campos marcados' }
    }
    const anterior = clonar(base.value)
    const resultado = await enviarDatos(datos as SalidaCliente)
    if (!resultado.ok) {
        return { ok: false, mensaje: mensajeIsla(resultado.problema) }
    }
    emit('guardado', resultado.data, false)
    return { ok: true, deshacer: deshacerHacia(anterior, resultado.data) }
}

const control = props.cliente
    ? useCambiosIsla({ cantidad: () => cantidadCambios.value, guardar: guardarDesdeIsla, descartar: descartarCambios, vigilar: () => estado, local: props.islaLocal })
    : null

onMounted(async () => {
    void cargarCatalogo()
    void cargarWhatsapp()
    if (!puede('zonas.ver')) {
        return
    }
    const resultado = await useZonas().listar()
    if (resultado.ok) {
        zonas.value = resultado.data
    }
})
</script>

<template>
    <UForm
        ref="formulario"
        :schema="esquema"
        :state="estado"
        :validate-on="VALIDAR_EN"
        class="flex w-full max-w-5xl flex-col gap-6"
        @submit="alEnviar"
    >
        <UAlert
            v-if="conflicto"
            color="warning"
            variant="subtle"
            icon="i-lucide-git-compare"
            title="Alguien más editó este cliente"
            description="Tus cambios no se guardaron. Carga la versión actual y vuelve a aplicarlos."
            :actions="[{ label: 'Cargar versión actual', color: 'warning', variant: 'outline', onClick: () => emit('recargar') }]"
        />
        <ProblemaAlerta
            v-else-if="problema && problema.status !== 422"
            :problema="problema"
        />
        <UAlert
            v-else-if="problema"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            title="Hay datos por corregir"
            description="Corrige los campos marcados en rojo y vuelve a guardar."
        />

        <div class="surface-card overflow-hidden">
            <FormularioSeccion
                titulo="Datos generales"
                descripcion="Cómo se llama y cómo se le contacta."
            >
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        name="nombre"
                        label="Nombre"
                        help="Aparece en el aviso de cobro, el recibo y la búsqueda."
                        required
                        class="sm:col-span-2"
                    >
                        <UInput
                            v-model="estado.nombre"
                            placeholder="Nombre completo o razón comercial"
                            autocomplete="off"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="tipo"
                        label="Tipo"
                    >
                        <USelect
                            v-model="estado.tipo"
                            :items="itemsTipo"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="canal_preferido"
                        label="Canal de avisos"
                        help="Por dónde le llegan los avisos de cobro, de corte y de reactivación."
                    >
                        <USelect
                            v-model="estado.canal_preferido"
                            :items="itemsCanal"
                            class="w-full"
                        />
                    </UFormField>

                    <div
                        v-if="puedeConsentir"
                        class="flex flex-col gap-2 sm:col-span-2"
                        data-prueba="campo-whatsapp"
                    >
                        <UCheckbox
                            v-model="aceptaWhatsappCasilla"
                            label="Acepta avisos por WhatsApp"
                            description="Cobros, cortes y reactivaciones por la mensajería de Iris. Si el cliente escribe BAJA en el chat, la baja manda."
                            :disabled="casillaWhatsappBloqueada || enviando"
                            data-prueba="acepta-whatsapp"
                        />
                        <ProblemaAlerta
                            v-if="problemaWhatsapp"
                            :problema="problemaWhatsapp"
                            :reintentar="problemaWhatsapp.status === 403 ? undefined : cargarWhatsapp"
                            :reintentando="cargandoWhatsapp"
                        />
                    </div>

                    <UFormField
                        name="telefono"
                        label="Teléfono"
                        help="Para buscarlo al cobrar y para contactarlo."
                    >
                        <UInput
                            v-model="estado.telefono"
                            type="tel"
                            inputmode="tel"
                            placeholder="5501 2000"
                            icon="i-lucide-phone"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="movil"
                        label="Móvil"
                    >
                        <UInput
                            v-model="estado.movil"
                            type="tel"
                            inputmode="tel"
                            placeholder="5512 3344"
                            icon="i-lucide-smartphone"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="email"
                        label="Correo"
                        help="Para enviarle el aviso de cobro y la factura electrónica."
                        class="sm:col-span-2"
                    >
                        <UInput
                            v-model="estado.email"
                            type="email"
                            placeholder="cliente@correo.gt"
                            icon="i-lucide-mail"
                            class="w-full"
                        />
                    </UFormField>
                </div>
            </FormularioSeccion>

            <FormularioSeccion
                titulo="Ubicación"
                descripcion="Dónde está el servicio y cómo llegar."
            >
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        v-if="puede('zonas.ver')"
                        name="zona"
                        label="Zona"
                        help="Agrupa clientes por sector para reportes, corte y la empresa que factura."
                    >
                        <USelect
                            v-model="estado.zona"
                            :items="itemsZona"
                            icon="i-lucide-map-pin"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="coordenadas"
                        label="Coordenadas"
                        hint="Opcional"
                    >
                        <UInput
                            v-model="estado.coordenadas"
                            placeholder="14.6349,-90.5069"
                            icon="i-lucide-locate"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="direccion"
                        label="Dirección"
                        help="Se propone como dirección de instalación de sus servicios."
                        class="sm:col-span-2"
                    >
                        <UTextarea
                            v-model="estado.direccion"
                            :rows="2"
                            autoresize
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="referencia"
                        label="Referencia"
                        hint="Opcional"
                        help="Cómo llegar. Se propone en sus servicios y la ve el técnico."
                        class="sm:col-span-2"
                    >
                        <UTextarea
                            v-model="estado.referencia"
                            :rows="2"
                            :maxlength="300"
                            autoresize
                            placeholder="Casa verde frente a la iglesia"
                            class="w-full"
                            data-prueba="cliente-referencia"
                        />
                    </UFormField>
                </div>
            </FormularioSeccion>

            <FormularioSeccion
                titulo="Datos fiscales"
                descripcion="Se usa en el aviso de cobro y en la factura electrónica (FEL)."
            >
                <UAlert
                    v-if="cliente?.nit_cui_invalido"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-badge-alert"
                    title="NIT o CUI por corregir"
                    description="El dígito verificador no cuadra (sirve para pruebas) o el número no pasó la validación al activar la localización fiscal. En producción la factura FEL sale como consumidor final hasta corregirlo."
                    class="mb-4"
                    data-prueba="nit-invalido"
                />
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        name="tipo_documento_fiscal"
                        label="Documento"
                    >
                        <USelect
                            v-model="estado.tipo_documento_fiscal"
                            :items="itemsDocumento"
                            class="w-full"
                        />
                    </UFormField>
                    <UFormField
                        name="nit_cui"
                        label="Número"
                        :required="estado.tipo_documento_fiscal !== 'cf'"
                        help="La factura electrónica (FEL) sale a nombre de este documento."
                        :description="estado.tipo_documento_fiscal === 'nit' ? 'Letras, dígitos y guiones; el dígito verificador se revisa como aviso.' : estado.tipo_documento_fiscal === 'cui' ? '13 dígitos del DPI.' : estado.tipo_documento_fiscal === 'pasaporte' ? '3 a 20 letras o dígitos.' : 'Consumidor final no lleva número.'"
                    >
                        <UFieldGroup class="w-full">
                            <UInput
                                v-model="estado.nit_cui"
                                :placeholder="PLACEHOLDER_DOCUMENTO[estado.tipo_documento_fiscal]"
                                :disabled="estado.tipo_documento_fiscal === 'cf'"
                                class="w-full font-mono"
                            />
                            <UButton
                                label="CF"
                                color="neutral"
                                variant="outline"
                                aria-label="Consumidor final"
                                @click="consumidorFinal"
                            />
                        </UFieldGroup>
                        <UAlert
                            v-if="avisoNit"
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-triangle-alert"
                            :description="avisoNit"
                            class="mt-2"
                            data-prueba="aviso-nit"
                        />
                    </UFormField>

                    <UFormField
                        name="pais_fiscal"
                        required
                        label="País"
                        description="NIT y CUI son de Guatemala; un extranjero usa pasaporte."
                    >
                        <UInput
                            v-model="estado.pais_fiscal"
                            maxlength="2"
                            class="w-full font-mono uppercase"
                        />
                    </UFormField>

                    <UFormField
                        name="nombre_fiscal"
                        label="Nombre fiscal"
                    >
                        <UInput
                            v-model="estado.nombre_fiscal"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="direccion_fiscal"
                        label="Dirección fiscal"
                        class="sm:col-span-2"
                    >
                        <UInput
                            v-model="estado.direccion_fiscal"
                            class="w-full"
                        />
                    </UFormField>

                    <UFormField
                        name="agente_retencion_iva"
                        description="Retiene IVA al pagar sus facturas."
                    >
                        <USwitch
                            v-model="estado.agente_retencion_iva"
                            label="Agente de retención de IVA"
                        />
                    </UFormField>
                    <UFormField
                        name="sector_publico"
                        description="Reglas propias de retención."
                    >
                        <USwitch
                            v-model="estado.sector_publico"
                            label="Sector público"
                        />
                    </UFormField>

                    <div class="sm:col-span-2">
                        <UButton
                            label="Copiar nombre y dirección"
                            icon="i-lucide-copy"
                            color="neutral"
                            variant="ghost"
                            size="sm"
                            @click="copiarAFiscal"
                        />
                    </div>
                </div>
            </FormularioSeccion>

            <FormularioSeccion
                v-if="problemaCatalogo || cargandoCatalogo || (catalogo && catalogo.length)"
                titulo="Datos adicionales"
                descripcion="Campos propios de la empresa (catálogo de campos personalizados)."
                data-prueba="cliente-campos-personalizados"
            >
                <ProblemaAlerta
                    v-if="problemaCatalogo"
                    :problema="problemaCatalogo"
                    :reintentar="cargarCatalogo"
                    :reintentando="cargandoCatalogo"
                />
                <USkeleton
                    v-else-if="cargandoCatalogo"
                    class="h-16 w-full"
                />
                <div
                    v-else-if="catalogo"
                    class="grid gap-4 sm:grid-cols-2"
                >
                    <UFormField
                        v-for="campo in catalogo"
                        :key="campo.clave"
                        :label="campo.tipo === 'booleano' ? undefined : campo.etiqueta"
                        :name="`campos_personalizados.${campo.clave}`"
                        :required="campo.requerido && campo.tipo !== 'booleano'"
                        :data-prueba="`campo-cliente-${campo.clave}`"
                    >
                        <USwitch
                            v-if="campo.tipo === 'booleano'"
                            :model-value="estado.campos_personalizados[campo.clave] === true"
                            :label="campo.etiqueta"
                            @update:model-value="valor => fijarCampo(campo.clave, valor)"
                        />
                        <UInputNumber
                            v-else-if="campo.tipo === 'numero'"
                            :model-value="numeroDe(estado.campos_personalizados[campo.clave])"
                            :format-options="{ useGrouping: false, maximumFractionDigits: 6 }"
                            class="w-full"
                            @update:model-value="valor => fijarCampo(campo.clave, typeof valor === 'number' ? valor : null)"
                        />
                        <USelect
                            v-else-if="campo.tipo === 'opcion'"
                            :model-value="textoDe(estado.campos_personalizados[campo.clave]) || undefined"
                            :items="opcionesDe(campo)"
                            placeholder="Elige una opción"
                            class="w-full"
                            @update:model-value="valor => fijarCampo(campo.clave, typeof valor === 'string' ? valor : '')"
                        />
                        <CampoFecha
                            v-else-if="campo.tipo === 'fecha'"
                            :model-value="textoDe(estado.campos_personalizados[campo.clave])"
                            class="w-full"
                            @update:model-value="valor => fijarCampo(campo.clave, valor)"
                        />
                        <UInput
                            v-else
                            :model-value="textoDe(estado.campos_personalizados[campo.clave])"
                            :maxlength="campo.tipo === 'texto' ? 500 : undefined"
                            class="w-full"
                            @update:model-value="valor => fijarCampo(campo.clave, String(valor ?? ''))"
                        />
                    </UFormField>
                </div>
            </FormularioSeccion>

            <!-- Al editar, Guardar y Descartar van en la isla dinámica (dentro del panel si es lateral). -->
            <IslaDinamica
                v-if="control && islaLocal"
                :control="control"
            />
            <FormularioAcciones v-if="!control">
                <UButton
                    label="Cancelar"
                    :icon="ICONOS.cancelar"
                    color="neutral"
                    variant="outline"
                    class="justify-center"
                    :disabled="enviando"
                    @click="emit('cancelar')"
                />
                <template v-if="conServicio && !editando">
                    <UButton
                        type="submit"
                        label="Crear cliente sin servicio"
                        icon="i-lucide-check"
                        color="neutral"
                        variant="outline"
                        class="justify-center"
                        :loading="enviando && !seguir"
                        :disabled="enviando"
                        @click="seguir = false"
                    />
                    <UButton
                        type="submit"
                        label="Siguiente: servicio"
                        trailing-icon="i-lucide-chevron-right"
                        class="glow-brand justify-center"
                        :loading="enviando && seguir"
                        :disabled="enviando"
                        data-prueba="alta-siguiente"
                        @click="seguir = true"
                    />
                </template>
                <UButton
                    v-else
                    type="submit"
                    label="Crear cliente"
                    icon="i-lucide-check"
                    class="glow-brand justify-center"
                    :loading="enviando"
                />
            </FormularioAcciones>
        </div>
    </UForm>
</template>
