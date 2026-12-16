# Certificación opcional al cobrar · PROPUESTA (16 dic 2026, pendiente de aprobación del PM). Nada de esto es regla todavía.
# Contrato: .claude/integration/contratos/certificacion-en-caja.md (fases C1 a C3). Parte de lo que ya está en main:
# modo FEL de la empresa (obligatoria, opcional, desactivada; localizacion-fiscal.md §8 y fel-establecimientos.md R2),
# «Certificar» a mano (POST /facturas/:id/certificar) y en lote (POST /fel/lotes), caja sin factura (B11), Cobrar,
# el recibo, el cierre de caja y el tablero fiscal. Sistema visual de auditoria-2026-11-30.md (paleta viva con ícono +
# texto + color, pestañas segmentadas dentro de la tarjeta, alertas con barra de color, confirmación de 4 niveles, isla
# dinámica) y el marco de hoy (menú isla, encabezado de dos cápsulas; en el teléfono, la cápsula de navegación y la
# acción fija abajo).
#
#   CertCajaAjuste(+Movil)      1 · Ajuste de la caja «Certificación al cobrar»: Automática (de fábrica), El cajero elige
#                               (con su valor por defecto) o Después. Empresa obligatoria: las dos últimas bloqueadas y
#                               explicadas; desactivada: el ajuste no aparece. 422 al guardar, confirmar «Después», isla.
#                               PUT /cajas/:id { certificacion, certificar_por_defecto } (◆ C1)
#   CertCajaModoFel             1 · Ajustes › Factura electrónica: pasar la empresa a «Obligatoria» con cajas que no
#                               certifican siempre → 422 certificacion_incompatible con la lista de cajas (◆ C1)
#   CertCajaCobrar(+Movil)      2 · Cobrar: interruptor «Certificar factura (FEL)» solo con caja «El cajero elige», empresa
#                               opcional y permiso pagos.elegir_certificacion; motivo corto opcional de una lista fija.
#                               POST /pagos { certificar, motivo_no_certificar } (◆ C1)
#   CertCajaRecibo(+Movil)      3 · Cobro registrado y su recibo: «Certificar ahora» (fel.certificar) con sus estados:
#                               sin certificar, certificando, certificada, rechazada por la SAT con «Reintentar», en cola
#                               y sin permiso. POST /facturas/:id/certificar (ya existe), GET /dte?documento_id=
#   CertCajaPago                3 · Facturación › Pagos: columna «SAT» y la ficha del pago con el mismo bloque
#   CertCajaPendientes(+Movil)  4 · Fiscal › «Por certificar»: alerta, antigüedad, por caja, por cajero y por factura,
#                               certificar en lote (POST /fel/lotes) y el cuadre con 2.1.11 (◆ C3: GET /fel/pendientes)
#   CertCajaCierre(+Movil)      4 · Cierre de caja, paso «Revisar»: facturas certificadas y sin certificar con su total (◆ C3)
#
# Estados (render.js): en todos {"tema":"osc"} oscuro y {"notas":"no"} oculta las cajas de anotación y de preguntas.
# Cada tablero lista sus estados en su caja «Estados del tablero».
# Uso: python3 certificacion_caja.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 certificacion_caja.py
import os
import json
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común del Cobrar con adjunto aprobado (adjunto_cobro.py, que trae conta_b5b10.py y pendientes_1203.py) hasta antes de
# sus tableros: marco, isla, alertas, chips, ventanas, paneles, listas con sus cuatro estados, preguntas para el PM, modo
# oscuro y las piezas del Cobrar (IZQ, DER, CAMPO, fr, TH_IMG…) que el Cobrar combinado reutiliza tal cual.
_src = open(os.path.join(_GEN, 'adjunto_cobro.py')).read()
exec(_src.split("\ntab_a('AdjCobro.dc.html'")[0])
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS.clear()

for _k, _v in {
    'sinfac': '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="m3 3 18 18"/>',
    'recibo': '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    'elige': '<path d="M9 11V5a2 2 0 0 1 4 0v6"/><path d="M13 9a2 2 0 0 1 4 0v3M17 11a2 2 0 0 1 4 0v3a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.4L4.3 14a2 2 0 0 1 3.4-2.1L9 14"/>',
}.items():
    ic.setdefault(_k, _v)

CSS_C = CSS_A + '''
.opc{border:1.5px solid #E2E8F0;border-radius:14px;padding:12px 14px;display:flex;gap:10px;align-items:flex-start;cursor:pointer;background:#fff;min-width:0}
.opc.on{border-color:#4F46E5;background:#EEF2FF;box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.opc .rd2{margin-top:2px}.opc.on .rd2{border:5.5px solid #4F46E5}
.opc b{font-size:14px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.opc small{font-size:12px;color:#64748B;display:block;line-height:1.45;margin-top:2px}
.opc.off{opacity:.6;cursor:not-allowed;background:#F8FAFC}
.opc .bloq{display:flex;gap:6px;align-items:center;font-size:12px;color:#92400E;margin-top:6px;font-weight:600}
.opc .osub{margin-top:10px;padding-top:10px;border-top:1px solid #C7D2FE;font-size:12.5px}
.def{font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#475569;background:#F1F5F9;border-radius:999px;padding:2px 8px}
.tgl{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1.5px solid #E2E8F0;border-radius:14px;background:#fff}
.tgl.on{border-color:#BBF7D0;background:#F0FDF4}.tgl.off{border-color:#FDE68A;background:#FFFBEB}
.tgl b{font-size:14px;display:block}.tgl small{font-size:12px;color:#64748B;display:block;line-height:1.4}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chips .fc{padding:6px 12px;font-size:12.5px}
.chips .fc.on{background:#EEF2FF;border-color:#818CF8;color:#3730A3}
.scert{display:flex;flex-direction:column;gap:10px;padding-top:14px;border-top:1px solid #EEF0F5}
.scerth{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:700}
.spin{width:18px;height:18px;border-radius:999px;border:2.5px solid #C7D2FE;border-top-color:#4F46E5;display:inline-block;flex:0 0 auto;animation:gira 0.9s linear infinite}
@keyframes gira{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
.felb{border:1px solid #E6E8F0;border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;background:#fff}
.felb .fh{display:flex;align-items:center;gap:10px}
.dte{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9;font-size:13px}
.dte:first-of-type{border-top:0}
.tkt{width:302px;background:#fff;border:1px solid #E2E8F0;box-shadow:0 12px 30px rgba(15,23,42,.14);padding:16px 14px;font-family:ui-monospace,Menlo,monospace;font-size:11.5px;line-height:1.5;color:#0F172A}
.tkt hr{border:0;border-top:1px dashed #94A3B8;margin:7px 0}
.osc .tkt,.osc .tkt *{color:#0F172A!important}
.tkt .r2{display:flex;justify-content:space-between;gap:8px}
.qr{display:inline-block;width:64px;height:64px;background:repeating-conic-gradient(#0F172A 0 25%,#fff 0 50%) 0 0/12px 12px}
.edad{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px;height:12px;border-radius:999px;overflow:hidden}
.edad i{display:block;height:100%}
.cuad{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr) auto;gap:10px;align-items:center}
.cuad .kpi2 b{font-size:18px}
.op2{font-size:20px;font-weight:700;color:#94A3B8}
.pct{font-size:11.5px;font-weight:700;border-radius:999px;padding:1px 7px;background:#F1F5F9;color:#475569}
.pct.wa{background:#FEF3C7;color:#92400E}
.wiz{display:flex;align-items:center;gap:10px;font-size:13px;color:#94A3B8;font-weight:600}
.wiz .n{width:26px;height:26px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;background:#F1F5F9;color:#64748B;font-size:12px}
.wiz .ok .n{background:#DCFCE7;color:#15803D}.wiz .on{color:#4338CA}.wiz .on .n{background:#4F46E5;color:#fff;box-shadow:0 0 0 4px rgba(79,70,229,.18)}
.wiz .ok{color:#15803D}.wiz .ln{width:60px;height:2px;background:#E2E8F0;border-radius:2px}
.wiz>span{display:inline-flex;align-items:center;gap:8px}
.nav-aj{display:flex;flex-direction:column;gap:2px}
.nsh>*{flex-shrink:0}
.indc{position:relative;display:flex;align-items:center;gap:6px;height:44px;padding:0 14px 0 12px;border-radius:999px;border:1px solid #BBF7D0;background:#F0FDF4;min-width:0;flex:0 1 auto;max-width:400px}
.indc .indcj{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto}
.indc .pt2{width:8px;height:8px;border-radius:999px;background:#16A34A;flex:0 0 auto;box-shadow:0 0 0 3px rgba(22,163,74,.18)}
.indc .indtx{display:flex;flex-direction:column;min-width:0;line-height:1.15}
.indc .indtx b{font-size:12.5px;color:#14532D;display:block;max-width:210px}.indc .indtx small{font-size:11px;color:#166534;display:block;max-width:210px}
.indc.mv{max-width:none;width:100%;height:52px;border-radius:16px;padding:0 8px 0 12px}
.indc.mv .indtx b,.indc.mv .indtx small{max-width:none}
.hoja{position:absolute;left:0;right:0;bottom:0;z-index:12;background:#fff;border-radius:24px 24px 0 0;box-shadow:0 -16px 40px rgba(15,23,42,.25);padding:8px 14px 18px;flex-direction:column;gap:12px;max-height:88%}
.hoja .grip{align-self:center;width:44px;height:5px;border-radius:99px;background:#CBD5E1}
.hoja .hsc{overflow:auto;min-height:0;display:flex;flex-direction:column;gap:10px}
.osc .hoja{background:#121828}.osc .hoja .grip{background:#334155}
.osc .indc{background:rgba(34,197,94,.10);border-color:rgba(34,197,94,.35)}.osc .indc .indtx b{color:#BBF7D0}.osc .indc .indtx small{color:#86EFAC}
.felz{flex-direction:column;gap:8px;flex:0 0 auto}
.felx{display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid #E6E8F0;border-radius:14px;background:#fff}
.felx b{font-size:13.5px;display:block}.felx small{font-size:12px;color:#64748B;display:block;line-height:1.35}
.felx.ok{border-color:#BBF7D0;background:#F0FDF4}.felx.wa{border-color:#FDE68A;background:#FFFBEB}
.osc .felx{background:#121A2B;border-color:#1E2638}.osc .felx b{color:#F1F5F9}.osc .felx small{color:#94A3B8}
.osc .felx.ok{background:rgba(34,197,94,.10);border-color:rgba(34,197,94,.35)}.osc .felx.wa{background:rgba(245,158,11,.10);border-color:rgba(245,158,11,.35)}
.movil .solo-esc{display:none!important}
.nav-aj .ni{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:10px;font-size:13.5px;color:#334155}
.nav-aj .ni.on{background:#EEF2FF;color:#3730A3;font-weight:600}
.nav-aj .ng{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:12px 10px 4px}
.osc .opc,.osc .tgl,.osc .felb{background:#121A2B;border-color:#1E2638;color:#E2E8F0}
.osc .opc.on{background:rgba(129,140,248,.14);border-color:#818CF8}.osc .opc.on .rd2{border-color:#818CF8}
.osc .opc.off{background:#0F1524}.osc .opc .bloq{color:#FCD34D}.osc .opc .osub{border-color:#2A3350}
.osc .opc b,.osc .tgl b{color:#F1F5F9}.osc .opc small,.osc .tgl small{color:#94A3B8}
.osc .tgl.on{background:rgba(34,197,94,.10);border-color:rgba(34,197,94,.35)}.osc .tgl.off{background:rgba(245,158,11,.10);border-color:rgba(245,158,11,.35)}
.osc .def{background:#1E2638;color:#CBD5E1}
.osc .chips .fc.on{background:rgba(129,140,248,.16)!important;border-color:#818CF8!important;color:#C7D2FE!important}
.osc .scert{border-color:#1E2638}
.osc .dte{border-color:#1A2235}
.osc .spin{border-color:#2A3350;border-top-color:#818CF8}
.osc .pct{background:#1E2638;color:#CBD5E1}.osc .pct.wa{background:rgba(245,158,11,.16);color:#FCD34D}
.osc .wiz .n{background:#1E2638;color:#94A3B8}.osc .wiz .ln{background:#2A3350}.osc .wiz .on{color:#C7D2FE}.osc .wiz .on .n{background:#818CF8;color:#0B0F1A}
.osc .nav-aj .ni{color:#CBD5E1}.osc .nav-aj .ni.on{background:rgba(129,140,248,.16);color:#C7D2FE}
'''


def tablero_c(fn, titulo, cuerpo, lg, movil=False):
    tablero(fn, titulo, cuerpo, lg, css=CSS_C, movil=movil)


