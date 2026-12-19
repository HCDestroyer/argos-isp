# Búsqueda de clientes y búsqueda avanzada · PROPUESTA (16 dic 2026, pendiente de aprobación del PM).
# Pedido del PM, textual: «agrega búsqueda por dirección y número de factura; además me refería a la búsqueda avanzada
# de clientes entre otros [en] Argos».
#
# Hoy (verificado en origin/main):
#   · GET /api/v1/clientes con `q` (nombre, código, código externo, nombre fiscal, correo, NIT/CUI exacto, user_ppp,
#     teléfono si parece teléfono, IPv4 o prefijo IPv6 exactos) y filtros zona_id, estado_servicio, router_id, plan_id,
#     con_deuda_vencida, con_promesa_activa, excluir_retirados, nit_cui_invalido, posibles_duplicados, empresas.
#     `q` NO busca por dirección ni por factura. `coincide_en[]` solo sale con el filtro `telefono` (Iris).
#   · apps/web/app/pages/clientes/index.vue: 4 contadores, pestañas Todos/Al día/Con deuda/Suspendidos, caja
#     «Nombre, NIT, teléfono o IP», «Más filtros» (estado, zona, router, plan, 4 casillas) y «Limpiar».
#   · Ctrl K (UDashboardSearch en layouts/default.vue) solo salta a SECCIONES del menú; no encuentra clientes,
#     servicios ni facturas.
#   · GET /facturas no tiene `q`: no se puede buscar una factura por número.
#
# Suma lo ya aprobado, sin cambiarlo: patrón de listas Aud1216Listas (búsqueda, filtros y cabecera fijos; scroll solo en
# las filas; «Ver 25/50/100»; esqueleto y «Actualizando…»), mensajes por gravedad y avisos «Combinado» (Aud1216Avisos).
#
#   Busqueda1216Antes           la lista de clientes de hoy, armada desde el código (sin levantar el panel)
#   Busqueda1216Simple          la misma caja encuentra por dirección (cliente y servicios) y por número de factura
#                               (interno, serie y número del DTE, UUID, recibo, número de Mikrowisp) y dice por qué
#                               coincidió cada fila (estado {"q":"ayuda|dir|fac|nada"}, {"tema":"osc"})
#   Busqueda1216Avanzada        panel lateral «Búsqueda avanzada» con criterios combinables (Y) por secciones y el
#                               botón con el número de resultados (estado {"p":"vacio|lleno|contando"}, {"tema":"osc"})
#   Busqueda1216Resultados      la lista con los criterios como chips, contador, Limpiar, Guardar, Compartir, Exportar,
#                               búsquedas guardadas y estados (estado {"s":"datos|cargando|vacio|error|muchos"},
#                               {"m":"no|guardadas|guardar|exportar|compartido"}, {"tema":"osc"})
#   Busqueda1216CtrlK           Ctrl K = saltar a una ficha (clientes, servicios, facturas, pagos y secciones) con
#                               «Ver todos en la lista» que abre la búsqueda avanzada (estado {"k":"recientes|fac|dir|nada"})
#   Busqueda1216Facturas        el mismo componente en Facturas, con sus criterios (estado {"s":"datos|panel|numero"})
#   Busqueda1216Alcance         hasta dónde llega: Clientes, Servicios, Facturas y Pagos, qué criterio tiene cada uno,
#                               qué ya existe y qué falta (◆)
#   Busqueda1216Movil           teléfono: búsqueda fija, «Filtros (n)», chips, coincidencias y hoja de criterios
#                               (estado {"p":"lista|factura|filtros|vacio"}, {"tema":"osc"})
#   Busqueda1216FacturasMovil   teléfono: facturas con la misma búsqueda (estado {"p":"lista|filtros"})
#
# La marca violeta «◆» = API que falta (pedida en decisiones-pm.md, «Búsqueda avanzada (propuesta 16 dic, pendiente
# de aprobar)»). En todos: {"tema":"osc"} oscuro y {"notas":"no"} oculta las cajas de anotación.
# Uso: python3 busqueda_1216.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 busqueda_1216.py
# Dibujar: node ../herramientas/render.js ../tableros/Busqueda1216Simple.dc.html salida.png 1280 900 '{"q":"fac"}'
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_BQ = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# todo auditoria_1216.py (marco, isla, listas, mensajes y avisos aprobados); sus tableros van a una carpeta temporal
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='bq1216-')
__file_bq__ = __file__ if '__file__' in globals() else os.path.join(_GEN, 'busqueda_1216.py')
__file__ = os.path.join(_GEN, 'auditoria_1216.py')
exec(open(__file__).read())
__file__ = __file_bq__
os.environ['SALIDA_TABLEROS'] = _SALIDA_BQ
SALIDA = _SALIDA_BQ
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

ic.update({
    'marca': '<path d="M6 3h12v18l-6-4-6 4z"/>',
    'sliders': '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    'compartir': '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    'bajar2': '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    'enter': '<path d="M20 5v7a3 3 0 0 1-3 3H6"/><path d="m10 11-4 4 4 4"/>',
    'mas2': '<path d="M12 5v14M5 12h14"/>',
    'chev': '<path d="m6 9 6 6 6-6"/>',
})

CSS_B = CSS_A + CSS_L + CSS_V + '''
.fijo{flex:0 0 auto}
.hl{background:#FEF3C7;color:#78350F;border-radius:3px;padding:0 1px;font-weight:600}
.osc .hl{background:rgba(245,158,11,.22);color:#FCD34D}
.coi{display:flex;align-items:center;gap:6px;font-size:12.5px;color:#475569;min-width:0}
.coi .tg{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#4338CA;background:#EEF2FF;border-radius:6px;padding:2px 6px;white-space:nowrap}
.osc .coi{color:#94A3B8}.osc .coi .tg{background:rgba(129,140,248,.16);color:#C7D2FE}
.dirx{font-size:12.5px;color:#64748B}
.osc .dirx{color:#94A3B8}
.sv{display:flex;gap:4px;flex-wrap:wrap}
.pt2{width:8px;height:8px;border-radius:99px;display:inline-block}
.chs{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.chx{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 6px 0 11px;border-radius:999px;background:#EEF2FF;border:1px solid #C7D2FE;color:#3730A3;font-size:12.5px;font-weight:600;white-space:nowrap}
.chx small{font-weight:500;color:#6366F1}
.chx .xx{width:20px;height:20px;border-radius:99px;display:inline-flex;align-items:center;justify-content:center;color:#4F46E5}
.chx.add{background:transparent;border-style:dashed;border-color:#CBD5E1;color:#475569;padding:0 11px}
.osc .chx{background:rgba(129,140,248,.14);border-color:#3B3F8C;color:#C7D2FE}.osc .chx small{color:#A5B4FC}.osc .chx.add{background:transparent;border-color:#334155;color:#CBD5E1}
.barc{display:flex;align-items:center;gap:10px;padding:10px 18px;border-top:1px solid #F1F5F9;background:#FAFBFF}
.osc .barc{background:#0F1424;border-color:#1A2235}
.cnt2{font-size:13px;color:#475569;white-space:nowrap}.cnt2 b{font-size:15px;color:#0F172A;font-variant-numeric:tabular-nums}
.osc .cnt2{color:#94A3B8}
.bqbox{display:flex;align-items:center;gap:8px;height:40px;padding:0 12px 0 14px;border-radius:999px;border:1px solid #E2E8F0;background:#fff;font-size:14px;color:#94A3B8;flex:1;min-width:0}
.bqbox.on{border-color:#818CF8;box-shadow:0 0 0 3px rgba(99,102,241,.15);color:#0F172A}
.bqbox .kb{font-size:11px;color:#94A3B8;border:1px solid #E2E8F0;border-radius:6px;padding:1px 6px}
.osc .bqbox{background:#0F1524;border-color:#2A3550}.osc .bqbox.on{color:#F1F5F9;border-color:#818CF8}
.bav{display:inline-flex;align-items:center;gap:7px;height:40px;padding:0 14px;border-radius:999px;border:1px solid #E2E8F0;background:#fff;font-size:13px;font-weight:600;color:#334155;white-space:nowrap}
.bav.on{border-color:#A5B4FC;background:#EEF2FF;color:#3730A3}
.bav .c{font-size:11px;font-weight:700;border-radius:999px;padding:1px 7px;background:#4F46E5;color:#fff}
.osc .bav{background:#121A2B;border-color:#1E2638;color:#E2E8F0}.osc .bav.on{background:rgba(129,140,248,.16);border-color:#818CF8;color:#C7D2FE}
.pop{position:absolute;z-index:8;background:#fff;border:1px solid #E7EAEE;border-radius:18px;box-shadow:0 24px 48px -16px rgba(16,24,40,.30);padding:8px;display:flex;flex-direction:column}
.osc .pop{background:#121A2B;border-color:#1E2638}
.pop .gt,.pk .gt{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;padding:8px 10px 4px}
.pop .it,.pk .it{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:12px;font-size:13.5px;color:#0F172A;min-width:0}
.pop .it.on,.pk .it.on{background:#EEF2FF}
.pop .it small,.pk .it small{display:block;font-size:12px;color:#64748B;font-weight:400}
.pop .it .ex,.pk .it .ex{margin-left:auto;font-size:12px;color:#94A3B8;white-space:nowrap}
.osc .pop .it,.osc .pk .it{color:#E2E8F0}.osc .pop .it.on{background:rgba(129,140,248,.14)}
.pop hr{border:0;border-top:1px solid #F1F5F9;margin:4px 6px}
.osc .pop hr{border-color:#1E2638}
.hit{display:flex;align-items:center;gap:12px;margin:10px 18px 0;padding:10px 12px;border-radius:14px;background:#F5F7FF;border:1px solid #E0E7FF}
.osc .hit{background:rgba(129,140,248,.10);border-color:#2E3470}
.sl{position:absolute;right:16px;top:70px;bottom:16px;width:500px;z-index:9;border-radius:24px;display:flex;flex-direction:column;overflow:hidden;background:#fff;box-shadow:0 30px 60px -20px rgba(16,24,40,.45)}
.osc .sl{background:#121A2B}
.velo3{position:absolute;inset:0;background:rgba(15,23,42,.28);z-index:8}
.sec3{padding:14px 20px;border-top:1px solid #F1F5F9;display:flex;flex-direction:column;gap:10px}
.sec3:first-child{border-top:0}
.sec3 h3{margin:0;font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;display:flex;align-items:center;gap:8px}
.sec3 h3 .nn{margin-left:auto;font-size:11px;letter-spacing:0;text-transform:none;font-weight:700;color:#4F46E5;background:#EEF2FF;border-radius:99px;padding:1px 8px}
.osc .sec3{border-color:#1A2235}.osc .sec3 h3 .nn{background:rgba(129,140,248,.16);color:#C7D2FE}
.crt{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px;align-items:center;font-size:13px}
.crt>span:first-child{color:#475569;font-weight:600}
.osc .crt>span:first-child{color:#CBD5E1}
.fx{display:flex;align-items:center;gap:8px;height:36px;padding:0 12px;border:1px solid #E2E8F0;border-radius:10px;background:#fff;font-size:13px;color:#0F172A;min-width:0}
.fx.ph{color:#94A3B8}.fx.on{border-color:#A5B4FC;background:#F5F7FF}
.osc .fx{background:#0F1524;border-color:#2A3550;color:#E2E8F0}.osc .fx.on{background:rgba(129,140,248,.10);border-color:#4F46E5}
.op3{display:inline-flex;background:#F1F5F9;border-radius:10px;padding:3px;gap:2px}
.op3 span{font-size:12.5px;font-weight:600;padding:5px 10px;border-radius:8px;color:#64748B;white-space:nowrap}
.op3 span.on{background:#fff;color:#3730A3;box-shadow:0 1px 2px rgba(15,23,42,.12)}
.osc .op3{background:#0F1424}.osc .op3 span.on{background:#1E2638;color:#C7D2FE}
.pl{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:999px;border:1px solid #E2E8F0;font-size:12.5px;font-weight:600;color:#475569;background:#fff;white-space:nowrap}
.pl.on{background:#EEF2FF;border-color:#A5B4FC;color:#3730A3}
.osc .pl{background:#0F1524;border-color:#2A3550;color:#CBD5E1}.osc .pl.on{background:rgba(129,140,248,.16);border-color:#818CF8;color:#C7D2FE}
.wr{display:flex;gap:6px;flex-wrap:wrap}
.pk{position:absolute;left:50%;top:84px;transform:translateX(-50%);width:640px;z-index:9;background:#fff;border-radius:22px;box-shadow:0 30px 70px -20px rgba(16,24,40,.5);display:flex;flex-direction:column;overflow:hidden}
.osc .pk{background:#121A2B}
.pk .pin{display:flex;align-items:center;gap:10px;padding:16px 18px;border-bottom:1px solid #F1F5F9;font-size:16px}
.osc .pk .pin{border-color:#1E2638}
.pk .pie2{display:flex;align-items:center;gap:14px;padding:10px 18px;border-top:1px solid #F1F5F9;font-size:12px;color:#64748B;background:#FAFBFE}
.osc .pk .pie2{background:#0F1424;border-color:#1E2638}
.kbd{font-size:11px;border:1px solid #E2E8F0;border-radius:6px;padding:1px 6px;color:#475569;background:#fff}
.osc .kbd{background:#0F1524;border-color:#2A3550;color:#CBD5E1}
.gcard{border:1px solid #E7EAEE;border-radius:18px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;min-width:0}
.gcard h3{margin:0;font-size:15px;display:flex;align-items:center;gap:8px}
.gcard li{font-size:12.5px;line-height:1.45;color:#334155}
.gcard ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:3px}
.osc .gcard{border-color:#222A40}.osc .gcard li{color:#CBD5E1}
.ya{color:#15803D;font-weight:700;font-size:11px}
.osc .ya{color:#4ADE80}
.msheet{position:absolute;inset:0;z-index:40;background:#fff;display:flex;flex-direction:column}
.osc .msheet{background:#0B0F1A}
.mchs{display:flex;gap:6px;overflow:hidden;padding:0 12px 8px;flex:0 0 auto}
.mcoi{font-size:12px;color:#475569;display:flex;gap:5px;align-items:center;min-width:0}
.osc .mcoi{color:#94A3B8}
.mfil2{display:flex;gap:8px;padding:0 12px 8px;flex:0 0 auto}
'''


