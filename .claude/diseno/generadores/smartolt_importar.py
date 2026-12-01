# SmartOLT: traer configuración · VERSIÓN 2 (pendiente de aprobación del PM, 30 nov 2026).
# v1 (commit ada7ca8e): el PM la dejó «semiaprobada, podemos mejorarlo aún más». v2 se dibuja con el sistema visual
# aprobado el 30 nov (auditoria-2026-11-30.md, tablero AuditoriaTokens): paleta viva de estados (info en celeste),
# pestañas segmentadas, alertas con barra de color, un solo nivel de tarjeta y la regla de confirmación de 4 niveles.
# Qué cambia frente a v1:
#   · paso 1 «Comparar» con barras por categoría y lenguaje simple, y dos caminos: «Usar lo recomendado» (salta al
#     resumen con todas las sugerencias) o «Revisar uno por uno»;
#   · planes como tabla de emparejamiento con confianza visible (exacto / parecido / sin pareja) y precio sugerido;
#   · vista previa antes/después por OLT en el resumen;
#   · guardar el avance y retomarlo, «Omitir siempre» (no se vuelve a sugerir) y «Deshacer lo creado» mientras nada se use;
#   · etapa 2 (ONU y servicios) como siguiente paso opcional, sin construirla;
#   · teléfono: un paso por pantalla con la acción fija abajo.
# Tableros (escritorio 1440 y teléfono 390):
#   PlanSmartoltImportarEntrada      la cuenta de SmartOLT: aviso, traída a medias (retomar) y traídas hechas (deshacer)
#   PlanSmartoltImportarEntradaRed   Red › Red de acceso › OLT vacía con «Traer de SmartOLT»
#   PlanSmartoltImportarVer          1 · Comparar: barras por categoría, qué hará lo recomendado y los dos caminos
#   PlanSmartoltImportarElegir       2 · Red: OLT, puertos, VLAN y zonas (ligar, crear, omitir, omitir siempre)
#   PlanSmartoltImportarPlanes       3 · Planes: emparejamiento con confianza y precio sugerido
#   PlanSmartoltImportarConfirmar    4 · Revisar: qué cambia, cómo queda cada OLT (antes/después), lo que falta decidir
#   PlanSmartoltImportarResultado    5 · Resultado: hecho/falló/omitido, deshacer y etapa 2
#   PlanSmartoltImportarMovil        los pasos en el teléfono (estado {"p":"1".."5"})
# Lo que dibuja sale de la API real de SmartOLT (openapi.json «SmartOLT API 1.0», leído el 30 nov 2026): get_olts
# (subscription_expired), get_olt_pon_ports_details (onus_count, online_onus_count), get_vlans (scope), get_zones (id, name),
# get_speed_profiles (speed, direction, type) y get_authorization_presets (applies.download_speed_name /
# upload_speed_name, vlan, zone_name; filtrados por las restricciones de zona y VLAN del token). SmartOLT no da precios,
# ni fechas de cambio, ni velocidad limitada; la API no escribe presets. Pedidos a la API de Argos en decisiones-pm.md.
# Uso: python3 smartolt_importar.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 smartolt_importar.py
import os
_GEN = os.path.dirname(os.path.abspath(__file__))
_cp = open(os.path.join(_GEN, 'conta_plan.py')).read()
exec(_cp.split('# ============================ 1 ·')[0])

ic.update({
    'vlan': '<path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 4v4M14 10v4M10 16v4"/>',
    'traer': '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
    'guardar': '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
    'deshacer': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    'puntos': '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    'ojo2': '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 22 12s-1 1.8-2.9 3.6M6.3 6.4C3.6 8.2 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.3-1"/>',
    'chk': '<path d="m5 12 5 5L20 7"/>',
    'sig': '<path d="M5 12h14M13 6l6 6-6 6"/>',
})


# ------------------------------------------------------------------ paleta viva (auditoría 30 nov, aprobada)
def _rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mezcla(fg, bg, a):
    f, b = _rgb(fg), _rgb(bg)
    return '#%02X%02X%02X' % tuple(round(f[i] * a + b[i] * (1 - a)) for i in range(3))


TARJ_OSC = '#121828'
# clase del panel → (tinte, texto, punto, fondo de alerta) en claro; (base, texto) en oscuro
PAL = {
    'ok': ('#DCFCE7', '#15803D', '#22C55E', '#F0FDF4', '#22C55E', '#4ADE80'),
    'wa': ('#FEF3C7', '#B45309', '#F59E0B', '#FFFBEB', '#F59E0B', '#FBBF24'),
    'er': ('#FEE2E2', '#B91C1C', '#EF4444', '#FEF2F2', '#EF4444', '#F87171'),
    'cy': ('#E0F2FE', '#0369A1', '#0EA5E9', '#F0F9FF', '#0EA5E9', '#38BDF8'),   # información: celeste (sky)
    'ne': ('#F1F5F9', '#475569', '#64748B', '#F8FAFC', '#94A3B8', '#CBD5E1'),
}
CSSV = ''
for k, (bg, tx, dot, al, dbase, dtx) in PAL.items():
    dbg, dal = mezcla(dbase, TARJ_OSC, .16), mezcla(dbase, TARJ_OSC, .10)
    CSSV += (f'.b.{k}{{background:{bg};color:{tx}}}.b.{k} svg{{color:{dot}}}'
             f'.ico.{k}{{background:{bg};color:{tx}}}'
             f'.av2.{k}{{background:{al};border:1px solid {mezcla(dot, "#FFFFFF", .28)};box-shadow:inset 4px 0 0 {dot};color:#334155}}'
             f'.av2.{k} .ai{{background:{dot};color:#fff}}'
             f'.osc .b.{k}{{background:{dbg};color:{dtx}}}.osc .b.{k} svg{{color:{dtx}}}'
             f'.osc .ico.{k}{{background:{dbg};color:{dtx}}}'
             f'.osc .av2.{k}{{background:{dal};border-color:{mezcla(dbase, TARJ_OSC, .35)};box-shadow:inset 4px 0 0 {dbase};color:#CBD5E1}}'
             f'.osc .av2.{k} .ai{{background:{dbase};color:#0B0F1A}}\n')
