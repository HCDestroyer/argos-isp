# SmartOLT: traer configuración · propuesta (pendiente de aprobación del PM, 30 nov 2026).
# Pedido del PM: «replicar la configuración de SmartOLT a Argos, con un setup paso a paso donde se elige qué sí y
# qué no se quiere replicar, además de los perfiles de velocidad también según los planes».
# Tableros (escritorio y teléfono):
#   PlanSmartoltImportarEntrada(Red) por dónde se entra: la cuenta de SmartOLT (Ajustes) y Red › OLT vacía
#   PlanSmartoltImportarVer         paso 1 · ver qué hay en SmartOLT frente a Argos (coincide, solo en SmartOLT, distinto)
#   PlanSmartoltImportarElegir      paso 2 · casillas por elemento y por grupo, y qué hacer con lo distinto
#   PlanSmartoltImportarPlanes      paso 3 · perfiles de velocidad ↔ planes de Argos (sugerido, crear plan, sin plan)
#   PlanSmartoltImportarConfirmar   paso 4 · resumen (crear, ligar, omitir; nada se borra) y confirmación (409)
#   PlanSmartoltImportarResultado   paso 5 · hecho, omitido, falló y reintentar (idempotente)
#   PlanSmartoltImportarMovil       los 5 pasos en el teléfono (estado {"p":"1".."5"})
# Lo que dibuja sale de la API real de SmartOLT (openapi.json, oct 2026): get_olts (subscription_expired),
# get_olt_pon_ports_details, get_vlans (scope), get_zones, get_speed_profiles (speed en kbps, direction, type) y
# get_authorization_presets (upload/download_speed_name, vlan, zone_name). En Argos: network.olts, olt_puertos_pon,
# vlans (siempre de un router), core.zonas, planes (bajada/subida kbps) e integraciones.equipos_perfiles (OLT + plan → preset).
# Lo que la API de Argos aún no tiene está en decisiones-pm.md («SmartOLT: traer configuración»).
# Uso: python3 smartolt_importar.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 smartolt_importar.py
import os
_GEN = os.path.dirname(os.path.abspath(__file__))
_cp = open(os.path.join(_GEN, 'conta_plan.py')).read()
exec(_cp.split('# ============================ 1 ·')[0])

ic.update({
    'vlan': '<path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 4v4M14 10v4M10 16v4"/>',
    'traer': '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
    'ligar': ic['link'],
})

CSSI = '''
.sc>*{flex-shrink:0}
.ck2.dis{background:#E2E8F0;border-color:#E2E8F0}
.sgm{display:inline-flex;gap:2px;padding:3px;background:#F1F5F9;border-radius:11px}
.sgm span{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:8px;font-size:12px;font-weight:600;color:#64748B;white-space:nowrap;cursor:pointer}
.sgm span.on{background:#fff;color:#4338CA;box-shadow:0 1px 4px rgba(15,23,42,.12)}
.sgm span.off{opacity:.45;cursor:not-allowed}
.gh{display:flex;align-items:center;gap:10px;padding:10px 18px;background:#FAFBFE;border-bottom:1px solid #EEF0F5;font-size:13px}
.gh b{font-size:13.5px}
.sel2{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:10px;border:1px solid #CBD5E1;background:#fff;font-size:12.5px;font-weight:600;color:#334155;white-space:nowrap;max-width:100%;overflow:hidden}
.sel2.sug{border-color:#A5B4FC;background:#EEF2FF;color:#3730A3}
.sel2.fal{border-color:#FCD34D;background:#FFFBEB;color:#92400E}
.cnt3{display:flex;gap:10px;flex:0 0 auto}
.cnt3 .kt{padding:10px 14px}.cnt3 .kt .kv{font-size:21px}
.flecha{color:#94A3B8;display:flex;justify-content:center}
.dif2{font-size:12px;color:#92400E;margin-top:3px}
.pr5{display:flex;gap:4px}.pr5 i{flex:1;height:5px;border-radius:999px;background:#E2E8F0}.pr5 i.on{background:#4F46E5}.pr5 i.ok{background:#22C55E}
.res{display:flex;flex-direction:column;gap:0;min-width:0}
.res .rl{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid #F1F5F9;font-size:13px}
.res .rl:first-child{border-top:0}
.pg{height:8px;border-radius:999px;background:#EEF0F5;overflow:hidden}.pg>i{display:block;height:100%;background:#4F46E5;border-radius:999px}
.mini{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B}
.osc .ck2.dis{background:#1E2638;border-color:#1E2638}
.osc .sgm{background:#0F1524}.osc .sgm span{color:#94A3B8}.osc .sgm span.on{background:#1E2638;color:#C7D2FE;box-shadow:none}
.osc .gh{background:#0F1524!important;border-color:#1A2235}
.osc .sel2{background:#0F1524;border-color:#2A3550;color:#E2E8F0}
.osc .sel2.sug{background:rgba(129,140,248,.14);border-color:#818CF8;color:#C7D2FE}
.osc .sel2.fal{background:rgba(245,158,11,.10);border-color:rgba(245,158,11,.45);color:#FCD34D}
.osc .dif2{color:#FCD34D}
.osc .pr5 i{background:#1E2638}.osc .pr5 i.on{background:#818CF8}.osc .pr5 i.ok{background:#22C55E}
.osc .res .rl{border-color:#1A2235}
.osc .pg{background:#1E2638}.osc .pg>i{background:#818CF8}
.osc .mini{color:#94A3B8}
'''
CSS_ALL = CSSP + CSSI
LUNA = '<button class="ib f" style="width:38px;height:38px;border-radius:999px" onClick="{{tTema}}" aria-label="Tema"><i:luna:17></button>'

# ---------------- estados (ícono + texto + color) ----------------
COIN = ('ok', 'check', 'Coincide')
SOLO = ('cy', 'mas1', 'Solo en SmartOLT')
DIST = ('wa', 'dif', 'Distinto')
SARG = ('ne', 'olt', 'Solo en Argos')
NOAP = ('ne', 'info', 'No se usa en Argos')
c = lambda t: chip(*t)


def ck(on=True, dis=False):
    return T('<span class="ck2 <<o>> <<d>>"><<k>></span>', o='on' if on else '', d='dis' if dis else '', k=T('<i:check:13>') if on else '')


def sgm(sel, opts=('ligar', 'crear', 'omitir'), dis=()):
    nom = {'ligar': ('link', 'Ligar'), 'crear': ('mas1', 'Crear nueva'), 'omitir': ('x', 'Omitir'), 'crearp': ('mas1', 'Crear'), 'nada': ('check', 'Nada que hacer')}
    return '<span class="sgm">' + ''.join(T('<span class="<<c>>"><i:<<i>>:12><<t>></span>', c='on' if o == sel else ('off' if o in dis else ''), i=nom[o][0], t=nom[o][1]) for o in opts) + '</span>'


sel2 = lambda txt, cls='', ico='': T('<span class="sel2 <<c>>"><<i>><span class="el"><<t>></span><i:ab:12></span>', c=cls, t=txt, i=(f'<i:{ico}:13>' if ico else ''))