def tablero_b(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_B, movil=movil)


def blk(grupo, ids, html_por_id, disp='flex'):
    return ''.join(T('<div style="display:{{<<g>>.<<i>>.v}};flex-direction:column;gap:10px;flex:1;min-height:0;position:relative"><<h>></div>', g=grupo, i=i, h=html_por_id[i]) for i in ids)


def coi(tag, ico, texto):
    return T('<span class="coi"><span class="tg"><i:<<i>>:11><<t>></span><span class="el"><<x>></span></span>', t=tag, i=ico, x=texto)


def chx(lab, val):
    return T('<span class="chx"><small><<l>></small><<v>><span class="xx" aria-label="Quitar <<l>>"><i:cerrar:12></span></span>', l=lab, v=val)


ESTS = {'activo': ('ok', 'Activo', '#22C55E'), 'limitado': ('wa', 'Limitado', '#F59E0B'), 'suspendido': ('er', 'Suspendido', '#EF4444'), 'retirado': ('ne', 'Retirado', '#94A3B8')}


def servs(*estados):
    out = []
    for e, n in estados:
        c, t, _ = ESTS[e]
        ico = {'ok': 'check', 'wa': 'gauge', 'er': 'corte', 'ne': 'menos'}[c]
        out.append(chip(c, ico, t + (' · %d' % n if n > 1 else '')))
    return '<span class="sv">' + ''.join(out) + '</span>'


HL = lambda t: '<span class="hl">%s</span>' % t

# =====================================================================================
# Datos de ejemplo
# =====================================================================================
# (id, nombre, codigo, zona, tel, alta, servicios, direccion)
CLI = [
    ('c1', 'Rosa Méndez', 'CLI-00412', 'Zona 1', '5512-3344', '12 jul 2024', [('activo', 1)], '5a Calle 3-20, Zona 1, Cobán'),
    ('c2', 'Ferretería El Clavo', 'C-001102', 'Zona 4', '7951-2200', '03 feb 2023', [('suspendido', 1)], '7a Av. 12-40, Zona 4, Cobán'),
    ('c3', 'Hotel Posada del Valle', 'C-000877', 'Centro', '7952-1188', '21 nov 2021', [('activo', 3)], '1a Calle 2-15, Zona 1, Cobán'),
    ('c4', 'Luis Coc', 'C-000118', 'El Rosario', '4410-9087', '09 ago 2025', [('limitado', 1)], 'Aldea El Rosario, lote 14'),
    ('c5', 'Marta Xicará', 'C-000301', 'Zona 1', '3021-5567', '15 ene 2026', [('activo', 1)], 'Callejón Las Flores 4, Zona 1'),
    ('c6', 'Colegio Belén', 'C-000951', 'Zona 2', '7951-0090', '30 may 2022', [('activo', 2)], '3a Av. 5-55, Zona 2, Cobán'),
    ('c7', 'Aura Batz', 'C-000412', 'San Pedro', '5098-4411', '04 abr 2025', [('retirado', 1)], 'Barrio San Pedro, casa 22'),
    ('c8', 'Juan Pérez', 'C-000220', 'Zona 3', '4422-1001', '18 oct 2024', [('activo', 1)], '8a Calle 1-09, Zona 3, Cobán'),
    ('c9', 'Heidy Johana Velásquez', 'C-001377', 'El Rosario', '3355-8120', '02 dic 2025', [('suspendido', 1)], 'Aldea El Rosario, km 4'),
]
COLS = 'minmax(0,1.25fr) minmax(0,1.75fr) 104px 96px 150px 132px'
CAB = ['Cliente', 'Dirección <span style="text-transform:none;font-weight:600">· o por qué coincide</span>', 'Teléfono', 'Zona', 'Servicios <span class="ped" style="font-size:10px">◆</span>', '']


def fila(c, segunda=None, sel=False):
    i, nom, cod, zona, tel, alta, sv, dirr = c
    seg_ = segunda if segunda is not None else '<span class="dirx el" style="display:block">%s</span>' % dirr
    return T('<div class="tr" style="grid-template-columns:<<c>>;min-height:54px;<<s>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="m2 el" style="display:block"><<cd>></span></div>'
             '<div style="min-width:0"><<g>></div><span class="num" style="font-size:13px"><<t>></span><span style="font-size:13px"><<z>></span><<sv>>'
             '<div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn o sm"><i:cob:13>Cobrar</button><span class="ib" aria-label="Más acciones de <<n>>"><i:mas:16></span></div></div>',
             c=COLS, s='background:#F5F7FF' if sel else '', n=nom, cd=cod + ' · alta ' + alta, g=seg_, t=tel, z=zona, sv=servs(*sv))


LH = T('<div class="lh fijo" style="grid-template-columns:<<c>>"><<h>></div>', c=COLS, h=''.join('<span>%s</span>' % x for x in CAB))
SK = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>;min-height:54px"><div style="display:flex;flex-direction:column;gap:6px"><span class="sk" style="width:<<w>>%"></span><span class="sk" style="width:55%;height:9px"></span></div>'
               '<span class="sk" style="width:<<v>>%"></span><span class="sk" style="width:80%"></span><span class="sk" style="width:60%"></span><span class="sk c"></span><span></span></div>', c=COLS, w=45 + (k * 17) % 40, v=50 + (k * 11) % 40) for k in range(9))


def caja(arriba, cuerpo, pie_='', extra_arriba='', barra=False, lh=LH):
    return T('''<section class="isla pan" style="flex:1;min-width:0;position:relative">
 <div class="fijo" style="padding:12px 18px 10px;display:flex;flex-direction:column;gap:10px"><<a>></div>
 <<e>><<b>><<lh>>
 <div class="sc" style="flex:1;position:relative"><<x>></div>
 <<p>>
</section>''', a=arriba, e=extra_arriba, b='<div class="prog"><i></i></div>' if barra else '', lh=lh, x=cuerpo, p=pie_)


def seg_cli(on='todos'):
    items = [('todos', 'Todos', None, None), ('al', 'Al día', None, None), ('deu', 'Con deuda', None, None), ('sus', 'Suspendidos', None, None)]
    s = seg('tc', items)
    for k, *_ in items:
        s = s.replace('{{tc.%s.cls}}' % k, 'on' if k == on else '')
    return s.replace(' onClick="{{tc.todos.ir}}"', '').replace(' onClick="{{tc.al.ir}}"', '').replace(' onClick="{{tc.deu.ir}}"', '').replace(' onClick="{{tc.sus.ir}}"', '')


def fila_busca(texto, on=False, n_av=0, guard=True, ph='Nombre, NIT, teléfono, dirección, factura o IP…'):
    caja_ = T('<span class="bqbox <<o>>"><i:bus:16><span class="el" style="flex:1"><<t>></span><<x>></span>', o='on' if on else '',
              t=texto or ph, x='<span class="ib" aria-label="Borrar búsqueda" style="width:26px;height:26px"><i:cerrar:14></span>' if texto else '')
    av = T('<span class="bav <<o>>"><i:sliders:15>Búsqueda avanzada<<c>></span>', o='on' if n_av else '', c=('<span class="c">%d</span>' % n_av) if n_av else '')
    gu = T('<span class="bav"><i:marca:15>Guardadas<i:chev:13></span>') if guard else ''
    return T('<div style="display:flex;gap:8px;align-items:center"><<s>><<c>><<g>><<a>></div>', s=seg_cli(), c=caja_, g=gu, a=av)


