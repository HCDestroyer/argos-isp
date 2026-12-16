# Facturación › Pagos · PROPUESTA (16 dic 2026, pendiente de aprobación del PM). Nada de esto es regla todavía.
# Pedido del PM, textual: «en la vista de pagos no tiene menú contextual, no tiene ficha, hay acciones que se pueden
# resolver en modales». Hoy (apps/web/app/pages/pagos/index.vue) el menú «⋯» solo trae «Ver pago», «Ver cliente» y
# «Cobrar otra vez»; la fila lleva a /pagos/:id, una página sin vista rápida, y «Mover» abre otra página
# (/pagos/:id/mover) para un formulario corto.
#
# Suma lo ya aprobado que toca Pagos, sin cambiarlo:
#   · Adjunto al cobrar (adjunto_cobro.py, AdjPago/AdjPagoMovil): el clip en la fila, el filtro de comprobante, la vista
#     rápida con el comprobante, agregar después y reemplazar con motivo.
#   · Certificación opcional (certificacion_caja.py, CertCajaPago): la columna «SAT», el filtro «Sin certificar» y
#     «Certificar ahora» en la ficha del pago.
#   · Auditoría de pantallas (auditoria_1216.py): el patrón de listas Aud1216Listas (esqueleto, «Actualizando…»,
#     «Ver 25/50/100», paginación, búsqueda y filtros fijos con scroll solo en las filas), los mensajes por gravedad
#     (Aud1216Mensajes) y los avisos «Combinado» (Aud1216Avisos).
#   · Las pestañas Pagos / Anulados / Devoluciones de saldo (ContaB5Devoluciones, 14 dic) y la confirmación de 4 niveles
#     (auditoria-2026-11-30.md).
#
#   Pagos1216Lista(+Movil)      1 · Lista con el patrón de listas: fecha, cliente, monto, método, caja o cajero, estado,
#                               comprobante y SAT; menú «⋯» por fila (frecuentes primero, peligrosas al final y en
#                               rojo, filtrado por permisos) y sus estados (estado {"s":…}, {"m":…}, {"tema":"osc"})
#   Pagos1216Vista              2 · Vista rápida al lado de la lista: datos, facturas que cubre, saldo a favor,
#                               comprobante y SAT, con las acciones de todos los días (estado {"v":…})
#   Pagos1216Ficha(+Movil)      2 · Página propia del pago: franja con identidad, contadores, una acción principal y
#                               «Más»; pestañas Resumen, Contabilidad e Historial (estado {"t":…}, {"e":…}, {"m":…})
#   Pagos1216Acciones(+Movil)   3 · Acciones en ventanas: anular con motivo (nivel 2), mover a otra factura o a saldo a
#                               favor (panel lateral: 5 campos), reimprimir, adjuntar y reemplazar comprobante,
#                               certificar ahora, cerrar diferencia, el 409 con su motivo y el aviso al terminar
#                               (estado {"m":…} / {"p":…})
#   Pagos1216Antes              la pantalla de hoy armada desde el código (sin levantar el panel), para comparar
#
# La marca violeta «◆» = API que falta (pedida en decisiones-pm.md, «Pagos (propuesta 16 dic, pendiente de aprobar)»).
# Estados (render.js): en todos {"tema":"osc"} oscuro y {"notas":"no"} oculta las cajas de anotación y de preguntas.
# Uso: python3 pagos_1216.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 pagos_1216.py
# Dibujar: node ../herramientas/render.js ../tableros/Pagos1216Lista.dc.html salida.png 1280 900 '{"m":"menu"}'
import os
import re
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_PAGOS = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de certificacion_caja.py (que trae adjunto_cobro.py → conta_b5b10.py → pendientes_1203.py) hasta antes de sus
# tableros: marco, isla, alertas, chips, ventanas, paneles, menú de fila, preguntas para el PM, modo oscuro y las piezas
# del comprobante (fr, TH_IMG…). Sus tableros intermedios se escriben en una carpeta temporal.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pagos1216-')
_src = open(os.path.join(_GEN, 'certificacion_caja.py')).read()
exec(_src.split("\ntablero_c('CertCajaAjuste.dc.html'")[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_PAGOS
SALIDA = _SALIDA_PAGOS
_g['SALIDA'] = _SALIDA_PAGOS
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS.clear()

# del patrón de listas y de los avisos aprobados (auditoria_1216.py): su CSS y sus piezas, tal cual
_aud = open(os.path.join(_GEN, 'auditoria_1216.py')).read()
CSS_L = re.search(r"CSS_L = '''(.*?)'''", _aud, re.S).group(1)
CSS_V = re.search(r"CSS_V = '''(.*?)'''", _aud, re.S).group(1)
exec(re.search(r"(def tv\(tipo.*?)\n\n\nV_OK", _aud, re.S).group(1))

ic.setdefault('anular', '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>')

CSS_P = CSS_C + CSS_L + CSS_V + '''
.fijo{flex:0 0 auto}
.lr.on{background:#F5F7FF;box-shadow:inset 3px 0 0 #4F46E5}
.lr.anu .tach{text-decoration:line-through;color:#94A3B8}
.vq{position:absolute;right:30px;top:206px;bottom:30px;width:440px;z-index:5;border-radius:22px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 48px -16px rgba(16,24,40,.32)}
.secc{border:1px solid #E7EAEE;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.secc .tt{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.osc .secc{border-color:#222A40}
.fa{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:4px 12px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9;font-size:13px}
.fa:first-of-type{border-top:0}
.fa.tot{font-weight:700}
.osc .fa{border-color:#1A2235}
.franja{display:flex;align-items:center;gap:14px;padding:16px 20px;flex:0 0 auto;border-radius:22px}
.franja .cnt{display:flex;gap:0;flex:0 0 auto;border:1px solid #EEF0F5;border-radius:14px}
.franja .cnt>div{padding:7px 14px;border-left:1px solid #EEF0F5;display:flex;flex-direction:column;gap:1px;min-width:0}
.franja .cnt>div:first-child{border-left:0}
.franja .cnt span{font-size:11.5px;color:#64748B;white-space:nowrap}.franja .cnt b{font-size:16px;font-variant-numeric:tabular-nums;white-space:nowrap}
.osc .franja .cnt,.osc .franja .cnt>div{border-color:#1E2638}
.col2{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:14px;align-items:start}
.tl{display:flex;flex-direction:column}
.tl .ti2{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:12px;padding:12px 0;border-top:1px solid #F1F5F9;font-size:13px;align-items:flex-start}
.tl .ti2:first-child{border-top:0}
.tl .ti2 .ico{width:34px;height:34px;border-radius:10px}
.tl .ti2 .qn{font-size:12px;color:#64748B;margin-top:2px}
.tl .ti2 .cu{font-size:12px;color:#64748B;white-space:nowrap;text-align:right}
.osc .tl .ti2{border-color:#1A2235}
.asg{display:grid;grid-template-columns:minmax(0,1fr) 120px 120px;gap:10px;padding:9px 0;border-top:1px solid #F1F5F9;font-size:13px;align-items:center}
.asg.h{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;border-top:0}
.asg.t{font-weight:700;border-top:1.5px solid #CBD5E1}
.asg>.r{text-align:right;font-variant-numeric:tabular-nums}
.osc .asg{border-color:#1A2235}.osc .asg.t{border-color:#334155}
.det{font-size:12px;color:#64748B;display:flex;gap:6px;align-items:center;cursor:pointer}
.fil2{display:flex;gap:8px;align-items:center;flex-wrap:nowrap}
.fil2 .selp{height:36px}
.fil2 .selp.on{border-color:#A5B4FC;background:#EEF2FF;color:#3730A3}
.osc .fil2 .selp.on{background:rgba(129,140,248,.16);border-color:#818CF8;color:#C7D2FE}
.opr{display:flex;gap:10px;align-items:flex-start;border:1.5px solid #E2E8F0;border-radius:14px;padding:10px 12px;font-size:13px}
.opr.on{border-color:#4F46E5;background:#EEF2FF}
.opr b{display:block;font-size:13.5px}.opr small{display:block;color:#64748B;font-size:12px;line-height:1.4}
.osc .opr{border-color:#1E2638}.osc .opr.on{background:rgba(129,140,248,.14);border-color:#818CF8}.osc .opr small{color:#94A3B8}
.velom{position:absolute;inset:0;background:rgba(15,23,42,.45);z-index:11}
.mhoja{position:absolute;left:0;right:0;bottom:0;z-index:12;background:#fff;border-radius:24px 24px 0 0;box-shadow:0 -16px 40px rgba(15,23,42,.25);padding:8px 14px 22px;flex-direction:column;gap:10px;max-height:86%}
.mhoja .grip{align-self:center;width:44px;height:5px;border-radius:99px;background:#CBD5E1;flex:0 0 auto}
.mhoja .hsc{overflow:auto;min-height:0;display:flex;flex-direction:column;gap:10px}
.mhoja .mi{display:flex;gap:12px;padding:12px 8px;border-radius:12px;font-size:15px;font-weight:600;align-items:center;color:#0F172A;min-height:48px}
.mhoja .mi small{display:block;font-weight:500;font-size:12px;color:#64748B}
.mhoja .mi.rj{color:#B91C1C}.mhoja .mi.off{color:#94A3B8}
.mhoja hr{border:0;border-top:1px solid #F1F5F9;margin:2px 6px;width:auto}
.osc .mhoja{background:#121828}.osc .mhoja .grip{background:#334155}.osc .mhoja .mi{color:#E2E8F0}.osc .mhoja .mi.rj{color:#F87171}.osc .mhoja hr{border-color:#222A40}
.mfil{display:flex;gap:8px;align-items:center;padding:0 12px 8px;flex:0 0 auto}
.mfil .busca{flex:1;height:44px}
.mbt{display:inline-flex;align-items:center;gap:6px;height:44px;padding:0 14px;border-radius:999px;border:1px solid #E2E8F0;background:#fff;font-weight:600;font-size:13.5px;color:#334155;white-space:nowrap}
.mbt .c{font-size:11px;font-weight:700;border-radius:999px;padding:1px 7px;background:#4F46E5;color:#fff}
.osc .mbt{background:#121A2B;border-color:#1E2638;color:#E2E8F0}
.mpg{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-bottom:1px solid #E7EAEE}
.mpg:last-child{border-bottom:0}
.osc .mpg{border-color:#222A40}
.hl{background:#FEF3C7;color:#78350F;border-radius:4px;padding:0 4px}.osc .hl{background:rgba(245,158,11,.2);color:#FCD34D}
.antes{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#B45309;background:#FEF3C7;border-radius:999px;padding:3px 10px}
'''


def tablero_p(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_P, movil=movil)


def pagin(texto='Mostrando <b class="num">1–50</b> de <b class="num">1,284</b>', ant=False, sig=True, tam='50'):
    t = ''.join('<span class="%s">%s</span>' % ('on' if x == tam else '', x) for x in ('25', '50', '100'))
    return T('<div class="pag"><span>Ver</span><span class="tam"><<t>></span><span style="flex:1"><<x>></span><button class="btn o sm" style="<<a>>"><i:izq:14>Anterior</button><button class="btn o sm" style="<<s>>">Siguiente<i:der:14></button></div>',
             t=t, x=texto, a='' if ant else 'opacity:.45', s='' if sig else 'opacity:.45')


EXTRA_P = "out.verNotas = st.notas === 'no' ? 'none' : 'block';"

# =====================================================================================
# Datos de ejemplo (los mismos pagos que AdjPago y CertCajaPago)
# =====================================================================================
SIN_C = ('wa', 'reloj', 'Sin certificar')
CERT = ('ok', 'check', 'Certificada')
RECH_S = ('er', 'x', 'Rechazada')
NOSAT = ('ne', 'sinfac', 'Solo recibo')
REG = ('ok', 'check', 'Registrado')
ANU = ('ne', 'anular', 'Anulado')
PAGOS = [
    # (id, fecha, recibo, cliente, codigo, monto, metodo, ref, caja, cajero, estado, clip, sat, sat_sub)
    ('r81', '16 dic 10:12', 'R-009581', 'José López', 'CLI-00412', 'Q 400.00', ('cy', 'banco', 'Depósito'), 'boleta 88213490', 'Caja Central', 'Karla Ruiz', REG, True, SIN_C, '0 de 2'),
    ('r80', '16 dic 10:01', 'R-009580', 'Hotel Las Palmas', 'C-000877', 'Q 1,350.00', ('cy', 'rayo', 'Transferencia'), 'ref. 55120111', 'Caja Central', 'Karla Ruiz', REG, True, CERT, '3 de 3'),
    ('r79', '16 dic 09:48', 'R-009579', 'Ferretería El Clavo', 'C-001102', 'Q 350.00', ('ne', 'cob', 'Efectivo'), '', 'Caja Zona 4', 'José Tum', REG, False, RECH_S, '1 de 2'),
    ('r77', '16 dic 09:20', 'R-009577', 'Marta Gómez', 'C-000301', 'Q 225.00', ('cy', 'rayo', 'Transferencia'), 'ref. 55120098', 'Ventanilla interna', 'Karla Ruiz', REG, False, NOSAT, 'caja sin factura'),
    ('r74', '15 dic 17:02', 'R-009574', 'Luis Tum', 'C-000118', 'Q 200.00', ('cy', 'banco', 'Remesa'), 'RM 7734-0021', 'Caja Mercado', 'Luis Ajú', REG, True, CERT, '1 de 1'),
    ('r70', '15 dic 15:30', 'R-009570', 'Rosa Méndez', 'CLI-00398', 'Q 175.00', ('nf', 'tarjeta', 'Tarjeta'), 'aut. 004512', 'En línea · Portal', 'pasarela', REG, False, CERT, '1 de 1'),
    ('r66', '15 dic 11:15', 'R-009566', 'Hotel Posada del Valle', 'C-000877', 'Q 430.71', ('cy', 'rayo', 'Transferencia'), 'ACH 99001277', 'Banco · conciliación', 'Sofía Méndez', REG, True, CERT, '2 de 2'),
    ('r60', '14 dic 16:40', 'R-009560', 'Juan Pérez', 'C-000220', 'Q 200.00', ('cy', 'banco', 'Depósito'), 'boleta 77119980', 'Caja Mercado', 'Luis Ajú', ANU, True, CERT, '1 de 1'),
    ('r58', '14 dic 12:10', 'R-009558', 'Colegio Belén', 'C-000951', 'Q 900.00', ('ne', 'cheque', 'Cheque'), 'Banrural 000731', 'Caja Central', 'Karla Ruiz', REG, True, CERT, '2 de 2'),
    ('r55', '14 dic 10:02', 'R-009555', 'Aura Batz', 'C-000412', 'Q 150.00', ('ne', 'cob', 'Efectivo'), '', 'Caja Zona 4', 'José Tum', REG, False, CERT, '1 de 1'),
]
CPL = '96px minmax(0,1.35fr) 100px minmax(0,1.1fr) minmax(0,1.15fr) 112px 20px 122px 32px'
CAB = ['Fecha', 'Cliente', '<span style="display:block;text-align:right">Monto</span>', 'Método', 'Caja o cajero', 'Estado', '<span title="Comprobante"><i:clip:13></span>', 'SAT', '']


def fila_p(r, sel=''):
    i, fe, rec, cli, cod, m, met, ref, caja, cajero, est, clip, sat, ssub = r
    anu = est[2] == 'Anulado'
    return T('<div class="lr <<on>> <<an>>" style="grid-template-columns:<<c>>;min-height:54px"><div><span class="m2" style="display:block;font-size:12.5px;color:#334155"><<fe>></span><span class="mnum m2"><<rec>></span></div>'
             '<div><b class="el" style="display:block"><<cl>></b><span class="m2 el" style="display:block"><<cod>></span></div><b class="num <<tc>>" style="text-align:right"><<m>></b>'
             '<div><<mt>><span class="m2 el" style="display:block;margin-top:2px"><<rf>></span></div><div><span class="el" style="display:block"><<ca>></span><span class="m2 el" style="display:block"><<cj>></span></div>'
             '<div><<e>></div><span title="<<tt>>" style="color:#6366F1"><<cp>></span><div><<s>><span class="m2" style="display:block;margin-top:2px"><<ss>></span></div><span class="ib" aria-label="Más acciones del pago <<rec>>"><i:mas:16></span></div>',
             on=sel, an='anu' if anu else '', tc='tach' if anu else '', c=CPL, fe=fe, rec=rec, cl=cli, cod=cod, m=m, mt=chip(*met), rf=ref or '&nbsp;', ca=caja, cj=cajero, e=chip(*est),
             cp=T('<i:clip:15>') if clip else '', tt='Con comprobante' if clip else 'Sin comprobante', s=chip(*sat) if not anu else chip('ne', 'x', 'Sigue certificada'), ss=ssub if not anu else 'la factura no cambia')


def filas_p(sel_id=None, n=None):
    return ''.join(fila_p(r, 'on' if r[0] == sel_id else '') for r in PAGOS[:n])


FIL_SK = ''.join(T('<div class="lr" style="grid-template-columns:<<c>>;min-height:54px"><div style="display:flex;flex-direction:column;gap:6px"><span class="sk" style="width:80%"></span><span class="sk" style="width:60%;height:9px"></span></div>'
                   '<div style="display:flex;flex-direction:column;gap:6px"><span class="sk" style="width:<<w>>%"></span><span class="sk" style="width:40%;height:9px"></span></div><span class="sk" style="width:70%;margin-left:auto"></span>'
                   '<span class="sk c"></span><div style="display:flex;flex-direction:column;gap:6px"><span class="sk" style="width:70%"></span><span class="sk" style="width:45%;height:9px"></span></div><span class="sk c"></span><span></span><span class="sk c"></span><span></span></div>',
                   c=CPL, w=45 + (k * 17) % 40) for k in range(9))

TABS_P = tabs([('cob', 'Pagos', '1,284'), ('anular', 'Anulados', '23'), ('devolver', 'Devoluciones de saldo')], 0)
FILTROS = T('''<div class="fil2"><span class="busca" style="flex:1;min-width:0;height:36px"><i:bus:15>Cliente, recibo, boleta o referencia…</span>
<span class="selp"><i:cal:14>Últimos 30 días<i:ab:13></span><span class="selp"><i:cob:14>Método<i:ab:13></span><span class="selp"><i:caja:14>Caja o cajero<i:ab:13></span>
<span class="selp {{fClip}}"><i:clip:14>Comprobante<i:ab:13></span><span class="selp {{fSat}}"><i:sello:14>{{fSatTx}}<i:ab:13></span></div>''')
LH_P = T('<div class="lh fijo" style="grid-template-columns:<<c>>"><<h>></div>', c=CPL, h=''.join(f'<span>{x}</span>' for x in CAB))


def tarjeta_lista(cuerpo, pie, barra=False, cobrar=True):
    return T('''<section class="isla pan" style="flex:1;min-width:0;position:relative">
 <div class="fijo" style="padding:12px 18px 10px;display:flex;align-items:center;gap:10px"><<tb>><span style="flex:1"></span><span style="display:{{cobV}}"><button class="btn v sm"><i:cob:14>Cobrar</button></span></div>
 <div class="fijo" style="padding:0 18px 12px"><<f>></div>
 <<b>><<lh>>
 <div class="sc" style="flex:1;position:relative"><<x>></div>
 <<p>>
</section>''', tb=TABS_P, f=FILTROS, b='<div class="prog"><i></i></div>' if barra else '', lh=LH_P, x=cuerpo, p=pie)


def centro(ico_cls, ico, tit, txt, boton):
    return T('<div style="height:100%;min-height:300px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:40px;text-align:center"><span class="ico <<c>>"><i:<<i>>:18></span><b><<t>></b><span class="m2" style="max-width:440px"><<x>></span><<b>></div>', c=ico_cls, i=ico, t=tit, x=txt, b=boton)


# =====================================================================================
# 1 · LISTA DE PAGOS
# =====================================================================================
L_EST = {
    'datos': tarjeta_lista(filas_p(), pagin()),
    'inicial': tarjeta_lista(FIL_SK, pagin('Cargando pagos…', False, False)),
    'actualizando': tarjeta_lista('<span class="actu" role="status"><span class="rueda"></span>Actualizando: sin certificar…</span><div class="atn">' + filas_p() + '</div>', pagin('Se están trayendo los pagos sin certificar', False, False), barra=True),
    'vaciofiltro': tarjeta_lista(centro('ne', 'filtro', 'Ningún pago con estos filtros', 'Hay 1,284 pagos en los últimos 30 días; «Sin certificar» y «Caja Mercado» juntas no dejan ninguno.', '<button class="btn o sm"><i:x:14>Quitar filtros</button>'), pagin('Sin resultados', False, False)),
    'vacio': tarjeta_lista(centro('nf', 'cob', 'Todavía no hay pagos', 'Aparecen aquí al cobrar en una caja, al aprobar un comprobante, al conciliar el banco o cuando el cliente paga en línea.', '<button class="btn v sm"><i:cob:14>Cobrar</button>'), ''),
    'error': tarjeta_lista(centro('er', 'alerta', 'No se pudieron leer los pagos', 'El servidor dijo: «Tiempo de espera agotado». No mostramos totales hasta poder leerlos.', '<button class="btn p sm"><i:refresh:14>Reintentar</button>'), ''),
    'errorpag': tarjeta_lista(filas_p(n=7) + T('<div style="margin:12px 18px" class="av2 er"><span class="ai" style="background:#FEE2E2"><i:alerta:14></span><div style="flex:1;min-width:0"><b>No se pudo traer la página siguiente.</b> Lo de arriba sigue siendo válido. El servidor dijo: «Tiempo de espera agotado».</div><button class="btn o sm"><i:refresh:14>Reintentar</button></div>'),
                              pagin('Mostrando <b class="num">51–100</b> de <b class="num">1,284</b>', True, True)),
    'lectura': tarjeta_lista(filas_p(), pagin()),
}
IDS_LS = list(L_EST)

# menú «⋯» de la fila (frecuentes primero; peligrosas al final, separadas y en rojo; filtrado por permisos)
MENU_COMPLETO = [
    ('', 'ojo', 'Ver ficha', ''),
    ('', 'ext', 'Abrir el pago', ''),
    ('', 'imp', 'Ver o reimprimir recibo', 'R-009581 · ticket de la caja o PDF'),
    ('', 'clip', 'Ver comprobante', 'boleta-88213490.jpg'),
    ('', 'sello', 'Certificar ahora', '2 facturas sin certificar'),
    '-',
    ('', 'user', 'Ir al cliente', ''),
    ('', 'cob', 'Cobrar otra vez', ''),
    '-',
    ('rj', 'mover', 'Mover a otra factura o a saldo a favor', 'Con motivo · el pago sigue registrado'),
    ('rj', 'anular', 'Anular pago', 'Con motivo · las 2 facturas vuelven a deber'),
]
MENU_LECT = [
    ('', 'ojo', 'Ver ficha', ''),
    ('', 'ext', 'Abrir el pago', ''),
    ('', 'imp', 'Ver o reimprimir recibo', 'R-009581 · ticket de la caja o PDF'),
    ('', 'clip', 'Ver comprobante', 'boleta-88213490.jpg'),
    '-',
    ('', 'user', 'Ir al cliente', ''),
]
MENU_SIN = [
    ('', 'ojo', 'Ver ficha', ''),
    ('', 'ext', 'Abrir el pago', ''),
    ('', 'imp', 'Ver o reimprimir recibo', 'R-009579 · ticket de la caja o PDF'),
    ('', 'clip', 'Adjuntar comprobante', 'Foto o PDF · queda en la bitácora'),
    ('', 'refresh', 'Reintentar certificación', 'La SAT rechazó 1 de 2 · NIT del cliente'),
    '-',
    ('', 'user', 'Ir al cliente', ''),
    ('', 'cob', 'Cobrar otra vez', ''),
    '-',
    ('', 'dif', 'Cerrar diferencia', 'Quedó Q 0.50 en A-2011 · como gasto'),
    ('rj', 'mover', 'Mover a otra factura o a saldo a favor', 'Con motivo · el pago sigue registrado'),
    ('rj', 'anular', 'Anular pago', 'Con motivo · las 2 facturas vuelven a deber'),
]
MENU_ANU = [
    ('', 'ojo', 'Ver ficha', 'Vista rápida · solo ver'),
    ('', 'ext', 'Abrir el pago', 'Contabilidad con el reverso e historial'),
    ('', 'imp', 'Ver recibo', 'Sale con la marca «ANULADO»'),
    ('', 'clip', 'Ver comprobante', 'Se conserva: nada se borra'),
    '-',
    ('', 'user', 'Ir al cliente', ''),
    '-',
    ('off', 'anular', 'Anular pago', 'Ya está anulado (15 dic, Sofía Méndez)'),
]
MENUS = (menu_fila('menu', 'right:46px;top:300px', MENU_COMPLETO) + menu_fila('lect', 'right:46px;top:300px', MENU_LECT)
         + menu_fila('sin', 'right:46px;top:304px', MENU_SIN).replace('top:304px', 'top:300px') + menu_fila('anu', 'right:46px;top:320px', MENU_ANU))
# los menús se abren junto a su fila: r81 (fila 1), r79 (fila 3), r60 (fila 8)
MENUS = MENUS.replace("display:{{m.sin.v}};right:46px;top:300px", "display:{{m.sin.v}};right:46px;bottom:70px").replace("display:{{m.anu.v}};right:46px;top:320px", "display:{{m.anu.v}};right:46px;bottom:60px")

NOTA_L = notas(pila([('Lista', 's', [('datos', 'Con datos'), ('inicial', 'Cargando'), ('actualizando', 'Actualizando'), ('vaciofiltro', 'Vacío por filtro'), ('vacio', 'Vacío'), ('error', 'Error'), ('errorpag', 'Error de página'), ('lectura', 'Solo lectura')]),
                     ('Menú «⋯» de la fila', 'm', [('no', 'Cerrado'), ('menu', 'Con permisos'), ('lect', 'Solo lectura'), ('sin', 'Sin comprobante y rechazada'), ('anu', 'Pago anulado')])], 330).replace('right:28px', 'left:124px;right:auto'))
PREG_L = notas(preg('¿qué se esconde y qué se apaga en el menú?', 'Cada opción pide su permiso (pagos.anular, pagos.desaplicar o pagos.reasignar, pagos.adjuntar_comprobante, fel.certificar…).',
                    'esconder lo que el usuario no tiene permiso de hacer (el cajero no ve «Anular» ni «Mover») y apagar con el motivo lo que no se puede por el estado del pago (anulado, con retención, ya devuelto).',
                    'right:28px;bottom:28px;width:420px'))
PREG_L = T('<div style="display:{{m.no.b}}"><<p>></div>', p=PREG_L)
LOG_L = (EXTRA_P + " const s = st.s || 'datos'; out.cobV = s === 'lectura' ? 'none' : 'inline';"
         " out.fSat = s === 'actualizando' || s === 'vaciofiltro' ? 'on' : ''; out.fSatTx = out.fSat ? 'Sin certificar' : 'SAT'; out.fClip = '';"
         " if (s === 'lectura' && (st.m || 'no') === 'menu') { out.m.menu.v = 'none'; out.m.lect.v = 'flex'; }")
sub_l = 'Redes del Valle · lo que se cobró, dónde, quién lo cobró y si ya está en la SAT'
cuerpo_l = head('Pagos', sub_l, SEL_EMP + TEMA_HINT, 'Ayuda: pagos') + estado('s', IDS_LS, L_EST) if False else None


def est_blk(grupo, ids, html_por_id):
    return ''.join(T('<div style="display:{{<<g>>.<<i>>.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<h>></div>', g=grupo, i=i, h=html_por_id[i]) for i in ids)


cuerpo_l = head('Pagos', sub_l, SEL_EMP + TEMA_HINT, 'Ayuda: pagos') + est_blk('s', IDS_LS, L_EST)
lect_av = T('<div style="display:{{s.lectura.v}};position:absolute;left:calc(50% + 46px);transform:translateX(-50%);bottom:26px;z-index:7"><<a>></div>',
            a=alerta('ne', 'ojo', 'Solo puedes ver.', 'Tu rol es «Lectura»: ves los pagos, sus recibos y comprobantes, pero no cobras, anulas ni mueves.', st='background:#fff;box-shadow:0 10px 30px rgba(15,23,42,.14)'))
tablero_p('Pagos1216Lista.dc.html',
          'Pagos · 1 · Lista con el patrón de listas (búsqueda, pestañas, filtros y cabecera fijos; scroll solo en las filas; «Ver 25/50/100» y Anterior/Siguiente al pie): fecha y recibo, cliente, monto, método, caja o cajero, estado, comprobante y SAT, y el menú «⋯» de cada fila con las frecuentes primero y las peligrosas al final en rojo, filtrado por permisos (estado {"s":"datos|inicial|actualizando|vaciofiltro|vacio|error|errorpag|lectura"}, {"m":"no|menu|lect|sin|anu"}, {"tema":"osc"})',
          shell2('fac', ['Facturación', 'Pagos'], cuerpo_l, MENUS + lect_av + NOTA_L + PREG_L),
          tlogic({'s': (IDS_LS, 'datos'), 'm': (['no', 'menu', 'lect', 'sin', 'anu'], 'no')}, None, LOG_L))

# =====================================================================================
# 2 · VISTA RÁPIDA (al lado de la lista)
# =====================================================================================
FAC_VQ = T('''<div class="secc"><div class="tt"><i:fac:15>Facturas que cubre<span style="flex:1"></span><span class="sub2" style="margin:0">{{vqFacN}}</span></div>
 <div>{{vqFacH}}</div>
</div>''')
COMP_VQ = T('''<div class="secc"><div class="tt"><i:clip:15>Comprobante<span style="flex:1"></span><span class="sub2" style="margin:0">{{vqClipSub}}</span></div>
 <div style="display:{{vqClipCon}};flex-direction:column;gap:8px"><<con>></div>
 <div style="display:{{vqClipSin}};flex-direction:column;gap:10px"><<sin>></div>
</div>''', con=fr(TH_IMG, '{{vqArch}}', '{{vqArchSub}}', T('<button class="btn o sm"><i:zoom:14>Ver</button>')) + T('<div style="display:{{vqRemp}};gap:14px"><button class="lnk"><i:bajar:13> Descargar</button><button class="lnk"><i:refresh:13> Reemplazar</button></div>'),
           sin=T('<div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:12px"><i:clip:16></span><div style="flex:1"><b>Sin comprobante</b><span class="sub2">Es opcional. Si el cliente lo manda después, agrégalo aquí.</span></div><button class="btn o sm"><i:subir2:14>Adjuntar</button></div>'))
SAT_VQ = T('''<div class="secc"><div class="tt"><i:sello:15>Factura electrónica (FEL)<span style="flex:1"></span><span class="sub2" style="margin:0">{{vqSatSub}}</span></div>
 <div style="display:{{vqSatSin}};gap:10px;align-items:center"><span class="m2" style="flex:1;font-size:12.5px;line-height:1.45">Se cobró sin certificar: Karla Ruiz eligió «No la pidió».</span><button class="btn p sm"><i:sello:14>Certificar ahora</button></div>
 <div style="display:{{vqSatOk}};gap:10px;align-items:center"><span class="m2" style="flex:1;font-size:12.5px">{{vqSatOkTx}}</span><button class="lnk">{{vqSatBtn}}</button></div>
</div>''')
VQ = T('''<aside class="isla vq" role="dialog" aria-label="Vista rápida del pago" style="display:{{vqV}}">
 <div class="ph2"><span class="ico {{vqIc}}" style="width:40px;height:40px;border-radius:12px"><i:cob:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">{{vqRec}} · <span class="{{vqTach}}">{{vqMonto}}</span></b><div class="m2">{{vqCli}}</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:12px">
  <div style="display:{{vqCarga}};flex-direction:column;gap:10px" aria-busy="true"><span class="sk" style="width:70%;height:14px"></span><span class="sk" style="width:100%;height:90px;border-radius:12px"></span><span class="sk" style="width:100%;height:110px;border-radius:12px"></span><span class="sk" style="width:100%;height:80px;border-radius:12px"></span></div>
  <div style="display:{{vqErr}};flex-direction:column;gap:10px"><<err>></div>
  <div style="display:{{vqOk}};flex-direction:column;gap:12px">
   <div style="display:{{vqAnu}}"><<anu>></div>
   <div class="res2"><span>Estado</span><b>{{vqEst}}</b><span>Método</span><b>{{vqMet}}</b><span>Caja</span><b>{{vqCaja}}</b><span>Cobró</span><b>{{vqCobro}}</b></div>
   <<fac>><<comp>><<sat>>
  </div>
 </div>
 <div class="pf" style="display:{{vqOk}}"><button class="lnk"><i:ext:13> Abrir el pago</button><span style="flex:1"></span><button class="btn o sm"><i:imp:14>{{vqRecBtn}}</button><button class="ib" aria-label="Más acciones del pago" style="border:1px solid #E2E8F0"><i:mas:17></button></div>
</aside>''', err=alerta('er', 'x', 'No se pudo leer el pago R-009581.', 'El servidor dijo: «Tiempo de espera agotado». No mostramos montos ni estados hasta poder leerlo.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'),
       anu=alerta('ne', 'anular', 'Anulado el 15 dic por Sofía Méndez.', '«La boleta se registró dos veces.» Solo se puede ver: el asiento se revirtió y A-1950 volvió a deber Q 200.00.'),
       fac=FAC_VQ, comp=COMP_VQ, sat=SAT_VQ)


def fa(fac, per, monto, chip_, cls=''):
    return T('<div class="fa <<c>>"><span><b><<f>></b> · <<p>></span><b class="num"><<m>></b><span><<ch>></span></div>', c=cls, f=fac, p=per, m=monto, ch=chip_)


FAC_81 = fa('A-1882', 'Octubre 2026', 'Q 200.00', chip('ok', 'check', 'Pagada')) + fa('A-1940', 'Noviembre 2026', 'Q 200.00', chip('ok', 'check', 'Pagada')) + T('<div class="fa tot"><span>Saldo a favor que dejó</span><b class="num">Q 0.00</b><span></span></div>')
FAC_66 = fa('A-1901', 'Noviembre 2026', 'Q 200.00', chip('ok', 'check', 'Pagada')) + fa('A-1966', 'Diciembre 2026', 'Q 200.00', chip('ok', 'check', 'Pagada')) + T('<div class="fa tot"><span>Saldo a favor que dejó</span><b class="num" style="color:#15803D">Q 30.71</b><span><button class="lnk">Devolver</button></span></div>')
FAC_79 = fa('A-2011', 'Diciembre 2026', 'Q 349.50', chip('wa', 'reloj', 'Debe Q 0.50')) + T('<div class="fa tot"><span>Saldo a favor que dejó</span><b class="num">Q 0.00</b><span></span></div>')
FAC_60 = fa('A-1950', 'Noviembre 2026', 'Q 200.00', chip('wa', 'reloj', 'Volvió a deber')) + T('<div class="fa tot"><span>Saldo a favor que dejó</span><b class="num">—</b><span></span></div>')
VQ_D = {
    'r81': dict(vqRec='R-009581', vqMonto='Q 400.00', vqCli='José López · CLI-00412', vqEst='Registrado', vqMet='Depósito · boleta 88213490', vqCaja='Caja Central · turno #41', vqCobro='Karla Ruiz · 16 dic 10:12', vqFacN='2 facturas', vqFacH=FAC_81,
                vqClipCon='flex', vqClipSin='none', vqClipSub='1 archivo', vqArch='boleta-88213490.jpg', vqArchSub='JPG · 1.8 MB · lo subió Karla Ruiz al cobrar', vqRemp='inline-flex',
                vqSatSin='flex', vqSatOk='none', vqSatSub='0 de 2 certificadas', vqSatOkTx='', vqSatBtn='', vqIc='ok', vqTach='', vqAnu='none', vqRecBtn='Reimprimir recibo'),
    'r66': dict(vqRec='R-009566', vqMonto='Q 430.71', vqCli='Hotel Posada del Valle · C-000877', vqEst='Registrado', vqMet='Transferencia ACH · 99001277', vqCaja='Sin caja · conciliación del banco', vqCobro='Sofía Méndez · 15 dic 11:15', vqFacN='2 facturas', vqFacH=FAC_66,
                vqClipCon='flex', vqClipSin='none', vqClipSub='1 archivo', vqArch='ach-99001277.pdf', vqArchSub='PDF · 0.4 MB · lo agregó Sofía Méndez al conciliar', vqRemp='inline-flex',
                vqSatSin='none', vqSatOk='flex', vqSatSub='2 de 2 certificadas', vqSatOkTx='Certificadas el 15 dic a las 11:16, al registrar el pago.', vqSatBtn='Ver DTE', vqIc='ok', vqTach='', vqAnu='none', vqRecBtn='Reimprimir recibo'),
    'r79': dict(vqRec='R-009579', vqMonto='Q 350.00', vqCli='Ferretería El Clavo · C-001102', vqEst='Registrado', vqMet='Efectivo', vqCaja='Caja Zona 4 · turno #39', vqCobro='José Tum · 16 dic 09:48', vqFacN='1 factura', vqFacH=FAC_79,
                vqClipCon='none', vqClipSin='flex', vqClipSub='opcional', vqArch='', vqArchSub='', vqRemp='none',
                vqSatSin='none', vqSatOk='flex', vqSatSub='rechazada por la SAT', vqSatOkTx='La SAT rechazó A-2011: «El NIT del receptor no existe». Corrige el NIT y reintenta.', vqSatBtn='Reintentar', vqIc='ok', vqTach='', vqAnu='none', vqRecBtn='Reimprimir recibo'),
    'r60': dict(vqRec='R-009560', vqMonto='Q 200.00', vqCli='Juan Pérez · C-000220', vqEst='Anulado', vqMet='Depósito · boleta 77119980', vqCaja='Caja Mercado · turno #36', vqCobro='Luis Ajú · 14 dic 16:40', vqFacN='1 factura', vqFacH=FAC_60,
                vqClipCon='flex', vqClipSin='none', vqClipSub='se conserva', vqArch='boleta-77119980.jpg', vqArchSub='JPG · 1.2 MB · lo subió Luis Ajú al cobrar', vqRemp='none',
                vqSatSin='none', vqSatOk='flex', vqSatSub='sigue certificada', vqSatOkTx='Anular el pago no anula la factura: A-1950 sigue certificada y vuelve a deber.', vqSatBtn='Ver DTE', vqIc='ne', vqTach='tach', vqAnu='block', vqRecBtn='Ver recibo'),
}
NOTA_V = notas(pila([('Vista rápida', 'v', [('con', 'Sin certificar'), ('saldo', 'Con saldo a favor'), ('sinadj', 'Sin comprobante'), ('anulado', 'Pago anulado'), ('cargando', 'Cargando'), ('error', 'Error'), ('no', 'Cerrada')])], 300).replace('right:28px', 'left:124px;right:auto'))
PREG_V = notas(preg('¿vista rápida, página o las dos?', 'Hoy la fila abre una página y se pierde la lista. El cajero y la persona de caja ven, reimprimen, adjuntan y certifican varias veces al día; contabilidad revisa el asiento y el historial de pocos pagos.',
                    'las dos: el clic en la fila abre esta vista rápida (lo de todos los días, sin perder la lista ni los filtros) y «Abrir el pago» lleva a la página completa (contabilidad, historial y un enlace que se puede compartir).',
                    'left:440px;bottom:28px;width:360px'))
LOG_V = (EXTRA_P + " const v = st.v || 'con'; const D = " + json.dumps(VQ_D, ensure_ascii=False) + ";"
         " const pid = {con: 'r81', saldo: 'r66', sinadj: 'r79', anulado: 'r60', cargando: 'r81', error: 'r81', no: 'r81'}[v]; Object.assign(out, D[pid]);"
         " out.vqV = v === 'no' ? 'none' : 'flex'; out.vqCarga = v === 'cargando' ? 'flex' : 'none'; out.vqErr = v === 'error' ? 'flex' : 'none'; out.vqOk = (v === 'cargando' || v === 'error') ? 'none' : 'flex';"
         " ['r81','r80','r79','r77','r74','r70','r66','r60','r58','r55'].forEach((k) => { out['sel_' + k] = (v !== 'no' && k === pid) ? 'on' : ''; });"
         " out.cobV = 'inline'; out.fSat = ''; out.fSatTx = 'SAT'; out.fClip = '';")
FILAS_V = ''.join(fila_p(r, '{{sel_%s}}' % r[0]) for r in PAGOS)
tablero_p('Pagos1216Vista.dc.html',
          'Pagos · 2 · Vista rápida al lado de la lista (clic en la fila): datos, facturas que cubre y el saldo a favor que dejó, comprobante y factura electrónica con «Certificar ahora»; «Abrir el pago» para la página completa y «⋯» con el resto (estado {"v":"con|saldo|sinadj|anulado|cargando|error|no"}, {"tema":"osc"})',
          shell2('fac', ['Facturación', 'Pagos'], head('Pagos', sub_l, SEL_EMP + TEMA_HINT, 'Ayuda: pagos') + tarjeta_lista(FILAS_V, pagin()), VQ + NOTA_V + PREG_V),
          tlogic({'v': (['con', 'saldo', 'sinadj', 'anulado', 'cargando', 'error', 'no'], 'con')}, None, LOG_V))

# =====================================================================================
# 2 · FICHA DEL PAGO (página propia /pagos/:id)
# =====================================================================================
FRANJA = T('''<section class="isla franja">
 <span class="ico {{fIc}}" style="width:52px;height:52px;border-radius:16px"><i:cob:24></span>
 <div style="min-width:0;flex:1"><div style="display:flex;align-items:center;gap:10px"><h1 class="h1" style="white-space:nowrap">R-009581 · <span class="{{fTach}}">Q 400.00</span></h1>{{fChip}}</div>
  <div class="sub el">José López · 16 dic 10:12 · Caja Central · Karla Ruiz</div></div>
 <div class="cnt"><div><span>Facturas</span><b>2</b></div><div><span>Saldo a favor</span><b>Q 0.00</b></div><div><span>Comprobante</span><b>1</b></div><div><span>SAT</span><b style="color:{{fSatC}}">{{fSat}}</b></div></div>
 <div style="display:flex;gap:8px;align-items:center"><button class="btn p" style="display:{{fPri}}"><i:imp:15>Reimprimir recibo</button><button class="btn o" style="display:{{fPriA}}"><i:imp:15>Ver recibo</button><button class="btn o" aria-label="Más acciones del pago"><i:mas:16>Más</button></div>
</section>''')
DATOS_F = T('''<div class="secc"><div class="tt"><i:cob:15>Datos del pago</div>
 <div><<k1>><<k2>><<k3>><<k4>><<k5>><<k6>></div></div>''',
            k1=kv('Monto', '<b class="num">Q 400.00</b>'), k2=kv('Método', 'Depósito · Banrural · boleta <span class="mono">88213490</span>'), k3=kv('Cuenta de destino', 'Banrural · Monetaria ···4567'),
            k4=kv('Caja', 'Caja Central · turno #41 (abierto)'), k5=kv('Cobró', 'Karla Ruiz · desde el panel'), k6=kv('Nota', '<span class="m2">—</span>'))
FACS_F = T('''<div class="secc"><div class="tt"><i:fac:15>Facturas que cubre<span style="flex:1"></span><button class="lnk" style="display:{{fMov}}"><i:mover:13> Mover</button></div>
 <div><<f>></div></div>''', f=fa('A-1882', 'Octubre 2026 · S-000412 Casa', 'Q 200.00', '{{fChF}}') + fa('A-1940', 'Noviembre 2026 · S-000412 Casa', 'Q 200.00', '{{fChF}}')
                             + T('<div class="fa tot"><span>Saldo a favor que dejó</span><b class="num">Q 0.00</b><span></span></div><div class="fa"><span class="m2">Servicio S-000412</span><span></span><span class="m2">{{fServ}}</span></div>'))
COMP_F = T('''<div class="secc"><div class="tt"><i:clip:15>Comprobante<span style="flex:1"></span><span class="sub2" style="margin:0">depósito · boleta 88213490</span></div><<f>></div>''',
           f=fr(TH_IMG, 'boleta-88213490.jpg', 'JPG · 1.8 MB · lo subió Karla Ruiz al cobrar', T('<button class="btn o sm"><i:zoom:14>Ver</button><button class="btn g sm" style="display:{{fRemp}}"><i:refresh:14>Reemplazar</button>')))
FEL_F = T('''<div class="secc"><div class="tt"><i:sello:15>Factura electrónica (FEL)<span style="flex:1"></span><span class="sub2" style="margin:0">{{fSatTx}}</span></div>
 <div><div class="dte"><span><b>A-1882</b> · Octubre 2026</span><span>{{fDte}}</span></div><div class="dte"><span><b>A-1940</b> · Noviembre 2026</span><span>{{fDte}}</span></div></div>
 <div style="display:{{fCert}};gap:8px;align-items:center"><span class="m2" style="flex:1;font-size:12.5px;line-height:1.45">Se cobró sin certificar: Karla Ruiz eligió «No la pidió».</span><button class="btn p sm"><i:sello:14>Certificar ahora</button></div>
 <div style="display:{{fCertA}}" class="m2">{{fCertATx}}</div>
</div>''')
RESUMEN = T('<div class="col2"><div style="display:flex;flex-direction:column;gap:12px"><<a>><<b>></div><div style="display:flex;flex-direction:column;gap:12px"><<c>><<d>></div></div>', a=DATOS_F, b=FACS_F, c=COMP_F, d=FEL_F)
ASIENTO = T('''<div style="display:flex;flex-direction:column;gap:12px">
 <div class="secc"><div class="tt"><i:libro:15>Asiento del cobro<span style="flex:1"></span><span class="sub2" style="margin:0">AS-018233 · 16 dic 2026 · Redes del Valle</span><button class="lnk" style="margin-left:10px"><i:ext:13> Ver en el libro</button></div>
  <div><div class="asg h"><span>Cuenta</span><span class="r">Debe</span><span class="r">Haber</span></div>
   <div class="asg"><span>Bancos · Banrural Monetaria ···4567</span><span class="r">Q 400.00</span><span class="r"></span></div>
   <div class="asg"><span>Cuentas por cobrar · José López</span><span class="r"></span><span class="r">Q 400.00</span></div>
   <div class="asg t"><span>Total</span><span class="r">Q 400.00</span><span class="r">Q 400.00</span></div></div></div>
 <div class="secc" style="display:{{fRev}}"><div class="tt"><i:deshacer:15>Reverso por la anulación<span style="flex:1"></span><span class="sub2" style="margin:0">AS-018390 · 16 dic 2026 · Sofía Méndez</span></div>
  <div><div class="asg h"><span>Cuenta</span><span class="r">Debe</span><span class="r">Haber</span></div>
   <div class="asg"><span>Cuentas por cobrar · José López</span><span class="r">Q 400.00</span><span class="r"></span></div>
   <div class="asg"><span>Bancos · Banrural Monetaria ···4567</span><span class="r"></span><span class="r">Q 400.00</span></div></div></div>
 <div class="det"><i:der:13> Detalle técnico (códigos de cuenta y asiento)</div>
</div>''')


def ti(cls, ico, que, quien, cuando, extra=''):
    return T('<div class="ti2"><span class="ico <<c>>"><i:<<i>>:16></span><div><b><<q>></b><div class="qn"><<w>></div><<x>></div><span class="cu"><<t>></span></div>', c=cls, i=ico, q=que, w=quien, t=cuando, x=extra)


HIST = T('''<div class="tl">
 <div style="display:{{fRev}}"><<anu>></div>
 <<h1>><<h2>><<h3>><<h4>><<h5>>
</div>''', anu=ti('ne', 'anular', 'Anuló el pago · «La boleta se registró dos veces»', 'Sofía Méndez · Contabilidad · desde el panel · reverso AS-018390', 'hoy 11:05'),
           h1=ti('nf', 'imp', 'Reimprimió el recibo (ticket 80 mm, marcado «REIMPRESIÓN»)', 'Karla Ruiz · Caja Central, turno #41 · desde el panel', 'hoy 10:31'),
           h2=ti('cy', 'clip', 'Adjuntó el comprobante boleta-88213490.jpg', 'Karla Ruiz · Caja Central, turno #41 · al cobrar', 'hoy 10:12'),
           h3=ti('ok', 'serv', 'El servicio S-000412 pasó de Suspendido a Activo', 'Sistema · por este pago · se reconectó por RADIUS', 'hoy 10:12'),
           h4=ti('ok', 'fac', 'Aplicó Q 200.00 a A-1882 y Q 200.00 a A-1940', 'Sistema · asiento AS-018233', 'hoy 10:12'),
           h5=ti('ok', 'cob', 'Registró el cobro de Q 400.00 por depósito Banrural', 'Karla Ruiz · Caja Central, turno #41 · desde el panel', 'hoy 10:12', '<div class="det" style="margin-top:4px"><i:der:12> Detalle técnico (canal, solicitud y clave de idempotencia)</div>'))
SEG_F = T('''<div class="segb" style="display:inline-flex"><button class="ts {{t.res.cls}}"><i:lista:15>Resumen</button><button class="ts {{t.asi.cls}}" style="display:{{fLibro}}"><i:libro:15>Contabilidad</button><button class="ts {{t.his.cls}}"><i:hist:15>Historial<span class="c">{{fHisN}}</span></button></div>''')
TARJ_F = T('''<section class="isla pan" style="flex:1;min-height:0">
 <div class="fijo" style="padding:12px 18px;display:flex;align-items:center;gap:10px"><<seg>></div>
 <div class="sc" style="flex:1;padding:4px 18px 18px">
  <div style="display:{{fOk}};flex-direction:column;gap:12px">
   <div style="display:{{fAnu}}"><<anu>></div>
   <div style="display:{{fLect}}"><<lect>></div>
   <div style="display:{{t.res.v}};flex-direction:column"><<r>></div>
   <div style="display:{{t.asi.v}};flex-direction:column"><<a>></div>
   <div style="display:{{t.his.v}};flex-direction:column"><<h>></div>
  </div>
  <div style="display:{{e.cargando.v}};flex-direction:column;gap:12px" aria-busy="true"><div class="col2"><span class="sk" style="height:230px;border-radius:16px"></span><span class="sk" style="height:230px;border-radius:16px"></span></div><span class="sk" style="height:120px;border-radius:16px"></span></div>
  <div style="display:{{e.error.v}};flex-direction:column;gap:10px;padding-top:6px"><<err>></div>
 </div>
</section>''', seg=SEG_F, r=RESUMEN, a=ASIENTO, h=HIST,
            anu=alerta('ne', 'anular', 'Pago anulado hoy a las 11:05 por Sofía Méndez.', '«La boleta se registró dos veces.» Solo se puede ver. A-1882 y A-1940 volvieron a deber; el asiento se revirtió con AS-018390 y el comprobante se conserva.'),
            lect=alerta('ne', 'ojo', 'Solo puedes ver.', 'Tu rol no puede anular, mover ni certificar. Puedes ver y reimprimir el recibo.'),
            err=alerta('er', 'x', 'No se pudo leer el pago R-009581.', 'El servidor dijo: «Tiempo de espera agotado». No mostramos montos, facturas ni estados hasta poder leerlo.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'))
MENU_F = menu_fila('menu', 'right:32px;top:156px', [
    ('', 'imp', 'Descargar recibo en PDF', 'Carta · con la marca «REIMPRESIÓN»'),
    ('', 'chat', 'Enviar recibo por WhatsApp', 'Al +502 5512 3344 de José López'),
    ('', 'clip', 'Reemplazar comprobante', 'Con motivo · el anterior queda en el historial'),
    ('', 'sello', 'Certificar ahora', '2 facturas sin certificar'),
    '-',
    ('', 'user', 'Ir al cliente', ''),
    ('', 'cob', 'Cobrar otra vez', ''),
    '-',
    ('rj', 'mover', 'Mover a otra factura o a saldo a favor', 'Con motivo · el pago sigue registrado'),
    ('rj', 'anular', 'Anular pago', 'Con motivo · las 2 facturas vuelven a deber'),
])
NOTA_F = notas(pila([('Pestaña', 't', [('res', 'Resumen'), ('asi', 'Contabilidad'), ('his', 'Historial')]), ('Pago y «Más»', 'e', [('ok', 'Registrado'), ('anulado', 'Anulado (solo ver)'), ('lectura', 'Solo lectura'), ('cargando', 'Cargando'), ('error', 'Error')])], 380))
LOG_F = (EXTRA_P + " const e = st.e || 'ok'; const anu = e === 'anulado'; const lec = e === 'lectura';"
         " out.fOk = (e === 'cargando' || e === 'error') ? 'none' : 'flex'; out.fAnu = anu ? 'block' : 'none'; out.fLect = lec ? 'block' : 'none'; out.fRev = anu ? 'flex' : 'none';"
         " out.fIc = anu ? 'ne' : 'ok'; out.fTach = anu ? 'tach' : ''; out.fChip = anu ? " + JS(chip('ne', 'anular', 'Anulado')) + " : " + JS(chip('ok', 'check', 'Registrado')) + ";"
         " out.fSat = '0 de 2'; out.fSatC = '#B45309'; out.fSatTx = anu ? 'siguen sin certificar' : '0 de 2 certificadas'; out.fDte = " + JS(chip(*SIN_C)) + ";"
         " out.fCert = (anu || lec) ? 'none' : 'flex'; out.fCertA = (anu || lec) ? 'block' : 'none'; out.fCertATx = anu ? 'Anular el pago no toca las facturas: siguen sin certificar y vuelven a deber.' : 'Certificar necesita el permiso «Certificar facturas».';"
         " out.fChF = anu ? " + JS(chip('wa', 'reloj', 'Volvió a deber')) + " : " + JS(chip('ok', 'check', 'Pagada')) + "; out.fServ = anu ? 'puede volver a suspenderse' : 'pasó a Activo por este pago';"
         " out.fMov = (anu || lec) ? 'none' : 'inline-flex'; out.fRemp = (anu || lec) ? 'none' : 'inline-flex'; out.fPri = anu ? 'none' : 'inline-flex'; out.fPriA = anu ? 'inline-flex' : 'none';"
         " out.fLibro = lec ? 'none' : 'inline-flex'; out.fHisN = anu ? '6' : '5';"
         " if (lec && (st.t || 'res') === 'asi') { out.t.asi.v = 'none'; out.t.res.v = 'flex'; }")
tablero_p('Pagos1216Ficha.dc.html',
          'Pagos · 2 · Página propia del pago (/pagos/:id, «Abrir el pago»): franja con la identidad, el estado, los contadores (facturas, saldo a favor, comprobante, SAT), una acción principal («Reimprimir recibo») y «Más»; pestañas Resumen (datos, facturas que cubre y saldo a favor, comprobante, FEL), Contabilidad (asiento y reverso) e Historial (quién, cuándo, desde qué caja) (estado {"t":"res|asi|his"}, {"e":"ok|anulado|lectura|cargando|error"}, {"m":"no|menu"}, {"tema":"osc"})',
          shell2('fac', ['Facturación', 'Pagos', 'R-009581'], FRANJA + TARJ_F, MENU_F + NOTA_F),
          tlogic({'t': (['res', 'asi', 'his'], 'res'), 'e': (['ok', 'anulado', 'lectura', 'cargando', 'error'], 'ok'), 'm': (['no', 'menu'], 'no')}, None, LOG_F))

# =====================================================================================
# 3 · ACCIONES EN VENTANAS (sobre la lista)
# =====================================================================================
RES_81 = res2([('Pago', 'R-009581 · José López'), ('Monto', 'Q 400.00 · depósito, boleta 88213490'), ('Facturas', 'A-1882 y A-1940 (Q 200.00 cada una)'), ('Caja', 'Caja Central · turno #41 · Karla Ruiz')])
B_VOLVER = '<button class="btn g">Volver</button>'
M_ANULAR = modal('m', 'anular', 'er', 'anular', '¿Anular el pago R-009581?',
                 RES_81 + alerta('wa', 'alerta', 'Las 2 facturas vuelven a deber Q 400.00.', 'Si ya vencieron, el servicio S-000412 puede volver a suspenderse. El asiento se revierte y el comprobante se conserva: nada se borra. Las facturas certificadas siguen certificadas.')
                 + motivo('La boleta se registró dos veces.'),
                 T('<<v>><span style="flex:1"></span><button class="btn rr"><i:anular:15>Anular pago · Q 400.00</button>', v=B_VOLVER), 560)
M_409 = modal('m', 'e409', 'er', 'anular', '¿Anular el pago R-009581?',
              alerta('er', 'candado', 'No se anuló: el saldo a favor de este pago ya se devolvió al cliente.', 'Devolución D-000045 del 14 dic por transferencia (Q 30.00). Anula primero la devolución y vuelve a intentar; el pago no cambió.', '<button class="btn o sm" style="flex:0 0 auto">Ver la devolución</button>')
              + RES_81 + motivo('La boleta se registró dos veces.'),
              T('<<v>><span style="flex:1"></span><button class="btn rr" style="opacity:.5"><i:anular:15>Anular pago · Q 400.00</button>', v=B_VOLVER), 560)
M_409V = modal('m', 'e409v', 'er', 'anular', '¿Anular el pago R-009581?',
               alerta('er', 'usuarios', 'No se anuló: Sofía Méndez movió Q 200.00 de este pago a A-1977 a las 10:51, mientras lo veías.', 'Ahora cubre A-1882 y A-1977. Tu motivo sigue escrito; revisa el pago y vuelve a confirmar.', '<button class="btn o sm" style="flex:0 0 auto">Ver qué cambió</button>')
               + res2([('Pago', 'R-009581 · José López'), ('Monto', 'Q 400.00 · depósito, boleta 88213490'), ('Facturas', 'A-1882 y <b class="hl">A-1977</b> (antes A-1940)')]) + motivo('La boleta se registró dos veces.'),
               T('<<v>><span style="flex:1"></span><button class="btn rr"><i:anular:15>Anular con los datos nuevos</button>', v=B_VOLVER), 580)

# mover: 5 campos (de, a dónde, factura destino, monto, motivo) → panel lateral con «Así queda»
CUERPO_MOVER = (res2([('Pago', 'R-009581 · José López · Q 400.00'), ('Empresa', 'Redes del Valle')])
                + campo2('De la factura', 'A-1940 · Noviembre 2026 · aplicado Q 200.00', True, cls='sel', ico='fac')
                + T('<div><div class="lb">A dónde<span class="req">*</span></div><div style="display:flex;flex-direction:column;gap:8px">'
                    '<div class="opr on"><span class="rd2 on"></span><div><b>A otra factura de José López</b><small>La factura de origen vuelve a deber lo que se mueva.</small></div></div>'
                    '<div class="opr"><span class="rd2"></span><div><b>Al saldo a favor del cliente</b><small>Solo si A-1940 queda sin deuda; mientras deba, no se puede.</small></div></div></div></div>')
                + campo2('Factura que recibe', 'A-1977 · Diciembre 2026 · debe Q 200.00', True, cls='sel', ico='fac')
                + campo2('Monto', 'Q 200.00', False, 'De fábrica, todo lo aplicado (hasta Q 200.00, el saldo de A-1977).')
                + motivo('El cliente pagó diciembre, no noviembre; noviembre ya estaba pagado con R-009512.')
                + T('<div class="pn"><b style="font-size:13px">Así queda</b><div class="res2" style="background:transparent;padding:0"><span>A-1940</span><b>vuelve a deber Q 200.00</b><span>A-1977</span><b>queda pagada</b><span>Servicio S-000412</span><b>sigue Activo</b><span>Caja</span><b>no cambia: el pago sigue registrado</b></div></div>'))
P_MOVER = lado('m', 'mover', 'mover', 'nf', 'Mover parte del pago', 'R-009581 · José López', CUERPO_MOVER,
               T('<button class="btn g">Cancelar</button><span style="flex:1"></span><button class="btn p"><i:mover:15>Mover Q 200.00 a A-1977</button>'), 500)
M_REIMP = modal('m', 'reimp', 'nf', 'imp', 'Reimprimir el recibo R-009581',
                T('<div><div class="lb">Formato</div><div style="display:flex;flex-direction:column;gap:8px">'
                  '<div class="opr on"><span class="rd2 on"></span><div><b>Ticket 80 mm · impresora de Caja Central</b><small>El formato de la caja donde estás.</small></div></div>'
                  '<div class="opr"><span class="rd2"></span><div><b>Carta (PDF)</b><small>Para descargar, enviar o imprimir en otra impresora.</small></div></div></div></div>')
                + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Sale con la marca «REIMPRESIÓN · 16 dic 10:31 · Karla Ruiz» y queda en el historial del pago. No cambia nada del cobro.</span></div>'),
                T('<<v>><span style="flex:1"></span><button class="btn o"><i:chat:15>Enviar por WhatsApp</button><button class="btn p"><i:imp:15>Imprimir</button>', v=B_VOLVER), 540)
DZ_OK = fr(TH_IMG, 'efectivo-r009579.jpg', T('JPG · 0.9 MB · <span style="color:#15803D;font-weight:600"><i:check:12> Listo para adjuntar</span>'), B_QUITAR)
M_ADJ = modal('m', 'adjuntar', 'cy', 'clip', '¿Adjuntar el comprobante al pago R-009579?',
              res2([('Pago', 'R-009579 · Ferretería El Clavo · Q 350.00'), ('Método', 'Efectivo · Caja Zona 4'), ('Cobró', 'José Tum · 16 dic 09:48')])
              + '<div class="lbx"><div class="lb">Comprobante (foto o PDF)</div><small>JPG, PNG, WebP o PDF · hasta 5 MB</small></div>' + DZ_OK
              + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Queda en el historial del pago con tu nombre y la hora. No cambia el monto ni las facturas.</span></div>'),
              T('<<v>><span style="flex:1"></span><button class="btn p"><i:clip:15>Adjuntar comprobante</button>', v=B_VOLVER), 540)
M_REMP = modal('m', 'reemplazar', 'wa', 'refresh', '¿Reemplazar el comprobante del pago R-009581?',
               res2([('Ahora', 'boleta-88213490.jpg · subido por Karla Ruiz al cobrar'), ('Nuevo', 'boleta-88213490-bien.jpg · 1.6 MB')])
               + motivo('Subí la foto borrosa; esta se lee bien.')
               + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:hist:15><span style="font-size:12.5px">El anterior no se borra: queda en el historial del pago como «reemplazado», con tu motivo.</span></div>'),
               T('<<v>><span style="flex:1"></span><button class="btn p"><i:refresh:15>Reemplazar</button>', v=B_VOLVER), 560)
M_CERT = modal('m', 'certificar', 'nf', 'sello', '¿Certificar 2 facturas en la SAT?',
               res2([('Facturas', 'A-1882 (Q 200.00) y A-1940 (Q 200.00)'), ('Receptor', 'José López · NIT 4521789-0'), ('Pago', 'R-009581 · se cobró sin certificar')])
               + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Después de certificarlas solo se corrigen anulándolas en la SAT o con nota de crédito. Tarda unos segundos; puedes seguir trabajando.</span></div>'),
               T('<<v>><span style="flex:1"></span><button class="btn p"><i:sello:15>Certificar 2 facturas</button>', v=B_VOLVER), 540)
M_DIF = modal('m', 'diferencia', 'nf', 'dif', '¿Cerrar la diferencia de Q 0.50?',
              res2([('Pago', 'R-009579 · Ferretería El Clavo · Q 350.00'), ('Factura', 'A-2011 · Diciembre 2026 · debe Q 0.50'), ('Tope de la empresa', 'Q 5.00')])
              + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">A-2011 queda pagada. Los Q 0.50 se registran como gasto «Diferencias de cobro»; no cambia la factura en la SAT. Si se anula el pago, la diferencia también se revierte.</span></div>'),
              T('<<v>><span style="flex:1"></span><button class="btn p"><i:dif:15>Cerrar Q 0.50</button>', v=B_VOLVER), 540)
v_ac, lv_ac = velo('m', ['anular', 'e409', 'e409v', 'mover', 'reimp', 'adjuntar', 'reemplazar', 'certificar', 'diferencia'])
AV_HECHO = T('<div class="pila" style="display:{{m.hecho.v}}"><<a>></div>', a=tv('ok', 'check', 'Pago R-009581 anulado', 'A-1882 y A-1940 vuelven a deber Q 400.00. El servicio S-000412 se reevalúa solo.', '<button class="btn sm pv">Ver el pago</button>', 5, 62))
AV_409 = T('<div class="pila" style="display:{{m.e409.v}}"><<a>></div>', a=tv('so', 'candado', 'No se pudo anular el pago R-009581', 'Su saldo a favor ya se devolvió (D-000045). Anula primero la devolución.', '<button class="btn sm pv">Ver la devolución</button>'))
AV_CERT = T('<div style="display:{{m.cert_ok.v}}"><<a>></div>', a=idn(T('<span class="spin" style="border-color:#334155;border-top-color:#A5B4FC"></span><span>Certificando 2 facturas de <b>R-009581</b>…</span><span class="bt o">Ver</span>'), ISLA_ST))
NIVELES = T('''<div class="npm" style="right:24px;top:250px;width:320px;display:{{nivV}}"><b><i:info:14> Nivel de confirmación de cada acción</b>
<div style="display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin-top:6px">
<span>0</span><span>Reimprimir y ver: no cambia nada (queda en el historial)</span>
<span>1</span><span>Adjuntar comprobante, certificar ahora, cerrar diferencia</span>
<span>2</span><span>Anular y mover (con motivo), reemplazar comprobante (con motivo)</span>
</div><span class="rec"><i:check:13> Recomiendo: nivel 2 para anular, no 3: el cobro se puede volver a registrar y así ya está «Anular factura».</span></div>''')
NOTA_A = notas(pila([('Acción', 'm', [('anular', 'Anular (nivel 2)'), ('e409', '409 · ya devuelto'), ('e409v', '409 · otra persona'), ('mover', 'Mover (panel)'), ('reimp', 'Reimprimir'), ('adjuntar', 'Adjuntar'),
                                      ('reemplazar', 'Reemplazar'), ('certificar', 'Certificar ahora'), ('cert_ok', 'Certificando (isla)'), ('diferencia', 'Cerrar diferencia'), ('hecho', 'Anulado (aviso)')])], 330).replace('right:28px', 'left:124px;right:auto'))
NOTA_A = NOTA_A.replace('top:auto;bottom:28px', 'top:auto;bottom:28px')
PREG_A = T('<div style="display:{{pregMov}}"><<p>></div>', p=notas(preg('¿«Mover» en página o en panel?', 'Hoy «Mover» abre otra página (/pagos/:id/mover) y al terminar vuelves a buscar el pago.',
                                                                       'panel lateral sobre la lista o la ficha: son 5 campos con «Así queda» y al guardar se ve el cambio en la misma fila.', 'left:124px;top:250px;width:420px')))
LOG_A = (EXTRA_P + lv_ac + " const m = st.m || 'anular'; out.cobV = 'inline'; out.fSat = ''; out.fSatTx = 'SAT'; out.fClip = '';"
         " out.nivV = ['anular', 'certificar', 'reimp'].includes(m) && st.notas !== 'no' ? 'block' : 'none'; out.pregMov = m === 'mover' ? 'block' : 'none';"
         " ['r81','r80','r79','r77','r74','r70','r66','r60','r58','r55'].forEach((k) => { out['sel_' + k] = ''; });"
         " out['sel_' + ((['adjuntar', 'diferencia'].includes(m)) ? 'r79' : 'r81')] = 'on';")
tablero_p('Pagos1216Acciones.dc.html',
          'Pagos · 3 · Acciones cortas en ventanas sobre la lista, con la confirmación por nivel: anular con motivo (nivel 2, botón rojo con el monto), el 409 con su motivo (regla de negocio y otra persona lo cambió), mover a otra factura o a saldo a favor en panel lateral (5 campos, con «Así queda»), reimprimir, adjuntar y reemplazar comprobante, certificar ahora, cerrar diferencia y el aviso al terminar (estado {"m":"anular|e409|e409v|mover|reimp|adjuntar|reemplazar|certificar|cert_ok|diferencia|hecho"}, {"tema":"osc"})',
          shell2('fac', ['Facturación', 'Pagos'], head('Pagos', sub_l, SEL_EMP + TEMA_HINT, 'Ayuda: pagos') + tarjeta_lista(FILAS_V, pagin()),
                 v_ac + M_ANULAR + M_409 + M_409V + P_MOVER + M_REIMP + M_ADJ + M_REMP + M_CERT + M_DIF + AV_HECHO + AV_409 + AV_CERT + NIVELES + PREG_A + NOTA_A),
          tlogic({'m': (['anular', 'e409', 'e409v', 'mover', 'reimp', 'adjuntar', 'reemplazar', 'certificar', 'cert_ok', 'diferencia', 'hecho'], 'anular')}, None, LOG_A))

# =====================================================================================
# ANTES · la pantalla de hoy, armada desde apps/web/app/pages/pagos/index.vue (sin levantar el panel)
# =====================================================================================
CPA = 'minmax(0,1.3fr) minmax(0,1.2fr) minmax(0,1fr) 110px 110px 40px'
HOY = [('9581', '16/12/2026 10:12', 'Cliente #412', 'Depósito', 'Banrural · 88213490', 'Q 400.00', REG), ('9580', '16/12/2026 10:01', 'Cliente #877', 'Transferencia', 'BI · 55120111', 'Q 1,350.00', REG),
       ('9579', '16/12/2026 09:48', 'Cliente #1102', 'Efectivo', '', 'Q 350.00', REG), ('9577', '16/12/2026 09:20', 'Cliente #301', 'Transferencia', 'BI · 55120098', 'Q 225.00', REG),
       ('9574', '15/12/2026 17:02', 'Cliente #118', 'Remesa', 'RM 7734-0021', 'Q 200.00', REG), ('9570', '15/12/2026 15:30', 'Cliente #398', 'Tarjeta', 'Aut. 004512', 'Q 175.00', REG),
       ('9566', '15/12/2026 11:15', 'Cliente #877', 'Transferencia', 'ACH · 99001277', 'Q 430.71', REG), ('9560', '14/12/2026 16:40', 'Cliente #220', 'Depósito', 'Banrural · 77119980', 'Q 200.00', ('ne', 'x', 'Anulado'))]
filas_hoy = ''.join(T('<div class="lr" style="grid-template-columns:<<c>>"><div style="display:flex;gap:10px;align-items:center"><span class="ico nf" style="width:34px;height:34px;border-radius:10px"><i:cob:16></span><div><b style="display:block">Pago #<<n>></b><span class="m2"><<f>></span></div></div><span style="color:#4338CA"><<cl>></span><div><span style="display:block"><<me>></span><span class="mnum m2"><<rf>></span></div><b class="num" style="text-align:right;<<t>>"><<m>></b><span><<e>></span><span class="ib"><i:mas:16></span></div>',
                      c=CPA, n=n, f=f, cl=cl, me=me, rf=rf, m=m, t='text-decoration:line-through;color:#94A3B8' if e[2] == 'Anulado' else '', e=chip(*e)) for n, f, cl, me, rf, m, e in HOY)
card_hoy = T('''<section class="isla pan" style="flex:1;min-width:0;position:relative">
 <div class="fijo" style="padding:12px 18px 10px;display:flex;align-items:center;gap:10px"><<tb>></div>
 <div class="fijo" style="padding:0 18px 12px;display:flex;gap:8px;align-items:center"><span class="busca" style="flex:1;height:36px"><i:bus:15>Buscar por cliente: nombre, NIT o teléfono</span><span class="sgm"><span class="on">Todos</span><span>Registrado</span><span>Pendiente de verificación</span><span>Anulado</span></span><button class="btn o sm"><i:filtro:14>Más filtros</button></div>
 <div class="lh fijo" style="grid-template-columns:<<c>>"><span>Pago</span><span>Cliente</span><span>Método</span><span style="text-align:right;display:block">Monto</span><span>Estado</span><span></span></div>
 <div class="sc" style="flex:1"><<f>></div>
 <div class="pag"><span style="flex:1">25 por página · sin total</span><button class="btn o sm">Cargar más</button></div>
</section>''', tb=tabs([('cob', 'Pagos'), ('x', 'Anulados'), ('devolver', 'Devoluciones de saldo')], 0), c=CPA, f=filas_hoy)
MENU_HOY = menu_fila('menu', 'right:46px;top:300px', [('', 'ojo', 'Ver pago', 'Sale de la lista a otra página'), '-', ('', 'user', 'Ver cliente', ''), ('', 'cob', 'Cobrar otra vez', '')])
ET_HOY = T('''<div class="notas-hoy" style="display:{{verNotas}}">
<div class="npm" style="left:124px;bottom:28px;width:460px"><b><i:alerta:14> Hoy (apps/web/app/pages/pagos)</b><div>El menú «⋯» solo trae Ver pago, Ver cliente y Cobrar otra vez; la fila sale a /pagos/:id (sin vista rápida); anular, mover, cerrar diferencia y el recibo están solo en esa página, y «Mover» abre otra página más. No hay columna de caja ni cajero, comprobante ni SAT; el cliente aparece como «Cliente #412».</div></div></div>''')
tablero_p('Pagos1216Antes.dc.html', 'Pagos · Antes: la pantalla de hoy armada desde apps/web/app/pages/pagos/index.vue (sin levantar el panel), con su menú «⋯» de 3 opciones (estado {"m":"no|menu"}, {"tema":"osc"})',
          shell2('fac', ['Facturación', 'Pagos'], head('Pagos', 'Pagos, anulados y devoluciones de saldo', T('<button class="btn v sm"><i:cob:14>Cobrar</button>') + TEMA_HINT, 'Ayuda: pagos') + card_hoy, MENU_HOY + ET_HOY),
          tlogic({'m': (['no', 'menu'], 'menu')}, None, EXTRA_P))

# =====================================================================================
# TELÉFONO
# =====================================================================================
def mpago(r):
    i, fe, rec, cli, cod, m, met, ref, caja, cajero, est, clip, sat, ssub = r
    anu = est[2] == 'Anulado'
    return T('''<div class="mpg"><div style="display:flex;gap:8px;align-items:center"><b class="el" style="flex:1"><<cl>></b><b class="num <<t>>"><<m>></b><span class="ib" aria-label="Más acciones del pago <<rec>>" style="width:40px;height:40px;margin-right:-8px"><i:mas:17></span></div>
<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:-6px"><span class="m2"><<fe>> · <<rec>> · <<ca>></span><span style="color:#6366F1;display:<<cpv>>"><i:clip:13></span></div>
<div style="display:flex;gap:6px;flex-wrap:wrap"><<mt>><<e>><<s>></div></div>''', cl=cli, m=m, t='tach' if anu else '', rec=rec, fe=fe, ca=caja, cpv='inline-flex' if clip else 'none', mt=chip(*met), e=chip(*est) if anu else '', s=chip(*sat) if not anu else '')


ML_D = '<div class="mcd">' + ''.join(mpago(r) for r in PAGOS[:7]) + '</div>'
ML_SK = '<div class="mcd">' + ''.join('<div class="mpg"><div style="display:flex;gap:8px"><span class="sk" style="width:55%"></span><span class="sk" style="width:22%;margin-left:auto"></span></div><span class="sk" style="width:70%;height:9px"></span><div style="display:flex;gap:6px"><span class="sk c"></span><span class="sk c"></span></div></div>' for _ in range(6)) + '</div>'
MPAG = T('<div class="pag" style="padding:6px 2px;border:0"><span class="tam"><span>25</span><span class="on">50</span><span>100</span></span><span style="flex:1;text-align:center"><b class="num">1–50</b> de <b class="num">1,284</b></span><button class="ib f" style="width:40px;height:40px;border-radius:999px;opacity:.45"><i:izq:16></button><button class="ib f" style="width:40px;height:40px;border-radius:999px"><i:der:16></button></div>')
MSEG = '<div class="segb" style="display:flex"><button class="ts on">Pagos <span class="c">1,284</span></button><button class="ts">Anulados <span class="c">23</span></button><button class="ts">Devoluciones</button></div>'
MTOP_L = cab_m('Pagos', 'Redes del Valle') + T('<div class="mfil"><span class="busca"><i:bus:15>Cliente, recibo o boleta…</span><span class="mbt"><i:filtro:15>Filtros <span class="c">1</span></span></div>')


def hoja_menu(gid, mid, titulo, items):
    h = ''
    for it in items:
        if it == '-':
            h += '<hr>'
            continue
        cls, ico, tit, sub = it[:4]
        h += T('<div class="mi <<c>>"><i:<<i>>:19><div style="flex:1;min-width:0"><<t>><small><<s>></small></div></div>', c=cls, i=ico, t=tit, s=sub)
    return T('<div class="velom" style="display:{{<<g>>.<<m>>.v}}"></div><div class="mhoja" role="menu" style="display:{{<<g>>.<<m>>.v}}"><span class="grip"></span><b style="font-size:15px;padding:4px 8px 0"><<ti>></b><div class="hsc"><<h>></div></div>',
             g=gid, m=mid, ti=titulo, h=h)


def hoja_form(gid, mid, titulo, cuerpo, pie_):
    return T('<div class="velom" style="display:{{<<g>>.<<m>>.v}}"></div><div class="mhoja" role="dialog" aria-label="<<ti>>" style="display:{{<<g>>.<<m>>.v}}"><span class="grip"></span><b style="font-size:16px;padding:4px 4px 0"><<ti>></b><div class="hsc"><<c>></div><div style="display:flex;gap:8px;padding-top:4px"><<p>></div></div>',
             g=gid, m=mid, ti=titulo, c=cuerpo, p=pie_)


MENU_MOV = [it if it == '-' else (it[0], it[1], it[2], it[3]) for it in MENU_COMPLETO if it == '-' or it[2] not in ('Ver ficha',)]
MENU_MOV = [('', 'ojo', 'Ver el pago', 'Datos, facturas, comprobante y SAT')] + MENU_MOV[1:]
MENU_MOV_L = [('', 'ojo', 'Ver el pago', 'Datos, facturas, comprobante y SAT'), ('', 'imp', 'Ver o compartir recibo', 'R-009581 · PDF'), ('', 'clip', 'Ver comprobante', 'boleta-88213490.jpg'), '-', ('', 'user', 'Ir al cliente', 'José López')]
FIL_HOJA = hoja_form('p', 'filtros', 'Filtros',
                     T('<div><div class="lb">Fechas</div><span class="selp" style="height:44px;width:100%;justify-content:space-between"><span><i:cal:14> Últimos 30 días</span><i:ab:13></span></div>'
                       '<div><div class="lb">Método</div><div class="chips"><span class="fc on">Todos</span><span class="fc">Efectivo</span><span class="fc">Depósito</span><span class="fc">Transferencia</span><span class="fc">Tarjeta</span></div></div>'
                       '<div><div class="lb">Caja o cajero</div><span class="selp" style="height:44px;width:100%;justify-content:space-between"><span><i:caja:14> Todas</span><i:ab:13></span></div>'
                       '<div><div class="lb">Comprobante</div><div class="chips"><span class="fc on">Con y sin</span><span class="fc">Con</span><span class="fc">Sin</span></div></div>'
                       '<div><div class="lb">SAT</div><div class="chips"><span class="fc">Todos</span><span class="fc on">Sin certificar</span><span class="fc">Rechazadas</span></div></div>'),
                     T('<button class="btn o" style="height:48px">Quitar</button><button class="btn p" style="flex:1;height:48px;justify-content:center">Ver 4 pagos</button>'))
ml = (T('<div style="display:{{p.datos.v}};flex-direction:column;gap:10px"><<s>><<c>><<pg>></div>', s=MSEG, c=ML_D, pg=MPAG)
      + T('<div style="display:{{p.cargando.v}};flex-direction:column;gap:10px" aria-busy="true"><<s>><<c>></div>', s=MSEG, c=ML_SK)
      + T('<div style="display:{{p.vacio.v}};flex-direction:column;gap:10px"><<s>><div class="mcd" style="align-items:center;text-align:center;padding:30px 16px;gap:8px"><span class="ico ne"><i:filtro:18></span><b>Ningún pago con estos filtros</b><span class="m2">Hay 1,284 en los últimos 30 días.</span><button class="btn o sm"><i:x:14>Quitar filtros</button></div></div>', s=MSEG)
      + T('<div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<s>><<e>></div>', s=MSEG, e=m_err('No se pudieron leer los pagos.', 'Tiempo de espera agotado. No mostramos totales hasta poder leerlos.'))
      + T('<div style="display:{{mlDat}};flex-direction:column;gap:10px"><<s>><<c>><<pg>></div>', s=MSEG, c=ML_D, pg=MPAG))
ACC_L = T('<div class="cacc" style="display:{{mlCob}}"><button class="btn v"><i:cob:16>Cobrar</button></div>')
LOG_ML = (EXTRA_P + " const p = st.p || 'datos'; out.mlDat = ['filtros', 'menu', 'lect'].includes(p) ? 'flex' : 'none'; out.mlCob = ['datos', 'vacio'].includes(p) ? 'flex' : 'none';")
tablero_p('Pagos1216ListaMovil.dc.html',
          'Pagos en el teléfono: búsqueda fija con «Filtros (n)» en una hoja, tarjetas con monto, método, estado y SAT, «⋯» que abre la hoja de acciones (frecuentes arriba, peligrosas abajo en rojo, filtradas por permisos), «25/50/100» con ‹ ›, cargando, vacío por filtro, error y solo lectura (estado {"p":"datos|cargando|vacio|error|filtros|menu|lect"}, {"tema":"osc"})',
          mfr(MTOP_L, ml, ACC_L + FIL_HOJA + hoja_menu('p', 'menu', 'R-009581 · José López · Q 400.00', MENU_MOV) + hoja_menu('p', 'lect', 'R-009581 · José López · Q 400.00', MENU_MOV_L), 'mas'),
          tlogic({'p': (['datos', 'cargando', 'vacio', 'error', 'filtros', 'menu', 'lect'], 'datos')}, None, LOG_ML), movil=True)

# ficha en el teléfono
MF_RES = T('''<div style="display:{{mfAnu}}"><<anu>></div>
<div class="kpi2" style="flex:0 0 auto;flex-direction:row;align-items:center;gap:12px"><span class="ico {{fIc}}" style="width:42px;height:42px"><i:cob:20></span><div style="flex:1"><b style="font-size:22px" class="{{fTach}}">Q 400.00</b><div class="m2">depósito · boleta 88213490</div></div>{{fChip}}</div>
<div class="segb" style="display:flex"><button class="ts {{t.res.cls}}" style="flex:1;justify-content:center">Resumen</button><button class="ts {{t.asi.cls}}" style="flex:1;justify-content:center">Contabilidad</button><button class="ts {{t.his.cls}}" style="flex:1;justify-content:center">Historial</button></div>
<div style="display:{{t.res.v}};flex-direction:column;gap:10px">
 <div class="mcd" style="padding:4px 14px"><<k1>><<k2>><<k3>></div>
 <div class="secc"><div class="tt"><i:fac:15>Facturas que cubre</div><div><<f>></div></div>
 <div class="secc"><div class="tt"><i:clip:15>Comprobante</div><<c>></div>
 <div class="secc"><div class="tt"><i:sello:15>Factura electrónica<span style="flex:1"></span><span class="sub2" style="margin:0">0 de 2</span></div><div style="display:{{mfCert}}"><button class="btn p" style="width:100%;justify-content:center;height:44px"><i:sello:15>Certificar ahora</button></div><div class="m2" style="display:{{mfCertA}}">{{fCertATx}}</div></div>
</div>
<div style="display:{{t.asi.v}};flex-direction:column;gap:10px"><div class="secc"><div class="tt"><i:libro:15>Asiento AS-018233</div><div>
 <div class="asg h" style="grid-template-columns:minmax(0,1fr) 76px 76px"><span>Cuenta</span><span class="r">Debe</span><span class="r">Haber</span></div>
 <div class="asg" style="grid-template-columns:minmax(0,1fr) 76px 76px"><span>Bancos · Banrural</span><span class="r">400.00</span><span class="r"></span></div>
 <div class="asg" style="grid-template-columns:minmax(0,1fr) 76px 76px"><span>Cuentas por cobrar</span><span class="r"></span><span class="r">400.00</span></div></div></div></div>
<div style="display:{{t.his.v}};flex-direction:column"><div class="mcd" style="padding:0 14px"><<h>></div></div>''',
         anu=alerta('ne', 'anular', 'Anulado hoy 11:05 por Sofía Méndez.', 'Solo se puede ver. Las 2 facturas volvieron a deber.'),
         k1=kv('Cliente', '<b>José López</b>'), k2=kv('Caja', 'Caja Central · Karla Ruiz'), k3=kv('Fecha', '16 dic 10:12'),
         f=fa('A-1882', 'oct 2026', 'Q 200.00', '') + fa('A-1940', 'nov 2026', 'Q 200.00', '') + T('<div class="fa tot"><span>Saldo a favor</span><b class="num">Q 0.00</b><span></span></div>'),
         c=fr(TH_IMG, 'boleta-88213490.jpg', 'JPG · 1.8 MB', T('<button class="btn o sm"><i:zoom:14>Ver</button>')),
         h='<div class="tl">' + ti('nf', 'imp', 'Reimprimió el recibo', 'Karla Ruiz · Caja Central', '10:31') + ti('cy', 'clip', 'Adjuntó el comprobante', 'Karla Ruiz · al cobrar', '10:12') + ti('ok', 'serv', 'S-000412 pasó a Activo', 'Sistema · por este pago', '10:12') + ti('ok', 'cob', 'Registró el cobro de Q 400.00', 'Karla Ruiz · Caja Central, turno #41', '10:12') + '</div>')
MF_ACC = T('<div class="cacc" style="display:{{mfAcc}}"><button class="btn p"><i:imp:16>Reimprimir recibo</button></div><div class="cacc" style="display:{{mfAccA}}"><button class="btn o"><i:imp:16>Ver recibo</button></div>')
MENU_MF = [('', 'chat', 'Compartir recibo', 'WhatsApp o PDF'), ('', 'clip', 'Reemplazar comprobante', 'Con motivo'), ('', 'sello', 'Certificar ahora', '2 facturas'), '-', ('', 'user', 'Ir al cliente', 'José López'), '-',
           ('rj', 'mover', 'Mover a otra factura o a saldo a favor', 'Con motivo'), ('rj', 'anular', 'Anular pago', 'Con motivo · las 2 facturas vuelven a deber')]
LOG_MF = (EXTRA_P + " const e = st.e || 'ok'; const anu = e === 'anulado'; const lec = e === 'lectura';"
          " out.mfAnu = anu ? 'block' : 'none'; out.fIc = anu ? 'ne' : 'ok'; out.fTach = anu ? 'tach' : '';"
          " out.fChip = anu ? " + JS(chip('ne', 'anular', 'Anulado')) + " : " + JS(chip('ok', 'check', 'Registrado')) + ";"
          " out.mfCert = (anu || lec) ? 'block' : 'block'; if (anu || lec) out.mfCert = 'none'; out.mfCertA = (anu || lec) ? 'block' : 'none';"
          " out.fCertATx = anu ? 'Siguen sin certificar; el pago anulado no las toca.' : 'Certificar necesita el permiso «Certificar facturas».';"
          " out.mfAcc = anu ? 'none' : 'flex'; out.mfAccA = anu ? 'flex' : 'none';")
tablero_p('Pagos1216FichaMovil.dc.html',
          'El pago en el teléfono, a pantalla completa: monto y estado arriba, pestañas Resumen, Contabilidad e Historial, «Reimprimir recibo» fijo abajo y «⋯» en la hoja con el resto; anulado (solo ver) y solo lectura (estado {"t":"res|asi|his"}, {"e":"ok|anulado|lectura"}, {"m":"no|menu"}, {"tema":"osc"})',
          mfr(mtop('R-009581', 'José López · CLI-00412', T('<span class="ib f" style="width:40px;height:40px;border-radius:999px" aria-label="Más acciones del pago"><i:mas:18></span>')), MF_RES, MF_ACC + hoja_menu('m', 'menu', 'R-009581 · Q 400.00', MENU_MF), 'mas'),
          tlogic({'t': (['res', 'asi', 'his'], 'res'), 'e': (['ok', 'anulado', 'lectura'], 'ok'), 'm': (['no', 'menu'], 'no')}, None, LOG_MF), movil=True)

# acciones en el teléfono (hojas desde abajo; mover a pantalla completa)
MA_FONDO = '<div class="mcd" style="padding:4px 14px">' + kv('Cliente', '<b>José López</b>') + kv('Monto', '<b class="num">Q 400.00</b>') + kv('Caja', 'Caja Central · Karla Ruiz') + '</div>'
MA_ANULAR = hoja_form('p', 'anular', '¿Anular el pago R-009581?',
                      res2([('Monto', 'Q 400.00'), ('Facturas', 'A-1882 y A-1940')]) + alerta('wa', 'alerta', 'Vuelven a deber Q 400.00.', 'El servicio puede volver a suspenderse. Nada se borra.') + motivo('La boleta se registró dos veces.'),
                      T('<button class="btn g" style="height:48px">Volver</button><button class="btn rr" style="flex:1;height:48px;justify-content:center"><i:anular:15>Anular · Q 400.00</button>'))
MA_409 = hoja_form('p', 'e409', '¿Anular el pago R-009581?',
                   alerta('er', 'candado', 'No se anuló: su saldo a favor ya se devolvió.', 'Devolución D-000045 del 14 dic. Anula primero la devolución; el pago no cambió.') + res2([('Monto', 'Q 400.00'), ('Facturas', 'A-1882 y A-1940')]) + motivo('La boleta se registró dos veces.'),
                   T('<button class="btn o" style="flex:1;height:48px;justify-content:center">Ver la devolución</button>'))
MA_CERT = hoja_form('p', 'certificar', '¿Certificar 2 facturas en la SAT?',
                    res2([('Facturas', 'A-1882 y A-1940'), ('Receptor', 'José López · NIT 4521789-0')]) + T('<div class="pn" style="font-size:12.5px">Después solo se corrigen anulándolas en la SAT o con nota de crédito.</div>'),
                    T('<button class="btn g" style="height:48px">Volver</button><button class="btn p" style="flex:1;height:48px;justify-content:center"><i:sello:15>Certificar 2 facturas</button>'))
MA_ADJ = hoja_form('p', 'adjuntar', 'Adjuntar comprobante',
                   res2([('Pago', 'R-009579 · Q 350.00'), ('Método', 'Efectivo · Caja Zona 4')]) + T('<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn o" style="justify-content:center;height:48px;border-color:#A5B4FC;color:#3730A3"><i:camara:17>Tomar foto</button><button class="btn o" style="justify-content:center;height:48px"><i:subir2:17>Elegir archivo</button></div>')
                   + T('<div class="pn" style="font-size:12.5px">Queda en el historial del pago. No cambia el monto ni las facturas.</div>'),
                   T('<button class="btn g" style="height:48px">Volver</button><button class="btn p dis" style="flex:1;height:48px;justify-content:center;opacity:.5"><i:clip:15>Adjuntar</button>'))
MA_REIMP = hoja_form('p', 'reimp', 'Recibo R-009581',
                     T('<div style="display:flex;flex-direction:column;gap:8px"><div class="opr on"><span class="rd2 on"></span><div><b>Compartir PDF</b><small>WhatsApp, correo u otra app del teléfono.</small></div></div><div class="opr"><span class="rd2"></span><div><b>Imprimir en Caja Central</b><small>Ticket 80 mm, si estás en la caja.</small></div></div></div>')
                     + T('<div class="pn" style="font-size:12.5px">Sale marcado «REIMPRESIÓN» y queda en el historial.</div>'),
                     T('<button class="btn g" style="height:48px">Volver</button><button class="btn p" style="flex:1;height:48px;justify-content:center"><i:chat:15>Compartir</button>'))
MA_MOVER = T('''<div style="display:{{p.mover.v}};position:absolute;inset:0;z-index:13;flex-direction:column" class="mvfull">
<<top>><div class="mcont" style="padding-bottom:150px"><<c>></div>
<div class="cacc" style="bottom:20px"><button class="btn p"><i:mover:15>Mover Q 200.00 a A-1977</button></div></div>''',
             top=mtop('Mover parte del pago', 'R-009581 · José López', ''),
             c=campo2('De la factura', 'A-1940 · nov 2026 · Q 200.00', True, cls='sel')
             + T('<div><div class="lb">A dónde<span class="req">*</span></div><div style="display:flex;flex-direction:column;gap:8px"><div class="opr on"><span class="rd2 on"></span><div><b>A otra factura</b><small>A-1940 vuelve a deber lo que se mueva.</small></div></div><div class="opr"><span class="rd2"></span><div><b>Al saldo a favor</b><small>Solo si A-1940 queda sin deuda.</small></div></div></div></div>')
             + campo2('Factura que recibe', 'A-1977 · dic 2026 · debe Q 200.00', True, cls='sel') + campo2('Monto', 'Q 200.00', False, 'Hasta Q 200.00.')
             + motivo('El cliente pagó diciembre, no noviembre.')
             + T('<div class="pn"><b style="font-size:13px">Así queda</b><div class="res2" style="background:transparent;padding:0"><span>A-1940</span><b>debe Q 200.00</b><span>A-1977</span><b>pagada</b></div></div>'))
MA_HECHO = T('<div class="pila m" style="display:{{p.hecho.v}}"><<a>></div>', a=tv('ok', 'check', 'Pago R-009581 anulado', 'Las 2 facturas vuelven a deber Q 400.00.', '<button class="btn sm pv">Ver</button>', 5, 62))
tablero_p('Pagos1216AccionesMovil.dc.html',
          'Acciones del pago en el teléfono: anular con motivo (hoja, botón rojo con el monto), el 409 con su motivo, certificar ahora, adjuntar con «Tomar foto», reimprimir o compartir, mover a pantalla completa con «Así queda» y el aviso al terminar (estado {"p":"anular|e409|certificar|adjuntar|reimp|mover|hecho"}, {"tema":"osc"})',
          mfr(mtop('R-009581', 'José López · Q 400.00', ''), MA_FONDO, MA_ANULAR + MA_409 + MA_CERT + MA_ADJ + MA_REIMP + MA_MOVER + MA_HECHO, 'mas'),
          tlogic({'p': (['anular', 'e409', 'certificar', 'adjuntar', 'reimp', 'mover', 'hecho'], 'anular')}, None, EXTRA_P), movil=True)


# =====================================================================================
# canvas.json: página «Pagos (propuesta 16 dic)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'pagos_1216'
    nombre = 'Pagos (propuesta 16 dic)'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': nombre})
    d['notes']['tituloPagos1216'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Facturación › Pagos · propuesta (16 dic), pendiente de aprobar', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloPagos1216' not in d['noteOrder']:
        d['noteOrder'].append('tituloPagos1216')
    escritorio = [b for b in BOARDS if not b[2]]
    moviles = {b[0]: b for b in BOARDS if b[2]}
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
        mfn = fn.replace('.dc.html', 'Movil.dc.html')
        if fn == 'Pagos1216Vista.dc.html':
            mfn = 'Pagos1216FichaMovil.dc.html'
        if mfn in moviles and mfn not in d['boards']:
            pass
        if mfn in moviles:
            d['boards'][mfn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': moviles[mfn][1], 'w': 390, 'x': 1360, 'y': i * 1000}
            if mfn not in d['order']:
                d['order'].append(mfn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
