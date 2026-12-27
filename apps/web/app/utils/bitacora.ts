import type { Schema } from '@argosisp/contracts'

type Accion = Schema<'AccionAuditoria'>

/**
 * Texto legible de cada acción de dominio (`DomainAction.nombre`). Las que no estén aquí se
 * muestran con su nombre técnico, para no esconder nada que la API registre.
 */
const ETIQUETAS_ACCION: Record<string, string> = {
    'auth.login': 'Inicio de sesión',
    'auth.logout': 'Cierre de sesión',
    'clientes.crear': 'Cliente creado',
    'clientes.editar': 'Datos del cliente editados',
    'zonas.crear': 'Zona creada',
    'zonas.editar': 'Zona editada',
    'zonas.eliminar': 'Zona eliminada (nunca se usó)',
    'servicios.crear': 'Servicio creado',
    'servicios.editar': 'Servicio editado',
    'servicios.cambiar_estado': 'Estado del servicio cambiado',
    'servicios.suspender': 'Servicio suspendido',
    'servicios.reactivar': 'Servicio reactivado',
    'servicios.limitar': 'Velocidad limitada',
    'servicios.quitar_limite': 'Límite de velocidad quitado',
    'servicios.retirar': 'Servicio retirado',
    'servicios.eliminar': 'Servicio eliminado (sin historial)',
    'servicios.fijar_clave_importada': 'Clave PPPoE importada desde el router',
    'servicios.activar_instalacion': 'Instalación activada',
    'servicios.sincronizar_router': 'Servicio sincronizado con el router',
    'servicios.desconectar': 'Sesión PPPoE desconectada',
    'servicios.ver_credenciales': 'Credenciales PPPoE consultadas',
    'servicios.cambiar_empresa': 'Servicio pasado a otra empresa',
    'servicios.evaluar_estado': 'Estado del servicio evaluado',
    'servicios.corte': 'Corte automático ejecutado',
    'servicios.programar_plan_temporal': 'Plan temporal programado',
    'servicios.iniciar_plan_temporal': 'Plan temporal iniciado',
    'servicios.terminar_plan_temporal': 'Plan temporal terminado',
    'servicios.cancelar_plan_temporal': 'Plan temporal cancelado',
    // Decisiones del PM 17–31 (A1, 21 nov): promociones de velocidad, ajustes, código, contraseña, IP, fallas.
    'promociones_velocidad.crear': 'Promoción de velocidad creada',
    'promociones_velocidad.asignar': 'Promoción de velocidad asignada a servicios',
    'promociones_velocidad.quitar': 'Promoción de velocidad quitada del servicio',
    'promociones_velocidad.cancelar': 'Promoción de velocidad cancelada',
    'promociones_velocidad.abrir_tramo': 'Velocidad de promoción aplicada',
    'promociones_velocidad.cerrar_tramo': 'Velocidad de promoción terminada',
    'ajustes_operacion.editar': 'Ajustes de operación cambiados',
    'servicios.generar_codigo_identificacion': 'Código para identificarse en el portal generado',
    'servicios.canjear_codigo_identificacion': 'Código para identificarse en el portal usado',
    'auth.solicitar_recuperacion': 'Enlace para cambiar la contraseña pedido',
    'auth.restablecer_contrasena': 'Contraseña cambiada con el enlace de recuperación',
    'ip.buscar_historial': 'Búsqueda de quién tenía una IP',
    'incidentes_red.abrir': 'Falla general abierta a mano',
    'incidentes_red.cerrar': 'Falla general cerrada',
    'incidentes_red.leer': 'Servicios de una falla general consultados',
    'incidentes_red.evaluar': 'Fallas generales revisadas',
    // Anuncios del portal (A5, `contratos/anuncios.md`).
    'anuncios.crear': 'Anuncio creado',
    'anuncios.editar': 'Anuncio editado',
    'anuncios.cambiar_imagen': 'Imagen del anuncio cambiada',
    'anuncios.publicar': 'Anuncio publicado',
    'anuncios.archivar': 'Anuncio archivado',
    'anuncios.registrar_evento': 'Vista o clic de un anuncio en el portal (solo si falló)',
    'sesiones.iniciar': 'Sesión PPPoE iniciada',
    'sesiones.actualizar': 'Sesión PPPoE actualizada',
    'sesiones.terminar': 'Sesión PPPoE terminada',
    'sesiones.cerrar_nas': 'Sesiones del router cerradas',
    'sesiones.cerrar_colgadas': 'Sesiones sin accounting cerradas',
    'sesiones.registrar_nas_distinto': 'Cliente pedido por otro router (RADIUS)',
    'sesiones.sondear_ppp': 'Sesiones PPPoE leídas del router (sin RADIUS)',
    'facturas.emitir': 'Aviso de cobro emitido',
    'facturas.vencer': 'Aviso de cobro vencido',
    'facturas.vencer_pendientes': 'Avisos de cobro vencidos',
    'libro.registrar_asiento': 'Asiento contable registrado',
    'libro.revertir_asiento': 'Asiento contable revertido',
    'usuarios.crear': 'Usuario creado',
    'usuarios.editar': 'Usuario editado',
    'usuarios.asignar_empresas': 'Empresas del usuario asignadas',
    'roles.crear': 'Rol creado',
    'roles.editar': 'Rol editado',
    'tokens.crear': 'Token de API creado',
    'tokens.revocar': 'Token de API revocado',
    'apariencia.subir_logo_login': 'Logo del inicio de sesión subido',
    'apariencia.quitar_logo_login': 'Logo del inicio de sesión quitado',
    'apariencia.subir_fondo_login': 'Fondo del inicio de sesión subido',
    'apariencia.quitar_fondo_login': 'Fondo del inicio de sesión quitado',
    'routers.crear': 'Router creado',
    'routers.editar': 'Router editado',
    'routers.generar_script': 'Script de conexión generado',
    'routers.rotar_conexion': 'Conexión del router rotada',
    'routers.conexion_clave': 'Clave pública del router pegada',
    'routers.registrar_conexion': 'Router registrado por el túnel',
    'routers.registrar_estado_wireguard': 'Estado del túnel WireGuard informado',
    'routers.probar_conexion': 'Conexión del router probada',
    'routers.reconciliar': 'Reconciliación del router pedida',
    'routers.eliminar': 'Router eliminado (sin historial)',
    'routers.exportar_secrets_emergencia': 'Secrets PPPoE de emergencia exportados',
    'redes.crear': 'Red IPv4 creada',
    'redes.editar': 'Red IPv4 editada',
    'redes.migrar': 'Red IPv4 movida a otro router',
    'redes.eliminar': 'Red IPv4 eliminada',
    'planes.crear': 'Plan creado',
    'planes.editar': 'Plan editado',
    'planes.eliminar': 'Plan eliminado (nunca se usó)',
    'planes.sincronizar': 'Plan sincronizado con la red (velocidad nueva sin desconectar)',
    'plantillas.crear': 'Plantilla de facturación creada',
    'plantillas.editar': 'Plantilla de facturación editada',
    'plantillas.retirar': 'Plantilla de facturación retirada',
    'plantillas.asignar_sin_plantilla': 'Plantilla asignada a servicios sin plantilla',
    'facturas.generar': 'Avisos de cobro generados',
    'facturas.anular': 'Aviso de cobro anulado',
    'facturas.enviar': 'Factura enviada al cliente',
    'facturas.nota_credito': 'Nota de crédito emitida',
    'pagos.registrar': 'Pago registrado',
    'pagos.registrar_historico': 'Pago histórico importado',
    'facturas.anular_saldo_inicial': 'Saldo inicial anulado',
    'pagos.anular': 'Pago anulado',
    'pagos.reimprimir_recibo': 'Recibo reimpreso',
    'pagos.subir_adjunto': 'Comprobante subido para un cobro',
    'pagos.adjuntar_comprobante': 'Comprobante agregado',
    'pagos.reemplazar_comprobante': 'Comprobante reemplazado',
    'pagos.limpiar_adjuntos': 'Comprobantes sin usar borrados',
    'pagos.desaplicar': 'Pago quitado de una factura al saldo a favor',
    'pagos.reasignar': 'Pago pasado de una factura a otra',
    'promesas.crear': 'Promesa de pago creada',
    'promesas.aprobar': 'Promesa de pago aprobada',
    'promesas.importar': 'Promesa de pago importada',
    'cajas.crear': 'Caja creada',
    'cajas.abrir': 'Turno de caja abierto',
    'cajas.cerrar': 'Turno de caja cerrado',
    'notificaciones.enviar': 'Notificación enviada',
    'notificaciones.programar': 'Notificación programada',
    'notificaciones.programar_datos_tv': 'Aviso «Datos de tu TV» programado',
    'notificaciones.recordatorios': 'Recordatorios de pago programados',
    'notificaciones.editar': 'Plantilla de notificación editada',
    'portal.quien_soy': 'Consulta desde la página de corte',
    'portal.estado': 'Consulta del estado desde el portal',
    // Semana 3: el resto de acciones que declara la API (`apps/api/app/**/actions`). La prueba
    // `tests/nuxt/fallosCapturas.test.ts` falla si aparece una acción nueva sin texto.
    'aaa.registrar_caida': 'Servidor RADIUS caído',
    'aaa.registrar_recuperacion': 'Servidor RADIUS recuperado',
    'auditoria.crear_particiones': 'Particiones de auditoría creadas',
    'billing.resumenes': 'Resúmenes de facturación calculados',
    'clientes.asignar_responsable_pago': 'Responsable de pago asignado',
    'clientes.quitar_responsable_pago': 'Responsable de pago quitado',
    'clientes.asignar_perfil_fiscal': 'Tipo de impuesto del cliente cambiado',
    'clientes.vincular_telegram': 'Telegram vinculado',
    'clientes.desvincular_telegram': 'Telegram desvinculado',
    'comprobantes.registrar': 'Comprobante de depósito recibido',
    'comprobantes.aprobar': 'Comprobante de depósito aprobado',
    'comprobantes.rechazar': 'Comprobante de depósito rechazado',
    'cuentas_bancarias.crear': 'Cuenta bancaria creada',
    'cuentas_bancarias.editar': 'Cuenta bancaria editada',
    // Decisiones del PM del 21 nov (A3): operación de cobro
    'gestiones_cobro.registrar': 'Gestión de cobro registrada',
    'gestiones_cobro.adjuntar': 'Archivo agregado a la gestión de cobro',
    'ajustes_cobro.editar': 'Ajustes de cobro y libro editados',
    'libro.aprobar_asiento': 'Asiento manual aprobado',
    'libro.rechazar_asiento': 'Asiento manual rechazado',
    'comprobantes.reconectar': 'Reconexión temporal dada desde el panel',
    'servicios.pausar_sin_cobro': 'Servicio pausado sin cobro',
    'servicios.terminar_pausa': 'Pausa sin cobro terminada',
    'servicios.terminar_pausas': 'Pausas sin cobro vencidas terminadas',
    'cajas.configurar_impresion': 'Formato de impresión de la caja cambiado',
    'bancos_origen.crear': 'Banco de origen agregado al catálogo',
    'bancos_origen.editar': 'Banco de origen editado',
    'bancos_origen.ocultar': 'Banco de origen ocultado en la empresa',
    'bancos_origen.mostrar': 'Banco de origen visible otra vez en la empresa',
    'documentos.editar': 'Plantilla de documento editada',
    'documentos.crear': 'Plantilla de documento creada',
    'documentos.predeterminar': 'Plantilla de documento predeterminada',
    'documentos.desactivar': 'Plantilla de documento desactivada',
    'documentos.activar': 'Plantilla de documento activada',
    'egresos.registrar': 'Egreso registrado',
    'egresos.anular': 'Egreso anulado',
    // Localización fiscal, fase 4 (A3): cobros, bancos y cartera
    'cobros.crear_proveedor': 'Proveedor de cobro creado',
    'cobros.editar_proveedor': 'Proveedor de cobro editado',
    'cobros.liquidar': 'Liquidación de cobros registrada',
    'cajas.depositar': 'Depósito de efectivo al banco',
    // B1 del plan de contabilidad (A3): caja de cobros → custodia → banco
    'cajas.entregar': 'Efectivo de la caja entregado otra vez',
    'cajas.recibir_entrega': 'Efectivo recibido de una caja («Recibí»)',
    'cajas.rechazar_entrega': 'Entrega de efectivo rechazada («No lo recibí»)',
    'cajas.configurar': 'Ajustes de cajas y custodia cambiados',
    // B5 del plan de contabilidad (A3): anular un depósito y devolver saldo a favor
    'cajas.anular_deposito': 'Depósito de efectivo anulado',
    'pagos.devolver_saldo': 'Saldo a favor devuelto al cliente',
    'pagos.anular_devolucion': 'Devolución de saldo a favor anulada',
    // B7 del plan de contabilidad (A3): subcuentas de gasto e ingreso
    'libro.crear_cuenta': 'Subcuenta contable creada',
    'libro.desactivar_cuenta': 'Subcuenta contable desactivada',
    'libro.reactivar_cuenta': 'Subcuenta contable reactivada',
    // Cuentas de ingreso (aprobado 16 dic)
    'libro.asignar_cuentas': 'Cuentas de ingreso asignadas',
    // B9 del plan de contabilidad (A3): caja chica con fondo fijo
    'caja_chica.registrar_gasto': 'Gasto de caja chica registrado',
    'caja_chica.reponer': 'Caja chica repuesta',
    'caja_chica.contar': 'Caja chica contada',
    'egresos.adjuntar_comprobante': 'Comprobante adjuntado a un egreso',
    // B11 del plan de contabilidad (A3): caja sin factura
    'cajas.editar': 'Caja editada (sin factura, quiénes la ven o su cajero)',
    'bancos.trasladar': 'Traslado entre cuentas bancarias',
    'bancos.importar_extracto': 'Extracto bancario importado',
    'bancos.importar_extracto_archivo': 'Estado de cuenta del banco importado desde archivo',
    'bancos.guardar_mapeo_extracto': 'Columnas del estado de cuenta guardadas',
    'bancos.conciliar': 'Línea del extracto conciliada',
    'bancos.anular_conciliacion': 'Conciliación bancaria deshecha',
    'bancos.reatribuir_llegada': 'Llegada al banco reatribuida',
    'bancos.registrar_desde_extracto': 'Partida del extracto registrada',
    'bancos.crear_regla': 'Regla de conciliación creada',
    'bancos.editar_regla': 'Regla de conciliación editada',
    'bancos.aplicar_reglas': 'Reglas de conciliación aplicadas',
    'bancos.configurar_diferencias': 'Tope de diferencias al conciliar cambiado',
    'bancos.crear_motivo_diferencia': 'Motivo de diferencia creado',
    'bancos.editar_motivo_diferencia': 'Motivo de diferencia editado',
    'bancos.pedir_aprobacion_diferencia': 'Aprobación de una diferencia pedida',
    'bancos.aprobar_diferencia': 'Diferencia de conciliación aprobada',
    'bancos.rechazar_diferencia': 'Diferencia de conciliación rechazada',
    'bancos.aceptar_sugerencias': 'Parejas seguras del banco aceptadas',
    'bancos.marcar_por_identificar': 'Línea del banco por identificar',
    // B10 del plan de contabilidad (A3): retenciones al conciliar y constancias por recibir
    'bancos.conciliar_con_retencion': 'Pago con retención registrado desde el banco',
    'constancias.marcar_recibida': 'Constancia de retención recibida',
    'pagos.cerrar_diferencia': 'Diferencia de cobro cerrada',
    'cartera.provisionar': 'Estimación de incobrables registrada',
    'cartera.castigar': 'Cartera castigada',
    // Localización fiscal, fase 5 (A3): proveedores, compras, retenciones, activos y diferidos
    'proveedores.crear': 'Proveedor creado',
    'proveedores.editar': 'Proveedor editado',
    'compras.registrar': 'Compra registrada',
    'compras.registrar_desde_egreso': 'Compra registrada desde un egreso',
    'compras.anular': 'Compra anulada',
    'compras.registrar_constancia': 'Constancia de retención emitida registrada',
    'compras.pagar': 'Pago a proveedor registrado',
    'compras.anular_pago': 'Pago a proveedor anulado',
    // B8 del plan de contabilidad (A3): anticipo a proveedor
    'compras.registrar_anticipo': 'Anticipo a proveedor registrado',
    'compras.aplicar_anticipo': 'Anticipo aplicado a compras del proveedor',
    'compras.anular_anticipo': 'Anticipo a proveedor anulado',
    'compras.anular_aplicacion_anticipo': 'Aplicación de un anticipo deshecha',
    'activos.registrar': 'Activo fijo dado de alta',
    'activos.depreciar': 'Depreciación registrada',
    'activos.dar_de_baja': 'Activo fijo dado de baja',
    'libro.registrar_diferimiento': 'Diferimiento registrado',
    'libro.amortizar_diferidos': 'Cuotas de diferidos registradas',
    'empresa.editar': 'Datos de la empresa editados',
    'campos_personalizados.crear': 'Campo personalizado creado',
    'campos_personalizados.editar': 'Campo personalizado editado',
    'campos_personalizados.desactivar': 'Campo personalizado desactivado',
    'campos_personalizados.activar': 'Campo personalizado activado',
    'empresas.crear': 'Empresa creada',
    'empresas.editar': 'Empresa editada',
    'empresas.desactivar': 'Empresa desactivada',
    'empresas.cambiar_logo': 'Logo de la empresa cambiado',
    'empresas.cambiar_pais': 'País de la empresa cambiado',
    'empresas.configurar_iptv': 'Entrega de la clave de TV cambiada',
    'empresas.marcar_carga_demo': 'Carga de la empresa demo terminada',
    'fiscal.instalar': 'Localización fiscal instalada',
    'fiscal.editar_parametros': 'Parámetros fiscales editados',
    'fiscal.editar_impuesto': 'Impuesto editado',
    'fiscal.cambiar_regimen': 'Régimen fiscal cambiado',
    'fiscal.agregar_frase': 'Frase fiscal agregada',
    'fiscal.marcar_agente_retenedor': 'Designación de agente de retención del IVA registrada',
    'fiscal.agregar_feriado': 'Feriado agregado o retirado',
    'declaraciones.calcular': 'Declaración calculada',
    'declaraciones.revisar': 'Declaración revisada y liquidada',
    'declaraciones.presentar': 'Declaración marcada como presentada',
    'declaraciones.pagar': 'Pago de la declaración registrado',
    'declaraciones.anular_pago': 'Pago de la declaración anulado',
    'declaraciones.ajustar': 'Ajuste fiscal del ISR registrado o anulado',
    'fiscal.generar_calendario': 'Calendario fiscal generado',
    'fiscal.emitir_alertas': 'Alertas de vencimientos fiscales revisadas',
    // Panel financiero y reportes (A3, contratos/reportes.md)
    'panel_financiero.configurar': 'Ajustes del panel financiero cambiados',
    'inicio.elegir': 'Pantalla de inicio elegida',
    'inicio.configurar_usuario': 'Pantalla de inicio de un usuario cambiada',
    'inicio.configurar_rol': 'Pantalla de inicio de un rol cambiada',
    'reportes.marcar_favorito': 'Reporte marcado como favorito',
    'reportes.quitar_favorito': 'Reporte quitado de favoritos',
    'reportes.guardar_vista': 'Vista de reporte guardada',
    'reportes.eliminar_vista': 'Vista de reporte borrada',
    'reportes.aprobar_correo_externo': 'Correo externo aprobado para recibir reportes',
    'reportes.retirar_correo_externo': 'Correo externo retirado de la lista de reportes',
    'reportes.programar_envio': 'Envío de reporte programado',
    'reportes.editar_envio': 'Envío programado de reporte editado',
    'reportes.ejecutar_envio': 'Reporte programado enviado',
    'fiscal.ocultar_consejo': 'Consejo fiscal ocultado o mostrado',
    'fel.configurar': 'Configuración FEL cambiada',
    'fel.guardar_credenciales': 'Credenciales FEL guardadas',
    'fel.probar_credenciales': 'Credenciales FEL probadas',
    'fel.aplicar_respuesta_dte': 'Respuesta del certificador aplicada al DTE',
    'fel.contingencia': 'Contingencia FEL cambiada',
    'fel.certificar': 'Certificación FEL pedida',
    'fel.certificar_lote': 'Certificación FEL pedida en lote',
    'fel.certificar_dte': 'DTE enviado al certificador',
    'fel.anular_dte': 'Anulación de DTE enviada al certificador',
    'fel.reintentar': 'DTE reintentado',
    'facturas.confirmar_emision': 'Factura emitida al certificarse',
    'facturas.sustituir': 'Factura sustituida',
    'facturas.emitir_cargo_unico': 'Cargo único emitido',
    'facturas.leer_origen_iris': 'Factura de una orden leída por Iris',
    'facturas.emitir_periodos': 'Facturas de periodos emitidas a mano',
    'conceptos_cargo.crear': 'Concepto de cargo creado',
    'conceptos_cargo.editar': 'Concepto de cargo editado',
    'motivos_sin_costo.crear': 'Motivo sin costo creado',
    'motivos_sin_costo.editar': 'Motivo sin costo editado',
    'facturas.anular_nota_credito': 'Nota de crédito anulada (NCRE rechazada)',
    'fiscal.crear_establecimiento': 'Establecimiento creado',
    'fiscal.editar_establecimiento': 'Establecimiento editado',
    'facturas.importar_pendiente': 'Aviso de cobro importado',
    'importacion.archivar': 'Filas del sistema anterior archivadas',
    'importacion.correr': 'Importación del sistema anterior corrida',
    'importacion.iniciar_corrida': 'Importación iniciada',
    'importacion.subir_archivo': 'Archivo para importar subido',
    'importacion.terminar_corrida': 'Importación terminada',
    'importacion.fijar_facturar_desde': 'Inicio de facturación fijado al importar',
    'importacion.guardar_conexion': 'Conexión para importar guardada',
    'importacion.probar_conexion': 'Conexión para importar probada',
    'facturas.registrar_saldo_inicial': 'Saldo inicial registrado',
    'ipv6.crear': 'Bloque IPv6 creado',
    'ipv6.editar': 'Bloque o pool IPv6 editado',
    'ipv6.migrar': 'Bloque IPv6 movido a otro router',
    'lealtad.crear_programa': 'Programa de lealtad creado',
    'lealtad.editar_programa': 'Programa de lealtad editado',
    'lealtad.activar_programa': 'Programa de lealtad activado',
    'lealtad.desactivar_programa': 'Programa de lealtad desactivado',
    'lealtad.crear_regla': 'Regla de lealtad creada',
    'lealtad.editar_regla': 'Regla de lealtad editada',
    'lealtad.ajustar': 'Puntos ajustados a mano',
    'lealtad.evaluar_evento': 'Puntos de lealtad evaluados',
    'lealtad.otorgar_antiguedad': 'Puntos por antigüedad otorgados',
    'lealtad.vencer': 'Puntos vencidos y avisos de vencimiento',
    'sorteos.crear': 'Sorteo creado',
    'sorteos.editar': 'Sorteo editado',
    'sorteos.publicar_bases': 'Bases del sorteo publicadas',
    'sorteos.abrir': 'Participación del sorteo abierta',
    'sorteos.cerrar_corte': 'Corte del sorteo cerrado',
    'sorteos.cancelar': 'Sorteo cancelado',
    'sorteos.marcar_requisito': 'Requisito del sorteo marcado',
    'sorteos.ejecutar': 'Sorteo ejecutado',
    'sorteos.entregar': 'Premio de sorteo entregado',
    'sorteos.anular_entrega': 'Entrega de premio de sorteo anulada',
    'sorteos.cambiar_aviso_portal': 'Aviso del sorteo en el portal cambiado',
    'sorteos.subir_archivo': 'Archivo de sorteo subido',
    'sorteos.subir_imagen_premio': 'Imagen de premio de sorteo subida',
    'sorteos.notificar_ganadores': 'Ganadores del sorteo notificados',
    'sorteos.marcar_no_reclamado': 'Premio de sorteo no reclamado',
    'sorteos.cerrar_acta': 'Acta del sorteo cerrada',
    'lealtad.rechazar_referido': 'Referido rechazado',
    'lealtad.crear_premio': 'Premio de lealtad creado',
    'lealtad.editar_premio': 'Premio de lealtad editado',
    'lealtad.canjear': 'Puntos canjeados',
    'lealtad.revertir_canje': 'Canje de puntos revertido',
    'libro.bloquear': 'Libro bloqueado hasta una fecha',
    'libro.bloquear_duro': 'Bloqueo duro del libro',
    'libro.desbloquear': 'Bloqueo del libro movido hacia atrás',
    'libro.excepcion_bloqueo': 'Excepción de bloqueo creada o revocada',
    'libro.cerrar_periodo': 'Periodo contable cerrado',
    'libro.cerrar_ejercicio': 'Ejercicio anual cerrado',
    'libro.cerrar_apertura': 'Saldos de apertura cerrados',
    'libro.reabrir_ejercicio': 'Ejercicio anual reabierto',
    'cierres.verificar': 'Lista de verificación de cierre corrida',
    'cierres.revisar_check': 'Check de cierre supervisado o reabierto',
    'libro.reabrir_periodo': 'Periodo contable reabierto',
    'libro.sellar': 'Asientos sellados en la cadena de hash',
    'libro.verificar_integridad': 'Integridad del libro verificada',
    'libros.emitir': 'Libro legal emitido con folio',
    'libros.habilitar': 'Folios de un libro habilitados',
    'pasarelas.crear_cuenta': 'Cuenta de pasarela de pago creada',
    'pasarelas.editar_cuenta': 'Cuenta de pasarela de pago editada',
    'pasarelas.activar_cuenta': 'Cuenta de pasarela de pago activada',
    'pasarelas.desactivar_cuenta': 'Cuenta de pasarela de pago desactivada',
    'pasarelas.probar_cuenta': 'Conexión con la pasarela de pago probada',
    'pasarelas.sembrar_cuenta': 'Cuenta de pasarela creada desde la configuración anterior',
    'notificaciones.alertar': 'Alerta al equipo enviada',
    'recordatorios.crear': 'Plantilla de recordatorio creada',
    'recordatorios.editar': 'Plantilla de recordatorio editada',
    'recordatorios.retirar': 'Plantilla de recordatorio retirada',
    'recordatorios.asignar': 'Plantilla de recordatorio asignada',
    'recordatorios.personalizar': 'Recordatorio personalizado del servicio guardado',
    'notificaciones.telegram_codigo': 'Código de Telegram generado',
    'notificaciones.telegram_vincular': 'Telegram vinculado por el bot',
    'notificaciones.telegram_anular_codigos': 'Códigos de Telegram anulados',
    'notificaciones.enviar_directo': 'Mensaje directo enviado',
    'notificaciones.vigilar_crons': 'Revisión de tareas automáticas',
    'notificaciones.configurar': 'Configuración de notificaciones (correo y Telegram) guardada',
    'notificaciones.probar': 'Prueba de envío de notificaciones',
    'notificaciones.telegram_desvincular': 'Telegram desvinculado de un bot',
    'auth.sso_canjear': 'Entrada desde Horus (autologin)',
    'auth.sso_vincular': 'Cuenta vinculada con Horus',
    'horus.generar_token': 'Token de integración Horus generado',
    'horus.revocar_token': 'Token de integración Horus revocado',
    'horus.configurar': 'Conector con Horus guardado',
    'horus.probar': 'Prueba de conexión con Horus',
    'horus.abrir': 'Abierto en Horus (autologin)',
    'horus.generar_enlace': 'Enlace de conexión con Horus generado',
    'horus.canjear_enlace': 'Horus se conectó con el enlace de Argos',
    'iris.generar_token': 'Token de integración Iris generado',
    'iris.revocar_token': 'Token de integración Iris revocado',
    'iris.configurar': 'Conector con Iris guardado',
    'iris.abrir': 'Abierto en Iris (autologin)',
    'iris.generar_enlace': 'Enlace de conexión con Iris generado',
    'iris.canjear_enlace': 'Iris se conectó con el enlace de Argos',
    'iris.autorizar': 'Conexión con Iris aprobada',
    'iris.informar_contrato': 'Iris informó su versión del contrato',
    'iris.registrar_capacidades': 'Funciones de Iris actualizadas',
    'cortes_manuales.solicitar': 'Corte manual de cable pedido a Iris',
    'cortes_manuales.cancelar': 'Corte manual de cable cancelado',
    'cortes_manuales.aplicar_estado': 'Iris informó el avance de un corte manual',
    'cortes_manuales.seguir_servicio': 'Corte manual revisado por cambio de estado del servicio',
    'catv.seguir_servicio': 'CATV revisado por cambio de estado del servicio',
    'catv.seguir_cambio_tipo': 'CATV encendido o apagado por cambio de tipo de servicio',
    'catv.procesar_ordenes': 'Corte o reconexión del CATV enviado a SmartOLT o al ACS',
    'catv.reintentar': 'Corte o reconexión del CATV reintentado',
    // Contrato Iris 0.6.0 (mensajería, pagos y atención).
    'iris.recibir_webhook': 'Aviso recibido de Iris',
    'iris.revocar_conexion': 'Iris canceló la conexión que no completó',
    'iris.vencer_canje': 'Conexión con Iris vencida por falta de uso',
    'iris.confirmar_canje': 'Iris activó la nueva conexión',
    // Contrato Iris 0.8.0.
    'iris.informar_sincronizacion': 'Iris informó el avance de su sincronización',
    'clientes.verificar_identidad': 'Identidad del cliente verificada por Iris',
    'comprobantes.reconexion_temporal': 'Reconexión temporal mientras se revisa el comprobante',
    'promesas.cancelar_reconexion': 'Reconexión temporal cancelada (comprobante rechazado)',
    'notificaciones.registrar_consentimiento': 'Permiso de avisos por WhatsApp registrado',
    'notificaciones.conciliar_avisos_iris': 'Avisos de WhatsApp revisados con Iris',
    'horus.conectar_enlace': 'Conectado con un enlace de Horus',
    'horus.recibir_webhook': 'Aviso de Horus recibido',
    'nodos_portal.crear': 'Nodo portal creado',
    'nodos_portal.revocar': 'Nodo portal revocado',
    'portal_corte.configurar': 'Portal de corte configurado (destino del NAT o modo de suspensión)',
    'adicionales.crear': 'Servicio adicional creado',
    'adicionales.editar': 'Servicio adicional editado',
    'adicionales.desactivar': 'Servicio adicional desactivado',
    'adicionales.crear_motivo': 'Motivo de cortesía creado',
    'adicionales.desactivar_motivo': 'Motivo de cortesía desactivado',
    'servicios.agregar_adicional': 'Adicional agregado al servicio',
    'servicios.editar_adicional': 'Adicional del servicio editado',
    'servicios.quitar_adicional': 'Adicional quitado del servicio',
    'servicios.ver_credencial_adicional': 'Credencial de adicional consultada',
    'ip.resolver': 'IPs consultadas por Horus',
    'sso.emitir': 'Ticket de autologin emitido para Horus',
    'vinculaciones.quitar': 'Vinculación con otro sistema quitada',
    'vinculaciones.revocar': 'Vinculaciones con otro sistema revocadas',
    'notificaciones.sembrar_configuracion': 'Configuración de notificaciones tomada del entorno',
    'pasarela.crear_cobro': 'Cobro en línea creado',
    'pasarela.procesar_webhook': 'Aviso de la pasarela de pago procesado',
    'pasarela.conciliar': 'Pasarela de pago conciliada',
    'portal.solicitar_codigo': 'Código de acceso al portal solicitado',
    'portal.enviar_codigo': 'Código de acceso al portal enviado',
    'directorio.buscar': 'Búsqueda en el directorio de clientes',
    'directorio.leer_cliente': 'Ficha leída en el directorio de clientes',
    'directorio.responder_busqueda': 'Búsqueda respondida al directorio',
    'directorio.responder_lectura': 'Ficha entregada al directorio',
    'directorio.cambiar_ajustes': 'Ajustes del directorio cambiados',
    'directorio.cambiar_exposicion': 'Exposición al directorio cambiada',
    'directorio.generar_codigo': 'Código de conexión al directorio generado',
    'directorio.canjear_conexion': 'Conexión al directorio canjeada',
    'directorio.conectar_servidor': 'Servidor conectado al directorio',
    'directorio.probar_servidor': 'Servidor del directorio probado',
    'directorio.dar_baja_servidor': 'Servidor dado de baja del directorio',
    'directorio.registrar_sin_acceso': 'Servidor del directorio sin acceso',
    'directorio.revocar_credencial': 'Credencial del directorio revocada',
    'directorio.fijar_alcance': 'Alcance del directorio cambiado',
    'directorio.confirmar_servidor_uid': 'Identificador del servidor confirmado',
    'portal.verificar_codigo': 'Acceso al portal verificado',
    'portal.cerrar_sesion': 'Sesión del portal cerrada',
    'portal.editar_contacto': 'Contacto editado desde el portal',
    'portal.desvincular_telegram': 'Telegram desvinculado desde el portal',
    'portal.registrar_whatsapp': 'Avisos por WhatsApp elegidos desde el portal',
    'portal.entrar_con_contrasena': 'Entrada al portal con documento y contraseña',
    'portal.cambiar_contrasena': 'Contraseña del portal cambiada por el cliente',
    'portal.abrir_sesion_corte': 'Cuenta abierta desde la página de corte',
    'portal.abrir_ticket': 'Ticket de soporte abierto desde el portal',
    'portal.responder_ticket': 'Respuesta del cliente en su ticket desde el portal',
    'portal.confirmar_solucion': 'Solución del ticket confirmada desde el portal',
    'portal.solicitar_servicio': 'Servicio solicitado desde el portal',
    'portal.agregar_contacto': 'Contacto agregado desde el portal',
    'portal.cambiar_contacto': 'Contacto cambiado desde el portal',
    'portal.quitar_contacto': 'Contacto quitado desde el portal',
    'portal.configurar_contrasena_defecto': 'Contraseña del portal por defecto configurada',
    'clientes.restaurar_contrasena_portal': 'Contraseña del portal restaurada a la de por defecto',
    'promesas.rechazar': 'Promesa de pago rechazada',
    'promesas.cancelar': 'Promesa de pago cancelada',
    'promesas.cumplir': 'Promesa de pago cumplida',
    'promesas.incumplir': 'Promesa de pago incumplida',
    'promesas.incumplir_vencidas': 'Promesas vencidas marcadas incumplidas',
    'promesas.revisar_cliente': 'Promesas del cliente revisadas',
    'routeros.aplicar_servicio': 'Servicio aplicado en el router',
    'routeros.cambiar_control': 'Modo de colas aplicado en el router',
    'routeros.reconciliar': 'Router reconciliado',
    'routeros.sondear': 'Sondeo de routers con fallas',
    'sistema.recalcular_almacenamiento': 'Almacenamiento recalculado',
    'sistema.ejecutar_cron': 'Tarea programada ejecutada a mano',
    'sistema.base_limpiada': 'Base vaciada para pruebas (argosisp limpiar)',
    'respaldos.crear': 'Respaldo de la base pedido',
    'respaldos.sincronizar': 'Respaldos sincronizados con el servicio de respaldos',
    'respaldos.descargar': 'Respaldo descargado',
    'respaldos.borrar': 'Respaldo manual borrado',
    // Exportación portable (A6, fase X): la API audita el pedido como `exportar.datos`.
    'exportar.datos': 'Exportación de datos pedida',
    'exportaciones.solicitar': 'Exportación de datos pedida',
    'exportaciones.iniciar': 'Exportación de datos iniciada',
    'exportaciones.terminar': 'Exportación de datos terminada',
    'exportaciones.descargar': 'Exportación de datos descargada',
    'apariencia.editar': 'Apariencia del sistema cambiada',
    'inventario.aprobar_cobro_equipo': 'Cobro de equipo aprobado',
    'inventario.rechazar_cobro_equipo': 'Cobro de equipo rechazado',
    'inventario.declarar_no_recuperada': 'Equipo declarado no recuperado',
    'inventario.solicitar_orden_retiro': 'Orden de retiro pedida a Iris',
    'inventario.enviar_garantia': 'Equipo enviado a garantía',
    'inventario.resolver_garantia': 'Garantía de equipo resuelta',
    'inventario.registrar_contacto_recuperacion': 'Contacto para recuperar equipo registrado',
    'inventario.sincronizar_cuadrilla': 'Cuadrilla sincronizada desde Iris',
    'inventario.verificar_operacion_iris': 'Intento o cambio de equipo verificado con Iris',
    'inventario.decidir_intento_recuperacion': 'Intento de recuperación anterior a la verificación decidido',
    'inventario.sincronizar_vinculo_tecnico': 'Vínculo de técnico de Iris aplicado',
    'servicios.cambiar_equipo': 'Equipo del servicio cambiado',
    'servicios.aprovisionar': 'Aprovisionamiento del equipo pedido',
    'servicios.cambiar_wifi': 'Cambio de Wi-Fi pedido',
    'smartolt.crear_instancia': 'Instancia de SmartOLT registrada',
    'smartolt.editar_instancia': 'Instancia de SmartOLT editada',
    'smartolt.eliminar_instancia': 'Instancia de SmartOLT eliminada',
    'smartolt.probar_instancia': 'Prueba de conexión con SmartOLT (y sus OLT sincronizadas)',
    'smartolt.vincular_olt': 'OLT de SmartOLT ligada a una OLT de Argos',
    'smartolt.traer_configuracion': 'Configuración de SmartOLT traída a Argos',
    'smartolt.traer_elemento': 'Elemento de SmartOLT traído a Argos',
    'smartolt.cerrar_traida': 'Traída de SmartOLT cerrada',
    'smartolt.reintentar_traida': 'Reintento de lo que falló al traer de SmartOLT',
    'smartolt.deshacer_traida': 'Traída de SmartOLT deshecha',
    'smartolt.guardar_borrador': 'Borrador de la traída de SmartOLT guardado',
    'smartolt.descartar_borrador': 'Borrador de la traída de SmartOLT descartado',
    'smartolt.ligar_perfil_plan': 'Perfiles de velocidad de SmartOLT ligados a un plan',
    'smartolt.soltar_perfil_plan': 'Perfiles de velocidad de SmartOLT soltados de un plan',
    'smartolt.omitir_siempre': 'Elemento de SmartOLT omitido siempre',
    'smartolt.volver_a_sugerir': 'Elemento de SmartOLT vuelve a sugerirse',
    'acs.configurar': 'Configuración del ACS (GenieACS) guardada',
    'acs.probar': 'Prueba de conexión con el ACS (GenieACS)',
    'acs.guardar_modelo_catv': 'Ruta TR-069 del CATV de un modelo de ONU guardada',
    'acs.eliminar_modelo_catv': 'Ruta TR-069 del CATV de un modelo de ONU quitada',
    'acs.probar_modelo_catv': 'Ruta TR-069 del CATV de un modelo de ONU probada',
    'nodo.configurar': 'Conector con Nodo (IPTV) guardado',
    'nodo.probar': 'Prueba de conexión con Nodo (IPTV)',
    'nodo.reintentar_envio': 'Llamada a Nodo (IPTV) reintentada',
    'nodo.conciliar': 'Conciliación con Nodo (IPTV)',
    'nodo.generar_token': 'Token de integración Nodo (IPTV) generado',
    'nodo.revocar_token': 'Token de integración Nodo (IPTV) revocado',
    'iptv.ver_credenciales': 'Contraseña de TV (IPTV) consultada',
    'iptv.restablecer_credenciales': 'Contraseña de TV (IPTV) restablecida',
    'iptv.solicitar_restablecimiento': 'Nodo pidió restablecer la contraseña de TV',
    'iptv.vincular': 'Abonado de Nodo ligado al servicio',
    'iptv.reportar_equipo': 'Nodo avisó un decodificador o app de TV',
    'iptv.registrar_primer_ingreso': 'Primer ingreso a la TV (Nodo)',
    'planes.sincronizar_nodo': 'Plan de IPTV enviado otra vez a Nodo',
    'equipos.separar_smartolt_acs': 'SmartOLT y ACS separados (migración)',
    'equipos.preparar_aprovisionamiento': 'Equipo configurado en SmartOLT o el ACS (aprovisionamiento)',
    'equipos.activar_aprovisionamiento': 'Servicio activado por aprovisionamiento',
    'equipos.fallar_aprovisionamiento': 'Aprovisionamiento fallido',
    'equipos.resolver_paso_iptv': 'Paso de TV (Nodo) del aprovisionamiento resuelto',
    'equipos.aplicar_wifi': 'Wi-Fi del equipo cambiado por el ACS',
    'servicios.cambiar_wifi_equipo': 'Wi-Fi del equipo cambiado desde el panel',
    'servicios.reiniciar_equipo': 'ONU reiniciada por SmartOLT',
    'servicios.restaurar_equipo': 'ONU restaurada de fábrica por SmartOLT',
    'servicios.reaplicar_equipo': 'Configuración de SmartOLT aplicada de nuevo en la ONU',
    'servicios.cambiar_clave_onu': 'Usuario o clave web de la ONU cambiados',
    'servicios.reaprovisionar_equipo': 'ONU aprovisionada otra vez en SmartOLT',
    'servicios.desaprovisionar_equipo': 'ONU quitada de SmartOLT',
    'limites_senal.cambiar': 'Límites de la señal del equipo cambiados',
    'limites_senal.restablecer': 'Límites de la señal del equipo restablecidos al estándar',
    'equipos_cliente.agregar': 'Equipo del cliente agregado',
    'equipos_cliente.editar': 'Equipo del cliente editado',
    'equipos_cliente.fijar_clave': 'Clave de un equipo del cliente anotada',
    'equipos_cliente.ver_clave': 'Clave de un equipo del cliente vista',
    'equipos_cliente.seguir_comodato': 'Equipo del cliente al día con el comodato',
    'smartolt.detectar_tr069': 'TR-069 de SmartOLT detectado en la cuenta',
    'smartolt.sincronizar_tipos_onu': 'Tipos de ONU leídos de SmartOLT',
    'servicios.reenviar_bienvenida': 'Bienvenida reenviada',
    'servicios.registrar_intento_recuperacion': 'Intento de recuperar equipo registrado',
    'prospectos.registrar': 'Prospecto registrado en Iris',
    'clientes.registrar_identidad': 'Identidad del titular registrada',
    'clientes.ver_identidad': 'Identidad del titular consultada',
    'clientes.borrar_identidades': 'Identidades vencidas borradas',
    'contactos.buscar': 'Contactos buscados por teléfono',
    'contactos.gestionar': 'Contacto del cliente cambiado',
    'servicios.cambiar_plan_pendiente': 'Plan cambiado antes de instalar',
    'servicios.cambiar_tipo': 'Tipo de servicio cambiado desde Iris',
    'servicios.cambiar_titular': 'Titular del servicio cambiado',
    'servicios.aprobar_titular_empresa': 'Cambio de titular a empresa aprobado',
    'servicios.rechazar_titular_empresa': 'Cambio de titular a empresa rechazado',
    'clientes.verificar_nit': 'NIT del cliente verificado',
    'clientes.exportar': 'Lista de clientes exportada',
    'busquedas.guardar': 'Búsqueda guardada',
    'busquedas.renombrar': 'Búsqueda guardada renombrada',
    'busquedas.cambiar_criterios': 'Criterios de la búsqueda guardada cambiados',
    'busquedas.compartir': 'Búsqueda guardada compartida',
    'busquedas.eliminar': 'Búsqueda guardada eliminada',
    'servicios.completar_datos': 'Datos del servicio completados',
    'servicios.reservar_ip': 'IP reservada para la instalación',
    'servicios.vencer_reserva_ip': 'Reserva de IP vencida',
    'accesos_rapidos.editar': 'Accesos rápidos personales cambiados',
    'routeros.desconectar_sesion': 'Sesión PPPoE desconectada en el router',
    'routers.cambiar_control_velocidad': 'Modo de colas del router cambiado',
    'routers.unificar_control_velocidad': 'Control de velocidad unificado en el router (sin excepciones por plan)',
    'routers.cambiar_tipo_conexion': 'Tipo de conexión del router cambiado (servicio por servicio)',
    'olts.crear': 'OLT registrada',
    'olts.editar': 'OLT o puerto PON editado',
    'olts.eliminar': 'OLT eliminada',
    'antenas.crear': 'Antena registrada',
    'antenas.editar': 'Antena editada',
    'antenas.desactivar': 'Antena desactivada',
    'antenas.activar': 'Antena activada',
    'antenas.eliminar': 'Antena eliminada (nunca se usó)',
    'puntos_acceso.mover_router': 'Antena o puerto PON movido a otro router',
    'puntos_acceso.mover_servicio': 'Servicio pasado al router nuevo de su antena o puerto PON',
    'puntos_acceso.cerrar_movimiento': 'Movimiento de antena o puerto PON terminado',
    'puntos_acceso.reintentar_movimiento': 'Movimiento de antena o puerto PON reintentado',
    'puntos_acceso.fijar_clave': 'Clave de gestión de la antena anotada',
    'puntos_acceso.ver_clave': 'Clave de gestión de la antena vista',
    'vlans.crear': 'VLAN creada en el router',
    'vlans.editar': 'VLAN editada',
    'vlans.eliminar': 'VLAN eliminada',
    'servidores_pppoe.crear': 'Servidor PPPoE creado',
    'servidores_pppoe.editar': 'Servidor PPPoE editado',
    'servidores_pppoe.eliminar': 'Servidor PPPoE eliminado',
    'red_acceso.adoptar': 'Red de acceso importada del router',
    'red_acceso.tomar_control': 'Argos tomó el control de lo adoptado en el router',
    'routers.marcar_migrado': 'Fecha de migración al nuevo RADIUS marcada',
    'routers.unir': 'Routers duplicados unidos (el mismo MikroTik)',
    'sesiones.completar_prefijo': 'Prefijo IPv6 de la sesión completado',
    'sesiones.desconectar': 'Desconexión de sesión solicitada',
    'sesiones.desconectar_eliminado': 'Sesión del servicio eliminado desconectada',
    'sesiones.reintentar_coa': 'Desconexión pedida tras volver el router (CoA sin respuesta)',
    // Inventario (A3)
    'bodegas.crear': 'Bodega creada',
    'bodegas.editar': 'Bodega editada',
    'bodegas.desactivar': 'Bodega desactivada',
    'productos.crear': 'Producto creado',
    'productos.editar': 'Producto editado',
    'productos.desactivar': 'Producto desactivado',
    'inventario.cargar_saldo_inicial': 'Saldo inicial de inventario cargado',
    'inventario.ajustar': 'Inventario ajustado',
    'inventario.trasladar': 'Traslado entre bodegas',
    'inventario.consumir': 'Material consumido',
    'inventario.dar_de_baja': 'Equipo dado de baja',
    'inventario.marcar_reparada': 'Equipo marcado como reparado',
    'inventario.asignar_comodato': 'Equipo en comodato asignado',
    'inventario.devolver_comodato': 'Equipo en comodato devuelto',
    'inventario.declarar_perdida_comodato': 'Equipo en comodato declarado perdido',
    'inventario.revisar_comodatos': 'Comodatos revisados',
    'inventario.abrir_conteo': 'Conteo de inventario abierto',
    'inventario.contar': 'Conteo registrado',
    'inventario.cerrar_conteo': 'Conteo de inventario cerrado',
    'inventario.cancelar_conteo': 'Conteo de inventario cancelado',
    // Fase D (`contratos/inventario.md`)
    'inventario.crear_traslado': 'Orden de traslado enviada',
    'inventario.recibir_traslado': 'Orden de traslado recibida',
    'inventario.cancelar_traslado': 'Orden de traslado cancelada',
    'inventario.adjuntar_documento_traslado': 'Papel firmado de una orden de traslado adjuntado',
    'inventario.configurar': 'Configuración del inventario cambiada',
    'inventario.configurar_ia': 'IA de facturas de compra configurada',
    'tipos_producto.crear': 'Tipo de producto creado',
    'tipos_producto.editar': 'Tipo de producto editado',
    'tipos_producto.desactivar': 'Tipo de producto desactivado',
    'productos.crear_lote': 'Productos creados por lote',
    'compras.cargar_borrador': 'Factura de compra cargada como borrador',
    'compras.editar_borrador': 'Borrador de compra corregido',
    'compras.confirmar_borrador': 'Borrador de compra confirmado',
    'compras.descartar_borrador': 'Borrador de compra descartado',
}

