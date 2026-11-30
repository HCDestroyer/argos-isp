# Factura, servicio y empresa · propuesta (pendiente de aprobación del PM, 30 nov 2026).
# Pedidos del PM del 30 nov 2026: (4) estados de cobro + SAT, acciones de la factura y «Anular factura» guiado
# cuando tiene pagos; (5) «Nueva factura» y «Promesa» del servicio en su barra; (2) la empresa en un solo lugar
# con la marca «Agente de retención del IVA».
# Tableros (escritorio y teléfono):
#   PlanFacturaEstados(+Movil)    estado de cobro y estado SAT juntos: lista, vista rápida y cómo se leen
#   PlanFacturaAcciones(+Movil)   barra de acciones de la factura según su estado y los permisos de quien la ve
#   PlanFacturaAnular(+Movil)     «Anular factura» guiado: motivo, qué pasa con el pago, resumen y resultado
#   PlanServicioAcciones(+Movil)  barra del servicio: Cobrar, Nueva factura (la del servicio) y Promesa de pago
#   PlanEmpresaConfig(+Movil)     «Empresa»: una página con secciones y avance, y el asistente de una empresa nueva
# API que usa y pedidos: «Factura, servicio y empresa» en ../decisiones-pm.md.
# Uso: python3 factura_servicio_empresa.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 factura_servicio_empresa.py
import os
_GEN = os.path.dirname(os.path.abspath(__file__))
# lo común de cajas_b11.py (pend_base, conta_plan, panel lateral, opciones, interruptores), sin generar sus tableros
exec(open(os.path.join(_GEN, 'cajas_b11.py')).read().split('# ============================ Lista de cajas')[0])

ic.update({
    'saldo': '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h4.5a1.5 1.5 0 0 1 0 3H10a1.5 1.5 0 0 0 0 3h5"/>',
    'mover': '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    'deshacer': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    'xml': '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13l-2 2 2 2M15 13l2 2-2 2"/>',
    'chk': '<path d="m5 12 5 5L20 7"/>',
    'ret': '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="M9 12h6"/>',
    'frase': '<path d="M4 6h16M4 10h16M4 14h10M4 18h7"/>',
    'tienda': '<path d="M3 9 5 4h14l2 5M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM5 13v7h14v-7"/>',
})

CSSF2 = '''
.b.qt{background:transparent;border:1px solid #E2E8F0;color:#64748B}
.dos{display:flex;flex-direction:column;gap:4px;align-items:flex-start}
.est2{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:14px;background:#F8FAFC}
.est2 .lbl{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;width:52px;flex:0 0 auto;padding-top:4px}
.leg{display:grid;grid-template-columns:190px minmax(0,1fr) 140px;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9;font-size:12.5px}
.leg:first-child{border-top:0}
.tec2{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:#94A3B8}
.acc{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid #F1F5F9;font-size:13px}
.acc:first-child{border-top:0}
.acc .ai{width:24px;height:24px;border-radius:999px;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.acc .ai.si{background:#DCFCE7;color:#166534}.acc .ai.no{background:#F1F5F9;color:#94A3B8}
.acc.off b{color:#94A3B8}
.mi.off{color:#94A3B8;cursor:not-allowed}.mi.off small{color:#94A3B8}
.mi small{display:block;font-size:11.5px;color:#64748B;font-weight:500}
.mi.rj{color:#B91C1C}
.pas{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid #F1F5F9}
.pas:first-child{border-top:0}
.pas .pn{width:28px;height:28px;border-radius:999px;display:flex;align-items:center;justify-content:center;flex:0 0 auto;font-weight:700;font-size:12.5px}
.pf2{display:grid;grid-template-columns:22px minmax(0,1fr) 120px 110px;gap:12px;align-items:center;padding:11px 14px;border-top:1px solid #F1F5F9;font-size:13px}
.pf2:first-child{border-top:0}.pf2.off{background:#FAFAFB}.pf2.off b{color:#94A3B8}
.secn{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;font-size:13.5px;font-weight:600;color:#334155;cursor:pointer}
.secn:hover{background:#F8FAFC}.secn.on{background:#EEF2FF;color:#3730A3}
.secn small{display:block;font-weight:500;font-size:11.5px;color:#64748B}
.secn .st{width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;flex:0 0 auto;margin-left:auto}
.tsec .st{width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.st.ok{background:#DCFCE7;color:#166534}.st.wa{background:#FEF3C7;color:#92400E}.st.ne{background:#F1F5F9;color:#94A3B8}
.prog{height:8px;border-radius:999px;background:#EEF0F5;overflow:hidden;flex:1}.prog>i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#4F46E5,#06B6D4)}
.tsec{border:1px solid #E6E8F0;border-radius:16px;padding:12px 14px;display:flex;gap:12px;align-items:flex-start;background:#fff;cursor:pointer;min-width:0}
.tsec b{font-size:14px;display:block}.tsec small{font-size:12px;color:#64748B;display:block;line-height:1.4}
.fr{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #F1F5F9;font-size:13px}
.fr:first-child{border-top:0}
.osc .b.qt{border-color:#2A3550;color:#94A3B8}
.osc .est2{background:#0F1524}
.osc .leg,.osc .acc,.osc .pas,.osc .pf2,.osc .fr{border-color:#1A2235}.osc .pf2.off{background:#0F1524}
.osc .acc .ai.si{background:rgba(34,197,94,.16);color:#86EFAC}.osc .acc .ai.no{background:#1E2638;color:#64748B}
.osc .mi.off,.osc .acc.off b{color:#64748B}.osc .mi.rj{color:#FCA5A5}
.osc .secn{color:#CBD5E1}.osc .secn:hover{background:#161E31}.osc .secn.on{background:rgba(129,140,248,.16);color:#C7D2FE}
.osc .st.ok{background:rgba(34,197,94,.16);color:#86EFAC}.osc .st.wa{background:rgba(245,158,11,.16);color:#FCD34D}.osc .st.ne{background:#1E2638;color:#64748B}
.osc .prog{background:#1E2638}
.osc .tsec{background:#121A2B;border-color:#1E2638}.osc .tsec b{color:#F1F5F9}.osc .tsec small{color:#94A3B8}
.osc [style*="color:#B91C1C"]{color:#FCA5A5!important}.osc [style*="color:#166534"]{color:#86EFAC!important}
'''
CSS3 = CSS_ALL + CSSF2

# ============================ Estados: cobro + SAT ============================
# Cobro (estado de la factura, más días vencida y recibo) y SAT (fel_estado, fel_accion, no_fiscal y fel_modo).
C_PEN = ('wa', 'reloj', 'Pendiente')
C_VEN = ('er', 'alerta', 'Vencida · 20 días')
C_ABO = ('wa', 'cob', 'Abonada · falta Q 200')
C_PAG = ('ok', 'check', 'Pagada')
C_REC = ('ok', 'recibo', 'Pagada · Recibo #127')
C_ACR = ('nf', 'nc', 'Acreditada · NC #31')
C_ANU = ('ne', 'x', 'Anulada')
S_CER = ('qt', 'sello', 'Certificada')            # todo bien: discreta
S_ALC = ('qt', 'reloj', 'Se certifica al cobrar')  # aviso sin DTE: también discreta
S_CUR = ('nf', 'refresh', 'Certificando…')
S_TMP = ('wa', 'refresh', 'Reintentando sola')
S_REJ = ('er', 'alerta', 'Rechazada por la SAT')
S_CON = ('wa', 'torre', 'En contingencia')
S_APR = ('wa', 'reloj', 'Anulación en proceso')
S_ANU = ('ne', 'x', 'Anulada en la SAT')
S_NOF = ('cy', 'sinfac', 'No va a la SAT')
S_SIN = ('qt', 'sinfac', 'Sin factura electrónica')

FACS2 = [
    ('com', 'Comercial Ixchel', 'S-000733 · Local', '—', 'Instalación de fibra', '20 nov', 'Q 450.00', 'Q 0.00', C_PAG, S_REJ),
    ('fer', 'Ferretería El Clavo', 'S-000187 · Local', 'FAC-A 004513', 'Noviembre 2026', '10 nov', 'Q 575.00', 'Q 575.00', C_VEN, S_CER),
    ('ros', 'Rosa Méndez', 'S-000412 · Casa', 'FAC-A 004588', 'Diciembre 2026', '10 dic', 'Q 325.00', 'Q 325.00', C_PEN, S_CER),
    ('bet', 'Tienda Don Beto', 'S-000520', 'FAC-A 004550', 'Noviembre 2026', '10 nov', 'Q 400.00', 'Q 200.00', C_ABO, S_CER),
    ('col', 'Colegio Belén', 'S-000655 · Bodega', '—', 'Noviembre 2026', '15 nov', 'Q 2,400.00', 'Q 2,400.00', C_PEN, S_ALC),
    ('ped', 'Pedro Cumes', 'S-000377 · Casa', '—', 'Octubre 2026', '10 oct', 'Q 250.00', 'Q 0.00', C_PAG, S_TMP),
    ('mar', 'Marta Xicará', 'S-000291 · Casa', '—', 'Noviembre 2026', '10 nov', 'Q 300.00', 'Q 0.00', C_REC, S_NOF),
    ('hot', 'Hotel Las Flores', 'S-000102', 'FAC-A 004402', 'Octubre 2026', '10 oct', 'Q 900.00', 'Q 0.00', C_ACR, S_CER),
    ('ana', 'Ana Coy', 'S-000845 · Casa', 'FAC-A 004601', 'Noviembre 2026', '10 nov', 'Q 250.00', 'Q 250.00', C_PEN, S_APR),
    ('jua', 'Juan Tzoc', 'S-000611', 'FAC-A 004390', 'Octubre 2026', '10 oct', 'Q 250.00', '—', C_ANU, S_ANU),
]
CF2 = 'minmax(0,1fr) 100px 84px 150px 160px'


def frow(i, a, b, n, cpt, v, t, s, c, sat, sel):
    return T('<div class="lr <<on>>" style="grid-template-columns:<<g>>" onClick="{{v.<<k>>.ir}}"><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<cpt>> · vence <<v>></span></div><span class="mono" style="font-size:12px"><<n>></span><b class="num r"><<s>></b><span><<c>></span><span><<sat>></span></div>',
             on=('on' if i == sel else ''), k=('rej' if i == 'com' else ('pag' if i == 'hot' else 'ley')), g=CF2, a=a, b=b, n=n, cpt=cpt, v=v, t=t, s=s, c=chip(*c), sat=chip(*sat))


rows_f = ''.join(frow(*r, 'com') for r in FACS2)
LEY_C = [(C_PEN, 'Emitida, aún no vence', 'emitida'), (('er', 'alerta', 'Vencida · N días'), 'Pasó su vencimiento; cuenta para el corte', 'vencida'),
         (('wa', 'cob', 'Abonada · falta Q …'), 'Tiene pagos, no completos', 'parcial'), (C_PAG, 'Cubierta por pagos', 'pagada'),
         (('ok', 'recibo', 'Pagada · Recibo #N'), 'Cobrada en una caja sin factura', 'pagada + recibo_numero'), (('nf', 'nc', 'Acreditada · NC #N'), 'Una nota de crédito la cubrió', 'acreditada'),
         (C_ANU, 'Ya no se cobra', 'anulada'), (('ne', 'libro', 'Castigada'), 'Pasó a incobrable', 'castigada')]
LEY_S = [(S_CER, 'La SAT la aceptó; tiene serie y número', 'certificado'), (S_ALC, 'Aviso de cobro: se certifica al pagarla', 'fel_accion = al_cobrar'),
         (S_CUR, 'En la cola, unos segundos', 'pendiente · enviando'), (S_TMP, 'La SAT no respondió; Argos reintenta solo', 'error_temporal'),
         (S_REJ, '<b>Hay que actuar:</b> dice el motivo y el botón para arreglarlo', 'rechazado'), (S_CON, 'Sin conexión con la SAT; se envía después', 'contingencia'),
         (S_APR, 'Se pidió anular; la SAT confirma en minutos', 'anulacion_pendiente'), (S_ANU, 'La SAT confirmó la anulación', 'anulado'),
         (S_NOF, 'Caja sin factura o cargo que no se factura', 'no_fiscal'), (S_SIN, 'La empresa no usa factura electrónica', 'fel_modo = desactivada')]
