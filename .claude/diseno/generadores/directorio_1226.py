# Directorio de clientes entre varios Argos · PROPUESTA (26 dic 2026, pendiente de aprobar). Nada de esto es regla todavía.
# Pedido del líder (26 dic): las pantallas del directorio de clientes, con la API ya hecha en main (argos-isp#529):
#   apps/api/start/routes/directorio.ts, apps/api/app/core/directorio/README.md y §16 de contratos/iris.md (0.20.0/0.20.1).
#   Plan y pantallas P1–P4: contratos/directorio-de-clientes.md §«Aplicación (panel)». Permisos: apps/api/app/core/permisos.ts.
# Forma de trabajar copiada de tv_config_1218.py (carga su parte común: marco, isla de Ajustes, chips, ventanas, teléfono).
# Sistema visual de auditoria-2026-11-30.md: paleta viva (ícono + texto + color), pestañas segmentadas dentro de la tarjeta,
# un solo nivel de tarjeta, alertas con barra de color, confirmación de 4 niveles e isla dinámica.
#
#   DirServidores        Ajustes › Comunicación e integraciones › Directorio de clientes › Servidores (directorio.conexiones):
#                        encender el directorio, nombre y topes, pegar el enlace para conectar (con sus errores), lista de
#                        servidores con su estado (responde, no responde, sin acceso, versión incompatible, en pausa,
#                        identificador cambiado), «Probar» y «Dar de baja».
#   DirServidoresMovil   lo mismo en el teléfono.
#   DirAlcance           … › Quién puede buscar (directorio.alcance): por rol y por usuario, matriz servidor × empresa × nivel,
#                        «excluir este servidor», nadie busca por defecto, tope que pone cada servidor.
#   DirAlcanceMovil      lo mismo en el teléfono.
#   DirCompartir         … › Este servidor comparte (directorio.exponer): compartir sí/no, código de un solo uso (se ve una vez,
#                        con enlace y vencimiento), empresas, nivel máximo y tope por minuto, directorios conectados y «Revocar».
#   DirCompartirMovil    lo mismo en el teléfono.
#   DirBuscador          Día a día › Directorio (directorio.buscar): buscar al pulsar, resultados por servidor con su estado,
#                        «completa / faltan servidores», vista rápida con Básica y Servicios. Nunca saldos ni documentos.
#   DirBuscadorMovil     lo mismo en el teléfono.
#   DirZonas             Ajustes › Clientes y portal › Zonas (zonas.ver / crear / editar): el campo «Municipio».
#   DirZonasMovil        lo mismo en el teléfono.
#
# Estados (render.js): en todos {"tema":"osc"} oscuro y {"notas":"no"} (oculta anotaciones y preguntas).
#   DirServidores  {"m":"no|conectar|c_codigo|c_noexp|c_incomp|c_nodisp|c_dup|conectado|probado|probado_mal|menu|baja|ajustes|apagar|conflicto"},
#                  {"a":"on|off"}, {"e":"ok|vacio|error|cargando"}, {"pm":"todo|lectura"}.
#   DirServidoresMovil {"p":"lista|detalle|conectar|error_codigo|baja|vacio|error|cargando"}.
#   DirAlcance     {"u":"rol|usuario"}, {"perm":"si|no"}, {"m":"no|cambios|guardado|conflicto"}, {"e":"ok|error|cargando"}, {"pm":"todo|lectura"}.
#   DirAlcanceMovil {"p":"lista|rol|nivel|usuario|guardado"}.
#   DirCompartir   {"x":"on|off|uid"}, {"m":"no|generar|g_e422|codigo|revocar|apagar|revocada"}, {"e":"ok|vacio|error|cargando"}, {"pm":"todo|lectura"}.
#   DirCompartirMovil {"p":"lista|generar|codigo|revocar|apagado|error"}.
#   DirBuscador    {"e":"inicio|completa|parcial|trunc|vacio|vaciop|cargando|limite|sinalcance|error"},
#                  {"v":"no|basica|servicios|tope|fuera|noenc|nodisp|cargando"}, {"k":"no|ctrlk"}.
#   DirBuscadorMovil {"p":"buscar|resultados|parcial|ficha|servicios|fuera|cargando|sinalcance"}.
#   DirZonas       {"m":"no|nueva|editar|e409|guardado"}, {"e":"ok|vacio|error|cargando"}, {"pm":"todo|lectura"}.
#   DirZonasMovil  {"p":"lista|form|vacio|error"}.
# La marca violeta «◆» = API que falta (tabla en decisiones-pm.md, «Directorio de clientes»).
# Uso: python3 directorio_1226.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 directorio_1226.py
import os
import json
import shutil

_GEN0 = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(_GEN0, 'tv_config_1218.py')).read().split(
    '# =====================================================================================\n# 1 · TvNodo')[0])
BOARDS.clear()

ic['server2'] = '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>'
ic['dirx'] = '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'
ic['huella'] = '<path d="M12 11v3a6 6 0 0 1-1.5 4"/><path d="M8 11a4 4 0 0 1 8 0v2"/><path d="M5 12a7 7 0 0 1 14 0"/>'

EMP = 'Redes del Valle'
YO = 'Norte'

CSS_D = CSS_T + '''
.dgh{display:flex;align-items:center;gap:10px;padding:10px 18px;background:#F8FAFC;border-top:1px solid #EEF0F5;border-bottom:1px solid #EEF0F5;font-size:13px;flex:0 0 auto}
.osc .dgh{background:#0F1524;border-color:#1E2638}
.dgh b{font-size:13.5px}
.tagp{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;border-radius:999px;padding:1px 8px;background:#EEF2FF;color:#3730A3}
.osc .tagp{background:rgba(129,140,248,.18);color:#C7D2FE}
.grp1{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;border-radius:6px;padding:1px 7px;background:#ECFEFF;color:#0E7490;border:1px solid #A5F3FC}
.osc .grp1{background:rgba(34,211,238,.10);color:#67E8F9;border-color:rgba(34,211,238,.35)}
.coin{font-size:11.5px;color:#64748B}.osc .coin{color:#94A3B8}
.sgm .dis{opacity:.38;cursor:not-allowed}
.sgm.nv span{min-width:74px;text-align:center}
.mx{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;align-items:center;padding:10px 18px;border-bottom:1px solid #F1F5F9;font-size:13px}
.mx:last-child{border-bottom:0}.osc .mx{border-color:#1A2235}
.mx .her{font-size:11.5px;color:#64748B;display:block;margin-top:2px}.osc .mx .her{color:#94A3B8}
.srow{display:grid;grid-template-columns:40px minmax(0,1.5fr) minmax(0,1.5fr) minmax(0,1.2fr) 118px;gap:14px;align-items:center;padding:12px 18px;border-bottom:1px solid #F1F5F9;font-size:13px}
.srow>*{min-width:0}.osc .srow{border-color:#1A2235}
.srow.on{background:#F5F7FF}.osc .srow.on{background:rgba(129,140,248,.08)}
.motv{font-size:12px;color:#475569;line-height:1.45;margin-top:4px;display:block}.osc .motv{color:#CBD5E1}
.qbar{display:flex;gap:10px;align-items:center;padding:0 18px 12px;flex:0 0 auto}
.qin{flex:1;display:flex;align-items:center;gap:10px;height:46px;border:1.5px solid #4F46E5;border-radius:14px;padding:0 14px;font-size:15px;background:#fff;box-shadow:0 0 0 4px rgba(79,70,229,.10)}
.osc .qin{background:#0F1524;border-color:#818CF8;color:#E2E8F0;box-shadow:0 0 0 4px rgba(129,140,248,.14)}
.rr2{display:grid;grid-template-columns:minmax(0,1.9fr) 116px minmax(0,1.1fr) minmax(0,1.1fr) 16px;gap:14px;align-items:center;padding:11px 18px;border-bottom:1px solid #F1F5F9;font-size:13px;cursor:pointer}
.rr2>*{min-width:0}.osc .rr2{border-color:#1A2235}
.rr2.on{background:#F5F7FF;box-shadow:inset 3px 0 0 #4F46E5}.osc .rr2.on{background:rgba(129,140,248,.08);box-shadow:inset 3px 0 0 #818CF8}
.vq{width:400px;flex:0 0 auto;border-left:1px solid #EEF0F5;display:flex;flex-direction:column;min-height:0}
.osc .vq{border-color:#1E2638}
.cmdk{position:absolute;left:50%;top:110px;transform:translateX(-50%);width:600px;z-index:9;border-radius:20px;background:#fff;border:1px solid #E2E8F0;box-shadow:0 30px 60px -20px rgba(16,24,40,.45);overflow:hidden}
.osc .cmdk{background:#121828;border-color:#2A3550}
.cmdk .ci2{display:flex;gap:10px;align-items:center;padding:11px 16px;font-size:13.5px}
.cmdk .ci2.on{background:#EEF2FF}.osc .cmdk .ci2.on{background:rgba(129,140,248,.14)}
.codg{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:14px;background:#0F172A;color:#F8FAFC}
.codg .mono{color:#A5F3FC;font-size:13.5px;word-break:break-all;line-height:1.5}
.pasos{display:flex;flex-direction:column;gap:12px}
.pasos div{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.5}
.pasos i.n{flex:0 0 auto;width:24px;height:24px;border-radius:999px;background:#EEF2FF;color:#3730A3;font-style:normal;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center}
.osc .pasos i.n{background:rgba(129,140,248,.18);color:#C7D2FE}
.ckl{display:flex;gap:10px;align-items:center;padding:9px 12px;border-bottom:1px solid #F1F5F9;font-size:13px}
.ckl:last-child{border-bottom:0}.osc .ckl{border-color:#1A2235}
.ckl .ck{width:20px;height:20px;border-radius:6px;border:2px solid #CBD5E1;display:flex;align-items:center;justify-content:center;color:#fff;box-sizing:border-box;flex:0 0 auto}
.ckl .ck.on{background:#4F46E5;border-color:#4F46E5}.osc .ckl .ck{border-color:#475569}.osc .ckl .ck.on{background:#818CF8;border-color:#818CF8;color:#0B0F1A}
.lsel{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;font-size:13px;cursor:pointer}
.lsel.on{background:#EEF2FF}.osc .lsel.on{background:rgba(129,140,248,.14)}
.lsel small{display:block;font-size:11.5px;color:#64748B;margin-top:1px}.osc .lsel small{color:#94A3B8}
'''


def tab_d(fn, titulo, cuerpo, lg, movil=False):
    os.chdir(SALIDA)
    tablero(fn, titulo, cuerpo, lg, css=CSS_D, movil=movil)


# Ajustes de hoy (configuracionSecciones.ts) con las dos entradas nuevas: «Zonas» y «Directorio de clientes»
GRUPOS = [
    ('Empresa y fiscal', [('edif', 'Empresas')]),
    ('Facturación y cobro', [('fac', 'Plantillas de facturación'), ('doc', 'Conceptos y adicionales'), ('caja', 'Cajas y efectivo'),
                             ('banco', 'Bancos'), ('tarjeta', 'Proveedores de cobro')]),
    ('Clientes y portal', [('cli', 'Campos personalizados'), ('zona', 'Zonas'), ('personas', 'Portal del cliente')]),
    ('Red y equipos', [('corte', 'Corte, caídas y retiro'), ('inv', 'Inventario')]),
    ('Comunicación e integraciones', [('not', 'Avisos'), ('plug', 'Integraciones'), ('dirx', 'Directorio de clientes')]),
    ('Usuarios y seguridad', [('user', 'Usuarios'), ('shield', 'Roles y permisos'), ('llave', 'Tokens de API')]),
]


def marco_d(activa, migas, cuerpo, over=''):
    return shell2('aj', migas, T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<n>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px"><<c>></div></div>',
                                 n=aj_nav(activa), c=cuerpo), over)


def tabs_dir(on):
    items = [('srv', 'Servidores', 'server2'), ('alc', 'Quién puede buscar', 'personas'), ('exp', 'Este servidor comparte', 'envio')]
    return '<div class="segb" style="display:inline-flex">' + ''.join(
        T('<button class="ts <<o>>"><i:<<i>>:15><<n>></button>', o='on' if k == on else '', i=i, n=n) for k, n, i in items) + '</div>'


def card_dir(on, cuerpo, lec):
    return T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:17px">Directorio de clientes</b><div class="m2">Busca a un cliente en todos tus servidores Argos a la vez, sin copiar datos entre ellos</div></div><<ay>></div>
 <div style="padding:2px 18px 12px;flex:0 0 auto"><<tb>></div>
 <<lec>>
 <<c>>
