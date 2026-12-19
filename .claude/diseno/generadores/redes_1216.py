# Redes · PROPUESTA (pendiente de aprobación del PM, 16 dic 2026). Nada de esto es regla todavía.
# Pedido del PM: «esa vista se puede mejorar y organizar de una mejor manera», más su reporte anterior: «cuando quiero
# agregar 1 pool no identifica si ya está agregado, además que si agrego el pool la calculadora podría rellenar los campos
# de gw, primer y última ip; ahora mismo cuando guardo la misma red solo devuelve un error pero no indica por qué».
# Captura real del PM (antes): capturas/redes-1216/antes/antes-pm-1280.png (pestaña «Red e IPs» del router: ~30 avisos
# amarillos, uno o dos por plan; Redes IPv4 angosta; IPv6 casi vacío; Red de acceso suelta; «Cómo funciona IPv6» fijo).
# Sistema visual de auditoria-2026-11-30.md (paleta viva, pestañas segmentadas dentro de la tarjeta, un nivel de tarjeta,
# alertas con barra, confirmación de 4 niveles), isla dinámica y marco de hoy (encabezado de dos cápsulas; en el teléfono,
# la cápsula de navegación y la acción fija).
#
#   Redes1216RouterRed(+Movil)  Ficha del router › «Red e IPs»: resumen arriba, UN aviso agrupado de IPv6, secciones
#                               IPv4 · IPv6 · Red de acceso, lista con barra de uso legible y vista rápida al lado
#   Redes1216AgregarRed         «Agregar red» en panel lateral: calculadora que rellena gateway, primera y última IP,
#                               aviso de red repetida o traslapada antes de guardar, error con su motivo, editar con IPs fuera
#                               y «Agregar bloque IPv6» con sus dos pools (desde el aviso agrupado)
#   Redes1216Direcciones        Red › Direcciones IP: todas las redes agrupadas por router, filtros por estado y vista rápida
#   Redes1216AntesDespues       comparativo: la captura del PM y qué cambia
#
# Estados (render.js): en todos {"tema":"osc"} oscuro, {"notas":"no"} oculta anotaciones y preguntas,
# {"e":"ok|vacio|error|cargando|agotada"} y {"pm":"todo|lectura"}. Cada tablero lista sus estados en su caja.
# Uso: python3 redes_1216.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 redes_1216.py
import os
import json
import base64
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de conta_b5b10.py hasta «B5 · ANULAR» (que a su vez trae pendientes_1203.py): encabezado de dos cápsulas,
# isla dinámica, marco del teléfono, alertas, chips, listas con sus 4 estados, menú ⋯, panel lateral, modo oscuro.
_src = open(os.path.join(_GEN, 'conta_b5b10.py')).read()
exec(_src.split('# =====================================================================================\n# B5 · ANULAR')[0])
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

for _k, _v in {
    'pool': '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>',
    'gestion': '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    'repetida': '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    'cruce': '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>',
    'chev': '<path d="m6 9 6 6 6-6"/>',
    'chevu': '<path d="m18 15-6-6-6 6"/>',
}.items():
    ic.setdefault(_k, _v)

ROUTER = 'MK Centro'

CSS_R = CSS_B + '''
.uso{display:flex;flex-direction:column;gap:5px;min-width:0}
.uso .t{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12.5px;color:#475569}
.uso .t b{font-size:14.5px;color:#0F172A;font-variant-numeric:tabular-nums}
.uso .br{height:8px;border-radius:99px;background:#E7EAEE;overflow:hidden}
.uso .br i{display:block;height:100%;border-radius:99px;background:#4F46E5}
.uso .br i.wa{background:#F59E0B}.uso .br i.er{background:#EF4444}.uso .br i.ne{background:#CBD5E1}
.osc .uso .t{color:#94A3B8}.osc .uso .t b{color:#F1F5F9}.osc .uso .br{background:#222A40}.osc .uso .br i{background:#818CF8}
.osc .uso .br i.wa{background:#FBBF24}.osc .uso .br i.er{background:#F87171}
.franja{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:0 18px 12px;flex:0 0 auto}
.tile{background:#F3F5F7;border-radius:14px;padding:10px 14px;display:flex;flex-direction:column;gap:6px;min-width:0}
.tile .tt{font-size:12px;color:#64748B;display:flex;align-items:center;gap:6px;font-weight:600}
.tile .vv{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.1}
.tile .vv small{font-size:12.5px;font-weight:500;color:#64748B}
.osc .tile{background:#0F1424}.osc .tile .tt,.osc .tile .vv small{color:#94A3B8}
.agr{margin:0 18px 12px;border-radius:14px;background:#FFFBEB;border:1px solid #FDE68A;box-shadow:inset 4px 0 0 #F59E0B;padding:12px 14px 12px 18px;display:flex;flex-direction:column;gap:10px;flex:0 0 auto;color:#78350F;font-size:13px}
.agr .fila{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.agr .ai{width:26px;height:26px;border-radius:999px;background:#FEF3C7;color:#B45309;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.agr .lst{border-top:1px solid #FDE68A;padding-top:10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.agr .gp{background:#fff;border:1px solid #FDE68A;border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;color:#334155}
.agr .pl{display:flex;flex-wrap:wrap;gap:5px}.agr .pl span{font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:#F1F5F9;color:#334155}
.osc .agr{background:rgba(245,158,11,.08);border-color:rgba(245,158,11,.35);color:#FCD34D;box-shadow:inset 4px 0 0 #FBBF24}
.osc .agr .ai{background:rgba(245,158,11,.16);color:#FCD34D}.osc .agr .lst{border-color:rgba(245,158,11,.3)}
.osc .agr .gp{background:#121828;border-color:#2A3350;color:#CBD5E1}.osc .agr .pl span{background:#1E2440;color:#CBD5E1}
.vr{width:372px;flex:0 0 auto;border-left:1px solid #EEF0F5;display:flex;flex-direction:column;min-height:0}
.osc .vr{border-color:#1E2638}
.mapa{display:grid;grid-template-columns:repeat(32,1fr);gap:2px}
.mapa i{display:block;aspect-ratio:1;border-radius:2px;background:#E2E8F0}
.mapa i.a{background:#4F46E5}.mapa i.g{background:#0891B2}.mapa i.r{background:#F59E0B}.mapa i.s{background:#EF4444}
.osc .mapa i{background:#222A40}.osc .mapa i.a{background:#818CF8}
.calc{border:1px solid #C7D2FE;background:#F5F7FF;border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.calc .g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 14px}
.calc .g3 span{display:flex;flex-direction:column;font-size:11.5px;color:#64748B;font-weight:600}
.calc .g3 b{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;color:#0F172A;font-weight:600}
.osc .calc{background:rgba(129,140,248,.08);border-color:#2A3350}.osc .calc .g3 b{color:#E2E8F0}.osc .calc .g3 span{color:#94A3B8}
.rell{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;letter-spacing:.02em;color:#0E7490;background:#CFFAFE;border-radius:999px;padding:1px 7px}
.osc .rell{background:rgba(34,211,238,.14);color:#67E8F9}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.gph{display:grid;gap:12px;padding:9px 18px;background:#F8FAFC;border-bottom:1px solid #EEF0F5;align-items:center;font-size:13px;font-weight:700}
.osc .gph{background:#0F1524;border-color:#1E2638}
.ayu{border:1px dashed #C7D2FE;border-radius:12px;padding:10px 12px;font-size:12.5px;line-height:1.5;color:#334155;background:#fff}
.osc .ayu{background:#0F1524;border-color:#2A3350;color:#CBD5E1}
.blq{display:flex;height:14px;border-radius:8px;overflow:hidden;background:#E7EAEE}
.blq i{display:block;height:100%}.osc .blq{background:#222A40}
.vlan{display:grid;grid-template-columns:110px minmax(0,1.2fr) minmax(0,1.3fr) minmax(0,1fr) 120px 34px;gap:12px;padding:12px 18px;border-bottom:1px solid #F1F5F9;align-items:center;font-size:13px}
.osc .vlan{border-color:#1A2235}
.cmp{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:16px;flex:1;min-height:0}
.cmp img{width:100%;border-radius:12px;border:1px solid #E2E8F0;display:block}
.cmp ol{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:10px;font-size:13.5px;line-height:1.5}
'''

