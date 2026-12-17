# Adjuntar comprobante al cobrar · PROPUESTA (16 dic 2026). Respuestas del PM del 16 dic ya aplicadas:
#   1. «opcional»: el adjunto siempre es opcional (sin ajuste por empresa para exigirlo).
#   2. «en el pago, pero es cuando el pago es vía transferencias u depósitos, se puede agregar también después de haber hecho
#      el pago»: vive solo en el pago (no en Comprobantes del portal), solo con transferencia y depósito o boleta (con efectivo
#      o tarjeta no aparece) y se puede agregar después desde el pago, con auditoría.
#   3. «sí, la remesa también»: el campo también sale con Remesa (y con Agente bancario, que es un depósito).
# Sistema visual de auditoria-2026-11-30.md y la distribución del Cobrar aprobado (NuevoCobro, NuevoCobroMovil: lista de
# facturas a la izquierda, el cobro a la derecha; en el teléfono, el cobro a pantalla completa con la acción fija abajo).
#
#   AdjCobro          Cobrar (/cobro) con Transferencia o Depósito: campo «Comprobante (foto o PDF)» debajo del número
#                     de boleta o referencia: arrastrar o elegir, miniatura, Ver y Quitar, subiendo con avance, errores
#                     (tipo no permitido, más de 5 MB, se cortó la subida con «Reintentar») y cobro listo con el adjunto.
#                     Con Efectivo o Tarjeta el campo no aparece.
#   AdjCobroMovil     lo mismo en el teléfono, con «Tomar foto» (cámara) y «Elegir archivo».
#   AdjPago           Facturación › Pagos con la vista rápida del pago: ver y descargar el comprobante (permiso), visor,
#                     agregar después (nivel 1, auditado), subiendo, error con «Reintentar», agregado (isla), reemplazar
#                     con motivo (pregunta abierta), pago anulado (el archivo se queda) y sin permiso.
#   AdjPagoMovil      el detalle del pago en el teléfono, con los mismos estados.
#
# Estados (render.js): {"tema":"osc"}, {"notas":"no"} oculta anotaciones y preguntas; AdjCobro {"met":"deposito|transferencia
# |efectivo|tarjeta"}, {"tp":"boleta|agente|remesa"}, {"a":"vacio|arrastrar|subiendo|listo|pdf|err_tipo|err_tamano|err_red|cobrado"};
# AdjCobroMovil {"p":"vacio|subiendo|listo|err_tamano|err_red|cobrado|efectivo"}; AdjPago {"v":"con|visor|sin|agregar|subiendo
# |error|hecho|reemplazar|anulado|sinpermiso"}; AdjPagoMovil {"p":"con|visor|sin|agregar|subiendo|error|anulado|sinpermiso"}.
# Uso: python3 adjunto_cobro.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 adjunto_cobro.py
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de conta_b5b10.py (que a su vez trae lo de pendientes_1203.py) hasta antes de sus tableros
_TMP = tempfile.mkdtemp(prefix='adjcob-')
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

ic['clip'] = '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>'
ic['camara'] = '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>'
ic['bajar'] = '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>'
ic['subir2'] = '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 21h14"/>'
ic['ext'] = '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'

CSS_A = CSS_B + '''
.dz{display:flex;align-items:center;gap:12px;border:1.5px dashed #A5B4FC;background:#F5F7FF;border-radius:14px;padding:12px 14px;font-size:13px;color:#334155;cursor:pointer}
.dz b{color:#3730A3}.dz u{color:#4338CA;font-weight:600}
.dz.on{border-style:solid;border-color:#4F46E5;background:#EEF2FF;box-shadow:0 0 0 4px rgba(79,70,229,.14)}
.dz.err{border-color:#EF4444;background:#FEF2F2}
.osc .dz{background:rgba(129,140,248,.08);border-color:#4F5BA8;color:#CBD5E1}.osc .dz b{color:#C7D2FE}.osc .dz u{color:#A5B4FC}
.osc .dz.on{background:rgba(129,140,248,.18);border-color:#818CF8}.osc .dz.err{background:rgba(239,68,68,.1);border-color:#F87171}
.fr{display:flex;align-items:center;gap:12px;border:1px solid #E2E8F0;border-radius:14px;padding:10px 12px;background:#fff;font-size:13px;min-width:0}
.fr.err{border-color:#FCA5A5;background:#FEF2F2}
.osc .fr{background:#0F1524;border-color:#2A3550}.osc .fr.err{background:rgba(239,68,68,.08);border-color:#7F1D1D}
.th{width:52px;height:52px;flex:0 0 auto;border-radius:10px;border:1px solid #E2E8F0;position:relative;overflow:hidden;background:linear-gradient(160deg,#F8FAFC,#E2E8F0)}
.th:before{content:"";position:absolute;left:8px;right:8px;top:9px;height:4px;border-radius:2px;background:#94A3B8;box-shadow:0 8px 0 #CBD5E1,0 16px 0 #CBD5E1,0 24px 0 #CBD5E1}
.th:after{content:"";position:absolute;right:6px;bottom:6px;width:16px;height:16px;border-radius:999px;border:2px solid #6366F1;opacity:.7}
.th.gr{width:100%;height:150px;border-radius:12px}
.th.gr:before{left:22px;right:22px;top:22px;height:7px;box-shadow:0 16px 0 #CBD5E1,0 32px 0 #CBD5E1,0 48px 0 #CBD5E1,0 64px 0 #CBD5E1}
.th.gr:after{right:22px;bottom:18px;width:40px;height:40px;border-width:3px}
.th.xl{width:100%;height:100%;border-radius:12px}
.th.xl:before{left:60px;right:60px;top:60px;height:12px;box-shadow:0 30px 0 #CBD5E1,0 60px 0 #CBD5E1,0 90px 0 #CBD5E1,0 120px 0 #CBD5E1,0 150px 0 #CBD5E1}
.th.xl:after{right:70px;bottom:60px;width:90px;height:90px;border-width:5px}
.th.pdf{background:#FEF2F2;border-color:#FECACA;display:flex;align-items:center;justify-content:center;color:#B91C1C}
.th.pdf:before,.th.pdf:after{display:none}
.th.sk:before,.th.sk:after{display:none}
.osc .th{border-color:#2A3550;background:linear-gradient(160deg,#1A2235,#121828)}.osc .th:before{background:#475569;box-shadow:0 8px 0 #334155,0 16px 0 #334155,0 24px 0 #334155}
.osc .th.gr:before{box-shadow:0 16px 0 #334155,0 32px 0 #334155,0 48px 0 #334155,0 64px 0 #334155}
.osc .th.xl:before{box-shadow:0 30px 0 #334155,0 60px 0 #334155,0 90px 0 #334155,0 120px 0 #334155,0 150px 0 #334155}
.osc .th.pdf{background:rgba(239,68,68,.12);border-color:#7F1D1D;color:#FCA5A5}
.pb{height:6px;border-radius:99px;background:#E2E8F0;overflow:hidden;margin-top:6px}.pb i{display:block;height:100%;background:#4F46E5;border-radius:99px}
.osc .pb{background:#222B40}.osc .pb i{background:#818CF8}
.lbx{display:flex;align-items:baseline;gap:8px}.lbx .lb{flex:1;margin-bottom:0}.lbx small{font-size:12px;color:#64748B}.osc .lbx small{color:#94A3B8}
.met4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px;background:#F1F5F9;border-radius:14px}
.met4 .ts{flex-direction:column;gap:4px;padding:8px 4px;justify-content:center}
.osc .met4{background:#0F1424}
.acob{display:flex;align-items:baseline;gap:8px}.acob span{color:#64748B;font-size:13px}.acob b{margin-left:auto;font-size:34px;font-weight:800;letter-spacing:-.02em}
.btn.v.dis{opacity:.5;box-shadow:none}
.fx{display:grid;grid-template-columns:22px minmax(0,1fr) auto 100px;gap:12px;align-items:center;padding:11px 16px;border-top:1px solid #F1F5F9;font-size:13.5px}
.fx.on{background:#F5F7FF}.fx.gs{background:#F8FAFC;font-size:13px;grid-template-columns:minmax(0,1fr) auto}
.osc .fx{border-color:#1A2235}.osc .fx.on{background:rgba(129,140,248,.08)}.osc .fx.gs{background:#0F1524}
.vr{position:absolute;right:30px;top:206px;bottom:30px;width:430px;z-index:5;border-radius:22px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 48px -16px rgba(16,24,40,.32)}
.secc{border:1px solid #E7EAEE;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.osc .secc{border-color:#222A40}
.secc .tt{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.listo2{position:absolute;inset:0;background:rgba(15,23,42,.42);z-index:8;display:flex;align-items:center;justify-content:center}
.visor{position:absolute;inset:0;z-index:9;background:rgba(15,23,42,.72);display:flex;flex-direction:column;padding:22px 40px;gap:14px}
.visor .vt{display:flex;align-items:center;gap:12px;color:#F8FAFC}
.visor .vt .btn.o{background:#1E293B;color:#F8FAFC;border-color:#334155}
'''

