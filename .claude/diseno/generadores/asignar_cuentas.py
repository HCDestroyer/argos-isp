# Asignar cuentas de ingreso · PROPUESTA (pendiente de aprobación del PM, 16 dic 2026). Nada de esto es regla todavía.
# Pedido del PM: hoy los planes, los conceptos de cargo y los adicionales van a cuentas de ingreso fijas
# (`cuentaIngresoDeLinea` en apps/api/app/billing/facturas.ts: servicio → 4.1.01, mora → 4.1.02, lo demás → 4.1.03;
# el concepto de cargo ya guarda `cuenta_codigo`, los adicionales y los planes no). El PM quiere decir «la instalación
# va a esta cuenta, el IPTV a esta otra». Las subcuentas de ingreso ya se crean en Libro › Plan de cuentas (B7, 1.41.0).
#
#   CuentasIngreso              Ajustes › Facturación y cobro › «Cuentas de ingreso» (escritorio 1280):
#                               pestañas La de siempre · Planes · Conceptos de cargo · Adicionales, buscador, cambiar una
#                               cuenta (ventana corta), crear la subcuenta ahí mismo, varios planes a la vez (isla), lo fijo
#                               del sistema con candado y el aviso de que lo ya facturado no cambia.
#   CuentasIngresoFormularios   el campo «Cuenta de ingreso» con «Usar la de siempre» marcado de fábrica en el formulario
#                               del plan (uno o dos componentes), del concepto de cargo y del adicional; solo lectura y
#                               concepto que no se factura (4.3.01, B11).
#   CuentasIngresoMovil         teléfono (390): lista por pestañas, cambiar a pantalla completa, guardado, formulario del plan.
#
# Estados (render.js): {"tema":"osc"} oscuro, {"notas":"no"} oculta las cajas de anotación y de preguntas,
# {"e":"ok|vacio|error|cargando"}, {"pm":"todo|lectura"}; CuentasIngreso además {"t":"siempre|planes|conceptos|adicionales"}
# y {"m":"no|cambiar|crear|defecto|e422|sel|guardado|conflicto"}; CuentasIngresoFormularios {"f":"plan|mixto|concepto|
# adicional|nofact|lectura"}; CuentasIngresoMovil {"p":"lista|planes|cambiar|crear|hecho|form|vacio|error|cargando"}.
# La marca violeta «◆» = API que falta (lista completa en decisiones-pm.md, «Asignar cuentas de ingreso»).
# Uso: python3 asignar_cuentas.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 asignar_cuentas.py
import os
import json
_GEN = os.path.dirname(os.path.abspath(__file__))
# lo común de conta_b5b10.py (marco de Finanzas y Ajustes, isla, ventanas, estados, notas y preguntas para el PM) hasta
# antes de su primer tablero; conta_b5b10 a su vez carga lo de pendientes_1203.py en una carpeta temporal.
exec(open(os.path.join(_GEN, 'conta_b5b10.py')).read().split('# B5 · ANULAR DEPÓSITO')[0])

for _k, _v in {
    'billete': '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
    'rama': '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10M8 12h8"/>',
}.items():
    ic.setdefault(_k, _v)

EMP = 'Redes del Valle'

CSS_C = CSS_B + '''
.cta{display:flex;flex-direction:column;gap:1px;min-width:0}
.cta .cn{display:flex;gap:8px;align-items:center;min-width:0;font-weight:600}
.cta .cn .mnum{font-weight:700;color:#3730A3}
.cta.sie .cn .mnum{color:#64748B}
.cta.sie .cn{font-weight:500;color:#475569}
.osc .cta .cn .mnum{color:#A5B4FC}.osc .cta.sie .cn .mnum,.osc .cta.sie .cn{color:#94A3B8}
.sie2{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#475569;background:#F1F5F9;border-radius:999px;padding:1px 8px;white-space:nowrap}
.pro{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#3730A3;background:#EEF2FF;border-radius:999px;padding:1px 8px;white-space:nowrap}
.osc .sie2{background:#1E2638;color:#CBD5E1}.osc .pro{background:rgba(129,140,248,.18);color:#C7D2FE}
.fij{color:#64748B}.fij b{color:#334155}.osc .fij b{color:#CBD5E1}
.cbx{border:1px solid #CBD5E1;border-radius:12px;background:#fff;box-shadow:0 12px 28px -8px rgba(15,23,42,.18);overflow:hidden}
.cbx .cbs{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #EEF0F5;font-size:14px;color:#0F172A}
.cbx .cbh{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:8px 12px 2px}
.cbo{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 12px;font-size:13px;cursor:pointer}
.cbo.on{background:#EEF2FF;box-shadow:inset 3px 0 0 #4F46E5}
.cbo .mnum{color:#475569}
.cbn{display:flex;gap:10px;align-items:center;padding:10px 12px;border-top:1px solid #EEF0F5;font-size:13px;font-weight:600;color:#4338CA}
.osc .cbx{background:#0F1524;border-color:#2A3550}.osc .cbx .cbs,.osc .cbn{border-color:#222A40;color:#E2E8F0}.osc .cbn{color:#A5B4FC}
.osc .cbo.on{background:rgba(129,140,248,.16)}.osc .cbo .mnum{color:#94A3B8}
.opt{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;border:1.5px solid #E2E8F0;background:#fff;cursor:pointer}
.opt .rd{width:18px;height:18px;border-radius:999px;border:2px solid #CBD5E1;flex:0 0 auto;margin-top:2px;box-sizing:border-box}
.opt.on{border-color:#4F46E5;background:#F5F7FF}.opt.on .rd{border:6px solid #4F46E5}
.opt b{display:block;font-size:14px}.opt small{display:block;font-size:12px;color:#64748B;line-height:1.4;margin-top:2px}
.opt.dis{opacity:.6;cursor:default}
.osc .opt{background:#0F1524;border-color:#2A3350}.osc .opt.on{background:#1E2440;border-color:#818CF8}.osc .opt.on .rd{border-color:#818CF8}.osc .opt small{color:#94A3B8}
.nueva{border:1.5px dashed #A5B4FC;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px;background:#F8F9FF}
.osc .nueva{background:#121a33;border-color:#3B4470}
.sec2{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;padding:4px 0 0}
.osc .sec2{color:#94A3B8}
.fsec{border-top:1px solid #F1F5F9;padding:16px 22px;display:grid;grid-template-columns:220px minmax(0,1fr);gap:22px}
.fsec:first-child{border-top:0}.fsec.dest{background:#FAFBFF}.osc .fsec.dest{background:#101729}.osc .fsec{border-color:#1A2235}
.fsec .ft{display:flex;flex-direction:column;gap:4px}.fsec .ft b{font-size:15px}
.kvr{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:6px 0;border-bottom:1px solid #F1F5F9}.osc .kvr{border-color:#1A2235}
.kvr span:first-child{color:#64748B}
.tg2{width:38px;height:22px;border-radius:999px;background:#4F46E5;position:relative;flex:0 0 auto}.tg2::after{content:"";position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:999px;background:#fff}
.ni{display:flex;align-items:center;gap:10px;padding:0 10px;height:32px;border-radius:9px;font-size:13px;color:#334155;white-space:nowrap}
.ni svg{color:#64748B;flex:0 0 auto}.ni.on{background:#EEF2FF;color:#3730A3;font-weight:600}.ni.on svg{color:#4F46E5}
.ng{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:12px 10px 4px}
.osc .ni{color:#CBD5E1}.osc .ni svg{color:#94A3B8}.osc .ni.on{background:rgba(129,140,248,.16);color:#C7D2FE}.osc .ni.on svg{color:#A5B4FC}.osc .ng{color:#94A3B8}
.junto{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#0369A1;background:#E0F2FE;border-radius:999px;padding:1px 7px;white-space:nowrap}
.osc .junto{background:#14304A;color:#7DD3FC}
.tg2.off{background:#CBD5E1}.tg2.off::after{right:auto;left:3px}
.osc .tg2.off{background:#334155}
'''


