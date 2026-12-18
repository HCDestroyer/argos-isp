/*
|--------------------------------------------------------------------------
| Observadores de eventos dentro de la transacción
|--------------------------------------------------------------------------
|
| `observarEventos` (`#shared/domain_action`): trabajo que corre en la misma transacción que el hecho
| (regla 3) sin que cada acción que emite el evento lo conozca. En todos los entornos (web, workers,
| crons, pruebas): cualquier proceso que emita el evento debe correrlos.
|
*/
import { registrarObservadoresIptv } from '#core/iptv'

// IPTV con Nodo (`contratos/nodo-iptv.md` §4.1 y §6): alta, datos, plan, estado y mora hacia Nodo
registrarObservadoresIptv()
