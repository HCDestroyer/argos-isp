# Contabilidad B5–B10 · PROPUESTA (pendiente de aprobación del PM, 14 dic 2026). Nada de esto es regla todavía.
# Pantallas de contabilidad que ya tienen la API en main y no tenían tablero (plan de contabilidad, P11 y P13;
# .claude/integration/a3.md, entradas de A4 del 12 y 13 dic). Sistema visual de auditoria-2026-11-30.md: paleta viva
# (ícono + texto + color), pestañas segmentadas dentro de la tarjeta, un solo nivel de tarjeta, alertas con barra de color,
# confirmación de 4 niveles (aquí: nivel 1 con resumen y nivel 2 con motivo), isla dinámica para lo pendiente y el marco
# de Finanzas de hoy (menú isla, encabezado de dos cápsulas; en el teléfono, la cápsula de navegación y la acción fija).
#
#   ContaB5Depositos(+Movil)   B5 · anular depósito: Cajas y efectivo › Custodia y depósitos
#                              POST /depositos/:id/anular (cajas.anular_deposito, motivo); GET /bancos/depositos?anulados=incluir|solo
#   ContaB5DevolverFicha       B5 · devolver saldo a favor desde la ficha del cliente (pestaña Pagos)
#                              POST /clientes/:id/devolver-saldo (pagos.devolver_saldo); POST /devoluciones-saldo/:id/anular (pagos.anular_devolucion)
#   ContaB5Devoluciones        B5 · todas las devoluciones: Facturación › Pagos › pestaña «Devoluciones de saldo» (GET /devoluciones-saldo)
#   ContaB5DevolverMovil       teléfono de las dos anteriores
#   ContaB6Cartera(+Movil)     B6 · cartera a una fecha: GET /reportes/cartera-vencida?corte= (columna sin_factura, filtros.fuente)
#   ContaB7Cuentas(+Movil)     B7 · subcuentas de gasto e ingreso en Libro › Plan de cuentas
#                              POST /libro/cuentas (libro.crear_cuenta); /libro/cuentas/:id/desactivar|reactivar (libro.desactivar_cuenta, libro.reactivar_cuenta)
#   ContaB8Anticipos(+Movil)   B8 · anticipos a proveedores en Compras › Pagos a proveedores › pestaña «Anticipos»
#                              POST /anticipos-proveedores (compras.registrar_anticipo), /:id/aplicar (compras.aplicar_anticipo),
#                              /:id/anular (compras.anular_anticipo), /aplicaciones/:id/anular (compras.anular_aplicacion_anticipo)
#   ContaB10Constancias(+Movil) B10 · Compras › Constancias de retención › pestaña «Por recibir»
#                              GET /constancias/por-recibir; POST /constancias/por-recibir/:id/recibir (constancias.marcar_recibida)
#   ContaB10Cobrar             B10 · Cobrar a un cliente que retiene sin traer la constancia: POST /pagos con retenciones_por_recibir[]
#
# Estados (render.js): en todos {"tema":"osc"} oscuro, {"notas":"no"} oculta las cajas de anotación y de preguntas,
# {"e":"ok|vacio|error|cargando"} y {"pm":"todo|lectura"} (sin permiso: solo lectura). Las ventanas y paneles van en {"m":…}
# (escritorio) y las pantallas del teléfono en {"p":…}; cada tablero las lista en su caja «Estados del tablero».
# Uso: python3 conta_b5b10.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 conta_b5b10.py
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de pendientes_1203.py hasta el final de «1 · Importar» (encabezado de dos cápsulas, isla dinámica, marco del
# teléfono, alertas, chips, modo oscuro); sus tableros se escriben en una carpeta temporal y después se vuelve a la real.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pend1203-')
_src = open(os.path.join(_GEN, 'pendientes_1203.py')).read()
exec(_src.split('# =====================================================================================\n# 2 · TARJETA')[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

for _k, _v in {
    'devolver': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    'adelanto': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M17 3l2 2-2 2"/>',
    'aplicar': '<path d="M5 12h10M11 6l6 6-6 6"/><path d="M20 5v14"/>',
    'arbol': '<path d="M6 3v18M6 8h6M6 15h6"/><rect x="12" y="5" width="8" height="6" rx="1.5"/><rect x="12" y="12" width="8" height="6" rx="1.5"/>',
    'constancia': '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="m9 14 2 2 4-4"/>',
    'cheque': '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 14h6M6 10h3M15 14l2-2 1.5 1.5"/>',
}.items():
    ic.setdefault(_k, _v)

EMPRESA = 'Redes del Valle'

CSS_B = '''
.sub2{display:block;font-size:12px;color:#64748B;font-weight:500;line-height:1.35;margin-top:1px}
.osc .sub2{color:#94A3B8}
.vacio2{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:36px 28px;min-height:0}
.vacio2 .ico{width:52px;height:52px;border-radius:16px}
.vacio2 p{margin:0;max-width:440px;font-size:13px;line-height:1.55;color:#475569}.osc .vacio2 p{color:#CBD5E1}
.sk{display:block;border-radius:8px;background:linear-gradient(90deg,#EEF0F5 0%,#F6F7FA 50%,#EEF0F5 100%);height:12px}
.osc .sk{background:linear-gradient(90deg,#1A2235 0%,#222B40 50%,#1A2235 100%)}
.ta{border:1px solid #CBD5E1;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.5;color:#0F172A;background:#fff;min-height:64px}
.ta.err{border-color:#EF4444;box-shadow:0 0 0 3px rgba(239,68,68,.12)}
.osc .ta{background:#0F1524;border-color:#334155;color:#E2E8F0}
.kpis{display:flex;gap:10px;padding:0 18px 12px;flex:0 0 auto}
.tach{text-decoration:line-through;color:#94A3B8!important}
.lr.anu{background:#FAFAFB}.osc .lr.anu{background:#0F1524}
.mnu{display:flex}
.npm{position:absolute;z-index:6;background:#fff;border:1px solid #C7D2FE;box-shadow:inset 4px 0 0 #4F46E5,0 16px 36px -10px rgba(16,24,40,.28);border-radius:14px;padding:12px 14px 12px 18px;font-size:12.5px;line-height:1.5;color:#334155}
.npm b{color:#3730A3}.npm .rec{display:block;margin-top:6px;color:#166534}
.osc .npm{background:#121828;border-color:#2A3350;color:#CBD5E1}.osc .npm b{color:#C7D2FE}.osc .npm .rec{color:#86EFAC}
.tbs{display:flex;align-items:center;gap:8px;padding:0 18px 12px;flex-wrap:wrap;flex:0 0 auto}
.ab{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px;height:12px;border-radius:999px;overflow:hidden}
.ab i{display:block;height:100%}
.leyb{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:#475569}.leyb span{display:inline-flex;gap:6px;align-items:center}.leyb i{width:9px;height:9px;border-radius:3px;display:inline-block}
.osc .leyb{color:#94A3B8}
.tot{font-weight:700;background:#F8F9FA}.osc .tot{background:#0F1424}
.grupo{display:grid;gap:12px;padding:10px 18px;background:#F8FAFC;border-bottom:1px solid #EEF0F5;align-items:center;font-size:13px}
.osc .grupo{background:#0F1524;border-color:#1E2638}
.dq{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;border:1.5px solid #CBD5E1;color:#64748B;font-size:10.5px;font-weight:700;margin-left:4px}
.osc .dq{border-color:#2A3550;color:#CBD5E1}
.opc3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.opc3 .orig{padding:10px 12px}
.orig.off{opacity:.55}
.mbar2{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px}
.met{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 8px;border-radius:14px;border:1.5px solid #E2E8F0;font-size:13px;font-weight:600;color:#334155;background:#fff;font-family:inherit}
.met.on{border-color:#4F46E5;background:#EEF2FF;color:#3730A3;box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.osc .met{background:#0F1524;border-color:#2A3550;color:#CBD5E1}.osc .met.on{background:rgba(129,140,248,.14);border-color:#818CF8;color:#C7D2FE}
.apl{padding:10px 0;border-top:1px solid #F1F5F9;display:flex;flex-direction:column;gap:2px;font-size:13px}.apl:first-child{border-top:0}.osc .apl{border-color:#1A2235}
.fx3{display:grid;grid-template-columns:22px minmax(0,1fr) 110px;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #F1F5F9;font-size:13px}
.fx3:first-child{border-top:0}.osc .fx3{border-color:#1A2235}
'''
CSSB5 = CSS_B

EXTRA = ("out.verNotas = st.notas === 'no' ? 'none' : 'block';"
         " const _lec = (st.pm || 'todo') === 'lectura'; out.pmB = _lec ? 'none' : 'inline-flex'; out.pmF = _lec ? 'none' : 'flex'; out.pmL = _lec ? 'flex' : 'none';"
         " const _e = st.e || 'ok'; out.okF = _e === 'ok' ? 'flex' : 'none'; out.okB = _e === 'ok' ? 'block' : 'none'; out.okI = _e === 'ok' ? 'inline' : 'none';")
E_IDS = (['ok', 'vacio', 'error', 'cargando'], 'ok')
PM_IDS = (['todo', 'lectura'], 'todo')
E_NOTA = [('ok', 'Con datos'), ('vacio', 'Vacío'), ('error', 'Error'), ('cargando', 'Cargando')]
PM_NOTA = [('todo', 'Con permiso'), ('lectura', 'Solo lectura')]
ISLA_ST = 'left:calc(50% + 46px)'


def notas(html):
    """Cajas de anotación y de preguntas; {"notas":"no"} las oculta para las imágenes."""
    return '<div style="display:{{verNotas}}">' + html + '</div>'


def pila(grupos, w=340):
    """Cajas de estados apiladas desde abajo a la derecha, sin encimarse: grupos = [(titulo, grupo, items)]."""
    h, y = '', 28
    for tit, g, items in grupos:
        filas = 1 + sum(len(n) + 5 for _i, n in items) // 38
        h += nota(tit, g, items, f'left:auto;right:28px;top:auto;bottom:{y}px;width:{w}px')
        y += 62 + filas * 34
    return h


def preg(titulo, texto, rec, st):
    """Pregunta de producto para el PM, con la recomendación."""
    return T('<div class="npm" style="<<s>>"><b><i:ayuda:14> Pregunta para el PM · <<t>></b><div><<x>></div><span class="rec"><i:check:13> Recomiendo: <<r>></span></div>', s=st, t=titulo, x=texto, r=rec)


def tabs(items, on):
    """Pestañas segmentadas (barra gris, activa blanca) de navegación entre secciones: (ícono, nombre, contador, rojo)."""
    h = ''
    for i, it in enumerate(items):
        ico, nom = it[0], it[1]
        cnt = it[2] if len(it) > 2 else None
        rj = it[3] if len(it) > 3 else ''
        h += T('<button class="ts <<o>>"><i:<<i>>:15><<n>><<c>></button>', o='on' if i == on else '', i=ico, n=nom,
               c=(f'<span class="c {rj}">{cnt}</span>' if cnt is not None else ''))
    return '<div class="segb" style="display:inline-flex">' + h + '</div>'


def sgmi(grp, items):
    """Filtro chico interactivo (mismas pestañas segmentadas, en chico)."""
    return '<span class="sgm">' + ''.join(T('<span class="{{<<g>>.<<k>>.cls}}" onClick="{{<<g>>.<<k>>.ir}}"><<n>></span>', g=grp, k=k, n=n) for k, n in items) + '</span>'


def sgmf(sel, items):
    return '<span class="sgm">' + ''.join(T('<span class="<<c>>"><<n>></span>', c='on' if i == sel else '', n=n) for i, n in enumerate(items)) + '</span>'


def sk_filas(cols, n=6, anchos=None):
    anchos = anchos or [60, 80, 70, 50, 55, 20, 40, 40]
    ncol = len([c for c in cols.split(' ') if c])
    f = ''
    for r in range(n):
        f += T('<div class="lr" style="grid-template-columns:<<c>>"><<s>></div>', c=cols,
               s=''.join(f'<span class="sk" style="width:{max(20, anchos[(k + r) % len(anchos)])}%"></span>' for k in range(ncol)))
    return f


def bloque_lista(cols, cab, filas, vacio, err_t, err_x, nsk=6, extra_ok=''):
    """Lista con sus cuatro estados: con datos, vacío, error con «Reintentar» (sin totales) y cargando."""
    lh = T('<div class="lh" style="grid-template-columns:<<c>>"><<h>></div>', c=cols, h=''.join(f'<span>{x}</span>' for x in cab))
    return T('''<div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0"><<x>><<lh>><div class="sc" style="flex:1"><<f>></div></div>
<div style="display:{{e.cargando.v}};flex-direction:column;flex:1;min-height:0" aria-busy="true"><<lh>><<sk>></div>
<div style="display:{{e.vacio.v}};flex-direction:column;flex:1;min-height:0"><<v>></div>
<div style="display:{{e.error.v}};flex-direction:column;flex:1;min-height:0;padding:4px 18px 16px;gap:10px"><<er>></div>''',
             lh=lh, f=filas, x=extra_ok, sk=sk_filas(cols, nsk), v=vacio,
             er=alerta('er', 'x', err_t, err_x, '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'))


def vacio(ico, tit, txt, boton=''):
    return T('<div class="vacio2"><span class="ico ne"><i:<<i>>:22></span><b style="font-size:15px"><<t>></b><p><<x>></p><<b>></div>', i=ico, t=tit, x=txt, b=boton)


def lectura(texto):
    return T('<div style="display:{{pmL}};padding:0 18px 12px;flex:0 0 auto"><<a>></div>', a=alerta('ne', 'ojo', 'Solo puedes ver.', texto))


def motivo(valor, ayuda='Queda en la bitácora junto con tu nombre. Mínimo 3 letras.', err=''):
    return T('<div><div class="lb">Motivo<span class="req">*</span></div><div class="ta <<c>>"><<v>></div><<e>></div>',
             v=valor, c='err' if err else '', e=(T('<div class="erm"><i:alerta:13><<x>></div>', x=err) if err else f'<div class="ay">{ayuda}</div>'))


def campo2(lab, val, req=False, ayuda='', ico=None, err='', cls=''):
    ph = val.startswith('~')
    v = val.lstrip('~')
    return T('<div><div class="lb"><<l>><<r>></div><div class="in <<c>> <<ph>> <<er>>"><<i>><<v>></div><<a>></div>', l=lab, r='<span class="req">*</span>' if req else '',
             c=cls, ph='ph' if ph else '', er='err' if err else '', i=(f'<i:{ico}:16:#94A3B8>' if ico else ''), v=v,
             a=(T('<div class="erm"><i:alerta:13><<x>></div>', x=err) if err else (f'<div class="ay">{ayuda}</div>' if ayuda else '')))


def menu_fila(mid, st, items):
    """Menú ⋯ de una fila: frecuentes primero; peligrosas al final, separadas y en rojo (o apagadas con el motivo)."""
    h = ''
    for it in items:
        if it == '-':
            h += '<hr>'
            continue
        cls, ico, tit, sub = it[:4]
        disp = it[4] if len(it) > 4 else ''
        h += T('<div class="mi <<c>>" style="<<d>>"><i:<<i>>:16><div style="flex:1;min-width:0"><<t>><small><<s>></small></div></div>', c=cls, i=ico, t=tit, s=sub,
               d=(f'display:{disp}' if disp else ''))
    return T('<div class="mnu" role="menu" style="display:{{m.<<m>>.v}};<<st>>"><<h>></div>', m=mid, st=st, h=h)


def cab_m(t, s=''):
    return mtop(t, s, LUNA)


def m_err(t, x):
    return alerta('er', 'x', t, x, '') + '<button class="btn o" style="align-self:flex-start"><i:refresh:14>Reintentar</button>'


def m_sk(n=5):
    return '<div class="mcd">' + ''.join('<div class="ml"><span class="sk" style="width:55%"></span><span class="sk" style="width:80%;height:10px"></span></div>' for _ in range(n)) + '</div>'


def tablero_b(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_B, movil=movil)


ACC_RETRY = '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'
SEL_EMP = T('<span class="selp"><i:edif:15>Redes del Valle<i:ab:13></span>')


# =====================================================================================
# B5 · ANULAR DEPÓSITO (Cajas y efectivo › Custodia y depósitos)
# =====================================================================================
DEPOS = [
    # (tipo v|a, fecha, hora, boleta, banco, origen, origen2, monto, estado chip, estado sub)
    ('v', '14 dic', 'hoy 10:12', '88213490', 'Banrural · Depósitos Banrural', 'Custodia de Marta Gómez', 'recibió la entrega de Caja Central', 'Q 5,200.00', ('cy', 'reloj', 'En camino al banco'), 'depositado hoy'),
    ('v', '14 dic', 'hoy 09:40', '88213377', 'Banco Industrial · Transferencias BI', 'Turno de Karla Ruiz', 'Caja Central · turno abierto', 'Q 3,150.00', ('cy', 'reloj', 'En camino al banco'), 'depositado hoy'),
    ('v', '13 dic', 'ayer 17:55', '77120045', 'Banrural · Depósitos Banrural', 'Custodia de Marta Gómez', 'recibió la entrega de Caja Zona 4', 'Q 6,400.00', ('wa', 'alerta', 'Diferencia por aprobar'), 'el banco recibió Q 6,390.00'),
    ('v', '12 dic', 'vie 16:20', '77119980', 'Banrural · Depósitos Banrural', 'Custodia de Sofía Méndez', 'lo depositó ella misma', 'Q 3,700.00', ('cy', 'reloj', 'En camino al banco'), 'hace 2 días'),
    ('v', '11 dic', 'jue 12:05', '66001234', 'Banco Industrial · Transferencias BI', 'Turno de José Tum', 'Caja Zona 4 · turno cerrado', 'Q 2,980.00', ('ok', 'check', 'En el banco'), 'conciliado el 12 dic'),
    ('v', '10 dic', 'mié 11:30', '66000871', 'Banrural · Depósitos Banrural', 'Custodia de Marta Gómez', 'recibió la entrega de Caja Central', 'Q 7,820.00', ('ok', 'check', 'En el banco'), 'conciliado el 11 dic'),
    ('a', '9 dic', 'mar 15:02', '55100987', 'Banrural · Depósitos Banrural', 'Custodia de Marta Gómez', 'el efectivo volvió a su custodia', 'Q 1,200.00', ('ne', 'x', 'Anulado'), '9 dic · Sofía Méndez · «La boleta se registró dos veces»'),
]
DCOL = '96px minmax(0,1.35fr) minmax(0,1.35fr) 118px minmax(0,1.25fr) 34px'


def fila_dep(d, sel=False):
    t, f, h, bol, bco, o1, o2, mto, est, es = d
    an = t == 'a'
    return T('''<div class="lr <<on>> <<an>>" style="grid-template-columns:<<c>>;display:{{<<rv>>}}"><span><<f>><span class="sub2"><<h>></span></span>
<div style="min-width:0"><b class="mnum <<tc>>"><<b>></b><span class="sub2 el"><<bc>></span></div>
<div style="min-width:0"><span class="el" style="display:block"><i:<<oi>>:13> <<o1>></span><span class="sub2 el"><<o2>></span></div>
<b class="num r <<tc>>"><<m>></b><div style="min-width:0"><<e>><span class="sub2 el"><<es>></span></div><<mas>></div>''',
             on='on' if sel else '', an='anu' if an else '', c=DCOL, rv='ra' if an else 'rv', f=f, h=h, b=bol, bc=bco, oi='escudo' if o1.startswith('Custodia') else 'caja',
             o1=o1, o2=o2, m=mto, e=chip(*est), es=es, tc='tach' if an else '', mas=MAS)


filas_dep = ''.join(fila_dep(d, i == 0) for i, d in enumerate(DEPOS))
kpis_dep = T('''<div class="kpis" style="display:{{okF}}"><div class="kpi2"><span><i:reloj:14>En camino al banco</span><b>Q 18,450.00</b><span>4 depósitos · el más viejo de hace 2 días</span></div>
<div class="kpi2"><span><i:check:14>Llegaron al banco en diciembre</span><b>Q 41,370.00</b><span>9 depósitos conciliados</span></div>
<div class="kpi2"><span><i:x:14>Anulados en diciembre</span><b>1</b><span>Q 1,200.00 · volvieron a la custodia</span></div></div>''')
lista_dep = bloque_lista(DCOL, ['Fecha', 'Boleta y cuenta', 'De dónde salió el efectivo', '<span class="r" style="display:block">Monto</span>', 'Estado', ''], filas_dep,
                         vacio('banco', 'No hay depósitos en camino al banco', 'Cuando alguien deposite el efectivo de su custodia o de un turno, aparece aquí hasta que el banco lo muestre.'),
                         'No se pudieron leer los depósitos.', 'El servidor no respondió (503). No se muestra ningún total hasta leerlos.')
card_dep = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn p sm" style="display:{{pmB}}"><i:banco:14>Registrar depósito</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><<flt>><div class="busca" style="width:300px;height:36px"><i:bus:15>Boleta, banco o persona…</div><span style="flex:1"></span><span class="m2">Los anulados no se borran: se ven con el filtro «Anulados».</span></div>
 <<lec>><<k>>
 <<l>>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Un depósito se anula solo mientras el banco no lo muestra. El efectivo vuelve a quien lo tenía y en el libro queda un reverso con fecha de hoy.</div>
</section>''', tb=tabs([('flecha', 'Camino del efectivo'), ('pos', 'Caja chica'), ('escudo', 'Custodia y depósitos'), ('caja', 'Cajas', 5)], 2),
               flt=sgmi('f', [('vig', 'Vigentes'), ('anu', 'Anulados'), ('tod', 'Todos')]), k=kpis_dep, l=lista_dep,
               lec=lectura('Anular un depósito necesita el permiso «Anular depósito». Pídeselo a un administrador.'))
menu_dep = menu_fila('menu', 'right:46px;top:404px', [
    ('', 'foto', 'Ver la boleta', 'Foto o PDF que subió Marta Gómez'),
    ('', 'libro', 'Ver el asiento en el libro', 'CAJ1-2026-000731'),
    '-',
    ('rj', 'x', 'Anular depósito', 'El efectivo vuelve a la custodia de Marta Gómez', '{{pmF}}')])
menu_dep_b = menu_fila('menub', 'right:46px;top:640px', [
    ('', 'foto', 'Ver la boleta', 'Foto que subió José Tum'),
    ('', 'banco', 'Ver la conciliación', 'Estado de cuenta BI del 12 dic'),
    '-',
    ('off', 'bloq', 'Anular depósito', 'Ya está en el banco (conciliado el 12 dic). Para anularlo, primero anula esa conciliación.', '{{pmF}}')])
res_dep = res2([('Boleta', '88213490'), ('Monto', 'Q 5,200.00'), ('Cuenta', 'Banrural · Depósitos Banrural'), ('Salió de', 'Custodia de Marta Gómez')])
cons_dep = T('<div class="pn"><b style="font-size:13px">Qué pasa al anularlo</b><span class="m2" style="font-size:12.5px;line-height:1.5">Los Q 5,200.00 vuelven a la custodia de <b>Marta Gómez</b> y dejan de estar «en camino al banco». La boleta 88213490 queda libre para usarla otra vez. En el libro queda un asiento de reverso con fecha de hoy; el original no se borra.</span></div>')
m_anular = modal('m', 'anular', 'er', 'x', '¿Anular el depósito 88213490?', res_dep + cons_dep + motivo('La boleta se registró dos veces: el depósito real es el 88213491.'),
                 '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn rr"><i:x:15>Anular depósito</button>')
m_anerr = modal('m', 'anerr', 'er', 'x', '¿Anular el depósito 88213490?',
                alerta('er', 'x', 'No se anuló: el banco ya lo muestra.', 'Mientras lo revisabas, se concilió con el estado de cuenta de Banrural de hoy. Para anularlo, primero anula esa conciliación.', '<button class="btn o sm" style="flex:0 0 auto"><i:banco:13>Ir a la conciliación</button>')
                + res_dep + motivo('La boleta se registró dos veces: el depósito real es el 88213491.'),
                '<span style="flex:1"></span><button class="btn g">Cerrar</button>')
v_dep, lv_dep = velo('m', ['anular', 'anerr'])
isla_dep = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Depósito <b>88213490</b> anulado · Q 5,200.00 volvió a la custodia de Marta Gómez</span><span class="bt o">Ver anulados</span>'), ISLA_ST))
nota_dep = notas(pila([('Estados del tablero', 'm', [('no', 'Lista'), ('menu', 'Menú ⋯'), ('menub', 'Menú (ya en el banco)'), ('anular', 'Anular con motivo'), ('anerr', 'Error 409'), ('hecho', 'Anulado (isla)')]),
                       ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
                 + preg('anulados a la vista', 'La API trae solo los vigentes si no se pide otra cosa. ¿Los anulados se ven mezclados o aparte?',
                        'aparte, con el filtro «Anulados» (como está dibujado): la lista de todos los días queda limpia y nada se pierde.', 'left:130px;bottom:28px;width:420px'))
LOG_DEP = EXTRA + lv_dep + " const f = st.f || 'vig'; out.rv = (f === 'vig' || f === 'tod') ? 'grid' : 'none'; out.ra = (f === 'anu' || f === 'tod') ? 'grid' : 'none';"
cuerpo_dep = head('Cajas y efectivo', 'Redes del Valle · dónde está cada quetzal en efectivo y quién lo tiene', SEL_EMP + TEMA_HINT, 'Ayuda: custodia y depósitos') + card_dep
tablero_b('ContaB5Depositos.dc.html', 'B5 · Anular depósito: Cajas y efectivo › Custodia y depósitos, con vigentes, anulados y todos; menú por fila, anular con motivo (nivel 2), 409 del banco, isla, vacío, error, cargando y solo lectura',
          shell2('fin', ['Finanzas', 'Bancos', 'Cajas y efectivo'], cuerpo_dep, menu_dep + menu_dep_b + v_dep + m_anular + m_anerr + isla_dep + nota_dep),
          tlogic({'m': (['no', 'menu', 'menub', 'anular', 'anerr', 'hecho'], 'no'), 'e': E_IDS, 'pm': PM_IDS, 'f': (['vig', 'anu', 'tod'], 'vig')}, None, LOG_DEP))

# --- teléfono
m_dep_lista = T('''<div style="display:{{pl}};flex-direction:column;gap:10px">
 <<seg>>
 <div class="kpi2" style="flex:0 0 auto"><span><i:reloj:14>En camino al banco</span><b>Q 18,450.00</b><span>4 depósitos · el más viejo de hace 2 días</span></div>
 <div class="mcd"><<f>></div>
</div>''', seg=T('<div class="segb" style="display:flex"><button class="ts {{vig}}" style="flex:1;justify-content:center">Vigentes</button><button class="ts {{anu}}" style="flex:1;justify-content:center">Anulados</button></div>'),
                f=''.join(T('<div class="ml" style="display:{{<<rv>>}}"><div style="display:flex;gap:8px;align-items:center"><b class="mnum <<tc>>" style="flex:1"><<b>></b><b class="num <<tc>>"><<m>></b></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<e>><span class="m2"><<f>> · <<o>></span></div></div>',
                            rv='ra' if d[0] == 'a' else 'rv', tc='tach' if d[0] == 'a' else '', b=d[3], m=d[7], e=chip(*d[8]), f=d[1], o=d[5]) for d in DEPOS[:5] + DEPOS[6:]))
m_dep_det = T('''<div style="display:{{p.detalle.v}};flex-direction:column;gap:10px">
 <div class="mcd" style="padding:4px 14px"><<k1>><<k2>><<k3>><<k4>><<k5>></div>
 <button class="btn o" style="justify-content:center"><i:foto:15>Ver la boleta</button>
 <div style="display:{{pmL}}"><<lec>></div>
</div>''', k1=kv('Estado', chip('cy', 'reloj', 'En camino al banco')), k2=kv('Monto', '<b class="num">Q 5,200.00</b>'), k3=kv('Cuenta', 'Banrural · Depósitos Banrural'),
              k4=kv('Salió de', 'Custodia de Marta Gómez'), k5=kv('Depositado', 'hoy 10:12'),
              lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Anular un depósito necesita el permiso «Anular depósito».'))
m_dep_an = T('''<div style="display:{{p.anular.v}};flex-direction:column;gap:10px">
 <<r>><<c>><<mo>>
</div>''', r=res_dep, c=cons_dep, mo=motivo('La boleta se registró dos veces.'))
m_dep_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div>
<div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
<div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><div class="kpi2"><span class="sk" style="width:50%"></span><span class="sk" style="width:70%;height:20px"></span></div><<sk>></div>''',
              v=vacio('banco', 'No hay depósitos en camino', 'Cuando alguien deposite el efectivo de su custodia o de un turno, aparece aquí.'),
              er=m_err('No se pudieron leer los depósitos.', 'No se muestra ningún total hasta leerlos.'), sk=m_sk())
acc_dep = T('''<div class="cacc" style="display:{{accDet}}"><button class="btn r" style="background:#fff"><i:x:15>Anular depósito</button></div>
<div class="cacc" style="display:{{p.anular.v}}"><button class="btn o">Cancelar</button><button class="btn rr"><i:x:15>Anular</button></div>''')
isla_dep_m = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Depósito anulado · volvió a Marta Gómez</span>', '', 'm'))
MT_DEP = {'lista': ('Custodia y depósitos', 'Cajas y efectivo · Redes del Valle'), 'detalle': ('Depósito 88213490', 'Banrural · hoy 10:12'), 'anular': ('¿Anular el depósito?', 'Boleta 88213490 · Q 5,200.00'),
          'hecho': ('Custodia y depósitos', 'Cajas y efectivo · Redes del Valle'), 'anulados': ('Custodia y depósitos', 'Anulados'), 'vacio': ('Custodia y depósitos', 'Cajas y efectivo'),
          'error': ('Custodia y depósitos', 'Cajas y efectivo'), 'cargando': ('Custodia y depósitos', 'Cajas y efectivo')}
LOG_DEP_M = (EXTRA + " const p = st.p || 'lista'; const mt = " + JS(MT_DEP) + "[p]; out.mt = mt[0]; out.ms = mt[1];"
             " out.pl = ['lista', 'hecho', 'anulados'].includes(p) ? 'flex' : 'none'; out.rv = p === 'anulados' ? 'none' : 'flex'; out.ra = p === 'anulados' ? 'flex' : 'none';"
             " out.vig = p === 'anulados' ? '' : 'on'; out.anu = p === 'anulados' ? 'on' : ''; out.accDet = (p === 'detalle' && (st.pm || 'todo') !== 'lectura') ? 'flex' : 'none';")
tablero_b('ContaB5DepositosMovil.dc.html', 'B5 · Anular depósito en el teléfono: lista con Vigentes y Anulados, detalle con «Anular depósito» fijo abajo, confirmar con motivo, isla, vacío, error y cargando (estado {"p":"lista|detalle|anular|hecho|anulados|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), m_dep_lista + m_dep_det + m_dep_an + m_dep_est, acc_dep, 'mas', isla_dep_m),
          tlogic({'p': (['lista', 'detalle', 'anular', 'hecho', 'anulados', 'vacio', 'error', 'cargando'], 'lista'), 'pm': PM_IDS}, None, LOG_DEP_M), movil=True)


# =====================================================================================
# B5 · DEVOLVER SALDO A FAVOR (ficha del cliente y Facturación › Pagos › Devoluciones de saldo)
# =====================================================================================
CLI = 'Comercial Ixchel'
franja = T('''<section class="isla" style="border-radius:20px;padding:16px 18px;display:flex;align-items:center;gap:16px;flex:0 0 auto">
 <span class="av" style="width:46px;height:46px;border-radius:14px;background:#E0E7FF;color:#3730A3">CI</span>
 <div style="min-width:0;flex:1"><b style="font-size:19px">Comercial Ixchel</b><div class="m2">C-000233 · NIT 8812044-1 · <<est>></div></div>
 <div class="kpi2" style="flex:0 0 auto;min-width:130px"><span>Saldo</span><b>Q 0.00</b></div>
 <div class="kpi2" style="flex:0 0 auto;min-width:200px;background:#F0F9FF"><span><i:saldo:14>Saldo a favor</span><div style="display:flex;align-items:center;gap:10px"><b>Q 350.00</b><button class="btn o sm" style="display:{{pmB}}"><i:devolver:13>Devolver</button></div></div>
 <button class="btn p"><i:mas1:15>Nueva factura</button><button class="btn o"><i:mas:15>Más</button>
</section>''', est=chip('ne', 'pausa', 'Servicio retirado el 30 nov'))
PAGOS_CLI = [
    ('R-018822', '3 nov', 'Transferencia BI · TRX-55120', 'Q 600.00', 'Q 450.00 de más · Q 200.00 ya devueltos', chip('cy', 'devolver', 'Parte devuelta'), 'Para anularlo, anula antes la devolución'),
    ('R-018640', '4 oct', 'Efectivo · Caja Central', 'Q 350.00', '', chip('ok', 'check', 'Aplicado'), ''),
    ('NCRE A-00412', '30 nov', 'Nota de crédito · instalación no hecha', 'Q 100.00', 'queda a favor', chip('ok', 'check', 'Vigente'), ''),
]
CP = '120px 80px minmax(0,1.6fr) 110px minmax(0,1fr) minmax(0,1.3fr)'
filas_pc = ''.join(T('<div class="lr" style="grid-template-columns:<<c>>"><b class="mnum"><<n>></b><span><<f>></span><span class="el"><<d>></span><b class="num r"><<m>></b><span class="m2"><<x>></span><div><<e>><span class="sub2"><<s>></span></div></div>',
                     c=CP, n=n, f=f, d=d, m=m, x=x, e=e, s=s_) for n, f, d, m, x, e, s_ in PAGOS_CLI)
DEVS = [('dv', '20 nov', 'Transferencia', 'TRX-61877', 'BI · 000-123456-7', 'Q 200.00', ('ok', 'check', 'Vigente'), 'Karla Ruiz · «Pidió la devolución al retirar el servicio»'),
        ('an', '18 nov', 'Cheque', '1042', 'Banrural · 3-445-01234-5', 'Q 200.00', ('ne', 'x', 'Anulada'), '19 nov · «El cheque salió a nombre equivocado»')]
CD = '86px minmax(0,1.1fr) minmax(0,1.1fr) 110px minmax(0,1.8fr) 34px'
filas_dv = ''.join(T('<div class="lr <<an>>" style="grid-template-columns:<<c>>"><span><<f>></span><div><span><i:<<i>>:13> <<met>></span><span class="sub2 mnum"><<r>></span></div><span class="el"><<cu>></span><b class="num r <<tc>>"><<m>></b><div style="min-width:0"><<e>><span class="sub2 el"><<s>></span></div><<mas>></div>',
                     an='anu' if k == 'an' else '', c=CD, f=f, i='cambio' if met == 'Transferencia' else 'cheque', met=met, r=r, cu=cu, m=m, tc='tach' if k == 'an' else '', e=chip(*e), s=s_, mas=MAS if k == 'dv' else '<span></span>')
                   for k, f, met, r, cu, m, e, s_ in DEVS)
sec_pagos = T('''<div class="gt" style="padding:12px 18px 8px">Pagos y notas con saldo a favor</div>
<div class="lh" style="grid-template-columns:<<c>>"><span>Documento</span><span>Fecha</span><span>Cómo</span><span class="r">Monto</span><span>A favor</span><span>Estado</span></div><<f>>
<div class="gt" style="padding:16px 18px 8px">Devoluciones de saldo<span class="m2" style="text-transform:none;letter-spacing:0;font-weight:500">· el dinero que se le regresó</span></div>''', c=CP, f=filas_pc)
lista_dv = bloque_lista(CD, ['Fecha', 'Cómo', 'Cuenta', '<span class="r" style="display:block">Monto</span>', 'Estado', ''], filas_dv,
                        vacio('devolver', 'Aún no se le ha devuelto nada', 'Cuando le devuelvas su saldo a favor por transferencia o cheque, queda aquí con su número.'),
                        'No se pudieron leer las devoluciones.', 'El saldo a favor no se muestra hasta leerlas.', 3, sec_pagos)
card_cli = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn o sm"><i:doc:14>Estado de cuenta</button></div>
 <<lec>>
 <<l>>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Un pago o una nota cuyo saldo se devolvió no se anula hasta anular la devolución.</div>
</section>''', tb=tabs([('home', 'Resumen'), ('wifi', 'Servicios'), ('fac', 'Facturación'), ('cob', 'Pagos'), ('mano', 'Promesas'), ('personas', 'Contactos')], 3),
               lec=lectura('Devolver saldo necesita el permiso «Devolver saldo a favor»; anular una devolución, «Anular devolución».'), l=lista_dv)
# panel lateral: devolver
form_dev = T('''<<al>>
<div><div class="lb">Monto a devolver<span class="req">*</span></div><div class="dest num" style="font-size:22px">Q 350.00<span style="flex:1"></span><button class="btn o sm">Todo</button></div><div class="ay">Hasta Q 350.00. Sale primero del excedente más antiguo: pagos, saldos iniciales y notas de crédito.</div></div>
<div><div class="lb">Cómo se devuelve<span class="req">*</span></div><div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center"><i:cambio:14>Transferencia</button><button class="ts" style="flex:1;justify-content:center"><i:cheque:14>Cheque</button></div></div>
<<cu>>
<div class="g2"><<ref>><<fe>></div>
<<mo>>
<div class="pn"><b style="font-size:13px">Qué pasa al devolverlo</b><span class="m2" style="font-size:12.5px;line-height:1.5">El saldo a favor baja a Q 0.00 y sale de Banco Industrial. Los pagos y notas de donde sale ya no se podrán anular sin anular antes esta devolución.</span></div>''',
               al=alerta('cy', 'saldo', 'Comercial Ixchel tiene Q 350.00 a favor en Redes del Valle.', 'Se devuelve solo lo de esta empresa.'),
               cu=campo2('Cuenta de la que sale', 'Banco Industrial · 000-123456-7 · Transferencias BI', True, 'Una cuenta propia de Redes del Valle.', 'banco', cls='sel'),
               ref=campo2('Número de transferencia', 'TRX-77812', True), fe=campo2('Fecha', '14/12/2026', True, 'Hoy o antes, nunca después.', 'cal'),
               mo=motivo('Retiró el servicio el 30 nov y pidió que le regresemos lo que pagó de más.'))
form_dev_err = T('''<<al>>
<div><div class="lb">Monto a devolver<span class="req">*</span></div><div class="dest num" style="font-size:22px">Q 350.00</div></div>
<div class="g2"><<ref>><<fe>></div>''', al=alerta('er', 'x', 'No se guardó nada.', 'Corrige lo marcado y vuelve a intentar.'),
                   ref=campo2('Número de transferencia', 'TRX-61877', True, err='Esa transferencia ya está registrada en esta cuenta (devolución del 20 nov).'),
                   fe=campo2('Fecha', '14/12/2026', True, '', 'cal'))
p_dev = lado('m', 'form', 'devolver', 'cy', 'Devolver saldo a favor', 'Comercial Ixchel · Redes del Valle', form_dev,
             '<span class="m2" style="flex:1">Transferencia · Q 350.00</span><button class="btn g">Cancelar</button><button class="btn p"><i:devolver:15>Devolver Q 350.00</button>', 500)
p_dev_err = lado('m', 'err', 'devolver', 'cy', 'Devolver saldo a favor', 'Comercial Ixchel · Redes del Valle', form_dev_err,
                 '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:devolver:15>Devolver Q 350.00</button>', 500)
m_conf_dev = modal('m', 'conf', 'cy', 'devolver', '¿Devolver Q 350.00 a Comercial Ixchel?',
                   res2([('Cómo', 'Transferencia TRX-77812'), ('Sale de', 'Banco Industrial · 000-123456-7'), ('Fecha', '14 dic 2026'), ('Saldo a favor después', 'Q 0.00')]),
                   '<span style="flex:1"></span><button class="btn g">Atrás</button><button class="btn p"><i:check:15>Sí, devolver</button>')
cons_andv = T('<div class="pn"><b style="font-size:13px">Qué pasa al anularla</b><span class="m2" style="font-size:12.5px;line-height:1.5">Los Q 200.00 vuelven a ser saldo a favor de Comercial Ixchel y se aplican solos a sus facturas pendientes (si tiene un servicio cortado, puede reactivarse). En el libro queda un reverso con fecha de hoy.</span></div>')
m_andv = modal('m', 'anular', 'er', 'x', '¿Anular la devolución de Q 200.00?', res2([('Cómo', 'Transferencia TRX-61877'), ('Cuenta', 'BI · 000-123456-7'), ('Fecha', '20 nov 2026')]) + cons_andv + motivo('El banco rechazó la transferencia: la cuenta del cliente estaba cerrada.'),
               '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn rr"><i:x:15>Anular devolución</button>')
m_andv_e = modal('m', 'anerr', 'er', 'x', '¿Anular la devolución de Q 200.00?', alerta('er', 'x', 'No se anuló: ya está conciliada con el banco.', 'El estado de cuenta de BI del 21 nov ya la muestra. Para anularla, primero anula esa conciliación.', '<button class="btn o sm" style="flex:0 0 auto"><i:banco:13>Ir a la conciliación</button>'),
                 '<span style="flex:1"></span><button class="btn g">Cerrar</button>')
menu_dv = menu_fila('menu', 'right:46px;top:516px', [('', 'libro', 'Ver el asiento en el libro', 'VAR-2026-000144'), ('', 'docs', 'De dónde salió', 'R-018822 · Q 200.00'), '-',
                                                     ('rj', 'x', 'Anular devolución', 'El saldo vuelve al cliente', '{{pmF}}')])
v_dv, lv_dv = velo('m', ['form', 'err', 'conf', 'anular', 'anerr'])
isla_dv = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Devolución registrada · <b>Q 350.00</b> por transferencia TRX-77812</span><span class="bt o">Ver en el libro</span>'), ISLA_ST))
nota_dv = notas(pila([('Estados del tablero', 'm', [('no', 'Pagos'), ('form', 'Devolver'), ('err', 'Error 409'), ('conf', 'Confirmar'), ('hecho', 'Hecho (isla)'), ('menu', 'Menú ⋯'), ('anular', 'Anular con motivo'), ('anerr', 'Anular: 409')]),
                      ('Devoluciones', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
                + preg('dónde vive «Devolver saldo»', 'El saldo a favor es del cliente, pero contabilidad necesita ver todas las devoluciones juntas.',
                       'en los dos lugares: el botón junto al saldo a favor de la ficha (y en «Más») y la lista completa en Facturación › Pagos › «Devoluciones de saldo».', 'left:130px;bottom:28px;width:430px'))
cuerpo_cli = franja + card_cli
tablero_b('ContaB5DevolverFicha.dc.html', 'B5 · Devolver saldo a favor desde la ficha del cliente: botón junto al saldo, panel con monto, transferencia o cheque, cuenta, número, fecha y motivo; 409 en el campo, confirmación, isla, anular con motivo y su 409, vacío, error, cargando y solo lectura',
          shell2('dia', ['Día a día', 'Clientes', 'Comercial Ixchel'], cuerpo_cli, menu_dv + v_dv + p_dev + p_dev_err + m_conf_dev + m_andv + m_andv_e + isla_dv + nota_dv),
          tlogic({'m': (['no', 'form', 'err', 'conf', 'hecho', 'menu', 'anular', 'anerr'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, EXTRA + lv_dv))

# --- lista de todas las devoluciones (Facturación › Pagos)
DEVS_T = [('20 nov', 'Comercial Ixchel', 'C-000233', 'Transferencia', 'TRX-61877', 'BI · 000-123456-7', 'Q 200.00', ('ok', 'check', 'Vigente'), 'Karla Ruiz', 'v'),
          ('14 dic', 'Rosa Méndez', 'C-000412', 'Cheque', '1051', 'Banrural · 3-445-01234-5', 'Q 85.00', ('ok', 'check', 'Vigente'), 'Sofía Méndez', 'v'),
          ('12 dic', 'Hotel Las Palmas', 'C-000877', 'Transferencia', 'TRX-77011', 'BI · 000-123456-7', 'Q 540.00', ('ok', 'check', 'Vigente'), 'Sofía Méndez', 'v'),
          ('5 dic', 'Juan Pérez', 'C-000220', 'Transferencia', 'TRX-70002', 'BI · 000-123456-7', 'Q 415.00', ('ok', 'check', 'Vigente'), 'Karla Ruiz', 'v'),
          ('18 nov', 'Comercial Ixchel', 'C-000233', 'Cheque', '1042', 'Banrural · 3-445-01234-5', 'Q 200.00', ('ne', 'x', 'Anulada'), '«El cheque salió a nombre equivocado»', 'a')]
CT = '80px minmax(0,1.4fr) minmax(0,1.1fr) minmax(0,1.2fr) 104px minmax(0,1.2fr)'
filas_dt = ''.join(T('<div class="lr <<on>> <<an>>" style="grid-template-columns:<<c>>;display:{{<<rv>>}}"><span><<f>></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<cod>></span></div><div><span><i:<<i>>:13> <<met>></span><span class="sub2 mnum"><<r>></span></div><span class="el"><<cu>></span><b class="num r <<tc>>"><<m>></b><div style="min-width:0"><<e>><span class="sub2 el"><<qui>></span></div></div>',
                     on='on' if i == 0 else '', an='anu' if k == 'a' else '', c=CT, rv='ra' if k == 'a' else 'rv', f=f, n=n, cod=cod, i='cambio' if met == 'Transferencia' else 'cheque', met=met, r=r, cu=cu, m=m, tc='tach' if k == 'a' else '', e=chip(*e), qui=q)
                   for i, (f, n, cod, met, r, cu, m, e, q, k) in enumerate(DEVS_T))
lista_dt = bloque_lista(CT, ['Fecha', 'Cliente', 'Cómo', 'Cuenta', '<span class="r" style="display:block">Monto</span>', 'Estado'], filas_dt,
                        vacio('devolver', 'No hay devoluciones de saldo', 'Se registran desde la ficha de cada cliente, junto a su saldo a favor.'),
                        'No se pudieron leer las devoluciones.', 'No se muestra ningún total hasta leerlas.')
vista_dt = T('''<aside style="width:380px;flex:0 0 auto;border-left:1px solid #EEF0F5;display:{{okF}};flex-direction:column;min-height:0" class="sx">
 <div class="ph2"><span class="ico cy" style="width:34px;height:34px;border-radius:10px"><i:devolver:16></span><div style="flex:1;min-width:0"><b style="font-size:15px">Devolución a Comercial Ixchel</b><div class="m2">Transferencia TRX-61877 · 20 nov</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:16></button></div>
 <div class="sc" style="flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:12px">
  <div><<k1>><<k2>><<k3>><<k4>></div>
  <div class="gt">De dónde salió</div>
  <div><<s1>></div>
  <div class="gt">Motivo</div><span style="font-size:13px">Pidió la devolución al retirar el servicio.</span>
 </div>
 <div class="pf"><button class="btn o sm"><i:libro:13>Ver en el libro</button><span style="flex:1"></span><button class="btn r sm" style="display:{{pmB}}"><i:x:13>Anular devolución</button></div>
</aside>''', k1=kv('Monto', '<b class="num">Q 200.00</b>'), k2=kv('Cuenta', 'BI · 000-123456-7'), k3=kv('Registró', 'Karla Ruiz · 20 nov 15:40'), k4=kv('Estado', chip('ok', 'check', 'Vigente')),
             s1=kv('Pago R-018822 · 3 nov', '<span class="num">Q 200.00</span>'))
card_dt = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn o sm"><i:desc:14>Exportar</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><<flt>><div class="busca" style="width:280px;height:36px"><i:bus:15>Cliente, número de transferencia o cheque…</div><span style="flex:1"></span><span class="m2" style="display:{{okI}}">Diciembre: <b class="num" style="color:#0F172A">Q 1,040.00</b> devueltos en 3</span></div>
 <<lec>>
 <div style="display:flex;flex:1;min-height:0"><div style="flex:1;min-width:0;display:flex;flex-direction:column">
 <<l>></div><<vq>></div>
</section>''', tb=tabs([('cob', 'Pagos'), ('x', 'Anulados'), ('devolver', 'Devoluciones de saldo', 4)], 2), flt=sgmi('f', [('vig', 'Vigentes'), ('anu', 'Anuladas'), ('tod', 'Todas')]), l=lista_dt, vq=vista_dt,
            lec=lectura('Anular una devolución necesita el permiso «Anular devolución». Para devolver, entra a la ficha del cliente.'))
nota_dt = notas(pila([('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)]))
LOG_DT = EXTRA + " const f = st.f || 'vig'; out.rv = (f === 'vig' || f === 'tod') ? 'grid' : 'none'; out.ra = (f === 'anu' || f === 'tod') ? 'grid' : 'none';"
tablero_b('ContaB5Devoluciones.dc.html', 'B5 · Todas las devoluciones de saldo: Facturación › Pagos › «Devoluciones de saldo», con Vigentes, Anuladas y Todas, vista rápida con de dónde salió y «Anular devolución», vacío, error, cargando y solo lectura',
          shell2('fac', ['Facturación', 'Pagos', 'Devoluciones de saldo'], head('Pagos', 'Redes del Valle · cobros registrados, anulados y saldo devuelto a clientes', SEL_EMP + TEMA_HINT, 'Ayuda: devoluciones de saldo') + card_dt, nota_dt),
          tlogic({'e': E_IDS, 'pm': PM_IDS, 'f': (['vig', 'anu', 'tod'], 'vig')}, None, LOG_DT))

# --- teléfono (ficha → devolver → confirmar; lista de devoluciones)
md_ficha = T('''<div style="display:{{p.ficha.v}};flex-direction:column;gap:10px">
 <div class="mcd" style="padding:14px;flex-direction:row;gap:12px;align-items:center"><span class="av" style="background:#E0E7FF;color:#3730A3">CI</span><div style="flex:1;min-width:0"><b>Comercial Ixchel</b><div class="m2">C-000233 · servicio retirado</div></div></div>
 <div style="display:flex;gap:8px"><div class="kpi2"><span>Saldo</span><b>Q 0.00</b></div><div class="kpi2" style="background:#F0F9FF"><span><i:saldo:13>Saldo a favor</span><b>Q 350.00</b></div></div>
 <div class="gt" style="padding:4px 2px 0">Devoluciones de saldo</div>
 <div class="mcd"><<f>></div>
 <div style="display:{{pmL}}"><<lec>></div>
</div>''', f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<met>> <span class="mnum m2"><<r>></span></b><b class="num <<tc>>"><<m>></b></div><div style="display:flex;gap:8px;align-items:center"><<e>><span class="m2"><<f>></span></div></div>',
                                   met=met, r=r, m=m, tc='tach' if k == 'an' else '', e=chip(*e), f=f) for k, f, met, r, cu, m, e, s_ in DEVS),
            lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Devolver saldo necesita el permiso «Devolver saldo a favor».'))
md_form = T('''<div style="display:{{p.form.v}};flex-direction:column;gap:12px">
 <<al>>
 <div><div class="lb">Monto a devolver<span class="req">*</span></div><div class="dest num">Q 350.00</div><div class="ay">Hasta Q 350.00.</div></div>
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center"><i:cambio:14>Transferencia</button><button class="ts" style="flex:1;justify-content:center"><i:cheque:14>Cheque</button></div>
 <<cu>><<ref>><<fe>><<mo>>
</div>''', al=alerta('cy', 'saldo', 'Tiene Q 350.00 a favor.', 'Solo de Redes del Valle.'),
            cu=campo2('Cuenta de la que sale', 'BI · 000-123456-7', True, '', 'banco', cls='sel'), ref=campo2('Número de transferencia', 'TRX-77812', True),
            fe=campo2('Fecha', '14/12/2026', True, '', 'cal'), mo=motivo('Retiró el servicio y pidió lo que pagó de más.'))
md_conf = T('<div style="display:{{p.conf.v}};flex-direction:column;gap:12px"><<r>><div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">El saldo a favor queda en Q 0.00. Para corregirlo después, se anula la devolución.</span></div></div>',
            r=res2([('Cómo', 'Transferencia TRX-77812'), ('Sale de', 'BI · 000-123456-7'), ('Fecha', '14 dic 2026'), ('A favor después', 'Q 0.00')]))
md_lista = T('''<div style="display:{{p.lista.v}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Vigentes</button><button class="ts" style="flex:1;justify-content:center">Anuladas</button></div>
 <div class="mcd"><<f>></div></div>''', f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<n>></b><b class="num"><<m>></b></div><span class="m2"><<met>> <<r>> · <<f>></span></div>', n=n, m=m, met=met, r=r, f=f)
                                                    for f, n, cod, met, r, cu, m, e, q, k in DEVS_T if k == 'v'))
md_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div><div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div><div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
           v=vacio('devolver', 'No hay devoluciones', 'Se registran desde la ficha del cliente, junto a su saldo a favor.'), er=m_err('No se pudieron leer las devoluciones.', 'El saldo a favor no se muestra hasta leerlas.'), sk=m_sk())
acc_md = T('''<div class="cacc" style="display:{{accF}}"><button class="btn p"><i:devolver:15>Devolver saldo a favor</button></div>
<div class="cacc" style="display:{{p.form.v}}"><button class="btn p"><i:devolver:15>Devolver Q 350.00</button></div>
<div class="cacc" style="display:{{p.conf.v}}"><button class="btn o">Atrás</button><button class="btn p"><i:check:15>Sí, devolver</button></div>''')
isla_md = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Devueltos Q 350.00 · TRX-77812</span>', '', 'm'))
MT_DV = {'ficha': ('Comercial Ixchel', 'Pagos · Redes del Valle'), 'form': ('Devolver saldo a favor', 'Comercial Ixchel'), 'conf': ('¿Devolver Q 350.00?', 'Comercial Ixchel'),
         'hecho': ('Comercial Ixchel', 'Pagos · Redes del Valle'), 'lista': ('Devoluciones de saldo', 'Facturación · Pagos'), 'vacio': ('Devoluciones de saldo', 'Facturación · Pagos'),
         'error': ('Devoluciones de saldo', 'Facturación · Pagos'), 'cargando': ('Devoluciones de saldo', 'Facturación · Pagos')}
LOG_MD = (EXTRA + " const p = st.p || 'ficha'; const mt = " + JS(MT_DV) + "[p]; out.mt = mt[0]; out.ms = mt[1];"
          " if (p === 'hecho') { out.p.ficha.v = 'flex'; } out.accF = (p === 'ficha' && (st.pm || 'todo') !== 'lectura') ? 'flex' : 'none';")
tablero_b('ContaB5DevolverMovil.dc.html', 'B5 · Devolver saldo a favor en el teléfono: la ficha con el saldo a favor, el formulario a pantalla completa, confirmar, isla y la lista de devoluciones (estado {"p":"ficha|form|conf|hecho|lista|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), md_ficha + md_form + md_conf + md_lista + md_est, acc_md, 'cli', isla_md),
          tlogic({'p': (['ficha', 'form', 'conf', 'hecho', 'lista', 'vacio', 'error', 'cargando'], 'ficha'), 'pm': PM_IDS}, None, LOG_MD), movil=True)


# =====================================================================================
# B6 · CARTERA A UNA FECHA (Finanzas › Cartera › Antigüedad)
# =====================================================================================
NAR = ['#FED7AA', '#FDBA74', '#FB923C', '#EA580C', '#9A3412']   # antigüedad en naranjas (gráficas aprobadas 11 dic)
TRAMOS = ['Por vencer', '1–30 días', '31–60', '61–90', 'Más de 90']
CAR_HOY = [('Hotel Las Palmas', 'C-000877 · MK Sur', ['1,350.00', '450.00', '', '', ''], '', '1,800.00'),
           ('Ferretería El Clavo', 'C-001102 · MK Norte', ['', '900.00', '900.00', '', ''], '', '1,800.00'),
           ('Juan Pérez', 'C-000220 · MK Antigua', ['', '', '250.00', '250.00', '750.00'], '', '1,250.00'),
           ('Municipalidad de San Lucas', 'C-000501 · MK Centro', ['2,400.00', '', '', '', ''], '', '2,400.00'),
           ('Rosa Méndez', 'C-000412 · MK Centro', ['250.00', '', '', '', ''], '', '250.00'),
           ('Marta Gómez', 'C-000301 · MK Centro', ['', '250.00', '', '', ''], '', '250.00')]
CAR_FEC = [('Hotel Las Palmas', 'C-000877 · MK Sur', ['900.00', '450.00', '', '', ''], '', '1,350.00'),
           ('Ferretería El Clavo', 'C-001102 · MK Norte', ['', '900.00', '', '', ''], '300.00', '1,200.00'),
           ('Juan Pérez', 'C-000220 · MK Antigua', ['', '250.00', '250.00', '', '500.00'], '', '1,000.00'),
           ('Municipalidad de San Lucas', 'C-000501 · MK Centro', ['2,400.00', '', '', '', ''], '', '2,400.00'),
           ('Comercial Ixchel', 'C-000233 · MK Norte', ['', '', '', '', ''], '180.00', '180.00'),
           ('Rosa Méndez', 'C-000412 · MK Centro', ['250.00', '', '', '', ''], '', '250.00')]
TOT_HOY = (['4,000.00', '1,600.00', '1,150.00', '250.00', '750.00'], '—', '7,750.00')
TOT_FEC = (['3,550.00', '1,600.00', '250.00', '', '500.00'], '480.00', '6,380.00')
CC = '28px minmax(0,1.6fr) repeat(5,minmax(0,.8fr)) minmax(0,.85fr) minmax(0,.9fr)'
CCH = '28px minmax(0,1.6fr) repeat(5,minmax(0,.8fr)) minmax(0,.9fr)'


def filas_car(datos, tot, sinf):
    cc = CC if sinf else CCH
    h = ''
    for i, (n, s_, tr, sf, t) in enumerate(datos):
        h += T('<div class="lr <<on>>" style="grid-template-columns:<<c>>"><span style="display:{{pmF}}"><<ck>></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<s>></span></div><<tr>><<sfc>><b class="num r"><<t>></b></div>',
               on='', c=cc, sfc=(f'<span class="num r">{sf or "—"}</span>' if sinf else ''), ck=ck(i == 0), n=n, s=s_, tr=''.join(f'<span class="num r" style="color:{"#94A3B8" if not v else "inherit"}">{v or "—"}</span>' for v in tr),
               t=t)
    h += T('<div class="lr tot" style="grid-template-columns:<<c>>"><span></span><b>Total · 6 clientes</b><<tr>><<sf>><b class="num r">Q <<t>></b></div>', c=cc,
           tr=''.join(f'<b class="num r">{v or "—"}</b>' for v in tot[0]), sf=(f'<b class="num r">{tot[1]}</b>' if sinf else ''), t=tot[2])
    return h


CAB_CAR = ['', 'Cliente'] + [f'<span class="r" style="display:block">{x}</span>' for x in TRAMOS] + ['<span class="r" style="display:block">Sin factura<span class="dq" title="Saldo que ninguna factura explica: saldos iniciales y ajustes del libro. Suma en el total, pero no tiene antigüedad.">?</span></span>', '<span class="r" style="display:block">Total</span>']


def barra_car(pcts, montos):
    seg_ = ''.join(f'<i style="background:{NAR[k]};flex:{p}"></i>' for k, p in enumerate(pcts) if p)
    ley = ''.join(T('<span><i style="background:<<c>>"></i><<n>> <b class="num" style="color:#0F172A">Q <<m>></b></span>', c=NAR[k], n=TRAMOS[k], m=montos[k] or '0.00') for k in range(5))
    return T('<div style="padding:0 18px 12px;display:flex;flex-direction:column;gap:8px"><div style="display:flex;gap:2px;height:12px;border-radius:999px;overflow:hidden"><<s>></div><div class="leyb"><<l>></div></div>', s=seg_, l=ley)


ok_hoy = barra_car([40, 16, 12, 3, 8], TOT_HOY[0])
ok_fec = barra_car([45, 20, 3, 0, 6], TOT_FEC[0])
lista_car_h = bloque_lista(CCH, CAB_CAR[:7] + CAB_CAR[8:], filas_car(CAR_HOY, TOT_HOY, False), vacio('check', 'Nadie debía nada ese día', 'No había facturas vencidas ni por vencer al corte elegido.'),
                           'No se pudo leer la cartera.', 'No se muestra ningún total hasta leerla.', 7, ok_hoy)
lista_car_f = bloque_lista(CC, CAB_CAR, filas_car(CAR_FEC, TOT_FEC, True), vacio('check', 'Nadie debía nada ese día', 'No había facturas vencidas ni por vencer al 30 nov 2026.'),
                           'No se pudo leer la cartera al 30 nov.', 'No se muestra ningún total hasta leerla.', 7, ok_fec)
fecha_ctl = T('''<span class="selp" style="display:{{c.hoy.v}}"><i:cal:15>Al día: hoy, 14 dic 2026<i:ab:13></span><span class="selp" style="display:{{c.fecha.v}};border-color:#4F46E5;color:#3730A3"><i:cal:15>Al día: 30 nov 2026<i:ab:13></span>''')
pop_fecha = T('''<div class="mnu" style="display:{{c.elegir.v}};left:131px;top:274px;width:300px;padding:10px;gap:4px">
 <div class="gt" style="padding:2px 6px 6px">Ver la cartera al día</div>
 <div class="mi"><i:cal:16><div>Hoy<small>Lo que deben ahora</small></div></div>
 <div class="mi" style="background:#EEF2FF"><i:cal:16><div>Fin del mes pasado<small>30 nov 2026 · para el cierre</small></div></div>
 <div class="mi"><i:cal:16><div>Fin del año pasado<small>31 dic 2025</small></div></div>
 <hr><div class="mi"><i:edit:16><div>Otra fecha…<small>Cualquier día anterior a hoy</small></div></div>
</div>''')
aviso_fec = T('<div style="display:{{fAv}};padding:0 18px 12px;flex:0 0 auto"><<a>></div>', a=alerta('cy', 'libro', 'Cartera al 30 nov 2026: lo que se debía ese día, según el libro.',
              'Los pagos y facturas de después no cuentan. «Sin factura» es saldo que ninguna factura explica (saldos iniciales o ajustes).'))
card_car = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn o sm"><i:desc:14>Exportar Excel o PDF</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><<fc>><span class="selp"><i:personas:15>Por cliente<i:ab:13></span><div class="busca" style="width:240px;height:36px"><i:bus:15>Cliente o código…</div><span style="flex:1"></span>
  <span style="display:{{fHoy}}"><<f1>></span><span style="display:{{fAv}}"><<f2>></span></div>
 <<av>>
 <div style="display:{{c.hoy.v}};flex-direction:column;flex:1;min-height:0"><<lh>></div>
 <div style="display:{{fFec}};flex-direction:column;flex:1;min-height:0"><<lf>></div>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>La antigüedad se cuenta desde el vencimiento de cada factura hasta el día elegido. El total cuadra con «Clientes» (1.1.03) del libro a esa fecha.</div>
</section>''', tb=tabs([('reloj', 'Antigüedad'), ('tel', 'Gestiones de cobro'), ('x', 'Castigos'), ('calc', 'Estimación')], 0), fc=fecha_ctl,
               f1=chip('ne', 'fac', 'Sale de las facturas de hoy'), f2=chip('cy', 'libro', 'Sale del libro al 30 nov'), av=aviso_fec, lh=lista_car_h, lf=lista_car_f)
isla_car = T('<div style="display:{{selI}}"><<i>></div>', i=idn(T('<span><b>1 cliente</b> elegido · Q <<t>></span><span class="bt">Registrar gestión</span><span class="bt o">Castigar…</span><span class="bt o" aria-label="Quitar selección"><i:cerrar:14></span>', t='1,800.00'), ISLA_ST))
nota_car = notas(pila([('Día de la cartera', 'c', [('hoy', 'Hoy'), ('elegir', 'Elegir el día'), ('fecha', '30 nov (libro)')]), ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
                 + preg('la opción «saldo de hoy con antigüedad al corte»', 'La API también puede dar el saldo de hoy visto con la antigüedad del día elegido (lo de antes). ¿Se ofrece en pantalla?',
                        'no ponerla en pantalla: confunde dos fechas en un mismo número. Al elegir un día pasado se ve siempre lo que se debía ese día. La columna «Sin factura» solo aparece con un día pasado.', 'left:130px;bottom:28px;width:440px'))
LOG_CAR = (EXTRA + " const c = st.c || 'hoy'; const fec = c === 'fecha'; out.fFec = fec ? 'flex' : 'none'; out.fAv = fec ? 'block' : 'none'; out.fHoy = fec ? 'none' : 'inline';"
           " if (c === 'elegir') { out.c.hoy.v = 'flex'; } out.selI = ((st.e || 'ok') === 'ok' && (st.pm || 'todo') !== 'lectura' && c === 'hoy') ? 'block' : 'none';")
tablero_b('ContaB6Cartera.dc.html', 'B6 · Cartera a una fecha: Finanzas › Cartera › Antigüedad con «Al día» (hoy, fin del mes pasado, otra fecha); con un día pasado sale del libro, avisa y suma la columna «Sin factura»; gráfica en naranjas, total que cuadra con el libro, vacío, error, cargando y solo lectura',
          shell2('fin', ['Finanzas', 'Cartera'], head('Cartera', 'Redes del Valle · lo que deben los clientes y desde cuándo', SEL_EMP + TEMA_HINT, 'Ayuda: cartera a una fecha') + card_car, pop_fecha + isla_car + nota_car),
          tlogic({'c': (['hoy', 'elegir', 'fecha'], 'hoy'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_CAR))

# --- teléfono
mc_lista = T('''<div style="display:{{mcL}};flex-direction:column;gap:10px">
 <<fc>>
 <div style="display:{{p.fecha.v}}"><<av>></div>
 <div class="kpi2" style="flex:0 0 auto"><span>Total que deben</span><b>{{mcT}}</b><span>{{mcS}}</span></div>
 <div style="display:flex;gap:2px;height:12px;border-radius:999px;overflow:hidden;flex:0 0 auto"><i style="background:#FED7AA;flex:45"></i><i style="background:#FDBA74;flex:20"></i><i style="background:#FB923C;flex:5"></i><i style="background:#9A3412;flex:8"></i></div>
 <div class="mcd"><<f>></div>
</div>''', fc=T('<span class="selp" style="justify-content:center"><i:cal:15>{{mcF}}<i:ab:13></span>'),
             av=alerta('cy', 'libro', 'Lo que se debía el 30 nov.', 'Sale del libro. Los pagos de después no cuentan.'),
             f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<n>></b><b class="num">Q <<t>></b></div><span class="m2"><<d>></span></div>', n=n, t=t,
                         d=' · '.join([f'{TRAMOS[k]}: Q {v}' for k, v in enumerate(tr) if v] + ([f'Sin factura: Q {sf}'] if sf else []))) for n, s_, tr, sf, t in CAR_FEC[:5]))
mc_elegir = T('''<div style="display:{{p.elegir.v}};flex-direction:column;gap:10px"><div class="mcd"><<o>></div><div class="m2" style="padding:0 4px">Con un día pasado, la cartera sale del libro: lo que se debía ese día.</div></div>''',
              o=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><span class="rd2 <<on>>"></span><div style="flex:1"><b style="font-size:14px"><<t>></b><div class="m2"><<s>></div></div></div>', on='on' if i == 1 else '', t=t, s=s_)
                        for i, (t, s_) in enumerate([('Hoy', '14 dic 2026'), ('Fin del mes pasado', '30 nov 2026'), ('Fin del año pasado', '31 dic 2025'), ('Otra fecha…', 'Cualquier día antes de hoy')])))
mc_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div><div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div><div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
           v=vacio('check', 'Nadie debía nada ese día', 'No había facturas pendientes al corte elegido.'), er=m_err('No se pudo leer la cartera.', 'No se muestra ningún total hasta leerla.'), sk=m_sk())
acc_mc = T('<div class="cacc" style="display:{{p.elegir.v}}"><button class="btn p"><i:check:15>Ver al 30 nov</button></div>')
LOG_MC = (EXTRA + " const p = st.p || 'hoy'; out.mcL = (p === 'hoy' || p === 'fecha') ? 'flex' : 'none'; const f = p === 'fecha';"
          " out.mcF = f ? 'Al día: 30 nov 2026' : 'Al día: hoy, 14 dic 2026'; out.mcT = f ? 'Q 6,380.00' : 'Q 7,750.00'; out.mcS = f ? '6 clientes · incluye Q 480.00 sin factura' : '6 clientes · Q 3,750.00 vencido';"
          " out.mt = p === 'elegir' ? 'Ver la cartera al día' : 'Cartera';")
tablero_b('ContaB6CarteraMovil.dc.html', 'B6 · Cartera a una fecha en el teléfono: el día arriba, total, barra de antigüedad y clientes; hoja para elegir el día (estado {"p":"hoy|elegir|fecha|vacio|error|cargando"})',
          mfr(cab_m('{{mt}}', 'Finanzas · Redes del Valle'), mc_lista + mc_elegir + mc_est, acc_mc, 'mas'), tlogic({'p': (['hoy', 'elegir', 'fecha', 'vacio', 'error', 'cargando'], 'hoy'), 'pm': PM_IDS}, None, LOG_MC), movil=True)


# =====================================================================================
# B7 · SUBCUENTAS DE GASTO E INGRESO (Finanzas › Libro contable › Plan de cuentas)
# =====================================================================================
DEL_PLAN = ('ne', 'candado', 'Del plan')
DE_EMP = ('cy', 'edif', 'De Redes del Valle')
ACT = ('ok', 'check', 'Activa')
INA = ('ne', 'pausa', 'Inactiva')
CUENTAS = [
    ('g', '5.2', 'Gastos de operación', 'Gastos', '', '', ''),
    ('c', '5.2.01', 'Sueldos y salarios', DEL_PLAN, ACT, 'Q 96,400.00', 'Deducible'),
    ('c', '5.2.02', 'Energía eléctrica', DEL_PLAN, ACT, 'Q 14,280.00', 'Deducible'),
    ('c', '5.2.14', 'Alquiler de torres', DE_EMP, ACT, 'Q 33,000.00', 'Deducible'),
    ('c', '5.2.15', 'Combustible de cuadrillas', DE_EMP, ACT, 'Q 8,915.50', 'Deducible'),
    ('i', '5.2.16', 'Publicidad en radio', DE_EMP, INA, 'Q 0.00', 'Publicidad'),
    ('g', '4.1', 'Ingresos por servicios', 'Ingresos', '', '', ''),
    ('c', '4.1.01', 'Internet residencial', DEL_PLAN, ACT, 'Q 612,300.00', ''),
    ('c', '4.1.05', 'Venta de equipos', DE_EMP, ACT, 'Q 18,750.00', ''),
]
CK_ = '120px minmax(0,1.6fr) minmax(0,1fr) 120px minmax(0,.9fr) 130px 34px'


def filas_cta():
    h = ''
    for k, cod, nom, origen, est, saldo, cat in CUENTAS:
        if k == 'g':
            h += T('<div class="grupo" style="grid-template-columns:<<c>>"><b class="mnum"><<cod>></b><b><<n>> <span class="m2" style="font-weight:500">· <<o>> · grupo</span></b><span></span><span></span><span></span><span></span><button class="lnk" style="display:{{pmB}};justify-self:end" title="Nueva subcuenta en <<cod>>"><i:mas1:14></button></div>',
                   c=CK_, cod=cod, n=nom, o=origen)
            continue
        mine = origen == DE_EMP
        h += T('<div class="lr <<an>> <<on>>" style="grid-template-columns:<<c>>"><span class="mnum" style="padding-left:14px"><<cod>></span><b class="el <<tc>>"><<n>></b><div><<o>></div><div><<e>></div><span class="m2"><<cat>></span><b class="num r <<tc>>"><<s>></b><<mas>></div>',
               an='anu' if k == 'i' else '', on='on' if cod == '5.2.15' else '', c=CK_, cod=cod, n=nom, tc='tach' if False else '', o=chip(*origen), e=chip(*est), cat=cat or '—', s=saldo,
               mas=(T('<span style="display:{{pmF}}"><<m>></span>', m=MAS) if mine else '<span></span>'))
    return h


lista_cta = bloque_lista(CK_, ['Código', 'Cuenta', 'Quién la creó', 'Estado', 'Para el ISR', '<span class="r" style="display:block">Saldo del año</span>', ''], filas_cta(),
                         vacio('arbol', 'Aún no hay subcuentas de Redes del Valle', 'Las cuentas del plan no se pueden cambiar. Si necesitas separar un gasto o un ingreso (alquiler de torres, combustible…), crea una subcuenta aquí.',
                               '<button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Nueva subcuenta</button>'),
                         'No se pudo leer el plan de cuentas.', 'No se muestra ningún saldo hasta leerlo.', 8)
card_cta = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Nueva subcuenta</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><<s1>><<s2>><div class="busca" style="width:260px;height:36px"><i:bus:15>Código o nombre…</div><span style="flex:1"></span><span class="m2">Solo se crean subcuentas de gasto o de ingreso. Las del plan no cambian.</span></div>
 <<lec>>
 <<l>>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Una cuenta nunca se borra. Se desactiva cuando su saldo del año es cero (después del cierre del ejercicio) y sigue en los reportes con su historial.</div>
</section>''', tb=tabs([('lista', 'Diario'), ('libro', 'Mayor'), ('user', 'Auxiliar de cliente'), ('arbol', 'Plan de cuentas'), ('check', 'Por aprobar', 3)], 3),
               s1=sgmf(0, ['Gastos e ingresos', 'Todo el plan']), s2=sgmf(0, ['Activas', 'Inactivas', 'Todas']), l=lista_cta,
               lec=lectura('Crear, desactivar o reactivar subcuentas necesita los permisos del libro («Crear cuenta», «Desactivar cuenta», «Reactivar cuenta»).'))
menu_cta = menu_fila('menu', 'right:46px;top:572px', [('', 'libro', 'Ver sus movimientos', 'Mayor de 5.2.15 en 2026'), '-',
                                                      ('off', 'bloq', 'Desactivar', 'Tiene Q 8,915.50 este año. Se desactiva después del cierre del ejercicio, cuando su saldo vuelve a cero.')])
menu_cta2 = menu_fila('menu2', 'right:46px;top:626px', [('', 'libro', 'Ver sus movimientos', 'Mayor de 5.2.16 en 2026'), '-', ('', 'check', 'Volver a activar', 'Vuelve a recibir asientos')])
form_cta = T('''<<g>><<n>><<c>>
<div class="pn" style="flex-direction:row;align-items:center;gap:10px"><i:info:15><span style="font-size:12.5px">Se crea como <b class="mnum">5.2.17</b> (el siguiente número libre del grupo) y solo la ve Redes del Valle.</span></div>''',
             g=campo2('Grupo donde va', '5.2 · Gastos de operación', True, 'Solo grupos de gastos o de ingresos.', 'arbol', cls='sel'),
             n=campo2('Nombre', 'Mantenimiento de torres', True, 'Como lo vas a buscar después. Mínimo 3 letras.'),
             c=campo2('Cómo cuenta para el ISR', 'Deducible', True, 'Solo en gastos. Si dudas, pregúntale al contador.', cls='sel'))
form_cta_e = T('<<al>><<g>><<n>>', al=alerta('er', 'x', 'No se creó.', 'Corrige lo marcado.'), g=campo2('Grupo donde va', '5.2 · Gastos de operación', True, '', 'arbol', cls='sel'),
               n=campo2('Nombre', 'Alquiler de torres', True, err='Ya hay una cuenta con ese nombre en 5.2 (5.2.14).'))
m_crear = modal('m', 'crear', 'nf', 'arbol', 'Nueva subcuenta', form_cta, '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Crear subcuenta</button>', 500)
m_crear_e = modal('m', 'crear_err', 'nf', 'arbol', 'Nueva subcuenta', form_cta_e, '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Crear subcuenta</button>', 500)
m_desact = modal('m', 'desact', 'wa', 'pausa', '¿Desactivar 5.2.16 Publicidad en radio?',
                 res2([('Saldo del año', 'Q 0.00'), ('Movimientos', '14 · el último el 30 jun'), ('Para el ISR', 'Publicidad')])
                 + '<div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Ya no recibe asientos nuevos ni aparece al registrar gastos. Sigue en el plan y en los reportes con su historial. La puedes volver a activar.</span></div>'
                 + campo2('Motivo (opcional)', '~Por qué la desactivas', False, 'Queda en la bitácora.'),
                 '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:pausa:15>Desactivar</button>')
v_cta, lv_cta = velo('m', ['crear', 'crear_err', 'desact'])
isla_cta = (T('<div style="display:{{m.reac.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span><b>5.2.16 Publicidad en radio</b> está activa otra vez</span><span class="bt o"><i:deshacer:14>Deshacer</span>'), ISLA_ST))
            + T('<div style="display:{{m.conf.v}}"><<i>></div>', i=idn(T('<span class="er"><i:alerta:16></span><span>No se guardó: otra persona cambió esta cuenta hace un momento.</span><span class="bt p"><i:refresh:14>Volver a cargar</span>'), ISLA_ST))
            + T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Subcuenta <b>5.2.17 Mantenimiento de torres</b> creada</span><span class="bt o">Ver en el plan</span>'), ISLA_ST)))
