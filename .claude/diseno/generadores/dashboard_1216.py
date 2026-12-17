# Dashboard (Inicio del panel) · aprobado por el PM el 16 dic 2026: la versión que se construye es Dashboard1216Final(+Movil),
# al final de este archivo. Lo demás (propuesta, variantes A y B) queda como historia de la decisión.
# Queja del PM: «el dashboard mejorarlo ya que mando un grupo de totales hasta abajo y en 1 sola card horizontal
# (se ve mal, se puede mejorar y organizar)».
#
# Causa: «Servicios por estado» (4 totales en una fila dentro de una sola tarjeta a lo ancho) quedó al final de
# Inicio cuando la PR #414 (11 dic) subió las gráficas junto a los indicadores. Esa tarjeta no está en ningún tablero
# aprobado: NuevoInicio (21 nov) tenía «Servicios activos» y «Suspendidos» como indicadores arriba, y GraficasInicio
# (11 dic, Inicio compacto) tiene 4 indicadores, 2 gráficas, «Para hoy» y «Lo último».
#
# Propuesta: los totales se agrupan por tema en 4 tarjetas con tendencia (Cobro, Cartera, Clientes y servicios, Red),
# «Para hoy» reúne lo que hay que atender (rojo primero), y las gráficas de 12 meses bajan a la tercera fila.
#
#   Dashboard1216Cambios  hoy en código vs propuesta, con cada cambio explicado
#   Dashboard1216         escritorio, estados (estado e = datos | cargando | error | parcial | vacio)
#   Dashboard1216Roles    escritorio, qué ve cada rol (estado rol = admin | contabilidad | soporte | lectura | cajero)
#   Dashboard1216Movil    teléfono, una columna (estado e = datos | cargando | error)
#   Dashboard1216VarA/B   contadores integrados (pedido del PM, 16 dic): A en la franja en degradado, B en una sola tarjeta (+Movil)
#
# Reúsa las piezas de graficas.py (paleta aprobada el 11 dic, columnas, partes, leyenda, tarjeta compacta).
# La marca violeta «◆» = API que falta (pedido en decisiones-pm.md).
# Uso: python3 dashboard_1216.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 dashboard_1216.py
import os
import json
import tempfile
_GEN_D = os.path.dirname(os.path.abspath(__file__))
_SALIDA_D = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN_D, '..', 'tableros'))
# graficas.py (hasta su sección 2) trae pendientes_1203.py y sus piezas; su guía se escribe en una carpeta temporal.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='graficas-')
__file__ = os.path.join(_GEN_D, 'graficas.py')
exec(open(__file__).read().split('# =====================================================================================\n# 2 · INICIO')[0])
__file__ = os.path.join(_GEN_D, 'dashboard_1216.py')
os.environ['SALIDA_TABLEROS'] = _SALIDA_D
SALIDA = _SALIDA_D
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

ic.setdefault('tend', '<path d="m3 17 6-6 4 4 8-8M14 7h7v7"/>')
ic['baja2'] = '<path d="m3 7 6 6 4-4 8 8M14 17h7v-7"/>'
ic['flechad'] = '<path d="M5 12h14M13 6l6 6-6 6"/>'
ic.setdefault('check', '<path d="m5 12 5 5L20 7"/>')

CSS_D = CSS_G + '''
.tema{--sok:#22C55E;--swa:#F59E0B;--ser:#EF4444;--sne:#94A3B8}
.tema.osc{--sok:#4ADE80;--swa:#FBBF24;--ser:#F87171;--sne:#475569}
.tit{display:flex;align-items:center;gap:10px;flex:0 0 auto}
.tit h1{font-size:22px;font-weight:700;margin:0;letter-spacing:-.02em}
.dg{display:grid;gap:12px;min-width:0}
.tk{background:#fff;border:1px solid #E6E8F0;border-radius:18px;box-shadow:0 10px 30px rgba(15,23,42,.06);padding:14px 16px 12px;display:flex;flex-direction:column;gap:8px;min-width:0;position:relative;overflow:hidden}
.tk.at::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--ser)}
.tk.aw::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--swa)}
.tkh{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:700;min-width:0}
.tkh .ico{width:30px;height:30px;border-radius:10px}
.tkh .lnk{margin-left:auto;font-size:12.5px;display:inline-flex;align-items:center;gap:3px}
.tkv{display:flex;align-items:flex-end;gap:10px;min-width:0}
.tkv b{font-size:26px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.05;white-space:nowrap}
.tkv .u{font-size:13px;color:#64748B;font-weight:600;padding-bottom:3px}
.tks{font-size:12px;color:#64748B;line-height:1.4}
.tr{display:inline-flex;gap:4px;align-items:center;font-size:12px;font-weight:600;border-radius:999px;padding:2px 8px;white-space:nowrap}
.tr.bien{background:#DCFCE7;color:#15803D}.tr.mal{background:#FEE2E2;color:#B91C1C}.tr.neu{background:#F1F5F9;color:#475569}
.tkl{display:flex;flex-direction:column;border-top:1px solid #EEF0F5;margin-top:auto}
.tkl div{display:flex;justify-content:space-between;gap:8px;font-size:12.5px;padding:6px 0 0;min-width:0}
.tkl span{color:#64748B}.tkl b{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.est{display:flex;gap:6px;flex-wrap:wrap}
.est a{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#334155;text-decoration:none;border-radius:999px;padding:2px 8px;background:#F8FAFC}
.est a i{width:8px;height:8px;border-radius:99px;display:inline-block}.est a b{font-variant-numeric:tabular-nums}
.pend{display:flex;gap:10px;align-items:center;padding:9px 0;border-top:1px solid #F1F5F9;min-width:0}
.pend:first-of-type{border-top:0}
.pend .ico{width:32px;height:32px;border-radius:10px}
.pend b{font-size:13px}
.pend .btn{padding:6px 12px;font-size:12.5px}
.btn{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:8px 14px;font-weight:600;font-size:13px;border:1px solid transparent;cursor:pointer;font-family:inherit;white-space:nowrap;background:#fff;color:#334155;border-color:#E2E8F0}
.btn.p{background:#4F46E5;color:#fff;border-color:#4F46E5}.btn.v{background:#15803D;color:#fff;border-color:#15803D}
.pag{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9;min-width:0}
.pag:first-of-type{border-top:0}
.avt{width:32px;height:32px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex:0 0 auto;background:#EEF2FF;color:#4338CA}
.skl{display:block;border-radius:8px;background:linear-gradient(90deg,#EEF0F5,#F6F7FB,#EEF0F5)}
.alr{display:flex;gap:12px;align-items:center;border-radius:14px;background:#FEF2F2;box-shadow:inset 4px 0 0 #EF4444;padding:12px 16px}
.alr .ico{width:32px;height:32px;border-radius:999px}
.alr b{color:#0F172A;font-size:13.5px}.alr .t{color:#334155;font-size:12.5px}
.dped{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;font-weight:700;color:#6D28D9;background:#EDE9FE;border-radius:999px;padding:1px 7px;white-space:nowrap}
.hdr{display:flex;align-items:center;gap:8px;padding-bottom:6px}
.hdr h2{flex:1;font-size:14px;margin:0;font-weight:700}
.vac{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;padding:18px;color:#64748B;font-size:12.5px}
.blk{flex:0 0 auto;min-width:0;border-radius:12px;padding:8px 10px;font-size:11.5px;font-weight:600;display:flex;flex-direction:column;justify-content:center;gap:2px;line-height:1.3;border:1px solid transparent}
.blk small{font-weight:500;color:#64748B;font-size:10.5px}
.blk.bk-gr{background:#F1F5F9;color:#334155}.blk.bk-ro{background:#FEE2E2;color:#991B1B;border-color:#FCA5A5;border-style:dashed}
.blk.bk-in{background:#EEF2FF;color:#3730A3}.blk.bk-ci{background:#CFFAFE;color:#155E75}.blk.bk-am{background:#FEF3C7;color:#92400E}
.num2{display:inline-flex;width:20px;height:20px;border-radius:999px;background:#4F46E5;color:#fff;font-size:11px;font-weight:700;align-items:center;justify-content:center;flex:0 0 auto}
.cam{display:flex;gap:10px;font-size:12.5px;line-height:1.45;padding:8px 0;border-top:1px solid #F1F5F9}
.cam:first-of-type{border-top:0}
.bn{position:relative;overflow:hidden;flex:0 0 auto;display:flex;align-items:center;gap:8px;height:80px;padding:0 18px 0 22px;border-radius:18px;color:#fff;
 background:linear-gradient(110deg,#4F46E5 0%,#4338CA 55%,#0E7490 100%);box-shadow:0 10px 30px rgba(79,70,229,.22)}
.bn h1{font-size:20px;font-weight:700;margin:0;letter-spacing:-.02em;line-height:1.2}
.bn-s{font-size:13px;color:rgba(255,255,255,.92);display:flex;align-items:center;gap:4px;margin-top:2px;white-space:nowrap}
.bn-ib{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:999px;border:0;background:transparent;color:#fff;cursor:pointer;padding:0}
.bn-ib:hover{background:rgba(255,255,255,.15)}
.bn-ojo{position:absolute;right:96px;top:-26px;height:120px;width:120px;color:#fff;opacity:.22;pointer-events:none}
.bn.m{height:52px;border-radius:16px;padding:0 8px 0 14px;margin:10px 12px 2px}
.bn.m h1{font-size:16px}.bn.m .bn-ojo{right:44px;top:-18px;height:78px;width:78px}
.osc .bn{background:linear-gradient(110deg,#4338CA 0%,#3730A3 55%,#155E75 100%);box-shadow:0 10px 30px rgba(0,0,0,.35)}
.osc .tk{background:#121A2B;border-color:#1E2638;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.osc .tks,.osc .tkl span,.osc .tkv .u{color:#94A3B8}.osc .tkl{border-color:#1E2638}
.osc .tr.bien{background:#153431;color:#4ADE80}.osc .tr.mal{background:#351F2C;color:#F87171}.osc .tr.neu{background:#272E3F;color:#CBD5E1}
.osc .est a{background:#0F1524;color:#CBD5E1}
.osc .pend,.osc .pag,.osc .cam{border-color:#1A2235}
.osc .btn{background:#121A2B;color:#E2E8F0;border-color:#2A3550}.osc .btn.p{background:#818CF8;color:#0B0F1A;border-color:#818CF8}.osc .btn.v{background:#22C55E;color:#052E16;border-color:#22C55E}
.osc .avt{background:rgba(129,140,248,.18);color:#C7D2FE}
.osc .skl{background:linear-gradient(90deg,#1A2235,#202A40,#1A2235)}
.osc .alr{background:#2A1A24;box-shadow:inset 4px 0 0 #F87171}.osc .alr b{color:#F1F5F9}.osc .alr .t{color:#CBD5E1}
.osc .dped{background:#2A2145;color:#C4B5FD}
.osc .blk.bk-gr{background:#1E2638;color:#CBD5E1}.osc .blk.bk-ro{background:#351F2C;color:#FCA5A5;border-color:#7F1D1D}
.osc .blk.bk-in{background:rgba(129,140,248,.18);color:#C7D2FE}.osc .blk.bk-ci{background:rgba(34,211,238,.14);color:#67E8F9}.osc .blk.bk-am{background:rgba(245,158,11,.16);color:#FCD34D}
.osc .blk small{color:#94A3B8}
.osc .tit h1{color:#F1F5F9}
'''

