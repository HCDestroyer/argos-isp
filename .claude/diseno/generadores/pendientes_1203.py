# Pendientes de aprobación · 3 dic 2026 (propuesta de A4; NADA de esto es regla hasta que el PM lo apruebe).
# Tres pantallas nuevas del panel, en el orden de prioridad del líder, dibujadas con el sistema visual aprobado
# (auditoria-2026-11-30.md: paleta viva con ícono + texto + color, pestañas segmentadas dentro de la tarjeta, un solo
# nivel de tarjeta, confirmación de 4 niveles, formularios largos en página o panel lateral) y la isla dinámica
# (tableros IslaDinamica*), más el encabezado de dos cápsulas y la navegación-cápsula del teléfono (PM, 3 dic 2026).
#
#   1 · Importar desde otro sistema (/configuracion/importar): Mikrowisp, SmartISP (volcado) y WispHub (API).
#       Contrato: .claude/integration/contratos/importar-otros.md (rama agente/a6-importar-otros, PR #377).
#       Pend1203ImportarConexion    1 Origen + 2 Conexión (WispHub: URL, clave, Probar, Traer facturas desde, CSV de saldos)
#       Pend1203ImportarRevisar     3 Vista previa en seco: resumen, routers y claves PPPoE, mismo DPI o NIT, saldos, diferencias
#       Pend1203ImportarProgreso    4 Importar: avance en la isla dinámica (sigue al cambiar de pantalla)
#       Pend1203ImportarResultado   5 Resultado: claves del router, pendientes y claves_nuevas
#       Pend1203ImportarMovil       los pasos en el teléfono
#   2 · Tarjeta «Equipo» en la ficha del servicio (contratos/equipos-olt-acs.md §10, TR-069 de SmartOLT).
#       Pend1203Equipo              fuente, modelo, genérica, capacidades, Wi-Fi por banda, problemas, historial 24 h
#       Pend1203EquipoAcciones      cambiar Wi-Fi, reiniciar, restaurar (nivel 3), volver a aplicar, usuario y clave de la ONU,
#                                   equipos conectados, 429
#       Pend1203EquipoMovil         teléfono
#   3 · Antenas y puntos de acceso en Red › Red de acceso (contratos/antenas.md, rama agente/a1-antenas, PR #376).
#       Pend1203PuntosAcceso        puertos PON y antenas lado a lado: router, tipo, rango con ocupación, servicios
#       Pend1203AntenaForm          formulario de la antena en panel lateral (crear, editar con isla, 409)
#       Pend1203AntenaMover         «Mover a otro router»: rango, IP pública, 422 no caben / red en uso, avance en la isla
#       Pend1203AntenaMovimiento    resumen del movimiento («IP pública pendiente», fallidos) e historial del punto
#       Pend1203AntenasMovil        teléfono
# Uso: python3 pendientes_1203.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 pendientes_1203.py
# Escribe los tableros en ../tableros (preview 1280 o 390) y los registra en canvas.json, página «Pendientes de aprobación · 3 dic».
import os
import json
_GEN = os.path.dirname(os.path.abspath(__file__))
# lo común de smartolt_importar.py (pend_base, conta_plan, paleta viva, pestañas segmentadas, alertas, modal de confirmación)
exec(open(os.path.join(_GEN, 'smartolt_importar.py')).read().split('# =====================================================================================\n# Datos de ejemplo')[0])

for _k, _v in {
    'antena': '<path d="M12 12v9M8 21h8"/><path d="M8.5 8.5a5 5 0 0 1 7 0M5.6 5.6a9 9 0 0 1 12.8 0"/><circle cx="12" cy="11" r="1.4"/>',
    'wifi': '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.6a10 10 0 0 1 14 0M8.5 16.2a5 5 0 0 1 7 0"/><path d="M12 20h.01"/>',
    'onu': '<rect x="3" y="8" width="18" height="10" rx="2"/><path d="M7 13h.01M11 13h.01M8 8 6 4M16 8l2-4"/>',
    'subir': '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v3h16v-3"/>',
    'llave': '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
    'externo': '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
    'reinicio': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    'fabrica': '<path d="M3 21V10l6 4V10l6 4V6l6-3v18z"/>',
    'tv': '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="m8 2 4 4 4-4M8 21h8"/>',
    'lan': '<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M8 16v4M16 16v4M8 9h.01M12 9h.01M16 9h.01"/>',
    'tel': '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    'mover': '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    'hist2': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    'docs': '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13h6M9 17h4"/>',
    'csv': '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M8 13h8M8 17h8M12 11v8"/>',
    'servidor': '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    'bd': '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    'nube': '<path d="M7 18a5 5 0 0 1-.6-9.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/>',
    'personas': '<circle cx="9" cy="8" r="3.5"/><path d="M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M21 20a6 6 0 0 0-4-5.6"/>',
    'candado': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    'mapa': '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
    'brujula': '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    'pausa': '<path d="M9 5v14M15 5v14"/>',
    'menos': '<path d="M5 12h14"/>',
    'edit': '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    'saldo': '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h4.5a1.5 1.5 0 0 1 0 3H10a1.5 1.5 0 0 0 0 3h5"/>',
}.items():
    ic.setdefault(_k, _v)

EMPRESA = 'Redes del Valle'

# ------------------------------------------------------------------ piezas nuevas (claro y oscuro)
CSS12 = '''
/* encabezado de dos cápsulas de vidrio (PM, 3 dic 2026) */
.capx{display:flex;align-items:center;gap:2px;height:44px;padding:0 4px;border-radius:999px;background:rgba(255,255,255,.72);backdrop-filter:blur(14px);border:1px solid rgba(230,232,240,.9);box-shadow:0 6px 20px rgba(15,23,42,.07)}
.capx .cb{display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:600;color:#334155;white-space:nowrap;position:relative}
.capx .cb.vd{background:#15803D;color:#fff}
.capx .cb.ic{width:36px;padding:0;justify-content:center}
.capx .cb .pt{position:absolute;top:7px;right:7px;width:7px;height:7px;border-radius:999px;border:2px solid #fff}
.capx .bus{width:210px;color:#94A3B8;font-weight:500}
.capx .av{width:34px;height:34px;padding:0;justify-content:center;background:#E0E7FF;color:#3730A3;font-weight:700}
.osc .capx{background:rgba(18,24,40,.75);border-color:#222A40}.osc .capx .cb{color:#CBD5E1}.osc .capx .cb.vd{background:#22C55E;color:#052E16}
.osc .capx .av{background:#1E2440;color:#C7D2FE}.osc .capx .cb .pt{border-color:#121828}
/* isla dinámica (tableros IslaDinamica*) */
.idn{position:absolute;left:50%;transform:translateX(-50%);bottom:26px;z-index:7;background:#0F172A;color:#F8FAFC;border-radius:999px;height:52px;padding:0 8px 0 22px;display:flex;align-items:center;gap:14px;box-shadow:0 12px 32px rgba(15,23,42,.28);font-size:14px;white-space:nowrap}
.idn .bt{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px;border-radius:999px;background:#1E293B;color:#F8FAFC;font-weight:600;font-size:13.5px}
.idn .bt.p{background:#4F46E5}.idn .bt.o{background:transparent;border:1px solid #334155}
.idn .barr{width:150px;height:6px;background:#334155;border-radius:99px;overflow:hidden}.idn .barr i{display:block;height:100%;background:#22D3EE;border-radius:99px}
.idn .dt{width:8px;height:8px;border-radius:999px;background:#F59E0B;flex:0 0 auto}
.idn .ok{color:#4ADE80}.idn .er{color:#F87171}
.idn small{color:#94A3B8;font-size:12.5px}
/* tarjeta-opción grande (origen) */
.orig{flex:1;min-width:0;display:flex;gap:12px;align-items:flex-start;padding:14px;border-radius:14px;border:1.5px solid #E2E8F0;background:#fff;cursor:pointer}
.orig.on{border-color:#4F46E5;background:#EEF2FF;box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.orig b{display:block;font-size:14.5px}.orig small{display:block;font-size:12px;color:#64748B;line-height:1.4;margin-top:2px}
.orig .rd{width:18px;height:18px;border-radius:999px;border:2px solid #CBD5E1;flex:0 0 auto;margin-top:2px}.orig.on .rd{border:6px solid #4F46E5}
.osc .orig{background:#0F1424;border-color:#2A3350}.osc .orig.on{background:#1E2440;border-color:#818CF8}.osc .orig small{color:#94A3B8}.osc .orig.on .rd{border-color:#818CF8}
/* zona para soltar un archivo */
.drop{border:1.5px dashed #CBD5E1;border-radius:14px;padding:16px;display:flex;gap:12px;align-items:center;background:#F8FAFC}
.osc .drop{background:#0F1424;border-color:#2A3350}
/* barra de ocupación de un rango */
.ocu{display:flex;flex-direction:column;gap:4px;min-width:0}
.ocu .br{height:6px;border-radius:99px;background:#E7EAEE;overflow:hidden}.ocu .br i{display:block;height:100%;border-radius:99px;background:#22C55E}
.ocu .br i.wa{background:#F59E0B}.ocu .br i.er{background:#EF4444}
.ocu small{font-size:11.5px;color:#64748B;font-variant-numeric:tabular-nums}
.osc .ocu .br{background:#222A40}.osc .ocu small{color:#94A3B8}
/* línea de 24 h */
.l24{display:flex;height:22px;border-radius:8px;overflow:hidden;gap:1px;background:#E7EAEE}
.l24 i{display:block;height:100%}.l24 .ok{background:#22C55E}.l24 .er{background:#EF4444}.l24 .wa{background:#F59E0B}.l24 .ne{background:#CBD5E1}
.osc .l24{background:#222A40}.osc .l24 .ok{background:#4ADE80}.osc .l24 .er{background:#F87171}.osc .l24 .wa{background:#FBBF24}
.hh{display:flex;justify-content:space-between;font-size:11px;color:#94A3B8;font-variant-numeric:tabular-nums}
/* fila de problema / fila genérica de lista sin caja */
.pr{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #F1F5F9;font-size:13px;line-height:1.45}
.pr:first-child{border-top:0}
.pr .ai{width:24px;height:24px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.osc .pr{border-color:#1A2235}
/* capacidades */
.cap{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#F1F5F9;color:#334155;font-size:12px;font-weight:600;white-space:nowrap}
.cap.no{background:transparent;border:1px dashed #CBD5E1;color:#94A3B8;text-decoration:line-through}
.osc .cap{background:#1E2440;color:#CBD5E1}.osc .cap.no{background:transparent;border-color:#334155;color:#64748B}
/* menú desplegable */
.mnu{position:absolute;flex-direction:column;background:#fff;border:1px solid #E7EAEE;border-radius:14px;box-shadow:0 16px 36px -8px rgba(16,24,40,.25);padding:6px;width:320px;z-index:6}
.mnu .mi{display:flex;gap:10px;padding:9px 10px;border-radius:10px;font-size:13.5px;font-weight:600;align-items:flex-start;color:#0F172A}
.mnu .mi small{display:block;font-weight:500;font-size:12px;color:#64748B}
.mnu .mi.rj{color:#B91C1C}.mnu .mi.off{color:#94A3B8}.mnu .mi.off small{color:#94A3B8}
.mnu hr{border:0;border-top:1px solid #F1F5F9;margin:4px 6px}
.osc .mnu{background:#121828;border-color:#2A3350}.osc .mnu .mi{color:#E2E8F0}.osc .mnu .mi.rj{color:#F87171}.osc .mnu .mi.off,.osc .mnu .mi.off small{color:#64748B}.osc .mnu hr{border-color:#222A40}
/* panel lateral */
.lado{position:absolute;right:16px;top:16px;bottom:16px;border-radius:22px;z-index:9;display:flex;flex-direction:column;overflow:hidden}
/* campos con error */
.in.err{border-color:#EF4444;box-shadow:0 0 0 3px rgba(239,68,68,.12)}
.erm{font-size:12px;color:#B91C1C;margin-top:5px;display:flex;gap:5px;align-items:center}
.osc .erm{color:#F87171}.osc .in.err{border-color:#F87171}
.cnt2{font-size:11.5px;color:#94A3B8;font-variant-numeric:tabular-nums;margin-left:auto}
/* teléfono: navegación y acción en cápsulas flotantes (MarcoMovil, PM 3 dic) */
.mfr{height:100%;display:flex;flex-direction:column;position:relative}
.mfr .mcont{flex:1;min-height:0;overflow:auto;padding:0 12px 150px;display:flex;flex-direction:column;gap:10px}
.mfr .mcont>*{flex:0 0 auto}
.cnav{position:absolute;left:50%;transform:translateX(-50%);bottom:12px;display:flex;gap:2px;padding:5px;border-radius:999px;background:rgba(255,255,255,.86);backdrop-filter:blur(14px);border:1px solid #E6E8F0;box-shadow:0 10px 30px rgba(15,23,42,.14);z-index:6}
.cnav span{width:54px;height:46px;border-radius:999px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-size:10px;font-weight:600;color:#64748B;position:relative}
.cnav span.on{color:#4338CA;background:#EEF2FF}.cnav span.vd{color:#fff;background:#15803D}
.cnav .pt{position:absolute;top:6px;right:14px;width:7px;height:7px;border-radius:999px;background:#06B6D4}
.cacc{position:absolute;left:12px;right:12px;bottom:74px;display:flex;gap:8px;z-index:6}
.cacc .btn{flex:1;justify-content:center;height:48px;font-size:14.5px;box-shadow:0 10px 24px rgba(15,23,42,.18)}
.cacc .btn.o{flex:0 0 auto;background:#fff}
.mcd{background:#fff;border:1px solid #E7EAEE;border-radius:18px;display:flex;flex-direction:column;overflow:hidden}
.mcd .ml:last-child{border-bottom:0}
.idn.m{bottom:132px;height:48px;font-size:13.5px;padding:0 6px 0 16px}
.osc .cnav{background:rgba(18,24,40,.85);border-color:#222A40}.osc .cnav span{color:#94A3B8}.osc .cnav span.on{background:#1E2440;color:#C7D2FE}
.osc .cacc .btn.o{background:#121828!important}
.osc .mcd{background:#121828;border-color:#222A40}
/* filas de tabla compactas */
.tr{display:grid;gap:12px;padding:11px 18px;border-bottom:1px solid #F1F5F9;align-items:center;font-size:13px;min-width:0}
.tr.on{background:#F5F7FF;box-shadow:inset 3px 0 0 #4F46E5}
.osc .tr{border-color:#1A2235}.osc .tr.on{background:#18213A;box-shadow:inset 3px 0 0 #818CF8}
.ped{font-size:11.5px;font-weight:600;color:#6D28D9;background:#F5F3FF;border-radius:6px;padding:1px 6px;white-space:nowrap}
.osc .ped{background:#2A2145;color:#C4B5FD}
.kpi2{background:#F3F5F7;border-radius:12px;padding:10px 14px;display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}
.kpi2 span{font-size:12px;color:#64748B;display:flex;align-items:center;gap:6px}.kpi2 b{font-size:22px;font-variant-numeric:tabular-nums}
.osc .kpi2{background:#0F1424}.osc .kpi2 span{color:#94A3B8}
'''
CSSX = CSS_ALL + CSS12

# encabezado: dos cápsulas (izquierda «lo que haces», derecha «lo que vigilas»)
HEADER = T('''<header style="position:absolute;left:108px;right:16px;top:16px;height:44px;display:flex;align-items:center;gap:10px;z-index:2">
 <div class="capx"><span class="cb bus"><i:bus:16>Buscar…<span style="margin-left:auto;font-size:11px">Ctrl K</span></span><span class="cb vd"><i:cob:16>Cobrar</span><span class="cb"><i:cli:16>Cliente</span><span class="cb ic" title="Más accesos"><i:mas:18></span></div>
 <span style="flex:1"></span>
 <div class="capx"><span class="cb ic" title="Caja"><i:caja:18><span class="pt" style="background:#16A34A"></span></span><span class="cb ic" title="Sistema"><i:sis:18><span class="pt" style="background:#F59E0B"></span></span><span class="cb ic" title="Avisos"><i:not:18><span class="pt" style="background:#06B6D4"></span></span><span class="cb av">AC</span></div>
</header>''')


def pie(resumen, botones):
    return T('<div class="pf"><span class="m2" style="flex:1;font-size:12.5px;min-width:0"><<r>></span><<b>></div>', r=resumen, b=botones)


def cab(titulo, sub, der=''):
    return T('<div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:16px"><<t>></b><div class="m2"><<s>></div></div><<d>></div>', t=titulo, s=sub, d=der)


def ped(txt='API pendiente'):
    """Marca violeta: lo dibujado necesita API que todavía no existe (pedido en decisiones-pm.md)."""
    return T('<span class="ped" title="Necesita API nueva">◆ <<t>></span>', t=txt)


def idn(contenido, st='', cls=''):
    return T('<div class="idn <<c>>" role="status" aria-live="polite" style="<<s>>"><<x>></div>', c=cls, s=st, x=contenido)


def ocu(pct, txt, cls=''):
    return T('<div class="ocu"><div class="br"><i class="<<c>>" style="width:<<p>>%"></i></div><small><<t>></small></div>', p=pct, c=cls, t=txt)


def prob(cls, ico, tit, txt, acc=''):
    bgs = {'er': ('#FEE2E2', '#B91C1C'), 'wa': ('#FEF3C7', '#B45309'), 'cy': ('#E0F2FE', '#0369A1'), 'ok': ('#DCFCE7', '#15803D'), 'ne': ('#F1F5F9', '#475569')}[cls]
    return T('<div class="pr"><span class="ai ico <<c>>" style="width:24px;height:24px"><i:<<i>>:13></span><div style="flex:1;min-width:0"><b><<t>></b> <span class="m2"><<x>></span></div><<a>></div>', c=cls, i=ico, t=tit, x=txt, a=acc)


def lado(gid, mid, ico, icls, tit, sub, cuerpo, pie_, w=480):
    return T('''<aside class="isla lado" role="dialog" aria-label="<<t>>" style="display:{{<<g>>.<<m>>.v}};width:<<w>>px">
 <div class="ph2"><span class="ico <<ic>>"><i:<<i>>:18></span><div style="flex:1;min-width:0"><b style="font-size:17px"><<t>></b><div class="m2"><<s>></div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:14px;position:relative"><<b>></div>
 <div class="pf"><<p>></div>
</aside>''', g=gid, m=mid, w=w, ic=icls, i=ico, t=tit, s=sub, b=cuerpo, p=pie_)


def modal(gid, mid, icls, ico, tit, cuerpo, pie_, w=520):
    """Ventana corta (ConfirmacionModal / AccionMotivoModal): título en pregunta, resumen en pares, consecuencia, botón con el verbo."""
    return T('''<div class="md" role="dialog" aria-label="<<t>>" style="display:{{<<g>>.<<m>>.v}};width:<<w>>px">
 <div class="mh"><span class="ico <<ic>>" style="width:40px;height:40px;border-radius:12px"><i:<<i>>:19></span><div style="flex:1;min-width:0;padding-top:8px"><b style="font-size:16.5px"><<t>></b></div><button class="ib" aria-label="Cerrar"><i:cerrar:16></button></div>
 <div class="mb"><<b>></div>
 <div class="mf"><<p>></div>
</div>''', g=gid, m=mid, w=w, ic=icls, i=ico, t=tit, b=cuerpo, p=pie_)


def res2(pares):
    return '<div class="res2">' + ''.join(T('<span><<a>></span><b><<b>></b>', a=a, b=b) for a, b in pares) + '</div>'


def velo(gid, ids):
    """Velo oscuro cuando el grupo gid está en alguno de ids."""
    return T('<div class="velo2" style="display:{{velo_<<g>>}}"></div>', g=gid), ("out.velo_%s = %s.some((i) => out.%s[i] && out.%s[i].v === 'flex') ? 'block' : 'none';" % (gid, JS(ids), gid, gid))


def nota(titulo, grupo, items, st):
    return nota_estados(titulo, grupo, items, st)


def mfr(top, cuerpo, acc='', nav='dia', extra=''):
    navs = [('home', 'Inicio', ''), ('cli', 'Clientes', ''), ('cob', 'Cobrar', 'vd'), ('not', 'Avisos', 'pt'), ('mas', 'Más', '')]
    n = '<nav class="cnav" aria-label="Navegación">' + ''.join(T('<span class="<<c>>"><i:<<i>>:19><<t>><<p>></span>', c=('on' if k == nav else ('vd' if c_ == 'vd' else '')), i=k, t=t_, p=('<i class="pt"></i>' if c_ == 'pt' else '')) for k, t_, c_ in navs) + '</nav>'
    return T('<div class="mfr"><<t>><div class="mcont"><<c>></div><<a>><<e>><<n>></div>', t=top, c=cuerpo, a=acc, e=extra, n=n)


def write_1280(fn):
    p = os.path.join(SALIDA, fn)
    t = open(p).read().replace('"width":1440', '"width":1280')
    open(p, 'w').write(t)


BOARDS = []


def tablero(fn, titulo, cuerpo, lg, css='', movil=False, h=900):
    if movil:
        pmbuild(fn, titulo, cuerpo, lg, CSSX + css)
    else:
        pbuild(fn, titulo, cuerpo, lg, h, CSSX + css)
        write_1280(fn)
    BOARDS.append((fn, titulo, movil))


def pasos_lat(lista, actual, extra=''):
    out = ''
    for i, (t_, s_) in enumerate(lista, 1):
        cls = 'on' if i == actual else ('ok' if i < actual else '')
        num = T('<i:check:14>') if i < actual else str(i)
        out += T('<div class="stp <<c>>"><span class="n"><<n>></span><div style="min-width:0"><b><<t>></b><small><<s>></small></div></div>', c=cls, n=num, t=t_, s=s_)
    return T('<aside class="isla pan" style="width:244px;flex:0 0 auto;padding:12px;gap:2px"><<p>><div style="flex:1"></div><<e>></aside>', p=out, e=extra)


# =====================================================================================
# 1 · IMPORTAR DESDE OTRO SISTEMA
# =====================================================================================
PASOS_IMP = [('Origen', 'De qué sistema vienes'), ('Conexión', 'Archivo o clave de API'), ('Vista previa', 'En seco: no se guarda nada'),
             ('Importar', 'Todo o nada'), ('Resultado', 'Claves PPPoE y lo que falta')]
MIGAS_IMP = ['Ajustes', 'Importar datos', 'Desde otro sistema']
NADA = T('<div class="pn" style="gap:6px"><div class="mini">Antes de importar</div><div style="font-size:12.5px;line-height:1.45">Agrega tus <b>routers</b> a Argos (túnel WireGuard y API REST con permiso <span class="mono" style="font-size:11.5px">sensitive</span>): así cada clave PPPoE se toma del router y nadie se desconecta.</div><button class="lnk" style="align-self:flex-start">Ir a Routers</button></div>'
         '<div class="m2" style="font-size:12px;display:flex;gap:6px;padding:10px 6px 2px"><i:escudo:14>Argos solo lee el sistema anterior y los routers. Nunca escribe en ellos.</div>')


def imp_head(der=''):
    return head('Importar desde otro sistema', 'Trae clientes, servicios, planes, facturas y pagos a <b style="color:#0F172A">' + EMPRESA + '</b>. Antes de guardar ves la vista previa.',
                '<button class="btn g"><i:hist:15>Corridas anteriores</button>' + der + TEMA_HINT, 'Ayuda: importar desde otro sistema')


def imp_wizard(actual, contenido, over=''):
    cuerpo = imp_head() + T('<div style="flex:1;min-height:0;display:flex;gap:12px"><<l>><<c>></div>', l=pasos_lat(PASOS_IMP, actual, NADA if actual < 4 else ''), c=contenido)
    return shell2('aj', MIGAS_IMP, cuerpo, over)


ORIGENES = [('mw', 'bd', 'Mikrowisp', 'Volcado de la base (.sql). Trae claves PPPoE, pagos y promesas.'),
            ('si', 'bd', 'SmartISP', 'Volcado de la base (.sql). Las claves PPPoE vienen cifradas: se toman del router.'),
            ('wh', 'nube', 'WispHub', 'Por su API, con una clave. Sin pagos sueltos, promesas ni redes.')]