sub_c = 'Redes del Valle · quién es cada cliente, dónde vive y cómo está su servicio'
ACC_NUEVO = '<button class="btn p"><i:mas2:15>Nuevo cliente</button>'

# =====================================================================================
# 0 · ANTES (la pantalla de hoy, desde apps/web/app/pages/clientes/index.vue)
# =====================================================================================
COLS0 = 'minmax(0,1.6fr) 130px 110px 130px 110px 120px'
CONT0 = ''.join(T('<div class="isla" style="flex:1;display:flex;gap:12px;align-items:center;padding:14px 16px;border-radius:18px"><span class="ico <<c>>" style="width:40px;height:40px"><i:<<i>>:18></span><div><b style="display:block"><<t>></b><span class="m2"><<d>></span></div></div>', c=c, i=i, t=t, d=d)
                for c, i, t, d in [('ok', 'check', 'Al día', 'Sin facturas vencidas'), ('wa', 'reloj', 'Con deuda', 'Alguna factura vencida'), ('er', 'alerta', 'Suspendidos', 'Algún servicio suspendido'), ('cy', 'mano', 'Con promesa', 'Promesa de pago vigente')])
F0 = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>;min-height:50px"><b class="el"><<n>></b><span class="num" style="font-size:13px"><<t>></span><span style="font-size:13px"><<z>></span><span class="mono" style="font-size:12.5px"><<nit>></span><span style="font-size:13px"><<a>></span><div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn o sm"><i:cob:13>Cobrar</button><span class="ib"><i:mas:16></span></div></div>',
             c=COLS0, n=c[1], t=c[4], z=c[3], nit=['1234567-8', '9988776-1', '4455661-2', 'CF', '7766554-3', '3322110-9', 'CF', '6655443-2', 'CF'][k], a=c[5]) for k, c in enumerate(CLI))
MAS0 = T('''<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:0 18px 12px">
<div><div class="lb">Estado del servicio</div><div class="fx ph">Todos<i:ab:13></div></div><div><div class="lb">Zona</div><div class="fx ph">Todas<i:ab:13></div></div>
<div><div class="lb">Router</div><div class="fx ph">Todos<i:ab:13></div></div><div><div class="lb">Plan</div><div class="fx ph">Todos<i:ab:13></div></div>
<div style="grid-column:1/-1;display:flex;gap:18px;font-size:13px;color:#334155"><span>☐ Con deuda vencida</span><span>☐ Con promesa activa</span><span>☐ NIT o CUI por corregir</span><span>☐ Posibles duplicados</span></div></div>''')
ARR0 = T('<div style="display:flex;gap:8px;align-items:center"><span class="bqbox on"><i:bus:16><span style="flex:1;color:#0F172A">5a calle zona 1</span></span><<s>><span class="bav on"><i:filtro:15>Más filtros</span><span class="bav">Limpiar</span></div>', s=seg_cli())
VACIO0 = centro('ne', 'bus', 'Ningún cliente coincide', 'La caja busca por nombre, NIT, teléfono, usuario PPP o IP. No busca por dirección ni por número de factura.', '<button class="btn o sm"><i:filtro:14>Limpiar filtros</button>')
LH0 = T('<div class="lh fijo" style="grid-template-columns:<<c>>"><span>Cliente</span><span>Teléfono</span><span>Zona</span><span>NIT / CUI</span><span>Alta</span><span></span></div>', c=COLS0)
A_EST = {
    'lista': caja(ARR0.replace('5a calle zona 1', '').replace('bqbox on', 'bqbox').replace('<span style="flex:1;color:#0F172A"></span>', '<span style="flex:1">Nombre, NIT, teléfono o IP</span>'), F0, pag(texto='Página 1'), MAS0, lh=LH0),
    'dir': caja(ARR0, VACIO0, '', MAS0, lh=LH0),
}
cuerpo0 = (head('Clientes', 'Hoy · apps/web/app/pages/clientes/index.vue', ACC_NUEVO + TEMA_HINT, 'Ayuda: clientes')
           + '<div style="display:flex;gap:10px;flex:0 0 auto">' + CONT0 + '</div>' + blk('a', ['lista', 'dir'], A_EST))
NOTA0 = T('''<div class="nota" style="left:124px;bottom:24px;width:470px;display:{{notaV}}"><b>Hoy, en el código</b>
<div style="font-size:12.5px;line-height:1.5;margin-top:6px;color:#CBD5E1">· La caja no busca por dirección ni por factura: «5a calle zona 1» da «Ningún cliente coincide».<br>· No dice por qué coincide una fila (buscar «5512» trae a Rosa sin decir que fue por su móvil).<br>· «Más filtros» tiene 4 listas y 4 casillas; no hay saldo, antigüedad, fechas, tipo de servicio ni contacto.<br>· No se puede guardar, compartir ni exportar el resultado.<br>· Ctrl K solo abre secciones del menú.</div>
<div style="display:flex;gap:6px;margin-top:10px"><button class="fc {{a.lista.cls}}" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{a.lista.ir}}">Lista</button><button class="fc {{a.dir.cls}}" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{a.dir.ir}}">Buscar «5a calle zona 1»</button></div></div>''')
tablero_b('Busqueda1216Antes.dc.html',
          'Búsqueda 16 dic · ANTES: la lista de clientes de hoy (contadores, pestañas, caja «Nombre, NIT, teléfono o IP» y «Más filtros»); buscar por dirección no encuentra nada (estado {"a":"lista|dir"}, {"tema":"osc"})',
          shell2('dia', ['Día a día', 'Clientes'], cuerpo0, NOTA0),
          tlogic({'a': (['lista', 'dir'], 'dir')}))

# =====================================================================================
# 1 · BÚSQUEDA SIMPLE: dirección y número de factura, con «por qué coincidió»
# =====================================================================================
AYUDA_POP = T('''<div class="pop" style="left:478px;top:212px;width:470px" role="listbox" aria-label="Qué busca la caja">
<div class="gt">Escribe cualquiera de estos datos</div>
<div class="it"><span class="ico ne" style="width:30px;height:30px;border-radius:9px"><i:user:15></span><div>Nombre, código o nombre fiscal<small>Rosa Méndez · CLI-00412 · Comercial El Progreso</small></div></div>
<div class="it"><span class="ico ne" style="width:30px;height:30px;border-radius:9px"><i:id:15></span><div>NIT o DPI<small>1234567-8 · 2598 45678 0101</small></div></div>
<div class="it"><span class="ico ne" style="width:30px;height:30px;border-radius:9px"><i:tel:15></span><div>Teléfono, móvil o correo<small>5512-3344 · rosa@correo.com · contacto del servicio</small></div></div>
<div class="it on"><span class="ico cy" style="width:30px;height:30px;border-radius:9px"><i:pin:15></span><div>Dirección del cliente o de sus servicios <<n>><small>5a calle zona 1 · aldea el rosario · sin tildes ni mayúsculas</small></div></div>
<div class="it on"><span class="ico cy" style="width:30px;height:30px;border-radius:9px"><i:fac:15></span><div>Número de factura o recibo <<n>><small>4512 · A-4512 · FAC-A 004512 · UUID del DTE · R-009581 · número de Mikrowisp</small></div></div>
<div class="it"><span class="ico ne" style="width:30px;height:30px;border-radius:9px"><i:red:15></span><div>Usuario PPPoE o IP<small>rosa.mendez · 100.64.3.21 · 2803:d100:1a::/56</small></div></div>
<hr><div class="it" style="color:#4338CA"><i:sliders:15><div>Combinar criterios: <b>Búsqueda avanzada</b><small>saldo, zona, estado, fechas, contacto…</small></div></div>
</div>''', n='<span class="ped" style="font-size:10px">◆ nuevo</span>')

F_DIR = (fila(CLI[0], coi('Dirección', 'pin', HL('5a Calle') + ' 3-20, ' + HL('Zona 1') + ', Cobán'))
         + fila(CLI[4], coi('Servicio S-000530', 'pin', 'Casa: ' + HL('5a calle') + ' 8-11 ' + HL('zona 1') + ' (la del cliente es otra)'))
         + fila(CLI[2], coi('Servicio S-000880', 'pin', 'Bodega: ' + HL('5a Calle') + ' 1-02, ' + HL('Zona 1') + ' · 2 servicios más'))
         + fila(CLI[7], coi('Dirección', 'pin', HL('5ta. calle') + ' 0-41 ' + HL('zona 1') + ', San Cristóbal')))
HIT_FAC = T('''<div class="hit"><span class="ico cy" style="width:38px;height:38px"><i:fac:18></span><div style="flex:1;min-width:0"><b>Factura FAC-A 004512</b> <span class="m2">· Rosa Méndez · noviembre 2026 · Q 200.00</span> <<e>><div class="m2" style="font-size:12.5px;margin-top:2px">Coincide exacto con el número del DTE (serie A, número 4512). Enter la abre.</div></div><button class="btn o sm"><i:user:13>Ir al cliente</button><button class="btn p sm"><i:enter:13>Abrir factura</button></div>''', e=chip('er', 'alerta', 'Vencida'))
F_FAC = (fila(CLI[0], coi('Factura', 'fac', 'FAC-A 00' + HL('4512') + ' · serie A, número ' + HL('4512') + ' · vencida'), sel=True)
         + fila(CLI[3], coi('Factura', 'fac', 'Número interno #' + HL('4512') + ' (sin DTE: caja sin factura) · pagada'))
         + fila(CLI[5], coi('Recibo', 'cob', 'R-00' + HL('4512') + ' · pago de Q 450.00 del 2 oct')))
NADA = centro('ne', 'bus', 'Ningún cliente con «Calle Real 99»', 'Buscamos en nombres, NIT, teléfonos, correos, direcciones del cliente y de sus servicios, facturas, recibos, usuarios PPPoE e IP. Revisa cómo está escrito o prueba con una parte («Calle Real»).',
              '<button class="btn o sm"><i:sliders:14>Probar con la búsqueda avanzada</button>')
