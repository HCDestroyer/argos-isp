# Avisos (canales, textos y WhatsApp de Iris) · APROBADA por el PM el 13 dic 2026.
# Reemplaza a la propuesta del 12 dic «Plantillas de WhatsApp de Iris» (tableros PlantillasIris*, ya quitados):
# el PM no quiso una pantalla propia, pidió todo lo de WhatsApp junto y juntar en Ajustes lo que estaba separado.
#
# Una sola entrada en Ajustes › Comunicación e integraciones: «Avisos» (/configuracion/avisos), que reemplaza a
# «Canales de aviso» (/configuracion/notificaciones) y «Plantillas de avisos» (/notificaciones). Las rutas viejas
# redirigen (ver decisiones-pm.md, «Avisos»). Pestañas segmentadas dentro de la misma tarjeta (auditoria-2026-11-30.md):
#   Canales · Avisos y textos · Recordatorios · Envíos
# En Canales se elige el canal (WhatsApp por Iris, Correo, Telegram y Alertas al equipo). WhatsApp por Iris trae su
# interruptor, la conexión con Iris, un interruptor por aviso y las plantillas de Iris (solo lectura, A52):
# GET /api/v1/integraciones/iris/plantillas-whatsapp (PR #417), permiso notificaciones.ver_plantillas_iris.
#
#   Avisos        escritorio 1280 (estado {"t":"can"|"tex"|"rec"|"env"}, {"c":"wa"|"co"|"te"|"eq"},
#                 {"w":"ok"|"pro"|"off"|"err"|"car"|"lec"}, {"e":"504"|"502"|"ver"|"emp"},
#                 {"d":"no"|"pla"|"plr"|"txt"|"env"}, {"m":"no"|"ley"|"rec"}, {"b":"no"|"bus"}, {"g":"no"|"cam"},
#                 {"tema":"osc"}, {"cap":1} quita la caja de estados)
#   AvisosMovil   teléfono 390 (estado {"p":"aj"|"can"|"wa"|"pro"|"det"|"off"|"err"|"car"|"tex"|"txt"|"rec"|"env"},
#                 {"tema":"osc"}, {"cap":1})
#
# La marca violeta «◆» = API que falta. Uso: python3 avisos.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 avisos.py
import os
import re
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
    'nube_x': '<path d="M7 18a5 5 0 0 1-.6-9.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/><path d="m10 11 4 4M14 11l-4 4"/>',
    'version': '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>',
    'apel': '<path d="M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
    'tope': '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    'apag': '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    'mensaje': '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    'campana': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>',
    'bloques': '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
    'alarma': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6M19 3l3 3"/>',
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
.codm{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#64748B;font-weight:500}
.osc .codm{color:#94A3B8}
.vacio2{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:28px;min-height:0}
.vacio2 .ico{width:56px;height:56px;border-radius:18px}
.vacio2 p{margin:0;max-width:460px;font-size:13.5px;line-height:1.55;color:#475569}.osc .vacio2 p{color:#CBD5E1}
.sk{display:block;border-radius:8px;background:linear-gradient(90deg,#EEF0F5 0%,#F6F7FA 50%,#EEF0F5 100%);height:12px}
.osc .sk{background:linear-gradient(90deg,#1A2235 0%,#222B40 50%,#1A2235 100%)}
.gira{animation:gira 1s linear infinite;display:inline-flex}@keyframes gira{to{transform:rotate(360deg)}}
/* vista previa estilo chat (solo para mostrar cómo se ve; no es la app de WhatsApp) */
.chat{background:#EFEAE2;border-radius:16px;padding:14px 12px;display:flex;flex-direction:column;gap:6px}
.bur{align-self:flex-start;max-width:92%;background:#fff;border-radius:4px 14px 14px 14px;padding:9px 11px 6px;font-size:13.5px;line-height:1.5;color:#111B21;box-shadow:0 1px 1px rgba(11,20,26,.12)}
.bur .hr{display:block;text-align:right;font-size:10.5px;color:#667781;margin-top:2px}
.vr{display:inline-block;background:#E0E7FF;color:#3730A3;border-radius:6px;padding:0 5px;font-weight:600;font-size:12.5px;line-height:1.5}
.osc .chat{background:#0B141A}.osc .bur{background:#1F2C34;color:#E9EDEF;box-shadow:none}.osc .bur .hr{color:#8696A0}
.osc .vr{background:rgba(129,140,248,.22);color:#C7D2FE}
.vleg{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 10px;font-size:12.5px;align-items:center}
.est{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #F1F5F9;font-size:13px;line-height:1.45}
.est:first-child{border-top:0}.osc .est{border-color:#1A2235}
.est .codm{display:block;margin-top:2px}
/* canales (opciones seleccionables, no tarjetas) */
.tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:12px 18px;border-bottom:1px solid #F1F5F9;flex:0 0 auto}
.tile{display:flex;gap:10px;align-items:center;padding:9px 11px;border:1.5px solid #E2E8F0;border-radius:14px;cursor:pointer;min-width:0;background:#fff}
.tile.on{border-color:#4F46E5;background:#F5F7FF;box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.tile .ico{width:34px;height:34px;border-radius:11px}
.tile b{font-size:13.5px;display:block}
.tile .b{margin-top:3px}
.osc .tile{background:#121828;border-color:#263048}.osc .tile.on{border-color:#818CF8;background:rgba(129,140,248,.10);box-shadow:0 0 0 3px rgba(129,140,248,.18)}
.osc .tiles{border-color:#1A2235}
.swr{display:flex;gap:14px;align-items:flex-start}
.swr .tg{flex:0 0 auto;margin-top:2px}
.swr b{font-size:14px;display:block}
.swr .m2{font-size:12.5px;line-height:1.45;display:block;margin-top:2px}
.tg.dis{opacity:.55}
.nums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid #EEF0F5;border-radius:14px}
.nums>div{padding:9px 14px;border-left:1px solid #EEF0F5;display:flex;flex-direction:column;gap:1px;min-width:0}
.nums>div:first-child{border-left:0}
.nums span{font-size:12px;color:#64748B;display:flex;gap:6px;align-items:center}
.nums b{font-size:22px;font-variant-numeric:tabular-nums;line-height:1.2}
.nums small{font-size:11.5px;color:#64748B;line-height:1.35}
.nums b.wa{color:#B45309}.osc .nums b.wa{color:#FBBF24}
.osc .nums,.osc .nums>div{border-color:#1E2638}.osc .nums span,.osc .nums small{color:#94A3B8}
.sect{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sect>b{font-size:15px}
.hr2{height:1px;background:#EEF0F5;flex:0 0 auto}.osc .hr2{background:#1E2638}
.frm{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}
.ta{border:1px solid #CBD5E1;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.55;color:#0F172A;background:#fff;min-height:96px}
.osc .ta{background:#0F1524;border-color:#334155;color:#E2E8F0}
.tipo{display:grid;gap:12px;align-items:center;padding:10px 18px;background:#F8FAFC;border-bottom:1px solid #EEF0F5}
.tipo b{font-size:13.5px}.tipo .m2{display:block;line-height:1.35}
.osc .tipo{background:#0F1524;border-color:#1E2638}
.lr.apag{opacity:.62}
.rlr{display:grid;grid-template-columns:150px minmax(0,1fr) 170px 120px 90px;gap:12px;align-items:center;padding:14px 18px;border-bottom:1px solid #F1F5F9;font-size:13.5px}
.osc .rlr{border-color:#1A2235}
.res{flex-direction:column;gap:2px;padding:0 0 8px}
.res .ri{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:10px;font-size:13px}
.res .ri.on{background:#EEF2FF}.osc .res .ri.on{background:rgba(129,140,248,.16)}
.res .ri svg{flex:0 0 auto;margin-top:2px}
.res .ri small{display:block;color:#64748B;font-size:11.5px;line-height:1.35}.osc .res .ri small{color:#94A3B8}
.mk{background:#FEF3C7;color:#78350F;border-radius:4px;padding:0 2px}.osc .mk{background:rgba(245,158,11,.25);color:#FDE68A}
.ped{white-space:normal}
.osc .fc.on .c{background:rgba(11,15,26,.16);color:#0B0F1A}
'''

EMPRESA = 'Redes del Valle'
LEIDO = 'hoy 10:42'

# ------------------------------------------------------------------ estados de Meta en lenguaje claro
# (clase, ícono, texto corto, qué significa, ¿se puede usar?). FLAGGED cuenta como «por revisar», en ámbar (PM, 13 dic).
ESTADOS = {
    'APPROVED': ('ok', 'check', 'Aprobada', 'Meta la aprobó. Los avisos salen por WhatsApp con este texto.', True),
    'FLAGGED': ('wa', 'alerta', 'Aprobada, con aviso de calidad', 'Sigue saliendo, pero muchos clientes la bloquearon o la marcaron. Si empeora, Meta la pausa. Cuenta como «por revisar»: conviene corregirla en Iris.', True),
    'PENDING': ('cy', 'reloj', 'En revisión de Meta', 'Meta la está revisando (suele tardar de minutos a un día). Mientras tanto, el aviso sale con el texto de Argos.', False),
    'REJECTED': ('er', 'x', 'Rechazada por Meta', 'Meta no la aceptó. Hay que corregirla en Iris, donde está el motivo, y enviarla otra vez.', False),
    'PAUSED': ('wa', 'pausa', 'Pausada por Meta', 'Meta la detuvo por quejas de los clientes. Puede volver sola en unas horas o días, o corregirse en Iris.', False),
    'DISABLED': ('er', 'apag', 'Desactivada por Meta', 'Meta la apagó por quejas repetidas. Hay que hacer una nueva en Iris.', False),
    'IN_APPEAL': ('cy', 'apel', 'En apelación', 'Se le pidió a Meta que revise el rechazo. Mientras decide, el aviso sale con el texto de Argos.', False),
    'LIMIT_EXCEEDED': ('ne', 'tope', 'Sin cupo en Meta', 'La cuenta de WhatsApp llegó al máximo de plantillas que permite Meta. Hay que borrar alguna en Iris.', False),
}
DESCONOCIDO = ('ne', 'info', 'Estado desconocido', 'Iris mandó un estado que Argos no conoce. Por seguridad no se usa.', False)
CATEGORIA = {'UTILITY': 'De servicio', 'MARKETING': 'Publicidad', 'AUTHENTICATION': 'Código de acceso'}


def est_chip(e):
    cls, ico, txt, _d, _u = ESTADOS.get(e, DESCONOCIDO)
    return chip(cls, ico, txt)


def est_bloque(e):
    """Estado en español y, debajo, el código de Meta pequeño en gris (PM, 13 dic)."""
    return T('<div><<c>><span class="codm" style="display:block;margin-top:3px">Meta: <<k>></span></div>', c=est_chip(e), k=e)


# ------------------------------------------------------------------ avisos que Argos pide a Iris (§6.3)
VARS = {'monto': 'el monto a pagar', 'moneda': 'la moneda (Q)', 'vence_en': 'la fecha en que vence', 'fecha': 'la fecha del pago',
        'fecha_corte': 'la fecha del corte', 'plan': 'el plan del servicio', 'nombre': 'el nombre del cliente', 'precio_mensual': 'el precio al mes',
        'codigo_cliente': 'el código del cliente', 'reintenta_el': 'cuándo se vuelve a intentar (si hay)', 'concepto': 'el nombre de la suscripción'}
AVISOS = [
    ('factura_por_vencer', 'Factura por vencer', 'Recordatorio antes de que venza', 'cobro', ['monto', 'moneda', 'vence_en']),
    ('factura_vencida', 'Factura vencida', 'El día que vence sin pagar', 'cobro', ['monto', 'moneda', 'vence_en']),
    ('corte_proximo', 'Corte próximo', 'Unos días antes del corte', 'cobro', ['monto', 'moneda', 'fecha_corte']),
    ('corte_por_falta_de_pago', 'Servicio cortado por falta de pago', 'Al suspender o limitar por mora', 'cobro', ['monto', 'moneda']),
    ('servicio_reactivado', 'Servicio reactivado', 'Cuando vuelve a funcionar', 'cobro', []),
    ('pago_recibido', 'Pago recibido', 'Al registrar un pago', 'cobro', ['monto', 'moneda', 'fecha']),
    ('promesa_por_vencer', 'Promesa de pago por vencer', 'Antes de que venza la promesa', 'cobro', ['monto', 'moneda', 'vence_en']),
    ('bienvenida_servicio', 'Bienvenida con los datos del servicio', 'Al activar la instalación', 'inst', ['nombre', 'plan', 'precio_mensual', 'moneda', 'codigo_cliente']),
    ('bienvenida', 'Bienvenida corta', 'Si Iris no tiene la anterior', 'inst', ['plan']),
    ('debito_fallido', 'Cobro automático rechazado', 'Cuando el banco rechaza el débito', 'deb', ['monto', 'moneda', 'reintenta_el']),
    ('debito_desactivado', 'Débito automático desactivado', 'Tras varios rechazos o la tarjeta vencida', 'deb', []),
    ('suscripcion_suspendida', 'Suscripción suspendida', 'Al suspenderla por mora', 'deb', ['concepto']),
    ('suscripcion_reactivada', 'Suscripción reactivada', 'Cuando vuelve a estar activa', 'deb', ['concepto']),
]
GRUPOS = [('cobro', 'Cobro y corte'), ('inst', 'Instalación'), ('deb', 'Débito automático y suscripciones')]
VISTA = {
    'factura_por_vencer': 'Hola 👋 Te recordamos que tu factura de internet por {{moneda}} {{monto}} vence el {{vence_en}}. Puedes pagar en agencias, por transferencia o en tu portal. ¡Gracias por tu preferencia!',
    'factura_vencida': 'Hola, tu factura por {{moneda}} {{monto}} venció el {{vence_en}}. Para evitar la suspensión del servicio, realiza tu pago lo antes posible. Si ya pagaste, ignora este mensaje.',
    'promesa_por_vencer': 'Hola, tu promesa de pago por {{moneda}} {{monto}} vence el {{vence_en}}. Recuerda pagar a tiempo para no perder el servicio.',
}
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
    'debito_desactivado': ('debito_desactivado', 'APPROVED', 'UTILITY'),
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
WA_APAGADO = {'debito_desactivado'}   # interruptor «Por WhatsApp» apagado en el ejemplo


def usable(pl):
    return bool(pl) and ESTADOS.get(pl[1], DESCONOCIDO)[4]


def revisar(pl):
    return bool(pl) and pl[1] != 'APPROVED'


def como_sale(cod, pl):
    if cod in WA_APAGADO:
        return chip('ne', 'apag', 'WhatsApp apagado'), 'Sale por correo y Telegram'
    if usable(pl):
        return chip('ok', 'wa', 'Sale por WhatsApp'), ('Con plantilla aprobada' if pl[1] == 'APPROVED' else 'Meta la vigila')
    return chip('ne', 'mail', 'Sale con el texto de Argos'), 'Por correo y Telegram'


def tg(on=True, dis=False, lab=''):
    return T('<span class="tg <<o>> <<d>>" role="switch" aria-checked="<<a>>" aria-label="<<l>>"><i></i></span>', o='on' if on else '', d='dis' if dis else '', a='true' if on else 'false', l=lab)


def conteos(pls):
    wa = sum(1 for a in AVISOS if usable(pls[a[0]]) and a[0] not in WA_APAGADO)
    rev = len({v[0] for v in pls.values() if revisar(v)})
    return wa, len(AVISOS) - wa, rev


CA = 'minmax(0,1.45fr) minmax(0,1.25fr) minmax(0,1.4fr) 58px 14px'
CAL = 'minmax(0,1.45fr) minmax(0,1.25fr) minmax(0,1.4fr) 14px'


def filas(pls, lectura=False, sel=None):
    out = ''
    for gk, gn in GRUPOS:
        its = [a for a in AVISOS if a[3] == gk]
        n_wa = sum(1 for a in its if usable(pls[a[0]]) and a[0] not in WA_APAGADO)
        out += T('<div class="grp"><<g>><span class="m2"><<n>> de <<t>> por WhatsApp</span></div>', g=gn, n=n_wa, t=len(its))
        for cod, nom, cuando, _g, _v in its:
            pl = pls[cod]
            ch, sub = como_sale(cod, pl)
            if pl:
                pcol = T('<div style="min-width:0"><span class="mono el" style="font-size:12px;display:block"><<n>></span><div style="margin-top:3px"><<e>></div></div>', n=pl[0], e=est_chip(pl[1]))
            else:
                pcol = '<span class="m2" style="font-size:12.5px">No hay plantilla en Iris</span>'
            sw = '' if lectura else tg(cod not in WA_APAGADO, lab='Por WhatsApp: ' + nom)
            out += T('<div class="lr <<on>>" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2 el"><<w>></span></div><div style="min-width:0"><<ch>><span class="sub2"><<s>></span></div><<p>><<sw>><span style="color:#94A3B8"><i:der:15></span></div>',
                     on='on' if cod == sel else '', c=(CAL if lectura else CA), n=nom, w=cuando, ch=ch, s=sub, p=pcol, sw=sw)
    return out


ABRIR_IRIS = T('<button class="btn o sm"><i:externo:14>Abrir en Iris</button>')
LEIDO_HTML = T('<span class="m2" style="font-size:12.5px;display:inline-flex;gap:6px;align-items:center"><i:reloj:13>Leído de Iris <<l>></span>', l=LEIDO)


def wa_cabeza(lectura=False, iris=True):
    estado_iris = (T('<div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:0 0 auto"><<c>><span class="codm">contrato 0.15.0</span></div>', c=chip('ok', 'plug', 'Iris conectado'))
                   if iris else chip('ne', 'plug', 'Iris no está conectado'))
    nota_lec = ('<span class="m2" style="display:block;margin-top:6px;font-size:12.5px"><b style="display:inline;font-size:12.5px">Solo lectura.</b> Tu rol puede ver las plantillas de Iris (permiso <span class="mono" style="font-size:11.5px">notificaciones.ver_plantillas_iris</span>), pero no cambiar los interruptores.</span>'
                if lectura else '')
    return T('''<div class="swr"><<sw>><div style="flex:1;min-width:0"><b>Avisos a clientes por WhatsApp</b><span class="m2">Salen por la mensajería de Iris: Iris tiene los textos aprobados por Meta, los permisos de contacto, el límite diario y el horario de silencio. Correo y Telegram siguen saliendo de Argos.</span><<nl>></div><<ei>></div>''',
             sw=tg(iris, dis=lectura or not iris, lab='Avisos a clientes por WhatsApp'), ei=estado_iris, nl=nota_lec)


def wa_sect(boton=True):
    return T('''<div class="sect"><b>Plantillas de Iris</b><span class="m2" style="font-size:12.5px">Se aprueban en Iris; aquí solo se ven.</span><span style="flex:1"></span><<le>><<bt>><button class="lnk" onClick="{{m.ley.ir}}">¿Qué significa cada estado?</button></div>''',
             le=(LEIDO_HTML if boton else ''), bt=('<button class="btn g sm">' + T('<i:refresh:14>') + 'Leer otra vez</button>' if boton else ''))


def nums(pls):
    wa, arg, rev = conteos(pls)
    rb = T('<b class="wa"><<n>></b><small>Rechazadas, pausadas, en revisión o vigiladas por Meta</small>', n=rev) if rev else '<b>0</b><small>Todas las que usa Argos están aprobadas</small>'
    return T('''<div class="nums">
 <div><span><i:wa:14>Salen por WhatsApp</span><b><<wa>></b><small>de <<t>> avisos · Iris elige el canal</small></div>
 <div><span><i:mail:14>Con el texto de Argos</span><b><<ar>></b><small>Por correo y Telegram</small></div>
 <div><span><i:alerta:14>Plantillas por revisar</span><<rb>></div>
</div>''', wa=wa, t=len(AVISOS), ar=arg, rb=rb)


def filtros(pls):
    wa, arg, rev = conteos(pls)
    nrev = sum(1 for a in AVISOS if revisar(pls[a[0]]))
    return T('<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="fc on">Todos <span class="c"><<t>></span></span><span class="fc">Por WhatsApp <span class="c"><<w>></span></span><span class="fc">Con el texto de Argos <span class="c"><<a>></span></span><span class="fc">Por revisar <span class="c"><<n>></span></span></div>',
             t=len(AVISOS), w=wa, a=arg, n=nrev)


AVISO_PRO = alerta('wa', 'alerta', '5 plantillas por revisar y 5 avisos salen hoy sin WhatsApp.',
                   'Mientras Meta no las apruebe, esos avisos llegan por correo y Telegram con el texto de Argos. Nadie se queda sin aviso. Se corrigen en Iris.',
                   ABRIR_IRIS.replace('btn o sm', 'btn o sm" style="flex:0 0 auto'))


def wa_lista(pls, aviso='', lectura=False):
    return T('''<div class="sc" style="flex:1;display:flex;flex-direction:column">
 <div style="padding:14px 18px 12px;display:flex;flex-direction:column;gap:12px">
  <<cab>>
  <div class="hr2"></div>
  <<sect>>
  <<nums>><<al>><<fi>>
 </div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Aviso</span><span>Cómo sale</span><span>Plantilla en Iris</span><<swh>><span></span></div>
 <div><<f>></div>
</div>''', cab=wa_cabeza(lectura), sect=wa_sect(), nums=nums(pls), al=aviso, fi=filtros(pls), c=(CAL if lectura else CA),
             swh=('' if lectura else '<span>WhatsApp</span>'), f=filas(pls, lectura))


def estado_vacio(ico, icls, tit, txt, botones, codigo):
    return T('''<div class="vacio2">
 <span class="ico <<ic>>"><i:<<i>>:26></span><b style="font-size:18px"><<t>></b><p><<x>></p>
 <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px"><<b>></div>
 <span class="codm" style="margin-top:6px">Código: <<c>></span>
</div>''', ic=icls, i=ico, t=tit, x=txt, b=botones, c=codigo)


REINTENTAR = T('<button class="btn p"><i:refresh:15>Reintentar</button>')
ERRORES = {
    '504': ('nube_x', 'er', 'Iris no respondió a tiempo', 'Le pedimos las plantillas a Iris y no contestó en 5 segundos. Suele ser pasajero: vuelve a intentar en un momento. Los avisos siguen saliendo como siempre.', REINTENTAR, 'iris_sin_respuesta · 504'),
    '502': ('x', 'er', 'No se pudieron leer las plantillas', 'Iris respondió con un error. Vuelve a intentar; si se repite, avisa a quien administra Iris. Los avisos siguen saliendo como siempre.', REINTENTAR + T('<button class="btn o"><i:hist:15>Registro de fallos</button>'), 'iris_error · 502'),
    'ver': ('version', 'wa', 'Iris necesita actualizarse', 'La versión de Iris conectada todavía no comparte sus plantillas con Argos. Cuando Iris se actualice, aparecerán aquí sin hacer nada más.', T('<button class="btn o"><i:plug:15>Ver la conexión con Iris</button>') + REINTENTAR.replace('btn p', 'btn g'), 'iris_contrato_anterior · 422'),
    'emp': ('edif', 'wa', 'Iris no tiene permiso para esta empresa', 'El usuario de Argos en Iris no incluye a <b>' + EMPRESA + '</b>. Agrégala en Iris o elige otra empresa arriba.', T('<button class="btn o"><i:edif:15>Cambiar de empresa</button>') + REINTENTAR, 'iris_empresa_no_permitida · 422'),
}


def wa_envuelto(interior, cab=True):
    """Interruptor y título arriba; el estado (error, apagado, cargando) ocupa el resto."""
    return T('''<div style="flex:1;display:flex;flex-direction:column;min-height:0">
 <div style="padding:14px 18px 12px;display:flex;flex-direction:column;gap:12px;flex:0 0 auto"><<cab>><div class="hr2"></div><<sect>></div>
 <<in>>
</div>''', cab=cab, sect=wa_sect(False), **{'in': interior})


err_html = ''.join(T('<div style="display:{{e.<<k>>.v}};flex:1;min-height:0;flex-direction:column"><<x>></div>', k=k, x=estado_vacio(*v)) for k, v in ERRORES.items())
wa_err = wa_envuelto(err_html, wa_cabeza())
wa_off = wa_envuelto(estado_vacio('plug', 'ne', 'Iris no está conectado',
                                  'WhatsApp por Iris necesita la conexión con Iris. Mientras tanto, todos los avisos salen por correo y Telegram con el texto de Argos, y el interruptor de WhatsApp no se puede encender.',
                                  T('<button class="btn p"><i:plug:15>Ir a la conexión con Iris</button>'), 'iris_apagado · 422'), wa_cabeza(iris=False))
sk_row = T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default"><div><span class="sk" style="width:70%"></span><span class="sk" style="width:45%;margin-top:6px;height:10px"></span></div><span class="sk" style="width:62%;height:22px;border-radius:999px"></span><div><span class="sk" style="width:80%"></span><span class="sk" style="width:50%;margin-top:6px;height:18px;border-radius:999px"></span></div><span class="sk" style="width:44px;height:26px;border-radius:999px"></span><span></span></div>', c=CA)
wa_car = wa_envuelto(T('''<div style="padding:0 18px 12px;display:flex;flex-direction:column;gap:10px" aria-busy="true"><span class="m2" style="display:inline-flex;gap:8px;align-items:center;font-size:13px"><span class="gira"><i:refresh:15></span>Leyendo las plantillas de Iris…</span>
<div class="nums"><<k>></div></div>
<div class="lh" style="grid-template-columns:<<c>>"><span>Aviso</span><span>Cómo sale</span><span>Plantilla en Iris</span><span>WhatsApp</span><span></span></div>
<div class="sc" style="flex:1"><<r>></div>''', k=''.join('<div><span class="sk" style="width:60%"></span><span class="sk" style="width:30%;height:20px;margin-top:6px"></span><span class="sk" style="width:80%;height:10px;margin-top:6px"></span></div>' for _ in range(3)), c=CA, r=sk_row * 6), wa_cabeza())


# ------------------------------------------------------------------ panel de un aviso de WhatsApp
def vista_previa(cod, hora='10:42'):
    txt = VISTA.get(cod)
    if not txt:
        return '<div class="m2" style="font-size:12.5px">Iris no mandó vista previa de esta plantilla.</div>'
    html = re.sub(r'\{\{(\w+)\}\}', lambda m: '<span class="vr">' + m.group(1) + '</span>', txt)
    return T('<div class="chat" aria-label="Vista previa del mensaje"><div class="bur"><<t>><span class="hr"><<h>></span></div></div>', t=html, h=hora)


def leyenda_vars(cod):
    vs = next(a[4] for a in AVISOS if a[0] == cod)
    if not vs:
        return '<div class="m2" style="font-size:12.5px">Este aviso no lleva datos del cliente: el texto sale igual para todos.</div>'
    return '<div class="vleg">' + ''.join(T('<span class="vr"><<k>></span><span class="m2" style="font-size:12.5px"><<d>></span>', k=v, d=VARS[v]) for v in vs) + '</div>'


def detalle(cod, pls, lectura=False):
    a = next(x for x in AVISOS if x[0] == cod)
    pl = pls[cod]
    cls, ico, etxt, edesc, uso = ESTADOS.get(pl[1], DESCONOCIDO)
    if uso and pl[1] == 'APPROVED':
        expl = alerta('ok', 'wa', 'Sale por WhatsApp.', 'Iris lo manda con esta plantilla aprobada por Meta. Iris elige un solo canal: Argos no repite el aviso por correo ni Telegram.')
    elif uso:
        expl = alerta('wa', 'alerta', 'Sale por WhatsApp, pero está por revisar.', edesc)
    else:
        expl = alerta('er' if cls == 'er' else ('wa' if cls == 'wa' else 'nf'), ico, 'Este aviso sale con el texto de Argos.',
                      'Mientras la plantilla no esté aprobada, el cliente lo recibe por correo y Telegram con el texto de «Avisos y textos». ' + edesc)
    sw = '' if lectura else T('<div class="swr" style="padding:2px 0"><<t>><div style="flex:1;min-width:0"><b style="font-size:13.5px">Avisar por WhatsApp</b><span class="m2">Apagado, este aviso no sale por WhatsApp aunque la plantilla esté aprobada; sale por correo y Telegram.</span></div></div>', t=tg(True, lab='Avisar por WhatsApp'))
    cuerpo = T('''<<x>><<sw>>
<div><div class="mini" style="margin-bottom:8px">Vista previa</div><<vp>><div class="m2" style="font-size:12px;margin-top:6px">Así lo ve el cliente. Lo resaltado lo llena Argos con sus datos.</div></div>
<div><div class="mini" style="margin-bottom:8px">Lo que llena Argos</div><<lv>></div>
<div><div class="mini" style="margin-bottom:2px">La plantilla en Iris</div>
 <<k1>><<k2>><<k3>>
 <div class="kv2" style="align-items:flex-start"><span>Estado</span><div style="text-align:right"><<ec>><span class="codm" style="display:block;margin-top:3px">Meta: <<ecod>></span></div></div>
</div>''', x=expl, sw=sw, vp=vista_previa(cod), lv=leyenda_vars(cod),
               k1=kv('Nombre', T('<span class="mono" style="font-size:12.5px"><<n>></span>', n=pl[0])), k2=kv('Idioma', 'Español'), k3=kv('Tipo', CATEGORIA.get(pl[2], pl[2])),
               ec=est_chip(pl[1]), ecod=pl[1])
    pie_ = T('<span class="m2" style="flex:1;font-size:12px;line-height:1.4">El texto se cambia solo en Iris. «Abrir en Iris» abre Iris en su inicio <<p>></span><<b>>', p=ped('enlace a la plantilla'), b=ABRIR_IRIS)
    return cuerpo, pie_, a


# ------------------------------------------------------------------ correo, Telegram y alertas al equipo (lo que hay hoy)
def fld(lab, val, ayuda='', ico=None, extra=''):
    return T('<div><div class="lb"><<l>></div><div class="in"><<i>><span class="el" style="flex:1"><<v>></span><<e>></div><<a>></div>',
             l=lab, i=(T(f'<i:{ico}:15>') if ico else ''), v=val, e=extra, a=(f'<div class="ay">{ayuda}</div>' if ayuda else ''))


CAMBIAR = '<button class="lnk" style="font-size:12.5px">Cambiar</button>'
co_html = T('''<div class="sc" style="flex:1;padding:16px 18px;display:flex;flex-direction:column;gap:16px">
 <div class="sect"><span class="ico nf"><i:mail:18></span><b>Correo (SMTP)</b><span style="flex:1"></span><span class="m2" style="font-size:13px">Enviar correos</span><<t>></div>
 <div class="frm">
  <<f1>><<f2>><<f3>><<f4>><<f5>><<f6>><<f7>>
 </div>
 <div class="hr2"></div>
 <div class="sect"><b style="font-size:14px">Probar</b><span class="m2" style="font-size:12.5px">Manda un correo de prueba con esta configuración, sin guardar.</span></div>
 <div style="display:flex;gap:8px;align-items:flex-end"><div style="flex:1"><<fp>></div><button class="btn o"><i:enviar:15>Enviar prueba</button></div>
</div>''', t=tg(True, lab='Enviar correos'), f1=fld('Servidor', 'smtp.redesdelvalle.gt'), f2=fld('Puerto', '587'), f3=fld('Cifrado', 'STARTTLS', extra=T('<i:ab:14>')),
           f4=fld('Usuario', 'avisos@redesdelvalle.gt'), f5=fld('Contraseña', '••••••••••', extra=CAMBIAR), f6=fld('Remitente', 'avisos@redesdelvalle.gt'),
           f7=fld('Nombre visible', 'Redes del Valle', 'Lleva el nombre comercial de la empresa'), fp=fld('Correo de destino de la prueba', 'soporte@redesdelvalle.gt'))
te_html = T('''<div class="sc" style="flex:1;padding:16px 18px;display:flex;flex-direction:column;gap:16px">
 <div class="sect"><span class="ico nf"><i:enviar:18></span><b>Telegram</b></div>
 <div class="frm"><<f1>><<f2>></div>
 <div class="swr"><<t1>><div><b>Avisos a clientes</b><span class="m2">Los clientes que escribieron al bot reciben sus avisos por Telegram.</span></div></div>
 <div class="frm"><<f3>></div>
 <div class="hr2"></div>
 <div class="sect"><b style="font-size:14px">Probar</b><span class="m2" style="font-size:12.5px">Manda un mensaje de prueba al chat que indiques.</span></div>
 <div style="display:flex;gap:8px;align-items:flex-end"><div style="flex:1"><<fp>></div><button class="btn o"><i:enviar:15>Enviar prueba</button></div>
</div>''', f1=fld('Token del bot', '••••••••:••••••••••', extra=CAMBIAR), f2=fld('Nombre del bot', '@RedesDelValleBot'), t1=tg(True, lab='Avisos a clientes por Telegram'),
           f3=fld('Chat del equipo', '-100 1734 552 901', 'Grupo de Telegram donde llegan las alertas al equipo'), fp=fld('Chat de destino de la prueba', '-100 1734 552 901'))
eq_html = T('''<div class="sc" style="flex:1;padding:16px 18px;display:flex;flex-direction:column;gap:16px">
 <div class="sect"><span class="ico wa"><i:alerta:18></span><b>Alertas al equipo</b><span class="m2" style="font-size:12.5px">No van a los clientes: avisan a tu equipo.</span></div>
 <div class="swr"><<t1>><div><b>Alertas al chat del equipo por Telegram</b><span class="m2">Caídas del servidor RADIUS, CoA fallidos, routers sin respuesta… Solo en la configuración global.</span></div></div>
 <div style="max-width:560px"><<f1>></div>
 <div class="m2" style="font-size:12.5px">Los textos de estas alertas están en <button class="lnk" style="font-size:12.5px">Avisos y textos › Alertas al equipo</button>.</div>
</div>''', t1=tg(True, lab='Alertas al chat del equipo por Telegram'),
           f1=fld('Correo de contabilidad', 'contabilidad@redesdelvalle.gt, contador@despacho.gt', 'Avisos fiscales: integridad del libro, DTE rechazado, contingencia FEL y notas anuladas. Varios, separados por coma.'))

TILES = [('wa', 'wa', 'ok', 'WhatsApp por Iris', '<span style="display:{{waOn}}">' + chip('ok', 'check', 'Encendido') + '</span><span style="display:{{waOff}}">' + chip('ne', 'plug', 'Sin Iris') + '</span>'),
         ('co', 'mail', 'nf', 'Correo', chip('ok', 'check', 'Encendido')),
         ('te', 'enviar', 'nf', 'Telegram', chip('ok', 'check', 'Configurado')),
         ('eq', 'alerta', 'wa', 'Alertas al equipo', chip('ok', 'check', 'Encendidas'))]
tiles_html = T('<div style="display:{{noLecB}}"><div class="tiles" role="radiogroup" aria-label="Canal"><<t>></div></div>', t=''.join(
    T('<div class="tile {{c.<<k>>.cls}}" role="radio" onClick="{{c.<<k>>.ir}}"><span class="ico <<ic>>"><i:<<i>>:17></span><div style="min-width:0"><b class="el"><<n>></b><<ch>></div></div>', k=k, i=i, ic=icl, n=n, ch=ch) for k, i, icl, n, ch in TILES))

wa_html = T('''<div style="display:{{c.wa.v}};flex:1;min-height:0;flex-direction:column">
 <div style="display:{{wOk}};flex:1;min-height:0;flex-direction:column"><<ok>></div>
 <div style="display:{{w.pro.v}};flex:1;min-height:0;flex-direction:column"><<pro>></div>
 <div style="display:{{w.lec.v}};flex:1;min-height:0;flex-direction:column"><<lec>></div>
 <div style="display:{{w.off.v}};flex:1;min-height:0;flex-direction:column"><<off>></div>
 <div style="display:{{w.err.v}};flex:1;min-height:0;flex-direction:column"><<err>></div>
 <div style="display:{{w.car.v}};flex:1;min-height:0;flex-direction:column"><<car>></div>
</div>''', ok=wa_lista(PL_OK), pro=wa_lista(PL_PRO, AVISO_PRO), lec=wa_lista(PL_OK, lectura=True), off=wa_off, err=wa_err, car=wa_car)

can_html = T('''<div style="display:{{t.can.v}};flex:1;min-height:0;flex-direction:column">
 <<tiles>>
 <<wa>>
 <div style="display:{{c.co.v}};flex:1;min-height:0;flex-direction:column"><<co>></div>
 <div style="display:{{c.te.v}};flex:1;min-height:0;flex-direction:column"><<te>></div>
 <div style="display:{{c.eq.v}};flex:1;min-height:0;flex-direction:column"><<eq>></div>
 <div class="pf m2" style="font-size:12px"><i:info:14>Si el hecho nació en Iris (un pago por chat), Argos no avisa: lo hace Iris en la conversación.</div>
</div>''', tiles=tiles_html, wa=wa_html, co=co_html, te=te_html, eq=eq_html)

# ------------------------------------------------------------------ Avisos y textos (tipos con su interruptor y el texto de cada canal)
C_OK = chip('ok', 'check', 'Activa')
C_NO = chip('ne', 'apag', 'Apagada')


def c_wa(e):
    if e is None:
        return '<span class="m2" style="font-size:12px">Sin plantilla en Iris</span>'
    cls, ico, txt, _d, _u = ESTADOS[e]
    return chip(cls, 'wa', txt.split(',')[0] if e != 'FLAGGED' else 'Por revisar')


TIPOS = [
    ('Facturas', 'Factura emitida o anulada y periodos sin costo', True, [
        ('Factura emitida', 'factura.emitida', C_OK, C_OK, c_wa(None)),
        ('Factura anulada', 'factura.anulada', C_OK, C_NO, c_wa(None)),
        ('Periodo sin costo', 'bonificacion.registrada', C_OK, C_NO, c_wa(None))]),
    ('Vencimiento', 'Factura vencida', True, [
        ('Factura vencida', 'factura.vencida', C_OK, C_OK, c_wa('APPROVED'))]),
    ('Corte y reactivación', 'Servicio limitado, suspendido o reactivado, y bienvenida al instalar', True, [
        ('Servicio suspendido', 'servicio.estado_cambiado · suspendido', C_OK, C_OK, c_wa('APPROVED')),
        ('Servicio reactivado', 'servicio.estado_cambiado · activo', C_OK, C_OK, c_wa('APPROVED')),
        ('Bienvenida al activar la instalación', 'servicio.instalacion_activada', C_OK, C_OK, c_wa('APPROVED'))]),
    ('Pagos', 'Pago registrado, también a los dueños de facturas pagadas por otro', True, [
        ('Pago registrado', 'pago.registrado', C_OK, C_OK, c_wa('APPROVED'))]),
    ('Lealtad', 'Puntos, referidos, canjes y premios de sorteos', False, [
        ('Puntos ganados', 'lealtad.puntos_acumulados', C_OK, C_OK, c_wa(None))]),
]
CT = 'minmax(0,1.7fr) 112px 112px 132px 74px'


def tex_filas():
    out = ''
    for nom, desc, on, evs in TIPOS:
        out += T('<div class="tipo" style="grid-template-columns:minmax(0,1fr) auto"><div style="min-width:0"><b><<n>></b><span class="m2"><<d>><<x>></span></div><div style="display:flex;gap:10px;align-items:center"><span class="m2" style="font-size:12.5px"><<s>></span><<t>></div></div>',
                 n=nom, d=desc, x=('' if on else ' · <b style="font-size:12px;color:inherit">apagado: no se envía por ningún canal</b>'), s=('Se envía' if on else 'No se envía'), t=tg(on, lab='Se envía: ' + nom))
        for en, ec, c1, c2, c3 in evs:
            out += T('<div class="lr <<a>>" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="codm el" style="display:block"><<k>></span></div><div><<c1>></div><div><<c2>></div><div><<c3>></div><button class="btn o sm" style="justify-self:end" onClick="{{d.txt.ir}}"><i:editar:13>Editar</button></div>',
                     a=('' if on else 'apag'), c=CT, n=en, k=ec, c1=c1, c2=c2, c3=c3)
    return out


tex_html = T('''<div style="display:{{t.tex.v}};flex:1;min-height:0;flex-direction:column">
 <div style="padding:12px 18px;display:flex;flex-direction:column;gap:10px;flex:0 0 auto">
  <div class="m2" style="font-size:13px">Qué avisos se envían y qué dice cada uno en cada canal. Un tipo apagado no se envía por ningún canal y queda registrado como omitido.</div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="fc on">Avisos al cliente <span class="c">31</span></span><span class="fc">Recordatorios de pago <span class="c">3</span></span><span class="fc">Alertas al equipo <span class="c">9</span></span><span style="flex:1"></span><<s1>><div class="busca" style="height:34px;width:200px"><i:bus:14>Buscar un aviso…</div></div>
 </div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Aviso</span><span>Correo</span><span>Telegram</span><span>WhatsApp (Iris)</span><span></span></div>
 <div class="sc" style="flex:1"><<f>></div>
</div>''', c=CT, f=tex_filas(), s1=sel2('Todos los canales', ico='filtro'))

# panel de un aviso: el texto por canal (PlantillaNotificacionModal de hoy, ahora panel lateral)
txt_cuerpo = T('''<div class="segb"><button class="ts on"><i:mail:14>Correo</button><button class="ts"><i:enviar:14>Telegram</button><button class="ts"><i:wa:14>WhatsApp (Iris)</button></div>
<div class="swr"><<t>><div><b style="font-size:13.5px">Activa</b><span class="m2">Apagada, este aviso no se envía por correo.</span></div></div>
<<f1>>
<div><div class="lb">Mensaje</div><div class="ta">Hola <span class="vr">cliente.nombre</span>, tu servicio <span class="vr">servicio.codigo</span> quedó suspendido por un saldo pendiente de <span class="vr">factura.saldo</span>. Al pagar se reactiva en minutos.<br><br>Puedes pagar en tu portal: <span class="vr">empresa.portal_url</span></div>
 <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><span class="m2" style="font-size:12px;align-self:center">Insertar:</span><span class="fc" style="padding:4px 10px;font-size:12px">cliente.nombre</span><span class="fc" style="padding:4px 10px;font-size:12px">servicio.codigo</span><span class="fc" style="padding:4px 10px;font-size:12px">factura.saldo</span><span class="fc" style="padding:4px 10px;font-size:12px">empresa.telefono</span></div></div>
<div><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span class="mini">Vista previa</span><span style="flex:1"></span><button class="lnk" style="font-size:12.5px">Ver vista previa</button></div>
 <div class="ta" style="min-height:0;background:#F8FAFC;border-style:dashed"><b>Asunto:</b> Tu servicio fue suspendido<br>Hola María López, tu servicio S-000412 quedó suspendido por un saldo pendiente de Q 250.00. Al pagar se reactiva en minutos.</div>
 <div class="m2" style="font-size:12px;margin-top:6px">Con datos de ejemplo. Si una variable no existe en este aviso, sale vacía y se avisa aquí.</div></div>
<div class="m2" style="font-size:12.5px;line-height:1.45">Por WhatsApp sale la plantilla aprobada de Iris; su texto se ve en <button class="lnk" style="font-size:12.5px">Canales › WhatsApp por Iris</button>.</div>''',
               t=tg(True, lab='Activa'), f1=fld('Asunto', 'Tu servicio fue suspendido'))
lado_txt = lado('d', 'txt', 'mensaje', 'nf', 'Servicio suspendido', T('Corte y reactivación · <span class="codm">servicio.estado_cambiado</span>'), txt_cuerpo,
                '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p">' + T('<i:guardar:15>') + 'Guardar</button>', 480)

# ------------------------------------------------------------------ Recordatorios
RECS = [('Recordatorio 1', '3 días antes del vencimiento', '08:00', True), ('Recordatorio 2', 'El día que vence', '08:00', True), ('Recordatorio 3', '5 días después del vencimiento', '09:30', False)]
rec_html = T('''<div style="display:{{t.rec.v}};flex:1;min-height:0;flex-direction:column">
 <div style="padding:12px 18px;flex:0 0 auto" class="m2"><span style="font-size:13px">Hasta tres recordatorios por factura sin pagar, por el canal preferido de cada cliente. Su texto es el aviso «Recordatorio de pago n» de <button class="lnk" onClick="{{t.tex.ir}}">Avisos y textos</button>.</span></div>
 <div class="lh" style="grid-template-columns:150px minmax(0,1fr) 170px 120px 90px"><span>Recordatorio</span><span>Cuándo</span><span>Hora</span><span>Estado</span><span></span></div>
 <div class="sc" style="flex:1"><<r>></div>
</div>''', r=''.join(T('<div class="rlr"><b><<n>></b><span><<d>></span><span class="m2" style="font-size:13px">a las <<h>> h (Guatemala)</span><div><<e>></div><button class="btn o sm" style="justify-self:end" onClick="{{m.rec.ir}}"><i:editar:13>Editar</button></div>',
                          n=n, d=d, h=h, e=(chip('ok', 'check', 'Activo') if on else chip('ne', 'apag', 'Apagado'))) for n, d, h, on in RECS))
V_R, L_R = velo('m', ['ley', 'rec'])
m_rec = modal('m', 'rec', 'nf', 'alarma', 'Recordatorio 1', '<div class="m2">Se envía a los clientes con la factura sin pagar, por su canal preferido.</div><div class="frm">' + fld('Días respecto al vencimiento', '3 días antes', extra=T('<i:ab:14>')) + fld('Hora', '08:00') + '</div>'
              + T('<div class="swr"><<t>><div><b style="font-size:13.5px">Activo</b></div></div>', t=tg(True, lab='Activo')),
              '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p">Guardar</button>', 480)

# ------------------------------------------------------------------ Envíos
ENVS = [('13 dic, 10:41', 'María López', 'Servicio suspendido', 'wa', 'WhatsApp', '+502 5512 3487', chip('ok', 'check', 'Enviado')),
        ('13 dic, 10:41', 'María López', 'Servicio suspendido', 'mail', 'Correo', 'maria.lopez@ejemplo.gt', chip('ne', 'menos', 'Omitido')),
        ('13 dic, 10:12', 'Juan Pérez', 'Pago registrado', 'enviar', 'Telegram', '@juanperez', chip('ok', 'check', 'Enviado')),
        ('13 dic, 09:58', 'Ana García', 'Factura vencida', 'mail', 'Correo', 'ana.garcia@ejemplo.gt', chip('er', 'x', 'Fallido')),
        ('13 dic, 09:30', 'Luis Ramírez', 'Recordatorio de pago 3', 'wa', 'WhatsApp', '+502 4021 7765', chip('cy', 'reloj', 'En cola')),
        ('13 dic, 08:00', 'Carmen Ortiz', 'Recordatorio de pago 1', 'mail', 'Correo', 'carmen.ortiz@ejemplo.gt', chip('ok', 'check', 'Enviado')),
        ('12 dic, 17:22', 'Pedro Méndez', 'Comprobante aprobado', 'wa', 'WhatsApp', '+502 3390 1120', chip('ok', 'check', 'Enviado')),
        ('12 dic, 16:05', 'Sofía Castillo', 'Factura emitida', 'mail', 'Correo', 'sofia.castillo@ejemplo.gt', chip('ok', 'check', 'Enviado'))]
CE = '92px minmax(0,0.8fr) minmax(0,1.15fr) 92px minmax(0,1.3fr) 96px 14px'
env_html = T('''<div style="display:{{t.env.v}};flex:1;min-height:0;flex-direction:column">
 <div style="padding:12px 18px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><div class="busca" style="height:34px;flex:1;min-width:160px"><i:user:14>Filtrar por cliente</div><div class="busca" style="height:34px;width:170px"><i:bus:14>Filtrar por aviso</div><<s1>><<s2>></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Fecha</span><span>Cliente</span><span>Aviso</span><span>Canal</span><span>Destino</span><span>Estado</span><span></span></div>
 <div class="sc" style="flex:1"><<r>></div>
 <div class="pf"><span class="m2" style="flex:1">Más recientes primero · hora de Guatemala</span><button class="btn o sm"><i:izq:13>Anteriores</button><button class="btn o sm">Siguientes<i:der:13></button></div>
</div>''', c=CE, s1=sel2('Todos los canales'), s2=sel2('Todos los estados'),
               r=''.join(T('<div class="lr <<o>>" style="grid-template-columns:<<c>>" onClick="{{d.env.ir}}"><span class="m2" style="font-size:12.5px"><<f>></span><b class="el"><<cl>></b><span class="el"><<a>></span><span style="display:inline-flex;gap:6px;align-items:center"><i:<<ci>>:14><<cn>></span><span class="el m2" style="font-size:12.5px"><<de>></span><div><<e>></div><span style="color:#94A3B8"><i:der:15></span></div>',
                           o=('on' if i == 1 else ''), c=CE, f=f, cl=cl, a=a, ci=ci, cn=cn, de=de, e=e) for i, (f, cl, a, ci, cn, de, e) in enumerate(ENVS)))
env_cuerpo = T('''<<al>>
<div><<k1>><<k2>><<k3>><<k4>><<k5>></div>
<div><div class="mini" style="margin-bottom:8px">Lo que se iba a enviar</div><div class="ta" style="min-height:0;background:#F8FAFC"><b>Asunto:</b> Tu servicio fue suspendido<br>Hola María López, tu servicio S-000412 quedó suspendido por un saldo pendiente de Q 250.00…</div></div>''',
               al=alerta('nf', 'info', 'Omitido: ya salió por WhatsApp.', 'Iris eligió WhatsApp para este cliente y Argos no repite el aviso por correo.'),
               k1=kv('Cliente', 'María López'), k2=kv('Aviso', 'Servicio suspendido'), k3=kv('Canal', 'Correo · maria.lopez@ejemplo.gt'), k4=kv('Fecha', '13 dic 2026, 10:41 (Guatemala)'), k5=kv('Motivo', '<span class="mono" style="font-size:12px">entregado_por_iris</span>'))
lado_env = lado('d', 'env', 'mail', 'ne', 'Envío #18 422', 'Servicio suspendido · Correo', env_cuerpo, '<span style="flex:1"></span><button class="btn o">' + T('<i:user:15>') + 'Ver cliente</button>', 440)

# ------------------------------------------------------------------ Ajustes (una sola entrada) y su buscador
def ajustes_nav():
    grupos = [('Clientes y portal', [('tag', 'Campos personalizados'), ('llave', 'Contraseña del portal'), ('servidor', 'Nodos del portal')]),
              ('Red y equipos', [('corte', 'Corte, caídas y retiro'), ('inv', 'Inventario')]),
              ('Comunicación e integraciones', [('campana', 'Avisos'), ('bloques', 'Integraciones'), ('subir', 'Importar desde otro sistema')]),
              ('Usuarios y seguridad', [('user', 'Usuarios'), ('escudo', 'Roles y permisos'), ('llave', 'Tokens de API')])]
    h = ''
    for g, its in grupos:
        h += f'<div class="ng">{g}</div>' + ''.join(T('<span class="ni <<o>>"><i:<<i>>:16><<t>><<n>></span>', o='on' if t == 'Avisos' else '', i=i, t=t,
                                                       n=(' <span class="nuevo" style="margin-left:auto">nuevo</span>' if t == 'Avisos' else '')) for i, t in its)
    return T('''<aside class="isla" style="width:256px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0;position:relative" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px;display:{{b.no.v}}"><i:bus:15>Buscar un ajuste…</div><div class="busca" style="margin:0 4px 6px;display:{{b.bus.v}};color:#0F172A;border-color:#4F46E5;box-shadow:0 0 0 3px rgba(79,70,229,.15)"><i:bus:15>plantillas<span style="flex:1"></span><i:cerrar:14></div><div class="sc" style="flex:1;display:{{b.no.b}}"><<h>></div>
<<res>></aside>''', h=h, res=resultados)


resultados = T('''<div class="res" style="display:{{b.bus.v}}" role="listbox" aria-label="Resultados">
 <div class="ng" style="padding-top:6px">4 resultados</div>
 <div class="ri on"><i:campana:16><div><b>Avisos</b><small>Canales · Avisos y textos · Recordatorios · Envíos. Encontrado por «<span class="mk">plantillas</span> de avisos» y «<span class="mk">plantillas</span> de WhatsApp»</small></div></div>
 <div class="ri"><i:wa:16><div><b>Avisos › WhatsApp por Iris</b><small><span class="mk">Plantillas</span> de Iris: estado de Meta y vista previa</small></div></div>
 <div class="ri"><i:doc:16><div><b>Plantillas de documentos</b><small>Aviso de cobro, recibo y contrato</small></div></div>
 <div class="ri"><i:fac:16><div><b>Plantillas de facturación</b><small>Ciclo, corte y reglas de promesas</small></div></div>
 <div class="m2" style="padding:10px 10px 0;font-size:12px;line-height:1.45;border-top:1px solid #EEF0F5;margin-top:6px">También encuentran «Avisos»: correo, SMTP, Telegram, WhatsApp, plantillas, recordatorios y envíos.</div>
</div>''')

# ------------------------------------------------------------------ escritorio
cabeza = head('Avisos', 'Qué les avisa Argos a tus clientes y a tu equipo, por qué canal y con qué texto. WhatsApp sale por Iris.',
              TEMA_HINT, 'Ayuda: avisos')
seg_html = T('''<div class="segb" style="display:{{noLecG}}"><button class="ts {{t.can.cls}}" onClick="{{t.can.ir}}"><i:campana:14>Canales</button><button class="ts {{t.tex.cls}}" onClick="{{t.tex.ir}}"><i:mensaje:14>Avisos y textos</button><button class="ts {{t.rec.cls}}" onClick="{{t.rec.ir}}"><i:alarma:14>Recordatorios</button><button class="ts {{t.env.cls}}" onClick="{{t.env.ir}}"><i:enviar:14>Envíos</button></div>
<div style="display:{{w.lec.v}};align-items:center;gap:8px"><span class="ico ok" style="width:30px;height:30px;border-radius:10px"><i:wa:15></span><b style="font-size:15px">WhatsApp por Iris</b><<sl>></div>''', sl=chip('ne', 'ojo', 'Solo lectura'))
ambito = T('<div style="display:{{ambV}};align-items:center;gap:8px"><span class="m2" style="font-size:12.5px">Configuración de</span><<s>></div>', s=sel2('Global (todas las empresas)', ico='globo'))
tarjeta = T('''<section class="isla pan" style="flex:1;min-height:0;padding:0">
 <div class="ph2" style="flex-wrap:wrap;gap:10px"><<seg>><span style="flex:1"></span><<amb>></div>
 <<can>><<tex>><<rec>><<env>>
</section>''', seg=seg_html, amb=ambito, can=can_html, tex=tex_html, rec=rec_html, env=env_html)

cuerpo_d = T('''<div style="display:flex;gap:12px;flex:1;min-height:0"><<nav>>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;min-height:0">
 <<head>>
 <<tar>>
</div></div>''', nav=ajustes_nav(), head=cabeza, tar=tarjeta)

# paneles del aviso de WhatsApp
c1, p1, a1 = detalle('factura_vencida', PL_OK)
c2, p2, a2 = detalle('promesa_por_vencer', PL_PRO)
lado1 = lado('d', 'pla', 'wa', 'ok', a1[1], T('<<w>> · <span class="codm">factura_vencida</span>', w=a1[2]), c1, p1, 460)
lado2 = lado('d', 'plr', 'wa', 'er', a2[1], T('<<w>> · <span class="codm">promesa_por_vencer</span>', w=a2[2]), c2, p2, 460)

ley_rows = ''.join(T('<div class="est"><div style="flex:0 0 220px"><<c>><span class="codm">Meta: <<k>></span></div><div style="flex:1;min-width:0"><<d>> <<u>></div></div>',
                     c=chip(v[0], v[1], v[2]), k=k, d=v[3], u=('' if v[4] else '<b style="font-weight:600">No se usa.</b>')) for k, v in ESTADOS.items())
m_ley = modal('m', 'ley', 'nf', 'info', 'Qué significa cada estado de una plantilla', '<div class="m2" style="margin-bottom:4px;font-size:13px">Los pone Meta (la empresa de WhatsApp). Solo «Aprobada» y «Aprobada, con aviso de calidad» se pueden usar para avisar; la segunda cuenta como «por revisar».</div>' + ley_rows,
              '<span style="flex:1"></span><button class="btn p">Entendido</button>', 660)

isla_cam = T('<div style="display:{{g.cam.v}}"><<i>></div>', i=idn('<span class="dt"></span><span>2 cambios sin guardar</span><span class="bt o">Descartar</span><span class="bt p">' + T('<i:guardar:14>') + 'Guardar</span>', 'left:calc(50% + 190px)'))

V_D = '<div class="velo2" style="display:{{veloLado}}"></div>'
BOT = 'padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155'
nota_items = [('t', 'can', 'Canales'), ('t', 'tex', 'Avisos y textos'), ('t', 'rec', 'Recordatorios'), ('t', 'env', 'Envíos'), None,
              ('c', 'wa', 'WhatsApp'), ('c', 'co', 'Correo'), ('c', 'te', 'Telegram'), ('c', 'eq', 'Alertas equipo'), None,
              ('w', 'ok', 'Normal'), ('w', 'pro', 'Por revisar'), ('w', 'lec', 'Solo lectura'), ('w', 'off', 'Iris apagado'), ('w', 'err', 'Error'), ('w', 'car', 'Cargando'), None,
              ('e', '504', '504'), ('e', '502', '502'), ('e', 'ver', 'Versión'), ('e', 'emp', 'Empresa'), None,
              ('d', 'pla', 'Aviso aprobado'), ('d', 'plr', 'Aviso rechazado'), ('d', 'txt', 'Editar texto'), ('d', 'env', 'Envío'), ('m', 'ley', 'Estados'), ('m', 'rec', 'Recordatorio'), ('b', 'bus', 'Buscar'), ('g', 'cam', 'Sin guardar')]
nota_bs = ''.join('<div style="width:100%;height:1px;background:#334155;margin:2px 0"></div>' if it is None else
                  T('<button class="fc" style="<<s>>" onClick="{{<<g>>.<<i>>.ir}}"><<n>></button>', s=BOT, g=it[0], i=it[1], n=it[2]) for it in nota_items)
nota_d = T('<div style="display:{{notaV}}"><div class="nota" style="left:124px;bottom:28px;width:300px"><b>Estados del tablero</b><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"><<b>></div></div></div>', b=nota_bs)

LOG_D = (L_R + " const w = (st.w || 'ok'); const d = (st.d || 'no'); const t = (st.t || 'can');"
         " out.wOk = w === 'ok' ? 'flex' : 'none'; out.waOn = w === 'off' ? 'none' : 'inline'; out.waOff = w === 'off' ? 'inline' : 'none'; out.noLecG = w === 'lec' ? 'none' : 'flex'; out.noLecB = w === 'lec' ? 'none' : 'block';"
         " out.ambV = ((t === 'can' || t === 'tex') && w !== 'lec') ? 'flex' : 'none';"
         " out.veloLado = d !== 'no' ? 'block' : 'none'; out.notaV = st.cap ? 'none' : 'block';"
         " if (w === 'lec') { out.t = { can: { cls: 'on', v: 'flex' }, tex: { v: 'none' }, rec: { v: 'none' }, env: { v: 'none' } }; out.c = { wa: { cls: 'on', v: 'flex' }, co: { v: 'none' }, te: { v: 'none' }, eq: { v: 'none' } }; }")
tablero('Avisos.dc.html',
        'Avisos · escritorio: una sola entrada en Ajustes con su buscador; pestañas Canales, Avisos y textos, Recordatorios y Envíos; WhatsApp por Iris con su interruptor, un interruptor por aviso y las plantillas de Iris (normal, por revisar, solo lectura, Iris apagado, errores con «Reintentar» y cargando); panel de un aviso de WhatsApp, editar el texto de un aviso, recordatorio y detalle de un envío (estado {"t":"can"|"tex"|"rec"|"env"}, {"c":"wa"|"co"|"te"|"eq"}, {"w":"ok"|"pro"|"lec"|"off"|"err"|"car"}, {"e":"504"|"502"|"ver"|"emp"}, {"d":"pla"|"plr"|"txt"|"env"}, {"m":"ley"|"rec"}, {"b":"bus"}, {"g":"cam"}, {"cap":1})',
        shell2('aj', ['Ajustes', 'Comunicación e integraciones', 'Avisos'], cuerpo_d, isla_cam + V_D + lado1 + lado2 + lado_txt + lado_env + V_R + m_ley + m_rec + nota_d),
        tlogic({'t': (['can', 'tex', 'rec', 'env'], 'can'), 'c': (['wa', 'co', 'te', 'eq'], 'wa'), 'w': (['ok', 'pro', 'lec', 'off', 'err', 'car'], 'ok'),
                'e': (['504', '502', 'ver', 'emp'], '504'), 'd': (['no', 'pla', 'plr', 'txt', 'env'], 'no'), 'm': (['no', 'ley', 'rec'], 'no'),
                'b': (['no', 'bus'], 'no'), 'g': (['no', 'cam'], 'no')}, None, LOG_D),
        css=CSS_P)


# ------------------------------------------------------------------ teléfono
def mseg(on):
    its = [('can', 'Canales'), ('tex', 'Textos'), ('rec', 'Recordatorios'), ('env', 'Envíos')]
    return '<div class="segb" style="display:flex;overflow:auto;flex:0 0 auto">' + ''.join(f'<button class="ts {"on" if k == on else ""}">{n}</button>' for k, n in its) + '</div>'


def mfilas(pls):
    out = ''
    for gk, gn in GRUPOS:
        its = [a for a in AVISOS if a[3] == gk]
        out += T('<div class="mini" style="padding:4px 4px 0"><<g>></div><div class="mcd">', g=gn)
        for cod, nom, cuando, _g, _v in its:
            pl = pls[cod]
            ch, sub = como_sale(cod, pl)
            linea = (T('<span class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="mono" style="font-size:11.5px"><<n>></span><<e>></span>', n=pl[0], e=est_chip(pl[1]) if pl[1] != 'APPROVED' else '')
                     if pl else '<span class="m2" style="font-size:12px">No hay plantilla en Iris</span>')
            out += T('<div class="ml"><div style="display:flex;gap:10px;align-items:center"><b style="flex:1;min-width:0;font-size:14px" class="el"><<n>></b><<sw>></div><div><<ch>></div><<l>></div>', n=nom, ch=ch, l=linea, sw=tg(cod not in WA_APAGADO, lab='Por WhatsApp: ' + nom))
        out += '</div>'
    return out


def mwa_top(pls, aviso=''):
    wa, arg, rev = conteos(pls)
    return T('''<div class="mcd" style="padding:12px 14px;gap:8px"><div class="swr"><<sw>><div><b>Avisos por WhatsApp</b><span class="m2">Salen por la mensajería de Iris.</span></div></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<ci>><span class="codm">contrato 0.15.0</span></div></div>
<div class="nums"><div><span>Por WhatsApp</span><b><<w>></b></div><div><span>Texto de Argos</span><b><<a>></b></div><div><span>Por revisar</span><b class="<<rc>>"><<r>></b></div></div><<av>>
<div class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center;padding:0 4px;flex-wrap:wrap"><i:reloj:12>Leído de Iris <<l>> · <button class="lnk" style="font-size:12px">Leer otra vez</button> · <button class="lnk" style="font-size:12px">Estados</button></div>''',
             sw=tg(True, lab='Avisos por WhatsApp'), ci=chip('ok', 'plug', 'Iris conectado'), w=wa, a=arg, r=rev, rc=('wa' if rev else ''), av=aviso, l=LEIDO)


def mbloque(p, html, gap=10):
    return T('<div style="display:{{p.<<p>>.v}};flex-direction:column;gap:<<g>>px"><<h>></div>', p=p, h=html, g=gap)


m_aj = mbloque('aj', T('''<div class="busca"><i:bus:15>Buscar un ajuste…</div>
<div class="mini" style="padding:4px 4px 0">Comunicación e integraciones</div>
<div class="mcd"><div class="ml" style="flex-direction:row;align-items:center;gap:12px;background:#F5F7FF"><span class="ico ok"><i:campana:17></span><div style="flex:1;min-width:0"><b style="font-size:14.5px;display:flex;gap:6px;align-items:center">Avisos <span class="nuevo">nuevo</span></b><span class="m2" style="font-size:12.5px;line-height:1.4;display:block">Correo, Telegram y WhatsApp por Iris: canales, textos, recordatorios y envíos</span></div><span style="color:#94A3B8"><i:der:16></span></div>
<div class="ml" style="flex-direction:row;align-items:center;gap:12px"><span class="ico nf"><i:bloques:17></span><div style="flex:1;min-width:0"><b style="font-size:14.5px">Integraciones</b><span class="m2" style="font-size:12.5px;display:block">Iris, Horus Flow, SmartOLT y ACS</span></div><span style="color:#94A3B8"><i:der:16></span></div>
<div class="ml" style="flex-direction:row;align-items:center;gap:12px"><span class="ico nf"><i:subir:17></span><div style="flex:1;min-width:0"><b style="font-size:14.5px">Importar desde otro sistema</b><span class="m2" style="font-size:12.5px;display:block">Mikrowisp, SmartISP, WispHub o Excel</span></div><span style="color:#94A3B8"><i:der:16></span></div></div>
<div class="mini" style="padding:4px 4px 0">Usuarios y seguridad</div>
<div class="mcd"><div class="ml" style="flex-direction:row;align-items:center;gap:12px"><span class="ico nf"><i:user:17></span><b style="flex:1;font-size:14.5px">Usuarios</b><span style="color:#94A3B8"><i:der:16></span></div><div class="ml" style="flex-direction:row;align-items:center;gap:12px"><span class="ico nf"><i:escudo:17></span><b style="flex:1;font-size:14.5px">Roles y permisos</b><span style="color:#94A3B8"><i:der:16></span></div></div>'''))
m_can = mbloque('can', mseg('can') + T('''<div class="m2" style="display:flex;gap:6px;align-items:center;padding:0 4px;font-size:12.5px"><i:globo:13>Configuración de: <b style="color:inherit">Global</b><button class="lnk" style="font-size:12.5px;margin-left:auto">Cambiar</button></div>
<div class="mcd"><<r>></div>
<div class="m2" style="font-size:12px;padding:0 4px;line-height:1.45">Si el hecho nació en Iris (un pago por chat), Argos no avisa: lo hace Iris en la conversación.</div>''',
                                       r=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:12px"><span class="ico <<ic>>"><i:<<i>>:17></span><div style="flex:1;min-width:0"><b style="font-size:14.5px;display:block"><<n>></b><<ch>></div><span style="color:#94A3B8"><i:der:16></span></div>', ic=icl, i=i, n=n, ch=ch) for _k, i, icl, n, ch in TILES)))
m_wa = mbloque('wa', mwa_top(PL_OK) + T('<div class="segb" style="display:flex;overflow:auto"><button class="ts on">Todos</button><button class="ts">WhatsApp</button><button class="ts">Argos</button><button class="ts">Por revisar</button></div>') + mfilas(PL_OK))
m_pro = mbloque('pro', mwa_top(PL_PRO, alerta('wa', 'alerta', '5 plantillas por revisar.', 'Esos avisos llegan por correo y Telegram hasta que Meta las apruebe. Se corrigen en Iris.'))
                + T('<div class="segb" style="display:flex;overflow:auto"><button class="ts">Todos</button><button class="ts">WhatsApp</button><button class="ts">Argos</button><button class="ts on">Por revisar <span class="c rj">5</span></button></div>') + mfilas(PL_PRO))
mc2, _mp2, _ma2 = detalle('promesa_por_vencer', PL_PRO)
m_det = mbloque('det', mc2 + T('<div class="m2" style="font-size:12px;line-height:1.45">El texto se cambia solo en Iris. <<p>></div>', p=ped('enlace a la plantilla')), 14)


def mvacio(p, ico, icls, tit, txt, codigo, cab=True):
    top = mwa_top(PL_OK).split('<div class="nums">')[0] if cab else ''
    return mbloque(p, T('''<<top>><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;padding:28px 12px 0">
 <span class="ico <<ic>>" style="width:56px;height:56px;border-radius:18px"><i:<<i>>:26></span><b style="font-size:17px"><<t>></b><p class="m2" style="margin:0;font-size:13.5px;line-height:1.55"><<x>></p>
 <span class="codm">Código: <<c>></span></div>''', top=top, ic=icls, i=ico, t=tit, x=txt, c=codigo))


m_off = mvacio('off', 'plug', 'ne', 'Iris no está conectado', 'WhatsApp por Iris necesita la conexión con Iris. Mientras tanto, los avisos salen por correo y Telegram con el texto de Argos.', 'iris_apagado · 422', cab=False)
m_err = mvacio('err', 'nube_x', 'er', 'Iris no respondió a tiempo', 'Suele ser pasajero. Los avisos siguen saliendo como siempre.', 'iris_sin_respuesta · 504')
m_car = mbloque('car', T('<div class="m2" style="display:flex;gap:8px;align-items:center;padding:4px;font-size:13px" aria-busy="true"><span class="gira"><i:refresh:14></span>Leyendo las plantillas de Iris…</div><div class="nums"><<k>></div><div class="mcd"><<r>></div>',
                         k=''.join('<div><span class="sk" style="width:70%"></span><span class="sk" style="width:40%;height:20px;margin-top:6px"></span></div>' for _ in range(3)),
                         r=''.join('<div class="ml"><span class="sk" style="width:65%"></span><span class="sk" style="width:45%;height:20px;border-radius:999px"></span><span class="sk" style="width:55%;height:10px"></span></div>' for _ in range(6))))
m_tex = mbloque('tex', mseg('tex') + T('<div class="segb" style="display:flex;overflow:auto"><button class="ts on">Al cliente</button><button class="ts">Recordatorios</button><button class="ts">Al equipo</button></div><div class="busca"><i:bus:15>Buscar un aviso…</div>') + ''.join(
    T('<div class="mcd"><div class="ml" style="flex-direction:row;align-items:center;gap:10px;background:#F8FAFC" data-tipo><div style="flex:1;min-width:0"><b style="font-size:14px"><<n>></b><span class="m2" style="display:block;font-size:12px"><<s>></span></div><<t>></div><<e>></div>',
      n=nom, s=('Se envía' if on else 'No se envía por ningún canal'), t=tg(on, lab='Se envía: ' + nom),
      e=''.join(T('<div class="ml" style="<<o>>"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1;font-size:13.5px" class="el"><<n>></b><span style="color:#94A3B8"><i:der:15></span></div><div style="display:flex;gap:6px;flex-wrap:wrap"><span class="m2" style="font-size:12px;display:inline-flex;gap:4px;align-items:center"><i:mail:12>Correo</span><<c1>><span class="m2" style="font-size:12px;display:inline-flex;gap:4px;align-items:center;margin-left:4px"><i:wa:12>WhatsApp</span><<c3>></div></div>',
                  o=('' if on else 'opacity:.62'), n=en, c1=c1, c3=c3) for en, _ec, c1, _c2, c3 in evs)) for nom, _d, on, evs in TIPOS[:4]))
m_txt = mbloque('txt', txt_cuerpo, 14)
m_rec = mbloque('rec', mseg('rec') + T('<div class="m2" style="font-size:12.5px;padding:0 4px;line-height:1.45">Hasta tres recordatorios por factura sin pagar. Su texto está en Textos.</div><div class="mcd"><<r>></div>', r=''.join(
    T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b style="font-size:14px;display:block"><<n>></b><span style="font-size:13px"><<d>></span><span class="m2" style="display:block;font-size:12px">a las <<h>> h (Guatemala)</span></div><<e>><span style="color:#94A3B8"><i:der:15></span></div>',
      n=n, d=d, h=h, e=(chip('ok', 'check', 'Activo') if on else chip('ne', 'apag', 'Apagado'))) for n, d, h, on in RECS)))
m_env = mbloque('env', mseg('env') + T('<div style="display:flex;gap:8px"><div class="busca" style="flex:1"><i:bus:15>Cliente o aviso</div><button class="btn o" style="padding:9px 12px"><i:filtro:15>Filtros</button></div><div class="mcd"><<r>></div>', r=''.join(
    T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1;font-size:14px" class="el"><<cl>></b><<e>></div><span style="font-size:13px"><<a>></span><span class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center"><i:<<ci>>:12><<cn>> · <<f>></span></div>', cl=cl, e=e, a=a, ci=ci, cn=cn, f=f) for f, cl, a, ci, cn, de, e in ENVS[:6])))

mtop_p = mtop('{{mt}}', '{{ms}}', LUNA)
macc = T('''<div class="cacc" style="display:{{p.det.v}}"><button class="btn o" style="flex:1"><i:externo:15>Abrir en Iris</button></div>
<div class="cacc" style="display:{{p.off.v}}"><button class="btn p"><i:plug:15>Ir a la conexión con Iris</button></div>
<div class="cacc" style="display:{{p.err.v}}"><button class="btn p"><i:refresh:15>Reintentar</button></div>
<div class="cacc" style="display:{{p.txt.v}}"><button class="btn p"><i:guardar:15>Guardar</button></div>''')
nota_m = T('<div style="display:{{notaV}}"><<n>></div>', n=nota_estados('Estados', 'p', [('aj', 'Ajustes'), ('can', 'Canales'), ('wa', 'WhatsApp'), ('pro', 'Por revisar'), ('det', 'Aviso'), ('off', 'Apagado'), ('err', 'Error'), ('car', 'Cargando'), ('tex', 'Textos'), ('txt', 'Editar'), ('rec', 'Recordatorios'), ('env', 'Envíos')], 'left:12px;right:12px;top:auto;bottom:140px;width:auto'))
TIT_M = {'aj': ('Ajustes', EMPRESA), 'can': ('Avisos', 'Ajustes · ' + EMPRESA), 'wa': ('WhatsApp por Iris', 'Avisos › Canales'), 'pro': ('WhatsApp por Iris', 'Avisos › Canales'),
         'det': ('Promesa de pago por vencer', 'Sale con el texto de Argos'), 'off': ('WhatsApp por Iris', 'Avisos › Canales'), 'err': ('WhatsApp por Iris', 'Avisos › Canales'),
         'car': ('WhatsApp por Iris', 'Avisos › Canales'), 'tex': ('Avisos', 'Ajustes · ' + EMPRESA), 'txt': ('Servicio suspendido', 'Avisos › Avisos y textos'),
         'rec': ('Avisos', 'Ajustes · ' + EMPRESA), 'env': ('Avisos', 'Ajustes · ' + EMPRESA)}
LOG_M = (" const p = st.p || 'can'; const TM = " + json.dumps(TIT_M, ensure_ascii=False) + "; out.mt = TM[p][0]; out.ms = TM[p][1]; out.waOn = 'inline'; out.waOff = 'none'; out.notaV = st.cap ? 'none' : 'block';")
tablero('AvisosMovil.dc.html',
        'Avisos · teléfono: la entrada en Ajustes, Canales, WhatsApp por Iris con sus interruptores y plantillas (normal, por revisar, Iris apagado, error, cargando), el panel de un aviso, Avisos y textos, editar un texto, Recordatorios y Envíos (estado {"p":"aj"|"can"|"wa"|"pro"|"det"|"off"|"err"|"car"|"tex"|"txt"|"rec"|"env"}, {"cap":1})',
        mfr(mtop_p, m_aj + m_can + m_wa + m_pro + m_det + m_off + m_err + m_car + m_tex + m_txt + m_rec + m_env, macc, 'mas', nota_m),
        tlogic({'p': (['aj', 'can', 'wa', 'pro', 'det', 'off', 'err', 'car', 'tex', 'txt', 'rec', 'env'], 'can')}, None, LOG_M), css=CSS_P, movil=True)


# ------------------------------------------------------------------ canvas.json: página «Avisos (canales, textos y WhatsApp de Iris): aprobada (13 dic)»
VIEJOS = ['PlantillasIris.dc.html', 'PlantillasIrisMovil.dc.html']


def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'avisos_1213'
    d['pages'] = [p_ for p_ in d['pages'] if p_.get('id') not in ('plantillas_iris_1212', pid)] + [{'id': pid, 'name': 'Avisos (canales, textos y WhatsApp de Iris): aprobada (13 dic)'}]
    for v in VIEJOS:
        d['boards'].pop(v, None)
        if v in d['order']:
            d['order'].remove(v)
        if os.path.exists(os.path.join(SALIDA, v)):
            os.remove(os.path.join(SALIDA, v))
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    for fn, titulo, m in BOARDS:
        if m:
            d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 390, 'x': 1360, 'y': 0}
            if fn not in d['order']:
                d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
