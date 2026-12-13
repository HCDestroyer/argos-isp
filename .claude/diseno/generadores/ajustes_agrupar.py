# Ajustes agrupados · aprobado por el PM el 13 dic 2026 (diseño de A4).
# Pedido del PM (13 dic 2026): «que en Ajustes no haya cosas relacionadas en apartados distintos». Aprobó tres cambios
# al catálogo de Ajustes (apps/web/app/utils/configuracionSecciones.ts; plan en plan-menu-ajustes.md):
#   1 · «Bancos»: Cuentas bancarias + Bancos de origen en una entrada con dos pestañas (Cuentas propias · Bancos de origen).
#   2 · «Portal del cliente»: Contraseña del portal + Nodos del portal en una entrada; cada pestaña con su permiso.
#   3 · «Respaldos e importación» (grupo Sistema): respaldos desde el panel (E1–E4, API en main), Importar desde otro
#       sistema (sale de Comunicación e integraciones) y «Exportar todo para llevártelo» (Próximamente: no hay API).
# «Avisos» (Canales de aviso + Plantillas de avisos) lo diseña otro agente en otra rama: aquí solo aparece en la página.
# Sistema visual de auditoria-2026-11-30.md: paleta viva (ícono + texto + color), pestañas segmentadas dentro de la tarjeta,
# un solo nivel de tarjeta, alertas con barra de color y la confirmación de 4 niveles.
#
#   AjustesAgrupados        la página de Ajustes con los grupos nuevos y el buscador (estado v = pagina|buscar, q = origen|contrasena|importar)
#   AjustesAgrupadosMovil   la lista agrupada del teléfono y el buscador (estado p = lista|buscar)
#   Bancos                  Ajustes › Facturación y cobro › Bancos (t = cuentas|origen, e = ok|error|vacio, v = aj|emp)
#   BancosMovil             teléfono (p = cuentas|origen)
#   PortalCliente           Ajustes › Clientes y portal › Portal del cliente (t = contrasena|nodos, pm = ambos|contrasena|nodos, m = no|revocar)
#   PortalClienteMovil      teléfono (p = contrasena|nodos)
#   Respaldos               Ajustes › Sistema › Respaldos e importación (t = resp|imp|exp, e = ok|curso|espera|vacio|cargando|error|sinservicio,
#                           m = no|det|desc|borrar)
#   RespaldosMovil          teléfono (p = lista|detalle|borrar|imp|exp)
#
# Todos: {"tema":"osc"} para el oscuro y {"notas":"no"} para ocultar las cajas de anotación. La marca violeta «◆» = API que falta.
# Uso: python3 ajustes_agrupar.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 ajustes_agrupar.py
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de pendientes_1203.py hasta el final de «1 · Importar» (sus tableros van a una carpeta temporal)
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pend1203-')
_src = open(os.path.join(_GEN, 'pendientes_1203.py')).read()
exec(_src.split('# =====================================================================================\n# 2 · TARJETA')[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

ic.update({
    'archivo': '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
    'pulso': '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    'disco': '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13 7.5 5h9L19 13M7 16.5h.01"/>',
    'paleta': '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="16" cy="10" r="1.2"/><path d="M12 21a2 2 0 0 1 0-4h2a3 3 0 0 0 3-3"/>',
    'clave': '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
    'portal': '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 9h18M8 21h8M12 18v3"/>',
    'cursor': '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15v6M14 18h6"/>',
    'mapaq': '<path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    'exportar': '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 14v6h16v-6"/>',
    'pasos': '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.5"/><circle cx="4.5" cy="12" r="1.5"/><circle cx="4.5" cy="18" r="1.5"/>',
    'ban': '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
})

CSS_AG = '''
.ni{display:flex;align-items:center;gap:10px;padding:0 10px;height:32px;border-radius:9px;font-size:13px;color:#334155;white-space:nowrap}
.ni svg{color:#64748B;flex:0 0 auto}.ni.on{background:#EEF2FF;color:#3730A3;font-weight:600}.ni.on svg{color:#4F46E5}
.ng{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:12px 10px 4px}
.osc .ni{color:#CBD5E1}.osc .ni svg{color:#94A3B8}.osc .ni.on{background:rgba(129,140,248,.16);color:#C7D2FE}.osc .ni.on svg{color:#A5B4FC}.osc .ng{color:#94A3B8}
.junto{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#0369A1;background:#E0F2FE;border-radius:999px;padding:1px 7px;white-space:nowrap}
.osc .junto{background:#14304A;color:#7DD3FC}
.otra{display:inline-flex;align-items:center;font-size:10.5px;font-weight:600;color:#475569;background:#F1F5F9;border-radius:999px;padding:1px 7px;white-space:nowrap}
.osc .otra{background:#1E2638;color:#CBD5E1}
/* página de Ajustes: una tarjeta por grupo, en columnas */
.gcol{column-count:3;column-gap:14px}
.gcard{break-inside:avoid;margin:0 0 14px;background:#fff;border:1px solid #E7EAEE;border-radius:18px;box-shadow:0 10px 30px rgba(15,23,42,.06);padding:14px 12px 8px;display:flex;flex-direction:column}
.gcard .gh{display:flex;gap:10px;align-items:center;padding:0 4px 8px}
.gcard .gh b{font-size:14.5px;display:block}.gcard .gh small{font-size:12px;color:#64748B;display:block}
.it{display:flex;gap:10px;align-items:center;padding:7px 6px;border-radius:10px;min-width:0}
.it .ii{width:30px;height:30px;border-radius:9px;background:#F3F5F7;color:#475569;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.it b{font-size:13.5px;font-weight:600;display:flex;gap:6px;align-items:center}.it small{display:block;font-size:12px;color:#64748B;line-height:1.35}
.it.nv{background:#F0F9FF}.it.nv .ii{background:#E0F2FE;color:#0369A1}
.osc .gcard{background:#121A2B;border-color:#1E2638;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.osc .gcard .gh small,.osc .it small{color:#94A3B8}.osc .it .ii{background:#0F1524;color:#CBD5E1}
.osc .it.nv{background:#10233A}.osc .it.nv .ii{background:#14304A;color:#7DD3FC}
.bq{display:flex;align-items:center;gap:10px;height:44px;padding:0 16px;border-radius:999px;border:1px solid #CBD5E1;background:#fff;font-size:14px;color:#94A3B8;max-width:560px}
.bq.on{border-color:#4F46E5;box-shadow:0 0 0 3px rgba(79,70,229,.14);color:#0F172A}
.osc .bq{background:#0F1524;border-color:#2A3550}.osc .bq.on{border-color:#818CF8;color:#F1F5F9}
mark{background:#FEF08A;color:inherit;border-radius:3px;padding:0 1px}.osc mark{background:#854D0E;color:#FEF9C3}
.rs{display:flex;gap:12px;align-items:center;padding:12px 18px;border-bottom:1px solid #F1F5F9}
.rs.on{background:#F5F7FF;box-shadow:inset 3px 0 0 #4F46E5}
.osc .rs{border-color:#1A2235}.osc .rs.on{background:#18213A;box-shadow:inset 3px 0 0 #818CF8}
.pst{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:600;color:#4338CA;background:#EEF2FF;border-radius:7px;padding:1px 7px;white-space:nowrap}
.osc .pst{background:#1E2440;color:#C7D2FE}
/* chips del catálogo de bancos */
.bco{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 15px;border-radius:999px;border:1px solid #CBD5E1;background:#fff;font-size:13px;font-weight:600;color:#0F172A}
.bco svg{color:#64748B}.bco.oc{border-style:dashed;color:#64748B;font-weight:500}.bco.in{text-decoration:line-through;opacity:.7}
.osc .bco{background:#0F1524;border-color:#2A3550;color:#E2E8F0}.osc .bco.oc{color:#94A3B8}
/* barra indeterminada */
.ind{height:5px;border-radius:99px;background:#E0F2FE;overflow:hidden;position:relative;width:120px}
.ind i{position:absolute;left:20%;width:40%;height:100%;border-radius:99px;background:#0EA5E9}
.osc .ind{background:#14304A}.osc .ind i{background:#38BDF8}
.sk{background:linear-gradient(90deg,#EEF0F5,#F6F7FA,#EEF0F5);border-radius:8px;height:12px}
.osc .sk{background:#1A2235}
.toast{position:absolute;right:28px;bottom:28px;z-index:9;display:flex;gap:10px;align-items:flex-start;background:#fff;border:1px solid #E7EAEE;border-radius:14px;box-shadow:0 16px 36px -8px rgba(16,24,40,.25);padding:12px 14px;width:340px;font-size:13px;line-height:1.45}
.toast .ai{width:24px;height:24px;border-radius:999px;background:#22C55E;color:#fff;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.osc .toast{background:#121828;border-color:#2A3350}
.kq2{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;padding:2px 0}
.kq2 span.t{font-size:12px;color:#64748B}.osc .kq2 span.t{color:#94A3B8}
.vsep{width:1px;align-self:stretch;background:#E2E8F0}.osc .vsep{background:#222A40}
.mnum{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.prox{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#475569;background:#F1F5F9;border-radius:999px;padding:1px 7px;margin-left:4px}
.osc .prox{background:#1E2638;color:#CBD5E1}
.dl{display:grid;grid-template-columns:140px minmax(0,1fr);gap:8px 14px;font-size:13px}
.dl span{color:#64748B}.osc .dl span{color:#94A3B8}
.apag .lr .btn{opacity:.45;pointer-events:none}
.ul{margin:0;padding-left:18px;font-size:13px;line-height:1.7}
'''


def notas(html):
    """Cajas de anotación del tablero; {"notas":"no"} las oculta para las imágenes."""
    return '<div style="display:{{verNotas}}">' + html + '</div>'


EXTRA = "out.verNotas = st.notas === 'no' ? 'none' : 'block';"

# =====================================================================================
# Catálogo nuevo (lo que ve un admin: las secciones de cada empresa se entran desde «Empresas»)
# =====================================================================================
# (ícono, nombre, frase, marca) · marca: 'junto' = entrada nueva que reúne dos o tres; 'otra' = se diseña en otra rama
GRUPOS = [
    ('config-empresa', 'Empresa y fiscal', 'Quién factura y cómo', 'edif', [
        ('edif', 'Empresas', 'Sus 8 secciones y lo que le falta para facturar', '')]),
    ('config-cobro', 'Facturación y cobro', 'Cuándo se factura, cuándo se corta y cómo se cobra', 'fac', [
        ('fac', 'Plantillas de facturación', 'Ciclos, corte, mora y reglas de promesas', ''),
        ('codigo', 'Plantillas de documentos', 'Aviso de cobro, factura, recibo y nota de crédito', ''),
        ('doc', 'Conceptos y adicionales', 'Lo que se cobra aparte de la mensualidad', ''),
        ('calc', 'Reglas de cobro y libro', 'Aprobación de asientos y pausa sin cobro', ''),
        ('banco', 'Bancos', 'Cuentas propias · Bancos de origen', 'junto'),
        ('tarjeta', 'Proveedores de cobro', 'Pasarelas, agentes y débitos', '')]),
    ('config-clientes', 'Clientes y portal', 'Qué se pide de cada cliente y cómo entra a su portal', 'personas', [
        ('cursor', 'Campos personalizados', 'Datos extra de la ficha del cliente', ''),
        ('portal', 'Portal del cliente', 'Contraseña · Nodos en otros servidores', 'junto')]),
    ('config-red', 'Red y equipos', 'Qué ve el cliente cortado y cómo se manejan los equipos', 'red', [
        ('corte', 'Corte, caídas y retiro', 'Suspendidos, fallas generales e historial de IP', ''),
        ('inv', 'Inventario', 'Firma de traslados y lector de facturas', '')]),
    ('config-comunicacion', 'Comunicación e integraciones', 'Avisos al cliente y sistemas conectados', 'not', [
        ('not', 'Avisos', 'Canales y textos de cada aviso', 'otra'),
        ('plug', 'Integraciones', 'Iris, Horus Flow, SmartOLT y el ACS', '')]),
    ('config-usuarios', 'Usuarios y seguridad', 'Quién entra y qué puede hacer', 'escudo', [
        ('user', 'Usuarios', 'Alta, roles con su alcance y empresas', ''),
        ('shield', 'Roles y permisos', 'Qué puede hacer cada rol', ''),
        ('llave', 'Tokens de API', 'Para integraciones y agentes de IA', '')]),
    ('config-apariencia', 'Apariencia y reportes', 'Cómo se ve Argos y cómo cuentan sus reportes', 'paleta', [
        ('paleta', 'Apariencia', 'Color, logo e inicio de sesión', ''),
        ('pastel', 'Ajustes de reportes', 'Cuándo un servicio cuenta como baja', '')]),
    ('config-sistema', 'Sistema', 'Cómo está el servidor y sus copias', 'sis', [
        ('pulso', 'Salud del sistema', 'Servidor, base, colas, RADIUS y respaldos', ''),
        ('archivo', 'Respaldos e importación', 'Respaldos · Importar · Exportar', 'junto'),
        ('term', 'Registro de fallos', 'Errores y avisos recientes', ''),
        ('disco', 'Almacenamiento', 'Disco, archivos, base y Redis', ''),
        ('reloj', 'Tareas programadas', 'Cuándo corrieron las tareas automáticas', '')]),
]


def marca(m):
    if m == 'junto':
        return '<span class="junto">Todo junto</span>'
    if m == 'otra':
        return '<span class="otra">otra rama</span>'
    return ''


def aj_nav(activa, desplazar=0):
    """AjustesNavegacion (isla izquierda dentro de cada ajuste) con el catálogo nuevo."""
    h = ''
    for _id, g, _r, _i, its in GRUPOS:
        h += f'<div class="ng">{g}</div>' + ''.join(T('<span class="ni <<o>>"><i:<<i>>:16><span class="el" style="flex:1"><<t>></span></span>', o='on' if t == activa else '', i=i, t=t) for i, t, _s, _m in its)
    return T('''<aside class="isla" style="width:262px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0;overflow:hidden" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px"><i:bus:15>Buscar un ajuste…</div><div class="sc" style="flex:1"><div style="margin-top:-<<d>>px;padding-bottom:12px"><<h>></div></div></aside>''', h=h, d=desplazar)


def marco_aj(activa, migas, cuerpo, over='', desplazar=0):
    return shell2('aj', migas, T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<n>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px"><<c>></div></div>', n=aj_nav(activa, desplazar), c=cuerpo), over)


def seg_tabs(grp, items, extra=''):
    """Pestañas segmentadas (barra gris, activa blanca) dentro de la tarjeta. items = (id, nombre, ícono, marca)."""
    return '<div class="segb" style="display:inline-flex">' + ''.join(
        T('<button class="ts {{<<g>>.<<k>>.cls}}" onClick="{{<<g>>.<<k>>.ir}}" style="display:{{<<g>>v.<<k>>}}"><i:<<i>>:15><<n>><<m>></button>', g=grp, k=k, i=i, n=n, m=m) for k, n, i, m in items) + '</div>' + extra


# =====================================================================================
# 1 · PÁGINA DE AJUSTES (escritorio)
# =====================================================================================
def tarjeta_grupo(gid, g, r, ico, its):
    filas = ''.join(T('<div class="it <<nv>>"><span class="ii"><i:<<i>>:15></span><div style="min-width:0;flex:1"><b><span class="el"><<t>></span><<m>></b><small class="el"><<s>></small></div></div>',
                      nv='nv' if m == 'junto' else '', i=i, t=t, s=s, m=marca(m)) for i, t, s, m in its)
    return T('<section class="gcard"><div class="gh"><span class="ico nf" style="width:34px;height:34px;border-radius:11px"><i:<<i>>:17></span><div style="min-width:0"><b><<g>></b><small><<r>></small></div></div><<f>></section>', i=ico, g=g, r=r, f=filas)


# Buscador: término → resultados (grupo, entrada, pestaña, campo que coincidió, texto con la marca)
BUSQ = {
    'origen': ('origen', [('banco', 'Bancos', 'Bancos de origen', 'Facturación y cobro', 'Bancos de <mark>origen</mark>', 'pestaña'),
                          ]),
    'contrasena': ('contraseña', [('portal', 'Portal del cliente', 'Contraseña del portal', 'Clientes y portal', '<mark>Contraseña</mark> del portal', 'pestaña'),
                                  ('user', 'Usuarios', None, 'Usuarios y seguridad', '<mark>contraseña</mark>', 'palabra')]),
    'importar': ('importar', [('archivo', 'Respaldos e importación', 'Importar', 'Sistema', '<mark>Importar</mark> desde otro sistema', 'pestaña')]),
}


def resultados(k):
    termino, rs = BUSQ[k]
    filas = ''
    for n, (i, ent, pes, grupo, txt, campo_) in enumerate(rs):
        destino = (T('<span class="pst"><i:sig:11>pestaña «<<p>>»</span>', p=pes) if pes else '')
        filas += T('''<div class="rs <<on>>"><span class="ico nf" style="width:36px;height:36px;border-radius:11px"><i:<<i>>:17></span>
<div style="flex:1;min-width:0"><b style="font-size:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<e>><<d>></b><div class="m2" style="font-size:12.5px"><<g>> · coincide: <<t>></div></div>
<span class="m2" style="font-size:12px;display:<<en>>">Enter abre</span><i:der:16:#94A3B8></div>''', on='on' if n == 0 else '', i=i, e=ent, d=destino, g=grupo, t=txt, en='inline' if n == 0 else 'none')
    nres = len(rs)
    return T('''<section class="isla pan" style="display:{{q.<<k>>.v}};flex-direction:column;max-width:760px">
 <div class="ph2"><b style="font-size:14px;flex:1"><<n>> <<rt>> para «<<q>>»</b><span class="m2">Flechas para moverte · Esc borra</span></div>
 <<f>>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Las palabras de antes siguen llevando al mismo lugar, ahora a su pestaña.</div>
</section>''', k=k, n=nres, rt='resultado' if nres == 1 else 'resultados', q=termino, f=filas)


grid_aj = '<div class="gcol">' + ''.join(tarjeta_grupo(*g) for g in GRUPOS) + '</div>'
pag_aj = T('''<div style="display:flex;align-items:flex-start;gap:10px;flex:0 0 auto">
 <div style="min-width:0;flex:1"><h1 class="h1" style="display:flex;gap:6px;align-items:center">Ajustes</h1><div class="sub">Lo que se ajusta una vez y casi no se toca, por grupo.</div></div><<ay>><<tm>>
</div>
<div style="flex:0 0 auto;display:flex;gap:12px;align-items:center">
 <div class="bq" style="flex:1;display:{{v.pagina.v}}"><i:bus:17>Buscar un ajuste: «correo», «NIT», «respaldo»…</div>
 <div class="bq on" style="flex:1;display:{{v.buscar.v}}"><i:bus:17:#4F46E5><span style="flex:1">{{qTxt}}</span><i:cerrar:15:#94A3B8></div>
</div>
<div class="sc" style="flex:1;min-height:0;display:{{v.pagina.v}};flex-direction:column;padding:2px 2px 0"><<g>></div>
<div style="flex:1;min-height:0;display:{{v.buscar.v}};flex-direction:column"><<r1>><<r2>><<r3>></div>''',
           ay=AY('Ayuda: Ajustes'), tm=TEMA_HINT, g=grid_aj, r1=resultados('origen'), r2=resultados('contrasena'), r3=resultados('importar'))
cuerpo_aj = railaj() + HEADER + T('<main style="position:absolute;left:108px;right:16px;top:70px;bottom:16px;display:flex;flex-direction:column;gap:12px;min-height:0;padding:6px 4px 0"><<c>></main>', c=pag_aj)
nota_aj = notas(nota('Vista', 'v', [('pagina', 'Página'), ('buscar', 'Buscando')], 'left:auto;right:28px;top:auto;bottom:28px;width:300px') +
                nota('Búsqueda', 'q', [('origen', '«origen»'), ('contrasena', '«contraseña»'), ('importar', '«importar»')], 'left:auto;right:28px;top:auto;bottom:150px;width:300px'))
LOG_AJ = EXTRA + " out.qTxt = {origen: 'origen', contrasena: 'contraseña', importar: 'importar'}[st.q || 'origen'];"
tablero('AjustesAgrupados.dc.html', 'Ajustes agrupados · la página de Ajustes con Bancos, Portal del cliente y Respaldos e importación como una sola entrada cada una («Todo junto»), Avisos de la otra rama y el buscador que lleva a la pestaña',
        cuerpo_aj + nota_aj, tlogic({'v': (['pagina', 'buscar'], 'pagina'), 'q': (['origen', 'contrasena', 'importar'], 'origen')}, None, LOG_AJ), css=CSS_AG)

# --- teléfono
m_lista = ''
for _id, g, _r, ico, its in GRUPOS:
    m_lista += T('<div class="mini" style="padding:8px 4px 0;display:flex;gap:6px;align-items:center"><i:<<i>>:13><<g>></div><div class="mcd"><<f>></div>', i=ico, g=g,
                 f=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px;padding:10px 12px"><span class="it" style="padding:0"><span class="ii"><i:<<i>>:15></span></span><div style="flex:1;min-width:0"><b style="font-size:14px;display:flex;gap:6px;align-items:center"><span class="el"><<t>></span><<m>></b><span class="m2 el" style="display:block;font-size:12px"><<s>></span></div><i:der:15:#94A3B8></div>', i=i, t=t, s=s, m=marca(m)) for i, t, s, m in its))
m_busq = T('''<div class="mcd"><<f>></div><div class="m2" style="font-size:12px;padding:2px 4px;display:flex;gap:6px"><i:info:13>Abre directo en la pestaña.</div>''',
           f=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><span class="ico nf" style="width:34px;height:34px;border-radius:10px"><i:<<i>>:16></span><div style="flex:1;min-width:0"><b style="font-size:14px"><<e>></b><div style="margin-top:3px"><span class="pst"><i:sig:11><<p>></span></div><span class="m2" style="font-size:12px"><<g>></span></div><i:der:15:#94A3B8></div>',
                       i=i, e=e, p=p, g=g) for i, e, p, g in [('portal', 'Portal del cliente', 'pestaña «Contraseña del portal»', 'Clientes y portal'), ('user', 'Usuarios', 'coincide: contraseña', 'Usuarios y seguridad')]))
m_aj = T('''<div style="display:{{p.lista.v}};flex-direction:column;gap:8px"><<l>></div><div style="display:{{p.buscar.v}};flex-direction:column;gap:10px"><<b>></div>''', l=m_lista, b=m_busq)
mtop_aj = T('''<div style="flex:0 0 auto"><<t>><div style="padding:0 14px 10px"><div class="bq" style="display:{{p.lista.v}};height:42px;max-width:none"><i:bus:16>Buscar un ajuste…</div><div class="bq on" style="display:{{p.buscar.v}};height:42px;max-width:none"><i:bus:16:#4F46E5><span style="flex:1">contraseña</span><i:cerrar:15:#94A3B8></div></div></div>''',
            t=mtop('Ajustes', '8 grupos · lo que puedes ver', LUNA))
tablero('AjustesAgrupadosMovil.dc.html', 'Ajustes agrupados · teléfono: la lista por grupo con las entradas nuevas y el buscador que abre la pestaña (estado {"p":"lista|buscar"})',
        mfr(mtop_aj, m_aj, '', 'mas'), tlogic({'p': (['lista', 'buscar'], 'lista')}, None, EXTRA), css=CSS_AG, movil=True)

# =====================================================================================
# 2 · BANCOS
# =====================================================================================
CUENTAS = [('Banrural', '3-445-01234-5', 'Monetaria · GTQ', 'Redes del Valle, S. A.', 'Depósitos Banrural', '1.1.02.01', True, True),
           ('Banco Industrial', '000-123456-7', 'Monetaria · GTQ', 'Redes del Valle, S. A.', 'Transferencias BI', '1.1.02.02', True, True),
           ('BAM', '40-1122334-0', 'Ahorro · GTQ', 'Sin titular', 'Remesas BAM', '1.1.02.03', False, True),
           ('G&T Continental', '01-0099887-6', 'Monetaria · USD', 'Redes del Valle, S. A.', 'Cuenta en dólares', '1.1.02.04', False, False)]
CB = 'minmax(0,1.5fr) 124px minmax(0,1.3fr) minmax(0,1.2fr) 118px 100px 32px'
filas_cb = ''.join(T('''<div class="lr" style="grid-template-columns:<<c>>"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="ico nf" style="width:32px;height:32px;border-radius:10px"><i:banco:15></span><b class="el"><<b>></b></div>
<span class="mnum"><<n>></span><div style="min-width:0"><<tt>></div><div style="min-width:0"><span class="el" style="display:block"><<a>></span><span class="mnum m2"><<cc>></span></div><span><<of>></span><span><<ac>></span><<mas>></div>''',
                     c=CB, b=b, n=n, tt=T('<span style="display:block"><<t>></span><span class="m2"><<ti>></span>', t=t, ti=ti), a=a, cc=cc,
                     of=chip('ok', 'ojo', 'Sí') if of else chip('ne', 'ojo2', 'No'), ac=chip('ok', 'check', 'Activa') if ac else chip('ne', 'pausa', 'Inactiva'), mas=MAS) for b, n, t, ti, a, cc, of, ac in CUENTAS)
tab_cuentas = T('''<div style="display:{{t.cuentas.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
  <span class="m2">Empresa</span><span class="sel2" style="display:{{vEmpSel}}"><i:edif:13>Redes del Valle<i:ab:12></span><span class="sel2" style="display:{{vEmpFija}};border-style:dashed"><i:edif:13>Redes del Valle</span>
  <<de>>
  <span style="flex:1"></span>
  <span class="sgm"><span class="on">Todas</span><span>Activas</span><span>Inactivas</span></span>
 </div>
 <div style="padding:0 18px 12px"><<al>></div>
 <div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0">
  <div class="lh" style="grid-template-columns:<<c>>"><span>Banco</span><span>Número</span><span>Tipo y titular</span><span>Alias y cuenta contable</span><span>Se ofrece al cliente</span><span>Estado</span><span></span></div>
  <div class="sc" style="flex:1"><<f>></div>
 </div>
 <<err>><<vac>>
</div>''', de=chip('ne', 'edif', 'De cada empresa'), c=CB, f=filas_cb,
                al=alerta('cy', 'info', 'Aquí depositan los clientes.', 'Argos es la única fuente: el portal, la caja e Iris leen esta lista.'),
                err=T('<div style="display:{{e.error.v}};padding:0 18px 16px"><<a>></div>', a=alerta('er', 'x', 'No se pudieron leer las cuentas bancarias.', 'El servidor no respondió (503). No se muestra ninguna cuenta hasta leerlas.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>')),
                vac=T('<div style="display:{{e.vacio.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:30px"><span class="ico ne" style="width:46px;height:46px;border-radius:14px"><i:banco:20></span><b style="font-size:15px">Redes del Valle aún no tiene cuentas</b><span class="m2" style="max-width:380px;font-size:12.5px">Agrega la primera para que el cliente sepa dónde depositar y la caja pueda registrar depósitos.</span><button class="btn p sm" style="margin-top:4px"><i:mas1:14>Agregar cuenta</button></div>'))

BANCOS = [('Banrural', ''), ('Banco Industrial', ''), ('BAM', ''), ('G&T Continental', ''), ('Bantrab', ''), ('Banco Promerica', ''), ('BAC Credomatic', ''), ('Banco Inmobiliario', 'oc'),
          ('Ficohsa', 'oc'), ('Banco Azteca', ''), ('Vivibanco', 'in'), ('Interbanco', ''), ('Banco de Antigua', ''), ('CHN', '')]
chips_b = ''.join(T('<span class="bco <<c>>" title="<<tt>>"><i:<<i>>:15><<n>></span>', c=c_, n=n, i=('ojo2' if c_ == 'oc' else 'banco'), tt=('Oculto en Redes del Valle' if c_ == 'oc' else ('Fuera de las listas' if c_ == 'in' else n))) for n, c_ in BANCOS)
tab_origen = T('''<div style="display:{{t.origen.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
  <div class="busca" style="flex:1;max-width:420px"><i:bus:15>Buscar banco…</div><<pt>>
 </div>
 <div class="sc" style="flex:1;padding:0 18px 14px;display:flex;flex-direction:column;gap:12px">
  <div class="m2" style="font-size:13px;line-height:1.5">Al cobrar una transferencia o un ACH, el cajero elige de aquí el banco de donde viene el dinero. También lo usan el portal y la conciliación. Los ocultos no salen en <b style="color:#0F172A">Redes del Valle</b> (2).</div>
  <div style="display:{{e.ok.v}};flex-wrap:wrap;gap:8px"><<ch>></div>
  <div style="display:{{e.ok.v}};gap:16px;flex-wrap:wrap" class="m2"><span class="ley"><span class="bco" style="height:22px;padding:0 8px;font-size:11px">Banco</span>visible</span><span class="ley"><span class="bco oc" style="height:22px;padding:0 8px;font-size:11px">Banco</span>oculto en esta empresa</span><span class="ley"><span class="bco in" style="height:22px;padding:0 8px;font-size:11px">Banco</span>fuera de las listas</span><span class="ley"><i:info:13>Clic en un banco: Editar, Ocultar o Mostrar en esta empresa</span></div>
  <<err>><<vac>>
 </div>
</div>''', pt=chip('ne', 'globo', 'Para todas las empresas'), ch=chips_b,
               err=T('<div style="display:{{e.error.v}}"><<a>></div>', a=alerta('er', 'x', 'No se pudo leer el catálogo de bancos.', 'Sin la lista no se puede ocultar ni agregar.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>')),
               vac=T('<div style="display:{{e.vacio.v}};flex-direction:column;align-items:center;gap:8px;padding:30px;text-align:center"><span class="ico ne" style="width:46px;height:46px;border-radius:14px"><i:lista:20></span><b>El catálogo está vacío</b><span class="m2">Agrega los bancos de donde te transfieren tus clientes.</span></div>'))

card_bancos = T('''<div style="display:{{v.emp.v}};flex:0 0 auto"><<vu>></div>
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>><span style="flex:1"></span>
  <button class="btn p sm" style="display:{{t.cuentas.v}}"><i:mas1:14>Agregar cuenta</button><button class="btn p sm" style="display:{{t.origen.v}}"><i:mas1:14>Agregar banco</button></div>
 <<a>><<b>>
 <div class="pf m2" style="font-size:12.5px"><span style="display:{{t.cuentas.v}};gap:6px;align-items:center"><i:info:14>También se abre desde Empresas › Redes del Valle › «Cuentas bancarias», con la empresa ya elegida.</span><span style="display:{{t.origen.v}};gap:6px;align-items:center"><i:info:14>El catálogo es uno para todas las empresas; ocultar un banco solo cambia la empresa elegida.</span></div>
</section>''', seg=seg_tabs('t', [('cuentas', 'Cuentas propias', 'banco', ''), ('origen', 'Bancos de origen', 'lista', '')]), a=tab_cuentas, b=tab_origen,
                vu=alerta('cy', 'edif', 'Vienes de Empresas › Redes del Valle.', 'Estás en sus cuentas propias, con la empresa ya elegida.', '<button class="btn o sm" style="flex:0 0 auto"><i:izq:13>Volver a Empresas</button>'))
cuerpo_b = head('Bancos', 'Las cuentas donde te depositan y los bancos de donde viene el dinero', TEMA_HINT, 'Ayuda: bancos') + card_bancos
nota_b = notas(nota('Pestaña', 't', [('cuentas', 'Cuentas propias'), ('origen', 'Bancos de origen')], 'left:auto;right:28px;top:auto;bottom:28px;width:280px') +
               nota('Estado', 'e', [('ok', 'Con datos'), ('error', 'Error'), ('vacio', 'Vacío')], 'left:auto;right:28px;top:auto;bottom:130px;width:280px') +
               nota('Llegó desde', 'v', [('aj', 'Ajustes'), ('emp', 'Empresas')], 'left:auto;right:28px;top:auto;bottom:232px;width:280px'))
LOG_B = EXTRA + " out.tv = {cuentas: 'inline-flex', origen: 'inline-flex'}; const emp = (st.v || 'aj') === 'emp'; out.vEmpSel = emp ? 'none' : 'inline-flex'; out.vEmpFija = emp ? 'inline-flex' : 'none';"
tablero('Bancos.dc.html', 'Ajustes › Facturación y cobro › Bancos · una entrada con dos pestañas: Cuentas propias (de cada empresa, también desde Empresas) y Bancos de origen (catálogo para todas las empresas), con error y vacío (claro/oscuro)',
        marco_aj('Bancos', ['Ajustes', 'Facturación y cobro', 'Bancos'], cuerpo_b, nota_b),
        tlogic({'t': (['cuentas', 'origen'], 'cuentas'), 'e': (['ok', 'error', 'vacio'], 'ok'), 'v': (['aj', 'emp'], 'aj')}, None, LOG_B), css=CSS_AG)

# --- teléfono
mb_cuentas = T('''<div style="display:{{p.cuentas.v}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:8px;align-items:center"><span class="sel2" style="flex:1"><i:edif:13>Redes del Valle<i:ab:12></span><<de>></div>
 <div class="mcd"><<f>></div>
</div>''', de=chip('ne', 'edif', 'De cada empresa'),
               f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:14px;flex:1"><<b>></b><<ac>></div><span class="mnum m2"><<n>> · <<t>></span><span class="m2" style="font-size:12.5px"><<a>> · se ofrece: <<of>></span></div>',
                           b=b, n=n, t=t, a=a, of='sí' if of else 'no', ac=chip('ok', 'check', 'Activa') if ac else chip('ne', 'pausa', 'Inactiva')) for b, n, t, ti, a, cc, of, ac in CUENTAS))
