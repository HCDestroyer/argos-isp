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
#           --conector-iris  --demo-iris (ver «Demo para Iris»)  --empresa-demo (ver «Empresa demo»)
```

Variables opcionales (`apps/api/.env.example`): `DEMO_CLIENTES`, `DEMO_SEMILLA`, `DEMO_CONCURRENCIA`; las banderas mandan sobre ellas.

### Qué crea

| Fase           | Acciones                                                                                                                                                     | Qué queda                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| empresas       | `empresas.editar` (completa la primera empresa sin NIT) o `empresas.crear`, `fel.configurar`, `fel.guardar_credenciales`                                     | «Conecta Altiplano, S.A.» con NIT; con `--empresas 2`, «Señal Verapaz, S.A.». FEL con el certificador **falso** en ambiente de pruebas, modo opcional (nunca INFILE: otra empresa con certificador real detiene la demo)                                                                                                                                           |
| tesorería      | `roles.crear`, `usuarios.crear`, `cajas.crear` (y `cajas.editar` en corridas anteriores), `cuentas_bancarias.crear`, `plantillas.crear`                                                                               | 3 cajas con su cajero (más una en la segunda empresa); con FEL opcional cada caja es «El cajero elige» con el interruptor apagado y los cajeros llevan además el rol `cajero_elige_factura` (`pagos.elegir_certificacion`), una tesorería por empresa (rol contabilidad), cuentas en Banrural, BI y BAM, 3 plantillas (residencial día 1 y día 15, empresas día 1)                                                                                                                  |
| red            | `zonas.crear`, `routers.crear`, `redes.crear`, `ipv6.crear` (bloque y pools), `olts.crear`, `olts.editar` (puertos PON), `antenas.crear`                                    | 8 zonas (Zona 18, Mixco, Villa Nueva, Petapa, Amatitlán, Chimaltenango, Antigua, Escuintla), 12 routers: 6 FTTH PPPoE con OLT y puertos PON y bloque IPv6 /40 (pools de enlace /64 y delegación /56), 4 inalámbricos (2 PPPoE, 2 DHCP fija) y 1 corporativo de IP estática; red CGNAT /22 o privada por router |
| planes         | `planes.crear`, `planes.editar` (implementar en cada router), `adicionales.crear`                                                                            | 14 planes: fibra 30/60/100/200, inalámbrico 8/15/25, Pyme fibra 100/300, empresa inalámbrico 30, dedicado 50 1:1, combos fibra 60/100 + cable TV (`mixto`) y Cable TV Básico (`cable`, sin implementar en routers); adicionales IPTV y cable                                                                                                                                                                     |
| inventario     | `bodegas.crear`, `productos.crear`, `proveedores.crear`, `compras.registrar`                                                                                 | Bodega central, ONU y antenas con serie, cable drop, conectores y UTP comprados al crédito                                                                                                                                                                                                                     |
| clientes       | `clientes.crear`, `contactos.gestionar`, `servicios.crear`, `importacion.fijar_facturar_desde`, `servicios.agregar_adicional`, `inventario.asignar_comodato` | Clientes con nombres, teléfonos, direcciones por colonia y coordenadas cerca del casco urbano; ~10 % empresas con NIT, el resto CF, DPI o NIT (válidos y en rangos que no pueden ser reales, ver «Datos que no son de nadie»). 1 a 3 servicios por cliente, ~15 % con contacto, IPTV y cable en fibra, equipos en comodato                    |
| historia       | ver abajo                                                                                                                                                    | 6 periodos de facturación con cobros, cortes, promesas, notas de crédito, anulaciones, cajas y depósitos                                                                                                                                                                                                       |
| comprobantes   | `comprobantes.registrar`, `comprobantes.aprobar`, `comprobantes.rechazar` | La cola de caja de hoy: aprobados, pendientes y rechazados (ver «Demo para Iris») |
| sesiones       | `sesiones.iniciar` (accounting `Start`)                                                                                                                      | ~70 % de los PPPoE activos conectados hoy                                                                                                                                                                                                                                                                      |
| notificaciones | `notificaciones.programar` y, salvo `--sin-envios`, `notificaciones.enviar`                                                                                  | Avisos de los últimos ~400 eventos (factura, pago, cambio de estado, promesa); el correo va al SMTP configurado (mailpit en desarrollo)                                                                                                                                                                        |

La **historia** corre día por día con un reloj simulado (`demo/reloj.ts`), del primer día del mes de hace 5 meses hasta hoy. Cada día: facturación del inicio de ciclo, instalaciones nuevas con su primera factura prorrateada, vencimientos y moras, `promesas.incumplir_vencidas`, depósito del efectivo en custodia (`cajas.depositar`), corte del día siguiente a cada vencimiento (ver excepción 3), notas de crédito y anulaciones del mes, cobros (`pagos.registrar` por caja, transferencia, depósito o pasarela con comisión; en efectivo, transferencia y depósito el cajero cobra con su caja y decide la certificación: la pide a quien da NIT o CUI y la deja en «Por certificar» a consumidor final con «No la pidió», `contratos/certificacion-en-caja.md`; la pasarela, sin caja, certifica como siempre), promesas (`promesas.crear`, algunas rechazadas por las reglas de la plantilla), retiros (`servicios.retirar`), planes temporales (`servicios.programar_plan_temporal`) y cierre de cajas con entrega a tesorería (`cajas.abrir`, `cajas.cerrar`, `cajas.recibir_entrega`). El día 1 de cada mes: `activos.depreciar`, `diferidos.amortizar` y `libro.sellar`. Hoy las cajas quedan abiertas (turno en curso).

Cada cliente tiene un perfil de pago (puntual, tardío, abonos, adelantado, crónico, desertor) y un método habitual; el monto de cada pago sale de su deuda real en ese momento, por eso al final quedan clientes al día, con saldo a favor, limitados, suspendidos y con promesa vigente. Al terminar imprime (y con `--resumen` guarda) conteos, estados de los servicios, facturas por mes, el cuadre del libro por empresa, los checks mensuales del cierre (`calcularChecks`), los errores por acción y el tiempo de cada fase.

### Reglas

- **Nunca en producción**: con `NODE_ENV=production` el comando se niega (la imagen del compose corre así: se carga desde el checkout, ver «Operación de demostración» en `infra/README.md`). Excepciones: `--router` con `--permitir-produccion` y `--empresa-demo` con el nombre de la instalación (ver «Empresa demo»).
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

## Demo para Iris (`demo:operacion --demo-iris`)

Pedido del PM vía Iris (23 dic 2026): una demo de Argos + Iris con más de 1 000 clientes y datos de atención, sobre la que Iris hace su primera sincronización. Sobre una base vacía (migrada y con seed):

```sh
pnpm demo:operacion --demo-iris --empresas 2 --resumen demo-iris.json   # 2 500 clientes, semilla 20261203
```

- **`--demo-iris`** = `--conector-iris` + `--sin-envios` + ninguna integración real, ni aceptándola (`--acepto-integraciones-reales` se rechaza). El resumen lleva `demo_iris` (`envios_reales: apagados`, lo revisado y la regla de los datos de contacto) y `conector_iris` (`usuario_id`, `token_id`; nunca el token).
- **`--conector-iris`** (también suelto, p. ej. con `--reanudar` sobre una demo terminada): al final, `iris.generar_token` (`demo/conector_iris.ts`) crea si falta el usuario técnico «Iris» con el rol `integracion_iris` y sus permisos normales (alcance: todas las empresas activas) y emite un `atk_` llamado «Iris · demo», revocando antes (`iris.revocar_token`) los de ese nombre que sigan vivos. El token se imprime **una sola vez en la consola**, después del resumen, con la URL de la API; Argos guarda solo su sha256 y no va al log, la auditoría, el resumen ni un archivo. **No toca `integraciones.iris_conector`**: sin URL de Iris, Argos no le manda nada. Iris se conecta a mano con la URL y el token. Antes de conectarlo conviene dejar que el relay publique el outbox de la demo (si no, Iris recibe como webhooks los 6 meses de eventos).
- **Envíos**: las notificaciones de muestra solo se programan. Aunque después se levanten los workers, notify deja `omitido` el correo a `.invalid` con un SMTP que no es de laboratorio (con Mailpit sí sale) y el WhatsApp de un cliente cuyos teléfonos son todos de ficción (`#notify/destinos_demo`, `motivoDestinoDemo`). FEL siempre con el certificador falso; Nodo, SmartOLT, ACS, Horus, Iris, correo y Telegram reales detienen la demo (tabla de arriba).