</section>''', ay=AYUDA_B, tb=tabs_dir(on), c=cuerpo, lec=lectura(lec))


def isla(var, html):
    return T('<div style="display:{{<<v>>}}"><<i>></div>', v=var, i=idn(T(html), ISLA_ST))


NIV = {'resultado': 'Resultado', 'basica': 'Básica', 'servicios': 'Servicios', 'ninguno': 'Ninguno'}
NIV_X = {'resultado': 've nombre, zona, estado y cuántos servicios', 'basica': 've además teléfono, correo y dirección',
         'servicios': 've además sus servicios con plan y estado'}

# estados de un servidor (§16.4 y §16.9): ícono + texto + color
EST = {
    'ok': ('ok', 'check', 'Responde'),
    'sin_respuesta': ('wa', 'reloj', 'No responde'),
    'sin_acceso': ('er', 'candado', 'Sin acceso'),
    'incompatible': ('wa', 'alerta', 'Versión incompatible'),
    'en_pausa': ('ne', 'pausa', 'En pausa'),
    'uid': ('er', 'huella', 'Identificador cambiado'),
    'nunca': ('ne', 'info', 'Sin probar'),
}
# estado general del cliente: colores fijos del servicio
EG = {'activo': ('ok', 'check', 'Activo'), 'limitado': ('wa', 'gauge', 'Limitado'), 'suspendido': ('er', 'corte', 'Suspendido'),
      'retirado': ('ne', 'baja', 'Retirado'), 'pendiente': ('cy', 'reloj', 'Por instalar'), 'sin': ('ne', 'info', 'Sin servicios')}

# =====================================================================================
# 1 · DirServidores · … › Directorio de clientes › Servidores (directorio.conexiones)
# =====================================================================================
SRV = [
    # clave, nombre, url, estado, motivo, empresas, nivel, version, propio
    ('nor', 'Norte', 'donde estás ahora', 'ok', 'Es donde estás. Sus clientes se buscan sin salir de aquí.', ['Redes del Valle', 'Fibra Norte'], 'servicios', 'Argos 1.49.1 · directorio 1.1.0', True),
    ('sur', 'Sur', 'https://sur.redesdelvalle.gt', 'ok', 'Respondió hace 2 min.', ['Internet Sur', 'Demo Sur'], 'servicios', 'Argos 1.49.1 · directorio 1.1.0', False),
    ('ori', 'Oriente', 'https://oriente.redesdelvalle.gt', 'sin_respuesta', 'Tardó más de 2 segundos en la última búsqueda (hoy 10:41). Sigue conectado.', ['Oriente Fibra'], 'basica', 'Argos 1.48.0 · directorio 1.0.0', False),
    ('alt', 'Altiplano', 'https://altiplano.redesdelvalle.gt', 'en_pausa', 'No respondió 3 veces seguidas. Se salta 30 segundos y vuelve a probar solo.', ['Altiplano Net'], 'servicios', 'Argos 1.49.1 · directorio 1.1.0', False),
    ('cos', 'Costa', 'https://costa.redesdelvalle.gt', 'sin_acceso', 'Costa revocó la conexión el 22 dic. Pide allá un enlace nuevo y conéctalo otra vez.', ['Costa Sur'], 'resultado', 'Argos 1.49.0 · directorio 1.1.0', False),
    ('pet', 'Petén', 'https://peten.redesdelvalle.gt', 'incompatible', 'Habla la versión 2.0 del directorio y este servidor la 1.1. Actualiza el que esté atrás.', ['Petén Wifi'], 'basica', 'Argos 2.0.0 · directorio 2.0.0', False),
    ('occ', 'Occidente', 'https://occidente.redesdelvalle.gt', 'uid', 'Respondió otra máquina con otro identificador. No se muestra ningún dato hasta conectar con un enlace nuevo.', ['Occidente Net'], 'servicios', 'Argos 1.49.1 · directorio 1.1.0', False),
]


def fila_srv(r, sel=False):
    k, n, url, est, mot, emps, niv, ver, propio = r
    acc = ('<span class="m2" style="justify-self:end;font-size:12px">—</span>' if propio else
           T('<div style="display:flex;gap:6px;justify-self:end"><button class="btn o sm" style="display:{{pmB}}"><i:refresh:13>Probar</button><button class="ib" aria-label="Más acciones" title="Más acciones" style="display:{{pmB}}"><i:puntos:16></button></div>'))
    return T('''<div class="srow <<o>>"><span class="ico <<ic>>" style="width:40px;height:40px;border-radius:12px"><i:server2:18></span>
 <div><div style="display:flex;gap:6px;align-items:center"><b class="el"><<n>></b><<tp>></div><span class="sub2 el mono" style="font-size:11.5px"><<u>></span></div>
 <div><<ch>><span class="motv"><<m>></span></div>
 <div><span class="el" style="display:block;font-size:12.5px"><<em>></span><span class="sub2">Hasta <b><<nv>></b> · <<v>></span></div>
 <<a>></div>''', o='on' if sel else '', ic=('nf' if propio else 'ne'), n=n, tp=('<span class="tagp">Este servidor</span>' if propio else ''), u=url, ch=chip(*EST[est]), m=mot,
             em=' · '.join(emps), nv=NIV[niv], v=ver, a=acc)


FILAS_SRV = ''.join(fila_srv(r, sel=(r[0] == 'occ')) for r in SRV)

FRANJA_S = T('''<div class="franja" style="border-top:1px solid #EEF0F5">
 <span class="ico nf" style="width:44px;height:44px;border-radius:14px"><i:dirx:20></span>
 <div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:16px">Directorio {{aT}}</b><span class="b {{aC}}">{{aI}}{{aL}}</span></div>
  <div class="m2" style="margin-top:3px">{{aX}}</div></div>
 <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px;font-size:12px" class="m2"><span>Este servidor se llama <b style="color:inherit">Norte</b></span><span>Topes por persona: 30 búsquedas por minuto · 300 por día</span></div>
 <button class="btn o sm" style="display:{{pmB}}"><i:editar:13>Ajustes</button>
 <span class="tg {{aTg}}" role="switch" aria-label="Directorio encendido" style="{{pmTg}}"><i></i></span>
</div>''')

LISTA_S = T('''<div style="display:flex;flex-direction:column;flex:1;min-height:0">
 <div class="tbs" style="padding-top:12px"><b style="font-size:14px">Servidores conectados</b><span class="m2">· 7 (este incluido)</span><span style="flex:1"></span>
  <button class="btn p" style="display:{{pmB}}"><i:link:15>Conectar un servidor</button></div>
 <div style="display:{{apagadoV}};padding:0 18px 10px"><<ap>></div>
 <<lst>>
</div>''', ap=alerta('wa', 'pausa', 'El directorio está apagado.', 'Nadie puede buscar en otros servidores, tampoco desde Iris. Las conexiones y el alcance se guardan y vuelven al encenderlo.'),
            lst=bloque_lista('40px minmax(0,1.5fr) minmax(0,1.5fr) minmax(0,1.2fr) 118px', ['', 'Servidor', 'Estado', 'Qué comparte contigo', ''],
                             FILAS_SRV.replace('class="srow', 'class="srow'),
                             vacio('server2', 'Todavía no hay otros servidores', 'Pide en el otro servidor un código de conexión (Ajustes › Directorio de clientes › Este servidor comparte) y pega aquí el enlace.',
                                   '<button class="btn p"><i:link:15>Conectar un servidor</button>'),
                             'No se pudieron leer los servidores del directorio.', 'No se muestra ningún estado hasta leerlos.', 6))

# menú ⋯ de la fila y ventanas
MENU_S = menu_fila('menu', 'position:absolute;right:52px;top:540px;width:260px;z-index:7',
                   [('', 'refresh', 'Probar ahora', 'Pide su versión y limpia «sin acceso» si vuelve'), ('', 'copiar2', 'Copiar dirección', 'https://occidente…'), '-',
                    ('rj', 'baja', 'Dar de baja', 'El otro servidor revoca la credencial')])

CON_ERR = {
    'c_codigo': ('El enlace ya no sirve.', 'Dura 15 minutos y sirve una sola vez. Pide uno nuevo en el otro servidor.'),
    'c_noexp': ('Ese servidor no está compartiendo.', 'Allá hay que encender «Este servidor comparte sus clientes» y generar el código otra vez.'),
    'c_incomp': ('Ese servidor habla otra versión del directorio.', 'Actualiza primero los servidores que comparten y después este (el que está conectado a Iris).'),
    'c_nodisp': ('Ese servidor no respondió.', 'Revisa la dirección del enlace o vuelve a intentar en un momento. El código no se gastó.'),
    'c_dup': ('Ese servidor ya está conectado.', 'Sur ya aparece en la lista con el mismo identificador. Si es otra máquina con la misma base, pide al técnico que confirme cuál es la buena.'),
}


def modal_conectar(k=None):
    err = ''
    if k:
        t, x = CON_ERR[k]
        err = alerta('er', 'x', t, x)
    cuerpo = (err + campo2('Enlace de conexión', 'https://sur.redesdelvalle.gt/conectar#dk_9Xc4LrT8pWz1Hn6Bd3K…', True,
                           'Lo genera el otro servidor en «Este servidor comparte». Empieza con https:// y lleva /conectar#.', 'link', err=('' if not k else ''), cls='mono')
              + campo2('Cómo se llama aquí (opcional)', '~Si lo dejas vacío, usa el nombre que tiene allá', False)
              + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:shield:15><span style="font-size:12.5px;line-height:1.5">Al conectar, el otro servidor decide <b>qué empresas</b> y <b>hasta qué nivel</b> te deja ver. Nunca saldos ni documentos.</span></div>'))
    return modal('m', k or 'conectar', 'nf', 'link', 'Conectar un servidor', cuerpo,
                 '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:link:15>Conectar</button>', 560)


M_CON = modal_conectar() + ''.join(modal_conectar(k) for k in CON_ERR)
M_BAJA = modal('m', 'baja', 'er', 'baja', '¿Dar de baja Occidente?',
               res2([('Empresas', 'Occidente Net'), ('Quién busca ahí', '4 personas (2 roles)'), ('Para volver', 'un enlace nuevo')])
               + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Occidente deja de aparecer en el buscador. Si lo vuelves a conectar y es el mismo servidor, <b>el alcance de cada persona regresa solo</b>.</span></div>'),
               '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Dar de baja</button>', 540)
M_APAG = modal('m', 'apagar', 'wa', 'pausa', '¿Apagar el directorio?',
               res2([('Servidores', '6 conectados'), ('Personas que buscan', '11'), ('Iris', 'deja de ver el buscador')])
               + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Nadie podrá buscar en otros servidores. Las conexiones y el alcance se guardan y vuelven al encender.</span></div>'),
               '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Apagar</button>', 520)
P_AJ = lado('m', 'ajustes', 'editar', 'nf', 'Ajustes del directorio', 'versión 4',
            campo2('Nombre de este servidor', 'Norte', True, 'Así lo ven los otros servidores y las personas en el buscador.')
            + '<div class="sec" style="border-top:0;padding-top:4px"><b style="font-size:13.5px">Topes por persona</b><span class="m2" style="font-size:12.5px">Para que el directorio no sirva para sacar la cartera completa.</span></div>'
            + T('<div class="g2"><<a>><<b>></div>', a=campo2('Búsquedas por minuto', '30', True), b=campo2('Búsquedas por día', '300', True))
            + T('<div class="g2"><<a>><<b>></div>', a=campo2('Fichas abiertas por minuto', '60', True), b=campo2('Búsquedas de Iris por minuto', '300', True, 'Entre todos sus operadores.'))
            + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Cada búsqueda trae como mucho 20 clientes por servidor y no tiene «ver más».</span></div>'),
            '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button>', 500)
v_s, lv_s = velo('m', ['conectar', 'c_codigo', 'c_noexp', 'c_incomp', 'c_nodisp', 'c_dup', 'baja', 'apagar', 'ajustes'])
ISLAS_S = (isla('m.conectado.v', '<span class="ok"><i:check:16></span><span>Conectado: <b>Sur</b> · Internet Sur y Demo Sur · hasta Servicios</span><span class="bt o">Quién puede buscar</span>')
           + isla('m.probado.v', '<span class="ok"><i:check:16></span><span>Occidente respondió · Argos 1.49.1 · directorio 1.1.0</span>')
           + isla('m.probado_mal.v', '<span class="er"><i:huella:16></span><span>Occidente sigue con otro identificador. «Probar» no lo arregla: hace falta un enlace nuevo.</span>')
           + isla('m.conflicto.v', '<span class="er"><i:alerta:16></span><span>No se guardó: otra persona cambió los ajustes hace un momento.</span><span class="bt p"><i:refresh:14>Volver a cargar</span>'))

PREG_S = [
    ('Dónde va el directorio en el menú', 'Hoy no hay un lugar: es nuevo.',
     'una sola entrada «Directorio de clientes» en Ajustes › Comunicación e integraciones, con tres pestañas (cada una con su permiso, como «Portal del cliente»). El buscador va aparte, en Día a día.'),
    ('Servidor con «Identificador cambiado»', 'Puede ser una copia de la base en otra máquina. «Probar» no lo limpia (lo dice el contrato).',
     'en rojo, con el texto «hace falta un enlace nuevo» y sin «Reintentar», para que nadie crea que se arregla solo.'),
    ('Dar de baja', 'Se puede volver a conectar con otro enlace y el alcance regresa.',
     'confirmar con resumen y botón rojo (nivel 1), sin motivo: la API no lo pide y no borra nada.'),
    ('Avisar cuando un servidor queda «Sin acceso»', 'El contrato dice «se avisa al admin», pero hoy no hay aviso en la campana.',
     'un aviso en la campana para quien tiene directorio.conexiones (◆), además del estado en la lista.'),
]
NOTA_S = notas(pila([('Ventanas e islas', 'm', [('no', 'Pantalla'), ('conectar', 'Conectar'), ('c_codigo', 'Enlace vencido'), ('c_noexp', 'No comparte'), ('c_incomp', 'Otra versión'),
                                                 ('c_nodisp', 'No respondió'), ('c_dup', 'Ya conectado'), ('conectado', 'Conectado (isla)'), ('probado', 'Probado'), ('probado_mal', 'Probado: sigue mal'),
                                                 ('menu', 'Menú ⋯'), ('baja', 'Dar de baja'), ('ajustes', 'Ajustes'), ('apagar', 'Apagar'), ('conflicto', '409')]),
                     ('Directorio', 'a', [('on', 'Encendido'), ('off', 'Apagado')]), ('Datos', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 330)
               + preguntas(PREG_S, 'left:130px;top:150px;width:470px;max-height:600px;overflow:auto')
               + T('<div class="npm" style="left:auto;right:28px;top:112px;width:330px"><b><i:info:14> Estados de un servidor</b><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"><<c>></div><div style="margin-top:8px">Cada estado lleva ícono, texto y color, y debajo dice qué pasó y qué hacer.</div></div>',
                   c=''.join(chip(*EST[k]) for k in ['ok', 'sin_respuesta', 'sin_acceso', 'incompatible', 'en_pausa', 'uid', 'nunca'])))

LOG_S = (EXTRA_T + lv_s + " const a = st.a || 'on'; const on = a === 'on'; const lec = (st.pm || 'todo') === 'lectura';"
         " out.aT = on ? 'encendido' : 'apagado'; out.aC = on ? 'ok' : 'ne'; out.aL = on ? 'Iris ve el buscador' : 'Nadie busca'; out.aI = " + JS(T('<i:check:13>')) + ";"
         " out.aX = on ? 'Las personas con permiso buscan en los servidores de abajo, desde este panel y desde Iris.' : 'Enciéndelo para que las personas con permiso puedan buscar en otros servidores.';"
         " out.aTg = on ? 'on' : ''; out.pmTg = lec ? 'opacity:.5' : ''; out.apagadoV = on ? 'none' : 'block';")
tab_d('DirServidores.dc.html', 'Ajustes › Directorio de clientes › Servidores: encender el directorio, nombre y topes, conectar un servidor pegando su enlace (con sus errores), la lista con el estado de cada servidor (responde, no responde, sin acceso, versión incompatible, en pausa, identificador cambiado), «Probar» y «Dar de baja»',
      marco_d('Directorio de clientes', ['Ajustes', 'Comunicación e integraciones', 'Directorio de clientes', 'Servidores'],
              card_dir('srv', FRANJA_S + LISTA_S, 'Conectar, probar y dar de baja servidores necesita el permiso «directorio.conexiones».'),
              v_s + M_CON + M_BAJA + M_APAG + P_AJ + MENU_S + ISLAS_S + NOTA_S),
      tlogic({'m': (['no', 'conectar', 'c_codigo', 'c_noexp', 'c_incomp', 'c_nodisp', 'c_dup', 'conectado', 'probado', 'probado_mal', 'menu', 'baja', 'ajustes', 'apagar', 'conflicto'], 'no'),
              'a': (['on', 'off'], 'on'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_S))

# --- teléfono
MS = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{p.lista.v}};flex-direction:column;gap:12px">
  <div class="segb" style="display:flex;overflow:auto"><button class="ts on">Servidores</button><button class="ts">Quién busca</button><button class="ts">Comparte</button></div>
  <div class="mcd"><div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1"><b>Directorio encendido</b><span class="sub2">Iris ve el buscador</span></div><span class="tg on" role="switch" aria-label="Directorio encendido"><i></i></span></div></div>
  <div class="mcd"><<fl>></div>
 </div>
 <div style="display:{{p.detalle.v}};flex-direction:column;gap:12px">
  <div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:40px;height:40px;border-radius:12px"><i:server2:18></span><div style="flex:1;min-width:0"><b>Occidente</b><span class="sub2 mono el">https://occidente.redesdelvalle.gt</span></div></div>
  <<al>>
  <div class="mcd"><div class="ml"><span class="m2">Empresas</span><b>Occidente Net</b></div><div class="ml"><span class="m2">Te deja ver hasta</span><b>Servicios</b></div><div class="ml"><span class="m2">Versión</span><b>Argos 1.49.1 · directorio 1.1.0</b></div><div class="ml"><span class="m2">Conectado</span><b>3 dic · Ana Cruz</b></div></div>
 </div>
 <div style="display:{{mCon}};flex-direction:column;gap:12px"><div style="display:{{p.error_codigo.v}}"><<ec>></div><<c1>><<c2>><div class="pn" style="font-size:12.5px;line-height:1.5">El otro servidor decide qué empresas y hasta qué nivel te deja ver.</div></div>
 <div style="display:{{p.baja.v}};flex-direction:column;gap:12px"><<rb>><div class="pn" style="font-size:12.5px;line-height:1.5">Si lo vuelves a conectar y es el mismo servidor, el alcance de cada persona regresa solo.</div></div>
 <div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
 <div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>
</div>''',
       fl=''.join(T('<div class="ml" style="gap:5px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<n>></b><<tp>><<c>></div><span class="m2" style="font-size:12px;line-height:1.4"><<m>></span></div>',
                    n=r[1], tp=('<span class="tagp">Este</span>' if r[8] else ''), c=chip(*EST[r[3]]), m=r[4]) for r in SRV),
       al=alerta('er', 'huella', 'Identificador cambiado.', 'Respondió otra máquina. No se muestra ningún dato hasta conectar con un enlace nuevo.'),
       ec=alerta('er', 'x', 'El enlace ya no sirve.', 'Dura 15 minutos y sirve una sola vez. Pide uno nuevo.'),
       c1=campo2('Enlace de conexión', 'https://sur.redesdelvalle.gt/conectar#dk_9Xc…', True, 'Lo genera el otro servidor.', 'link', cls='mono'),
       c2=campo2('Cómo se llama aquí (opcional)', '~El de allá', False),
       rb=res2([('Servidor', 'Occidente'), ('Quién busca ahí', '4 personas'), ('Para volver', 'un enlace nuevo')]),
       v=vacio('server2', 'Todavía no hay otros servidores', 'Pide en el otro servidor un código de conexión y pega aquí el enlace.'),
       er=m_err('No se pudieron leer los servidores.', 'No se muestra ningún estado hasta leerlos.'), sk=m_sk(5))