Q_EST = {
    'ayuda': caja(fila_busca('', on=True), ''.join(fila(c) for c in CLI), pag()),
    'dir': caja(fila_busca('5a calle zona 1', on=True), F_DIR, pag(texto='<b class="num">4</b> clientes coinciden', ant=False, sig=False)),
    'fac': caja(fila_busca('A-4512', on=True), F_FAC, pag(texto='<b class="num">3</b> clientes coinciden con «4512»', ant=False, sig=False), HIT_FAC),
    'nada': caja(fila_busca('Calle Real 99', on=True), NADA, ''),
}
IDS_Q = list(Q_EST)
cuerpo1 = head('Clientes', sub_c, ACC_NUEVO + TEMA_HINT, 'Ayuda: clientes') + blk('q', IDS_Q, Q_EST)
over1 = T('<div style="display:{{q.ayuda.v}}"><<p>></div>', p=AYUDA_POP) + nota('Qué se escribe en la caja', 'q', [('ayuda', 'Al enfocar: qué busca'), ('dir', '«5a calle zona 1»'), ('fac', '«A-4512»'), ('nada', 'Sin resultados')], 'left:124px;bottom:24px;width:420px')
tablero_b('Busqueda1216Simple.dc.html',
          'Búsqueda 16 dic · 1 · La caja de Clientes busca también por dirección (del cliente y de cada servicio, sin tildes ni mayúsculas, por partes) y por número de factura (interno, serie y número del DTE, UUID, recibo, número de Mikrowisp). Cada fila dice por qué coincidió con la parte resaltada; la factura exacta sale arriba con «Abrir factura» (estado {"q":"ayuda|dir|fac|nada"}, {"tema":"osc"})',
          shell2('dia', ['Día a día', 'Clientes'], cuerpo1, over1),
          tlogic({'q': (IDS_Q, 'fac')}))


# =====================================================================================
# 2 · BÚSQUEDA AVANZADA (panel lateral, criterios combinables con «Y»)
# =====================================================================================
def cr(lab, ctrl, ped_=False):
    return T('<div class="crt"><span><<l>><<p>></span><div style="min-width:0;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><<c>></div></div>', l=lab, c=ctrl, p=(' <span class="ped" style="font-size:10px">◆</span>' if ped_ else ''))


def fx(txt, on=False, ico=None, w=None):
    return T('<span class="fx <<c>>" style="<<w>>"><<i>><span class="el" style="flex:1"><<t>></span></span>', c='on' if on else 'ph', t=txt, i=('<i:%s:14>' % ico) if ico else '', w=('width:%s' % w) if w else 'flex:1')


def op3(opts, on):
    return '<span class="op3">' + ''.join('<span class="%s">%s</span>' % ('on' if o == on else '', o) for o in opts) + '</span>'


def pls(items):
    return '<span class="wr">' + ''.join(T('<span class="pl <<c>>"><<d>><<t>></span>', c='on' if on else '', t=t, d=('<span class="pt2" style="background:%s"></span>' % d) if d else '') for t, on, d in items) + '</span>'


def panel_av(lleno):
    L = lleno
    s1 = T('''<div class="sec3"><h3><i:pin:14>Dónde<<n>></h3>
<<a>><<b>><<c>></div>''', n='<span class="nn">2</span>' if L else '',
           a=cr('Dirección contiene', fx('aldea el rosario' if L else 'Calle, aldea, colonia, referencia…', L, 'bus', '100%') + op3(['Cliente', 'Servicio', 'Las dos'], 'Las dos'), True),
           b=cr('Zona', fx('El Rosario, San Pedro' if L else 'Todas', L, None) + '<i:chev:13>'),
           c=cr('Router', fx('Todos', False)))
    s2 = T('''<div class="sec3"><h3><i:wifi:14>Servicio<<n>></h3><<a>><<b>><<c>><<d>></div>''', n='<span class="nn">1</span>' if L else '',
           a=cr('Estado', pls([('Activo', False, '#22C55E'), ('Limitado', False, '#F59E0B'), ('Suspendido', L, '#EF4444'), ('Retirado', False, '#94A3B8'), ('Por instalar', False, '#06B6D4')])),
           b=cr('Tipo de servicio', pls([('Internet', False, None), ('Cable', False, None), ('IPTV', False, None), ('Mixto', False, None)]), True),
           c=cr('Plan', fx('Todos', False)),
           d=cr('Alta del servicio', fx('Desde', False, 'cal', '48%') + fx('Hasta', False, 'cal', '48%'), True))
    s3 = T('''<div class="sec3"><h3><i:saldo:14>Cuenta<<n>></h3><<a>><<b>><<c>><<d>></div>''', n='<span class="nn">2</span>' if L else '',
           a=cr('Saldo pendiente', fx('Q 300.00' if L else 'Desde Q', L, None, '46%') + fx('Hasta Q', False, None, '46%'), True),
           b=cr('Deuda vencida', pls([('Cualquiera', False, None), ('1–30 días', False, None), ('31–60', False, None), ('61–90', L, None), ('Más de 90', L, None)])),
           c=cr('Promesa activa', op3(['Da igual', 'Sí', 'No'], 'No' if L else 'Da igual')),
           d=cr('Paga con', pls([('Efectivo', False, None), ('Depósito', False, None), ('Transferencia', False, None), ('Tarjeta', False, None), ('En línea', False, None), ('Débito automático', False, None)]), True))
    s4 = T('''<div class="sec3"><h3><i:tel:14>Contacto y datos<<n>></h3><<a>><<b>><<c>><<d>></div>''', n='<span class="nn">1</span>' if L else '',
           a=cr('Correo', op3(['Da igual', 'Con correo', 'Sin correo'], 'Sin correo' if L else 'Da igual')),
           b=cr('Teléfono o móvil', op3(['Da igual', 'Con teléfono', 'Sin teléfono'], 'Da igual')),
           c=cr('Cliente desde', fx('Desde', False, 'cal', '48%') + fx('Hasta', False, 'cal', '48%')),
           d=cr('Datos propios', fx('Elegir campo (ej. «Tipo de vivienda»)', False, None)))
    s5 = T('''<div class="sec3"><h3><i:edif:14>Empresa</h3><<a>></div>''', a=cr('Empresa', op3(['Redes del Valle', 'Fibra del Sur', 'Todas'], 'Redes del Valle')))
    return s1 + s2 + s3 + s4 + s5


def slide(lleno, contando=False):
    n = 'Contando…' if contando else ('Ver 37 clientes' if lleno else 'Ver 4,812 clientes')
    return T('''<aside class="sl" role="dialog" aria-label="Búsqueda avanzada de clientes">
 <div class="ph2"><span class="ico cy" style="width:40px;height:40px;border-radius:12px"><i:sliders:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">Búsqueda avanzada</b><div class="m2">Se cumplen todos los criterios a la vez</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1">
  <div style="padding:12px 20px 0;display:<<cv>>"><div class="chs"><<ch>></div></div>
  <<p>>
 </div>
 <div class="pf"><button class="btn g sm" style="<<lo>>">Limpiar</button><button class="btn o sm" style="<<lo>>"><i:marca:13>Guardar…</button><span style="flex:1"></span><button class="btn p" style="min-width:170px;justify-content:center"><<sp>><<n>></button></div>
</aside>''', cv='block' if lleno else 'none', ch=CHIPS, p=panel_av(lleno), n=n, lo='' if lleno else 'opacity:.45',
             sp='<span class="rueda"></span>' if contando else '<i:check:14>')


CHIPS = (chx('Dirección', '«aldea el rosario»') + chx('Zona', 'El Rosario o San Pedro') + chx('Estado', 'Suspendido') + chx('Saldo', 'desde Q 300')
         + chx('Deuda vencida', 'más de 60 días') + chx('Promesa', 'sin promesa') + chx('Correo', 'sin correo'))
lista_fondo = caja(fila_busca('', n_av=0), ''.join(fila(c) for c in CLI), pag())
P_EST = {'vacio': slide(False), 'lleno': slide(True), 'contando': slide(True, True)}
cuerpo2 = head('Clientes', sub_c, ACC_NUEVO + TEMA_HINT, 'Ayuda: clientes') + lista_fondo
over2 = ('<div class="velo3"></div>' + ''.join(T('<div style="display:{{p.<<i>>.v}}"><<h>></div>', i=i, h=h) for i, h in P_EST.items())
         + nota('Panel', 'p', [('vacio', 'Recién abierto'), ('lleno', 'Con criterios'), ('contando', 'Contando')], 'left:124px;bottom:24px;width:330px'))
tablero_b('Busqueda1216Avanzada.dc.html',
          'Búsqueda 16 dic · 2 · «Búsqueda avanzada» de clientes en panel lateral (la lista queda detrás): criterios por secciones Dónde, Servicio, Cuenta, Contacto y datos, Empresa; todos se cumplen a la vez; cada sección dice cuántos tiene puestos; arriba los chips de lo elegido; el botón dice cuántos clientes va a mostrar antes de aplicar (estado {"p":"vacio|lleno|contando"}, {"tema":"osc"})',
          shell2('dia', ['Día a día', 'Clientes'], cuerpo2, over2),
          tlogic({'p': (list(P_EST), 'lleno')}))

# =====================================================================================
# 3 · RESULTADOS CON CHIPS, GUARDAR, COMPARTIR, EXPORTAR
# =====================================================================================
BARRA_CH = T('''<div class="barc fijo"><div class="chs" style="flex:1;min-width:0"><<c>><span class="chx add"><i:mas2:12>Criterio</span></div>
<span class="cnt2">{{cnt}}</span><button class="btn g sm">Limpiar</button><button class="btn o sm"><i:marca:13>Guardar</button><button class="btn o sm"><i:compartir:13>Compartir</button><button class="btn o sm"><i:bajar2:13>Exportar</button></div>''',
             c=chx('Dirección', '«aldea el rosario»') + chx('Estado', 'Suspendido') + chx('Deuda', '+60 días') + chx('Saldo', '≥ Q 300') + chx('Correo', 'sin correo') + '<span class="chx add">+2 más</span>')
def _res(d):
    lugar, deuda = d.split(' · debe ')
    return coi('Dirección', 'pin', HL('Aldea El Rosario') + lugar) + '<span class="m2 el" style="display:block;margin-top:3px">Debe ' + deuda.replace(' · ', ' · la más vieja venció hace ') + '</span>'


