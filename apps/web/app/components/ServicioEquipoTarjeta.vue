<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Ref } from 'vue'

/**
 * Tarjeta «Equipo» de la ficha del servicio (tableros `Pend1203Equipo`, `EquipoAcciones` y
 * `EquipoMovil`, aprobados por el PM el 3 dic 2026; `contratos/equipos-olt-acs.md` §10). Una tira con
 * el modelo («Genérica» en ámbar si SmartOLT no lo reconoce), la fuente, el estado y las capacidades;
 * debajo el Wi-Fi por banda con «Leer en vivo», los problemas, las últimas 24 h y los equipos
 * conectados. Acciones: «Leer ahora», «Abrir en SmartOLT» y «Más acciones» (volver a aplicar,
 * reiniciar, usuario y clave de la ONU, restaurar de fábrica con nivel 3). Lo que no se puede, se ve
 * deshabilitado con su motivo; si SmartOLT no responde, no se muestra nada inventado: error con
 * «Abrir en SmartOLT» y «Reintentar».
 *
 * Gestión integrada (tablero `Pend1203EquipoGestion`, PM: «no es perderlo, es integrarlo»): pestañas
 * «Estado» y «Configuración» dentro de la misma tarjeta (cuenta y OLT de SmartOLT, ACS en uso y lo que
 * usaría un aprovisionamiento; `ServicioEquipoConfiguracion`), el comodato como una línea de la tira y,
 * en «Más acciones», aprovisionar la ONU (servicio pendiente de instalación), volver a aprovisionar y
 * desaprovisionar (◆ A6) y cambiar el equipo en comodato.
 */
const props = defineProps<{
    servicioId: number
    codigo: string
    cliente: string
    estadoServicio: EstadoServicio
    /** El comodato del servicio (lo lee la ficha con `inventario.ver`); null sin leer. */
    equipos: EquipoServicio[] | null
}>()

const emit = defineEmits<{ cambiarEquipo: [], aprovisionado: [] }>()

const { puede } = usePermisos()
const usuario = useUsuarioActual()
const toast = useToast()

const gestion = shallowRef<GestionEquipo | null>(null)
const problemaGestion = ref<Problem | null>(null)
const estadoVivo = shallowRef<EstadoEquipoVivo | null>(null)
const diag = shallowRef<DiagnosticoEquipo | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const leyendoVivo = ref(false)

async function cargar(vivo = false) {
    if (vivo) {
        leyendoVivo.value = true
    }
    else {
        cargando.value = true
    }
    const [g, d] = await Promise.all([gestion.value && vivo ? null : useEquipoGestionado().gestion(props.servicioId), useEquipoGestionado().diagnostico(props.servicioId, vivo)])
    cargando.value = false
    leyendoVivo.value = false
    if (g) {
        gestion.value = g.ok ? g.data : null
        problemaGestion.value = g.ok ? null : g.problema
    }
    diag.value = d.ok ? d.data : null
    problema.value = d.ok ? null : d.problema
    // Firmware y último contacto del ACS (Configuración › ACS): el estado en vivo del equipo.
    if (g?.ok && g.data.acs.operativo) {
        const v = await useEquipoGestionado().estado(props.servicioId)
        estadoVivo.value = v.ok ? v.data : null
    }
}

type PestanaEquipo = 'estado' | 'configuracion'
const pestana = ref<PestanaEquipo>('estado')
const pestanas: PestanaItem[] = [
    { label: 'Estado', value: 'estado', icon: 'i-lucide-router' },
    { label: 'Configuración', value: 'configuracion', icon: 'i-lucide-settings-2' },
]
const leidoDiagnostico = computed(() => {
    const hace = haceSmartolt(diag.value?.wifi?.leido_en)
    return diag.value?.fuente === 'acs' ? `Leído del ACS ${hace ?? 'ahora'}` : `Leído de SmartOLT ${hace ?? 'ahora'}`
})

/** El comodato vigente (o por recuperar): una línea de la tira. */
const comodato = computed(() => props.equipos?.find(e => e.estado === 'en_comodato') ?? props.equipos?.find(e => e.estado === 'por_recuperar') ?? null)
onMounted(() => cargar())

const sinGestion = computed(() => problema.value !== null && codigoProblema(problema.value) === 'equipo_sin_gestion')
const equipo = computed(() => gestion.value?.equipo ?? null)
const generica = computed(() => diag.value?.onu?.generica === true)
const fuente = computed(() => (diag.value ? fuenteEquipo(diag.value.fuente) : null))
const estadoChip = computed(() => (diag.value ? estadoOnu(diag.value) : null))
const enLinea = computed(() => (diag.value ? onuEnLinea(diag.value) : null))
const fueraDeLinea = computed(() => enLinea.value === false)
const esAcs = computed(() => diag.value?.fuente === 'acs')
const esTr069 = computed(() => diag.value?.fuente === 'smartolt_tr069')

const redes = computed(() => (diag.value?.wifi?.redes ?? []).filter(r => r.principal))
const listaCapacidades = computed(() => (diag.value ? capacidadesEquipo(diag.value.capacidades) : []))
const modeloReportado = computed(() => diag.value?.onu?.modelo ?? equipo.value?.modelo ?? null)
const modelo = computed(() => (generica.value ? 'ONU genérica' : modeloReportado.value ?? 'Equipo del cliente'))
const subtitulo = computed(() => {
    const tipo = { ont: 'ONU', cpe_wireless: 'CPE inalámbrico', router_tr069: 'Router TR-069' }[equipo.value?.tipo ?? 'ont']
    const serie = equipo.value?.serie ? `serie ${equipo.value.serie}` : null
    if (generica.value) {
        return [`SmartOLT la reporta como «${modeloReportado.value ?? 'Generic ONU'}»`, serie].filter(Boolean).join(' · ')
    }
    return [tipo, serie].filter(Boolean).join(' · ')
})