ley = lambda lst: ''.join(T('<div class="leg"><span><<c>></span><span><<d>></span><span class="tec2"><<t>></span></div>', c=chip(*c), d=d, t=t) for c, d, t in lst)

vr_rej = T('''<div class="ph2"><span class="ico er"><i:alerta:18></span><div style="flex:1;min-width:0"><b>Instalación de fibra</b><div class="m2">Comercial Ixchel · S-000733</div></div></div>
 <div class="sc" style="flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;gap:8px"><div class="kpi" style="flex:1"><span class="l">Total</span><b>Q 450.00</b></div><div class="kpi" style="flex:1"><span class="l">Saldo</span><b>Q 0.00</b></div></div>
  <div class="est2"><span class="lbl">Cobro</span><div class="dos"><<c>><span class="m2">29 nov · efectivo · Caja Central</span></div></div>
  <div class="est2"><span class="lbl">SAT</span><div class="dos"><<s>><span class="m2">Rechazada el 29 nov 14:02 · intento 1</span></div></div>
  <div class="av2 er" style="align-items:flex-start"><i:alerta:15><div><b>La SAT dice:</b> «El NIT 4518823-1 del receptor no existe». El cliente ya pagó: solo falta corregir el NIT y volver a enviarla.</div></div>
  <div class="sec" style="margin:4px 0 0">Para arreglarlo</div>
  <div class="pas"><span class="pn ico nf" style="width:28px;height:28px;border-radius:999px">1</span><div style="flex:1"><b>Corrige el NIT de Comercial Ixchel</b><div class="m2">Se abre su ficha fiscal sin salir de aquí.</div></div><button class="btn o sm"><i:editar:13>Corregir</button></div>
  <div class="pas"><span class="pn ico ne" style="width:28px;height:28px;border-radius:999px">2</span><div style="flex:1"><b>Reintenta la certificación</b><div class="m2">Sale con el NIT nuevo y el mismo total.</div></div></div>
 </div>
 <div class="pf"><button class="btn o" onClick="{{m.no.ir}}">Abrir factura</button><span style="flex:1"></span><button class="btn p"><i:refresh:15>Reintentar</button></div>''', c=chip(*C_PAG), s=chip(*S_REJ))
vr_ok = T('''<div class="ph2"><span class="ico nf"><i:nc:18></span><div style="flex:1;min-width:0"><b>Mensualidad octubre</b><div class="m2">Hotel Las Flores · S-000102</div></div></div>
 <div class="sc" style="flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;gap:8px"><div class="kpi" style="flex:1"><span class="l">Total</span><b>Q 900.00</b></div><div class="kpi" style="flex:1"><span class="l">Saldo</span><b>Q 0.00</b></div></div>
  <div class="est2"><span class="lbl">Cobro</span><div class="dos"><<c>><span class="m2">Nota de crédito por Q 900.00 · 12 nov · servicio caído 10 días</span></div></div>
  <div class="est2"><span class="lbl">SAT</span><div class="dos"><<s>><span class="m2 mono">FAC-A 004402 · NCRE NC-A 000031 certificada</span></div></div>
  <div><<k1>><<k2>></div>
 </div>
 <div class="pf"><button class="btn o" style="flex:1;justify-content:center"><i:imp:15>Imprimir</button><button class="btn o" style="flex:1;justify-content:center">Abrir factura</button></div>''', c=chip(*C_ACR), s=chip(*S_CER), k1=kv('Factura en la SAT', 'vigente, con su nota'), k2=kv('Nota de crédito', '<button class="lnk">NC #31</button>'))
vr_ley = T('''<div class="ph2"><span class="ico nf"><i:info:18></span><b style="flex:1">Cómo se leen los dos estados</b></div>
 <div class="sc" style="flex:1;padding:10px 18px;display:flex;flex-direction:column;gap:12px">
  <div class="m2">Cada factura dice dos cosas: <b>si ya se cobró</b> y <b>qué pasó en la SAT</b>. La de la SAT se ve gris cuando todo está bien y se pinta solo cuando hay que hacer algo.</div>
  <div class="sec" style="margin:0">SAT · lo que se pinta</div>
  <div><<a>></div>
  <div class="sec" style="margin:0">SAT · discreta</div>
  <div><<b>></div>
 </div>''', a=''.join(T('<div class="kv2"><span><<c>></span><span class="m2"><<d>></span></div>', c=chip(*c), d=d) for c, d in [(S_REJ, 'arreglar y reintentar'), (S_TMP, 'Argos reintenta solo'), (S_CON, 'se envía al volver la SAT'), (S_APR, 'esperar la confirmación'), (S_NOF, 'no se certifica nunca')]),
           b=''.join(T('<div class="kv2"><span><<c>></span><span class="m2"><<d>></span></div>', c=chip(*c), d=d) for c, d in [(S_CER, 'nada que hacer'), (S_ALC, 'se certifica al cobrarla'), (S_SIN, 'la empresa no usa FEL')]))

lista2 = T('''<<head>>
<div style="display:flex;gap:12px;flex:1;min-height:0">
<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><<seg>></div>
 <div style="display:flex;gap:8px;padding:12px 18px;flex:0 0 auto"><div class="busca" style="flex:1"><i:bus:15>Cliente, número de factura, recibo o código de servicio…</div><span class="selp" style="height:40px"><i:cal:15>nov 2026<i:ab:14></span><span class="selp" style="height:40px"><i:sello:15>SAT: todas<i:ab:14></span><span class="selp" style="height:40px"><i:filtro:15>Más filtros<i:ab:14></span></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Cliente y concepto</span><span>Número</span><span class="r">Saldo</span><span>Cobro</span><span>SAT</span></div>
 <div class="sc" style="flex:1"><<rows>></div>
 <div class="pf m2"><i:info:14>«Cobro» dice si ya se pagó; «SAT» dice qué pasó con la factura electrónica. <button class="lnk" onClick="{{v.ley.ir}}">Cómo se leen</button></div>
</section>
<section class="isla pan" style="width:330px;flex:0 0 auto">
 <div style="display:{{v.rej.v}};flex-direction:column;flex:1;min-height:0"><<vr1>></div>
 <div style="display:{{v.pag.v}};flex-direction:column;flex:1;min-height:0"><<vr2>></div>
 <div style="display:{{v.ley.v}};flex-direction:column;flex:1;min-height:0"><<vr3>></div>
</section></div>''', head=head('Facturas', 'Todo lo emitido: si ya se cobró y qué pasó en la SAT', '<button class="btn o"><i:mas1:15>Nueva factura</button>' + TEMA_HINT),
              seg=seg('ff', [('tod', 'Todas', None, '1,284'), ('pen', 'Pendientes', None, 212), ('ven', 'Vencidas', 'alerta', 64, 'rj'), ('pag', 'Pagadas'), ('sat', 'SAT por resolver', 'sello', 3, 'rj'), ('anu', 'Anuladas')]),
              c=CF2, rows=rows_f, vr1=vr_rej, vr2=vr_ok, vr3=vr_ley)
# Tabla completa de estados (estado del tablero «ley» a pantalla completa) para quien construye
tabla_ley = T('''<div style="display:{{m.tab.v}};flex-direction:column;gap:10px;flex:1;min-height:0">
<div style="display:flex;align-items:center;gap:10px;flex:0 0 auto"><div><h1 class="h1">Estados de una factura</h1><div class="sub">Lo que ve el usuario, qué significa y de dónde sale en la API (gris, solo para el equipo)</div></div><span style="flex:1"></span><button class="btn o" onClick="{{m.no.ir}}"><i:izq:15>Volver a la lista</button><<tema>></div>
<div style="display:flex;gap:12px;flex:1;min-height:0">
 <section class="isla pan" style="flex:1"><div class="ph2"><i:cob:17><b style="flex:1">Cobro</b><span class="m2">estado · días vencida · recibo</span></div><div class="sc" style="flex:1;padding:4px 18px"><<a>></div></section>
 <section class="isla pan" style="flex:1.15"><div class="ph2"><i:sello:17><b style="flex:1">SAT</b><span class="m2">fel_estado · fel_accion · no_fiscal · fel_modo</span></div><div class="sc" style="flex:1;padding:4px 18px"><<b>></div>
  <div class="pf m2"><i:info:14>Con FEL «al cobrar», una factura sin pagar dice «Se certifica al cobrar», nunca «por certificar».</div></section>
</div></div>''', a=ley(LEY_C), b=ley(LEY_S), tema=TEMA_HINT)
cuerpo_e = T('<div style="display:{{m.no.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<a>></div><<b>>', a=lista2, b=tabla_ley)
nota_e = nota_estados('Estados del tablero', 'v', [('rej', 'Rechazada por la SAT'), ('pag', 'Acreditada'), ('ley', 'Cómo se leen')], 'left:124px;bottom:28px;width:440px').replace('</div></div>', T('<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.tab.ir}}">Tabla de todos los estados</button></div></div>'), 1)
nota_e2 = ''
pbuild('PlanFacturaEstados.dc.html', 'Facturas · estado de cobro y estado SAT juntos (lista, vista rápida y cómo se leen)',
       shell2('fac', ['Facturas', 'Todas las facturas'], cuerpo_e, nota_e + nota_e2),
       tlogic({'v': (['rej', 'pag', 'ley'], 'rej'), 'm': (['no', 'tab'], 'no'), 'ff': (['tod', 'pen', 'ven', 'pag', 'sat', 'anu'], 'tod')}), 900, CSS3)

# --- teléfono
mrow = lambda a, cpt, n, t, c, s, k='': T('<div class="tar" style="align-items:flex-start" <<k>>><div style="flex:1;min-width:0"><b style="display:block" class="el"><<a>></b><span class="m2 el" style="display:block"><<cpt>> · <<n>></span><div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><<c>><<s>></div></div><b class="num"><<t>></b></div>',
                                          a=a, cpt=cpt, n=n, t=t, c=chip(*c), s=chip(*s), k=k)
mfe = T('''<div class="busca"><i:bus:15>Cliente, factura o recibo…</div>
<div style="display:flex;gap:6px;overflow:auto;flex:0 0 auto" class="nsh"><span class="fc on">Todas</span><span class="fc">Vencidas <span class="c">64</span></span><span class="fc">SAT por resolver <span class="c" style="background:#FEE2E2;color:#B91C1C">3</span></span><span class="fc">Anuladas</span></div>
<section class="cd" style="padding:4px 14px"><<r>></section>
<div class="m2">Dos etiquetas: si ya se cobró y qué pasó en la SAT. La de la SAT se pinta solo cuando hay que hacer algo.</div>''',
          r=''.join(mrow(a, cpt, (n if n != '—' else 'sin número'), t, c, s, ('onClick="{{p.rej.ir}}"' if i == 'com' else '')) for i, a, b, n, cpt, v, t, s_, c, s in FACS2[:7]))
