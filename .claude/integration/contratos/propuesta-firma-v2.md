# Propuesta: firma v2 de webhooks (id dentro de la firma)

**Estado: PROPUESTA** (A6, 25 dic 2026, auditoría de seguridad INF-5). No cambia el texto vigente de `iris.md`,
`horus.md` ni `nodo-iptv.md`: esos contratos son espejo del otro repositorio y solo se cambian con PRs enlazadas
en los dos lados, que coordina el líder. Hasta que se acepte, todo sigue con v1.

## Por qué

La firma v1 es `v1=hex(HMAC-SHA256(secreto, timestamp + "." + cuerpo))`. Cubre el cuerpo y la hora, pero no la
cabecera `X-Webhook-Id`, que es la clave de deduplicación. Hoy Argos lo resuelve exigiendo el `id` dentro del
cuerpo (firmado) e igual a la cabecera (Iris y Horus, INF-5, `idWebhookFirmado` en
`apps/api/app/integraciones/horus/firma.ts`). Nodo manda llamadas sin `id` en el cuerpo (los `GET` van sin
cuerpo), así que allí el id sigue fuera de la firma (INF-6). v2 firma el id siempre, con o sin cuerpo.

## Formato

```
X-Webhook-Id: <id estable del evento, 1 a 200 caracteres ASCII visibles, sin ".">
X-Webhook-Timestamp: <unix segundos>
X-Webhook-Signature: v2=<hex(HMAC-SHA256(secreto, id + "." + timestamp + "." + cuerpo))>
```

- `cuerpo` es el cuerpo crudo tal como viaja (vacío en un `GET`).
- El id no puede llevar `.`, para que la cadena firmada no sea ambigua.
- Mismo secreto, misma ventana de ±5 min y mismos reintentos que v1. El id es el mismo en cada reintento;
  la hora y la firma cambian.

## Transición

1. **Receptor (Argos y el otro lado):** acepta `v1` y `v2` en la misma cabecera, separadas por coma
   (`v1=…,v2=…`), como ya acepta varias firmas para rotar el secreto. Basta con que una sea válida. Si llega
   `v2`, se verifica con el `X-Webhook-Id` de la petición; una `v2` inválida no se salva con una `v1` válida
   (se responde `401 firma_invalida`), para que nadie pueda quitar la `v2` y cambiar el id.
2. **Emisor:** manda las dos (`v1=…,v2=…`) desde que el receptor declare `firma_v2` en sus capacidades o desde
   la versión del contrato que lo acuerde.
3. **Cierre:** en la versión siguiente del contrato el receptor exige `v2` y `v1` deja de aceptarse.

## Qué cambia para cada contrato

| Contrato | Hoy | Con v2 |
| --- | --- | --- |
| Iris (`iris.md` §1.3, §2.3, §6.6) | v1; Argos exige `id` del cuerpo = `X-Webhook-Id` | v1 + v2 en la transición; después solo v2 |
| Horus (`horus.md` §1.3) | v1; Argos exige `id` del cuerpo = `X-Webhook-Id` | igual que Iris |
| Nodo (`nodo-iptv.md` §3) | v1; el id es recomendado y Argos deduplica por él (INF-6) | v2 hace obligatorio el id y lo firma |

## Pendiente

- Acuerdo de Iris, Horus y Nodo (PRs enlazadas, las coordina el líder).
- Lado Argos al aceptarse: `verificarFirma` con `id` opcional que reconozca `v2=`, `firmar` y
  `webhooks_salientes.ts` mandando las dos, y la marca en las capacidades.
