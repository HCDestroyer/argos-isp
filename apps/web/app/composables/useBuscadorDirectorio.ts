/**
 * Estado del buscador del directorio (tablero `DirBuscador`): busca **solo al pulsar** «Buscar» o
 * Enter, con un solo «Buscando…» para toda la búsqueda (decisión del PM, 26 dic: sin goteo). Mientras
 * busca no se puede lanzar otra; «Reintentar los que faltan» pregunta solo a esos servidores y junta
 * lo que llega con lo que ya estaba.
 *
 * Optimización (pedido del PM): ninguna búsqueda por tecla, ninguna repetida en vuelo, y la ficha de
 * cada resultado se guarda por nivel para no volver a gastar una lectura al cambiar de pestaña.
 */
import type { Problem } from '@argosisp/contracts'

/** Término que deja Ctrl K para la siguiente visita a `/directorio` (nunca va en la URL, §16.4). */
export function useTerminoDirectorioPendiente() {
    return useState<string | null>('directorio:termino-pendiente', () => null)
}

export function useBuscadorDirectorio() {
    const directorio = useDirectorio()

    const texto = ref('')
    const buscando = ref(false)
    const busqueda = shallowRef<BusquedaDirectorio | null>(null)
    const problema = ref<Problem | null>(null)
    /** El texto de la última búsqueda (el de los resultados en pantalla). */
    const buscado = ref('')
    /** Servidores elegidos (vacío: todos los del alcance). */
    const elegidos = ref<number[]>([])

    const puedeBuscar = computed(() => !buscando.value && textoBuscable(texto.value))

    async function buscar(): Promise<void> {
        if (!puedeBuscar.value) {
            return
        }
        buscando.value = true
        problema.value = null
        busqueda.value = null
        const q = texto.value.trim()
        const r = await directorio.buscar({ q, servidores: elegidos.value })
        buscando.value = false
        if (!r.ok) {
            problema.value = r.problema
            busqueda.value = null
            return
        }
        buscado.value = q
        busqueda.value = r.data
    }

    /** Pregunta de nuevo solo a `ids` con el texto de la búsqueda en pantalla y junta los resultados. */
    async function reintentar(ids: number[]): Promise<void> {
        const actual = busqueda.value
        if (buscando.value || !actual || !ids.length) {
            return
        }
        buscando.value = true
        const r = await directorio.buscar({ q: buscado.value, servidores: ids })
        buscando.value = false
        if (!r.ok) {
            problema.value = r.problema
            return
        }
        busqueda.value = juntarBusquedas(actual, r.data)
    }

    return { texto, buscando, busqueda, problema, buscado, elegidos, puedeBuscar, buscar, reintentar }
}

/** Reemplaza en `base` los servidores que vienen en `nueva` (su estado y sus filas). */
export function juntarBusquedas(base: BusquedaDirectorio, nueva: BusquedaDirectorio): BusquedaDirectorio {
    const ids = new Set(nueva.servidores.map(s => s.id))
    const servidores = base.servidores.map(s => nueva.servidores.find(n => n.id === s.id) ?? s)
    const data = [...base.data.filter(f => !ids.has(f.servidor_id)), ...nueva.data]
    const orden = new Map(servidores.map((s, i) => [s.id, i]))
    data.sort((a, b) => (orden.get(a.servidor_id) ?? 0) - (orden.get(b.servidor_id) ?? 0))
    return { data, servidores, completa: servidores.every(s => s.estado === 'ok') }
}

/** Fichas leídas por resultado y nivel: cambiar de pestaña o volver a abrir no gasta otra lectura. */
export function useFichasDirectorio() {
    const directorio = useDirectorio()
    const fichas = new Map<string, FichaDirectorio>()

    function clave(fila: Pick<FilaDirectorio, 'servidor_id' | 'empresa' | 'cliente_id'>, nivel: 'basica' | 'servicios'): string {
        return `${fila.servidor_id}:${fila.empresa.id}:${fila.cliente_id}:${nivel}`
    }

    async function leer(fila: FilaDirectorio, nivel: 'basica' | 'servicios'): Promise<Resultado<FichaDirectorio>> {
        const guardada = fichas.get(clave(fila, nivel)) ?? (nivel === 'basica' ? fichas.get(clave(fila, 'servicios')) : undefined)
        if (guardada) {
            return { ok: true, data: guardada }
        }
        const r = await directorio.leer({ servidorId: fila.servidor_id, empresaId: fila.empresa.id, clienteId: fila.cliente_id, nivel })
        if (r.ok) {
            fichas.set(clave(fila, nivel), r.data)
        }
        return r
    }

    function olvidar() {
        fichas.clear()
    }

    return { leer, olvidar }
}