/** Todas las acciones con texto propio (para comprobar que ninguna de la API queda sin traducir). */
export const ACCIONES_TRADUCIDAS: ReadonlySet<string> = new Set(Object.keys(ETIQUETAS_ACCION))

/**
 * Lecturas que la API audita pero que no cuentan la historia del cliente: cada visita a la
 * página de corte (`/corte`) registra un `portal.quien_soy`. La línea de tiempo las oculta;
 * la bitácora completa las sigue mostrando.
 */
const LECTURAS_OCULTAS = new Set(['portal.quien_soy', 'portal.estado'])

/**
 * Acciones manuales que ejecutan `servicios.cambiar_estado` anidada (misma transacción, mismo
 * `request_id`): la bitácora guarda las dos y la línea de tiempo mostraba el cambio dos veces.
 */
const TRANSICIONES_MANUALES = new Set([
    'servicios.suspender',
    'servicios.reactivar',
    'servicios.limitar',
    'servicios.quitar_limite',
    'servicios.retirar',
])

/** Canales de `ContextoAccion` (`apps/api/app/shared/contexto.ts`). */
const CANALES: Record<string, string> = {
    panel: 'Panel',
    portal: 'Portal',
    api: 'API',
    ia: 'Agente de IA',
    cron: 'Automático',
    worker: 'Automático',
    webhook: 'Webhook',
    interno: 'Interno',
    consola: 'Consola',
    sistema: 'Iris (sin persona)',
}