F_RES = ''.join(fila(c, _res(d)) for c, d in [
    (('r1', 'Luis Coc', 'C-000118', 'El Rosario', '4410-9087', '09 ago 2025', [('suspendido', 1)], ''), ', lote 14 · debe Q 600.00 · 74 días'),
    (('r2', 'Heidy Johana Velásquez', 'C-001377', 'El Rosario', '3355-8120', '02 dic 2025', [('suspendido', 1)], ''), ', km 4 · debe Q 450.00 · 66 días'),
    (('r3', 'Pedro Caal Tiul', 'C-000940', 'El Rosario', '5577-1234', '14 mar 2024', [('suspendido', 1), ('retirado', 1)], ''), ', frente a la escuela · debe Q 1,050.00 · 128 días'),
    (('r4', 'Tienda Doña Chepita', 'C-000612', 'San Pedro', '7950-3321', '22 jun 2023', [('suspendido', 2)], ''), ' (servicio S-000655) · debe Q 880.00 · 95 días'),
    (('r5', 'Marvin Choc', 'C-001250', 'El Rosario', '3011-4567', '30 sep 2025', [('suspendido', 1)], ''), ', sector 2 · debe Q 300.00 · 62 días'),
    (('r6', 'Iglesia Monte Sion', 'C-000733', 'El Rosario', '7955-0102', '11 ene 2024', [('suspendido', 1)], ''), ', calle principal · debe Q 1,320.00 · 190 días'),
    (('r7', 'Sandra Pop', 'C-001101', 'San Pedro', '4789-2233', '05 may 2025', [('suspendido', 1)], ''), ' (servicio S-001140) · debe Q 375.00 · 63 días'),
    (('r8', 'Óscar Tzul', 'C-000505', 'El Rosario', '3399-0011', '19 feb 2023', [('suspendido', 1)], ''), ', lote 3 · debe Q 520.00 · 81 días'),
    (('r9', 'Familia Xol Maquín', 'C-001398', 'El Rosario', '5612-7788', '08 jul 2025', [('suspendido', 1)], ''), ', km 6 · debe Q 405.00 · 70 días'),
])
VACIO_R = T('''<div style="height:100%;min-height:300px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:30px;text-align:center"><span class="ico ne"><i:filtro:18></span><b>Ningún cliente cumple los 7 criterios juntos</b><span class="m2" style="max-width:460px">Hay 4,812 clientes en Redes del Valle. Quitando un criterio, saldrían:</span>
<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;min-width:420px">
<div class="fa" style="display:flex;gap:10px;align-items:center;border:1px solid #E7EAEE;border-radius:12px;padding:8px 12px"><span style="flex:1;text-align:left">Sin «Correo: sin correo»</span><b class="num">12 clientes</b><button class="btn o sm">Quitar</button></div>
<div class="fa" style="display:flex;gap:10px;align-items:center;border:1px solid #E7EAEE;border-radius:12px;padding:8px 12px"><span style="flex:1;text-align:left">Sin «Saldo ≥ Q 300»</span><b class="num">5 clientes</b><button class="btn o sm">Quitar</button></div>
<div class="fa" style="display:flex;gap:10px;align-items:center;border:1px solid #E7EAEE;border-radius:12px;padding:8px 12px"><span style="flex:1;text-align:left">Sin «Estado: Suspendido»</span><b class="num">3 clientes</b><button class="btn o sm">Quitar</button></div>
</div><<p>><button class="btn g sm" style="margin-top:4px"><i:x:13>Limpiar todo</button></div>''', p=ped('cuántos saldrían sin cada criterio'))
ERR_R = centro('er', 'alerta', 'No se pudo buscar', 'El servidor dijo: «Tiempo de espera agotado». Tus criterios siguen puestos; no mostramos clientes ni conteos hasta poder leerlos.', '<button class="btn p sm"><i:refresh:14>Reintentar</button>')
MUCHOS = T('<div class="av2 wa" style="margin:10px 18px 0"><span class="ai" style="background:#FEF3C7"><i:info:14></span><div style="flex:1;min-width:0"><b>Unos 12,400 clientes cumplen «Activo».</b> Se ven por páginas de 50. Agrega un criterio (zona, plan, saldo) para encontrar más rápido. Exportar los 12,400 llega como aviso cuando esté listo.</div></div>')
R_EST = {
    'datos': caja(fila_busca('', n_av=7), F_RES, pag(texto='Mostrando <b class="num">1–37</b> de <b class="num">37</b>', ant=False, sig=False), BARRA_CH),
    'cargando': caja(fila_busca('', n_av=7), SK, pag(texto='Buscando…', ant=False, sig=False), BARRA_CH, barra=True),
    'vacio': caja(fila_busca('', n_av=7), VACIO_R, '', BARRA_CH),
    'error': caja(fila_busca('', n_av=7), ERR_R, '', BARRA_CH),
    'muchos': caja(fila_busca('', n_av=1), ''.join(fila(c) for c in CLI), pag(texto='Mostrando <b class="num">1–50</b> de unos <b class="num">12,400</b>'),
                   BARRA_CH.replace(BARRA_CH[BARRA_CH.find('<div class="chs"'):BARRA_CH.find('<span class="cnt2">')], '<div class="chs" style="flex:1;min-width:0">' + chx('Estado', 'Activo') + '<span class="chx add">+ Criterio</span></div>') + MUCHOS),
}
CNT_JS = "const s = st.s || 'datos'; out.cnt = {datos: '<b>37</b>&nbsp;clientes', cargando: 'Contando…', vacio: '<b>0</b>&nbsp;clientes', error: '—', muchos: 'unos&nbsp;<b>12,400</b>&nbsp;clientes'}[s];"
# menús y ventanas sobre la lista
POP_G = T('''<div class="pop" style="right:234px;top:212px;width:400px" role="menu" aria-label="Búsquedas guardadas">
<div class="gt">Mías</div>
<div class="it on"><i:marca:15><div>Suspendidos +60 días en El Rosario<small>7 criterios · la usaste hoy</small></div><span class="ex">Compartida</span></div>
<div class="it"><i:marca:15><div>Con deuda y sin correo<small>2 criterios · hace 3 días</small></div></div>
<div class="gt">Del equipo</div>
<div class="it"><i:usuarios:15><div>Para cortar mañana<small>Karla Ruiz · 4 criterios</small></div></div>
<div class="it"><i:usuarios:15><div>Empresas con NIT por corregir<small>Sofía Méndez · 2 criterios</small></div></div>
<hr><div class="it" style="color:#4338CA"><i:mas2:15>Guardar la búsqueda actual</div><div class="it" style="color:#64748B"><i:editar:15>Ordenar, renombrar o borrar…</div>
</div>''')
MD_GUARDAR = modal('m', 'guardar', 'cy', 'marca', '¿Cómo se llama esta búsqueda?',
                   T('''<div><div class="lb">Nombre<span class="req">*</span></div><div class="in">Suspendidos +60 días en El Rosario</div></div>
<div style="display:flex;gap:10px;align-items:flex-start;font-size:13px"><span class="ck on" style="margin-top:2px"></span><div><b>Compartir con el equipo</b><div class="m2">La ven todos los de Redes del Valle que pueden ver clientes. Cada uno ve solo lo que su permiso le deja.</div></div></div>
<div class="m2" style="font-size:12.5px">Se guardan los criterios, no los clientes: al abrirla otro día, trae los que cumplan ese día.</div>'''),
                   '<button class="btn o">Cancelar</button><button class="btn p"><i:marca:14>Guardar</button>', w=480)
MD_EXP = modal('m', 'exportar', 'cy', 'bajar2', '¿Exportar los 37 clientes?',
               T('''<div><div class="lb">Formato</div><span class="op3"><span class="on">Excel (XLSX)</span><span>CSV</span></span></div>
<div><div class="lb">Qué columnas</div><div class="wr"><span class="pl on"><i:chk:12>Datos del cliente</span><span class="pl on"><i:chk:12>Contacto</span><span class="pl on"><i:chk:12>Dirección</span><span class="pl on"><i:chk:12>Servicios y estado</span><span class="pl on"><i:chk:12>Saldo y antigüedad</span><span class="pl">NIT o DPI</span></div></div>
<div class="m2" style="font-size:12.5px;line-height:1.5">Sale con los mismos 7 criterios. Nunca salen contraseñas PPPoE ni datos de tarjetas. La exportación queda en la bitácora con tu nombre. <<p>></div>'''.replace('<<p>>', ped('clientes.exportar'))),
               '<button class="btn o">Cancelar</button><button class="btn p"><i:bajar2:14>Exportar 37</button>', w=520)
AV_COMP = T('<div style="position:absolute;right:28px;bottom:28px;z-index:9;width:380px;display:{{m.compartido.v}}"><<a>></div>', a=V_OK.replace('Cobro registrado', 'Enlace copiado').replace('R-009581 · Q 400.00 · Rosa Méndez', 'Quien lo abra ve la misma búsqueda, con sus propios permisos.').replace('Ver recibo', 'Abrir'))
LEJ = "const m = st.m || 'no'; out.veloM = (m === 'guardar' || m === 'exportar') ? 'block' : 'none';"
cuerpo3 = head('Clientes', sub_c, ACC_NUEVO + TEMA_HINT, 'Ayuda: clientes') + blk('s', list(R_EST), R_EST)
over3 = (T('<div style="display:{{m.guardadas.v}}"><<p>></div>', p=POP_G) + '<div class="velo2" style="display:{{veloM}}"></div>'
         + '<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:10;display:{{veloM}}">' + MD_GUARDAR + MD_EXP + '</div>' + AV_COMP
         + nota('Resultados', 's', [('datos', 'Con resultados'), ('cargando', 'Buscando'), ('vacio', 'Sin resultados'), ('error', 'Error'), ('muchos', 'Muchos')], 'left:124px;bottom:96px;width:360px')
         + nota('Acciones', 'm', [('no', 'Nada abierto'), ('guardadas', 'Guardadas'), ('guardar', 'Guardar'), ('exportar', 'Exportar'), ('compartido', 'Compartir')], 'left:124px;bottom:24px;width:360px'))
tablero_b('Busqueda1216Resultados.dc.html',
          'Búsqueda 16 dic · 3 · Resultado de la búsqueda avanzada: los criterios quedan como chips fijos arriba de la lista (cada uno con ×, «+2 más» y «+ Criterio»), el contador, Limpiar, Guardar (con nombre, mía o del equipo), Compartir (copia el enlace con los criterios en la dirección) y Exportar (según permiso); estados buscando, sin resultados con qué criterio quitar, error con Reintentar y muchos resultados (estado {"s":"datos|cargando|vacio|error|muchos"}, {"m":"no|guardadas|guardar|exportar|compartido"}, {"tema":"osc"})',
          shell2('dia', ['Día a día', 'Clientes'], cuerpo3, over3),
          tlogic({'s': (list(R_EST), 'datos'), 'm': (['no', 'guardadas', 'guardar', 'exportar', 'compartido'], 'no')}, None, CNT_JS + LEJ))


# =====================================================================================
# 4 · CTRL K: saltar a una ficha; «Ver todos» abre la lista filtrada
# =====================================================================================
def kit(ico, icls, t, sub, der='', on=False):
    return T('<div class="it <<o>>"><span class="ico <<c>>" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:15></span><div style="min-width:0;flex:1"><span class="el" style="display:block"><<t>></span><small class="el"><<s>></small></div><span class="ex"><<d>></span></div>',
             o='on' if on else '', c=icls, i=ico, t=t, s=sub, d=der)


def palette(texto, cuerpo, pie_extra=''):
    return T('''<div class="pk" role="dialog" aria-label="Buscar en Argos">
<div class="pin"><i:bus:18><span style="flex:1;<<st>>"><<t>></span><span class="kbd">Esc</span></div>
<div class="sc" style="max-height:560px;padding:6px 8px"><<c>></div>
<div class="pie2"><span><span class="kbd">↑</span> <span class="kbd">↓</span> moverte</span><span><span class="kbd">Enter</span> abrir</span><span><span class="kbd">Ctrl</span> <span class="kbd">Enter</span> ver en la lista</span><span style="flex:1"></span><<e>></div>
</div>''', t=texto or 'Busca un cliente, servicio, factura, pago o sección…', st='' if texto else 'color:#94A3B8', c=cuerpo, e=pie_extra)


