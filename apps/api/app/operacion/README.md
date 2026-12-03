# operacion · herramientas de operación (A6)

Comandos para el turno de operación (y la carga de una operación de demostración) que no son de ningún módulo de dominio. Leen por las funciones públicas de los módulos y, si sacan datos sensibles, pasan por una acción de dominio para quedar auditados.

## Secrets PPPoE de emergencia

Para cuando `aaa` (RADIUS) no responde y no vuelve (runbook `docs/runbooks/aaa-caido.md`, paso 3):

```sh
pnpm emergencia:secrets-ppp <router_id> --salida=/ruta/argosisp-emergencia.rsc
# opciones: --perfil-base=default --perfil-suspendido=suspendido --sin-suspendidos --sobrescribir
```

- Acción `routers.exportar_secrets_emergencia` (`actions/exportar_secrets_emergencia.ts`, solo consola, sin endpoint ni permiso de panel). Se audita siempre (`audit.acciones`: quién, cuándo, qué router; nunca el `.rsc`). No cambia nada en la base.
- Lee los mismos registros que entrega `aaa` (`paginaRegistrosAaa` de `#core/aaa`, A1) y descifra `pass_ppp` con `AAA_PPP_KEY`. El texto lo arma `secrets_emergencia.ts`:
    - `activo` / `limitado` → perfil `argosisp-emergencia-plan-<id>[-limitado]`, copia del perfil del plan en el router (o `plan-<id>` con reuso > 1 en modo `simple`, o `--perfil-base`) con el `rate-limit` que mandaría `aaa`, y los pools del plan (`remote-address`, `remote-ipv6-prefix-pool`, `dhcpv6-pd-pool`) si los usa.
    - `suspendido` → `--perfil-suspendido` (el de corte de `lab.rsc`: rate-limit mínimo y `address-list=suspendidos`). `retirado` → no se exporta.
    - IPv4 fija → `remote-address`; /64 de enlace fijo → `remote-ipv6-prefix`. El /56 delegado fijo no tiene atributo en `/ppp secret`: con secrets el cliente recibe otro del pool del perfil mientras dure la emergencia.
    - Todo con `comment="argosisp-emergencia"`; el archivo empieza borrando lo de una importación anterior.
- **Contraseñas solo en el archivo**: se escribe con permisos 0600 y no pisa uno existente (salvo `--sobrescribir`); en pantalla y en el log solo va el resumen (cuántos, por estado, perfiles, omitidos con su motivo).
- Omite (y lo dice) los servicios cuya contraseña no descifra o que tienen caracteres de control.

**Pendiente de laboratorio**: importar el `.rsc` en RouterOS 7.24.5 y comprobar `copy-from` en `/ppp profile add`, `remote-ipv6-prefix` en el secret, que un secret local tiene prioridad sobre RADIUS con `use-radius=yes` y el retiro con `remove [find comment=…]`.

## Operación de demostración (`pnpm demo:operacion`)

Carga en una base vacía una operación de ISP realista para probar pantallas, reportes y rendimiento con volumen: una empresa grande en la región central (opcionalmente una segunda pequeña en Alta Verapaz), su red, sus planes, miles de clientes y **6 meses de historia** (facturación, cobros, cajas, cortes, promesas). Todo pasa por las acciones de dominio, así que la auditoría, el outbox y el libro quedan como si lo hubiera hecho la operación real.

```sh
pnpm demo:operacion                                   # 2 500 clientes, 1 empresa, semilla 20261203
pnpm demo:operacion --clientes 300 --empresas 2       # más chica, con la segunda empresa
pnpm demo:operacion --reanudar                        # sigue una corrida interrumpida
# opciones: --semilla N  --meses 6  --concurrencia 8  --forzar  --sin-envios  --resumen salida.json
```

Variables opcionales (`apps/api/.env.example`): `DEMO_CLIENTES`, `DEMO_SEMILLA`, `DEMO_CONCURRENCIA`; las banderas mandan sobre ellas.

### Qué crea