EXTRA_A = "out.verNotas = st.notas === 'no' ? 'none' : 'block';"


def tab_a(fn, titulo, cuerpo, lg, movil=False):
    os.chdir(SALIDA)
    tablero(fn, titulo, cuerpo, lg, css=CSS_A, movil=movil)


def fr(th, nombre, meta, der='', cls='', extra=''):
    """Fila de un archivo elegido: miniatura, nombre, datos y acciones."""
    return T('<div class="fr <<c>>"><<th>><div style="flex:1;min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<m>></span><<x>></div><<d>></div>',
             c=cls, th=th, n=nombre, m=meta, d=der, x=extra)


TH_IMG = '<span class="th" aria-hidden="true"></span>'
TH_PDF = T('<span class="th pdf" aria-hidden="true"><i:pdf:22></span>')
TH_SK = '<span class="th sk" aria-hidden="true"><span class="sk" style="position:absolute;inset:0;height:auto;border-radius:10px"></span></span>'
TH_ERR = T('<span class="th pdf" aria-hidden="true"><i:alerta:20></span>')
B_VER = T('<button class="btn g sm"><i:ojo:14>Ver</button>')
B_QUITAR = T('<button class="btn g sm" style="color:#B91C1C"><i:x:14>Quitar</button>')
B_REINT = T('<button class="btn o sm"><i:refresh:13>Reintentar</button>')
B_CANC = T('<button class="ib" aria-label="Cancelar la subida" title="Cancelar la subida"><i:x:16></button>')
ACEPTA = 'JPG, PNG, WebP o PDF · hasta 5 MB'


def dz(cls, titulo, sub):
    return T('<div class="dz <<c>>" role="button" tabindex="0" aria-label="Adjuntar comprobante: arrastrar o elegir archivo"><span class="ico ne" style="width:38px;height:38px;border-radius:12px"><i:subir2:18></span><div style="min-width:0"><b><<t>></b><span class="sub2"><<s>></span></div></div>', c=cls, t=titulo, s=sub)


def erm(t):
    return T('<div class="erm"><i:alerta:13><<t>></div>', t=t)


# --- campo «Comprobante (foto o PDF)» con sus estados (grupo a)
CAMPO = T('''<div style="display:{{verCf}};flex-direction:column;gap:6px">
 <div class="lbx"><div class="lb">Comprobante (foto o PDF)</div><small>Opcional</small></div>
 <div style="display:{{a.vacio.v}};flex-direction:column;gap:4px"><<vac>><div class="ay">{{cfAy}}</div></div>
 <div style="display:{{a.arrastrar.v}};flex-direction:column"><<arr>></div>
 <div style="display:{{a.subiendo.v}};flex-direction:column;gap:4px"><<sub>></div>
 <div style="display:{{a.listo.v}};flex-direction:column;gap:4px"><<lis>></div>
 <div style="display:{{a.pdf.v}};flex-direction:column;gap:4px"><<pdf>></div>
 <div style="display:{{a.err_tipo.v}};flex-direction:column"><<et>></div>
 <div style="display:{{a.err_tamano.v}};flex-direction:column"><<es>></div>
 <div style="display:{{a.err_red.v}};flex-direction:column;gap:6px"><<er>></div>
 <div style="display:{{a.cobrado.v}};flex-direction:column"><<lis2>></div>
</div>''',
          vac=dz('', 'Arrastra aquí la foto o el PDF', 'o <u>elige un archivo</u> · ' + ACEPTA),
          arr=dz('on', 'Suelta el archivo para adjuntarlo', ACEPTA),
          sub=fr(TH_SK, '{{cfArch}}', 'Subiendo… <b class="num">1.1 de 1.8 MB · 62 %</b>', B_CANC, extra='<div class="pb" role="progressbar" aria-valuenow="62" aria-valuemin="0" aria-valuemax="100" aria-label="Avance de la subida"><i style="width:62%"></i></div>')
          + '<div class="ay">Espera a que termine o cancélalo para cobrar sin comprobante.</div>',
          lis=fr(TH_IMG, '{{cfArch}}', T('JPG · 1.8 MB · <span style="color:#15803D;font-weight:600"><i:check:12> Listo</span>'), B_VER + B_QUITAR) + '<div class="ay">Se guarda con el pago al cobrar.</div>',
          pdf=fr(TH_PDF, 'transferencia-bi-55120098.pdf', T('PDF · 1 página · 240 KB · <span style="color:#15803D;font-weight:600"><i:check:12> Listo</span>'), B_VER + B_QUITAR),
          et=dz('err', 'Arrastra aquí la foto o el PDF', 'o <u>elige otro archivo</u> · ' + ACEPTA) + erm('«boleta.heic» no es una foto JPG, PNG o WebP ni un PDF. Se revisa el contenido, no el nombre.'),
          es=dz('err', 'Arrastra aquí la foto o el PDF', 'o <u>elige otro archivo</u> · ' + ACEPTA) + erm('«estado-cuenta.pdf» pesa 7.4 MB y el máximo es 5 MB. Toma solo la página del depósito.'),
          er=fr(TH_ERR, '{{cfArch}}', '<span style="color:#B91C1C;font-weight:600">No se subió: se cortó la conexión.</span>', B_REINT + B_QUITAR, 'err')
          + '<div class="ay">Puedes cobrar sin él y agregarlo después desde el pago.</div>',
          lis2=fr(TH_IMG, '{{cfArch}}', 'JPG · 1.8 MB'))

