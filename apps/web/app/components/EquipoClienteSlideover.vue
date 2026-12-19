<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Agregar o editar un equipo en casa del cliente en panel lateral (tablero `Pend1203EquiposCliente`,
 * pendiente de aprobación): marca, modelo, serie, MAC, IP de gestión, puerto, usuario y la unidad en
 * comodato. Sin la clave (va con «Cambiar clave»). `POST …/equipos-cliente`
 * (`equipos_cliente.agregar`; 409 `equipo_cliente_repetido`) y `PUT …/:equipo_id`
 * (`equipos_cliente.editar`, con versión: 409).
 */
const props = defineProps<{
    servicioId: number
    codigo: string
    tecnologia: 'inalambrico' | 'fibra'
    /** null = agregar. */
    equipo: EquipoCliente | null
    /** Roles que aún no tiene el servicio (al agregar); el decodificador lo reporta Nodo, no se agrega a mano. */
    roles: Exclude<RolEquipoCliente, 'decodificador'>[]
    /** El comodato del servicio, para ligar la unidad. */
    comodatos: EquipoServicio[] | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ guardado: [equipo: EquipoCliente] }>()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaEquipoCliente>(estadoEquipoCliente(null, 'router_cliente'))
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(estado, estadoEquipoCliente(props.equipo, props.roles[0] ?? 'router_cliente'))
        problema.value = null
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
    }
})

const itemsRol = computed(() => (props.equipo ? [props.equipo.rol] : props.roles).map(r => ({ label: nombreRolEquipo(r, props.tecnologia), value: r })))
const itemsUnidad = computed(() => [
    { label: 'Sin comodato (es del cliente)', value: 0 },
    ...(props.comodatos ?? []).filter(c => c.estado === 'en_comodato' || c.estado === 'por_recuperar').map(c => ({ label: [c.producto_nombre, c.serie ? `serie ${c.serie}` : c.mac].filter(Boolean).join(' · '), value: c.id })),
])
const unidad = computed<number>({
    get: () => estado.unidad_id ?? 0,
    set: (v) => {
        estado.unidad_id = v === 0 ? null : v
    },
})

async function enviar(evento: FormSubmitEvent<SalidaEquipoCliente>) {
    enviando.value = true
    problema.value = null
    const cuerpo = cuerpoEquipoCliente(evento.data)
    const r = props.equipo
        ? await useEquiposCliente().editar(props.servicioId, props.equipo.id, { version: props.equipo.version, ...cuerpo }, clave)
        : await useEquiposCliente().agregar(props.servicioId, { rol: evento.data.rol, ...cuerpo }, clave)
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('guardado', r.data)
        return
    }
    problema.value = r.problema
    clave = nuevaClaveIdempotencia()
    if (r.problema.status === 422) {
        formulario.value?.setErrors(erroresDeFormulario(r.problema))
    }
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[33rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="equipo ? `Editar ${nombreRolEquipo(equipo.rol, tecnologia).toLocaleLowerCase('es-GT')}` : 'Agregar un equipo del cliente'"
                :icono="equipo ? iconoRolEquipo(equipo.rol) : 'i-lucide-plus'"
            />
        </template>
        <template #description>
            <span class="ps-13">{{ codigo }}{{ equipo ? ` · versión ${equipo.version}` : '' }}</span>
        </template>
        <template #body>
            <UForm
                id="form-equipo-cliente"
                ref="formulario"
                :schema="esquemaEquipoCliente"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-4"
                data-prueba="form-equipo-cliente"
                @submit="enviar"
            >
                <UFormField
                    label="Equipo"
                    name="rol"
                    required
                >
                    <URadioGroup
                        v-model="estado.rol"
                        :items="itemsRol"
                        orientation="horizontal"
                        variant="table"
                        :disabled="Boolean(equipo)"
                        data-prueba="equipo-cliente-rol"
                    />
                </UFormField>
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Marca"
                        name="marca"
                    >
                        <UInput
                            v-model="estado.marca"
                            class="w-full"
                            data-prueba="equipo-cliente-marca"
                        />
                    </UFormField>
                    <UFormField
                        label="Modelo"
                        name="modelo"
                    >
                        <UInput
                            v-model="estado.modelo"
                            class="w-full"
                            data-prueba="equipo-cliente-modelo"
                        />
                    </UFormField>
                    <UFormField
                        label="Serie"
                        name="serie"
                    >
                        <UInput
                            v-model="estado.serie"
                            class="w-full font-mono"
                        />
                    </UFormField>
                    <UFormField
                        label="MAC"
                        name="mac"
                    >
                        <UInput
                            v-model="estado.mac"
                            placeholder="AA:BB:CC:DD:EE:FF"
                            class="w-full font-mono"
                        />
                    </UFormField>
                    <UFormField
                        label="IP de gestión"
                        name="ip_gestion"
                        help="IP o nombre con que se entra."
                    >
                        <UInput
                            v-model="estado.ip_gestion"
                            class="w-full font-mono"
                            data-prueba="equipo-cliente-ip"
                        />
                    </UFormField>
                    <UFormField
                        label="Puerto"
                        name="puerto"
                    >
                        <UInput
                            v-model="estado.puerto"
                            inputmode="numeric"
                            class="w-full"
                        />
                    </UFormField>
                    <UFormField
                        label="Usuario"
                        name="usuario"
                    >
                        <UInput
                            v-model="estado.usuario"
                            autocomplete="off"
                            class="w-full"
                            data-prueba="equipo-cliente-usuario"
                        />
                    </UFormField>
                    <UFormField
                        label="Equipo en comodato"
                        name="unidad_id"
                        help="Del inventario del servicio."
                    >
                        <USelect
                            v-model="unidad"
                            :items="itemsUnidad"
                            class="w-full"
                        />
                    </UFormField>
                </div>
                <p class="flex gap-1.5 text-sm text-muted">
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-4 shrink-0"
                    />
                    La clave se anota aparte, con «Cambiar clave». El técnico también las anota desde Iris al cerrar la instalación.
                </p>
                <ProblemaAlerta
                    v-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />
            </UForm>
        </template>
        <template #footer>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                type="submit"
                form="form-equipo-cliente"
                :label="equipo ? 'Guardar' : 'Agregar'"
                icon="i-lucide-check"
                :loading="enviando"
                class="glow-brand"
                data-prueba="equipo-cliente-guardar"
            />
        </template>
    </USlideover>
</template>