# =====================================================================================
# Datos de ejemplo (formas de SmartOLT y de Argos)
# =====================================================================================
CUENTA = 'Principal · redesdelvalle.smartolt.com'
EMPRESA = 'Redes del Valle'
# OLT: (id, smartolt, hardware, ip, argos, estado, detalle/diferencia, aviso)
OLTS = [
    ('c01', 'OLT-CENTRO-01', 'Huawei MA5800-X7', '10.20.0.11', 'OLT Centro', COIN, 'Ya ligadas', ''),
    ('n02', 'OLT-NORTE-02', 'ZTE C320', '10.20.0.12', 'OLT Norte', DIST, 'Modelo: ZTE C320 en SmartOLT · ZTE C300 en Argos', ''),
    ('s04', 'OLT-SUR-04', 'Huawei MA5683T', '10.20.0.14', '', SOLO, '', ''),
    ('p05', 'OLT-PLAYA-05', 'ZTE C600', '10.20.0.15', '', SOLO, '', 'Suscripción vencida en SmartOLT: no da sus puertos ni sus ONU'),
]
OLT_SOLO_ARGOS = ('OLT Escuintla', 'Huawei MA5608T · sin cuenta de SmartOLT')
PUERTOS = [  # (olt, [(id smartolt, onus, argos, estado, dif)])
    ('OLT-CENTRO-01', 'OLT Centro', [('0/1/1', 64, '0/1/1', COIN, ''), ('0/1/2', 58, '0/1/2', COIN, ''), ('0/1/3', 41, '0/1/3', COIN, ''), ('0/1/4', 37, '0/1/4', COIN, ''),
                                     ('0/2/1', 22, '0/2/1', COIN, ''), ('0/2/2', 19, '0/2/2', COIN, ''), ('0/2/3', 6, '', SOLO, ''), ('0/2/4', 0, '', SOLO, '')]),
    ('OLT-NORTE-02', 'OLT Norte', [('1/1', 52, '0/1/1', DIST, 'Argos lo escribe 0/1/1; SmartOLT 1/1 (sin marco)'), ('1/2', 47, '0/1/2', DIST, 'Argos lo escribe 0/1/2; SmartOLT 1/2'),
                                   ('1/3', 12, '', SOLO, ''), ('1/4', 0, '', SOLO, '')]),
    ('OLT-SUR-04', '', [('0/1/1', 33, '', SOLO, ''), ('0/1/2', 28, '', SOLO, ''), ('0/1/3', 9, '', SOLO, ''), ('0/1/4', 0, '', SOLO, '')]),
]
# VLAN: (olt, vlan, scope, argos, estado, detalle)
VLANS = [
    ('OLT-CENTRO-01', '101', 'Internet', 'VLAN 101 · RB-Centro (sfp-sfpplus1)', COIN, 'Puerto 0/1/1'),
    ('OLT-CENTRO-01', '102', 'Internet', 'VLAN 102 · RB-Centro (sfp-sfpplus1)', COIN, 'Puerto 0/1/2'),
    ('OLT-CENTRO-01', '900', 'IPTV', '', NOAP, 'Argos solo guarda VLAN de internet (PPPoE)'),
    ('OLT-CENTRO-01', '4000', 'Gestión / VoIP', '', NOAP, 'Argos solo guarda VLAN de internet (PPPoE)'),
    ('OLT-NORTE-02', '120', 'Internet', 'Existe en RB-Norte (detectada, sin registrar)', SOLO, 'Puertos 1/1 y 1/2'),
    ('OLT-NORTE-02', '121', 'Internet', '', SOLO, 'Puerto 1/3'),
    ('OLT-SUR-04', '130', 'Internet', '', SOLO, 'Puertos 0/1/1 a 0/1/4'),
]
ZONAS = [('Centro', 'Centro', COIN), ('Norte', 'Norte', COIN), ('Zona 4', 'Zona 4', COIN), ('San Lucas', '', SOLO), ('Parramos', '', SOLO), ('Chimaltenango', 'Chimaltenango (Chimal)', DIST)]
# perfiles de velocidad (get_speed_profiles): (nombre, dirección, kbps, tipo, plan de Argos, estado)
PERF = [
    ('10M', '↓ bajada', '10,240', 'Internet', 'Fibra 10', COIN), ('25M', '↓ bajada', '25,600', 'Internet', 'Fibra 25', COIN),
    ('50M', '↓ bajada', '51,200', 'Internet', 'Fibra 50', COIN), ('100M', '↓ bajada', '104,960', 'Internet', 'Fibra 100 (parecida: 102.5 Mbps)', COIN),
    ('300M', '↓ bajada', '307,200', 'Internet', 'Ningún plan con 300 Mbps', ('cy', 'mas1', 'Sin plan')),
    ('5M', '↑ subida', '5,120', 'Internet', 'Fibra 10', COIN), ('10M-UP', '↑ subida', '10,240', 'Internet', 'Fibra 25', COIN),
    ('25M-UP', '↑ subida', '25,600', 'Internet', 'Fibra 50', COIN), ('50M-UP', '↑ subida', '51,200', 'Internet', 'Fibra 100', COIN),
    ('100M-UP', '↑ subida', '102,400', 'Internet', 'Empresarial 200 (subida)', COIN),
    ('IPTV_20M', '↓ bajada', '20,480', 'IPTV', 'Los perfiles de IPTV no se usan en planes', NOAP),
]
CUENTAS = {'olt': (1, 2, 1), 'pon': (10, 8, 2), 'vlan': (2, 3, 0), 'zona': (3, 2, 1), 'vel': (8, 2, 0)}  # coincide, solo SmartOLT, distinto

PASOS = [('1', 'Ver qué hay', 'SmartOLT frente a Argos'), ('2', 'Elegir qué traer', 'OLT, puertos, VLAN y zonas'), ('3', 'Velocidades y planes', 'Perfiles de SmartOLT ↔ planes'),
         ('4', 'Revisar y confirmar', 'Nada se borra'), ('5', 'Resultado', 'Lo hecho y lo que falló')]


def pasos(actual):
    out = ''
    for n, t, s_ in PASOS:
        k = int(n)
        cls = 'on' if k == actual else ('ok' if k < actual else '')
        num = T('<i:check:14>') if k < actual else n
        out += T('<div class="stp <<c>>"><span class="n"><<num>></span><div style="min-width:0"><b><<t>></b><small><<s>></small></div></div>', c=cls, num=num, t=t, s=s_)
    return out


def lateral(actual, lectura=True):
    lec = T('''<div class="cd" style="gap:6px;background:#F8FAFC">
 <div class="mini">Lectura de SmartOLT</div>
 <div style="font-size:13px"><b>Hoy 09:12</b> <span class="m2">· por Ana Castillo</span></div>
 <div class="m2">14 llamadas de las 1,000 por hora que permite SmartOLT. No se vuelve a leer sola.</div>
 <button class="btn o sm" style="align-self:flex-start;margin-top:2px"><i:refresh:13>Leer otra vez</button>
</div>''') if lectura else ''
    return T('''<aside class="isla pan" style="width:268px;flex:0 0 auto;padding:12px;gap:4px">
 <div style="display:flex;align-items:center;gap:10px;padding:4px 6px 10px"><span class="ico nf" style="width:34px;height:34px;border-radius:11px"><i:olt:17></span><div style="min-width:0"><b class="el" style="display:block;font-size:13.5px">Principal</b><span class="m2 mono el" style="display:block;font-size:11.5px">redesdelvalle.smartolt.com</span></div></div>
 <<p>>
 <div style="flex:1"></div>
 <<lec>>
 <div class="av2 ok" style="align-items:flex-start;font-size:12.5px;margin-top:8px"><span style="flex:0 0 auto;display:flex"><i:escudo:15></span><div>Nada se borra ni en SmartOLT ni en Argos. En SmartOLT no se escribe nada.</div></div>
</aside>''', p=pasos(actual), lec=lec)


def wizard_head():
    return head('Traer configuración de SmartOLT', 'Cuenta <b style="color:#0F172A">Principal</b> → empresa <b style="color:#0F172A">' + EMPRESA + '</b> · copia a Argos lo que ya tienes en SmartOLT',
                TEMA_HINT, 'Ayuda: traer configuración de SmartOLT')


MIGAS = ['Ajustes', 'Integraciones', 'SmartOLT', 'Traer configuración']


def wizard(actual, contenido, over='', lectura=True):
    cuerpo = wizard_head() + T('<div style="flex:1;min-height:0;display:flex;gap:12px"><<l>><<c>></div>', l=lateral(actual, lectura), c=contenido)
    return shell2('aj', MIGAS, cuerpo, over)


def pie(resumen, botones):
    return T('<div class="pf"><span class="m2" style="flex:1;font-size:12.5px"><<r>></span><<b>></div>', r=resumen, b=botones)


ATRAS = '<button class="btn g"><i:izq:15>Atrás</button>'
SIG = lambda t='Siguiente': T('<button class="btn p"><<t>><i:der:15></button>', t=t)


def tabs_grupos(grp, con_vel=True, sufijo=None):
    it = [('olt', 'OLT', 'olt', '4'), ('pon', 'Puertos PON', 'pon', '16'), ('vlan', 'VLAN', 'vlan', '7'), ('zona', 'Zonas', 'zona', '6')]
    if con_vel:
        it.append(('vel', 'Velocidades', 'vel', '11'))
    if sufijo:
        it = [(a, b, ci, sufijo[a]) for a, b, ci, _ in it]
    return seg(grp, it)


# =====================================================================================
# 1 · Ver qué hay
# =====================================================================================
def fila_cmp(cols, a, a_sub, b, b_sub, est, dif='', op=''):
    return T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default;<<op>>"><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<as>></span></div><span class="flecha"><i:flecha:15></span><div style="min-width:0"><<b>><span class="m2 el" style="display:block"><<bs>></span></div><div><<e>><<d>></div></div>',
             c=cols, a=a, as_=a_sub, b=(f'<b class="el" style="display:block">{b}</b>' if b else '<span class="m2">—</span>'), bs=b_sub, e=c(est), d=(f'<div class="dif2">{dif}</div>' if dif else ''), op=op).replace('<<as>>', a_sub)


CV = 'minmax(0,1.1fr) 28px minmax(0,1fr) minmax(0,1.25fr)'
LH1 = lambda a, b: T('<div class="lh" style="grid-template-columns:<<c>>;border-top:0"><span><<a>></span><span></span><span><<b>></span><span>Estado</span></div>', c=CV, a=a, b=b)

