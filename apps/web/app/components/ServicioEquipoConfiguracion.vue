<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Pestaña «Configuración» de la tarjeta Equipo (tablero `Pend1203EquipoGestion`): lo que antes era la
 * gestión suelta bajo la tarjeta, en dos columnas sin cajas internas. SmartOLT (cuenta, OLT en Argos y
 * en SmartOLT, puerto, identificador de la ONU, perfil y por qué se eligió esa cuenta; sin cuenta o con
 * la OLT sin ligar, su alerta con su acción), ACS en uso (PPPoE por el ACS, firmware y último contacto;
 * sin ACS, su alerta) y lo que usaría un aprovisionamiento. Solo lee Argos (`GET …/equipo/gestion`).
 */
const props = defineProps<{
    gestion: GestionEquipo | null
    problemaGestion: Problem | null
    estadoVivo: EstadoEquipoVivo | null
    cargando: boolean
}>()

const emit = defineEmits<{ reintentar: [] }>()

const { puede } = usePermisos()

const so = computed(() => props.gestion?.smartolt ?? null)
const acs = computed(() => props.gestion?.acs ?? null)
const sinOlt = computed(() => so.value?.origen === 'sin_buscar')
const ninguna = computed(() => so.value?.origen === 'ninguna')
const oltTexto = computed(() => so.value?.olt_argos?.nombre ?? so.value?.olt_smartolt?.nombre ?? null)
const perfil = computed(() => (so.value?.perfil ? `Preset ${so.value.perfil.authorization_preset_id} · ${so.value.perfil.pon_type.toUpperCase()}` : null))
const notaOrigen = computed(() => ({
    olt: 'Se eligió por la OLT del servicio. Si cambias de OLT, la cuenta se escoge sola.',
    unica: 'Es la única cuenta de SmartOLT operativa de la empresa.',
    guardada: 'La ONU ya está registrada en esta cuenta.',
    sin_buscar: '',
    ninguna: '',
} as const)[so.value?.origen ?? 'ninguna'])
</script>

