/*
|--------------------------------------------------------------------------
| Registro completo de rutas /api/v1
|--------------------------------------------------------------------------
|
| Cada módulo exporta su lista desde `start/routes/<modulo>.ts`. Este registro lo usan el
| router (`start/routes.ts`) y el generador de OpenAPI.
|
*/
import type { Ruta } from '#shared/rutas'
import core from '#start/routes/core'
import network from '#start/routes/network'
import billing from '#start/routes/billing'
import ledger from '#start/routes/ledger'
import portal from '#start/routes/portal'
import notify from '#start/routes/notify'
import fiscal from '#start/routes/fiscal'
import integraciones from '#start/routes/integraciones'
import lealtad from '#start/routes/lealtad'
import inventario from '#start/routes/inventario'
import monitoreo from '#start/routes/monitoreo'
import respaldos from '#start/routes/respaldos'
import operacionDemo from '#start/routes/operacion_demo'
import exportaciones from '#start/routes/exportaciones'
import apariencia from '#start/routes/apariencia'
import extractosBancarios from '#start/routes/extractos_bancarios'
import importacion from '#start/routes/importacion'
import irisProspectos from '#start/routes/iris_prospectos'
import equiposIris from '#start/routes/equipos_iris'
import equiposCliente from '#start/routes/equipos_cliente'
import smartoltTraer from '#start/routes/smartolt_traer'
import facturasIris from '#start/routes/facturas_iris'
import nodo from '#start/routes/nodo'
import iptv from '#start/routes/iptv'
import directorio from '#start/routes/directorio'

export const registroRutas: Ruta[] = [
    ...core,
    ...directorio,
    ...network,
    ...billing,
    ...ledger,
    ...extractosBancarios,
    ...importacion,
    ...fiscal,
    ...lealtad,
    ...inventario,
    ...portal,
    ...notify,
    ...integraciones,
    ...irisProspectos,
    ...equiposIris,
    ...equiposCliente,
    ...smartoltTraer,
    ...facturasIris,
    ...nodo,
    ...iptv,
    ...monitoreo,
    ...respaldos,
    ...operacionDemo,
    ...exportaciones,
    ...apariencia,
]
