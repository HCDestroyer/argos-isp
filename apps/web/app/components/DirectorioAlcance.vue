<script setup lang="ts">
import type { Problem, Schema } from '@argosisp/contracts'

/**
 * Directorio de clientes › Quién puede buscar (tablero `DirAlcance`, `directorio.alcance`): por rol y
 * por persona, cada servidor con sus empresas y el nivel (Ninguno, Resultado, Básica, Servicios). Lo
 * que el servidor no permite queda apagado. En una persona cada fila dice lo que da su rol y la
 * primera opción es «Como su rol»; `Ninguno` le quita lo que da el rol. Las empresas demo van
 * marcadas y quedan en «Ninguno» salvo que se elijan. Por defecto nadie busca, ni el administrador.
 *
 * Los cambios se guardan con la isla dinámica (Descartar · Guardar, 409 con «Volver a cargar»).
 * Lee los roles (`roles.ver`) y, al pasar a «Por persona», los usuarios (`usuarios.ver`).
 */
type RolAlcance = Schema<'Rol'>
type PersonaAlcance = Schema<'Usuario'>
type Valor = NivelAlcance | 'rol'

const { puede, enlace } = usePermisos()
const alcance = useDirectorioAlcance()

const modo = ref<SujetoAlcance>('rol')
const filtro = ref('')
const conexiones = shallowRef<ConexionDirectorio[]>([])
const ajustes = shallowRef<AjustesDirectorio | null>(null)
const roles = shallowRef<RolAlcance[]>([])
const alcancesRoles = ref<Record<number, AlcanceDirectorio>>({})
const usuarios = shallowRef<PersonaAlcance[] | null>(null)
const problema = ref<Problem | null>(null)
const problemaUsuarios = ref<Problem | null>(null)
const cargando = ref(true)
const cargandoUsuarios = ref(false)

async function cargar() {
    cargando.value = true
    problema.value = null
    // Conexiones y ajustes aceptan `directorio.alcance` como permiso alterno de `directorio.conexiones`.
    // Elegir por rol necesita leer los roles (`roles.ver`): sin él se dice, no se adivina.
    const puedeLeerDirectorio = puede('directorio.alcance') || puede('directorio.conexiones')
    const [c, a, r] = await Promise.all([
        puedeLeerDirectorio ? useDirectorioServidores().conexiones() : Promise.resolve(sinPermisoDirectorio('directorio.alcance')),
        puedeLeerDirectorio ? useDirectorioServidores().ajustes() : Promise.resolve(sinPermisoDirectorio('directorio.alcance')),
        puede('roles.ver') ? useRoles().listar() : Promise.resolve(sinPermisoDirectorio('roles.ver')),
    ])
    if (!c.ok || !a.ok || !r.ok) {
        cargando.value = false
        problema.value = [c, a, r].flatMap(x => (x.ok ? [] : [x.problema]))[0] ?? null
        return
    }
    conexiones.value = c.data
    ajustes.value = a.data
    roles.value = r.data
    // El alcance de cada rol: para el resumen de la lista y para «Su rol: …» en cada persona.
    const leidos = await Promise.all(r.data.map(rol => alcance.ver('rol', rol.id)))
    const fallo = leidos.find(x => !x.ok)
    cargando.value = false
    if (fallo && !fallo.ok) {
        problema.value = fallo.problema
        return
    }
    alcancesRoles.value = Object.fromEntries(leidos.flatMap(x => (x.ok ? [[x.data.sujeto_id, x.data]] : [])))
    if (!sujeto.value && roles.value[0]) {
        void elegir('rol', roles.value[0].id, false)
    }
}
onMounted(() => void cargar())

async function cargarUsuarios() {
    cargandoUsuarios.value = true
    problemaUsuarios.value = null
    const r = puede('usuarios.ver') ? await useUsuarios().listar() : sinPermisoDirectorio('usuarios.ver')
    cargandoUsuarios.value = false
    if (!r.ok) {
        problemaUsuarios.value = r.problema
        return
    }
    usuarios.value = r.data.data
}

/** Servidores vivos con sus empresas (los que se pueden elegir aquí). */
const servidores = computed(() => conexiones.value.filter(c => !c.dado_de_baja_en))
const propio = computed(() => servidores.value.find(c => c.propio) ?? null)

const tienePermiso = (rol: RolAlcance) => rol.permisos.includes('directorio.buscar')

