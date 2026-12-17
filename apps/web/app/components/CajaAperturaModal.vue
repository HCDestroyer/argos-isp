<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * Abrir caja (diseño «Abrir y cerrar caja», aprobado por el PM el 16 dic 2026, tableros
 * `CajaTurno1216Abrir` y `CajaTurno1216AbrirMovil`; `cajas.abrir`). Es la misma ventana que el
 * cierre (`CajaCierreModal`): encabezado, conteo por billete y moneda, «Efectivo en caja» y pie.
 *
 * - «Debe haber» sale de `GET /cajas/:id/apertura`: lo que dejó el turno anterior (quién y cuándo)
 *   o, en el primer turno, el fondo fijo de la caja. Si no se puede leer no se muestra ninguna
 *   cifra inventada: se puede contar igual y la API calcula la diferencia (422
 *   `motivo_apertura_requerido` trae lo que debía haber y entonces se pide el motivo).
 * - Si no cuadra, motivo de la lista y nota obligatoria (recomendación 2 del PM: se abre igual, no
 *   se carga a nadie, queda en el turno y en el corte).
 * - `POST /cajas/:id/abrir` con `denominaciones` y `fondo_inicial` = su suma. No se imprime nada al
 *   abrir (recomendación 4): la apertura sale en el corte del cierre.
 * - Resultado con las tres cifras y «Empezar a cobrar»; aviso «Combinado»: vidrio verde si cuadra,
 *   sólido ámbar con «Ver el turno» si abre con diferencia.
 * - Ya abierta (409 o `turno_abierto` en la apertura): quién y a qué hora, sin guardar nada. Sin
 *   permiso (403): no puede abrir; puede cobrar por transferencia o depósito.
 *
 * Con `opciones` (Cobrar, sin caja elegida) se elige cuál abrir arriba del conteo.
 */
const props = withDefaults(defineProps<{
    caja?: Caja | null
    opciones?: Caja[]
}>(), {
    caja: null,
    opciones: () => [],
})

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [turno: TurnoCaja]
}>()

const usuario = useUsuarioActual()
const { puede } = usePermisos()
const toast = useToast()
/** Aviso que espera a que se cierre la ventana (teléfono). */
let avisoPendiente: Parameters<typeof toast.add>[0] | null = null

function mostrarAviso(aviso: Parameters<typeof toast.add>[0]) {
    if (avisoAlCerrarVentana()) {
        avisoPendiente = aviso
        return
    }
    toast.add(aviso)
}
const route = useRoute()

type Fase = 'contar' | 'hecho' | 'conflicto' | 'permiso'
const fase = ref<Fase>('contar')
const elegida = ref<number | undefined>(undefined)
const caja = computed<Caja | null>(() => props.caja ?? props.opciones.find(c => c.id === elegida.value) ?? null)
const itemsCaja = computed(() => (props.caja ? [props.caja] : props.opciones).map(c => ({ label: c.nombre, value: c.id })))
const conSelector = computed(() => !props.caja && props.opciones.length > 1)

const apertura = shallowRef<AperturaCaja | null>(null)
const cargando = ref(false)
const problemaApertura = ref<Problem | null>(null)
/** Lo que debía haber según el 422 `motivo_apertura_requerido` cuando la apertura no se pudo leer. */
const esperadoDelProblema = ref<Decimal | null>(null)

const conteo = ref<ConteoEfectivo>({})
const motivo = ref<MotivoApertura | null>(null)
const nota = ref('')
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const turno = shallowRef<TurnoCaja | null>(null)
const conflicto = ref<{ nombre: string | null, en: string | null, mio: boolean } | null>(null)
const confirmandoSalida = ref(false)
const momento = ref(new Date())
let clave = nuevaClaveIdempotencia()

const yo = computed(() => usuario.value?.id ?? null)
const contado = computed(() => totalConteo(conteo.value))
const esperado = computed(() => (apertura.value ? new Decimal(apertura.value.fondo_esperado) : esperadoDelProblema.value))
const diferencia = computed(() => (esperado.value ? contado.value.minus(esperado.value) : null))
const hayDiferencia = computed(() => Boolean(diferencia.value && !diferencia.value.isZero()))
const opcionesMotivo = computed(() => (apertura.value?.motivos ?? MOTIVOS_APERTURA).map(m => ({ valor: m.codigo, etiqueta: m.nombre })))
const hayConteo = computed(() => !contado.value.isZero() || Boolean(motivo.value) || nota.value.trim().length > 0)

