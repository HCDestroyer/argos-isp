# Auditoría de seguridad 2026-12 · Dinero (A3)

Pedido del PM del 25 dic 2026: «Audita seguridad, implementa, parchea y estructura» y «Además mejora e
implementa». Área de A3: `apps/api/app/billing`, `apps/api/app/ledger`, `apps/api/app/fiscal`, sus rutas
(`start/routes/billing.ts`, `ledger.ts`, `bancos.ts`, `fiscal.ts`) y sus pruebas.

**Ningún hallazgo crítico.** Tres hallazgos medios corregidos (cajas), cuatro mejoras de endurecimiento y
una verificación permanente nueva del libro inmutable.

## Alcance

| Tema | Qué se revisó |
| --- | --- |
| Webhooks de pasarelas | `procesar_webhook_pasarela.ts`, `pasarelas/recurrente.ts`, `pasarelas/falsa.ts`, `pasarelas/cuentas.ts`: firma Svix/HMAC en tiempo constante, ventana de ±5 min, deduplicación por id de evento (`ON CONFLICT`), cobro ligado a la cuenta que firmó, monto contra el cobro, moneda, reembolsos parciales y totales, contracargos |
| Idempotencia y carreras | `idempotencia_middleware` (clave por actor), `RegistrarPago` (bloquea pagador y dueños de las facturas), `AnularPago` (`FOR UPDATE` y estado), promesas (`ResolverPromesa` bloquea cliente y promesa), depósitos, entregas; validador `dinero()` (`^\d{1,12}(\.\d{1,2})?$`, sin negativos ni más de 2 decimales) y `monto > 0` en las acciones; búsqueda de `number` en dinero |
| Permisos de dinero | Rol `cajero` (sin `pagos.anular`, reasignar, devolver, castigar ni notas de crédito); alcance por caja y empresa en cada ruta con `:id`; lista de usuarios de la caja («quiénes la ven y usan») |
| FEL | Credenciales cifradas (`#shared/cifrado`), nunca en respuestas ni en `dte_intentos`; XML escapado (`escaparXml`); certificación y credenciales con `exigirAccesoEmpresa` (`empresaFiscal`, `dteConAcceso`, `CertificarLote`) |
| Adjuntos | Comprobantes de pago, depósitos y egresos: tipo por firma de bytes, rutas `AAAA/MM/<uuid>`, alcance antes de leer, `nosniff` |
| Libro inmutable | Todas las tablas de `ledger.*` y `audit.*` en la base (triggers `BEFORE UPDATE/DELETE/TRUNCATE`); búsqueda de `UPDATE`/`DELETE` sobre `ledger.*`/`audit.*` en el código |
| Débito automático | No implementado todavía (D1): no hay tabla `metodos_pago` ni tokens guardados. Sin hallazgos; recomendaciones abajo |

## Hallazgos

| Id | Severidad | Estado | Resumen |
| --- | --- | --- | --- |
| DINERO-1 | Media | Corregido | `POST /pagos` cobraba en una caja con lista de usuarios aunque el cajero no estuviera en ella |
| DINERO-2 | Media | Corregido | `POST /cajas/:id/depositar` sacaba efectivo del turno de una caja ajena |
| DINERO-3 | Media | Corregido | `POST /cajas/turnos/:id/entregar` dejaba a cualquier cajero reentregar (incluso a sí mismo) el efectivo del turno de otro |
| DINERO-4 | Media (configuración) | Corregido (segunda ronda) | En producción, `PASARELA_PROVEEDOR=falsa` deja pagar cobros con la página pública del laboratorio y firma con un secreto que está en el repositorio |
| DINERO-5 | Media (diseño) | Pendiente (A6) | El usuario de la aplicación es dueño de las tablas: puede desactivar los triggers del libro; no hay `REVOKE` |
| DINERO-6 | Baja | Pendiente (A1/A6) | Las particiones de `audit.*` no tienen trigger de `TRUNCATE` |
| DINERO-7 | Baja | Pendiente (A1) | Sin cabeceras de seguridad globales (`nosniff`, etc.); cada ruta las pone a mano |
| M1 | — | Mejorado | Webhook de pago o reembolso en otra moneda: no se aplica (`ignorado: moneda_distinta`) |
| M2 | — | Mejorado | `escaparXml` quita los caracteres que XML 1.0 no admite (un nombre con un control hacía rechazar el DTE) |
| M3 | — | Mejorado | `X-Content-Type-Options: nosniff` en PDF de factura, XML y PDF del DTE, reportes y libros exportados |
| M4 | — | Mejorado | Aviso en el log al arrancar con la pasarela falsa en producción, encendida o apagada (ver DINERO-4) |
| V1 | — | Verificación automática | Prueba que falla si una tabla de `ledger` (salvo catálogos) o de `audit` no tiene su trigger de inmutabilidad |

