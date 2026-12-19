# Configuración de TV · PROPUESTA (18 dic 2026, pendiente de aprobar). Nada de esto es regla todavía.
# Pedido del líder (18 dic): las pantallas de configuración de la TV que aún no tienen tablero, con la API ya hecha
# (todavía no en main):
#   · Nodo (IPTV), pedido N-A7 de .claude/integration/contratos/nodo-iptv.md (rama agente/a6-nodo-conciliar):
#     apps/api/app/integraciones/nodo/README.md, apps/api/app/core/README.md («IPTV con Nodo») y las filas de A4 del
#     17 y 18 dic en .claude/integration/a1.md y a6.md.
#   · CATV por modelo de ONU en el ACS (rama agente/a6-catv-corte): README de apps/api/app/integraciones/equipos/
#     («Corte y reconexión del CATV por SmartOLT o el ACS») y /integraciones/acs/modelos-catv.
# La ficha del servicio IPTV (usuario y contraseña de TV, ver auditado, restablecer, «Contraseña puesta en Nodo» y
# decodificadores) ya está en ServClienteIptv y ServClienteIptvMovil («Servicios del cliente», aprobada el 17 dic): aquí
# solo se dibuja lo que cambia (TvNodoFicha). Forma de trabajar copiada de servicios_cliente_1217.py.
# Sistema visual de auditoria-2026-11-30.md: paleta viva (ícono + texto + color), pestañas segmentadas dentro de la
# tarjeta, un solo nivel de tarjeta, alertas con barra de color, confirmación de 4 niveles e isla dinámica.
#
#   TvNodo              Ajustes › Integraciones › Nodo (IPTV): estado y «Probar conexión», encendido, pestañas Conexión
#                       (URL, token, secreto de salida, «Regenerar secreto de entrada» que se ve una sola vez, empresas que
#                       comparten el Nodo), Envíos (por revisar, en cola, todos, con «Reintentar»), Conciliación (corridas,
#                       contadores, ejemplos, «Conciliar ahora»), Acceso de Nodo (tokens del usuario de integración:
#                       generar y revocar) y Entrega de la clave (ajuste por empresa iptv.entrega_credenciales).
#   TvNodoMovil         lo mismo en el teléfono, por pantallas.
#   TvNodoPlan          el formulario del plan con IPTV: pantallas, equipos máximos, grupos de canales del catálogo de
#                       Nodo y «En Nodo» con su estado de sincronización y «Reintentar».
#   TvNodoPlanMovil     lo mismo en el teléfono.
#   TvNodoFicha         lo que cambia en la vista rápida del servicio IPTV respecto de ServClienteIptv: restablecer con
#                       «Generar» o escribirla, cómo se entrega según el ajuste, y primer ingreso.
#   TvNodoFichaMovil    lo mismo en el teléfono.
#   TvCatvModelos       Ajustes › Integraciones › ACS (GenieACS) › Cable por modelo: lista de modelos con la ruta TR-069,
#                       encendido y apagado, tipo y nota; crear y editar (con version), «Probar» guardado o en vivo con un
#                       servicio (no cambia nada en el equipo), 409, 422, quitar, ayuda corta.
#   TvCatvModelosMovil  lo mismo en el teléfono.
#
# Estados (render.js): en todos {"tema":"osc"} oscuro y {"notas":"no"} (oculta anotaciones y preguntas).
#   TvNodo        {"t":"conexion|envios|conciliacion|acceso|entrega"}, {"c":"operativo|sinprobar|falla|apagado|sinconf"},
#                 {"m":"no|regenerar|secreto|apagar|probado|conflicto|reintentado|conciliando|encurso|generar|token|
#                 revocar|guardado"}, {"e":"ok|vacio|error|cargando"}, {"pm":"todo|lectura"}.
#   TvNodoMovil   {"p":"conexion|secreto|envios|conciliacion|corrida|acceso|token|entrega|error|cargando|lectura|sinconf"}.
#   TvNodoPlan    {"s":"enviado|pendiente|rechazado|fallido|nunca|apagado|sinconf"}, {"g":"ok|error|cargando|borrado|vacio"},
#                 {"v":"ok|e422|guardado"}, {"pm":"todo|lectura"}.
#   TvNodoPlanMovil {"p":"tv|grupos|sinc|error"}.
#   TvNodoFicha   {"r":"generar|escribir|ninguno|iris|argos|hecho|e422"}; TvNodoFichaMovil {"r":"generar|escribir|hecho"}.
#   TvCatvModelos {"m":"no|nuevo|editar|e422|e409|repetido|probar|prueba_ok|prueba_err|prueba_acs|quitar|guardado"},
#                 {"e":"ok|vacio|error|cargando"}, {"a":"operativo|apagado"}, {"pm":"todo|lectura"}.
#   TvCatvModelosMovil {"p":"lista|form|e422|probar|resultado|vacio|error|cargando|lectura"}.
# La marca violeta «◆» = API que falta (tabla en decisiones-pm.md, «Configuración de TV»).
# Uso: python3 tv_config_1218.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 tv_config_1218.py
import os
import json
import shutil
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de conta_b5b10.py (que trae lo de pendientes_1203.py) hasta antes de sus tableros, en una carpeta temporal
_TMP = tempfile.mkdtemp(prefix='tvconf-')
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
ic['envio'] = '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>'
ic['balanza'] = '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>'
ic['pantalla'] = '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>'
ic['ruta'] = '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>'
ic['wa'] = '<path d="M21 12a9 9 0 0 1-13.5 7.8L3 21l1.2-4.4A9 9 0 1 1 21 12z"/>'

EMP = 'Redes del Valle'

CSS_T = CSS_B + '''
.ni{display:flex;align-items:center;gap:10px;padding:0 10px;height:32px;border-radius:9px;font-size:13px;color:#334155;white-space:nowrap}
.ni svg{color:#64748B;flex:0 0 auto}.ni.on{background:#EEF2FF;color:#3730A3;font-weight:600}.ni.on svg{color:#4F46E5}
.ng{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:12px 10px 4px}
.osc .ni{color:#CBD5E1}.osc .ni svg{color:#94A3B8}.osc .ni.on{background:rgba(129,140,248,.16);color:#C7D2FE}.osc .ni.on svg{color:#A5B4FC}.osc .ng{color:#94A3B8}
.eq2{display:flex;gap:10px;align-items:center;padding:9px 0;border-top:1px solid #F1F5F9;font-size:13px}.eq2:first-child{border-top:0}.osc .eq2{border-color:#1A2235}
.sx{display:flex;flex-direction:column;gap:10px;padding:14px 18px;border-top:1px solid #EEF0F5;flex:0 0 auto}
.sx:first-child{border-top:0}.osc .sx{border-color:#1E2638}
.sx .st{display:flex;align-items:center;gap:8px}
.sx .st b{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B}
.osc .sx .st b{color:#94A3B8}
.kvr{display:grid;grid-template-columns:200px minmax(0,1fr) auto;gap:12px;align-items:center;font-size:13px;padding:8px 0;border-bottom:1px solid #F1F5F9;min-height:22px}
.kvr:last-child{border-bottom:0}.osc .kvr{border-color:#1A2235}
.kvr>span:first-child{color:#64748B}.osc .kvr>span:first-child{color:#94A3B8}
.kvr small{display:block;font-size:11.5px;color:#64748B;font-weight:500}.osc .kvr small{color:#94A3B8}
.msk{font-family:ui-monospace,Menlo,monospace;letter-spacing:.12em;color:#475569}.osc .msk{color:#CBD5E1}
.dos{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:0;flex:1;min-height:0}
.dos>div{min-width:0;display:flex;flex-direction:column}
.dos>div+div{border-left:1px solid #EEF0F5}.osc .dos>div+div{border-color:#1E2638}
.cnx{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.cnx .kpi2 b{font-size:20px}.cnx .kpi2 small{font-size:11.5px;color:#64748B}.osc .cnx .kpi2 small{color:#94A3B8}
.franja{display:flex;align-items:center;gap:14px;padding:14px 18px;border-bottom:1px solid #EEF0F5;flex:0 0 auto}
.osc .franja{border-color:#1E2638}
.sec{display:flex;flex-direction:column;gap:2px;padding:14px 0;border-top:1px solid #EEF0F5}
.osc .sec{border-color:#1E2638}
.dif{display:inline-flex;align-items:center;font-size:11px;font-weight:700;border-radius:999px;padding:1px 7px;background:#F1F5F9;color:#475569;margin:1px 4px 1px 0}
.osc .dif{background:#1E2638;color:#CBD5E1}
.secr{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:14px;background:#0F172A;color:#F8FAFC}
.secr .mono{color:#A5F3FC;font-size:14px;word-break:break-all}
.fsec{display:grid;grid-template-columns:220px minmax(0,1fr);gap:24px;padding:18px 0;border-top:1px solid #EEF0F5}
.fsec:first-child{border-top:0}.osc .fsec{border-color:#1E2638}
.fsec .ft b{display:block;font-size:14.5px}.fsec .ft span{display:block;font-size:12.5px;color:#64748B;line-height:1.45;margin-top:3px}
.osc .fsec .ft span{color:#94A3B8}
.step{display:inline-flex;align-items:center;border:1px solid #CBD5E1;border-radius:12px;overflow:hidden;background:#fff}
.step span{width:38px;height:40px;display:flex;align-items:center;justify-content:center;color:#475569;font-weight:700}
.step b{min-width:46px;text-align:center;font-size:17px;border-left:1px solid #E2E8F0;border-right:1px solid #E2E8F0;height:40px;display:flex;align-items:center;justify-content:center}
.osc .step{background:#0F1524;border-color:#334155}.osc .step b{border-color:#334155}.osc .step span{color:#CBD5E1}
.grp{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:10px;align-items:center;padding:9px 12px;border-bottom:1px solid #F1F5F9;font-size:13px}
.grp:last-child{border-bottom:0}.osc .grp{border-color:#1A2235}
.grpc{border:1px solid #E2E8F0;border-radius:14px;overflow:hidden}.osc .grpc{border-color:#2A3550}
.grpc .gh{display:flex;align-items:center;gap:8px;padding:9px 12px;background:#F8FAFC;border-bottom:1px solid #EEF0F5;font-size:13px;color:#94A3B8}
.osc .grpc .gh{background:#0F1524;border-color:#1E2638}
.qd{background:#F8FAFC;border-left:1px solid #EEF0F5;padding:18px;display:flex;flex-direction:column;gap:12px;overflow:auto;min-height:0}
.osc .qd{background:#0F1424;border-color:#1E2638}
.qc{background:#fff;border:1px solid #E7EAEE;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:8px}
.osc .qc{background:#121828;border-color:#222A40}
.opt{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;border:1.5px solid #E2E8F0;background:#fff;cursor:pointer}
.opt .rd{width:18px;height:18px;border-radius:999px;border:2px solid #CBD5E1;flex:0 0 auto;margin-top:2px;box-sizing:border-box}
.opt.on{border-color:#4F46E5;background:#F5F7FF}.opt.on .rd{border:6px solid #4F46E5}
.opt.off{opacity:.55}
.opt b{display:block;font-size:14px}.opt small{display:block;font-size:12px;color:#64748B;line-height:1.4;margin-top:2px}
.osc .opt{background:#0F1524;border-color:#2A3550}.osc .opt.on{background:rgba(129,140,248,.12);border-color:#818CF8}.osc .opt.on .rd{border-color:#818CF8}
.osc .opt small{color:#94A3B8}
.mrow{display:grid;gap:14px;padding:12px 18px;border-bottom:1px solid #F1F5F9;align-items:center;font-size:13px}
.mrow>*{min-width:0}.osc .mrow{border-color:#1A2235}
.ruta{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#334155;background:#F1F5F9;border-radius:8px;padding:3px 7px;display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.osc .ruta{background:#1A2235;color:#CBD5E1}
.vv{display:inline-flex;gap:6px;align-items:center;font-size:12.5px}
.vv .mono{font-size:12px}
.dis{opacity:.5;pointer-events:none}
.grp .ck{width:20px;height:20px;border-radius:6px;border:2px solid #CBD5E1;display:flex;align-items:center;justify-content:center;color:#fff;box-sizing:border-box}
.grp .ck.on{background:#4F46E5;border-color:#4F46E5}.osc .grp .ck{border-color:#475569}.osc .grp .ck.on{background:#818CF8;border-color:#818CF8;color:#0B0F1A}
.grp.bor{background:#FEF2F2}.osc .grp.bor{background:rgba(248,113,113,.10)}
.nt{font-size:11.5px;color:#64748B;font-style:italic}.osc .nt{color:#94A3B8}
'''

EXTRA_T = EXTRA


def tab_t(fn, titulo, cuerpo, lg, movil=False):
    os.chdir(SALIDA)
    tablero(fn, titulo, cuerpo, lg, css=CSS_T, movil=movil)


def preguntas(lista, st):
    h = ''.join(T('<div style="margin-top:8px"><b><<n>>. <<t>></b> <<x>><span class="rec"><i:check:13> Recomiendo: <<r>></span></div>', n=i + 1, t=t, x=x, r=r)
                for i, (t, x, r) in enumerate(lista))
    return T('<div class="npm" style="<<s>>"><b><i:ayuda:14> Preguntas para el PM (cada una con su recomendación)</b><<h>></div>', s=st, h=h)


def tgl(on, var=None):
    if var:
        return '<span class="tg {{' + var + '}}" role="switch"><i></i></span>'
    return '<span class="tg %s" role="switch"><i></i></span>' % ('on' if on else '')