EMPRESA_D = 'Redes del Valle'
# {"notas":"no"} oculta la caja de estados (para las imágenes)
SIN_NOTAS = "out.nn = st.notas === 'no' ? 'none' : 'block';"
NOTAS = lambda n: '<div style="display:{{nn}}">' + n + '</div>'
HOY_T = 'Miércoles 16 de diciembre'
MES12 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
FACT12 = [246.8, 249.1, 255.4, 259.0, 263.7, 268.2, 272.9, 279.5, 284.1, 290.3, 296.5, 298.4]
COBR12 = [236.1, 235.9, 243.0, 247.8, 249.2, 256.4, 258.8, 266.0, 268.3, 275.1, 286.9, 185.0]
FACTN12 = [820, 826, 835, 842, 851, 860, 868, 879, 887, 896, 905, 911]
PAGN12 = [801, 805, 816, 822, 826, 838, 842, 851, 859, 870, 884, 566]
CART12 = [61.2, 63.0, 64.4, 66.1, 65.0, 68.3, 70.2, 72.8, 74.1, 76.9, 79.5, 84.6]
ACT12 = [1171, 1180, 1192, 1199, 1205, 1214, 1226, 1238, 1249, 1262, 1271, 1284]


def ped_d(t='API nueva'):
    return T('<span class="dped" title="Necesita API nueva">◆ <<t>></span>', t=t)


def spark(vals, var='--c1', w=112, h=34, area=True):
    """Tendencia de 12 meses: línea con el último punto marcado (sin ejes; el número grande dice el valor)."""
    mn, mx = min(vals), max(vals)
    rg = (mx - mn) or 1
    pts = [(i * (w - 4) / (len(vals) - 1) + 2, h - 3 - (v - mn) / rg * (h - 8)) for i, v in enumerate(vals)]
    d = ' '.join('%.1f,%.1f' % p for p in pts)
    a = ('<polygon points="2,%d %s %.1f,%d" style="fill:var(%s);opacity:.12"/>' % (h, d, pts[-1][0], h, var)) if area else ''
    return ('<svg viewBox="0 0 %d %d" width="%d" height="%d" aria-hidden="true" style="flex:0 0 auto;display:block;margin-left:auto">%s'
            '<polyline points="%s" fill="none" style="stroke:var(%s)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'
            '<circle cx="%.1f" cy="%.1f" r="3" style="fill:var(%s)"/></svg>') % (w, h, w, h, a, d, var, pts[-1][0], pts[-1][1], var)


def tk(ico, icls, tema, lnk, valor, unidad, sub, tend, filas, extra='', cls='', sp='', estilo=''):
    """Tarjeta de un tema: encabezado, número grande con su tendencia, una línea de contexto y 2 filas de detalle."""
    fl = ''.join(T('<div><span><<a>></span><b><<b>></b></div>', a=a, b=b) for a, b in filas)
    return T('''<section class="tk <<c>>" style="<<e>>">
 <div class="tkh"><span class="ico <<ic>>"><i:<<i>>:16></span><<t>><a class="lnk"><<l>><i:der:13></a></div>
 <div class="tkv"><div style="display:flex;flex-direction:column;gap:3px;min-width:0"><div style="display:flex;align-items:baseline;gap:6px"><b><<v>></b><span class="u"><<u>></span></div><div><<tr>></div></div><<sp>></div>
 <div class="tks"><<s>></div><<x>>
 <div class="tkl"><<f>></div>
</section>''', c=cls, e=estilo, ic=icls, i=ico, t=tema, l=lnk, v=valor, u=unidad, tr=tend, sp=sp, s=sub, x=extra, f=fl)


def trd(cls, ico, txt):
    return T('<span class="tr <<c>>"><i:<<i>>:12><<t>></span>', c=cls, i=ico, t=txt)


EST = [('Activos', 1284, '--sok'), ('Limitados', 46, '--swa'), ('Cortados', 37, '--ser')]
EST_CH = EST[1:] + [('Retirados', 112, '--sne')]
est_html = '<div class="est">' + ''.join(T('<a href="#"><i style="background:var(<<c>>)"></i><b><<v>></b> <<n>></a>', c=c, v=format(v, ','), n=n.lower()) for n, v, c in EST_CH) + '</div>'

K_COBRO = tk('cob', 'ok', 'Cobro', 'Ver', 'Q 185,010', 'diciembre', 'Cobrado el 62 % de Q 298,400 facturado · faltan Q 113,390',
             trd('bien', 'tend', '+2.4 % vs. 16 nov'), [('Hoy', 'Q 14,380 · 61 pagos'), ('Facturas del mes', '911 emitidas')],
             extra='<span class="bar" style="height:6px"><i style="width:62%;background:var(--c1)"></i></span>', sp=spark(COBR12[:-1] + [256.0], '--c2'))
K_CART = tk('reloj', 'wa', 'Cartera', 'Ver', 'Q 84,620', 'vencido', '218 facturas de 161 clientes · por cobrar en total Q 149,850',
            trd('mal', 'tend', '+6.4 % vs. fin de nov.') + ' ' + ped_d('tendencia'), [('Promesas activas', '38 · Q 9,840'), ('Más de 60 días', 'Q 24,270')],
            cls='aw', sp=spark(CART12, '--c4'))
K_SERV = tk('wifi', 'cy', 'Clientes y servicios', 'Ver', '1,284', 'activos', '',
            trd('bien', 'tend', '+13 en el mes'), [('Clientes al día', '1,203 de 1,277'), ('Altas y bajas del mes', '21 · 8')],
            extra=partes(EST, 10) + est_html, sp=spark(ACT12, '--c2'))
K_RED = tk('router', 'er', 'Red', 'Ver', '11 de 12', 'routers en línea', '<b style="color:inherit">MK Norte</b> no responde desde las 09:14 · 96 servicios',
           trd('mal', 'x', '1 sin respuesta'), [('Conectados ahora', '1,262 ' + ped_d('conteo')), ('RADIUS y cortes', chip('ok', 'check', 'Bien'))],
           cls='at')

PEND_A = [('er', 'router', '1 router sin respuesta', 'MK Norte · desde 09:14 · 96 servicios sin navegar', 'Abrir', 'routers.ver'),
          ('wa', 'reloj', '12 promesas vencen hoy', 'Q 3,180 · se cortan a las 18:00 si no pagan', 'Ver', 'promesas.ver'),
          ('wa', 'mano', '4 promesas por aprobar', 'Fuera de la política de la plantilla', 'Revisar', 'promesas.ver'),
          ('nf', 'docs', '7 comprobantes por revisar', 'Llegaron por el portal y WhatsApp', 'Revisar', 'comprobantes.ver'),
          ('er', 'sis', '2 trabajos fallaron en la cola', 'notify-envios · última hora', 'Ver detalle', 'sistema.ver_salud')]


def para_hoy(items, total=None, compacto=False, max_=5, titulo='Para hoy', accion=True):
    n = len(items)
    filas = ''.join(T('<div class="pend"><span class="ico <<c>>"><i:<<i>>:15></span><div style="flex:1;min-width:0"><b class="el" style="display:block"><<t>></b><div class="m2 el"><<d>></div></div><<a>></div>',
                      c=c, i=i, t=t, d=d, a=(T('<button class="btn"><<a>></button>', a=a) if accion else '<i:der:15>')) for c, i, t, d, a, _p in items[:max_])
    mas = T('<button class="lnk" style="align-self:flex-start;margin-top:6px">Ver <<n>> más<i:der:13></button>', n=n - max_) if n > max_ else ''
    return T('<section class="gc" style="padding:12px 16px;gap:0;min-width:0"><div class="hdr"><h2><<ti>></h2><span class="cs"><<k>></span></div><<f>><<m>></section>',
             ti=titulo, k=('%d pendientes' % (total or n)), f=filas, m=mas)