# «nf» (índigo) queda para la marca: íconos de navegación y la selección, nunca para un estado
CSSV += '''
.b.nf{background:#E0F2FE;color:#0369A1}.osc .b.nf{background:#14304A;color:#38BDF8}
.av2{border-radius:12px;padding:12px 14px 12px 16px;align-items:flex-start;line-height:1.45}
.av2 b{color:#0F172A}.osc .av2 b{color:#F1F5F9}
.av2 .ai{width:24px;height:24px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;margin-top:-1px}
/* pestañas segmentadas: barra gris, activa blanca */
.segb{background:#F3F5F7;border-radius:12px;padding:4px;gap:2px}
.ts{border-radius:9px;padding:7px 12px;font-size:13.5px;font-weight:500;color:#475569}
.ts.on{background:#fff;color:#4F46E5;font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.08);outline:1px solid #E7EAEE}
.ts .c{background:#E2E8F0;color:#334155}.ts .c.rj{background:#FEE2E2;color:#B91C1C}
.osc .segb{background:#0F1424}.osc .ts{color:#94A3B8}
.osc .ts.on{background:#1E2440!important;color:#A5B4FC;outline-color:#2A3350;box-shadow:0 1px 2px rgba(0,0,0,.4)}
.osc .ts .c{background:#222A40;color:#CBD5E1}.osc .ts .c.rj{background:#3A1F2B;color:#F87171}
/* un solo nivel de tarjeta: dentro de la isla, paneles grises sin borde y secciones con línea */
.pn>.b{align-self:flex-start}
.pn{background:#F3F5F7;border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;min-width:0}
.osc .pn{background:#0F1424}
.sx{border-top:1px solid #E7EAEE}.osc .sx{border-color:#222A40}
.gt{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;display:flex;align-items:center;gap:8px}
.osc .gt{color:#94A3B8}
.lr{cursor:default}.lr:hover{background:transparent}
.lh{background:#F8F9FA;border-color:#E7EAEE}.osc .lh{background:#0F1424!important;border-color:#222A40!important}
.osc .lr{border-color:#1A2235}
.isla{border-color:#E7EAEE}
.btn.v{background:#15803D}
/* opciones de una fila (ligar · crear · omitir): mismas pestañas segmentadas, en chico */
.sgm{display:inline-flex;gap:2px;padding:3px;background:#F3F5F7;border-radius:10px}
.sgm span{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:8px;font-size:12px;font-weight:500;color:#475569;white-space:nowrap;cursor:pointer}
.sgm span.on{background:#fff;color:#4F46E5;font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.08);outline:1px solid #E7EAEE}
.osc .sgm{background:#0F1424}.osc .sgm span{color:#94A3B8}.osc .sgm span.on{background:#1E2440;color:#A5B4FC;outline-color:#2A3350}
.sel2{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:9px;border:1px solid #CBD5E1;background:#fff;font-size:12.5px;font-weight:600;color:#334155;white-space:nowrap;max-width:100%;overflow:hidden}
.sel2.fal{border-color:#F59E0B;background:#FFFBEB;color:#B45309}
.osc .sel2{background:#0F1424;border-color:#2A3350;color:#E2E8F0}.osc .sel2.fal{background:#2A2418;border-color:#B45309;color:#FBBF24}
.ck2.dis{background:#CBD5E1;border-color:#CBD5E1}.osc .ck2.dis{background:#2A3350;border-color:#2A3350}
/* barra de avance por categoría */
.bar3{display:flex;height:10px;border-radius:999px;overflow:hidden;background:#E7EAEE;gap:2px;min-width:0}
.bar3 i{display:block;height:100%}
.bar3 .ok{background:#22C55E}.bar3 .cy{background:#0EA5E9}.bar3 .wa{background:#F59E0B}.bar3 .ne{background:#CBD5E1}
.osc .bar3{background:#222A40}.osc .bar3 .ok{background:#4ADE80}.osc .bar3 .cy{background:#38BDF8}.osc .bar3 .wa{background:#FBBF24}.osc .bar3 .ne{background:#475569}
.ley{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#475569;white-space:nowrap}.ley i{width:8px;height:8px;border-radius:999px;display:inline-block}
.osc .ley{color:#94A3B8}
.cat{display:grid;grid-template-columns:36px minmax(0,190px) minmax(0,1fr) minmax(0,260px) 90px;gap:14px;align-items:center;padding:14px 20px}
.cat .t{font-size:14.5px;font-weight:600}.cat .s{font-size:12.5px;color:#64748B}
.osc .cat .s{color:#94A3B8}
/* pasos a la izquierda */
.stp{display:flex;gap:10px;align-items:flex-start;padding:9px 10px;border-radius:12px}
.stp .n{width:26px;height:26px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12.5px;background:#F1F5F9;color:#475569;flex:0 0 auto}
.stp b{display:block;font-size:13.5px}.stp small{display:block;font-size:12px;color:#64748B}
.stp.on{background:#EEF2FF}.stp.on .n{background:#4F46E5;color:#fff}.stp.ok .n{background:#DCFCE7;color:#15803D}
.stp.rec .n{background:#E0F2FE;color:#0369A1}
.osc .stp.on{background:#1E2440}.osc .stp .n{background:#222A40;color:#CBD5E1}.osc .stp.on .n{background:#818CF8;color:#0B0F1A}
.osc .stp.ok .n{background:#153431;color:#4ADE80}.osc .stp.rec .n{background:#112F47;color:#38BDF8}.osc .stp small{color:#94A3B8}
/* confianza del emparejamiento */
.conf{display:flex;flex-direction:column;gap:3px;align-items:flex-start}
.prc{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:9px;border:1px solid #CBD5E1;background:#fff;font-weight:600;font-variant-numeric:tabular-nums;font-size:13px}
.prc.vacio{color:#94A3B8;border-color:#F59E0B}
.osc .prc{background:#0F1424;border-color:#2A3350;color:#E2E8F0}.osc .prc.vacio{border-color:#B45309;color:#64748B}
.sug{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#EEF2FF;color:#4338CA;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
.osc .sug{background:#1E2440;color:#A5B4FC}
/* antes / después */
.ad{display:grid;grid-template-columns:minmax(0,1fr) 28px minmax(0,1fr);gap:8px;align-items:stretch}
.ad .fl{display:flex;align-items:center;justify-content:center;color:#94A3B8}
.ad ul{margin:0;padding-left:18px;font-size:13px;line-height:1.6}
.nv{color:#0369A1;font-weight:600}.osc .nv{color:#38BDF8}
/* menú de «Omitir» */
.menu{position:absolute;background:#fff;border:1px solid #E7EAEE;border-radius:12px;box-shadow:0 12px 32px -8px rgba(16,24,40,.22);padding:6px;width:300px;z-index:5}
.menu .mi{display:flex;gap:10px;padding:9px 10px;border-radius:9px;font-size:13px;align-items:flex-start;cursor:pointer}
.menu .mi:hover{background:#F3F5F7}.menu .mi small{display:block;color:#64748B;font-size:12px;font-weight:400}
.osc .menu{background:#121828;border-color:#2A3350}.osc .menu .mi:hover{background:#1E2440}.osc .menu .mi small{color:#94A3B8}
/* modal de confirmación (nivel 1) */
.md{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:520px;background:#fff;border:1px solid #E7EAEE;border-radius:16px;box-shadow:0 24px 48px -12px rgba(16,24,40,.3);z-index:9;display:flex;flex-direction:column}
.md .mh{display:flex;gap:12px;padding:18px 20px 0;align-items:flex-start}
.md .mb{padding:14px 20px;display:flex;flex-direction:column;gap:10px;font-size:13.5px}
.md .mf{display:flex;gap:8px;padding:14px 20px;border-top:1px solid #E7EAEE;background:#F8F9FA;border-radius:0 0 16px 16px}
.res2{background:#F3F5F7;border-radius:10px;padding:10px 12px;display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:13px}
.res2 span{color:#64748B}.res2 b{text-align:right;font-variant-numeric:tabular-nums}
.osc .md{background:#121828;border-color:#2A3350}.osc .md .mf{background:#0F1424;border-color:#222A40}.osc .res2{background:#0F1424}.osc .res2 span{color:#94A3B8}
.velo2{position:absolute;inset:0;background:rgba(15,23,42,.35);z-index:8}
.osc .velo2{background:rgba(2,6,23,.65)}
.mbar{flex-direction:column}
.mbar .fila{display:flex;gap:8px}
.osc .mbar{background:#0B0F1A;border-color:#222A40}
.prog5{display:flex;gap:4px}.prog5 i{flex:1;height:5px;border-radius:999px;background:#E2E8F0}.prog5 i.on{background:#4F46E5}.prog5 i.ok{background:#22C55E}.prog5 i.rec{background:#0EA5E9}
.osc .prog5 i{background:#222A40}.osc .prog5 i.on{background:#818CF8}.osc .prog5 i.ok{background:#4ADE80}.osc .prog5 i.rec{background:#38BDF8}
.ml{padding:12px 14px;border-bottom:1px solid #E7EAEE;display:flex;flex-direction:column;gap:7px}
.osc .ml{border-color:#222A40}
.mini{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B}.osc .mini{color:#94A3B8}
.osc [style*="color:#B45309"]{color:#FBBF24!important}.osc [style*="color:#B91C1C"]{color:#F87171!important}.osc [style*="color:#15803D"]{color:#4ADE80!important}
.osc [style*="color:#0F172A"]{color:#F1F5F9!important}
'''
CSS_ALL = CSSP + CSSV
LUNA = '<button class="ib f" style="width:38px;height:38px;border-radius:999px" onClick="{{tTema}}" aria-label="Tema"><i:luna:17></button>'

# ---------------- estados (ícono + texto + color), en lenguaje simple ----------------
YA = ('ok', 'check', 'Ya en Argos')
NUEVA = ('cy', 'mas1', 'Nueva')
DIST = ('wa', 'dif', 'Distinta')
SARG = ('ne', 'olt', 'Solo en Argos')
NOAP = ('ne', 'info', 'No aplica')
EXACTO = ('ok', 'check', 'Exacto')
PARECIDO = ('wa', 'dif', 'Parecido')
SINPAR = ('ne', 'x', 'Sin pareja')
c = lambda t: chip(*t)


def alerta(cls, ico, titulo, texto, extra='', st=''):
    return T('<div class="av2 <<c>>" style="<<st>>"><span class="ai"><i:<<i>>:14></span><div style="flex:1;min-width:0"><b><<t>></b> <<x>></div><<e>></div>', c=cls, i=ico, t=titulo, x=texto, e=extra, st=st)


def ck(on=True, dis=False):
    return T('<span class="ck2 <<o>> <<d>>"><<k>></span>', o='on' if on else '', d='dis' if dis else '', k=T('<i:check:13>') if on else '')


def sgm(sel, opts=('ligar', 'crear', 'omitir')):
    nom = {'ligar': ('link', 'Ligar'), 'crear': ('mas1', 'Crear'), 'omitir': ('x', 'Omitir')}
    return '<span class="sgm">' + ''.join(T('<span class="<<c>>"><i:<<i>>:12><<t>></span>', c='on' if o == sel else '', i=nom[o][0], t=nom[o][1]) for o in opts) + '</span>'


sel2 = lambda txt, cls='', ico='': T('<span class="sel2 <<c>>"><<i>><span class="el"><<t>></span><i:ab:12></span>', c=cls, t=txt, i=(f'<i:{ico}:13>' if ico else ''))
MAS = '<button class="ib" aria-label="Más opciones" style="width:30px;height:30px"><i:puntos:16></button>'

# =====================================================================================
# Datos de ejemplo (formas de SmartOLT y de Argos)
# =====================================================================================
EMPRESA = 'Redes del Valle'
PASOS = [('1', 'Comparar', 'SmartOLT frente a Argos'), ('2', 'Red', 'OLT, puertos, VLAN y zonas'), ('3', 'Planes', 'Velocidades ↔ planes'),
         ('4', 'Revisar', 'Qué cambia y cómo queda'), ('5', 'Resultado', 'Hecho, deshacer y etapa 2')]


def pasos(actual, rapido=False):
    out = ''
    for n, t, s_ in PASOS:
        k = int(n)
        if rapido and k in (2, 3) and actual >= 4:
            cls, num, s_ = 'rec', T('<i:rayo:13>'), 'Lo recomendado · cambiar'
        else:
            cls = 'on' if k == actual else ('ok' if k < actual else '')
            num = T('<i:check:14>') if k < actual else n
        out += T('<div class="stp <<c>>"><span class="n"><<num>></span><div style="min-width:0"><b><<t>></b><small><<s>></small></div></div>', c=cls, num=num, t=t, s=s_)
    return out


def lateral(actual, rapido=False, lectura=True):
    lec = T('''<div class="pn" style="gap:4px">
 <div class="mini">Lectura de SmartOLT</div>
 <div style="font-size:13px"><b>Hoy 09:12</b> <span class="m2">· Ana Castillo</span></div>
 <div class="m2" style="font-size:12px">15 llamadas de las 1,000 por hora de la cuenta. No se lee sola.</div>
 <button class="btn o sm" style="align-self:flex-start;margin-top:4px"><i:refresh:13>Leer otra vez</button>
</div>''') if lectura else ''
    return T('''<aside class="isla pan" style="width:262px;flex:0 0 auto;padding:12px;gap:2px">
 <div style="display:flex;align-items:center;gap:10px;padding:4px 6px 10px"><span class="ico ne" style="width:34px;height:34px;border-radius:11px"><i:olt:17></span><div style="min-width:0"><b class="el" style="display:block;font-size:13.5px">Principal</b><span class="m2 mono el" style="display:block;font-size:11.5px">redesdelvalle.smartolt.com</span></div></div>
 <<p>>
 <div style="flex:1"></div>
 <<lec>>
 <div class="m2" style="font-size:12px;display:flex;gap:6px;padding:10px 6px 2px"><i:escudo:14>Nada se borra. En SmartOLT no se escribe nada.</div>
</aside>''', p=pasos(actual, rapido), lec=lec)