nota_cta = notas(pila([('Estados del tablero', 'm', [('no', 'Plan'), ('crear', 'Nueva subcuenta'), ('crear_err', 'Nombre repetido'), ('hecho', 'Creada (isla)'), ('menu', 'Menú (con saldo)'),
                                                     ('menu2', 'Menú (inactiva)'), ('desact', 'Desactivar'), ('reac', 'Reactivada (isla)'), ('conf', 'Conflicto (isla)')]), ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
                 + preg('«Cómo cuenta para el ISR» en gastos', 'La API la deja opcional. Sin ella, el gasto no se clasifica para la declaración anual.',
                        'pedirla siempre en las subcuentas de gasto, con «Deducible» ya elegido, y que el contador revise las que no lo sean.', 'left:130px;bottom:28px;width:430px'))
tablero_b('ContaB7Cuentas.dc.html', 'B7 · Subcuentas de gasto e ingreso: Libro contable › Plan de cuentas con las del plan (candado) y las de la empresa; nueva subcuenta (3 campos, código automático), nombre repetido, desactivar (sin saldo, motivo opcional) o no (con saldo), reactivar con «Deshacer», conflicto de versión, vacío, error, cargando y solo lectura',
          shell2('fin', ['Finanzas', 'Libro contable', 'Plan de cuentas'], head('Libro contable', 'Redes del Valle, S.A. · noviembre abierto', SEL_EMP + TEMA_HINT, 'Ayuda: plan de cuentas') + card_cta,
                 menu_cta + menu_cta2 + v_cta + m_crear + m_crear_e + m_desact + isla_cta + nota_cta),
          tlogic({'m': (['no', 'crear', 'crear_err', 'hecho', 'menu', 'menu2', 'desact', 'reac', 'conf'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, EXTRA + lv_cta))

# --- teléfono
mk_lista = T('''<div style="display:{{mkL}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Gastos e ingresos</button><button class="ts" style="flex:1;justify-content:center">Inactivas</button></div>
 <div style="display:{{pmL}}"><<lec>></div>
 <<g>>
</div>''', lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Crear o desactivar subcuentas necesita los permisos del libro.'),
             g=''.join(T('<div class="gt" style="padding:4px 2px 0"><<t>></div><div class="mcd"><<f>></div>', t=t, f=''.join(
                 T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><span class="mnum m2"><<cod>></span><b style="flex:1" class="el"><<n>></b><b class="num"><<s>></b></div><div style="display:flex;gap:6px;flex-wrap:wrap"><<o>><<e>></div></div>',
                   cod=cod, n=nom, s=saldo, o=chip(*o), e=chip(*e)) for k, cod, nom, o, e, saldo, cat in CUENTAS[a:b] if k != 'g'))
                       for t, a, b in [('5.2 · Gastos de operación', 1, 6), ('4.1 · Ingresos por servicios', 7, 9)]))
mk_crear = T('<div style="display:{{p.crear.v}};flex-direction:column;gap:12px"><<f>></div>', f=form_cta)
mk_desact = T('<div style="display:{{p.desact.v}};flex-direction:column;gap:12px"><<r>><div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Ya no recibe asientos nuevos. Sigue en el plan y en los reportes. La puedes volver a activar.</span></div><<mo>></div>',
              r=res2([('Cuenta', '5.2.16 Publicidad en radio'), ('Saldo del año', 'Q 0.00'), ('Movimientos', '14')]), mo=campo2('Motivo (opcional)', '~Por qué la desactivas', False))
mk_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div><div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div><div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
           v=vacio('arbol', 'Aún no hay subcuentas propias', 'Si necesitas separar un gasto o un ingreso, crea una subcuenta.'), er=m_err('No se pudo leer el plan de cuentas.', 'No se muestra ningún saldo hasta leerlo.'), sk=m_sk(6))
acc_mk = T('''<div class="cacc" style="display:{{accL}}"><button class="btn p"><i:mas1:15>Nueva subcuenta</button></div>
<div class="cacc" style="display:{{p.crear.v}}"><button class="btn p"><i:mas1:15>Crear subcuenta</button></div>
<div class="cacc" style="display:{{p.desact.v}}"><button class="btn o">Cancelar</button><button class="btn p"><i:pausa:15>Desactivar</button></div>''')
isla_mk = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Creada 5.2.17 Mantenimiento de torres</span>', '', 'm'))
LOG_MK = (EXTRA + " const p = st.p || 'lista'; out.mkL = (p === 'lista' || p === 'hecho') ? 'flex' : 'none'; out.accL = (p === 'lista' && (st.pm || 'todo') !== 'lectura') ? 'flex' : 'none';"
          " out.mt = {crear: 'Nueva subcuenta', desact: '¿Desactivar la cuenta?'}[p] || 'Plan de cuentas';")
tablero_b('ContaB7CuentasMovil.dc.html', 'B7 · Subcuentas en el teléfono: plan por grupo con las de la empresa, nueva subcuenta a pantalla completa, desactivar con resumen e isla (estado {"p":"lista|crear|hecho|desact|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', 'Libro contable · Redes del Valle'), mk_lista + mk_crear + mk_desact + mk_est, acc_mk, 'mas', isla_mk),
          tlogic({'p': (['lista', 'crear', 'hecho', 'desact', 'vacio', 'error', 'cargando'], 'lista'), 'pm': PM_IDS}, None, LOG_MK), movil=True)


# =====================================================================================
# B8 · ANTICIPOS A PROVEEDORES (Finanzas › Compras › Pagos a proveedores › Anticipos)
# =====================================================================================
ANTS = [('v', '10 dic', 'Tigo Business', 'Tránsito de internet', 'Cuenta BI · 000-123456-7', 'TRX-99812', 'Q 24,000.00', 'Q 16,000.00', 'Q 8,000.00', ('cy', 'reloj', 'Por aplicar')),
        ('v', '2 dic', 'Postes de Guatemala', 'Alquiler de postes', 'Banrural · cheque', '1042', 'Q 6,500.00', '—', 'Q 6,500.00', ('cy', 'reloj', 'Por aplicar')),
        ('v', '15 nov', 'Fibras y Cables, S.A.', 'Bobinas de fibra', 'Cuenta BI · 000-123456-7', 'TRX-90110', 'Q 10,000.00', 'Q 10,000.00', '—', ('ok', 'check', 'Aplicado')),
        ('a', '3 nov', 'Energuate', 'Depósito de garantía', 'Banrural · cheque', '1031', 'Q 1,200.00', '—', '—', ('ne', 'x', 'Anulado'))]
CA = '62px minmax(0,1.3fr) minmax(0,1.1fr) 104px 104px 118px 30px'
filas_an = ''.join(T('<div class="lr <<on>> <<an>>" style="grid-template-columns:<<c>>"><span><<f>></span><div style="min-width:0"><b class="el" style="display:block"><<p>></b><span class="sub2 el"><<d>></span></div><div style="min-width:0"><span class="el" style="display:block"><<o>></span><span class="sub2 mnum"><<r>></span></div><b class="num r <<tc>>"><<m>></b><b class="num r"><<s>></b><div><<e>></div><<mas>></div>',
                     on='on' if i == 0 else '', an='anu' if k == 'a' else '', c=CA, f=f, p=p_, d=d, o=o, r=r, m=m, tc='tach' if k == 'a' else '', ap=ap, s=s_, e=chip(*e), mas=MAS)
                   for i, (k, f, p_, d, o, r, m, ap, s_, e) in enumerate(ANTS))
lista_an = bloque_lista(CA, ['Fecha', 'Proveedor', 'De dónde salió', '<span class="r" style="display:block">Monto</span>', '<span class="r" style="display:block">Por aplicar</span>', 'Estado', ''], filas_an,
                        vacio('adelanto', 'No hay pagos por adelantado', 'Cuando le pagues a un proveedor antes de que llegue su factura, regístralo aquí. Al llegar la compra, se aplica el anticipo.',
                              '<button class="btn p sm" style="display:{{pmB}}"><i:adelanto:14>Pagar por adelantado</button>'),
                        'No se pudieron leer los anticipos.', 'No se muestra ningún saldo hasta leerlos.')
vista_an = T('''<aside class="sx" style="width:340px;flex:0 0 auto;border-left:1px solid #EEF0F5;display:{{okF}};flex-direction:column;min-height:0">
 <div class="ph2"><span class="ico cy" style="width:34px;height:34px;border-radius:10px"><i:adelanto:16></span><div style="flex:1;min-width:0"><b style="font-size:15px">Anticipo a Tigo Business</b><div class="m2">10 dic · TRX-99812 · Q 24,000.00</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:16></button></div>
 <div class="sc" style="flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:12px">
  <div class="nums" style="display:grid;grid-template-columns:1fr 1fr;border:1px solid #EEF0F5;border-radius:14px"><div style="padding:9px 14px"><span class="m2">Aplicado</span><b class="num" style="display:block;font-size:19px">Q 16,000.00</b></div><div style="padding:9px 14px;border-left:1px solid #EEF0F5"><span class="m2">Por aplicar</span><b class="num" style="display:block;font-size:19px;color:#0369A1">Q 8,000.00</b></div></div>
  <div class="gt">Aplicado a</div>
  <div><<a1>><<a2>></div>
  <div class="m2" style="font-size:12.5px">Deshacer una aplicación devuelve la deuda a la compra y el saldo al anticipo.</div>
 </div>
 <div class="pf" style="display:{{pmF}}"><button class="btn o sm"><i:mas:13>Más</button><span style="flex:1"></span><button class="btn p sm"><i:aplicar:13>Aplicar a compras</button></div>
</aside>''',
             a1=T('<div class="apl"><div style="display:flex;gap:8px"><b class="mnum" style="flex:1">FACT 77AC-10442</b><b class="num">Q 16,000.00</b></div><div style="display:flex;gap:8px"><span class="m2" style="flex:1">19 nov · enlace de 1 Gbps</span><button class="lnk" style="display:{{pmB}}">Deshacer</button></div></div>'),
             a2=T('<div class="apl"><div style="display:flex;gap:8px"><b class="mnum tach" style="flex:1">FACT 77AC-10390</b><b class="num tach">Q 4,000.00</b></div><span class="m2">Deshecha el 12 dic · «Se aplicó a la compra equivocada»</span></div>'))
card_an = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn o sm" style="display:{{pmB}}"><i:banco:14>Pagar a proveedor</button><button class="btn p sm" style="display:{{pmB}}"><i:adelanto:14>Pagar por adelantado</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><<flt>><div class="busca" style="width:260px;height:36px"><i:bus:15>Proveedor…</div><span style="flex:1"></span><span class="m2" style="display:{{okI}}">Por aplicar: <b class="num" style="color:#0F172A">Q 14,500.00</b> en 2 anticipos</span></div>
 <<lec>>
 <div style="display:flex;flex:1;min-height:0"><div style="flex:1;min-width:0;display:flex;flex-direction:column"><<l>></div><<vq>></div>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Un anticipo se anula solo si no está aplicado a ninguna compra. El dinero vuelve a la cuenta de donde salió con un reverso de hoy.</div>
</section>''', tb=tabs([('banco', 'Pagos', 19), ('adelanto', 'Anticipos', 2)], 1), flt=sgmf(0, ['Por aplicar', 'Vigentes', 'Anulados', 'Todos']), l=lista_an, vq=vista_an,
              lec=lectura('Registrar, aplicar o anular anticipos necesita los permisos de compras («Registrar anticipo», «Aplicar anticipo», «Anular anticipo», «Deshacer aplicación»).'))
menu_an = menu_fila('menu', 'left:560px;top:372px;width:300px', [('', 'aplicar', 'Aplicar a compras', 'Q 8,000.00 por aplicar'), ('', 'libro', 'Ver el asiento', 'BAN2-2026-000412'), '-',
                                                                ('off', 'bloq', 'Anular anticipo', 'Está aplicado a FACT 77AC-10442. Deshaz antes esa aplicación.')])
# nuevo anticipo (panel lateral)
form_na = T('''<<pr>>
<div><div class="lb">Monto<span class="req">*</span></div><div class="dest num" style="font-size:22px">Q 6,500.00</div></div>
<div><div class="lb">De dónde sale el dinero<span class="req">*</span></div><div class="opc3">
 <div class="orig on"><span class="rd"></span><div><b><i:banco:14> Cuenta bancaria</b><small>Transferencia o cheque de una cuenta propia</small></div></div>
 <div class="orig"><span class="rd"></span><div><b><i:libro:14> Banco del libro</b><small>Una cuenta de banco sin número registrado</small></div></div>
 <div class="orig off"><span class="rd"></span><div><b><i:caja:14> Caja</b><small>Apagado: el cajero no paga gastos de su caja</small></div></div>
</div></div>
<<cu>>
<div class="g2"><<ref>><<fe>></div>
<<de>>
<div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Queda como dinero a favor de Redes del Valle con Postes de Guatemala. Cuando llegue su factura, la aplicas desde aquí o desde la compra.</span></div>''',
            pr=campo2('Proveedor', 'Postes de Guatemala · NIT 4410022-8', True, '', 'bus', cls='sel'),
            cu=campo2('Cuenta bancaria', 'Banrural · 3-445-01234-5 · Depósitos Banrural', True, 'De la misma empresa que el proveedor.', 'banco', cls='sel'),
            ref=campo2('Cheque o transferencia', '1042'), fe=campo2('Fecha', '02/12/2026', False, 'Hoy o antes.', 'cal'),
            de=campo2('Descripción', 'Adelanto del alquiler de postes de enero a marzo'))
p_na = lado('m', 'nuevo', 'adelanto', 'cy', 'Pagar por adelantado', 'Redes del Valle · sale del banco hoy', form_na,
            '<span class="m2" style="flex:1">Cheque 1042 · Banrural</span><button class="btn g">Cancelar</button><button class="btn p"><i:adelanto:15>Pagar Q 6,500.00</button>', 520)
# aplicar a compras (panel lateral)
COMP = [(True, 'FACT 3B1F-88213', 'vence 20 dic · enlace de diciembre', 'Q 42,000.00', 'Q 8,000.00'), (False, 'FACT 3B1F-88402', 'vence 20 ene · enlace de enero', 'Q 42,000.00', ''),
        (False, 'FACT 3B1F-87990', 'vencida 20 nov · enlace de noviembre', 'Q 3,200.00 pendientes', '')]
form_ap = T('''<<al>>
<div class="gt">Compras de Tigo Business con saldo</div>
<div><<c>></div>
<div><div class="lb">Cuánto aplicar</div><div class="dest num" style="font-size:22px">Q 8,000.00<span style="flex:1"></span><button class="btn o sm">Todo lo posible</button></div><div class="ay">Primero a las que marcaste, en ese orden; luego a la más vieja.</div></div>
<<fe>>
<div class="res2"><span>Le queda al anticipo</span><b>Q 0.00</b><span>FACT 3B1F-88213 queda debiendo</span><b>Q 34,000.00</b></div>''',
            al=alerta('cy', 'adelanto', 'Anticipo del 10 dic: Q 8,000.00 por aplicar.', 'Se aplica como un pago a la compra, sin mover dinero.'),
            c=''.join(T('<div class="fx3"><<ck>><div style="min-width:0"><b class="mnum"><<n>></b><span class="sub2"><<s>></span></div><div style="text-align:right"><b class="num"><<m>></b><span class="sub2" style="color:#0369A1"><<a>></span></div></div>',
                        ck=ck(on), n=n, s=s_, m=m, a=(f'se aplican {a}' if a else '')) for on, n, s_, m, a in COMP),
            fe=campo2('Fecha de la aplicación', '14/12/2026', False, 'No antes del anticipo ni de la compra.', 'cal'))
p_ap = lado('m', 'aplicar', 'aplicar', 'cy', 'Aplicar a compras', 'Tigo Business · anticipo TRX-99812', form_ap,
            '<span class="m2" style="flex:1">1 compra · Q 8,000.00</span><button class="btn g">Cancelar</button><button class="btn p"><i:aplicar:15>Aplicar Q 8,000.00</button>', 520)
p_ap_v = lado('m', 'sincompras', 'aplicar', 'cy', 'Aplicar a compras', 'Postes de Guatemala · cheque 1042',
              vacio('fac', 'Postes de Guatemala no tiene compras por pagar', 'Registra primero su factura en Compras y gastos. Después vuelve aquí para aplicar el anticipo.', '<button class="btn o sm"><i:mas1:14>Registrar su compra</button>'),
              '<span style="flex:1"></span><button class="btn g">Cerrar</button>', 520)
m_anan = modal('m', 'anular', 'er', 'x', '¿Anular el anticipo a Postes de Guatemala?', res2([('Monto', 'Q 6,500.00'), ('Salió de', 'Banrural · cheque 1042'), ('Fecha', '2 dic 2026')])
               + '<div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Los Q 6,500.00 vuelven a Banrural con un reverso de hoy. El anticipo queda anulado en la lista; no se borra.</span></div>' + motivo('El proveedor nunca cobró el cheque: se emitió otro con fecha nueva.'),
               '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn rr"><i:x:15>Anular anticipo</button>')
m_desh = modal('m', 'deshacer', 'wa', 'deshacer', '¿Deshacer la aplicación a FACT 77AC-10442?', res2([('Aplicado', 'Q 16,000.00'), ('Compra', 'FACT 77AC-10442 · 19 nov'), ('Anticipo', 'Tigo Business · 10 dic')])
               + '<div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">La compra vuelve a deber Q 16,000.00 y el anticipo recupera ese saldo (quedaría con Q 24,000.00 por aplicar). En el libro queda un reverso de hoy.</span></div>' + motivo('Se aplicó a la factura equivocada: era la de enero.'),
               '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p" style="background:#B45309"><i:deshacer:15>Deshacer aplicación</button>')
v_an, lv_an = velo('m', ['nuevo', 'aplicar', 'sincompras', 'anular', 'deshacer'])
isla_an = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Anticipo aplicado · <b>Q 8,000.00</b> a FACT 3B1F-88213</span><span class="bt o">Ver la compra</span>'), ISLA_ST))
nota_an = notas(pila([('Estados del tablero', 'm', [('no', 'Anticipos'), ('menu', 'Menú (aplicado)'), ('nuevo', 'Pagar por adelantado'), ('aplicar', 'Aplicar'), ('sincompras', 'Sin compras'), ('hecho', 'Aplicado (isla)'),
                                                    ('anular', 'Anular con motivo'), ('deshacer', 'Deshacer aplicación')]), ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
                + preg('anticipo en efectivo desde la caja', 'La API deja pagar el anticipo desde el turno abierto de una caja de cobros, pero el PM ya decidió que el cajero no saca gastos de su caja (N2).',
                       'dejar «Caja» apagado (como está dibujado) y pagar los anticipos solo por banco o cuenta bancaria. Si un día hace falta en efectivo, que salga de la caja chica cuando la API lo permita.', 'left:130px;bottom:28px;width:440px'))
tablero_b('ContaB8Anticipos.dc.html', 'B8 · Anticipos a proveedores: Compras › Pagos a proveedores › Anticipos, con lo aplicado y lo que falta, vista rápida con sus aplicaciones, pagar por adelantado, aplicar a compras (o sin compras), anular con motivo (o no, si está aplicado), deshacer una aplicación, isla, vacío, error, cargando y solo lectura',
          shell2('fin', ['Finanzas', 'Compras', 'Pagos a proveedores'], head('Pagos a proveedores', 'Redes del Valle · lo que se les pagó y lo que se les adelantó', SEL_EMP + TEMA_HINT, 'Ayuda: anticipos a proveedores') + card_an,
                 menu_an + v_an + p_na + p_ap + p_ap_v + m_anan + m_desh + isla_an + nota_an),
          tlogic({'m': (['no', 'menu', 'nuevo', 'aplicar', 'sincompras', 'hecho', 'anular', 'deshacer'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, EXTRA + lv_an))

# --- teléfono
ma_lista = T('''<div style="display:{{maL}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Por aplicar</button><button class="ts" style="flex:1;justify-content:center">Todos</button></div>
 <div class="kpi2" style="flex:0 0 auto"><span><i:adelanto:14>Por aplicar</span><b>Q 14,500.00</b><span>2 anticipos</span></div>
 <div class="mcd"><<f>></div>
 <div style="display:{{pmL}}"><<lec>></div>
</div>''', f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el <<tc>>"><<p>></b><b class="num <<tc>>"><<m>></b></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<e>><span class="m2"><<f>> · por aplicar <<s>></span></div></div>',
                                   p=p_, m=m, e=chip(*e), f=f, s=s_, tc='tach' if k == 'a' else '') for k, f, p_, d, o, r, m, ap, s_, e in ANTS[:3]),
             lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Registrar o aplicar anticipos necesita los permisos de compras.'))
ma_det = T('''<div style="display:{{p.detalle.v}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:8px"><div class="kpi2"><span>Aplicado</span><b>Q 16,000.00</b></div><div class="kpi2"><span>Por aplicar</span><b style="color:#0369A1">Q 8,000.00</b></div></div>
 <div class="mcd" style="padding:4px 14px"><<k1>><<k2>><<k3>></div>
 <div class="gt" style="padding:4px 2px 0">Aplicado a</div>
 <div class="mcd"><div class="ml"><div style="display:flex;gap:8px;align-items:center"><b class="mnum" style="flex:1">FACT 77AC-10442</b><b class="num">Q 16,000.00</b></div><span class="m2">19 nov · <button class="lnk" style="display:{{pmB}}">Deshacer</button></span></div></div>
</div>''', k1=kv('Salió de', 'Cuenta BI · TRX-99812'), k2=kv('Monto', '<b class="num">Q 24,000.00</b>'), k3=kv('Fecha', '10 dic 2026'))
ma_nuevo = T('''<div style="display:{{p.nuevo.v}};flex-direction:column;gap:12px">
 <<pr>><div><div class="lb">Monto<span class="req">*</span></div><div class="dest num">Q 6,500.00</div></div>
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Cuenta bancaria</button><button class="ts" style="flex:1;justify-content:center">Banco del libro</button></div>
 <<cu>><<ref>><<fe>>
</div>''', pr=campo2('Proveedor', 'Postes de Guatemala', True, '', 'bus', cls='sel'), cu=campo2('Cuenta bancaria', 'Banrural · 3-445-01234-5', True, '', 'banco', cls='sel'),
             ref=campo2('Cheque o transferencia', '1042'), fe=campo2('Fecha', '02/12/2026', False, '', 'cal'))
ma_ap = T('''<div style="display:{{p.aplicar.v}};flex-direction:column;gap:12px">
 <<al>><div class="mcd" style="padding:0 14px"><<c>></div>
 <div><div class="lb">Cuánto aplicar</div><div class="dest num">Q 8,000.00</div></div>
 <div class="res2"><span>Le queda al anticipo</span><b>Q 0.00</b></div>
</div>''', al=alerta('cy', 'adelanto', 'Q 8,000.00 por aplicar.', 'Sin mover dinero.'),
          c=''.join(T('<div class="fx3" style="grid-template-columns:22px minmax(0,1fr) 92px"><<ck>><div style="min-width:0"><b class="mnum" style="font-size:12.5px"><<n>></b><span class="sub2"><<s>></span></div><b class="num r" style="font-size:12.5px"><<m>></b></div>', ck=ck(on), n=n, s=s_.split(' · ')[0], m=m.split(' ')[0] + ' ' + m.split(' ')[1]) for on, n, s_, m, a in COMP))
ma_anu = T('<div style="display:{{p.anular.v}};flex-direction:column;gap:12px"><<r>><div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Los Q 6,500.00 vuelven a Banrural con un reverso de hoy.</span></div><<mo>></div>',
           r=res2([('Proveedor', 'Postes de Guatemala'), ('Monto', 'Q 6,500.00'), ('Salió de', 'Banrural · cheque 1042')]), mo=motivo('El proveedor nunca cobró el cheque.'))
ma_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div><div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div><div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
           v=vacio('adelanto', 'No hay pagos por adelantado', 'Cuando le pagues a un proveedor antes de su factura, regístralo aquí.'), er=m_err('No se pudieron leer los anticipos.', 'No se muestra ningún saldo hasta leerlos.'), sk=m_sk())
acc_ma = T('''<div class="cacc" style="display:{{accL}}"><button class="btn p"><i:adelanto:15>Pagar por adelantado</button></div>
<div class="cacc" style="display:{{accD}}"><button class="btn o"><i:mas:15></button><button class="btn p"><i:aplicar:15>Aplicar a compras</button></div>
<div class="cacc" style="display:{{p.nuevo.v}}"><button class="btn p"><i:adelanto:15>Pagar Q 6,500.00</button></div>
<div class="cacc" style="display:{{p.aplicar.v}}"><button class="btn p"><i:aplicar:15>Aplicar Q 8,000.00</button></div>
<div class="cacc" style="display:{{p.anular.v}}"><button class="btn o">Cancelar</button><button class="btn rr"><i:x:15>Anular</button></div>''')
isla_ma = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Aplicados Q 8,000.00 a FACT 3B1F-88213</span>', '', 'm'))
MT_AN = {'lista': 'Anticipos a proveedores', 'hecho': 'Anticipos a proveedores', 'detalle': 'Anticipo a Tigo Business', 'nuevo': 'Pagar por adelantado', 'aplicar': 'Aplicar a compras',
         'anular': '¿Anular el anticipo?', 'vacio': 'Anticipos a proveedores', 'error': 'Anticipos a proveedores', 'cargando': 'Anticipos a proveedores'}
LOG_MA = (EXTRA + " const p = st.p || 'lista'; const lec = (st.pm || 'todo') === 'lectura'; out.mt = " + JS(MT_AN) + "[p];"
          " out.maL = (p === 'lista' || p === 'hecho') ? 'flex' : 'none'; out.accL = (p === 'lista' && !lec) ? 'flex' : 'none'; out.accD = (p === 'detalle' && !lec) ? 'flex' : 'none';")
tablero_b('ContaB8AnticiposMovil.dc.html', 'B8 · Anticipos a proveedores en el teléfono: lista por aplicar, detalle con sus aplicaciones, pagar por adelantado y aplicar a pantalla completa, anular con motivo e isla (estado {"p":"lista|detalle|nuevo|aplicar|hecho|anular|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', 'Compras · Redes del Valle'), ma_lista + ma_det + ma_nuevo + ma_ap + ma_anu + ma_est, acc_ma, 'mas', isla_ma),
          tlogic({'p': (['lista', 'detalle', 'nuevo', 'aplicar', 'hecho', 'anular', 'vacio', 'error', 'cargando'], 'lista'), 'pm': PM_IDS}, None, LOG_MA), movil=True)


# =====================================================================================
# B10 · CONSTANCIAS POR RECIBIR (Compras › Constancias de retención) y COBRAR sin la constancia
# =====================================================================================
PORREC = [('p', 'Municipalidad de San Lucas', 'C-000501', 'R-018611 · 2 nov', 'F-004401', ('wa', 'info', 'IVA'), 'Q 162.86', '42 días', True, ''),
          ('p', 'Municipalidad de San Lucas', 'C-000501', 'R-018611 · 2 nov', 'F-004401', ('wa', 'info', 'ISR'), 'Q 50.00', '42 días', True, ''),
          ('p', 'Hotel Posada del Valle', 'C-000029', 'R-018822 · 2 dic', 'F-004398', ('wa', 'info', 'IVA'), 'Q 19.29', '12 días', False, ''),
          ('p', 'Comercial Ixchel', 'C-000233', 'R-019004 · 9 dic', 'F-004502', ('wa', 'info', 'IVA'), 'Q 180.35', '5 días', False, ''),
          ('r', 'Hotel Las Palmas', 'C-000877', 'R-018390 · 18 oct', 'F-004210', ('wa', 'info', 'IVA'), 'Q 96.43', 'recibida 3 dic', False, 'CR-2026-003318'),
          ('a', 'Juan Pérez', 'C-000220', 'R-018100 · 4 oct', 'F-004150', ('wa', 'info', 'IVA'), 'Q 24.11', 'el pago se anuló', False, '')]
CR = 'minmax(0,1.5fr) minmax(0,1.1fr) 80px 76px 104px 110px minmax(0,1.2fr)'
IMP = {'IVA': ('cy', 'info', 'Retención de IVA'), 'ISR': ('ne', 'info', 'Retención de ISR')}


def fila_pr(r, sel=False, movil=False):
    k, n, cod, pago, fac, imp, m, dias, viejo, num = r
    if k == 'p':
        est = T('<button class="btn o sm" style="display:{{pmB}}"><i:constancia:13>Marcar recibida</button><span class="m2" style="display:{{pmL}}">Por recibir</span>')
        dd = T('<span class="num" style="color:<<c>>;font-weight:600"><<d>></span>', c='#B45309' if viejo else '#475569', d=dias)
    elif k == 'r':
        est = chip('ok', 'check', 'Recibida') + f'<span class="sub2 mnum">{num}</span>'
        dd = f'<span class="m2">{dias}</span>'
    else:
        est = chip('ne', 'x', 'Anulada')
        dd = f'<span class="m2">{dias}</span>'
    return T('<div class="lr <<on>> <<an>>" style="grid-template-columns:<<c>>;display:{{<<rv>>}}"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<cod>></span></div><div><span class="mnum"><<p>></span><span class="sub2 mnum">factura <<f>></span></div><div><<i>></div><<dd>><b class="num r <<tc>>"><<m>></b><span></span><div><<e>></div></div>',
             on='on' if sel else '', an='anu' if k == 'a' else '', c=CR, rv={'p': 'rp', 'r': 'rr', 'a': 'ra'}[k], n=n, cod=cod, p=pago, f=fac, i=chip(*IMP[imp[2]][:2], imp[2]), dd=dd, m=m, tc='tach' if k == 'a' else '', e=est)


filas_pr = ''.join(fila_pr(r, i == 2) for i, r in enumerate(PORREC))
kpis_pr = T('''<div class="kpis" style="display:{{okF}}"><div class="kpi2"><span><i:constancia:14>Por recibir</span><b>Q 412.50</b><span>4 constancias · IVA Q 362.50 · ISR Q 50.00</span></div>
<div class="kpi2"><span><i:alerta:14>Con más de 30 días</span><b style="color:#B45309">2</b><span>Municipalidad de San Lucas · Q 212.86</span></div>
<div class="kpi2"><span><i:check:14>Recibidas en diciembre</span><b>3</b><span>cuentan en la declaración de diciembre</span></div></div>''')
lista_pr = bloque_lista(CR, ['Cliente', 'Pago', 'Impuesto', 'Hace', '<span class="r" style="display:block">Monto</span>', '', ''], filas_pr,
                        vacio('constancia', 'No hay constancias por recibir', 'Cuando un cliente que retiene paga sin traer su constancia, la factura queda pagada y la constancia espera aquí.'),
                        'No se pudieron leer las constancias por recibir.', 'No se muestra ningún total hasta leerlas.', 6, kpis_pr)
card_pr = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn o sm"><i:desc:14>Exportar</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><<flt>><<f2>><div class="busca" style="width:240px;height:36px"><i:bus:15>Cliente…</div></div>
 <div style="padding:0 18px 12px;flex:0 0 auto;display:{{okB}}"><<al>></div>
 <<lec>>
 <<l>>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>La factura ya está pagada completa. Si el pago se anula, la constancia por recibir se anula con él.</div>
</section>''', tb=tabs([('constancia', 'Recibidas y emitidas'), ('reloj', 'Por recibir', 4, 'rj')], 1), flt=sgmi('f', [('rec', 'Por recibir'), ('ok', 'Recibidas'), ('anu', 'Anuladas'), ('tod', 'Todas')]),
              f2=sgmf(0, ['IVA e ISR', 'IVA', 'ISR']), l=lista_pr,
              al=alerta('wa', 'alerta', 'Mientras no llegue la constancia, esa retención no se usa en la declaración.', 'Cuenta en el mes en que la marcas recibida. Al cerrar el mes, Argos avisa cuántas faltan.'),
              lec=lectura('Marcar una constancia recibida necesita el permiso «Marcar constancia recibida».'))
