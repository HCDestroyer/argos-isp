# Pendientes de aprobación · 10 dic 2026 (propuesta de A4; NADA de esto es regla hasta que el PM lo apruebe).
# Cuarta opción de origen en Ajustes › Importar datos › Desde otro sistema (/configuracion/importar):
# «Otro sistema · Excel o CSV», pedida por el PM el 10 dic 2026 («sí, agrégala al diseño»).
# Reutiliza las piezas de pendientes_1203.py (sección 1 · Importar, aprobada el 3 dic) y solo dibuja lo que cambia:
#
#   Pend1210ImportarCsvConexion   1 Origen con 4 tarjetas + 2 Conexión para CSV: sistema de origen, plantillas,
#                                 un archivo por entidad (obligatorio u opcional), estado por archivo y separador decimal
#   Pend1210ImportarCsvRevisar    3 Vista previa: resumen por archivo y la pestaña nueva «Problemas de formato»
#                                 (archivo, fila, columna, valor y por qué; nunca entra como 0)
#   Pend1210ImportarCsvMovil      el mismo flujo en el teléfono (estado {"p":"1".."4"})
#
# Progreso y resultado no cambian: Pend1203ImportarProgreso y Pend1203ImportarResultado (solo el nombre del origen).
# Backend: apps/api/app/importacion (origen csv, canonico.ts, montos.ts). La marca violeta «◆» = API que falta.
# Uso: python3 importar_csv.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 importar_csv.py
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de pendientes_1203.py hasta el final de «1 · Importar»: sus tableros se escriben en una carpeta temporal
# (no se tocan los aprobados) y después se vuelve a la carpeta real.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pend1203-')
_src = open(os.path.join(_GEN, 'pendientes_1203.py')).read()
exec(_src.split('# =====================================================================================\n# 2 · TARJETA')[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

ic.setdefault('hoja', '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>')
ic.setdefault('zip', '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M10 6h1M10 9h1M10 12h1M10 15h2v3h-2z"/>')

CSS_CSV = '''
.mseg{display:inline-flex;background:#F1F5F9;border-radius:9px;padding:2px;gap:2px}
.mseg span{font-size:11.5px;font-weight:600;padding:3px 8px;border-radius:7px;color:#64748B;white-space:nowrap}
.mseg span.on{background:#fff;color:#0F172A;box-shadow:0 1px 2px rgba(15,23,42,.12)}
.osc .mseg{background:#0F1424}.osc .mseg span{color:#94A3B8}.osc .mseg span.on{background:#1E2638;color:#E2E8F0;box-shadow:none}
.tag{font-size:11px;font-weight:700;letter-spacing:.02em;padding:1px 7px;border-radius:999px;white-space:nowrap}
.tag.ob{background:#EEF2FF;color:#3730A3}.tag.op{background:#F1F5F9;color:#64748B}
.osc .tag.ob{background:rgba(129,140,248,.18);color:#C7D2FE}.osc .tag.op{background:#1E2638;color:#94A3B8}
.val{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:#FEF2F2;color:#991B1B;border-radius:6px;padding:1px 6px;white-space:nowrap}
.val.vac{background:#F1F5F9;color:#64748B;font-family:inherit;font-style:italic}
.osc .val{background:rgba(248,113,113,.14);color:#FCA5A5}.osc .val.vac{background:#1E2638;color:#94A3B8}
.btn.dis{background:#E0E7FF!important;color:#6366F1!important;box-shadow:none!important;cursor:not-allowed}.osc .btn.dis{background:#1E2440!important;color:#64748B!important}
.orig.c4{padding:12px}.orig.c4 small{font-size:11.5px}
.tr .sub2{display:block;font-size:12px;color:#64748B;font-weight:500;line-height:1.35}
.osc .tr .sub2{color:#94A3B8}
'''

# =====================================================================================
# 1 · ORIGEN (4 tarjetas) + 2 · CONEXIÓN para CSV
# =====================================================================================
ORIGENES4 = ORIGENES + [('csv', 'hoja', 'Otro sistema · Excel o CSV', 'Un archivo por cosa con nuestras plantillas. Para cualquier sistema.')]
orig4 = '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">' + ''.join(
    T('<div class="orig c4 {{o.<<k>>.cls}}" onClick="{{o.<<k>>.ir}}"><span class="rd"></span><div style="min-width:0"><b style="display:flex;gap:6px;align-items:center"><i:<<i>>:15><<n>></b><small><<d>></small><<p>></div></div>',
      k=k, i=i, n=n, d=d, p=(ped('origen csv') if k == 'csv' else '')) for k, i, n, d in ORIGENES4) + '</div>'

# Sistema de origen: clave de idempotencia (--sistema). Mismo nombre = no se duplica al repetir.
sistema = T('''<div>
 <div class="lb">De qué sistema salen los archivos<span class=req>*</span> <<p>></div>
 <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px">
  <div class="in sel"><i:hoja:16:#94A3B8>Otro sistema</div>
  <div class="in">Gestión Pro<span class="m2" style="margin-left:auto;font-size:11.5px">gestion_pro</span></div>
 </div>
 <div class="ay">Sirve para no duplicar: si importas otra vez con el mismo nombre, lo que ya entró no se repite. Si estos archivos salieron de un <b>Mikrowisp</b> que ya importaste, elige «Mikrowisp».</div>
 <div style="display:{{h.si.v}};margin-top:8px"><<prev>></div>
</div>''', p=ped('sistema'), prev=alerta('cy', 'hist', 'Ya importaste de «Gestión Pro» el 2 dic (corrida #5).', 'Lo que ya entró se reconoce por su id y no se duplica; solo entra lo nuevo.'))

plantillas = T('''<div class="pn" style="gap:8px">
 <div class="mini">Plantillas</div>
 <div style="font-size:12.5px;line-height:1.45">Un archivo por cosa: routers, redes, planes, clientes, servicios, facturas, saldos, pagos y promesas, con un <b>LEEME</b> que explica cada columna y una fila de ejemplo.</div>
 <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn o sm"><i:zip:14>Descargar plantillas (.zip)</button><<p>></div>
 <div class="m2" style="font-size:11.5px">Llénalas desde tu sistema y guárdalas como «CSV UTF-8» o como Excel (.xlsx).</div>
</div>''', p=ped('plantillas'))

# Archivos: (archivo, qué es, obligatorio, nota si falta)
ARCH = [('routers.csv', 'Routers', True, ''), ('redes.csv', 'Redes', False, 'Si falta, se usan las redes que cada router ya tiene en Argos.'),
        ('planes.csv', 'Planes', True, ''), ('clientes.csv', 'Clientes', True, ''), ('servicios.csv', 'Servicios', True, ''),
        ('facturas.csv', 'Facturas', False, 'Si falta, no entra historial ni deuda.'), ('saldos.csv', 'Saldos', False, 'Si falta, el saldo es lo pendiente de sus facturas.'),
        ('pagos.csv', 'Pagos', False, 'Si falta, lo pagado sale de la columna «pagado» de facturas.'), ('promesas.csv', 'Promesas', False, 'Solo las vigentes.')]
SIN = ('', ('ne', 'menos', 'Sin subir'), '<button class="lnk">Subir</button>', '')
SIN_OB = ('', ('er', 'x', 'Falta · obligatorio'), '<button class="btn o sm"><i:subir:13>Subir</button>', '')
LISTO = lambda f, sub, dec='punto', extra='': (T('<b class="mono" style="font-size:12.5px"><<f>></b><span class="sub2"><<s>></span>', f=f, s=sub), ('ok', 'check', 'Listo'), '<button class="lnk">Cambiar</button>', dec, extra)
ESTADOS = {
    'vacio': {a: (SIN_OB if ob else SIN) for a, _q, ob, _n in ARCH},
    'mixto': {
        'routers.csv': LISTO('routers.xlsx', '6 filas · Excel, hoja «routers»'),
        'redes.csv': SIN,
        'planes.csv': (T('<b class="mono" style="font-size:12.5px">planes.csv</b><span class="sub2">19 filas · columna «iva» desconocida: se ignora</span>'), ('cy', 'info', 'Listo con aviso'), '<button class="lnk">Cambiar</button>', 'punto'),
        'clientes.csv': (T('<b class="mono" style="font-size:12.5px">clientes.csv</b><span class="sub2">Falta la columna <b>nombre</b> (trae «nombre_cliente», que no se conoce)</span>'), ('er', 'x', 'Faltan columnas'), '<button class="btn o sm"><i:subir:13>Subir otra vez</button>', 'punto'),
        'servicios.csv': (T('<b class="mono" style="font-size:12.5px">servicios.csv</b><span class="sub2">1,341 filas · 5 con problemas (no entran)</span>'), ('wa', 'alerta', 'Filas con problemas'), '<button class="lnk">Ver</button>', 'punto'),
        'facturas.csv': (T('<b class="mono" style="font-size:12.5px">facturas.csv</b><span class="sub2">9,812 filas · 14 montos ambiguos como «1,250»: ¿viene con coma decimal?</span>'), ('wa', 'alerta', 'Filas con problemas'), '<button class="lnk">Ver</button>', 'punto'),
        'saldos.csv': LISTO('saldos.csv', '1,204 filas'),
        'pagos.csv': (ocu(64, 'Subiendo · 64 % de 3.1 MB'), ('cy', 'refresh', 'Subiendo'), '<button class="lnk">Cancelar</button>', 'punto'),
        'promesas.csv': SIN,
    },
    'listo': {
        'routers.csv': LISTO('routers.xlsx', '6 filas · Excel, hoja «routers»'),
        'redes.csv': SIN,
        'planes.csv': (T('<b class="mono" style="font-size:12.5px">planes.csv</b><span class="sub2">19 filas · columna «iva» desconocida: se ignora</span>'), ('cy', 'info', 'Listo con aviso'), '<button class="lnk">Cambiar</button>', 'punto'),
        'clientes.csv': LISTO('clientes.csv', '1,341 filas'),
        'servicios.csv': (T('<b class="mono" style="font-size:12.5px">servicios.csv</b><span class="sub2">1,341 filas · 5 con problemas (no entran)</span>'), ('wa', 'alerta', 'Filas con problemas'), '<button class="lnk">Ver</button>', 'punto'),
        'facturas.csv': (T('<b class="mono" style="font-size:12.5px">facturas.csv</b><span class="sub2">9,812 filas · 2 montos ilegibles</span>'), ('wa', 'alerta', 'Filas con problemas'), '<button class="lnk">Ver</button>', 'coma'),
        'saldos.csv': LISTO('saldos.csv', '1,204 filas'),
        'pagos.csv': LISTO('pagos.csv', '8,904 filas'),
        'promesas.csv': SIN,
    },
}
CA = 'minmax(0,1fr) minmax(0,1.5fr) 160px 124px 132px'


def mseg(dec):
    if not dec:
        return '<span class="m2" style="font-size:12px">—</span>'
    return T('<span class="mseg"><span class="<<a>>">Punto</span><span class="<<b>>">Coma</span></span>', a='on' if dec == 'punto' else '', b='on' if dec == 'coma' else '')


def filas_arch(est):
    out = ''
    for a, q, ob, nota_ in ARCH:
        sub, chp, acc, dec = ESTADOS[est][a][:4]
        if not sub:
            sub = T('<span class="m2" style="font-size:12.5px"><<n>></span>', n=(nota_ or 'Arrastra el archivo o súbelo')) if not ob else '<span class="m2" style="font-size:12.5px">Arrastra el archivo o súbelo</span>'
        out += T('<div class="tr" style="grid-template-columns:<<c>>;padding:9px 18px"><div style="min-width:0"><b style="display:flex;gap:6px;align-items:center"><<q>> <span class="tag <<tc>>"><<tt>></span></b><span class="sub2 mono"><<a>></span></div><div style="min-width:0"><<s>></div><span><<e>></span><span><<d>></span><span style="text-align:right"><<x>></span></div>',
                 c=CA, q=q, tc='ob' if ob else 'op', tt='Obligatorio' if ob else 'Opcional', a=a, s=sub, e=chip(*chp), d=mseg(dec), x=acc)
    return out


tabla_arch = T('''<div style="display:flex;flex-direction:column">
 <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
  <b style="font-size:14px">Archivos</b><span class="m2" style="font-size:12.5px">4 obligatorios · CSV o Excel (.xlsx) <<px>></span>
  <span style="flex:1"></span>
  <span class="m2" style="font-size:12.5px">Decimales</span><span class="mseg"><span class="on">Punto · 1,250.50</span><span>Coma · 1.250,50</span></span>
 </div>
 <div class="drop" style="padding:10px 14px;margin-bottom:10px"><span class="ico ne" style="width:34px;height:34px"><i:subir:16></span><div style="flex:1;min-width:0;font-size:12.5px"><b style="display:block;font-size:13.5px">Suelta aquí los archivos, todos a la vez si quieres</b><span class="m2">Se reconocen por su nombre (clientes.csv, facturas.xlsx…). Cada uno hasta 50 MB; se guardan en el almacenamiento compartido.</span></div><<pc>><button class="btn o sm">Elegir archivos</button></div>
 <div class="lh" style="grid-template-columns:<<c>>;padding:8px 18px;border-radius:10px 10px 0 0"><span>Qué</span><span>Archivo subido</span><span>Estado</span><span>Decimales <<pd>></span><span></span></div>
 <div style="display:{{a.vacio.v}};flex-direction:column"><<f1>></div>
 <div style="display:{{a.mixto.v}};flex-direction:column"><<f2>></div>
 <div style="display:{{a.listo.v}};flex-direction:column"><<f3>></div>
 <div class="m2" style="font-size:12px;display:flex;gap:6px;align-items:center;padding:10px 4px 0"><i:info:13>El decimal de un archivo manda sobre el de todos (por ejemplo, solo facturas.csv con coma). Un monto que no se puede leer sin duda nunca entra como 0.</div>
</div>''', c=CA, px=ped('Excel .xlsx'), pd=ped('por archivo'), pc=ped('revisar al subir'), f1=filas_arch('vacio'), f2=filas_arch('mixto'), f3=filas_arch('listo'))

con_csv = T('''<div style="display:{{o.csv.v}};flex-direction:column;gap:16px">
 <div style="display:{{v.arriba.v}};grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:14px;align-items:start"><<s>><<p>></div>
 <<t>>
</div>''', s=sistema, p=plantillas, t=tabla_arch)

otros = T('<div style="display:{{o.otro.v}}"><<a>></div>', a=alerta('cy', 'info', 'Mikrowisp, SmartISP y WispHub siguen igual.', 'Su conexión es la del tablero aprobado <b>Pend1203ImportarConexion</b>; aquí solo cambia que hay una cuarta tarjeta.'))

PIE_CSV = T('''<div class="pf">
 <span class="m2" style="flex:1;font-size:12.5px;min-width:0;display:{{a.vacio.v}};align-items:center;gap:6px"><i:info:14>Sube al menos routers, planes, clientes y servicios.</span>
 <span style="flex:1;font-size:12.5px;min-width:0;display:{{a.mixto.v}};align-items:center;gap:6px;color:#B91C1C"><i:x:14>Falta la columna «nombre» en clientes.csv. Las filas con problemas no detienen: se ven en la vista previa.</span>
 <span class="m2" style="flex:1;font-size:12.5px;min-width:0;display:{{a.listo.v}};align-items:center;gap:6px">La vista previa corre la importación completa y la deshace al final: ves todo y no queda nada.</span>
 <button class="btn p" style="padding:11px 20px;display:{{a.listo.v}}"><i:ojo:15>Ver la vista previa</button>
 <button class="btn p" disabled style="padding:11px 20px;opacity:.45;cursor:not-allowed;display:{{vpNo}}"><i:ojo:15>Ver la vista previa</button>
</div>''')

cont_csv = T('''<section class="isla pan" style="flex:1;min-width:0">
 <<cab>>
 <div class="sc" style="flex:1;padding:14px 20px;display:flex;flex-direction:column;gap:14px">
  <div style="display:{{v.arriba.v}};flex-direction:column;gap:14px"><div class="gt">1 · Origen</div><<orig>>
  <div class="gt sx" style="padding-top:12px">2 · Conexión</div></div>
  <<csv>><<otros>>
 </div>
 <<pie>>
</section>''', cab=cab('Origen y conexión', 'Todavía no se guarda nada en ' + EMPRESA, '<span class="sel2"><i:edif:13>' + EMPRESA + '<i:ab:12></span>'), orig=orig4, csv=con_csv, otros=otros, pie=PIE_CSV)

LOG_C = ("const o = st.o || 'csv'; out.v.arriba.v = (st.v || 'arriba') === 'arriba' ? (o === 'csv' ? 'grid' : 'flex') : 'none'; out.o.otro = { v: o === 'csv' ? 'none' : 'flex' };"
         " out.vpNo = (st.a || 'mixto') === 'listo' ? 'none' : 'inline-flex';"
         " if (o !== 'csv') { ['vacio', 'mixto', 'listo'].forEach((k) => { out.a[k].v = 'none'; }); out.vpNo = 'none'; }")
tablero('Pend1210ImportarCsvConexion.dc.html', 'Importar CSV · 1 Origen con la cuarta tarjeta «Otro sistema · Excel o CSV» y 2 Conexión: sistema de origen (no duplicar), plantillas con LEEME, un archivo por cosa con su estado y el decimal por archivo (claro/oscuro)',
        imp_wizard(2, cont_csv, nota('Origen', 'o', [('mw', 'Mikrowisp'), ('si', 'SmartISP'), ('wh', 'WispHub'), ('csv', 'Excel o CSV')], 'left:124px;top:416px;bottom:auto;width:240px') +
                   nota('Archivos', 'a', [('vacio', 'Sin subir'), ('mixto', 'En sus estados'), ('listo', 'Listos')], 'left:124px;top:536px;bottom:auto;width:240px') +
                   nota('Mismo nombre', 'h', [('no', 'Primera vez'), ('si', 'Ya importado')], 'left:124px;top:660px;bottom:auto;width:240px') +
                   nota('Desplazar', 'v', [('arriba', 'Arriba'), ('abajo', 'Lista de archivos')], 'left:124px;top:752px;bottom:auto;width:240px')),
        tlogic({'o': (['mw', 'si', 'wh', 'csv'], 'csv'), 'a': (['vacio', 'mixto', 'listo'], 'mixto'), 'h': (['no', 'si'], 'no'), 'v': (['arriba', 'abajo'], 'arriba')}, None, LOG_C), css=CSS_CSV)

# =====================================================================================
# 3 · VISTA PREVIA: resumen por archivo y «Problemas de formato»
# =====================================================================================
RESC = [('Routers', 'servidor', 'routers.xlsx', '6', '6', '2 sin agregar a Argos: ver «Routers y claves»', ('wa', 'alerta', 'Revisar')),
        ('Redes', 'red', '—', '—', '—', 'No subiste redes.csv: se usan las de cada router en Argos', ('ne', 'menos', 'No aplica')),
        ('Planes', 'vel', 'planes.csv', '19', '19', '11 ya existían · columna «iva» ignorada', ('ok', 'check', 'Listo')),
        ('Clientes', 'personas', 'clientes.csv', '1,341', '1,339', '2 con problemas de formato · 14 grupos con el mismo DPI o NIT', ('wa', 'alerta', 'Revisar')),
        ('Servicios', 'wifi', 'servicios.csv', '1,341', '1,336', '5 con problemas de formato · 23 retirados', ('wa', 'alerta', 'Revisar')),
        ('Facturas', 'docs', 'facturas.csv', '9,812', '9,810', '2 montos ilegibles: no entran (nunca como 0)', ('wa', 'alerta', 'Revisar')),
        ('Saldos', 'saldo', 'saldos.csv', '1,204', '1,204', 'Cuadra · diferencia Q 0.00', ('ok', 'check', 'Listo')),
        ('Pagos', 'cob', 'pagos.csv', '8,904', '8,901', '3 con problemas de formato', ('wa', 'alerta', 'Revisar')),
        ('Promesas', 'cal', '—', '—', '—', 'No subiste promesas.csv', ('ne', 'menos', 'No aplica'))]
CRC = '36px minmax(0,110px) minmax(0,120px) 80px 80px minmax(0,1fr) 140px'
tab_resc = T('''<div style="display:{{t.res.v}};flex-direction:column;flex:1;min-height:0">
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px"><span></span><span>Qué</span><span>Archivo</span><span style="text-align:right">Filas</span><span style="text-align:right">Entran</span><span>Nota</span><span>Estado</span></div>
 <div class="sc" style="flex:1"><<r>></div>
</div>''', c=CRC, r=''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><span class="ico ne" style="width:30px;height:30px;border-radius:9px"><i:<<i>>:15></span><b><<n>></b><span class="mono m2" style="font-size:12px"><<f>></span><span class="num m2" style="text-align:right"><<a>></span><b class="num" style="text-align:right"><<b>></b><span class="m2" style="line-height:1.4"><<x>></span><span><<e>></span></div>',
                                    c=CRC, i=i, n=n, f=f, a=a, b=b, x=x, e=chip(*e)) for n, i, f, a, b, x, e in RESC))