def tablero_c(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_C, movil=movil)


# =====================================================================================
# Datos de ejemplo (cuentas reales del plan de Guatemala; las 4.1.07+ son subcuentas de la empresa creadas con B7)
# =====================================================================================
C_INT = ('4.1.01', 'Ingresos por servicios de internet')
C_MORA = ('4.1.02', 'Recargos por mora')
C_OTROS = ('4.1.03', 'Otros ingresos')
C_INST = ('4.1.07', 'Ingresos por instalación')
C_TV = ('4.1.08', 'Ingresos por streaming y TV')
C_DED = ('4.1.09', 'Enlaces dedicados')
OPCIONES = [('Del plan de cuentas', [C_INT, C_OTROS]), (f'De {EMP}', [C_INST, C_TV, C_DED])]


def cuenta(c, siempre=False, extra=''):
    """Celda de cuenta: la de siempre en gris con su etiqueta; una propia en índigo."""
    et = '<span class="sie2">La de siempre</span>' if siempre else '<span class="pro">Propia</span>'
    return T('<div class="cta <<s>>"><div class="cn"><span class="mnum"><<c>></span><span class="el"><<n>></span></div><div style="display:flex;gap:6px;align-items:center;min-width:0"><<e>><<x>></div></div>',
             s='sie' if siempre else '', c=c[0], n=c[1], e=et, x=(f'<span class="m2 el">{extra}</span>' if extra else ''))


def btn_cambiar(txt='Cambiar'):
    return T('<button class="btn o sm" style="visibility:{{pmV}};justify-self:end"><i:editar:13><<t>></button>', t=txt)


def opt(on, tit, sub, dis=False):
    return T('<div class="opt <<o>> <<d>>"><span class="rd"></span><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small></div></div>',
             o='on' if on else '', d='dis' if dis else '', t=tit, s=sub)


def combo(sel=None, busca='~Buscar por código o nombre…', crear=True, filtro=None):
    """Lista de cuentas con buscador: solo ingresos de operación activos de la empresa (la regla de la API ◆)."""
    ph = busca.startswith('~')
    h = T('<div class="cbs"><i:bus:15:#94A3B8><span style="<<c>>"><<b>></span></div>', b=busca.lstrip('~'), c='color:#94A3B8' if ph else '')
    for g, cs in OPCIONES:
        cs = [x for x in cs if not filtro or filtro.lower() in x[1].lower()]
        if not cs:
            continue
        h += f'<div class="cbh">{g}</div>'
        for x in cs:
            h += T('<div class="cbo <<o>>"><span class="mnum"><<c>></span><span class="el"><<n>></span><<k>></div>', o='on' if sel and x[0] == sel[0] else '',
                   c=x[0], n=x[1], k=(T('<i:check:15:#4F46E5>') if sel and x[0] == sel[0] else ''))
    if crear:
        h += T('<div class="cbn" style="display:{{crearB}}"><i:mas1:15>Crear una subcuenta en 4.1 · Ingresos de operación</div>')
    return '<div class="cbx">' + h + '</div>'


def lado_info():
    return res2([('Desde', 'La próxima factura que se emita'), ('Lo ya facturado', 'No cambia'), ('Empresa', f'Solo {EMP}')])


# =====================================================================================
# Ajustes: isla de navegación con el catálogo de hoy (configuracionSecciones.ts) más la entrada nueva
# =====================================================================================
GRUPOS = [
    ('Empresa y fiscal', [('edif', 'Empresas')]),
    ('Facturación y cobro', [('fac', 'Plantillas de facturación'), ('codigo', 'Plantillas de documentos'), ('doc', 'Conceptos y adicionales'),
                             ('arbol', 'Cuentas de ingreso'), ('caja', 'Cajas y efectivo'), ('calc', 'Reglas de cobro y libro'), ('banco', 'Bancos'),
                             ('tarjeta', 'Proveedores de cobro')]),
    ('Clientes y portal', [('cli', 'Campos personalizados'), ('personas', 'Portal del cliente')]),
    ('Red y equipos', [('corte', 'Corte, caídas y retiro'), ('inv', 'Inventario')]),
    ('Comunicación e integraciones', [('not', 'Avisos'), ('plug', 'Integraciones')]),
    ('Usuarios y seguridad', [('user', 'Usuarios'), ('shield', 'Roles y permisos'), ('llave', 'Tokens de API')]),
]


def aj_nav(activa):
    h = ''
    for g, its in GRUPOS:
        h += f'<div class="ng">{g}</div>' + ''.join(
            T('<span class="ni <<o>>"><i:<<i>>:16><span class="el" style="flex:1"><<t>></span><<n>></span>', o='on' if t == activa else '', i=i, t=t,
              n=('<span class="junto">Nuevo</span>' if t == 'Cuentas de ingreso' else '')) for i, t in its)
    return T('''<aside class="isla" style="width:250px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0;overflow:hidden" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px"><i:bus:15>Buscar un ajuste…</div><div class="sc" style="flex:1"><div style="padding-bottom:12px"><<h>></div></div></aside>''', h=h)


def marco_aj(activa, migas, cuerpo, over=''):
    return shell2('aj', migas, T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<n>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px"><<c>></div></div>',
                                 n=aj_nav(activa), c=cuerpo), over)


def tabs_i(grp, items):
    return '<div class="segb" style="display:inline-flex">' + ''.join(
        T('<button class="ts {{<<g>>.<<k>>.cls}}" onClick="{{<<g>>.<<k>>.ir}}"><i:<<i>>:15><<n>><<c>></button>', g=grp, k=k, i=i, n=n,
          c=(f'<span class="c">{c}</span>' if c else '')) for k, n, i, c in items) + '</div>'


