<script setup lang="ts">
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'

/**
 * Ajustes › Respaldos e importación › Respaldos (tableros `Respaldos` y `RespaldosMovil`, PM 13 dic
 * 2026; API de A6, fase E de `contratos/respaldos-y-migracion.md`). Arriba, el servicio (responde,
 * cifrado, copia remota, cuántos días se guardan) y lo que hace el automático, con el enlace a Salud
 * del sistema; debajo, la lista paginada por cursor con su filtro (Vigentes · Borrados · Expirados).
 * Descargar es nivel 1 (resumen y consecuencia); Borrar, nivel 3 (motivo y escribir la clave), solo
 * en manuales y listos. Un error al leer muestra «Reintentar» y ni lista ni estado; con el servicio
 * caído, la última lista conocida con los botones apagados.
 */
const props = defineProps<{
    lista: ListaRespaldos
}>()

const { puede, enlace } = usePermisos()
const toast = useToast()

const filtro = computed(() => props.lista.filtro.value)
const itemsFiltro = [
    { label: 'Vigentes', value: 'vigentes' },
    { label: 'Borrados', value: 'borrado' },
    { label: 'Expirados', value: 'expirado' },
]
const textoFiltro: Record<FiltroRespaldos, string> = {
    vigentes: 'Vigentes: pedidos, en curso, listos y fallidos',
    borrado: 'Manuales que alguien borró',
    expirado: 'Los que quitó la retención',
}

const servicio = computed(() => props.lista.servicio.value)
const caido = computed(() => servicio.value !== null && (!servicio.value.configurado || !servicio.value.disponible))
const resumen = computed(() => (servicio.value ? resumenServicio(servicio.value) : null))
const primeraCarga = computed(() => props.lista.cargando.value && servicio.value === null && !props.lista.problema.value)
const vacio = computed(() => !caido.value && filtro.value === 'vigentes' && props.lista.filas.value.length === 0)

const columnas: TableColumn<Respaldo>[] = [
    { id: 'fecha', header: 'Fecha' },
    { id: 'tipo', header: 'Tipo', meta: SOLO_ANCHO },
    { id: 'estado', header: 'Estado' },
    { id: 'tamano', header: 'Tamaño', meta: SOLO_ESCRITORIO },
    { id: 'donde', header: 'Dónde está', meta: SOLO_ESCRITORIO },
    { id: 'acciones', header: '', meta: { class: { th: 'w-0 hidden sm:table-cell', td: 'text-right hidden sm:table-cell' } } },
]

/* Detalle (panel lateral) */
const elegido = shallowRef<Respaldo | null>(null)
const detalleAbierto = ref(false)
function verDetalle(r: Respaldo) {
    elegido.value = r
    detalleAbierto.value = true
}

/* Descargar (nivel 1) */
const aDescargar = shallowRef<{ respaldo: Respaldo, parte: ParteRespaldo } | null>(null)
const descargarAbierto = ref(false)
function pedirDescarga(r: Respaldo, parte: ParteRespaldo = 'dump') {
    aDescargar.value = { respaldo: r, parte }
    detalleAbierto.value = false
    descargarAbierto.value = true
}
const resumenDescarga = computed<ResumenConfirmacion[]>(() => {
    const d = aDescargar.value
    if (!d) {
        return []
    }
    const r = d.respaldo
    const comprobantes = d.parte === 'comprobantes' ? r.comprobantes : null
    return [
        { etiqueta: 'Archivo', valor: (comprobantes ? comprobantes.archivo : r.archivo) ?? '—' },
        { etiqueta: 'Tamaño', valor: formatearTamanoRespaldo(comprobantes ? comprobantes.tamano_bytes : r.tamano_bytes) },
        { etiqueta: 'Cifrado', valor: (comprobantes ? comprobantes.cifrado : r.cifrado) ? 'Con age' : 'Sin cifrar' },
        { etiqueta: 'SHA-256', valor: shaCorto(comprobantes ? comprobantes.sha256 : r.sha256) },
    ]
})
const tituloDescarga = computed(() => {
    const d = aDescargar.value
    if (!d) {
        return 'Descargar'
    }
    const f = fechaRespaldo(d.respaldo)
    return `¿Descargar ${d.parte === 'comprobantes' ? 'los comprobantes' : 'el respaldo'} del ${f.dia} · ${f.hora}?`
})
const etiquetaDescarga = computed(() => {
    const d = aDescargar.value
    const bytes = d ? (d.parte === 'comprobantes' ? d.respaldo.comprobantes?.tamano_bytes : d.respaldo.tamano_bytes) : null
    return bytes ? `Descargar ${formatearTamanoRespaldo(bytes)}` : 'Descargar'
})
/** El navegador baja el archivo en flujo con la cookie de sesión y lo reanuda si se corta. */
function descargar(): Promise<Resultado<null>> {
    const d = aDescargar.value
    if (d) {
        const enlace = document.createElement('a')
        enlace.href = useRespaldos().urlDescarga(d.respaldo.id, d.parte)
        enlace.rel = 'noopener'
        enlace.click()
    }
    return Promise.resolve({ ok: true, data: null })
}

