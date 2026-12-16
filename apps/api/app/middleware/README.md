# Middleware HTTP

Cadena de cada ruta: `auth → empresa → autorizar → actuarComoVinculado → idempotencia → VineJS → handler` (`#shared/montar_ruta`). Este README explica solo la pieza con más trampas: `Idempotency-Key`.

## Idempotency-Key (`idempotencia_middleware.ts`, `#shared/idempotencia`)

Regla 6 de `CLAUDE.md`: toda operación que mueve dinero o estado acepta `Idempotency-Key` y guarda su respuesta en `core.idempotency_keys`. Claves por `(clave, actor_id, alcance)`; la huella (`sha256` de método, ruta, cuerpo, archivos y, en Iris, `X-Iris-Actor`) impide reusar una clave con otro cuerpo (422 `idempotency_key_reutilizada`).

### El problema (cobro «cargando» y luego «Conflicto», pedido de A4)

La primera petición inserta la fila sin respuesta (la reserva), ejecuta y guarda la respuesta. Si la API se reinicia o el proceso muere entre ambos pasos, la fila se quedaba sin respuesta para siempre y cada reintento con la misma clave respondía 409 `idempotencia_en_curso`, sin salida.

### El diseño: reserva con vencimiento, ficha y marca de efecto

| Columna                                | Quién la escribe                                   | Para qué                                                                     |
| -------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `token` (uuid)                         | el INSERT y cada retoma                            | ficha de la reserva vigente (fencing token)                                  |
| `vigente_hasta`                        | la instancia dueña, cada `LATIDO_MS` (15 s)        | mientras la petición vive, la reserva no vence (`VIGENCIA_RESERVA_S` = 60 s) |
| `efecto_confirmado_en`                 | la acción de dominio, **en su propia transacción** | el mismo COMMIT que el pago confirma la marca                                |
| `instancia`, `retomas`, `reservada_en` | middleware                                         | diagnóstico                                                                  |

1. **Petición nueva:** INSERT … ON CONFLICT DO NOTHING con ficha y vencimiento. La ficha viaja en `ctx.contextoAccion().idempotencia`.
2. **Mientras corre:** un `setInterval` (unref) renueva `vigente_hasta` solo si la ficha sigue siendo suya. Si el proceso muere, deja de renovarla y en ≤ 60 s vence.
3. **La acción de dominio** (`DomainAction`, solo la de nivel superior) hace `UPDATE … SET efecto_confirmado_en = coalesce(…, now()) WHERE id = ? AND token = ?` justo antes de su COMMIT. Si la ficha ya no es suya (otra petición retomó la reserva), lanza 409 `idempotencia_retomada` y se revierte entera: el pago no existe.
4. **Reintento con la misma clave:**
    - con respuesta guardada → la misma respuesta (`Idempotent-Replayed: true`);
    - con efecto confirmado y sin respuesta (el proceso murió entre el COMMIT y guardar) → 409 `idempotencia_sin_respuesta`; **nunca** se re-ejecuta;
    - reserva vigente → 409 `idempotencia_en_curso` con `Retry-After` (segundos que faltan para que venza);
    - reserva vencida, sin respuesta y sin efecto → la retoma con un UPDATE condicionado y ejecuta.
5. **Al terminar:** 2xx → guarda la respuesta (solo con su ficha). Error sin efecto → borra la reserva (solo con su ficha). Error con efecto confirmado → la fila queda (o guarda la respuesta no 2xx) y no se repite.

### Por qué nunca cobra dos veces, con varias instancias (§14)

- No hay estado en memoria compartido: todo se decide en la fila de Postgres. El latido es local a la petición que lo inició.
- **Retomar** es un único `UPDATE … WHERE respuesta IS NULL AND efecto_confirmado_en IS NULL AND vigente_hasta < now() RETURNING token`. Dos instancias a la vez: Postgres bloquea la fila; la segunda reevalúa el WHERE con la vigencia nueva de la primera y no toma nada (409 en curso).
- **Dueña lenta contra retoma:** ambas tocan la misma fila. Si la acción de la dueña marcó primero, su transacción tiene la fila bloqueada; la retoma espera y, tras el COMMIT, ve `efecto_confirmado_en` y no toma. Si la retoma ganó, la ficha cambió y la marca de la dueña afecta 0 filas: su acción se revierte. Nunca hay dos efectos confirmados con la misma clave.
- **Proceso congelado más de 60 s** (pausa del event loop, red): puede perder la reserva, pero entonces su acción no confirma y se revierte. Seguro, aunque responda 409.
- Rutas sin `DomainAction` (no marcan efecto) solo cuentan con el latido; todas las rutas que mueven dinero usan acciones.
- **Filas anteriores** a la migración sin respuesta: no se sabe si su acción confirmó, así que la migración las marca con efecto confirmado. Responden `idempotencia_sin_respuesta` y el panel reintenta con una clave nueva después de revisar los pagos.

### Types (todos `urn:argosisp:problema:<código>`)

| Status | Código                        | Qué hacer                                                                        |
| ------ | ----------------------------- | -------------------------------------------------------------------------------- |
| 400    | `idempotency_key_invalida`    | clave de 1 a 255 caracteres ASCII visibles                                       |
| 409    | `idempotencia_en_curso`       | esperar `Retry-After` y revisar antes de reintentar                              |
| 409    | `idempotencia_sin_respuesta`  | revisar (pagos del cliente); si no quedó, repetir con clave nueva                |
| 409    | `idempotencia_retomada`       | otra petición con la misma clave tomó el registro; reintentar con la misma clave |
| 422    | `idempotency_key_reutilizada` | la clave ya se usó con otro cuerpo                                               |

Los textos son llanos y en español; `POST /pagos` usa los del cobro (`textosIdempotencia: 'cobro'` en la ruta: «Este cobro todavía se está registrando. Espera unos segundos y revisa los pagos del cliente antes de reintentar.»). El panel decide por `type`, nunca por el texto.

Pruebas: `tests/shared/idempotencia.spec.ts`, `tests/shared/idempotencia_reserva.spec.ts` y, en `POST /pagos`, `tests/billing/pagos_recibido_idempotencia.spec.ts`.