EMPRESA = 'Redes del Valle'
PERM_ELEGIR = '«Elegir si se certifica al cobrar»'
PERM_CERT = '«Certificar facturas»'
OPC_TXT = {
    'auto': ('Automática', 'rayo', 'Se certifica al cobrar, siempre. Es como funciona hoy.'),
    'elige': ('El cajero elige', 'elige', 'Al cobrar aparece el interruptor «Certificar factura (FEL)». Quien no tiene el permiso cobra con lo que diga «Cómo viene».'),
    'despues': ('Después', 'reloj', 'Al cobrar no se certifica. Contabilidad la certifica más tarde, una por una o varias juntas, desde Fiscal › Por certificar.'),
}
CH_AUTO = ('ok', 'rayo', 'Al cobrar')
CH_ELIGE = ('cy', 'elige', 'El cajero elige')
CH_DESP = ('wa', 'reloj', 'Después')
CH_SINF = ('ne', 'sinfac', 'Nunca · sin factura')
CH_FELOFF = ('ne', 'x', 'No certifica · FEL apagada')
SIN_CERT = ('wa', 'reloj', 'Sin certificar')
CERT_OK = ('ok', 'check', 'Certificada')
EN_COLA = ('cy', 'refresh', 'En cola · se certifica sola')
RECH = ('er', 'x', 'Rechazada por la SAT')


def var3(opc, obl, des):
    """Contenido que cambia con el modo FEL de la empresa (estado emp: opc, obl, des)."""
    return T('<span style="display:{{iOpc}}"><<a>></span><span style="display:{{iObl}}"><<b>></span><span style="display:{{iDes}}"><<c>></span>', a=opc, b=obl, c=des)


LOG_EMP = (" const emp = out._emp || st.emp || 'opc'; const _m = out._m || st.m; out.iOpc = emp === 'opc' ? 'inline' : 'none'; out.iObl = emp === 'obl' ? 'inline' : 'none'; out.iDes = emp === 'des' ? 'inline' : 'none';"
           " out.fObl = emp === 'obl' ? 'flex' : 'none'; out.fNoDes = emp === 'des' ? 'none' : 'flex'; out.fDes = emp === 'des' ? 'flex' : 'none';"
           " let c = st.c || 'elige'; if (emp === 'obl') c = 'auto'; if (_m === 'conf') c = 'despues'; if (_m === 'err') c = 'elige';"
           " out.oc = { auto: c === 'auto' ? 'on' : '', elige: c === 'elige' ? 'on' : '', despues: c === 'despues' ? 'on' : '' };"
           " out.ocOff = emp === 'obl' ? 'off' : ''; out.fBloq = emp === 'obl' ? 'flex' : 'none'; out.fSubElige = (c === 'elige' && emp !== 'obl') ? 'block' : 'none';"
           " const d = st.def || 'on'; out.dOn = d === 'on' ? 'on' : ''; out.dOff = d === 'off' ? 'on' : ''; out.dTxt = d === 'on' ? 'viene encendido' : 'viene apagado';")


def opcion(k, extra=''):
    t, ico, sub = OPC_TXT[k]
    off = '' if k == 'auto' else '{{ocOff}}'
    defe = '<span class="def">De fábrica</span>' if k == 'auto' else ''
    bloq = '' if k == 'auto' else T('<span class="bloq" style="display:{{fBloq}}"><i:bloq:13>No se puede: la factura electrónica de Redes del Valle es obligatoria.</span>')
    return T('<div class="opc {{oc.<<k>>}} <<off>>" onClick="{{c.<<k>>.ir}}"><span class="rd2"></span><div style="flex:1;min-width:0"><b><i:<<i>>:15><<t>><<d>></b><small><<s>></small><<bq>><<x>></div></div>',
             k=k, off=off, i=ico, t=t, d=defe, s=sub, bq=bloq, x=extra)


SUB_ELIGE = T('''<div class="osub" style="display:{{fSubElige}}"><div class="lb" style="margin-bottom:6px">Cómo viene el interruptor al abrir cada cobro</div>
<div class="segb" style="display:flex"><button class="ts {{dOn}}" style="flex:1;justify-content:center" onClick="{{def.on.ir}}"><i:check:14>Encendido</button><button class="ts {{dOff}}" style="flex:1;justify-content:center" onClick="{{def.off.ir}}"><i:reloj:14>Apagado</button></div>
<div class="ay">Encendido: se certifica salvo que el cajero lo apague. Lo cambia en cada cobro quien tenga el permiso <<p>>; los demás cobran con este valor y no ven el interruptor.</div></div>''', p=PERM_ELEGIR)

AL_OBL = alerta('wa', 'candado', 'Redes del Valle tiene la factura electrónica obligatoria.', 'Todo lo que se cobra con factura se certifica al cobrar. Por eso solo queda «Automática». Para usar las otras, contabilidad tendría que cambiar la empresa a «Opcional» en Ajustes › Factura electrónica.')
NO_CAMBIA = T('''<div class="pn"><b style="font-size:13px">Lo que no cambia</b><span class="m2" style="font-size:12.5px;line-height:1.55">No certificar no borra la factura: queda pagada y se puede certificar después.<br>Lo que quede sin certificar aparece en Fiscal › Por certificar, por caja y por cajero, con sus días.<br>Las cajas sin factura no tienen este ajuste: nunca certifican.</span></div>''')
SEC_CERT = T('''<div class="scert" style="display:{{fNoDes}}">
 <div><div class="scerth"><i:sello:17>Certificación al cobrar<span class="dq" title="Ayuda">?</span></div><div class="ay" style="margin-top:2px">Cuándo se manda a la SAT la factura de lo que se cobra en esta caja.</div></div>
 <div style="display:{{fObl}}"><<al>></div>
 <<o1>><<o2>><<o3>>
 <<nc>>
</div>''', al=AL_OBL, o1=opcion('auto'), o2=opcion('elige', SUB_ELIGE), o3=opcion('despues'), nc=NO_CAMBIA)


# =====================================================================================
# 1 · AJUSTE DE LA CAJA (Finanzas › Bancos › Cajas y efectivo › Cajas › una caja)
# =====================================================================================
CAJAS = [
    # nombre, sub, ico, factura chip, certifica (opc, obl, des), a cargo de, quiénes
    ('Caja Central', 'Turno abierto desde 08:02', 'cob', ('ne', 'sello', 'Con factura'), (chip(*CH_ELIGE) + '<span class="sub2">viene encendido</span>', chip(*CH_AUTO), chip(*CH_FELOFF)), 'Karla Ruiz', True),
    ('Caja Zona 4', 'Cerrada · ayer 18:10', 'cob', ('ne', 'sello', 'Con factura'), (chip(*CH_AUTO), chip(*CH_AUTO), chip(*CH_FELOFF)), 'José Tum', False),
    ('Caja Mercado', 'Cerrada · hoy 12:30', 'cob', ('ne', 'sello', 'Con factura'), (chip(*CH_DESP), chip(*CH_AUTO), chip(*CH_FELOFF)), 'Luis Ajú', False),
    ('Ventanilla interna', 'Cerrada · hoy 12:30', 'cob', ('cy', 'sinfac', 'Sin factura'), (chip(*CH_SINF), chip(*CH_SINF), chip(*CH_SINF)), 'Karla Ruiz', False),
    ('Caja chica Central', 'Cuadra · Q 1,180.00', 'pos', ('ne', 'sello', 'Con factura'), ('<span class="m2">No cobra</span>',) * 3, 'Sofía Méndez', False),
]
CLC = 'minmax(0,1.4fr) minmax(0,1fr) minmax(0,1.6fr) minmax(0,1fr) 34px'
filas_cajas = ''.join(T('''<div class="lr <<on>>" style="grid-template-columns:<<c>>"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="ico <<icl>>" style="width:34px;height:34px;border-radius:10px"><i:<<i>>:16></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<s>></span></div></div>
<<f>><div><<ce>></div><span class="el"><i:user:13> <<a>></span><<mas>></div>''', on='on' if sel else '', c=CLC, icl='ok' if ico == 'cob' else 'cy', i=ico, n=n, s=s_, f=chip(*fc), ce=var3(*ce), a=a, mas=MAS)
                      for n, s_, ico, fc, ce, a, sel in CAJAS)
card_cajas = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><span class="m2">5 cajas · 4 de cobros y 1 caja chica</span><button class="btn p sm"><i:mas1:14>Nueva caja</button></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Caja</span><span>Factura</span><span>Certifica</span><span>A cargo de</span><span></span></div>
 <div class="sc" style="flex:1"><<f>></div>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>«Certifica» dice cuándo se manda a la SAT la factura de lo que se cobra en cada caja.</div>
</section>''', tb=tabs([('flecha', 'Camino del efectivo'), ('pos', 'Caja chica'), ('escudo', 'Custodia y depósitos'), ('caja', 'Cajas', 5)], 3), c=CLC, f=filas_cajas)

cfg_body = T('''<div style="display:{{m.err.v}}"><<er>></div>
<div><div class="lb">¿Esta caja da factura?</div><div class="g2"><<f1>><<f2>></div></div>
<<sec>>
<div><div class="lb">No cambia después de crearla</div><div class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>></div></div>''',
             er=alerta('er', 'x', 'No se guardó nada.', 'Mientras editabas, contabilidad pasó Redes del Valle a factura electrónica obligatoria. Esta caja ahora solo puede ser «Automática».', '<button class="btn o sm" style="flex:0 0 auto" onClick="{{c.auto.ir}}">Usar Automática</button>'),
             f1=T('<div class="opc on"><span class="rd2"></span><div><b><i:sello:15>Con factura</b><small>Cada cobro lleva su factura.</small></div></div>'),
             f2=T('<div class="opc"><span class="rd2"></span><div><b><i:sinfac:15>Sin factura</b><small>Entrega un recibo. No va a la SAT.</small></div></div>'),
             sec=SEC_CERT, k1=kv('Para qué es', chip('ne', 'cob', 'Cobros')), k2=kv('Fondo de cambio', '<b class="num">Q 200.00</b> <span class="m2">· el de la empresa</span>'),
             k3=kv('Cajera asignada', 'Karla Ruiz'))
p_cfg = lado('m', 'cfgp', 'cob', 'ok', 'Caja Central', 'Caja de cobros · Redes del Valle · versión 7', cfg_body,
             T('<span class="m2" style="flex:1" >Certificación: <b style="display:{{iOpc}}">El cajero elige · {{dTxt}}</b><b style="display:{{iObl}}">Automática</b><b style="display:{{iDes}}">no aplica</b></span><button class="btn g">Cancelar</button><button class="btn p"><i:check:15>Guardar</button>'), 560)
m_conf = modal('m', 'conf', 'wa', 'reloj', '¿Guardar Caja Central con «Después»?',
               res2([('Desde el próximo cobro', 'no se certifica al cobrar'), ('Quién la certifica', 'alguien con permiso ' + PERM_CERT), ('Dónde', 'Fiscal › Por certificar'), ('Lo ya cobrado', 'no cambia')])
               + '<div class="pn" style="flex-direction:row;gap:10px;align-items:flex-start"><i:info:15><span style="font-size:12.5px;line-height:1.5">El cliente recibe su recibo al cobrar y su factura cuando se certifique.</span></div>',
               '<span style="flex:1"></span><button class="btn g">Atrás</button><button class="btn p"><i:check:15>Sí, guardar</button>')
v_cfg, lv_cfg = velo('m', ['cfgp', 'conf', 'err', 'obl', 'des'])
isla_cfg = T('<div style="display:{{m.hecho.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>Caja Central guardada · <b>El cajero elige</b>, viene encendido</span><span class="bt o"><i:deshacer:14>Deshacer</span>'), ISLA_ST))
nota_cfg = notas(pila([('Estados del tablero', 'm', [('cfgp', 'Editar la caja'), ('conf', 'Confirmar «Después»'), ('err', 'Error 422 al guardar'), ('hecho', 'Guardado (isla)'), ('no', 'Lista de cajas')]),
                       ('Factura electrónica de la empresa', 'emp', [('opc', 'Opcional'), ('obl', 'Obligatoria'), ('des', 'Apagada')]),
                       ('Opción elegida (con «Opcional»)', 'c', [('auto', 'Automática'), ('elige', 'El cajero elige'), ('despues', 'Después')])])
                 + preg('¿tres opciones o dos?', 'El contrato propone Automática, El cajero elige y Después. «Después» sirve a la caja de un punto de cobro donde nunca se entrega factura al momento.',
                        'las tres, con «Automática» de fábrica: ninguna caja cambia hasta que alguien lo decida.', 'left:130px;bottom:28px;width:430px'))
# con la empresa apagada (des) el panel se abre sin la sección; con obligatoria (obl) bloqueada
LOG_CFG = (EXTRA + LOG_EMP + lv_cfg.replace("['cfgp', 'conf', 'err', 'obl', 'des']", "['cfgp', 'conf', 'err']")
           + " out.m.cfgp.v = ['cfgp', 'err'].includes(st.m || 'cfgp') ? 'flex' : 'none';")
cuerpo_cfg = head('Cajas y efectivo', 'Redes del Valle · dónde está cada quetzal en efectivo y quién lo tiene', SEL_EMP + TEMA_HINT, 'Ayuda: cajas y certificación al cobrar') + card_cajas
tablero_c('CertCajaAjuste.dc.html', '1 · Ajuste de la caja «Certificación al cobrar»: Automática (de fábrica), El cajero elige (con cómo viene el interruptor) o Después; con la empresa obligatoria las dos últimas bloqueadas y explicadas, con la FEL apagada el ajuste no aparece; 422 al guardar, confirmar «Después» e isla (estados {"m":…}, {"emp":"opc|obl|des"}, {"c":…}, {"def":"on|off"})',
          shell2('fin', ['Finanzas', 'Bancos', 'Cajas y efectivo'], cuerpo_cfg, v_cfg + p_cfg + m_conf + isla_cfg + nota_cfg),
          tlogic({'m': (['no', 'cfgp', 'conf', 'err', 'hecho'], 'cfgp'), 'emp': (['opc', 'obl', 'des'], 'opc'), 'c': (['auto', 'elige', 'despues'], 'elige'), 'def': (['on', 'off'], 'on')}, None, LOG_CFG))

# --- 1b · Ajustes › Factura electrónica: pasar la empresa a obligatoria con cajas que no certifican siempre (422)
NAV_AJ = [('g', 'Empresa y fiscal'), ('i', 'edif', 'Datos de la empresa', ''), ('i', 'escudo', 'Régimen e impuestos', ''), ('i', 'sello', 'Factura electrónica (FEL)', 'on'), ('i', 'tel', 'Contacto y pagos', ''),
          ('g', 'Facturación y cobro'), ('i', 'fac', 'Plantillas de facturación', ''), ('i', 'tag', 'Conceptos y adicionales', ''), ('i', 'caja', 'Cajas y efectivo', ''), ('i', 'libro', 'Reglas de cobro y libro', ''), ('i', 'banco', 'Bancos', '')]
nav_aj = T('''<aside class="isla pan" style="width:270px;flex:0 0 auto;padding:16px 12px;gap:8px"><b style="font-size:18px;padding:0 6px">Ajustes</b><div class="busca" style="height:38px"><i:bus:15>Buscar un ajuste…</div><div class="nav-aj"><<n>></div></aside>''',
             n=''.join((f'<div class="ng">{it[1]}</div>' if it[0] == 'g' else T('<div class="ni <<o>>"><i:<<i>>:16><<t>></div>', o=it[3], i=it[1], t=it[2])) for it in NAV_AJ))
MODOS = [('obl', 'Obligatoria', 'Toda factura se certifica. Las cajas con factura certifican siempre al cobrar.'),
         ('opc', 'Opcional', 'Cada caja decide: al cobrar, el cajero elige o después.'),
         ('des', 'Apagada', 'No se certifica nada.')]
modos = '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">' + ''.join(T('<div class="opc <<o>>"><span class="rd2"></span><div><b><<t>></b><small><<s>></small></div></div>', o='on' if k == 'obl' else '', t=t, s=s_) for k, t, s_ in MODOS) + '</div>'
card_fel = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>></div>
 <div class="sc" style="flex:1;padding:16px 18px;display:flex;flex-direction:column;gap:16px">
  <div><div class="lb">Factura electrónica de Redes del Valle</div><<mo>><div class="ay">Antes: <b>Opcional</b>. Tu régimen la pide obligatoria (régimen sobre utilidades).</div></div>
  <div><div class="lb">Cuándo se certifica una mensualidad</div><div class="in sel" style="max-width:420px">Al cobrar (primero se cobra y después se certifica)</div></div>
  <div class="cd" style="padding:4px 14px;max-width:620px"><<k1>><<k2>><<k3>></div>
 </div>
</section>''', tb=tabs([('aj', 'General'), ('edif', 'Establecimientos'), ('llave', 'Certificador'), ('nota', 'Frases')], 0), mo=modos,
               k1=kv('Certificador', 'INFILE · producción ' + chip('ok', 'check', 'Probado hoy')), k2=kv('Establecimiento por defecto', '1 · Oficina central'), k3=kv('Cajas con factura', '3 · 1 automática, 1 el cajero elige, 1 después'))