/** «Abrir en SmartOLT» (respuesta 6): la ONU en la web de SmartOLT, o la cuenta si no hay enlace. */
const urlSmartolt = computed(() => diag.value?.url_smartolt ?? gestion.value?.smartolt.enlace_onu ?? gestion.value?.smartolt.instancia?.url ?? null)

/* Wi-Fi. */
const leidoWifi = computed(() => {
    const w = diag.value?.wifi
    if (!w) {
        return null
    }
    const hace = haceSmartolt(w.leido_en)
    if (fueraDeLinea.value) {
        return `Última lectura: ${hace ?? 'sin dato'}`
    }
    if (esAcs.value) {
        return `Leído ${hace ?? 'ahora'} · por el ACS`
    }
    return w.lectura === 'live' ? `Leído ${hace ?? 'ahora'} · en vivo` : `Leído ${hace ?? 'sin hora'} · SmartOLT lo guarda cada hora`
})
const motivoWifi = computed(() => {
    if (!puede('servicios.cambiar_wifi_equipo')) {
        return 'Sin permiso para cambiar el Wi-Fi'
    }
    if (fueraDeLinea.value) {
        return 'La ONU está fuera de línea'
    }
    return null
})
const bandas = computed(() => [...new Set(redes.value.map(r => r.banda))].sort())
const ssids = computed(() => Object.fromEntries(redes.value.map(r => [r.banda, r.ssid ?? ''])) as Partial<Record<'2.4' | '5', string>>)

/* Últimas 24 h. */
const historial = computed(() => diag.value?.historial ?? null)
const linea = computed(() => lineaDelDia(historial.value?.periodos ?? []))
const caidas = computed(() => (historial.value?.periodos ?? []).filter(p => p.estado.toLowerCase() !== 'online'))

/* Equipos conectados: solo con TR-069 de SmartOLT y en línea. */
const motivoConectados = computed(() => {
    if (generica.value) {
        return 'SmartOLT no puede leer los equipos de una ONU genérica.'
    }
    if (esAcs.value) {
        return 'Solo con TR-069 de SmartOLT.'
    }
    if (!esTr069.value) {
        return 'Necesita el TR-069 de SmartOLT en la ONU.'
    }
    if (fueraDeLinea.value) {
        return 'La ONU está fuera de línea.'
    }
    return null
})

/* Acciones. */
const wifiAbierto = ref(false)
const bandaWifi = ref<'2.4' | '5'>('2.4')
const conectadosAbierto = ref(false)
const reiniciarAbierto = ref(false)
const reaplicarAbierto = ref(false)
const restaurarAbierto = ref(false)
const claveWebAbierto = ref(false)
const hojaAbierta = ref(false)
/** Cuántos equipos conectados dio la última lectura (se leen a pedido, una vez por minuto). */
const conectados = ref<{ cantidad: number, leidoEn: number } | null>(null)
const aprovisionarAbierto = ref(false)
const reaprovisionarAbierto = ref(false)
const desaprovisionarAbierto = ref(false)

function abrirWifi(banda?: '2.4' | '5') {
    bandaWifi.value = banda ?? bandas.value[0] ?? '2.4'
    wifiAbierto.value = true
}

const rol = computed(() => usuario.value?.roles?.[0] ?? null)
const soloAdminTecnico = computed(() => `Solo admin y técnico${rol.value ? ` (tu rol: ${rol.value})` : ''}.`)
const conOnu = computed(() => Boolean(diag.value?.onu?.onu_external_id ?? equipo.value?.onu_external_id) && !esAcs.value)

function abrirCon(bandera: Ref<boolean>): () => void {
    return () => {
        bandera.value = true
    }
}