# =====================================================================================
# 1 · CUENTAS DE INGRESO (Ajustes › Facturación y cobro)
# =====================================================================================
CS = 'minmax(0,1.15fr) minmax(0,1.5fr) 110px'
SIEMPRE = [
    ('wifi', 'Mensualidad de internet', 'Planes de internet y la parte de internet de los combos', C_INT, '', 'Lo siguen 5 planes'),
    ('tv', 'Mensualidad de cable', 'Planes de cable y su parte en los combos', C_INT,
     chip('wa', 'alerta', 'Falta la cuenta del contador'), 'Hoy va con internet (P-N14)'),
    ('tv', 'Mensualidad de IPTV', 'Planes de IPTV y su parte en los combos', C_INT,
     chip('wa', 'alerta', 'Falta la cuenta del contador'), 'Hoy va con internet (P-N14)'),
    ('regalo', 'Servicios adicionales', 'IP pública, streaming, seguro de equipo… cobrados aparte', C_OTROS, '', 'Lo siguen 2 adicionales'),
    ('doc', 'Conceptos de cargo', 'Instalación, visita técnica, equipo… en cargos únicos', C_OTROS, '', 'Lo siguen 3 conceptos'),
]
FIJAS = [
    ('reloj', 'Recargo por mora', '<b class="mnum">4.1.02</b> Recargos por mora'),
    ('vel', 'Promoción de velocidad cobrada', 'La de la mensualidad de su plan'),
    ('candado', 'Cargo que no se factura (caja sin factura)', '<b class="mnum">4.3.01</b> Ingresos por recibos internos · cuenta interna'),
    ('desc', 'Descuentos y meses gratis', '<b class="mnum">5.1.01</b> Descuentos · contra la cuenta de la línea'),
    ('estrella', 'Puntos de lealtad', '<b class="mnum">4.1.05</b> y <b class="mnum">4.1.06</b> · programa de lealtad'),
]


def filas_siempre():
    h = ''
    for i, n, s, c, extra, sig in SIEMPRE:
        h += T('<div class="lr" style="grid-template-columns:<<g>>"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2 el"><<s>></span></div></div>'
               '<div style="display:flex;flex-direction:column;gap:4px;min-width:0"><div class="cta"><div class="cn"><span class="mnum"><<c>></span><span class="el"><<cn>></span></div><span class="m2"><<sig>></span></div><<x>></div><<b>></div>',
               g=CS, i=i, n=n, s=s, c=c[0], cn=c[1], sig=sig, x=(f'<div>{extra}</div>' if extra else ''), b=btn_cambiar())
    h += T('<div class="grupo" style="grid-template-columns:1fr"><b style="display:flex;gap:8px;align-items:center"><i:candado:15>Fijas del sistema <span class="m2" style="font-weight:500">· no se cambian aquí: las pide la ley o la contabilidad de Argos</span></b></div>')
    for i, n, c in FIJAS:
        h += T('<div class="lr fij" style="grid-template-columns:<<g>>;cursor:default"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="ico ne" style="width:32px;height:32px;border-radius:10px;opacity:.7"><i:<<i>>:16></span><span class="el"><<n>></span></div><span class="el"><<c>></span><span></span></div>',
               g=CS, i=i, n=n, c=c)
    return h


CP = '24px minmax(0,1fr) 118px 64px minmax(0,1.7fr) 96px'
PLANES = [
    # (id, nombre, sub, tipo chip, servicios, [(componente, cuenta, siempre, quién)])
    ('h20', 'Hogar 20 Mbps', 'Residencial · Q 175.00', ('ne', 'wifi', 'Internet'), '214', [('', C_INT, True, '')]),
    ('h50', 'Hogar 50 Mbps', 'Residencial · Q 250.00', ('ne', 'wifi', 'Internet'), '388', [('', C_INT, True, '')]),
    ('h100', 'Hogar 100 Mbps', 'Residencial · Q 350.00', ('ne', 'wifi', 'Internet'), '126', [('', C_INT, True, '')]),
    ('ded', 'Empresarial dedicado 200', 'Empresarial · Q 2,400.00', ('ne', 'wifi', 'Internet'), '12', [('', C_DED, False, 'Ana Contreras · 12 dic')]),
    ('cab', 'Cable básico', 'Residencial · Q 120.00', ('ne', 'tv', 'Cable'), '64', [('', C_INT, True, 'Falta la de cable: va con internet')]),
    ('combo', 'Combo Hogar 50 + TV', 'Residencial · Q 320.00', ('cy', 'capas', 'Internet + IPTV'), '41',
     [('Internet', C_INT, True, ''), ('IPTV', C_TV, False, 'Ana Contreras · 12 dic')]),
]


def filas_planes(sel_ids=()):
    h = ''
    for pid, n, s, tipo, nserv, comps in PLANES:
        cel = ''
        for comp, c, sie, quien in comps:
            pre = f'<span class="m2" style="min-width:56px;display:inline-block">{comp}</span>' if comp else ''
            cel += T('<div style="display:flex;gap:6px;align-items:flex-start;min-width:0"><<p>><<c>></div>', p=pre, c=cuenta(c, sie, quien))
        on = pid in sel_ids
        h += T('<div class="lr <<on>>" style="grid-template-columns:<<g>>"><span style="visibility:{{pmV}}"><<ck>></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<s>></span></div><div><<t>></div><span class="num m2"><<ns>></span><div style="display:flex;flex-direction:column;gap:6px;min-width:0"><<cel>></div><<b>></div>',
               on='on' if on else '', g=CP, ck=ck(on), n=n, s=s, t=chip(*tipo), ns=nserv, cel=cel, b=btn_cambiar())
    return h


CC = 'minmax(0,1.2fr) 150px minmax(0,1.6fr) 96px'
CONCEPTOS = [
    ('Instalación', 'Servicio · con IVA · lo usa Iris', C_INST, False, 'Ana Contreras · 12 dic', True),
    ('Visita técnica', 'Servicio · con IVA', C_OTROS, True, '', True),
    ('Equipo (router Wi-Fi)', 'Bien · con IVA', C_OTROS, True, '', True),
    ('Traslado de servicio', 'Servicio · con IVA', C_OTROS, True, '', True),
    ('Permiso de paso', 'No se factura (recibo)', ('4.3.01', 'Ingresos por recibos internos'), None, '', False),
]
CA = 'minmax(0,1.2fr) 150px minmax(0,1.6fr) 96px'
ADICIONALES = [
    ('IP pública', 'IP pública · Q 50.00', C_OTROS, True, ''),
    ('Netflix Estándar', 'Streaming · Q 95.00', C_TV, False, 'Ana Contreras · 12 dic'),
    ('Usuario de IPTV extra', 'Canales premium · Q 40.00', C_TV, False, 'Ana Contreras · 12 dic'),
    ('Seguro de equipo', 'Seguro de equipo · Q 15.00', C_OTROS, True, ''),
]


def filas_conceptos():
    h = ''
    for n, s, c, sie, quien, fact in CONCEPTOS:
        if not fact:
            cel = T('<div class="cta sie"><div class="cn"><i:candado:13><span class="mnum">4.3.01</span><span class="el">Cuenta interna, fija</span></div><span class="m2">No se factura: va a la cuenta interna (B11)</span></div>')
            b = '<span></span>'
        else:
            cel, b = cuenta(c, sie, quien), btn_cambiar()
        h += T('<div class="lr" style="grid-template-columns:<<g>>"><b class="el"><<n>></b><span class="m2"><<s>></span><<c>><<b>></div>', g=CC, n=n, s=s, c=cel, b=b)
    return h