mrej = T('''<div class="est2"><span class="lbl">Cobro</span><div class="dos"><<c>><span class="m2">29 nov · efectivo</span></div></div>
<div class="est2"><span class="lbl">SAT</span><div class="dos"><<s>><span class="m2">29 nov 14:02</span></div></div>
<div class="av2 er" style="align-items:flex-start"><i:alerta:15><div><b>La SAT dice:</b> «El NIT 4518823-1 del receptor no existe». Ya pagó: corrige el NIT y reintenta.</div></div>
<section class="cd" style="padding:4px 14px"><div class="pas"><span class="ico nf" style="width:28px;height:28px;border-radius:999px;font-weight:700">1</span><div style="flex:1"><b>Corrige el NIT</b><div class="m2">Ficha fiscal de Comercial Ixchel</div></div><button class="btn o sm">Corregir</button></div><div class="pas"><span class="ico ne" style="width:28px;height:28px;border-radius:999px;font-weight:700">2</span><div style="flex:1"><b>Reintenta</b><div class="m2">Mismo total, NIT nuevo</div></div></div></section>
<section class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>></section>''', c=chip(*C_PAG), s=chip(*S_REJ), k1=kv('Total', '<b class="num">Q 450.00</b>'), k2=kv('Saldo', '<b class="num">Q 0.00</b>'), k3=kv('Concepto', 'Instalación de fibra'))
mtop_e = T('<div style="display:{{p.lis.v}};flex-direction:column"><<a>></div><div style="display:{{p.rej.v}};flex-direction:column"><<b>></div>', a=mtop('Facturas', 'Noviembre 2026 · 1,284', LUNA), b=mtop('Instalación de fibra', 'Comercial Ixchel · sin número', LUNA))
mbar_e = T('<div class="mbar" style="display:{{p.lis.v}}"><button class="btn p"><i:mas1:16>Nueva factura</button></div><div class="mbar" style="display:{{p.rej.v}}"><button class="btn o" style="flex:0 0 52px" aria-label="Más acciones"><i:mas:18></button><button class="btn p"><i:refresh:16>Reintentar en la SAT</button></div>')
pmbuild('PlanFacturaEstadosMovil.dc.html', 'Facturas · estado de cobro y SAT · teléfono (lista y rechazada)',
        mpant(mtop_e, T('<div style="display:{{p.lis.v}};flex-direction:column;gap:10px"><<a>></div><div style="display:{{p.rej.v}};flex-direction:column;gap:10px"><<b>></div>', a=mfe, b=mrej), mbar_e),
        tlogic({'p': (['lis', 'rej'], 'lis')}), CSS3)

# ============================ Barra de acciones de la factura ============================
# Por cada ejemplo: chips, saldo, botones visibles, menú «Más» y la tarjeta «Qué se puede hacer» (con el porqué).
EJ = {
    'pen': dict(t='Mensualidad noviembre 2026', n='FAC-A 004513', c=C_VEN, s=S_CER, sal='Q 575.00', salc='#B91C1C',
                bar='<button class="btn v"><i:cob:16>Cobrar Q 575.00</button><button class="btn o"><i:imp:15>Imprimir</button><button class="btn o"><i:enviar:15>Enviar</button>',
                aviso='',
                mas=[('Corregir', [('nc', 'Nota de crédito', 'Rebaja parte o todo el saldo', ''), ('cambio', 'Sustituir', 'Cuando solo está mal el NIT o el nombre', '')]),
                     ('Documento', [('xml', 'Descargar XML de la SAT', '', ''), ('hist', 'Historial', '', '')]),
                     ('Cuidado', [('x', 'Anular factura', 'Te guía paso a paso', 'rj')])],
                si=[('Cobrar', 'tiene saldo de Q 575.00'), ('Imprimir · Enviar', 'la factura certificada (PDF de la SAT)'), ('Nota de crédito', 'hasta el 31 ene 2027'), ('Sustituir', 'sin pagos ni mora'), ('Anular', 'en la SAT hasta el 31 dic')],
                no=[('Reintentar en la SAT', 'ya está certificada')]),
    'pag': dict(t='Mensualidad noviembre 2026', n='FAC-A 004515', c=C_PAG, s=S_CER, sal='Q 0.00', salc='#166534',
                bar='<button class="btn o"><i:imp:15>Imprimir</button><button class="btn o"><i:enviar:15>Enviar</button>',
                aviso='',
                mas=[('Documento', [('xml', 'Descargar XML de la SAT', '', ''), ('recibo', 'Comprobante de cobro', 'Pago #20412', '')]),
                     ('Corregir', [('nc', 'Nota de crédito', 'Ya está pagada: anula y deja el dinero a favor', 'off'), ('cambio', 'Sustituir', 'Tiene un pago: usa «Anular factura»', 'off')]),
                     ('Cuidado', [('x', 'Anular factura', 'También resuelve el pago', 'rj')])],
                si=[('Imprimir · Enviar', 'PDF de la SAT'), ('Anular', 'decide en el mismo paso qué pasa con el pago')],
                no=[('Cobrar', 'ya está pagada'), ('Nota de crédito', 'no le queda saldo'), ('Sustituir', 'tiene un pago')]),
    'rej': dict(t='Instalación de fibra', n='sin número', c=C_PAG, s=S_REJ, sal='Q 0.00', salc='#166534',
                bar='<button class="btn p"><i:refresh:15>Reintentar en la SAT</button><button class="btn o"><i:imp:15>Imprimir aviso</button>',
                aviso='<div class="av2 er" style="flex:0 0 auto"><i:alerta:16><div style="flex:1"><b>La SAT la rechazó:</b> «El NIT 4518823-1 del receptor no existe». Corrige el NIT y reintenta; el cobro no cambia.</div><button class="btn o sm"><i:editar:13>Corregir NIT</button></div>',
                mas=[('Documento', [('hist', 'Ver los intentos', '1 rechazado · 29 nov 14:02', '')]),
                     ('Cuidado', [('x', 'Anular factura', 'Nunca llegó a la SAT: se anula aquí', 'rj')])],
                si=[('Reintentar', 'sale otra vez con el NIT de la ficha'), ('Imprimir aviso', 'aún no hay PDF de la SAT'), ('Anular', 'sin plazo: no está en la SAT')],
                no=[('Enviar', 'hasta que se certifique'), ('Nota de crédito', 'no hay factura certificada')]),
    'rec': dict(t='Mensualidad noviembre 2026', n='sin factura SAT', c=C_REC, s=S_NOF, sal='Q 0.00', salc='#166534',
                bar='<button class="btn o"><i:recibo:15>Imprimir recibo</button><button class="btn o"><i:enviar:15>Enviar recibo</button>',
                aviso='',
                mas=[('Cuidado', [('x', 'Anular factura', 'También resuelve el pago del Recibo #127', 'rj')])],
                si=[('Imprimir · Enviar', 'el Recibo de pago #127'), ('Anular', 'sin SAT: se anula aquí')],
                no=[('Reintentar · Certificar', 'no va a la SAT'), ('Nota de crédito', 'no hay factura en la SAT')]),
    'anu': dict(t='Mensualidad octubre 2026', n='FAC-A 004390', c=C_ANU, s=S_ANU, sal='—', salc='#64748B',
                bar='<button class="btn o"><i:imp:15>Imprimir</button>',
                aviso='<div class="av2 nf" style="flex:0 0 auto"><i:info:16><div style="flex:1"><b>Anulada el 30 nov por Ana Cruz:</b> «se emitió dos veces». La SAT confirmó la anulación. El pago quedó como saldo a favor de Juan Tzoc.</div><button class="lnk">Ver el saldo a favor</button></div>',
                mas=[('Documento', [('xml', 'Descargar XML de la anulación', '', ''), ('hist', 'Historial', '', '')])],
                si=[('Imprimir', 'con el sello «Anulada»')],
                no=[('Cobrar · Nota · Sustituir · Anular', 'ya está anulada')]),
}
EJN = [('pen', 'Vencida · certificada'), ('pag', 'Pagada · certificada'), ('rej', 'Rechazada por la SAT'), ('rec', 'Pagada · Recibo'), ('anu', 'Anulada')]


def menu_mas(grupos, cajero=False):
    h = ''
    for g, its in grupos:
        if cajero and g in ('Corregir', 'Cuidado'):
            continue
        h += f'<div class="mcap">{g}</div>' + ''.join(T('<div class="mi <<o>>"><i:<<i>>:16><div style="flex:1;min-width:0"><<t>><<s>></div></div>', o=o, i=i, t=t, s=(f'<small>{s}</small>' if s else '')) for i, t, s, o in its)
    if cajero:
        h += T('<div class="m2" style="padding:8px 10px;border-top:1px solid #F1F5F9;margin-top:4px"><i:candado:12> Anular, Sustituir y Nota de crédito no aparecen: tu rol no los tiene.</div>')
    return h


def franja_f(k, d):
    return T('''<section class="isla" style="border-radius:20px;padding:14px 18px;display:flex;align-items:center;gap:14px;flex:0 0 auto">
 <span class="ico <<ic>>" style="width:50px;height:50px;border-radius:14px"><i:fac:22></span>
 <div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="copy" style="font-weight:700"><<n>></span><b style="font-size:19px"><<t>></b></div>
  <div style="display:flex;gap:8px;align-items:center;margin-top:5px;flex-wrap:wrap"><span class="m2">Cobro</span><<c>><span class="m2" style="margin-left:6px">SAT</span><<s>></div></div>
 <div style="text-align:right;padding-right:6px"><div class="m2">Saldo</div><b class="num" style="font-size:22px;color:<<sc>>"><<sal>></b></div>
 <<bar>>
 <div style="position:relative"><button class="ib f" style="width:40px;height:40px;border-radius:999px" aria-label="Más acciones de la factura" onClick="{{m.mas.ir}}"><i:mas:18></button>
  <div class="isla" style="display:{{m.mas.b}};position:absolute;right:0;top:46px;width:300px;border-radius:16px;padding:8px;z-index:9">
   <div style="display:{{r.con.b}}"><<m1>></div><div style="display:{{r.caj.b}}"><<m2>></div>
  </div></div>
</section>''', ic=('er' if d['s'] == S_REJ else ('ne' if k == 'anu' else 'nf')), n=d['n'], t=d['t'], c=chip(*d['c']), s=chip(*d['s']), sc=d['salc'], sal=d['sal'], bar=d['bar'],
             m1=menu_mas(d['mas']), m2=menu_mas(d['mas'], True))


def puede(d):
    a = ''.join(T('<div class="acc"><span class="ai si"><i:chk:13></span><div><b><<t>></b><div class="m2"><<w>></div></div></div>', t=t, w=w) for t, w in d['si'])
    b = ''.join(T('<div class="acc off"><span class="ai no"><i:x:12></span><div><b><<t>></b><div class="m2"><<w>></div></div></div>', t=t, w=w) for t, w in d['no'])
    return a + b


CUERPO_LP = ('''<div class="sc" style="flex:1;padding:4px 18px 14px">
  <div class="lh" style="grid-template-columns:minmax(0,1fr) 60px 110px 110px;margin:0 -18px"><span>Descripción</span><span>Cant.</span><span class="r">Precio</span><span class="r">Importe</span></div>
  <div class="lr" style="grid-template-columns:minmax(0,1fr) 60px 110px 110px;margin:0 -18px;cursor:default"><b>Internet Fibra 100 · noviembre 2026</b><span>1</span><span class="num r">Q 500.00</span><span class="num r">Q 500.00</span></div>
  <div class="lr" style="grid-template-columns:minmax(0,1fr) 60px 110px 110px;margin:0 -18px;cursor:default"><b>IP pública fija</b><span>1</span><span class="num r">Q 75.00</span><span class="num r">Q 75.00</span></div>
  <div style="display:flex;justify-content:flex-end;margin-top:8px"><div style="width:300px"><<t1>><<t2>></div></div>
  <div class="sec" style="margin:14px 0 6px">Pagos aplicados</div>
  <<pagos>>
 </div>''', dict(t1=kv('Subtotal', '<span class="num">Q 513.39</span>'), t2=kv('IVA (12 %)', '<span class="num">Q 61.61</span>')))
PAGO_LIN = '<div class="tar"><span class="ico ok" style="width:34px;height:34px;border-radius:11px"><i:cob:16></span><div style="flex:1"><b>Pago #20412 · efectivo</b><div class="m2">29 nov · Caja Central · Karla Ruiz · también pagó octubre (Q 250.00)</div></div><button class="lnk">Comprobante</button><b class="num">Q 575.00</b></div>'
def cuerpo_lp(k='pag'):
    pg = {'pen': '<div class="m2">Sin pagos todavía.</div>', 'anu': '<div class="m2">El pago #20398 pasó a saldo a favor al anularla.</div>',
          'rec': PAGO_LIN.replace('Caja Central', 'Ventanilla interna (sin factura)').replace('Comprobante', 'Recibo #127')}.get(k, PAGO_LIN)
    return T(CUERPO_LP[0], **dict(CUERPO_LP[1], pagos=pg))