orig_html = '<div style="display:flex;gap:10px">' + ''.join(T('<div class="orig {{o.<<k>>.cls}}" onClick="{{o.<<k>>.ir}}"><span class="rd"></span><span class="ico ne" style="width:36px;height:36px;border-radius:11px"><i:<<i>>:17></span><div style="min-width:0"><b><<n>></b><small><<d>></small></div></div>', k=k, i=i, n=n, d=d) for k, i, n, d in ORIGENES) + '</div>'

AYUDA_WH = ('Cree en WispHub un usuario de personal solo para Argos con los permisos «Lista de Clientes», «Lista de Facturas», «Formas de Pagos Facturas», '
            '«Planes de Internet» y «Agregar Registros» (WispHub lo exige para leer el detalle de los planes), y genere con él la clave de API («Generar Mi APIKey» en la Lista de Personal). '
            'WispHub permite una sola clave por empresa y la muestra una sola vez. Argos solo lee: nunca escribe en WispHub.')

prueba = T('''<div style="display:{{pr.nada.v}};align-items:center;gap:8px" class="m2"><i:info:14>Prueba la conexión antes de seguir: lee 1 servicio de WispHub.</div>
<div style="display:{{pr.ok.v}};align-items:center;gap:8px"><<ok>><span class="m2">Conectado: <b class="num" style="color:#0F172A">1,341</b> servicios en 0.8 s · hoy 10:12</span></div>
<div style="display:{{pr.e401.v}};align-items:center;gap:8px;flex-wrap:wrap"><<e1>><span class="m2">WispHub dice que la clave de API no es válida (401). Revisa que la copiaste completa.</span></div>
<div style="display:{{pr.e403.v}};align-items:center;gap:8px;flex-wrap:wrap"><<e3>><span class="m2">Al usuario de la clave le falta el permiso <b style="color:#0F172A">«Lista de Facturas»</b> de WispHub (403).</span></div>''',
           ok=chip('ok', 'check', 'Conectado'), e1=chip('er', 'x', 'Clave no válida'), e3=chip('wa', 'candado', 'Falta un permiso'))

con_wh = T('''<div style="display:{{o.wh.v}};flex-direction:column;gap:14px">
 <div class="g2"><<url>><div><div class="lb">Clave de API<span class=req>*</span></div><div class="in" style="display:{{pr.ok.v}}"><i:candado:16:#94A3B8><span style="color:#64748B">Guardada · no se vuelve a mostrar</span><button class="lnk" style="margin-left:auto">Cambiar</button></div><div class="in ph" style="display:{{pr.okNo.v}}"><i:candado:16:#94A3B8>Pega la clave de WispHub</div></div></div>
 <<ayuda>>
 <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><button class="btn o"><i:rayo:15>Probar</button><<prueba>></div>
 <div class="sx" style="padding-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:14px">
  <<desde>>
  <div><div class="lb">Saldos a favor <span class="m2" style="font-weight:500">· opcional</span></div><div class="drop" style="padding:10px 12px"><i:csv:18:#64748B><div style="flex:1;min-width:0;font-size:12.5px"><b style="display:block">saldos-a-favor.csv</b><span class="m2">37 filas · id_servicio y saldo_a_favor</span></div><button class="lnk">Quitar</button></div><div class="ay">WispHub no los distingue: súbelos tú. Nunca se adivinan. <button class="lnk" style="font-size:12px">Descargar plantilla</button></div></div>
 </div>
 <div class="sx" style="padding-top:14px;display:flex;flex-direction:column;gap:8px">
  <div class="lb" style="margin:0">Redes IPv4 de los routers</div>
  <div style="display:flex;gap:10px"><div class="orig on" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Usar las redes que ya tiene cada router en Argos</b><small>Recomendado. WispHub no publica las redes.</small></div></div><div class="orig" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Inferir redes /24 de las IP de los servicios</b><small>Cada red inferida sale como aviso en la vista previa.</small></div></div></div>
  <div class="m2" style="font-size:12.5px;display:flex;gap:6px;align-items:center"><i:info:14>No disponible en WispHub: pagos sueltos (entra uno por factura cobrada), promesas y redes.</div>
 </div>
</div>''', url=campo('URL de la API', 'https://api.wisphub.net', True, '', 'Cambia solo si WispHub te dio otra.', 'nube'), ayuda=alerta('cy', 'info', 'Cómo sacar la clave.', AYUDA_WH),
           prueba=prueba, desde=campo('Traer facturas desde', '1 mar 2019', True, 'sel', 'De fábrica: la instalación más antigua (14 mar 2019). Se leen por meses.', 'cal'))


def con_sql(k, nombre, archivo, extra):
    return T('''<div style="display:{{o.<<k>>.v}};flex-direction:column;gap:14px">
 <div class="drop"><span class="ico ne" style="width:40px;height:40px"><i:subir:18></span><div style="flex:1;min-width:0"><b style="font-size:14px">Sube el volcado de <<n>> (.sql o .sql.gz)</b><div class="m2">Hasta 2 GB. Se guarda en el almacenamiento compartido, nunca en un servidor.</div></div><button class="btn o">Elegir archivo</button></div>
 <div class="pn" style="flex-direction:row;align-items:center;gap:12px"><span class="ico ok" style="width:34px;height:34px;border-radius:10px"><i:check:16></span><div style="flex:1;min-width:0"><b class="mono" style="font-size:13px"><<a>></b><div class="m2">Leído: 1,341 servicios, 9,812 facturas · subido hoy 10:02</div></div><button class="lnk">Cambiar</button></div>
 <<x>>
</div>''', k=k, n=nombre, a=archivo, x=extra)


con_mw = con_sql('mw', 'Mikrowisp', 'mikrowisp-2026-12-01.sql.gz · 184 MB', alerta('ok', 'llave', 'Las claves PPPoE vienen en el volcado.', 'Igual se comparan con el router si ya está agregado.'))
con_si = con_sql('si', 'SmartISP', 'smartisp-2026-12-01.sql.gz · 212 MB',
                 alerta('cy', 'llave', 'Las claves PPPoE de SmartISP vienen cifradas.', 'Se toman del <b>/ppp secret</b> de cada router ya agregado. La API de SmartISP no lista clientes: por eso se usa el volcado.'))

cont_con = T('''<section class="isla pan" style="flex:1;min-width:0">
 <<cab>>
 <div class="sc" style="flex:1;padding:16px 20px;display:flex;flex-direction:column;gap:16px">
  <div class="gt">1 · Origen</div><<orig>>
  <div class="gt sx" style="padding-top:14px">2 · Conexión</div>
  <<wh>><<mw>><<si>>
 </div>
 <<pie>>
</section>''', cab=cab('Origen y conexión', 'Todavía no se guarda nada en ' + EMPRESA, '<span class="sel2"><i:edif:13>' + EMPRESA + '<i:ab:12></span>'), orig=orig_html, wh=con_wh, mw=con_mw, si=con_si,
               pie=pie('La vista previa corre la importación completa y la deshace al final: ves todo y no queda nada.', '<button class="btn p" style="padding:11px 20px"><i:ojo:15>Ver la vista previa</button>'))
LOG_CON = ("const pr = st.pr || 'ok'; out.pr.okNo = { v: pr === 'ok' ? 'none' : 'flex' };")
tablero('Pend1203ImportarConexion.dc.html', 'Importar · 1 Origen y 2 Conexión: Mikrowisp y SmartISP suben el volcado; WispHub URL, clave, «Probar», «Traer facturas desde» y CSV de saldos (claro/oscuro)',
        imp_wizard(2, cont_con, nota('Origen', 'o', [('mw', 'Mikrowisp'), ('si', 'SmartISP'), ('wh', 'WispHub')], 'left:124px;top:416px;bottom:auto;width:240px') +
                   nota('Probar (WispHub)', 'pr', [('nada', 'Sin probar'), ('ok', 'Conectado'), ('e401', '401'), ('e403', '403')], 'left:124px;top:536px;bottom:auto;width:240px')),
        tlogic({'o': (['mw', 'si', 'wh'], 'wh'), 'pr': (['nada', 'ok', 'e401', 'e403'], 'ok')}, None, LOG_CON))

# ------------------------------------------------------------------ 3 · Vista previa (en seco)
RES = [('Routers', 'servidor', '6', '6', '2 sin agregar a Argos: ver «Routers y claves»', ('wa', 'alerta', 'Revisar')),
       ('Planes', 'vel', '18', '19', '11 ya existían · se crea «Cortesía · Fibra 20» (12 servicios Gratis)', ('ok', 'check', 'Listo')),
       ('Zonas', 'zona', '9', '9', '7 ya existían en Argos', ('ok', 'check', 'Listo')),
       ('Clientes', 'personas', '1,341', '1,318', 'Uno por servicio, como en WispHub · 14 grupos con el mismo DPI o NIT', ('cy', 'info', 'Aviso')),
       ('Servicios', 'wifi', '1,341', '1,318', '23 cancelados entran retirados (sus facturas sí)', ('ok', 'check', 'Listo')),
       ('Facturas', 'docs', '9,812', '9,640', '172 «Se Transfirió» o anuladas: solo archivo · 6 «En revisión» entran pendientes', ('ok', 'check', 'Listo')),
       ('Pagos', 'cob', '—', '8,904', 'WispHub no lista pagos: uno por factura cobrada', ('ne', 'info', 'Así viene')),
       ('Saldos a favor', 'saldo', '37', '35', 'Del CSV · 2 filas con error', ('wa', 'alerta', 'Revisar')),
       ('Promesas', 'cal', '—', '—', 'No disponible en WispHub', ('ne', 'menos', 'No aplica'))]
CR = '36px minmax(0,150px) 90px 90px minmax(0,1fr) 110px'
res_rows = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><span class="ico ne" style="width:30px;height:30px;border-radius:9px"><i:<<i>>:15></span><b><<n>></b><span class="num m2" style="text-align:right"><<a>></span><b class="num" style="text-align:right"><<b>></b><span class="m2" style="line-height:1.4"><<x>></span><span><<e>></span></div>',
                     c=CR, i=i, n=n, a=a, b=b, x=x, e=chip(*e)) for n, i, a, b, x, e in RES)
tab_res = T('''<div style="display:{{t.res.v}};flex-direction:column;flex:1;min-height:0">
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px"><span></span><span>Qué</span><span style="text-align:right">En WispHub</span><span style="text-align:right">Entran</span><span>Nota</span><span>Estado</span></div>
 <div class="sc" style="flex:1"><<rows>>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:14px 18px">
   <div class="pn"><div class="mini">Cuadre de saldos</div><div class="kv2"><span>Pendiente en WispHub</span><b class="num">Q 121,825.00</b></div><div class="kv2"><span>A favor (CSV)</span><b class="num">− Q 4,320.00</b></div><div class="kv2"><span>Saldo que queda en Argos</span><b class="num">Q 117,505.00</b></div><div class="kv2"><span>Diferencia</span><span><<cu>></span></div></div>
   <div class="pn"><div class="mini">Plan «Cortesía»</div><div style="font-size:13px;line-height:1.5">12 servicios <b>«Gratis»</b> de WispHub entran activos en <b>Cortesía · Fibra 20</b> a Q 0.00, con la velocidad y el perfil de su plan. La importación lo crea porque no existe.</div><button class="lnk" style="align-self:flex-start">Ver los 12 servicios</button></div>
  </div>
 </div>
</div>''', c=CR, rows=res_rows, cu=chip('ok', 'check', 'Q 0.00 · cuadra'))

ROUTERS = [('MK Centro', '10.10.0.1', ('ok', 'check', 'Agregado · respondió'), '512', '512', '0', ''),
           ('MK Norte', '10.10.0.2', ('ok', 'check', 'Agregado · respondió'), '301', '298', '3', '3 servicios no están en su /ppp secret: tendrán clave nueva'),
           ('MK Sur', '10.10.0.3', ('er', 'x', 'No agregado a Argos'), '214', '—', '214', 'Router no agregado · <b>214 servicios quedarían sin clave PPPoE</b>'),
           ('MK Escuintla', '10.10.0.4', ('wa', 'alerta', 'No responde'), '187', '—', '187', 'Router no responde · <b>187 servicios quedarían sin clave PPPoE</b>'),
           ('MK Playa', '10.10.0.5', ('wa', 'candado', 'Sin permiso sensitive'), '96', '—', '96', 'El usuario de la API no tiene la política <b>sensitive</b>: RouterOS no entrega las claves'),
           ('MK Antigua', '10.10.0.6', ('ok', 'check', 'Agregado · respondió'), '31', '31', '0', '')]
ACC_R = {'No agregado a Argos': '<button class="btn o sm"><i:mas1:13>Agregar router</button>', 'No responde': '<button class="btn o sm"><i:refresh:13>Leer otra vez</button>',
         'Sin permiso sensitive': '<button class="btn o sm">Revisar conexión</button>'}
CRR = 'minmax(0,1.1fr) minmax(0,1.1fr) 90px 90px 90px minmax(0,2.2fr) 150px'
rt_rows = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b style="display:block"><<n>></b><span class="m2 mono" style="font-size:11.5px"><<ip>></span></div><span><<e>></span><span class="num" style="text-align:right"><<s>></span><span class="num" style="text-align:right"><<d>></span><b class="num" style="text-align:right;color:<<col>>"><<sc>></b><span class="m2" style="line-height:1.4"><<x>></span><span style="text-align:right"><<a>></span></div>',
                    c=CRR, n=n, ip=ip, e=chip(*e), s=s_, d=d, sc=sc, col=('#B91C1C' if sc not in ('0',) else '#15803D'), x=x, a=ACC_R.get(e[2], '')) for n, ip, e, s_, d, sc, x in ROUTERS)
tab_rt = T('''<div style="display:{{t.rt.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:12px 18px 0"><<al>></div>
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px;margin-top:12px"><span>Router de WispHub</span><span>En Argos</span><span style="text-align:right">PPPoE</span><span style="text-align:right">Del router</span><span style="text-align:right">Sin clave</span><span>Qué pasa</span><span></span></div>
 <div class="sc" style="flex:1"><<rows>>
  <div class="m2" style="padding:12px 18px;font-size:12.5px;display:flex;gap:6px"><i:escudo:14>Argos solo lee el <span class="mono" style="font-size:12px">/ppp secret</span>: nunca escribe en el router. La importación no cambia el modo de ningún router.</div>
 </div>
</div>''', c=CRR, rows=rt_rows,
           al=alerta('wa', 'llave', '497 servicios quedarían sin su clave PPPoE.', 'Agrega o revisa esos 3 routers y vuelve a correr la vista previa. Si importas así, Argos les pone clave nueva y el equipo del cliente deja de conectarse hasta que se la lleves por el ACS o en visita.'))

DUP = [('DPI', '2547 88912 0101', [('Rosa Méndez', 'S-000412 · Casa · MK Centro'), ('Rosa A. Méndez', 'S-000977 · Tienda · MK Centro')]),
       ('NIT', '4518732-1', [('Ferretería El Clavo', 'S-001102 · MK Norte'), ('Ferretería El Clavo', 'S-001103 · MK Norte'), ('Ferretería el Clavo, S.A.', 'S-001240 · MK Sur')]),
       ('DPI', '1987 55410 0108', [('Juan Pérez', 'S-000220 · MK Antigua'), ('Juan Carlos Pérez', 'S-000698 · MK Antigua')])]
dup_rows = ''.join(T('<div class="sx" style="padding:12px 18px;display:flex;gap:14px;align-items:flex-start"><span class="ico ne" style="width:34px;height:34px;border-radius:10px"><i:personas:16></span><div style="flex:1;min-width:0"><b><<t>> <span class="mono" style="font-size:13px"><<v>></span></b> <span class="m2">· <<n>> clientes</span><div style="display:flex;flex-direction:column;gap:3px;margin-top:6px"><<l>></div></div></div>',
                     t=t_, v=v, n=len(l_), l=''.join(T('<span style="font-size:13px"><<a>> <span class="m2">· <<b>></span></span>', a=a, b=b) for a, b in l_)) for t_, v, l_ in DUP)
tab_dup = T('''<div style="display:{{t.dup.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:12px 18px"><<al>></div>
 <div class="sc" style="flex:1"><<rows>><div class="m2 sx" style="padding:12px 18px;font-size:12.5px">… y 11 grupos más · <button class="lnk">Descargar la lista (CSV)</button></div></div>
</div>''', rows=dup_rows, al=alerta('cy', 'personas', '14 grupos de clientes comparten DPI o NIT.', 'Entran por separado, uno por servicio, como en WispHub (decisión del PM). Después de importar quedan en Clientes › «Posibles duplicados» para unirlos a mano.'))

tab_sal = T('''<div style="display:{{t.sal.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:14px 18px;display:flex;flex-direction:column;gap:12px">
  <div class="pn" style="flex-direction:row;align-items:center;gap:12px"><span class="ico ne" style="width:34px;height:34px;border-radius:10px"><i:csv:16></span><div style="flex:1"><b class="mono" style="font-size:13px">saldos-a-favor.csv</b><div class="m2">37 filas · 35 aplican · Q 4,320.00 a favor</div></div><button class="btn o sm">Cambiar archivo</button></div>
  <div class="gt">2 filas no se usan</div>
  <<p1>><<p2>>
  <div class="m2" style="font-size:12.5px">Cada saldo entra como saldo inicial a favor en el libro (anticipo), con la fecha de la importación.</div>
 </div>
</div>''', p1=prob('wa', 'alerta', 'Fila 12 · id_servicio 8841', 'No existe en WispHub. Se omite.'), p2=prob('wa', 'alerta', 'Fila 30 · id_servicio 1290', 'Saldo «−50.00»: debe ser mayor que cero. Se omite.'))

DIF = [('wa', 'Precio distinto del plan', '9', 'El servicio cobra otro precio que su plan en WispHub: entra con su precio como «precio especial»'),
       ('wa', 'IP fuera de las redes del router', '4', 'No caben en ninguna red de su router en Argos: se omiten. Agrega la red o usa «Inferir /24»'),
       ('cy', 'Factura «En revisión»', '6', 'Entra pendiente (decisión del PM)'),
       ('cy', 'El saldo de WispHub no coincide', '3', 'Se usa lo pendiente de sus facturas; el reporte trae los dos montos'),
       ('wa', 'Factura de un usuario que no existe', '2', 'Se omite con el usuario en el reporte')]
tab_dif = T('''<div style="display:{{t.dif.v}};flex-direction:column;flex:1;min-height:0"><div class="sc" style="flex:1;padding:6px 18px"><<r>></div></div>''',
            r=''.join(prob(k, 'alerta' if k == 'wa' else 'info', T('<<t>> · <span class=num><<n>></span>', t=t_, n=n), x, '<button class="lnk" style="flex:0 0 auto">Ver</button>') for k, t_, n, x in DIF))

seg_prev = T('''<div style="padding:12px 18px 0"><div class="segb" style="display:inline-flex">
 <button class="ts {{t.res.cls}}" onClick="{{t.res.ir}}">Resumen</button>
 <button class="ts {{t.rt.cls}}" onClick="{{t.rt.ir}}">Routers y claves PPPoE <span class="c rj">3</span></button>
 <button class="ts {{t.dup.cls}}" onClick="{{t.dup.ir}}">Mismo DPI o NIT <span class="c">14</span></button>
 <button class="ts {{t.sal.cls}}" onClick="{{t.sal.ir}}">Saldos a favor <span class="c rj">2</span></button>
 <button class="ts {{t.dif.cls}}" onClick="{{t.dif.ir}}">Diferencias <span class="c">24</span></button>
</div></div>''')
pie_prev = T('''<div class="pf" style="flex-wrap:wrap">
 <label style="display:{{cl.acept.v}};align-items:center;gap:8px;font-size:13px;flex:1;min-width:0"><<ck2>><span>Importar igual: <b>497 servicios con clave PPPoE nueva</b> (llevarla por el ACS o en visita)</span></label>
 <label style="display:{{cl.pend.v}};align-items:center;gap:8px;font-size:13px;flex:1;min-width:0"><<ck>><span>Importar igual: <b>497 servicios con clave PPPoE nueva</b> (llevarla por el ACS o en visita)</span></label>
 <span class="m2" style="display:{{cl.listo.v}};flex:1;font-size:12.5px;align-items:center;gap:6px"><i:check:14:#15803D>Todas las claves PPPoE salen de WispHub o de los routers.</span>
 <button class="btn g"><i:izq:15>Atrás</button><button class="btn o"><i:desc:14>Descargar el reporte</button><button class="btn p" style="padding:11px 20px;display:{{impOk}}" onClick="{{m.conf.ir}}">Importar 1,318 servicios</button><button class="btn p" disabled title="Marca «Importar igual» o agrega los routers" style="padding:11px 20px;opacity:.45;cursor:not-allowed;display:{{impNo}}">Importar 1,318 servicios</button>
</div>''', ck=ck(False), ck2=ck(True))
cont_prev = T('''<section class="isla pan" style="flex:1;min-width:0">
 <<cab>><<seg>>
 <div style="flex:1;min-height:0;display:flex;flex-direction:column;margin-top:10px"><<a>><<b>><<c>><<d>><<e>></div>
 <<pie>>
</section>''', cab=cab('3 · Vista previa', 'En seco: se corrió todo y se deshizo. Leído de WispHub hoy 10:14 · nada se guardó.', '<button class="btn o sm"><i:refresh:13>Correr otra vez</button>'),
                seg=seg_prev, a=tab_res, b=tab_rt, c=tab_dup, d=tab_sal, e=tab_dif, pie=pie_prev)
V_PREV, L_PREV = velo('m', ['conf'])
m_conf = modal('m', 'conf', 'nf', 'subir', '¿Importar 1,318 servicios de WispHub a Redes del Valle?',
               res2([('Clientes', '1,318'), ('Facturas pendientes', '486 · Q 121,825.00'), ('Saldos a favor', '35 · Q 4,320.00'), ('Claves PPPoE nuevas', '497 (lo aceptaste)'), ('Empresa', EMPRESA)]) +
               '<div class="m2" style="line-height:1.5">Es todo o nada: si algo falla, no queda nada guardado. No avisa a clientes ni corta a nadie; correrla otra vez no duplica.</div>',
               '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:subir:15>Importar 1,318 servicios</button>')
tablero('Pend1203ImportarRevisar.dc.html', 'Importar · 3 Vista previa en seco: resumen y cuadre, routers y claves PPPoE («router no agregado · N servicios quedarían sin clave»), mismo DPI o NIT, saldos a favor, plan Cortesía, diferencias y confirmación nivel 1 (claro/oscuro)',
        imp_wizard(3, cont_prev, V_PREV + m_conf + nota('Pestaña', 't', [('res', 'Resumen'), ('rt', 'Routers'), ('dup', 'DPI o NIT'), ('sal', 'Saldos'), ('dif', 'Diferencias')], 'left:124px;top:416px;bottom:auto;width:240px') +
                   nota('Claves y confirmar', 'cl', [('pend', 'Sin aceptar'), ('acept', 'Aceptó claves nuevas'), ('listo', 'Todo listo')], 'left:124px;top:560px;bottom:auto;width:240px').replace('</div></div>', T('<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.conf.ir}}">Confirmar (nivel 1)</button></div></div>'), 1)),
        tlogic({'t': (['res', 'rt', 'dup', 'sal', 'dif'], 'res'), 'cl': (['pend', 'acept', 'listo'], 'pend'), 'm': (['no', 'conf'], 'no')}, None, L_PREV + " out.impOk = (st.cl || 'pend') === 'pend' ? 'none' : 'inline-flex'; out.impNo = (st.cl || 'pend') === 'pend' ? 'inline-flex' : 'none';"))

