# SmartOLT simulado (pruebas)

Servidor HTTP sin dependencias (`servidor.mjs`) que imita las **lecturas** de «SmartOLT API 1.0» que usa
Argos para «Probar» una cuenta y para «Traer configuración de SmartOLT». Sirve al e2e del panel contra la
API real (`apps/web/tests/e2e/smartolt-traer.spec.ts`) y para probar el asistente a mano. Nunca escribe:
cualquier método que no sea `GET` responde 405.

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

Salud: `GET /__salud` → `{ ok: true }`.

La API tiene que aceptar `http://`: **`EQUIPOS_PERMITIR_HTTP=true`** en `apps/api` (solo laboratorio y
pruebas).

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

Pruebas del simulador contra la API: `apps/api/tests/integraciones/smartolt_huecos.spec.ts`.