const ICONOS_ACCION: Record<string, string> = {
    crear: 'i-lucide-plus',
    editar: 'i-lucide-pencil',
    suspender: 'i-lucide-circle-x',
    reactivar: 'i-lucide-circle-check',
    limitar: 'i-lucide-gauge',
    quitar_limite: 'i-lucide-gauge',
    retirar: 'i-lucide-archive',
    activar_instalacion: 'i-lucide-hard-hat',
    desconectar: 'i-lucide-unplug',
    registrar: 'i-lucide-banknote',
    anular: 'i-lucide-ban',
    aprobar: 'i-lucide-check',
    ver_credenciales: 'i-lucide-key-round',
    evaluar_estado: 'i-lucide-scale',
    emitir: 'i-lucide-receipt',
    vencer: 'i-lucide-calendar-x',
    vencer_pendientes: 'i-lucide-calendar-x',
    abrir: 'i-lucide-lock-open',
    cerrar: 'i-lucide-lock',
    rechazar: 'i-lucide-x',
    cancelar: 'i-lucide-ban',
    cumplir: 'i-lucide-circle-check',
    incumplir: 'i-lucide-circle-x',
    asignar_responsable_pago: 'i-lucide-user-plus',
    quitar_responsable_pago: 'i-lucide-user-minus',
    vincular_telegram: 'i-lucide-send',
    desvincular_telegram: 'i-lucide-send',
    editar_contacto: 'i-lucide-pencil',
    cerrar_periodo: 'i-lucide-lock',
    reabrir_periodo: 'i-lucide-lock-open',
    cambiar_control_velocidad: 'i-lucide-gauge',
    cambiar_control: 'i-lucide-gauge',
    reconexion_temporal: 'i-lucide-plug-zap',
    cancelar_reconexion: 'i-lucide-plug-zap',
    verificar_identidad: 'i-lucide-shield-check',
    ver_identidad: 'i-lucide-eye',
    verificar_nit: 'i-lucide-badge-check',
    aprobar_titular_empresa: 'i-lucide-circle-check',
    rechazar_titular_empresa: 'i-lucide-circle-x',
    registrar_consentimiento: 'i-lucide-message-circle',
}