def opt(on, tit, sub, extra='', off=False):
    return T('<div class="opt <<o>> <<f>>" role="radio"><span class="rd"></span><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small><<x>></div></div>',
             o='on' if on else '', f='off' if off else '', t=tit, s=sub, x=extra)


def opt_v(var, tit, sub, extra=''):
    return T('<div class="opt {{<<v>>}}" role="radio"><span class="rd"></span><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small><<x>></div></div>',
             v=var, t=tit, s=sub, x=extra)


# =====================================================================================
# Ajustes: isla de navegación (configuracionSecciones.ts de hoy) con «Integraciones» elegida
# =====================================================================================
GRUPOS = [
    ('Empresa y fiscal', [('edif', 'Empresas')]),
    ('Facturación y cobro', [('fac', 'Plantillas de facturación'), ('doc', 'Conceptos y adicionales'), ('caja', 'Cajas y efectivo'),
                             ('calc', 'Reglas de cobro y libro'), ('banco', 'Bancos'), ('tarjeta', 'Proveedores de cobro')]),
    ('Clientes y portal', [('cli', 'Campos personalizados'), ('personas', 'Portal del cliente')]),
    ('Red y equipos', [('corte', 'Corte, caídas y retiro'), ('inv', 'Inventario')]),
    ('Comunicación e integraciones', [('not', 'Avisos'), ('plug', 'Integraciones')]),
    ('Usuarios y seguridad', [('user', 'Usuarios'), ('shield', 'Roles y permisos'), ('llave', 'Tokens de API')]),
]


def aj_nav(activa='Integraciones'):
    h = ''
    for g, its in GRUPOS:
        h += f'<div class="ng">{g}</div>' + ''.join(
            T('<span class="ni <<o>>"><i:<<i>>:16><span class="el" style="flex:1"><<t>></span></span>', o='on' if t == activa else '', i=i, t=t) for i, t in its)
    return T('''<aside class="isla" style="width:250px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0;overflow:hidden" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px"><i:bus:15>Buscar un ajuste…</div><div class="sc" style="flex:1"><div style="padding-bottom:12px"><<h>></div></div></aside>''', h=h)


def marco_aj(migas, cuerpo, over=''):
    return shell2('aj', migas, T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<n>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px"><<c>></div></div>',
                                 n=aj_nav(), c=cuerpo), over)


def tabs_i(grp, items):
    return '<div class="segb" style="display:inline-flex">' + ''.join(
        T('<button class="ts {{<<g>>.<<k>>.cls}}" onClick="{{<<g>>.<<k>>.ir}}"><i:<<i>>:15><<n>><<c>></button>', g=grp, k=k, i=i, n=n,
          c=(f'<span class="c {rj}">{c}</span>' if c else '')) for k, n, i, c, rj in items) + '</div>'


AYUDA_B = '<button class="ib f" title="Ayuda del manual" aria-label="Ayuda" style="width:36px;height:36px;border-radius:999px"><i:ayuda:17></button>'
ATRAS_B = '<button class="ib f" aria-label="Atrás" title="Atrás" style="width:36px;height:36px;border-radius:999px"><i:izq:17></button>'
VER_SEC = T('<button class="btn o sm" style="display:{{pmB}}"><i:editar:13>Cambiar</button>')


# =====================================================================================
# 1 · TvNodo · Ajustes › Integraciones › Nodo (IPTV)
# =====================================================================================
# estado del conector (VistaConectorNodo: activo, operativo, prueba_ok, url/token/secretos)
CON = {
    'operativo': ('ok', 'check', 'Conectado', 'on', 'Respondió en 180 ms · hoy 09:41 · Ana Cruz · 14 grupos de canales'),
    'sinprobar': ('wa', 'reloj', 'Encendido, sin probar', 'on', 'Guardaste cambios y todavía no se probó. Nada sale a Nodo hasta que la prueba salga bien.'),
    'falla': ('er', 'x', 'La prueba falló', 'on', 'Nodo respondió 401: «firma_invalida». Revisa el secreto de salida.'),
    'apagado': ('ne', 'pausa', 'Apagado', '', 'No se encola nada: los cambios de abonados y planes no salen. Al encender, «Conciliar ahora» manda el estado completo.'),
    'sinconf': ('ne', 'info', 'Sin configurar', '', 'Falta la URL, el token y el secreto de salida.'),
}
CON_JS = {k: dict(cC=v[0], cI=T(f'<i:{v[1]}:13>'), cT=v[2], cTg=v[3], cX=v[4]) for k, v in CON.items()}

FRANJA_N = T('''<div class="franja">
 <span class="ico cy" style="width:44px;height:44px;border-radius:14px"><i:tv:20></span>
 <div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:17px">Nodo</b><span class="b {{cC}}">{{cI}}{{cT}}</span><span class="m2">la plataforma de TV por internet (IPTV)</span></div>
  <div class="m2" style="margin-top:3px">{{cX}}</div></div>
 <div style="display:flex;align-items:center;gap:8px"><span class="m2">Encendido</span><span class="tg {{cTg}}" role="switch" aria-label="Encendido" style="{{pmTg}}"><i></i></span></div>
 <button class="btn p" style="display:{{pmB}}"><i:refresh:15>Probar conexión</button>
</div>''')

TABS_N = tabs_i('t', [('conexion', 'Conexión', 'plug', '', ''), ('envios', 'Envíos', 'envio', '{{kEnv}}', 'rj'), ('conciliacion', 'Conciliación', 'balanza', '', ''),
                      ('acceso', 'Acceso de Nodo', 'llave', '1', ''), ('entrega', 'Entrega de la clave', 'candado', '', '')])

# --- pestaña Conexión
CONEXION = T('''<div style="display:{{t.conexion.v}};flex-direction:column;flex:1;min-height:0">
<div class="sc" style="flex:1"><div class="dos" style="min-height:100%">
 <div>
  <div class="sx"><div class="st"><i:link:14><b>Cómo habla Argos con Nodo</b><span style="flex:1"></span><span class="m2">de <<e>></span></div>
   <div class="kvr"><span>Dirección de Nodo (URL)<small>La da el equipo de Nodo</small></span><span class="mono el">{{url}}</span><<cb>></div>
   <div class="kvr"><span>Token de Nodo<small>Argos lo manda en cada llamada</small></span><span class="msk">{{tok}}</span><<cb>></div>
   <div class="kvr"><span>Secreto de salida<small>Lo genera Nodo; Argos firma con él</small></span><span class="msk">{{sal}}</span><<cb>></div>
   <div class="kvr"><span>Secreto de entrada<small>Lo genera Argos; Nodo firma con él</small></span><span class="msk">{{ent}}</span><button class="btn o sm" style="display:{{pmB}}"><i:refresh:13>Regenerar</button></div>
   <div class="ay" style="margin:0"><i:candado:12> Los secretos y el token se guardan cifrados y nunca se vuelven a mostrar. «Cambiar» escribe uno nuevo encima.</div>
  </div>
  <div class="sx"><div class="st"><i:refresh:14><b>Última prueba</b></div>
   <div class="kvr"><span>Resultado</span><span class="b {{pC}}">{{pI}}{{pT}}</span><span></span></div>
   <div class="kvr"><span>Respondió en</span><span>{{pLat}}</span><span></span></div>
   <div class="kvr"><span>Grupos de canales que leyó</span><span>{{pGr}}</span><span></span></div>
   <div class="kvr"><span>Cuándo</span><span>{{pCu}}</span><span></span></div>
   <div style="display:{{pErr}}"><<pe>></div>
  </div>
 </div>
 <div>
  <div class="sx"><div class="st"><i:edif:14><b>Empresas que comparten este Nodo</b></div>
   <span class="m2" style="font-size:12.5px;line-height:1.5">Las empresas cuya URL apunta al mismo Nodo. Entre ellas el <b>usuario de TV no se repite</b>: el inicio de sesión de la TV no lleva empresa.</span>
   <div style="display:{{compSi}};flex-direction:column">
    <div class="eq2"><span class="ico nf" style="width:32px;height:32px;border-radius:10px"><i:edif:15></span><div style="flex:1;min-width:0"><b><<e>></b><span class="sub2">esta empresa</span></div></div>
    <div class="eq2"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:edif:15></span><div style="flex:1;min-width:0"><b>Fibra Norte</b><span class="sub2">misma URL</span></div></div>
    <div class="eq2"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:candado:15></span><div style="flex:1;min-width:0"><b class="m2" style="font-size:13px">Y 1 empresa más</b><span class="sub2">no tienes acceso a ella</span></div></div>
   </div>
   <div style="display:{{compNo}}" class="m2">Solo <<e>> usa este Nodo.</div>
  </div>
  <div class="sx"><div class="st"><i:envio:14><b>Lo que va a Nodo</b></div>
   <span class="m2" style="font-size:12.5px;line-height:1.55">Argos manda el abonado, su estado, su usuario y contraseña de TV y los planes. Si Nodo no responde, se reintenta a 1 min, 5 min, 30 min, 2 h y 12 h. <b>La TV nunca se corta por falta de comunicación.</b></span>
   <div class="cnx" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="kpi2"><span><i:reloj:13>En cola</span><b>{{kPen}}</b></div><div class="kpi2"><span><i:x:13>Rechazados</span><b>{{kRec}}</b></div><div class="kpi2"><span><i:alerta:13>No respondió</span><b>{{kFal}}</b></div></div>
   <button class="lnk sm" style="align-self:flex-start">Ver envíos</button>
  </div>
 </div>
</div></div></div>''', e=EMP, cb=VER_SEC,
             pe=alerta('er', 'x', 'Nodo respondió 401: «firma_invalida».', 'El secreto de salida no coincide con el que tiene Nodo. Pídelo otra vez al equipo de Nodo y pégalo en «Cambiar».'))

# --- pestaña Envíos (EnvioNodo; GET /integraciones/nodo/envios?estado=)
CE = '128px minmax(0,1.25fr) minmax(0,1.35fr) minmax(0,1.6fr) 118px'
ENV = [
    ('rev', ('er', 'x', 'Rechazado'), 'Alta del abonado', 'S-000977 · Sala', 'Ana Lucía Morales', 'Nodo: «iptv_usuario_ocupado» (422). No se reintenta solo.', '1 intento · hoy 10:02', True),
    ('rev', ('er', 'alerta', 'No respondió'), 'Cambio de estado · corte', 'S-001310 · Casa', 'Pedro Xicará', '6 intentos en 15 h. La TV sigue con su último estado.', 'último hoy 07:12', True),
    ('col', ('wa', 'reloj', 'En cola'), 'Contraseña nueva', 'S-000980 · Tienda', 'Comercial Ixchel', 'Nodo no respondió (503). Vuelve a intentar a las 10:47.', 'reintento 2 de 5', False),
    ('col', ('wa', 'reloj', 'En cola'), 'Plan «TV Plus»', 'Plan', '4 pantallas · 7 grupos', 'Espera a que salga el envío anterior del mismo plan.', 'reintento 1 de 5', False),
    ('tod', ('ne', 'pausa', 'Descartado'), 'Cambio de estado · activo', 'S-000655 · Casa', 'Marta Gómez', 'Nodo estaba apagado al salir. Lo corrige la conciliación.', 'ayer 18:20', False),
    ('tod', ('ok', 'check', 'Enviado'), 'Alta del abonado', 'S-001044 · Sala', 'Luis Tum', 'Nodo respondió 200.', 'hoy 09:58', False),
]
BTN_REINT = T('<button class="btn o sm" style="display:{{pmB}};justify-self:end"><i:refresh:13>Reintentar</button>')


def fila_env(r):
    g, est, op, srv, quien, det, cuando, rein = r
    return T('''<div class="lr" style="grid-template-columns:<<c>>;display:{{f_<<g>>}};align-items:start"><span><<est>></span>
 <div><b class="el" style="display:block"><<op>></b><span class="sub2"><<cu>></span></div>
 <div><b class="el" style="display:block"><<s>> <<pd>></b><span class="sub2 el"><<q>></span></div>
 <span class="m2" style="font-size:12.5px;line-height:1.45"><<d>></span>
 <<b>></div>''', c=CE, g=g, est=chip(*est), op=op, cu=cuando, s=srv, pd=(ped('código') if srv.startswith('S-') and g == 'rev' and op == 'Alta del abonado' else ''), q=quien, d=det,
             b=(BTN_REINT if rein else '<span></span>'))


FILAS_ENV = ''.join(fila_env(r) for r in ENV)
ENVIOS = T('''<div style="display:{{t.envios.v}};flex-direction:column;flex:1;min-height:0">
 <div class="tbs" style="padding-top:2px"><<f>><span style="flex:1"></span><div class="busca" style="height:36px;width:260px"><i:bus:15>Buscar por servicio o plan…</div></div>
 <<lst>>
</div>''', f=sgmi('f', [('rev', 'Por revisar · 2'), ('col', 'En cola · 2'), ('tod', 'Todos')]),
              lst=bloque_lista(CE, ['Estado', 'Qué se mandó', 'A quién', 'Qué pasó', ''], FILAS_ENV,
                               vacio('check', 'Nada por revisar', 'Todos los envíos a Nodo llegaron. Los rechazados y los que Nodo no respondió aparecen aquí con «Reintentar».'),
                               'No se pudieron leer los envíos a Nodo.', 'No se muestra ningún estado hasta leerlos.', 6))