mb_origen = T('''<div style="display:{{p.origen.v}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:8px;align-items:center"><div class="busca" style="flex:1"><i:bus:15>Buscar banco…</div></div>
 <div><<pt>></div>
 <div style="display:flex;flex-wrap:wrap;gap:8px"><<ch>></div>
 <div class="m2" style="font-size:12.5px">Los ocultos (con borde punteado) no salen al cobrar en Redes del Valle.</div>
</div>''', pt=chip('ne', 'globo', 'Para todas las empresas'), ch=chips_b)
mseg_b = T('<div class="segb" style="display:flex"><button class="ts {{p.cuentas.cls}}" style="flex:1;justify-content:center">Cuentas propias</button><button class="ts {{p.origen.cls}}" style="flex:1;justify-content:center">Bancos de origen</button></div>')
macc_b = T('<div class="cacc" style="display:{{p.cuentas.v}}"><button class="btn p"><i:mas1:15>Agregar cuenta</button></div><div class="cacc" style="display:{{p.origen.v}}"><button class="btn p"><i:mas1:15>Agregar banco</button></div>')
tablero('BancosMovil.dc.html', 'Bancos · teléfono: pestañas Cuentas propias y Bancos de origen, con la acción fija abajo (estado {"p":"cuentas|origen"})',
        mfr(mtop('Bancos', 'Ajustes · Facturación y cobro', LUNA), mseg_b + mb_cuentas + mb_origen, macc_b, 'mas'), tlogic({'p': (['cuentas', 'origen'], 'cuentas')}, None, EXTRA), css=CSS_AG, movil=True)

