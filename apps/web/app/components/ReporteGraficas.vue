<script setup lang="ts">
/**
 * Las tarjetas de gráficas de un reporte (tableros `GraficasCobranza`, `GraficasIngresos` y
 * `GraficasConta`): arriba de la tabla de siempre, una o dos por fila en escritorio y una debajo
 * de otra en el teléfono. Qué se dibuja lo arma `utils/graficasReportes.ts`.
 */
defineProps<{
    graficas: GraficasReporte
}>()
</script>

<template>
    <div
        :class="graficas.rejilla"
        data-prueba="graficas-reporte"
    >
        <GraficaTarjeta
            v-for="tarjeta in graficas.tarjetas"
            :key="tarjeta.id"
            :titulo="tarjeta.titulo"
            :subtitulo="tarjeta.subtitulo"
            :leyenda="tarjeta.leyenda"
            :escala-leyenda="tarjeta.escalaLeyenda"
            :tabla="tarjeta.tabla"
            :data-prueba="`grafica-${tarjeta.id}`"
        >
            <template
                v-if="tarjeta.nota"
                #nota
            >
                {{ tarjeta.nota }}
            </template>

            <GraficaColumnas
                v-if="tarjeta.tipo === 'columnas'"
                :titulo="tarjeta.titulo"
                :categorias="tarjeta.categorias"
                :categorias-largas="tarjeta.categoriasLargas"
                :series="tarjeta.series"
                :apilada="tarjeta.apilada"
                :negativa="tarjeta.negativa"
                :etiquetas="tarjeta.etiquetas"
                :extras="tarjeta.extras"
                :formato="tarjeta.formato"
                :alto="tarjeta.alto"
            />
            <GraficaLineas
                v-else-if="tarjeta.tipo === 'lineas'"
                :titulo="tarjeta.titulo"
                :categorias="tarjeta.categorias"
                :categorias-largas="tarjeta.categoriasLargas"
                :series="tarjeta.series"
                :formato="tarjeta.formato"
                :alto="tarjeta.alto"
                :desde-cero="tarjeta.desdeCero"
                :area="tarjeta.area"
            />
            <div
                v-else-if="tarjeta.tipo === 'barras'"
                class="mt-2 flex flex-col gap-3"
            >
                <GraficaBarras
                    :titulo="tarjeta.titulo"
                    :filas="tarjeta.filas"
                    :formato="tarjeta.formato"
                    :tinte="tarjeta.tinte"
                    :ancho-nombre="tarjeta.anchoNombre"
                />
            </div>
            <div
                v-else-if="tarjeta.tipo === 'partes'"
                class="mt-2.5 flex flex-col gap-3"
            >
                <GraficaPartes
                    :titulo="tarjeta.titulo"
                    :partes="tarjeta.partes"
                    :formato="tarjeta.formato"
                    :alto="26"
                />
                <GraficaDetallePartes
                    v-if="tarjeta.detalle"
                    :filas="tarjeta.detalle"
                />
            </div>
            <ul
                v-else-if="tarjeta.tipo === 'antiguedad'"
                class="mt-1.5 flex flex-col gap-2.5"
                :aria-label="tarjeta.titulo"
            >
                <li
                    v-for="grupo in tarjeta.grupos"
                    :key="grupo.nombre"
                    class="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_6.5rem] items-center gap-2.5 text-[12.5px] max-sm:grid-cols-[minmax(0,6rem)_minmax(0,1fr)_5.5rem]"
                >
                    <span class="truncate font-semibold text-highlighted">{{ grupo.nombre }}</span>
                    <ContaAntiguedad
                        :tramos="grupo.tramos"
                        :etiqueta="grupo.nombre"
                        modo="solo"
                        :escala="grupo.escala"
                        :alto="16"
                    />
                    <span class="text-right font-semibold tabular-nums text-highlighted">{{ formatearQuetzales(grupo.valor) }}</span>
                </li>
            </ul>
            <GraficaDivergente
                v-else-if="tarjeta.tipo === 'divergente'"
                :titulo="tarjeta.titulo"
                :filas="tarjeta.filas"
                class="mt-2"
            />
            <div
                v-else-if="tarjeta.tipo === 'balance'"
                class="mt-2.5 flex flex-col gap-3.5"
            >
                <div
                    v-for="fila in tarjeta.filas"
                    :key="fila.nombre"
                    class="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_7rem] items-center gap-2.5 text-[12.5px] max-sm:grid-cols-[minmax(0,5rem)_minmax(0,1fr)_6.5rem]"
                >
                    <span class="font-semibold text-highlighted">{{ fila.nombre }}</span>
                    <GraficaPartes
                        :titulo="fila.nombre"
                        :partes="fila.partes"
                        :alto="26"
                    />
                    <span class="text-right font-semibold tabular-nums text-highlighted">{{ formatearQuetzales(fila.total) }}</span>
                </div>
            </div>
            <UBadge
                v-if="tarjeta.insignia"
                :label="tarjeta.insignia.texto"
                :icon="tarjeta.insignia.icono"
                :color="tarjeta.insignia.color"
                variant="subtle"
                class="mt-2 self-start"
                data-prueba="insignia-grafica"
            />
        </GraficaTarjeta>
    </div>
</template>
