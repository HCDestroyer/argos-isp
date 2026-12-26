<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * Avisos de la barra superior: los comprobantes de pago pendientes de verificar (el mismo contador
 * del menú) y, para quien tiene `directorio.conexiones`, los servidores del directorio de clientes
 * que quedaron sin acceso, con otro identificador o con versión incompatible (decisión del PM, 26 dic
 * 2026; `GET /directorio/avisos` de A1). Con pendientes, punto en la campana; sin permiso, nada.
 *
 * Sin avisos del directorio la campana sigue siendo el enlace a Comprobantes; con alguno abre un menú
 * con cada aviso y su enlace. Los avisos del directorio se leen una vez por minuto como mucho (la
 * campana se monta en cada pantalla), nunca por tecla.
 */
const { puede } = usePermisos()
const comprobantes = useComprobantes()
const avisosDirectorio = useState<AvisoDirectorio[]>('directorio:avisos', () => [])
const leidoEn = useState<number>('directorio:avisos-leido', () => 0)

const conComprobantes = computed(() => puede('comprobantes.ver'))
const conDirectorio = computed(() => puede('directorio.conexiones'))
const visible = computed(() => conComprobantes.value || conDirectorio.value)

onMounted(async () => {
    if (!conDirectorio.value || Date.now() - leidoEn.value < 60_000) {
        return
    }
    leidoEn.value = Date.now()
    const r = await useDirectorioAvisos().listar()
    // Con error no se inventa nada: la campana queda como estaba.
    if (r.ok) {
        avisosDirectorio.value = r.data
    }
})

const texto = computed(() => (conComprobantes.value ? textoContador(comprobantes.contador.value) : ''))
const cuantosDirectorio = computed(() => avisosDirectorio.value.length)
const hayAlgo = computed(() => Boolean(texto.value) || cuantosDirectorio.value > 0)

const resumen = computed(() => [
    texto.value ? `${texto.value} comprobantes por verificar` : null,
    cuantosDirectorio.value ? `${cuantosDirectorio.value} ${cuantosDirectorio.value === 1 ? 'servidor del directorio' : 'servidores del directorio'} con problema` : null,
].filter(Boolean).join(' · '))
const etiqueta = computed(() => (resumen.value ? `Avisos: ${resumen.value}` : 'Avisos: nada pendiente'))

const items = computed<DropdownMenuItem[][]>(() => [
    ...(conComprobantes.value
        ? [[{ label: texto.value ? `${texto.value} comprobantes por verificar` : 'Comprobantes: nada pendiente', icon: 'i-lucide-file-check-2', to: '/comprobantes' }]]
        : []),
    avisosDirectorio.value.map(aviso => ({
        label: textoAvisoDirectorio(aviso).titulo,
        description: textoAvisoDirectorio(aviso).detalle,
        icon: aviso.estado === 'incompatible' ? 'i-lucide-triangle-alert' : aviso.motivo === 'uid_cambiado' ? 'i-lucide-fingerprint' : 'i-lucide-lock',
        color: aviso.estado === 'incompatible' ? 'warning' as const : 'error' as const,
        to: '/configuracion/directorio/servidores',
    })),
])
</script>

<template>
    <!-- IslasA5: punto cian (sin número) cuando hay pendientes; el número va en el nombre accesible y en el título. -->
    <UChip
        v-if="visible"
        :show="hayAlgo"
        size="md"
        :color="cuantosDirectorio ? 'error' : 'secondary'"
        inset
        :ui="{ base: PUNTO_FLOTANTE }"
    >
        <UDropdownMenu
            v-if="cuantosDirectorio"
            :items="items"
            :content="{ align: 'end' }"
            :ui="{ content: 'w-80' }"
        >
            <UButton
                icon="i-lucide-bell"
                color="neutral"
                variant="ghost"
                class="boton-flotante boton-circulo"
                :title="resumen"
                :aria-label="etiqueta"
                data-prueba="avisos"
            />
        </UDropdownMenu>
        <!-- Sin UTooltip: va en la barra de todas las pantallas y las pruebas las montan sin UApp. -->
        <UButton
            v-else-if="conComprobantes"
            to="/comprobantes"
            icon="i-lucide-bell"
            color="neutral"
            variant="ghost"
            class="boton-flotante boton-circulo"
            :title="texto ? `${texto} comprobantes por verificar` : 'Nada pendiente de verificar'"
            :aria-label="etiqueta"
            data-prueba="avisos"
        />
        <UButton
            v-else
            icon="i-lucide-bell"
            color="neutral"
            variant="ghost"
            class="boton-flotante boton-circulo"
            title="Nada pendiente"
            :aria-label="etiqueta"
            data-prueba="avisos"
        />
    </UChip>
</template>