EXTRA_R = EXTRA + " out.agOn = (st.e || 'ok') === 'agotada' ? 'flex' : 'none'; if ((st.e || 'ok') === 'agotada') { out.e.ok.v = 'flex'; out.okF = 'flex'; out.okB = 'block'; out.okI = 'inline'; }"


def tablero_r(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_R, movil=movil)


def uso(pct, usadas, total, libres, cls='', ancho=None):
    """Barra de uso legible: el porcentaje grande, «usadas de total» y las libres; el estado va en su chip, no en el color."""
    w = ancho if ancho is not None else pct
    return T('<div class="uso"><div class="t"><b style="white-space:nowrap"><<p>> %</b><span class="el"><<u>> de <<t>> · <b style="font-size:12.5px"><<l>></b> libres</span></div><div class="br"><i class="<<c>>" style="width:<<w>>%"></i></div>'
             ''+'</div>', p=pct, u=usadas, t=total, l=libres, c=cls, w=max(w, 1))


EST = {'ok': ('ok', 'check', 'Con espacio'), 'casi': ('wa', 'alerta', 'Casi llena'), 'ago': ('er', 'x', 'Agotada'), 'nueva': ('ne', 'info', 'Sin usar')}
TIPO = {'cli': ('nf', 'usuarios', 'Clientes'), 'pub': ('cy', 'globo', 'Pública'), 'ges': ('ne', 'gestion', 'Gestión')}

# (cidr, nombre, tipo, entrega, gw, pct, usadas, total, libres, barra, estado)
REDES = [
    ('10.20.8.0/24', 'Clientes Chimaltenango', 'cli', 'Pool', '10.20.8.1', 100, '253', '253', '0', 'er', 'ago'),
    ('10.20.9.0/24', 'Ampliación norte', 'cli', 'Pool', '10.20.9.1', 92, '233', '253', '20', 'wa', 'casi'),
    ('10.20.4.0/22', 'Clientes fibra', 'cli', 'Pool', '10.20.4.1', 78, '796', '1,021', '225', '', 'ok'),
    ('190.56.12.64/27', 'IP fija pública', 'pub', 'Estático', '190.56.12.65', 66, '19', '29', '10', '', 'ok'),
    ('172.16.40.0/24', 'Radios y antenas', 'ges', 'Estático', '172.16.40.1', 24, '61', '253', '192', '', 'ok'),
    ('100.64.20.0/23', 'CGNAT respaldo', 'cli', 'Pool', '100.64.20.1', 8, '41', '509', '468', '', 'ok'),
    ('10.20.12.0/24', 'Clientes Tecpán', 'cli', 'Pool', '10.20.12.1', 0, '0', '253', '253', 'ne', 'nueva'),
]
COLS = 'minmax(0,1.1fr) 112px minmax(0,1.6fr) 124px 34px'


def fila_red(r, sel=False, router=False, cols=COLS):
    cidr, nom, tp, ent, gw, pct, us, tot, lib, bc, est = r
    tipo = chip(*TIPO[tp]) + (' ' + ped('') if tp == 'ges' else '')
    return T('''<div class="lr <<on>>" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="mnum" style="font-size:13.5px"><<cidr>></b><span class="sub2 el"><<nom>> · <<ent>></span></div>
<div style="min-width:0;display:flex;gap:4px;align-items:center"><<tipo>></div>
<<u>><div><<e>></div><<mas>></div>''', on='on' if sel else '', c=cols, cidr=cidr, nom=nom + (f' · {router}' if router else ''), tipo=tipo, ent=ent, gw=gw,
             u=uso(pct, us, tot, lib, bc), e=chip(*EST[est]), mas=MAS)


def mapa_mini(seed=7, asig=0.78):
    h = ''
    for k in range(128):
        if k == 1:
            cls = 'g'
        elif k in (0, 127):
            cls = 'r'
        elif k in (23, 61, 98):
            cls = 's'
        else:
            cls = 'a' if ((k * seed) % 100) / 100 < asig else ''
        h += f'<i class="{cls}"></i>'
    return '<div class="mapa">' + h + '</div>'


def vista_rapida():
    return T('''<aside class="vr" aria-label="Vista rápida de la red">
 <div style="padding:14px 16px 10px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid #EEF0F5">
  <div style="display:flex;align-items:flex-start;gap:8px"><div style="flex:1;min-width:0"><b class="mono" style="font-size:17px">10.20.4.0/22</b><span class="sub2">Clientes fibra · <<r>></span></div><button class="ib" aria-label="Editar la red" title="Editar"><i:edit:16></button><button class="ib" aria-label="Cerrar vista rápida"><i:cerrar:16></button></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap"><<c1>><<c2>></div>
 </div>
 <div class="sc" style="flex:1;padding:12px 16px;display:flex;flex-direction:column;gap:12px">
  <<u>>
  <span class="m2">Además, <b class="num">2</b> reservadas: el gateway y la que queda fuera del rango.</span>
  <div><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span class="mini" style="flex:1">Mapa · 10.20.4.0 – 10.20.4.127</span><button class="lnk">Ver completo</button></div><<mp>>
  <div class="leyb" style="margin-top:6px;font-size:11.5px"><span><i style="background:#4F46E5"></i>Usada</span><span><i style="background:#E2E8F0"></i>Libre</span><span><i style="background:#0891B2"></i>Gateway</span><span><i style="background:#F59E0B"></i>Reservada</span><span><i style="background:#EF4444"></i>Suspendido</span></div></div>
  <div><<k1>><<k2>><<k3>><<k4>></div>
 </div>
 <div class="pf" style="gap:8px"><button class="btn o sm"><i:usuarios:14>Ver sus 796 servicios <<pd>></button><span style="flex:1"></span><button class="btn g sm"><i:mover:14>Mover</button></div>
</aside>''', r=ROUTER, c1=chip(*TIPO['cli']), c2=chip(*EST['ok']), u=uso(78, '796', '1,021', '225'), mp=mapa_mini(),
             k1=kv('Gateway', '<span class="mono">10.20.4.1</span>'), k2=kv('Se entrega', '<span class="mono">10.20.4.2 – 10.20.7.254</span>'),
             k3=kv('DNS', '<span class="mono">1.1.1.1 · 8.8.8.8</span>'), k4=kv('Planes que la usan', 'Fibra 50, Fibra 100 y 4 más'), pd=ped('filtro'))


# ---------------------------------------------------------------- piezas de la ficha del router
CAB_ROUTER = T('''<section class="isla" style="display:flex;align-items:center;gap:12px;padding:12px 16px;flex:0 0 auto">
 <span class="ico ne"><i:router:20></span><div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:18px"><<r>></b><<c1>><<c2>><<c3>></div><span class="m2">RouterOS 7.24.5 · host 10.10.0.1 · NAS 10.10.0.1</span></div>
 <button class="btn o sm"><i:onda:14>Probar conexión</button><button class="btn o sm"><i:edit:14>Editar</button><button class="ib" aria-label="Más acciones"><i:puntos:16></button>
</section>''', r=ROUTER, c1=chip('ok', 'check', 'En línea'), c2=chip('nf', 'plug', 'PPPoE'), c3=chip('cy', 'escudo', 'RADIUS'))