### DINERO-1 · Cobrar en una caja ajena

- **Ruta de ataque:** un cajero con su token (rol `cajero`, alcance de caja global, que es como lo crea el
  panel) llama `POST /api/v1/pagos` con `metodo: caja` y el `caja_id` de la caja de otro cajero, que la
  restringió con `usuarios` («quiénes la ven y usan»). El pago entra al turno abierto de esa caja. El
  intruso se queda con el efectivo y al otro cajero le sale un faltante al cerrar.
- **Dónde:** `app/billing/actions/registrar_pago.ts`, `cajasDelCobro`: validaba existencia, tipo, empresa
  y alcance ACL, pero no la lista de usuarios (las rutas `/cajas/:id/*` sí la exigen con
  `exigirCajaVisible`). La caja principal de respaldo tampoco la miraba.
- **Arreglo:** `cajaVisiblePara()` en `app/ledger/cajas.ts`; `RegistrarPago` la exige para el `caja_id`
  pedido (422 `caja` «no existe o está inactiva», igual que una caja inexistente) y para la caja principal
  de respaldo (sin visibilidad queda `caja_no_abierta`). Sin usuario (sistema, webhook) no aplica.
- **Prueba:** `tests/billing/seguridad_dinero.spec.ts` › DINERO-1 (falla sin el arreglo: el pago se
  registraba).

### DINERO-2 · Depositar desde el turno de una caja ajena

- **Ruta de ataque:** el rol `cajero` tiene `cajas.depositar`. Con `POST /api/v1/cajas/:id/depositar`
  (`desde: turno`) sobre una caja que no usa, baja el esperado del turno de otro cajero con una boleta
  cualquiera.
- **Dónde:** `start/routes/bancos.ts` (solo `exigirAcceso`) y `app/ledger/actions/depositar_caja.ts`.
- **Arreglo:** `DepositarCaja` exige `cajaVisiblePara` con `caja_id` (404 como si no existiera).
- **Prueba:** `tests/ledger/seguridad_cajas.spec.ts` › DINERO-2 (falla sin el arreglo).

### DINERO-3 · Reentregar el turno de otro

- **Ruta de ataque:** tras un «No lo recibí», cualquier usuario con `cajas.entregar` (el rol `cajero` lo
  tiene) y alcance sobre la caja llamaba `POST /api/v1/cajas/turnos/:id/entregar` con
  `entregado_a` = él mismo: con «lo deposito yo» encendido se recibía en el acto y el efectivo del turno
  ajeno pasaba a su custodia en el libro; o lo mandaba a un cómplice. La diferencia quedaba «a cargo de
  quien entregó».
- **Dónde:** `app/ledger/actions/entregar_caja.ts` no comprobaba quién era el actor.
- **Arreglo:** en `origen = reentrega`, el actor debe ser quien abrió o cerró el turno, o el cajero de la
  caja; otro usuario solo con `cajas.ver_custodia` (quien ve la custodia de todos). Si no: 403
  `turno_de_otra_persona`. La entrega al cerrar (`origen = cierre`) no cambia.
- **Prueba:** `tests/ledger/seguridad_cajas.spec.ts` › DINERO-3 (falla sin el arreglo); la de
  `tests/ledger/custodia.spec.ts` sigue pasando (reentrega de quien cerró).

