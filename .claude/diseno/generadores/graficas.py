# Gráficas: colores vivos y reportes con gráfica · aprobada por el PM el 11 dic 2026 (las 5 respuestas: sí), con
# Inicio compacto: las dos gráficas en una fila de 150 px, la frase en una línea y la leyenda junto a Gráfica/Tabla.
# Pedido del PM (10–11 dic 2026): «los colores y diseño de los gráficos aún hacen falta mejorarlos, además en los
# reportes no existen con gráficos?» y «muy apagados; tal como se planificó en el artifact de diseño, los nuevos colores».
# La paleta sale de los tableros aprobados del canvas (ContaPanel «Facturado y cobrado por mes», NuevoInicio, Oscuro):
# índigo #4F46E5 y cian #0891B2 primero, la antigüedad en naranjas y la rejilla #EEF0F5. Validada con el validador de
# la skill dataviz (CVD y contraste) en claro (#FFFFFF) y oscuro (#121A2B).
#
#   GraficasGuia          guía: paleta antes/después, columnas, líneas, apiladas, partes de un total, antigüedad,
#                         tooltip, leyenda, vacío y error con «Reintentar» (claro/oscuro)
#   GraficasInicio        Inicio compacto (dos gráficas en una fila, «Para hoy» y «Lo último» a la vista) y Finanzas (estado p)
#   GraficasCobranza      reportes de cobranza: facturado vs cobrado, cobranza diaria, promesas, cartera (estado r)
#   GraficasIngresos      ingresos, altas y bajas, bonificaciones, lealtad (estado r)
#   GraficasConta         cierres de caja, egresos, cuentas por pagar, IVA, estado de resultados, balance (estado r)
#   GraficasMovil         teléfono: Inicio con una gráfica corta (Montos/Conteos) y un reporte con la tabla como lista (estado r)
#
# La gráfica va arriba de la tabla de siempre; la tabla no cambia. La marca violeta «◆» = API que falta.
# Uso: python3 graficas.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 graficas.py
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pend1203-')
_src = open(os.path.join(_GEN, 'pendientes_1203.py')).read()
exec(_src.split('# =====================================================================================\n# 2 · TARJETA')[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

# ------------------------------------------------------------------------------------------------
# Paleta propuesta (los mismos valores van a apps/web/app/utils/paletaGraficas.ts)
# ------------------------------------------------------------------------------------------------
CAT = {
    'claro': ['#4F46E5', '#0891B2', '#DB2777', '#EA580C', '#9333EA'],
    'osc': ['#7C83F7', '#05B0CF', '#EC4899', '#EA580C', '#A855F7'],
}
NOMBRES = ['Índigo', 'Cian', 'Rosa', 'Naranja', 'Violeta']
# antigüedad (de lo menos a lo más vencido); «por vencer» en gris
ANT = {'claro': ['#CBD5E1', '#FB923C', '#EA580C', '#C2410C', '#7C2D12'], 'osc': ['#334155', '#9A3412', '#EA580C', '#FB923C', '#FED7AA']}
VIEJA = {'claro': ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4'], 'osc': ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181']}

CSS_G = '''
.tema{--c1:#4F46E5;--c2:#0891B2;--c3:#DB2777;--c4:#EA580C;--c5:#9333EA;--a0:#CBD5E1;--a1:#FB923C;--a2:#EA580C;--a3:#C2410C;--a4:#7C2D12;
 --gr:#EEF0F5;--ax:#CBD5E1;--tx:#64748B;--tx2:#0F172A;--sf:#fff;--c1t:rgba(79,70,229,.10);--c2t:rgba(8,145,178,.10)}
.tema.osc{--c1:#7C83F7;--c2:#05B0CF;--c3:#EC4899;--c4:#EA580C;--c5:#A855F7;--a0:#334155;--a1:#9A3412;--a2:#EA580C;--a3:#FB923C;--a4:#FED7AA;
 --gr:#1E2638;--ax:#2A3550;--tx:#94A3B8;--tx2:#F1F5F9;--sf:#121A2B;--c1t:rgba(124,131,247,.16);--c2t:rgba(5,176,207,.14)}
.gc{background:#fff;border:1px solid #E6E8F0;border-radius:18px;box-shadow:0 10px 30px rgba(15,23,42,.06);padding:16px 18px;display:flex;flex-direction:column;gap:6px;min-width:0;min-height:0}
.osc .gc{background:#121A2B;border-color:#1E2638;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.ct{font-size:15px;font-weight:700;margin:0;line-height:1.3}
.cs{font-size:12px;color:#64748B}.osc .cs{color:#94A3B8}
.lg{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#475569;white-space:nowrap}.osc .lg{color:#CBD5E1}
.lg i{width:10px;height:10px;border-radius:3px;display:inline-block}
.lg i.ln{height:3px;border-radius:2px;width:14px}
svg .ax{font-size:11px;fill:var(--tx);font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}
svg .axv{font-size:11.5px;fill:var(--tx2);font-weight:600;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.tip{position:absolute;background:#0F172A;color:#F8FAFC;border-radius:12px;padding:9px 12px;font-size:12px;line-height:1.55;box-shadow:0 12px 30px rgba(15,23,42,.3);pointer-events:none;min-width:170px;z-index:3}
.osc .tip{background:#F8FAFC;color:#0F172A}
.tip b{color:inherit;display:block;font-size:12.5px;margin-bottom:2px}.tip .r{display:flex;gap:8px;align-items:center}.tip .r span:last-child{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:600}
.tip i{width:9px;height:9px;border-radius:3px;display:inline-block}
.tbg{width:100%;border-collapse:collapse;font-size:12.5px}
.tbg th{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#64748B;text-align:left;padding:8px 10px;background:#F8FAFC;border-bottom:1px solid #EEF0F5}
.tbg td{padding:8px 10px;border-bottom:1px solid #F1F5F9;font-variant-numeric:tabular-nums}
.tbg .r{text-align:right}.tbg tr.tot td{font-weight:700;border-top:1px solid #E2E8F0}
.osc .tbg th{background:#0F1524;color:#94A3B8;border-color:#1E2638}.osc .tbg td{border-color:#1A2235}
.sw{display:inline-block;width:46px;height:34px;border-radius:9px}
.pal{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.pal div{display:flex;flex-direction:column;gap:3px;font-size:11.5px;min-width:0}.pal .mono{font-size:10px}.pal b{font-size:12px}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.fil{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.vacio{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;color:#64748B;font-size:12.5px;border:1px dashed #E2E8F0;border-radius:14px;padding:16px}
.osc .vacio{border-color:#2A3550;color:#94A3B8}
.kq{display:flex;flex-direction:column;gap:2px;padding:10px 14px;border-radius:14px;background:#F8FAFC;min-width:0}
.osc .kq{background:#0F1524}.kq b{font-size:18px;font-variant-numeric:tabular-nums}
.up{color:#15803D;font-weight:600}.dn{color:#B91C1C;font-weight:600}.osc .up{color:#86EFAC}.osc .dn{color:#FCA5A5}
'''

MESES = ['dic', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov']
FACT = [241.2, 246.8, 249.1, 255.4, 259.0, 263.7, 268.2, 272.9, 279.5, 284.1, 290.3, 296.5]
COBR = [229.6, 236.1, 235.9, 243.0, 247.8, 249.2, 256.4, 258.8, 266.0, 268.3, 275.1, 231.3]


def f1(x):
    return ('%.1f' % x).rstrip('0').rstrip('.')


def eje(maxv, n=4):
    paso = [1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]
    for p_ in paso:
        if maxv / p_ <= n:
            return p_, p_ * (int(maxv / p_ - 1e-9) + 1)
    return maxv / n, maxv


def col(x, y, w, h, var, top=True):
    """Columna con el extremo de datos redondeado (4 px) y la base recta."""
    r = min(4, w / 2, h) if top else 0
    if h <= 0:
        return ''
    return '<path d="M%.1f,%.1f V%.1f q0,-%.1f %.1f,-%.1f h%.1f q%.1f,0 %.1f,%.1f V%.1f z" style="fill:var(%s)"/>' % (
        x, y + h, y + r, r, r, r, w - 2 * r, r, r, r, y + h, var)


def columnas(cats, series, W=640, H=230, apilada=False, sufijo='', foco=None, neg=None, ml=40, rot=False, etiq=None):
    """Columnas agrupadas o apiladas en SVG. series = [(nombre, valores, '--c1')]. neg = serie que va hacia abajo."""
    mb, mt = 20, 8
    vals = [sum(s[1][i] for s in series) for i in range(len(cats))] if apilada else [v for s in series for v in s[1]]
    mx = max(vals)
    mn = 0
    if neg is not None:
        mn = -max(neg[1])
    paso, tope = eje(mx)
    fondo = 0
    if neg is not None:
        p2, fondo = eje(-mn)
        paso = max(paso, p2)
        tope = paso * (int(mx / paso - 1e-9) + 1)
        fondo = paso * (int(-mn / paso - 1e-9) + 1)
    ah = H - mt - mb
    esc = ah / (tope + fondo)
    y0 = mt + tope * esc
    out = ['<svg viewBox="0 -4 %d %d" width="100%%" role="img" style="display:block;overflow:visible;height:auto">' % (W, H + 16)]
    v = -fondo
    while v <= tope + 1e-9:
        y = y0 - v * esc
        out.append('<line x1="%d" x2="%d" y1="%.1f" y2="%.1f" style="stroke:var(%s)" stroke-width="1"/>' % (ml, W, y, y, '--ax' if v == 0 else '--gr'))
        out.append('<text class="ax" x="%d" y="%.1f" text-anchor="end">%s%s</text>' % (ml - 6, y + 4, f1(v) if abs(v) < 1000 else '%dk' % (v / 1000), sufijo if v else ''))
        v += paso
    banda = (W - ml) / len(cats)
    n = 1 if apilada else len(series)
    cw = min(24, (banda * 0.62 - 2 * (n - 1)) / n)
    for i, c in enumerate(cats):
        x0 = ml + banda * i
        if foco == i:
            out.append('<rect x="%.1f" y="%d" width="%.1f" height="%.1f" rx="6" style="fill:var(--gr)" opacity=".7"/>' % (x0 + 2, mt, banda - 4, ah))
        if apilada:
            acc = 0
            vis = [(s, s[1][i]) for s in series if s[1][i] > 0]
            for k, (s, val) in enumerate(vis):
                h = val * esc - (2 if k else 0)
                yb = y0 - acc * esc - (2 if k else 0)
                out.append(col(x0 + (banda - cw) / 2, yb - h, cw, h, s[2], top=(k == len(vis) - 1)))
                acc += val
        else:
            g = cw * n + 2 * (n - 1)
            xs = x0 + (banda - g) / 2
            for k, s in enumerate(series):
                h = s[1][i] * esc
                out.append(col(xs + k * (cw + 2), y0 - h, cw, h, s[2]))
            if neg is not None:
                h = neg[1][i] * esc
                xx = xs
                out.append('<path d="M%.1f,%.1f V%.1f q0,%.1f %.1f,%.1f h%.1f q%.1f,0 %.1f,-%.1f V%.1f z" style="fill:var(%s)"/>' % (
                    xx, y0 + 2, y0 + 2 + h - 4, 4, 4, 4, cw - 8, 4, 4, 4, y0 + 2, neg[2]) if h > 6 else '')
        if etiq:
            out.append('<text class="axv" x="%.1f" y="%.1f" text-anchor="middle">%s</text>' % (x0 + banda / 2, y0 - (vals[i] if apilada else max(s[1][i] for s in series)) * esc - 6, etiq[i]))
        out.append('<text class="ax" x="%.1f" y="%d" text-anchor="middle">%s</text>' % (x0 + banda / 2, H + 6 if neg is None else H + 6, c))
    out.append('</svg>')
    return ''.join(out)


def lineas(cats, series, W=640, H=200, sufijo='', area=True, ml=40, minv=None, final=True, marcas=None):
    mt, mb = 10, 20
    vals = [v for s in series for v in s[1]]
    lo = minv if minv is not None else 0
    paso, tope = eje(max(vals) - lo)
    tope += lo
    ah = H - mt - mb
    esc = ah / (tope - lo)
    out = ['<svg viewBox="0 -4 %d %d" width="100%%" role="img" style="display:block;overflow:visible;height:auto">' % (W, H + 16)]
    v = lo
    while v <= tope + 1e-9:
        y = mt + ah - (v - lo) * esc
        out.append('<line x1="%d" x2="%d" y1="%.1f" y2="%.1f" style="stroke:var(%s)"/>' % (ml, W - 70, y, y, '--ax' if v == lo else '--gr'))
        out.append('<text class="ax" x="%d" y="%.1f" text-anchor="end">%s%s</text>' % (ml - 6, y + 4, f1(v), sufijo))
        v += paso
    paso_x = (W - 70 - ml) / (len(cats) - 1)
    for k, (nom, vs, var) in enumerate(series):
        pts = ['%.1f,%.1f' % (ml + i * paso_x, mt + ah - (x - lo) * esc) for i, x in enumerate(vs)]
        if area and k == 0:
            out.append('<polygon points="%d,%.1f %s %.1f,%.1f" style="fill:var(%s)"/>' % (ml, mt + ah, ' '.join(pts), ml + (len(vs) - 1) * paso_x, mt + ah, var + 't'))
        out.append('<polyline points="%s" fill="none" style="stroke:var(%s)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' % (' '.join(pts), var))
        if final:
            lx, ly = pts[-1].split(',')
            out.append('<circle cx="%s" cy="%s" r="4.5" style="fill:var(%s);stroke:var(--sf)" stroke-width="2"/>' % (lx, ly, var))
            out.append('<text class="axv" x="%.1f" y="%.1f">%s</text>' % (float(lx) + 9, float(ly) + 4, nom))
    for i, c in enumerate(cats):
        if marcas is None or i in marcas:
            out.append('<text class="ax" x="%.1f" y="%d" text-anchor="middle">%s</text>' % (ml + i * paso_x, H + 6, c))
    out.append('</svg>')
    return ''.join(out)


def hbarras(filas, var='--c1', fmt=lambda v: 'Q %s' % format(int(v), ','), ancho_nom='9rem'):
    """Barras horizontales ordenadas de mayor a menor, con el valor al final (sin eje)."""
    mx = max(v for _n, v in filas)
    return '<div style="display:flex;flex-direction:column;gap:9px">' + ''.join(T(
        '<div style="display:grid;grid-template-columns:minmax(0,<<a>>) minmax(0,1fr) 6.5rem;gap:10px;align-items:center;font-size:12.5px"><span class="el"><<n>></span><span style="height:14px;display:block"><i style="display:block;height:14px;width:<<w>>%;border-radius:0 4px 4px 0;background:var(<<c>>)"></i></span><b class="num" style="text-align:right;font-size:12.5px"><<v>></b></div>',
        a=ancho_nom, n=n, w='%.1f' % (v / mx * 100), c=var, v=fmt(v)) for n, v in filas) + '</div>'


def partes(trozos, alto=22):
    """Barra 100 % (partes de un total) con 2 px de aire entre partes; trozos = [(nombre, valor, var)]."""
    tot = sum(v for _n, v, _c in trozos)
    return T('<div style="display:flex;gap:2px;height:<<h>>px;border-radius:6px;overflow:hidden"><<x>></div>', h=alto, x=''.join(
        T('<i title="<<n>>" style="display:block;width:<<w>>%;background:var(<<c>>)"></i>', n=n, w='%.2f' % (v / tot * 100), c=c) for n, v, c in trozos))


def leyenda(items, extra=''):
    return '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">' + ''.join(
        T('<span class="lg"><i class="<<k>>" style="background:var(<<c>>)"></i><<n>></span>', k=('ln' if ln else ''), c=c, n=n) for n, c, *ln in items) + extra + '</div>'


GT = '<div class="segb" style="padding:3px"><button class="ts on" style="padding:6px 10px"><i:rep:14>Gráfica</button><button class="ts" style="padding:6px 10px"><i:menu:14>Tabla</button></div>'
ic.setdefault('menu', '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>')
ic.setdefault('desc', '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>')
ic.setdefault('cal', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>')
ic.setdefault('edif', '<path d="M4 21V5l8-3 8 3v16M9 21v-5h6v5M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01"/>')
ic.setdefault('refresh', '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>')
ic.setdefault('x', '<path d="M18 6 6 18M6 6l12 12"/>')
ic.setdefault('estrella', '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>')


def tarjeta(titulo, sub, cuerpo, der=GT, ley='', st=''):
    return T('<section class="gc" style="<<st>>"><div style="display:flex;align-items:flex-start;gap:10px"><div style="flex:1;min-width:0"><h2 class="ct"><<t>></h2><div class="cs"><<s>></div></div><<d>></div><<l>><<c>></section>',
             st=st, t=titulo, s=sub, d=der, l=ley, c=cuerpo)


def tabla(cab_, filas, tot=None, st=''):
    th = ''.join(T('<th class="<<c>>"><<t>></th>', c=('r' if i else ''), t=t) for i, t in enumerate(cab_))
    tr = ''.join('<tr>' + ''.join(T('<td class="<<c>>"><<t>></td>', c=('r' if i else ''), t=t) for i, t in enumerate(f)) + '</tr>' for f in filas)
    if tot:
        tr += '<tr class="tot">' + ''.join(T('<td class="<<c>>"><<t>></td>', c=('r' if i else ''), t=t) for i, t in enumerate(tot)) + '</tr>'
    return T('<section class="gc" style="padding:0;overflow:hidden;<<st>>"><div style="display:flex;align-items:center;gap:8px;padding:12px 16px"><b style="font-size:14px;flex:1">Detalle</b><span class="cs">Igual que hoy: columnas, totales y descargas</span><button class="btn o sm"><i:desc:13>Excel</button><button class="btn o sm"><i:desc:13>PDF</button></div><div class="sc"><table class="tbg"><tr><<h>></tr><<r>></table></div></section>',
             st=st, h=th, r=tr)


def filtros(periodo='Últimos 12 meses'):
    return T('<div class="fil"><span class="selp"><i:cal:14><<p>><i:ab:12></span><span class="selp"><i:edif:14>' + EMPRESA + '<i:ab:12></span><span class="selp">Agrupar: mes<i:ab:12></span><span style="flex:1"></span><button class="btn o sm"><i:estrella:13>Favorito</button></div>', p=periodo)


def q(v):
    return 'Q ' + format(int(round(v)), ',')


def qm(v):
    return 'Q ' + f1(v) + ' mil'


def tip(titulo, filas_, st):
    return T('<div class="tip" style="<<s>>"><b><<t>></b><<r>></div>', s=st, t=titulo, r=''.join(
        T('<div class="r"><i style="background:var(<<c>>)"></i><span><<n>></span><span><<v>></span></div>', c=c, n=n, v=v) for n, v, c in filas_))


def reporte(migas_fin, titulo, sub, grafica, detalle, ped_=''):
    return shell2('rep', ['Reportes', migas_fin], head(titulo, sub, TEMA_HINT, 'Ayuda: ' + titulo) + filtros() + ped_ +
                  '<div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:10px">' + grafica + detalle + '</div>')


# =====================================================================================
# 1 · GUÍA
# =====================================================================================
def tira_pal(pal, osc=False):
    return '<div class="pal">' + ''.join(T('<div><span class="sw" style="background:<<h>>;width:100%"></span><b><<n>></b><span class="mono m2"><<h>></span></div>', h=h, n=n) for h, n in zip(pal, NOMBRES)) + '</div>'


antes_despues = T('''<section class="gc" style="gap:10px">
 <div style="display:flex;gap:10px;align-items:center"><h2 class="ct" style="flex:1">La paleta nueva sale del diseño aprobado: índigo y cian primero</h2><span class="b nf"><i:estrella:12>Propuesta</span></div>
 <div style="display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;align-items:center;font-size:12.5px">
  <span class="m2">Hoy (apagada)</span><div style="display:flex;gap:6px"><<viejo>></div>
  <b>Nueva · claro</b><<cl>>
  <b>Nueva · oscuro</b><<os>>
 </div>
 <div class="cs" style="line-height:1.5">Orden fijo, nunca cíclico ni salteado: la 1.ª serie siempre índigo, la 2.ª cian, la 3.ª rosa… Más de 5 series se juntan en «Otros» (gris). Puntos o mapas: solo las 3 primeras. Verde, ámbar y rojo quedan solo para estados (al día, aviso, vencido), nunca como serie. Revisada para daltonismo (ΔE ≥ 8 entre vecinas) y con contraste ≥ 3:1 sobre la tarjeta en los dos temas.</div>
 <div style="display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;align-items:center;font-size:12.5px">
  <b>Antigüedad</b><div style="display:flex;flex-direction:column;gap:4px"><<ant>><span class="mono m2" style="font-size:11px">Claro: #CBD5E1 por vencer · #FB923C 0–30 · #EA580C 31–60 · #C2410C 61–90 · #7C2D12 +90 &nbsp;·&nbsp; Oscuro: #334155 · #9A3412 · #EA580C · #FB923C · #FED7AA</span></div>
 </div>
</section>''', viejo=''.join('<span class="sw" style="background:%s;width:34px;height:22px"></span>' % h for h in VIEJA['claro']),
            cl=tira_pal(CAT['claro']), os=tira_pal(CAT['osc']),
            ant=partes([('Por vencer', 44, '--a0'), ('0–30', 26, '--a1'), ('31–60', 14, '--a2'), ('61–90', 9, '--a3'), ('+90', 7, '--a4')], 18))

g_cols = tarjeta('Columnas: comparar meses', 'Hasta 3 series lado a lado; 24 px máx., punta redondeada, 2 px de aire',
                 '<div style="flex:1;min-height:150px;position:relative">' + columnas(MESES[-6:], [('Facturado', FACT[-6:], '--c1'), ('Cobrado', COBR[-6:], '--c2')], W=300, H=170, foco=5) +
                 tip('noviembre 2026', [('Facturado', 'Q 296,500', '--c1'), ('Cobrado', 'Q 231,300', '--c2'), ('% cobrado', '78 %', '--ax')], 'right:6px;top:4px') + '</div>',
                 der='', ley=leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')]))
g_pila = tarjeta('Apiladas: un total y de qué está hecho', 'Hasta 5 partes; la de arriba lleva la punta redonda',
                 '<div style="flex:1;min-height:150px">' + columnas(MESES[-6:], [('Efectivo', [120, 124, 126, 130, 128, 104], '--c1'), ('Transferencia', [80, 82, 88, 90, 96, 82], '--c2'), ('Tarjeta', [40, 42, 44, 46, 50, 45], '--c3')], W=300, H=170, apilada=True) + '</div>',
                 der='', ley=leyenda([('Efectivo', '--c1'), ('Transferencia', '--c2'), ('Tarjeta', '--c3')]))
g_lin = tarjeta('Líneas: la tendencia', 'Línea de 2.5 px, área suave solo en la 1.ª serie, el último valor rotulado',
                '<div style="flex:1;min-height:150px">' + lineas(MESES, [('Q 412 mil', [298, 302, 315, 310, 330, 345, 340, 356, 372, 365, 389, 412], '--c1')], W=300, H=170, minv=250, marcas=[0, 3, 6, 9, 11]) + '</div>', der='')
g_part = tarjeta('Partes de un total', 'Barra al 100 % en lugar de pastel: se leen y se comparan mejor',
                 '<div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">' + partes([('Efectivo', 52, '--c1'), ('Transferencia', 31, '--c2'), ('Tarjeta', 12, '--c3'), ('Depósito', 5, '--c4')]) +
                 leyenda([('Efectivo 52 %', '--c1'), ('Transferencia 31 %', '--c2'), ('Tarjeta 12 %', '--c3'), ('Depósito 5 %', '--c4')]) +
                 '<div style="height:6px"></div><b style="font-size:13px">Antigüedad (de menos a más vencido)</b>' + partes([('Por vencer', 44, '--a0'), ('0–30', 26, '--a1'), ('31–60', 14, '--a2'), ('61–90', 9, '--a3'), ('+90', 7, '--a4')]) +
                 leyenda([('Por vencer', '--a0'), ('0–30 d', '--a1'), ('31–60 d', '--a2'), ('61–90 d', '--a3'), ('+90 d', '--a4')]) + '</div>', der='')
g_est = tarjeta('Vacío, cargando y error', 'Nunca se dibuja una gráfica en cero cuando no se pudo leer',
                '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;flex:1;min-height:120px">'
                '<div class="vacio"><i:rep:22>Sin cobros en este periodo<span style="font-size:11.5px">Cambia las fechas para ver otro</span></div>'
                '<div class="vacio" style="border-style:solid"><span style="display:flex;gap:6px;align-items:flex-end;height:60px">' + ''.join('<i style="display:block;width:14px;height:%dpx;border-radius:4px 4px 0 0;background:var(--gr)"></i>' % h for h in (30, 44, 38, 52, 47, 58)) + '</span>Cargando…</div>'
                '<div class="vacio" style="border-color:#FECACA;color:#991B1B"><i:x:20><b style="color:inherit">No se pudo leer el reporte</b><span style="font-size:11.5px">El servidor no respondió (502)</span><button class="btn o sm"><i:refresh:13>Reintentar</button></div></div>', der='')
g_reg = T('''<section class="gc" style="gap:8px">
 <h2 class="ct">Cómo se arma cada gráfica</h2>
 <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.6">
  <li>Arriba, una <b>frase con lo importante</b> («En noviembre va cobrado el 78 %…»), y debajo qué se mide.</li>
  <li><b>Gráfica / Tabla</b> en la misma tarjeta; la tabla del reporte sigue abajo, igual que hoy.</li>
  <li>Leyenda con 2 o más series; al pasar el mouse (o con el teclado) un <b>recuadro con todas las series</b> del mes.</li>
  <li>Un solo eje: si dos cosas no se miden igual (Q y %), van en dos gráficas, una debajo de otra.</li>
  <li>Rejilla muy suave; los números del eje en gris, nunca del color de la serie.</li>
  <li>Teléfono: la gráfica a lo ancho con 6 meses y el resto en la tabla.</li>
 </ul>
</section>''')
guia = shell2('rep', ['Reportes', 'Guía de gráficas'], head('Guía de gráficas', 'Colores vivos del diseño aprobado y una forma única de dibujar las gráficas del panel y los reportes', TEMA_HINT) +
              '<div class="sc" style="flex:1;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,1fr);grid-auto-rows:min-content;gap:10px;padding-bottom:4px">'
              '<div style="grid-column:1;grid-row:span 2;display:flex;flex-direction:column;gap:10px">' + antes_despues + g_reg + '</div>' +
              g_cols + g_pila + g_lin + g_part + '<div style="grid-column:2 / span 2">' + g_est + '</div></div>')
tablero('GraficasGuia.dc.html', 'Gráficas · guía: paleta nueva (índigo, cian, rosa, naranja, violeta) frente a la de hoy, columnas, apiladas, líneas, partes de un total, antigüedad, recuadro al pasar el mouse, vacío y error (claro/oscuro)',
        guia, tlogic({'x': (['a'], 'a')}), css=CSS_G)

# =====================================================================================
# 2 · INICIO Y FINANZAS
# =====================================================================================
FACTN = [812, 820, 826, 835, 842, 851, 860, 868, 879, 887, 896, 905]
PAGN = [790, 801, 805, 816, 822, 826, 838, 842, 851, 859, 870, 702]
GTC = '<div class="segb" style="padding:2px;flex:0 0 auto"><button class="ts on" style="padding:4px 8px;font-size:12px" aria-label="Gráfica"><i:rep:13></button><button class="ts" style="padding:4px 8px;font-size:12px" aria-label="Tabla"><i:menu:13></button></div>'


def compacta(hallazgo, ley, svg, extra=''):
    """Tarjeta compacta de Inicio (aprobada por el PM el 11 dic 2026): la frase en una línea, la leyenda y Gráfica/Tabla
    en la misma fila, y la gráfica de 150 px sin espacio debajo."""
    return T('<section class="gc" style="padding:12px 14px;gap:6px"><div style="display:flex;align-items:center;gap:10px;min-width:0"><h2 class="ct el" style="flex:1;font-size:14px" title="<<h>>"><<h>></h2><<l>><<g>></div><div style="position:relative"><<s>><<x>></div></section>',
             h=hallazgo, l=ley, g=GTC, s=svg, x=extra)


PEND = [('wa', 'reloj', '12 promesas vencen hoy', 'Q 3,180 · revisar antes del corte de las 18:00', 'Ver'),
        ('er', 'x', '3 routers sin respuesta', 'MK Norte, MK Las Flores, OLT Centro · desde 09:14', 'Abrir'),
        ('nf', 'docs', '7 comprobantes por revisar', 'Llegaron por el portal y WhatsApp', 'Revisar'),
        ('ok', 'check', 'Facturas de diciembre emitidas', '1,295 avisos · enviados el 1 dic', '')]
pend_html = ''.join(T('<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9"><span class="ico <<c>>" style="width:30px;height:30px;border-radius:9px"><i:<<i>>:15></span><div style="flex:1;min-width:0"><b style="font-size:13px"><<t>></b><div class="m2 el"><<d>></div></div><<a>></div>',
                      c=c, i=i, t=t, d=d, a=(T('<button class="lnk"><<a>></button>', a=a_) if a_ else '')) for c, i, t, d, a_ in PEND)
ic.setdefault('reloj', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')
ic.setdefault('docs', '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>')
ic.setdefault('check', '<path d="m5 12 5 5L20 7"/>')
ACT = [('Rosa Méndez pagó Q 250', 'Caja central · hace 4 min'), ('Nuevo servicio S-001318', 'Fibra 50 · Zona Norte · hace 22 min'),
       ('Promesa de Luis Ajú', 'Vence el 15 dic · portal · hace 40 min'), ('Juan Pérez suspendido', 'Corte automático · hace 1 h')]
act_html = ''.join(T('<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9"><span class="dot" style="background:var(--c1)"></span><div style="flex:1;min-width:0"><b style="font-size:13px" class="el"><<t>></b><div class="m2 el"><<d>></div></div></div>', t=t, d=d) for t, d in ACT)

ini = T('''<div style="display:{{p.ini.v}};flex-direction:column;gap:10px;flex:1;min-height:0">
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">
  <div class="kq"><span class="cs">Cobrado en noviembre</span><b>Q 231,250</b><span class="cs"><span class="dn">78 %</span> de lo facturado</span></div>
  <div class="kq"><span class="cs">Clientes activos</span><b>1,295</b><span class="cs"><span class="up">+13</span> en el mes</span></div>
  <div class="kq"><span class="cs">Cartera vencida</span><b>Q 84,620</b><span class="cs"><span class="dn">+6.4 %</span> vs. octubre</span></div>
  <div class="kq"><span class="cs">Promesas activas</span><b>38</b><span class="cs">Q 9,840 prometidos</span></div>
 </div>
 <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;flex:0 0 auto"><<a>><<b>></div>
 <div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:10px;flex:1;min-height:0">
  <section class="gc" style="padding:12px 16px;gap:0"><div style="display:flex;align-items:center;gap:8px;padding-bottom:6px"><h2 class="ct" style="flex:1;font-size:14px">Para hoy</h2><span class="cs">4 pendientes</span></div><<p>></section>
  <section class="gc" style="padding:12px 16px;gap:0"><div style="display:flex;align-items:center;gap:8px;padding-bottom:6px"><h2 class="ct" style="flex:1;font-size:14px">Lo último</h2><button class="lnk">Ver bitácora</button></div><<x>></section>
 </div>
</div>''', a=compacta('Noviembre: cobrado el 78 %; faltan Q 65,230', leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')]),
                       columnas(MESES, [('Facturado', FACT, '--c1'), ('Cobrado', COBR, '--c2')], W=540, H=150, foco=11),
                       tip('noviembre 2026', [('Facturado', 'Q 296,500', '--c1'), ('Cobrado', 'Q 231,300', '--c2'), ('Pendiente', 'Q 65,230', '--ax')], 'right:30px;top:-4px')),
        b=compacta('Noviembre: 905 facturas y 702 pagos', leyenda([('Facturas', '--c1'), ('Pagos', '--c2')]),
                   columnas(MESES, [('Facturas', FACTN, '--c1'), ('Pagos', PAGN, '--c2')], W=540, H=150)),
        p=pend_html, x=act_html)
fin = T('''<div style="display:{{p.fin.v}};flex-direction:column;gap:10px;flex:1;min-height:0">
 <div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:10px;flex:1;min-height:0">
  <<a>>
  <div style="display:flex;flex-direction:column;gap:10px;min-height:0"><<b>><<c>></div>
 </div>
</div>''', a=tarjeta('En noviembre va cobrado el 78 % de lo facturado; faltan Q 65,230', 'Facturado y cobrado por mes de factura · miles de Q',
                     '<div style="flex:1;min-height:0">' + columnas(MESES, [('Facturado', FACT, '--c1'), ('Cobrado', COBR, '--c2')], W=600, H=330) + '</div>',
                     ley=leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')])),
        b='', c='')
# (la tarjeta de antigüedad se arma aparte para poder poner su tabla corta)
ANT_F = [('Por vencer', 65230, '--a0'), ('0–30 días', 38900, '--a1'), ('31–60 días', 21450, '--a2'), ('61–90 días', 12870, '--a3'), ('Más de 90 días', 11400, '--a4')]
ant_tab = '<table class="tbg">' + ''.join(T('<tr><td><span class="lg"><i style="background:var(<<c>>)"></i><<n>></span></td><td class="r">Q <<v>></td><td class="r m2"><<p>> %</td></tr>', c=c, n=n, v=format(v, ','), p=round(v / 149850 * 100)) for n, v, c in ANT_F) + '<tr class="tot"><td>Total por cobrar</td><td class="r">Q 149,850</td><td class="r">100 %</td></tr></table>'
ant_card = tarjeta('Q 84,620 vencidos; lo de más de 60 días es Q 24,270', 'Por cobrar por antigüedad · 412 facturas de 287 clientes',
                   '<div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">' + partes(ANT_F, 24) + ant_tab + '</div>', der='')
efe_card = tarjeta('El efectivo subió Q 31 mil en tres semanas', 'Saldo en cajas y bancos por semana · miles de Q',
                   '<div style="flex:1;min-height:120px">' + lineas(['1 sep', '', '', '', '29 sep', '', '', '', '27 oct', '', '', '', '17 nov'], [('Q 412 mil', [356, 360, 369, 365, 378, 390, 387, 399, 410, 404, 419, 433, 412], '--c1')], W=450, H=120, minv=300) + '</div>', der='')
fin = fin.replace('<div style="display:flex;flex-direction:column;gap:10px;min-height:0"></div>', '<div style="display:flex;flex-direction:column;gap:10px;min-height:0">' + ant_card + efe_card + '</div>')
inicio = shell2('{{rl}}', ['{{mg}}'], head('{{tt}}', '{{ts}}', TEMA_HINT) + ini + fin +
                nota('Pantalla', 'p', [('ini', 'Inicio'), ('fin', 'Finanzas')], 'right:28px;left:auto;bottom:28px;top:auto;width:240px'))
tablero('GraficasInicio.dc.html', 'Gráficas · Inicio compacto (dos gráficas de 150 px en una fila, frase en una línea, leyenda junto a Gráfica/Tabla, y «Para hoy» y «Lo último» a la vista) y Finanzas (estado {"p":"ini"|"fin"})',
        inicio, tlogic({'p': (['ini', 'fin'], 'ini')}, None, "const p = st.p || 'ini'; out.rl = p === 'ini' ? 'home' : 'fin'; out.mg = p === 'ini' ? 'Inicio' : 'Finanzas';"
                       " out.tt = p === 'ini' ? 'Buenos días, Angel' : 'Finanzas'; out.ts = p === 'ini' ? 'Jueves 11 de diciembre · ' + " + JS(EMPRESA) + " : 'Cobranza, cartera y efectivo de ' + " + JS(EMPRESA) + ";"), css=CSS_G)

# =====================================================================================
# 3 · REPORTES: un tablero por familia, una pestaña por reporte (estado r)
# =====================================================================================
def grupo_reportes(fn, titulo_tab, items, defecto):
    cuerpo = ''
    for k, (miga, tit, sub, graf, det, pd) in items.items():
        cuerpo += T('<div style="display:{{r.<<k>>.v}};position:absolute;inset:0">', k=k) + reporte(miga, tit, sub, graf, det, pd) + '</div>'
    lg_ = tlogic({'r': (list(items.keys()), defecto)})
    tablero(fn, titulo_tab, cuerpo + nota('Reporte', 'r', [(k, v[0]) for k, v in items.items()], 'right:28px;left:auto;bottom:28px;top:auto;width:300px'), lg_, css=CSS_G)


PCT = [round(c / f * 100) for f, c in zip(FACT, COBR)]
COB = {}
COB['fvc'] = ('Facturado vs cobrado', 'Facturado vs cobrado', 'Por mes de factura: lo que se facturó, lo que se cobró y lo que falta',
              '<div style="display:flex;flex-direction:column;gap:10px;flex:0 0 auto">' +
              tarjeta('En noviembre va cobrado el 78 % de lo facturado; faltan Q 65,230', 'Facturado y cobrado por mes · miles de Q',
                      '<div style="flex:1;min-height:0;position:relative">' + columnas(MESES, [('Facturado', FACT, '--c1'), ('Cobrado', COBR, '--c2')], W=1100, H=190, foco=11) +
                      tip('noviembre 2026', [('Facturado', 'Q 296,500', '--c1'), ('Cobrado', 'Q 231,300', '--c2'), ('Pendiente', 'Q 65,230', '--ax')], 'right:70px;top:0') + '</div>',
                      ley=leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')])) +
              tarjeta('Hasta octubre se cobra entre el 94 % y el 96 % de cada mes', '% cobrado de lo facturado · gráfica aparte: un solo eje por gráfica',
                      '<div style="flex:1;min-height:0">' + lineas(MESES, [('78 %', PCT, '--c2')], W=1100, H=70, sufijo=' %', area=False, minv=70) + '</div>', der='') + '</div>',
              tabla(['Mes', 'Facturas', 'Facturado', 'Cobrado', 'Pendiente', '% cobrado'],
                    [['%s %s' % (m, '2025' if m == 'dic' else '2026'), format(900 + i, ','), qm(f), qm(c), qm(f - c), '%d %%' % p_] for i, (m, f, c, p_) in enumerate(zip(MESES, FACT, COBR, PCT))][-4:],
                    st='flex:1;min-height:0'), '')
DIAS = [str(d) for d in range(1, 12)]
EF = [8.2, 9.1, 6.4, 7.8, 10.2, 3.1, 0, 9.4, 8.8, 7.2, 6.9]
TR = [5.1, 4.8, 6.2, 5.5, 6.9, 2.2, 0, 5.8, 6.4, 5.9, 5.2]
TJ = [1.8, 2.1, 1.6, 2.4, 2.8, 0.9, 0, 2.2, 2.0, 1.7, 1.9]
COB['dia'] = ('Cobranza diaria', 'Cobranza diaria', 'Lo cobrado cada día por método de pago, por caja y con lo anulado',
              tarjeta('El viernes 5 fue el mejor día: Q 19,900; el domingo 7 no hubo cobros', 'Cobrado por día y método · miles de Q · diciembre',
                      '<div style="flex:1;min-height:0;position:relative">' + columnas(DIAS, [('Efectivo', EF, '--c1'), ('Transferencia', TR, '--c2'), ('Tarjeta', TJ, '--c3')], W=1100, H=250, apilada=True, foco=4) +
                      tip('viernes 5 de diciembre', [('Efectivo', 'Q 10,200', '--c1'), ('Transferencia', 'Q 6,900', '--c2'), ('Tarjeta', 'Q 2,800', '--c3'), ('Total · 94 pagos', 'Q 19,900', '--ax')], 'left:420px;top:0') + '</div>',
                      ley=leyenda([('Efectivo', '--c1'), ('Transferencia', '--c2'), ('Tarjeta', '--c3')], '<span class="cs" style="margin-left:auto">Anulados: 3 pagos · Q 650 (en la tabla)</span>'), st='flex:0 0 auto'),
              tabla(['Fecha', 'Método', 'Caja', 'Pagos', 'Monto', 'Anulados'], [['5 dic', 'Efectivo', 'Caja central', '51', 'Q 10,200', '1 · Q 250'], ['5 dic', 'Transferencia', '—', '29', 'Q 6,900', '0'], ['5 dic', 'Tarjeta', 'Caja central', '14', 'Q 2,800', '0']], st='flex:1;min-height:0'), '')
CUM = [52, 58, 61, 55, 60, 64, 66, 62, 70, 68, 72, 41]
INC = [12, 10, 11, 14, 9, 8, 10, 12, 7, 9, 8, 4]
CAN = [3, 4, 2, 3, 4, 2, 3, 2, 3, 2, 2, 1]
COB['pro'] = ('Promesas', 'Promesas de pago', 'Creadas, cumplidas, incumplidas y canceladas por mes y canal',
              '<div style="display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:10px;flex:0 0 auto">' +
              tarjeta('Se cumple el 88 % de las promesas; el mejor mes fue octubre', 'Promesas que vencieron por mes, según cómo terminaron',
                      '<div style="flex:1;min-height:0">' + columnas(MESES, [('Cumplidas', CUM, '--c1'), ('Incumplidas', INC, '--c2'), ('Canceladas', CAN, '--c3')], W=660, H=230, apilada=True) + '</div>',
                      ley=leyenda([('Cumplidas', '--c1'), ('Incumplidas', '--c2'), ('Canceladas', '--c3')])) +
              tarjeta('El portal trae 6 de cada 10 promesas', 'Promesas creadas por canal · últimos 12 meses',
                      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:8px">' + hbarras([('Portal del cliente', 482), ('Panel (cajero)', 214), ('WhatsApp · Iris', 96), ('Agente de IA', 18)], '--c1', lambda v: '%d' % v, '8rem') + '</div>', der='') + '</div>',
              tabla(['Mes', 'Canal', 'Creadas', 'Cumplidas', 'Incumplidas', 'Tasa'], [['oct 2026', 'Portal', '58', '52', '5', '91 %'], ['oct 2026', 'Panel', '21', '17', '3', '85 %'], ['nov 2026', 'Portal', '49', '33', '2', '94 %']], st='flex:1;min-height:0'), '')
CART = [('Zona Norte', [21400, 9800, 5200, 3100, 2400]), ('Centro', [16300, 8600, 4800, 2600, 2900]), ('Las Flores', [9700, 6200, 3400, 2700, 2100]), ('San Pedro', [8200, 5100, 3600, 1900, 1800]), ('Sur', [5600, 4900, 2400, 1600, 1300])]
cart_rows = ''.join(T('<div style="display:grid;grid-template-columns:7rem minmax(0,1fr) 6.5rem;gap:10px;align-items:center;font-size:12.5px"><b><<n>></b><div style="width:<<w>>%"><<b>></div><b class="num" style="text-align:right">Q <<v>></b></div>',
                      n=n, w='%.0f' % (sum(t) / 42000 * 100), b=partes([(k, v, '--a%d' % i) for i, (k, v) in enumerate(zip(['pv', '30', '60', '90', '+90'], t))], 16), v=format(sum(t[1:]), ',')) for n, t in CART)
COB['car'] = ('Cartera vencida', 'Cartera vencida', 'Lo que se debe por antigüedad, por zona, router o cliente',
              tarjeta('Zona Norte concentra el 25 % de lo vencido: Q 20,500', 'Por cobrar por zona, de mayor a menor · el número es lo vencido (sin «por vencer»)',
                      '<div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">' + cart_rows + '</div>',
                      ley=leyenda([('Por vencer', '--a0'), ('0–30 d', '--a1'), ('31–60 d', '--a2'), ('61–90 d', '--a3'), ('+90 d', '--a4')], '<span class="cs" style="margin-left:auto">Hoy es azul secuencial; pasa a naranjas</span>'), st='flex:0 0 auto'),
              tabla(['Zona', 'Por vencer', '0–30', '31–60', '61–90', '+90', 'Vencido'], [[n] + [q(v) for v in t] + [q(sum(t[1:]))] for n, t in CART[:3]], st='flex:1;min-height:0'), '')
grupo_reportes('GraficasCobranza.dc.html', 'Gráficas · reportes de cobranza: facturado vs cobrado (columnas + % aparte), cobranza diaria (apiladas por método), promesas (cómo terminaron y por canal) y cartera (antigüedad en naranjas) (estado {"r":"fvc"|"dia"|"pro"|"car"})', COB, 'fvc')

ING = {}
EFm = [128, 131, 133, 136, 138, 140, 143, 145, 148, 150, 153, 124]
TRm = [72, 74, 77, 80, 82, 84, 87, 89, 92, 94, 96, 79]
TJm = [22, 23, 23, 24, 25, 26, 26, 27, 28, 28, 29, 24]
PSm = [8, 8, 9, 9, 10, 11, 12, 12, 13, 14, 15, 12]
ING['ing'] = ('Ingresos', 'Ingresos', 'Lo cobrado por mes y método, con comisión y neto',
              '<div style="display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:10px;flex:0 0 auto">' +
              tarjeta('Los ingresos crecen 1.7 % al mes; la pasarela ya es el 5 %', 'Cobrado por mes y método · miles de Q',
                      '<div style="flex:1;min-height:0">' + columnas(MESES, [('Efectivo', EFm, '--c1'), ('Transferencia', TRm, '--c2'), ('Tarjeta', TJm, '--c3'), ('Pasarela', PSm, '--c4')], W=680, H=230, apilada=True) + '</div>',
                      ley=leyenda([('Efectivo', '--c1'), ('Transferencia', '--c2'), ('Tarjeta', '--c3'), ('Pasarela', '--c4')])) +
              tarjeta('Noviembre: Q 239,000 cobrados', 'Partes por método · comisión Q 1,420 · neto Q 237,580',
                      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:10px">' + partes([('Efectivo', 124, '--c1'), ('Transferencia', 79, '--c2'), ('Tarjeta', 24, '--c3'), ('Pasarela', 12, '--c4')], 26) +
                      '<table class="tbg">' + ''.join(T('<tr><td><span class="lg"><i style="background:var(<<c>>)"></i><<n>></span></td><td class="r">Q <<v>></td><td class="r m2"><<p>> %</td></tr>', c=c, n=n, v=format(v * 1000, ','), p=round(v / 239 * 100)) for n, v, c in [('Efectivo', 124, '--c1'), ('Transferencia', 79, '--c2'), ('Tarjeta', 24, '--c3'), ('Pasarela', 12, '--c4')]) + '</table></div>', der='') + '</div>',
              tabla(['Mes', 'Método', 'Pagos', 'Monto', 'Comisión', 'Neto'], [['nov 2026', 'Efectivo', '612', 'Q 124,000', 'Q 0', 'Q 124,000'], ['nov 2026', 'Tarjeta', '118', 'Q 24,000', 'Q 820', 'Q 23,180']], st='flex:1;min-height:0'), '')
ALT = [31, 28, 34, 29, 36, 33, 38, 30, 35, 32, 37, 31]
BAJ = [14, 19, 12, 16, 15, 18, 13, 17, 14, 16, 12, 18]
ING['alt'] = ('Altas y bajas', 'Altas y bajas', 'Servicios nuevos, retirados, suspendidos y reactivados por mes',
              tarjeta('Se ganan 17 servicios netos al mes en promedio; noviembre cerró con +13', 'Altas hacia arriba (índigo) y bajas hacia abajo (rosa) · el número de arriba es el neto',
                      '<div style="flex:1;min-height:0">' + columnas(MESES, [('Altas', ALT, '--c1')], W=1100, H=240, neg=('Bajas', BAJ, '--c3'), etiq=['+%d' % (a - b) for a, b in zip(ALT, BAJ)]) + '</div>',
                      ley=leyenda([('Altas', '--c1'), ('Bajas', '--c3')], '<span class="cs" style="margin-left:auto">Suspensiones y reactivaciones: en la tabla</span>'), st='flex:0 0 auto'),
              tabla(['Mes', 'Altas', 'Bajas', 'Suspensiones', 'Reactivaciones', 'Neto'], [['oct 2026', '37', '12', '41', '38', '+25'], ['nov 2026', '31', '18', '46', '29', '+13']], st='flex:1;min-height:0'), '')
ING['bon'] = ('Bonificaciones', 'Bonificaciones', 'Lo que se descontó por motivo y origen',
              '<div style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:10px;flex:0 0 auto">' +
              tarjeta('Las caídas de servicio son el 61 % de lo bonificado: Q 4,830', 'Valor bonificado por motivo · últimos 12 meses',
                      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:8px">' + hbarras([('Caída de servicio', 4830), ('Promoción', 1650), ('Pago adelantado', 920), ('Cortesía', 410), ('Otros', 120)], '--c1') + '</div>', der='') +
              tarjeta('En julio se bonificó el triple por la falla en Zona Norte', 'Valor bonificado por mes · miles de Q',
                      '<div style="flex:1;min-height:0">' + columnas(MESES, [('Bonificado', [0.4, 0.5, 0.3, 0.6, 0.5, 0.4, 2.1, 0.7, 0.5, 0.6, 0.8, 0.5], '--c1')], W=480, H=230) + '</div>', der='') + '</div>',
              tabla(['Mes', 'Motivo', 'Origen', 'Bonificaciones', 'Valor'], [['jul 2026', 'Caída de servicio', 'Automática', '96', 'Q 2,110'], ['nov 2026', 'Promoción', 'Manual', '12', 'Q 480']], st='flex:1;min-height:0'), '')
ING['lea'] = ('Lealtad', 'Lealtad', 'Puntos emitidos, canjeados y vencidos, y lo que se debe en puntos',
              '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;flex:0 0 auto">' +
              tarjeta('De cada 100 puntos emitidos se canjean 42', 'Qué pasó con los puntos emitidos · desde el inicio del programa',
                      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:10px">' + partes([('Canjeados', 42, '--c1'), ('Vivos', 41, '--c2'), ('Vencidos', 14, '--c3'), ('Revertidos', 3, '--c4')], 26) +
                      leyenda([('Canjeados 42 %', '--c1'), ('Vivos 41 %', '--c2'), ('Vencidos 14 %', '--c3'), ('Revertidos 3 %', '--c4')]) + '</div>', der='') +
              tarjeta('Se deben 48,200 puntos (Q 4,820) y cuadra con la cuenta 2.1.10', 'Pasivo en puntos por empresa',
                      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:10px">' + hbarras([('Redes del Valle', 4120), ('Conecta Occidente', 610), ('TeleSur', 90)], '--c2') +
                      '<span class="b ok" style="align-self:flex-start"><i:check:12>Cuadra con el libro</span></div>', der='') + '</div>',
              tabla(['Empresa', 'Emitidos', 'Canjeados', 'Vencidos', 'Vivos', 'Pasivo'], [['Redes del Valle', '98,400', '41,200', '13,900', '41,200', 'Q 4,120']], st='flex:1;min-height:0'), '')
grupo_reportes('GraficasIngresos.dc.html', 'Gráficas · reportes de ingresos y clientes: ingresos (apiladas por método y partes), altas y bajas (altas arriba y bajas abajo con el neto), bonificaciones (por motivo y por mes) y lealtad (estado {"r":"ing"|"alt"|"bon"|"lea"})', ING, 'ing')

CON = {}
DIFS = [('Caja central · 2 dic', 0), ('Caja central · 3 dic', -50), ('Caja Norte · 3 dic', 0), ('Caja central · 4 dic', 20), ('Caja Norte · 4 dic', -150), ('Caja central · 5 dic', 0), ('Caja Norte · 5 dic', 0), ('Caja central · 6 dic', -10)]
dif_rows = ''.join(T('<div style="display:grid;grid-template-columns:11rem minmax(0,1fr) minmax(0,1fr) 5.5rem;gap:0;align-items:center;font-size:12.5px;height:24px"><span class="el"><<n>></span><span style="display:flex;justify-content:flex-end;border-right:1px solid var(--ax);height:100%;align-items:center"><<l>></span><span style="display:flex;align-items:center;height:100%"><<r>></span><b class="num" style="text-align:right"><<v>></b></div>',
                     n=n, l=(T('<i style="display:block;height:12px;width:<<w>>%;background:var(--c3);border-radius:4px 0 0 4px"></i>', w=abs(v) / 150 * 100) if v < 0 else ''),
                     r=(T('<i style="display:block;height:12px;width:<<w>>%;background:var(--c1);border-radius:0 4px 4px 0"></i>', w=v / 150 * 100) if v > 0 else ''),
                     v=('Q 0' if v == 0 else ('−' if v < 0 else '+') + 'Q %d' % abs(v))) for n, v in DIFS)
CON['caj'] = ('Cierres de caja', 'Cierres de caja', 'Cada turno cerrado: lo esperado, lo contado y la diferencia',
              '<div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:10px;flex:0 0 auto">' +
              tarjeta('5 de 8 cierres cuadraron; faltaron Q 210 en total', 'Diferencia de cada cierre · faltante a la izquierda (rosa), sobrante a la derecha (índigo)',
                      '<div style="display:flex;flex-direction:column;gap:4px;margin-top:8px">' + dif_rows + '</div>', der='') +
              tarjeta('La Caja central recibe el 71 % de lo cobrado', 'Cobrado por caja · diciembre · miles de Q',
                      '<div style="flex:1;min-height:0">' + columnas(['2', '3', '4', '5', '6'], [('Caja central', [11.2, 12.8, 10.4, 13.9, 5.1], '--c1'), ('Caja Norte', [4.2, 5.1, 4.8, 6.0, 2.3], '--c2')], W=455, H=220, apilada=True) + '</div>',
                      der='', ley=leyenda([('Caja central', '--c1'), ('Caja Norte', '--c2')])) + '</div>',
              tabla(['Caja', 'Cerrado', 'Esperado', 'Contado', 'Diferencia', 'Motivo'], [['Caja Norte', '4 dic 18:02', 'Q 4,950', 'Q 4,800', '−Q 150', 'Billete falso'], ['Caja central', '4 dic 18:20', 'Q 10,380', 'Q 10,400', '+Q 20', '—']], st='flex:1;min-height:0'), '')
CON['egr'] = ('Egresos', 'Egresos', 'Gastos registrados por categoría y cuenta',
              '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:10px;flex:0 0 auto">' +
              tarjeta('El ancho de banda es el 46 % de los gastos: Q 61,400', 'Egresos por categoría · noviembre',
                      '<div style="display:flex;flex-direction:column;gap:11px;margin-top:8px">' + hbarras([('Ancho de banda', 61400), ('Planilla', 38200), ('Equipos y materiales', 14900), ('Energía', 8600), ('Alquileres', 6200), ('Otros', 4100)], '--c1') + '</div>', der='') +
              tarjeta('Los gastos suben 1.2 % al mes; los ingresos, 1.7 %', 'Egresos por mes · miles de Q · categorías principales',
                      '<div style="flex:1;min-height:0">' + columnas(MESES, [('Ancho de banda', [55, 55, 56, 56, 57, 58, 58, 59, 59, 60, 61, 61.4], '--c1'), ('Planilla', [36, 36, 36, 37, 37, 37, 37, 38, 38, 38, 38, 38.2], '--c2'), ('Resto', [30, 31, 29, 32, 30, 31, 33, 31, 32, 33, 32, 33.8], '--c3')], W=610, H=230, apilada=True) + '</div>',
                      der='', ley=leyenda([('Ancho de banda', '--c1'), ('Planilla', '--c2'), ('Resto', '--c3')])) + '</div>',
              tabla(['Mes', 'Categoría', 'Cuenta', 'Egresos', 'Monto'], [['nov 2026', 'Ancho de banda', '5.1.04', '3', 'Q 61,400'], ['nov 2026', 'Planilla', '5.2.01', '1', 'Q 38,200']], st='flex:1;min-height:0'), '')
CXP = [('Tigo Business', [12000, 18400, 0, 0, 0]), ('Claro Empresas', [8200, 0, 6100, 0, 0]), ('Distribuidora Fibra', [3400, 2100, 1800, 2600, 0]), ('EEGSA', [4100, 0, 0, 0, 0]), ('Ferretería Central', [0, 600, 0, 0, 1200])]
cxp_rows = ''.join(T('<div style="display:grid;grid-template-columns:9rem minmax(0,1fr) 6.5rem;gap:10px;align-items:center;font-size:12.5px"><b class="el"><<n>></b><div style="width:<<w>>%"><<b>></div><b class="num" style="text-align:right">Q <<v>></b></div>',
                     n=n, w='%.0f' % (sum(t) / 30400 * 100), b=partes([(k, v, '--a%d' % i) for i, (k, v) in enumerate(zip(['pv', '30', '60', '90', '+90'], t)) if v], 16), v=format(sum(t), ',')) for n, t in CXP)
CON['cxp'] = ('Cuentas por pagar', 'Cuentas por pagar', 'Lo que se debe a proveedores por antigüedad',
              tarjeta('Se deben Q 62,500; Q 14,300 ya pasaron de 30 días', 'Por pagar a cada proveedor por antigüedad, de mayor a menor',
                      '<div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">' + cxp_rows + '</div>',
                      ley=leyenda([('Por vencer', '--a0'), ('0–30 d', '--a1'), ('31–60 d', '--a2'), ('61–90 d', '--a3'), ('+90 d', '--a4')]), st='flex:0 0 auto'),
              tabla(['Proveedor', 'Por vencer', '0–30', '31–60', '61–90', '+90', 'Total'], [[n] + [q(v) for v in t] + [q(sum(t))] for n, t in CXP[:3]], st='flex:1;min-height:0'), '')
IVAF = [25.8, 26.4, 26.7, 27.4, 27.7, 28.3, 28.7, 29.2, 29.9, 30.4, 31.1, 31.8]
IVAN = [0.6, 0.4, 0.8, 0.5, 0.6, 0.7, 0.5, 0.9, 0.6, 0.6, 0.7, 0.8]
CON['iva'] = ('IVA', 'IVA facturado', 'El IVA de las ventas por mes: facturado, anulado, acreditado y neto',
              tarjeta('El IVA neto de noviembre es Q 31,000; sube con la facturación', 'IVA de las ventas por mes · miles de Q · lo acreditado y anulado resta',
                      '<div style="flex:1;min-height:0">' + columnas(MESES, [('IVA facturado', IVAF, '--c1')], W=1100, H=230, neg=('Anulado y acreditado', IVAN, '--c3')) + '</div>',
                      ley=leyenda([('IVA facturado', '--c1'), ('Anulado y notas de crédito', '--c3')], '<span class="cs" style="margin-left:auto">' + ped('IVA de compras (crédito fiscal) para comparar') + '</span>'), st='flex:0 0 auto'),
              tabla(['Mes', 'Facturas', 'Base', 'IVA facturado', 'Anulado', 'Acreditado', 'IVA neto'], [['nov 2026', '905', 'Q 265,000', 'Q 31,800', 'Q 500', 'Q 300', 'Q 31,000']], st='flex:1;min-height:0'), '')
CON['res'] = ('Estado de resultados', 'Estado de resultados', 'Ingresos, gastos y ganancia de un periodo',
              '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:10px;flex:0 0 auto">' +
              tarjeta('Ganancia de noviembre: Q 128,400 (43 % de los ingresos)', 'Ingresos, gastos y resultado del periodo elegido',
                      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:10px">' + hbarras([('Ingresos', 298600), ('Gastos', 170200)], '--c1') +
                      '<div style="display:flex;gap:8px;align-items:center;font-size:13px"><span class="b ok"><i:check:12>Ganancia</span><b class="num">Q 128,400</b></div></div>', der='') +
              tarjeta('Ingresos y gastos por mes', 'miles de Q · últimos 12 meses',
                      '<div style="flex:1;min-height:0">' + lineas(MESES, [('Ingresos', [241, 247, 249, 255, 259, 264, 268, 273, 280, 284, 290, 299], '--c1'), ('Gastos', [121, 122, 121, 125, 124, 126, 128, 128, 129, 131, 131, 133], '--c2')], W=610, H=220, minv=100) + '</div>',
                      der=ped('estado de resultados por mes'), ley=leyenda([('Ingresos', '--c1', 1), ('Gastos', '--c2', 1)])) + '</div>',
              tabla(['Cuenta', 'Nombre', 'Debe', 'Haber', 'Saldo'], [['4.1.01', 'Servicio de internet', 'Q 0', 'Q 286,400', 'Q 286,400'], ['5.1.04', 'Ancho de banda', 'Q 61,400', 'Q 0', 'Q 61,400']], st='flex:1;min-height:0'), '')
CON['bal'] = ('Balance general', 'Balance general', 'Lo que tiene, lo que debe y el capital a una fecha',
              tarjeta('Por cada Q 1 que se debe hay Q 3.40 en activos', 'Activo frente a pasivo + capital al 30 nov 2026 · las dos barras miden lo mismo',
                      '<div style="display:flex;flex-direction:column;gap:14px;margin-top:10px">'
                      '<div style="display:grid;grid-template-columns:7rem minmax(0,1fr) 7rem;gap:10px;align-items:center;font-size:12.5px"><b>Activo</b>' + partes([('Efectivo', 412, '--c1'), ('Cuentas por cobrar', 150, '--c2'), ('Equipos y red', 620, '--c3'), ('Otros', 48, '--a0')], 26) + '<b class="num" style="text-align:right">Q 1,230,000</b></div>'
                      '<div style="display:grid;grid-template-columns:7rem minmax(0,1fr) 7rem;gap:10px;align-items:center;font-size:12.5px"><b>Pasivo + capital</b>' + partes([('Pasivo', 362, '--c4'), ('Capital', 868, '--c5')], 26) + '<b class="num" style="text-align:right">Q 1,230,000</b></div>' +
                      leyenda([('Efectivo', '--c1'), ('Por cobrar', '--c2'), ('Equipos y red', '--c3'), ('Otros activos', '--a0'), ('Pasivo', '--c4'), ('Capital', '--c5')], '<span class="b ok" style="margin-left:auto"><i:check:12>Cuadra</span>') + '</div>', st='flex:1;min-height:0'),
              tabla(['Cuenta', 'Nombre', 'Saldo'], [['1.1.01', 'Caja y bancos', 'Q 412,300'], ['1.1.03', 'Cuentas por cobrar', 'Q 149,850'], ['2.1.01', 'Proveedores', 'Q 62,500']], st='flex:0 0 auto'), '')
grupo_reportes('GraficasConta.dc.html', 'Gráficas · reportes de caja y contabilidad: cierres de caja (diferencias a cada lado), egresos (por categoría y por mes), cuentas por pagar (antigüedad), IVA, estado de resultados y balance (estado {"r":"caj"|"egr"|"cxp"|"iva"|"res"|"bal"})', CON, 'caj')

# =====================================================================================
# 4 · TELÉFONO
# =====================================================================================
m_fvc = T('''<div style="display:{{r.fvc.v}};flex-direction:column;gap:10px">
 <div class="fil"><span class="selp"><i:cal:13>6 meses<i:ab:12></span><span class="selp"><i:edif:13>Redes del Valle<i:ab:12></span></div>
 <<c>>
 <div class="mcd"><<f>></div>
</div>''', c=tarjeta('En noviembre va cobrado el 78 %; faltan Q 65,230', 'Facturado y cobrado · miles de Q',
                     '<div style="height:190px;position:relative">' + columnas(MESES[-6:], [('Facturado', FACT[-6:], '--c1'), ('Cobrado', COBR[-6:], '--c2')], W=326, H=180, foco=5, ml=34) +
                     tip('noviembre 2026', [('Facturado', 'Q 296,500', '--c1'), ('Cobrado', 'Q 231,300', '--c2')], 'right:0;top:0;min-width:150px') + '</div>',
                     der='', ley=leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')])),
        f=''.join(T('<div class="ml"><div style="display:flex;gap:8px"><b style="flex:1"><<m>></b><b class="num"><<p>> %</b></div><span class="m2">Facturado <<f>> · cobrado <<c>></span></div>', m=m, p=p_, f=qm(f), c=qm(c)) for m, f, c, p_ in list(zip(MESES, FACT, COBR, PCT))[-3:][::-1]))
m_car = T('''<div style="display:{{r.car.v}};flex-direction:column;gap:10px">
 <<c>>
 <div class="mcd"><<f>></div>
</div>''', c=tarjeta('Q 84,620 vencidos', 'Por antigüedad',
                     '<div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">' + partes(ANT_F, 22) + leyenda([('Por vencer', '--a0'), ('0–30', '--a1'), ('31–60', '--a2'), ('61–90', '--a3'), ('+90', '--a4')]) + '</div>', der=''),
        f=''.join(T('<div class="ml"><div style="display:flex;gap:8px"><b style="flex:1"><<n>></b><b class="num">Q <<v>></b></div><div style="margin-top:4px"><<b>></div></div>', n=n, v=format(sum(t[1:]), ','), b=partes([(k, v, '--a%d' % i) for i, (k, v) in enumerate(zip(['a', 'b', 'c', 'd', 'e'], t))], 10)) for n, t in CART[:3]))
m_ini = T('''<div style="display:{{r.ini.v}};flex-direction:column;gap:10px">
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
  <div class="kq"><span class="cs">Cobrado nov.</span><b>Q 231,250</b><span class="cs"><span class="dn">78 %</span> de lo facturado</span></div>
  <div class="kq"><span class="cs">Cartera vencida</span><b>Q 84,620</b><span class="cs"><span class="dn">+6.4 %</span></span></div>
 </div>
 <section class="gc" style="padding:12px;gap:6px">
  <div style="display:flex;align-items:center;gap:8px"><b style="flex:1;font-size:13.5px" class="el">{{mh}}</b><div class="segb" style="padding:2px"><button class="ts {{g.mon.cls}}" style="padding:4px 9px;font-size:12px" onClick="{{g.mon.ir}}">Montos</button><button class="ts {{g.con.cls}}" style="padding:4px 9px;font-size:12px" onClick="{{g.con.ir}}">Conteos</button></div></div>
  <div style="display:{{g.mon.v}};flex-direction:column;gap:4px"><<l1>><<c1>></div>
  <div style="display:{{g.con.v}};flex-direction:column;gap:4px"><<l2>><<c2>></div>
 </section>
 <section class="gc" style="padding:10px 12px;gap:0"><b style="font-size:13.5px;padding-bottom:4px">Para hoy</b><<p>></section>
</div>''', l1=leyenda([('Facturado', '--c1'), ('Cobrado', '--c2')]), c1=columnas(MESES[-6:], [('Facturado', FACT[-6:], '--c1'), ('Cobrado', COBR[-6:], '--c2')], W=330, H=110, ml=30),
          l2=leyenda([('Facturas', '--c1'), ('Pagos', '--c2')]), c2=columnas(MESES[-6:], [('Facturas', FACTN[-6:], '--c1'), ('Pagos', PAGN[-6:], '--c2')], W=330, H=110, ml=30),
          p=pend_html.replace('padding:8px 0', 'padding:7px 0'))
mtop_g = mtop('{{mt}}', '{{msub}}', LUNA)
tablero('GraficasMovil.dc.html', 'Gráficas · teléfono: Inicio con una sola gráfica corta (Montos/Conteos) y «Para hoy» a la vista, y reportes con la gráfica a lo ancho y la tabla como lista (estado {"r":"ini"|"fvc"|"car"}, {"g":"mon"|"con"})',
        mfr(mtop_g, m_ini + m_fvc + m_car, '', 'home'), tlogic({'r': (['ini', 'fvc', 'car'], 'ini'), 'g': (['mon', 'con'], 'mon')}, None,
            "const r = st.r || 'ini'; out.mt = r === 'ini' ? 'Buenos días, Angel' : 'Reportes'; out.msub = r === 'ini' ? 'Jueves 11 de diciembre' : (r === 'fvc' ? 'Facturado vs cobrado' : 'Cartera vencida');"
            " out.mnav = r === 'ini' ? 'home' : 'mas'; out.mh = (st.g || 'mon') === 'mon' ? 'Noviembre: cobrado el 78 %' : '905 facturas y 702 pagos';"), css=CSS_G, movil=True)


# =====================================================================================
# canvas.json: página «Gráficas: aprobada (11 dic)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    d['pages'] = [p_ for p_ in d['pages'] if p_.get('id') != 'graficas_1211'] + [{'id': 'graficas_1211', 'name': 'Gráficas: aprobada (11 dic)'}]
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'graficas_1211', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    for fn, titulo, m in BOARDS:
        if m:
            d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'graficas_1211', 'title': titulo, 'w': 390, 'x': 1360, 'y': 0}
            if fn not in d['order']:
                d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