TABS_FICHA = tabs([('home', 'Resumen'), ('plug', 'Conexión'), ('net', 'Red e IPs'), ('gauge', 'Velocidad'), ('usuarios', 'Servicios'), ('hist', 'Bitácora de comandos')], 2)

FRANJA = T('''<div style="display:{{okB}}"><div class="franja">
 <div class="tile"><span class="tt"><i:net:14>IPv4</span><span class="vv">1,403 <small>de 2,551 usadas</small></span><<u>></div>
 <div class="tile"><span class="tt"><i:alerta:14>Redes llenas</span><span class="vv">2 <small>de 7 redes</small></span><span style="display:flex;gap:6px;flex-wrap:wrap"><<a>><<b>></span></div>
 <div class="tile"><span class="tt"><i:globo:14>IPv6</span><span class="vv" style="font-size:15px;padding-top:3px">Falta configurar</span><span style="display:flex;gap:6px;flex-wrap:wrap"><<c>><span class="m2">15 de 17 planes sin IPv6</span></span></div>
 <div class="tile"><span class="tt"><i:vlan:14>Red de acceso</span><span class="vv">2 <small>VLAN · 2 servidores PPPoE</small></span><span style="display:flex;gap:6px;flex-wrap:wrap"><<d>></span></div>
</div></div>''', u=T('<div class="uso"><div class="br"><i style="width:55%"></i></div></div>'), a=chip('er', 'x', '1 agotada'), b=chip('wa', 'alerta', '1 casi llena'),
           c=chip('wa', 'alerta', 'Sin bloque'), d=chip('ok', 'check', 'Todo enlazado'))

PLANES_A = ['CITV', 'Clínica', 'FTTH_OFFICE', 'FTTH_UP_COSO', 'PLAN 150', 'Corporativo', 'Corporativo Plus', 'Fibra 50', 'Fibra 100', 'Fibra 200', 'Hogar 30', 'Hogar 60', 'Gamer 300']
AVISO6 = T('''<div class="agr" role="status" style="display:{{okF}}">
 <div class="fila"><span class="ai"><i:alerta:14></span><div style="flex:1;min-width:280px"><b>Faltan 2 pools IPv6 para 15 planes: enlace /64 y delegación /56.</b> <span>Mientras falten, esos planes solo reciben IPv4. Un bloque IPv6 los crea los dos.</span></div>
  <span style="display:{{pmF}};gap:8px"><button class="btn p sm"><i:mas1:14>Agregar bloque IPv6</button></span>
  <button class="btn g sm" onClick="{{av.abierto.ir}}" style="display:{{av.cerrado.v}}"><i:chev:14>Ver los 15 planes</button><button class="btn g sm" onClick="{{av.cerrado.ir}}" style="display:{{av.abierto.v}}"><i:chevu:14>Ocultar los planes</button>
  <button class="ib" aria-label="Cómo funciona IPv6" title="Cómo funciona IPv6 en este router"><i:ayuda:16></button></div>
 <div class="lst" style="display:{{av.abierto.v}}">
  <div class="gp"><b style="font-size:12.5px">Enlace /64 y delegación /56 · 13 planes</b><div class="pl"><<p1>></div></div>
  <div class="gp"><b style="font-size:12.5px">Delegación /48 · 2 planes</b><div class="pl"><span>Pyme 50</span><span>Pyme 100</span></div><span class="m2">El bloque sugerido entrega /56; estos dos piden /48. Se agrega un pool /48 aparte.</span></div>
  <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center;font-size:12.5px"><span class="m2" style="flex:1">¿Este router no va a dar IPv6? Puedes apagar el aviso para él.</span><button class="lnk" style="display:{{pmB}}">No usar IPv6 en este router</button><<pd>></div>
 </div>
</div>''', p1=''.join(f'<span>{p}</span>' for p in PLANES_A), pd=ped('ajuste'))

AGOTADA = T('''<div style="display:{{agOn}};padding:0 18px 12px;flex:0 0 auto"><<a>></div>''',
            a=alerta('er', 'x', 'Fibra Chimaltenango ya no puede dar IP a servicios nuevos.', 'Sus redes 10.20.8.0/24 y 10.20.9.0/24 se llenaron. Agrega otra red o amplía una de ellas.',
                     '<button class="btn o sm" style="flex:0 0 auto"><i:mas1:13>Agregar red</button>'))

SUBSEG = T('''<div style="display:flex;align-items:center;gap:10px;padding:0 18px 12px;flex:0 0 auto;flex-wrap:wrap">
 <span class="sgm"><span class="{{s.v4.cls}}" onClick="{{s.v4.ir}}"><i:net:13> IPv4 · 7</span><span class="{{s.v6.cls}}" onClick="{{s.v6.ir}}"><i:globo:13> IPv6 · sin bloque</span><span class="{{s.acc.cls}}" onClick="{{s.acc.ir}}"><i:vlan:13> Red de acceso · 2</span></span>
 <span style="flex:1"></span>
 <span style="display:{{s.v4.v}};gap:8px;align-items:center"><span class="sgm"><span class="on">Todas</span><span>Llenas · 2</span><span>Públicas · 1</span></span><button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Agregar red</button></span>
 <span style="display:{{s.v6.v}};gap:8px"><button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Agregar bloque IPv6</button></span>
 <span style="display:{{s.acc.v}};gap:8px"><button class="btn o sm" style="display:{{pmB}}"><i:refresh:14>Detectar en el router</button><button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Nueva VLAN</button></span>
</div>''')

LISTA_V4 = bloque_lista(COLS, ['Red', 'Tipo', 'Uso', 'Estado', ''], ''.join(fila_red(r, r[0] == '10.20.4.0/22') for r in REDES),
                        vacio('net', 'Este router todavía no tiene redes IPv4', 'Sin una red, sus servicios no pueden recibir IP. Agrega la primera: escribe la red y la calculadora rellena el gateway y el rango.',
                              '<button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar red</button>'),
                        'No se pudieron leer las redes de este router.', 'El servidor no respondió (503). No se muestra ningún total ni aviso hasta leerlas.', nsk=7)

