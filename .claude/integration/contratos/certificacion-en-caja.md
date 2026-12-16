# Certificar al cobrar: opcional por empresa, por caja y por operador (diseño)

Estado: ****aprobado por el PM el 16 dic 2026** con las 8 recomendaciones; tableros en `lider/diseno-certificacion-caja`** (16 dic 2026). Nada construido. Tableros `CertCaja*` (generador `.claude/diseno/generadores/certificacion_caja.py`, página «Certificación opcional al cobrar: aprobado (16 dic)» de `canvas.json`, imágenes en `.claude/diseno/capturas/certificacion-caja/`); preguntas y API que piden en «Certificación opcional al cobrar (aprobado 16 dic)» de `.claude/diseno/decisiones-pm.md`. En Cobrar se dibuja junto al adjunto del comprobante ya aprobado (`AdjCobro`). Pedido del PM (2026-12-09): cuando la FEL es opcional, que la **caja** también pueda tener su habilitación, y que el operador (o quien tenga el permiso) elija si certifica o no después de cobrar.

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
- Cada decisión de omitir queda en `audit.acciones` con quién y desde qué caja. Un motivo corto es opcional (lista fija: «el cliente no lo pidió», «lo certifico luego»).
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
| C1 | Migración (`cajas.certificacion`, `certificar_por_defecto`), validación §1, permiso `pagos.elegir_certificacion`, campo en el pago, evento | Pruebas de cada celda de la tabla; ninguna prueba existente cambia con el valor de fábrica |
| C2 | Interruptor en el cobro rápido y «Certificar ahora» en el recibo | 390 y 1280 px, claro y oscuro; error visible con «Reintentar» |
| C3 | Reporte y alerta de pendientes de certificar; columna en el cierre de caja | Coincide con `2.1.11` |

## 5. Decisiones para el PM

1. ¿Los tres valores de la caja (`automatica`, `elige_operador`, `manual`) o basta con los dos primeros?
2. ¿El operador necesita permiso propio (`pagos.elegir_certificacion`), o cualquiera que cobre en una caja `elige_operador` puede elegir?
3. ¿Motivo obligatorio al omitir, o solo opcional?