### Datos que no son de nadie (`demo/ficticios.ts`, `#notify/destinos_demo`)

| Dato                                        | Regla                                                                                                                                                                                         | Por qué no puede ser real                                                                                                                                                     | Pasa la validación                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Teléfonos de clientes, contactos y empresas | Bloques de ficción de Ofcom: `+44 7700 900xxx` (móviles), `+44 20 7946 0xxx` y otros 12 bloques geográficos; 14 000 números. Clientes desde el 0, contactos desde el 9 000, empresas al final | Ofcom los reserva para TV y cine y nunca los asigna. Guatemala no tiene rango así: la SIT asigna todos los bloques 2–7 de 8 dígitos (los únicos que acepta `#core/telefonos`) | Internacional E.164 de `normalizarTelefono` (`+447700900123`) |
| Correos                                     | `<usuario>.<n>@argos-demo.invalid` (clientes, tesorería, cajeros, empresas)                                                                                                                   | TLD reservado `.invalid` (RFC 2606 / 6761): ningún resolvedor lo resuelve                                                                                                     | email de VineJS                                               |
| NIT                                         | Cuerpo de 11 dígitos que empieza en `99` + verificador módulo 11 (12 caracteres)                                                                                                              | La SAT asigna NIT correlativos que hoy no pasan de 9 caracteres y, a personas, el CUI de 13 dígitos                                                                           | `nitValido`                                                   |
| CUI (DPI)                                   | 8 dígitos + verificador + departamento real + municipio `99`                                                                                                                                  | Ningún departamento llega a 99 municipios                                                                                                                                     | `cuiValido` (departamento 01–22, municipio ≠ 00)              |
| Consumidor final                            | `CF` (la mitad de las personas)                                                                                                                                                               | —                                                                                                                                                                             | —                                                             |