res_pr = res2([('Cliente', 'Hotel Posada del Valle'), ('Retención', 'IVA · Q 19.29'), ('Pago', 'R-018822 del 2 dic · factura F-004398')])
m_marcar = modal('m', 'marcar', 'ok', 'constancia', '¿Marcar recibida la constancia de Hotel Posada del Valle?',
                 res_pr + '<div class="g2">' + campo2('Número de constancia', 'CR-2026-004512', True) + campo2('Fecha de la constancia', '12/12/2026', False, 'Hoy si la dejas vacía.', 'cal') + '</div>'
                 + '<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">El monto es el que se retuvo en el pago (Q 19.29). Cuenta en la declaración de <b>diciembre</b>, el mes en que la recibes.</span></div>',
                 '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Marcar recibida</button>', 540)
m_marcar_e = modal('m', 'marcar_err', 'ok', 'constancia', '¿Marcar recibida la constancia de Hotel Posada del Valle?',
                   alerta('er', 'x', 'No se guardó.', 'Corrige el número y vuelve a intentar.') + res_pr + '<div class="g2">'
                   + campo2('Número de constancia', 'CR-2026-003318', True, err='Ese número ya está registrado (Hotel Las Palmas, 3 dic).') + campo2('Fecha de la constancia', '12/12/2026', False, '', 'cal') + '</div>',
                   '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Marcar recibida</button>', 540)
