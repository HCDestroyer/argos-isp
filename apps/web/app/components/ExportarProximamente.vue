<script setup lang="ts">
/**
 * Ajustes › Respaldos e importación › Exportar (tablero Respaldos, pestaña Exportar; PM 13 dic
 * 2026): «Exportar todo para llevártelo» dice qué traerá y qué no (§5.2 de
 * `contratos/respaldos-y-migracion.md`) y queda «Próximamente», con el botón apagado y sin ningún dato.
 * ◆ API que falta (A6 + A3): `POST /exportaciones`, su lista y descarga, el permiso `exportar.datos`
 * y el evento `exportacion.generada`. Mientras tanto, remite al respaldo completo.
 */
const { empresa } = useEmpresaActiva()

const TRAERA = [
    'Routers, redes, planes, clientes y servicios',
    'Facturas, saldos y pagos',
    'Un archivo por cosa, con un LEEME que explica cada columna',
    'El mismo formato que «Importar»: se puede volver a importar',
]
const NO_TRAERA = [
    'Contraseñas PPPoE, secretos RADIUS ni credenciales (salen vacías)',
    'El libro contable completo: ese sale en Reportes y libros legales',
    'La bitácora',
]
</script>

<template>
    <div
        class="flex w-full max-w-4xl flex-col gap-4"
        data-prueba="pestana-exportar"
    >
        <div class="flex items-start gap-3.5">
            <span class="pastilla-icono pastilla-tono tono-neutro size-11 shrink-0 rounded-2xl">
                <UIcon
                    name="i-lucide-upload"
                    class="size-5"
                />
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <div class="flex flex-wrap items-center gap-2">
                    <h2 class="text-base font-bold text-highlighted">
                        Exportar todo para llevártelo
                    </h2>
                    <UBadge
                        label="Próximamente"
                        color="neutral"
                        variant="soft"
                        size="sm"
                        class="rounded-full"
                    />
                </div>
                <p class="text-sm text-muted">
                    Tus datos en archivos que se abren en Excel, una empresa a la vez. Sirve para mudarte a otra instalación, entregar los datos a quien los pida o tener una copia legible fuera de Argos.
                </p>
            </div>
        </div>
        <div class="grid gap-4 border-t border-(--ax-borde) pt-3.5 sm:grid-cols-2">
            <div>
                <h3 class="mb-1.5 text-mini font-bold tracking-[0.06em] text-muted uppercase">
                    Qué traerá
                </h3>
                <ul class="list-disc ps-4.5 text-sm/7">
                    <li
                        v-for="linea in TRAERA"
                        :key="linea"
                    >
                        {{ linea }}
                    </li>
                </ul>
            </div>
            <div>
                <h3 class="mb-1.5 text-mini font-bold tracking-[0.06em] text-muted uppercase">
                    Qué no traerá
                </h3>
                <ul class="list-disc ps-4.5 text-sm/7">
                    <li
                        v-for="linea in NO_TRAERA"
                        :key="linea"
                    >
                        {{ linea }}
                    </li>
                </ul>
            </div>
        </div>
        <UAlert
            color="info"
            variant="subtle"
            icon="i-lucide-archive"
        >
            <template #description>
                <strong class="font-semibold">Mientras tanto, el respaldo guarda todo.</strong> Un respaldo completo (pestaña Respaldos) lleva la base entera, pero solo se abre con Argos y con la clave del servidor.
            </template>
        </UAlert>
        <div class="flex flex-wrap items-center gap-2.5">
            <UButton
                :label="`Exportar ${empresa?.nombre_comercial ?? 'la empresa'}`"
                icon="i-lucide-upload"
                disabled
                data-prueba="exportar-deshabilitado"
            />
            <span class="text-xs text-muted">Se habilita cuando esté lista. No se muestra ningún dato hasta entonces.</span>
        </div>
    </div>
</template>