# =====================================================================================
# 3 · PORTAL DEL CLIENTE
# =====================================================================================
tab_contra = T('''<div style="display:{{tc}};flex-direction:column;flex:1;min-height:0">
 <div class="sc" style="flex:1;padding:14px 20px;display:flex;flex-direction:column;gap:14px;max-width:820px">
  <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="m2">Empresa</span><span class="sel2"><i:edif:13>Redes del Valle<i:ab:12></span><<de>></div>
  <div class="pn" style="flex-direction:row;align-items:center;gap:12px"><span class="ico ok" style="width:38px;height:38px;border-radius:12px"><i:candado:17></span><div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:14px">Contraseña por defecto</b><<cf>></div><div class="m2" style="font-size:12.5px">Desde el 28 nov 2026 · 16:40. Por seguridad nunca se vuelve a mostrar; si la olvidas, escribe una nueva.</div></div></div>
  <div style="font-size:13px;line-height:1.5;color:#334155">Con ella entran al portal, con su número de documento, los clientes que aún no eligieron una contraseña propia.</div>
  <<al>>
  <div class="sx" style="padding-top:14px;display:flex;flex-direction:column;gap:12px">
   <div class="gt">Cambiar la contraseña</div>
   <div class="g2"><<c1>><<c2>></div>
   <div style="display:flex;gap:8px"><button class="btn p"><i:check:15>Cambiar contraseña</button><button class="btn g">Limpiar</button></div>
  </div>
 </div>
</div>''', de=chip('ne', 'edif', 'De cada empresa'), cf=chip('ok', 'candado', 'Configurada'),
               al=alerta('cy', 'escudo', 'El cliente debe cambiarla la primera vez que entre.', 'El portal no le deja ver su cuenta hasta que elija una propia. Cambiar esta no afecta a quien ya tiene la suya ni cierra sesiones.'),
               c1=campo('Contraseña nueva', '~De 8 a 128 caracteres', True, '', '', 'candado'), c2=campo('Confirmar contraseña', '~Escríbela otra vez', True, '', '', 'candado'))