PAGOS = [('RM', 'Rosa Méndez', 'Efectivo · Caja central · 11:26', 'Q 250.00'), ('JL', 'José López', 'Transferencia Banrural · 11:12', 'Q 350.00'),
         ('AR', 'Ana Ramírez', 'Pago en línea · 10:58', 'Q 175.00'), ('CG', 'Carlos Gómez', 'Efectivo · Caja central · 10:31', 'Q 400.00'),
         ('FS', 'Ferretería San José', 'Depósito · 10:05', 'Q 550.00')]


def ultimos_pagos(n=5):
    filas = ''.join(T('<div class="pag"><span class="avt"><<a>></span><div style="flex:1;min-width:0"><b class="el" style="display:block;font-size:13px"><<t>></b><div class="m2 el"><<d>></div></div><b class="num" style="font-size:13px">+<<v>></b></div>', a=a, t=t, d=d, v=v) for a, t, d, v in PAGOS[:n])
    return T('''<section class="gc" style="padding:12px 16px;gap:0;min-width:0"><div class="hdr"><h2>Últimos pagos</h2><div class="segb" style="padding:2px"><button class="ts on" style="padding:4px 9px;font-size:12px">Todos</button><button class="ts" style="padding:4px 9px;font-size:12px">Registrados</button><button class="ts" style="padding:4px 9px;font-size:12px">Anulados</button></div></div><<f>>
<button class="lnk" style="align-self:flex-start;margin-top:6px">Ver todos los pagos<i:der:13></button></section>''', f=filas)


GTC = '<div class="segb" style="padding:2px;flex:0 0 auto"><button class="ts on" style="padding:4px 8px;font-size:12px" aria-label="Gráfica"><i:rep:13></button><button class="ts" style="padding:4px 8px;font-size:12px" aria-label="Tabla"><i:menu:13></button></div>'


def compacta(hallazgo, ley, svg, extra=''):
    """La tarjeta compacta de Inicio aprobada el 11 dic (igual que en graficas.py)."""
    return T('<section class="gc" style="padding:12px 14px;gap:6px"><div style="display:flex;align-items:center;gap:10px;min-width:0"><h2 class="ct el" style="flex:1;font-size:14px" title="<<h>>"><<h>></h2><<l>><<g>></div><div style="position:relative"><<s>><<x>></div></section>',
             h=hallazgo, l=ley, g=GTC, s=svg, x=extra)


GR_A = compacta('Diciembre: cobrado el 62 % de lo facturado', leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')]),
                columnas(MES12, [('Facturado', FACT12, '--c1'), ('Cobrado', COBR12, '--c2')], W=540, H=150))
GR_B = compacta('Diciembre: 911 facturas y 566 pagos', leyenda([('Facturas', '--c1'), ('Pagos', '--c2')]),
                columnas(MES12, [('Facturas', FACTN12, '--c1'), ('Pagos', PAGN12, '--c2')], W=540, H=150))
GRAFICAS = '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px">' + GR_A + GR_B + '</div>'


OJO = ('<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" class="bn-ojo">'
       '<path d="M5 42 C14.5 27 49.5 27 59 42 C49.5 57 14.5 57 5 42 Z"/><circle cx="32" cy="42" r="6.4"/>'
       '<path d="M22.75 25.98 A18.5 18.5 0 0 1 41.25 25.98"/><path d="M19.12 20.57 A25 25 0 0 1 44.88 20.57"/><path d="M15.31 15.29 A31.5 31.5 0 0 1 48.69 15.29"/></svg>')


def titulo(sub_extra=' · Datos al 16/12, 11:31'):
    """Bienvenida en degradado compacta (pedido del PM, 16 dic: «el degradado se ve bien, sería de mantenerlo pero
    compactarlo»): 80 px en lugar de 180, saludo y fecha con la empresa; sin el botón Cobrar (está en el encabezado)."""
    return T('''<section class="bn" aria-labelledby="t-bn"><<o>><div style="min-width:0;flex:1;position:relative"><h1 id="t-bn">Buenos días, Angel</h1><div class="bn-s"><<h>> · <<e>><<x>> <button class="bn-ib" aria-label="Actualizar el tablero" title="Actualizar el tablero"><i:refresh:13></button></div></div>
<button class="bn-ib" style="width:34px;height:34px;position:relative" aria-label="Ayuda: Inicio" title="Ayuda: Inicio"><i:ayuda:17></button><button class="bn-ib" style="width:34px;height:34px;position:relative" aria-label="Tema" title="Tema claro u oscuro" onClick="{{tTema}}"><i:luna:17></button></section>''', o=OJO, h=HOY_T, e=EMPRESA_D, x=sub_extra)


def grid4(*cards):
    return '<div class="dg" style="grid-template-columns:repeat(%d,minmax(0,1fr))">%s</div>' % (len(cards), ''.join(cards))


def fila2(a, b, cols='minmax(0,1.3fr) minmax(0,1fr)'):
    return '<div class="dg" style="grid-template-columns:%s;align-items:start">%s%s</div>' % (cols, a, b)


# ---------------------------------------------------------------------------------------------
# Estados del escritorio
# ---------------------------------------------------------------------------------------------
def skl_card():
    return ('<section class="tk"><div class="tkh"><span class="skl" style="width:30px;height:30px;border-radius:10px"></span><span class="skl" style="width:90px;height:12px"></span></div>'
            '<span class="skl" style="width:60%;height:26px"></span><span class="skl" style="width:40%;height:14px;border-radius:99px"></span><span class="skl" style="width:90%;height:10px"></span>'
            '<div class="tkl"><div><span class="skl" style="width:45%;height:10px"></span></div><div><span class="skl" style="width:55%;height:10px"></span></div></div></section>')


def skl_list(n=4, titulo_='Para hoy'):
    return ('<section class="gc" style="padding:12px 16px;gap:0"><div class="hdr"><h2>%s</h2></div>' % titulo_ +
            ''.join('<div class="pend"><span class="skl" style="width:32px;height:32px;border-radius:10px"></span><div style="flex:1;display:flex;flex-direction:column;gap:6px"><span class="skl" style="width:55%;height:11px"></span><span class="skl" style="width:75%;height:9px"></span></div></div>' for _ in range(n)) + '</section>')


ERROR_RESUMEN = T('''<div class="alr" role="alert"><span class="ico er"><i:alerta:16></span><div style="flex:1;min-width:0"><b>No se pudieron leer los indicadores</b><div class="t">El servidor no respondió (503). No mostramos cobro, cartera ni servicios hasta poder leerlos.</div></div><button class="btn"><i:refresh:13>Reintentar</button></div>''')

RED_ERROR = T('''<section class="tk"><div class="tkh"><span class="ico er"><i:router:16></span>Red<a class="lnk">Ver<i:der:13></a></div>
<div class="vac" style="flex:1"><span class="ico er" style="width:34px;height:34px;border-radius:999px"><i:alerta:16></span><b style="color:inherit">No se pudo leer el estado de los routers</b><span>Sin números hasta poder leerlos.</span><button class="btn"><i:refresh:13>Reintentar</button></div></section>''')

VACIO = T('''<section class="gc" style="padding:24px;align-items:center;text-align:center;gap:8px"><span class="ico nf" style="width:44px;height:44px;border-radius:14px"><i:tend:20></span>
<b style="font-size:15px">Aquí verás cobro, cartera, servicios y red</b><span class="cs" style="max-width:520px">Todavía no hay facturas ni servicios en Redes del Valle. Los indicadores aparecen solos cuando se crea el primer servicio y se emiten las primeras facturas.</span>
<div style="display:flex;gap:8px;margin-top:6px"><button class="btn p"><i:cli:14>Nuevo cliente</button><button class="btn"><i:traer:14>Importar datos</button></div></section>''')

ESC = {
    'datos': titulo() + grid4(K_COBRO, K_CART, K_SERV, K_RED) + fila2(para_hoy(PEND_A), ultimos_pagos()) + GRAFICAS,
    'cargando': titulo(' · Cargando…') + grid4(skl_card(), skl_card(), skl_card(), skl_card()) + fila2(skl_list(4), skl_list(5, 'Últimos pagos')) +
                '<div class="dg" style="grid-template-columns:1fr 1fr"><span class="skl" style="height:200px;border-radius:18px"></span><span class="skl" style="height:200px;border-radius:18px"></span></div>',
    'error': titulo('') + ERROR_RESUMEN + fila2(para_hoy(PEND_A), ultimos_pagos()),
    'parcial': titulo() + grid4(K_COBRO, K_CART, K_SERV, RED_ERROR) + fila2(para_hoy(PEND_A[1:]), ultimos_pagos()) + GRAFICAS,
    'vacio': titulo('') + VACIO + fila2(para_hoy([], 0).replace('</section>', T('<div class="vac"><span class="ico ok" style="width:34px;height:34px;border-radius:999px"><i:check:16></span><b style="color:inherit">Todo al día</b><span>Nada pendiente por ahora.</span></div></section>')),
                                        ultimos_pagos(0).replace('<button class="lnk"', '<div class="vac">Los pagos que se registren aparecen aquí.</div><button class="lnk"')),
}
cuerpo_e = ''.join(T('<div style="display:{{e.<<k>>.v}};flex-direction:column;gap:12px;flex:1;min-height:0">', k=k) + v + '</div>' for k, v in ESC.items())
NOTA_E = nota('Estado', 'e', [('datos', 'Con datos'), ('cargando', 'Cargando'), ('error', 'Error'), ('parcial', 'Falla una parte'), ('vacio', 'Empresa nueva')], 'right:28px;left:auto;bottom:28px;top:auto;width:300px')
tablero('Dashboard1216.dc.html', 'Dashboard · propuesta 16 dic: totales por tema (Cobro, Cartera, Clientes y servicios, Red) con tendencia, «Para hoy» y «Últimos pagos», gráficas de 12 meses abajo (estado {"e":"datos"|"cargando"|"error"|"parcial"|"vacio"})',
        shell2('home', ['Inicio'], cuerpo_e, NOTAS(NOTA_E)), tlogic({'e': (['datos', 'cargando', 'error', 'parcial', 'vacio'], 'datos')}, None, SIN_NOTAS), css=CSS_D, h=1040)