def wizard_head(guardar=True):
    return head('Traer configuración de SmartOLT', 'Cuenta <b style="color:#0F172A">Principal</b> → empresa <b style="color:#0F172A">' + EMPRESA + '</b>',
                ('<button class="btn g"><i:guardar:15>Guardar y salir</button>' if guardar else '') + TEMA_HINT, 'Ayuda: traer configuración de SmartOLT')


MIGAS = ['Ajustes', 'Integraciones', 'SmartOLT', 'Traer configuración']


def wizard(actual, contenido, over='', rapido=False, lectura=True):
    cuerpo = wizard_head(actual < 5) + T('<div style="flex:1;min-height:0;display:flex;gap:12px"><<l>><<c>></div>', l=lateral(actual, rapido, lectura), c=contenido)
    return shell2('aj', MIGAS, cuerpo, over)


def pie(resumen, botones):
    return T('<div class="pf"><span class="m2" style="flex:1;font-size:12.5px;min-width:0"><<r>></span><<b>></div>', r=resumen, b=botones)


def cab(titulo, sub, der=''):
    return T('<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px"><<t>></b><div class="m2"><<s>></div></div><<d>></div>', t=titulo, s=sub, d=der)


ATRAS = '<button class="btn o"><i:izq:15>Atrás</button>'
SIG = lambda t='Siguiente': T('<button class="btn p"><<t>><i:der:15></button>', t=t)

# =====================================================================================
# 1 · Comparar
# =====================================================================================
# categoría: (id, ícono, nombre, total, ya, nuevas, distintas, no aplica, frase, recomendado)
CATS = [
    ('olt', 'olt', 'OLT', 4, 1, 2, 1, 0, '2 nuevas, 1 ya ligada, 1 distinta', 'Crea OLT-SUR-04 · liga OLT-NORTE-02 a «OLT Norte» · omite OLT-PLAYA-05 (suscripción vencida)'),
    ('pon', 'pon', 'Puertos PON', 16, 6, 8, 2, 0, '8 nuevos, 6 ya en Argos, 2 escritos distinto', 'Crea 8 · liga 2 (1/1 es el 0/1/1 de Argos)'),
    ('vlan', 'vlan', 'VLAN', 7, 2, 3, 0, 2, '3 nuevas, 2 ya en Argos, 2 no aplican (IPTV, gestión)', 'Liga la 120, que ya está en RB-Norte · las nuevas quedan apagadas: crearlas escribe en el router'),
    ('zona', 'zona', 'Zonas', 6, 3, 2, 1, 0, '2 nuevas, 3 ya en Argos, 1 con otro nombre', 'Crea San Lucas y Parramos · liga Chimaltenango conservando el nombre de Argos'),
    ('vel', 'vel', 'Planes', 6, 3, 1, 1, 1, '3 exactos, 1 parecido, 1 velocidad sin plan', 'Empareja 4 planes con sus perfiles · la velocidad 300/100 queda para ti (pide precio)'),
]


def barra(t, a, b, d, n):
    return T('<div class="bar3"><i class="ok" style="flex:<<a>>"></i><i class="cy" style="flex:<<b>>"></i><i class="wa" style="flex:<<d>>"></i><i class="ne" style="flex:<<n>>"></i></div>', a=a, b=b, d=d, n=n)


LEYENDA = ('<div style="display:flex;gap:14px;flex-wrap:wrap"><span class="ley"><i style="background:#22C55E"></i>Ya en Argos</span><span class="ley"><i style="background:#0EA5E9"></i>Nuevo en SmartOLT</span>'
           '<span class="ley"><i style="background:#F59E0B"></i>Distinto</span><span class="ley"><i style="background:#CBD5E1"></i>No aplica</span></div>')
cats_html = ''.join(T('''<div class="cat sx"><span class="ico ne" style="width:36px;height:36px;border-radius:11px"><i:<<i>>:17></span>
 <div style="min-width:0"><div class="t"><<n>> <span class="m2 num" style="font-weight:500">· <<tot>></span></div><div class="s"><<f>></div></div>
 <<bar>>
 <div class="s" style="line-height:1.4"><<r>></div>
 <button class="lnk" style="justify-self:end">Ver detalle</button></div>''', i=i, n=n, tot=t, f=f, bar=barra(t, a, b, d, na), r=r) for _, i, n, t, a, b, d, na, f, r in CATS)
retomar = alerta('cy', 'refresh', 'Retomas la traída guardada ayer a las 17:40.', 'Desde entonces SmartOLT tiene 1 OLT nueva (OLT-ESTE-06). Tus elecciones se conservan; lo nuevo sale marcado como «Nuevo».',
                 '<button class="lnk" style="flex:0 0 auto">Ver qué cambió</button>', 'margin:14px 20px 0')
paso1_ok = T('''<div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0">
 <div style="display:{{r.si.v}};flex-direction:column"><<ret>></div>
 <div style="display:flex;align-items:center;gap:12px;padding:14px 20px 10px"><span class="gt" style="flex:1">Lo que hay en SmartOLT frente a Argos</span><<ley>></div>
 <div class="sc" style="flex:1;min-height:0">
  <<cats>>
  <div class="sx" style="padding:12px 20px;display:flex;gap:16px;flex-wrap:wrap" >
   <span class="m2" style="display:flex;gap:6px;align-items:center"><i:olt:14>Solo en Argos: OLT Escuintla y la zona El Tejar. No se tocan.</span>
   <span class="m2" style="display:flex;gap:6px;align-items:center"><i:ojo2:14>2 ocultos porque los omitiste siempre · <button class="lnk">Ver</button></span>
   <span class="m2" style="display:flex;gap:6px;align-items:center"><i:info:14>1,284 ONU en estos puertos: son la etapa 2, no se traen aquí.</span>
  </div>
 </div>
 <div class="sx" style="padding:16px 20px;display:flex;gap:16px;align-items:center;flex:0 0 auto">
  <div style="flex:1;min-width:0"><b style="font-size:15px">¿Cómo sigues?</b><div class="m2" style="margin-top:2px">Con lo recomendado vas directo al resumen; ahí puedes cambiar lo que quieras antes de traer. Nada se guarda hasta ese momento.</div></div>
  <button class="btn o" style="padding:11px 18px"><i:lista:15>Revisar uno por uno</button>
  <button class="btn p" style="padding:11px 20px"><i:rayo:15>Usar lo recomendado</button>
 </div>
</div>''', ret=retomar, ley=LEYENDA, cats=cats_html)
paso1_err = T('''<div style="display:{{e.err.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico er" style="width:64px;height:64px;border-radius:20px"><i:alerta:30></span>
 <b style="font-size:18px">No se pudo leer SmartOLT</b>
 <div class="m2" style="max-width:480px;font-size:13.5px;line-height:1.5">SmartOLT rechazó el token (403). No mostramos números ni comparaciones hasta poder leerla. No se cambió nada.</div>
 <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o">Revisar la cuenta</button><button class="btn p"><i:refresh:15>Reintentar</button></div>
</div>
<div style="display:{{e.lim.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico wa" style="width:64px;height:64px;border-radius:20px"><i:reloj:30></span>
 <b style="font-size:18px">SmartOLT pidió esperar</b>
 <div class="m2" style="max-width:480px;font-size:13.5px;line-height:1.5">Esta cuenta ya usó sus llamadas de esta hora (1,000 por hora). Se puede leer otra vez a las <b>10:00</b>. Tu avance guardado no se pierde.</div>
 <button class="btn p" style="margin-top:6px" disabled><i:reloj:15>Reintentar a las 10:00</button>
</div>''')
cont1 = T('<section class="isla pan" style="flex:1;min-width:0"><<h>><<a>><<b>></section>',
          h=cab('1 · Comparar', 'Solo lectura: todavía no se cambia nada', '<span class="sel2"><i:edif:13>' + EMPRESA + '<i:ab:12></span>'), a=paso1_ok, b=paso1_err)
nota1 = nota_estados('Estados del paso 1', 'e', [('ok', 'Leído'), ('err', 'Error 403'), ('lim', 'Límite (429)')], 'left:126px;top:478px;bottom:auto;width:244px')
nota1b = nota_estados('Al retomar', 'r', [('no', 'Primera vez'), ('si', 'Retomar guardado')], 'left:126px;top:592px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarVer.dc.html', 'SmartOLT: traer configuración v2 · 1 Comparar (barras, lenguaje simple, usar lo recomendado o revisar uno por uno)',
       wizard(1, cont1, nota1 + nota1b), tlogic({'e': (['ok', 'err', 'lim'], 'ok'), 'r': (['no', 'si'], 'no')}), 900, CSS_ALL)

# =====================================================================================
# 2 · Red: OLT, puertos, VLAN y zonas
# =====================================================================================
CE = '22px minmax(0,1fr) 120px minmax(0,1.5fr) 34px'


def fila(on, a, sub, est, accion, dis=False, extra='', mas=True, op=''):
    return T('<div class="lr" style="grid-template-columns:<<c>>;<<op>>"><<ck>><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<s>></span></div><div><<e>></div><div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start;min-width:0"><<ac>><<x>></div><<m>></div>',
             c=CE, ck=ck(on, dis), a=a, s=sub, e=c(est), ac=accion, x=extra, m=(MAS if mas else '<span></span>'), op=op)


def grupo(txt, sub, estado='todo'):
    k = {'todo': T('<span class="ck2 on"><i:check:13></span>'), 'parcial': T('<span class="ck2 on"><span style="width:9px;height:2px;background:#fff;border-radius:2px"></span></span>'), 'nada': ck(False)}[estado]
    return T('<div class="sx" style="display:flex;align-items:center;gap:10px;padding:12px 18px 8px"><<k>><span class="gt" style="color:#0F172A;letter-spacing:.02em;text-transform:none;font-size:13.5px"><<t>></span><span class="m2"><<s>></span></div>', k=k, t=txt, s=sub)


