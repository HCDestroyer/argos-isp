# SmartOLT simulado (pruebas)

Servidor HTTP sin dependencias (`servidor.mjs`) que imita las **lecturas** de «SmartOLT API 1.0» que usa
Argos para «Probar» una cuenta y para «Traer configuración de SmartOLT», y las rutas del **TR-069
integrado** de una ONU (`contratos/equipos-olt-acs.md` §10). Sirve al e2e del panel contra la API real
(`apps/web/tests/e2e/smartolt-traer.spec.ts`), a `apps/api/tests/integraciones/equipos_smartolt_tr069.spec.ts`
y para probar a mano. Fuera de las rutas de una ONU, todo método que no sea `GET` responde 405.

## Arrancarlo

```bash
# En el host (Node 22): cuentas en http://127.0.0.1:4610 … :4617
node infra/smartolt-simulado/servidor.mjs

# Con Docker Compose (perfil "pruebas"): la API del compose lo alcanza como http://smartolt-simulado:4610 …
docker compose -f infra/docker-compose.yml --profile pruebas up -d smartolt-simulado
```

| Variable               | Por defecto | Qué hace                                                    |
| ---------------------- | ----------- | ----------------------------------------------------------- |
| `SMARTOLT_SIM_PUERTO`  | `4610`      | Primer puerto                                               |
| `SMARTOLT_SIM_CUENTAS` | `8`         | Cuántas cuentas (puertos seguidos)                          |
| `SMARTOLT_SIM_HOST`    | `127.0.0.1` | Dirección donde escucha (`0.0.0.0` dentro de un contenedor) |
| `SMARTOLT_SIM_ESCENARIOS` | (todas `normal`) | Escenario de cada cuenta, separados por coma: `normal,sin_presets,asimetrica` |

Salud: `GET /__salud` → `{ ok: true }`.

La API tiene que aceptar `http://`: **`EQUIPOS_PERMITIR_HTTP=true`** en `apps/api` (solo laboratorio y
pruebas).

## Escenarios de cuenta

`iniciarSimulador({ escenarios: [...] })` o `SMARTOLT_SIM_ESCENARIOS` dan a cada cuenta (puerto) su escenario:

| Escenario     | Qué cambia                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `normal`      | Los datos de la tabla de abajo                                                                                                  |
| `sin_presets` | `get_authorization_presets` vacío en cada OLT; suma los perfiles `21` 20M ↓ y `22` 20M ↑ (se emparejan por velocidad igual)     |
| `asimetrica`  | Suma los perfiles `15` 50M ↓ 51200 y `16` 10M-UP ↑ 10240 y el preset `102` «Residencial 50M» (50M · 10M-UP)                     |

## Alta de una ONU

`GET /api/onu/unconfigured_onus?sn=` devuelve toda serie sin autorizar en la OLT 1, puerto 1/1 (salvo las que
contienen `NOHAY`, que la OLT no ve); `POST /api/onu/authorize_onu` valida el preset (400
`authorization_preset_not_found`), rechaza lo que el preset ya fija (`authorization_preset_conflicting_parameter`)
y las series ya autorizadas (`onu_already_authorized`); `GET /api/onu/get_onus_details_by_sn/{sn}` la devuelve
con el id externo con que se autorizó. Lo usa `apps/api/tests/integraciones/smartolt_e2e_simulador.spec.ts`.

## Cuentas y tokens

- **Cada puerto es una cuenta** (un «subdominio»). Argos registra cada URL una sola vez (409
  `subdominio_duplicado`), así que cada prueba (y cada proyecto de Playwright) usa su propio puerto. En el
  campo «Subdominio» del panel se escribe la URL completa: `http://127.0.0.1:4611`.
- **El token elige la respuesta:** con «403» en el token, 403 (token inválido → `403 smartolt_acceso_negado`);
  con «429», el límite de llamadas (`Retry-After: 600` → `429 smartolt_limite` con la hora); cualquier otro
  token no vacío, los datos.

