# Abrir y cerrar caja · PROPUESTA (16 dic 2026, pendiente de aprobación del PM). Nada de esto es regla todavía.
# Pedido del PM, textual: «la vista de abrir caja no tiene coherencia con la vista de cerrar caja».
# Hoy (origin/main): apps/web/app/components/CajaAperturaModal.vue (ventana angosta: escribir el total, montos rápidos y
# el conteo escondido tras un enlace) y CajaCierreModal.vue + CajaConteo.vue (ventana ancha de 3 pasos con el conteo por
# billete y moneda, «Efectivo en caja» y la diferencia en color). La API: POST /cajas/:id/abrir (fondo_inicial opcional:
# B1 dice que «ya no se escribe a mano»; guarda fondo_inicial y fondo_esperado), POST /cajas/:id/cerrar (contado o
# denominaciones, motivo si hay diferencia, fondo_siguiente, entregado_a), GET /cajas/turno-actual/resumen,
# GET /cajas/:id/turnos, GET /cajas/receptores y GET /cajas/ajustes.
#
# Respeta lo aprobado: NuevoCierreCaja (contar y revisar, 21 nov), PlanCajas (paso 3 «Entregar», 29 nov), la
# certificación opcional en el paso «Revisar» (CertCajaCierre, 16 dic), los mensajes por gravedad y los avisos
# «Combinado» (Aud1216Mensajes y Aud1216Avisos, 16 dic) y auditoria-2026-11-30.md (ícono + texto + color, confirmación
# de 4 niveles, pantalla completa en el teléfono con la acción fija abajo).
#
#   CajaTurno1216Antes(+Movil)    las dos ventanas de hoy, armadas desde el código, lado a lado con las incoherencias
#                                 numeradas (estado {"v":"abrir|cerrar"} en el teléfono)
#   CajaTurno1216Par              la propuesta: abrir y cerrar como un par, con las mismas cuatro piezas señaladas
#   CajaTurno1216Abrir(+Movil)    1 · Abrir caja: el mismo encabezado, el mismo conteo y la misma tarjeta «Efectivo en
#                                 caja» que el cierre, con lo que dejó el turno anterior como «Debe haber»; diferencia con
#                                 motivo, resultado, cargando, error, 409 y sin permiso (estado {"e":…})
#   CajaTurno1216Cerrar(+Movil)   2 · Cerrar caja: contar, revisar y entregar con las mismas piezas; resultado, 409 y error
#                                 (estado {"p":…}, {"d":"cuadra|falta"})
#   CajaTurno1216Diferencias      la lista de incoherencias: hoy contra la propuesta, punto por punto
#
# La marca violeta «◆» = API que falta (pedida en decisiones-pm.md, «Abrir y cerrar caja (propuesta 16 dic…)»).
# Estados (render.js): en todos {"tema":"osc"} oscuro y {"notas":"no"} oculta las cajas de anotación y de preguntas.
# Uso: python3 caja_turno_1216.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 caja_turno_1216.py
# Dibujar: node ../herramientas/render.js ../tableros/CajaTurno1216Abrir.dc.html salida.png 1280 900 '{"e":"falta"}'
import os
import re
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_CT = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de certificacion_caja.py (que trae adjunto_cobro.py → conta_b5b10.py → pendientes_1203.py) hasta antes de sus
# tableros: marco, isla, alertas, chips, ventanas, preguntas para el PM y modo oscuro. Sus intermedios van a una carpeta temporal.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='cajaturno1216-')
_src = open(os.path.join(_GEN, 'certificacion_caja.py')).read()
exec(_src.split("\ntablero_c('CertCajaAjuste.dc.html'")[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_CT
SALIDA = _SALIDA_CT
_g["SALIDA"] = _SALIDA_CT
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS.clear()

# avisos «Combinado» aprobados (auditoria_1216.py): su CSS y tv(), tal cual
_aud = open(os.path.join(_GEN, 'auditoria_1216.py')).read()
CSS_V = re.search(r"CSS_V = '''(.*?)'''", _aud, re.S).group(1)
exec(re.search(r"(def tv\(tipo.*?)\n\n\nV_OK", _aud, re.S).group(1))

for _k, _v in {
    'abierto': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
    'cmenos': '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    'cmas': '<circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/>',
    'cok': '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
}.items():
    ic.setdefault(_k, _v)

CSS_T = CSS_C + CSS_V + '''
.md.tn{width:1000px;height:800px;border-radius:22px;overflow:hidden}
.md.tn .ph2{padding:16px 22px;gap:12px}
.osc .md.tn .ph2{border-color:#222A40}
.tnb{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:20px;padding:16px 22px;overflow:hidden}
.tnb.uno{display:flex;flex-direction:column;gap:14px;overflow:auto}
.tnpie{padding:14px 22px;border-top:1px solid #EEF0F5;background:#F8F9FB;display:flex;align-items:center;gap:10px;flex:0 0 auto}
.osc .tnpie{background:#0F1424;border-color:#222A40}
.hd2{display:flex;align-items:center;gap:8px}
.hd2 b{font-size:15px}
.dgrp{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;margin:4px 0 2px}
.dgr{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.dgr.c1{grid-template-columns:1fr}
.den{display:flex;align-items:center;gap:8px;border:1px solid #E6E8F0;border-radius:14px;padding:7px 9px;background:#fff;min-width:0}
.den .fi{width:54px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13.5px;flex:0 0 auto;font-variant-numeric:tabular-nums}
.den .pm{width:28px;height:28px;border-radius:999px;border:1px solid #CBD5E1;display:inline-flex;align-items:center;justify-content:center;color:#334155;flex:0 0 auto}
.den .q{width:44px;height:32px;border:1px solid #CBD5E1;border-radius:9px;display:flex;align-items:center;justify-content:center;font-weight:700;font-variant-numeric:tabular-nums;flex:0 0 auto}
.den .st{flex:1;text-align:right;font-size:12px;color:#64748B;font-variant-numeric:tabular-nums;white-space:nowrap}
.den.cero .q{color:#94A3B8}
.osc .den{background:#121A2B;border-color:#1E2638}.osc .den .pm,.osc .den .q{border-color:#334155;color:#E2E8F0}.osc .den.cero .q{color:#64748B}
.f200{background:#EDE9FE;color:#5B21B6}.f100{background:#FEE2E2;color:#991B1B}.f50{background:#FEF3C7;color:#92400E}.f20{background:#DBEAFE;color:#1E40AF}
.f10{background:#FEE2E2;color:#B91C1C}.f5{background:#EDE9FE;color:#6D28D9}.f1{background:#DCFCE7;color:#166534}.fm{background:#F1F5F9;color:#334155}
.osc .f200,.osc .f5{background:rgba(139,92,246,.2);color:#DDD6FE}.osc .f100,.osc .f10{background:rgba(239,68,68,.2);color:#FECACA}.osc .f50{background:rgba(245,158,11,.2);color:#FDE68A}
.osc .f20{background:rgba(59,130,246,.2);color:#BFDBFE}.osc .f1{background:rgba(34,197,94,.2);color:#BBF7D0}.osc .fm{background:rgba(100,116,139,.2);color:#E2E8F0}
.efc{border-radius:18px;background:#F6F7FB;padding:16px;display:flex;flex-direction:column;gap:0;height:fit-content}
.osc .efc{background:#0F1524}
.efc h4{margin:0 0 6px;font-size:14px}
.efr{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:8px 0;border-top:1px solid #E6E8F0;font-size:13px}
.efr:first-of-type{border-top:0}
.efr span{color:#64748B}.efr b{font-variant-numeric:tabular-nums;white-space:nowrap}
.efr small{display:block;font-size:11.5px;color:#94A3B8;margin-top:1px}
.efr.big b{font-size:18px}.efr.big span{color:#0F172A;font-weight:700}
.osc .efr{border-color:#1E2638}.osc .efr.big span{color:#F1F5F9}
.dif{margin-top:8px;border-radius:14px;padding:11px 14px;display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700}
.dif span{display:flex;align-items:center;gap:6px;font-size:14px}.dif b{font-size:21px;font-variant-numeric:tabular-nums}
.dif.ok{background:#DCFCE7;color:#15803D}.dif.er{background:#FEE2E2;color:#B91C1C}.dif.wa{background:#FEF3C7;color:#B45309}.dif.ne{background:#F1F5F9;color:#475569}
.osc .dif.ok{background:rgba(34,197,94,.14);color:#86EFAC}.osc .dif.er{background:rgba(239,68,68,.16);color:#FCA5A5}.osc .dif.wa{background:rgba(245,158,11,.16);color:#FCD34D}.osc .dif.ne{background:#1E2638;color:#CBD5E1}
.efx{font-size:12px;color:#64748B;margin-top:8px;line-height:1.45}
.mtv{border:1px solid #FDE68A;background:#FFFBEB;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.mtv.er{border-color:#FECACA;background:#FEF2F2}
.mtv>b{font-size:13.5px;color:#92400E}.mtv.er>b{color:#991B1B}
.osc .mtv{background:rgba(245,158,11,.08);border-color:rgba(245,158,11,.3)}.osc .mtv.er{background:rgba(239,68,68,.08);border-color:rgba(239,68,68,.3)}
.osc .mtv>b{color:#FCD34D}.osc .mtv.er>b{color:#FCA5A5}
.pill2{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;border-radius:999px;padding:5px 12px;background:#F1F5F9;color:#475569}
.osc .pill2{background:#1E2638;color:#CBD5E1}
.res{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;padding:30px}
.res .big{width:76px;height:76px;border-radius:999px;display:flex;align-items:center;justify-content:center}
.res h3{margin:0;font-size:24px}
.tri{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;width:100%;max-width:560px}
.tri>div{border-radius:14px;background:#F6F7FB;padding:12px 14px;text-align:left;display:flex;flex-direction:column;gap:2px}
.tri span{font-size:12px;color:#64748B}.tri b{font-size:20px;font-variant-numeric:tabular-nums}
.osc .tri>div{background:#0F1524}
.mk{position:absolute;width:24px;height:24px;border-radius:999px;background:#DC2626;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 3px #fff,0 4px 10px rgba(220,38,38,.4);z-index:20}
.mk.az{background:#4F46E5;box-shadow:0 0 0 3px #fff,0 4px 10px rgba(79,70,229,.4)}
.osc .mk{box-shadow:0 0 0 3px #0B0F1A}
.esc{position:absolute;transform-origin:top left}
.lab{position:absolute;font-size:12px;font-weight:700;color:#4338CA;background:#EEF2FF;border:1px solid #C7D2FE;border-radius:999px;padding:3px 10px;z-index:20;white-space:nowrap}
.osc .lab{background:#1E1B4B;border-color:#3730A3;color:#C7D2FE}
.tit2{position:absolute;font-size:15px;font-weight:700;display:flex;align-items:center;gap:8px}
.mbar3{position:absolute;left:0;right:0;bottom:0;z-index:7;background:#fff;border-top:1px solid #E6E8F0;padding:10px 14px 18px;display:flex;flex-direction:column;gap:10px;border-radius:0}
.mbar3 .sm3{display:flex;align-items:center;gap:8px;font-size:13px}
.mbar3 .sm3 b{font-size:18px;font-variant-numeric:tabular-nums}
.mbar3 .btn{justify-content:center;padding:13px 10px;font-size:14.5px}
.osc .mbar3{background:#121828;border-color:#222A40}
.mpant{position:absolute;inset:0;display:flex;flex-direction:column;background:#F4F6FA}
.osc .mpant{background:#0B0F1A}
.mpant .msc{flex:1;min-height:0;overflow:auto;padding:4px 14px 150px;display:flex;flex-direction:column;gap:10px}
.mpant .den{padding:6px 8px}.mpant .den .fi{width:50px}
.cmp{display:grid;grid-template-columns:150px minmax(0,1fr) minmax(0,1fr);border-top:1px solid #EEF0F5;font-size:12.5px;line-height:1.45}
.cmp>*{padding:9px 12px;border-left:1px solid #EEF0F5}.cmp>*:first-child{border-left:0;font-weight:700}
.cmp.h{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;background:#F8FAFC;border-top:0}
.cmp .n{display:inline-flex;width:20px;height:20px;border-radius:999px;background:#DC2626;color:#fff;font-size:11px;font-weight:800;align-items:center;justify-content:center;margin-right:6px}
.antes{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#B45309;background:#FEF3C7;border-radius:999px;padding:3px 10px}
.osc .antes{background:rgba(245,158,11,.18);color:#FCD34D}
.osc .cmp,.osc .cmp>*{border-color:#1E2638}.osc .cmp.h{background:#0F1524}
'''


def tablero_t(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_T, movil=movil)


EXTRA_T = "out.verNotas = st.notas === 'no' ? 'none' : 'block';"

# =====================================================================================
# Piezas comunes: conteo, «Efectivo en caja», diferencia y motivo
# =====================================================================================
DENOMS = [('Q 200', 'f200', '200', 'b'), ('Q 100', 'f100', '100', 'b'), ('Q 50', 'f50', '50', 'b'), ('Q 20', 'f20', '20', 'b'),
          ('Q 10', 'f10', '10', 'b'), ('Q 5', 'f5', '5', 'b'), ('Q 1', 'f1', '1', 'b'),
          ('Q 1.00', 'fm', '1', 'm'), ('50 ¢', 'fm', '0.50', 'm'), ('25 ¢', 'fm', '0.25', 'm'), ('10 ¢', 'fm', '0.10', 'm'), ('5 ¢', 'fm', '0.05', 'm'), ('1 ¢', 'fm', '0.01', 'm')]


def q(v):
    """Quetzales con dos decimales y separador de miles."""
    neg = v < 0
    t = 'Q {:,.2f}'.format(abs(v))
    return ('− ' if neg else '') + t


def conteo(cant, cols=2, chico=False):
    """CajaConteo: ficha de color, menos, cantidad, más y subtotal; billetes y monedas en dos grupos."""
    out = ''
    for tipo, tit in (('b', 'Billetes'), ('m', 'Monedas')):
        filas = ''
        for et, cls, val, t_ in DENOMS:
            if t_ != tipo:
                continue
            n = cant.get(et, 0)
            filas += T('<div class="den <<z>>"><span class="fi <<c>>"><<e>></span><span class="pm" aria-label="Uno menos de <<e>>"><i:menos:13></span><span class="q"><<n>></span><span class="pm" aria-label="Uno más de <<e>>"><i:mas1:13></span><span class="st"><<s>></span></div>',
                       z='' if n else 'cero', c=cls, e=et, n=n, s=q(n * float(val)))
        out += T('<div class="dgrp"><<t>></div><div class="dgr <<c>>"><<f>></div>', t=tit, c='' if cols == 2 else 'c1', f=filas)
    return out


def total(cant):
    return sum(cant.get(et, 0) * float(val) for et, cls, val, t_ in DENOMS)


C_FONDO = {'Q 100': 1, 'Q 50': 1, 'Q 10': 3, 'Q 5': 2, 'Q 1': 5, 'Q 1.00': 3, '50 ¢': 4}                 # Q 200.00
C_FONDO_F = {'Q 100': 1, 'Q 50': 1, 'Q 10': 1, 'Q 5': 2, 'Q 1': 5, 'Q 1.00': 3, '50 ¢': 4}               # Q 180.00
C_CIERRE = {'Q 200': 2, 'Q 100': 12, 'Q 50': 9, 'Q 20': 18, 'Q 10': 11, 'Q 5': 7, 'Q 1': 6, '50 ¢': 4, '25 ¢': 2}  # Q 2,563.50
C_CIERRE_OK = dict(C_CIERRE, **{'Q 50': 10, 'Q 20': 20, 'Q 5': 7, 'Q 1': 3, '50 ¢': 5, '25 ¢': 0})      # Q 2,650.50

ABRIR_ESP = 200.0
CIERRE_ESP = 2650.50


def dif_box(dif):
    if dif == 0:
        return T('<div class="dif ok"><span><i:cok:17>Cuadra</span><b>Q 0.00</b></div>')
    if dif < 0:
        return T('<div class="dif er"><span><i:cmenos:17>Falta</span><b><<v>></b></div>', v=q(dif))
    return T('<div class="dif wa"><span><i:cmas:17>Sobra</span><b>+ <<v>></b></div>', v=q(dif))


def dif_chip(dif):
    if dif == 0:
        return chip('ok', 'check', 'Cuadra')
    return chip('er', 'cmenos', 'Falta ' + q(-dif)) if dif < 0 else chip('wa', 'cmas', 'Sobra ' + q(dif))


def efectivo(filas, esperado, contado, ayuda, cargando=False, error=False):
    """Tarjeta «Efectivo en caja»: de dónde sale lo que debe haber, Debe haber, Contado y la diferencia en color."""
    if cargando:
        cuerpo = '<div style="display:flex;flex-direction:column;gap:12px;padding:6px 0"><span class="sk" style="width:90%"></span><span class="sk" style="width:70%"></span><span class="sk" style="width:80%;height:18px"></span></div>'
        cuerpo += T('<div class="efr big"><span>Contado</span><b><<c>></b></div>', c=q(contado))
        return T('<aside class="efc" aria-busy="true"><h4>Efectivo en caja</h4><<b>><div class="efx">Leyendo lo que debe haber…</div></aside>', b=cuerpo)
    if error:
        return T('<aside class="efc"><h4>Efectivo en caja</h4><<a>><div class="efr big" style="margin-top:8px"><span>Contado</span><b><<c>></b></div><div class="efx">Sin esto no se muestra ningún «Debe haber» ni diferencia. Puedes contar igual; al confirmar, el sistema calcula la diferencia.</div></aside>',
                 a=alerta('er', 'x', 'No se pudo leer lo que debe haber.', '', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'), c=q(contado))
    f = ''.join(T('<div class="efr"><span><<a>><<s>></span><b><<b>></b></div>', a=a, s=(f'<small>{s_}</small>' if s_ else ''), b=b) for a, s_, b in filas)
    return T('<aside class="efc"><h4>Efectivo en caja</h4><<f>><div class="efr big"><span>Debe haber</span><b><<e>></b></div><div class="efr big"><span>Contado</span><b><<c>></b></div><<d>><div class="efx"><<x>></div></aside>',
             f=f, e=q(esperado), c=q(contado), d=dif_box(round(contado - esperado, 2)), x=ayuda)


def motivo_dif(dif, opciones, elegido=0, nota='Al cerrar ayer se dio cambio de Q 20 a la caja de Zona 4.', titulo=None):
    """El mismo bloque en abrir y cerrar: «Hay una diferencia de …: explica por qué», motivo y nota obligatoria."""
    chips = ''.join(f'<span class="fc {"on" if i == elegido else ""}">{o}</span>' for i, o in enumerate(opciones))
    return T('<div class="mtv <<c>>"><b><<t>></b><div class="chips"><<ch>></div><div class="ta" style="min-height:48px"><<n>></div><div class="ay">Queda en la bitácora y en el corte con tu nombre.</div></div>',
             c='er' if dif < 0 else '', t=titulo or f'Hay una diferencia de {q(dif) if dif < 0 else "+ " + q(dif)}: explica por qué', ch=chips, n=nota)


MOT_ABRIR = ['Faltó al cerrar el turno anterior', 'Se tomó cambio', 'Error al contar', 'Otro']
MOT_CERRAR = ['Faltó cambio', 'Error al cobrar', 'Billete falso', 'Otro']


def wiz(pasos, actual):
    h = ''
    for i, p_ in enumerate(pasos, 1):
        cls = 'on' if i == actual else ('ok' if i < actual else '')
        n = T('<i:check:13>') if i < actual else str(i)
        h += T('<span class="<<c>>"><span class="n"><<n>></span><<t>></span>', c=cls, n=n, t=p_)
        if i < len(pasos):
            h += '<span class="ln" style="width:44px"></span>'
    return '<div class="wiz">' + h + '</div>'


def cab_t(tipo, centro=''):
    """Encabezado idéntico: la caja con su ícono, Abrir/Cerrar + nombre, cajero · fecha y hora, pasos en el centro."""
    if tipo == 'abrir':
        tit, sub = 'Abrir Caja Central', 'Karla Ruiz (tú) · mar 16 dic · 07:58'
    else:
        tit, sub = 'Cerrar Caja Central', 'Karla Ruiz (tú) · abierta 07:58 · 8 h 44 min'
    return T('''<div class="ph2"><span class="ico ok" style="width:42px;height:42px;border-radius:13px"><i:caja:19></span><div style="min-width:0"><b style="font-size:17px"><<t>></b><div class="m2"><<s>></div></div>
 <span style="flex:1"></span><<c>><span style="flex:1"></span><button class="ib" aria-label="Ayuda del manual"><i:ayuda:17></button><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>''', t=tit, s=sub, c=centro)


def pie_t(izq, botones):
    return T('<div class="tnpie"><span class="m2" style="flex:1;font-size:13px;display:flex;align-items:center;gap:8px;min-width:0"><<i>></span><<b>></div>', i=izq, b=botones)


def ventana(cab, cuerpo, pie, st='', uno=False):
    return T('<div class="md tn" role="dialog" style="<<s>>"><<c>><div class="tnb <<u>>"><<b>></div><<p>></div>', s=st, c=cab, u='uno' if uno else '', b=cuerpo, p=pie)


def col_conteo(cant, extra_top='', extra_bot=''):
    return T('''<div class="sc" style="display:flex;flex-direction:column;gap:8px;min-height:0;padding-right:4px"><<et>>
 <div class="hd2"><b>Cuenta el efectivo</b><span class="m2" style="flex:1">cantidad de billetes y monedas</span><button class="lnk">Poner en cero</button></div>
 <<c>><<eb>></div>''', et=extra_top, c=conteo(cant), eb=extra_bot)


# --- abrir: lo que dejó el turno anterior
F_ABRIR = [('Quedó al cerrar el turno anterior', 'turno #812 · José Tum · ayer 17:04 · lo dejó como fondo fijo', 'Q 200.00')]
F_ABRIR_1 = [('Fondo fijo de la caja', 'primer turno de esta caja · Ajustes › Cajas y efectivo', 'Q 200.00')]
AY_ABRIR = {0: 'Cuadra con lo que dejó el turno anterior. Puedes abrir.', 1: 'Vuelve a contar. Si sigue la diferencia, explica el motivo aquí abajo para abrir.'}
# --- cerrar: el resumen del turno
F_CERRAR = [('Fondo inicial', 'abriste con lo que dejó el turno anterior', 'Q 200.00'), ('Cobros en efectivo (18)', '', 'Q 2,450.50'), ('Depósitos y pagos en efectivo', '', 'Q 0.00')]
AY_CERRAR = {0: 'Todo cuadra. Puedes revisar y cerrar.', 1: 'Vuelve a contar. Si la diferencia sigue, en el siguiente paso explicas el motivo.'}

# =====================================================================================
# 1 · ABRIR CAJA (propuesta)
# =====================================================================================
E_ABRIR = ['cuadra', 'falta', 'sobra', 'primero', 'elegir', 'cargando', 'error', 'conflicto', 'permiso', 'abriendo', 'hecho', 'hechodif']


def abrir_estado(e):
    """Una ventana de abrir por estado (se muestran con display: según el estado del tablero)."""
    centro = '<span class="pill2"><i:abierto:14>Antes de cobrar</span>'
    cant = C_FONDO_F if e in ('falta', 'hechodif') else (dict(C_FONDO, **{'Q 10': 4}) if e == 'sobra' else ({} if e == 'elegir' else C_FONDO))
    cont = total(cant)
    dif = round(cont - ABRIR_ESP, 2)
    prim = 'Abrir caja con ' + q(cont)
    btn_ok = T('<button class="btn g">Cancelar</button><button class="btn p"><i:abierto:15><<t>></button>', t=prim)
    if e in ('hecho', 'hechodif'):
        dd = dif
        tri = T('<div class="tri"><div><span>Debía haber</span><b>Q 200.00</b></div><div><span>Contaste</span><b><<c>></b></div><div><span>Diferencia</span><b style="color:<<k>>"><<d>></b></div></div>',
                c=q(cont), k='#15803D' if dd == 0 else '#B91C1C', d='Cuadra' if dd == 0 else q(dd))
        nota_ = ('Queda a la vista en el turno y en el corte de cierre: «Abrió con − Q 20.00 · Faltó al cerrar el turno anterior».'
                 if dd else 'Tus cobros en efectivo entran a esta caja hasta que la cierres.')
        cuerpo = T('''<div class="res"><span class="big" style="background:<<bg>>;color:<<fg>>"><i:<<i>>:38></span><h3>Caja abierta</h3>
<p class="m2" style="margin:0;font-size:13.5px">Caja Central · Karla Ruiz · 07:59 · turno <span class="mono">#813</span></p><<t>><p class="m2" style="margin:0;max-width:520px"><<n>></p>
<div style="display:flex;gap:8px"><button class="btn p" style="padding:12px 26px"><i:cob:15>Empezar a cobrar</button></div></div>''',
                   bg='#DCFCE7' if dd == 0 else '#FEF3C7', fg='#15803D' if dd == 0 else '#B45309', i='check' if dd == 0 else 'alerta', t=tri, n=nota_)
        return ventana(cab_t('abrir', '<span class="pill2"><i:check:14>Caja abierta</span>'), cuerpo, '', uno=True)
    if e == 'conflicto':
        cuerpo = T('<div class="res"><span class="big" style="background:#FEE2E2;color:#B91C1C"><i:candado:34></span><h3>Esta caja ya está abierta</h3><p class="m2" style="margin:0;max-width:520px;font-size:13.5px">José Tum la abrió hoy a las 07:52 con Q 200.00. No se abrió otro turno y no se guardó tu conteo.</p><<a>><div style="display:flex;gap:8px"><button class="btn o">Elegir otra caja</button><button class="btn p"><i:cob:15>Ir a Cobrar</button></div></div>',
                   a=alerta('er', 'candado', 'Una caja tiene un solo turno abierto a la vez.', 'Si José ya no está en ventanilla, que cierre su turno o pide a tu supervisor que lo cierre.', st='max-width:560px;text-align:left'))
        return ventana(cab_t('abrir', centro), cuerpo, '', uno=True)
    if e == 'permiso':
        cuerpo = T('<div class="res"><span class="big" style="background:#F1F5F9;color:#475569"><i:candado:34></span><h3>No puedes abrir cajas</h3><p class="m2" style="margin:0;max-width:520px;font-size:13.5px">Tu usuario no tiene el permiso «Abrir caja». Pídeselo a un administrador. Mientras tanto puedes cobrar por transferencia o depósito, que no pasan por la caja.</p><button class="btn o">Entendido</button></div>')
        return ventana(cab_t('abrir', ''), cuerpo, '', uno=True)
    filas = F_ABRIR_1 if e == 'primero' else F_ABRIR
    ef = efectivo(filas, ABRIR_ESP, cont, AY_ABRIR[0 if dif == 0 else 1], cargando=(e == 'cargando'), error=(e == 'error'))
    extra_bot = ''
    if e in ('falta', 'sobra'):
        extra_bot = motivo_dif(dif, MOT_ABRIR, 0 if e == 'falta' else 2, 'Ayer José dio Q 20 de cambio a la caja de Zona 4.' if e == 'falta' else 'Se contaron mal las monedas de Q 1 al cerrar.')
    extra_top = ''
    if e == 'elegir':
        extra_top = T('<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><div class="lb">Caja<span class="req">*</span></div><div class="in" style="border-color:#4F46E5;box-shadow:0 0 0 3px rgba(79,70,229,.14)"><i:caja:16:#94A3B8>Elige la caja que vas a abrir<span style="flex:1"></span><i:ab:13></div></div><div><div class="lb">Lo verás al elegirla</div><div class="in ph" style="color:#94A3B8">Debe haber · quién la cerró</div></div></div>')
        ef = T('<aside class="efc"><h4>Efectivo en caja</h4><div class="vacio2" style="padding:22px 10px"><span class="ico ne"><i:caja:20></span><p>Elige la caja y aquí ves lo que dejó el turno anterior.</p></div></aside>')
    cuerpo = col_conteo(cant, extra_top) + T('<div class="sc" style="display:flex;flex-direction:column;gap:12px;min-height:0"><<a>><<b>></div>', a=ef, b=extra_bot)
    if e == 'cargando':
        izq = 'Contado <b class="num">' + q(cont) + '</b>'
    elif e == 'error':
        izq = 'Contado <b class="num">' + q(cont) + '</b> · sin «debe haber»'
    elif e == 'elegir':
        izq = 'Elige la caja para empezar'
    else:
        izq = T('Contado <b class="num"><<c>></b> · debe haber <b class="num">Q 200.00</b> <<ch>>', c=q(cont), ch=dif_chip(dif))
    if e == 'elegir':
        btns = T('<button class="btn g">Cancelar</button><button class="btn p dis"><i:abierto:15>Abrir caja</button>')
    elif e in ('falta', 'sobra'):
        btns = btn_ok
    elif e == 'abriendo':
        btns = T('<button class="btn g" style="opacity:.5">Cancelar</button><button class="btn p"><span class="spin" style="border-color:rgba(255,255,255,.4);border-top-color:#fff"></span>Abriendo…</button>')
    else:
        btns = btn_ok
    return ventana(cab_t('abrir', centro), cuerpo, pie_t(izq, btns))


v_abrir = ''.join(T('<div style="display:{{e.<<k>>.v}}"><<x>></div>', k=k, x=abrir_estado(k)) for k in E_ABRIR)
avisos_abrir = T('''<div style="display:{{e.hecho.v}}"><div class="tvs" style="position:absolute;right:24px;top:14px;z-index:12;width:380px"><<a>></div></div>
<div style="display:{{e.hechodif.v}}"><div class="tvs" style="position:absolute;right:24px;top:14px;z-index:12;width:380px"><<b>></div></div>''',
                 a=tv('ok', 'check', 'Caja Central abierta', 'Fondo Q 200.00 · cuadra', tiempo=True, pct=70),
                 b=tv('so-wa', 'alerta', 'Caja Central abierta con − Q 20.00', 'Motivo: faltó al cerrar el turno anterior. Avisamos a Marta Gómez (supervisora).', '<button class="btn sm" style="background:#78350F;color:#fff">Ver el turno</button>'))
nota_ab = notas(pila([('Abrir caja', 'e', [('cuadra', 'Cuadra'), ('falta', 'Falta'), ('sobra', 'Sobra'), ('primero', 'Primer turno'), ('elegir', 'Elegir caja (Cobrar)'),
                                            ('cargando', 'Cargando'), ('error', 'Error'), ('conflicto', 'Ya abierta (409)'), ('permiso', 'Sin permiso'), ('abriendo', 'Abriendo'),
                                            ('hecho', 'Abierta'), ('hechodif', 'Abierta con diferencia')])], 330)
                + T('<div class="npm" style="left:24px;bottom:24px;width:330px;z-index:15;display:{{e.falta.v}}"><b>◆ Falta en la API</b><div>Hoy <span class="mono">POST /cajas/:id/abrir</span> no recibe el conteo ni el motivo: el conteo se pierde y la diferencia queda sin explicación.</div><span class="rec">Pedido a A3: <span class="mono">denominaciones[]</span> y <span class="mono">motivo</span> (obligatorio si no cuadra).</span></div>'))
tablero_t('CajaTurno1216Abrir.dc.html', '1 · Abrir caja: misma ventana que el cierre (encabezado, conteo por billete y moneda, «Efectivo en caja» con lo que dejó el turno anterior como «Debe haber», pie con el resumen y la acción con el monto); diferencia con motivo, resultado y estados (estado {"e":…})',
          shell2('dia', ['Día a día', 'Cajas'], '<div class="isla" style="flex:1"></div>', '<div class="velo2" style="display:{{velAb}}"></div>' + v_abrir + avisos_abrir + nota_ab),
          tlogic({'e': (E_ABRIR, 'cuadra')}, None, EXTRA_T + " const _e = st.e || 'cuadra'; out.velAb = (_e === 'hecho' || _e === 'hechodif') ? 'block' : 'block';"))

# =====================================================================================
# 2 · CERRAR CAJA (propuesta: mismas piezas)
# =====================================================================================
P_CERRAR = ['contar', 'revisar', 'entregar', 'hecho', 'cargando', 'error', 'conflicto']
PASOS3 = ['Contar', 'Revisar', 'Entregar']
METODOS2 = [('ok', 'cob', 'Efectivo', '18 cobros · contado'), ('nf', 'tarjeta', 'Tarjeta', '6 cobros · cuadrar con el cierre del POS'),
            ('cy', 'rayo', 'Transferencias', '5 cobros · se concilian en Bancos'), ('ne', 'banco', 'Depósitos', '2 cobros · se concilian en Bancos')]
MONTOS2 = ['Q 2,450.50', 'Q 1,250.00', 'Q 1,000.00', 'Q 400.00']
CMT2 = '40px minmax(0,1fr) auto 120px'


def cerrar_estado(p_, d):
    cant = C_CIERRE if d == 'falta' else C_CIERRE_OK
    cont = total(cant)
    dif = round(cont - CIERRE_ESP, 2)
    n = {'contar': 1, 'revisar': 2, 'entregar': 3}.get(p_, 1)
    centro = wiz(PASOS3, n) if p_ not in ('hecho', 'conflicto') else '<span class="pill2"><i:check:14>Turno cerrado</span>' if p_ == 'hecho' else ''
    if p_ == 'hecho':
        tri = T('<div class="tri"><div><span>Debía haber</span><b>Q 2,650.50</b></div><div><span>Contaste</span><b><<c>></b></div><div><span>Diferencia</span><b style="color:<<k>>"><<d>></b></div></div>',
                c=q(cont), k='#15803D' if dif == 0 else '#B91C1C', d='Cuadra' if dif == 0 else q(dif))
        cuerpo = T('''<div class="res"><span class="big" style="background:<<bg>>;color:<<fg>>"><i:<<i>>:38></span><h3>Caja cerrada</h3>
<p class="m2" style="margin:0;font-size:13.5px">Caja Central · Karla Ruiz · 07:58 a 16:42 · corte <span class="mono">#813</span></p><<t>>
<p class="m2" style="margin:0">Entregaste <b class="num"><<en>></b> a Marta Gómez: confirma con «Recibí». Quedan <b class="num">Q 200.00</b> en la caja para el turno de mañana.</p>
<div style="display:flex;gap:8px"><button class="btn o"><i:imp:15>Imprimir corte (POS)</button><button class="btn o"><i:imp:15>Carta</button><button class="btn p" style="padding:10px 26px">Listo</button></div></div>''',
                   bg='#DCFCE7' if dif == 0 else '#FEF3C7', fg='#15803D' if dif == 0 else '#B45309', i='check' if dif == 0 else 'alerta', t=tri, en=q(cont - 200))
        return ventana(cab_t('cerrar', centro), cuerpo, '', uno=True)
    if p_ == 'conflicto':
        cuerpo = T('<div class="res"><span class="big" style="background:#FEE2E2;color:#B91C1C"><i:candado:34></span><h3>Este turno ya está cerrado</h3><p class="m2" style="margin:0;max-width:540px;font-size:13.5px">Marta Gómez (supervisora) lo cerró hoy a las 16:40 desde Cajas y efectivo. No se guardó tu conteo ni se entregó nada.</p><<a>><div style="display:flex;gap:8px"><button class="btn o"><i:imp:15>Ver su corte</button><button class="btn p">Entendido</button></div></div>',
                   a=alerta('er', 'candado', 'Una caja tiene un solo turno abierto a la vez.', 'Si tu conteo era distinto, habla con Marta: la diferencia quedó en su corte.', st='max-width:560px;text-align:left'))
        return ventana(cab_t('cerrar', ''), cuerpo, '', uno=True)
    if p_ in ('contar', 'cargando', 'error'):
        ef = efectivo(F_CERRAR, CIERRE_ESP, cont, AY_CERRAR[0 if dif == 0 else 1], cargando=(p_ == 'cargando'), error=(p_ == 'error'))
        cuerpo = col_conteo(cant) + ef
        izq = (T('Contado <b class="num"><<c>></b> · debe haber <b class="num">Q 2,650.50</b> <<ch>>', c=q(cont), ch=dif_chip(dif)) if p_ == 'contar'
               else 'Contado <b class="num">' + q(cont) + '</b>' + (' · sin «debe haber»' if p_ == 'error' else ''))
        btns = T('<button class="btn g">Cancelar</button><button class="btn p">Revisar<i:der:15></button>')
        return ventana(cab_t('cerrar', centro), cuerpo, pie_t(izq, btns))
    if p_ == 'revisar':
        f_met = ''.join(T('<div class="lr" style="grid-template-columns:<<c>>"><span class="ico <<k>>" style="width:34px;height:34px;border-radius:10px"><i:<<i>>:16></span><div><b><<t>></b><span class="sub2"><<s>></span></div><<ch>><b class="num r" style="font-size:16px"><<m>></b></div>',
                          c=CMT2, k=k, i=i, t=t, s=s_, ch=(dif_chip(dif) if t == 'Efectivo' else chip('ne', 'info', 'Informativo')), m=m) for (k, i, t, s_), m in zip(METODOS2, MONTOS2))
        cuerpo = T('''<b style="font-size:15px">Revisa el día</b>
<div class="cd" style="padding:0;overflow:hidden;flex:0 0 auto"><div class="lh" style="grid-template-columns:<<c>>"><span></span><span>Método</span><span></span><span class="r">Total</span></div><<f>>
<div class="lr tot" style="grid-template-columns:<<c>>"><span></span><b>Total cobrado hoy</b><span class="m2">31 cobros</span><b class="num r" style="font-size:17px">Q 5,100.50</b></div></div>
<div style="font-size:12.5px;color:#64748B;flex:0 0 auto">Facturas del turno: 27 certificadas · 4 sin certificar (no detienen el cierre; tablero CertCajaCierre).</div>
<<m>>''', c=CMT2, f=f_met, m=(motivo_dif(dif, MOT_CERRAR, 0, 'Se dio cambio de Q 87 sin registrar a un cliente.') if dif else alerta('ok', 'check', 'El efectivo cuadra.', 'No hace falta explicar nada.')))
        izq = 'Al cerrar ya no se pueden registrar cobros en esta caja.'
        btns = T('<button class="btn g"><i:izq:15>Atrás</button><button class="btn p">Entregar<i:der:15></button>')
        return ventana(cab_t('cerrar', centro), cuerpo, pie_t(izq, btns), uno=True)
    # entregar
    rep = T('''<div class="efc" style="background:transparent;border:1px solid #E6E8F0;padding:4px 16px">
<div class="efr"><span>Contaste</span><b><<c>> <<ch>></b></div>
<div class="efr"><span>Queda en la caja para el turno siguiente (fondo fijo)</span><b>Q 200.00</b></div>
<div class="efr big"><span>Entregas</span><b><<e>></b></div></div>
<div><div class="lb">A quién se lo entregas<span class="req">*</span></div><div class="in"><i:user:16:#94A3B8>Marta Gómez · Supervisora<span style="flex:1"></span><i:ab:13></div><div class="ay">Solo personas con permiso de recibir efectivo. «Lo deposito yo» lo deja a tu nombre.</div></div>
<<al>>''', c=q(cont), ch=dif_chip(dif), e=q(cont - 200),
            al=alerta('cy', 'info', '', f'Marta recibe un aviso y confirma con su usuario. Hasta que diga «Recibí», los {q(cont - 200)} siguen a tu nombre.'))
    cuerpo = T('<div style="max-width:560px;width:100%;margin:0 auto;display:flex;flex-direction:column;gap:14px"><<r>></div>', r=rep)
    izq = 'Q 200.00 quedan en la caja para mañana'
    btns = T('<button class="btn g">Atrás</button><button class="btn p"><i:check:15>Cerrar y entregar <<m>></button>', m=q(cont - 200))
    return ventana(cab_t('cerrar', centro), cuerpo, pie_t(izq, btns), uno=True)


v_cerrar = ''
for _p in P_CERRAR:
    for _d in ('cuadra', 'falta'):
        v_cerrar += T('<div style="display:{{v_<<k>>}}"><<x>></div>', k=f'{_p}_{_d}', x=cerrar_estado(_p, _d))
avisos_cerrar = T('''<div style="display:{{avC}}"><div class="tvs" style="position:absolute;right:24px;top:14px;z-index:12;width:380px"><<a>></div></div>
<div style="display:{{avF}}"><div class="tvs" style="position:absolute;right:24px;top:14px;z-index:12;width:380px"><<b>></div></div>''',
                  a=tv('ok', 'check', 'Caja Central cerrada', 'Cuadra · Q 2,450.50 por recibir de Marta Gómez', tiempo=True, pct=70),
                  b=tv('so-wa', 'alerta', 'Caja Central cerrada con − Q 87.00', 'Motivo: faltó cambio. Queda en el corte #813 a tu nombre.', '<button class="btn sm" style="background:#78350F;color:#fff">Ver el corte</button>'))
nota_ce = notas(pila([('Diferencia', 'd', [('cuadra', 'Cuadra'), ('falta', 'Falta')]),
                      ('Cerrar caja', 'p', [('contar', '1 Contar'), ('revisar', '2 Revisar'), ('entregar', '3 Entregar'), ('hecho', 'Cerrada'), ('cargando', 'Cargando'), ('error', 'Error'), ('conflicto', 'Ya cerrado (409)')])], 330))
LOG_CE = (EXTRA_T + " const _p = st.p || 'contar'; const _d = st.d || 'falta';"
          + ''.join(f" out.v_{p_}_{d_} = (_p === '{p_}' && _d === '{d_}') ? 'flex' : 'none';" for p_ in P_CERRAR for d_ in ('cuadra', 'falta'))
          + " out.avC = (_p === 'hecho' && _d === 'cuadra') ? 'block' : 'none'; out.avF = (_p === 'hecho' && _d === 'falta') ? 'block' : 'none';")
tablero_t('CajaTurno1216Cerrar.dc.html', '2 · Cerrar caja con las mismas piezas que abrir: contar (conteo y «Efectivo en caja»), revisar (métodos, facturas y el mismo bloque de motivo), entregar y el resultado con el corte (estado {"p":…}, {"d":"cuadra|falta"})',
          shell2('dia', ['Día a día', 'Cajas'], '<div class="isla" style="flex:1"></div>', '<div class="velo2"></div>' + v_cerrar + avisos_cerrar + nota_ce),
          tlogic({'p': (P_CERRAR, 'contar'), 'd': (['cuadra', 'falta'], 'falta')}, None, LOG_CE))

# =====================================================================================
# 3 · EL PAR (propuesta): abrir y cerrar lado a lado con las mismas cuatro piezas
# =====================================================================================
ESC = 0.555
par = T('''<div class="tit2" style="left:126px;top:84px"><i:abierto:16>Abrir caja</div><div class="tit2" style="left:700px;top:84px"><i:candado:16>Cerrar caja · paso 1 de 3</div>
<div class="esc" style="left:126px;top:116px;transform:scale(<<s>>)"><div style="position:relative;width:1000px;height:800px"><<a>></div></div>
<div class="esc" style="left:700px;top:116px;transform:scale(<<s>>)"><div style="position:relative;width:1000px;height:800px"><<b>></div></div>
<<labs>>
<div class="cd" style="position:absolute;left:126px;right:24px;top:578px;bottom:20px;gap:8px;font-size:13px;line-height:1.5;overflow:auto">
<b style="font-size:14px">Las cuatro piezas que comparten (una sola vez en el código)</b>
<div><span class="mk az" style="position:static;display:inline-flex;margin-right:6px">1</span><b>Encabezado:</b> ícono de caja, «Abrir/Cerrar» + nombre de la caja, quién y cuándo (cajero · fecha y hora o duración), y en el centro «Antes de cobrar» o los pasos. Ayuda y cerrar a la derecha.</div>
<div><span class="mk az" style="position:static;display:inline-flex;margin-right:6px">2</span><b>Conteo:</b> el mismo «Cuenta el efectivo» por billete y moneda en dos columnas, con «Poner en cero». Ya no se escribe el total a mano ni hay montos rápidos (B1).</div>
<div><span class="mk az" style="position:static;display:inline-flex;margin-right:6px">3</span><b>«Efectivo en caja»:</b> de dónde sale lo que debe haber, «Debe haber», «Contado» y Cuadra (verde) · Falta (rojo) · Sobra (ámbar). Al abrir, «Debe haber» es lo que dejó el turno anterior o el fondo fijo.</div>
<div><span class="mk az" style="position:static;display:inline-flex;margin-right:6px">4</span><b>Pie:</b> «Contado · debe haber» con su chip a la izquierda; «Cancelar» y la acción en índigo a la derecha. La que confirma lleva el monto: «Abrir caja con Q 200.00» / «Cerrar y entregar Q 2,363.50».</div>
<div class="m2">Si hay diferencia, los dos piden lo mismo: motivo de una lista y nota (al abrir, debajo de «Efectivo en caja»; al cerrar, en «Revisar», como ya está aprobado). Los dos terminan en una pantalla de resultado con las mismas tres cifras: Debía haber · Contaste · Diferencia.</div>
</div>''', s=ESC, a=abrir_estado('cuadra'), b=cerrar_estado('contar', 'cuadra'),
        labs=''.join(T('<span class="mk az" style="left:<<x>>px;top:<<y>>px"><<n>></span>', x=x, y=y, n=n) for x, y, n in
                     [(114, 120, 1), (688, 120, 1), (114, 190, 2), (688, 190, 2), (560, 166, 3), (1134, 166, 3), (114, 540, 4), (688, 540, 4)]))
tablero_t('CajaTurno1216Par.dc.html', 'Propuesta: abrir y cerrar como un par. Misma ventana, mismo encabezado, mismo conteo, misma tarjeta «Efectivo en caja» y mismo pie con la acción y el monto',
          shell2('dia', ['Día a día', 'Cajas'], '', par), tlogic({}, None, EXTRA_T))

# =====================================================================================
# 4 · ANTES: las dos ventanas de hoy, armadas desde el código
# =====================================================================================
ab_hoy = T('''<div class="md" style="position:relative;left:auto;top:auto;transform:none;width:520px;border-radius:22px">
 <div class="mh" style="padding:18px 20px 10px"><span class="ico ok" style="width:40px;height:40px;border-radius:12px"><i:cob:19></span><div style="flex:1;min-width:0"><b style="font-size:16.5px">Abrir caja</b><div class="m2">Para cobrar necesitas tu caja abierta</div></div><button class="ib"><i:ayuda:16></button><button class="ib"><i:cerrar:16></button></div>
 <div class="mb" style="gap:12px">
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><div class="lb">Caja<span class="req">*</span></div><div class="in" style="background:#F8FAFC;color:#64748B">Caja Central<span style="flex:1"></span><i:ab:13></div></div><div><div class="lb">Cajero</div><div class="in" style="background:#F8FAFC;color:#64748B">Karla Ruiz (tú)</div></div></div>
  <div><div class="lb">Fondo inicial<span class="req">*</span></div><div class="in" style="height:56px;border:2px solid #4F46E5;border-radius:16px;box-shadow:0 0 0 4px rgba(79,70,229,.1)"><b style="color:#4F46E5;font-size:13px">Cuento</b><span style="flex:1"></span><b style="font-size:28px">180.00</b></div>
   <div style="display:flex;justify-content:space-between;font-size:12px;color:#64748B;margin-top:6px"><span>Quedó en el cierre anterior: <b>Q 200.00</b></span><b style="color:#B45309">⚠ No coincide</b></div></div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><button class="btn o" style="justify-content:center;background:#EEF2FF;color:#4338CA;border-color:#EEF2FF">Igual que ayer</button><button class="btn o" style="justify-content:center;background:#EEF2FF;color:#4338CA;border-color:#EEF2FF">Q 300</button><button class="btn o" style="justify-content:center;background:#EEF2FF;color:#4338CA;border-color:#EEF2FF">Q 1,000</button></div>
  <button class="lnk" style="align-self:flex-start;display:flex;gap:6px;align-items:center"><i:cob:14>Contar billetes y monedas</button>
 </div>
 <div class="mf" style="justify-content:space-between"><button class="btn g">Ahora no</button><button class="btn v" style="border-radius:999px"><i:check:15>Abrir caja con Q 180.00</button></div>
</div>''')
ESC2 = 0.58
ce_hoy = cerrar_estado('contar', 'falta').replace('<button class="btn g">Cancelar</button>', '').replace('class="md tn"', 'class="md tn" data-hoy="1"').replace('position:absolute;left:50%;top:50%', '')
ce_hoy = ce_hoy.replace('Karla Ruiz (tú) · abierta 07:58 · 8 h 44 min', 'Karla Ruiz · abierta 07:58 · 8 h 44 min').replace('class="ico ok" style="width:42px;height:42px;border-radius:13px"><i:caja:19>', 'class="ico ok" style="width:42px;height:42px;border-radius:13px"><i:cob:19>')
ce_hoy = ce_hoy.replace('Fondo inicial<small>abriste con lo que dejó el turno anterior</small>', 'Fondo inicial').replace('<button class="btn p">Revisar', '<button class="btn p" style="border-radius:999px">Revisar')
MK_ANTES = [(118, 156, 1), (118, 228, 3), (118, 268, 5), (300, 300, 6), (118, 378, 8), (118, 412, 5), (300, 470, 9), (662, 128, 1), (662, 182, 5), (1124, 160, 6), (1124, 266, 7), (1236, 552, 9)]
antes = T('''<div class="tit2" style="left:130px;top:84px"><span class="antes">Hoy</span>Abrir caja · CajaAperturaModal.vue · 520 px</div><div class="tit2" style="left:676px;top:84px"><span class="antes">Hoy</span>Cerrar caja · CajaCierreModal.vue · 980 px, 3 pasos</div>
<div style="position:absolute;left:130px;top:120px"><<a>></div>
<div class="esc" style="left:676px;top:120px;transform:scale(<<s>>)"><div style="position:relative;width:1000px;height:800px"><<b>></div></div>
<<mk>>
<div class="cd" style="position:absolute;left:130px;width:520px;top:552px;bottom:20px;font-size:12px;line-height:1.42;gap:3px;overflow:auto">
<b style="font-size:13.5px">Lo que no coincide (detalle en CajaTurno1216Diferencias)</b>
<div><b>1</b> Abrir no dice qué caja en el título; cerrar sí («Cerrar Caja Central») y en el paso 3 cambia a «Cerrar el turno · paso 3 de 3».</div>
<div><b>2</b> Cerrar es una ventana ancha de pasos (pantalla completa en el teléfono); abrir, una angosta de un paso (tarjeta en el teléfono).</div>
<div><b>3</b> Quién y cuándo: en abrir son campos apagados; en cerrar, el subtítulo.</div>
<div><b>5</b> Cómo se cuenta: abrir escribe el total («Cuento») y esconde el conteo tras un enlace; cerrar cuenta billete por billete y no deja escribir el total.</div>
<div><b>6</b> Lo esperado: en abrir es una línea gris bajo el campo; en cerrar, la tarjeta «Efectivo en caja» con «Debe haber».</div>
<div><b>7</b> Diferencia: abrir dice «No coincide» en ámbar aunque falte y deja abrir sin motivo; cerrar separa Falta, Sobra y Cuadra y pide motivo.</div>
<div><b>8</b> Montos rápidos Q 300 / Q 1,000 / «Igual que ayer»: no salen de ningún ajuste (el fondo de fábrica es Q 200) y la API ya no quiere el fondo escrito a mano (B1).</div>
<div><b>9</b> Botones: verde «Abrir caja con…» y «Ahora no» contra índigo «Revisar ›» sin «Cancelar»; el resumen del pie solo existe al cerrar.</div>
</div>
<div class="cd" style="position:absolute;left:676px;right:24px;top:604px;bottom:20px;font-size:12.5px;line-height:1.5;gap:4px">
<b style="font-size:13.5px">Y lo que no se ve aquí</b>
<div>Abrir se cierra sola y deja un aviso; cerrar termina en «Caja cerrada» con cifras e impresión. Abrir no guarda el conteo (la API no lo recibe). Ninguno dice quién abrió o cerró ya la caja cuando hay un 409.</div>
</div>''', a=ab_hoy, s=ESC2, b=ce_hoy, mk=''.join(T('<span class="mk" style="left:<<x>>px;top:<<y>>px"><<n>></span>', x=x, y=y, n=n) for x, y, n in MK_ANTES))
tablero_t('CajaTurno1216Antes.dc.html', 'Hoy: abrir y cerrar caja lado a lado, armadas desde el código de main (CajaAperturaModal y CajaCierreModal), con las incoherencias numeradas',
          shell2('dia', ['Día a día', 'Cajas'], '', antes), tlogic({}, None, EXTRA_T))

# =====================================================================================
# 5 · DIFERENCIAS: hoy contra la propuesta
# =====================================================================================
DIFS = [
    ('Contenedor', 'Abrir: ventana angosta (520 px) y tarjeta flotante en el teléfono. Cerrar: ventana ancha (980 px) que en el paso 3 se encoge a 520 px; pantalla completa en el teléfono.', 'La misma ventana ancha en los dos (1000 px, sin encogerse) y pantalla completa en el teléfono.'),
    ('Título', '«Abrir caja» + «Para cobrar necesitas tu caja abierta». «Cerrar Caja Central», que en el paso 3 cambia a «Cerrar el turno · paso 3 de 3: entregar».', '«Abrir Caja Central» / «Cerrar Caja Central» en todos los pasos.'),
    ('Quién y cuándo', 'Abrir: campos apagados «Caja» y «Cajero» en el cuerpo. Cerrar: subtítulo «Karla · abierta 07:58 · 8 h 44 min».', 'Subtítulo en los dos: «Karla Ruiz (tú) · mar 16 dic · 07:58» / «… · abierta 07:58 · 8 h 44 min». Al abrir desde Cobrar sin caja, «Caja» va arriba del conteo.'),
    ('Ícono y pasos', 'Billetera en abrir; billetera y luego billete en cerrar. Pasos solo al cerrar, y solo en pantallas anchas.', 'El mismo ícono de caja. En el centro: «Antes de cobrar» al abrir; Contar · Revisar · Entregar al cerrar.'),
    ('Cómo se cuenta', 'Abrir: escribir el total en un campo enorme con la etiqueta «Cuento»; el conteo por denominación queda tras un enlace, en una columna con su propio scroll. Cerrar: conteo siempre visible en dos columnas.', 'El mismo conteo en los dos, siempre visible, dos columnas en la computadora y una en el teléfono. No se escribe el total.'),
    ('Montos rápidos', '«Igual que ayer», «Q 300» y «Q 1,000» fijos en el código.', 'Se quitan (B1: el fondo no se escribe a mano; el de fábrica es Q 200).'),
    ('Lo esperado', 'Abrir: línea gris «Quedó en el cierre anterior» (solo con permiso de ver cajas y si hubo turno anterior; ignora el fondo fijo del primer turno). Cerrar: tarjeta «Efectivo en caja».', 'La misma tarjeta «Efectivo en caja»: al abrir, de dónde sale lo que debe haber (turno anterior o fondo fijo) ◆; al cerrar, fondo, cobros y salidas.'),
    ('Diferencia', 'Abrir: «No coincide» en ámbar, falte o sobre, y abre sin explicar. Cerrar: Falta en rojo, Sobra en ámbar, Cuadra en verde, motivo y nota obligatorios.', 'Igual en los dos: Falta rojo · Sobra ámbar · Cuadra verde, y el mismo bloque de motivo y nota ◆ (al abrir, debajo de «Efectivo en caja»).'),
    ('Botones', 'Abrir: «Ahora no» y «Abrir caja con Q x» en verde. Cerrar: sin cancelar en el paso 1, «Revisar ›» en índigo con brillo, «Atrás» con borde en el 2 y sin borde en el 3.', '«Cancelar» / «Atrás» sin borde a la izquierda de la acción; la acción siempre en índigo; la que confirma lleva el monto.'),
    ('Pie', 'Solo cerrar resume «Contado · debe haber».', 'Los dos: «Contado · debe haber» con su chip de color.'),
    ('Resultado', 'Abrir se cierra sola con un aviso en la esquina. Cerrar: «Caja cerrada» con 3 cifras, a quién se entregó, imprimir y «Listo».', 'Los dos terminan en su pantalla con las mismas tres cifras (Debía haber · Contaste · Diferencia). Abrir: «Empezar a cobrar». Cerrar: imprimir y «Listo».'),
    ('Avisos', 'Abrir: «Caja abierta» verde siempre. Cerrar: «Caja cerrada», ámbar si hay diferencia.', 'Combinado: vidrio verde si cuadra; sólido ámbar si abre o cierra con diferencia, con «Ver el turno» / «Ver el corte».'),
    ('Ya abierta / cerrada (409)', 'Se muestra el título de la API («Turno abierto») sin decir quién.', 'Pantalla propia: «Esta caja ya está abierta: José Tum la abrió a las 07:52» / «Este turno ya está cerrado: Marta Gómez…» ◆.'),
    ('Clic fuera', 'Abrir se cierra con clic fuera; cerrar también en el paso 1 (se pierde el conteo).', 'Con algo contado, no se cierra con clic fuera; «Cancelar» pide confirmar si hay conteo.'),
    ('Conteo guardado', 'Cerrar envía las denominaciones; abrir no (la API no las recibe).', 'Los dos las guardan ◆; el corte de cierre muestra cómo abrió.'),
    ('Teléfono', 'Cerrar: pantalla completa con «Contado» fijo abajo. Abrir: tarjeta con el conteo en un recuadro con scroll dentro del scroll.', 'Los dos a pantalla completa, conteo en una columna y abajo fijo: Contado · Debe haber · chip y la acción.'),
]
dif_rows = ''.join(T('<div class="cmp"><div><span class="n"><<i>></span><<a>></div><div><<h>></div><div><<p>></div></div>', i=i, a=a, h=h, p=p_) for i, (a, h, p_) in enumerate(DIFS, 1))
dif_card = T('''<section class="isla pan" style="flex:1;min-height:0">
 <div class="cmp h"><div>Qué</div><div><span class="antes" style="margin-right:6px">Hoy</span>Abrir y cerrar en main</div><div>Propuesta</div></div>
 <div class="sc" style="flex:1"><<r>></div>
</section>''', r=dif_rows)
tablero_t('CajaTurno1216Diferencias.dc.html', 'Incoherencias entre abrir y cerrar caja, hoy contra la propuesta (◆ = API que falta)',
          shell2('dia', ['Día a día', 'Cajas', 'Abrir y cerrar'], head('Abrir y cerrar caja: qué no coincide', '16 incoherencias encontradas en el código de main · ◆ = falta en la API', '') + dif_card),
          tlogic({}, None, EXTRA_T))

# =====================================================================================
# 6 · TELÉFONO (propuesta y antes)
# =====================================================================================


def m_turno(tipo, e):
    if tipo == 'abrir':
        cant = C_FONDO_F if e == 'falta' else C_FONDO
        cont, esp = total(cant), ABRIR_ESP
        filas = F_ABRIR
        tit, sub = 'Abrir Caja Central', 'Karla Ruiz (tú) · 07:58 · antes de cobrar'
        prim = 'Abrir caja con ' + q(cont)
    else:
        cant = C_CIERRE if e == 'falta' else C_CIERRE_OK
        cont, esp = total(cant), CIERRE_ESP
        filas = F_CERRAR
        tit, sub = 'Cerrar Caja Central', 'Paso 1 de 3 · Contar · abierta 07:58'
        prim = 'Revisar'
    dif = round(cont - esp, 2)
    if e == 'hecho':
        tri = T('<div class="tri" style="grid-template-columns:1fr"><div><span>Debía haber</span><b>Q 200.00</b></div><div><span>Contaste</span><b>Q 200.00</b></div><div><span>Diferencia</span><b style="color:#15803D">Cuadra</b></div></div>')
        cuerpo = T('<div class="res" style="padding:20px 6px"><span class="big" style="background:#DCFCE7;color:#15803D"><i:check:34></span><h3>Caja abierta</h3><p class="m2" style="margin:0">Caja Central · 07:59 · turno #813</p><<t>></div>', t=tri)
        barra = T('<div class="mbar3"><button class="btn p"><i:cob:15>Empezar a cobrar</button></div>')
        return T('<div class="mpant"><<h>><div class="msc"><<c>></div><<b>></div>', h=cab_m(tit, 'Abierta'), c=cuerpo, b=barra)
    efc = T('<div class="efc" style="padding:12px 14px"><h4>Efectivo en caja</h4><<f>><div class="efr big"><span>Debe haber</span><b><<e>></b></div></div>',
            f=''.join(T('<div class="efr"><span><<a>><<s>></span><b><<b>></b></div>', a=a, s=(f'<small>{s_}</small>' if s_ else ''), b=b) for a, s_, b in filas), e=q(esp))
    mot = motivo_dif(dif, MOT_ABRIR, 0, 'Ayer José dio Q 20 de cambio a Zona 4.') if (tipo == 'abrir' and dif) else ''
    cuerpo = T('<<ef>><div class="hd2"><b>Cuenta el efectivo</b><span style="flex:1"></span><button class="lnk">Poner en cero</button></div><<c>><<m>>', ef=efc, c=conteo(cant, 1), m=mot)
    barra = T('<div class="mbar3"><div class="sm3"><span class="m2">Contado</span><b><<c>></b><span style="flex:1"></span><<ch>></div><div style="display:flex;gap:8px"><button class="btn g" style="flex:0 0 auto">Cancelar</button><button class="btn p" style="flex:1"><<i>><<t>></button></div></div>',
              c=q(cont), ch=dif_chip(dif), t=prim, i=T('<i:abierto:15>') if tipo == 'abrir' else '')
    return T('<div class="mpant"><<h>><div class="msc"><<c>></div><<b>></div>', h=cab_m(tit, sub), c=cuerpo, b=barra)


M_AB = ['cuadra', 'falta', 'hecho']
mab = ''.join(T('<div style="display:{{e.<<k>>.v}}"><<x>></div>', k=k, x=m_turno('abrir', k)) for k in M_AB)
tablero_t('CajaTurno1216AbrirMovil.dc.html', '1 · Abrir caja en el teléfono: pantalla completa como el cierre, «Debe haber» arriba, el mismo conteo en una columna y abajo fijo Contado · chip · «Abrir caja con…» (estado {"e":"cuadra|falta|hecho"})',
          '<div class="mfr" style="position:relative">' + mab + '</div>', tlogic({'e': (M_AB, 'cuadra')}, None, EXTRA_T), movil=True)
M_CE = ['cuadra', 'falta']
mce = ''.join(T('<div style="display:{{e.<<k>>.v}}"><<x>></div>', k=k, x=m_turno('cerrar', k)) for k in M_CE)
tablero_t('CajaTurno1216CerrarMovil.dc.html', '2 · Cerrar caja en el teléfono, paso «Contar»: misma pantalla que abrir, con el resumen del turno arriba (estado {"e":"cuadra|falta"})',
          '<div class="mfr" style="position:relative">' + mce + '</div>', tlogic({'e': (M_CE, 'falta')}, None, EXTRA_T), movil=True)

# --- teléfono de hoy: abrir es una tarjeta flotante; cerrar, pantalla completa
mv_ab_hoy = T('''<div class="mpant" style="background:rgba(15,23,42,.45)"><div style="position:absolute;left:10px;right:10px;top:120px;background:#fff;border-radius:20px;display:flex;flex-direction:column;overflow:hidden">
<div style="display:flex;gap:10px;padding:14px;align-items:center"><span class="ico ok"><i:cob:18></span><div style="flex:1"><b>Abrir caja</b><div class="m2">Para cobrar necesitas tu caja abierta</div></div><i:cerrar:16></div>
<div style="padding:0 14px 12px;display:flex;flex-direction:column;gap:10px">
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="in" style="background:#F8FAFC;color:#64748B;font-size:13px">Caja Central</div><div class="in" style="background:#F8FAFC;color:#64748B;font-size:13px">Karla (tú)</div></div>
<div class="in" style="height:52px;border:2px solid #4F46E5;border-radius:16px"><b style="color:#4F46E5;font-size:12px">Cuento</b><span style="flex:1"></span><b style="font-size:24px">200.00</b></div>
<div class="m2">Quedó en el cierre anterior: <b>Q 200.00</b> · <b style="color:#15803D">Coincide</b></div>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px"><span class="btn o sm" style="justify-content:center;background:#EEF2FF;color:#4338CA">Igual que ayer</span><span class="btn o sm" style="justify-content:center;background:#EEF2FF;color:#4338CA">Q 300</span><span class="btn o sm" style="justify-content:center;background:#EEF2FF;color:#4338CA">Q 1,000</span></div>
<span class="lnk">Escribir el total</span>
<div style="height:150px;overflow:hidden;border-radius:12px;background:#F6F7FB;padding:8px;display:flex;flex-direction:column;gap:6px"><<c>></div>
</div>
<div style="display:flex;justify-content:space-between;padding:12px 14px;background:#F8F9FB;border-top:1px solid #EEF0F5"><span class="btn g">Ahora no</span><span class="btn v" style="border-radius:999px"><i:check:14>Abrir caja con Q 200.00</span></div>
</div></div>''', c=conteo(C_FONDO, 1).split('<div class="dgrp">Monedas')[0])
mv_ce_hoy = T('<div class="mpant"><<h>><div class="msc" style="padding-bottom:120px"><div class="hd2"><b>Cuenta el efectivo</b><span style="flex:1"></span><button class="lnk">Poner en cero</button></div><<c>></div><div class="mbar3"><div class="sm3"><span class="m2">Contado</span><b>Q 2,563.50</b><span style="flex:1"></span><<ch>></div><button class="btn p" style="border-radius:999px">Revisar<i:der:15></button></div></div>',
              h=cab_m('Cerrar Caja Central', 'Paso 1 de 3 · Contar'), c=conteo(C_CIERRE, 2), ch=chip('er', 'cmenos', 'Falta Q 87.00'))
tablero_t('CajaTurno1216AntesMovil.dc.html', 'Hoy en el teléfono: abrir es una tarjeta flotante con el conteo en un recuadro con scroll; cerrar es pantalla completa con «Contado» fijo abajo (estado {"v":"abrir|cerrar"})',
          '<div class="mfr" style="position:relative">' + T('<div style="display:{{v.abrir.v}}"><<a>></div><div style="display:{{v.cerrar.v}}"><<b>></div>', a=mv_ab_hoy, b=mv_ce_hoy) + '</div>',
          tlogic({'v': (['abrir', 'cerrar'], 'abrir')}, None, EXTRA_T), movil=True)


# =====================================================================================
# canvas.json: página «Abrir y cerrar caja (propuesta 16 dic)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'caja_turno_1216'
    nombre = 'Abrir y cerrar caja (propuesta 16 dic, pendiente de aprobar)'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': nombre})
    d['notes']['tituloCajaTurno'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Abrir y cerrar caja · propuesta (16 dic), pendiente de aprobar', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloCajaTurno' not in d['noteOrder']:
        d['noteOrder'].append('tituloCajaTurno')
    orden = ['CajaTurno1216Antes.dc.html', 'CajaTurno1216Diferencias.dc.html', 'CajaTurno1216Par.dc.html', 'CajaTurno1216Abrir.dc.html', 'CajaTurno1216Cerrar.dc.html']
    moviles = {b[0]: b for b in BOARDS if b[2]}
    titulos = {b[0]: b[1] for b in BOARDS}
    for i, fn in enumerate(orden):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulos[fn], 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
        mfn = fn.replace('.dc.html', 'Movil.dc.html')
        if mfn in moviles:
            d['boards'][mfn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': moviles[mfn][1], 'w': 390, 'x': 1360, 'y': i * 1000}
            if mfn not in d['order']:
                d['order'].append(mfn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
