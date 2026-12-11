<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Gráficas del estado de resultados y del balance (tablero `GraficasConta`), arriba de las tablas
 * de cuentas, que no cambian. El estado de resultados lleva además ingresos y gastos de los últimos
 * 12 meses (`agrupar=mes`, A3 #413), con su propia lectura: si falla, esa tarjeta dice el error y
 * ofrece «Reintentar» sin tocar lo demás.
 */
const props = defineProps<{
    tipo: 'balance' | 'resultados'
    datos: BalanceSaldos | EstadoResultados
}>()

function esResultados(datos: BalanceSaldos | EstadoResultados): datos is EstadoResultados {
    return 'desde' in datos
}

const principal = computed(() => {
    const datos = props.datos
    const tarjeta = esResultados(datos) ? graficaResultados(datos) : graficaBalance(datos)
    return tarjeta
        ? { rejilla: 'grid gap-2.5', tarjetas: [tarjeta] }
        : null
})

const porMes = shallowRef<EstadoResultados | null>(null)
const problemaMes = ref<Problem | null>(null)
const cargandoMes = ref(false)

async function cargarMeses() {
    if (props.tipo !== 'resultados') {
        return
    }
    cargandoMes.value = true
    problemaMes.value = null
    const resultado = await useLibro().estadoResultados(undefined, props.datos.hasta, 'mes')
    cargandoMes.value = false
    porMes.value = resultado.ok ? resultado.data : null
    problemaMes.value = resultado.ok ? null : resultado.problema
}

watch(() => props.datos.hasta, cargarMeses)
onMounted(cargarMeses)

const tarjetaMes = computed(() => (porMes.value ? graficaResultadosPorMes(porMes.value) : null))
</script>

<template>
    <div
        class="grid gap-2.5"
        :class="tipo === 'resultados' ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]' : ''"
        data-prueba="libro-graficas"
    >
        <ReporteGraficas
            v-if="principal"
            :graficas="principal"
        />
        <template v-if="tipo === 'resultados'">
            <ReporteGraficas
                v-if="tarjetaMes"
                :graficas="{ rejilla: 'grid gap-2.5', tarjetas: [tarjetaMes] }"
            />
            <GraficaTarjeta
                v-else
                titulo="Ingresos y gastos por mes"
                subtitulo="Últimos 12 meses"
                :problema="problemaMes"
                :reintentar="cargarMeses"
                :reintentando="cargandoMes"
                :cargando="cargandoMes || (!problemaMes && !porMes)"
                vacio="Sin meses que mostrar"
                :alto="180"
                data-prueba="grafica-res-mes"
            />
        </template>
    </div>
</template>