# ---------------------------------------------------------------------------------------------
# Por rol
# ---------------------------------------------------------------------------------------------
P_SOP = [PEND_A[0], ('wa', 'reloj', '12 promesas vencen hoy', 'Q 3,180 · se cortan a las 18:00 si no pagan', 'Ver', ''),
         ('nf', 'wifi', '3 servicios con caídas repetidas', '3 caídas en 60 minutos · Zona Norte', 'Ver', '')]
P_CONTA = [PEND_A[3], ('wa', 'banco', '5 movimientos del banco por conciliar', 'Banrural monetaria · desde el 12 dic', 'Conciliar', ''),
           ('nf', 'caja', '2 cajas por depositar', 'Q 7,950 en custodia', 'Ver', '')]
P_CAJ = [PEND_A[3], PEND_A[1], PEND_A[2]]
K_RED_SOP = K_RED
K_SERV_SOP = tk('wifi', 'cy', 'Servicios', 'Ver', '1,284', 'activos', '', ped_d('conteo con servicios.ver'), [('Instalaciones pendientes', '6'), ('Clientes al día', '1,203 de 1,277')], extra=partes(EST, 10) + est_html)
NOTA_ROL = lambda txt: T('<div class="av2 nf" style="font-size:12.5px"><i:info:16><span><<t>></span></div>', t=txt)
ROLES = {
    'admin': NOTA_ROL('<b>Admin y dueño</b> · panel financiero (decisión 2): las 4 tarjetas arriba, luego «Para hoy» con todo lo pendiente (también fallas del sistema) y las gráficas.') +
             grid4(K_COBRO, K_CART, K_SERV, K_RED) + fila2(para_hoy(PEND_A), ultimos_pagos()) + GRAFICAS,
    'contabilidad': NOTA_ROL('<b>Contabilidad</b> · Día a día: «Para hoy» primero; tiene <span class="mono">reportes.ver</span>, así que ve Cobro, Cartera y Servicios. Sin <span class="mono">routers.ver</span> no ve Red.') +
                    fila2(para_hoy(P_CONTA), ultimos_pagos(3)) + grid4(K_COBRO, K_CART, K_SERV),
    'soporte': NOTA_ROL('<b>Soporte</b> · Día a día: «Para hoy» con routers, promesas y caídas; Red con <span class="mono">routers.ver</span>. Sin <span class="mono">reportes.ver</span> no ve Cobro ni Cartera.') +
               fila2(para_hoy(P_SOP), ultimos_pagos(3)) + '<div class="dg" style="grid-template-columns:repeat(4,minmax(0,1fr))">' + K_RED_SOP + K_SERV_SOP + '</div>',
    'lectura': NOTA_ROL('<b>Lectura</b> · ve lo mismo que admin, sin botones que cambien algo: «Para hoy» lleva solo la flecha para ver, y no aparece la falla de colas (no tiene <span class="mono">sistema.ver_salud</span>).') +
               grid4(K_COBRO, K_CART, K_SERV, K_RED) + fila2(para_hoy(PEND_A[:4], accion=False), ultimos_pagos()) + GRAFICAS,
    'cajero': NOTA_ROL('<b>Cajero</b> · sigue entrando directo a su caja (sin cambio). Si abre Inicio: «Para hoy» con comprobantes y promesas, y los últimos pagos. Sin <span class="mono">reportes.ver</span> no ve totales.') +
              fila2(para_hoy(P_CAJ), ultimos_pagos()),
}
cuerpo_r = ''.join(T('<div style="display:{{rol.<<k>>.v}};flex-direction:column;gap:12px;flex:1;min-height:0">', k=k) + titulo() + v + '</div>' for k, v in ROLES.items())
NOTA_R = nota('Rol', 'rol', [('admin', 'Admin'), ('contabilidad', 'Contabilidad'), ('soporte', 'Soporte'), ('lectura', 'Lectura'), ('cajero', 'Cajero')], 'right:28px;left:auto;bottom:28px;top:auto;width:300px')
tablero('Dashboard1216Roles.dc.html', 'Dashboard · qué ve cada rol: cada tarjeta solo con su permiso; admin y dueño con el panel financiero arriba, los demás con «Para hoy» primero (estado {"rol":"admin"|"contabilidad"|"soporte"|"lectura"|"cajero"})',
        shell2('home', ['Inicio'], cuerpo_r, NOTAS(NOTA_R)), tlogic({'rol': (['admin', 'contabilidad', 'soporte', 'lectura', 'cajero'], 'admin')}, None, SIN_NOTAS), css=CSS_D, h=1040)

# ---------------------------------------------------------------------------------------------
# Teléfono: una columna, lo que hay que atender arriba
# ---------------------------------------------------------------------------------------------
def tkm(ico, icls, tema, valor, unidad, tend, linea, cls='', sp='', extra=''):
    return T('''<section class="tk <<c>>" style="padding:12px 14px;gap:6px"><div class="tkh"><span class="ico <<ic>>"><i:<<i>>:15></span><<t>><a class="lnk"><i:der:15></a></div>
<div class="tkv"><div style="display:flex;flex-direction:column;gap:3px;min-width:0"><div style="display:flex;align-items:baseline;gap:6px"><b style="font-size:23px"><<v>></b><span class="u"><<u>></span></div><div><<tr>></div></div><<sp>></div><<x>><div class="tks"><<l>></div></section>''',
             c=cls, ic=icls, i=ico, t=tema, v=valor, u=unidad, tr=tend, sp=sp, x=extra, l=linea)


M_COBRO = tkm('cob', 'ok', 'Cobro', 'Q 185,010', 'dic.', trd('bien', 'tend', '+2.4 %'), 'El 62 % de lo facturado · hoy Q 14,380', sp=spark(COBR12[:-1] + [256.0], '--c2', w=96, h=30),
              extra='<span class="bar" style="height:6px"><i style="width:62%;background:var(--c1)"></i></span>')