# ------------------------------------------------------------------ 4 · Importar: avance en la isla dinámica
FASES = [('Routers y redes', '6', 'ok'), ('Planes y zonas', '28', 'ok'), ('Clientes', '1,318', 'ok'), ('Servicios', '412 de 1,318', 'on'), ('Facturas', '9,640', ''), ('Pagos', '8,904', ''), ('Saldos y claves PPPoE', '', '')]
fases = ''.join(T('<div class="stp <<c>>" style="padding:10px 12px"><span class="n"><<n>></span><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small></div></div>', c=c_, n=(T('<i:check:14>') if c_ == 'ok' else (T('<i:refresh:13>') if c_ == 'on' else str(i))), t=t_, s=(s_ if c_ else 'En espera')) for i, (t_, s_, c_) in enumerate(FASES, 1))
pag_imp = T('''<div style="display:{{v.pag.v}};flex:1;min-height:0;gap:12px">
 <<lat>>
 <section class="isla pan" style="flex:1;min-width:0">
  <<cab>>
  <div class="sc" style="flex:1;padding:16px 20px;display:flex;gap:20px">
   <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px"><<f>></div>
   <div style="width:340px;display:flex;flex-direction:column;gap:12px"><<a1>><<a2>></div>
  </div>
 </section>
</div>''', lat=pasos_lat(PASOS_IMP, 4), cab=cab('4 · Importando', 'Empezó hoy 10:20 · Ana Castillo · corrida #7', ped('avance por fase')), f=fases,
            a1=alerta('cy', 'info', 'Puedes seguir trabajando.', 'El avance va en la isla de abajo y te sigue a cualquier pantalla. Si cierras el navegador, la importación sigue en el servidor.'),
            a2=alerta('ok', 'escudo', 'Todo o nada.', 'Hasta que termine no se ve nada nuevo en Argos. Si falla, no queda nada a medias y puedes correrla otra vez.'))
LISTA_CLI = [('Rosa Méndez', 'S-000412 · MK Centro', ('ok', 'check', 'Activo')), ('Ferretería El Clavo', 'S-001102 · MK Norte', ('wa', 'reloj', 'Limitado')), ('Juan Pérez', 'S-000220 · MK Antigua', ('er', 'x', 'Suspendido')), ('Marta Gómez', 'S-000301 · MK Centro', ('ok', 'check', 'Activo')), ('Luis Tum', 'S-000118 · MK Sur', ('ok', 'check', 'Activo'))]
otra = T('''<div style="display:{{v.otra.v}};flex:1;min-height:0;flex-direction:column;gap:10px">
 <<h>>
 <section class="isla pan" style="flex:1;min-width:0"><div class="lh" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 140px;padding:9px 18px;border-top:0"><span>Cliente</span><span>Servicio</span><span>Estado</span></div><<r>></section>
</div>''', h=head('Clientes', '1,204 clientes · Redes del Valle', '<button class="btn p"><i:mas1:15>Nuevo cliente</button>' + TEMA_HINT),
         r=''.join(T('<div class="tr" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 140px"><b><<a>></b><span class="m2"><<b>></span><span><<e>></span></div>', a=a, b=b, e=chip(*e)) for a, b, e in LISTA_CLI))
ISLA_IMP = T('''<div style="display:{{e.curso.v}}"><<a>></div><div style="display:{{e.listo.v}}"><<b>></div><div style="display:{{e.error.v}}"><<c>></div><div style="display:{{e.dos.v}}"><<d>></div>''',
             a=idn('<span>Importando de WispHub · <b class="num">Servicios 412 de 1,318</b></span><div class="barr"><i style="width:31%"></i></div><span class="bt o">Ver</span>', 'padding-right:8px'),
             b=idn(T('<span class="ok"><i:check:16></span><span>Listo · <b class="num">1,318 servicios</b> importados · 497 claves nuevas</span><span class="bt p">Ver resultado</span>')),
             c=idn(T('<span class="er"><i:alerta:16></span><span>Se detuvo: WispHub no respondió · <small>nada se guardó</small></span><span class="bt o">Ver</span><span class="bt p"><i:refresh:14>Reintentar</span>')),
             d=idn(T('<span title="Importando · 31 %" style="display:inline-flex;align-items:center;gap:6px"><svg width="18" height="18" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="#334155" stroke-width="5"/><circle cx="18" cy="18" r="15" fill="none" stroke="#22D3EE" stroke-width="5" stroke-dasharray="29 95" transform="rotate(-90 18 18)"/></svg></span><span class="dt"></span><span>2 cambios sin guardar</span><span class="bt o">Descartar</span><span class="bt p">Guardar</span>')))
cuerpo_prog = imp_head() + '<div style="flex:1;min-height:0;display:flex;flex-direction:column">' + pag_imp + '</div>'
cuerpo_prog = T('<div style="display:{{v.pag.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<a>></div><<b>>', a=cuerpo_prog, b=otra)
tablero('Pend1203ImportarProgreso.dc.html', 'Importar · 4 Importando: fases y avance en la isla dinámica, que sigue al cambiar de pantalla (en curso, listo, error con «Reintentar», y con cambios sin guardar a la vez)',
        shell2('aj', ['{{mg1}}', '{{mg2}}'], cuerpo_prog, ISLA_IMP + nota('Isla', 'e', [('curso', 'En curso'), ('listo', 'Listo'), ('error', 'Se detuvo'), ('dos', 'Con cambios sin guardar')], 'left:124px;top:416px;bottom:auto;width:240px') +
               nota('Pantalla', 'v', [('pag', 'Importar'), ('otra', 'Otra pantalla (Clientes)')], 'left:124px;top:572px;bottom:auto;width:240px')),
        tlogic({'e': (['curso', 'listo', 'error', 'dos'], 'curso'), 'v': (['pag', 'otra'], 'pag')}, None, "const o = st.v === 'otra'; out.mg1 = o ? 'Día a día' : 'Ajustes › Importar datos'; out.mg2 = o ? 'Clientes' : 'Desde otro sistema';"))

# ------------------------------------------------------------------ 5 · Resultado
KN = [('S-001840', 'Carlos Ajú', 'MK Sur', 'Router no agregado', ('cy', 'servidor', 'Por el ACS')),
      ('S-001841', 'Andrea López', 'MK Sur', 'Router no agregado', ('wa', 'user', 'Visita')),
      ('S-002013', 'Hotel Las Flores', 'MK Escuintla', 'Router no respondió', ('cy', 'servidor', 'Por el ACS')),
      ('S-000655', 'Pedro Xol', 'MK Norte', 'No estaba en el /ppp secret', ('wa', 'user', 'Visita')),
      ('S-001502', 'Lucía Chen', 'MK Playa', 'Sin permiso sensitive', ('cy', 'servidor', 'Por el ACS'))]
CK = '110px minmax(0,1fr) 130px minmax(0,1.2fr) 150px 90px'
kn_rows = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><b class="mono" style="font-size:12.5px"><<s>></b><span class="el"><<n>></span><span class="m2"><<r>></span><span class="m2"><<m>></span><span><<l>></span><button class="lnk" style="justify-self:end">Ver servicio</button></div>',
                    c=CK, s=s_, n=n, r=r, m=m_, l=chip(*l)) for s_, n, r, m_, l in KN)
res_kpis = T('''<div style="display:flex;gap:10px;padding:14px 18px 4px">
 <div class="kpi2"><span><i:check:14:#15803D>Servicios importados</span><b>1,318</b></div>
 <div class="kpi2"><span><i:servidor:14>Clave tomada del router</span><b>752</b></div>
 <div class="kpi2"><span><i:nube:14>Clave de WispHub</span><b>69</b></div>
 <div class="kpi2" style="background:#FEF3C7"><span style="color:#B45309"><i:llave:14>Claves nuevas</span><b style="color:#B45309">497</b></div>
 <div class="kpi2"><span><i:reloj:14>Clave por fijar</span><b>0</b></div>
</div>''')
tab_kn = T('''<div style="display:{{t.kn.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:10px 18px"><<al>></div>
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px"><span>Servicio</span><span>Cliente</span><span>Router</span><span>Por qué</span><span>Cómo llega al equipo</span><span></span></div>
 <div class="sc" style="flex:1"><<r>><div class="m2" style="padding:12px 18px;font-size:12.5px">… y 492 más · <button class="lnk">Descargar la lista (CSV)</button></div></div>
</div>''', c=CK, r=kn_rows,
            al=alerta('wa', 'llave', '497 servicios tienen clave PPPoE nueva.', 'Su equipo aún tiene la vieja y no se conecta hasta recibir la nueva: primero por el ACS (si el equipo está en el ACS) y si no, en visita técnica.', '<span style="flex:0 0 auto">' + ped('enviar por ACS en lote') + '</span>'))
tab_kr = T('''<div style="display:{{t.kr.v}};flex-direction:column;flex:1;min-height:0"><div class="sc" style="flex:1;padding:6px 18px"><<r>></div></div>''',
           r=''.join(prob(k, i, n, x) for k, i, n, x in [('ok', 'check', 'MK Centro · 512 de 512', 'Todas tomadas del /ppp secret.'), ('wa', 'alerta', 'MK Norte · 298 de 301', '3 no estaban en el /ppp secret: clave nueva.'),
                                                     ('er', 'x', 'MK Sur · 0 de 214', 'No estaba agregado a Argos al importar. Al agregarlo, las claves no se completan solas: siguen como nuevas.'),
                                                     ('wa', 'alerta', 'MK Escuintla · 0 de 187', 'No respondió.'), ('wa', 'candado', 'MK Playa · 0 de 96', 'El usuario de la API no tenía la política sensitive.'), ('ok', 'check', 'MK Antigua · 31 de 31', 'Todas tomadas del /ppp secret.')]))
tab_kd = T('''<div style="display:{{t.kd.v}};flex-direction:column;flex:1;min-height:0"><div class="sc" style="flex:1;padding:6px 18px"><<r>></div></div>''',
           r=''.join(prob(k, 'alerta' if k == 'wa' else 'info', T('<<t>> · <span class=num><<n>></span>', t=t_, n=n), x, '<button class="lnk" style="flex:0 0 auto">Ver</button>') for k, t_, n, x in DIF))
seg_res = T('''<div style="padding:8px 18px 0"><div class="segb" style="display:inline-flex">
 <button class="ts {{t.kn.cls}}" onClick="{{t.kn.ir}}">Claves nuevas <span class="c rj">497</span></button>
 <button class="ts {{t.kr.cls}}" onClick="{{t.kr.ir}}">Claves por router</button>
 <button class="ts {{t.kd.cls}}" onClick="{{t.kd.ir}}">Diferencias <span class="c">24</span></button>
</div></div>''')
cont_res = T('''<section class="isla pan" style="flex:1;min-width:0">
 <<cab>><<k>><<seg>>
 <div style="flex:1;min-height:0;display:flex;flex-direction:column;margin-top:8px"><<a>><<b>><<c>></div>
 <<pie>>
</section>''', cab=cab('5 · Resultado', 'Corrida #7 · terminó hoy 10:31 · 11 min · Ana Castillo', chip('ok', 'check', 'Terminada')), k=res_kpis, seg=seg_res, a=tab_kn, b=tab_kr, c=tab_kd,
               pie=pie('Correrla otra vez no duplica: lo que ya entró se reconoce por su id de WispHub.', '<button class="btn o"><i:desc:14>Descargar el reporte</button><button class="btn p">Ir a Clientes</button>'))
tablero('Pend1203ImportarResultado.dc.html', 'Importar · 5 Resultado: claves tomadas del router, de WispHub, nuevas (claves_nuevas) y por router, con cómo llega la clave al equipo',
        imp_wizard(5, cont_res, nota('Pestaña', 't', [('kn', 'Claves nuevas'), ('kr', 'Por router'), ('kd', 'Diferencias')], 'left:124px;top:416px;bottom:auto;width:240px')),
        tlogic({'t': (['kn', 'kr', 'kd'], 'kn')}))

# ------------------------------------------------------------------ teléfono
MSUB_I = {'1': 'Paso 1 de 5 · Origen', '2': 'Paso 2 de 5 · Conexión', '3': 'Paso 3 de 5 · Vista previa', '4': 'Paso 4 de 5 · Importando', '5': 'Paso 5 de 5 · Resultado'}
mi1 = T('''<div style="display:{{p.1.v}};flex-direction:column;gap:10px"><<o>><div class="m2" style="font-size:12.5px;padding:0 4px">Antes de importar, agrega tus routers a Argos: así cada clave PPPoE se toma del router.</div></div>''',
        o=''.join(T('<div class="orig <<on>>"><span class="rd"></span><div style="min-width:0"><b><<n>></b><small><<d>></small></div></div>', on='on' if k == 'wh' else '', n=n, d=d) for k, i, n, d in ORIGENES))
mi2 = T('''<div style="display:{{p.2.v}};flex-direction:column;gap:12px">
 <<url>>
 <div><div class="lb">Clave de API<span class=req>*</span></div><div class="in"><i:candado:16:#94A3B8><span style="color:#64748B">Guardada</span><button class="lnk" style="margin-left:auto">Cambiar</button></div></div>
 <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn o sm"><i:rayo:13>Probar</button><<ok>><span class="m2" style="font-size:12.5px">1,341 servicios · 0.8 s</span></div>
 <<desde>>
 <div><div class="lb">Saldos a favor · opcional</div><div class="drop" style="padding:10px 12px"><i:csv:18:#64748B><div style="flex:1;font-size:12.5px"><b>saldos-a-favor.csv</b><div class="m2">37 filas</div></div></div></div>
 <details class="m2" style="font-size:12.5px" open><summary style="font-weight:600;color:#334155">Cómo sacar la clave en WispHub</summary><div style="margin-top:6px;line-height:1.5"><<ay>></div></details>
</div>''', url=campo('URL de la API', 'https://api.wisphub.net', True, '', '', 'nube'), ok=chip('ok', 'check', 'Conectado'), desde=campo('Traer facturas desde', '1 mar 2019', True, 'sel', '', 'cal'), ay=AYUDA_WH)
mi3 = T('''<div style="display:{{p.3.v}};flex-direction:column;gap:10px">
 <<al>>
 <div class="mcd"><<r>></div>
 <div class="mcd"><div class="ml"><b>Cuadre de saldos</b><div style="display:flex;justify-content:space-between;font-size:13px"><span class="m2">Saldo en Argos</span><b class="num">Q 117,505.00</b></div><div><<cu>></div></div>
 <div class="ml"><b>14 grupos con el mismo DPI o NIT</b><span class="m2" style="font-size:12.5px">Entran por separado; se unen después a mano.</span></div>
 <div class="ml"><b>Plan «Cortesía · Fibra 20»</b><span class="m2" style="font-size:12.5px">12 servicios Gratis a Q 0.00. Se crea al importar.</span></div></div>
 <label style="display:flex;gap:8px;font-size:13px;align-items:flex-start;padding:0 4px"><<ck>><span>Importar igual: 497 servicios con clave PPPoE nueva</span></label>
</div>''', al=alerta('wa', 'llave', '497 servicios quedarían sin su clave PPPoE.', 'Agrega o revisa 3 routers y corre otra vez.'),
        r=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<n>></b><<e>></div><span class="m2" style="font-size:12.5px"><<x>></span></div>', n=n, e=chip(*e), x=x) for n, _ip, e, _s, _d, _sc, x in ROUTERS if x),
        cu=chip('ok', 'check', 'Cuadra · diferencia Q 0.00'), ck=ck(False))