V6 = T('''<div style="display:flex;flex-direction:column;gap:12px;padding:4px 18px 16px;flex:1;min-height:0" class="sc">
 <div style="display:{{v6.sin.v}};flex-direction:column;gap:12px">
  <<vac>>
  <div class="ayu" style="align-self:center;max-width:620px"><b>Cómo funciona, en corto.</b> Tu proveedor te da un bloque (por ejemplo un /40). Argos lo parte en dos pools: <b>enlace /64</b> (la dirección del router del cliente, Framed-IPv6-Prefix) y <b>delegación /56</b> (las redes de su casa, Delegated-IPv6-Prefix). Con un /40 caben 32,768 clientes. <button class="lnk">Leer más en el manual</button></div>
 </div>
 <div style="display:{{v6.con.v}};flex-direction:column;gap:12px">
  <div style="display:flex;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b class="mono" style="font-size:15px">2001:db8:4000::/40</b><span class="sub2">De Tigo Business · 100 % repartido en pools · caben 32,768 clientes</span></div><<cb>><button class="ib" aria-label="Editar el bloque"><i:edit:16></button><button class="ib" aria-label="Más acciones del bloque"><i:puntos:16></button></div>
  <div class="blq" role="img" aria-label="Bloque: enlace 2001:db8:4000::/49, delegación 2001:db8:4080::/41"><i style="width:50%;background:#06B6D4"></i><i style="width:50%;background:#4F46E5"></i></div>
  <div class="leyb"><span><i style="background:#06B6D4"></i>Enlace /64</span><span><i style="background:#4F46E5"></i>Delegación /56</span></div>
  <div class="lh" style="grid-template-columns:minmax(0,1.3fr) 150px minmax(0,1.4fr) 34px;margin:0 -18px"><span>Pool</span><span>Entrega</span><span>Uso</span><span></span></div>
  <div class="lr" style="grid-template-columns:minmax(0,1.3fr) 150px minmax(0,1.4fr) 34px;margin:0 -18px"><div><b class="mono">2001:db8:4000::/49</b><span class="sub2">«v6-enlace» en el router</span></div><div><<c1>><span class="sub2">un /64 por cliente</span></div><<u1>><<mas>></div>
  <div class="lr" style="grid-template-columns:minmax(0,1.3fr) 150px minmax(0,1.4fr) 34px;margin:0 -18px"><div><b class="mono">2001:db8:4080::/41</b><span class="sub2">«v6-pd» en el router</span></div><div><<c2>><span class="sub2">un /56 por cliente · 256 redes en su casa</span></div><<u2>><<mas>></div>
 </div>
</div>''', vac=vacio('globo', 'Este router no entrega IPv6 todavía', 'Agrega el bloque que te dio tu proveedor y Argos crea los dos pools que piden tus planes. Mientras tanto, los servicios solo reciben IPv4.',
                     '<button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar bloque IPv6</button>'),
       cb=chip('ok', 'check', 'Listo para 17 planes'), c1=chip('cy', 'link', 'Enlace'), c2=chip('nf', 'red', 'Delegación'),
       u1=uso(1, '312', '32,768', '32,456'), u2=uso(1, '312', '32,768', '32,456'), mas=MAS)

ACC = T('''<div style="display:flex;flex-direction:column;flex:1;min-height:0">
 <div class="lh" style="grid-template-columns:110px minmax(0,1.2fr) minmax(0,1.3fr) minmax(0,1fr) 120px 34px"><span>VLAN</span><span>Por dónde llega</span><span>Servidor PPPoE</span><span>Red que entrega</span><span>Servicios</span><span></span></div>
 <div class="vlan"><div><b>VLAN 100</b><span class="sub2">ether2</span></div><div><i:olt:13> OLT Centro<span class="sub2">puerto PON 1/1/1</span></div><div><b class="mono">pppoe-fibra</b><span class="sub2">local-address 10.20.4.1 (sale del gateway)</span></div><div><b class="mono">10.20.4.0/22</b><span class="sub2">y IPv6 cuando haya bloque</span></div><b class="num">796</b><<mas>></div>
 <div class="vlan"><div><b>VLAN 200</b><span class="sub2">ether3</span></div><div><i:antena:13> Antenas norte<span class="sub2">sin OLT</span></div><div><b class="mono">pppoe-norte</b><span class="sub2">local-address 10.20.8.1</span></div><div><b class="mono">10.20.8.0/24</b><span class="sub2">10.20.9.0/24</span></div><b class="num">486</b><<mas>></div>
 <div class="pf m2" style="font-size:12.5px;margin-top:auto"><i:info:14>Cada VLAN muestra la red que entrega: así se ve de dónde sale la IP de cada servicio. Lo adoptado del router lleva candado.</div>
</div>''', mas=MAS)

CARD_RED = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><<tb>><span style="flex:1"></span></div>
 <<lec>><<fr>><<ag>><<av>>
 <<sub>>
 <div style="display:{{s.v4.v}};flex:1;min-height:0">
  <div style="display:flex;flex-direction:column;flex:1;min-width:0;min-height:0"><<l4>></div>
  <div style="display:{{okF}}"><<vr>></div>
 </div>
 <div style="display:{{s.v6.v}};flex:1;min-height:0;flex-direction:column"><<v6>></div>
 <div style="display:{{s.acc.v}};flex:1;min-height:0;flex-direction:column"><<acc>></div>
</section>''', tb=TABS_FICHA, lec=lectura('Agregar o cambiar redes necesita los permisos «redes.crear» y «redes.editar». Pídeselos a un administrador.'),
               fr=FRANJA, ag=AGOTADA, av=AVISO6, sub=SUBSEG, l4=LISTA_V4, vr=vista_rapida(), v6=V6, acc=ACC)

MENU_RED = menu_fila('m', 'right:400px;top:520px', [
    ('', 'edit', 'Editar la red', 'Nombre, gateway, rango y DNS'),
    ('', 'usuarios', 'Ver sus servicios', '796 servicios con IP de esta red'),
    ('', 'mover', 'Mover a otro router', 'Con simulación antes de mover nada'),
    '-',
    ('off', 'basura', 'Eliminar la red', 'Tiene 796 IPs en uso: muévelas o retíralas antes', '{{pmF}}')])
MENU_RED = MENU_RED.replace('{{m.m.v}}', '{{m.menu.v}}')

LOG_RR = EXTRA_R + " out.v6 = { sin: { v: (st.v6 || 'sin') === 'sin' ? 'flex' : 'none' }, con: { v: st.v6 === 'con' ? 'flex' : 'none' } };"

NOTA_RR = notas(pila([('Estados del tablero', 'm', [('no', 'Pantalla'), ('menu', 'Menú ⋯ de la red')]),
                      ('Sección', 's', [('v4', 'IPv4'), ('v6', 'IPv6'), ('acc', 'Red de acceso')]),
                      ('Aviso de IPv6', 'av', [('cerrado', 'Plegado'), ('abierto', 'Con los planes')]),
                      ('Lista', 'e', E_NOTA + [('agotada', 'Red agotada')]), ('Permiso', 'pm', PM_NOTA)])
                 + preg('avisos de IPv6', 'Hoy salen 1 o 2 avisos por plan (unos 30). ¿Uno solo agrupado por lo que falta, con la acción para crearlo y los planes desplegables?',
                        'sí, uno solo como está dibujado; con «No usar IPv6 en este router» para quien no lo usará.', 'left:130px;bottom:28px;width:430px'))

cuerpo_rr = CAB_ROUTER + CARD_RED
tablero_r('Redes1216RouterRed.dc.html',
          'Redes · Ficha del router › Red e IPs: resumen arriba, un solo aviso de IPv6 agrupado, IPv4 · IPv6 · Red de acceso, lista con barra de uso legible y vista rápida; vacío, error, cargando, red agotada y solo lectura',
          shell2('red', ['Red', 'Routers', ROUTER], cuerpo_rr, MENU_RED + NOTA_RR),
          tlogic({'m': (['no', 'menu'], 'no'), 's': (['v4', 'v6', 'acc'], 'v4'), 'av': (['cerrado', 'abierto'], 'cerrado'),
                  'e': (['ok', 'vacio', 'error', 'cargando', 'agotada'], 'ok'), 'pm': PM_IDS}, None, LOG_RR))


# =====================================================================================
# AGREGAR RED (panel lateral) · calculadora, repetida, traslapada, error con motivo, editar, bloque IPv6
# =====================================================================================
def campo_c(lab, val, req=False, ayuda='', err='', rell=False, mono=True, foco=False, ok=''):
    ph = val.startswith('~')
    v = val.lstrip('~')
    extra = ' style="border-color:#4F46E5;box-shadow:0 0 0 3px rgba(79,70,229,.15)"' if foco else ''
    return T('<div><div class="lb"><<l>><<r>><<re>></div><div class="in <<ph>> <<er>> <<mo>>"<<x>>><<v>></div><<a>></div>', l=lab, r='<span class="req">*</span>' if req else '',
             re=(' <span class="rell"><i:calc:11>Rellenado</span>' if rell else ''), ph='ph' if ph else '', er='err' if err else '', mo='mono' if mono else '', x=extra, v=v,
             a=(T('<div class="erm"><i:alerta:13><<x>></div>', x=err) if err else (T('<div class="ay" style="color:#15803D"><i:check:12> <<x>></div>', x=ok) if ok else (f'<div class="ay">{ayuda}</div>' if ayuda else ''))))


def calc(cidr, util, prim, ult, bc, masc):
    return T('''<div class="calc"><div style="display:flex;align-items:center;gap:8px"><i:calc:15:#4338CA><b style="font-size:13px;flex:1">Calculadora · <span class="mono"><<c>></span></b><span class="m2"><<u>> IP utilizables</span></div>