def filas_adicionales():
    return ''.join(T('<div class="lr" style="grid-template-columns:<<g>>"><b class="el"><<n>></b><span class="m2"><<s>></span><<c>><<b>></div>', g=CA, n=n, s=s, c=cuenta(c, sie, q), b=btn_cambiar())
                   for n, s, c, sie, q in ADICIONALES)


def lista_tab(tid, cols, cab, filas, nsk=6, tool=''):
    lh = T('<div class="lh" style="grid-template-columns:<<c>>"><<h>></div>', c=cols, h=''.join(f'<span>{x}</span>' for x in cab))
    return T('''<div style="display:{{t.<<t>>.v}};flex-direction:column;flex:1;min-height:0">
 <<tool>>
 <div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0"><<lh>><div class="sc" style="flex:1"><<f>></div></div>
 <div style="display:{{e.cargando.v}};flex-direction:column;flex:1;min-height:0" aria-busy="true"><<lh>><<sk>></div>
</div>''', t=tid, tool=tool, lh=lh, f=filas, sk=sk_filas(cols, nsk))


def barra(ph, filtros, nota_txt=''):
    return T('<div style="display:{{okF}};padding:0 18px 12px;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><div class="busca" style="width:250px;height:36px"><i:bus:15><<p>></div><<f>><span style="flex:1"></span><span class="m2"><<n>></span></div>',
             p=ph, f=sgmf(0, filtros), n=nota_txt)


TAB_SIEMPRE = lista_tab('siempre', CS, ['Qué se cobra', 'Va a la cuenta', ''], filas_siempre(), 8,
                        T('<div style="display:{{okF}};padding:0 18px 12px;flex:0 0 auto"><span class="m2" style="font-size:12.5px">Lo que no tenga su propia cuenta va a la de siempre de su tipo. Si cambias la de siempre, lo siguen todos los que la usan.</span></div>'))
TAB_PLANES = lista_tab('planes', CP, ['', 'Plan', 'Tipo', 'Servicios', 'Va a la cuenta', ''], filas_planes(), 7,
                       barra('Buscar plan…', ['Todos', 'Con cuenta propia', 'La de siempre'], f'Los planes son de todas las empresas; esta cuenta es solo de {EMP}.'))
TAB_PLANES_SEL = TAB_PLANES  # la selección se dibuja con otra lista (abajo)
TAB_CONCEPTOS = lista_tab('conceptos', CC, ['Concepto', 'Cómo se cobra', 'Va a la cuenta', ''], filas_conceptos(), 5,
                          barra('Buscar concepto…', ['Todos', 'Con cuenta propia', 'La de siempre'], 'Los conceptos se crean en Conceptos y adicionales.'))
TAB_ADIC = lista_tab('adicionales', CA, ['Adicional', 'Categoría y precio', 'Va a la cuenta', ''], filas_adicionales(), 4,
                     barra('Buscar adicional…', ['Todos', 'Con cuenta propia', 'La de siempre'], 'Los incluidos en el plan y los de cortesía no se cobran: no llevan cuenta.'))

VACIO = T('''<div style="display:{{e.vacio.v}};flex-direction:column;flex:1;min-height:0"><div class="vacio2"><span class="ico ne"><i:arbol:22></span><b style="font-size:15px">{{vacT}}</b><p>{{vacX}}</p><button class="btn o sm" style="display:{{vacB}}"><i:mas1:14>{{vacBt}}</button></div></div>''')
ERROR = T('<div style="display:{{e.error.v}};flex-direction:column;padding:0 18px 16px;gap:10px"><<a>></div>',
          a=alerta('er', 'x', 'No se pudieron leer las cuentas de ingreso.', 'No se muestra ninguna cuenta hasta leerlas: así nadie cambia una cuenta sin ver la que tiene.', ACC_RETRY))

AVISO_YA = alerta('nf', 'info', 'Solo cambia lo que se facture desde ahora.',
                  'Lo ya facturado se queda en su cuenta: el libro no se edita. Una nota de crédito de una factura vieja usa la cuenta de esa factura.')

CARD = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:17px">Cuentas de ingreso</b><div class="m2">A qué cuenta del libro va lo que cobras · <<emp>></div></div><<sel>><button class="ib f" title="Ayuda: cuentas de ingreso" aria-label="Ayuda" style="width:36px;height:36px;border-radius:999px"><i:ayuda:17></button></div>
 <div style="padding:12px 18px 10px;display:flex;flex-direction:column;gap:10px;flex:0 0 auto"><<ya>>
  <div style="display:flex;gap:10px;align-items:center"><<tb>><span style="flex:1"></span><button class="lnk"><i:arbol:14> Ver el plan de cuentas</button></div></div>
 <<lec>>
 <<err>>
 <<vac>>
 <<s>><<p>><<c>><<a>>
</section>''', emp=EMP, sel=SEL_EMP, ya=AVISO_YA,
         tb=tabs_i('t', [('siempre', 'La de siempre', 'fabrica', ''), ('planes', 'Planes', 'wifi', '2'), ('conceptos', 'Conceptos de cargo', 'doc', '1'), ('adicionales', 'Adicionales', 'regalo', '2')]),
         lec=lectura('Cambiar a qué cuenta va lo que se cobra necesita «Asignar cuentas de ingreso» (libro.asignar_cuentas). Lo tienen admin y contabilidad.'),
         err=ERROR, vac=VACIO, s=TAB_SIEMPRE, p=TAB_PLANES, c=TAB_CONCEPTOS, a=TAB_ADIC)

# ---- ventanas
PIE_G = '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button>'
m_cambiar = modal('m', 'cambiar', 'nf', 'arbol', '¿A qué cuenta va «Hogar 50 Mbps»?',
                  T('<span class="m2" style="font-size:12.5px">Internet · 388 servicios · en <<e>></span>', e=EMP)
                  + opt(False, 'Usar la de siempre', '4.1.01 Ingresos por servicios de internet. Si alguien cambia la de siempre, este plan la sigue.')
                  + opt(True, 'Otra cuenta', 'Solo para este plan, en esta empresa.')
                  + combo(C_DED) + lado_info(),
                  PIE_G, 560)
m_crear = modal('m', 'crear', 'nf', 'arbol', '¿A qué cuenta va «Hogar 50 Mbps»?',
                opt(False, 'Usar la de siempre', '4.1.01 Ingresos por servicios de internet.')
                + opt(True, 'Otra cuenta', 'Solo para este plan, en esta empresa.')
                + T('<div class="cbx"><div class="cbs"><i:bus:15:#94A3B8>Internet residencial</div><div class="m2" style="padding:10px 12px">No hay una cuenta de ingreso con ese nombre.</div></div>')
                + T('''<div class="nueva"><b style="display:flex;gap:8px;align-items:center"><i:mas1:15>Nueva subcuenta</b>