v_olt = LH1('En SmartOLT', 'En Argos') + ''.join(
    fila_cmp(CV, n, f'{h} · <span class="mono" style="font-size:11.5px">{ip}</span>', a, ('ligada' if e == COIN else ('parecida por el nombre' if e == DIST else 'no existe')), e, (d if e == DIST else '') + (f'<div class="dif2"><i:alerta:12> {w}</div>' if w else ''))
    for i, n, h, ip, a, e, d, w in OLTS) + fila_cmp(CV, '<span class="m2">—</span>', '', OLT_SOLO_ARGOS[0], OLT_SOLO_ARGOS[1], SARG, 'No se toca', 'opacity:.85')
v_pon = LH1('En SmartOLT', 'En Argos')
for o, a, ps in PUERTOS:
    v_pon += T('<div class="gh"><i:olt:15><b><<o>></b><span class="m2"><<n>> puertos · <<on>> ONU</span><span style="flex:1"></span><span class="m2"><<a>></span></div>', o=o, n=len(ps), on=sum(p[1] for p in ps), a=('en Argos: ' + a) if a else 'su OLT aún no está en Argos')
    v_pon += ''.join(fila_cmp(CV, f'Puerto {p}', f'{onu} ONU', (f'Puerto {ar}' if ar else ''), '', e, d) for p, onu, ar, e, d in ps)
v_pon += '<div class="gh"><i:olt:15><b>OLT-PLAYA-05</b><span class="m2">Suscripción vencida en SmartOLT: no dio sus puertos</span></div>'
v_vlan = LH1('En SmartOLT', 'En Argos')
for o in ['OLT-CENTRO-01', 'OLT-NORTE-02', 'OLT-SUR-04']:
    v_vlan += T('<div class="gh"><i:olt:15><b><<o>></b></div>', o=o)
    v_vlan += ''.join(fila_cmp(CV, f'VLAN {vl}', f'{sc} · {det}', ar, '', e, ('' if e != NOAP else '')) for oo, vl, sc, ar, e, det in VLANS if oo == o)
v_zona = LH1('En SmartOLT', 'En Argos') + ''.join(fila_cmp(CV, z, 'Zona', a, '', e, 'Nombre distinto' if e == DIST else '') for z, a, e in ZONAS) + fila_cmp(CV, '<span class="m2">—</span>', '', 'El Tejar', 'Zona de Argos', SARG, 'No se toca', 'opacity:.85')
v_vel = LH1('Perfil de SmartOLT', 'Plan de Argos con esa velocidad') + ''.join(fila_cmp(CV, n, f'{d} · <span class="num">{k} kbps</span> · {t}', a if e != NOAP else '', a if e == NOAP else '', e) for n, d, k, t, a, e in PERF)

contadores = T('''<div class="cnt3">
 <div class="kt"><div class="kl"><span class="ico ok" style="width:26px;height:26px;border-radius:8px"><i:check:15></span>Coinciden</div><div class="kv">21</div><div class="ks">ya están en Argos</div></div>
 <div class="kt"><div class="kl"><span class="ico cy" style="width:26px;height:26px;border-radius:8px"><i:mas1:15></span>Solo en SmartOLT</div><div class="kv">16</div><div class="ks">se pueden crear en Argos</div></div>
 <div class="kt"><div class="kl"><span class="ico wa" style="width:26px;height:26px;border-radius:8px"><i:dif:15></span>Distintos</div><div class="kv">4</div><div class="ks">tú decides: ligar o crear</div></div>
 <div class="kt"><div class="kl"><span class="ico ne" style="width:26px;height:26px;border-radius:8px"><i:olt:15></span>Solo en Argos</div><div class="kv">2</div><div class="ks">no se tocan</div></div>
</div>''')

paso1_ok = T('''<div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:14px 18px 12px;display:flex;flex-direction:column;gap:12px;flex:0 0 auto"><<cnt>>
  <div style="display:flex;align-items:center;gap:10px"><<tabs>><span style="flex:1"></span><span class="m2"><i:info:13> 1,284 ONU en estos puertos: no se traen aquí</span></div></div>
 <div class="sc" style="flex:1;border-top:1px solid #F1F5F9">
  <div style="display:{{t.olt.b}}"><<a>></div><div style="display:{{t.pon.b}}"><<b>></div><div style="display:{{t.vlan.b}}"><<cc>></div><div style="display:{{t.zona.b}}"><<d>></div><div style="display:{{t.vel.b}}"><<ee>></div>
 </div>
</div>''', cnt=contadores, tabs=tabs_grupos('t'), a=v_olt, b=v_pon, cc=v_vlan, d=v_zona, ee=v_vel)
paso1_err = T('''<div style="display:{{e.err.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico er" style="width:64px;height:64px;border-radius:20px"><i:alerta:30></span>
 <b style="font-size:18px">No se pudo leer la configuración de SmartOLT</b>
 <div class="m2" style="max-width:480px;font-size:13.5px;line-height:1.5">SmartOLT rechazó el token (403). No mostramos números ni comparaciones hasta poder leerla. No se cambió nada.</div>
 <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o">Revisar la cuenta</button><button class="btn p"><i:refresh:15>Reintentar</button></div>
</div>
<div style="display:{{e.lim.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico wa" style="width:64px;height:64px;border-radius:20px"><i:reloj:30></span>
 <b style="font-size:18px">SmartOLT pidió esperar</b>
 <div class="m2" style="max-width:480px;font-size:13.5px;line-height:1.5">Esta cuenta ya usó las llamadas de esta hora (límite de SmartOLT: 1,000 por hora). Se puede leer otra vez a las <b>10:00</b>. No se cambió nada.</div>
 <button class="btn p" style="margin-top:6px" disabled><i:reloj:15>Reintentar a las 10:00</button>
</div>''')
cab1 = T('''<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px">1 · Ver qué hay</b><div class="m2">Solo lectura: todavía no se cambia nada</div></div>
 <div><div class="mini" style="margin-bottom:3px">Cuenta de SmartOLT</div><<s1>></div>
 <div><div class="mini" style="margin-bottom:3px">Empresa</div><<s2>></div></div>''', s1=sel2(CUENTA, '', 'olt'), s2=sel2(EMPRESA, '', 'edif'))
cont1 = T('<section class="isla pan" style="flex:1;min-width:0"><<h>><<a>><<b>><<p>></section>', h=cab1, a=paso1_ok, b=paso1_err,
          p=pie('<span style="display:{{e.ok.i}}">Siguiente: eliges qué traer. Lo que ya coincide no se vuelve a crear.</span>', '<button class="btn g">Cancelar</button>' + '<span style="display:{{e.ok.i}}">' + SIG('Elegir qué traer') + '</span>'))
nota1 = nota_estados('Estados del paso 1', 'e', [('ok', 'Leído'), ('err', 'Error 403'), ('lim', 'Límite de SmartOLT (429)')], 'left:126px;top:500px;bottom:auto;width:244px')
EXI = "out.e.ok.i = (st.e || 'ok') === 'ok' ? 'inline-flex' : 'none';"
pbuild('PlanSmartoltImportarVer.dc.html', 'SmartOLT: traer configuración · 1 Ver qué hay (coincide, solo en SmartOLT, distinto)', wizard(1, cont1, nota1),
       tlogic({'t': (['olt', 'pon', 'vlan', 'zona', 'vel'], 'olt'), 'e': (['ok', 'err', 'lim'], 'ok')}, None, EXI), 900, CSS_ALL)

# =====================================================================================
# 2 · Elegir qué traer
# =====================================================================================
CE = '22px minmax(0,1fr) 150px minmax(0,1.35fr)'


def fila_el(on, a, a_sub, est, accion, dis=False, extra='', op=''):
    return T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default;<<op>>"><<ck>><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<s>></span></div><div><<e>></div><div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start;min-width:0"><<ac>><<x>></div></div>',
             c=CE, ck=ck(on, dis), a=a, s=a_sub, e=c(est), ac=accion, x=extra, op=op)


def gh_ck(txt, sub, on=True, parcial=False):
    k = T('<span class="ck2 on"><i:check:13></span>') if on and not parcial else (T('<span class="ck2 on"><span style="width:9px;height:2px;background:#fff;border-radius:2px"></span></span>') if parcial else ck(False))
    return T('<div class="gh"><<k>><b><<t>></b><span class="m2"><<s>></span></div>', k=k, t=txt, s=sub)


