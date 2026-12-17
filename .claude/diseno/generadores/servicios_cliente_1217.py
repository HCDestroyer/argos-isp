# Servicios del cliente · PROPUESTA (17 dic 2026, pendiente de aprobar). Nada de esto es regla todavía.
# Pedido del PM (17 dic): «el diseño de la vista de clientes en servicios el boton esta demasiado escondido, ademas que no
# existe opcion para servicios adicionales( como iptv, cable, y otros)». Ampliación del mismo día: «esto puede también servir
# como arreglo para la forma en la que estaría trabajando en conjunto con Nodo» (contrato nodo-iptv.md 0.4.4, rama
# lider/contrato-nodo-iptv; cola de envíos de A6 en apps/api/app/integraciones/nodo, rama agente/a6-nodo-conector).
# Sistema visual de auditoria-2026-11-30.md y la ficha del cliente aprobada (franja + tarjeta con pestañas segmentadas).
#
#   ServCliente          Ficha del cliente › Servicios: «Agregar servicio» arriba a la derecha de la pestaña, cada servicio
#                        en una fila con su tipo (ícono + texto), plan y precio, estado y sus adicionales («+ Adicional»),
#                        menú ⋯ con «Agregar adicional», ventana para agregar el adicional, vacío, error, cargando y solo lectura.
#   ServClienteMovil     lo mismo en el teléfono, con «Agregar servicio» fijo abajo.
#   ServClienteIptv      el servicio IPTV en la vista rápida: conexión con Nodo (enviado, enviando con reintentos, rechazado,
#                        no respondió, conector apagado, sin configurar, ligado desde Nodo), usuario y contraseña de TV
#                        (ver auditado, restablecer), decodificadores y apps que reporta Nodo.
#   ServClienteIptvMovil lo mismo en el teléfono.
#   ServAlta             Nuevo servicio en panel lateral: primero el tipo (Internet, Cable, IPTV, Mixto), luego el plan
#                        filtrado por tipo; cable sin router; mixto con sus componentes y el precio de cada uno.
#   ServAltaMovil        el alta en el teléfono, por pasos.
#   ServAltaIptv         el alta de IPTV con Nodo: planes sincronizados (los que no, apagados con su motivo), usuario y
#                        contraseña de TV escritos o «Generar», usuario ocupado, formato inválido, decodificador, Nodo apagado
#                        o sin configurar, y el servicio creado con el envío a Nodo en curso o pendiente.
#   ServAltaIptvMovil    lo mismo en el teléfono.
#
# Estados (render.js): en todos {"tema":"osc"} y {"notas":"no"} (oculta anotaciones y preguntas). ServCliente {"e":"ok|vacio|
# error|cargando"}, {"pm":"todo|lectura"}, {"m":"no|menu|adic|hecho"}; ServClienteMovil {"p":"lista|vacio|error|cargando|
# lectura|menu|adic"}; ServClienteIptv y su Movil {"n":"enviado|pendiente|rechazado|fallido|apagado|sinconf|vinculado|ver|
# restablecer|sinpermiso"}; ServAlta {"a":"tipo|internet|cable|mixto|creado"}; ServAltaMovil {"p":"tipo|plan|cable|mixto"};
# ServAltaIptv {"i":"listo|escrito|ocupado|invalido|nosinc|apagado|sinconf|creado|pendiente"}; ServAltaIptvMovil {"p":"listo|
# ocupado|nosinc|apagado|creado"}.
# Uso: python3 servicios_cliente_1217.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 servicios_cliente_1217.py
import os
import json
import shutil
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de conta_b5b10.py (que trae lo de pendientes_1203.py) hasta antes de sus tableros, en una carpeta temporal
_TMP = tempfile.mkdtemp(prefix='servcli-')
os.environ['SALIDA_TABLEROS'] = _TMP
_src = open(os.path.join(_GEN, 'conta_b5b10.py')).read().replace('os.path.dirname(os.path.abspath(__file__))', repr(_GEN))
_g = {'__file__': os.path.join(_GEN, 'conta_b5b10.py'), '__name__': 'base'}
exec(_src.split('# =====================================================================================\n# B5 · ANULAR')[0], _g)
globals().update({k: v for k, v in _g.items() if not k.startswith('_')})
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
_g['SALIDA'] = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS.clear()

ic['copiar2'] = '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'
ic['dado'] = '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/>'
ic['deco'] = '<rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 13h.01M11 13h6M8 21h8"/>'
ic['ext'] = '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
ic['movil'] = '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>'

CSS_S = CSS_B + '''
.b.ca{background:#E0F2FE;color:#0369A1}.b.vi{background:#F3E8FF;color:#7E22CE}
.osc .b.ca{background:rgba(56,189,248,.14);color:#7DD3FC}.osc .b.vi{background:rgba(192,132,252,.16);color:#D8B4FE}
.ico.ca{background:#E0F2FE;color:#0369A1}.ico.vi{background:#F3E8FF;color:#7E22CE}
.osc .ico.ca{background:rgba(56,189,248,.14);color:#7DD3FC}.osc .ico.vi{background:rgba(192,132,252,.16);color:#D8B4FE}
.sv{display:grid;grid-template-columns:118px minmax(0,1.3fr) minmax(0,1.05fr) minmax(0,1.55fr) 150px 30px;gap:14px;padding:13px 18px;border-bottom:1px solid #F1F5F9;align-items:start;font-size:13px}
.sv>*{min-width:0}.sv.on{background:#F5F7FF;box-shadow:inset 3px 0 0 #4F46E5}.sv:hover{background:#FAFAFF}
.osc .sv{border-color:#1A2235}.osc .sv.on{background:rgba(129,140,248,.08)}.osc .sv:hover{background:rgba(129,140,248,.05)}
.ads{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.ad{display:inline-flex;align-items:center;gap:5px;border:1px solid #E2E8F0;border-radius:999px;padding:3px 9px;font-size:12px;font-weight:600;color:#334155;background:#fff;white-space:nowrap}
.ad small{font-weight:500;color:#64748B}
.osc .ad{background:#0F1524;border-color:#2A3550;color:#CBD5E1}.osc .ad small{color:#94A3B8}
.lnk.sm{font-size:12.5px;display:inline-flex;align-items:center;gap:4px}
.nd{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;margin-top:6px}
.nd.ok{color:#15803D}.nd.wa{color:#B45309}.nd.er{color:#B91C1C}.nd.ne{color:#64748B}
.osc .nd.ok{color:#86EFAC}.osc .nd.wa{color:#FCD34D}.osc .nd.er{color:#FCA5A5}.osc .nd.ne{color:#94A3B8}
.tip4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.tip4 .met{align-items:flex-start;text-align:left;padding:12px;gap:4px}.tip4 .met small{font-weight:500;color:#64748B;font-size:11.5px;line-height:1.35}
.osc .tip4 .met small{color:#94A3B8}
.pl{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 12px;border:1px solid #E2E8F0;border-radius:12px;font-size:13px;background:#fff}
.pl.on{border-color:#4F46E5;background:#F5F7FF;box-shadow:0 0 0 3px rgba(79,70,229,.10)}.pl.off{opacity:.62;background:#F8FAFC}
.osc .pl{background:#0F1524;border-color:#2A3550}.osc .pl.on{background:rgba(129,140,248,.12);border-color:#818CF8}.osc .pl.off{background:#0B101C}
.rd{width:18px;height:18px;border-radius:999px;border:2px solid #CBD5E1;display:inline-block;position:relative}
.rd.on{border-color:#4F46E5}.rd.on:after{content:"";position:absolute;inset:3px;border-radius:999px;background:#4F46E5}
.osc .rd{border-color:#475569}.osc .rd.on{border-color:#818CF8}.osc .rd.on:after{background:#818CF8}
.secc{border:1px solid #E7EAEE;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.osc .secc{border-color:#222A40}
.secc .tt{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.fs{display:flex;flex-direction:column;gap:10px;border:1px solid #E7EAEE;border-radius:16px;padding:12px 14px}
.fs .tt{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.osc .fs{border-color:#222A40}
.paso{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:999px;background:#EEF2FF;color:#4338CA;font-size:12px;font-weight:700;flex:0 0 auto}
.osc .paso{background:rgba(129,140,248,.18);color:#C7D2FE}
.inb{display:flex;gap:8px;align-items:stretch}.inb .in{flex:1}
.vr{position:absolute;right:30px;top:268px;bottom:30px;width:440px;z-index:5;border-radius:22px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 48px -16px rgba(16,24,40,.32)}
.eq{display:flex;gap:10px;align-items:center;padding:9px 0;border-top:1px solid #F1F5F9;font-size:13px}.eq:first-child{border-top:0}
.osc .eq{border-color:#1A2235}
.dis{opacity:.5;pointer-events:none}
.tot2{display:flex;gap:8px;align-items:baseline;font-size:13px;color:#64748B}.tot2 b{color:#0F172A;font-size:15px}.osc .tot2 b{color:#E2E8F0}
'''

