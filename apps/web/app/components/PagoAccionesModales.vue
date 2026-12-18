<script setup lang="ts">
/**
 * Acciones cortas de un pago en ventanas (tablero `Pagos1216Acciones`, aprobado por el PM el 16 dic
 * 2026), compartidas por la lista, la vista rápida y la ficha:
 * - Anular pago (nivel 2: resumen, consecuencia, motivo y el botón rojo con el monto). Lleva la
 *   `version` leída: si otra persona movió el pago, 409 `pago_cambiado` se muestra aquí.
 * - Cerrar diferencia (nivel 1, con motivo opcional de la API; sin rojo: no destruye nada).
 * - Certificar ahora (nivel 1): pide la certificación de las facturas del pago sin certificar.
 * - Agregar y reemplazar comprobante (`PagoComprobanteModal`).
 * «Mover» va en su propia pantalla (`/pagos/:id/mover`).
 *
 * Cada ventana se monta solo con el permiso de su acción (`pagos.anular`, `pagos.cerrar_diferencia`;
 * «Certificar ahora» con `fel.certificar` o `pagos.elegir_certificacion`, que la API acepta para las
 * facturas que su cobro dejó sin certificar). Leer el pago usa el `pagos.ver` de las páginas de pagos.
 */
const props = defineProps<{
    pago: Pago
}>()

const accion = defineModel<AccionModalPago | null>('accion', { default: null })
const emit = defineEmits<{ hecho: [accion: AccionModalPago, pago: Pago | null] }>()
const toast = useToast()
const { puede } = usePermisos()
const puedeCertificar = computed(() => puede('fel.certificar') || puede('pagos.elegir_certificacion'))

function abiertoDe(nombre: AccionModalPago) {
    return computed({
        get: () => accion.value === nombre,
        set: (valor: boolean) => {
            if (!valor && accion.value === nombre) {
                accion.value = null
            }
        },
    })
}
const anularAbierto = abiertoDe('anular')
const diferenciaAbierta = abiertoDe('diferencia')
const certificarAbierto = abiertoDe('certificar')
const comprobanteAbierto = computed({
    get: () => accion.value === 'adjuntar' || accion.value === 'reemplazar',
    set: (valor: boolean) => {
        if (!valor) {
            accion.value = null
        }
    },
})

const facturasTexto = computed(() => {
    const ids = [...new Set(props.pago.aplicaciones.map(a => a.factura_id))]
    if (!ids.length) {
        return 'ninguna (todo a saldo a favor)'
    }
    return ids.map(id => `#${id}`).join(', ')
})

const resumenAnular = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Pago', valor: `${identidadPago(props.pago)} · ${props.pago.cliente_nombre ?? `Cliente #${props.pago.cliente_id}`}` },
    { etiqueta: 'Monto', valor: [formatearQuetzales(props.pago.monto), referenciaPago(props.pago)].filter(Boolean).join(' · ') },
    { etiqueta: 'Facturas', valor: facturasTexto.value },
    { etiqueta: 'Caja', valor: [cajaOCajero(props.pago).linea, props.pago.turno_id ? `turno #${props.pago.turno_id}` : null, props.pago.cajero_nombre].filter(Boolean).join(' · ') },
])

const efectoAnular = computed(() => {
    const cuantas = new Set(props.pago.aplicaciones.map(a => a.factura_id)).size
    const facturas = cuantas ? `${cuantas === 1 ? 'La factura vuelve' : `Las ${cuantas} facturas vuelven`} a deber ${formatearQuetzales(props.pago.monto)}. Si ya vencieron, el servicio puede volver a suspenderse. ` : ''
    return `${facturas}El asiento se revierte y el comprobante se conserva: nada se borra. Las facturas certificadas siguen certificadas.`
})

function anular(motivo: string, clave: string) {
    return usePagos().anular(props.pago.id, motivo, clave, props.pago.version)
}

function cerrarDiferencia(motivo: string, clave: string) {
    return usePagos().cerrarDiferencia(props.pago.id, motivo, clave)
}