# Problemas de formato: archivo, fila, columna, valor, por qué y qué pasa con la fila
NO_ENTRA = ('er', 'x', 'No entra')
SIN_DATO = ('wa', 'menos', 'Entra sin ese dato')
PROB = [('facturas.csv', '214', 'total', '1.250', 'Con coma decimal (como marcaste este archivo) puede ser mil doscientos cincuenta o uno con veinticinco. Escríbelo 1250,00 o 1,25.', NO_ENTRA),
        ('facturas.csv', '388', 'total', 'Q1 250', 'No es un monto que se pueda leer.', NO_ENTRA),
        ('pagos.csv', '41', 'monto', '1,50', 'Con punto decimal, una sola coma es ambigua: ¿uno cincuenta o ciento cincuenta? Escríbelo 1.50 o 150, o marca pagos.csv con coma.', NO_ENTRA),
        ('pagos.csv', '77', 'monto', '1.250,50', 'Con punto decimal no se lee. Escríbelo 1250.50 o marca pagos.csv con coma.', NO_ENTRA),
        ('pagos.csv', '903', 'fecha', '31/02/2025', 'Fecha que no existe. Usa 2025-02-28 o 28/02/2025.', NO_ENTRA),
        ('servicios.csv', '12', 'user_ppp', '', 'Obligatorio en un servicio PPPoE.', NO_ENTRA),
        ('servicios.csv', '450', 'mac', '00:1A:2B', 'MAC incompleta; es obligatoria en DHCP fija.', NO_ENTRA),
        ('servicios.csv', '611', 'fecha_instalacion', '15-03-24', 'Fecha ilegible. Usa 2024-03-15 o 15/03/2024.', SIN_DATO),
        ('clientes.csv', '90', 'email', 'ana@', 'Correo no válido.', SIN_DATO),
        ('clientes.csv', '322', 'coordenadas', '14.63 -90.50', 'Debe ser «lat,lng» con coma entre los dos.', SIN_DATO)]