ficha = ''
for k, d in EJ.items():
    ficha += T('''<div style="display:{{e.<<k>>.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<fr>><<av>>
<div style="display:flex;gap:12px;flex:1;min-height:0">
 <section class="isla pan" style="flex:1"><div class="ph2"><<seg>></div><<lp>></section>
 <section class="isla pan" style="width:380px;flex:0 0 auto"><div class="ph2"><i:lista:17><b style="flex:1">Qué se puede hacer y por qué</b></div><div class="sc" style="flex:1;padding:6px 18px"><div class="av2 nf" style="display:{{r.caj.v}};margin:8px 0;align-items:flex-start"><i:candado:15><div>Como <b>cajero</b> solo tienes Cobrar, Imprimir y Enviar. Lo demás lo hace contabilidad.</div></div><<pu>></div>
  <div class="pf m2"><i:info:14>Lo que no se puede, no sale en la barra: sale aquí y en «Más», gris, con el porqué.</div></section>
</div></div>''', k=k, fr=franja_f(k, d), av=d['aviso'], seg=seg('dt', [('lin', 'Líneas y pagos', 'lista'), ('fel', 'Factura electrónica', 'sello'), ('his', 'Historial', 'hist')]), lp=cuerpo_lp(k), pu=puede(d))
nota_a = nota_estados('Ejemplos de factura', 'e', EJN, 'left:124px;bottom:28px;width:560px')
nota_r = T('<div class="nota" style="left:124px;bottom:136px;width:330px"><b>Quién la ve</b><div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{r.con.ir}}">Contabilidad</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{r.caj.ir}}">Cajero</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.mas.ir}}">Abrir «Más»</button></div></div>')
pbuild('PlanFacturaAcciones.dc.html', 'Factura · barra de acciones según su estado (cobro + SAT) y los permisos de quien la ve',
       shell2('fac', ['Facturas', 'Ferretería El Clavo', 'FAC-A 004513'], ficha, nota_a + nota_r),
       tlogic({'e': (['pen', 'pag', 'rej', 'rec', 'anu'], 'pen'), 'm': (['no', 'mas'], 'no'), 'r': (['con', 'caj'], 'con'), 'dt': (['lin', 'fel', 'his'], 'lin')}), 900, CSS3)

# --- teléfono
def mficha(k, d):
    return T('''<div style="display:{{e.<<k>>.v}};flex-direction:column;gap:10px">
 <div class="est2"><span class="lbl">Cobro</span><div class="dos"><<c>></div><span style="flex:1"></span><div style="text-align:right"><div class="m2">Saldo</div><b class="num" style="font-size:18px;color:<<sc>>"><<sal>></b></div></div>
 <div class="est2"><span class="lbl">SAT</span><div class="dos"><<s>><span class="m2 mono"><<n>></span></div></div>
 <<av>>
 <section class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>></section>
 <section class="cd" style="padding:6px 14px"><div class="cdh" style="margin:6px 0 2px"><i:lista:14>Qué se puede hacer</div><<pu>></section>
</div>''', k=k, c=chip(*d['c']), s=chip(*d['s']), n=d['n'], sc=d['salc'], sal=d['sal'], av=d['aviso'].replace('flex:0 0 auto', 'align-items:flex-start').replace('<button class="btn o sm"><i:editar:13>Corregir NIT</button>', '').replace('<button class="lnk">Ver el saldo a favor</button>', ''),
             k1=kv('Concepto', d['t']), k2=kv('Total', '<b class="num">Q 575.00</b>'), k3=kv('Vence', '10 nov'), pu=puede(d))


mbar_a = T('''<div class="mbar" style="display:{{e.pen.v}}"><button class="btn o" style="flex:0 0 52px" aria-label="Más acciones" onClick="{{m.mas.ir}}"><i:mas:18></button><button class="btn o"><i:imp:16>Imprimir</button><button class="btn v" style="flex:2"><i:cob:16>Cobrar Q 575.00</button></div>
<div class="mbar" style="display:{{e.rej.v}}"><button class="btn o" style="flex:0 0 52px" aria-label="Más acciones" onClick="{{m.mas.ir}}"><i:mas:18></button><button class="btn o">Corregir NIT</button><button class="btn p" style="flex:1.4"><i:refresh:16>Reintentar</button></div>''')
hoja_a = T('''<div style="display:{{m.mas.v}};position:absolute;inset:0;background:rgba(15,23,42,.45);z-index:8;align-items:flex-end" onClick="{{m.no.ir}}"><div class="hoja2" style="background:#fff;border-radius:22px 22px 0 0;padding:10px 12px 18px;width:100%">
 <div style="width:40px;height:4px;border-radius:9px;background:#CBD5E1;margin:0 auto 8px"></div>
 <div style="display:{{e.pen.b}}"><div class="mi" style="padding:12px 10px"><i:enviar:18>Enviar al cliente</div><<a>></div>
 <div style="display:{{e.rej.b}}"><<b>></div></div></div>''', a=menu_mas(EJ['pen']['mas']), b=menu_mas(EJ['rej']['mas']))
CSS_HOJA = '.osc .hoja2{background:#121A2B!important}'
pmbuild('PlanFacturaAccionesMovil.dc.html', 'Factura · barra de acciones · teléfono (vencida y rechazada)',
        mpant(mtop('FAC-A 004513', 'Ferretería El Clavo · noviembre', LUNA), mficha('pen', EJ['pen']) + mficha('rej', EJ['rej']), mbar_a + hoja_a),
        tlogic({'e': (['pen', 'rej'], 'pen'), 'm': (['no', 'mas'], 'no')}), CSS3 + CSS_HOJA)

# ============================ «Anular factura» guiado ============================
PASOS = [('mot', 'Motivo'), ('pag', 'El pago'), ('res', 'Revisar')]


def pasos_an(on):
    h, ok = '', True
    for i, (k, n) in enumerate(PASOS):
        cls = 'on' if k == on else ('ok' if ok else '')
        if k == on:
            ok = False
        h += T('<span class="pc <<c>>"><span class="n"><<x>></span><<n>></span>', c=cls, x=('<i:chk:13>' if cls == 'ok' else i + 1), n=n)
        if i < len(PASOS) - 1:
            h += f'<span class="ln {"ok" if cls == "ok" else ""}"></span>'
    return T('<div class="pasos" style="width:100%"><<h>></div>', h=h)


PAGO = T('''<div class="cd" style="background:#F8FAFC;gap:6px">
 <div style="display:flex;gap:10px;align-items:center"><span class="ico ok" style="width:34px;height:34px;border-radius:11px"><i:cob:16></span><div style="flex:1"><b>Pago #20412 · efectivo · Q 825.00</b><div class="m2">29 nov · Caja Central · Karla Ruiz</div></div></div>
 <<a>><<b>>
</div>''', a=kv('A esta factura (noviembre)', '<b class="num">Q 575.00</b>'), b=kv('A FAC-A 004402 (octubre)', '<span class="num">Q 250.00</span>'))
an_mot = T('''<<pasos>>
<div class="av2 nf" style="align-items:flex-start"><i:info:15><div>Esta factura está <b>pagada</b> y <b>certificada en la SAT</b>. En el siguiente paso eliges qué pasa con el pago; nada se hace hasta que confirmes al final.</div></div>
<<m>>
<div><div class="lb">Explica qué pasó<span class="req">*</span></div><div class="in" style="min-height:64px;align-items:flex-start">Se le facturó Fibra 100, pero desde el 1 nov tiene Fibra 50.</div><div class="ay">Queda en la bitácora y en la SAT.</div></div>
<div class="av2 wa" style="align-items:flex-start"><i:cambio:15><div style="flex:1"><b>¿Solo está mal el NIT o el nombre?</b> No la anules: <button class="lnk">Sustitúyela</button> y sale una nueva igual con los datos bien.</div></div>''',
            pasos=pasos_an('mot'), m=campo('Motivo', 'El precio o el plan estaban mal', True, 'sel'))
an_pag = T('''<<pasos>>
<<pago>>
<div class="lb" style="margin:4px 0 0">¿Qué hacemos con los Q 575.00 de esta factura?</div>
<<o1>>
<<o2>>
<div style="display:{{op.mov.v}};flex-direction:column;gap:6px;margin:-4px 0 0 30px"><div class="in sel">FAC-A 004588 · diciembre 2026 · saldo Q 575.00</div><div class="ay">Solo facturas pendientes de Ferretería El Clavo en Redes del Valle.</div></div>
<<o3>>
<div style="display:{{op.dev.v}};flex-direction:column;gap:8px;margin:-4px 0 0 30px">
 <div class="av2 wa" style="align-items:flex-start"><i:alerta:15><div>El pago se anula <b>completo</b>: la factura de <b>octubre</b> (Q 250.00) vuelve a quedar pendiente y el servicio se revisa para el corte.</div></div>
 <div style="display:flex;gap:10px;align-items:center;font-size:13px"><span class="ck2 on"><i:check:13></span>Entiendo que octubre vuelve a quedar pendiente</div>
</div>''', pasos=pasos_an('pag'), pago=PAGO,
            o1=opc('op', 'fav', 'Dejarlo como saldo a favor del cliente', 'Recomendado. Se aplica solo a su próxima factura. La caja no cambia.', 'saldo'),
            o2=opc('op', 'mov', 'Pasarlo a otra factura', 'Por ejemplo, a la de diciembre que ya se emitió con el plan correcto.', 'mover'),
            o3=opc('op', 'dev', 'Devolver el dinero: anular el pago', 'Si se le devolvió el efectivo o el pago fue un error. Pide el permiso de anular pagos.', 'deshacer'))
RES_ITEMS = lambda fuera: [
    ('ok', 'saldo', 'Pago #20412', '<b>Q 575.00</b> pasan a saldo a favor de Ferretería El Clavo. Los Q 250.00 de octubre no cambian.'),
    (('wa', 'nc', 'Nota de crédito por Q 575.00', 'Ya pasó el plazo para anularla en la SAT (ejemplo con una factura de septiembre: venció el 31 oct). Sale una nota de crédito por todo el total y la factura queda «Acreditada».') if fuera else
     ('wa', 'sello', 'Factura FAC-A 004513 en la SAT', 'Se pide la anulación (estás en plazo hasta el 31 dic). Queda «Anulación en proceso» y se anula sola cuando la SAT confirma, en minutos.')),
    ('nf', 'libro', 'Libro', 'Se revierte el asiento de la factura: ventas e IVA de noviembre bajan Q 575.00.'),
    ('ne', 'wifi', 'Servicio S-000187', 'No cambia: sigue Activo. Si quedara algo vencido, se revisaría para el corte.'),
    ('ne', 'mail', 'Cliente', 'No se le envía nada. Puedes enviarle el saldo a favor después.')]
res_html = lambda fuera: ''.join(T('<div class="pas"><span class="ico <<c>>" style="width:32px;height:32px;border-radius:10px"><i:<<i>>:16></span><div style="flex:1"><b><<t>></b><div class="m2" style="font-size:12.5px;line-height:1.45"><<d>></div></div></div>', c=c, i=i, t=t, d=d) for c, i, t, d in RES_ITEMS(fuera))
an_res = T('''<<pasos>>
<div class="lb" style="margin:0">Esto es lo que va a pasar</div>
<section class="cd" style="padding:2px 14px"><<r>></section>
<<k>>
<div class="m2"><i:candado:12> No se puede deshacer. Queda en la bitácora con tu nombre, el motivo y lo que elegiste para el pago.</div>''', pasos=pasos_an('res'), r=res_html(False),
            k=T('<section class="cd" style="padding:2px 14px;background:#F8FAFC"><<a>><<b>></section>', a=kv('Motivo', 'El precio o el plan estaban mal'), b=kv('El pago', 'Saldo a favor · Q 575.00')))
