# Certificar al cobrar: opcional por empresa, por caja y por operador (diseño)

Estado: **aprobado por el PM el 16 dic 2026** con las 8 recomendaciones; tableros en `lider/diseno-certificacion-caja`. **C1 y C3 hechos en la API** (A3, rama `agente/a3-certificacion-caja`, 16 dic 2026; detalle en §6). C2 (pantallas) queda para A4. Tableros `CertCaja*` (generador `.claude/diseno/generadores/certificacion_caja.py`, página «Certificación opcional al cobrar: aprobado (16 dic)» de `canvas.json`, imágenes en `.claude/diseno/capturas/certificacion-caja/`); preguntas y API que piden en «Certificación opcional al cobrar (aprobado 16 dic)» de `.claude/diseno/decisiones-pm.md`. En Cobrar se dibuja junto al adjunto del comprobante ya aprobado (`AdjCobro`); el interruptor va en la ventana de confirmación del cobro (cambio del PM, no cambia la API). Pedido del PM (2026-12-09): cuando la FEL es opcional, que la **caja** también pueda tener su habilitación, y que el operador (o quien tenga el permiso) elija si certifica o no después de cobrar.

Parte de lo que ya existe (`localizacion-fiscal.md` §8 y `fel-establecimientos.md`):

- La empresa tiene `fiscal.fel_configuracion.modo`: `obligatoria`, `opcional` o `desactivada`.
- «Primero se cobra y después se certifica»: con `certificar_al = pagar` la factura nace como aviso de cobro y se certifica al registrarse el pago que la cubre. En modo `opcional` hoy se certifica a mano (`POST /facturas/:id/certificar`) o en lote (`POST /fel/lotes`).
- Una **caja sin factura** (`ledger.cajas.fiscal = false`): nunca genera DTE; da un recibo no fiscal. Es otra cosa y se conserva.

Falta el término medio: una caja **con** factura donde, si la empresa lo permite, el cajero decide en el momento.

## 1. Tres niveles, la regla más estricta manda

| Nivel | Ajuste | Valores |
| --- | --- | --- |
| Empresa | `fel_configuracion.modo` (ya existe) | `obligatoria`, `opcional`, `desactivada` |
| Caja | `ledger.cajas.certificacion` (**nuevo**) | `automatica` (de fábrica: certifica al cobrar, como hoy), `elige_operador`, `manual` (no certifica al cobrar; se certifica después, a mano o en lote) |
| Operador | permiso `pagos.elegir_certificacion` (**nuevo**) | Con el permiso ve el interruptor «Certificar factura (FEL)»; sin él, se aplica el valor por defecto de la caja |

Resultado al cobrar:

| Empresa | Caja `automatica` | Caja `elige_operador` | Caja `manual` |
| --- | --- | --- | --- |
| `obligatoria` | Certifica | **No permitida** (422 `certificacion_incompatible`) | **No permitida** |
| `opcional` | Certifica | El operador elige (con permiso); por defecto, `certificar_por_defecto` de la caja | No certifica; queda pendiente |
| `desactivada` | Sin DTE | Sin DTE (el interruptor no aparece) | Sin DTE |

- La combinación no permitida se rechaza **al configurar** (la caja o el modo de la empresa), no al cobrar, igual que ya pasa con `certificar_al = nunca` (`certificar_al_incompatible`). Si la empresa pasa de `opcional` a `obligatoria`, las cajas `elige_operador` o `manual` se rechazan antes del cambio, listando cuáles.
- `ledger.cajas.certificar_por_defecto` (bool, solo con `elige_operador`): qué valor trae el interruptor.
- Una **caja sin factura** (`fiscal = false`) no tiene este ajuste: nunca certifica.

## 2. Qué pasa al cobrar

