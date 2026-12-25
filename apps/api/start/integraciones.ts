/*
|--------------------------------------------------------------------------
| Conector Horus (A6)
|--------------------------------------------------------------------------
|
| Solo en el servidor HTTP: se suscribe a las invalidaciones de la configuración del conector
| (`horus.config_cambiada` → Pub/Sub). No bloquea el arranque ni llama a Horus.
*/
import { escucharInvalidacionesHorus } from '#integraciones/horus/configuracion'
import { avisarTokenInternoDebil, avisarTokensPorServicio } from '#monitoreo/token_interno'

void escucharInvalidacionesHorus()

// Aviso si INTERNAL_TOKEN es débil o el de ejemplo (auditoría de seguridad 2026-12, NUC-5)
avisarTokenInternoDebil()
// Aviso si aaa, coa o el agente WireGuard aún no tienen token propio (INF-11)
avisarTokensPorServicio()