FILAS_422 = [('Caja Central', 'Karla Ruiz', CH_ELIGE), ('Caja Mercado', 'Luis Ajú', CH_DESP)]
lst_422 = ''.join(T('<div class="lr" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1.2fr) auto;padding:10px 4px"><div><b><<n>></b><span class="sub2">a cargo de <<a>></span></div><div><<c>></div><button class="btn o sm"><i:rayo:13>Pasar a Automática</button></div>', n=n, a=a, c=chip(*c_)) for n, a, c_ in FILAS_422)
m_422 = modal('m', 'err', 'er', 'x', 'No se cambió a «Obligatoria»',
              alerta('er', 'x', 'Hay 2 cajas que no certifican siempre al cobrar.', 'Con la factura electrónica obligatoria, toda caja con factura certifica al cobrar. Pasa estas cajas a «Automática» y vuelve a guardar.')
              + '<div class="mcd" style="padding:0 12px">' + lst_422 + '</div><div class="m2" style="font-size:12.5px">Las cajas sin factura no cuentan: nunca certifican. Lo que ya está sin certificar sigue en Fiscal › Por certificar.</div>',
              '<span style="flex:1"></span><button class="btn g">Cerrar</button>', 560)
v_422, lv_422 = velo('m', ['err'])
isla_fel = T('<div style="display:{{m.no.v}}"><<i>></div>', i=idn(T('<span class="dt"></span><span>1 cambio sin guardar</span><span class="bt o">Descartar</span><span class="bt p"><i:check:14>Guardar</span>'), ISLA_ST))
nota_fel = notas(pila([('Estados del tablero', 'm', [('no', 'Cambio sin guardar'), ('err', 'Error 422 con las cajas')])]))
cuerpo_fel = T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<n>><div style="flex:1;display:flex;flex-direction:column;gap:10px;min-width:0"><<h>><<c>></div></div>', n=nav_aj,
               h=head('Factura electrónica (FEL)', 'Redes del Valle · qué se certifica en la SAT y con qué certificador', TEMA_HINT, 'Ayuda: factura electrónica'), c=card_fel)
tablero_c('CertCajaModoFel.dc.html', '1 · Ajustes › Factura electrónica: pasar la empresa a «Obligatoria» con cajas que no certifican siempre se rechaza al guardar (422 certificacion_incompatible) con la lista de cajas y «Pasar a Automática» en cada una (estado {"m":"no|err"})',
          shell2('aj', ['Ajustes', 'Empresa y fiscal', 'Factura electrónica (FEL)'], cuerpo_fel, v_422 + m_422 + isla_fel + nota_fel),
          tlogic({'m': (['no', 'err'], 'err')}, None, EXTRA + lv_422))

# --- teléfono del ajuste
mc_cfg = T('''<div style="display:{{pCfg}};flex-direction:column;gap:12px">
 <div style="display:{{pErr}}"><<er>></div>
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center"><i:sello:14>Con factura</button><button class="ts" style="flex:1;justify-content:center"><i:sinfac:14>Sin factura</button></div>
 <<sec>>
</div>
<div style="display:{{p.modo.v}};flex-direction:column;gap:12px">
 <<al422>>
 <div class="mcd"><<l422>></div>
 <span class="m2" style="font-size:12.5px">Las cajas sin factura no cuentan: nunca certifican.</span>
</div>''', er=alerta('er', 'x', 'No se guardó nada.', 'La empresa pasó a factura electrónica obligatoria: esta caja solo puede ser «Automática».'), sec=SEC_CERT,
             al422=alerta('er', 'x', 'No se cambió a «Obligatoria».', 'Hay 2 cajas que no certifican siempre al cobrar. Pásalas a «Automática» y vuelve a guardar.'),
             l422=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<n>></b><<c>></div><span class="m2">a cargo de <<a>></span><button class="btn o sm" style="align-self:flex-start"><i:rayo:13>Pasar a Automática</button></div>', n=n, a=a, c=chip(*c_)) for n, a, c_ in FILAS_422))
acc_mc = T('''<div class="cacc" style="display:{{pCfg}}"><button class="btn o">Cancelar</button><button class="btn p"><i:check:15>Guardar</button></div>''')
isla_mc = T('<div style="display:{{p.hecho.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>Caja Central guardada</span><span class="bt o">Deshacer</span>', '', 'm'))
LOG_MC = (EXTRA + " const p = st.p || 'cfg'; out._emp = p === 'obl' ? 'obl' : (p === 'des' ? 'des' : 'opc'); out._m = p === 'err' ? 'err' : (p === 'despues' ? 'conf' : 'x');" + LOG_EMP
          + " out.pCfg = ['cfg', 'obl', 'des', 'err', 'despues'].includes(p) ? 'flex' : 'none'; out.pErr = p === 'err' ? 'block' : 'none'; if (p === 'despues') { out.oc = { auto: '', elige: '', despues: 'on' }; out.fSubElige = 'none'; }"
          + " out.mt = p === 'modo' ? 'Factura electrónica' : 'Caja Central'; out.ms = p === 'modo' ? 'Ajustes · Redes del Valle' : 'Caja de cobros · Redes del Valle';")
tablero_c('CertCajaAjusteMovil.dc.html', '1 · Ajuste de la caja en el teléfono: las tres opciones, obligatoria bloqueada, apagada sin el ajuste, 422 al guardar, «Después», isla y el 422 al pasar la empresa a obligatoria (estado {"p":"cfg|obl|des|err|despues|hecho|modo"}, {"def":"on|off"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), mc_cfg, acc_mc, 'mas', isla_mc),
          tlogic({'p': (['cfg', 'obl', 'des', 'err', 'despues', 'hecho', 'modo'], 'cfg'), 'c': (['auto', 'elige', 'despues'], 'elige'), 'def': (['on', 'off'], 'on')}, None, LOG_MC), movil=True)


# =====================================================================================
# 2 · COBRAR con el interruptor «Certificar factura (FEL)»
# =====================================================================================
# Cobrar combinado (pedido del PM, 16 dic) con el cambio del PM del 16 dic que reemplaza al anterior: «me refería cuando
# cobrar y aparece el modal de confirmación, en ese paso podemos agregar ese interruptor».
#   · Cobrar es el Cobrar con adjunto aprobado (AdjCobro, AdjCobroMovil): el comprobante (foto o PDF) se queda ahí, con
#     los datos del método (transferencia, depósito o remesa). El indicador de arriba vuelve a ser solo caja, cajero y
#     turno, sin desborde con nombres largos (A4 lo corrige en agente/a4-cobro-fixes).
#   · Al tocar «Cobrar» se abre la CONFIRMACIÓN DEL COBRO (la construye A4 en agente/a4-cobro-fixes): resumen con cliente,
#     facturas, total, método, recibido y vuelto; si hay adjunto, su miniatura con «Comprobante adjunto»; debajo, el
#     interruptor «Certificar factura (FEL)» (empresa opcional + caja «El cajero elige» + permiso). Apagado: motivo
#     opcional con las tres opciones fijas en la misma ventana y «Confirmar cobro sin certificar». Sin interruptor:
#     «La factura se certifica al cobrar» (obligatoria, caja automática o sin el permiso) o «… después» (caja
#     «Después»). FEL apagada: nada. En el teléfono, la confirmación es una hoja que sube desde abajo.
CAJA_L = 'Caja Central de Cobros · Mercado Norte de Chimaltenango'
CAJERO_L = 'Karla Margarita Ruiz Hernández'


def indicador(movil=False):
    """Indicador de la caja y el turno (solo caja, cajero y turno), recortado con «…» y el nombre completo en el globo."""
    return T('''<div class="indc <<mv>>" title="<<cl>> · <<cj>> · turno abierto desde 08:02">
 <span class="indcj"><span class="pt2" aria-hidden="true"></span><span class="indtx"><b class="el"><<cl>></b><small class="el"><<cj>> · abierta 08:02</small></span></span>
</div>''', mv='mv' if movil else '', cl=CAJA_L, cj=CAJERO_L)


def linea_fel(cls, ico, tit, txt):
    """Línea fija de la confirmación cuando no hay interruptor (ícono + texto + color)."""
    return T('<div class="felx <<c>>"><span class="ico <<c>>" style="width:30px;height:30px;border-radius:9px"><i:<<i>>:15></span><div style="min-width:0"><b><<t>></b><small><<x>></small></div></div>', c=cls, i=ico, t=tit, x=txt)