CPF = 'minmax(0,110px) 70px minmax(0,120px) minmax(0,110px) minmax(0,1fr) 150px'
prob_rows = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>;align-items:start"><span class="mono" style="font-size:12px"><<a>></span><span class="num">Fila <<f>></span><span class="mono" style="font-size:12px"><<k>></span><span><<v>></span><span class="m2" style="line-height:1.4"><<p>></span><span><<e>></span></div>',
                      c=CPF, a=a, f=f, k=k, v=(T('<span class="val">«<<x>>»</span>', x=v) if v else '<span class="val vac">vacío</span>'), p=p, e=chip(*e)) for a, f, k, v, p, e in PROB)
tab_fmt = T('''<div style="display:{{t.fmt.v}};flex-direction:column;flex:1;min-height:0">
 <div style="padding:12px 18px 10px;display:flex;flex-direction:column;gap:10px">
  <<al>>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
   <span class="fc on">Todos · 23</span><span class="fc">No entran · 17</span><span class="fc">Entran sin el dato · 6</span>
   <span class="sel2" style="margin-left:6px"><i:csv:13>Todos los archivos<i:ab:12></span>
   <span style="flex:1"></span><button class="btn o sm"><i:desc:13>Descargar la lista (CSV)</button>
  </div>
 </div>
 <div class="lh" style="grid-template-columns:<<c>>;padding:9px 18px"><span>Archivo</span><span>Fila</span><span>Columna</span><span>Valor</span><span>Por qué</span><span>Qué pasa</span></div>
 <div class="sc" style="flex:1"><<r>><div class="m2 sx" style="padding:12px 18px;font-size:12.5px">… y 13 más en la lista descargable.</div></div>
</div>''', c=CPF, r=prob_rows, al=alerta('wa', 'alerta', '17 filas no entran y 6 entran sin un dato.', 'Nunca se adivina ni entra como 0: corrige el archivo y vuelve a subirlo, o importa sin ellas y súbelas después (no se duplica lo que ya entró).',
                                          '<button class="btn o sm" style="flex:0 0 auto"><i:subir:13>Subir archivo corregido</button>'))