# --- lado izquierdo del Cobrar aprobado (NuevoCobro): buscar, cliente y facturas
FACS = [('g', 'S-000412 · Casa · 50 Mbps', ('er', 'x', 'Suspendido')),
        (True, 'Octubre 2026', 'A-1882 · venció 5 oct', ('er', 'alerta', 'Vencida'), 'Q 200.00'),
        (True, 'Noviembre 2026', 'A-1940 · venció 5 nov', ('er', 'alerta', 'Vencida'), 'Q 200.00'),
        (False, 'Diciembre 2026', 'A-2004 · vence 5 dic', ('ne', 'reloj', 'Por vencer'), 'Q 200.00'),
        ('g', 'S-000977 · Cámaras · 20 Mbps', ('er', 'x', 'Suspendido')),
        (False, 'Noviembre 2026', 'A-1941 · venció 5 nov', ('er', 'alerta', 'Vencida'), 'Q 200.00')]


def fila_fac(f):
    if f[0] == 'g':
        return T('<div class="fx gs"><b style="display:flex;align-items:center;gap:8px"><i:wifi:15:#6366F1><<t>></b><<c>></div>', t=f[1], c=chip(*f[2]))
    return T('<div class="fx <<on>>"><<ck>><div style="min-width:0"><b style="display:block"><<t>></b><span class="sub2"><<s>></span></div><<c>><b class="num" style="text-align:right"><<m>></b></div>',
             on='on' if f[0] else '', ck=ck(f[0]), t=f[1], s=f[2], c=chip(*f[3]), m=f[4])


IZQ = T('''<section style="flex:1;min-width:0;display:flex;flex-direction:column;gap:12px;min-height:0">
 <div class="isla" style="border-radius:20px;padding:10px;display:flex;align-items:center;gap:10px;flex:0 0 auto">
  <div class="busca" style="flex:1;height:44px"><i:bus:17>Buscar cliente: nombre, teléfono, S-… o IP</div><<cj>><button class="btn o sm"><i:hist:14>Recientes</button></div>
 <div class="isla" style="border-radius:20px;padding:12px 16px;display:flex;align-items:center;gap:12px;flex:0 0 auto">
  <span class="ico cy" style="width:44px;height:44px;border-radius:14px;font-weight:700">JL</span>
  <div style="min-width:0"><b style="font-size:16px">José López</b><span class="sub2">CLI-00412 · 5555-8890</span></div>
  <div style="margin-left:auto;text-align:right"><span class="sub2">Debe</span><b class="num" style="color:#B91C1C;font-size:18px">Q 600.00</b></div>
  <button class="ib" aria-label="Otro cliente"><i:cerrar:16></button></div>
 <div class="isla pan" style="flex:1;min-height:0">
  <div class="ph2"><b style="font-size:15px">¿Qué paga?</b><span class="m2" style="flex:1">marca las facturas</span><button class="btn o sm">Todas las vencidas</button></div>
  <div class="sc" style="flex:1"><<f>></div></div>
</section>''', cj=chip('ok', 'caja', 'Caja 1'), f=''.join(fila_fac(f) for f in FACS))

# --- lado derecho: el cobro
MET = [('efectivo', 'cob', 'Efectivo'), ('tarjeta', 'tarjeta', 'Tarjeta'), ('transferencia', 'rayo', 'Transferencia'), ('deposito', 'banco', 'Depósito')]
SEG_MET = '<div class="met4">' + ''.join(T('<button class="ts {{met.<<k>>.cls}}" onClick="{{met.<<k>>.ir}}"><i:<<i>>:17><<n>></button>', k=k, i=i, n=n) for k, i, n in MET) + '</div>'
B_EFE = T('''<div style="display:{{met.efectivo.v}};flex-direction:column;gap:8px">
 <div class="in" style="border:2px solid #4F46E5;box-shadow:0 0 0 4px rgba(79,70,229,.12);padding:12px 14px"><span style="font-weight:600;color:#4338CA">Recibido</span><b class="num" style="margin-left:auto;font-size:26px">Q 500.00</b></div>
 <div style="text-align:right;font-weight:600;color:#15803D;font-size:14px">Cambio a entregar: Q 100.00</div>
 <div class="pn" style="flex-direction:row;gap:8px;align-items:center"><i:info:15><span style="font-size:12.5px">Con efectivo no se adjunta comprobante: el campo solo aparece con Transferencia y Depósito.</span></div>
</div>''')
B_TAR = T('''<div style="display:{{met.tarjeta.v}};flex-direction:column;gap:10px">
 <div class="g2"><<a>><<b>></div><<c>>
 <div class="pn" style="flex-direction:row;gap:8px;align-items:center"><i:info:15><span style="font-size:12.5px">Con tarjeta no se adjunta comprobante (respuesta del PM).</span></div>
</div>''', a=campo2('Autorización', '~del voucher', True), b=campo2('Últimos 4 dígitos', '~opcional'), c=campo2('Terminal (POS)', 'BAC · Caja 1'))
B_TRA = T('''<div style="display:{{met.transferencia.v}};flex-direction:column;gap:10px">
 <div><div class="lb">Tipo<span class="req">*</span></div><div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Mismo banco</button><button class="ts" style="flex:1;justify-content:center">ACH · otro banco</button></div></div>
 <<cta>><div class="ay" style="margin-top:-6px">Banco de origen: Banrural (el mismo de la cuenta)</div>
 <div class="g2"><<ref>><<fe>></div>
</div>''', cta=campo2('Cuenta que recibió', 'Banrural · Monetaria ···4567', True, ico='banco'), ref=campo2('Número de referencia', '55120098', True), fe=campo2('Fecha', '16/12/2026', True, ico='cal'))
B_DEP = T('''<div style="display:{{met.deposito.v}};flex-direction:column;gap:10px">
 <div><div class="lb">Tipo<span class="req">*</span></div><div class="segb" style="display:flex"><button class="ts {{tp.boleta.cls}}" style="flex:1;justify-content:center" onClick="{{tp.boleta.ir}}">Boleta</button><button class="ts {{tp.agente.cls}}" style="flex:1;justify-content:center" onClick="{{tp.agente.ir}}">Agente bancario</button><button class="ts {{tp.remesa.cls}}" style="flex:1;justify-content:center" onClick="{{tp.remesa.ir}}">Remesa</button></div></div>
 <div><div class="lb">{{ctaLbl}}<span class="req">*</span></div><div class="in"><i:banco:16:#94A3B8>Banrural · Monetaria ···4567</div></div>
 <div class="g2"><div><div class="lb">{{refLbl}}<span class="req">*</span></div><div class="in">{{refVal}}</div></div><<fe>></div>
</div>''', fe=campo2('Fecha del depósito', '16/12/2026', True, ico='cal'))