K_REC = palette('', '<div class="gt">Abiertos hace poco</div>' + kit('user', 'ne', 'Rosa Méndez', 'CLI-00412 · Zona 1', 'Cliente', True) + kit('fac', 'ne', 'FAC-A 004601 · Hotel Posada del Valle', 'Q 3,360.00 · pendiente', 'Factura') + kit('wifi', 'ne', 'S-000412 · Casa de Rosa Méndez', 'Fibra 50 · MK Centro', 'Servicio')
                + '<div class="gt">Búsquedas guardadas</div>' + kit('marca', 'cy', 'Suspendidos +60 días en El Rosario', '7 criterios · Clientes', 'Lista') + kit('marca', 'cy', 'Para cortar mañana', 'Karla Ruiz · Clientes', 'Lista')
                + '<div class="gt">Secciones</div>' + kit('cob', 'ne', 'Cobrar', 'Cobro rápido', '') + kit('caja', 'ne', 'Caja', 'Abrir, cobros del turno y cierre', ''))
K_FAC = palette('A-4512', '<div class="gt">Facturas · 2</div>' + kit('fac', 'cy', 'FAC-A 00<span class="hl">4512</span> · Rosa Méndez', 'Serie A, número 4512 · noviembre 2026 · Q 200.00 · vencida', 'Factura', True)
                + kit('fac', 'ne', '#<span class="hl">4512</span> · Luis Coc', 'Número interno · caja sin factura · pagada', 'Factura')
                + '<div class="gt">Pagos · 1</div>' + kit('cob', 'ne', 'R-00<span class="hl">4512</span> · Colegio Belén', 'Q 450.00 · 2 oct · Caja Central', 'Pago')
                + '<div class="gt">Clientes · 3</div>' + kit('user', 'ne', 'Rosa Méndez', 'Coincide por la factura FAC-A 004512', 'Cliente') + kit('user', 'ne', 'Luis Coc', 'Coincide por la factura #4512', 'Cliente')
                + '<div class="it" style="color:#4338CA"><i:lista:15>Ver los 3 clientes en la lista<span class="ex">Ctrl Enter</span></div>',
                '<span>Facturas y pagos de <b>Redes del Valle</b></span>')
K_DIR = palette('5a calle zona 1', '<div class="gt">Clientes · 4</div>' + kit('user', 'ne', 'Rosa Méndez', 'Dirección: <span class="hl">5a Calle</span> 3-20, <span class="hl">Zona 1</span>', 'Cliente', True)
                + kit('user', 'ne', 'Marta Xicará', 'Servicio S-000530: <span class="hl">5a calle</span> 8-11 <span class="hl">zona 1</span>', 'Cliente') + kit('user', 'ne', 'Hotel Posada del Valle', 'Servicio S-000880: <span class="hl">5a Calle</span> 1-02', 'Cliente')
                + '<div class="it" style="color:#4338CA"><i:lista:15>Ver los 4 clientes en la lista<span class="ex">Ctrl Enter</span></div>'
                + '<div class="gt">Servicios · 5</div>' + kit('wifi', 'ne', 'S-000412 · Casa de Rosa Méndez', '<span class="hl">5a Calle</span> 3-20 · activo', 'Servicio') + kit('wifi', 'ne', 'S-000530 · Casa de Marta Xicará', '<span class="hl">5a calle</span> 8-11 · activo', 'Servicio')
                + '<div class="it" style="color:#4338CA"><i:lista:15>Ver los 5 servicios en la lista<span class="ex"></span></div>')
K_NADA = palette('Calle Real 99', T('<div style="padding:30px 20px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center"><span class="ico ne"><i:bus:18></span><b>Nada con «Calle Real 99»</b><span class="m2" style="max-width:420px">Ni clientes, servicios, facturas, pagos ni secciones. Revisa cómo está escrito o busca con más criterios.</span><button class="btn o sm"><i:sliders:13>Búsqueda avanzada de clientes</button></div>'))
K_EST = {'recientes': K_REC, 'fac': K_FAC, 'dir': K_DIR, 'nada': K_NADA}
cuerpo4 = head('Inicio', 'Redes del Valle', TEMA_HINT, 'Ayuda: inicio') + caja(fila_busca(''), ''.join(fila(c) for c in CLI[:6]), '')
over4 = ('<div class="velo3" style="z-index:8"></div>' + ''.join(T('<div style="display:{{k.<<i>>.v}}"><<h>></div>', i=i, h=h) for i, h in K_EST.items())
         + T('''<div class="nota" style="right:24px;bottom:24px;width:360px;display:{{notaV}}"><b>Ctrl K o Avanzada</b><div style="font-size:12.5px;line-height:1.5;margin-top:6px;color:#CBD5E1"><b style="color:#fff">Ctrl K</b> = ir directo a una ficha que ya sabes cuál es (desde cualquier pantalla). Máximo 5 por tipo.<br><b style="color:#fff">Búsqueda avanzada</b> = una lista de muchos que cumplen criterios, para trabajarla, guardarla o exportarla.<br>«Ver todos en la lista» (Ctrl Enter) pasa de una a otra con el texto ya escrito.</div></div>''')
         + nota('Qué se escribe', 'k', [('recientes', 'Vacío: recientes'), ('fac', '«A-4512»'), ('dir', '«5a calle zona 1»'), ('nada', 'Nada')], 'left:124px;bottom:24px;width:340px'))
tablero_b('Busqueda1216CtrlK.dc.html',
          'Búsqueda 16 dic · 4 · Ctrl K deja de buscar solo secciones: encuentra clientes, servicios, facturas, pagos y secciones (máximo 5 por tipo, la empresa activa y tus permisos), dice por qué coincidió, Enter abre la ficha y «Ver todos en la lista» (Ctrl Enter) abre la lista con la búsqueda puesta; vacío muestra lo abierto hace poco y las búsquedas guardadas (estado {"k":"recientes|fac|dir|nada"}, {"tema":"osc"})',
          shell2('home', ['Inicio', 'Inicio'], cuerpo4, over4),
          tlogic({'k': (list(K_EST), 'fac')}))

# =====================================================================================
# 5 · MUESTRA EN FACTURAS (mismo componente, criterios propios)
# =====================================================================================
FCOLS = 'minmax(0,1.5fr) minmax(0,1.5fr) 110px 110px 124px 40px'
FROWS = [
    ('Luis Coc', 'C-000118 · El Rosario', 'FAC-A 004433', 'serie A · núm. 4433 · octubre 2026', 'Q 300.00', '10 oct', ('er', 'alerta', 'Vencida')),
    ('Pedro Caal Tiul', 'C-000940 · El Rosario', 'FAC-A 004390', 'serie A · núm. 4390 · septiembre 2026', 'Q 450.00', '10 sep', ('er', 'alerta', 'Vencida')),
    ('Iglesia Monte Sion', 'C-000733 · El Rosario', 'FAC-A 004391', 'serie A · núm. 4391 · septiembre 2026', 'Q 660.00', '10 sep', ('er', 'alerta', 'Vencida')),
    ('Óscar Tzul', 'C-000505 · El Rosario', 'FAC-A 004436', 'serie A · núm. 4436 · octubre 2026', 'Q 520.00', '10 oct', ('wa', 'reloj', 'Parcial')),
    ('Familia Xol Maquín', 'C-001398 · El Rosario', 'FAC-A 004440', 'serie A · núm. 4440 · octubre 2026', 'Q 405.00', '10 oct', ('er', 'alerta', 'Vencida')),
    ('Marvin Choc', 'C-001250 · El Rosario', 'FAC-A 004441', 'serie A · núm. 4441 · octubre 2026', 'Q 300.00', '10 oct', ('er', 'alerta', 'Vencida')),
]


def ffila(r, seg2=None, sel=False):
    a, b, n, nd, m, v, e = r
    return T('<div class="tr" style="grid-template-columns:<<c>>;min-height:54px;<<s>>"><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<b>></span></div><div style="min-width:0"><span class="mono" style="font-size:12.5px;display:block"><<n>></span><<g>></div>'
             '<b class="num" style="text-align:right"><<m>></b><span style="font-size:13px"><<v>></span><span><<e>></span><span class="ib" aria-label="Más acciones de la factura"><i:mas:16></span></div>',
             c=FCOLS, s='background:#F5F7FF' if sel else '', a=a, b=b, n=n, g=seg2 if seg2 is not None else '<span class="m2 el" style="display:block">%s</span>' % nd, m=m, v=v, e=est(*e))


FLH = T('<div class="lh fijo" style="grid-template-columns:<<c>>"><span>Cliente</span><span>Número y periodo</span><span style="text-align:right">Saldo</span><span>Vence</span><span>Estado</span><span></span></div>', c=FCOLS)


def fbusca(texto, n_av, on=False):
    sg = seg('tf', [('t', 'Todas', None, '1,284'), ('p', 'Pendientes', None, '212'), ('v', 'Vencidas', 'alerta', '64', 'rj'), ('g', 'Pagadas', None, '980')])
    for k in 'tpvg':
        sg = sg.replace('{{tf.%s.cls}}' % k, 'on' if (k == 't') else '')
    caja_ = T('<span class="bqbox <<o>>"><i:bus:16><span class="el" style="flex:1"><<t>></span></span>', o='on' if on else '', t=texto or 'Número, serie, UUID, recibo, cliente o NIT…')
    av = T('<span class="bav <<o>>"><i:sliders:15>Búsqueda avanzada<<c>></span>', o='on' if n_av else '', c=('<span class="c">%d</span>' % n_av) if n_av else '')
    return T('<div style="display:flex;gap:8px;align-items:center"><<s>><<c>><span class="bav"><i:marca:15>Guardadas<i:chev:13></span><<a>></div>', s=sg, c=caja_, a=av)


FBARRA = T('''<div class="barc fijo"><div class="chs" style="flex:1;min-width:0"><<c>><span class="chx add"><i:mas2:12>Criterio</span></div>
<span class="cnt2"><b>38</b> facturas · saldo <b>Q 16,240.00</b></span><button class="btn g sm">Limpiar</button><button class="btn o sm"><i:marca:13>Guardar</button><button class="btn o sm"><i:compartir:13>Compartir</button><button class="btn o sm"><i:bajar2:13>Exportar</button></div>''',
           c=chx('Estado', 'Vencida o parcial') + chx('Vencida hace', '31–90 días') + chx('Zona', 'El Rosario') + chx('Saldo', '≥ Q 300'))


