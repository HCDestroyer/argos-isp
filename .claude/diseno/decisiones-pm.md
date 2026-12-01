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

## Factura, servicio y empresa (aprobada por el PM, 30 nov 2026)

Propuesta del 30 nov 2026 a tres pedidos del PM: estados y acciones de la factura (4), «Nueva factura» y promesa desde el servicio (5) y la empresa en un solo lugar (2). **Nada de esto es regla hasta que el PM lo apruebe.** Generador `generadores/factura_servicio_empresa.py`. Página «Factura, servicio y empresa: propuesta (pendiente de aprobación)» de `canvas.json`. Imágenes claras y oscuras, en 1280 y 390, en `capturas/factura-servicio-empresa/`.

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
