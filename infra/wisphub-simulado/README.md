# WispHub simulado (pruebas)

Servidor HTTP sin dependencias (`servidor.mjs`) que imita las **lecturas** de la API de WispHub 1.2.0
(https://wisphub.net/api-docs/) que usa el importador de Argos (`--origen=wisphub`,
`.claude/integration/contratos/importar-otros.md`). Lo usan las pruebas de
`apps/api/tests/importacion/wisphub.spec.ts`. Solo `GET`: cualquier otro método responde 405.

```bash
node infra/wisphub-simulado/servidor.mjs        # http://127.0.0.1:4620
WISPHUB_SIM_PUERTO=4700 WISPHUB_SIM_HOST=0.0.0.0 node infra/wisphub-simulado/servidor.mjs
```

La API acepta `http://` solo con **`WISPHUB_PERMITIR_HTTP=true`** en `apps/api` (pruebas y laboratorio).

## La clave elige la respuesta

| Clave de API contiene | Respuesta |
| --- | --- |
| `401` (o vacía) | 401 en todo |
| `403` | 403 en `/facturas/` (al usuario le falta «Lista de Facturas») |
| `429` | la primera petición de cada ruta: 429 con `Retry-After: 0` |
| `500` | 500 en todo |
| otra | los datos |

## Datos (inventados)

Dos routers, cuatro planes (uno de tipo desconocido y uno cuyo detalle da 404), siete servicios y diez
facturas con los casos difíciles: clave PPPoE vacía, cola simple, servicio cancelado con deuda, estado
«Gratis», estado desconocido, factura pagada sin `total_cobrado`, «Cancelada», «Se Transfirio», «En Revision»
con abono y una factura de un cliente que no existe. El detalle está en `DATOS` de `servidor.mjs`. Las
listas se paginan con `limit` (máximo 100, para probar la paginación) y `offset`; `/facturas/` sin
`fecha_emision__range_0/1` no devuelve nada.