def fpanel():
    s1 = T('<div class="sec3"><h3><i:fac:14>La factura</h3><<a>><<b>><<c>><<d>></div>',
           a=cr('Número', fx('Interno, serie y número, UUID, recibo', False, 'bus'), True),
           b=cr('Estado', pls([('Pendiente', False, '#F59E0B'), ('Parcial', True, '#F59E0B'), ('Vencida', True, '#EF4444'), ('Pagada', False, '#22C55E'), ('Anulada', False, '#94A3B8'), ('Acreditada', False, '#94A3B8')])),
           c=cr('En la SAT', fx('Cualquiera', False)),
           d=cr('Tipo', pls([('Del periodo', False, None), ('Mora', False, None), ('Cargo único', False, None)]), True))
    s2 = T('<div class="sec3"><h3><i:cal:14>Fechas y montos<span class="nn">2</span></h3><<a>><<b>><<c>><<d>></div>',
           a=cr('Periodo', fx('Desde', False, 'cal', '48%') + fx('Hasta', False, 'cal', '48%')),
           b=cr('Vencida hace', pls([('1–30 días', False, None), ('31–60', True, None), ('61–90', True, None), ('Más de 90', False, None)]), True),
           c=cr('Saldo', fx('Q 300.00', True, None, '46%') + fx('Hasta Q', False, None, '46%'), True),
           d=cr('Emitida', fx('Desde', False, 'cal', '48%') + fx('Hasta', False, 'cal', '48%')))
    s3 = T('<div class="sec3"><h3><i:user:14>Cliente y servicio<span class="nn">1</span></h3><<a>><<b>><<c>></div>',
           a=cr('Cliente', fx('Nombre, código o NIT', False, 'bus')),
           b=cr('Zona del servicio', fx('El Rosario', True), True),
           c=cr('Router o plan', fx('Todos', False), True))
    return T('''<aside class="sl" role="dialog" aria-label="Búsqueda avanzada de facturas">
 <div class="ph2"><span class="ico cy" style="width:40px;height:40px;border-radius:12px"><i:sliders:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">Búsqueda avanzada de facturas</b><div class="m2">El mismo panel que en Clientes, con lo de las facturas</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1"><<s>></div>
 <div class="pf"><button class="btn g sm">Limpiar</button><button class="btn o sm"><i:marca:13>Guardar…</button><span style="flex:1"></span><button class="btn p" style="min-width:170px;justify-content:center"><i:check:14>Ver 38 facturas</button></div>
</aside>''', s=s1 + s2 + s3)


F_NUM = (ffila(('Rosa Méndez', 'CLI-00412 · Zona 1', 'FAC-A 00<span class="hl">4512</span>', '', 'Q 200.00', '10 nov', ('er', 'alerta', 'Vencida')), coi('Número del DTE', 'sello', 'serie A · número <span class="hl">4512</span> · noviembre 2026'), sel=True)
         + ffila(('Luis Coc', 'C-000118 · El Rosario', '#<span class="hl">4512</span>', '', 'Q 0.00', '10 sep', ('ok', 'check', 'Pagada')), coi('Número interno', 'fac', 'caja sin factura · septiembre 2026'))
         + ffila(('Comercial El Progreso, S.A.', 'C-000330 · Centro', 'FAC-A 001876', '', 'Q 0.00', '10 ago', ('ne', 'nc', 'Acreditada')), coi('Mikrowisp', 'traer', 'factura migrada n.º <span class="hl">4512</span>')))
FE = {
    'datos': caja(fbusca('', 4), ''.join(ffila(r) for r in FROWS), pag(texto='Mostrando <b class="num">1–38</b> de <b class="num">38</b>', ant=False, sig=False), FBARRA, lh=FLH),
    'panel': caja(fbusca('', 4), ''.join(ffila(r) for r in FROWS), pag(texto='Mostrando <b class="num">1–38</b> de <b class="num">38</b>', ant=False, sig=False), FBARRA, lh=FLH),
    'numero': caja(fbusca('4512', 0, True), F_NUM, pag(texto='<b class="num">3</b> facturas con «4512»', ant=False, sig=False), '', lh=FLH),
}
cuerpo5 = head('Facturas', 'Redes del Valle · avisos de cobro emitidos, vencidos y anulados', '<button class="btn o"><i:fac:15>Facturación del mes</button>' + TEMA_HINT, 'Ayuda: facturas') + blk('s', list(FE), FE)
over5 = (T('<div style="display:{{s.panel.v}}"><div class="velo3"></div><<p>></div>', p=fpanel())
         + nota('Facturas', 's', [('datos', 'Con criterios'), ('panel', 'Panel abierto'), ('numero', 'Buscar «4512»')], 'left:124px;bottom:24px;width:340px'))
tablero_b('Busqueda1216Facturas.dc.html',
          'Búsqueda 16 dic · 5 · Muestra en Facturas: la misma caja busca por cualquier número (DTE, interno, UUID, recibo, Mikrowisp) diciendo cuál coincidió, y el mismo panel de búsqueda avanzada con criterios de facturas (estado, SAT, tipo, periodo, vencida hace, saldo, emitida, cliente, zona, router o plan); chips, contador con el saldo total, Guardar, Compartir y Exportar (estado {"s":"datos|panel|numero"}, {"tema":"osc"})',
          shell2('fac', ['Facturación', 'Facturas'], cuerpo5, over5),
          tlogic({'s': (list(FE), 'datos')}))

# =====================================================================================
# 6 · ALCANCE: hasta dónde llevar la búsqueda avanzada
# =====================================================================================
Y = '<span class="ya">YA</span>'
P = '<span class="ped" style="font-size:10px">◆</span>'


def gcard(ico, tit, fase, items, nota_=''):
    return T('<div class="gcard"><h3><span class="ico cy" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><<t>><span style="flex:1"></span><<f>></h3><ul><<it>></ul><<n>></div>',
             i=ico, t=tit, f=fase, it=''.join('<li>%s</li>' % x for x in items), n=('<div class="m2" style="font-size:12px">%s</div>' % nota_) if nota_ else '')


FASE = lambda n, t: '<span class="est %s">%s</span>' % ('ok' if n == 1 else ('cy' if n == 2 else 'ne'), t)
CARDS = (gcard('usuarios', 'Clientes', FASE(1, 'Primero'), [
    'Caja: nombre, código, NIT o DPI, teléfono, correo, usuario PPPoE, IP ' + Y + '; <b>dirección</b> y <b>número de factura o recibo</b> ' + P,
    'Por qué coincidió en cada fila ' + P,
    'Zona, router, plan, estado del servicio, deuda vencida sí o no, promesa sí o no, empresa ' + Y,
    'Dirección contiene, tipo de servicio, alta del servicio, cliente desde, saldo (rango), antigüedad de la deuda, paga con, con o sin correo o teléfono, datos propios ' + P,
    'Guardar, compartir por enlace y exportar ' + P], 'Reemplaza «Más filtros». Las pestañas Todos, Al día, Con deuda y Suspendidos quedan como atajos; las 4 tarjetas de arriba salen porque hacen lo mismo (pregunta 8).')
         + gcard('fac', 'Facturas', FASE(2, 'Segundo'), [
             'Caja por cualquier número: interno, serie y número del DTE, UUID, recibo, Mikrowisp; cliente o NIT ' + P,
             'Estado, pestaña, SAT, tipo, periodo, cliente y servicio ' + Y,
             'Vencida hace, saldo (rango), emitida entre, zona, router o plan del servicio ' + P,
             'Contador con el saldo total de lo encontrado ' + P], 'Hoy GET /facturas no tiene búsqueda por texto.')
         + gcard('cob', 'Pagos', FASE(2, 'Segundo'), [
             'Caja: recibo, boleta o referencia, cliente, número de la factura que pagó ' + P,
             'Fecha, método, caja o cajero, comprobante, SAT (ya propuestos en Pagos1216Lista)',
             'Monto (rango), estado (registrado, anulado), quién cobró, origen (caja, portal, banco, Iris) ' + P,
             'Contador con el total cobrado'], 'Se suma a la propuesta de Pagos del 16 dic sin cambiarla.')
         + gcard('wifi', 'Servicios', FASE(3, 'Después'), [
             'Caja: código, dirección del servicio, usuario PPPoE, IP, MAC, serie de la ONU ' + P,
             'Estado, router, plan, tipo de servicio, empresa, conectado ahora sí o no',
             'Sin conexión hace más de N días, con equipo en comodato, punto de acceso o puerto PON, con plan temporal ' + P], 'Útil para técnicos y soporte; se hace cuando Clientes y Facturas estén probados.'))
REGLAS = T('''<div class="gcard" style="grid-column:1/-1"><h3><i:info:16>Reglas que valen en las cuatro</h3><ul>
<li><b>Un solo componente</b> (caja, botón «Búsqueda avanzada», panel lateral, chips, contador, Guardar, Compartir, Exportar); cambia solo la lista de criterios.</li>
<li><b>Todos los criterios se cumplen a la vez</b> (Y). Dentro de un criterio, varias opciones valen como «o» (Suspendido o Limitado).</li>
<li><b>Siempre la empresa activa y el alcance del usuario</b>: un cajero con alcance de una zona nunca encuentra clientes, facturas ni pagos de otra, ni por número.</li>
<li><b>La dirección del navegador lleva los criterios</b>: «Atrás» vuelve a la misma búsqueda y «Compartir» copia ese enlace.</li>
<li><b>Ctrl K</b> = saltar a una ficha (máximo 5 por tipo); <b>avanzada</b> = trabajar con una lista. «Ver todos en la lista» une las dos.</li>
<li><b>Exportar</b> pide su permiso por lista (clientes.exportar, facturas.exportar, pagos.exportar ◆) y queda en la bitácora; más de 5,000 filas llega como aviso cuando está listo.</li></ul></div>''')
cuerpo6 = (head('Búsqueda avanzada en Argos', 'Hasta dónde llega: qué criterios tiene cada lista, qué ya existe (YA) y qué falta en la API (◆)', TEMA_HINT, 'Ayuda: búsqueda')
           + '<section class="isla pan" style="flex:1;min-height:0"><div class="sc" style="flex:1;padding:16px 18px"><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">' + CARDS + REGLAS + '</div></div></section>')
tablero_b('Busqueda1216Alcance.dc.html',
          'Búsqueda 16 dic · 6 · Hasta dónde llevar la búsqueda avanzada: Clientes primero, Facturas y Pagos después, Servicios al final; criterios de cada una, lo que ya existe (YA) y lo que falta en la API (◆), y las reglas comunes (Y entre criterios, empresa y alcance, enlace, Ctrl K, exportar) ({"tema":"osc"})',
          shell2('dia', ['Día a día', 'Búsqueda avanzada'], cuerpo6, ''),
          tlogic({'x': (['a'], 'a')}))