EXTRA_S = EXTRA + " out.kServ = ({ok: '3 activos', vacio: 'Ninguno'})[st.e || 'ok'] || '—';"


def tab_s(fn, titulo, cuerpo, lg, movil=False):
    os.chdir(SALIDA)
    tablero(fn, titulo, cuerpo, lg, css=CSS_S, movil=movil)


# --- tipos de servicio: ícono + texto + color (no es un estado, es el tipo)
TIPO = {'internet': ('nf', 'wifi', 'Internet'), 'cable': ('ca', 'tv', 'Cable'), 'iptv': ('cy', 'play', 'IPTV'), 'mixto': ('vi', 'capas', 'Mixto')}


def tipo_chip(k):
    return chip(*TIPO[k])


def ad(nom, mod):
    return T('<span class="ad"><i:tag:12><<n>> <small>· <<m>></small></span>', n=nom, m=mod)


B_ADIC = T('<button class="lnk sm" style="display:{{pmB}}"><i:mas1:13>Adicional</button>')

CLI_NOM = 'Ana Lucía Morales'
SERVS = [
    dict(id='s412', tipo='internet', nom='Casa', cod='S-000412', det='MK Centro · 10.20.4.18 · PPPoE', plan='Fibra 50 Mbps', pre='Q 225.00 al mes',
         ads=[('IP pública', 'cobrado Q 50.00')], est=('ok', 'check', 'Activo'), comp=''),
    dict(id='s413', tipo='mixto', nom='Casa · TV', cod='S-000413', det='MK Centro · 10.20.4.19 · ONU ···2C3D', plan='Combo Hogar 20 + Cable', pre='Q 275.00 al mes',
         ads=[('HBO Max', 'incluido en el plan')], est=('ok', 'check', 'Activo'), comp='Internet 20 Mbps + Cable'),
    dict(id='s977', tipo='iptv', nom='Sala', cod='S-000977', det='Usuario de TV <span class="mono">amorales.sala</span> · MK Centro', plan='TV Básica · 2 pantallas', pre='Q 95.00 al mes',
         ads=[], est=('ok', 'check', 'Activo'), comp=''),
    dict(id='s1022', tipo='cable', nom='Abuela', cod='S-001022', det='Sin router · ONU ···9F01 · 3 televisores', plan='Cable 90 canales', pre='Q 120.00 al mes',
         ads=[('Canales premium', 'cortesía')], est=('er', 'x', 'Suspendido'), comp=''),
]
ND_STATIC = T('<span class="nd wa"><i:reloj:12>Enviando a Nodo · reintento 2</span>')
ND_DYN = '<span class="nd {{ndC}}">{{ndI}}{{ndT}}</span>'
MAS_FILA = '<button class="ib" aria-label="Más acciones del servicio" title="Más acciones" style="width:30px;height:30px"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></button>'


def fila_serv(s, nodo='', on=''):
    comp = (T('<span class="sub2"><<c>></span>', c=s['comp']) if s['comp'] else '')
    ads = ''.join(ad(*a) for a in s['ads']) + B_ADIC
    if not s['ads']:
        ads = '<span class="m2">Sin adicionales</span>' + B_ADIC
    return T('''<div class="sv <<on>>"><div><<tc>><<cp>></div>
 <div><b style="display:block"><<n>> <span class="mono m2" style="font-weight:500"><<cod>></span></b><span class="sub2 el"><<d>></span></div>
 <div><b style="display:block" class="el"><<pl>></b><span class="sub2"><<pre>></span></div>
 <div class="ads"><<ads>></div>
 <div style="display:flex;flex-direction:column;align-items:flex-start"><<est>><<nd>></div>
 <<mas>></div>''', on=on, tc=tipo_chip(s['tipo']), cp=comp, n=s['nom'], cod=s['cod'], d=s['det'], pl=s['plan'], pre=s['pre'], ads=ads, est=chip(*s['est']), nd=nodo, mas=MAS_FILA)


COLS_H = '<div class="lh" style="grid-template-columns:118px minmax(0,1.3fr) minmax(0,1.05fr) minmax(0,1.55fr) 150px 30px;gap:14px"><span>Tipo</span><span>Servicio</span><span>Plan</span><span>Adicionales</span><span>Estado</span><span></span></div>'

FRANJA = T('''<section class="isla" style="border-radius:20px;padding:14px 18px;display:flex;flex-direction:column;gap:12px;flex:0 0 auto">
 <div style="display:flex;align-items:center;gap:14px">
  <span class="av" style="width:46px;height:46px;border-radius:14px;background:#E0E7FF;color:#3730A3">AM</span>
  <div style="min-width:0;flex:1"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:19px"><<n>></b><<st>></div><div class="m2"><span class="mono">C-000126</span> · 5502-1503 · zona 3</div></div>
  <button class="btn v"><i:cob:15>Cobrar</button><button class="btn p"><i:mas1:15>Nueva factura</button><button class="btn o"><i:mas:15>Más</button>
 </div>
 <div style="display:flex;gap:10px"><div class="kpi2" style="flex:0 0 auto;min-width:140px"><span>Saldo</span><b>Q 0.00</b></div><div class="kpi2" style="flex:0 0 auto;min-width:120px"><span>Próximo</span><b>5 ene</b></div><div class="kpi2" style="flex:0 0 auto;min-width:150px"><span>Servicios</span><b>{{kServ}}</b></div></div>
</section>''', n=CLI_NOM, st=chip('ok', 'check', 'Activo'))

TABS_CLI = [('home', 'Resumen'), ('wifi', 'Servicios', '4'), ('personas', 'Contactos'), ('fac', 'Facturación'), ('cob', 'Pagos'), ('mano', 'Promesas'), ('estrella', 'Puntos'), ('ticket', 'Soporte'), ('doc', 'Documentos'), ('hist', 'Bitácora')]
B_AGREGAR = T('<button class="btn p sm" style="display:{{pmB}}"><i:mas1:14>Agregar servicio</button>')


def card_servicios(filas, extra_ok='', b_agregar=B_AGREGAR):
    lista = T('''<div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0"><<x>><<lh>><div class="sc" style="flex:1"><<f>></div></div>
<div style="display:{{e.cargando.v}};flex-direction:column;flex:1;min-height:0" aria-busy="true"><<lh>><<sk>></div>
<div style="display:{{e.vacio.v}};flex-direction:column;flex:1;min-height:0"><<v>></div>
<div style="display:{{e.error.v}};flex-direction:column;flex:1;min-height:0;padding:4px 18px 16px;gap:10px"><<er>></div>''',
              x=extra_ok, lh=COLS_H, f=filas, sk=sk_filas('118px minmax(0,1.3fr) minmax(0,1.05fr) minmax(0,1.55fr) 150px 30px', 4),
              v=vacio('wifi', 'Este cliente no tiene servicios', 'Agrega internet, cable, IPTV o un paquete mixto. Los adicionales (streaming, IP pública, canales premium…) se agregan después a un servicio.',
                      T('<button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar servicio</button>')),
              er=alerta('er', 'x', 'No se pudieron leer los servicios.', 'No se muestra ningún estado, plan ni precio hasta leerlos.', ACC_RETRY))
    return T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2" style="padding-bottom:10px"><<tb>></div>
 <div style="display:flex;align-items:center;gap:10px;padding:0 18px 12px;flex:0 0 auto"><b style="font-size:15px">Servicios</b><span class="m2" style="display:{{okI}}">4 · 3 activos, 1 suspendido</span><span style="flex:1"></span><<ba>></div>
 <<lec>>
 <<l>>
