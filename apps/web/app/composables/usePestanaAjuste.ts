/**
 * Pestañas de un ajuste agrupado (Bancos, Portal del cliente, Respaldos e importación; PM 13 dic
 * 2026). Salen del catálogo (`configuracionSecciones.ts`) con su permiso: una pestaña sin permiso no
 * aparece y, si queda una sola, la pantalla no lleva barra (`conBarra`). La elegida va en
 * `?pestana=<id>` con `push`: «Atrás» vuelve a la anterior y el enlace se puede compartir.
 */
export function usePestanaAjuste(id: string) {
    const route = useRoute()
    const router = useRouter()
    const { pestanasDe } = usePaginasConfiguracion()

    const pestanas = computed(() => pestanasDe(id))
    const conBarra = computed(() => pestanas.value.length > 1)

    const pestana = computed<string>({
        get: () => {
            const pedida = typeof route.query.pestana === 'string' ? route.query.pestana : null
            return pestanas.value.find(p => p.id === pedida)?.id ?? pestanas.value[0]?.id ?? ''
        },
        set: (valor) => {
            if (valor !== pestana.value) {
                void router.push({ query: { ...route.query, pestana: valor } })
            }
        },
    })

    /** La pestaña elegida con su etiqueta (el título de la tarjeta cuando no hay barra). */
    const actual = computed(() => pestanas.value.find(p => p.id === pestana.value) ?? null)

    return { pestanas, conBarra, pestana, actual }
}