# =====================================================================================
# 7 · TELÉFONO
# =====================================================================================
def mcli(nom, cod, linea, estado_):
    return T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<n>></b><<e>></div><span class="m2 el"><<c>></span><div class="mcoi"><<l>></div></div>', n=nom, c=cod, l=linea, e=estado_)


MBUS = lambda t, on=False: T('<div style="padding:0 12px 8px;flex:0 0 auto"><span class="bqbox <<o>>" style="height:44px"><i:bus:16><span class="el" style="flex:1"><<t>></span></span></div>', o='on' if on else '', t=t or 'Nombre, NIT, teléfono, dirección, factura…')
MFILB = T('<div class="mfil2"><span class="mbt2 bav on" style="height:40px"><i:sliders:15>Filtros<span class="c">7</span></span><span class="bav" style="height:40px"><i:marca:15>Guardadas</span><span style="flex:1"></span><span class="cnt2" style="align-self:center"><b>37</b> clientes</span></div>')
MCHS = '<div class="mchs">' + chx('Dirección', 'aldea el rosario') + chx('Estado', 'Suspendido') + chx('Deuda', '+60 días') + '</div>'
MLISTA = ('<div class="mcd">' + mcli('Luis Coc', 'C-000118 · debe Q 600.00 · 74 días', coi('Dirección', 'pin', HL('Aldea El Rosario') + ', lote 14'), chip('er', 'corte', 'Suspendido'))
          + mcli('Heidy Johana Velásquez', 'C-001377 · debe Q 450.00 · 66 días', coi('Dirección', 'pin', HL('Aldea El Rosario') + ', km 4'), chip('er', 'corte', 'Suspendido'))
          + mcli('Pedro Caal Tiul', 'C-000940 · debe Q 1,050.00 · 128 días', coi('Dirección', 'pin', HL('Aldea El Rosario') + ', escuela'), chip('er', 'corte', 'Suspendido'))
          + mcli('Tienda Doña Chepita', 'C-000612 · debe Q 880.00 · 95 días', coi('Servicio S-000655', 'pin', HL('Aldea El Rosario')), chip('er', 'corte', 'Suspendido · 2')) + '</div>' + MPAG.replace('51–100', '1–37').replace('1,284', '37'))
MFAC = (T('<div class="hit" style="margin:0 0 4px;flex-direction:column;align-items:stretch;gap:8px"><div style="display:flex;gap:10px;align-items:center"><span class="ico cy" style="width:34px;height:34px"><i:fac:16></span><div style="flex:1;min-width:0"><b>FAC-A 004512</b><div class="m2">Rosa Méndez · Q 200.00</div></div><<e>></div><div style="display:flex;gap:8px"><button class="btn o sm" style="flex:1;justify-content:center">Ir al cliente</button><button class="btn p sm" style="flex:1;justify-content:center">Abrir factura</button></div></div>', e=chip('er', 'alerta', 'Vencida'))
        + '<div class="mcd">' + mcli('Rosa Méndez', 'CLI-00412 · Zona 1', coi('Factura', 'fac', 'FAC-A 00' + HL('4512') + ' · DTE'), chip('ok', 'check', 'Activo'))
        + mcli('Luis Coc', 'C-000118 · El Rosario', coi('Factura', 'fac', '#' + HL('4512') + ' · número interno'), chip('wa', 'gauge', 'Limitado'))
        + mcli('Colegio Belén', 'C-000951 · Zona 2', coi('Recibo', 'cob', 'R-00' + HL('4512')), chip('ok', 'check', 'Activo · 2')) + '</div>')
MVACIO = T('<div class="mcd" style="align-items:center;text-align:center;padding:26px 16px;gap:8px"><span class="ico ne"><i:filtro:18></span><b>Ningún cliente con los 7 filtros</b><span class="m2">Quitando «Correo: sin correo» saldrían 12.</span><button class="btn o sm">Quitar ese filtro</button><button class="btn g sm">Limpiar todo</button></div>')


def msec(t, cuerpo, n=''):
    return T('<div style="display:grid;gap:8px;padding:12px 16px;border-top:1px solid #F1F5F9"><b style="font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:#64748B;display:flex;gap:6px;align-items:center"><<t>><span style="flex:1"></span><<n>></b><<c>></div>', t=t, c=cuerpo, n=('<span class="est cy">%s</span>' % n) if n else '')


MSHEET = T('''<div class="msheet"><header style="display:flex;align-items:center;gap:10px;padding:14px 14px 10px;flex:0 0 auto"><span class="f ci" style="width:38px;height:38px"><i:cerrar:18></span><b style="flex:1;font-size:17px">Filtros</b><button class="btn g sm">Limpiar</button></header>
<div class="sc" style="flex:1"><<s>></div>
<div class="mbar" style="display:flex"><button class="btn o"><i:marca:15>Guardar</button><button class="btn p" style="flex:2">Ver 37 clientes</button></div></div>''',
           s=msec('Dónde', fx('aldea el rosario', True, 'bus') + fx('Zona: El Rosario, San Pedro', True), '2') + msec('Servicio', pls([('Activo', False, '#22C55E'), ('Limitado', False, '#F59E0B'), ('Suspendido', True, '#EF4444'), ('Retirado', False, '#94A3B8')]) + fx('Tipo de servicio: todos', False) + fx('Plan: todos', False), '1')
           + msec('Cuenta', fx('Saldo desde Q 300.00', True) + pls([('1–30 días', False, None), ('31–60', False, None), ('61–90', True, None), ('Más de 90', True, None)]) + op3(['Da igual', 'Con promesa', 'Sin promesa'], 'Sin promesa'), '3')
           + msec('Contacto y datos', op3(['Da igual', 'Con correo', 'Sin correo'], 'Sin correo') + fx('Cliente desde: cualquier fecha', False), '1'))
MP = {
    'lista': MBUS('') + MFILB + MCHS + '<div class="sc" style="flex:1;padding:0 12px;display:flex;flex-direction:column;gap:10px">' + MLISTA + '</div>',
    'factura': MBUS('A-4512', True) + '<div class="sc" style="flex:1;padding:0 12px;display:flex;flex-direction:column;gap:10px">' + MFAC + '</div>',
    'filtros': MBUS('') + MFILB + MCHS + '<div class="sc" style="flex:1;padding:0 12px">' + MLISTA + '</div>',
    'vacio': MBUS('') + MFILB.replace('<b>37</b>', '<b>0</b>') + MCHS + '<div class="sc" style="flex:1;padding:0 12px">' + MVACIO + '</div>',
}
mcuerpo = ''.join(T('<div style="display:{{p.<<i>>.v}};flex-direction:column;flex:1;min-height:0;position:relative"><<h>></div>', i=i, h=h) for i, h in MP.items())
tablero_b('Busqueda1216Movil.dc.html',
          'Búsqueda 16 dic · 7 · Teléfono: la búsqueda queda fija arriba; «Filtros (7)» abre la hoja de criterios a pantalla completa con «Ver 37 clientes» fijo abajo; los chips se ven debajo y cada tarjeta dice por qué coincidió; la factura exacta sale primero con «Abrir factura» (estado {"p":"lista|factura|filtros|vacio"}, {"tema":"osc"})',
          mfr(mtop('Clientes', 'Día a día', TEMA_HINT), '<div style="display:flex;flex-direction:column;flex:1;min-height:0;margin:0 -12px">' + mcuerpo + '</div>', '', 'cli', T('<div style="display:{{p.filtros.v}}"><<s>></div>', s=MSHEET)),
          tlogic({'p': (list(MP), 'lista')}), movil=True)

MFF = ('<div class="mcd">' + ''.join(T('<div class="ml"><div style="display:flex;gap:8px"><b style="flex:1" class="el"><<a>></b><b class="num"><<m>></b></div><div style="display:flex;gap:8px;align-items:center"><span class="m2 el mono" style="flex:1"><<n>> · vence <<v>></span><<e>></div></div>', a=a, n=n, m=m, v=v, e=est(*e)) for a, b, n, nd, m, v, e in FROWS[:5]) + '</div>')
MFSHEET = MSHEET.replace('Ver 37 clientes', 'Ver 38 facturas').replace(MSHEET[MSHEET.find('<div class="sc" style="flex:1">'):MSHEET.find('<div class="mbar"')], '<div class="sc" style="flex:1">'
                                                                                                                                                       + msec('La factura', fx('Número, serie, UUID o recibo', False, 'bus') + pls([('Pendiente', False, '#F59E0B'), ('Parcial', True, '#F59E0B'), ('Vencida', True, '#EF4444'), ('Pagada', False, '#22C55E'), ('Anulada', False, '#94A3B8')]), '1')
                                                                                                                                                       + msec('Fechas y montos', pls([('1–30 días', False, None), ('31–60', True, None), ('61–90', True, None), ('Más de 90', False, None)]) + fx('Saldo desde Q 300.00', True), '2')
                                                                                                                                                       + msec('Cliente y servicio', fx('Zona: El Rosario', True) + fx('Cliente: cualquiera', False), '1') + '</div>')
MFP = {
    'lista': MBUS('').replace('Nombre, NIT, teléfono, dirección, factura…', 'Número, serie, UUID, cliente…') + MFILB.replace('7', '4').replace('<b>37</b>&nbsp;clientes', '<b>38</b> · Q 16,240.00') + '<div class="mchs">' + chx('Estado', 'Vencida o parcial') + chx('Vencida', '31–90 días') + '</div><div class="sc" style="flex:1;padding:0 12px">' + MFF + '</div>',
}
MFP['filtros'] = MFP['lista']
mfcuerpo = ''.join(T('<div style="display:{{p.<<i>>.v}};flex-direction:column;flex:1;min-height:0;position:relative"><<h>></div>', i=i, h=h) for i, h in MFP.items())
tablero_b('Busqueda1216FacturasMovil.dc.html',
          'Búsqueda 16 dic · 7 · Teléfono en Facturas: la misma búsqueda fija, «Filtros (4)» con los criterios de facturas, chips y el contador con el saldo total (estado {"p":"lista|filtros"}, {"tema":"osc"})',
          mfr(mtop('Facturas', 'Facturación', TEMA_HINT), '<div style="display:flex;flex-direction:column;flex:1;min-height:0;margin:0 -12px">' + mfcuerpo + '</div>', '', 'mas', T('<div style="display:{{p.filtros.v}}"><<s>></div>', s=MFSHEET)),
          tlogic({'p': (list(MFP), 'lista')}), movil=True)


# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    d['pages'] = [p_ for p_ in d['pages'] if p_.get('id') != 'busqueda_1216'] + [{'id': 'busqueda_1216', 'name': 'Búsqueda avanzada 16 dic (por aprobar)'}]
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'busqueda_1216', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    moviles = [b for b in BOARDS if b[2]]
    for i, (fn, titulo, _m) in enumerate(moviles):
        d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'busqueda_1216', 'title': titulo, 'w': 390, 'x': 1360, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
