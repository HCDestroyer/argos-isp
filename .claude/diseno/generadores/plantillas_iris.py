# Plantillas de WhatsApp de Iris (A52) · propuesta de A4, 12 dic 2026: NADA de esto es regla hasta que el PM lo apruebe.
# Pantalla de solo lectura: qué avisos de Argos salen por WhatsApp con una plantilla aprobada por Meta y cuáles salen con
# el texto de Argos (correo y Telegram). Las plantillas se editan y se aprueban solo en Iris (decisión 26 del PM).
#
# Dónde vive: Ajustes › Comunicación e integraciones › «Plantillas de WhatsApp» (/configuracion/plantillas-whatsapp),
# justo después de «Plantillas de avisos», con enlaces desde Canales de aviso › WhatsApp por Iris y desde Integraciones › Iris.
#
# API: GET /api/v1/integraciones/iris/plantillas-whatsapp (PR #417, rama agente/a6-plantillas-iris; permiso
# notificaciones.ver_plantillas_iris; contrato Iris 0.13.0 §6.7 y capacidades.mensajeria de 0.15.0 §13.3).
#
#   PlantillasIris        escritorio 1280: lista por aviso, plantillas con problemas, detalle con vista previa,
#                         todas las plantillas, qué significa cada estado, Iris apagado, errores con «Reintentar» y cargando
#                         (estado {"v":"ok"|"pro"|"det"|"detpro"|"off"|"err"|"car"}, {"e":"504"|"502"|"ver"|"emp"},
#                         {"t":"av"|"pl"}, {"m":"no"|"ley"}, {"tema":"osc"}, {"cap":1} quita la caja de estados)
#   PlantillasIrisMovil   teléfono 390: lista, con problemas, detalle, Iris apagado, error y cargando
#                         (estado {"p":"lista"|"pro"|"det"|"off"|"err"|"car"}, {"tema":"osc"}, {"cap":1})
#
# La marca violeta «◆» = API que falta. Uso: python3 plantillas_iris.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 plantillas_iris.py
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de pendientes_1203.py hasta el final de «1 · Importar» (encabezado de dos cápsulas, isla, marco del teléfono,
# alertas, chips, modo oscuro); sus tableros se escriben en una carpeta temporal y después se vuelve a la carpeta real.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pend1203-')
_src = open(os.path.join(_GEN, 'pendientes_1203.py')).read()
exec(_src.split('# =====================================================================================\n# 2 · TARJETA')[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

for _k, _v in {
    'wa': '<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z"/>',
    'mail': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    'enviar': '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
    'plug': '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>',
    'nube_x': '<path d="M7 18a5 5 0 0 1-.6-9.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/><path d="m10 11 4 4M14 11l-4 4"/>',
    'version': '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>',
    'edif': '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01"/>',
    'apel': '<path d="M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
    'tope': '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    'apag': '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    'puntos': '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    'mensaje': '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    'campana': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>',
    'bloques': '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
}.items():
    ic.setdefault(_k, _v)

CSS_P = '''
.ni{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:10px;font-size:13.5px;color:#334155;cursor:pointer}
.ni.on{background:#EEF2FF;color:#3730A3;font-weight:600}
.ng{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:12px 10px 4px}
.osc .ni{color:#CBD5E1}.osc .ni.on{background:rgba(129,140,248,.16);color:#C7D2FE}.osc .ng{color:#94A3B8}
.grp{display:flex;align-items:center;gap:8px;padding:8px 18px;background:#F8FAFC;border-bottom:1px solid #EEF0F5;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B}
.grp .m2{font-weight:600;letter-spacing:0;text-transform:none}
.osc .grp{background:#0F1524;border-color:#1E2638;color:#94A3B8}
.lr .sub2{display:block;font-size:12px;color:#64748B;font-weight:500;line-height:1.35;margin-top:1px}
.osc .lr .sub2{color:#94A3B8}
.codm{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#94A3B8;font-weight:500}
.osc .codm{color:#64748B}
.can{display:inline-flex;gap:4px}
.can span{width:26px;height:26px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;background:#F1F5F9;color:#CBD5E1}
.can span.on{background:#DCFCE7;color:#15803D}
.osc .can span{background:#0F1524;color:#334155}.osc .can span.on{background:rgba(34,197,94,.16);color:#86EFAC}
.tira{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;flex:0 0 auto}
.kpi2 small{font-size:11.5px;color:#64748B;line-height:1.35}.osc .kpi2 small{color:#94A3B8}
.kpi2 b.ok{color:#15803D}.kpi2 b.wa{color:#B45309}.osc .kpi2 b.ok{color:#4ADE80}.osc .kpi2 b.wa{color:#FBBF24}
/* vista previa estilo chat (solo para mostrar cómo se ve; no es la app de WhatsApp) */
.chat{background:#EFEAE2;border-radius:16px;padding:14px 12px;display:flex;flex-direction:column;gap:6px;position:relative}
.bur{align-self:flex-start;max-width:92%;background:#fff;border-radius:4px 14px 14px 14px;padding:9px 11px 6px;font-size:13.5px;line-height:1.5;color:#111B21;box-shadow:0 1px 1px rgba(11,20,26,.12)}
.bur .hr{display:block;text-align:right;font-size:10.5px;color:#667781;margin-top:2px}
.vr{display:inline-block;background:#E0E7FF;color:#3730A3;border-radius:6px;padding:0 5px;font-weight:600;font-size:12.5px;line-height:1.5}
.osc .chat{background:#0B141A}.osc .bur{background:#1F2C34;color:#E9EDEF;box-shadow:none}.osc .bur .hr{color:#8696A0}
.osc .vr{background:rgba(129,140,248,.22);color:#C7D2FE}
.vleg{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 10px;font-size:12.5px;align-items:center}
.est{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #F1F5F9;font-size:13px;line-height:1.45}
.est:first-child{border-top:0}.osc .est{border-color:#1A2235}
.est .codm{display:block;margin-top:2px}
.vacio2{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:28px;min-height:0}
.vacio2 .ico{width:56px;height:56px;border-radius:18px}
.vacio2 p{margin:0;max-width:460px;font-size:13.5px;line-height:1.55;color:#475569}.osc .vacio2 p{color:#CBD5E1}
.sk{display:block;border-radius:8px;background:linear-gradient(90deg,#EEF0F5 0%,#F6F7FA 50%,#EEF0F5 100%);height:12px}
.osc .sk{background:linear-gradient(90deg,#1A2235 0%,#222B40 50%,#1A2235 100%)}
.gira{animation:gira 1s linear infinite;display:inline-flex}@keyframes gira{to{transform:rotate(360deg)}}
.fc .c{margin-left:2px}
.notav{display:block}
'''

EMPRESA = 'Redes del Valle'
LEIDO = 'hoy 10:42'

# ------------------------------------------------------------------ estados de Meta en lenguaje claro
# (clase, ícono, texto corto, qué significa, ¿se puede usar?)
ESTADOS = {
    'APPROVED': ('ok', 'check', 'Aprobada', 'Meta la aprobó. Los avisos salen por WhatsApp con este texto.', True),
    'FLAGGED': ('wa', 'alerta', 'Aprobada, con aviso de calidad', 'Sigue saliendo, pero muchos clientes la bloquearon o la marcaron. Si empeora, Meta la pausa. Conviene revisarla en Iris.', True),
    'PENDING': ('cy', 'reloj', 'En revisión de Meta', 'Meta la está revisando (suele tardar de minutos a un día). Mientras tanto, el aviso sale con el texto de Argos.', False),
    'REJECTED': ('er', 'x', 'Rechazada por Meta', 'Meta no la aceptó. Hay que corregirla en Iris, donde está el motivo, y enviarla otra vez.', False),
    'PAUSED': ('wa', 'pausa', 'Pausada por Meta', 'Meta la detuvo por quejas de los clientes. Puede volver sola en unas horas o días, o corregirse en Iris.', False),
    'DISABLED': ('er', 'apag', 'Desactivada por Meta', 'Meta la apagó por quejas repetidas. Hay que hacer una nueva en Iris.', False),
    'IN_APPEAL': ('cy', 'apel', 'En apelación', 'Se le pidió a Meta que revise el rechazo. Mientras decide, el aviso sale con el texto de Argos.', False),
    'LIMIT_EXCEEDED': ('ne', 'tope', 'Sin cupo en Meta', 'La cuenta de WhatsApp llegó al máximo de plantillas que permite Meta. Hay que borrar alguna en Iris.', False),
}
DESCONOCIDO = ('ne', 'info', 'Estado desconocido', 'Iris mandó un estado que Argos no conoce. Por seguridad no se usa.', False)
CATEGORIA = {'UTILITY': 'De servicio', 'MARKETING': 'Publicidad', 'AUTHENTICATION': 'Código de acceso'}


def est_chip(e, corto=False):
    cls, ico, txt, _d, _u = ESTADOS.get(e, DESCONOCIDO)
    return chip(cls, ico, txt if not corto else txt.split(',')[0])


# ------------------------------------------------------------------ avisos (§6.3 que pide Argos) en lenguaje claro
# (código, nombre, cuándo sale, grupo, variables con su significado)
VARS = {'monto': 'el monto a pagar', 'moneda': 'la moneda (Q)', 'vence_en': 'la fecha en que vence', 'fecha': 'la fecha del pago',
        'fecha_corte': 'la fecha del corte', 'plan': 'el plan del servicio', 'nombre': 'el nombre del cliente', 'precio_mensual': 'el precio al mes',
        'codigo_cliente': 'el código del cliente', 'reintenta_el': 'cuándo se vuelve a intentar (si hay)', 'concepto': 'el nombre de la suscripción'}
AVISOS = [
    ('factura_por_vencer', 'Factura por vencer', 'Recordatorio antes de que venza', 'cobro', ['monto', 'moneda', 'vence_en']),
    ('factura_vencida', 'Factura vencida', 'El día que vence sin pagar', 'cobro', ['monto', 'moneda', 'vence_en']),
    ('corte_proximo', 'Corte próximo', 'Recordatorio unos días antes del corte', 'cobro', ['monto', 'moneda', 'fecha_corte']),
    ('corte_por_falta_de_pago', 'Servicio cortado por falta de pago', 'Al suspender o limitar por facturas vencidas', 'cobro', ['monto', 'moneda']),
    ('servicio_reactivado', 'Servicio reactivado', 'Cuando vuelve a funcionar después de un corte', 'cobro', []),
    ('pago_recibido', 'Pago recibido', 'Al registrar un pago', 'cobro', ['monto', 'moneda', 'fecha']),
    ('promesa_por_vencer', 'Promesa de pago por vencer', 'Recordatorio antes de que venza la promesa', 'cobro', ['monto', 'moneda', 'vence_en']),
    ('bienvenida_servicio', 'Bienvenida con los datos del servicio', 'Al activar la instalación', 'inst', ['nombre', 'plan', 'precio_mensual', 'moneda', 'codigo_cliente']),
    ('bienvenida', 'Bienvenida corta', 'Al activar la instalación, si Iris no tiene la anterior', 'inst', ['plan']),
    ('debito_fallido', 'Cobro automático rechazado', 'Cuando el banco rechaza el débito de la tarjeta', 'deb', ['monto', 'moneda', 'reintenta_el']),
    ('debito_desactivado', 'Débito automático desactivado', 'Tras varios rechazos, un contracargo o la tarjeta vencida', 'deb', []),
    ('suscripcion_suspendida', 'Suscripción suspendida', 'Cuando se suspende una suscripción por mora', 'deb', ['concepto']),
    ('suscripcion_reactivada', 'Suscripción reactivada', 'Cuando la suscripción vuelve a estar activa', 'deb', ['concepto']),
]
GRUPOS = [('cobro', 'Cobro y corte'), ('inst', 'Instalación'), ('deb', 'Débito automático y suscripciones')]

# textos de la vista previa (lo que Iris guarda en vista_previa, con las variables como {{nombre}})
VISTA = {
    'factura_por_vencer': 'Hola 👋 Te recordamos que tu factura de internet por {{moneda}} {{monto}} vence el {{vence_en}}. Puedes pagar en agencias, por transferencia o en tu portal. ¡Gracias por tu preferencia!',
    'factura_vencida': 'Hola, tu factura por {{moneda}} {{monto}} venció el {{vence_en}}. Para evitar la suspensión del servicio, realiza tu pago lo antes posible. Si ya pagaste, ignora este mensaje.',
    'corte_proximo': 'Hola, tu servicio se suspenderá el {{fecha_corte}} si no se recibe el pago de {{moneda}} {{monto}}. Paga hoy y sigue conectado.',
    'corte_por_falta_de_pago': 'Hola, tu servicio fue suspendido por un saldo pendiente de {{moneda}} {{monto}}. Al pagar se reactiva en minutos.',
    'servicio_reactivado': '¡Listo! Tu servicio de internet ya está activo otra vez. Gracias por tu pago.',
    'pago_recibido': 'Recibimos tu pago de {{moneda}} {{monto}} el {{fecha}}. ¡Gracias!',
    'promesa_por_vencer': 'Hola, tu promesa de pago por {{moneda}} {{monto}} vence el {{vence_en}}. Recuerda pagar a tiempo para no perder el servicio.',
    'bienvenida_servicio': 'Hola {{nombre}}, ¡bienvenido! Tu plan {{plan}} ya está activo. Pagas {{moneda}} {{precio_mensual}} al mes. Tu código de cliente es {{codigo_cliente}}.',
    'debito_fallido': 'No pudimos cobrar {{moneda}} {{monto}} de tu tarjeta. Lo intentaremos otra vez el {{reintenta_el}}.',
    'suscripcion_suspendida': 'Tu suscripción {{concepto}} quedó suspendida por un saldo pendiente.',
    'suscripcion_reactivada': 'Tu suscripción {{concepto}} está activa otra vez.',
}

# plantillas de Iris por caso: código → (nombre, estado, categoría); None = no hay plantilla para ese aviso
PL_OK = {
    'factura_por_vencer': ('aviso_factura_por_vencer', 'APPROVED', 'UTILITY'),
    'factura_vencida': ('factura_vencida_v2', 'APPROVED', 'UTILITY'),
    'corte_proximo': ('corte_proximo', 'APPROVED', 'UTILITY'),
    'corte_por_falta_de_pago': ('corte_falta_de_pago', 'APPROVED', 'UTILITY'),
    'servicio_reactivado': ('servicio_reactivado', 'APPROVED', 'UTILITY'),
    'pago_recibido': ('pago_recibido', 'APPROVED', 'UTILITY'),
    'promesa_por_vencer': ('promesa_por_vencer', 'APPROVED', 'UTILITY'),
    'bienvenida_servicio': ('bienvenida_servicio', 'APPROVED', 'UTILITY'),
    'bienvenida': None,
    'debito_fallido': None,
    'debito_desactivado': None,
    'suscripcion_suspendida': ('suscripcion_cambio', 'APPROVED', 'UTILITY'),
    'suscripcion_reactivada': ('suscripcion_cambio', 'APPROVED', 'UTILITY'),
}
PL_PRO = dict(PL_OK)
PL_PRO.update({
    'corte_proximo': ('corte_proximo_v2', 'PENDING', 'UTILITY'),
    'corte_por_falta_de_pago': ('corte_falta_de_pago', 'FLAGGED', 'UTILITY'),
    'promesa_por_vencer': ('promesa_por_vencer', 'REJECTED', 'UTILITY'),
    'debito_fallido': ('debito_rechazado', 'PAUSED', 'UTILITY'),
    'suscripcion_suspendida': ('suscripcion_suspendida', 'APPROVED', 'UTILITY'),
    'suscripcion_reactivada': ('suscripcion_reactivada', 'IN_APPEAL', 'MARKETING'),
})


def usable(pl):
    return bool(pl) and ESTADOS.get(pl[1], DESCONOCIDO)[4]


def como_sale(pl):
    if usable(pl):
        return chip('ok', 'wa', 'Sale por WhatsApp'), 'Con plantilla aprobada por Meta'
    return chip('ne', 'mail', 'Sale con el texto de Argos'), 'Por correo y Telegram'


def canales_html(pl):
    on = usable(pl)
    return T('<span class="can" aria-label="Canales que Iris declara"><span class="<<a>>" title="WhatsApp"><i:wa:14></span><span title="Correo: lo manda Argos"><i:mail:14></span><span title="Telegram: lo manda Argos"><i:enviar:14></span></span>', a='on' if on else '')


CA = 'minmax(0,1.5fr) minmax(0,1.35fr) minmax(0,1.3fr) 92px 16px'


def filas(pls, sel=None):
    out = ''
    for gk, gn in GRUPOS:
        its = [a for a in AVISOS if a[3] == gk]
        n_wa = sum(1 for a in its if usable(pls[a[0]]))
        out += T('<div class="grp"><<g>><span class="m2"><<n>> de <<t>> por WhatsApp</span></div>', g=gn, n=n_wa, t=len(its))
        for cod, nom, cuando, _g, _v in its:
            pl = pls[cod]
            ch, sub = como_sale(pl)
            if pl:
                pcol = T('<div style="min-width:0"><span class="mono el" style="font-size:12px;display:block"><<n>></span><div style="margin-top:3px"><<e>></div></div>', n=pl[0], e=est_chip(pl[1]))
            else:
                pcol = '<span class="m2" style="font-size:12.5px">No hay plantilla en Iris</span>'
            out += T('<div class="lr <<on>>" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2 el"><<w>></span></div><div style="min-width:0"><<ch>><span class="sub2"><<s>></span></div><<p>><<cn>><span style="color:#94A3B8"><i:der:15></span></div>',
                     on='on' if cod == sel else '', c=CA, n=nom, w=cuando, ch=ch, s=sub, p=pcol, cn=canales_html(pl))
    return out


def conteos(pls):
    wa = sum(1 for a in AVISOS if usable(pls[a[0]]))
    att = len({v[0] for v in pls.values() if v and v[1] != 'APPROVED'})
    return wa, len(AVISOS) - wa, att


def tira(pls):
    wa, arg, att = conteos(pls)
    attb = T('<b class="wa"><<n>></b><small>No se pueden usar o Meta las vigila</small>', n=att) if att else '<b class="ok">0</b><small>Todas las que usa Argos están aprobadas</small>'
    return T('''<div class="tira">
 <div class="kpi2"><span><i:wa:14>Salen por WhatsApp</span><b><<wa>></b><small>de <<t>> avisos · con plantilla aprobada por Meta</small></div>
 <div class="kpi2"><span><i:mail:14>Con el texto de Argos</span><b><<ar>></b><small>Por correo y Telegram, sin WhatsApp</small></div>
 <div class="kpi2"><span><i:alerta:14>Plantillas por revisar</span><<att>></div>
 <div class="kpi2"><span><i:rayo:14>Quién elige el canal</span><b style="font-size:16px;padding-top:4px">Iris</b><small>Entrega automática encendida en Iris</small></div>
</div>''', wa=wa, t=len(AVISOS), ar=arg, att=attb)


def filtros(pls):
    wa, arg, att = conteos(pls)
    nat = sum(1 for a in AVISOS if pls[a[0]] and pls[a[0]][1] != 'APPROVED')
    return T('<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="fc on">Todos <span class="c"><<t>></span></span><span class="fc">Por WhatsApp <span class="c"><<w>></span></span><span class="fc">Con el texto de Argos <span class="c"><<a>></span></span><span class="fc">Por revisar <span class="c"><<n>></span></span></div>',
             t=len(AVISOS), w=wa, a=arg, n=nat)


def ajustes_nav():
    grupos = [('Clientes y portal', [('tag', 'Campos personalizados'), ('llave', 'Contraseña del portal'), ('servidor', 'Nodos del portal')]),
              ('Red y equipos', [('corte', 'Corte, caídas y retiro'), ('inv', 'Inventario')]),
              ('Comunicación e integraciones', [('campana', 'Canales de aviso'), ('mensaje', 'Plantillas de avisos'), ('wa', 'Plantillas de WhatsApp'), ('bloques', 'Integraciones'), ('subir', 'Importar desde otro sistema')]),
              ('Usuarios y seguridad', [('user', 'Usuarios'), ('escudo', 'Roles y permisos'), ('llave', 'Tokens de API')])]
    h = ''
    for g, its in grupos:
        h += f'<div class="ng">{g}</div>' + ''.join(T('<span class="ni <<o>>"><i:<<i>>:16><<t>><<n>></span>', o='on' if t == 'Plantillas de WhatsApp' else '', i=i, t=t,
                                                       n=(' <span class="nuevo" style="margin-left:auto">nuevo</span>' if t == 'Plantillas de WhatsApp' else '')) for i, t in its)
    return T('''<aside class="isla" style="width:256px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px"><i:bus:15>Buscar un ajuste…</div><div class="sc" style="flex:1"><<h>></div></aside>''', h=h)


def vista_previa(cod, hora='10:42'):
    txt = VISTA.get(cod)
    if not txt:
        return '<div class="m2" style="font-size:12.5px">Iris no mandó vista previa de esta plantilla.</div>'
    import re as _re
    html = _re.sub(r'\{\{(\w+)\}\}', lambda m: '<span class="vr">' + m.group(1) + '</span>', txt)
    return T('<div class="chat" aria-label="Vista previa del mensaje"><div class="bur"><<t>><span class="hr"><<h>></span></div></div>', t=html, h=hora)


def leyenda_vars(cod):
    vs = next(a[4] for a in AVISOS if a[0] == cod)
    if not vs:
        return '<div class="m2" style="font-size:12.5px">Este aviso no lleva datos del cliente: el texto sale igual para todos.</div>'
    return '<div class="vleg">' + ''.join(T('<span class="vr"><<k>></span><span class="m2"><<d>></span>', k=v, d=VARS[v]) for v in vs) + '</div>'


ABRIR_IRIS = T('<button class="btn o sm"><i:externo:14>Abrir en Iris</button>')


def detalle(cod, pls):
    a = next(x for x in AVISOS if x[0] == cod)
    pl = pls[cod]
    ch, sub = como_sale(pl)
    cls, _i, etxt, edesc, uso = ESTADOS.get(pl[1], DESCONOCIDO)
    if uso and pl[1] == 'APPROVED':
        expl = alerta('ok', 'wa', 'Sale por WhatsApp.', 'Iris lo manda con esta plantilla aprobada por Meta. Como la entrega automática está encendida, Iris elige un solo canal y Argos no repite el aviso por correo ni Telegram.')
    elif uso:
        expl = alerta('wa', 'alerta', 'Sale por WhatsApp, pero Meta la vigila.', edesc)
    else:
        expl = alerta('er' if cls == 'er' else ('wa' if cls == 'wa' else 'nf'), ESTADOS.get(pl[1], DESCONOCIDO)[1], 'Este aviso sale con el texto de Argos.',
                      'Mientras la plantilla no esté aprobada, el cliente lo recibe por correo y Telegram con el texto de «Plantillas de avisos». ' + edesc)
    cuerpo = T('''<<x>>
<div><div class="mini" style="margin-bottom:8px">Vista previa</div><<vp>><div class="m2" style="font-size:12px;margin-top:6px">Así lo ve el cliente. Lo resaltado lo llena Argos con sus datos.</div></div>
<div><div class="mini" style="margin-bottom:8px">Lo que llena Argos</div><<lv>></div>
<div><div class="mini" style="margin-bottom:2px">La plantilla en Iris</div>
 <<k1>><<k2>><<k3>>
 <div class="kv2" style="align-items:flex-start"><span>Estado</span><div style="text-align:right"><<ec>><span class="codm" style="display:block;margin-top:3px">Meta: <<ecod>></span></div></div>
 <<k4>>
</div>''', x=expl, vp=vista_previa(cod), lv=leyenda_vars(cod),
               k1=kv('Nombre', T('<span class="mono" style="font-size:12.5px"><<n>></span>', n=pl[0])), k2=kv('Idioma', 'Español'), k3=kv('Tipo', CATEGORIA.get(pl[2], pl[2])),
               ec=est_chip(pl[1]), ecod=pl[1], k4=kv('Canales en Iris', 'WhatsApp' if uso else '<span class="m2">Ninguno para este aviso</span>'))
    pie_ = T('<span class="m2" style="flex:1;font-size:12px;line-height:1.4">Se cambia solo en Iris. Aquí se ve tal como Iris la tiene <<p>></span><<b>>', p=ped('enlace a la plantilla'), b=ABRIR_IRIS)
    return cuerpo, pie_, a


# ------------------------------------------------------------------ escritorio
def cabeza(refresco='<button class="btn g"><i:refresh:15>Leer otra vez</button>'):
    return head('Plantillas de WhatsApp',
                'Qué avisos salen por WhatsApp con un texto aprobado por Meta. Las plantillas se escriben y se aprueban en Iris; aquí solo se ven.',
                emp(EMPRESA) + refresco + TEMA_HINT, 'Ayuda: plantillas de WhatsApp')


LEIDO_HTML = T('<span class="m2" style="font-size:12.5px;display:inline-flex;gap:6px;align-items:center"><i:reloj:13>Leído de Iris <<l>></span>', l=LEIDO)


def tarjeta_lista(pls, sel=None, aviso=''):
    return T('''<section class="isla pan" style="flex:1;min-height:0">
 <div class="ph2" style="flex-wrap:wrap;gap:10px"><div class="segb"><button class="ts {{t.av.cls}}" onClick="{{t.av.ir}}"><i:campana:14>Por aviso <span class="c">13</span></button><button class="ts {{t.pl.cls}}" onClick="{{t.pl.ir}}"><i:wa:14>Todas las plantillas <span class="c"><<np>></span></button></div><span style="flex:1"></span><<le>><button class="lnk" onClick="{{m.ley.ir}}">¿Qué significa cada estado?</button></div>
 <div style="display:{{t.av.v}};flex-direction:column;flex:1;min-height:0">
  <div style="padding:10px 18px;display:flex;flex-direction:column;gap:10px"><<al>><<fi>></div>
  <div class="lh" style="grid-template-columns:<<c>>"><span>Aviso</span><span>Cómo sale</span><span>Plantilla en Iris</span><span>Canales</span><span></span></div>
  <div class="sc" style="flex:1"><<f>></div>
 </div>
 <div style="display:{{t.pl.v}};flex-direction:column;flex:1;min-height:0"><<tp>></div>
</section>''', c=CA, f=filas(pls, sel), al=aviso, fi=filtros(pls), le=LEIDO_HTML, np=len(todas(pls)), tp=tabla_plantillas(pls))


def todas(pls):
    d = {}
    for cod, v in pls.items():
        if v:
            d.setdefault(v[0], {'estado': v[1], 'cat': v[2], 'cods': []})['cods'].append(cod)
    d['boleta_recibida'] = {'estado': 'APPROVED', 'cat': 'UTILITY', 'cods': ['boleta_recibida']}
    d['reconexion_temporal'] = {'estado': 'APPROVED', 'cat': 'UTILITY', 'cods': ['reconexion_temporal']}
    return d


CP = 'minmax(0,1.2fr) 110px 120px minmax(0,1.3fr) minmax(0,1.6fr)'


def tabla_plantillas(pls):
    nom = {a[0]: a[1] for a in AVISOS}
    rows = ''
    for n, v in todas(pls).items():
        argos = [nom[c] for c in v['cods'] if c in nom]
        uso = ', '.join(argos) if argos else '<span class="m2">La usa Iris en sus propias conversaciones (no es un aviso de Argos)</span>'
        rows += T('<div class="lr" style="grid-template-columns:<<c>>;align-items:start"><span class="mono el" style="font-size:12.5px"><<n>></span><span class="m2">Español</span><span class="m2"><<k>></span><div><<e>></div><span style="font-size:12.5px;line-height:1.45"><<u>></span></div>',
                  c=CP, n=n, k=CATEGORIA.get(v['cat'], v['cat']), e=est_chip(v['estado']), u=uso)
    return T('''<div style="padding:10px 18px" class="m2">Todas las plantillas de WhatsApp que <<e>> puede usar en Iris. Las de un número prestado que no la autoriza no aparecen.</div>
<div class="lh" style="grid-template-columns:<<c>>"><span>Plantilla</span><span>Idioma</span><span>Tipo</span><span>Estado</span><span>Para qué aviso</span></div>
<div class="sc" style="flex:1"><<r>></div>''', e=EMPRESA, c=CP, r=rows)


AVISO_PRO = alerta('wa', 'alerta', '5 plantillas necesitan atención y 4 avisos salen hoy sin WhatsApp.',
                   'Mientras Meta no las apruebe, esos avisos llegan por correo y Telegram con el texto de Argos. Nadie se queda sin aviso. Se corrigen en Iris.',
                   ABRIR_IRIS.replace('btn o sm', 'btn o sm" style="flex:0 0 auto'))


def contenido_lista(pls, sel=None, aviso=''):
    return T('<div style="display:flex;flex-direction:column;gap:10px;flex:1;min-height:0"><<t>><<l>></div>', t=tira(pls), l=tarjeta_lista(pls, sel, aviso))


def estado_vacio(ico, icls, tit, txt, botones, codigo):
    return T('''<section class="isla pan" style="flex:1;min-height:0"><div class="vacio2">
 <span class="ico <<ic>>"><i:<<i>>:26></span><b style="font-size:18px"><<t>></b><p><<x>></p>
 <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px"><<b>></div>
 <span class="codm" style="margin-top:6px">Código: <<c>></span>
</div></section>''', ic=icls, i=ico, t=tit, x=txt, b=botones, c=codigo)


REINTENTAR = T('<button class="btn p"><i:refresh:15>Reintentar</button>')
ERRORES = {
    '504': ('nube_x', 'er', 'Iris no respondió a tiempo', 'Le pedimos las plantillas a Iris y no contestó en 5 segundos. Suele ser algo pasajero: vuelve a intentar en un momento. Los avisos siguen saliendo como siempre.', REINTENTAR, 'iris_sin_respuesta · 504'),
    '502': ('x', 'er', 'No se pudieron leer las plantillas', 'Iris respondió con un error. Vuelve a intentar; si se repite, avisa a quien administra Iris. Los avisos siguen saliendo como siempre.', REINTENTAR + '<button class="btn o"><i:hist:15>Registro de fallos</button>', 'iris_error · 502'),
    'ver': ('version', 'wa', 'Iris necesita actualizarse', 'La versión de Iris conectada todavía no comparte sus plantillas con Argos. Cuando Iris se actualice, aparecerán aquí sin hacer nada más.', '<button class="btn o"><i:plug:15>Ver la conexión con Iris</button>' + REINTENTAR.replace('btn p', 'btn g'), 'iris_contrato_anterior · 422'),
    'emp': ('edif', 'wa', 'Iris no tiene permiso para esta empresa', 'El usuario de Argos en Iris no incluye a <b>' + EMPRESA + '</b>. Agrégala en Iris o elige otra empresa arriba.', '<button class="btn o"><i:edif:15>Cambiar de empresa</button>' + REINTENTAR, 'iris_empresa_no_permitida · 422'),
}
err_html = ''.join(T('<div style="display:{{e.<<k>>.v}};flex:1;min-height:0;flex-direction:column"><<x>></div>', k=k, x=estado_vacio(*v)) for k, v in ERRORES.items())
off_html = estado_vacio('plug', 'ne', 'Iris no está conectado',
                        'Las plantillas de WhatsApp viven en Iris. Conecta Iris para ver aquí qué avisos salen por WhatsApp. Mientras tanto, todos los avisos salen por correo y Telegram con el texto de Argos.',
                        '<button class="btn p"><i:plug:15>Ir a la conexión con Iris</button>', 'iris_apagado · 422')

sk_row = T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default"><div><span class="sk" style="width:70%"></span><span class="sk" style="width:45%;margin-top:6px;height:10px"></span></div><span class="sk" style="width:62%;height:22px;border-radius:999px"></span><div><span class="sk" style="width:80%"></span><span class="sk" style="width:50%;margin-top:6px;height:18px;border-radius:999px"></span></div><span class="sk" style="width:84px;height:26px"></span><span></span></div>', c=CA)
car_html = T('''<div style="display:flex;flex-direction:column;gap:10px;flex:1;min-height:0">
 <div class="tira"><<k>></div>
 <section class="isla pan" style="flex:1;min-height:0" aria-busy="true">
  <div class="ph2"><span class="m2" style="display:inline-flex;gap:8px;align-items:center"><span class="gira"><i:refresh:15></span>Leyendo las plantillas de Iris…</span></div>
  <div class="lh" style="grid-template-columns:<<c>>"><span>Aviso</span><span>Cómo sale</span><span>Plantilla en Iris</span><span>Canales</span><span></span></div>
  <div class="sc" style="flex:1"><<r>></div>
 </section>
</div>''', k=''.join('<div class="kpi2"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%;height:22px;margin-top:6px"></span><span class="sk" style="width:80%;height:10px;margin-top:6px"></span></div>' for _ in range(4)), c=CA, r=sk_row * 8)

# detalles en panel lateral
c1, p1, a1 = detalle('factura_vencida', PL_OK)
c2, p2, a2 = detalle('promesa_por_vencer', PL_PRO)
lado1 = lado('v', 'det', 'wa', 'ok', a1[1], T('<<w>> · <span class="codm">factura_vencida</span>', w=a1[2]), c1, p1, 460)
lado2 = lado('v', 'detpro', 'wa', 'er', a2[1], T('<<w>> · <span class="codm">promesa_por_vencer</span>', w=a2[2]), c2, p2, 460)

# qué significa cada estado (ventana corta, solo lectura)
ley_rows = ''.join(T('<div class="est"><div style="flex:0 0 210px"><<c>><span class="codm">Meta: <<k>></span></div><div style="flex:1;min-width:0"><<d>> <<u>></div></div>',
                     c=chip(v[0], v[1], v[2]), k=k, d=v[3], u=('' if v[4] else '<b style="color:#B91C1C;font-weight:600">No se usa.</b>')) for k, v in ESTADOS.items())
V_L, L_L = velo('m', ['ley'])
m_ley = modal('m', 'ley', 'nf', 'info', 'Qué significa cada estado de una plantilla', '<div class="m2" style="margin-bottom:4px">Los pone Meta (la empresa de WhatsApp). Solo «Aprobada» y «Aprobada, con aviso de calidad» se pueden usar para avisar.</div>' + ley_rows,
              '<span style="flex:1"></span><button class="btn p">Entendido</button>', 640)

cuerpo_d = T('''<div style="display:flex;gap:12px;flex:1;min-height:0"><<nav>>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;min-height:0">
 <<head>>
 <div style="display:{{lOk}};flex-direction:column;flex:1;min-height:0"><<ok>></div>
 <div style="display:{{lPro}};flex-direction:column;flex:1;min-height:0"><<pro>></div>
 <div style="display:{{v.off.v}};flex-direction:column;flex:1;min-height:0"><<off>></div>
 <div style="display:{{v.err.v}};flex-direction:column;flex:1;min-height:0"><<err>></div>
 <div style="display:{{v.car.v}};flex-direction:column;flex:1;min-height:0"><<car>></div>
</div></div>''', nav=ajustes_nav(), head=cabeza(), ok=contenido_lista(PL_OK, None), pro=contenido_lista(PL_PRO, None, AVISO_PRO),
                off=off_html, err=err_html, car=car_html)

V_D = '<div class="velo2" style="display:{{veloLado}}"></div>'
nota_d = T('<div style="display:{{notaV}}"><<n>></div>', n=nota_estados('Estados del tablero', 'v', [('ok', 'Normal'), ('pro', 'Plantillas por revisar'), ('det', 'Ver una plantilla'), ('detpro', 'Una rechazada'), ('off', 'Iris apagado'), ('err', 'Error'), ('car', 'Cargando')], 'left:124px;bottom:28px;width:260px')
                                                         .replace('</div></div>', T('<div style="width:100%;height:1px;background:#334155;margin:4px 0"></div><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{e.504.ir}}">504</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{e.502.ir}}">502</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{e.ver.ir}}">Versión</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{e.emp.ir}}">Empresa</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.ley.ir}}">Estados</button></div></div>'), 1))

LOG_D = (L_L + " const v = st.v || 'ok'; out.lOk = (v === 'ok' || v === 'det') ? 'flex' : 'none'; out.lPro = (v === 'pro' || v === 'detpro') ? 'flex' : 'none';"
         " out.veloLado = (v === 'det' || v === 'detpro') ? 'block' : 'none'; out.notaV = st.cap ? 'none' : 'block';")
tablero('PlantillasIris.dc.html',
        'Plantillas de WhatsApp de Iris · escritorio: por aviso (sale por WhatsApp o con el texto de Argos), plantillas por revisar, detalle con vista previa, todas las plantillas, qué significa cada estado, Iris apagado, errores con «Reintentar» y cargando (estado {"v":"ok"|"pro"|"det"|"detpro"|"off"|"err"|"car"}, {"e":"504"|"502"|"ver"|"emp"}, {"t":"av"|"pl"}, {"m":"ley"}, {"cap":1})',
        shell2('aj', ['Ajustes', 'Comunicación e integraciones', 'Plantillas de WhatsApp'], cuerpo_d, V_D + lado1 + lado2 + V_L + m_ley + nota_d),
        tlogic({'v': (['ok', 'pro', 'det', 'detpro', 'off', 'err', 'car'], 'ok'), 'e': (['504', '502', 'ver', 'emp'], '504'), 't': (['av', 'pl'], 'av'), 'm': (['no', 'ley'], 'no')}, None, LOG_D),
        css=CSS_P)

# ------------------------------------------------------------------ teléfono
def mfilas(pls):
    out = ''
    for gk, gn in GRUPOS:
        its = [a for a in AVISOS if a[3] == gk]
        out += T('<div class="mini" style="padding:4px 4px 0"><<g>></div><div class="mcd">', g=gn)
        for cod, nom, cuando, _g, _v in its:
            pl = pls[cod]
            ch, sub = como_sale(pl)
            linea = (T('<span class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="mono" style="font-size:11.5px"><<n>></span><<e>></span>', n=pl[0], e=est_chip(pl[1]) if pl[1] != 'APPROVED' else '')
                     if pl else '<span class="m2" style="font-size:12px">No hay plantilla en Iris · por correo y Telegram</span>')
            out += T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1;min-width:0;font-size:14px" class="el"><<n>></b><span style="color:#94A3B8"><i:der:15></span></div><div><<ch>></div><<l>></div>', n=nom, ch=ch, l=linea)
        out += '</div>'
    return out


def mresumen(pls, aviso=''):
    wa, arg, att = conteos(pls)
    return T('''<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
 <div class="kpi2"><span><i:wa:13>Por WhatsApp</span><b><<w>> <small style="font-size:13px;font-weight:600">de 13</small></b></div>
 <div class="kpi2"><span><i:mail:13>Texto de Argos</span><b><<a>></b></div>
</div><<av>>
<div class="segb" style="display:flex;overflow:auto"><button class="ts on">Todos</button><button class="ts">WhatsApp</button><button class="ts">Argos</button><button class="ts">Por revisar <span class="c <<rj>>"><<n>></span></button></div>
<div class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center;padding:0 4px"><i:reloj:12>Leído de Iris <<l>> · Iris elige el canal</div>''', w=wa, a=arg, av=aviso, n=att, rj='rj' if att else '', l=LEIDO)


m_ok = T('<div style="display:{{p.lista.v}};flex-direction:column;gap:10px"><<r>><<f>></div>', r=mresumen(PL_OK), f=mfilas(PL_OK))
m_pro = T('<div style="display:{{p.pro.v}};flex-direction:column;gap:10px"><<r>><<f>></div>',
          r=mresumen(PL_PRO, alerta('wa', 'alerta', '5 plantillas por revisar.', 'Esos avisos llegan por correo y Telegram hasta que Meta las apruebe. Se corrigen en Iris.')), f=mfilas(PL_PRO))
mc2, mp2, ma2 = detalle('promesa_por_vencer', PL_PRO)
m_det = T('<div style="display:{{p.det.v}};flex-direction:column;gap:14px"><<c>><div class="m2" style="font-size:12px;line-height:1.45">Se cambia solo en Iris. <<p>></div></div>', c=mc2.replace('<div class="mini"', '<div class="mini" style="margin-top:2px"'), p=ped('enlace a la plantilla'))


def mvacio(cond, ico, icls, tit, txt, boton, codigo):
    return T('''<div style="display:{{<<k>>}};flex-direction:column;align-items:center;text-align:center;gap:10px;padding:48px 12px 0">
 <span class="ico <<ic>>" style="width:56px;height:56px;border-radius:18px"><i:<<i>>:26></span><b style="font-size:17px"><<t>></b><p class="m2" style="margin:0;font-size:13.5px;line-height:1.55"><<x>></p>
 <<b>><span class="codm">Código: <<c>></span></div>''', k=cond, ic=icls, i=ico, t=tit, x=txt, b=boton, c=codigo)


m_off = mvacio('p.off.v', 'plug', 'ne', 'Iris no está conectado', 'Las plantillas viven en Iris. Mientras no esté conectado, los avisos salen por correo y Telegram con el texto de Argos.', '', 'iris_apagado · 422')
m_err = mvacio('p.err.v', 'nube_x', 'er', 'Iris no respondió a tiempo', 'Suele ser pasajero. Los avisos siguen saliendo como siempre.', '', 'iris_sin_respuesta · 504')
m_car = T('<div style="display:{{p.car.v}};flex-direction:column;gap:10px" aria-busy="true"><div class="m2" style="display:flex;gap:8px;align-items:center;padding:4px"><span class="gira"><i:refresh:14></span>Leyendo las plantillas de Iris…</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="kpi2"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%;height:20px;margin-top:6px"></span></div><div class="kpi2"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%;height:20px;margin-top:6px"></span></div></div><div class="mcd"><<r>></div></div>',
          r=''.join('<div class="ml"><span class="sk" style="width:65%"></span><span class="sk" style="width:45%;height:20px;border-radius:999px"></span><span class="sk" style="width:55%;height:10px"></span></div>' for _ in range(6)))

mtop_p = mtop('{{mt}}', '{{ms}}', LUNA)
macc = T('''<div class="cacc" style="display:{{p.det.v}}"><button class="btn o" style="flex:1"><i:externo:15>Abrir en Iris</button></div>
<div class="cacc" style="display:{{p.off.v}}"><button class="btn p"><i:plug:15>Ir a la conexión con Iris</button></div>
<div class="cacc" style="display:{{p.err.v}}"><button class="btn p"><i:refresh:15>Reintentar</button></div>''')
nota_m = T('<div style="display:{{notaV}}"><<n>></div>', n=nota_estados('Estados', 'p', [('lista', 'Normal'), ('pro', 'Por revisar'), ('det', 'Rechazada'), ('off', 'Apagado'), ('err', 'Error'), ('car', 'Cargando')], 'left:12px;right:12px;top:auto;bottom:140px;width:auto'))
LOG_M = (" const p = st.p || 'lista'; out.mt = p === 'det' ? 'Promesa de pago por vencer' : 'Plantillas de WhatsApp';"
         " out.ms = p === 'det' ? 'Sale con el texto de Argos' : 'Ajustes · " + EMPRESA + "'; out.notaV = st.cap ? 'none' : 'block';")
tablero('PlantillasIrisMovil.dc.html',
        'Plantillas de WhatsApp de Iris · teléfono: lista por aviso, por revisar, detalle de una plantilla rechazada con su vista previa, Iris apagado, error con «Reintentar» y cargando (estado {"p":"lista"|"pro"|"det"|"off"|"err"|"car"}, {"cap":1})',
        mfr(mtop_p, m_ok + m_pro + m_det + m_off + m_err + m_car, macc, 'mas', nota_m), tlogic({'p': (['lista', 'pro', 'det', 'off', 'err', 'car'], 'lista')}, None, LOG_M), css=CSS_P, movil=True)


# ------------------------------------------------------------------ canvas.json: página «Plantillas de WhatsApp de Iris: propuesta (12 dic)»
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    d['pages'] = [p_ for p_ in d['pages'] if p_.get('id') != 'plantillas_iris_1212'] + [{'id': 'plantillas_iris_1212', 'name': 'Plantillas de WhatsApp de Iris: propuesta (12 dic)'}]
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'plantillas_iris_1212', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    for fn, titulo, m in BOARDS:
        if m:
            d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'plantillas_iris_1212', 'title': titulo, 'w': 390, 'x': 1360, 'y': 0}
            if fn not in d['order']:
                d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