### DINERO-4 · Pasarela falsa en producción

- **Ruta de ataque:** en una instalación con `NODE_ENV=production` y `PASARELA_PROVEEDOR=falsa` (así se
  documenta el laboratorio en `infra/docker-compose.yml`), cualquiera con el enlace de un cobro
  (`/api/v1/pasarela/falsa/<id>`) lo marca pagado sin pagar: se registra el pago y el servicio se reactiva.
  Sin `PASARELA_FALSA_SECRETO`, el webhook se firma con `secreto-de-la-pasarela-falsa-solo-laboratorio`,
  que está en el repositorio. Las cuentas de pasarela ya bloquean `falsa` en producción
  (`cuentas_config.ts`); el respaldo del entorno no.
- **Hecho:** aviso en el log al arrancar (`avisoPasarelaFalsaEnProduccion`, `app/billing/arranque_pasarelas.ts`;
  prueba M4).
- **Arreglo (segunda ronda, rama `agente/a3-seguridad-2`; recomendación aprobada por el PM):** con
  `NODE_ENV=production` la pasarela falsa solo se enciende con `PASARELA_FALSA_PERMITIR_PRODUCCION=si` **y**
  un `PASARELA_FALSA_SECRETO` propio de 32 caracteres o más que no sea uno de los del repositorio
  (`motivoPasarelaFalsaApagada`, `app/billing/pasarelas/pasarela.ts`). Si falta algo la API arranca igual y
  la falsa queda apagada: crear un cobro, la página y `/pagar` responden 503 `pasarela_no_configurada` con
  el motivo (qué variable falta), el portal no ofrece el botón y la conciliación diaria la salta. Queda un
  aviso en el log al arrancar (encendida o apagada) y, para la salud, el componente `pasarela_falsa`
  (`degradado`) en `componenteSaludPasarelaFalsa` (`app/billing/arranque_pasarelas.ts`); A6 lo agrega a
  `saludSistema` (pedido en `.claude/integration/a3.md`). Aplica también a una cuenta `falsa` anterior. Fuera
  de producción no cambia nada. Documentado en `apps/api/.env.example` y en `app/billing/README.md`.
- **Instalación existente:** una de producción con la pasarela real no cambia. Un laboratorio con la imagen
  de producción y `PASARELA_PROVEEDOR=falsa` queda con la falsa apagada (503) hasta poner las dos variables;
  `infra/docker-compose.yml` todavía no pasa `PASARELA_FALSA_PERMITIR_PRODUCCION` al contenedor (pendiente A6).
- **Prueba:** `tests/billing/seguridad_dinero.spec.ts` › DINERO-4 (reglas del motivo; y 503 con el motivo,
  cobro sin pagar, conciliación vacía, aviso en la salud y, con las dos variables, el pago entra). Falla sin el
  arreglo: el cobro se pagaba.

### DINERO-5 · Triggers del libro desactivables por el usuario de la aplicación (pendiente, A6)

Las 113 tablas de `ledger` y `audit` son del usuario `argosisp`, el mismo que usa la API. Los triggers
impiden `UPDATE`/`DELETE` desde cualquier camino de la API (verificado: ningún código los toca y V1 lo
vigila), pero un dueño puede `ALTER TABLE … DISABLE TRIGGER` o `TRUNCATE` una partición: bastaría una
inyección SQL. Recomendación para A6 (infra): migrar con un rol dueño y correr la API con otro rol sin
`UPDATE, DELETE, TRUNCATE` sobre `ledger.*` y `audit.*` (salvo los catálogos de V1), como pide el brief
(«Trigger en base de datos y REVOKE»).

### DINERO-6 · TRUNCATE de particiones de audit (pendiente, A1/A6)

`audit.acciones_*`, `audit.cambios_*` y `audit.red_*` tienen trigger de `UPDATE`/`DELETE` pero no de
`TRUNCATE`. Si la retención de particiones no las trunca a propósito, agregar el trigger; si sí, que lo
haga solo el rol dueño (DINERO-5).

### DINERO-7 · Cabeceras globales (pendiente, A1)

