---
orden: 4
---

# Importar desde WispHub

ArgosIsp lee los datos de WispHub por su API pública (https://wisphub.net/api-docs/): clientes y servicios, planes, routers, zonas y facturas con lo cobrado. **Solo lee**: nunca escribe en WispHub. Detalle técnico en `.claude/integration/contratos/importar-otros.md`.

## 1. La clave de API

WispHub permite **una sola clave de API por empresa** y la muestra una sola vez. Tiene los permisos del usuario que la genera, así que:

1. En WispHub, cree un usuario de personal **solo para ArgosIsp**.
2. Dele los permisos de lectura «Lista de Clientes», «Lista de Facturas», «Formas de Pagos Facturas» y «Planes de Internet», y además «Agregar Registros» (WispHub lo exige para leer el detalle de los planes: precio y velocidades).
3. Entre con ese usuario y, en la Lista de Personal, use «Generar Mi APIKey». Copie la clave.
4. En ArgosIsp, Configuración › Importar › WispHub: pegue la clave (y la URL si su cuenta usa otra; por defecto `https://api.wisphub.net`) y pulse «Probar». Debe decir cuántos servicios ve.

La clave se guarda cifrada y nunca se vuelve a mostrar. Si WispHub responde que falta un permiso, el mensaje dice cuál.

## 2. Antes de importar: agregar los routers

Si WispHub no entrega una clave PPPoE en claro (vacía o enmascarada), ArgosIsp la toma del `/ppp secret` del router. Por eso **primero se agrega cada router a ArgosIsp** (túnel WireGuard y API REST con un usuario con la política `sensitive`) y luego se importa. El modo del router (`radius` o `api`) lo elige usted al agregarlo; la importación no lo cambia.

La corrida en seco dice, por router, si está agregado y cuántos servicios quedarían sin clave utilizable.

## 3. Saldos a favor

La API de WispHub no distingue los saldos a favor. Si hay clientes con saldo a favor, prepare un CSV con dos columnas y páselo con `--saldos-a-favor`:

```csv
cliente_id,saldo_a_favor
1234,150.00
```

`cliente_id` es el ID del servicio en WispHub. Entran como saldo inicial a favor; nada se adivina.

## 4. Correr

```sh
pnpm importar --origen=wisphub --dry-run --salida=reporte/                          # en seco
pnpm importar --origen=wisphub --saldos-a-favor=saldos.csv --dry-run --salida=reporte/
pnpm importar --origen=wisphub --saldos-a-favor=saldos.csv --salida=reporte-real/   # real
```

Opciones: `--desde=AAAA-MM-DD` (desde cuándo traer facturas; por defecto la instalación más antigua), `--inferir-redes=24` (WispHub no publica las redes de los routers), `--empresa=<id|nit>`.

## Qué pasa con cada caso

| En WispHub | En ArgosIsp |
| --- | --- |
| Un cliente con varios servicios | Un cliente por servicio; el reporte avisa de los que comparten DPI o NIT para unirlos a mano |
| Servicio «Gratis» | Plan «Cortesía · <plan>» a precio 0, con la velocidad de su plan |
| Servicio «Cancelado» | No se importa; sus facturas pendientes sí |
| Factura «Se Transfirió» | No se cuenta: la deuda pasó a otra factura |
| Factura «En Revisión» | Deuda pendiente |
| Factura «Cancelada» | Solo queda en el archivo del origen |
| Pagos | Uno por factura cobrada (WispHub no publica la lista de pagos) |
| Promesas de pago | No se pueden leer de WispHub |
