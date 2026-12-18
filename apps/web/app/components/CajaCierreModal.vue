<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * Cierre del turno de una caja de cobros en 3 pasos (tableros NuevoCierreCaja y PlanCajas,
 * `cajas.cerrar`; decisión del PM del 29 nov: el último paso es «Entregar», como en PlanCajas):
 *
 * 1. **Contar**: billetes y monedas; al lado, lo que debe haber según el resumen del turno
 *    (`GET /cajas/turno-actual/resumen`) y si falta o sobra.
 * 2. **Revisar**: lo cobrado por método y el motivo si hay diferencia (obligatorio).
 * 3. **Entregar**: lo contado, lo que queda en la caja para dar cambio (el fondo fijo: el de la caja
 *    o el de la empresa, `GET /cajas/ajustes`) y a quién se entrega el resto: las personas que da
 *    `GET /cajas/receptores` (con `cajas.recibir_entrega`), o «Lo deposito yo» si la empresa lo permite. «Cerrar y entregar»
 *    llama `POST /cajas/:id/cerrar` con `entregado_a` (sin `fondo_siguiente`: la API deja el fondo
 *    fijo, B1) y la API registra la entrega (`caja.entregada`).
 *
 * Después se muestra el resultado oficial (diferencia de la API, entrega e imprimir el corte).
 * Si el resumen no se puede leer no se muestra ningún «debe haber» inventado: se puede contar y
 * cerrar igual, y la API calcula la diferencia.
 *
 * Diseño «Abrir y cerrar caja» (aprobado por el PM el 16 dic 2026, tableros `CajaTurno1216Cerrar`
 * y `CajaTurno1216CerrarMovil`): la misma ventana que abrir (`CajaAperturaModal`), sin encogerse
 * en ningún paso, con el mismo encabezado, conteo, «Efectivo en caja», motivo, pie y resultado
 * (Debía haber · Contaste · Diferencia). Con algo contado no se cierra con un clic fuera y
 * «Cancelar» pide confirmar. Si otra persona ya cerró el turno (409 `sin_turno_abierto`), dice
 * quién y cuándo, sin guardar nada. Aviso «Combinado»: vidrio verde si cuadra, sólido ámbar con
 * «Ver el corte» si hay diferencia.
 */
const props = defineProps<{
    caja: Caja
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [turno: TurnoCaja]
}>()

const usuario = useUsuarioActual()
const { puede } = usePermisos()
const impresion = useImpresionCaja()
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

/** 1 Contar, 2 Revisar, 3 Entregar; 4 = cerrada (resultado de la API). */
const paso = ref<1 | 2 | 3 | 4>(1)
const resumen = shallowRef<ResumenTurnoCaja | null>(null)
const cargando = ref(false)
const problemaResumen = ref<Problem | null>(null)
const conteo = ref<ConteoEfectivo>({})
const motivoTipo = ref<string | null>(null)
const nota = ref('')
const entregadoA = ref<number | undefined>(undefined)
const ajustes = shallowRef<AjustesCajas | null>(null)
const problemaAjustes = ref<Problem | null>(null)
const cargandoAjustes = ref(false)
const receptores = shallowRef<ReceptoresEntrega | null>(null)
const problemaReceptores = ref<Problem | null>(null)
const cargandoReceptores = ref(false)
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const cerrado = shallowRef<TurnoCaja | null>(null)
/** 409 `sin_turno_abierto`: quién cerró el turno y cuándo (no se guardó nada). */
const conflicto = ref<{ nombre: string | null, en: string | null, mio: boolean } | null>(null)
const confirmandoSalida = ref(false)
let clave = nuevaClaveIdempotencia()

const MOTIVOS = ['Faltó cambio', 'Error al cobrar', 'Billete falso', 'Otro'].map(m => ({ valor: m, etiqueta: m }))
const PASOS = ['Contar', 'Revisar', 'Entregar'] as const

const yo = computed(() => usuario.value?.id ?? null)
const contado = computed(() => totalConteo(conteo.value))
const esperado = computed(() => (resumen.value ? new Decimal(resumen.value.esperado) : null))
const diferencia = computed(() => (esperado.value ? contado.value.minus(esperado.value) : null))
const hayDiferencia = computed(() => Boolean(diferencia.value && !diferencia.value.isZero()))
const motivo = computed(() => [motivoTipo.value, nota.value.trim()].filter(Boolean).join(': '))