<<g>><<n>><span class="m2" style="font-size:12.5px">Se crea como <b class="mnum">4.1.10</b> (el siguiente número libre) y solo la ve <<e>>. Queda en el plan de cuentas como cualquier subcuenta.</span></div>''',
                    g=campo2('Grupo', '4.1 · Ingresos de operación', False, '', 'arbol', cls='auto'), n=campo2('Nombre', 'Internet residencial', True, 'Mínimo 3 letras.'), e=EMP)
                + lado_info(),
                '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Crear y usar</button>', 560)
m_def = modal('m', 'defecto', 'nf', 'fabrica', '¿Cambiar la de siempre de los conceptos de cargo?',
              res2([('Hoy', '4.1.03 Otros ingresos'), ('Lo siguen', '3 conceptos: Visita técnica, Equipo y Traslado'), ('No cambia', 'Instalación (tiene la suya)')])
              + combo(C_INST, '~Buscar por código o nombre…', False)
              + '<div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Desde la próxima factura. Lo ya facturado no se mueve. Los conceptos con su propia cuenta siguen igual.</span></div>',
              PIE_G, 560)
m_e422 = modal('m', 'e422', 'nf', 'arbol', '¿A qué cuenta va «Usuario de IPTV extra»?',
               alerta('er', 'x', 'No se guardó.', 'La cuenta 4.1.08 está inactiva. Elige otra o vuelve a activarla en el plan de cuentas.')
               + opt(False, 'Usar la de siempre', '4.1.03 Otros ingresos.')
               + opt(True, 'Otra cuenta', 'Solo para este adicional, en esta empresa.')
               + T('<div><div class="in sel err"><span class="mnum">4.1.08</span> Ingresos por streaming y TV <span class="b ne" style="margin-left:6px"><i:pausa:12>Inactiva</span></div><div class="erm"><i:alerta:13>Inactiva desde el 15 dic: ya no recibe asientos.</div></div>'),
               PIE_G, 560)
v_m, lv_m = velo('m', ['cambiar', 'crear', 'defecto', 'e422'])

# selección de varios planes (isla) en la pestaña Planes
SEL_PLANES = T('''<div style="display:{{m.sel.v}};position:absolute;left:0;right:0;top:0;bottom:0;pointer-events:none"></div>''')
ISLA = (T('<div style="display:{{m.sel.v}}"><<i>></div>', i=idn(T('<span><b>3 planes elegidos</b> <small>· 728 servicios</small></span><span class="bt p"><i:arbol:14>Cambiar cuenta</span><span class="bt o"><i:fabrica:14>Usar la de siempre</span><span class="bt o" aria-label="Quitar selección"><i:cerrar:14></span>'), ISLA_ST))
        + T('<div style="display:{{m.guardado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span><b>Hogar 50 Mbps</b> va a 4.1.09 desde la próxima factura</span><span class="bt o"><i:deshacer:14>Deshacer</span>'), ISLA_ST))
        + T('<div style="display:{{m.conflicto.v}}"><<i>></div>', i=idn(T('<span class="er"><i:alerta:16></span><span>No se guardó: otra persona cambió la cuenta de este plan hace un momento.</span><span class="bt p"><i:refresh:14>Volver a cargar</span>'), ISLA_ST)))

# en «sel», la pestaña Planes se ve con 3 casillas marcadas
TAB_PLANES_MARCADA = lista_tab('planes', CP, ['', 'Plan', 'Tipo', 'Servicios', 'Va a la cuenta', ''], filas_planes(('h20', 'h50', 'h100')), 7,
                               barra('Buscar plan…', ['Todos', 'Con cuenta propia', 'La de siempre'], f'Los planes son de todas las empresas; esta cuenta es solo de {EMP}.'))
CARD_SEL = CARD.replace(TAB_PLANES, '<div style="display:{{selNo}};flex-direction:column;flex:1;min-height:0">' + TAB_PLANES + '</div><div style="display:{{selSi}};flex-direction:column;flex:1;min-height:0">' + TAB_PLANES_MARCADA + '</div>')

PREG_1 = [
    ('Dónde vive', '¿En Ajustes › Facturación y cobro o como pestaña del Plan de cuentas?',
     'en Ajustes › Facturación y cobro, junto a Conceptos y adicionales, con el enlace «Ver el plan de cuentas» y, en el plan de cuentas, «Dónde se usa» en cada cuenta de ingreso.'),
    ('Qué cuentas se pueden elegir', 'La API ya exige ingreso, imputable, activa y de la empresa o del plan.',
     'solo 4.1 y sus subcuentas, menos las que usa el sistema (4.1.02 mora, 4.1.04 sobrantes, 4.1.05 y 4.1.06 lealtad); nunca 4.2 (no operativos) ni la interna 4.3.01.'),
    ('Conceptos que hoy tienen 4.1.03', 'Hoy cada concepto guarda su cuenta, aunque sea la misma de todos.',
     'pasarlos a «la de siempre» (mismo resultado hoy) y dejar con cuenta propia solo los que ya tienen otra.'),
    ('Cable e IPTV (P-N14)', 'Hoy facturan como internet en 4.1.01 y el contador aún no da sus cuentas.',
     'que el contador las cree aquí como subcuentas de la empresa y las ponga como «la de siempre» de cable e IPTV; mientras tanto, siguen en 4.1.01 con el aviso ámbar.'),
    ('Varios a la vez', 'Elegir varios planes y cambiarles la cuenta de una vez.',
     'sí en la computadora (isla con «Cambiar cuenta» y «Usar la de siempre»), sin confirmación extra y con «Deshacer»; no en el teléfono.'),
]


def preguntas(lista, st):
    h = ''.join(T('<div style="margin-top:8px"><b><<n>>. <<t>></b> <<x>><span class="rec"><i:check:13> Recomiendo: <<r>></span></div>', n=i + 1, t=t, x=x, r=r) for i, (t, x, r) in enumerate(lista))
    return T('<div class="npm" style="<<s>>"><b><i:ayuda:14> Preguntas para el PM (cada una con su recomendación)</b><<h>></div>', s=st, h=h)


nota_main = notas(pila([('Estados del tablero', 'm', [('no', 'Pantalla'), ('cambiar', 'Cambiar cuenta'), ('crear', 'Crear subcuenta ahí'), ('defecto', 'Cambiar la de siempre'),
                                                     ('e422', 'Cuenta inactiva (422)'), ('sel', 'Varios planes (isla)'), ('guardado', 'Guardado (isla)'), ('conflicto', 'Conflicto (isla)')]),
                        ('Pestaña', 't', [('siempre', 'La de siempre'), ('planes', 'Planes'), ('conceptos', 'Conceptos'), ('adicionales', 'Adicionales')]),
                        ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 330)
                  + preguntas(PREG_1, 'left:130px;top:150px;width:470px;max-height:700px;overflow:auto'))

LOG_MAIN = (EXTRA + lv_m + " out.pmV = (st.pm || 'todo') === 'lectura' ? 'hidden' : 'visible';"
            + " const _t = st.t || 'siempre'; const _m = st.m || 'no';"
            + " out.selSi = (_t === 'planes' && _m === 'sel') ? 'flex' : 'none'; out.selNo = (_t === 'planes' && _m !== 'sel') ? 'flex' : 'none';"
            + " const V = {siempre: ['No se pudo armar la lista de tipos', 'Recarga la página. Si sigue, avisa a soporte: la de siempre viene de fábrica.', ''],"
            + " planes: ['Ningún plan tiene su propia cuenta', 'Todos los planes van a la de siempre de su tipo. Dale a «Cambiar» en un plan para mandarlo a otra cuenta.', ''],"
            + " conceptos: ['Aún no hay conceptos de cargo', 'Créalos en Conceptos y adicionales; llegan aquí con la de siempre.', 'Ir a Conceptos y adicionales'],"
            + " adicionales: ['No hay adicionales que se cobren aparte', 'Los incluidos en el plan y los de cortesía no se cobran: no llevan cuenta.', 'Ir a Conceptos y adicionales']}[_t];"
            + " out.vacT = V[0]; out.vacX = V[1]; out.vacBt = V[2]; out.vacB = V[2] && (st.pm || 'todo') !== 'lectura' ? 'inline-flex' : 'none';")
tablero_c('CuentasIngreso.dc.html', 'Cuentas de ingreso (propuesta): Ajustes › Facturación y cobro, con la de siempre por tipo, planes, conceptos de cargo y adicionales con su cuenta, buscador, cambiar con «Usar la de siempre», crear la subcuenta ahí mismo, varios planes a la vez, lo fijo con candado, lo ya facturado no cambia, cuenta inactiva, conflicto, vacío, error, cargando y solo lectura',
          marco_aj('Cuentas de ingreso', ['Ajustes', 'Facturación y cobro', 'Cuentas de ingreso'], CARD_SEL,
                   v_m + m_cambiar + m_crear + m_def + m_e422 + ISLA + nota_main),
          tlogic({'t': (['siempre', 'planes', 'conceptos', 'adicionales'], 'siempre'),
                  'm': (['no', 'cambiar', 'crear', 'defecto', 'e422', 'sel', 'guardado', 'conflicto'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_MAIN))


# =====================================================================================
# 2 · EL CAMPO EN LOS FORMULARIOS (plan, concepto de cargo, adicional)
# =====================================================================================
def campo_cuenta(sujeto, siempre_c, on_siempre=True, propia=None, lectura_=False, comp=''):
    """«Cuenta de ingreso» con «Usar la de siempre» marcado de fábrica; con «Otra cuenta», el selector con buscador."""
    tit = 'Cuenta de ingreso' + (f' · {comp}' if comp else '')
    if lectura_:
        return T('''<div><div class="lb"><<t>></div><div class="in auto"><i:candado:15:#94A3B8><span class="mnum">4.1.07</span> Ingresos por instalación <span class="pro" style="margin-left:auto">Propia</span></div>