DER = T('''<aside class="isla pan" style="width:452px;flex:0 0 auto;padding:16px 18px 18px;gap:12px">
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Pago completo</button><button class="ts" style="flex:1;justify-content:center">Abono</button></div>
 <div class="acob"><span>A cobrar</span><b class="num">Q 400.00</b></div>
 <<seg>>
 <div class="sc" style="flex:1;display:flex;flex-direction:column;gap:12px;min-height:0;padding-right:2px"><<efe>><<tar>><<tra>><<dep>><<campo>></div>
 <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-top:1px solid #F1F5F9;padding-top:12px"><span class="b cy"><i:imp:13>Recibo POS</span><span class="b cy"><i:mail:13>WhatsApp</span><span style="flex:1"></span><button class="lnk"><i:mano:13> Promesa en vez de pago</button></div>
 <button class="btn v {{cobCls}}" style="justify-content:center;padding:14px;font-size:16px"><i:cob:18>{{cobTxt}}</button>
 <div class="ay" style="text-align:center;margin-top:-6px;display:{{cobAyV}}">{{cobAy}}</div>
</aside>''', seg=SEG_MET, efe=B_EFE, tar=B_TAR, tra=B_TRA, dep=B_DEP, campo=CAMPO)

LISTO = T('''<div class="listo2" style="display:{{a.cobrado.v}}"><div class="isla" style="width:420px;border-radius:26px;padding:28px;display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center">
 <span class="ico ok" style="width:72px;height:72px;border-radius:999px"><i:check:34></span>
 <b style="font-size:21px">¡Cobro listo!</b><div class="m2" style="font-size:14px">Recibo <span class="mono">R-009581</span> · Q 400.00 · {{metTxt}}</div>
 <div class="pn" style="flex-direction:row;gap:10px;align-items:center;width:100%;text-align:left"><i:clip:16><span style="font-size:13px">Comprobante adjunto: <b>{{cfArch}}</b>. Se ve en el pago.</span></div>
 <div style="display:flex;gap:8px;width:100%"><button class="btn o" style="flex:1;justify-content:center"><i:imp:15>Reimprimir</button><button class="btn o" style="flex:1;justify-content:center"><i:mail:15>WhatsApp</button></div>
 <button class="btn p" style="width:100%;justify-content:center;padding:12px">Siguiente cliente</button></div></div>''')

NOTA_COB = notas(pila([('Método', 'met', [('deposito', 'Depósito'), ('transferencia', 'Transferencia'), ('efectivo', 'Efectivo'), ('tarjeta', 'Tarjeta')]),
                       ('Tipo de depósito', 'tp', [('boleta', 'Boleta'), ('agente', 'Agente'), ('remesa', 'Remesa')]),
                       ('Comprobante', 'a', [('vacio', 'Sin archivo'), ('arrastrar', 'Arrastrando'), ('subiendo', 'Subiendo'), ('listo', 'Foto lista'), ('pdf', 'PDF listo'),
                                             ('err_tipo', 'Tipo no permitido'), ('err_tamano', 'Más de 5 MB'), ('err_red', 'Se cortó'), ('cobrado', 'Cobro listo')])], 300).replace('right:28px', 'right:478px')
                 + T('<div class="npm" style="left:130px;bottom:28px;width:345px"><b><i:check:14> Respuestas del PM (16 dic)</b><div>«opcional» · «en el pago, pero es cuando el pago es vía transferencias u depósitos, se puede agregar también después de haber hecho el pago» · «sí, la remesa también».</div><span class="rec"><i:check:13> El campo es opcional y sale con Transferencia, Depósito (boleta y agente) y Remesa; con Efectivo o Tarjeta no aparece.</span></div>'))

LOG_COB = (EXTRA_A + " const met = st.met || 'deposito'; const tp = st.tp || 'boleta'; const a = st.a || 'listo';"
           " out.verCf = (met === 'deposito' || met === 'transferencia') ? 'flex' : 'none';"
           " out.ctaLbl = tp === 'remesa' ? 'Cuenta donde entró' : 'Cuenta donde depositó';"
           " out.refLbl = {boleta: 'Número de boleta', agente: 'Número de la operación', remesa: 'Código de la remesa'}[tp];"
           " out.refVal = {boleta: '88213490', agente: 'AG-4471209', remesa: 'RM 7734-0021'}[tp];"
           " out.cfAy = met === 'transferencia' ? 'La captura de la transferencia o el PDF que mandó el cliente.' : ({boleta: 'La foto de la boleta sellada por el banco.', agente: 'La foto del comprobante del agente.', remesa: 'El recibo o la captura de la remesadora.'}[tp]);"
           " out.cfArch = met === 'transferencia' ? 'captura-transferencia-55120098.jpg' : ({boleta: 'boleta-88213490.jpg', agente: 'agente-AG-4471209.jpg', remesa: 'remesa-7734-0021.jpg'}[tp]);"
           " out.metTxt = met === 'transferencia' ? 'Transferencia' : ({boleta: 'Depósito · boleta', agente: 'Depósito · agente', remesa: 'Remesa'}[tp]);"
           " const sube = out.verCf === 'flex' && a === 'subiendo';"
           " out.cobCls = sube ? 'dis' : ''; out.cobTxt = sube ? 'Subiendo el comprobante… 62 %' : 'Cobrar Q 400.00';"
           " out.cobAyV = (out.verCf === 'flex' && a === 'err_red') ? 'block' : 'none'; out.cobAy = 'Si cobras ahora, el pago queda sin comprobante.';")
tab_a('AdjCobro.dc.html', 'Cobrar con comprobante adjunto: con Transferencia o Depósito (boleta, agente o remesa), campo opcional «Comprobante (foto o PDF)» con arrastrar o elegir, miniatura, Ver, Quitar, subiendo con su avance, tipo no permitido, más de 5 MB, se cortó con «Reintentar» y cobro listo; con Efectivo o Tarjeta no aparece',
      shell2('dia', ['Día a día', 'Cobrar'], '<div style="display:flex;gap:14px;flex:1;min-height:0">' + IZQ + DER + '</div>', LISTO + NOTA_COB),
      tlogic({'met': ([m[0] for m in MET], 'deposito'), 'tp': (['boleta', 'agente', 'remesa'], 'boleta'),
              'a': (['vacio', 'arrastrar', 'subiendo', 'listo', 'pdf', 'err_tipo', 'err_tamano', 'err_red', 'cobrado'], 'listo')}, None, LOG_COB))