/** Certificar ahora: lee las facturas del pago y pide la certificación de las que faltan. */
async function certificar(): Promise<Resultado<number>> {
    const detalle = await usePagos().ver(props.pago.id)
    if (!detalle.ok) {
        return detalle
    }
    const pendientes = (detalle.data.fel_facturas ?? []).filter(f => !f.no_fiscal && f.fel_accion !== 'ninguna' && f.fel_estado !== 'certificado')
    const clave = nuevaClaveIdempotencia()
    for (const factura of pendientes) {
        const resultado = await useDte().certificarFactura(factura.factura_id, `${clave}-${factura.factura_id}`)
        if (!resultado.ok) {
            return { ok: false, problema: problemaFelLegible(resultado.problema) }
        }
    }
    return { ok: true, data: pendientes.length }
}

function alAnular(anulado: Pago) {
    toast.add(avisoCombinado({ gravedad: 'exito', titulo: 'Pago anulado', descripcion: `${identidadPago(anulado)} · ${formatearQuetzales(anulado.monto)} vuelve a deberse`, icono: 'i-lucide-ban' }))
    emit('hecho', 'anular', anulado)
}

function alCerrarDiferencia(resultado: DiferenciaCerrada) {
    toast.add(avisoCombinado({ gravedad: 'exito', titulo: 'Diferencia cerrada', descripcion: `${formatearQuetzales(resultado.monto)} como gasto en ${resultado.diferencias.length} ${resultado.diferencias.length === 1 ? 'factura' : 'facturas'}`, icono: 'i-lucide-scissors' }))
    emit('hecho', 'diferencia', null)
}

function alCertificar(cuantas: number) {
    toast.add(avisoCombinado({ gravedad: 'info', titulo: cuantas ? 'Certificando en la SAT' : 'Nada que certificar', descripcion: cuantas ? `${cuantas} ${cuantas === 1 ? 'factura' : 'facturas'} de ${identidadPago(props.pago)}` : 'Las facturas del pago ya están certificadas o en camino.', icono: 'i-lucide-shield-check' }))
    emit('hecho', 'certificar', null)
}
</script>

<template>
    <AccionMotivoModal
        v-if="puede('pagos.anular')"
        v-model:open="anularAbierto"
        :titulo="`¿Anular el pago ${identidadPago(pago)}?`"
        :descripcion="`${pago.cliente_nombre ?? `Cliente #${pago.cliente_id}`} · ${formatearQuetzales(pago.monto)}`"
        :resumen="resumenAnular"
        :efecto="efectoAnular"
        :confirmar="`Anular pago · ${formatearQuetzales(pago.monto)}`"
        placeholder="Ej.: la boleta se registró dos veces"
        :ejecutar="anular"
        @hecho="alAnular"
    />
    <AccionMotivoModal
        v-if="puede('pagos.cerrar_diferencia')"
        v-model:open="diferenciaAbierta"
        titulo="¿Cerrar la diferencia de este pago?"
        :descripcion="`${identidadPago(pago)} · ${pago.cliente_nombre ?? `Cliente #${pago.cliente_id}`}`"
        efecto="Cierra como gasto el saldo pequeño que dejó este pago en cada factura, hasta el tope de la empresa. No toca el IVA ni la factura electrónica; las facturas quedan pagadas. Anular el pago revierte la diferencia."
        confirmar="Cerrar diferencia"
        icono="i-lucide-scissors"
        color="warning"
        placeholder="Ej.: el cliente pagó Q 0.33 de menos por redondeo"
        :ejecutar="cerrarDiferencia"
        @hecho="alCerrarDiferencia"
    />
    <ConfirmacionModal
        v-if="puedeCertificar"
        v-model:open="certificarAbierto"
        :titulo="`¿Certificar ahora las facturas de ${identidadPago(pago)}?`"
        :descripcion="`${pago.cliente_nombre ?? `Cliente #${pago.cliente_id}`} · ${formatearQuetzales(pago.monto)}`"
        efecto="Se mandan a la SAT las facturas del pago que siguen sin certificar. El cliente recibe sus facturas cuando la SAT las autoriza."
        confirmar="Certificar ahora"
        icono="i-lucide-shield-check"
        color="primary"
        compacta
        :ejecutar="certificar"
        @hecho="alCertificar"
    />
    <PagoComprobanteModal
        v-if="accion === 'adjuntar' || accion === 'reemplazar'"
        v-model:open="comprobanteAbierto"
        :pago="pago"
        :modo="accion === 'reemplazar' ? 'reemplazar' : 'agregar'"
        @hecho="(cambiado) => emit('hecho', 'adjuntar', cambiado)"
    />
</template>