an_hecho = T('''<div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;padding:16px 0 4px"><span class="ico ok" style="width:56px;height:56px;border-radius:999px"><i:check:26></span><b style="font-size:18px">Anulación pedida a la SAT</b><div class="m2" style="max-width:380px">La factura se anula sola cuando la SAT confirme. Mientras tanto dice «Anulación en proceso».</div></div>
<section class="cd" style="padding:2px 14px">
 <div class="pas"><span class="ico ok" style="width:28px;height:28px;border-radius:999px"><i:chk:14></span><div style="flex:1"><b>Q 575.00 a favor de Ferretería El Clavo</b><div class="m2">Se aplicará a su próxima factura</div></div></div>
 <div class="pas"><span class="ico ok" style="width:28px;height:28px;border-radius:999px"><i:chk:14></span><div style="flex:1"><b>Asiento revertido</b><div class="m2">Reverso #88231 · noviembre</div></div></div>
 <div class="pas"><span class="ico wa" style="width:28px;height:28px;border-radius:999px"><i:reloj:14></span><div style="flex:1"><b>SAT: esperando confirmación</b><div class="m2">Si la SAT la rechaza, la factura sigue vigente y te avisamos aquí y en Avisos.</div></div></div>
</section>''')
an_fuera = T('''<<pasos>>
<div class="av2 wa" style="align-items:flex-start"><i:reloj:15><div><b>Ya pasó el plazo para anularla en la SAT</b> (en este ejemplo la factura es de septiembre: venció el 31 oct). Se hará <b>una nota de crédito por todo el total</b> en el mismo paso. Tú solo eliges qué pasa con el pago.</div></div>
<section class="cd" style="padding:2px 14px"><<r>></section>''', pasos=pasos_an('res'), r=res_html(True))
an_bloq = T('''<div class="av2 er" style="align-items:flex-start"><i:bloq:15><div><b>Esta factura ya no se puede anular ni acreditar.</b> Tiene más de 2 meses desde que se emitió y la SAT ya no acepta notas de crédito sobre ella.</div></div>
<section class="cd" style="padding:2px 14px"><<a>><<b>><<c>></section>
<div class="m2">Si hay que corregir algo, contabilidad lo hace con un ajuste en el libro. El botón de abajo le deja la tarea con esta factura.</div>''',
             a=kv('Emitida', '1 ago 2026'), b=kv('Plazo de la SAT para anular', 'venció el 30 sep'), c=kv('Notas de crédito', 'hasta el 1 oct'))
PIE_AN = T('''<div style="display:{{p.mot.v}};gap:8px;flex:1"><button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><span style="flex:1"></span><button class="btn p" onClick="{{p.pag.ir}}">Siguiente<i:der:15></button></div>
<div style="display:{{p.pag.v}};gap:8px;flex:1"><button class="btn g" onClick="{{p.mot.ir}}"><i:izq:15>Atrás</button><span style="flex:1"></span><button class="btn p" onClick="{{p.res.ir}}">Revisar<i:der:15></button></div>
<div style="display:{{p.res.v}};gap:8px;flex:1"><button class="btn g" onClick="{{p.pag.ir}}"><i:izq:15>Atrás</button><span style="flex:1"></span><button class="btn rr" onClick="{{p.hecho.ir}}"><i:x:15>Anular factura</button></div>
<div style="display:{{p.fuera.v}};gap:8px;flex:1"><button class="btn g" onClick="{{p.pag.ir}}"><i:izq:15>Atrás</button><span style="flex:1"></span><button class="btn rr"><i:nc:15>Anular con nota de crédito</button></div>
<div style="display:{{p.hecho.v}};gap:8px;flex:1"><button class="btn o">Ver el saldo a favor</button><span style="flex:1"></span><button class="btn p" onClick="{{m.no.ir}}">Volver a la factura</button></div>
<div style="display:{{p.bloq.v}};gap:8px;flex:1"><button class="btn g" onClick="{{m.no.ir}}">Cerrar</button><span style="flex:1"></span><button class="btn p"><i:enviar:15>Pasar a contabilidad</button></div>''')
an_body = T('<div style="display:{{p.mot.v}};flex-direction:column;gap:14px"><<a>></div><div style="display:{{p.pag.v}};flex-direction:column;gap:12px"><<b>></div><div style="display:{{p.res.v}};flex-direction:column;gap:12px"><<c>></div><div style="display:{{p.hecho.v}};flex-direction:column;gap:12px"><<d>></div><div style="display:{{p.fuera.v}};flex-direction:column;gap:12px"><<e>></div><div style="display:{{p.bloq.v}};flex-direction:column;gap:12px"><<f>></div>',
            a=an_mot, b=an_pag, c=an_res, d=an_hecho, e=an_fuera, f=an_bloq)
p_an = panel('an', 'x', 'er', 'Anular factura FAC-A 004513', 'Ferretería El Clavo · noviembre 2026 · Q 575.00', an_body, PIE_AN, 600)
fondo_an = T('<div style="display:flex;flex-direction:column;gap:10px;flex:1;min-height:0"><<fr>><div style="display:flex;gap:12px;flex:1;min-height:0"><section class="isla pan" style="flex:1"><div class="ph2"><<seg>></div><<lp>></section></div></div>',
             fr=franja_f('pag', dict(EJ['pag'], n='FAC-A 004513', c=('ok', 'check', 'Pagada'))), seg=seg('dt', [('lin', 'Líneas y pagos', 'lista'), ('fel', 'Factura electrónica', 'sello'), ('his', 'Historial', 'hist')]), lp=cuerpo_lp('pag'))
nota_an = nota_estados('Pasos y casos', 'p', [('mot', '1 · Motivo'), ('pag', '2 · El pago'), ('res', '3 · Revisar'), ('hecho', 'Hecho'), ('fuera', 'Fuera de plazo SAT'), ('bloq', 'Ya no se puede')], 'left:124px;bottom:28px;width:470px')
nota_op = T('<div class="nota" style="left:124px;bottom:136px;width:300px"><b>Qué pasa con el pago</b><div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{op.fav.ir}}">Saldo a favor</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{op.mov.ir}}">Otra factura</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{op.dev.ir}}">Devolver</button></div></div>')
LOG_AN = "out.velo = (st.m === undefined || st.m === 'an') ? 'block' : 'none';\nout.m.an.v = (st.m === undefined || st.m === 'an') ? 'flex' : 'none';"
pbuild('PlanFacturaAnular.dc.html', '«Anular factura» guiado: motivo, qué pasa con el pago (saldo a favor, otra factura o devolver), resumen y resultado',
       shell2('fac', ['Facturas', 'Ferretería El Clavo', 'FAC-A 004513'], fondo_an, VELO.replace('{{mOn}}', '{{velo}}') + p_an + nota_an + nota_op),
       tlogic({'p': (['mot', 'pag', 'res', 'hecho', 'fuera', 'bloq'], 'pag'), 'op': (['fav', 'mov', 'dev'], 'fav'), 'm': (['an', 'no', 'mas'], 'an'), 'r': (['con', 'caj'], 'con'), 'dt': (['lin', 'fel', 'his'], 'lin')}, None, LOG_AN), 900, CSS3)

# --- teléfono
m_an_pag = T('''<<pago>>
<div class="lb" style="margin:2px 0 0">¿Qué hacemos con los Q 575.00?</div>
<<o1>><<o2>><<o3>>
<div style="display:{{op.dev.v}};flex-direction:column;gap:8px"><div class="av2 wa" style="align-items:flex-start"><i:alerta:15><div>Octubre (Q 250.00) vuelve a quedar pendiente.</div></div></div>''', pago=PAGO,
               o1=opc('op', 'fav', 'Saldo a favor', 'Recomendado. Se aplica a su próxima factura.', 'saldo'), o2=opc('op', 'mov', 'Pasarlo a otra factura', 'Diciembre · Q 575.00', 'mover'),
               o3=opc('op', 'dev', 'Devolver: anular el pago', 'Pide el permiso de anular pagos.', 'deshacer'))
m_an_res = T('''<div class="lb" style="margin:0">Esto es lo que va a pasar</div><section class="cd" style="padding:2px 14px"><<r>></section><div class="m2"><i:candado:12> No se puede deshacer. Queda en la bitácora.</div>''', r=res_html(False))
m_top_an = T('<div style="display:{{p.pag.v}};flex-direction:column"><<a>></div><div style="display:{{p.res.v}};flex-direction:column"><<b>></div>', a=mtop('Anular factura', 'Paso 2 de 3 · El pago'), b=mtop('Anular factura', 'Paso 3 de 3 · Revisar'))
m_bar_an = T('<div class="mbar" style="display:{{p.pag.v}}"><button class="btn o" style="flex:0 0 auto">Atrás</button><button class="btn p">Revisar</button></div><div class="mbar" style="display:{{p.res.v}}"><button class="btn o" style="flex:0 0 auto">Atrás</button><button class="btn rr"><i:x:16>Anular factura</button></div>')
pmbuild('PlanFacturaAnularMovil.dc.html', '«Anular factura» guiado · teléfono (el pago y revisar)',
        mpant(m_top_an, T('<div style="padding:0 2px"><<p>></div><div style="display:{{p.pag.v}};flex-direction:column;gap:10px"><<a>></div><div style="display:{{p.res.v}};flex-direction:column;gap:10px"><<b>></div>', p=T('<div style="display:{{p.pag.v}}"><<a>></div><div style="display:{{p.res.v}}"><<b>></div>', a=pasos_an('pag'), b=pasos_an('res')), a=m_an_pag, b=m_an_res), m_bar_an),
        tlogic({'p': (['pag', 'res'], 'pag'), 'op': (['fav', 'mov', 'dev'], 'fav')}), CSS3 + '.pasos .pc{font-size:12px}.pasos .ln{min-width:10px}')

