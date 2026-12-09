# Enviar facturas y recibos al cliente por Iris (diseño)

Estado: **diseño para decisión del PM**. Pregunta del PM (2026-12-09): «en el plan no vi el envío de documentos usando Iris».

## 1. Qué hay hoy (revisado en los contratos y el código)

- Los avisos de **factura emitida, vencida y pago registrado** salen como **texto** de una plantilla (`notify`), con el enlace al portal del cliente (`{{empresa.portal_url}}`) para consultar y pagar.
- Por qué canal: con Iris (contrato ≥ 0.15.0) y su marca `entrega_auto`, un solo envío por Iris (WhatsApp); con un Iris anterior, WhatsApp por Iris y correo y Telegram desde Argos; sin Iris, correo y Telegram desde Argos (`contratos/recordatorios.md`).
- Iris ya recibe y guarda **documentos** que el cliente le manda por WhatsApp, y tiene plantillas de WhatsApp aprobadas (`plantillas-whatsapp.md`).
- **No encontré** en el contrato ni en el código que Argos envíe a Iris el **archivo** de la factura (PDF del DTE) o del recibo como documento adjunto. Hoy el cliente recibe el aviso y entra al portal a descargarlo. Por tanto no está en el plan.

## 2. Propuesta

Un aviso puede llevar un **documento** además del texto.

```
Argos: factura certificada / pago registrado
   │  aviso con documento { tipo, nombre, sha256, url_firmada, vence_en }
   ▼
Iris (mensajería): descarga el archivo desde Argos con la URL firmada
   │  y lo envía como documento de WhatsApp (dentro de la ventana de 24 h
   │  o con una plantilla aprobada con encabezado de documento)
   ▼
Cliente: recibe el PDF en la conversación
```

- **Documentos:** `factura_pdf` (el PDF del DTE con su autorización), `recibo_pdf` (recibo no fiscal), y más adelante `estado_cuenta_pdf`. El XML no se envía al cliente por WhatsApp; se queda en el portal.
- **Cómo lo obtiene Iris:** Argos entrega una **URL firmada de un solo uso y corta vida** (por ejemplo 15 minutos), con el `sha256` para verificar. Iris no necesita permisos nuevos sobre las facturas.
- **Contrato:** campo aditivo `documento` en el aviso, y marca `documentos` en `capacidades.mensajeria[]` de Iris. Argos lo usa **solo** si Iris la declara (el mismo patrón de 0.15.0). Se espeja con PRs enlazadas en los dos repositorios (`iris` y `argos-isp`), como exige el contrato.
- **Respaldo:** si Iris no declara la marca, o el envío del documento falla (Meta lo rechaza, archivo ilegible, URL vencida), se manda el texto de siempre con el enlace al portal. Nunca se pierde el aviso. Por correo, Argos puede adjuntar el PDF directo.
- **Cuándo se envía:**
  - Certificación al cobrar (`certificar_al = pagar`): el documento sale cuando el DTE se certifica, no antes. Si el operador omite certificar (`certificacion-en-caja.md`), no hay factura que enviar y se manda el recibo.
  - Pago registrado: recibo.
  - El cliente decide por canal en sus preferencias y su consentimiento (los de `notify`); un número dado de baja no recibe nada.

## 3. Privacidad y fallas

| Tema | Regla |
| --- | --- |
| Datos del documento | El PDF lleva datos del cliente; la URL es de un solo uso, corta y atada al aviso. Iris lo guarda en la conversación como cualquier mensaje, con la retención de Iris |
| Archivo grande o ilegible | Tope de tamaño (por ejemplo 2 MB); si se pasa, enlace al portal |
| Iris caído | El aviso queda en la cola como hoy y se reintenta; vencida la URL, Argos emite otra al reintentar |
| Ventana de 24 h de WhatsApp | Fuera de ella solo sale con plantilla aprobada con documento; si no hay, se envía el texto con el enlace |
| Duplicados | Misma idempotencia del aviso (`origen` + documento): un reintento no manda dos |

## 4. Fases

| Fase | Entrega |
| --- | --- |
| I1 | Contrato `documento` + marca `documentos` (Iris y Argos, PRs enlazadas) |
| I2 | URL firmada de un solo uso en Argos y `factura_pdf` / `recibo_pdf` |
| I3 | Envío en Iris como documento de WhatsApp y respaldo al enlace |
| I4 | Adjuntar el PDF en el correo desde Argos |

## 5. Decisiones para el PM

1. ¿Se envía el PDF de la factura al certificarla, o solo el aviso con el enlace como hoy?
2. ¿El recibo también (cada pago), o solo la factura?
3. ¿Se configura por cliente o por empresa que reciban o no el documento?