# --- pestaña Conciliación (ConciliacionNodo; GET /integraciones/nodo/conciliaciones, POST …/conciliar)
CC = '128px minmax(0,1fr) 18px'
CORR = [
    ('c1', 'Hoy 02:50', 'Cada noche', ('ok', 'check', 'Completa'), '412 revisados · 405 iguales · 5 reenviados · 2 en cola', True),
    ('c2', 'Ayer 15:12', 'Ana Cruz · «Conciliar ahora»', ('wa', 'alerta', 'Con fallos'), '410 revisados · 6 reenviados · 3 sin leer', False),
    ('c3', '16 dic 02:50', 'Cada noche', ('er', 'x', 'Interrumpida'), '2 de 5 lotes · se reinició el servidor', False),
    ('c4', '15 dic 02:50', 'Cada noche', ('ok', 'check', 'Completa'), '409 revisados · todo igual', False),
]


def fila_corr(r):
    k, cu, por, est, res, on = r
    return T('<div class="lr <<o>>" style="grid-template-columns:<<c>>"><div><b style="display:block"><<cu>></b><span class="sub2 el"><<p>></span></div><div style="display:flex;flex-direction:column;gap:3px;align-items:flex-start"><<e>><span class="m2 el" style="max-width:100%"><<r>></span></div><i:der:15:#94A3B8></div>',
             o='on' if on else '', c=CC, cu=cu, p=por, e=chip(*est), r=res)


CNT = [('Revisados', '412', 'servicios con TV'), ('Iguales', '405', 'Nodo tenía lo mismo'), ('Reenviados', '5', 'se mandó otra vez'), ('Creados', '0', 'sin clave de TV: alta'),
       ('En cola', '2', 'ya iban a salir'), ('Clave puesta en Nodo', '0', 'hace falta «Restablecer»'), ('Sin leer', '0', 'Nodo no respondió'), ('Solo en Nodo', '1', 'borrados en Argos')]
EJ = [('S-000977 · Sala', 'Ana Lucía Morales', ('cy', 'envio', 'Reenviado'), ['Estado', 'Aviso de mora'], 'Nodo lo tenía activo sin aviso; Argos dice activo con aviso de mora.', ''),
      ('S-001102 · Casa', 'Ferretería El Clavo', ('cy', 'envio', 'Reenviado'), ['Plan'], 'Nodo tenía «TV Básica»; el servicio tiene «TV Plus».', ''),
      ('S-000980 · Tienda', 'Comercial Ixchel', ('wa', 'reloj', 'En cola'), [], 'Tenía una llamada pendiente: no se leyó.', ''),
      ('S-000318', 'eliminado en Argos', ('ne', 'info', 'Solo en Nodo'), ['No existe en Argos'], 'Nodo todavía lo tiene. No se toca: lo decide el equipo de Nodo.', '')]


def fila_ej(e):
    s, q, est, difs, det, acc = e
    d = ''.join(f'<span class="dif">{x}</span>' for x in difs) or '<span class="m2">—</span>'
    return T('<div class="lr" style="grid-template-columns:minmax(0,1fr) 124px minmax(0,1fr);align-items:start;padding:10px 18px"><div><b class="el" style="display:block"><<s>></b><span class="sub2 el"><<q>></span></div><span><<e>></span><div><div><<d>></div><span class="m2" style="font-size:12px;line-height:1.4"><<x>></span></div></div>',
             s=s, q=q, e=chip(*est), d=d, x=det)


CONCILIACION = T('''<div style="display:{{t.conciliacion.v}};flex-direction:column;flex:1;min-height:0">
 <div class="tbs" style="padding-top:2px"><span class="m2" style="font-size:12.5px;max-width:560px;line-height:1.45">Argos compara lo que tiene cada servicio con TV contra lo que tiene Nodo y manda otra vez lo que no coincide. Corre <b>cada noche a las 02:50</b>. Los abonados propios de Nodo no entran.</span><span style="flex:1"></span>
  <button class="btn p {{concDis}}" style="display:{{pmCon}}" title="{{concTit}}"><i:balanza:15>Conciliar ahora</button></div>
 <div style="display:{{concOff}};padding:0 18px 10px"><<off>></div>
 <div style="display:{{e.ok.v}};flex:1;min-height:0;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr)" class="dos">
  <div style="min-height:0"><div class="lh" style="grid-template-columns:<<cc>>"><span>Cuándo</span><span>Resultado</span><span></span></div><div class="sc" style="flex:1"><div style="display:{{encurso}}"><<ec>></div><<f>></div></div>
  <div style="min-height:0"><div class="sc" style="flex:1">
   <div class="sx" style="border-top:0"><div class="st"><b>Hoy 02:50 · cada noche</b><span style="flex:1"></span><<est>></div>
    <div class="cnx"><<k>></div></div>
   <div class="sx" style="padding-bottom:4px"><div class="st"><b>Ejemplos</b><span class="m2">hasta 20 por corrida</span><span style="flex:1"></span><<pd>></div></div>
   <<ej>>
  </div></div>
 </div>
 <div style="display:{{e.cargando.v}};flex-direction:column;flex:1;min-height:0" aria-busy="true"><<sk>></div>
 <div style="display:{{e.vacio.v}};flex-direction:column;flex:1;min-height:0"><<v>></div>
 <div style="display:{{e.error.v}};flex-direction:column;padding:4px 18px 16px"><<er>></div>
</div>''', cc=CC, f=''.join(fila_corr(r) for r in CORR),
                 ec=T('<div class="lr" style="grid-template-columns:<<c>>;background:#F0F9FF"><div><b style="display:block">Ahora</b><span class="sub2">Ana Cruz · «Conciliar ahora»</span></div><div style="display:flex;flex-direction:column;gap:4px"><<e>><span class="m2">Lote 2 · 200 revisados</span><span class="bar"><i style="width:48%;background:#0EA5E9"></i></span></div><span></span></div>', c=CC, e=chip('cy', 'reloj', 'En curso')),
                 est=chip('ok', 'check', 'Completa'),
                 k=''.join(T('<div class="kpi2"><span><<a>></span><b><<b>></b><small><<c>></small></div>', a=a, b=b, c=c) for a, b, c in CNT),
                 pd=ped('código y cliente'), ej=''.join(fila_ej(e) for e in EJ),
                 off=alerta('ne', 'pausa', 'Nodo está apagado.', 'La corrida de cada noche se salta y «Conciliar ahora» no se puede usar (503 nodo_no_configurado). Enciéndelo y prueba la conexión primero.'),
                 sk=sk_filas(CC, 5), v=vacio('balanza', 'Todavía no hay conciliaciones', 'La primera corre esta noche a las 02:50. Puedes adelantarla con «Conciliar ahora».'),
                 er=alerta('er', 'x', 'No se pudieron leer las conciliaciones.', 'No se muestra ningún contador hasta leerlas.', ACC_RETRY))

# --- pestaña Acceso de Nodo (tokens del usuario de integración «Nodo», rol integracion_nodo)
CT = 'minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr) 110px 104px'
TOKS = [('Nodo IPTV', 'hoy 10:02', '12 dic · Ana Cruz', ('ok', 'check', 'Vigente'), True),
        ('Nodo IPTV (prueba)', 'hace 9 días', '2 dic · Ana Cruz', ('ne', 'x', 'Revocado'), False)]
FILAS_TOK = ''.join(T('<div class="lr" style="grid-template-columns:<<c>>"><div><b class="el" style="display:block"><<n>></b><span class="sub2 mono" style="font-size:11.5px">atk_••••••</span></div><span class="m2">Último uso: <<u>></span><span class="m2"><<cr>></span><span><<e>></span><<b>></div>',
                       c=CT, n=n, u=u, cr=cr, e=chip(*e), b=(T('<button class="btn r sm" style="display:{{pmB}};justify-self:end">Revocar</button>') if v else '<span></span>')) for n, u, cr, e, v in TOKS)
ACCESO = T('''<div style="display:{{t.acceso.v}};flex-direction:column;flex:1;min-height:0">
 <div class="tbs" style="padding-top:2px;align-items:flex-start"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
  <span class="m2" style="font-size:12.5px;line-height:1.5;max-width:640px">Nodo usa este token para avisarle a Argos: decodificadores y apps que se activan, el primer ingreso, pedir que se restablezca una contraseña y ligar un abonado que ya existía. Es el usuario <b>«Nodo»</b>: pasa por los mismos permisos y la bitácora que una persona.</span>
  <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="dif">Ver abonados (iptv.ver)</span><span class="dif">Reportar equipos (iptv.reportar)</span><span class="dif">Pedir restablecer y ligar (iptv.solicitar)</span></div></div>
  <button class="btn p" style="display:{{pmB}};flex:0 0 auto"><i:mas1:15>Generar token</button></div>
 <<lst>>
</div>''', lst=bloque_lista(CT, ['Token', 'Último uso', 'Creado', 'Estado', ''], FILAS_TOK,
                           vacio('llave', 'Nodo todavía no tiene token', 'Sin token, Nodo no puede avisar de decodificadores ni pedir restablecer contraseñas. Genera uno y pásalo al equipo de Nodo por un canal seguro.',
                                 T('<button class="btn p" style="display:{{pmB}}"><i:mas1:15>Generar token</button>')),
                           'No se pudieron leer los tokens de Nodo.', 'No se muestra ninguno hasta leerlos.', 2))

# --- pestaña Entrega de la clave (ajuste por empresa iptv.entrega_credenciales: ninguno, iris, argos)
ENTREGA = T('''<div style="display:{{t.entrega.v}};flex-direction:column;flex:1;min-height:0"><div class="sc" style="flex:1"><div class="sx" style="border-top:0;max-width:760px">
 <div class="st"><b>¿Cómo recibe el cliente su usuario y contraseña de TV?</b><span style="flex:1"></span><<pd>></div>
 <span class="m2" style="font-size:12.5px;line-height:1.5">Vale para <b><<e>></b> en las altas nuevas y al restablecer la contraseña. La contraseña nunca viaja a Iris si la generó Argos.</span>
 <div role="radiogroup" aria-label="Entrega" style="display:flex;flex-direction:column;gap:8px">
  <<o1>><<o2>><<o3>>
 </div>
 <div class="ay" style="margin:0">Cambiarlo no vuelve a mandar nada a los clientes que ya tienen su clave.</div>
</div></div>
 <div class="pf" style="display:{{pmF}}"><span class="m2" style="flex:1">Queda en la bitácora.</span><button class="btn g">Descartar</button><button class="btn p"><i:guardar:15>Guardar</button></div>
</div>''', e=EMP, pd=ped('ajuste iptv.entrega_credenciales'),
            o1=opt(False, 'En persona', 'El técnico se la entrega al cliente al instalar. Argos no manda nada.'),
            o2=opt(False, 'Por Iris', 'Iris la manda por su WhatsApp. Solo cuando el técnico la escribió en Iris; si la generó Argos, se entrega en persona.',
                   T('<span class="b ok" style="margin-top:6px"><i:check:12>Iris conectado</span>')),
            o3=opt(True, 'Por Argos', 'Argos la manda por WhatsApp o correo, con los canales de Avisos de la empresa.',
                   alerta('wa', 'alerta', 'Falta el aviso «Datos de tu TV».', 'Actívalo en Ajustes › Avisos para que salga.', '<button class="lnk sm" style="flex:0 0 auto">Ir a Avisos</button>', 'margin-top:8px')))

SINCONF = T('''<div style="display:{{scV}};flex-direction:column;flex:1;min-height:0"><div class="vacio2"><span class="ico ne"><i:tv:22></span><b style="font-size:15px">Nodo todavía no está configurado</b>
<p>Pide al equipo de Nodo la URL, el token y el secreto de salida. Argos genera el secreto de entrada para que Nodo lo use. Mientras tanto, los servicios de TV se crean y se cobran igual.</p>
<button class="btn p" style="display:{{pmB}}"><i:plug:15>Configurar Nodo</button></div></div>''')

ERR_N = T('<div style="display:{{errN}};flex-direction:column;padding:16px 18px"><<a>></div>',
          a=alerta('er', 'x', 'No se pudo leer la configuración de Nodo.', 'No se muestra el estado ni los contadores hasta leerla.', ACC_RETRY))
CARGA_N = T('<div style="display:{{carN}};flex-direction:column;gap:12px;padding:18px" aria-busy="true"><span class="sk" style="width:40%;height:16px"></span><span class="sk" style="width:70%"></span><span class="sk" style="width:60%"></span><span class="sk" style="width:65%"></span></div>')

CARD_N = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><<atr>><div style="flex:1;min-width:0"><b style="font-size:17px">Nodo (IPTV)</b><div class="m2">Conector con la plataforma de TV · por empresa</div></div><<sel>><<ay>></div>
 <div style="display:{{cardOk}};flex-direction:column;flex:1;min-height:0">
  <<fr>>
  <div style="padding:12px 18px 10px;flex:0 0 auto;display:{{tabsV}}"><<tb>></div>
  <<lec>>
  <<cx>><<en>><<co>><<ac>><<et>>
 </div>
 <<sc>><<er>><<ca>>
