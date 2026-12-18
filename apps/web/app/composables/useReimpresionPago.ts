/**
 * «Ver o reimprimir recibo» de un pago (recomendación 5 del diseño de Pagos, 16 dic): sin
 * confirmación (nivel 0, no cambia nada). Primero `POST /pagos/:id/recibo/reimpresion` deja la fila
 * en el historial y devuelve la marca «REIMPRESIÓN · fecha · usuario»; luego se abre el documento que
 * corresponde: el Recibo de pago (caja sin factura) o el comprobante de cobro en PDF.
 */
export function useReimpresionPago() {
    const toast = useToast()
    const reimprimiendo = ref(false)

    async function reimprimir(pago: Pick<Pago, 'id' | 'cobro_id'>): Promise<void> {
        if (reimprimiendo.value) {
            return
        }
        reimprimiendo.value = true
        const resultado = await usePagos().reimprimir(pago.id)
        if (!resultado.ok) {
            reimprimiendo.value = false
            toast.add(avisoCombinado({ gravedad: 'error', titulo: 'No se pudo reimprimir el recibo', descripcion: resultado.problema.detail ?? resultado.problema.title, icono: 'i-lucide-printer' }))
            return
        }
        const { documento, cobro_id: cobroId, reimpresion } = resultado.data
        let problema: string | null = null
        if (documento === 'recibo') {
            await navigateTo(`/recibos/pago/${pago.id}`)
        }
        else if (cobroId ?? pago.cobro_id) {
            const id = (cobroId ?? pago.cobro_id) as number
            const fallo = await abrirPdf(() => useDocumentos().reciboCobro(id), `recibo-cobro-${id}-reimpresion.pdf`)
            problema = fallo ? (fallo.detail ?? fallo.title) : null
        }
        else {
            problema = 'Este pago no tiene un recibo para imprimir.'
        }
        reimprimiendo.value = false
        toast.add(problema
            ? avisoCombinado({ gravedad: 'advertencia', titulo: 'Reimpresión registrada, pero no se abrió el documento', descripcion: problema, icono: 'i-lucide-printer' })
            : avisoCombinado({ gravedad: 'exito', titulo: 'Recibo reimpreso', descripcion: reimpresion.marca, icono: 'i-lucide-printer' }))
    }

    return { reimprimir, reimprimiendo }
}