TGL = T('''<div class="tgl {{tgCls}}"><span class="ico {{tgIco}}" style="width:34px;height:34px;border-radius:10px"><i:sello:17></span><div style="flex:1;min-width:0"><b>Certificar factura (FEL)</b><small>{{tgSub}}</small></div><span class="tg {{tgOn}}" role="switch" aria-checked="{{tgAria}}" aria-label="Certificar factura (FEL)" onClick="{{tTg}}"><i></i></span></div>
<div style="display:{{fMot}};flex-direction:column;gap:6px"><div class="lb" style="margin:0">¿Por qué no se certifica? <span class="m2" style="font-weight:500">opcional</span></div>
<div class="chips"><span class="fc {{mo.nopidio.cls}}" onClick="{{mo.nopidio.ir}}">No la pidió</span><span class="fc {{mo.luego.cls}}" onClick="{{mo.luego.ir}}">La certifico luego</span><span class="fc {{mo.nit.cls}}" onClick="{{mo.nit.ir}}">Falta el NIT</span></div></div>''')
FEL_CONF = T('''<div class="felz" style="display:{{felZona}}">
 <div style="display:{{fTg}};flex-direction:column;gap:8px"><<tg>></div>
 <div style="display:{{fAl}}"><<a>></div><div style="display:{{fDesp}}"><<b>></div><div style="display:{{fPerm}}"><<c>></div>
</div>''', tg=TGL,
             a=linea_fel('ok', 'sello', 'La factura se certifica al cobrar', 'El cliente recibe sus facturas de la SAT.'),
             b=linea_fel('wa', 'reloj', 'La factura se certifica después', 'Esta caja no certifica al cobrar: quedan pagadas y sin certificar, y el cliente se lleva su recibo.'),
             c=linea_fel('ok', 'sello', 'La factura se certifica al cobrar', 'Lo eligió la caja. Para decidirlo en cada cobro hace falta el permiso ' + PERM_ELEGIR + '.'))
ADJ_CONF = T('<div style="display:{{fAdj}}"><<f>></div>', f=fr(TH_IMG, 'Comprobante adjunto', '{{cfArch}} · se guarda con el pago', T('<button class="btn g sm"><i:ojo:14>Ver</button>')))
RES_CONF = T('''<div class="res2"><span>Cliente</span><b>José López · CLI-00412</b>
<span>Facturas</span><b>Octubre 2026 · A-1882<br>Noviembre 2026 · A-1940</b>
<span>Método</span><b>{{metConf}}</b>
<span style="display:{{iEfe}}">Recibido</span><b style="display:{{iEfe}}">Q 500.00</b>
<span style="display:{{iEfe}}">Vuelto</span><b style="display:{{iEfe}};color:#15803D">Q 100.00</b>
<span style="color:#0F172A;font-weight:600">Total</span><b style="font-size:18px">Q 400.00</b></div>''')
CONF_BODY = RES_CONF + ADJ_CONF + FEL_CONF
CONF_PIE = '<button class="btn g" onClick="{{m.no.ir}}"><i:izq:15>Volver</button><span style="flex:1"></span><button class="btn v"><i:check:15>{{confTxt}}</button>'
M_CONF = modal('m', 'conf', 'ok', 'cob', 'Confirmar el cobro', CONF_BODY, CONF_PIE, 540)
V_CONF, LV_CONF = velo('m', ['conf'])

_CJ = chip('ok', 'caja', 'Caja 1')
assert _CJ in IZQ
IZQ_C = (IZQ.replace(_CJ, indicador())
         .replace('<div class="busca" style="flex:1;height:44px">', '<div class="busca" style="flex:1 1 150px;min-width:44px;height:44px;overflow:hidden;white-space:nowrap">')
         .replace('<button class="btn o sm"><i:hist:14>Recientes</button>', '<button class="btn o sm" style="flex:0 0 auto"><i:hist:14>Recientes</button>'))
DER_C = DER.replace('<button class="btn v {{cobCls}}"', '<button class="btn v {{cobCls}}" onClick="{{m.conf.ir}}"')
LOG_TG = (" const emp = st.emp || {opc: 'opc', obl: 'obl', des: 'des', efe: 'opc'}[st.esc || 'opc']; const v = emp === 'opc' ? (st.v || 'elige') : 'auto';"
          " const on = emp === 'des' ? false : (v === 'elige' ? (st.t || 'on') === 'on' : v !== 'despues');"
          " out.felZona = emp === 'des' ? 'none' : 'flex'; out.fTg = v === 'elige' ? 'flex' : 'none'; out.fAl = v === 'auto' ? 'block' : 'none'; out.fDesp = v === 'despues' ? 'block' : 'none'; out.fPerm = v === 'sinperm' ? 'block' : 'none';"
          " out.tgOn = on ? 'on' : ''; out.tgAria = on ? 'true' : 'false'; out.tgCls = on ? 'on' : 'off'; out.tgIco = on ? 'ok' : 'wa';"
          " out.tgSub = on ? 'Se manda a la SAT al confirmar: el cliente recibe sus facturas.' : 'No se manda a la SAT ahora. Quedan pagadas y se certifican después desde el pago.';"
          " out.fMot = (v === 'elige' && !on) ? 'flex' : 'none'; out.felOff = emp !== 'des' && v === 'elige' && !on;"
          " out.confTxt = out.felOff ? 'Confirmar cobro sin certificar' : 'Confirmar cobro';"
          " out.tTg = () => this.setState({ t: on ? 'off' : 'on' });")
_MET_EFE = (" if (st.esc === 'efe' && !st.met) { ['efectivo', 'tarjeta', 'transferencia', 'deposito'].forEach((k) => { out.met[k].cls = k === 'efectivo' ? 'on' : ''; out.met[k].v = k === 'efectivo' ? 'flex' : 'none'; }); }")
LOG_CONF_DATOS = (" const _met = st.met || (st.esc === 'efe' ? 'efectivo' : 'deposito'); const _a = st.a || 'listo'; const _ef = _met === 'efectivo';"
                  " out.iEfe = _ef ? 'inline' : 'none'; out.fAdj = (['listo', 'pdf'].includes(_a) && (_met === 'deposito' || _met === 'transferencia')) ? 'block' : 'none';"
                  " out.metConf = {efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia · referencia 55120098', deposito: 'Depósito Banrural · boleta 88213490'}[_met];")
LOG_CC = (_MET_EFE + LOG_COB.replace("const met = st.met || 'deposito';", "const met = st.met || (st.esc === 'efe' ? 'efectivo' : 'deposito');") + LOG_TG + LOG_CONF_DATOS + LV_CONF)
ESC_NOTA = [('opc', 'Opcional · el cajero elige'), ('obl', 'FEL obligatoria'), ('des', 'FEL apagada'), ('efe', 'Efectivo, sin adjunto')]
nota_cob = notas(pila([('Pantalla', 'm', [('no', 'Cobrar'), ('conf', 'Confirmar el cobro')]),
                       ('Cómo conviven (empresa y método)', 'esc', ESC_NOTA),
                       ('Interruptor', 't', [('on', 'Encendido'), ('off', 'Apagado')]),
                       ('Qué ve el cajero (con «Opcional»)', 'v', [('elige', 'El cajero elige'), ('auto', 'Caja automática'), ('despues', 'Caja «Después»'), ('sinperm', 'Sin el permiso')])], 300).replace('right:28px', 'right:478px')
                 + T('<div class="npm" style="left:130px;bottom:28px;width:345px"><b><i:check:14> Cambio del PM (16 dic)</b><div>«me refería cuando cobrar y aparece el modal de confirmación, en ese paso podemos agregar ese interruptor»</div><span class="rec"><i:check:13> El interruptor va en la confirmación del cobro, debajo del resumen; el comprobante se queda en Cobrar y en la confirmación se ve su miniatura.</span></div>'))
tablero_c('CertCajaCobrar.dc.html', '2 · Cobrar combinado (cambio del PM del 16 dic: el interruptor va en la confirmación del cobro): el Cobrar con adjunto aprobado e indicador de caja sin desborde; al tocar «Cobrar», la confirmación con el resumen, la miniatura del comprobante y el interruptor «Certificar factura (FEL)»; apagado, motivo opcional y «Confirmar cobro sin certificar»; obligatoria o caja automática «La factura se certifica al cobrar», caja «Después» «… después», FEL apagada nada (estados {"m":"conf|no"}, {"esc":"opc|obl|des|efe"}, {"t":"on|off"}, {"mo":…}, {"v":"elige|auto|despues|sinperm"}, {"met":…}, {"tp":…}, {"a":…})',
          shell2('dia', ['Día a día', 'Cobrar'], '<div style="display:flex;gap:14px;flex:1;min-height:0">' + IZQ_C + DER_C + '</div>', V_CONF + M_CONF + nota_cob),
          tlogic({'m': (['no', 'conf'], 'conf'), 'esc': (['opc', 'obl', 'des', 'efe'], 'opc'), 't': (['on', 'off'], 'on'), 'mo': (['nada', 'nopidio', 'luego', 'nit'], 'nada'), 'v': (['elige', 'auto', 'despues', 'sinperm'], 'elige'),
                  'met': ([m[0] for m in MET], 'deposito'), 'tp': (['boleta', 'agente', 'remesa'], 'boleta'),
                  'a': (['vacio', 'arrastrar', 'subiendo', 'listo', 'pdf', 'err_tipo', 'err_tamano', 'err_red', 'cobrado'], 'listo')}, None, EXTRA + LOG_CC))

# --- teléfono: Cobrar (AdjCobroMovil con el indicador a lo ancho) y la confirmación como hoja que sube desde abajo
MC_CAMPO = T('''<div style="display:{{mCf}};flex-direction:column;gap:6px">
 <div class="lbx"><div class="lb">Comprobante (foto o PDF)</div><small>Opcional</small></div>
 <<lis>>
</div>''', lis=fr(TH_IMG, 'Foto de la cámara', T('JPG · 1.4 MB · <span style="color:#15803D;font-weight:600"><i:check:12> Lista</span>'), T('<button class="ib" aria-label="Quitar" title="Quitar" style="color:#B91C1C"><i:x:17></button>')))
mcob = T('''<div style="display:flex;flex-direction:column;gap:12px">
 <<ind>>
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Pago completo</button><button class="ts" style="flex:1;justify-content:center">Abono</button></div>
 <div class="acob"><span>A cobrar</span><b class="num" style="font-size:30px">Q 400.00</b></div>
 <div class="met4"><button class="ts {{mEf}}"><i:cob:17>Efectivo</button><button class="ts"><i:tarjeta:17>Tarjeta</button><button class="ts"><i:rayo:17>Transfer.</button><button class="ts {{mDe}}"><i:banco:17>Depósito</button></div>
 <div style="display:{{mCf}};flex-direction:column;gap:12px"><div class="g2"><<bol>><<fe>></div></div>
 <div style="display:{{mEfe}};flex-direction:column;gap:8px"><div class="in" style="border:2px solid #4F46E5;padding:12px 14px"><span style="font-weight:600;color:#4338CA">Recibido</span><b class="num" style="margin-left:auto;font-size:24px">Q 500.00</b></div><div style="text-align:right;font-weight:600;color:#15803D">Cambio: Q 100.00</div></div>
 <<campo>>
</div>''', ind=indicador(True), bol=campo2('Número de boleta', '88213490', True), fe=campo2('Fecha', '16/12/2026', True), campo=MC_CAMPO)
HOJA = T('''<div class="velo2" style="display:{{m.conf.v}};z-index:11"></div>
<div class="hoja" role="dialog" aria-label="Confirmar el cobro" style="display:{{m.conf.v}}">
 <span class="grip" aria-hidden="true"></span>
 <div style="display:flex;align-items:center;gap:10px"><span class="ico ok" style="width:38px;height:38px;border-radius:12px"><i:cob:18></span><b style="font-size:17px;flex:1">Confirmar el cobro</b><button class="ib" aria-label="Cerrar" onClick="{{m.no.ir}}"><i:cerrar:17></button></div>
 <div class="hsc"><<b>></div>
 <div style="display:flex;gap:8px"><button class="btn o" style="flex:0 0 auto;height:48px" onClick="{{m.no.ir}}">Volver</button><button class="btn v" style="flex:1;justify-content:center;height:48px"><i:check:15>{{confTxt}}</button></div>
</div>''', b=CONF_BODY.replace('{{cfArch}}', 'Foto de la cámara'))
acc_mcob = T('<div class="cacc" style="display:{{m.no.v}}"><button class="btn v" onClick="{{m.conf.ir}}"><i:cob:15>Cobrar Q 400.00</button></div>')
LOG_MCOB = (EXTRA + LOG_TG + LOG_CONF_DATOS.replace("st.met ||", "(st.esc === 'efe' ? 'efectivo' : 'deposito') ||").replace("const _a = st.a || 'listo';", "const _a = 'listo';")
            + " const ef = st.esc === 'efe'; out.mCf = ef ? 'none' : 'flex'; out.mEfe = ef ? 'flex' : 'none'; out.mEf = ef ? 'on' : ''; out.mDe = ef ? '' : 'on';"
            " out.ms = (ef ? 'Efectivo' : 'Depósito') + ' · 2 facturas';")