LH2 = T('<div class="lh" style="grid-template-columns:<<c>>"><span></span><span>De SmartOLT</span><span>Estado</span><span>Qué hacer en Argos</span><span></span></div>', c=CE)
NADA = '<span class="m2" style="display:flex;gap:5px;align-items:center"><i:check:13>Nada que hacer</span>'
e_olt = LH2 + grupo('Todas las OLT', '3 de 4 elegidas · lo nuevo se crea en Redes del Valle', 'parcial')
e_olt += fila(True, 'OLT-CENTRO-01', 'Huawei MA5800-X7 · 10.20.0.11 · ligada a «OLT Centro»', YA, NADA, dis=True, mas=False)
e_olt += fila(True, 'OLT-NORTE-02', 'ZTE C320 · 10.20.0.12', DIST, sgm('ligar') + sel2('OLT Norte · ZTE C300', '', 'olt'),
              extra='<span class="m2">Distinto: modelo C320 en SmartOLT, C300 en Argos. Argos conserva sus datos; solo se liga.</span>')
e_olt += fila(True, 'OLT-SUR-04', 'Huawei MA5683T · 10.20.0.14', NUEVA, sgm('crear') + '<span class="m2">Se crea «OLT-SUR-04» con su marca y modelo, y se liga</span>')
e_olt += fila(False, 'OLT-PLAYA-05', 'ZTE C600 · suscripción vencida en SmartOLT', NUEVA, sgm('omitir') + '<span class="m2">Recomendado omitir: SmartOLT no da sus puertos mientras la suscripción esté vencida</span>')
menu_omit = T('''<div class="menu" style="display:{{mo.si.v}};flex-direction:column;right:22px;top:398px">
 <div class="mi"><i:x:15><div><b>Omitir esta vez</b><small>Se vuelve a sugerir la próxima vez que traigas.</small></div></div>
 <div class="mi" style="background:#F3F5F7"><i:ojo2:15><div><b>Omitir siempre</b><small>No se vuelve a sugerir. Se puede deshacer en la cuenta: «Omitidos siempre».</small></div></div>
</div>''')

e_pon = LH2 + grupo('OLT-CENTRO-01 → OLT Centro', '2 nuevos · los 6 que ya están no cambian')
e_pon += fila(True, 'Puerto 0/2/3', '6 ONU', NUEVA, sgm('crear', ('crear', 'omitir')) + '<span class="m2">Se crea «0/2/3» en OLT Centro</span>')
e_pon += fila(True, 'Puerto 0/2/4', '0 ONU', NUEVA, sgm('crear', ('crear', 'omitir')))
e_pon += grupo('OLT-NORTE-02 → OLT Norte', '4 de 4')
e_pon += fila(True, 'Puerto 1/1', '52 ONU', DIST, sgm('ligar') + sel2('Puerto 0/1/1 de OLT Norte', '', 'pon'), extra='<span class="m2">Es el mismo puerto: SmartOLT no escribe el marco 0.</span>')
e_pon += fila(True, 'Puerto 1/2', '47 ONU', DIST, sgm('ligar') + sel2('Puerto 0/1/2 de OLT Norte', '', 'pon'))
e_pon += fila(True, 'Puerto 1/3', '12 ONU', NUEVA, sgm('crear', ('crear', 'omitir')) + '<span class="m2">Se crea «0/1/3», con el marco como los demás</span>')
e_pon += fila(True, 'Puerto 1/4', '0 ONU', NUEVA, sgm('crear', ('crear', 'omitir')))
e_pon += grupo('OLT-SUR-04 → se crea', '4 puertos · van con su OLT')

e_vlan = T('<div style="padding:12px 18px">') + alerta('cy', 'info', 'Una VLAN vive en el router del PPPoE, no en la OLT.', 'Si ya existe en el router, se liga sin tocarlo. Crearla escribe en el MikroTik: por eso las nuevas vienen apagadas y tú eliges router e interfaz.') + '</div>' + LH2
e_vlan += grupo('OLT-NORTE-02', '1 de 2')
e_vlan += fila(True, 'VLAN 120 · Internet', 'Puertos 1/1 y 1/2', NUEVA, sgm('ligar') + sel2('VLAN 120 de RB-Norte · ya está en el router', '', 'router'), extra='<span class="m2">Se registra como «adoptada»: Argos no la cambia en el router.</span>')
e_vlan += fila(False, 'VLAN 121 · Internet', 'Puerto 1/3', NUEVA, sgm('omitir', ('crear', 'omitir')) + '<span class="m2">Apagada por defecto. Para crearla: elige «Crear», el router y la interfaz.</span>')
e_vlan += grupo('OLT-SUR-04', '0 de 1', 'nada')
e_vlan += fila(False, 'VLAN 130 · Internet', 'Puertos 0/1/1 a 0/1/4', NUEVA, sgm('crear', ('crear', 'omitir')) + '<div style="display:flex;gap:6px;flex-wrap:wrap">' + sel2('Elegir router', 'fal', 'router') + sel2('Interfaz', '', 'cable') + '</div>',
               extra='<span class="m2" style="color:#B45309">Falta el router. Al crearla se escribe en el MikroTik; no corta sesiones.</span>')
e_vlan += T('<div class="lr" style="grid-template-columns:<<c>>;opacity:.8"><<k>><div><b>VLAN 900 (IPTV) y 4000 (gestión)</b><span class="m2" style="display:block">OLT-CENTRO-01</span></div><div><<e>></div><span class="m2">Argos solo guarda VLAN de internet (PPPoE)</span><span></span></div>', c=CE, k=ck(False, True), e=c(NOAP))

e_zona = LH2 + grupo('Todas las zonas', '3 por decidir · Centro, Norte y Zona 4 ya están')
e_zona += fila(True, 'San Lucas', 'Zona de SmartOLT', NUEVA, sgm('crear', ('crear', 'omitir')) + '<span class="m2">Se crea en Redes del Valle</span>')
e_zona += fila(True, 'Parramos', 'Zona de SmartOLT', NUEVA, sgm('crear', ('crear', 'omitir')))
e_zona += fila(True, 'Chimaltenango', 'Zona de SmartOLT', DIST, sgm('ligar') + sel2('Chimaltenango (Chimal)', '', 'zona'), extra='<span class="m2">Argos conserva su nombre. Ligar evita que se vuelva a sugerir.</span>')

cont2 = T('''<section class="isla pan" style="flex:1;min-width:0;position:relative"><<h>>
 <div style="padding:12px 18px;flex:0 0 auto;display:flex;align-items:center;gap:10px"><<tabs>><span style="flex:1"></span><button class="btn g sm"><i:rayo:13>Volver a lo recomendado</button></div>
 <div class="sc" style="flex:1;border-top:1px solid #E7EAEE"><div style="display:{{t.olt.b}}"><<a>></div><div style="display:{{t.pon.b}}"><<b>></div><div style="display:{{t.vlan.b}}"><<cc>></div><div style="display:{{t.zona.b}}"><<d>></div></div>
 <<p>><<menu>></section>''', h=cab('2 · Red', 'Marca lo que quieres en Argos. Lo que dejes sin marcar se omite esta vez.'),
            tabs=seg('t', [('olt', 'OLT', 'olt', '3'), ('pon', 'Puertos PON', 'pon', '10'), ('vlan', 'VLAN', 'vlan', '1', 'rj'), ('zona', 'Zonas', 'zona', '3')]), a=e_olt, b=e_pon, cc=e_vlan, d=e_zona, menu=menu_omit,
            p=pie('<b style="color:#0F172A">Se crean 11 · se ligan 5 · se omiten 3</b> · cambia lo que quieras: se guarda solo al traer', ATRAS + SIG('Planes')))
nota2 = nota_estados('Paso 2', 'mo', [('no', 'Sin menú'), ('si', 'Menú «Omitir»')], 'left:126px;top:478px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarElegir.dc.html', 'SmartOLT: traer configuración v2 · 2 Red: OLT, puertos, VLAN y zonas (ligar, crear, omitir, omitir siempre)', wizard(2, cont2, nota2),
       tlogic({'t': (['olt', 'pon', 'vlan', 'zona'], 'olt'), 'mo': (['no', 'si'], 'no')}), 900, CSS_ALL)

# =====================================================================================
# 3 · Planes: emparejamiento con confianza
# =====================================================================================
CP = 'minmax(0,1.05fr) 150px minmax(0,1.15fr) 120px 34px'
# (perfiles SmartOLT, kbps, preset, confianza, nota de confianza, plan Argos, precio)
EMP = [
    ('10M · 5M', '10,240 / 5,120 kbps', 'Residencial 10M · 3 OLT', EXACTO, 'Misma velocidad', sel2('Fibra 10 · 10/5 Mbps', '', 'vel'), 'Q 150.00'),
    ('25M · 10M-UP', '25,600 / 10,240 kbps', 'Residencial 25M · 3 OLT', EXACTO, 'Misma velocidad', sel2('Fibra 25 · 25/10 Mbps', '', 'vel'), 'Q 200.00'),
    ('50M · 25M-UP', '51,200 / 25,600 kbps', 'Residencial 50M · 3 OLT', EXACTO, 'Misma velocidad', sel2('Fibra 50 · 50/25 Mbps', '', 'vel'), 'Q 250.00'),
    ('100M · 50M-UP', '104,960 / 51,200 kbps', 'Residencial 100M · 2 de 3 OLT', PARECIDO, '102.5 Mbps en SmartOLT · 100 en Argos (2.5 %)', sel2('Fibra 100 · 100/50 Mbps', '', 'vel'), 'Q 300.00'),
]


def fila_emp(perf, kb, pre, conf, cn, plan, precio):
    return T('''<div class="lr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<p>></b><span class="m2 num" style="display:block"><<k>></span><span class="m2" style="display:block;font-size:11.5px">Autoriza con «<<pr>>»</span></div>
 <div class="conf"><<cf>><span class="m2" style="font-size:11.5px"><<cn>></span></div><div style="min-width:0"><<pl>></div><b class="num"><<$>></b><<m>></div>''',
             c=CP, p=perf, k=kb, pr=pre, cf=c(conf), cn=cn, pl=plan, m=MAS).replace('<<$>>', precio)