mi4 = T('''<div style="display:{{p.4.v}};flex-direction:column;gap:6px"><div class="mcd" style="padding:6px"><<f>></div><<a>></div>''', f=fases, a=alerta('ok', 'escudo', 'Todo o nada.', 'Si falla, no queda nada a medias.'))
mi5 = T('''<div style="display:{{p.5.v}};flex-direction:column;gap:10px">
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="kpi2"><span>Importados</span><b>1,318</b></div><div class="kpi2"><span>Del router</span><b>752</b></div><div class="kpi2"><span>De WispHub</span><b>69</b></div><div class="kpi2" style="background:#FEF3C7"><span style="color:#B45309">Claves nuevas</span><b style="color:#B45309">497</b></div></div>
 <div class="mcd"><<r>></div>
</div>''', r=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b class="mono" style="font-size:12.5px;flex:1"><<s>></b><<l>></div><span style="font-size:13px"><<n>> <span class="m2">· <<r>> · <<m>></span></span></div>', s=s_, n=n, r=r, m=m_, l=chip(*l)) for s_, n, r, m_, l in KN[:4]))
mtop_i = T('<div style="flex:0 0 auto"><<t>><div style="padding:0 14px 10px"><div class="prog5"><i class="{{pr.1}}"></i><i class="{{pr.2}}"></i><i class="{{pr.3}}"></i><i class="{{pr.4}}"></i><i class="{{pr.5}}"></i></div></div></div>', t=mtop('Importar datos', '{{msub}}', LUNA))
macc_i = T('''<div class="cacc" style="display:{{p.1.v}}"><button class="btn p">Seguir<i:der:15></button></div>
<div class="cacc" style="display:{{p.2.v}}"><button class="btn o" aria-label="Atrás"><i:izq:15></button><button class="btn p"><i:ojo:15>Ver la vista previa</button></div>
<div class="cacc" style="display:{{p.3.v}}"><button class="btn o" aria-label="Atrás"><i:izq:15></button><button class="btn p">Importar 1,318</button></div>
<div class="cacc" style="display:{{p.5.v}}"><button class="btn o"><i:desc:15>Reporte</button><button class="btn p">Ir a Clientes</button></div>''')
isla_m = T('<div style="display:{{p.4.v}}"><<i>></div>', i=idn('<span>Servicios <b class="num">412 de 1,318</b></span><div class="barr" style="width:80px"><i style="width:31%"></i></div><span class="bt o">Ver</span>', 'bottom:74px', 'm'))
LOG_MI = ("const p = Number(st.p || 3); out.msub = " + JS(MSUB_I) + "[String(p)]; out.pr = {};"
          " [1,2,3,4,5].forEach((k) => { out.pr[k] = k < p ? 'ok' : (k === p ? 'on' : ''); });")
tablero('Pend1203ImportarMovil.dc.html', 'Importar · teléfono: un paso por pantalla, acción en cápsula fija y el avance en la isla (estado {"p":"1".."5"})',
        mfr(mtop_i, mi1 + mi2 + mi3 + mi4 + mi5, macc_i, 'mas', isla_m), tlogic({'p': (['1', '2', '3', '4', '5'], '3')}, None, LOG_MI), movil=True)


# =====================================================================================
# 2 · TARJETA «EQUIPO» EN LA FICHA DEL SERVICIO (TR-069 de SmartOLT, GenieACS o SmartOLT básico)
# =====================================================================================
def ficha_serv(contenido, over='', sub='Rosa Méndez · Fibra 50 · MK Centro · Redes del Valle'):
    cab_ = T('''<div class="ph2" style="padding:14px 18px"><span class="ico ne" style="width:44px;height:44px;border-radius:13px"><i:wifi:20></span>
 <div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:10px"><b style="font-size:19px">S-000412 · Casa</b><<st>></div><div class="m2"><<sub>></div></div>
 <button class="btn v"><i:cob:15>Cobrar Q 250.00</button><button class="btn o">Más<i:ab:13></button><<luna>><<ay>></div>''', st=chip('ok', 'check', 'Activo'), luna=TEMA_HINT, ay=AY('Ayuda: equipo del servicio'), sub=sub)
    seg_ = T('''<div style="padding:12px 18px 0"><div class="segb" style="display:inline-flex"><button class="ts">Resumen</button><button class="ts">Facturas</button><button class="ts on">Equipo</button><button class="ts">Contactos</button><button class="ts">Promociones</button><button class="ts">Pausas</button><button class="ts">Bitácora</button></div></div>''')
    cuerpo = T('<section class="isla pan" style="flex:1;min-width:0"><<c>><<s>><div class="sc" style="flex:1;min-height:0;display:flex;flex-direction:column;position:relative"><<x>></div></section>', c=cab_, s=seg_, x=contenido)
    return shell2('dia', ['Clientes', 'Rosa Méndez', 'S-000412 · Casa', 'Equipo'], cuerpo, over)


FUENTE = {'tr069': ('cy', 'olt', 'TR-069 de SmartOLT'), 'generica': ('cy', 'olt', 'TR-069 de SmartOLT'), 'omci': ('ne', 'olt', 'SmartOLT básico (sin TR-069)'),
          'acs': ('cy', 'servidor', 'GenieACS'), 'offline': ('cy', 'olt', 'TR-069 de SmartOLT')}
ESTADO_ONU = {'tr069': ('ok', 'check', 'En línea · −21.4 dBm'), 'generica': ('ok', 'check', 'En línea · −19.8 dBm'), 'omci': ('ok', 'check', 'En línea · −22.0 dBm'),
              'acs': ('ok', 'check', 'Último contacto hace 2 min'), 'offline': ('er', 'x', 'Fuera de línea · LOS desde 08:41')}
MODELO = {'tr069': ('Huawei EG8145V5', 'ONU · serie HWTC8A1B2C3D', ''), 'generica': ('ONU genérica', 'SmartOLT la reporta como «Generic ONU» · serie GPON0012AB34', chip('wa', 'alerta', 'Genérica')),
          'omci': ('ZTE F660', 'ONU · serie ZTEGC8A1B2C3', ''), 'acs': ('TP-Link Archer C6', 'Router TR-069 · antena PtMP Sector Norte', ''), 'offline': ('Huawei EG8145V5', 'ONU · serie HWTC8A1B2C3D', '')}
CAPS = {'tr069': [('wifi', 'Wi-Fi 2.4 y 5 GHz', 1), ('lan', '4 puertos LAN', 1), ('tv', 'CATV', 1), ('tel', '1 teléfono', 1)],
        'generica': [('wifi', 'Wi-Fi: no se sabe', 0), ('lan', 'Puertos: no se sabe', 0), ('tv', 'CATV: no se sabe', 0)],
        'omci': [('wifi', 'Wi-Fi 2.4 GHz', 1), ('lan', '4 puertos LAN', 1), ('tv', 'Sin CATV', 0)],
        'acs': [('wifi', 'Wi-Fi 2.4 y 5 GHz', 1), ('lan', '4 puertos LAN', 1)],
        'offline': [('wifi', 'Wi-Fi 2.4 y 5 GHz', 1), ('lan', '4 puertos LAN', 1), ('tv', 'CATV', 1), ('tel', '1 teléfono', 1)]}


def tira(k):
    m, sub, extra = MODELO[k]
    caps = ''.join(T('<span class="cap <<n>>"><i:<<i>>:13><<t>></span>', n='' if ok_ else 'no', i=i, t=t_) for i, t_, ok_ in CAPS[k])
    abrir = '' if k == 'acs' else T('<button class="btn o sm"><i:externo:13>Abrir en SmartOLT</button>')
    leer = T('<button class="btn o sm" <<d>>><i:refresh:13>Leer ahora</button>', d='disabled style="opacity:.45"' if k == 'offline' else '')
    return T('''<div style="display:{{f.<<k>>.v}};align-items:center;gap:14px;padding:14px 18px" class="pn2">
 <span class="ico ne" style="width:48px;height:48px;border-radius:14px"><i:onu:22></span>
 <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:16px"><<m>></b><<x>><<fu>><<es>></div>
  <div class="m2" style="font-size:12.5px"><<s>></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap"><<caps>></div>
 </div>
 <div style="display:flex;gap:8px;align-items:center;position:relative"><<leer>><<abrir>><button class="btn o sm" onClick="{{mn.si.ir}}">Más acciones<i:ab:12></button></div>
</div>''', k=k, m=m, s=sub, x=extra, fu=chip(*FUENTE[k]), es=chip(*ESTADO_ONU[k]), caps=caps, leer=leer, abrir=abrir)


def wf(banda, ssid, canal, ancho, seg_, leido, estado=('ok', 'wifi', 'Encendida'), aviso='', dis=''):
    btn = (T('<button class="btn o sm" disabled title="<<d>>" style="opacity:.45;cursor:not-allowed"><i:llave:13>Cambiar nombre o clave</button>', d=dis) if dis else
           T('<button class="btn o sm" onClick="{{m.wifi.ir}}"><i:llave:13>Cambiar nombre o clave</button>'))
    return T('''<div class="pn" style="gap:8px;flex:1">
 <div style="display:flex;align-items:center;gap:8px"><b style="font-size:13.5px;flex:1"><i:wifi:14> <<b>></b><<e>></div>
 <div style="font-size:17px;font-weight:700" class="el"><<s>></div>
 <div style="display:grid;grid-template-columns:auto 1fr;gap:3px 12px;font-size:12.5px"><span class="m2">Canal</span><span><<c>> · <<a>></span><span class="m2">Seguridad</span><span><<sg>></span></div>
 <div class="m2" style="font-size:12px;display:flex;gap:5px;align-items:center"><i:reloj:12><<l>></div>
 <<av>>
 <div><<btn>></div>
 <<dis>>
</div>''', b=banda, e=chip(*estado), s=ssid, c=canal, a=ancho, sg=seg_, l=leido, av=aviso, btn=btn, dis=(T('<div class="m2" style="font-size:12px;display:flex;gap:5px"><i:info:13><<d>></div>', d=dis) if dis else ''))


def sec(titulo, der, cuerpo, st=''):
    return T('<div class="sx" style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;<<st>>"><div style="display:flex;align-items:center;gap:8px"><span class="gt" style="flex:1"><<t>></span><<d>></div><<c>></div>', t=titulo, d=der, c=cuerpo, st=st)


LEIDO = 'Leído hace 12 min · SmartOLT lo guarda cada hora'
wifi_v = {
    'tr069': '<div style="display:flex;gap:10px">' + wf('2.4 GHz', 'CASA_MENDEZ', '6', '20 MHz', 'WPA2', LEIDO) +
             wf('5 GHz', 'CASA_MENDEZ_5G', '149', '80 MHz', 'WPA2', LEIDO, aviso=T('<div style="font-size:12px;display:flex;gap:6px;align-items:center;color:#0369A1"><i:reloj:13>Cambio pendiente: la ONU aún no lo confirma</div>')) + '</div>',
    'generica': alerta('ne', 'info', 'No se puede mostrar el Wi-Fi de esta ONU.', 'SmartOLT la reporta como genérica: no sabe si tiene Wi-Fi ni cuántas bandas. Si tiene, se ve aquí cuando SmartOLT la reconozca por su modelo.', '<button class="lnk" style="flex:0 0 auto">Abrir en SmartOLT</button>'),
    'omci': alerta('ne', 'info', 'El Wi-Fi no se puede leer ni cambiar.', 'Esta ONU no tiene el TR-069 de SmartOLT y la empresa no tiene ACS que la conozca. Reiniciar y restaurar sí funcionan (van por la OLT).', '<button class="lnk" style="flex:0 0 auto">Abrir en SmartOLT</button>'),
    'acs': '<div style="display:flex;gap:10px">' + wf('2.4 GHz', 'XOL_FAMILIA', '11', '20 MHz', 'WPA2', 'Leído hace 3 min · por el ACS') + wf('5 GHz', 'XOL_FAMILIA_5G', '44', '40 MHz', 'WPA2', 'Leído hace 3 min · por el ACS') + '</div>',
    'offline': '<div style="display:flex;gap:10px">' + wf('2.4 GHz', 'CASA_MENDEZ', '6', '20 MHz', 'WPA2', 'Última lectura: hoy 08:12', ('ne', 'menos', 'Sin dato en vivo'), dis='La ONU está fuera de línea') +
               wf('5 GHz', 'CASA_MENDEZ_5G', '149', '80 MHz', 'WPA2', 'Última lectura: hoy 08:12', ('ne', 'menos', 'Sin dato en vivo'), dis='La ONU está fuera de línea') + '</div>',
}
PROBS = {
    'tr069': [('wa', 'alerta', 'Señal baja', '−26.8 dBm en la última lectura (aviso de SmartOLT).'), ('cy', 'reloj', 'Cambio de Wi-Fi pendiente', 'Se pidió hace 2 min; la ONU aún no lo confirma.')],
    'generica': [('wa', 'alerta', 'ONU genérica', 'SmartOLT no reconoce el modelo: sus capacidades no se saben.')],
    'omci': [('wa', 'alerta', 'TR-069 apagado en esta ONU', 'Actívalo en SmartOLT para ver y cambiar el Wi-Fi desde Argos.')],
    'acs': [],
    'offline': [('er', 'x', 'Sin señal (LOS) desde 08:41', 'La fibra no llega a la ONU: cable cortado o desconectado.'), ('wa', 'alerta', '3 caídas en 24 h', 'Más de las 3 que marcan un problema.')],
}


def probs(k):
    if not PROBS[k]:
        return T('<div class="pr"><span class="ai ico ok" style="width:24px;height:24px"><i:check:13></span><div><b>Sin problemas</b> <span class="m2">· nada que atender ahora.</span></div></div>')
    return ''.join(prob(*p) for p in PROBS[k])


H24 = {'tr069': ('99.2 %', '1', [('ok', 70), ('er', 1), ('ok', 29)], [('hoy 03:12', 'Corte de energía (Power fail)', '9 min')]),
       'generica': ('100 %', '0', [('ok', 100)], []),
       'omci': ('98.7 %', '2', [('ok', 40), ('wa', 1), ('ok', 30), ('er', 1), ('ok', 28)], [('ayer 18:40', 'Corte de energía', '12 min'), ('hoy 06:02', 'Sin señal (LOS)', '7 min')]),
       'offline': ('86.0 %', '3', [('ok', 40), ('er', 1), ('ok', 20), ('wa', 1), ('ok', 24), ('er', 14)], [('ayer 19:10', 'Sin señal (LOS)', '4 min'), ('hoy 02:30', 'Corte de energía', '6 min'), ('hoy 08:41', 'Sin señal (LOS)', 'sigue')])}


def hist(k):
    if k == 'acs':
        return T('<div class="pn" style="gap:6px"><b style="font-size:13px">Sin historial de 24 h</b><span class="m2" style="font-size:12.5px">El historial en línea y las caídas los da SmartOLT. Este equipo es inalámbrico y lo gestiona el ACS: se ve su último contacto.</span></div>')
    pct, n, segs, lst = H24[k]
    barra_ = '<div class="l24">' + ''.join(T('<i class="<<c>>" style="flex:<<f>>"></i>', c=c_, f=f) for c_, f in segs) + '</div><div class="hh"><span>ayer 11:00</span><span>18:00</span><span>00:00</span><span>06:00</span><span>ahora</span></div>'
    filas = ''.join(T('<div class="kv2"><span><<a>></span><span style="font-size:12.5px"><<b>> <span class="m2">· <<c>></span></span></div>', a=a, b=b, c=c_) for a, b, c_ in lst) or '<div class="m2" style="font-size:12.5px">Sin caídas en 24 h.</div>'
    return T('''<div style="display:flex;gap:10px"><div class="kpi2"><span>En línea</span><b><<p>></b></div><div class="kpi2"><span>Caídas</span><b><<n>></b></div></div><<b>><div><<f>></div>''', p=pct, n=n, b=barra_, f=filas)


# Señal de la ONU (pregunta del PM del 4 dic: «el tx, rx, niveles de catv? usuarios conectados?»), pendiente de aprobación.
# Umbrales GPON clase B+ (orientan; la fuente de la calidad sigue siendo SmartOLT):
#   recepción en la ONU (1490 nm): buena de −8 a −25 dBm, débil de −25 a −27, crítica bajo −27 o sobre −8 (saturada);
#   recepción en la OLT (1310 nm): buena de −8 a −27 dBm, débil de −27 a −29, crítica bajo −29 o sobre −8;
#   transmisión de la ONU: normal de +0.5 a +5 dBm, fuera de rango (ámbar) fuera de eso;
#   temperatura: normal hasta 60 °C, alta de 60 a 70, crítica sobre 70;
#   CATV óptico: bueno de −8 a +2 dBm, bajo de −10 a −8 o alto sobre +2 (ámbar), crítico bajo −10.
SENAL = {
    'guardada': [('Recepción en la ONU', '1490 nm', '−25.6 dBm', ('wa', 'alerta', 'Débil')), ('Recepción en la OLT', '1310 nm', '−24.8 dBm', ('ok', 'check', 'Buena')),
                 ('Transmisión de la ONU', '', '—', ('ne', 'reloj', 'Solo en vivo')), ('Temperatura', '', '—', ('ne', 'reloj', 'Solo en vivo')), ('CATV óptico', 'recepción', '—', ('ne', 'reloj', 'Solo en vivo'))],
    'vivo': [('Recepción en la ONU', '1490 nm', '−25.6 dBm', ('wa', 'alerta', 'Débil')), ('Recepción en la OLT', '1310 nm', '−26.1 dBm', ('ok', 'check', 'Buena')),
             ('Transmisión de la ONU', '', '+2.3 dBm', ('ok', 'check', 'Normal')), ('Temperatura', '', '48 °C', ('ok', 'check', 'Normal')), ('CATV óptico', 'recepción', '−0.8 dBm', ('ok', 'check', 'Bueno'))],
}
SENAL['aviso'] = SENAL['guardada']
# Servicio inalámbrico (antena): sin fuente de lectura todavía; los niveles de antena en «—», sin números.
SENAL['antena'] = [('Señal del cliente', 'RSSI', '—', ('ne', 'menos', 'Sin lectura')), ('Relación señal a ruido', 'SNR', '—', ('ne', 'menos', 'Sin lectura')),
                   ('Calidad del enlace', 'CCQ', '—', ('ne', 'menos', 'Sin lectura')), ('Piso de ruido', '', '—', ('ne', 'info', 'Informativo'))]
LEIDO_SENAL = {'guardada': 'Guardada por SmartOLT · hace 12 min', 'vivo': 'En vivo · hace 10 s', 'aviso': 'Guardada por SmartOLT · hace 12 min'}
LIMITES_TXT = {'antena': 'Estándar de antenas (de fábrica)'}
LEIDO_SENAL['antena'] = 'Sin lectura'


def senal_sec(k_):
    filas_ = ''.join(T('<div class="kv2" style="align-items:center"><span><<a>><<b>></span><span style="display:flex;gap:8px;align-items:center"><b class="mono" style="font-size:12.5px"><<v>></b><<c>></span></div>', a=a, b=(T(' <span class="m2" style="font-size:11.5px">· <<x>></span>', x=b) if b else ''), v=v, c=chip(*c_)) for a, b, v, c_ in SENAL[k_])
    av = (alerta('wa', 'reloj', 'No se leyó en vivo.', 'SmartOLT permite una lectura por minuto en esta ONU: se muestra la guardada.') if k_ == 'aviso' else
          alerta('ne', 'info', 'Sin fuente de lectura para esta antena.', 'Los límites de antenas ya están listos: se aplican en cuanto haya lectura.') if k_ == 'antena' else '')
    lim = LIMITES_TXT.get(k_, 'Estándar B+ (de fábrica)')
    pop = T('''<div class="mnu" style="display:{{ays.si.v}};right:0;top:30px;width:300px;padding:12px 14px;gap:8px"><div style="font-size:12.5px;line-height:1.5"><<t>></div><div style="font-size:12.5px;display:flex;gap:6px;align-items:center;border-top:1px solid #F1F5F9;padding-top:8px"><span class="m2">Límites:</span><b><<l>></b><span style="flex:1"></span><button class="lnk">Cambiar</button></div></div>''',
            t=('Niveles de la antena: señal del cliente (RSSI), relación señal a ruido, calidad del enlace y piso de ruido.' if k_ == 'antena' else 'Recepción en la ONU (1490 nm) y en la OLT (1310 nm), transmisión, temperatura y CATV óptico. «Leer ahora» trae los que solo llegan en vivo (una vez por minuto). El nivel de RF de CATV no se lee por la API de SmartOLT.'), l=lim)
    cab_ = T('<span class="m2" style="font-size:12px"><<l>></span><span style="position:relative"><button class="ib" onClick="{{ays.si.ir}}" aria-label="Ayuda: señal" style="width:26px;height:26px"><i:ayuda:14></button><<p>></span>', l=LEIDO_SENAL[k_], p=pop)
    con = ('' if k_ == 'antena' else '<div class="pr" style="align-items:center"><span class="ai ico ne" style="width:30px;height:30px;border-radius:9px"><i:personas:15></span><div style="flex:1"><b>Equipos conectados</b> <span class="m2">· 4 · leído hace 3 min</span></div><button class="btn o sm">Ver</button></div>')
    return sec('Señal', cab_, av + filas_ + con)


def cuerpo_equipo(k, con_tira=True, senal=None):
    hosts_btn = ('<button class="btn o" onClick="{{m.hosts.ir}}" style="align-self:flex-start"><i:personas:15>Ver equipos conectados</button><div class="m2" style="font-size:12px">Se lee a pedido, una vez por minuto. Solo con TR-069 de SmartOLT.</div>'
                 if k in ('tr069',) else T('<button class="btn o" disabled style="align-self:flex-start;opacity:.45;cursor:not-allowed"><i:personas:15>Ver equipos conectados</button><div class="m2" style="font-size:12px"><<r>></div>',
                                          r={'generica': 'SmartOLT no puede leer los equipos de una ONU genérica.', 'omci': 'Necesita el TR-069 de SmartOLT en la ONU.', 'acs': 'Solo con TR-069 de SmartOLT.', 'offline': 'La ONU está fuera de línea.'}[k]))
    izq = sec('Wi-Fi', ('<button class="btn g sm"><i:refresh:13>Leer en vivo</button>' if k in ('tr069', 'acs') else ''), wifi_v[k]) + sec('Problemas', '', probs(k))
    der = (senal_sec(senal) + sec('Últimas 24 h', '', hist(k))) if senal else (sec('Últimas 24 h', '', hist(k)) + sec('Equipos conectados', '', hosts_btn))
    return T('<div style="display:{{f.<<k>>.v}};flex-direction:column"><<t>><div style="display:flex;min-height:0"><div style="flex:1.35;min-width:0"><<i>></div><div style="flex:1;min-width:0;border-left:1px solid #F1F5F9" class="sxl"><<d>></div></div></div>',
             k=k, t=(tira(k) if con_tira else ''), i=izq, d=der)


ERR_EQ = T('''<div style="display:{{f.error.v}};flex:1;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:60px 40px;text-align:center">
 <span class="ico er" style="width:64px;height:64px;border-radius:20px"><i:alerta:30></span>
 <b style="font-size:18px">No se pudo leer el equipo</b>
 <div class="m2" style="max-width:500px;font-size:13.5px;line-height:1.5">SmartOLT no respondió a tiempo (503). No mostramos Wi-Fi, señal ni historial hasta poder leerlo. No se cambió nada.</div>
 <div style="display:flex;gap:8px;margin-top:6px"><button class="btn o"><i:externo:15>Abrir en SmartOLT</button><button class="btn p"><i:refresh:15>Reintentar</button></div>
</div>''')


def menu_mas():
    return T('''<div class="mnu" style="display:{{mn.si.v}};right:34px;top:248px">
 <div class="mi"><i:refresh:16><div>Volver a aplicar configuración<small>SmartOLT reenvía a la ONU su configuración (VLAN, perfil).</small></div></div>
 <div class="mi"><i:reinicio:16><div>Reiniciar<small>Por la OLT. El cliente queda sin internet 1 a 2 min.</small></div></div>
 <hr>
 <div class="mi" style="display:{{rol.admin.v}}"><i:candado:16><div>Cambiar usuario y clave de la ONU<small>La página web de la ONU. Solo admin y técnico.</small></div></div>
 <div class="mi off" style="display:{{rol.soporte.v}}"><i:candado:16><div>Cambiar usuario y clave de la ONU<small>Solo admin y técnico (tu rol: soporte).</small></div></div>
 <div class="mi rj" style="display:{{rol.admin.v}}"><i:fabrica:16><div>Restaurar de fábrica…<small style="color:inherit;opacity:.8">Borra su configuración. Pide escribir el código del servicio.</small></div></div>
 <div class="mi off" style="display:{{rol.soporte.v}}"><i:fabrica:16><div>Restaurar de fábrica<small>Solo admin y técnico (tu rol: soporte).</small></div></div>
</div>''')


CSS_EQ = '.pn2{border-bottom:1px solid #F1F5F9}.osc .pn2,.osc .sxl{border-color:#222A40!important}'
eq_body = ''.join(cuerpo_equipo(k) for k in ('tr069', 'generica', 'omci', 'acs', 'offline')) + ERR_EQ + menu_mas()
tablero('Pend1203Equipo.dc.html', 'Equipo · ficha del servicio: fuente (TR-069 de SmartOLT, GenieACS o SmartOLT básico), modelo, genérica, capacidades, Wi-Fi por banda, problemas, últimas 24 h y acciones; estados deshabilitados con su motivo y error con «Reintentar» (claro/oscuro)',
        ficha_serv(eq_body, nota('Fuente y estado', 'f', [('tr069', 'TR-069 de SmartOLT'), ('generica', 'ONU genérica'), ('omci', 'SmartOLT básico'), ('acs', 'GenieACS'), ('offline', 'Fuera de línea'), ('error', 'No responde')], 'left:auto;right:300px;bottom:24px;top:auto;width:250px') +
                   nota('Menú y rol', 'mn', [('no', 'Cerrado'), ('si', 'Más acciones')], 'left:auto;right:40px;bottom:24px;top:auto;width:250px').replace('</div></div>', T('<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{rol.soporte.ir}}">Rol soporte</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{rol.admin.ir}}">Rol admin</button></div></div>'), 1)),
        tlogic({'f': (['tr069', 'generica', 'omci', 'acs', 'offline', 'error'], 'tr069'), 'mn': (['no', 'si'], 'no'), 'rol': (['admin', 'soporte'], 'admin'), 'm': (['no'], 'no')}), CSS_EQ)

# ------------------------------------------------------------------ acciones del equipo (ventanas y panel)
m_wifi = modal('m', 'wifi', 'nf', 'wifi', 'Cambiar nombre o clave del Wi-Fi', T('''
 <div><div class="lb">Banda</div><span class="sgm"><span>2.4 GHz</span><span class="on">5 GHz</span><span>Las dos</span></span></div>
 <div><div class="lb">Nombre de la red (SSID)<span class="cnt2">14 / 32</span></div><div class="in" style="display:{{wv.ok.v}}">CASA_MENDEZ_5G</div><div class="in err" style="display:{{wv.err.v}}">Casa Méndez Ñ</div>
  <div class="ay" style="display:{{wv.ok.v}}">1 a 32 caracteres, sin «&» ni tildes.</div><div class="erm" style="display:{{wv.err.v}}"><i:alerta:13>SmartOLT no acepta tildes ni «ñ» en el nombre (422).</div></div>
 <div><div class="lb">Clave nueva <span class="m2" style="font-weight:500">· vacía = no cambia</span></div><div class="in ph"><i:candado:16:#94A3B8>8 a 32 caracteres</div><div class="ay">Letras, números y símbolos sin tildes. Argos no la guarda ni la muestra después.</div></div>
 <div class="m2" style="font-size:12.5px;line-height:1.5;display:{{wv.ok.v}}">Cambia la red principal de esa banda. Los equipos del cliente se desconectan del Wi-Fi y deben volver a entrar. Quedan <b>4 de 5</b> cambios por hora en esta ONU.</div>
 <div style="display:{{wv.lim.v}}"><<lim>></div>'''), '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:check:15>Cambiar Wi-Fi</button>').replace(
    '<div class="mb">', '<div class="mb">', 1)
lim = alerta('wa', 'reloj', 'Ya se hicieron 5 cambios en la última hora.', 'Es el límite de SmartOLT por ONU (429). Se puede otra vez a las <b>11:20</b>.')
m_wifi = m_wifi.replace('<<lim>>', lim)
m_reini = modal('m', 'reini', 'nf', 'reinicio', '¿Reiniciar la ONU de Rosa Méndez?', res2([('Servicio', 'S-000412 · Casa'), ('Equipo', 'Huawei EG8145V5'), ('Por', 'la OLT (no necesita TR-069)')]) +
                '<div class="m2">El cliente se queda sin internet 1 a 2 minutos.</div>', '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:reinicio:15>Reiniciar ONU</button>')
m_reap = modal('m', 'reap', 'nf', 'refresh', '¿Volver a aplicar la configuración?', res2([('Servicio', 'S-000412 · Casa'), ('Equipo', 'Huawei EG8145V5'), ('Qué se reenvía', 'VLAN, perfil de autorización')]) +
               '<div class="m2">Úsalo cuando la ONU quedó con la configuración a medias («resync fallido»). Puede cortar unos segundos.</div>' + ped('resync_config (Q5)'),
               '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:refresh:15>Volver a aplicar</button>')
m_rest = modal('m', 'rest', 'er', 'fabrica', '¿Restaurar de fábrica la ONU de Rosa Méndez?', res2([('Servicio', 'S-000412 · Casa'), ('Equipo', 'Huawei EG8145V5'), ('Se pierde', 'Wi-Fi, clave web y lo que el cliente cambió')]) +
               T('<div><div class="lb">Motivo<span class=req>*</span></div><div class="in" style="min-height:44px;align-items:flex-start">La ONU no responde a la configuración después de reiniciar</div></div>'
                 '<div><div class="lb">Escribe <b class="mono">S-000412</b> para confirmar</div><div class="in">S-000412</div></div>'
                 '<div class="m2">Después la ONU toma la configuración de SmartOLT; el Wi-Fi vuelve al de fábrica hasta aplicarlo otra vez.</div>'),
               '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn rr"><i:fabrica:15>Restaurar de fábrica</button>', 540)
m_clave = modal('m', 'clave', 'nf', 'candado', 'Usuario y clave de la ONU', T('''<div class="m2" style="line-height:1.5">Es la entrada a la página web de la ONU (no el Wi-Fi ni el PPPoE). Solo admin y técnico.</div>
 <div class="g2"><<u>><<c>></div>
 <div class="m2" style="font-size:12.5px">Argos no la guarda ni la muestra después. Queda en la bitácora sin el valor.</div><<p>>''', u=campo('Usuario', 'tecnico', True, '', '5 a 16 caracteres'), c=campo('Clave', '~••••••••', True, '', '8 a 16, letras y números'), p=ped('change_web_user_pass (Q4)')),
                '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:check:15>Cambiar usuario y clave</button>')
HOSTS = [('iPhone-de-Rosa', '192.168.100.21', 'A4:C3:F0:12:9B:01', 'Wi-Fi 5 GHz', ('ok', 'wifi', '−48 dBm')), ('Smart-TV-Sala', '192.168.100.30', '7C:1C:4E:88:20:9A', 'Cable · LAN 1', ('ne', 'lan', 'Cable')),
         ('LAPTOP-JUAN', '192.168.100.34', '3C:22:FB:10:6D:44', 'Wi-Fi 2.4 GHz', ('wa', 'wifi', '−74 dBm')), ('android-6b1f', '192.168.100.41', 'D0:37:45:AA:13:7E', 'Wi-Fi 2.4 GHz', ('ok', 'wifi', '−55 dBm'))]
hosts = ''.join(T('<div class="tr" style="grid-template-columns:minmax(0,1fr) 110px;padding:10px 0"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="m2 mono" style="font-size:11.5px"><<ip>> · <<mac>></span><div class="m2" style="font-size:12px"><<if>></div></div><span style="justify-self:end"><<s>></span></div>',
                  n=n, ip=ip, mac=mac, if_=if_, s=chip(*s_)).replace('<<if>>', if_) for n, ip, mac, if_, s_ in HOSTS)
p_hosts = lado('m', 'hosts', 'personas', 'ne', 'Equipos conectados', 'S-000412 · leído hace 10 s por el TR-069 de SmartOLT',
               T('<div class="m2" style="font-size:12.5px">4 equipos · 3 por Wi-Fi y 1 por cable. Señal: verde buena, ámbar débil.</div><div><<h>></div>', h=hosts),
               '<span class="m2" style="flex:1;font-size:12.5px">Se puede leer otra vez en 50 s</span><button class="btn o" disabled style="opacity:.45"><i:refresh:15>Leer otra vez</button>', 440)
V_EQ, L_EQ = velo('m', ['wifi', 'reini', 'reap', 'rest', 'clave', 'hosts'])
eq_fondo = cuerpo_equipo('tr069').replace('{{f.tr069.v}}', 'flex')
tablero('Pend1203EquipoAcciones.dc.html', 'Equipo · acciones: cambiar Wi-Fi (reglas de SmartOLT, 422 y 429), reiniciar (nivel 1), volver a aplicar (nivel 1), restaurar de fábrica (nivel 3), usuario y clave de la ONU y equipos conectados en panel lateral',
        ficha_serv(eq_fondo, V_EQ + m_wifi + m_reini + m_reap + m_rest + m_clave + p_hosts +
                   nota('Acción', 'm', [('wifi', 'Cambiar Wi-Fi'), ('reini', 'Reiniciar'), ('reap', 'Volver a aplicar'), ('rest', 'Restaurar (nivel 3)'), ('clave', 'Usuario y clave ONU'), ('hosts', 'Equipos conectados')], 'left:124px;bottom:24px;top:auto;width:250px') +
                   nota('Wi-Fi', 'wv', [('ok', 'Normal'), ('err', '422 nombre'), ('lim', '429 límite')], 'left:384px;bottom:24px;top:auto;width:220px')),
        tlogic({'m': (['no', 'wifi', 'reini', 'reap', 'rest', 'clave', 'hosts'], 'wifi'), 'wv': (['ok', 'err', 'lim'], 'ok'), 'f': (['tr069'], 'tr069'), 'mn': (['no'], 'no'), 'rol': (['admin'], 'admin')}, None, L_EQ), CSS_EQ)

# ------------------------------------------------------------------ teléfono
me_top = mtop('S-000412 · Casa', 'Rosa Méndez · Equipo', LUNA)
me_seg = '<div class="segb" style="display:flex;overflow:auto"><button class="ts">Resumen</button><button class="ts">Facturas</button><button class="ts on">Equipo</button><button class="ts">Contactos</button></div>'
me_tira = T('''<div class="mcd"><div class="ml"><div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:40px;height:40px"><i:onu:19></span><div style="flex:1;min-width:0"><b style="font-size:15px">Huawei EG8145V5</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><<f>><<e>></div></div></div>
 <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="cap"><i:wifi:13>2.4 y 5 GHz</span><span class="cap"><i:lan:13>4 LAN</span><span class="cap"><i:tv:13>CATV</span></div></div>
 <div class="ml"><b style="font-size:13px">Problemas</b><<p>></div></div>''', f=chip(*FUENTE['tr069']), e=chip(*ESTADO_ONU['tr069']), p=probs('tr069'))
me_wifi = T('<div class="gt" style="padding:4px 4px 0">Wi-Fi</div><<a>><<b>>', a=wf('2.4 GHz', 'CASA_MENDEZ', '6', '20 MHz', 'WPA2', LEIDO), b=wf('5 GHz', 'CASA_MENDEZ_5G', '149', '80 MHz', 'WPA2', LEIDO))
me_h = T('<div class="gt" style="padding:4px 4px 0">Últimas 24 h</div><div class="mcd" style="padding:12px;gap:8px"><<h>></div>', h=hist('tr069'))
me_hoja = T('''<div style="display:{{mh.si.v}};position:absolute;inset:0;background:rgba(15,23,42,.4);z-index:8"></div>
<div style="display:{{mh.si.v}};position:absolute;left:0;right:0;bottom:0;z-index:9;background:#fff;border-radius:22px 22px 0 0;padding:8px 8px 20px;flex-direction:column" class="mnu2">
 <div style="width:40px;height:4px;border-radius:9px;background:#CBD5E1;margin:4px auto 8px"></div>
 <div class="mnu" style="position:static;width:auto;box-shadow:none;border:0"><div class="mi"><i:refresh:17>Leer ahora</div><div class="mi"><i:externo:17>Abrir en SmartOLT</div><div class="mi"><i:personas:17>Ver equipos conectados</div><hr><div class="mi"><i:refresh:17>Volver a aplicar configuración</div><div class="mi"><i:reinicio:17>Reiniciar</div><div class="mi"><i:candado:17>Cambiar usuario y clave de la ONU</div><div class="mi rj"><i:fabrica:17>Restaurar de fábrica…</div></div>
</div>''')
me_acc = T('<div class="cacc"><button class="btn o" onClick="{{mh.si.ir}}">Acciones</button><button class="btn p" style="flex:1"><i:llave:15>Cambiar Wi-Fi</button></div>')
tablero('Pend1203EquipoMovil.dc.html', 'Equipo · teléfono: fuente, problemas, Wi-Fi por banda, 24 h y acciones en hoja inferior (estado {"mh":"si"})',
        mfr(me_top, me_seg + me_tira + me_wifi + me_h, me_acc, 'cli', me_hoja), tlogic({'mh': (['no', 'si'], 'no'), 'm': (['no'], 'no')}), '.osc .mnu2{background:#121828!important}', movil=True)

# ------------------------------------------------------------------ gestión del equipo integrada a la tarjeta (PM, 3 dic 2026: «no es perderlo, es integrarlo»)
# Lo que estaba en la pestaña Equipo como bloques sueltos (cuenta y OLT de SmartOLT, ACS en uso, «si hay que aprovisionar»,
# comodato) entra en la misma tarjeta: pestañas segmentadas «Estado» y «Configuración», el comodato como una línea de la tira y
# las acciones de aprovisionar y del comodato en «Más acciones». Un solo nivel de tarjeta. Pendiente de aprobación.
COMODATO = {'comodato': chip('ok', 'caja', 'En comodato') + ' <span class="m2" style="font-size:12.5px">Huawei EG8145V5 · serie HWTC8A1B2C3D · desde 14 mar 2026</span>',
            'recuperar': chip('wa', 'alerta', 'Por recuperar') + ' <span class="m2" style="font-size:12.5px">Huawei EG8145V5 · serie HWTC8A1B2C3D · el servicio se retiró el 28 nov</span>',
            'ninguno': '<span class="m2" style="font-size:12.5px;display:inline-flex;gap:6px;align-items:center"><i:caja:13>Sin equipo en comodato: la ONU es del cliente</span>'}


def tira_gestion():
    caps = ''.join(T('<span class="cap <<n>>"><i:<<i>>:13><<t>></span>', n='' if ok_ else 'no', i=i, t=t_) for i, t_, ok_ in CAPS['tr069'])
    com = ''.join(T('<div style="display:{{cm.<<k>>.v}};align-items:center;gap:8px;flex-wrap:wrap"><<x>></div>', k=k, x=x) for k, x in COMODATO.items())
    return T('''<div style="display:flex;align-items:center;gap:14px;padding:14px 18px" class="pn2">
 <span class="ico ne" style="width:48px;height:48px;border-radius:14px"><i:onu:22></span>
 <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:16px">Huawei EG8145V5</b><<fu>><<es>></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap"><<caps>></div>
  <<com>>
 </div>
 <div style="display:flex;gap:8px;align-items:center;position:relative"><button class="btn o sm"><i:refresh:13>Leer ahora</button><button class="btn o sm"><i:externo:13>Abrir en SmartOLT</button><button class="btn o sm" onClick="{{mn.si.ir}}">Más acciones<i:ab:12></button></div>
</div>''', fu=chip(*FUENTE['tr069']), es=chip('ok', 'check', 'En línea · −25.6 dBm'), caps=caps, com=com)


SEG_EQ = T('''<div style="padding:12px 18px 0;display:flex;align-items:center;gap:10px"><div class="segb" style="display:inline-flex"><button class="ts {{pe.estado.cls}}" onClick="{{pe.estado.ir}}"><i:onu:14>Estado</button><button class="ts {{pe.config.cls}}" onClick="{{pe.config.ir}}"><i:aj:14>Configuración</button></div>
 <span class="m2" style="font-size:12.5px">Leído de SmartOLT hace 12 min</span></div>''')

ORIGEN_SO = {'ok': 'Se eligió por la OLT del servicio. Si cambias de OLT, la cuenta se escoge sola.'}
so_ok = (kv('Cuenta', '<b>SmartOLT Centro</b> <button class="lnk" style="margin-left:6px">Abrir</button>') + kv('OLT', '<b>OLT Centro</b> <span class="m2">· en SmartOLT: Centro-MA5800</span>') +
         kv('Puerto', 'PON 0/1/3') + kv('Identificador de la ONU', '<span class="mono" style="font-size:12.5px">HWTC8A1B2C3D</span>') + kv('Perfil de autorización', 'Fibra 50 · GPON') +
         T('<div class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center"><i:info:13><<t>></div>', t=ORIGEN_SO['ok']))
so_sinolt = (alerta('wa', 'alerta', 'Este servicio no tiene una OLT ligada a SmartOLT.', 'Al aprovisionar, Argos buscará la serie de la ONU en las <b>2 cuentas</b> de la empresa (SmartOLT Centro y SmartOLT Norte). Si aparece en las dos, se detiene y te pregunta.') +
             '<div style="display:flex;gap:8px"><button class="btn o sm"><i:link:13>Ligar la OLT en SmartOLT</button><button class="lnk">Ver las cuentas</button></div>')
so_ninguna = (alerta('wa', 'alerta', 'La empresa no tiene una cuenta de SmartOLT encendida y probada.', 'Sin ella, Argos no autoriza la ONU ni lee su estado.') + '<button class="lnk" style="align-self:flex-start">Ver las cuentas</button>')
acs_ok = (kv('ACS en uso', chip('ok', 'check', 'GenieACS de Redes del Valle · operativo')) + kv('PPPoE por el ACS', chip('ok', 'check', 'Encendido')) +
          kv('Firmware', 'V5R020C10S115') + kv('Último contacto', 'hace 2 min'))
acs_no = (alerta('wa', 'alerta', 'Esta empresa no tiene ACS.', 'Sin ACS no se configuran Wi-Fi ni PPPoE de la ONU desde Argos. La ONU sigue funcionando y SmartOLT la sigue autorizando y mostrando.') +
          '<button class="lnk" style="align-self:flex-start">Configurar el ACS</button>')
apr = (kv('Cuenta', '<b>SmartOLT Centro</b>') + kv('OLT', 'OLT Centro · PON 0/1/3') + kv('Perfil de autorización', 'Fibra 50 · GPON (el de esa OLT para el plan)') +
       T('<div style="display:{{cf.sinacs.n}}"><<a>></div><div style="display:{{cf.sinacs.v}}"><<b>></div>', a=kv('Wi-Fi inicial', chip('ok', 'check', 'Por el ACS')), b=kv('Wi-Fi inicial', chip('wa', 'alerta', 'No disponible sin ACS'))) +
       '<div class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center"><i:info:13>Lo usa «Aprovisionar la ONU…» en Más acciones (también desde la orden de Iris).</div>')
cuerpo_cfg = T('''<div style="display:{{pe.config.v}};min-height:0">
 <div style="flex:1.35;min-width:0">
  <<s1>>
 </div>
 <div style="flex:1;min-width:0;border-left:1px solid #F1F5F9" class="sxl"><<s2>><<s3>></div>
</div>''', s1=sec('SmartOLT', '', T('<div style="display:{{cf.okso.v}};flex-direction:column;gap:10px"><<a>></div><div style="display:{{cf.sinolt.v}};flex-direction:column;gap:10px"><<b>></div><div style="display:{{cf.ninguna.v}};flex-direction:column;gap:10px"><<c>></div>', a=so_ok, b=so_sinolt, c=so_ninguna)),
                s2=sec('ACS (TR-069)', '', T('<div style="display:{{cf.sinacs.n}};flex-direction:column;gap:10px"><<a>></div><div style="display:{{cf.sinacs.v}};flex-direction:column;gap:10px"><<b>></div>', a=acs_ok, b=acs_no)),
                s3=sec('Al aprovisionar una ONU nueva', '', apr))
# El «Estado» es la tarjeta aprobada (Pend1203Equipo) sin la tira, que ahora es común a las dos pestañas.
# Un solo valor de ejemplo para la recepción en la ONU en toda la tarjeta (tira, Señal y Problemas): −25.6 dBm.
cuerpo_est = ''.join(T('<div style="display:{{sn.<<k>>.v}};flex-direction:column"><<c>></div>', k=k_, c=cuerpo_equipo('tr069', con_tira=False, senal=k_).replace('{{f.tr069.v}}', '{{pe.estado.v}}').replace('−26.8 dBm', '−25.6 dBm')) for k_ in ('guardada', 'vivo', 'aviso', 'antena'))


def menu_gestion():
    return T('''<div class="mnu" style="display:{{mn.si.v}};right:18px;top:72px;width:340px">
 <div class="mi"><i:refresh:16><div>Volver a aplicar configuración<small>SmartOLT reenvía a la ONU su configuración (VLAN, perfil).</small></div></div>
 <div class="mi"><i:reinicio:16><div>Reiniciar<small>Por la OLT. El cliente queda sin internet 1 a 2 min.</small></div></div>
 <hr>
 <div class="mi" onClick="{{m.aprov.ir}}" style="display:{{est.pend.v}}"><i:onu:16><div>Aprovisionar la ONU…<small>Autoriza la ONU, aplica el Wi-Fi inicial, hace el comodato y activa el servicio.</small></div></div>
 <div class="mi" onClick="{{m.reap.ir}}" style="display:{{est.act.v}}"><i:onu:16><div>Volver a aprovisionar… <<p1>><small>Para cambiar la ONU o repetir la autorización. Confirmar con resumen.</small></div></div>
 <div class="mi rj" onClick="{{m.desap.ir}}" style="display:{{est.act.v}}"><i:x:16><div>Desaprovisionar… <<p2>><small style="color:inherit;opacity:.8">Quita la ONU de SmartOLT; el cliente se queda sin internet. Pide motivo.</small></div></div>
 <hr>
 <div class="mi" onClick="{{m.camb.ir}}"><i:caja:16><div>Cambiar el equipo en comodato…<small>Sale uno y entra otro en un paso, con motivo y destino del que sale.</small></div></div>
 <hr>
 <div class="mi"><i:candado:16><div>Cambiar usuario y clave de la ONU<small>La página web de la ONU. Solo admin y técnico.</small></div></div>
 <div class="mi rj"><i:fabrica:16><div>Restaurar de fábrica…<small style="color:inherit;opacity:.8">Borra su configuración. Pide motivo y escribir el código del servicio.</small></div></div>
</div>''', p1='', p2='')


form_apr = T('''
 <div class="pn" style="flex-direction:row;gap:12px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:11px"><i:onu:17></span><div style="flex:1;font-size:13px;line-height:1.45"><b>SmartOLT Centro</b> · OLT Centro · PON 0/1/3<div class="m2">Perfil Fibra 50 · GPON · Wi-Fi inicial por el ACS</div></div><button class="lnk">Ver configuración</button></div>
 <div class="gt">Equipo</div>
 <div><div class="lb">Tipo<span class=req>*</span></div><span class="sgm"><span class="on">ONU (fibra)</span><span>CPE inalámbrico</span><span>Router TR-069</span></span></div>
 <div class="g2"><<serie>><<unidad>></div>
 <div class="g2"><<mac>><<modelo>></div>
 <div class="gt sx" style="padding-top:14px">Wi-Fi inicial <span class="m2" style="text-transform:none;letter-spacing:0;font-weight:500">· por el ACS; opcional</span></div>
 <div class="g2"><<ssid>><<clave>></div>
 <div class="m2" style="font-size:12.5px;line-height:1.5;display:flex;gap:6px"><i:info:14>Corre en segundo plano: autoriza la ONU en SmartOLT, aplica el Wi-Fi, asigna IP, hace el comodato y activa el servicio. El avance va en la isla.</div>''',
              serie=campo('Serie de la ONU', 'HWTC8A1B2C3D', True, '', 'Como la imprime la etiqueta.'), unidad=campo('Equipo de la bodega', 'Huawei EG8145V5 · Mi bodega', False, 'sel', 'Hace el comodato con esa unidad.'),
              mac=campo('MAC', '~Opcional'), modelo=campo('Modelo', 'EG8145V5'), ssid=campo('Nombre de la red', 'CASA_MENDEZ'), clave=campo('Clave', '~8 a 32 caracteres', False, '', 'Argos no la guarda.', 'candado'))
p_apr = lado('m', 'aprov', 'onu', 'nf', 'Aprovisionar la ONU de S-000412', 'Rosa Méndez · pendiente de instalación', form_apr,
             '<span class="m2" style="flex:1;font-size:12.5px">Sigue en segundo plano; el avance va en la isla.</span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Aprovisionar</button>', 560)
m_reap2 = modal('m', 'reap', 'nf', 'onu', '¿Volver a aprovisionar la ONU de Rosa Méndez?', res2([('Servicio', 'S-000412 · Casa'), ('ONU actual', 'HWTC8A1B2C3D'), ('ONU nueva', 'La de la serie que escribas')]) +
                T('<div class="g2"><<a>><<b>></div>', a=campo('Serie de la ONU nueva', '~Vacía = la misma ONU', False, '', 'Para cambiar la ONU sin pasar por Inventario.'), b=campo('Motivo', 'La ONU se cambió por garantía')) +
                '<div class="m2">SmartOLT la vuelve a autorizar con el perfil de su OLT y el Wi-Fi inicial. El cliente se desconecta unos segundos. Con la misma serie ya autorizada, usa «Volver a aplicar configuración».</div>',
                '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:onu:15>Volver a aprovisionar</button>')
m_desap = modal('m', 'desap', 'er', 'x', '¿Desaprovisionar la ONU de Rosa Méndez?', res2([('Servicio', 'S-000412 · Casa'), ('ONU', 'HWTC8A1B2C3D'), ('Comodato', 'Sigue a su nombre hasta recuperarlo')]) +
                T('<div><div class="lb">Motivo<span class=req>*</span></div><div class="in" style="min-height:44px;align-items:flex-start">El cliente cambió de casa; la ONU se instala en la nueva</div></div>') +
                '<div class="m2">SmartOLT quita la ONU de la OLT y el cliente se queda sin internet hasta aprovisionarla otra vez.</div>',
                '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn rr"><i:x:15>Desaprovisionar</button>', 540)
ISLA_APR = T('<div style="display:{{m.curso.v}}"><<i>></div>', i=idn('<span>Aprovisionando <b>S-000412</b> · Wi-Fi inicial · <b class="num">3 de 4</b> pasos</span><div class="barr"><i style="width:75%"></i></div>'))
V_G, L_G = velo('m', ['aprov', 'reap', 'desap'])
LOG_G = L_G + (" const cf = st.cf || 'ok'; out.cf.okso = { v: cf === 'sinolt' || cf === 'ninguna' ? 'none' : 'flex' };"
               " out.cf.sinacs.n = cf === 'sinacs' ? 'none' : 'flex'; out.est = { pend: { v: st.est === 'pend' ? 'flex' : 'none' }, act: { v: st.est === 'pend' ? 'none' : 'flex' } };")
CSS_G = CSS_EQ + '.osc .sxl{border-color:#222A40!important}'
cuerpo_g = T('<div style="display:flex;flex-direction:column"><<t>><<s>><div style="display:flex;flex-direction:column;margin-top:4px"><<e>><<c>></div></div>', t=tira_gestion(), s=SEG_EQ, e=cuerpo_est, c=cuerpo_cfg) + menu_gestion()
tablero('Pend1203EquipoGestion.dc.html', 'Equipo · gestión integrada a la tarjeta (pendiente de aprobación): pestañas Estado y Configuración (cuenta y OLT de SmartOLT, ACS en uso, «al aprovisionar»), comodato en la tira y aprovisionar, volver a aprovisionar, desaprovisionar y cambiar el equipo en «Más acciones»',
        ficha_serv(cuerpo_g, V_G + p_apr + m_reap2 + m_desap + ISLA_APR +
                   nota('Pestaña y configuración', 'pe', [('estado', 'Estado'), ('config', 'Configuración')], 'left:124px;bottom:24px;top:auto;width:300px').replace('</div></div>', T(
                       '<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{cf.sinolt.ir}}">OLT sin ligar</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{cf.ninguna.ir}}">Sin cuenta</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{cf.sinacs.ir}}">Sin ACS</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{cf.ok.ir}}">Todo bien</button></div></div>'), 1) +
                   nota('Señal', 'sn', [('guardada', 'Guardada'), ('vivo', 'En vivo'), ('aviso', 'Sin lectura en vivo'), ('antena', 'Antena')], 'left:450px;bottom:24px;top:auto;width:240px').replace('</div></div>', T('<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{ays.si.ir}}">«?» con límites</button></div></div>'), 1) +
                   nota('Comodato, menú y acciones', 'cm', [('comodato', 'En comodato'), ('recuperar', 'Por recuperar'), ('ninguno', 'Sin comodato')], 'left:auto;right:40px;bottom:24px;top:auto;width:320px').replace('</div></div>', T(
                       '<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{mn.si.ir}}">Más acciones</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.aprov.ir}}">Aprovisionar (panel)</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.reap.ir}}">Volver a aprovisionar</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.desap.ir}}">Desaprovisionar (nivel 2)</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.curso.ir}}">Aprovisionando (isla)</button></div></div>'), 1)),
        tlogic({'pe': (['estado', 'config'], 'estado'), 'cf': (['ok', 'sinolt', 'ninguna', 'sinacs'], 'ok'), 'cm': (['comodato', 'recuperar', 'ninguno'], 'comodato'), 'mn': (['no', 'si'], 'no'),
                'm': (['no', 'aprov', 'reap', 'desap', 'curso'], 'no'), 'f': (['tr069'], 'tr069'), 'rol': (['admin'], 'admin'), 'sn': (['guardada', 'vivo', 'aviso', 'antena'], 'guardada'), 'ays': (['no', 'si'], 'no')}, None, LOG_G), CSS_G)

# teléfono: la misma tarjeta con las pestañas Estado y Configuración y todas las acciones en la hoja inferior
mg_tira = T('''<div class="mcd"><div class="ml"><div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:40px;height:40px"><i:onu:19></span><div style="flex:1;min-width:0"><b style="font-size:15px">Huawei EG8145V5</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><<f>><<e>></div></div></div>
 <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="cap"><i:wifi:13>2.4 y 5 GHz</span><span class="cap"><i:lan:13>4 LAN</span><span class="cap"><i:tv:13>CATV</span></div>
 <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><<c>><span class="m2" style="font-size:12px">serie HWTC8A1B2C3D · desde 14 mar 2026</span></div></div></div>''', f=chip(*FUENTE['tr069']), e=chip('ok', 'check', 'En línea · −25.6 dBm'), c=chip('ok', 'caja', 'En comodato'))
mg_seg = '<div class="segb" style="display:flex"><button class="ts {{pe.estado.cls}}" style="flex:1;justify-content:center" onClick="{{pe.estado.ir}}">Estado</button><button class="ts {{pe.config.cls}}" style="flex:1;justify-content:center" onClick="{{pe.config.ir}}">Configuración</button></div>'
def senal_movil(k_):
    filas_ = ''.join(T('<div class="kv2" style="align-items:center"><span><<a>></span><span style="display:flex;gap:6px;align-items:center"><b class="mono" style="font-size:12px"><<v>></b><<c>></span></div>', a=a, v=v, c=chip(*c_)) for a, b, v, c_ in SENAL[k_])
    av = alerta('wa', 'reloj', 'No se leyó en vivo.', 'Una lectura por minuto: se muestra la guardada.') if k_ == 'aviso' else ''
    return T('''<div style="display:{{sn.<<k>>.v}};flex-direction:column;gap:6px"><div class="gt" style="padding:4px 4px 0;display:flex;align-items:center;gap:6px"><span style="flex:1">Señal</span><span class="m2" style="text-transform:none;letter-spacing:0;font-weight:500"><<l>></span></div>
 <div class="mcd"><div class="ml"><<av>><<f>></div><div class="ml" style="flex-direction:row;align-items:center;gap:10px"><i:personas:16><div style="flex:1"><b>Equipos conectados</b> <span class="m2">· 4</span></div><button class="btn o sm">Ver</button></div></div></div>''', k=k_, l=LEIDO_SENAL[k_], av=av, f=filas_)


mg_est = T('<div style="display:{{pe.estado.v}};flex-direction:column;gap:10px"><<s>><div class="mcd"><div class="ml"><b style="font-size:13px">Problemas</b><<p>></div></div><<w>></div>', s=''.join(senal_movil(k_) for k_ in ('guardada', 'vivo', 'aviso')), p=probs('tr069').replace('−26.8 dBm', '−25.6 dBm'), w=me_wifi)
mg_cfg = T('''<div style="display:{{pe.config.v}};flex-direction:column;gap:10px">
 <div class="gt" style="padding:4px 4px 0">SmartOLT</div><div class="mcd"><div class="ml"><<a>></div></div>
 <div class="gt" style="padding:4px 4px 0">ACS (TR-069)</div><div class="mcd"><div class="ml"><<b>></div></div>
 <div class="gt" style="padding:4px 4px 0">Al aprovisionar una ONU nueva</div><div class="mcd"><div class="ml"><<c>></div></div>
</div>''', a=kv('Cuenta', 'SmartOLT Centro') + kv('OLT', 'OLT Centro · PON 0/1/3') + kv('ONU', '<span class="mono" style="font-size:12px">HWTC8A1B2C3D</span>') + kv('Perfil', 'Fibra 50 · GPON'),
           b=kv('ACS en uso', chip('ok', 'check', 'GenieACS · operativo')) + kv('PPPoE por el ACS', chip('ok', 'check', 'Encendido')) + kv('Último contacto', 'hace 2 min'),
           c=kv('Wi-Fi inicial', chip('ok', 'check', 'Por el ACS')) + kv('Perfil', 'Fibra 50 · GPON'))
mg_hoja = T('''<div style="display:{{mh.si.v}};position:absolute;inset:0;background:rgba(15,23,42,.4);z-index:8"></div>
<div style="display:{{mh.si.v}};position:absolute;left:0;right:0;bottom:0;z-index:9;background:#fff;border-radius:22px 22px 0 0;padding:8px 8px 20px;flex-direction:column" class="mnu2">
 <div style="width:40px;height:4px;border-radius:9px;background:#CBD5E1;margin:4px auto 8px"></div>
 <div class="mnu" style="position:static;width:auto;box-shadow:none;border:0"><div class="mi"><i:refresh:17>Leer ahora</div><div class="mi"><i:externo:17>Abrir en SmartOLT</div><div class="mi"><i:personas:17>Ver equipos conectados</div><hr><div class="mi"><i:refresh:17>Volver a aplicar configuración</div><div class="mi"><i:reinicio:17>Reiniciar</div><hr><div class="mi"><i:onu:17>Volver a aprovisionar… <<p>></div><div class="mi rj"><i:x:17>Desaprovisionar… <<p>></div><div class="mi"><i:caja:17>Cambiar el equipo en comodato…</div><hr><div class="mi"><i:candado:17>Cambiar usuario y clave de la ONU</div><div class="mi rj"><i:fabrica:17>Restaurar de fábrica…</div></div>
</div>''', p='')
tablero('Pend1203EquipoGestionMovil.dc.html', 'Equipo · gestión integrada en el teléfono (pendiente de aprobación): pestañas Estado y Configuración, comodato en la tira y todas las acciones en la hoja inferior (estado {"pe":"config","mh":"si"})',
        mfr(me_top, me_seg + mg_tira + mg_seg + mg_est + mg_cfg, me_acc, 'cli', mg_hoja), tlogic({'pe': (['estado', 'config'], 'estado'), 'mh': (['no', 'si'], 'no'), 'm': (['no'], 'no'), 'sn': (['guardada', 'vivo', 'aviso'], 'guardada')}), '.osc .mnu2{background:#121828!important}', movil=True)

# ------------------------------------------------------------------ equipos en casa del cliente y sus claves (PM, 4 dic 2026)
# Dentro de la tarjeta Equipo (contratos/equipos-olt-acs.md §10.15). Pendiente de aprobación. Inalámbrico: antena y router
# del cliente; fibra: la ONU de SmartOLT y el router propio si lo hay. La clave se ve con `equipos_cliente.ver_clave`:
# se oculta sola a los 30 s y queda en la bitácora; nunca sale en listas.
CLAVE_EJ = 'Lv9#kq2Tz'
EQC = {
    'inal': [
        ('antena', 'antena', 'Antena del cliente', 'Ubiquiti LiteBeam 5AC Gen2', 'U8K2C4F1A7', 'F4:92:BF:7A:10:2C', '192.168.1.20', 'ubnt', 'cambiada el 2 dic 2026 por Carlos Pérez (técnico)', ('ok', 'caja', 'En comodato · desde 14 mar 2026')),
        ('router', 'router', 'Router del cliente', 'TP-Link Archer C6', '22130B4400917', '50:91:E3:2A:8C:41', '192.168.0.1', 'admin', 'cambiada el 14 mar 2026 al instalar (Iris)', ('ne', 'caja', 'Del cliente · sin comodato')),
    ],
    'fibra': [
        ('onu', 'onu', 'ONU', 'Huawei EG8145V5', 'HWTC8A1B2C3D', '48:57:02:8A:1B:2C', '192.168.100.1', 'telecomadmin', 'la maneja SmartOLT; anotada al instalar', ('ok', 'caja', 'En comodato · desde 14 mar 2026')),
        ('router', 'router', 'Router propio del cliente', 'Mercusys MR70X', 'MR70X2309A1', '9C:A2:F4:11:20:7E', '192.168.1.1', 'admin', 'anotada el 20 nov 2026 por Ana López (soporte)', ('ne', 'caja', 'Del cliente · sin comodato')),
    ],
}


def clave_fila(k):
    """Usuario y clave: ••••••, «Ver» y «Copiar» con permiso; visible 30 s; sin permiso, deshabilitado con el motivo."""
    return T('''<div class="kv2" style="align-items:center"><span>Clave</span><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
 <b class="mono" style="font-size:13px;display:{{cv.oculta.v}};letter-spacing:2px">••••••</b>
 <span style="display:{{cv.visible.v}};gap:6px;align-items:center"><b class="mono" style="font-size:13px"><<c>></b><span class="b wa" style="font-size:11px"><i:reloj:11>Se oculta en 28 s</span></span>
 <span style="display:{{pm.si.v}};gap:4px"><button class="btn g sm" onClick="{{cv.visible.ir}}" style="display:{{cv.oculta.v}}"><i:ojo:13>Ver</button><button class="btn g sm" onClick="{{cv.oculta.ir}}" style="display:{{cv.visible.v}}"><i:ojo:13>Ocultar</button><button class="btn g sm"><i:copiar:13>Copiar</button></span>
 <span style="display:{{pm.no.v}};gap:4px"><button class="btn g sm" disabled style="opacity:.45;cursor:not-allowed" title="Necesitas el permiso «Ver claves de los equipos del cliente»"><i:ojo:13>Ver</button><button class="btn g sm" disabled style="opacity:.45;cursor:not-allowed"><i:copiar:13>Copiar</button></span>
 <button class="lnk" onClick="{{m.clave.ir}}">Cambiar clave</button>
</span></div>''', c=CLAVE_EJ if k == 'antena' else '••••••')


def equipo_card(k, ico, rol, modelo, serie, mac, ip, usuario, cambio, com, primero):
    clave = clave_fila(k) if primero else T('<div class="kv2" style="align-items:center"><span>Clave</span><span style="display:flex;gap:6px;align-items:center"><b class="mono" style="font-size:13px;letter-spacing:2px">••••••</b><span style="display:{{pm.si.v}};gap:4px"><button class="btn g sm"><i:ojo:13>Ver</button><button class="btn g sm"><i:copiar:13>Copiar</button></span><span style="display:{{pm.no.v}}"><button class="btn g sm" disabled style="opacity:.45;cursor:not-allowed"><i:ojo:13>Ver</button></span><button class="lnk">Cambiar clave</button></span></div>')
    return T('''<div class="pn" style="gap:10px;flex:1;min-width:0">
 <div style="display:flex;gap:10px;align-items:flex-start"><span class="ico ne" style="width:38px;height:38px;border-radius:11px"><i:<<i>>:18></span>
  <div style="flex:1;min-width:0"><b style="font-size:14px"><<r>></b><div class="m2" style="font-size:12.5px"><<m>></div></div>
  <button class="ib" aria-label="Editar <<r>>" onClick="{{m.editar.ir}}" style="width:30px;height:30px"><i:editar:14></button></div>
 <div><<com>></div>
 <div style="display:flex;flex-direction:column">
  <<kv1>><<kv2>>
  <div class="kv2" style="align-items:center"><span>IP de gestión</span><span style="display:flex;gap:6px;align-items:center"><b class="mono" style="font-size:12.5px"><<ip>></b><button class="lnk"><i:externo:12> Abrir</button></span></div>
  <<kv3>>
  <<cl>>
 </div>
 <div class="m2" style="font-size:12px;display:flex;gap:5px;align-items:center"><i:candado:12>Clave <<cb>></div>
</div>''', i=ico, r=rol, m=modelo, com=chip(*com), ip=ip, cb=cambio, cl=clave,
             kv1=kv('Serie', T('<span class="mono" style="font-size:12.5px"><<s>></span>', s=serie)), kv2=kv('MAC', T('<span class="mono" style="font-size:12.5px"><<s>></span>', s=mac)), kv3=kv('Usuario', T('<span class="mono" style="font-size:12.5px"><<s>></span>', s=usuario)))


def equipos_sec(t):
    cards = ''.join(equipo_card(k, ico, rol, mod, se, mac, ip, us, cb, com, i == 0) for i, (k, ico, rol, mod, se, mac, ip, us, cb, com) in enumerate(EQC[t]))
    sub = 'Antena y router en casa del cliente.' if t == 'inal' else 'La ONU de SmartOLT y el router propio del cliente.'
    return T('''<div style="display:{{tp.<<t>>.v}};flex-direction:column"><<s>></div>''', t=t, s=sec('Equipos en casa del cliente', T('<span class="m2" style="font-size:12px;text-transform:none"><<x>></span><button class="btn o sm" onClick="{{m.agregar.ir}}"><i:mas1:13>Agregar equipo</button>', x=sub),
             T('<div style="display:flex;gap:12px"><<c>></div><div class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center"><i:info:13>Ver o copiar una clave queda en la bitácora (quién, cuándo y de qué equipo, nunca la clave). Nunca sale en listas, avisos ni en el portal.</div>', c=cards)))


AVISO_CLAVE = T('<div style="display:{{cv.visible.v}}"><<i>></div>', i=idn('<span><i:candado:14> Viste la clave de la antena de Rosa Méndez: <b>quedó registrado en la bitácora</b>. Se oculta en 30 s.</span>'))
m_clave = modal('m', 'clave', 'nf', 'llave', 'Cambiar la clave de la antena del cliente', res2([('Servicio', 'S-000412 · Casa'), ('Equipo', 'Ubiquiti LiteBeam 5AC Gen2 · U8K2C4F1A7')]) +
                T('<div class="g2"><<a>><<b>></div>', a=campo('Usuario', 'ubnt'), b=campo('Clave nueva', '~Escríbela', True, '', 'Se guarda cifrada; nadie la ve sin permiso.', 'candado')) +
                '<div class="m2">Argos solo la anota: no la cambia en el equipo. Cámbiala primero en la antena.</div>',
                '<button class="btn g">Cancelar</button><span style="flex:1"></span><button class="btn p"><i:check:15>Guardar clave</button>')
form_eqc = T('''<div><div class="lb">Equipo<span class=req>*</span></div><span class="sgm"><span class="on">Antena del cliente</span><span>Router del cliente</span><span>ONU</span></span></div>
 <div class="g2"><<ma>><<mo>></div>
 <div class="g2"><<se>><<mac>></div>
 <div class="g2"><<ip>><<pu>></div>
 <div class="g2"><<us>><<un>></div>
 <div class="m2" style="font-size:12.5px;line-height:1.5;display:flex;gap:6px"><i:info:14>La clave se anota aparte, con «Cambiar clave». El técnico también las anota desde Iris al cerrar la instalación.</div>''',
             ma=campo('Marca', 'Ubiquiti'), mo=campo('Modelo', 'LiteBeam 5AC Gen2'), se=campo('Serie', 'U8K2C4F1A7'), mac=campo('MAC', 'F4:92:BF:7A:10:2C'),
             ip=campo('IP de gestión', '192.168.1.20', False, '', 'IP o nombre con que se entra.'), pu=campo('Puerto', '443'), us=campo('Usuario', 'ubnt'),
             un=campo('Equipo en comodato', 'LiteBeam 5AC · U8K2C4F1A7', False, 'sel', 'Del inventario del servicio.'))
p_eqc = lado('m', 'editar', 'antena', 'nf', 'Editar la antena del cliente', 'S-000412 · Casa · versión 2', form_eqc,
             '<span class="m2" style="flex:1;font-size:12.5px">Los cambios quedan en la bitácora.</span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Guardar</button>', 520)
p_eqc_n = lado('m', 'agregar', 'mas1', 'nf', 'Agregar un equipo del cliente', 'S-000412 · Casa', form_eqc.replace('class="on">Antena del cliente</span><span>Router del cliente', '>Antena del cliente</span><span class="on">Router del cliente').replace('Ubiquiti', '~Marca').replace('LiteBeam 5AC Gen2', '~Modelo').replace('U8K2C4F1A7', '~Serie').replace('F4:92:BF:7A:10:2C', '~MAC').replace('192.168.1.20', '~192.168.0.1').replace('ubnt', '~Usuario'),
               '<button class="btn g">Cancelar</button><span style="flex:1"></span><button class="btn p"><i:check:15>Agregar</button>', 520)
V_E, L_E = velo('m', ['clave', 'editar', 'agregar'])
senal_ant = senal_sec('antena').replace('{{ays.si.v}}', 'none')
cuerpo_eqc = T('''<div style="display:flex;flex-direction:column">
 <div style="padding:12px 18px 0;display:flex;align-items:center;gap:10px"><div class="segb" style="display:inline-flex"><button class="ts on"><i:onu:14>Estado</button><button class="ts"><i:aj:14>Configuración</button></div><span class="m2" style="font-size:12.5px;display:{{tp.fibra.v}}">Leído de SmartOLT hace 12 min</span></div>
 <<e1>><<e2>>
 <div style="display:{{tp.inal.v}}"><div style="flex:1;min-width:0;max-width:560px"><<s>></div></div>
</div>''', s=senal_ant, e1=equipos_sec('inal'), e2=equipos_sec('fibra'))
tablero('Pend1203EquiposCliente.dc.html', 'Equipos en casa del cliente (pendiente de aprobación): inalámbrico (antena y router del cliente) o fibra (ONU y router propio), cada uno con marca, modelo, serie, MAC, IP de gestión con «Abrir», usuario y clave ••••••; «Ver» y «Copiar» con permiso (se oculta a los 30 s y queda en la bitácora), sin permiso deshabilitado con el motivo; «Cambiar clave» en diálogo y agregar o editar en panel lateral',
        ficha_serv(cuerpo_eqc, V_E + m_clave + p_eqc + p_eqc_n + AVISO_CLAVE +
                   nota('Servicio y clave', 'tp', [('inal', 'Inalámbrico'), ('fibra', 'Fibra')], 'left:124px;bottom:24px;top:auto;width:330px').replace('</div></div>', T(
                       '<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{cv.visible.ir}}">Clave visible</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{cv.oculta.ir}}">Oculta</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{pm.no.ir}}">Sin permiso</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.clave.ir}}">Cambiar clave</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.editar.ir}}">Editar (lateral)</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.agregar.ir}}">Agregar</button></div></div>'), 1), T('<span style="display:{{tp.inal.v}}">Rosa Méndez · Inalámbrico 20 · MK Norte · Redes del Valle</span><span style="display:{{tp.fibra.v}}">Rosa Méndez · Fibra 50 · MK Centro · Redes del Valle</span>')),
        tlogic({'tp': (['inal', 'fibra'], 'inal'), 'cv': (['oculta', 'visible'], 'oculta'), 'pm': (['si', 'no'], 'si'), 'm': (['no', 'clave', 'editar', 'agregar'], 'no'), 'ays': (['no', 'si'], 'no')}, None, L_E), CSS_G)

# teléfono
def equipo_movil(k, ico, rol, modelo, serie, mac, ip, usuario, cambio, com, primero):
    clave = (T('''<div class="kv2" style="align-items:center"><span>Clave</span><span style="display:flex;gap:6px;align-items:center"><b class="mono" style="font-size:13px;display:{{cv.oculta.v}};letter-spacing:2px">••••••</b><b class="mono" style="font-size:13px;display:{{cv.visible.v}}"><<c>></b></span></div>
 <div style="display:flex;gap:6px"><button class="btn o sm" style="flex:1;display:{{cv.oculta.v}};justify-content:center"><i:ojo:13>Ver</button><button class="btn o sm" style="flex:1;display:{{cv.visible.v}};justify-content:center"><i:ojo:13>Ocultar · 28 s</button><button class="btn o sm" style="flex:1;justify-content:center"><i:copiar:13>Copiar</button><button class="btn o sm" style="flex:1;justify-content:center"><i:llave:13>Cambiar</button></div>''', c=CLAVE_EJ)
             if primero else '<div class="kv2"><span>Clave</span><b class="mono" style="letter-spacing:2px">••••••</b></div><div style="display:flex;gap:6px"><button class="btn o sm" style="flex:1;justify-content:center"><i:ojo:13>Ver</button><button class="btn o sm" style="flex:1;justify-content:center"><i:copiar:13>Copiar</button><button class="btn o sm" style="flex:1;justify-content:center"><i:llave:13>Cambiar</button></div>')
    return T('''<div class="mcd"><div class="ml" style="gap:8px"><div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:11px"><i:<<i>>:17></span><div style="flex:1;min-width:0"><b><<r>></b><div class="m2" style="font-size:12px"><<m>></div></div><button class="ib" style="width:30px;height:30px"><i:editar:14></button></div>
 <div><<com>></div><<kv1>><<kv2>><div class="kv2"><span>IP de gestión</span><span><b class="mono" style="font-size:12px"><<ip>></b> <button class="lnk">Abrir</button></span></div><<kv3>><<cl>>
 <div class="m2" style="font-size:11.5px"><i:candado:11> Clave <<cb>></div></div></div>''', i=ico, r=rol, m=modelo, com=chip(*com), ip=ip, cb=cambio, cl=clave,
             kv1=kv('Serie', T('<span class="mono" style="font-size:12px"><<s>></span>', s=serie)), kv2=kv('MAC', T('<span class="mono" style="font-size:12px"><<s>></span>', s=mac)), kv3=kv('Usuario', T('<span class="mono" style="font-size:12px"><<s>></span>', s=usuario)))


mq_body = T('''<div class="gt" style="padding:4px 4px 0;display:flex;align-items:center"><span style="flex:1">Equipos en casa del cliente</span><button class="lnk" style="text-transform:none;letter-spacing:0">+ Agregar</button></div><<c>>
<div style="display:{{cv.visible.v}}"><<av>></div>''', c=''.join(equipo_movil(k, ico, rol, mod, se, mac, ip, us, cb, com, i == 0) for i, (k, ico, rol, mod, se, mac, ip, us, cb, com) in enumerate(EQC['inal'])),
            av=alerta('ne', 'candado', 'Quedó registrado en la bitácora.', 'Viste la clave de la antena. Se oculta en 30 s.'))
tablero('Pend1203EquiposClienteMovil.dc.html', 'Equipos en casa del cliente · teléfono (pendiente de aprobación): antena y router del cliente con la clave ••••••, «Ver» (30 s, queda en la bitácora), «Copiar» y «Cambiar» (estado {"cv":"visible"})',
        mfr(me_top, me_seg + mq_body, '', 'cli'), tlogic({'cv': (['oculta', 'visible'], 'oculta'), 'pm': (['si', 'no'], 'si')}), '', movil=True)

# ------------------------------------------------------------------ límites de la señal (PM, 4 dic 2026: configurables, el estándar como base, por tecnología)
# Configuración › Integraciones › SmartOLT › «Límites de señal». Pendiente de aprobación. Los aplica el servidor
# (contratos/equipos-olt-acs.md §10.14); aquí se eligen el perfil y, en «Personalizado», los valores.
FUENTE_G984 = 'ITU-T G.984.2'
FIBRA = {
    'bplus': [('Recepción en la ONU', '1490 nm', '−27 dBm', '−8 dBm', '2 dB', FUENTE_G984 + ' Enm. 1: sensibilidad y sobrecarga de la ONU', True),
              ('Recepción en la OLT', '1310 nm', '−28 dBm', '−8 dBm', '2 dB', FUENTE_G984 + ' Enm. 1: receptor de la OLT', True),
              ('Transmisión de la ONU', '1310 nm', '+0.5 dBm', '+5 dBm', '—', FUENTE_G984 + ': potencia media lanzada', True),
              ('Temperatura de la ONU', '', 'aviso 60 °C', 'crítico 70 °C', '—', 'De Argos: rango habitual de operación de las ONU', False),
              ('CATV óptico', '1550 nm', '−10 dBm', '+2 dBm', '2 dB', 'De Argos: receptor de un overlay CATV', False)],
}
FIBRA['cplus'] = [(a, b, ('−30 dBm' if i == 0 else '−32 dBm' if i == 1 else c), ('−12 dBm' if i == 1 else d), e, f.replace('Enm. 1', 'Enm. 2'), g) for i, (a, b, c, d, e, f, g) in enumerate(FIBRA['bplus'])]
FIBRA['perso'] = [(a, b, ('−25 dBm' if i == 0 else c), d, e, 'Personalizado (base: ' + f.split(':')[0] + ')', False) for i, (a, b, c, d, e, f, g) in enumerate(FIBRA['bplus'])]
ANTENA = [('Señal del cliente', 'RSSI', 'bien desde −65 dBm', 'mal bajo −75 dBm'), ('Relación señal a ruido', 'SNR', 'bien desde 25 dB', 'mal bajo 15 dB'),
          ('Calidad del enlace', 'CCQ o equivalente', 'bien desde 80 %', 'mal bajo 60 %')]
CL = 'minmax(0,1.3fr) 120px 120px 90px minmax(0,1.6fr)'


def celda(v, editable, err=False):
    if v == '—':
        return '<span class="m2">—</span>'
    if editable:
        return T('<span class="in <<e>>" style="padding:6px 10px;font-size:13px;min-height:0"><<v>></span>', v=v, e='err' if err else '')
    return T('<span style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><i:candado:12:#94A3B8><b class="mono" style="font-size:12.5px"><<v>></b></span>', v=v)


def filas_fibra(k):
    out = ''
    for i, (a, b, mn, mx, av, f, fijo) in enumerate(FIBRA[k]):
        editable = (k == 'perso') or not fijo
        err = k == 'perso' and i == 0
        out += T('<div class="tr" style="grid-template-columns:<<c>>;align-items:start"><div style="min-width:0"><b><<a>></b><<b>></div><div><<mn>><<em>></div><div><<mx>></div><div><<av>></div><span class="m2" style="font-size:12px;line-height:1.4"><<f>></span></div>',
                 c=CL, a=a, b=(T('<div class="m2" style="font-size:12px"><<x>></div>', x=b) if b else ''), mn=(T('<span style="display:{{er.e422.n}}"><<x>></span><span style="display:{{er.e422.v}}"><<y>></span>', x=celda(mn, editable), y=celda('−5 dBm', True, True)) if err else celda(mn, editable)),
                 em=(T('<div class="erm" style="display:{{er.e422.v}}"><i:alerta:12>Debe ser menor que «Saturada sobre» (−8 dBm).</div>') if err else ''), mx=celda(mx, editable), av=celda(av, editable), f=f)
    return out


PERFILES_F = [('bplus', 'Estándar B+', 'De fábrica. La clase más común de las redes GPON.', 'Recomendado'), ('cplus', 'Estándar C+', 'Para OLT con óptica C+ (enlaces más largos).', ''),
              ('perso', 'Personalizado', 'Tus propios valores; el estándar queda como referencia.', '')]
perf_f = '<div style="display:flex;gap:10px">' + ''.join(T('<div class="orig {{pf.<<k>>.cls}}" onClick="{{pf.<<k>>.ir}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px"><<t>><<r>></b><small><<d>></small></div></div>', k=k, t=t_, d=d, r=(T(' <span class="b ok" style="margin-left:4px"><<x>></span>', x=r) if r else '')) for k, t_, d, r in PERFILES_F) + '</div>'
tab_fibra = T('''<div style="display:{{t.fibra.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:14px 18px 0;display:flex;flex-direction:column;gap:12px">
  <div style="display:{{er.e409.v}}"><<a409>></div>
  <div class="lb" style="margin:0">Perfil</div><<perf>>
 </div>
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px;margin-top:14px"><span>Nivel</span><span>Mal bajo</span><span>Saturada sobre</span><span>Aviso</span><span>Fuente</span></div>
 <div class="sc" style="flex:1">
  <div style="display:{{pf.bplus.v}};flex-direction:column"><<b>></div><div style="display:{{pf.cplus.v}};flex-direction:column"><<cc>></div><div style="display:{{pf.perso.v}};flex-direction:column"><<p>></div>
  <div class="m2" style="font-size:12.5px;padding:12px 18px;display:flex;gap:6px;line-height:1.5"><i:info:14><span>Recepción: bajo el mínimo es <b>mal</b>; entre el mínimo y el mínimo más el margen, <b>aviso</b>; sobre el máximo, <b>saturada</b>. Transmisión fuera de rango, aviso. El margen de aviso de 2 dB es de Argos, no del estándar. Con un perfil estándar solo se editan la temperatura y el CATV.</span></div>
 </div>
</div>''', c=CL, a409=alerta('er', 'alerta', 'No se guardó: otro usuario cambió los límites (409).', 'Vuelve a cargarlos y repite el cambio.', '<button class="btn o sm" style="flex:0 0 auto"><i:refresh:13>Recargar</button>'),
               perf=perf_f, b=filas_fibra('bplus'), cc=filas_fibra('cplus'), p=filas_fibra('perso'))
filas_ant = ''.join(T('<div class="tr" style="grid-template-columns:minmax(0,1.3fr) 150px 150px minmax(0,1.6fr);align-items:start"><div><b><<a>></b><div class="m2" style="font-size:12px"><<b>></div></div><div><<x>></div><div><<y>></div><span class="m2" style="font-size:12px;line-height:1.4">Guías de alineación de Ubiquiti airMAX y MikroTik Wireless (no hay estándar formal)</span></div>',
                      a=a, b=b, x=T('<span style="display:{{pa.est.v}}"><<v>></span><span style="display:{{pa.perso.v}}"><<w>></span>', v=celda(x, False), w=celda(x, True)),
                      y=T('<span style="display:{{pa.est.v}}"><<v>></span><span style="display:{{pa.perso.v}}"><<w>></span>', v=celda(y, False), w=celda(y, True))) for a, b, x, y in ANTENA)
tab_ant = T('''<div style="display:{{t.antenas.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:14px 18px 0;display:flex;flex-direction:column;gap:12px">
  <<al>>
  <div class="lb" style="margin:0">Perfil</div>
  <div style="display:flex;gap:10px"><div class="orig {{pa.est.cls}}" onClick="{{pa.est.ir}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Estándar <span class="b ok" style="margin-left:4px">Recomendado</span></b><small>De fábrica: las guías de los fabricantes.</small></div></div><div class="orig {{pa.perso.cls}}" onClick="{{pa.perso.ir}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Personalizado</b><small>Tus propios valores.</small></div></div></div>
 </div>
 <div class="lh" style="grid-template-columns:minmax(0,1.3fr) 150px 150px minmax(0,1.6fr);padding:9px 18px;margin-top:14px"><span>Nivel</span><span>Bien</span><span>Mal</span><span>Fuente</span></div>
 <div class="sc" style="flex:1"><<f>><div class="m2" style="font-size:12.5px;padding:12px 18px;display:flex;gap:6px"><i:info:14>Más es mejor: desde «bien» está bien; entre «mal» y «bien», aviso; bajo «mal», mal. El piso de ruido es informativo, sin estado.</div></div>
</div>''', al=alerta('cy', 'info', 'Las antenas todavía no tienen lectura.', 'Estos límites quedan listos y se aplican en cuanto haya una fuente de lectura.'), f=filas_ant)
ORIGEN_L = T('<span style="display:{{pf.bplus.v}}"><<a>></span><span style="display:{{pf.cplus.v}}"><<b>></span><span style="display:{{pf.perso.v}}"><<b>></span>', a=chip('ne', 'edif', 'De fábrica'), b=chip('cy', 'edif', 'De la empresa · versión 3'))
cont_lim = T('''<section class="isla pan" style="flex:1;min-width:0">
 <div style="padding:14px 18px 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
  <div class="segb" style="display:inline-flex"><button class="ts {{t.fibra.cls}}" onClick="{{t.fibra.ir}}"><i:pon:14>Fibra</button><button class="ts {{t.antenas.cls}}" onClick="{{t.antenas.ir}}"><i:antena:14>Antenas</button></div>
  <span style="flex:1"></span><span class="m2" style="font-size:12.5px">Origen:</span><<o>>
 </div>
 <<f>><<a>>
 <div class="pf"><button class="btn o" onClick="{{m.rest.ir}}"><i:refresh:14>Restablecer al estándar</button><span style="flex:1"></span><span class="m2" style="font-size:12.5px">Los evalúa el servidor: diagnóstico, problemas y alertas usan estos mismos.</span></div>
</section>''', o=ORIGEN_L, f=tab_fibra, a=tab_ant)
ISLA_LIM = T('<div style="display:{{pf.perso.v}}"><<i>></div>', i=idn(T('<span class="dt"></span><span>2 cambios sin guardar</span><span class="bt o">Descartar</span><span class="bt p">Guardar</span>')))
m_rest = modal('m', 'rest', 'nf', 'refresh', '¿Restablecer los límites de fibra al estándar?', res2([('Tecnología', 'Fibra'), ('Perfil', 'Personalizado → Estándar B+'), ('Empresa', EMPRESA)]) +
               '<div class="m2">Vuelven los valores de fábrica (ITU-T G.984.2 clase B+, con temperatura y CATV de Argos). El diagnóstico y las alertas los usan desde ya.</div>',
               '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:refresh:15>Restablecer</button>')
V_L, L_L = velo('m', ['rest'])
tablero('Pend1203LimitesSenal.dc.html', 'Límites de señal (pendiente de aprobación): Fibra (Estándar B+ de fábrica, C+ o Personalizado, con la fuente de cada valor, temperatura y CATV) y Antenas (estándar de los fabricantes o personalizado), origen, restablecer (nivel 1), 409 y 422',
        shell2('aj', ['Ajustes', 'Comunicación e integraciones', 'Integraciones', 'SmartOLT', 'Límites de señal'], head('Límites de señal', 'Cuándo un nivel de la señal está bien, en aviso o mal, por tecnología. El estándar es la base; los cambios son de ' + EMPRESA + '.', TEMA_HINT, 'Ayuda: límites de señal') + cont_lim,
               V_L + m_rest + ISLA_LIM + nota('Límites', 't', [('fibra', 'Fibra'), ('antenas', 'Antenas')], 'left:124px;bottom:24px;top:auto;width:300px').replace('</div></div>', T(
                   '<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{pf.bplus.ir}}">B+</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{pf.cplus.ir}}">C+</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{pf.perso.ir}}">Personalizado</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{er.e422.ir}}">422 en el campo</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{er.e409.ir}}">409 versión</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.rest.ir}}">Restablecer (nivel 1)</button></div></div>'), 1)),
        tlogic({'t': (['fibra', 'antenas'], 'fibra'), 'pf': (['bplus', 'cplus', 'perso'], 'bplus'), 'pa': (['est', 'perso'], 'est'), 'er': (['no', 'e409', 'e422'], 'no'), 'm': (['no', 'rest'], 'no')}, None, L_L))

# teléfono
ml_top = mtop('Límites de señal', 'Ajustes · SmartOLT', LUNA)
ml_rows = ''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<a>></b><<x>></div><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:12px"><div><span class="m2">Mal bajo</span><div><<mn>></div></div><div><span class="m2">Saturada sobre</span><div><<mx>></div></div><div><span class="m2">Aviso</span><div><<av>></div></div></div><span class="m2" style="font-size:11.5px"><<f>></span></div>',
                    a=a, x='', mn=T('<span style="display:{{pf.perso.n}}"><<v>></span><span style="display:{{pf.perso.v}}"><<w>></span>', v=celda(mn, not fijo), w=celda(mnp, True)), mx=T('<span style="display:{{pf.perso.n}}"><<v>></span><span style="display:{{pf.perso.v}}"><<w>></span>', v=celda(mx, not fijo), w=celda(mx, True)),
                    av=T('<span style="display:{{pf.perso.n}}"><<v>></span><span style="display:{{pf.perso.v}}"><<w>></span>', v=celda(av, not fijo), w=celda(av, True)), f=f) for (a, b, mn, mx, av, f, fijo), (_a, _b, mnp, _c, _d, _e, _f) in zip(FIBRA['bplus'], FIBRA['perso']))