tab_igual = T('<div style="display:{{igual}};flex:1;min-height:0;padding:16px 18px;flex-direction:column"><<a>></div>',
              a=alerta('cy', 'info', 'Igual que en el tablero aprobado.', 'Routers y claves PPPoE, Mismo DPI o NIT y Diferencias se ven como en <b>Pend1203ImportarRevisar</b>. Con CSV, las claves PPPoE salen de la columna <span class="mono">pass_ppp</span> o del router.'))

seg_c = T('''<div style="padding:12px 18px 0"><div class="segb" style="display:inline-flex">
 <button class="ts {{t.res.cls}}" onClick="{{t.res.ir}}">Resumen</button>
 <button class="ts {{t.fmt.cls}}" onClick="{{t.fmt.ir}}">Problemas de formato <span class="c rj">23</span></button>
 <button class="ts {{t.rt.cls}}" onClick="{{t.rt.ir}}">Routers y claves PPPoE <span class="c rj">2</span></button>
 <button class="ts {{t.dup.cls}}" onClick="{{t.dup.ir}}">Mismo DPI o NIT <span class="c">14</span></button>
 <button class="ts {{t.dif.cls}}" onClick="{{t.dif.ir}}">Diferencias <span class="c">9</span></button>
</div> <<p>></div>''', p=ped('problemas con columna y valor'))
pie_c = T('''<div class="pf">
 <span class="m2" style="flex:1;font-size:12.5px;min-width:0">Las 17 filas que no entran quedan en el reporte; importarlas después no duplica nada.</span>
 <button class="btn g"><i:izq:15>Atrás</button><button class="btn o"><i:desc:14>Descargar el reporte</button><button class="btn p" style="padding:11px 20px" onClick="{{m.conf.ir}}">Importar 1,336 servicios</button>
</div>''')
cont_c = T('''<section class="isla pan" style="flex:1;min-width:0">
 <<cab>><<seg>>
 <div style="flex:1;min-height:0;display:flex;flex-direction:column;margin-top:10px"><<a>><<b>><<c>></div>
 <<pie>>
</section>''', cab=cab('3 · Vista previa', 'En seco: se corrió todo y se deshizo. Archivos de «Gestión Pro» · nada se guardó.', '<button class="btn o sm"><i:refresh:13>Correr otra vez</button>'),
               seg=seg_c, a=tab_resc, b=tab_fmt, c=tab_igual, pie=pie_c)