crear = T('''<div style="display:{{pc.crear.v}};flex-direction:column;gap:12px;padding:14px 18px 16px 18px;background:#F8F9FA" class="sx crearbox">
 <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:14px">
  <div><div class="lb">Nombre del plan<span class=req>*</span></div><div class="sel2" style="width:100%;height:38px">Fibra 300</div></div>
  <div><div class="lb">Precio mensual<span class=req>*</span></div>
   <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="prc vacio" style="height:38px;min-width:120px">Q 0.00</span><span class="sug"><i:rayo:12>Usar Q 450.00</span></div>
   <div class="m2" style="font-size:12px;margin-top:5px">Sugerido entre tus planes de fibra de velocidad parecida: Fibra 100 (Q 300) y Empresarial 200 (Q 650). SmartOLT no tiene precios: confírmalo tú.</div></div>
 </div>
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px">
  <div><div class="lb">Bajada</div><div class="m2"><b style="color:#0F172A">300 Mbps</b> · perfil 300M</div></div>
  <div><div class="lb">Subida</div><div class="m2"><b style="color:#0F172A">100 Mbps</b> · perfil 100M-UP</div></div>
  <div><div class="lb">Bajada limitada (mora)</div><div class="sel2" style="height:34px">1 Mbps</div></div>
  <div><div class="lb">Subida limitada</div><div class="sel2" style="height:34px">512 kbps</div></div>
 </div>
 <div class="m2" style="font-size:12px">Vale para todos los routers de Redes del Valle. IPv6, tipo de cola e IP pública se ajustan después en Red › Planes.</div>
</div>''')
filas_emp = ''.join(fila_emp(*e) for e in EMP)
filas_emp += T('''<div class="lr" style="grid-template-columns:<<c>>;background:#FFFBEB0D"><div style="min-width:0"><b>300M · 100M-UP</b><span class="m2 num" style="display:block">307,200 / 102,400 kbps</span><span class="m2" style="display:block;font-size:11.5px">Autoriza con «Fibra 300» · 2 OLT</span></div>
 <div class="conf"><<cf>><span class="m2" style="font-size:11.5px">Ningún plan con 300 Mbps</span></div>
 <div style="min-width:0"><span class="sgm"><span class="{{pc.crear.cls}}" onClick="{{pc.crear.ir}}"><i:mas1:12>Crear plan</span><span class="{{pc.dejar.cls}}" onClick="{{pc.dejar.ir}}"><i:x:12>Dejar sin plan</span></span></div>
 <span class="m2" style="display:{{pc.crear.b}}">Falta precio</span><span></span></div>''', c=CP, cf=c(SINPAR)).replace('<span class="m2" style="display:{{pc.crear.b}}">Falta precio</span>', '<span style="display:{{pc.crear.b}};color:#B45309;font-size:12.5px;font-weight:600">Falta precio</span>')
filas_emp += crear
filas_emp += T('''<div class="lr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b>— · 100M-UP</b><span class="m2" style="display:block">SmartOLT no tiene 200 Mbps de bajada</span></div>
 <div class="conf"><<cf>><span class="m2" style="font-size:11.5px">Solo coincide la subida</span></div>
 <div style="min-width:0"><b style="display:block">Empresarial 200 · 200/100 Mbps</b><span class="m2">Queda sin perfil · <button class="lnk">Elegir perfiles a mano</button></span></div><b class="num">Q 650.00</b><<m>></div>''', c=CP, cf=c(SINPAR), m=MAS)
filas_emp += T('<div class="sx m2" style="padding:12px 18px;display:flex;gap:16px;flex-wrap:wrap"><span><i:info:13> IPTV_20M no se ofrece: es de IPTV.</span><span><i:info:13> Antena 5 no usa fibra: no lleva perfil.</span></div>')
leyenda3 = T('''<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;padding:0 18px 12px">
 <span class="m2" style="display:flex;gap:6px;align-items:center"><<a>>misma velocidad</span>
 <span class="m2" style="display:flex;gap:6px;align-items:center"><<b>>hasta 5 % de diferencia: revísalo</span>
 <span class="m2" style="display:flex;gap:6px;align-items:center"><<cc>>tú decides</span></div>''', a=c(EXACTO), b=c(PARECIDO), cc=c(SINPAR))
cont3 = T('''<section class="isla pan" style="flex:1;min-width:0;position:relative"><<h>>
 <div style="padding:12px 18px 10px;flex:0 0 auto"><span class="gt">Cómo se empareja</span></div><<ley>>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Perfiles de SmartOLT (bajada · subida)</span><span>Confianza</span><span>Plan de Argos</span><span>Precio</span><span></span></div>
 <div class="sc" style="flex:1"><<f>></div>
 <<p>></section>''', h=cab('3 · Planes', 'Cada par de perfiles de SmartOLT con el plan de Argos de la misma velocidad'), ley=leyenda3, c=CP, f=filas_emp,
            p=pie('<b style="color:#0F172A">4 emparejados</b> · 1 por decidir (300/100) · 1 plan sin perfil', ATRAS + SIG('Revisar')))
nota3 = nota_estados('Velocidad sin pareja', 'pc', [('crear', 'Crear plan'), ('dejar', 'Dejar sin plan')], 'left:126px;top:478px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarPlanes.dc.html', 'SmartOLT: traer configuración v2 · 3 Planes: emparejamiento con confianza (exacto, parecido, sin pareja) y precio sugerido',
       wizard(3, cont3, nota3), tlogic({'pc': (['crear', 'dejar'], 'crear')}), 900, CSS_ALL)

# =====================================================================================
# 4 · Revisar: qué cambia, cómo queda cada OLT y lo que falta decidir
# =====================================================================================


def col(ico, tit, n, filas, cls):
    rl = ''.join(T('<div style="display:flex;gap:8px;padding:7px 0;border-top:1px solid rgba(100,116,139,.15);font-size:13px"><i:<<i>>:14:#94A3B8><div style="min-width:0"><b class="el" style="display:block;font-size:13px"><<a>></b><span class="m2" style="font-size:12px"><<b>></span></div></div>', i=i, a=a, b=b) for i, a, b in filas)
    return T('<div class="pn" style="flex:1"><div style="display:flex;align-items:center;gap:8px"><span class="b <<cl>>"><i:<<i>>:13><<t>></span><span style="flex:1"></span><b class="num" style="font-size:20px"><<n>></b></div><<r>></div>', cl=cls, i=ico, t=tit, n=n, r=rl)


R_CREAR = [('olt', 'OLT-SUR-04', 'Huawei MA5683T'), ('pon', '8 puertos PON', '2 en OLT Centro · 2 en OLT Norte · 4 en OLT-SUR-04'), ('zona', 'Zonas San Lucas y Parramos', 'Redes del Valle')]
R_LIGAR = [('olt', 'OLT-NORTE-02 → OLT Norte', 'Argos conserva nombre y modelo'), ('pon', '2 puertos de OLT Norte', '1/1 → 0/1/1 · 1/2 → 0/1/2'), ('vlan', 'VLAN 120 → RB-Norte', 'adoptada: no se toca el router'),
           ('zona', 'Chimaltenango', 'conserva «Chimaltenango (Chimal)»'), ('vel', '4 planes con sus perfiles', 'Fibra 10, 25, 50 y 100 · preset por OLT')]
R_OMIT = [('olt', 'OLT-PLAYA-05', 'suscripción vencida'), ('vlan', 'VLAN 121 y 130', 'nuevas: apagadas por defecto'), ('vlan', 'VLAN 900 y 4000', 'no aplican')]
falta = T('''<div class="sx" style="padding:14px 18px 6px"><span class="gt">Te falta decidir · opcional</span></div>
<div class="lr" style="grid-template-columns:30px minmax(0,1fr) auto"><span class="ico wa" style="width:30px;height:30px;border-radius:9px"><i:vel:15></span><div><b>Velocidad 300 / 100 Mbps sin plan</b><div class="m2">Si no decides, queda sin plan (no se crea nada).</div></div><div style="display:flex;gap:6px"><button class="btn o sm">Dejar sin plan</button><button class="btn o sm"><i:mas1:13>Crear plan…</button></div></div>
<div class="lr" style="grid-template-columns:30px minmax(0,1fr) auto"><span class="ico wa" style="width:30px;height:30px;border-radius:9px"><i:vlan:15></span><div><b>VLAN 121 y 130 nuevas</b><div class="m2">Para crearlas se escribe en el MikroTik; eliges router e interfaz.</div></div><div style="display:flex;gap:6px"><button class="btn o sm"><i:router:13>Elegir router…</button></div></div>''')
cambia = T('''<div style="display:{{v.cambia.v}};flex-direction:column;flex:1;min-height:0" class="sc">
 <div style="display:flex;gap:10px;padding:4px 18px 14px"><<a>><<b>><<cc>></div>
 <<f>>
 <div style="padding:12px 18px 16px;display:flex;flex-direction:column;gap:8px" class="sx">
  <<al1>><<al2>>
 </div>
</div>''', a=col('mas1', 'Se crea', '11', R_CREAR, 'cy'), b=col('link', 'Se liga', '9', R_LIGAR, 'ok'), cc=col('x', 'Se omite', '5', R_OMIT, 'ne'), f=falta,
           al1=alerta('ok', 'escudo', 'Nada se borra, ni en SmartOLT ni en Argos.', 'Con lo recomendado tampoco se escribe en ningún router. Lo que crees se puede deshacer mientras nada lo use.'),
           al2=alerta('cy', 'info', 'Al terminar podrás seguir con la etapa 2 (opcional):', 'emparejar las 1,284 ONU con sus servicios. No es parte de esta traída.'))


def olt_ad(nombre, est, hoy, luego, nota=''):
    return T('''<div class="sx" style="padding:14px 18px;display:flex;flex-direction:column;gap:10px">
 <div style="display:flex;align-items:center;gap:10px"><i:olt:16><b style="font-size:14.5px"><<n>></b><<e>><span style="flex:1"></span><span class="m2"><<nt>></span></div>
 <div class="ad"><div class="pn"><span class="mini">Hoy en Argos</span><ul><<h>></ul></div><div class="fl"><i:sig:18></div><div class="pn"><span class="mini">Al terminar</span><ul><<l>></ul></div></div>
</div>''', n=nombre, e=c(est), h=''.join(f'<li>{x}</li>' for x in hoy), l=''.join(f'<li>{x}</li>' for x in luego), nt=nota)