const titulo = computed(() => (caja.value ? `Abrir ${caja.value.nombre}` : 'Abrir caja'))
const quien = computed(() => (usuario.value ? `${usuario.value.nombre} (tú)` : ''))
const subtitulo = computed(() => [quien.value, momentoEncabezado(momento.value)].filter(Boolean).join(' · '))
const subtituloMovil = computed(() => (fase.value === 'hecho' ? 'Abierta' : [quien.value, formatearHora(momento.value), 'antes de cobrar'].filter(Boolean).join(' · ')))
const pastilla = computed(() => {
    if (fase.value === 'hecho') {
        return { texto: 'Caja abierta', icono: 'i-lucide-check' }
    }
    return fase.value === 'permiso' ? null : { texto: 'Antes de cobrar', icono: 'i-lucide-lock-open' }
})

/** De dónde sale lo que debe haber: el turno anterior (quién y cuándo) o el fondo fijo. */
const filas = computed(() => {
    const datos = apertura.value
    if (!datos) {
        return []
    }
    const anterior = datos.turno_anterior
    if (datos.origen === 'turno_anterior' && anterior) {
        const detalle = [`turno #${anterior.id}`, anterior.cerrado_por_nombre, cuandoTurno(anterior.cerrado_en, momento.value).replace(' a las ', ' ')].filter(Boolean).join(' · ')
        return [{ etiqueta: 'Quedó al cerrar el turno anterior', detalle, valor: formatearQuetzales(datos.fondo_esperado) }]
    }
    return [{ etiqueta: 'Fondo fijo de la caja', detalle: 'primer turno de esta caja · Ajustes › Cajas y efectivo', valor: formatearQuetzales(datos.fondo_esperado) }]
})

const ayuda = computed(() => ({
    cuadra: apertura.value?.origen === 'fondo_fijo' ? 'Cuadra con el fondo fijo de la caja. Puedes abrir.' : 'Cuadra con lo que dejó el turno anterior. Puedes abrir.',
    diferencia: 'Vuelve a contar. Si sigue la diferencia, explica el motivo aquí abajo para abrir.',
}))

const faltaParaAbrir = computed<string | null>(() => {
    if (!caja.value) {
        return null
    }
    if (hayDiferencia.value && (!motivo.value || nota.value.trim().length < 3)) {
        return 'Hay diferencia: elige el motivo y escribe la nota.'
    }
    return null
})

function reiniciar() {
    fase.value = 'contar'
    conteo.value = {}
    motivo.value = null
    nota.value = ''
    problema.value = null
    turno.value = null
    conflicto.value = null
    confirmandoSalida.value = false
    esperadoDelProblema.value = null
    momento.value = new Date()
    clave = nuevaClaveIdempotencia()
}

/** Quién abrió la caja y cuándo, de un 409 `turno_abierto` (`errors[]`) o de la apertura. */
function conflictoDe(origen: Problem | NonNullable<AperturaCaja['turno_abierto']>) {
    if ('abierto_en' in origen) {
        return { nombre: origen.abierto_por_nombre, en: origen.abierto_en, mio: origen.abierto_por !== null && origen.abierto_por === yo.value }
    }
    const campo = (nombre: string) => origen.errors?.find(e => e.field === nombre)?.message ?? null
    const nombre = campo('abierto_por_nombre')
    return { nombre, en: campo('abierto_en'), mio: Boolean(nombre && nombre === usuario.value?.nombre) }
}

async function cargarApertura() {
    const id = caja.value?.id
    apertura.value = null
    problemaApertura.value = null
    if (!id) {
        return
    }
    cargando.value = true
    const resultado = await useCajas().apertura(id)
    if (caja.value?.id !== id) {
        return
    }
    cargando.value = false
    if (resultado.ok) {
        apertura.value = resultado.data
        if (resultado.data.turno_abierto) {
            conflicto.value = conflictoDe(resultado.data.turno_abierto)
            fase.value = 'conflicto'
        }
        return
    }
    if (resultado.problema.status === 403) {
        fase.value = 'permiso'
        return
    }
    problemaApertura.value = resultado.problema
}

watch(abierto, (valor) => {
    if (valor) {
        toast.remove(AVISO_TURNO)
        avisoPendiente = null
        elegida.value = props.opciones.length === 1 ? props.opciones[0]?.id : props.caja?.id
        reiniciar()
        void cargarApertura()
    }
    else if (avisoPendiente) {
        toast.add(avisoPendiente)
        avisoPendiente = null
    }
}, { immediate: true })

watch(() => caja.value?.id, () => {
    if (abierto.value) {
        esperadoDelProblema.value = null
        void cargarApertura()
    }
})