</section>''', tb=tabs(TABS_CLI, 1), ba=b_agregar, lec=lectura('Agregar servicios necesita el permiso «Crear servicios»; agregar adicionales, «Agregar adicional».'), l=lista)


# =====================================================================================
# ServCliente · la pestaña Servicios
# =====================================================================================
FILAS = ''.join(fila_serv(s, ND_STATIC if s['tipo'] == 'iptv' else '', 'on' if s['id'] == 's412' and False else '') for s in SERVS)
MENU = menu_fila('menu', 'right:52px;top:448px;width:270px', [
    ('', 'ext', 'Abrir el servicio', 'S-000412 · Casa'),
    ('', 'tag', 'Agregar adicional', 'Streaming, IP pública, canales…', '{{pmF}}'),
    ('', 'cambio', 'Cambiar de plan', 'Solo planes de Internet', '{{pmF}}'),
    ('', 'fac', 'Ver sus facturas', ''),
    '-',
    ('rj', 'x', 'Retirar servicio', 'Con fecha y motivo', '{{pmF}}')])

ADIC_CAT = [('Netflix Estándar', 'Streaming · sugerido Q 85.00', True), ('HBO Max', 'Streaming · sugerido Q 60.00', False), ('IP pública', 'Una IP fija del router · Q 50.00', False), ('Canales premium', 'Cable · Q 40.00', False)]
M_ADIC = modal('m', 'adic', 'nf', 'tag', 'Agregar adicional a S-000412 · Casa',
               T('''<div><div class="lb">Adicional<span class="req">*</span></div><div class="in sel"><i:tag:16:#94A3B8>Netflix Estándar · streaming</div><div class="ay">Del catálogo de Redes del Valle. Los incluidos del plan ya están puestos.</div></div>
<div><div class="lb">Modalidad<span class="req">*</span></div><div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center"><i:cob:14>Cobrado</button><button class="ts" style="flex:1;justify-content:center"><i:regalo:14>Cortesía</button></div></div>
<div class="g2"><<pr>><<pp>></div>
<<id>>
<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Se suma a la factura del servicio desde este mes. Si el servicio se suspende, el adicional se bloquea con él.</span></div>''',
                 pr=campo2('Precio mensual', 'Q 85.00', True, ico='cob'), pp=campo2('Este mes', 'Prorrateado (Q 39.67)', False, 'Desde hoy hasta el 31 dic', cls='sel'),
                 id=campo2('Identificador (opcional)', '~correo o usuario de la cuenta', False, 'La contraseña de la cuenta se guarda cifrada en la ficha del servicio.')),
               T('<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:mas1:15>Agregar</button>'), 520)
v_m, lv_m = velo('m', ['adic'])
ISLA_ADIC = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Netflix Estándar agregado a <b>S-000412</b> · cobrado Q 85.00</span><span class="bt o">Deshacer</span>'), ISLA_ST))
NOTA_SC = notas(pila([('Estados del tablero', 'm', [('no', 'Pestaña'), ('menu', 'Menú ⋯'), ('adic', 'Agregar adicional'), ('hecho', 'Agregado (isla)')]),
                      ('Servicios', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 330)
                + preg('dónde va «Agregar servicio»', 'Hoy solo sale cuando el cliente no tiene servicios; con uno o más, se esconde en «Más».',
                       'botón principal arriba a la derecha de la pestaña Servicios, siempre visible (y se queda también en «Más»).', 'left:130px;bottom:28px;width:420px'))
tab_s('ServCliente.dc.html', 'Ficha del cliente › Servicios: «Agregar servicio» arriba a la derecha, cada servicio con su tipo (ícono + texto), plan y precio, adicionales con «+ Adicional», estado y la conexión con Nodo en IPTV; menú ⋯ con «Agregar adicional», ventana del adicional, isla, vacío, error con «Reintentar», cargando y solo lectura',
      shell2('dia', ['Día a día', 'Clientes', CLI_NOM], FRANJA + card_servicios(FILAS), MENU + v_m + M_ADIC + ISLA_ADIC + NOTA_SC),
      tlogic({'m': (['no', 'menu', 'adic', 'hecho'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, EXTRA_S + lv_m))

# =====================================================================================
# ServClienteMovil
# =====================================================================================


def fila_m(s, nodo=''):
    ads = ''.join(ad(*a) for a in s['ads'])
    return T('''<div class="ml" style="gap:6px"><div style="display:flex;gap:8px;align-items:center"><<tc>><b style="flex:1" class="el"><<n>> <span class="mono m2" style="font-weight:500"><<cod>></span></b><<mas>></div>
 <div style="display:flex;gap:8px;align-items:baseline"><span class="el" style="flex:1"><<pl>><<cp>></span><b class="num" style="font-size:12.5px"><<pre>></b></div>
 <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<est>><<nd>></div>
 <div class="ads"><<ads>><<ba>></div></div>''', tc=tipo_chip(s['tipo']), n=s['nom'], cod=s['cod'], mas=MAS_FILA, pl=s['plan'],
             cp=(f' <span class="m2">· {s["comp"]}</span>' if s['comp'] else ''), pre=s['pre'].replace(' al mes', ''), est=chip(*s['est']),
             nd=nodo.replace('margin-top:6px', 'margin-top:0'), ads=ads, ba=B_ADIC)


MC_LISTA = T('''<div style="display:{{mL}};flex-direction:column;gap:10px;padding-bottom:140px">
 <div style="display:flex;gap:10px;align-items:center"><span class="av" style="width:40px;height:40px;border-radius:12px;background:#E0E7FF;color:#3730A3">AM</span><div style="flex:1;min-width:0"><b>Ana Lucía Morales</b><span class="sub2">C-000126 · 5502-1503</span></div><<ok>></div>
 <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px"><div class="kpi2"><span>Saldo</span><b>Q 0.00</b></div><div class="kpi2"><span>Próximo</span><b>5 ene</b></div><div class="kpi2"><span>Servicios</span><b>{{kServM}}</b></div></div>
 <div class="segb" style="display:flex;overflow:auto"><button class="ts">Resumen</button><button class="ts on">Servicios<span class="c">4</span></button><button class="ts">Contactos</button><button class="ts">Facturación</button></div>
 <div style="display:{{p.lectura.v}}"><<lec>></div>
 <div style="display:{{mOk}};flex-direction:column;gap:10px"><span class="m2">4 servicios · 3 activos, 1 suspendido</span><div class="mcd"><<f>></div></div>
 <div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
 <div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>
</div>''', ok=chip('ok', 'check', 'Activo'), f=''.join(fila_m(s, ND_STATIC if s['tipo'] == 'iptv' else '') for s in SERVS),
             lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Agregar servicios o adicionales necesita permiso.'),
             v=vacio('wifi', 'Este cliente no tiene servicios', 'Agrega internet, cable, IPTV o un paquete mixto.'),
             er=m_err('No se pudieron leer los servicios.', 'No se muestra ningún estado ni precio hasta leerlos.'), sk=m_sk(4))
MC_MENU = T('''<div class="velo2" style="display:{{p.menu.v}};z-index:11"></div><div style="display:{{p.menu.v}};position:absolute;left:0;right:0;bottom:0;z-index:12;background:#fff;border-radius:22px 22px 0 0;padding:10px 14px 24px;flex-direction:column;gap:2px" class="hoja">
 <div style="width:40px;height:4px;border-radius:9px;background:#CBD5E1;align-self:center;margin:4px 0 10px"></div>
 <b style="padding:0 6px 8px">S-000412 · Casa</b>
 <div class="mi"><i:ext:17>Abrir el servicio</div><div class="mi"><i:tag:17>Agregar adicional</div><div class="mi"><i:cambio:17>Cambiar de plan</div><div class="mi"><i:fac:17>Ver sus facturas</div><hr style="border:0;border-top:1px solid #EEF0F5;width:100%"><div class="mi rj"><i:x:17>Retirar servicio</div>
</div>''')
MC_ADIC = T('''<div style="display:{{p.adic.v}};flex-direction:column;gap:12px;padding-bottom:140px">
 <<r>>
 <div><div class="lb">Adicional<span class="req">*</span></div><div class="in sel"><i:tag:16:#94A3B8>Netflix Estándar</div></div>
 <div><div class="lb">Modalidad<span class="req">*</span></div><div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Cobrado</button><button class="ts" style="flex:1;justify-content:center">Cortesía</button></div></div>
 <div class="g2"><<pr>><<pp>></div>
 <<id>>