# =====================================================================================
# Teléfono: el cobro a pantalla completa con «Tomar foto»
# =====================================================================================
M_VAC = T('''<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn o" style="justify-content:center;height:48px;border-color:#A5B4FC;color:#3730A3"><i:camara:17>Tomar foto</button><button class="btn o" style="justify-content:center;height:48px"><i:subir2:17>Elegir archivo</button></div>
<div class="ay">La foto de la boleta sellada · <<a>></div>''', a=ACEPTA)
M_CAMPO = T('''<div style="display:{{mCf}};flex-direction:column;gap:6px">
 <div class="lbx"><div class="lb">Comprobante (foto o PDF)</div><small>Opcional</small></div>
 <div style="display:{{p.vacio.v}};flex-direction:column;gap:4px"><<vac>></div>
 <div style="display:{{p.subiendo.v}};flex-direction:column;gap:4px"><<sub>></div>
 <div style="display:{{p.listo.v}};flex-direction:column;gap:4px"><<lis>></div>
 <div style="display:{{p.err_tamano.v}};flex-direction:column;gap:6px"><<es>></div>
 <div style="display:{{p.err_red.v}};flex-direction:column;gap:6px"><<er>></div>
</div>''', vac=M_VAC,
             sub=fr(TH_SK, 'Foto de la cámara', 'Subiendo… <b class="num">62 %</b>', B_CANC, extra='<div class="pb" role="progressbar" aria-valuenow="62" aria-label="Avance de la subida"><i style="width:62%"></i></div>'),
             lis=fr(TH_IMG, 'Foto de la cámara', T('JPG · 1.4 MB · <span style="color:#15803D;font-weight:600"><i:check:12> Lista</span>'), T('<button class="ib" aria-label="Quitar" title="Quitar" style="color:#B91C1C"><i:x:17></button>'))
             + T('<div style="display:flex;gap:14px"><button class="lnk"><i:ojo:13> Ver</button><button class="lnk"><i:camara:13> Tomar otra</button></div>'),
             es=M_VAC + erm('El PDF pesa 7.4 MB y el máximo es 5 MB. Toma una foto de la boleta.'),
             er=fr(TH_ERR, 'Foto de la cámara', '<span style="color:#B91C1C;font-weight:600">No se subió: sin señal.</span>', '', 'err')
             + T('<div style="display:flex;gap:8px"><<r>><<q>></div><div class="ay">Puedes cobrar sin ella y agregarla después desde el pago.</div>', r=B_REINT, q=B_QUITAR))
M_COB = T('''<div style="display:flex;flex-direction:column;gap:12px;padding-bottom:140px">
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Pago completo</button><button class="ts" style="flex:1;justify-content:center">Abono</button></div>
 <div class="acob"><span>A cobrar</span><b class="num" style="font-size:30px">Q 400.00</b></div>
 <div class="met4"><button class="ts {{mEf}}"><i:cob:17>Efectivo</button><button class="ts"><i:tarjeta:17>Tarjeta</button><button class="ts"><i:rayo:17>Transfer.</button><button class="ts {{mDe}}"><i:banco:17>Depósito</button></div>
 <div style="display:{{mDep}};flex-direction:column;gap:12px">
  <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Boleta</button><button class="ts" style="flex:1;justify-content:center">Agente</button><button class="ts" style="flex:1;justify-content:center">Remesa</button></div>
  <<cta>><div class="g2"><<bol>><<fe>></div>
 </div>
 <div style="display:{{p.efectivo.v}};flex-direction:column;gap:8px"><div class="in" style="border:2px solid #4F46E5;padding:12px 14px"><span style="font-weight:600;color:#4338CA">Recibido</span><b class="num" style="margin-left:auto;font-size:24px">Q 500.00</b></div><div style="text-align:right;font-weight:600;color:#15803D">Cambio: Q 100.00</div>
  <div class="pn" style="flex-direction:row;gap:8px;align-items:center"><i:info:15><span style="font-size:12.5px">Con efectivo no hay campo de comprobante.</span></div></div>
 <<campo>>
</div>''', cta=campo2('Cuenta donde depositó', 'Banrural ···4567', True, ico='banco'), bol=campo2('Número de boleta', '88213490', True), fe=campo2('Fecha', '16/12/2026', True), campo=M_CAMPO)
M_LISTO = T('''<div class="listo2" style="display:{{p.cobrado.v}};z-index:12;padding:16px"><div class="isla" style="width:100%;border-radius:24px;padding:24px 20px;display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center">
 <span class="ico ok" style="width:64px;height:64px;border-radius:999px"><i:check:30></span><b style="font-size:20px">¡Cobro listo!</b><div class="m2">Recibo R-009581 · Q 400.00 · Depósito</div>
 <div class="pn" style="flex-direction:row;gap:8px;align-items:center;width:100%;text-align:left"><i:clip:15><span style="font-size:12.5px">Comprobante adjunto. Se ve en el pago.</span></div>
 <button class="btn p" style="width:100%;justify-content:center;height:48px">Siguiente cliente</button></div></div>''')
M_ACC = T('<div class="cacc"><button class="btn v {{mCobCls}}"><i:cob:16>{{mCobTxt}}</button></div>')
LOG_CM = (EXTRA_A + " const p = st.p || 'listo'; const ef = p === 'efectivo'; out.mCf = ef ? 'none' : 'flex'; out.mDep = ef ? 'none' : 'flex'; out.mEf = ef ? 'on' : ''; out.mDe = ef ? '' : 'on';"
          " out.mCobCls = p === 'subiendo' ? 'dis' : ''; out.mCobTxt = p === 'subiendo' ? 'Subiendo la foto… 62 %' : 'Cobrar Q 400.00';")
NOTA_CM = notas('')  # el teléfono no lleva caja de estados encima; se listan en el título
tab_a('AdjCobroMovil.dc.html', 'Cobrar con comprobante en el teléfono: «Tomar foto» con la cámara o «Elegir archivo», foto lista con Ver, Tomar otra y Quitar, subiendo, más de 5 MB, sin señal con «Reintentar», cobro listo y efectivo sin el campo (estado {"p":"vacio|subiendo|listo|err_tamano|err_red|cobrado|efectivo"})',
      mfr(cab_m('Cobrar a José López', '2 facturas · Caja 1'), M_COB, M_ACC, 'cob', M_LISTO),
      tlogic({'p': (['vacio', 'subiendo', 'listo', 'err_tamano', 'err_red', 'cobrado', 'efectivo'], 'listo')}, None, LOG_CM), movil=True)

# =====================================================================================
# Facturación › Pagos: vista rápida del pago con su comprobante
# =====================================================================================
PAGOS = [
    # (id, fecha, recibo, cliente, metodo, ref, monto, clip, estado)
    ('r81', '16 dic 10:12', 'R-009581', 'José López', ('cy', 'banco', 'Depósito · boleta'), '88213490', 'Q 400.00', True, ('ok', 'check', 'Registrado')),
    ('r79', '16 dic 09:48', 'R-009579', 'Ferretería El Clavo', ('ne', 'cob', 'Efectivo'), 'Caja 1', 'Q 350.00', False, ('ok', 'check', 'Registrado')),
    ('r77', '16 dic 09:20', 'R-009577', 'Marta Gómez', ('cy', 'rayo', 'Transferencia'), '55120098', 'Q 225.00', False, ('ok', 'check', 'Registrado')),
    ('r74', '15 dic 17:02', 'R-009574', 'Luis Tum', ('cy', 'banco', 'Remesa'), 'RM 7734-0021', 'Q 200.00', True, ('ok', 'check', 'Registrado')),
    ('r70', '15 dic 15:30', 'R-009570', 'Rosa Méndez', ('ne', 'tarjeta', 'Tarjeta'), 'Aut. 004512', 'Q 175.00', False, ('ok', 'check', 'Registrado')),
    ('r66', '15 dic 11:15', 'R-009566', 'Hotel Posada del Valle', ('cy', 'rayo', 'Transferencia · ACH'), '99001277', 'Q 430.71', True, ('ok', 'check', 'Registrado')),
    ('r60', '14 dic 16:40', 'R-009560', 'Juan Pérez', ('cy', 'banco', 'Depósito · boleta'), '77119980', 'Q 200.00', True, ('ne', 'x', 'Anulado')),
]
CP = '112px 92px minmax(0,1.3fr) minmax(0,1.3fr) 110px 26px 108px'