NODOS = [('portal-mixco', '2 sep 2026', 'hoy 10:41', '190.56.12.8', True), ('portal-antigua', '14 oct 2026', 'ayer 22:05', '181.114.3.77', True), ('portal-pruebas', '3 ago 2026', '20 ago 2026 · 09:12', '10.0.4.2', False)]
CN = 'minmax(0,1.4fr) minmax(0,1.2fr) 120px 130px'
filas_n = ''.join(T('''<div class="lr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="mnum" style="font-size:13px;display:block"><<n>></b><span class="m2">Alta <<a>></span></div>
<div style="min-width:0"><span style="display:block"><<u>></span><span class="mnum m2"><<ip>></span></div><span><<e>></span><span style="text-align:right"><<b>></span></div>''',
                    c=CN, n=n, a=a, u=u, ip=ip, e=chip('ok', 'check', 'Activo') if act else chip('ne', 'ban', 'Revocado'),
                    b=('<button class="btn r sm" onClick="{{m.revocar.ir}}">' + T('<i:ban:13>') + 'Revocar</button>' if act else '')) for n, a, u, ip, act in NODOS)
tab_nodos = T('''<div style="display:{{tn}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:14px 20px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><<gl>><span class="m2" style="flex:1;min-width:280px;font-size:12.5px">Portales del cliente instalados en otro sitio (otra oficina o una nube) que hablan con este servidor. Cada uno usa su token; revócalo si el equipo se pierde o deja de usarse.</span></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Nodo</span><span>Último uso</span><span>Estado</span><span></span></div>
 <div class="sc" style="flex:1"><<f>></div>
 <div style="padding:10px 18px;display:flex;justify-content:flex-end;gap:8px" class="m2"><span>Página 1</span><button class="btn o sm" disabled style="opacity:.5"><i:izq:13></button><button class="btn o sm" disabled style="opacity:.5"><i:der:13></button></div>
</div>''', gl=chip('ne', 'globo', 'De todo el sistema'), c=CN, f=filas_n)
solo_txt = T('<div style="display:{{soloTxt}};padding:12px 18px 0" class="m2"><i:info:13> {{soloMsg}}</div>')
card_portal = T('''<section class="isla pan" style="flex:1">
 <div class="ph2" style="display:{{segPm}}"><<seg>><span style="flex:1"></span><button class="btn p sm" style="display:{{tn}}"><i:mas1:14>Agregar nodo</button></div>
 <div class="ph2" style="display:{{segNo}}"><b style="font-size:15px;flex:1">{{soloTit}}</b><button class="btn p sm" style="display:{{tn}}"><i:mas1:14>Agregar nodo</button></div>
 <<s>><<a>><<b>>
 <div class="pf m2" style="font-size:12.5px;flex-wrap:wrap"><i:link:14>Relacionado: <button class="lnk" style="font-size:12.5px">color y logo en Apariencia</button> · <button class="lnk" style="font-size:12.5px">página de corte en Corte, caídas y retiro</button> · <button class="lnk" style="font-size:12.5px">cómo pagar en Empresas</button></div>
</section>''', seg=seg_tabs('t', [('contrasena', 'Contraseña del portal', 'llave', ''), ('nodos', 'Nodos del portal', 'servidor', '')]), s=solo_txt, a=tab_contra, b=tab_nodos)
V_P, L_P = velo('m', ['revocar'])
m_rev = modal('m', 'revocar', 'er', 'ban', '¿Revocar el nodo portal-mixco?',
              res2([('Nodo', 'portal-mixco'), ('Último uso', 'hoy 10:41 · 190.56.12.8'), ('Alta', '2 sep 2026')]) +
              '<div class="m2" style="line-height:1.5;font-size:13px">Ese portal deja de funcionar desde su siguiente petición (responde 401). No se puede deshacer: para volver a conectarlo, crea otro nodo y pon su token en el servidor.</div>',
              '<button class="btn g">Volver</button><span style="flex:1"></span>' + T('<button class="btn rr"><i:ban:15>Revocar nodo</button>'))