const ACTORES: Record<Accion['actor_tipo'], string> = {
    usuario: 'Usuario',
    token: 'Token de API',
    agente: 'Agente de IA',
    sistema: 'Sistema',
    cliente: 'Cliente (portal)',
}

/** Acciones conocidas para el filtro de la bitácora, ordenadas por nombre técnico. */
export const ACCIONES_CONOCIDAS: { accion: string, etiqueta: string }[] = Object.entries(ETIQUETAS_ACCION)
    .map(([accion, etiqueta]) => ({ accion, etiqueta }))
    .sort((a, b) => a.accion.localeCompare(b.accion))

/** Canales del filtro (`canal` del contrato) con su etiqueta. */
export const CANALES_ACCION = ['panel', 'portal', 'api', 'ia', 'cron', 'worker', 'webhook', 'interno', 'consola', 'sistema'] as const

/** Tipos de entidad que registran las acciones (`t.fijarEntidad`) y dónde se ven en el panel. */
export const ENTIDADES_BITACORA: Record<string, { etiqueta: string, ruta?: (id: number) => string }> = {
    campo_personalizado: { etiqueta: 'Campo personalizado', ruta: id => `/campos-personalizados?campo=${id}` },
    cliente: { etiqueta: 'Cliente', ruta: id => `/clientes/${id}` },
    // B4 (A3): perfil fiscal del cliente; id = el cliente
    cliente_perfil_fiscal: { etiqueta: 'Perfil fiscal del cliente', ruta: id => `/clientes/${id}` },
    servicio: { etiqueta: 'Servicio', ruta: id => `/servicios/${id}` },
    factura: { etiqueta: 'Factura', ruta: id => `/facturas/${id}` },
    pago: { etiqueta: 'Pago', ruta: id => `/pagos/${id}` },
    promesa: { etiqueta: 'Promesa' },
    exportacion: { etiqueta: 'Exportación de datos', ruta: () => '/configuracion/respaldos?pestana=exportar' },
    comprobante: { etiqueta: 'Comprobante de depósito', ruta: id => `/comprobantes/${id}` },
    caja: { etiqueta: 'Caja', ruta: id => `/caja?caja=${id}` },
    asiento: { etiqueta: 'Asiento' },
    sesion: { etiqueta: 'Sesión PPPoE' },
    plan: { etiqueta: 'Plan', ruta: id => `/planes/${id}` },
    plan_router: { etiqueta: 'Plan en router' },
    plantilla_facturacion: { etiqueta: 'Plantilla de facturación' },
    concepto_cargo: { etiqueta: 'Concepto de cargo único' },
    bonificacion: { etiqueta: 'Bonificación', ruta: id => `/bonificaciones/${id}` },
    motivo_sin_costo: { etiqueta: 'Motivo de factura en Q0' },
    plantilla_notificacion: { etiqueta: 'Plantilla de notificación' },
    recordatorio: { etiqueta: 'Recordatorio' },
    envio: { etiqueta: 'Envío de notificación' },
    router: { etiqueta: 'Router' },
    zona: { etiqueta: 'Zona' },
    usuario: { etiqueta: 'Usuario' },
    rol: { etiqueta: 'Rol' },
    token_api: { etiqueta: 'Token de API' },
    programa_lealtad: { etiqueta: 'Programa de lealtad' },
    regla_lealtad: { etiqueta: 'Regla de lealtad' },
    referido_lealtad: { etiqueta: 'Referido' },
    premio_lealtad: { etiqueta: 'Premio de lealtad' },
    canje_lealtad: { etiqueta: 'Canje de puntos' },
    sorteo: { etiqueta: 'Sorteo' },
    sorteo_ganador: { etiqueta: 'Ganador de sorteo' },
    sorteo_archivo: { etiqueta: 'Archivo de sorteo' },
    // Mejora de plan temporal (A1, `core.servicios_planes_temporales`): se ve en la ficha del servicio.
    plan_temporal: { etiqueta: 'Plan temporal' },
    // Decisiones del PM 18, 30 y 31 (A1).
    promocion_velocidad: { etiqueta: 'Promoción de velocidad', ruta: id => `/planes/promociones/${id}` },
    promocion_servicio: { etiqueta: 'Promoción en un servicio' },
    tramo_promocion: { etiqueta: 'Tramo de promoción' },
    ajustes_operacion: { etiqueta: 'Ajustes de operación' },
    incidente_red: { etiqueta: 'Falla general de red' },
    anuncio: { etiqueta: 'Anuncio', ruta: id => `/anuncios/${id}` },
    adicional: { etiqueta: 'Adicional', ruta: () => '/adicionales' },
    motivo_cortesia: { etiqueta: 'Motivo de cortesía', ruta: () => '/adicionales/motivos' },
    // Libros legales con folio (A3, fase 6 PR D).
    libro_emision: { etiqueta: 'Emisión de libro legal', ruta: id => `/libros/emisiones?emision=${id}` },
    libro_habilitacion: { etiqueta: 'Habilitación de folios', ruta: () => '/libros/habilitaciones' },
    // Calendario fiscal y feriados (A3, fase 7 PR A).
    obligacion_fiscal: { etiqueta: 'Obligación fiscal', ruta: id => `/fiscal/calendario?obligacion=${id}` },
    feriado: { etiqueta: 'Feriado', ruta: () => '/configuracion/fiscal?pestana=feriados' },
    // Declaraciones de IVA y pequeño contribuyente (A3, fase 7 PR B).
    declaracion: { etiqueta: 'Declaración', ruta: id => `/declaraciones/${id}` },
    ajuste_fiscal: { etiqueta: 'Ajuste fiscal', ruta: () => '/declaraciones/ajustes' },
    cierre_anual: { etiqueta: 'Cierre anual', ruta: () => '/libro?tab=ejercicios' },
    // Consejos fiscales (A3, fase 8 PR C): preferencia de ocultar, en el tablero fiscal.
    consejo_fiscal: { etiqueta: 'Consejo fiscal', ruta: () => '/fiscal/tablero' },
    // Fase 5 (A3): proveedores, compras, pagos a proveedores, activos fijos y diferimientos.
    proveedor: { etiqueta: 'Proveedor', ruta: id => `/proveedores/${id}` },
    compra: { etiqueta: 'Compra', ruta: id => `/compras/${id}` },
    pago_proveedor: { etiqueta: 'Pago a proveedor', ruta: () => '/pagos-proveedores' },
    activo: { etiqueta: 'Activo fijo', ruta: id => `/activos/${id}` },
    diferimiento: { etiqueta: 'Diferido', ruta: id => `/diferimientos/${id}` },
    // Inventario (A3)
    bodega: { etiqueta: 'Bodega', ruta: id => `/inventario?bodega=${id}` },
    producto: { etiqueta: 'Producto', ruta: id => `/inventario/kardex?producto=${id}` },
    movimiento_inventario: { etiqueta: 'Movimiento de inventario' },
    traslado_inventario: { etiqueta: 'Traslado de inventario' },
    conteo_inventario: { etiqueta: 'Conteo de inventario', ruta: id => `/inventario/conteos/${id}` },
    unidad: { etiqueta: 'Equipo (unidad)', ruta: id => `/inventario/unidades?unidad=${id}` },
    unidad_inventario: { etiqueta: 'Equipo (unidad)', ruta: id => `/inventario/unidades?unidad=${id}` },
    // Portal de corte (A5): configuración global; la pantalla la hace A4.
    portal_corte: { etiqueta: 'Portal de corte' },
    // Portal con Iris (A5, contrato Iris 0.9.0 §11): el ticket y la solicitud viven en Iris.
    ticket_iris: { etiqueta: 'Ticket en Iris' },
    solicitud_iris: { etiqueta: 'Solicitud de servicio en Iris' },
    contacto_cliente: { etiqueta: 'Contacto del cliente' },
    // Iris 0.14.1: revisión de un cambio de titular a empresa (pantalla «Revisión de titulares»)
    titular_empresa_revision: { etiqueta: 'Revisión de titular empresa', ruta: id => `/clientes/titulares/${id}` },
}