| Fase           | Acciones                                                                                                                                                     | Qué queda                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| empresas       | `empresas.editar` (completa la primera empresa sin NIT) o `empresas.crear`, `fel.configurar`, `fel.guardar_credenciales`                                     | «Conecta Altiplano, S.A.» con NIT; con `--empresas 2`, «Señal Verapaz, S.A.». FEL con el certificador **falso** en ambiente de pruebas, modo opcional (nunca INFILE)                                                                                                                                           |
| tesorería      | `usuarios.crear`, `cajas.crear`, `cuentas_bancarias.crear`, `plantillas.crear`                                                                               | 3 cajas con su cajero (más una en la segunda empresa), una tesorería por empresa (rol contabilidad), cuentas en Banrural, BI y BAM, 3 plantillas (residencial día 1 y día 15, empresas día 1)                                                                                                                  |
| red            | `zonas.crear`, `routers.crear`, `redes.crear`, `ipv6.crear` (bloque y pools), `olts.crear`, `olts.editar` (puertos PON)                                      | 8 zonas (Zona 18, Mixco, Villa Nueva, Petapa, Amatitlán, Chimaltenango, Antigua, Escuintla), 12 routers: 6 FTTH PPPoE con OLT y puertos PON y bloque IPv6 /40 (pools de enlace /64 y delegación /56), 4 inalámbricos (2 PPPoE, 2 DHCP fija) y 1 corporativo de IP estática; red CGNAT /22 o privada por router |
| planes         | `planes.crear`, `planes.editar` (implementar en cada router), `adicionales.crear`                                                                            | 11 planes: fibra 30/60/100/200, inalámbrico 8/15/25, Pyme fibra 100/300, empresa inalámbrico 30, dedicado 50 1:1; adicionales IPTV y cable                                                                                                                                                                     |
| inventario     | `bodegas.crear`, `productos.crear`, `proveedores.crear`, `compras.registrar`                                                                                 | Bodega central, ONU y antenas con serie, cable drop, conectores y UTP comprados al crédito                                                                                                                                                                                                                     |
| clientes       | `clientes.crear`, `contactos.gestionar`, `servicios.crear`, `importacion.fijar_facturar_desde`, `servicios.agregar_adicional`, `inventario.asignar_comodato` | Clientes con nombres, teléfonos, direcciones por colonia y coordenadas cerca del casco urbano; ~10 % empresas con NIT, el resto CF, DPI o NIT (dígitos verificadores válidos, números al azar). 1 a 3 servicios por cliente, ~15 % con contacto, IPTV y cable en fibra, equipos en comodato                    |
| historia       | ver abajo                                                                                                                                                    | 6 periodos de facturación con cobros, cortes, promesas, notas de crédito, anulaciones, cajas y depósitos                                                                                                                                                                                                       |
| sesiones       | `sesiones.iniciar` (accounting `Start`)                                                                                                                      | ~70 % de los PPPoE activos conectados hoy                                                                                                                                                                                                                                                                      |
| notificaciones | `notificaciones.programar` y, salvo `--sin-envios`, `notificaciones.enviar`                                                                                  | Avisos de los últimos ~400 eventos (factura, pago, cambio de estado, promesa); el correo va al SMTP configurado (mailpit en desarrollo)                                                                                                                                                                        |

La **historia** corre día por día con un reloj simulado (`demo/reloj.ts`), del primer día del mes de hace 5 meses hasta hoy. Cada día: facturación del inicio de ciclo, instalaciones nuevas con su primera factura prorrateada, vencimientos y moras, `promesas.incumplir_vencidas`, depósito del efectivo en custodia (`cajas.depositar`), corte del día siguiente a cada vencimiento (ver excepción 3), notas de crédito y anulaciones del mes, cobros (`pagos.registrar` por caja, transferencia, depósito o pasarela con comisión), promesas (`promesas.crear`, algunas rechazadas por las reglas de la plantilla), retiros (`servicios.retirar`), planes temporales (`servicios.programar_plan_temporal`) y cierre de cajas con entrega a tesorería (`cajas.abrir`, `cajas.cerrar`, `cajas.recibir_entrega`). El día 1 de cada mes: `activos.depreciar`, `diferidos.amortizar` y `libro.sellar`. Hoy las cajas quedan abiertas (turno en curso).

Cada cliente tiene un perfil de pago (puntual, tardío, abonos, adelantado, crónico, desertor) y un método habitual; el monto de cada pago sale de su deuda real en ese momento, por eso al final quedan clientes al día, con saldo a favor, limitados, suspendidos y con promesa vigente. Al terminar imprime (y con `--resumen` guarda) conteos, estados de los servicios, facturas por mes, el cuadre del libro por empresa, los checks mensuales del cierre (`calcularChecks`), los errores por acción y el tiempo de cada fase.

### Reglas