<div class="ay">La elige contabilidad en Ajustes › Cuentas de ingreso (permiso «Asignar cuentas de ingreso»).</div></div>''', t=tit)
    h = T('<div class="lb"><<t>></div><div style="display:flex;flex-direction:column;gap:8px">', t=tit)
    h += opt(on_siempre, 'Usar la de siempre', f'{siempre_c[0]} {siempre_c[1]}. Si contabilidad cambia la de siempre, {sujeto} la sigue.')
    h += opt(not on_siempre, 'Otra cuenta', f'Solo para {sujeto}.')
    if not on_siempre:
        h += T('<div class="in sel"><span class="mnum">' + propia[0] + '</span>' + propia[1] + '</div>')
    return h + '</div>'


EMPRESA_LINEA = T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:edif:16><span style="font-size:12.5px;line-height:1.45;flex:1">Los planes son de todas las empresas, pero <b>la cuenta es de cada empresa</b>. Estás eligiendo la de <b><<e>></b>. En Fibra Norte: la de siempre (4.1.01).</span><<s>></div>', e=EMP, s=SEL_EMP)
YA_FORM = '<div class="ay" style="margin-top:0">Cambia desde la próxima factura. Lo ya facturado se queda en su cuenta.</div>'


def form_plan(mixto=False):
    if mixto:
        nombre, tipo, precio = 'Combo Hogar 50 + TV', 'Internet + IPTV (mixto)', 'Q 320.00 · IPTV Q 70.00'
        cobro = (campo_cuenta('la parte de internet de este plan', C_INT, True, comp='Internet')
                 + campo_cuenta('la parte de IPTV de este plan', C_INT, False, C_TV, comp='IPTV')
                 + '<div class="ay" style="margin-top:0">Un combo factura una línea por componente; cada una va a su cuenta.</div>')
    else:
        nombre, tipo, precio = 'Hogar 50 Mbps', 'Internet', 'Q 250.00'
        cobro = campo_cuenta('este plan', C_INT, True)
    return T('''<section class="isla pan" style="flex:1;position:relative;padding:0">
 <div class="ph2"><span class="ico nf"><i:wifi:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">Editar plan · <<n>></b><div class="m2">Red › Planes · los cambios de velocidad se aplican a sus servicios</div></div><button class="ib f" aria-label="Ayuda" style="width:36px;height:36px;border-radius:999px"><i:ayuda:17></button></div>
 <div class="sc" style="flex:1">
  <div class="fsec"><div class="ft"><b>Datos</b><span class="m2">Nombre, tipo y modo</span></div><div><div class="kvr"><span>Nombre</span><b><<n>></b></div><div class="kvr"><span>Tipo de servicio</span><b><<t>></b></div><div class="kvr"><span>Modo</span><b>Residencial · todos los routers</b></div></div></div>
  <div class="fsec"><div class="ft"><b>Velocidad</b><span class="m2">Bajada y subida</span></div><div><div class="kvr"><span>Bajada / subida</span><b>50 / 25 Mbps</b></div><div class="kvr"><span>Control de velocidad</span><b>La del router</b></div></div></div>
  <div class="fsec dest"><div class="ft"><b>Precio y cobro</b><span class="m2">Precio con IVA y a qué cuenta del libro va lo que se cobra</span></div><div style="display:flex;flex-direction:column;gap:12px">
   <div class="kvr"><span>Precio</span><b><<p>></b></div>
   <<em>>
   <<c>>
   <<ya>>
  </div></div>
 </div>
</section>''', n=nombre, t=tipo, p=precio, em=EMPRESA_LINEA, c=cobro, ya=YA_FORM)


def lista_conceptos_fondo():
    filas = ''.join(T('<div class="lr" style="grid-template-columns:minmax(0,1.3fr) 120px 110px minmax(0,1.3fr)"><b class="el"><<n>></b><span class="m2"><<t>></span><span><<f>></span><<c>></div>',
                      n=n, t=s.split(' · ')[0], f=(chip('ok', 'check', 'Sí') if fact else chip('ne', 'x', 'No')), c=(cuenta(c, sie) if fact else '<span class="m2">No aplica · 4.3.01</span>'))
                    for n, s, c, sie, _q, fact in CONCEPTOS)
    return T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><div style="flex:1"><b style="font-size:17px">Conceptos y adicionales</b><div class="m2">Lo que se cobra aparte de la mensualidad · <<e>></div></div><button class="btn p sm"><i:mas1:14>Nuevo concepto</button></div>
 <div style="padding:12px 18px;flex:0 0 auto"><<tb>></div>
 <div class="lh" style="grid-template-columns:minmax(0,1.3fr) 120px 110px minmax(0,1.3fr)"><span>Concepto</span><span>Tipo</span><span>¿Se factura?</span><span>Cuenta de ingreso</span></div>
 <div class="sc" style="flex:1"><<f>></div>
</section>''', e=EMP, tb=tabs([('doc', 'Conceptos de cargo'), ('regalo', 'Adicionales'), ('nota', 'Motivos sin costo')], 0), f=filas)