/** «Ver el turno»: Cajas › Cierres, donde está el turno con su apertura. */
function verTurno() {
    void navigateTo('/caja')
}

function avisar(resultado: TurnoCaja) {
    const nombre = caja.value?.nombre ?? 'Caja'
    const dif = resultado.diferencia_apertura ? new Decimal(resultado.diferencia_apertura) : null
    if (dif && !dif.isZero()) {
        const motivoTexto = nombreMotivoApertura(resultado.motivo_apertura)
        mostrarAviso({ ...avisoCombinado({
            gravedad: 'advertencia',
            importante: true,
            titulo: `${nombre} abierta con ${diferenciaConSigno(dif)}`,
            descripcion: `${motivoTexto ? `Motivo: ${motivoTexto.charAt(0).toLowerCase()}${motivoTexto.slice(1)}. ` : ''}Queda en el turno y en el corte de cierre.`,
            icono: 'i-lucide-triangle-alert',
            accion: puede('cajas.ver') ? { etiqueta: 'Ver el turno', alElegir: verTurno } : undefined,
        }), id: AVISO_TURNO })
        return
    }
    mostrarAviso({ ...avisoCombinado({
        gravedad: 'exito',
        titulo: `${nombre} abierta`,
        descripcion: `Fondo ${formatearQuetzales(resultado.fondo_inicial)}${dif ? ' · cuadra' : ''}`,
        icono: 'i-lucide-check',
    }), id: AVISO_TURNO })
}