/** «3 servidores · hasta Servicios», «Nadie busca». */
function resumenRol(rol: RolAlcance): string {
    const pares = (alcancesRoles.value[rol.id]?.pares ?? []).filter(p => p.nivel !== 'ninguno')
    if (!pares.length) {
        return 'Nadie busca'
    }
    const cuantos = new Set(pares.map(p => p.servidor_id)).size
    const tope = pares.reduce<NivelAlcance>((m, p) => nivelMayor(m, p.nivel), 'ninguno')
    return `${cuantos} ${cuantos === 1 ? 'servidor' : 'servidores'} · hasta ${NIVELES[tope].etiqueta}`
}

const rolesFiltrados = computed(() => roles.value.filter(r => normalizarBusqueda(r.nombre).includes(normalizarBusqueda(filtro.value.trim()))))
const usuariosFiltrados = computed(() => (usuarios.value ?? []).filter(u => u.activo && normalizarBusqueda(`${u.nombre} ${u.email}`).includes(normalizarBusqueda(filtro.value.trim()))))

/* ---------------------------------------------------------------- sujeto elegido */
const sujeto = ref<{ tipo: SujetoAlcance, id: number } | null>(null)
const leido = shallowRef<AlcanceDirectorio | null>(null)
const problemaSujeto = ref<Problem | null>(null)
const cargandoSujeto = ref(false)
/** Valor de cada fila `servidor:empresa`; en una persona, `rol` = como su rol. */
const valores = ref<Record<string, Valor>>({})
const excluir = ref<boolean | null>(null)
/** En el teléfono: la lista o el detalle (a pantalla completa). */
const detalleMovil = ref(false)

const rolElegido = computed(() => (sujeto.value?.tipo === 'rol' ? roles.value.find(r => r.id === sujeto.value?.id) ?? null : null))
const usuarioElegido = computed(() => (sujeto.value?.tipo === 'usuario' ? usuarios.value?.find(u => u.id === sujeto.value?.id) ?? null : null))
const rolesDelUsuario = computed(() => (usuarioElegido.value ? roles.value.filter(r => usuarioElegido.value?.roles.some(a => a.role_id === r.id)) : []))
const sujetoConPermiso = computed(() => (rolElegido.value ? tienePermiso(rolElegido.value) : rolesDelUsuario.value.some(tienePermiso)))
const nombreRoles = computed(() => rolesDelUsuario.value.map(r => nombreRol(r.nombre)).join(', ') || 'sin rol')

function clave(servidorId: number, empresaId: number): string {
    return `${servidorId}:${empresaId}`
}

/** Lo que dan los roles de la persona en una empresa (el mayor de todos). */
function nivelDelRol(servidorId: number, empresaId: number): NivelAlcance {
    return rolesDelUsuario.value.reduce<NivelAlcance>((m, rol) => {
        const par = alcancesRoles.value[rol.id]?.pares.find(p => p.servidor_id === servidorId && p.empresa_id === empresaId)
        return par ? nivelMayor(m, par.nivel) : m
    }, 'ninguno')
}

/** El excluir de los roles de la persona (si alguno lo excluye). */
const excluirDelRol = computed(() => rolesDelUsuario.value.some(r => alcancesRoles.value[r.id]?.excluir_propio === true))

function valoresDe(lectura: AlcanceDirectorio): Record<string, Valor> {
    const resultado: Record<string, Valor> = {}
    for (const servidor of servidores.value) {
        for (const empresa of servidor.empresas) {
            const par = lectura.pares.find(p => p.servidor_id === servidor.id && p.empresa_id === empresa.id)
            resultado[clave(servidor.id, empresa.id)] = par?.nivel ?? (lectura.sujeto_tipo === 'usuario' ? 'rol' : 'ninguno')
        }
    }
    return resultado
}

const control = useCambiosIsla({
    cantidad: () => {
        if (!leido.value) {
            return 0
        }
        const base = valoresDe(leido.value)
        const filas = Object.keys(valores.value).filter(k => valores.value[k] !== base[k]).length
        return filas + (excluir.value !== leido.value.excluir_propio ? 1 : 0)
    },
    guardar,
    descartar: () => {
        if (leido.value) {
            valores.value = valoresDe(leido.value)
            excluir.value = leido.value.excluir_propio
        }
    },
    vigilar: () => [valores.value, excluir.value],
})

