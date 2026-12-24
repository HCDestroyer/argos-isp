/*
|--------------------------------------------------------------------------
| Demo e integraciones reales (A6; pedido del PM, 16 dic 2026)
|--------------------------------------------------------------------------
|
| `pnpm demo:datos` (`scripts/demo/datos.mjs`) no ve la base: pide aquí la misma revisión que hace
| `demo:operacion` antes de crear nada (`#operacion/demo/integraciones_reales`). Solo lee.
| Detalle en app/operacion/README.md («Demo e integraciones reales»).
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import { revisarParaDemoDatos } from '#operacion/demo/integraciones_reales'
import { RevisionIntegracionesDemo } from '#operacion/demo/esquemas'
import { revisionIntegracionesDemoValidator } from '#operacion/demo/validators'

const operacionDemo: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/demo/integraciones-reales',
        operacion: 'demoIntegracionesReales',
        resumen:
            'Integraciones reales que detendrían la demo (FEL, correo, Telegram, Iris, Horus, Nodo, SmartOLT, ACS)',
        descripcion:
            'La revisión de `demo:operacion`, para `pnpm demo:datos`: lo que haría salir de Argos los datos ' +
            'inventados. Con `confirmacion` dice además si coincide con el nombre de la instalación. Solo lee.',
        etiqueta: 'sistema',
        permiso: 'sistema.ver_salud',
        query: revisionIntegracionesDemoValidator,
        respuesta: { status: 200, descripcion: 'Revisión', esquema: RevisionIntegracionesDemo },
        handler: (_ctx, { query }) => revisarParaDemoDatos(query.confirmacion ?? null),
    }),
]

export default operacionDemo