LH2 = T('<div class="lh" style="grid-template-columns:<<c>>;border-top:0"><span></span><span>De SmartOLT</span><span>Estado</span><span>Qué hacer en Argos</span></div>', c=CE)
NADA = '<span class="m2"><i:check:13> Ya ligada · nada que hacer</span>'
e_olt = LH2 + gh_ck('Todas las OLT de SmartOLT', '3 de 4 elegidas · las nuevas se crean en Redes del Valle', parcial=True)
e_olt += fila_el(True, 'OLT-CENTRO-01', 'Huawei MA5800-X7 · 10.20.0.11', COIN, NADA, dis=True)
e_olt += fila_el(True, 'OLT-NORTE-02', 'ZTE C320 · 10.20.0.12', DIST, sgm('ligar') + sel2('OLT Norte · ZTE C300', 'sug', 'olt'),
                 extra='<span class="m2">Argos conserva su nombre y modelo; solo se liga.</span>')
e_olt += fila_el(True, 'OLT-SUR-04', 'Huawei MA5683T · 10.20.0.14', SOLO, sgm('crear') + '<span class="m2">Se crea «OLT-SUR-04» · marca Huawei · modelo MA5683T, y se liga</span>')
e_olt += fila_el(False, 'OLT-PLAYA-05', 'ZTE C600 · suscripción vencida en SmartOLT', SOLO, sgm('omitir') + '<span class="m2">Sugerido omitir: SmartOLT no da sus puertos mientras la suscripción esté vencida</span>')
e_olt += T('<div class="pf m2" style="border-top:0"><i:info:14>«OLT Escuintla» solo está en Argos: no se toca.</div>')

e_pon = LH2
e_pon += gh_ck('OLT-CENTRO-01 → OLT Centro', '2 nuevos de 8 · los 6 que coinciden no cambian')
e_pon += fila_el(True, 'Puerto 0/2/3', '6 ONU', SOLO, sgm('crearp', ('crearp', 'omitir')) + '<span class="m2">Se crea «0/2/3» en OLT Centro</span>')
e_pon += fila_el(True, 'Puerto 0/2/4', '0 ONU', SOLO, sgm('crearp', ('crearp', 'omitir')) + '<span class="m2">Se crea «0/2/4» en OLT Centro</span>')
e_pon += gh_ck('OLT-NORTE-02 → OLT Norte', '4 de 4')
e_pon += fila_el(True, 'Puerto 1/1', '52 ONU', DIST, sgm('ligar', ('ligar', 'crear', 'omitir')) + sel2('Puerto 0/1/1 de OLT Norte', 'sug', 'pon'), extra='<span class="m2">Sugerido: es el mismo puerto escrito con el marco 0.</span>')
e_pon += fila_el(True, 'Puerto 1/2', '47 ONU', DIST, sgm('ligar', ('ligar', 'crear', 'omitir')) + sel2('Puerto 0/1/2 de OLT Norte', 'sug', 'pon'))
e_pon += fila_el(True, 'Puerto 1/3', '12 ONU', SOLO, sgm('crearp', ('crearp', 'omitir')) + '<span class="m2">Se crea «0/1/3» (con el marco, como los demás de OLT Norte)</span>')
e_pon += fila_el(True, 'Puerto 1/4', '0 ONU', SOLO, sgm('crearp', ('crearp', 'omitir')))
e_pon += gh_ck('OLT-SUR-04 → se crea', '4 de 4 · se crean con su OLT')
e_pon += ''.join(fila_el(True, f'Puerto {p}', f'{n} ONU', SOLO, sgm('crearp', ('crearp', 'omitir'))) for p, n in [('0/1/1', 33), ('0/1/2', 28), ('0/1/3', 9), ('0/1/4', 0)])
e_pon += gh_ck('OLT-PLAYA-05', 'se omite con su OLT', on=False)

e_vlan = LH2 + T('<div class="av2 nf" style="margin:10px 18px;align-items:flex-start"><i:info:16><div>En Argos una VLAN vive <b>en el router</b> que da el PPPoE, no en la OLT. Para traer una VLAN eliges su router: si ya existe allí, se liga; si no, Argos la crea en el router (sin cortar a nadie).</div></div>')
e_vlan += gh_ck('OLT-CENTRO-01', 'nada que decidir')
e_vlan += T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default"><<k>><div><b>VLAN 101 y 102 · Internet</b><span class="m2" style="display:block">Puertos 0/1/1 y 0/1/2</span></div><div><<e>></div><span class="m2"><i:check:13> Ya ligadas a RB-Centro · nada que hacer</span></div>', c=CE, k=ck(True, True), e=c(COIN))
e_vlan += T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default;opacity:.75"><<k>><div><b>VLAN 900 (IPTV) y 4000 (gestión)</b></div><div><<e>></div><span class="m2">Argos solo guarda las VLAN de internet (PPPoE)</span></div>', c=CE, k=ck(False, True), e=c(NOAP))
e_vlan += gh_ck('OLT-NORTE-02', '2 de 2')
e_vlan += fila_el(True, 'VLAN 120 · Internet', 'Puertos 1/1 y 1/2', SOLO, sgm('ligar', ('ligar', 'crear', 'omitir')) + sel2('VLAN 120 de RB-Norte (ya está en el router)', 'sug', 'router'),
                  extra='<span class="m2">Se registra como «adoptada»: Argos no la cambia en el router.</span>')
e_vlan += fila_el(True, 'VLAN 121 · Internet', 'Puerto 1/3', SOLO, sgm('crear', ('ligar', 'crear', 'omitir'), dis=('ligar',)) + '<div style="display:flex;gap:6px;flex-wrap:wrap">' + sel2('RB-Norte', '', 'router') + sel2('sfp-sfpplus1', '', 'cable') + '</div>',
                  extra='<span class="m2" style="color:#92400E"><i:alerta:12> Argos la crea en el MikroTik RB-Norte. No corta sesiones.</span>')
e_vlan += gh_ck('OLT-SUR-04', '1 de 1 · falta elegir el router', parcial=False)
e_vlan += fila_el(True, 'VLAN 130 · Internet', 'Puertos 0/1/1 a 0/1/4', SOLO, sgm('crear', ('ligar', 'crear', 'omitir'), dis=('ligar',)) + '<div style="display:flex;gap:6px;flex-wrap:wrap">' + sel2('Elegir router', 'fal', 'router') + sel2('Interfaz', '', 'cable') + '</div>',
                  extra='<span class="m2" style="color:#92400E"><i:alerta:12> Falta el router: sin él no se puede traer.</span>')

e_zona = LH2 + gh_ck('Todas las zonas', '3 de 3 por decidir · las 3 que coinciden no cambian', parcial=False)
e_zona += fila_el(True, 'San Lucas', 'Zona de SmartOLT', SOLO, sgm('crearp', ('crearp', 'omitir')) + '<span class="m2">Se crea la zona «San Lucas» en Redes del Valle</span>')
e_zona += fila_el(True, 'Parramos', 'Zona de SmartOLT', SOLO, sgm('crearp', ('crearp', 'omitir')))
e_zona += fila_el(True, 'Chimaltenango', 'Zona de SmartOLT', DIST, sgm('ligar') + sel2('Chimaltenango (Chimal)', 'sug', 'zona'), extra='<span class="m2">Argos conserva su nombre. Ligar sirve para la próxima vez.</span>')
e_zona += T('<div class="pf m2" style="border-top:0"><i:info:14>Centro, Norte y Zona 4 ya coinciden. «El Tejar» solo está en Argos: no se toca.</div>')

cab2 = T('''<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px">2 · Elegir qué traer</b><div class="m2">Marca lo que quieres en Argos. Lo que dejes sin marcar se omite.</div></div><button class="btn o sm"><i:check:13>Sugerido</button><button class="btn o sm"><i:x:13>Quitar todo</button></div>''')
cont2 = T('''<section class="isla pan" style="flex:1;min-width:0"><<h>>
 <div style="padding:12px 18px;flex:0 0 auto"><<tabs>></div>
 <div class="sc" style="flex:1;border-top:1px solid #F1F5F9"><div style="display:{{t.olt.b}}"><<a>></div><div style="display:{{t.pon.b}}"><<b>></div><div style="display:{{t.vlan.b}}"><<cc>></div><div style="display:{{t.zona.b}}"><<d>></div></div>
 <<p>></section>''', h=cab2, tabs=tabs_grupos('t', False, {'olt': '3', 'pon': '10', 'vlan': '3', 'zona': '3'}), a=e_olt, b=e_pon, cc=e_vlan, d=e_zona,
            p=pie('<b style="color:#0F172A">Se crean 12 · se ligan 5 · se omiten 3</b> · <span style="color:#92400E"><i:alerta:12> VLAN 130: falta el router</span>', ATRAS + SIG('Velocidades y planes')))
nota2 = ''
pbuild('PlanSmartoltImportarElegir.dc.html', 'SmartOLT: traer configuración · 2 Elegir qué traer (casillas, ligar, crear u omitir)', wizard(2, cont2, nota2),
       tlogic({'t': (['olt', 'pon', 'vlan', 'zona'], 'olt')}), 900, CSS_ALL)

