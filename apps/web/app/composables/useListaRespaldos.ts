import type { Problem } from '@argosisp/contracts'

export type FiltroRespaldos = 'vigentes' | 'borrado' | 'expirado'

/**
 * Estado de la pestaña Respaldos (tablero Respaldos, PM 13 dic 2026): la lista paginada por cursor
 * con su filtro, el servicio de respaldos, «Hacer respaldo ahora» y la relectura sola mientras un
 * respaldo avanza. Lo crea la página (el botón vive en la cabecera de la tarjeta) y lo recibe
 * `RespaldosLista`. Un error al leer deja `problema` y ni lista ni servicio: nunca datos inventados.
 */
export function useListaRespaldos() {
    const toast = useToast()

    const filtro = ref<FiltroRespaldos>('vigentes')
    const filas = shallowRef<Respaldo[]>([])
    const servicio = shallowRef<ServicioRespaldos | null>(null)
    const siguiente = ref<string | null>(null)
    const cargando = ref(false)
    const cargandoMas = ref(false)
    const problema = ref<Problem | null>(null)
    /** Cuándo se leyó la lista (para «la lista es la última conocida, leída hoy 10:31»). */
    const leidaEn = ref<string | null>(null)
    const pidiendo = ref(false)
    let temporizador: ReturnType<typeof setTimeout> | null = null

    const estadoApi = computed(() => (filtro.value === 'vigentes' ? undefined : filtro.value))
    const motivoSinRespaldar = computed(() => (problema.value ? 'No se pudo leer la lista' : motivoSinRespaldarDe(servicio.value, filas.value)))
    const puedeRespaldar = computed(() => !cargando.value && servicio.value !== null && motivoSinRespaldar.value === null)

    function detenerSeguimiento() {
        if (temporizador) {
            clearTimeout(temporizador)
            temporizador = null
        }
    }

    /** Mientras haya uno pedido o en curso, la lista se relee sola cada 5 s. */
    function seguirSiAvanza() {
        detenerSeguimiento()
        if (import.meta.client && filas.value.some(respaldoAvanza)) {
            temporizador = setTimeout(() => void cargar(true), 5000)
        }
    }

    async function cargar(silencioso = false) {
        if (!silencioso) {
            cargando.value = true
        }
        const r = await useRespaldos().listar({ estado: estadoApi.value })
        cargando.value = false
        if (!r.ok) {
            problema.value = r.problema
            filas.value = []
            servicio.value = null
            siguiente.value = null
            detenerSeguimiento()
            return
        }
        problema.value = null
        filas.value = r.data.data
        servicio.value = r.data.servicio
        siguiente.value = r.data.nextCursor
        leidaEn.value = new Date().toISOString()
        seguirSiAvanza()
    }

    async function cargarMas() {
        if (!siguiente.value) {
            return
        }
        cargandoMas.value = true
        const r = await useRespaldos().listar({ estado: estadoApi.value, cursor: siguiente.value })
        cargandoMas.value = false
        if (!r.ok) {
            toast.add({ title: 'No se pudieron leer más respaldos', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-alert' })
            return
        }
        filas.value = [...filas.value, ...r.data.data]
        siguiente.value = r.data.nextCursor
        servicio.value = r.data.servicio
    }

    /** «Hacer respaldo ahora» (nivel 0, sin confirmar: no borra ni cambia nada). */
    async function respaldarAhora() {
        if (pidiendo.value) {
            return
        }
        pidiendo.value = true
        const r = await useRespaldos().crear(nuevaClaveIdempotencia())
        pidiendo.value = false
        if (!r.ok) {
            toast.add({ title: r.problema.status === 409 ? 'Ya hay un respaldo manual en curso' : 'No se pudo pedir el respaldo', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-alert' })
            await cargar(true)
            return
        }
        toast.add({
            title: 'Respaldo pedido',
            description: r.data.aviso ?? 'Aparece listo en la lista al terminar. Puedes seguir trabajando.',
            color: 'success',
            icon: 'i-lucide-check',
        })
        if (filtro.value !== 'vigentes') {
            filtro.value = 'vigentes'
            return
        }
        await cargar(true)
    }

    function cambiarFiltro(valor: FiltroRespaldos) {
        filtro.value = valor
    }

    /** Cambia una fila por la respuesta de la API (después de borrar). */
    function reemplazar(respaldo: Respaldo) {
        filas.value = filtro.value === 'vigentes' && !['solicitado', 'en_curso', 'listo', 'fallido'].includes(respaldo.estado)
            ? filas.value.filter(f => f.id !== respaldo.id)
            : filas.value.map(f => (f.id === respaldo.id ? respaldo : f))
    }

    watch(filtro, () => void cargar())
    onBeforeUnmount(detenerSeguimiento)

    return { filtro, filas, servicio, siguiente, cargando, cargandoMas, problema, leidaEn, pidiendo, motivoSinRespaldar, puedeRespaldar, cargar, cargarMas, respaldarAhora, reemplazar, cambiarFiltro }
}

export type ListaRespaldos = ReturnType<typeof useListaRespaldos>