/* Borrar (nivel 3: motivo y escribir la clave) */
const aBorrar = shallowRef<Respaldo | null>(null)
const borrarAbierto = ref(false)
function pedirBorrar(r: Respaldo) {
    aBorrar.value = r
    detalleAbierto.value = false
    borrarAbierto.value = true
}
const resumenBorrar = computed<ResumenConfirmacion[]>(() => {
    const r = aBorrar.value
    if (!r) {
        return []
    }
    const donde = ubicacionRespaldo(r.ubicacion)
    return [
        { etiqueta: 'Pedido por', valor: r.solicitado_por?.nombre ?? '—' },
        { etiqueta: 'Tamaño', valor: `${formatearTamanoRespaldo(r.tamano_bytes)}${r.comprobantes ? ` + ${formatearTamanoRespaldo(r.comprobantes.tamano_bytes)}` : ''}` },
        { etiqueta: 'Dónde está', valor: donde?.etiqueta ?? '—' },
    ]
})
const tituloBorrar = computed(() => {
    const r = aBorrar.value
    if (!r) {
        return 'Borrar respaldo'
    }
    const f = fechaRespaldo(r)
    return `¿Borrar el respaldo manual del ${f.dia} · ${f.hora}?`
})
function borrar(motivo: string, claveIdempotencia: string): Promise<Resultado<Respaldo>> {
    const r = aBorrar.value
    if (!r?.clave) {
        return Promise.resolve({ ok: false, problema: { type: 'about:blank', title: 'Este respaldo no se puede borrar', status: 409 } })
    }
    return useRespaldos().borrar(r.id, { confirmacion: r.clave, motivo }, claveIdempotencia)
}
function alBorrar(r: Respaldo) {
    props.lista.reemplazar(r)
    const f = fechaRespaldo(r)
    toast.add({ title: 'Respaldo borrado', description: r.aviso ?? `El manual del ${f.dia} · ${f.hora} ya no está en el servidor ni en la copia remota.`, color: 'success', icon: 'i-lucide-check' })
}