# =====================================================================================
# 3 · Velocidades y planes
# =====================================================================================
CP = 'minmax(0,1fr) 120px minmax(0,1.5fr) minmax(0,1.1fr)'
PLANES = [
    ('Fibra 10', '10 / 5 Mbps', '10M', '5M', 'sug', 'Residencial 10M · 3 de 3 OLT', 'ok', ''),
    ('Fibra 25', '25 / 10 Mbps', '25M', '10M-UP', 'sug', 'Residencial 25M · 3 de 3 OLT', 'ok', ''),
    ('Fibra 50', '50 / 25 Mbps', '50M', '25M-UP', 'sug', 'Residencial 50M · 3 de 3 OLT', 'ok', ''),
    ('Fibra 100', '100 / 50 Mbps', '100M', '50M-UP', 'sug', 'Residencial 100M · 2 de 3 OLT', 'wa', 'En OLT-SUR-04 autoriza con su perfil por defecto'),
    ('Empresarial 200', '200 / 100 Mbps', '', '100M-UP', 'fal', 'Sin perfil de autorización', 'ne', 'SmartOLT no tiene un perfil de bajada de 200 Mbps'),
    ('Antena 5', '5 / 2 Mbps', '', '', 'no', '—', 'ne', 'Plan inalámbrico: no usa fibra'),
]


def fila_plan(n, v, b, s_, mod, pre, pk, nota):
    if mod == 'no':
        perf = sgm('omitir', ('ligar', 'omitir')).replace('Omitir', 'Sin perfil').replace('Ligar', 'Elegir perfiles')
    elif mod == 'fal':
        perf = '<div style="display:flex;gap:6px;flex-wrap:wrap">' + sel2('Elegir perfil', 'fal', 'baja') + sel2(s_, 'sug', 'sube') + '</div>'
    else:
        perf = '<div style="display:flex;gap:6px;flex-wrap:wrap">' + sel2(b, 'sug', 'baja') + sel2(s_, 'sug', 'sube') + '</div>'
    nt = f'<div class="m2" style="margin-top:4px">{nota}</div>' if nota else ('<div class="m2" style="margin-top:4px"><i:check:12> Sugerido: misma velocidad</div>' if mod == 'sug' else '')
    prc = chip({'ok': 'ok', 'wa': 'wa', 'ne': 'ne'}[pk], {'ok': 'check', 'wa': 'alerta', 'ne': 'info'}[pk], pre) if pre != '—' else '<span class="m2">—</span>'
    return T('<div class="lr" style="grid-template-columns:<<c>>;cursor:default"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="m2">plan de Argos</span></div><span class="num"><<v>></span><div style="min-width:0"><<p>><<nt>></div><div style="min-width:0"><<pr>></div></div>',
             c=CP, n=n, v=v, p=perf, nt=nt, pr=prc)


tab_planes = T('<div class="lh" style="grid-template-columns:<<c>>;border-top:0"><span>Plan</span><span>Velocidad</span><span>Perfiles de SmartOLT (bajada · subida)</span><span>Autoriza la ONU con</span></div>', c=CP) + ''.join(fila_plan(*p) for p in PLANES)
tab_planes += T('<div class="pf m2" style="border-top:0;align-items:flex-start"><i:info:14><div>«Autoriza la ONU con» es el perfil de autorización (preset) de cada OLT que usa esas velocidades. Se guarda por OLT y plan: es el que Argos usa al instalar.</div></div>')

crear_form = T('''<div style="display:{{pc.crear.v}};flex-direction:column;gap:10px;padding:12px 14px;border:1px solid #E6E8F0;border-radius:14px;background:#FAFBFE;margin-top:8px">
 <div class="g2" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><<n>><div><div class="lb">Precio mensual<span class=req>*</span></div><div class="dest num" style="font-size:16px;padding:8px 12px">Q <span style="color:#94A3B8;font-weight:500">0.00</span></div><div class="ay" style="color:#92400E">Falta el precio: SmartOLT no lo tiene.</div></div></div>
 <div class="g2" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><<vb>><<vs>></div>
 <div class="g2" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><<lb>><<ls>></div>
 <div class="m2"><i:info:13> Vale para todos los routers de Redes del Valle. Lo demás (IPv6, tipo de cola, IP pública) se ajusta después en Red › Planes.</div>
</div>''', n=campo('Nombre del plan', 'Fibra 300', True), vb=campo('Bajada', '300 Mbps · del perfil 300M', False, 'auto', '', 'baja'), vs=campo('Subida', '100 Mbps · del perfil 100M-UP', False, 'auto', '', 'sube'),
            lb=campo('Bajada limitada (por mora)', '1 Mbps', True, '', 'Sugerida: la de tus planes de fibra', 'baja'), ls=campo('Subida limitada', '512 kbps', True, '', '', 'sube'))
tab_sin = T('''<div class="lh" style="grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);border-top:0"><span>Velocidad de SmartOLT sin plan</span><span>Qué hacer</span></div>
<div class="lr" style="grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);cursor:default;align-items:flex-start">
 <div style="min-width:0"><b>300 / 100 Mbps</b><div class="m2">↓ 300M (307,200 kbps) · ↑ 100M-UP (102,400 kbps)</div><div class="m2" style="margin-top:4px">La usa el perfil de autorización «Fibra 300» en 2 OLT</div></div>
 <div style="min-width:0"><span class="sgm"><span class="{{pc.crear.cls}}" onClick="{{pc.crear.ir}}"><i:mas1:12>Crear plan</span><span class="{{pc.dejar.cls}}" onClick="{{pc.dejar.ir}}"><i:x:12>Dejar sin plan</span></span><<f>></div>
</div>
<div class="lr" style="grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);cursor:default;opacity:.75">
 <div><b>IPTV_20M</b><div class="m2">↓ 20,480 kbps · IPTV</div></div><div class="m2"><i:info:13> Los perfiles de IPTV no se usan en planes de internet.</div>
</div>''', f=crear_form)
cab3 = T('''<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px">3 · Velocidades y planes</b><div class="m2">Cada plan de Argos con los perfiles de velocidad de SmartOLT que le corresponden</div></div><<ay>></div>''', ay=Q('q', 'ay'))
pop3 = pop('q', 'ay', 'right:40px;top:200px', '¿Cómo se emparejan?', 'Un perfil de SmartOLT tiene una velocidad y una dirección (bajada o subida). Un plan de Argos lleva las dos.',
           'Se sugiere el perfil cuya velocidad es igual o casi igual (hasta 5 % de diferencia: «100M» son 102.5 Mbps).', 'Cambia la sugerencia si no es la que usas, o deja el plan sin perfil.', 'perfil de velocidad / preset de autorización', 'Ver la cuenta de SmartOLT')
cont3 = T('''<section class="isla pan" style="flex:1;min-width:0;position:relative"><<h>>
 <div style="padding:12px 18px;flex:0 0 auto"><<tabs>></div>
 <div class="sc" style="flex:1;border-top:1px solid #F1F5F9"><div style="display:{{t.pl.b}}"><<a>></div><div style="display:{{t.sin.b}}"><<b>></div></div>
 <<p>><<pop>></section>''', h=cab3, tabs=seg('t', [('pl', 'Tus planes', 'vel', 6), ('sin', 'Velocidades sin plan', 'mas1', 1)]), a=tab_planes, b=tab_sin, pop=pop3,
            p=pie('<b style="color:#0F172A">4 planes con perfiles sugeridos</b> · 1 sin perfil de bajada · 1 sin fibra', ATRAS + SIG('Revisar')))
nota3 = nota_estados('Velocidad sin plan', 'pc', [('crear', 'Crear plan'), ('dejar', 'Dejar sin plan')], 'left:126px;top:500px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarPlanes.dc.html', 'SmartOLT: traer configuración · 3 Perfiles de velocidad ↔ planes (sugerido, crear plan, sin plan)', wizard(3, cont3, nota3),
       tlogic({'t': (['pl', 'sin'], 'pl'), 'pc': (['crear', 'dejar'], 'crear'), 'q': (['no', 'ay'], 'no')}), 900, CSS_ALL)

# =====================================================================================
# 4 · Revisar y confirmar
# =====================================================================================


def col_res(ico, cls, tit, n, filas):
    rl = ''.join(T('<div class="rl"><i:<<i>>:15:#94A3B8><div style="min-width:0;flex:1"><b class="el" style="display:block;font-size:13px"><<a>></b><span class="m2"><<b>></span></div></div>', i=i, a=a, b=b) for i, a, b in filas)
    return T('<section class="cd" style="flex:1;min-width:0;gap:6px"><div style="display:flex;align-items:center;gap:10px"><span class="ico <<c>>" style="width:34px;height:34px;border-radius:11px"><i:<<i>>:17></span><b style="font-size:15px;flex:1"><<t>></b><b class="num" style="font-size:20px"><<n>></b></div><div class="res sc" style="max-height:440px"><<r>></div></section>',
             c=cls, i=ico, t=tit, n=n, r=rl)