Los nombres se combinan de listas de nombres y apellidos: pueden coincidir con alguien, sin sus datos. Misma semilla y tamaño → mismo mundo (`generarMundo`; `tests/operacion/demo_iris.spec.ts`). Cambiar estas reglas cambió el mundo de cada semilla respecto de las demos anteriores al 23 dic: una base cargada antes no se reanuda con este código (cárguela de nuevo).

### Qué más trae para Iris

- **Estados mezclados**: activos, limitados, suspendidos, con promesa, pendientes de instalación (~3 %) y retirados (~3,5 % de los servicios, por `servicios.retirar` durante la historia, con su motivo).
- **Televisión**: combos `mixto` internet + cable («Combo Fibra 60/100 Mb + Cable TV», línea de cable Q80) y «Cable TV Básico» (`cable`, sin router, IP ni velocidad: ~35 % de los segundos servicios de fibra residencial y ~1,5 % de los primeros); IPTV y cable siguen como adicionales de los planes de internet. Sin planes de IPTV: exigen estar sincronizados con Nodo.
- **Ubicación para la factibilidad**: cada router con coordenadas propias (centro de su localidad con un desfase fijo, para no encimarse) y tres sectores (`antenas.crear`) con coordenadas, azimut y altura en cada router inalámbrico. Las OLT no llevan coordenadas en Argos y las cajas NAP viven en OZmap (contrato Iris, A5): la demo no las inventa.
- **Comprobantes de pago** (`demo/comprobantes.ts`, fase `comprobantes`, hoy a las 17:00): ~3 % de los clientes (al menos 3) con deuda suben su boleta, 70 % por el portal y 30 % cargada por un cajero en el panel (`comprobantes.registrar`, foto PNG mínima). Reparto fijo por orden: 5 de cada 10 aprobados (`comprobantes.aprobar`: crea el pago), 3 pendientes en la cola y 2 rechazados con causa (`no_aparece`, `ilegible`, `monto_distinto`). Idempotente por la referencia `CMP-<fecha>-<cliente>`.
- **Contactos**: ~15 % de los clientes con un contacto (`contactos.gestionar` → `cliente.contactos_cambiados`) con su número de ficción.

## Demo sobre un router ya agregado (`demo:operacion --router`, `argosisp demo`)

Para un servidor de pruebas con un MikroTik de verdad (guía: `docs/runbooks/servidor-de-pruebas.md`), y para medir cuántos clientes aguanta el router subiendo por escalones. Lógica en `demo/router.ts`; en un servidor instalado lo corre `sudo argosisp demo`, que pone `--permitir-produccion`.

```sh
node ace demo:operacion --router <id|nombre>                 # 50 clientes, 3 meses
node ace demo:operacion --router 3 --clientes 500 --meses 2
node ace demo:operacion --router 3 --agregar --clientes 500  # suma a la demo que ya hay
```

- **No crea** empresas, zonas, routers, cajas ni inventario, y no cambia el router (modo, control de velocidad, RADIUS). Usa los planes de internet que el router ya tiene implementados; si no tiene, crea e implementa «Demo 10 Mb» y «Demo 25 Mb» (`planes.crear`, `planes.implementar`). Empresa: la sugerida del router si está activa, si no la primera activa.
- Por cliente: `clientes.crear` (persona CF **sin correo ni teléfono**: notify no escribe a nadie real) y `servicios.crear` con la plantilla por defecto, instalado el día 1 de hace `meses - 1` meses, usuario PPPoE `demo-0001`… (sigue la numeración de las corridas anteriores) y contraseña al azar. Ids externos `demo_router` (`c-<n>`, `s-<n>`): así se reconoce lo de la demo.
- Historia corta con el reloj real: `facturas.generar` del servicio, `pagos.registrar` por pasarela según el número (14 de cada 20 pagan todo, 3 deben el último periodo, 3 los dos últimos), `facturas.vencer` de lo que quedó y `servicios.evaluar_estado` (limitados y suspendidos de verdad en el router).
- **Guardas**: con `NODE_ENV=production` solo con `--permitir-produccion`; se niega si hay clientes o servicios que no son de la demo; si ya hay demo, solo con `--agregar`; se detiene con integraciones reales (abajo; la FEL real en la empresa del router nunca se salta) o si el router no tiene redes IPv4 (ni pool en sus planes). Router: el de `--router` (id o nombre); sin él, el único activo, o error con la lista.
- Imprime clientes, servicios, facturas, pagos, estados, el total de servicios de la demo en el router y la duración; sale con 2 si alguna acción falló, 3 si no hay router elegido, 4 si se detuvo por integraciones reales. Pruebas: `tests/operacion/demo_router.spec.ts`.