/** Fondo fijo con el que queda la caja: el propio o, sin él, el fondo de cambio de la empresa. */
const fondoFijo = computed(() => {
    const valor = props.caja.fondo_fijo_efectivo ?? props.caja.fondo_fijo ?? ajustes.value?.fondo_cobros
    return valor ? new Decimal(valor) : null
})
const reparto = computed(() => (fondoFijo.value ? repartoCierre(contado.value, fondoFijo.value) : null))
const hayEntrega = computed(() => Boolean(reparto.value?.entrega.gt(0)))
/** Personas que pueden recibir el efectivo («Nombre · Rol») y, si la empresa lo permite, «Lo deposito yo». */
const opcionesEntrega = computed(() => [
    ...(receptores.value?.data ?? []).filter(r => r.id !== yo.value).map(r => ({ label: etiquetaReceptor(r), value: r.id })),
    ...(receptores.value?.autoentrega && yo.value !== null ? [{ label: 'Lo deposito yo', value: yo.value }] : []),
])
const esAutoentrega = computed(() => entregadoA.value !== undefined && entregadoA.value === yo.value)
const nombreReceptor = computed(() => opcionesEntrega.value.find(o => o.value === entregadoA.value)?.label.split(' · ')[0] ?? null)

const hayConteo = computed(() => !contado.value.isZero() || Boolean(motivoTipo.value) || nota.value.trim().length > 0)

/** Quién abrió el turno, con «(tú)» si es el usuario. */
const quienAbrio = computed(() => {
    const nombre = resumen.value?.abierto_por_nombre ?? props.caja.turno_abierto_por_nombre ?? null
    const mio = resumen.value ? resumen.value.abierto_por === yo.value : nombre === usuario.value?.nombre
    return nombre ? `${nombre}${mio ? ' (tú)' : ''}` : null
})
const abiertoEn = computed(() => resumen.value?.abierto_en ?? props.caja.turno_abierto_en ?? null)
const subtitulo = computed(() => [quienAbrio.value, abiertoEn.value ? `abierta ${formatearHora(abiertoEn.value)}` : null, abiertoEn.value ? duracionTurno(abiertoEn.value) : null].filter(Boolean).join(' · '))
const subtituloMovil = computed(() => (paso.value === 4
    ? 'Cerrada'
    : [`Paso ${paso.value} de 3 · ${PASOS[paso.value - 1]}`, abiertoEn.value ? `abierta ${formatearHora(abiertoEn.value)}` : null].filter(Boolean).join(' · ')))

/** «Efectivo en caja» del paso Contar: el fondo con el que abrió, lo que entró y lo que salió. */
const filasEfectivo = computed(() => {
    const r = resumen.value
    if (!r) {
        return []
    }
    const otros = new Decimal(r.ingresos.monto).minus(r.ingresos.cobros_efectivo.monto)
    return [
        { etiqueta: 'Fondo inicial', detalle: textoApertura(r, r.abierto_por === yo.value), valor: formatearQuetzales(r.fondo_inicial) },
        { etiqueta: `Cobros en efectivo (${r.efectivo_cobrado.cantidad})`, valor: formatearQuetzales(r.efectivo_cobrado.monto) },
        ...(otros.gt(0) ? [{ etiqueta: 'Otros ingresos', valor: formatearQuetzales(otros) }] : []),
        {
            etiqueta: `Depósitos y pagos en efectivo${r.retiros.cantidad ? ` (${r.retiros.cantidad})` : ''}`,
            valor: new Decimal(r.retiros.monto).isZero() ? formatearQuetzales('0.00') : `− ${formatearQuetzales(r.retiros.monto)}`,
        },
    ]
})

/** Cobros por método (paso 2): efectivo contado; los demás se concilian en Bancos. */
const METODOS_CIERRE: Record<string, { etiqueta: string, icono: string, detalle: string }> = {
    caja: { etiqueta: 'Efectivo', icono: 'i-lucide-banknote', detalle: 'contado' },
    debito: { etiqueta: 'Tarjeta', icono: 'i-lucide-credit-card', detalle: 'cuadrar con el cierre del POS' },
    transferencia: { etiqueta: 'Transferencias', icono: 'i-lucide-zap', detalle: 'se concilian en Bancos' },
    ach: { etiqueta: 'ACH', icono: 'i-lucide-zap', detalle: 'se concilian en Bancos' },
    deposito: { etiqueta: 'Depósitos', icono: 'i-lucide-landmark', detalle: 'se concilian en Bancos' },
    remesa: { etiqueta: 'Remesas', icono: 'i-lucide-send', detalle: 'se concilian en Bancos' },
    agente: { etiqueta: 'Agente bancario', icono: 'i-lucide-store', detalle: 'los liquida el proveedor' },
}
const porMetodo = computed(() => (resumen.value?.cobros.por_metodo ?? []).map(m => ({
    ...m,
    ...(METODOS_CIERRE[m.metodo] ?? { etiqueta: m.metodo, icono: 'i-lucide-circle-dollar-sign', detalle: '' }),
})))