# ============================ Barra de acciones del servicio ============================
MAS_S = T('''<div class="mcap">Facturar</div>
<div class="mi"><i:tag:16><div>Otro cargo<small>Instalación, equipo, visita… (lo de «Nueva factura» de la ficha del cliente)</small></div></div>
<div class="mi"><i:cal:16><div>Varios meses o adelantado<small>Periodos pasados, futuros o con otro monto</small></div></div>
<div class="mi"><i:pausa:16><div>Pausa sin cobro<small>No factura mientras dure</small></div></div>
<div class="mcap">Servicio</div>
<div class="mi"><i:cambio:16>Cambiar plan</div><div class="mi"><i:pausa:16>Suspender</div><div class="mi"><i:vel:16>Limitar velocidad</div><div class="mi"><i:rayo:16>Agregar a una promoción</div><div class="mi"><i:corte:16>Desconectar sesión</div><div class="mi"><i:refresh:16>Sincronizar con el router</div>
<div class="mcap">Cuidado</div>
<div class="mi"><i:edif:16>Cambiar de empresa</div><div class="mi rj"><i:power:16>Retirar el servicio</div>''')
BARS = {
    'deu': ('<span class="b ok"><span class="dot" style="background:currentColor"></span>Activo</span><span class="b er"><i:alerta:13>Noviembre vencida</span>', 'Debe este servicio', 'Q 250.00', '#B91C1C',
            '<button class="btn v" style="padding:11px 18px"><i:cob:16>Cobrar Q 250.00</button><button class="btn o" onClick="{{m.fac.ir}}"><i:fac:16>Nueva factura</button><button class="btn o" onClick="{{m.pro.ir}}"><i:mano:16>Promesa de pago</button>'),
    'dia': ('<span class="b ok"><span class="dot" style="background:currentColor"></span>Activo</span><span class="b qt"><i:check:13>Al día</span>', 'Próxima factura', '1 dic · Q 325.00', '#0F172A',
            '<button class="btn p" onClick="{{m.fac.ir}}"><i:fac:16>Nueva factura</button><button class="btn o" disabled style="opacity:.55;cursor:not-allowed" title="No tiene nada vencido"><i:mano:16>Promesa de pago</button>'),
    'sus': ('<span class="b er"><i:pausa:13>Suspendido por mora</span>', 'Debe este servicio', 'Q 575.00', '#B91C1C',
            '<button class="btn v" style="padding:11px 18px"><i:cob:16>Cobrar Q 250.00 y reactivar</button><button class="btn o" onClick="{{m.pro.ir}}"><i:mano:16>Promesa de pago</button><button class="btn o" onClick="{{m.fac.ir}}"><i:fac:16>Nueva factura</button>'),
}
franjas_s = ''.join(T('''<section class="isla" style="display:{{s.<<k>>.v}};border-radius:20px;padding:14px 18px;align-items:center;gap:14px;flex:0 0 auto">
 <span class="ico ok" style="width:52px;height:52px;border-radius:16px"><i:wifi:24></span>
 <div style="min-width:0;flex:1"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="copy" style="font-size:15px;font-weight:700">S-000412</span><b style="font-size:20px">Casa</b><<ch>></div>
  <div class="m2 el" style="margin-top:3px"><a href="#">Rosa Méndez</a> · Fibra 50 · PPPoE en MK Centro · desde mar 2024</div></div>
 <div style="text-align:right;padding-right:6px;white-space:nowrap"><div class="m2"><<l>></div><b class="num" style="font-size:20px;color:<<c>>"><<v>></b></div>
 <<b>>
 <div style="position:relative"><button class="ib f" style="width:40px;height:40px;border-radius:999px" aria-label="Más acciones del servicio" onClick="{{m.mas.ir}}"><i:mas:18></button>
  <div class="isla" style="display:{{m.mas.b}};position:absolute;right:0;top:46px;width:300px;border-radius:16px;padding:8px;z-index:9"><<mas>></div></div>
</section>''', k=k, ch=ch, l=l, v=v, c=c, b=b, mas=MAS_S) for k, (ch, l, v, c, b) in BARS.items())
REGLA_S = T('''<section class="isla pan" style="width:400px;flex:0 0 auto"><div class="ph2"><i:lista:17><b style="flex:1">La barra del servicio</b><span class="m2">según el servicio y los permisos</span></div>
<div class="sc" style="flex:1;padding:6px 18px">
 <div class="acc"><span class="ai si"><i:cob:13></span><div><b>Cobrar Q …</b><div class="m2">Solo si debe algo. Con el servicio suspendido dice «y reactivar»: al pagar se reactiva solo.</div></div></div>
 <div class="acc"><span class="ai si"><i:fac:13></span><div><b>Nueva factura</b><div class="m2"><b>La mensualidad del servicio</b>: el periodo que toca (o el siguiente, para adelantar), con su plan y adicionales. Otro cargo suelto va en «Más › Otro cargo». Al día, es el botón principal.</div></div></div>
 <div class="acc"><span class="ai si"><i:mano:13></span><div><b>Promesa de pago</b><div class="m2">Del servicio. Cubre todo lo vencido; sin nada vencido se ve gris con «No tiene nada vencido».</div></div></div>
 <div class="acc"><span class="ai no"><i:mas:13></span><div><b>Más</b><div class="m2">Facturar (Otro cargo, Varios meses, Pausa sin cobro) · Servicio (Cambiar plan, Suspender, Limitar…) · Cuidado (Cambiar empresa, Retirar). «Cambiar plan» sigue también en la tarjeta Plan y precio.</div></div></div>
 <div class="acc"><span class="ai no"><i:candado:13></span><div><b>Permisos</b><div class="m2">Cada botón aparece solo con su permiso: pagos.registrar, facturas.emitir_periodos, promesas.crear. Un técnico sin ellos ve solo «Más».</div></div></div>
</div></section>''')
res_s = T('''<div style="display:flex;gap:12px;flex:1;min-height:0">
<section class="isla pan" style="flex:1;min-width:0"><div class="ph2"><<seg>></div>
 <div class="sc" style="flex:1;padding:4px 18px">
  <div class="lh" style="grid-template-columns:minmax(0,1fr) 110px 86px 150px 130px;margin:0 -18px"><span>Periodo</span><span>Número</span><span class="r">Total</span><span>Cobro</span><span>SAT</span></div>
  <<rows>>
 </div></section>
<<regla>></div>''', seg=seg('t', [('res', 'Resumen', 'home'), ('fac', 'Facturas', 'fac', 5), ('pro', 'Promesas', 'mano', 1), ('red', 'Red y equipo', 'router')]), regla=REGLA_S,
             rows=''.join(T('<div class="lr" style="grid-template-columns:minmax(0,1fr) 110px 86px 150px 130px;margin:0 -18px"><b><<a>></b><span class="mono" style="font-size:12.5px"><<n>></span><span class="num r"><<t>></span><span><<c>></span><span><<s>></span></div>', a=a, n=n, t=t, c=chip(*c), s=chip(*s))
                          for a, n, t, c, s in [('Noviembre 2026', 'FAC-A 004512', 'Q 250.00', C_VEN, S_CER), ('Octubre 2026', 'FAC-A 004398', 'Q 250.00', C_PAG, S_CER), ('Septiembre 2026', 'FAC-A 004287', 'Q 250.00', C_PAG, S_CER), ('Agosto 2026', 'FAC-A 004170', 'Q 250.00', C_PAG, S_CER)]))
# Nueva factura del servicio (panel lateral: lista de periodos)
PER = [(False, 'Noviembre 2026', 'Emitida · FAC-A 004512', 'Q 250.00', chip('ne', 'check', 'Ya emitida')),
       (True, 'Diciembre 2026', 'La que toca · vence 10 dic', 'Q 325.00', chip('wa', 'reloj', 'Pendiente')),
       (False, 'Enero 2027', 'Adelantado · vence 10 ene', 'Q 325.00', chip('nf', 'cal', 'Futuro')),
       (False, 'Febrero 2027', 'Adelantado · vence 10 feb', 'Q 325.00', chip('nf', 'cal', 'Futuro'))]
per_rows = ''.join(T('<div class="pf2 <<off>>"><span class="ck2 <<on>>"><<ck>></span><div style="min-width:0"><b style="display:block"><<a>></b><span class="m2"><<b>></span></div><span><<c>></span><b class="num r"><<m>></b></div>',
                     off=('off' if a.startswith('Nov') else ''), on=('on' if on else ''), ck=(T('<i:check:13>') if on else ''), a=a, b=b, c=c, m=m) for on, a, b, m, c in PER)
fac_body = T('''<div class="av2 nf" style="align-items:flex-start"><i:info:15><div>Es la <b>mensualidad del servicio</b>: sale igual que la del cobro automático (plan, adicionales y descuentos) y no se duplica nunca.</div></div>
<div><div class="lb">¿Qué mes?</div><section class="cd" style="padding:0;overflow:hidden"><<rows>></section><div class="ay">Puedes marcar los siguientes para cobrar por adelantado.</div></div>
<section class="cd" style="background:#F8FAFC;padding:4px 14px"><<k1>><<k2>><<k3>><<k4>></section>
<div class="av2 ok" style="align-items:flex-start"><i:saldo:15><div>Rosa tiene <b>Q 75.00 a favor</b>: se aplican solos a esta factura. Quedan por cobrar <b>Q 250.00</b>.</div></div>
<div class="m2">¿Meses antes de que se instalara, o con otro monto? <button class="lnk">Varios meses o adelantado</button></div>''', rows=per_rows,
               k1=kv('Internet Fibra 50 · diciembre', '<span class="num">Q 250.00</span>'), k2=kv('IP pública fija', '<span class="num">Q 75.00</span>'), k3=kv('<b style="color:#0F172A">Total</b>', '<b class="num" style="font-size:17px">Q 325.00</b>'), k4=kv('Vence · cuenta para el corte', '10 dic · desde el 15 dic'))
p_fac = panel('fac', 'fac', 'nf', 'Nueva factura · S-000412 Casa', 'Mensualidad del servicio · Rosa Méndez · Redes del Valle', fac_body,
              '<button class="btn o"><i:tag:15>Otro cargo</button><span style="flex:1"></span><button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><button class="btn p"><i:check:15>Emitir diciembre · Q 325.00</button>', 600)
pro_body = T('''<section class="cd" style="background:#F8FAFC;padding:4px 14px"><<k1>><<k2>></section>
<div><div class="lb">¿Hasta cuándo paga?<span class="req">*</span></div><div style="display:flex;gap:8px"><span class="fc">3 días</span><span class="fc on">5 días · 5 dic</span><span class="fc">7 días</span><span class="fc"><i:cal:13>Otra fecha</span></div></div>
<div class="av2 ok" style="align-items:flex-start"><i:check:15><div><b>Se aprueba sola.</b> Es su 1.ª promesa de 3 permitidas este año. El servicio sigue activo hasta el 5 dic.</div></div>''',
               k1=kv('Cubre', 'todo lo vencido del servicio'), k2=kv('Hoy', '<b class="num">Q 250.00</b> · noviembre'))
m_pro = dlg('pro', 'mano', 'nf', 'Promesa de pago · S-000412', pro_body, '<button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><button class="btn p" onClick="{{m.no.ir}}"><i:check:15>Dar promesa hasta el 5 dic</button>', w=520)
cuerpo_s = T('<<f>><<r>>', f=franjas_s, r=res_s)
nota_s = nota_estados('Cómo está el servicio', 's', [('deu', 'Debe'), ('dia', 'Al día'), ('sus', 'Suspendido')], 'left:124px;bottom:28px;width:330px')
nota_s2 = T('<div class="nota" style="left:470px;bottom:28px;width:390px"><b>Abrir</b><div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><<b>></div></div>',
            b=''.join(f'<button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{{{m.{k}.ir}}}}">{n}</button>' for k, n in [('fac', 'Nueva factura'), ('pro', 'Promesa'), ('mas', 'Más'), ('no', 'Nada')]))
LOG_S = "out.velo = (st.m === 'fac' || st.m === 'pro') ? 'block' : 'none';"
pbuild('PlanServicioAcciones.dc.html', 'Ficha del servicio · barra con Cobrar, Nueva factura (la del servicio) y Promesa de pago',
       shell2('dia', ['Clientes', 'Rosa Méndez', 'S-000412 · Casa'], cuerpo_s, VELO.replace('{{mOn}}', '{{velo}}') + p_fac + m_pro + nota_s + nota_s2),
       tlogic({'s': (['deu', 'dia', 'sus'], 'deu'), 'm': (['no', 'mas', 'fac', 'pro'], 'no'), 't': (['res', 'fac', 'pro', 'red'], 'fac')}, None, LOG_S), 900, CSS3)

# --- teléfono
mini = lambda ico, l, v, c='#0F172A': T('<div class="card" style="padding:9px 10px;min-width:0"><div class="m2" style="display:flex;gap:5px;align-items:center"><i:<<i>>:13><<l>></div><b style="font-size:15px;color:<<c>>" class="el num"><<v>></b></div>', i=ico, l=l, v=v, c=c)
m_srv = T('''<div style="display:{{p.fic.v}};flex-direction:column;gap:10px">
 <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="b ok"><span class="dot" style="background:currentColor"></span>Activo</span><span class="b er"><i:alerta:12>Noviembre vencida</span></div>
 <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><<k1>><<k2>><<k3>></div>
 <section class="cd" style="padding:4px 14px"><<f1>></section>
 <div class="m2">«Factura» emite la mensualidad del servicio. Otro cargo, en «Más».</div>
</div>
<div style="display:{{p.fac.v}};flex-direction:column;gap:10px">
 <div class="av2 nf" style="align-items:flex-start"><i:info:15><div>La <b>mensualidad del servicio</b>, igual que la automática.</div></div>
 <section class="cd" style="padding:0;overflow:hidden"><<per>></section>
 <section class="cd" style="padding:4px 14px"><<t1>><<t2>></section>
 <div class="av2 ok" style="align-items:flex-start"><i:saldo:15><div>Q 75.00 a favor se aplican solos.</div></div>
 <button class="btn o" style="justify-content:center"><i:tag:15>Es otro cargo</button>
</div>''', k1=mini('cob', 'Debe', 'Q 250.00', '#B91C1C'), k2=mini('wifi', 'Sesión', '3 d 4 h', '#166534'), k3=mini('cal', 'Próxima', '1 dic'),
            f1=''.join(T('<div class="tar" style="align-items:flex-start"><div style="flex:1"><b><<a>></b><div style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap"><<c>><<s>></div></div><b class="num"><<t>></b></div>', a=a, t=t, c=chip(*c), s=chip(*s)) for a, t, c, s in [('Noviembre 2026', 'Q 250.00', C_VEN, S_CER), ('Octubre 2026', 'Q 250.00', C_PAG, S_CER), ('Septiembre 2026', 'Q 250.00', C_PAG, S_CER)]),
            per=per_rows.replace('grid-template-columns:22px', 'x').replace('class="pf2', 'style="grid-template-columns:22px minmax(0,1fr) 78px;padding:11px 12px" class="pf2').replace('<span><span class="b', '<span style="display:none"><span class="b'),
            t1=kv('Total', '<b class="num">Q 325.00</b>'), t2=kv('Vence', '10 dic'))