## Datos (los mismos de `apps/web/fixtures/smartoltTraer`)

| SmartOLT                            | Valor                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| `get_olts`                          | `1` «OLT Centro» (Huawei MA5800-X7, 10.20.0.11) y `2` «OLT-NORTE-02» (ZTE C320, 10.20.0.12) |
| `get_olt_pon_ports_details/{olt}`   | `1/1` (42 ONU), `1/2` (35), `1/3` (0), GPON                                                 |
| `get_vlans/{olt}`                   | id `1`: VLAN 120 Internet (`internet`); id `2`: VLAN 900 IPTV (`iptv`)                      |
| `get_zones`                         | `1` Centro, `2` Parramos                                                                    |
| `get_speed_profiles`                | `11` 10M ↓ 10240, `12` 5M ↑ 5120, `13` 300M ↓ 307200, `14` 100M-UP ↑ 102400 (kbps)          |
| `get_authorization_presets?olt_id=` | `100` Residencial 10M (10M · 5M), `101` Residencial 300M (300M · 100M-UP), en cada OLT      |

En la lectura de Argos salen como `olt:1`, `olt:2`, `puerto_pon:1:1/1`…, `vlan:2:1`, `vlan:2:2`, `zona:1`,
`zona:2`, `plan:11:12` y `plan:13:14`.

Lo que el e2e espera **del lado de Argos** no lo pone el simulador: para que `olt:1` diga «Nada que hacer»
tiene que existir en Argos una OLT llamada «OLT Centro» (al «Probar», la cuenta la liga sola por nombre). La
lectura compara las zonas con todas las de Argos, así que una «Parramos» existente sale como `ligar`, no como
choque: contra la API real, el choque de nombre se provoca eligiendo «Crear» con el nombre de una zona que ya
existe. El precio sugerido del par 300M sale de los planes de Argos (`pnpm demo:datos`), no siempre Q 450.00.

Pruebas del simulador contra la API: `smartolt_huecos.spec.ts` y el punta a punta `smartolt_e2e_simulador.spec.ts`
(traer con y sin presets, plan asimétrico y autorización de la ONU) en `apps/api/tests/integraciones/`.

## TR-069 de una ONU (`/api/onu/<accion>/<id externo>`)

Cualquier id externo existe; el id elige el caso: con `sintr069`, TR-069 apagado; con `sinconexion`, TR-069
activo sin sesión en el ACS de SmartOLT (`tr069_device_id` vacío); con `offline`, fuera de línea; con
`senalcritica`, señal `Critical`; con `caidas`, 4 caídas en 24 h; con `solo24`, sin 5 GHz; con `noexiste`,
400 `specify_valid_field`. El resto: en línea, TR-069 activo e integrado, Wi-Fi «Casa» (2.4 GHz) y «Casa_5G».

| Ruta | Respuesta |
| --- | --- |
| `GET get_onu_details` | `tr069`, `tr069_profile`, `tr069_device_id`, `status`, `signal`, `wifi_ports[]` |
| `GET get_onu_status`, `get_onu_signal` | estado y señal |
| `GET get_wifi_settings[?live=1]` | SSID por banda, canal, ancho (nunca la clave); 409 `tr069_not_enabled_integrated` sin TR-069 |
| `POST set_wifi_settings` | cambia el SSID o la clave de la banda (estado en memoria por cuenta); `tr069_device_not_connected`, `onu_offline`, `incorrect_band`, `invalid_ssid`, `invalid_password`, `wifi_band_not_found`, 5 cambios por ONU y hora (429 `wifi_settings_onu_limit`) |
| `GET get_onu_router_hosts` | dos equipos (`laptop` por Wi-Fi a -61 dBm, `tv` por cable) |
| `GET get_onu_status_history` | 24 h |
| `POST reboot`, `POST restore_factory_defaults` | 200 |
| `GET get_authorization_presets?olt_id=` | los presets de la tabla de arriba (P4) |