def fila_pago(r):
    i, fe, rec, cli, met, ref, m, clip, est = r
    return T('<div class="lr {{sel_<<i>>}}" style="grid-template-columns:<<c>>"><span class="m2 mnum"><<fe>></span><b class="mono" style="font-size:12.5px"><<r>></b><b class="el"><<cl>></b><div style="min-width:0"><<mt>><span class="sub2 el"><<rf>></span></div><b class="num r <<t>>"><<m>></b><span title="<<tt>>" style="color:#6366F1"><<cp>></span><div><<e>></div></div>',
             i=i, c=CP, fe=fe, r=rec, cl=cli, mt=chip(*met), rf=ref, m=m, t='tach' if est[2] == 'Anulado' else '', cp=T('<i:clip:15>') if clip else '',
             tt='Con comprobante' if clip else '', e=chip(*est))


LISTA_P = T('''<section class="isla pan" style="flex:1;position:relative;min-height:0">
 <div class="ph2"><<tb>><span style="flex:1"></span><button class="btn v sm"><i:cob:14>Cobrar</button></div>
 <div style="padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;flex:0 0 auto"><div class="busca" style="width:260px;height:36px"><i:bus:15>Cliente, recibo o referencia…</div><<f1>><<f2>></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Fecha</span><span>Recibo</span><span>Cliente</span><span>Método</span><span class="r" style="display:block">Monto</span><span title="Comprobante"><i:clip:13></span><span>Estado</span></div>
 <div class="sc" style="flex:1"><<f>></div>
</section>''', tb=tabs([('cob', 'Pagos'), ('x', 'Anulados'), ('devolver', 'Devoluciones de saldo')], 0), c=CP, f=''.join(fila_pago(r) for r in PAGOS),
            f1=sgmf(0, ['Todos los métodos', 'Transferencia', 'Depósito']), f2=sgmf(0, ['Con y sin comprobante', 'Con', 'Sin']))

# vista rápida: datos del pago (cambian con el pago elegido) y la sección Comprobante con sus estados
VR_DATOS = T('''<div class="ph2"><span class="ico {{vIc}}" style="width:40px;height:40px;border-radius:12px"><i:cob:18></span><div style="flex:1;min-width:0"><b style="font-size:17px">{{vRec}} · {{vMonto}}</b><div class="m2">{{vCli}}</div></div><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
<div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:14px">
 <div style="display:{{vAnu}}"><<anu>></div>
 <div class="res2"><span>Estado</span><b>{{vEst}}</b><span>Método</span><b>{{vMet}}</b><span>{{vRefL}}</span><b class="mono">{{vRef}}</b><span>Cuenta</span><b>Banrural · Monetaria ···4567</b><span>Cobró</span><b>Karla Ruiz · Caja 1 · {{vFecha}}</b><span>Facturas</span><b>{{vFac}}</b></div>
 <<sec>>
</div>
<div class="pf"><button class="lnk"><i:ext:13> Abrir el pago</button><span style="flex:1"></span><button class="btn o sm"><i:imp:14>Recibo</button><button class="ib" aria-label="Más acciones del pago"><i:mas:17></button></div>''',
             anu=alerta('ne', 'x', 'Pago anulado el 15 dic por Sofía Méndez.', '«La boleta se registró dos veces.» El comprobante se conserva: nada se borra.'))

SEC_CON = T('''<div style="display:{{vCon}};flex-direction:column;gap:10px">
 <button class="th gr" aria-label="Ver el comprobante en grande" style="border:1px solid #E2E8F0;cursor:zoom-in"></button>
 <div style="display:flex;align-items:center;gap:8px"><div style="flex:1;min-width:0"><b class="el" style="display:block">{{vArch}}</b><span class="sub2">JPG · 1.8 MB · {{vOrigen}}</span></div></div>
 <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn o sm"><i:zoom:14>Ver</button><button class="btn o sm"><i:bajar:14>Descargar</button><span style="flex:1"></span><button class="btn g sm" style="display:{{vRemp}}"><i:refresh:14>Reemplazar</button></div>
 <div class="ay" style="margin:0"><i:info:12> Solo se ve aquí, en el pago: no pasa por Comprobantes porque lo subió el cajero al cobrar.</div>
</div>''')
SEC_SIN = T('''<div style="display:{{vSin}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:12px"><i:clip:16></span><div style="flex:1"><b>Este pago no tiene comprobante</b><span class="sub2">Se puede agregar la foto o el PDF ahora; queda en la bitácora con tu nombre.</span></div></div>
 <button class="btn p sm" style="align-self:flex-start"><i:subir2:14>Agregar comprobante</button>
</div>''')
SEC_SUB = T('<div style="display:{{v.subiendo.v}};flex-direction:column;gap:6px"><<f>></div>',
            f=fr(TH_SK, 'captura-bi-55120098.png', 'Subiendo… <b class="num">0.6 de 1.0 MB · 62 %</b>', B_CANC, extra='<div class="pb" role="progressbar" aria-valuenow="62" aria-label="Avance de la subida"><i style="width:62%"></i></div>'))
SEC_ERR = T('<div style="display:{{v.error.v}};flex-direction:column;gap:8px"><<a>><<f>></div>',
            a=alerta('er', 'x', 'No se agregó el comprobante.', 'Se cortó la conexión. El pago no cambió; vuelve a intentarlo.', B_REINT),
            f=fr(TH_IMG, 'captura-bi-55120098.png', 'PNG · 1.0 MB · elegido'))
SEC_NOP = T('''<div style="display:{{v.sinpermiso.v}};flex-direction:column;gap:8px">
 <div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:12px"><i:candado:16></span><div style="flex:1"><b>Este pago tiene comprobante</b><span class="sub2">Verlo y descargarlo necesita el permiso «Ver comprobante del pago». Pídelo a un administrador.</span></div></div>
</div>''')
VR = T('''<aside class="isla vr" role="dialog" aria-label="Vista rápida del pago"><<d>></aside>''',
       d=VR_DATOS.replace('<<sec>>', T('<div class="secc"><div class="tt"><i:clip:15>Comprobante<span style="flex:1"></span><span class="sub2" style="margin:0">{{vSecSub}}</span></div><<a>><<b>><<c>><<d>><<e>></div>',
                                       a=SEC_CON, b=SEC_SIN, c=SEC_SUB, d=SEC_ERR, e=SEC_NOP)))