ml_body = T('''<div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center"><i:pon:14>Fibra</button><button class="ts" style="flex:1;justify-content:center"><i:antena:14>Antenas</button></div>
<div style="display:flex;align-items:center;gap:8px;padding:0 4px"><span class="m2" style="font-size:12.5px">Origen:</span><span style="display:{{pf.perso.n}}"><<o1>></span><span style="display:{{pf.perso.v}}"><<o2>></span></div>
<div class="orig {{pf.bplus.cls}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Estándar B+ <span class="b ok" style="margin-left:4px">De fábrica</span></b></div></div>
<div class="orig {{pf.cplus.cls}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Estándar C+</b></div></div>
<div class="orig {{pf.perso.cls}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Personalizado</b><small>Tus propios valores.</small></div></div>
<div class="mcd"><<r>></div>''', o1=chip('ne', 'edif', 'De fábrica'), o2=chip('cy', 'edif', 'De la empresa'), r=ml_rows)
ml_acc = T('<div class="cacc"><button class="btn o">Restablecer</button><button class="btn p" style="display:{{pf.perso.v}}">Guardar 2 cambios</button></div>')
tablero('Pend1203LimitesSenalMovil.dc.html', 'Límites de señal · teléfono (pendiente de aprobación): perfil y valores por nivel; en Personalizado se editan (estado {"pf":"bplus|cplus|perso"})',
        mfr(ml_top, ml_body, ml_acc, 'mas'), tlogic({'pf': (['bplus', 'cplus', 'perso'], 'bplus')}, None, "out.pf.perso.n = st.pf === 'perso' ? 'none' : 'inline-flex';"), movil=True)


