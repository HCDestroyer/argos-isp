---
orden: 1
pantallas:
    - /
---

# Inicio

La primera pantalla al entrar al panel. Te saluda y reúne en una sola vista lo que hay que mirar hoy: cuánto se ha cobrado, la cartera vencida, los servicios por estado, si los routers responden, lo pendiente del día, los últimos pagos y la salud del sistema. Cada parte aparece solo si tienes el permiso para verla.

![Inicio del panel con los contadores de Cobro, Cartera, Clientes y servicios y Red, «Para hoy», los últimos pagos, las gráficas de 12 meses y la salud del sistema y de los routers](/capturas/general/inicio.png)

## Quién la usa

- Todos los usuarios del panel entran aquí. **El cajero no:** si tu único rol es `cajero` (sin `admin`), al entrar o al tocar **Inicio** el panel te lleva directo a tu **Caja**.
- **Admin y dueño** ven los contadores arriba y luego «Para hoy». **Los demás roles** ven «Para hoy» primero. En el teléfono, «Para hoy» va siempre primero.
- Cada tarjeta depende de su permiso: **Cobro**, **Cartera** y las gráficas piden `reportes.ver`; **Clientes y servicios** pide `reportes.ver` o, sin él, `servicios.ver`; **Red** y **Salud de los routers** piden `routers.ver`; **Últimos pagos**, `pagos.ver`; **Salud del sistema**, `sistema.ver_salud`.

## Qué ves

### Saludo

Arriba, en la franja de color, «Buenos días», «Buenas tardes» o «Buenas noches» con tu nombre, la fecha, la empresa activa y «Datos al _fecha y hora_»: el momento hasta el que están al día los números. Los números no se calculan en vivo: se actualizan solos cada vez que se emite o anula una factura, se registra o anula un pago, cambia una promesa o cambia el estado de un servicio. Si acabas de hacer algo y no lo ves, espera unos segundos y toca el botón de flechas (⟳) junto a la fecha. A la derecha están la ayuda y el cambio de tema claro u oscuro.

### Contadores

Cuatro tarjetas del mismo alto. Cada una tiene la cifra grande, su tendencia, una línea de los últimos 12 meses y, abajo, dos filas de detalle. **Ver** abre la lista que la explica.

| Tarjeta                  | Qué dice                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Cobro**                | Lo cobrado en el mes, comparado con lo cobrado hasta el mismo día del mes anterior; el porcentaje de lo facturado con su barra y lo que falta; lo cobrado hoy y cuántas facturas se emitieron en el mes.                  |
| **Cartera**              | Lo vencido, cuántas facturas y clientes, y el total por cobrar. La tendencia compara con lo vencido al cierre del mes anterior (si sube, sale en rojo). Abajo, las promesas activas y lo vencido hace más de 60 días.      |
| **Clientes y servicios** | Los servicios activos, el neto de altas menos bajas del mes, una barra con activos, limitados y cortados, y los limitados, cortados y retirados: cada uno abre la lista de **Servicios** con ese estado. El número de activos abre los activos. |
| **Red**                  | Cuántos routers están en línea de los que tienes, cuántos no responden y cuántos servicios se quedaron sin navegar por eso; abajo, los servicios conectados ahora y el porcentaje de servicios PPPoE en línea. **Ver** baja hasta «Salud de los routers», donde está qué router falla y desde cuándo. |

Cuando hay algo que atender, la tarjeta lleva una barra de color a la izquierda: ámbar en Cartera si hay vencido, roja en Red si un router no responde.

Sin `reportes.ver` (por ejemplo, soporte), la tarjeta se llama **Servicios** y muestra los servicios por estado, las instalaciones pendientes y los clientes al día, sin montos.

### Para hoy

Lo que hay que atender hoy, en rojo primero y luego en ámbar e informativo, cada renglón con su botón:

- **Routers sin respuesta**, con **Abrir** (la ficha del router).
- **Trabajos que fallaron en la cola** (con `sistema.ver_salud`), con **Ver detalle**.
- **Promesas que vencen hoy**, con **Ver**.
- **Promesas por aprobar**, con **Revisar**.
- **Comprobantes por revisar**, con **Revisar**.

Se ven hasta 5 (3 en el teléfono) y **Ver N más** muestra el resto. Si no tienes permiso para actuar sobre un renglón, en lugar del botón aparece una flecha para verlo. Sin pendientes dice «Todo al día».

### Últimos pagos

Con `pagos.ver`: los últimos pagos con el cliente, el método, la hora y el monto. Las pestañas **Todos**, **Registrados** y **Anulados** filtran la lista; **Ver todos los pagos** abre **Pagos**.

### Gráficas de 12 meses

- **Facturado y cobrado**: dos columnas por mes, con una frase arriba que dice cuánto de lo facturado en el mes ya se cobró.
- **Facturas y pagos**: cuántos documentos hubo cada mes.

El botón de la esquina cambia entre la gráfica y la tabla con los mismos números. En el teléfono va una sola gráfica de 6 meses con **Montos** y **Conteos**.

### Salud del sistema y Salud de los routers

Al fondo, lado a lado y del mismo alto:

- **Salud del sistema** (`sistema.ver_salud`): servidor y base de datos, colas, eventos, RADIUS, CoA y cortes, procesos automáticos y respaldos, y el uso de procesador, memoria y disco. Se actualiza sola cada 45 segundos mientras miras la pantalla. **Ver detalle** abre **Sistema › Salud**.
- **Salud de los routers** (`routers.ver`): primero los que no responden («Sin respuesta», desde qué hora y cuántos servicios tienen) con **Abrir**; luego los que nadie mide todavía («Sin medir») y los que están en línea con su último contacto. Hasta 5 y **Ver los N routers**.

Si solo tienes permiso para una de las dos, esa ocupa la fila entera.

### Empresa activa

Si trabajas con varias empresas, los números son de la empresa elegida en el selector de la cuenta. Con «Todas las empresas» ves el consolidado.

## Acciones

### Actualizar los números

- **Permiso:** `reportes.ver` o `routers.ver`
- **Dónde:** el botón ⟳ junto a la fecha, en la franja de arriba.
- **Qué pasa:** vuelve a leer los contadores, los routers, «Para hoy» y los últimos pagos. No cambia nada.

## Preguntas frecuentes y errores

- **«No veo Cobro ni Cartera».** Tu usuario no tiene `reportes.ver`. Pídelo a un administrador si lo necesitas.
- **Aparece «No se pudieron leer los indicadores» con «Reintentar».** No se pudieron leer los números del tablero. El panel no muestra cifras viejas ni en cero junto al error: toca **Reintentar** y, si sigue, avisa a soporte técnico. «Para hoy», los pagos y la salud siguen visibles porque se leen aparte.
- **Red dice «No se pudo leer el estado de los routers».** Solo esa parte falló; toca **Reintentar** en la tarjeta.
- **Un router sale «Sin medir».** Ni RADIUS ni el sondeo de RouterOS lo han medido todavía; ver [Conectar un router](../red/conectar.md).
- **Un pago que acabo de registrar no se ve en Cobro.** Los números se actualizan unos segundos después del pago. Toca ⟳.

## Relacionado

- [Conoce el panel](../../guia/conoce-el-panel.md)
- [Salud del sistema](./salud-del-sistema.md)
- [Bitácora](./bitacora.md)