m_top_s = T('<div style="display:{{p.fic.v}};flex-direction:column"><<a>></div><div style="display:{{p.fac.v}};flex-direction:column"><<b>></div>', a=mtop('<span class="mono">S-000412</span> · Casa', 'Rosa Méndez · Fibra 50', LUNA), b=mtop('Nueva factura', 'S-000412 · mensualidad', LUNA))
m_bar_s = T('''<div class="mbar" style="display:{{p.fic.v}};gap:6px"><button class="btn o" style="flex:0 0 46px;padding:13px 0" aria-label="Más acciones" onClick="{{m.mas.ir}}"><i:mas:18></button><button class="btn o" style="padding:13px 6px" onClick="{{p.fac.ir}}"><i:fac:16>Factura</button><button class="btn o" style="padding:13px 6px"><i:mano:16>Promesa</button><button class="btn v" style="flex:1.6;padding:13px 6px"><i:cob:16>Cobrar Q 250</button></div>
<div class="mbar" style="display:{{p.fac.v}}"><button class="btn o" style="flex:0 0 auto">Cancelar</button><button class="btn p"><i:check:16>Emitir · Q 325.00</button></div>''')
hoja_s = T('''<div style="display:{{m.mas.v}};position:absolute;inset:0;background:rgba(15,23,42,.45);z-index:8;align-items:flex-end" onClick="{{m.no.ir}}"><div class="hoja2 sc" style="background:#fff;border-radius:22px 22px 0 0;padding:10px 12px 18px;width:100%;max-height:80%">
 <div style="width:40px;height:4px;border-radius:9px;background:#CBD5E1;margin:0 auto 8px"></div><<m>></div></div>''', m=MAS_S)
pmbuild('PlanServicioAccionesMovil.dc.html', 'Ficha del servicio · barra (Factura, Promesa, Cobrar) · teléfono',
        mpant(m_top_s, m_srv, m_bar_s + hoja_s), tlogic({'p': (['fic', 'fac'], 'fic'), 'm': (['no', 'mas'], 'no')}), CSS3 + CSS_HOJA)

# ============================ Empresa: un solo lugar ============================
SECS = [('res', 'home', 'Resumen', 'Lo que falta para facturar', None),
        ('dat', 'edif', 'Datos y marca', 'NIT, razón social, logo, correo', 'ok'),
        ('con', 'tel', 'Contacto y cómo pagar', 'Aviso de cobro y portal', 'ok'),
        ('reg', 'banco', 'Régimen e impuestos', 'General · agente de retención', 'ok'),
        ('fra', 'frase', 'Frases de la factura', '2 automáticas · 0 a mano', 'ok'),
        ('est', 'tienda', 'Establecimientos', '2 de la SAT', 'ok'),
        ('fel', 'sello', 'Factura electrónica', 'Falta probar producción', 'wa'),
        ('ban', 'banco', 'Cuentas bancarias', '3 cuentas', 'ok'),
        ('caj', 'caja', 'Cajas y efectivo', 'Fondo Q 200 · caja chica Q 2,000', 'ok')]
STI = {'ok': '<i:chk:13>', 'wa': '<i:alerta:12>', 'ne': '<i:mas:12>'}


def secnav(grp='sec'):
    h = ''
    for k, i, t, s, st in SECS:
        h += T('<div class="secn {{<<g>>.<<k>>.cls}}" onClick="{{<<g>>.<<k>>.ir}}"><i:<<i>>:17><div style="min-width:0;flex:1"><<t>><small class="el"><<s>></small></div><<st>></div>', g=grp, k=k, i=i, t=t, s=s,
               st=(T('<span class="st <<c>>"><<x>></span>', c=st, x=STI[st]) if st else ''))
    return h


def aj_nav():
    grupos = [('Empresa y fiscal', [('edif', 'Empresas', True)]),
              ('Facturación y cobro', [('fac', 'Plantillas de facturación', False), ('codigo', 'Plantillas de documentos', False), ('doc', 'Conceptos y adicionales', False), ('calc', 'Reglas de cobro y libro', False), ('lista', 'Bancos de origen', False), ('tarjeta', 'Proveedores de cobro', False)]),
              ('Clientes y portal', [('tag', 'Campos personalizados', False), ('llave', 'Contraseña del portal', False)])]
    h = ''
    for g, its in grupos:
        h += f'<div class="ng">{g}</div>' + ''.join(T('<span class="ni <<o>>"><i:<<i>>:16><<t>><<n>></span>', o=('on' if on else ''), i=i, t=t, n=(' <span class="nuevo" style="margin-left:auto">todo junto</span>' if on else '')) for i, t, on in its)
    return T('''<aside class="isla" style="width:250px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px"><i:bus:15>Buscar un ajuste…</div><div class="sc" style="flex:1"><<h>></div></aside>''', h=h)


tsec = lambda k, i, t, s, st, extra='': T('<div class="tsec" onClick="{{sec.<<k>>.ir}}"><span class="ico <<c>>" style="width:36px;height:36px;border-radius:11px"><i:<<i>>:17></span><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small><<x>></div><span class="st <<st>>"><<sx>></span></div>',
                                          k=k, c=('wa' if st == 'wa' else 'nf'), i=i, t=t, s=s, x=extra, st=st, sx=STI[st])
sec_res = T('''<div class="av2 wa" style="align-items:flex-start"><i:alerta:16><div style="flex:1"><b>Falta 1 cosa para facturar en producción:</b> probar las credenciales de producción del certificador. Hoy certifica en pruebas.</div><button class="btn p sm" onClick="{{sec.fel.ir}}">Completar</button></div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><<t>></div>
<div class="m2"><i:info:13> Cada tarjeta abre su sección aquí mismo. Lo que es de todas las empresas (plantillas, conceptos, bancos de origen) sigue en su lugar de Ajustes.</div>''',
              t=''.join(tsec(k, i, t, s, st) for k, i, t, s, st in SECS[1:]))
sec_dat = T('''<div class="g2"><<a>><<b>></div><div class="g2"><<c>><<d>></div><<e>>
<div style="display:flex;gap:12px;align-items:center"><span style="width:56px;height:56px;border-radius:14px;background:linear-gradient(135deg,#4F46E5,#06B6D4)"></span><div style="flex:1"><b>Logo</b><div class="m2">Sale en facturas, recibos y el portal</div></div><button class="btn o sm"><i:subir:13>Cambiar</button></div>''',
            a=campo('NIT', '4518823-1', True, 'auto', 'Se cambia con «Cambiar de país o NIT» (solo admin)'), b=campo('Nombre comercial', 'Redes del Valle', True),
            c=campo('Razón social', 'Redes del Valle, Sociedad Anónima', True), d=campo('Correo de facturación', 'facturas@redesdelvalle.gt', True, '', '', 'mail'),
            e=campo('Dirección fiscal', '4.ª calle 2-15, zona 1, Chimaltenango', True, '', '', 'mapa'))
sec_reg = T('''<div class="g2"><<a>><<b>></div>
<div class="sec" style="margin:4px 0 0">Marcas de la SAT</div>
<<t1>>
<div class="cd" style="background:#F8FAFC;gap:6px;display:{{ret.si.v}}">
 <div class="cdh" style="margin:0"><i:info:15>Al encenderla, Argos hace esto solo</div>
 <div class="kv2"><span><i:frase:14> Frase en la factura</span><span>agrega la <b>tipo 2</b> «Agente de Retención del IVA»</span></div>
 <div class="kv2"><span><i:cal:14> Calendario fiscal</span><span>aparece cada mes «Retenciones de IVA»</span></div>
 <div class="kv2"><span><i:hist:14> Desde</span><span>la fecha de la resolución; lo emitido antes no cambia</span></div>
</div>
<<t2>>
<div class="m2">¿Tus clientes te retienen IVA? Eso no es de la empresa: se marca en cada cliente («Tipo de impuesto: Agente retenedor de IVA»).</div>''',
            a=campo('Régimen', 'General del IVA', True, 'sel', 'Vigente desde 1 ene 2024 · <button class=lnk>Cambiar con fecha</button>', 'banco'), b=campo('ISR', 'Sobre utilidades (trimestral)', True, 'sel'),
            t1=T('<div class="tgl" onClick="{{ret.si.ir}}" style="cursor:pointer"><span class="ico nf" style="width:34px;height:34px;border-radius:11px"><i:ret:16></span><div style="flex:1;min-width:0"><b>Agente de retención del IVA <span class="nuevo">nuevo</span></b><small>Enciéndelo solo si la SAT te nombró agente de retención (te llega una resolución).</small></div><span class="tg {{ret.si.cls}}"><i></i></span></div>'),
            t2=tgl(False, 'Exportador', 'Solo si vendes servicios al extranjero. Agrega su frase.'))
FRASES = [('auto', 'Tipo 1 · escenario 1', '«Sujeto a pagos trimestrales ISR»', 'Por el régimen General'),
          ('nuevo', 'Tipo 2 · escenario 1', '«Agente de Retención del IVA»', 'Por la marca «Agente de retención del IVA» · desde 1 dic 2026')]
sec_fra = T('''<div class="m2">Las frases son textos que la SAT pide en cada factura. Argos pone solas las que salen de tu régimen y tus marcas; aquí solo agregas las que te pida tu contador.</div>
<section class="cd" style="padding:4px 14px"><<f>></section>
<div style="display:flex;gap:8px"><button class="btn o sm"><i:mas1:13>Agregar frase a mano</button><span style="flex:1"></span><button class="lnk">Historial de frases</button></div>''',
            f=''.join(T('<div class="fr"><span class="ico <<c>>" style="width:32px;height:32px;border-radius:10px"><i:frase:15></span><div style="flex:1;min-width:0"><b><<q>></b><div class="m2"><<t>> · <<o>></div></div><<ch>></div>', c=('cy' if k == 'nuevo' else 'nf'), q=q, t=t, o=o,
                        ch=(chip('cy', 'rayo', 'Se agregó sola') if k == 'nuevo' else chip('qt', 'candado', 'Automática'))) for k, t, q, o in FRASES))
sec_fel = T('''<div class="av2 wa" style="align-items:flex-start"><i:alerta:16><div><b>Certifica en pruebas.</b> Para pasar a producción, guarda las credenciales de producción y pruébalas.</div></div>
<div class="g2"><<a>><<b>></div>
<div class="g2"><<c>><<d>></div>
<section class="cd" style="padding:4px 14px"><<k1>><<k2>></section>
<div style="display:flex;gap:8px"><button class="btn o sm"><i:llave:13>Credenciales de producción</button><button class="btn p sm"><i:play:13>Probar producción</button></div>
<div class="m2"><i:candado:12> Las credenciales solo las cambia un admin y nunca se muestran (***).</div>''',
            a=campo('Certificador', 'INFILE', True, 'sel'), b=campo('¿Es obligatoria?', 'Sí, toda venta se certifica', True, 'sel'),
            c=campo('Cuándo se certifica', 'Al cobrar la factura', True, 'sel', 'Mientras no se cobre es un aviso de cobro'), d=campo('Ambiente', 'Pruebas', False, 'auto'),
            k1=kv('Pruebas', chip('ok', 'check', 'Probada · 28 nov')), k2=kv('Producción', chip('wa', 'alerta', 'Sin probar')))