async function cargarResumen() {
    if (!puede('cajas.ver')) {
        return
    }
    cargando.value = true
    problemaResumen.value = null
    const resultado = await useCajas().resumen(props.caja.id)
    cargando.value = false
    resumen.value = resultado.ok ? resultado.data : null
    problemaResumen.value = resultado.ok ? null : resultado.problema
}

/** `GET /cajas/ajustes`: fondo de cambio de la empresa (si la caja no tiene uno propio) y «lo deposito yo». */
async function cargarAjustes() {
    if (!puede('cajas.ver')) {
        return
    }
    cargandoAjustes.value = true
    problemaAjustes.value = null
    const resultado = await useCustodia().ajustes()
    cargandoAjustes.value = false
    ajustes.value = resultado.ok ? resultado.data : null
    problemaAjustes.value = resultado.ok ? null : resultado.problema
}

/** `GET /cajas/receptores`: quién puede recibir el efectivo de esta caja y si se permite «Lo deposito yo». */
async function cargarReceptores() {
    cargandoReceptores.value = true
    problemaReceptores.value = null
    const resultado = await useCustodia().receptores(props.caja.id)
    cargandoReceptores.value = false
    receptores.value = resultado.ok ? resultado.data : null
    problemaReceptores.value = resultado.ok ? null : resultado.problema
}

watch(abierto, (valor) => {
    if (valor) {
        toast.remove(AVISO_TURNO)
        avisoPendiente = null
        paso.value = 1
        conteo.value = {}
        motivoTipo.value = null
        nota.value = ''
        entregadoA.value = undefined
        problema.value = null
        cerrado.value = null
        conflicto.value = null
        confirmandoSalida.value = false
        clave = nuevaClaveIdempotencia()
        void cargarResumen()
        void cargarAjustes()
        void cargarReceptores()
    }
    else if (avisoPendiente) {
        toast.add(avisoPendiente)
        avisoPendiente = null
    }
}, { immediate: true })

/** Con una sola opción (p. ej. solo «Lo deposito yo»), ya queda elegida. */
watch(opcionesEntrega, (opciones) => {
    if (entregadoA.value === undefined && opciones.length === 1) {
        entregadoA.value = opciones[0]?.value
    }
})

const errorPaso2 = computed<string | null>(() => {
    if (hayDiferencia.value && motivo.value.length < 3) {
        return 'Hay diferencia: elige el motivo y escribe la nota.'
    }
    return null
})

const errorPaso3 = computed<string | null>(() => {
    if (!reparto.value) {
        return 'Sin el fondo fijo no se sabe cuánto entregas: reintenta leer los ajustes de cajas.'
    }
    if (hayEntrega.value && entregadoA.value === undefined) {
        return 'Elige a quién se lo entregas.'
    }
    return null
})