V_C, L_C = velo('m', ['conf'])
m_conf_c = modal('m', 'conf', 'nf', 'subir', '¿Importar 1,336 servicios de «Gestión Pro» a Redes del Valle?',
                 res2([('Clientes', '1,339'), ('Facturas', '9,810 · 486 pendientes'), ('Filas que no entran', '17 · están en el reporte'), ('Sistema de origen', 'Gestión Pro (gestion_pro)'), ('Empresa', EMPRESA)]) +
                 '<div class="m2" style="line-height:1.5">Es todo o nada: si algo falla, no queda nada guardado. No avisa a clientes ni corta a nadie; importar otra vez con el mismo sistema no duplica.</div>',
                 '<button class="btn g">Volver</button><span style="flex:1"></span><button class="btn p"><i:subir:15>Importar 1,336 servicios</button>')
tablero('Pend1210ImportarCsvRevisar.dc.html', 'Importar CSV · 3 Vista previa: resumen por archivo y la pestaña nueva «Problemas de formato» (archivo, fila, columna, valor, por qué y qué pasa; nunca entra como 0) y confirmación nivel 1',
        imp_wizard(3, cont_c, V_C + m_conf_c + nota('Pestaña', 't', [('res', 'Resumen'), ('fmt', 'Problemas de formato'), ('rt', 'Routers')], 'left:124px;top:416px;bottom:auto;width:240px').replace('</div></div>', T('<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.conf.ir}}">Confirmar (nivel 1)</button></div></div>'), 1)),
        tlogic({'t': (['res', 'fmt', 'rt', 'dup', 'dif'], 'fmt'), 'm': (['no', 'conf'], 'no')}, None, L_C + " const t = st.t || 'fmt'; out.igual = (t === 'rt' || t === 'dup' || t === 'dif') ? 'flex' : 'none';"),
        css=CSS_CSV)