# =====================================================================================
# 3 · ANTENAS Y PUNTOS DE ACCESO (Red › Red de acceso)
# =====================================================================================
# (tipo, nombre, sub, router, tipo chip, rango, pct, ocupación, servicios, estado, grupo)
PUNTOS = [
    ('antena', 'Sector Norte 5G', 'Ubiquiti LiteAP AC · 5,820 MHz', 'MK Norte', ('ne', 'antena', 'Sectorial'), '10.30.8.0/24', 47, '120 de 254 · 47 %', '120', 'sel'),
    ('pon', 'OLT Centro · 0/1/3', 'Huawei MA5800-X7 · VLAN 101 y 102', 'MK Centro', ('ne', 'pon', 'Puerto PON'), '10.20.4.0/22', 84, '862 de 1,022 · 84 %', '412', ''),
    ('antena', 'Omni Parque', 'Cambium ePMP 3000 · 2,437 MHz', 'MK Antigua', ('ne', 'antena', 'Omni'), '10.50.0.0/26', 95, 'Casi lleno · 3 libres', '58', ''),
    ('pon', 'OLT Centro · 0/1/1', 'Huawei MA5800-X7 · VLAN 111', 'MK Centro', ('ne', 'pon', 'Puerto PON'), '', 0, '', '58', ''),
    ('antena', 'Sector Sur', 'Mimosa A5c · 5,180 MHz', 'MK Sur', ('ne', 'antena', 'PtMP'), '10.40.2.0/23', 18, '92 de 510 · 18 %', '92', ''),
    ('pon', 'OLT Norte · 0/1/2', 'ZTE C320 · VLAN 121', 'MK Norte', ('ne', 'pon', 'Puerto PON'), '10.21.0.0/24', 12, '31 de 254 · 12 %', '31', ''),
    ('antena', 'Enlace Torre Playa', 'airFiber 5XHD · 5,500 MHz', 'MK Playa', ('ne', 'antena', 'PtP'), '', 0, '', '2', ''),
    ('antena', 'Sector Este', 'Ubiquiti LiteAP AC', 'MK Norte', ('ne', 'antena', 'Sectorial'), '10.30.10.0/24', 0, '0 de 254', '0', 'inactivo'),
]
CP = 'minmax(0,1.7fr) 96px 118px minmax(0,1.1fr) 64px 124px'