- **Nunca en producción**: con `NODE_ENV=production` el comando se niega (la imagen del compose corre así: se carga desde el checkout, ver «Operación de demostración» en `infra/README.md`).
- **Solo en una base vacía**: con clientes o servicios se niega salvo `--forzar`. Con `--forzar` (o en las pruebas) los crons de facturación se acotan a las empresas de la demo.
- **Reproducible**: la misma `--semilla` y el mismo tamaño generan la misma operación (nombres, red, perfiles, fechas relativas a hoy).
- **Reanudable**: el avance va a `apps/api/tmp/demo-operacion/<base>.json`. Las fases de catálogo y de clientes buscan antes de crear (nombre, NIT, correo o id externo `demo` en `core.ids_externos`); la historia sigue desde el último día terminado (un pago se calcula sobre la deuda del momento, así que repetir el día no cobra dos veces).
- **Fechas**: la fecha contable de los asientos, los periodos, vencimientos, promesas y cortes son las del día simulado. Lo que pone Postgres con `now()` (`created_at`, `audit.acciones.created_at`, apertura y cierre de turnos) queda con la hora real de la carga: la auditoría dice cuándo se escribió.

### Excepciones (no todo pasa por una acción)

Ninguna escritura directa: todo lo que se escribe pasa por una acción de dominio. Lo que se aparta del camino del panel:

1. **Lecturas directas** para decidir (deuda de un cliente, turno abierto, saldo en custodia, facturas sin pagar del mes, servicios del ciclo): solo `SELECT`, con las mismas funciones de lectura de los módulos cuando existen (`esperadoDelTurno`, `saldoCustodia`, `turnoAbiertoDe`, `leerServicio`, `periodosHasta`, `calcularChecks`).
2. **`importacion.fijar_facturar_desde`** para los clientes que ya existían antes de la historia: es la acción del importador que fija desde qué periodo factura Argos, para no cobrar hacia atrás años de servicio.
3. **Crons en paralelo**: los crons de facturación recorren servicio por servicio y la demo tiene 180 días que correr. Para terminar a tiempo se llama en paralelo la misma acción que cada cron usa por dentro y luego, salvo el corte, el cron mismo:
    - días de ciclo: `facturas.emitir` del periodo que empieza (misma clave única por periodo) y después `facturas.generar`, que no encuentra nada pendiente y deja su corrida;
    - cada día: `facturas.vencer` de las facturas con vencimiento pasado y después `facturas.vencer_pendientes` (moras y corrida);
    - días de corte: `servicios.evaluar_estado` de los servicios que pueden cambiar (con facturas vencidas, limitados o suspendidos). El cron completo `servicios.corte` corre solo en el último día de corte de la historia; los demás días no dejan fila en `billing.cortes_ejecutados`.
4. **Reloj simulado**: el comando cambia `Date` y el reloj de Luxon del proceso mientras corre la historia y los restaura al final.
5. **Outbox sin publicar**: los eventos de los 6 meses quedan en `audit.outbox`. Si después levantas el relay, notify, coa y routeros los procesan (correos a mailpit por cada factura y pago, CoA a NAS de documentación que fallan). Carga con los workers apagados y, si no quieres ese aluvión, no levantes el relay sobre esa base (los avisos recientes ya los programó la fase de notificaciones).

## Eventos

`emergencia:secrets-ppp` no emite ni consume. `demo:operacion` no emite eventos propios: los emiten las acciones que llama.

## Archivos

| Archivo                                            | Qué es                                                                           |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| `secrets_emergencia.ts`                            | Arma el `.rsc` y el resumen (sin contraseñas)                                    |
| `actions/exportar_secrets_emergencia.ts`           | Acción auditada: lee los registros de `aaa` y descifra                           |
| `commands/emergencia_secrets_ppp.ts`               | `node ace emergencia:secrets-ppp` (archivo 0600)                                 |
| `tests/operacion/secrets_emergencia.spec.ts`       | Contenido del `.rsc`, auditoría y comando sin fugas                              |
| `demo/plan.ts`, `demo/datos_gt.ts`, `demo/azar.ts` | El mundo de la demo (determinista por semilla): red, planes, clientes y perfiles |
| `demo/preparacion.ts`, `demo/altas.ts`             | Fases de catálogo y altas de clientes y servicios                                |
| `demo/historia.ts`, `demo/reloj.ts`                | La historia día por día con el reloj simulado                                    |
| `demo/operacion.ts`, `commands/demo_operacion.ts`  | Orquestación, guardas, avance, resumen y `node ace demo:operacion`               |
| `tests/operacion/demo_operacion.spec.ts`           | 30 clientes: libro cuadrado, estados, 6 periodos, auditoría, guardas             |