</div>''', r=res2([('Servicio', 'S-000412 · Casa · Internet')]), pr=campo2('Precio mensual', 'Q 85.00', True), pp=campo2('Este mes', 'Prorrateado', False, cls='sel'),
             id=campo2('Identificador (opcional)', '~correo o usuario', False))
MC_ACC = T('''<div class="cacc" style="display:{{mAcc}}"><button class="btn o" style="flex:0 0 auto"><i:cob:15>Cobrar</button><button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar servicio</button></div>
<div class="cacc" style="display:{{p.adic.v}}"><button class="btn o">Cancelar</button><button class="btn p"><i:mas1:15>Agregar</button></div>''')
MT_MC = {'adic': ('Agregar adicional', 'S-000412 · Casa')}
LOG_MC = (EXTRA_S + " const p = st.p || 'lista'; const mt = " + JS(MT_MC) + "[p] || ['Ficha del cliente', 'Redes del Valle']; out.mt = mt[0]; out.ms = mt[1];"
          " out.mL = p === 'adic' ? 'none' : 'flex'; out.kServM = ({vacio: 'Ninguno', error: '—', cargando: '—'})[p] || '3'; out.mOk = ['lista', 'lectura', 'menu'].includes(p) ? 'flex' : 'none';"
          " out.mAcc = ['lista', 'vacio', 'menu'].includes(p) ? 'flex' : 'none'; out.pmB = p === 'lectura' ? 'none' : 'inline-flex';")
tab_s('ServClienteMovil.dc.html', 'Servicios del cliente en el teléfono: «Agregar servicio» fijo abajo, tarjetas con tipo, plan, precio, estado, Nodo y adicionales, hoja de acciones y agregar adicional a pantalla completa (estado {"p":"lista|vacio|error|cargando|lectura|menu|adic"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MC_LISTA + MC_ADIC, MC_ACC, 'cli', MC_MENU),
      tlogic({'p': (['lista', 'vacio', 'error', 'cargando', 'lectura', 'menu', 'adic'], 'lista')}, None, LOG_MC), movil=True)

# =====================================================================================
# ServClienteIptv · el servicio IPTV en la vista rápida, con Nodo
# =====================================================================================
# estado de la conexión con Nodo: el último envío de la cola de A6 (pendiente, enviado, rechazado, fallido, descartado)
# más «sin configurar» (no hay conector en la empresa) y «ligado desde Nodo» (§4.2 vincular)
ND = {
    'enviado': ('ok', 'check', 'En Nodo · al día'),
    'pendiente': ('wa', 'reloj', 'Enviando a Nodo · reintento 2'),
    'rechazado': ('er', 'x', 'Nodo lo rechazó'),
    'fallido': ('er', 'alerta', 'Nodo no respondió'),
    'apagado': ('ne', 'pausa', 'Nodo apagado: no se envió'),
    'sinconf': ('ne', 'info', 'Nodo sin configurar'),
    'vinculado': ('ok', 'link', 'Ligado desde Nodo'),
}
ND_JS = {k: dict(ndC=v[0], ndI=T(f'<i:{v[1]}:12>'), ndT=v[2]) for k, v in ND.items()}


def nodo_bloque(k, cuerpo):
    c, i, t = ND[k]
    return T('<div style="display:{{nb_<<k>>}};flex-direction:column;gap:8px"><div style="display:flex;align-items:center;gap:8px"><<ch>><span style="flex:1"></span><<der>></div><<x>></div>',
             k=k, ch=chip(c, i, t), der=cuerpo[0], x=cuerpo[1])


B_REINT = T('<button class="btn o sm" style="display:{{pmB}}"><i:refresh:13>Reintentar</button>')
VER_ENV = '<button class="lnk sm">Ver envíos</button>'
NODO_SEC = T('''<div class="secc"><div class="tt"><i:nube:15>Conexión con Nodo<span style="flex:1"></span><span class="sub2" style="margin:0">la plataforma de TV</span></div><<b>></div>''',
             b=''.join([
                 nodo_bloque('enviado', (VER_ENV, '<span class="m2" style="font-size:12.5px">Último envío: alta del abonado, hoy 10:12. Nodo tiene el plan, el estado y el usuario.</span>')),
                 nodo_bloque('pendiente', (VER_ENV, '<span class="m2" style="font-size:12.5px;line-height:1.5">Nodo no respondió. Se vuelve a intentar a las <b>10:47</b> (después a los 30 min, 2 h y 12 h). El servicio ya existe en Argos y se cobra; la TV conserva su último estado mientras tanto.</span>')),
                 nodo_bloque('rechazado', (B_REINT, alerta('er', 'x', 'Nodo respondió: «credenciales_invalidas».', 'No se reintenta solo. Corrige el usuario de TV y vuelve a enviar.'))),
                 nodo_bloque('fallido', (B_REINT, '<span class="m2" style="font-size:12.5px;line-height:1.5">Se intentó 5 veces en 15 horas sin respuesta. La TV conserva su último estado; Nodo nunca corta por falta de comunicación. «Reintentar» manda lo mismo otra vez.</span>')),
                 nodo_bloque('apagado', ('<button class="lnk sm">Integraciones › Nodo</button>', '<span class="m2" style="font-size:12.5px;line-height:1.5">El conector de Nodo está apagado en Redes del Valle: este cambio no se envió. Al encenderlo, «Conciliar ahora» manda el estado completo.</span>')),
                 nodo_bloque('sinconf', (T('<button class="btn o sm"><i:aj:13>Configurar Nodo</button>'), '<span class="m2" style="font-size:12.5px;line-height:1.5">Redes del Valle no tiene conector con Nodo. El servicio se cobra igual; la TV se activa cuando se configure.</span>')),
                 nodo_bloque('vinculado', (VER_ENV, '<span class="m2" style="font-size:12.5px;line-height:1.5">Este abonado ya existía en Nodo y lo ligaron desde allá el 12 dic. Desde entonces manda Argos: plan, estado y contraseña.</span>')),
             ]))
ACCESO_SEC = T('''<div class="secc"><div class="tt"><i:llave:15>Acceso a la TV</div>
 <div class="res2"><span>Usuario</span><b class="mono">amorales.sala</b><span>Contraseña</span><b>{{pwTxt}}</b></div>
 <div style="display:{{pwBtns}};gap:8px;flex-wrap:wrap"><button class="btn o sm" style="display:{{pwVer}}"><i:ojo:13>Ver contraseña</button><button class="btn o sm" style="display:{{pmB}}"><i:refresh:13>Restablecer</button></div>
 <div class="ay" style="margin:0;display:{{pwAy}}">{{pwAyT}}</div>
</div>''')
EQUIPOS_SEC = T('''<div class="secc"><div class="tt"><i:deco:15>Decodificadores y apps<span style="flex:1"></span><span class="sub2" style="margin:0">2 de 4 permitidos</span></div>
 <div><div class="eq"><span class="ico ca" style="width:32px;height:32px;border-radius:10px"><i:deco:15></span><div style="flex:1;min-width:0"><b>Decodificador · Android TV</b><span class="sub2 mono">MAC 7C:1C:4E:88:20:9A · serie AT8821044</span></div><span class="sub2" style="text-align:right">en línea<br>hace 5 min</span></div>
 <div class="eq"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:movil:15></span><div style="flex:1;min-width:0"><b>App · teléfono iOS</b><span class="sub2">sin MAC (teléfono) · desde 13 dic</span></div><span class="sub2" style="text-align:right">hace 2 días</span></div></div>
 <div class="ay" style="margin:0"><i:info:12> Los reporta Nodo cuando se activan; quedan como equipos del cliente con el rol «Decodificador».</div>
</div>''')
VR_IPTV = T('''<aside class="isla vr" role="dialog" aria-label="Vista rápida del servicio S-000977">
 <div class="ph2"><span class="ico cy" style="width:40px;height:40px;border-radius:12px"><i:play:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">S-000977 · Sala</b><div class="m2">IPTV · TV Básica · 2 pantallas · Q 95.00 al mes</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:12px">
  <div style="display:flex;gap:8px;align-items:center"><<est>><span class="m2">desde el 2 dic · router MK Centro</span></div>
  <<nodo>><<acc>><<eq>>
  <div class="secc"><div class="tt"><i:tag:15>Adicionales</div><span class="m2">Sin adicionales.</span><<ba>></div>
 </div>
 <div class="pf"><button class="lnk"><i:ext:13> Abrir el servicio</button><span style="flex:1"></span><button class="ib" aria-label="Más acciones del servicio"><i:mas:17></button></div>