## Demo e integraciones reales

Pedido del PM (16 dic 2026): `argosisp demo` se corrió en una instalación con credenciales de INFILE (ambiente de pruebas) y la demo respetó esa configuración: mandó a certificar más de 4 800 facturas inventadas al certificador real. Con credenciales de producción habrían sido facturas ante la SAT. Desde entonces las tres demos (`demo:operacion`, `demo:operacion --router` / `argosisp demo` y `pnpm demo:datos`) revisan, **antes de crear o tocar nada** (solo leen), lo que hace efectos fuera de Argos (`demo/integraciones_reales.ts`). `pnpm demo:datos` (`scripts/demo/datos.mjs`) no ve la base: pide a la API **la misma revisión** (`GET /api/v1/demo/integraciones-reales`, permiso `sistema.ver_salud`, `revisarParaDemoDatos`), que devuelve lo encontrado, si se puede aceptar, si el nombre escrito coincide y el texto para la persona; así las dos demos leen la misma fuente y no se separan (hasta el 24 dic el script tenía su propio espejo y no revisaba Nodo, SmartOLT ni ACS):

| Integración | Decisión | Por qué |
| --- | --- | --- |
| FEL: cualquier certificador que no sea `falso` (INFILE u otro), en pruebas o producción, en cualquier modo y en cualquier empresa | **Bloquea** | Las facturas de la demo se certifican solas (avisos cubiertos, `obligatoria`, `pago.registrado`) en el `fiscal:worker`. Además, **nunca se salta para las facturas de la demo**: `exigirFelDeLaboratorio` revisa las empresas que la demo usa justo antes de configurar o facturar; aceptando, `demo:operacion` crea su propia empresa con el certificador falso, y `--router` se detiene si la empresa del router tiene certificador real (`FelRealEnEmpresaDemo`). Cada DTE guarda su proveedor al crearse, así que lo que la demo deja va al falso |
| Correo (fila global, cada empresa con fila propia o, sin fila global, `SMTP_HOST`) con un servidor que no sea local (`localhost`, `127.x`, `::1`, `mailpit`, `mailhog`) | **Bloquea** | notify avisa de cada factura, corte y pago (y a contabilidad) desde los workers; los correos de los clientes de la demo son `@argos-demo.invalid` y notify no los manda a un servidor real (ver «Demo para Iris») |
| Telegram con token y avisos a clientes o alertas encendidos (salvo `TELEGRAM_API_ROOT` local) | **Bloquea** | El chat del equipo recibiría alertas de cajas con diferencia, cortes y crons de datos inventados |
| Iris (conector activo, no desconectado) | **Bloquea** | Recibe un webhook por evento y manda WhatsApp. Los móviles de la demo son de ficción (+44, Ofcom) y notify no pide avisos para ellos, pero Iris recibiría miles de hechos inventados mezclados con los reales. Lo que crea `--conector-iris` (usuario técnico y token) no enciende el conector: no detiene la demo |
| Horus (conector activo) | **Bloquea** | Mezclaría miles de servicios e IPs inventados con los reales |
| RouterOS y CoA, `demo:operacion` | **Neutralizado**; bloquea si un router que no es de la demo está en `10.255.0.0/16` | La demo inventa sus routers en `10.255.<n>.1` con credenciales y secretos de mentira; los comandos y CoA van ahí. Un router real registrado en esa red los recibiría. Una corrida aislada (`aislar`, pruebas) usa rangos libres y no lo revisa |
| RouterOS y CoA, `--router` | **Inofensivo por diseño** | Es el objetivo: la persona eligió ese router (de laboratorio) para medirlo |
| Nodo (IPTV), por empresa, encendido con URL | **Bloquea** (23 dic) | Recibiría abonados, credenciales de TV y cortes inventados. La demo no crea planes de IPTV (exigen estar en Nodo); el IPTV va como adicional |
| SmartOLT (instancia encendida) y ACS (GenieACS encendido con URL) | **Bloquea** (23 dic) | Hoy solo actúan sobre servicios con ONU o CPE vinculados (la demo no vincula equipos), pero los combos y el cable de la demo piden cortes de CATV: con una OLT real de por medio no se arriesga. Antes «inofensivo». El respaldo del corte de cable (`servicio.corte_manual_solicitado`) va a Iris, que ya bloquea |
| Pasarelas de pago y débito automático | **Inofensivo** | Los pagos «por pasarela» de la demo se registran a mano (`pagos.registrar`); la demo no guarda métodos de pago ni activa débitos, así que nadie cobra una tarjeta |
| Respaldos a almacenamiento externo | **Inofensivo** | El respaldo programado copia la base con los datos inventados; no llega a clientes, a la SAT, a bancos ni a equipos |