/** `abrir`: en el teléfono pasa al detalle (no al elegir el primero solo al cargar). */
async function elegir(tipo: SujetoAlcance, id: number, abrir = true) {
    if (control.cantidad > 0) {
        control.sacudidas++
        control.avisoSalir = true
        return
    }
    sujeto.value = { tipo, id }
    detalleMovil.value = abrir
    cargandoSujeto.value = true
    problemaSujeto.value = null
    const r = tipo === 'rol' && alcancesRoles.value[id] ? { ok: true as const, data: alcancesRoles.value[id] } : await alcance.ver(tipo, id)
    cargandoSujeto.value = false
    if (!r.ok) {
        leido.value = null
        problemaSujeto.value = r.problema
        return
    }
    leido.value = r.data
    valores.value = valoresDe(r.data)
    excluir.value = r.data.excluir_propio
}

function recargarSujeto() {
    if (sujeto.value) {
        const { tipo, id } = sujeto.value
        if (tipo === 'rol') {
            alcancesRoles.value = Object.fromEntries(Object.entries(alcancesRoles.value).filter(([k]) => Number(k) !== id))
        }
        void elegir(tipo, id)
    }
}

watch(modo, (nuevo, anterior) => {
    if (control.cantidad > 0) {
        control.sacudidas++
        control.avisoSalir = true
        modo.value = anterior
        return
    }
    filtro.value = ''
    if (nuevo === 'usuario' && usuarios.value === null) {
        void cargarUsuarios()
    }
})

async function guardar(): Promise<ResultadoGuardarIsla> {
    const actual = sujeto.value
    const base = leido.value
    if (!actual || !base) {
        return { ok: false, mensaje: null }
    }
    const pares = Object.entries(valores.value).flatMap(([k, v]) => {
        const [servidor_id = 0, empresa_id = 0] = k.split(':').map(Number)
        if (v === 'rol' || (actual.tipo === 'rol' && v === 'ninguno')) {
            return []
        }
        return [{ servidor_id, empresa_id, nivel: v }]
    })
    const r = await alcance.fijar(actual.tipo, actual.id, { excluir_propio: excluir.value, pares, version: base.version })
    if (!r.ok) {
        return { ok: false, mensaje: r.problema.status === 409 ? `No se guardó: otra persona cambió el alcance de ${tituloSujeto.value}. Vuelve a cargar.` : mensajeIsla(r.problema) }
    }
    leido.value = r.data
    valores.value = valoresDe(r.data)
    excluir.value = r.data.excluir_propio
    if (actual.tipo === 'rol') {
        alcancesRoles.value[actual.id] = r.data
    }
    const cuantos = new Set(r.data.pares.filter(p => p.nivel !== 'ninguno').map(p => p.servidor_id)).size
    return { ok: true, texto: `Guardado · ${tituloSujeto.value} busca en ${cuantos} ${cuantos === 1 ? 'servidor' : 'servidores'}` }
}

const tituloSujeto = computed(() => (rolElegido.value ? nombreRol(rolElegido.value.nombre) : usuarioElegido.value?.nombre ?? ''))

/** Subtítulo de cada fila: lo que ve con ese nivel, o en una persona lo que da su rol y el ajuste. */
function textoFila(servidor: ConexionDirectorio, empresa: ConexionDirectorio['empresas'][number]): string {
    const valor = valores.value[clave(servidor.id, empresa.id)] ?? 'ninguno'
    if (sujeto.value?.tipo === 'usuario') {
        const delRol = nivelDelRol(servidor.id, empresa.id)
        const base = `Su rol ${nombreRoles.value}: ${NIVELES[delRol].etiqueta}`
        if (valor === 'rol') {
            return base
        }
        return valor === 'ninguno' ? `${base} · quitado aquí` : `${base} · ajustado aquí a ${NIVELES[valor].etiqueta}`
    }
    if (empresa.es_demo && valor === 'ninguno') {
        return 'Empresa de prueba: queda fuera salvo que la elijas aquí'
    }
    return valor === 'rol' ? '' : NIVELES[valor].ayuda
}

function estadoConexion(servidor: ConexionDirectorio): EstadoServidor | null {
    if (servidor.sin_acceso_motivo) {
        return estadoServidor('sin_acceso', servidor.sin_acceso_motivo)
    }
    return servidor.incompatible_desde ? 'incompatible' : null
}