v_pr, lv_pr = velo('m', ['marcar', 'marcar_err'])
isla_pr = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Constancia <b>CR-2026-004512</b> recibida · cuenta en la declaración de diciembre</span><span class="bt o">Ver recibidas</span>'), ISLA_ST))
nota_pr = notas(pila([('Estados del tablero', 'm', [('no', 'Por recibir'), ('marcar', 'Marcar recibida'), ('marcar_err', 'Número repetido'), ('hecho', 'Recibida (isla)')]), ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
                + preg('constancias que nunca llegan', 'La API no tiene una salida para una constancia que el cliente nunca entrega (hoy solo se anula si se anula el pago).',
                       'avisar en Inicio de contabilidad cuando pase de 30 días (en ámbar, como aquí) y decidir con el contador qué hacer después de 60 días (◆ API nueva: pasarla a gasto con motivo).', 'left:130px;bottom:28px;width:440px'))
LOG_PR = EXTRA + lv_pr + " const f = st.f || 'rec'; out.rp = (f === 'rec' || f === 'tod') ? 'grid' : 'none'; out.rr = (f === 'ok' || f === 'tod') ? 'grid' : 'none'; out.ra = (f === 'anu' || f === 'tod') ? 'grid' : 'none';"
tablero_b('ContaB10Constancias.dc.html', 'B10 · Constancias por recibir: Compras › Constancias de retención › «Por recibir», con filtros por estado e impuesto, días en ámbar desde 30, marcar recibida (número y fecha) y su 409, isla, vacío, error, cargando y solo lectura',
          shell2('fin', ['Finanzas', 'Compras', 'Constancias de retención'], head('Constancias de retención', 'Redes del Valle · las que te dan tus clientes y las que das a proveedores', SEL_EMP + TEMA_HINT, 'Ayuda: constancias por recibir') + card_pr,
                 v_pr + m_marcar + m_marcar_e + isla_pr + nota_pr),
          tlogic({'m': (['no', 'marcar', 'marcar_err', 'hecho'], 'no'), 'e': E_IDS, 'pm': PM_IDS, 'f': (['rec', 'ok', 'anu', 'tod'], 'rec')}, None, LOG_PR))

# --- Cobrar a un cliente que retiene, sin la constancia
FACS_C = [(True, 'Mensualidad diciembre 2026', 'F-004512 · S-000029 · vence 5 dic', 'Q 450.00')]
cob_izq = T('''<section class="isla pan" style="flex:1.2">
 <div class="ph2"><b style="font-size:15px;flex:1">Qué va a pagar</b><<ch>></div>
 <div class="sc" style="flex:1;padding:0 18px"><<f>>
  <div class="gt" style="padding:16px 0 8px">Retenciones de este cliente</div>
  <div class="res2"><span>Total de la factura</span><b>Q 450.00</b><span>Retiene IVA (agente retenedor)</span><b>− Q 19.29</b><span style="color:#0F172A;font-weight:600">Lo que debe llegar en dinero</span><b style="font-size:16px">Q 430.71</b></div>
 </div>
 <div class="pf m2"><i:info:14>La retención la paga el cliente a la SAT. Por eso la factura queda pagada completa con Q 430.71 y la constancia.</div>
</section>''', ch=chip('cy', 'escudo', 'Agente retenedor de IVA'),
            f=''.join(T('<div class="fx3"><<ck>><div><b><<a>></b><span class="sub2"><<b>></span></div><b class="num r"><<m>></b></div>', ck=ck(o), a=a, b=b, m=m) for o, a, b, m in FACS_C))
cob_der = T('''<section class="isla pan" style="flex:1;padding:16px 18px;gap:12px">
 <div class="segb" style="align-self:flex-start"><button class="ts on">Pago completo</button><button class="ts">Abono</button></div>
 <div style="display:flex;gap:8px"><button class="met"><i:cob:18>Efectivo</button><button class="met on"><i:cambio:18>Transferencia</button><button class="met"><i:banco:18>Depósito</button></div>
 <div><div class="lb">¿Trae la constancia de retención?</div><div class="segb" style="display:flex"><button class="ts {{k.ahora.cls}}" style="flex:1;justify-content:center" onClick="{{k.ahora.ir}}"><i:constancia:14>La trae ahora</button><button class="ts {{k.despues.cls}}" style="flex:1;justify-content:center" onClick="{{k.despues.ir}}"><i:reloj:14>La entrega después</button></div></div>
 <div style="display:{{k.ahora.v}};gap:12px" class="g2"><<n>><<fe>></div>
 <div style="display:{{k.despues.v}}"><<al>></div>
 <div><div class="lb">Recibido en la transferencia</div><div class="dest num">Q 430.71</div></div>
 <span style="flex:1"></span>
 <button class="btn v" style="justify-content:center;padding:13px"><i:cob:16>Cobrar Q 430.71</button>
</section>''', n=campo2('Número de constancia', '~CR-2026-…', True), fe=campo2('Fecha', '14/12/2026', False, '', 'cal'),
            al=alerta('cy', 'reloj', 'La factura queda pagada completa.', 'La constancia de Q 19.29 queda «por recibir» y no entra a la declaración hasta tenerla.'))
cuerpo_cob = T('''<div style="display:flex;align-items:center;gap:10px;flex:0 0 auto"><div style="min-width:0"><h1 class="h1">Cobrar · Hotel Posada del Valle</h1><div class="sub">C-000029 · NIT 4521789-3 · Caja Central · turno de Karla Ruiz</div></div><span style="flex:1"></span><<ay>><<tm>></div>
<div style="display:flex;gap:12px;flex:1;min-height:0"><<a>><<b>></div>''', ay=AY('Ayuda: cobrar con retención'), tm=TEMA_HINT, a=cob_izq, b=cob_der)
nota_cob = notas(pila([('Constancia', 'k', [('despues', 'La entrega después'), ('ahora', 'La trae ahora')])])
                 + preg('qué se elige de fábrica', 'Al cobrar a un cliente que retiene, el cajero dice si trae la constancia.',
                        'que el cajero elija siempre (ninguna opción marcada al abrir), para no dejar una constancia «por recibir» sin querer; en la imagen ya está elegida «La entrega después».', 'left:130px;bottom:28px;width:440px'))
tablero_b('ContaB10Cobrar.dc.html', 'B10 · Cobrar a un cliente que retiene sin traer la constancia: la factura queda pagada completa con lo que debe llegar y la constancia queda «por recibir» (POST /pagos con retenciones_por_recibir[])',
          shell2('fac', ['Cobrar', 'Hotel Posada del Valle'], cuerpo_cob, nota_cob), tlogic({'k': (['despues', 'ahora'], 'despues')}, None, EXTRA))

# --- teléfono
mr_lista = T('''<div style="display:{{mrL}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Por recibir</button><button class="ts" style="flex:1;justify-content:center">Recibidas</button></div>
 <div class="kpi2" style="flex:0 0 auto"><span><i:constancia:14>Por recibir</span><b>Q 412.50</b><span>4 constancias · 2 con más de 30 días</span></div>
 <div class="mcd"><<f>></div>
 <div style="display:{{pmL}}"><<lec>></div>
</div>''', f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<n>></b><b class="num"><<m>></b></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<i>><span class="m2" style="color:<<c>>"><<d>></span><span class="m2"><<p>></span></div></div>',
                                   n=n, m=m, i=chip(*IMP[imp[2]][:2], imp[2]), c='#B45309' if viejo else '#64748B', d=dias, p=pago) for k, n, cod, pago, fac, imp, m, dias, viejo, num in PORREC[:4]),
             lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Marcar recibida necesita el permiso «Marcar constancia recibida».'))
mr_marcar = T('<div style="display:{{p.marcar.v}};flex-direction:column;gap:12px"><<r>><<n>><<fe>><div class="pn"><span class="m2" style="font-size:12.5px;line-height:1.5">Monto: Q 19.29, el retenido en el pago. Cuenta en la declaración de diciembre.</span></div></div>',
              r=res_pr, n=campo2('Número de constancia', 'CR-2026-004512', True), fe=campo2('Fecha de la constancia', '12/12/2026', False, '', 'cal'))
mr_cobro = T('''<div style="display:{{p.cobro.v}};flex-direction:column;gap:12px">
 <div class="res2"><span>Factura F-004512</span><b>Q 450.00</b><span>Retiene IVA</span><b>− Q 19.29</b><span>Debe llegar</span><b>Q 430.71</b></div>
 <div class="lb" style="margin:0">¿Trae la constancia?</div>
 <div class="segb" style="display:flex"><button class="ts" style="flex:1;justify-content:center">La trae ahora</button><button class="ts on" style="flex:1;justify-content:center">La entrega después</button></div>
 <<al>>
</div>''', al=alerta('cy', 'reloj', 'La factura queda pagada completa.', 'La constancia queda «por recibir».'))
mr_est = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div><div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div><div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
           v=vacio('constancia', 'No hay constancias por recibir', 'Aquí esperan las retenciones de clientes que pagaron sin traer su constancia.'), er=m_err('No se pudieron leer las constancias.', 'No se muestra ningún total hasta leerlas.'), sk=m_sk())