</section>''', atr=ATRAS_B, sel=SEL_EMP, ay=AYUDA_B, fr=FRANJA_N, tb=TABS_N,
             lec=lectura('Cambiar la conexión, reintentar envíos, conciliar o generar tokens necesita los permisos de Nodo (nodo.configurar, nodo.reintentar_envio, nodo.conciliar, nodo.generar_token).'),
             cx=CONEXION, en=ENVIOS, co=CONCILIACION, ac=ACCESO, et=ENTREGA, sc=SINCONF, er=ERR_N, ca=CARGA_N)

# --- ventanas e islas
M_REG = modal('m', 'regenerar', 'wa', 'refresh', '¿Regenerar el secreto de entrada?',
              res2([('Empresa', EMP), ('Lo usa', 'Nodo, para firmar sus avisos a Argos'), ('El de ahora', 'deja de valer al momento')])
              + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:alerta:15><span style="font-size:12.5px;line-height:1.5">Hasta que el equipo de Nodo pegue el nuevo, sus avisos (decodificadores, primer ingreso, restablecer) se rechazan con 401. <b>Se muestra una sola vez.</b></span></div>'),
              '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Regenerar secreto</button>', 540)
M_SEC = modal('m', 'secreto', 'ok', 'llave', 'Copia el secreto de entrada ahora',
              T('''<div class="secr"><span style="font-size:12px;color:#94A3B8">Secreto de entrada · Redes del Valle</span><span class="mono">nsk_7Qm2v9Xc4LrT8pWz1Hn6Bd3Ke5Ya0Fs</span>
<div style="display:flex;gap:8px"><span class="bt o" style="display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid #334155;font-weight:600;font-size:13px"><i:copiar2:14>Copiar</span></div></div>
<span class="m2" style="font-size:12.5px;line-height:1.5">Pásalo al equipo de Nodo por un canal seguro (nunca por chat de grupo). Al cerrar esta ventana ya no se puede volver a ver: si se pierde, se regenera.</span>'''),
              '<span style="flex:1"></span><button class="btn p"><i:check:15>Ya lo copié</button>', 540)
M_APAGAR = modal('m', 'apagar', 'wa', 'pausa', '¿Apagar Nodo en Redes del Valle?',
                 res2([('Servicios con TV', '412'), ('En cola ahora', '2 envíos'), ('La TV', 'sigue como está')])
                 + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Mientras esté apagado, los cortes, reconexiones y altas <b>no llegan a la TV</b>, y lo que está en cola se descarta. Al encender, «Conciliar ahora» manda el estado completo.</span></div>'),
                 '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Apagar Nodo</button>', 540)
M_GEN = modal('m', 'generar', 'nf', 'llave', 'Generar un token para Nodo',
              campo2('Nombre', 'Nodo IPTV', True, 'Para reconocerlo en la lista.')
              + res2([('Usuario', 'Nodo (integración)'), ('Puede', 'ver abonados, reportar equipos, pedir restablecer y ligar'), ('Empresas', 'las que comparten este Nodo')]),
              '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:llave:15>Generar token</button>', 520)
M_TOK = modal('m', 'token', 'ok', 'llave', 'Copia el token ahora',
              T('''<div class="secr"><span style="font-size:12px;color:#94A3B8">Token «Nodo IPTV»</span><span class="mono">atk_4f9K2mQx7Lp1Vt8Rz3Nw6Hb0Yc5Ds2Ga</span>
<div style="display:flex;gap:8px"><span style="display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid #334155;font-weight:600;font-size:13px"><i:copiar2:14>Copiar</span></div></div>
<span class="m2" style="font-size:12.5px;line-height:1.5">Se muestra una sola vez. Pásalo al equipo de Nodo por un canal seguro. Si ya había otro vigente, sigue valiendo hasta que lo revoques.</span>'''),
              '<span style="flex:1"></span><button class="btn p"><i:check:15>Ya lo copié</button>', 540)
M_REV = modal('m', 'revocar', 'er', 'x', '¿Revocar el token «Nodo IPTV»?',
              res2([('Último uso', 'hoy 10:02'), ('Creado', '12 dic · Ana Cruz'), ('Otro vigente', 'ninguno')])
              + alerta('er', 'alerta', 'Nodo deja de poder avisar a Argos.', 'Los decodificadores nuevos y los pedidos de restablecer se rechazan hasta que generes otro token.')
              + motivo('Se rotó por cambio de personal en Nodo.') + ped('motivo en revocar'),
              '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Revocar token</button>', 540)
v_m, lv_m = velo('m', ['regenerar', 'secreto', 'apagar', 'generar', 'token', 'revocar'])
ISLAS_N = (T('<div style="display:{{m.probado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Nodo respondió en 180 ms · leyó 14 grupos de canales</span>'), ISLA_ST))
           + T('<div style="display:{{m.conflicto.v}}"><<i>></div>', i=idn(T('<span class="er"><i:alerta:16></span><span>No se guardó: otra persona cambió la conexión hace un momento.</span><span class="bt p"><i:refresh:14>Volver a cargar</span>'), ISLA_ST))
           + T('<div style="display:{{m.reintentado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Se volvió a mandar a Nodo: <b>Alta de S-000977</b></span><span class="bt o">Ver</span>'), ISLA_ST))
           + T('<div style="display:{{m.conciliando.v}}"><<i>></div>', i=idn(T('<span class="dt" style="background:#22D3EE"></span><span>Conciliando con Nodo · 200 revisados</span><span class="barr"><i style="width:48%"></i></span>'), ISLA_ST))
           + T('<div style="display:{{m.encurso.v}}"><<i>></div>', i=idn(T('<span class="er"><i:alerta:16></span><span>Ya hay una conciliación corriendo (la de las 02:50). Espera a que termine.</span><span class="bt o">Ver</span>'), ISLA_ST))
           + T('<div style="display:{{m.guardado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Guardado · desde ahora la clave de TV se manda <b>por Argos</b></span><span class="bt o"><i:deshacer:14>Deshacer</span>'), ISLA_ST)))

PREG_N = [
    ('Dónde va «Entrega de la clave»', 'Es un ajuste de cada empresa, no de la conexión.',
     'como pestaña de Nodo (es donde se piensa en la TV), y la misma opción se ve en Ajustes › Empresas como solo lectura con enlace aquí.'),
    ('«Conciliar ahora»', 'Solo vuelve a mandar lo que no coincide; no corta ni borra nada.',
     'sin confirmación (nivel 0): la isla muestra el avance y se puede seguir trabajando.'),
    ('Regenerar el secreto de entrada', 'Mientras Nodo no pegue el nuevo, sus avisos se rechazan.',
     'confirmar con resumen y botón rojo (nivel 1), y mostrar el secreto una sola vez con «Copiar».'),
    ('Revocar el token de Nodo', 'La regla pide motivo para revocar, pero la API no lo recibe todavía.',
     'pedir el motivo (nivel 2) y que la API lo guarde (◆); mientras tanto, solo la confirmación.'),
    ('Abonados que solo están en Nodo', 'La conciliación los cuenta pero no los toca.',
     'mostrarlos como «Solo en Nodo» sin botón: los decide el equipo de Nodo.'),
]
NOTA_N = notas(pila([('Ventanas e islas', 'm', [('no', 'Pantalla'), ('regenerar', 'Regenerar secreto'), ('secreto', 'Secreto (una vez)'), ('apagar', 'Apagar'), ('probado', 'Probado (isla)'),
                                                 ('conflicto', 'Conflicto 409'), ('reintentado', 'Reintentado'), ('conciliando', 'Conciliando'), ('encurso', 'Ya en curso 409'),
                                                 ('generar', 'Generar token'), ('token', 'Token (una vez)'), ('revocar', 'Revocar'), ('guardado', 'Entrega guardada')]),
                     ('Conector', 'c', [('operativo', 'Conectado'), ('sinprobar', 'Sin probar'), ('falla', 'Falló la prueba'), ('apagado', 'Apagado'), ('sinconf', 'Sin configurar')]),
                     ('Pestaña', 't', [('conexion', 'Conexión'), ('envios', 'Envíos'), ('conciliacion', 'Conciliación'), ('acceso', 'Acceso'), ('entrega', 'Entrega')]),
                     ('Datos', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 330)
               + preguntas(PREG_N, 'left:130px;top:150px;width:470px;max-height:640px;overflow:auto'))

LOG_N = (EXTRA_T + lv_m + " const c = st.c || 'operativo'; const D = " + JS(CON_JS) + "; Object.assign(out, D[c]);"
         " const lec = (st.pm || 'todo') === 'lectura'; const e = st.e || 'ok'; const sc = c === 'sinconf';"
         " out.pmTg = lec ? 'opacity:.5' : ''; out.pmCon = lec ? 'none' : 'inline-flex';"
         " out.cardOk = (sc || (e === 'error' && (st.t || 'conexion') === 'conexion') || (e === 'cargando' && (st.t || 'conexion') === 'conexion')) ? 'none' : 'flex';"
         " out.scV = sc ? 'flex' : 'none'; out.tabsV = 'block';"
         " out.errN = (!sc && e === 'error' && (st.t || 'conexion') === 'conexion') ? 'flex' : 'none'; out.carN = (!sc && e === 'cargando' && (st.t || 'conexion') === 'conexion') ? 'flex' : 'none';"
         " out.url = 'https://nodo.ejemplo.gt/integracion'; out.tok = '•••••••••'; out.sal = '•••••••••'; out.ent = '•••••••••';"
         " const P = {operativo: ['ok', 'check', 'Respondió bien', '180 ms', '14', 'hoy 09:41 · Ana Cruz', 'none'], sinprobar: ['ne', 'reloj', 'Sin probar desde el último cambio', '—', '—', 'cambiado hoy 10:15', 'none'],"
         " falla: ['er', 'x', 'Falló', '240 ms', '—', 'hoy 10:16 · Ana Cruz', 'block'], apagado: ['ok', 'check', 'Respondió bien', '210 ms', '14', 'hace 3 días', 'none'], sinconf: ['ne', 'info', 'Nunca', '—', '—', '—', 'none']}[c];"
         " out.pC = P[0]; out.pI = " + JS({k: T(f'<i:{k}:13>') for k in ['check', 'reloj', 'x', 'info']}) + "[P[1]]; out.pT = P[2]; out.pLat = P[3]; out.pGr = P[4]; out.pCu = P[5]; out.pErr = P[6];"
         " out.compSi = 'flex'; out.compNo = 'none';"
         " out.kPen = e === 'ok' ? '2' : '—'; out.kRec = e === 'ok' ? '1' : '—'; out.kFal = e === 'ok' ? '1' : '—'; out.kEnv = (e === 'ok' || e === 'cargando') ? '2' : '';"
         " const f = st.f || 'rev'; out.f_rev = 'grid'; out.f_col = (f === 'col' || f === 'tod') ? 'grid' : 'none'; out.f_tod = f === 'tod' ? 'grid' : 'none'; if (f === 'col') { out.f_rev = 'none'; }"
         " const off = c === 'apagado'; out.concOff = off ? 'block' : 'none'; out.concDis = off ? 'dis' : ''; out.concTit = off ? 'Nodo está apagado' : 'Conciliar ahora';"
         " out.encurso = (st.m === 'conciliando') ? 'block' : 'none';")
tab_t('TvNodo.dc.html', 'Ajustes › Integraciones › Nodo (IPTV): estado y «Probar conexión», encendido, pestañas Conexión (URL, token, secretos, «Regenerar» que se ve una sola vez, empresas que comparten el Nodo), Envíos con «Reintentar», Conciliación (corridas, contadores, ejemplos, «Conciliar ahora»), Acceso de Nodo (tokens: generar y revocar) y Entrega de la clave; vacío, error, cargando y solo lectura',
      marco_aj(['Ajustes', 'Comunicación e integraciones', 'Integraciones', 'Nodo (IPTV)'], CARD_N,
               v_m + M_REG + M_SEC + M_APAGAR + M_GEN + M_TOK + M_REV + ISLAS_N + NOTA_N),
      tlogic({'t': (['conexion', 'envios', 'conciliacion', 'acceso', 'entrega'], 'conexion'),
              'c': (['operativo', 'sinprobar', 'falla', 'apagado', 'sinconf'], 'operativo'),
              'f': (['rev', 'col', 'tod'], 'rev'),
              'm': (['no', 'regenerar', 'secreto', 'apagar', 'probado', 'conflicto', 'reintentado', 'conciliando', 'encurso', 'generar', 'token', 'revocar', 'guardado'], 'no'),
              'e': E_IDS, 'pm': PM_IDS}, None, LOG_N))

# --- teléfono
MN = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{mHead}};flex-direction:column;gap:10px">
  <div style="display:flex;gap:10px;align-items:center"><span class="ico cy" style="width:40px;height:40px;border-radius:12px"><i:tv:18></span><div style="flex:1;min-width:0"><b>Nodo</b><span class="sub2">la plataforma de TV · <<e>></span></div><<ok>></div>
  <div class="segb" style="display:flex;overflow:auto"><button class="ts {{p.conexion.cls}}">Conexión</button><button class="ts {{p.envios.cls}}">Envíos<span class="c rj">2</span></button><button class="ts {{p.conciliacion.cls}}">Conciliación</button><button class="ts {{p.acceso.cls}}">Acceso</button><button class="ts {{p.entrega.cls}}">Entrega</button></div>
 </div>
 <div style="display:{{p.lectura.v}}"><<lec>></div>
 <div style="display:{{mCon}};flex-direction:column" class="mcd">
  <div class="ml"><span class="m2">Dirección de Nodo</span><b class="mono el" style="font-size:12.5px">https://nodo.ejemplo.gt/integracion</b></div>
  <div class="ml" style="flex-direction:row;align-items:center"><div style="flex:1;display:flex;flex-direction:column;gap:2px"><span class="m2">Token de Nodo</span><b class="msk">•••••••••</b></div><button class="btn o sm" style="display:{{mPm}}">Cambiar</button></div>
  <div class="ml" style="flex-direction:row;align-items:center"><div style="flex:1;display:flex;flex-direction:column;gap:2px"><span class="m2">Secreto de salida</span><b class="msk">•••••••••</b></div><button class="btn o sm" style="display:{{mPm}}">Cambiar</button></div>
  <div class="ml" style="flex-direction:row;align-items:center"><div style="flex:1;display:flex;flex-direction:column;gap:2px"><span class="m2">Secreto de entrada</span><b class="msk">•••••••••</b></div><button class="btn o sm" style="display:{{mPm}}">Regenerar</button></div>
  <div class="ml"><span class="m2">Última prueba</span><span><<pok>> <span class="m2">180 ms · hoy 09:41</span></span></div>
  <div class="ml"><span class="m2">Comparten este Nodo</span><b>Fibra Norte <span class="m2" style="font-weight:500">y 1 más que no ves</span></b></div>
 </div>
 <div style="display:{{p.secreto.v}};flex-direction:column;gap:12px">
  <<okA>>
  <div class="secr"><span style="font-size:12px;color:#94A3B8">Secreto de entrada</span><span class="mono">nsk_7Qm2v9Xc4LrT8pWz1Hn6Bd3Ke5Ya0Fs</span></div>
  <span class="m2" style="font-size:12.5px;line-height:1.5">Pásalo al equipo de Nodo por un canal seguro. Al salir de esta pantalla ya no se puede volver a ver.</span>
 </div>
 <div style="display:{{p.envios.v}};flex-direction:column;gap:10px"><<sg>><div class="mcd"><<fe>></div></div>
 <div style="display:{{p.conciliacion.v}};flex-direction:column;gap:10px"><span class="m2" style="font-size:12.5px;line-height:1.45">Cada noche a las 02:50. Manda otra vez lo que no coincide.</span><div class="mcd"><<fc>></div></div>
 <div style="display:{{p.corrida.v}};flex-direction:column;gap:10px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">Hoy 02:50 · cada noche</b><<cok>></div><div class="cnx" style="grid-template-columns:1fr 1fr"><<kc>></div><b style="font-size:13px">Ejemplos</b><div class="mcd"><<ej>></div></div>
 <div style="display:{{p.acceso.v}};flex-direction:column;gap:10px"><span class="m2" style="font-size:12.5px;line-height:1.45">Nodo usa este token para avisar de decodificadores, primer ingreso y pedir restablecer.</span><div class="mcd"><<ft>></div></div>
 <div style="display:{{p.token.v}};flex-direction:column;gap:12px"><<okT>><div class="secr"><span style="font-size:12px;color:#94A3B8">Token «Nodo IPTV»</span><span class="mono">atk_4f9K2mQx7Lp1Vt8Rz3Nw6Hb0Yc5Ds2Ga</span></div><span class="m2" style="font-size:12.5px">Se muestra una sola vez.</span></div>
 <div style="display:{{p.entrega.v}};flex-direction:column;gap:8px"><b style="font-size:14px">¿Cómo recibe el cliente su clave de TV?</b><<o1>><<o2>><<o3>></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
 <div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>
 <div style="display:{{p.sinconf.v}};flex-direction:column"><<v>></div>
</div>''', e=EMP, ok=chip('ok', 'check', 'Conectado'), pok=chip('ok', 'check', 'Bien'),
       lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Cambiar Nodo necesita sus permisos.'),
       okA=alerta('ok', 'check', 'Secreto nuevo generado.', 'El anterior ya no vale.'),
       sg=sgmf(0, ['Por revisar · 2', 'En cola · 2', 'Todos']),
       fe=''.join(T('<div class="ml" style="gap:6px"><div style="display:flex;gap:8px;align-items:center"><<e>><b class="el" style="flex:1"><<o>></b></div><span class="m2"><<s>> · <<q>></span><span class="m2" style="font-size:12px;line-height:1.4"><<d>></span><<b>></div>',
                    e=chip(*r[1]), o=r[2], s=r[3], q=r[4], d=r[5], b=('<button class="btn o sm" style="align-self:flex-start"><i:refresh:13>Reintentar</button>' if r[7] else '')) for r in ENV[:3]),
       fc=''.join(T('<div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<c>></b><<e>></div><span class="m2"><<p>></span><span class="m2" style="font-size:12px"><<r>></span></div>', c=r[1], p=r[2], e=chip(*r[3]), r=r[4]) for r in CORR[:3]),
       cok=chip('ok', 'check', 'Completa'), kc=''.join(T('<div class="kpi2"><span><<a>></span><b><<b>></b></div>', a=a, b=b) for a, b, _c in CNT[:6]),
       ej=''.join(T('<div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b class="el" style="flex:1"><<s>></b><<e>></div><span class="m2" style="font-size:12px;line-height:1.4"><<x>></span></div>', s=e[0], e=chip(*e[2]), x=e[4]) for e in EJ[:3]),
       ft=''.join(T('<div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<n>></b><<e>></div><span class="m2">Último uso: <<u>> · creado <<c>></span><<b>></div>', n=n, e=chip(*e), u=u, c=cr,
                    b=('<button class="btn r sm" style="align-self:flex-start">Revocar</button>' if v else '')) for n, u, cr, e, v in TOKS),
       okT=alerta('ok', 'check', 'Token generado.', 'Cópialo ahora.'),
       o1=opt(False, 'En persona', 'El técnico la entrega al instalar.'), o2=opt(False, 'Por Iris', 'Solo si el técnico la escribió en Iris.'),
       o3=opt(True, 'Por Argos', 'WhatsApp o correo, con los canales de Avisos.'),
       er=m_err('No se pudo leer la configuración de Nodo.', 'No se muestra el estado hasta leerla.'), sk=m_sk(5),
       v=vacio('tv', 'Nodo no está configurado', 'Configúralo desde la computadora con la URL, el token y el secreto que te da el equipo de Nodo.'))