<div class="g3"><span>Máscara<b><<m>></b></span><span>Primera utilizable<b><<p>></b></span><span>Última utilizable<b><<l>></b></span><span>Dirección de red<b><<n>></b></span><span>Broadcast<b><<b>></b></span><span>Para clientes<b><<k>></b></span></div></div>''',
             c=cidr, u=util, m=masc, p=prim, l=ult, n=cidr.split('/')[0], b=bc, k=f'{int(util.replace(",", "")) - 1:,}')


TIPO_SEL = T('''<div><div class="lb">Para qué es<span class="req">*</span></div><div class="opc3">
<div class="orig on"><span class="rd"></span><div><b>Clientes</b><small>Se asigna sola al dar de alta</small></div></div>
<div class="orig"><span class="rd"></span><div><b>IP fija o pública</b><small>Se elige en el alta</small></div></div>
<div class="orig"><span class="rd"></span><div><b>Gestión <<pd>></b><small>Antenas y equipos propios</small></div></div></div></div>''', pd=ped(''))

RESERVA = T('<div><div class="lb">Dejar IPs al inicio para equipos</div><span class="sgm"><span class="on">Ninguna</span><span>Primeras 10</span><span>Primeras 20</span><span>Otra…</span></span><div class="ay">Lo que queda fuera del rango no se entrega a clientes.</div></div>')
MAS_OPC = T('<button class="lnk" style="align-self:flex-start"><i:chev:13> Más opciones: nombre en el router y DNS (de fábrica, los del router)</button>')


def form_red(estado):
    """Cuerpo del panel «Agregar red» según el estado de lo escrito."""
    dest = T('<div><div class="lb">Router</div><div class="in" style="background:#F8FAFC"><i:router:16:#94A3B8><<r>><span class="m2" style="margin-left:auto">desde su ficha</span></div></div>', r=ROUTER)
    if estado == 'nueva':
        cidr = campo_c('Red', '~Escribe la red con su tamaño, como 10.20.12.0/24', True, foco=True, ayuda='Al escribirla, la calculadora rellena el gateway y el rango.')
        return dest + cidr + T('<div class="ayu" style="color:#64748B"><i:calc:13> La calculadora aparece aquí al escribir la red.</div>') + TIPO_SEL + \
            campo_c('Nombre', '~Para reconocerla, como «Clientes Tecpán»', mono=False) + campo_c('Gateway', '~—', ayuda='Se rellena con la primera IP utilizable.') + \
            '<div class="opc2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + campo_c('Primera IP', '~—') + campo_c('Última IP', '~—') + '</div>'
    if estado in ('calc', 'err409'):
        top = ''
        if estado == 'err409':
            top = alerta('er', 'x', 'No se guardó: la red se cruza con otra.', '10.20.12.0/24 ya está en <b>MK Sur</b> como «Clientes Patzún»: Ana López la agregó hace 2 minutos. Nada se guardó.',
                         '<button class="btn o sm" style="flex:0 0 auto"><i:externo:13>Abrir esa red</button>')
        cidr = campo_c('Red', '10.20.12.0/24', True, ok='Libre: no se cruza con ninguna red de tus routers.' if estado == 'calc' else '',
                       err=('Se cruza con 10.20.12.0/24 de MK Sur (agregada hace 2 min).' if estado == 'err409' else ''))
        return top + dest + cidr + calc('10.20.12.0/24', '254', '10.20.12.1', '10.20.12.254', '10.20.12.255', '255.255.255.0') + TIPO_SEL + \
            campo_c('Nombre', 'Clientes Tecpán', mono=False) + campo_c('Gateway', '10.20.12.1', rell=True, ayuda='La primera IP utilizable. Nunca se entrega a un servicio.') + \
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + campo_c('Primera IP', '10.20.12.2', rell=True) + campo_c('Última IP', '10.20.12.254', rell=True) + '</div>' + \
            RESERVA + MAS_OPC
    if estado == 'dup':
        cidr = campo_c('Red', '10.20.4.0/22', True, err='Esta red ya está agregada en este router como «Clientes fibra».')
        return dest + cidr + T('<div style="display:flex;gap:8px;margin-top:-6px"><button class="btn o sm"><i:externo:13>Abrir 10.20.4.0/22</button><button class="btn g sm"><i:edit:13>Editarla en su lugar</button></div>') + \
            T('<div class="ayu"><i:info:13> No se rellena nada mientras la red esté repetida: así no guardas otra vez lo mismo.</div>') + TIPO_SEL + campo_c('Gateway', '~—') + \
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + campo_c('Primera IP', '~—') + campo_c('Última IP', '~—') + '</div>'
    if estado == 'trasl':
        cidr = campo_c('Red', '10.20.6.0/24', True, err='Está dentro de 10.20.4.0/22 «Clientes fibra» de MK Centro: comparten 10.20.6.0 – 10.20.6.255.')
        return dest + cidr + T('<div class="av2 nf" style="margin-top:-4px"><span class="ai"><i:calc:14></span><div style="flex:1;min-width:0"><b>La siguiente red libre del mismo tamaño es 10.20.12.0/24.</b> <<pd>></div><button class="btn o sm" style="flex:0 0 auto">Usar 10.20.12.0/24</button></div>', pd=ped('siguiente libre')) + \
            T('<div class="ayu"><i:info:13> No se rellena nada mientras la red se cruce con otra.</div>') + TIPO_SEL + campo_c('Gateway', '~—') + \
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + campo_c('Primera IP', '~—') + campo_c('Última IP', '~—') + '</div>'
    if estado == 'mano':
        cidr = campo_c('Red', '10.20.12.0/23', True, ok='Libre: no se cruza con ninguna red de tus routers.')
        return dest + cidr + calc('10.20.12.0/23', '510', '10.20.12.1', '10.20.13.254', '10.20.13.255', '255.255.254.0') + TIPO_SEL + \
            campo_c('Gateway', '10.20.12.1', ayuda='Lo escribiste tú: la calculadora no lo cambia.') + \
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + campo_c('Primera IP', '10.20.12.11', ayuda='Lo escribiste tú.') + campo_c('Última IP', '10.20.13.254', rell=True, ayuda='Se ajustó al nuevo tamaño.') + '</div>' + \
            T('<div class="av2 nf"><span class="ai"><i:info:14></span><div style="flex:1;min-width:0">Cambiaste el tamaño de /24 a /23: solo se recalculó lo que no tocaste. <button class="lnk">Volver a rellenar todo</button></div></div>')
    if estado == 'fuera':
        top = alerta('wa', 'alerta', 'Hay 3 IPs en uso que quedarían fuera del rango.', 'No se guardó nada. Cambia la IP de estos servicios o deja el rango como estaba.')
        lst = T('''<div class="mcd" style="font-size:12.5px"><div class="ml"><span><b class="mono">10.20.4.3</b> · S-000412 Rosa Méndez <span class="m2">(rosa.3)</span></span></div><div class="ml"><span><b class="mono">10.20.4.5</b> · S-000977 Ferretería El Clavo</span></div><div class="ml"><span><b class="mono">10.20.4.9</b> · S-001102 Luis Tum</span></div></div>''')
        return top + lst + dest + campo_c('Red', '10.20.4.0/22', True) + TIPO_SEL + campo_c('Gateway', '10.20.4.1') + \
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + campo_c('Primera IP', '10.20.4.11', err='Deja fuera 10.20.4.3, .5 y .9, que están en uso.') + campo_c('Última IP', '10.20.7.254') + '</div>'
    return ''


PIE_AG = '<span class="m2" style="flex:1;font-size:12.5px">Se entregan 253 IP a los clientes</span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Agregar red</button>'
PIE_DIS = '<span class="m2" style="flex:1;font-size:12.5px">Corrige la red para seguir</span><button class="btn g">Cancelar</button><button class="btn p" style="opacity:.45"><i:mas1:15>Agregar red</button>'
PIE_ED = '<span class="m2" style="flex:1;font-size:12.5px">Nada se guardó</span><button class="btn g">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button>'

POOL6 = T('''<<c1>>
<div><div class="lb">Tamaño que recibe cada cliente</div><span class="sgm"><span class="on">/56 · 256 redes en su casa</span><span>/48</span><span>/60</span></span><div class="ay">Tus planes piden /56; Pyme 50 y Pyme 100 piden /48 (se agrega aparte).</div></div>
<div class="calc"><div style="display:flex;align-items:center;gap:8px"><i:calc:15:#4338CA><b style="font-size:13px;flex:1">Así queda el bloque</b><span class="m2">caben 32,768 clientes</span></div>
<div class="blq"><i style="width:50%;background:#06B6D4"></i><i style="width:50%;background:#4F46E5"></i></div>
<div class="g3" style="grid-template-columns:1fr 1fr"><span>Pool de enlace /64<b>2001:db8:4000::/49</b></span><span>Pool de delegación /56<b>2001:db8:4080::/41</b></span><span>Primer cliente<b>2001:db8:4000::/64 · 2001:db8:4080::/56</b></span><span>Segundo cliente<b>2001:db8:4000:1::/64 · 2001:db8:4080:100::/56</b></span></div></div>
<<c2>>
<div class="ayu"><b><i:ayuda:13> ¿Qué es enlace y delegación?</b> El enlace es la dirección del router del cliente; la delegación son las redes de su casa. Argos los entrega por RADIUS. <button class="lnk">Leer más</button></div>''',
          c1=campo_c('Bloque que te dio tu proveedor', '2001:db8:4000::/40', True, ok='No se cruza con otro bloque.') + campo_c('Proveedor', 'Tigo Business', mono=False),
          c2=T('<div style="display:flex;gap:10px;align-items:center;font-size:13px"><<k>><span>Crear también los 2 pools sugeridos <<pd>></span></div>', k=ck(True), pd=ped('en un paso')))

LADOS = (lado('m', 'nueva', 'net', 'nf', 'Agregar red IPv4', ROUTER + ' · la calculadora rellena el resto', form_red('nueva'), PIE_DIS, 540)
         + lado('m', 'calc', 'net', 'nf', 'Agregar red IPv4', ROUTER + ' · la calculadora rellena el resto', form_red('calc'), PIE_AG, 540)
         + lado('m', 'mano', 'net', 'nf', 'Agregar red IPv4', ROUTER + ' · respeta lo que escribes', form_red('mano'), PIE_AG.replace('253', '500'), 540)
         + lado('m', 'dup', 'repetida', 'wa', 'Agregar red IPv4', ROUTER + ' · la red ya existe', form_red('dup'), PIE_DIS, 540)
         + lado('m', 'trasl', 'cruce', 'wa', 'Agregar red IPv4', ROUTER + ' · se cruza con otra', form_red('trasl'), PIE_DIS, 540)
         + lado('m', 'err409', 'net', 'er', 'Agregar red IPv4', ROUTER + ' · no se guardó', form_red('err409'), PIE_DIS.replace('Corrige la red para seguir', 'Nada se guardó'), 540)
         + lado('m', 'fuera', 'edit', 'wa', 'Editar 10.20.4.0/22', ROUTER + ' · Clientes fibra', form_red('fuera'), PIE_ED, 540)
         + lado('m', 'pool6', 'globo', 'nf', 'Agregar bloque IPv6', ROUTER + ' · desde el aviso de los 15 planes', POOL6,
                '<span class="m2" style="flex:1;font-size:12.5px">Bloque y 2 pools · 15 planes reciben IPv6</span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Agregar bloque</button>', 540))
VELO_AG, LV_AG = velo('m', ['nueva', 'calc', 'mano', 'dup', 'trasl', 'err409', 'fuera', 'pool6'])
ISLA_AG = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Red <b>10.20.12.0/24</b> agregada a MK Centro · 253 IP libres</span><span class="bt o">Ver</span>'), ISLA_ST))
NOTA_AG = notas(pila([('Agregar red', 'm', [('nueva', 'Vacío'), ('calc', 'Calculadora rellena'), ('mano', 'Respeta lo escrito'), ('dup', 'Red repetida'), ('trasl', 'Se cruza con otra'),
                                              ('err409', 'Error al guardar (409)'), ('fuera', 'Editar: IPs fuera'), ('hecho', 'Agregada (isla)'), ('pool6', 'Bloque IPv6')])], w=360)
                + preg('qué rellena la calculadora', 'Al escribir la red, ¿la calculadora rellena sola el gateway (primera IP) y el rango (de la segunda a la última), sin tocar lo que tú escribiste?',
                       'sí, sola y con la marca «Rellenado»; «Dejar IPs al inicio para equipos» mueve la primera IP del rango.', 'left:130px;bottom:28px;width:430px'))
cuerpo_ag = CAB_ROUTER + CARD_RED
tablero_r('Redes1216AgregarRed.dc.html',
          'Redes · Agregar red en panel lateral: calculadora que rellena gateway, primera y última IP; aviso de red repetida o traslapada antes de guardar con la siguiente libre; error 409 con su motivo; editar con IPs fuera; agregar bloque IPv6 con sus 2 pools',
          shell2('red', ['Red', 'Routers', ROUTER], cuerpo_ag, VELO_AG + LADOS + ISLA_AG + NOTA_AG),
          tlogic({'m': (['no', 'nueva', 'calc', 'mano', 'dup', 'trasl', 'err409', 'fuera', 'hecho', 'pool6'], 'calc'), 's': (['v4', 'v6', 'acc'], 'v4'),
                  'av': (['cerrado', 'abierto'], 'cerrado'), 'e': (['ok', 'vacio', 'error', 'cargando', 'agotada'], 'ok'), 'pm': PM_IDS}, None, LOG_RR + LV_AG))


# =====================================================================================
# RED › DIRECCIONES IP: todas las redes, agrupadas por router
# =====================================================================================
COLS_D = COLS
GRUPOS = [('MK Centro', '7 redes', 55, '1,403 de 2,551 usadas', REDES[:4]), ('MK Norte · Chimaltenango', '3 redes', 41, '512 de 1,265 usadas',
          [('10.30.8.0/24', 'Clientes Chimaltenango', 'cli', 'Pool', '10.30.8.1', 88, '223', '253', '30', 'wa', 'casi'), ('10.30.9.0/24', 'Ampliación', 'cli', 'Pool', '10.30.9.1', 27, '69', '253', '184', '', 'ok')]),
          ('MK Sur · Escuintla', '1 red', 70, '715 de 1,021 usadas', [('10.50.0.0/22', 'Clientes Escuintla', 'cli', 'Pool', '10.50.0.1', 70, '715', '1,021', '306', '', 'ok')])]


def grupo_router(g, first):
    nom, n, pct, txt, redes = g
    cab_ = T('<div class="gph" style="grid-template-columns:minmax(0,1fr) 240px 34px"><span style="display:flex;gap:8px;align-items:center"><i:router:15><<n>> <span class="m2" style="font-weight:500"><<c>></span></span>'
             '<div class="uso"><div class="t" style="font-size:12px"><span><<t>></span><b style="font-size:12.5px"><<p>> %</b></div><div class="br" style="height:6px"><i style="width:<<p>>%"></i></div></div><button class="ib" aria-label="Abrir el router"><i:der:15></button></div>',
             n=nom, c=n, t=txt, p=pct)
    return cab_ + ''.join(fila_red(r, first and r[0] == '10.20.4.0/22', cols=COLS_D) for r in redes)


DE_QUIEN = T('''<section class="isla" style="display:flex;align-items:center;gap:10px;padding:10px 14px;flex:0 0 auto">
 <div class="busca" style="flex:1;height:42px;border:2px solid rgba(79,70,229,.55)"><i:bus:16>Escribe una IP o un prefijo: te dice de quién es…</div>
 <span class="selp"><i:cal:14>Hoy<i:ab:13></span><button class="btn p">¿De quién es?</button>
