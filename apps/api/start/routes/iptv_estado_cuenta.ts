/*
|--------------------------------------------------------------------------
| IPTV con Nodo, lado de A3: estado de cuenta para la TV (N-A4)
|--------------------------------------------------------------------------
|
| `contratos/nodo-iptv.md` §4.2 (0.4.3). Nodo la llama firmada v1 con cuerpo vacío, Bearer de su
| usuario de integración y `X-Empresa-Id`, sin `Idempotency-Key`. Es una consulta: no audita cada
| lectura. Límite: 1200 por minuto por token y 30 por minuto por servicio (429 con `Retry-After`).
|
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import {
    Dinero,
    booleano,
    definirEsquema,
    enumerado,
    fecha,
    id,
    instante,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { estadoCuentaNodo, limitarEstadoCuentaNodo } from '#billing/estado_cuenta_nodo'
import { estadoCuentaIptvValidator } from '#billing/validators'

const EstadoCuentaIptv = definirEsquema(
    'EstadoCuentaIptv',
    objeto({
        servicio_id: id,
        estado: {
            ...enumerado(['pendiente', 'activo', 'corte', 'baja']),
            description: 'Estado hacia Nodo (§6)',
        },
        aviso_mora: {
            ...booleano,
            description: 'Activo con alguna factura vencida y sin promesa activa (recordatorio en la TV)',
        },
        saldo: {
            ...Dinero,
            description:
                'Lo que debe el cliente en la empresa (auxiliar CxC); "0.00" si nada o con saldo a favor',
        },
        moneda: { ...texto, description: 'ISO 4217 (GTQ)' },
        facturas_vencidas: {
            ...lista(
                objeto({
                    numero: {
                        ...texto,
                        description: 'Serie-número del DTE certificado, o el número interno',
                    },
                    total: Dinero,
                    vencimiento: { ...fecha, description: 'Fecha sin hora (zona de Guatemala)' },
                }),
            ),
            description: 'Facturas vencidas del servicio, la más antigua primero (puede ir vacía)',
        },
        referencia_pago: { ...texto, description: 'Código del cliente, el que se da al pagar' },
        enlace_pago: {
            ...nulable(texto),
            description: 'https:// del portal donde se paga en línea; null si la empresa no tiene pasarela',
        },
        telefono_soporte: { ...nulable(texto), description: 'Teléfono de la empresa en Argos (o null)' },
        generado_en: { ...instante, description: 'UTC' },
    }),
)

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/iptv/abonados/:id/estado-cuenta',
        operacion: 'iptvEstadoCuenta',
        resumen: 'Nodo: estado de cuenta para la pantalla de pago de la TV (0.4.3)',
        descripcion:
            'Firmada v1 con cuerpo vacío, Bearer del usuario de integración y `X-Empresa-Id`, sin `Idempotency-Key`. Montos como ' +
            'texto con 2 decimales. Errores definitivos (RFC 9457 con `code`): 404 `servicio_desconocido` (no existe o es de ' +
            'otra empresa), 410 `servicio_retirado`, 422 `servicio_sin_iptv` o `servicio_no_coincide` (`cliente_id` o `empresa_id` de la ' +
            'consulta, si vienen). Límite: 1200 por minuto por token y 30 por ' +
            'minuto por servicio; si se pasa, 429 `demasiadas_consultas` con `Retry-After`.',
        etiqueta: 'iptv',
        permiso: 'iptv.ver',
        firmaNodo: true,
        limitada: true,
        query: estadoCuentaIptvValidator,
        respuesta: { status: 200, descripcion: 'Estado de cuenta del abonado', esquema: EstadoCuentaIptv },
        handler: async (ctx, { params, query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const servicioId = Number(params.id)
            await limitarEstadoCuentaNodo(ctx, empresaId, servicioId)
            return estadoCuentaNodo(servicioId, empresaId, query)
        },
    }),
]

export default rutas