MN_ACC = T('''<div class="cacc" style="display:{{mAccC}}"><button class="btn p"><i:refresh:15>Probar conexión</button></div>
<div class="cacc" style="display:{{p.conciliacion.v}}"><button class="btn p"><i:balanza:15>Conciliar ahora</button></div>
<div class="cacc" style="display:{{p.acceso.v}}"><button class="btn p"><i:mas1:15>Generar token</button></div>
<div class="cacc" style="display:{{mAccS}}"><button class="btn p"><i:copiar2:15>Copiar</button><button class="btn o">Ya lo copié</button></div>
<div class="cacc" style="display:{{p.entrega.v}}"><button class="btn p"><i:guardar:15>Guardar</button></div>''')
MT_MN = {'secreto': ('Secreto de entrada', 'Se ve una sola vez'), 'corrida': ('Conciliación', 'Hoy 02:50'), 'token': ('Token de Nodo', 'Se ve una sola vez')}
LOG_MN = (EXTRA_T + " const p = st.p || 'conexion'; const mt = " + JS(MT_MN) + "[p] || ['Nodo (IPTV)', 'Integraciones · Redes del Valle']; out.mt = mt[0]; out.ms = mt[1];"
          " out.mHead = ['conexion', 'envios', 'conciliacion', 'acceso', 'entrega', 'lectura'].includes(p) ? 'flex' : 'none'; out.mCon = (p === 'conexion' || p === 'lectura') ? 'flex' : 'none';"
          " out.mPm = p === 'lectura' ? 'none' : 'inline-flex'; out.mAccC = p === 'conexion' ? 'flex' : 'none'; out.mAccS = (p === 'secreto' || p === 'token') ? 'flex' : 'none';"
          " if (p === 'lectura') { out.p.conexion.cls = 'on'; }")
tab_t('TvNodoMovil.dc.html', 'Nodo (IPTV) en el teléfono: conexión con secretos enmascarados y «Probar», el secreto nuevo una sola vez, envíos con «Reintentar», conciliaciones y su detalle, tokens de Nodo y la entrega de la clave (estado {"p":"conexion|secreto|envios|conciliacion|corrida|acceso|token|entrega|error|cargando|lectura|sinconf"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MN, MN_ACC, 'mas'),
      tlogic({'p': (['conexion', 'secreto', 'envios', 'conciliacion', 'corrida', 'acceso', 'token', 'entrega', 'error', 'cargando', 'lectura', 'sinconf'], 'conexion')}, None, LOG_MN), movil=True)


# =====================================================================================
# 2 · TvNodoPlan · el formulario del plan con IPTV (RedPlanForm + la sección Televisión)
# =====================================================================================
GRUPOS_C = [('g1', 'Nacionales', '18 canales', True), ('g2', 'Noticias', '9 canales', True), ('g3', 'Infantiles', '7 canales', True), ('g4', 'Películas', '12 canales', True),
            ('g5', 'Deportes', '8 canales', False), ('g6', 'Música', '6 canales', False), ('g7', 'Adultos', '4 canales', False)]


def fila_grp(g):
    k, n, c, on = g
    return T('<div class="grp"><span class="ck <<o>>"><<i>></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b></div><span class="m2"><<c>></span></div>',
             o='on' if on else '', i=(T('<i:chk:13>') if on else ''), n=n, c=c)


SINC = {
    'enviado': ('ok', 'check', 'En Nodo · al día', 'Último envío hoy 10:12. Nodo tiene las pantallas y los grupos.', 'none'),
    'pendiente': ('wa', 'reloj', 'Enviando a Nodo · reintento 2', 'Nodo no respondió. Se vuelve a intentar a las 10:47. Mientras no llegue, el plan no se puede asignar.', 'none'),
    'rechazado': ('er', 'x', 'Nodo lo rechazó', 'Nodo respondió «grupo_inexistente» (422): uno de los grupos ya no existe en Nodo. Corrígelo y guarda, o «Reintentar».', 'inline-flex'),
    'fallido': ('er', 'alerta', 'Nodo no respondió', '6 intentos en 15 horas. «Reintentar» lo manda otra vez.', 'inline-flex'),
    'nunca': ('ne', 'info', 'Aún no se ha enviado', 'Se creó antes de encender Nodo. «Enviar a Nodo» lo manda ahora.', 'inline-flex'),
    'apagado': ('ne', 'pausa', 'Nodo apagado', 'Se guarda en Argos; se envía al encender Nodo.', 'none'),
    'sinconf': ('ne', 'info', 'Nodo sin configurar', 'El plan se guarda; se envía cuando se configure Nodo.', 'none'),
}
SINC_JS = {k: dict(sC=v[0], sI=T(f'<i:{v[1]}:13>'), sT=v[2], sX=v[3], sB=v[4]) for k, v in SINC.items()}

PF_TV = T('''<div class="fsec"><div class="ft"><b>3 · Televisión</b><span>Lo que Nodo deja ver con este plan. Los canales y sus grupos los arma Nodo; aquí se eligen.</span></div>
 <div style="display:flex;flex-direction:column;gap:14px">
  <div class="g2">
   <div><div class="lb">Pantallas a la vez<span class="req">*</span></div><div class="step"><span>−</span><b>2</b><span>+</span></div><div class="ay">Cuántas TVs o apps pueden ver al mismo tiempo. Una de más ve un aviso en la TV.</div></div>
   <div><div class="lb">Equipos máximos</div><div class="segb" style="display:flex"><button class="ts {{eqA}}" style="flex:1;justify-content:center">Lo de Nodo (4)</button><button class="ts {{eqB}}" style="flex:1;justify-content:center">Otro número</button></div>
    <div style="display:{{eqIn}};margin-top:8px"><div class="in {{eqErr}}" style="width:120px">{{eqVal}}</div></div>
    <div class="erm" style="display:{{eqErrV}}"><i:alerta:13>No puede ser menor que las pantallas (2).</div>
    <div class="ay" style="display:{{eqAy}}">Decodificadores y apps activados a la vez. Nodo usa pantallas + 2.</div></div>
  </div>
  <div><div class="lb">Grupos de canales<span class="req">*</span><span style="flex:1"></span><span class="m2" style="font-weight:500">del catálogo de Nodo</span></div>
   <div class="grpc" style="display:{{g.ok.v}};flex-direction:column"><div class="gh"><i:bus:14>Buscar grupo…<span style="flex:1"></span><span class="m2">4 de 7 · 46 canales</span></div><<gr>></div>
   <div class="grpc" style="display:{{g.borrado.v}};flex-direction:column"><div class="gh"><i:bus:14>Buscar grupo…<span style="flex:1"></span><span class="m2">4 elegidos</span></div><<grb>></div>
   <div style="display:{{g.cargando.v}};flex-direction:column;gap:8px;padding:10px 0" aria-busy="true"><span class="sk" style="width:70%"></span><span class="sk" style="width:55%"></span><span class="sk" style="width:62%"></span></div>
   <div style="display:{{g.error.v}};flex-direction:column"><<ge>></div>
   <div style="display:{{g.vacio.v}};flex-direction:column"><<gv>></div>
  </div>
 </div></div>''',
            gr=''.join(fila_grp(g) for g in GRUPOS_C) + T('<div class="grp" style="color:#64748B"><span></span><span class="m2" style="font-size:12px">La cantidad de canales sale del catálogo de Nodo.</span><<p>></div>', p=ped('canales por grupo')),
            grb=''.join(fila_grp(g) for g in GRUPOS_C[:3]) + T('<div class="grp bor"><span class="ck on"><i:chk:13></span><div style="min-width:0"><b style="display:block">Grupo 31</b><span class="sub2" style="color:#B91C1C">Ya no existe en Nodo: quítalo para poder guardar</span></div><button class="btn o sm">Quitar</button></div>'),
            ge=alerta('er', 'x', 'No se pudo leer el catálogo de Nodo.', 'Nodo no respondió (502 nodo_no_disponible). Los grupos ya elegidos se conservan; no se puede cambiar la lista hasta leerla.', ACC_RETRY),
            gv=alerta('wa', 'alerta', 'Nodo no tiene grupos de canales.', 'Pide al equipo de Nodo que los arme; sin grupos, el plan no muestra canales.'))