async function cerrar() {
    if (errorPaso2.value || errorPaso3.value || enviando.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await useCajas().cerrar(props.caja.id, {
        contado: contado.value.toFixed(2),
        denominaciones: denominacionesDelConteo(conteo.value),
        motivo: motivo.value || null,
        ...(hayEntrega.value && entregadoA.value !== undefined ? { entregado_a: entregadoA.value } : {}),
    }, clave)
    enviando.value = false
    if (!resultado.ok) {
        if (resultado.problema.status === 409 && codigoProblema(resultado.problema) === 'sin_turno_abierto') {
            const campo = (nombre: string) => resultado.problema.errors?.find(e => e.field === nombre)?.message ?? null
            const nombre = campo('cerrado_por_nombre')
            conflicto.value = { nombre, en: campo('cerrado_en'), mio: Boolean(nombre && nombre === usuario.value?.nombre) }
            void useMiCaja().refrescar()
            return
        }
        problema.value = resultado.problema
        if (resultado.problema.status >= 400 && resultado.problema.status < 500 && resultado.problema.status !== 409) {
            clave = nuevaClaveIdempotencia()
        }
        return
    }
    cerrado.value = resultado.data
    paso.value = 4
    void useMiCaja().refrescar()
    avisar(resultado.data)
    emit('hecho', resultado.data)
}

function verCorte() {
    void navigateTo('/caja')
}

/** Aviso «Combinado»: vidrio verde si cuadra; sólido ámbar con «Ver el corte» si hay diferencia. */
function avisar(turno: TurnoCaja) {
    const dif = turno.diferencia ? new Decimal(turno.diferencia) : null
    if (dif && !dif.isZero()) {
        const tipo = (turno.motivo ?? '').split(':')[0]?.trim().replace(/\.$/, '') ?? ''
        const motivoTexto = tipo ? `Motivo: ${tipo.charAt(0).toLowerCase()}${tipo.slice(1)}. ` : ''
        mostrarAviso({ ...avisoCombinado({
            gravedad: 'advertencia',
            importante: true,
            titulo: `${props.caja.nombre} cerrada con ${diferenciaConSigno(dif)}`,
            descripcion: `${motivoTexto}Queda en el corte #${turno.id} a tu nombre.`,
            icono: 'i-lucide-triangle-alert',
            accion: puede('cajas.ver') ? { etiqueta: 'Ver el corte', alElegir: verCorte } : undefined,
        }), id: AVISO_TURNO })
        return
    }
    const monto = turno.entregado_monto ? formatearQuetzales(turno.entregado_monto) : null
    const entrega = monto && turno.entregado_a
        ? turno.entregado_a === turno.cerrado_por ? `${monto} en tu custodia` : `${monto} por recibir de ${turno.entregado_a_nombre ?? 'quien recibe'}`
        : null
    mostrarAviso({ ...avisoCombinado({
        gravedad: 'exito',
        titulo: `${props.caja.nombre} cerrada`,
        descripcion: [dif ? 'Cuadra' : null, entrega].filter(Boolean).join(' · ') || undefined,
        icono: 'i-lucide-check',
    }), id: AVISO_TURNO })
}

function cerrarVentana() {
    abierto.value = false
}

/** Salir: con algo contado pide confirmar (no se pierde el conteo con un clic fuera). */
function pedirSalir() {
    if (paso.value < 4 && !conflicto.value && hayConteo.value && !enviando.value) {
        confirmandoSalida.value = true
        return
    }
    if (!enviando.value) {
        cerrarVentana()
    }
}

const lineaResultado = computed(() => {
    const t = cerrado.value
    if (!t) {
        return null
    }
    return [props.caja.nombre, t.cerrado_por_nombre ?? t.abierto_por_nombre, `${formatearHora(t.abierto_en)} a ${t.cerrado_en ? formatearHora(t.cerrado_en) : '—'}`, `corte #${t.id}`].filter(Boolean).join(' · ')
})

const cifrasResultado = computed(() => {
    const t = cerrado.value
    if (!t) {
        return null
    }
    return {
        debia: t.esperado ? formatearQuetzales(t.esperado) : null,
        contaste: t.contado ? formatearQuetzales(t.contado) : null,
        diferencia: t.diferencia ? (new Decimal(t.diferencia).isZero() ? 'Cuadra' : diferenciaConSigno(t.diferencia)) : null,
    }
})
const conDiferencia = computed(() => Boolean(cerrado.value?.diferencia && !new Decimal(cerrado.value.diferencia).isZero()))

const textoConflicto = computed(() => {
    const datos = conflicto.value
    const cuando = datos?.en ? ` ${cuandoTurno(datos.en)}` : ''
    if (datos?.mio) {
        return `Ya lo cerraste${cuando}. No se guardó este conteo ni se entregó nada.`
    }
    return `${datos?.nombre ?? 'Otra persona'} lo cerró${cuando}. No se guardó tu conteo ni se entregó nada.`
})
const nombreConflicto = computed(() => conflicto.value?.nombre?.split(' ')[0] ?? 'quien lo cerró')

/** Efectivo que salió de la caja con el cierre (lo que no quedó de fondo), según la API. */
const entregado = computed(() => {
    const turno = cerrado.value
    if (!turno?.contado) {
        return null
    }
    return turno.entregado_monto ?? new Decimal(turno.contado).minus(turno.fondo_siguiente ?? turno.contado).toFixed(2)
})

const imprimiendo = ref<FormatoImpresion | null>(null)
async function imprimirCorte(formato: FormatoImpresion) {
    imprimiendo.value = formato
    await nextTick()
    if (typeof window.print === 'function') {
        window.print()
    }
    imprimiendo.value = null
}
const formatoCaja = computed(() => impresion.formatoDe(props.caja.id))
</script>

<template>
    <UModal
        v-model:open="abierto"
        :dismissible="!enviando && !(paso < 4 && !conflicto && (hayConteo || paso > 1))"
        :close="false"
        :ui="{ content: 'sm:max-w-modal-ancho sm:h-[min(50rem,calc(100dvh-2rem))] max-sm:h-dvh max-sm:max-h-dvh max-sm:rounded-none', header: 'gap-3', body: 'p-0 sm:p-0', footer: 'bg-(--ax-cabecera-tabla)' }"
        @close:prevent="pedirSalir"
    >
        <template #title>
            <CajaTurnoTitulo
                :texto="`Cerrar ${caja.nombre}`"
                :subtitulo="subtitulo"
                :subtitulo-movil="subtituloMovil"
            />
        </template>
        <template #description>
            <span class="sr-only">Contar el efectivo, revisar el día y cerrar la caja</span>
        </template>
        <template #actions>
            <CajaTurnoAcciones
                :pasos="paso < 4 && !conflicto ? PASOS : []"
                :paso="paso"
                :pastilla="paso === 4 ? { texto: 'Turno cerrado', icono: 'i-lucide-check' } : null"
                @salir="pedirSalir"
            />
        </template>

        <template #body>
            <!-- Ya cerrado por otra persona (409): quién y cuándo; no se guardó nada. -->
            <CajaTurnoResultado
                v-if="conflicto"
                tono="error"
                icono="i-lucide-lock"
                titulo="Este turno ya está cerrado"
                :linea="textoConflicto"
                prueba="cierre-conflicto"
            >
                <UAlert
                    color="error"
                    variant="subtle"
                    icon="i-lucide-lock"
                    class="max-w-xl text-start"
                    title="Una caja tiene un solo turno abierto a la vez."
                    :description="conflicto.mio ? 'El corte de ese cierre es el que vale.' : `Si tu conteo era distinto, habla con ${nombreConflicto}: la diferencia quedó en su corte.`"
                />
                <template #acciones>
                    <UButton
                        v-if="puede('cajas.ver')"
                        label="Ver su corte"
                        :icon="ICONOS.imprimir"
                        color="neutral"
                        variant="outline"
                        class="justify-center rounded-full"
                        @click="cerrarVentana(); verCorte()"
                    />
                    <UButton
                        label="Entendido"
                        class="glow-brand justify-center rounded-full"
                        @click="cerrarVentana"
                    />
                </template>
            </CajaTurnoResultado>

            <!-- Paso 1: contar el efectivo (el mismo conteo y la misma tarjeta que al abrir). -->
            <CajaContarPaso
                v-else-if="paso === 1"
                v-model="conteo"
                prueba="cierre-paso-contar"
            >
                <template #tarjeta>
                    <CajaEfectivoTarjeta
                        :filas="filasEfectivo"
                        :esperado="esperado"
                        :contado="contado"
                        :ayuda="{ cuadra: 'Todo cuadra. Puedes revisar y cerrar.', diferencia: 'Vuelve a contar. Si la diferencia sigue, en el siguiente paso explicas el motivo.' }"
                        :cargando="cargando"
                        :problema="problemaResumen"
                        :reintentar="cargarResumen"
                        prefijo="cierre"
                    />
                </template>
            </CajaContarPaso>

            <!-- Paso 2: revisar el día. -->
            <div
                v-else-if="paso === 2"
                class="flex flex-col gap-4 p-4 sm:p-5"
                data-prueba="cierre-paso-revisar"
            >
                <h3 class="text-[0.9375rem] font-bold text-highlighted">
                    Revisa el día
                </h3>
                <ProblemaAlerta
                    v-if="problemaResumen"
                    :problema="problemaResumen"
                    :reintentar="cargarResumen"
                    :reintentando="cargando"
                />
                <div
                    v-else-if="resumen"
                    class="overflow-hidden rounded-2xl border border-(--ax-borde)"
                >
                    <div class="flex justify-between bg-(--ax-cabecera-tabla) px-4 py-2 text-mini font-semibold tracking-wider text-muted uppercase">
                        <span class="sm:ps-12">Método</span>
                        <span>Total</span>
                    </div>
                    <ul
                        class="divide-y divide-(--ax-borde)"
                        aria-label="Cobros del turno por método"
                    >
                        <li
                            v-for="m in porMetodo"
                            :key="m.metodo"
                            class="flex items-center gap-3 px-4 py-3"
                            :data-metodo="m.metodo"
                        >
                            <span class="pastilla-icono size-9 shrink-0 bg-primary/10 text-primary">
                                <UIcon
                                    :name="m.icono"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">{{ m.etiqueta }}</span>
                                <span class="text-xs text-muted">{{ m.cantidad }} {{ m.cantidad === 1 ? 'cobro' : 'cobros' }}<template v-if="m.detalle"> · {{ m.detalle }}</template></span>
                            </span>
                            <UBadge
                                v-if="m.metodo === 'caja' && diferencia"
                                :label="etiquetaCuadre(diferencia)"
                                :color="colorDiferencia(diferencia)"
                                :icon="iconoDiferencia(diferencia)"
                                variant="subtle"
                                size="sm"
                                class="rounded-full max-sm:hidden"
                            />
                            <UBadge
                                v-else-if="m.metodo !== 'caja'"
                                label="Informativo"
                                icon="i-lucide-info"
                                color="neutral"
                                variant="subtle"
                                size="sm"
                                class="rounded-full max-sm:hidden"
                            />
                            <span class="w-28 text-end font-bold tabular-nums text-highlighted">{{ formatearQuetzales(m.monto) }}</span>
                        </li>
                        <li
                            v-if="!porMetodo.length"
                            class="px-4 py-3 text-sm text-muted"
                        >
                            Sin cobros en este turno.
                        </li>
                    </ul>
                    <div class="flex items-center gap-2 border-t border-(--ax-borde) bg-(--ax-cabecera-tabla) px-4 py-3">
                        <span class="font-bold text-highlighted sm:ps-12">Total cobrado hoy</span>
                        <span class="flex-1 text-end text-xs text-muted">{{ resumen.cobros.cantidad }} {{ resumen.cobros.cantidad === 1 ? 'cobro' : 'cobros' }}</span>
                        <span
                            class="w-28 text-end text-lg font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-total-cobrado"
                        >{{ formatearQuetzales(resumen.cobros.monto) }}</span>
                    </div>
                </div>

                <!-- Certificación opcional al cobrar (C3, tablero `CertCajaCierre`): no detiene el cierre. -->
                <div
                    v-if="resumen?.facturas"
                    class="overflow-hidden rounded-2xl border border-(--ax-borde)"
                    data-prueba="cierre-facturas"
                >
                    <div class="flex justify-between bg-(--ax-cabecera-tabla) px-4 py-2 text-mini font-semibold tracking-wider text-muted uppercase">
                        <span>Facturas de este turno</span>
                        <span>Total</span>
                    </div>
                    <ul
                        class="divide-y divide-(--ax-borde)"
                        aria-label="Facturas de este turno"
                    >
                        <li class="flex items-center gap-3 px-4 py-3">
                            <span class="pastilla-icono size-9 shrink-0 bg-success/10 text-success">
                                <UIcon
                                    name="i-lucide-shield-check"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">Certificadas</span>
                                <span class="text-xs text-muted">{{ resumen.facturas.certificadas.cantidad }} {{ resumen.facturas.certificadas.cantidad === 1 ? 'factura' : 'facturas' }} · el cliente ya tiene su factura</span>
                            </span>
                            <UBadge
                                label="En la SAT"
                                icon="i-lucide-check"
                                color="success"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                            <span class="w-28 text-end font-bold tabular-nums text-highlighted">{{ formatearQuetzales(resumen.facturas.certificadas.monto) }}</span>
                        </li>
                        <li
                            class="flex items-center gap-3 px-4 py-3"
                            data-prueba="cierre-sin-certificar"
                        >
                            <span class="pastilla-icono size-9 shrink-0 bg-warning/15 text-warning">
                                <UIcon
                                    name="i-lucide-clock"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">Sin certificar</span>
                                <span class="text-xs text-muted">{{ resumen.facturas.sin_certificar.cantidad }} {{ resumen.facturas.sin_certificar.cantidad === 1 ? 'factura' : 'facturas' }}</span>
                            </span>
                            <UBadge
                                v-if="resumen.facturas.sin_certificar.cantidad"
                                label="Quedan pendientes"
                                icon="i-lucide-clock"
                                color="warning"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                            <span class="w-28 text-end font-bold tabular-nums text-highlighted">{{ formatearQuetzales(resumen.facturas.sin_certificar.monto) }}</span>
                        </li>
                    </ul>
                    <div class="flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3">
                        <span class="font-bold text-highlighted">Total facturado y cobrado</span>
                        <span class="flex-1 text-end text-xs text-muted">{{ resumen.facturas.certificadas.cantidad + resumen.facturas.sin_certificar.cantidad }} facturas</span>
                        <span class="w-28 text-end text-lg font-bold tabular-nums text-highlighted">{{ formatearQuetzales(new Decimal(resumen.facturas.certificadas.monto).plus(resumen.facturas.sin_certificar.monto)) }}</span>
                    </div>
                </div>
                <UAlert
                    v-if="resumen?.facturas?.sin_certificar.cantidad"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="No detienen el cierre."
                    :description="`${resumen.facturas.sin_certificar.cantidad === 1 ? 'La factura sigue' : `Las ${resumen.facturas.sin_certificar.cantidad} siguen`} en Fiscal › Por certificar para que contabilidad las certifique.`"
                    data-prueba="cierre-por-certificar"
                />

                <CajaMotivoDiferencia
                    v-if="hayDiferencia && diferencia"
                    v-model:motivo="motivoTipo"
                    v-model:nota="nota"
                    :diferencia="diferencia"
                    :opciones="MOTIVOS"
                    prueba="cierre-motivo"
                />
                <UAlert
                    v-else-if="diferencia"
                    color="success"
                    variant="subtle"
                    icon="i-lucide-circle-check"
                    title="El efectivo cuadra."
                    description="No hace falta explicar nada."
                    data-prueba="cierre-cuadra"
                />

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </div>

            <!-- Paso 3: entregar (tablero PlanCajas), en la misma ventana, centrado. -->
            <div
                v-else-if="paso === 3"
                class="mx-auto flex w-full max-w-xl flex-col gap-4 p-4 sm:p-5"
                data-prueba="cierre-paso-entregar"
            >
                <ProblemaAlerta
                    v-if="problemaAjustes"
                    :problema="problemaAjustes"
                    :reintentar="cargarAjustes"
                    :reintentando="cargandoAjustes"
                />
                <USkeleton
                    v-if="!fondoFijo && !problemaAjustes"
                    class="h-32 w-full"
                />
                <dl
                    v-if="reparto"
                    class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) px-4 text-sm"
                    data-prueba="cierre-reparto"
                >
                    <div class="flex items-center justify-between gap-2 py-3">
                        <dt class="text-muted">
                            Contaste
                        </dt>
                        <dd class="flex shrink-0 items-center gap-2 whitespace-nowrap">
                            <span
                                class="font-bold tabular-nums text-highlighted"
                                data-prueba="cierre-contaste"
                            >{{ formatearQuetzales(contado) }}</span>
                            <UBadge
                                v-if="diferencia"
                                :label="etiquetaCuadre(diferencia)"
                                :color="colorDiferencia(diferencia)"
                                :icon="iconoDiferencia(diferencia)"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-2 py-3">
                        <dt class="text-muted">
                            Queda en la caja para el turno siguiente (fondo fijo)
                        </dt>
                        <dd
                            class="shrink-0 whitespace-nowrap font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-fondo"
                        >
                            {{ formatearQuetzales(reparto.fondo) }}
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-2 py-3">
                        <dt class="font-bold text-highlighted">
                            Entregas
                        </dt>
                        <dd
                            class="shrink-0 whitespace-nowrap text-lg font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-entregas"
                        >
                            {{ formatearQuetzales(reparto.entrega) }}
                        </dd>
                    </div>
                </dl>

                <template v-if="reparto && hayEntrega">
                    <UFormField
                        label="A quién se lo entregas"
                        required
                        help="Solo personas con permiso de recibir efectivo. «Lo deposito yo» lo deja a tu nombre."
                    >
                        <ProblemaAlerta
                            v-if="problemaReceptores"
                            :problema="problemaReceptores"
                            :reintentar="cargarReceptores"
                            :reintentando="cargandoReceptores"
                        />
                        <USkeleton
                            v-else-if="!receptores"
                            class="h-8 w-full"
                        />
                        <USelectMenu
                            v-else-if="opcionesEntrega.length"
                            v-model="entregadoA"
                            :items="opcionesEntrega"
                            value-key="value"
                            placeholder="Elegir persona…"
                            icon="i-lucide-user"
                            :search-input="false"
                            aria-label="A quién se lo entregas"
                            class="w-full"
                            data-prueba="cierre-entrega"
                        />
                        <p
                            v-else
                            class="text-sm text-muted"
                            data-prueba="cierre-sin-receptores"
                        >
                            Nadie de esta empresa puede recibir efectivo y la empresa no permite «Lo deposito yo».
                        </p>
                    </UFormField>
                    <UAlert
                        v-if="entregadoA !== undefined"
                        color="info"
                        variant="subtle"
                        icon="i-lucide-info"
                        data-prueba="cierre-aviso-entrega"
                        :description="esAutoentrega
                            ? `Los ${formatearQuetzales(reparto.entrega)} pasan a tu custodia en el acto y siguen a tu nombre hasta que los deposites.`
                            : `${nombreReceptor ?? 'Quien recibe'} recibe un aviso y confirma con su usuario. Hasta que diga «Recibí», los ${formatearQuetzales(reparto.entrega)} siguen a tu nombre.`"
                    />
                </template>
                <p
                    v-else-if="reparto"
                    class="text-sm text-muted"
                    data-prueba="cierre-sin-entrega"
                >
                    No hay efectivo para entregar: todo lo contado queda en la caja para dar cambio.
                </p>

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </div>

            <!-- Cerrada: el resultado oficial de la API, con las mismas tres cifras que al abrir. -->
            <CajaTurnoResultado
                v-else-if="cerrado"
                :tono="conDiferencia ? 'advertencia' : 'exito'"
                :icono="conDiferencia ? 'i-lucide-triangle-alert' : 'i-lucide-check'"
                titulo="Caja cerrada"
                :linea="lineaResultado"
                :cifras="cifrasResultado"
                prueba="resultado-cierre"
            >
                <p
                    class="max-w-xl text-sm text-muted"
                    data-prueba="cierre-entregado-a"
                >
                    <template v-if="cerrado.entregado_a && entregado">
                        <template v-if="cerrado.entregado_a === cerrado.cerrado_por">
                            Quedan <strong
                                class="tabular-nums text-highlighted"
                                data-prueba="cierre-a-entregar"
                            >{{ formatearQuetzales(entregado) }}</strong> en tu custodia («Lo deposito yo») hasta que los deposites.
                        </template>
                        <template v-else>
                            Entregaste <strong
                                class="tabular-nums text-highlighted"
                                data-prueba="cierre-a-entregar"
                            >{{ formatearQuetzales(entregado) }}</strong> a {{ cerrado.entregado_a_nombre ?? 'quien recibe' }}: confirma con «Recibí».
                        </template>
                    </template>
                    <template v-if="cerrado.fondo_siguiente">
                        Quedan <strong class="tabular-nums text-highlighted">{{ formatearQuetzales(cerrado.fondo_siguiente) }}</strong> en la caja para el turno siguiente.
                    </template>
                </p>
                <template #acciones>
                    <UButton
                        label="Imprimir corte (POS)"
                        :icon="ICONOS.imprimir"
                        color="neutral"
                        :variant="formatoCaja === 'pos_80' ? 'solid' : 'outline'"
                        class="justify-center rounded-full"
                        @click="imprimirCorte('pos_80')"
                    />
                    <UButton
                        label="Carta"
                        :icon="ICONOS.imprimir"
                        color="neutral"
                        :variant="formatoCaja === 'carta' ? 'solid' : 'outline'"
                        class="justify-center rounded-full"
                        @click="imprimirCorte('carta')"
                    />
                    <UButton
                        label="Listo"
                        class="glow-brand justify-center rounded-full px-8"
                        data-prueba="cierre-listo"
                        @click="cerrarVentana"
                    />
                </template>
            </CajaTurnoResultado>
            <CajaCorteImpresion
                v-if="imprimiendo && cerrado"
                :caja="caja"
                :turno="cerrado"
                :resumen="resumen"
                :formato="imprimiendo"
            />
        </template>

        <template
            v-if="paso < 4 && !conflicto"
            #footer
        >
            <CajaTurnoPie
                v-if="confirmandoSalida"
                texto="Si sales, se pierde lo que contaste y el turno sigue abierto."
                prefijo="cierre"
            >
                <UButton
                    label="Seguir"
                    color="neutral"
                    variant="ghost"
                    class="flex-1 justify-center rounded-full sm:flex-none"
                    @click="confirmandoSalida = false"
                />
                <UButton
                    label="Salir sin cerrar"
                    color="error"
                    variant="soft"
                    class="flex-1 justify-center rounded-full sm:flex-none"
                    data-prueba="cierre-salir"
                    @click="cerrarVentana"
                />
            </CajaTurnoPie>
            <CajaTurnoPie
                v-else
                :contado="paso === 1 ? contado : null"
                :esperado="esperado"
                :sin-esperado="Boolean(problemaResumen)"
                :texto="paso === 2 ? 'Al cerrar ya no se pueden registrar cobros en esta caja.' : reparto ? `${formatearQuetzales(reparto.fondo)} quedan en la caja para mañana` : null"
                :falta="paso === 2 ? errorPaso2 : paso === 3 && fondoFijo ? errorPaso3 : null"
                prefijo="cierre"
            >
                <UButton
                    v-if="paso === 1"
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    class="shrink-0 justify-center rounded-full"
                    @click="pedirSalir"
                />
                <UButton
                    v-else
                    label="Atrás"
                    :icon="paso === 2 ? ICONOS.volver : undefined"
                    color="neutral"
                    variant="ghost"
                    class="shrink-0 justify-center rounded-full"
                    :disabled="enviando"
                    @click="paso = paso === 3 ? 2 : 1"
                />
                <UButton
                    v-if="paso === 1"
                    label="Revisar"
                    trailing-icon="i-lucide-chevron-right"
                    class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                    data-prueba="cierre-revisar"
                    @click="paso = 2"
                />
                <UButton
                    v-else-if="paso === 2"
                    label="Entregar"
                    trailing-icon="i-lucide-chevron-right"
                    class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                    :disabled="Boolean(errorPaso2)"
                    data-prueba="cierre-a-entregar-paso"
                    @click="paso = 3"
                />
                <UButton
                    v-else
                    :label="hayEntrega && reparto ? `Cerrar y entregar ${formatearQuetzales(reparto.entrega)}` : 'Cerrar el turno'"
                    icon="i-lucide-check"
                    class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                    :loading="enviando"
                    :disabled="Boolean(errorPaso2 || errorPaso3)"
                    data-prueba="cierre-confirmar"
                    @click="cerrar"
                />
            </CajaTurnoPie>
        </template>
    </UModal>
</template>