def fila_punto(p_):
    tipo, n, sub, r, tch, rg, pct, oc, sv, flag = p_
    rango = (T('<div style="min-width:0"><span class="mono" style="font-size:12.5px"><<r>></span><<o>></div>', r=rg, o=ocu(pct, oc, 'er' if pct >= 90 else ('wa' if pct >= 80 else ''))) if rg else
             '<div class="m2" style="font-size:12.5px">Sin rango (bridge)<div style="font-size:11.5px">Usa las redes del router</div></div>')
    if flag == 'inactivo':
        est = chip('ne', 'pausa', 'Inactiva')
    elif flag == 'sel':
        est = T('<span style="display:{{mov.no.v}}"><<a>></span><span style="display:{{mov.si.v}}"><<b>></span>', a=chip('ok', 'check', 'Activa'), b=chip('cy', 'mover', 'Moviendo'))
    else:
        est = chip('ok', 'check', 'Activo' if tipo == 'pon' else 'Activa')
    ico_ = 'pon' if tipo == 'pon' else 'antena'
    return T('<div class="tr <<on>>" style="grid-template-columns:<<c>>;cursor:pointer"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="ico ne" style="width:34px;height:34px;border-radius:10px"><i:<<i>>:16></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="m2 el" style="display:block;font-size:12px"><<s>></span></div></div><span><<r>></span><span><<t>></span><<rg>><b class="num" style="text-align:right"><<sv>></b><span><<e>></span></div>',
             on='on' if flag == 'sel' else '', c=CP, i=ico_, n=n, s=sub, r=r, t=chip(*tch), rg=rango, sv=sv, e=est)


def filas(tipo=None):
    return ''.join(fila_punto(p_) for p_ in PUNTOS if tipo is None or p_[0] == tipo)


lista_pa = T('''<section class="isla pan" style="flex:1;min-width:0">
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
  <div class="segb" style="display:inline-flex"><button class="ts {{t.todos.cls}}" onClick="{{t.todos.ir}}">Todos <span class="c">23</span></button><button class="ts {{t.pon.cls}}" onClick="{{t.pon.ir}}"><i:pon:14>Puertos PON <span class="c">16</span></button><button class="ts {{t.ant.cls}}" onClick="{{t.ant.ir}}"><i:antena:14>Antenas <span class="c">7</span></button></div>
  <span style="flex:1"></span>
  <span class="in ph" style="width:180px;padding:7px 10px;font-size:13px"><i:bus:15:#94A3B8>Buscar punto o router…</span>
  <span class="sel2"><i:servidor:13>Todos los routers<i:ab:12></span><span class="sel2"><i:zona:13>Zona<i:ab:12></span>
 </div>
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px"><span>Punto de acceso</span><span>Router</span><span>Tipo</span><span>Rango de IP</span><span style="text-align:right">Servicios</span><span>Estado</span></div>
 <div class="sc" style="flex:1">
  <div style="display:{{t.todos.b}}"><<a>></div><div style="display:{{t.pon.b}}"><<p>></div><div style="display:{{t.ant.b}}"><<n>></div>
 </div>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>Puertos PON y antenas funcionan igual: cuelgan de un router, pueden tener su propio rango y se mueven con sus clientes.</div>
</section>''', c=CP, a=filas(), p=filas('pon'), n=filas('antena'))

det_ant = T('''<div style="display:{{sel.ant.v}};flex-direction:column;flex:1;min-height:0">
 <div class="ph2"><span class="ico ne" style="width:42px;height:42px;border-radius:13px"><i:antena:20></span><div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:16px">Sector Norte 5G</b><<ch>></div><div class="m2">MK Norte · Chimaltenango · compartida</div></div><button class="ib" title="Historial del punto" aria-label="Historial"><i:hist2:17></button></div>
 <div class="sc" style="flex:1">
  <<s1>><<s2>><<s3>><<s4>>
 </div>
 <div class="pf" style="position:relative"><button class="btn o"><i:edit:14>Editar</button><span style="flex:1"></span><button class="btn p" onClick="{{m.mover.ir}}"><i:mover:15>Mover a otro router</button><button class="ib" aria-label="Más" style="width:36px;height:36px" onClick="{{mm.si.ir}}"><i:puntos:16></button>
  <div class="mnu" style="display:{{mm.si.v}};right:12px;bottom:58px;width:280px"><div class="mi"><i:pausa:16><div>Desactivar<small>No se ofrece a servicios nuevos; los 120 la conservan.</small></div></div><div class="mi off"><i:x:16><div>Eliminar<small>No se puede: tiene servicios e historial. Desactívala.</small></div></div></div></div>
</div>''', ch=chip('ok', 'check', 'Activa'),
            s1=sec('Rango de IP', '<button class="lnk">Cambiar</button>', T('<div style="display:flex;justify-content:space-between;align-items:baseline"><b class="mono" style="font-size:14px">10.30.8.0/24</b><span class="m2">privada</span></div><<o>><div class="m2" style="font-size:12px">Reservado para esta antena: la IPAM no lo da a servicios de otro punto.</div>', o=ocu(47, '120 de 254 · 47 % · 134 libres'))),
            s2=sec('Equipo', '', kv('Tipo', 'Sectorial') + kv('Marca y modelo', 'Ubiquiti LiteAP AC') + kv('IP de gestión', '<span class="mono" style="font-size:12.5px">10.90.0.21</span>') + kv('Frecuencia', '5,820 MHz · 40 MHz') + kv('SSID', 'RDV-NORTE-5G') + kv('Ubicación', '14.6612, −90.8198 · 45° · 30 m')),
            s3=sec('VLAN y PPPoE', '', kv('VLAN', 'VLAN 300 · pppoe-norte')),
            s4=sec('Servicios', '<button class="lnk">Ver los 120</button>', T('<div style="display:flex;gap:10px"><div class="kpi2"><span>Activos</span><b>112</b></div><div class="kpi2"><span>Con IP pública</span><b>7</b></div></div>')))
det_pon = T('''<div style="display:{{sel.pon.v}};flex-direction:column;flex:1;min-height:0">
 <div class="ph2"><span class="ico ne" style="width:42px;height:42px;border-radius:13px"><i:pon:20></span><div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:16px">OLT Centro · 0/1/3</b><<ch>></div><div class="m2">Huawei MA5800-X7 · MK Centro</div></div><button class="ib" title="Historial del punto" aria-label="Historial"><i:hist2:17></button></div>
 <div class="sc" style="flex:1"><<s1>><<s2>><<s3>></div>
 <div class="pf"><button class="btn o"><i:edit:14>Editar</button><span style="flex:1"></span><button class="btn p"><i:mover:15>Mover a otro router</button></div>
</div>''', ch=chip('ok', 'check', 'Activo'),
            s1=sec('Rango de IP', '<button class="lnk">Cambiar</button>', T('<b class="mono" style="font-size:14px">10.20.4.0/22</b><<o>>', o=ocu(84, '862 de 1,022 · 84 % · 160 libres', 'wa'))),
            s2=sec('VLAN y PPPoE', '', kv('VLAN 101', 'fibra-101 · 214 clientes') + kv('VLAN 102', 'fibra-102 · 198 clientes')),
            s3=sec('Servicios', '<button class="lnk">Ver los 412</button>', '<div class="m2" style="font-size:12.5px">El puerto PON sale de SmartOLT o se crea a mano; el router y el rango se ponen aquí.</div>'))
detalle_pa = T('<aside class="isla pan" style="width:340px;flex:0 0 auto"><<a>><<b>></aside>', a=det_ant, b=det_pon)


def red_acceso(over='', ocultar_det=False):
    hd = head('Red de acceso', 'Por dónde llega cada cliente: puertos PON y antenas, con su router, su rango y sus servicios',
              '<button class="btn o"><i:mas1:15>Agregar OLT</button><button class="btn p" onClick="{{m.form.ir}}"><i:antena:15>Agregar antena</button>' + TEMA_HINT, 'Ayuda: red de acceso')
    cuerpo = hd + T('<div style="flex:1;min-height:0;display:flex;gap:12px"><<l>><<d>></div>', l=lista_pa, d=detalle_pa)
    return shell2('red', ['Red', 'Red de acceso'], cuerpo, over)


ISLA_MOV = T('<div style="display:{{mov.si.v}}"><<i>></div>', i=idn('<span>Moviendo <b>Sector Norte 5G</b> a MK Sur · <b class="num">37 de 120</b> clientes</span><div class="barr"><i style="width:31%"></i></div><span class="bt o">Ver</span>'))
tablero('Pend1203PuntosAcceso.dc.html', 'Antenas · Red › Red de acceso: puertos PON y antenas lado a lado (router, tipo, rango con ocupación, servicios), detalle de la antena o del puerto, y el movimiento en la isla (claro/oscuro)',
        red_acceso(ISLA_MOV + nota('Lista y detalle', 't', [('todos', 'Todos'), ('pon', 'Puertos PON'), ('ant', 'Antenas')], 'left:124px;bottom:24px;top:auto;width:240px').replace('</div></div>', T(
            '<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{sel.pon.ir}}">Detalle de un PON</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{sel.ant.ir}}">Detalle de antena</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{mm.si.ir}}">Menú ⋯</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{mov.si.ir}}">Moviendo (isla)</button></div></div>'), 1)),
        tlogic({'t': (['todos', 'pon', 'ant'], 'todos'), 'sel': (['ant', 'pon'], 'ant'), 'mm': (['no', 'si'], 'no'), 'mov': (['no', 'si'], 'no'), 'm': (['no'], 'no')}))

# ------------------------------------------------------------------ formulario de la antena (panel lateral)
REDES = [('10.30.8.0/24', 'privada', 47, '120 de 254', True, ''), ('10.30.9.0/24', 'privada', 0, '0 de 254', False, ''),
         ('10.30.10.0/24', 'privada', 0, '', False, 'Es el rango de Sector Este'), ('190.110.4.0/28', 'pública', 50, '7 de 14', False, 'Pública: el rango solo da IP privadas; las públicas siguen su plan')]
redes_html = ''.join(T('<div class="tr" style="grid-template-columns:22px minmax(0,1fr) 150px;padding:10px 0;<<op>>"><<k>><div style="min-width:0"><b class="mono" style="font-size:13px"><<r>></b> <span class="m2">· <<t>></span><<d>></div><div><<o>></div></div>',
                       op='opacity:.6' if dis else '', k=ck(on, bool(dis)), r=r, t=t_, d=(T('<div class="m2" style="font-size:12px"><<x>></div>', x=dis) if dis else ''), o=(ocu(pct, oc) if oc else ''))
                     for r, t_, pct, oc, on, dis in REDES)