R_CREAR = [('olt', 'OLT-SUR-04', 'OLT · Huawei MA5683T · Redes del Valle'), ('pon', '8 puertos PON', '2 en OLT Centro, 2 en OLT Norte, 4 en OLT-SUR-04'), ('vlan', 'VLAN 121 en RB-Norte', 'sfp-sfpplus1 · se escribe en el router'),
           ('zona', 'Zonas San Lucas y Parramos', 'Redes del Valle'), ('vel', 'Plan Fibra 300', '300 / 100 Mbps · Q 425.00 · limitada 1 Mbps / 512 kbps')]
R_LIGAR = [('olt', 'OLT-NORTE-02 → OLT Norte', 'Argos conserva su nombre y modelo'), ('pon', '2 puertos de OLT Norte', '1/1 → 0/1/1 · 1/2 → 0/1/2'), ('vlan', 'VLAN 120 → RB-Norte', 'adoptada: Argos no la cambia en el router'),
           ('zona', 'Chimaltenango → Chimaltenango (Chimal)', ''), ('vel', 'Perfiles de 5 planes', 'Fibra 10, 25, 50, 100 y 300 · preset por OLT')]
R_OMIT = [('olt', 'OLT-PLAYA-05 y sus puertos', 'suscripción vencida en SmartOLT'), ('vlan', 'VLAN 130', 'falta elegir el router'), ('vlan', 'VLAN 900 y 4000', 'IPTV y gestión: Argos no las usa'),
          ('vel', 'Empresarial 200 y Antena 5', 'sin perfil de SmartOLT')]
conf_ok = T('''<div style="display:{{c.ok.v}};flex-direction:column;gap:12px;flex:1;min-height:0;padding:14px 18px">
 <div style="display:flex;gap:12px;flex:1;min-height:0"><<a>><<b>><<cc>></div>
 <div class="av2 wa" style="align-items:flex-start;flex:0 0 auto"><i:router:16><div><b>Lo único que se escribe en un equipo:</b> la VLAN 121 en el MikroTik RB-Norte (sfp-sfpplus1). No corta sesiones. Todo lo demás solo se guarda en Argos.</div></div>
 <div class="av2 ok" style="align-items:flex-start;flex:0 0 auto"><i:escudo:16><div><b>Nada se borra.</b> Ni en SmartOLT (no se escribe nada allí) ni en Argos. Si lo repites más tarde, lo ya traído sale como «Coincide» y no se duplica.</div></div>
</div>''', a=col_res('mas1', 'cy', 'Se crea en Argos', '13', R_CREAR), b=col_res('link', 'nf', 'Se liga', '10', R_LIGAR), cc=col_res('x', 'ne', 'Se omite', '6', R_OMIT))
conf_409 = T('''<div style="display:{{c.cambio.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico wa" style="width:64px;height:64px;border-radius:20px"><i:refresh:30></span>
 <b style="font-size:18px">Algo cambió desde la lectura</b>
 <div class="m2" style="max-width:500px;font-size:13.5px;line-height:1.5">Otra persona trajo la OLT-SUR-04 hace 2 minutos, o SmartOLT cambió. <b>No se guardó nada.</b> Lee otra vez: tus elecciones se conservan donde sigan valiendo.</div>
 <button class="btn p" style="margin-top:6px"><i:refresh:15>Leer otra vez</button>
</div>''')
cab4 = T('<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px">4 · Revisar y confirmar</b><div class="m2">Esto es todo lo que va a pasar. Revisa antes de traer.</div></div></div>')
cont4 = T('<section class="isla pan" style="flex:1;min-width:0"><<h>><<a>><<b>><<p>></section>', h=cab4, a=conf_ok, b=conf_409,
          p=pie('<span style="display:{{c.ok.i}}">Lectura de hoy 09:12 · si SmartOLT cambió, te avisamos antes de guardar</span>', ATRAS + '<span style="display:{{c.ok.i}}"><button class="btn p"><i:traer:15>Traer configuración</button></span>'))
nota4 = nota_estados('Estados del paso 4', 'c', [('ok', 'Resumen'), ('cambio', 'Cambió desde la lectura (409)')], 'left:126px;top:500px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarConfirmar.dc.html', 'SmartOLT: traer configuración · 4 Revisar y confirmar (crear, ligar, omitir; nada se borra; 409)', wizard(4, cont4, nota4),
       tlogic({'c': (['ok', 'cambio'], 'ok')}, None, "out.c.ok.i = (st.c || 'ok') === 'ok' ? 'inline-flex' : 'none';"), 900, CSS_ALL)

# =====================================================================================
# 5 · Resultado
# =====================================================================================
FALLOS = [
    ('vlan', 'VLAN 121 en RB-Norte', 'El router no respondió (502). Lo demás sí quedó.', '<button class="btn o sm"><i:refresh:13>Reintentar</button>'),
    ('vel', 'Plan Fibra 300', 'Ya existe un plan con ese nombre (409).', '<button class="btn o sm"><i:editar:13>Cambiar nombre</button>'),
]
HECHO = [('olt', 'OLT-SUR-04 creada y ligada', 'Ver en Red › OLT'), ('pon', '8 puertos PON creados, 2 ligados', ''), ('vlan', 'VLAN 120 adoptada en RB-Norte', ''), ('zona', 'Zonas San Lucas y Parramos creadas · Chimaltenango ligada', ''),
         ('olt', 'OLT-NORTE-02 ligada a OLT Norte', ''), ('vel', 'Perfiles de Fibra 10, 25, 50 y 100 guardados por OLT', 'Ver en la cuenta')]
fal = ''.join(T('<div class="lr" style="grid-template-columns:38px minmax(0,1fr) auto;cursor:default"><span class="ico er" style="width:34px;height:34px;border-radius:11px"><i:<<i>>:16></span><div style="min-width:0"><b><<a>></b><div class="m2"><<b>></div></div><<x>></div>', i=i, a=a, b=b, x=x) for i, a, b, x in FALLOS)
hec = ''.join(T('<div class="lr" style="grid-template-columns:38px minmax(0,1fr) auto;cursor:default"><span class="ico ok" style="width:34px;height:34px;border-radius:11px"><i:<<i>>:16></span><b><<a>></b><<l>></div>', i=i, a=a, l=(f'<button class="lnk">{l}</button>' if l else '<span></span>')) for i, a, l in HECHO)
res_fin = T('''<div style="display:{{r.fin.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:14px 18px;display:flex;gap:10px;flex:0 0 auto">
  <div class="kt"><div class="kl"><span class="ico ok" style="width:26px;height:26px;border-radius:8px"><i:check:15></span>Hecho</div><div class="kv">21</div><div class="ks">creados y ligados</div></div>
  <div class="kt"><div class="kl"><span class="ico er" style="width:26px;height:26px;border-radius:8px"><i:alerta:15></span>Falló</div><div class="kv">2</div><div class="ks">se pueden reintentar</div></div>
  <div class="kt"><div class="kl"><span class="ico ne" style="width:26px;height:26px;border-radius:8px"><i:x:15></span>Omitido</div><div class="kv">6</div><div class="ks">como elegiste</div></div>
 </div>
 <div class="sc" style="flex:1;border-top:1px solid #F1F5F9">
  <div class="gh"><i:alerta:15:#B91C1C><b>Falló (2)</b><span class="m2">Lo demás sí quedó guardado</span></div><<f>>
  <div class="gh"><i:check:15:#166534><b>Hecho (21)</b></div><<h>>
  <div class="gh"><i:x:15><b>Omitido (6)</b><button class="lnk" style="margin-left:auto">Ver lo omitido</button></div>
 </div>
</div>''', f=fal, h=hec)
res_curso = T('''<div style="display:{{r.curso.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:40px;text-align:center">
 <span class="ico nf" style="width:64px;height:64px;border-radius:20px"><i:traer:30></span>
 <b style="font-size:18px">Trayendo la configuración…</b>
 <div style="width:420px"><div class="pg"><i style="width:62%"></i></div><div class="m2" style="margin-top:6px">14 de 23 · creando los puertos de OLT-SUR-04</div></div>
 <div class="m2" style="max-width:440px;font-size:13px;line-height:1.5">Puedes cerrar esta pantalla: sigue en segundo plano y te avisamos al terminar.</div>
</div>''')
res_ok = T('''<div style="display:{{r.ok.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico ok" style="width:64px;height:64px;border-radius:20px"><i:check:30></span>
 <b style="font-size:18px">Configuración traída</b>
 <div class="m2" style="max-width:460px;font-size:13.5px;line-height:1.5">23 creados o ligados · 6 omitidos como elegiste. Ya puedes instalar en OLT-SUR-04 desde Argos.</div>
 <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o"><i:olt:15>Ver OLT en Red</button><button class="btn o"><i:vel:15>Ver planes</button></div>
</div>''')
cab5 = T('<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px">5 · Resultado</b><div class="m2">Hoy 09:20 · por Ana Castillo · queda en la auditoría</div></div></div>')
cont5 = T('<section class="isla pan" style="flex:1;min-width:0"><<h>><<a>><<b>><<cc>><<p>></section>', h=cab5, a=res_fin, b=res_curso, cc=res_ok,
          p=pie('<i:info:13> Puedes repetir esto cuando quieras desde la cuenta de SmartOLT: lo ya traído no se duplica.', '<span style="display:{{r.fin.i}}"><button class="btn o">Listo</button></span><span style="display:{{r.fin.i}}"><button class="btn p"><i:refresh:15>Reintentar lo que falló (2)</button></span><span style="display:{{r.ok.i}}"><button class="btn p">Listo</button></span>'))