cuerpo_p = head('Portal del cliente', 'Con qué contraseña entran los clientes y los portales instalados en otros servidores', TEMA_HINT, 'Ayuda: portal del cliente') + card_portal
nota_p = notas(nota('Pestaña', 't', [('contrasena', 'Contraseña'), ('nodos', 'Nodos')], 'left:auto;right:28px;top:auto;bottom:28px;width:290px') +
               nota('Permisos del usuario', 'pm', [('ambos', 'Los dos'), ('contrasena', 'Solo empresa.ver'), ('nodos', 'Solo nodos_portal')], 'left:auto;right:28px;top:auto;bottom:130px;width:290px') +
               T('<div class="nota" style="left:auto;right:28px;bottom:252px;width:290px"><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.revocar.ir}}">Revocar (nivel 1)</button></div>'))
LOG_P = EXTRA + L_P + (" const pm = st.pm || 'ambos'; let t = st.t || 'contrasena'; if (pm !== 'ambos') { t = pm; }"
                       " out.tc = t === 'contrasena' ? 'flex' : 'none'; out.tn = t === 'nodos' ? 'flex' : 'none';"
                       " out.segPm = pm === 'ambos' ? 'flex' : 'none'; out.segNo = pm === 'ambos' ? 'none' : 'flex'; out.tv = {contrasena: 'inline-flex', nodos: 'inline-flex'};"
                       " out.soloTit = pm === 'nodos' ? 'Nodos del portal' : 'Contraseña del portal'; out.soloTxt = 'none';"
                       " out.soloMsg = pm === 'nodos' ? 'Solo ves los nodos: la contraseña pide «empresa.ver». Sin otra pestaña no hay barra de pestañas.' : 'Solo ves la contraseña: los nodos piden «nodos_portal.administrar». Sin otra pestaña no hay barra de pestañas.';")
tablero('PortalCliente.dc.html', 'Ajustes › Clientes y portal › Portal del cliente · Contraseña del portal (de cada empresa, empresa.ver) y Nodos del portal (de todo el sistema, nodos_portal.administrar); una pestaña sin permiso no aparece; revocar nodo nivel 1 (claro/oscuro)',
        marco_aj('Portal del cliente', ['Ajustes', 'Clientes y portal', 'Portal del cliente'], cuerpo_p, V_P + m_rev + nota_p),
        tlogic({'t': (['contrasena', 'nodos'], 'contrasena'), 'pm': (['ambos', 'contrasena', 'nodos'], 'ambos'), 'm': (['no', 'revocar'], 'no')}, None, LOG_P), css=CSS_AG)

# --- teléfono
mp_c = T('''<div style="display:{{p.contrasena.v}};flex-direction:column;gap:12px">
 <span class="sel2"><i:edif:13>Redes del Valle<i:ab:12></span>
 <div class="pn" style="gap:6px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">Contraseña por defecto</b><<cf>></div><span class="m2" style="font-size:12.5px">Desde el 28 nov 2026. Nunca se vuelve a mostrar.</span></div>
 <<al>><<c1>><<c2>>
</div>''', cf=chip('ok', 'candado', 'Configurada'), al=alerta('cy', 'escudo', 'El cliente la cambia al entrar.', 'No afecta a quien ya tiene la suya.'),
         c1=campo('Contraseña nueva', '~De 8 a 128 caracteres', True, '', '', 'candado'), c2=campo('Confirmar contraseña', '~Escríbela otra vez', True, '', '', 'candado'))
mp_n = T('<div style="display:{{p.nodos.v}};flex-direction:column;gap:10px"><div class="m2" style="font-size:12.5px">Portales en otros servidores, cada uno con su token.</div><div class="mcd"><<f>></div></div>',
         f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b class="mnum" style="font-size:13.5px;flex:1"><<n>></b><<e>></div><span class="m2" style="font-size:12.5px">Último uso: <<u>> · <span class="mnum"><<ip>></span></span><<b>></div>',
                     n=n, u=u, ip=ip, e=chip('ok', 'check', 'Activo') if act else chip('ne', 'ban', 'Revocado'),
                     b=(T('<button class="btn r sm" style="align-self:flex-start"><i:ban:13>Revocar</button>') if act else '')) for n, a, u, ip, act in NODOS))
mseg_p = T('<div class="segb" style="display:flex"><button class="ts {{p.contrasena.cls}}" style="flex:1;justify-content:center">Contraseña</button><button class="ts {{p.nodos.cls}}" style="flex:1;justify-content:center">Nodos</button></div>')
macc_p = T('<div class="cacc" style="display:{{p.contrasena.v}}"><button class="btn p"><i:check:15>Cambiar contraseña</button></div><div class="cacc" style="display:{{p.nodos.v}}"><button class="btn p"><i:mas1:15>Agregar nodo</button></div>')
tablero('PortalClienteMovil.dc.html', 'Portal del cliente · teléfono: Contraseña y Nodos en pestañas, la acción fija abajo (estado {"p":"contrasena|nodos"})',
        mfr(mtop('Portal del cliente', 'Ajustes · Clientes y portal', LUNA), mseg_p + mp_c + mp_n, macc_p, 'mas'), tlogic({'p': (['contrasena', 'nodos'], 'contrasena')}, None, EXTRA), css=CSS_AG, movil=True)

# =====================================================================================
# 4 · RESPALDOS E IMPORTACIÓN
# =====================================================================================
LISTO_V = ('ok', 'check', 'Listo')
RESP = [
    # fecha (Guatemala), tipo, quién, estado, nota bajo el estado, tamaño, sub tamaño, dónde, descargable, borrable
    ('13 dic 2026 · 09:15', 'Manual', 'Ana Castillo', LISTO_V, 'Verificado', '1.84 GB', 'Comprobantes 312 MB', ('ok', 'nube', 'Local y remoto'), True, True),
    ('12 dic 2026 · 21:14', 'Automático', '', LISTO_V, 'Verificado', '1.84 GB', 'Comprobantes 311 MB', ('ok', 'nube', 'Local y remoto'), True, False),
    ('11 dic 2026 · 21:13', 'Automático', '', LISTO_V, 'Copia remota falló; se reintenta sola', '1.83 GB', 'Comprobantes 309 MB', ('wa', 'alerta', 'Solo local'), True, False),
    ('10 dic 2026 · 21:13', 'Automático', '', ('er', 'x', 'Falló'), 'Sin espacio libre en el servidor de respaldos', '—', '', None, False, False),
    ('10 dic 2026 · 16:05', 'Manual', 'Luis Pérez', LISTO_V, 'Verificado', '1.82 GB', 'Comprobantes 308 MB', ('ok', 'nube', 'Local y remoto'), True, True),
    ('9 dic 2026 · 21:13', 'Automático', '', LISTO_V, 'Verificado', '1.82 GB', 'Comprobantes 307 MB', ('ok', 'nube', 'Local y remoto'), True, False),
    ('2 dic 2026 · 21:13', 'Automático', '', LISTO_V, 'Sin cifrar: es de antes de configurar las claves age', '1.79 GB', 'Comprobantes 298 MB', ('cy', 'servidor', 'Local'), False, False),
]
CRP = '104px 100px minmax(0,1fr) 142px 128px 150px'