/** Enlace del panel a una entidad de la bitácora, o `null`. */
export function rutaEntidad(tipo: string | null, id: number | null): string | null {
    if (!tipo || id === null) {
        return null
    }
    return ENTIDADES_BITACORA[tipo]?.ruta?.(id) ?? null
}

/**
 * Nombre actual de un campo de `audit.cambios`. Antes del 2026-10-16 la API separaba los dígitos
 * (`string.snakeCase`) y las filas viejas no se reescriben (regla 4): `ipv_4` es `ipv4`,
 * `prefijo_enlace_v_6` es `prefijo_enlace_v6`, `red_ipv_4_id` es `red_ipv4_id`, `pool_ipv_6_enlace`
 * es `pool_ipv6_enlace`… Regla de `apps/api/app/core/README.md`: quitar el `_` antes de un dígito.
 */
export function nombreCampoCambio(campo: string): string {
    return campo.replace(/_(?=\d)/g, '')
}

/**
 * Valor de un campo en el historial de cambios: `***` (dato sensible) tal cual, `null` como
 * "vacío", textos sin comillas y lo demás en JSON.
 */
export function valorCambio(valor: unknown): string {
    if (valor === null || valor === undefined || valor === '') {
        return 'vacío'
    }
    if (typeof valor === 'string') {
        return valor
    }
    return JSON.stringify(valor)
}