PF_BAS = T('''<div class="fsec"><div class="ft"><b>1 · Lo básico</b><span>Cómo se llama, qué servicio es y cuánto cuesta.</span></div>
 <div style="display:flex;flex-direction:column;gap:14px"><div class="g2"><<n>><<p>></div>
  <div><div class="lb">Servicio</div><div style="display:flex;gap:8px;flex-wrap:wrap"><span class="b nf" style="padding:7px 12px"><i:play:13>IPTV</span><span class="m2" style="align-self:center">TV por internet con Nodo · lleva router y velocidad</span></div></div></div></div>''',
           n=campo2('Nombre', 'TV Plus', True), p=campo2('Precio mensual', 'Q 150.00', True, ico='cob'))
PF_VEL = T('''<div class="fsec"><div class="ft"><b>2 · Velocidad</b><span>La que necesita la TV en el router.</span></div>
 <div class="g2"><<b>><<s>></div></div>''', b=campo2('Bajada', '20 Mbps', True), s=campo2('Subida', '5 Mbps', True))

QD = T('''<aside class="qd" style="width:340px;flex:0 0 auto">
 <b class="sec2" style="font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:#64748B">Así queda</b>
 <div class="qc"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:16px;flex:1">TV Plus</b><b>Q 150.00</b></div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="kpi2"><span><i:pantalla:13>Pantallas</span><b>2</b></div><div class="kpi2"><span><i:deco:13>Equipos</span><b>{{eqQ}}</b></div></div>
  <span class="m2" style="font-size:12.5px">Nacionales, Noticias, Infantiles y Películas · 46 canales</span></div>
 <div class="qc"><div style="display:flex;gap:8px;align-items:center"><i:nube:15><b style="flex:1">En Nodo</b></div>
  <span class="b {{sC}}" style="align-self:flex-start">{{sI}}{{sT}}</span>
  <span class="m2" style="font-size:12.5px;line-height:1.5">{{sX}}</span>
  <button class="btn o sm" style="display:{{sBp}};align-self:flex-start"><i:refresh:13>{{sBt}}</button>
  <button class="lnk sm" style="align-self:flex-start">Ver envíos del plan</button></div>
 <div class="pn" style="flex-direction:row;gap:10px;align-items:flex-start"><i:info:15><span style="font-size:12.5px;line-height:1.5"><b>38 servicios</b> tienen este plan. Al guardar, Nodo les cambia los canales; no se desconectan.</span></div>
</aside>''')

CARD_P = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><<atr>><div style="flex:1;min-width:0"><b style="font-size:17px">Editar plan · TV Plus</b><div class="m2">38 servicios lo usan · los cambios de TV se mandan a Nodo al guardar</div></div><<ay>></div>
 <div style="display:{{pmL}};padding:0 18px 10px"><<lec>></div>
 <div style="display:flex;flex:1;min-height:0">
  <div class="sc" style="flex:1;padding:0 26px"><div class="<<dis>>"><<b>><<v>><<tv>></div></div>
  <<qd>>
 </div>
 <div class="pf" style="display:{{pmF}}"><span class="m2" style="flex:1">Los cambios quedan en la bitácora.</span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Guardar y enviar a Nodo</button></div>
</section>''', atr=ATRAS_B, ay=AYUDA_B, lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Editar planes necesita «Editar planes»; reintentar el envío a Nodo, «Sincronizar plan con Nodo».'),
             dis='{{pmDis}}', b=PF_BAS, v=PF_VEL, tv=PF_TV, qd=QD)
ISLAS_P = (T('<div style="display:{{v.e422.v}}"><<i>></div>', i=idn(T('<span class="er"><i:alerta:16></span><span>No se guardó: revisa «Equipos máximos».</span>'), ISLA_ST))
           + T('<div style="display:{{v.guardado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span><b>TV Plus</b> guardado · enviando a Nodo</span><span class="bt o">Ver envío</span>'), ISLA_ST)))
PREG_P = [
    ('Equipos máximos', 'Nodo usa pantallas + 2 si no se dice nada.',
     '«Lo de Nodo» marcado de fábrica y «Otro número» solo para planes especiales.'),
    ('Plan que todavía no está en Nodo', 'No se puede asignar a un servicio (422).',
     'mostrarlo en la lista de planes con «Aún no está en Nodo» y su botón «Enviar a Nodo», además de aquí.'),
]
NOTA_P = notas(pila([('En Nodo', 's', [('enviado', 'Al día'), ('pendiente', 'Enviando'), ('rechazado', 'Rechazado'), ('fallido', 'No respondió'), ('nunca', 'Nunca enviado'), ('apagado', 'Nodo apagado'), ('sinconf', 'Sin configurar')]),
                     ('Catálogo de grupos', 'g', [('ok', 'Con datos'), ('borrado', 'Grupo borrado en Nodo'), ('cargando', 'Cargando'), ('error', 'Error'), ('vacio', 'Vacío')]),
                     ('Guardar', 'v', [('ok', 'Editando'), ('e422', 'Equipos < pantallas (422)'), ('guardado', 'Guardado')]), ('Permiso', 'pm', PM_NOTA)], 320).replace('right:28px', 'right:400px')
               + preguntas(PREG_P, 'left:130px;top:150px;width:420px'))
LOG_P = (EXTRA_T + " const s = st.s || 'enviado'; const D = " + JS(SINC_JS) + "; Object.assign(out, D[s]); out.sBp = out.sB; out.sBt = s === 'nunca' ? 'Enviar a Nodo' : 'Reintentar';"
         " if ((st.pm || 'todo') === 'lectura') { out.sBp = 'none'; } out.pmDis = (st.pm || 'todo') === 'lectura' ? 'dis' : '';"
         " const v = st.v || 'ok'; const e = v === 'e422'; out.eqA = e ? '' : 'on'; out.eqB = e ? 'on' : ''; out.eqIn = e ? 'block' : 'none'; out.eqErr = e ? 'err' : ''; out.eqVal = e ? '1' : '';"
         " out.eqErrV = e ? 'flex' : 'none'; out.eqAy = e ? 'none' : 'block'; out.eqQ = e ? '1' : '4 (Nodo)';")
tab_t('TvNodoPlan.dc.html', 'Formulario del plan con IPTV: pantallas a la vez, equipos máximos (lo de Nodo u otro número, 422 si es menor), grupos de canales del catálogo de Nodo (cargando, error, vacío, grupo borrado en Nodo) y «En Nodo» con su estado de sincronización y «Reintentar» o «Enviar a Nodo»',
      shell2('red', ['Red', 'Planes', 'TV Plus', 'Editar'], CARD_P, ISLAS_P + NOTA_P),
      tlogic({'s': (['enviado', 'pendiente', 'rechazado', 'fallido', 'nunca', 'apagado', 'sinconf'], 'enviado'),
              'g': (['ok', 'borrado', 'cargando', 'error', 'vacio'], 'ok'), 'v': (['ok', 'e422', 'guardado'], 'ok'), 'pm': PM_IDS}, None, LOG_P))

# --- teléfono
MP = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{p.tv.v}};flex-direction:column;gap:12px">
  <div><div class="lb">Pantallas a la vez<span class="req">*</span></div><div class="step"><span>−</span><b>2</b><span>+</span></div></div>
  <div><div class="lb">Equipos máximos</div><div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Lo de Nodo (4)</button><button class="ts" style="flex:1;justify-content:center">Otro</button></div></div>
  <div class="ml" style="border:1px solid #E2E8F0;border-radius:14px;flex-direction:row;align-items:center;gap:10px"><div style="flex:1"><b>Grupos de canales</b><span class="sub2">Nacionales, Noticias, Infantiles, Películas</span></div><i:der:16:#94A3B8></div>
  <div class="qc"><b>En Nodo</b><<sok>><span class="m2" style="font-size:12.5px">Último envío hoy 10:12.</span></div>
 </div>
 <div style="display:{{p.grupos.v}};flex-direction:column;gap:8px"><div class="busca" style="height:38px"><i:bus:15>Buscar grupo…</div><div class="grpc"><<gr>></div></div>
 <div style="display:{{p.sinc.v}};flex-direction:column;gap:10px"><<srej>><span class="m2" style="font-size:12.5px;line-height:1.5">Nodo respondió «grupo_inexistente» (422). Corrige los grupos y guarda, o reintenta.</span></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
</div>''', sok=chip('ok', 'check', 'En Nodo · al día'), gr=''.join(fila_grp(g) for g in GRUPOS_C), srej=chip('er', 'x', 'Nodo lo rechazó'),
       er=m_err('No se pudo leer el catálogo de Nodo.', 'Los grupos ya elegidos se conservan.'))
MP_ACC = T('''<div class="cacc" style="display:{{mpG}}"><button class="btn p"><i:check:15>Guardar y enviar a Nodo</button></div>
<div class="cacc" style="display:{{p.sinc.v}}"><button class="btn p"><i:refresh:15>Reintentar</button></div>''')
LOG_MP = (EXTRA_T + " const p = st.p || 'tv'; out.mt = p === 'grupos' ? 'Grupos de canales' : 'TV Plus'; out.ms = p === 'grupos' ? '4 elegidos · catálogo de Nodo' : 'Plan · Televisión';"
          " out.mpG = (p === 'tv' || p === 'grupos') ? 'flex' : 'none';")
tab_t('TvNodoPlanMovil.dc.html', 'El plan con IPTV en el teléfono: pantallas, equipos máximos, grupos de canales a pantalla completa y el estado en Nodo con «Reintentar» (estado {"p":"tv|grupos|sinc|error"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MP, MP_ACC, 'mas'),
      tlogic({'p': (['tv', 'grupos', 'sinc', 'error'], 'tv')}, None, LOG_MP), movil=True)


# =====================================================================================
# 3 · TvNodoFicha · lo que cambia en la vista rápida del servicio IPTV (ServClienteIptv, aprobada el 17 dic)
# =====================================================================================
ENTREGA_TXT = {'ninguno': 'En persona: el técnico o quien atiende se la da al cliente.',
               'iris': 'En persona: la genera Argos, y Iris solo manda las que escribe el técnico.',
               'argos': 'Argos se la manda al cliente por WhatsApp (5502-····) al restablecer.'}
REST = T('''<div style="display:flex;flex-direction:column;gap:12px">
 <<r>>
 <div role="radiogroup" style="display:flex;flex-direction:column;gap:8px"><<o1>><<o2>></div>
 <div style="display:{{rEsc}};flex-direction:column"><div class="lb">Contraseña nueva<span class="req">*</span></div><div class="in mono {{rErr}}">{{rVal}}<span style="flex:1"></span><i:ojo:16:#94A3B8></div>
  <div class="erm" style="display:{{rErrV}}"><i:alerta:13>8 a 64 caracteres sin espacios (credenciales_invalidas).</div><div class="ay" style="display:{{rAyV}}">8 a 64 caracteres, sin espacios. Se guarda cifrada y viaja solo a Nodo.</div></div>
 <div class="pn" style="flex-direction:row;gap:10px;align-items:flex-start"><span style="font-size:12.5px;line-height:1.5"><b>Entrega:</b> {{rEnt}}</span></div>
 <span class="m2" style="font-size:12px;line-height:1.45">Las TVs y apps conectadas tendrán que entrar con la nueva. Queda en la bitácora; la contraseña nunca se escribe en ella.</span>
</div>''', r=res2([('Servicio', 'S-000977 · Sala · IPTV'), ('Usuario de TV', 'amorales.sala'), ('Primer ingreso', '3 dic, 19:40')]),
           o1=opt_v('rG', 'Que la genere Argos', '10 caracteres, sin letras que se confundan.'), o2=opt_v('rW', 'Escribirla', 'Por ejemplo, la que pidió el cliente.'))
M_REST = modal('r', 'si', 'wa', 'refresh', '¿Restablecer la contraseña de TV de S-000977?', REST,
               '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:refresh:15>Restablecer</button>', 560)
VR_F = T('''<aside class="isla vr" style="position:absolute;right:30px;top:86px;bottom:30px;width:440px;z-index:2;border-radius:22px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 48px -16px rgba(16,24,40,.32)" aria-label="Vista rápida del servicio S-000977">
 <div class="ph2"><span class="ico cy" style="width:40px;height:40px;border-radius:12px"><i:play:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">S-000977 · Sala</b><div class="m2">IPTV · TV Básica · 2 pantallas · Q 95.00 al mes</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:12px">
  <div class="secc" style="border:1px solid #E7EAEE;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px"><div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700"><i:llave:15>Acceso a la TV</div>
   <div class="res2"><span>Usuario</span><b class="mono">amorales.sala</b><span>Contraseña</span><b>••••••••••</b><span>Primer ingreso</span><b>3 dic, 19:40 <span class="m2" style="font-weight:500">· lo avisa Nodo</span></b><span>Se entrega</span><b>{{entF}}</b></div>
   <div style="display:flex;gap:8px"><button class="btn o sm"><i:ojo:13>Ver contraseña</button><button class="btn o sm"><i:refresh:13>Restablecer</button></div></div>
  <span class="m2" style="font-size:12px;line-height:1.5">Conexión con Nodo, decodificadores y adicionales: igual que en ServClienteIptv.</span>
 </div>
</aside>''')
FONDO_F = T('<section class="isla pan" style="flex:1;position:relative;min-height:0;opacity:.55"><div class="ph2"><b style="font-size:15px">Servicios</b><span class="m2">Ana Lucía Morales · 4 servicios</span></div><<sk>></section>',
            sk=sk_filas('118px minmax(0,1.3fr) minmax(0,1.05fr) minmax(0,1.55fr) 150px', 5))