</aside>''', est=chip('ok', 'check', 'Activo'), nodo=NODO_SEC, acc=ACCESO_SEC, eq=EQUIPOS_SEC, ba=B_ADIC)
M_REST = modal('n', 'restablecer', 'wa', 'refresh', '¿Restablecer la contraseña de TV de S-000977?',
               res2([('Usuario', 'amorales.sala'), ('Contraseña nueva', 'la genera Argos (8 a 64 caracteres)'), ('Se entrega', 'en persona (ajuste de Redes del Valle)')])
               + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Se manda a Nodo y las TVs y apps conectadas tendrán que entrar con la nueva. Queda en la bitácora; la contraseña nunca se escribe en ella.</span></div>'),
               T('<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:refresh:15>Restablecer</button>'), 540)
v_n, lv_n = velo('n', ['restablecer'])
ISLA_VER = T('<div style="display:{{n.ver.v}}"><<i>></div>', i=idn(T('<span><i:candado:14> Viste la contraseña de TV de <b>S-000977</b>: quedó registrado en la bitácora. Se oculta en 30 s.</span>'), ISLA_ST))
FILAS_I = ''.join(fila_serv(s, ND_DYN if s['tipo'] == 'iptv' else '', 'on' if s['tipo'] == 'iptv' else '') for s in SERVS)
NOTA_I = notas(pila([('Conexión con Nodo y acceso', 'n', [('enviado', 'Enviado'), ('pendiente', 'Enviando'), ('rechazado', 'Rechazado'), ('fallido', 'No respondió'), ('apagado', 'Nodo apagado'),
                                                          ('sinconf', 'Sin configurar'), ('vinculado', 'Ligado desde Nodo'), ('ver', 'Ver contraseña'), ('restablecer', 'Restablecer'), ('sinpermiso', 'Sin permiso')])], 320).replace('right:28px', 'right:490px')
               + preg('qué se ve de Nodo en la fila', 'El estado del envío a Nodo cambia seguido; si siempre se ve, la fila se llena de verde.',
                      'en la fila solo cuando no está al día (enviando, rechazado, no respondió, apagado); el detalle completo, en la vista rápida.', 'left:130px;bottom:28px;width:400px'))
LOG_I = (EXTRA_S + lv_n + " const n = st.n || 'pendiente'; const D = " + JS(ND_JS) + "; const k = (['ver', 'restablecer', 'sinpermiso'].includes(n)) ? 'enviado' : n; Object.assign(out, D[k]);"
         " Object.keys(D).forEach((x) => { out['nb_' + x] = x === k ? 'flex' : 'none'; }); out.ndC = out.ndC; if (k === 'enviado') { out.ndT = ''; out.ndI = ''; }"
         " const vin = n === 'vinculado'; out.pwTxt = n === 'ver' ? 'Kq7#tV2m-9' : (vin ? 'Contraseña puesta en Nodo' : '••••••••••');"
         " out.pwBtns = 'flex'; out.pwVer = (vin || n === 'sinpermiso' || n === 'ver') ? 'none' : 'inline-flex';"
         " out.pwAy = (vin || n === 'sinpermiso' || n === 'ver') ? 'block' : 'none';"
         " out.pwAyT = vin ? 'La escribió el operador en Nodo y Argos no la conoce. «Restablecer» genera una nueva y la manda a Nodo.' : (n === 'ver' ? 'Visible por 30 s. La consulta queda en la bitácora con tu nombre.' : 'Ver la contraseña necesita el permiso «Ver credenciales de IPTV».');"
         " if (n === 'sinpermiso') { out.pmB = 'none'; }")
tab_s('ServClienteIptv.dc.html', 'El servicio IPTV en la vista rápida de la pestaña Servicios: conexión con Nodo (enviado, enviando con reintentos, rechazado con «Reintentar», no respondió, conector apagado, sin configurar, ligado desde Nodo), usuario y contraseña de TV (ver auditado, «Contraseña puesta en Nodo», restablecer) y los decodificadores y apps que reporta Nodo',
      shell2('dia', ['Día a día', 'Clientes', CLI_NOM], FRANJA + card_servicios(FILAS_I), VR_IPTV + v_n + M_REST + ISLA_VER + NOTA_I),
      tlogic({'n': (['enviado', 'pendiente', 'rechazado', 'fallido', 'apagado', 'sinconf', 'vinculado', 'ver', 'restablecer', 'sinpermiso'], 'pendiente'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_I))

# --- teléfono
MI = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<tc>><<est>><span class="m2">TV Básica · 2 pantallas · Q 95.00</span></div>
 <<nodo>><<acc>><<eq>>
</div>''', tc=tipo_chip('iptv'), est=chip('ok', 'check', 'Activo'), nodo=NODO_SEC, acc=ACCESO_SEC, eq=EQUIPOS_SEC)
MI_ACC = T('<div class="cacc" style="display:{{pmF}}"><button class="btn o"><i:tag:15>Adicional</button><button class="btn p"><i:ext:15>Abrir servicio</button></div>')
M_REST_M = T('''<div class="velo2" style="display:{{n.restablecer.v}};z-index:11"></div><div class="hoja" style="display:{{n.restablecer.v}};position:absolute;left:0;right:0;bottom:0;z-index:12;background:#fff;border-radius:22px 22px 0 0;padding:16px 16px 24px;flex-direction:column;gap:12px">
 <b style="font-size:16px">¿Restablecer la contraseña de TV?</b><<r>>
 <span class="m2" style="font-size:12.5px;line-height:1.5">Se manda a Nodo; las TVs y apps conectadas tendrán que entrar con la nueva.</span>
 <div style="display:flex;gap:8px"><button class="btn o" style="flex:1;justify-content:center">Cancelar</button><button class="btn p" style="flex:1;justify-content:center"><i:refresh:15>Restablecer</button></div>
</div>''', r=res2([('Usuario', 'amorales.sala'), ('Se entrega', 'en persona')]))
ISLA_VER_M = T('<div style="display:{{n.ver.v}}"><<i>></div>', i=idn(T('<span><i:candado:14> Quedó en la bitácora. Se oculta en 30 s.</span>'), '', 'm'))
LOG_IM = LOG_I.replace(lv_n, '')
tab_s('ServClienteIptvMovil.dc.html', 'El servicio IPTV en el teléfono: conexión con Nodo con sus estados, acceso a la TV (ver auditado, restablecer, «Contraseña puesta en Nodo») y decodificadores (estado {"n":"enviado|pendiente|rechazado|fallido|apagado|sinconf|vinculado|ver|restablecer|sinpermiso"})',
      mfr(cab_m('S-000977 · Sala', 'IPTV · Ana Lucía Morales'), MI, MI_ACC, 'cli', M_REST_M + ISLA_VER_M),
      tlogic({'n': (['enviado', 'pendiente', 'rechazado', 'fallido', 'apagado', 'sinconf', 'vinculado', 'ver', 'restablecer', 'sinpermiso'], 'pendiente'), 'pm': PM_IDS}, None, LOG_IM), movil=True)

# =====================================================================================
# ServAlta · nuevo servicio: primero el tipo, luego el plan filtrado
# =====================================================================================
TIPOS_TXT = [('internet', 'Navegar: router, velocidad e IP'), ('cable', 'TV por la fibra (ONU), sin router'), ('iptv', 'TV por internet con Nodo'), ('mixto', 'Paquete de 2 o 3 en uno')]


def tipos_sel(sel_expr):
    return '<div class="tip4" role="radiogroup" aria-label="Tipo de servicio">' + ''.join(
        T('<button class="met {{<<g>>_<<k>>}}" role="radio"><span class="ico <<c>>" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><b><<n>></b><small><<x>></small></button>',
          g=sel_expr, k=k, c=TIPO[k][0], i=TIPO[k][1], n=TIPO[k][2], x=x) for k, x in TIPOS_TXT) + '</div>'


def plan(on, nom, sub, pre, off='', extra=''):
    return T('<div class="pl <<c>>" role="radio"><span class="rd <<r>>"></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<s>></span><<x>></div><b class="num"><<p>></b></div>',
             c=('on' if on else '') + (' off' if off else ''), r='on' if on else '', n=nom, s=sub, p=pre, x=extra)