tablero_c('CertCajaCobrarMovil.dc.html', '2 · Cobrar combinado en el teléfono (cambio del PM del 16 dic): Cobrar con el indicador de caja a lo ancho y la foto del comprobante; al tocar «Cobrar», la confirmación sube desde abajo como hoja con el resumen, la miniatura del comprobante y el interruptor «Certificar factura (FEL)» o su línea fija (estado {"m":"conf|no"}, {"esc":"opc|obl|des|efe"}, {"t":"on|off"}, {"mo":…}, {"v":"elige|auto|despues|sinperm"})',
          mfr(cab_m('Cobrar a José López', '{{ms}}'), mcob, acc_mcob, 'cob', HOJA),
          tlogic({'m': (['no', 'conf'], 'conf'), 'esc': (['opc', 'obl', 'des', 'efe'], 'opc'), 't': (['on', 'off'], 'on'), 'mo': (['nada', 'nopidio', 'luego', 'nit'], 'nopidio'), 'v': (['elige', 'auto', 'despues', 'sinperm'], 'elige')}, None, LOG_MCOB), movil=True)


# =====================================================================================
# 3 · RECIBO Y FICHA DEL PAGO: «Certificar ahora» con sus estados
# =====================================================================================
S_IDS = (['sin', 'cert', 'ok', 'error', 'cola', 'lect'], 'sin')
S_NOTA = [('sin', 'Sin certificar'), ('cert', 'Certificando'), ('ok', 'Certificada'), ('error', 'Error de la SAT'), ('cola', 'En cola'), ('lect', 'Sin permiso')]
LOG_S = (" const s = st.s || 'sin'; out.sChip = {sin: 'a', cert: 'b', ok: 'c', error: 'd', cola: 'e', lect: 'a'}[s];"
         " ['a', 'b', 'c', 'd', 'e'].forEach((k) => { out['ch_' + k] = out.sChip === k ? 'inline-flex' : 'none'; });"
         " out.fSin = s === 'sin' ? 'flex' : 'none'; out.fCert = s === 'cert' ? 'flex' : 'none'; out.fOk = s === 'ok' ? 'flex' : 'none'; out.fErr = s === 'error' ? 'flex' : 'none'; out.fCola = s === 'cola' ? 'flex' : 'none'; out.fLect = s === 'lect' ? 'flex' : 'none';"
         " out.fRec = s === 'ok' ? 'none' : 'block'; out.fFac = s === 'ok' ? 'block' : 'none'; out.tRec = s === 'ok' ? '' : 'on'; out.tFac = s === 'ok' ? 'on' : ''; out.facDis = s === 'ok' ? '' : 'opacity:.5;cursor:not-allowed';"
         " out.f1 = {sin: 'a', cert: 'b', ok: 'c', error: 'c', cola: 'e', lect: 'a'}[s]; out.f2 = {sin: 'a', cert: 'b', ok: 'c', error: 'd', cola: 'e', lect: 'a'}[s];"
         " ['a', 'b', 'c', 'd', 'e'].forEach((k) => { out['x1_' + k] = out.f1 === k ? 'inline-flex' : 'none'; out['x2_' + k] = out.f2 === k ? 'inline-flex' : 'none'; });")


def chip_s(pref):
    """Estado SAT de una factura según el estado s (variantes a…e)."""
    ch = {'a': chip(*SIN_CERT), 'b': T('<span class="b nf"><span class="spin" style="width:12px;height:12px;border-width:2px"></span>Certificando…</span>'), 'c': chip(*CERT_OK), 'd': chip(*RECH), 'e': chip(*EN_COLA)}
    return ''.join(T('<span style="display:{{<<p>>_<<k>>}}"><<c>></span>', p=pref, k=k, c=v) for k, v in ch.items())


FEL_BLOQUE = T('''<div class="felb">
 <div class="fh"><span class="ico nf" style="width:34px;height:34px;border-radius:10px"><i:sello:17></span><div style="flex:1;min-width:0"><b style="font-size:15px">Factura electrónica (FEL)</b><div class="m2">2 facturas de este pago</div></div><<chs>></div>
 <div><div class="dte"><span><b>Octubre 2026</b> · A-1882</span><span><<c1>></span></div><div class="dte"><span><b>Noviembre 2026</b> · A-1940</span><span><<c2>></span></div></div>
 <div style="display:{{fSin}};flex-direction:column;gap:10px">
  <span class="m2" style="font-size:12.5px;line-height:1.5">Se cobró sin certificar. Karla Ruiz eligió: «No la pidió». El cliente tiene su recibo; la factura se le entrega cuando se certifique.</span>
  <div class="solo-esc" style="display:flex;gap:8px;align-items:center"><button class="btn p"><i:sello:15>Certificar ahora</button><span class="m2">Se mandan las 2 a la SAT.</span></div>
 </div>
 <div style="display:{{fCert}};gap:10px;align-items:center"><span class="spin"></span><span class="m2" style="font-size:12.5px;line-height:1.5"><b style="color:#0F172A">Certificando 2 facturas…</b> Tarda unos segundos. Puedes seguir cobrando: termina sola y aparece aquí.</span></div>
 <div style="display:{{fOk}};flex-direction:column;gap:8px">
  <div class="res2"><span>A-1882</span><b>Serie 4F2A1C22 · N.º 1844201</b><span>A-1940</span><b>Serie 4F2A1C22 · N.º 1844202</b><span>Certificó</span><b>Karla Ruiz · hoy 10:47</b></div>
  <div class="solo-esc" style="display:flex;gap:8px"><button class="btn o sm"><i:imp:13>Imprimir facturas</button><button class="btn o sm"><i:chat:13>Enviar por WhatsApp</button></div>
 </div>
 <div style="display:{{fErr}};flex-direction:column;gap:10px">
  <<err>>
  <div class="solo-esc" style="display:flex;gap:8px"><button class="btn o sm"><i:edit:13>Corregir el NIT de José</button><button class="btn p sm"><i:refresh:13>Reintentar</button></div>
 </div>
 <div style="display:{{fCola}};flex-direction:column;gap:8px"><<cola>></div>
 <div style="display:{{fLect}};flex-direction:column;gap:8px"><<lect>></div>
</div>''', chs='', c1=chip_s('x1'), c2=chip_s('x2'),
               err=alerta('er', 'x', 'La SAT rechazó la factura A-1940.', 'Dice: «El NIT del receptor no existe (4521789-0)». A-1882 sí quedó certificada. Corrige el NIT y vuelve a intentar; el cobro no cambia.'),
               cola=alerta('cy', 'refresh', 'El certificador no responde ahora.', 'Las 2 facturas están en la cola y se certifican solas en cuanto vuelva (siguiente intento 10:52). El cobro ya está guardado.', '<button class="btn o sm" style="flex:0 0 auto">Ver la cola</button>'),
               lect=alerta('ne', 'ojo', 'Sin certificar.', 'Para certificarla hace falta el permiso ' + PERM_CERT + '. Contabilidad la ve en Fiscal › Por certificar.'))
TK_REC = T('''<div class="tkt"><div style="text-align:center"><b style="font-size:13px">REDES DEL VALLE</b><br>Redes del Valle, S.A.<br>NIT 8123456-7<br>4.ª av. 3-20 zona 1, Chimaltenango</div>
<hr><div style="text-align:center"><b style="font-size:13px">RECIBO DE COBRO</b><br>Recibo R-009581</div><hr>
<div class="r2"><span>Fecha</span><span>16/12/2026 10:42</span></div><div class="r2"><span>Cliente</span><span>José López</span></div><div class="r2"><span>Caja</span><span>Caja Central</span></div><div class="r2"><span>Cobró</span><span>Karla Ruiz</span></div>
<hr><div class="r2"><span>Octubre 2026 · A-1882</span><span>200.00</span></div><div class="r2"><span>Noviembre 2026 · A-1940</span><span>200.00</span></div><hr>
<div class="r2"><b>TOTAL PAGADO Q</b><b>400.00</b></div><div class="r2"><span>Depósito Banrural</span><span>400.00</span></div><div class="r2"><span>Boleta</span><span>88213490</span></div>
<hr><div style="text-align:center">Su factura electrónica se entrega<br>cuando se certifique en la SAT.<br>Guarde este recibo.</div></div>''')
TK_FAC = T('''<div class="tkt"><div style="text-align:center"><b style="font-size:13px">REDES DEL VALLE</b><br>NIT 8123456-7<br>Establecimiento 1 · Oficina central</div><hr>
<div class="r2"><span>FACTURA</span><b>Serie 4F2A1C22</b></div><div class="r2"><span>Número</span><span>1844201</span></div><div class="r2"><span>Fecha</span><span>16/12/2026</span></div><div>José López · NIT 4521789-0</div><hr>
<div class="r2"><span>Internet Casa · oct 2026</span><span>200.00</span></div><hr><div class="r2"><b>TOTAL Q</b><b>200.00</b></div><div class="r2"><span>Pagado</span><span>200.00</span></div><hr>
<div style="font-size:10px;word-break:break-all">Autorización: 4F2A1C22-B7E0-4E1D-9A55-0C12D4E6A901</div><div style="text-align:center;margin-top:6px"><span class="qr"></span><br>Certificador: INFILE</div></div>''')
rec_izq = T('''<section class="isla pan" style="flex:1;padding:18px 20px;gap:12px">
 <div style="display:flex;gap:12px;align-items:center"><span class="ico ok" style="width:46px;height:46px;border-radius:14px"><i:check:22></span><div style="flex:1"><b style="font-size:19px">Cobro registrado · Recibo R-009581</b><div class="m2">hoy 10:42 · Karla Ruiz · Caja Central</div></div></div>
 <div class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>></div>
 <<fel>>
 <span style="flex:1"></span>
 <div style="display:flex;gap:8px"><button class="btn o"><i:cob:15>Nuevo cobro</button><button class="btn o"><i:user:15>Ir al cliente</button></div>
</section>''', k1=kv('Cliente', '<b>José López</b> · CLI-00412 · NIT 4521789-0'), k2=kv('Pagó', '<b class="num">Q 400.00</b> por depósito · boleta 88213490'), k3=kv('Facturas', chip('ok', 'check', 'Pagadas · 2')) + kv('Comprobante', T('<span style="display:inline-flex;gap:6px;align-items:center"><i:clip:13>boleta-88213490.jpg <button class="lnk">Ver</button></span>')), fel=FEL_BLOQUE)
rec_der = T('''<section class="isla pan" style="width:520px;flex:0 0 auto">
 <div class="ph2"><i:imp:18><b style="font-size:16px;flex:1">Imprimir</b><div class="segb"><button class="ts {{tRec}}"><i:recibo:14>Recibo</button><button class="ts {{tFac}}" style="{{facDis}}" title="Se imprime cuando esté certificada"><i:sello:14>Factura</button></div></div>
 <div class="sc" style="flex:1;display:flex;justify-content:center;align-items:flex-start;padding:18px;background:#F8FAFC">
  <div style="display:{{fRec}}"><<a>></div><div style="display:{{fFac}}"><<b>></div>
 </div>
 <div class="pf"><span class="m2" style="flex:1">La caja imprime en ticket de 80 mm <button class="lnk">Cambiar</button></span><button class="btn p sm"><i:imp:14>Imprimir</button></div>
</section>''', a=TK_REC, b=TK_FAC)
isla_rec = T('<div style="display:{{s.ok.v}}"><<i>></div>', i=idn(T('<span class="ok"><i:check:16></span><span>2 facturas certificadas en la SAT</span><span class="bt o"><i:imp:14>Imprimir</span>'), ISLA_ST))
nota_rec = notas(pila([('Factura electrónica', 's', S_NOTA)])
                 + preg('¿quién puede «Certificar ahora»?', 'Es la misma acción de hoy (facturas.certificar) con su permiso ' + PERM_CERT + '.',
                        'darle ese permiso también a los cajeros que tienen ' + PERM_ELEGIR + ': quien decide no certificar puede corregirlo en el momento si el cliente cambia de idea.', 'left:130px;bottom:28px;width:430px'))
cuerpo_rec = T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<a>><<b>></div>', a=rec_izq, b=rec_der)
tablero_c('CertCajaRecibo.dc.html', '3 · Cobro registrado y su recibo: «Certificar ahora» mientras las facturas no estén certificadas (permiso «Certificar facturas»), con certificando, certificada (se imprime la factura), rechazada por la SAT con «Reintentar», en cola y sin permiso (estado {"s":"sin|cert|ok|error|cola|lect"})',
          shell2('fac', ['Día a día', 'Cobrar', 'Recibo R-009581'], cuerpo_rec, isla_rec + nota_rec),
          tlogic({'s': S_IDS}, None, EXTRA + LOG_S))

