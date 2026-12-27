# Decisiones del PM sobre el diseño (21 nov 2026)

Respuestas del PM a las 31 preguntas de los diseños de reportes y contabilidad (1–12), operación (13–26) y red (27–31). Son reglas para el código: lo «configurable» se construye como ajuste con ese valor de fábrica.
1. Menú: Finanzas agrupa Panel, Libro, Cierres, Impuestos, Compras, Cartera, Bancos, Cajas; Reportes aparte.
2. Inicio por rol, configurable (dueño/admin: panel financiero; demás: Día a día; cambiable por rol y usuario).
3. Ingreso mensual recurrente CON IVA (activos + limitados, resta descuentos y precio temporal).
4. Baja = retirado o suspendido > 60 días (configurable); si reactiva deja de contar.
5. Ganancia/ingreso por zona, plan y router: más adelante (nada por ahora).
6. Envíos programados: usuarios con permiso + correos externos de lista aprobada por admin, solo reportes contables sin datos personales.
7. PDF: todos los reportes (Excel y PDF con logo, empresa, filtros y fecha).
8. Gestiones de cobro: viven en Argos (prueba para castigo); Iris las anota solas (llamadas/visitas).
9. Teléfono finanzas: consulta + aprobar (castigos, cobros de equipo, promesas pendientes) con confirmación; reabrir mes y cierres solo escritorio.
10. Asiento manual: botón visible con permiso (contabilidad); ajuste opcional de aprobación por segundo usuario.
11. Lenguaje: sencillo, término técnico en ayuda «?» y en columna exportada.
12. Límite pequeño contribuyente: aviso en panel del dueño al 80 % y 95 % (configurable).
13. Comprobantes en una sola pantalla (lista + foto + decisión; pasa al siguiente).
14. Comprobante con menos dinero: abono a facturas más viejas y aviso de cuánto falta; ajuste por plantilla para rechazar.
15. Cajero puede dar reconexión temporal: mismas reglas y cupo que Iris; permiso propio (cajero y soporte de fábrica).
16. Pausa sin cobro: de fábrica sigue facturando; «pausa sin cobro» con permiso, motivo y tope 90 días (configurable), reactivación automática.
17. Retiro: de fábrica crea orden de retiro en Iris y equipo «por recuperar»; casilla para omitir si ya se entregó; ajuste global.
18. Plan temporal: dentro de «Cambiar plan» Y ADEMÁS promociones por cliente/servicio (ej. gamers): duplicar velocidad del plan por días, o en horas específicas de cada día, durante un periodo. NUEVO: diseñar y construir «Promociones de velocidad» (multiplicador o plan destino, por días o franja horaria diaria, con fecha de inicio y fin; aplica por CoA sin cortar la sesión).
19. Código de corte: 15 min de fábrica, configurable 5–60.
20. Impresión por caja: ticket 80 mm para recibos, carta para facturas; cada caja recuerda.
21. Facturas de meses pasados: los días de gracia antes del corte los escribe quien emite (campo al emitir).
22. Login: botones Iris/Horus solo si están conectados; recuperar contraseña por correo (enlace de un solo uso), el admin lo puede apagar.
23. Bancos de origen: catálogo único del sistema; admin agrega; cada empresa oculta los que no usa.
24. Importar Mikrowisp: pantalla con pasos, vista previa, cuadre y bitácora de corridas; solo admin.
25. Bitácora: nombre técnico siempre visible debajo del texto en español.
26. Plantillas de WhatsApp: solo en Iris; Argos muestra estado, vista previa y enlace. Correo y Telegram en Argos.
27. Uso del router (CPU, memoria, clientes 24 h): lo mide Horus; Argos muestra el enlace (no guarda historial propio).
28. Buscar quién tenía una IP en fecha pasada: sí, por IP + fecha/hora; permiso propio, consulta auditada; retención 2 años configurable.
29. Menú Red: Routers, Planes, Direcciones IP, Red de acceso y Conectados ahora.
30. IP pública: ambas — adicional cobrado (precio en catálogo; se libera al quitar o retirar) y también incluida en algunos planes empresariales.
31. Caídas repetidas: alerta en Argos Y ticket en Iris (uno por servicio mientras siga abierto; umbral 3 en 60 min configurable). Si es una falla general o corte (muchos servicios del mismo router, OLT, PON o zona a la vez), se abre UN ticket general en Iris que agrupa a los afectados, para que técnicos y atención al cliente sepan qué pasa; no un ticket por servicio.
32. GenieACS va en un servidor aparte. Regla principal del PM: el crecimiento es horizontal (CLAUDE.md §14).
33. Historial de quién tenía cada IP: la retención la controla Horus. Argos no purga ni archiva por su cuenta; su búsqueda cubre sus propias sesiones (retención configurable) y para lo histórico remite a Horus.
34. Promociones de velocidad en routers con control por plan (PCQ o árbol): se aplican moviendo al servicio al plan destino mientras dura la promoción (días o franja) y regresándolo al terminar; con multiplicador exigen plan destino.
35. Conectar router: «Por código» viene preseleccionado para identificar a los clientes en la página de corte (como el diseño).

## Aclaraciones al diseñar lo pendiente del backend (23 nov 2026)

Sin cambiar ninguna decisión; así quedaron en los tableros y lo que falta confirmar.

- **16:** la ventana «Suspender» ya no ofrece «Seguir facturando»: la suspensión siempre factura y la pausa sin cobro es su propia acción, con permiso, motivo y tope.
- **21:** los días de gracia antes del corte son un campo de «Emitir por periodo», no un ajuste de Configuración.
- **31:** los textos de caídas repetidas dicen 3 caídas en 60 minutos (el valor de fábrica del backend); antes decían 5 en 30.
- **Por confirmar con el PM:**
  - Promociones de velocidad como pestaña de Red › Planes (el menú Red de la decisión 29 no cambia).
  - Las promociones «programadas» y «terminadas» se calculan con sus fechas; la API solo filtra por `activa` o `cancelada`.
  - El detalle de una falla general muestra código, cliente y conexión de cada afectado; la API de afectados hoy solo da los ids.
  - Argos no guarda el número del ticket general de Iris: el botón abre Iris por el número de la falla.
  - «Técnicos de Iris» vive en Inventario; podría ir en Configuración › Integraciones.
  - El visor de reportes programa en Excel o PDF; la API también acepta CSV.


## Respuestas del PM a los pendientes del backend (23 nov 2026)

- Diseños de «Pendientes del backend» aprobados tal como están en los tableros.
- Promociones de velocidad: pestaña dentro de Red › Planes (no entrada propia en el menú).
- Días de gracia (decisión 21): campo al emitir facturas de meses pasados, no ajuste fijo de cobro.

## SmartOLT y ACS (aprobado por el PM el 25 nov 2026)

Tableros de la página «Pendientes del backend» (generador `generadores/pend_olt_acs.py`), según el contrato `contratos/equipos-olt-acs.md`. Todos en claro y oscuro, escritorio y teléfono. Partimos de las decisiones ya tomadas por el PM: SmartOLT y ACS son independientes (una empresa puede tener uno, otro, los dos o ninguno); SmartOLT admite varias instancias (subdominios), una puede ser compartida y solo la administra quien tiene acceso a todas las empresas; cada instancia trae varias OLT que se ligan a las OLT de la red de Argos; un ACS por empresa; Wi-Fi y PPPoE de la ONU solo con ACS; las credenciales nunca se ven (`***` con «Cambiar»).

- `PendSmartoltLista` (+ `PendSmartoltMovil`): Configuración › Integraciones › SmartOLT. Lista con subdominio, empresa o «Compartida», estado (probada, falla, sin probar, más «Apagada»), número de OLT y última prueba; «Agregar instancia»; vacía; error con «Reintentar» sin números inventados.
- `PendSmartoltDetalle`: datos, token `***`, «Probar conexión» (también trae las OLT), «Sincronizar OLT», encender o apagar, empresas que la usan, eliminar; sus OLT con selector para ligar cada una a una OLT de Argos (las ya ligadas o de otra empresa salen deshabilitadas con el motivo). Vista de solo lectura para una instancia compartida sin acceso global.
- `PendSmartoltForm` (+ móvil): formulario en página (más de 3 campos): nombre, subdominio, token, una empresa o compartida, nota, encender al guardar; errores 409 (subdominio repetido, otra persona editó) y 403 (compartida sin acceso global).
- `PendAcs` (+ móvil): ACS de la empresa activa: probado, falla, apagado, sin configurar y edición en página (URL, usuario, clave `***`, CA, PPPoE por ACS). Siempre el aviso «Sin ACS no se configuran Wi-Fi ni PPPoE de la ONU».
- `PendEquipoServicio` (+ móvil): ficha del servicio › Equipo: cuenta y OLT de SmartOLT que usa el servicio, Wi-Fi y PPPoE por ACS, y qué pasa si no hay ACS, si la OLT no está ligada (se busca la serie en las cuentas de la empresa) o si SmartOLT no responde (el ACS sigue mostrándose).

Respuestas del PM (25 nov 2026):
1. **Empresas de una instancia:** una empresa o compartida con todas, como en el tablero.
2. **Nota:** el campo «Nota» del formulario se mantiene (columna nueva `nota` en la instancia).
3. Tableros aprobados tal como están para construirlos.

## Contabilidad (pendiente de aprobación del PM)

Propuesta del 26 nov 2026. Nada de esto es regla todavía. Análisis completo, errores encontrados y plan por lotes: `.claude/integration/contratos/plan-contabilidad.md`. Tableros: `PlanContaInicio`, `PlanContaConciliar`, `PlanClienteFiscal`, `PlanIndicadorAyuda` y sus versiones de teléfono (generador `generadores/conta_plan.py`). Imágenes: `capturas/contabilidad/propuesta/`; el panel de hoy, en `capturas/contabilidad/antes/`.

Lo que se propone:

- **Inicio de contabilidad:** «Qué toca hoy» (tareas con contador y un botón), «Pasos del mes» (facturar, cobrar y cerrar cajas, compras y gastos, conciliar, revisar, declarar, cerrar), «Crear» y cuatro indicadores.
- **Menú Finanzas en 7 entradas:** Inicio, Ventas y cobros, Compras y pagos, Bancos y cajas, Impuestos, Cierre y libro, Panel del dueño. Cambia la decisión 1.
- **«Nueva factura» a la vista** en la ficha del cliente, en Facturas y en la ficha del servicio (hoy es «Cargo único» dentro de «Más»).
- **Tipo de impuesto del cliente:** Normal, Agente retenedor de IVA, Exento y «me retiene ISR». La factura y el cobro se comportan según el tipo.
- **Conciliación guiada:** cuatro pasos, parejas seguras que se aceptan juntas, diferencia explicada en el mismo paso y cuatro salidas para lo que no tiene pareja.
- **Indicador con ayuda:** nombre en simple, «?» con qué es, cómo se calcula, qué hacer y nombre contable. Amplía la decisión 11.
- **Palabras:** «Dinero en camino al banco» (fondos en tránsito), «Gasto sin factura» (egreso), «Gastos pagados por adelantado» (diferidos), «Te deben» y «Debes a proveedores».

Por decidir (cada una con su recomendación en el plan, §8):

1. Menú Finanzas en 7 entradas con Inicio primero.
2. «Cargo único» pasa a «Nueva factura».
3. Tipos de impuesto del cliente.
4. «Exento» apagado hasta tener la frase de exención del contador.
5. Efectivo entregado al cerrar la caja a nombre de quien lo recibe.
6. Tope de diferencia al conciliar.
7. Una sola puerta para gastos.
8. Anular depósito, devolver saldo a favor y anticipo a proveedor.
9. Gastos que se repiten cada mes.
10. Aprobación de compras y pagos a proveedores.
11. Subcuentas de gasto e ingreso creadas por contabilidad.
12. Conciliación en el teléfono (amplía la decisión 9).
13. Revisión de los textos de ayuda por el contador.
14. Pasos del mes automáticos.


### Respuestas del PM (26 nov 2026)

- **Aprobado:** menú Finanzas en 7 entradas con «Inicio» primero (cambia la decisión 1).
- **Aprobado:** «Cargo único» pasa a llamarse «Nueva factura» y queda a la vista.
- **Aprobado:** tipos de impuesto del cliente: Normal, Agente retenedor de IVA y Exento, más la casilla «me retiene ISR». «Exento» queda apagado hasta tener la frase del contador.
- **Conciliación.** Texto del PM: «En la conciacion es segun lo que se configure, pero no se puede definir un tope? Ademas del tipo de cliente (retención de iva) se debe poder tambien tomar en cuenta en dicha conciación, ademas de otros». Queda así (plan §5.8, tableros `PlanConciliarConfig` y `PlanContaConciliar`):
  - la diferencia aceptable se configura por empresa: tope por línea y por día, y quién aprueba por encima;
  - la conciliación entiende las retenciones: con un cliente agente retenedor de IVA o que retiene ISR, el depósito esperado es el total menos la retención, y esa parte va a la cuenta de retención, no a «diferencia»;
  - cada diferencia conocida es un motivo configurable con su cuenta y su límite: comisión del banco, comisión de pasarela o agente, redondeo, faltante de depósito y «otra razón».
- **Cajas.** Texto del PM: «Debe existir 2 tipos de cajas 1 para cobros y 1 para gastos(mejora esto, y analisa algo que se adapte y se eficiente, consiso y que el flujo de efectivo que se maneja no se pueda perder o dejar de tener el control)». Queda así (plan §5.7, tableros `PlanCajas` y `PlanCajasMovil`):
  - dos tipos de caja: **de cobros** (turno, cierre y entrega) y **de gastos o caja chica** (fondo fijo que se repone contra comprobantes);
  - entre la caja y el banco está la **custodia**: el efectivo siempre está a nombre de una persona;
  - el efectivo se mueve solo de cuatro formas: entrega, depósito, reposición y gasto, cada una con su número y su movimiento en el libro.
- **Preguntas 7 a 14:** quedan como se recomendaron. El gasto en efectivo sale de la caja chica.

Por decidir ahora (plan §8.2): N1 caja sin factura con dos tipos; N2 quitar el retiro del cajero; N3 plazo y tope de custodia; N4 quién recibe entregas; N5 reponer la caja chica desde la custodia; N6 retención sin constancia; N7 tope de diferencias de fábrica; N8 diferencia al recibir una entrega; N9 fondos fijos de fábrica.

### Respuestas del PM (26 nov 2026, segunda tanda): cajas y conciliación

- **Modelo de cajas aprobado:**
  - Hay dos tipos de caja: cobros y caja chica.
  - El efectivo recorre caja de cobros → custodia (quien recibe marca «Recibí») → banco.
  - La caja chica se repone solo por lo gastado.
  - La caja sin factura también se divide en dos: cobros sin factura y caja chica sin factura (N1).
  - El cajero ya no saca gastos de su caja de cobros (N2).
- **Montos de fábrica**, configurables por empresa:
  - fondo de cambio: Q 200 por caja de cobros;
  - caja chica: Q 2,000;
  - custodia: 1 día hábil y Q 5,000 por persona; si se pasa, solo avisa (N3);
  - diferencia al conciliar: Q 10 por línea y Q 50 por día (N7).
- **Sin tope por gasto en la caja chica.** El PM: «El tope de gastos no se puede definir, ya que no es algo que se sepa cuanto se puede gastar». El único límite es el saldo del fondo, y cada gasto lleva su comprobante (N9 ajustada).
- **Constancias (N6):** si el cliente retiene y aún no entrega la constancia, la factura queda pagada y la constancia «por recibir». Al cerrar el mes se avisa, y la constancia no se usa en la declaración hasta tenerla.
- **Reglas aprobadas:**
  - recibir una entrega tiene permiso propio; de fábrica lo tienen admin y contabilidad;
  - «lo deposito yo» está permitido y cada empresa lo puede apagar (N4);
  - la caja chica se repone desde la custodia o desde el banco (N5);
  - el faltante o sobrante al recibir queda a nombre de quien entregó, y Argos no lo descuenta de planilla (N8).

## Menú lateral, Ajustes y perfil (pendiente de aprobación del PM)

Propuesta del 26 nov 2026 al pedido del PM sobre el menú lateral cortado, el menú de Ajustes y el menú del perfil en el teléfono. Tableros `MenuLateral`, `AjustesEscritorio`, `AjustesMovil` y `PerfilDrawer`; imágenes en `imagenes/menu-ajustes/`; diagnóstico, auditoría y lotes en `plan-menu-ajustes.md`. **Nada de esto es regla hasta que el PM lo apruebe**, salvo el primer punto, que es un arreglo.

- **Menú lateral cortado (arreglo, no espera aprobación):** la isla del menú queda a 16 px de los cuatro bordes en cualquier alto de pantalla y «Ajustes» se ve entero.
- **Propuesto, por aprobar:**
  - «Ajustes» es una sola entrada fija abajo del menú. Ya no despliega su lista dentro del menú.
  - Ajustes se ordena en 8 grupos por tarea, y cada pantalla aparece una sola vez: Empresa y fiscal; Facturación y cobro; Clientes y portal; Red y equipos; Comunicación e integraciones; Usuarios y seguridad; Apariencia y reportes; Sistema.
  - Dentro de Ajustes hay una lista propia con todos los grupos y un solo buscador, que también encuentra por lo que hay dentro («correo», «NIT», «mora», «logo»). En el teléfono, esa lista es la pantalla de Ajustes y cada ajuste se abre a pantalla completa con «‹ Ajustes».
  - Lo que un usuario no puede abrir no aparece, y un grupo sin nada permitido tampoco.
  - En la computadora, «Ajustes» abre la última pantalla usada; desaparece la página de tarjetas.
  - Todo se llama «Ajustes» (hoy el menú dice «Ajustes» y la pantalla «Configuración»).
  - En el teléfono, el círculo de la cuenta abre un panel desde abajo (drawer) con la cuenta, la empresa activa, el tema, Mi cuenta, Ayuda, Qué cambió y Cerrar sesión. El menú «Más» sigue a pantalla completa y lleva arriba una fila de la cuenta que abre ese mismo panel.
- **Cambia respecto a lo aprobado el 21 nov:** en los tableros `OperConfig*`, la isla de la izquierda listaba secciones y sus pantallas iban en pestañas. Con esta propuesta la isla lista las pantallas por grupo y esas pestañas desaparecen (quedan las que dividen una misma pantalla).
- **Preguntas al PM:**
  1. ¿Aprueba los 8 grupos y los nombres nuevos («Datos de la empresa», «Régimen e impuestos», «Conceptos y adicionales», «Corte, caídas y retiro», «Canales de aviso», «Registro de fallos»)?
  2. ¿«Ajustes» en todas partes en lugar de «Configuración»?
  3. ¿Que «Ajustes» abra directo la última pantalla usada, sin la página de tarjetas?
  4. ¿El panel de la cuenta desde abajo y, además, la fila de la cuenta arriba de «Más»?
  5. ¿«Sistema» (salud, registro, almacenamiento, tareas) se queda dentro de Ajustes?

### Respuestas del PM (26 nov 2026): menú lateral, Ajustes y perfil

- **Aprobado:** los 8 grupos de Ajustes, con sus nombres: Empresa y fiscal · Facturación y cobro · Clientes y portal · Red y equipos · Comunicación e integraciones · Usuarios y seguridad · Apariencia y reportes · Sistema. «Sistema» queda dentro de Ajustes.
- **Nombre:** «Ajustes» en todas partes (menú, migas y títulos), en lugar de «Configuración».
- **Entrada en computadora:** «Ajustes» abre una **página de tarjetas** por grupo. No abre la última pantalla usada (el PM descartó esa opción).
  - La página de tarjetas es el índice: una tarjeta por grupo, con sus ajustes y el buscador arriba.
  - Dentro de cada ajuste se mantiene la lista de grupos a la izquierda.
- **Teléfono:** el menú de la cuenta es un panel que sube desde abajo (`UDrawer`). Arriba del menú «Más» hay además una fila de la cuenta que abre ese mismo panel.

### Respuestas del PM (29 nov 2026): cajas y efectivo

- **Tableros `PlanCajas` y `PlanCajasMovil` aprobados** para construirlos, sin «Tope por gasto» en la caja chica (decisión del 26 nov).
- **«Cerrar mi turno»** sigue el flujo de `PlanCajas`: el cierre de la caja de cobros termina en «paso 3 de 3: entregar», a nombre de quien recibe (o «Lo deposito yo» si la empresa lo permite). Reemplaza el último paso del cierre de `NuevoCierreCaja`.
- **Se preparan los tableros que faltan** de la caja sin factura y de las cajas (página «Cajas sin factura: propuesta», pendiente de aprobación): configuración de la caja sin factura, recibo no fiscal impreso, «Pagada · Recibo #N» en facturas, «Este cargo no se factura», reporte «Cobros en cajas sin factura», Ajustes › Cajas y «Nueva caja» con tipo y fondo.

## Cajas sin factura (aprobada por el PM, 30 nov 2026)

Propuesta del 29 nov 2026 para lo que el panel no pudo construir «sin tablero» (fila del 27 nov en `.claude/integration/a4.md`), aprobada por el PM el 30 nov 2026 con las 10 recomendaciones (abajo). Generador `generadores/cajas_b11.py`, página «Cajas sin factura: aprobada» de `canvas.json`, imágenes en `capturas/cajas-b11/`. Todo sale de la API que ya está en `main` (PR #331 y #350): `fiscal`, `usuarios` y `aviso_sin_factura` de la caja, `GET /pagos/:id/recibo`, `GET /recibos`, `Factura.no_fiscal` y `recibo_numero`, `facturable` en conceptos y en Nueva factura, `GET/PUT /cajas/ajustes`, `tipo` y `fondo_fijo` al crear una caja.

Lo que se propone:

- **Caja sin factura** (`B11CajaSinFactura`, `B11CajaSinFacturaMovil`): las cajas se listan en una pestaña nueva «Cajas» de Cajas y efectivo (para qué es, con o sin factura, a cargo de quién, quiénes la usan, fondo e impresión). Al abrir una caja, un panel lateral con «¿Esta caja da factura?» (Con factura / Sin factura), el aviso cuando la empresa tiene FEL obligatoria, cómo funciona en 4 líneas, «Quiénes pueden usarla» (todos con permiso de caja o solo estas personas) y la cajera. Al guardar como sin factura, una ventana corta lo confirma.
- **Cobrar en una caja sin factura:** aviso arriba («Esta caja no da factura… no va a la SAT») y, en la lista de lo que va a pagar, las facturas que no se pueden cobrar ahí salen apagadas con el porqué: «Ya se cobró una parte en una caja con factura» o «Ya está certificada en la SAT». **El pago mixto no puede pasar**: la pantalla no deja elegirlas y, si llegara a pasar, la API responde 422 `pago_mixto_fiscal`. Los cargos que no se facturan se cobran en cualquier caja.
- **Recibo de pago** (`B11Recibo`, `B11ReciboMovil`): ticket de 80 mm y hoja carta (cada caja recuerda su formato). Dice en grande «Recibo de pago N.º 128 · No es factura», la empresa, el cliente, la caja, quién cobró, qué pagó, el total y la forma de pago, y al pie «no sirve para el IVA; si necesita factura, pídala en una caja con factura antes de pagar». **Número por empresa**: sigue sin saltos en todas las cajas de la empresa. Un pago anulado deja su recibo con el sello «Anulado» y el número no se vuelve a usar.
- **«Pagada · Recibo #N»** (`B11FacturaRecibo`, `B11FacturaReciboMovil`): en la lista de facturas, la vista rápida y la factura. En «Número» dice «Sin factura SAT» o «No se factura», nunca «por certificar». En la factura, «Factura electrónica» explica que no se certifica, el pago enlaza a su recibo y «Imprimir» imprime el recibo. Si se anula el pago, la factura vuelve a «Pendiente» y lo dice («Recibo #122 anulado»).
- **«Este cargo no se factura»** (`B11CargoNoFacturable`, `B11NuevaFacturaSinFactura` y sus `*Movil`): en Ajustes › Conceptos y adicionales, la columna «¿Se factura?» y el interruptor en el concepto; apagado, la cuenta y el IVA dicen «No aplica». En Nueva factura, el interruptor sale encendido cuando el concepto no se factura (solo quien tiene `facturas.cargo_no_facturable` lo puede cambiar), el total va sin IVA y el botón dice «Guardar cargo». Si se mezclan conceptos, el 422 `cargo_mixto` se muestra arriba («No se guardó nada…») y en la línea que sobra.
- **Reporte «Cobros en cajas sin factura»** (`B11ReporteRecibos`, `B11ReporteRecibosMovil`): en Reportes › Ventas y cobros. Pestañas Todos / Caja sin factura / Cargos que no se facturan, periodo, caja y cliente; número, fecha, caja, cliente, qué pagó, por qué, monto y Vigente o Anulado (tachado y fuera de la suma). Aviso de que solo lo ve quien tiene `contabilidad.ver_cuentas_internas`. Detalle de un recibo en panel lateral con Carta y 80 mm.
- **Ajustes › Cajas y efectivo** (`B11AjustesCajas`, `B11AjustesCajasMovil`): entrada nueva en «Facturación y cobro», por empresa: fondo de cambio Q 200, fondo fijo de la caja chica Q 2,000 (dice «No hay tope por gasto»), plazo de custodia 1 día hábil, tope por persona Q 5,000 y «Lo deposito yo». El 409 de `version` se muestra arriba con «No se guardó nada».
- **Nueva caja** (`B11NuevaCaja`, `B11NuevaCajaMovil`): panel lateral con nombre, empresa, «¿Para qué es?» (Cobros / Caja chica), «¿Da factura?», fondo (el de la empresa o uno propio), cajero (cobros, opcional) o **encargado (caja chica, obligatorio)** y quiénes la usan. Avisa que el tipo, la empresa y el fondo no se cambian después (la API no los edita).
- **El efectivo siempre a nombre de una persona:** se repite en la lista de cajas, en la caja chica (encargado) y en la caja sin factura, que sigue el mismo camino: entrega, custodia y banco.

Por decidir (cada una con su recomendación):

1. **Dónde se administran las cajas.** Recomendación: la pestaña «Cajas» dentro de Cajas y efectivo, que reemplaza el panel «Cajas e impresión» de hoy.
2. **Cambiar «con o sin factura» con un turno abierto.** Hoy la API lo permite y un mismo turno podría quedar con cobros de los dos tipos. Recomendación: solo con el turno cerrado; se pide a A3 un 409 y el panel lo explica.
3. **Empresas que certifican al emitir.** Sus facturas ya están certificadas, así que una caja sin factura solo podría cobrar cargos que no se facturan. Recomendación: aceptarlo y decirlo en el aviso de la configuración de la caja de esas empresas.
4. **Nombre del documento.** Ya existe el «recibo de cobro» (comprobante de un pago con factura, p. ej. R-018822). Recomendación: el nuevo se llama «Recibo de pago N.º …» con «No es factura», y en el panel «Recibo #N»; el de hoy pasa a llamarse «Comprobante de cobro».
5. **Texto del aviso con FEL obligatoria.** La API manda «…su ingreso va a la cuenta interna». Recomendación: el texto simple del tablero («Lo que se cobre en esta caja no va a la SAT: el cliente recibe un recibo, no una factura»); se pide a A3 que lo cambie.
6. **Encargado de la caja chica obligatorio.** Hoy es opcional en `POST /cajas`. Recomendación: obligatorio, para que el efectivo siempre tenga dueño; en la caja de cobros sigue opcional porque responde quien abre el turno.
7. **Total del periodo en el reporte.** `GET /recibos` no trae la suma y el panel no inventa totales. Recomendación: pedir a A3 un resumen (total vigente, anulados y cantidad); mientras tanto, «Suma de lo mostrado».
8. **Qué se imprime en el recibo.** `Recibo` trae solo los números de las facturas; para escribir «Mensualidad noviembre 2026 · S-000412» el panel tendría que leer cada factura. Recomendación: pedir a A3 la descripción y el monto de cada factura dentro del recibo.
9. **Pie del recibo** («no sirve para el IVA; si necesita factura, pídala antes de pagar»). Recomendación: aprobarlo y que el contador lo revise.
10. **«Quiénes pueden usarla» al marcar una caja sin factura.** Recomendación: que se sugiera «Solo estas personas» con la cajera ya puesta.

### Respuestas del PM (30 nov 2026): cajas sin factura

El PM aprobó los tableros `B11*` y las 10 recomendaciones tal como se propusieron («Hazlo»):

1. Las cajas se administran en la pestaña «Cajas» de Cajas y efectivo, que reemplaza «Cajas e impresión».
2. «Con o sin factura» solo se cambia con el turno cerrado; la API responde 409 con un turno abierto.
3. En empresas que certifican al emitir, la caja sin factura solo cobra cargos que no se facturan, y el aviso de la caja lo dice.
4. El documento nuevo es «Recibo de pago N.º …» («No es factura»; en el panel «Recibo #N»); el de hoy pasa a «Comprobante de cobro».
5. El aviso con FEL obligatoria usa el texto simple del tablero.
6. La caja chica siempre tiene encargado (obligatorio en `POST /cajas` con `tipo` caja chica).
7. `GET /recibos` trae un resumen del periodo (total vigente, anulados y cantidad); el reporte lo muestra.
8. El recibo trae la descripción y el monto de cada factura que paga.
9. Pie del recibo aprobado; queda para revisión del contador.
10. Al marcar una caja sin factura se sugiere «Solo estas personas» con la cajera ya puesta.

## SmartOLT: traer configuración (v2, aprobada por el PM, 1 dic 2026)

**v2 (30 nov 2026).** El PM vio la v1 y dijo: «setup de SmartOLT semiaprobado, podemos mejorarlo aún más». La v2 se queda con las 6 recomendaciones de la v1 (abajo, «Por decidir»: VLAN nueva apagada por defecto, ligar conservando los datos de Argos, plan nuevo con precio obligatorio y limitada 1 Mbps / 512 kbps, empresa activa, ONU y servicios en etapa 2, entrada solo desde la cuenta y Red vacía) y se redibuja con el sistema visual aprobado (`auditoria-2026-11-30.md`): paleta viva (información en celeste), pestañas segmentadas, alertas con barra, un solo nivel de tarjeta (paneles grises sin borde dentro de la isla) y la regla de confirmación de 4 niveles. Mismo generador (`generadores/smartolt_importar.py`) y mismos tableros `PlanSmartoltImportar*`; imágenes nuevas en `capturas/smartolt-importar/v2/` (claro y oscuro, 1280 y 390). Las de la v1 quedan en `capturas/smartolt-importar/` para comparar.

Qué cambió frente a la v1:

- **Menos clics con «Usar lo recomendado».** El paso 1 («Comparar») termina con dos caminos: **Usar lo recomendado** (va directo al resumen con todas las sugerencias aplicadas; en la columna de pasos, Red y Planes salen como «Lo recomendado · cambiar») y **Revisar uno por uno** (pasos 2 y 3). Lo que necesita un dato tuyo no se inventa: el plan nuevo (pide precio) y las VLAN nuevas (escriben en el router) quedan en «Te falta decidir · opcional» dentro del resumen y, si no decides, se omiten. Con lo recomendado no se escribe en ningún router.
- **Comparación más clara.** Una fila por categoría (OLT, Puertos PON, VLAN, Zonas, Planes) con una barra de avance de colores (ya en Argos, nuevo en SmartOLT, distinto, no aplica), la frase simple («2 nuevas, 1 ya ligada, 1 distinta») y lo que hará lo recomendado en esa categoría. Abajo: lo que solo está en Argos (no se toca), los ocultos porque los omitiste siempre y las ONU (etapa 2).
- **Planes como tabla de emparejamiento.** Cada par de perfiles de SmartOLT (bajada · subida, con el preset que los usa) frente al plan de Argos, con la **confianza** a la vista: *Exacto* (misma velocidad), *Parecido* (hasta 5 %: «102.5 Mbps en SmartOLT · 100 en Argos») y *Sin pareja*. Para una velocidad sin plan, «Crear plan» con **precio sugerido** desde tus planes de velocidad parecida («Usar Q 450.00: como Fibra 100, Q 300, y Empresarial 200, Q 650»). El precio sigue siendo obligatorio: el campo queda vacío hasta que lo aceptas o lo escribes.
- **Antes y después por OLT.** El resumen tiene dos pestañas: «Qué cambia» (Se crea · Se liga · Se omite, en paneles) y «Cómo queda cada OLT» (Hoy en Argos → Al terminar, con lo nuevo marcado y cuántas ONU esperan la etapa 2).
- **El resumen es la confirmación** (nivel 1 de la regla: sale a otro sistema, pero la pantalla ya es el resumen, como en «Anular factura»): el botón dice el verbo y el número, «Traer 20 cambios». Sin ventana extra.
- **Guardar y retomar.** «Guardar y salir» en todos los pasos. En la cuenta aparece «Tienes una traída a medias · guardada ayer 17:40 por Ana Castillo · iba en Planes» con Retomar y Descartar. Al retomar se lee SmartOLT otra vez; si algo cambió, el paso 1 lo dice («Desde entonces SmartOLT tiene 1 OLT nueva») y las elecciones se conservan donde sigan valiendo.
- **Omitir esta vez u omitir siempre.** El «⋯» de cada fila: «Omitir esta vez» (se vuelve a sugerir) u «Omitir siempre» (no se vuelve a sugerir). En la cuenta, «Omitidos siempre (2) · volver a sugerir».
- **Deshacer lo creado en esta traída**, mientras nada se use. El resultado lo explica en dos paneles. **Se deshace:** lo creado (OLT, puertos, zonas, planes; una VLAN creada en un router se quita del router si ningún PPPoE la usa) y las ligaduras y perfiles, que se sueltan. **No se deshace:** lo que ya se usó (un plan, puerto u OLT con un servicio, una zona con un cliente), lo que ya estaba en Argos, la auditoría (queda que se trajo y que se deshizo) y nada en SmartOLT (nunca se escribió). Confirmación nivel 1 con resumen («Deshacer 18 cambios», botón rojo). En la cuenta, cada traída dice si aún se puede deshacer o por qué ya no («Ya no: Fibra 25 tiene 38 servicios»).
- **Etapa 2 al final**, sin construirla: «Siguiente paso · opcional · Etapa 2: ONU y servicios» con «Próximamente» y el número de ONU (sale de `onus_count` de los puertos, sin llamadas extra).
- **Teléfono:** un paso por pantalla completa, barra de progreso arriba y la acción fija abajo (paso 1: «Usar lo recomendado» y «Revisar uno por uno»; paso 4: «Traer 20 cambios» y «Guardar y salir»).
- Lenguaje: «Coincide / Solo en SmartOLT / Distinto» pasa a «Ya en Argos / Nueva / Distinta»; los 5 pasos son Comparar, Red, Planes, Revisar y Resultado.

Revisado contra la API de SmartOLT (`openapi.json` «SmartOLT API 1.0», leído otra vez el 30 nov 2026), para no prometer lo que no da:

- SmartOLT **no tiene fechas de cambio** ni «qué cambió desde»: el aviso al retomar lo calcula Argos comparando la lectura nueva con la guardada (huella por elemento).
- **No da precios** ni velocidad limitada: el precio sugerido sale de los planes de Argos, nunca de SmartOLT.
- Un perfil de velocidad tiene una sola velocidad y dirección (`speed`, `direction`, `type`); el par bajada · subida de cada plan sale de los presets de autorización (`applies.download_speed_name` / `upload_speed_name`). La API **no crea ni edita presets** (solo la web de SmartOLT).
- `get_authorization_presets` **filtra por las restricciones de zona y VLAN del token**: si el token está restringido, lo que queda fuera no se ve. El paso 1 debe decirlo cuando la cuenta tenga un token restringido (pedido 11).
- La lectura cuesta 3 + 3 llamadas por OLT (15 con 4 OLT) de las 1,000 por hora; retomar vuelve a leer. `get_olts` nunca como latido.
- En SmartOLT no se escribe nada (existen `add_zone`, `add_vlan`, `add_odb`, pero el asistente no los usa): por eso deshacer nunca toca SmartOLT.

Pedidos nuevos a la API (A6, con A1 para red de acceso y planes), además de los 6 de la v1:

7. **Recomendado y resumen por categoría:** la lectura (`GET …/instancias/:id/configuracion`) devuelve por elemento `recomendado { accion, destino_id?, motivo, requiere_dato? (precio, router) }` y por categoría `{ total, ya, nuevas, distintas, no_aplica, frase }`; en planes, `confianza (exacto | parecido | sin_pareja)`, `diferencia_pct` y `precio_sugerido { monto, desde_planes[] }`.
8. **Simular antes de traer:** `POST …/instancias/:id/traer/simular` (mismo cuerpo que `traer`, no guarda) → «Se crea / Se liga / Se omite», lo que falta decidir y la vista por OLT (hoy → al terminar, ONU que esperan). Así el panel no copia reglas.
9. **Borrador guardado:** `GET`, `PUT` (con `version`, 409) y `DELETE /integraciones/smartolt/instancias/:id/borrador` con `paso`, `elecciones[]`, `lectura_id`, `huella`, `guardado_por` y `guardado_en`. Uno por cuenta, en Postgres (nada en memoria; varias instancias de la API). Al retomar, la lectura nueva marca `cambio_desde_borrador` por elemento.
10. **Omitir siempre:** tabla `integraciones.smartolt_omitidos (instancia_id, tipo, smartolt_id, omitido_por, omitido_en)`; `POST` y `DELETE …/instancias/:id/omitidos`; la lectura los cuenta aparte (`ocultos`). Auditado (permiso `smartolt.traer_configuracion`).
11. **Token restringido:** la lectura avisa `token_restringido: true` cuando SmartOLT filtró presets por zona o VLAN, para mostrarlo en el paso 1.
12. **Deshacer:** `GET /integraciones/smartolt/instancias/:id/traidas` (historial), `POST …/traidas/:id/deshacer/simular` (por elemento `deshacible` y `motivo`: «plan con 38 servicios») y `POST …/traidas/:id/deshacer` con `Idempotency-Key`. Cada elemento pasa por su acción de dominio: eliminar solo sin historial (`contratos/eliminar.md`), desligar (`smartolt.vincular_olt` con `null`, `core.ids_externos`) y quitar del router una VLAN creada por la traída si ningún servidor PPPoE la usa (comando a RouterOS en `audit.red`). Lo que se empezó a usar mientras tanto se queda y la respuesta lo dice. Permiso nuevo `smartolt.deshacer_traida`; evento `red_acceso.cambiada` (accion `eliminada`) y `catalogo.cambiado` como ya existen.

### Preguntas nuevas de la v2 (cada una con su recomendación)

1. **¿Hasta cuándo se puede deshacer una traída?** Recomendación: sin plazo de días, mientras nada de lo creado se use y solo la última traída de esa cuenta (deshacer una vieja encima de otra más nueva confunde).
2. **Con «Usar lo recomendado», lo que pide un dato (precio del plan nuevo, router de la VLAN nueva), ¿bloquea o se omite?** Recomendación: no bloquea; queda en «Te falta decidir · opcional» del resumen y, si no se decide, se omite esta vez.
3. **Precio sugerido del plan nuevo: ¿botón «Usar Q 450.00» o ya escrito en el campo?** Recomendación: botón; el campo queda vacío y el precio sigue obligatorio, así nadie crea un plan con un precio que no miró.
4. **Traída a medias: ¿una por cuenta (la ve cualquiera con permiso) o una por persona?** Recomendación: una por cuenta, diciendo quién la guardó, para que dos personas no traigan lo mismo a la vez.

### v1 (base de la v2)


Pedido del PM (30 nov 2026): «lo de SmartOLT debería permitir copiar la configuración que ya tiene allí; por ejemplo, si no tengo OLTs en Argos o no coinciden, puedo elegir replicar la configuración de SmartOLT a Argos, con un setup paso a paso donde se elige qué sí y qué no se quiere replicar, además de los perfiles de velocidad también según los planes». Generador `generadores/smartolt_importar.py`, página «SmartOLT: traer configuración (pendiente de aprobación)» de `canvas.json`, imágenes en `capturas/smartolt-importar/` (claro y oscuro, 1280 y 390).

Lo que se propone (todo por cuenta de SmartOLT y empresa activa):

- **Por dónde se entra** (`PlanSmartoltImportarEntrada`, `PlanSmartoltImportarEntradaRed`): en la cuenta de SmartOLT (Ajustes › Integraciones), un aviso «2 OLT nuevas, 1 sin ligar, 8 puertos y 2 zonas de esta cuenta no están en Argos» con «Traer configuración»; y en Red › Red de acceso › OLT vacía, «Traer de SmartOLT» junto a «Agregar a mano» (sin cuenta de SmartOLT ese botón no aparece).
- **Asistente en página, 5 pasos** (escritorio: pasos a la izquierda con la lectura de SmartOLT y «Nada se borra»; teléfono: una pantalla por paso con la barra de progreso y la acción fija abajo, `PlanSmartoltImportarMovil`):
  1. **Ver qué hay** (`PlanSmartoltImportarVer`): cuenta y empresa arriba; cuatro contadores (Coinciden, Solo en SmartOLT, Distintos, Solo en Argos: «no se tocan») y pestañas OLT, Puertos PON, VLAN, Zonas y Velocidades con «En SmartOLT → En Argos → Estado» y la diferencia escrita («Modelo: ZTE C320 en SmartOLT · ZTE C300 en Argos»). Una OLT con la suscripción vencida en SmartOLT lo dice. Las ONU solo se cuentan («1,284 ONU: no se traen aquí»). Solo lectura. Error 403 y límite de SmartOLT (429, «se puede leer otra vez a las 10:00») sin números inventados.
  2. **Elegir qué traer** (`PlanSmartoltImportarElegir`): casilla por elemento y por grupo (OLT, cada OLT con sus puertos), «Sugerido» y «Quitar todo»; en cada fila «Ligar / Crear nueva / Omitir» y, al ligar, a qué elemento de Argos (sugerido resaltado). Lo que ya coincide queda marcado y apagado («nada que hacer»). Las VLAN piden **su router** (en Argos una VLAN vive en el router del PPPoE, no en la OLT): si ya está en el router se liga como «adoptada»; si no, se crea en el router con su interfaz y lo avisa en ámbar. Las VLAN de IPTV y gestión salen apagadas («Argos solo guarda las VLAN de internet»). Los puertos sin marco (`1/1`) se sugieren ligados al de Argos con marco (`0/1/1`).
  3. **Velocidades y planes** (`PlanSmartoltImportarPlanes`): cada plan de Argos con su perfil de bajada y de subida de SmartOLT sugerido por velocidad (hasta 5 % de diferencia: «100M» son 102.5 Mbps) y con qué perfil de autorización (preset) se autoriza la ONU en cada OLT («Residencial 100M · 2 de 3 OLT»; la que no tiene, usa su perfil por defecto). Un plan sin perfil parecido lo dice y se elige a mano o queda sin perfil. Pestaña «Velocidades sin plan»: «Crear plan» desde el perfil (nombre, **precio obligatorio** porque SmartOLT no lo tiene, velocidades del perfil y la limitada sugerida) o «Dejar sin plan». Los perfiles de IPTV no se ofrecen. «?» explica cómo se empareja.
  4. **Revisar y confirmar** (`PlanSmartoltImportarConfirmar`): tres columnas «Se crea en Argos», «Se liga» y «Se omite» con el porqué; aviso de lo único que se escribe en un equipo (la VLAN nueva en el MikroTik, sin cortar sesiones) y «Nada se borra. Ni en SmartOLT (no se escribe nada allí) ni en Argos». Botón «Traer configuración». Si algo cambió desde la lectura: 409 «No se guardó nada · Leer otra vez» y las elecciones se conservan donde sigan valiendo.
  5. **Resultado** (`PlanSmartoltImportarResultado`): en curso (sigue en segundo plano), con fallos (Hecho, Falló, Omitido; cada fallo con su causa y su arreglo: «Reintentar» o «Cambiar nombre»; «Reintentar lo que falló») y todo bien. Se puede repetir cuando se quiera: lo ya traído sale como «Coincide» y no se duplica.

Lo que dice la API real de SmartOLT (`openapi.json`, oct 2026) y Argos ya usa o no:

- Hoy Argos solo lee `get_olts` (nombre, hardware, IP) y las ONU; liga solas las OLT del mismo nombre al probar. Guarda el preset por OLT y plan (`integraciones.equipos_perfiles`).
- SmartOLT da además: puertos PON por OLT (`get_olt_pon_ports_details`: board, port, tipo, ONU), VLAN por OLT (`get_vlans`: número, descripción, `scope` internet/iptv/mgmt), zonas (`get_zones`), perfiles de velocidad (`get_speed_profiles`: nombre, kbps, `direction` upload/download, `type` internet/iptv) y presets de autorización por OLT (`get_authorization_presets`: VLAN, zona, nombres de los perfiles de subida y bajada). Los presets solo se editan en la web de SmartOLT. Límite: 1,000 llamadas por hora; `get_olts` nunca como latido.
- SmartOLT **no da** precios de plan ni velocidad limitada (por eso el precio se pide). Argos **no puede guardar**: VLAN sin router, VLAN de IPTV o gestión, el perfil de velocidad de SmartOLT de cada plan ni la marca de suscripción vencida (pedidos abajo).

### Pedidos a la API (A6, con A1 para red de acceso y planes)

1. `GET /integraciones/smartolt/instancias/:id/configuracion` (lectura comparada, permiso nuevo `smartolt.traer_configuracion`): lee `get_olts`, y por OLT `get_olt_pon_ports_details`, `get_vlans` y `get_authorization_presets`, más `get_zones` y `get_speed_profiles` (3 + 3 por OLT llamadas, solo a pedido, nunca en sondeo). Devuelve por elemento lo de SmartOLT y `argos { estado: coincide | solo_smartolt | distinto | solo_argos, id, diferencias[] }`, la sugerencia (ligar a cuál, crear, omitir y por qué), `lectura_id`, `huella`, `leido_en` y llamadas usadas. 403 y 429 (con `retry_after`) como `problem+json`, sin datos parciales.
2. `POST /integraciones/smartolt/instancias/:id/traer` con `lectura_id` + `huella`, `elementos[] { tipo (olt, puerto_pon, vlan, zona, plan_perfil, plan_nuevo), smartolt_id, accion (ligar, crear, omitir), destino_id?, router_id?, interfaz_padre?, plan? { nombre, precio, bajada_limitada_kbps, subida_limitada_kbps } }`, `empresa_id` y `Idempotency-Key` → `202 { traida_id }`; `GET /integraciones/smartolt/traidas/:id` (estado, `hecho[]`, `fallido[] { causa, reintentable, problema }`, `omitido[]`) y `POST …/traidas/:id/reintentar` (solo lo fallido). 409 `smartolt_cambio` si la huella ya no coincide. Cada elemento pasa por la acción de dominio que ya existe (`olts.crear`, puertos PON, `vlans.crear`, `red_acceso.adoptar`, `CrearZona`, `CrearPlan`, `smartolt.vincular_olt`, perfiles de la instancia), con su auditoría y su evento; un fallo no deshace lo demás.
3. Idempotencia por origen: `core.ids_externos` con `sistema = smartolt:<instancia_id>` y `entidad_tipo` olt, puerto_pon, vlan, zona y plan; repetir no duplica y lo ya traído sale como `coincide`.
4. Nueva tabla de perfiles de velocidad por plan e instancia (`perfil_bajada_id`, `perfil_subida_id`, con sus nombres y kbps al leer), para que al cambiar de plan Argos pueda cambiar los perfiles de la ONU (`update_onu_speed_profiles`). Hoy solo se guarda el preset por OLT y plan.
5. `listarOlts` debe traer `subscription_expired` y guardarlo en `smartolt_olts`, para avisarlo en la cuenta y en el asistente.
6. Puertos: el identificador de Argos se arma con el marco que ya usa esa OLT (`0/1/3`) cuando SmartOLT lo da sin él (`1/3`); la comparación ignora el marco 0.

### Por decidir (cada una con su recomendación)

1. **VLAN que el router no tiene.** El asistente puede crearla en el MikroTik (sin cortar sesiones) o solo ligar las que ya existen. Recomendación: permitir crearla, pero apagada de fábrica, con el router y la interfaz elegidos a mano y el aviso en ámbar; Argos nunca la inventa.
2. **Algo distinto (otro nombre o modelo).** Recomendación: ligar y que Argos conserve sus datos; la diferencia se muestra, no se copia.
3. **Plan nuevo desde un perfil.** SmartOLT no tiene precio ni velocidad limitada. Recomendación: precio obligatorio en el asistente; limitada sugerida (la de tus planes de fibra, 1 Mbps / 512 kbps), editable; el plan vale para todos los routers de la empresa.
4. **Cuenta compartida entre empresas.** Recomendación: lo nuevo se crea en la empresa activa; solo quien tiene acceso a todas puede elegir «compartido».
5. **ONU y servicios.** Recomendación: no en este asistente; una segunda etapa aparte que empareje ONU con servicios por serie e id externo (son miles de filas).
6. **Dónde se entra.** Recomendación: botón y aviso en la cuenta de SmartOLT y en Red › OLT vacía; sin avisos automáticos (SmartOLT pide no consultar en sondeo: se ve al «Probar conexión»).
## Factura, servicio y empresa (aprobada por el PM, 30 nov 2026)

Propuesta del 30 nov 2026 a tres pedidos del PM: estados y acciones de la factura (4), «Nueva factura» y promesa desde el servicio (5) y la empresa en un solo lugar (2). Aprobado el 17 dic (ver arriba). Generador `generadores/factura_servicio_empresa.py`. Página «Factura, servicio y empresa: propuesta (pendiente de aprobación)» de `canvas.json`. Imágenes claras y oscuras, en 1280 y 390, en `capturas/factura-servicio-empresa/`.

Lo que se propone:

- **Dos estados en cada factura** (`PlanFacturaEstados`, `PlanFacturaEstadosMovil`).
  - Cada factura muestra dos etiquetas. **Cobro**: Pendiente, Vencida · N días, Abonada · falta Q…, Pagada, Pagada · Recibo #N, Acreditada · NC #N, Anulada, Castigada. **SAT**: Certificada, Se certifica al cobrar, Certificando…, Reintentando sola, Rechazada por la SAT, En contingencia, Anulación en proceso, Anulada en la SAT, No va a la SAT y Sin factura electrónica.
  - La etiqueta de la SAT se ve gris cuando todo está bien y solo se pinta cuando hay que hacer algo.
  - En la lista son dos columnas, con la pestaña nueva «SAT por resolver» y el filtro «SAT».
  - La vista rápida de una factura rechazada da el motivo de la SAT y dos pasos: «Corregir el NIT» y «Reintentar».
  - La tabla «Estados de una factura» dice, para el equipo, de qué campo de la API sale cada etiqueta (`estado`, `fel_estado`, `fel_accion`, `no_fiscal`, `fel_modo`).
- **Barra de acciones de la factura** (`PlanFacturaAcciones` y su `*Movil`).
  - Los botones dependen de cómo está la factura:
    - vencida y certificada: Cobrar Q…, Imprimir y Enviar;
    - pagada: Imprimir y Enviar;
    - rechazada: «Reintentar en la SAT», «Imprimir aviso» y el aviso con «Corregir NIT»;
    - pagada con recibo: Imprimir recibo y Enviar recibo;
    - anulada: solo Imprimir, con el motivo y quién la anuló.
  - «Más» agrupa Corregir (Nota de crédito, Sustituir), Documento (XML, historial, comprobante) y Cuidado (Anular factura).
  - Lo que no se puede hacer no sale en la barra. En «Más» y en la tarjeta «Qué se puede hacer y por qué» aparece gris, con el motivo («ya está pagada», «tiene un pago: usa Anular», «en la SAT hasta el 31 dic»).
  - Lo que el rol no permite no aparece: un cajero ve Cobrar, Imprimir y Enviar.
- **«Anular factura» guiado** (`PlanFacturaAnular` y su `*Movil`): panel lateral en 3 pasos.
  - **1. Motivo:** se elige de una lista y se explica. Si solo está mal el NIT o el nombre, el panel sugiere «Sustituir».
  - **2. El pago** (solo si tiene pagos): muestra el pago completo y a qué facturas fue. Hay tres salidas:
    - **dejarlo como saldo a favor del cliente** (recomendada: la caja no cambia y se aplica sola a su próxima factura);
    - **pasarlo a otra factura** del mismo cliente y empresa;
    - **devolver el dinero: anular el pago**. Avisa qué otras facturas vuelven a quedar pendientes y pide marcar «Entiendo».
  - **3. Revisar:** resumen de lo que pasará con el pago, la SAT, el libro, el servicio y el cliente. El botón rojo «Anular factura» es la confirmación. No hay ventana extra.
  - **Hecho:** cada parte con su estado. La SAT queda «esperando confirmación».
  - **Fuera del plazo de la SAT:** en el mismo flujo se hace una nota de crédito por el total («Anular con nota de crédito»).
  - **Ya no se puede** (fuera de la ventana de notas): se explica por qué y hay un botón «Pasar a contabilidad».
- **Barra del servicio** (`PlanServicioAcciones`, `PlanServicioAccionesMovil`).
  - Botones: **Cobrar Q…** (si debe; con el servicio suspendido dice «y reactivar»), **Nueva factura** y **Promesa de pago**. Sin nada vencido, la promesa se ve gris con «No tiene nada vencido».
  - **Nueva factura es la mensualidad del servicio.** Abre un panel lateral con los periodos (ya emitida, la que toca, futuros para adelantar), el desglose (plan, adicionales), el vencimiento, el corte y el saldo a favor que se aplica. El botón dice «Emitir diciembre · Q 325.00».
  - «Otro cargo» (el cargo suelto de hoy) queda en el pie del panel y en «Más».
  - La promesa es una ventana corta: qué cubre (todo lo vencido), fecha con atajos (3, 5 o 7 días) y el resultado de la simulación antes de confirmar.
  - «Más» agrupa Facturar (Otro cargo, Varios meses o adelantado, Pausa sin cobro), Servicio (Cambiar plan, Suspender, Limitar…) y Cuidado (Cambiar empresa, Retirar). «Cambiar plan» y «Suspender» dejan la barra: Cambiar plan sigue en la tarjeta Plan y precio.
  - Teléfono: barra con ⋯, Factura, Promesa y «Cobrar Q 250».
- **Empresa en un solo lugar** (`PlanEmpresaConfig`, `PlanEmpresaConfigMovil`).
  - En Ajustes, el grupo «Empresa y fiscal» tiene una sola entrada, **«Empresas»**. Cada empresa abre una página con su avance («Lista para facturar · 7 de 8» y «Completar lo que falta») y 8 secciones con su estado (✓, falta u opcional): Datos y marca, Contacto y cómo pagar, Régimen e impuestos, Frases de la factura, Establecimientos, Factura electrónica, Cuentas bancarias y Cajas y efectivo.
  - Cuentas bancarias y Cajas y efectivo pasan a ser secciones de la empresa: son por empresa. Lo que es de todas las empresas se queda en «Facturación y cobro»: plantillas, conceptos, reglas, bancos de origen y proveedores de cobro. El buscador de Ajustes sigue encontrando cada sección.
  - **Agente de retención del IVA:** interruptor en Régimen e impuestos. Explica lo que Argos hace solo:
    - agrega la frase tipo 2 «Agente de Retención del IVA»;
    - agrega «Retenciones de IVA» cada mes al calendario fiscal;
    - aplica desde la fecha de la resolución; lo emitido antes no cambia.
  - Al guardarlo, una ventana pide la fecha de la resolución («Desde») y el número de resolución, que es opcional. En «Frases de la factura», la tipo 2 sale con «Se agregó sola». Que los clientes le retengan IVA a la empresa no es una marca de la empresa: se marca en cada cliente.
  - **Empresa nueva:** asistente con los mismos 8 pasos y su avance (Atrás, «Lo completo después», «Guardar y seguir»). Lo hecho queda guardado y la empresa dice qué le falta.

Pedidos a la API (A3 billing/fiscal; A1 empresas):

1. **Acciones de la factura:** que `FacturaDetalle` traiga `acciones[]`, cada una con `permitida` y `motivo` (código y texto), más `anulable_hasta` (el plazo de la SAT) y `nota_hasta` (la ventana de notas). Así el panel no copia las reglas del backend.
2. **Anular con pagos en una sola operación:** `POST /facturas/:id/anular` acepta `pagos: { modo: 'saldo_a_favor' | 'otra_factura' | 'anular_pago', factura_destino_id? }`. Hace todo en una transacción y, con un DTE certificado fuera de plazo, emite la nota de crédito por el total. También `POST /facturas/:id/anular/simular`, que responde el plan del paso «Revisar» (qué pasa con cada pago y cada factura, el camino en la SAT y el servicio) sin cambiar nada. Errores 409 y 422 con su `type`. Hoy responde 409 `factura_con_pagos`. Permisos nuevos: `pagos.desaplicar` y `pagos.reasignar`.
3. **Desaplicar y reasignar pagos:** que una parte de un pago pase a saldo a favor (Anticipos) o a otra factura del mismo cliente y empresa, con su asiento y su evento (`pago.reasignado`, nuevo en el catálogo).
4. **Enviar la factura:** `POST /facturas/:id/enviar` (correo, y WhatsApp por Iris), que manda el PDF de la SAT, el aviso de cobro o el recibo según el caso, y un PDF único `GET /facturas/:id/pdf`.
5. **Lista de facturas:** filtro `sat` (`por_resolver`, `certificada`, `no_fiscal`…) y conteos por pestaña.
6. **Promesa desde el servicio:** ya existe (`POST /promesas`, `/promesas/simular`). Nueva factura del servicio: ya existe (`GET /servicios/:id/periodos-facturables`, `POST /servicios/:id/facturas-periodo`). No piden API nueva.
7. **Empresa:** `GET /empresas/:id/configuracion` con el estado de cada sección (completa, falta u opcional, y qué falta). Marca `agente_retencion_iva` con `vigente_desde` y `resolucion` (A3 ya la está agregando). La frase tipo 2 en `GET /fiscal/frases` con su origen (`agente_retencion`).

Preguntas para el PM (cada una con la recomendación):

1. **¿Dos etiquetas por factura (Cobro y SAT), con la de la SAT en gris cuando todo está bien?** Recomendación: sí. Se ve de un vistazo qué falta cobrar y qué falta arreglar en la SAT, sin llenar la lista de colores.
2. **Al anular una factura pagada, ¿qué opción viene marcada?** Recomendación: «Dejar como saldo a favor del cliente». No mueve efectivo, no descuadra la caja y el dinero se usa solo en la próxima factura.
3. **¿Quién puede elegir «Devolver el dinero: anular el pago»?** Recomendación: solo quien tiene el permiso de anular pagos (contabilidad y admin de fábrica). Un cajero no anula facturas.
4. **Si ya pasó el plazo de la SAT para anular, ¿se hace la nota de crédito en el mismo paso?** Recomendación: sí, con el botón «Anular con nota de crédito», sin mandar a otra pantalla.
5. **¿Agregamos «Enviar al cliente» (correo y WhatsApp) en la factura?** Recomendación: sí. Necesita API nueva (pedido 4).
6. **«Nueva factura» en el servicio = la mensualidad que toca, y «Otro cargo» aparte.** ¿De acuerdo con que «Cambiar plan» y «Suspender» pasen a «Más»? Recomendación: sí. Cambiar plan sigue en la tarjeta del plan.
7. **Empresa: ¿una página con secciones y avance, y el asistente solo para una empresa nueva?** Recomendación: sí. Cuentas bancarias y Cajas y efectivo entran a la empresa y salen de «Facturación y cobro».
8. **Agente de retención del IVA: ¿pedimos la fecha de la resolución y, opcional, su número?** Recomendación: fecha obligatoria (desde cuándo lleva la frase) y número opcional.

### Respuestas del PM (30 nov 2026): diseño aprobado como fuente de verdad

El PM: «diseño aprobado, guárdalo como fuente de verdad». Quedan aprobados, con todas las recomendaciones propuestas:

- **Auditoría del sistema visual** (`auditoria-2026-11-30.md`, tablero `AuditoriaTokens`): paleta viva de estados con celeste para información, pestañas segmentadas como único estilo, un solo nivel de tarjeta (también en tableros ya aprobados: fichas del cliente y del servicio, Ajustes, Cajas y efectivo), alertas con barra de color y la regla de confirmación de 4 niveles con sus 12 acciones; aprobar comprobantes en serie lleva una confirmación corta (Enter confirma).
- **Factura, servicio y empresa** (tableros `PlanFactura*`, `PlanServicioAcciones*`, `PlanEmpresaConfig*`): las 8 preguntas como se recomendaron: dos etiquetas (Cobro y SAT, la de SAT en gris cuando está bien); al anular una factura pagada viene marcado «Dejar como saldo a favor»; «Devolver el dinero: anular el pago» solo con permiso de anular pagos (contabilidad y admin); nota de crédito en el mismo paso si pasó el plazo de la SAT; «Enviar al cliente» por correo y WhatsApp; en el servicio «Nueva factura» es la mensualidad que toca, con «Otro cargo» aparte y Cambiar plan y Suspender en «Más»; Empresa en una página con secciones y avance, asistente solo para empresas nuevas, con Cuentas bancarias y Cajas y efectivo dentro; Agente de retención del IVA con fecha de resolución obligatoria y número opcional.

### Respuestas del PM (1 dic 2026): SmartOLT v2 aprobada

El PM aprobó la v2 («Hazlo») con las recomendaciones de la v1 y de la v2:
1. Deshacer sin plazo de días, mientras nada de lo creado se use, y solo la última traída de la cuenta.
2. Con «Usar lo recomendado», lo que pide un dato del usuario se omite y queda como opcional.
3. El precio sugerido va en un botón «Usar Q …»; el campo empieza vacío y el precio es obligatorio para crear el plan.
4. Una traída a medias por cuenta SmartOLT, mostrando quién la guardó.

## Importar de otros sistemas, tarjeta «Equipo» y antenas (aprobado por el PM el 3 dic 2026)

**Estado: aprobado por el PM el 3 dic 2026**, con las 11 preguntas tal como se recomendaron (respuestas al final). Propuesta de A4 dibujada con el sistema visual aprobado (paleta viva con ícono, texto y color; pestañas segmentadas dentro de la tarjeta; un solo nivel de tarjeta; confirmación de 4 niveles; formularios largos en página o panel lateral), la isla dinámica, el encabezado de dos cápsulas y la navegación-cápsula del teléfono.

- Generador: `generadores/pendientes_1203.py` (`python3 pendientes_1203.py`). Tableros en la página «Pendientes de aprobación · 3 dic» de `canvas.json` (escritorio a 1280 y teléfono a 390, interactivos, claro y oscuro con `{"tema":"osc"}`).
- Capturas: `capturas/pendientes-1203/` (49 imágenes, una por estado importante).
- La marca violeta «◆» en un tablero señala lo que necesita API que todavía no existe (lista abajo).

### 1 · Importar desde otro sistema (`/configuracion/importar`)

Contrato: `integration/contratos/importar-otros.md` (rama `agente/a6-importar-otros`, PR #377), con las 7 respuestas del PM.

- **`Pend1203ImportarConexion`**: pasos a la izquierda (Origen, Conexión, Vista previa, Importar, Resultado) y una sola tarjeta con «1 · Origen» (Mikrowisp, SmartISP, WispHub) y «2 · Conexión». Mikrowisp y SmartISP suben el volcado (en SmartISP se avisa que las claves PPPoE vienen cifradas y salen del router). WispHub: URL, clave de API (guardada, nunca se vuelve a mostrar), «Probar» con su resultado (conectado con servicios y tiempo, 401, 403 con el permiso de WispHub que falta), el texto de ayuda de la respuesta 7, «Traer facturas desde», el CSV opcional de saldos a favor y las redes (usar las de Argos, recomendado, o inferir /24). A la izquierda, «Antes de importar: agrega tus routers», el orden del PM.
- **`Pend1203ImportarRevisar`**: la vista previa en seco con pestañas Resumen (por entidad, cuadre de saldos y el plan «Cortesía · <plan>»), Routers y claves PPPoE (un renglón por router: agregado, no agregado, no responde, sin permiso `sensitive`, con «N servicios quedarían sin clave PPPoE» y su acción: agregar router, leer otra vez o revisar conexión), Mismo DPI o NIT, Saldos a favor (filas que no se usan) y Diferencias. **Nunca ofrece cambiar el modo del router**: solo dice que la importación no lo cambia. «Importar» está deshabilitado mientras haya routers sin clave, salvo que se marque «Importar igual: N servicios con clave PPPoE nueva». Confirmación de nivel 1 con resumen.
- **`Pend1203ImportarProgreso`**: las fases con su avance y la isla dinámica «Importando de WispHub · Servicios 412 de 1,318», que sigue en cualquier pantalla; «Listo · Ver resultado»; «Se detuvo: … nada se guardó · Reintentar»; y con cambios sin guardar a la vez, el proceso queda como un punto con su avance.
- **`Pend1203ImportarResultado`**: claves tomadas del router, de WispHub, nuevas (`claves_nuevas`) y por fijar; la lista de claves nuevas con cómo llega la clave al equipo (por el ACS o en visita) y las claves por router.
- **`Pend1203ImportarMovil`**: un paso por pantalla, la acción en cápsula y el avance en la isla.

### 2 · Tarjeta «Equipo» en la ficha del servicio

Contrato: `integration/contratos/equipos-olt-acs.md` §10 (TR-069 de SmartOLT) y las respuestas del PM del 3 dic. Reemplaza el dibujo de `PendEquipoServicio`, que tenía tarjetas dentro de tarjetas.

- **`Pend1203Equipo`**: una tira con el modelo, «Genérica» si SmartOLT no reconoce el modelo, la fuente (TR-069 de SmartOLT, GenieACS o SmartOLT básico), el estado y la señal, y las capacidades (Wi-Fi y bandas, puertos LAN, CATV, teléfono; tachadas si no tiene o no se sabe). Debajo, Wi-Fi con un panel por banda (SSID, canal, ancho, seguridad, encendida, «leído hace…», aviso de cambio pendiente, «Cambiar nombre o clave») y «Leer en vivo»; Problemas con ícono, texto y color; Últimas 24 h (porcentaje en línea, caídas, línea del día y lista); «Ver equipos conectados». Acciones: «Leer ahora», «Abrir en SmartOLT» y «Más acciones» (Volver a aplicar configuración, Reiniciar, Cambiar usuario y clave de la ONU, Restaurar de fábrica). Estados: ONU genérica sin Wi-Fi, SmartOLT básico, GenieACS (sin historial de 24 h), fuera de línea (cambiar Wi-Fi deshabilitado con su motivo), SmartOLT no responde (sin datos y «Reintentar»), rol soporte (restaurar y clave de la ONU deshabilitados: «Solo admin y técnico»).
- **`Pend1203EquipoAcciones`**: cambiar Wi-Fi (banda 2.4, 5 o las dos; reglas de SmartOLT a la vista; 422 en el campo; 429 con la hora en que se puede otra vez), reiniciar (nivel 1), volver a aplicar (nivel 1), restaurar de fábrica (nivel 3: motivo y escribir `S-000412`), usuario y clave de la ONU (dos campos) y equipos conectados en panel lateral (una lectura por minuto).
- **`Pend1203EquipoMovil`**: la misma tarjeta en el teléfono, «Cambiar Wi-Fi» en la cápsula y las demás acciones en una hoja inferior.

### 3 · Antenas y puntos de acceso (Red › Red de acceso)

Contrato: `integration/contratos/antenas.md` (rama `agente/a1-antenas`, PR #376).

- **`Pend1203PuntosAcceso`**: una lista con puertos PON y antenas lado a lado (Todos, Puertos PON, Antenas), con las mismas columnas para los dos: router, tipo, rango con su barra de ocupación (verde, ámbar desde 80 %, rojo desde 90 %; «Sin rango (bridge)» si no tiene), servicios y estado. El detalle a la derecha (rango, equipo, VLAN y servicios) tiene «Editar», «Mover a otro router» y «⋯» (Desactivar; Eliminar deshabilitado con su motivo cuando hay historial).
- **`Pend1203AntenaForm`**: el formulario en panel lateral (datos, equipo sin credenciales, ubicación, rango propio o bridge con las redes del router y su ocupación; una red de otro punto o pública se ve deshabilitada con su motivo). Al editar, el router no se cambia ahí y la isla muestra «N cambios sin guardar»; 409 por nombre repetido en el mismo campo.
- **`Pend1203AntenaMover`**: router nuevo; rango Automático (recomendado), Elegir una red o Llevar las redes de la antena; aviso de IP pública que «no detiene nada»; motivo. 422 «no caben» y 422 «red en uso» con «no se cambió nada» y la marca en la opción. Al aceptar, el panel se cierra y la isla muestra «Moviendo Sector Norte 5G a MK Sur · 37 de 120 clientes».
- **`Pend1203AntenaMovimiento`**: el resumen (movidos, no movidos con «Reintentar los fallidos», de ellos con «IP pública pendiente» y su lista, limpieza pendiente del router anterior), los servicios con su resultado y el historial de la antena (tramos por router, quién y por qué).
- **`Pend1203AntenasMovil`**: lista, ficha, mover a pantalla completa y avance en la isla.

### API que piden los tableros (marcas «◆»)

| Para | Dueño | Qué |
| --- | --- | --- |
| Importar desde el panel | A6 | `POST /importacion/corridas` (`origen`, `en_seco`, `desde`, `inferir_redes`, `aceptar_claves_nuevas`), `GET /importacion/corridas/:id` y `GET /importacion/corridas` (§7 del contrato). Para la isla: `fase` y `hechos`/`total` de la fase en curso; sin eso, barra indeterminada «Importando servicios…». Subir el volcado y el CSV de saldos al almacenamiento compartido. Reporte con `claves_routers[]`, `claves_nuevas[]`, los grupos con el mismo DPI o NIT y los errores del CSV |
| Posibles duplicados | A1 | Filtro en Clientes para los grupos con el mismo DPI o NIT que dejó una importación |
| Claves nuevas por el ACS en lote | A6 | Opcional (pregunta 3) |
| Tarjeta «Equipo» | A6 | En `DiagnosticoTr069`: `onu.modelo`, `onu.generica` y `capacidades { wifi, bandas[], puertos_lan, catv, telefono }`; `url_smartolt` de la ONU (Q7); `POST /servicios/:id/equipo/reaplicar` (`resync_config`, Q5); `POST /servicios/:id/equipo/clave-web` (`change_web_user_pass`, Q4) con su permiso |
| Antenas | A1 | Ya está en el contrato. Falta solo `GET /puntos-acceso/:id/movimientos` para llegar a un movimiento viejo desde el historial |

### Preguntas para el PM (respondidas el 10 dic 2026: las 5 como se recomendaron)

1. **¿Origen y conexión en una sola pantalla, y «Qué traer» dentro de la conexión?** Recomendación: sí. Lo único que se elige es la fecha de las facturas, el CSV de saldos y las redes, y caben juntos; así quedan 5 pasos en vez de 6.
2. **«Importar» deshabilitado si hay routers que dejarían servicios sin clave, salvo con la casilla «Importar igual».** Recomendación: sí, con la casilla siempre desmarcada de fábrica y solo para quien tiene `importacion.correr`. Es lo que hace la API (`--aceptar-claves-nuevas`).
3. **Claves nuevas: ¿un botón «Enviar por el ACS» para todas, o una por una desde cada servicio?** Recomendación: para empezar, la lista con su CSV y «Ver servicio». El envío en lote, después, cuando A6 tenga la acción (es la segunda opción del PM, después del router).
4. **Clientes con el mismo DPI o NIT: ¿quedan en un filtro «Posibles duplicados» de Clientes para unirlos a mano?** Recomendación: sí; la importación nunca los une sola (respuesta 3 del PM).
5. **Tarjeta «Equipo»: ¿«Cambiar usuario y clave de la ONU» (Q4) y «Volver a aplicar configuración» (Q5) entran ya?** Recomendación: sí, los dos en «Más acciones». La clave de la ONU solo para admin y técnico, con permiso propio (`servicios.cambiar_clave_onu`), sin guardarla en Argos. «Volver a aplicar» se destaca en Problemas cuando aparece «resync fallido».
6. **«Abrir en SmartOLT» (Q7):** Recomendación: sí, en la tira del equipo y en los errores, abre la ONU en la web de SmartOLT (firmware, prueba de velocidad y lo que la API no da).
7. **ONU genérica:** SmartOLT no dice qué tiene. Recomendación: mostrar «Genérica» en ámbar, las capacidades como «no se sabe» y el Wi-Fi deshabilitado con su motivo, nunca un Wi-Fi inventado.
8. **Restaurar de fábrica (Q6): ¿admin y técnico, con nivel 3?** Recomendación: sí, los dos roles, con motivo y escribir el código del servicio.
9. **Red de acceso: ¿la lista de puntos de acceso (PON y antenas juntos) pasa a ser la vista principal?** Recomendación: sí. La vista de hoy por OLT, puerto y VLAN (`RedAcceso`) queda como el detalle de un puerto PON (VLAN y servidor PPPoE), con las mismas columnas para los dos tipos de punto.
10. **«Mover a otro router»: ¿el panel con motivo cuenta como la confirmación de nivel 2, sin otra ventana?** Recomendación: sí. El panel ya trae el resumen, la consecuencia y el motivo; otra ventana sería un clic más.
11. **IP pública pendiente: ¿basta con el resumen del movimiento y el Registro de fallos, o también un contador en Red › Direcciones IP?** Recomendación: también el contador, con filtro a esos servicios, para no olvidarlos cuando se agregue una red pública.

### Respuestas del PM (3 dic 2026)

Texto del PM: «aprobado». Las 11 preguntas quedan como se recomendaron y los tableros `Pend1203*` se construyen tal como están:

1. Origen y conexión en una sola pantalla; 5 pasos.
2. «Importar» deshabilitado con routers que dejarían servicios sin clave, salvo la casilla «Importar igual» (desmarcada de fábrica, solo con `importacion.correr`).
3. Claves nuevas: lista con su CSV y «Ver servicio»; el envío en lote por el ACS, después.
4. Mismo DPI o NIT: filtro «Posibles duplicados» en Clientes; la importación nunca los une sola.
5. «Cambiar usuario y clave de la ONU» y «Volver a aplicar configuración» entran ya, en «Más acciones»; la clave de la ONU solo admin y técnico (`servicios.cambiar_clave_onu`), sin guardarla en Argos.
6. «Abrir en SmartOLT» en la tira del equipo y en los errores.
7. ONU genérica: «Genérica» en ámbar, capacidades «no se sabe», Wi-Fi deshabilitado con su motivo.
8. Restaurar de fábrica: admin y técnico, nivel 3 con motivo y código del servicio.
9. La lista de puntos de acceso (PON y antenas) es la vista principal de Red de acceso; la vista por OLT, puerto y VLAN queda como detalle del puerto PON.
10. «Mover a otro router»: el panel con motivo cuenta como la confirmación de nivel 2.
11. IP pública pendiente: también un contador con filtro en Red › Direcciones IP.

## Gestión del equipo integrada a la tarjeta «Equipo» (pendiente de aprobación, 3 dic 2026)

**Estado: pendiente de aprobación.** Respuesta del PM al ver la gestión vieja debajo de la tarjeta: «no es perderlo, es integrarlo de una buena manera». Propuesta de A4 sobre la del líder, con el sistema visual aprobado (un solo nivel de tarjeta, pestañas segmentadas dentro de la tarjeta, formularios largos en panel lateral, confirmación de 4 niveles, estados con ícono, texto y color, hoja inferior en el teléfono).

- Generador: `generadores/pendientes_1203.py` (tableros `Pend1203EquipoGestion` y `Pend1203EquipoGestionMovil`, claro y oscuro con `{"tema":"osc"}`; estados `pe` = `estado` | `config`, `cf` = `ok` | `sinolt` | `ninguna` | `sinacs`, `cm` = `comodato` | `recuperar` | `ninguno`, `mn` = `si`, `m` = `aprov` | `reap` | `desap` | `curso`, y en el teléfono `mh` = `si`).
- Capturas: `capturas/pendientes-1203/equipo-gestion-*`.

### Cómo queda

- **Una sola tarjeta.** La tira del equipo es común (modelo, fuente, estado, capacidades y, nuevo, la línea del comodato: «En comodato · Huawei EG8145V5 · serie … · desde …», «Por recuperar» en ámbar o «Sin equipo en comodato»). Debajo, pestañas segmentadas **Estado** (lo aprobado en `Pend1203Equipo`: Wi-Fi, problemas, 24 h y equipos conectados) y **Configuración** (lo de la gestión vieja, en dos columnas sin cajas internas).
- **Configuración:** SmartOLT (cuenta con «Abrir», OLT en Argos y en SmartOLT, puerto, identificador de la ONU, perfil de autorización y por qué se eligió esa cuenta), ACS (TR-069) en uso (operativo, PPPoE por el ACS, firmware y último contacto) y «Al aprovisionar una ONU nueva» (cuenta, OLT y PON, perfil y Wi-Fi inicial). Los avisos (sin cuenta de SmartOLT, OLT sin ligar, sin ACS) van como alertas en su sección con su acción.
- **Más acciones** suma dos grupos: aprovisionamiento («Aprovisionar la ONU…» en panel lateral para un servicio pendiente de instalación, con el avance en la isla; «Volver a aprovisionar…» nivel 1 y «Desaprovisionar…» nivel 2 con motivo, los dos ◆ A6) y comodato («Cambiar el equipo en comodato…», el mismo cambio en un paso de Inventario).
- **Teléfono:** la misma tarjeta con las pestañas a lo ancho, «Cambiar Wi-Fi» en la cápsula y todas las acciones en la hoja inferior.

### Cada función de la gestión vieja y dónde queda

| Función de hoy (bloques bajo la tarjeta) | Dónde queda |
| --- | --- |
| Cuenta de SmartOLT con «Abrir» (a la cuenta en Integraciones) | Configuración › SmartOLT › Cuenta |
| «Ver en SmartOLT» (web de SmartOLT) | Tira: «Abrir en SmartOLT» (ya aprobado, respuesta 6) |
| Por qué se eligió la cuenta (por la OLT, la única, ya registrada) | Configuración › SmartOLT, nota bajo la cuenta |
| Sin cuenta de SmartOLT operativa + «Ver las cuentas» | Configuración › SmartOLT, alerta ámbar con su enlace |
| OLT sin ligar: se busca la serie en N cuentas + «Ligar la OLT en SmartOLT» + «Ver las cuentas» | Configuración › SmartOLT, alerta ámbar con sus dos acciones |
| SmartOLT no respondió (el ACS se sigue viendo) + «Reintentar» | Error de la tarjeta (ya aprobado: «No se pudo leer el equipo» con «Abrir en SmartOLT» y «Reintentar») |
| OLT (Argos y SmartOLT), puerto PON, identificador de la ONU | Configuración › SmartOLT |
| Estado de la ONU y señal | Tira (estado con ícono, texto y color) |
| ACS: red Wi-Fi y clave (***) | Estado › Wi-Fi por banda (nunca la clave) |
| ACS: PPPoE por el ACS, firmware, último contacto | Configuración › ACS (TR-069) |
| Sin ACS + «Configurar el ACS» | Configuración › ACS, alerta ámbar con su enlace |
| «Si hay que aprovisionar»: cuenta, OLT y PON, perfil de autorización, Wi-Fi inicial | Configuración › Al aprovisionar una ONU nueva |
| Equipo en comodato (producto, serie o MAC, en comodato o por recuperar) | Tira: línea del comodato; «Cambiar el equipo en comodato…» en Más acciones |

### API

- «Aprovisionar la ONU…» usa `POST /servicios/:id/aprovisionar` y `GET /aprovisionamientos/:id` (`servicios.aprovisionar`), que hoy solo acepta servicios pendientes de instalación (409 `servicio_no_pendiente`).
- Volver a aprovisionar: `POST /servicios/:id/equipo/reaprovisionar` `{ serie?, motivo? }` (`servicios.reaprovisionar_equipo`); con la misma serie ya autorizada, 409 `equipo_ya_autorizado` sugiere «Volver a aplicar configuración». Desaprovisionar: `POST /servicios/:id/equipo/desaprovisionar` `{ confirmar, motivo }` (`servicios.desaprovisionar_equipo`), nivel 2. Si el comodato no coincide con la ONU (`comodato.coincide: false`), después se ofrece «Cambiar el equipo en comodato…» (API de A6, `caa9af61`).

### Pregunta para el PM

1. **¿Las dos pestañas «Estado» y «Configuración» dentro de la tarjeta, el comodato en la tira y aprovisionar, volver a aprovisionar, desaprovisionar y cambiar el equipo en «Más acciones»?** Recomendación: sí. Nada de lo que hay hoy se pierde (tabla de arriba) y la pestaña Equipo queda en una sola tarjeta.

### Respuesta del PM sobre la tarjeta Equipo integrada (4 dic 2026)

- Texto del PM: «no es perderlo, es integrarlo de una buena manera!» y, al ver `Pend1203EquipoGestion` sin los controles de diseño: «hazlo!». **Aprobado:** pestañas Estado y Configuración en la misma tarjeta, comodato en la tira y aprovisionar, volver a aprovisionar, desaprovisionar y cambiar el equipo en «Más acciones». A6 construye volver a aprovisionar y desaprovisionar para un servicio instalado.
- Pregunta nueva del PM: «el tx, rx, niveles de catv? usuarios conectados etc? es por servicio?». Sí, todo es por servicio (su ONU). Se pide a A6 la lectura de niveles ópticos (recepción en la ONU y en la OLT, transmisión, temperatura) y el nivel de CATV si SmartOLT lo da, y a A4 dibujar la sección «Señal» en la pestaña Estado. Los usuarios conectados ya están en «Ver equipos conectados».

## Señal de la ONU en la tarjeta Equipo (pendiente de aprobación, 4 dic 2026)

**Estado: pendiente de aprobación.** Pregunta del PM: «el tx, rx, niveles de catv? usuarios conectados etc?». Todo es por servicio.

- Tableros: `Pend1203EquipoGestion` y `Pend1203EquipoGestionMovil`, pestaña Estado, sección **Señal** (estado `sn` = `guardada` | `vivo` | `aviso`, claro y oscuro). Capturas: `capturas/pendientes-1203/equipo-gestion-senal-*` y `equipo-gestion-movil-senal-*`.
- Datos: `DiagnosticoTr069.senal` (A6, `caa9af61`). Sin lectura en vivo solo vienen la recepción en la ONU y en la OLT; con «Leer ahora» (`vivo=true`, una vez por minuto) suman transmisión, temperatura y CATV óptico. Lo que no viene se ve «—» con «Solo en vivo», nunca inventado.
- Arriba a la derecha, «Guardada por SmartOLT · hace …» o «En vivo · hace …» y el «?»: el nivel de RF de CATV (dBmV) **no se muestra**, porque SmartOLT no lo da por la API; el «?» lo explica. Si no se pudo leer en vivo, la alerta con el `aviso`.
- Cada nivel lleva su estado con ícono, texto y color. Umbrales GPON clase B+ (orientan; la calidad de SmartOLT sigue en la tira):
  - recepción en la ONU (1490 nm): buena de −8 a −25 dBm; débil de −25 a −27; crítica bajo −27 o sobre −8 (saturada);
  - recepción en la OLT (1310 nm): buena de −8 a −27 dBm; débil de −27 a −29; crítica bajo −29 o sobre −8;
  - transmisión de la ONU: normal de +0.5 a +5 dBm; fuera de rango (ámbar) fuera de eso;
  - temperatura: normal hasta 60 °C; alta de 60 a 70 (ámbar); crítica sobre 70;
  - CATV óptico: bueno de −8 a +2 dBm; bajo de −10 a −8 o alto sobre +2 (ámbar); crítico bajo −10.
- Junto a la señal, «Equipos conectados» con su cuenta (la de la última lectura, una por minuto) y «Ver»; la sección suelta de equipos conectados desaparece.

### Pregunta para el PM

1. **¿La sección Señal con esos umbrales, sin el RF de CATV y con «Equipos conectados» junto a ella?** Recomendación: sí.

### Respuesta del PM sobre la sección «Señal» (4 dic 2026)

Texto del PM: «los limites pueden ser configurables, ademas como base es segun el estandar». Queda así:

- **Sección «Señal» aprobada** (tableros de `Pend1203EquipoGestion` con señal guardada, en vivo y sin lectura en vivo).
- **Los límites son configurables por empresa** (CLAUDE.md §14: nada global implícito). Los valores de fábrica son los del estándar GPON ITU-T G.984.2, clase B+: la ONU recibe bien entre −8 y −27 dBm y la OLT entre −8 y −28 dBm, y la ONU transmite entre +0.5 y +5 dBm. Se puede elegir también clase C+ o «Personalizado». Temperatura y CATV óptico llevan sus valores de fábrica, también editables.
- Los límites los aplica el servidor (A6). Las pantallas, los problemas de la tarjeta y cualquier alerta usan el mismo cálculo; el panel no lleva límites propios.
- **Límites por tecnología (4 dic 2026).** Texto del PM: «pero en antenas es otros estandar» y «por ahora dejalo sin lectura, pero preparado». Los límites se guardan por empresa y por tecnología:
    - `fibra`: GPON B+ de fábrica, C+ o personalizado, más temperatura y CATV.
    - `inalambrico`: señal del cliente (RSSI), SNR y calidad del enlace (CCQ), con valores de fábrica de uso común y editables.
  El servidor elige la tecnología por el punto de acceso del servicio (puerto PON o antena). La señal de las antenas todavía no se lee: modelo y pantallas preparados, todo en null con el aviso «Sin fuente de lectura para esta antena». **Decisión del PM (14 dic 2026): las antenas las maneja otro sistema; Argos no lee su señal.** El frente queda cerrado sin fuente de lectura en Argos.

### Pantalla «Límites de señal» (pendiente de aprobación, 4 dic 2026)

Tableros `Pend1203LimitesSenal` y `Pend1203LimitesSenalMovil` (claro y oscuro). Ruta: Ajustes › Integraciones › SmartOLT › Límites de señal. Capturas `capturas/pendientes-1203/limites-*`.

- Pestañas **Fibra** y **Antenas**, y arriba a la derecha el **origen**: «De fábrica», «Global» o «De la empresa · versión N».
- **Fibra:** perfil «Estándar B+ (de fábrica)», «Estándar C+» o «Personalizado». Cada nivel muestra mal bajo, saturada sobre, margen de aviso y su **fuente** (ITU-T G.984.2 o «De Argos (aprobado por el PM)» en temperatura y CATV). Con B+ o C+ los valores del estándar se ven con candado; temperatura y CATV siguen editables (contrato §10.14). Con «Personalizado» se edita todo y la fuente dice «Personalizado (base: …)».
- **Antenas:** aviso «Las antenas todavía no tienen lectura», perfil «Estándar (guías de fabricantes)» o «Personalizado»; RSSI, SNR y CCQ con bien desde / mal bajo y la fuente (guías de Ubiquiti airMAX y MikroTik Wireless).
- Los cambios se guardan con la isla («2 cambios sin guardar»). **Restablecer al estándar** pide confirmación de nivel 1. Un 409 por versión muestra «No se guardó: otro usuario cambió los límites» con «Recargar»; un 422 marca el campo con su mensaje.
- Cambiar y restablecer: solo admin (`limites_senal.cambiar`, `limites_senal.restablecer`). Ver: `servicios.ver_equipo`.
- En la tarjeta Equipo, el «?» de Señal termina con «Límites: Estándar B+ (de fábrica) · Cambiar» (el enlace solo con permiso). En un servicio inalámbrico la sección Señal lista RSSI, SNR, CCQ y piso de ruido en «—» con el aviso «Sin fuente de lectura para esta antena».

### Pregunta para el PM

1. **¿La pantalla «Límites de señal» así?** Recomendación: sí.

### Claves de los equipos del cliente (aprobado por el PM el 4 dic 2026)

Texto del PM: «la clave se puede guardar, ejemplo el tecnico le deja una contraseña diferente y en la instalacion, ademas no tomas en cuenta que el servicio del cliente lleva 2 cosas 1 antena y la otra 1 router»; a las preguntas: «1. en base a permisos» y «2. si las puede anotar».

- Un servicio inalámbrico tiene dos equipos en casa del cliente: **antena del cliente (CPE)** y **router del cliente**. Un servicio de fibra tiene la ONU (la maneja SmartOLT) y, si lo hay, un router propio. Cada equipo guarda marca, modelo, serie, MAC, IP de gestión, usuario y **contraseña cifrada**, ligado a su unidad de comodato cuando la hay. La antena de la torre (punto de acceso) también puede guardar la suya.
- **Ver y copiar la clave depende de permisos**, no de un rol fijo. De fábrica la tienen admin y técnico; a cualquier otro rol (soporte, IT) se le puede dar. Cada vez que alguien la ve o la copia queda en la auditoría (quién, cuándo, de qué equipo), nunca la clave. La clave nunca sale en listas, bitácora, eventos, avisos ni en el portal del cliente.
- **El técnico puede anotarlas desde Iris** al cerrar la instalación o una visita. Iris solo escribe; nunca las lee de vuelta. También se anotan o cambian desde el panel.

### Equipos en casa del cliente y sus claves en la tarjeta Equipo (pendiente de aprobación, 4 dic 2026)

Tableros `Pend1203EquiposCliente` y `Pend1203EquiposClienteMovil` (claro y oscuro). Capturas `capturas/pendientes-1203/equipos-cliente-*`. Contrato `equipos-olt-acs.md` §10.15.

- En la pestaña Estado de la tarjeta Equipo, la sección **«Equipos en casa del cliente»** con «Agregar equipo». Servicio inalámbrico: **antena del cliente** y **router del cliente**; fibra: la **ONU** de SmartOLT y el **router propio** si existe.
- Cada equipo: marca y modelo, la línea de su comodato («En comodato · desde…» o «Del cliente · sin comodato»), serie, MAC, IP de gestión con «Abrir», usuario y **clave `••••••`** con «Ver», «Copiar» y «Cambiar clave», y debajo quién y cuándo la cambió.
- **«Ver»** muestra la clave con «Se oculta en 30 s» y un aviso dice que quedó registrado en la bitácora; «Copiar» también queda registrado. Sin `equipos_cliente.ver_clave`, «Ver» y «Copiar» quedan deshabilitados con el motivo.
- «Cambiar clave» en un diálogo de 2 campos (usuario y clave nueva): Argos solo la anota, no la cambia en el equipo. Agregar o editar el equipo en panel lateral (sin la clave).
- La antena de la torre usa el mismo patrón en su detalle y su formulario (`puntos_acceso.ver_clave` y `puntos_acceso.fijar_clave`).

### Pregunta para el PM

1. **¿Los equipos del cliente y sus claves así, dentro de la tarjeta Equipo?** Recomendación: sí.

### Límites de señal y equipos del cliente: tableros aprobados (4 dic 2026)

Texto del PM: «Ok, aprobado». Se aprueban tal como están los tableros `Pend1203LimitesSenal` y `Pend1203EquiposCliente`, en escritorio y teléfono, con la temperatura y el CATV editables también en los perfiles estándar (contrato `equipos-olt-acs.md` §10.14).

## Importar desde otro sistema por Excel/CSV (aprobado por el PM el 10 dic 2026)

**Estado: aprobado por el PM el 10 dic 2026** («aprobado, hazlo»), con las 5 preguntas tal como se recomendaron: Excel (.xlsx) y CSV; se pregunta el sistema de origen; las filas con problemas no entran y el resto sí; punto decimal de fábrica con coma por archivo; 50 MB por archivo.

**Estado: pendiente de aprobación.** Pedido del PM (10 dic 2026): «sí, agrégala al diseño». Propuesta de A4 sobre la pantalla Importar aprobada el 3 dic (§ «Importar de otros sistemas…»), con el mismo sistema visual. Solo se dibujó lo que cambia; los pasos y la isla de avance siguen igual.

- Generador: `generadores/importar_csv.py` (`python3 importar_csv.py`; reutiliza `pendientes_1203.py` y `pend_base.py` sin tocar sus tableros). Tableros en la página «Importar por Excel/CSV: aprobada (10 dic)» de `canvas.json` (escritorio 1280 y teléfono 390, claro y oscuro con `{"tema":"osc"}`).
- Capturas: `capturas/importar-csv/` (17 imágenes).
- La marca violeta «◆» señala lo que necesita API que todavía no existe (lista abajo).

### Qué se dibujó

- **`Pend1210ImportarCsvConexion`** (estados `o` = `mw|si|wh|csv`, `a` = `vacio|mixto|listo`, `h` = `no|si`, `v` = `arriba|abajo`):
  - «1 · Origen» con la cuarta tarjeta **«Otro sistema · Excel o CSV»** junto a Mikrowisp, SmartISP y WispHub. Con las otras tres, la conexión es la del tablero aprobado `Pend1203ImportarConexion`.
  - «2 · Conexión» para CSV: **de qué sistema salen los archivos** (lista con Mikrowisp, SmartISP, WispHub u «Otro sistema» con su nombre), con la explicación: con el mismo nombre, importar otra vez no duplica; si los archivos salieron de un Mikrowisp ya importado, elegir «Mikrowisp». Si ese nombre ya se usó, aviso «Ya importaste de “Gestión Pro” el 2 dic: solo entra lo nuevo».
  - **Plantillas**: «Descargar plantillas (.zip)» con un archivo por cosa (routers, redes, planes, clientes, servicios, facturas, saldos, pagos y promesas) y el LEEME que explica cada columna.
  - **Archivos**: zona para soltar varios a la vez (se reconocen por su nombre) y una fila por archivo con «Obligatorio» (routers, planes, clientes, servicios) u «Opcional» (redes, facturas, saldos, pagos, promesas; cada uno dice qué pasa si falta), el archivo subido, su estado (Listo, Listo con aviso por una columna desconocida, Faltan columnas, Filas con problemas, Subiendo, Sin subir, Falta · obligatorio) y sus **decimales** (punto o coma; uno general y, si hace falta, otro por archivo).
  - «Ver la vista previa» deshabilitado mientras falte un archivo o una columna obligatoria, con el motivo en el pie. Las filas con problemas no lo detienen.
- **`Pend1210ImportarCsvRevisar`** (estados `t` = `res|fmt|rt|dup|dif`, `m` = `conf`): vista previa con el resumen **por archivo** (filas, entran y por qué) y la pestaña nueva **«Problemas de formato»**: archivo, fila, columna, valor, por qué (monto ambiguo «1,50», monto ilegible, fecha que no existe, dato obligatorio vacío, MAC incompleta, correo no válido) y qué pasa (No entra / Entra sin ese dato). Arriba: «nunca se adivina ni entra como 0», «Subir archivo corregido» y «Descargar la lista (CSV)». Routers y claves, Mismo DPI o NIT y Diferencias se ven como en `Pend1203ImportarRevisar`. Confirmación de nivel 1 con las filas que no entran y el sistema de origen.
- **Progreso y resultado**: sin cambios (`Pend1203ImportarProgreso` y `Pend1203ImportarResultado`); la isla dice el nombre del sistema («Gestión Pro · 412 de 1,336»).
- **`Pend1210ImportarCsvMovil`** (`{"p":"1".."4"}`): origen con las 4 opciones, archivos con su estado (Subir y Vista previa en la cápsula), problemas de formato y el avance en la isla.

### API que piden los tableros (marcas «◆»)

Lo comprobé en el código: el importador ya lee CSV por consola (`pnpm importar --origen=csv --sistema=… --decimal=…`, `origenes/csv.ts`, `canonico.ts`), pero el panel todavía no puede usarlo.

| Para | Dueño | Qué falta |
| --- | --- | --- |
| Origen csv en el panel | A6 | `POST /importacion/corridas` acepta solo `mikrowisp`, `smartisp` y `wisphub` (`ORIGENES_PANEL`). Falta `origen: csv` con `sistema` (`[a-z0-9_]`), los archivos por entidad (`archivos: { clientes: <id>, … }`) y el decimal por archivo (`decimal: { general, archivos: { "facturas.csv": "coma" } }`, lo mismo que `--decimal`) |
| Sistema ya usado | A6 | Que `CorridaImportacion` traiga `sistema`, para avisar «ya importaste de …» y ofrecer los nombres usados |
| Subir y revisar cada archivo | A6 | `POST /importacion/archivos` acepta solo `volcado` y `saldos_a_favor` (`TIPOS_ARCHIVO`). Falta `tipo=csv&entidad=<entidad>` que al subir diga filas, columnas obligatorias que faltan, columnas desconocidas y cuántas filas tienen problemas. Tope: hoy 5 MB para CSV; se propone 50 MB |
| Plantillas | A6 | `GET /importacion/plantillas` que devuelva el .zip de `generarPlantillas` (9 CSV y el LEEME). Hoy solo existe `pnpm importar:plantillas` |
| Excel (.xlsx) | A6 | El importador solo lee CSV. `extractos/hoja.ts` ya lee .xlsx para los extractos del banco: reutilizarlo para estos archivos. Mientras no esté, el panel acepta solo .csv y dice «En Excel: Guardar como → CSV UTF-8» |
| Problemas de formato | A6 | `resultado.problemas_formato[] { archivo, linea, id_origen, columna, valor, motivo, omitida }`. Hoy `errores_csv[]` trae solo el CSV de saldos de WispHub y `ProblemaFila` lleva columna y valor dentro del `mensaje`. El resumen por archivo puede salir de `reporte.tablas`, que ya existe |

### Preguntas para el PM (respondidas el 10 dic 2026: las 5 como se recomendaron)

1. **¿Aceptamos archivos de Excel (.xlsx) además de CSV?** Recomendación: sí, un archivo por cosa, porque la mayoría lo saca de Excel. Mientras no esté listo, se aceptan solo archivos CSV y la pantalla explica cómo guardarlos en ese formato desde Excel.
2. **¿Preguntamos de qué sistema salen los archivos?** Recomendación: sí, con Mikrowisp, SmartISP, WispHub u «Otro» con su nombre. Ese nombre sirve para no duplicar al importar otra vez, y la pantalla avisa si ya se usó.
3. **Si algunas filas vienen mal (un monto dudoso, una fecha que no existe), ¿se puede importar el resto?** Recomendación: sí. Esas filas no entran y quedan en una lista para corregirlas y subirlas después, sin duplicar lo demás. Solo se detiene si falta un archivo o una columna obligatoria.
4. **¿Montos con punto o con coma decimal?** Recomendación: punto de fábrica, como se usa en Guatemala, con la opción de cambiar a coma un archivo cuando la vista previa avise de montos dudosos. Un monto dudoso nunca entra como 0.
5. **¿Hasta qué tamaño por archivo?** Recomendación: 50 MB por archivo (alcanza para varios años de facturas). Hoy el límite es de 5 MB.

## Gráficas con colores vivos y reportes con gráfica (aprobado por el PM el 11 dic 2026)

Pedido del PM (10 y 11 dic 2026): «los colores y diseño de los gráficos aún hacen falta mejorarlos, además en los reportes no existen con gráficos?» y «muy apagados; tal como se planificó en el artifact de diseño, los nuevos colores». Hoy hay gráficas solo en Inicio, Finanzas y Cartera vencida, con la paleta de Horus Flow (azul `#2a78d6`, naranja `#eb6834`, verde `#1baf7a`, amarillo `#eda100`, rosa `#e87ba4`), que no es la del canvas aprobado. Generador `generadores/graficas.py` (página «Gráficas: propuesta (11 dic)»); imágenes en `capturas/graficas/` (`antes/` tiene el panel de hoy, claro y oscuro).

### Paleta propuesta (sale de ContaPanel, NuevoInicio y Oscuro del canvas aprobado)

| Orden | Color | Claro (tarjeta `#FFFFFF`) | Oscuro (tarjeta `#121A2B`) |
| --- | --- | --- | --- |
| 1 | Índigo | `#4F46E5` | `#7C83F7` |
| 2 | Cian | `#0891B2` | `#05B0CF` |
| 3 | Rosa | `#DB2777` | `#EC4899` |
| 4 | Naranja | `#EA580C` | `#EA580C` |
| 5 | Violeta | `#9333EA` | `#A855F7` |

- Validada con el validador de la skill dataviz: claro, peor par vecino ΔE 10.3 para daltonismo y 15.4 a la vista normal, todas ≥ 3:1; oscuro, 8.3 y 16.0, todas dentro de la banda de luz y ≥ 3:1. En oscuro el índigo pasa de `#818CF8` (el del tablero Oscuro) a `#7C83F7` y el cian de `#22D3EE` a `#05B0CF`: con los del tablero, índigo y cian quedan a ΔE 15.0 y los dos se salen de la banda de luz del tema oscuro.
- **Orden fijo, sin saltar colores**: la 1.ª serie siempre índigo, la 2.ª cian, la 3.ª rosa. Más de 5 series se juntan en «Otros» (gris). En gráficas de puntos o mapas, solo las 3 primeras (son las únicas que se distinguen todas contra todas).
- **Antigüedad** (cartera vencida, cuentas por pagar), naranjas como en ContaPanel: claro `#CBD5E1` por vencer · `#FB923C` 0–30 · `#EA580C` 31–60 · `#C2410C` 61–90 · `#7C2D12` +90 (el `#FDBA74` del tablero no llega a 2:1 sobre blanco); oscuro `#334155` · `#9A3412` · `#EA580C` · `#FB923C` · `#FED7AA`. Reemplaza el azul secuencial de hoy.
- Verde, ámbar y rojo siguen solo para estados, con ícono y texto. Rejilla `#EEF0F5` (oscuro `#1E2638`), eje `#CBD5E1`, números del eje en gris.
- Para A4: estos valores reemplazan `CATEGORICAL` y `SECUENCIAL` de `apps/web/app/utils/paletaGraficas.ts` (y su copia del portal).

### Tableros

- **`GraficasGuia`**: la paleta de hoy contra la nueva, columnas, apiladas, líneas, partes de un total (barra al 100 % en lugar de pastel), antigüedad, recuadro al pasar el mouse con todas las series, y vacío, cargando y error con «Reintentar».
- **`GraficasInicio`** (`p` = `ini|fin`): **Inicio compacto** (pedido del PM al aprobar: «en el inicio las gráficas cubren la mitad de la pantalla, esto se puede compactar y adaptar mejor»): las dos gráficas en una sola fila, con 150 px de gráfica, poco relleno, la frase de lo importante en una línea y la leyenda junto a Gráfica/Tabla, sin espacio vacío debajo; así «Para hoy» y «Lo último» se ven sin bajar en 1280×800. Finanzas queda como estaba.
- **`GraficasCobranza`** (`r` = `fvc|dia|pro|car`): facturado vs cobrado (columnas y, aparte, el % cobrado: nunca dos ejes), cobranza diaria (apiladas por método), promesas (cómo terminaron y por canal), cartera (antigüedad por zona en naranjas).
- **`GraficasIngresos`** (`r` = `ing|alt|bon|lea`): ingresos (apiladas por método y partes del mes), altas y bajas (altas arriba, bajas abajo y el neto encima), bonificaciones (por motivo y por mes), lealtad (qué pasó con los puntos y el pasivo por empresa).
- **`GraficasConta`** (`r` = `caj|egr|cxp|iva|res|bal`): cierres de caja (faltante y sobrante a cada lado), egresos (por categoría y por mes), cuentas por pagar (antigüedad por proveedor), IVA, estado de resultados y balance (activo frente a pasivo y capital).
- **`GraficasMovil`** (`r` = `ini|fvc|car`, `g` = `mon|con`): Inicio en el teléfono con una sola gráfica corta de 6 meses y el cambio Montos/Conteos, y «Para hoy» a la vista; en los reportes la gráfica va a lo ancho con 6 meses y la tabla como lista.
- En todos los reportes la gráfica va **arriba** y la tabla de hoy queda **igual debajo** (columnas, totales, Excel y PDF).

### API que piden los tableros (marcas «◆»)

Lo comprobé en `packages/contracts`: casi todo sale de las filas que los reportes ya devuelven (`periodo`, `metodo`, `canal`, `categoria`, los tramos de antigüedad, `diferencia`, etc.).

| Para | Dueño | Qué falta |
| --- | --- | --- |
| Estado de resultados por mes | A3 | `GET /libro/estado-resultados` da un solo total por periodo (`totales.ingresos`, `gastos`, `resultado`). Para la línea de 12 meses hace falta `agrupar=mes` (o el panel llama 12 veces, que no conviene) |
| IVA de compras junto al de ventas | A3 | El reporte `iva` trae solo ventas (`iva_facturado`, `iva_anulado`, `iva_acreditado`, `iva_neto`). Para comparar débito contra crédito fiscal hace falta el IVA de compras por mes; mientras tanto se dibuja solo ventas |
| Pagos por método en Inicio | — | No hace falta: sale del reporte `ingresos` |

### Preguntas para el PM (respondidas el 11 dic 2026: las 5, sí, como se recomendaron; además, Inicio compacto)

1. **¿Usamos la paleta nueva (índigo, cian, rosa, naranja, violeta) en todo el panel y el portal?** Recomendación: sí, es la del diseño aprobado y se ve igual en claro y oscuro.
2. **¿Cada reporte lleva su gráfica arriba y la tabla de siempre abajo?** Recomendación: sí, con «Gráfica / Tabla» en la tarjeta para quien prefiera solo números.
3. **¿La cartera vencida y las cuentas por pagar pasan del azul a los naranjas?** Recomendación: sí: el naranja dice «más viejo, más urgente» sin confundirse con el rojo de los estados.
4. **¿Partes de un total en barra en lugar de pastel?** Recomendación: sí, se leen y se comparan mejor, sobre todo en el teléfono.
5. **¿Pedimos ahora a A3 el estado de resultados por mes y el IVA de compras?** Recomendación: sí; mientras tanto esas dos gráficas salen con lo que hay.

## Ajustes agrupados (13 dic)

Pedido del PM (13 dic 2026): «que en Ajustes no haya cosas relacionadas en apartados distintos». **Aprobó tres cambios** al catálogo de Ajustes (`apps/web/app/utils/configuracionSecciones.ts`): Bancos, Portal del cliente y Respaldos e importación, cada uno como una sola entrada con pestañas. «Avisos» (Canales de aviso + Plantillas de avisos en una entrada) lo diseña otro agente en otra rama; aquí solo aparece en la página de Ajustes. Generador `generadores/ajustes_agrupar.py` (página «Ajustes agrupados: aprobada (13 dic)»); imágenes en `capturas/ajustes-agrupados/` (claro y oscuro, 1280 y 390).

### Tableros

- **`AjustesAgrupados`** (`v` = `pagina|buscar`, `q` = `origen|contrasena|importar`): la página de tarjetas por grupo con los grupos nuevos (es la página que aprobó el PM el 26 nov y no tenía tablero). Las entradas nuevas llevan «Todo junto» y su frase dice las pestañas («Cuentas propias · Bancos de origen»). El buscador encuentra las palabras de antes y abre la pestaña: «origen» → Bancos › pestaña «Bancos de origen»; «contraseña» → Portal del cliente › pestaña «Contraseña del portal» (y Usuarios por su palabra); «importar» → Respaldos e importación › pestaña «Importar». `AjustesAgrupadosMovil` (`p` = `lista|buscar`).
- **`Bancos`** (`t` = `cuentas|origen`, `e` = `ok|error|vacio`, `v` = `aj|emp`) y `BancosMovil`.
- **`PortalCliente`** (`t` = `contrasena|nodos`, `pm` = `ambos|contrasena|nodos`, `m` = `no|revocar`) y `PortalClienteMovil`.
- **`Respaldos`** (`t` = `resp|imp|exp`, `e` = `ok|curso|espera|vacio|cargando|error|sinservicio`, `m` = `no|det|desc|borrar`) y `RespaldosMovil` (`p` = `lista|detalle|borrar|imp|exp`).

### Cómo queda el catálogo

| Grupo | Antes | Después |
| --- | --- | --- |
| Facturación y cobro | Cuentas bancarias (`enEmpresa`) · Bancos de origen | **Bancos** (pestañas Cuentas propias · Bancos de origen) |
| Clientes y portal | Contraseña del portal · Nodos del portal | **Portal del cliente** (pestañas Contraseña del portal · Nodos del portal) |
| Comunicación e integraciones | Canales de aviso · Plantillas de avisos · Integraciones · Importar desde otro sistema | Avisos (otra rama) · Integraciones |
| Sistema | Salud · Registro de fallos · Almacenamiento · Tareas programadas | Salud · **Respaldos e importación** · Registro de fallos · Almacenamiento · Tareas programadas |

Decisiones de diseño:

1. **Bancos y Empresas.** «Cuentas bancarias» era una sección de cada empresa (`enEmpresa: true`): quien puede abrir Empresas no la veía en la lista y entraba desde Empresas › resumen. La entrada nueva «Bancos» **no** es `enEmpresa` (Bancos de origen es un catálogo para todas las empresas y siempre estuvo en la lista), así que sale en la lista para todos los que tienen `cuentas_bancarias.ver`. La pestaña «Cuentas propias» sigue siendo de cada empresa: lleva el selector de empresa y la etiqueta «De cada empresa»; «Bancos de origen» lleva «Para todas las empresas». En Empresas › resumen la sección se sigue llamando «Cuentas bancarias» y abre `/configuracion/bancos?pestana=cuentas&empresa=<id>` con la empresa ya elegida, con un aviso «Vienes de Empresas › …» y «Volver a Empresas» (estado `v = emp`). La lista resalta «Bancos», no «Empresas»: es siempre la misma pantalla. Para A4: `SECCIONES_EMPRESA.cuentas_bancarias.ruta` cambia a la nueva.
2. **Portal del cliente y sus permisos.** Contraseña del portal pide `empresa.ver` (cambiarla, `portal.configurar_contrasena_defecto`) y es de cada empresa; Nodos del portal pide `nodos_portal.administrar` y es de todo el sistema (etiqueta «De todo el sistema»). La entrada pide cualquiera de los dos; **una pestaña sin permiso no aparece**, y si solo queda una, no hay barra de pestañas: la tarjeta lleva el nombre de esa pestaña (estado `pm`). Abajo, «Relacionado»: color y logo en Apariencia, página de corte en Corte, caídas y retiro, cómo pagar en Empresas (enlaces, no se mueven; ver la pregunta 2).
3. **Respaldos e importación.** Ruta `/configuracion/respaldos` (la del contrato `respaldos-y-migracion.md` §7). Pestañas Respaldos (de fábrica) · Importar · Exportar («Pronto»). Todo es solo del admin (`respaldos.*` son `VER_SOLO_ADMIN`; Importar es rol `admin`, decisión 24). La pestaña Importar es la entrada: los cuatro orígenes, «Antes de importar» (ahora también «haz un respaldo») y **las corridas anteriores a la vista** (antes en un panel lateral); «Empezar importación» abre el asistente de 5 pasos aprobado sin cambios (`Pend1203Importar*`, `Pend1210ImportarCsv*`), en `/configuracion/respaldos/importar`, con migas «Ajustes › Sistema › Respaldos e importación › Importar».
4. **Pantalla de respaldos** (todo sale de `GET/POST /respaldos`, `/respaldos/:id/descarga`, `/sha256` y `/borrar`):
    - Arriba, el servicio (`servicio`): responde o no, cifrado con age, copia remota, y «Se guardan 14 días» (`retencion_dias`; los 3 automáticos más nuevos nunca se borran, los manuales no se borran solos). Debajo, lo que hace el automático (uno al día, cifra, verifica con `pg_restore --list`, sube a la copia remota, respalda al volver si estuvo apagado) y el enlace a **Salud del sistema**, que ya muestra el último respaldo: no se repite allí la lista; en Salud el componente «Respaldos» enlaza aquí («Ver respaldos»).
    - Lista paginada por cursor con filtro Vigentes (solicitado, en curso, listo, fallido) · Borrados · Expirados (`estado`): fecha y hora de Guatemala, manual (quién) o automático, estado con ícono (Listo + «Verificado», Respaldando con barra indeterminada, Pedido · en espera con el `aviso`, Falló con su `causa`), tamaño del respaldo y de los comprobantes, dónde está (Local y remoto, **Solo local** en ámbar con «se reintenta sola», Local), Descargar y ⋯.
    - **Hacer respaldo ahora** (`respaldos.crear`): nivel 0, sin confirmar (no destruye nada); aviso «Respaldo pedido». Con uno manual en curso (409 `respaldo_en_curso`) o el servicio caído (503) el botón queda deshabilitado con el motivo al lado.
    - **Descargar** (`respaldos.descargar`): nivel 1, confirmar con resumen (archivo, tamaño, cifrado, SHA-256) y la consecuencia: queda en la bitácora con quién, IP y navegador; no trae el `.env`; se reanuda si se corta. Un respaldo sin cifrar dice «No se descarga» (409 `respaldo_sin_cifrar`). El detalle (panel lateral) baja también los comprobantes y el `.sha256`.
    - **Borrar** (`respaldos.borrar`, solo manuales y listos: `borrable`): nivel 3, escribir la clave (`argosisp-…-manual`, la `confirmacion` que pide la API; 422 si no coincide). Los automáticos no muestran Borrar: los quita la retención.
    - Error al leer: alerta roja con «Reintentar» y ni lista ni estado del servicio. Servicio de respaldos caído (`disponible: false`): alerta roja con «Reintentar», «la lista es la última conocida» y los botones apagados. Vacío: «Aún no hay respaldos» con «Hacer respaldo ahora». Cargando: filas grises.
5. **Exportar todo para llevártelo**: la pestaña dice qué traerá y qué no (§5.2 del contrato), «Próximamente» y el botón deshabilitado; no muestra ningún dato. Mientras tanto, remite al respaldo completo.

### Inventario: qué había y dónde queda

| Pantalla de hoy | Qué tiene | Dónde queda |
| --- | --- | --- |
| Cuentas bancarias (`/configuracion/cuentas-bancarias`) | Selector de empresa; filtro Todas/Activas/Inactivas; aviso «Argos es la única fuente»; tabla Banco, Número (copiable), Tipo y titular («Falta titular y tipo»), Alias y cuenta contable, Se ofrece al cliente, Activa; menú Editar (también clic derecho); Agregar cuenta (formulario lateral); error de bancos con Reintentar | Bancos › Cuentas propias, todo igual |
| Bancos de origen (`/configuracion/bancos-origen`) | Buscador; Agregar banco; texto de uso y cuántos ocultos; bancos como botones (oculto punteado, inactivo tachado); menú Editar / Ocultar o Mostrar en esta empresa («Elige una empresa» sin empresa); cargando, vacío y error | Bancos › Bancos de origen, todo igual, con «Para todas las empresas» y la leyenda |
| Contraseña del portal (`/configuracion/portal-contrasena`) | Estado Configurada / Sin configurar y desde cuándo; explicación; aviso de cambio obligatorio; formulario nueva + confirmar con ojo, Guardar/Cambiar y Limpiar; 409 «alguien más la cambió»; 422 en los campos; solo lectura sin permiso; «Elige una empresa» con «Todas» | Portal del cliente › Contraseña del portal, todo igual |
| Nodos del portal (`/configuracion/nodos-portal`) | Texto de uso; tabla Nodo (alta), Último uso e IP, Estado, Revocar; paginación; Agregar nodo (nombre con su regla); token una sola vez; revocar con confirmación | Portal del cliente › Nodos del portal, todo igual; revocar con resumen (nivel 1) |
| Importar desde otro sistema (`/configuracion/importar`) | Asistente de 5 pasos (origen y conexión, vista previa, importar con la isla, resultado), Corridas anteriores, solo admin | Respaldos e importación › Importar (entrada y corridas) y el asistente en `/configuracion/respaldos/importar` |
| Salud del sistema | Componente «Respaldos» (último respaldo) | Sin cambios; enlaza a Respaldos |
| — | Respaldos desde el panel (E1–E4, sin pantalla) | Respaldos e importación › Respaldos (nuevo) |

No se pierde nada: cada control de hoy está en su pestaña.

### Redirecciones y buscador

| Ruta vieja | Va a |
| --- | --- |
| `/configuracion/cuentas-bancarias` | `/configuracion/bancos?pestana=cuentas` (conserva `empresa`) |
| `/configuracion/bancos-origen` | `/configuracion/bancos?pestana=origen` |
| `/configuracion/portal-contrasena` | `/configuracion/portal-cliente?pestana=contrasena` |
| `/configuracion/nodos-portal` | `/configuracion/portal-cliente?pestana=nodos` |
| `/configuracion/importar` | `/configuracion/respaldos?pestana=importar`; con `?corrida=` (o en curso, desde la isla) directo al asistente `/configuracion/respaldos/importar` con la misma consulta |

- Redirección con `replace` (no deja la ruta vieja en el historial); los permisos son los de la pestaña de destino. La pestaña va en `?pestana=` (Atrás vuelve a la anterior y se puede compartir el enlace).
- Para el código (A4): `PaginaConfiguracion` suma `pestanas?: { id, etiqueta, permiso, palabras }[]`; el buscador busca también en ellas y devuelve la pestaña (resultado «Bancos › pestaña Bancos de origen»). Las palabras de antes se conservan: Bancos «Cuentas bancarias, Bancos de origen, depósitos, transferencias, ACH, remesas, catálogo de bancos»; Portal del cliente «Contraseña del portal, Nodos del portal, clave de entrada del cliente, portal en otro servidor, token»; Respaldos e importación «Importar desde otro sistema, migrar, traer clientes, excel, csv, plantillas, Mikrowisp, SmartISP, WispHub, respaldo, backup, copia de seguridad, descargar, exportar». Los `id` viejos (`cuentas-bancarias`, `bancos-origen`, `portal-contrasena`, `nodos-portal`, `importar`) apuntan a la entrada nueva para no romper los accesos rápidos guardados; `ajustesCatalogo.test.ts` y `pnpm verificar:permisos` cubren los permisos nuevos (`respaldos.ver`).

### API que falta (marcas «◆»)

Lo comprobé en `packages/contracts` y `apps/api/start/routes/respaldos.ts`.

| Para | Dueño | Qué falta |
| --- | --- | --- |
| Hora del respaldo diario | A6 | `ServicioRespaldos` no trae `BACKUP_HORA` (hoy 03:13 UTC = 21:13 de Guatemala). Propuesta: `servicio.hora_diaria` (HH:MM UTC); mientras tanto la pantalla dice «una vez al día» y el último automático sale de la lista |
| Motivo al borrar | A6 | `POST /respaldos/:id/borrar` solo pide `confirmacion`. El nivel 3 lleva motivo (nivel 2 + escribir): sumar `motivo` (texto, a la bitácora y a `respaldo.borrado`) |
| Exportar todo | A6 + A3 | Fase X del contrato: `POST /exportaciones` (una empresa, CSV con LEEME, en flujo), su lista y descarga, permiso `exportar.datos` (aún no está en `permisos.ts`) y evento `exportacion.generada`. Hasta entonces la pestaña queda «Próximamente» |
| Espacio libre antes de respaldar | A6 | Pendiente del contrato (§9); cuando exista, su error sale como `causa` del fallido, sin pantalla nueva |

### Preguntas para el PM (cada una con su recomendación)

1. **¿Bancos sale en la lista también para quien entra por Empresas?** Recomendación: sí; es una sola pantalla para cuentas y catálogo, y Empresas sigue llevando a «Cuentas propias» con la empresa elegida.
2. **Siguen en otros apartados cosas del portal** (color y logo en Apariencia, página de corte en Red y equipos, cómo pagar en Empresas). Recomendación: dejarlas donde están (cada una vive con lo que la cambia) y unirlas con los enlaces «Relacionado»; si prefiere moverlas, sería otro cambio.
3. **¿«Hacer respaldo ahora» sin confirmar?** Recomendación: sí (nivel 0): no borra ni cambia nada y solo puede haber uno manual a la vez.

## Avisos: canales, textos y WhatsApp de Iris (aprobada, 13 dic)

**Aprobada por el PM el 13 dic 2026.** Reemplaza a la propuesta del 12 dic «Plantillas de WhatsApp de Iris» (pantalla propia `/configuracion/plantillas-whatsapp`, tableros `PlantillasIris*`, ya quitados del canvas). Generador `generadores/avisos.py`, tableros `Avisos` y `AvisosMovil` (página «Avisos (canales, textos y WhatsApp de Iris): aprobada (13 dic)»), imágenes en `capturas/avisos/` (claro y oscuro, 1280 y 390). Datos de las plantillas de Iris: `GET /api/v1/integraciones/iris/plantillas-whatsapp` (PR #417, A52).

### Respuestas del PM (13 dic)

1. **No como pantalla propia.** Todo lo de WhatsApp va junto y, de paso, se junta en Ajustes lo que estaba en dos apartados: «Canales de aviso» (`/configuracion/notificaciones`) y «Plantillas de avisos» (`/notificaciones`) pasan a ser **una sola entrada «Avisos»** en Ajustes › Comunicación e integraciones, donde cada canal tiene dentro lo suyo. En «WhatsApp por Iris» se ve si está encendido, sus interruptores por aviso y ahí mismo las plantillas de Iris. Correo y Telegram conservan lo que tienen hoy.
2. **Sí:** «aprobada, con aviso de calidad» (`FLAGGED`) cuenta como «por revisar», en ámbar (sigue saliendo por WhatsApp).
3. **Sí:** el código de Meta pequeño en gris debajo del estado en español.
4. **Sí:** soporte y lectura pueden verlas (solo lectura), con el permiso `notificaciones.ver_plantillas_iris`.

### Cómo queda

**Ruta nueva `/configuracion/avisos`**, entrada «Avisos» (ícono campana) con la descripción «Correo, Telegram y WhatsApp por Iris: canales, textos de cada aviso, recordatorios de pago y registro de envíos». Se ve con `notificaciones.ver` o `notificaciones.ver_plantillas_iris`. Las palabras del buscador de Ajustes y de Ctrl K son la suma de las dos entradas viejas: `correo, SMTP, Telegram, WhatsApp, plantillas, plantillas de WhatsApp, textos del correo, recordatorios, envíos, alertas, contabilidad`. El manual (`indiceAyuda`) junta sus dos páginas en una («Avisos»).

**Una sola tarjeta con pestañas segmentadas** (regla de `auditoria-2026-11-30.md`: barra gris, activa blanca, dentro de la misma tarjeta), la pestaña en `?tab=`:

| Pestaña | Qué tiene |
| --- | --- |
| **Canales** (`?tab=canales&canal=whatsapp\|correo\|telegram\|equipo`) | Fila de 4 canales elegibles (WhatsApp por Iris, Correo, Telegram, Alertas al equipo) con su estado en palabras; debajo, lo del canal elegido. Arriba a la derecha «Configuración de: Global / empresa»; con una empresa, «Usar la configuración global». Pie: «Si el hecho nació en Iris, Argos no avisa». |
| **Avisos y textos** (`?tab=textos`) | Por tipo de aviso (Facturas, Vencimiento, Corte y reactivación, Pagos, Promesas, Comprobantes, Lealtad) su interruptor «Se envía» (apagado = no sale por ningún canal); debajo, cada aviso con su estado por canal (Correo y Telegram: Activa o Apagada; WhatsApp: el estado de la plantilla de Iris) y «Editar». Filtros Avisos al cliente · Recordatorios de pago · Alertas al equipo, canal y buscador. «Editar» abre un panel lateral con pestañas Correo · Telegram · WhatsApp (Iris): Activa, Asunto, Mensaje con variables, «Insertar» y vista previa; la pestaña WhatsApp lleva a Canales › WhatsApp por Iris. |
| **Recordatorios** (`?tab=recordatorios`) | Los 3 recordatorios (cuándo, hora de Guatemala, Activo/Apagado, «Editar» en ventana corta de 3 campos). Su texto es el aviso «Recordatorio de pago n» de Avisos y textos. |
| **Envíos** (`?tab=envios`) | Filtros cliente, aviso, canal y estado; lista con fecha, cliente, aviso, canal, destino y estado (Enviado, Omitido, Fallido, En cola); paginación por cursor; el detalle en panel lateral con el motivo («Omitido: ya salió por WhatsApp»). |

**Canal «WhatsApp por Iris»:**

- Interruptor «Avisos a clientes por WhatsApp» y el estado de la conexión («Iris conectado · contrato 0.15.0», o «Iris no está conectado» con el interruptor bloqueado).
- «Plantillas de Iris · se aprueban en Iris; aquí solo se ven», «Leído de Iris hoy 10:42», «Leer otra vez» (se lee en cada visita, sin caché) y «¿Qué significa cada estado?».
- Tres números: salen por WhatsApp (de 13, Iris elige el canal), con el texto de Argos y plantillas por revisar (ámbar si hay).
- Con plantillas por revisar, alerta ámbar «5 plantillas por revisar y 5 avisos salen hoy sin WhatsApp. Nadie se queda sin aviso» con «Abrir en Iris».
- Lista por aviso (Cobro y corte, Instalación, Débito automático y suscripciones): cómo sale (Sale por WhatsApp · WhatsApp apagado · Sale con el texto de Argos), la plantilla con su estado y **el interruptor «WhatsApp» de ese aviso**. Filtros Todos, Por WhatsApp, Con el texto de Argos y Por revisar.
- Al tocar un aviso, panel lateral (teléfono: pantalla completa): qué pasa con ese aviso, «Avisar por WhatsApp», la vista previa como burbuja de chat con los datos que llena Argos, «Lo que llena Argos» y la plantilla (nombre, idioma, tipo, estado en palabras con «Meta: REJECTED» en gris debajo). «Abrir en Iris».
- Estados de Meta en palabras: Aprobada · Aprobada, con aviso de calidad (por revisar, ámbar) · En revisión de Meta · Rechazada por Meta · Pausada por Meta · Desactivada por Meta · En apelación · Sin cupo en Meta · Estado desconocido (no se usa).
- Errores sin números ni lista: Iris no está conectado, no respondió a tiempo (504), error de Iris (502, con «Registro de fallos»), Iris necesita actualizarse, Iris no tiene permiso para esta empresa; todos con «Reintentar» o el botón que resuelve y el código técnico pequeño debajo. Cargando: «Leyendo las plantillas de Iris…» con la lista en gris.
- **Solo lectura** (rol `lectura`, que solo tiene `notificaciones.ver_plantillas_iris`): no ve las pestañas ni los otros canales; ve «WhatsApp por Iris · Solo lectura», los números y la lista sin interruptores. Soporte, con `notificaciones.ver` sin `notificaciones.configurar`, ve todo con los controles deshabilitados.
- Los cambios de interruptores y formularios usan la isla dinámica («2 cambios sin guardar · Descartar · Guardar»), no un pie fijo.

**Rutas viejas** (siguen funcionando con `navigateTo(..., { redirectCode: 301, replace: true })` en su página, o `routeRules` de Nuxt):

| Ruta vieja | Va a |
| --- | --- |
| `/configuracion/notificaciones` | `/configuracion/avisos?tab=canales` |
| `/configuracion/notificaciones?canal=whatsapp` (y `correo`, `telegram`) | `/configuracion/avisos?tab=canales&canal=…` |
| `/notificaciones` y `/notificaciones?tab=plantillas` | `/configuracion/avisos?tab=textos` |
| `/notificaciones?tab=recordatorios` | `/configuracion/avisos?tab=recordatorios` |
| `/notificaciones?tab=envios` (con sus filtros) | `/configuracion/avisos?tab=envios` (conserva los filtros) |
| `/configuracion/plantillas-whatsapp` (de la propuesta del 12 dic, por si quedó en algún enlace) | `/configuracion/avisos?tab=canales&canal=whatsapp` |

Los enlaces internos se cambian a la ruta nueva: `ReciboWhatsapp` («Configurar WhatsApp»), Integraciones › Iris, la ficha del cliente (consentimiento de WhatsApp) y el aviso de envíos recientes.

### Inventario: qué había y dónde queda

| Hoy | Dónde está hoy | Dónde queda |
| --- | --- | --- |
| Tarjetas de canal WhatsApp por Iris · Correo · Telegram con su estado | Canales de aviso, arriba | Canales: fila de canales (más «Alertas al equipo») |
| Botón «Envíos recientes» | Canales de aviso, encabezado | Pestaña Envíos |
| Selector «Configuración de» (Global / empresa), insignia de origen, «Usar la configuración global», «Rigen las variables de entorno», conflicto 409 con «Recargar», error al guardar | Canales de aviso, tarjeta | Canales y Avisos y textos (a la derecha de las pestañas y arriba del contenido); el 409 y el error, en la isla dinámica |
| Pestaña «Avisos a clientes»: interruptor por tipo de aviso (8) | Canales de aviso | Avisos y textos: «Se envía» en la cabecera de cada tipo |
| Pestaña «Alertas al equipo»: alertas por Telegram y correo de contabilidad | Canales de aviso | Canales › Alertas al equipo |
| Pestaña «Recordatorios» (solo enlaces) | Canales de aviso | Desaparece: es la pestaña Recordatorios |
| WhatsApp por Iris: interruptor, aviso de Meta, requisito de contrato 0.6.0, «Ver el conector con Iris» | Canales de aviso, panel derecho | Canales › WhatsApp por Iris (el requisito, como «Iris conectado · contrato» y el estado «Iris necesita actualizarse») |
| Correo (SMTP): Enviar correos, servidor, puerto, cifrado, usuario, contraseña, remitente, nombre visible, prueba | Canales de aviso, panel derecho | Canales › Correo, igual |
| Telegram: token, nombre del bot, avisos a clientes, chat del equipo, prueba | Canales de aviso, panel derecho | Canales › Telegram, igual |
| Pie «Si el hecho nació en Iris…» | Canales de aviso | Pie de la pestaña Canales |
| Guardar | Canales de aviso | Isla dinámica |
| Pestaña «Plantillas»: tabla por evento y canal, filtros por grupo y canal, «Apagada», editar (ventana), WhatsApp «Se edita en Iris» | Plantillas de avisos | Avisos y textos: cada aviso con sus canales; editar en panel lateral; WhatsApp lleva a Canales › WhatsApp por Iris |
| Ventana de plantilla: Activa, Asunto, Mensaje, variables para insertar, vista previa, variables desconocidas, catálogo que no cargó | Plantillas de avisos | Panel «Editar» de Avisos y textos, con pestañas por canal |
| Pestaña «Recordatorios»: 3 recordatorios, editar (días, hora, activo) | Plantillas de avisos | Pestaña Recordatorios (lista; editar en ventana corta) |
| Pestaña «Envíos»: filtros cliente, evento, canal, estado; tabla; detalle del envío; paginación | Plantillas de avisos | Pestaña Envíos; el detalle pasa a panel lateral |
| Interruptor de WhatsApp por aviso (el `activa` de la plantilla evento × WhatsApp) | Plantillas de avisos, dentro de cada fila de WhatsApp | Canales › WhatsApp por Iris, columna «WhatsApp» y «Avisar por WhatsApp» en el panel del aviso |
| Plantillas de Iris con su estado de Meta (A52) | No existía (propuesta del 12 dic) | Canales › WhatsApp por Iris |
| Entradas «Canales de aviso» y «Plantillas de avisos» en Ajustes, Ctrl K y manual | `configuracionSecciones.ts`, `indiceAyuda.ts` | Una entrada «Avisos» con las palabras de las dos |

### API que falta (marca «◆»)

| Para | Dueño | Qué falta |
| --- | --- | --- |
| «Abrir en Iris» en la plantilla | A6 (con Iris) | La respuesta no trae a dónde llevar. Hace falta la dirección de la pantalla de plantillas en Iris (por ejemplo `url_iris` en la respuesta, o la ruta acordada en el contrato) para abrirla con el autologin. Mientras tanto el botón abre Iris en su inicio |

Todo lo demás ya existe: la configuración (`/notificaciones/configuracion`), las plantillas por evento y canal con su `activa` (`/notificaciones/plantillas`), los recordatorios, los envíos y la lectura de las plantillas de Iris. Juntar las pantallas es solo del panel (A4).

## Contabilidad B5–B10 (aprobado 14 dic)

Aprobado por el PM el 14 dic 2026 tal como se recomendó en las 8 preguntas (respuesta: «apruebo los diseños de contabilidad como recomiendas»). Son las pantallas de contabilidad que ya tienen la API en `main` y no tenían tablero (plan de contabilidad P11 y P13; entradas de A4 del 12 y 13 dic en `.claude/integration/a3.md`). Generador `generadores/conta_b5b10.py`, página «Contabilidad B5–B10 (aprobado 14 dic)» de `canvas.json`, imágenes en `capturas/conta-b5b10/`. Todas siguen `auditoria-2026-11-30.md` y traen los estados con datos, vacío, error con «Reintentar» (sin totales), cargando y solo lectura (sin permiso), además de su versión de teléfono.

### Tableros y API que usan

| Tablero | Dónde vive | API (en `main`) | Permiso |
| --- | --- | --- | --- |
| `ContaB5Depositos` (+`Movil`) | Finanzas › Bancos › Cajas y efectivo › Custodia y depósitos | `GET /bancos/depositos?anulados=incluir\|solo`, `POST /depositos/:id/anular` (motivo; 409 `deposito_acreditado`, `deposito_en_aprobacion`, `turno_cerrado`) | `cajas.anular_deposito` |
| `ContaB5DevolverFicha` | Ficha del cliente: botón junto al saldo a favor y pestaña Pagos | `POST /clientes/:id/devolver-saldo` (monto, metodo, cuenta_bancaria_id, referencia, motivo, fecha; 422 `devolucion_excede_saldo`, `saldo_sin_documento`; 409 `devolucion_duplicada`), `POST /devoluciones-saldo/:id/anular` (409 `devolucion_conciliada`) | `pagos.devolver_saldo`, `pagos.anular_devolucion` |
| `ContaB5Devoluciones` | Facturación › Pagos › Devoluciones de saldo | `GET /devoluciones-saldo?estado=`, `GET /devoluciones-saldo/:id` (fuentes) | `pagos.ver`, `pagos.anular_devolucion` |
| `ContaB5DevolverMovil` | Teléfono de las dos anteriores | las mismas | las mismas |
| `ContaB6Cartera` (+`Movil`) | Finanzas › Cartera › Antigüedad, control «Al día» | `GET /reportes/cartera-vencida?corte=` (`sin_factura`, `filtros.fuente`) | `reportes.ver` |
| `ContaB7Cuentas` (+`Movil`) | Finanzas › Libro contable › Plan de cuentas | `POST /libro/cuentas` (422 `padre_no_admite_subcuentas`, `sin_numeros_libres`; 409 `cuenta_duplicada`), `POST /libro/cuentas/:id/desactivar\|reactivar` (409 `cuenta_con_saldo`, `conflicto_version`) | `libro.crear_cuenta`, `libro.desactivar_cuenta`, `libro.reactivar_cuenta` |
| `ContaB8Anticipos` (+`Movil`) | Finanzas › Compras › Pagos a proveedores › Anticipos | `GET/POST /anticipos-proveedores`, `/:id/aplicar`, `/:id/anular`, `/aplicaciones/:id/anular` (422 `proveedor_sin_compras`, `aplicacion_anterior`, `cuenta_de_otra_empresa`…; 409 `anticipo_aplicado`) | `compras.registrar_anticipo`, `compras.aplicar_anticipo`, `compras.anular_anticipo`, `compras.anular_aplicacion_anticipo` |
| `ContaB10Constancias` (+`Movil`) | Finanzas › Compras › Constancias de retención › Por recibir | `GET /constancias/por-recibir?estado=&impuesto=`, `POST /constancias/por-recibir/:id/recibir` (numero, fecha; 409 `constancia_duplicada`, `constancia_ya_recibida`, `pago_anulado`) | `compras.ver`, `constancias.marcar_recibida` |
| `ContaB10Cobrar` | Cobrar, con un cliente que retiene | `POST /pagos` con `retenciones_por_recibir[]` | `pagos.registrar` |

Confirmaciones (regla de 4 niveles): anular depósito, anular devolución, anular anticipo y deshacer una aplicación piden motivo (nivel 2, como pide el contrato); devolver saldo y desactivar una subcuenta confirman con resumen (nivel 1; motivo obligatorio en la devolución porque lo pide la API, opcional al desactivar); reactivar una subcuenta no confirma y ofrece «Deshacer» (nivel 0); marcar una constancia recibida confirma con resumen (nivel 1).

### Preguntas para el PM (cada una con su recomendación)

1. **Dónde vive «Devolver saldo a favor».** Recomiendo los dos lugares: el botón junto al saldo a favor de la ficha del cliente (y en «Más») y la lista completa en Facturación › Pagos › «Devoluciones de saldo», para que contabilidad las vea todas y las anule.
2. **Depósitos anulados a la vista.** Recomiendo verlos aparte con el filtro «Anulados» (la API trae solo los vigentes de fábrica); la lista diaria queda limpia y nada se pierde.
3. **Cartera: opción «saldo de hoy con la antigüedad de ese día».** Recomiendo no ponerla en pantalla: mezcla dos fechas en un mismo número. Con un día pasado se ve siempre lo que se debía ese día, y «Sin factura» solo aparece entonces.
4. **«Cómo cuenta para el ISR» en las subcuentas de gasto.** La API la deja opcional. Recomiendo pedirla siempre en gastos, con «Deducible» ya elegido, y que el contador revise las que no lo sean.
5. **Anticipo a proveedor en efectivo desde la caja.** La API lo permite desde el turno abierto de una caja de cobros, pero el PM decidió que el cajero no saca gastos de su caja (N2). Recomiendo dejar «Caja» apagado y pagar anticipos solo por banco o cuenta bancaria.
6. **Constancias que nunca llegan.** Hoy solo se anulan si se anula el pago. Recomiendo avisar en Inicio de contabilidad desde los 30 días (en ámbar, como en el tablero) y decidir con el contador qué hacer después de 60 días (◆ API nueva: pasarla a gasto con motivo).
7. **Cobrar a un cliente que retiene: qué se elige de fábrica.** Recomiendo que el cajero elija siempre «La trae ahora» o «La entrega después» (ninguna marcada al abrir), para no dejar una constancia «por recibir» sin querer.
8. **Estas acciones en el teléfono.** La decisión 9 deja en el teléfono la consulta y las aprobaciones. Los tableros dibujan todo en el teléfono; recomiendo construir en el teléfono consultar, anular depósito, marcar constancia recibida y devolver saldo, y dejar «Nueva subcuenta», «Pagar por adelantado» y «Aplicar a compras» solo en la computadora hasta que se pidan.

## Redes (aprobada 17 dic)

**Decisión del PM (17 dic 2026): «apruebo como recomiendas».** Las 8 preguntas quedan con su recomendación: aviso de IPv6 agrupado; ajuste «No usar IPv6 en este router» (◆4); la calculadora rellena sola sin pisar lo escrito; gateway = primera utilizable y rango de la segunda a la última, con «Dejar IPs al inicio para equipos»; red repetida o que se cruza avisada en el campo antes de guardar; tipo «Gestión» (◆5); «Agregar red» en panel lateral desde la ficha y desde Direcciones IP; «Red de acceso» como tercera sección de «Red e IPs». Lo de abajo es regla.

Pedido del PM (16 dic 2026): «esa vista se puede mejorar y organizar de una mejor manera», sumado a su reporte anterior: «cuando quiero agregar 1 pool no identifica si ya está agregado, además que si agrego el pool la calculadora podría rellenar los campos de gw, primer y última ip; ahora mismo cuando guardo la misma red solo devuelve un error pero no indica por qué». Rama `lider/diseno-redes`; generador `generadores/redes_1216.py`; página «Redes (propuesta 16 dic, pendiente de aprobar)» de `canvas.json`; imágenes en `capturas/redes-1216/` (`antes/` con la captura del PM `antes-pm-1280.png` y el panel de hoy en fixtures; `despues/` con los tableros en 1280 y 390, claro y oscuro). Aprobado el 17 dic (ver arriba).

### Qué se veía mal (captura del PM y panel de hoy)

- Ficha del router › «Red e IPs» (`RouterDireccionamiento`): **un aviso amarillo por cada plan y cada pool que falta** (`DireccionamientoRouter.planes[].avisos`): unas 30 filas que empujan todo hacia abajo y repiten el mismo problema.
- Redes IPv4 en una lista angosta, textos chicos y barras verde/roja que se leen mal; el gateway y el rango van en una línea gris.
- Bloques y pools IPv6 casi vacíos ocupando media pantalla; «Red de acceso» en otra columna, suelta; «Cómo funciona IPv6» como bloque fijo al fondo. Columnas de anchos raros y sin jerarquía.
- «Agregar red» en una ventana con 8 campos, los ejemplos (placeholder) parecen valores escritos, no avisa si la red ya existe ni la calcula, y desde Direcciones IP pide el router en una segunda ventana.
- Al guardar una red repetida, la API responde 409 `red_traslapada` con «La red se cruza con X», sin decir en qué router ni con qué nombre; en pantalla queda como un error genérico.

### Qué cambia (tableros `Redes1216*`)

- **`Redes1216RouterRed`** (+`Movil`): ficha del router › «Red e IPs» con jerarquía:
  1. **Resumen** de 4 cifras: IPv4 usadas de total con barra; redes llenas (agotada, casi llena); IPv6 (listo o qué falta); red de acceso (VLAN y servidores PPPoE).
  2. **Un solo aviso de IPv6, agrupado por lo que falta**: «Faltan 2 pools IPv6 para 15 planes: enlace /64 y delegación /56», con «Agregar bloque IPv6» (crea los dos pools sugeridos) o, si ya hay bloque, «Agregar pool /64» y «Agregar pool /56»; «Ver los 15 planes» despliega los planes agrupados por lo que piden, y «No usar IPv6 en este router» lo apaga.
  3. **Secciones IPv4 · IPv6 · Red de acceso** (pestañas chicas dentro de la misma tarjeta), cada una con su acción principal a la derecha.
  4. **Lista de redes** con tipo (Clientes, Pública, Gestión), barra de uso legible (porcentaje grande, «usadas de total · libres»; el color solo acompaña) y estado con ícono y texto (Con espacio, Casi llena desde 85 %, Agotada, Sin usar); menú ⋯ con Editar, Ver sus servicios, Mover y Eliminar (apagado con el motivo si tiene IPs en uso).
  5. **Vista rápida al lado**: rango, gateway, DNS, reservadas, el mapa IP por IP (#397), los planes que la usan y «Ver sus servicios».
  6. IPv6 vacío con la explicación corta y «Leer más»; con bloque, la barra del bloque partido en enlace y delegación y cada pool con su uso. Red de acceso: VLAN → por dónde llega → servidor PPPoE → la red que entrega → servicios.
  7. Estados: con datos, vacío, error con «Reintentar» (sin cifras ni avisos), cargando, **red agotada** (alerta roja con el plan que ya no puede dar IP y «Agregar red») y solo lectura.
- **`Redes1216AgregarRed`**: «Agregar red» en **panel lateral** (más de 3 campos), con el router ya puesto desde su ficha:
  - **Calculadora que rellena** al escribir la red: máscara, primera y última utilizable, red, broadcast y cuántas quedan para clientes; rellena **Gateway** (primera utilizable), **Primera IP** (la siguiente) y **Última IP** (la última utilizable) con la marca «Rellenado». Nunca pisa lo que la persona escribió; al cambiar el tamaño solo recalcula lo que no tocó («Volver a rellenar todo»). «Dejar IPs al inicio para equipos» (Ninguna, 10, 20, Otra) mueve la primera IP.
  - **Red repetida** (estado `dup`): marca en el campo «Esta red ya está agregada en este router como «Clientes fibra»», con «Abrir» y «Editarla en su lugar»; no rellena nada y «Agregar red» queda apagado.
  - **Red que se cruza** (estado `trasl`): «Está dentro de 10.20.4.0/22 «Clientes fibra» de MK Centro: comparten 10.20.6.0 – 10.20.6.255», con «Usar 10.20.12.0/24» (la siguiente libre del mismo tamaño).
  - **Error al guardar con su motivo** (estado `err409`, la carrera): «No se guardó: la red se cruza con otra. 10.20.12.0/24 ya está en MK Sur como «Clientes Patzún»… Nada se guardó», con «Abrir esa red» y la marca en el campo.
  - Editar con IPs que quedarían fuera (422 `ips_asignadas_fuera`): la lista de servicios y la marca en el campo del rango.
  - **Agregar bloque IPv6** (desde el aviso): prefijo, proveedor, tamaño por cliente, cómo queda el bloque (enlace /64 y delegación /56, primeros clientes) y «Crear también los 2 pools sugeridos».
  - Agregada: isla «Red 10.20.12.0/24 agregada a MK Centro · 253 IP libres · Ver».
- **`Redes1216Direcciones`**: Red › Direcciones IP con «¿De quién es?» en una línea, 4 cifras, pestañas IPv4 · IPv6 · IPs fijas y públicas, filtros Todas · Llenas · Públicas · Gestión, **redes agrupadas por router** (cabecera con el uso del router) y la misma vista rápida. «Agregar red» arriba; el router es el primer campo del panel (desde la ficha ya viene puesto).
- **`Redes1216AntesDespues`**: la captura del PM al lado de la lista de cambios.

### Preguntas para el PM (cada una con su recomendación)

1. **Avisos de IPv6: ¿uno solo agrupado?** Recomiendo sí, uno solo por lo que falta (no por plan), con la acción para crearlo y los planes desplegables.
2. **«No usar IPv6 en este router».** Para routers que no darán IPv6, ¿apagar el aviso? Recomiendo sí, como ajuste del router (◆), y que la cifra «IPv6» del resumen diga «No se usa».
3. **Calculadora: ¿rellena sola o con un botón «Calcular»?** Recomiendo sola, al escribir la red, con la marca «Rellenado» y sin pisar lo que la persona escribió.
4. **Qué rellena de fábrica.** Recomiendo gateway = primera IP utilizable y rango de la segunda a la última; con «Dejar IPs al inicio para equipos» (Ninguna de fábrica) para quien reserva las primeras.
5. **Red repetida o que se cruza: ¿se avisa antes de guardar?** Recomiendo sí, en el mismo campo mientras se escribe, con el router y el nombre de la otra red, «Abrir» y la siguiente red libre; «Agregar red» apagado hasta corregirla. El 409 al guardar queda solo para la carrera (otra persona la agregó al mismo tiempo) y dice lo mismo.
6. **Tipo «Gestión».** Hoy la API solo distingue pool y estático, y «pública» se calcula por la dirección. ¿Agregamos «Gestión» (antenas y equipos propios, no se entrega a clientes)? Recomiendo sí (◆), porque hoy esas redes se confunden con las de clientes y suman en las cifras.
7. **Dónde se agrega una red.** Recomiendo panel lateral (no ventana), desde la ficha del router y desde Direcciones IP con el botón arriba.
8. **«Red de acceso» dentro de «Red e IPs».** Recomiendo dejarla como tercera sección de la misma pestaña (cada VLAN dice qué red entrega), en vez de una columna aparte.

### Qué necesitaría la API (◆)

| ◆ | Pedido | Para qué | Quién |
| --- | --- | --- | --- |
| 1 | Red repetida o que se cruza antes de guardar. **Ya en curso en `agente/a4-redes-pool`** (sin commit al 16 dic): `GET /redes-ipv4/traslapes?cidr=&excluir_id=` (`redes.ver`) con `red_id`, `cidr`, `router_id`, `router_nombre`, `relacion` (`igual` \| `contiene` \| `dentro`) y `fuera_de_alcance` (sin red ni router si el usuario no tiene alcance). **Falta ◆:** `siguiente_libre` (la siguiente red libre del mismo tamaño, para «Usar 10.20.12.0/24») y el `nombre` de la red con la que choca | Aviso en el campo mientras se escribe, con el router y el nombre de la otra red | A4 (con A1) |
| 2 | 409 `red_traslapada` con el motivo. **Ya en curso en `agente/a4-redes-pool`:** `detail` «Esta red ya está agregada en el router «X»» o «Se traslapa con … del router «X»», `errors[]` en `cidr` y la extensión `traslape` con la otra red | Error al guardar con su motivo y «Abrir esa red» | A4 (con A1) |
| 3 | `GET /servicios?red_ipv4_id=` | «Ver sus servicios» desde la red | A1 |
| 4 | Ajuste del router «no usar IPv6» (`ipv6_desactivado`) que vacía los avisos de IPv6 de sus planes | Pregunta 2 | A1 |
| 5 | Uso de la red `gestion` (o `uso: clientes \| publica \| gestion`) que no entrega a clientes ni suma en las cifras de clientes | Pregunta 6 | A1 |
| 6 | `POST /routers/:id/ipv6-bloques` con `crear_pools_sugeridos: true` (una transacción, con los pools de `POST /ipv6-bloques/vista-previa`) | «Agregar bloque IPv6» crea el bloque y sus 2 pools en un paso | A1 |
| 7 | En `DireccionamientoRouter.planes[]`, los planes de cada aviso ya vienen; agrupar lo hace el panel (no hace falta API) | Aviso agrupado | A4 |

La calculadora (máscara, primera, última, broadcast, gateway y rango sugeridos) puede vivir en el panel sin API: `capacidadIpv4` ya existe en `apps/web/app/utils`. ◆1 la deja en un solo lugar si el PM prefiere que la sugerencia salga del servidor.

### Qué cubre ya `agente/a4-redes-pool`

A4 tomó los tres arreglos del reporte del PM (fila «Redes: avisar red repetida o traslapada, calculadora que rellena gateway y rango, y error con motivo al guardar» del tablero). Al 16 dic la rama no tiene commits propios, pero su copia de trabajo (`/home/user/wt-a4-redes`) ya trae: `GET /redes-ipv4/traslapes` y el 409 `red_traslapada` con el motivo en palabras, `errors[]` en `cidr` y la red con la que choca (◆1 y ◆2 de arriba, salvo la siguiente libre y el nombre de la red), y cambios en `RedIpv4Modal` (aviso y calculadora) con sus fixtures. Esta propuesta los dibuja dentro de «Agregar red» (`Redes1216AgregarRed`, estados `calc`, `mano`, `dup`, `trasl`, `err409`); A4 puede seguir con ellos en la ventana de hoy y pasarlos al panel lateral cuando el PM apruebe la reorganización, con los mismos textos. Lo demás (resumen, aviso agrupado de IPv6, secciones, lista, vista rápida, Direcciones agrupadas por router) queda para después de la aprobación.

## Auditoría de pantallas (aprobado 16 dic)

**Decisión del PM, 16 dic** («la vista de clientes podemos dejar los filtros y búsqueda como fixed o sticky así la lista es la que estaría teniendo scroll»): en las listas, el encabezado de la página, la búsqueda, los filtros y la cabecera de columnas quedan fijos; solo las filas tienen scroll dentro de su tarjeta, con la paginación fija al pie. Empieza en Clientes y se aplica a todas las listas con el patrón `Aud1216Listas`. En el teléfono, la búsqueda queda fija y los filtros se pliegan en un botón «Filtros (n)».

**Aprobado por el PM el 16 dic 2026** («apruebo todo como recomiendas, además las alertas es como recomendé, combinado mi favorito»): las 12 preguntas con la recomendación; avisos con el estilo «Combinado» (vidrio para rutina, sólido para lo importante; color por gravedad; botón principal del color de su gravedad).

Pedida por el PM el 16 dic 2026: «algunas pantallas aún no están centradas, formularios largos o mal pensados, vistas inconclusas o que no se entienden bien como el de generar facturas». Informe completo con la tabla por pantalla: `auditoria-2026-12-16.md`. Tableros en la página «Auditoría de pantallas 16 dic (aprobado)» de `canvas.json`, generador `generadores/auditoria_1216.py`, imágenes en `capturas/auditoria-1216/` (`antes/` = panel de hoy, `despues/` = propuesta). **Nada de esto es regla hasta que el PM lo apruebe.**

### Tableros

| Tablero | Qué cambia | Estados |
| --- | --- | --- |
| `Aud1216Facturacion` (+`Movil`) | «Generar las del mes» pasa a **«Facturación del mes»**: lo que el sistema ya emitió solo, lo que falta con su motivo y su botón (sin plantilla, libro cerrado, error, sin instalar), «Emitir ahora lo que se puede» con vista previa (a quién, cuánto, qué periodo, si certifica y si avisa), confirmación con números, avance en la isla, resultado con qué hacer, «al día» y error con «Reintentar». En Facturas el botón lleva a esta página con el número de lo que falta y «Correr corte» pasa al menú «⋯» | `p`: panel, previa, conf, curso, res, aldia, error, lista |
| `Aud1216EmitirPeriodo` (+`Movil`) | Facturas de un servicio por periodo vuelve al tablero aprobado `OperFacturasPeriodo`: periodos con su estado a la izquierda y «Así queda» a la derecha con el total y el botón con el monto; motivo y días para pagar solo con meses anteriores; el servicio sin instalar explica por qué y ofrece «Activar instalación» y «Ver la orden en Iris» | `p`: normal, anteriores, pendiente, hecho |
| `Aud1216ElegirEmpresa` (+`Movil`) | Una sola forma de pedir la empresa en lo que es de cada empresa: con «Todas», una fila por empresa con el estado de ese ajuste y «Abrir»; dentro, las pastillas de empresa. Reemplaza las 5 maneras de hoy (aviso azul, ámbar de «usted», rojo «Empresa requerida (X-Empresa-Id)» con «Reintentar», vacío con «Código: empresa_requerida · 422» y pantalla vacía) | `e`: todas, una, antes |
| `Aud1216Listas` (+`Movil`) | Pedido del PM del 16 dic («cuando tiene muchos datos y cambio de vistas, los indicadores de carga en las tablas no se ven, además que no sé si está cargando o no; consulto, puedo poder seleccionar cuántos items ver, está paginado o agrupado o lo que mejor rendimiento dé»): patrón único de listas con esqueleto del alto de la fila, barra fina y datos atenuados con «Actualizando…», «Ver 25 / 50 / 100» recordado por usuario y lista, «Mostrando 51–100 de 1,284» (o «hay más»), «Anterior / Siguiente», error de la página siguiente sin perder lo mostrado, vacío por filtro y vacío de verdad. Claro y oscuro | `s`: inicial, actualizando, datos, sintotal, errorpag, vaciofiltro, vacio, errorinicial; `tema` |
| `Aud1216Mensajes` (+`Movil`) | Pedido del PM del 16 dic («muestra un mensaje que ni es visible y dice conflicto, pero no indica por qué, además que está desbordado; considero que según la gravedad es como se deben mostrar ese tipo de alertas»): guía de los 5 niveles (campo, bloquea, sistema, advertencia, éxito), dónde va cada uno, reglas de ancho, salto de línea y contraste, traducción de `problem+json`, y «Editar cliente» en cada nivel. Claro y oscuro | `m`: guia, campo, bloquea, sistema, advertencia, exito, antes; `tema` |
| `Aud1216Avisos` (+`Movil`) | Avisos de la esquina según la decisión del PM del 16 dic (abajo): vidrio de rutina, sólido para lo importante, color por gravedad, botón principal del color de su gravedad, máximo 3 | `a`: todos, error, medias, exito, pila, importantes, info; `tema` |
| `Aud1216RegistrarCompra` (+`Movil`) | «Registrar compra» en tres secciones numeradas (la factura, qué compraste, IVA y pago), el XML o la foto primero (llena los campos con la marca «Del XML»), «Mes del IVA» como lista en palabras, la autorización de la SAT plegada en «Más datos», y «Así queda» con el botón y el monto; la factura repetida avisa en el mismo formulario | `p`: vacio, leido, error |

`{"notas":"no"}` oculta la anotación de estados en los tableros de escritorio.

### API que piden los tableros (marcas «◆»)

| Pedido | A | Para qué |
| --- | --- | --- |
| `GET /facturas/estado-periodo?periodo=&empresa_id=`: emitidas (cantidad, total, clientes), bonificadas, sin instalar y lo que falta agrupado por motivo (`listo_para_emitir`, `sin_plantilla`, `bloqueo_libro`, `error`) con sus servicios | A3 | El panel de «Facturación del mes». Hoy solo existe `GET /facturas/corridas` (la última corrida por empresa) |
| Vista previa de `POST /facturas/generar` (`?simular=true` o `POST /facturas/generar/simular`): facturas, total, clientes, lista con monto y nota (saldo a favor, precio especial, adicionales), FEL y aviso | A3 | «Emitir ahora» con números; ya estaba pedido en `a4.md` (1 dic) |
| `POST /facturas/generar` devuelve `corrida_id`; `GET /facturas/corridas/:id` con avance y `errores[]` (servicio, cliente, motivo en palabras) | A3 | Avance real en la isla y «qué hacer» por cada error; hoy solo llega `errores: 2` |
| `POST /facturas/generar` con `servicios[]` | A3 | «Reintentar esta» sin volver a correr todo |
| `GET /facturas?corrida_id=` | A3 | «Ver las 8 facturas» de esa corrida |
| `total` opcional en las respuestas paginadas (`?con_total=1`): exacto hasta 10 000 filas y, desde ahí, `total_aproximado: true` con la estimación del planificador | A1, A3, A5, A6 (cada dueño de su lista) | «Mostrando 51–100 de 1,284»; sin él, «hay más» |
| Que todas las listas usen `reglasPaginacion` (`limit` de 1 a 200) y que los catálogos que hoy se piden con `limit: 200` de una vez (routers, productos, técnicos, QoS, puntos de acceso) devuelvan `nextCursor` y se recorran | Todos | «Ver 25 / 50 / 100» en todas las listas y que nada se pierda pasando de 200 |
| `type` estable en cada 409 y 422 de negocio (hoy varios llegan con `title: Conflicto` y `detail` técnico) | Todos | Traducir cada problema a texto simple en el panel |
| Estimado por plantilla de los próximos inicios de periodo | A3 | «Próximos periodos» (puede quedar fuera en la primera versión) |
| Estado resumido por empresa de cada ajuste por empresa (FEL, cajas, reglas de cobro…) | A1/A3 | Las filas de «Elegir empresa»; mientras no exista, la fila muestra solo nombre, NIT y «Abrir» |

### Preguntas para el PM (cada una con su recomendación)

1. **«Generar las del mes» no hace lo que parece.** El sistema ya emite solo cada hora la factura de cada servicio cuyo periodo empezó; por eso el botón casi siempre dice «0 facturas emitidas» y la ventana dice algo falso («lo mismo que hace el cron el día 1»). Recomiendo cambiarlo por la página «Facturación del mes» del tablero, donde se ve qué se emitió, qué falta y por qué, y el botón solo emite lo que se puede emitir ya.
2. **Dónde vive «Facturación del mes».** Recomiendo en el menú Facturación, debajo de Facturas, y en Facturas un botón con el número de lo que falta. Solo la ven quienes tienen `facturas.generar` (admin y contabilidad).
3. **«Correr corte» junto a los botones de facturas.** Confunde: no es de facturación sino de cortar servicios. Recomiendo moverlo al menú «⋯» de Facturas (y a Día a día) con su confirmación con resumen.
4. **Adelantar el mes para todos.** La API acepta «facturar hasta» una fecha. Recomiendo no ponerlo en la primera versión: adelantar se hace por servicio en «Emitir por periodo». Si se quiere para todos, sería otra opción en la vista previa.
5. **Pantallas que piden empresa.** Recomiendo que con «Todas» se vea la lista de empresas con su estado y «Abrir» (tablero `Aud1216ElegirEmpresa`), nunca un error rojo ni «Reintentar»; con una sola empresa se entra directo.
6. **Textos técnicos a la vista** (códigos de cuenta «1.1.10.01», huellas sha256, «X-Empresa-Id», «code_challenge», «Regex», «falso», «true», «empresa_requerida · 422»). Recomiendo quitarlos de la vista normal y dejarlos en «Detalle técnico» plegado solo en contabilidad, bitácora e integraciones.
7. **Tú o usted.** El panel trata de tú, pero hay pantallas en usted («Elija», «Agregue»). Recomiendo tú en todo el panel.
8. **Paginación de las listas.** Recomiendo páginas con «Anterior / Siguiente» y «Ver 25 / 50 / 100» (50 de fábrica, recordado por usuario y por lista) en la computadora y en el teléfono, y no «Cargar más» ni desplazamiento infinito: la tabla nunca pasa de 100 filas (rápida en el teléfono y con la vista rápida abierta), no se pierde la posición ni la selección, y es lo que ya usan 65 listas. «Cargar más» queda solo donde ya está (Conectados ahora, Tareas, Respaldos).
9. **Total de filas.** Recomiendo pedir a la API el total como opción y aproximado en las listas grandes («Mostrando 51–100 de unas 12,000»); mientras no exista, «Página 3 · hay más».
10. **Mensajes según su gravedad.** Recomiendo aprobar los 5 niveles del tablero `Aud1216Mensajes`: el error que bloquea se queda dentro de la tarjeta hasta resolverse (nunca un toast que se va solo), nunca sale solo «Conflicto» o «Error», y la traducción de los problemas se hace en un solo lugar del panel.
11. **Qué avisos son «importantes» (sólidos).** Recomiendo la lista de abajo; todo lo demás es de rutina (vidrio).
12. **Registrar compra en secciones con el XML primero.** Recomiendo aprobar el tablero; el mismo patrón (secciones numeradas, «Así queda» a la derecha, botón con el monto) se usa después en Nuevo plan, Nueva promoción y Agregar instancia de SmartOLT.

### Decisión del PM: avisos de la esquina (16 dic 2026)

- Primero: «unas sí pueden ser vidrio, otros sólido, es según lo que se necesite o según la gravedad del mensaje». Propuesta «combinado» de https://claude.ai/artifact/LaQve5kWpU8nAufxkSrVL2.
- Ajuste: «también pueden haber sólido, no necesariamente por errores».

Regla final:

- **El estilo sale de la importancia:** vidrio de la identidad Horus (translúcido, ícono en círculo y barra de tiempo del color del estado) para lo de rutina; sólido para lo que necesita atención. Los de vidrio se van solos (éxito e información 5 s, «salió a medias» 8 s con borde ámbar) y se pausan con el cursor encima; **los sólidos no se cierran solos**.
- **El color sale de la gravedad:** verde éxito, azul (celeste `sky` del sistema visual) información, ámbar advertencia, rojo error. **El error que bloquea siempre es sólido rojo**, trae la acción para resolverlo y va además la alerta dentro de la tarjeta.
- En cada aviso, **el botón principal va del color de su gravedad** (relleno en el vidrio; blanco con texto del color en el sólido).
- **Máximo 3 apilados**, abajo a la derecha (380 px); el resto espera con «+ N avisos más». En el teléfono, a lo ancho y arriba de la barra de abajo.
- Tableros `Aud1216Avisos` y `Aud1216AvisosMovil`, claro y oscuro, 1280 y 390.

**Propuesta de eventos «importantes» (sólidos)**, por aprobar (pregunta 11):

| Gravedad | Evento del panel | Ejemplo |
| --- | --- | --- |
| Éxito (verde) | Caja cerrada y cuadrada; cierre de mes o de ejercicio; certificación en lote terminada; importación terminada; facturación del mes emitida a mano; conciliación de un extracto completa | «Caja cerrada y cuadrada», «50 facturas certificadas» |
| Información (azul) | Hay una versión nueva del panel; Iris u Horus se volvió a conectar; un proceso largo que el usuario dejó corriendo terminó en otra pantalla | «Hay una versión nueva del panel · Recargar» |
| Advertencia (ámbar) | El turno de caja vence en 10 min; FEL entró en contingencia; un router se cayó con clientes conectados; respaldo que no se pudo copiar fuera del servidor; la sesión vence en 5 min con cambios sin guardar; certificación en lote con fallos | «El turno vence en 10 min» |
| Error (rojo) | Todo error que bloquea una acción (409, 422 sin campo, 403, sin turno); el corte o la generación de facturas que falló; sin conexión con la API más de 30 s | «No se pudo anular la factura FAC-A 004512» |

De rutina (vidrio): guardado, cobro registrado, aviso enviado, lista actualizada, copiado, exportación lista, y todo «salió a medias» que no pide hacer nada ya (impresión fallida, aviso a Iris que se reintenta solo).

## Dashboard (aprobado 16 dic)

### Aprobado por el PM (16 dic 2026): lo que se construye

Respuestas del PM, textuales y en orden:

1. «el dashboard mejorarlo ya que mando un grupo de totales hasta abajo y en 1 sola card horizontal (se ve mal, se puede mejorar y organizar)»
2. «el degradado se ve bien, sería de mantenerlo pero compactarlo»
3. «además los contadores se pueden mejorar, integrarlos»
4. «los contadores me refería también a los que estaban hasta abajo»
5. «La B, pero separada, además la salud del router abajo también junto a la salud del sistema, lo que sí veo mal es que no tengan el mismo alto algunas cards»

La versión que se construye es **`Dashboard1216Final`** (escritorio, estados `{"e":"datos|cargando|error|parcial|vacio"}`) y **`Dashboard1216FinalMovil`** (teléfono, `{"e":"datos|cargando|error"}`), con las imágenes `capturas/dashboard-1216/final-*` (1280 y 390, claro y oscuro, y cada estado). Los demás tableros `Dashboard1216*` (propuesta, roles, variantes A y B) quedan como historia; donde difieran, manda `Final`. La vista por rol de `Dashboard1216Roles` sigue valiendo, con la tarjeta Red y la salud como se describe abajo.

**Lista final, de arriba abajo:**

1. **Franja en degradado compacta**, solo con el saludo: «Buenos días, Angel», fecha, empresa activa y «Datos al … ⟳»; ayuda y tema a la derecha; 80 px (52 px en una línea en el teléfono). Sin Cobrar ni Revisar comprobantes.
2. **Cuatro contadores en tarjetas separadas, del mismo alto** (variante B, «separada»): Cobro, Cartera, Clientes y servicios y Red, con 12 px entre ellas. Cada una: número grande, tendencia, línea de 12 meses y dos filas de detalle abajo. **Limitados, cortados y retirados** van dentro de «Clientes y servicios» como barra de partes y cápsulas con su cifra; cada una abre su lista filtrada, y el número de activos abre los activos.
3. **Red queda arriba solo como contador** (decisión del líder de diseño): «11 de 12 routers en línea», la cápsula roja «1 sin respuesta», cuántos servicios quedan sin navegar, conectados ahora y % de servicios en línea. No dice qué router falla ni desde cuándo: eso vive abajo, en «Salud de los routers», y «Ver» baja hasta ella. Se queda arriba porque es un total como los otros tres (la fila de contadores queda pareja) y porque un router caído es lo primero que hay que ver sin bajar; integrarla a Salud dejaría la red solo al fondo de la página.
4. **«Para hoy»** (lo pendiente, rojo primero, hasta 5 y «Ver N más») y **«Últimos pagos»**, del mismo alto. «Para hoy» sigue con «1 router sin respuesta» y su botón «Abrir»: es la acción del día; el estado de cada router está en Salud.
5. **Las dos gráficas de 12 meses** (aprobadas el 11 dic), del mismo alto.
6. **Al fondo, «Salud del sistema» y «Salud de los routers», del mismo alto.**
   - Salud del sistema (vuelve; con `sistema.ver_salud`): servidor y base de datos, colas, eventos, RADIUS, CoA y cortes, procesos automáticos y respaldos; procesador, memoria y disco; «Medido … · se actualiza cada 45 s».
   - Salud de los routers (nueva; con `routers.ver`): primero los que fallan («Sin respuesta · desde las 09:14 (hace 2 h 17 min) · 96 servicios» con «Abrir»), luego los que no se miden todavía (`en_linea: null`, «Sin medir») y los que están en línea con su último contacto; hasta 5 y «Ver los 12 routers». Sale de `GET /routers` (`en_linea`, `ultimo_contacto`).
   - Si el usuario solo tiene uno de los dos permisos, esa tarjeta ocupa la fila entera.
7. **Salen de Inicio:** Accesos rápidos (están en la cápsula del encabezado) y Registro del sistema (sigue en Sistema › Registro).
8. **Mismo alto en cada fila:** cada fila es una rejilla con `align-items: stretch` y cada tarjeta es una columna flexible con su pie («Ver todos…», filas de detalle) empujado abajo (`margin-top: auto`). Revisado en datos, cargando, error, falla parcial y empresa nueva, en claro y oscuro. En el teléfono, una columna con el mismo ritmo: 10 px entre tarjetas y 12 × 14 px de relleno en todas.
9. **Estados:** cargando (esqueleto de cada tarjeta, del mismo alto); error del resumen (alerta con «Reintentar» en lugar de los contadores y las gráficas, sin ningún total); falla de una parte (esa tarjeta dice el error con «Reintentar», del mismo alto que sus vecinas: Red arriba y Salud de los routers abajo); empresa nueva (qué va a aparecer, «Todo al día» y «Conectar router»).
10. **Por rol**, cada tarjeta con su permiso; admin y dueño con los contadores arriba, los demás con «Para hoy» primero; el cajero sigue entrando a su caja.

**Respuestas a las preguntas:** 1 sí (contadores por tema, separados); 2 sí; 3 resuelta (degradado compacto); **4 cambia: Salud del sistema se queda (junto a Salud de los routers), Accesos rápidos y Registro se quitan**; 5 sí (Red arriba como contador); 6 sí; 7 sí (por permiso); 8 se queda «Últimos pagos»; 9 la **B, separada**.

**Datos de API que faltan (◆):**

| Qué | Para qué | Dueño |
| --- | --- | --- |
| `cartera_vencida.mes_anterior` y `series[].vencido` en `GET /dashboard/resumen` | La tendencia y la línea de 12 meses de Cartera | A3 |
| Conteo de sesiones activas (`total` en `GET /sesiones?estado=activa`, o `red.conectados` en el resumen) | «Conectados ahora» en Red | A2 |
| Servicios sin navegar por router caído (`servicios` por router en `GET /routers`, o `red.servicios_afectados` en el resumen) | «96 servicios sin navegar» en Red y en Salud de los routers | A1 |
| Conteo de servicios por estado con `servicios.ver` (sin `reportes.ver`) | La tarjeta Servicios de soporte y técnico | A1/A3 |

Lo demás ya existe: `GET /dashboard/resumen`, `GET /reportes/altas-bajas`, `GET /routers` (`en_linea`, `ultimo_contacto`), `GET /promesas`, el contador de comprobantes, `GET /pagos` y la salud del sistema.

### Historia de la propuesta

Pedido del PM (16 dic 2026): «el dashboard mejorarlo ya que mando un grupo de totales hasta abajo y en 1 sola card horizontal (se ve mal, se puede mejorar y organizar)». Rama `lider/diseno-dashboard`; generador `generadores/dashboard_1216.py` (página «Dashboard: propuesta (16 dic)» de `canvas.json`); imágenes en `capturas/dashboard-1216/` (`antes-*` es el panel de hoy con los fixtures; `despues-*`, `estado-*`, `rol-*` y `cambios-*` son la propuesta). Solo diseño: no cambia código.

### Qué causaba el problema

- El grupo de totales de abajo es **«Servicios por estado»** (`apps/web/app/pages/index.vue`, `data-prueba="tablero-servicios"`): Activos, Limitados, Cortados y Retirados en una sola fila, dentro de una tarjeta a lo ancho, al final de Inicio, debajo de Últimos pagos, Accesos rápidos, Salud y Registro (la página mide unas 2½ pantallas en 1280×800).
- **Se apartó del diseño.** No está en ningún tablero aprobado: `NuevoInicio` (21 nov) tenía «Servicios activos» y «Suspendidos» como indicadores arriba, y `GraficasInicio` (Inicio compacto, aprobado el 11 dic) tiene 4 indicadores, 2 gráficas, «Para hoy» y «Lo último». En el código, la primera versión del tablero puso esa tarjeta y las gráficas al final; la PR #414 (11 dic) subió las gráficas junto a los indicadores y la tarjeta quedó sola abajo.
- De paso, el Inicio en código mezcla los dos tableros: conserva la bienvenida en degradado, Accesos rápidos, Salud y Registro de `NuevoInicio`, y le falta «Para hoy» del Inicio compacto (para admin no existe; los demás roles ven 3 tarjetas sueltas de «Día a día»). Los indicadores llevan una caja gris dentro de la tarjeta (regla 1 de la auditoría del 30 nov: un solo nivel de tarjeta).

### Qué cambia (tableros `Dashboard1216Cambios`, `Dashboard1216`, `Dashboard1216Roles`, `Dashboard1216Movil`)

1. **Bienvenida en degradado, compacta** (respuesta del PM, 16 dic): 80 px en lugar de 180, con el saludo, la fecha, la empresa activa y «Datos al … ⟳»; ayuda y tema a la derecha. Sin el botón Cobrar (ya está en el encabezado) ni «Revisar comprobantes» (está en «Para hoy»). En el teléfono, una sola línea de 52 px: «Buenos días, Angel · mié 16 dic» y el tema.
2. **Totales por tema, arriba, con tendencia** (4 tarjetas iguales): número grande, flecha contra el periodo anterior (verde si mejora, rojo si empeora) y línea de 12 meses; debajo, dos filas de detalle. Sin cajas dentro de la tarjeta.
   - **Cobro:** cobrado del mes, % de lo facturado con su barra, lo que falta; cobrado hoy y facturas emitidas. Sale de `GET /dashboard/resumen` (`mes`, `hoy`, `series`).
   - **Cartera:** vencido, facturas y clientes, total por cobrar; promesas activas y más de 60 días. La tendencia contra el fin del mes anterior es ◆.
   - **Clientes y servicios:** activos, +N en el mes (altas y bajas de `GET /reportes/altas-bajas`), barra de partes con limitados, cortados y retirados como enlaces a la lista filtrada; clientes al día. **Aquí entran los 4 totales que estaban abajo.**
   - **Red:** routers en línea y el que no responde (de `GET /routers`, `en_linea`), RADIUS y cortes; con una falla, barra roja a la izquierda. «Conectados ahora» es ◆.
3. **«Para hoy»** (como en el Inicio compacto) reúne lo que hay que atender, en rojo primero y luego ámbar e informativo, cada uno con su botón: router sin respuesta, promesas que vencen hoy, promesas por aprobar, comprobantes por revisar y, con `sistema.ver_salud`, fallas del sistema. Hasta 5 y «Ver N más». Al lado, **Últimos pagos** sin cambio.
4. **Salen de Inicio** Accesos rápidos (son los de la cápsula del encabezado y Alt+1…9) y Salud y Registro del sistema (lo que falla entra en «Para hoy»; el detalle sigue en «Sistema» del encabezado).
5. **Las dos gráficas de 12 meses** (las aprobadas el 11 dic, sin cambio) bajan a la tercera fila: las tarjetas ya dan la tendencia, y así «Para hoy» se ve sin bajar en 1280×800.
6. **Teléfono, una columna:** «Para hoy» (3 y «Ver 2 más»), Cobro, Cartera, Clientes y servicios, Red, una gráfica corta con Montos/Conteos y los últimos pagos.
7. **Estados:** cargando (esqueleto de cada tarjeta), error del resumen (alerta con «Reintentar» y ningún total; «Para hoy» y los pagos siguen porque vienen de otras lecturas), falla de una parte (solo esa tarjeta dice el error con «Reintentar»), y empresa nueva sin datos (qué va a aparecer y «Nuevo cliente» o «Importar datos»; «Para hoy» dice «Todo al día»).
8. **Por rol, cada tarjeta con su permiso** (decisión 2 sigue: admin y dueño con el panel financiero arriba; los demás con «Para hoy» primero): contabilidad ve Cobro, Cartera y Servicios (`reportes.ver`) y no Red; soporte ve Red (`routers.ver`) y no Cobro ni Cartera; lectura ve lo de admin sin botones que cambien algo y sin fallas del sistema; el cajero sigue entrando a su caja.

### API que falta (◆)

| Qué | Para qué | Dueño |
| --- | --- | --- |
| `cartera_vencida.mes_anterior` (vencido al cierre del mes anterior) y `series[].vencido` en `GET /dashboard/resumen` | La flecha y la línea de 12 meses de Cartera | A3 |
| Conteo de sesiones activas (`GET /sesiones?estado=activa` con `total`, o `red.conectados` en el resumen) | «Conectados ahora» en Red | A2 |
| Conteo de servicios por estado con `servicios.ver` (sin `reportes.ver`) | La tarjeta Servicios de soporte y técnico | A1/A3 |

Lo demás sale de lo que ya existe: `GET /dashboard/resumen`, `GET /reportes/altas-bajas`, `GET /routers`, `GET /promesas`, el contador de comprobantes, `GET /pagos` y la salud del sistema.

### Preguntas para el PM (cada una con su recomendación)

1. **¿Totales por tema en 4 tarjetas con tendencia (Cobro, Cartera, Clientes y servicios, Red) en lugar de la franja de abajo?** Recomiendo sí: los 4 estados del servicio entran en «Clientes y servicios» como barra y enlaces, y la franja desaparece.
2. **Orden para admin y dueño: ¿tarjetas primero y «Para hoy» después?** Recomiendo sí en la computadora (decisión 2: panel financiero; «Para hoy» se ve sin bajar en 1280×800 y las tarjetas con algo urgente llevan barra de color), y «Para hoy» primero en el teléfono y para los demás roles.
3. **Bienvenida en degradado: resuelta (PM, 16 dic).** Respuesta: «el degradado se ve bien, sería de mantenerlo pero compactarlo». Se mantiene el degradado, compacto: 80 px en la computadora (saludo, fecha y empresa) y una línea de 52 px en el teléfono, sin el botón Cobrar. Reemplaza la propuesta de dejar solo un título en una línea.
4. **¿Quitar Accesos rápidos, Salud y Registro del sistema de Inicio?** (Respondida por el PM: Salud se queda, junto a Salud de los routers; Accesos rápidos y Registro se quitan.) La recomendación era sí: los accesos ya están en la cápsula del encabezado, y lo que falla del sistema entra en «Para hoy» con su botón; el detalle sigue en «Sistema».
5. **¿Tarjeta nueva «Red» en Inicio?** Recomiendo sí para admin, soporte y lectura: un router caído es lo más urgente del día y hoy solo se ve dentro de Salud.
6. **¿Gráficas de 12 meses en la tercera fila?** Recomiendo sí: las tarjetas ya llevan su línea de 12 meses; las gráficas quedan igual que el 11 dic, solo bajan.
7. **¿Contabilidad y lectura ven los indicadores?** Hoy solo admin y dueño los ven aunque los dos tengan `reportes.ver`. Recomiendo que cada tarjeta dependa del permiso y no del rol (contabilidad: Cobro, Cartera y Servicios; lectura: todas, sin botones).
8. **«Para hoy» o «Lo último» a la derecha.** El Inicio compacto dibujaba «Lo último» (bitácora); el código tiene «Últimos pagos». Recomiendo dejar «Últimos pagos» (ya existe y el cajero lo usa) y no pedir una bitácora nueva para Inicio.

### Contadores integrados: variantes A y B (pedido del PM, 16 dic)

Pedidos del PM: «además los contadores se pueden mejorar, integrarlos» y «los contadores me refería también a los que estaban hasta abajo» (Activos, Limitados, Cortados y Retirados de «Servicios por estado»). Dos variantes para elegir; las dos con la bienvenida en degradado compacta, «Para hoy», Últimos pagos y las gráficas como arriba. Tableros `Dashboard1216VarA`, `Dashboard1216VarB` y sus `*Movil`; imágenes `capturas/dashboard-1216/varA-*` y `varB-*` (1280 y 390, claro y oscuro).

- **A (recomendada): los contadores dentro de la franja.** La franja crece a 120 px: saludo a la izquierda y 4 contadores separados por una línea blanca: Cobrado en diciembre, Cartera vencida, **Servicios por estado** y Routers en línea. Cada uno con número grande, etiqueta y flecha de tendencia; el color de alerta solo aparece cuando hay que atender (cápsula blanca con texto ámbar o rojo: «+6.4 % vs. nov.», «1 sin respuesta»). Tocar un contador abre su detalle. En «Servicios por estado», el número abre los activos y debajo van limitados, cortados y retirados como cápsulas con su cifra, cada una abre su lista filtrada. Debajo de la franja, una fila de tarjetas bajas (unos 140 px) con lo que el contador no dice, sin repetir el número: la línea de 12 meses, la barra de partes de los servicios, qué router falla y las filas de detalle. En el teléfono, el saludo en una línea y los 4 contadores en 2×2 dentro de la franja (servicios con sus 3 estados); las tarjetas bajas no van: cada contador abre su detalle.
- **B: un solo bloque con divisores.** Franja de 80 px solo con el saludo y, debajo, una sola tarjeta con 4 columnas separadas por una línea (no cuatro cajas): Cobro, Cartera, Clientes y servicios (activos, barra de partes y limitados, cortados y retirados como enlaces a su lista) y Red, cada una con número, tendencia, línea de 12 meses y dos filas de detalle. En el teléfono, el mismo bloque en 2×2.
- **Contraste (WCAG AA):** texto blanco sobre el degradado #4F46E5 (6.3:1), #4338CA (7.9:1) y #0E7490 (5.4:1); etiquetas en blanco al 92 % (≥ 4.6:1 en el tramo más claro); alertas en cápsula blanca con #B91C1C (6.5:1) o #B45309 (5.0:1). En oscuro, degradado #4338CA → #3730A3 → #155E75 (≥ 7:1) y cápsulas #0F172A con #F87171 o #FBBF24.

9. **¿Variante A o B?** Recomiendo **A**: es la que integra de verdad los contadores, como pidió el PM: lo más importante del día queda en la franja de color sin bajar, la franja no crece más de 120 px y los estados del servicio quedan junto a los demás contadores, no en una tarjeta aparte. B es más conservadora (mismo contenido que la propuesta anterior, en un bloque) y sirve si el PM prefiere la franja solo con el saludo.

## Adjuntar comprobante al cobrar (aprobado 16 dic)

**Aprobado por el PM el 16 dic 2026** («si»): reemplazar con motivo (el anterior queda en el historial), reducir fotos en el navegador, permisos `pagos.ver_comprobante` (admin, cajero, contabilidad, soporte) y `pagos.adjuntar_comprobante` (admin, cajero, contabilidad), y pasar los comprobantes a almacenamiento compartido (regla 14). Sin ajuste por empresa para hacerlo obligatorio. El PM pide ver junto a esto la certificación opcional en Cobrar (diseño combinado en `lider/diseno-certificacion-caja`).

Propuesta del 16 dic 2026 (rama `lider/diseno-adjunto-cobro`). El cajero adjunta la foto o el PDF del comprobante (boleta de depósito, captura de la transferencia, recibo de la remesa) al registrar el cobro en Cobrar (`/cobro`), o después desde el pago. Generador `generadores/adjunto_cobro.py`, página «Adjunto al cobrar (propuesta 16 dic)» de `canvas.json`, imágenes en `capturas/adjunto-cobro/` (`1280-claro` y `390-claro` con todos los estados; `*-oscuro` con los principales). Sigue `auditoria-2026-11-30.md` y la distribución del Cobrar aprobado (`NuevoCobro`, `NuevoCobroMovil`). Ese tablero del 21 nov ya dibujaba «Foto de la boleta (obligatoria)» en Depósito y «Captura del comprobante (opcional)» en Transferencia, pero nunca se construyó; las respuestas de abajo lo reemplazan: **opcional en todos**.

### Respuestas del PM (16 dic 2026)

Texto literal del PM:

1. ¿Opcional u obligatorio? → «opcional»
2. ¿Dónde aparece? → «en el pago, pero es cuando el pago es vía transferencias u depósitos, se puede agregar también después de haber hecho el pago»
3. ¿La remesa entra? → «sí, la remesa también»

Cómo queda:

- **Siempre opcional.** No hay ajuste por empresa para volverlo obligatorio (ver la pregunta 4, que queda abierta y no se dibuja).
- **Solo con Transferencia (mismo banco y ACH), Depósito (boleta y agente bancario) y Remesa.** Con Efectivo o Tarjeta el campo no aparece.
- **Solo en el pago.** No entra a Comprobantes (`/comprobantes`), que es la bandeja de revisión de lo que manda el cliente por el portal o Iris: el cajero ya validó el pago al cobrar y no hay nada que aprobar. Un comprobante del portal sigue su camino de siempre.
- **Se puede agregar después** desde la vista rápida o el detalle del pago, con auditoría (queda en la bitácora del pago con nombre y hora).

## Asignar cuentas de ingreso (aprobado 16 dic)

Aprobado por el PM el 16 dic 2026 con todas las recomendaciones («apruebo cuentas de ingreso como recomiendas»). Propuesta del 16 dic 2026 (rama `lider/diseno-asignar-cuentas`), **solo diseño, sin código de producto**. Pedido del PM: poder decir «la instalación va a esta cuenta», «el IPTV a esta otra». Generador `generadores/asignar_cuentas.py`, página «Asignar cuentas de ingreso (aprobado 16 dic)» de `canvas.json`, imágenes en `capturas/asignar-cuentas/` (`1280-claro-*` y `390-claro-*` con todos los estados; `*-osc-*` con los principales). Sigue `auditoria-2026-11-30.md`.

### Cómo se elige hoy la cuenta (en `main`, 1.41.0)

- `cuentaIngresoDeLinea` (`apps/api/app/billing/facturas.ts`): la `cuenta_codigo` de la línea si la tiene; si no, por tipo: `servicio` → `4.1.01 Ingresos por servicios de internet`, `mora` → `4.1.02 Recargos por mora`, lo demás → `4.1.03 Otros ingresos`. El asiento de la factura y las notas de crédito usan la cuenta **guardada en cada línea** (H50: la nota rebaja la cuenta de ingreso de la línea original).
- **Planes:** la mensualidad va siempre a 4.1.01 (también los planes de cable, IPTV y mixtos: T4 y las cuentas de cable e IPTV, P-N14 de `contratos/tipos-servicio.md`, siguen pendientes del contador). Los planes son compartidos entre empresas (`catalogo.cambiado` de plan lleva `empresa_id` null).
- **Conceptos de cargo** (`billing.conceptos_cargo`, por empresa): ya tienen `cuenta_codigo` obligatorio (sembrados en 4.1.03, fila 93 de localización §15) y lo validan con `exigirCuentaIngreso` (ingreso, imputable, activa y de la empresa o del plan). El permiso hoy es `facturas.configurar_conceptos`. Un concepto que no se factura (B11) va a la cuenta interna `4.3.01`.
- **Adicionales cobrados:** línea `otro` sin cuenta → 4.1.03. La ampliación v3 de `contratos/adicionales.md` y `suscripciones.md` ya prevé `core.adicionales.cuenta_codigo` (null = 4.1.03), aún no construida.
- **Fijas por código:** promoción de velocidad cobrada → 4.1.01; venta de equipo del inventario (`cobros_equipo`) → 4.1.03; descuentos → 5.1.01 contra la cuenta de la línea; lealtad 4.1.05 y 4.1.06.
- **Subcuentas (B7):** `POST /libro/cuentas` crea una subcuenta de la empresa dentro de un grupo (p. ej. 4.1 → `4.1.07`, el siguiente número libre); `libro.crear_cuenta` lo tienen admin y contabilidad.
- **Impuestos y DTE:** todo lo de 4.1 es gravable al 12 % salvo lo que el concepto marque sin IVA; DTE `FACT` (o `FPEQ` en pequeño contribuyente), con «bien o servicio» por línea. La cuenta no cambia nada de esto: solo dónde cae el ingreso en el libro.

### Qué se propone

- **Una pantalla nueva:** Ajustes › Facturación y cobro › «Cuentas de ingreso» (`/configuracion/cuentas-ingreso`), por empresa (selector arriba), con el aviso celeste «Solo cambia lo que se facture desde ahora. Lo ya facturado se queda en su cuenta» y cuatro pestañas segmentadas:
  - **La de siempre:** una cuenta por tipo de cobro (mensualidad de internet, de cable y de IPTV; servicios adicionales; conceptos de cargo), con cuántos la siguen y «Cambiar». Cable e IPTV muestran «Falta la cuenta del contador» mientras P-N14 esté abierta. Abajo, **«Fijas del sistema»** con candado: mora 4.1.02, promoción de velocidad (la de su plan), cargo que no se factura 4.3.01 (B11, cuenta interna), descuentos 5.1.01 y lealtad.
  - **Planes · Conceptos de cargo · Adicionales:** cada uno con su cuenta («La de siempre» en gris o «Propia» en índigo, con quién y cuándo la cambió), buscador, filtro Todos / Con cuenta propia / La de siempre y «Cambiar». Un combo (mixto) tiene una cuenta por componente.
- **Cambiar una cuenta** (ventana corta): «Usar la de siempre» u «Otra cuenta» con un selector con buscador (solo las cuentas permitidas, del plan y de la empresa por separado) y el resumen «Desde: la próxima factura · Lo ya facturado: no cambia · Empresa: solo esta». Nivel 0 de confirmación: se guarda y la isla ofrece «Deshacer».
- **Crear la subcuenta ahí mismo:** si la búsqueda no encuentra nada, «Crear una subcuenta en 4.1» abre en la misma ventana el nombre (el grupo ya puesto) y «Se crea como 4.1.10 y solo la ve esta empresa»; «Crear y usar» la crea con `POST /libro/cuentas` y la asigna. Necesita `libro.crear_cuenta`.
- **Varios planes a la vez:** casillas en Planes y la isla «3 planes elegidos · Cambiar cuenta · Usar la de siempre».
- **El campo en los formularios** (tablero `CuentasIngresoFormularios`): «Cuenta de ingreso» con **«Usar la de siempre» marcado de fábrica** en el plan (en «Precio y cobro», con la empresa activa y lo que usa la otra empresa), en el concepto de cargo y en el adicional. Sin permiso se ve con candado y «La elige contabilidad». Un concepto que no se factura dice «No aplica: va a 4.3.01».
- **Lo ya facturado no cambia** (libro inmutable): la cuenta se fija en la línea al emitir; las notas de crédito de facturas viejas usan la de la factura original. La pantalla y cada formulario lo dicen.
- **Multiempresa:** la cuenta es de cada empresa, también para los planes compartidos.
- **Estados:** con datos, vacío por pestaña, error con «Reintentar» (sin mostrar cuentas), cargando, solo lectura, cuenta inactiva (422 en el campo) y conflicto de versión (isla con «Volver a cargar»). Teléfono: `CuentasIngresoMovil`.


### Tableros

| Tablero | Qué muestra | Estados (`render.js`) |
| --- | --- | --- |
| `AdjCobro` | Cobrar (`/cobro`): campo «Comprobante (foto o PDF)» con «Opcional», debajo del número de boleta, referencia o código de la remesa. Arrastrar o elegir archivo, miniatura con «Ver» y «Quitar», subiendo con su avance (Cobrar espera y dice «Subiendo el comprobante… 62 %»; cancelar la subida deja cobrar sin él), tipo no permitido, más de 5 MB, se cortó la subida con «Reintentar» («Si cobras ahora, el pago queda sin comprobante») y «¡Cobro listo!» con el adjunto. Efectivo y Tarjeta sin el campo | `{"met":"deposito\|transferencia\|efectivo\|tarjeta"}`, `{"tp":"boleta\|agente\|remesa"}`, `{"a":"vacio\|arrastrar\|subiendo\|listo\|pdf\|err_tipo\|err_tamano\|err_red\|cobrado"}` |
| `AdjCobroMovil` | El cobro en el teléfono con «Tomar foto» (cámara trasera) y «Elegir archivo»; foto lista con Ver, Tomar otra y Quitar; subiendo; más de 5 MB; sin señal con «Reintentar»; cobro listo; efectivo sin el campo | `{"p":"vacio\|subiendo\|listo\|err_tamano\|err_red\|cobrado\|efectivo"}` |
| `AdjPago` | Facturación › Pagos con el clip en la fila y el filtro «Con y sin comprobante»; vista rápida del pago con la sección Comprobante: miniatura, «Ver» (visor con acercar, girar y descargar) y «Descargar»; sin comprobante con «Agregar comprobante» (ventana de nivel 1 con resumen); subiendo (y la isla); error con «Reintentar» (misma `Idempotency-Key`); agregado (isla con «Ver»); reemplazar con motivo (pregunta 1); pago anulado (el archivo se queda y se puede ver; no se agrega ni se reemplaza); sin permiso para verlo | `{"v":"con\|visor\|sin\|agregar\|subiendo\|error\|hecho\|reemplazar\|anulado\|sinpermiso"}` |
| `AdjPagoMovil` | El pago en el teléfono con su comprobante, visor a pantalla completa, agregar después con «Tomar foto», subiendo, error, anulado y sin permiso | `{"p":"con\|visor\|sin\|agregar\|subiendo\|error\|anulado\|sinpermiso"}` |

Todos aceptan `{"tema":"osc"}`; los de escritorio, `{"notas":"no"}`. El detalle completo del pago (`/pagos/:id`) lleva la misma sección Comprobante que la vista rápida. Confirmaciones (regla de 4 niveles): adjuntar al cobrar no pide confirmación (va con el cobro); agregar después confirma con resumen (nivel 1); reemplazar pide motivo (nivel 2).

### Preguntas para el PM (cada una con su recomendación)

1. **Reemplazar un comprobante equivocado.** Si el cajero sube una foto borrosa o de otro pago, hoy no habría cómo corregirlo. Recomiendo permitir «Reemplazar» con motivo (nivel 2): el anterior no se borra y queda en el historial del pago como «reemplazado». Dibujado en `AdjPago` `{"v":"reemplazar"}`.
2. **Fotos grandes de la cámara.** Una foto del teléfono puede pasar de 5 MB. Recomiendo que el panel reduzca la foto en el navegador antes de subirla (lado mayor de 2000 px, JPG) y que el límite de 5 MB solo frene PDF o archivos ya muy pesados; así el cajero casi nunca ve el error.
3. **Quién ve y quién agrega.** Recomiendo dos permisos nuevos: «Ver comprobante del pago» (`pagos.ver_comprobante`) para admin, cajero, contabilidad y soporte, y «Agregar comprobante a un pago» (`pagos.adjuntar_comprobante`) para admin, cajero y contabilidad. Adjuntar en el mismo cobro solo pide `pagos.registrar`. Lectura no ve el archivo (puede traer números de cuenta del cliente).
4. **Ajuste por empresa para exigirlo.** El PM dijo «opcional»; no se dibuja. Recomiendo no hacerlo ahora y volver a preguntarlo solo si contabilidad lo pide al conciliar.

### Lo que necesitaría la API (no se construye en esta propuesta)

- **Almacenamiento compartido (regla 14).** Hoy `billing/comprobantes_archivos.ts` escribe en `COMPROBANTES_DIR`, una carpeta local (en Docker, el volumen `comprobantes` montado en `api` e `importacion-worker` del mismo servidor). Con dos servidores de API, un archivo subido en uno no existe en el otro. Hace falta una capa de almacenamiento compartido (compatible con S3, p. ej. MinIO o el del proveedor, por empresa si se pide; o un volumen de red montado en todas las instancias) detrás de `guardar/leer/borrarHuérfano`, y mover a ella los comprobantes del portal, los de caja chica y los de depósitos, no solo los nuevos. Incluirla en los respaldos (hoy `tar` de `/comprobantes`).
- **Subida aparte:** `POST /api/v1/pagos/adjuntos` (multipart `archivo`, `Idempotency-Key`) → `{ adjunto_id, nombre, tipo, tamano, sha256 }`. Valida con lo de hoy: tipo por la firma (JPEG, PNG, WebP, PDF) y 5 MB (422 `archivo_tipo_no_permitido`, 413/422 `archivo_muy_grande`). Así la barra de avance y «Reintentar» no tocan el cobro. Un adjunto sin usar se limpia con un cron de huérfanos (no es dato contable).
- **Cobrar con adjunto:** `POST /api/v1/pagos` acepta `comprobante_adjunto_id` opcional solo con `metodo` ∈ `transferencia`, `ach`, `deposito`, `agente`, `remesa` (422 `comprobante_no_permitido_metodo`, 422 `adjunto_no_encontrado` o de otro usuario o empresa). Permiso: `pagos.registrar`.
- **Agregar después:** `POST /api/v1/pagos/:id/comprobante` (`adjunto_id`, `Idempotency-Key`), acción `pagos.adjuntar_comprobante` (auditada con pago, archivo, sha256 y origen `despues`). 409 `pago_con_comprobante` si ya tiene uno, 409 `pago_anulado`, 422 por método.
- **Reemplazar (si se aprueba la pregunta 1):** `POST /api/v1/pagos/:id/comprobante/reemplazar` (`adjunto_id`, `motivo`), acción y permiso `pagos.reemplazar_comprobante`.
- **Ver y descargar:** `GET /api/v1/pagos/:id/comprobante` (`?descargar=1` para `Content-Disposition: attachment`), permiso `pagos.ver_comprobante`; con el pago anulado sigue respondiendo.
- **Campos:** `GET /pagos` y `GET /pagos/:id` agregan `comprobante: { id, nombre, tipo, tamano, subido_por, subido_en, origen: 'cobro' | 'despues' } | null` (y `comprobantes_anteriores[]` si se aprueba reemplazar); `GET /pagos?con_comprobante=si|no`.
- **Tabla:** `billing.pagos_comprobantes` (pago_id, empresa_id, ruta, tipo, tamano, sha256, nombre, subido_por, origen, reemplaza_id, motivo, creado_en), solo inserciones: nada se borra, tampoco al anular el pago. Aparte de `billing.comprobantes` del portal, para que no aparezca en `/comprobantes`.
- **Permisos nuevos** en `apps/api/app/core/permisos.ts` y en las semillas de roles: `pagos.ver_comprobante`, `pagos.adjuntar_comprobante` (y `pagos.reemplazar_comprobante` si se aprueba).
- **Evento:** no hace falta uno nuevo. Adjuntar no cambia el estado del pago ni mueve dinero y no hay quién lo consuma; basta la auditoría. Si Iris lo pide más adelante, se agrega `pago.comprobante_agregado` (pago_id, empresa_id, cliente_id, comprobante_id, origen; nunca el archivo).
- **Multiempresa:** el archivo toma la `empresa_id` del pago y solo se sirve dentro de esa empresa.

## Certificación opcional al cobrar (aprobado 16 dic)

**Aprobado por el PM el 16 dic 2026** («apruebo la certificación opcional como recomiendas»): las 8 preguntas quedan con la recomendación. El plazo del IVA sigue por confirmar con el contador (mientras tanto, mismo mes del cobro y ámbar desde 7 días; Argos no certifica solo).

### Cambio del PM del 16 dic (el interruptor va en la confirmación del cobro)

Texto literal del PM: «me refería cuando cobrar y aparece el modal de confirmación, en ese paso podemos agregar ese interruptor». **Reemplaza al cambio anterior** («el interruptor va en el indicador de la caja», abajo, que queda solo como historial) y a la pregunta 7 («arriba del botón verde»):

- **El indicador de la caja vuelve a ser solo caja, cajero y turno**, sin interruptor y sin desborde: ancho máximo, caja y cajero recortados con «…» y el nombre completo en el globo; el buscador es el que cede (A4 corrige el desborde de hoy en `agente/a4-cobro-fixes`).
- **El comprobante (foto o PDF) se queda en la pantalla de Cobrar**, como se aprobó en `AdjCobro`.
- Al tocar «Cobrar» se abre la **confirmación del cobro** (la construye A4 en `agente/a4-cobro-fixes`): resumen con cliente, facturas, método (con la boleta o la referencia), recibido y vuelto (en efectivo) y total; si hay adjunto, su **miniatura con «Comprobante adjunto»** y «Ver»; botones «Volver» y «Confirmar cobro».
- **Debajo del resumen va el interruptor «Certificar factura (FEL)»**, con las mismas reglas: empresa opcional, caja «El cajero elige» y el permiso `pagos.elegir_certificacion`; viene como diga la caja («Cómo viene el interruptor»).
- **Si lo apagas**, en la misma ventana aparece «¿Por qué no se certifica? (opcional)» con las tres opciones fijas («No la pidió», «La certifico luego», «Falta el NIT») y el botón cambia a **«Confirmar cobro sin certificar»**. El botón verde de Cobrar sigue diciendo «Cobrar Q 400.00».
- **Sin interruptor**, la ventana dice **«La factura se certifica al cobrar»** (empresa obligatoria, caja automática, o caja «El cajero elige» y el cajero sin el permiso) o **«La factura se certifica después»** (caja «Después»). **Con la FEL apagada no sale nada.**
- **Teléfono:** la confirmación es una **hoja que sube desde abajo** con el mismo contenido y «Volver» y «Confirmar cobro» abajo.
- Tableros `CertCajaCobrar` y `CertCajaCobrarMovil` (estado `{"m":"conf|no"}`: la confirmación abierta o solo Cobrar); imágenes `confirmar-cobro-*` y `cobrar-pantalla-*` en `capturas/certificacion-caja/`. Las imágenes `cobrar-combinado-*` y `cobrar-motivo-menu-*` del cambio anterior se borraron.

### Cambio del PM del 16 dic (el interruptor va en el indicador de la caja) · REEMPLAZADO por el cambio de arriba

Texto literal del PM: «en ese indicador puede ir el switch de factura opcional». Se refiere al indicador de la caja y el turno de arriba en Cobrar (la cápsula junto al buscador que muestra la caja, el cajero y si el turno está abierto). Reemplaza la pregunta 7 («factura electrónica arriba del botón verde»):

- **El interruptor «Certificar factura (FEL)» va dentro de esa cápsula**, a la derecha de la caja y el cajero, separado por una línea. Ya no hay zona FEL arriba del botón verde. Mismas reglas: solo con empresa opcional, caja «El cajero elige» y el permiso `pagos.elegir_certificacion`.
- Sin interruptor, la cápsula dice **«Factura: se certifica»** (empresa obligatoria, caja automática o sin el permiso) o **«Factura: después»** (caja «Después»). Con la FEL apagada no aparece nada: la cápsula solo muestra la caja y el turno.
- **Al apagarlo**, la cápsula dice «Sin certificar» en ámbar y junto al interruptor aparece un botón chico (▾) que abre un **menú pequeño** con el motivo opcional: «No la pidió», «La certifico luego», «Falta el NIT» o «Sin motivo» (se abre solo al apagarlo; el motivo elegido se ve en el globo del botón). El botón verde sigue diciendo «Cobrar Q 400.00 sin certificar». Así la columna del cobro queda como en `AdjCobro` y el motivo ya no le quita lugar al comprobante.
- **Sin desborde** (el indicador de hoy se desborda; A4 lo corrige aparte en `agente/a4-cobro-fixes`): la cápsula tiene un ancho máximo; el nombre de la caja y el del cajero se recortan con «…» y el nombre completo sale en el globo; el buscador es el que cede ancho. Dibujado con nombres largos («Caja Central de Cobros · Mercado Norte de Chimaltenango», «Karla Margarita Ruiz Hernández») en 1280 y 390. En el teléfono la cápsula va a lo ancho, debajo del título, y el menú del motivo se abre debajo de ella.
- Tableros `CertCajaCobrar` y `CertCajaCobrarMovil` (estado nuevo `{"m":"no|menu"}` para el menú del motivo); imágenes `cobrar-combinado-*`, `cobrar-motivo-menu-*`, `cobrar-fel-obligatoria-*`, `cobrar-fel-apagada-*` en `capturas/certificacion-caja/`.

Propuesta del 16 dic 2026 (rama `lider/diseno-certificacion-caja`). Respuesta a la pregunta del PM de hoy: «la parte de la certificación opcional no la ve integrada». Es correcto: el 9 dic se escribió el contrato `.claude/integration/contratos/certificacion-en-caja.md` («Certificar al cobrar: opcional por empresa, por caja y por operador»), pero quedó como diseño para decisión, sin tableros y sin construir (fases C1 a C3). Estos tableros lo vuelven pantallas; el contrato pasa a «**aprobado por el PM el 16 dic 2026** con las 8 recomendaciones; tableros en `lider/diseno-certificacion-caja`».

Generador `generadores/certificacion_caja.py`, página «Certificación opcional al cobrar: aprobado (16 dic)» de `canvas.json`, imágenes en `capturas/certificacion-caja/` (1280 y 390, claro y oscuro). Sigue `auditoria-2026-11-30.md` y los tableros aprobados de Cobrar (con el adjunto del comprobante, `AdjCobro`), Cajas (`B11*`), cierre de caja (`NuevoCierreCaja`) y Fiscal (`ContaFiscal`). Parte de lo que ya está en `main`: el modo FEL de la empresa (`obligatoria`, `opcional`, `desactivada`) y «primero se cobra y después se certifica» (`localizacion-fiscal.md` §8, `fel-establecimientos.md` R2), «Certificar» a mano (`POST /facturas/:id/certificar`) y en lote (`POST /fel/lotes`), y la caja sin factura (B11), que no cambia: nunca certifica y no tiene este ajuste.

### Cómo queda, en palabras simples

- **Tres niveles; manda el más estricto.** La empresa dice si la factura electrónica es obligatoria, opcional o está apagada. Cada caja con factura dice cuándo certifica. Y solo quien tiene el permiso «Elegir si se certifica al cobrar» decide en el momento.
- **La caja** (Finanzas › Bancos › Cajas y efectivo › Cajas › una caja), sección «Certificación al cobrar»: **Automática** (de fábrica, como hoy), **El cajero elige** (con «Cómo viene el interruptor»: encendido o apagado) o **Después** (no certifica al cobrar; contabilidad certifica más tarde). Con la empresa **obligatoria** solo queda Automática: las otras dos salen apagadas con el candado y la frase «No se puede: la factura electrónica de Redes del Valle es obligatoria», y si alguien intenta pasar la empresa a obligatoria con cajas que no certifican siempre, no se guarda y se listan esas cajas con «Pasar a Automática» (422 `certificacion_incompatible`). Con la FEL **apagada** el ajuste no aparece.
- **Cobrar** (el mismo Cobrar con el adjunto aprobado): la factura electrónica va en la confirmación del cobro, debajo del resumen (cambio del PM del 16 dic, arriba). El interruptor «Certificar factura (FEL)» solo aparece con empresa opcional, caja «El cajero elige» y el permiso. Al apagarlo se elige un motivo corto (opcional) en la misma ventana: «No la pidió», «La certifico luego», «Falta el NIT»; y el botón dice «Confirmar cobro sin certificar». Sin interruptor, la ventana dice «La factura se certifica al cobrar» (caja automática, sin el permiso o empresa obligatoria) o «La factura se certifica después». Con la FEL apagada no hay nada.
- **Convive con el adjunto así:** el comprobante (foto o PDF) depende del **método** (solo transferencia, depósito o remesa, siempre opcional) y va con los datos del método; la factura electrónica depende de **la empresa y la caja** y se decide en la confirmación del cobro, donde también se ve la miniatura del comprobante. No se mezclan: con efectivo no hay comprobante pero sí interruptor; con FEL apagada hay comprobante y no hay interruptor.
- **Después de cobrar** (el recibo y la ficha del pago): el bloque «Factura electrónica (FEL)» con cada factura y su estado; «Certificar ahora» mientras no esté certificada (permiso «Certificar facturas», la acción de hoy). Estados: certificando, certificada (se imprime la factura), rechazada por la SAT con el mensaje y «Reintentar» (y «Corregir el NIT»), en cola (el certificador no responde: se certifica sola) y sin permiso. En la ficha del pago va junto al comprobante adjunto (Ver y Descargar, o «Agregar comprobante»). Sin certificar, el cliente se lleva su recibo y la factura se le entrega cuando se certifique.
- **Fiscal › «Por certificar»** (para contabilidad): la alerta arriba del tablero fiscal, lo cobrado sin certificar con su antigüedad (0–7, 8–15, 16–30, más de 30 días), por caja, por cajero (cuántas no certificó de sus cobros y con qué motivo) y por factura, «Certificar» por caja o lo elegido (en lote, con su avance), y el **cuadre con la cuenta 2.1.11 IVA por certificar**: IVA de lo cobrado sin certificar + IVA de los avisos de cobro aún sin pagar = saldo de 2.1.11 en el libro. Si no cuadra, se dice por cuánto y que detiene el cierre del mes (la revisión de cierre que ya existe). El número de cuenta solo sale aquí, nunca en las pantallas del cajero.
- **Cierre de caja**, paso «Revisar»: además de los métodos, «Facturas de este turno»: certificadas y sin certificar con su total. No detienen el cierre; quedan en Fiscal › Por certificar.

### Tableros

| Tablero | Qué muestra | Estados (`render.js`) |
| --- | --- | --- |
| `CertCajaAjuste` (+`Movil`) | Cajas y efectivo › Cajas con la columna «Certifica» y el panel de la caja con «Certificación al cobrar»: las tres opciones, «Cómo viene el interruptor», obligatoria bloqueada, FEL apagada sin el ajuste, 422 al guardar, confirmar «Después» (nivel 1) e isla «Guardado» con «Deshacer» | `{"m":"cfgp\|conf\|err\|hecho\|no"}`, `{"emp":"opc\|obl\|des"}`, `{"c":"auto\|elige\|despues"}`, `{"def":"on\|off"}`; teléfono `{"p":"cfg\|obl\|des\|err\|despues\|hecho\|modo"}` |
| `CertCajaModoFel` | Ajustes › Factura electrónica: pasar la empresa a «Obligatoria» con cajas que no certifican siempre → «No se cambió» con la lista y «Pasar a Automática» | `{"m":"no\|err"}` |
| `CertCajaCobrar` (+`Movil`) | **Cobrar combinado** con el adjunto aprobado: comprobante opcional según el método en Cobrar; al tocar «Cobrar», la confirmación con el resumen, la miniatura del comprobante y el interruptor FEL (cambio del PM del 16 dic); indicador de caja sin desborde con nombres largos; opcional con «El cajero elige», FEL obligatoria, FEL apagada, efectivo sin adjunto; interruptor apagado con motivo; caja automática, caja «Después» y sin permiso | `{"esc":"opc\|obl\|des\|efe"}`, `{"m":"conf\|no"}`, `{"t":"on\|off"}`, `{"mo":"nada\|nopidio\|luego\|nit"}`, `{"v":"elige\|auto\|despues\|sinperm"}`, y los de `AdjCobro`: `{"met":…}`, `{"tp":…}`, `{"a":…}` |
| `CertCajaRecibo` (+`Movil`) | Cobro registrado con su recibo, el comprobante adjunto y el bloque FEL con «Certificar ahora»; la pestaña «Factura» se imprime al certificarse | `{"s":"sin\|cert\|ok\|error\|cola\|lect"}` |
| `CertCajaPago` | Facturación › Pagos con la columna «SAT» y el filtro «Sin certificar»; ficha del pago con el comprobante adjunto y el bloque FEL | `{"s":…}`, `{"adj":"con\|sin"}`, `{"m":"si\|no"}` |
| `CertCajaPendientes` (+`Movil`) | Fiscal › «Por certificar»: alerta, antigüedad, por caja, por cajero, por factura con selección (isla), certificar en lote (nivel 1 y avance en la isla), cuadre con 2.1.11 y su descuadre, vacío, error con «Reintentar» (sin totales), cargando y solo lectura | `{"g":"caja\|cajero\|facturas"}`, `{"m":"no\|lote\|proc\|sel"}`, `{"e":"ok\|vacio\|error\|cargando"}`, `{"cu":"ok\|desc"}`, `{"pm":"lectura"}`; teléfono `{"p":"lista\|detalle\|proc\|vacio\|error\|cargando"}` |
| `CertCajaCierre` (+`Movil`) | Cerrar caja, paso «Revisar», con «Facturas de este turno» certificadas y sin certificar | `{"f":"pend\|todas"}` |

Todos aceptan `{"tema":"osc"}`; los de escritorio, `{"notas":"no"}` (oculta anotaciones y preguntas). Confirmaciones (regla de 4 niveles): apagar el interruptor no pide confirmación (el botón ya dice «sin certificar»); guardar una caja con «Después» confirma con resumen (nivel 1); certificar en lote confirma con resumen (nivel 1); «Certificar ahora» no confirma (se puede reintentar y no deshace nada).

### Preguntas para el PM (cada una con su recomendación)

1. **¿Tres opciones en la caja o solo dos?** (Automática, El cajero elige, Después). Recomiendo las tres, con Automática de fábrica: ninguna caja cambia hasta que alguien lo decida, y «Después» sirve a un punto de cobro donde nunca se entrega factura al momento.
2. **¿Permiso propio para elegir?** Recomiendo sí: «Elegir si se certifica al cobrar» (`pagos.elegir_certificacion`), de fábrica solo para admin y contabilidad; a un cajero se le da a mano. Sin el permiso, el cajero cobra con lo que diga la caja y no ve el interruptor. Así el reporte por cajero se lee fácil y nadie omite sin querer.
3. **¿Motivo obligatorio al no certificar?** Recomiendo opcional, de una lista fija corta: «No la pidió», «La certifico luego», «Falta el NIT». Queda en la bitácora con quién y en qué caja; el reporte por cajero los cuenta.
4. **¿Quién puede «Certificar ahora»?** Es el permiso de hoy, «Certificar facturas» (`fel.certificar`). Recomiendo dárselo también a quien tenga el permiso de elegir: si el cliente cambia de idea, el cajero lo corrige en el momento desde el recibo.
5. **Hasta cuándo se puede certificar para que el IVA cuente en su periodo** (el contrato lo deja «por confirmar con el contador»). Recomiendo, mientras el contador lo confirma: pedir certificar **dentro del mismo mes en que se cobró**; el reporte pasa a ámbar desde los 7 días y marca aparte lo cobrado en un mes que ya cerró; Argos no certifica nada solo (sin plazo automático). Cuando el contador dé la regla (por ejemplo, el último día del mes o antes de presentar el SAT-2237), se agrega como parámetro fiscal y la alerta la usa.
6. **¿El cierre de caja se detiene por lo que falta certificar?** Recomiendo no: no es dinero que falte. Se muestra con su total y queda en Fiscal › Por certificar; quien tenga el permiso puede certificarlas ahí mismo.
7. **Dónde va en Cobrar, junto al adjunto.** Recomiendo lo dibujado: el comprobante con los datos del método (depende de cómo pagó) y la factura electrónica arriba del botón verde (depende de la empresa y la caja), para que el cajero la vea justo antes de cobrar y el botón diga «sin certificar» cuando aplique. **Cambiada por el PM el 16 dic:** el interruptor va en la confirmación del cobro (ver «Cambio del PM del 16 dic (el interruptor va en la confirmación del cobro)»).
8. **En el teléfono.** Recomiendo construir todo lo dibujado: el interruptor en el cobro, «Certificar ahora» fijo abajo en el recibo y la consulta de «Por certificar» con «Certificar» por caja. El ajuste de la caja también se dibuja en el teléfono, pero puede esperar.

### Lo que necesitaría la API (◆, fases C1 a C3 del contrato; no se construye en esta propuesta)

- **C1 · Caja y validación:** `ledger.cajas.certificacion` (`automatica` de fábrica, `elige_operador`, `manual`) y `certificar_por_defecto` (bool, solo con `elige_operador`); `GET/PUT /cajas/:id` los exponen. 422 `certificacion_incompatible` al guardar una caja que no es automática en una empresa obligatoria, y en `PUT /fel/configuracion` al pasar a `obligatoria` con esas cajas (`errors[]` con `caja_id`, nombre y valor). Una caja sin factura (`fiscal = false`) rechaza el campo.
- **C1 · Cobro:** `POST /pagos` acepta `certificar` (bool) y `motivo_no_certificar` (`no_la_pidio`, `certificar_luego`, `falta_nit`; opcional), solo si la caja es `elige_operador`, la empresa `opcional` y el usuario tiene `pagos.elegir_certificacion` (si no, se ignora y manda la caja); va con su `Idempotency-Key`. `pago.registrado` suma `certificacion` (`automatica` | `solicitada` | `omitida`), campo aditivo. La caja del cobro expone `certificacion` y `certificar_por_defecto` para que la pantalla sepa qué mostrar.
- **C1 · Permiso nuevo** en `apps/api/app/core/permisos.ts` y en las semillas: `pagos.elegir_certificacion`.
- **C2 · Después de cobrar:** `GET /pagos/:id` agrega por factura `fel_accion`, `fel_estado`, el último error del DTE y si está en cola; «Certificar ahora» llama a `POST /facturas/:id/certificar` (ya existe) por cada factura sin certificar.
- **C3 · Reporte:** `GET /fel/pendientes?agrupar=caja|cajero|factura&hasta=` (permiso `fel.ver`) con total, IVA, antigüedad por tramos, la más vieja, motivo y caja/cajero, más `cuadre: { iva_cobrado_sin_certificar, iva_avisos_sin_pagar, saldo_2111, diferencia }`. «Certificar» por caja o elegidas usa `POST /fel/lotes` (ya existe) con las facturas.
- **C3 · Cierre de caja:** el resumen del turno agrega `facturas: { certificadas: { cantidad, total }, sin_certificar: { cantidad, total } }`.
- **Multiempresa:** todo filtrado por la empresa activa; el reporte consolidado solo con alcance global.

| `CuentasIngreso` | La pantalla de Ajustes con las cuatro pestañas, las ventanas y la isla | `{"t":"siempre\|planes\|conceptos\|adicionales"}`, `{"m":"no\|cambiar\|crear\|defecto\|e422\|sel\|guardado\|conflicto"}`, `{"e":"ok\|vacio\|error\|cargando"}`, `{"pm":"lectura"}` |
| `CuentasIngresoFormularios` | El campo en el plan (uno y mixto), el concepto, el concepto sin factura, el adicional nuevo y sin permiso | `{"f":"plan\|mixto\|concepto\|nofact\|adicional\|lectura"}` |
| `CuentasIngresoMovil` | Teléfono: lista, planes, cambiar, crear, guardado y el campo del plan | `{"p":"lista\|planes\|cambiar\|crear\|hecho\|form\|vacio\|error\|cargando"}`, `{"pm":"lectura"}` |

Todos aceptan `{"tema":"osc"}` y `{"notas":"no"}`.

### API que necesitaría (no construida)

- **Datos:** tabla `billing.cuentas_ingreso` por empresa: `empresa_id`, `ambito` (`defecto` \| `plan` \| `concepto` \| `adicional`), `clave` (en `defecto`: `internet`, `cable`, `iptv`, `adicional`, `concepto`), `referencia_id` (plan, concepto o adicional; null en `defecto`), `componente` (`internet` \| `cable` \| `iptv` \| null; solo en planes), `cuenta_id`, `version`, `actualizado_por`, `actualizado_en`; única por `(empresa_id, ambito, clave/referencia_id, componente)`. Sin fila = la de siempre; sin fila de `defecto` = la de fábrica de hoy (así nada cambia al instalar). Alternativa equivalente: `cuenta_codigo` nullable en conceptos (null = la de siempre) y en `core.adicionales` (v3 ya lo prevé), y la tabla solo para planes y la de siempre.
- **Lectura:** `GET /api/v1/libro/cuentas-ingreso?empresa_id=` → `{ defectos: [{ clave, cuenta, de_fabrica, siguen }], fijas: [{ clave, cuenta, motivo }], planes: [{ plan_id, nombre, tipo_servicio, servicios, componentes: [{ componente, cuenta, propia, actualizado_por, actualizado_en, version }] }], conceptos: [...], adicionales: [...] }` (listas con `?q=`, `?propia=` y cursor).
- **Escritura** (acciones explícitas, con `version`, 409 `conflicto_version`, `Idempotency-Key` y `audit.cambios` por fila): `POST /libro/cuentas-ingreso/defecto/:clave` `{ cuenta_id, version }`; `POST /libro/cuentas-ingreso/asignar` `{ ambito, referencias: [{ id, componente? }], cuenta_id | null (null = la de siempre), versiones }` (uno o varios; cada fila en su auditoría, nunca `query().update()`). Errores 422 en `cuenta_id`: `cuenta_no_permitida` (no es 4.1 o es de sistema), `cuenta_inactiva`, `cuenta_de_otra_empresa`, `componente_inexistente`.
- **Formularios:** `POST/PUT` de planes, conceptos y adicionales aceptan `cuenta_ingreso: { cuenta_id | null }` (por componente en planes) para la empresa activa; sin `libro.asignar_cuentas` el campo se ignora con 403 si viene distinto.
- **Selector:** `GET /api/v1/libro/cuentas?tipo=ingreso&asignable=true&q=` (solo las permitidas, del plan y de la empresa).
- **Emisión:** `cuentaIngresoDeLinea` resuelve propia → la de siempre de la empresa → la de fábrica, y la guarda en `facturas_lineas.cuenta_codigo` de toda línea (plan, componentes, adicional, concepto, promoción y venta de equipo); el snapshot de la factura la lleva. Las notas de crédito no cambian (ya usan la de la línea).
- **Plan de cuentas (B7):** desactivar una subcuenta asignada responde 409 `cuenta_asignada` con dónde se usa; el plan de cuentas muestra «Dónde se usa».
- **Permiso nuevo:** `libro.asignar_cuentas` («Elegir a qué cuenta de ingreso va lo que se cobra: la de siempre y la de cada plan, concepto o adicional») para admin y contabilidad; ver la pantalla con `libro.ver`.
- **Evento:** `libro.cuentas_ingreso_cambiadas` (empresa_id, ambito, clave o referencias[], componente, de, a; códigos de cuenta, nunca montos) para invalidar cualquier caché de la emisión (regla 5) y para el registro de contabilidad.
- **Paquete fiscal:** si P-N14 trae cuentas de cable e IPTV en el plan, que reserve sus códigos (las subcuentas de empresa toman el siguiente número libre de 4.1 y podrían chocar).

### Preguntas para el PM (cada una con su recomendación)

1. **Dónde vive.** Recomiendo Ajustes › Facturación y cobro › «Cuentas de ingreso», junto a Conceptos y adicionales, con «Ver el plan de cuentas» y, en el plan de cuentas, «Dónde se usa» en cada cuenta de ingreso.
2. **Qué cuentas se pueden elegir.** Recomiendo solo 4.1 y sus subcuentas, menos las que usa el sistema (4.1.02 mora, 4.1.04 sobrantes, 4.1.05 y 4.1.06 lealtad); nunca 4.2 (no operativos) ni la interna 4.3.01 (B11 sigue igual).
3. **Conceptos que hoy tienen 4.1.03.** Recomiendo pasarlos a «la de siempre» (mismo resultado hoy) y dejar con cuenta propia solo los que ya tienen otra.
4. **Cable e IPTV (P-N14).** Recomiendo que el contador las cree aquí como subcuentas de la empresa y las ponga como «la de siempre» de cable e IPTV; mientras tanto siguen en 4.1.01 con el aviso ámbar.
5. **Varios a la vez.** Recomiendo sí en la computadora (isla con «Cambiar cuenta» y «Usar la de siempre»), sin confirmación extra y con «Deshacer»; no en el teléfono.
6. **Permiso.** Recomiendo `libro.asignar_cuentas` para admin y contabilidad, también para la cuenta del concepto (hoy la cambia quien tiene `facturas.configurar_conceptos`); con `libro.ver` se ve en solo lectura y en los formularios sale con candado.
7. **Combos (mixto).** Recomiendo una cuenta por componente, para que la TV no se mezcle con internet.
8. **Desactivar una subcuenta asignada.** Recomiendo 409 `cuenta_asignada` y que el plan de cuentas diga dónde se usa; nada se mueve solo a la de siempre.
9. **Promoción de velocidad y venta de equipo.** Recomiendo que la promoción siga la cuenta de la mensualidad de su plan y que el equipo vendido del inventario use la del concepto «Equipo».

## Servicios del cliente (aprobada 17 dic)

**Aprobada con las 11 recomendaciones (17 dic 2026):** el PM pidió seguir las recomendaciones de lo pendiente («sigue las recomendaciones… asume y recomienda»). Si el PM cambia alguna respuesta, se ajusta aquí y en el panel.

Pedido del PM (17 dic 2026, texto literal): «el diseño de la vista de clientes en servicios el boton esta demasiado escondido, ademas que no existe opcion para servicios adicionales( como iptv, cable, y otros)». Ampliación del mismo día: «esto puede tambien servir como arregla para la forma en la que estaria trabajando en conjunto con nodo», o sea que el diseño también resuelve cómo se ve en Argos el trabajo con Nodo, la plataforma IPTV (contrato `.claude/integration/contratos/nodo-iptv.md` 0.4.4, rama `lider/contrato-nodo-iptv`; cola de envíos de A6 en `apps/api/app/integraciones/nodo/`, rama `agente/a6-nodo-conector`).

Propuesta del 17 dic 2026 (rama `lider/diseno-servicios-cliente`), **solo diseño, sin código del panel**. Generador `generadores/servicios_cliente_1217.py`, página «Servicios del cliente (propuesta 17 dic, pendiente de aprobar)» de `canvas.json`, tableros `ServCliente*` y `ServAlta*`. Imágenes en `capturas/servicios-cliente-1217/`: `antes/` es el panel de hoy (modo fixtures, cliente con 2 servicios y cliente sin servicios, 1280 y 390) y `despues/` son los tableros en 1280 y 390, claro y oscuro, un archivo por estado (`*-con-notas` lleva las preguntas encima). Sigue `auditoria-2026-11-30.md` y la ficha del cliente de hoy (franja con Cobrar, Nueva factura y Más; contadores Saldo, Próximo y Servicios; pestañas segmentadas).

### Qué se ve mal hoy (en `main`)

1. **El botón está escondido.** «Agregar servicio» solo aparece dentro de la tabla cuando el cliente no tiene ningún servicio. Con uno o más, la única forma es abrir «Más ▾» de la franja y buscar «Nuevo servicio» (`antes/con-servicios-1280-claro.png`).
2. **Con varias empresas, un cliente sin servicios ve la pestaña en blanco**: ni el mensaje de vacío ni el botón (`antes/sin-servicios-1280-claro.png`). `ClienteServicios.vue` agrupa por empresa y con cero servicios no queda ningún grupo que dibujar. Es un error del panel (A4), no de la API.
3. **No existe el tipo de servicio en el panel.** La API ya devuelve `tipo_servicio` (`internet`, `cable`, `iptv`, `mixto`) y `componentes[]` en cada servicio y plan, y `GET /planes?tipo_servicio=` filtra, pero ninguna pantalla los usa. El vacío dice «Este cliente todavía no tiene servicios de internet». El alta lista todos los planes y siempre pide router, PPPoE e IP, también para un cable.
4. **Los adicionales no se ven desde el cliente.** Existen (`ServicioAdicionales.vue` en la ficha del servicio), pero en la pestaña Servicios no aparecen ni se pueden agregar.
5. **Nada de Nodo.** No hay usuario de TV, ni estado del envío a Nodo, ni decodificadores.
6. **La fila habla en técnico.** El nombre del servicio es el usuario PPPoE (`hotel.posada11`), luego IPv4 e IPv6 y la fecha de instalación; lo que el cliente compró (qué es y qué incluye) no se ve.

### Qué cambia (lo dibujado)

- **Pestaña Servicios** (`ServCliente`, `ServClienteMovil`):
  - Debajo de las pestañas, una línea «Servicios · 4 · 3 activos, 1 suspendido» con **«Agregar servicio» (botón principal) a la derecha, siempre visible**. Sigue también en «Más». En el teléfono, abajo y fijo: «Cobrar» y «Agregar servicio».
  - Cada servicio es una fila: **tipo** (ícono + texto + color: Internet índigo, Cable celeste, IPTV cian, Mixto violeta; en mixto, debajo, lo que incluye: «Internet 20 Mbps + Cable»), **servicio** (nombre y código, con el router y la IP o «Sin router · ONU» en cable, o el usuario de TV en IPTV), **plan** con su precio al mes, **adicionales** como cápsulas («IP pública · cobrado Q 50.00», «HBO Max · incluido en el plan», «Canales premium · cortesía») con «+ Adicional» al final, **estado** y el menú `⋯`.
  - En IPTV (y mixto con IPTV), debajo del estado, la conexión con Nodo **solo cuando no está al día** («Enviando a Nodo · reintento 2», «Nodo lo rechazó», «Nodo no respondió», «Nodo apagado: no se envió»).
  - Menú `⋯`: Abrir el servicio, **Agregar adicional**, Cambiar de plan (solo planes del mismo tipo), Ver sus facturas y, separado y en rojo, Retirar servicio.
  - «Agregar adicional» abre la ventana corta que ya existe en la ficha del servicio (adicional del catálogo, cobrado o cortesía, precio, este mes prorrateado o sin costo, identificador opcional) y al terminar la isla dice «Netflix Estándar agregado a S-000412 · cobrado Q 85.00 · Deshacer».
  - Estados: vacío («Este cliente no tiene servicios», con el botón; también con varias empresas), error con «Reintentar» y sin ningún estado ni precio, cargando y solo lectura (sin el botón ni «+ Adicional», con el aviso del permiso que falta).
- **IPTV en la vista rápida** (`ServClienteIptv`, `ServClienteIptvMovil`): al tocar la fila de un IPTV se abre la vista rápida, sin salir de la lista:
  - **Conexión con Nodo**, con el último envío de la cola de A6:

    | Cola de A6 | Se ve | Qué dice |
    | --- | --- | --- |
    | `enviado` | «En Nodo · al día» (verde) | último envío y hora; «Ver envíos» |
    | `pendiente` | «Enviando a Nodo · reintento 2» (ámbar) | cuándo es el próximo intento (1 min, 5 min, 30 min, 2 h y 12 h); el servicio ya existe y se cobra, la TV conserva su último estado |
    | `rechazado` | «Nodo lo rechazó» (rojo) | el `code` de Nodo y «Reintentar»; no se reintenta solo |
    | `fallido` | «Nodo no respondió» (rojo) | 5 intentos en 15 h; Nodo nunca corta por falta de comunicación; «Reintentar» |
    | `descartado` | «Nodo apagado: no se envió» (gris) | al encender el conector, «Conciliar ahora» lo manda |
    | sin conector | «Nodo sin configurar» (gris) | se cobra igual; «Configurar Nodo» |
    | ligado (§4.2) | «Ligado desde Nodo» (verde) | ya existía en Nodo y lo ligaron; desde entonces manda Argos |

  - **Acceso a la TV**: usuario de TV y contraseña oculta. «Ver contraseña» (permiso `iptv.ver_credenciales`) la muestra 30 s y la isla avisa «quedó registrado en la bitácora». «Restablecer» genera una nueva, la manda a Nodo y dice cómo se entrega (ajuste de la empresa). Un abonado ligado desde Nodo muestra **«Contraseña puesta en Nodo»** con «Restablecer»: Argos no la conoce. Sin el permiso, el botón no sale y se dice cuál falta.
  - **Decodificadores y apps** que reporta Nodo (modo, tipo, MAC o «sin MAC» en teléfonos, serie, desde cuándo y última conexión) y cuántos de los permitidos usa.
- **Nuevo servicio** (`ServAlta`, `ServAltaMovil`), en panel lateral (en el teléfono, por pasos):
  1. **¿Qué servicio?**: Internet, Cable, IPTV o Mixto, cada uno con una línea que lo explica. Sin elegir, el plan está apagado («Elige primero el tipo»).
  2. **Plan**, solo los de ese tipo, con su precio. En mixto, lo que incluye y el precio de cada parte (internet, cable e IPTV, de `precio_cable` y `precio_iptv`).
  3. **Conexión** según el tipo: Internet pide router (el tipo de conexión es el del router), usuario PPPoE generado e IP automática; **Cable no pide router ni IP** (la señal va por la fibra, se corta desde la ONU, la ONU se asigna al instalar) y pide televisores (`puntos`); **Mixto** muestra cada componente con «Cambiar».
  4. **Datos**: nombre opcional («Casa», «Negocio») y plantilla de facturación.
- **Nuevo servicio de IPTV con Nodo** (`ServAltaIptv`, `ServAltaIptvMovil`):
  - Plan de IPTV: **solo los que ya están en Nodo**. Uno sin sincronizar sale apagado con «Aún no está en Nodo: no se puede asignar»; si se intenta, el error de la API (`iptv_plan_sin_sincronizar`) dice qué hacer, con «Ir al plan».
  - **Acceso a la TV**: usuario y contraseña ya generados al abrir, editables a mano o con «Generar». Formato de §7: usuario de 4 a 32 minúsculas, números, punto, guion o guion bajo, único en Nodo; contraseña de 8 a 64 sin espacios. Usuario ya usado: en el mismo campo, «“amorales” ya lo usa otro servicio en este Nodo»; formato malo: en el mismo campo. Debajo, cómo se entrega según el ajuste de la empresa.
  - **Red**: router (IPTV va por internet).
  - **Decodificador**: no se escribe aquí; queda como equipo del cliente (rol «Decodificador») cuando Nodo avisa que se activó, o cuando el técnico lo registra en Iris.
  - **Nodo apagado o sin configurar**: aviso arriba; el servicio se crea y se cobra igual.
  - **Creado**: la isla dice «creado y enviado a Nodo», o «creado en Argos · Nodo no respondió: se reintenta solo». El servicio nunca se pierde porque Nodo no conteste (§4.1).
- **Qué es tipo y qué es adicional** (como está en la API): cable, IPTV y mixto son **tipos de servicio** con su propio plan, su factura y su corte; los **adicionales** (streaming, IP pública, canales premium, cuentas de IPTV extra) cuelgan de un servicio que ya existe.

### Preguntas para el PM

1. **¿Dónde va «Agregar servicio»?** Recomiendo un botón principal a la derecha, justo debajo de las pestañas de la ficha, siempre visible; también se queda en «Más». En el teléfono, fijo abajo junto a «Cobrar».
2. **Cable e IPTV, ¿servicio propio o adicional?** Un servicio tiene su plan, su factura y se corta si no paga; un adicional (Netflix, IP pública) va encima de un servicio que ya existe. Recomiendo: cable e IPTV como **servicio propio** (tipo Cable o IPTV, con su plan) cuando son una línea que se vende por sí sola; como **adicional** solo lo que se suma a otro servicio.
3. **Paquetes: ¿un servicio mixto o varios servicios?** Recomiendo **un solo servicio Mixto** cuando se vende como paquete con un precio (una factura, un estado). Si cada cosa se cobra por aparte, servicios separados.
4. **Usuario y contraseña de TV: ¿los inventa Argos o se escriben?** Recomiendo que Argos los proponga al abrir el alta (con el nombre del cliente) y que se puedan cambiar a mano o con «Generar».
5. **¿Se puede crear un IPTV si Nodo está apagado o sin configurar?** Recomiendo **sí**, con aviso claro: el servicio se crea y se cobra, y la TV se activa cuando Nodo esté encendido («Conciliar ahora» lo manda).
6. **Planes de TV que aún no están en Nodo: ¿esconderlos o mostrarlos apagados?** Recomiendo mostrarlos **apagados con su motivo** («Aún no está en Nodo»), para que nadie piense que el plan no existe.
7. **¿Se elige el decodificador al dar de alta?** Recomiendo **no**: lo reporta Nodo cuando se activa (o el técnico en Iris al instalar), y queda como equipo del cliente sin que nadie escriba la MAC dos veces.
8. **¿Quién puede ver la contraseña de TV?** Recomiendo solo quien tenga «Ver credenciales de IPTV» (admin y soporte), 30 segundos y queda en la bitácora con su nombre.
9. **¿Quién puede reenviar a Nodo cuando falla?** Recomiendo admin y soporte («Reintentar» con el permiso `nodo.reintentar_envio`), desde la vista rápida del servicio.
10. **¿El estado de Nodo se ve siempre en la fila?** Recomiendo **solo cuando no está al día** (enviando, rechazado, no respondió, apagado); el detalle completo, en la vista rápida. Así la lista no se llena de verde.
11. **¿Cuántos adicionales se ven en la fila?** Recomiendo hasta 3 cápsulas y «+N más»; todos, en la vista rápida o la ficha del servicio.

### Qué necesitaría la API (◆)

Revisado en `main` (validadores de `apps/api/app/core/validators.ts`, rutas de `apps/api/start/routes/`, `permisos.ts`, `packages/contracts/openapi.json`) y en `agente/a6-nodo-conector`.

| ◆ | Qué falta | Hoy | Dueño |
| --- | --- | --- | --- |
| 1 | **Cable sin router en el alta**: `router_id` opcional (null) en `POST /servicios` cuando el plan es de cable | `crearServicioValidator` exige `router_id` y `CrearServicio` lo usa siempre, aunque `Servicio.router_id` ya dice «null solo en cable» y el contrato lo pide (T2 de `tipos-servicio.md`) | A1 (T2) |
| 2 | **Adicionales en la lista de servicios del cliente**: `adicionales[]` resumido en `Servicio` (asignacion_id, adicional_id, nombre, modalidad, precio, estado, bloqueo) o `GET /clientes/:id/adicionales` | Solo `GET /servicios/:id/adicionales`, uno por servicio | A1 |
| 3 | **Estado de Nodo por servicio** en `Servicio` (IPTV y mixto con IPTV): `nodo: { estado, envio_id, intentos, proximo_intento_en, code, detail, actualizado_en } \| null` y si la empresa tiene conector | `GET /integraciones/nodo/envios?servicio_id=` (rama de A6, permiso `nodo.ver`), una llamada por servicio. Estados reales de A6: `pendiente`, `enviado`, `rechazado`, `fallido`, `descartado` (es `enviado`, no `entregado`) | A6 + A1 |
| 4 | **Plan sincronizado con Nodo** en `Plan` (`nodo: { estado, envio_id } \| null`) para apagarlo en el alta; `pantallas`, `equipos_max` y `grupos[]` del plan; `422 iptv_plan_sin_sincronizar` en `POST /servicios` | `Plan` no tiene nada de IPTV salvo `precio_iptv` | A1 (N-A3) |
| 5 | **Credenciales de TV en el alta**: `iptv: { usuario?, contrasena? }` en `POST /servicios` (formato §7), generadas si no vienen; `422 credenciales_invalidas` e `iptv_usuario_ocupado` en `errors[].field = iptv.usuario` | No existe | A1 (N-A2) |
| 6 | **«Generar»**: `GET /iptv/usuario-sugerido?cliente_id=` (o `POST /servicios/iptv/sugerir-credenciales`) que propone un usuario libre en todas las empresas que comparten ese Nodo | No existe; el panel no puede saber si está libre | A1 |
| 7 | **Ver y restablecer la contraseña**: `GET /servicios/:id/iptv` (usuario, `abonado_id`, origen de la contraseña: `argos` o `nodo` si se ligó, `vinculado_en`); `POST /servicios/:id/iptv/ver-credenciales` (auditada) y `POST /servicios/:id/iptv/restablecer-credenciales` (`Idempotency-Key`); permisos `iptv.ver_credenciales` y uno para restablecer | No existe ninguno de los `iptv.*` en `permisos.ts` | A1 (N-A2, N-A4) |
| 8 | **Rol `decodificador`** en equipos del cliente, con `equipo_id` de Nodo, `modo` (`stb` \| `app`), `tipo`, `habilitado_en` y `ultima_conexion` | `ROLES_EQUIPO` = `antena_cliente`, `router_cliente`, `onu` | A1 (N-A5) |
| 9 | **Ajuste `iptv.entrega_credenciales`** por empresa (`ninguno`, `iris`, `argos`) para decir cómo se entrega | No existe | A1 (N-A6) |
| 10 | Reintentar un envío: `POST /integraciones/nodo/envios/:id/reintentar` (`nodo.reintentar_envio`) | Hecho en la rama de A6; falta fusionar y que el servicio traiga su `envio_id` (◆3) | A6 |

Ya existe y se usa tal cual: `tipo_servicio` y `componentes[]` en `Servicio` y `Plan`; `GET /planes?tipo_servicio=`; `precio_cable` y `precio_iptv` del mixto; `puntos` (televisores); `POST /servicios/:id/adicionales` y el catálogo `GET /adicionales` con `servicios.agregar_adicional` y `servicios.adicional_cortesia`.

## Auditoría de pantallas (aprobado 16 dic)

**Decisión del PM, 16 dic** («la vista de clientes podemos dejar los filtros y búsqueda como fixed o sticky así la lista es la que estaría teniendo scroll»): en las listas, el encabezado de la página, la búsqueda, los filtros y la cabecera de columnas quedan fijos; solo las filas tienen scroll dentro de su tarjeta, con la paginación fija al pie. Empieza en Clientes y se aplica a todas las listas con el patrón `Aud1216Listas`. En el teléfono, la búsqueda queda fija y los filtros se pliegan en un botón «Filtros (n)».

**Aprobado por el PM el 16 dic 2026** («apruebo todo como recomiendas, además las alertas es como recomendé, combinado mi favorito»): las 12 preguntas con la recomendación; avisos con el estilo «Combinado» (vidrio para rutina, sólido para lo importante; color por gravedad; botón principal del color de su gravedad).

Pedida por el PM el 16 dic 2026: «algunas pantallas aún no están centradas, formularios largos o mal pensados, vistas inconclusas o que no se entienden bien como el de generar facturas». Informe completo con la tabla por pantalla: `auditoria-2026-12-16.md`. Tableros en la página «Auditoría de pantallas 16 dic (aprobado)» de `canvas.json`, generador `generadores/auditoria_1216.py`, imágenes en `capturas/auditoria-1216/` (`antes/` = panel de hoy, `despues/` = propuesta). **Nada de esto es regla hasta que el PM lo apruebe.**

### Tableros

| Tablero | Qué cambia | Estados |
| --- | --- | --- |
| `Aud1216Facturacion` (+`Movil`) | «Generar las del mes» pasa a **«Facturación del mes»**: lo que el sistema ya emitió solo, lo que falta con su motivo y su botón (sin plantilla, libro cerrado, error, sin instalar), «Emitir ahora lo que se puede» con vista previa (a quién, cuánto, qué periodo, si certifica y si avisa), confirmación con números, avance en la isla, resultado con qué hacer, «al día» y error con «Reintentar». En Facturas el botón lleva a esta página con el número de lo que falta y «Correr corte» pasa al menú «⋯» | `p`: panel, previa, conf, curso, res, aldia, error, lista |
| `Aud1216EmitirPeriodo` (+`Movil`) | Facturas de un servicio por periodo vuelve al tablero aprobado `OperFacturasPeriodo`: periodos con su estado a la izquierda y «Así queda» a la derecha con el total y el botón con el monto; motivo y días para pagar solo con meses anteriores; el servicio sin instalar explica por qué y ofrece «Activar instalación» y «Ver la orden en Iris» | `p`: normal, anteriores, pendiente, hecho |
| `Aud1216ElegirEmpresa` (+`Movil`) | Una sola forma de pedir la empresa en lo que es de cada empresa: con «Todas», una fila por empresa con el estado de ese ajuste y «Abrir»; dentro, las pastillas de empresa. Reemplaza las 5 maneras de hoy (aviso azul, ámbar de «usted», rojo «Empresa requerida (X-Empresa-Id)» con «Reintentar», vacío con «Código: empresa_requerida · 422» y pantalla vacía) | `e`: todas, una, antes |
| `Aud1216Listas` (+`Movil`) | Pedido del PM del 16 dic («cuando tiene muchos datos y cambio de vistas, los indicadores de carga en las tablas no se ven, además que no sé si está cargando o no; consulto, puedo poder seleccionar cuántos items ver, está paginado o agrupado o lo que mejor rendimiento dé»): patrón único de listas con esqueleto del alto de la fila, barra fina y datos atenuados con «Actualizando…», «Ver 25 / 50 / 100» recordado por usuario y lista, «Mostrando 51–100 de 1,284» (o «hay más»), «Anterior / Siguiente», error de la página siguiente sin perder lo mostrado, vacío por filtro y vacío de verdad. Claro y oscuro | `s`: inicial, actualizando, datos, sintotal, errorpag, vaciofiltro, vacio, errorinicial; `tema` |
| `Aud1216Mensajes` (+`Movil`) | Pedido del PM del 16 dic («muestra un mensaje que ni es visible y dice conflicto, pero no indica por qué, además que está desbordado; considero que según la gravedad es como se deben mostrar ese tipo de alertas»): guía de los 5 niveles (campo, bloquea, sistema, advertencia, éxito), dónde va cada uno, reglas de ancho, salto de línea y contraste, traducción de `problem+json`, y «Editar cliente» en cada nivel. Claro y oscuro | `m`: guia, campo, bloquea, sistema, advertencia, exito, antes; `tema` |
| `Aud1216Avisos` (+`Movil`) | Avisos de la esquina según la decisión del PM del 16 dic (abajo): vidrio de rutina, sólido para lo importante, color por gravedad, botón principal del color de su gravedad, máximo 3 | `a`: todos, error, medias, exito, pila, importantes, info; `tema` |
| `Aud1216RegistrarCompra` (+`Movil`) | «Registrar compra» en tres secciones numeradas (la factura, qué compraste, IVA y pago), el XML o la foto primero (llena los campos con la marca «Del XML»), «Mes del IVA» como lista en palabras, la autorización de la SAT plegada en «Más datos», y «Así queda» con el botón y el monto; la factura repetida avisa en el mismo formulario | `p`: vacio, leido, error |

`{"notas":"no"}` oculta la anotación de estados en los tableros de escritorio.

### API que piden los tableros (marcas «◆»)

| Pedido | A | Para qué |
| --- | --- | --- |
| `GET /facturas/estado-periodo?periodo=&empresa_id=`: emitidas (cantidad, total, clientes), bonificadas, sin instalar y lo que falta agrupado por motivo (`listo_para_emitir`, `sin_plantilla`, `bloqueo_libro`, `error`) con sus servicios | A3 | El panel de «Facturación del mes». Hoy solo existe `GET /facturas/corridas` (la última corrida por empresa) |
| Vista previa de `POST /facturas/generar` (`?simular=true` o `POST /facturas/generar/simular`): facturas, total, clientes, lista con monto y nota (saldo a favor, precio especial, adicionales), FEL y aviso | A3 | «Emitir ahora» con números; ya estaba pedido en `a4.md` (1 dic) |
| `POST /facturas/generar` devuelve `corrida_id`; `GET /facturas/corridas/:id` con avance y `errores[]` (servicio, cliente, motivo en palabras) | A3 | Avance real en la isla y «qué hacer» por cada error; hoy solo llega `errores: 2` |
| `POST /facturas/generar` con `servicios[]` | A3 | «Reintentar esta» sin volver a correr todo |
| `GET /facturas?corrida_id=` | A3 | «Ver las 8 facturas» de esa corrida |
| `total` opcional en las respuestas paginadas (`?con_total=1`): exacto hasta 10 000 filas y, desde ahí, `total_aproximado: true` con la estimación del planificador | A1, A3, A5, A6 (cada dueño de su lista) | «Mostrando 51–100 de 1,284»; sin él, «hay más» |
| Que todas las listas usen `reglasPaginacion` (`limit` de 1 a 200) y que los catálogos que hoy se piden con `limit: 200` de una vez (routers, productos, técnicos, QoS, puntos de acceso) devuelvan `nextCursor` y se recorran | Todos | «Ver 25 / 50 / 100» en todas las listas y que nada se pierda pasando de 200 |
| `type` estable en cada 409 y 422 de negocio (hoy varios llegan con `title: Conflicto` y `detail` técnico) | Todos | Traducir cada problema a texto simple en el panel |
| Estimado por plantilla de los próximos inicios de periodo | A3 | «Próximos periodos» (puede quedar fuera en la primera versión) |
| Estado resumido por empresa de cada ajuste por empresa (FEL, cajas, reglas de cobro…) | A1/A3 | Las filas de «Elegir empresa»; mientras no exista, la fila muestra solo nombre, NIT y «Abrir» |

### Preguntas para el PM (cada una con su recomendación)

1. **«Generar las del mes» no hace lo que parece.** El sistema ya emite solo cada hora la factura de cada servicio cuyo periodo empezó; por eso el botón casi siempre dice «0 facturas emitidas» y la ventana dice algo falso («lo mismo que hace el cron el día 1»). Recomiendo cambiarlo por la página «Facturación del mes» del tablero, donde se ve qué se emitió, qué falta y por qué, y el botón solo emite lo que se puede emitir ya.
2. **Dónde vive «Facturación del mes».** Recomiendo en el menú Facturación, debajo de Facturas, y en Facturas un botón con el número de lo que falta. Solo la ven quienes tienen `facturas.generar` (admin y contabilidad).
3. **«Correr corte» junto a los botones de facturas.** Confunde: no es de facturación sino de cortar servicios. Recomiendo moverlo al menú «⋯» de Facturas (y a Día a día) con su confirmación con resumen.
4. **Adelantar el mes para todos.** La API acepta «facturar hasta» una fecha. Recomiendo no ponerlo en la primera versión: adelantar se hace por servicio en «Emitir por periodo». Si se quiere para todos, sería otra opción en la vista previa.
5. **Pantallas que piden empresa.** Recomiendo que con «Todas» se vea la lista de empresas con su estado y «Abrir» (tablero `Aud1216ElegirEmpresa`), nunca un error rojo ni «Reintentar»; con una sola empresa se entra directo.
6. **Textos técnicos a la vista** (códigos de cuenta «1.1.10.01», huellas sha256, «X-Empresa-Id», «code_challenge», «Regex», «falso», «true», «empresa_requerida · 422»). Recomiendo quitarlos de la vista normal y dejarlos en «Detalle técnico» plegado solo en contabilidad, bitácora e integraciones.
7. **Tú o usted.** El panel trata de tú, pero hay pantallas en usted («Elija», «Agregue»). Recomiendo tú en todo el panel.
8. **Paginación de las listas.** Recomiendo páginas con «Anterior / Siguiente» y «Ver 25 / 50 / 100» (50 de fábrica, recordado por usuario y por lista) en la computadora y en el teléfono, y no «Cargar más» ni desplazamiento infinito: la tabla nunca pasa de 100 filas (rápida en el teléfono y con la vista rápida abierta), no se pierde la posición ni la selección, y es lo que ya usan 65 listas. «Cargar más» queda solo donde ya está (Conectados ahora, Tareas, Respaldos).
9. **Total de filas.** Recomiendo pedir a la API el total como opción y aproximado en las listas grandes («Mostrando 51–100 de unas 12,000»); mientras no exista, «Página 3 · hay más».
10. **Mensajes según su gravedad.** Recomiendo aprobar los 5 niveles del tablero `Aud1216Mensajes`: el error que bloquea se queda dentro de la tarjeta hasta resolverse (nunca un toast que se va solo), nunca sale solo «Conflicto» o «Error», y la traducción de los problemas se hace en un solo lugar del panel.
11. **Qué avisos son «importantes» (sólidos).** Recomiendo la lista de abajo; todo lo demás es de rutina (vidrio).
12. **Registrar compra en secciones con el XML primero.** Recomiendo aprobar el tablero; el mismo patrón (secciones numeradas, «Así queda» a la derecha, botón con el monto) se usa después en Nuevo plan, Nueva promoción y Agregar instancia de SmartOLT.

### Decisión del PM: avisos de la esquina (16 dic 2026)

- Primero: «unas sí pueden ser vidrio, otros sólido, es según lo que se necesite o según la gravedad del mensaje». Propuesta «combinado» de https://claude.ai/artifact/LaQve5kWpU8nAufxkSrVL2.
- Ajuste: «también pueden haber sólido, no necesariamente por errores».

Regla final:

- **El estilo sale de la importancia:** vidrio de la identidad Horus (translúcido, ícono en círculo y barra de tiempo del color del estado) para lo de rutina; sólido para lo que necesita atención. Los de vidrio se van solos (éxito e información 5 s, «salió a medias» 8 s con borde ámbar) y se pausan con el cursor encima; **los sólidos no se cierran solos**.
- **El color sale de la gravedad:** verde éxito, azul (celeste `sky` del sistema visual) información, ámbar advertencia, rojo error. **El error que bloquea siempre es sólido rojo**, trae la acción para resolverlo y va además la alerta dentro de la tarjeta.
- En cada aviso, **el botón principal va del color de su gravedad** (relleno en el vidrio; blanco con texto del color en el sólido).
- **Máximo 3 apilados**, abajo a la derecha (380 px); el resto espera con «+ N avisos más». En el teléfono, a lo ancho y arriba de la barra de abajo.
- Tableros `Aud1216Avisos` y `Aud1216AvisosMovil`, claro y oscuro, 1280 y 390.

**Propuesta de eventos «importantes» (sólidos)**, por aprobar (pregunta 11):

| Gravedad | Evento del panel | Ejemplo |
| --- | --- | --- |
| Éxito (verde) | Caja cerrada y cuadrada; cierre de mes o de ejercicio; certificación en lote terminada; importación terminada; facturación del mes emitida a mano; conciliación de un extracto completa | «Caja cerrada y cuadrada», «50 facturas certificadas» |
| Información (azul) | Hay una versión nueva del panel; Iris u Horus se volvió a conectar; un proceso largo que el usuario dejó corriendo terminó en otra pantalla | «Hay una versión nueva del panel · Recargar» |
| Advertencia (ámbar) | El turno de caja vence en 10 min; FEL entró en contingencia; un router se cayó con clientes conectados; respaldo que no se pudo copiar fuera del servidor; la sesión vence en 5 min con cambios sin guardar; certificación en lote con fallos | «El turno vence en 10 min» |
| Error (rojo) | Todo error que bloquea una acción (409, 422 sin campo, 403, sin turno); el corte o la generación de facturas que falló; sin conexión con la API más de 30 s | «No se pudo anular la factura FAC-A 004512» |

De rutina (vidrio): guardado, cobro registrado, aviso enviado, lista actualizada, copiado, exportación lista, y todo «salió a medias» que no pide hacer nada ya (impresión fallida, aviso a Iris que se reintenta solo).

## Búsqueda avanzada (aprobado 16 dic)

Pedido del PM, 16 dic 2026: «agrega búsqueda por dirección y número de factura; además me refería a la búsqueda avanzada de clientes entre otros [en] Argos». Rama `lider/diseno-busqueda`, generador `generadores/busqueda_1216.py`, tableros en la página «Búsqueda avanzada 16 dic (aprobado)» de `canvas.json`, imágenes en `capturas/busqueda-1216/`. **Nada de esto es regla hasta que el PM lo apruebe.** Suma lo ya aprobado sin cambiarlo: patrón de listas `Aud1216Listas` (búsqueda, filtros y cabecera fijos; scroll solo en las filas; «Ver 25/50/100»), mensajes por gravedad y avisos «Combinado».

**Hoy (verificado en `origin/main`):** `GET /clientes` con `q` busca por nombre, código, código externo, nombre fiscal, correo, NIT/CUI exacto, usuario PPPoE, teléfono (si parece teléfono) e IP exacta, más los filtros zona, estado del servicio, router, plan, deuda vencida sí/no, promesa sí/no, NIT por corregir, posibles duplicados y empresas. `q` **no** busca por dirección ni por factura, y la fila no dice por qué coincidió (`coincide_en[]` solo sale con el filtro `telefono` de Iris). `GET /facturas` no tiene búsqueda por texto. Ctrl K (`UDashboardSearch`) solo salta a **secciones** del menú.

### Qué hace

- **La caja de Clientes** encuentra además por **dirección** (la del cliente y la de cada servicio; sin tildes ni mayúsculas, por partes: «5a calle zona 1» encuentra «5ta. Calle 0-41, Zona 1») y por **número de factura o recibo** (número interno, serie y número del DTE en cualquier forma —«4512», «A-4512», «FAC-A 004512»—, UUID, recibo y número de Mikrowisp). **Cada fila dice por qué coincidió** con una etiqueta («Dirección», «Servicio S-000530», «Factura», «Recibo») y la parte resaltada. Si el texto es una factura exacta, sale arriba con «Abrir factura» (Enter la abre) e «Ir al cliente». Al enfocar la caja vacía, una ayuda dice qué se puede escribir.
- **Búsqueda avanzada** (botón junto a la caja, con el número de criterios puestos): panel lateral con la lista detrás, por secciones **Dónde** (dirección contiene en cliente, servicio o las dos; zona; router), **Servicio** (estado, tipo de servicio, plan, alta del servicio), **Cuenta** (saldo pendiente desde/hasta, antigüedad de la deuda vencida, promesa activa, paga con), **Contacto y datos** (con o sin correo, con o sin teléfono, cliente desde, datos propios) y **Empresa**. Todos los criterios se cumplen a la vez (Y); dentro de un criterio, varias opciones valen como «o». El botón dice cuántos clientes va a mostrar antes de aplicar («Ver 37 clientes»).
- **Resultado:** los criterios quedan como **chips** fijos sobre la lista (cada uno con ×, «+2 más», «+ Criterio»), el **contador**, **Limpiar**, **Guardar** (con nombre, mía o compartida con el equipo; se guardan los criterios, no los clientes), **Compartir** (copia el enlace: la dirección del navegador lleva los criterios y «Atrás» vuelve a la misma búsqueda) y **Exportar** (XLSX o CSV, columnas a elegir, nunca contraseñas PPPoE; queda en la bitácora; más de 5,000 filas llega como aviso cuando está lista). «Guardadas» lista las mías y las del equipo.
- **Estados:** buscando (esqueleto y barra, los chips se quedan), sin resultados (cuántos saldrían quitando cada criterio, con «Quitar»), error con «Reintentar» sin conteos ni filas inventadas, muchos resultados («unos 12,400», páginas de 50 y sugerencia de afinar).
- **Ctrl K** pasa a encontrar **clientes, servicios, facturas, pagos y secciones** (máximo 5 por tipo, empresa activa y permisos), con el porqué de cada uno; Enter abre la ficha y «Ver todos en la lista» (Ctrl Enter) abre la lista con la búsqueda puesta. Vacío muestra lo abierto hace poco y las búsquedas guardadas. **Ctrl K = saltar a una ficha; avanzada = trabajar con una lista.**
- **«Entre otros»:** el mismo componente en **Facturas** (caja por cualquier número; criterios estado, SAT, tipo, periodo, vencida hace, saldo, emitida, cliente, zona, router o plan; contador con el saldo total) y en **Pagos** (recibo, boleta, referencia, factura pagada; monto, estado, quién cobró, origen), y después en **Servicios** (código, dirección, PPPoE, IP, MAC, serie de ONU; sin conexión hace N días, comodato, punto de acceso). Orden: Clientes → Facturas y Pagos → Servicios.
- **Teléfono:** búsqueda fija arriba, «Filtros (n)» abre la hoja de criterios a pantalla completa con «Ver 37 clientes» fijo abajo, chips debajo y el porqué en cada tarjeta.


## Pagos (aprobado 16 dic)

**Aprobado por el PM el 16 dic: «apruebo el diseño de pagos como recomiendas».** Valen las 8 recomendaciones: vista rápida y página propia; «Mover» en panel lateral; anular con motivo (nivel 2); se esconde lo que el rol no puede y se apaga con motivo lo que el estado no permite; reimpresión marcada sin confirmar; origen del pago cuando no hay caja; «Cerrar diferencia» solo con saldo pequeño; en el teléfono todo lo dibujado.

Pedido del PM, 16 dic 2026: «en la vista de pagos no tiene menú contextual, no tiene ficha, hay acciones que se pueden resolver en modales». Rama `lider/diseno-pagos`. Generador `generadores/pagos_1216.py`, tableros `Pagos1216*` en la página «Pagos (propuesta 16 dic)» de `canvas.json`, imágenes en `capturas/pagos-1216/` (`1280-claro`, `1280-oscuro`, `390-claro` y `390-oscuro` con todos los estados; `antes/` = la pantalla de hoy armada desde el código, sin levantar el panel). **Nada de esto es regla hasta que el PM lo apruebe.**

Hoy (`apps/web/app/pages/pagos/index.vue`): el menú «⋯» solo trae «Ver pago», «Ver cliente» y «Cobrar otra vez»; la fila sale a `/pagos/:id`, una página sin vista rápida; anular, cerrar diferencia y el recibo solo están en esa página, y «Mover» abre otra página más (`/pagos/:id/mover`). No hay columna de caja ni cajero, ni comprobante ni SAT, y el cliente aparece como «Cliente #412».

Suma, sin cambiarlos, los diseños aprobados que tocan Pagos: el adjunto al cobrar (`AdjPago`: clip en la fila, filtro de comprobante, comprobante en la vista rápida, agregar después y reemplazar con motivo), la certificación opcional (`CertCajaPago`: columna «SAT», filtro «Sin certificar», «Certificar ahora» en la ficha), el patrón de listas `Aud1216Listas` (búsqueda, pestañas, filtros y cabecera fijos con scroll solo en las filas, «Ver 25/50/100», Anterior/Siguiente), los mensajes por gravedad `Aud1216Mensajes`, los avisos «Combinado» `Aud1216Avisos`, las pestañas Pagos / Anulados / Devoluciones de saldo (`ContaB5Devoluciones`) y los 4 niveles de confirmación (`auditoria-2026-11-30.md`).

### Tableros

| Tablero | Qué muestra | Estados |
| --- | --- | --- |
| `Busqueda1216Antes` | La lista de clientes de hoy armada desde el código; «5a calle zona 1» da «Ningún cliente coincide» | `a`: lista, dir |
| `Busqueda1216Simple` | La caja con dirección y factura, el porqué en cada fila y la factura exacta arriba | `q`: ayuda, dir, fac, nada; `tema` |
| `Busqueda1216Avanzada` | Panel lateral de criterios con chips y «Ver N clientes» | `p`: vacio, lleno, contando; `tema` |
| `Busqueda1216Resultados` | Chips, contador, Limpiar, Guardar, Compartir, Exportar, Guardadas y estados | `s`: datos, cargando, vacio, error, muchos; `m`: no, guardadas, guardar, exportar, compartido; `tema` |
| `Busqueda1216CtrlK` | Ctrl K con datos y «Ver todos en la lista» | `k`: recientes, fac, dir, nada; `tema` |
| `Busqueda1216Facturas` | Muestra en Facturas: criterios propios, búsqueda por número | `s`: datos, panel, numero; `tema` |
| `Busqueda1216Alcance` | Qué criterios tiene cada lista, qué existe (YA) y qué falta (◆), reglas comunes | `tema` |
| `Busqueda1216Movil`, `Busqueda1216FacturasMovil` | Teléfono | `p`: lista, factura, filtros, vacio / lista, filtros; `tema` |

`{"notas":"no"}` oculta las cajas de anotación.

### Permisos (nombres de `apps/api/app/core/permisos.ts`)

- Buscar y ver la lista: `clientes.ver`, `facturas.ver`, `pagos.ver`, `servicios.ver` (los de hoy). Ctrl K solo muestra los tipos que el usuario puede ver; un cajero sin `facturas.ver` no ve facturas en Ctrl K.
- «Cobrar» en la fila: `pagos.registrar`. En la exportación, el NIT/CUI sale como en la lista (apagado de fábrica); los datos de identidad registrada (DPI y su verificación) solo con `clientes.ver_identidad`.
- Nuevos ◆: `clientes.exportar`, `facturas.exportar`, `pagos.exportar` (y `servicios.exportar` en la fase de Servicios); `busquedas.compartir` para guardar una búsqueda para el equipo (guardar las propias no pide permiso).
- Siempre la empresa activa y el alcance del usuario (zona, router, caja): nadie encuentra por número una factura o un cliente fuera de su alcance.

### API que falta (marcas «◆»)

| Pedido | A | Para qué |
| --- | --- | --- |
| `q` de `GET /clientes` busca en `direccion` y `referencia` del cliente y de sus servicios, sin tildes ni mayúsculas y por partes: extensiones `unaccent` y `pg_trgm`, función inmutable `unaccent(lower(...))` e índices GIN de trigramas en `core.clientes` y `core.servicios` (migración con `node ace make:migration`) | A1 | Búsqueda por dirección rápida con miles de clientes |
| `q` de `GET /clientes` busca por factura y recibo (solo lectura sobre `billing`, como hoy `con_deuda_vencida`): id interno, `fel_serie` + `fel_numero` en sus formas («4512», «A-4512», «FAC-A 004512»), `fel_uuid`, `recibo_numero`, `id_externo`; **siempre filtrado por la empresa activa y el alcance**. Índices en `billing.facturas` (`empresa_id, fel_numero`), (`fel_uuid`), (`recibo_numero`), (`id_externo`) | A1 (consulta) + A3 (índices) | Búsqueda por número de factura |
| `coincide_en[]` en cada fila cuando hay `q` (hoy solo con `telefono`): `{ campo, texto, servicio_id?, factura_id? }`, con lo sensible enmascarado; y `factura_exacta { id, numero, cliente_id }` cuando el texto es una sola factura | A1 | «Por qué coincidió» y la factura arriba |
| Filtros nuevos en `listarClientesValidator`: `direccion` + `direccion_en` (cliente, servicio, ambas), `zona_id[]` y `estado_servicio[]` varios, `tipo_servicio[]`, `servicio_alta_desde/hasta`, `cliente_desde/hasta`, `saldo_min/max`, `deuda_dias_min/max`, `metodo_pago[]`, `con_correo`, `con_telefono`, `campo_personalizado` (clave y valor) | A1 (A3 da el saldo y la antigüedad como vista de solo lectura) | Los criterios del panel |
| En la fila: `servicios_resumen` (cuántos por estado), `saldo` y `deuda_dias` (de la factura vencida más vieja), calculados del auxiliar, nunca de una columna `saldo` | A1 + A3 | Columna «Servicios» y «Debe Q … · hace N días» |
| Conteo sin traer filas (`?solo_conteo=1`, o el `total` ya pedido en la auditoría) y, opcional, el conteo sin cada criterio (hasta 8) | A1 | «Ver 37 clientes» y el vacío que dice qué quitar |
| Búsquedas guardadas: tabla `core.busquedas_guardadas` (usuario, empresa, lista, nombre, criterios, compartida, `version`) y `GET/POST /busquedas-guardadas`, `POST /busquedas-guardadas/:id/renombrar`, `POST /busquedas-guardadas/:id/compartir`, `DELETE /busquedas-guardadas/:id`; auditadas | A1 | Guardar y Guardadas |
| `GET /clientes/exportar` (y en facturas y pagos) con el mismo validador, `formato=xlsx|csv` y `columnas[]`; más de 5,000 filas como trabajo en cola con aviso; auditoría con los criterios y el número de filas (nunca el contenido) | A1, A3 | Exportar |
| `q` en `GET /facturas` (cualquier número, cliente, NIT) con `coincide_en[]`; filtros `vencida_dias_min/max`, `saldo_min/max`, `emitida_desde/hasta`, `zona_id`, `router_id`, `plan_id`, tipo `cargo_unico`; `totales { cantidad, saldo }` | A3 | Muestra en Facturas y Ctrl K |
| `q` en `GET /pagos` (recibo, boleta o referencia, número de la factura pagada), `monto_min/max`, `origen`, `cobrado_por` | A3 | Pagos y Ctrl K |
| Servicios (fase 3): `q` por dirección, MAC y serie de ONU; filtros sin conexión hace N días, comodato, punto de acceso, plan temporal | A1 | Búsqueda avanzada de Servicios |

Ctrl K no necesita un endpoint nuevo: llama a las cuatro listas con `q` y `limit=5` a la vez. Lo abierto hace poco se recuerda en el navegador de cada usuario.

### Preguntas para el PM (cada una con su recomendación)

1. **¿Dónde se abre la búsqueda avanzada?** Recomiendo un panel a la derecha sobre la lista (se ve lo que hay detrás y el botón dice cuántos saldrán), no una página aparte.
2. **¿Guardar búsquedas con nombre?** Recomiendo sí: cada quien guarda las suyas y las puede compartir con el equipo (por ejemplo «Para cortar mañana»). Se guardan los criterios, no la lista, así que siempre trae lo de ese día.
3. **¿Quién puede exportar?** Recomiendo un permiso propio por lista; de fábrica solo admin y contabilidad. Cajero, soporte y técnico no exportan. Cada exportación queda en la bitácora con quién y qué criterios.
4. **¿Qué quiere decir «paga con» (método de pago habitual)?** Recomiendo: el método que más usó en sus pagos de los últimos 12 meses (efectivo, depósito, transferencia, tarjeta, en línea o débito automático).
5. **Etiquetas de clientes.** Hoy no existen. Recomiendo no crearlas todavía: se cubre con los «datos propios» que ya tiene el cliente y con las búsquedas guardadas. Si después hacen falta, se agregan como criterio.
6. **¿Ctrl K busca datos y no solo secciones?** Recomiendo sí: clientes, servicios, facturas, pagos y secciones, hasta 5 de cada uno, para ir directo a una ficha desde cualquier pantalla.
7. **¿En qué orden se hace?** Recomiendo Clientes primero (con dirección y factura en la caja), luego Facturas y Pagos, y Servicios al final.
8. **Las 4 tarjetas de arriba en Clientes** (Al día, Con deuda, Suspendidos, Con promesa) hacen lo mismo que las pestañas. Recomiendo quitarlas y dejar las pestañas como atajos, para que la lista tenga más espacio; «Más filtros» se reemplaza por la búsqueda avanzada.

| `Pagos1216Lista` (+`Movil`) | Lista con el patrón de listas. Columnas: fecha y recibo, cliente (nombre y código), monto, método (con boleta o referencia), caja o cajero (sin caja: «En línea · Portal» o «Banco · conciliación»), estado, clip del comprobante y SAT («Sin certificar · 0 de 2», «Certificada», «Rechazada», «Solo recibo» en caja sin factura). Filtros fijos: fechas, método, caja o cajero, comprobante y SAT. Menú «⋯» por fila (el mismo con clic derecho): Ver ficha, Abrir el pago, Ver o reimprimir recibo, Ver o adjuntar comprobante, Certificar ahora (o Reintentar si la SAT la rechazó); luego Ir al cliente y Cobrar otra vez; al final, separadas y en rojo, Mover a otra factura o a saldo a favor y Anular pago. Cerrar diferencia aparece solo cuando quedó un saldo pequeño. Lo que el rol no puede hacer se esconde; lo que el estado no permite se apaga con el motivo. En el teléfono: búsqueda fija, «Filtros (n)» en una hoja y el menú en una hoja desde abajo | `s`: datos, inicial, actualizando, vaciofiltro, vacio, error, errorpag, lectura; `m`: no, menu, lect, sin, anu · teléfono `p`: datos, cargando, vacio, error, filtros, menu, lect |
| `Pagos1216Vista` | Vista rápida al lado de la lista (clic en la fila): estado, método, caja y turno, quién cobró; facturas que cubre y el saldo a favor que dejó (con «Devolver»); comprobante (Ver, Descargar, Reemplazar o «Adjuntar»); FEL con «Certificar ahora» o «Reintentar». Pie: «Abrir el pago», «Reimprimir recibo» y «⋯» | `v`: con, saldo, sinadj, anulado, cargando, error, no |
| `Pagos1216Ficha` (+`Movil`) | Página propia (`/pagos/:id`): franja con la identidad (recibo, monto, estado, cliente, fecha, caja, cajero), contadores (facturas, saldo a favor, comprobante, SAT), una acción principal («Reimprimir recibo») y «Más». Pestañas dentro de la tarjeta: Resumen (datos, facturas que cubre y saldo a favor, comprobante, FEL), Contabilidad (asiento del cobro y, si se anuló, el reverso; códigos en «Detalle técnico» plegado) e Historial (qué pasó, quién, desde qué caja y turno, cuándo; canal y solicitud en «Detalle técnico»). En el teléfono, pantalla completa con «Reimprimir recibo» fijo abajo | `t`: res, asi, his; `e`: ok, anulado, lectura, cargando, error; `m`: no, menu |
| `Pagos1216Acciones` (+`Movil`) | Acciones cortas en ventanas con su nivel: anular con motivo (nivel 2, resumen, consecuencia y botón rojo con el monto), el 409 con su motivo (saldo ya devuelto; otra persona movió el pago mientras lo veías, con el dato cambiado resaltado y «Anular con los datos nuevos»), mover (5 campos → panel lateral con «Así queda»; en el teléfono, pantalla completa), reimprimir (formato ticket de la caja o carta, marcado «REIMPRESIÓN»), adjuntar (nivel 1) y reemplazar comprobante (nivel 2), certificar ahora (nivel 1) con la isla «Certificando…», cerrar diferencia (nivel 1) y el aviso de éxito al terminar; el error que bloquea va sólido rojo y además en la ventana | `m`: anular, e409, e409v, mover, reimp, adjuntar, reemplazar, certificar, cert_ok, diferencia, hecho · teléfono `p`: anular, e409, certificar, adjuntar, reimp, mover, hecho |
| `Pagos1216Antes` | La pantalla de hoy armada desde el código, con su menú de 3 opciones | `m`: no, menu |

En todos, `{"tema":"osc"}` oscuro y `{"notas":"no"}` oculta las cajas de estados y de preguntas.

### Permisos de cada opción (nombres de `apps/api/app/core/permisos.ts`)

| Opción | Permiso | Cajero | Contabilidad | Lectura |
| --- | --- | --- | --- | --- |
| Ver ficha, abrir el pago, ver o reimprimir recibo | `pagos.ver` | sí | sí | sí |
| Ver comprobante / adjuntar o reemplazar | `pagos.ver_comprobante` / `pagos.adjuntar_comprobante` (aprobados con el adjunto, aún no están en `permisos.ts`) | sí / sí | sí / sí | — |
| Certificar ahora | `fel.certificar` | según la certificación opcional | sí | — |
| Cobrar otra vez | `pagos.registrar` | sí | sí | — |
| Cerrar diferencia | `pagos.cerrar_diferencia` | — | sí | — |
| Mover a saldo a favor / a otra factura | `pagos.desaplicar` / `pagos.reasignar` | — | sí | — |
| Anular pago | `pagos.anular` | — | sí | — |
| Contabilidad (pestaña) | `libro.ver` | — | sí | — |

### API que piden los tableros (marcas «◆»)

| Pedido | A | Para qué |
| --- | --- | --- |
| `GET /pagos`: `cliente_nombre`, `caja_nombre`, `cajero_nombre` (o el origen sin caja: portal, conciliación, comprobante), `tiene_comprobante` y un resumen SAT por pago (`sat: { certificadas, total, estado }`) | A3 | Las columnas sin pedir cada cliente ni cada pago aparte (hoy «Cliente #412») |
| `GET /pagos` con `q` (recibo, boleta, referencia o cliente), `comprobante=con\|sin`, `sat=sin_certificar\|rechazada` y `cajero_id` | A3 | Búsqueda y filtros fijos; hoy solo filtra por `cliente_id`, caja, método, estado y fechas |
| `total` opcional (`?con_total=1`), ya pedido en la auditoría de pantallas | A3 | «Mostrando 1–50 de 1,284» |
| `GET /pagos/:id/historial` con permiso `pagos.ver`: acción, actor con nombre, canal, caja y turno, cuándo, y el detalle técnico (request_id) aparte | A3/A1 | La pestaña Historial; hoy solo existe `/bitacora/acciones`, que pide `bitacora.ver` (el cajero no lo tiene) |
| `GET /pagos/:id`: `acciones: { anular, mover, cerrar_diferencia, adjuntar, certificar }` con `permitido` y `motivo` (anulado, con retención, saldo ya devuelto, castigada, sin diferencia) | A3 | Apagar la opción del menú con su motivo antes del clic, en vez de un 409/422 después |
| Reimpresión auditada: `POST /pagos/:id/recibo/reimpresion` (o `GET /pagos/:id/recibo?reimpresion=1` que deja la fila) con la marca «REIMPRESIÓN · fecha · usuario» en el documento | A3 | Saber quién reimprimió y que la copia se distinga |
| `version` del pago y `If-Match` en anular, desaplicar, reasignar y cerrar diferencia → 409 `pago_cambiado` con lo que cambió | A3 | El 409 «otra persona movió el pago mientras lo veías». Opcional: sin él, solo se dibuja el 409 de negocio |
| `type` estable en cada 409/422 de pagos (`pago_anulado`, `saldo_ya_devuelto`, `factura_castigada`, `saldo_a_favor_con_deuda`, `pago_con_retencion`…), ya pedido en la auditoría | A3 | Traducir cada problema a texto simple |
| Comprobante del pago (ver, adjuntar, reemplazar) y FEL por factura en `GET /pagos/:id` | A3 | Ya pedidos en «Adjuntar comprobante al cobrar» y en la certificación opcional (C2); aquí solo se reusan |

### Preguntas para el PM (cada una con su recomendación)

1. **¿Vista rápida, página o las dos?** Recomiendo las dos: el clic en la fila abre la vista rápida al lado (ver, reimprimir, adjuntar y certificar sin perder la lista ni los filtros, que es lo que la caja hace varias veces al día) y «Abrir el pago» lleva a la página completa con contabilidad e historial y un enlace que se puede compartir (lo que contabilidad revisa en pocos pagos).
2. **«Mover» en página o en panel.** Hoy abre otra página. Recomiendo panel lateral sobre la lista o la ficha (son 5 campos con «Así queda»); en el teléfono, pantalla completa. Al guardar, la fila cambia en el mismo lugar.
3. **Nivel de «Anular pago».** Recomiendo nivel 2 (motivo, resumen y botón rojo con el monto), no 3 (escribir para confirmar): el cobro se puede volver a registrar y así ya está «Anular factura».
4. **Qué se esconde y qué se apaga en el menú.** Recomiendo esconder lo que el rol no puede hacer (el cajero no ve «Anular» ni «Mover») y apagar con su motivo lo que el estado del pago no permite (anulado, con retención, saldo ya devuelto).
5. **Reimprimir.** Recomiendo que la copia salga marcada «REIMPRESIÓN · fecha · usuario» y que quede en el historial (◆), sin pedir confirmación (nivel 0: no cambia nada).
6. **Pagos sin caja.** Recomiendo que la columna «Caja o cajero» diga de dónde vino («En línea · Portal», «Banco · conciliación», «Comprobante aprobado») en vez de quedar vacía.
7. **Cerrar diferencia en el menú.** Recomiendo que aparezca en el menú «⋯» solo cuando el pago dejó un saldo pequeño (por debajo del tope de la empresa), en la zona de las peligrosas pero sin rojo (no destruye nada).
8. **Teléfono.** Recomiendo construir todo lo dibujado: ver, recibo (compartir o imprimir), adjuntar con «Tomar foto», certificar, anular en una hoja y mover a pantalla completa.

## Abrir y cerrar caja (aprobado 16 dic)

**Aprobado por el PM el 16 dic: «apruebo abrir y cerrar caja como recomiendas».** Valen las 6 recomendaciones: al abrir se cuenta billete por billete con el mismo conteo del cierre; con diferencia al abrir se deja abrir con motivo obligatorio, queda en el turno y en el corte, se avisa a supervisión y no se carga a nadie; se quitan los montos rápidos; no se imprime al abrir (sale en el corte del cierre); la diferencia al abrir la ven quien recibió la entrega anterior, admin y contabilidad; abrir y cerrar a pantalla completa en el teléfono.

Pedido del PM del 16 dic 2026: «la vista de abrir caja no tiene coherencia con la vista de cerrar caja». **Nada de esto es regla hasta que el PM lo apruebe.** Rama `lider/diseno-caja-turno`, generador `generadores/caja_turno_1216.py`, página «Abrir y cerrar caja (aprobado 16 dic)» de `canvas.json`, imágenes en `capturas/caja-turno-1216/` (`1280-claro` y `390-claro` con todos los estados; `*-oscuro` con los principales). Respeta lo aprobado: `NuevoCierreCaja` (contar y revisar), `PlanCajas` (paso 3 «Entregar»), `CertCajaCierre` (facturas del turno en «Revisar»), `Aud1216Mensajes` y los avisos «Combinado».

**Por qué pasa:** el cierre sigue sus tableros aprobados; abrir sigue `NuevoAbrirCaja` (21 nov), que se dibujó antes de la decisión B1 («el fondo ya no se escribe a mano») y nunca se puso junto al cierre. Por eso abrir pide escribir el total y el cierre cuenta billete por billete.

### Incoherencias encontradas (código de `main`)

| # | Qué | Abrir hoy (`CajaAperturaModal.vue`) | Cerrar hoy (`CajaCierreModal.vue`) |
| --- | --- | --- | --- |
| 1 | Contenedor | Ventana angosta (520 px); tarjeta flotante en el teléfono | Ventana ancha (980 px) que en el paso 3 se encoge a 520 px; pantalla completa en el teléfono |
| 2 | Título | «Abrir caja» sin nombre, con «Para cobrar necesitas tu caja abierta» | «Cerrar Caja Central»; en el paso 3 cambia a «Cerrar el turno · paso 3 de 3: entregar» |
| 3 | Quién y cuándo | Campos apagados «Caja» y «Cajero» en el cuerpo | Subtítulo «Karla · abierta 07:58 · 8 h 44 min» |
| 4 | Ícono y pasos | Billetera; sin pasos | Billetera y luego billete; pasos solo en pantallas anchas |
| 5 | Cómo se cuenta | Escribir el total en un campo enorme («Cuento»); el conteo por billete queda tras un enlace, en una columna con su propio scroll | Conteo por billete y moneda siempre visible, dos columnas; no se puede escribir el total |
| 6 | Montos rápidos | «Igual que ayer», «Q 300», «Q 1,000» fijos en el código | No hay |
| 7 | Lo esperado | Línea gris «Quedó en el cierre anterior» (solo con `cajas.ver` y si hubo turno; ignora el fondo fijo del primer turno y el `fondo_esperado` que la API ya guarda) | Tarjeta «Efectivo en caja» con «Debe haber» |
| 8 | Diferencia | «No coincide» en ámbar aunque falte; abre sin explicar | Falta rojo · Sobra ámbar · Cuadra verde; motivo y nota obligatorios |
| 9 | Botones | «Ahora no» + «Abrir caja con Q x» en **verde** | Sin «Cancelar» en el paso 1; «Revisar ›» en **índigo**; «Atrás» con borde en el 2 y sin borde en el 3 |
| 10 | Pie | Sin resumen | «Contado · debe haber» |
| 11 | Resultado | Se cierra sola y deja un aviso en la esquina | Pantalla «Caja cerrada» con 3 cifras, entrega, impresión y «Listo» |
| 12 | Avisos | «Caja abierta» verde siempre | «Caja cerrada», ámbar si hay diferencia |
| 13 | Ya abierta / ya cerrada (409) | El título crudo de la API («Turno abierto»), sin decir quién | Igual |
| 14 | Clic fuera | Se cierra (salvo enviando) | Se cierra en el paso 1 y se pierde el conteo |
| 15 | Conteo guardado | No se guarda (la API no lo recibe) | Se envían las denominaciones |
| 16 | Teléfono | Tarjeta con el conteo en un recuadro con scroll dentro del scroll | Pantalla completa con «Contado» fijo abajo |

### Propuesta

| Tablero | Qué muestra | Estados |
| --- | --- | --- |
| `CajaTurno1216Antes` (+`Movil`) | Las dos ventanas de hoy, armadas desde el código, lado a lado con los puntos numerados | `v` (teléfono): abrir, cerrar |
| `CajaTurno1216Diferencias` | La tabla de arriba con la propuesta punto por punto | — |
| `CajaTurno1216Par` | Abrir y cerrar lado a lado con las cuatro piezas que comparten | `tema` |
| `CajaTurno1216Abrir` (+`Movil`) | Abrir con la misma ventana que el cierre | `e`: cuadra, falta, sobra, primero, elegir, cargando, error, conflicto, permiso, abriendo, hecho, hechodif (teléfono: cuadra, falta, hecho) |
| `CajaTurno1216Cerrar` (+`Movil`) | El cierre aprobado con las mismas piezas | `p`: contar, revisar, entregar, hecho, cargando, error, conflicto; `d`: cuadra, falta (teléfono `e`: cuadra, falta) |

`{"notas":"no"}` oculta las anotaciones; `{"tema":"osc"}` en todos.

- **Un solo contenedor:** la misma ventana ancha (1000 px, no se encoge en ningún paso) en la computadora; pantalla completa en el teléfono con la acción fija abajo. Con algo contado no se cierra con clic fuera; «Cancelar» pide confirmar.
- **Encabezado igual:** ícono de caja, «Abrir Caja Central» / «Cerrar Caja Central» en todos los pasos, subtítulo con cajero y fecha y hora (o desde cuándo está abierta), en el centro «Antes de cobrar» o los pasos Contar · Revisar · Entregar, y a la derecha ayuda y cerrar. Desde Cobrar sin caja elegida, «Caja» va arriba del conteo.
- **El mismo conteo** (`CajaConteo`) en los dos, siempre visible: billetes y monedas, dos columnas en la computadora y una en el teléfono, «Poner en cero». No se escribe el total y se quitan los montos rápidos (B1).
- **La misma tarjeta «Efectivo en caja»:** de dónde sale lo que debe haber, «Debe haber», «Contado» y la diferencia con ícono, texto y color (Cuadra verde · Falta rojo · Sobra ámbar). Al abrir, «Debe haber» es lo que dejó el turno anterior (turno, quién y cuándo) o, en el primer turno, el fondo fijo de la caja.
- **El mismo bloque de motivo** cuando no cuadra: «Hay una diferencia de − Q 20.00: explica por qué», motivo de una lista y nota obligatoria. Al abrir va debajo de «Efectivo en caja» (Faltó al cerrar el turno anterior · Se tomó cambio · Error al contar · Otro); al cerrar sigue en «Revisar», como está aprobado.
- **El mismo pie:** «Contado · debe haber» con su chip a la izquierda; «Cancelar» o «Atrás» sin borde y la acción en índigo a la derecha. La que confirma lleva el monto: «Abrir caja con Q 200.00» / «Cerrar y entregar Q 2,363.50». Se quita el verde.
- **El mismo final:** pantalla de resultado con las tres cifras Debía haber · Contaste · Diferencia. Abrir termina con «Empezar a cobrar»; cerrar con imprimir el corte y «Listo». Aviso «Combinado»: vidrio verde si cuadra; sólido ámbar si abre o cierra con diferencia, con «Ver el turno» / «Ver el corte».
- **Estados:** cargando (esqueleto en «Efectivo en caja», el conteo ya funciona), error con «Reintentar» (sin «Debe haber» ni diferencia inventados; se puede contar y la API calcula), ya abierta o ya cerrada por otra persona (409: quién y a qué hora, y que no se guardó nada), sin permiso (no puede abrir; puede cobrar por transferencia o depósito).

### Lo que falta en la API (◆)

| Pedido | A | Para qué |
| --- | --- | --- |
| `GET /cajas/:id/apertura` (permiso `cajas.abrir`): `fondo_esperado`, `origen` (`turno_anterior` \| `fondo_fijo`) con el turno anterior (id, cerrado_por_nombre, cerrado_en) y, si ya hay turno abierto, quién y desde cuándo | A3 | La tarjeta «Efectivo en caja» al abrir. Hoy el panel lee `GET /cajas/:id/turnos` (pide `cajas.ver`, que el cajero puede no tener) y no conoce el fondo fijo del primer turno |
| `POST /cajas/:id/abrir` acepta `denominaciones[]` y `motivo` (obligatorio si lo contado no es el `fondo_esperado`: 422) | A3 | Guardar el conteo de apertura y explicar la diferencia, igual que el cierre |
| `CajaTurno` y `GET /cajas/turno-actual/resumen` devuelven `diferencia_apertura` y `motivo_apertura` | A3 | Que se vea en el turno y en el corte de cierre («Abrió con − Q 20.00 · motivo») |
| Evento `caja.abierta` (caja_id, empresa_id, turno_id, cajero_id, esperado, contado, diferencia, motivo) en el catálogo | A3 (notify para el aviso) | Avisar a supervisión cuando una caja abre con diferencia |
| 409 `turno_abierto` de abrir y el 409 de cerrar sin turno con `abierto_por_nombre`/`abierto_en` o `cerrado_por_nombre`/`cerrado_en` en el `problem+json` | A3 | Decir quién abrió o cerró la caja en lugar de «Turno abierto» |

Sin la API nueva se puede construir casi todo: el contenedor, el encabezado, el conteo, el pie, el resultado y los avisos. Mientras tanto, «Debe haber» sale de `GET /cajas/:id/turnos` (o se omite sin `cajas.ver`) y la diferencia de apertura se muestra pero no se puede explicar.

### Preguntas para el PM (con mi recomendación)

1. **Al abrir, ¿contar billete por billete o basta con decir «está completo»?** Recomiendo contar igual que al cerrar (es el mismo componente y el fondo es pequeño). Si cuadra a la primera, se abre sin más.
2. **Si al abrir falta o sobra dinero, ¿qué pasa?** Recomiendo dejar abrir con motivo obligatorio (no frenar la ventanilla), que quede en el turno y en el corte, y avisar a la supervisión. No se le carga a nadie automáticamente.
3. **Montos rápidos (Q 300, Q 1,000, «Igual que ayer»).** Recomiendo quitarlos: el fondo ya no se escribe a mano (B1) y el de fábrica es Q 200.
4. **¿Imprimir algo al abrir?** Recomiendo que no: la apertura aparece en el corte del cierre (con qué abrió y si cuadró). Así se imprime una sola hoja por turno.
5. **¿Quién ve la diferencia de apertura?** Recomiendo un aviso sólido ámbar a quien recibió la entrega del turno anterior y a admin y contabilidad, con «Ver el turno».
6. **Abrir y cerrar desde el teléfono.** Recomiendo que los dos funcionen a pantalla completa, como ya funciona el cierre hoy.

## Configuración de TV (aprobada 18 dic)

**Aprobada con las 12 recomendaciones (18 dic 2026):** el PM pidió seguir las recomendaciones de lo pendiente («sigue las recomendaciones… asume y recomienda»). Si el PM cambia alguna respuesta, se ajusta aquí y en el panel.

Propuesta del 18 dic 2026 (rama `lider/diseno-tv-config`). Son las pantallas de configuración de la TV que aún no tenían tablero, con la API ya hecha en sus ramas (todavía no en `main`): el pedido **N-A7** del contrato `contratos/nodo-iptv.md` (rama `agente/a6-nodo-conciliar`: conector, envíos, conciliación y tokens de Nodo; credenciales de TV y planes con IPTV de A1) y el **CATV por modelo de ONU** en el ACS (rama `agente/a6-catv-corte`, `/integraciones/acs/modelos-catv`). Generador `generadores/tv_config_1218.py`; página «Configuración de TV (propuesta 18 dic, pendiente de aprobar)» de `canvas.json`; imágenes en `capturas/tv-config-1218/despues/` (1280 y 390, claro y oscuro; son pantallas nuevas, no hay «antes»). Sistema visual de `auditoria-2026-11-30.md`.

### Qué incluye

| Tablero | Qué muestra | Estados |
| --- | --- | --- |
| `TvNodo` | Ajustes › Integraciones › **Nodo (IPTV)**, subpágina con «‹ Atrás» como Iris. Franja con el estado (Conectado, Encendido sin probar, La prueba falló, Apagado, Sin configurar), el interruptor y «Probar conexión». Pestañas: **Conexión** (URL, token y secreto de salida enmascarados con «Cambiar», secreto de entrada con «Regenerar» que se ve una sola vez con «Copiar», última prueba, empresas que comparten el Nodo con «y 1 más que no ves», lo que hay en cola); **Envíos** (Por revisar, En cola, Todos; «Reintentar» en rechazados y en los que Nodo no respondió; descartados sin botón porque los corrige la conciliación); **Conciliación** (corridas con su resultado, contadores de la elegida, ejemplos con sus diferencias, «Conciliar ahora» con avance en la isla, 409 si ya corre una, apagada si Nodo está apagado); **Acceso de Nodo** (tokens del usuario «Nodo»: generar, ver una sola vez, revocar); **Entrega de la clave** (ajuste por empresa `iptv.entrega_credenciales`: en persona, por Iris o por Argos) | `{"t":"conexion\|envios\|conciliacion\|acceso\|entrega"}`, `{"c":"operativo\|sinprobar\|falla\|apagado\|sinconf"}`, `{"m":"no\|regenerar\|secreto\|apagar\|probado\|conflicto\|reintentado\|conciliando\|encurso\|generar\|token\|revocar\|guardado"}`, `{"e":"ok\|vacio\|error\|cargando"}`, `{"pm":"lectura"}` |
| `TvNodoMovil` | Lo mismo en el teléfono, por pantallas, con la acción principal fija abajo | `{"p":"conexion\|secreto\|envios\|conciliacion\|corrida\|acceso\|token\|entrega\|error\|cargando\|lectura\|sinconf"}` |
| `TvNodoPlan` | El **formulario del plan con IPTV** (el de Red › Planes, `RedPlanForm`) con la sección «Televisión»: pantallas a la vez, equipos máximos («Lo de Nodo (pantallas + 2)» u «Otro número», 422 si es menor que las pantallas), grupos de canales del catálogo de Nodo (cargando, error con «Reintentar», vacío, grupo que ya no existe en Nodo) y, en «Así queda», **En Nodo** con su estado (al día, enviando, rechazado, no respondió, nunca enviado, Nodo apagado o sin configurar) y «Reintentar» o «Enviar a Nodo» | `{"s":"enviado\|pendiente\|rechazado\|fallido\|nunca\|apagado\|sinconf"}`, `{"g":"ok\|borrado\|cargando\|error\|vacio"}`, `{"v":"ok\|e422\|guardado"}`, `{"pm":"lectura"}` |
| `TvNodoPlanMovil` | El plan en el teléfono: pantallas, equipos, grupos a pantalla completa y En Nodo | `{"p":"tv\|grupos\|sinc\|error"}` |
| `TvNodoFicha` | **Solo lo que cambia** en la vista rápida del servicio IPTV: el bloque de usuario y contraseña de TV («Ver contraseña» auditado, «Restablecer», «Contraseña puesta en Nodo») y los decodificadores ya están en `ServClienteIptv` / `ServClienteIptvMovil` («Servicios del cliente», aprobada el 17 dic) y no se repiten. Aquí: primer ingreso, cómo se entrega la clave según el ajuste de la empresa y «Restablecer» con «Que la genere Argos» o «Escribirla» (la API acepta las dos) y su error de formato | `{"r":"generar\|escribir\|e422\|ninguno\|iris\|argos\|hecho"}` |
| `TvNodoFichaMovil` | Restablecer en el teléfono | `{"r":"generar\|escribir\|hecho"}` |
| `TvCatvModelos` | Ajustes › Integraciones › ACS (GenieACS) › **Cable por modelo**: ayuda corta («la ruta es el interruptor del cable dentro de la ONU; cambia según el fabricante; Argos nunca inventa una»), lista con modelo, ruta TR-069, valores de encendido y apagado, tipo, nota y última prueba; agregar y editar en panel lateral (con `version`), 422 en la ruta o en el valor de apagado, 409 por otra persona y 409 por modelo repetido; «Probar» con lo que guarda el ACS o en vivo con un servicio (no cambia nada en el equipo) y su resultado, 422 `equipo_sin_acs` y 409 `acs_no_operativo`; quitar con confirmación; aviso si el ACS no está operativo | `{"m":"no\|nuevo\|editar\|e422\|e409\|repetido\|probar\|prueba_ok\|prueba_err\|prueba_acs\|quitar\|guardado"}`, `{"a":"operativo\|apagado"}`, `{"e":"ok\|vacio\|error\|cargando"}`, `{"pm":"lectura"}` |
| `TvCatvModelosMovil` | Lo mismo en el teléfono | `{"p":"lista\|form\|e422\|probar\|resultado\|vacio\|error\|cargando\|lectura"}` |

Todos aceptan `{"tema":"osc"}` y `{"notas":"no"}`. En la computadora, las cajas oscuras cambian de estado y la caja índigo trae las preguntas.

### Preguntas para el PM (cada una con su recomendación)

1. **¿Dónde se elige cómo recibe el cliente su clave de TV?** Es un ajuste de cada empresa: en persona, la manda Iris o la manda Argos. Recomiendo ponerlo como pestaña «Entrega de la clave» en la pantalla de Nodo, que es donde se piensa en la TV, y que en Ajustes › Empresas se vea sin poder cambiarlo, con un enlace aquí.
2. **¿«Conciliar ahora» pide confirmación?** Solo vuelve a mandar a Nodo lo que no coincide; no corta ni borra a nadie. Recomiendo que no pida confirmación: la barra de abajo muestra el avance y se puede seguir trabajando.
3. **Regenerar el secreto de entrada.** Mientras el equipo de Nodo no pegue el nuevo, Nodo no puede avisarle nada a Argos. Recomiendo pedir confirmación con el botón rojo y mostrar el secreto nuevo una sola vez, con «Copiar».
4. **Revocar el token de Nodo.** La regla de la casa pide un motivo al revocar, pero hoy la API no lo guarda. Recomiendo pedir el motivo y que la API lo guarde (◆); mientras tanto, solo la confirmación.
5. **Abonados que solo están en Nodo** (los que Nodo factura o regala). Recomiendo mostrarlos en la conciliación como «Solo en Nodo», sin botón: Argos no los toca y los decide el equipo de Nodo.
6. **Equipos máximos del plan.** Si no se dice nada, Nodo deja pantallas + 2. Recomiendo dejar «Lo de Nodo» marcado de fábrica y usar «Otro número» solo para planes especiales.
7. **Un plan que todavía no llegó a Nodo** no se puede asignar a ningún cliente. Recomiendo avisarlo también en la lista de planes («Aún no está en Nodo» con «Enviar a Nodo»), no solo dentro del plan.
8. **Restablecer la contraseña de TV: ¿la inventa Argos o se escribe?** Recomiendo que Argos la genere de fábrica y que se pueda escribir una a mano cuando el cliente pide una que recuerde.
9. **¿Dónde va «Cable por modelo»?** La lista no cabe en el panel del ACS. Recomiendo una página propia con «‹ Atrás», y en el ACS una fila «Cable por modelo · 4 modelos · 1 falló» que la abre.
10. **¿Traer rutas de ejemplo por fabricante?** Ahorraría tiempo, pero una ruta equivocada simplemente no corta el cable. Recomiendo no traerlas: se cargan probándolas en una ONU real, y el manual explica dónde buscarlas.
11. **Quitar la ruta de un modelo.** Los cortes de cable de esas ONU dejan de hacerse solos y pasan a Iris como orden de campo. Recomiendo pedir confirmación con botón rojo y decir cuántos servicios de cable lo usan.
12. **Modelos que el ACS tiene y aún no tienen ruta.** Recomiendo mostrar arriba «3 modelos del ACS sin ruta» para cargarlos con un clic (◆).

### API que falta (◆)

| ◆ | Qué falta | Dónde se ve | Dueño |
| --- | --- | --- | --- |
| 1 | Ajuste por empresa `iptv.entrega_credenciales` (`ninguno` \| `iris` \| `argos`): `GET/PUT` con `version` (409), permiso propio, auditoría y evento de configuración; y el envío por notify del aviso «Datos de tu TV» (WhatsApp o correo) cuando vale `argos`. Hoy no existe en ninguna rama (N-A6) | `TvNodo` › Entrega de la clave; `TvNodoFicha` («Se entrega») | A1 (ajuste) y A6 / notify (envío) |
| 2 | `EnvioNodo` y los `ejemplos[]` de `ConciliacionNodo` traen solo `servicio_id` / `plan_id`: faltan el código y nombre del servicio, el nombre del cliente y el nombre del plan, para no leer cada servicio aparte | `TvNodo` › Envíos y Conciliación | A6 |
| 3 | `GET /integraciones/nodo/envios` acepta un solo `estado`: «Por revisar» necesita `estado=rechazado,fallido` en una consulta | `TvNodo` › Envíos | A6 |
| 4 | `POST /integraciones/nodo/tokens/:id/revocar` sin `motivo` (la regla de confirmación de nivel 2 lo pide) | `TvNodo` › Acceso de Nodo | A1 |
| 5 | Corrida `en_curso` sin el total a revisar: la barra de avance necesita `total` (o `lotes_total`) | `TvNodo` › Conciliación (isla) | A6 |
| 6 | Catálogo de grupos (`GrupoCanalesNodo`) con la cantidad de canales de cada grupo, si Nodo la da | `TvNodoPlan` | A6 (y Nodo) |
| 7 | CATV: probar una ruta **antes de guardarla** (`POST /integraciones/acs/modelos-catv/probar` con modelo, ruta, valores y tipo en el cuerpo); hoy solo se prueba una guardada (`…/:id/probar`) | `TvCatvModelos` (agregar) | A6 |
| 8 | CATV: cuántos servicios de cable usan cada modelo y buscar servicios por modelo de ONU para «Probar en vivo» (`GET /servicios?modelo_onu=&tipo_servicio=cable`) | `TvCatvModelos` (lista, probar, quitar) | A6 (con A1) |
| 9 | CATV: modelos que el ACS conoce y aún no tienen ruta (`GET /integraciones/acs/modelos-vistos`) | `TvCatvModelos` (pregunta 12) | A6 |

## Etiqueta «Demo» de la empresa (A4, 24 dic 2026, rama `agente/a4-empresa-demo`)

Pedido del líder sobre la PR #493 de A6 (`EmpresaGrupo.es_demo` y `demo_cargada_en`, solo lectura). No hay tablero para esto: se sigue el patrón de etiquetas que ya existe y queda anotado aquí.

- **Etiqueta** (`EmpresaDemoBadge`): «Demo», ícono `flask-conical`, color de advertencia y variante `outline` (regla de la auditoría del 30 nov: `outline` para la etiqueta de tipo, como Residencial/Empresarial, nunca para un estado; la marca es inmutable, no es un estado). Advertencia y no neutral porque pide atención: nada de la empresa sale a clientes ni a equipos. El globo lo dice: «Empresa de demostración: nada de ella sale a clientes ni a equipos reales». Sobre la pastilla elegida (fondo índigo) va en `subtle`, que lleva su propio fondo y se lee en claro y oscuro.
- **Dónde:** junto al nombre en las pastillas de empresa de Ajustes (la lista), en la ficha «Datos de la empresa» (junto a «Activa») y en el resumen de la empresa (junto al nombre y en su selector), y en el selector de la empresa activa (menú de la cuenta en la computadora, panel de la cuenta y fila de la cuenta de «Más» en el teléfono).
- **Sin acciones:** la marca no se edita ni se quita desde el panel (solo por consola, `demo:operacion --empresa-demo`).
- **Pendiente de API:** `GET /me` (`EmpresaResumen`) no trae `es_demo`; mientras tanto el selector la toma de `GET /empresas` (`empresas.ver`). Sin ese permiso no se marca nada (pedido en `.claude/integration/a4.md`).

## IP elegida en la vista rápida de una red (A4, 24 dic 2026, rama `agente/a4-red-ips-seleccion`)

Bug del PM: en la ficha del router › «Red e IPs», al tocar una IP del mapa el diseño se desbordaba a lo ancho (solo en pantalla ancha, ≥ 1280 px). La causa era de maquetación: la vista rápida va en una columna de 23rem y el detalle de la IP (nombre del cliente, user PPP y plan en una línea) la empujaba a su ancho natural; la ficha quedaba con scroll horizontal y se cortaban «Ver completo», «Abrir» y los valores de la derecha. Pasaba igual en Red › Direcciones IP.

- **Pendiente de ver con el PM:** `Redes1216RouterRed` no dibuja el estado «IP elegida». Se sigue el detalle del tablero `RedIps` (#397): `.11` · nombre · user PPP · plan, «asignada desde …» y «Abrir»; en la columna angosta lo que no cabe termina en «…» (el texto completo queda en el globo de la celda). En el teléfono no cambió nada: ya cabía.

## Padre del plan partido en grupos (A4, 24 dic 2026, rama `agente/a4-padre-grupos`)

Sobre la PR #503 de A1 (`contratos/control-velocidad.md` §14.3). No hay tablero; se sigue lo que ya existe.

- **Vista previa del control de velocidad** (`EstrategiaVistaPrevia`, `POST /routers/:id/vista-previa-estrategia`): la advertencia `padre_en_grupos` sale como las demás, con `UAlert` de advertencia (ícono `triangle-alert`, color ámbar) y el `mensaje` de la API tal cual. No se agregó texto propio ni se repite en otro lugar.
- **Pendiente de diseño: cuántos planes quedaron en grupos tras la última reconciliación.** La ficha del router no muestra hoy el resultado de la última reconciliación (solo el modal «Reconciliar ahora» con su vista previa y el estado del trabajo), y `GET /routers/:id/reconciliaciones/:job_id` (`ReconciliacionEstado`) no trae `grupos_padre[]` ni los avisos. El lugar que parece natural es el estado «completada» de ese modal («N planes en grupos» con el detalle de los avisos), pero hace falta que la API lo exponga y que el PM lo apruebe. No se inventó pantalla (pedido a A1 en `.claude/integration/a4.md`).

## Seguridad, segunda ronda (A4, 25 dic 2026, rama `agente/a4-seguridad-2`)

Pantallas de lo que A1 (NUC-3), A6 (INF-7) y A2 (RADIUS-9) dejaron en la API (`docs/seguridad/auditoria-2026-12/`). No hay tableros nuevos; se siguen los existentes y queda anotado aquí.

- **Tokens de API** (`/usuarios/tokens`, tablero de Usuarios): columna «Vence» («No vence» o la fecha; en ámbar si ya pasó) junto a «Último uso». Estado con ícono, texto y color: Activo (verde), **Vencido** (ámbar, `calendar-x`) y Revocado (gris). Un vencido todavía se puede revocar. Aviso ámbar arriba de la lista con los activos que llevan más de 90 días sin usarse (desde el último uso o, si nunca se usó, desde que se creó) y la marca «Más de 90 días sin usarse» en su fila. Al crear, «Vence» es opcional (`CampoFecha`, desde mañana): el token deja de funcionar al terminar ese día en Guatemala.
- **Formulario del usuario:** al editar, bajo la contraseña, «Al cambiar la contraseña se cierran las demás sesiones y se revocan los tokens de API de este usuario. Las integraciones de Iris, Horus y Nodo no se ven afectadas.» Al restablecer por enlace, la pantalla de «Listo» dice cuántos tokens se revocaron.
- **Respaldos** (tablero `Respaldos`/`RespaldosMovil`): bajo «Solo local», el motivo (`ubicacion_motivo`): «No se copió al almacenamiento externo porque no hay clave de cifrado» o «Copia externa pendiente»; en el teléfono va en la fila. Con `remoto_sin_cifrar`, aviso ámbar arriba de la lista con el comando `sudo argosisp clave-respaldos generar`, y la pieza «Copia fuera del servidor» dice «Detenida: falta la clave».
- **Router:** en «Editar», bajo el secreto RADIUS, la casilla «Permitir clientes de otros NAS» con la ayuda de A2. Solo con RADIUS.
- **Eventos de red de tipo `radius`:** etiqueta «RADIUS» (`shield-x`) y el resultado escrito: «Rechazado: el cliente no es de este router» (rojo), «Registrado: el cliente entró por otro router» (ámbar, modo `registrar`) o «Ignorado: el paquete decía ser de otro router» (rojo). En la ficha del router no cuentan como «Un comando reciente falló».
- **Pendiente de diseño: tarjeta «Clientes que entran por otro router»** (`NasDistintosTarjeta`, `GET /red/nas-distintos?dias=7`). Sin tablero: se siguió el patrón de `RoutersDuplicadosAviso`. Va en Red › Routers, debajo de los contadores y antes de la lista, siempre (el modo es de toda la instalación): el modo vigente como etiqueta («Solo se registra» ámbar o «Solo desde su router» verde), «N clientes entran por otro router · últimos 7 días» y una fila por router con los NAS por los que entraron, cuándo fue el último y «Ver servicios» (`/servicios?router=`). Con `registrar` y la lista vacía, aviso verde «Ya se puede activar el bloqueo: cambia `RADIUS_NAS_MODO=rechazar` y corre `argosisp levantar`». En la ficha del router aparece solo si ese router tiene clientes que entraron por otro. Si la lectura falla, el error con «Reintentar». Falta que el PM apruebe el lugar y los textos.

## Directorio de clientes (aprobado 26 dic)

**Aprobado por el PM el 26 dic 2026** («Apruebo el diseño»), con las recomendaciones de abajo: 1) buscador en Día a día y en Ctrl K; 2) Ajustes con una sola entrada y tres pestañas; 3) se crea la pantalla de Zonas; 4) municipio en texto libre; 5) aviso en la campana (◆ 1, se construye); 6) `/conectar` dice «en Horus o en otro Argos»; 7) un solo «Buscando…» para toda la búsqueda (sin goteo por ahora, ◆ 3 queda para después). ◆ 2, ◆ 4 y ◆ 5 quedan opcionales con el sustituto dibujado.

Pantallas para buscar a un cliente en todos los servidores Argos a la vez (contrato Iris §16, API ya en `main`). Generador `generadores/directorio_1226.py`, tableros `Dir*` (escritorio y `*Movil`), imágenes en `capturas/directorio-1226/`.

### Dónde va cada pantalla

| Pantalla | Lugar en el menú | Ruta | Permiso |
| --- | --- | --- | --- |
| Buscador | **Día a día › Directorio**, debajo de Clientes. También en Buscar (Ctrl K): «Buscar en todos los servidores» | `/directorio` | `directorio.buscar` (y el directorio encendido) |
| Servidores | **Ajustes › Comunicación e integraciones › Directorio de clientes**, pestaña «Servidores» | `/configuracion/directorio/servidores` | `directorio.conexiones` |
| Quién puede buscar | Misma entrada, pestaña «Quién puede buscar» | `/configuracion/directorio/alcances` | `directorio.alcance` |
| Este servidor comparte | Misma entrada, pestaña «Este servidor comparte» | `/configuracion/directorio/compartir` | `directorio.exponer` |
| Zonas (con Municipio) | **Ajustes › Clientes y portal › Zonas** (pantalla nueva: hoy no existe) | `/configuracion/zonas` | `zonas.ver`, `zonas.crear`, `zonas.editar` |

Es una sola entrada en Ajustes con tres pestañas, como «Portal del cliente»: cada pestaña aparece solo con su permiso, y la entrada aparece si se tiene cualquiera de los tres.

### Textos

- **Niveles:** «Ninguno» (no busca ahí), «Resultado» (ve nombre, zona, estado y cuántos servicios), «Básica» (ve además teléfono, correo y dirección), «Servicios» (ve además sus servicios con plan y estado).
- **Estado de un servidor** (ícono + texto + color, y debajo qué pasó y qué hacer): «Responde» (verde), «No responde» (ámbar, tardó más de 2 s o dio error), «Sin acceso» (rojo: el otro servidor revocó la conexión o dejó de compartir), «Versión incompatible» (ámbar: actualizar el que esté atrás), «En pausa» (gris: no respondió 3 veces, se vuelve a probar solo en 30 s), «Identificador cambiado» (rojo: respondió otra máquina; hace falta un enlace nuevo) y «Sin probar» (gris).
- **Estado del cliente:** los colores fijos del servicio: Activo verde, Limitado ámbar, Suspendido rojo, Retirado gris, Por instalar celeste, Sin servicios gris.
- **Búsqueda:** «Búsqueda completa. Respondieron los 4 servidores» (verde) o «Faltan servidores: Oriente y Altiplano. Lo que ves llegó de Norte y Sur» con «Reintentar los que faltan» (ámbar). Con servidores sin responder nunca se dice «no existe».
- **Rótulo del grupo:** «Misma ficha · grupo 1» (celeste): el mismo cliente en dos empresas del mismo servidor.
- **Siempre visible:** «Nunca por NIT ni DPI» en el buscador y «Sin saldos ni documentos: eso se ve en el panel de su servidor» en la vista rápida.
- **Regla de arriba en «Quién puede buscar»:** «Por defecto nadie busca, ni el administrador».

### Decisiones tomadas

1. El buscador busca **solo al pulsar** «Buscar» o Enter: cada búsqueda pregunta a todos los servidores y cuenta para el tope por minuto.
2. Resultados **agrupados por servidor**, cada grupo con su estado, cuántos resultados dio y hasta qué nivel ve la persona ahí. Un servidor que no respondió queda con su aviso y su «Reintentar», nunca como «0 resultados».
3. **Vista rápida al lado de la lista** (sin quitarle la lista), con dos pestañas: Básica y Servicios. Si el alcance no llega a Servicios, la pestaña lo explica. «Abrir ficha» solo en el servidor propio; en los otros, «Copiar código» (abrir en el otro servidor es de la fase F4).
4. **El enlace de conexión se ve una sola vez**, con «Copiar», el vencimiento contando (15 min) y «Ya lo copié».
5. «Dar de baja» un servidor, «Revocar» un directorio y apagar el directorio o la exposición: **confirmación con resumen y botón rojo** (nivel 1). La API no recibe motivo.
6. «Quién puede buscar» se elige **por rol y por persona**. Por persona, cada fila dice lo que da su rol y la primera opción es «Como su rol». Lo que el otro servidor no permite aparece apagado con su explicación. Las empresas demo van marcadas y en «Ninguno».
7. Si el rol no tiene el permiso «Buscar en el directorio», un aviso ámbar con «Abrir Roles y permisos».
8. En Zonas, **Municipio es opcional y texto libre**; una lista avisa cuántas zonas no lo tienen.

### Preguntas para el PM (cada una con su recomendación)

1. **¿El buscador va en Día a día?** Recomiendo que sí, debajo de Clientes, y además en Buscar (Ctrl K).
2. **¿Ajustes con una sola entrada y tres pestañas?** Recomiendo que sí, como «Portal del cliente».
3. **Zonas no tiene pantalla hoy.** Recomiendo crearla en Ajustes › Clientes y portal con nombre, municipio y empresa sugerida.
4. **¿Municipio libre o de una lista?** Recomiendo texto libre ahora; la lista de los 340 municipios queda para después si hay errores de escritura.
5. **¿Avisar en la campana cuando un servidor queda «Sin acceso» o con «Identificador cambiado»?** Recomiendo que sí (◆ 1).
6. **La página que abre el enlace `/conectar` en el navegador** hoy dice «se pega en Horus». Recomiendo cambiarla a «se pega en Horus o en otro Argos (Directorio de clientes)».
7. **Resultados que van llegando de a poco** (pedido L1 del plan). La API responde todo junto en 2,5 s como mucho. Recomiendo mostrar «Buscando…» por servidor y dejar el goteo para después (◆ 3).

### API que falta (◆)

| ◆ | Qué falta | Dónde se ve | Dueño |
| --- | --- | --- | --- |
| 1 | Aviso en la campana para quien tiene `directorio.conexiones` cuando un servidor pasa a `sin_acceso` (incluido `uid_cambiado`); hoy solo sale el evento interno `directorio.conexion_cambiada` | `DirServidores` (pregunta 5) | A1 / notify |
| 2 | «Último uso» de cada credencial que este servidor dio (`CredencialDirectorio.ultimo_uso_en`) y `motivo` al revocar, si el PM lo pide | `DirCompartir` | A1 |
| 3 | Resultados por goteo (cada servidor apenas responde): hoy `POST /directorio/buscar` responde todo junto | `DirBuscador` | A1 |
| 4 | `CredencialDirectorio.empresas` trae solo ids: el panel resuelve los nombres con las empresas que ve; si una no la ve, se muestra «1 empresa más» | `DirCompartir` | A1 (opcional) |
| 5 | Cuántas personas buscan en un servidor (para el resumen de «Dar de baja» y «Apagar») | `DirServidores` | A1 (opcional; sin él, el resumen omite esa línea) |

### Construido en el panel (A4, 26 dic) y diferencias con los tableros

Ajustes de texto pedidos por Iris (comparó con lo que ve la persona allá), ya aplicados en el panel:

1. **Quién puede buscar, nivel «Resultado»:** «Resultado: ve nombre, zona, estado y cuántos servicios. No alcanza para abrirle un ticket desde Iris» (el tablero decía solo la primera frase).
2. **Junto a la regla de quién puede buscar**, una línea más: «Para buscar desde Iris, además: su permiso en Iris y su usuario de Argos vinculado».
3. **Servidores:** la etiqueta «Iris ve el buscador» pasa a «Disponible para Iris», con debajo «Puede tardar hasta 6 horas en aparecer. Para verlo ya: en Iris, Integraciones › Argos › Revisar ahora».
4. **«Excluir este servidor»** lleva la nota «En Iris el servidor propio nunca aparece en "otros Argos"».
5. **Rótulos iguales a Iris:** «Por instalar» pasa a «Pendiente de instalación»; el rótulo del grupo `misma_ficha` pasa de «Misma ficha · grupo 1» a «Mismo cliente en otra empresa», sin número.
6. **Servidores:** un servidor con `contrato_directorio` 1.0.x lleva una marca ámbar «Conviene actualizar» aunque responda.

Diferencias del panel con los tableros (para corregir el tablero o la API, no calladas):

- **Rutas de Ajustes:** las pestañas van en `/configuracion/directorio?pestana=servidores|alcances|compartir`, como las demás entradas agrupadas (Bancos, Portal del cliente); `/configuracion/directorio/servidores`, `/alcances` y `/compartir` redirigen a su pestaña.
- **Título y migas:** como en el resto de Ajustes, «Directorio de clientes» y su frase van encima de la tarjeta (no dentro) y las migas terminan en la entrada, sin la pestaña. En el buscador las migas son «Inicio › Día a día › Directorio» y el menú dice «Directorio».
- **Estado de cada servidor en Servidores (27 dic):** sale de `ultimo_estado` de `GET /directorio/conexiones` (último intento real: prueba, búsqueda o lectura). Estado con ícono + texto + color (Responde, No responde, Sin acceso, Identificador cambiado, Versión incompatible, «En pausa hasta HH:MM»), la línea «Último contacto hace X» cuando no responde y el globo «Último intento: hoy HH:MM, en una búsqueda / al abrir una ficha / al pulsar «Probar»». Sin intentos todavía (recién conectado) dice «Sin probar»; nunca un «Responde» inventado. En «Quién puede buscar» el encabezado de cada servidor lleva solo los estados guardados (sin acceso, identificador cambiado).
- **Resultado de conectar, probar y guardar:** avisos de la esquina (toast) en lugar de la isla dibujada; la isla queda para «N cambios sin guardar» en Quién puede buscar.
- **Quién puede buscar:** la lista de roles dice «N servidores · hasta X» o «Nadie busca»; la de personas, solo sus roles (sin «ajustada aquí / como su rol», que pediría leer el alcance de cada persona). El encabezado del rol dice «Lo que elijas vale para todas las personas con este rol» sin el número de personas. Las opciones que pasan del tope del servidor quedan apagadas; la explicación va en el encabezado del servidor («Este servidor te deja ver hasta …»), no en un globo por opción. Necesita además `roles.ver` y `usuarios.ver` para listar.
- **Dar de baja y Apagar:** el resumen omite «Quién busca ahí» (◆ 5).
- **Tope de búsquedas:** «Llegaste al tope de búsquedas por minuto. Espera un momento…» sin «en 40 segundos» (el `Retry-After` va en la cabecera).
- **Teléfono:** la vista rápida y el detalle del rol o la persona van a pantalla completa con «‹ Volver» dentro de la tarjeta; la cabecera del teléfono es la del marco del panel (marca y botones), no «‹ Directorio / Buscar en todos los servidores».
- **Campana:** sin avisos del directorio sigue siendo el enlace a Comprobantes; con alguno abre un menú con cada aviso («Sin acceso a Costa», «Occidente cambió de identificador», «Petén: versión incompatible») que lleva a Servidores.
- **Zonas:** el menú «⋯» de cada zona trae solo «Editar» (sin desactivar ni borrar); las desactivadas se ven en gris con «Desactivada».