form_ant = T('''
 <div style="display:{{fm.dup.v}}"><<dupal>></div>
 <div class="gt">Datos</div>
 <div class="g2">
  <div><div class="lb">Router<span class=req>*</span></div><div class="in sel" style="display:{{rtE.no.v}}"><i:servidor:16:#94A3B8>MK Norte · en línea · 134 IP libres</div><div class="in auto" style="display:{{rtE.si.v}}"><i:servidor:16:#94A3B8>MK Norte</div><div class="ay" style="display:{{rtE.si.v}}">Se cambia con «Mover a otro router».</div></div>
  <div><div class="lb">Nombre<span class=req>*</span></div><div class="in" style="display:{{fm.okN.v}}">Sector Norte 5G</div><div class="in err" style="display:{{fm.dup.v}}">Sector Norte 5G</div><div class="erm" style="display:{{fm.dup.v}}"><i:alerta:13>Ya hay una antena con ese nombre en MK Norte (409).</div></div>
 </div>
 <div><div class="lb">Tipo de antena<span class=req>*</span></div><span class="sgm"><span class="on">Sectorial</span><span>Punto a multipunto</span><span>Punto a punto</span><span>Omni</span></span></div>
 <div class="g2"><<zona>><<emp>></div>
 <div class="gt sx" style="padding-top:14px">Equipo <span class="m2" style="text-transform:none;letter-spacing:0;font-weight:500">· opcional, nunca credenciales</span></div>
 <div class="g2"><<marca>><<modelo>></div>
 <div class="g3"><<ipg>><<frec>><<ancho>></div>
 <<ssid>>
 <div class="gt sx" style="padding-top:14px">Ubicación</div>
 <div class="g3"><<coord>><<az>><<alt>></div>
 <div class="gt sx" style="padding-top:14px">Rango de IP</div>
 <span class="sgm"><span>Sin rango (bridge)</span><span class="on">Rango propio</span></span>
 <div class="m2" style="font-size:12.5px">Las redes elegidas quedan reservadas para esta antena. Sin rango, sus clientes toman IP de las redes libres del router.</div>
 <div><<redes>></div>
 <<desc>>''', dupal=alerta('er', 'alerta', 'No se guardó.', 'Revisa el campo marcado.'),
                zona=campo('Zona', 'Chimaltenango', False, 'sel', 'Solo un área geográfica: no lleva rango.', 'zona'), emp=campo('Empresa', 'Compartida con todas', False, 'sel', '', 'edif'),
                marca=campo('Marca', 'Ubiquiti'), modelo=campo('Modelo', 'LiteAP AC'), ipg=campo('IP de gestión', '10.90.0.21'), frec=campo('Frecuencia (MHz)', '5,820'), ancho=campo('Ancho (MHz)', '40'),
                ssid=campo('SSID', 'RDV-NORTE-5G'), coord=campo('Coordenadas', '14.6612, −90.8198', False, '', '<button class="lnk" style="font-size:12px">Elegir en el mapa</button>', 'pin'), az=campo('Azimut (°)', '45'), alt=campo('Altura (m)', '30'),
                redes=redes_html, desc=campo('Descripción', '~Opcional'))
pie_form = T('<div style="display:{{fm.crear.v}};gap:8px;flex:1;align-items:center"><span class="m2" style="flex:1;font-size:12.5px">Se puede editar y mover después.</span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Crear antena</button></div>'
             '<div style="display:{{fm.dupP.v}};gap:8px;flex:1;align-items:center"><span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Crear antena</button></div>'
             '<div style="display:{{fm.editar.v}};flex:1;justify-content:center;padding:2px 0"><<i>></div>',
             i=idn(T('<span class="dt"></span><span>2 cambios sin guardar</span><span class="bt o">Descartar</span><span class="bt p">Guardar</span>'), 'position:static;transform:none;box-shadow:none'))
p_form = lado('m', 'form', 'antena', 'ne', '{{fmT}}', '{{fmS}}', form_ant, pie_form, 600)
V_FORM, L_FORM = velo('m', ['form'])
LOG_FORM = L_FORM + (" const fm = st.fm || 'crear'; out.fmT = fm === 'editar' ? 'Editar Sector Norte 5G' : 'Nueva antena'; out.fmS = fm === 'editar' ? 'MK Norte · versión 4' : 'Cuelga de un router, como un puerto PON';"
                     " out.fm.okN = { v: fm === 'dup' ? 'none' : 'flex' }; out.fm.dupP = { v: fm === 'dup' ? 'flex' : 'none' }; out.rtE = { no: { v: fm === 'editar' ? 'none' : 'flex' }, si: { v: fm === 'editar' ? 'flex' : 'none', b: fm === 'editar' ? 'block' : 'none' } };")
tablero('Pend1203AntenaForm.dc.html', 'Antenas · formulario en panel lateral: datos, equipo (sin credenciales), ubicación y rango propio o bridge; crear, editar con la isla de cambios y 409 nombre repetido',
        red_acceso(V_FORM + p_form + nota('Formulario', 'fm', [('crear', 'Crear'), ('editar', 'Editar (isla)'), ('dup', '409 nombre')], 'left:124px;bottom:24px;top:auto;width:240px')),
        tlogic({'m': (['no', 'form'], 'form'), 'fm': (['crear', 'editar', 'dup'], 'crear'), 't': (['todos'], 'todos'), 'sel': (['ant'], 'ant'), 'mm': (['no'], 'no'), 'mov': (['no'], 'no')}, None, LOG_FORM))

# ------------------------------------------------------------------ mover a otro router
mover_body = T('''
 <div style="display:{{mv.nocaben.v}}"><<a1>></div>
 <div style="display:{{mv.enuso.v}}"><<a2>></div>
 <div class="pn" style="flex-direction:row;gap:12px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:11px"><i:antena:17></span><div style="flex:1;font-size:13px;line-height:1.45"><b>Hoy en MK Norte</b> · rango 10.30.8.0/24<div class="m2">120 servicios: 113 con IP privada y 7 con IP pública</div></div></div>
 <div><div class="lb">Router nuevo<span class=req>*</span></div><div class="in sel"><i:servidor:16:#94A3B8>MK Sur · en línea · 380 IP privadas libres</div></div>
 <div><div class="lb">Rango en MK Sur<span class=req>*</span></div>
  <div style="display:flex;flex-direction:column;gap:8px">
   <div class="orig {{mvA}}" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Automático <span class="b ok" style="margin-left:4px">Recomendado</span></b><small>La primera red privada libre de MK Sur donde caben los 113: <span class="mono" style="font-size:12px;font-weight:700">10.40.4.0/23</span> · 510 libres.</small></div></div>
   <div class="orig {{mvB}}" style="padding:10px 12px"><span class="rd"></span><div style="flex:1;min-width:0"><b style="font-size:13.5px">Elegir una red de MK Sur</b><small>Solo redes sin otro punto y con lugar para todos.</small>
    <div style="display:{{mv.nocaben.v}};flex-direction:column;margin-top:8px"><div class="in sel err" style="font-size:13px"><span class="mono">10.40.6.0/25</span> · 80 libres</div><div class="erm"><i:alerta:13>No caben: 113 clientes y 80 libres (422).</div></div></div></div>
   <div class="orig {{mvC}}" style="padding:10px 12px"><span class="rd"></span><div style="flex:1;min-width:0"><b style="font-size:13.5px">Llevar las redes de la antena</b><small><span class="mono" style="font-size:12px;font-weight:700">10.30.8.0/24</span> pasa a MK Sur y las IP no cambian.</small>
    <div class="erm" style="display:{{mv.enuso.v}}"><i:alerta:13>La usa también el servidor PPPoE pppoe-norte de MK Norte (422).</div></div></div>
  </div></div>
 <<ip>>
 <div><div class="lb">Motivo<span class=req>*</span></div><div class="in" style="min-height:44px;align-items:flex-start">Cambio de torre: la antena se reubicó en el cerro de MK Sur</div><div class="ay">Queda en el historial de la antena y en la bitácora de cada servicio.</div></div>
 <div class="m2" style="font-size:12.5px;line-height:1.5;display:flex;gap:6px"><i:info:14>No hace falta que MK Norte responda. Cada cliente se desconecta unos segundos al pasar; Argos limpia MK Norte cuando vuelva.</div>''',
                 a1=alerta('er', 'alerta', 'No caben y no se cambió nada.', 'La red elegida no tiene lugar para los 113 clientes con IP privada. Usa «Automático» o elige otra red.'),
                 a2=alerta('er', 'alerta', 'No se puede llevar esa red y no se cambió nada.', '10.30.8.0/24 la usa también otra cosa de MK Norte. Usa «Automático» o elige una red de MK Sur.'),
                 ip=alerta('cy', 'info', '7 con IP pública.', 'MK Sur tiene 3 libres: 3 reciben IP pública nueva y 4 conservan la anterior, marcadas «IP pública pendiente» para que decidas después. <b>No detiene nada.</b>'))
p_mover = lado('m', 'mover', 'mover', 'nf', 'Mover Sector Norte 5G a otro router', 'Con sus 120 clientes, su rango y su historial', mover_body,
               '<span class="m2" style="flex:1;font-size:12.5px">Sigue en segundo plano; el avance va en la isla.</span><button class="btn g">Volver</button><button class="btn p"><i:mover:15>Mover 120 clientes</button>', 540)
V_MV, L_MV = velo('m', ['mover'])
LOG_MV = L_MV + (" const mv = st.mv || 'ok'; out.mvA = mv === 'ok' ? 'on' : ''; out.mvB = mv === 'nocaben' ? 'on' : ''; out.mvC = mv === 'enuso' ? 'on' : '';"
                 " if (mv === 'curso') { out.velo_m = 'none'; out.m.mover.v = 'none'; out.mov.si.v = 'flex'; out.mov.no.v = 'none'; }")
tablero('Pend1203AntenaMover.dc.html', 'Antenas · «Mover a otro router»: router nuevo, rango (automático, elegir red o llevar las redes), IP pública que no detiene nada, motivo; 422 no caben, 422 red en uso y el avance en la isla',
        red_acceso(V_MV + p_mover + ISLA_MOV + nota('Mover', 'mv', [('ok', 'Automático'), ('nocaben', '422 no caben'), ('enuso', '422 red en uso'), ('curso', 'Moviendo (isla)')], 'left:124px;bottom:24px;top:auto;width:250px')),
        tlogic({'m': (['no', 'mover'], 'mover'), 'mv': (['ok', 'nocaben', 'enuso', 'curso'], 'ok'), 't': (['todos'], 'todos'), 'sel': (['ant'], 'ant'), 'mm': (['no'], 'no'), 'mov': (['no', 'si'], 'no')}, None, LOG_MV))

# ------------------------------------------------------------------ resumen del movimiento e historial del punto
IPP = [('S-000877', 'Hotel Las Palmas', '190.110.2.9', 'MK Sur no tenía IP pública libre'), ('S-000880', 'Bufete Ruiz', '190.110.2.12', 'MK Sur no tenía IP pública libre'),
       ('S-001204', 'Farmacia San José', '190.110.2.14', 'MK Sur no tenía IP pública libre'), ('S-001388', 'Café La Torre', '190.110.2.20', 'MK Sur no tenía IP pública libre')]
CI_ = '110px minmax(0,1fr) 130px minmax(0,1.3fr) 110px'
ipp_rows = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><b class="mono" style="font-size:12.5px"><<s>></b><span class="el"><<n>></span><span class="mono" style="font-size:12.5px"><<ip>></span><span class="m2"><<m>></span><button class="lnk" style="justify-self:end">Ver servicio</button></div>', c=CI_, s=s_, n=n, ip=ip, m=m_) for s_, n, ip, m_ in IPP)
mv_kpis = T('''<div style="display:flex;gap:10px;padding:14px 18px 4px">
 <div class="kpi2"><span><i:check:14:#15803D>Movidos</span><b>119</b></div><div class="kpi2"><span><i:x:14:#B91C1C>No se movieron</span><b>1</b></div>
 <div class="kpi2"><span><i:reloj:14>Pendientes</span><b>0</b></div><div class="kpi2" style="background:#FEF3C7"><span style="color:#B45309"><i:alerta:14>De ellos, IP pública pendiente</span><b style="color:#B45309">4</b></div>
</div>''')
tab_mr = T('''<div style="display:{{t.res.v}};flex-direction:column;flex:1;min-height:0"><div class="sc" style="flex:1">
 <<s1>>
 <<s2>>
 <<s3>>
</div></div>''', s1=sec('IP pública pendiente · 4', '<button class="lnk">Descargar (CSV)</button>', T('<div class="m2" style="font-size:12.5px">Conservan su IP pública anterior y navegan. Se quita la marca sola cuando reciben una IP pública de MK Sur (por ejemplo, al agregar una red pública y editar el servicio).</div><div style="margin:0 -18px"><div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px"><span>Servicio</span><span>Cliente</span><span>IP que conserva</span><span>Por qué</span><span></span></div><<r>></div>', c=CI_, r=ipp_rows)),
               s2=sec('No se movieron · 1', '<button class="btn o sm"><i:refresh:13>Reintentar los fallidos</button>', prob('er', 'x', 'S-000533 · Comercial Ixchel', 'MK Sur tiene 2 servidores PPPoE: hay que elegir uno en el servicio.', '<button class="lnk" style="flex:0 0 auto">Editar servicio</button>')),
               s3=sec('Limpieza en MK Norte', '', prob('wa', 'reloj', 'Pendiente', 'MK Norte no respondió. Argos quita las colas y los secrets viejos en cuanto vuelva; no afecta a los clientes.')))
SERV = [('S-000412', 'Rosa Méndez', '10.30.8.14 → 10.40.4.14', ('ok', 'check', 'Movido')), ('S-000533', 'Comercial Ixchel', '10.30.8.33', ('er', 'x', 'No se movió')),
        ('S-000877', 'Hotel Las Palmas', '190.110.2.9 (conserva)', ('wa', 'alerta', 'IP pública pendiente')), ('S-000901', 'Juan Pérez', '10.30.8.51 → 10.40.4.51', ('ok', 'check', 'Movido'))]
tab_ms = T('''<div style="display:{{t.serv.v}};flex-direction:column;flex:1;min-height:0"><div class="lh" style="grid-template-columns:110px minmax(0,1fr) minmax(0,1.2fr) 180px;padding:9px 18px"><span>Servicio</span><span>Cliente</span><span>IPv4</span><span>Resultado</span></div><div class="sc" style="flex:1"><<r>></div></div>''',
           r=''.join(T('<div class="tr" style="grid-template-columns:110px minmax(0,1fr) minmax(0,1.2fr) 180px"><b class="mono" style="font-size:12.5px"><<s>></b><span><<n>></span><span class="mono m2" style="font-size:12.5px"><<ip>></span><span><<e>></span></div>', s=s_, n=n, ip=ip, e=chip(*e)) for s_, n, ip, e in SERV))
TRAMOS = [('MK Sur', 'Desde hoy 10:42', 'Ana Castillo · «Cambio de torre: la antena se reubicó en el cerro de MK Sur» · movimiento #31', ('cy', 'mover', 'Actual')),
          ('MK Norte', '14 feb 2025 → hoy 10:42', 'Luis Tum · alta de la antena', ('ne', 'antena', 'Anterior'))]
tab_mh = T('''<div style="display:{{t.hist.v}};flex-direction:column;flex:1;min-height:0"><div class="sc" style="flex:1;padding:6px 18px"><<r>><div class="m2" style="font-size:12.5px;padding-top:10px">Cada servicio guarda además su cambio de router e IP en su bitácora y en el historial de IP.</div></div></div>''',
           r=''.join(T('<div class="pr" style="padding:14px 0"><span class="ai ico ne" style="width:34px;height:34px;border-radius:10px"><i:servidor:16></span><div style="flex:1"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:14px"><<r>></b><<e>></div><div style="font-size:13px"><<d>></div><div class="m2" style="font-size:12.5px"><<x>></div></div></div>', r=r, d=d, x=x, e=chip(*e)) for r, d, x, e in TRAMOS))
cont_mv = T('''<section class="isla pan" style="flex:1;min-width:0">
 <<cab>>
 <div style="display:{{e.fallos.v}};flex-direction:column"><<k>></div>
 <div style="padding:10px 18px 0"><div class="segb" style="display:inline-flex"><button class="ts {{t.res.cls}}" onClick="{{t.res.ir}}">Resumen</button><button class="ts {{t.serv.cls}}" onClick="{{t.serv.ir}}">Servicios <span class="c">120</span></button><button class="ts {{t.hist.cls}}" onClick="{{t.hist.ir}}">Historial de la antena</button></div></div>
 <div style="flex:1;min-height:0;display:flex;flex-direction:column;margin-top:8px"><<a>><<b>><<c>></div>
</section>''', cab=cab('Sector Norte 5G: MK Norte → MK Sur', 'Movimiento #31 · hoy 10:42 · Ana Castillo · «Cambio de torre»', T('<span style="display:{{e.fallos.v}}"><<a>></span><span style="display:{{e.curso.v}}"><<b>></span>', a=chip('wa', 'alerta', 'Terminado con fallos'), b=chip('cy', 'mover', 'En curso · 37 de 120'))),
            k=mv_kpis, a=tab_mr, b=tab_ms, c=tab_mh)
tablero('Pend1203AntenaMovimiento.dc.html', 'Antenas · resumen del movimiento (movidos, fallidos con reintentar, «IP pública pendiente», limpieza del router anterior) e historial del punto de acceso',
        shell2('red', ['Red', 'Red de acceso', 'Sector Norte 5G', 'Movimiento #31'], head('Movimiento de Sector Norte 5G', 'Cada servicio pasa con su IP del rango nuevo; los fallidos se reintentan sin repetir los movidos', TEMA_HINT) + cont_mv,
               T('<div style="display:{{e.curso.v}}"><<i>></div>', i=idn('<span>Moviendo <b>Sector Norte 5G</b> · <b class="num">37 de 120</b></span><div class="barr"><i style="width:31%"></i></div>')) +
               nota('Movimiento', 't', [('res', 'Resumen'), ('serv', 'Servicios'), ('hist', 'Historial')], 'left:auto;right:40px;bottom:24px;top:auto;width:240px').replace('</div></div>', T('<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{e.curso.ir}}">En curso</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{e.fallos.ir}}">Con fallos</button></div></div>'), 1)),
        tlogic({'t': (['res', 'serv', 'hist'], 'res'), 'e': (['fallos', 'curso'], 'fallos')}))

# ------------------------------------------------------------------ teléfono
ma_top = T('<div style="display:{{p.lista.v}};flex-direction:column"><<a>></div><div style="display:{{p.ficha.v}};flex-direction:column"><<b>></div><div style="display:{{p.mover.v}};flex-direction:column"><<c>></div>',
           a=mtop('Red de acceso', 'Puertos PON y antenas', LUNA), b=mtop('Sector Norte 5G', 'Antena · MK Norte', LUNA), c=mtop('Mover a otro router', 'Sector Norte 5G · 120 clientes', LUNA))
ma_lista = T('''<div style="display:{{p.lista.v}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex"><button class="ts" style="flex:1;justify-content:center">Todos</button><button class="ts" style="flex:1;justify-content:center">PON</button><button class="ts on" style="flex:1;justify-content:center">Antenas <span class="c">7</span></button></div>
 <div class="mcd"><<r>></div></div>''', r=''.join(T('<div class="ml"><div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:34px;height:34px;border-radius:10px"><i:antena:16></span><div style="flex:1;min-width:0"><b><<n>></b><div class="m2" style="font-size:12px"><<r>> · <<t>> · <<s>> servicios</div></div></div><<o>></div>',
                                                   n=n, r=r, t=tch[2], s=sv, o=(T('<div><span class="mono" style="font-size:12px"><<g>></span><<oc>></div>', g=rg, oc=ocu(pct, oc, 'er' if pct >= 90 else '')) if rg else '<span class="m2" style="font-size:12px">Sin rango (bridge)</span>'))
                                                 for tipo, n, sub, r, tch, rg, pct, oc, sv, flag in PUNTOS if tipo == 'antena'))
ma_ficha = T('''<div style="display:{{p.ficha.v}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:6px"><<c1>><<c2>></div>
 <div class="mcd"><div class="ml"><b>Rango de IP</b><span class="mono">10.30.8.0/24</span><<o>></div>
 <div class="ml"><<k1>><<k2>><<k3>><<k4>></div>
 <div class="ml"><b>Servicios</b><span class="m2">120 · 112 activos · 7 con IP pública</span></div>
 <div class="ml"><b>Historial</b><span class="m2" style="font-size:12.5px">MK Norte desde 14 feb 2025 · Luis Tum</span></div></div>
</div>''', c1=chip('ne', 'antena', 'Sectorial'), c2=chip('ok', 'check', 'Activa'), o=ocu(47, '120 de 254 · 134 libres'),
             k1=kv('Equipo', 'Ubiquiti LiteAP AC'), k2=kv('IP de gestión', '10.90.0.21'), k3=kv('Frecuencia', '5,820 · 40 MHz'), k4=kv('VLAN', '300 · pppoe-norte'))
ma_mover = T('''<div style="display:{{p.mover.v}};flex-direction:column;gap:12px">
 <<al>>
 <div><div class="lb">Router nuevo<span class=req>*</span></div><div class="in sel">MK Sur · 380 libres</div></div>
 <div class="lb" style="margin:0">Rango en MK Sur</div>
 <div class="orig on" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Automático</b><small>10.40.4.0/23 · 510 libres</small></div></div>
 <div class="orig" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Elegir una red</b></div></div>
 <div class="orig" style="padding:10px 12px"><span class="rd"></span><div><b style="font-size:13.5px">Llevar las redes</b><small>Las IP no cambian.</small></div></div>
 <<ip>>
 <div><div class="lb">Motivo<span class=req>*</span></div><div class="in" style="min-height:44px">Cambio de torre</div></div>
</div>''', al=alerta('er', 'alerta', 'No caben.', '113 clientes y la red elegida tiene 80 libres. No se cambió nada.', '', 'display:{{nc}}'), ip=alerta('cy', 'info', '7 con IP pública.', '4 quedarán «IP pública pendiente». No detiene nada.'))
ma_acc = T('''<div class="cacc" style="display:{{p.lista.v}}"><button class="btn p"><i:antena:15>Agregar antena</button></div>
<div class="cacc" style="display:{{p.ficha.v}}"><button class="btn o">Editar</button><button class="btn p"><i:mover:15>Mover a otro router</button></div>
<div class="cacc" style="display:{{p.mover.v}}"><button class="btn o" aria-label="Volver"><i:izq:15></button><button class="btn p">Mover 120 clientes</button></div>''')
ma_isla = T('<div style="display:{{p.curso.v}}"><<i>></div>', i=idn('<span>Moviendo <b class="num">37 de 120</b></span><div class="barr" style="width:90px"><i style="width:31%"></i></div><span class="bt o">Ver</span>', 'bottom:74px', 'm'))
LOG_MA = ("const p = st.p || 'lista'; if (p === 'curso') { out.p.lista.v = 'flex'; } out.nc = 'none';")
tablero('Pend1203AntenasMovil.dc.html', 'Antenas · teléfono: lista con rango y ocupación, ficha, mover a pantalla completa y avance en la isla (estado {"p":"lista|ficha|mover|curso"})',
        mfr(ma_top, ma_lista + ma_ficha + ma_mover, ma_acc, 'mas', ma_isla), tlogic({'p': (['lista', 'ficha', 'mover', 'curso'], 'lista')}, None, LOG_MA), movil=True)


# =====================================================================================
# canvas.json: página «Pendientes de aprobación · 3 dic»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    if not any(p_.get('id') == 'pendientes_1203' for p_ in d['pages']):
        d['pages'].append({'id': 'pendientes_1203', 'name': 'Pendientes de aprobación · 3 dic'})
    y, fila_y = 0, {}
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'pendientes_1203', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        fila_y[fn] = i * 1000
        if fn not in d['order']:
            d['order'].append(fn)
    # cada teléfono junto al primer tablero de su pantalla
    junto = {'Pend1203ImportarMovil.dc.html': 'Pend1203ImportarConexion.dc.html', 'Pend1203EquipoMovil.dc.html': 'Pend1203Equipo.dc.html', 'Pend1203EquipoGestionMovil.dc.html': 'Pend1203EquipoGestion.dc.html', 'Pend1203LimitesSenalMovil.dc.html': 'Pend1203LimitesSenal.dc.html', 'Pend1203EquiposClienteMovil.dc.html': 'Pend1203EquiposCliente.dc.html', 'Pend1203AntenasMovil.dc.html': 'Pend1203PuntosAcceso.dc.html'}
    for fn, titulo, m in BOARDS:
        if m:
            d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'pendientes_1203', 'title': titulo, 'w': 390, 'x': 1360, 'y': fila_y.get(junto.get(fn), 0)}
            if fn not in d['order']:
                d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
