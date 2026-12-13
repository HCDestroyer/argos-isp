<script setup lang="ts">
/**
 * Ajustes › Clientes y portal › Portal del cliente (tableros `PortalCliente` y `PortalClienteMovil`,
 * aprobados por el PM el 13 dic 2026): «Contraseña del portal» (de cada empresa, `empresa.ver`;
 * antes `/configuracion/portal-contrasena`) y «Nodos del portal» (de todo el sistema,
 * `nodos_portal.administrar`; antes `/configuracion/nodos-portal`). La entrada pide cualquiera de
 * los dos; una pestaña sin permiso no aparece y, si queda una sola, no hay barra: la tarjeta lleva
 * el nombre de esa pestaña. Abajo, «Relacionado»: lo demás del portal se queda donde vive
 * (recomendación del diseño, pregunta 2 al PM).
 */
definePageMeta({ permiso: ['empresa.ver', 'nodos_portal.administrar'] })

const { puede, enlace } = usePermisos()
const { pestanas, conBarra, pestana, actual } = usePestanaAjuste('portal-cliente')

useHead(() => ({ title: `${actual.value?.etiqueta ?? 'Portal del cliente'} · ArgosIsp` }))

const ICONOS_PESTANA: Record<string, string> = { contrasena: 'i-lucide-key-round', nodos: 'i-lucide-server' }
const itemsPestanas = computed(() => pestanas.value.map(p => ({ id: p.id, etiqueta: p.etiqueta, icono: ICONOS_PESTANA[p.id] ?? 'i-lucide-circle' })))

const nodos = useTemplateRef<{ nuevo: () => void }>('nodos')

/** Lo demás del portal, en su lugar (enlaces, no se mueve): solo lo que el usuario puede abrir. */
const relacionados = computed(() => [
    { etiqueta: 'color y logo en Apariencia', ruta: '/configuracion/apariencia' },
    { etiqueta: 'página de corte en Corte, caídas y retiro', ruta: '/configuracion/portal-corte' },
    { etiqueta: 'cómo pagar en Empresas', ruta: '/configuracion/empresa' },
].flatMap((r) => {
    const to = enlace(r.ruta)
    return to ? [{ etiqueta: r.etiqueta, to }] : []
}))
</script>

<template>
    <ConfiguracionMarco id="portal-cliente">
        <template #cabecera>
            <AjustesPestanas
                v-if="conBarra"
                v-model="pestana"
                :items="itemsPestanas"
            />
            <h2
                v-else
                class="text-[0.9375rem] font-semibold text-highlighted"
                data-prueba="titulo-pestana-unica"
            >
                {{ actual?.etiqueta }}
            </h2>
            <UButton
                v-if="pestana === 'nodos'"
                label="Agregar nodo"
                icon="i-lucide-plus"
                class="glow-brand max-lg:hidden"
                aria-label="Nuevo nodo"
                data-prueba="nuevo-nodo"
                @click="nodos?.nuevo()"
            />
        </template>

        <PortalContrasenaDefecto v-if="pestana === 'contrasena' && puede('empresa.ver')" />
        <NodosPortalLista
            v-else-if="pestana === 'nodos' && puede('nodos_portal.administrar')"
            ref="nodos"
        />

        <template
            v-if="relacionados.length"
            #nota
        >
            <UIcon
                name="i-lucide-link"
                class="size-3.5"
            />
            Relacionado:
            <template
                v-for="(relacionado, indice) in relacionados"
                :key="relacionado.to"
            >
                <span
                    v-if="indice > 0"
                    aria-hidden="true"
                >·</span>
                <ULink
                    :to="relacionado.to"
                    class="font-semibold text-primary hover:underline"
                >
                    {{ relacionado.etiqueta }}
                </ULink>
            </template>
        </template>

        <!-- Teléfono: «Agregar nodo» fijo abajo (tablero PortalClienteMovil). -->
        <PanelBarraAccion
            v-if="pestana === 'nodos'"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Agregar nodo"
                icon="i-lucide-plus"
                data-prueba="nuevo-nodo-movil"
                @click="nodos?.nuevo()"
            />
        </PanelBarraAccion>
    </ConfiguracionMarco>
</template>