# =====================================================================================
# TELÉFONO
# =====================================================================================
MSUB_C = {'1': 'Paso 1 de 5 · Origen', '2': 'Paso 2 de 5 · Conexión', '3': 'Paso 3 de 5 · Vista previa', '4': 'Paso 4 de 5 · Importando'}
mc1 = T('<div style="display:{{p.1.v}};flex-direction:column;gap:10px"><<o>><div class="m2" style="font-size:12.5px;padding:0 4px">Antes de importar, agrega tus routers a Argos: así cada clave PPPoE se toma del router.</div></div>',
        o=''.join(T('<div class="orig <<on>>"><span class="rd"></span><div style="min-width:0"><b><<n>></b><small><<d>></small><<p>></div></div>', on='on' if k == 'csv' else '', n=n, d=d, p=(ped('origen csv') if k == 'csv' else '')) for k, i, n, d in ORIGENES4))
M_ARCH = [('Routers', 'routers.xlsx · 6 filas', ('ok', 'check', 'Listo'), True), ('Planes', 'planes.csv · 19 filas · «iva» se ignora', ('cy', 'info', 'Con aviso'), True),
          ('Clientes', 'Falta la columna «nombre»', ('er', 'x', 'Faltan columnas'), True), ('Servicios', '1,341 filas · 5 con problemas', ('wa', 'alerta', 'Con problemas'), True),
          ('Facturas', '9,812 filas · decimal: coma', ('wa', 'alerta', 'Con problemas'), False), ('Saldos', '1,204 filas', ('ok', 'check', 'Listo'), False),
          ('Pagos', 'Subiendo · 64 %', ('cy', 'refresh', 'Subiendo'), False), ('Redes', 'Se usan las de Argos', ('ne', 'menos', 'Sin subir'), False), ('Promesas', 'Solo las vigentes', ('ne', 'menos', 'Sin subir'), False)]