PLANES = {
    'internet': [plan(True, 'Fibra 50 Mbps', 'Residencial · 50/25 Mbps', 'Q 225.00'), plan(False, 'Fibra 100 Mbps', 'Residencial · 100/50 Mbps', 'Q 325.00'), plan(False, 'Inalámbrico 10 Mbps', 'Residencial · 10/5 Mbps', 'Q 150.00')],
    'cable': [plan(True, 'Cable 90 canales', 'Por la fibra · sin velocidad', 'Q 120.00'), plan(False, 'Cable básico 50 canales', 'Por la fibra · sin velocidad', 'Q 80.00')],
    'mixto': [plan(False, 'Combo Hogar 20 + Cable', 'Internet 20 Mbps + Cable', 'Q 275.00'),
              plan(True, 'Triple 50', 'Internet 50 Mbps + Cable + IPTV (2 pantallas)', 'Q 380.00', extra='<span class="sub2">Internet Q 225.00 · Cable Q 80.00 · IPTV Q 75.00</span>')],
}


def sec_plan(k, n):
    return T('''<div class="fs"><div class="tt"><span class="paso">2</span>Plan<span style="flex:1"></span><span class="sub2" style="margin:0"><<n>> planes de <<t>></span></div><div style="display:flex;flex-direction:column;gap:6px"><<p>></div></div>''',
             n=n, t=TIPO[k][2] if k != 'mixto' else 'paquete', p=''.join(PLANES[k]))


SEC_RED = T('''<div class="fs"><div class="tt"><span class="paso">3</span>Conexión<span style="flex:1"></span><span class="sub2" style="margin:0">la de su router</span></div>
 <div class="g2"><<r>><<c>></div><div class="g2"><<u>><<ip>></div></div>''',
            r=campo2('Router', 'MK Centro', True, ico='router', cls='sel'), c=campo2('Tipo de conexión', 'PPPoE (la del router)', False, 'Lo decide el router.'),
            u=campo2('Usuario PPPoE', 'amorales.casa2', False, 'Generado; puedes cambiarlo.'), ip=campo2('IPv4', 'Automática de la red del router', False, cls='sel'))
SEC_CABLE = T('''<div class="fs"><div class="tt"><span class="paso">3</span>Instalación<span style="flex:1"></span><<ch>></div>
 <div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5"><b>Sin router ni IP:</b> la señal de cable llega por la fibra. Se corta y se reconecta desde la ONU (SmartOLT); la ONU se asigna al instalar, en la tarjeta «Equipo».</span></div>
 <div class="g2"><<pu>><<di>></div></div>''', ch=chip('ca', 'tv', 'Sin router'), pu=campo2('Televisores', '3', False, 'Informativo, para el técnico.'), di=campo2('Dirección', 'La del cliente · zona 3', False, cls='sel'))
SEC_MIXTO = T('''<div class="fs"><div class="tt"><span class="paso">3</span>Lo que incluye el paquete</div>
 <div class="eq"><<c1>><div style="flex:1;min-width:0"><b>Internet 50 Mbps</b><span class="sub2">Router MK Centro · PPPoE · usuario amorales.casa2 · IP automática</span></div><button class="lnk sm">Cambiar</button></div>
 <div class="eq"><<c2>><div style="flex:1;min-width:0"><b>Cable</b><span class="sub2">Por la misma ONU · 3 televisores</span></div><button class="lnk sm">Cambiar</button></div>
 <div class="eq"><<c3>><div style="flex:1;min-width:0"><b>IPTV · 2 pantallas</b><span class="sub2">Usuario de TV <span class="mono">amorales.casa2</span> (generado) · se envía a Nodo</span></div><button class="lnk sm">Cambiar</button></div>
 <div class="ay" style="margin:0">Un solo servicio y una sola factura. Si se atrasa, internet se limita y el cable y la TV se cortan juntos.</div></div>''',
              c1=tipo_chip('internet'), c2=tipo_chip('cable'), c3=tipo_chip('iptv'))
SEC_DATOS = T('<div class="fs"><div class="tt"><span class="paso">4</span>Datos del servicio</div><div class="g2"><<n>><<f>></div></div>',
              n=campo2('Nombre (opcional)', '~Casa, Negocio…', False), f=campo2('Facturación', 'Plantilla del mes (por defecto)', False, cls='sel'))
SEC_TIPO = T('<div class="fs"><div class="tt"><span class="paso">1</span>¿Qué servicio?</div><<t>></div>', t=tipos_sel('ta'))
PLAN_OFF = T('<div class="fs dis" aria-disabled="true"><div class="tt"><span class="paso">2</span>Plan</div><span class="m2">Elige primero el tipo: los planes se filtran por él.</span></div>')


def cuerpo_alta():
    return T('''<<t>>
<div style="display:{{a.tipo.v}};flex-direction:column;gap:14px"><<off>></div>
<div style="display:{{a.internet.v}};flex-direction:column;gap:14px"><<pi>><<red>><<dat>></div>
<div style="display:{{a.cable.v}};flex-direction:column;gap:14px"><<pc>><<cab>><<dat>></div>
<div style="display:{{a.mixto.v}};flex-direction:column;gap:14px"><<pm>><<mix>><<dat>></div>''',
             t=SEC_TIPO, off=PLAN_OFF, pi=sec_plan('internet', 6), red=SEC_RED, dat=SEC_DATOS, pc=sec_plan('cable', 2), cab=SEC_CABLE, pm=sec_plan('mixto', 2), mix=SEC_MIXTO)


P_ALTA = lado('al', 'si', 'mas1', 'nf', 'Nuevo servicio', 'Ana Lucía Morales · Redes del Valle', cuerpo_alta(),
              T('<span class="m2" style="flex:1">{{altaRes}}</span><button class="btn g">Cancelar</button><button class="btn p {{altaDis}}"><i:check:15>Crear servicio</button>'), 620)
ISLA_ALTA = T('<div style="display:{{a.creado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Servicio <b>S-001044 · Cable</b> creado · queda pendiente de instalar la ONU</span><span class="bt o">Abrir</span>'), ISLA_ST))
NOTA_A = notas(pila([('Tipo elegido', 'a', [('tipo', 'Sin elegir'), ('internet', 'Internet'), ('cable', 'Cable'), ('mixto', 'Mixto'), ('creado', 'Creado (isla)')])], 300).replace('right:28px', 'right:660px')
               + preg('cable, IPTV y mixto: ¿tipo de servicio o adicional?', 'Un servicio tiene su plan, su factura y se corta; un adicional (Netflix, IP pública) cuelga de un servicio.',
                      'cable e IPTV como tipo de servicio con su plan cuando son una línea propia; lo demás, adicional de un servicio.', 'left:130px;bottom:230px;width:440px'))
LOG_A = (EXTRA_S + " const a = st.a || 'cable'; const sel = a === 'creado' ? 'cable' : a; ['internet','cable','iptv','mixto'].forEach((k) => { out['ta_' + k] = k === sel ? 'on' : ''; });"
         " out.al = { si: { v: a === 'creado' ? 'none' : 'flex' } }; out.velo_al = a === 'creado' ? 'none' : 'block';"
         " out.altaRes = {tipo: 'Elige el tipo y el plan', internet: 'Internet · Fibra 50 Mbps · Q 225.00 al mes', cable: 'Cable · Cable 90 canales · Q 120.00 al mes', mixto: 'Mixto · Triple 50 · Q 380.00 al mes'}[a] || '';"
         " out.altaDis = a === 'tipo' ? 'dis' : '';")
