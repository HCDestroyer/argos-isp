<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Equipos en casa del cliente» dentro de la tarjeta Equipo (tableros `Pend1203EquiposCliente` y su
 * versión de teléfono, pendientes de aprobación, 4 dic 2026; §10.15). Inalámbrico: antena y router
 * del cliente; fibra: la ONU y el router propio. Cada equipo con marca, modelo, la línea del comodato,
 * serie, MAC, IP de gestión con «Abrir», usuario y la clave `••••••` (`ClaveGuardada`). Los
 * decodificadores que reporta Nodo no se anotan a mano: van en el bloque de TV del servicio.
 */
const props = defineProps<{
    servicioId: number
    codigo: string
    cliente: string
    tecnologia: 'inalambrico' | 'fibra'
    comodatos: EquipoServicio[] | null
}>()

const { puede } = usePermisos()
const toast = useToast()

const equipos = shallowRef<EquipoCliente[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

async function cargar() {
    cargando.value = true
    const r = await useEquiposCliente().listar(props.servicioId)
    cargando.value = false
    equipos.value = r.ok ? r.data.data.filter(esEquipoManual).sort((a, b) => ordenRolEquipo(a.rol) - ordenRolEquipo(b.rol)) : null
    problema.value = r.ok ? null : r.problema
}
onMounted(cargar)

const libres = computed(() => rolesLibres(equipos.value ?? []))
const formularioAbierto = ref(false)
const editando = shallowRef<EquipoCliente | null>(null)
const claveAbierta = ref(false)
const claveDe = shallowRef<EquipoCliente | null>(null)

function agregar() {
    editando.value = null
    formularioAbierto.value = true
}
function editar(e: EquipoCliente) {
    editando.value = e
    formularioAbierto.value = true
}
function cambiarClave(e: EquipoCliente) {
    claveDe.value = e
    claveAbierta.value = true
}
function reemplazar(e: EquipoCliente, texto: string) {
    const lista = equipos.value ?? []
    equipos.value = lista.some(x => x.id === e.id) ? lista.map(x => (x.id === e.id ? e : x)) : [...lista, e].sort((a, b) => ordenRolEquipo(a.rol) - ordenRolEquipo(b.rol))
    toast.add({ title: texto, icon: 'i-lucide-check', color: 'success' })
}

function leerClave(e: EquipoCliente) {
    return async (): Promise<Resultado<string | null>> => {
        const r = await useEquiposCliente().verClave(props.servicioId, e.id)
        return r.ok ? { ok: true, data: r.data.clave } : r
    }
}
function guardarClave(usuario: string | null, clave: string) {
    const e = claveDe.value
    if (!e) {
        return Promise.resolve({ ok: false as const, problema: { type: 'about:blank', title: 'Elige un equipo', status: 0 } })
    }
    return useEquiposCliente().fijarClave(props.servicioId, e, usuario, clave, nuevaClaveIdempotencia())
}
async function alGuardarClave() {
    await cargar()
    toast.add({ title: 'Clave anotada', description: 'Quedó en la bitácora sin el valor.', icon: 'i-lucide-check', color: 'success' })
}

const que = (e: EquipoCliente) => `${e.rol === 'router_cliente' ? 'el' : 'la'} ${e.rol === 'onu' ? 'ONU' : nombreRolEquipo(e.rol, props.tecnologia).toLocaleLowerCase('es-GT')} de ${props.cliente}`
const cambio = (e: EquipoCliente) => (e.clave_cambiada_en ? `Clave anotada el ${formatearFechaHora(e.clave_cambiada_en)}` : null)
</script>

<template>
    <section
        class="flex flex-col gap-3 border-b border-(--ax-borde) p-4"
        data-prueba="equipos-cliente"
    >
        <div class="flex flex-wrap items-center gap-2">
            <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                Equipos en casa del cliente
            </h3>
            <span class="hidden text-xs text-muted sm:inline">{{ tecnologia === 'fibra' ? 'La ONU de SmartOLT y el router propio del cliente.' : 'Antena y router en casa del cliente.' }}</span>
            <UButton
                v-if="puede('equipos_cliente.agregar') && equipos && libres.length"
                label="Agregar equipo"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                size="sm"
                data-prueba="equipos-cliente-agregar"
                @click="agregar()"
            />
        </div>

        <USkeleton
            v-if="cargando && !equipos"
            class="h-40"
        />
        <div
            v-else-if="problema"
            class="flex flex-col items-start gap-2 rounded-xl bg-(--ax-panel) p-3"
            data-prueba="equipos-cliente-error"
        >
            <b class="text-sm text-highlighted">No se pudieron leer los equipos del cliente</b>
            <span class="text-sm text-muted">{{ problema.detail ?? problema.title }}. No se cambió nada.</span>
            <UButton
                label="Reintentar"
                icon="i-lucide-refresh-cw"
                size="sm"
                :loading="cargando"
                @click="cargar()"
            />
        </div>
        <p
            v-else-if="equipos && !equipos.length"
            class="text-sm text-muted"
        >
            Sin equipos anotados. {{ tecnologia === 'fibra' ? 'Agrega el router propio del cliente si lo tiene.' : 'Agrega la antena y el router del cliente.' }}
        </p>
        <div
            v-else-if="equipos"
            class="grid gap-3 md:grid-cols-2"
        >
            <article
                v-for="e in equipos"
                :key="e.id"
                class="flex min-w-0 flex-col gap-2.5 rounded-xl bg-(--ax-panel) p-3.5"
                :data-equipo="e.rol"
            >
                <div class="flex items-start gap-2.5">
                    <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ui-bg) text-muted">
                        <UIcon
                            :name="iconoRolEquipo(e.rol)"
                            class="size-4.5"
                        />
                    </span>
                    <div class="min-w-0 flex-1">
                        <b class="block text-sm text-highlighted">{{ nombreRolEquipo(e.rol, tecnologia) }}</b>
                        <span class="block truncate text-xs text-muted">{{ modeloEquipoCliente(e) }}</span>
                    </div>
                    <UButton
                        v-if="puede('equipos_cliente.editar')"
                        icon="i-lucide-pencil"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        :aria-label="`Editar ${nombreRolEquipo(e.rol, tecnologia)}`"
                        data-prueba="equipo-cliente-editar"
                        @click="editar(e)"
                    />
                </div>
                <div>
                    <UBadge
                        v-bind="comodatoEquipoCliente(e, comodatos)"
                        variant="soft"
                        size="sm"
                    />
                </div>
                <div class="flex flex-col">
                    <DatoPar
                        etiqueta="Serie"
                        :valor="e.serie ?? '—'"
                        mono
                    />
                    <DatoPar
                        etiqueta="MAC"
                        :valor="e.mac ?? '—'"
                        mono
                    />
                    <DatoPar etiqueta="IP de gestión">
                        <span class="inline-flex items-center gap-1.5">
                            <b class="font-mono text-[0.8rem]">{{ textoGestion(e.ip_gestion, e.puerto) }}</b>
                            <UButton
                                v-if="urlGestion(e.ip_gestion, e.puerto)"
                                label="Abrir"
                                icon="i-lucide-external-link"
                                variant="link"
                                size="xs"
                                class="px-0"
                                :to="urlGestion(e.ip_gestion, e.puerto) ?? undefined"
                                target="_blank"
                            />
                        </span>
                    </DatoPar>
                    <DatoPar
                        etiqueta="Usuario"
                        :valor="e.usuario ?? '—'"
                        mono
                    />
                    <DatoPar etiqueta="Clave">
                        <ClaveGuardada
                            :tiene-clave="e.tiene_clave"
                            :puede-ver="puede('equipos_cliente.ver_clave')"
                            :puede-cambiar="puede('equipos_cliente.fijar_clave')"
                            :que="que(e)"
                            :leer="leerClave(e)"
                            @cambiar="cambiarClave(e)"
                        />
                    </DatoPar>
                </div>
                <span
                    v-if="cambio(e)"
                    class="flex items-center gap-1.5 text-xs text-muted"
                >
                    <UIcon
                        name="i-lucide-lock"
                        class="size-3"
                    />
                    {{ cambio(e) }}
                </span>
            </article>
        </div>
        <p
            v-if="equipos?.length"
            class="flex items-start gap-1.5 text-xs text-muted"
        >
            <UIcon
                name="i-lucide-info"
                class="mt-0.5 size-3.5 shrink-0"
            />
            Ver o copiar una clave queda en la bitácora (quién, cuándo y de qué equipo, nunca la clave). Nunca sale en listas, avisos ni en el portal.
        </p>

        <EquipoClienteSlideover
            v-if="puede('equipos_cliente.agregar') || puede('equipos_cliente.editar')"
            v-model:open="formularioAbierto"
            :servicio-id="servicioId"
            :codigo="codigo"
            :tecnologia="tecnologia"
            :equipo="editando"
            :roles="libres"
            :comodatos="comodatos"
            @guardado="e => reemplazar(e, editando ? 'Equipo guardado' : 'Equipo agregado')"
        />
        <EquipoClaveModal
            v-if="puede('equipos_cliente.fijar_clave')"
            v-model:open="claveAbierta"
            :titulo="claveDe ? `Cambiar la clave ${claveDe.rol === 'router_cliente' ? 'del' : 'de la'} ${claveDe.rol === 'onu' ? 'ONU' : nombreRolEquipo(claveDe.rol, tecnologia).toLocaleLowerCase('es-GT')}` : 'Cambiar la clave'"
            :resumen="claveDe ? [{ etiqueta: 'Servicio', valor: codigo }, { etiqueta: 'Equipo', valor: [modeloEquipoCliente(claveDe), claveDe.serie].filter(Boolean).join(' · ') }] : []"
            :usuario-inicial="claveDe?.usuario ?? null"
            :guardar="guardarClave"
            @hecho="alGuardarClave"
        />
    </section>
</template>