const menu = computed<DropdownMenuItem[][]>(() => {
    const operativas: DropdownMenuItem[] = []
    if (conOnu.value && puede('servicios.reaplicar_equipo')) {
        operativas.push({ label: 'Volver a aplicar configuración', description: 'SmartOLT reenvía a la ONU su configuración (VLAN, perfil).', icon: 'i-lucide-refresh-cw', onSelect: abrirCon(reaplicarAbierto) })
    }
    if (conOnu.value && puede('servicios.reiniciar_equipo')) {
        operativas.push({ label: 'Reiniciar', description: 'Por la OLT. El cliente queda sin internet 1 a 2 min.', icon: 'i-lucide-rotate-ccw', onSelect: abrirCon(reiniciarAbierto) })
    }
    const aprovisionamiento: DropdownMenuItem[] = []
    if (puede('servicios.aprovisionar')) {
        if (props.estadoServicio === 'pendiente_instalacion') {
            aprovisionamiento.push({ label: 'Aprovisionar la ONU…', description: 'Autoriza la ONU, aplica el Wi-Fi inicial, hace el comodato y activa el servicio.', icon: 'i-lucide-router', onSelect: abrirCon(aprovisionarAbierto) })
        }
    }
    if (props.estadoServicio !== 'pendiente_instalacion' && props.estadoServicio !== 'retirado' && conOnu.value) {
        if (puede('servicios.reaprovisionar_equipo')) {
            aprovisionamiento.push({ label: 'Volver a aprovisionar…', description: 'Para cambiar la ONU o repetir la autorización.', icon: 'i-lucide-router', onSelect: abrirCon(reaprovisionarAbierto) })
        }
        if (puede('servicios.desaprovisionar_equipo')) {
            aprovisionamiento.push({ label: 'Desaprovisionar…', description: 'Quita la ONU de SmartOLT; el cliente se queda sin internet. Pide motivo.', icon: 'i-lucide-x', color: 'error', onSelect: abrirCon(desaprovisionarAbierto) })
        }
    }
    const comodatoAcc: DropdownMenuItem[] = []
    if (comodato.value && puede('servicios.cambiar_equipo')) {
        comodatoAcc.push({ label: 'Cambiar el equipo en comodato…', description: 'Sale uno y entra otro en un paso, con motivo y destino del que sale.', icon: 'i-lucide-package', onSelect: () => emit('cambiarEquipo') })
    }
    const delicadas: DropdownMenuItem[] = []
    if (conOnu.value) {
        const clave = puede('servicios.cambiar_clave_onu')
        delicadas.push({ label: 'Cambiar usuario y clave de la ONU', description: clave ? 'La página web de la ONU. Solo admin y técnico.' : soloAdminTecnico.value, icon: 'i-lucide-lock', disabled: !clave, onSelect: abrirCon(claveWebAbierto) })
        const restaurar = puede('servicios.restaurar_equipo')
        delicadas.push({ label: restaurar ? 'Restaurar de fábrica…' : 'Restaurar de fábrica', description: restaurar ? 'Borra su configuración. Pide escribir el código del servicio.' : soloAdminTecnico.value, icon: 'i-lucide-factory', color: restaurar ? 'error' : undefined, disabled: !restaurar, onSelect: abrirCon(restaurarAbierto) })
    }
    return [operativas, aprovisionamiento, comodatoAcc, delicadas].filter(g => g.length)
})

/** Hoja inferior del teléfono: lectura y enlace arriba, las acciones del menú debajo. */
const hoja = computed<DropdownMenuItem[][]>(() => [
    [
        { label: 'Leer ahora', icon: 'i-lucide-refresh-cw', disabled: fueraDeLinea.value, onSelect: () => void cargar(true) },
        ...(urlSmartolt.value && !esAcs.value ? [{ label: 'Abrir en SmartOLT', icon: 'i-lucide-external-link', to: urlSmartolt.value, target: '_blank' }] : []),
        { label: 'Ver equipos conectados', icon: 'i-lucide-users', disabled: Boolean(motivoConectados.value), description: motivoConectados.value ?? undefined, onSelect: abrirCon(conectadosAbierto) },
    ],
    ...menu.value,
])

function elegirDeHoja(item: DropdownMenuItem, evento: Event) {
    hojaAbierta.value = false
    item.onSelect?.(evento)
}

/**
 * Después de volver a aprovisionar o desaprovisionar: si el comodato no coincide con la ONU, se ofrece
 * «Cambiar el equipo en comodato…».
 */
function alAprovisionamiento(r: ReaprovisionarEquipo | DesaprovisionarEquipo, texto: string) {
    const noCoincide = r.comodato && !r.comodato.coincide
    toast.add({
        title: r.mensaje ?? texto,
        description: noCoincide ? `El comodato (${r.comodato?.serie ?? 'sin serie'}) no coincide con la ONU.` : undefined,
        color: noCoincide ? 'warning' : 'success',
        icon: noCoincide ? 'i-lucide-triangle-alert' : 'i-lucide-check',
        actions: noCoincide && puede('servicios.cambiar_equipo') ? [{ label: 'Cambiar el equipo en comodato…', color: 'warning', variant: 'outline', onClick: () => emit('cambiarEquipo') }] : undefined,
        duration: noCoincide ? 12_000 : 5000,
    })
    void cargar()
}

function alHecho(texto: string) {
    toast.add({ title: texto, color: 'success', icon: 'i-lucide-check' })
    void cargar()
}

const resumenAccion = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Servicio', valor: props.codigo },
    { etiqueta: 'Equipo', valor: modelo.value },
])
</script>