ISLA_F = (T('<div style="display:{{r.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Contraseña de TV restablecida y enviada a Nodo · <b>entrega por WhatsApp</b></span><span class="bt o">Ver envío</span>'), ISLA_ST)))
NOTA_F = notas(pila([('Restablecer', 'r', [('generar', 'La genera Argos'), ('escribir', 'Escribirla'), ('e422', 'Formato inválido'), ('ninguno', 'Entrega en persona'), ('iris', 'Entrega por Iris'), ('argos', 'Entrega por Argos'), ('hecho', 'Hecho (isla)')])], 320).replace('right:28px', 'right:490px')
               + preg('restablecer: ¿generada o escrita?', 'La API acepta las dos; ServClienteIptv solo dibujaba «la genera Argos».',
                      '«Que la genere Argos» marcado de fábrica y «Escribirla» como segunda opción (sirve cuando el cliente pide una que recuerde).', 'left:130px;top:150px;width:420px'))
LOG_F = (EXTRA_T + " const r = st.r || 'generar'; const esc = (r === 'escribir' || r === 'e422'); out.rG = esc ? '' : 'on'; out.rW = esc ? 'on' : '';"
         " out.rEsc = esc ? 'flex' : 'none'; out.rErr = r === 'e422' ? 'err' : ''; out.rVal = r === 'e422' ? 'tele 2026' : 'Sala#2026tv'; out.rErrV = r === 'e422' ? 'flex' : 'none'; out.rAyV = r === 'e422' ? 'none' : 'block';"
         " const ent = ['ninguno', 'iris', 'argos'].includes(r) ? r : 'argos'; out.rEnt = " + JS(ENTREGA_TXT) + "[ent]; out.rIco = ent === 'argos' ? 'wa' : 'personas';"
         " out.entF = {ninguno: 'En persona', iris: 'En persona (la generó Argos)', argos: 'Por Argos · WhatsApp'}[ent];"
         " out.r.si = { v: r === 'hecho' ? 'none' : 'flex' }; out.velo_r = r === 'hecho' ? 'none' : 'block';")
tab_t('TvNodoFicha.dc.html', 'Lo que cambia en la vista rápida del servicio IPTV (el resto ya está en ServClienteIptv): primer ingreso, cómo se entrega la clave según el ajuste de la empresa, y «Restablecer» con «Que la genere Argos» o «Escribirla», con su error de formato',
      shell2('dia', ['Día a día', 'Clientes', 'Ana Lucía Morales'], FONDO_F, VR_F + '<div class="velo2" style="display:{{velo_r}}"></div>' + M_REST + ISLA_F + NOTA_F),
      tlogic({'r': (['generar', 'escribir', 'e422', 'ninguno', 'iris', 'argos', 'hecho'], 'generar')}, None, LOG_F))

MF = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{mfF}};flex-direction:column;gap:12px">
  <<r>>
  <<o1>><<o2>>
  <div style="display:{{rEsc}};flex-direction:column"><div class="lb">Contraseña nueva<span class="req">*</span></div><div class="in mono">Sala#2026tv</div><div class="ay">8 a 64 caracteres, sin espacios.</div></div>
  <div class="pn" style="font-size:12.5px;line-height:1.5"><b>Entrega:</b> Argos se la manda por WhatsApp al restablecer.</div>
 </div>
 <div style="display:{{r.hecho.v}};flex-direction:column;gap:12px;align-items:center;text-align:center;padding:40px 10px">
  <span class="ico ok" style="width:64px;height:64px;border-radius:999px"><i:check:30></span><b style="font-size:19px">Contraseña restablecida</b>
  <span class="m2">Se mandó a Nodo y al cliente por WhatsApp.</span><<env>>
 </div>
</div>''', r=res2([('Usuario de TV', 'amorales.sala'), ('Primer ingreso', '3 dic, 19:40')]), o1=opt_v('rG', 'Que la genere Argos', '10 caracteres.'), o2=opt_v('rW', 'Escribirla', 'La que pidió el cliente.'),
       env=chip('wa', 'reloj', 'Enviando a Nodo'))
MF_ACC = T('<div class="cacc" style="display:{{mfF}}"><button class="btn o">Cancelar</button><button class="btn p"><i:refresh:15>Restablecer</button></div><div class="cacc" style="display:{{r.hecho.v}}"><button class="btn p">Listo</button></div>')
LOG_MF = (EXTRA_T + " const r = st.r || 'generar'; const esc = r === 'escribir'; out.rG = esc ? '' : 'on'; out.rW = esc ? 'on' : ''; out.rEsc = esc ? 'flex' : 'none'; out.mfF = r === 'hecho' ? 'none' : 'flex';")
tab_t('TvNodoFichaMovil.dc.html', 'Restablecer la contraseña de TV en el teléfono: que la genere Argos o escribirla, con la entrega según el ajuste (estado {"r":"generar|escribir|hecho"})',
      mfr(cab_m('Restablecer contraseña de TV', 'S-000977 · Sala'), MF, MF_ACC, 'cli'),
      tlogic({'r': (['generar', 'escribir', 'hecho'], 'generar')}, None, LOG_MF), movil=True)


# =====================================================================================
# 4 · TvCatvModelos · Ajustes › Integraciones › ACS (GenieACS) › Cable por modelo (ModeloCatvAcs)
# =====================================================================================
TIPOS = {'xsd:boolean': 'Sí / no', 'xsd:unsignedInt': 'Número', 'xsd:int': 'Número con signo', 'xsd:string': 'Texto'}
MODS = [
    ('m1', 'HG8247H', 'InternetGatewayDevice.X_HW_CATV.Enable', 'true', 'false', 'xsd:boolean', ('ok', 'check', 'Probada en vivo'), 'hoy 09:12 · S-001022 · leyó «true»', 'Probada en la ONU de la abuela, zona 3.'),
    ('m2', 'F670L', 'InternetGatewayDevice.X_ZTE-COM_CATV.Enable', '1', '0', 'xsd:unsignedInt', ('ok', 'check', 'Probada'), 'ayer · equipo que guarda el ACS · leyó «1»', ''),
    ('m3', 'EG8143A5', 'Device.X_HW_CATV.RFEnable', 'true', 'false', 'xsd:boolean', ('er', 'x', 'Falló'), 'hoy 08:40 · «el parámetro no existe en este equipo»', 'Ruta copiada del manual; falta confirmar.'),
    ('m4', 'XPON-CATV genérica', 'InternetGatewayDevice.X_CT-COM_CATV.Status', 'on', 'off', 'xsd:string', ('ne', 'info', 'Sin probar'), 'cargada hoy 10:05 · Ana Cruz', ''),
]
CM = 'minmax(0,2.3fr) 118px 84px minmax(0,1.35fr) 34px'


def fila_mod(r):
    k, mod, ruta, on, off, tipo, est, cu, nota_ = r
    return T('''<div class="mrow" style="grid-template-columns:<<c>>"><div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start"><b class="el" style="display:block;max-width:100%"><<m>></b><span class="ruta" title="<<r>>"><<r>></span><span class="sub2 el nt" style="max-width:100%"><<n>></span></div>
 <div style="display:flex;flex-direction:column;gap:3px"><span class="vv"><i:power:12:#16A34A><span class="mono"><<on>></span></span><span class="vv"><i:pausa:12:#64748B><span class="mono"><<off>></span></span></div>
 <span class="m2"><<t>></span>
 <div style="display:flex;flex-direction:column;gap:3px;align-items:flex-start"><<e>><span class="sub2" style="font-size:11.5px"><<cu>></span></div>
 <button class="ib" aria-label="Más acciones del modelo" style="width:30px;height:30px"><i:puntos:16></button></div>''',
             c=CM, m=mod, n=(nota_ or '&nbsp;'), r=ruta, on=on, off=off, t=TIPOS[tipo], e=chip(*est), cu=cu)


AYUDA_CATV = T('''<div class="pn" style="flex-direction:row;gap:12px;align-items:flex-start"><i:info:16><div style="font-size:12.5px;line-height:1.55;flex:1"><b>¿Qué es la ruta?</b> Es el «interruptor» del cable dentro de la ONU, con el nombre que le da el ACS (TR-069). <b>Cada fabricante y modelo usa uno distinto</b>, así que se carga a mano y se prueba en un equipo real. Argos nunca inventa una ruta: un modelo sin fila no se corta por el ACS y el corte va a Iris como orden de campo.</div><button class="lnk sm" style="flex:0 0 auto">Ver el manual</button></div>''')
LISTA_M = bloque_lista(CM, ['Modelo de ONU y ruta TR-069', 'Encendido / apagado', 'Tipo', 'Última prueba', ''], ''.join(fila_mod(r) for r in MODS),
                       vacio('tv', 'Ningún modelo tiene su ruta de cable', 'Mientras no cargues uno, el cable de las ONU que maneja el ACS se corta y se reconecta con una orden en Iris. Empieza por el modelo que más tienes.',
                             T('<button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar modelo</button>')),
                       'No se pudieron leer los modelos.', 'No se muestra ninguno hasta leerlos: así nadie carga dos veces el mismo.', 4)
MENU_M = menu_fila('m', 'display:none', [])  # sin menú abierto (las acciones están en las ventanas)
CARD_M = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><<atr>><div style="flex:1;min-width:0"><b style="font-size:17px">Cable por modelo (CATV)</b><div class="m2">ACS (GenieACS) · cómo apagar y encender el cable de cada modelo de ONU · <<e>></div></div><<sel>><<ay>></div>
 <div style="padding:12px 18px 10px;display:flex;flex-direction:column;gap:10px;flex:0 0 auto"><<ayu>><div style="display:{{acsOff}}"><<off>></div>
  <div style="display:flex;align-items:center;gap:10px"><span class="m2" style="display:{{okI}}">4 modelos · 2 probados · 1 falló · 1 sin probar</span><<pd>><span style="flex:1"></span><button class="btn p" style="display:{{pmB}}"><i:mas1:15>Agregar modelo</button></div></div>
 <<lec>>
 <<l>>
</section>''', atr=ATRAS_B, e=EMP, sel=SEL_EMP, ay=AYUDA_B, ayu=AYUDA_CATV, pd=ped('servicios por modelo'),
             off=alerta('wa', 'pausa', 'El ACS no está operativo.', 'Puedes cargar modelos, pero «Probar» responde «acs_no_operativo» y los cortes van a Iris hasta que el ACS vuelva.', '<button class="lnk sm" style="flex:0 0 auto">Ir al ACS</button>'),
             lec=lectura('Cargar, cambiar y quitar modelos necesita «Guardar modelo de CATV»; probar, «Probar modelo de CATV». Lo tiene admin.'), l=LISTA_M)