MS_ACC = T('''<div class="cacc" style="display:{{mAccL}}"><button class="btn p"><i:link:15>Conectar un servidor</button></div>
<div class="cacc" style="display:{{p.detalle.v}}"><button class="btn o"><i:baja:15>Dar de baja</button><button class="btn p"><i:refresh:15>Probar</button></div>
<div class="cacc" style="display:{{mCon}}"><button class="btn p"><i:link:15>Conectar</button></div>
<div class="cacc" style="display:{{p.baja.v}}"><button class="btn g">Volver</button><button class="btn rr">Dar de baja</button></div>''')
MT_MS = {'detalle': ('Occidente', 'Servidor del directorio'), 'conectar': ('Conectar un servidor', 'Pega el enlace'), 'error_codigo': ('Conectar un servidor', 'Pega el enlace'),
         'baja': ('¿Dar de baja Occidente?', 'Se puede volver a conectar')}
LOG_MS = (EXTRA_T + " const p = st.p || 'lista'; const mt = " + JS(MT_MS) + "[p] || ['Directorio de clientes', 'Ajustes · Servidores']; out.mt = mt[0]; out.ms = mt[1];"
          " out.mCon = (p === 'conectar' || p === 'error_codigo') ? 'flex' : 'none'; out.mAccL = (p === 'lista' || p === 'vacio') ? 'flex' : 'none';")
tab_d('DirServidoresMovil.dc.html', 'Servidores del directorio en el teléfono: encendido, lista con el estado de cada servidor y qué hacer, detalle con «Probar» y «Dar de baja», conectar pegando el enlace y su error (estado {"p":"lista|detalle|conectar|error_codigo|baja|vacio|error|cargando"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MS, MS_ACC, 'mas'),
      tlogic({'p': (['lista', 'detalle', 'conectar', 'error_codigo', 'baja', 'vacio', 'error', 'cargando'], 'lista')}, None, LOG_MS), movil=True)


# =====================================================================================
# 2 · DirAlcance · … › Quién puede buscar (directorio.alcance)
# =====================================================================================
ROLES = [('Soporte', '3 servidores · hasta Servicios', True), ('Ventas', '1 servidor · solo Resultado', False), ('Administrador', 'Nadie busca', False),
         ('Cajero', 'Nadie busca', False), ('Técnico', 'Nadie busca', False), ('Contabilidad', 'Nadie busca', False)]
USUARIOS = [('Karla Ruiz', 'Soporte · ajustada aquí', True), ('Pedro Xicará', 'Soporte · como su rol', False), ('Ana Cruz', 'Administrador · nadie busca', False)]

# (servidor, estado, tope del servidor, [(empresa, nivel, demo, del rol)])
MATRIZ = [
    ('Norte', 'este servidor', 'ok', 'servicios', [('Redes del Valle', 'servicios', False, 'servicios'), ('Fibra Norte', 'basica', False, 'basica')]),
    ('Sur', '', 'ok', 'servicios', [('Internet Sur', 'basica', False, 'servicios'), ('Demo Sur', 'ninguno', True, 'ninguno')]),
    ('Oriente', '', 'sin_respuesta', 'basica', [('Oriente Fibra', 'resultado', False, 'resultado')]),
]
ORD = ['ninguno', 'resultado', 'basica', 'servicios']


def seg_nivel(niv, tope, usuario=False, her=None):
    h = ''
    if usuario:
        h += T('<span class="<<o>>">Como su rol</span>', o='on' if niv == 'her' else '')
    for n in ORD:
        dis = ORD.index(n) > ORD.index(tope)
        h += T('<span class="<<o>> <<d>>" title="<<t>>"><<l>></span>', o='on' if n == niv else '', d='dis' if dis else '',
               t=('El servidor permite hasta ' + NIV[tope] if dis else NIV_X.get(n, 'no busca aquí')), l=NIV[n])
    return '<span class="sgm nv">' + h + '</span>'


def matriz(usuario=False):
    h = ''
    for srv, sub, est, tope, emps in MATRIZ:
        h += T('<div class="dgh"><i:server2:16><b><<s>></b><<tp>><<c>><span style="flex:1"></span><span class="m2" style="font-size:12px">Este servidor te deja ver hasta <b><<t>></b></span></div>',
               s=srv, tp=('<span class="tagp">Este servidor</span>' if sub else ''), c=chip(*EST[est]), t=NIV[tope])
        for emp, niv, demo, rol in emps:
            val = niv
            her_txt = ''
            if usuario:
                if emp == 'Internet Sur':
                    val = 'basica'
                    her_txt = 'Su rol Soporte: Servicios · <b>ajustado aquí a Básica</b>'
                elif emp == 'Fibra Norte':
                    val = 'ninguno'
                    her_txt = 'Su rol Soporte: Básica · <b>quitado aquí</b>'
                else:
                    val = 'her'
                    her_txt = 'Su rol Soporte: ' + NIV[rol]
            sub2 = ('Empresa de prueba: queda fuera salvo que la elijas aquí' if demo else (her_txt or NIV_X.get(niv, 'no busca en esta empresa')))
            h += T('<div class="mx"><div><b><<e>></b><<dm>><span class="her"><<s>></span></div><<sg>></div>', e=emp,
                   dm=(' <span class="b ne" style="margin-left:6px"><i:info:12>Demo</span>' if demo else ''), s=sub2, sg=seg_nivel(val, tope, usuario))
    return h


def lista_suj():
    r = ''.join(T('<div class="lsel <<o>>" style="display:{{lRol}}"><span class="ico <<ic>>" style="width:32px;height:32px;border-radius:10px"><i:shield:15></span><div style="flex:1;min-width:0"><b><<n>></b><small><<s>></small></div></div>',
                  o='on' if on else '', ic=('nf' if 'servidor' in s else 'ne'), n=n, s=s) for n, s, on in ROLES)
    u = ''.join(T('<div class="lsel <<o>>" style="display:{{lUsr}}"><span class="ico <<ic>>" style="width:32px;height:32px;border-radius:999px"><i:user:15></span><div style="flex:1;min-width:0"><b><<n>></b><small><<s>></small></div></div>',
                  o='on' if on else '', ic=('nf' if on else 'ne'), n=n, s=s) for n, s, on in USUARIOS)
    return T('''<div style="width:290px;flex:0 0 auto;border-right:1px solid #EEF0F5;display:flex;flex-direction:column;min-height:0;padding:12px 10px;gap:8px" class="brd">
 <div style="padding:0 4px"><span class="sgm" style="display:flex"><span class="{{u.rol.cls}}" style="flex:1;text-align:center">Por rol</span><span class="{{u.usuario.cls}}" style="flex:1;text-align:center">Por persona</span></span></div>
 <div class="busca" style="margin:0 4px"><i:bus:15>{{busT}}</div>
 <div class="sc" style="flex:1"><<r>><<u>></div>
</div>''', r=r, u=u)