# --- ficha del pago (Facturación › Pagos)
PAGOS = [('R-009581', 'hoy 10:42', 'José López', 'CLI-00412', 'Caja Central', 'Karla Ruiz', 'Q 400.00', 'var', True),
         ('R-009580', 'hoy 10:31', 'Hotel Las Palmas', 'C-000877', 'Caja Central', 'Karla Ruiz', 'Q 1,350.00', CERT_OK, False),
         ('R-009579', 'hoy 10:05', 'Juan Pérez', 'C-000220', 'Caja Mercado', 'Luis Ajú', 'Q 250.00', SIN_CERT, False),
         ('R-009578', 'hoy 09:58', 'Ferretería El Clavo', 'C-001102', 'Caja Zona 4', 'José Tum', 'Q 600.00', RECH, False),
         ('R-009577', 'hoy 09:40', 'Marta Gómez', 'C-000301', 'Ventanilla interna', 'Karla Ruiz', 'Q 250.00', ('ne', 'sinfac', 'No va a la SAT · recibo'), False),
         ('R-009576', 'hoy 09:12', 'Luis Tum', 'C-000118', 'Caja Zona 4', 'José Tum', 'Q 300.00', CERT_OK, False)]
CPG = '96px 86px minmax(0,1.4fr) minmax(0,1.3fr) 110px minmax(0,1.3fr)'
filas_pg = ''.join(T('<div class="lr <<on>>" style="grid-template-columns:<<c>>"><b class="mnum"><<n>></b><span class="m2"><<f>></span><div style="min-width:0"><b class="el" style="display:block"><<cl>></b><span class="sub2"><<cc>></span></div><div style="min-width:0"><span class="el" style="display:block"><<ca>></span><span class="sub2"><<u>></span></div><b class="num r"><<m>></b><div><<e>></div></div>',
                     on='on' if sel else '', c=CPG, n=n, f=f, cl=cl, cc=cc, ca=ca, u=u, m=m, e=(chip_s('x2') if e == 'var' else chip(*e))) for n, f, cl, cc, ca, u, m, e, sel in PAGOS)
card_pg = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><<flt>></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Pago</span><span>Fecha</span><span>Cliente</span><span>Caja</span><span class="r">Monto</span><span>SAT</span></div>
 <div class="sc" style="flex:1"><<f>></div>
 <div class="pf m2" style="font-size:12.5px"><i:info:14>«SAT» dice si las facturas de cada pago ya están certificadas.</div>
</section>''', tb=tabs([('cob', 'Pagos'), ('devolver', 'Devoluciones de saldo'), ('flecha', 'Reasignaciones')], 0), c=CPG, f=filas_pg,
              flt=T('<span class="sgm"><span class="on">Todos</span><span>Sin certificar <b>4</b></span><span>Rechazadas <b>1</b></span></span>'))
ADJ_PAGO = T('''<div class="secc"><div class="tt"><i:clip:15>Comprobante<span style="flex:1"></span><span class="sub2" style="margin:0">{{adjSub}}</span></div>
 <div style="display:{{adj.con.v}};flex-direction:column;gap:8px"><<con>></div>
 <div style="display:{{adj.sin.v}};flex-direction:column;gap:10px"><<sin>></div>
</div>''', con=fr(TH_IMG, 'boleta-88213490.jpg', 'JPG · 1.8 MB · lo subió Karla Ruiz al cobrar', B_VER + T('<button class="btn g sm"><i:bajar:14>Descargar</button>')),
            sin=T('<div style="display:flex;gap:10px;align-items:center"><span class="ico ne" style="width:36px;height:36px;border-radius:12px"><i:clip:16></span><div style="flex:1"><b>Este pago no tiene comprobante</b><span class="sub2">Se puede agregar la foto o el PDF ahora; queda en la bitácora con tu nombre.</span></div></div><button class="btn o sm" style="align-self:flex-start"><i:subir2:14>Agregar comprobante</button>'))
pg_body = T('''<div class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>><<k4>></div><<adj>><<fel>>''', adj=ADJ_PAGO,
            k1=kv('Cliente', '<b>José López</b> · CLI-00412 · NIT 4521789-0'), k2=kv('Monto', '<b class="num">Q 400.00</b> · depósito Banrural · boleta 88213490'), k3=kv('Caja', 'Caja Central · Karla Ruiz'), k4=kv('Fecha', 'hoy 10:42'), fel=FEL_BLOQUE)
p_pg = lado('m', 'si', 'cob', 'ok', 'Recibo R-009581', 'José López · hoy 10:42', pg_body,
            '<button class="btn o sm"><i:recibo:13>Recibo</button><span style="flex:1"></span><button class="btn r sm"><i:x:13>Anular pago</button>', 500)
v_pg, lv_pg = velo('m', ['si'])
nota_pg = notas(pila([('Factura electrónica', 's', S_NOTA), ('Comprobante adjunto', 'adj', [('con', 'Con comprobante'), ('sin', 'Sin comprobante')]), ('Ficha', 'm', [('si', 'Ficha abierta'), ('no', 'Solo la lista')])]))
tablero_c('CertCajaPago.dc.html', '3 · Facturación › Pagos: columna «SAT» y filtro «Sin certificar»; la ficha del pago junta el comprobante adjunto (Ver y Descargar, o «Agregar comprobante» si no tiene) y el bloque «Factura electrónica (FEL)» con «Certificar ahora» y sus estados (estado {"s":…}, {"adj":"con|sin"}, {"m":"si|no"})',
          shell2('fac', ['Facturación', 'Pagos'], head('Pagos', 'Redes del Valle · lo que se cobró, en qué caja y si ya está en la SAT', SEL_EMP + TEMA_HINT, 'Ayuda: pagos') + card_pg, v_pg + p_pg + nota_pg),
          tlogic({'s': S_IDS, 'adj': (['con', 'sin'], 'con'), 'm': (['no', 'si'], 'si')}, None, EXTRA + LOG_S + lv_pg + " out.adjSub = (st.adj || 'con') === 'con' ? 'depósito · boleta 88213490' : 'opcional';"))

# --- teléfono del recibo
mrec = T('''<div class="kpi2" style="flex:0 0 auto;flex-direction:row;align-items:center;gap:12px"><span class="ico ok" style="width:40px;height:40px"><i:check:20></span><div><b style="font-size:20px">Q 400.00</b><div class="m2">depósito · boleta 88213490</div></div></div>
<div class="mcd" style="padding:4px 14px"><<k1>><<k2>></div>
<<fel>>''', k1=kv('Cliente', 'José López · NIT 4521789-0'), k2=kv('Caja', 'Caja Central · Karla Ruiz') + kv('Comprobante', T('<span style="display:inline-flex;gap:6px;align-items:center"><i:clip:13>Foto de la boleta <button class="lnk">Ver</button></span>')), fel=FEL_BLOQUE)
acc_mrec = T('''<div class="cacc" style="display:{{fSin}}"><button class="btn o"><i:imp:15>Recibo</button><button class="btn p"><i:sello:15>Certificar ahora</button></div>
<div class="cacc" style="display:{{fErr}}"><button class="btn o"><i:edit:15>Corregir NIT</button><button class="btn p"><i:refresh:15>Reintentar</button></div>
<div class="cacc" style="display:{{fOk}}"><button class="btn p"><i:imp:15>Imprimir facturas</button></div>''')
isla_mrec = T('<div style="display:{{s.ok.v}}"><<i>></div>', i=idn('<span class="ok"><i:check:15></span><span>2 facturas certificadas</span>', '', 'm'))
tablero_c('CertCajaReciboMovil.dc.html', '3 · Cobro registrado en el teléfono: el bloque de la factura electrónica con «Certificar ahora» fijo abajo y sus estados (estado {"s":"sin|cert|ok|error|cola|lect"})',
          mfr(cab_m('Recibo R-009581', 'José López · hoy 10:42'), mrec, acc_mrec, 'cob', isla_mrec),
          tlogic({'s': S_IDS}, None, EXTRA + LOG_S), movil=True)


# =====================================================================================
# 4 · FISCAL › POR CERTIFICAR (reporte y alerta) y el cierre de caja
# =====================================================================================
EDAD_COL = ['#FDBA74', '#FB923C', '#EA580C', '#9A3412']   # antigüedad en naranjas (gráficas aprobadas 11 dic)
EDADES = [('0 a 7 días', 'Q 3,180.00', 11), ('8 a 15', 'Q 1,980.00', 6), ('16 a 30', 'Q 920.00', 4), ('más de 30', 'Q 400.00', 2)]
kpis_p = T('''<div class="kpis" style="display:{{okF}}">
 <div class="kpi2"><span><i:reloj:14>Cobrado sin certificar</span><b>Q 6,480.00</b><span>23 facturas de 19 cobros</span></div>
 <div class="kpi2"><span><i:sello:14>IVA que espera</span><b>Q 694.29</b><span>no entra a la declaración hasta certificar</span></div>
 <div class="kpi2"><span><i:alerta:14>La más vieja</span><b style="color:#B45309">34 días</b><span>Caja Mercado · cobrada el 12 nov</span></div>
 <div class="kpi2"><span><i:cal:14>Cobradas en noviembre</span><b style="color:#B45309">6</b><span>Q 1,320.00 · su mes ya cerró</span></div>
</div>''')
edad = T('''<div style="display:{{okF}};flex-direction:column;gap:6px;padding:0 18px 12px;flex:0 0 auto"><div class="edad"><<b>></div><div class="leyb"><<l>></div></div>''',
         b=''.join(f'<i style="background:{EDAD_COL[i]};grid-column:span 1;opacity:1"></i>' for i in range(4)),
         l=''.join(f'<span><i style="background:{EDAD_COL[i]}"></i>{t} · <b>{m}</b> · {n}</span>' for i, (t, m, n) in enumerate(EDADES)))
POR_CAJA = [('Caja Central', 'El cajero elige', CH_ELIGE, '12', 'Q 3,480.00', 'Q 372.86', ['7', '3', '2', '—'], '22 días'),
            ('Caja Mercado', 'Después', CH_DESP, '9', 'Q 2,400.00', 'Q 257.14', ['3', '3', '1', '2'], '34 días'),
            ('Caja Zona 4', 'Automática · la SAT rechazó', CH_AUTO, '2', 'Q 600.00', 'Q 64.29', ['1', '—', '1', '—'], '18 días')]
POR_CAJERO = [('Karla Ruiz', 'Caja Central', '10', 'Q 2,880.00', 'Q 308.57', '10 de 148 cobros', 'wa', '7 %', '«No la pidió» 8 · «La certifico luego» 2'),
              ('Luis Ajú', 'Caja Mercado', '9', 'Q 2,400.00', 'Q 257.14', 'caja «Después»', '', '—', 'la caja no certifica al cobrar'),
              ('Marta Gómez', 'Caja Central', '2', 'Q 600.00', 'Q 64.29', '2 de 61 cobros', '', '3 %', '«Falta el NIT» 2'),
              ('José Tum', 'Caja Zona 4', '2', 'Q 600.00', 'Q 64.29', 'rechazadas por la SAT', '', '—', 'NIT que no existe · 2')]
FACT_P = [(True, 'A-1940', 'José López', 'Caja Central · Karla Ruiz', '1 día', 'Q 200.00', '«No la pidió»', SIN_CERT, False),
          (True, 'A-1882', 'José López', 'Caja Central · Karla Ruiz', '1 día', 'Q 200.00', '«No la pidió»', SIN_CERT, False),
          (True, 'A-1871', 'Juan Pérez', 'Caja Mercado · Luis Ajú', '3 días', 'Q 250.00', 'caja «Después»', SIN_CERT, False),
          (False, 'A-1790', 'Ferretería El Clavo', 'Caja Zona 4 · José Tum', '18 días', 'Q 300.00', 'NIT que no existe', RECH, False),
          (True, 'A-1702', 'Hotel Posada', 'Caja Central · Karla Ruiz', '22 días', 'Q 450.00', '«La certifico luego»', SIN_CERT, False),
          (True, 'A-1655', 'Carlos Ajú', 'Caja Mercado · Luis Ajú', '34 días', 'Q 200.00', 'caja «Después»', SIN_CERT, True),
          (True, 'A-1650', 'Rosa Ixcot', 'Caja Mercado · Luis Ajú', '34 días', 'Q 200.00', 'caja «Después»', SIN_CERT, True)]
CPC = 'minmax(0,1.5fr) 70px 110px 96px 46px 46px 46px 46px 84px 104px'
CPO = 'minmax(0,1.3fr) 70px 110px 96px minmax(0,1.2fr) minmax(0,1.6fr) 104px'
CPF = '24px 76px minmax(0,1.2fr) minmax(0,1.4fr) 74px 96px minmax(0,1.1fr) minmax(0,1.2fr)'
CERT_BTN = '<button class="btn o sm" style="display:{{pmB}}"><i:sello:13>Certificar</button>'
f_caja = ''.join(T('''<div class="lr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><<ch>></div><b class="num r"><<f>></b><b class="num r"><<t>></b><span class="num r m2"><<iv>></span><<ed>><span class="r" style="color:<<cv>>"><<v>></span><<btn>></div>''',
                   c=CPC, n=n, ch=chip(*ch), f=f, t=t, iv=iv, ed=''.join(f'<span class="num r">{x}</span>' for x in ed), cv='#B45309' if v.startswith('3') else '#64748B', v=v, btn=CERT_BTN) for n, s_, ch, f, t, iv, ed, v in POR_CAJA)