queda = T('''<div style="display:{{v.queda.v}};flex-direction:column;flex:1;min-height:0" class="sc"><<a>><<b>><<cc>><<d>></div>''',
          a=olt_ad('OLT Norte', ('wa', 'link', 'Se liga'), ['ZTE C300 · sin cuenta de SmartOLT', '2 puertos: 0/1/1, 0/1/2', 'Sin VLAN registrada', 'Planes sin perfil de SmartOLT'],
                   ['Ligada a <b>OLT-NORTE-02</b> · nombre y modelo de Argos', '4 puertos: 0/1/1, 0/1/2 <span class="nv">+ 0/1/3, 0/1/4</span>', '<span class="nv">VLAN 120 adoptada en RB-Norte</span>', '<span class="nv">4 planes con perfil y preset</span>'], '111 ONU esperan la etapa 2'),
          b=olt_ad('OLT-SUR-04', ('cy', 'mas1', 'Nueva'), ['No existe'], ['<span class="nv">Huawei MA5683T · 10.20.0.14 · ligada</span>', '<span class="nv">4 puertos: 0/1/1 a 0/1/4</span>', 'Sin VLAN: la 130 está apagada (falta router)', '<span class="nv">Planes con preset en esta OLT</span>'], '70 ONU esperan la etapa 2'),
          cc=olt_ad('OLT Centro', ('ok', 'check', 'Ya en Argos'), ['6 puertos · VLAN 101 y 102'], ['8 puertos <span class="nv">+ 0/2/3, 0/2/4</span> · VLAN 101 y 102 sin cambio'], ''),
          d=T('<div class="sx m2" style="padding:12px 18px;display:flex;gap:6px"><i:x:14>OLT-PLAYA-05 se omite · OLT Escuintla solo está en Argos y no cambia.</div>'))
conf_409 = T('''<div style="display:{{c.cambio.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico wa" style="width:64px;height:64px;border-radius:20px"><i:refresh:30></span>
 <b style="font-size:18px">Algo cambió desde la lectura</b>
 <div class="m2" style="max-width:500px;font-size:13.5px;line-height:1.5">Otra persona trajo la OLT-SUR-04 hace 2 minutos, o SmartOLT cambió. <b>No se guardó nada.</b> Lee otra vez: tus elecciones se conservan donde sigan valiendo.</div>
 <button class="btn p" style="margin-top:6px"><i:refresh:15>Leer otra vez</button>
</div>''')
cuerpo4 = T('''<div style="display:{{c.ok.v}};flex-direction:column;flex:1;min-height:0">
 <div style="display:{{m.rap.v}};flex-direction:column;padding:12px 18px 0"><<rap>></div>
 <div style="padding:12px 18px;flex:0 0 auto"><<tabs>></div>
 <<a>><<b>>
</div>''', rap=alerta('cy', 'rayo', 'Usaste lo recomendado.', 'Revisa y cambia aquí lo que quieras; o vuelve a <button class="lnk">Red</button> o <button class="lnk">Planes</button> para verlo uno por uno.'),
            tabs=seg('v', [('cambia', 'Qué cambia', 'lista', '20'), ('queda', 'Cómo queda cada OLT', 'olt', '3')]), a=cambia, b=queda)
cont4 = T('<section class="isla pan" style="flex:1;min-width:0"><<h>><<a>><<b>><<p>></section>', h=cab('4 · Revisar y traer', 'Esto es todo lo que va a pasar. El botón de abajo es la confirmación.'), a=cuerpo4, b=conf_409,
          p=pie('<span style="display:{{c.ok.i}}">Lectura de hoy 09:12 · si SmartOLT cambió, te avisamos antes de guardar</span>', '<span style="display:{{m.uno.i}}">' + ATRAS + '</span><span style="display:{{c.ok.i}}"><button class="btn p" style="padding:11px 20px"><i:traer:15>Traer 20 cambios</button></span>'))
nota4 = nota_estados('Paso 4', 'c', [('ok', 'Resumen'), ('cambio', 'Cambió (409)')], 'left:126px;top:478px;bottom:auto;width:244px')
nota4b = nota_estados('Llegó por', 'm', [('rap', 'Lo recomendado'), ('uno', 'Uno por uno')], 'left:126px;top:592px;bottom:auto;width:244px')
LOG4 = "out.c.ok.i = (st.c || 'ok') === 'ok' ? 'inline-flex' : 'none'; out.m.uno.i = (st.m || 'rap') === 'uno' ? 'inline-flex' : 'none';"
pbuild('PlanSmartoltImportarConfirmar.dc.html', 'SmartOLT: traer configuración v2 · 4 Revisar: qué cambia, cómo queda cada OLT (antes/después) y lo que falta decidir; 409',
       wizard(4, cont4, nota4 + nota4b, rapido=True), tlogic({'c': (['ok', 'cambio'], 'ok'), 'm': (['rap', 'uno'], 'rap'), 'v': (['cambia', 'queda'], 'cambia')}, None, LOG4), 900, CSS_ALL)

# =====================================================================================
# 5 · Resultado: hecho, falló, omitido · deshacer · etapa 2
# =====================================================================================
FALLOS = [('zona', 'Zona Parramos', 'Ya existe una zona con ese nombre en otra empresa (409).', '<button class="btn o sm"><i:editar:13>Cambiar nombre</button>'),
          ('pon', 'Puerto 1/4 de OLT Norte', 'Argos no respondió a tiempo. Lo demás sí quedó.', '<button class="btn o sm"><i:refresh:13>Reintentar</button>')]
fal = ''.join(T('<div class="lr" style="grid-template-columns:34px minmax(0,1fr) auto"><span class="ico er" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:15></span><div style="min-width:0"><b><<a>></b><div class="m2"><<b>></div></div><<x>></div>', i=i, a=a, b=b, x=x) for i, a, b, x in FALLOS)
DESH_SI = ['OLT-SUR-04 y sus 4 puertos', '3 puertos nuevos en OLT Centro y OLT Norte', 'Zona San Lucas', 'Las ligaduras (OLT Norte, 2 puertos, VLAN 120, Chimaltenango) y los perfiles de los 4 planes: se sueltan']
DESH_NO = ['Lo que ya se usó: un plan, puerto u OLT con un servicio, una zona con un cliente', 'Lo que ya estaba en Argos antes de traer', 'El registro en la auditoría: queda que se trajo y que se deshizo', 'Nada en SmartOLT: no se escribió nada allí']
res_fin = T('''<div style="display:{{r.fin.v}};flex-direction:column;flex:1;min-height:0" class="sc">
 <div style="padding:14px 18px;display:flex;gap:10px">
  <div class="pn" style="flex:1"><span class="m2" style="display:flex;gap:6px;align-items:center"><span class="b ok"><i:check:13>Hecho</span></span><b class="num" style="font-size:24px">18</b><span class="m2">creados y ligados</span></div>
  <div class="pn" style="flex:1"><span class="b er"><i:alerta:13>Falló</span><b class="num" style="font-size:24px">2</b><span class="m2">se pueden reintentar</span></div>
  <div class="pn" style="flex:1"><span class="b ne"><i:x:13>Omitido</span><b class="num" style="font-size:24px">5</b><span class="m2">como elegiste · 1 «siempre»</span></div>
 </div>
 <div class="sx" style="padding:12px 18px 4px;display:flex;align-items:center"><span class="gt" style="flex:1">Falló · lo demás sí quedó</span><button class="btn o sm"><i:refresh:13>Reintentar lo que falló</button></div>
 <<f>>
 <div class="sx" style="padding:14px 18px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;align-items:center;gap:10px"><span class="gt" style="flex:1">Deshacer lo creado en esta traída</span><span class="b ok"><i:check:13>Se puede: nada se usó todavía</span><button class="btn r sm" onClick="{{md.si.ir}}"><i:deshacer:13>Deshacer…</button></div>
  <div style="display:flex;gap:10px">
   <div class="pn" style="flex:1"><span class="mini">Se deshace</span><ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.6"><<si>></ul></div>
   <div class="pn" style="flex:1"><span class="mini">No se deshace</span><ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.6"><<no>></ul></div>
  </div>
 </div>
 <div class="sx" style="padding:14px 18px 18px;display:flex;align-items:center;gap:14px">
  <span class="ico ne" style="width:40px;height:40px;border-radius:12px"><i:pon:19></span>
  <div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center"><span class="gt">Siguiente paso · opcional</span><span class="b ne"><i:reloj:13>Próximamente</span></div><b style="font-size:14.5px;display:block;margin-top:3px">Etapa 2: ONU y servicios</b><div class="m2">Emparejar las 1,284 ONU de SmartOLT con los servicios de Argos por serie. Es aparte y no cambia lo de hoy.</div></div>
  <button class="btn o" disabled style="opacity:.55">Aún no disponible</button>
 </div>
</div>''', f=fal, si=''.join(f'<li>{x}</li>' for x in DESH_SI), no=''.join(f'<li>{x}</li>' for x in DESH_NO))
res_curso = T('''<div style="display:{{r.curso.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:40px;text-align:center">
 <span class="ico ne" style="width:64px;height:64px;border-radius:20px"><i:traer:30></span>
 <b style="font-size:18px">Trayendo la configuración…</b>
 <div style="width:420px"><div class="bar3" style="height:8px"><i class="ok" style="flex:62"></i><i class="ne" style="flex:38;background:transparent"></i></div><div class="m2" style="margin-top:6px">12 de 20 · creando los puertos de OLT-SUR-04</div></div>
 <div class="m2" style="max-width:440px;font-size:13px;line-height:1.5">Puedes cerrar esta pantalla: sigue en segundo plano y te avisamos al terminar.</div>
</div>''')
res_desh = T('''<div style="display:{{r.desh.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
 <span class="ico ne" style="width:64px;height:64px;border-radius:20px"><i:deshacer:30></span>
 <b style="font-size:18px">Traída deshecha</b>
 <div class="m2" style="max-width:480px;font-size:13.5px;line-height:1.5">Se quitaron 9 elementos creados y se soltaron 9 ligaduras. Argos quedó como antes de traer; la auditoría guarda las dos cosas. Puedes volver a traer cuando quieras.</div>
 <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o">Volver a la cuenta</button><button class="btn p"><i:traer:15>Traer otra vez</button></div>
</div>''')
modal = T('''<div style="display:{{md.si.b}}"><div class="velo2"></div><div class="md" role="dialog" aria-label="Deshacer la traída">
 <div class="mh"><span class="ico er" style="width:36px;height:36px;border-radius:11px"><i:deshacer:18></span><div><b style="font-size:16.5px">¿Deshacer lo creado en esta traída?</b><div class="m2">Traída de hoy 09:20 · Ana Castillo</div></div></div>
 <div class="mb">
  <div class="res2"><span>Se quitan</span><b>9 creados</b><span>Se sueltan</span><b>9 ligaduras</b><span>En routers</span><b>nada que quitar</b><span>Empresa</span><b>Redes del Valle</b></div>
  <div class="m2" style="font-size:13px">Argos vuelve a como estaba antes de traer. Si algo se empieza a usar mientras tanto, se queda y te lo decimos.</div>
 </div>
 <div class="mf"><button class="btn g" onClick="{{md.no.ir}}">Volver</button><span style="flex:1"></span><button class="btn rr"><i:deshacer:15>Deshacer 18 cambios</button></div>
</div></div>''')
cont5 = T('<section class="isla pan" style="flex:1;min-width:0;position:relative"><<h>><<a>><<b>><<d>><<p>><<m>></section>', h=cab('5 · Resultado', 'Hoy 09:20 · Ana Castillo · queda en la auditoría'), a=res_fin, b=res_curso, d=res_desh, m=modal,
          p=pie('<i:info:13> Puedes repetirlo cuando quieras desde la cuenta: lo ya traído no se duplica.', '<span style="display:{{r.fin.i}}"><button class="btn p">Listo</button></span>'))