Si encuentra algo, la demo **no crea nada** y explica en español qué encontró, qué pasaría y qué hacer (usar una instalación de pruebas o quitar esas conexiones, con la pantalla de cada una); la consola sale con código **4**. La única forma de seguir es a propósito: `--acepto-integraciones-reales`, que vuelve a listar lo real y pide **escribir el nombre de la instalación** (nombre comercial de la primera empresa activa; sin importar mayúsculas ni tildes). Sin terminal (`argosisp demo` corre `docker exec -T`) hay que dar además `--confirmar-instalacion "<nombre>"`; sin ella, o con otro nombre, falla. `argosisp demo --acepto-integraciones-reales` pregunta el nombre en la terminal del servidor. Aceptando, `demo:operacion` no manda las notificaciones de muestra si hay canales reales. `pnpm demo:datos` tiene las mismas opciones, el mismo código 4 y el mismo texto (lo arma la API), y nunca sigue con FEL real (carga en las empresas existentes; el texto no ofrece aceptar); antes de seguir vuelve a pedir la revisión con el nombre escrito, por si algo cambió entretanto. Si la revisión no puede leer algo (permisos), se detiene. Va **antes** de la guarda de «base con datos» a propósito: esa guarda se salta con `--forzar` o `--reanudar`, y la revisión de integraciones no debe depender de ellas; además, el aviso de seguridad es lo primero que hay que ver. Pruebas: `tests/operacion/demo_integraciones_reales.spec.ts`; `demo:datos` de verdad (el script contra la API de las pruebas, código 4 y nada creado) con Nodo, SmartOLT, ACS, FEL real y nombre equivocado en `tests/operacion/demo_datos_integraciones.spec.ts`.

## Empresa demo en una instalación real (`demo:operacion --empresa-demo`)

Decisión del PM vía el líder de Iris (23 dic 2026): la demo de Argos + Iris vive como **1 o 2 empresas de prueba dentro de los servidores reales de producción**, no en una instalación aparte. Lógica en `demo/empresa_demo.ts`; la guarda central en `app/shared/empresa_demo.ts`.

```sh
node ace demo:operacion --empresa-demo --clientes 1200 --empresas 2 --resumen empresa-demo.json
# en producción pide el nombre de la instalación (sin terminal: --confirmar-instalacion "<nombre>")
node ace demo:operacion --empresa-demo --reanudar          # sigue una carga interrumpida (mismo servidor)
```

**Para siempre (léalo antes de correrla en producción).** Todo lo que la demo escribe en `ledger.*` y `audit.*` (asientos, sellos, auditoría, outbox) es **permanente**: las reglas del libro (CLAUDE.md, regla 4) prohíben `UPDATE` y `DELETE` sobre esos schemas, así que no hay forma de quitarlo. La empresa demo se puede **desactivar** (Configuración → Empresas), **nunca borrar**. Sus asientos quedan en su propia empresa (`empresa_id` de la demo) y no se mezclan con los de las empresas reales (regla 13), pero los reportes consolidados con alcance global los incluyen mientras la empresa esté activa.

### Qué hace

- **Marca `core.empresas.es_demo`** (migración `1798069376365_alter_empresas_demos_table`): se fija solo al crear la empresa por esta opción (`empresas.crear` por consola; desde el panel o la API, 403) y **nunca cambia**: un disparador rechaza cualquier `UPDATE` que la toque. La API de empresas la expone de solo lectura (`es_demo`, `demo_cargada_en` en `EmpresaCompleta`).
- **Empresas nuevas sin tocar las existentes**: corrida aislada con la etiqueta fija `demo` (nombres «Conecta Altiplano · Demo», «Señal Verapaz · Demo»; NIT de ficción derivado de la etiqueta; ids externos `demo_demo`; redes IPv4 y bloques IPv6 en rangos libres de la base). No usa routers, planes ni zonas de nadie y no cambia ningún catálogo existente:
    - routers propios con la empresa demo como sugerida (`empresa_sugerida_id`) y secretos de API y RADIUS al azar;
    - planes propios **sin `global`**, implementados solo en los routers de la demo (no aparecen al elegir plan para un router real; no cambian el precio de nadie);
    - cajas, cuentas bancarias, adicionales, bodegas, productos, proveedores y OLT con `empresa_id` de la demo;
    - usuarios (tesorería, cajeros) acotados a la empresa demo (`core.usuarios_empresas`), con contraseña al azar que no se imprime (para entrar como uno, se restablece desde Usuarios);
    - **no crea** el rol global `cajero_elige_factura`: las cajas de la demo quedan `automatica`.
    - Lo que el modelo de datos no tiene por empresa (zonas, plantillas de facturación, planes, routers, clientes) se crea **nuevo**, con el sufijo «· Demo», y se ve en las listas globales; ninguna fila existente cambia (`tests/operacion/empresa_demo.spec.ts` compara la huella de cada fila).