</section>''')
KPIS_D = T('''<div class="kpis" style="display:{{okF}};padding:0 18px 12px"><div class="kpi2"><span><i:net:14>IPv4 privadas</span><b>2,630 <small style="font-size:12.5px;font-weight:500;color:#64748B">de 4,808 usadas</small></b></div>
<div class="kpi2"><span><i:globo:14>IPv4 públicas</span><b>19 <small style="font-size:12.5px;font-weight:500;color:#64748B">de 29 · 10 libres</small></b></div>
<div class="kpi2"><span><i:alerta:14>IP pública pendiente</span><b>2</b></div>
<div class="kpi2"><span><i:globo:14>IPv6</span><b>1 <small style="font-size:12.5px;font-weight:500;color:#64748B">de 3 routers listo</small></b></div></div>''')
LISTA_D = bloque_lista(COLS_D, ['Red', 'Tipo', 'Uso', 'Estado', ''], ''.join(grupo_router(g, i == 0) for i, g in enumerate(GRUPOS)),
                       vacio('net', 'Todavía no hay redes', 'Las redes se agregan por router. Elige uno y escribe la red: la calculadora rellena el resto.', '<button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar red</button>'),
                       'No se pudieron leer las redes de MK Norte y MK Sur.', 'Las cifras no se muestran hasta leer todas. Las de MK Centro sí se leyeron.', nsk=8)
CARD_D = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><<tb>><span style="flex:1"></span><span class="selp"><i:router:14>Todos los routers<i:ab:13></span><button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Agregar red</button></div>
 <<lec>><<k>>
 <div style="display:flex;gap:10px;align-items:center;padding:0 18px 12px;flex:0 0 auto"><span class="sgm"><span class="on">Todas · 11</span><span>Llenas · 3</span><span>Públicas · 1</span><span>Gestión · 1</span></span><span style="flex:1"></span><span class="m2">Agrupadas por router · más llenas primero</span></div>
 <div style="display:flex;flex:1;min-height:0"><div style="display:flex;flex-direction:column;flex:1;min-width:0;min-height:0"><<l>></div><div style="display:{{okF}}"><<vr>></div></div>
</section>''', tb=tabs([('net', 'IPv4', 11), ('globo', 'IPv6', 1), ('pin', 'IPs fijas y públicas', 19)], 0), lec=lectura('Agregar redes necesita el permiso «redes.crear».'),
           k=KPIS_D, l=LISTA_D, vr=vista_rapida())