tot_caja = T('<div class="lr tot" style="grid-template-columns:<<c>>"><b>Total</b><b class="num r">23</b><b class="num r">Q 6,480.00</b><b class="num r">Q 694.29</b><<ed>><span></span><span></span></div>', c=CPC, ed=''.join(f'<b class="num r">{x}</b>' for x in ['11', '6', '4', '2']))
f_cajero = ''.join(T('''<div class="lr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="sub2"><<ca>></span></div><b class="num r"><<f>></b><b class="num r"><<t>></b><span class="num r m2"><<iv>></span><div><span class="pct <<pc>>"><<p>></span><span class="sub2"><<de>></span></div><span class="m2 el"><<mo>></span><<btn>></div>''',
                     c=CPO, n=n, ca=ca, f=f, t=t, iv=iv, de=de, pc=pc, p=p, mo=mo, btn=CERT_BTN) for n, ca, f, t, iv, de, pc, p, mo in POR_CAJERO)
f_fact = ''.join(T('''<div class="lr <<sel>>" style="grid-template-columns:<<c>>"><<ck>><b class="mnum"><<n>></b><span class="el"><<cl>></span><span class="el m2"><<ca>></span><span class="num r" style="color:<<cd>>;font-weight:<<fw>>"><<d>></span><b class="num r"><<m>></b><span class="el m2"><<mo>></span><div><<e>></div></div>''',
                 sel='on' if on else '', c=CPF, ck=ck(on), n=n, cl=cl, ca=ca, d=d, cd='#B45309' if viejo else 'inherit', fw='700' if viejo else '400', m=m, mo=mo, e=chip(*e)) for on, n, cl, ca, d, m, mo, e, viejo in FACT_P)
cab_caja = T('<div class="lh" style="grid-template-columns:<<c>>"><span>Caja</span><span class="r">Facturas</span><span class="r">Total</span><span class="r">IVA</span><span class="r">0–7</span><span class="r">8–15</span><span class="r">16–30</span><span class="r">+30</span><span class="r">Más vieja</span><span></span></div>', c=CPC)
cab_cajero = T('<div class="lh" style="grid-template-columns:<<c>>"><span>Cajero</span><span class="r">Facturas</span><span class="r">Total</span><span class="r">IVA</span><span>Cuántas no certificó</span><span>Motivos que eligió</span><span></span></div>', c=CPO)
cab_fact = T('<div class="lh" style="grid-template-columns:<<c>>"><span></span><span>Factura</span><span>Cliente</span><span>Caja y cajero</span><span class="r">Días</span><span class="r">Total</span><span>Por qué</span><span>SAT</span></div>', c=CPF)
vistas = T('''<div style="display:{{g.caja.v}};flex-direction:column;min-height:0;flex:1"><<a1>><div class="sc" style="flex:1"><<a2>><<a3>></div></div>
<div style="display:{{g.cajero.v}};flex-direction:column;min-height:0;flex:1"><<b1>><div class="sc" style="flex:1"><<b2>></div></div>
<div style="display:{{g.facturas.v}};flex-direction:column;min-height:0;flex:1"><<c1>><div class="sc" style="flex:1"><<c2>></div></div>''',
           a1=cab_caja, a2=f_caja, a3=tot_caja, b1=cab_cajero, b2=f_cajero, c1=cab_fact, c2=f_fact)
CUADRE = T('''<div style="display:{{okF}};padding:12px 18px;border-top:1px solid #EEF0F5;flex-direction:column;gap:8px;flex:0 0 auto">
 <div style="display:flex;align-items:center;gap:8px"><b style="font-size:13px">Cuadre con el libro</b><span class="m2">· cuenta 2.1.11 IVA por certificar, al día de hoy</span><span style="flex:1"></span><span style="display:{{cu.ok.v}}"><<ok>></span><span style="display:{{cu.desc.v}}"><<ds>></span><button class="lnk">Ver la cuenta en el libro</button></div>
 <div class="cuad"><div class="kpi2"><span>IVA de lo cobrado sin certificar</span><b>Q 694.29</b></div><span class="op2">+</span><div class="kpi2"><span>IVA de avisos de cobro aún sin pagar</span><b>Q 18,230.40</b></div><span class="op2">=</span><div class="kpi2"><span>Saldo de 2.1.11 en el libro</span><b>{{saldo}}</b></div><span></span></div>
 <div style="display:{{cu.desc.v}}"><<dsal>></div>
</div>''', ok=chip('ok', 'check', 'Cuadra'), ds=chip('er', 'x', 'No cuadra por Q 16.07'),
           dsal=alerta('er', 'x', 'El libro tiene Q 16.07 de más en 2.1.11.', 'Suele ser una nota de crédito interna sin su parte de IVA. Mientras no cuadre, el cierre de diciembre queda detenido (revisión de cierre).', '<button class="btn o sm" style="flex:0 0 auto">Ver la diferencia</button>'))
AL_FISCAL = alerta('wa', 'sello', '23 facturas cobradas siguen sin certificar · Q 6,480.00.', 'Su IVA (Q 694.29) no entra a la declaración hasta certificarlas. 6 son de noviembre, un mes que ya cerró.', '<button class="btn o sm" style="flex:0 0 auto;display:{{pmB}}"><i:sello:13>Certificar las 23</button>')
card_p = T('''<section class="isla pan" style="flex:1;position:relative">
 <div class="ph2"><<tb>><span style="flex:1"></span><<sg>></div>
 <div style="display:{{okF}};padding:12px 18px;gap:10px;align-items:center;flex:0 0 auto"><div class="busca" style="width:280px;height:36px"><i:bus:15>Factura, cliente, caja o cajero…</div><span class="selp"><i:cal:15>Cobradas hasta hoy<i:ab:13></span><span style="flex:1"></span><span class="m2">Plazo para certificar: por confirmar con el contador</span></div>
 <<lec>><<k>><<ed>>
 <div style="display:{{e.ok.v}};flex-direction:column;flex:1;min-height:0"><<v>></div>
 <div style="display:{{e.cargando.v}};flex-direction:column;flex:1;min-height:0" aria-busy="true"><<sk>></div>
 <div style="display:{{e.vacio.v}};flex-direction:column;flex:1;min-height:0"><<va>></div>
 <div style="display:{{e.error.v}};flex-direction:column;flex:1;min-height:0;padding:4px 18px 16px"><<er>></div>
 <<cu>>
</section>''', tb=tabs([('cal', 'Calendario'), ('doc', 'Declaraciones'), ('rayo', 'Consejos', 3), ('sello', 'Por certificar', 23, 'rj')], 3),
              sg=sgmi('g', [('caja', 'Por caja'), ('cajero', 'Por cajero'), ('facturas', 'Facturas')]),
              lec=lectura('Certificar necesita el permiso ' + PERM_CERT + '. Puedes ver el reporte.'), k=kpis_p, ed=edad, v=vistas, sk=sk_filas(CPC, 6),
              va=vacio('sello', 'Todo lo cobrado está certificado', 'Cuando un cobro quede sin certificar (porque el cajero lo eligió, la caja certifica después o la SAT lo rechazó), aparece aquí con sus días.'),
              er=alerta('er', 'x', 'No se pudo leer lo pendiente de certificar.', 'El servidor no respondió (503). No se muestra ningún total hasta leerlo.', ACC_RETRY), cu=CUADRE)
m_lote = modal('m', 'lote', 'nf', 'sello', '¿Certificar las 12 facturas de Caja Central?',
               res2([('Facturas', '12 · Q 3,480.00'), ('IVA que pasa a la declaración', 'Q 372.86 · de diciembre'), ('La más vieja', 'A-1702 · 22 días')])
               + '<div class="pn" style="flex-direction:row;gap:10px;align-items:flex-start"><i:info:15><span style="font-size:12.5px;line-height:1.5">Se mandan a la SAT ahora. Las que la SAT rechace se quedan aquí con el motivo para corregirlas.</span></div>',
               '<span style="flex:1"></span><button class="btn g">Cancelar</button><button class="btn p"><i:sello:15>Certificar 12</button>')
v_lote, lv_lote = velo('m', ['lote'])
isla_p = T('''<div style="display:{{m.proc.v}}"><<a>></div><div style="display:{{m.sel.v}}"><<b>></div>''',
           a=idn(T('<span class="spin" style="border-color:#334155;border-top-color:#22D3EE"></span><span>Certificando 12 facturas de Caja Central…</span><div class="barr"><i style="width:58%"></i></div><small>7 de 12</small>'), ISLA_ST),
           b=idn(T('<span>5 facturas elegidas · <b>Q 1,300.00</b></span><span class="bt p"><i:sello:14>Certificar 5</span><span class="bt o" aria-label="Quitar selección"><i:cerrar:14></span>'), ISLA_ST))
nota_p = notas(pila([('Vista', 'g', [('caja', 'Por caja'), ('cajero', 'Por cajero'), ('facturas', 'Facturas')]), ('Acción', 'm', [('no', 'Nada'), ('lote', 'Certificar en lote'), ('proc', 'Certificando (isla)'), ('sel', 'Selección (isla)')]),
                     ('Lista', 'e', E_NOTA), ('Cuadre', 'cu', [('ok', 'Cuadra'), ('desc', 'No cuadra')]), ('Permiso', 'pm', PM_NOTA)], 360)
               + preg('¿hasta cuándo se puede certificar?', 'Está «por confirmar con el contador»: hasta cuándo debe certificarse un cobro para que su IVA cuente en el mes en que se cobró.',
                      'mientras el contador lo confirma, pedir certificar dentro del mismo mes del cobro: el aviso pasa a ámbar desde 7 días y a rojo cuando el mes del cobro ya cerró; sin certificar nada solo (sin plazo automático).', 'left:130px;bottom:28px;width:440px'))
LOG_P = EXTRA + lv_lote + " out.saldo = (st.cu || 'ok') === 'desc' ? 'Q 18,940.76' : 'Q 18,924.69';"
cuerpo_p = head('Fiscal', 'Redes del Valle, S.A. · NIT 8123456-7 · FEL opcional, cada caja decide cuándo certifica', SEL_EMP + TEMA_HINT, 'Ayuda: pendientes de certificar') + T('<div style="display:{{okF}};flex:0 0 auto"><<a>></div>', a=AL_FISCAL) + card_p
tablero_c('CertCajaPendientes.dc.html', '4 · Fiscal › «Por certificar»: alerta arriba, lo cobrado sin certificar con su antigüedad, por caja, por cajero (cuántas no certificó y con qué motivo) y por factura; certificar en lote con confirmación y su avance en la isla; cuadre con la cuenta 2.1.11 (estados {"g":…}, {"m":…}, {"e":…}, {"cu":"ok|desc"}, {"pm":"lectura"})',
          shell2('fin', ['Finanzas', 'Fiscal', 'Por certificar'], cuerpo_p, v_lote + m_lote + isla_p + nota_p),
          tlogic({'g': (['caja', 'cajero', 'facturas'], 'caja'), 'm': (['no', 'lote', 'proc', 'sel'], 'no'), 'e': E_IDS, 'cu': (['ok', 'desc'], 'ok'), 'pm': PM_IDS}, None, LOG_P))

