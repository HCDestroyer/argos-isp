# Auditoría del sistema visual del panel (30 nov 2026) · PROPUESTA, pendiente de aprobación del PM.
# Tablero AuditoriaTokens: antes/después de pestañas, etiquetas (badges), alertas, agrupación y
# confirmaciones, con la paleta viva de estados y su contraste WCAG AA en claro y oscuro.
# Informe completo: .claude/diseno/auditoria-2026-11-30.md
# Uso: python3 auditoria_1130.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 auditoria_1130.py
# Dibujar: node ../herramientas/render.js ../tableros/AuditoriaTokens.dc.html salida.png 1440 <alto> '{}'
import json
import os

_GEN = os.path.dirname(os.path.abspath(__file__))
SALIDA = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))


# ------------------------------------------------------------------ contraste (WCAG 2.x)
def _rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def _lum(h):
    def f(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = map(f, _rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def cr(a, b):
    la, lb = _lum(a), _lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def mezcla(fg, bg, a):
    f, b = _rgb(fg), _rgb(bg)
    return '#%02X%02X%02X' % tuple(round(f[i] * a + b[i] * (1 - a)) for i in range(3))


BLANCO = '#FFFFFF'
TARJ_OSC = '#121828'   # --ax-tarjeta en oscuro
PANEL = '#F3F5F7'      # --ax-panel en claro
PANEL_OSC = '#0F1424'  # --ax-panel en oscuro

# ------------------------------------------------------------------ paleta viva propuesta
# claro: tinte 100 + texto 700 + punto 500 (+ fondo de alerta 50); sólido 700 (o 600 en rojo) con blanco.
# oscuro: tinte = 400/500 al 16 % sobre la tarjeta, texto 400, sólido 500 con texto muy oscuro.
P = {
    'success': dict(nombre='Éxito · verde', tw='green', l_bg='#DCFCE7', l_al='#F0FDF4', l_tx='#15803D', l_dot='#22C55E', l_sol='#15803D', l_sol_tx=BLANCO,
                    d_base='#22C55E', d_tx='#4ADE80', d_sol='#22C55E', d_sol_tx='#052E16', ej='Activo · Pagada · En línea'),
    'warning': dict(nombre='Aviso · ámbar', tw='amber', l_bg='#FEF3C7', l_al='#FFFBEB', l_tx='#B45309', l_dot='#F59E0B', l_sol='#B45309', l_sol_tx=BLANCO,
                    d_base='#F59E0B', d_tx='#FBBF24', d_sol='#F59E0B', d_sol_tx='#451A03', ej='Limitado · Vence hoy · Pendiente'),
    'error': dict(nombre='Error · rojo', tw='red', l_bg='#FEE2E2', l_al='#FEF2F2', l_tx='#B91C1C', l_dot='#EF4444', l_sol='#DC2626', l_sol_tx=BLANCO,
                  d_base='#EF4444', d_tx='#F87171', d_sol='#F87171', d_sol_tx='#450A0A', ej='Suspendido · Vencida · Rechazado'),
    'info': dict(nombre='Información · celeste', tw='sky', l_bg='#E0F2FE', l_al='#F0F9FF', l_tx='#0369A1', l_dot='#0EA5E9', l_sol='#0369A1', l_sol_tx=BLANCO,
                 d_base='#0EA5E9', d_tx='#38BDF8', d_sol='#38BDF8', d_sol_tx='#082F49', ej='Por instalar · En camino · Programada'),
    'neutral': dict(nombre='Neutro · pizarra', tw='slate', l_bg='#F1F5F9', l_al='#F8FAFC', l_tx='#475569', l_dot='#64748B', l_sol='#334155', l_sol_tx=BLANCO,
                    d_base='#94A3B8', d_tx='#CBD5E1', d_sol='#CBD5E1', d_sol_tx='#0F172A', ej='Retirado · Anulada · Sin datos'),
}
for k, p in P.items():
    p['d_bg'] = mezcla(p['d_base'], TARJ_OSC, 0.16)
    p['d_al'] = mezcla(p['d_base'], TARJ_OSC, 0.10)
    p['c_l'] = cr(p['l_tx'], p['l_bg'])
    p['c_l_al'] = cr(p['l_tx'], p['l_al'])
    p['c_l_sol'] = cr(p['l_sol_tx'], p['l_sol'])
    p['c_d'] = cr(p['d_tx'], p['d_bg'])
    p['c_d_sol'] = cr(p['d_sol_tx'], p['d_sol'])

# Lo de hoy (main.css + Nuxt UI «subtle»: fondo color/10, texto color, anillo color/25).
HOY = {
    'success': ('#166534', '#4ADE80'), 'warning': ('#92400E', '#FBBF24'), 'error': ('#B91C1C', '#F87171'),
    'info': ('#1D4ED8', '#60A5FA'), 'neutral': ('#475569', '#94A3B8'),
}

# ------------------------------------------------------------------ íconos (Lucide, trazo 2)
IC = {
    'ok': '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    'wa': '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    'er': '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
    'in': '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    'ne': '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    'casa': '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    'wifi': '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0"/><circle cx="12" cy="19.5" r="1"/>',
    'user': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    'rec': '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 12h6"/>',
    'mano': '<path d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-2a2 2 0 0 0-4 0"/>',
    'mas': '<path d="M12 5v14M5 12h14"/>',
    'zap': '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    'flag': '<path d="M4 22V4a1 1 0 0 1 1-1h12l-2 4 2 4H5"/>',
    'x': '<path d="M18 6 6 18M6 6l12 12"/>',
    'undo': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    'lock': '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    'ban': '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
}
ICE = {'success': 'ok', 'warning': 'wa', 'error': 'er', 'info': 'in', 'neutral': 'ne'}


def ic(n, s=16, c='currentColor', w=2):
    return (f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="{c}" stroke-width="{w}" '
            f'stroke-linecap="round" stroke-linejoin="round" style="flex:0 0 auto">{IC[n]}</svg>')


CSS = '''
body{margin:0;font-family:Inter,system-ui,sans-serif;color:#0F172A;background:#F8F9FA}
.lienzo{width:1440px;box-sizing:border-box;padding:40px 48px 64px;display:flex;flex-direction:column;gap:28px;
 background:radial-gradient(1200px 500px at 10% -5%,rgba(79,70,229,.08),transparent),#F8F9FA}
h1{font-size:30px;margin:0;letter-spacing:-.02em}
h2{font-size:20px;margin:0;letter-spacing:-.01em;display:flex;align-items:center;gap:10px}
h3{font-size:12px;margin:0;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B}
p{margin:0;line-height:1.5}
.sub{color:#475569;font-size:14px}
.sec{background:#fff;border:1px solid #E7EAEE;border-radius:20px;padding:24px 28px;display:flex;flex-direction:column;gap:18px}
.num{font-variant-numeric:tabular-nums}
.mono{font-family:ui-monospace,Menlo,monospace;font-size:12px}
.fila{display:flex;gap:16px;align-items:stretch}
.col{display:flex;flex-direction:column;gap:12px;min-width:0}
.et{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;border-radius:999px;padding:4px 10px}
.et.antes{background:#FEE2E2;color:#B91C1C}.et.desp{background:#DCFCE7;color:#15803D}
.caja{border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:12px;flex:1;min-width:0}
.caja.cl{background:#F8F9FA;border:1px dashed #D5DAE1}
.caja.os{background:#0B0F1A;border:1px dashed #2A3350;color:#E2E8F0}
.caja.os .sub,.caja.os small{color:#94A3B8}
.ref{font-size:11.5px;color:#64748B;line-height:1.45}.caja.os .ref{color:#94A3B8}
.ref code{font-family:ui-monospace,Menlo,monospace;font-size:11px;background:rgba(100,116,139,.12);padding:1px 4px;border-radius:4px}
/* pestañas */
.tl{display:inline-flex;gap:2px;padding:4px;border-radius:12px;background:#F3F5F7}
.tl.os{background:#0F1424}
.tt{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:9px;font-size:13.5px;font-weight:500;color:#475569;white-space:nowrap;position:relative}
.tl.os .tt{color:#94A3B8}
.tt.on{background:#fff;color:#4F46E5;font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.08);outline:1px solid #E7EAEE}
.tl.os .tt.on{background:#1E2440;color:#A5B4FC;outline-color:#2A3350;box-shadow:0 1px 2px rgba(0,0,0,.4)}
.tt .n{font-size:11px;font-weight:700;border-radius:999px;padding:0 6px;line-height:18px;background:#E2E8F0;color:#334155}
.tl.os .tt .n{background:#222A40;color:#CBD5E1}
.tt .n.r{background:#FEE2E2;color:#B91C1C}.tl.os .tt .n.r{background:#3A1F2B;color:#F87171}
/* tabs antes */
.tn-negra{background:#0F172A;color:#fff;font-weight:600}
.tn-esq{background:#0F172A;border-radius:5px;padding:0}.tn-esq>b{background:#fff;color:#4F46E5;font-weight:600;border-radius:10px;padding:7px 12px;display:inline-block}
.tn-ind{background:#4F46E5;color:#fff;font-weight:600}
.tlk{display:inline-flex;gap:18px;border-bottom:1px solid #E2E8F0}
.tlk span{padding:8px 2px;font-size:13.5px;color:#64748B}.tlk span.on{color:#4F46E5;border-bottom:2px solid #4F46E5;font-weight:600;margin-bottom:-1px}
/* badges */
.bg{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 10px 3px 8px;font-size:12px;font-weight:600;white-space:nowrap;line-height:18px}
.bg i{width:7px;height:7px;border-radius:999px;display:inline-block}
.bgh{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:500;white-space:nowrap;line-height:18px}
.tab-pal{width:100%;border-collapse:collapse;font-size:13px}
.tab-pal th{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;text-align:left;padding:10px 12px;background:#F8F9FA;border-bottom:1px solid #E7EAEE}
.tab-pal td{padding:10px 12px;border-bottom:1px solid #F1F5F9;vertical-align:middle}
.sw{display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;margin-right:6px;border:1px solid rgba(0,0,0,.08)}
.ok{color:#15803D;font-weight:700}
/* alertas */
.al{display:flex;gap:12px;align-items:flex-start;border-radius:12px;padding:12px 14px;font-size:13.5px;line-height:1.45}
.al b{display:block;font-size:14px}
.alh{display:flex;gap:10px;align-items:flex-start;border-radius:8px;padding:12px 14px;font-size:13.5px;line-height:1.45}
.alh b{display:block}
.alic{width:26px;height:26px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
/* agrupación */
.tj{background:#fff;border:1px solid #E7EAEE;border-radius:14px}
.tj.os{background:#121828;border-color:#222A40}
.hd{display:flex;align-items:center;justify-content:space-between;padding:14px 18px}
.sx{border-top:1px solid #E7EAEE}
.th2{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;text-align:left;padding:10px 18px;background:#F8F9FA}
.td2{padding:11px 18px;border-top:1px solid #F1F5F9;font-size:13px}
.mini{background:#F3F5F7;border-radius:12px;padding:12px 14px;flex:1}
.mini small{display:block;font-size:12px;color:#64748B}.mini b{font-size:18px}
.bt{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:8px 15px;font-weight:600;font-size:13px;border:1px solid transparent;white-space:nowrap}
.bt.p{background:#4F46E5;color:#fff}.bt.o{background:#fff;color:#334155;border-color:#E2E8F0}.bt.g{background:transparent;color:#475569}
.bt.r{background:#DC2626;color:#fff}.bt.v{background:#15803D;color:#fff}
.anota{position:relative}
.pin{position:absolute;width:22px;height:22px;border-radius:999px;background:#DC2626;color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 3px #fff}
.pin.v{background:#15803D}
/* modal */
.md{width:auto;background:#fff;border:1px solid #E7EAEE;border-radius:16px;box-shadow:0 12px 32px -8px rgba(16,24,40,.18),0 2px 6px rgba(16,24,40,.06)}
.md .mh{display:flex;gap:12px;padding:18px 20px 0}
.md .mb{padding:14px 20px;display:flex;flex-direction:column;gap:10px;font-size:13.5px}
.md .mf{display:flex;justify-content:flex-end;gap:8px;padding:14px 20px;border-top:1px solid #E7EAEE;background:#F8F9FA;border-radius:0 0 16px 16px}
.res{background:#F3F5F7;border-radius:10px;padding:10px 12px;display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:13px}
.res span{color:#64748B}.res b{text-align:right;font-variant-numeric:tabular-nums}
.inp{border:1px solid #CBD5E1;border-radius:8px;padding:8px 10px;font-size:13px;color:#94A3B8;background:#fff}
.inp.f{border-color:#4F46E5;box-shadow:0 0 0 3px rgba(79,70,229,.15);color:#0F172A}
.toast{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #E7EAEE;border-radius:12px;padding:10px 12px;box-shadow:0 12px 32px -8px rgba(16,24,40,.18);font-size:13px}
.regla{display:grid;grid-template-columns:180px 1fr 1fr;gap:0;font-size:13px;border:1px solid #E7EAEE;border-radius:12px;overflow:hidden}
.regla>div{padding:10px 12px;border-bottom:1px solid #F1F5F9}
.regla>div.h{background:#F8F9FA;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B}
'''


def sec(titulo, sub, cuerpo, ide):
    return f'<section class="sec" id="{ide}"><div class="col" style="gap:4px"><h2>{titulo}</h2><p class="sub">{sub}</p></div>{cuerpo}</section>'


def caja(cuerpo, osc=False, flex=1, extra=''):
    return f'<div class="caja {"os" if osc else "cl"}" style="flex:{flex};{extra}">{cuerpo}</div>'


# ================================================================= 1 · pestañas
def tabs_desp(osc, cont=True):
    items = [('casa', 'Resumen', None), ('wifi', 'Servicios', '2'), ('user', 'Contactos', None), ('rec', 'Facturación', '!2')]
    h = ''
    for i, (ico, t, n) in enumerate(items):
        badge = ''
        if n and cont:
            badge = f'<span class="n{" r" if n.startswith("!") else ""}">{n.lstrip("!")}</span>'
        h += f'<span class="tt{" on" if i == 0 else ""}">{ic(ico, 15)}{t}{badge}</span>'
    return f'<div class="tl{" os" if osc else ""}">{h}</div>'


def sec_pestanas():
    antes = (
        caja('<span class="et antes">Antes · 4 estilos en el panel</span>'
             '<div class="col" style="gap:6px"><div class="tl"><span class="tt tn-negra">Todos</span><span class="tt">Registrados</span><span class="tt">Anulados</span></div>'
             '<p class="ref"><b>A · Negra.</b> <code>color="neutral"</code> sin <code>:ui</code>: Nuxt UI pinta el indicador con <code>bg-inverted</code> (negro en claro, blanco en oscuro). <code>pages/index.vue:386</code> (Últimos pagos del inicio).</p></div>'
             '<div class="col" style="gap:6px"><div class="tl"><span class="tt tn-esq"><b>Cierres</b></span><span class="tt">Depósitos <span class="n" style="background:#FEF3C7;color:#92400E">1</span></span><span class="tt">Retiros e ingresos</span></div>'
             '<p class="ref"><b>B · Esquinas negras.</b> El botón activo se pinta blanco con <code>rounded-lg</code>, pero el indicador negro <code>rounded-md</code> sigue debajo y asoma en las 4 esquinas (y se ve entero al deslizarse). 7 usos: <code>caja/index.vue:400</code>, <code>cobro/index.vue:1501, 1611, 1759</code>, <code>pagos/[id].vue:363</code>, <code>bancos/transito.vue:181</code>, <code>CajaChicaGastoModal.vue:238</code>.</p></div>'
             '<div class="col" style="gap:6px"><div class="tl" style="background:#F1F5F9;border-radius:8px"><span class="tt tn-ind" style="border-radius:6px">General</span><span class="tt">Detalle</span><span class="tt">Bitácora</span></div>'
             '<p class="ref"><b>C · Índigo sólido</b> (de fábrica de Nuxt UI, radio 6/8 px): <code>facturas/[id].vue:873</code>, <code>declaraciones/[id].vue:423</code>, <code>libros/index.vue:340</code>, <code>proveedores/[id].vue:251</code>, <code>recibos/pago/[id].vue:255</code>, <code>sistema/tareas.vue:271</code>, <code>fiscal/calendario.vue:294</code>, <code>NotaCreditoModal.vue:170</code>, <code>EstrategiaVelocidadEditor.vue:232</code>.</p></div>'
             '<div class="col" style="gap:6px"><div class="tlk"><span class="on">Cuentas</span><span>Movimientos</span></div>'
             '<p class="ref"><b>D · Subrayado</b> (<code>variant="link"</code>): <code>configuracion/cuentas-bancarias.vue:120</code>, <code>libros/index.vue:459</code>.</p></div>', flex=1.15)
    )
    desp = (
        '<div class="col" style="flex:1;gap:16px">'
        + caja('<span class="et desp">Después · claro</span>' + tabs_desp(False)
               + '<p class="ref">Barra <code>--ax-panel</code> #F3F5F7, radio 12, relleno 4. Activa blanca, radio 9, borde fino #E7EAEE y sombra mínima; texto índigo #4F46E5 (<b>6.3:1</b>). Inactivas #475569 (<b>6.9:1</b> sobre la barra). Contador gris; rojo solo si pide acción.</p>')
        + caja('<span class="et desp">Después · oscuro</span>' + tabs_desp(True)
               + '<p class="ref">Barra #0F1424; activa «blanca» = superficie elevada #1E2440 con borde #2A3350; texto #A5B4FC (<b>7.6:1</b>); inactivas #94A3B8 (<b>7.2:1</b>).</p>', osc=True)
        + caja('<span class="et desp">Teléfono (390 px)</span><div style="width:340px;overflow:hidden;border-radius:12px">' + tabs_desp(False)
               + '</div><p class="ref">La barra se desplaza dentro de sí (<code>overflow-x-auto</code>), nunca la página; la activa se mantiene a la vista.</p>')
        + '</div>'
    )
    regla = ('<p class="ref" style="font-size:12.5px"><b>Una sola forma, en el tema:</b> <code>app.config.ts › ui.tabs</code> con '
             '<code>defaultVariants: { color: \'neutral\', variant: \'pill\' }</code> y un <code>compoundVariants</code> para '
             '<code>{ variant: \'pill\', color: \'neutral\' }</code> que fija <code>list</code>, <code>indicator</code> (blanco, no <code>bg-inverted</code>) y '
             '<code>trigger</code> (<code>data-[state=active]:text-primary</code>). Después se borran los <code>:ui</code> de las 27 pestañas: '
             'quedan solo <code>content: false</code> y, para la barra que se desplaza, <code>list: \'overflow-x-auto\'</code>. La variante «link» desaparece.</p>')
    return sec('1 · Pestañas: una sola, segmentada', 'El PM vio fondo negro y radios distintos: hay 4 estilos y 36 usos. Se unifican en el tema, sin tocar cada pantalla más que para borrar.',
               f'<div class="fila">{antes}{desp}</div>{regla}', 'pestanas')


# ================================================================= 2 · etiquetas (badges)
def badge_hoy(k, osc, txt):
    base = HOY[k][1 if osc else 0]
    fondo = mezcla(base, TARJ_OSC if osc else BLANCO, 0.10)
    borde = mezcla(base, TARJ_OSC if osc else BLANCO, 0.25)
    return (f'<span class="bgh" style="background:{fondo};color:{base};box-shadow:inset 0 0 0 1px {borde}">'
            f'{ic(ICE[k], 12, base)}{txt}</span>')


def badge_viva(k, osc, txt):
    p = P[k]
    if osc:
        return (f'<span class="bg" style="background:{p["d_bg"]};color:{p["d_tx"]};box-shadow:inset 0 0 0 1px {mezcla(p["d_base"], TARJ_OSC, .35)}">'
                f'<i style="background:{p["d_tx"]};box-shadow:0 0 0 3px {mezcla(p["d_base"], TARJ_OSC, .3)}"></i>{txt}</span>')
    return (f'<span class="bg" style="background:{p["l_bg"]};color:{p["l_tx"]}">'
            f'<i style="background:{p["l_dot"]}"></i>{txt}</span>')


TXT = {'success': 'Activo', 'warning': 'Limitado', 'error': 'Suspendido', 'info': 'Por instalar', 'neutral': 'Retirado'}


def sec_badges():
    def grupo(fn, osc):
        return '<div style="display:flex;flex-wrap:wrap;gap:8px">' + ''.join(fn(k, osc, TXT[k]) for k in P) + '</div>'
    antes = caja('<span class="et antes">Antes · claro</span>' + grupo(badge_hoy, False)
                 + '<p class="ref"><code>main.css:32-36</code> oscurece los estados a 700–800 (<code>--ui-success: success-800</code>) para que pasen AA sobre su tinte, y Nuxt UI «subtle» tiñe con ese mismo tono al 10 %: '
                 'el verde queda <b>#166534 sobre #E8F0EB</b>, gris verdoso. Por eso «se ve apagado».</p>', flex=1)
    antes_os = caja('<span class="et antes">Antes · oscuro</span>' + grupo(badge_hoy, True)
                    + '<p class="ref">En oscuro el tinte al 10 % casi no se distingue de la tarjeta.</p>', osc=True)
    desp = caja('<span class="et desp">Después · claro</span>' + grupo(badge_viva, False)
                + '<p class="ref">Tinte 100 saturado + texto 700 + punto 500 (el color vivo va en el punto, no en el texto). Sin anillo. 12 px semibold, radio completo.</p>')
    desp_os = caja('<span class="et desp">Después · oscuro</span>' + grupo(badge_viva, True)
                   + '<p class="ref">Tinte 500 al 16 % + texto 400 + punto con halo suave (la «luz» del sistema vidrio y luz).</p>', osc=True)
    filas = ''
    for k, p in P.items():
        filas += (f'<tr><td><b>{k}</b><br><small style="color:#64748B">{p["nombre"]} · {p["ej"]}</small></td>'
                  f'<td class="mono"><span class="sw" style="background:{p["l_bg"]}"></span>{p["l_bg"]}<br><span class="sw" style="background:{p["l_tx"]}"></span>{p["l_tx"]}<br><span class="sw" style="background:{p["l_dot"]}"></span>{p["l_dot"]}</td>'
                  f'<td class="num ok">{p["c_l"]:.2f}:1</td>'
                  f'<td class="mono"><span class="sw" style="background:{p["l_sol"]}"></span>{p["l_sol"]} + blanco</td><td class="num ok">{p["c_l_sol"]:.2f}:1</td>'
                  f'<td class="mono"><span class="sw" style="background:{p["d_bg"]}"></span>{p["d_bg"]}<br><span class="sw" style="background:{p["d_tx"]}"></span>{p["d_tx"]}</td>'
                  f'<td class="num ok">{p["c_d"]:.2f}:1</td>'
                  f'<td class="mono"><span class="sw" style="background:{p["d_sol"]}"></span>{p["d_sol"]} + {p["d_sol_tx"]}</td><td class="num ok">{p["c_d_sol"]:.2f}:1</td></tr>')
    tabla = ('<table class="tab-pal"><thead><tr><th>Estado</th><th>Claro: tinte · texto · punto</th><th>AA</th><th>Claro: sólido</th><th>AA</th>'
             '<th>Oscuro: tinte · texto</th><th>AA</th><th>Oscuro: sólido</th><th>AA</th></tr></thead><tbody>' + filas + '</tbody></table>'
             '<p class="ref">Contraste calculado con la fórmula WCAG 2.x (texto normal, mínimo 4.5:1). El tinte oscuro es el tono base al 16 % sobre la tarjeta #121828. '
             'El punto acompaña siempre al texto y al ícono, así que no es la única señal (1.4.1) y no necesita 3:1.</p>')
    return sec('2 · Etiquetas (badges): paleta viva', 'Misma regla de siempre (ícono o punto + texto + color), con colores que no se ven grises. Tabla de tokens para main.css.',
               f'<div class="fila">{antes}{antes_os}</div><div class="fila">{desp}{desp_os}</div>{tabla}', 'badges')


# ================================================================= 3 · alertas
ALERTAS = [
    ('warning', 'Confirmar con el contador', 'Los feriados no vienen precargados. Agregue cada uno que el contador confirme.'),
    ('error', 'Servicio suspendido por mora', 'Corte automático el 8 nov. Al cobrar o dar promesa se reactiva al instante.'),
    ('info', 'Elige una empresa', 'Los impuestos y las frases son por empresa (NIT).'),
    ('success', 'Caja cuadrada', 'El conteo coincide con lo esperado: Q 1,180.00.'),
]


def alerta_hoy(k, t, d, osc):
    base = HOY[k][1 if osc else 0]
    fondo = mezcla(base, TARJ_OSC if osc else BLANCO, 0.10)
    borde = mezcla(base, TARJ_OSC if osc else BLANCO, 0.25)
    return (f'<div class="alh" style="background:{fondo};color:{base};box-shadow:inset 0 0 0 1px {borde}">{ic(ICE[k], 18, base)}'
            f'<div><b>{t}</b>{d}</div></div>')


def alerta_viva(k, t, d, osc):
    p = P[k]
    if osc:
        fondo, barra, tit, cuerpo, circ, icc = p['d_al'], p['d_tx'], '#F1F5F9', '#CBD5E1', p['d_sol'], p['d_sol_tx']
    else:
        fondo, barra, tit, cuerpo, circ, icc = p['l_al'], p['l_dot'], '#0F172A', '#334155', p['l_sol'], BLANCO
    return (f'<div class="al" style="background:{fondo};box-shadow:inset 4px 0 0 {barra}, inset 0 0 0 1px {mezcla(barra, fondo, .22)}">'
            f'<span class="alic" style="background:{circ}">{ic(ICE[k], 15, icc, 2.4)}</span>'
            f'<div><b style="color:{tit}">{t}</b><span style="color:{cuerpo}">{d}</span></div></div>')


def sec_alertas():
    def lista(fn, osc):
        return '<div class="col" style="gap:10px">' + ''.join(fn(k, t, d, osc) for k, t, d in ALERTAS) + '</div>'
    c = (f'<div class="fila">'
         + caja('<span class="et antes">Antes · claro</span>' + lista(alerta_hoy, False)
                + '<p class="ref">147 alertas ámbar, 77 rojas, 58 azules y 53 grises con <code>variant="subtle"</code>: todo el texto en el tono 800, que en ámbar se lee café.</p>')
         + caja('<span class="et antes">Antes · oscuro</span>' + lista(alerta_hoy, True), osc=True)
         + '</div><div class="fila">'
         + caja('<span class="et desp">Después · claro</span>' + lista(alerta_viva, False)
                + '<p class="ref">Fondo 50, barra izquierda de 4 px en el tono vivo (500), ícono blanco en círculo sólido (700), título en negro y texto #334155 (<b>≥ 10:1</b>). El color se ve; la lectura no depende de él.</p>')
         + caja('<span class="et desp">Después · oscuro</span>' + lista(alerta_viva, True)
                + '<p class="ref">Fondo base al 10 %, barra 400, ícono oscuro sobre círculo 400; título #F1F5F9 y texto #CBD5E1.</p>', osc=True)
         + '</div>')
    return sec('3 · Alertas', 'Se distinguen de las tarjetas por la barra de color y el ícono; el texto siempre oscuro (claro) o claro (oscuro).', c, 'alertas')


# ================================================================= 4 · agrupación
def sec_agrupacion():
    antes = (
        '<div class="anota" style="flex:1">'
        '<div class="tj" style="padding:16px">'
        '<div style="font-weight:700;font-size:16px;margin-bottom:12px">Régimen e impuestos</div>'
        '<div class="tj" style="padding:14px;display:flex;flex-direction:column;gap:10px">'
        f'<h3 style="display:flex;gap:6px;align-items:center">{ic("flag", 14)}Feriados</h3>'
        + alerta_hoy('warning', 'Confirmar con contador', 'Agregue cada feriado que el contador confirme.', False)
        + '<div class="tj" style="overflow:hidden"><table style="width:100%;border-collapse:collapse"><tr><td class="th2">Fecha</td><td class="th2">Feriado</td><td class="th2">Origen</td></tr>'
          '<tr><td class="td2">01/01/2026</td><td class="td2">Año nuevo</td><td class="td2">Manual</td></tr></table></div>'
        '</div></div>'
        '<span class="pin" style="left:-8px;top:-8px">1</span><span class="pin" style="left:8px;top:40px">2</span><span class="pin" style="left:24px;top:150px">3</span>'
        '<p class="ref" style="margin-top:10px"><b>Tres cajas una dentro de otra</b> (Ajustes › Régimen e impuestos, <code>FiscalFeriados.vue:184</code> dentro de <code>configuracion/fiscal.vue</code>): '
        '① la tarjeta de la pantalla, ② la tarjeta «Feriados» con borde y ③ la tabla con su propio borde, radio y fondo, porque <code>app.config.ts › table.root</code> le da caja a <b>toda</b> tabla. '
        'Igual en la ficha del cliente: la tarjeta de pestañas trae 3 tarjetas de indicador y 2 tarjetas «Servicios» y «Actividad».</p>'
        '</div>'
    )
    despues = (
        '<div class="anota" style="flex:1">'
        '<div class="tj" style="overflow:hidden">'
        '<div class="hd"><div style="font-weight:700;font-size:16px">Régimen e impuestos</div><span class="bt p">' + ic('mas', 14, '#fff') + 'Agregar feriado</span></div>'
        '<div class="sx" style="padding:14px 18px;display:flex;flex-direction:column;gap:10px">'
        f'<h3 style="display:flex;gap:6px;align-items:center">{ic("flag", 14)}Feriados · 2026</h3>'
        + alerta_viva('warning', 'Confirmar con el contador', 'Agregue cada feriado que el contador confirme.', False)
        + '</div>'
        '<table style="width:100%;border-collapse:collapse"><tr><td class="th2" style="border-top:1px solid #E7EAEE">Fecha</td><td class="th2" style="border-top:1px solid #E7EAEE">Feriado</td><td class="th2" style="border-top:1px solid #E7EAEE">Origen</td></tr>'
        '<tr><td class="td2">01/01/2026</td><td class="td2">Año nuevo</td><td class="td2">Manual</td></tr>'
        '<tr><td class="td2">01/05/2026</td><td class="td2">Día del trabajo</td><td class="td2">Manual</td></tr></table>'
        '<div class="sx hd"><div><h3>Resumen del año</h3></div></div>'
        '<div style="display:flex;gap:10px;padding:0 18px 16px"><div class="mini"><small>Feriados</small><b class="num">2</b></div><div class="mini"><small>Días hábiles</small><b class="num">249</b></div><div class="mini"><small>Próximo</small><b>24 dic</b></div></div>'
        '</div>'
        '<span class="pin v" style="left:-8px;top:-8px">1</span>'
        '<p class="ref" style="margin-top:10px"><b>Una sola tarjeta.</b> Dentro, secciones separadas por una línea con su encabezado (título a la izquierda, acción a la derecha). '
        'La tabla va <b>a sangre</b>: cabecera gris de borde a borde y sin caja propia. Los indicadores dentro de una tarjeta son paneles grises sin borde (<code>--ax-panel</code>), nunca otra tarjeta.</p>'
        '</div>'
    )
    reglas = (
        '<div class="regla">'
        '<div class="h">Regla</div><div class="h">Qué se hace</div><div class="h">Cómo en código</div>'
        '<div><b>Un nivel de tarjeta</b></div><div>La página tiene islas (tarjetas). Dentro de una isla no hay otra con borde.</div><div>Subgrupos: <code>FormularioSeccion</code> o <code>div.border-t</code> + título; datos: <code>bg-(--ax-panel) rounded-xl</code> sin <code>ring</code>.</div>'
        '<div><b>Tabla dentro de su tarjeta</b></div><div>La tabla ocupa el ancho de la tarjeta, sin caja propia, y no se presenta como otro grupo.</div><div><code>ui.table.root</code> sin <code>ring/rounded/bg</code> en el tema; la caja la pone el contenedor. La tabla suelta va dentro de <code>UCard</code> con <code>body: p-0</code>.</div>'
        '<div><b>Encabezado de grupo</b></div><div>Título (12 px, mayúsculas) a la izquierda y su acción a la derecha, en la misma fila.</div><div>Slot <code>#header</code> de <code>UCard</code> con <code>flex justify-between</code>.</div>'
        '<div><b>Centrado</b></div><div>Vacíos, cargas y errores, centrados en el área del grupo (vertical y horizontal). El contenido de datos, alineado a la izquierda; cifras a la derecha.</div><div><code>UEmpty</code> dentro del cuerpo con <code>min-h</code> del área; nunca un <code>py-10</code> suelto.</div>'
        '<div><b>Orden</b></div><div>Encabezado › avisos › filtros › contenido › paginación. Un aviso nunca entre la tabla y su paginación.</div><div>El mismo orden en <code>PanelPagina</code> y en cada tarjeta.</div>'
        '<div><b>Ancho</b></div><div>Una tabla nunca es más ancha que su tarjeta: columnas que sobran se esconden por ancho o pasan a la vista rápida.</div><div><code>meta.class</code> <code>hidden xl:table-cell</code>; probar en 1280 con la vista rápida abierta.</div>'
        '</div>'
    )
    return sec('4 · Agrupación', 'Lo que el PM vio: tarjetas dentro de tarjetas y una tabla que ya pertenece a un grupo dibujada como otro grupo.',
               f'<div class="fila" style="gap:28px"><div class="col" style="flex:1"><span class="et antes">Antes</span>{antes}</div><div class="col" style="flex:1"><span class="et desp">Después</span>{despues}</div></div>{reglas}',
               'agrupacion')


# ================================================================= 5 · confirmaciones
def sec_confirmar():
    antes = (
        '<div class="col" style="width:340px;flex:0 0 340px;gap:12px"><span class="et antes">Antes · un clic y ya pasó</span>'
        '<div class="tj" style="padding:16px;display:flex;gap:8px;align-items:center;justify-content:flex-end;flex-wrap:wrap">'
        '<span class="bt p">' + ic('mas', 14, '#fff') + 'Nueva factura</span><span class="bt o" style="box-shadow:0 0 0 3px #FECACA">' + ic('zap', 14) + 'Generar las del mes</span></div>'
        '<div class="toast" style="align-self:flex-end">' + ic('ok', 18, '#15803D') + '<div><b>412 facturas generadas</b><br><span style="color:#64748B">noviembre 2026 · ArgosNet</span></div></div>'
        '<p class="ref">«Generar las del mes» (<code>facturas/index.vue:346</code>) emite todo el periodo sin preguntar; igual «Certificar» manda a la SAT (<code>DteDocumento.vue:210</code>) y «Aprobar y registrar» escribe en el libro (<code>LibroBorradorDetalle.vue:230</code>). '
        'Lista completa en la auditoría, §Confirmaciones.</p></div>'
    )
    modal_ok = (
        '<div class="md">'
        '<div class="mh"><span class="alic" style="width:36px;height:36px;background:#EEF2FF">' + ic('zap', 18, '#4F46E5') + '</span>'
        '<div><b style="font-size:16px">¿Generar las facturas de noviembre?</b><p class="sub" style="font-size:13px">Lo mismo que hace el cron el día 1, ahora.</p></div></div>'
        '<div class="mb"><div class="res"><span>Empresa</span><b>ArgosNet</b><span>Servicios</span><b>412</b><span>Total</span><b>Q 82,400.00</b><span>Certificar al emitir</span><b>No</b></div>'
        '<p class="ref" style="font-size:12.5px">No se puede deshacer: para corregir una factura se anula o se emite una nota de crédito.</p></div>'
        '<div class="mf"><span class="bt g">Volver</span><span class="bt p">Generar 412 facturas</span></div></div>'
    )
    modal_peligro = (
        '<div class="md">'
        '<div class="mh"><span class="alic" style="width:36px;height:36px;background:#FEE2E2">' + ic('ban', 18, '#B91C1C') + '</span>'
        '<div><b style="font-size:16px">¿Anular la factura #9101?</b><p class="sub" style="font-size:13px">Comercial El Progreso, S.A. · Servicio S-000003</p></div></div>'
        '<div class="mb"><div class="res"><span>Total</span><b>Q 450.00</b><span>Pagos aplicados</span><b>Ninguno</b><span>DTE</span><b>Se anula en la SAT</b></div>'
        '<div class="col" style="gap:4px"><b style="font-size:13px">Motivo</b><div class="inp f">Se facturó el plan anterior</div></div></div>'
        '<div class="mf"><span class="bt g">Volver</span><span class="bt r">' + ic('ban', 14, '#fff') + 'Anular factura</span></div></div>'
    )
    modal_escribir = (
        '<div class="md">'
        '<div class="mh"><span class="alic" style="width:36px;height:36px;background:#FEE2E2">' + ic('lock', 18, '#B91C1C') + '</span>'
        '<div><b style="font-size:16px">¿Cerrar el ejercicio 2026?</b><p class="sub" style="font-size:13px">ArgosNet · resultado Q 312,480.00</p></div></div>'
        '<div class="mb"><p style="font-size:13px">Se bloquea todo el año: nadie puede registrar ni anular nada con fecha de 2026.</p>'
        '<div class="col" style="gap:4px"><b style="font-size:13px">Escriba <span class="mono" style="font-size:13px">2026</span> para confirmar</b><div class="inp f">2026</div></div></div>'
        '<div class="mf"><span class="bt g">Volver</span><span class="bt r">' + ic('lock', 14, '#fff') + 'Cerrar ejercicio 2026</span></div></div>'
    )
    deshacer = (
        '<div class="toast">' + ic('ok', 18, '#15803D') + '<div style="flex:1"><b>Regla de puntos apagada</b><br><span style="color:#64748B">Pago puntual</span></div>'
        '<span class="bt o" style="padding:5px 12px">' + ic('undo', 13) + 'Deshacer</span></div>'
    )
    desp = (
        '<div class="col" style="flex:1;min-width:0;gap:12px"><span class="et desp">Después · ventana corta con lo que va a pasar</span>'
        f'<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start">{modal_ok}{modal_peligro}{modal_escribir}'
        '<div class="col" style="gap:8px"><b style="font-size:13px">No confirma: se deshace en un clic</b>' + deshacer
        + '<p class="ref">Interruptores, favoritos, filtros y «quitar» de una lista que aún no se guardó: actúan al momento y ofrecen «Deshacer» en el aviso.</p></div></div></div>'
    )
    tabla = (
        '<div class="regla" style="grid-template-columns:200px 1fr 1fr">'
        '<div class="h">Nivel</div><div class="h">Cuándo</div><div class="h">Cómo se ve</div>'
        '<div><b>0 · Sin confirmar</b></div><div>Se deshace igual de fácil (interruptor, favorito, filtro, ordenar, editar un borrador local).</div><div>Actúa y avisa con «Deshacer» cuando cambia algo guardado.</div>'
        '<div><b>1 · Confirmar</b></div><div>Mueve dinero o estado de muchos, manda algo fuera (SAT, router, Iris) o no se deshace con un clic: generar, certificar, aprobar asiento, aprobar comprobante, quitar contacto, unificar, encender/apagar integración.</div><div><code>ConfirmacionModal</code>: título en pregunta con el verbo, resumen (cliente, monto, cuántos), una línea de consecuencia y el botón con el mismo verbo (primario o <b>rojo</b> si destruye).</div>'
        '<div><b>2 · Confirmar con motivo</b></div><div>Anular, retirar, suspender, cortar, revertir, rechazar, desconectar, cancelar, revocar, desactivar con historial. El motivo queda en la auditoría.</div><div><code>AccionMotivoModal</code> con el mismo resumen arriba; botón rojo con el verbo.</div>'
        '<div><b>3 · Escribir para confirmar</b></div><div>Afecta todo un periodo o toda la empresa y no tiene reverso simple: cerrar ejercicio, cerrar mes, eliminar router/servicio/instancia, rotar la conexión WireGuard, desactivar una empresa.</div><div>Nivel 2 + un campo «Escriba <i>2026</i> / <i>RB-Centro</i>»; el botón se habilita al coincidir.</div>'
        '</div>'
    )
    return sec('5 · Confirmaciones que faltan', 'Corrección del PM: el problema no es confirmar de más sino de menos. Una regla de 4 niveles para todo el panel.',
               f'<div class="fila" style="gap:24px">{antes}{desp}</div>{tabla}', 'confirmar')


def tablero():
    cab = ('<header class="col" style="gap:8px"><span class="et" style="background:#FEF3C7;color:#92400E;align-self:flex-start">Propuesta · pendiente de aprobación del PM</span>'
           '<h1>Auditoría del sistema visual del panel</h1>'
           '<p class="sub" style="font-size:15px">30 nov 2026 · Nuxt UI v4 · claro y oscuro · 1280 y 390 px. Puntuación actual <b>61/100</b>. '
           'Lo que es solo tema se arregla en <code>app.config.ts</code> y <code>main.css</code>; lo demás es por pantalla. Informe: <code>.claude/diseno/auditoria-2026-11-30.md</code>.</p></header>')
    cuerpo = cab + sec_pestanas() + sec_badges() + sec_alertas() + sec_agrupacion() + sec_confirmar()
    return f'''<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Auditoría del sistema visual · pestañas, etiquetas, alertas, agrupación y confirmaciones</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;display=swap" rel="stylesheet">
<style>{CSS}</style>
</helmet>
<div class="lienzo">{cuerpo}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":1440,"height":4896}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
'''


def registrar_canvas(alto):
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    if not any(p.get('id') == 'auditoria_1130' for p in d['pages']):
        d['pages'].append({'id': 'auditoria_1130', 'name': 'Auditoría visual 30 nov (por aprobar)'})
    d['boards']['AuditoriaTokens.dc.html'] = {
        'expand': 'fill', 'h': alto, 'page': 'auditoria_1130', 'w': 1440, 'x': 0, 'y': 0,
        'title': 'Auditoría · pestañas segmentadas, paleta viva de estados, alertas, agrupación y confirmaciones (antes/después)',
    }
    if 'AuditoriaTokens.dc.html' not in d['order']:
        d['order'].append('AuditoriaTokens.dc.html')
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


if __name__ == '__main__':
    os.makedirs(SALIDA, exist_ok=True)
    with open(os.path.join(SALIDA, 'AuditoriaTokens.dc.html'), 'w') as f:
        f.write(tablero())
    registrar_canvas(4896)
    for k, p in P.items():
        print(f"{k:8} claro {p['c_l']:.2f} (sólido {p['c_l_sol']:.2f}) · oscuro {p['c_d']:.2f} (sólido {p['c_d_sol']:.2f})")