# ventanas
VISOR = T('''<div class="visor" style="display:{{v.visor.v}}" role="dialog" aria-label="Comprobante del pago R-009581">
 <div class="vt"><b style="font-size:16px">boleta-88213490.jpg</b><span style="color:#CBD5E1;font-size:13px">R-009581 · José López · subido por Karla Ruiz al cobrar · 16 dic 10:12</span><span style="flex:1"></span>
  <button class="btn o sm"><i:menos:14>Alejar</button><button class="btn o sm"><i:mas1:14>Acercar</button><button class="btn o sm"><i:girar:14>Girar</button><button class="btn p sm"><i:bajar:14>Descargar</button><button class="ib" aria-label="Cerrar" style="background:#1E293B;color:#F8FAFC"><i:cerrar:17></button></div>
 <div style="flex:1;min-height:0;display:flex;justify-content:center"><div style="width:560px;background:#fff;border-radius:12px;padding:6px"><span class="th xl" style="display:block;border:0"></span></div></div>
</div>''')
DZ_LISTO = fr(TH_IMG, 'captura-bi-55120098.png', T('PNG · 1.0 MB · <span style="color:#15803D;font-weight:600"><i:check:12> Listo para agregar</span>'), B_QUITAR)
RES_77 = res2([('Pago', 'R-009577 · Marta Gómez · Q 225.00'), ('Método', 'Transferencia · referencia 55120098'), ('Cobró', 'Karla Ruiz · 16 dic 09:20')])
M_AGR = modal('v', 'agregar', 'cy', 'clip', '¿Agregar el comprobante al pago R-009577?',
              RES_77 + '<div class="lbx"><div class="lb">Comprobante (foto o PDF)</div><small>JPG, PNG, WebP o PDF · hasta 5 MB</small></div>' + DZ_LISTO
              + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:info:15><span style="font-size:12.5px">Queda en la bitácora del pago con tu nombre y la hora. No cambia el monto ni las facturas.</span></div>'),
              T('<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:clip:15>Agregar comprobante</button>'), 540)
M_REMP = modal('v', 'reemplazar', 'wa', 'refresh', '¿Reemplazar el comprobante del pago R-009581?',
               res2([('Ahora', 'boleta-88213490.jpg · subido por Karla Ruiz al cobrar'), ('Nuevo', 'boleta-88213490-bien.jpg · 1.6 MB')])
               + motivo('Subí la foto borrosa; esta se lee bien.')
               + T('<div class="pn" style="flex-direction:row;gap:10px;align-items:center"><i:hist:15><span style="font-size:12.5px">El anterior no se borra: queda en el historial del pago como «reemplazado», con tu motivo.</span></div>')
               + notas(preg('¿se puede reemplazar?', 'Si el cajero subió una foto equivocada o borrosa, hoy no habría cómo corregirla.', 'que sí, con motivo (nivel 2) y el anterior a la vista en el historial; nunca se borra.', 'position:static;width:auto;margin-top:2px')),
               T('<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:refresh:15>Reemplazar</button>'), 560)
v_ag, lv_ag = velo('v', ['agregar', 'reemplazar'])
ISLAS_P = T('''<div style="display:{{v.subiendo.v}}"><<a>></div><div style="display:{{v.hecho.v}}"><<b>></div><div style="display:{{v.error.v}}"><<c>></div>''',
            a=idn('<span>Subiendo el comprobante de <b>R-009577</b> · <b class="num">62 %</b></span><div class="barr"><i style="width:62%"></i></div>', ISLA_ST),
            b=idn(T('<span class="ok"><i:check:16></span><span>Comprobante agregado al pago <b>R-009577</b></span><span class="bt o">Ver</span>'), ISLA_ST),
            c=idn(T('<span style="color:#F87171"><i:x:16></span><span>No se agregó el comprobante: se cortó la conexión</span><span class="bt p"><i:refresh:13>Reintentar</span>'), ISLA_ST))
NOTA_P = notas(pila([('Vista rápida', 'v', [('con', 'Con comprobante'), ('visor', 'Visor'), ('sin', 'Sin comprobante'), ('agregar', 'Agregar después'), ('subiendo', 'Subiendo'),
                                            ('error', 'Error'), ('hecho', 'Agregado (isla)'), ('reemplazar', 'Reemplazar'), ('anulado', 'Pago anulado'), ('sinpermiso', 'Sin permiso')])], 300).replace('right:28px', 'right:480px'))

P_DATOS = {
    'r81': dict(vRec='R-009581', vMonto='Q 400.00', vCli='José López · CLI-00412', vEst='Registrado', vMet='Depósito · boleta', vRefL='Boleta', vRef='88213490', vFecha='16 dic 10:12', vFac='A-1882, A-1940', vArch='boleta-88213490.jpg', vOrigen='subido por Karla Ruiz al cobrar · 16 dic 10:12', vIc='ok'),
    'r77': dict(vRec='R-009577', vMonto='Q 225.00', vCli='Marta Gómez · CLI-00301', vEst='Registrado', vMet='Transferencia · mismo banco', vRefL='Referencia', vRef='55120098', vFecha='16 dic 09:20', vFac='A-1977', vArch='captura-bi-55120098.png', vOrigen='agregado después por Karla Ruiz · 16 dic 11:40', vIc='ok'),
    'r60': dict(vRec='R-009560', vMonto='Q 200.00', vCli='Juan Pérez · CLI-00220', vEst='Anulado', vMet='Depósito · boleta', vRefL='Boleta', vRef='77119980', vFecha='14 dic 16:40', vFac='A-1950 (volvió a quedar pendiente)', vArch='boleta-77119980.jpg', vOrigen='subido por José Tum al cobrar · 14 dic 16:40', vIc='ne'),
}
LOG_P = (EXTRA_A + lv_ag + " const v = st.v || 'con'; const D = " + json.dumps(P_DATOS, ensure_ascii=False) + ";"
         " const pid = (['sin', 'agregar', 'subiendo', 'error', 'hecho'].includes(v)) ? 'r77' : (v === 'anulado' ? 'r60' : 'r81');"
         " Object.assign(out, D[pid]); ['r81','r79','r77','r74','r70','r66','r60'].forEach((k) => { out['sel_' + k] = k === pid ? 'on' : ''; });"
         " out.vCon = (['con', 'visor', 'hecho', 'reemplazar', 'anulado'].includes(v)) ? 'flex' : 'none'; out.vSin = (v === 'sin' || v === 'agregar') ? 'flex' : 'none';"
         " out.vRemp = (v === 'anulado') ? 'none' : 'inline-flex'; out.vAnu = v === 'anulado' ? 'block' : 'none';"
         " out.vSecSub = {sin: 'sin archivo', agregar: 'sin archivo', subiendo: 'subiendo', error: 'no se agregó', sinpermiso: 'sin permiso para verlo', anulado: 'se conserva'}[v] || '1 archivo';")