def form_modelo(edit=False, e422=False, conflicto=False, repetido=False):
    top = ''
    if conflicto:
        top = alerta('er', 'alerta', 'No se guardó: otra persona cambió este modelo hace un momento (409).', 'Tus cambios siguen aquí. Vuelve a cargar para ver los de la otra persona y decide.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Volver a cargar</button>')
    if repetido:
        top = alerta('er', 'alerta', '«HG8247H» ya tiene su ruta (409 modelo_catv_repetido).', 'Un modelo va una sola vez por empresa, sin importar mayúsculas.', '<button class="btn o sm" style="flex:0 0 auto">Abrir el que existe</button>')
    ruta_err = 'No es una ruta TR-098 ni TR-181: debe empezar por «InternetGatewayDevice.» o «Device.» y no llevar comodines (*).' if e422 else ''
    off_err = 'Debe ser distinto del valor de encendido.' if e422 else ''
    return (top
            + campo2('Modelo de ONU', 'HG8247H' if (edit or repetido) else 'HG8247H', True, 'Como lo reporta el ACS (ProductClass). Se compara sin mayúsculas.', 'onu', err=('«hg8247h» ya está cargado' if repetido else ''))
            + campo2('Ruta TR-069', 'InternetGatewayDevice.X_HW_CATV.*.Enable' if e422 else 'InternetGatewayDevice.X_HW_CATV.Enable', True,
                     'El parámetro que enciende o apaga el cable. Lo da el fabricante o el manual de la ONU.', 'ruta', err=ruta_err, cls='mono')
            + T('<div class="g2"><<a>><<b>></div>', a=campo2('Valor de encendido', 'true', True, 'Cable con señal.'), b=campo2('Valor de apagado', 'true' if e422 else 'false', True, 'Cable cortado.', err=off_err))
            + campo2('Tipo de valor', 'Sí / no (xsd:boolean)', True, 'Como lo espera la ONU.', cls='sel')
            + campo2('Nota (opcional)', '~Dónde se sacó la ruta, en qué equipo se probó…', False)
            + (T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Cambiar la ruta, los valores o el tipo borra la última prueba: vuelve a probar antes de confiar en ella.</span></div>') if edit else
               T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Al guardar se puede probar. Probar solo lee: no apaga ni enciende el cable de nadie.</span></div><<p>>', p=ped('probar antes de guardar'))))


PIE_M = '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button>'
P_NUEVO = lado('m', 'nuevo', 'mas1', 'nf', 'Agregar modelo', 'Cable por modelo · ' + EMP, form_modelo(), PIE_M, 520)
P_EDIT = lado('m', 'editar', 'editar', 'nf', 'Editar HG8247H', 'Cable por modelo · versión 3', form_modelo(edit=True), PIE_M, 520)
P_E422 = lado('m', 'e422', 'editar', 'nf', 'Editar HG8247H', 'Cable por modelo · versión 3', form_modelo(edit=True, e422=True), PIE_M, 520)
P_E409 = lado('m', 'e409', 'editar', 'nf', 'Editar HG8247H', 'Cable por modelo · versión 3', form_modelo(edit=True, conflicto=True), PIE_M, 520)
P_REP = lado('m', 'repetido', 'mas1', 'nf', 'Agregar modelo', 'Cable por modelo · ' + EMP, form_modelo(repetido=True), PIE_M, 520)

PROBAR = T('''<<r>>
<div role="radiogroup" style="display:flex;flex-direction:column;gap:8px">
 <<o1>>
 <<o2>>
</div>
<div style="display:{{pbSrv}};flex-direction:column"><div class="lb">Servicio<span class="req">*</span></div><div class="in sel"><i:bus:16:#94A3B8>S-001022 · Abuela · ONU ···9F01</div><div class="ay">Uno de cable con una ONU de este modelo en el ACS.</div><<pd>></div>
<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:shield:15><span style="font-size:12.5px;line-height:1.5"><b>No cambia nada en el equipo.</b> Solo lee el valor y revisa que se pueda escribir.</span></div>''',
           r=res2([('Modelo', 'HG8247H'), ('Ruta', 'InternetGatewayDevice.X_HW_CATV.Enable'), ('Espera', 'true (encendido) o false (apagado)')]),
           o1=opt_v('pbG', 'Con lo que guarda el ACS', 'Rápido. Lee el último valor que el ACS guardó de un equipo de este modelo.'),
           o2=opt_v('pbV', 'En vivo con un servicio', 'Le pide el valor a la ONU en este momento. Tarda unos segundos.'), pd=ped('buscar servicios por modelo'))
M_PROBAR = modal('m', 'probar', 'nf', 'refresh', '¿Cómo quieres probar HG8247H?', PROBAR,
                 '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:refresh:15>Probar</button>', 560)
RES_OK = (alerta('ok', 'check', 'La ruta funciona.', 'El parámetro existe, se puede escribir y hoy vale «true»: el cable está encendido.')
          + res2([('Equipo', 'ONU ···9F01 (S-001022)'), ('Valor leído', 'true · encendido'), ('Se puede escribir', 'Sí'), ('Cómo', 'En vivo, hace 2 s')]))
RES_ERR = (alerta('er', 'x', 'La ruta no funciona en este equipo.', 'El ACS respondió: «el parámetro no existe». Revisa la ruta con el manual del fabricante.')
           + res2([('Equipo', 'ONU ···4A10 (lo que guarda el ACS)'), ('Valor leído', '—'), ('Se puede escribir', '—')]))
RES_ACS = (alerta('er', 'x', 'Ese servicio no tiene equipo en el ACS (422 equipo_sin_acs).', 'Elige otro servicio con una ONU de este modelo, o prueba con lo que guarda el ACS.')
           + alerta('wa', 'pausa', 'Si el ACS no está operativo:', 'la prueba responde «acs_no_operativo» (409) y no se puede probar hasta que vuelva.'))
M_RES_OK = modal('m', 'prueba_ok', 'ok', 'check', 'Prueba de HG8247H', RES_OK, '<span style="flex:1"></span><button class="btn p">Listo</button>', 520)
M_RES_ERR = modal('m', 'prueba_err', 'er', 'x', 'Prueba de EG8143A5', RES_ERR, '<span style="flex:1"></span><button class="btn g">Cerrar</button><button class="btn p"><i:editar:15>Corregir la ruta</button>', 520)
M_RES_ACS = modal('m', 'prueba_acs', 'er', 'x', 'No se pudo probar', RES_ACS, '<span style="flex:1"></span><button class="btn g">Cerrar</button><button class="btn p"><i:refresh:15>Probar con otro</button>', 520)
M_QUITAR = modal('m', 'quitar', 'er', 'basura', '¿Quitar la ruta de cable de HG8247H?',
                 res2([('Ruta', 'InternetGatewayDevice.X_HW_CATV.Enable'), ('Servicios de cable con este modelo', '23 ◆'), ('Desde ahora', 'su corte va a Iris (orden de campo)')])
                 + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:alerta:15><span style="font-size:12.5px;line-height:1.5">No cambia el cable de nadie ahora. Los próximos cortes y reconexiones de estas ONU dejan de hacerse solos.</span></div>'),
                 '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Quitar ruta</button>', 560)
v_mc, lv_mc = velo('m', ['nuevo', 'editar', 'e422', 'e409', 'repetido', 'probar', 'prueba_ok', 'prueba_err', 'prueba_acs', 'quitar'])
ISLA_M = T('<div style="display:{{m.guardado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span><b>HG8247H</b> guardado · sin probar todavía</span><span class="bt p"><i:refresh:14>Probar</span><span class="bt o"><i:deshacer:14>Deshacer</span>'), ISLA_ST))
PREG_M = [
    ('Dónde vive', 'El ACS hoy es un panel dentro de Integraciones; la lista no cabe ahí.',
     'una página propia «Cable por modelo» con «‹ Atrás», y en el ACS una fila «Cable por modelo · 4 modelos · 1 falló» que la abre.'),
    ('Rutas de ejemplo por fabricante', 'Ayudaría a cargar más rápido, pero una ruta equivocada no corta el cable.',
     'no traer rutas de fábrica: se cargan probándolas en un equipo real; el manual explica dónde buscarlas.'),
    ('Quitar un modelo', 'Sus cortes dejan de ser automáticos y pasan a Iris.',
     'confirmar con resumen (nivel 1), botón rojo y cuántos servicios de cable lo usan.'),
    ('Modelos sin ruta', 'Hoy no se sabe qué modelos tiene el ACS que aún no tienen fila.',
     'mostrar arriba «3 modelos del ACS sin ruta» para cargarlos con un clic (◆).'),
]
NOTA_M = notas(pila([('Ventanas e islas', 'm', [('no', 'Lista'), ('nuevo', 'Agregar'), ('editar', 'Editar'), ('e422', 'Ruta o valor inválido (422)'), ('e409', 'Otro lo cambió (409)'), ('repetido', 'Modelo repetido (409)'),
                                                 ('probar', 'Probar'), ('prueba_ok', 'Prueba bien'), ('prueba_err', 'Prueba falló'), ('prueba_acs', 'Sin equipo / ACS caído'), ('quitar', 'Quitar'), ('guardado', 'Guardado (isla)')]),
                     ('ACS', 'a', [('operativo', 'Operativo'), ('apagado', 'No operativo')]), ('Lista', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 330)
               + preguntas(PREG_M, 'left:130px;top:150px;width:470px'))
LOG_M = (EXTRA_T + lv_mc + " out.acsOff = (st.a || 'operativo') === 'apagado' ? 'block' : 'none'; const pv = (st.m === 'probar'); out.pbG = 'on'; out.pbV = ''; out.pbSrv = 'none';")
# en «probar» se ve elegida la opción en vivo con el servicio
LOG_M = LOG_M.replace("out.pbG = 'on'; out.pbV = ''; out.pbSrv = 'none';", "out.pbG = ''; out.pbV = 'on'; out.pbSrv = 'flex';")
tab_t('TvCatvModelos.dc.html', 'Ajustes › Integraciones › ACS (GenieACS) › Cable por modelo: modelos de ONU con su ruta TR-069, valores de encendido y apagado, tipo, nota y última prueba; agregar y editar en panel lateral (con version), «Probar» con lo que guarda el ACS o en vivo con un servicio (no cambia nada), 409 y 422, quitar con confirmación, ayuda corta; vacío, error, cargando y solo lectura',
      marco_aj(['Ajustes', 'Integraciones', 'ACS (GenieACS)', 'Cable por modelo'], CARD_M,
               v_mc + P_NUEVO + P_EDIT + P_E422 + P_E409 + P_REP + M_PROBAR + M_RES_OK + M_RES_ERR + M_RES_ACS + M_QUITAR + ISLA_M + NOTA_M),
      tlogic({'m': (['no', 'nuevo', 'editar', 'e422', 'e409', 'repetido', 'probar', 'prueba_ok', 'prueba_err', 'prueba_acs', 'quitar', 'guardado'], 'no'),
              'a': (['operativo', 'apagado'], 'operativo'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_M))

# --- teléfono
MM = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{mmL}};flex-direction:column;gap:10px">
  <div class="pn" style="font-size:12.5px;line-height:1.5"><b>La ruta</b> es el interruptor del cable dentro de la ONU. Cambia según el fabricante: se carga a mano y se prueba en un equipo real.</div>
  <div style="display:{{p.lectura.v}}"><<lec>></div>
  <div class="mcd"><<f>></div>
 </div>
 <div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
 <div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>
 <div style="display:{{mmF}};flex-direction:column;gap:12px"><<fm>></div>
 <div style="display:{{p.probar.v}};flex-direction:column;gap:10px"><<pb>></div>
 <div style="display:{{p.resultado.v}};flex-direction:column;gap:10px"><<rok>></div>
</div>''', lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Cargar y probar modelos necesita permiso.'),
       f=''.join(T('<div class="ml" style="gap:5px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<m>></b><<e>></div><span class="ruta"><<r>></span><span class="m2" style="font-size:12px">Encendido <b class="mono"><<on>></b> · apagado <b class="mono"><<off>></b> · <<t>></span></div>',
                   m=r[1], e=chip(*r[6]), r=r[2], on=r[3], off=r[4], t=TIPOS[r[5]]) for r in MODS),
       v=vacio('tv', 'Ningún modelo tiene su ruta', 'Sin ruta, el corte de cable de esas ONU va a Iris.'),
       er=m_err('No se pudieron leer los modelos.', 'No se muestra ninguno hasta leerlos.'), sk=m_sk(4),
       fm=T('<div style="display:{{p.e422.v}}"><<a>></div>', a=alerta('er', 'x', 'Revisa la ruta.', 'Debe empezar por «InternetGatewayDevice.» o «Device.» y no llevar comodines.'))
       + campo2('Modelo de ONU', 'HG8247H', True, 'Como lo reporta el ACS.') + campo2('Ruta TR-069', 'InternetGatewayDevice.X_HW_CATV.Enable', True, cls='mono')
       + T('<div class="g2"><<a>><<b>></div>', a=campo2('Encendido', 'true', True), b=campo2('Apagado', 'false', True)) + campo2('Tipo de valor', 'Sí / no', True, cls='sel') + campo2('Nota', '~Opcional', False),
       pb=res2([('Modelo', 'HG8247H')]) + opt(False, 'Con lo que guarda el ACS', 'Rápido.') + opt(True, 'En vivo con un servicio', 'Tarda unos segundos.')
       + campo2('Servicio', 'S-001022 · Abuela', True, cls='sel') + '<div class="pn" style="font-size:12.5px"><b>No cambia nada en el equipo.</b> Solo lee.</div>',
       rok=RES_OK)
MM_ACC = T('''<div class="cacc" style="display:{{mmA}}"><button class="btn p"><i:mas1:15>Agregar modelo</button></div>
<div class="cacc" style="display:{{mmF}}"><button class="btn o">Probar</button><button class="btn p"><i:guardar:15>Guardar</button></div>
<div class="cacc" style="display:{{p.probar.v}}"><button class="btn p"><i:refresh:15>Probar</button></div>
<div class="cacc" style="display:{{p.resultado.v}}"><button class="btn p">Listo</button></div>''')
MT_MM = {'form': ('Agregar modelo', 'Cable por modelo'), 'e422': ('Agregar modelo', 'Cable por modelo'), 'probar': ('Probar HG8247H', 'No cambia nada'), 'resultado': ('Prueba de HG8247H', 'En vivo · S-001022')}
LOG_MM = (EXTRA_T + " const p = st.p || 'lista'; const mt = " + JS(MT_MM) + "[p] || ['Cable por modelo', 'ACS (GenieACS) · Redes del Valle']; out.mt = mt[0]; out.ms = mt[1];"
          " out.mmL = (p === 'lista' || p === 'lectura') ? 'flex' : 'none'; out.mmF = (p === 'form' || p === 'e422') ? 'flex' : 'none'; out.mmA = (p === 'lista' || p === 'vacio') ? 'flex' : 'none';")
tab_t('TvCatvModelosMovil.dc.html', 'Cable por modelo en el teléfono: lista con ruta, valores y última prueba, agregar a pantalla completa con su 422, probar en vivo y el resultado (estado {"p":"lista|form|e422|probar|resultado|vacio|error|cargando|lectura"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MM, MM_ACC, 'mas'),
      tlogic({'p': (['lista', 'form', 'e422', 'probar', 'resultado', 'vacio', 'error', 'cargando', 'lectura'], 'lista')}, None, LOG_MM), movil=True)


# =====================================================================================
# canvas.json: página «Configuración de TV (propuesta 18 dic, pendiente de aprobar)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'tv_config_1218'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Configuración de TV (propuesta 18 dic, pendiente de aprobar)'})
    d['notes']['tituloTvConfig1218'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Configuración de TV · propuesta (18 dic): Nodo (IPTV), plan con TV, clave de TV y cable por modelo de ONU', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloTvConfig1218' not in d['noteOrder']:
        d['noteOrder'].append('tituloTvConfig1218')
    pares = [('TvNodo.dc.html', 'TvNodoMovil.dc.html'), ('TvNodoPlan.dc.html', 'TvNodoPlanMovil.dc.html'),
             ('TvNodoFicha.dc.html', 'TvNodoFichaMovil.dc.html'), ('TvCatvModelos.dc.html', 'TvCatvModelosMovil.dc.html')]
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