mc2 = T('''<div style="display:{{p.2.v}};flex-direction:column;gap:12px">
 <div><div class="lb">De qué sistema salen<span class=req>*</span></div><div class="in sel">Otro: Gestión Pro</div><div class="ay">Con el mismo nombre, importar otra vez no duplica. ¿Salen de un Mikrowisp ya importado? Elige «Mikrowisp».</div></div>
 <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn o sm"><i:zip:13>Plantillas (.zip)</button><<pp>></div>
 <div style="display:flex;align-items:center;gap:8px"><b style="font-size:13.5px;flex:1">Decimales</b><span class="mseg"><span class="on">Punto</span><span>Coma</span></span></div>
 <div class="mcd"><<r>></div>
</div>''', pp=ped('plantillas'), r=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><div style="flex:1;min-width:0;display:flex;gap:6px;align-items:center"><b style="font-size:14px"><<n>></b><span class="tag <<tc>>" style="flex:0 0 auto"><<tt>></span></div><<e>></div><span class="m2" style="font-size:12.5px"><<s>></span></div>',
                                                          n=n, tc='ob' if ob else 'op', tt='Obligatorio' if ob else 'Opcional', e=chip(*e), s=s_) for n, s_, e, ob in M_ARCH))
mc3 = T('''<div style="display:{{p.3.v}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex"><button class="ts" style="flex:1;justify-content:center">Resumen</button><button class="ts on" style="flex:1;justify-content:center">Formato <span class="c rj">23</span></button><button class="ts" style="flex:1;justify-content:center">Más</button></div>
 <<al>>
 <div class="mcd"><<r>></div>
</div>''', al=alerta('wa', 'alerta', '17 filas no entran.', 'Nunca entran como 0. Corrige y vuelve a subir.'),
        r=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><span class="mono" style="font-size:12px;flex:1"><<a>> · fila <<f>></span><<e>></div><span style="font-size:13px"><span class="mono" style="font-size:12px"><<k>></span> <<v>></span><span class="m2" style="font-size:12.5px;line-height:1.4"><<p>></span></div>',
                    a=a, f=f, k=k, v=(T('<span class="val">«<<x>>»</span>', x=v) if v else '<span class="val vac">vacío</span>'), p=p, e=chip(*e)) for a, f, k, v, p, e in PROB[:5]))