M_CART = tkm('reloj', 'wa', 'Cartera', 'Q 84,620', 'vencido', trd('mal', 'tend', '+6.4 %') + ' ' + ped_d('tendencia'), '218 facturas · 38 promesas activas', cls='aw', sp=spark(CART12, '--c4', w=96, h=30))
M_SERV = tkm('wifi', 'cy', 'Clientes y servicios', '1,284', 'activos', trd('bien', 'tend', '+13 en el mes'), '', sp=spark(ACT12, '--c2', w=96, h=30), extra=partes(EST, 8) + est_html)
M_RED = tkm('router', 'er', 'Red', '11 de 12', 'en línea', trd('mal', 'x', '1 sin respuesta'), 'MK Norte no responde desde las 09:14', cls='at')
M_GRAF = T('''<section class="gc" style="padding:12px;gap:6px">
  <div style="display:flex;align-items:center;gap:8px"><b style="flex:1;font-size:13.5px" class="el">Diciembre: cobrado el 62 %</b><div class="segb" style="padding:2px"><button class="ts on" style="padding:4px 9px;font-size:12px">Montos</button><button class="ts" style="padding:4px 9px;font-size:12px">Conteos</button></div></div>
  <<l>><<c>></section>''', l=leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')]), c=columnas(MES12[-6:], [('Facturado', FACT12[-6:], '--c1'), ('Cobrado', COBR12[-6:], '--c2')], W=330, H=110, ml=30))
mt_d = T('''<section class="bn m" aria-labelledby="t-bnm"><<o>><h1 id="t-bnm" style="flex:1;min-width:0;position:relative" class="el">Buenos días, Angel <span style="font-weight:500;font-size:13px;color:rgba(255,255,255,.9)">· mié 16 dic</span></h1><button class="bn-ib" style="width:36px;height:36px;position:relative" aria-label="Tema" onClick="{{tTema}}"><i:luna:17></button></section>''', o=OJO)
MOV = {
    'datos': para_hoy(PEND_A, max_=3).replace('padding:12px 16px', 'padding:10px 12px') + M_COBRO + M_CART + M_SERV + M_RED + M_GRAF + ultimos_pagos(3),
    'cargando': skl_list(3) + skl_card() + skl_card() + skl_card(),
    'error': para_hoy(PEND_A, max_=3).replace('padding:12px 16px', 'padding:10px 12px') + ERROR_RESUMEN.replace('<div class="alr" role="alert">', '<div class="alr" role="alert" style="flex-wrap:wrap">') + ultimos_pagos(3),
}
cuerpo_m = ''.join(T('<div style="display:{{e.<<k>>.v}};flex-direction:column;gap:10px">', k=k) + v + '</div>' for k, v in MOV.items())
tablero('Dashboard1216Movil.dc.html', 'Dashboard · teléfono: una columna con «Para hoy» arriba (3 y «Ver 2 más»), luego Cobro, Cartera, Clientes y servicios, Red, una gráfica corta y los últimos pagos (estado {"e":"datos"|"cargando"|"error"})',
        mfr(mt_d, cuerpo_m, '', 'home'), tlogic({'e': (['datos', 'cargando', 'error'], 'datos')}), css=CSS_D + '.movil .tk .tkh .lnk{margin-left:auto}', movil=True)

# ---------------------------------------------------------------------------------------------
# Hoy vs propuesta, con cada cambio
# ---------------------------------------------------------------------------------------------
def blk(cls, txt, sub, h, n=''):
    return T('<div class="blk <<c>>" style="height:<<h>>px"><span style="display:flex;gap:6px;align-items:center"><<n>><<t>></span><small><<s>></small></div>', c=cls, h=h, t=txt, s=sub, n=(T('<span class="num2"><<n>></span>', n=n) if n else ''))


def fila_b(*bs, cols=None):
    return '<div style="display:grid;grid-template-columns:%s;gap:6px">%s</div>' % (cols or 'repeat(%d,minmax(0,1fr))' % len(bs), ''.join(bs))


HOY_B = ('<div style="display:flex;flex-direction:column;gap:6px">' +
         blk('bk-in', 'Bienvenida en degradado', 'saludo, Cobrar, Revisar comprobantes · 180 px', 72, '1') +
         fila_b(blk('bk-gr', 'Facturado', 'caja en caja', 92), blk('bk-gr', 'Cobros hoy', '', 92), blk('bk-gr', 'Cartera', 'sin tendencia', 92), blk('bk-gr', 'Promesas', 'sin tendencia', 92)) +
         fila_b(blk('bk-gr', 'Gráfica montos', '150 px', 70), blk('bk-gr', 'Gráfica conteos', '150 px', 70)) +
         fila_b(blk('bk-gr', 'Últimos pagos', '', 110), blk('bk-gr', 'Accesos rápidos', 'repite el encabezado', 110, '4'), cols='2fr 1fr') +
         fila_b(blk('bk-gr', 'Salud del sistema', 'repite «Sistema»', 90, '5'), blk('bk-gr', 'Registro', '', 90), cols='2fr 1fr') +
         blk('bk-ro', 'Servicios por estado', 'los 4 totales en una fila, al final de la página: la queja del PM', 64, '2') + '</div>')
PROP_B = ('<div style="display:flex;flex-direction:column;gap:6px">' +
          blk('bk-in', 'Bienvenida en degradado, compacta', 'saludo, fecha y empresa · 80 px; sin Cobrar', 40, '1') +
          fila_b(blk('bk-in', 'Cobro', 'con tendencia', 120, '3'), blk('bk-am', 'Cartera', 'con tendencia', 120, '3'), blk('bk-ci', 'Servicios', 'aquí van los 4 estados', 120, '2'), blk('bk-gr', 'Red', 'routers', 120, '6')) +
          fila_b(blk('bk-am', 'Para hoy', 'lo pendiente, rojo primero', 150, '5'), blk('bk-gr', 'Últimos pagos', 'sin cambio', 150), cols='1.3fr 1fr') +
          fila_b(blk('bk-gr', 'Gráfica montos', '150 px', 70, '7'), blk('bk-gr', 'Gráfica conteos', '150 px', 70)) + '</div>')
CAMBIOS = [
    ('1', 'La bienvenida en degradado se queda, compacta.', 'Respuesta del PM (16 dic): «el degradado se ve bien, sería de mantenerlo pero compactarlo». Pasa de 180 a 80 px (52 px en el teléfono, en una línea), con el saludo, la fecha y la empresa; sin el botón Cobrar, que ya está en el encabezado.'),
    ('2', '«Servicios por estado» deja de ser una franja al final.', 'Sus 4 totales entran en la tarjeta «Clientes y servicios»: barra de partes y los estados como enlaces a la lista filtrada. Esta tarjeta no estaba en ningún tablero aprobado; quedó sola abajo cuando la PR #414 subió las gráficas.'),
    ('3', 'Los indicadores se agrupan por tema, con tendencia.', 'Cobro (cobrado, % de lo facturado, hoy), Cartera (vencido, promesas, +60 días), Clientes y servicios, Red. Cada uno con su número grande, la flecha contra el periodo anterior y la línea de 12 meses. Sin cajas dentro de la tarjeta (auditoría 30 nov, regla 1).'),
    ('4', '«Accesos rápidos» sale de Inicio.', 'Son los mismos de la cápsula del encabezado (Alt+1…9) y del «Más».'),
    ('5', '«Salud del sistema» y «Registro» salen de Inicio.', 'Lo que falla entra en «Para hoy» (rojo primero) y el detalle sigue en «Sistema» del encabezado.'),
    ('6', 'Tarjeta nueva «Red».', 'Routers en línea con el que no responde; con una falla, barra roja a la izquierda. Sale de GET /routers (en_linea); «conectados ahora» necesita un conteo ◆.'),
    ('7', 'Las gráficas de 12 meses bajan a la tercera fila.', 'Las tarjetas ya traen la tendencia; así «Para hoy» se ve sin bajar en 1280×800.'),
]
cam_html = ''.join(T('<div class="cam"><span class="num2"><<n>></span><div><b><<t>></b><div class="m2" style="font-size:12px;line-height:1.45"><<d>></div></div></div>', n=n, t=t, d=d) for n, t, d in CAMBIOS)
cambios = T('''<div style="display:grid;grid-template-columns:390px 390px minmax(0,1fr);gap:14px;flex:1;min-height:0">
<section class="gc" style="gap:8px"><div class="hdr" style="padding:0"><h2>Hoy en el panel</h2><span class="b er">2½ pantallas de alto</span></div><<h>></section>
<section class="gc" style="gap:8px"><div class="hdr" style="padding:0"><h2>Propuesta</h2><span class="b ok">«Para hoy» sin bajar</span></div><<p>></section>
<section class="gc sc" style="gap:0"><div class="hdr"><h2>Qué cambia y por qué</h2></div><<c>></section>
</div>''', h=HOY_B, p=PROP_B, c=cam_html)
tablero('Dashboard1216Cambios.dc.html', 'Dashboard · hoy en el panel contra la propuesta, con cada cambio numerado y su motivo',
        shell2('home', ['Inicio'], head('Dashboard: hoy y propuesta', 'Propuesta del 16 dic 2026 · pendiente de aprobar', TEMA_HINT) + cambios), tlogic({}), css=CSS_D, h=960)


# =====================================================================================
# Contadores integrados (pedido del PM, 16 dic: «además los contadores se pueden mejorar, integrarlos»)
#   Dashboard1216VarA (+Movil)  A: los 4 contadores dentro de la franja en degradado (máx. 120 px), detalle en tarjetas bajas
#   Dashboard1216VarB (+Movil)  B: franja de 80 px solo con el saludo y los 4 contadores en una sola tarjeta con divisores
# Contraste: texto blanco sobre #4F46E5 (6.3:1), #4338CA (7.9:1) y #0E7490 (5.4:1); en oscuro #4338CA, #3730A3, #155E75
# (≥ 7:1). Las etiquetas van en blanco al 92 % (≥ 4.6:1 sobre el tramo más claro). Las alertas, en cápsula blanca con
# texto #B91C1C (6.5:1) o #B45309 (5.0:1); en oscuro, cápsula #0F172A con #F87171 o #FBBF24.
# =====================================================================================
CSS_V = """
.bn.a{height:120px;padding:0 10px 0 22px;gap:0}
.bn.a .sal{width:250px;flex:0 0 auto;position:relative;min-width:0}
.cts{flex:1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));height:100%;align-items:center;position:relative;min-width:0}
.ct2{display:flex;flex-direction:column;gap:3px;padding:10px 14px;margin:14px 0;border-left:1px solid rgba(255,255,255,.28);color:#fff;text-decoration:none;border-radius:0 12px 12px 0;min-width:0;cursor:pointer}
.ct2:hover{background:rgba(255,255,255,.10)}
.ct2 .l{font-size:12.5px;color:rgba(255,255,255,.92);display:flex;align-items:center;gap:6px;white-space:nowrap}
.ct2 b{font-size:24px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.1;white-space:nowrap}
.ct2 .t{font-size:12px;color:#fff;display:flex;align-items:center;gap:4px;white-space:nowrap;font-weight:600}
.ct2 .t span{font-weight:400;color:rgba(255,255,255,.92)}
.pil{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px;font-size:12px;font-weight:700;background:#fff;white-space:nowrap}
.ct2 .t span.pil{font-weight:700}.ct2 .t span.pil.er{color:#B91C1C}.ct2 .t span.pil.wa{color:#B45309}
.osc .ct2 .t span.pil{background:#0F172A}.osc .ct2 .t span.pil.er{color:#F87171}.osc .ct2 .t span.pil.wa{color:#FBBF24}
.bn.am{height:auto;flex-direction:column;align-items:stretch;padding:12px 12px 12px 14px;margin:10px 12px 2px;border-radius:18px;gap:8px;flex:0 0 auto}
.bn.am .cts{grid-template-columns:1fr 1fr;height:auto;gap:8px}
.bn.am .ct2{margin:0;padding:8px 10px;border-left:0;border-radius:12px;background:rgba(255,255,255,.10)}
.bn.am .ct2 b{font-size:20px}
.dt{background:#fff;border:1px solid #E6E8F0;border-radius:16px;box-shadow:0 10px 30px rgba(15,23,42,.06);padding:10px 14px;display:flex;flex-direction:column;gap:6px;min-width:0;position:relative;overflow:hidden}
.dt .tkh{font-size:13px}.dt .tkh .ico{width:26px;height:26px;border-radius:9px}
.osc .dt{background:#121A2B;border-color:#1E2638;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.uno{background:#fff;border:1px solid #E6E8F0;border-radius:18px;box-shadow:0 10px 30px rgba(15,23,42,.06);display:grid;grid-template-columns:repeat(4,minmax(0,1fr));overflow:hidden}
.uno .tk{border:0;border-radius:0;box-shadow:none;background:transparent;border-left:1px solid #EEF0F5}
.uno .tk:first-child{border-left:0}
.osc .uno{background:#121A2B;border-color:#1E2638;box-shadow:0 10px 30px rgba(0,0,0,.35)}.osc .uno .tk{border-color:#1E2638;background:transparent}
.uno.m{grid-template-columns:1fr 1fr;flex:0 0 auto}
.uno.m .tk:nth-child(3){border-left:0}.uno.m .tk:nth-child(n+3){border-top:1px solid #EEF0F5}
.osc .uno.m .tk:nth-child(n+3){border-top-color:#1E2638}
.uno.m .tkv>svg{display:none!important}.uno.m .dped{display:none}
.bn .ct2 .edo a b{font-size:11.5px;letter-spacing:0}
.bn.a .sal{width:220px}
.bn.a .cts{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.45fr) minmax(0,.95fr)}
.ct2.sv{cursor:default}.ct2.sv:hover{background:transparent}
.ct2 a.nm{color:#fff;text-decoration:none;display:flex;align-items:baseline;gap:6px;border-radius:8px}
.ct2 a.nm:hover b{text-decoration:underline}
.ct2 a.nm span{font-size:12px;font-weight:600}
.edo{display:flex;gap:4px;flex-wrap:wrap}
.edo a{display:inline-flex;align-items:center;gap:5px;color:#fff;text-decoration:none;font-size:11.5px;border-radius:999px;padding:1px 7px 1px 6px;background:rgba(255,255,255,.12);white-space:nowrap}
.edo a:hover{background:rgba(255,255,255,.22)}.edo a b{font-size:11.5px;font-weight:700;letter-spacing:0}
.edo a i{width:7px;height:7px;border-radius:99px;display:inline-block}
.bn.am .edo a{font-size:11px;padding:1px 6px}
.uno.m .est a{font-size:11px;padding:1px 6px}
.bn.am,.movil .bn.m{margin-bottom:10px}
"""


def ct2(icono, etiqueta, valor, tend, alerta=''):
    return T('<a class="ct2" href="#" aria-label="<<e>>: <<v>>. Ver detalle"><span class="l"><i:<<i>>:14><<e>></span><b><<v>></b><span class="t"><<tr>></span></a>',
             i=icono, e=etiqueta, v=valor, tr=(alerta or tend))


EDO = [('Limitados', 46, '#FBBF24'), ('Cortados', 37, '#FCA5A5'), ('Retirados', 112, '#CBD5E1')]
# Servicios por estado dentro del contador: el número abre los activos y cada estado abre su lista filtrada.
CT_SERV = T('<div class="ct2 sv"><span class="l"><i:wifi:14>Servicios por estado</span>'
            '<a class="nm" href="#" aria-label="1,284 servicios activos. Ver la lista"><b>1,284</b><span>activos <i:tend:11>+13</span></a>'
            '<span class="edo">' + ''.join(T('<a href="#" aria-label="<<v>> <<n>>. Ver la lista"><i style="background:<<c>>"></i><b><<v>></b> <<n>></a>', v=v, n=n.lower(), c=c) for n, v, c in EDO) + '</span></div>')
CTS = [ct2('cob', 'Cobrado en diciembre', 'Q 185,010', T('<i:tend:12>+2.4 %<span>· 62 % de lo facturado</span>')),
       ct2('reloj', 'Cartera vencida', 'Q 84,620', '', T('<span class="pil wa"><i:tend:12>+6.4 % vs. nov.</span>')),
       CT_SERV,
       ct2('router', 'Routers en línea', '11 de 12', '', T('<span class="pil er"><i:x:12>1 sin respuesta</span>'))]
CTS_M = [ct2('cob', 'Cobrado dic.', 'Q 185,010', T('<i:tend:12>+2.4 %<span>· 62 %</span>')),
         ct2('reloj', 'Cartera vencida', 'Q 84,620', '', T('<span class="pil wa"><i:tend:12>+6.4 %</span>')),
         CT_SERV.replace('Servicios por estado', 'Servicios'),
         ct2('router', 'Routers', '11 de 12', '', T('<span class="pil er"><i:x:12>1 caído</span>'))]

BANNER_A = T('<section class="bn a" aria-labelledby="t-bna"><<o>><div class="sal"><h1 id="t-bna">Buenos días, Angel</h1>'
             '<div class="bn-s" style="flex-wrap:wrap;white-space:normal">Miércoles 16 de diciembre<br>Redes del Valle · 11:31 <button class="bn-ib" aria-label="Actualizar el tablero"><i:refresh:13></button></div></div>'
             '<div class="cts"><<c>></div><div style="display:flex;flex-direction:column;gap:4px;position:relative;padding-left:6px">'
             '<button class="bn-ib" style="width:32px;height:32px" aria-label="Ayuda: Inicio"><i:ayuda:16></button><button class="bn-ib" style="width:32px;height:32px" aria-label="Tema" onClick="{{tTema}}"><i:luna:16></button></div></section>',
             o=OJO.replace('class="bn-ojo"', 'class="bn-ojo" style="right:60px;top:-12px;height:150px;width:150px;opacity:.14"'), c=''.join(CTS))
BANNER_AM = T('<section class="bn am" aria-labelledby="t-bnam"><<o>><div style="display:flex;align-items:center;gap:8px;position:relative">'
              '<h1 id="t-bnam" style="flex:1;min-width:0;font-size:16px" class="el">Buenos días, Angel <span style="font-weight:500;font-size:13px;color:rgba(255,255,255,.92)">· mié 16 dic</span></h1>'
              '<button class="bn-ib" style="width:36px;height:36px" aria-label="Tema" onClick="{{tTema}}"><i:luna:17></button></div><div class="cts"><<c>></div></section>',
              o=OJO.replace('class="bn-ojo"', 'class="bn-ojo" style="right:30px;top:-16px;height:90px;width:90px"'), c=''.join(CTS_M))


def dt(ico, icls, tema, cuerpo, filas, cls=''):
    fl = ''.join(T('<div><span><<a>></span><b><<b>></b></div>', a=a, b=b) for a, b in filas)
    return T('<section class="dt <<c>>"><div class="tkh"><span class="ico <<ic>>"><i:<<i>>:14></span><<t>><a class="lnk">Ver<i:der:13></a></div><<x>><div class="tkl" style="margin-top:0"><<f>></div></section>',
             c=cls, ic=icls, i=ico, t=tema, x=cuerpo, f=fl)


def esp(vals, var, txt):
    return '<div style="display:flex;align-items:center;gap:8px"><span class="tks" style="flex:1">%s</span>%s</div>' % (txt, spark(vals, var, w=120, h=30))


DET_A = grid4(
    dt('cob', 'ok', 'Cobro', esp(COBR12[:-1] + [256.0], '--c2', 'Cobrado · 12 meses') + '<span class="bar" style="height:5px"><i style="width:62%;background:var(--c1)"></i></span>',
       [('Hoy', 'Q 14,380 · 61 pagos'), ('Faltan del mes', 'Q 113,390')]),
    dt('reloj', 'wa', 'Cartera', esp(CART12, '--c4', 'Vencido · 12 meses ' + ped_d('')), [('Promesas activas', '38 · Q 9,840'), ('Más de 60 días', 'Q 24,270')], cls='aw'),
    dt('wifi', 'cy', 'Clientes y servicios', esp(ACT12, '--c2', 'Activos · 12 meses') + partes(EST, 6), [('Clientes al día', '1,203 de 1,277'), ('Altas y bajas del mes', '21 · 8')]),
    dt('router', 'er', 'Red', '<div class="tks"><b style="color:inherit">MK Norte</b> no responde desde las 09:14 · 96 servicios</div>',
       [('Conectados ahora', '1,262 ' + ped_d('')), ('RADIUS y cortes', chip('ok', 'check', 'Bien'))], cls='at'))
VAR_A = BANNER_A + DET_A + fila2(para_hoy(PEND_A), ultimos_pagos()) + GRAFICAS


def nota_v(txt):
    return '<div style="display:{{nn}}">' + T('<div class="nota" style="right:28px;left:auto;bottom:28px;top:auto;width:330px"><<t>></div>', t=txt) + '</div>'


tablero('Dashboard1216VarA.dc.html', 'Dashboard · variante A (recomendada): los 4 contadores dentro de la franja en degradado (120 px), con tendencia y alerta solo si hay que atender; el detalle de cada tema en tarjetas bajas sin repetir el número',
        shell2('home', ['Inicio'], '<div style="display:flex;flex-direction:column;gap:12px;flex:1;min-height:0">' + VAR_A + '</div>',
               nota_v('<b>Variante A</b> · Cada contador abre su detalle. Debajo, una tarjeta baja por tema con lo que el contador no dice: la línea de 12 meses, los estados del servicio y qué router falla.')),
        tlogic({}, None, SIN_NOTAS), css=CSS_D + CSS_V, h=1040)

UNO = '<div class="uno">' + (K_COBRO + K_CART + K_SERV + K_RED) + '</div>'
VAR_B = titulo() + UNO + fila2(para_hoy(PEND_A), ultimos_pagos()) + GRAFICAS
tablero('Dashboard1216VarB.dc.html', 'Dashboard · variante B: franja en degradado de 80 px solo con el saludo y, debajo, los 4 contadores en una sola tarjeta con divisores (un bloque, no cuatro cajas)',
        shell2('home', ['Inicio'], '<div style="display:flex;flex-direction:column;gap:12px;flex:1;min-height:0">' + VAR_B + '</div>',
               nota_v('<b>Variante B</b> · Un solo bloque con 4 columnas separadas por una línea: cada tema con su número, tendencia, línea de 12 meses y dos filas de detalle.')),
        tlogic({}, None, SIN_NOTAS), css=CSS_D + CSS_V, h=1040)

MOV_A = para_hoy(PEND_A, max_=3).replace('padding:12px 16px', 'padding:10px 12px') + M_GRAF + ultimos_pagos(3)
tablero('Dashboard1216VarAMovil.dc.html', 'Dashboard · variante A en el teléfono: saludo de una línea y los 4 contadores en 2×2 dentro de la franja; luego «Para hoy», la gráfica y los últimos pagos',
        mfr(BANNER_AM, MOV_A, '', 'home'), tlogic({}), css=CSS_D + CSS_V, movil=True)

M_UNO = '<div class="uno m">' + ''.join(x.replace('<section class="tk', '<section style="padding:10px 12px;gap:4px" class="tk', 1) for x in [
    M_COBRO, M_CART, M_SERV.replace('Clientes y servicios', 'Servicios'), M_RED.replace('MK Norte no responde desde las 09:14', 'MK Norte no responde')]) + '</div>'
M_UNO = M_UNO.replace('font-size:23px', 'font-size:19px')
MOV_B = M_UNO + para_hoy(PEND_A, max_=3).replace('padding:12px 16px', 'padding:10px 12px') + M_GRAF + ultimos_pagos(3)
tablero('Dashboard1216VarBMovil.dc.html', 'Dashboard · variante B en el teléfono: franja de una línea y los 4 contadores en una sola tarjeta 2×2 con divisores; luego «Para hoy», la gráfica y los últimos pagos',
        mfr(mt_d, MOV_B, '', 'home'), tlogic({}), css=CSS_D + CSS_V, movil=True)


# =====================================================================================
# VERSIÓN FINAL · aprobada por el PM el 16 dic 2026
# «La B, pero separada, además la salud del router abajo también junto a la salud del sistema, lo que sí veo mal es
# que no tengan el mismo alto algunas cards».
#   Dashboard1216Final       escritorio (estado e = datos | cargando | error | parcial | vacio)
#   Dashboard1216FinalMovil  teléfono, una columna (estado e = datos | cargando | error)
# Franja en degradado de 80 px con el saludo; 4 contadores en tarjetas separadas del mismo alto; «Para hoy» y
# «Últimos pagos»; las dos gráficas; al fondo «Salud del sistema» y «Salud de los routers», del mismo alto.
# Regla de alto: cada fila es una rejilla con align-items:stretch y cada tarjeta es flex en columna con su pie
# (filas de detalle, «Ver todos…») empujado abajo (margin-top:auto). Así una fila nunca tiene tarjetas de distinto alto.
# =====================================================================================
CSS_F = """
.fila{display:grid;gap:12px;align-items:stretch;min-width:0}
.fila>*{height:auto;min-height:0}
.fila .gc{height:100%}
.pie{margin-top:auto!important}
.sal-g{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;flex:1}
.sl{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #F1F5F9;font-size:13px;min-width:0}
.sl:first-child{border-top:0}
.sl .e{margin-left:auto;font-weight:600;font-size:12.5px;white-space:nowrap}
.sl .e.ok{color:#15803D}.sl .e.wa{color:#B45309}.sl .e.er{color:#B91C1C}.sl .e.ne{color:#475569}
.sl .ic{width:18px;height:18px;flex:0 0 auto}
.sl .ic.ok{color:#22C55E}.sl .ic.wa{color:#F59E0B}.sl .ic.er{color:#EF4444}.sl .ic.ne{color:#94A3B8}
.rc{display:flex;flex-direction:column;gap:4px;font-size:12.5px}
.rc .bar{height:6px}
.osc .sl{border-color:#1A2235}
.osc .sl .e.ok{color:#4ADE80}.osc .sl .e.wa{color:#FBBF24}.osc .sl .e.er{color:#F87171}.osc .sl .e.ne{color:#CBD5E1}
.mf .gc,.mf .tk{padding:12px 14px}
"""


def fila(cols, *items):
    return '<div class="fila" style="grid-template-columns:%s">%s</div>' % (cols, ''.join(items))


# Red: queda arriba solo como contador (cuántos en línea y si hay que atender). Qué router falla y desde cuándo
# vive abajo, en «Salud de los routers»; RADIUS y cortes pasan a «Salud del sistema».
K_RED_F = tk('router', 'er', 'Red', 'Ver', '11 de 12', 'routers en línea', '96 servicios sin navegar por el router que no responde',
             trd('mal', 'x', '1 sin respuesta'), [('Conectados ahora', '1,262 ' + ped_d('conteo')), ('Servicios en línea', '93 %')], cls='at')
CONT = fila('repeat(4,minmax(0,1fr))', K_COBRO, K_CART, K_SERV, K_RED_F)


def para_hoy_f(items, **kw):
    return para_hoy(items, **kw).replace('<button class="lnk" style="align-self:flex-start;margin-top:6px">', '<button class="lnk pie" style="align-self:flex-start;padding-top:8px">')


def pagos_f(n=5):
    return ultimos_pagos(n).replace('<button class="lnk" style="align-self:flex-start;margin-top:6px">', '<button class="lnk pie" style="align-self:flex-start;padding-top:8px">')


SIS = [('ok', 'chk', 'Servidor y base de datos', 'Bien', ''), ('wa', 'alerta', 'Colas', 'Revisar', '2 trabajos fallaron en la última hora'),
       ('ok', 'chk', 'Eventos', 'Bien', ''), ('ok', 'chk', 'RADIUS, CoA y cortes', 'Bien', ''), ('ok', 'chk', 'Procesos automáticos y respaldos', 'Bien', 'Último respaldo hoy 02:00')]


def sl(c, i, n, e, d=''):
    return T('<div class="sl"><span class="ic <<c>>"><i:<<i>>:17></span><div style="min-width:0"><span><<n>></span><<d>></div><span class="e <<c>>"><<e>></span></div>',
             c=c, i=i, n=n, e=e, d=(T('<div class="m2 el"><<d>></div>', d=d) if d else ''))


def rec(n, pct, txt, var='--c1'):
    return T('<div class="rc"><div style="display:flex;justify-content:space-between"><span><<n>></span><b class="num"><<p>> %</b></div><span class="bar"><i style="width:<<p>>%;background:var(<<v>>)"></i></span><span class="m2"><<t>></span></div>',
             n=n, p=pct, t=txt, v=var)


SALUD_SIS = T('''<section class="gc" style="padding:14px 16px;gap:8px"><div class="hdr" style="padding:0"><span class="ico nf" style="width:30px;height:30px;border-radius:10px"><i:sis:15></span><h2 style="flex:0 1 auto">Salud del sistema</h2><<ch>><span style="flex:1"></span><button class="lnk">Ver detalle<i:der:13></button></div>
<div class="sal-g"><div><<l>></div><div style="display:flex;flex-direction:column;gap:12px;padding-top:6px"><<r>></div></div>
<div class="m2 pie">Medido hoy a las 11:30 · se actualiza cada 45 s mientras miras la pantalla</div></section>''',
              ch=chip('wa', 'alerta', 'Algo que revisar · 1 aviso'), l=''.join(sl(*x) for x in SIS),
              r=rec('Procesador', 60, 'Carga 0.6 por núcleo') + rec('Memoria', 65, '5.2 GB de 8 GB') + rec('Disco', 42, 'Libre el 58 % (116 GB de 200 GB)', '--c2'))

ROUT = [('er', 'x', 'MK Norte', 'Sin respuesta', 'Desde las 09:14 (hace 2 h 17 min) · 96 servicios', True),
        ('ne', 'info', 'MK Sur', 'Sin medir', 'Sin RADIUS ni sondeo todavía · 41 servicios', False),
        ('ok', 'chk', 'MK Centro', 'En línea', 'Último contacto hace 1 min · 312 servicios', False),
        ('ok', 'chk', 'MK Las Flores', 'En línea', 'Último contacto hace 2 min · 188 servicios', False),
        ('ok', 'chk', 'OLT Centro', 'En línea', 'Último contacto hace 1 min · 264 servicios', False)]
rout_html = ''.join(T('<div class="sl"><span class="ic <<c>>"><i:<<i>>:17></span><div style="min-width:0;flex:1"><b style="font-size:13px"><<n>></b><div class="m2 el"><<d>></div></div><span class="e <<c>>"><<e>></span><<a>></div>',
                      c=c, i=i, n=n, e=e, d=d, a=('<button class="btn" style="padding:5px 12px;font-size:12.5px;margin-left:6px">Abrir</button>' if a else '')) for c, i, n, e, d, a in ROUT)
SALUD_RT = T('''<section class="gc" style="padding:14px 16px;gap:8px"><div class="hdr" style="padding:0"><span class="ico er" style="width:30px;height:30px;border-radius:10px"><i:router:15></span><h2 style="flex:0 1 auto">Salud de los routers</h2><<ch>><span style="flex:1"></span><button class="lnk">Ver routers<i:der:13></button></div>
<div><<l>></div><button class="lnk pie" style="align-self:flex-start;padding-top:6px">Ver los 12 routers<i:der:13></button></section>''',
             ch=chip('er', 'x', '1 de 12 sin respuesta'), l=rout_html)
SALUD = fila('minmax(0,1.25fr) minmax(0,1fr)', SALUD_SIS, SALUD_RT)
GRAF_F = fila('minmax(0,1fr) minmax(0,1fr)', GR_A, GR_B)
HOY_F = fila('minmax(0,1.3fr) minmax(0,1fr)', para_hoy_f(PEND_A), pagos_f())


def skl_gc(alto, titulo_=''):
    h = ('<div class="hdr"><h2>%s</h2></div>' % titulo_) if titulo_ else ''
    return '<section class="gc" style="padding:14px 16px">%s<span class="skl" style="flex:1;min-height:%dpx;border-radius:12px"></span></section>' % (h, alto)


RT_ERROR = T('''<section class="gc" style="padding:14px 16px;gap:8px"><div class="hdr" style="padding:0"><span class="ico er" style="width:30px;height:30px;border-radius:10px"><i:router:15></span><h2>Salud de los routers</h2></div>
<div class="vac" style="flex:1"><span class="ico er" style="width:34px;height:34px;border-radius:999px"><i:alerta:16></span><b style="color:inherit">No se pudo leer el estado de los routers</b><span>Sin estados hasta poder leerlos.</span><button class="btn"><i:refresh:13>Reintentar</button></div></section>''')
RT_VACIO = T('''<section class="gc" style="padding:14px 16px;gap:8px"><div class="hdr" style="padding:0"><span class="ico ne" style="width:30px;height:30px;border-radius:10px"><i:router:15></span><h2>Salud de los routers</h2></div>
<div class="vac" style="flex:1"><b style="color:inherit">Todavía no hay routers</b><span>Conecta el primero para ver aquí si responde.</span><button class="btn p"><i:mas1:13>Conectar router</button></div></section>''')
TODO_DIA = T('<div class="vac" style="flex:1"><span class="ico ok" style="width:34px;height:34px;border-radius:999px"><i:check:16></span><b style="color:inherit">Todo al día</b><span>Nada pendiente por ahora.</span></div>')

FINAL = {
    'datos': titulo() + CONT + HOY_F + GRAF_F + SALUD,
    'cargando': titulo(' · Cargando…') + fila('repeat(4,minmax(0,1fr))', *[skl_card()] * 4) +
                fila('minmax(0,1.3fr) minmax(0,1fr)', skl_list(5), skl_list(5, 'Últimos pagos')) +
                fila('minmax(0,1fr) minmax(0,1fr)', skl_gc(170), skl_gc(170)) +
                fila('minmax(0,1.25fr) minmax(0,1fr)', skl_gc(190, 'Salud del sistema'), skl_gc(190, 'Salud de los routers')),
    'error': titulo('') + ERROR_RESUMEN + HOY_F + SALUD,
    'parcial': titulo() + fila('repeat(4,minmax(0,1fr))', K_COBRO, K_CART, K_SERV, RED_ERROR) +
               fila('minmax(0,1.3fr) minmax(0,1fr)', para_hoy_f(PEND_A[1:]), pagos_f()) + GRAF_F + fila('minmax(0,1.25fr) minmax(0,1fr)', SALUD_SIS, RT_ERROR),
    'vacio': titulo('') + VACIO + fila('minmax(0,1.3fr) minmax(0,1fr)', para_hoy_f([], total=0).replace('</section>', TODO_DIA + '</section>'),
                                       pagos_f(0).replace('<button class="lnk pie"', '<div class="vac" style="flex:1">Los pagos que se registren aparecen aquí.</div><button class="lnk pie"')) +
             fila('minmax(0,1.25fr) minmax(0,1fr)', SALUD_SIS, RT_VACIO),
}
cuerpo_f = ''.join(T('<div style="display:{{e.<<k>>.v}};flex-direction:column;gap:12px;flex:1;min-height:0">', k=k) + v + '</div>' for k, v in FINAL.items())
tablero('Dashboard1216Final.dc.html', 'Dashboard · aprobado 16 dic: franja compacta con el saludo; Cobro, Cartera, Clientes y servicios y Red en tarjetas separadas del mismo alto; «Para hoy» y «Últimos pagos»; gráficas; Salud del sistema y Salud de los routers al fondo (estado {"e":"datos"|"cargando"|"error"|"parcial"|"vacio"})',
        shell2('home', ['Inicio'], '<div class="sc" style="flex:1;display:flex;flex-direction:column;min-height:0">' + cuerpo_f + '</div>', NOTAS(NOTA_E)),
        tlogic({'e': (['datos', 'cargando', 'error', 'parcial', 'vacio'], 'datos')}, None, SIN_NOTAS), css=CSS_D + CSS_V + CSS_F, h=1400)

# Teléfono: una columna con ritmo uniforme (10 px entre tarjetas, 12×14 de relleno en todas).
M_RED_F = tkm('router', 'er', 'Red', '11 de 12', 'en línea', trd('mal', 'x', '1 sin respuesta'), '96 servicios sin navegar · detalle abajo, en Salud de los routers', cls='at')
SIS_M = T('''<section class="gc" style="gap:4px"><div class="hdr" style="padding:0 0 4px"><span class="ico nf" style="width:28px;height:28px;border-radius:9px"><i:sis:14></span><h2>Salud del sistema</h2><i:der:15></div><<l>><div style="display:flex;flex-direction:column;gap:8px;padding-top:6px"><<r>></div></section>''',
          l=''.join(sl(*x) for x in SIS), r=rec('Disco', 42, 'Libre el 58 %', '--c2'))
RT_M = T('''<section class="gc" style="gap:4px"><div class="hdr" style="padding:0 0 4px"><span class="ico er" style="width:28px;height:28px;border-radius:9px"><i:router:14></span><h2>Salud de los routers</h2><i:der:15></div><<l>><button class="lnk" style="align-self:flex-start;padding-top:6px">Ver los 12 routers<i:der:13></button></section>''',
         l=''.join(T('<div class="sl"><span class="ic <<c>>"><i:<<i>>:17></span><div style="min-width:0;flex:1"><b style="font-size:13px"><<n>></b><div class="m2 el"><<d>></div></div><span class="e <<c>>"><<e>></span></div>', c=c, i=i, n=n, e=e, d=d) for c, i, n, e, d, _a in ROUT[:3]))
MOVF = {
    'datos': para_hoy(PEND_A, max_=3) + M_COBRO + M_CART + M_SERV + M_RED_F + M_GRAF + ultimos_pagos(3) + SIS_M + RT_M,
    'cargando': skl_list(3) + skl_card() + skl_card() + skl_card() + skl_card(),
    'error': para_hoy(PEND_A, max_=3) + ERROR_RESUMEN.replace('<div class="alr" role="alert">', '<div class="alr" role="alert" style="flex-wrap:wrap">') + ultimos_pagos(3) + SIS_M + RT_M,
}
cuerpo_mf = ''.join(T('<div class="mf" style="display:{{e.<<k>>.v}};flex-direction:column;gap:10px">', k=k) + v.replace('padding:12px 16px', 'padding:12px 14px') + '</div>' for k, v in MOVF.items())
tablero('Dashboard1216FinalMovil.dc.html', 'Dashboard · aprobado 16 dic, teléfono: franja de una línea, «Para hoy», Cobro, Cartera, Clientes y servicios, Red, una gráfica, últimos pagos y las dos tarjetas de salud, con el mismo ritmo (estado {"e":"datos"|"cargando"|"error"})',
        mfr(mt_d, cuerpo_mf, '', 'home'), tlogic({'e': (['datos', 'cargando', 'error'], 'datos')}), css=CSS_D + CSS_V + CSS_F + '.movil .tk .tkh .lnk{margin-left:auto}', movil=True)


# =====================================================================================
# canvas.json: página «Dashboard: aprobado (16 dic)»
# =====================================================================================
def registrar_canvas_d():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'dashboard_1216'
    d['pages'] = [p_ for p_ in d['pages'] if p_.get('id') != pid] + [{'id': pid, 'name': 'Dashboard: aprobado (16 dic)'}]
    y = 0
    for fn, titulo_, m in BOARDS:
        if m:
            continue
        alto = {'Dashboard1216Cambios.dc.html': 960, 'Dashboard1216Final.dc.html': 1400}.get(fn, 1040)
        d['boards'][fn] = {'expand': 'fill', 'h': alto, 'is_interactive': True, 'page': pid, 'title': titulo_, 'w': 1280, 'x': 0, 'y': y}
        y += alto + 100
        if fn not in d['order']:
            d['order'].append(fn)
    ym = 0
    for fn, titulo_, m in BOARDS:
        if m:
            d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': titulo_, 'w': 390, 'x': 1360, 'y': ym}
            ym += 944
            if fn not in d['order']:
                d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas_d()
print('listo:', len(BOARDS), 'tableros')