VELO_AL = '<div class="velo2" style="display:{{velo_al}}"></div>'
tab_s('ServAlta.dc.html', 'Nuevo servicio en panel lateral: 1 el tipo (Internet, Cable, IPTV, Mixto), 2 el plan filtrado por tipo, 3 la conexión (Internet con router; Cable sin router ni IP, por la ONU; Mixto con lo que incluye y el precio de cada parte) y 4 los datos; el servicio creado en la isla',
      shell2('dia', ['Día a día', 'Clientes', CLI_NOM], FRANJA + card_servicios(FILAS), VELO_AL + P_ALTA + ISLA_ALTA + NOTA_A),
      tlogic({'a': (['tipo', 'internet', 'cable', 'mixto', 'creado'], 'cable'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_A))

# --- teléfono, por pasos
MA = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{p.tipo.v}};flex-direction:column;gap:10px"><b>¿Qué servicio?</b><div class="tip4" style="grid-template-columns:1fr 1fr"><<t>></div></div>
 <div style="display:{{p.plan.v}};flex-direction:column;gap:8px"><div style="display:flex;gap:8px;align-items:center"><<ti>><span class="m2" style="flex:1">6 planes de Internet</span><button class="lnk sm">Cambiar tipo</button></div><<pi>></div>
 <div style="display:{{p.cable.v}};flex-direction:column;gap:10px"><div style="display:flex;gap:8px;align-items:center"><<tc>><span class="m2" style="flex:1">2 planes de Cable</span><button class="lnk sm">Cambiar tipo</button></div><<pc>><<cab>></div>
 <div style="display:{{p.mixto.v}};flex-direction:column;gap:10px"><div style="display:flex;gap:8px;align-items:center"><<tm>><span class="m2" style="flex:1">2 paquetes</span><button class="lnk sm">Cambiar tipo</button></div><<pm>><<mix>></div>
</div>''', t=''.join(T('<button class="met {{ta_<<k>>}}"><span class="ico <<c>>" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><b><<n>></b><small><<x>></small></button>', k=k, c=TIPO[k][0], i=TIPO[k][1], n=TIPO[k][2], x=x) for k, x in TIPOS_TXT),
       ti=tipo_chip('internet'), pi=''.join(PLANES['internet']), tc=tipo_chip('cable'), pc=''.join(PLANES['cable']),
       cab='<div class="pn" style="font-size:12.5px;line-height:1.5"><b>Sin router ni IP.</b> La señal va por la fibra; la ONU se asigna al instalar.</div>',
       tm=tipo_chip('mixto'), pm=''.join(PLANES['mixto']), mix=SEC_MIXTO.replace('<span class="paso">3</span>', ''))
MA_ACC = T('<div class="cacc"><button class="btn p {{mDis}}">{{mBtn}}</button></div>')
MT_MA = {'tipo': ('Nuevo servicio', 'Paso 1 de 3 · Tipo'), 'plan': ('Nuevo servicio', 'Paso 2 de 3 · Plan'), 'cable': ('Nuevo servicio', 'Paso 2 de 3 · Plan'), 'mixto': ('Nuevo servicio', 'Paso 2 de 3 · Paquete')}
LOG_MA = (EXTRA_S + " const p = st.p || 'tipo'; const mt = " + JS(MT_MA) + "[p]; out.mt = mt[0]; out.ms = mt[1];"
          " const sel = {plan: 'internet', cable: 'cable', mixto: 'mixto'}[p]; ['internet','cable','iptv','mixto'].forEach((k) => { out['ta_' + k] = k === sel ? 'on' : ''; });"
          " out.mDis = p === 'tipo' ? 'dis' : ''; out.mBtn = p === 'tipo' ? 'Elige un tipo' : 'Siguiente: datos';")
tab_s('ServAltaMovil.dc.html', 'Nuevo servicio en el teléfono por pasos: el tipo en 4 botones grandes, luego los planes de ese tipo; cable sin router y mixto con lo que incluye (estado {"p":"tipo|plan|cable|mixto"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MA, MA_ACC, 'cli'),
      tlogic({'p': (['tipo', 'plan', 'cable', 'mixto'], 'tipo')}, None, LOG_MA), movil=True)

# =====================================================================================
# ServAltaIptv · alta de IPTV con Nodo
# =====================================================================================
PLANES_TV = (plan(True, 'TV Básica', '2 pantallas · 60 canales en 4 grupos', 'Q 95.00')
             + plan(False, 'TV Plus', '4 pantallas · 120 canales en 7 grupos', 'Q 150.00')
             + plan(False, 'TV Deportes', '3 pantallas · 80 canales', 'Q 175.00', off=True,
                    extra=T('<span class="nd wa" style="margin-top:4px"><i:reloj:12>Aún no está en Nodo: no se puede asignar</span>')))
SEC_PLAN_TV = T('''<div class="fs"><div class="tt"><span class="paso">2</span>Plan de IPTV<span style="flex:1"></span><span class="sub2" style="margin:0">solo los que ya están en Nodo</span></div>
 <div style="display:flex;flex-direction:column;gap:6px"><<p>></div>
 <div style="display:{{i.nosinc.v}}"><<e>></div></div>''', p=PLANES_TV,
                  e=alerta('er', 'x', 'No se puede asignar «TV Deportes»:', 'el plan todavía no está en Nodo (iptv_plan_sin_sincronizar). Sincronízalo desde el plan y vuelve a intentar.', T('<button class="btn o sm" style="flex:0 0 auto"><i:ext:13>Ir al plan</button>')))
GEN = T('<button class="btn o" style="flex:0 0 auto"><i:dado:15>Generar</button>')
SEC_TV = T('''<div class="fs"><div class="tt"><span class="paso">3</span>Acceso a la TV<span style="flex:1"></span><span class="sub2" style="margin:0">lo usa la TV y la app</span></div>
 <div><div class="lb">Usuario de TV<span class="req">*</span></div><div class="inb"><div class="in mono {{uErr}}">{{uVal}}</div><<g>></div><div class="erm" style="display:{{uErrV}}"><i:alerta:13>{{uErrT}}</div><div class="ay" style="display:{{uAyV}}">4 a 32: minúsculas, números, punto, guion o guion bajo. No se repite en Nodo.</div></div>
 <div><div class="lb">Contraseña de TV<span class="req">*</span></div><div class="inb"><div class="in mono">{{pVal}}<span style="flex:1"></span><i:ojo:16:#94A3B8></div><<g>></div><div class="ay">8 a 64 caracteres, sin espacios. Se guarda cifrada y viaja solo a Nodo.</div></div>
 <div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Entrega al cliente: <b>en persona</b> (ajuste de Redes del Valle). El técnico también puede escribirlas en Iris al instalar.</span></div></div>''', g=GEN)
SEC_RED_TV = T('''<div class="fs"><div class="tt"><span class="paso">4</span>Red<span style="flex:1"></span><span class="sub2" style="margin:0">la TV va por internet</span></div><div class="g2"><<r>><<c>></div></div>''',
               r=campo2('Router', 'MK Centro', True, ico='router', cls='sel'), c=campo2('Tipo de conexión', 'PPPoE (la del router)', False, 'Lo decide el router.'))
SEC_DECO = T('''<div class="fs"><div class="tt"><span class="paso">5</span>Decodificador</div>
 <div class="eq" style="border:0;padding:0"><span class="ico ca" style="width:32px;height:32px;border-radius:10px"><i:deco:15></span><span class="m2" style="font-size:12.5px;line-height:1.5;flex:1">No se escribe aquí. Cuando el decodificador o la app se activan, Nodo avisa a Argos y queda como equipo del cliente con el rol «Decodificador». El técnico también lo registra en Iris al instalar.</span></div></div>''')
TOP_ALERTA = T('''<div style="display:{{i.apagado.v}}"><<a>></div><div style="display:{{i.sinconf.v}}"><<b>></div>''',
               a=alerta('wa', 'pausa', 'El conector de Nodo está apagado.', 'El servicio se crea y se cobra, pero no se envía a Nodo hasta encenderlo; entonces «Conciliar ahora» lo manda.'),
               b=alerta('ne', 'info', 'Redes del Valle no tiene conector con Nodo.', 'Puedes crear el servicio; la TV se activa cuando se configure Nodo.', T('<button class="btn o sm" style="flex:0 0 auto"><i:aj:13>Configurar</button>')))
SEC_TIPO_TV = T('<div class="fs"><div class="tt"><span class="paso">1</span>¿Qué servicio?</div><<t>></div>', t=tipos_sel('tv'))
P_ALTA_TV = lado('ai', 'si', 'mas1', 'nf', 'Nuevo servicio', 'Ana Lucía Morales · Redes del Valle',
                 TOP_ALERTA + SEC_TIPO_TV + SEC_PLAN_TV + SEC_TV + SEC_RED_TV + SEC_DECO,
                 T('<span class="m2" style="flex:1">IPTV · TV Básica · Q 95.00 al mes</span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Crear servicio</button>'), 620)
ISLAS_TV = T('''<div style="display:{{i.creado.v}}"><<a>></div><div style="display:{{i.pendiente.v}}"><<b>></div>''',
             a=idn(T('<span class="ok"><i:check:16></span><span>Servicio <b>S-000977 · IPTV</b> creado y enviado a Nodo</span><span class="bt o">Abrir</span>'), ISLA_ST),
             b=idn(T('<span style="color:#FCD34D"><i:reloj:16></span><span>Servicio <b>S-000977</b> creado en Argos · Nodo no respondió: se reintenta solo</span><span class="bt o">Ver</span>'), ISLA_ST))
NOTA_TV = notas(pila([('Alta de IPTV', 'i', [('listo', 'Generado'), ('escrito', 'Escrito a mano'), ('ocupado', 'Usuario ocupado'), ('invalido', 'Formato inválido'), ('nosinc', 'Plan sin sincronizar'),
                                             ('apagado', 'Nodo apagado'), ('sinconf', 'Sin configurar'), ('creado', 'Creado y enviado'), ('pendiente', 'Creado, Nodo no respondió')])], 300).replace('right:28px', 'right:660px')
                + preg('usuario y contraseña de TV', '¿Los inventa Argos o los escribe quien da de alta?',
                       'que Argos los genere al abrir el alta (con el nombre del cliente) y se puedan cambiar a mano o con «Generar».', 'left:130px;bottom:300px;width:420px'))
UVAL = {'listo': 'amorales.sala', 'escrito': 'ana.morales', 'ocupado': 'amorales', 'invalido': 'Ana Morales', 'nosinc': 'amorales.sala', 'apagado': 'amorales.sala', 'sinconf': 'amorales.sala'}
UERR = {'ocupado': '«amorales» ya lo usa otro servicio en este Nodo (iptv_usuario_ocupado). Prueba «amorales.sala» o genera uno.',
        'invalido': 'Solo minúsculas, números, punto, guion y guion bajo, de 4 a 32 (credenciales_invalidas).'}
LOG_TV = (EXTRA_S + " const i = st.i || 'listo'; const U = " + JS(UVAL) + "; const E = " + JS(UERR) + ";"
          " ['internet','cable','iptv','mixto'].forEach((k) => { out['tv_' + k] = k === 'iptv' ? 'on' : ''; });"
          " const fin = (i === 'creado' || i === 'pendiente'); out.ai = { si: { v: fin ? 'none' : 'flex' } }; out.velo_ai = fin ? 'none' : 'block';"
          " out.uVal = U[i] || 'amorales.sala'; out.pVal = i === 'escrito' ? 'Tele#2026sala' : 'Kq7#tV2m-9';"
          " out.uErr = E[i] ? 'err' : ''; out.uErrV = E[i] ? 'flex' : 'none'; out.uErrT = E[i] || ''; out.uAyV = E[i] ? 'none' : 'block';")
tab_s('ServAltaIptv.dc.html', 'Alta de un servicio IPTV con Nodo: solo los planes que ya están en Nodo (el que no, apagado con su motivo y el 422), usuario y contraseña de TV escritos o «Generar», usuario ocupado y formato inválido en el campo, router, decodificador (lo reporta Nodo), Nodo apagado o sin configurar, y el servicio creado con el envío a Nodo hecho o pendiente',
      shell2('dia', ['Día a día', 'Clientes', CLI_NOM], FRANJA + card_servicios(FILAS), '<div class="velo2" style="display:{{velo_ai}}"></div>' + P_ALTA_TV + ISLAS_TV + NOTA_TV),
      tlogic({'i': (['listo', 'escrito', 'ocupado', 'invalido', 'nosinc', 'apagado', 'sinconf', 'creado', 'pendiente'], 'listo'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_TV))

# --- teléfono
MTV = T('''<div style="display:{{mtvF}};flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{i.apagado.v}}"><<ap>></div>
 <div style="display:flex;gap:8px;align-items:center"><<ti>><span class="m2" style="flex:1">Planes que ya están en Nodo</span><button class="lnk sm">Cambiar tipo</button></div>
 <<pl>>
 <div style="display:{{i.nosinc.v}}"><<ns>></div>
 <div><div class="lb">Usuario de TV<span class="req">*</span></div><div class="inb"><div class="in mono {{uErr}}">{{uVal}}</div><<g>></div><div class="erm" style="display:{{uErrV}}"><i:alerta:13>{{uErrT}}</div></div>
 <div><div class="lb">Contraseña de TV<span class="req">*</span></div><div class="inb"><div class="in mono">Kq7#tV2m-9</div><<g>></div><div class="ay">Se guarda cifrada y viaja solo a Nodo.</div></div>
 <<rt>>
 <div class="pn" style="font-size:12.5px;line-height:1.5">El decodificador no se escribe aquí: lo reporta Nodo al activarse.</div>
</div>
<div style="display:{{i.creado.v}};flex-direction:column;gap:12px;align-items:center;text-align:center;padding:40px 10px">
 <span class="ico ok" style="width:64px;height:64px;border-radius:999px"><i:check:30></span><b style="font-size:19px">Servicio creado</b>
 <span class="m2">S-000977 · IPTV · TV Básica</span><<env>>
 <span class="m2" style="font-size:12.5px;line-height:1.5">Usuario de TV <b class="mono">amorales.sala</b>. La contraseña se entrega en persona.</span>
</div>''', ap=alerta('wa', 'pausa', 'Nodo está apagado.', 'Se crea y se cobra; se envía al encenderlo.'), ti=tipo_chip('iptv'), pl=PLANES_TV,
        ns=alerta('er', 'x', 'TV Deportes aún no está en Nodo.', 'Sincroniza el plan primero.'), g=GEN.replace('Generar', '').replace('<button class="btn o"', '<button class="btn o" aria-label="Generar" title="Generar"'),
        rt=campo2('Router', 'MK Centro', True, ico='router', cls='sel'), env=chip('wa', 'reloj', 'Enviando a Nodo · reintento 1'))
MTV_ACC = T('<div class="cacc" style="display:{{mtvF}}"><button class="btn p"><i:check:15>Crear servicio</button></div><div class="cacc" style="display:{{i.creado.v}}"><button class="btn o">Ver el servicio</button><button class="btn p">Listo</button></div>')
LOG_MTV = (LOG_TV + " out.mtvF = i === 'creado' ? 'none' : 'flex';")
tab_s('ServAltaIptvMovil.dc.html', 'Alta de IPTV en el teléfono: planes sincronizados con Nodo, usuario y contraseña con «Generar», usuario ocupado, plan sin sincronizar, Nodo apagado y el servicio creado con el envío a Nodo en curso (estado {"i":"listo|ocupado|nosinc|apagado|creado"})',
      mfr(cab_m('Nuevo servicio · IPTV', 'Paso 2 de 3 · Plan y acceso'), MTV, MTV_ACC, 'cli'),
      tlogic({'i': (['listo', 'ocupado', 'nosinc', 'apagado', 'creado'], 'listo')}, None, LOG_MTV), movil=True)


# =====================================================================================
# canvas.json: página «Servicios del cliente (propuesta 17 dic, pendiente de aprobar)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'servicios_cliente_1217'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Servicios del cliente (propuesta 17 dic, pendiente de aprobar)'})
    d['notes']['tituloServCliente1217'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Servicios del cliente · propuesta (17 dic): botón visible, tipos de servicio, adicionales y Nodo', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloServCliente1217' not in d['noteOrder']:
        d['noteOrder'].append('tituloServCliente1217')
    pares = [('ServCliente.dc.html', 'ServClienteMovil.dc.html'), ('ServClienteIptv.dc.html', 'ServClienteIptvMovil.dc.html'),
             ('ServAlta.dc.html', 'ServAltaMovil.dc.html'), ('ServAltaIptv.dc.html', 'ServAltaIptvMovil.dc.html')]
    titulos = {b[0]: b[1] for b in BOARDS}
    for i, (fn, mfn) in enumerate(pares):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': pid, 'title': titulos[fn], 'w': 1280, 'x': 0, 'y': i * 1000}
        d['boards'][mfn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': pid, 'title': titulos[mfn], 'w': 390, 'x': 1360, 'y': i * 1000}
        for x in (fn, mfn):
            if x not in d['order']:
                d['order'].append(x)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
shutil.rmtree(_TMP, ignore_errors=True)
print('listo:', len(BOARDS), 'tableros')