- **Crons acotados** a las empresas demo (como `--forzar`): facturación, vencimientos, corte, depreciación y sellado no tocan servicios ni facturas de otras empresas.
- **Revisión de integraciones**: en este modo **no se detiene por Iris, Horus, correo ni Telegram** (en producción están encendidos a propósito; las guardas impiden que algo de la demo salga por ellos). Se detiene (código 4, sin aceptación posible) solo si las empresas demo tienen **FEL con un certificador real, Nodo, ACS o SmartOLT propios** configurados; como son nuevas, solo pasa si alguien los configuró después.
- **Iris sin conector nuevo** (punto 4, **automático**, sin opción): no se usa `--conector-iris` (se rechaza). Al terminar, la empresa demo entra al alcance del usuario técnico de Iris que ya existe por la acción de siempre, `usuarios.asignar_empresas` (auditada). Si el conector tiene alcance global ya la ve (`global`); si no hay usuario técnico, `sin_conector`. Elegido automático porque una empresa demo que Iris no ve no sirve para la demo de Iris, y la acción solo suma la empresa a la lista (no quita nada).
- **Fin de la carga** (`empresas.marcar_carga_demo`, `actions/marcar_carga_demo.ts`, solo consola, auditada): `demo_cargada_en` = hora de la base al terminar. El despachador de webhooks a Iris y Horus (`#integraciones/webhooks_salientes`, `insertarEnvio`) registra como `descartado` (motivo `empresa_demo: evento de la carga…`) cada evento de la empresa anterior a esa marca, o todos mientras la carga sigue (marca en null); **lo que pasa después sí sale**. Los consumidores internos (caché de `aaa`, notify, proyecciones) procesan la historia igual.
- **Ids al final**: la consola imprime el id de cada empresa demo; van también en el resumen JSON (`empresa_demo.empresas[].id`, con `alcance_iris`, `ya_cargada` y `demo_cargada_en`).
- **Repetible sin duplicar**: con la misma semilla y la empresa ya cargada (`demo_cargada_en` puesto), no crea nada, no mueve la marca y devuelve los mismos ids (`ya_cargada: true`). A medias, solo sigue con `--reanudar` y el archivo de avance del mismo servidor (`EmpresaDemoInterrumpida`): repetir la historia desde cero duplicaría cobros.
- **Producción**: corre con `NODE_ENV=production` solo con el nombre de la instalación escrito (pregunta en la terminal o `--confirmar-instalacion`), como `--router` con `argosisp demo`. Las demás demos siguen negándose en producción.

### Nada sale a personas ni a equipos reales (`#shared/empresa_demo`)

`esEmpresaDemo`, `servicioEsDemo`, `routerEsDemo` (router demo = su empresa sugerida es demo) y `esHistoriaDemo`. Cada omisión queda visible, sin fallar:

| Salida | Qué pasa con una empresa demo | Dónde se ve |
| --- | --- | --- |
| notify (correo, Telegram, WhatsApp por Iris, alertas al equipo) | `omitido`, motivo `empresa_demo: …` | `notify.envios.motivo` |
| Mensaje directo | `omitido` (como un canal apagado) | `notify.envios` |
| Envío de factura por correo, reportes programados | canal `no_disponible` / destinatario `omitido` (`empresa_demo`) | respuesta y corrida del reporte |
| FEL | siempre el certificador falso, aunque el DTE diga otro; `fel.configurar` rechaza otro proveedor (422 `empresa_demo`); probar credenciales reales no llama | `fiscal.dte_intentos` (`validar`, `empresa_demo`) |
| Nodo (IPTV) | la cola queda `descartado`; las lecturas no salen | `integraciones.nodo_envios.ultimo_error` |
| SmartOLT y GenieACS (con servicio) | error `empresa_demo` que no se reintenta, sin llamar | `audit.red` (`resultado: omitido`) |
| CATV (cortes de cable) | la orden se cancela, sin `catv.fallido` ni respaldo | `integraciones.catv_ordenes.error` |
| RouterOS: aplicar servicio | router o servicio demo: no se contacta | resultado `omitido: empresa_demo`, auditado |
| RouterOS: reconciliar, sondeo de contacto, sondeo PPP, desconexión local | no se contacta (el router sale además sin credenciales de `routerDispatcher`) | `motivo_omitido`, `omitidos_empresa_demo` |
| `coa` (CoA y Disconnect) | no se envía; fila final `omitido`, sin `coa.fallido` | `audit.red` |
| RADIUS `/aaa/authorize` | Access-Reject: el registro del servicio sale como `retirado` (lápida en Redis) | `aaa` responde inexistente/retirado |
| Pasarelas de pago y débito | siempre la pasarela de laboratorio (`falsa`); probar una cuenta real no llama | cobro con `proveedor = falsa` |
| Webhooks a Iris y Horus | la historia de la carga, `descartado` con constancia; lo de después sale | `integraciones.iris_envios` / `horus_envios` |