<template>
    <div
        class="flex min-w-0 flex-col"
        data-prueba="equipo-configuracion"
    >
        <ProblemaAlerta
            v-if="problemaGestion"
            :problema="problemaGestion"
            :reintentar="() => emit('reintentar')"
            :reintentando="cargando"
            class="m-4"
        />
        <USkeleton
            v-else-if="!gestion || !so || !acs"
            class="m-4 h-48"
        />
        <div
            v-else
            class="grid min-w-0 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]"
        >
            <!-- SmartOLT. -->
            <section
                class="flex flex-col gap-1 border-b border-(--ax-borde) p-4 lg:border-b-0"
                data-prueba="equipo-smartolt"
            >
                <h3 class="mb-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    SmartOLT
                </h3>
                <template v-if="ninguna">
                    <UAlert
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-triangle-alert"
                        title="La empresa no tiene una cuenta de SmartOLT encendida y probada."
                        description="Sin ella, Argos no autoriza la ONU ni lee su estado."
                        data-prueba="equipo-sin-smartolt"
                    />
                    <UButton
                        v-if="puede('smartolt.ver')"
                        label="Ver las cuentas"
                        to="/configuracion/integraciones?ver=smartolt"
                        variant="link"
                        class="mt-1 self-start p-0"
                    />
                </template>
                <template v-else-if="sinOlt">
                    <UAlert
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-triangle-alert"
                        data-prueba="equipo-olt-sin-ligar"
                    >
                        <template #description>
                            <b>Este servicio no tiene una OLT ligada a SmartOLT.</b> Al aprovisionar, Argos buscará la serie de la ONU en las <b>{{ so.cuentas.length }} cuentas</b> de la empresa ({{ so.cuentas.map(c => c.nombre).join(' y ') }}). Si aparece en las dos, se detiene y te pregunta.
                        </template>
                    </UAlert>
                    <div class="mt-1 flex flex-wrap gap-2">
                        <UButton
                            v-if="puede('smartolt.vincular_olt')"
                            label="Ligar la OLT en SmartOLT"
                            icon="i-lucide-link"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            to="/configuracion/integraciones?ver=smartolt"
                        />
                        <UButton
                            v-if="puede('smartolt.ver')"
                            label="Ver las cuentas"
                            to="/configuracion/integraciones?ver=smartolt"
                            variant="link"
                            size="sm"
                        />
                    </div>
                </template>
                <template v-else>
                    <DatoPar etiqueta="Cuenta">
                        <b>{{ so.instancia?.nombre ?? '—' }}</b>
                        <UButton
                            v-if="so.instancia && puede('smartolt.ver')"
                            label="Abrir"
                            variant="link"
                            size="sm"
                            class="ms-1.5 p-0"
                            :to="`/configuracion/integraciones/smartolt/${so.instancia.id}`"
                        />
                    </DatoPar>
                    <DatoPar etiqueta="OLT">
                        <template v-if="oltTexto">
                            <b>{{ oltTexto }}</b>
                            <span
                                v-if="so.olt_smartolt"
                                class="text-xs text-muted"
                            > · en SmartOLT: {{ so.olt_smartolt.nombre ?? so.olt_smartolt.smartolt_olt_id }}</span>
                        </template>
                        <span
                            v-else
                            class="text-muted"
                        >La que diga SmartOLT para la ONU</span>
                    </DatoPar>
                    <DatoPar
                        etiqueta="Puerto"
                        :valor="so.puerto_pon ? `PON ${so.puerto_pon}` : null"
                    />
                    <DatoPar
                        etiqueta="Identificador de la ONU"
                        :valor="gestion.equipo?.onu_external_id ?? null"
                        mono
                    />
                    <DatoPar
                        etiqueta="Perfil de autorización"
                        :valor="perfil ?? 'El de esa OLT para el plan'"
                    />
                    <p
                        v-if="notaOrigen"
                        class="flex items-center gap-1.5 pt-1 text-xs text-muted"
                    >
                        <UIcon
                            name="i-lucide-info"
                            class="size-3.5 shrink-0"
                        />{{ notaOrigen }}
                    </p>
                </template>
            </section>

            <div class="flex min-w-0 flex-col border-(--ax-borde) lg:border-s">
                <!-- ACS (TR-069). -->
                <section
                    class="flex flex-col gap-1 border-b border-(--ax-borde) p-4"
                    data-prueba="equipo-acs"
                >
                    <h3 class="mb-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        ACS (TR-069)
                    </h3>
                    <template v-if="acs.operativo">
                        <DatoPar etiqueta="ACS en uso">
                            <UBadge
                                label="Operativo"
                                icon="i-lucide-check"
                                color="success"
                                variant="soft"
                            />
                        </DatoPar>
                        <DatoPar etiqueta="PPPoE por el ACS">
                            <UBadge
                                :label="acs.pppoe_por_acs ? 'Encendido' : 'Apagado'"
                                :icon="acs.pppoe_por_acs ? 'i-lucide-check' : 'i-lucide-power'"
                                :color="acs.pppoe_por_acs ? 'success' : 'neutral'"
                                variant="soft"
                            />
                        </DatoPar>
                        <DatoPar
                            etiqueta="Firmware"
                            :valor="estadoVivo?.firmware ?? null"
                        />
                        <DatoPar
                            etiqueta="Último contacto"
                            :valor="estadoVivo?.ultimo_contacto ? formatearFechaHora(estadoVivo.ultimo_contacto) : null"
                        />
                    </template>
                    <template v-else>
                        <UAlert
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-triangle-alert"
                            data-prueba="equipo-sin-acs"
                        >
                            <template #description>
                                <b>{{ acs.configurado ? 'El ACS de la empresa está apagado o sin probar.' : 'Esta empresa no tiene ACS.' }}</b> Sin ACS no se configuran Wi-Fi ni PPPoE de la ONU desde Argos. La ONU sigue funcionando y SmartOLT la sigue autorizando y mostrando.
                            </template>
                        </UAlert>
                        <UButton
                            v-if="puede('acs.ver')"
                            label="Configurar el ACS"
                            to="/configuracion/integraciones?ver=acs"
                            variant="link"
                            class="mt-1 self-start p-0"
                        />
                    </template>
                </section>

                <!-- Lo que usaría un aprovisionamiento. -->
                <section
                    class="flex flex-col gap-1 p-4"
                    data-prueba="equipo-aprovisionar"
                >
                    <h3 class="mb-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Al aprovisionar una ONU nueva
                    </h3>
                    <DatoPar etiqueta="Cuenta">
                        <UBadge
                            v-if="sinOlt"
                            :label="`Se busca en ${so.cuentas.length} cuentas`"
                            icon="i-lucide-triangle-alert"
                            color="warning"
                            variant="soft"
                        />
                        <b v-else>{{ so.instancia?.nombre ?? 'Ninguna' }}</b>
                    </DatoPar>
                    <DatoPar
                        etiqueta="OLT"
                        :valor="oltTexto ? `${oltTexto}${so.puerto_pon ? ` · PON ${so.puerto_pon}` : ''}` : 'La que tenga la serie de la ONU'"
                    />
                    <DatoPar
                        etiqueta="Perfil de autorización"
                        :valor="perfil ?? 'El de esa OLT para el plan'"
                    />
                    <DatoPar etiqueta="Wi-Fi inicial">
                        <UBadge
                            :label="acs.operativo ? 'Por el ACS' : 'No disponible sin ACS'"
                            :icon="acs.operativo ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                            :color="acs.operativo ? 'success' : 'warning'"
                            variant="soft"
                        />
                    </DatoPar>
                    <p class="flex items-center gap-1.5 pt-1 text-xs text-muted">
                        <UIcon
                            name="i-lucide-info"
                            class="size-3.5 shrink-0"
                        />Lo usa «Aprovisionar la ONU…» en Más acciones (también desde la orden de Iris).
                    </p>
                </section>
            </div>
        </div>
    </div>
</template>