def panel_concepto(gid, mid, nofact=False, lectura_=False):
    fact = not nofact
    cuerpo = (campo2('Nombre', 'Permiso de paso' if nofact else 'Instalación', True)
              + campo2('¿Bien o servicio?', 'Servicio', True, 'Para el DTE.', cls='sel')
              + T('<div style="display:flex;gap:12px;align-items:center"><span class="tg2 <<o>>"></span><div style="flex:1"><b style="font-size:13.5px">¿Se factura?</b><div class="ay" style="margin-top:2px"><<a>></div></div></div>',
                  o='' if fact else 'off', a=('Sale con factura (DTE) y con IVA.' if fact else 'Es un cobro de control: sin DTE ni IVA, con recibo de pago.'))
              + T('<div style="display:flex;gap:12px;align-items:center"><span class="tg2 <<o>>"></span><div style="flex:1"><b style="font-size:13.5px">Lleva IVA</b><div class="ay" style="margin-top:2px"><<a>></div></div></div>',
                  o='' if fact else 'off', a=('12 % incluido en el precio.' if fact else 'No aplica: no se factura.')))
    if nofact:
        cuerpo += T('''<div><div class="lb">Cuenta de ingreso</div><div class="in auto"><i:candado:15:#94A3B8><span class="mnum">4.3.01</span> Ingresos por recibos internos</div>
<div class="ay">No aplica: lo que no se factura va siempre a la cuenta interna (caja sin factura). Enciende «¿Se factura?» para elegir una cuenta.</div></div>''')
    else:
        cuerpo += campo_cuenta('este concepto', C_OTROS, False, C_INST, lectura_=lectura_) + ('' if lectura_ else YA_FORM)
    if not nofact and not lectura_:
        cuerpo += '<div class="ay" style="margin-top:0">Iris cobra la instalación con este concepto: la cuenta que elijas es la de esas facturas también.</div>'
    sub = 'Concepto de cargo · ' + EMP
    tit = 'Editar concepto · ' + ('Permiso de paso' if nofact else 'Instalación')
    pie_ = '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button>'
    return lado(gid, mid, 'doc', 'nf', tit, sub, cuerpo, pie_, 470)


def panel_adicional(gid, mid):
    cuerpo = (campo2('Nombre', 'Disney+ Premium', True)
              + campo2('Categoría', 'Streaming', True, '', cls='sel')
              + campo2('Precio sugerido', 'Q 85.00', True, 'Con IVA. Al asignarlo se puede cobrar otro precio.')
              + campo_cuenta('este adicional', C_OTROS, True)
              + '<div class="ay" style="margin-top:0">Solo cuenta cuando se cobra aparte. Incluido en el plan o de cortesía, no se factura.</div>')
    return lado(gid, mid, 'regalo', 'nf', 'Nuevo adicional', 'Catálogo de ' + EMP, cuerpo,
                '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Crear adicional</button>', 470)


FONDO_PLAN = T('<div style="display:{{fPlan}};flex-direction:column;flex:1;min-height:0"><<a>></div><div style="display:{{fMix}};flex-direction:column;flex:1;min-height:0"><<b>></div>', a=form_plan(), b=form_plan(True))
FONDO_CONC = T('<div style="display:{{fConc}};flex-direction:column;flex:1;min-height:0"><<a>></div>', a=lista_conceptos_fondo())
PANELES = panel_concepto('f', 'concepto') + panel_concepto('f', 'nofact', nofact=True) + panel_concepto('f', 'lectura', lectura_=True) + panel_adicional('f', 'adicional')
v_f, lv_f = velo('f', ['concepto', 'nofact', 'lectura', 'adicional'])

PREG_2 = [
    ('Permiso', 'Hoy la cuenta del concepto la cambia quien tiene «Configurar conceptos».',
     'un permiso nuevo «libro.asignar_cuentas» (admin y contabilidad). Sin él, el formulario muestra la cuenta con candado y «La elige contabilidad»; con «libro.ver» la pantalla se ve en solo lectura.'),
    ('Combos (mixto)', 'Un combo factura una línea por componente.', 'una cuenta por componente (Internet e IPTV por separado), para que la TV no se mezcle con internet.'),
    ('Desactivar una subcuenta que está asignada', 'Hoy B7 solo pide saldo cero.',
     'que la API responda 409 «cuenta_asignada» y el plan de cuentas diga dónde se usa; nada se mueve solo a la de siempre.'),
    ('Promoción de velocidad y venta de equipo', 'Hoy la promoción va fija a 4.1.01 y el equipo vendido del inventario a 4.1.03.',
     'la promoción sigue la cuenta de la mensualidad de su plan; el equipo vendido usa la cuenta del concepto «Equipo».'),
]
nota_f = notas(pila([('Formulario', 'f', [('plan', 'Plan'), ('mixto', 'Combo (2 cuentas)'), ('concepto', 'Concepto'), ('nofact', 'Concepto sin factura'),
                                          ('adicional', 'Adicional nuevo'), ('lectura', 'Sin permiso')])], 330)
               + preguntas(PREG_2, 'left:auto;right:28px;top:130px;width:420px'))
LOG_F = (EXTRA + lv_f + " const _f = st.f || 'plan';"
         " out.fPlan = _f === 'plan' ? 'flex' : 'none'; out.fMix = _f === 'mixto' ? 'flex' : 'none';"
         " out.fConc = ['concepto', 'nofact', 'lectura', 'adicional'].includes(_f) ? 'flex' : 'none';")
tablero_c('CuentasIngresoFormularios.dc.html', 'Cuentas de ingreso en los formularios (propuesta): el campo «Cuenta de ingreso» con «Usar la de siempre» marcado de fábrica en el plan (y una por componente en un combo), el concepto de cargo y el adicional; la cuenta es de cada empresa; sin permiso, con candado; concepto que no se factura, a 4.3.01',
          shell2('aj', ['Ajustes', 'Facturación y cobro', '{{migaF}}'], FONDO_PLAN + FONDO_CONC, v_f + PANELES + nota_f),
          tlogic({'f': (['plan', 'mixto', 'concepto', 'nofact', 'adicional', 'lectura'], 'plan')}, None,
                 LOG_F + " out.migaF = {plan: 'Editar plan', mixto: 'Editar plan'}[_f] || 'Conceptos y adicionales';"))


