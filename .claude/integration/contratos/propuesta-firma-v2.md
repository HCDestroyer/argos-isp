# Propuesta: firma v2 de webhooks (id dentro de la firma)

**Estado: ACEPTADA por Iris en el contrato 0.19.0** ([`iris.md`](iris.md) §1.6, con §1.3, §2.3, §4.3 y §6.6; 26 dic
2026), con tres precisiones de Iris que quedaron en el texto acordado: (1) si llega al menos una `v2`, al menos una
`v2` tiene que ser válida y las `v1` ya no cuentan, también con varias firmas por rotación del secreto; (2) la
deduplicación es por el id firmado (`id` del cuerpo = `X-Webhook-Id`); (3) la transición es por capacidad
(`firma_v2` en las `capacidades` de cada receptor): el emisor manda `v1` + `v2` cuando el otro lado la declara y
solo deja `v1` cuando una versión acordada lo diga **y** el otro lado declare la marca (no en la 0.19.0).

Lado Argos implementado (rama `agente/a6-firma-v2`): `verificarFirma` acepta `v2` en los receptores de Iris, Horus
y Nodo; Argos declara `capacidades.firma_v2` hacia Iris y manda `v1=…,v2=…` a un Iris que declara `firma_v2`.

- **Horus:** [`horus.md`](horus.md) sigue en v1. Es espejo de `horus-flow` y su versión (1.7.0-propuesta) no se
  cambia sin acuerdo de Horus. El receptor de Argos ya acepta `v2` de Horus con la misma regla; Argos → Horus
  sigue solo con v1 hasta que Horus la acepte.
- **Nodo:** [`nodo-iptv.md`](nodo-iptv.md) §3 anota que Argos ya acepta `v2`; Argos → Nodo sigue con v1.

Texto original de la propuesta (A6, 25 dic 2026, auditoría de seguridad INF-5), abajo. Lo que diga distinto
el texto acordado en `iris.md` §1.6, manda `iris.md`.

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