- El cobro rápido muestra el interruptor solo si caja `elige_operador`, empresa `opcional` y operador con permiso. El valor viaja en el pago (`certificar: true|false`) con su `Idempotency-Key`.
- **No certificar no es borrar la factura.** La factura queda `emitida` y pagada como aviso de cobro; su IVA sigue en `2.1.11 IVA por certificar` hasta que se certifique. No se pierde nada y se puede corregir después.
- **«Luego de cobrar»:** el recibo y la ficha del pago ofrecen «Certificar ahora» (permiso `fel.certificar`, el de hoy) mientras la factura no esté certificada. Es la misma acción `facturas.certificar`; sin lógica nueva.
- El evento `pago.registrado` suma `certificacion` (`automatica` | `solicitada` | `omitida`). Campo aditivo: los consumidores que no lo conocen lo ignoran.
- Cada decisión de omitir queda en `audit.acciones` con quién y desde qué caja. Un motivo corto es opcional (lista fija: «No la pidió», «La certifico luego», «Falta el NIT»).
- Reglas de la SAT que se mantienen: sobre el límite de consumidor final se exige NIT o CUI (`receptor_requerido`) tanto al certificar al cobrar como después.

## 3. Lo que no se debe dejar pasar

| Riesgo | Mitigación |
| --- | --- |
| Cobros que nunca se certifican y el IVA queda en `2.1.11` | Reporte y alerta del tablero fiscal: **pendientes de certificar** con antigüedad, por caja y por operador; el cierre de caja muestra «certificados / no certificados» y su total |
| Un operador omite sistemáticamente | El reporte por operador y la bitácora lo muestran; el permiso se da solo a quien corresponde |
| Que el cambio de modo deje cajas inválidas | Se valida al cambiar el modo (§1) |
| Fallo de la SAT o del certificador al certificar | Igual que hoy: el pago no se pierde; el DTE queda `por_certificar` en la cola con reintentos |
| Cobro doble por reintento | `Idempotency-Key` del pago; certificar es idempotente por factura |

**Por confirmar con el contador** (como la tabla «Confirmar con contador» del contrato fiscal): que una empresa en modo `opcional` pueda dejar sin certificar un cobro, y hasta cuándo debe certificarlo para que el IVA cuente en su periodo. Hasta confirmarlo, el modo `opcional` se entrega con el reporte de pendientes y sin plazo automático.

## 4. Fases

| Fase | Entrega | Criterio |
| --- | --- | --- |
| C1 (**hecho**) | Migración (`cajas.certificacion`, `certificar_por_defecto`), validación §1, permiso `pagos.elegir_certificacion`, campo en el pago, evento | Pruebas de cada celda de la tabla; ninguna prueba existente cambia con el valor de fábrica |
| C2 (A4) | Interruptor en el cobro rápido y «Certificar ahora» en el recibo | 390 y 1280 px, claro y oscuro; error visible con «Reintentar» |
| C3 (**hecho**) | Reporte y alerta de pendientes de certificar; columna en el cierre de caja | Coincide con `2.1.11` |

## 5. Decisiones para el PM

1. ¿Los tres valores de la caja (`automatica`, `elige_operador`, `manual`) o basta con los dos primeros?
2. ¿El operador necesita permiso propio (`pagos.elegir_certificacion`), o cualquiera que cobre en una caja `elige_operador` puede elegir?
3. ¿Motivo obligatorio al omitir, o solo opcional?

## 6. Lo construido (C1 y C3, 16 dic 2026)

Decisiones del PM aplicadas: las tres opciones de caja; permiso propio solo para admin y contabilidad; motivo opcional de lista fija; «Certificar ahora» también con el permiso de elegir; plazo como parámetro fiscal sin valor y ámbar desde 7 días; el cierre de caja no se detiene.

**Caja** (`ledger.cajas`, migración `1797450803601_alter_certificacion_cajas_table`):