sec_gen = lambda filas, boton: T('<section class="cd" style="padding:4px 14px"><<f>></section><div style="display:flex;gap:8px"><<b>></div>', f=''.join(kv(a, b) for a, b in filas), b=boton)
sec_con = sec_gen([('Teléfono de atención', '5512-3344'), ('Horario', 'Lun a sáb · 8:00 a 18:00'), ('Cómo pagar', 'Caja, depósito, transferencia y en línea')], '<button class="btn o sm"><i:editar:13>Editar</button>')
sec_est = sec_gen([('1 · Casa matriz', 'Chimaltenango · activo'), ('2 · Agencia El Tejar', 'El Tejar · activo')], '<button class="btn o sm"><i:mas1:13>Agregar establecimiento</button>')
sec_ban = sec_gen([('Banrural · monetaria', '***4521 · depósitos'), ('BI · monetaria', '***0098 · transferencias y ACH'), ('G&T · ahorro', '***7710 · remesas')], '<button class="btn o sm"><i:mas1:13>Agregar cuenta</button>')
sec_caj = sec_gen([('Fondo de cambio', 'Q 200.00 por caja'), ('Caja chica', 'Q 2,000.00 · sin tope por gasto'), ('Custodia', '1 día hábil · Q 5,000.00 por persona'), ('«Lo deposito yo»', 'encendido')], '<button class="btn o sm"><i:editar:13>Editar</button><button class="btn g sm">Ver las cajas</button>')
SEC_HTML = {'res': sec_res, 'dat': sec_dat, 'con': sec_con, 'reg': sec_reg, 'fra': sec_fra, 'est': sec_est, 'fel': sec_fel, 'ban': sec_ban, 'caj': sec_caj}
TIT = {k: (t, s) for k, i, t, s, st in SECS}
contenido = ''.join(T('<div style="display:{{sec.<<k>>.v}};flex-direction:column;flex:1;min-height:0"><div class="ph2"><b style="font-size:16px;flex:1"><<t>></b><<x>></div><div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:14px"><<h>></div><<pie>></div>',
                      k=k, t=TIT[k][0], x=('<span class="m2">8 secciones · 7 completas</span>' if k == 'res' else '<button class="ib" aria-label="Ayuda de la sección"><i:ayuda:16></button>'), h=h,
                      pie=('' if k == 'res' else '<div class="pf"><span class="m2" style="flex:1">Solo cambia Redes del Valle.</span><button class="btn g">Descartar</button><button class="btn p" onClick="{{m.conf.ir}}"><i:check:15>Guardar</button></div>'))
                    for k, h in SEC_HTML.items())
pagina_emp = T('''<div style="display:flex;gap:12px;flex:1;min-height:0"><<nav>>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px">
 <div style="display:flex;align-items:center;gap:12px;flex:0 0 auto">
  <span style="width:44px;height:44px;border-radius:13px;background:linear-gradient(135deg,#4F46E5,#06B6D4);flex:0 0 auto"></span>
  <div style="min-width:0"><h1 class="h1">Redes del Valle</h1><div class="sub">NIT 4518823-1 · Régimen General</div></div>
  <span style="flex:1"></span><<emp>><button class="btn o sm" onClick="{{modo.asis.ir}}"><i:mas1:14>Nueva empresa</button><<ay>><<tema>></div>
 <section class="isla" style="border-radius:16px;padding:10px 16px;display:flex;align-items:center;gap:12px;flex:0 0 auto"><b style="font-size:13.5px">Lista para facturar</b><div class="prog"><i style="width:88%"></i></div><b class="num" style="font-size:13.5px">7 de 8</b><button class="lnk" onClick="{{sec.fel.ir}}">Completar lo que falta</button></section>
 <div style="display:flex;gap:12px;flex:1;min-height:0">
  <section class="isla pan" style="width:270px;flex:0 0 auto"><div class="sc" style="flex:1;padding:8px"><<sn>></div></section>
  <section class="isla pan" style="flex:1;min-width:0"><<cont>></section>
 </div>
</div></div>''', nav=aj_nav(), emp=emp('Redes del Valle'), ay=AY('Ayuda: configurar una empresa'), tema=TEMA_HINT, sn=secnav(), cont=contenido)
# Asistente de una empresa nueva: los mismos pasos, uno tras otro
ASIS = [('dat', 'Datos y marca'), ('reg', 'Régimen e impuestos'), ('fra', 'Frases'), ('est', 'Establecimientos'), ('fel', 'Factura electrónica'), ('ban', 'Cuentas bancarias'), ('caj', 'Cajas y efectivo'), ('fin', 'Listo')]
asis_pasos = ''.join(T('<div class="stp <<c>>"><span class="n"><<n>></span><div><b><<t>></b><small><<s>></small></div></div>', c=c, n=(T('<i:chk:13>') if c == 'ok' else i + 1), t=t, s=s)
                     for i, ((k, t), c, s) in enumerate(zip(ASIS, ['ok', 'on', '', '', '', '', '', ''], ['Fibra del Sur · NIT 8812234-5', 'Ahora', 'Se llenan solas con el régimen', 'Al menos la casa matriz', 'Certificador y credenciales', 'Opcional, puedes saltarlo', 'Se usan los de fábrica', 'Revisa y empieza a facturar'])))
asis = T('''<div style="display:flex;gap:12px;flex:1;min-height:0">
<section class="isla pan" style="width:300px;flex:0 0 auto"><div class="ph2"><div style="flex:1"><b style="font-size:16px">Nueva empresa</b><div class="m2">Paso 2 de 8</div></div></div>
 <div style="padding:10px 16px 0"><div class="prog" style="display:block"><i style="width:19%"></i></div></div>
 <div class="sc" style="flex:1;padding:8px"><<p>></div>
 <div class="pf m2"><i:info:14>Puedes salir cuando quieras: queda guardado lo hecho y la empresa dice qué le falta.</div></section>
<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><span class="ico nf"><i:banco:18></span><div style="flex:1"><b style="font-size:17px">Régimen e impuestos</b><div class="m2">Fibra del Sur · con esto Argos sabe qué impuestos calcular y qué frases poner</div></div><button class="ib" aria-label="Cerrar el asistente" onClick="{{modo.pag.ir}}"><i:cerrar:17></button></div>
 <div class="sc" style="flex:1;padding:16px 22px;display:flex;flex-direction:column;gap:14px;max-width:760px"><<reg>></div>
 <div class="pf"><button class="btn g"><i:izq:15>Atrás</button><span style="flex:1"></span><button class="btn g">Lo completo después</button><button class="btn p">Guardar y seguir<i:der:15></button></div>
</section></div>''', p=asis_pasos, reg=sec_reg.replace('{{ret.si', '{{ret2.si').replace('Vigente desde 1 ene 2024 · <button class=lnk>Cambiar con fecha</button>', 'Desde qué fecha: 1 dic 2026'))
cuerpo_emp = T('<div style="display:{{modo.pag.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<a>></div><div style="display:{{modo.asis.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<b>></div>', a=pagina_emp, b=asis)
m_conf = dlg('conf', 'ret', 'nf', '¿Guardar como agente de retención del IVA?', T('''<<f>>
<div class="cd" style="background:#F8FAFC;padding:4px 14px"><<a>><<b>><<c>></div>''', f=T('<div class="g2"><<x>><<y>></div>', x=campo('Desde', '1 dic 2026', True, 'sel', 'Fecha de la resolución de la SAT', 'cal'), y=campo('N.º de resolución', '~Opcional', False)),
                                                                                                                 a=kv('Facturas desde el 1 dic', 'llevan la frase tipo 2'), b=kv('Calendario fiscal', '«Retenciones de IVA» cada mes'), c=kv('Lo emitido antes', 'no cambia')),
              '<button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><button class="btn p" onClick="{{m.no.ir}}"><i:check:15>Sí, guardar</button>', w=540)
nota_emp = nota_estados('Secciones', 'sec', [('res', 'Resumen'), ('reg', 'Régimen · agente de retención'), ('fra', 'Frases'), ('fel', 'Lo que falta')], 'left:124px;bottom:28px;width:470px')
nota_emp2 = T('<div class="nota" style="left:124px;bottom:136px;width:330px"><b>Más</b><div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{m.conf.ir}}">Confirmar la marca</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{modo.asis.ir}}">Asistente: empresa nueva</button><button class="fc" style="padding:5px 10px;font-size:12px;background:transparent;color:#E2E8F0;border-color:#334155" onClick="{{modo.pag.ir}}">Página</button></div></div>')
LOG_E = "out.velo = st.m === 'conf' ? 'block' : 'none';\nout.mgE = st.modo === 'asis' ? 'Nueva empresa' : 'Redes del Valle';"
pbuild('PlanEmpresaConfig.dc.html', 'Empresa en un solo lugar: secciones con su estado, «Lista para facturar», agente de retención del IVA y asistente de empresa nueva',
       shell2('aj', ['Ajustes', 'Empresas', '{{mgE}}'], cuerpo_emp, VELO.replace('{{mOn}}', '{{velo}}') + m_conf + nota_emp + nota_emp2),
       tlogic({'sec': ([k for k, *_ in SECS], 'reg'), 'ret': (['no', 'si'], 'si'), 'ret2': (['no', 'si'], 'no'), 'modo': (['pag', 'asis'], 'pag'), 'm': (['no', 'conf'], 'no')}, None, LOG_E), 900, CSS3)

# --- teléfono
m_emp_lista = T('''<section class="isla" style="border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:8px"><div style="display:flex;align-items:center;gap:8px"><b style="font-size:13.5px;flex:1">Lista para facturar</b><b class="num">7 de 8</b></div><div class="prog" style="display:block"><i style="width:88%"></i></div>
 <div class="m2">Falta probar la factura electrónica en producción.</div></section>
<section class="cd" style="padding:6px"><<s>></section>''', s=secnav('p').replace('{{p.reg.ir}}', '{{p.reg.ir}}'))
m_emp_reg = T('''<<a>><<b>>
<<t1>>
<div class="cd" style="background:#F8FAFC;gap:4px;padding:6px 14px"><div class="cdh" style="margin:4px 0"><i:info:14>Argos hace esto solo</div><<k1>><<k2>></div>
<<t2>>
<div class="m2">¿Tus clientes te retienen IVA? Eso se marca en cada cliente.</div>''', a=campo('Régimen', 'General del IVA', True, 'sel', '', 'banco'), b=campo('ISR', 'Sobre utilidades (trimestral)', True, 'sel'),
                t1=tgl(True, 'Agente de retención del IVA', 'Solo si la SAT te nombró agente (resolución).'), t2=tgl(False, 'Exportador', 'Solo si vendes al extranjero.'),
                k1=kv('Frase', 'tipo 2 en cada factura'), k2=kv('Calendario', '«Retenciones de IVA» mensual'))
m_top_emp = T('<div style="display:{{p.res.v}};flex-direction:column"><<a>></div><div style="display:{{p.reg.v}};flex-direction:column"><<b>></div>', a=mtop('Redes del Valle', 'Ajustes · Empresas', LUNA), b=mtop('Régimen e impuestos', 'Redes del Valle', LUNA))
m_bar_emp = T('<div class="mbar" style="display:{{p.res.v}}"><button class="btn p" onClick="{{p.fel.ir}}"><i:alerta:16>Completar lo que falta</button></div><div class="mbar" style="display:{{p.reg.v}}"><button class="btn o" style="flex:0 0 auto">Descartar</button><button class="btn p"><i:check:16>Guardar</button></div>')
LOG_EM = "const pv = st.p === undefined ? 'res' : st.p; out.p.res.v = (pv === 'reg') ? 'none' : 'flex'; out.p.reg.v = pv === 'reg' ? 'flex' : 'none';"
pmbuild('PlanEmpresaConfigMovil.dc.html', 'Empresa en un solo lugar · teléfono (secciones y régimen con agente de retención)',
        mpant(m_top_emp, T('<div style="display:{{p.res.v}};flex-direction:column;gap:10px"><<a>></div><div style="display:{{p.reg.v}};flex-direction:column;gap:12px"><<b>></div>', a=m_emp_lista, b=m_emp_reg), m_bar_emp),
        tlogic({'p': ([k for k, *_ in SECS], 'res')}, None, LOG_EM), CSS3)
print('ok')