def fila_resp(r, cls=''):
    f, tipo, quien, est, nota_, tam, tsub, donde, desc_, borr = r
    tipo_h = T('<span style="display:block;font-weight:600"><<t>></span><span class="m2"><<q>></span>', t=tipo, q=(quien if quien else 'Diario'))
    if desc_:
        bdesc = '<button class="btn o sm" onClick="{{m.desc.ir}}">' + T('<i:desc:13>') + 'Descargar</button>'
    elif est[0] == 'er':
        bdesc = '<button class="btn o sm"><i:refresh:13>Respaldar ahora</button>'
    else:
        bdesc = T('<span class="m2" style="font-size:12px;display:inline-flex;gap:5px;align-items:center" title="Solo se descargan respaldos cifrados con age"><i:candado:13>No se descarga</span>')
    fd, fh = f.split(' · ')
    return T('''<div class="lr <<cl>>" style="grid-template-columns:<<c>>" onClick="{{m.det.ir}}"><div style="min-width:0"><b style="display:block;font-size:13px" class="num"><<fd>></b><span class="m2 num"><<fh>></span></div>
<div style="min-width:0"><<tp>></div><div style="min-width:0;display:flex;flex-direction:column;gap:3px;align-items:flex-start"><<e>><span class="m2" style="line-height:1.35"><<n>></span></div>
<div style="min-width:0"><b class="num" style="display:block"><<tm>></b><span class="m2" style="white-space:nowrap"><<ts>></span></div><span><<d>></span><span style="display:flex;gap:4px;justify-content:flex-end;align-items:center"><<bd>><<mas>></span></div>''',
             cl=cls, c=CRP, fd=fd, fh=fh, tp=tipo_h, e=chip(*est), n=nota_, tm=tam, ts=tsub, d=(chip(*donde) if donde else '<span class="m2">—</span>'), bd=bdesc, mas=MAS)


FILA_CURSO = T('''<div class="lr on" style="grid-template-columns:<<c>>"><div><b class="num" style="font-size:13px;display:block">13 dic 2026</b><span class="m2 num">10:42</span></div>
<div><span style="display:block;font-weight:600">Manual</span><span class="m2">Ana Castillo</span></div>
<div style="display:flex;flex-direction:column;gap:5px;align-items:flex-start"><<e>><div class="ind"><i></i></div><span class="m2">Empezó 10:42 · la lista se actualiza sola</span></div>
<span class="m2">—</span><span class="m2">—</span><span></span></div>''', c=CRP, e=chip('cy', 'refresh', 'Respaldando'))
FILA_ESPERA = T('''<div class="lr on" style="grid-template-columns:<<c>>"><div><b class="num" style="font-size:13px;display:block">13 dic 2026</b><span class="m2 num">21:16</span></div>
<div><span style="display:block;font-weight:600">Manual</span><span class="m2">Ana Castillo</span></div>
<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start"><<e>><span class="m2" style="line-height:1.35">El respaldo diario está corriendo: este empieza cuando termine</span></div>
<span class="m2">—</span><span class="m2">—</span><span></span></div>''', c=CRP, e=chip('cy', 'reloj', 'Pedido · en espera'))

filas_r = ''.join(fila_resp(r) for r in RESP)
SERV = T('''<div class="pn" style="flex-direction:row;gap:16px;align-items:stretch;flex-wrap:wrap">
 <div class="kq2"><span class="t">Servicio de respaldos</span><span style="display:{{sOk}}"><<s1>></span><span style="display:{{sNo}}"><<s1n>></span></div><span class="vsep"></span>
 <div class="kq2"><span class="t">Cifrado</span><span><<s2>></span></div><span class="vsep"></span>
 <div class="kq2"><span class="t">Copia fuera del servidor</span><span><<s3>></span></div><span class="vsep"></span>
 <div class="kq2" style="flex:1.6"><span class="t">Se guardan</span><b style="font-size:13.5px">14 días</b><span class="m2">Los 3 automáticos más nuevos nunca se borran. Los manuales no se borran solos.</span></div>
</div>''', s1=chip('ok', 'check', 'Responde'), s1n=chip('er', 'x', 'No responde'), s2=chip('ok', 'candado', 'Cifrado con age'), s3=chip('ok', 'nube', 'Sí, copia remota'))
AUTO = T('''<div class="m2" style="font-size:12.5px;line-height:1.5;display:flex;gap:6px;align-items:flex-start"><i:reloj:14><span><b style="color:#334155">Automático, una vez al día:</b> copia la base y los comprobantes, los cifra, comprueba que el respaldo se lee completo y lo sube a la copia remota. Si el servidor estuvo apagado a esa hora, respalda al volver. Su estado también sale en <button class="lnk" style="font-size:12.5px">Salud del sistema</button>. <<ph>></span></div>''', ph=ped('hora del diario'))

ERR_R = T('<div style="display:{{e.error.v}};flex-direction:column;padding:16px 20px;gap:10px"><<a>></div>',
          a=alerta('er', 'x', 'No se pudo leer la lista de respaldos.', 'El servidor de Argos no respondió (503). No se muestra ningún respaldo ni su estado hasta leerla.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'))
SINS = T('<div style="display:{{e.sinservicio.v}};padding:14px 20px 12px"><<a>></div>',
         a=alerta('er', 'servidor', 'El servicio de respaldos no responde.', 'La lista es la última conocida (leída hoy 10:31) y no se puede pedir un respaldo ahora. El automático sigue su horario si el servicio vuelve.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'))
VAC_R = T('''<div style="display:{{e.vacio.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:30px">
<span class="ico ne" style="width:48px;height:48px;border-radius:14px"><i:archivo:22></span><b style="font-size:15px">Aún no hay respaldos</b>
<span class="m2" style="max-width:420px;font-size:12.5px;line-height:1.5">El automático hace el primero esta noche. Si vas a hacer un cambio grande (importar, unir routers), haz uno ahora.</span>
<button class="btn p sm" style="margin-top:4px"><i:archivo:14>Hacer respaldo ahora</button></div>''')
CARG_R = T('<div style="display:{{e.cargando.v}};flex-direction:column">' + ''.join(
    T('<div class="lr" style="grid-template-columns:<<c>>"><div class="sk" style="width:80%"></div><div class="sk" style="width:60%"></div><div class="sk" style="width:70%"></div><div class="sk" style="width:50%"></div><div class="sk" style="width:70%"></div><div class="sk" style="width:60%;margin-left:auto"></div></div>', c=CRP) for _ in range(6)) + '</div>')

tab_resp = T('''<div style="display:{{t.resp.v}};flex-direction:column;flex:1;min-height:0">
 <div style="display:{{conServ}};flex-direction:column;gap:10px;padding:14px 20px 12px"><<sv>><<au>></div>
 <<sins>>
 <div class="{{clsLista}}" style="display:{{conLista}};flex-direction:column;flex:1;min-height:0">
  <div style="padding:0 20px 10px;display:flex;gap:10px;align-items:center"><span class="sgm"><span class="on">Vigentes</span><span>Borrados</span><span>Expirados</span></span><span class="m2" style="font-size:12px">Vigentes: pedidos, en curso, listos y fallidos</span></div>
  <div class="lh" style="grid-template-columns:<<c>>"><span>Fecha</span><span>Tipo</span><span>Estado</span><span>Tamaño</span><span>Dónde está</span><span></span></div>
  <div class="sc" style="flex:1"><div style="display:{{e.curso.v}}"><<fc>></div><div style="display:{{e.espera.v}}"><<fe>></div><<f>><div style="padding:12px 18px;text-align:center"><button class="btn o sm">Cargar más</button></div></div>
 </div>
 <<car>><<err>><<vac>>
</div>''', sv=SERV, au=AUTO, sins=SINS, c=CRP, fc=FILA_CURSO, fe=FILA_ESPERA, f=filas_r, car=CARG_R, err=ERR_R, vac=VAC_R)

ORIG_I = [('bd', 'Mikrowisp', 'Volcado de la base (.sql)'), ('bd', 'SmartISP', 'Volcado de la base (.sql)'), ('nube', 'WispHub', 'Por su API, con una clave'), ('hoja', 'Otro sistema', 'Excel o CSV con nuestras plantillas')]
CORR = [('#7', '10 dic 2026 · 11:20', 'Gestión Pro (CSV)', 'Importación', ('ok', 'check', 'Terminada'), '1,336 servicios'),
        ('#6', '10 dic 2026 · 10:58', 'Gestión Pro (CSV)', 'Vista previa', ('ok', 'check', 'Terminada'), 'En seco: nada se guardó'),
        ('#5', '2 dic 2026 · 15:40', 'WispHub', 'Importación', ('er', 'x', 'Falló'), 'Nada se guardó · faltan claves PPPoE'),
        ('#4', '2 dic 2026 · 15:02', 'WispHub', 'Vista previa', ('ok', 'check', 'Terminada'), 'En seco: nada se guardó')]
CCO = '36px 150px minmax(0,1fr) 104px 116px minmax(0,1.3fr) 40px'
tab_imp = T('''<div style="display:{{t.imp.v}};flex-direction:column;flex:1;min-height:0">
 <div class="sc" style="flex:1;display:flex;flex-direction:column">
  <div style="padding:16px 20px;display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:16px;align-items:start">
   <div style="display:flex;flex-direction:column;gap:12px">
    <div><b style="font-size:15px">Importar desde otro sistema</b><div class="m2" style="font-size:12.5px">Trae clientes, servicios, planes, facturas y pagos a <b style="color:#0F172A">Redes del Valle</b>. Antes de guardar ves la vista previa; es todo o nada.</div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><<o>></div>
    <div style="display:flex;gap:10px;align-items:center"><button class="btn p"><i:pasos:15>Empezar importación</button><span class="m2" style="font-size:12px">Abre el asistente de 5 pasos de siempre.</span></div>
   </div>
   <div class="pn" style="gap:6px"><div class="mini">Antes de importar</div><div style="font-size:12.5px;line-height:1.45">Agrega tus <b>routers</b> a Argos: así cada clave PPPoE se toma del router y nadie se desconecta. <b>Haz un respaldo</b> en la pestaña Respaldos.</div><button class="lnk" style="align-self:flex-start">Ir a Routers</button><div class="m2" style="font-size:12px;display:flex;gap:6px;padding-top:4px"><i:escudo:13>Argos solo lee el sistema anterior y los routers.</div></div>
  </div>
  <div class="gt sx" style="padding:14px 20px 8px">Corridas anteriores</div>
  <div class="lh" style="grid-template-columns:<<cc>>"><span>#</span><span>Fecha</span><span>Origen</span><span>Qué fue</span><span>Estado</span><span>Resultado</span><span></span></div>
  <<cr>>
 </div>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Una importación en curso sigue en la isla de abajo aunque cambies de pantalla.</div>
</div>''', o=''.join(T('<div class="orig" style="padding:10px 12px;gap:10px"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:15></span><div style="min-width:0"><b style="font-size:13.5px"><<n>></b><small><<d>></small></div></div>', i=i, n=n, d=d) for i, n, d in ORIG_I),
            cc=CCO, cr=''.join(T('<div class="lr" style="grid-template-columns:<<c>>"><span class="m2 num"><<id>></span><span class="num"><<f>></span><span class="el"><<o>></span><span><<q>></span><span><<e>></span><span class="m2"><<r>></span><button class="lnk">Ver</button></div>', c=CCO, id=i, f=f, o=o, q=q, e=chip(*e), r=r) for i, f, o, q, e, r in CORR))