Pruebas: `tests/operacion/empresa_demo.spec.ts` (instalación real idéntica, alcance de Iris, marca, repetición, producción) y `tests/operacion/empresa_demo_guardas.spec.ts` (cada salida con un transporte falso que cuenta llamadas); `coa` en `services/coa/test/dispatcher.test.ts`.

## Base limpiada (`operacion:base-limpiada`, `argosisp limpiar`)

`sudo argosisp limpiar` (servidor de pruebas) rehace la base con solo la configuración: `infra/backups/limpiar.sh` arma una base nueva aparte con las tablas que `infra/backups/limpiar-tablas.txt` manda conservar, la pone en lugar de la actual y la de antes queda solo en el respaldo previo. Así nunca se editan ni borran filas de `ledger.*` ni `audit.*` (regla 4). En la base nueva, `node ace operacion:base-limpiada --resumen=-` (lo llama `argosisp limpiar` con el resumen de `limpiar.sh`) deja la fila `sistema.base_limpiada` (acción `actions/registrar_base_limpiada.ts`, solo consola, sin permiso de panel ni eventos): respaldo previo, tablas conservadas, cuántas se vaciaron y las filas descartadas. `tests/operacion/limpiar_tablas.spec.ts` falla si una tabla nueva no está clasificada en `limpiar-tablas.txt`; `infra/ci/probar-limpiar.sh` prueba `limpiar.sh` sobre la base de la suite.

## Respaldos desde el panel (fase E, `/respaldos`)

E1–E4 de `.claude/integration/contratos/respaldos-y-migracion.md`. Runbook del operador: `docs/runbooks/respaldos.md`.

**Diseño API ↔ servicio `backup`.** La API no tiene `pg_dump` ni ve la carpeta de respaldos (puede estar en otra máquina y correr en varias copias, regla 14). El servicio `backup` corre un **agente HTTP** (`infra/backups/agente.mjs`, con `BACKUP_AGENTE_TOKEN`), el único que toca los archivos; la API lo alcanza por `BACKUP_AGENTE_URL` (`respaldos/agente.ts`). La cola y el estado viven en Postgres (`core.respaldos`), no en memoria:

1. `POST /respaldos` → `respaldos.crear` (`actions/solicitar_respaldo.ts`): comprueba que el agente responde (si no, 503 y nada pedido) e inserta `solicitado`. Un índice único parcial deja **un solo manual activo** en toda la instalación (409 `respaldo_en_curso` desde cualquier instancia). La ruta llama enseguida a `respaldos.sincronizar`, que lo despacha (`POST /trabajos m-<id>`, idempotente por id) → `en_curso`.
2. El agente corre `respaldar.sh` con `BACKUP_ORIGEN=manual`, `BACKUP_BLOQUEO=no_esperar`: un `flock` sobre la carpeta hace que manual y diario nunca corran a la vez (el diario espera; el manual, si pierde la carrera, falla con «ya hay uno en curso»). El estado queda en `BACKUP_DIR/.trabajos/<id>.json`.
3. `respaldos.sincronizar` (`actions/sincronizar_respaldos.ts`; cron `sistema.sincronizar_respaldos` cada minuto en `notify:worker`, y en cada `GET /respaldos`) lee `/respaldos` y `/trabajos` del agente y pone la tabla al día: `listo` + `respaldo.creado`, `fallido` + `respaldo.fallido` (también los diarios `p-*`), registra sin evento los archivos que ya estaban, pasa a `expirado` lo que borró la retención, actualiza la ubicación cuando la copia remota se reintentó, y vence pedidos que el agente no aceptó en 10 min (no responde) o 6 h (siempre ocupado). Advisory lock de transacción: varias instancias no se pisan. Solo audita si cambió algo.
4. `GET /respaldos/:id/descarga` → `respaldos.descargar`: solo `listo` + cifrado con age + destinatarios configurados en el servicio; la API abre el archivo en el agente (con `Range`) y copia el flujo a la respuesta (`Readable.fromWeb`, sin buffer). Cada petición queda en `audit.acciones` con IP (`ipDelCliente`), navegador y rango; `respaldo.descargado` al empezar en el byte 0. `GET /respaldos/:id/sha256` da la línea de `sha256sum`.
5. `POST /respaldos/:id/borrar` → `respaldos.borrar`: solo manuales `listo`, con `confirmacion` = la clave y `motivo` obligatorio (5 a 500 caracteres, queda en `audit.acciones` y en el evento); borra local y remoto en el agente, fila `borrado` con `audit.cambios` y `respaldo.borrado` (con `motivo`).

**Al remoto solo sale lo cifrado** (INF-7, auditoría de seguridad 2026-12): un respaldo con `ubicacion: solo_local` trae `ubicacion_motivo`: `sin_cifrar` (falta la clave age; nunca se sube) o `copia_pendiente` (la copia falló y se reintenta). `servicio.remoto_sin_cifrar` es true si hay destino remoto y no hay clave, y el componente `respaldos` de `GET /sistema/salud` queda `degradado` con el aviso y `metricas.remoto: sin_cifrar`.

