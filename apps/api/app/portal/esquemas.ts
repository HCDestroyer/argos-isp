import {
    Dinero,
    booleano,
    definirEsquema,
    entero,
    enumerado,
    fecha,
    id,
    instante,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'
import { EstadoServicio } from '#core/esquemas'
import { FacturaCubierta, FacturaPromesa } from '#billing/esquemas'
import { REGLAS_CUMPLIMIENTO } from '#billing/promesas'
import { METODOS_PAGO } from '#shared/eventos'
import { TIPOS_DESCUENTO, TIPOS_PREMIO } from '#lealtad/premios'
import { ESTADOS_CANJE } from '#lealtad/canjes'
import { ORIGENES_MOVIMIENTO, TIPOS_MOVIMIENTO } from '#lealtad/puntos'
import { ESTADOS_SORTEO } from '#lealtad/sorteos'
import { ORIGENES_BONIFICACION } from '#billing/bonificaciones'
import { TIPOS_PLAN } from '#network/tipos_plan'

/**
 * Schemas del portal del cliente (A5). Desde la IP solo se muestra información mínima:
 * nombre recortado, estado del servicio y montos. Nunca datos personales completos.
 */

/**
 * Marca de la empresa que factura (multiempresa): la del servicio o la de la factura. Sale también
 * por la IP: son datos públicos de la empresa (los mismos del aviso de cobro), no del cliente.
 */
export const PortalMarcaEmpresa = definirEsquema(
    'PortalMarcaEmpresa',
    objeto({
        id,
        nombre_comercial: texto,
        logo_url: {
            ...nulable(texto),
            description:
                'Logo por el mismo origen del portal (`/api/v1/portal/empresas/:id/logo?v=…`); null sin logo',
        },
        nit: nulable(texto),
        direccion_fiscal: nulable(texto),
        telefono: { ...nulable(texto), description: 'Teléfono de soporte' },
        whatsapp: { ...nulable(texto), description: 'WhatsApp de soporte' },
    }),
)

export const FacturasVencidasResumen = definirEsquema(
    'FacturasVencidasResumen',
    objeto({
        cantidad: { ...entero, minimum: 0, description: 'Número de facturas vencidas con saldo' },
        total: { ...Dinero, description: 'Saldo pendiente de las facturas vencidas' },
    }),
)

export const QuienSoy = definirEsquema(
    'QuienSoy',
    objeto({
        identificado: {
            ...booleano,
            description: 'false si la IP de origen no pertenece a ningún servicio',
        },
        ip: { ...texto, description: 'IP de origen con la que la API identificó la petición' },
        nombre_parcial: { ...nulable(texto), description: 'Nombre recortado, p. ej. "Juan P."' },
        estado: nulable(EstadoServicio),
        promesa_activa: { ...nulable(booleano), description: 'Hay una promesa de pago activa' },
        monto_adeudado: {
            ...nulable(Dinero),
            description:
                'Suma del saldo de las facturas pendientes del servicio (emitidas, parciales y vencidas)',
        },
        facturas_vencidas: nulable(FacturasVencidasResumen),
        empresa: {
            ...nulable(PortalMarcaEmpresa),
            description: 'Empresa del servicio de esa IP (su marca y su soporte); null sin identificar',
        },
        identificado_por: {
            ...nulable(enumerado(['codigo', 'ip'])),
            description:
                'Cómo se identificó: codigo (el código de corte de la URL, `?c=` o `X-Argos-Corte`) o ip; null sin ' +
                'identificar (contratos/corte-identificacion.md)',
        },
        motivo: {
            ...nulable(
                enumerado([
                    'codigo_vencido',
                    'ip_de_router',
                    'ip_de_servidor',
                    'ip_de_proxy',
                    'ip_desconocida',
                ]),
            ),
            description:
                'Por qué no se identificó; null si se identificó. codigo_vencido: el código no existe o ya venció. ' +
                'ip_de_router: la IP es de un router (hace NAT hacia el portal). ip_de_servidor: es del propio ' +
                'servidor. ip_de_proxy: es de un proxy o de la red de Docker. ip_desconocida: ningún servicio la tiene',
        },
    }),
)

export const CodigoCorteServicio = definirEsquema(
    'CodigoCorteServicio',
    objeto({
        servicio_id: { ...entero, description: 'Servicio' },
        corte_identificacion: {
            ...enumerado(['ip', 'codigo']),
            description: 'Modo del router del servicio (contratos/corte-identificacion.md)',
        },
        activo: {
            ...booleano,
            description:
                'Hay un código de corte abierto (el servicio está suspendido en un router en modo código). El código ' +
                'nunca sale por la API: lo lleva solo la regla del router',
        },
        creado_en: { ...nulable(instante), description: 'Cuándo se emitió el último código; null si nunca' },
        cerrado_en: {
            ...nulable(instante),
            description:
                'Cuándo se cerró (el servicio dejó de estar suspendido); null si sigue abierto o nunca hubo',
        },
        resuelve_hasta: {
            ...nulable(instante),
            description:
                'Hasta cuándo el código cerrado sigue sirviendo en /corte («ya tienes servicio»): cierre + ' +
                'PORTAL_CODIGO_CORTE_GRACIA_MIN. null si sigue abierto (resuelve mientras esté suspendido) o si nunca hubo',
        },
    }),
)

export const PortalEcoIp = definirEsquema(
    'PortalEcoIp',
    objeto({
        ip: {
            ...texto,
            description: 'IP de origen con la que la API ve la petición (ya resuelta tras los proxies)',
        },
        infraestructura: {
            ...nulable(enumerado(['ip_de_router', 'ip_de_servidor', 'ip_de_proxy'])),
            description:
                'La IP es de un router, del servidor o de un proxy (nunca identifica a un cliente); null = puede ser ' +
                'de un cliente',
        },
    }),
)

export const DestinoCorte = definirEsquema(
    'DestinoCorte',
    objeto({
        url: {
            ...nulable(texto),
            description:
                'URL de corte de la empresa del servicio de la IP de origen (`empresas.url_corte`); null = la ' +
                'página /corte del portal (IP sin servicio o empresa sin URL)',
        },
        codigo: {
            ...nulable(texto),
            description:
                'Código de corte de la suspensión, solo si la petición se identificó por una IP de cliente (túnel ' +
                'WireGuard, LAN del ISP o IPv6, sin NAT), el servicio está suspendido y su empresa no tiene `url`. ' +
                'El portal redirige a `/corte?c=<código>` para que el segundo salto no dependa de la IP ' +
                '(`contratos/corte-identificacion.md` §5 ter.1). null en cualquier otro caso',
        },
    }),
)

export const EstadoPortal = definirEsquema(
    'EstadoPortal',
    objeto({
        identificado: {
            ...booleano,
            description: 'false si la IP de origen no pertenece a ningún servicio',
        },
        estado: nulable(EstadoServicio),
        monto_adeudado: {
            ...nulable(Dinero),
            description: 'Saldo de las facturas pendientes del servicio (emitidas, parciales y vencidas)',
        },
    }),
)

/*
|--------------------------------------------------------------------------
| Acceso por código y portal autenticado (tarea 7)
|--------------------------------------------------------------------------
*/

export const PortalSolicitudCodigo = definirEsquema(
    'PortalSolicitudCodigo',
    objeto({
        solicitud: {
            ...texto,
            format: 'uuid',
            description: 'Se envía con el código a POST /portal/verificar',
        },
        expira_en: { ...instante, description: 'Hasta cuándo vale el código' },
        destino: {
            ...nulable(texto),
            description:
                'Destino enmascarado ("m***a@e***.com", "tu Telegram vinculado"). Solo al pedir por IP; ' +
                'por identificador siempre null, exista o no el cliente',
        },
    }),
)

export const PortalSesion = definirEsquema(
    'PortalSesion',
    objeto({
        cliente: objeto({ nombre_parcial: nulable(texto) }),
        expira_en: { ...instante, description: 'Vence por inactividad; cada consulta la extiende' },
        empresa_principal: {
            ...PortalMarcaEmpresa,
            description: 'Empresa con más servicios sin retirar del cliente (título y marca del portal)',
        },
        origen: {
            ...enumerado(['codigo', 'contrasena', 'corte']),
            description:
                'Cómo se abrió: código al correo o Telegram, documento y contraseña, o «Ver mi cuenta» en /corte (sesión corta)',
        },
        debe_cambiar_contrasena: {
            ...booleano,
            description:
                'Entró con la contraseña por defecto de la empresa: hasta cambiarla (POST /portal/contrasena) el resto ' +
                'del portal responde 403 `cambio_contrasena_requerido`',
        },
    }),
)

export const PortalEntrada = definirEsquema(
    'PortalEntrada',
    objeto({
        resultado: {
            ...enumerado(['sesion', 'codigo_requerido']),
            description:
                '`sesion`: entró con su contraseña propia (la cookie ya viene puesta). `codigo_requerido`: entró con ' +
                'la contraseña que la empresa da a todos sus clientes y aún falta el código que se envió a su correo o ' +
                'Telegram registrado (POST /portal/verificar con `codigo.solicitud`; la sesión queda obligada a cambiarla)',
        },
        sesion: { ...nulable(PortalSesion), description: 'Con `resultado: sesion`; si no, null' },
        codigo: {
            ...nulable(PortalSolicitudCodigo),
            description:
                'Con `resultado: codigo_requerido`: solicitud, vencimiento y destino enmascarado; si no, null',
        },
    }),
)

export const PortalContrasenaCambiada = definirEsquema(
    'PortalContrasenaCambiada',
    objeto({
        actualizada_en: instante,
        sesiones_cerradas: {
            ...entero,
            minimum: 0,
            description: 'Otras sesiones del portal que se cerraron',
        },
    }),
)

export const PortalContrasenaDefecto = definirEsquema(
    'PortalContrasenaDefecto',
    objeto({
        empresa_id: id,
        configurada: {
            ...booleano,
            description: 'Hay contraseña por defecto (nunca se devuelve ni su hash)',
        },
        actualizada_en: nulable(instante),
        version: {
            ...entero,
            minimum: 0,
            description: '0 si nunca se configuró; envíala al guardar (409 si cambió)',
        },
    }),
)

export const ClienteContrasenaPortal = definirEsquema(
    'ClienteContrasenaPortal',
    objeto({
        cliente_id: id,
        propia: {
            ...booleano,
            description: 'El cliente eligió su contraseña; false = entra con la por defecto de su empresa',
        },
        actualizada_en: nulable(instante),
        defecto_configurada: {
            ...booleano,
            description:
                'Alguna de sus empresas tiene contraseña por defecto (si no y sin propia, solo entra con código)',
        },
        sesiones_cerradas: {
            ...entero,
            minimum: 0,
            description: 'Sesiones del portal que cerró la restauración (0 en la lectura)',
        },
    }),
)

export const PortalContacto = definirEsquema(
    'PortalContacto',
    objeto({
        nombre: texto,
        nit_cui: nulable(texto),
        email: nulable(texto),
        telefono: nulable(texto),
        movil: nulable(texto),
        canal_preferido: enumerado(['correo', 'telegram', 'whatsapp']),
        telegram_vinculado: booleano,
        version: { ...entero, minimum: 1, description: 'Envíala al editar (409 si cambió)' },
    }),
)

export const PortalTelegramEmpresa = definirEsquema(
    'PortalTelegramEmpresa',
    objeto({
        empresa: PortalMarcaEmpresa,
        disponible: {
            ...booleano,
            description: 'La empresa tiene bot (el suyo o el global): se pide el código con su `empresa_id`',
        },
        bot: nulable({ ...texto, description: 'Usuario del bot de la empresa sin @' }),
        vinculado: { ...booleano, description: 'El bot de esta empresa ya le puede escribir al cliente' },
    }),
)

export const PortalTelegram = definirEsquema(
    'PortalTelegram',
    objeto({
        vinculado: { ...booleano, description: 'El cliente tiene un chat de Telegram vinculado' },
        disponible: { ...booleano, description: 'Hay bot global configurado: se puede pedir un enlace' },
        bot: nulable({ ...texto, description: 'Usuario del bot global sin @' }),
        empresas: {
            ...lista(PortalTelegramEmpresa),
            description:
                'Una por empresa con servicios vigentes del cliente (vinculación por bot, `contratos/telegram.md` ' +
                '"Varios bots"). Con varias, el portal muestra una tarjeta por empresa',
        },
    }),
)

export const PortalWhatsapp = definirEsquema(
    'PortalWhatsapp',
    objeto({
        visible: {
            ...booleano,
            description:
                'WhatsApp encendido en notify (`whatsapp.activo`) para alguna empresa con servicios vigentes del ' +
                'cliente. En `false` el portal no muestra la casilla y los demás campos van vacíos',
        },
        disponible: {
            ...booleano,
            description:
                'Además, el conector Iris está activo con contrato ≥ 0.6.0. En `false` el portal muestra el error ' +
                'con «Reintentar» y no pinta la casilla',
        },
        motivo: nulable({ ...texto, description: 'Texto para el cliente cuando no está disponible' }),
        empresas: { ...lista(PortalMarcaEmpresa), description: 'Empresas con WhatsApp encendido' },
        estado: {
            ...nulable(enumerado(['acepta', 'baja'])),
            description:
                'Último estado de contacto por WhatsApp conocido en Argos (el registro vive en Iris). `null`: el ' +
                'cliente nunca eligió (no recibe avisos por WhatsApp)',
        },
        ocurrido_en: nulable(instante),
        origen: {
            ...nulable(texto),
            description:
                '`argos_portal`, `argos_panel`, o con una baja dada en Iris `iris_cliente`, `iris_agente`, `iris_vigente`',
        },
        baja_de_iris: {
            ...booleano,
            description: 'La baja vigente la dio el cliente (o un agente) en la conversación de Iris',
        },
        entrega: {
            ...nulable(enumerado(['pendiente', 'enviado', 'fallido'])),
            description:
                'Entrega a Iris de la última marca hecha en Argos (`null` si el estado vigente vino de Iris). ' +
                '`fallido`: Iris no la registró; el portal ofrece reintentar',
        },
    }),
)

export const PortalVinculoTelegram = definirEsquema(
    'PortalVinculoTelegram',
    objeto({
        codigo: {
            ...texto,
            description:
                'Código de un solo uso (10 caracteres A-Z 2-9) para escribir `/start <código>` a mano',
        },
        enlace: { ...texto, description: 'https://t.me/<bot>?start=<código>' },
        bot: { ...texto, description: 'Usuario del bot sin @' },
        vence_en: instante,
        empresa_id: { ...nulable(id), description: 'Empresa cuyo bot se vincula (null = el bot global)' },
    }),
)

/**
 * Servicio adicional activo de un servicio (contrato `adicionales.md`), como lo ve el cliente:
 * nombre, identificador (usuario o correo de la cuenta) y modalidad. Nunca la credencial: ni
 * siquiera si tiene una.
 */
export const PortalAdicional = definirEsquema(
    'PortalAdicional',
    objeto({
        id,
        nombre: texto,
        identificador: { ...nulable(texto), description: 'Usuario de IPTV, correo de la cuenta…' },
        modalidad: {
            ...enumerado(['incluido', 'cortesia', 'cobrado']),
            description: '`incluido` en el plan, de `cortesia` (sin cobro) o `cobrado` aparte (`precio`)',
        },
        precio: { ...nulable(Dinero), description: 'Precio mensual; solo con `cobrado`' },
        bloqueado: {
            ...booleano,
            description: 'Bloqueado por la suspensión del servicio; vuelve solo al reactivarse',
        },
    }),
)

export const PortalServicio = definirEsquema(
    'PortalServicio',
    objeto({
        id,
        estado: EstadoServicio,
        plan: nulable(texto),
        plan_tipo: {
            ...nulable(enumerado([...TIPOS_PLAN])),
            description: 'Tipo del plan: residencial, empresarial o dedicado (null sin plan)',
        },
        adicionales: {
            ...lista(PortalAdicional),
            description: 'Servicios adicionales activos (streaming, IPTV…), sin la credencial',
        },
        direccion: nulable(texto),
        promesa_activa: booleano,
        monto_adeudado: Dinero,
        empresa: { ...PortalMarcaEmpresa, description: 'Empresa que factura este servicio' },
    }),
)

export const PortalFacturaPendiente = definirEsquema(
    'PortalFacturaPendiente',
    objeto({
        id,
        numero: { ...texto, description: 'Serie-número FEL si está certificada; si no, número del aviso' },
        servicio_id: nulable(id),
        vence_en: fecha,
        estado: enumerado(['emitida', 'parcial', 'vencida']),
        vencida: {
            ...booleano,
            description: 'Vencida o con fecha de vencimiento anterior a hoy (Guatemala)',
        },
        total: Dinero,
        saldo: { ...Dinero, description: 'total - pagado' },
    }),
)

/**
 * Bonificación (decisión del PM: nunca una factura de Q0): un periodo que el cliente no paga (mes
 * gratis, descuento del 100 %, canje, cargo sin costo). Sin montos ni documento ni motivo interno.
 */
export const PortalBonificacion = definirEsquema(
    'PortalBonificacion',
    objeto({
        id,
        empresa: { ...PortalMarcaEmpresa, description: 'Empresa que bonificó el periodo' },
        servicio_id: nulable(id),
        periodo: { ...fecha, description: 'Primer día del periodo bonificado' },
        concepto: { ...texto, description: 'Qué se bonificó, sin el motivo interno' },
        origen: enumerado(ORIGENES_BONIFICACION),
        created_at: instante,
    }),
)

export const PortalCuentaEmpresa = definirEsquema(
    'PortalCuentaEmpresa',
    objeto({
        empresa: PortalMarcaEmpresa,
        saldo: {
            ...Dinero,
            description: 'Saldo del cliente con esta empresa (auxiliar CxC de su libro; positivo = debe)',
        },
        saldo_a_favor: { ...Dinero, description: 'Anticipos del cliente en esta empresa' },
        facturas_pendientes: {
            ...lista(PortalFacturaPendiente),
            description: 'Emitidas, parciales y vencidas de esta empresa, la más antigua primero',
        },
        bonificaciones: {
            ...lista(PortalBonificacion),
            description:
                'Periodos bonificados recientes (este mes y los dos anteriores), el más reciente primero',
        },
    }),
)

export const PortalCuenta = definirEsquema(
    'PortalCuenta',
    objeto({
        cliente: PortalContacto,
        servicios: lista(PortalServicio),
        monto_adeudado: {
            ...Dinero,
            description:
                'Saldo pendiente de todos los servicios (solo informativo con varias empresas: cada una cobra lo suyo)',
        },
        empresa_principal: {
            ...PortalMarcaEmpresa,
            description: 'Empresa con más servicios sin retirar (encabezado, título y manifiesto)',
        },
        empresas: {
            ...lista(PortalCuentaEmpresa),
            description:
                'Una sección por empresa con facturas, movimientos o anticipos del cliente (estado de cuenta ' +
                'de A3): cada NIT cobra lo suyo. La principal del cliente primero; luego por id',
        },
    }),
)

/** DTE certificado de un documento (contrato `localizacion-fiscal.md` §8). */
export const PortalDte = definirEsquema(
    'PortalDte',
    objeto({
        tipo_dte: { ...texto, description: 'Tipo de DTE de la SAT: FACT, FCAM, NDEB, NCRE…' },
        estado: {
            ...enumerado(['certificado', 'anulacion_pendiente', 'anulado']),
            description:
                'certificado; anulacion_pendiente (sigue vigente hasta que la SAT confirme); anulado ante la SAT',
        },
        autorizacion: { ...texto, description: 'Número de autorización (UUID de la SAT)' },
        serie: nulable(texto),
        numero: nulable(texto),
        certificado_en: nulable(instante),
        xml_disponible: { ...booleano, description: 'Se puede descargar el XML certificado' },
    }),
)

const ReferenciaFactura = objeto({
    id,
    numero: { ...texto, description: 'Serie-número FEL o número del aviso' },
})

export const PortalFactura = definirEsquema(
    'PortalFactura',
    objeto({
        id,
        numero: { ...texto, description: 'Serie-número FEL si está certificada; si no, número del aviso' },
        documento: {
            ...enumerado(['aviso_cobro', 'factura', 'nota_debito']),
            description:
                'factura (nota_debito para la mora) solo cuando su DTE está certificado; aviso_cobro mientras tanto',
        },
        tipo: enumerado(['servicio', 'mora']),
        servicio_id: nulable(id),
        periodo: fecha,
        emitida_en: instante,
        vence_en: fecha,
        estado: {
            ...enumerado(['emitida', 'parcial', 'pagada', 'vencida', 'anulada', 'castigada', 'acreditada']),
            description:
                'Las facturas por_certificar (FEL obligatoria con emitir) no salen en el portal. ' +
                'acreditada: cubierta entera por notas de crédito internas. castigada: dada de baja ' +
                'como incobrable; ya no se cobra a la factura (saldo 0.00)',
        },
        subtotal: Dinero,
        iva: Dinero,
        total: Dinero,
        pagado: { ...Dinero, description: 'Cubierto: pagos, saldos a favor y notas de crédito' },
        acreditado: { ...Dinero, description: 'Parte de pagado que viene de notas de crédito vigentes' },
        saldo: {
            ...Dinero,
            description:
                'total - pagado solo si está emitida, parcial o vencida; 0.00 en cualquier otro estado',
        },
        fel_uuid: {
            ...nulable(texto),
            description: 'Autorización del DTE certificado (igual a dte.autorizacion)',
        },
        fel_serie: nulable(texto),
        fel_numero: nulable(texto),
        dte: { ...nulable(PortalDte), description: 'DTE certificado; null mientras es aviso de cobro' },
        sustituida: { ...booleano, description: 'Otra factura la reemplazó (billing.sustituciones)' },
        sustituida_por: {
            ...nulable(ReferenciaFactura),
            description: 'La factura que la reemplaza, si ya es visible en el portal',
        },
        sustituye_a: { ...nulable(ReferenciaFactura), description: 'La factura a la que reemplaza' },
        empresa: { ...PortalMarcaEmpresa, description: 'Empresa que emite la factura' },
    }),
)

export const PortalNotaCredito = definirEsquema(
    'PortalNotaCredito',
    objeto({
        id,
        numero: { ...texto, description: 'Serie-número de la NCRE certificada; si no, número interno' },
        documento: {
            ...enumerado(['nota_credito', 'ncre']),
            description: 'ncre cuando su DTE está certificado; nota_credito (interna) mientras tanto',
        },
        factura_id: id,
        factura_numero: texto,
        servicio_id: nulable(id),
        fecha,
        subtotal: Dinero,
        iva: Dinero,
        monto: { ...Dinero, description: 'Lo que la nota acredita a la factura' },
        motivo: texto,
        estado: {
            ...enumerado(['vigente', 'anulada']),
            description: 'anulada: la SAT rechazó su NCRE y el monto volvió al saldo de la factura',
        },
        dte: nulable(PortalDte),
        empresa: { ...PortalMarcaEmpresa, description: 'Empresa de la factura acreditada' },
    }),
)

export const PortalFacturaLinea = definirEsquema(
    'PortalFacturaLinea',
    objeto({
        concepto: texto,
        cantidad: { ...texto, description: 'Decimal con hasta 3 decimales' },
        precio_unitario: Dinero,
        iva: Dinero,
        total: Dinero,
    }),
)

export const PortalFacturaDetalle = definirEsquema('PortalFacturaDetalle', {
    allOf: [PortalFactura, objeto({ lineas: lista(PortalFacturaLinea) })],
})

export const PortalPago = definirEsquema(
    'PortalPago',
    objeto({
        id,
        metodo: enumerado(METODOS_PAGO),
        monto: Dinero,
        referencia: nulable(texto),
        estado: enumerado(['registrado', 'pendiente_verificacion', 'anulado']),
        created_at: instante,
        aplicaciones: lista(objeto({ factura_id: id, monto: Dinero })),
    }),
)

export const PortalPromesa = definirEsquema(
    'PortalPromesa',
    objeto({
        id,
        servicio_id: id,
        vence_en: instante,
        monto: {
            ...Dinero,
            description: 'Total vencido al crearla (regla facturas) o el prometido (legado)',
        },
        regla_cumplimiento: {
            ...enumerado(REGLAS_CUMPLIMIENTO),
            description:
                'facturas: se cumple al pagar todas las de `facturas`. monto (legado): al pagar el monto',
        },
        facturas: { ...lista(FacturaPromesa), description: 'Facturas que cubre (vacía con la regla monto)' },
        estado: enumerado([
            'activa',
            'cumplida',
            'incumplida',
            'cancelada',
            'pendiente_aprobacion',
            'rechazada',
        ]),
        canal: enumerado(['portal', 'ia', 'operador', 'supervisor']),
        created_at: instante,
    }),
)

export const PortalCondicionesPromesa = definirEsquema(
    'PortalCondicionesPromesa',
    objeto({
        disponible: { ...booleano, description: 'Se puede enviar una solicitud ahora' },
        motivo: { ...nulable(texto), description: 'Por qué no está disponible, en palabras del cliente' },
        promesa_abierta: nulable(
            objeto({
                estado: enumerado(['activa', 'pendiente_aprobacion']),
                vence_en: instante,
                monto: Dinero,
            }),
        ),
        fecha_minima: { ...nulable(fecha), description: 'Primer día de pago admitido (hoy en Guatemala)' },
        fecha_maxima: {
            ...nulable(fecha),
            description:
                'Último día de pago admitido: plazo máximo del canal portal y antes de la siguiente factura',
        },
        plazo_max_dias: nulable({ ...entero, minimum: 0 }),
        monto_promesa: {
            ...nulable(Dinero),
            description:
                'Lo que cubriría la promesa si se crea ahora: todo lo vencido (facturas y mora). El cliente no lo escribe',
        },
        facturas: {
            ...lista(FacturaCubierta),
            description:
                'Facturas vencidas que cubriría, la más antigua primero. La promesa se cumple cuando todas quedan pagadas',
        },
        abono_inicial: {
            ...nulable(
                objeto({
                    porcentaje: { ...entero, minimum: 1, maximum: 100 },
                    requerido: Dinero,
                    abonado: Dinero,
                    faltante: Dinero,
                }),
            ),
            description: 'La plantilla exige abonar este porcentaje de la deuda antes de prometer',
        },
        deuda_maxima: {
            ...nulable(
                objeto({
                    maximo: Dinero,
                    vencida: Dinero,
                    faltante: {
                        ...Dinero,
                        description: 'Lo que hay que pagar para quedar dentro del máximo',
                    },
                }),
            ),
            description: 'La plantilla no admite promesas con más deuda vencida que `maximo`',
        },
        pago_previo: {
            ...nulable(Dinero),
            description:
                'Lo que el cliente debe pagar antes de que la promesa pueda aprobarse (el mayor faltante entre abono inicial y deuda máxima); null = nada',
        },
        requiere_aprobacion: { ...booleano, description: 'La promesa quedará pendiente de aprobación' },
    }),
)

export const PortalPromesaSolicitada = definirEsquema(
    'PortalPromesaSolicitada',
    objeto({
        id,
        resultado: enumerado(['aprobada', 'rechazada', 'pendiente_aprobacion']),
        vence_en: instante,
        monto: { ...Dinero, description: 'Total vencido que cubre la promesa (lo calcula Argos)' },
        facturas: {
            ...lista(FacturaCubierta),
            description: 'Facturas que cubre; se cumple cuando todas quedan pagadas',
        },
        motivo: { ...texto, description: 'Resultado en palabras del cliente (nunca el código de la regla)' },
        corregible: {
            ...booleano,
            description:
                'Rechazada por una regla que se cumple con otra fecha (plazo o próxima factura). Si es false, ' +
                'cambiar la fecha no sirve: el portal ofrece el contacto',
        },
        servicio_estado: {
            ...nulable(EstadoServicio),
            description: 'Estado del servicio tras la promesa (solo si quedó aprobada)',
        },
    }),
)

/*
|--------------------------------------------------------------------------
| Configuración de empresa (tarea 9)
|--------------------------------------------------------------------------
*/

const camposEmpresa = {
    nombre: texto,
    nit: nulable(texto),
    direccion: nulable(texto),
    telefono: nulable(texto),
    telefono_alterno: nulable(texto),
    whatsapp: { ...nulable(texto), description: 'Número de WhatsApp tal como se marca (p. ej. "5555-1234")' },
    correo: nulable(texto),
    horario: { ...nulable(texto), description: 'Texto libre: "Lunes a viernes de 8:00 a 17:00"' },
    instrucciones_pago: { ...nulable(texto), description: 'Texto que acompaña los datos de depósito' },
}

export const Empresa = definirEsquema(
    'Empresa',
    objeto({
        ...camposEmpresa,
        version: {
            ...entero,
            minimum: 0,
            description: '0 = valores por defecto (nunca se guardó). Envíala al editar (409 si cambió)',
        },
    }),
)

export const CuentaDeposito = definirEsquema(
    'CuentaDeposito',
    objeto({
        id: { ...id, description: 'Se envía como `cuenta_bancaria_id` al subir un comprobante' },
        banco: texto,
        alias: { ...texto, description: 'Nombre visible de la cuenta (p. ej. "Monetaria ArgosIsp")' },
        numero: texto,
        moneda: enumerado(['GTQ', 'USD']),
    }),
)

export const EmpresaPublica = definirEsquema(
    'EmpresaPublica',
    objeto({
        id: { ...id, description: 'Empresa de la que son estos datos' },
        logo_url: {
            ...nulable(texto),
            description: 'Logo por el mismo origen del portal; null sin logo',
        },
        ...camposEmpresa,
        razon_social: {
            ...nulable(texto),
            description:
                'Nombre legal (razón social) de la empresa, como aparece en su NIT; null si no se configuró. Lo usan las políticas del portal (/privacidad, /terminos, /eliminar-datos)',
        },
        cuentas_deposito: {
            ...lista(CuentaDeposito),
            description:
                'Cuentas bancarias activas en quetzales de ESTA empresa para depósito (fuente: billing.cuentas_bancarias de A3; las de USD no se muestran). Vacía = no se muestran',
        },
        pago_en_linea: {
            ...booleano,
            description: 'Hay pasarela de pago en línea configurada (el botón "Pagar en línea" se habilita)',
        },
    }),
)

/*
|--------------------------------------------------------------------------
| Documentos (tarea 8)
|--------------------------------------------------------------------------
*/

export const VariableDocumento = definirEsquema(
    'VariableDocumento',
    objeto({ nombre: texto, descripcion: texto }),
)

const TipoDocumento = {
    ...enumerado(['aviso_cobro', 'nota_credito', 'recibo_cobro']),
    description:
        'aviso_cobro (también la factura FEL), nota_credito (también la NCRE) o recibo_cobro (comprobante de cobro)',
}

const FormatoDocumento = {
    ...enumerado(['carta', 'pos_80']),
    description: 'carta (hoja carta) o pos_80 (rollo térmico de 80 mm; el alto sale del contenido)',
}

const camposPlantilla = {
    tipo: TipoDocumento,
    nombre: {
        ...texto,
        description: 'Nombre para elegirla al imprimir («Carta», «POS 80 mm»); único por tipo',
    },
    formato: FormatoDocumento,
    predeterminada: {
        ...booleano,
        description: 'La que usan el portal, el correo y los procesos automáticos (una por tipo)',
    },
    activa: { ...booleano, description: 'Se ofrece al imprimir; una desactivada no se puede pedir' },
    de_fabrica: {
        ...booleano,
        description: 'Usa la plantilla de fábrica de su tipo y formato (sigue a la versión instalada)',
    },
}

export const PlantillaDocumentoFabrica = definirEsquema(
    'PlantillaDocumentoFabrica',
    objeto({
        tipo: TipoDocumento,
        formato: FormatoDocumento,
        html: { ...texto, description: 'HTML de fábrica de la versión instalada (con el bloque FEL)' },
        variables: lista(VariableDocumento),
    }),
)

export const PlantillaDocumentoResumen = definirEsquema(
    'PlantillaDocumentoResumen',
    objeto({
        id,
        ...camposPlantilla,
        version: { ...entero, minimum: 1, description: 'Envíala al editar, predeterminar o desactivar' },
        updated_at: instante,
    }),
)

export const PlantillaDocumento = definirEsquema(
    'PlantillaDocumento',
    objeto({
        id: {
            ...nulable(id),
            description: 'null: la de fábrica en carta, porque el tipo aún no tiene predeterminada guardada',
        },
        ...camposPlantilla,
        html: { ...texto, description: 'HTML con variables Mustache (`{{factura.total}}`)' },
        version: {
            ...entero,
            minimum: 0,
            description: '0 = plantilla de fábrica (nadie la ha guardado). Envíala al editar',
        },
        updated_at: nulable(instante),
        variables: lista(VariableDocumento),
    }),
)

/*
|--------------------------------------------------------------------------
| Comprobantes de depósito (tarea 5)
|--------------------------------------------------------------------------
*/

export const PortalBanco = definirEsquema('PortalBanco', objeto({ id, nombre: texto }))

export const PortalComprobante = definirEsquema(
    'PortalComprobante',
    objeto({
        id,
        servicio_id: nulable(id),
        metodo: enumerado(['deposito', 'transferencia', 'ach', 'remesa']),
        cuenta_destino: { ...texto, description: 'Banco y alias de la cuenta: "Banrural · Monetaria"' },
        banco_origen: {
            ...nulable(texto),
            description: 'Banco desde el que transfirió (transferencia y ACH)',
        },
        referencia: texto,
        monto: Dinero,
        fecha_deposito: fecha,
        archivo_tipo: enumerado(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
        archivo_nombre: nulable(texto),
        estado: enumerado(['pendiente', 'aprobado', 'rechazado']),
        motivo_rechazo: { ...nulable(texto), description: 'Por qué se rechazó (lo escribe quien lo revisó)' },
        created_at: instante,
        verificado_en: nulable(instante),
    }),
)

/*
|--------------------------------------------------------------------------
| Pago en línea (semana 2)
|--------------------------------------------------------------------------
*/

export const PortalPagoEnLinea = definirEsquema(
    'PortalPagoEnLinea',
    objeto({
        id: { ...id, description: 'Cobro en línea; el retorno es `/corte?pago=<id>`' },
        estado: enumerado(['pendiente', 'pagado', 'fallido', 'expirado']),
        monto: Dinero,
        url_pago: {
            ...nulable(texto),
            description: 'Página de pago del proveedor (solo mientras el cobro está pendiente)',
        },
        expira_en: nulable(instante),
        pagado_en: nulable(instante),
    }),
)

/*
|--------------------------------------------------------------------------
| Anuncios (contrato `anuncios.md`)
|--------------------------------------------------------------------------
*/

const LUGAR_ANUNCIO = enumerado(['portal_inicio', 'pagina_corte'])

const BotonAnuncio = nulable(
    objeto({
        texto: texto,
        url: { ...texto, description: '`http(s)://…` o ruta del portal que empieza con `/`' },
    }),
)

export const Anuncio = definirEsquema(
    'Anuncio',
    objeto({
        id,
        empresa_id: id,
        titulo: texto,
        texto: { ...texto, description: 'Texto plano, sin HTML' },
        imagen: nulable(
            objeto({
                url: { ...texto, description: '`/api/v1/anuncios/:id/imagen?v=…` (con sesión del panel)' },
                tipo: enumerado(['image/png', 'image/jpeg', 'image/webp']),
                ancho: entero,
                alto: entero,
                alt: nulable(texto),
            }),
        ),
        boton: BotonAnuncio,
        inicio: nulable(instante),
        fin: nulable(instante),
        audiencia: enumerado(['todos', 'suspendidos', 'con_puntos', 'al_dia']),
        lugares: lista(LUGAR_ANUNCIO),
        orden: entero,
        estado: enumerado(['borrador', 'publicado', 'archivado']),
        vigente: { ...booleano, description: 'Publicado y dentro de su vigencia ahora mismo' },
        publicado_en: nulable(instante),
        archivado_en: nulable(instante),
        creado_por: nulable(id),
        version: { type: 'integer', minimum: 1, description: 'Control optimista: envíala al editar' },
        created_at: instante,
        updated_at: instante,
    }),
)

/** Lo que el portal pinta: sin estado, audiencia ni datos internos. */
export const PortalAnuncio = definirEsquema(
    'PortalAnuncio',
    objeto({
        id,
        empresa_id: id,
        titulo: texto,
        texto: { ...texto, description: 'Texto plano: mostrar como texto, nunca como HTML' },
        imagen: nulable(
            objeto({
                url: { ...texto, description: '`/api/v1/portal/anuncios/:id/imagen?v=…` (mismo origen)' },
                ancho: entero,
                alto: entero,
                alt: texto,
            }),
        ),
        boton: BotonAnuncio,
    }),
)

export const MetricasAnuncio = definirEsquema(
    'MetricasAnuncio',
    objeto({
        anuncio_id: id,
        vistas: {
            ...entero,
            description: 'Visitantes distintos que lo vieron (uno por sesión del navegador)',
        },
        clics: { ...entero, description: 'Visitantes distintos que tocaron su botón' },
        por_lugar: lista(objeto({ lugar: LUGAR_ANUNCIO, vistas: entero, clics: entero })),
        por_dia: lista(objeto({ dia: fecha, vistas: entero, clics: entero })),
    }),
)

/** Nodo portal remoto (`contratos/nodo-portal.md`). Nunca expone el token ni su hash. */
export const NodoPortal = definirEsquema(
    'NodoPortal',
    objeto({
        id,
        nombre: { ...texto, description: 'Identificador del nodo (`^[a-z0-9][a-z0-9-]{0,62}$`)' },
        ultimo_uso: {
            ...nulable(instante),
            description: 'Última petición del nodo (se actualiza cada minuto)',
        },
        ultima_ip: { ...nulable(texto), description: 'IP desde la que llamó el nodo la última vez' },
        revocado_en: nulable(instante),
        creado_por: nulable(id),
        created_at: instante,
    }),
)

export const NodoPortalCreado = definirEsquema(
    'NodoPortalCreado',
    objeto({
        token: {
            type: 'string',
            pattern: '^argn_[A-Za-z0-9]{43}$',
            description:
                'Se muestra una sola vez; va en NODO_PORTAL_TOKEN del nodo (cabecera X-Argos-Nodo-Token)',
        },
        datos: NodoPortal,
    }),
)

/** Vistas del CLI (`argosisp nodo-portal`, `/internal/nodos-portal`; contrato `nodo-portal.md` §4). */
export const NodoPortalInterno = definirEsquema(
    'NodoPortalInterno',
    objeto({
        nombre: texto,
        creado_en: instante,
        ultimo_uso_en: nulable(instante),
        revocado_en: nulable(instante),
    }),
)

export const NodoPortalInternoCreado = definirEsquema(
    'NodoPortalInternoCreado',
    objeto({
        nombre: texto,
        token: { type: 'string', pattern: '^argn_[A-Za-z0-9]{43}$', description: 'Se muestra una sola vez' },
        creado_en: instante,
    }),
)

export const NodoPortalInternoRevocado = definirEsquema(
    'NodoPortalInternoRevocado',
    objeto({ nombre: texto, revocado_en: instante }),
)

/*
|--------------------------------------------------------------------------
| Puntos de lealtad en el portal (contrato `lealtad.md` §12)
|--------------------------------------------------------------------------
*/

export const PortalPuntosEmpresa = definirEsquema(
    'PortalPuntosEmpresa',
    objeto({
        empresa: { ...PortalMarcaEmpresa, description: 'Empresa del programa (los puntos son por NIT)' },
        programa: objeto({
            nombre: texto,
            terminos: { ...texto, description: 'Términos publicados del programa (texto plano)' },
            minimo_canje: { ...entero, description: 'Saldo mínimo para canjear' },
            vencimiento_meses: { ...nulable(entero), description: 'null = los puntos no vencen' },
            aviso_vencimiento_dias: entero,
            canje_portal: { ...booleano, description: 'El cliente puede canjear desde el portal' },
        }),
        saldo: { ...entero, description: 'Puede ser negativo tras un reverso; entonces no canjea' },
        por_vencer: { ...entero, description: 'Puntos que vencen dentro del aviso del programa' },
        proximo_vencimiento: nulable(fecha),
        vencen_pronto: lista(objeto({ puntos: entero, vence_en: fecha })),
        movimientos: {
            ...lista(
                objeto({
                    id,
                    tipo: enumerado(TIPOS_MOVIMIENTO),
                    origen_tipo: enumerado(ORIGENES_MOVIMIENTO),
                    puntos: { ...entero, description: 'Con signo: positivo gana, negativo sale' },
                    servicio_id: nulable(id),
                    vence_en: nulable(fecha),
                    created_at: instante,
                }),
            ),
            description: 'Los últimos 20, del más reciente; sin motivos internos ni valores contables',
        },
    }),
)

export const PortalPremio = definirEsquema(
    'PortalPremio',
    objeto({
        id,
        empresa_id: id,
        tipo: enumerado(TIPOS_PREMIO),
        nombre: texto,
        costo_puntos: entero,
        descuento_tipo: nulable(enumerado(TIPOS_DESCUENTO)),
        descuento_valor: nulable(Dinero),
        tope: nulable(Dinero),
        dias: { ...nulable(entero), description: 'Días de la mejora de plan' },
        plan_destino: { ...nulable(texto), description: 'Nombre del plan de la mejora' },
        agotado: booleano,
        canjeable: { ...booleano, description: 'Para la tarjeta; la acción `lealtad.canjear` decide' },
        motivo_no_canjeable: nulable(
            enumerado(['canje_desactivado', 'puntos_insuficientes', 'agotado', 'no_disponible_en_portal']),
        ),
        faltan: {
            ...entero,
            description: 'Puntos que faltan (el mayor entre costo y mínimo, menos el saldo)',
        },
    }),
)

export const PortalCanje = definirEsquema(
    'PortalCanje',
    objeto({
        id,
        empresa_id: id,
        servicio_id: id,
        premio_nombre: texto,
        tipo: enumerado(TIPOS_PREMIO),
        puntos: entero,
        estado: {
            ...enumerado(ESTADOS_CANJE),
            description: '`reservado`: para la próxima factura; `aplicado`; `revertido`; `rechazado`',
        },
        descuento: { ...nulable(Dinero), description: 'Q descontados; null mientras está reservado' },
        aplicado_en: nulable(instante),
        created_at: instante,
    }),
)

/*
|--------------------------------------------------------------------------
| Sorteos en el portal (contrato `lealtad.md` §7 y §12)
|--------------------------------------------------------------------------
*/

export const PortalAvisoSorteo = definirEsquema(
    'PortalAvisoSorteo',
    objeto({
        id,
        empresa_id: id,
        nombre: texto,
        estado: {
            ...enumerado(['bases_publicadas', 'participacion_abierta']),
            description: 'Abierto al público',
        },
        corte_en: { ...nulable(instante), description: 'Hasta cuándo se ganan boletos' },
        fecha_sorteo: nulable(instante),
        premio_principal: { ...nulable(texto), description: 'Nombre del primer premio' },
        premios: { ...entero, description: 'Cuántos premios en total (suma de cantidades)' },
    }),
)

const GanadorPublico = objeto({
    posicion: entero,
    tipo: enumerado(['titular', 'suplente']),
    codigo: { ...texto, description: 'Seudónimo del participante, nunca su nombre' },
    premio_posicion: nulable(entero),
})

export const PortalSorteoPublico = definirEsquema(
    'PortalSorteoPublico',
    objeto({
        id,
        empresa: PortalMarcaEmpresa,
        nombre: texto,
        descripcion: nulable(texto),
        estado: enumerado(ESTADOS_SORTEO),
        inscripcion_desde: nulable(fecha),
        corte_en: nulable(instante),
        fecha_sorteo: nulable(instante),
        lugar: nulable(texto),
        premios: lista(
            objeto({
                posicion: entero,
                nombre: texto,
                cantidad: entero,
                valor: Dinero,
                imagen_url: nulable(texto),
            }),
        ),
        bases: objeto({
            mecanica: nulable(texto),
            regla_participacion: nulable(texto),
            plazo_reclamo_dias: nulable(entero),
            no_reclamados: nulable(texto),
            publicacion_resultados: nulable(texto),
            fuente_valor_publico: {
                ...nulable(texto),
                description: 'De dónde sale el valor público del acto (p. ej. un número de la lotería)',
            },
            resolucion_gobernacion: nulable(texto),
        }),
        bases_hash: { ...texto, description: 'SHA-256 del JSON canónico de las bases y los premios' },
        compromiso: { ...nulable(texto), description: 'SHA-256 de la semilla, publicado con las bases' },
        motivo_cancelacion: nulable(texto),
        verificable: { ...booleano, description: 'Ya se ejecutó: hay datos para recalcular el resultado' },
        ganadores: { ...nulable(lista(GanadorPublico)), description: 'Solo después de ejecutar' },
    }),
)

/** Configuración del portal de corte (`core.portal_corte`, global; `GET/PUT /corte/configuracion`). */
export const PortalCorte = definirEsquema(
    'PortalCorte',
    objeto({
        portal_v4: {
            ...nulable(texto),
            description:
                'IPv4 a la que el dst-nat de los routers manda el HTTP de los suspendidos (`to-addresses`). null = ' +
                'se deduce de `portal_url` (su IP, o su nombre resuelto desde el servidor en cada reconciliación)',
        },
        portal_v6: {
            ...nulable(texto),
            description:
                'IPv6 del portal para el NAT de IPv6. null = el HTTP por IPv6 de un suspendido recibe reset y el ' +
                'equipo cae a IPv4',
        },
        portal_puerto: {
            ...entero,
            minimum: 1,
            maximum: 65535,
            description:
                'Puerto del dst-nat (`to-ports`): 80, u 8088 con el puerto dedicado del Caddy de Argos',
        },
        modo_suspension: {
            ...enumerado(['desconectar', 'coa']),
            description:
                'Cómo se suspende una sesión PPPoE con RADIUS: `desconectar` (Disconnect-Request: reconecta con el ' +
                'perfil de corte y sin las conexiones abiertas; recomendado) o `coa` (CoA sin reconectar). Lo aplica ' +
                'el servicio coa desde la siguiente suspensión',
        },
        origen: {
            ...enumerado(['configuracion', 'entorno']),
            description:
                '`entorno`: nunca se guardó; los valores son los de las variables de antes (`ROUTERS_SERVICIO_PORTAL_*`, ' +
                '`COA_SUSPENDER`). `configuracion`: guardada; el entorno ya no se lee',
        },
        portal_url: {
            ...nulable(texto),
            description:
                '`PORTAL_URL_PUBLICA` del servidor (solo lectura): de ahí sale la IPv4 si `portal_v4` es null',
        },
        version: {
            ...entero,
            minimum: 0,
            description: '0 = nunca se guardó. Envíala al editar (409 si cambió)',
        },
        updated_at: nulable(instante),
    }),
)