function menu(r: Respaldo): DropdownMenuItem[] {
    const items: DropdownMenuItem[] = [{ label: 'Ver detalle', icon: 'i-lucide-panel-right-open', onSelect: () => verDetalle(r) }]
    if (r.descargable && r.comprobantes && puede('respaldos.descargar')) {
        items.push({ label: 'Descargar comprobantes', icon: 'i-lucide-download', disabled: caido.value, onSelect: () => pedirDescarga(r, 'comprobantes') })
    }
    if (r.borrable && puede('respaldos.borrar')) {
        items.push({ label: 'Borrar', icon: 'i-lucide-trash-2', color: 'error', disabled: caido.value, onSelect: () => pedirBorrar(r) })
    }
    return items
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="pestana-respaldos"
    >
        <!-- Error al leer: ni lista ni estado del servicio. -->
        <ProblemaAlerta
            v-if="lista.problema.value"
            :problema="lista.problema.value"
            :reintentar="() => lista.cargar()"
            :reintentando="lista.cargando.value"
            data-prueba="respaldos-error"
        />

        <!-- Cargando: filas grises. -->
        <div
            v-else-if="primeraCarga"
            class="flex flex-col gap-3"
            data-prueba="respaldos-cargando"
        >
            <USkeleton class="h-20 w-full rounded-2xl" />
            <USkeleton
                v-for="n in 6"
                :key="n"
                class="h-12 w-full"
            />
        </div>

        <template v-else-if="servicio && resumen">
            <!-- Servicio de respaldos caído: la última lista conocida, con los botones apagados. -->
            <UAlert
                v-if="caido"
                color="error"
                variant="subtle"
                icon="i-lucide-server"
                orientation="horizontal"
                :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: lista.cargando.value, onClick: () => lista.cargar() }]"
                data-prueba="respaldos-sin-servicio"
            >
                <template #description>
                    <strong class="font-semibold">El servicio de respaldos no responde.</strong>
                    La lista es la última conocida<template v-if="lista.leidaEn.value">
                        (leída hoy {{ formatearHora(lista.leidaEn.value) }})
                    </template> y no se puede pedir un respaldo ahora. El automático sigue su horario si el servicio vuelve.<template v-if="servicio.error">
                        {{ servicio.error }}.
                    </template>
                </template>
            </UAlert>

            <template v-else>
                <!-- Teléfono: las tres piezas en chips y una línea (tablero RespaldosMovil). -->
                <div
                    class="flex flex-wrap items-stretch gap-2 rounded-2xl bg-(--ax-panel) p-3 sm:gap-4 sm:p-3.5"
                    data-prueba="servicio-respaldos"
                >
                    <div class="flex flex-col items-start gap-1 sm:min-w-36 sm:flex-1">
                        <span class="text-xs text-muted max-sm:hidden">Servicio de respaldos</span>
                        <UBadge
                            :label="resumen.servicio.etiqueta"
                            :icon="resumen.servicio.icono"
                            :color="resumen.servicio.color"
                            variant="subtle"
                            class="rounded-full"
                        />
                    </div>
                    <USeparator
                        orientation="vertical"
                        class="max-sm:hidden"
                    />
                    <div class="flex flex-col items-start gap-1 sm:min-w-36 sm:flex-1">
                        <span class="text-xs text-muted max-sm:hidden">Cifrado</span>
                        <UBadge
                            :label="resumen.cifrado.etiqueta"
                            :icon="resumen.cifrado.icono"
                            :color="resumen.cifrado.color"
                            variant="subtle"
                            class="rounded-full"
                        />
                    </div>
                    <USeparator
                        orientation="vertical"
                        class="max-sm:hidden"
                    />
                    <div class="flex flex-col items-start gap-1 sm:min-w-36 sm:flex-1">
                        <span class="text-xs text-muted max-sm:hidden">Copia fuera del servidor</span>
                        <UBadge
                            :label="resumen.remoto.etiqueta"
                            :icon="resumen.remoto.icono"
                            :color="resumen.remoto.color"
                            variant="subtle"
                            class="rounded-full"
                        />
                    </div>
                    <USeparator
                        orientation="vertical"
                        class="max-sm:hidden"
                    />
                    <span class="w-full text-xs text-muted sm:hidden">
                        Automático {{ servicio.hora_diaria ? `a las ${servicio.hora_diaria}` : 'una vez al día' }} · se guardan {{ resumen.retencion }}
                    </span>
                    <div class="flex min-w-48 flex-[1.6] flex-col gap-0.5 max-sm:hidden">
                        <span class="text-xs text-muted">Se guardan</span>
                        <span class="text-sm font-bold text-highlighted">{{ resumen.retencion }}</span>
                        <span class="text-xs text-muted">Los 3 automáticos más nuevos nunca se borran. Los manuales no se borran solos.</span>
                    </div>
                </div>
                <p class="flex items-start gap-1.5 text-xs/5 text-muted max-sm:hidden">
                    <UIcon
                        name="i-lucide-clock"
                        class="mt-0.5 size-3.5 shrink-0"
                    />
                    <span>
                        <strong class="font-semibold text-toned">Automático, {{ servicio.hora_diaria ? `todos los días a las ${servicio.hora_diaria}` : 'una vez al día' }}:</strong>
                        copia la base y los comprobantes, los cifra, comprueba que el respaldo se lee completo y lo sube a la copia remota. Si el servidor estuvo apagado a esa hora, respalda al volver. Su estado también sale en
                        <ULink
                            v-if="enlace('/sistema/salud')"
                            :to="enlace('/sistema/salud')"
                            class="font-semibold text-primary hover:underline"
                        >Salud del sistema</ULink><template v-else>Salud del sistema</template>.
                    </span>
                </p>
            </template>

            <!-- INF-7 (A6): hay destino remoto y no hay clave age: nada sale del servidor. -->
            <UAlert
                v-if="servicio.remoto_sin_cifrar"
                color="warning"
                variant="subtle"
                icon="i-lucide-cloud-off"
                data-prueba="respaldos-remoto-sin-cifrar"
            >
                <template #description>
                    Los respaldos no se están copiando al almacenamiento externo: falta la clave de cifrado. En el servidor corre
                    <code class="rounded bg-elevated px-1 py-0.5 font-mono text-xs text-highlighted">{{ COMANDO_CLAVE_RESPALDOS }}</code>
                    y guarda la clave fuera del servidor.
                </template>
            </UAlert>

            <!-- Vacío: el primero lo hace el automático; antes de un cambio grande, uno ahora. -->
            <UEmpty
                v-if="vacio"
                icon="i-lucide-archive"
                title="Aún no hay respaldos"
                description="El automático hace el primero esta noche. Si vas a hacer un cambio grande (importar, unir routers), haz uno ahora."
                :actions="puede('respaldos.crear') ? [{ label: 'Hacer respaldo ahora', icon: 'i-lucide-archive', loading: lista.pidiendo.value, disabled: !lista.puedeRespaldar.value, onClick: () => lista.respaldarAhora() }] : []"
                variant="naked"
                data-prueba="respaldos-vacio"
            />

            <template v-else>
                <div class="flex flex-wrap items-center gap-2.5">
                    <UTabs
                        :model-value="filtro"
                        :items="itemsFiltro"
                        :content="false"
                        size="xs"
                        aria-label="Qué respaldos ver"
                        data-prueba="filtro-respaldos"
                        @update:model-value="valor => lista.cambiarFiltro(valor as FiltroRespaldos)"
                    />
                    <span class="text-xs text-muted max-sm:hidden">{{ textoFiltro[filtro] }}</span>
                </div>
                <UTable
                    :data="lista.filas.value"
                    :columns="columnas"
                    :loading="lista.cargando.value"
                    :empty="filtro === 'borrado' ? 'Nadie ha borrado un respaldo.' : 'La retención aún no ha quitado ninguno.'"
                    class="-mx-4 lg:-mx-5"
                    :class="caido ? 'opacity-80' : ''"
                    :ui="{ td: 'py-3', tr: 'cursor-pointer' }"
                    data-prueba="tabla-respaldos"
                    @select="(_evento, fila) => verDetalle(fila.original)"
                >
                    <template #fecha-cell="{ row }">
                        <div
                            class="flex min-w-0 flex-col"
                            :data-respaldo="row.original.id"
                            :data-estado="row.original.estado"
                        >
                            <span class="font-semibold text-highlighted tabular-nums">
                                {{ fechaRespaldo(row.original).dia }}<span class="sm:hidden"> · {{ fechaRespaldo(row.original).hora }}</span>
                            </span>
                            <span class="text-xs text-muted tabular-nums max-sm:hidden">{{ fechaRespaldo(row.original).hora }}</span>
                            <!-- Teléfono: tipo, quién y tamaño, y la nota del estado. -->
                            <span class="text-xs text-muted sm:hidden">
                                {{ tipoRespaldo(row.original).tipo }}<template v-if="row.original.solicitado_por"> · {{ row.original.solicitado_por.nombre }}</template><template v-if="row.original.tamano_bytes"> · {{ formatearTamanoRespaldo(row.original.tamano_bytes) }}</template>
                            </span>
                            <span class="text-xs whitespace-normal text-muted sm:hidden">{{ estadoRespaldo(row.original).nota }}</span>
                            <span
                                v-if="motivoUbicacion(row.original)"
                                class="text-xs whitespace-normal text-warning lg:hidden"
                            >{{ motivoUbicacion(row.original) }}</span>
                        </div>
                    </template>
                    <template #tipo-cell="{ row }">
                        <div class="flex flex-col">
                            <span class="font-semibold text-highlighted">{{ tipoRespaldo(row.original).tipo }}</span>
                            <span class="text-xs text-muted">{{ tipoRespaldo(row.original).quien }}</span>
                        </div>
                    </template>
                    <template #estado-cell="{ row }">
                        <div class="flex max-w-56 flex-col items-end gap-1 sm:items-start">
                            <UBadge
                                :label="estadoRespaldo(row.original).etiqueta"
                                :icon="estadoRespaldo(row.original).icono"
                                :color="estadoRespaldo(row.original).color"
                                variant="subtle"
                                :ui="{ leadingIcon: row.original.estado === 'en_curso' ? 'animate-spin' : '' }"
                            />
                            <UProgress
                                v-if="row.original.estado === 'en_curso'"
                                size="xs"
                                class="w-28 max-sm:hidden"
                                aria-label="Respaldando"
                            />
                            <span class="text-xs whitespace-normal text-muted max-sm:hidden">{{ estadoRespaldo(row.original).nota }}</span>
                        </div>
                    </template>
                    <template #tamano-cell="{ row }">
                        <div class="flex flex-col">
                            <span class="font-bold text-highlighted tabular-nums">{{ formatearTamanoRespaldo(row.original.tamano_bytes) }}</span>
                            <span
                                v-if="row.original.comprobantes"
                                class="text-xs whitespace-nowrap text-muted"
                            >Comprobantes {{ formatearTamanoRespaldo(row.original.comprobantes.tamano_bytes) }}</span>
                        </div>
                    </template>
                    <template #donde-cell="{ row }">
                        <div
                            v-if="ubicacionRespaldo(row.original.ubicacion)"
                            class="flex max-w-56 flex-col items-start gap-1"
                        >
                            <UBadge
                                :label="ubicacionRespaldo(row.original.ubicacion)?.etiqueta"
                                :icon="ubicacionRespaldo(row.original.ubicacion)?.icono"
                                :color="ubicacionRespaldo(row.original.ubicacion)?.color"
                                variant="subtle"
                                class="rounded-full"
                            />
                            <span
                                v-if="motivoUbicacion(row.original)"
                                class="text-xs whitespace-normal text-muted"
                                :data-prueba="`motivo-ubicacion-${row.original.id}`"
                            >{{ motivoUbicacion(row.original) }}</span>
                        </div>
                        <span
                            v-else
                            class="text-muted"
                        >—</span>
                    </template>
                    <template #acciones-cell="{ row }">
                        <!-- Los clics de aquí no abren el detalle de la fila. -->
                        <div
                            class="flex items-center justify-end gap-1"
                            @click.stop
                        >
                            <UButton
                                v-if="row.original.descargable && puede('respaldos.descargar')"
                                label="Descargar"
                                icon="i-lucide-download"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                :disabled="caido"
                                data-prueba="descargar-respaldo"
                                @click="pedirDescarga(row.original)"
                            />
                            <UButton
                                v-else-if="row.original.estado === 'fallido' && puede('respaldos.crear')"
                                label="Respaldar ahora"
                                icon="i-lucide-refresh-cw"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                :disabled="!lista.puedeRespaldar.value"
                                :loading="lista.pidiendo.value"
                                @click="lista.respaldarAhora()"
                            />
                            <span
                                v-else-if="row.original.estado === 'listo' && row.original.cifrado === false"
                                class="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted"
                                title="Solo se descargan respaldos cifrados con age"
                            >
                                <UIcon
                                    name="i-lucide-lock"
                                    class="size-3.5"
                                />No se descarga
                            </span>
                            <UDropdownMenu
                                :items="menu(row.original)"
                                :content="{ align: 'end' }"
                            >
                                <UButton
                                    icon="i-lucide-ellipsis"
                                    color="neutral"
                                    variant="ghost"
                                    size="sm"
                                    :aria-label="`Más acciones del respaldo del ${fechaRespaldo(row.original).dia}`"
                                />
                            </UDropdownMenu>
                        </div>
                    </template>
                </UTable>
                <div
                    v-if="lista.siguiente.value"
                    class="flex justify-center"
                >
                    <UButton
                        label="Cargar más"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="lista.cargandoMas.value"
                        @click="lista.cargarMas()"
                    />
                </div>
            </template>
        </template>

        <RespaldoDetalle
            v-model:open="detalleAbierto"
            :respaldo="elegido"
            @descargar="parte => elegido && pedirDescarga(elegido, parte)"
            @borrar="elegido && pedirBorrar(elegido)"
        />
        <ConfirmacionModal
            v-model:open="descargarAbierto"
            :titulo="tituloDescarga"
            :resumen="resumenDescarga"
            efecto="Queda registrado que lo descargaste, desde qué IP y con qué navegador. Se abre con la clave age del servidor y no trae el .env: sin la clave AAA_PPP_KEY no se leen contraseñas. Si se corta, la descarga sigue donde quedó."
            :confirmar="etiquetaDescarga"
            icono="i-lucide-download"
            color="primary"
            :ejecutar="descargar"
        />
        <AccionMotivoModal
            v-if="aBorrar?.clave"
            v-model:open="borrarAbierto"
            :titulo="tituloBorrar"
            :resumen="resumenBorrar"
            efecto="Se borra del servidor y de la copia remota. No se puede deshacer. Los automáticos no se borran a mano: los quita la retención."
            confirmar="Borrar respaldo"
            icono="i-lucide-trash-2"
            placeholder="Ej.: ya no hace falta, era antes de importar"
            :minimo="5"
            :escribir="aBorrar.clave"
            :ejecutar="borrar"
            @hecho="alBorrar"
        />
    </div>
</template>