DER_A = T('''<div style="flex:1;min-width:0;display:flex;flex-direction:column;min-height:0">
 <div style="padding:14px 18px 10px;display:flex;flex-direction:column;gap:10px;flex:0 0 auto">
  <div style="display:flex;gap:10px;align-items:center"><span class="ico nf" style="width:40px;height:40px;border-radius:12px">{{sjI}}</span><div style="flex:1;min-width:0"><b style="font-size:16px">{{sjN}}</b><div class="m2">{{sjS}}</div></div>{{sjC}}</div>
  <div style="display:{{permNo}}"><<pn>></div>
  <div class="mx" style="padding:10px 14px;border:1px solid #E2E8F0;border-radius:14px"><div><b>Excluir este servidor (Norte)</b><span class="her">Busca solo en los otros: los clientes de aquí ya los encuentra en Clientes.</span></div>
   <span style="display:{{exRol}}"><span class="tg" role="switch" aria-label="Excluir este servidor"><i></i></span></span>
   <span style="display:{{exUsr}}"><span class="sgm"><span class="on">Como su rol</span><span>Sí</span><span>No</span></span></span></div>
 </div>
 <div class="sc" style="flex:1"><<mr>><<mu>></div>
 <div class="pf m2" style="font-size:12px"><i:info:14>Para ver un nivel hacen falta dos permisos: el de aquí y el que da cada servidor. Gana el menor.</div>
</div>''', pn=alerta('wa', 'alerta', 'Soporte todavía no tiene el permiso «Buscar en el directorio».', 'Sin ese permiso, lo que elijas aquí no sirve. Dáselo en Roles y permisos.', '<button class="btn o sm" style="flex:0 0 auto">Abrir Roles y permisos</button>'),
          mr=T('<div style="display:{{mRol}}"><<m>></div>', m=matriz()), mu=T('<div style="display:{{mUsr}}"><<m>></div>', m=matriz(True)))

CUERPO_A = T('''<div style="padding:0 18px 12px;flex:0 0 auto"><<regla>></div>
<div style="display:{{e.ok.v}};flex:1;min-height:0;border-top:1px solid #EEF0F5" class="brd"><<l>><<d>></div>
<div style="display:{{e.error.v}};flex-direction:column;padding:4px 18px"><<er>></div>
<div style="display:{{e.cargando.v}};flex-direction:column;gap:12px;padding:18px" aria-busy="true"><span class="sk" style="width:40%;height:16px"></span><span class="sk" style="width:70%"></span><span class="sk" style="width:60%"></span></div>''',
             regla=alerta('cy', 'info', 'Por defecto nadie busca, ni el administrador.', 'Para buscar, una persona necesita el permiso «Buscar en el directorio» en su rol y aquí, al menos un servidor con una empresa.'),
             l=lista_suj(), d=DER_A, er=alerta('er', 'x', 'No se pudo leer el alcance de Soporte.', 'No se muestra ningún nivel hasta leerlo.', ACC_RETRY))

ISLAS_A = (isla('m.cambios.v', '<span class="dt" style="background:#F59E0B"></span><span>2 cambios sin guardar en Soporte</span><span class="bt o">Descartar</span><span class="bt p"><i:guardar:14>Guardar</span>')
           + isla('m.guardado.v', '<span class="ok"><i:check:16></span><span>Guardado · Soporte busca en 3 servidores</span><span class="bt o"><i:deshacer:14>Deshacer</span>')
           + isla('m.conflicto.v', '<span class="er"><i:alerta:16></span><span>No se guardó: otra persona cambió el alcance de Soporte.</span><span class="bt p"><i:refresh:14>Volver a cargar</span>'))
PREG_A = [
    ('El permiso y el alcance en dos lugares', 'Buscar necesita el permiso en el rol (Roles y permisos) y además el alcance aquí.',
     'dejar los dos, y aquí avisar en ámbar cuando el rol no tiene el permiso, con el botón para ir a Roles y permisos.'),
    ('Por persona', 'Una persona puede ajustar lo de su rol: subir, bajar o quitar una empresa.',
     'mostrar al lado de cada fila lo que da su rol («Su rol Soporte: Servicios») y la opción «Como su rol» primero.'),
    ('Empresas de prueba (demo)', 'Por contrato quedan fuera salvo que se elijan una por una.',
     'mostrarlas con la etiqueta «Demo» y en «Ninguno» de fábrica.'),
    ('Ver el alcance desde la ficha del rol', 'Roles y permisos no lo muestra.',
     'en la ficha del rol, una línea «Directorio: 3 servidores» con enlace aquí, sin editar allá.'),
]
NOTA_A = notas(pila([('Islas', 'm', [('no', 'Pantalla'), ('cambios', 'Sin guardar'), ('guardado', 'Guardado'), ('conflicto', '409')]),
                     ('Quién', 'u', [('rol', 'Por rol'), ('usuario', 'Por persona')]), ('El rol tiene el permiso', 'perm', [('si', 'Sí'), ('no', 'No')]),
                     ('Datos', 'e', [('ok', 'Con datos'), ('error', 'Error'), ('cargando', 'Cargando')]), ('Permiso', 'pm', PM_NOTA)], 300)
               + preguntas(PREG_A, 'left:130px;top:150px;width:460px;max-height:600px;overflow:auto'))
LOG_A = (EXTRA_T + " const u = st.u || 'rol'; const usr = u === 'usuario'; out.lRol = usr ? 'none' : 'flex'; out.lUsr = usr ? 'flex' : 'none';"
         " out.mRol = usr ? 'none' : 'block'; out.mUsr = usr ? 'block' : 'none'; out.exRol = usr ? 'none' : 'inline'; out.exUsr = usr ? 'inline' : 'none';"
         " out.busT = usr ? 'Buscar una persona…' : 'Buscar un rol…'; out.sjN = usr ? 'Karla Ruiz' : 'Rol Soporte';"
         " out.sjS = usr ? 'Rol Soporte · lo de aquí ajusta lo de su rol' : '6 personas · lo que elijas vale para todas';"
         " out.sjI = " + JS(T('<i:shield:18>')) + "; if (usr) { out.sjI = " + JS(T('<i:user:18>')) + "; }"
         " out.sjC = " + JS(chip('ok', 'check', 'Tiene el permiso')) + "; out.permNo = (st.perm === 'no' && !usr) ? 'block' : 'none'; if (st.perm === 'no' && !usr) { out.sjC = " + JS(chip('wa', 'alerta', 'Sin el permiso')) + "; }")
tab_d('DirAlcance.dc.html', 'Ajustes › Directorio de clientes › Quién puede buscar: por rol y por persona, matriz servidor × empresa × nivel (Ninguno, Resultado, Básica, Servicios) con el tope que pone cada servidor, «Excluir este servidor», empresas demo fuera por defecto y la regla de que nadie busca por defecto',
      marco_d('Directorio de clientes', ['Ajustes', 'Comunicación e integraciones', 'Directorio de clientes', 'Quién puede buscar'],
              card_dir('alc', CUERPO_A, 'Cambiar quién puede buscar necesita el permiso «directorio.alcance».'),
              ISLAS_A + NOTA_A),
      tlogic({'u': (['rol', 'usuario'], 'rol'), 'perm': (['si', 'no'], 'si'), 'm': (['no', 'cambios', 'guardado', 'conflicto'], 'no'),
              'e': (['ok', 'error', 'cargando'], 'ok'), 'pm': PM_IDS}, None, LOG_A))

# --- teléfono
MA = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{p.lista.v}};flex-direction:column;gap:12px">
  <div class="segb" style="display:flex;overflow:auto"><button class="ts">Servidores</button><button class="ts on">Quién busca</button><button class="ts">Comparte</button></div>
  <<rg>>
  <span class="sgm" style="display:flex"><span class="on" style="flex:1;text-align:center">Por rol</span><span style="flex:1;text-align:center">Por persona</span></span>
  <div class="mcd"><<rl>></div>
 </div>
 <div style="display:{{mRol}};flex-direction:column;gap:12px">
  <div class="mcd"><div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1"><b>Excluir este servidor</b><span class="sub2">Busca solo en los otros</span></div><span class="tg" role="switch" aria-label="Excluir este servidor"><i></i></span></div></div>
  <div class="mcd"><<mf>></div>
 </div>
 <div style="display:{{p.nivel.v}};flex-direction:column;gap:8px"><b style="font-size:14px">Internet Sur · servidor Sur</b><span class="m2" style="font-size:12.5px">Sur te deja ver hasta Servicios.</span><<o0>><<o1>><<o2>><<o3>></div>
</div>''', rg=alerta('cy', 'info', 'Nadie busca por defecto.', 'Ni el administrador.'),
       rl=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b><<n>></b><span class="sub2"><<s>></span></div><i:der:15:#94A3B8></div>', n=n, s=s) for n, s, _o in ROLES[:5]),
       mf=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b><<e>></b><span class="sub2"><<s>></span></div><b style="font-size:13px"><<n>></b><i:der:15:#94A3B8></div>',
                    e=e[0], s=srv, n=NIV[e[1]]) for srv, _s, _e, _t, emps in MATRIZ for e in emps),
       o0=opt(False, 'Ninguno', 'No busca en esta empresa.'), o1=opt(False, 'Resultado', NIV_X['resultado'].capitalize() + '.'),
       o2=opt(True, 'Básica', NIV_X['basica'].capitalize() + '.'), o3=opt(False, 'Servicios', NIV_X['servicios'].capitalize() + '.'))
MA_ACC = T('''<div class="cacc" style="display:{{mRol}}"><button class="btn p"><i:guardar:15>Guardar</button></div>
<div class="cacc" style="display:{{p.nivel.v}}"><button class="btn p">Listo</button></div>''')
MT_MA = {'rol': ('Rol Soporte', 'Quién puede buscar'), 'usuario': ('Karla Ruiz', 'Rol Soporte · ajustada'), 'nivel': ('Internet Sur', 'Hasta qué nivel'), 'guardado': ('Rol Soporte', 'Quién puede buscar')}
LOG_MA = (EXTRA_T + " const p = st.p || 'lista'; const mt = " + JS(MT_MA) + "[p] || ['Directorio de clientes', 'Ajustes · Quién puede buscar']; out.mt = mt[0]; out.ms = mt[1];"
          " out.mRol = (p === 'rol' || p === 'usuario' || p === 'guardado') ? 'flex' : 'none';")
tab_d('DirAlcanceMovil.dc.html', 'Quién puede buscar en el teléfono: roles, por persona, empresas por servidor con su nivel y elegir el nivel a pantalla completa (estado {"p":"lista|rol|nivel|usuario|guardado"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MA + T('<div style="display:{{p.guardado.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Guardado</span><span class="bt o">Deshacer</span>'), 'left:16px;right:16px;bottom:150px')), MA_ACC, 'mas'),
      tlogic({'p': (['lista', 'rol', 'nivel', 'usuario', 'guardado'], 'lista')}, None, LOG_MA), movil=True)


# =====================================================================================
# 3 · DirCompartir · … › Este servidor comparte (directorio.exponer)
# =====================================================================================
CREDS = [
    ('Central (con Iris)', 'https://central.redesdelvalle.gt', ['Redes del Valle', 'Fibra Norte'], 'servicios', '600', '3 dic', ('ok', 'check', 'Vigente'), True),
    ('Sucursal Sur', 'https://sur.redesdelvalle.gt', ['Redes del Valle'], 'resultado', '120', '18 nov', ('ok', 'check', 'Vigente'), True),
    ('Prueba de laboratorio', 'https://lab.redesdelvalle.gt', ['Fibra Norte'], 'basica', '600', '2 nov', ('ne', 'baja', 'Dada de baja allá'), False),
    ('Central (antes)', 'https://central.redesdelvalle.gt', ['Redes del Valle'], 'servicios', '600', '20 oct', ('er', 'x', 'Revocada aquí'), False),
]
CCR = 'minmax(0,1.7fr) minmax(0,.9fr) minmax(0,1.1fr) 96px'


def fila_cred(c):
    n, u, emps, niv, tope, desde, est, viva = c
    return T('''<div class="lr" style="grid-template-columns:<<c>>;<<an>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2 mono el" style="font-size:11.5px"><<u>></span><span class="sub2 el"><<em>></span></div>
 <div><b style="font-size:12.5px;display:block"><<nv>></b><span class="sub2"><<t>> por minuto</span></div>
 <div style="display:flex;flex-direction:column;gap:3px;align-items:flex-start;min-width:0"><<e>><span class="sub2">desde el <<d>></span></div>
 <<b>></div>''', c=CCR, an=('' if viva else 'opacity:.75'), n=n, u=u, em=' · '.join(emps), nv=NIV[niv], t=tope, e=chip(*est), d=desde,
             b=(T('<button class="btn r sm" style="display:{{pmB}};justify-self:end"><i:x:13>Revocar</button>') if viva else '<span></span>'))


FRANJA_X = T('''<div class="franja" style="border-top:1px solid #EEF0F5">
 <span class="ico {{xIc}}" style="width:44px;height:44px;border-radius:14px"><i:envio:20></span>
 <div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:16px">Este servidor comparte sus clientes</b><span class="b {{xC}}">{{xI}}{{xL}}</span></div>
  <div class="m2" style="margin-top:3px">{{xX}}</div></div>
 <span class="tg {{xTg}}" role="switch" aria-label="Compartir este servidor" style="{{pmTg}}"><i></i></span>