function nombreRol(nombre: string): string {
    return nombre.charAt(0).toUpperCase() + nombre.slice(1).replace(/_/g, ' ')
}

const opcionesExcluir = [
    { label: 'Como su rol', value: 'rol' },
    { label: 'Sí', value: 'si' },
    { label: 'No', value: 'no' },
]
const excluirUsuario = computed<string>({
    get: () => (excluir.value === null ? 'rol' : excluir.value ? 'si' : 'no'),
    set: (v) => {
        excluir.value = v === 'rol' ? null : v === 'si'
    },
})

const pestanasModo = [
    { label: 'Por rol', value: 'rol' },
    { label: 'Por persona', value: 'usuario' },
]
const modoTexto = computed<string>({
    get: () => modo.value,
    set: (v) => {
        modo.value = v === 'usuario' ? 'usuario' : 'rol'
    },
})
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1"
        data-prueba="pestana-alcances"
    >
        <UAlert
            color="info"
            variant="subtle"
            icon="i-lucide-info"
            title="Por defecto nadie busca, ni el administrador."
            data-prueba="regla-alcance"
        >
            <template #description>
                <p>Para buscar, una persona necesita el permiso «Buscar en el directorio» en su rol y aquí, al menos un servidor con una empresa.</p>
                <p
                    class="mt-1"
                    data-prueba="regla-iris"
                >
                    Para buscar desde Iris, además: su permiso en Iris y su usuario de Argos vinculado.
                </p>
            </template>
        </UAlert>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <div
            v-else-if="cargando"
            class="flex flex-col gap-3"
            aria-busy="true"
        >
            <USkeleton class="h-5 w-2/5" />
            <USkeleton class="h-4 w-3/4" />
            <USkeleton class="h-4 w-3/5" />
        </div>

        <div
            v-else
            class="-mx-4 grid min-w-0 border-t border-(--ax-borde) lg:-mx-5 lg:min-h-0 lg:flex-1 lg:grid-cols-[18rem_minmax(0,1fr)]"
        >
            <!-- Lista de roles o personas. -->
            <div
                class="flex min-w-0 flex-col gap-2 p-3 lg:min-h-0 lg:border-e lg:border-(--ax-borde)"
                :class="detalleMovil ? 'max-lg:hidden' : ''"
                data-prueba="lista-sujetos"
            >
                <UTabs
                    v-model="modoTexto"
                    :items="pestanasModo"
                    :content="false"
                    size="sm"
                    :ui="{ trigger: 'grow' }"
                    data-prueba="modo-alcance"
                />
                <UInput
                    v-model="filtro"
                    icon="i-lucide-search"
                    :placeholder="modo === 'rol' ? 'Buscar un rol…' : 'Buscar una persona…'"
                    :aria-label="modo === 'rol' ? 'Buscar un rol' : 'Buscar una persona'"
                    class="w-full"
                />
                <div class="flex min-w-0 flex-col gap-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                    <template v-if="modo === 'rol'">
                        <UButton
                            v-for="rol in rolesFiltrados"
                            :key="rol.id"
                            color="neutral"
                            :variant="sujeto?.tipo === 'rol' && sujeto.id === rol.id ? 'soft' : 'ghost'"
                            class="justify-start gap-3 rounded-xl p-2.5 text-start"
                            :data-rol="rol.nombre"
                            @click="elegir('rol', rol.id)"
                        >
                            <span
                                class="flex size-8 shrink-0 items-center justify-center rounded-lg"
                                :class="resumenRol(rol) === 'Nadie busca' ? 'bg-elevated text-muted' : 'bg-primary/10 text-primary'"
                            >
                                <UIcon
                                    name="i-lucide-shield"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-col">
                                <span class="truncate font-semibold text-highlighted">{{ nombreRol(rol.nombre) }}</span>
                                <span class="truncate text-xs font-normal text-muted">{{ resumenRol(rol) }}</span>
                            </span>
                        </UButton>
                    </template>
                    <template v-else>
                        <ProblemaAlerta
                            v-if="problemaUsuarios"
                            :problema="problemaUsuarios"
                            :reintentar="cargarUsuarios"
                            :reintentando="cargandoUsuarios"
                        />
                        <USkeleton
                            v-else-if="cargandoUsuarios"
                            class="h-12 w-full"
                        />
                        <UButton
                            v-for="usuario in usuariosFiltrados"
                            v-else
                            :key="usuario.id"
                            color="neutral"
                            :variant="sujeto?.tipo === 'usuario' && sujeto.id === usuario.id ? 'soft' : 'ghost'"
                            class="justify-start gap-3 rounded-xl p-2.5 text-start"
                            :data-usuario="usuario.nombre"
                            @click="elegir('usuario', usuario.id)"
                        >
                            <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-elevated text-muted">
                                <UIcon
                                    name="i-lucide-user"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-col">
                                <span class="truncate font-semibold text-highlighted">{{ usuario.nombre }}</span>
                                <span class="truncate text-xs font-normal text-muted">{{ usuario.roles.map(r => nombreRol(r.rol)).join(', ') || 'Sin rol' }}</span>
                            </span>
                        </UButton>
                    </template>
                </div>
            </div>

            <!-- Detalle: el alcance del rol o la persona elegida. -->
            <div
                class="flex min-w-0 flex-col lg:min-h-0"
                :class="detalleMovil ? '' : 'max-lg:hidden'"
                data-prueba="detalle-alcance"
            >
                <div
                    v-if="!sujeto"
                    class="p-6"
                >
                    <UEmpty
                        icon="i-lucide-users"
                        title="Elige un rol o una persona"
                        description="Para ver y cambiar en qué servidores y empresas busca."
                        variant="naked"
                    />
                </div>
                <template v-else>
                    <div class="flex flex-col gap-3 px-4 pt-3.5 pb-2.5 lg:px-5">
                        <UButton
                            label="Volver"
                            icon="i-lucide-chevron-left"
                            color="neutral"
                            variant="ghost"
                            size="sm"
                            class="-ms-2 self-start lg:hidden"
                            @click="detalleMovil = false"
                        />
                        <div class="flex items-center gap-2.5">
                            <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                <UIcon
                                    :name="sujeto.tipo === 'rol' ? 'i-lucide-shield' : 'i-lucide-user'"
                                    class="size-[1.125rem]"
                                />
                            </span>
                            <div class="flex min-w-0 flex-1 flex-col">
                                <span
                                    class="truncate text-base font-semibold text-highlighted"
                                    data-prueba="titulo-sujeto"
                                >{{ sujeto.tipo === 'rol' ? `Rol ${tituloSujeto}` : tituloSujeto }}</span>
                                <span class="text-sm text-muted">{{ sujeto.tipo === 'rol' ? 'Lo que elijas vale para todas las personas con este rol' : `Rol ${nombreRoles} · lo de aquí ajusta lo de su rol` }}</span>
                            </div>
                            <UBadge
                                :label="sujetoConPermiso ? 'Tiene el permiso' : 'Sin el permiso'"
                                :icon="sujetoConPermiso ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                                :color="sujetoConPermiso ? 'success' : 'warning'"
                                variant="subtle"
                                size="sm"
                                class="max-sm:hidden"
                            />
                        </div>
                        <UAlert
                            v-if="!sujetoConPermiso"
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-triangle-alert"
                            :title="`${sujeto.tipo === 'rol' ? tituloSujeto : `El rol de ${tituloSujeto}`} todavía no tiene el permiso «Buscar en el directorio».`"
                            description="Sin ese permiso, lo que elijas aquí no sirve. Dáselo en Roles y permisos."
                            :actions="enlace('/usuarios/roles') ? [{ label: 'Abrir Roles y permisos', color: 'neutral', variant: 'outline', to: enlace('/usuarios/roles') ?? undefined }] : undefined"
                            data-prueba="sin-permiso-buscar"
                        />
                        <ProblemaAlerta
                            v-if="problemaSujeto"
                            :problema="problemaSujeto"
                            :reintentar="recargarSujeto"
                            :reintentando="cargandoSujeto"
                        />
                        <div
                            v-else-if="leido && propio"
                            class="flex flex-col gap-3 rounded-2xl border border-(--ax-borde) px-3.5 py-2.5 sm:flex-row sm:items-center"
                        >
                            <div class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">Excluir este servidor ({{ ajustes?.nombre_servidor ?? propio.nombre }})</span>
                                <span class="text-xs text-muted">Busca solo en los otros: los clientes de aquí ya los encuentra en Clientes.</span>
                                <span
                                    class="text-xs text-muted"
                                    data-prueba="nota-excluir-iris"
                                >En Iris el servidor propio nunca aparece en «otros Argos».</span>
                            </div>
                            <USwitch
                                v-if="sujeto.tipo === 'rol'"
                                :model-value="excluir === true"
                                size="lg"
                                aria-label="Excluir este servidor"
                                data-prueba="excluir-propio"
                                @update:model-value="(v: boolean) => excluir = v"
                            />
                            <UTabs
                                v-else
                                v-model="excluirUsuario"
                                :items="opcionesExcluir"
                                :content="false"
                                size="xs"
                                :aria-label="`Excluir este servidor (su rol: ${excluirDelRol ? 'sí' : 'no'})`"
                                data-prueba="excluir-propio"
                            />
                        </div>
                    </div>

                    <div
                        v-if="cargandoSujeto"
                        class="flex flex-col gap-3 p-5"
                        aria-busy="true"
                    >
                        <USkeleton class="h-4 w-2/3" />
                        <USkeleton class="h-4 w-1/2" />
                    </div>
                    <div
                        v-else-if="leido"
                        class="flex min-w-0 flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
                        data-prueba="matriz-alcance"
                    >
                        <template
                            v-for="servidor in servidores"
                            :key="servidor.id"
                        >
                            <div class="flex flex-wrap items-center gap-2 border-y border-(--ax-borde) bg-elevated/50 px-4 py-2.5 text-sm lg:px-5">
                                <UIcon
                                    name="i-lucide-server"
                                    class="size-4 text-muted"
                                />
                                <span class="font-semibold text-highlighted">{{ servidor.nombre }}</span>
                                <UBadge
                                    v-if="servidor.propio"
                                    label="Este servidor"
                                    color="primary"
                                    variant="soft"
                                    size="sm"
                                />
                                <UBadge
                                    v-if="estadoConexion(servidor)"
                                    :label="ESTADOS_SERVIDOR[estadoConexion(servidor) ?? 'sin_probar'].etiqueta"
                                    :icon="ESTADOS_SERVIDOR[estadoConexion(servidor) ?? 'sin_probar'].icono"
                                    :color="ESTADOS_SERVIDOR[estadoConexion(servidor) ?? 'sin_probar'].color"
                                    variant="subtle"
                                    size="sm"
                                />
                                <span class="flex-1" />
                                <span class="text-xs text-muted">Este servidor te deja ver hasta <b class="text-default">{{ NIVELES[servidor.nivel_maximo].etiqueta }}</b></span>
                            </div>
                            <div
                                v-for="empresa in servidor.empresas"
                                :key="empresa.id"
                                class="flex flex-col gap-2 border-b border-(--ax-borde) px-4 py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:gap-3.5 lg:px-5"
                                :data-fila="`${servidor.nombre}:${empresa.nombre}`"
                            >
                                <div class="flex min-w-0 flex-1 flex-col">
                                    <span class="flex flex-wrap items-center gap-1.5 font-semibold text-highlighted">
                                        {{ empresa.nombre }}
                                        <UBadge
                                            v-if="empresa.es_demo"
                                            label="Demo"
                                            icon="i-lucide-info"
                                            color="neutral"
                                            variant="subtle"
                                            size="sm"
                                        />
                                    </span>
                                    <span class="text-xs text-muted">{{ textoFila(servidor, empresa) }}</span>
                                </div>
                                <DirectorioNivel
                                    v-model="valores[clave(servidor.id, empresa.id)]!"
                                    :tope="servidor.nivel_maximo"
                                    :etiqueta="`${servidor.nombre}, ${empresa.nombre}`"
                                    :con-rol="sujeto.tipo === 'usuario'"
                                />
                            </div>
                        </template>
                        <UEmpty
                            v-if="!servidores.length"
                            icon="i-lucide-server"
                            title="Todavía no hay servidores"
                            :description="puede('directorio.conexiones') ? 'Conéctalos en la pestaña Servidores.' : 'Pide a quien administra el directorio que los conecte.'"
                            variant="naked"
                        />
                    </div>
                    <div class="flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted lg:px-5">
                        <UIcon
                            name="i-lucide-info"
                            class="size-3.5 shrink-0"
                        />
                        Para ver un nivel hacen falta dos permisos: el de aquí y el que da cada servidor. Gana el menor.
                    </div>
                </template>
            </div>
        </div>
    </div>
</template>