`nosniff` se pone ruta por ruta (M3 completó las de A3). Recomendación para A1: un middleware global con
`X-Content-Type-Options: nosniff` y `Referrer-Policy` en todas las respuestas de la API.

### Mejoras

- **M1 · Moneda del webhook:** `NotificacionPasarela.moneda` (Recurrente la toma de `currency`, o
  `refund.currency` en un reembolso). `ProcesarWebhookPasarela` no aplica un pago o reembolso en otra
  moneda que GTQ, aunque el número coincida (`ignorado: moneda_distinta`, aviso en el log, la conciliación
  lo reporta). Sin moneda en el aviso, igual que antes. Prueba M1.
- **M2 · XML de la FEL:** `escaparXml` (`app/fiscal/fel/xml_gt.ts`) quita controles C0 (salvo tab, salto
  y retorno), sustitutos sueltos y U+FFFE/U+FFFF; sigue escapando `& < > " '`. Prueba M2.
- **M3 · nosniff:** PDF de la factura (`start/routes/billing.ts`), XML y PDF del DTE
  (`start/routes/fiscal.ts`), reportes (`app/billing/reportes/http.ts`) y libros legales
  (`app/fiscal/libros_http.ts`). Prueba M3 (PDF de factura y CSV de cartera).
- **M4:** ver DINERO-4.

### Verificación automática

- **V1** (`tests/ledger/seguridad_cajas.spec.ts` › «libro inmutable»): recorre `pg_class` y falla si una
  tabla de `ledger` que no sea catálogo (`CATALOGOS_LEDGER`) no tiene triggers `BEFORE UPDATE`, `DELETE`
  y `TRUNCATE`, o si una de `audit` no tiene `UPDATE` y `DELETE`; además comprueba que un `UPDATE` sobre
  `ledger.asientos` se rechaza. Corre en CI con el resto de la suite: una tabla nueva del libro sin
  trigger rompe el build.

## Lo que se revisó y está bien

- Firma de Recurrente (Svix) y de la falsa con `timingSafeEqual`, ventana de 5 min, id de evento único
  con `ON CONFLICT DO NOTHING` (dos webhooks a la vez: el segundo espera y responde `duplicado`), cobro
  solo de la cuenta que firmó, monto exacto contra el cobro, reembolso idempotente por id de reembolso,
  contracargo sin acción automática.
- Dinero siempre con `decimal.js` y strings; `dinero()` no admite negativos ni más de 2 decimales y las
  acciones rechazan 0.
- Idempotencia por actor (o sesión/IP en el portal), huella con ruta y cuerpo, reserva con latido.
- Acciones de dinero de contabilidad (anular, reasignar, devolver saldo, castigar, notas de crédito) no
  están en el rol `cajero`; `RegistrarAsiento` exige `exigirAccesoEmpresa` en todo asiento.
- FEL: credenciales cifradas, solo usuario visible, nunca en `dte_intentos`; todas las rutas de DTE y
  configuración pasan por el acceso a la empresa.
- Adjuntos: tipo por firma, nombre `uuid`, alcance antes de leer, `nosniff` y `no-store`.

## Recomendaciones pendientes

1. DINERO-4: exigir una variable explícita para la pasarela falsa en producción (decisión del PM).
2. DINERO-5: rol de la API sin `UPDATE/DELETE/TRUNCATE` en `ledger.*` y `audit.*` (A6).
3. DINERO-6 y DINERO-7 (A1/A6).
4. Débito automático (D1), cuando se implemente: guardar solo el token del proveedor cifrado con
   `#shared/cifrado`, nunca PAN ni CVV; devolver solo `marca` y `ultimos4`; el token fuera de
   `audit.acciones` (`***`) y de los eventos (el catálogo ya lo dice).
5. Límite de peticiones en las rutas públicas de webhook (`/pasarela/webhook/*`): la firma es barata de
   verificar, pero un límite por IP (`#core/limite_ventana`) evita ruido en la base (`pasarela_eventos`
   solo guarda los firmados, así que hoy no crece).