acc_mr = T('''<div class="cacc" style="display:{{p.marcar.v}}"><button class="btn p"><i:check:15>Marcar recibida</button></div>
<div class="cacc" style="display:{{p.cobro.v}}"><button class="btn v"><i:cob:15>Cobrar Q 430.71</button></div>''')
isla_mr = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Constancia CR-2026-004512 recibida</span>', '', 'm'))
LOG_MR = (EXTRA + " const p = st.p || 'lista'; out.mrL = (p === 'lista' || p === 'hecho') ? 'flex' : 'none';"
          " out.mt = {marcar: 'Marcar recibida', cobro: 'Cobrar · Hotel Posada'}[p] || 'Constancias por recibir'; out.ms = p === 'cobro' ? 'Agente retenedor de IVA' : 'Compras · Redes del Valle';")
tablero_b('ContaB10ConstanciasMovil.dc.html', 'B10 · Constancias por recibir en el teléfono: lista con días, marcar recibida a pantalla completa, isla y el cobro sin constancia (estado {"p":"lista|marcar|hecho|cobro|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), mr_lista + mr_marcar + mr_cobro + mr_est, acc_mr, 'mas', isla_mr),
          tlogic({'p': (['lista', 'marcar', 'hecho', 'cobro', 'vacio', 'error', 'cargando'], 'lista'), 'pm': PM_IDS}, None, LOG_MR), movil=True)


# =====================================================================================
# canvas.json: página «Contabilidad B5–B10 (propuesta, pendiente de aprobar)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'conta_b5b10'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Contabilidad B5–B10 (propuesta, pendiente de aprobar)'})
    d['notes']['tituloContaB5B10'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Contabilidad B5–B10 · propuesta pendiente de aprobar (14 dic)', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloContaB5B10' not in d['noteOrder']:
        d['noteOrder'].append('tituloContaB5B10')
    escritorio = [b for b in BOARDS if not b[2]]
    moviles = {b[0]: b for b in BOARDS if b[2]}
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
        mfn = fn.replace('.dc.html', 'Movil.dc.html')
        if fn == 'ContaB5DevolverFicha.dc.html':
            mfn = 'ContaB5DevolverMovil.dc.html'
        if mfn in moviles:
            d['boards'][mfn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': moviles[mfn][1], 'w': 390, 'x': 1360, 'y': i * 1000}
            if mfn not in d['order']:
                d['order'].append(mfn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
