# Changelog

## [1.51.0](https://github.com/HCDestroyer/argos-isp/compare/v1.50.0...v1.51.0) (2026-12-27)


### Funcionalidades

* **core:** último estado conocido de cada conexión del directorio ([#540](https://github.com/HCDestroyer/argos-isp/issues/540)) ([2a4875e](https://github.com/HCDestroyer/argos-isp/commit/2a4875edc0e1b525c0bc527070dab87b5ccbbba9))
* **web:** estado de cada servidor del directorio en Servidores ([#541](https://github.com/HCDestroyer/argos-isp/issues/541)) ([84173fd](https://github.com/HCDestroyer/argos-isp/commit/84173fdc5019a48c837eb85949e9890cf2a2f2ed))

## [1.50.0](https://github.com/HCDestroyer/argos-isp/compare/v1.49.1...v1.50.0) (2026-12-27)


### Funcionalidades

* **core:** aviso en la campana del directorio, empresas con nombre e índices de búsqueda ([#534](https://github.com/HCDestroyer/argos-isp/issues/534)) ([719351b](https://github.com/HCDestroyer/argos-isp/commit/719351b139916c325ab82f692692dfbc0be554d3))
* **infra:** marca por máquina del directorio de clientes (Q10) ([#532](https://github.com/HCDestroyer/argos-isp/issues/532)) ([5540711](https://github.com/HCDestroyer/argos-isp/commit/55407116b69b84180feefbd0d9e2800890c08eb6))
* **web:** pantallas del directorio de clientes (diseño aprobado 26 dic) ([#537](https://github.com/HCDestroyer/argos-isp/issues/537)) ([c3be7b7](https://github.com/HCDestroyer/argos-isp/commit/c3be7b79b94336b0fea82332e478bbd8b29e6471))


### Rendimiento

* **billing:** dashboard, refrescos, FEL en paralelo, conteos de facturas y crons ([#538](https://github.com/HCDestroyer/argos-isp/issues/538)) ([e972b47](https://github.com/HCDestroyer/argos-isp/commit/e972b471efe918eb93bdb1b001a2b1a1ab5b0947))
* **core:** filtros de cuenta de clientes en bloque en contar y exportar ([#535](https://github.com/HCDestroyer/argos-isp/issues/535)) ([3bc9a6c](https://github.com/HCDestroyer/argos-isp/commit/3bc9a6c18041d87f281b03a1e8017cd1f269d523))
* **network:** sesiones por router con índice, estado de red en una llamada y baja directa en aaa ([#536](https://github.com/HCDestroyer/argos-isp/issues/536)) ([44caf53](https://github.com/HCDestroyer/argos-isp/commit/44caf53bb37162c9cf50d8899fb20cd1be2638d6))
* **web:** routers con estado-red y Conectados sin un GET por fila ([#539](https://github.com/HCDestroyer/argos-isp/issues/539)) ([798bec6](https://github.com/HCDestroyer/argos-isp/commit/798bec668ec62d12cf6670fb6e5718497433642b))

## [1.49.1](https://github.com/HCDestroyer/argos-isp/compare/v1.49.0...v1.49.1) (2026-12-26)


### Correcciones

* **core:** directorio tras la prueba de Iris, contrato 0.20.1 ([#530](https://github.com/HCDestroyer/argos-isp/issues/530)) ([ba4638d](https://github.com/HCDestroyer/argos-isp/commit/ba4638d048f4a4d96edd3b865305ef8b1ebd4904))

## [1.49.0](https://github.com/HCDestroyer/argos-isp/compare/v1.48.0...v1.49.0) (2026-12-26)


### Funcionalidades

* **core:** F1 directorio de clientes entre varios Argos (contrato Iris 0.20.0) ([#529](https://github.com/HCDestroyer/argos-isp/issues/529)) ([e14c2e4](https://github.com/HCDestroyer/argos-isp/commit/e14c2e4ee2776b47e8df683d3a430e7cfa01ca3e))
* **integraciones:** firma v2 de webhooks, contrato Iris 0.19.0 ([#525](https://github.com/HCDestroyer/argos-isp/issues/525)) ([c13a6f7](https://github.com/HCDestroyer/argos-isp/commit/c13a6f75f1615bb7b568447aa9885df0f0df5dc1))


### Correcciones

* **infra:** seguridad 3.ª ronda — INF-5, INF-6, INF-10 e INF-15 ([#523](https://github.com/HCDestroyer/argos-isp/issues/523)) ([ec31c0e](https://github.com/HCDestroyer/argos-isp/commit/ec31c0e774354004cc794137e073ee9a72ba50f9))
* **integraciones:** resolver DNS al conectar en destino_seguro (INF-17) ([#527](https://github.com/HCDestroyer/argos-isp/issues/527)) ([736a8bd](https://github.com/HCDestroyer/argos-isp/commit/736a8bd993da3df9a1245e74d3ee1759a6daeb6d))
* **portal:** seguridad 3.ª ronda — PORTAL-5, PORTAL-6 y cabeceras de la API ([#522](https://github.com/HCDestroyer/argos-isp/issues/522)) ([bf8a45b](https://github.com/HCDestroyer/argos-isp/commit/bf8a45b3c939e9f3f6e596a61ee46711eaeef791))

## [1.48.0](https://github.com/HCDestroyer/argos-isp/compare/v1.47.1...v1.48.0) (2026-12-25)


### Funcionalidades

* **web:** pantallas de la segunda ronda de seguridad e integración de [#517](https://github.com/HCDestroyer/argos-isp/issues/517), [#518](https://github.com/HCDestroyer/argos-isp/issues/518) y [#520](https://github.com/HCDestroyer/argos-isp/issues/520) ([#521](https://github.com/HCDestroyer/argos-isp/issues/521)) ([2d73829](https://github.com/HCDestroyer/argos-isp/commit/2d738294a6ad780cc2d93d527b4eee37fc12f67e))


### Correcciones

* **billing:** auditoría de seguridad 2026-12, área dinero ([#510](https://github.com/HCDestroyer/argos-isp/issues/510)) ([6b0f406](https://github.com/HCDestroyer/argos-isp/commit/6b0f4063418f0a6d4c6f4ca83449c26cd17d0126))
* **portal:** auditoría de seguridad dic. 2026 (PORTAL-1 a PORTAL-9) ([#509](https://github.com/HCDestroyer/argos-isp/issues/509)) ([5abd1c6](https://github.com/HCDestroyer/argos-isp/commit/5abd1c6362a64d1c05aa192f284e51f593191f0e))
* **portal:** código en la primera entrada con la contraseña de la empresa; corte por IP fija (PORTAL-4, PORTAL-2) ([#519](https://github.com/HCDestroyer/argos-isp/issues/519)) ([2014231](https://github.com/HCDestroyer/argos-isp/commit/2014231095cc339565826f5cb27ba9d2a3993aab))
* **radius:** credencial de FreeRADIUS en aaa, multiempresa en sesiones y endurecimiento ([#508](https://github.com/HCDestroyer/argos-isp/issues/508)) ([103be41](https://github.com/HCDestroyer/argos-isp/commit/103be41405cfe8f0c758ed9a73a182578f497284))
* **web:** auditoría de seguridad del panel (cabeceras y CSP, CSV sin fórmulas, redirecciones) ([#512](https://github.com/HCDestroyer/argos-isp/issues/512)) ([18183d9](https://github.com/HCDestroyer/argos-isp/commit/18183d9e4373179f3874bc90238c1f94323e6715))

## [1.47.1](https://github.com/HCDestroyer/argos-isp/compare/v1.47.0...v1.47.1) (2026-12-25)


### Correcciones

* **network:** colas sueltas y padre heredado según lo medido en un CHR 7.24.5 ([#506](https://github.com/HCDestroyer/argos-isp/issues/506)) ([b8deb48](https://github.com/HCDestroyer/argos-isp/commit/b8deb481d18f265b95acd0404c82086da74c689b))

## [1.47.0](https://github.com/HCDestroyer/argos-isp/compare/v1.46.0...v1.47.0) (2026-12-24)


### Funcionalidades

* **network:** el padre de un plan que pasa de 128 elementos se parte en grupos, sin desconectar ([#503](https://github.com/HCDestroyer/argos-isp/issues/503)) ([6ceed5d](https://github.com/HCDestroyer/argos-isp/commit/6ceed5d9b259a28ffe8322347e3e2592f8a20e64))


### Correcciones

* **web:** elegir una IP del mapa ya no desborda «Red e IPs» ([#502](https://github.com/HCDestroyer/argos-isp/issues/502)) ([af77b2d](https://github.com/HCDestroyer/argos-isp/commit/af77b2dbeeb28b0126c75cc0dea94fe68b929ba9))

## [1.46.0](https://github.com/HCDestroyer/argos-isp/compare/v1.45.1...v1.46.0) (2026-12-24)


### Funcionalidades

* **integraciones:** contrato Iris 0.15.1 parcial: aviso.bloqueado, contactos_registrados y cambiar-tipo (CONTRATO_IRIS sigue en 0.15.0) ([#500](https://github.com/HCDestroyer/argos-isp/issues/500)) ([6f58bd5](https://github.com/HCDestroyer/argos-isp/commit/6f58bd5a4b3521348c206d9028b57b87e6f0aace))


### Correcciones

* **operacion:** demo:datos revisa las mismas integraciones reales que demo:operacion ([#499](https://github.com/HCDestroyer/argos-isp/issues/499)) ([633dee8](https://github.com/HCDestroyer/argos-isp/commit/633dee8b694764740226894068fd146c9aa12a2a))

## [1.45.1](https://github.com/HCDestroyer/argos-isp/compare/v1.45.0...v1.45.1) (2026-12-24)


### Correcciones

* **integraciones:** es_demo en empresas[] del canje de Iris y guarda demo en las llamadas a Horus ([#498](https://github.com/HCDestroyer/argos-isp/issues/498)) ([790ce8e](https://github.com/HCDestroyer/argos-isp/commit/790ce8eb7e6c4aff09ed396e43601417c81e9ed9))
* **ledger:** anular depósito revierte su asiento de salida, no una llegada ([#496](https://github.com/HCDestroyer/argos-isp/issues/496)) ([30ef0b4](https://github.com/HCDestroyer/argos-isp/commit/30ef0b48dc5436bc4f86d13e572090b435f37a33))

## [1.45.0](https://github.com/HCDestroyer/argos-isp/compare/v1.44.0...v1.45.0) (2026-12-24)


### Funcionalidades

* **integraciones:** GET /integraciones/iris/empresas y contrato Iris 0.18.0 (empresa demo) ([#495](https://github.com/HCDestroyer/argos-isp/issues/495)) ([858be37](https://github.com/HCDestroyer/argos-isp/commit/858be37e037556a3ac7bb47f60b88f61c394fc7a))
* **operacion:** demo de Argos para la primera sincronización de Iris ([#491](https://github.com/HCDestroyer/argos-isp/issues/491)) ([10de4bb](https://github.com/HCDestroyer/argos-isp/commit/10de4bbcaeda570a4df4bfd10bf052f91e2a78fa))
* **operacion:** empresa demo dentro de producción sin salidas reales ([#493](https://github.com/HCDestroyer/argos-isp/issues/493)) ([f1ceb8f](https://github.com/HCDestroyer/argos-isp/commit/f1ceb8f2697ff21da082d570cbd33dae0efab8ca))
* **panel:** etiqueta «Demo» de la empresa de prueba y es_demo en /me ([#494](https://github.com/HCDestroyer/argos-isp/issues/494)) ([1a39125](https://github.com/HCDestroyer/argos-isp/commit/1a39125179a363ca77acf610e4191a05a0c57f8c))


### Correcciones

* **network:** planes con más de 128 sesiones PPPoE: el padre las cubre por sus direcciones ([#490](https://github.com/HCDestroyer/argos-isp/issues/490)) ([f3e53c5](https://github.com/HCDestroyer/argos-isp/commit/f3e53c5f1984ea432d34fa5d4c7b11066fb74d46))
* **network:** target de colas simples agregado y con tope de 128 elementos ([#488](https://github.com/HCDestroyer/argos-isp/issues/488)) ([51d01eb](https://github.com/HCDestroyer/argos-isp/commit/51d01eba05dc304307cdc438fa959662fcdf99aa))

## [1.44.0](https://github.com/HCDestroyer/argos-isp/compare/v1.43.1...v1.44.0) (2026-12-19)


### Funcionalidades

* **integraciones:** filtro q en envíos a Nodo y prueba de Datos de tu TV sin quitar restricciones ([#486](https://github.com/HCDestroyer/argos-isp/issues/486)) ([cbe823a](https://github.com/HCDestroyer/argos-isp/commit/cbe823ab95b6a5e2fe961ee413918f2d5bcc9e7f))

## [1.43.1](https://github.com/HCDestroyer/argos-isp/compare/v1.43.0...v1.43.1) (2026-12-19)


### Correcciones

* **billing:** POST /pagos/adjuntos acepta adjuntar o reemplazar comprobante como permisos alternos ([#482](https://github.com/HCDestroyer/argos-isp/issues/482)) ([4e4c958](https://github.com/HCDestroyer/argos-isp/commit/4e4c9581a928ff98bd4287956efecf19026c4874))
* **web:** el campo de comprobante pide el permiso de su uso ([#484](https://github.com/HCDestroyer/argos-isp/issues/484)) ([127103d](https://github.com/HCDestroyer/argos-isp/commit/127103dd5e1858c2c38c8d6179e10af729ae12a2))

## [1.43.0](https://github.com/HCDestroyer/argos-isp/compare/v1.42.0...v1.43.0) (2026-12-19)


### Funcionalidades

* **billing:** estado de cuenta para la TV de Nodo (N-A4) ([#473](https://github.com/HCDestroyer/argos-isp/issues/473)) ([7df57f4](https://github.com/HCDestroyer/argos-isp/commit/7df57f425345e919d8a0e9c59da2c1580f40eaee))
* configuración de TV (Nodo y cable por modelo), API y pantallas ([#479](https://github.com/HCDestroyer/argos-isp/issues/479)) ([1f72890](https://github.com/HCDestroyer/argos-isp/commit/1f728903c3e0952d617319c2f644de340d797db7))
* **core:** alta de TV en Nodo desde la activación de Iris (N-A6, Iris 0.17.0) ([#480](https://github.com/HCDestroyer/argos-isp/issues/480)) ([e461574](https://github.com/HCDestroyer/argos-isp/commit/e461574d9f90e17ad615c18dd975564a5935665d))
* **core:** API del rediseño de Redes (◆1, ◆3–◆6) ([#464](https://github.com/HCDestroyer/argos-isp/issues/464)) ([9934487](https://github.com/HCDestroyer/argos-isp/commit/99344876e08fb354b4304e3fe72a84518672b778))
* **core:** Nodo IPTV N-A2 a N-A5, cable sin router y datos de la pestaña Servicios ([#470](https://github.com/HCDestroyer/argos-isp/issues/470)) ([2f53d97](https://github.com/HCDestroyer/argos-isp/commit/2f53d97d04db8bbc33365ee1090d4c10ce0ddd08))
* **core:** pendientes del 18 dic (eliminar red, T2 cable, entrega de clave TV y otros) ([#478](https://github.com/HCDestroyer/argos-isp/issues/478)) ([068dd79](https://github.com/HCDestroyer/argos-isp/commit/068dd79241810c25242b4f1a9995c68fe721f5a5))
* **integraciones:** conciliación de Argos hacia Nodo ([#476](https://github.com/HCDestroyer/argos-isp/issues/476)) ([9455ab3](https://github.com/HCDestroyer/argos-isp/commit/9455ab3004bee0752260f76e0f4d3a9c2473c048))
* **integraciones:** corte de CATV por SmartOLT y GenieACS (T3b, T3c) ([#468](https://github.com/HCDestroyer/argos-isp/issues/468)) ([1d0e368](https://github.com/HCDestroyer/argos-isp/commit/1d0e368a9b96ec00bbeacf722bf06f03cb4de5a6))
* **integraciones:** N-A1 conector Nodo IPTV y cola saliente ([#463](https://github.com/HCDestroyer/argos-isp/issues/463)) ([5b3b273](https://github.com/HCDestroyer/argos-isp/commit/5b3b273d34a91d64e22da4f4562d10fb4a07e2a7))
* **ledger:** datos para las pantallas de caja, cuentas de ingreso y pagos ([#469](https://github.com/HCDestroyer/argos-isp/issues/469)) ([6f0a8c0](https://github.com/HCDestroyer/argos-isp/commit/6f0a8c095a2639a610107a27f8691a80c2d00fb7))
* **notify:** aviso de caja abierta con diferencia y demo con certificación en caja ([#462](https://github.com/HCDestroyer/argos-isp/issues/462)) ([8cb09f8](https://github.com/HCDestroyer/argos-isp/commit/8cb09f82f27556c8030d3da154f915357804ef09))
* **web:** abrir y cerrar caja coherentes (diseño del 16 dic) ([#466](https://github.com/HCDestroyer/argos-isp/issues/466)) ([cb3e0bb](https://github.com/HCDestroyer/argos-isp/commit/cb3e0bbf1e19ef4b5ef3bd7683db35c4887139f7))
* **web:** búsqueda avanzada de clientes ([#474](https://github.com/HCDestroyer/argos-isp/issues/474)) ([3d8f1ac](https://github.com/HCDestroyer/argos-isp/commit/3d8f1ac474e5a8f2967882164951a2917d1ffde9))
* **web:** Cobrar combinado (adjunto y certificación) y Pagos ([#471](https://github.com/HCDestroyer/argos-isp/issues/471)) ([787b519](https://github.com/HCDestroyer/argos-isp/commit/787b519a7b8e1ea850173865b2cf611cabb6c49b))
* **web:** pantalla de cuentas de ingreso ([#465](https://github.com/HCDestroyer/argos-isp/issues/465)) ([4934de8](https://github.com/HCDestroyer/argos-isp/commit/4934de89b9cb37b277a020265fed91e1e0db7d83))
* **web:** pestaña Servicios del cliente y alta por tipo (cable, IPTV, mixto) ([#477](https://github.com/HCDestroyer/argos-isp/issues/477)) ([4f5390b](https://github.com/HCDestroyer/argos-isp/commit/4f5390b454dbbbb8afff2c2b39a045f17d7659a4))
* **web:** rediseño de Redes (aprobado 17 dic) ([#467](https://github.com/HCDestroyer/argos-isp/issues/467)) ([6c2035f](https://github.com/HCDestroyer/argos-isp/commit/6c2035ff4e0e27bdb11740ed34eeafdaa15d2d28))


### Correcciones

* **web:** la isla de un panel lateral vuelve a flotar abajo al desplazarse ([#472](https://github.com/HCDestroyer/argos-isp/issues/472)) ([b043bf6](https://github.com/HCDestroyer/argos-isp/commit/b043bf6a2c531093c94270bb67bd5a4031bafa11))

## [1.42.0](https://github.com/HCDestroyer/argos-isp/compare/v1.41.0...v1.42.0) (2026-12-17)


### Funcionalidades

* **almacenamiento:** archivos en almacenamiento compartido (local o S3) ([#445](https://github.com/HCDestroyer/argos-isp/issues/445)) ([bec5023](https://github.com/HCDestroyer/argos-isp/commit/bec50232b14734cd45555444f86ac4d5646d5f03))
* **billing:** API de la vista de Pagos (lista, acciones, historial y reimpresión) ([#449](https://github.com/HCDestroyer/argos-isp/issues/449)) ([522e2c1](https://github.com/HCDestroyer/argos-isp/commit/522e2c129c4131e15b6afb179d5a352e28d4b216))
* **billing:** certificación opcional al cobrar (C1 y C3) ([#446](https://github.com/HCDestroyer/argos-isp/issues/446)) ([e46dd3f](https://github.com/HCDestroyer/argos-isp/commit/e46dd3f66f7ce91d7ebe2dfb06aeceea1631e8da))
* **billing:** comprobante adjunto al pago (diseño del 16 dic) ([#460](https://github.com/HCDestroyer/argos-isp/issues/460)) ([c0254f7](https://github.com/HCDestroyer/argos-isp/commit/c0254f78e44df81533a2507fec982d48902626fc))
* **billing:** cuentas de ingreso por plan, concepto y adicional (API) ([#447](https://github.com/HCDestroyer/argos-isp/issues/447)) ([1c1d71a](https://github.com/HCDestroyer/argos-isp/commit/1c1d71ab69a76096fb53bfade8083e09e85e4d45))
* **core:** búsqueda avanzada de clientes (dirección, factura, filtros, guardadas y exportar) ([#457](https://github.com/HCDestroyer/argos-isp/issues/457)) ([98944d6](https://github.com/HCDestroyer/argos-isp/commit/98944d6c6ca3ebf88d51ad207784517516377423))
* **ledger,web:** datos completos en las pantallas de contabilidad B5–B10 ([#442](https://github.com/HCDestroyer/argos-isp/issues/442)) ([124dd70](https://github.com/HCDestroyer/argos-isp/commit/124dd70e5cda71995b64c27857e45bea5d811f27))
* **ledger:** abrir caja contando, con motivo y asiento de la diferencia ([#455](https://github.com/HCDestroyer/argos-isp/issues/455)) ([a31fc87](https://github.com/HCDestroyer/argos-isp/commit/a31fc874a1ee2ed8df5ac5a80867235d4436b7a7))
* **notify:** R2 dispara corte próximo y promesa por vencer ([#441](https://github.com/HCDestroyer/argos-isp/issues/441)) ([10f2c40](https://github.com/HCDestroyer/argos-isp/commit/10f2c408e0a4337e979a8acac489bc95878dbaa9))
* **web,core:** Inicio aprobado el 16 dic con sus datos ([#454](https://github.com/HCDestroyer/argos-isp/issues/454)) ([87e71c6](https://github.com/HCDestroyer/argos-isp/commit/87e71c65bb94274a7416b619aeb3f906ed61a7d6))


### Correcciones

* **billing,ledger:** hallazgos H72 y H73 (nota de crédito fuera de la SAT y cuentas internas) ([#440](https://github.com/HCDestroyer/argos-isp/issues/440)) ([de73d0f](https://github.com/HCDestroyer/argos-isp/commit/de73d0f2ab56acc96564979cf46ef6b587fdd997))
* **ci:** puertos libres en probar-distribucion.sh si el runner ya ocupa 80/443 ([#443](https://github.com/HCDestroyer/argos-isp/issues/443)) ([78f332f](https://github.com/HCDestroyer/argos-isp/commit/78f332f0831fcd73a8a3563ab39ad371b2e44f40))
* **core,billing:** la reserva de idempotencia vence sin cobrar dos veces; recibido y vuelto ([#456](https://github.com/HCDestroyer/argos-isp/issues/456)) ([3d983c8](https://github.com/HCDestroyer/argos-isp/commit/3d983c89c4b2073f2b0090fd873937e8993f04f5))
* **network,web:** redes avisan si ya existen, calculadora rellena y error con motivo ([#453](https://github.com/HCDestroyer/argos-isp/issues/453)) ([2220a0c](https://github.com/HCDestroyer/argos-isp/commit/2220a0c11f92d6f5a6ad138c12ede51181af3c26))
* **operacion:** la demo se detiene si hay integraciones reales (FEL, avisos, Iris, Horus) ([#451](https://github.com/HCDestroyer/argos-isp/issues/451)) ([e5102f3](https://github.com/HCDestroyer/argos-isp/commit/e5102f34900c867c4c5439fd00531a622addd504))
* **shared:** errores seguros, nunca SQL fuera del log interno ([#452](https://github.com/HCDestroyer/argos-isp/issues/452)) ([8c4a7cb](https://github.com/HCDestroyer/argos-isp/commit/8c4a7cb038b2b3c6c9155d6fc68396a58a9f3a04))
* **shared:** limpiar el SQL viejo de las columnas de error ([#459](https://github.com/HCDestroyer/argos-isp/issues/459)) ([2d18044](https://github.com/HCDestroyer/argos-isp/commit/2d18044e9fce48d45358fd9f791fe7568a29c244))
* **web:** accesos rápidos con Alt y el teclado numérico ([#448](https://github.com/HCDestroyer/argos-isp/issues/448)) ([60357c0](https://github.com/HCDestroyer/argos-isp/commit/60357c02b98f46fcce2fb10fefb06a1e33196eec))
* **web:** Clientes con búsqueda y filtros fijos, y ficha sin desbordes ([#458](https://github.com/HCDestroyer/argos-isp/issues/458)) ([e68846d](https://github.com/HCDestroyer/argos-isp/commit/e68846dc799280162d23b0f32d3d3f7ca36156b4))
* **web:** Cobrar confirma, valida lo recibido y explica los errores ([#450](https://github.com/HCDestroyer/argos-isp/issues/450)) ([3d132bc](https://github.com/HCDestroyer/argos-isp/commit/3d132bc2d4b196e4c153301168158bb758f60edd))

## [1.41.0](https://github.com/HCDestroyer/argos-isp/compare/v1.40.0...v1.41.0) (2026-12-14)


### Funcionalidades

* exportación portable de una empresa (X), API y pestaña Exportar ([#432](https://github.com/HCDestroyer/argos-isp/issues/432)) ([153ef76](https://github.com/HCDestroyer/argos-isp/commit/153ef76718e6a182fa78a86f205d8c2f0dbdf9bb))
* **iris:** «Abrir en Iris» directo a la plantilla de WhatsApp (0.16.1) ([#438](https://github.com/HCDestroyer/argos-isp/issues/438)) ([49adece](https://github.com/HCDestroyer/argos-isp/commit/49adecefefd0f57ca58ae2e6c1ee06ecc9992c59))
* **notify:** interruptor de WhatsApp para los seis avisos del bloque C ([#430](https://github.com/HCDestroyer/argos-isp/issues/430)) ([2730dda](https://github.com/HCDestroyer/argos-isp/commit/2730ddad2cc955dcf95b88207912a51824e77fa4))
* **web:** B10 pareja con retención en la conciliación del extracto ([#431](https://github.com/HCDestroyer/argos-isp/issues/431)) ([f2bd958](https://github.com/HCDestroyer/argos-isp/commit/f2bd9589a0e46523c4a479f3d4eeab40275dad7e))
* **web:** pantallas de contabilidad B5–B10 (aprobadas 14 dic) ([#439](https://github.com/HCDestroyer/argos-isp/issues/439)) ([b5c57e7](https://github.com/HCDestroyer/argos-isp/commit/b5c57e78f76307edac00e63cbdb6e1e284a2534e))


### Correcciones

* **ledger:** restaurar H81 que la [#429](https://github.com/HCDestroyer/argos-isp/issues/429) deshizo al integrar ([#436](https://github.com/HCDestroyer/argos-isp/issues/436)) ([00ee286](https://github.com/HCDestroyer/argos-isp/commit/00ee286eb9a83f45eb5be993d83752bf5d52daa5))
* **notify:** la vigilancia de crons mide «recién desplegado» desde las migraciones ([#437](https://github.com/HCDestroyer/argos-isp/issues/437)) ([145dd9b](https://github.com/HCDestroyer/argos-isp/commit/145dd9bdcaca3d2f4e1908bcaa2c052a39050f94))

## [1.40.0](https://github.com/HCDestroyer/argos-isp/compare/v1.39.0...v1.40.0) (2026-12-13)


### Funcionalidades

* **operacion:** hora del respaldo diario y motivo al borrar (E1–E4) ([#426](https://github.com/HCDestroyer/argos-isp/issues/426)) ([f6a51c8](https://github.com/HCDestroyer/argos-isp/commit/f6a51c8be929b80868d00676440584d01c225689))
* **web:** Ajustes agrupados: Bancos, Portal del cliente y Respaldos e importación ([#429](https://github.com/HCDestroyer/argos-isp/issues/429)) ([7e202d7](https://github.com/HCDestroyer/argos-isp/commit/7e202d7a2e8b7b963fd19ec4ddc5c3056fd66a00))
* **web:** Avisos en una sola entrada de Ajustes con WhatsApp de Iris (A52) ([#428](https://github.com/HCDestroyer/argos-isp/issues/428)) ([2d50611](https://github.com/HCDestroyer/argos-isp/commit/2d50611912a2b8ee1637cbae49acaa094b20427a))


### Correcciones

* **ledger:** H81 anular pago a proveedor en efectivo con turno cerrado da 409 ([#425](https://github.com/HCDestroyer/argos-isp/issues/425)) ([ebc6d11](https://github.com/HCDestroyer/argos-isp/commit/ebc6d116724a44c1c3c7e41b598b677f86597908))

## [1.39.0](https://github.com/HCDestroyer/argos-isp/compare/v1.38.0...v1.39.0) (2026-12-13)


### Funcionalidades

* **infra:** E1–E4 respaldo desde el panel (backend) ([#422](https://github.com/HCDestroyer/argos-isp/issues/422)) ([c77732b](https://github.com/HCDestroyer/argos-isp/commit/c77732b7bc264cffe92869788ce11a62ab000972))
* **ledger,billing:** B8 anticipo a proveedor y B10 retenciones al conciliar ([#424](https://github.com/HCDestroyer/argos-isp/issues/424)) ([111df0d](https://github.com/HCDestroyer/argos-isp/commit/111df0d55d367aa3d5c4b23d000d03ec21412410))

## [1.38.0](https://github.com/HCDestroyer/argos-isp/compare/v1.37.0...v1.38.0) (2026-12-13)


### Funcionalidades

* **infra:** argosisp limpiar y argosisp demo para el servidor de pruebas ([#419](https://github.com/HCDestroyer/argos-isp/issues/419)) ([aa1e80e](https://github.com/HCDestroyer/argos-isp/commit/aa1e80efe5370df6085918f0419cbe60664cb29d))
* **integraciones:** A52 leer las plantillas de WhatsApp de Iris (backend) ([#417](https://github.com/HCDestroyer/argos-isp/issues/417)) ([8b48fbb](https://github.com/HCDestroyer/argos-isp/commit/8b48fbb41752981b8aafb933b1f9f015ebf4ca96))
* **ledger,billing:** B5, B6, B7 y permisos de deshacer (B8) del plan de contabilidad ([#421](https://github.com/HCDestroyer/argos-isp/issues/421)) ([0d66be4](https://github.com/HCDestroyer/argos-isp/commit/0d66be499595a0eb7daed62f24b5be1ff9cf6152))


### Correcciones

* **pruebas:** orden fijo de archivos y estado que se filtraba entre archivos ([#411](https://github.com/HCDestroyer/argos-isp/issues/411)) ([8f2c46b](https://github.com/HCDestroyer/argos-isp/commit/8f2c46b8a65f4c0d6c0eb5ad4134c371f86de881))

## [1.37.0](https://github.com/HCDestroyer/argos-isp/compare/v1.36.0...v1.37.0) (2026-12-11)


### Funcionalidades

* **billing:** resultados por mes e IVA de compras para gráficas ([#413](https://github.com/HCDestroyer/argos-isp/issues/413)) ([81ae986](https://github.com/HCDestroyer/argos-isp/commit/81ae9864abfefe60a845002b7d64c69e4ac5ee61))
* **web:** gráficas con la paleta aprobada, Inicio compacto y gráfica en cada reporte ([#414](https://github.com/HCDestroyer/argos-isp/issues/414)) ([25a45a5](https://github.com/HCDestroyer/argos-isp/commit/25a45a548dddbf71c84cbbd6a4d3022dc9cb5973))

## [1.36.0](https://github.com/HCDestroyer/argos-isp/compare/v1.35.0...v1.36.0) (2026-12-11)


### Funcionalidades

* **importacion:** importar desde otro sistema por Excel o CSV en el panel (API) ([#408](https://github.com/HCDestroyer/argos-isp/issues/408)) ([872ea0d](https://github.com/HCDestroyer/argos-isp/commit/872ea0d0bca8365528e3ababac805bcd0d98a78d))
* **web:** importar desde otro sistema por Excel o CSV en el panel ([#410](https://github.com/HCDestroyer/argos-isp/issues/410)) ([41af8ac](https://github.com/HCDestroyer/argos-isp/commit/41af8ac0dc75d5b765290c11ad7e337c69ba3e3d))


### Correcciones

* **ci:** esperar a GHCR antes de comprobar las arquitecturas de cada imagen ([#407](https://github.com/HCDestroyer/argos-isp/issues/407)) ([43f2b1b](https://github.com/HCDestroyer/argos-isp/commit/43f2b1b5d824ee407aaa5ac18c8039f7fa6637d0))

## [1.35.0](https://github.com/HCDestroyer/argos-isp/compare/v1.34.0...v1.35.0) (2026-12-10)


### Funcionalidades

* **infra:** respaldos R2 a R5 (.meta, argosisp restaurar, verificación del libro, respaldo previo) ([#398](https://github.com/HCDestroyer/argos-isp/issues/398)) ([a067753](https://github.com/HCDestroyer/argos-isp/commit/a06775313dc3bfb478f2a79ec23f34a27ba82394))
* **network,web:** mapa IP por IP de una red (fase 2, punto 2) ([#397](https://github.com/HCDestroyer/argos-isp/issues/397)) ([437a4be](https://github.com/HCDestroyer/argos-isp/commit/437a4bef303d03615497e2c8276f32d46007d8e3))

## [1.34.0](https://github.com/HCDestroyer/argos-isp/compare/v1.33.2...v1.34.0) (2026-12-10)


### Funcionalidades

* **equipos:** emparejar perfiles de SmartOLT con los planes asimétricos de Argos ([#394](https://github.com/HCDestroyer/argos-isp/issues/394)) ([2f19c45](https://github.com/HCDestroyer/argos-isp/commit/2f19c454a6e5d73430754ff2ccaa6667bde70b16))
* **web:** pantallas de antenas, importar, tarjeta Equipo con señal y claves, y límites de señal (tableros del 3 y 4 dic) ([#401](https://github.com/HCDestroyer/argos-isp/issues/401)) ([234bc95](https://github.com/HCDestroyer/argos-isp/commit/234bc95a4cf3d0b84d29b02d8d3538f472e87259))

## [1.33.2](https://github.com/HCDestroyer/argos-isp/compare/v1.33.1...v1.33.2) (2026-12-09)


### Correcciones

* **web,equipos:** fondo colgado del panel lateral y cuentas de SmartOLT sin presets ([#392](https://github.com/HCDestroyer/argos-isp/issues/392)) ([c7bef28](https://github.com/HCDestroyer/argos-isp/commit/c7bef28d269db5a542c58c6237c5a9a64bd108f3))

## [1.33.1](https://github.com/HCDestroyer/argos-isp/compare/v1.33.0...v1.33.1) (2026-12-09)


### Correcciones

* **equipos:** planes de SmartOLT desde los perfiles de velocidad ([#390](https://github.com/HCDestroyer/argos-isp/issues/390)) ([60ae6e5](https://github.com/HCDestroyer/argos-isp/commit/60ae6e5a68b6c7554834bd491546adf6d5a32210))

## [1.33.0](https://github.com/HCDestroyer/argos-isp/compare/v1.32.0...v1.33.0) (2026-12-08)


### Funcionalidades

* **integraciones:** tarjeta Equipo — acciones, señal con límites configurables y claves de los equipos del cliente (Iris 0.16.0) ([#386](https://github.com/HCDestroyer/argos-isp/issues/386)) ([941e51d](https://github.com/HCDestroyer/argos-isp/commit/941e51db3743b070f3a22dd4a36a58bfe1f8d2ba))
* **network:** historial de movimientos, IP pública pendiente, posibles duplicados y clave de la antena de la torre (A1) ([#387](https://github.com/HCDestroyer/argos-isp/issues/387)) ([3a5631d](https://github.com/HCDestroyer/argos-isp/commit/3a5631d5aeff5810d74639379fe4a24fe21f1127))


### Correcciones

* **equipos:** workers de equipos e importación en producción y velocidades de SmartOLT ([#389](https://github.com/HCDestroyer/argos-isp/issues/389)) ([70e95e1](https://github.com/HCDestroyer/argos-isp/commit/70e95e1eefe9bf8c1ac67c836cfa48c2d46c3851))

## [1.32.0](https://github.com/HCDestroyer/argos-isp/compare/v1.31.0...v1.32.0) (2026-12-04)


### Funcionalidades

* **core:** fijar la clave PPPoE importada desde el router ([#380](https://github.com/HCDestroyer/argos-isp/issues/380)) ([2b4e06a](https://github.com/HCDestroyer/argos-isp/commit/2b4e06a932e27cf8472d817337f90505bbf46bf6))
* **importacion:** importar desde el panel — subir archivos, corridas con avance por fase (A6) ([#385](https://github.com/HCDestroyer/argos-isp/issues/385)) ([7984a15](https://github.com/HCDestroyer/argos-isp/commit/7984a1568def0ac03d14dc4d9efe55f4e03f2969))
* **integraciones:** TR-069 de SmartOLT parte 2 y capacidades por tipo de ONU ([#382](https://github.com/HCDestroyer/argos-isp/issues/382)) ([9f85777](https://github.com/HCDestroyer/argos-isp/commit/9f857775f46c05e38bda0b28d7a1e8a3be5ddc4e))
* **network:** adoptar la red de acceso con /ip/address y coa sin insistir contra un router caído ([#381](https://github.com/HCDestroyer/argos-isp/issues/381)) ([5fd4a8a](https://github.com/HCDestroyer/argos-isp/commit/5fd4a8a7dfde9752ba9379538349ddb08b7c5659))
* **network:** puntos de acceso (puertos PON y antenas) con rango propio y mover de router ([#376](https://github.com/HCDestroyer/argos-isp/issues/376)) ([6576f0e](https://github.com/HCDestroyer/argos-isp/commit/6576f0e0640388311cf8f0ae607adbc636bd8e56))
* **operacion:** pnpm demo:operacion, una operación grande y realista para pruebas ([#374](https://github.com/HCDestroyer/argos-isp/issues/374)) ([35e1676](https://github.com/HCDestroyer/argos-isp/commit/35e1676b64973822a0b685be0f4325ee7bcb027c))

## [1.31.0](https://github.com/HCDestroyer/argos-isp/compare/v1.30.0...v1.31.0) (2026-12-03)


### Funcionalidades

* **importacion:** importar desde WispHub por API, decisiones del PM y claves PPPoE desde el router ([#377](https://github.com/HCDestroyer/argos-isp/issues/377)) ([b3c2a2b](https://github.com/HCDestroyer/argos-isp/commit/b3c2a2bd80a5afdd15e765460c4bdf7e9c38d317))
* **integraciones:** TR-069 de SmartOLT junto a GenieACS, perfiles por nombre y activar antenas siempre ([#373](https://github.com/HCDestroyer/argos-isp/issues/373)) ([24a4b1c](https://github.com/HCDestroyer/argos-isp/commit/24a4b1cdfc33da644b039fa0f7dd2d4c67c8016a))
* **web:** isla dinámica para lo pendiente y arreglo de atajos de teclado ([#375](https://github.com/HCDestroyer/argos-isp/issues/375)) ([a542bd6](https://github.com/HCDestroyer/argos-isp/commit/a542bd6d3fda3e2039976846e457c16a4afd4250))

## [1.30.0](https://github.com/HCDestroyer/argos-isp/compare/v1.29.0...v1.30.0) (2026-12-03)


### Funcionalidades

* **billing:** acciones de la factura, anular con pagos, reasignar pagos, enviar y configuración de empresa ([#369](https://github.com/HCDestroyer/argos-isp/issues/369)) ([1757536](https://github.com/HCDestroyer/argos-isp/commit/1757536724c4a5d63f70ebf971d914d214f3295f))
* **fiscal:** agente de retención del IVA con frase automática en el DTE ([#364](https://github.com/HCDestroyer/argos-isp/issues/364)) ([621af40](https://github.com/HCDestroyer/argos-isp/commit/621af40551e73749bb78d6dbea31c319c5843f91))
* **integraciones:** huecos de A4 en «Traer configuración de SmartOLT» ([#370](https://github.com/HCDestroyer/argos-isp/issues/370)) ([80749bd](https://github.com/HCDestroyer/argos-isp/commit/80749bd70e9eadad8a431ed8d1da33ef5002d3d7))
* **integraciones:** traer configuración de SmartOLT a Argos (API) ([#366](https://github.com/HCDestroyer/argos-isp/issues/366)) ([3a773cb](https://github.com/HCDestroyer/argos-isp/commit/3a773cb35a9d46cb14ebec51ad4fa010fce43f23))
* **ledger:** B11 · caja sin factura, encargado de caja chica y resumen de recibos ([#359](https://github.com/HCDestroyer/argos-isp/issues/359)) ([9f37230](https://github.com/HCDestroyer/argos-isp/commit/9f37230feaae35be3e8a40709de4e3a430cd294c))
* **web:** acciones de la factura, anular con pago, factura y promesa desde el servicio, empresa en un solo lugar ([#372](https://github.com/HCDestroyer/argos-isp/issues/372)) ([6ba9df2](https://github.com/HCDestroyer/argos-isp/commit/6ba9df2d3afb07e04eba514fe2c7cdb2dcd21d97))
* **web:** asistente para traer configuración de SmartOLT ([#371](https://github.com/HCDestroyer/argos-isp/issues/371)) ([40f032a](https://github.com/HCDestroyer/argos-isp/commit/40f032a315fdf2707b229cef5cc75baba2d245a1))
* **web:** B11 · caja sin factura, recibo de pago, reporte y ajustes de cajas ([#360](https://github.com/HCDestroyer/argos-isp/issues/360)) ([1b504ec](https://github.com/HCDestroyer/argos-isp/commit/1b504ec132e2003121754093909c094422377b22))
* **web:** B11 · datos de los tableros de la caja sin factura y «Comprobante de cobro» ([#362](https://github.com/HCDestroyer/argos-isp/issues/362)) ([5ceacff](https://github.com/HCDestroyer/argos-isp/commit/5ceacff7ee3eaab6cb91077de6a6db36634a3c84))
* **web:** sistema visual aprobado · paleta viva, pestañas, tarjetas y confirmaciones ([#367](https://github.com/HCDestroyer/argos-isp/issues/367)) ([0e3ed5e](https://github.com/HCDestroyer/argos-isp/commit/0e3ed5ee5bf123170873310ff89b48d308ea374b))


### Correcciones

* **core:** avisar con qué usuario se entra por autologin de Iris ([#368](https://github.com/HCDestroyer/argos-isp/issues/368)) ([2e3a3bb](https://github.com/HCDestroyer/argos-isp/commit/2e3a3bbe5c9ba62f8e027bb4acbef6a19ddb2e9a))

## [1.29.0](https://github.com/HCDestroyer/argos-isp/compare/v1.28.0...v1.29.0) (2026-11-29)


### Funcionalidades

* **integraciones:** contrato Iris 0.15.0 · tipo de servicio, corte manual y recordatorios por Iris (T3a, R3) ([#357](https://github.com/HCDestroyer/argos-isp/issues/357)) ([56d6c95](https://github.com/HCDestroyer/argos-isp/commit/56d6c95be6b044051443002cdc0451f6aee99317))
* **ledger:** B9 · foto de la boleta, tipo de comprobante y categorías para cajas ([#354](https://github.com/HCDestroyer/argos-isp/issues/354)) ([542f126](https://github.com/HCDestroyer/argos-isp/commit/542f1269b082bc442c43394aa332d1c54bda1266))
* **web:** B1 y B9 · cajas y efectivo, custodia, caja chica y cierre con entrega ([#355](https://github.com/HCDestroyer/argos-isp/issues/355)) ([424bab0](https://github.com/HCDestroyer/argos-isp/commit/424bab06c631610440f048797e3f8c1bf4442d3a))

## [1.28.0](https://github.com/HCDestroyer/argos-isp/compare/v1.27.0...v1.28.0) (2026-11-27)


### Funcionalidades

* **billing:** B4 · perfil fiscal del cliente (Normal, Retenedor de IVA, Exento y «me retiene ISR») ([#343](https://github.com/HCDestroyer/argos-isp/issues/343)) ([11d8e74](https://github.com/HCDestroyer/argos-isp/commit/11d8e74b072a7ed770d73fbb8cd9e4da96faafb1))
* **billing:** D0 · cuentas de pasarela por empresa y proveedor ([#336](https://github.com/HCDestroyer/argos-isp/issues/336)) ([ddf68b0](https://github.com/HCDestroyer/argos-isp/commit/ddf68b05abb8e88edf9b6bc697904b61711a0d1f))
* **core:** T1 · tipo de servicio (internet, cable, IPTV, mixto) ([#335](https://github.com/HCDestroyer/argos-isp/issues/335)) ([83c2e96](https://github.com/HCDestroyer/argos-isp/commit/83c2e96a411153b016eeef9c697468f0b2ea58a5))
* **ledger:** B9 caja chica y B11 caja sin factura con recibo, cuentas internas y visibilidad por usuario ([#350](https://github.com/HCDestroyer/argos-isp/issues/350)) ([bd0d361](https://github.com/HCDestroyer/argos-isp/commit/bd0d3619862fbd14bb327d2408c300ed0feb3988))
* **notify:** R1 · plantillas de recordatorio por empresa y asignación ([#337](https://github.com/HCDestroyer/argos-isp/issues/337)) ([e60ed25](https://github.com/HCDestroyer/argos-isp/commit/e60ed25b2f6ad9142a8331caa9bcd283fa2783ff))


### Correcciones

* **aaa:** recargar.sh espera a que radiusd escuche; prueba de config inválida con diagnóstico ([#351](https://github.com/HCDestroyer/argos-isp/issues/351)) ([2fe22c8](https://github.com/HCDestroyer/argos-isp/commit/2fe22c8a79c37b83dc11f454c1cb056a93f9f791))

## [1.27.0](https://github.com/HCDestroyer/argos-isp/compare/v1.26.0...v1.27.0) (2026-11-26)


### Funcionalidades

* **equipos:** SmartOLT con varias instancias y OLT, y ACS por empresa independiente ([#332](https://github.com/HCDestroyer/argos-isp/issues/332)) ([53f25a9](https://github.com/HCDestroyer/argos-isp/commit/53f25a9c99ce95da18c4a6f40533840088d997ca))
* **fiscal:** aviso de pequeño contribuyente apagado avisa solo el 100 % ([#323](https://github.com/HCDestroyer/argos-isp/issues/323)) ([47aefae](https://github.com/HCDestroyer/argos-isp/commit/47aefaeef20e78de1ee12d0b81217a86f6e5dc28))
* **fiscal:** FEL por empresa, modos que se cumplen, NIT con letras, establecimiento por caja y caja sin factura ([#331](https://github.com/HCDestroyer/argos-isp/issues/331)) ([68b152a](https://github.com/HCDestroyer/argos-isp/commit/68b152a0b6ad5468244ff6266518d248eacae641))
* **ledger:** B1 · cajas de cobro con fondo fijo, custodia con «Recibí» y depósito desde la custodia (corrige E1) ([#346](https://github.com/HCDestroyer/argos-isp/issues/346)) ([c0efe35](https://github.com/HCDestroyer/argos-isp/commit/c0efe35065d3d1d961a4f52c184aba14d3325d05))
* **ledger:** B2 · GET /contabilidad/inicio (qué toca hoy, pasos del mes e indicadores) ([#339](https://github.com/HCDestroyer/argos-isp/issues/339)) ([9eeb0a3](https://github.com/HCDestroyer/argos-isp/commit/9eeb0a30c3c541119766a8a15d879052ae43aa32))
* **ledger:** B3 · conciliación con tope configurable, motivos de diferencia y aprobación ([#341](https://github.com/HCDestroyer/argos-isp/issues/341)) ([ad5b8c6](https://github.com/HCDestroyer/argos-isp/commit/ad5b8c66a8a743ee4e4dc4a9e6ed40a42c580c01))
* **web:** acción principal en la isla del teléfono, barra de guardar fija y CampoFecha dd/mm/aaaa ([#329](https://github.com/HCDestroyer/argos-isp/issues/329)) ([1203577](https://github.com/HCDestroyer/argos-isp/commit/1203577fa5877b469d7e087728e2071b56150371))
* **web:** Ajustes en 8 grupos con buscador, página de tarjetas y panel de la cuenta en el teléfono ([#345](https://github.com/HCDestroyer/argos-isp/issues/345)) ([e78e6c8](https://github.com/HCDestroyer/argos-isp/commit/e78e6c82868351ec0f4be8307cd8f4496a685376))
* **web:** aviso de pequeño contribuyente en Configuración › Fiscal; el 100 % se avisa siempre ([#324](https://github.com/HCDestroyer/argos-isp/issues/324)) ([3d5d122](https://github.com/HCDestroyer/argos-isp/commit/3d5d12214ccf8be86f846da97d66c9a146a92c66))
* **web:** el comprobante por WhatsApp tras cobrar sale por Iris, sin enlace wa.me ([#327](https://github.com/HCDestroyer/argos-isp/issues/327)) ([af74b53](https://github.com/HCDestroyer/argos-isp/commit/af74b53bf4a1980a58037101435328c3d9e90d3a))
* **web:** P2–P4 de contabilidad · funciones apagadas encendidas, indicador con ayuda y «Nueva factura» a la vista ([#342](https://github.com/HCDestroyer/argos-isp/issues/342)) ([2e594cc](https://github.com/HCDestroyer/argos-isp/commit/2e594cced0c8e5774d7097df3433a021f1fba174))
* **web:** promociones de velocidad en Red › Planes y scroll del formulario del plan ([#328](https://github.com/HCDestroyer/argos-isp/issues/328)) ([1cfb9a9](https://github.com/HCDestroyer/argos-isp/commit/1cfb9a9ef0d293f1c71e2b7ed44e71b3f43a22b7))


### Correcciones

* **aaa:** el agrupador de consultas no se parte bajo carga ([#344](https://github.com/HCDestroyer/argos-isp/issues/344)) ([4595806](https://github.com/HCDestroyer/argos-isp/commit/459580668748ad46a3b0c10c14daa933c4ecaf8b))
* **infra:** prueba de WireGuard sin falsos fallos por SIGPIPE con pipefail ([#348](https://github.com/HCDestroyer/argos-isp/issues/348)) ([e846047](https://github.com/HCDestroyer/argos-isp/commit/e8460473171b9e7ece546615b9111d18f8d6887f))
* **portal:** la barra de acción fija ya no tapa el último control en el teléfono ([#326](https://github.com/HCDestroyer/argos-isp/issues/326)) ([d4d8adb](https://github.com/HCDestroyer/argos-isp/commit/d4d8adb6d0f7e5b04146be8c94287d9c708c8c6d))
* **web:** botón de ayuda centrado y de tamaño fijo ([#330](https://github.com/HCDestroyer/argos-isp/issues/330)) ([06234f7](https://github.com/HCDestroyer/argos-isp/commit/06234f751e2867b7ab5a62f3793aa0365c908aed))
* **web:** el menú lateral ya no se corta abajo ([#334](https://github.com/HCDestroyer/argos-isp/issues/334)) ([d86d560](https://github.com/HCDestroyer/argos-isp/commit/d86d5602e8ce5051972c5d9054bc3750bb87bac5))
* **web:** SmartOLT · recargar las OLT ligadas antes de avisar y bloquear el selector mientras liga ([#349](https://github.com/HCDestroyer/argos-isp/issues/349)) ([48ca638](https://github.com/HCDestroyer/argos-isp/commit/48ca638a0c880260cb58663e69e7421196103640))

## [1.26.0](https://github.com/HCDestroyer/argos-isp/compare/v1.25.0...v1.26.0) (2026-11-23)


### Funcionalidades

* **billing:** aviso de pequeño contribuyente, envíos por correo externo y orden de retiro a Iris ([#321](https://github.com/HCDestroyer/argos-isp/issues/321)) ([8aa1901](https://github.com/HCDestroyer/argos-isp/commit/8aa1901848f017fdc6cad1eaf4fb7e0d3df3338f))
* **core:** iris_url y horus_url en GET /auth/opciones ([#320](https://github.com/HCDestroyer/argos-isp/issues/320)) ([2ad8488](https://github.com/HCDestroyer/argos-isp/commit/2ad8488c7f2f309882528adc06a19323dc0c799d))
* **web:** aviso de pequeño contribuyente y Reportes › Envíos programados con correos externos ([#322](https://github.com/HCDestroyer/argos-isp/issues/322)) ([8e419dd](https://github.com/HCDestroyer/argos-isp/commit/8e419dd8df5c75752e8a57e746dde8a2cdb02c29))
* **web:** login con recuperar contraseña, ajustes de red y cobro, SmartOLT/GenieACS e inventario pendiente ([#319](https://github.com/HCDestroyer/argos-isp/issues/319)) ([b25755a](https://github.com/HCDestroyer/argos-isp/commit/b25755a3fce27a9bf69a5a7598cbf79500eaa1c9))
* **web:** rediseño de caja, cobro POS y bancos ([#298](https://github.com/HCDestroyer/argos-isp/issues/298)) ([663038a](https://github.com/HCDestroyer/argos-isp/commit/663038a044e0d481a421a3e34410f8b0a11d78a0))
* **web:** rediseño de contabilidad ([#301](https://github.com/HCDestroyer/argos-isp/issues/301)) ([a750cd6](https://github.com/HCDestroyer/argos-isp/commit/a750cd66f0d464b0f616cd31995ce5225c5b9dc8))
* **web:** rediseño de operación ([#300](https://github.com/HCDestroyer/argos-isp/issues/300)) ([5bc1850](https://github.com/HCDestroyer/argos-isp/commit/5bc18501575c04c6ce881132d7067c08cafd309d))
* **web:** rediseño de Red y servicios ([#293](https://github.com/HCDestroyer/argos-isp/issues/293)) ([b779fba](https://github.com/HCDestroyer/argos-isp/commit/b779fbad03f9250750bf31d7396ffcc9c0ecc09d))

## [1.25.0](https://github.com/HCDestroyer/argos-isp/compare/v1.24.0...v1.25.0) (2026-11-23)


### Funcionalidades

* **integraciones:** CONTRATO_IRIS 0.14.3 y lo que faltaba de 0.13.0 a 0.14.3 ([#316](https://github.com/HCDestroyer/argos-isp/issues/316)) ([7701ccf](https://github.com/HCDestroyer/argos-isp/commit/7701ccf7cb3585e17edaa87b359afa943218e08d))

## [1.24.0](https://github.com/HCDestroyer/argos-isp/compare/v1.23.0...v1.24.0) (2026-11-23)


### Funcionalidades

* **billing:** decisiones del PM de cobro y caja (gestiones, asiento con aprobación, abono, reconexión, pausa, impresión, gracia, bancos) ([#305](https://github.com/HCDestroyer/argos-isp/issues/305)) ([9e0831c](https://github.com/HCDestroyer/argos-isp/commit/9e0831c5392615f9d80b444c9b98b4133aa0cdad))
* **billing:** panel financiero, inicio por rol, PDF y envíos programados de reportes ([#304](https://github.com/HCDestroyer/argos-isp/issues/304)) ([9ec1d94](https://github.com/HCDestroyer/argos-isp/commit/9ec1d9445f05b158737e821067541df880d3f9b8))
* **core,network:** decisiones del PM 17, 18, 19, 22, 28, 30, 31 y 34 ([#297](https://github.com/HCDestroyer/argos-isp/issues/297)) ([4ce01d2](https://github.com/HCDestroyer/argos-isp/commit/4ce01d2729e7ec244e0349ad14e79af8977dc851))
* **core,network:** promociones por vigencia y servicios afectados de una falla general con sus datos ([#315](https://github.com/HCDestroyer/argos-isp/issues/315)) ([ea91629](https://github.com/HCDestroyer/argos-isp/commit/ea916290b1096ddb1ca239e7e022af18368999d0))
* **core:** cambio de titular a una empresa (contrato Iris 0.14.1) ([#309](https://github.com/HCDestroyer/argos-isp/issues/309)) ([cf15014](https://github.com/HCDestroyer/argos-isp/commit/cf150145929b6440f6c2210b51a8d7eaa85ea487))
* **core:** contrato Iris 0.10.x en núcleo: A38 a A46 ([#281](https://github.com/HCDestroyer/argos-isp/issues/281)) ([b04e6d8](https://github.com/HCDestroyer/argos-isp/commit/b04e6d8795a9d88d45e2eb2f66a4ccac6eeb779b))
* **importacion:** estados de cuenta del banco, webhooks a Iris, prospectos A44 y avisos a contactos ([#278](https://github.com/HCDestroyer/argos-isp/issues/278)) ([7f60f17](https://github.com/HCDestroyer/argos-isp/commit/7f60f174b9189ba7948c4453544e3fe05d09eb4c))
* **integraciones:** actor «sistema» de Iris y lectura de capacidades (contrato Iris 0.14.2) ([#311](https://github.com/HCDestroyer/argos-isp/issues/311)) ([cca3b4f](https://github.com/HCDestroyer/argos-isp/commit/cca3b4fb4091c9bfeab3399d9b4b4d3da885bbdc))
* **integraciones:** contrato Iris 0.14.3 en equipos, activación y cobro de instalación ([#313](https://github.com/HCDestroyer/argos-isp/issues/313)) ([1b16fe9](https://github.com/HCDestroyer/argos-isp/commit/1b16fe9db68966c38c41f5767b7be66c1fc49b15))
* **integraciones:** SmartOLT y GenieACS reales para A32/A33/A35, con GenieACS en servidor aparte ([#296](https://github.com/HCDestroyer/argos-isp/issues/296)) ([71aa2ab](https://github.com/HCDestroyer/argos-isp/commit/71aa2ab477a73841f6e19f649e033e08a0b55eb3))
* **integraciones:** token_portal cifrado y webhooks de soporte de Iris (contrato 0.9.0 §11) ([#286](https://github.com/HCDestroyer/argos-isp/issues/286)) ([3b55d05](https://github.com/HCDestroyer/argos-isp/commit/3b55d05e0d73738592b5dc4087c4b136c1c87cab))
* **inventario:** contrato Iris 0.14.0 en inventario y equipos ([#306](https://github.com/HCDestroyer/argos-isp/issues/306)) ([aae1519](https://github.com/HCDestroyer/argos-isp/commit/aae1519b903ca88b74977786e3be8663533758d2))
* **inventario:** resumen del turno de caja, estado de cuenta por servicio, A47 bodega de cuadrilla, A48 equipos y A36 ([#279](https://github.com/HCDestroyer/argos-isp/issues/279)) ([5047d9e](https://github.com/HCDestroyer/argos-isp/commit/5047d9e842646e0d878fa3c1256056d8da4f1f96))
* **monitoreo,core:** salud del sistema, registro, almacenamiento, apariencia y accesos rápidos (API) ([#271](https://github.com/HCDestroyer/argos-isp/issues/271)) ([462dd1c](https://github.com/HCDestroyer/argos-isp/commit/462dd1cf5665cbd1062b6f44c3f798e26e8de7a5))
* **monitoreo:** tareas programadas con catálogo, corridas, «Ejecutar ahora» y pantalla ([#303](https://github.com/HCDestroyer/argos-isp/issues/303)) ([36a23b1](https://github.com/HCDestroyer/argos-isp/commit/36a23b1f5622295f463435c577123c8c1933ff18))
* **notify,integraciones:** contrato Iris 0.9.0 completo y CONTRATO_IRIS 0.12.0 ([#288](https://github.com/HCDestroyer/argos-isp/issues/288)) ([13daebe](https://github.com/HCDestroyer/argos-isp/commit/13daebe82b6d523cbfc178e031a11de3786c89fa))
* **portal:** A30/A31 tickets y solicitudes con Iris, «Mis contactos» y servicios a cargo ([#283](https://github.com/HCDestroyer/argos-isp/issues/283)) ([efd6e23](https://github.com/HCDestroyer/argos-isp/commit/efd6e23f5b667c589aa29395b55a1339d23205bb))
* **portal:** fotos convertidas a JPEG antes de subir (contrato Iris 0.14.2 §11.6) ([#310](https://github.com/HCDestroyer/argos-isp/issues/310)) ([0a0b1ee](https://github.com/HCDestroyer/argos-isp/commit/0a0b1eeb628b696c0e68f13e6e99583ae0adcf84))
* **portal:** rediseño aprobado en todo el portal del cliente, con el mismo menú isla del panel ([#270](https://github.com/HCDestroyer/argos-isp/issues/270)) ([b8f30c7](https://github.com/HCDestroyer/argos-isp/commit/b8f30c72f8b149651db848e6b79f32b468430c41))
* **web:** ficha del cliente con saldo único y acciones en una fila; alta con router buscable y elección de IP ([#295](https://github.com/HCDestroyer/argos-isp/issues/295)) ([25374bc](https://github.com/HCDestroyer/argos-isp/commit/25374bc27ee494d0cb883b66ca2d3a4d5e87fd24))
* **web:** isla de navegación abajo en el teléfono y acción fija encima ([#302](https://github.com/HCDestroyer/argos-isp/issues/302)) ([f6b5835](https://github.com/HCDestroyer/argos-isp/commit/f6b58351453e8723d5b043ea0ba143d43876afc1))
* **web:** rediseño de Configuración y Sistema ([#294](https://github.com/HCDestroyer/argos-isp/issues/294)) ([2125ba8](https://github.com/HCDestroyer/argos-isp/commit/2125ba8c228927c39d7837828fabef9d0ca0c1eb))
* **web:** rediseño de inventario y bodegas con equipos del cliente (A47/A48) ([#299](https://github.com/HCDestroyer/argos-isp/issues/299)) ([aae4a14](https://github.com/HCDestroyer/argos-isp/commit/aae4a14099771dd9c01aff44fbe3bd36f3744752))
* **web:** rediseño fase 1, marco del panel con menú flotante y encabezado de botones sueltos ([#280](https://github.com/HCDestroyer/argos-isp/issues/280)) ([d1f2517](https://github.com/HCDestroyer/argos-isp/commit/d1f25176d8b00562f2865b0aeaacfaca6eb1c29a))
* **web:** rediseño fase 2, Clientes con lista, ficha, contactos y alta en 3 pasos ([#287](https://github.com/HCDestroyer/argos-isp/issues/287)) ([f6f288d](https://github.com/HCDestroyer/argos-isp/commit/f6f288db548b501121c7b55f6b723f9cb8818c85))


### Correcciones

* **notify:** huella HMAC del número en la clave del consentimiento (contrato Iris 0.12.1) ([#285](https://github.com/HCDestroyer/argos-isp/issues/285)) ([82dc4a3](https://github.com/HCDestroyer/argos-isp/commit/82dc4a392ec794fbd2fd2c530ab7ff9cfac74fe7))

## [1.23.0](https://github.com/HCDestroyer/argos-isp/compare/v1.22.2...v1.23.0) (2026-11-21)


### Funcionalidades

* **billing,web:** facturas antes del inicio, sin prorrateo (también el cron), monto editable y tramo inicial ([#267](https://github.com/HCDestroyer/argos-isp/issues/267)) ([2247c3a](https://github.com/HCDestroyer/argos-isp/commit/2247c3a03473f606173be1e922a0bf38dcbbb1f3))
* **portal,web:** varias plantillas por documento, formato POS 80 mm y recibo de cobro en PDF ([#268](https://github.com/HCDestroyer/argos-isp/issues/268)) ([da9f4e6](https://github.com/HCDestroyer/argos-isp/commit/da9f4e6b21ca17da9a1383d3d358e024f40beb1d))

## [1.22.2](https://github.com/HCDestroyer/argos-isp/compare/v1.22.1...v1.22.2) (2026-11-21)


### Correcciones

* **billing,portal:** el portal no aprueba una promesa sobre un servicio suspendido a mano ([#265](https://github.com/HCDestroyer/argos-isp/issues/265)) ([1330505](https://github.com/HCDestroyer/argos-isp/commit/1330505a713c0892461c2de2805ce0b5df505472))

## [1.22.1](https://github.com/HCDestroyer/argos-isp/compare/v1.22.0...v1.22.1) (2026-11-19)


### Correcciones

* **inventario,web:** permisos de argosisp_app en el inventario fase D y aviso real de Iris anterior a 0.8.0 ([#262](https://github.com/HCDestroyer/argos-isp/issues/262)) ([16f75a1](https://github.com/HCDestroyer/argos-isp/commit/16f75a138c0f101ca02d9dea17b41f61e83c0dd8))

## [1.22.0](https://github.com/HCDestroyer/argos-isp/compare/v1.21.0...v1.22.0) (2026-11-19)


### Funcionalidades

* **routeros:** bypass de velocidad del suspendido hacia la página de corte ([#260](https://github.com/HCDestroyer/argos-isp/issues/260)) ([5db1437](https://github.com/HCDestroyer/argos-isp/commit/5db1437d538b3f43605f9e0db7259f7575982c37))

## [1.21.0](https://github.com/HCDestroyer/argos-isp/compare/v1.20.0...v1.21.0) (2026-11-19)


### Funcionalidades

* **iris:** contrato 0.8.1 (A29): búsqueda sin datos de red con buscar_red ([#258](https://github.com/HCDestroyer/argos-isp/issues/258)) ([4bbd1ae](https://github.com/HCDestroyer/argos-isp/commit/4bbd1aec4c2585f0dfcc0fafc23226ce7b43caeb))

## [1.20.0](https://github.com/HCDestroyer/argos-isp/compare/v1.19.0...v1.20.0) (2026-11-19)


### Funcionalidades

* **billing,portal:** facturas de periodo a mano y acceso al portal con documento y contraseña ([#257](https://github.com/HCDestroyer/argos-isp/issues/257)) ([1d2934f](https://github.com/HCDestroyer/argos-isp/commit/1d2934f8bf3edc6836c608241bc413f5945e484b))


### Correcciones

* **routeros:** página de corte sin «http://https//» y sin esperar 2 minutos ([#255](https://github.com/HCDestroyer/argos-isp/issues/255)) ([7ea2e61](https://github.com/HCDestroyer/argos-isp/commit/7ea2e61b1fb773df2fcf752ba22e2ab7e03df0c5))

## [1.19.0](https://github.com/HCDestroyer/argos-isp/compare/v1.18.1...v1.19.0) (2026-11-18)


### Funcionalidades

* **billing:** plantillas de fábrica, asignar a servicios sin plantilla y facturar sin periodos atrasados ([#253](https://github.com/HCDestroyer/argos-isp/issues/253)) ([65c0564](https://github.com/HCDestroyer/argos-isp/commit/65c05640ee5f06161b3a243c5fbfbfe492ce10b3))

## [1.18.1](https://github.com/HCDestroyer/argos-isp/compare/v1.18.0...v1.18.1) (2026-11-18)


### Correcciones

* **routeros:** resultado de «Reconciliar ahora», proxy bloqueado por device-mode y rechazos de RouterOS bien diagnosticados ([#251](https://github.com/HCDestroyer/argos-isp/issues/251)) ([04f2d7a](https://github.com/HCDestroyer/argos-isp/commit/04f2d7a87a1d0f6d39dea31c60df07ef80b36405))

## [1.18.0](https://github.com/HCDestroyer/argos-isp/compare/v1.17.0...v1.18.0) (2026-11-18)


### Funcionalidades

* **iris:** contrato 0.8.0 (A25–A28): reconexión sin personal, cuentas bancarias, precio del servicio y conexión de un paso ([#249](https://github.com/HCDestroyer/argos-isp/issues/249)) ([c224c4d](https://github.com/HCDestroyer/argos-isp/commit/c224c4d3273f400c69d2f3b39279953fddf052db))

## [1.17.0](https://github.com/HCDestroyer/argos-isp/compare/v1.16.0...v1.17.0) (2026-11-17)


### Funcionalidades

* **portal:** políticas públicas para Meta (privacidad, términos y eliminar datos) ([#247](https://github.com/HCDestroyer/argos-isp/issues/247)) ([1811894](https://github.com/HCDestroyer/argos-isp/commit/1811894a569eb03eb835067faa9a8853a0cb6c27))


### Correcciones

* **routeros:** agregar el 3346 a /ip proxy antes de las reglas del corte por código ([#246](https://github.com/HCDestroyer/argos-isp/issues/246)) ([2489e28](https://github.com/HCDestroyer/argos-isp/commit/2489e282dd6c9af0440143817f16212ac3f41d67))

## [1.16.0](https://github.com/HCDestroyer/argos-isp/compare/v1.15.0...v1.16.0) (2026-11-16)


### Funcionalidades

* **iris:** contrato 0.7.1 (A24): quién decidió el comprobante y a quién se da acceso al vincular ([#245](https://github.com/HCDestroyer/argos-isp/issues/245)) ([4a9edc7](https://github.com/HCDestroyer/argos-isp/commit/4a9edc700b07e03110f1825b28a332b212faa27a))


### Correcciones

* **core:** sin escalada de privilegios en tokens, usuarios y roles; X-Canal limitado ([#240](https://github.com/HCDestroyer/argos-isp/issues/240)) ([0eaff61](https://github.com/HCDestroyer/argos-isp/commit/0eaff61a7522783c27b8a6a5c55a23f505604bcb))
* **notify:** aviso de suspensión manual y alerta de aaa caído sin datos falsos ([#241](https://github.com/HCDestroyer/argos-isp/issues/241)) ([d1ac0f3](https://github.com/HCDestroyer/argos-isp/commit/d1ac0f34d71a8bfb9918a42bce80ea3ac922ce3c))
* **portal:** /configuracion/empresa lee y guarda la empresa activa, no la 1 ([#242](https://github.com/HCDestroyer/argos-isp/issues/242)) ([93fdd3c](https://github.com/HCDestroyer/argos-isp/commit/93fdd3c31a5353d7d6f2439da9d64a0163fec2a1))
* **web:** integraciones con iris.ver, extracto solo CSV, IPv6 de documentación y cuenta de premios ([#243](https://github.com/HCDestroyer/argos-isp/issues/243)) ([1361a14](https://github.com/HCDestroyer/argos-isp/commit/1361a143c60fd7ad0c61c992382d07f93ff7f9f5))

## [1.15.0](https://github.com/HCDestroyer/argos-isp/compare/v1.14.0...v1.15.0) (2026-11-10)


### Funcionalidades

* **iris:** aprobar y rechazar comprobantes desde Iris como usuario vinculado (A23, contrato 0.7.0) ([#237](https://github.com/HCDestroyer/argos-isp/issues/237)) ([ce3ec1e](https://github.com/HCDestroyer/argos-isp/commit/ce3ec1e398e7c28c719b9c2d66bd3b3117472d33))

## [1.14.0](https://github.com/HCDestroyer/argos-isp/compare/v1.13.0...v1.14.0) (2026-11-08)


### Funcionalidades

* **red:** identificar al cliente cortado por el túnel WireGuard (fase 2) ([#233](https://github.com/HCDestroyer/argos-isp/issues/233)) ([50cecdc](https://github.com/HCDestroyer/argos-isp/commit/50cecdc50db9506cc9e5f67810c367bc3746fed8))

## [1.13.0](https://github.com/HCDestroyer/argos-isp/compare/v1.12.0...v1.13.0) (2026-11-08)


### Funcionalidades

* **portal:** identificar al cliente cortado por código del router (fase 1) ([#230](https://github.com/HCDestroyer/argos-isp/issues/230)) ([ff9ee28](https://github.com/HCDestroyer/argos-isp/commit/ff9ee28617e5673fc88bcfa71dc5ebce9dca0c80))

## [1.12.0](https://github.com/HCDestroyer/argos-isp/compare/v1.11.0...v1.12.0) (2026-11-06)


### Funcionalidades

* **portal:** portal de corte configurable desde el panel (destino del NAT y modo de suspensión) ([#228](https://github.com/HCDestroyer/argos-isp/issues/228)) ([d98ad07](https://github.com/HCDestroyer/argos-isp/commit/d98ad07d48f0bf697eb4e493471076d5de3b6445))

## [1.11.0](https://github.com/HCDestroyer/argos-isp/compare/v1.10.0...v1.11.0) (2026-11-06)


### Funcionalidades

* **red:** tipo de conexión por router, editar IP y credenciales, reúso a prueba de bugs y portal de corte ([#226](https://github.com/HCDestroyer/argos-isp/issues/226)) ([d08403f](https://github.com/HCDestroyer/argos-isp/commit/d08403f4cea766d2c8053a115fcf8bc838b58a3f))

## [1.10.0](https://github.com/HCDestroyer/argos-isp/compare/v1.9.0...v1.10.0) (2026-11-06)


### Funcionalidades

* **inventario:** contrato Iris 0.6.4 — nombre de bodega en GET /inventario/tecnicos (A22) ([#223](https://github.com/HCDestroyer/argos-isp/issues/223)) ([08e066e](https://github.com/HCDestroyer/argos-isp/commit/08e066eabcf70caead11c608154e788d6f288c54))


### Correcciones

* **routeros:** reglas de velocidad del modo activo, PPPoE con colas simples, tope del padre con ráfagas y DNS del router ([#225](https://github.com/HCDestroyer/argos-isp/issues/225)) ([bc2f089](https://github.com/HCDestroyer/argos-isp/commit/bc2f0890c484b2c9d8b1c1ea422791ae97e98f98))

## [1.9.0](https://github.com/HCDestroyer/argos-isp/compare/v1.8.0...v1.9.0) (2026-11-05)


### Funcionalidades

* **iris:** contrato Iris 0.6.2 — receptor_argos y aviso de volver a conectar; reintentar cualquier 409 de idempotencia de Iris ([#220](https://github.com/HCDestroyer/argos-isp/issues/220)) ([fbf2ed1](https://github.com/HCDestroyer/argos-isp/commit/fbf2ed1fa561b2b4a7e4f3d5e677ccec52036aed))
* **iris:** contrato Iris 0.6.3 — revocar canje, vencimiento a 24 h y reconexión sin corte ([#222](https://github.com/HCDestroyer/argos-isp/issues/222)) ([258a6a1](https://github.com/HCDestroyer/argos-isp/commit/258a6a10f23d2007f97bc0712d951ec0469db315))

## [1.8.0](https://github.com/HCDestroyer/argos-isp/compare/v1.7.0...v1.8.0) (2026-11-05)


### Funcionalidades

* **iris:** Iris 0.6.0 en Argos — comprobantes, reconexión temporal, promesas, identidad, teléfono y WhatsApp (A16–A21) ([#217](https://github.com/HCDestroyer/argos-isp/issues/217)) ([115d86e](https://github.com/HCDestroyer/argos-isp/commit/115d86ef3afa64934c98491212d99cf5f00d7760))

## [1.7.0](https://github.com/HCDestroyer/argos-isp/compare/v1.6.0...v1.7.0) (2026-11-05)


### Funcionalidades

* **network:** núcleo de routers — red de acceso, gateway de la red, modo único de velocidad y ficha del router ([#214](https://github.com/HCDestroyer/argos-isp/issues/214)) ([821326b](https://github.com/HCDestroyer/argos-isp/commit/821326be992d7c5989c50f2b75a8d0904c651c90))

## [1.6.0](https://github.com/HCDestroyer/argos-isp/compare/v1.5.1...v1.6.0) (2026-10-31)


### Funcionalidades

* **inventario:** inventario fase D, contrato Iris 0.5.0 y pedidos A10–A15 ([#210](https://github.com/HCDestroyer/argos-isp/issues/210)) ([f7fae86](https://github.com/HCDestroyer/argos-isp/commit/f7fae86ef057ade345c20ee48de288b5a18e4858))

## [1.5.1](https://github.com/HCDestroyer/argos-isp/compare/v1.5.0...v1.5.1) (2026-10-31)


### Correcciones

* **infra:** actualizar no se cae cuando cambia la red de compose ([#208](https://github.com/HCDestroyer/argos-isp/issues/208)) ([faf6c04](https://github.com/HCDestroyer/argos-isp/commit/faf6c04b36ed00a062ee000827b3ae8e5ed1a3e1))

## [1.5.0](https://github.com/HCDestroyer/argos-isp/compare/v1.4.1...v1.5.0) (2026-10-31)


### Funcionalidades

* **integraciones:** conectar Iris con un botón (contrato 0.4.0 §1.4) ([#205](https://github.com/HCDestroyer/argos-isp/issues/205)) ([f7a213d](https://github.com/HCDestroyer/argos-isp/commit/f7a213d938e698a9aad2ff1163bab36b40b33320))
* **network:** PPPoE sin RADIUS con secrets locales (API, panel, plantilla y script) ([#206](https://github.com/HCDestroyer/argos-isp/issues/206)) ([df5ecf6](https://github.com/HCDestroyer/argos-isp/commit/df5ecf6b4f75162178c01067584ad7f546dd8aa5))
* **network:** prioridad por protocolo (QoS) con clases configurables ([#204](https://github.com/HCDestroyer/argos-isp/issues/204)) ([10078a6](https://github.com/HCDestroyer/argos-isp/commit/10078a6cbbbf791e4b8c5511047998519a9ef7b5))
* **network:** routers sin RADIUS (modo api) en la API y el panel ([#200](https://github.com/HCDestroyer/argos-isp/issues/200)) ([3de1990](https://github.com/HCDestroyer/argos-isp/commit/3de1990f32eaf7b7a85ce8063223ecc068351e27))
* **web:** pantalla Integraciones → Iris ([#203](https://github.com/HCDestroyer/argos-isp/issues/203)) ([021981d](https://github.com/HCDestroyer/argos-isp/commit/021981d3a97bdde6749589aa26dcb44d9c2ee16f))

## [1.4.1](https://github.com/HCDestroyer/argos-isp/compare/v1.4.0...v1.4.1) (2026-10-30)


### Correcciones

* **infra:** Caddy sin SNI detrás de un proxy y confianza en la red de compose ([#198](https://github.com/HCDestroyer/argos-isp/issues/198)) ([9f82148](https://github.com/HCDestroyer/argos-isp/commit/9f82148e6313e4a5c0213663d78e3c714a73d786))
* **infra:** prueba de distribución sin grep -q sobre la tubería de compose logs ([#196](https://github.com/HCDestroyer/argos-isp/issues/196)) ([eed0da2](https://github.com/HCDestroyer/argos-isp/commit/eed0da286724809bb7b54868d952f8259e6a1bc4))

## [1.4.0](https://github.com/HCDestroyer/argos-isp/compare/v1.3.0...v1.4.0) (2026-10-30)


### Funcionalidades

* **billing:** la promesa de pago cubre todo lo vencido, sin monto escrito ([#190](https://github.com/HCDestroyer/argos-isp/issues/190)) ([f6d8b6e](https://github.com/HCDestroyer/argos-isp/commit/f6d8b6ea249a55c7f0cb8454db903a56cd8f5c92))
* **core:** eliminar servicios y routers sin historial ([#186](https://github.com/HCDestroyer/argos-isp/issues/186)) ([8a007d8](https://github.com/HCDestroyer/argos-isp/commit/8a007d878f8459ccea0ebdd862ff9eb1ce545222))
* **integraciones:** pedidos de Iris tras la prueba de punta a punta (contrato 0.3.1) ([#185](https://github.com/HCDestroyer/argos-isp/issues/185)) ([008f81c](https://github.com/HCDestroyer/argos-isp/commit/008f81c0f7679eceb326afd0f16f23810ae1ee66))
* **network:** control de velocidad por capas, sincronizar plan y diagnóstico de corte ([#188](https://github.com/HCDestroyer/argos-isp/issues/188)) ([8acca91](https://github.com/HCDestroyer/argos-isp/commit/8acca9191cab2796b9d3c31b21a8f769e9f38073))
* **network:** impedir, detectar y unir routers duplicados ([#192](https://github.com/HCDestroyer/argos-isp/issues/192)) ([59bcbc8](https://github.com/HCDestroyer/argos-isp/commit/59bcbc86a0c5273233717dbf51f97264ca5872c2))


### Correcciones

* **infra:** el script de conexión nunca deja fuera al administrador ([#183](https://github.com/HCDestroyer/argos-isp/issues/183)) ([ca1f619](https://github.com/HCDestroyer/argos-isp/commit/ca1f619168d5fe30b2218927ed0e376ae19f040d))

## [1.3.0](https://github.com/HCDestroyer/argos-isp/compare/v1.2.0...v1.3.0) (2026-10-29)


### Funcionalidades

* **integraciones:** conector Iris, webhooks Argos → Iris y bienvenida al activar la instalación ([#179](https://github.com/HCDestroyer/argos-isp/issues/179)) ([00c46f9](https://github.com/HCDestroyer/argos-isp/commit/00c46f9c1d11082c3f7e9b470f6900abad3c0af8))
* **network:** script de conexión con WireGuard, probar conexión, reconciliar y sincronizar servicio ([#181](https://github.com/HCDestroyer/argos-isp/issues/181)) ([8914141](https://github.com/HCDestroyer/argos-isp/commit/891414157ecce348f71d44f093bfda2e0c3d85cb))
* **web:** observaciones del PM — alta de servicio, caja, modales, campos obligatorios, textos, pools e IPv6 ([#180](https://github.com/HCDestroyer/argos-isp/issues/180)) ([beca227](https://github.com/HCDestroyer/argos-isp/commit/beca227b9b2c84b67ddbbed676303ac508bc07a7))


### Correcciones

* **billing:** observaciones del auditor sobre pendiente de instalación ([#178](https://github.com/HCDestroyer/argos-isp/issues/178)) ([f437d8c](https://github.com/HCDestroyer/argos-isp/commit/f437d8c4fa0080154d80e3e81d102fec143c1df4))
* **portal:** textos para el cliente sin notas internas y campos obligatorios con su motivo ([#177](https://github.com/HCDestroyer/argos-isp/issues/177)) ([d402a6b](https://github.com/HCDestroyer/argos-isp/commit/d402a6b11db5a905422360604f11a37fd2d04e83))

## [1.2.0](https://github.com/HCDestroyer/argos-isp/compare/v1.1.0...v1.2.0) (2026-10-28)


### Funcionalidades

* **infra:** Argos detrás de Nginx Proxy Manager, admin-clave, desinstalar y arreglo de instalar.sh por pipe ([#173](https://github.com/HCDestroyer/argos-isp/issues/173)) ([9563fa8](https://github.com/HCDestroyer/argos-isp/commit/9563fa85772386731fed6fa1372dae1b708bc2e8))
* **inventario:** origen de la orden de Iris (pedidos Iris A3/A4) ([#172](https://github.com/HCDestroyer/argos-isp/issues/172)) ([c89d2c4](https://github.com/HCDestroyer/argos-isp/commit/c89d2c4b12453ad3e48580bda22a2c42ebffff03))
* servicio pendiente de instalación (pedidos Iris A1, A6 y A9) ([#175](https://github.com/HCDestroyer/argos-isp/issues/175)) ([23bc36f](https://github.com/HCDestroyer/argos-isp/commit/23bc36fcbbfcba6ec6fdf124814d205499b603c4))


### Correcciones

* **core:** límite de login por la IP real del cliente detrás del proxy ([#174](https://github.com/HCDestroyer/argos-isp/issues/174)) ([00fae9b](https://github.com/HCDestroyer/argos-isp/commit/00fae9b14c58e9cc24285fa409334e2c650a03ea))

## [1.1.0](https://github.com/HCDestroyer/argos-isp/compare/v1.0.0...v1.1.0) (2026-10-24)


### Funcionalidades

* **core:** catálogo de permisos y roles base en el OpenAPI; Router sin api_ca ([#167](https://github.com/HCDestroyer/argos-isp/issues/167)) ([7c30717](https://github.com/HCDestroyer/argos-isp/commit/7c30717345f88544b29797b4afbecf3a13dd89d3))
* **core:** contratos obligatorios, catálogo de campos personalizados y contacto de routers ([#157](https://github.com/HCDestroyer/argos-isp/issues/157)) ([5f97332](https://github.com/HCDestroyer/argos-isp/commit/5f97332ec2f77438fcc1cd355f09cabe6d1d4bad))
* **core:** Rol.base, alcances de tokens tipados, CA del router oculta y origen externo de clientes y servicios ([#161](https://github.com/HCDestroyer/argos-isp/issues/161)) ([0e8c38e](https://github.com/HCDestroyer/argos-isp/commit/0e8c38e41ce97cde96d5135f6fa910f5160129e7))
* **inventario:** inventario interno completo (productos, bodegas, kardex, comodato, ventas, conteos) ([#165](https://github.com/HCDestroyer/argos-isp/issues/165)) ([1d553c8](https://github.com/HCDestroyer/argos-isp/commit/1d553c80309db9ebd22c2b078de05c4da95f9906))
* **inventario:** pantallas del inventario en el panel y precio de venta del producto ([#169](https://github.com/HCDestroyer/argos-isp/issues/169)) ([a4b9a82](https://github.com/HCDestroyer/argos-isp/commit/a4b9a82d072e2cbbf469a0fcb117de2816b358e1))
* **ledger:** cierre de saldos de apertura, H27, egresos del cajero, canje espejo y pasarela Recurrente ([#160](https://github.com/HCDestroyer/argos-isp/issues/160)) ([f566b70](https://github.com/HCDestroyer/argos-isp/commit/f566b70ef8352983935cfbe299f80eb4dd707956))
* **network:** contacto periódico de los routers (accounting, RouterOS y sondeo) ([#163](https://github.com/HCDestroyer/argos-isp/issues/163)) ([d3c8506](https://github.com/HCDestroyer/argos-isp/commit/d3c8506b8e45d428374b08d1fba7a34a8b8f52f7))
* **notify:** aviso de contracargo a contabilidad y variables de Recurrente en los compose ([#164](https://github.com/HCDestroyer/argos-isp/issues/164)) ([6bda4f1](https://github.com/HCDestroyer/argos-isp/commit/6bda4f161a1b283edae13316ab4561b37d6326f2))
* **notify:** catálogo de eventos y vista previa de plantillas; walled garden de Recurrente ([#159](https://github.com/HCDestroyer/argos-isp/issues/159)) ([16b83ba](https://github.com/HCDestroyer/argos-isp/commit/16b83ba719cc9300a935b60db3a38afe6668edac))
* **web:** plantillas, usuarios/roles/tokens y pantallas pendientes del panel (tareas 8 y 9) ([#166](https://github.com/HCDestroyer/argos-isp/issues/166)) ([fcd2084](https://github.com/HCDestroyer/argos-isp/commit/fcd2084556080a33f661650163ca3e22e92c4c1e))


### Correcciones

* **billing:** H60–H64, disputas de la pasarela y pedidos del panel ([#162](https://github.com/HCDestroyer/argos-isp/issues/162)) ([92770ed](https://github.com/HCDestroyer/argos-isp/commit/92770edb3f943daefe3db5a4088c7a982d3a401c))
* **billing:** regla única de comisión en reembolsos de la pasarela (H72, H73) ([#168](https://github.com/HCDestroyer/argos-isp/issues/168)) ([4734756](https://github.com/HCDestroyer/argos-isp/commit/4734756ef34b18af0f3e0dde427442bcafe53368))
* **notify:** recordatorios solo de deuda cobrable y avisos de los eventos contables, de lealtad y de sorteos ([#158](https://github.com/HCDestroyer/argos-isp/issues/158)) ([e2646cb](https://github.com/HCDestroyer/argos-isp/commit/e2646cbbf6d7c1a7d098ec1b56e8bd0e0f907c12))
* **portal:** facturas castigadas y acreditadas sin saldo en el portal ([#155](https://github.com/HCDestroyer/argos-isp/issues/155)) ([94a45e9](https://github.com/HCDestroyer/argos-isp/commit/94a45e9924df15cd6c2624fd285ff97bfa27a347))

## [1.0.0](https://github.com/HCDestroyer/argos-isp/compare/v0.9.2...v1.0.0) (2026-10-23)


### Integración continua

* comentario de las partes de Playwright en una sola frase ([#151](https://github.com/HCDestroyer/argos-isp/issues/151)) ([574926a](https://github.com/HCDestroyer/argos-isp/commit/574926aa8312a4f4c9874fde05efc791cd3d1e00))

## [0.9.2](https://github.com/HCDestroyer/argos-isp/compare/v0.9.1...v0.9.2) (2026-10-23)


### Funcionalidades

* **fiscal:** fase 6 PR D, libros legales con folio y sus pantallas (auditado) ([#142](https://github.com/HCDestroyer/argos-isp/issues/142)) ([4db64fb](https://github.com/HCDestroyer/argos-isp/commit/4db64fbaacf0fd6ea5a809ad1cf912b49759f079))
* **fiscal:** fase 7 PR A, calendario fiscal, feriados y alertas de vencimiento (auditado) ([#143](https://github.com/HCDestroyer/argos-isp/issues/143)) ([3493836](https://github.com/HCDestroyer/argos-isp/commit/3493836f7e6201d7d4721a1f6610a20243ad7315))
* **fiscal:** fase 7 PR B, declaraciones de IVA y pequeño contribuyente con liquidación obligatoria (auditado) ([#144](https://github.com/HCDestroyer/argos-isp/issues/144)) ([f218b3e](https://github.com/HCDestroyer/argos-isp/commit/f218b3e3aa447f1d0fe85fe615fa13da3c13da72))
* **fiscal:** fase 7 PR C, ISR, ISO, retenciones y anulación del pago de declaraciones (auditado) ([#145](https://github.com/HCDestroyer/argos-isp/issues/145)) ([cf9699c](https://github.com/HCDestroyer/argos-isp/commit/cf9699cda425b26e3fde73afef802d3b0ae4f455))
* **fiscal:** fase 8, tablero fiscal, comparador de regímenes y consejos (auditado) ([#147](https://github.com/HCDestroyer/argos-isp/issues/147)) ([afd9bd8](https://github.com/HCDestroyer/argos-isp/commit/afd9bd846ab66a6869cebeebe41be96f1301e6b0))
* **lealtad:** sorteos completos, contabilidad auditada, panel y portal ([#130](https://github.com/HCDestroyer/argos-isp/issues/130)) ([78edaef](https://github.com/HCDestroyer/argos-isp/commit/78edaef5f9c7c4670a2d1af666b6bdd5fa0d1927))
* **ledger:** fase 6 PR A, bloqueos del libro por tipo, bloqueo duro y excepciones (auditado) ([#128](https://github.com/HCDestroyer/argos-isp/issues/128)) ([461af38](https://github.com/HCDestroyer/argos-isp/commit/461af386e9bc98563e8e4b932272a9c71cc993a8))
* **ledger:** fase 6 PR B, checks de cierre mensual y anual (auditado) ([#137](https://github.com/HCDestroyer/argos-isp/issues/137)) ([d4c05ac](https://github.com/HCDestroyer/argos-isp/commit/d4c05ac3ab3a5b2be7823ed848ef0cdb0335d227))
* **ledger:** fase 6 PR C, cierre anual del ejercicio (auditado) ([#140](https://github.com/HCDestroyer/argos-isp/issues/140)) ([23875bc](https://github.com/HCDestroyer/argos-isp/commit/23875bc9df07d6f6f817f832bb0e8af819d2da09))
* **portal:** meses bonificados en las facturas y el estado de cuenta ([#125](https://github.com/HCDestroyer/argos-isp/issues/125)) ([838201d](https://github.com/HCDestroyer/argos-isp/commit/838201d746806aedaf0a781c6f24de3009923c20))
* **web:** bonificaciones en lugar de facturas de Q0 y cargo único ([#127](https://github.com/HCDestroyer/argos-isp/issues/127)) ([9ae5c49](https://github.com/HCDestroyer/argos-isp/commit/9ae5c4986a3f6ecf91f72668a2224069a8744323))
* **web:** lista de verificación de cierre y procesos detenidos por un bloqueo (fase 6 PR B) ([#138](https://github.com/HCDestroyer/argos-isp/issues/138)) ([a7bad5e](https://github.com/HCDestroyer/argos-isp/commit/a7bad5e03bcd38c8ef4c96f96a4e398ce8923215))
* **web:** pantallas de bloqueos del libro (fase 6 PR A) ([#131](https://github.com/HCDestroyer/argos-isp/issues/131)) ([9a175ea](https://github.com/HCDestroyer/argos-isp/commit/9a175ea30106c35d062717df8946afeb19b3bdbf))
* **web:** pantallas de la fase 5, proveedores, compras, activos fijos y diferidos ([#146](https://github.com/HCDestroyer/argos-isp/issues/146)) ([26321c7](https://github.com/HCDestroyer/argos-isp/commit/26321c7546a01f06cfaffd0bc4a20310e434254b))


### Correcciones

* **billing:** generar, vencer y cortar a mano solo en las empresas del usuario; pruebas estables (auditado) ([#133](https://github.com/HCDestroyer/argos-isp/issues/133)) ([f729fc9](https://github.com/HCDestroyer/argos-isp/commit/f729fc9d3e6355381fbb49fd3c7a6bf4db334720))
* **web:** fecha de Guatemala en los pagos del estado de cuenta de las fixtures ([#136](https://github.com/HCDestroyer/argos-isp/issues/136)) ([28b22bb](https://github.com/HCDestroyer/argos-isp/commit/28b22bb74a89e5fbbae718a529404ed88a69fd45))

## [0.9.1](https://github.com/HCDestroyer/argos-isp/compare/v0.9.0...v0.9.1) (2026-10-19)


### Funcionalidades

* **billing:** decisión B, cerrar diferencia como gasto interno 5.3.05 (auditado) ([104f490](https://github.com/HCDestroyer/argos-isp/commit/104f4905deb2af364f6db905c207570acc52e7f7))
* **billing:** decisiones del PM, sin facturas de Q0 (bonificaciones), cargo único, saldo a favor y adicionales cobrados (auditado) ([#118](https://github.com/HCDestroyer/argos-isp/issues/118)) ([18a33c1](https://github.com/HCDestroyer/argos-isp/commit/18a33c194da935ccea02a009b3446c2b0bad6ce5))
* **core:** adicionales bloqueados con el servicio suspendido y primer periodo del cobrado ([4ec5fb1](https://github.com/HCDestroyer/argos-isp/commit/4ec5fb1d6ce5736c3aa04ec7354a7443962a808b))
* **core:** adicionales bloqueados con el servicio suspendido y primer periodo prorrateado o sin costo ([e163071](https://github.com/HCDestroyer/argos-isp/commit/e1630713bdc9d1408c6438e56f0c3dafefe86104))
* **infra:** prueba de punta a punta final con una versión publicada ([ad94452](https://github.com/HCDestroyer/argos-isp/commit/ad94452432af8e4b48dfe0ef0a21f8bb11650709))
* **portal:** adicionales bloqueados por suspensión en /cuenta ([a8024f7](https://github.com/HCDestroyer/argos-isp/commit/a8024f771d9be496280a7e0092b2161330e7fa39))
* **portal:** anuncios y promociones del portal con su panel, y vista de lealtad ([a9ad99c](https://github.com/HCDestroyer/argos-isp/commit/a9ad99c721f48c09378be33c098ce5ea6fcd60bc))
* **portal:** servicios adicionales y tipo de plan en el portal, con estado bloqueado ([cd5cd66](https://github.com/HCDestroyer/argos-isp/commit/cd5cd6616eb6733d6da90362e9952de73da4edd4))
* **web:** adicionales bloqueados por la suspensión y primer periodo del cobrado ([#123](https://github.com/HCDestroyer/argos-isp/issues/123)) ([d7f5aa6](https://github.com/HCDestroyer/argos-isp/commit/d7f5aa6bc4ba3776a2cc3531b5cae4c5744aeaeb))


### Correcciones

* **core:** la búsqueda de clientes usa el teléfono solo si q tiene forma de teléfono ([51ce999](https://github.com/HCDestroyer/argos-isp/commit/51ce999732118fbb355c5492b45b243da71f1698))
* **notify:** la vigilancia de crons cuenta la corrida de su mismo milisegundo ([d587f04](https://github.com/HCDestroyer/argos-isp/commit/d587f043bb30ecf480f1614e5f2d56032d2054f8))
* **notify:** la vigilancia de crons ve una corrida en el mismo milisegundo y su prueba no depende de la hora ([6df75be](https://github.com/HCDestroyer/argos-isp/commit/6df75be5f2d8e4a6e0f4cb39465f245a5ba63547))

## 0.9.0 (2026-10-19)


### Funcionalidades

* **billing:** anulación de DTE en dos pasos, NCRE y nota por línea, facturas.sustituir ([716b3c5](https://github.com/HCDestroyer/argos-isp/commit/716b3c5556e847e2084e79d326dd81cee10fbdb8))
* **billing:** anular nota con NCRE rechazada y cierre bloqueado por NCRE sin certificar ([927070c](https://github.com/HCDestroyer/argos-isp/commit/927070c2dc9e14157f73640718510decaf654e24))
* **billing:** contabilidad y cobros por empresa (multiempresa) ([743bff7](https://github.com/HCDestroyer/argos-isp/commit/743bff72fa37ea4ff62a34a1f496ff8497df191b))
* **billing:** declarar nulable en ColumnaReporte del OpenAPI ([85437ac](https://github.com/HCDestroyer/argos-isp/commit/85437ac06bc5e0751d170b4b898861c351682145))
* **billing:** factura castigada con estado propio y recuperación de cuentas incobrables (decisión g) ([085359e](https://github.com/HCDestroyer/argos-isp/commit/085359ec52d462c415734885fef882779a65f817))
* **billing:** filtros, resumen y verificado_por_nombre en la cola de comprobantes ([cca1e59](https://github.com/HCDestroyer/argos-isp/commit/cca1e59300d84200f2ccd25ab5838243f09d51a6))
* **billing:** hallazgos H16–H18 de la fase 4 (acreditada, recuperación con IVA, cargo de diferencia) ([98ad12e](https://github.com/HCDestroyer/argos-isp/commit/98ad12e0e83530cfdf7efab451ece0b378ec5585))
* **billing:** importación completa: cargos únicos, facturas sin cargo o saldadas y promesas vigentes ([9196680](https://github.com/HCDestroyer/argos-isp/commit/9196680aaaf02f7c901348c18af99008125376a8))
* **billing:** importación neutral por origen (tanda 2, tarea 4) ([3fc0fe4](https://github.com/HCDestroyer/argos-isp/commit/3fc0fe47ba4e6f9ffa8e11cd27d8cdb49619d662))
* **billing:** notas de crédito internas (tanda 2, tarea 2) ([735bec0](https://github.com/HCDestroyer/argos-isp/commit/735bec0f7442bfc3cc20a89b969fa675a6320595))
* **billing:** pago histórico y reverso del saldo inicial para la importación ([427487c](https://github.com/HCDestroyer/argos-isp/commit/427487c3b000ec7fe5e155d426ed79f216edc957))
* **billing:** reportes con histórico y filtro origen (tanda 2, tarea 3) ([f799896](https://github.com/HCDestroyer/argos-isp/commit/f7998961472c943e0a65073985aff84149a2e298))
* **billing:** tipo estable EvaluacionPromesa para resultado_evaluacion ([115ae92](https://github.com/HCDestroyer/argos-isp/commit/115ae92429c5006cbc0fbe56d20498c934cbbd3a))
* **billing:** url_retorno del pago en línea y 303 de la pasarela falsa ([1356fb7](https://github.com/HCDestroyer/argos-isp/commit/1356fb7d3373ae2662ceb1d19d943e599c5c2812))
* **core:** alcance de usuarios por empresa (multiempresa, paso 3) ([918fa93](https://github.com/HCDestroyer/argos-isp/commit/918fa936d77206095f38c4fb97a1e065b6b23fa1))
* **core:** carga por lotes de registros aaa y comando aaa:repoblar ([fe6001f](https://github.com/HCDestroyer/argos-isp/commit/fe6001fb6ac0a6e93ce5d0e481142687bb442bca))
* **core:** empresa activa por X-Empresa-Id (multiempresa, paso 4) ([6d2d735](https://github.com/HCDestroyer/argos-isp/commit/6d2d73511ff24af846c5eb5dfd56d8e8a40075fe))
* **core:** empresa en la bitácora de acciones (multiempresa) ([098b465](https://github.com/HCDestroyer/argos-isp/commit/098b465cf524d7ed286d8a1553a92375fba5c199))
* **core:** empresa_id en servicios, zonas y routers (multiempresa, paso 2) ([90b77ea](https://github.com/HCDestroyer/argos-isp/commit/90b77ea23269b259f90013964b7b298260250798))
* **core:** empresas (multiempresa, paso 1) ([3b59ec5](https://github.com/HCDestroyer/argos-isp/commit/3b59ec5229357689dc73bd0742c04f29925c9097))
* **core:** integración Horus 1.2.0 (resolver por lotes, código de cliente, cliente.actualizado, token técnico y autologin) ([4f287ef](https://github.com/HCDestroyer/argos-isp/commit/4f287ef39766bebcd34636a88beccfd88a463ca9))
* **core:** límite de intentos de login por IP y por usuario ([ac507f8](https://github.com/HCDestroyer/argos-isp/commit/ac507f88403786121141dae30f0af071ca18394d))
* **core:** localización fiscal, fase 1 (país de la empresa, documento fiscal del cliente y permisos) ([f6bdd26](https://github.com/HCDestroyer/argos-isp/commit/f6bdd263df6dccae03c253bdcd096e94817c3797))
* **core:** OpenAPI estricto en los esquemas del núcleo ([4890fe2](https://github.com/HCDestroyer/argos-isp/commit/4890fe2d6e32de2a2f8899fb1515bdc339db8217))
* **core:** planes temporales y códigos de referido del programa de lealtad ([ed674ae](https://github.com/HCDestroyer/argos-isp/commit/ed674aec1033b81385e8a9ba00469c47f12648d6))
* **core:** plantilla por defecto usa la marca por_defecto de billing ([2ad9641](https://github.com/HCDestroyer/argos-isp/commit/2ad96413d824b330b202f4d38ea6f7bdb2f681f6))
* **core:** servicios adicionales (incluido, cortesía, cobrado) por servicio y por plan ([9f194bc](https://github.com/HCDestroyer/argos-isp/commit/9f194bcb0858c05f710d3b4e76b20b6962b919f8))
* **core:** servicios adicionales (streaming, IPTV) incluidos, de cortesía o cobrados ([e617c1b](https://github.com/HCDestroyer/argos-isp/commit/e617c1b4b5ca9defd9687a4f51f4fa9cac9c786a))
* **core:** sesión del panel deslizante con tope absoluto ([f275ba2](https://github.com/HCDestroyer/argos-isp/commit/f275ba27e210472b52164cd6433d4ff8caef0daf))
* **core:** sesión del panel en cookie HttpOnly con CSRF ([a01ec48](https://github.com/HCDestroyer/argos-isp/commit/a01ec48deb11e5e5dc47bb43a5fa3cecd38c53a0))
* **core:** tipo de actor cliente para las acciones del portal ([e194fed](https://github.com/HCDestroyer/argos-isp/commit/e194fedadbe6ce6395d4ddb7c7c439df2eaad1c2))
* **fiscal:** API de FEL (configuración, credenciales, DTE, certificar, lotes, sustituir) y contratos ([08d55ac](https://github.com/HCDestroyer/argos-isp/commit/08d55ace3c2e269b5ff5c996db85a8b861db7cdb))
* **fiscal:** lecturas FEL para panel, portal y notify (proveedores, filtros e intentos de DTE, NCRE en la nota, sustituciones, diarios) ([3e1c218](https://github.com/HCDestroyer/argos-isp/commit/3e1c218648874f6360482b0571d1c5a986f98c25))
* **fiscal:** localización GT gt-2026.1, parámetros e impuestos con vigencia, régimen, establecimientos y frases (fase 2) ([8b1cb45](https://github.com/HCDestroyer/argos-isp/commit/8b1cb45bc94416255306ed198514662923d2a11b))
* **fiscal:** modos de emisión, ciclo de 2.1.11 y cola FEL con reintentos ([8d41d47](https://github.com/HCDestroyer/argos-isp/commit/8d41d479d7d867ec64ab0c432306fda8a685a14f))
* **fiscal:** ProveedorFel con INFILE y falso, fiscal.dte, configuración y credenciales cifradas ([dd26bb9](https://github.com/HCDestroyer/argos-isp/commit/dd26bb9c36d50822c00728b21f8ddaceae35a63f))
* **fiscal:** valor de parámetros como objeto libre en el OpenAPI y tipos de DTE en la localización (pedidos de A4) ([0a59470](https://github.com/HCDestroyer/argos-isp/commit/0a59470d3ceb4c5d6f0c21b72fa18f0e3a3e8ace))
* **importacion:** --empresa y --excluir-tablas ([f3e9979](https://github.com/HCDestroyer/argos-isp/commit/f3e9979cb0759ce17db9c82279911e5c85a8254e))
* **importacion,notify:** empresa explícita en la importación y avisos de cobro repartido ([ba0831c](https://github.com/HCDestroyer/argos-isp/commit/ba0831cf3fca759a00d0d8d5bed3d9c134eef55d))
* **importacion:** adaptadores de Mikrowisp 6 y SmartISP contra el esquema real ([8423100](https://github.com/HCDestroyer/argos-isp/commit/842310040ac21b6bc91c928b9ea9ed4c6e5718d2))
* **importacion:** importación completa con archivo del origen y cuadre obligatorio ([08e83f3](https://github.com/HCDestroyer/argos-isp/commit/08e83f3a0d4d463e5f1374c320f3934bf0c2f006))
* **importacion:** importador multi-origen con formato canónico y adaptadores mikrowisp, csv y smartisp (tarea 1) ([60594d9](https://github.com/HCDestroyer/argos-isp/commit/60594d920bcae2ae5c4e9c4706061476e7e17903))
* **importacion:** origen neutral de A3 en facturas, pagos y saldos importados ([bc63f48](https://github.com/HCDestroyer/argos-isp/commit/bc63f488c082a7b3b3e14dfff12b692038fc3cc1))
* **importacion:** pagos históricos con RegistrarPagoHistorico de A3 en modo B (tarea 2) ([6fe490a](https://github.com/HCDestroyer/argos-isp/commit/6fe490a33ac6d74891e2e68a098559d3019f538e))
* **infra:** Alertmanager manda las alertas de Prometheus a Telegram ([373025c](https://github.com/HCDestroyer/argos-isp/commit/373025c59403105aa6da5e12929c0122d5615f82))
* **infra:** api-portal para el tráfico del portal y nodo portal remoto ([9002dd3](https://github.com/HCDestroyer/argos-isp/commit/9002dd3cc409c56d9099cb2bca52162972a1e6ed))
* **infra:** compose de producción, instalar.sh y argosisp actualizar/revertir ([bf6c992](https://github.com/HCDestroyer/argos-isp/commit/bf6c9925eb70b8a43cec2091aee1aed239617707))
* **infra:** distribución en arm64 (Raspberry Pi) y FreeRADIUS multi-arquitectura ([f970f19](https://github.com/HCDestroyer/argos-isp/commit/f970f191d1a0635d1c3d6241310463484000fbd0))
* **infra:** ensayo de restauración en un compose limpio con smoke test ([d1b2bdc](https://github.com/HCDestroyer/argos-isp/commit/d1b2bdc77f1adbb524f713475a11700fa4469978))
* **infra:** imágenes de producción con versión, sin gestores de paquetes ni root ([9017f5b](https://github.com/HCDestroyer/argos-isp/commit/9017f5b582586ebfe021ea67d181197e301fe63b))
* **infra:** nodo portal según el contrato nodo-portal 1.0.0 ([fff7fd8](https://github.com/HCDestroyer/argos-isp/commit/fff7fd8314a043729d42b6e2f66c2645f1878151))
* **infra:** pasarela en el compose y proxy que pasa el webhook crudo ([2b74ebd](https://github.com/HCDestroyer/argos-isp/commit/2b74ebd5edf4d0bfae08d58cd7c9411689018a96))
* **infra:** portal por HTTPS con HSTS y /corte por HTTP (tarea 4) ([c2da88a](https://github.com/HCDestroyer/argos-isp/commit/c2da88a44f59b2a9d71de56013c380dad1621fd9))
* **infra:** PORTAL_URL_PUBLICA y PASARELA_RETORNO_ORIGENES en la API (pedido de A5) ([594bad8](https://github.com/HCDestroyer/argos-isp/commit/594bad8acc5e4b675f332318658ef80ef6bf9137))
* **infra:** sesiones-worker con AAA_INTERIM_SEGUNDOS y alerta NasSinAccounting (pedido de A2) ([b648e21](https://github.com/HCDestroyer/argos-isp/commit/b648e21d510c10f24b10a2061bc526c38a6237d8))
* **integraciones:** conector Horus Flow (contrato 1.2.0: A4, A6, A7, A8, A9) ([0e690cd](https://github.com/HCDestroyer/argos-isp/commit/0e690cd11ba3d25653247481059c8cfcf8abbcbc))
* **integraciones:** pedidos de A4 sobre Horus (enlace al panel, estado, datos 360, reintentar_en) ([4a6b7af](https://github.com/HCDestroyer/argos-isp/commit/4a6b7afa9fb4d1f5b4e90125ab5f801636e74886))
* **lealtad:** programa, reglas, movimientos por lotes, consumidor y pasivo (wip) ([4354165](https://github.com/HCDestroyer/argos-isp/commit/4354165db2f847b170d1f706ba134ecf6183ef1a))
* **ledger:** activos fijos con depreciación lineal y diferidos con amortización mensual (fase 5, §10.10) ([8056f18](https://github.com/HCDestroyer/argos-isp/commit/8056f18ee264f4268b780e3f832ed0ca39e0dc34))
* **ledger:** cadena de hash con sellador e integridad del libro (§10.10, fase 2) ([b5d1326](https://github.com/HCDestroyer/argos-isp/commit/b5d1326ae0a153c95cb2ce84d60ef8aee818b765))
* **ledger:** cierre de diferencias, estimación y castigo de cartera (fase 4, §10.9) ([f50177c](https://github.com/HCDestroyer/argos-isp/commit/f50177c19c5bd748bd03e9e02432b75bc8f7d053))
* **ledger:** cobros por liquidar 1.1.10.NN y liquidaciones de proveedores (fase 4, §10.3) ([970fb38](https://github.com/HCDestroyer/argos-isp/commit/970fb3881703736d5b3b437a60b8263fcd79d0de))
* **ledger:** contabilidad fase 5 con H19, H20 y bloqueo por activo (auditada) ([b505333](https://github.com/HCDestroyer/argos-isp/commit/b505333ceae532e3d9cf71877b5ef32cf810634c))
* **ledger:** contrato, eventos y README de la fase 4 (cobros, bancos y cartera) ([e403883](https://github.com/HCDestroyer/argos-isp/commit/e40388310e072e8885382eb7b31c28d4ed38c34c))
* **ledger:** depósito de caja y traslados entre bancos vía 1.1.11 (fase 4, §10.3) ([1c0a771](https://github.com/HCDestroyer/argos-isp/commit/1c0a771085b10e9cbc27070a0c3063eb016f2692))
* **ledger:** depósitos legibles por el cajero de su caja y proveedor_cobro_nombre en Pago (pedidos de A4) ([e1ed3ca](https://github.com/HCDestroyer/argos-isp/commit/e1ed3ca7f3f09a73097fc72799e5ff0849e317d9))
* **ledger:** extractos y conciliación bancaria de solo inserción (fase 4, §10.3) ([b925796](https://github.com/HCDestroyer/argos-isp/commit/b925796a0d1dcedb7a8b155c1f8a61506c61cc31))
* **ledger:** H19 y H20 de la fase 5; un lock por activo; pago a proveedor no precede a su compra ([9114be2](https://github.com/HCDestroyer/argos-isp/commit/9114be2238b175a967e41bf853ffcbc54c1b73df))
* **ledger:** H4 diarios y numeración guardada (§10.7); partida al cerrar el mes y reapertura en orden ([0ec669e](https://github.com/HCDestroyer/argos-isp/commit/0ec669e368e5feb3d0455b5886bda68d5943c2f6))
* **ledger:** integra a3/fase4-bancos (042288d) en la fase 5 ([3988b6a](https://github.com/HCDestroyer/argos-isp/commit/3988b6a22f82bd6de39d68be1704088e235b408d))
* **ledger:** integra a3/fase4-bancos en la fase 5 ([c2786cf](https://github.com/HCDestroyer/argos-isp/commit/c2786cf8612dbc4b6d63a115aa12a072106e44a1))
* **ledger:** integra origin/main (fase 4 completa, pantallas y lealtad) en la fase 5 ([088b1e5](https://github.com/HCDestroyer/argos-isp/commit/088b1e5b2467f248a5ad1ea193e5cd2d0cd07e82))
* **ledger:** proveedores y compras de solo inserción con libro de compras (fase 5, §3.4) ([bacaaf3](https://github.com/HCDestroyer/argos-isp/commit/bacaaf30282385671c482b2219beb794a40e2712))
* **ledger:** retenciones, constancias y pagos a proveedores con su auxiliar y antigüedad (fase 5, §3.4, §3.5) ([aa8d6d3](https://github.com/HCDestroyer/argos-isp/commit/aa8d6d3d8d94baecd9a2279f93642bffaf8184a9))
* **ledger:** revertir asiento por endpoint (tanda 2, tarea 1) ([e184d8c](https://github.com/HCDestroyer/argos-isp/commit/e184d8c9613c5f120ac4b90df56a44b8a5c0bc21))
* **monitoreo:** GET /api/v1/version con la versión instalada y sus cambios ([852aadf](https://github.com/HCDestroyer/argos-isp/commit/852aadfce1c87226e7da638b2be581aabf108c14))
* **network:** aaa:verificar-router, lista previa a migrar un router al nuevo RADIUS ([2da0f06](https://github.com/HCDestroyer/argos-isp/commit/2da0f0632c507c5028210a1f8d7e1bc90252a777))
* **network:** cierre automático de sesiones colgadas sin_interim (semana 3, tanda 2, tarea 4) ([fe271ab](https://github.com/HCDestroyer/argos-isp/commit/fe271ab9736bd4998b2c3b79e1e874a120f319d6))
* **network:** conexión del router para la API REST de RouterOS ([b13daca](https://github.com/HCDestroyer/argos-isp/commit/b13daca50e619566a10dcf80e4c56c6d42b03991))
* **network:** conexión y red del router desde sus columnas en el cliente RouterOS ([09a2fc5](https://github.com/HCDestroyer/argos-isp/commit/09a2fc5535c6990ef2a1b0ba81d4f9e9e9cb03f9))
* **network:** desde/hasta en GET /sesiones y GET /routers/:id/resumen-sesiones (semana 3, tanda 2, tarea 2) ([a07d8b8](https://github.com/HCDestroyer/argos-isp/commit/a07d8b8b3116b9d135aa6b65ca1c0ceab98718c1))
* **network:** fecha de migración del router al nuevo aaa, routers.marcar_migrado (semana 3, tanda 2, tarea 3) ([168bc59](https://github.com/HCDestroyer/argos-isp/commit/168bc59eb20e22af352dcfc52c7deb32503368ce))
* **network:** GET /red/eventos, lectura paginada de audit.red (semana 3, tanda 2, tarea 1) ([f258245](https://github.com/HCDestroyer/argos-isp/commit/f258245b77e45e4942e64cf6844719aea748d252))
* **network:** tipo de plan (residencial, empresarial, dedicado) con advertencias ([332c19f](https://github.com/HCDestroyer/argos-isp/commit/332c19f86d01274dc88719e0029ccb68446668b7))
* **network:** vista previa del rate-limit de un plan ([fe8a331](https://github.com/HCDestroyer/argos-isp/commit/fe8a3319c93b96bc42e750b8d16fe52a8e2904fa))
* **notify:** avisos de lealtad fase 1 y vigilancia de sus crons diarios ([c01ab30](https://github.com/HCDestroyer/argos-isp/commit/c01ab30f082605b6f89d1b9ca73a5e68f595d9ca))
* **notify:** avisos fiscales al equipo y a contabilidad ([cee5b66](https://github.com/HCDestroyer/argos-isp/commit/cee5b666b446b7a7531560ab55dabe8611e5806c))
* **notify:** configurar y probar canales desde el panel; resolución por empresa e interruptores ([3d2e61d](https://github.com/HCDestroyer/argos-isp/commit/3d2e61da102ee94c0a93c83223099cb66015e34a))
* **notify:** marca, remitente y bot de Telegram por empresa ([ddbf479](https://github.com/HCDestroyer/argos-isp/commit/ddbf479410fff32f4cf5e90607ec636ce31a8d0f))
* **notify:** mensaje directo, empresa desde core.empresa y alertas de velocidad aparte ([6ed77e6](https://github.com/HCDestroyer/argos-isp/commit/6ed77e6fd330bbe174e91ac00e191c049bc0e4f6))
* **notify:** modelo de configuración de canales global y por empresa ([34d0954](https://github.com/HCDestroyer/argos-isp/commit/34d0954aacdf64114737db29ccfc6d9010beb8b6))
* **notify:** número y autorización de la factura desde fiscal.dte ([b3f3bc6](https://github.com/HCDestroyer/argos-isp/commit/b3f3bc6b575edef3ee9ad05c7547855295481341))
* **notify:** sembrar la configuración desde el entorno y recargarla por evento en el worker ([fcd6740](https://github.com/HCDestroyer/argos-isp/commit/fcd67409cbf3ebcbd7bfdc1901f2b9f05397be70))
* **notify:** tipo de aviso lealtad con interruptor por empresa ([a404370](https://github.com/HCDestroyer/argos-isp/commit/a40437076e508d8a50cd26c0863048272f080221))
* **operacion:** exportar secrets PPPoE de emergencia de un router a .rsc (tarea 3) ([6efb48b](https://github.com/HCDestroyer/argos-isp/commit/6efb48b519aa77047374572f7606cf8db53e4b11))
* **portal:** /cuenta por empresa, Telegram por bot y errores multiempresa en pantalla ([c7c5acb](https://github.com/HCDestroyer/argos-isp/commit/c7c5acb3c08598bfe0a7ccc8bd919c60549b2d9a))
* **portal:** actor cliente en las acciones del portal autenticado ([f7b2c50](https://github.com/HCDestroyer/argos-isp/commit/f7b2c5068b6a66eb449ae0493138dda1fff6c6a1))
* **portal:** anular los códigos de Telegram al desvincular desde el portal ([6f8ddea](https://github.com/HCDestroyer/argos-isp/commit/6f8ddea3051f927054612bad11204286811b9f5e))
* **portal:** código de acceso por EnviarMensajeDirecto de notify ([fbcf74c](https://github.com/HCDestroyer/argos-isp/commit/fbcf74c2276e7eec195254cea5014de6e8e94be4))
* **portal:** estados con icono, texto y color ([7331065](https://github.com/HCDestroyer/argos-isp/commit/7331065e0bcfbd587bdecf35630b83f7a12d5146))
* **portal:** facturas con su DTE, XML certificado y notas de crédito (FEL) ([e703d61](https://github.com/HCDestroyer/argos-isp/commit/e703d6155aeee59a4a53d9dfd24ef02d274c8997))
* **portal:** facturas FEL, XML, sustituidas y notas de crédito en /cuenta ([2f8baea](https://github.com/HCDestroyer/argos-isp/commit/2f8baea633772f9a48aa3623d518cf97abdd600e))
* **portal:** favicon y logo de ArgosIsp en la página de error ([0da26bc](https://github.com/HCDestroyer/argos-isp/commit/0da26bc0472971c415afb3b5df776a735485a22c))
* **portal:** identidad "vidrio y luz" con aura, materiales y marca ([92b6f03](https://github.com/HCDestroyer/argos-isp/commit/92b6f03bee44d0f101940b6a4a81edb76bab1a97))
* **portal:** inicio del cliente móvil con accesos rápidos y barra inferior ([30c007c](https://github.com/HCDestroyer/argos-isp/commit/30c007c02826161ea64303c4a08515e466bb460e))
* **portal:** manifiesto PWA para agregar el portal a la pantalla de inicio ([13c505f](https://github.com/HCDestroyer/argos-isp/commit/13c505fa1c306dedc00c8bcfba50454c4db51a70))
* **portal:** marca de la empresa de cada servicio en el portal ([bfbf916](https://github.com/HCDestroyer/argos-isp/commit/bfbf916b706aeeef6060790ea72f255a45f5c052))
* **portal:** marca de la empresa de cada servicio en la API del portal ([8f8e8ad](https://github.com/HCDestroyer/argos-isp/commit/8f8e8ad0ad7250e5fe9b7bbe03765865b6c5a4c5))
* **portal:** multiempresa en el api del portal (cuentas, comprobante, pago en línea, cuenta y Telegram por empresa) ([bd11d65](https://github.com/HCDestroyer/argos-isp/commit/bd11d651fbcef69502ef214c2186812bb3b5c9c1))
* **portal:** nodo portal remoto con token y la IP real del cliente ([dc0ec9d](https://github.com/HCDestroyer/argos-isp/commit/dc0ec9d15267f217d39b14cbb4a51ec28850bf33))
* **portal:** PDF de la nota de crédito (NCRE) y plantillas de fábrica ([7078281](https://github.com/HCDestroyer/argos-isp/commit/707828158ae536a598e71987d1f1b382de818c3e))
* **portal:** pedido a A3 del PDF de la NCRE y sustitución resuelta ([6bd1002](https://github.com/HCDestroyer/argos-isp/commit/6bd100260caa36c32e3e832fe55c2a6c4ffee744))
* **portal:** retorno de la pasarela a /corte con el estado del proveedor ([6b22a6e](https://github.com/HCDestroyer/argos-isp/commit/6b22a6e66b3c9944c020ecfd74cdf670b4116337))
* **portal:** seguridad portal, PDF y multipart declarados en el OpenAPI ([15a586a](https://github.com/HCDestroyer/argos-isp/commit/15a586aa260bf0b359ed5263c9d4da6b80a6e88a))
* **shared:** gancho antes de validar en el despachador de rutas ([373c2b2](https://github.com/HCDestroyer/argos-isp/commit/373c2b271d122ad631e9817e59c8c2a0e1ed1623))
* **shared:** huella de Idempotency-Key con el hash de los archivos multipart ([74affed](https://github.com/HCDestroyer/argos-isp/commit/74affed2ba0d2bca34b0d53c7aa682e8354a6e4d))
* **shared:** Idempotency-Key acotada por sesión o IP en rutas públicas ([a1fc5d3](https://github.com/HCDestroyer/argos-isp/commit/a1fc5d3a6fb3f6aa9cd211a5571da13bf346beec))
* **shared:** redirecciones 303 declaradas en el despachador de rutas ([1bc9f74](https://github.com/HCDestroyer/argos-isp/commit/1bc9f746766d6f4da60bb7e91ac0512db47399ee))
* **web:** ACL por pantalla y checklist de seguridad (semana 3, tarea 3) ([b334551](https://github.com/HCDestroyer/argos-isp/commit/b33455148865022eedff2f616a6be0f9d3910afb))
* **web:** adoptar vista previa de planes, conexión del router, bancos del libro y filtros de comprobantes (semana 3b, tarea 1) ([8252d62](https://github.com/HCDestroyer/argos-isp/commit/8252d6286be9a4b9f43a0f63ae197bf2f9d292b2))
* **web:** alta de caja por empresa ([de98f3a](https://github.com/HCDestroyer/argos-isp/commit/de98f3a06d73cbffed2d12aa1d21fd1afeb8d1d9))
* **web:** balance de saldos y estado de resultados por empresa ([d14b482](https://github.com/HCDestroyer/argos-isp/commit/d14b482d1a2822327a8240a9f8ef2eab4f8bc05c))
* **web:** cobro repartido por empresa con recibo y caja no abierta ([7c8b2cb](https://github.com/HCDestroyer/argos-isp/commit/7c8b2cb62b4597fe8756d150ed52235582a61630))
* **web:** cobros por liquidar sin desbordar a 390 px ([90c62b5](https://github.com/HCDestroyer/argos-isp/commit/90c62b5957567c6597e4e191eb842ae116d3f3a9))
* **web:** cobros por liquidar, depósitos, conciliación bancaria y cartera (fase 4) ([b5414cf](https://github.com/HCDestroyer/argos-isp/commit/b5414cfa76592cfeba0cddf7a4c7528ebce84cc9))
* **web:** Configuración → Fiscal (país, régimen, establecimientos, frases, parámetros e impuestos) ([4a4b185](https://github.com/HCDestroyer/argos-isp/commit/4a4b185069dc18c63454b3a15b4603cecdb1fd28))
* **web:** configuración de notificaciones global y por empresa ([745d77e](https://github.com/HCDestroyer/argos-isp/commit/745d77ece19776a90d999ea4bf0d6c3cc5c9eaf7))
* **web:** consolidado con "Todas" en todas las listas y reportes por empresa ([c287f8f](https://github.com/HCDestroyer/argos-isp/commit/c287f8f00af41e944ef47d543a4e826d6ea33e71))
* **web:** datos fiscales del cliente (tipo de documento, NIT con verificador, CUI) ([523f506](https://github.com/HCDestroyer/argos-isp/commit/523f5069cfc17a57bebc3435a3ac096993ca2656))
* **web:** diarios, catálogo FEL, intentos de DTE y plantilla de la nota ([47b413e](https://github.com/HCDestroyer/argos-isp/commit/47b413e5f197b25dfe5d39bef59902385f8030d7))
* **web:** empresa en la bitácora ([1e7db6d](https://github.com/HCDestroyer/argos-isp/commit/1e7db6db594226cdf7bc2088da00798f25247b02))
* **web:** enlace del cliente subrayado en la ficha del pago (axe link-in-text-block) ([1cd7b13](https://github.com/HCDestroyer/argos-isp/commit/1cd7b137249324ad74280f4b7fc741ce2eb75a91))
* **web:** estado de Horus antes del clic, pausa con reintentar_en y tipos de la consulta 360 ([e7aa07e](https://github.com/HCDestroyer/argos-isp/commit/e7aa07e723514cdc4bdeadcafd2b06818580a83e))
* **web:** estados con icono, texto y color según la identidad ([0cbf179](https://github.com/HCDestroyer/argos-isp/commit/0cbf179f264002c24a46232401e0b8574d3ef7cd))
* **web:** fase 4 final de A3: acreditada, cargo interno, depósitos del turno y proveedor del pago ([c2b1e24](https://github.com/HCDestroyer/argos-isp/commit/c2b1e241bf83b451d8532cb989b791ac62a37ca7))
* **web:** fase 4 tras la revisión: reatribuir llegada, corte editable, solo contracargos, castigada ([2cc4a61](https://github.com/HCDestroyer/argos-isp/commit/2cc4a619e2f4af98012f72c7ec3522af79dc0928))
* **web:** FEL en el panel e integridad del libro ([00e3708](https://github.com/HCDestroyer/argos-isp/commit/00e370869787c141e2f18de60362109f23fa0837))
* **web:** fixtures con empresa_id y estado de cuenta por empresa ([6e6a06c](https://github.com/HCDestroyer/argos-isp/commit/6e6a06ce36f26e68f58cae4dc3ab86bf7d66795d))
* **web:** gráficas con la paleta de la identidad y frase de hallazgo ([bf716ad](https://github.com/HCDestroyer/argos-isp/commit/bf716adea244699c9c0ef5c73a3115676061c08a))
* **web:** lealtad fase 1: programa, reglas, puntos del cliente, ajustes, referidos y reporte ([d557268](https://github.com/HCDestroyer/argos-isp/commit/d5572682ac87cabaa4d88db8ab619b79ffc46f43))
* **web:** lealtad: porcentaje legible y pedidos en a4.md ([ed6e59b](https://github.com/HCDestroyer/argos-isp/commit/ed6e59bdd5175f88e55c4378008b98ef4440f3e9))
* **web:** lista y detalle de notas de crédito (semana 3, tanda 3, tarea 3) ([92c0f14](https://github.com/HCDestroyer/argos-isp/commit/92c0f144b1b9abdbfea248cd33de0bbffc316714))
* **web:** luz solo en señales, números que ruedan y una acción primaria con halo ([4d18462](https://github.com/HCDestroyer/argos-isp/commit/4d18462e03ce30f398783ebab6c3b44c86c81209))
* **web:** menú lateral resumido en grupos, barra compacta y buscador Ctrl+K ([c174d1a](https://github.com/HCDestroyer/argos-isp/commit/c174d1a69e50d31c694399daa4aff1ea27fb368b))
* **web:** migración con la API de A2, reverso de asiento y nota de crédito (semana 3b, tarea 6) ([6945505](https://github.com/HCDestroyer/argos-isp/commit/694550572e17117053a38354b84a4643a570ed6b))
* **web:** multiempresa en el panel (selector, empresas, usuarios, servicio, cliente y cobro) ([b6228aa](https://github.com/HCDestroyer/argos-isp/commit/b6228aaabd1109bc37d00927c6295c1c3d156e87))
* **web:** origen importado visible en ficha, estado de cuenta y pagos (semana 3b, tarea 4) ([88c36de](https://github.com/HCDestroyer/argos-isp/commit/88c36decbe889621ab05099326a44812d8bda5a5))
* **web:** pantalla de migracion de router para el piloto (semana 3, tarea 4) ([7754d8a](https://github.com/HCDestroyer/argos-isp/commit/7754d8a5b347c7e565193e96919b600ca252a594))
* **web:** pantallas de la integración con Horus (contrato 1.2.0) ([67637f3](https://github.com/HCDestroyer/argos-isp/commit/67637f383819a057203c8df3dad15780d65c16fc))
* **web:** pantallas de servicios adicionales y etiqueta de tipo de plan ([71bad0a](https://github.com/HCDestroyer/argos-isp/commit/71bad0aab78bd274c327f2590d58e3f0ce1d67a5))
* **web:** pedidos de la fase 4 en a4.md y axe en las pantallas de bancos ([685cff1](https://github.com/HCDestroyer/argos-isp/commit/685cff103cd9cbcd1c1fc1b0d653ec35e0cd5018))
* **web:** promesas con Schema&lt;'EvaluacionPromesa'&gt; (semana 3b, tarea 2) ([cc91e6d](https://github.com/HCDestroyer/argos-isp/commit/cc91e6dca5bcde7ad53332f940974ff34877efc4))
* **web:** reportes con origen, columnas agregadas y notas de crédito (semana 3, tanda 3, tarea 2) ([6202e91](https://github.com/HCDestroyer/argos-isp/commit/6202e9114f518f95be3546202ea5825e4b4e8ff3))
* **web:** servicios adicionales y tipo de plan ([0559a86](https://github.com/HCDestroyer/argos-isp/commit/0559a86afedc59dcdd852cef24fa5e2ecc1ed989))
* **web:** sesión del panel en cookie HttpOnly con CSRF (semana 3b, tarea 5) ([95e140b](https://github.com/HCDestroyer/argos-isp/commit/95e140bd31774faaf0f2c0249020f6bb1949bbef))
* **web:** sesión deslizante con ventana de bloqueo (semana 3, tanda 3, tarea 1) ([d0f101b](https://github.com/HCDestroyer/argos-isp/commit/d0f101bcc7f7a40ba39c35dee9585398ca1dbbd1))
* **web:** tema "vidrio y luz" con aura, materiales y marca de ArgosIsp ([6aa498d](https://github.com/HCDestroyer/argos-isp/commit/6aa498d55592d96b587e2690bffe6d458ecf5639))
* **web:** versión instalada en el panel ([3c8d781](https://github.com/HCDestroyer/argos-isp/commit/3c8d78196c9411cab4e8b8de4a52528e60e17dc7))
* **web:** versión instalada y "Qué cambió" en el menú de usuario ([61dfe9d](https://github.com/HCDestroyer/argos-isp/commit/61dfe9d49449a7f937994398844c894a4d44efb6))
* **web:** vista previa del cambio de modo del router (semana 3, tarea 1) ([f3ca176](https://github.com/HCDestroyer/argos-isp/commit/f3ca17635fb22ec56a7f7286f91f105580293578))


### Correcciones

* **billing:** acreditada solo para el aviso sin DTE vivo (con DTE, la NCRE no le quita la venta) ([8262ccb](https://github.com/HCDestroyer/argos-isp/commit/8262ccba9772792039a9063b2a171d6d4716c62b))
* **billing:** castigada no se anula ni se sustituye; neto FEL sin notas anuladas; histórico recupera castigos ([842c2b1](https://github.com/HCDestroyer/argos-isp/commit/842c2b1e6788b66a8801ca3d17d13323cb136e1e))
* **billing:** H1 la nota de crédito reparte sobre el restante y la última toma el resto exacto ([eec973f](https://github.com/HCDestroyer/argos-isp/commit/eec973f941f4eb976db4369b778cc480aefdceb7))
* **billing:** H2 anular un pago de terceros reaplica anticipos de cada dueño ([e400e73](https://github.com/HCDestroyer/argos-isp/commit/e400e738235d06554cf4911bc01173747dfa39e2))
* **billing:** usuarioDelActor en columnas de usuario (pedido de A1) ([efbbb79](https://github.com/HCDestroyer/argos-isp/commit/efbbb79551de400c2bd483c58a01c3aa4ca527e6))
* **core:** cookie del panel hasta el tope y Retry-After expuesto por CORS ([b51a102](https://github.com/HCDestroyer/argos-isp/commit/b51a10294c7c8777b1c65d588dbd2c3f44948ecf))
* **core:** Idempotency-Key anónima por cliente detrás de un nodo portal y correcciones de validadores ([ec7d128](https://github.com/HCDestroyer/argos-isp/commit/ec7d12806a4b98c62551a0e481b7e10c573ad0bc))
* **core:** reclasificar el documento fiscal al editar el NIT/CUI del cliente ([8016e1a](https://github.com/HCDestroyer/argos-isp/commit/8016e1a322e8cbae97379090fff10cb6f50939f2))
* **core:** usuarioDelActor en las columnas de usuario del núcleo ([cfd72a4](https://github.com/HCDestroyer/argos-isp/commit/cfd72a453ff0791c9ebd22b08a4496e2b335b562))
* **fiscal:** al rechazarse la anulación del DTE se aplican los anticipos del cliente (H6) ([eb38e32](https://github.com/HCDestroyer/argos-isp/commit/eb38e322a9a34595560adfeabb56cf7bfd1b8c0a))
* **fiscal:** anulación recuperable, NDEB anula la mora, avisos al desactivar y mora aviso (H6–H9) ([a5c6bae](https://github.com/HCDestroyer/argos-isp/commit/a5c6bae684b8c587e36ff5954a9310d452086ed4))
* **fiscal:** DTE del aviso por el neto de sus notas internas (H5) ([24f6c4d](https://github.com/HCDestroyer/argos-isp/commit/24f6c4d3379df2c9395f46881f05bbfd052f6cf8))
* **fiscal:** todo DTE de factura o mora por el neto de sus notas internas (H11); cierre de H5 y notas anuladas con la acción real ([ae9e4bd](https://github.com/HCDestroyer/argos-isp/commit/ae9e4bd62047a3ecaba8c882c7c5204d84c3fa59))
* **importacion:** montos ilegibles o ambiguos se reportan, nunca entran como 0 ([1bd0d70](https://github.com/HCDestroyer/argos-isp/commit/1bd0d70be3570713ac4ee2748ceeef890a31efcb))
* **infra:** argosisp ignora contenedores detenidos de la corrida anterior al esperar salud ([b4d4bd6](https://github.com/HCDestroyer/argos-isp/commit/b4d4bd6e6a6896551b19b994661d8124af4e35d1))
* **infra:** argosisp no toma por falla la salud vieja de un contenedor detenido ([b90c161](https://github.com/HCDestroyer/argos-isp/commit/b90c161ef2d2e04cd791795cb9daff5fb0d6dcd4))
* **infra:** instalar.sh no pisa VERSION al leer /etc/os-release ([69e7de9](https://github.com/HCDestroyer/argos-isp/commit/69e7de93882e2e396131c152678602ecd2558d29))
* **infra:** la prueba del proxy del portal espera al eco y a Caddy listos ([dd0e59d](https://github.com/HCDestroyer/argos-isp/commit/dd0e59d90e8035416c4147f18a2951ef19f6fd34))
* **infra:** prometheus espera a alertmanager en la prueba de alertas ([f38679d](https://github.com/HCDestroyer/argos-isp/commit/f38679dd3cba488f35610b9c3ea20affe1151d42))
* **infra:** Prometheus reenvía alertas a los 15 s, no al minuto ([278a40a](https://github.com/HCDestroyer/argos-isp/commit/278a40aa873781ac8f7dc9974f272e249e6de8ce))
* **infra:** prueba del proxy del webhook sin carrera de la limpieza de Caddy ([454f3ef](https://github.com/HCDestroyer/argos-isp/commit/454f3ef71673ec9e9e1c774a9c271ffcd838ba88))
* **integraciones:** contrato Horus 1.7.0 — canje idempotente, enlace anulado, servicio.config_cambiada y reglas del autologin ([6a2f18b](https://github.com/HCDestroyer/argos-isp/commit/6a2f18be41cd95829de8aee1d44b5d938b727f93))
* **integraciones:** Horus validada de extremo a extremo — contrato 1.7.0 ([9aa5587](https://github.com/HCDestroyer/argos-isp/commit/9aa5587affd687215d298c5cafe109a495646c9e))
* **integraciones:** webhooks a Horus con el reloj de la base; reintentar_en en Problem; meta.omitted como lista ([2d2a61d](https://github.com/HCDestroyer/argos-isp/commit/2d2a61d1697c6c6d41e466c86654b3cec07f8b4e))
* **lealtad:** lote bloqueado en el trigger de consumos (H15), vencimiento por empresa y pruebas con afirmarLibro ([6f5f8b2](https://github.com/HCDestroyer/argos-isp/commit/6f5f8b235bf1d593217514e301f6accc1e341315))
* **ledger:** H10 la cadena de hash detecta un asiento insertado en un mes cerrado; rango por sello en /libro/integridad ([1ac93f5](https://github.com/HCDestroyer/argos-isp/commit/1ac93f5d0732bcb028610555093a15a5c6eb3698))
* **ledger:** H3 turno de caja cerrado inmutable; aplicaciones solo inserción; TRUNCATE rechazado ([f5d28bb](https://github.com/HCDestroyer/argos-isp/commit/f5d28bbe511258239830c801efa73989486d7d4e))
* **ledger:** hallazgos H12–H14 y decisiones del líder sobre la fase 4 (desvíos a, c y f) ([49519ff](https://github.com/HCDestroyer/argos-isp/commit/49519ff8c0a0c39314d15379488198d930f791fe))
* **ledger:** llegada reatribuida en verde con el auditor; la bajada de la migración no recrea el UNIQUE ([55db972](https://github.com/HCDestroyer/argos-isp/commit/55db972f8b4eea2804ab56f801d2e2557d3e07e8))
* **ledger:** nombre de conteo del sellador sin falso positivo de dinero ([f9760ec](https://github.com/HCDestroyer/argos-isp/commit/f9760ec89928947d1a9b39c890b471dab5c1f467))
* **ledger:** porcentaje de la estimación como texto (ledger solo guarda dinero en numeric(14,2)) ([e84ff17](https://github.com/HCDestroyer/argos-isp/commit/e84ff170cdd76f6b8585bc38dad5e63adfcccec3))
* **portal:** empresa de la factura con coalesce(f.empresa_id, s.empresa_id, 1) ([205c4f3](https://github.com/HCDestroyer/argos-isp/commit/205c4f3e49122788521fe2ba2be5bee3452be2b1))
* **portal:** leer los flujos del PDF por /Length en las pruebas ([8e96e0e](https://github.com/HCDestroyer/argos-isp/commit/8e96e0e120c93b277d0bc29da6ad527b3276f89b))
* **portal:** revisión de seguridad del portal (tarea 3) ([149427a](https://github.com/HCDestroyer/argos-isp/commit/149427a3fb1ff63e16f61187f08f250df904a6fe))
* **portal:** robustez para el piloto: API caída, IP sin identificar y varios servicios (tarea 2) ([b22339a](https://github.com/HCDestroyer/argos-isp/commit/b22339a454053af1b79fc88c9e7becc4953c9cad))
* **shared:** .meta() de VineJS ya no vuelve nullable un campo obligatorio ([958f7ea](https://github.com/HCDestroyer/argos-isp/commit/958f7ead9c462fdf3c6b0496c6cde7553482d934))
* **shared:** Idempotency-Key anónima detrás de un nodo portal usa la IP del cliente ([fd31d2d](https://github.com/HCDestroyer/argos-isp/commit/fd31d2d71cc30cbf1e1e8894d509b37b617bf63f))
* **web:** capturas 06 y 07 verificadas; historial del servicio sin lecturas del portal (semana 3, tarea 2) ([a24ea85](https://github.com/HCDestroyer/argos-isp/commit/a24ea854978a7d5221a573f87d547303e4ea13c2))
* **web:** el esperado provisional de /caja resta los egresos en efectivo del turno (semana 3b, tarea 3) ([eca810e](https://github.com/HCDestroyer/argos-isp/commit/eca810e613302a046c713001a935ce1cb07b3250))
* **web:** el login no se vuelve a montar a media carga al salir ([871d8a8](https://github.com/HCDestroyer/argos-isp/commit/871d8a8a3dabdae2ab9407d22ddebc49b2f54eeb))
* **web:** quitar clave repetida promesas.importar en la bitácora ([37578d1](https://github.com/HCDestroyer/argos-isp/commit/37578d19fbb337e603d6f6dc9d4ca1510530990f))
* **web:** texto de bitácora para cajas.crear ([5005d86](https://github.com/HCDestroyer/argos-isp/commit/5005d865fc0001d5a3f9fdf7f3fe2d6424b8e42b))
* **web:** texto de bitácora para empresas.cambiar_pais ([918de1e](https://github.com/HCDestroyer/argos-isp/commit/918de1e473e7e34c27bda808547dad255cccd86f))
* **web:** texto de bitácora para notificaciones.telegram_desvincular ([2097d83](https://github.com/HCDestroyer/argos-isp/commit/2097d83d09932e7b0d8f797622a1bbdd52c49ad0))
* **web:** texto de bitácora para promesas.importar ([33db257](https://github.com/HCDestroyer/argos-isp/commit/33db257bd71f480d40584fdec115c70065851fb5))
* **web:** textos de bitácora de la integración Horus; cliente.actualizado en el catálogo ([550843a](https://github.com/HCDestroyer/argos-isp/commit/550843af1ebf0c7cda71eff9815f090fb017e57a))
* **web:** textos de bitácora de las acciones horus.* (renombre de integraciones.*); quitar dump.rdb ([83f5663](https://github.com/HCDestroyer/argos-isp/commit/83f5663074eb7f7645679ac86efae55861a2f93f))
* **web:** textos de bitácora de nodos_portal.crear y revocar ([83e8050](https://github.com/HCDestroyer/argos-isp/commit/83e805099c515ccda5dd41b5fec322fd2ee27d9a))
* **web:** textos de bitácora fiscales y establecimientos consolidables ([312d270](https://github.com/HCDestroyer/argos-isp/commit/312d270e8becad2a0f33e6c3739a5c7dfca8940c))
* **web:** textos de bitácora y rutas consolidables de adicionales ([f0dba64](https://github.com/HCDestroyer/argos-isp/commit/f0dba64cd9f915cac3b8f802cdce6cbed7a7e8d0))
* **web:** textos de las acciones nuevas de notify y prueba que solo lee nombres de acción ([e0de8a4](https://github.com/HCDestroyer/argos-isp/commit/e0de8a41f94ed4a2b391e444f75bbca0bbb209fa))
* **web:** textos de pagos.registrar_historico y facturas.anular_saldo_inicial ([b749b7e](https://github.com/HCDestroyer/argos-isp/commit/b749b7e342d232f06260a0c4e49be5e53240c0a6))

## Cambios

Todas las versiones publicadas de ArgosIsp. Este archivo lo genera release-please a partir de los
commits (Conventional Commits) al publicar cada versión; no se edita a mano.