tab_a('AdjPago.dc.html', 'Facturación › Pagos con el comprobante en la vista rápida del pago: miniatura, Ver (visor) y Descargar con permiso, agregar después a un pago sin comprobante (nivel 1, auditado), subiendo, error con «Reintentar», agregado, reemplazar con motivo (pregunta), pago anulado (el archivo se queda) y sin permiso',
      shell2('fac', ['Facturación', 'Pagos'], head('Pagos', 'Redes del Valle · los cobros de caja, banco y en línea', SEL_EMP + TEMA_HINT, 'Ayuda: pagos') + LISTA_P,
             VR + v_ag + M_AGR + M_REMP + VISOR + ISLAS_P + NOTA_P),
      tlogic({'v': (['con', 'visor', 'sin', 'agregar', 'subiendo', 'error', 'hecho', 'reemplazar', 'anulado', 'sinpermiso'], 'con')}, None, LOG_P))

# =====================================================================================
# Teléfono: el pago y su comprobante
# =====================================================================================
MP = T('''<div style="display:{{mpL}};flex-direction:column;gap:12px;padding-bottom:140px">
 <div style="display:{{mpAnu}}"><<anu>></div>
 <div class="res2"><span>Estado</span><b>{{vEst}}</b><span>Método</span><b>{{vMet}}</b><span>{{vRefL}}</span><b class="mono">{{vRef}}</b><span>Cobró</span><b>Karla Ruiz · {{vFecha}}</b></div>
 <div class="secc">
  <div class="tt"><i:clip:15>Comprobante</div>
  <div style="display:{{vCon}};flex-direction:column;gap:8px"><span class="th gr" style="height:170px"></span><b class="el">{{vArch}}</b><span class="sub2" style="margin-top:-6px">JPG · 1.8 MB · {{vOrigen}}</span>
   <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn o" style="justify-content:center;height:44px"><i:zoom:15>Ver</button><button class="btn o" style="justify-content:center;height:44px"><i:bajar:15>Descargar</button></div></div>
  <div style="display:{{vSin}};flex-direction:column;gap:8px"><b>Este pago no tiene comprobante</b><span class="sub2" style="margin-top:-6px">Agrégalo ahora: queda en la bitácora con tu nombre.</span></div>
  <div style="display:{{p.subiendo.v}};flex-direction:column"><<sub>></div>
  <div style="display:{{p.error.v}};flex-direction:column;gap:8px"><<err>></div>
  <div style="display:{{p.sinpermiso.v}};flex-direction:column;gap:6px"><b>Este pago tiene comprobante</b><span class="sub2">Verlo necesita el permiso «Ver comprobante del pago».</span></div>
 </div>
</div>
<div style="display:{{p.agregar.v}};flex-direction:column;gap:12px">
 <<res>>
 <div class="lbx"><div class="lb">Comprobante (foto o PDF)</div><small>hasta 5 MB</small></div>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn o" style="justify-content:center;height:48px;border-color:#A5B4FC;color:#3730A3"><i:camara:17>Tomar foto</button><button class="btn o" style="justify-content:center;height:48px"><i:subir2:17>Elegir archivo</button></div>
 <div class="pn" style="flex-direction:row;gap:8px;align-items:center"><i:info:15><span style="font-size:12.5px">Queda en la bitácora del pago. No cambia el monto ni las facturas.</span></div>
</div>
<div class="visor" style="display:{{p.visor.v}};padding:14px 12px;z-index:14"><div class="vt"><b style="flex:1" class="el">boleta-88213490.jpg</b><button class="ib" aria-label="Descargar" style="background:#4F46E5;color:#fff"><i:bajar:17></button><button class="ib" aria-label="Cerrar" style="background:#1E293B;color:#F8FAFC"><i:cerrar:17></button></div>
 <div style="flex:1;background:#fff;border-radius:12px;padding:4px"><span class="th xl" style="display:block;border:0"></span></div><div style="color:#CBD5E1;font-size:12px;text-align:center">Pellizca para acercar</div></div>''',
       anu=alerta('ne', 'x', 'Pago anulado el 15 dic.', 'El comprobante se conserva: nada se borra.'),
       sub=fr(TH_SK, 'Foto de la cámara', 'Subiendo… <b class="num">62 %</b>', B_CANC, extra='<div class="pb"><i style="width:62%"></i></div>'),
       err=alerta('er', 'x', 'No se agregó.', 'Sin señal. El pago no cambió.') + T('<div style="display:flex;gap:8px"><<r>><<q>></div>', r=B_REINT, q=B_QUITAR),
       res=res2([('Pago', 'R-009577 · Q 225.00'), ('Método', 'Transferencia · 55120098')]))
MP_ACC = T('''<div class="cacc" style="display:{{mpAgr}}"><button class="btn p"><i:subir2:15>Agregar comprobante</button></div>
<div class="cacc" style="display:{{p.agregar.v}}"><button class="btn p dis" style="opacity:.5"><i:clip:15>Agregar al pago</button></div>''')
LOG_MP = (EXTRA_A + " const p = st.p || 'con'; const D = " + json.dumps(P_DATOS, ensure_ascii=False) + ";"
          " const pid = (['sin', 'agregar', 'subiendo', 'error'].includes(p)) ? 'r77' : (p === 'anulado' ? 'r60' : 'r81'); Object.assign(out, D[pid]);"
          " out.mpL = (p === 'agregar') ? 'none' : 'flex'; out.mpAnu = p === 'anulado' ? 'block' : 'none';"
          " out.vCon = (['con', 'visor', 'anulado'].includes(p)) ? 'flex' : 'none'; out.vSin = p === 'sin' ? 'flex' : 'none'; out.mpAgr = p === 'sin' ? 'flex' : 'none';"
          " out.mt = p === 'agregar' ? 'Agregar comprobante' : (out.vRec + ' · ' + out.vMonto); out.ms = p === 'agregar' ? 'Pago R-009577 · Marta Gómez' : out.vCli;")
tab_a('AdjPagoMovil.dc.html', 'El pago en el teléfono con su comprobante: ver y descargar, visor a pantalla completa, agregar después con «Tomar foto», subiendo, error con «Reintentar», pago anulado y sin permiso (estado {"p":"con|visor|sin|agregar|subiendo|error|anulado|sinpermiso"})',
      mfr(cab_m('{{mt}}', '{{ms}}'), MP, MP_ACC, 'mas'),
      tlogic({'p': (['con', 'visor', 'sin', 'agregar', 'subiendo', 'error', 'anulado', 'sinpermiso'], 'con')}, None, LOG_MP), movil=True)


# =====================================================================================
# canvas.json: página «Adjunto al cobrar (propuesta 16 dic)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'adjunto_cobro'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': 'Adjunto al cobrar (propuesta 16 dic)'})
    d['notes']['tituloAdjuntoCobro'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Adjuntar comprobante al cobrar · propuesta (16 dic), con las respuestas del PM', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloAdjuntoCobro' not in d['noteOrder']:
        d['noteOrder'].append('tituloAdjuntoCobro')
    pares = [('AdjCobro.dc.html', 'AdjCobroMovil.dc.html'), ('AdjPago.dc.html', 'AdjPagoMovil.dc.html')]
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
import shutil
shutil.rmtree(_TMP, ignore_errors=True)
print('listo:', len(BOARDS), 'tableros')