/** Entrada o resultado de una acción, en JSON legible. */
export function jsonLegible(valor: unknown): string {
    if (valor === null || valor === undefined) {
        return '—'
    }
    return JSON.stringify(valor, null, 2)
}

/** `servicios.suspender` → `Servicio suspendido`; nombres desconocidos, tal cual. */
export function etiquetaAccion(accion: string): string {
    return ETIQUETAS_ACCION[accion] ?? accion
}

/** Estado destino de `servicios.cambiar_estado` (`entrada.nuevo`), o `null`. */
function estadoDestino(entrada: unknown): EstadoServicio | null {
    if (typeof entrada !== 'object' || entrada === null || !('nuevo' in entrada)) {
        return null
    }
    const { nuevo } = entrada
    return typeof nuevo === 'string' && esEstadoServicio(nuevo) ? nuevo : null
}

/**
 * Título de una entrada. `servicios.cambiar_estado` (corte automático, reactivación por pago)
 * dice a qué estado pasó: "Servicio suspendido", "Servicio activo".
 */
export function tituloAccion(accion: Accion): string {
    // Iris 0.14.1: la misma acción lee la identidad de un cliente o el representante de una revisión.
    if (accion.accion === 'clientes.ver_identidad' && accion.entidad_tipo === 'titular_empresa_revision') {
        const parte = typeof accion.entrada === 'object' && accion.entrada !== null && 'parte' in accion.entrada ? accion.entrada.parte : null
        return parte === 'frente' || parte === 'reverso'
            ? `Foto del documento del representante consultada (${parte})`
            : 'Revisión de titular empresa consultada'
    }
    if (accion.accion === 'servicios.cambiar_estado') {
        const estado = estadoDestino(accion.entrada)
        if (estado) {
            return `Servicio ${ESTADOS_SERVICIO[estado].etiqueta.toLowerCase()}`
        }
    }
    return etiquetaAccion(accion.accion)
}