mc4 = T('<div style="display:{{p.4.v}};flex-direction:column;gap:6px"><div class="mcd" style="padding:6px"><<f>></div><<a>></div>', f=fases.replace('1,318', '1,336').replace('9,640', '9,810').replace('8,904', '8,901'), a=alerta('ok', 'escudo', 'Todo o nada.', 'Si falla, no queda nada a medias.'))
mtop_c = T('<div style="flex:0 0 auto"><<t>><div style="padding:0 14px 10px"><div class="prog5"><i class="{{pr.1}}"></i><i class="{{pr.2}}"></i><i class="{{pr.3}}"></i><i class="{{pr.4}}"></i><i class="{{pr.5}}"></i></div></div></div>', t=mtop('Importar datos', '{{msub}}', LUNA))
macc_c = T('''<div class="cacc" style="display:{{p.1.v}}"><button class="btn p">Seguir<i:der:15></button></div>
<div class="cacc" style="display:{{p.2.v}}"><button class="btn o"><i:subir:15>Subir</button><button class="btn p dis" disabled title="Falta la columna «nombre» en clientes"><i:ojo:15>Vista previa</button></div>
<div class="cacc" style="display:{{p.3.v}}"><button class="btn o" aria-label="Atrás"><i:izq:15></button><button class="btn p">Importar 1,336</button></div>''')
isla_c = T('<div style="display:{{p.4.v}}"><<i>></div>', i=idn('<span>Gestión Pro · <b class="num">412 de 1,336</b></span><div class="barr" style="width:70px"><i style="width:31%"></i></div><span class="bt o">Ver</span>', 'bottom:74px', 'm'))
LOG_MC = ("const p = Number(st.p || 2); out.msub = " + JS(MSUB_C) + "[String(p)]; out.pr = {};"
          " [1,2,3,4,5].forEach((k) => { out.pr[k] = k < p ? 'ok' : (k === p ? 'on' : ''); });")
tablero('Pend1210ImportarCsvMovil.dc.html', 'Importar CSV · teléfono: origen con 4 opciones, archivos con su estado, problemas de formato y el avance en la isla (estado {"p":"1".."4"})',
        mfr(mtop_c, mc1 + mc2 + mc3 + mc4, macc_c, 'mas', isla_c), tlogic({'p': (['1', '2', '3', '4'], '2')}, None, LOG_MC), css=CSS_CSV, movil=True)


# =====================================================================================
# canvas.json: página «Pendientes de aprobación · 10 dic»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    if not any(p_.get('id') == 'pendientes_1210' for p_ in d['pages']):
        d['pages'].append({'id': 'pendientes_1210', 'name': 'Pendientes de aprobación · 10 dic'})
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'pendientes_1210', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    for fn, titulo, m in BOARDS:
        if m:
            d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'pendientes_1210', 'title': titulo, 'w': 390, 'x': 1360, 'y': 0}
            if fn not in d['order']:
                d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