async function abrir() {
    if (!caja.value || faltaParaAbrir.value || enviando.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await useCajas().abrir(caja.value.id, {
        fondo_inicial: contado.value.toFixed(2),
        denominaciones: denominacionesDelConteo(conteo.value),
        motivo: hayDiferencia.value ? motivo.value : null,
        nota: hayDiferencia.value ? nota.value.trim() : null,
    }, clave)
    enviando.value = false
    if (resultado.ok) {
        turno.value = resultado.data
        fase.value = 'hecho'
        void useMiCaja().refrescar()
        avisar(resultado.data)
        emit('hecho', resultado.data)
        return
    }
    const codigo = codigoProblema(resultado.problema)
    if (resultado.problema.status === 409 && codigo === 'turno_abierto') {
        conflicto.value = conflictoDe(resultado.problema)
        fase.value = 'conflicto'
        return
    }
    if (resultado.problema.status === 403) {
        fase.value = 'permiso'
        return
    }
    if (codigo === 'motivo_apertura_requerido') {
        // Sin la apertura leída, la API dice lo que debía haber: se muestra y se pide el motivo.
        const valor: unknown = Reflect.get(resultado.problema, 'esperado')
        if (typeof valor === 'string' && !apertura.value) {
            esperadoDelProblema.value = new Decimal(valor)
        }
    }
    problema.value = resultado.problema
    if (resultado.problema.status >= 400 && resultado.problema.status < 500) {
        clave = nuevaClaveIdempotencia()
    }
}

function cerrarVentana() {
    abierto.value = false
}

/** Salir: con algo contado pide confirmar (no se pierde el conteo con un clic fuera). */
function pedirSalir() {
    if (fase.value === 'contar' && hayConteo.value && !enviando.value) {
        confirmandoSalida.value = true
        return
    }
    if (!enviando.value) {
        cerrarVentana()
    }
}

const puedeCobrar = computed(() => puede('pagos.registrar'))

function empezarACobrar() {
    cerrarVentana()
    if (puedeCobrar.value && !route.path.startsWith('/cobro')) {
        void navigateTo('/cobro')
    }
}

function elegirOtra() {
    elegida.value = undefined
    reiniciar()
}

const lineaResultado = computed(() => {
    const t = turno.value
    if (!t) {
        return null
    }
    return [caja.value?.nombre, t.abierto_por_nombre ?? usuario.value?.nombre, formatearHora(t.abierto_en), `turno #${t.id}`].filter(Boolean).join(' · ')
})

const cifrasResultado = computed(() => {
    const t = turno.value
    if (!t) {
        return null
    }
    const dif = t.diferencia_apertura ?? null
    return {
        debia: t.fondo_esperado ? formatearQuetzales(t.fondo_esperado) : null,
        contaste: formatearQuetzales(t.fondo_inicial),
        diferencia: dif === null ? null : new Decimal(dif).isZero() ? 'Cuadra' : diferenciaConSigno(dif),
    }
})

const notaResultado = computed(() => {
    const t = turno.value
    if (!t?.diferencia_apertura || new Decimal(t.diferencia_apertura).isZero()) {
        return 'Tus cobros en efectivo entran a esta caja hasta que la cierres.'
    }
    const motivoTexto = nombreMotivoApertura(t.motivo_apertura)
    return `Queda a la vista en el turno y en el corte de cierre: «Abrió con ${diferenciaConSigno(t.diferencia_apertura)}${motivoTexto ? ` · ${motivoTexto}` : ''}».`
})

const textoConflicto = computed(() => {
    const datos = conflicto.value
    const cuando = datos?.en ? ` ${cuandoTurno(datos.en, momento.value)}` : ''
    if (datos?.mio) {
        return `Ya la abriste${cuando}. No se abrió otro turno y no se guardó este conteo.`
    }
    return `${datos?.nombre ?? 'Otra persona'} la abrió${cuando}. No se abrió otro turno y no se guardó tu conteo.`
})
const nombreConflicto = computed(() => conflicto.value?.nombre?.split(' ')[0] ?? 'quien la abrió')
</script>

<template>
    <UModal
        v-model:open="abierto"
        :dismissible="!enviando && !(fase === 'contar' && hayConteo)"
        :close="false"
        :ui="{ content: 'sm:max-w-modal-ancho sm:h-[min(50rem,calc(100dvh-2rem))] max-sm:h-dvh max-sm:max-h-dvh max-sm:rounded-none', header: 'gap-3', body: 'p-0 sm:p-0', footer: 'bg-(--ax-cabecera-tabla)' }"
        @close:prevent="pedirSalir"
    >
        <template #title>
            <CajaTurnoTitulo
                :texto="titulo"
                :subtitulo="subtitulo"
                :subtitulo-movil="subtituloMovil"
            />
        </template>
        <template #description>
            <span class="sr-only">Cuenta el efectivo con el que empieza la caja antes de cobrar</span>
        </template>
        <template #actions>
            <CajaTurnoAcciones
                :pastilla="pastilla"
                @salir="pedirSalir"
            />
        </template>

        <template #body>
            <CajaContarPaso
                v-if="fase === 'contar'"
                v-model="conteo"
                prueba="apertura-contar"
            >
                <template
                    v-if="conSelector"
                    #arriba
                >
                    <div class="grid gap-3 sm:grid-cols-2">
                        <UFormField
                            label="Caja"
                            required
                        >
                            <USelect
                                v-model="elegida"
                                :items="itemsCaja"
                                icon="i-lucide-wallet-cards"
                                placeholder="Elige la caja que vas a abrir"
                                class="w-full"
                                data-prueba="apertura-caja"
                            />
                        </UFormField>
                        <UFormField :label="caja ? 'Debe haber' : 'Lo verás al elegirla'">
                            <UInput
                                :model-value="apertura ? [formatearQuetzales(apertura.fondo_esperado), apertura.turno_anterior?.cerrado_por_nombre].filter(Boolean).join(' · ') : ''"
                                placeholder="Debe haber · quién la cerró"
                                disabled
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                </template>
                <template #tarjeta>
                    <CajaEfectivoTarjeta
                        :filas="filas"
                        :esperado="esperado"
                        :contado="contado"
                        :ayuda="ayuda"
                        :cargando="cargando"
                        :problema="problemaApertura && !esperadoDelProblema ? problemaApertura : null"
                        :reintentar="cargarApertura"
                        prefijo="apertura"
                    >
                        <template
                            v-if="!caja"
                            #vacio
                        >
                            <div class="flex flex-col items-center gap-3 px-2 py-6 text-center text-sm text-muted">
                                <span class="pastilla-icono bg-(--ax-tarjeta) text-muted">
                                    <UIcon
                                        name="i-lucide-wallet-cards"
                                        class="size-5"
                                    />
                                </span>
                                Elige la caja y aquí ves lo que dejó el turno anterior.
                            </div>
                        </template>
                    </CajaEfectivoTarjeta>
                </template>
                <template
                    v-if="(hayDiferencia && diferencia) || problema"
                    #debajo
                >
                    <div class="flex flex-col gap-3">
                        <CajaMotivoDiferencia
                            v-if="hayDiferencia && diferencia"
                            v-model:motivo="motivo"
                            v-model:nota="nota"
                            :diferencia="diferencia"
                            :opciones="opcionesMotivo"
                            prueba="apertura-motivo"
                        />
                        <ProblemaAlerta
                            v-if="problema"
                            :problema="problema"
                        />
                    </div>
                </template>
            </CajaContarPaso>

            <CajaTurnoResultado
                v-else-if="fase === 'hecho' && turno"
                :tono="cifrasResultado?.diferencia && cifrasResultado.diferencia !== 'Cuadra' ? 'advertencia' : 'exito'"
                :icono="cifrasResultado?.diferencia && cifrasResultado.diferencia !== 'Cuadra' ? 'i-lucide-triangle-alert' : 'i-lucide-check'"
                titulo="Caja abierta"
                :linea="lineaResultado"
                :cifras="cifrasResultado"
                :nota="notaResultado"
                prueba="resultado-apertura"
            >
                <template #acciones>
                    <UButton
                        :label="puedeCobrar ? 'Empezar a cobrar' : 'Listo'"
                        :icon="puedeCobrar ? 'i-lucide-banknote' : undefined"
                        size="lg"
                        class="glow-brand justify-center rounded-full px-6"
                        data-prueba="apertura-empezar"
                        @click="empezarACobrar"
                    />
                </template>
            </CajaTurnoResultado>

            <CajaTurnoResultado
                v-else-if="fase === 'conflicto'"
                tono="error"
                icono="i-lucide-lock"
                titulo="Esta caja ya está abierta"
                :linea="textoConflicto"
                prueba="apertura-conflicto"
            >
                <UAlert
                    color="error"
                    variant="subtle"
                    icon="i-lucide-lock"
                    class="max-w-xl text-start"
                    title="Una caja tiene un solo turno abierto a la vez."
                    :description="conflicto?.mio ? 'Cobra con el turno que ya tienes abierto y ciérralo al terminar.' : `Si ${nombreConflicto} ya no está en ventanilla, que cierre su turno o pide a tu supervisor que lo cierre.`"
                />
                <template #acciones>
                    <UButton
                        v-if="conSelector"
                        label="Elegir otra caja"
                        color="neutral"
                        variant="outline"
                        class="justify-center rounded-full"
                        @click="elegirOtra"
                    />
                    <UButton
                        :label="puedeCobrar ? 'Ir a Cobrar' : 'Entendido'"
                        :icon="puedeCobrar ? 'i-lucide-banknote' : undefined"
                        class="glow-brand justify-center rounded-full"
                        @click="empezarACobrar"
                    />
                </template>
            </CajaTurnoResultado>

            <CajaTurnoResultado
                v-else-if="fase === 'permiso'"
                tono="neutral"
                icono="i-lucide-lock"
                titulo="No puedes abrir cajas"
                linea="Tu usuario no tiene el permiso «Abrir caja». Pídeselo a un administrador. Mientras tanto puedes cobrar por transferencia o depósito, que no pasan por la caja."
                prueba="apertura-permiso"
            >
                <template #acciones>
                    <UButton
                        label="Entendido"
                        color="neutral"
                        variant="outline"
                        class="justify-center rounded-full"
                        @click="cerrarVentana"
                    />
                </template>
            </CajaTurnoResultado>
        </template>

        <template
            v-if="fase === 'contar'"
            #footer
        >
            <CajaTurnoPie
                v-if="confirmandoSalida"
                texto="Si sales, se pierde lo que contaste."
                prefijo="apertura"
            >
                <UButton
                    label="Seguir contando"
                    color="neutral"
                    variant="ghost"
                    class="flex-1 justify-center rounded-full sm:flex-none"
                    @click="confirmandoSalida = false"
                />
                <UButton
                    label="Salir sin abrir"
                    color="error"
                    variant="soft"
                    class="flex-1 justify-center rounded-full sm:flex-none"
                    data-prueba="apertura-salir"
                    @click="cerrarVentana"
                />
            </CajaTurnoPie>
            <CajaTurnoPie
                v-else
                :contado="caja ? contado : null"
                :esperado="esperado"
                :sin-esperado="Boolean(problemaApertura) && !esperado"
                :texto="caja ? null : 'Elige la caja para empezar'"
                :falta="faltaParaAbrir"
                prefijo="apertura"
            >
                <UButton
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    class="shrink-0 justify-center rounded-full"
                    :disabled="enviando"
                    @click="pedirSalir"
                />
                <UButton
                    :label="enviando ? 'Abriendo…' : caja ? `Abrir caja con ${formatearQuetzales(contado)}` : 'Abrir caja'"
                    icon="i-lucide-lock-open"
                    class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                    :loading="enviando"
                    :disabled="!caja || Boolean(faltaParaAbrir) || cargando"
                    data-prueba="confirmar-apertura"
                    @click="abrir"
                />
            </CajaTurnoPie>
        </template>
    </UModal>
</template>