tab_exp = T('''<div style="display:{{t.exp.v}};flex-direction:column;flex:1;min-height:0">
 <div class="sc" style="flex:1;padding:22px 24px;display:flex;flex-direction:column;gap:16px;max-width:860px">
  <div style="display:flex;gap:14px;align-items:flex-start"><span class="ico ne" style="width:46px;height:46px;border-radius:14px"><i:exportar:21></span><div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:16px">Exportar todo para llevártelo</b><<px>><<pd>></div>
   <div class="m2" style="font-size:13px;line-height:1.5;margin-top:2px">Tus datos en archivos que se abren en Excel, una empresa a la vez. Sirve para mudarte a otra instalación, entregar los datos a quien los pida o tener una copia legible fuera de Argos.</div></div></div>
  <div class="sx" style="padding-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:18px">
   <div><div class="gt" style="margin-bottom:6px">Qué traerá</div><ul class="ul"><li>Routers, redes, planes, clientes y servicios</li><li>Facturas, saldos y pagos</li><li>Un archivo por cosa, con un LEEME que explica cada columna</li><li>El mismo formato que «Importar»: se puede volver a importar</li></ul></div>
   <div><div class="gt" style="margin-bottom:6px">Qué no traerá</div><ul class="ul"><li>Contraseñas PPPoE, secretos RADIUS ni credenciales (salen vacías)</li><li>El libro contable completo: ese sale en Reportes y libros legales</li><li>La bitácora</li></ul></div>
  </div>
  <<al>>
  <div style="display:flex;gap:10px;align-items:center"><button class="btn p" disabled style="opacity:.45;cursor:not-allowed"><i:exportar:15>Exportar Redes del Valle</button><span class="m2" style="font-size:12.5px">Se habilita cuando esté lista. No se muestra ningún dato hasta entonces.</span></div>
 </div>
</div>''', px='<span class="prox">Próximamente</span>', pd=ped('exportación portable'),
            al=alerta('cy', 'archivo', 'Mientras tanto, el respaldo guarda todo.', 'Un respaldo completo (pestaña Respaldos) lleva la base entera, pero solo se abre con Argos y con la clave del servidor.'))

btn_resp = T('''<span style="display:{{t.resp.v}};gap:8px;align-items:center">
 <span class="m2" style="font-size:12px;display:{{bTxt}}">{{bMsg}}</span>
 <button class="btn p sm" style="display:{{bOn}}"><i:archivo:14>Hacer respaldo ahora</button>
 <button class="btn p sm" disabled style="display:{{bOff}};opacity:.45;cursor:not-allowed"><i:archivo:14>Hacer respaldo ahora</button>
</span>''')
card_resp = T('''<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>><span style="flex:1"></span><<b>></div>
 <<a>><<i>><<x>>
 <div class="pf m2" style="font-size:12.5px;display:{{t.resp.v}}"><i:escudo:14>Solo el admin ve, pide, descarga y borra respaldos. Cada descarga queda en la bitácora con quién, desde dónde y con qué navegador.</div>
</section>''', seg=seg_tabs('t', [('resp', 'Respaldos', 'archivo', ''), ('imp', 'Importar', 'subir', ''), ('exp', 'Exportar', 'exportar', '<span class="prox">Pronto</span>')]), b=btn_resp, a=tab_resp, i=tab_imp, x=tab_exp)

# detalle (panel lateral)
det_body = T('''<div style="display:flex;gap:8px;flex-wrap:wrap"><<e>><<v>><<d>></div>
<div class="dl">
 <span>Clave</span><b class="mnum" style="word-break:break-all">argosisp-20261213T151502Z-manual</b>
 <span>Fecha del respaldo</span><b>13 dic 2026 · 09:15</b>
 <span>Pedido por</span><b>Ana Castillo · 09:14</b>
 <span>Duró</span><b>09:15 a 09:23 (8 min)</b>
 <span>Archivo</span><span class="mnum" style="color:inherit;word-break:break-all">argosisp-20261213T151502Z-manual.dump.age</span>
 <span>Tamaño</span><b>1.84 GB</b>
 <span>Filas</span><b class="num">4,812,330</b>
 <span>Versión de Argos</span><b>1.39.0 · última migración 1765584000000</b>
</div>
<div class="sx" style="padding-top:12px;display:flex;flex-direction:column;gap:6px"><div class="gt">Comprobantes</div><div class="dl"><span>Archivo</span><span class="mnum" style="color:inherit;word-break:break-all">argosisp-20261213T151502Z-manual.comprobantes.tar.age</span><span>Tamaño</span><b>312 MB · 18,204 archivos</b></div></div>
<div class="sx" style="padding-top:12px;display:flex;flex-direction:column;gap:6px"><div class="gt">Para verificar la descarga</div><div class="pn" style="flex-direction:row;align-items:center;gap:8px"><span class="mnum" style="flex:1;word-break:break-all">SHA-256 3f9a6c0e…b7d41c21e</span><button class="ib" aria-label="Copiar"><i:copiar:15></button></div><button class="lnk" style="align-self:flex-start;font-size:12.5px">Descargar el archivo .sha256</button></div>''',
               e=chip('ok', 'check', 'Listo'), v=chip('ok', 'escudo', 'Verificado'), d=chip('ok', 'nube', 'Local y remoto'))
det = lado('m', 'det', 'archivo', 'nf', 'Respaldo del 13 dic 2026 · 09:15', 'Manual · pedido por Ana Castillo', det_body,
           '<button class="btn r" onClick="{{m.borrar.ir}}">' + T('<i:basura:15>') + 'Borrar</button><span style="flex:1"></span><button class="btn o"><i:desc:15>Comprobantes</button><button class="btn p" onClick="{{m.desc.ir}}">' + T('<i:desc:15>') + 'Descargar respaldo</button>', w=520)
m_desc = modal('m', 'desc', 'nf', 'desc', '¿Descargar el respaldo del 13 dic 2026 · 09:15?',
               res2([('Archivo', 'argosisp-…-manual.dump.age'), ('Tamaño', '1.84 GB'), ('Cifrado', 'Con age'), ('SHA-256', '3f9a6c0e…b7d41c21e')]) +
               '<div class="m2" style="line-height:1.5;font-size:13px">Queda registrado que lo descargaste, desde qué IP y con qué navegador. Se abre con la clave age del servidor y no trae el .env: sin la clave <span class="mnum">AAA_PPP_KEY</span> no se leen contraseñas. Si se corta, la descarga sigue donde quedó.</div>',
               '<button class="btn g">Volver</button><span style="flex:1"></span>' + T('<button class="btn p"><i:desc:15>Descargar 1.84 GB</button>'))
m_borr = modal('m', 'borrar', 'er', 'basura', '¿Borrar el respaldo manual del 13 dic 2026 · 09:15?',
               res2([('Pedido por', 'Ana Castillo'), ('Tamaño', '1.84 GB + 312 MB'), ('Dónde está', 'Local y remoto')]) +
               '<div class="m2" style="line-height:1.5;font-size:13px">Se borra del servidor y de la copia remota. <b style="color:#0F172A">No se puede deshacer.</b> Los automáticos no se borran a mano: los quita la retención.</div>' +
               T('<div><div class="lb">Motivo <<p>></div><div class="in">Ya no hace falta: era antes de importar</div></div>', p=ped('motivo')) +
               T('<div><div class="lb">Escribe <span class="mnum" style="font-weight:700">argosisp-20261213T151502Z-manual</span> para confirmar<span class=req>*</span></div><div class="in mnum" style="font-size:12.5px">argosisp-20261213T151502Z-manual<i:check:15:#15803D></div><div class="ay">Si no coincide, no se borra nada.</div></div>'),
               '<button class="btn g">Volver</button><span style="flex:1"></span>' + T('<button class="btn rr"><i:basura:15>Borrar respaldo</button>'), w=560)
V_R, L_R = velo('m', ['det', 'desc', 'borrar'])
toast = T('<div class="toast" style="display:{{e.curso.v}}" role="status"><span class="ai"><i:check:13></span><div><b>Respaldo pedido</b><div class="m2" style="font-size:12.5px">Aparece listo en la lista al terminar. Puedes seguir trabajando.</div></div></div>')
cuerpo_r = head('Respaldos e importación', 'Copias de la base para no perder nada, y traer datos de otro sistema', TEMA_HINT, 'Ayuda: respaldos e importación') + card_resp
nota_r = notas(nota('Pestaña', 't', [('resp', 'Respaldos'), ('imp', 'Importar'), ('exp', 'Exportar')], 'left:auto;right:28px;top:auto;bottom:28px;width:300px') +
               nota('Estado', 'e', [('ok', 'Con datos'), ('curso', 'Respaldando'), ('espera', 'En espera'), ('vacio', 'Vacío'), ('cargando', 'Cargando'), ('error', 'Error'), ('sinservicio', 'Servicio caído')], 'left:auto;right:28px;top:auto;bottom:130px;width:300px') +
               nota('Ventana', 'm', [('no', 'Ninguna'), ('det', 'Detalle'), ('desc', 'Descargar (1)'), ('borrar', 'Borrar (3)')], 'left:auto;right:28px;top:auto;bottom:268px;width:300px'))