</div>''')

CUERPO_X = T('''<<fr>>
<div style="display:{{uidV}};padding:12px 18px 0"><<ua>></div>
<div class="dos" style="flex:1;min-height:0;border-top:1px solid #EEF0F5;grid-template-columns:minmax(0,1fr) 330px">
 <div>
  <div class="tbs" style="padding-top:12px"><b style="font-size:14px">Directorios conectados</b><span class="m2">· los que pueden buscar aquí</span><span style="flex:1"></span>
   <button class="btn p {{genDis}}" style="display:{{pmB}}"><i:llave:15>Generar código de conexión</button></div>
  <<lst>>
 </div>
 <div>
  <div class="sx"><div class="st"><i:info:14><b>Cómo se conecta otro servidor</b></div>
   <div class="pasos"><div><i class="n">1</i><span>Aquí generas un <b>código de conexión</b>: eliges las empresas, hasta qué nivel y cuántas búsquedas por minuto.</span></div>
    <div><i class="n">2</i><span>Copias el enlace y se lo pasas a quien administra el otro servidor. <b>Dura 15 minutos y sirve una sola vez.</b></span></div>
    <div><i class="n">3</i><span>Allá lo pegan en Directorio de clientes › Servidores › «Conectar un servidor».</span></div>
    <div><i class="n">4</i><span>Desde ese momento aparece en la lista. Puedes <b>revocarlo</b> cuando quieras.</span></div></div></div>
  <div class="sx"><div class="st"><i:shield:14><b>Nunca sale de aquí</b></div>
   <span class="m2" style="font-size:12.5px;line-height:1.55">Saldos, deuda, facturas, promesas, montos, NIT, DPI, contraseñas PPPoE o de TV, IPs y notas internas. Cada búsqueda queda en la bitácora con quién la hizo.</span></div>
  <div class="sx"><div class="st"><i:huella:14><b>Identificador de este servidor</b></div>
   <span class="mono" style="font-size:12px">0193f5a0-1d22-7a10-8c55-0b7e6f9d2c31</span><span class="m2" style="font-size:12px">Directorio versión 1.1.0 · {{uidT}}</span></div>
 </div>
</div>''', fr=FRANJA_X,
             ua=alerta('er', 'huella', 'Este servidor no comparte hasta confirmar su identificador.', 'La base parece una copia restaurada en otra máquina. Lo resuelve el técnico con el comando de restaurar: decide si es el mismo servidor o una copia.'),
             lst=bloque_lista(CCR, ['Directorio y empresas', 'Hasta', 'Estado', ''], ''.join(fila_cred(c) for c in CREDS),
                              vacio('envio', 'Ningún directorio busca aquí', 'Genera un código de conexión y pásale el enlace al otro servidor.'),
                              'No se pudieron leer los directorios conectados.', 'No se muestra ninguno hasta leerlos.', 4))

EMPS_X = [('Redes del Valle', True, ''), ('Fibra Norte', True, ''), ('Demo Norte', False, 'Empresa de prueba')]


def form_codigo(err=False):
    ck = ''.join(T('<div class="ckl"><span class="ck <<o>>"><<k>></span><b style="flex:1"><<n>></b><span class="m2" style="font-size:12px"><<s>></span></div>',
                   o='on' if (on and not err) else '', k=(T('<i:check:13>') if (on and not err) else ''), n=n, s=s) for n, on, s in EMPS_X)
    return ((alerta('er', 'x', 'Elige al menos una empresa.', '') if err else '')
            + T('<div><div class="lb">Empresas que comparte<span class="req">*</span></div><div class="grpc"><<c>></div><div class="ay">El otro servidor solo verá clientes con servicios en estas empresas.</div></div>', c=ck)
            + '<div><div class="lb">Hasta qué nivel<span class="req">*</span></div><div style="display:flex;flex-direction:column;gap:8px">'
            + opt(False, 'Resultado', 'Nombre, zona, estado y cuántos servicios tiene.') + opt(False, 'Básica', 'Además teléfono, correo y dirección.')
            + opt(True, 'Servicios', 'Además sus servicios con plan y estado.') + '</div></div>'
            + campo2('Búsquedas por minuto', '600', True, 'Entre todas las personas del otro servidor. 600 si no lo cambias.')
            + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:shield:15><span style="font-size:12.5px;line-height:1.5">Ningún nivel lleva saldos ni documentos.</span></div>'))


PIE_G = '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:llave:15>Generar código</button>'
P_GEN = lado('m', 'generar', 'llave', 'nf', 'Generar código de conexión', 'Este servidor · Norte', form_codigo(), PIE_G, 480)
P_G422 = lado('m', 'g_e422', 'llave', 'nf', 'Generar código de conexión', 'Este servidor · Norte', form_codigo(True), PIE_G, 480)
M_COD = modal('m', 'codigo', 'ok', 'llave', 'Copia el enlace ahora',
              T('''<div class="codg"><span style="font-size:12px;color:#94A3B8">Enlace de conexión · Norte</span><span class="mono">https://norte.redesdelvalle.gt/conectar#dk_9Xc4LrT8pWz1Hn6Bd3Ke5Ya0Fs7Qm2</span>
<div style="display:flex;gap:8px;align-items:center"><span style="display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid #334155;font-weight:600;font-size:13px"><i:copiar2:14>Copiar</span><span style="font-size:12px;color:#FCD34D;display:inline-flex;gap:6px;align-items:center"><i:reloj:13>Vence hoy a las 11:02 · en 14:52</span></div></div>''')
              + res2([('Empresas', 'Redes del Valle · Fibra Norte'), ('Hasta', 'Servicios'), ('Tope', '600 búsquedas por minuto'), ('Sirve', 'una sola vez')])
              + '<span class="m2" style="font-size:12.5px;line-height:1.5">Pásalo por un canal seguro. Al cerrar esta ventana no se puede volver a ver; si se pierde o vence, genera otro.</span>',
              '<span style="flex:1"></span><button class="btn p"><i:check:15>Ya lo copié</button>', 560)
M_REVX = modal('m', 'revocar', 'er', 'x', '¿Revocar a «Central (con Iris)»?',
               res2([('Empresas', 'Redes del Valle · Fibra Norte'), ('Hasta', 'Servicios'), ('Conectado', 'desde el 3 dic')])
               + alerta('er', 'alerta', 'Deja de poder buscar aquí al momento.', 'Allá verán este servidor como «Sin acceso». Para volver, hace falta un código nuevo.'),
               '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Revocar</button>', 540)
M_APX = modal('m', 'apagar', 'wa', 'pausa', '¿Dejar de compartir este servidor?',
              res2([('Directorios conectados', '2'), ('Lo que pasa', 'ven «Sin acceso»'), ('Las conexiones', 'se guardan')])
              + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">Nadie de otro servidor podrá buscar aquí. Al encender otra vez, los mismos directorios vuelven sin código nuevo.</span></div>'),
              '<span style="flex:1"></span><button class="btn g">Volver</button><button class="btn rr">Dejar de compartir</button>', 520)
v_x, lv_x = velo('m', ['generar', 'g_e422', 'codigo', 'revocar', 'apagar'])
ISLAS_X = isla('m.revocada.v', '<span class="ok"><i:check:16></span><span>Revocado: «Central (con Iris)» ya no busca aquí</span>')
PREG_X = [
    ('El enlace se ve una sola vez', 'La API lo devuelve una vez y no lo guarda (solo una huella).',
     'ventana con «Copiar», el vencimiento contando y «Ya lo copié»; al cerrar, no se vuelve a ver.'),
    ('Revocar sin motivo', 'La regla de la casa pide motivo para acciones así, pero la API no lo recibe.',
     'confirmar con resumen y botón rojo (nivel 1) por ahora; si quieres motivo, pedirlo a la API (◆).'),
    ('«Último uso» de cada directorio', 'Sería útil ver si un directorio todavía busca aquí, pero la API no lo da.',
     'agregarlo a la lista cuando la API lo traiga (◆); mientras tanto, solo «desde el …».'),
    ('El enlace /conectar abierto en el navegador', 'Hoy esa página dice «este enlace se pega en Horus».',
     'cambiar el texto a «Este enlace se pega en Horus o en otro Argos (Directorio de clientes)».'),
]
NOTA_X = notas(pila([('Ventanas e islas', 'm', [('no', 'Pantalla'), ('generar', 'Generar código'), ('g_e422', 'Sin empresa'), ('codigo', 'Enlace (una vez)'), ('revocar', 'Revocar'),
                                                 ('revocada', 'Revocado (isla)'), ('apagar', 'Dejar de compartir')]),
                     ('Compartir', 'x', [('on', 'Comparte'), ('off', 'No comparte'), ('uid', 'Identificador por confirmar')]), ('Datos', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 320)
               + preguntas(PREG_X, 'left:130px;top:150px;width:460px;max-height:600px;overflow:auto'))
LOG_X = (EXTRA_T + lv_x + " const x = st.x || 'on'; const lec = (st.pm || 'todo') === 'lectura'; out.pmTg = lec ? 'opacity:.5' : '';"
         " const D = {on: ['ok', 'Comparte', 'Los directorios de la lista buscan aquí, solo en sus empresas y hasta su nivel.', 'on', 'nf', 'confirmado'],"
         " off: ['ne', 'No comparte', 'Nadie de otro servidor busca aquí. Enciéndelo para generar códigos de conexión.', '', 'ne', 'confirmado'],"
         " uid: ['er', 'Por confirmar', 'Encendido, pero no responde a nadie hasta confirmar el identificador.', 'on', 'er', 'por confirmar']}[x];"
         " out.xC = D[0]; out.xL = D[1]; out.xX = D[2]; out.xTg = D[3]; out.xIc = D[4]; out.uidT = D[5]; out.xI = " + JS({'on': T('<i:check:13>'), 'off': T('<i:pausa:13>'), 'uid': T('<i:huella:13>')}) + "[x];"
         " out.uidV = x === 'uid' ? 'block' : 'none'; out.genDis = x === 'on' ? '' : 'dis';")
tab_d('DirCompartir.dc.html', 'Ajustes › Directorio de clientes › Este servidor comparte: compartir sí o no, generar el código de conexión de un solo uso (empresas, nivel máximo y tope por minuto) que se ve una vez con su enlace y su vencimiento, los directorios conectados con «Revocar» e identificador por confirmar',
      marco_d('Directorio de clientes', ['Ajustes', 'Comunicación e integraciones', 'Directorio de clientes', 'Este servidor comparte'],
              card_dir('exp', CUERPO_X, 'Compartir, generar códigos y revocar necesita el permiso «directorio.exponer».'),
              v_x + P_GEN + P_G422 + M_COD + M_REVX + M_APX + ISLAS_X + NOTA_X),
      tlogic({'x': (['on', 'off', 'uid'], 'on'), 'm': (['no', 'generar', 'g_e422', 'codigo', 'revocar', 'apagar', 'revocada'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, LOG_X))

# --- teléfono
MX = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{mLis}};flex-direction:column;gap:12px">
  <div class="segb" style="display:flex;overflow:auto"><button class="ts">Servidores</button><button class="ts">Quién busca</button><button class="ts on">Comparte</button></div>
  <div class="mcd"><div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1"><b>Compartir este servidor</b><span class="sub2">{{mxS}}</span></div><span class="tg {{mxT}}" role="switch" aria-label="Compartir este servidor"><i></i></span></div></div>
  <b style="font-size:14px">Directorios conectados</b>
  <div class="mcd"><<fc>></div>
 </div>
 <div style="display:{{p.generar.v}};flex-direction:column;gap:14px"><<fg>></div>
 <div style="display:{{p.codigo.v}};flex-direction:column;gap:12px"><<ok>><div class="codg"><span class="mono">https://norte.redesdelvalle.gt/conectar#dk_9Xc4LrT8pWz1Hn6Bd3Ke5Ya0Fs7Qm2</span><span style="font-size:12px;color:#FCD34D">Vence hoy a las 11:02 · sirve una sola vez</span></div><span class="m2" style="font-size:12.5px;line-height:1.5">Al salir de esta pantalla ya no se puede volver a ver.</span></div>
 <div style="display:{{p.revocar.v}};flex-direction:column;gap:12px"><<rv>><<ra>></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
</div>''', fc=''.join(T('<div class="ml" style="gap:5px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1" class="el"><<n>></b><<e>></div><span class="m2" style="font-size:12px"><<em>> · hasta <<nv>></span><<b>></div>',
                       n=c[0], e=chip(*c[6]), em=' · '.join(c[2]), nv=NIV[c[3]], b=('<button class="btn r sm" style="align-self:flex-start">Revocar</button>' if c[7] else '')) for c in CREDS[:3]),
       fg=form_codigo(), ok=alerta('ok', 'check', 'Código generado.', 'Cópialo ahora.'),
       rv=res2([('Directorio', 'Central (con Iris)'), ('Empresas', 'Redes del Valle · Fibra Norte')]),
       ra=alerta('er', 'alerta', 'Deja de buscar aquí al momento.', 'Para volver hace falta un código nuevo.'),
       er=m_err('No se pudieron leer los directorios conectados.', 'No se muestra ninguno hasta leerlos.'))