# =====================================================================================
# 3 · TELÉFONO
# =====================================================================================
def mtabs(on):
    return '<div class="segb" style="display:flex;overflow:auto">' + ''.join(
        T('<button class="ts <<o>>" style="flex:0 0 auto"><<n>></button>', o='on' if k == on else '', n=n) for k, n in
        [('siempre', 'La de siempre'), ('planes', 'Planes · 2'), ('conceptos', 'Conceptos · 1'), ('adicionales', 'Adicionales · 2')]) + '</div>'


def mfila(t, s, c, sie, extra=''):
    return T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<t>></b><span style="display:{{pmF}}"><i:der:16:#94A3B8></span></div><span class="m2"><<s>></span><<c>><<x>></div>',
             t=t, s=s, c=cuenta(c, sie), x=extra)


M_AVISO = alerta('nf', 'info', 'Solo cambia lo que se facture desde ahora.', 'Lo ya facturado no se mueve.')
mk_lista = T('''<div style="display:{{mkL}};flex-direction:column;gap:10px">
 <<av>><<t>>
 <div style="display:{{pmL}}"><<lec>></div>
 <div class="mcd"><<f>></div>
 <div class="gt" style="padding:4px 2px 0"><i:candado:13>Fijas del sistema</div>
 <div class="mcd"><<fx>></div>
</div>''', av=M_AVISO, t=mtabs('siempre'),
             lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Cambiar cuentas necesita «Asignar cuentas de ingreso».'),
             f=''.join(mfila(n, s, c, False, (f'<div>{x}</div>' if x else '')).replace('<span class="pro">Propia</span>', '') for _i, n, s, c, x, _sg in SIEMPRE),
             fx=''.join(T('<div class="ml fij"><b style="font-size:13px"><<n>></b><span class="m2"><<c>></span></div>', n=n, c=c) for _i, n, c in FIJAS[:3]))
mk_planes = T('''<div style="display:{{p.planes.v}};flex-direction:column;gap:10px">
 <<t>><div class="busca" style="height:40px"><i:bus:15>Buscar plan…</div>
 <div class="mcd"><<f>></div>
</div>''', t=mtabs('planes'), f=''.join(mfila(n, f'{chip(*tipo)} <span style="margin-left:4px">{ns} servicios</span>', comps[-1][1], comps[-1][2]) for _id, n, _s, tipo, ns, comps in PLANES[:5]))
mk_cambiar = T('''<div style="display:{{p.cambiar.v}};flex-direction:column;gap:10px">
 <span class="m2">Internet · 388 servicios · <<e>></span>
 <<o1>><<o2>><<c>><<r>>
</div>''', e=EMP, o1=opt(False, 'Usar la de siempre', '4.1.01 Ingresos por servicios de internet.'), o2=opt(True, 'Otra cuenta', 'Solo para este plan.'),
               c=combo(C_DED), r=lado_info())
mk_crear = T('''<div style="display:{{p.crear.v}};flex-direction:column;gap:10px">
 <<o2>><div class="cbx"><div class="cbs"><i:bus:15:#94A3B8>Internet residencial</div><div class="m2" style="padding:10px 12px">No hay una cuenta con ese nombre.</div></div>
 <div class="nueva"><b style="display:flex;gap:8px;align-items:center"><i:mas1:15>Nueva subcuenta</b><<n>><span class="m2" style="font-size:12.5px">Se crea como <b class="mnum">4.1.10</b> y solo la ve <<e>>.</span></div>
 <div class="pn"><span class="m2" style="font-size:12.5px">Crear subcuentas desde el teléfono necesita «Crear cuenta» (contabilidad).</span></div>
</div>''', o2=opt(True, 'Otra cuenta', 'Solo para este plan.'), n=campo2('Nombre', 'Internet residencial', True), e=EMP)
mk_form = T('''<div style="display:{{p.form.v}};flex-direction:column;gap:12px">
 <div class="mcd"><div class="ml"><span class="m2">Precio</span><b>Q 250.00</b></div><div class="ml"><span class="m2">Empresa</span><b><<e>></b><span class="m2">La cuenta es de cada empresa.</span></div></div>
 <<c>><<ya>>
</div>''', e=EMP, c=campo_cuenta('este plan', C_INT, True), ya=YA_FORM)
mk_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column;gap:10px"><<t>><<v>></div><div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div><div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
           t=mtabs('planes'), v=vacio('arbol', 'Ningún plan tiene su propia cuenta', 'Todos van a la de siempre de su tipo.'),
           er=m_err('No se pudieron leer las cuentas de ingreso.', 'No se muestra ninguna cuenta hasta leerlas.'), sk=m_sk(6))
acc_mk = T('''<div class="cacc" style="display:{{accC}}"><button class="btn o">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button></div>
<div class="cacc" style="display:{{p.crear.v}}"><button class="btn p"><i:mas1:15>Crear y usar</button></div>''')
isla_mk = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Hogar 50 va a 4.1.09</span><span class="bt o"><i:deshacer:14>Deshacer</span>', '', 'm'))
LOG_MK = (EXTRA + " const p = st.p || 'lista'; out.mkL = (p === 'lista' || p === 'hecho') ? 'flex' : 'none';"
          " out.accC = ((p === 'cambiar' || p === 'form') && (st.pm || 'todo') !== 'lectura') ? 'flex' : 'none';"
          " out.mt = {cambiar: 'Cuenta de Hogar 50 Mbps', crear: 'Nueva subcuenta', form: 'Editar plan · Hogar 50'}[p] || 'Cuentas de ingreso';"
          " out.ms = p === 'form' ? 'Precio y cobro' : 'Ajustes · " + EMP + "';")
tablero_c('CuentasIngresoMovil.dc.html', 'Cuentas de ingreso en el teléfono (propuesta): la de siempre y lo fijo, planes con su cuenta, cambiar a pantalla completa con «Usar la de siempre», crear la subcuenta, guardado con «Deshacer» y el campo en el formulario del plan (estado {"p":"lista|planes|cambiar|crear|hecho|form|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), mk_lista + mk_planes + mk_cambiar + mk_crear + mk_form + mk_est, acc_mk, 'mas', isla_mk),
          tlogic({'p': (['lista', 'planes', 'cambiar', 'crear', 'hecho', 'form', 'vacio', 'error', 'cargando'], 'lista'), 'pm': PM_IDS}, None, LOG_MK), movil=True)


# =====================================================================================
# canvas.json: página «Asignar cuentas de ingreso (propuesta)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'cuentas_ingreso_1216'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Asignar cuentas de ingreso (propuesta, pendiente de aprobar)'})
    d['notes']['tituloCuentasIngreso'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Asignar cuentas de ingreso · propuesta (16 dic)', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloCuentasIngreso' not in d['noteOrder']:
        d['noteOrder'].append('tituloCuentasIngreso')
    escritorio = [b for b in BOARDS if not b[2]]
    moviles = [b for b in BOARDS if b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    for i, (fn, titulo, _m) in enumerate(moviles):
        d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 390, 'x': 1360, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