cuerpo_d = head('Direcciones IP', 'Todas las redes de todos los routers, agrupadas por router', TEMA_HINT) + DE_QUIEN + CARD_D
NOTA_D = notas(pila([('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)])
               + preg('dónde se agregan', 'Hoy «Agregar red» está abajo y pide el router en otra ventana. ¿Arriba, con el router dentro del mismo panel lateral?',
                      'sí: botón arriba y el router como primer campo del panel (desde la ficha del router ya viene puesto).', 'left:130px;bottom:28px;width:430px'))
tablero_r('Redes1216Direcciones.dc.html', 'Redes · Red › Direcciones IP: ¿De quién es? en una línea, cifras, redes agrupadas por router con su uso, filtros por estado y vista rápida; vacío, error, cargando y solo lectura',
          shell2('red', ['Red', 'Direcciones IP'], cuerpo_d, NOTA_D), tlogic({'e': E_IDS, 'pm': PM_IDS}, None, EXTRA))


# =====================================================================================
# TELÉFONO
# =====================================================================================
def mred(r, sel=False):
    cidr, nom, tp, ent, gw, pct, us, tot, lib, bc, est = r
    return T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b class="mono" style="flex:1"><<c>></b><<e>></div><span class="m2"><<n>> · <<t>></span><<u>></div>',
             c=cidr, e=chip(*EST[est]), n=nom, t=TIPO[tp][2], u=uso(pct, us, tot, lib, bc))


M_RES = T('''<div style="display:{{pres}};flex-direction:column;gap:10px">
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="tile"><span class="tt"><i:net:13>IPv4</span><span class="vv" style="font-size:17px">1,403 <small>de 2,551</small></span></div>
 <div class="tile"><span class="tt"><i:alerta:13>Llenas</span><span class="vv" style="font-size:17px">2 <small>de 7</small></span></div>
 <div class="tile"><span class="tt"><i:globo:13>IPv6</span><span style="font-size:13px;font-weight:700;color:#B45309">Falta configurar</span></div>
 <div class="tile"><span class="tt"><i:vlan:13>Acceso</span><span class="vv" style="font-size:17px">2 <small>VLAN</small></span></div></div>
 <div class="agr" style="margin:0"><div class="fila"><span class="ai"><i:alerta:14></span><div style="flex:1;min-width:0"><b>Faltan 2 pools IPv6 para 15 planes.</b> Enlace /64 y delegación /56.</div></div><div class="fila"><button class="btn p sm"><i:mas1:13>Agregar bloque IPv6</button><button class="btn g sm"><i:chev:13>Ver planes</button></div></div>
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">IPv4</button><button class="ts" style="flex:1;justify-content:center">IPv6</button><button class="ts" style="flex:1;justify-content:center">Acceso</button></div>
 <div class="mcd"><<f>></div>
</div>''', f=''.join(mred(r) for r in REDES[:5]))
M_DET = T('''<div style="display:{{p.detalle.v}};flex-direction:column;gap:10px">
 <div class="mcd" style="padding:12px 14px;gap:10px"><div style="display:flex;gap:6px"><<c1>><<c2>></div><<u>><<mp>></div>
 <div class="mcd" style="padding:4px 14px"><<k1>><<k2>><<k3>><<k4>></div>
 <button class="btn o" style="justify-content:center"><i:usuarios:15>Ver sus 796 servicios</button>
</div>''', c1=chip(*TIPO['cli']), c2=chip(*EST['ok']), u=uso(78, '796', '1,021', '225'), mp=mapa_mini(), k1=kv('Gateway', '<span class="mono">10.20.4.1</span>'),
            k2=kv('Se entrega', '<span class="mono">.4.2 – .7.254</span>'), k3=kv('DNS', 'Los del router'), k4=kv('Planes', 'Fibra 50 y 5 más'))
M_AG = T('<div style="display:{{p.agregar.v}};flex-direction:column;gap:12px"><<b>></div>', b=campo_c('Red', '10.20.12.0/24', True, ok='Libre: no se cruza con ninguna red.') + calc('10.20.12.0/24', '254', '10.20.12.1', '10.20.12.254', '10.20.12.255', '255.255.255.0').replace('repeat(3,minmax(0,1fr))', 'repeat(2,minmax(0,1fr))')
         + campo_c('Gateway', '10.20.12.1', rell=True) + campo_c('Primera IP', '10.20.12.2', rell=True) + campo_c('Última IP', '10.20.12.254', rell=True) + campo_c('Nombre', 'Clientes Tecpán', mono=False))
M_DUP = T('<div style="display:{{p.dup.v}};flex-direction:column;gap:12px"><<b>></div>', b=campo_c('Red', '10.20.4.0/22', True, err='Ya está agregada en este router como «Clientes fibra».')
          + '<button class="btn o" style="justify-content:center"><i:externo:15>Abrir 10.20.4.0/22</button>'
          + alerta('er', 'x', 'No se guardó: la red se cruza con otra.', 'Si al guardar alguien ya la agregó, el motivo sale aquí, con la red y el router.'))
M_V6 = T('<div style="display:{{p.v6.v}};flex-direction:column;gap:10px"><div class="segb" style="display:flex"><button class="ts" style="flex:1;justify-content:center">IPv4</button><button class="ts on" style="flex:1;justify-content:center">IPv6</button><button class="ts" style="flex:1;justify-content:center">Acceso</button></div><div class="mcd"><<v>></div></div>',
         v=vacio('globo', 'Este router no entrega IPv6 todavía', 'Agrega el bloque de tu proveedor y Argos crea los dos pools que piden tus planes.', '<button class="btn p"><i:mas1:15>Agregar bloque IPv6</button>'))
M_EST = T('''<div style="display:{{p.vacio.v}};flex-direction:column"><div class="mcd"><<v>></div></div>
<div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
<div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
          v=vacio('net', 'Este router no tiene redes IPv4', 'Agrega la primera: la calculadora rellena el gateway y el rango.'),
          er=m_err('No se pudieron leer las redes.', 'No se muestra ningún total ni aviso hasta leerlas.'), sk=m_sk())
ACC_M = T('''<div class="cacc" style="display:{{accRes}}"><button class="btn p"><i:mas1:16>Agregar red</button></div>
<div class="cacc" style="display:{{p.agregar.v}}"><button class="btn o">Cancelar</button><button class="btn p"><i:mas1:16>Agregar red</button></div>
<div class="cacc" style="display:{{p.detalle.v}}"><button class="btn o"><i:edit:15>Editar</button><button class="btn o"><i:mover:15>Mover</button></div>''')
MT = {'resumen': ('Red e IPs', ROUTER), 'detalle': ('10.20.4.0/22', 'Clientes fibra · ' + ROUTER), 'agregar': ('Agregar red', ROUTER), 'dup': ('Agregar red', ROUTER),
      'v6': ('Red e IPs', ROUTER), 'vacio': ('Red e IPs', ROUTER), 'error': ('Red e IPs', ROUTER), 'cargando': ('Red e IPs', ROUTER)}
LOG_M = (EXTRA + " const p = st.p || 'resumen'; const mt = " + JS(MT) + "[p]; out.mt = mt[0]; out.ms = mt[1]; out.pres = p === 'resumen' ? 'flex' : 'none';"
         " out.accRes = (p === 'resumen' && (st.pm || 'todo') !== 'lectura') ? 'flex' : 'none';")
tablero_r('Redes1216RouterRedMovil.dc.html', 'Redes en el teléfono: resumen 2×2, aviso agrupado de IPv6, IPv4 · IPv6 · Acceso, red con su uso y mapa, agregar con la calculadora y la acción fija, red repetida y error con motivo (estado {"p":"resumen|detalle|agregar|dup|v6|vacio|error|cargando"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), M_RES + M_DET + M_AG + M_DUP + M_V6 + M_EST, ACC_M, 'mas'),
          tlogic({'p': (list(MT.keys()), 'resumen'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_M), movil=True)


# =====================================================================================
# ANTES Y DESPUÉS (captura del PM)
# =====================================================================================
def img_b64(ruta, ancho=1000):
    try:
        from PIL import Image
        import io
        im = Image.open(ruta).convert('RGB')
        im.thumbnail((ancho, 10000))
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=72)
        return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return 'data:image/png;base64,' + base64.b64encode(open(ruta, 'rb').read()).decode()


_ANTES = os.path.join(_GEN, '..', 'capturas', 'redes-1216', 'antes', 'antes-pm-1280.png')
if os.path.exists(_ANTES):
    CAMBIOS = [
        ('Un solo aviso de IPv6 en lugar de ~30', 'Se agrupa por lo que falta: «Faltan 2 pools IPv6 para 15 planes: enlace /64 y delegación /56», con «Agregar bloque IPv6» y los planes desplegables.'),
        ('Resumen del router arriba', 'IPv4 usadas y libres, redes llenas, si IPv6 está listo y la red de acceso, en cuatro cifras.'),
        ('IPv4 · IPv6 · Red de acceso en una sola tarjeta', 'Secciones con su lista a todo lo ancho; la red de acceso deja de ser una columna suelta.'),
        ('Barra de uso legible', 'Porcentaje grande, «usadas de total» y libres; el estado (Con espacio, Casi llena, Agotada) va en su chip con ícono.'),
        ('Vista rápida al lado', 'Rango, gateway, DNS, mapa IP por IP, planes que la usan y sus servicios, sin salir de la lista.'),
        ('Agregar red en panel lateral', 'La calculadora rellena gateway, primera y última IP; avisa si la red ya está o se cruza con otra antes de guardar, y el error dice el motivo.'),
        ('IPv6 explicado con «?»', '«Cómo funciona IPv6» pasa a una ayuda corta en el vacío y en el panel, no a un bloque fijo al fondo.'),
    ]
    _li = ''.join(T('<li><b><<t>>.</b> <span class="m2" style="font-size:13px"><<x>></span></li>', t=t, x=x) for t, x in CAMBIOS)
    cuerpo_ad = head('Red e IPs: antes y después', 'Captura del PM (16 dic) y lo que cambia en la propuesta', TEMA_HINT) + T(
        '''<section class="isla pan" style="flex:1;min-height:0;padding:16px"><div class="cmp"><div style="display:flex;flex-direction:column;gap:8px;min-height:0"><span class="mini">Antes · captura del PM</span><div class="sc" style="flex:1"><img src="<<src>>" alt="Captura del PM: la pestaña Red e IPs del router con unos 30 avisos amarillos"></div></div>
<div style="display:flex;flex-direction:column;gap:10px;min-height:0"><span class="mini">Después · qué cambia</span><ol class="sc"><<li>></ol><span class="m2">Tableros: Redes1216RouterRed, Redes1216AgregarRed, Redes1216Direcciones y Redes1216RouterRedMovil.</span></div></div></section>''',
        src=img_b64(_ANTES), li=_li)
    tablero_r('Redes1216AntesDespues.dc.html', 'Redes · antes (captura del PM) y después: qué cambia', shell2('red', ['Red', 'Routers', 'Antes y después'], cuerpo_ad), tlogic({}, None, ''))


# =====================================================================================
# canvas.json: página «Redes (propuesta 16 dic, pendiente de aprobar)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'redes_1216'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Redes (propuesta 16 dic, pendiente de aprobar)'})
    d['notes']['tituloRedes1216'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Redes · propuesta (16 dic, pendiente de aprobar)', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloRedes1216' not in d['noteOrder']:
        d['noteOrder'].append('tituloRedes1216')
    escritorio = [b for b in BOARDS if not b[2]]
    moviles = {b[0]: b for b in BOARDS if b[2]}
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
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