nota5 = nota_estados('Estados del paso 5', 'r', [('fin', 'Con fallos'), ('curso', 'En curso'), ('ok', 'Todo bien')], 'left:126px;top:500px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarResultado.dc.html', 'SmartOLT: traer configuración · 5 Resultado (hecho, falló, omitido; reintentar)', wizard(5, cont5, nota5, lectura=False),
       tlogic({'r': (['fin', 'curso', 'ok'], 'fin')}, None, "const r = st.r || 'fin'; out.r.fin.i = r === 'fin' ? 'inline-flex' : 'none'; out.r.ok.i = r === 'ok' ? 'inline-flex' : 'none';"), 900, CSS_ALL)

# =====================================================================================
# 0 · Por dónde se entra (cuenta de SmartOLT y Red › OLT vacía)
# =====================================================================================
ent_cuenta = T('''<div style="display:{{v.cuenta.v}};flex-direction:column;gap:10px;flex:1;min-height:0">
<<h>>
<section class="isla pan" style="flex:1">
 <div class="ph2"><span class="ico nf"><i:olt:19></span><div style="flex:1"><b style="font-size:17px">Principal</b><div class="m2 mono">redesdelvalle.smartolt.com · compartida</div></div><<chp>><button class="btn o sm"><i:refresh:13>Probar conexión</button></div>
 <div class="av2 nf" style="margin:12px 18px 0;align-items:center"><i:traer:18><div style="flex:1"><b>2 OLT nuevas, 1 sin ligar, 8 puertos y 2 zonas de esta cuenta no están en Argos.</b> Puedes traerlos paso a paso y elegir qué sí y qué no. Nada se borra.</div><button class="btn p sm" style="flex:0 0 auto"><i:traer:14>Traer configuración</button></div>
 <div class="lh" style="grid-template-columns:minmax(0,1.2fr) minmax(0,1.3fr) 120px;margin-top:12px"><span>OLT en SmartOLT</span><span>OLT en Argos</span><span>Perfiles</span></div>
 <<o>>
</section></div>''', h=head('Integraciones', 'Los sistemas con los que Argos habla, con su estado', TEMA_HINT, 'Ayuda: SmartOLT'), chp=chip('ok', 'check', 'Probada hoy 08:40'),
                 o=''.join(T('<div class="lr" style="grid-template-columns:minmax(0,1.2fr) minmax(0,1.3fr) 120px;cursor:default"><div><b><<a>></b><div class="m2"><<h>></div></div><div><<b>></div><span class="m2"><<p>></span></div>', a=a, h=h, b=b, p=p) for a, h, b, p in [
                     ('OLT-CENTRO-01', 'Huawei MA5800-X7', sel2('OLT Centro', '', 'olt'), '4 perfiles'), ('OLT-NORTE-02', 'ZTE C320', sel2('Elegir OLT de Argos', 'fal', 'alerta'), 'Sin perfiles'),
                     ('OLT-SUR-04', 'Huawei MA5683T', sel2('Elegir OLT de Argos', 'fal', 'alerta'), 'Sin perfiles'), ('OLT-PLAYA-05', 'ZTE C600 · suscripción vencida', sel2('Elegir OLT de Argos', 'fal', 'alerta'), 'Sin perfiles')]))
ent_red = T('''<div style="display:{{v.red.v}};flex-direction:column;gap:10px;flex:1;min-height:0">
<<h>>
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>><span style="flex:1"></span><button class="btn o sm"><i:mas1:13>Agregar OLT</button></div>
 <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
  <span class="ico nf" style="width:64px;height:64px;border-radius:20px"><i:olt:30></span>
  <b style="font-size:18px">Todavía no hay OLT en Argos</b>
  <div class="m2" style="max-width:460px;font-size:13.5px;line-height:1.5">Tu cuenta de SmartOLT «Principal» tiene 4 OLT con 16 puertos PON. Tráelas con sus puertos, VLAN, zonas y velocidades, eligiendo qué sí y qué no.</div>
  <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o"><i:mas1:15>Agregar a mano</button><button class="btn p" style="padding:11px 22px"><i:traer:16>Traer de SmartOLT</button></div>
  <div class="m2" style="margin-top:4px">Sin cuenta de SmartOLT, este botón no aparece.</div>
 </div>
</section></div>''', h=head('Red de acceso', 'OLT, puertos PON, VLAN y servidores PPPoE de Redes del Valle', TEMA_HINT, 'Ayuda: red de acceso'),
              seg=seg('ra', [('olt', 'OLT', 'olt', 0), ('vlan', 'VLAN', 'vlan'), ('srv', 'Servidores PPPoE', 'serv')]))
pbuild('PlanSmartoltImportarEntrada.dc.html', 'SmartOLT: traer configuración · se entra desde la cuenta de SmartOLT (Ajustes › Integraciones)',
       shell2('aj', ['Ajustes', 'Integraciones', 'SmartOLT'], ent_cuenta.replace('{{v.cuenta.v}}', 'flex')), tlogic({}), 900, CSS_ALL)
pbuild('PlanSmartoltImportarEntradaRed.dc.html', 'SmartOLT: traer configuración · se entra desde Red › Red de acceso › OLT vacía',
       shell2('red', ['Red', 'Red de acceso', 'OLT'], ent_red.replace('{{v.red.v}}', 'flex')), tlogic({'ra': (['olt', 'vlan', 'srv'], 'olt')}), 900, CSS_ALL)

# =====================================================================================
# Teléfono · los 5 pasos
# =====================================================================================


def mpant(top, cuerpo, barras):
    return T('<div style="height:100%;display:flex;flex-direction:column;position:relative"><<t>><div class="sc" style="flex:1;padding:0 12px 12px;display:flex;flex-direction:column;gap:10px"><<c>></div><<b>></div>', t=top, c=cuerpo, b=barras)


def mgrupo(ico, tit, a, b, d, extra=''):
    return T('<section class="cd" style="padding:12px 14px;gap:8px"><div style="display:flex;align-items:center;gap:10px"><span class="ico nf" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><b style="flex:1;font-size:14.5px"><<t>></b><i:der:16:#94A3B8></div><div style="display:flex;gap:6px;flex-wrap:wrap"><<a>><<b>><<d>></div><<x>></section>',
             i=ico, t=tit, a=chip('ok', 'check', f'{a} coincide' + ('n' if a > 1 else '')) if a else '', b=chip('cy', 'mas1', f'{b} solo en SmartOLT') if b else '', d=chip('wa', 'dif', f'{d} distinto' + ('s' if d > 1 else '')) if d else '', x=extra)


m1 = T('''<div style="display:{{p.1.v}};flex-direction:column;gap:10px">
 <<s1>><<s2>>
 <div class="m2"><i:info:13> Solo lectura: todavía no se cambia nada. Leído hoy 09:12.</div>
 <<g1>><<g2>><<g3>><<g4>><<g5>>
 <div class="m2">Solo en Argos: OLT Escuintla y la zona El Tejar. No se tocan.</div>
</div>''', s1=sel2(CUENTA, '', 'olt').replace('class="sel2 ', 'style="width:100%;height:40px" class="sel2 '), s2=sel2(EMPRESA, '', 'edif').replace('class="sel2 ', 'style="width:100%;height:40px" class="sel2 '),
         g1=mgrupo('olt', 'OLT', 1, 2, 1, '<div class="m2" style="color:#92400E"><i:alerta:12> OLT-PLAYA-05: suscripción vencida en SmartOLT</div>'), g2=mgrupo('pon', 'Puertos PON', 6, 8, 2), g3=mgrupo('vlan', 'VLAN', 2, 3, 0, '<div class="m2">2 de IPTV y gestión: Argos no las usa</div>'),
         g4=mgrupo('zona', 'Zonas', 3, 2, 1), g5=mgrupo('vel', 'Velocidades', 9, 1, 0))


