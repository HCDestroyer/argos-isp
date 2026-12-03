"""Genera el tablero `IslaDinamica.dc.html` (escritorio, 1280 px): encabezado en dos cápsulas y la
isla dinámica abajo, aprobados por el PM el 3 dic 2026. El teléfono es `MarcoMovil` (marco_movil.py).

- Encabezado: cápsula izquierda «lo que haces» (Buscar Ctrl K, Cobrar, Cliente y «Más») y cápsula
  derecha «lo que vigilas» (caja, sistema, avisos y la cuenta). Antes eran botones sueltos.
- Isla de abajo, centrada en el área del contenido: los accesos rápidos del 3.º al 6.º (Alt+3…6) y
  «Personalizar mis accesos». No repite la acción principal (va junto al título) ni los 2 primeros
  accesos (van en la cápsula del encabezado).
- Estados para `render.js`: `{"tema":"osc"}` y `{"compacta":true}` (la isla al bajar por la lista).

Uso: `python3 isla_dinamica.py [destino]` (de fábrica, `IslaDinamica.dc.html` en la carpeta actual).
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from marco_movil import I, LOGO, svg  # noqa: E402

DESTINO = sys.argv[1] if len(sys.argv) > 1 else 'IslaDinamica.dc.html'

I = dict(I)
I.update({
    'servicios': '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>',
    'mas3': '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    'mas': '<path d="M12 5v14M5 12h14"/>',
    'router': '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 16.5h.01M11 16.5h.01M8 9a6 6 0 0 1 8 0M5.5 6a10 10 0 0 1 13 0"/>',
})

RAIL = ''.join(
    f'<span class="rail-i {"on" if on else ""}">{svg(I[ic], 20)}<small>{t}</small></span>'
    for ic, t, on in [('casa', 'Inicio', False), ('dia', 'Día', True), ('factura', 'Facturas', False),
                      ('red', 'Red', False), ('inv', 'Inventario', False), ('finanzas', 'Finanzas', False)]
)


def fila(usuario, cliente, ip, estado, clase):
    return (f'<div class="fila"><span class="ico">{svg(I["servicios"], 18)}</span><b class="mono" style="width:190px">{usuario}</b>'
            f'<span style="flex:1">{cliente}</span><span class="mono mu" style="width:150px">{ip}</span><span style="width:96px;text-align:right"><span class="b {clase}">{estado}</span></span></div>')


FILAS = ''.join(fila(*f) for f in [
    ('heidy.johana27', 'Heidy Johana Velásquez', '100.64.10.38', 'Activo', 'ok'),
    ('walter.isaias26', 'Walter Isaías Coc', '100.64.10.37', 'Activo', 'ok'),
    ('taller.mecanico25', 'Taller Mecánico Hermanos Ruiz', '100.64.10.36', 'Activo', 'ok'),
    ('dulce.maria24', 'Dulce María Toj', '100.64.20.35', 'Activo', 'ok'),
    ('karla.beatriz22', 'Karla Beatriz Fuentes', '100.64.10.33', 'Suspendido', 'er'),
    ('byron.estuardo21', 'Byron Estuardo Sical', '100.64.10.32', 'Activo', 'ok'),
    ('colegio.mixto20', 'Colegio Mixto Esperanza', '100.64.20.31', 'Limitado', 'am'),
    ('lucia.fernanda19', 'Lucía Fernanda Ajú', '100.64.10.30', 'Activo', 'ok'),
])


def acceso(icono, texto, atajo, clase=''):
    return f'<span class="acc {clase}" title="{texto} (Alt+{atajo})">{svg(I[icono], 17)}<span class="et">{texto}</span></span>'


ISLA = ('<nav class="isla {{compacta}}" aria-label="Más accesos rápidos">'
        + acceso('factura', 'Facturas', 3)
        + acceso('promesa', 'Promesas', 4)
        + acceso('router', 'Routers', 5)
        + acceso('ajustes', 'Ajustes', 6)
        + f'<span class="sep"></span><span class="acc solo" title="Personalizar mis accesos">{svg(I["sliders"], 17)}</span></nav>')

HTML = f'''<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Isla dinámica en escritorio</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;display=swap" rel="stylesheet">
<style>
body{{margin:0;font-family:Inter,system-ui,sans-serif}}
.marco{{--fondo:#F4F6FB;--tarjeta:#fff;--borde:#E6E8F0;--texto:#0F172A;--mu:#64748B;--vidrio:rgba(255,255,255,.86);--activo-bg:#EEF2FF;--activo:#4338CA;--exito:#15803D;--exito-bg:#DCFCE7;--sombra:0 18px 40px -18px rgba(30,27,75,.28);
  width:1280px;height:860px;position:relative;overflow:hidden;color:var(--texto);background:radial-gradient(1200px 500px at 20% -10%,#E0E7FF 0%,transparent 60%),radial-gradient(900px 400px at 100% 0%,#CFFAFE 0%,transparent 55%),var(--fondo)}}
.marco.osc{{--fondo:#0B0F1A;--tarjeta:#121828;--borde:#222A40;--texto:#E2E8F0;--mu:#94A3B8;--vidrio:rgba(15,20,36,.86);--activo-bg:rgba(129,140,248,.14);--activo:#A5B4FC;--exito:#86EFAC;--exito-bg:rgba(74,222,128,.16);--sombra:0 18px 40px -12px rgba(0,0,0,.6);
  background:radial-gradient(1200px 500px at 20% -10%,rgba(79,70,229,.22) 0%,transparent 60%),radial-gradient(900px 400px at 100% 0%,rgba(6,182,212,.12) 0%,transparent 55%),var(--fondo)}}
.pri{{color:#4F46E5}}.osc .pri{{color:#818CF8}}.mu{{color:var(--mu)}}.mono{{font-family:ui-monospace,monospace;font-size:13px}}
.lateral{{position:absolute;left:16px;top:16px;bottom:16px;width:76px;border-radius:22px;background:var(--vidrio);box-shadow:0 0 0 1px var(--borde),var(--sombra);display:flex;flex-direction:column;align-items:center;gap:6px;padding-top:14px}}
.rail-i{{width:60px;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 0;border-radius:12px;color:var(--mu)}}.rail-i small{{font-size:10px;font-weight:600}}
.rail-i.on{{background:var(--activo-bg);color:var(--activo)}}
.cap{{position:absolute;top:16px;display:flex;align-items:center;gap:4px;padding:4px;border-radius:999px;background:var(--vidrio);backdrop-filter:blur(28px) saturate(150%);box-shadow:0 0 0 1px var(--borde),0 10px 28px -14px rgba(30,27,75,.28)}}
.pill{{height:42px;display:inline-flex;align-items:center;gap:7px;padding:0 16px;border-radius:999px;font-size:13px;font-weight:600;color:var(--texto)}}
.pill.buscar{{width:230px;color:var(--mu);font-weight:500}}.pill.buscar kbd{{margin-left:auto;font:500 11px Inter,sans-serif}}
.pill.ex{{background:var(--exito-bg);color:var(--exito);box-shadow:0 0 0 1px rgba(22,163,74,.25)}}
.circ{{position:relative;width:42px;height:42px;display:inline-flex;align-items:center;justify-content:center;border-radius:999px;color:var(--mu)}}
.circ.cu{{background:#E0E7FF;color:#4338CA;font-size:13px;font-weight:700}}.osc .circ.cu{{background:rgba(129,140,248,.2);color:#C7D2FE}}
.pt{{position:absolute;top:8px;right:8px;width:8px;height:8px;border-radius:999px;border:2px solid var(--tarjeta)}}
.cuerpo{{position:absolute;left:124px;right:24px;top:82px;bottom:0;display:flex;flex-direction:column;gap:14px}}
.btn{{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:10px 18px;font-weight:600;font-size:14px;background:#4F46E5;color:#fff}}
.tarjeta{{background:var(--tarjeta);border:1px solid var(--borde);border-radius:22px;overflow:hidden;flex:1}}
.fila{{display:flex;align-items:center;gap:16px;padding:15px 20px;border-top:1px solid var(--borde);font-size:14px}}.fila:first-child{{border-top:0}}
.ico{{width:36px;height:36px;border-radius:10px;background:var(--fondo);display:inline-flex;align-items:center;justify-content:center;color:var(--activo)}}
.b{{display:inline-flex;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600}}
.b.ok{{background:#DCFCE7;color:#166534}}.b.er{{background:#FEE2E2;color:#B91C1C}}.b.am{{background:#FEF3C7;color:#92400E}}
.osc .b.ok{{background:rgba(74,222,128,.16);color:#86EFAC}}.osc .b.er{{background:rgba(248,113,113,.16);color:#FCA5A5}}.osc .b.am{{background:rgba(251,191,36,.16);color:#FCD34D}}
.isla{{position:absolute;bottom:16px;left:calc(50% + 46px);transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:4px;padding:6px;border-radius:999px;background:var(--vidrio);backdrop-filter:blur(28px) saturate(150%);box-shadow:0 0 0 1px var(--borde),var(--sombra)}}
.acc{{height:40px;display:inline-flex;align-items:center;gap:7px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:600;color:var(--mu)}}
.acc.ex{{color:var(--exito)}}.acc.solo{{width:40px;padding:0;justify-content:center}}
.sep{{width:1px;height:24px;background:var(--borde);margin:0 2px}}
.isla.compacta{{padding:4px}}.isla.compacta .acc{{width:40px;padding:0;justify-content:center;gap:0}}.isla.compacta .et{{display:none}}
.nota{{position:absolute;font-size:11px;color:var(--mu)}}
</style>
</helmet>
<div class="marco {{{{tema}}}}">
<div class="lateral">{LOGO}<div style="height:8px"></div>{RAIL}</div>
<div class="cap" style="left:124px">
<span class="pill buscar">{svg(I["buscar"], 16)}Buscar…<kbd>Ctrl K</kbd></span>
<span class="pill ex">{svg(I["cobrar"], 16)}Cobrar</span>
<span class="pill">{svg(I["clientes"], 16)}Clientes</span>
<span class="circ">{svg(I["mas3"], 18)}</span>
</div>
<div class="cap" style="right:24px">
<span class="circ">{svg(I["caja"], 18)}<i class="pt" style="background:#16A34A"></i></span>
<span class="circ">{svg(I["pulso"], 18)}<i class="pt" style="background:#D97706"></i></span>
<span class="circ">{svg(I["campana"], 18)}<i class="pt" style="background:#0891B2"></i></span>
<span class="circ cu">AA</span>
</div>
<div class="cuerpo">
<div style="display:flex;align-items:flex-end;justify-content:space-between">
<div><div class="mu" style="font-size:12px">Inicio › Día a día › Servicios</div><h1 style="margin:4px 0 2px;font-size:30px;letter-spacing:-.02em">Servicios</h1><div class="mu" style="font-size:14px">Servicios PPPoE, sesiones activas y acciones de corte.</div></div>
<span class="btn">{svg(I["mas"], 16)}Nuevo servicio</span>
</div>
<div class="tarjeta">{FILAS}</div>
</div>
{ISLA}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"oscuro":{{"editor":"boolean","default":false}},"compacta":{{"editor":"boolean","default":false}},"$preview":{{"width":1280,"height":860}}}}'>
class Component extends DCLogic {{
renderVals() {{
const pr = this.props || {{}};
const st = this.state || {{}};
return {{ tema: st.tema || (pr.oscuro ? 'osc' : ''), compacta: st.compacta || pr.compacta ? 'compacta' : '' }};
}}
}}
</script>
</body>
</html>
'''

if __name__ == '__main__':
    with open(DESTINO, 'w') as archivo:
        archivo.write(HTML)
    print('escrito', DESTINO, len(HTML))