/** `false` para las lecturas del portal, que la línea de tiempo del cliente no muestra. */
export function visibleEnLineaTiempo(accion: Accion): boolean {
    return !LECTURAS_OCULTAS.has(accion.accion)
}

/**
 * Quita el `servicios.cambiar_estado` anidado de una acción manual del mismo `request_id` y
 * entidad: "Servicio suspendido" (con su motivo) ya lo cuenta.
 */
export function sinCambiosAnidados(acciones: Accion[]): Accion[] {
    const manuales = new Set(acciones
        .filter(a => a.request_id && TRANSICIONES_MANUALES.has(a.accion))
        .map(a => `${a.request_id}|${a.entidad_tipo}|${a.entidad_id}`))
    return acciones.filter(a => a.accion !== 'servicios.cambiar_estado'
        || !manuales.has(`${a.request_id}|${a.entidad_tipo}|${a.entidad_id}`))
}

/** `cron` → `Automático`; canales desconocidos, tal cual. */
export function etiquetaCanal(canal: string): string {
    return CANALES[canal] ?? canal
}

export function iconoAccion(accion: Accion): string {
    if (accion.resultado === 'error') {
        return 'i-lucide-triangle-alert'
    }
    if (accion.accion === 'servicios.cambiar_estado') {
        const estado = estadoDestino(accion.entrada)
        return estado ? ESTADOS_SERVICIO[estado].icono : 'i-lucide-refresh-cw'
    }
    const verbo = accion.accion.split('.').at(-1) ?? ''
    return ICONOS_ACCION[verbo] ?? 'i-lucide-dot'
}