**Estado del servicio** (`servicio` en `GET /respaldos`): `configurado`, `disponible`, `error`, `cifrado`, `remoto`, `remoto_sin_cifrar`, `retencion_dias`, `en_curso` y `hora_diaria`: la hora del respaldo diario en `HH:MM` (24 h) **en hora de Guatemala**, convertida de `BACKUP_HORA` (UTC, la que usa `programar.sh`) que el agente informa en `/salud` como `hora_diaria_utc`. null si el agente no respondió, es anterior a este campo o la hora no es válida (sin diario).

**Limitación.** El agente es uno por carpeta de respaldos (el disco donde están los archivos): no escala horizontalmente porque los archivos no son compartidos, y no hace falta (solo él escribe ahí). Si la API está en otro servidor, `BACKUP_AGENTE_URL` apunta al agente por red privada o VPN. Los respaldos de `actualizaciones/` y `previos/` (de `argosisp actualizar` y R5) no salen en la lista.

**Permisos** (solo `admin`; `respaldos.ver` excluido de `lectura`): `respaldos.ver`, `respaldos.crear`, `respaldos.descargar`, `respaldos.borrar`. **Alcance:** un respaldo es la base de todas las empresas, así que pedir, descargar o borrar exige alcance global o acceso a todas las empresas activas (403 `empresa_no_permitida`, `respaldos/alcance.ts`; auditoría de seguridad 2026-12, INF-1). Con una sola empresa nada cambia. **Emite:** `respaldo.creado`, `respaldo.fallido` (notify lo avisa al chat del equipo, `alerta.respaldo.fallido`), `respaldo.descargado`, `respaldo.borrado`. **No consume** eventos. Salud: sin `BACKUP_DIR` en la API, el componente `respaldos` usa el último `listo` de `core.respaldos`.

Pruebas: `tests/operacion/respaldos.spec.ts` (agente simulado en el proceso) y `node --test infra/backups/agente.test.mjs` (agente y `respaldar.sh` reales con sustitutos de `pg_dump`, `age` y `rclone`).

## Eventos

`emergencia:secrets-ppp` y `operacion:base-limpiada` no emiten ni consumen. `empresas.marcar_carga_demo` no emite (es la frontera de los webhooks, no un hecho de negocio). Respaldos: ver arriba. `demo:operacion` (también con `--router`) no emite eventos propios: los emiten las acciones que llama.

## Archivos

| Archivo                                                                     | Qué es                                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `secrets_emergencia.ts`                                                     | Arma el `.rsc` y el resumen (sin contraseñas)                                    |
| `actions/exportar_secrets_emergencia.ts`                                    | Acción auditada: lee los registros de `aaa` y descifra                           |
| `commands/emergencia_secrets_ppp.ts`                                        | `node ace emergencia:secrets-ppp` (archivo 0600)                                 |
| `tests/operacion/secrets_emergencia.spec.ts`                                | Contenido del `.rsc`, auditoría y comando sin fugas                              |
| `demo/plan.ts`, `demo/datos_gt.ts`, `demo/azar.ts`                          | El mundo de la demo (determinista por semilla): red, planes, clientes y perfiles |
| `demo/preparacion.ts`, `demo/altas.ts`                                      | Fases de catálogo y altas de clientes y servicios                                |
| `demo/historia.ts`, `demo/reloj.ts`                                         | La historia día por día con el reloj simulado                                    |
| `demo/operacion.ts`, `commands/demo_operacion.ts`                           | Orquestación, guardas, avance, resumen y `node ace demo:operacion`               |
| `tests/operacion/demo_operacion.spec.ts`                                    | 30 clientes: libro cuadrado, estados, 6 periodos, auditoría, guardas             |
| `demo/router.ts`, `tests/operacion/demo_router.spec.ts`                     | Demo sobre un router ya agregado (`argosisp demo`) y sus pruebas                 |
| `actions/registrar_base_limpiada.ts`, `commands/operacion_base_limpiada.ts` | Fila `sistema.base_limpiada` de `argosisp limpiar`                               |
| `demo/empresa_demo.ts`, `actions/marcar_carga_demo.ts`                      | Empresa demo en una instalación real: revisión, alcance de Iris y fin de la carga |
| `app/shared/empresa_demo.ts`                                                | Guarda central (`esEmpresaDemo`, `esHistoriaDemo`…) que usan todas las salidas   |
| `tests/operacion/empresa_demo.spec.ts`, `tests/operacion/empresa_demo_guardas.spec.ts` | Instalación real idéntica y cada guarda                                |
| `respaldos/` (`agente.ts`, `registro.ts`, `esquemas.ts`, `validators.ts`, `cron.ts`) | Respaldos desde el panel: cliente del agente, lectura, OpenAPI y cron |
| `actions/{solicitar,sincronizar,descargar,borrar}_respaldo(s).ts`           | Acciones `respaldos.crear`, `.sincronizar`, `.descargar`, `.borrar`              |