MX_ACC = T('''<div class="cacc" style="display:{{mAccL}}"><button class="btn p"><i:llave:15>Generar código</button></div>
<div class="cacc" style="display:{{p.generar.v}}"><button class="btn p"><i:llave:15>Generar código</button></div>
<div class="cacc" style="display:{{p.codigo.v}}"><button class="btn p"><i:copiar2:15>Copiar</button><button class="btn o">Ya lo copié</button></div>
<div class="cacc" style="display:{{p.revocar.v}}"><button class="btn g">Volver</button><button class="btn rr">Revocar</button></div>''')
MT_MX = {'generar': ('Generar código', 'Empresas, nivel y tope'), 'codigo': ('Enlace de conexión', 'Se ve una sola vez'), 'revocar': ('¿Revocar?', 'Central (con Iris)')}
LOG_MX = (EXTRA_T + " const p = st.p || 'lista'; const mt = " + JS(MT_MX) + "[p] || ['Directorio de clientes', 'Ajustes · Este servidor comparte']; out.mt = mt[0]; out.ms = mt[1];"
          " out.mLis = (p === 'lista' || p === 'apagado') ? 'flex' : 'none'; out.mAccL = p === 'lista' ? 'flex' : 'none';"
          " out.mxS = p === 'apagado' ? 'Nadie de otro servidor busca aquí' : 'Comparte con 2 directorios'; out.mxT = p === 'apagado' ? '' : 'on';")
tab_d('DirCompartirMovil.dc.html', 'Este servidor comparte, en el teléfono: interruptor, directorios conectados con «Revocar», generar el código y verlo una sola vez (estado {"p":"lista|generar|codigo|revocar|apagado|error"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MX, MX_ACC, 'mas'),
      tlogic({'p': (['lista', 'generar', 'codigo', 'revocar', 'apagado', 'error'], 'lista')}, None, LOG_MX), movil=True)


# =====================================================================================
# 4 · DirBuscador · Día a día › Directorio (directorio.buscar)
# =====================================================================================
# resultados (§16.4): una fila por (servidor, empresa, cliente)
RES = {
    'Norte': [('Juan Pérez López', 'C-000877', 'persona', 'activo', 'Redes del Valle', 'Escuintla', 'Escuintla centro', '1 servicio', '', '3344', 'nombre', 1, True),
              ('Juan Pérez López', 'C-000877', 'persona', 'suspendido', 'Fibra Norte', 'Escuintla', 'Escuintla centro', '1 servicio', '2 en total', '3344', 'nombre', 1, False)],
    'Sur': [('Juan Pérez Ajú', 'C-000214', 'persona', 'limitado', 'Internet Sur', 'Santa Lucía Cotzumalguapa', 'Santa Lucía', '2 servicios', '', '7781', 'nombre', None, False),
            ('Ferretería Juan Pérez', 'C-001090', 'empresa', 'activo', 'Internet Sur', None, 'Mercado central', '1 servicio', '', '1020', 'nombre', None, False)],
}
CR2 = 'minmax(0,1.9fr) 116px minmax(0,1.1fr) minmax(0,1.1fr) 16px'


def fila_res(r):
    n, cod, tipo, eg, emp, mun, zona, sv, svt, tel, coin, grp, sel = r
    lugar = (T('<b style="font-weight:600"><<m>></b><span class="sub2">zona <<z>></span>', m=mun, z=zona) if mun else T('<b style="font-weight:600">Zona <<z>></b><span class="sub2">sin municipio</span>', z=zona))
    return T('''<div class="rr2 <<o>>"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="ico ne" style="width:34px;height:34px;border-radius:<<rd>>"><i:<<ti>>:16></span>
 <div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<c>> · <<tl>> · <span class="coin">coincide por <<co>></span></span><<g>></div></div>
 <<e>>
 <div><b class="el" style="display:block;font-weight:600"><<em>></b><span class="sub2"><<sv>><<svt>></span></div>
 <div style="min-width:0"><<lg>></div>
 <i:der:15:#94A3B8></div>''', o='on' if sel else '', rd=('10px' if tipo == 'empresa' else '999px'), ti=('edif' if tipo == 'empresa' else 'user'),
             n=n, g=(T('<span class="grp1" style="margin-top:4px" title="El mismo cliente en dos empresas de este servidor"><i:caden:11>Misma ficha · grupo <<g>></span>', g=grp) if grp else ''),
             c=cod, tl=('tel. ••' + tel), co=coin, e=chip(*EG[eg]), em=emp, sv=sv, svt=(' · ' + svt if svt else ''), lg=lugar)


def grupo_srv(nombre, propio, estvar, cuenta, nivel, filas, extra=''):
    return T('''<div class="dgh"><span class="ico <<ic>>" style="width:28px;height:28px;border-radius:9px"><i:server2:14></span><b><<n>></b><<tp>><span class="b {{<<v>>C}}">{{<<v>>I}}{{<<v>>T}}</span><span class="m2" style="font-size:12px">{{<<v>>N}}</span><span style="flex:1"></span><span class="m2" style="font-size:12px">Ves hasta <b><<nv>></b></span><<x>></div>
<<f>>''', ic=('nf' if propio else 'ne'), n=nombre, tp=('<span class="tagp">Este servidor</span>' if propio else ''), v=estvar, nv=nivel, x=extra, f=filas)