nota5 = nota_estados('Paso 5', 'r', [('fin', 'Con fallos'), ('curso', 'En curso'), ('desh', 'Deshecha')], 'left:126px;top:478px;bottom:auto;width:244px')
nota5b = nota_estados('Deshacer', 'md', [('no', 'Cerrado'), ('si', 'Confirmar (nivel 1)')], 'left:126px;top:592px;bottom:auto;width:244px')
pbuild('PlanSmartoltImportarResultado.dc.html', 'SmartOLT: traer configuración v2 · 5 Resultado: hecho, falló, omitido; deshacer lo creado (qué sí y qué no) y etapa 2 como siguiente paso',
       wizard(5, cont5, nota5 + nota5b, lectura=False), tlogic({'r': (['fin', 'curso', 'desh'], 'fin'), 'md': (['no', 'si'], 'no')}, None, "out.r.fin.i = (st.r || 'fin') === 'fin' ? 'inline-flex' : 'none';"), 900, CSS_ALL)

# =====================================================================================
# 0 · Por dónde se entra: la cuenta de SmartOLT (aviso, a medias, traídas) y Red › OLT vacía
# =====================================================================================
CO = 'minmax(0,1.1fr) minmax(0,1.3fr) 110px'
olts_cuenta = T('<div class="lh" style="grid-template-columns:<<c>>"><span>OLT en SmartOLT</span><span>OLT en Argos</span><span>Perfiles</span></div>', c=CO) + ''.join(
    T('<div class="lr" style="grid-template-columns:<<c>>"><div><b><<a>></b><div class="m2"><<h>></div></div><div><<b>></div><span class="m2"><<p>></span></div>', c=CO, a=a, h=h, b=b, p=p) for a, h, b, p in [
        ('OLT-CENTRO-01', 'Huawei MA5800-X7', sel2('OLT Centro', '', 'olt'), '4 planes'), ('OLT-NORTE-02', 'ZTE C320', sel2('Sin ligar', 'fal', 'alerta'), '—'),
        ('OLT-SUR-04', 'Huawei MA5683T', sel2('Sin ligar', 'fal', 'alerta'), '—'), ('OLT-PLAYA-05', 'ZTE C600 · suscripción vencida', sel2('Sin ligar', 'fal', 'alerta'), '—')])
aviso_nuevo = alerta('cy', 'traer', '2 OLT nuevas, 1 sin ligar, 8 puertos y 2 zonas de esta cuenta no están en Argos.', 'Tráelos con lo recomendado en dos clics, o revisa uno por uno. Nada se borra.',
                     '<button class="btn p sm" style="flex:0 0 auto"><i:traer:14>Traer configuración</button>')
aviso_medias = alerta('wa', 'guardar', 'Tienes una traída a medias.', 'Guardada ayer 17:40 por Ana Castillo · iba en «Planes». Al retomar se lee SmartOLT otra vez y tus elecciones se conservan.',
                      '<div style="display:flex;gap:6px;flex:0 0 auto"><button class="btn g sm">Descartar…</button><button class="btn p sm"><i:refresh:14>Retomar</button></div>')
CT = '150px minmax(0,1fr) 150px minmax(0,1.2fr)'
traidas = T('''<div class="sx" style="padding:14px 18px 8px;display:flex;align-items:center"><span class="gt" style="flex:1">Traídas</span><button class="lnk"><i:ojo2:13> Omitidos siempre (2) · volver a sugerir</button></div>
<div class="lh" style="grid-template-columns:<<c>>"><span>Cuándo</span><span>Qué</span><span>Estado</span><span>Deshacer</span></div>
<div class="lr" style="grid-template-columns:<<c>>"><div><b>Hoy 09:20</b><div class="m2">Ana Castillo</div></div><span>9 creados · 9 ligados · 5 omitidos</span><span><<e1>></span><div style="display:flex;gap:8px;align-items:center"><button class="btn o sm"><i:deshacer:13>Deshacer…</button><span class="m2">nada se usó todavía</span></div></div>
<div class="lr" style="grid-template-columns:<<c>>"><div><b>12 nov 15:02</b><div class="m2">Luis Pérez</div></div><span>4 creados · 2 ligados</span><span><<e2>></span><span class="m2"><i:candado:13> Ya no: «Fibra 25» tiene 38 servicios. Lo demás quedó ligado.</span></div>''',
            c=CT, e1=chip('wa', 'alerta', '2 fallaron'), e2=chip('ok', 'check', 'Completa'))
ent_cuenta = T('''<div style="display:flex;flex-direction:column;gap:10px;flex:1;min-height:0">
<<h>>
<section class="isla pan" style="flex:1">
 <div class="ph2"><span class="ico ne"><i:olt:19></span><div style="flex:1"><b style="font-size:17px">Principal</b><div class="m2 mono">redesdelvalle.smartolt.com · compartida</div></div><<chp>><button class="btn o sm"><i:refresh:13>Probar conexión</button></div>
 <div style="padding:14px 18px 0;display:{{e.nuevo.v}};flex-direction:column"><<an>></div>
 <div style="padding:14px 18px 0;display:{{e.medias.v}};flex-direction:column"><<am>></div>
 <div class="sc" style="flex:1;margin-top:14px">
  <<o>>
  <div style="display:{{e.hecha.b}}"><<t>></div>
 </div>
</section></div>''', h=head('Integraciones › SmartOLT', 'Cuenta Principal · Redes del Valle', TEMA_HINT, 'Ayuda: SmartOLT'), chp=chip('ok', 'check', 'Probada hoy 08:40'),
                 an=aviso_nuevo, am=aviso_medias, o=olts_cuenta, t=traidas)
pbuild('PlanSmartoltImportarEntrada.dc.html', 'SmartOLT: traer configuración v2 · se entra desde la cuenta: aviso, traída a medias (retomar) y traídas hechas (deshacer, omitidos siempre)',
       shell2('aj', ['Ajustes', 'Integraciones', 'SmartOLT', 'Principal'], ent_cuenta, nota_estados('Cuenta', 'e', [('nuevo', 'Hay algo nuevo'), ('medias', 'A medias'), ('hecha', 'Con traídas')], 'left:126px;top:640px;bottom:auto;width:244px')),
       tlogic({'e': (['nuevo', 'medias', 'hecha'], 'nuevo')}), 900, CSS_ALL)
ent_red = T('''<div style="display:flex;flex-direction:column;gap:10px;flex:1;min-height:0">
<<h>>
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>><span style="flex:1"></span><button class="btn o sm"><i:mas1:13>Agregar OLT</button></div>
 <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px;text-align:center">
  <span class="ico ne" style="width:64px;height:64px;border-radius:20px"><i:olt:30></span>
  <b style="font-size:18px">Todavía no hay OLT en Argos</b>
  <div class="m2" style="max-width:460px;font-size:13.5px;line-height:1.5">Tu cuenta de SmartOLT «Principal» tiene 4 OLT con 16 puertos PON. Tráelas con sus puertos, VLAN, zonas y velocidades.</div>
  <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o"><i:mas1:15>Agregar a mano</button><button class="btn p" style="padding:11px 22px"><i:traer:16>Traer de SmartOLT</button></div>
  <div class="m2" style="margin-top:4px">Sin cuenta de SmartOLT, este botón no aparece.</div>
 </div>
</section></div>''', h=head('Red de acceso', 'OLT, puertos PON, VLAN y servidores PPPoE de Redes del Valle', TEMA_HINT, 'Ayuda: red de acceso'),
              seg=seg('ra', [('olt', 'OLT', 'olt', 0), ('vlan', 'VLAN', 'vlan'), ('srv', 'Servidores PPPoE', 'serv')]))
pbuild('PlanSmartoltImportarEntradaRed.dc.html', 'SmartOLT: traer configuración v2 · se entra desde Red › Red de acceso › OLT vacía',
       shell2('red', ['Red', 'Red de acceso', 'OLT'], ent_red), tlogic({'ra': (['olt', 'vlan', 'srv'], 'olt')}), 900, CSS_ALL)

# =====================================================================================
# Teléfono: un paso por pantalla completa, acción fija abajo
# =====================================================================================


def mcat(ico, n, t, a, b, d, na, f):
    return T('<div class="ml"><div style="display:flex;align-items:center;gap:10px"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><b style="flex:1;font-size:14.5px"><<n>> <span class="m2" style="font-weight:500">· <<t>></span></b><i:der:16:#94A3B8></div><<bar>><span class="m2" style="font-size:12.5px"><<f>></span></div>',
             i=ico, n=n, t=t, bar=barra(t, a, b, d, na), f=f)