def mfila(on, a, b, est, acc, dis=False, extra=''):
    return T('<div style="display:flex;gap:10px;padding:11px 12px;border-bottom:1px solid #F1F5F9;align-items:flex-start"><<k>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b><<a>></b><<e>></div><span class="m2"><<b>></span><<ac>><<x>></div></div>',
             k=ck(on, dis), a=a, b=b, e=c(est), ac=acc, x=extra)


m2 = T('''<div style="display:{{p.2.v}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex;width:100%"><button class="ts on" style="flex:1;justify-content:center">OLT 3</button><button class="ts" style="flex:1;justify-content:center">Puertos 10</button><button class="ts" style="flex:1;justify-content:center">VLAN 3</button><button class="ts" style="flex:1;justify-content:center">Zonas 3</button></div>
 <section class="cd" style="padding:0;overflow:hidden">
  <div class="gh" style="padding:10px 12px"><span class="ck2 on"><span style="width:9px;height:2px;background:#fff;border-radius:2px"></span></span><b>Todas las OLT</b><span class="m2">3 de 4</span></div>
  <<r1>><<r2>><<r3>><<r4>>
 </section>
 <div class="m2">Las nuevas se crean en Redes del Valle. OLT Escuintla solo está en Argos: no se toca.</div>
</div>''', r1=mfila(True, 'OLT-CENTRO-01', 'Ya ligada a OLT Centro', COIN, '', True), r2=mfila(True, 'OLT-NORTE-02', 'ZTE C320 · en Argos ZTE C300', DIST, sgm('ligar') + sel2('OLT Norte', 'sug', 'olt')),
        r3=mfila(True, 'OLT-SUR-04', 'Huawei MA5683T', SOLO, sgm('crear', ('crear', 'omitir'))), r4=mfila(False, 'OLT-PLAYA-05', 'Suscripción vencida en SmartOLT', SOLO, sgm('omitir', ('crear', 'omitir'))))


def mplan(n, v, b, s_, pre, cls='sug', nota=''):
    return T('<section class="cd" style="padding:12px 14px;gap:8px"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1"><<n>></b><span class="m2 num"><<v>></span></div><div style="display:flex;gap:6px;flex-wrap:wrap"><<b>><<s>></div><div class="m2"><<p>></div><<nt>></section>',
             n=n, v=v, b=sel2(b, cls if b != 'Elegir perfil' else 'fal', 'baja'), s=sel2(s_, 'sug', 'sube'), p=pre, nt=(f'<div class="m2" style="color:#92400E">{nota}</div>' if nota else ''))


m3 = T('''<div style="display:{{p.3.v}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex;width:100%"><button class="ts on" style="flex:1;justify-content:center">Tus planes 6</button><button class="ts" style="flex:1;justify-content:center">Sin plan 1</button></div>
 <<a>><<b>><<cc>><<d>>
 <div class="m2">Antena 5: plan inalámbrico, sin perfil.</div>
</div>''', a=mplan('Fibra 50', '50 / 25 Mbps', '50M', '25M-UP', '<i:check:12> Autoriza con «Residencial 50M» en 3 de 3 OLT'), b=mplan('Fibra 100', '100 / 50 Mbps', '100M', '50M-UP', 'Autoriza con «Residencial 100M» en 2 de 3 OLT', nota='OLT-SUR-04 usa su perfil por defecto'),
         cc=mplan('Empresarial 200', '200 / 100 Mbps', 'Elegir perfil', '100M-UP', 'Sin perfil de autorización', nota='SmartOLT no tiene bajada de 200 Mbps'), d=mplan('Fibra 25', '25 / 10 Mbps', '25M', '10M-UP', '<i:check:12> Autoriza con «Residencial 25M» en 3 de 3 OLT'))


def mres(ico, cls, tit, n, items):
    return T('<section class="cd" style="padding:12px 14px;gap:6px"><div style="display:flex;align-items:center;gap:10px"><span class="ico <<c>>" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><b style="flex:1"><<t>></b><b class="num" style="font-size:18px"><<n>></b></div><div class="res"><<r>></div></section>',
             c=cls, i=ico, t=tit, n=n, r=''.join(T('<div class="rl"><div style="min-width:0"><b style="font-size:13px;display:block"><<a>></b><span class="m2"><<b>></span></div></div>', a=a, b=b) for _, a, b in items[:3]) + (f'<div class="rl"><button class="lnk">Ver {len(items) - 3} más</button></div>' if len(items) > 3 else ''))


m4 = T('''<div style="display:{{p.4.v}};flex-direction:column;gap:10px">
 <<a>><<b>><<cc>>
 <div class="av2 wa" style="align-items:flex-start"><i:router:16><div>Solo la VLAN 121 se escribe en el MikroTik RB-Norte. No corta sesiones.</div></div>
 <div class="av2 ok" style="align-items:flex-start"><i:escudo:16><div><b>Nada se borra</b> ni en SmartOLT ni en Argos.</div></div>
</div>''', a=mres('mas1', 'cy', 'Se crea en Argos', '13', R_CREAR), b=mres('link', 'nf', 'Se liga', '10', R_LIGAR), cc=mres('x', 'ne', 'Se omite', '6', R_OMIT))
m5 = T('''<div style="display:{{p.5.v}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:8px"><div class="kt" style="padding:10px 12px"><div class="kl">Hecho</div><div class="kv" style="font-size:20px">21</div></div><div class="kt" style="padding:10px 12px"><div class="kl" style="color:#B91C1C">Falló</div><div class="kv" style="font-size:20px">2</div></div><div class="kt" style="padding:10px 12px"><div class="kl">Omitido</div><div class="kv" style="font-size:20px">6</div></div></div>
 <section class="cd" style="padding:0;overflow:hidden"><div class="gh" style="padding:10px 12px"><i:alerta:15:#B91C1C><b>Falló (2)</b></div>
  <div style="padding:11px 12px;border-bottom:1px solid #F1F5F9"><b>VLAN 121 en RB-Norte</b><div class="m2">El router no respondió (502).</div></div>
  <div style="padding:11px 12px"><b>Plan Fibra 300</b><div class="m2">Ya existe un plan con ese nombre (409).</div><button class="lnk" style="margin-top:4px">Cambiar nombre</button></div></section>
 <section class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>></section>
 <div class="m2"><i:info:13> Puedes repetirlo cuando quieras: lo ya traído no se duplica.</div>
</div>''', k1=kv('OLT', '1 creada · 1 ligada'), k2=kv('Puertos PON', '8 creados · 2 ligados'), k3=kv('Zonas', '2 creadas · 1 ligada'))
MSUB = {'1': 'Paso 1 de 5 · Ver qué hay', '2': 'Paso 2 de 5 · Elegir qué traer', '3': 'Paso 3 de 5 · Velocidades y planes', '4': 'Paso 4 de 5 · Revisar', '5': 'Paso 5 de 5 · Resultado'}
mtopx = T('''<div style="flex:0 0 auto"><<t>><div style="padding:0 14px 10px"><div class="pr5"><i class="{{pr.1}}"></i><i class="{{pr.2}}"></i><i class="{{pr.3}}"></i><i class="{{pr.4}}"></i><i class="{{pr.5}}"></i></div></div></div>''',
          t=mtop('Traer de SmartOLT', '{{msub}}', LUNA))
mbar = T('''<div class="mbar" style="display:{{p.1.v}}"><button class="btn o" style="flex:0 0 auto">Cancelar</button><button class="btn p">Elegir qué traer<i:der:15></button></div>
<div class="mbar" style="display:{{p.2.v}}"><button class="btn o" style="flex:0 0 auto"><i:izq:15></button><button class="btn p">Velocidades y planes<i:der:15></button></div>
<div class="mbar" style="display:{{p.3.v}}"><button class="btn o" style="flex:0 0 auto"><i:izq:15></button><button class="btn p">Revisar<i:der:15></button></div>
<div class="mbar" style="display:{{p.4.v}}"><button class="btn o" style="flex:0 0 auto"><i:izq:15></button><button class="btn p"><i:traer:15>Traer configuración</button></div>
<div class="mbar" style="display:{{p.5.v}}"><button class="btn o" style="flex:0 0 auto">Listo</button><button class="btn p"><i:refresh:15>Reintentar 2</button></div>''')
LOGM = "const p = Number(st.p || 1); out.msub = " + JS(MSUB) + "[String(p)]; out.pr = {}; [1,2,3,4,5].forEach((k) => { out.pr[k] = k < p ? 'ok' : (k === p ? 'on' : ''); });"
pmbuild('PlanSmartoltImportarMovil.dc.html', 'SmartOLT: traer configuración · teléfono (los 5 pasos)', mpant(mtopx, m1 + m2 + m3 + m4 + m5, mbar),
        tlogic({'p': (['1', '2', '3', '4', '5'], '1')}, None, LOGM), CSS_ALL)
print('listo')