# --- teléfono del reporte
mp = T('''<div style="display:{{pLista}};flex-direction:column;gap:10px">
 <<al>>
 <div class="kpi2" style="flex:0 0 auto"><span><i:reloj:14>Cobrado sin certificar</span><b>Q 6,480.00</b><span>23 facturas · IVA Q 694.29 · la más vieja 34 días</span></div>
 <div class="edad" style="flex:0 0 auto"><<eb>></div>
 <div class="segb" style="display:flex"><button class="ts on" style="flex:1;justify-content:center">Por caja</button><button class="ts" style="flex:1;justify-content:center">Por cajero</button></div>
 <div class="mcd"><<fl>></div>
 <div class="mcd" style="padding:4px 14px"><<c1>><<c2>></div>
</div>
<div style="display:{{p.detalle.v}};flex-direction:column;gap:10px">
 <div class="kpi2" style="flex:0 0 auto"><span><i:elige:14>Caja Central · el cajero elige</span><b>Q 3,480.00</b><span>12 facturas · IVA Q 372.86</span></div>
 <div class="mcd"><<fd>></div>
 <div style="display:{{pmL}}"><<lec>></div>
</div>
<div style="display:{{p.vacio.v}};flex-direction:column"><<va>></div>
<div style="display:{{p.error.v}};flex-direction:column;gap:10px"><<er>></div>
<div style="display:{{p.cargando.v}};flex-direction:column;gap:10px"><<sk>></div>''',
         al=alerta('wa', 'sello', '6 son de noviembre.', 'Su mes ya cerró: certifícalas pronto.'),
         eb=''.join(f'<i style="background:{EDAD_COL[i]}"></i>' for i in range(4)),
         fl=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<n>></b><b class="num"><<t>></b></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<ch>><span class="m2"><<f>> facturas · más vieja <<v>></span></div></div>',
                      n=n, t=t, ch=chip(*ch), f=f, v=v) for n, s_, ch, f, t, iv, ed, v in POR_CAJA),
         c1=kv('Saldo de 2.1.11', '<b class="num">Q 18,924.69</b>'), c2=kv('Cuadre con el libro', chip('ok', 'check', 'Cuadra')),
         fd=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b class="mnum" style="flex:1"><<n>> · <<cl>></b><b class="num"><<m>></b></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<e>><span class="m2"><<d>> · <<mo>></span></div></div>',
                      n=n, cl=cl, m=m, e=chip(*e), d=d, mo=mo) for on, n, cl, ca, d, m, mo, e, viejo in FACT_P if 'Central' in ca),
         lec=alerta('ne', 'ojo', 'Solo puedes ver.', 'Certificar necesita el permiso ' + PERM_CERT + '.'),
         va=vacio('sello', 'Todo lo cobrado está certificado', 'Lo que quede sin certificar aparece aquí con sus días.'),
         er=m_err('No se pudo leer lo pendiente de certificar.', 'No se muestra ningún total hasta leerlo.'), sk=m_sk())
acc_mp = T('<div class="cacc" style="display:{{accDet}}"><button class="btn p"><i:sello:15>Certificar las 12</button></div>')
isla_mp = T('<div style="display:{{p.proc.v}}"><<i>></div>', i=idn(T('<span class="spin" style="border-color:#334155;border-top-color:#22D3EE"></span><span>Certificando 7 de 12…</span>'), '', 'm'))
LOG_MP = (EXTRA + " const p = st.p || 'lista'; out.pLista = p === 'lista' ? 'flex' : 'none'; if (p === 'proc') { out.p.detalle.v = 'flex'; }"
          " out.accDet = (p === 'detalle' && (st.pm || 'todo') !== 'lectura') ? 'flex' : 'none';"
          " out.mt = (p === 'detalle' || p === 'proc') ? 'Caja Central' : 'Por certificar'; out.ms = (p === 'detalle' || p === 'proc') ? '12 facturas sin certificar' : 'Fiscal · Redes del Valle';")
tablero_c('CertCajaPendientesMovil.dc.html', '4 · Por certificar en el teléfono: alerta, total con antigüedad, por caja, el cuadre y el detalle de una caja con «Certificar las 12» fijo abajo (estado {"p":"lista|detalle|proc|vacio|error|cargando"}, {"pm":"lectura"})',
          mfr(cab_m('{{mt}}', '{{ms}}'), mp, acc_mp, 'mas', isla_mp),
          tlogic({'p': (['lista', 'detalle', 'proc', 'vacio', 'error', 'cargando'], 'lista'), 'pm': PM_IDS}, None, LOG_MP), movil=True)

# --- cierre de caja, paso «Revisar»
METODOS = [('ok', 'cob', 'Efectivo', '18 cobros · contado', chip('er', 'x', 'Falta Q 87.00'), 'Q 2,450.50'),
           ('nf', 'tarjeta', 'Tarjeta', '6 cobros · cuadrar con el cierre del POS', chip('ok', 'check', 'Cuadra'), 'Q 1,250.00'),
           ('cy', 'rayo', 'Transferencias', '5 cobros · se concilian en Bancos', chip('ne', 'info', 'Informativo'), 'Q 1,000.00'),
           ('ne', 'banco', 'Depósitos', '2 cobros · se concilian en Bancos', chip('ne', 'info', 'Informativo'), 'Q 400.00')]
CMT = '40px minmax(0,1fr) auto 120px'
f_met = ''.join(T('<div class="lr" style="grid-template-columns:<<c>>"><span class="ico <<k>>" style="width:34px;height:34px;border-radius:10px"><i:<<i>>:16></span><div><b><<t>></b><span class="sub2"><<s>></span></div><<ch>><b class="num r" style="font-size:16px"><<m>></b></div>', c=CMT, k=k, i=i, t=t, s=s_, ch=ch, m=m) for k, i, t, s_, ch, m in METODOS)
FAC_TURNO = T('''<div class="cd" style="padding:0;overflow:hidden">
 <div class="lh" style="grid-template-columns:40px minmax(0,1fr) auto 120px"><span></span><span>Facturas de este turno</span><span></span><span class="r">Total</span></div>
 <div class="lr" style="grid-template-columns:40px minmax(0,1fr) auto 120px"><span class="ico ok" style="width:34px;height:34px;border-radius:10px"><i:sello:16></span><div><b>Certificadas</b><span class="sub2">27 facturas · el cliente ya tiene su factura</span></div><<c1>><b class="num r" style="font-size:16px">{{cTot}}</b></div>
 <div class="lr" style="grid-template-columns:40px minmax(0,1fr) auto 120px;display:{{gPend}}"><span class="ico wa" style="width:34px;height:34px;border-radius:10px"><i:reloj:16></span><div><b>Sin certificar</b><span class="sub2">4 facturas · 3 las elegiste no certificar y 1 la rechazó la SAT</span></div><<c2>><b class="num r" style="font-size:16px">Q 760.00</b></div>
 <div class="lr tot" style="grid-template-columns:40px minmax(0,1fr) auto 120px"><span></span><b>Total facturado y cobrado</b><span class="m2">31 facturas</span><b class="num r" style="font-size:16px">Q 5,100.50</b></div>
</div>
<div style="display:{{fPend}}"><<al>></div>
<div style="display:{{fTodas}}"><<ok>></div>''', c1=chip('ok', 'check', 'En la SAT'), c2=chip('wa', 'reloj', 'Quedan pendientes'),
              al=alerta('cy', 'info', 'No detienen el cierre.', 'Las 4 siguen en Fiscal › Por certificar para que contabilidad las certifique. Si tienes el permiso, puedes certificarlas ahora.', '<button class="btn o sm" style="flex:0 0 auto"><i:sello:13>Certificar las 4</button>'),
              ok=alerta('ok', 'check', 'Todas las facturas de este turno están en la SAT.', ''))
cierre = T('''<div class="md" role="dialog" aria-label="Cerrar Caja Central" style="width:980px;height:760px">
 <div class="ph2" style="padding:18px 22px"><span class="ico ok"><i:caja:18></span><div style="min-width:0"><b style="font-size:17px">Cerrar Caja Central</b><div class="m2">Karla Ruiz · abierta 08:02 · 8 h 40 min</div></div><span style="flex:1"></span>
  <div class="wiz"><span class="ok"><span class="n"><i:check:13></span>Contar</span><span class="ln"></span><span class="on"><span class="n">2</span>Revisar</span><span class="ln"></span><span><span class="n">3</span>Cerrada</span></div><span style="flex:1"></span><button class="ib" aria-label="Ayuda"><i:ayuda:17></button><button class="ib" aria-label="Cerrar"><i:cerrar:17></button></div>
 <div class="sc nsh" style="flex:1;padding:16px 22px;display:flex;flex-direction:column;gap:14px">
  <b style="font-size:15px">Revisa el día</b>
  <div class="cd" style="padding:0;overflow:hidden"><div class="lh" style="grid-template-columns:<<c>>"><span></span><span>Método</span><span></span><span class="r">Total</span></div><<f>>
   <div class="lr tot" style="grid-template-columns:<<c>>"><span></span><b>Total cobrado hoy</b><span class="m2">31 cobros · 2 anulados</span><b class="num r" style="font-size:17px">Q 5,100.50</b></div></div>
  <<ft>>
  <div class="av2 wa" style="flex-direction:column;align-items:stretch"><b>Hay una diferencia de − Q 87.00: explica por qué</b><div class="chips"><span class="fc on">Faltó cambio</span><span class="fc">Error al cobrar</span><span class="fc">Billete falso</span><span class="fc">Otro</span></div></div>
 </div>
 <div class="pf" style="padding:14px 22px"><span class="m2" style="flex:1">Al cerrar ya no se pueden registrar cobros en esta caja.</span><button class="btn o"><i:izq:15>Atrás</button><button class="btn v"><i:check:15>Cerrar caja</button></div>
</div>''', c=CMT, f=f_met, ft=FAC_TURNO)
nota_ci = notas(pila([('Facturas del turno', 'f', [('pend', 'Con pendientes'), ('todas', 'Todas certificadas')])])
                + preg('¿el cierre pide certificar?', 'Las facturas sin certificar no son dinero que falte: el efectivo cuadra igual. ¿Deben detener el cierre?',
                       'no detenerlo: mostrarlas con su total y dejarlas en Fiscal › Por certificar; el cajero con permiso puede certificarlas ahí mismo.', 'left:130px;bottom:28px;width:420px'))
LOG_CI = EXTRA + " const f = st.f || 'pend'; out.fPend = f === 'pend' ? 'flex' : 'none'; out.gPend = f === 'pend' ? 'grid' : 'none'; out.fTodas = f === 'todas' ? 'flex' : 'none'; out.cTot = f === 'pend' ? 'Q 4,340.50' : 'Q 5,100.50';"
tablero_c('CertCajaCierre.dc.html', '4 · Cierre de caja, paso «Revisar»: además de los métodos, las facturas del turno certificadas y sin certificar con su total; no detienen el cierre y quedan en Fiscal › Por certificar (estado {"f":"pend|todas"})',
          shell2('dia', ['Día a día', 'Caja Central'], '<div class="isla" style="flex:1"></div>', '<div class="velo2"></div>' + cierre + nota_ci),
          tlogic({'f': (['pend', 'todas'], 'pend')}, None, LOG_CI))

mci = T('''<b style="font-size:15px">Revisa el día</b>
<div class="mcd"><<f>><div class="ml" style="flex-direction:row;justify-content:space-between"><b>Total cobrado hoy</b><b class="num">Q 5,100.50</b></div></div>
<div class="mcd">
 <div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">Certificadas</b><b class="num">{{cTot}}</b></div><span class="m2">27 facturas · ya en la SAT</span></div>
 <div class="ml" style="display:{{fPend}}"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">Sin certificar</b><b class="num">Q 760.00</b></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><<c2>><span class="m2">4 facturas · quedan en Fiscal</span></div></div>
</div>
<div style="display:{{fPend}}"><<al>></div><div style="display:{{fTodas}}"><<ok>></div>''',
         f=''.join(T('<div class="ml"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1"><<t>></b><b class="num"><<m>></b></div><div style="display:flex;gap:8px;align-items:center"><<ch>><span class="m2"><<s>></span></div></div>', t=t, m=m, ch=ch, s=s_.split(' · ')[0]) for k, i, t, s_, ch, m in METODOS),
         c2=chip('wa', 'reloj', 'Pendientes'), al=alerta('cy', 'info', 'No detienen el cierre.', 'Contabilidad las ve en Fiscal › Por certificar.'), ok=alerta('ok', 'check', 'Todo el turno está en la SAT.', ''))
acc_mci = T('<div class="cacc"><button class="btn o">Atrás</button><button class="btn v"><i:check:15>Cerrar caja</button></div>')
tablero_c('CertCajaCierreMovil.dc.html', '4 · Cierre de caja en el teléfono, paso «Revisar», con las facturas certificadas y sin certificar (estado {"f":"pend|todas"})',
          mfr(cab_m('Cerrar Caja Central', 'Paso 2 de 3 · Revisar'), mci, acc_mci, 'mas'),
          tlogic({'f': (['pend', 'todas'], 'pend')}, None, LOG_CI), movil=True)


# =====================================================================================
# canvas.json: página «Certificación opcional al cobrar: aprobado (16 dic)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    pid = 'cert_caja_1216'
    nombre = 'Certificación opcional al cobrar: aprobado (16 dic)'
    if not any(p_.get('id') == pid for p_ in d['pages']):
        d['pages'].append({'id': pid, 'name': nombre})
    d['notes']['tituloCertCaja'] = {'kind': 'title1', 'maxW': 1800, 'page': pid, 'text': 'Certificación opcional al cobrar · propuesta (16 dic), pendiente de aprobar', 'w': 240, 'x': 0, 'y': -300}
    if 'tituloCertCaja' not in d['noteOrder']:
        d['noteOrder'].append('tituloCertCaja')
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