/**
 * Quién hizo la acción: el nombre (`actor_nombre`) para usuarios, tokens y agentes; "Sistema"
 * para el corte automático y los consumidores de eventos. Sin nombre, el tipo y el id.
 */
export function etiquetaActor(accion: Accion): string {
    if (accion.actor_nombre) {
        return accion.actor_tipo === 'usuario' ? accion.actor_nombre : `${accion.actor_nombre} (${ACTORES[accion.actor_tipo]})`
    }
    const base = ACTORES[accion.actor_tipo]
    return accion.actor_id === null ? base : `${base} #${accion.actor_id}`
}

/**
 * `entrada.motivo` de las acciones que lo piden (suspender, anular…), o `null`. El de una reconexión
 * temporal es un código (`fuera_de_horario`, `sin_personal`): se muestra en palabras.
 */
export function motivoAccion(accion: Accion): string | null {
    const { entrada } = accion
    if (typeof entrada !== 'object' || entrada === null || !('motivo' in entrada)) {
        return null
    }
    const motivo = typeof entrada.motivo === 'string' ? entrada.motivo.trim() : ''
    if (accion.accion === 'comprobantes.reconexion_temporal' && motivo in MOTIVOS_RECONEXION) {
        return MOTIVOS_RECONEXION[motivo as keyof typeof MOTIVOS_RECONEXION].etiqueta
    }
    return motivo || null
}

/** `servicio 12`, o `null` si la acción no tiene entidad. */
export function etiquetaEntidad(accion: Accion): string | null {
    if (!accion.entidad_tipo) {
        return null
    }
    return accion.entidad_id === null ? accion.entidad_tipo : `${accion.entidad_tipo} ${accion.entidad_id}`
}

/**
 * Origen Iris de una acción (contrato Iris 0.6.0 §7.1): «Iris · asistente de IA · conversación
 * wa:conv-7731», o `null` si la acción no vino de Iris (`iris_actor` e `iris_conversacion` null).
 */
export function origenIris(accion: Pick<Accion, 'iris_actor' | 'iris_conversacion'>): string | null {
    if (!accion.iris_actor && !accion.iris_conversacion) {
        return null
    }
    const actor = accion.iris_actor === 'asistente_ia'
        ? 'asistente de IA'
        : accion.iris_actor?.startsWith('usuario:') ? `persona ${accion.iris_actor.slice('usuario:'.length)}` : accion.iris_actor
    return ['Iris', actor, accion.iris_conversacion ? `conversación ${accion.iris_conversacion}` : null].filter(Boolean).join(' · ')
}