FALTA_ORI = T('<div style="display:{{oriFalta}};padding:12px 18px;border-bottom:1px solid #F1F5F9" class="brd"><<a>></div>',
              a=alerta('wa', 'reloj', 'Oriente no respondió a tiempo (más de 2 segundos).', 'Sus clientes pueden estar ahí. No se cuentan en «sin resultados».', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar Oriente</button>'))
FALTA_ALT = T('<div style="display:{{altFalta}};padding:12px 18px;border-bottom:1px solid #F1F5F9" class="brd"><<a>></div>',
              a=alerta('ne', 'pausa', 'Altiplano está en pausa.', 'No respondió 3 veces seguidas. Se vuelve a probar solo en 30 segundos.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar</button>'))
NADA_ORI = T('<div style="display:{{oriNada}};padding:12px 18px;border-bottom:1px solid #F1F5F9" class="m2 brd">Ningún cliente coincide en Oriente.</div>')
NADA_ALT = T('<div style="display:{{altNada}};padding:12px 18px;border-bottom:1px solid #F1F5F9" class="m2 brd">Ningún cliente coincide en Altiplano.</div>')
TRUNC = T('<div style="display:{{trV}};padding:10px 18px;border-bottom:1px solid #F1F5F9" class="brd"><<a>></div>',
          a=alerta('cy', 'info', 'Sur tiene más de 20 coincidencias.', 'Escribe más del nombre, el teléfono o el código para encontrarlo. El directorio no tiene «ver más», a propósito.'))

RESULTADOS = (grupo_srv('Norte', True, 'sN', '2', 'Servicios', ''.join(fila_res(r) for r in RES['Norte']))
              + grupo_srv('Sur', False, 'sS', '2', 'Básica', T('<div style="display:{{surFil}}"><<f>></div>', f=''.join(fila_res(r) for r in RES['Sur'])) + TRUNC)
              + grupo_srv('Oriente', False, 'sO', '', 'Básica', FALTA_ORI + NADA_ORI)
              + grupo_srv('Altiplano', False, 'sA', '', 'Servicios', FALTA_ALT + NADA_ALT))

BANNER = T('''<div style="display:{{bComp}};padding:0 18px 10px;flex:0 0 auto"><<c>></div>
<div style="display:{{bParc}};padding:0 18px 10px;flex:0 0 auto"><<p>></div>''',
           c=alerta('ok', 'check', 'Búsqueda completa.', 'Respondieron los 4 servidores: <b>4 clientes</b> en 2 de ellos.'),
           p=alerta('wa', 'alerta', 'Faltan servidores: Oriente y Altiplano.', 'Lo que ves llegó de Norte y Sur. Puede haber más clientes en los que faltan.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar los que faltan</button>'))

VQ = T('''<div class="vq" style="display:{{vqV}}">
 <div class="ph2" style="padding-bottom:10px"><div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:16px" class="el">Juan Pérez López</b><<ch>></div>
  <div class="m2">C-000877 · servidor <b>Norte</b> · Redes del Valle</div></div><button class="ib" aria-label="Cerrar" title="Cerrar"><i:cerrar:16></button></div>
 <div style="padding:0 18px 10px;flex:0 0 auto;display:{{vqTabs}}"><span class="sgm" style="display:flex"><span class="{{tB}}" style="flex:1;text-align:center">Básica</span><span class="{{tS}}" style="flex:1;text-align:center">Servicios</span></span></div>
 <div class="sc" style="flex:1"><div style="padding:0 18px 14px;display:flex;flex-direction:column;gap:12px">
  <div style="display:{{vB}};flex-direction:column">
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Móvil</span><b>+502 5512-3344</b></div>
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Teléfono</span><b>+502 2233-4455</b></div>
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Correo</span><b>juan@example.com</b></div>
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Dirección</span><b>4a calle 3-21 zona 1, Escuintla</b></div>
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Referencia</span><b>Portón negro</b></div>
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Zona</span><b>Escuintla centro · Escuintla</b></div>
   <div class="kvr" style="grid-template-columns:110px minmax(0,1fr)"><span>Servicios</span><b>1 aquí · 2 en todo Norte</b></div>
  </div>
  <div style="display:{{vS}};flex-direction:column;gap:8px">
   <div class="qc"><div style="display:flex;gap:8px;align-items:center"><i:wifi:15><b style="flex:1">S-001203 · Hogar 20 Mbps</b><<a1>></div><span class="m2" style="font-size:12.5px">Internet · desde el 14 mar 2025</span><span class="m2" style="font-size:12.5px">4a calle 3-21 zona 1, Escuintla</span></div>
   <div class="qc"><div style="display:flex;gap:8px;align-items:center"><i:tv:15><b style="flex:1">S-000655 · TV Básica</b><<a2>></div><span class="m2" style="font-size:12.5px">IPTV · desde el 2 feb 2023 · retirado en 2024</span></div>
  </div>
  <div style="display:{{vTope}};flex-direction:column"><<tp>></div>
  <div style="display:{{vFuera}};flex-direction:column"><<fu>></div>
  <div style="display:{{vNoenc}};flex-direction:column"><<ne>></div>
  <div style="display:{{vNodisp}};flex-direction:column"><<nd>></div>
  <div style="display:{{vCar}};flex-direction:column;gap:10px" aria-busy="true"><span class="sk" style="width:60%"></span><span class="sk" style="width:80%"></span><span class="sk" style="width:70%"></span><span class="sk" style="width:50%"></span></div>
  <div class="pn" style="flex-direction:row;gap:10px;align-items:center;display:{{vPie}}"><i:shield:15><span style="font-size:12px;line-height:1.5">Leído hoy 10:04. Sin saldos ni documentos: eso se ve en el panel de su servidor.</span></div>
 </div></div>
 <div class="pf" style="display:{{vAcc}}"><span style="flex:1"></span><button class="btn o"><i:copiar2:15>Copiar código</button><button class="btn p"><i:ext:15>Abrir ficha</button></div>
</div>''', ch=chip(*EG['activo']), a1=chip(*EG['activo']), a2=chip(*EG['retirado']),
         tp=alerta('ne', 'candado', 'Tu alcance en Sur llega hasta Básica.', 'Para ver sus servicios, pide a un administrador que te suba el nivel en «Quién puede buscar».'),
         fu=alerta('wa', 'alerta', 'Este cliente ya no está en Internet Sur.', 'Sigue en el servidor Sur, pero en otra empresa. No se dice en cuál.'),
         ne=alerta('ne', 'info', 'Este cliente ya no existe en Sur.', 'Lo borraron después de tu búsqueda.'),
         nd=alerta('er', 'x', 'Sur no respondió al abrir la ficha.', 'No se muestra ningún dato hasta leerla.', ACC_RETRY))

CK = T('''<div class="cmdk" style="display:{{k.ctrlk.v}}">
 <div class="ci2" style="border-bottom:1px solid #EEF0F5;font-size:15px"><i:bus:17:#94A3B8><span>juan pérez</span><span style="flex:1"></span><span class="m2" style="font-size:11px">Esc</span></div>
 <div class="ng" style="padding:10px 16px 4px">En este servidor</div>
 <div class="ci2"><i:user:15><span style="flex:1">Juan Pérez López · C-000877</span><span class="m2" style="font-size:12px">Cliente</span></div>
 <div class="ng" style="padding:10px 16px 4px">En todos los servidores</div>
 <div class="ci2 on"><i:dirx:15><span style="flex:1">Buscar «juan pérez» en todos los servidores</span><span class="m2" style="font-size:12px">Enter</span></div>
</div>''')

CUERPO_B = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0;flex-direction:row">
 <div style="flex:1;min-width:0;display:flex;flex-direction:column;min-height:0">
  <div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:17px">Buscar en todos los servidores</b><div class="m2">Por nombre, teléfono o código del cliente. Nunca por NIT ni DPI.</div></div><<ay>></div>
  <div class="qbar"><div class="qin"><i:bus:18:#94A3B8><span>{{qT}}</span></div><span class="selp"><i:server2:15>4 servidores<i:ab:13></span><button class="btn p" style="height:46px;padding:0 20px"><i:bus:15>Buscar</button></div>
  <<bn>>
  <div style="display:{{rV}};flex-direction:column;flex:1;min-height:0"><div class="lh" style="grid-template-columns:<<cr>>"><span>Cliente</span><span>Estado</span><span>Empresa y servicios</span><span>Municipio o zona</span><span></span></div><div class="sc" style="flex:1"><<res>></div></div>
  <div style="display:{{iniV}};flex-direction:column;flex:1"><<ini>></div>
  <div style="display:{{vacV}};flex-direction:column;flex:1"><<vac>></div>
  <div style="display:{{vacPV}};flex-direction:column;flex:1;padding:0 18px;gap:10px"><<vacp>></div>
  <div style="display:{{carV}};flex-direction:column;flex:1;padding:0 18px;gap:10px" aria-busy="true"><<car>></div>
  <div style="display:{{limV}};flex-direction:column;padding:0 18px"><<lim>></div>
  <div style="display:{{sinV}};flex-direction:column;flex:1"><<sin>></div>
  <div style="display:{{errV}};flex-direction:column;padding:0 18px"><<err>></div>
 </div>
 <<vq>>
</section>''', ay=AYUDA_B, bn=BANNER, cr=CR2, res=RESULTADOS, vq=VQ,
             ini=vacio('dirx', 'Busca en Norte, Sur, Oriente y Altiplano a la vez', 'Escribe al menos 3 letras del nombre, el teléfono completo o el código, y pulsa «Buscar». Cada servidor manda sus resultados; ninguno se copia aquí.'),
             vac=vacio('bus', 'Ningún cliente coincide en los 4 servidores', 'Prueba con menos palabras, el teléfono completo o el código del cliente.'),
             vacp=alerta('wa', 'alerta', 'Nada en Norte ni en Sur, pero faltan Oriente y Altiplano.', 'Con servidores sin responder no se puede decir «no existe».', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Reintentar los que faltan</button>'),
             car=''.join(T('<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #F1F5F9" class="brd"><i:server2:15:#94A3B8><b style="width:90px"><<n>></b><span class="m2" style="font-size:12.5px">Buscando…</span><span class="sk" style="flex:1"></span></div>', n=n) for n in ['Norte', 'Sur', 'Oriente', 'Altiplano']),
             lim=alerta('wa', 'reloj', 'Llegaste al tope de 30 búsquedas por minuto.', 'Puedes buscar otra vez en 40 segundos. El tope es para que nadie saque la cartera completa.'),
             sin=vacio('candado', 'Todavía no puedes buscar en otros servidores', 'Un administrador tiene que darte el permiso y elegir en qué servidores y empresas buscas (Ajustes › Directorio de clientes › Quién puede buscar).'),
             err=alerta('er', 'x', 'No se pudo hacer la búsqueda.', 'Este servidor no respondió. No se muestra ningún resultado hasta que responda.', ACC_RETRY))

E_S = {'ok': ('ok', T('<i:check:13>'), 'Responde'), 'sr': ('wa', T('<i:reloj:13>'), 'No responde'), 'pa': ('ne', T('<i:pausa:13>'), 'En pausa')}
PREG_B = [
    ('Dónde va el buscador', 'Es para el día a día de soporte y cobro.',
     'en Día a día, debajo de Clientes, como «Directorio» (solo con el permiso), y además como opción en Buscar (Ctrl K): «Buscar en todos los servidores».'),
    ('Buscar al pulsar, no mientras escribe', 'Cada búsqueda pregunta a todos los servidores y cuenta para el tope por minuto.',
     'buscar solo con el botón o Enter.'),
    ('Resultados que llegan de a poco', 'El plan pedía mostrar cada servidor apenas responde, pero la API contesta todo junto (2,5 s como mucho).',
     'mostrar «Buscando…» por servidor y todo junto al final; ir llegando de a poco queda para después (◆).'),
    ('Abrir la ficha en el otro servidor', 'Con autologin es de la fase F4: hoy no existe.',
     'en el servidor propio, «Abrir ficha»; en los otros, solo la vista rápida y «Copiar código».'),
    ('Fichas iguales', 'Hoy solo se agrupa el mismo cliente en dos empresas del mismo servidor.',
     'el rótulo celeste «Misma ficha · 1»; «misma persona» entre servidores llega con la fase F3.'),
]
NOTA_B = notas(pila([('Vista rápida', 'v', [('no', 'Cerrada'), ('basica', 'Básica'), ('servicios', 'Servicios'), ('tope', 'Sin nivel'), ('fuera', 'Fuera de empresa'),
                                            ('noenc', 'No existe'), ('nodisp', 'No respondió'), ('cargando', 'Cargando')]),
                     ('Búsqueda', 'e', [('inicio', 'Antes de buscar'), ('completa', 'Completa'), ('parcial', 'Faltan servidores'), ('trunc', 'Más de 20'), ('vacio', 'Sin resultados'),
                                        ('vaciop', 'Vacía y faltan'), ('cargando', 'Buscando'), ('limite', 'Tope 429'), ('sinalcance', 'Sin alcance'), ('error', 'Error')]),
                     ('Atajo', 'k', [('no', 'No'), ('ctrlk', 'Ctrl K')])], 320)
               + preguntas(PREG_B, 'left:130px;top:150px;width:470px;max-height:600px;overflow:auto'))
LOG_B = (EXTRA_T + " const e = st.e || 'parcial'; const v = st.v || 'basica'; const S = " + JS(E_S) + ";"
         " const con = ['completa', 'parcial', 'trunc'].includes(e);"
         " out.rV = con ? 'flex' : 'none'; out.iniV = e === 'inicio' ? 'flex' : 'none'; out.vacV = e === 'vacio' ? 'flex' : 'none'; out.vacPV = e === 'vaciop' ? 'flex' : 'none';"
         " out.carV = e === 'cargando' ? 'flex' : 'none'; out.limV = e === 'limite' ? 'flex' : 'none'; out.sinV = e === 'sinalcance' ? 'flex' : 'none'; out.errV = e === 'error' ? 'flex' : 'none';"
         " out.qT = e === 'inicio' || e === 'sinalcance' ? '' : 'juan pérez'; if (e === 'inicio') { out.qT = 'Nombre, teléfono o código…'; }"
         " const comp = e === 'completa' || e === 'trunc'; out.bComp = comp ? 'block' : 'none'; out.bParc = e === 'parcial' ? 'block' : 'none';"
         " const put = (k, s, n) => { out[k + 'C'] = S[s][0]; out[k + 'I'] = S[s][1]; out[k + 'T'] = S[s][2]; out[k + 'N'] = n; };"
         " put('sN', 'ok', '· 2 resultados'); put('sS', 'ok', e === 'trunc' ? '· 20 resultados, hay más' : '· 2 resultados');"
         " put('sO', comp ? 'ok' : 'sr', comp ? '· 0 resultados' : '· sin respuesta'); put('sA', comp ? 'ok' : 'pa', comp ? '· 0 resultados' : '· se salta 30 s');"
         " out.oriFalta = comp ? 'none' : 'block'; out.oriNada = comp ? 'block' : 'none'; out.altFalta = comp ? 'none' : 'block'; out.altNada = comp ? 'block' : 'none';"
         " out.trV = e === 'trunc' ? 'block' : 'none'; out.surFil = 'block';"
         " const abierta = con && v !== 'no'; out.vqV = abierta ? 'flex' : 'none';"
         " out.vqTabs = ['basica', 'servicios', 'tope'].includes(v) ? 'block' : 'none'; out.tB = v === 'basica' ? 'on' : ''; out.tS = (v === 'servicios' || v === 'tope') ? 'on' : '';"
         " out.vB = v === 'basica' ? 'flex' : 'none'; out.vS = v === 'servicios' ? 'flex' : 'none'; out.vTope = v === 'tope' ? 'flex' : 'none'; out.vFuera = v === 'fuera' ? 'flex' : 'none';"
         " out.vNoenc = v === 'noenc' ? 'flex' : 'none'; out.vNodisp = v === 'nodisp' ? 'flex' : 'none'; out.vCar = v === 'cargando' ? 'flex' : 'none';"
         " out.vPie = (v === 'basica' || v === 'servicios') ? 'flex' : 'none'; out.vAcc = (v === 'basica' || v === 'servicios') ? 'flex' : 'none';")
tab_d('DirBuscador.dc.html', 'Día a día › Directorio: buscar al pulsar en todos los servidores, resultados agrupados por servidor con su estado, «completa» o «faltan servidores» con «Reintentar», nombre, empresa, municipio o zona, servicios y el rótulo del grupo; vista rápida con Básica y Servicios; sin saldos ni documentos',
      shell2('dia', ['Día a día', 'Directorio de clientes'], CUERPO_B, CK + NOTA_B),
      tlogic({'e': (['inicio', 'completa', 'parcial', 'trunc', 'vacio', 'vaciop', 'cargando', 'limite', 'sinalcance', 'error'], 'parcial'),
              'v': (['no', 'basica', 'servicios', 'tope', 'fuera', 'noenc', 'nodisp', 'cargando'], 'basica'), 'k': (['no', 'ctrlk'], 'no')}, None, LOG_B))

# --- teléfono
MB = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{mBus}};flex-direction:column;gap:10px"><div class="in" style="border-color:#4F46E5;box-shadow:0 0 0 4px rgba(79,70,229,.10)"><i:bus:16:#94A3B8><span>{{mq}}</span></div><span class="m2" style="font-size:12px">Nombre, teléfono o código. Nunca por NIT ni DPI.</span></div>
 <div style="display:{{p.buscar.v}};flex-direction:column"><<ini>></div>
 <div style="display:{{p.resultados.v}}"><<okb>></div>
 <div style="display:{{p.parcial.v}}"><<pab>></div>
 <div style="display:{{mRes}};flex-direction:column;gap:10px">
  <div style="display:flex;gap:8px;align-items:center"><i:server2:15><b>Norte</b><span class="tagp">Este</span><<ok>></div>
  <div class="mcd"><<fn>></div>
  <div style="display:flex;gap:8px;align-items:center"><i:server2:15><b>Sur</b><<ok>></div>
  <div class="mcd"><<fs>></div>
  <div style="display:flex;gap:8px;align-items:center"><i:server2:15><b>Oriente</b>{{mOri}}</div>
  <div style="display:{{mOriF}}"><<of>></div>
 </div>
 <div style="display:{{mFicha}};flex-direction:column;gap:12px">
  <div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:40px;height:40px;border-radius:999px"><i:user:18></span><div style="flex:1;min-width:0"><b>Juan Pérez López</b><span class="sub2">C-000877 · Norte · Redes del Valle</span></div><<ac>></div>
  <span class="sgm" style="display:{{mTabs}}"><span class="{{p.ficha.cls}}" style="flex:1;text-align:center">Básica</span><span class="{{p.servicios.cls}}" style="flex:1;text-align:center">Servicios</span></span>
  <div style="display:{{p.ficha.v}}" class="mcd"><div class="ml"><span class="m2">Móvil</span><b>+502 5512-3344</b></div><div class="ml"><span class="m2">Correo</span><b>juan@example.com</b></div><div class="ml"><span class="m2">Dirección</span><b>4a calle 3-21 zona 1, Escuintla</b></div><div class="ml"><span class="m2">Zona</span><b>Escuintla centro · Escuintla</b></div></div>
  <div style="display:{{p.servicios.v}}" class="mcd"><div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">S-001203 · Hogar 20 Mbps</b><<ac>></div><span class="m2" style="font-size:12px">Internet · desde el 14 mar 2025</span></div><div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">S-000655 · TV Básica</b><<rt>></div><span class="m2" style="font-size:12px">IPTV · retirado</span></div></div>
  <div style="display:{{p.fuera.v}}"><<fu>></div>
  <div class="pn" style="font-size:12px;line-height:1.5;display:{{mPie}}">Sin saldos ni documentos: eso se ve en el panel de su servidor.</div>
 </div>
 <div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>
 <div style="display:{{p.sinalcance.v}};flex-direction:column"><<sin>></div>
</div>''', ini=vacio('dirx', 'Busca en los 4 servidores', 'Escribe al menos 3 letras y pulsa «Buscar».'),
       okb=alerta('ok', 'check', 'Completa.', 'Respondieron los 4 servidores.'),
       pab=alerta('wa', 'alerta', 'Falta Oriente.', 'Puede haber más clientes ahí.', '<button class="btn o sm" style="flex:0 0 auto">Reintentar</button>'),
       ok=chip('ok', 'check', 'Responde'),
       fn=''.join(T('<div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b class="el" style="flex:1"><<n>></b><<e>></div><span class="m2" style="font-size:12px"><<em>> · <<m>> · <<sv>></span><<g>></div>',
                    n=r[0], e=chip(*EG[r[3]]), em=r[4], m=(r[5] or 'zona ' + r[6]), sv=r[7], g=('<span class="grp1" style="align-self:flex-start">Misma ficha · 1</span>' if r[11] else '')) for r in RES['Norte']),
       fs=''.join(T('<div class="ml" style="gap:4px"><div style="display:flex;gap:8px;align-items:center"><b class="el" style="flex:1"><<n>></b><<e>></div><span class="m2" style="font-size:12px"><<em>> · <<m>> · <<sv>></span></div>',
                    n=r[0], e=chip(*EG[r[3]]), em=r[4], m=(r[5] or 'zona ' + r[6]), sv=r[7]) for r in RES['Sur']),
       of=alerta('wa', 'reloj', 'Oriente no respondió.', 'Sus clientes pueden estar ahí.'),
       ac=chip(*EG['activo']), rt=chip(*EG['retirado']),
       fu=alerta('wa', 'alerta', 'Ya no está en Internet Sur.', 'Sigue en Sur, en otra empresa. No se dice en cuál.'),
       sk=m_sk(5), sin=vacio('candado', 'Todavía no puedes buscar en otros servidores', 'Un administrador tiene que darte el permiso y el alcance.'))
MB_ACC = T('''<div class="cacc" style="display:{{mAccB}}"><button class="btn p"><i:bus:15>Buscar</button></div>
<div class="cacc" style="display:{{mAccF}}"><button class="btn o"><i:copiar2:15>Copiar código</button><button class="btn p"><i:ext:15>Abrir ficha</button></div>''')
LOG_MB = (EXTRA_T + " const p = st.p || 'resultados'; out.mt = ['ficha', 'servicios', 'fuera'].includes(p) ? 'Cliente' : 'Directorio'; out.ms = ['ficha', 'servicios', 'fuera'].includes(p) ? 'Vista rápida' : 'Buscar en todos los servidores';"
          " out.mBus = ['buscar', 'resultados', 'parcial', 'cargando'].includes(p) ? 'flex' : 'none'; out.mq = p === 'buscar' ? 'Nombre, teléfono o código…' : 'juan pérez';"
          " out.mRes = (p === 'resultados' || p === 'parcial') ? 'flex' : 'none'; out.mFicha = ['ficha', 'servicios', 'fuera'].includes(p) ? 'flex' : 'none';"
          " out.mTabs = (p === 'ficha' || p === 'servicios') ? 'flex' : 'none'; out.mPie = (p === 'ficha' || p === 'servicios') ? 'block' : 'none';"
          " out.mOri = p === 'parcial' ? " + JS(chip('wa', 'reloj', 'No responde')) + " : " + JS(chip('ok', 'check', 'Responde') + '<span class="m2" style="font-size:12px">· 0</span>') + ";"
          " out.mOriF = p === 'parcial' ? 'block' : 'none'; out.mAccB = ['buscar', 'resultados', 'parcial'].includes(p) ? 'flex' : 'none'; out.mAccF = (p === 'ficha' || p === 'servicios') ? 'flex' : 'none';")
tab_d('DirBuscadorMovil.dc.html', 'Buscador del directorio en el teléfono: buscar al pulsar, completa o falta un servidor, resultados por servidor, vista rápida a pantalla completa con Básica y Servicios (estado {"p":"buscar|resultados|parcial|ficha|servicios|fuera|cargando|sinalcance"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MB, MB_ACC, 'cli'),
      tlogic({'p': (['buscar', 'resultados', 'parcial', 'ficha', 'servicios', 'fuera', 'cargando', 'sinalcance'], 'resultados')}, None, LOG_MB), movil=True)


# =====================================================================================
# 5 · DirZonas · Ajustes › Clientes y portal › Zonas (municipio)
# =====================================================================================
ZONAS = [('Escuintla centro', 'Escuintla', 'Redes del Valle'), ('Puerto San José', 'San José', '—'), ('Santa Lucía', 'Santa Lucía Cotzumalguapa', 'Redes del Valle'),
         ('Mercado central', None, '—'), ('Colonia Las Flores', None, 'Fibra Norte'), ('Masagua', 'Masagua', 'Fibra Norte')]
CZ = 'minmax(0,1.3fr) minmax(0,1.3fr) minmax(0,1fr) 40px'
FILAS_Z = ''.join(T('<div class="lr <<o>>" style="grid-template-columns:<<c>>"><b class="el"><<n>></b><span><<m>></span><span class="m2"><<e>></span><button class="ib" aria-label="Más acciones" title="Más acciones"><i:puntos:16></button></div>',
                    o='on' if n == 'Mercado central' else '', c=CZ, n=n, m=(m if m else '<span class="b wa"><i:alerta:12>Sin municipio</span>'), e=e) for n, m, e in ZONAS)


def form_zona(edit=False, conflicto=False):
    top = alerta('er', 'alerta', 'No se guardó: otra persona cambió esta zona hace un momento.', 'Tus cambios siguen aquí. Vuelve a cargar para ver los de la otra persona.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Volver a cargar</button>') if conflicto else ''
    return (top + campo2('Nombre', 'Mercado central' if edit else '~Ej.: Colonia El Esfuerzo', True, 'Como la conocen tus técnicos y cobradores.')
            + campo2('Municipio', 'Escuintla' if edit else '~Ej.: Escuintla', False, 'Opcional. Sirve para distinguir a dos clientes con el mismo nombre en el directorio de clientes. Escríbelo como se llama oficialmente.')
            + campo2('Empresa sugerida', 'Sin sugerencia (empresa activa)', False, 'El servicio nuevo de un cliente de esta zona toma esta empresa.', cls='sel')
            + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px;line-height:1.5">El municipio nunca se saca de la dirección: solo de aquí.</span></div>'))


PIE_Z = '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:guardar:15>Guardar</button>'
P_ZN = lado('m', 'nueva', 'mas1', 'nf', 'Nueva zona', EMP, form_zona(), PIE_Z, 460)
P_ZE = lado('m', 'editar', 'editar', 'nf', 'Editar «Mercado central»', 'versión 2', form_zona(True), PIE_Z, 460)
P_Z9 = lado('m', 'e409', 'editar', 'nf', 'Editar «Mercado central»', 'versión 2', form_zona(True, True), PIE_Z, 460)
v_z, lv_z = velo('m', ['nueva', 'editar', 'e409'])
CARD_Z = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:17px">Zonas</b><div class="m2">Los sectores donde están tus clientes, con su municipio</div></div><button class="btn p" style="display:{{pmB}}"><i:mas1:15>Nueva zona</button><<ay>></div>
 <div style="padding:0 18px 12px;flex:0 0 auto;display:{{okB}}"><<al>></div>
 <<lec>>
 <<lst>>
</section>''', ay=AYUDA_B, al=alerta('wa', 'alerta', '2 zonas sin municipio.', 'En el directorio de clientes, sus clientes se muestran solo con el nombre de la zona.'),
             lec=lectura('Crear y editar zonas necesita los permisos «zonas.crear» y «zonas.editar».'),
             lst=bloque_lista(CZ, ['Zona', 'Municipio', 'Empresa sugerida', ''], FILAS_Z,
                              vacio('zona', 'Todavía no hay zonas', 'Crea la primera para ordenar a tus clientes por sector.', '<button class="btn p"><i:mas1:15>Nueva zona</button>'),
                              'No se pudieron leer las zonas.', 'No se muestra ninguna hasta leerlas.', 6))
ISLA_Z = isla('m.guardado.v', '<span class="ok"><i:check:16></span><span>Guardado · «Mercado central» ahora es de <b>Escuintla</b></span><span class="bt o"><i:deshacer:14>Deshacer</span>')
PREG_Z = [
    ('Dónde van las zonas', 'Hoy el panel no tiene una pantalla de zonas: solo se elige la empresa sugerida en Ajustes › Empresas.',
     'una entrada «Zonas» en Ajustes › Clientes y portal, con nombre, municipio y empresa sugerida.'),
    ('Municipio libre o de una lista', 'La API lo guarda como texto libre (hasta 100 letras).',
     'texto libre ahora; una lista de los 340 municipios de Guatemala quedaría para después, si se repiten errores de escritura.'),
]
NOTA_Z = notas(pila([('Ventanas e islas', 'm', [('no', 'Pantalla'), ('nueva', 'Nueva'), ('editar', 'Editar'), ('e409', '409'), ('guardado', 'Guardado')]),
                     ('Datos', 'e', E_NOTA), ('Permiso', 'pm', PM_NOTA)], 300)
               + preguntas(PREG_Z, 'left:130px;top:150px;width:440px'))
tab_d('DirZonas.dc.html', 'Ajustes › Clientes y portal › Zonas: lista con el municipio de cada zona y aviso de las que no lo tienen, nueva y editar en panel lateral con «Municipio» (opcional) y empresa sugerida, 409',
      marco_d('Zonas', ['Ajustes', 'Clientes y portal', 'Zonas'], CARD_Z, v_z + P_ZN + P_ZE + P_Z9 + ISLA_Z + NOTA_Z),
      tlogic({'m': (['no', 'nueva', 'editar', 'e409', 'guardado'], 'no'), 'e': E_IDS, 'pm': PM_IDS}, None, EXTRA_T + lv_z))

MZ = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{p.lista.v}};flex-direction:column;gap:12px"><<al>><div class="mcd"><<fz>></div></div>
 <div style="display:{{p.form.v}};flex-direction:column;gap:14px"><<fm>></div>
 <div style="display:{{p.vacio.v}};flex-direction:column"><<v>></div>
 <div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
</div>''', al=alerta('wa', 'alerta', '2 zonas sin municipio.', ''),
       fz=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b><<n>></b><span class="sub2"><<m>></span></div><i:der:15:#94A3B8></div>', n=n, m=(m or 'Sin municipio')) for n, m, _e in ZONAS),
       fm=form_zona(True), v=vacio('zona', 'Todavía no hay zonas', 'Crea la primera.'), er=m_err('No se pudieron leer las zonas.', 'No se muestra ninguna hasta leerlas.'))
MZ_ACC = T('''<div class="cacc" style="display:{{p.lista.v}}"><button class="btn p"><i:mas1:15>Nueva zona</button></div>
<div class="cacc" style="display:{{p.form.v}}"><button class="btn p"><i:guardar:15>Guardar</button></div>''')
tab_d('DirZonasMovil.dc.html', 'Zonas en el teléfono: lista con municipio y editar a pantalla completa (estado {"p":"lista|form|vacio|error"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MZ, MZ_ACC, 'mas'),
      tlogic({'p': (['lista', 'form', 'vacio', 'error'], 'lista')}, None,
             EXTRA_T + " const p = st.p || 'lista'; out.mt = p === 'form' ? 'Editar zona' : 'Zonas'; out.ms = p === 'form' ? 'Mercado central' : 'Ajustes · Clientes y portal';"), movil=True)


# =====================================================================================
# canvas.json: página «Directorio de clientes (propuesta 26 dic, pendiente de aprobar)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'directorio_1226'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Directorio de clientes (propuesta 26 dic, pendiente de aprobar)'})
    d['notes']['tituloDirectorio1226'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Directorio de clientes entre varios Argos · propuesta (26 dic): buscador, servidores, quién puede buscar, compartir y zonas con municipio', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloDirectorio1226' not in d['noteOrder']:
        d['noteOrder'].append('tituloDirectorio1226')
    pares = [('DirBuscador.dc.html', 'DirBuscadorMovil.dc.html'), ('DirServidores.dc.html', 'DirServidoresMovil.dc.html'),
             ('DirAlcance.dc.html', 'DirAlcanceMovil.dc.html'), ('DirCompartir.dc.html', 'DirCompartirMovil.dc.html'), ('DirZonas.dc.html', 'DirZonasMovil.dc.html')]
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