- `certificacion` (`automatica` de fábrica \| `elige_operador` \| `manual`) y `certificar_por_defecto` (bool, solo con `elige_operador`; sin enviarlo, `true`). Restricciones en la base: el interruptor solo con `elige_operador`; un valor distinto de `automatica` solo en caja de cobros con factura.
- `POST /cajas` y `PUT /cajas/:id` los aceptan; `GET /cajas`, `/cajas/:id` los devuelven junto con `fel_modo` de la empresa (para que la pantalla sepa qué mostrar).
- 422 `certificacion_incompatible` con FEL obligatoria (`errors[]`: `field`, `caja_id`, `nombre`, `certificacion`). 422 `rule: caja_sin_factura` / `caja_chica` en `certificacion` y `rule: solo_elige_operador` en `certificar_por_defecto`. Una caja que pasa a sin factura vuelve a `automatica`. `caja.cambiada.campos[]` suma `certificacion` y `certificar_por_defecto`.
- `PUT /fel/configuracion` a `obligatoria` con cajas `elige_operador` o `manual`: 422 `certificacion_incompatible` con la lista (`field: modo`), sin cambiar nada.

**Cobro** (`POST /pagos`, `RegistrarPago`):

- `certificar` (bool) y `motivo_no_certificar` (`no_la_pidio` \| `certificar_luego` \| `falta_nit`), con `Idempotency-Key`. La caja que decide es la del efectivo o, con otro método, `caja_id` si se envía (de cobros, activa, de la empresa y en el alcance).
- Solo cuentan con caja `elige_operador`, empresa `opcional` y `pagos.elegir_certificacion` en el alcance de esa caja; si no, manda `certificar_por_defecto`. Caja `manual` con FEL opcional: siempre `omitida`.
- `billing.pagos_certificacion` (solo inserción, trigger y REVOKE): `pago_id`, `empresa_id`, `caja_id`, `certificacion`, `motivo`, `eligio_operador`. Un pago sin fila cuenta como `automatica`.
- `pago.registrado.certificacion` (`automatica` \| `solicitada` \| `omitida`) cuando la caja entró en juego; ausente = `automatica` (`contratos/eventos.md`).
- Auditoría: la fila de `pagos.registrar` lleva `entrada.auditoria.certificacion[]` (`pago_id`, `caja_id`, `certificacion`, `motivo`, `eligio_operador`) con el actor que cobró.
- La cola `fel` y `fel.certificar` automático no toman una factura cuyo último pago vigente fue `omitida` mientras la FEL sea `opcional` (`certificacion_omitida`). Si la empresa pasa a obligatoria, la cola la certifica.

**Certificar ahora:** `POST /facturas/:id/certificar` (la acción `fel.certificar` de siempre) con `fel.certificar` o con `pagos.elegir_certificacion`; con este último, solo facturas que su cobro dejó sin certificar (403 en las demás). La ruta lo declara con `permisosAlternos` (OpenAPI `x-permisos-alternos`).

**Parámetros fiscales** (paquete `gt-2026.9`): `fel_certificar_plazo_dias` (sin valor, por confirmar con el contador) y `fel_certificar_alerta_dias` (7).

**Por certificar:** `GET /fel/pendientes?agrupar=caja|cajero|factura&hasta=&cursor=&limit=` (permiso `fel.ver`, empresa activa o `empresa_id`): `resumen` (cantidad, total, IVA, `tramos` `0_7` / `8_15` / `16_30` / `mas_30`, `en_alerta`, `mes_cerrado`, `mas_antigua`), `cajas[]`, `cajeros[]` (con `omitidas` y `motivos[]`) o `facturas[]` (la más vieja primero, cursor), `alerta_dias`, `plazo_dias` y `cuadre { iva_cobrado_sin_certificar, iva_avisos_sin_pagar, saldo_2111, diferencia }`. «Certificar» por caja o lo elegido: `POST /fel/lotes` con las facturas (ya existía).

**Cierre de caja:** `GET /cajas/turno-actual/resumen` (paso «Revisar» del cierre) suma `facturas { certificadas: { cantidad, monto }, sin_certificar: { cantidad, monto } }` de los cobros del turno; null en caja sin factura o FEL desactivada. No detiene el cierre.

Pruebas: `apps/api/tests/billing/certificacion_caja.spec.ts` (cada celda del §1, omitida y luego certificada, idempotencia, cuadre con 2.1.11, cierre y lote, «Certificar ahora» con el permiso de elegir).