m1 = T('''<div style="display:{{p.1.v}};flex-direction:column">
 <div style="padding:4px 14px 10px"><div class="m2" style="font-size:12.5px">Solo lectura. Leído hoy 09:12 · <<emp>></div></div>
 <div style="padding:0 14px 8px"><<ley>></div>
 <<c>>
 <div class="m2" style="padding:12px 14px;font-size:12.5px">Solo en Argos: OLT Escuintla y El Tejar (no se tocan). 1,284 ONU: etapa 2.</div>
</div>''', emp=EMPRESA, ley=LEYENDA, c=''.join(mcat(i, n, t, a, b, d, na, f) for _, i, n, t, a, b, d, na, f, _r in CATS))


def mfila(on, a, b, est, acc, dis=False, extra=''):
    return T('<div class="ml" style="flex-direction:row;gap:10px;align-items:flex-start"><<k>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b><<a>></b><<e>></div><span class="m2"><<b>></span><<ac>><<x>></div></div>',
             k=ck(on, dis), a=a, b=b, e=c(est), ac=acc, x=extra)


m2 = T('''<div style="display:{{p.2.v}};flex-direction:column">
 <div style="padding:4px 14px 10px"><div class="segb" style="display:flex;width:100%"><button class="ts on" style="flex:1;justify-content:center">OLT <span class="c">3</span></button><button class="ts" style="flex:1;justify-content:center">Puertos</button><button class="ts" style="flex:1;justify-content:center">VLAN <span class="c rj">1</span></button><button class="ts" style="flex:1;justify-content:center">Zonas</button></div></div>
 <<r1>><<r2>><<r3>><<r4>>
 <div class="m2" style="padding:12px 14px;font-size:12.5px">Lo nuevo se crea en Redes del Valle. «⋯» en cada fila: omitir esta vez u omitir siempre.</div>
</div>''', r1=mfila(True, 'OLT-CENTRO-01', 'Ya ligada a OLT Centro', YA, '', True), r2=mfila(True, 'OLT-NORTE-02', 'Modelo C320 en SmartOLT · C300 en Argos', DIST, sgm('ligar') + sel2('OLT Norte', '', 'olt')),
        r3=mfila(True, 'OLT-SUR-04', 'Huawei MA5683T', NUEVA, sgm('crear', ('crear', 'omitir'))), r4=mfila(False, 'OLT-PLAYA-05', 'Suscripción vencida en SmartOLT', NUEVA, sgm('omitir', ('crear', 'omitir'))))


def memp(perf, conf, cn, plan, precio):
    return T('<div class="ml"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1"><<p>></b><<cf>></div><span class="m2" style="font-size:12px"><<cn>></span><div style="display:flex;gap:8px;align-items:center"><span style="flex:1;min-width:0"><<pl>></span><b class="num"><<$>></b></div></div>',
             p=perf, cf=c(conf), cn=cn, pl=plan).replace('<<$>>', precio)


m3 = T('''<div style="display:{{p.3.v}};flex-direction:column">
 <<a>><<b>><<cc>>
 <div class="ml"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1">300M · 100M-UP</b><<sp>></div><span class="m2" style="font-size:12px">Ningún plan con 300 Mbps</span>
  <div><div class="lb">Precio del plan nuevo «Fibra 300»<span class=req>*</span></div><div style="display:flex;gap:8px;align-items:center"><span class="prc vacio">Q 0.00</span><span class="sug"><i:rayo:12>Usar Q 450.00</span></div><div class="m2" style="font-size:12px;margin-top:4px">Como Fibra 100 (Q 300) y Empresarial 200 (Q 650).</div></div>
  <button class="lnk" style="align-self:flex-start">Dejar sin plan</button></div>
</div>''', a=memp('10M · 5M', EXACTO, 'Misma velocidad', sel2('Fibra 10', '', 'vel'), 'Q 150'), b=memp('100M · 50M-UP', PARECIDO, '102.5 Mbps en SmartOLT · 100 en Argos', sel2('Fibra 100', '', 'vel'), 'Q 300'),
         cc=memp('50M · 25M-UP', EXACTO, 'Misma velocidad', sel2('Fibra 50', '', 'vel'), 'Q 250'), sp=c(SINPAR))


def mres(cls, ico, tit, n, items):
    return T('<div class="ml"><div style="display:flex;align-items:center;gap:8px"><span class="b <<c>>"><i:<<i>>:13><<t>></span><span style="flex:1"></span><b class="num" style="font-size:18px"><<n>></b></div><<r>></div>',
             c=cls, i=ico, t=tit, n=n, r=''.join(T('<div style="font-size:13px"><b><<a>></b> <span class="m2"><<b>></span></div>', a=a, b=b) for _, a, b in items[:3]))


m4 = T('''<div style="display:{{p.4.v}};flex-direction:column">
 <div style="padding:4px 14px 10px"><<rap>></div>
 <div style="padding:0 14px 10px"><div class="segb" style="display:flex;width:100%"><button class="ts on" style="flex:1;justify-content:center">Qué cambia</button><button class="ts" style="flex:1;justify-content:center">Cada OLT</button></div></div>
 <<a>><<b>><<cc>>
 <div class="ml"><b>Te falta decidir · opcional</b><span class="m2" style="font-size:12.5px">Plan para 300/100 · VLAN 121 y 130 (apagadas)</span><button class="lnk" style="align-self:flex-start">Decidir ahora</button></div>
 <div style="padding:12px 14px"><<al>></div>
</div>''', rap=alerta('cy', 'rayo', 'Usaste lo recomendado.', 'Cambia aquí lo que quieras.'), a=mres('cy', 'mas1', 'Se crea', '11', R_CREAR), b=mres('ok', 'link', 'Se liga', '9', R_LIGAR), cc=mres('ne', 'x', 'Se omite', '5', R_OMIT),
         al=alerta('ok', 'escudo', 'Nada se borra.', 'No se escribe en ningún router.'))
m5 = T('''<div style="display:{{p.5.v}};flex-direction:column">
 <div style="padding:4px 14px 10px;display:flex;gap:8px"><div class="pn" style="flex:1;padding:10px 12px"><span class="m2">Hecho</span><b class="num" style="font-size:20px">18</b></div><div class="pn" style="flex:1;padding:10px 12px"><span class="m2" style="color:#B91C1C">Falló</span><b class="num" style="font-size:20px">2</b></div><div class="pn" style="flex:1;padding:10px 12px"><span class="m2">Omitido</span><b class="num" style="font-size:20px">5</b></div></div>
 <div class="ml"><b>Zona Parramos</b><span class="m2">Ya existe con ese nombre (409).</span><button class="lnk" style="align-self:flex-start">Cambiar nombre</button></div>
 <div class="ml"><b>Puerto 1/4 de OLT Norte</b><span class="m2">Argos no respondió a tiempo.</span></div>
 <div class="ml"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1">Deshacer lo creado</b><span class="b ok"><i:check:13>Se puede</span></div><span class="m2" style="font-size:12.5px">Nada se usó todavía. Se quita lo creado y se sueltan las ligaduras; lo usado y la auditoría se quedan.</span><button class="btn r sm" style="align-self:flex-start"><i:deshacer:13>Deshacer…</button></div>
 <div class="ml"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1">Etapa 2: ONU y servicios</b><span class="b ne"><i:reloj:13>Próximamente</span></div><span class="m2" style="font-size:12.5px">Emparejar las 1,284 ONU con sus servicios. Opcional y aparte.</span></div>
</div>''')
MSUB = {'1': 'Paso 1 de 5 · Comparar', '2': 'Paso 2 de 5 · Red', '3': 'Paso 3 de 5 · Planes', '4': 'Paso 4 de 5 · Revisar', '5': 'Paso 5 de 5 · Resultado'}
mtopx = T('''<div style="flex:0 0 auto"><<t>><div style="padding:0 14px 10px"><div class="prog5"><i class="{{pr.1}}"></i><i class="{{pr.2}}"></i><i class="{{pr.3}}"></i><i class="{{pr.4}}"></i><i class="{{pr.5}}"></i></div></div></div>''',
          t=mtop('Traer de SmartOLT', '{{msub}}', LUNA))
mbar = T('''<div class="mbar" style="display:{{p.1.v}}"><button class="btn p"><i:rayo:15>Usar lo recomendado</button><button class="btn o">Revisar uno por uno</button></div>
<div class="mbar" style="display:{{p.2.v}}"><div class="fila"><button class="btn o" style="flex:0 0 auto" aria-label="Atrás"><i:izq:15></button><button class="btn p" style="flex:1">Planes<i:der:15></button></div></div>
<div class="mbar" style="display:{{p.3.v}}"><div class="fila"><button class="btn o" style="flex:0 0 auto" aria-label="Atrás"><i:izq:15></button><button class="btn p" style="flex:1">Revisar<i:der:15></button></div></div>
<div class="mbar" style="display:{{p.4.v}}"><button class="btn p"><i:traer:15>Traer 20 cambios</button><button class="btn g"><i:guardar:15>Guardar y salir</button></div>
<div class="mbar" style="display:{{p.5.v}}"><div class="fila"><button class="btn o" style="flex:1"><i:refresh:15>Reintentar 2</button><button class="btn p" style="flex:1">Listo</button></div></div>''')
LOGM = ("const p = Number(st.p || 1); out.msub = " + JS(MSUB) + "[String(p)]; out.pr = {};"
        " [1,2,3,4,5].forEach((k) => { out.pr[k] = k < p ? 'ok' : (k === p ? 'on' : ''); });")
mcuerpo = T('<div style="height:100%;display:flex;flex-direction:column;position:relative"><<t>><div class="sc" style="flex:1;display:flex;flex-direction:column;border-top:1px solid #E7EAEE"><<c>></div><<b>></div>',
            t=mtopx, c=m1 + m2 + m3 + m4 + m5, b=mbar)
pmbuild('PlanSmartoltImportarMovil.dc.html', 'SmartOLT: traer configuración v2 · teléfono (un paso por pantalla, acción fija abajo)', mcuerpo,
        tlogic({'p': (['1', '2', '3', '4', '5'], '1')}, None, LOGM), CSS_ALL)
print('listo')