LOG_R = EXTRA + L_R + (" const e = st.e || 'ok'; out.tv = {resp: 'inline-flex', imp: 'inline-flex', exp: 'inline-flex'};"
                       " out.conServ = (e === 'ok' || e === 'curso' || e === 'espera' || e === 'vacio') ? 'flex' : 'none';"
                       " out.conLista = (e === 'ok' || e === 'curso' || e === 'espera' || e === 'sinservicio') ? 'flex' : 'none';"
                       " out.clsLista = e === 'sinservicio' ? 'apag' : ''; out.sOk = e === 'sinservicio' ? 'none' : 'inline'; out.sNo = e === 'sinservicio' ? 'inline' : 'none';"
                       " const off = e === 'curso' || e === 'espera' || e === 'sinservicio' || e === 'error' || e === 'cargando';"
                       " out.bOn = off ? 'none' : 'inline-flex'; out.bOff = off ? 'inline-flex' : 'none';"
                       " out.bTxt = (e === 'curso' || e === 'espera' || e === 'sinservicio') ? 'inline' : 'none';"
                       " out.bMsg = e === 'sinservicio' ? 'El servicio no responde' : 'Ya hay un respaldo manual en curso';")
tablero('Respaldos.dc.html', 'Ajustes › Sistema › Respaldos e importación · Respaldos (lista con estado, tamaño, fecha y quién; hacer ahora, descargar nivel 1, borrar nivel 3, el automático, error, vacío y cargando), Importar (sale de Comunicación) y Exportar (Próximamente) (claro/oscuro)',
        marco_aj('Respaldos e importación', ['Ajustes', 'Sistema', 'Respaldos e importación'], cuerpo_r, V_R + det + m_desc + m_borr + toast + nota_r, desplazar=442),
        tlogic({'t': (['resp', 'imp', 'exp'], 'resp'), 'e': (['ok', 'curso', 'espera', 'vacio', 'cargando', 'error', 'sinservicio'], 'ok'), 'm': (['no', 'det', 'desc', 'borrar'], 'no')}, None, LOG_R), css=CSS_AG)

# --- teléfono
mr_lista = T('''<div style="display:{{p.lista.v}};flex-direction:column;gap:10px">
 <div class="pn" style="gap:8px"><div style="display:flex;gap:8px;flex-wrap:wrap"><<s1>><<s2>><<s3>></div><span class="m2" style="font-size:12px">Automático una vez al día · se guardan 14 días</span></div>
 <div class="mcd"><<f>></div>
</div>''', s1=chip('ok', 'check', 'Responde'), s2=chip('ok', 'candado', 'Cifrado'), s3=chip('ok', 'nube', 'Copia remota'),
             f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b class="num" style="font-size:14px;flex:1"><<fe>></b><<e>></div><span class="m2" style="font-size:12.5px"><<t>><<q>><<tm>></span><span class="m2" style="font-size:12px;line-height:1.35"><<n>></span></div>',
                         fe=r[0].replace(' 2026', ''), e=chip(*r[3]), t=r[1], q=(' · ' + r[2] if r[2] else ''), tm=('' if r[5] == '—' else ' · ' + r[5]), n=r[4]) for r in RESP[:5]))
mr_det = T('''<div style="display:{{p.detalle.v}};flex-direction:column;gap:12px">
 <div style="display:flex;gap:8px;flex-wrap:wrap"><<e>><<v>><<d>></div>
 <div class="mcd" style="padding:12px 14px"><div class="dl" style="grid-template-columns:110px minmax(0,1fr)"><span>Pedido por</span><b>Ana Castillo</b><span>Tamaño</span><b>1.84 GB + 312 MB</b><span>Duró</span><b>8 min</b><span>Versión</span><b>1.39.0</b><span>Clave</span><span class="mnum" style="color:inherit;word-break:break-all">argosisp-20261213T151502Z-manual</span></div></div>
 <div class="pn" style="flex-direction:row;align-items:center;gap:8px"><span class="mnum" style="flex:1;word-break:break-all">SHA-256 3f9a6c0e…b7d41c21e</span><button class="ib" aria-label="Copiar"><i:copiar:15></button></div>
 <button class="btn r" style="align-self:flex-start"><i:basura:14>Borrar respaldo</button>
</div>''', e=chip('ok', 'check', 'Listo'), v=chip('ok', 'escudo', 'Verificado'), d=chip('ok', 'nube', 'Local y remoto'))
mr_borr = T('''<div style="display:{{p.borrar.v}};flex-direction:column;gap:12px">
 <div class="mcd" style="padding:14px;gap:10px">
  <div style="display:flex;gap:10px;align-items:center"><span class="ico er" style="width:36px;height:36px;border-radius:11px"><i:basura:17></span><b style="font-size:15px;flex:1">¿Borrar el respaldo manual del 13 dic?</b></div>
  <div class="m2" style="font-size:13px;line-height:1.5">Se borra del servidor y de la copia remota. No se puede deshacer.</div>
  <div><div class="lb">Escribe la clave para confirmar<span class=req>*</span></div><div class="mnum m2" style="margin-bottom:6px;word-break:break-all">argosisp-20261213T151502Z-manual</div><div class="in mnum" style="font-size:12px">argosisp-20261213T151502Z-man|</div><div class="ay">Falta terminar de escribirla: el botón se habilita al coincidir.</div></div>
 </div>
</div>''')
mr_imp = T('''<div style="display:{{p.imp.v}};flex-direction:column;gap:10px">
 <div class="m2" style="font-size:12.5px">Trae clientes, servicios, facturas y pagos a Redes del Valle. Antes ves la vista previa.</div>
 <<o>>
 <div class="mini" style="padding:6px 4px 0">Corridas anteriores</div>
 <div class="mcd"><<c>></div>
</div>''', o=''.join(T('<div class="orig" style="padding:10px 12px;gap:10px"><span class="ico ne" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:15></span><div style="min-width:0"><b style="font-size:14px"><<n>></b><small><<d>></small></div></div>', i=i, n=n, d=d) for i, n, d in ORIG_I),
           c=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1;font-size:13.5px"><<id>> · <<q>></b><<e>></div><span class="m2" style="font-size:12.5px"><<o>> · <<f>></span></div>', id=i, q=q, e=chip(*e), o=o, f=f.replace(' 2026', '')) for i, f, o, q, e, r in CORR[:3]))
mr_exp = T('''<div style="display:{{p.exp.v}};flex-direction:column;gap:12px">
 <div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:40px;height:40px;border-radius:12px"><i:exportar:19></span><div style="flex:1"><b style="font-size:15px">Exportar todo para llevártelo</b><div style="margin-top:3px"><span class="prox" style="margin:0">Próximamente</span> <<pd>></div></div></div>
 <div class="m2" style="font-size:13px;line-height:1.5">Tus datos en archivos de Excel, una empresa a la vez, en el mismo formato que «Importar». Sin contraseñas ni credenciales.</div>
 <<al>>
</div>''', pd=ped('exportación portable'), al=alerta('cy', 'archivo', 'Mientras tanto, el respaldo guarda todo.', 'Solo se abre con Argos.'))
MSUB_R = {'lista': 'Ajustes · Sistema', 'detalle': 'Respaldo del 13 dic 2026 · 09:15', 'borrar': 'Respaldo del 13 dic 2026 · 09:15', 'imp': 'Ajustes · Sistema', 'exp': 'Ajustes · Sistema'}
mseg_r = T('<div class="segb" style="display:{{segM}}"><button class="ts {{tsR}}" style="flex:1;justify-content:center">Respaldos</button><button class="ts {{p.imp.cls}}" style="flex:1;justify-content:center">Importar</button><button class="ts {{p.exp.cls}}" style="flex:1;justify-content:center">Exportar</button></div>')
macc_r = T('''<div class="cacc" style="display:{{p.lista.v}}"><button class="btn p"><i:archivo:15>Hacer respaldo ahora</button></div>
<div class="cacc" style="display:{{p.detalle.v}}"><button class="btn o"><i:desc:15>Comprobantes</button><button class="btn p"><i:desc:15>Descargar</button></div>
<div class="cacc" style="display:{{p.borrar.v}}"><button class="btn o">Volver</button><button class="btn rr" disabled style="opacity:.5"><i:basura:15>Borrar</button></div>
<div class="cacc" style="display:{{p.imp.v}}"><button class="btn p"><i:pasos:15>Empezar importación</button></div>''')
LOG_MR = EXTRA + (" const p = st.p || 'lista'; out.msub = " + JS(MSUB_R) + "[p]; out.mtit = (p === 'detalle' || p === 'borrar') ? 'Respaldo manual' : 'Respaldos e importación';"
                  " out.segM = (p === 'detalle' || p === 'borrar') ? 'none' : 'flex'; out.tsR = p === 'lista' ? 'on' : '';")
tablero('RespaldosMovil.dc.html', 'Respaldos e importación · teléfono: lista con estado, detalle con descargar, borrar escribiendo la clave (nivel 3), importar y exportar (estado {"p":"lista|detalle|borrar|imp|exp"})',
        mfr(mtop('{{mtit}}', '{{msub}}', LUNA), mseg_r + mr_lista + mr_det + mr_borr + mr_imp + mr_exp, macc_r, 'mas'),
        tlogic({'p': (['lista', 'detalle', 'borrar', 'imp', 'exp'], 'lista')}, None, LOG_MR), css=CSS_AG, movil=True)


# =====================================================================================
# canvas.json: página «Ajustes agrupados: aprobada (13 dic)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    if not any(p_.get('id') == 'ajustes_1213' for p_ in d['pages']):
        d['pages'].append({'id': 'ajustes_1213', 'name': 'Ajustes agrupados: aprobada (13 dic)'})
    escritorio = [b for b in BOARDS if not b[2]]
    moviles = [b for b in BOARDS if b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'ajustes_1213', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    for i, (fn, titulo, _m) in enumerate(moviles):
        d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'ajustes_1213', 'title': titulo, 'w': 390, 'x': 1360, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