<template>
    <section
        class="flex min-w-0 flex-col border-b border-(--ax-borde)"
        data-prueba="tarjeta-equipo"
        :data-fuente="diag?.fuente ?? 'error'"
    >
        <USkeleton
            v-if="cargando && !diag && !problema && !gestion"
            class="m-4 h-60"
        />

        <template v-else>
            <!-- Tira del equipo (común a las dos pestañas). -->
            <div
                v-if="diag"
                class="flex flex-col gap-3 border-b border-(--ax-borde) p-4 lg:flex-row lg:items-center"
            >
                <div class="flex min-w-0 flex-1 items-start gap-3.5">
                    <span class="pastilla-icono size-12 shrink-0 rounded-2xl bg-(--ax-panel) text-muted">
                        <UIcon
                            name="i-lucide-router"
                            class="size-6"
                        />
                    </span>
                    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div class="flex flex-wrap items-center gap-2">
                            <span
                                class="text-base font-bold text-highlighted"
                                data-prueba="equipo-modelo"
                            >{{ modelo }}</span>
                            <UBadge
                                v-if="generica"
                                label="Genérica"
                                icon="i-lucide-triangle-alert"
                                color="warning"
                                variant="soft"
                                data-prueba="equipo-generica"
                            />
                            <UBadge
                                v-if="fuente"
                                :label="fuente.label"
                                :icon="fuente.icon"
                                :color="fuente.color"
                                variant="soft"
                                data-prueba="equipo-fuente"
                            />
                            <UBadge
                                v-if="estadoChip"
                                :label="estadoChip.label"
                                :icon="estadoChip.icon"
                                :color="estadoChip.color"
                                variant="soft"
                                data-prueba="equipo-estado"
                            />
                        </div>
                        <span class="text-xs text-muted">{{ subtitulo }}</span>
                        <div class="flex flex-wrap gap-1.5">
                            <span
                                v-for="c in listaCapacidades"
                                :key="c.clave"
                                class="inline-flex items-center gap-1 rounded-full border border-(--ax-borde) px-2 py-0.5 text-xs"
                                :class="c.tiene ? 'text-default' : 'text-muted line-through'"
                                :data-capacidad="c.clave"
                            >
                                <UIcon
                                    :name="c.icono"
                                    class="size-3.5"
                                />{{ c.texto }}
                            </span>
                        </div>
                        <div
                            v-if="comodato"
                            class="flex flex-wrap items-center gap-2"
                            data-prueba="equipo-comodato"
                        >
                            <UBadge
                                :label="comodato.estado === 'en_comodato' ? 'En comodato' : 'Por recuperar'"
                                :icon="comodato.estado === 'en_comodato' ? 'i-lucide-package' : 'i-lucide-triangle-alert'"
                                :color="comodato.estado === 'en_comodato' ? 'success' : 'warning'"
                                variant="soft"
                            />
                            <span class="text-xs text-muted">{{ [comodato.producto_nombre, comodato.serie ? `serie ${comodato.serie}` : comodato.mac, comodato.fecha_asignacion ? `desde ${formatearFecha(comodato.fecha_asignacion)}` : null].filter(Boolean).join(' · ') }}</span>
                        </div>
                        <span
                            v-else-if="equipos && puede('inventario.ver')"
                            class="flex items-center gap-1.5 text-xs text-muted"
                            data-prueba="equipo-sin-comodato"
                        ><UIcon
                            name="i-lucide-package"
                            class="size-3.5"
                        />Sin equipo en comodato: el equipo es del cliente</span>
                    </div>
                </div>
                <div class="hidden flex-wrap items-center gap-2 lg:flex">
                    <UButton
                        label="Leer ahora"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="cargando || leyendoVivo"
                        :disabled="fueraDeLinea"
                        :title="fueraDeLinea ? 'La ONU está fuera de línea' : 'Lee en vivo el Wi-Fi y la señal (una vez por minuto)'"
                        data-prueba="equipo-leer"
                        @click="cargar(true)"
                    />
                    <UButton
                        v-if="urlSmartolt && !esAcs"
                        label="Abrir en SmartOLT"
                        icon="i-lucide-external-link"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :to="urlSmartolt"
                        target="_blank"
                        data-prueba="equipo-abrir-smartolt"
                    />
                    <UDropdownMenu
                        v-if="menu.length"
                        :items="menu"
                        :content="{ align: 'end' }"
                        :ui="{ content: 'w-80', itemDescription: 'whitespace-normal' }"
                    >
                        <UButton
                            label="Más acciones"
                            trailing-icon="i-lucide-chevron-down"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            data-prueba="equipo-mas-acciones"
                        />
                    </UDropdownMenu>
                </div>
            </div>

            <!-- Pestañas Estado y Configuración dentro de la misma tarjeta (tablero Pend1203EquipoGestion). -->
            <div class="flex flex-wrap items-center gap-3 px-4 pt-3">
                <Pestanas
                    v-model="pestana"
                    :items="pestanas"
                    etiqueta="Equipo"
                    data-prueba="equipo-pestanas"
                />
                <span
                    v-if="diag && pestana === 'estado'"
                    class="text-xs text-muted"
                >{{ leidoDiagnostico }}</span>
            </div>

            <template v-if="pestana === 'estado'">
                <!-- Sin equipo gestionado: nada que leer. -->
                <div
                    v-if="sinGestion"
                    class="flex flex-col items-center gap-2 px-6 py-10 text-center"
                    data-prueba="equipo-sin-gestion"
                >
                    <UIcon
                        name="i-lucide-router"
                        class="size-7 text-muted"
                    />
                    <p class="font-semibold text-highlighted">
                        Este servicio no tiene un equipo gestionado
                    </p>
                    <p class="max-w-md text-sm text-muted">
                        Ni SmartOLT ni el ACS conocen su equipo. Se gestiona al aprovisionarlo con su ONU o su router TR-069.
                    </p>
                </div>

                <!-- SmartOLT no respondió: sin Wi-Fi, señal ni historial inventados. -->
                <div
                    v-else-if="problema"
                    class="flex flex-col items-center gap-3 px-6 py-14 text-center"
                    data-prueba="equipo-error"
                >
                    <span class="pastilla-icono pastilla-tono tono-error size-16 rounded-2xl">
                        <UIcon
                            name="i-lucide-triangle-alert"
                            class="size-7"
                        />
                    </span>
                    <p class="text-lg font-bold text-highlighted">
                        No se pudo leer el equipo
                    </p>
                    <p class="max-w-lg text-sm text-muted">
                        {{ problema.detail ?? problema.title }}{{ problema.status ? ` (${problema.status})` : '' }}. No mostramos Wi-Fi, señal ni historial hasta poder leerlo. No se cambió nada.
                    </p>
                    <div class="flex flex-wrap justify-center gap-2">
                        <UButton
                            v-if="urlSmartolt"
                            label="Abrir en SmartOLT"
                            icon="i-lucide-external-link"
                            color="neutral"
                            variant="outline"
                            :to="urlSmartolt"
                            target="_blank"
                        />
                        <UButton
                            label="Reintentar"
                            icon="i-lucide-refresh-cw"
                            :loading="cargando"
                            class="glow-brand"
                            data-prueba="equipo-reintentar"
                            @click="cargar()"
                        />
                    </div>
                </div>

                <div
                    v-else-if="diag"
                    class="contents"
                >
                    <div class="grid min-w-0 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                        <div class="flex min-w-0 flex-col">
                            <!-- Wi-Fi. -->
                            <section
                                class="flex flex-col gap-3 border-b border-(--ax-borde) p-4"
                                data-prueba="equipo-wifi"
                            >
                                <div class="flex items-center gap-2">
                                    <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                        Wi-Fi
                                    </h3>
                                    <UButton
                                        v-if="redes.length && !fueraDeLinea && (esTr069 || esAcs)"
                                        label="Leer en vivo"
                                        icon="i-lucide-refresh-cw"
                                        color="neutral"
                                        variant="ghost"
                                        size="sm"
                                        :loading="leyendoVivo"
                                        data-prueba="equipo-leer-vivo"
                                        @click="cargar(true)"
                                    />
                                </div>
                                <div
                                    v-if="redes.length"
                                    class="grid gap-2.5 sm:grid-cols-2"
                                >
                                    <div
                                        v-for="red in redes"
                                        :key="red.puerto"
                                        class="flex min-w-0 flex-col gap-2 rounded-xl bg-(--ax-panel) p-3"
                                        :data-banda="red.banda"
                                    >
                                        <div class="flex items-center gap-2">
                                            <span class="flex flex-1 items-center gap-1.5 text-sm font-semibold text-highlighted"><UIcon
                                                name="i-lucide-wifi"
                                                class="size-4"
                                            />{{ red.banda }} GHz</span>
                                            <UBadge
                                                v-if="fueraDeLinea"
                                                label="Sin dato en vivo"
                                                icon="i-lucide-minus"
                                                color="neutral"
                                                variant="soft"
                                                size="sm"
                                            />
                                            <UBadge
                                                v-else
                                                :label="red.habilitada ? 'Encendida' : 'Apagada'"
                                                :icon="red.habilitada ? 'i-lucide-wifi' : 'i-lucide-wifi-off'"
                                                :color="red.habilitada ? 'success' : 'neutral'"
                                                variant="soft"
                                                size="sm"
                                            />
                                        </div>
                                        <span class="truncate text-lg font-bold text-highlighted">{{ red.ssid ?? '—' }}</span>
                                        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                                            <dt class="text-muted">
                                                Canal
                                            </dt>
                                            <dd>{{ [red.canal, red.ancho_canal].filter(v => v !== null && v !== '').join(' · ') || '—' }}</dd>
                                            <dt class="text-muted">
                                                Seguridad
                                            </dt>
                                            <dd>{{ red.seguridad ?? '—' }}</dd>
                                        </dl>
                                        <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                                            name="i-lucide-clock"
                                            class="size-3"
                                        />{{ leidoWifi }}</span>
                                        <span
                                            v-if="diag.wifi?.pendiente"
                                            class="flex items-center gap-1.5 text-xs text-info"
                                        ><UIcon
                                            name="i-lucide-clock"
                                            class="size-3.5"
                                        />Cambio pendiente: la ONU aún no lo confirma</span>
                                        <UButton
                                            label="Cambiar nombre o clave"
                                            icon="i-lucide-key-round"
                                            color="neutral"
                                            variant="outline"
                                            size="sm"
                                            class="self-start"
                                            :disabled="Boolean(motivoWifi)"
                                            :title="motivoWifi ?? undefined"
                                            data-prueba="equipo-cambiar-wifi"
                                            @click="abrirWifi(red.banda)"
                                        />
                                        <span
                                            v-if="motivoWifi"
                                            class="flex items-center gap-1 text-xs text-muted"
                                        ><UIcon
                                            name="i-lucide-info"
                                            class="size-3.5"
                                        />{{ motivoWifi }}</span>
                                    </div>
                                </div>
                                <UAlert
                                    v-else-if="generica"
                                    color="neutral"
                                    variant="subtle"
                                    icon="i-lucide-info"
                                    title="No se puede mostrar el Wi-Fi de esta ONU."
                                    description="SmartOLT la reporta como genérica: no sabe si tiene Wi-Fi ni cuántas bandas. Si tiene, se ve aquí cuando SmartOLT la reconozca por su modelo."
                                    :actions="urlSmartolt ? [{ label: 'Abrir en SmartOLT', variant: 'link', color: 'neutral', to: urlSmartolt, target: '_blank' }] : undefined"
                                    data-prueba="equipo-wifi-generica"
                                />
                                <UAlert
                                    v-else
                                    color="neutral"
                                    variant="subtle"
                                    icon="i-lucide-info"
                                    title="El Wi-Fi no se puede leer ni cambiar."
                                    :description="esAcs ? 'El ACS no reportó el Wi-Fi de este equipo.' : 'Esta ONU no tiene el TR-069 de SmartOLT y la empresa no tiene ACS que la conozca. Reiniciar y restaurar sí funcionan (van por la OLT).'"
                                    :actions="urlSmartolt && !esAcs ? [{ label: 'Abrir en SmartOLT', variant: 'link', color: 'neutral', to: urlSmartolt, target: '_blank' }] : undefined"
                                    data-prueba="equipo-wifi-no-disponible"
                                />
                            </section>

                            <!-- Problemas. -->
                            <section
                                class="flex flex-col gap-2 border-b border-(--ax-borde) p-4 lg:border-b-0"
                                data-prueba="equipo-problemas"
                            >
                                <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                    Problemas
                                </h3>
                                <div
                                    v-for="p in diag.problemas"
                                    :key="p.codigo"
                                    class="flex items-start gap-2.5"
                                    :data-problema="p.codigo"
                                >
                                    <span
                                        class="pastilla-icono pastilla-tono size-6 shrink-0 rounded-full"
                                        :class="{ critico: 'tono-error', aviso: 'tono-aviso', info: 'tono-marca' }[p.severidad]"
                                    >
                                        <UIcon
                                            :name="problemaEquipo(p.severidad).icon"
                                            class="size-3.5"
                                        />
                                    </span>
                                    <span class="min-w-0 flex-1 text-sm">{{ p.mensaje }}</span>
                                    <UButton
                                        v-if="pideVolverAAplicar(p) && conOnu && puede('servicios.reaplicar_equipo')"
                                        label="Volver a aplicar"
                                        variant="link"
                                        size="sm"
                                        class="p-0"
                                        @click="reaplicarAbierto = true"
                                    />
                                </div>
                                <div
                                    v-if="!diag.problemas.length"
                                    class="flex items-center gap-2.5"
                                >
                                    <span class="pastilla-icono pastilla-tono tono-exito size-6 shrink-0 rounded-full">
                                        <UIcon
                                            name="i-lucide-check"
                                            class="size-3.5"
                                        />
                                    </span>
                                    <span class="text-sm"><b>Sin problemas</b> <span class="text-muted">· nada que atender ahora.</span></span>
                                </div>
                            </section>
                        </div>

                        <div class="flex min-w-0 flex-col border-(--ax-borde) lg:border-s">
                            <!--
                                Señal (pendiente de aprobación, 4 dic 2026): recepción en la ONU y en la OLT; con
                                «Leer ahora» también transmisión, temperatura y CATV óptico. Junto a ella, los
                                equipos conectados con su cuenta.
                            -->
                            <section
                                class="flex flex-col gap-1 border-b border-(--ax-borde) p-4"
                                data-prueba="equipo-senal"
                                :data-lectura="diag.senal?.lectura ?? 'sin_dato'"
                            >
                                <div class="mb-1 flex items-center gap-2">
                                    <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                        Señal
                                    </h3>
                                    <span
                                        v-if="diag.senal"
                                        class="text-xs text-muted"
                                        data-prueba="equipo-senal-leido"
                                    >{{ leidoSenal(diag.senal) }}</span>
                                    <UPopover :content="{ align: 'end' }">
                                        <UButton
                                            icon="i-lucide-circle-help"
                                            color="neutral"
                                            variant="ghost"
                                            size="xs"
                                            class="rounded-full"
                                            aria-label="Ayuda: señal"
                                        />
                                        <template #content>
                                            <p class="max-w-72 p-3 text-xs">
                                                Recepción en la ONU (1490 nm) y en la OLT (1310 nm), transmisión, temperatura y CATV óptico. «Leer ahora» trae los que solo llegan en vivo, una vez por minuto. El nivel de RF de CATV (dBmV) no se lee por la API de SmartOLT.
                                            </p>
                                        </template>
                                    </UPopover>
                                </div>
                                <UAlert
                                    v-if="diag.senal?.aviso"
                                    color="warning"
                                    variant="subtle"
                                    icon="i-lucide-clock"
                                    title="No se leyó en vivo."
                                    :description="diag.senal.aviso"
                                    class="mb-1"
                                    data-prueba="equipo-senal-aviso"
                                />
                                <template v-if="diag.senal">
                                    <DatoPar
                                        v-for="n in nivelesSenal(diag.senal)"
                                        :key="n.clave"
                                        :etiqueta="n.detalle ? `${n.etiqueta} · ${n.detalle}` : n.etiqueta"
                                        :data-nivel="n.clave"
                                    >
                                        <span class="inline-flex items-center gap-2">
                                            <b class="font-mono text-[0.8rem]">{{ n.valor }}</b>
                                            <UBadge
                                                :label="n.estado.label"
                                                :icon="n.estado.icon"
                                                :color="n.estado.color"
                                                variant="soft"
                                                size="sm"
                                            />
                                        </span>
                                    </DatoPar>
                                </template>
                                <p
                                    v-else
                                    class="text-sm text-muted"
                                >
                                    {{ esAcs ? 'Este equipo lo gestiona el ACS: la señal óptica la da SmartOLT.' : 'SmartOLT no dio la señal de esta ONU.' }}
                                </p>
                                <div class="mt-1 flex items-center gap-3 border-t border-(--ax-borde) pt-3">
                                    <span class="pastilla-icono size-8 shrink-0 rounded-lg bg-(--ax-panel) text-muted">
                                        <UIcon
                                            name="i-lucide-users"
                                            class="size-4"
                                        />
                                    </span>
                                    <span class="min-w-0 flex-1 text-sm">
                                        <b class="text-highlighted">Equipos conectados</b>
                                        <span
                                            class="text-muted"
                                            data-prueba="equipo-conectados-cuenta"
                                        >{{ motivoConectados ? ` · ${motivoConectados}` : (conectados ? ` · ${formatearEntero(conectados.cantidad)} · leídos a las ${formatearHora(new Date(conectados.leidoEn))}` : ' · se leen a pedido, una vez por minuto') }}</span>
                                    </span>
                                    <UButton
                                        label="Ver"
                                        color="neutral"
                                        variant="outline"
                                        size="sm"
                                        :disabled="Boolean(motivoConectados)"
                                        data-prueba="equipo-ver-conectados"
                                        @click="conectadosAbierto = true"
                                    />
                                </div>
                            </section>

                            <!-- Últimas 24 h. -->
                            <section
                                class="flex flex-col gap-3 border-b border-(--ax-borde) p-4"
                                data-prueba="equipo-24h"
                            >
                                <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                    Últimas 24 h
                                </h3>
                                <div
                                    v-if="!historial"
                                    class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3"
                                >
                                    <b class="text-sm text-highlighted">Sin historial de 24 h</b>
                                    <span class="text-sm text-muted">{{ esAcs ? 'El historial en línea y las caídas los da SmartOLT. Este equipo lo gestiona el ACS: se ve su último contacto.' : 'SmartOLT no dio el historial de esta ONU.' }}</span>
                                </div>
                                <template v-else>
                                    <div class="grid grid-cols-2 gap-2">
                                        <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                                            <span class="text-xs text-muted">En línea</span>
                                            <span class="text-lg font-bold text-highlighted tabular-nums">{{ historial.porcentaje_en_linea === null ? '—' : `${historial.porcentaje_en_linea.toLocaleString('es-GT')} %` }}</span>
                                        </div>
                                        <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                                            <span class="text-xs text-muted">Caídas</span>
                                            <span class="text-lg font-bold text-highlighted tabular-nums">{{ formatearEntero(historial.interrupciones) }}</span>
                                        </div>
                                    </div>
                                    <div
                                        v-if="linea.length"
                                        class="flex h-2.5 overflow-hidden rounded-full bg-(--ax-panel)"
                                        role="img"
                                        :aria-label="`En línea ${historial.porcentaje_en_linea ?? '—'} % de las últimas 24 horas`"
                                    >
                                        <span
                                            v-for="(t, i) in linea"
                                            :key="i"
                                            :style="{ flexGrow: t.peso }"
                                            :class="{ ok: 'bg-success', aviso: 'bg-warning', error: 'bg-error' }[t.clase]"
                                        />
                                    </div>
                                    <div class="flex justify-between text-[0.7rem] text-muted">
                                        <span>hace 24 h</span><span>ahora</span>
                                    </div>
                                    <DatoPar
                                        v-for="(c, i) in caidas"
                                        :key="i"
                                        :etiqueta="c.desde ? (haceSmartolt(c.desde) ?? c.desde) : '—'"
                                    >
                                        {{ causaCaida(c.estado, c.causa) }} <span class="text-muted">· {{ c.hasta ? duracionCorta(c.segundos) : 'sigue' }}</span>
                                    </DatoPar>
                                    <p
                                        v-if="!caidas.length"
                                        class="text-sm text-muted"
                                    >
                                        Sin caídas en 24 h.
                                    </p>
                                </template>
                            </section>
                        </div>
                    </div>
                </div>
            </template>
            <ServicioEquipoConfiguracion
                v-else
                :gestion="gestion"
                :problema-gestion="problemaGestion"
                :estado-vivo="estadoVivo"
                :cargando="cargando"
                @reintentar="cargar()"
            />

            <!-- Teléfono: «Acciones» en hoja inferior y «Cambiar Wi-Fi» en la cápsula (tablero EquipoMovil). -->
            <div
                v-if="diag || gestion"
                class="sticky bottom-[var(--ax-isla-reserva,0px)] flex gap-2 border-t border-(--ax-borde) bg-(--ax-tarjeta) p-3 lg:hidden"
            >
                <UButton
                    label="Acciones"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    data-prueba="equipo-acciones-movil"
                    @click="hojaAbierta = true"
                />
                <UButton
                    label="Cambiar Wi-Fi"
                    icon="i-lucide-key-round"
                    block
                    class="glow-brand flex-1 rounded-full"
                    :disabled="Boolean(motivoWifi) || !redes.length"
                    @click="abrirWifi()"
                />
            </div>
            <UDrawer
                v-model:open="hojaAbierta"
                title="Acciones del equipo"
                class="lg:hidden"
            >
                <template #body>
                    <div class="flex flex-col pb-4">
                        <template
                            v-for="(grupo, g) in hoja"
                            :key="g"
                        >
                            <USeparator
                                v-if="g > 0"
                                class="my-1"
                            />
                            <UButton
                                v-for="item in grupo"
                                :key="String(item.label)"
                                :label="String(item.label)"
                                :icon="item.icon"
                                :color="item.color === 'error' ? 'error' : 'neutral'"
                                variant="ghost"
                                block
                                class="justify-start py-3"
                                :disabled="item.disabled"
                                :to="item.to"
                                :target="item.target"
                                @click="(e: MouseEvent) => elegirDeHoja(item, e)"
                            />
                        </template>
                    </div>
                </template>
            </UDrawer>
        </template>

        <EquipoAprovisionarSlideover
            v-if="puede('servicios.aprovisionar')"
            v-model:open="aprovisionarAbierto"
            :servicio-id="servicioId"
            :codigo="codigo"
            :cliente="cliente"
            :gestion="gestion"
            @aceptado="emit('aprovisionado')"
        />
        <EquipoReaprovisionarModal
            v-if="puede('servicios.reaprovisionar_equipo')"
            v-model:open="reaprovisionarAbierto"
            :servicio-id="servicioId"
            :codigo="codigo"
            :cliente="cliente"
            :serie-actual="equipo?.serie ?? diag?.onu?.onu_external_id ?? null"
            @hecho="r => alAprovisionamiento(r, 'Aprovisionamiento enviado')"
            @reaplicar="reaplicarAbierto = true"
        />
        <AccionMotivoModal
            v-if="puede('servicios.desaprovisionar_equipo')"
            v-model:open="desaprovisionarAbierto"
            :titulo="`¿Desaprovisionar la ONU de ${cliente}?`"
            :resumen="[{ etiqueta: 'Servicio', valor: codigo }, { etiqueta: 'ONU', valor: equipo?.serie ?? diag?.onu?.onu_external_id ?? '—' }, { etiqueta: 'Comodato', valor: comodato ? 'Sigue a su nombre hasta recuperarlo' : 'Sin comodato' }]"
            efecto="SmartOLT quita la ONU de la OLT y el cliente se queda sin internet hasta aprovisionarla otra vez."
            confirmar="Desaprovisionar"
            icono="i-lucide-x"
            placeholder="Ej.: el cliente cambió de casa; la ONU se instala en la nueva"
            :ejecutar="(motivo, claveIdem) => useEquipoGestionado().desaprovisionar(servicioId, motivo, claveIdem)"
            @hecho="r => alAprovisionamiento(r, 'ONU desaprovisionada')"
        />
        <EquipoWifiModal
            v-if="puede('servicios.cambiar_wifi_equipo')"
            v-model:open="wifiAbierto"
            :servicio-id="servicioId"
            :bandas="bandas"
            :ssids="ssids"
            :banda-inicial="bandaWifi"
            @hecho="r => alHecho(r.aviso ?? (r.sin_cambios ? 'El Wi-Fi ya tenía esos datos' : 'Wi-Fi enviado a la ONU'))"
        />
        <EquipoConectadosSlideover
            v-model:open="conectadosAbierto"
            :servicio-id="servicioId"
            :codigo="codigo"
            @leidos="n => { conectados = { cantidad: n, leidoEn: Date.now() } }"
        />
        <EquipoClaveWebModal
            v-if="puede('servicios.cambiar_clave_onu')"
            v-model:open="claveWebAbierto"
            :servicio-id="servicioId"
            @hecho="alHecho('Usuario y clave de la ONU cambiados')"
        />
        <ConfirmacionModal
            v-if="puede('servicios.reiniciar_equipo')"
            v-model:open="reiniciarAbierto"
            :titulo="`¿Reiniciar la ONU de ${cliente}?`"
            :resumen="[...resumenAccion, { etiqueta: 'Por', valor: 'la OLT (no necesita TR-069)' }]"
            efecto="El cliente se queda sin internet 1 a 2 minutos."
            confirmar="Reiniciar ONU"
            icono="i-lucide-rotate-ccw"
            color="primary"
            :ejecutar="() => useEquipoGestionado().reiniciar(servicioId, nuevaClaveIdempotencia())"
            @hecho="r => alHecho(r.mensaje ?? 'Reinicio enviado a la ONU')"
        />
        <ConfirmacionModal
            v-if="puede('servicios.reaplicar_equipo')"
            v-model:open="reaplicarAbierto"
            titulo="¿Volver a aplicar la configuración?"
            :resumen="[...resumenAccion, { etiqueta: 'Qué se reenvía', valor: 'VLAN, perfil de autorización' }]"
            efecto="Úsalo cuando la ONU quedó con la configuración a medias («resync fallido»). Puede cortar unos segundos."
            confirmar="Volver a aplicar"
            icono="i-lucide-refresh-cw"
            color="primary"
            :ejecutar="() => useEquipoGestionado().reaplicar(servicioId, nuevaClaveIdempotencia())"
            @hecho="r => alHecho(r.mensaje ?? 'Configuración enviada a la ONU')"
        />
        <AccionMotivoModal
            v-if="puede('servicios.restaurar_equipo')"
            v-model:open="restaurarAbierto"
            :titulo="`¿Restaurar de fábrica la ONU de ${cliente}?`"
            :resumen="[...resumenAccion, { etiqueta: 'Se pierde', valor: 'Wi-Fi, clave web y lo que el cliente cambió' }]"
            efecto="Después la ONU toma la configuración de SmartOLT; el Wi-Fi vuelve al de fábrica hasta aplicarlo otra vez."
            confirmar="Restaurar de fábrica"
            icono="i-lucide-factory"
            placeholder="Ej.: la ONU no responde a la configuración después de reiniciar"
            :escribir="codigo"
            :ejecutar="(motivo, claveIdem) => useEquipoGestionado().restaurar(servicioId, motivo, claveIdem)"
            @hecho="r => alHecho(r.mensaje ?? 'Restauración enviada a la ONU')"
        />
    </section>
</template>
