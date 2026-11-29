# Cajas sin factura (B11) y cajas (B1/B9) · propuesta (pendiente de aprobación del PM, 29 nov 2026).
# Tableros (escritorio y teléfono):
#   B11CajaSinFactura(+Movil)   configurar la caja sin factura y cobrar en ella (aviso, pago mixto bloqueado)
#   B11Recibo(+Movil)           recibo no fiscal impreso: ticket 80 mm y hoja carta; numeración por empresa
#   B11FacturaRecibo(+Movil)    «Pagada · Recibo #N» en la lista de facturas y en la factura
#   B11CargoNoFacturable(+Movil) «Este cargo no se factura» en conceptos y en Nueva factura (422 cargo_mixto)
#   B11ReporteRecibos(+Movil)   reporte «Cobros en cajas sin factura» (GET /recibos)
#   B11AjustesCajas(+Movil)     Ajustes › Cajas y efectivo (GET/PUT /cajas/ajustes)
#   B11NuevaCaja(+Movil)        «Nueva caja» con tipo, con o sin factura y fondo (POST /cajas)
# API: PR #331/#350 (ledger/cajas, billing/recibos), plan: .claude/integration/contratos/plan-contabilidad.md §5.7.
# Uso: python3 cajas_b11.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 cajas_b11.py
import os
_GEN = os.path.dirname(os.path.abspath(__file__))
# pend_base.py y lo común de conta_plan.py (estilos de indicadores y ayuda «?»), sin generar sus tableros
_cp = open(os.path.join(_GEN, 'conta_plan.py')).read()
exec(_cp.split('# ============================ 1 ·')[0])

ic.update({
    'recibo': '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    'sinfac': '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="m3 3 18 18"/>',
    'mas2': '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
})

CSSB = '''
.sc>*{flex-shrink:0}
.opc{border:1.5px solid #E2E8F0;border-radius:14px;padding:12px 14px;display:flex;gap:10px;align-items:flex-start;cursor:pointer;background:#fff;flex:1;min-width:0}
.opc.on{border-color:#4F46E5;background:#EEF2FF;box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.opc .rd2{margin-top:2px}.opc.on .rd2{border:5.5px solid #4F46E5}
.opc b{font-size:14px;display:block}.opc small{font-size:12px;color:#64748B;display:block;line-height:1.4}
.opc.off{opacity:.55;cursor:not-allowed}
.chp{display:inline-flex;align-items:center;gap:6px;padding:5px 6px 5px 10px;border-radius:999px;background:#F1F5F9;font-size:12.5px;font-weight:600;color:#334155}
.chp .ib{width:22px;height:22px;border-radius:999px}
.tgl{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid #E6E8F0;border-radius:14px;background:#fff}
.tgl b{font-size:14px;display:block}.tgl small{font-size:12px;color:#64748B;display:block;line-height:1.4}
.fx2{display:grid;grid-template-columns:22px minmax(0,1fr) 110px;gap:12px;align-items:center;padding:12px 16px;border-bottom:1px solid #F1F5F9;font-size:13px}
.fx2.off{background:#FAFAFB}.fx2.off b,.fx2.off .num{color:#94A3B8}
.hojac{width:440px;background:#fff;border:1px solid #E2E8F0;box-shadow:0 12px 30px rgba(15,23,42,.14);padding:26px 28px;font-size:11.5px;line-height:1.5;color:#0F172A;display:flex;flex-direction:column;gap:10px}
.hojac table{width:100%;border-collapse:collapse}.hojac th{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#64748B;text-align:left;border-bottom:1px solid #CBD5E1;padding:5px 0}
.hojac td{padding:6px 0;border-bottom:1px solid #F1F5F9}
.nof{border:1.5px solid #0F172A;border-radius:6px;padding:4px 8px;font-weight:700;font-size:11px;letter-spacing:.04em;text-transform:uppercase;display:inline-block}
.sello{position:absolute;transform:rotate(-14deg);border:3px solid #B91C1C;color:#B91C1C;font-weight:800;font-size:28px;letter-spacing:.12em;padding:4px 16px;border-radius:8px;opacity:.8}
.anv{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid #F1F5F9}
.anv:last-child{border-bottom:0}
.ni{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:10px;font-size:13.5px;color:#334155;cursor:pointer}
.ni.on{background:#EEF2FF;color:#3730A3;font-weight:600}
.ng{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;padding:12px 10px 4px}
.cnt2{display:inline-flex;align-items:center;border:1px solid #CBD5E1;border-radius:12px;overflow:hidden}
.cnt2 span{padding:9px 12px;font-size:14px}.cnt2 .ib{border-radius:0;width:38px;height:38px}
.met{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 8px;border-radius:14px;border:1.5px solid #E2E8F0;font-size:13px;font-weight:600;color:#334155;cursor:pointer;background:#fff;font-family:inherit}
.met.on{border-color:#4F46E5;background:#EEF2FF;color:#3730A3;box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.osc .met{background:#0F1524;border-color:#2A3550;color:#CBD5E1}.osc .met.on{background:rgba(129,140,248,.14);border-color:#818CF8;color:#C7D2FE}
.osc .tk80{color:#E2E8F0}
.osc .opc,.osc .tgl,.osc .hojac{background:#121A2B!important;border-color:#1E2638!important;color:#E2E8F0}
.osc .opc.on{background:rgba(129,140,248,.14)!important;border-color:#818CF8!important}.osc .opc.on .rd2{border-color:#818CF8}
.osc .opc b,.osc .tgl b{color:#F1F5F9}.osc .opc small,.osc .tgl small{color:#94A3B8}
.osc .chp{background:#1E2638;color:#E2E8F0}
.osc .fx2{border-color:#1A2235}.osc .fx2.off{background:#0F1524}
.osc .hojac th{color:#94A3B8;border-color:#2A3550}.osc .hojac td{border-color:#1A2235}.osc .nof{border-color:#E2E8F0}
.osc .ni{color:#CBD5E1}.osc .ni.on{background:rgba(129,140,248,.16);color:#C7D2FE}.osc .ng{color:#94A3B8}
.osc .cnt2{border-color:#2A3550}.osc .anv{border-color:#1A2235}
'''
CSS_ALL = CSSP + CSSB

opc = lambda grp, i, tit, sub, ico='': T('<div class="opc {{<<g>>.<<i>>.cls}}" onClick="{{<<g>>.<<i>>.ir}}"><span class="rd2"></span><div style="flex:1;min-width:0"><b><<ic>><<t>></b><small><<s>></small></div></div>', g=grp, i=i, t=tit, s=sub, ic=(f'<i:{ico}:15> ' if ico else ''))
opf = lambda on, tit, sub: T('<div class="opc <<o>>"><span class="rd2"></span><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small></div></div>', o='on' if on else '', t=tit, s=sub)
tgl = lambda on, tit, sub, extra='': T('<div class="tgl"><div style="flex:1;min-width:0"><b><<t>></b><small><<s>></small></div><<x>><span class="tg <<o>>"><i></i></span></div>', o='on' if on else '', t=tit, s=sub, x=extra)
chp = lambda txt: T('<span class="chp"><<t>><button class="ib" aria-label="Quitar"><i:cerrar:12></button></span>', t=txt)
SINF = ('cy', 'sinfac', 'Sin factura')
CONF = ('ne', 'sello', 'Con factura')
LUNA = '<button class="ib f" style="width:38px;height:38px;border-radius:999px" onClick="{{tTema}}" aria-label="Tema"><i:luna:17></button>'
CERRAR_M = '<button class="ib" aria-label="Cerrar" onClick="{{m.no.ir}}"><i:cerrar:17></button>'


def panel(mid, ico, icls, tit, sub, body, pie, w=560):
    """Panel lateral (formularios de más de 3 campos), como «Nueva factura» de PlanClienteFiscal."""
    return T('''<aside class="isla" role="dialog" aria-label="<<t>>" style="display:{{m.<<id>>.v}};position:absolute;right:16px;top:16px;bottom:16px;width:<<w>>px;border-radius:22px;z-index:9;flex-direction:column">
 <div class="ph2"><span class="ico <<ic>>"><i:<<i>>:18></span><div style="flex:1;min-width:0"><b style="font-size:17px"><<t>></b><div class="m2"><<s>></div></div><<x>></div>
 <div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:14px"><<b>></div>
 <div class="pf"><<p>></div>
</aside>''', id=mid, w=w, ic=icls, i=ico, t=tit, s=sub, b=body, p=pie, x=CERRAR_M)


def mpant(top, cuerpo, barras):
    return T('<div style="height:100%;display:flex;flex-direction:column;position:relative"><<t>><div class="sc" style="flex:1;padding:0 12px 12px;display:flex;flex-direction:column;gap:10px"><<c>></div><<b>></div>', t=top, c=cuerpo, b=barras)


# ============================ Lista de cajas (pestaña «Cajas» de Cajas y efectivo) ============================
CAJAS = [
    ('cen', 'Caja Central', 'Turno abierto desde 08:02', 'cob', 'Cobros', CONF, 'Karla Ruiz', 'Todos con permiso de caja', 'Q 200.00', 'de la empresa', 'Ticket 80 mm'),
    ('z4', 'Caja Zona 4', 'Cerrada · ayer 18:10', 'cob', 'Cobros', CONF, 'José Tum', 'Todos con permiso de caja', 'Q 200.00', 'de la empresa', 'Ticket 80 mm'),
    ('vin', 'Ventanilla interna', 'Cerrada · hoy 12:30', 'cob', 'Cobros', SINF, 'Karla Ruiz', 'Solo 2 personas', 'Q 200.00', 'de la empresa', 'Ticket 80 mm'),
    ('chc', 'Caja chica Central', 'Cuadra · Q 1,180.00', 'pos', 'Caja chica', CONF, 'Sofía Méndez', 'Todos con permiso de caja', 'Q 2,000.00', 'de la empresa', 'Carta'),
    ('chi', 'Caja chica interna', 'Cuadra · Q 340.00', 'pos', 'Caja chica', SINF, 'Marta Gómez', 'Solo 1 persona', 'Q 500.00', 'propio', 'Carta'),
]
CL = 'minmax(0,1.5fr) 120px 140px minmax(0,1fr) minmax(0,1.1fr) 120px 110px 28px'


def lista_cajas(sel='vin', clic='cfg'):
    filas = ''.join(T('<div class="lr <<on>>" style="grid-template-columns:<<c>>" onClick="{{m.<<k>>.ir}}"><div style="display:flex;gap:10px;align-items:center"><span class="ico <<icl>>" style="width:34px;height:34px;border-radius:11px"><i:<<ti>>:16></span><div style="min-width:0"><b class="el" style="display:block"><<n>></b><span class="m2 el" style="display:block"><<s>></span></div></div><span><<tipo>></span><span><<fac>></span><span class="el"><i:user:13> <<p>></span><span class="m2 el"><<u>></span><div><b class="num"><<f>></b><div class="m2"><<fo>></div></div><span class="m2"><<imp>></span><i:der:16></div>',
                    on='on' if i == sel else '', c=CL, k=clic, icl='ok' if ti == 'cob' else 'cy', ti=ti, n=n, s=s, tipo=chip('ne', ti, tp), fac=chip(*fc), p=p, u=u, f=f, fo=fo, imp=imp)
                    for i, n, s, ti, tp, fc, p, u, f, fo, imp in CAJAS)
    return T('''<div class="lh" style="grid-template-columns:<<c>>"><span>Caja</span><span>Para qué</span><span>Factura</span><span>A cargo de</span><span>Quiénes la usan</span><span>Fondo</span><span>Imprime</span><span></span></div>
<div class="sc" style="flex:1"><<f>></div>
<div class="pf m2"><i:info:14>El efectivo de cada caja está siempre a nombre de una persona: el cajero del turno o el encargado de la caja chica.</div>''', c=CL, f=filas)


SEG_CAJAS = lambda: seg('t', [('mapa', 'Camino del efectivo', 'flecha'), ('chica', 'Caja chica', 'pos'), ('cus', 'Custodia y depósitos', 'escudo'), ('cajas', 'Cajas', 'caja', 5)])


def pagina_cajas(boton_nueva):
    return T("""<<head>>
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>><span style="flex:1"></span><span class="m2">5 cajas · 3 de cobros y 2 cajas chicas</span><<bn>></div>
 <<lista>>
</section>""", head=head('Cajas y efectivo', 'Redes del Valle · dónde está cada quetzal en efectivo y quién lo tiene', emp('Redes del Valle') + TEMA_HINT, 'Ayuda: cajas, custodia y caja chica'),
             seg=SEG_CAJAS(), bn=boton_nueva, lista='<<LISTA>>')


# ============================ 1 · Configurar la caja sin factura (y cobrar en ella) ============================
cfg_body = T('''
<div><div class="lb">¿Esta caja da factura?</div><div style="display:flex;gap:10px"><<o1>><<o2>></div></div>
<div class="av2 wa" style="align-items:flex-start;display:{{fs.sin.v}}"><i:alerta:16><div><b>Redes del Valle tiene la factura electrónica obligatoria.</b> Lo que se cobre en esta caja no va a la SAT: el cliente recibe un recibo, no una factura.</div></div>
<div class="cd" style="background:#F8FAFC;display:{{fs.sin.v}};gap:8px">
 <div class="cdh" style="margin:0"><i:info:15>Así funciona una caja sin factura</div>
 <div class="kv2"><span><i:recibo:14> Al cobrar</span><span>entrega un recibo con número de la empresa (#127, #128…)</span></div>
 <div class="kv2"><span><i:bloq:14> Una factura</span><span>se cobra completa aquí o completa en una caja con factura, nunca repartida</span></div>
 <div class="kv2"><span><i:tag:14> Cargos que no se facturan</span><span>se cobran en cualquier caja</span></div>
 <div class="kv2"><span><i:escudo:14> El efectivo</span><span>sigue el mismo camino: entrega, custodia y banco</span></div>
</div>
<div><div class="lb">Quiénes pueden usarla</div><div style="display:flex;flex-direction:column;gap:8px"><<u1>><<u2>></div>
 <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center"><<c1>><<c2>><button class="btn o sm"><i:mas1:13>Agregar persona</button></div>
 <div class="ay">Solo ellos la ven y cobran en ella. Contabilidad y el dueño la ven siempre.</div></div>
<<cajero>>
<div><div class="lb">No cambia después de crearla</div><div class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>></div></div>
''', o1=opc('fs', 'con', 'Con factura', 'Cada cobro se certifica en la SAT (FEL).', 'sello'), o2=opc('fs', 'sin', 'Sin factura', 'Cada cobro entrega un recibo. No va a la SAT.', 'sinfac'),
             u1=opf(False, 'Todos los que tienen permiso de caja', 'Como las demás cajas'), u2=opf(True, 'Solo estas personas', 'Recomendado en una caja sin factura'),
             c1=chp('Karla Ruiz · cajera'), c2=chp('Marta Gómez · supervisora'),
             cajero=campo('Cajera asignada', 'Karla Ruiz', False, 'sel', 'Abre el turno y responde por el efectivo hasta entregarlo.', 'user'),
             k1=kv('Para qué es', chip('ne', 'cob', 'Cobros')), k2=kv('Fondo de cambio', '<b class="num">Q 200.00</b> <span class="m2">· el de la empresa</span>'), k3=kv('Imprime', 'Ticket 80 mm <button class="lnk">Cambiar</button>'))
p_cfg = panel('cfg', 'cob', 'ok', 'Ventanilla interna', 'Caja de cobros · Redes del Valle · versión 4', cfg_body,
              '<button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><span style="flex:1"></span><button class="btn p" onClick="{{m.conf.ir}}"><i:check:15>Guardar</button>', 560)
m_conf = dlg('conf', 'sinfac', 'cy', '¿Guardar Ventanilla interna como caja sin factura?', T('''<div class="cd" style="background:#F8FAFC;padding:4px 14px"><<a>><<b>><<c>></div>
<div class="av2 nf" style="align-items:flex-start"><i:info:15><div>Una factura que ya tiene un abono en una caja con factura <b>no se podrá cobrar aquí</b>. Termínala en la caja donde empezó.</div></div>''',
                                    a=kv('Desde ahora', 'sus cobros entregan recibo, no factura'), b=kv('Lo ya cobrado', 'no cambia'), c=kv('Quiénes la usan', 'Karla Ruiz y Marta Gómez')),
              '<button class="btn g" onClick="{{m.cfg.ir}}">Atrás</button><button class="btn p" onClick="{{m.no.ir}}"><i:check:15>Sí, guardar</button>', w=520)

# --- cobrar en la caja sin factura
FAC_COB = [
    (True, 'Mensualidad noviembre 2026', 'S-000412 · Fibra 50 · vence 10 nov', 'Q 250.00', '', ''),
    (True, 'Instalación de punto adicional', 'Cargo del 20 nov', 'Q 150.00', chip('cy', 'tag', 'No se factura'), ''),
    (False, 'Mensualidad octubre 2026', 'S-000412 · abonó Q 100.00 el 12 oct en Caja Central', 'Q 150.00', chip('er', 'bloq', 'No se puede cobrar aquí'),
     'Ya se cobró una parte en una caja con factura. Termínala en una caja con factura.'),
    (False, 'Mensualidad septiembre 2026', 'S-000412 · certificada FAC-A 004102', 'Q 250.00', chip('er', 'bloq', 'No se puede cobrar aquí'),
     'Ya está certificada en la SAT. Cóbrala en una caja con factura.'),
]
fx = ''.join(T('<div class="fx2 <<off>>"><span class="ck2 <<on>>"><<ck>></span><div style="min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b><<a>></b><<c>></div><div class="m2"><<b>></div><<w>></div><b class="num r"><<m>></b></div>',
               off='' if ok else 'off', on='on' if ok else '', ck=T('<i:check:13>') if ok else '', a=a, b=b, m=m, c=c, w=(f'<div class="m2" style="color:#B91C1C;margin-top:3px">{w}</div>' if w else '')) for ok, a, b, m, c, w in FAC_COB)
cobro = T('''<div style="display:flex;align-items:center;gap:10px;flex:0 0 auto">
 <div style="min-width:0"><h1 class="h1">Cobrar · Rosa Méndez</h1><div class="sub">C-000412 · <b style="color:#0F172A">Ventanilla interna</b> <<chip>> · turno de Karla Ruiz</div></div><span style="flex:1"></span><<ay>><<tema>></div>
<div class="av2 wa" style="flex:0 0 auto"><i:sinfac:16><div style="flex:1"><b>Esta caja no da factura.</b> Rosa recibe un recibo con el número que sigue de Redes del Valle. Lo que pague aquí no va a la SAT.</div><button class="lnk">Cambiar de caja</button></div>
<div style="display:flex;gap:12px;flex:1;min-height:0">
 <section class="isla pan" style="flex:1.3">
  <div class="ph2"><b style="font-size:15px;flex:1">Qué va a pagar</b><span class="m2">2 de 4 se pueden cobrar aquí</span></div>
  <div class="sc" style="flex:1"><<fx>></div>
  <div class="pf m2"><i:info:14>Una factura se cobra completa en un solo tipo de caja: con factura o sin factura. Así la SAT nunca queda con una factura a medias.</div>
 </section>
 <section class="isla pan" style="flex:1;padding:16px 18px;gap:12px">
  <div class="segb" style="align-self:flex-start"><button class="ts on">Pago completo</button><button class="ts">Abono</button></div>
  <div style="display:flex;gap:8px"><button class="met on"><i:cob:18>Efectivo</button><button class="met"><i:tarjeta:18>Tarjeta</button><button class="met"><i:cambio:18>Transferencia</button><button class="met"><i:banco:18>Depósito</button></div>
  <div class="cd" style="background:#F8FAFC;padding:4px 14px"><<k1>><<k2>><<k3>></div>
  <div><div class="lb">Recibido</div><div class="dest num">Q 500.00</div><div class="kv2" style="border:0;font-size:15px"><span>Cambio</span><b class="num" style="font-size:20px;color:#166534">Q 100.00</b></div></div>
  <span style="flex:1"></span>
  <button class="btn v" style="justify-content:center;padding:13px"><i:recibo:16>Cobrar Q 400.00 y dar recibo</button>
 </section>
</div>''', chip=chip(*SINF), ay=AY('Ayuda: caja sin factura'), tema=TEMA_HINT, fx=fx,
            k1=kv('Mensualidad noviembre', '<span class="num">Q 250.00</span>'), k2=kv('Instalación (no se factura)', '<span class="num">Q 150.00</span>'), k3=kv('<b style="color:#0F172A">Total</b>', '<b class="num" style="font-size:18px">Q 400.00</b>'))

pag1 = pagina_cajas('<button class="btn p sm"><i:mas1:14>Nueva caja</button>').replace('<<LISTA>>', lista_cajas('vin', 'cfg'))
nota1 = nota_estados('Estados del tablero', 'm', [('no', 'Lista de cajas'), ('cfg', 'Configurar la caja'), ('conf', 'Confirmar sin factura'), ('cob', 'Cobrar en ella')], 'left:124px;bottom:28px;width:420px')
cuerpo1 = T('<div style="display:{{vis.caj}};flex-direction:column;gap:10px;flex:1;min-height:0"><<a>></div><div style="display:{{vis.cob}};flex-direction:column;gap:10px;flex:1;min-height:0"><<b>></div>', a=pag1, b=cobro)
LOG_VIS = "out.mg = st.m === 'cob' ? { a: 'Cobrar', b: 'Rosa Méndez', c: 'Ventanilla interna' } : { a: 'Finanzas', b: 'Bancos y cajas', c: 'Cajas y efectivo' };\nout.vis = { caj: st.m === 'cob' ? 'none' : 'flex', cob: st.m === 'cob' ? 'flex' : 'none' };\nout.velo = (st.m === 'cfg' || st.m === 'conf') ? 'block' : 'none';"
pbuild('B11CajaSinFactura.dc.html', 'Caja sin factura · configurar (factura, quiénes la usan, aviso) y cobrar sin pago mixto',
       shell2('fin', ['{{mg.a}}', '{{mg.b}}', '{{mg.c}}'], cuerpo1, VELO.replace('{{mOn}}', '{{velo}}') + p_cfg + m_conf + nota1),
       tlogic({'t': (['mapa', 'chica', 'cus', 'cajas'], 'cajas'), 'm': (['no', 'cfg', 'conf', 'cob'], 'cfg'), 'fs': (['con', 'sin'], 'sin')}, None, LOG_VIS), 900, CSS_ALL)

# --- teléfono
mcfg = T('''<div style="display:{{p.cfg.v}};flex-direction:column;gap:10px">
 <div class="segb" style="display:flex;width:100%"><button class="ts {{fs.con.cls}}" style="flex:1;justify-content:center" onClick="{{fs.con.ir}}"><i:sello:14>Con factura</button><button class="ts {{fs.sin.cls}}" style="flex:1;justify-content:center" onClick="{{fs.sin.ir}}"><i:sinfac:14>Sin factura</button></div>
 <div class="av2 wa" style="align-items:flex-start;display:{{fs.sin.v}}"><i:alerta:16><div>La empresa tiene factura electrónica obligatoria. Lo que se cobre aquí <b>no va a la SAT</b>: el cliente recibe un recibo.</div></div>
 <section class="cd" style="padding:4px 14px;display:{{fs.sin.v}};flex-direction:column"><<k1>><<k2>><<k3>></section>
 <div class="lb" style="margin:4px 0 0">Quiénes pueden usarla</div>
 <<u1>><<u2>>
 <div style="display:flex;gap:6px;flex-wrap:wrap"><<c1>><<c2>></div>
 <button class="btn o sm" style="align-self:flex-start"><i:mas1:13>Agregar persona</button>
 <<cajero>>
 <section class="cd" style="padding:4px 14px"><<k4>><<k5>></section>
</div>
<div style="display:{{p.cob.v}};flex-direction:column;gap:10px">
 <div class="av2 wa"><i:sinfac:16><div><b>Caja sin factura.</b> Rosa recibe un recibo, no una factura.</div></div>
 <section class="cd" style="padding:0;overflow:hidden"><<fx>></section>
 <section class="cd" style="padding:4px 14px"><<t1>><<t2>></section>
</div>''', k1=kv('Al cobrar', 'recibo con número de la empresa'), k2=kv('Una factura', 'completa aquí o completa con factura'), k3=kv('No se factura', 'se cobra en cualquier caja'),
         u1=opf(False, 'Todos los que tienen permiso de caja', 'Como las demás cajas'), u2=opf(True, 'Solo estas personas', 'Recomendado sin factura'), c1=chp('Karla Ruiz'), c2=chp('Marta Gómez'),
         cajero=campo('Cajera asignada', 'Karla Ruiz', False, 'sel', '', 'user'), k4=kv('Para qué es', 'Cobros'), k5=kv('Fondo de cambio', 'Q 200.00 · de la empresa'),
         fx=''.join(T('<div class="fx2 <<off>>" style="grid-template-columns:22px minmax(0,1fr) 76px;padding:11px 12px"><span class="ck2 <<on>>"><<ck>></span><div style="min-width:0"><b style="display:block"><<a>></b><<c>><<w>></div><b class="num r"><<m>></b></div>',
                       off='' if ok else 'off', on='on' if ok else '', ck=T('<i:check:13>') if ok else '', a=a, m=m, c=c, w=(f'<div class="m2" style="color:#B91C1C;margin-top:3px">{w}</div>' if w else '')) for ok, a, b, m, c, w in FAC_COB),
         t1=kv('Recibido', '<b class="num">Q 500.00</b>'), t2=kv('Cambio', '<b class="num" style="color:#166534">Q 100.00</b>'))
mb1 = T('''<div class="mbar" style="display:{{p.cfg.v}}"><button class="btn o" style="flex:0 0 auto">Cancelar</button><button class="btn p"><i:check:16>Guardar</button></div>
<div class="mbar" style="display:{{p.cob.v}}"><button class="btn v"><i:recibo:16>Cobrar Q 400.00 y dar recibo</button></div>''')
top1 = T('''<div style="display:{{p.cfg.v}};flex-direction:column"><<a>></div><div style="display:{{p.cob.v}};flex-direction:column"><<b>></div>''',
         a=mtop('Ventanilla interna', 'Caja de cobros · Redes del Valle', LUNA), b=mtop('Cobrar · Rosa Méndez', 'Ventanilla interna · sin factura', LUNA))
pmbuild('B11CajaSinFacturaMovil.dc.html', 'Caja sin factura · teléfono (configurar y cobrar)', mpant(top1, mcfg, mb1),
        tlogic({'p': (['cfg', 'cob'], 'cfg'), 'fs': (['con', 'sin'], 'sin')}), CSS_ALL)

# ============================ 2 · Recibo no fiscal impreso (80 mm y carta) ============================
EMPR = ('REDES DEL VALLE', 'Redes del Valle, S.A.', 'NIT 8123456-7', '4.ª av. 3-20 zona 1, Chimaltenango', 'Tel. 7839-0000')
LINEAS = [('Mensualidad noviembre 2026', 'S-000412 · Fibra 50', '250.00'), ('Instalación de punto adicional', 'No se factura', '150.00')]
ticket = T('''<div class="tk80" style="position:relative">
 <div style="text-align:center"><b style="font-size:13px"><<e0>></b><br><<e1>><br><<e2>><br><<e3>><br><<e4>></div>
 <hr><div style="text-align:center"><b style="font-size:13px">RECIBO DE PAGO N.º 128</b><br><b>NO ES FACTURA</b></div><hr>
 <div class="fl"><span>Fecha</span><span>29/11/2026 10:42</span></div>
 <div class="fl"><span>Cliente</span><span>Rosa Méndez</span></div><div class="fl"><span>Código</span><span>C-000412</span></div>
 <div class="fl"><span>Caja</span><span>Ventanilla interna</span></div><div class="fl"><span>Cobró</span><span>Karla Ruiz</span></div>
 <hr><<lin>><hr>
 <div class="fl"><b>TOTAL PAGADO Q</b><b>400.00</b></div><div class="fl"><span>Efectivo</span><span>400.00</span></div>
 <hr><div style="text-align:center">Este recibo no es factura<br>y no sirve para el IVA.<br>Guárdelo: es su comprobante de pago.</div>
 <div class="sello" style="display:{{f.anu.b}};left:50px;top:230px">ANULADO</div>
</div>''', e0=EMPR[0], e1=EMPR[1], e2=EMPR[2], e3=EMPR[3], e4=EMPR[4],
           lin=''.join(f'<div class="fl"><span>{a}<br><span style="color:#64748B">{b}</span></span><span>{c}</span></div>' for a, b, c in LINEAS))
hoja = T('''<div class="hojac" style="position:relative">
 <div style="display:flex;gap:12px;align-items:flex-start"><div style="width:44px;height:44px;border-radius:10px;background:linear-gradient(135deg,#4F46E5,#06B6D4);flex:0 0 auto"></div>
  <div style="flex:1"><b style="font-size:14px"><<e1>></b><br><<e2>> · <<e3>><br><<e4>> · cobros@redesdelvalle.gt</div>
  <div style="text-align:right"><b style="font-size:15px">Recibo de pago</b><br><b style="font-size:18px">N.º 128</b><br>29 nov 2026 · 10:42</div></div>
 <div><span class="nof">No es factura</span> <span style="color:#64748B">· no sirve para el IVA</span></div>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;border-top:1px solid #E2E8F0;border-bottom:1px solid #E2E8F0;padding:8px 0">
  <span><span style="color:#64748B">Recibimos de</span><br><b>Rosa Méndez</b> · C-000412</span><span><span style="color:#64748B">Caja</span><br>Ventanilla interna · cobró Karla Ruiz</span></div>
 <table><tr><th>Por</th><th style="text-align:right">Monto</th></tr><<lin>></table>
 <div style="display:flex;justify-content:space-between;font-size:14px"><b>Total pagado</b><b>Q 400.00</b></div>
 <div style="color:#64748B">Forma de pago: efectivo.</div>
 <div style="margin-top:28px;display:flex;justify-content:space-between;align-items:flex-end"><span style="color:#64748B;max-width:230px">Guárdelo: es su comprobante de pago. Si necesita factura, pídala en una caja con factura antes de pagar.</span><span style="border-top:1px solid #94A3B8;padding-top:4px;width:150px;text-align:center">Firma y sello</span></div>
 <div class="sello" style="display:{{f.anu.b}};left:120px;top:170px">ANULADO</div>
</div>''', e1=EMPR[1], e2=EMPR[2], e3=EMPR[3], e4=EMPR[4], lin=''.join(f'<tr><td>{a} <span style="color:#64748B">· {b}</span></td><td style="text-align:right">Q {c}</td></tr>' for a, b, c in LINEAS))
rec_izq = T('''<section class="isla pan" style="flex:1;padding:18px 20px;gap:12px">
 <div style="display:flex;gap:12px;align-items:center"><span class="ico ok" style="width:46px;height:46px;border-radius:14px"><i:check:22></span><div style="flex:1"><b style="font-size:19px">{{rt}}</b><div class="m2">Pago #20412 · hoy 10:42 · Karla Ruiz</div></div><span style="display:{{f.anu.v}}"><<anu>></span></div>
 <div class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>><<k4>><<k5>></div>
 <div class="av2 nf" style="align-items:flex-start"><i:recibo:16><div><b>El número es de Redes del Valle, no de la caja.</b> Sigue sin saltos en todas sus cajas sin factura y en los cargos que no se facturan: 126, 127, 128… Un pago anulado deja su recibo marcado «Anulado» y el número no se vuelve a usar.</div></div>
 <div class="av2 wa" style="align-items:flex-start"><i:sinfac:16><div>Este cobro no va a la SAT ni a la declaración de IVA. Si el cliente necesita factura, se cobra en una caja con factura.</div></div>
 <span style="flex:1"></span>
 <div style="display:flex;gap:8px"><button class="btn o"><i:cob:15>Nuevo cobro</button><button class="btn o"><i:user:15>Ir al cliente</button></div>
</section>''', anu=chip('er', 'x', 'Pago anulado el 30 nov'), k1=kv('Cliente', '<b>Rosa Méndez</b> · C-000412'), k2=kv('Pagó', '<b class="num">Q 400.00</b> en efectivo'),
               k3=kv('Mensualidad noviembre 2026', '<span style="display:{{nanu}}">' + chip('ok', 'check', 'Pagada · Recibo #128') + '</span><span style="display:{{sanu}}">' + chip('wa', 'reloj', 'Pendiente otra vez') + '</span>'), k4=kv('Instalación de punto adicional', '<span style="display:{{nanu}}">' + chip('ok', 'check', 'Pagada · Recibo #128') + '</span><span style="display:{{sanu}}">' + chip('wa', 'reloj', 'Pendiente otra vez') + '</span>'), k5=kv('Caja', 'Ventanilla interna ' + chip(*SINF)))
rec_der = T('''<section class="isla pan" style="width:560px;flex:0 0 auto">
 <div class="ph2"><i:imp:18><b style="font-size:16px;flex:1">Imprimir el recibo</b><div class="segb"><button class="ts {{f.car.cls}}" onClick="{{f.car.ir}}"><i:hoja:14>Carta</button><button class="ts {{f.pos.cls}}" onClick="{{f.pos.ir}}"><i:pos:14>Ticket 80 mm</button></div></div>
 <div class="sc" style="flex:1;display:flex;justify-content:center;align-items:flex-start;padding:18px;background:#F8FAFC">
  <div style="display:{{tk}}"><<t>></div><div style="display:{{hj}}"><<h>></div>
 </div>
 <div class="pf"><span class="m2" style="flex:1">Plantilla «Recibo de pago» · la caja imprime en ticket <button class="lnk">Cambiar</button></span><button class="btn p sm"><i:imp:14>Imprimir</button></div>
</section>''', t=ticket, h=hoja)
nota2 = nota_estados('Estados del tablero', 'f', [('pos', 'Ticket 80 mm'), ('car', 'Hoja carta'), ('anu', 'Reimprimir un anulado')], 'left:150px;bottom:110px;width:400px')
LOG_F = "out.nanu = st.f === 'anu' ? 'none' : 'inline'; out.sanu = st.f === 'anu' ? 'inline' : 'none'; out.rt = st.f === 'anu' ? 'Recibo #128 · su pago se anuló' : 'Cobro registrado · Recibo #128'; out.tk = (st.f === 'car') ? 'none' : 'block'; out.hj = (st.f === 'car') ? 'block' : 'none';"
pbuild('B11Recibo.dc.html', 'Recibo de pago no fiscal · ticket 80 mm y hoja carta, número por empresa',
       shell2('dia', ['Cobrar', 'Rosa Méndez', 'Recibo #128'], T('<div style="display:flex;gap:12px;flex:1;min-height:0"><<a>><<b>></div>', a=rec_izq, b=rec_der) + nota2,
              ''), tlogic({'f': (['pos', 'car', 'anu'], 'pos')}, None, LOG_F), 900, CSS_ALL)
mrec = T('''<section class="cd" style="flex-direction:row;gap:10px;align-items:center"><span class="ico ok"><i:check:20></span><div><b style="font-size:16px">Cobro registrado</b><div class="m2">Recibo #128 · Q 400.00 en efectivo</div></div></section>
<div class="segb" style="display:flex;width:100%"><button class="ts {{f.pos.cls}}" style="flex:1;justify-content:center" onClick="{{f.pos.ir}}">Ticket 80 mm</button><button class="ts {{f.car.cls}}" style="flex:1;justify-content:center" onClick="{{f.car.ir}}">Carta</button></div>
<div style="display:{{tk}};transform:scale(.98);transform-origin:top center;align-self:center"><<t>></div>
<div style="display:{{hj}};zoom:.78;align-self:center"><<h>></div>
<div class="av2 wa" style="align-items:flex-start"><i:sinfac:16><div>No va a la SAT. El número es de la empresa y no se repite.</div></div>''', t=ticket, h=hoja)
pmbuild('B11ReciboMovil.dc.html', 'Recibo de pago no fiscal · teléfono', mpant(mtop('Recibo #128', 'Rosa Méndez · Ventanilla interna', LUNA), mrec,
        T('<div class="mbar"><button class="btn o" style="flex:0 0 auto"><i:cob:16>Nuevo cobro</button><button class="btn p"><i:imp:16>Imprimir</button></div>')),
        tlogic({'f': (['pos', 'car', 'anu'], 'pos')}, None, LOG_F), CSS_ALL)

# ============================ 3 · «Pagada · Recibo #N» en facturas ============================
FACS = [
    ('Rosa Méndez', 'S-000412 · Casa', '—', 'Sin factura SAT', 'Noviembre 2026', '10 nov', 'Q 250.00', 'Q 0.00', ('ok', 'recibo', 'Pagada · Recibo #128'), 'rec'),
    ('Rosa Méndez', 'S-000412 · Casa', '—', 'No se factura', 'Instalación de punto adicional', '20 nov', 'Q 150.00', 'Q 0.00', ('ok', 'recibo', 'Pagada · Recibo #128'), 'ins'),
    ('Ferretería El Clavo', 'S-000187 · Local', 'FAC-A 004513', 'Certificada', 'Noviembre 2026', '10 nov', 'Q 575.00', 'Q 575.00', ('er', 'alerta', 'Vencida'), ''),
    ('Luis Coc', 'S-000614', 'FAC-A 004515', 'Certificada', 'Noviembre 2026', '10 nov', 'Q 350.00', 'Q 0.00', ('ok', 'check', 'Pagada'), ''),
    ('Marta Xicará', 'S-000291 · Casa', '—', 'Sin factura SAT', 'Noviembre 2026', '10 nov', 'Q 300.00', 'Q 0.00', ('ok', 'recibo', 'Pagada · Recibo #127'), ''),
    ('Colegio Belén', 'S-000655 · Bodega', '—', 'Se certifica al cobrar', 'Noviembre 2026', '15 nov', 'Q 2,400.00', 'Q 2,400.00', ('wa', 'reloj', 'Pendiente'), ''),
    ('Pedro Cumes', 'S-000377 · Casa', '—', 'Se certifica al cobrar', 'Octubre 2026', '10 oct', 'Q 250.00', 'Q 250.00', ('wa', 'reloj', 'Pendiente · Recibo #122 anulado'), ''),
]
CF = 'minmax(150px,1.2fr) 120px minmax(0,1fr) 90px 90px 182px'
frows = ''.join(T('<div class="lr <<on>>" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 mono el" style="font-size:12px;display:block"><<b>></span></div><div><span class="mono" style="font-size:12.5px"><<n>></span><div class="m2"><<ns>></div></div><div style="min-width:0"><span class="el" style="display:block"><<cpt>></span><span class="m2">vence <<v>></span></div><span class="num r"><<t>></span><b class="num r"><<s>></b><span><<e>></span></div>',
                  on='on' if i == 0 else '', c=CF, a=a, b=b, n=n, ns=ns, cpt=cpt, v=v, t=t, s=s, e=chip(*e)) for i, (a, b, n, ns, cpt, v, t, s, e, _) in enumerate(FACS))
vista = T('''<section class="isla pan" style="width:310px;flex:0 0 auto">
 <div class="ph2"><span class="ico ok"><i:recibo:18></span><div style="flex:1"><b>Mensualidad noviembre</b><div class="m2">Rosa Méndez · S-000412</div></div></div>
 <div class="sc" style="flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;gap:8px"><div class="kpi" style="flex:1"><span class="l">Total</span><b>Q 250.00</b></div><div class="kpi" style="flex:1"><span class="l">Saldo</span><b>Q 0.00</b></div></div>
  <div><<e>></div>
  <div><<k1>><<k2>><<k3>><<k4>></div>
  <div class="av2 nf" style="align-items:flex-start"><i:info:15><div>Se cobró completa en una caja sin factura: no se certifica en la SAT. Si se anula el pago, vuelve a quedar pendiente y se certifica al cobrarla en una caja con factura.</div></div>
  <div class="sec" style="margin:4px 0 0">Imprimir</div>
  <div style="display:flex;gap:8px"><button class="btn o sm" style="flex:1;justify-content:center"><i:hoja:14>Recibo · carta</button><button class="btn o sm" style="flex:1;justify-content:center"><i:pos:14>Recibo · 80 mm</button></div>
 </div>
 <div class="pf"><button class="btn o" style="flex:1;justify-content:center" onClick="{{m.det.ir}}">Abrir factura</button></div>
</section>''', e=chip('ok', 'recibo', 'Pagada · Recibo #128'), k1=kv('Factura electrónica', chip('ne', 'sinfac', 'No va a la SAT')), k2=kv('Pagó', '29 nov · efectivo'), k3=kv('Caja', 'Ventanilla interna'), k4=kv('Recibo', '<button class="lnk">#128</button>'))
lista_f = T('''<<head>>
<div style="display:flex;gap:12px;flex:1;min-height:0">
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>></div>
 <div style="display:flex;gap:8px;padding:12px 18px;flex:0 0 auto"><div class="busca" style="flex:1"><i:bus:15>Cliente, número de factura, recibo o código de servicio…</div><span class="selp" style="height:40px"><i:cal:15>Periodo: nov 2026<i:ab:14></span><span class="selp" style="height:40px"><i:filtro:15>Más filtros<i:ab:14></span></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Cliente</span><span>Número</span><span>Concepto</span><span class="r">Total</span><span class="r">Saldo</span><span>Estado</span></div>
 <div class="sc" style="flex:1"><<rows>></div>
 <div class="pf m2"><i:info:14>«Pagada · Recibo #N»: se cobró en una caja sin factura o es un cargo que no se factura. Nunca dice «por certificar».</div>
</section><<vista>></div>''', head=head('Facturas', 'Todo lo emitido, con su estado de cobro y de factura electrónica', '<button class="btn o"><i:mas1:15>Nueva factura</button>' + TEMA_HINT),
             seg=seg('ff', [('tod', 'Todas', None, '1,284'), ('pen', 'Pendientes', None, 212), ('ven', 'Vencidas', 'alerta', 64, 'rj'), ('pag', 'Pagadas'), ('cer', 'Por certificar', None, 1, 'rj'), ('anu', 'Anuladas')]), c=CF, rows=frows, vista=vista)
det_f = T('''<section class="isla" style="border-radius:20px;padding:14px 18px;display:flex;align-items:center;gap:14px;flex:0 0 auto">
 <span class="ico ok" style="width:50px;height:50px;border-radius:14px"><i:recibo:22></span>
 <div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:19px">Mensualidad noviembre 2026</b><<e1>><<e2>></div><div class="m2"><button class="lnk">Rosa Méndez</button> · <button class="lnk">S-000412</button> Casa · emitida el 1 nov · venció el 10 nov · sin número de la SAT</div></div>
 <div style="text-align:right"><div class="m2">Saldo de Q 250.00</div><b style="font-size:22px;color:#166534">Q 0.00</b></div>
 <button class="btn o"><i:mas:15>Más</button>
</section>
<div style="display:flex;gap:12px;flex:1;min-height:0">
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>></div>
 <div class="sc" style="flex:1;padding:4px 18px 14px">
  <div class="lh" style="grid-template-columns:minmax(0,1fr) 60px 110px 110px;margin:0 -18px"><span>Descripción</span><span>Cant.</span><span class="r">Precio</span><span class="r">Importe</span></div>
  <div class="lr" style="grid-template-columns:minmax(0,1fr) 60px 110px 110px;margin:0 -18px;cursor:default"><b>Internet Fibra 50 · noviembre 2026</b><span>1</span><span class="num r">Q 250.00</span><span class="num r">Q 250.00</span></div>
  <div style="display:flex;justify-content:flex-end;margin-top:8px"><div style="width:300px"><<t1>><<t2>><<t3>></div></div>
  <div class="sec" style="margin:16px 0 6px">Pagos aplicados</div>
  <div class="tar"><span class="ico ok" style="width:34px;height:34px;border-radius:11px"><i:cob:16></span><div style="flex:1"><b>Pago #20412 · efectivo</b><div class="m2">29 nov · Ventanilla interna (sin factura) · Karla Ruiz · pago completo</div></div><button class="lnk">Recibo #128</button><b class="num">Q 250.00</b></div>
  <div class="sec" style="margin:16px 0 6px">Factura electrónica</div>
  <div class="av2 nf" style="align-items:flex-start"><i:sinfac:16><div><b>No se certifica.</b> Se pagó completa en una caja sin factura, así que no va a la SAT ni al libro de ventas. Lo que entregó al cliente es el Recibo #128.</div></div>
 </div>
</section>
<section class="isla pan" style="width:440px;flex:0 0 auto">
 <div class="ph2"><i:imp:18><b style="font-size:16px;flex:1">Imprimir</b><div class="segb"><button class="ts">Carta</button><button class="ts on">Ticket 80 mm</button></div></div>
 <div class="sc" style="flex:1;display:flex;justify-content:center;padding:16px;background:#F8FAFC"><<tk>></div>
 <div class="pf"><span class="m2" style="flex:1">Se imprime el recibo: esta factura no tiene documento de la SAT.</span><button class="btn p sm"><i:imp:14>Imprimir</button></div>
</section></div>''', e1=chip('ok', 'recibo', 'Pagada · Recibo #128'), e2=chip('ne', 'sinfac', 'No va a la SAT'),
            seg=seg('dt', [('lin', 'Líneas y pagos', 'lista'), ('fel', 'Factura electrónica', 'escudo'), ('his', 'Historial', 'hist')]),
            t1=kv('Total', '<b class="num">Q 250.00</b>'), t2=kv('Pagado', '<span class="num">− Q 250.00</span>'), t3=kv('<b style="color:#0F172A">Saldo</b>', '<b class="num" style="color:#166534">Q 0.00</b>'), tk=ticket.replace('{{f.anu.b}}', 'none'))
cuerpo3 = T('<div style="display:{{m.no.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<a>></div><div style="display:{{m.det.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<b>></div>', a=lista_f, b=det_f)
nota3 = nota_estados('Estados del tablero', 'm', [('no', 'Lista de facturas'), ('det', 'La factura')], 'left:124px;bottom:28px;width:320px')
pbuild('B11FacturaRecibo.dc.html', 'Facturas · «Pagada · Recibo #N» en la lista, la vista rápida y la factura',
       shell2('fac', ['Facturas', 'Todas las facturas'], cuerpo3 + nota3), tlogic({'m': (['no', 'det'], 'no'), 'ff': (['tod', 'pen', 'ven', 'pag', 'cer', 'anu'], 'tod'), 'dt': (['lin', 'fel', 'his'], 'lin')}), 900, CSS_ALL)
mfac = T('''<div class="busca"><i:bus:15>Cliente, factura o recibo…</div>
<section class="cd" style="padding:4px 14px"><<r>></section>
<div class="m2">«Pagada · Recibo #N»: se cobró en una caja sin factura o no se factura. No va a la SAT.</div>''',
         r=''.join(T('<div class="tar" style="align-items:flex-start"><div style="flex:1;min-width:0"><b style="display:block" class="el"><<a>></b><span class="m2 el" style="display:block"><<cpt>> · <<ns>></span><div style="margin-top:5px"><<e>></div></div><b class="num"><<t>></b></div>', a=a, cpt=cpt, ns=ns, t=t, e=chip(*e)) for a, b, n, ns, cpt, v, t, s, e, _ in FACS[:6]))
pmbuild('B11FacturaReciboMovil.dc.html', 'Facturas · teléfono («Pagada · Recibo #N»)', mpant(mtop('Facturas', 'Noviembre 2026 · 1,284', LUNA), mfac,
        T('<div class="mbar"><button class="btn p"><i:mas1:16>Nueva factura</button></div>')), tlogic({}), CSS_ALL)

# ============================ 4 · «Este cargo no se factura» ============================
def ajustes_nav(activa):
    grupos = [('Empresa y fiscal', [('edif', 'Datos de la empresa'), ('banco', 'Régimen e impuestos'), ('escudo', 'Factura electrónica (FEL)'), ('tel', 'Contacto y pagos')]),
              ('Facturación y cobro', [('fac', 'Plantillas de facturación'), ('codigo', 'Plantillas de documentos'), ('doc', 'Conceptos y adicionales'), ('caja', 'Cajas y efectivo'), ('calc', 'Reglas de cobro y libro'), ('banco', 'Cuentas bancarias'), ('lista', 'Bancos de origen'), ('tarjeta', 'Proveedores de cobro')]),
              ('Clientes y portal', [('tag', 'Campos personalizados'), ('llave', 'Contraseña del portal')])]
    h = ''
    for g, its in grupos:
        h += f'<div class="ng">{g}</div>' + ''.join(T('<span class="ni <<o>>"><i:<<i>>:16><<t>><<n>></span>', o='on' if t == activa else '', i=i, t=t, n=(' <span class="nuevo" style="margin-left:auto">nuevo</span>' if t == 'Cajas y efectivo' else '')) for i, t in its)
    return T('''<aside class="isla" style="width:272px;flex:0 0 auto;border-radius:20px;padding:14px 10px 0;display:flex;flex-direction:column;min-height:0" aria-label="Ajustes">
<b style="font-size:18px;padding:0 8px 10px">Ajustes</b><div class="busca" style="margin:0 4px 6px"><i:bus:15>Buscar un ajuste…</div><div class="sc" style="flex:1"><<h>></div></aside>''', h=h)


CONC = [('Instalación', 'Servicio', '4.1.02 Instalaciones', True, True, 'Sistema'), ('Reconexión', 'Servicio', '4.1.03 Otros servicios', True, True, ''),
        ('Router WiFi 6', 'Producto', '4.1.04 Venta de equipo', True, True, ''), ('Gestión de cobro en domicilio', 'Servicio', '4.3.01 Ingresos sin factura', False, False, ''),
        ('Depósito por equipo en préstamo', 'Servicio', '4.3.01 Ingresos sin factura', False, False, ''), ('Traslado de servicio', 'Servicio', '4.1.03 Otros servicios', True, True, '')]
CC2 = 'minmax(0,1.4fr) 100px minmax(0,1.3fr) 90px 170px'
crows = ''.join(T('<div class="lr <<on>>" style="grid-template-columns:<<c>>" onClick="{{m.con.ir}}"><b class="el"><<a>><<s>></b><span class="m2"><<t>></span><span class="m2 el"><<cu>></span><span><<iva>></span><span><<f>></span></div>',
                  on='on' if a.startswith('Gestión') else '', c=CC2, a=a, s=(' <span class="b ne" style="font-size:11px">de sistema</span>' if s else ''), t=t, cu=cu, iva=('Sí' if g else '<span class="m2">No aplica</span>'), f=(chip('ne', 'sello', 'Se factura') if f else chip('cy', 'sinfac', 'No se factura'))) for a, t, cu, g, f, s in CONC)
conc_main = T('''<div style="display:flex;gap:12px;flex:1;min-height:0"><<nav>>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px">
 <<head>>
 <section class="isla pan" style="flex:1">
  <div class="ph2"><<seg>><span style="flex:1"></span><button class="btn p sm" onClick="{{m.con.ir}}"><i:mas1:14>Nuevo concepto</button></div>
  <div class="lh" style="grid-template-columns:<<c>>"><span>Concepto</span><span>Tipo</span><span>Cuenta de ingreso</span><span>Lleva IVA</span><span>¿Se factura?</span></div>
  <div class="sc" style="flex:1"><<rows>></div>
  <div class="pf m2"><i:info:14>Un concepto que no se factura se cobra con un recibo: no va a la SAT y no lleva IVA. Úsalo solo para cobros de control.</div>
 </section>
</div></div>''', nav=ajustes_nav('Conceptos y adicionales'), head=head('Conceptos y adicionales', 'Lo que se puede cobrar aparte de la mensualidad', emp('Redes del Valle') + TEMA_HINT),
                seg=seg('cs', [('car', 'Conceptos de cargo', 'doc', 6), ('adi', 'Adicionales', 'mas2', 2)]), c=CC2, rows=crows)
con_body = T('''<<n>><div class="g2"><<t>><<e>></div>
<<f>>
<div class="av2 cy" style="align-items:flex-start;background:#ECFEFF;border:1px solid #A5F3FC;color:#155E75"><i:sinfac:16><div><b>Este cargo no se factura.</b> Al cobrarlo se entrega un recibo con número de la empresa. No va a la SAT, no lleva IVA y su ingreso va a «Ingresos sin factura».</div></div>
<div class="g2"><<cu>><<iv>></div>
<div class="m2">Cambiarlo no toca los cargos ya emitidos. Un cargo no puede mezclar conceptos que se facturan con conceptos que no.</div>''',
               n=campo('Nombre', 'Gestión de cobro en domicilio', True), t=campo('Tipo', 'Servicio', True, 'sel'), e=campo('Empresa', 'Redes del Valle', False, 'auto'),
               f=tgl(False, '¿Se factura?', 'Apágalo solo si este cobro nunca debe ir a la SAT. Pide el permiso de cargos que no se facturan.'),
               cu=campo('Cuenta de ingreso', '4.3.01 Ingresos sin factura', False, 'auto', 'La pone Argos'), iv=campo('Lleva IVA', 'No aplica', False, 'auto', 'Sin factura no hay IVA'))
p_con = panel('con', 'doc', 'nf', 'Editar concepto', 'Conceptos de cargo · Redes del Valle', con_body, '<button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><span style="flex:1"></span><button class="btn p" onClick="{{m.no.ir}}"><i:check:15>Guardar</button>', 520)
# Nueva factura con un cargo que no se factura
def lin_fac(a, b, c, d, err=False):
    return T('<div class="lr" style="grid-template-columns:minmax(0,1.6fr) 60px 110px 100px 28px;cursor:default;padding:10px 0;<<st>>"><div><div class="in sel" style="padding:8px 10px;<<bc>>"><<a>></div><<w>></div><div class="in" style="padding:8px 10px"><<b>></div><div class="in num" style="padding:8px 10px"><<c>></div><b class="num r"><<d>></b><button class="ib" aria-label="Quitar línea"><i:x:14></button></div>',
             a=a, b=b, c=c, d=d, st='', bc=('border-color:#F87171' if err else ''), w=('<div class="m2" style="color:#B91C1C;margin-top:4px">Este se factura y el otro no: emítelo en otro cargo.</div>' if err else ''))
LH_F = '<div class="lh" style="grid-template-columns:minmax(0,1.6fr) 60px 110px 100px 28px;padding:8px 0;background:transparent;border-top:0"><span>Qué se cobra</span><span>Cant.</span><span>Precio</span><span class="r">Total</span><span></span></div>'
fac_body = T('''<div style="display:{{fe.mix.v}}" class="av2 er"><i:alerta:16><div><b>No se guardó nada.</b> Este cargo mezcla algo que se factura con algo que no. Emite un cargo para cada uno.</div></div>
<div class="g2"><<c1>><<c2>></div>
<div><<lh>><<l1>><div style="display:{{fe.mix.v}}"><<l2>></div><button class="lnk" style="margin-top:8px"><i:mas1:13> Agregar línea</button></div>
<<tg>>
<div class="cd" style="background:#F8FAFC;padding:4px 14px"><<k1>><<k2>></div>
<div class="av2 nf" style="align-items:flex-start;display:{{fe.ok.v}}"><i:recibo:16><div>No va a la SAT. Al cobrarlo, en cualquier caja, se entrega un recibo con el número que sigue de Redes del Valle.</div></div>''',
             c1=campo('Servicio (opcional)', 'S-000412 · Fibra 50', False, 'sel', 'Con servicio, cuenta para el corte si vence'), c2=campo('Vence', '6 dic 2026', False, 'sel', '', 'cal'), lh=LH_F,
             l1=lin_fac('Gestión de cobro en domicilio', '1', 'Q 25.00', 'Q 25.00'), l2=lin_fac('Reconexión', '1', 'Q 50.00', 'Q 50.00', True),
             tg=tgl(True, 'Este cargo no se factura', 'Lo toma de sus conceptos. Solo quien tiene permiso puede cambiarlo aquí.', chip('cy', 'sinfac', 'Sin factura')),
             k1=kv('IVA', '<span class="m2">No lleva</span>'), k2=kv('<b style="color:#0F172A">Total</b>', '<b class="num" style="font-size:18px">Q 25.00</b>'))
fac_body = fac_body.replace('<div class="cd" style="background:#F8FAFC;padding:4px 14px">', '<div class="cd" style="background:#F8FAFC;padding:4px 14px;display:{{fe.ok.v}}">', 1)
fac_body = fac_body.replace('<div class="tgl">', '<div class="tgl" style="display:{{fe.ok.v}}">', 1)
p_fac = panel('fac', 'fac', 'nf', 'Nueva factura', 'Rosa Méndez · C-000412 · Consumidor final', fac_body, '<button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><span style="flex:1"></span><button class="btn o">Guardar y cobrar ahora</button><button class="btn p"><i:check:15>Guardar cargo</button>', 620)
nota4 = nota_estados('Estados del tablero', 'm', [('no', 'Conceptos'), ('con', 'Editar concepto')], 'left:124px;bottom:28px;width:330px')
pbuild('B11CargoNoFacturable.dc.html', '«Este cargo no se factura» · conceptos de cargo en Ajustes',
       shell2('aj', ['Ajustes', 'Facturación y cobro', 'Conceptos y adicionales'], conc_main, VELO.replace('{{mOn}}', '{{velo}}') + p_con + nota4),
       tlogic({'m': (['no', 'con'], 'con'), 'cs': (['car', 'adi'], 'car')}, None, "out.velo = (st.m === 'no') ? 'none' : 'block';"), 900, CSS_ALL)
mcon = T("""<<n>><<t>>
<<f>>
<div class="av2 nf" style="align-items:flex-start"><i:sinfac:16><div><b>No se factura.</b> Al cobrarlo se entrega un recibo. No va a la SAT y no lleva IVA.</div></div>
<section class="cd" style="padding:4px 14px"><<k1>><<k2>></section>
<div class="m2">Cambiarlo no toca los cargos ya emitidos.</div>""", n=campo('Nombre', 'Gestión de cobro en domicilio', True), t=campo('Tipo', 'Servicio', True, 'sel'),
           f=tgl(False, '¿Se factura?', 'Apágalo solo si este cobro nunca debe ir a la SAT.'), k1=kv('Cuenta de ingreso', '4.3.01 Ingresos sin factura'), k2=kv('Lleva IVA', 'No aplica'))
pmbuild('B11CargoNoFacturableMovil.dc.html', '«Este cargo no se factura» · teléfono (editar concepto)', mpant(mtop('Editar concepto', 'Ajustes · Conceptos y adicionales', LUNA), mcon,
        T('<div class="mbar"><button class="btn o" style="flex:0 0 auto">Cancelar</button><button class="btn p"><i:check:16>Guardar</button></div>')), tlogic({}), CSS_ALL)
# --- Nueva factura en la ficha del cliente (fondo: la ficha, como PlanClienteFiscal)
ficha_b = T("""<section class="isla" style="border-radius:20px;padding:14px 18px;display:flex;align-items:center;gap:14px;flex:0 0 auto">
 <span class="av" style="background:#E0E7FF;color:#3730A3;width:46px;height:46px">RM</span>
 <div style="min-width:0;flex:1"><b style="font-size:18px">Rosa Méndez</b><div class="m2">C-000412 · CF · Normal</div></div>
 <div class="kpi" style="padding:8px 14px"><span class="l">Saldo</span><b>Q 0.00</b></div>
 <button class="btn v"><i:cob:15>Cobrar</button><button class="btn p" onClick="{{m.fac.ir}}"><i:mas1:15>Nueva factura</button><button class="btn o"><i:mas:15>Más</button>
</section>
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>></div>
 <div class="lh" style="grid-template-columns:minmax(0,1.4fr) 140px 110px 190px"><span>Concepto</span><span>Número</span><span class="r">Total</span><span>Estado</span></div>
 <div class="sc" style="flex:1"><<rows>></div>
</section>""", seg=seg('t', [('res', 'Resumen', 'home'), ('ser', 'Servicios', 'wifi'), ('fac', 'Facturación', 'fac'), ('pag', 'Pagos', 'cob')]),
             rows=''.join(T('<div class="lr" style="grid-template-columns:minmax(0,1.4fr) 140px 110px 190px;cursor:default"><b class="el"><<a>></b><span class="m2"><<n>></span><span class="num r"><<t>></span><span><<e>></span></div>', a=a, n=n, t=t, e=chip(*e))
                          for a, n, t, e in [('Mensualidad noviembre 2026', 'Sin factura SAT', 'Q 250.00', ('ok', 'recibo', 'Pagada · Recibo #128')), ('Instalación de punto adicional', 'No se factura', 'Q 150.00', ('ok', 'recibo', 'Pagada · Recibo #128')), ('Mensualidad octubre 2026', 'FAC-A 004398', 'Q 250.00', ('ok', 'check', 'Pagada'))]))
nota4c = nota_estados('Estados del tablero', 'fe', [('ok', 'Cargo que no se factura'), ('mix', '422: mezcla conceptos')], 'left:124px;bottom:28px;width:360px')
pbuild('B11NuevaFacturaSinFactura.dc.html', '«Este cargo no se factura» en Nueva factura (ficha del cliente) y el 422 cargo_mixto',
       shell2('dia', ['Día a día', 'Clientes', 'Rosa Méndez'], ficha_b, VELO.replace('{{mOn}}', '{{velo}}') + p_fac + nota4c),
       tlogic({'m': (['no', 'fac'], 'fac'), 't': (['res', 'ser', 'fac', 'pag'], 'fac'), 'fe': (['ok', 'mix'], 'ok')}, None, "out.velo = (st.m === 'no') ? 'none' : 'block';"), 900, CSS_ALL)
mnf = T('''<div style="display:{{fe.mix.v}}" class="av2 er"><i:alerta:16><div><b>No se guardó nada.</b> Mezcla algo que se factura con algo que no. Emite un cargo para cada uno.</div></div>
<<q>><div class="g2"><<c>><<p>></div>
<div style="display:{{fe.mix.v}};flex-direction:column;gap:6px"><<q2>><div class="m2" style="color:#B91C1C">Reconexión se factura: va en otro cargo.</div></div>
<div style="display:{{fe.ok.v}};flex-direction:column;gap:10px"><<tg>>
<section class="cd" style="padding:4px 14px"><<k1>><<k2>></section>
<div class="av2 nf" style="align-items:flex-start"><i:recibo:16><div>No va a la SAT. Al cobrarlo se entrega un recibo.</div></div></div>''',
         q=campo('Qué se cobra', 'Gestión de cobro en domicilio', True, 'sel'), c=campo('Cantidad', '1'), p=campo('Precio', 'Q 25.00'), q2=campo('Qué se cobra (2)', 'Reconexión · Q 50.00', True, 'sel'),
         tg=tgl(True, 'Este cargo no se factura', 'Lo toma de su concepto.'), k1=kv('IVA', 'No lleva'), k2=kv('<b style="color:#0F172A">Total</b>', '<b class="num">Q 25.00</b>'))
pmbuild('B11NuevaFacturaSinFacturaMovil.dc.html', '«Este cargo no se factura» en Nueva factura · teléfono (y el 422)', mpant(mtop('Nueva factura', 'Rosa Méndez · C-000412', LUNA), mnf,
        T('<div class="mbar"><button class="btn o" style="flex:0 0 auto">Cancelar</button><button class="btn p"><i:check:16>Guardar cargo</button></div>')),
        tlogic({'fe': (['ok', 'mix'], 'ok')}), CSS_ALL)

# ============================ 5 · Reporte «Cobros en cajas sin factura» ============================
RECS = [(128, '29 nov 10:42', 'Ventanilla interna', 'Rosa Méndez', 'Mensualidad nov · instalación', 'caja', 'Efectivo', 'Karla Ruiz', '400.00', False),
        (127, '29 nov 09:15', 'Ventanilla interna', 'Marta Xicará', 'Mensualidad nov', 'caja', 'Efectivo', 'Karla Ruiz', '300.00', False),
        (126, '28 nov 17:40', 'Caja Central', 'Ferretería El Clavo', 'Gestión de cobro en domicilio', 'cargo', 'Efectivo', 'Karla Ruiz', '25.00', False),
        (125, '28 nov 11:02', 'Ventanilla interna', 'Luis Coc', 'Mensualidad nov', 'caja', 'Efectivo', 'Marta Gómez', '350.00', False),
        (124, '27 nov 16:30', '—', 'Aura Batz', 'Depósito por equipo en préstamo', 'cargo', 'Transferencia', 'Luis Pérez', '200.00', False),
        (123, '27 nov 10:10', 'Ventanilla interna', 'Tienda La Bendición', 'Mensualidad nov', 'caja', 'Efectivo', 'Karla Ruiz', '350.00', False),
        (122, '26 nov 15:22', 'Ventanilla interna', 'Pedro Cumes', 'Mensualidad oct', 'caja', 'Efectivo', 'Karla Ruiz', '250.00', True)]
CR = '70px 110px minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.3fr) 150px 110px 110px'
rrows = ''.join(T('<div class="lr <<on>>" style="grid-template-columns:<<c>>" onClick="{{m.det.ir}}"><b class="mono">#<<n>></b><span class="m2"><<f>></span><span class="el"><<cj>></span><b class="el"><<cl>></b><span class="el"><<q>></span><span><<mo>></span><b class="num r" style="<<tc>>">Q <<m>></b><span><<e>></span></div>',
                  on='on' if n == 128 else '', c=CR, n=n, f=f, cj=cj, cl=cl, q=q, mo=(chip('cy', 'sinfac', 'Caja sin factura') if mo == 'caja' else chip('ne', 'tag', 'No se factura')), m=m, tc=('text-decoration:line-through;color:#94A3B8' if an else ''),
                  e=(chip('er', 'x', 'Anulado') if an else chip('ok', 'check', 'Vigente'))) for n, f, cj, cl, q, mo, me, por, m, an in RECS)
rep = T('''<<head>>
<div class="av2 nf" style="flex:0 0 auto"><i:candado:16><div style="flex:1">Solo lo ven quienes tienen permiso de ver los ingresos sin factura. Estos cobros no van a la SAT ni a la declaración.</div></div>
<section class="isla pan" style="flex:1">
 <div class="ph2"><<seg>><span style="flex:1"></span><button class="btn o sm"><i:excel:14>Exportar</button></div>
 <div style="display:flex;gap:8px;padding:12px 18px;flex:0 0 auto;flex-wrap:wrap"><div class="busca" style="flex:1;min-width:220px"><i:bus:15>Cliente…</div><span class="selp" style="height:40px"><i:cal:15>1 al 29 nov 2026<i:ab:14></span><span class="selp" style="height:40px"><i:caja:15>Todas las cajas<i:ab:14></span></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Recibo</span><span>Fecha</span><span>Caja</span><span>Cliente</span><span>Qué pagó</span><span>Por qué</span><span class="r">Monto</span><span>Estado</span></div>
 <div class="sc" style="flex:1"><<rows>></div>
 <div class="pf"><span class="m2" style="flex:1">Mostrando 7 · del #122 al #128, sin saltos · <button class="lnk">Cargar más</button></span><span class="m2">Suma de lo mostrado, sin anulados: <b style="color:#0F172A">Q 1,625.00</b></span></div>
</section>''', head=head('Cobros en cajas sin factura', 'Recibos de pago: lo cobrado en cajas sin factura y los cargos que no se facturan', emp('Redes del Valle') + TEMA_HINT, 'Ayuda: cobros sin factura'),
           seg=seg('mo', [('tod', 'Todos', None), ('caja', 'Caja sin factura', 'sinfac'), ('cargo', 'Cargos que no se facturan', 'tag')]), c=CR, rows=rrows)
p_rec = panel('det', 'recibo', 'ok', 'Recibo #128', 'Redes del Valle · 29 nov 2026 10:42', T('''<div class="dest num" style="justify-content:space-between"><span>Q 400.00</span><<e>></div>
<div class="cd" style="padding:4px 14px"><<k1>><<k2>><<k3>><<k4>><<k5>></div>
<div><div class="sec">Facturas que pagó</div><div class="cd" style="padding:4px 14px"><<f1>><<f2>></div></div>
<div class="av2 nf" style="align-items:flex-start"><i:info:15><div>Las dos quedaron fuera de la SAT. Si se anula el pago, el recibo queda «Anulado» y la mensualidad vuelve a estar pendiente.</div></div>''',
                                                                                                  e=chip('ok', 'check', 'Vigente'), k1=kv('Cliente', '<b>Rosa Méndez</b>'), k2=kv('Caja', 'Ventanilla interna'), k3=kv('Cobró', 'Karla Ruiz'), k4=kv('Cómo pagó', 'Efectivo'), k5=kv('Pago', '<button class="lnk">#20412</button>'),
                                                                                                  f1=kv('Mensualidad noviembre 2026', '<span class="num">Q 250.00</span>'), f2=kv('Instalación de punto adicional', '<span class="num">Q 150.00</span>')),
              '<button class="btn o"><i:hoja:15>Carta</button><button class="btn o"><i:pos:15>80 mm</button><span style="flex:1"></span><button class="btn g" onClick="{{m.no.ir}}">Cerrar</button>', 460)
nota5 = nota_estados('Estados del tablero', 'm', [('no', 'Reporte'), ('det', 'Un recibo')], 'left:124px;bottom:28px;width:300px')
pbuild('B11ReporteRecibos.dc.html', 'Reporte «Cobros en cajas sin factura» (recibos de pago, filtros, anulados y detalle)',
       shell2('rep', ['Reportes', 'Ventas y cobros', 'Cobros en cajas sin factura'], rep, VELO.replace('{{mOn}}', '{{velo}}') + p_rec + nota5),
       tlogic({'m': (['no', 'det'], 'no'), 'mo': (['tod', 'caja', 'cargo'], 'tod')}, None, "out.velo = (st.m === 'det') ? 'block' : 'none';"), 900, CSS_ALL)
mrep = T('''<div class="segb" style="display:flex;width:100%"><button class="ts on" style="flex:1;justify-content:center">Todos</button><button class="ts" style="flex:1;justify-content:center">Caja sin factura</button><button class="ts" style="flex:1;justify-content:center">No se factura</button></div>
<div style="display:flex;gap:8px"><span class="selp" style="flex:1"><i:cal:14>1–29 nov<i:ab:13></span><span class="selp" style="flex:1"><i:caja:14>Todas las cajas<i:ab:13></span></div>
<section class="cd" style="padding:4px 14px"><<r>></section>
<div class="m2">Suma de lo mostrado, sin anulados: <b>Q 1,625.00</b>. Solo con permiso de ver los ingresos sin factura.</div>''',
         r=''.join(T('<div class="tar" style="align-items:flex-start"><b class="mono" style="width:44px">#<<n>></b><div style="flex:1;min-width:0"><b class="el" style="display:block"><<cl>></b><span class="m2"><<f>> · <<cj>></span><div style="margin-top:5px"><<mo>></div></div><b class="num" style="<<tc>>">Q <<m>></b></div>',
                     n=n, cl=cl, f=f, cj=cj, m=m, tc=('text-decoration:line-through;color:#94A3B8' if an else ''), mo=(chip('er', 'x', 'Anulado') if an else (chip('cy', 'sinfac', 'Caja sin factura') if mo == 'caja' else chip('ne', 'tag', 'No se factura')))) for n, f, cj, cl, q, mo, me, por, m, an in RECS))
pmbuild('B11ReporteRecibosMovil.dc.html', 'Reporte «Cobros en cajas sin factura» · teléfono', mpant(mtop('Cobros sin factura', 'Redes del Valle · noviembre', LUNA), mrep,
        T('<div class="mbar"><button class="btn o"><i:excel:16>Exportar</button></div>')), tlogic({}), CSS_ALL)

# ============================ 6 · Ajustes › Cajas y efectivo ============================
def fila_aj(ico, tit, sub, ctrl):
    return T('<div class="anv" style="padding:14px 0;align-items:flex-start"><span class="ico nf" style="width:34px;height:34px;border-radius:11px"><i:<<i>>:16></span><div style="flex:1;min-width:0"><b style="font-size:14px"><<t>></b><div class="m2" style="max-width:520px"><<s>></div></div><div style="flex:0 0 auto"><<c>></div></div>', i=ico, t=tit, s=sub, c=ctrl)
inp = lambda v, w=150: f'<div class="in num" style="width:{w}px;justify-content:flex-end">{v}</div>'
cnt = T('<div class="cnt2"><button class="ib" aria-label="Menos">−</button><span class="num">1</span><button class="ib" aria-label="Más">+</button></div>') + '<div class="m2" style="text-align:center;margin-top:3px">día hábil</div>'
aj = T('''<div style="display:flex;gap:12px;flex:1;min-height:0"><<nav>>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px">
 <<head>>
 <div style="display:flex;gap:8px;align-items:center;flex:0 0 auto"><span class="m2">Empresa</span><button class="btn p sm"><i:edif:14>Redes del Valle</button><button class="btn o sm"><i:edif:14>Fibra del Sur</button></div>
 <div class="av2 er" style="display:{{e.c409.v}};flex:0 0 auto"><i:alerta:16><div style="flex:1"><b>Alguien cambió estos ajustes mientras los editabas.</b> No se guardó nada. Ya se cargó lo nuevo: revísalo y vuelve a guardar.</div></div>
 <section class="isla pan" style="flex:1">
  <div class="sc" style="flex:1;padding:6px 22px">
   <div class="sec" style="margin:14px 0 0"><i:cob:13> Cajas de cobros</div>
   <<f1>>
   <div class="sec" style="margin:14px 0 0"><i:pos:13> Caja chica</div>
   <<f2>>
   <div class="sec" style="margin:14px 0 0"><i:escudo:13> Custodia · efectivo que ya salió de una caja y aún no llega al banco</div>
   <<f3>><<f4>><<f5>>
  </div>
  <div class="pf"><span class="m2" style="flex:1">Cambia solo lo de Redes del Valle. Una caja con fondo propio no cambia.</span><button class="btn g">Descartar</button><button class="btn p"><i:check:15>Guardar</button></div>
 </section>
</div></div>''', nav=ajustes_nav('Cajas y efectivo'), head=head('Cajas y efectivo', 'Cuánto efectivo se queda en cada caja y cuánto tiempo puede tenerlo una persona', TEMA_HINT),
         f1=fila_aj('cob', 'Fondo de cambio', 'Lo que se queda en cada caja de cobros al cerrar el turno, para dar vuelto. El resto se entrega.', inp('Q 200.00')),
         f2=fila_aj('pos', 'Fondo fijo de la caja chica', 'Se repone solo por lo gastado. <b>No hay tope por gasto</b>: el límite es lo que hay en la caja y cada gasto lleva su comprobante.', inp('Q 2,000.00')),
         f3=fila_aj('reloj', 'Plazo para depositar', 'Días hábiles que una persona puede tener el efectivo antes de depositarlo. Si se pasa, Argos avisa en el inicio de contabilidad; no detiene los cobros.', cnt),
         f4=fila_aj('escudo', 'Tope por persona', 'Efectivo máximo en custodia de una sola persona. Pasarse solo avisa.', inp('Q 5,000.00')),
         f5=fila_aj('user', '«Lo deposito yo»', 'El cajero puede entregarse el efectivo a sí mismo y depositarlo él. Útil cuando son pocas personas. Apagado, siempre lo recibe otra persona.', '<span class="tg on"><i></i></span>'))
nota6 = nota_estados('Estados del tablero', 'e', [('ok', 'Ajustes'), ('c409', 'Otro lo cambió (409)')], 'left:124px;bottom:28px;width:340px')
pbuild('B11AjustesCajas.dc.html', 'Ajustes › Cajas y efectivo · fondo de cambio, caja chica, custodia y «lo deposito yo»',
       shell2('aj', ['Ajustes', 'Facturación y cobro', 'Cajas y efectivo'], aj, nota6), tlogic({'e': (['ok', 'c409'], 'ok')}), 900, CSS_ALL)
maj = T('''<div class="segb" style="display:flex;width:100%"><button class="ts on" style="flex:1;justify-content:center">Redes del Valle</button><button class="ts" style="flex:1;justify-content:center">Fibra del Sur</button></div>
<div class="sec" style="margin:6px 0 0">Cajas de cobros</div>
<<f1>>
<div class="sec" style="margin:6px 0 0">Caja chica</div>
<<f2>><div class="m2">Sin tope por gasto: el límite es lo que hay en la caja.</div>
<div class="sec" style="margin:6px 0 0">Custodia</div>
<div class="g2"><div><div class="lb">Plazo para depositar</div><<c>></div><<f4>></div>
<div class="m2">Pasarse solo avisa; no detiene los cobros.</div>
<<f5>>''', f1=campo('Fondo de cambio por caja', 'Q 200.00', True, '', 'Se queda en la caja al cerrar el turno.'), f2=campo('Fondo fijo', 'Q 2,000.00', True),
           c=cnt, f4=campo('Tope por persona', 'Q 5,000.00', True), f5=tgl(True, '«Lo deposito yo»', 'El cajero puede entregarse el efectivo a sí mismo.'))
pmbuild('B11AjustesCajasMovil.dc.html', 'Ajustes › Cajas y efectivo · teléfono', mpant(mtop('Cajas y efectivo', 'Ajustes · Facturación y cobro', LUNA), maj,
        T('<div class="mbar"><button class="btn o" style="flex:0 0 auto">Descartar</button><button class="btn p"><i:check:16>Guardar</button></div>')), tlogic({}), CSS_ALL)

# ============================ 7 · Nueva caja ============================
nc_body = T('''<div class="g2"><<n>><<e>></div>
<div><div class="lb">¿Para qué es?</div><div style="display:flex;gap:10px"><<t1>><<t2>></div></div>
<div><div class="lb">¿Da factura?</div><div style="display:flex;gap:10px"><<f1>><<f2>></div>
 <div class="av2 wa" style="align-items:flex-start;margin-top:8px;display:{{fs.sin.v}}"><i:alerta:16><div>Redes del Valle tiene la factura electrónica obligatoria. Lo de esta caja <b>no va a la SAT</b>: <span style="display:{{tp.cob.i}}">sus cobros entregan un recibo.</span><span style="display:{{tp.chi.i}}">solo paga gastos sin factura; una compra con factura sale de otra caja o del banco.</span></div></div></div>
<div><div class="lb"><span style="display:{{tp.cob.i}}">Fondo de cambio</span><span style="display:{{tp.chi.i}}">Fondo fijo</span></div>
 <div style="display:flex;flex-direction:column;gap:8px"><div style="display:{{tp.cob.v}};flex-direction:column;gap:8px"><<o1>><<o2>></div><div style="display:{{tp.chi.v}};flex-direction:column;gap:8px"><<o3>><<o4>></div></div></div>
<div><<p1>><<p2>></div>
<div><div class="lb">Quiénes pueden usarla</div><div style="display:flex;flex-direction:column;gap:8px"><<u1>><<u2>></div></div>
<div class="m2">Al crearla, Argos le abre su cuenta en el libro (Caja · 1.1.01.06). El tipo, la empresa y el fondo no se cambian después.</div>''',
            n=campo('Nombre', '{{nom}}', True, '', 'Único en la empresa'), e=campo('Empresa', 'Redes del Valle', True, 'sel', '', 'edif'),
            t1=opc('tp', 'cob', 'Cobros', 'Recibe pagos de clientes. Abre turno, cierra y entrega el efectivo.', 'cob'), t2=opc('tp', 'chi', 'Caja chica', 'Para gastos pequeños. Fondo fijo que se repone por lo gastado.', 'pos'),
            f1=opc('fs', 'con', 'Con factura', 'Lo normal: lo que entra o sale va a la contabilidad fiscal.', 'sello'), f2=opc('fs', 'sin', 'Sin factura', 'Fuera de la SAT: cobros con recibo, gastos sin factura.', 'sinfac'),
            o1=opf(True, 'El de la empresa · Q 200.00', 'Ajustes › Cajas y efectivo'), o2=opf(False, 'Uno propio', 'Solo para esta caja'),
            o3=opf(False, 'El de la empresa · Q 2,000.00', 'Ajustes › Cajas y efectivo'), o4=T('<div class="opc on"><span class="rd2"></span><div style="flex:1"><b>Uno propio</b><small>Solo para esta caja</small></div><div class="in num" style="width:130px">Q 500.00</div></div>'),
            p1='<div style="display:{{tp.cob.b}}">' + campo('Cajero asignado', 'Karla Ruiz', False, 'sel', 'Opcional: el efectivo queda a nombre de quien abre cada turno.', 'user') + '</div>',
            p2='<div style="display:{{tp.chi.b}}">' + campo('Encargado', 'Marta Gómez', True, 'sel', 'Responde por el efectivo y los comprobantes de la caja chica.', 'user') + '</div>',
            u1=opf(False, 'Todos los que tienen permiso de caja', 'Como las demás cajas'), u2=opf(True, 'Solo estas personas', 'Karla Ruiz, Marta Gómez · <button class="lnk">Elegir</button>'))
p_nc = panel('nc', 'mas1', 'nf', 'Nueva caja', 'Una caja es de una sola empresa', nc_body, '<button class="btn g" onClick="{{m.no.ir}}">Cancelar</button><span style="flex:1"></span><button class="btn p"><i:check:15>Crear caja</button>', 600)
pag7 = pagina_cajas('<button class="btn p sm" onClick="{{m.nc.ir}}"><i:mas1:14>Nueva caja</button>').replace('<<LISTA>>', lista_cajas('', 'no'))
nota7 = nota_estados('Estados del tablero', 'tp', [('cob', 'Cobros'), ('chi', 'Caja chica')], 'left:124px;bottom:128px;width:300px') + nota_estados('¿Da factura?', 'fs', [('con', 'Con factura'), ('sin', 'Sin factura')], 'left:124px;bottom:28px;width:300px')
LOG_TP = "const tpc = st.tp === 'chi' ? 'chi' : 'cob'; const sinf = out.fs.sin.cls === 'on'; out.nom = tpc === 'chi' ? (sinf ? 'Caja chica interna' : 'Caja chica Zona 4') : (sinf ? 'Ventanilla interna' : 'Caja Zona 5'); out.tp.cob.i = tpc === 'cob' ? 'inline' : 'none'; out.tp.chi.i = tpc === 'chi' ? 'inline' : 'none';"
pbuild('B11NuevaCaja.dc.html', 'Nueva caja · cobros o caja chica, con o sin factura, y su fondo',
       shell2('fin', ['Finanzas', 'Bancos y cajas', 'Cajas y efectivo'], pag7, VELO.replace('{{mOn}}', '{{velo}}') + p_nc + nota7),
       tlogic({'t': (['mapa', 'chica', 'cus', 'cajas'], 'cajas'), 'm': (['no', 'nc'], 'nc'), 'tp': (['cob', 'chi'], 'cob'), 'fs': (['con', 'sin'], 'con')}, None, LOG_TP + "\nout.velo = (st.m === 'no') ? 'none' : 'block';"), 900, CSS_ALL)
mnc = T('''<<n>>
<div class="lb" style="margin:4px 0 0">¿Para qué es?</div><<t1>><<t2>>
<div class="lb" style="margin:4px 0 0">¿Da factura?</div>
<div class="segb" style="display:flex;width:100%"><button class="ts {{fs.con.cls}}" style="flex:1;justify-content:center" onClick="{{fs.con.ir}}"><i:sello:14>Con factura</button><button class="ts {{fs.sin.cls}}" style="flex:1;justify-content:center" onClick="{{fs.sin.ir}}"><i:sinfac:14>Sin factura</button></div>
<div class="av2 wa" style="align-items:flex-start;display:{{fs.sin.v}}"><i:alerta:16><div>No va a la SAT. <span style="display:{{tp.cob.i}}">Sus cobros entregan un recibo con número de la empresa.</span><span style="display:{{tp.chi.i}}">Solo paga gastos sin factura.</span></div></div>
<div class="lb" style="margin:4px 0 0">Fondo</div><<o1>><<o2>>
<div style="display:{{tp.cob.b}}"><<p1>></div><div style="display:{{tp.chi.b}}"><<p2>></div>
<<u>>''', n=campo('Nombre', '{{nom}}', True), t1=opc('tp', 'cob', 'Cobros', 'Pagos de clientes: turno, cierre y entrega.', 'cob'), t2=opc('tp', 'chi', 'Caja chica', 'Gastos pequeños con fondo fijo.', 'pos'),
          o1=opf(True, 'El de la empresa', 'Q 200.00 en cobros · Q 2,000.00 en caja chica'), o2=opf(False, 'Uno propio', 'Solo para esta caja'),
          p1=campo('Cajero asignado', 'Karla Ruiz', False, 'sel', 'Opcional', 'user'), p2=campo('Encargado', 'Marta Gómez', True, 'sel', '', 'user'),
          u=tgl(True, 'Solo algunas personas la usan', 'Karla Ruiz, Marta Gómez'))
pmbuild('B11NuevaCajaMovil.dc.html', 'Nueva caja · teléfono', mpant(mtop('Nueva caja', 'Redes del Valle', LUNA), mnc,
        T('<div class="mbar"><button class="btn o" style="flex:0 0 auto">Cancelar</button><button class="btn p"><i:check:16>Crear caja</button></div>')),
        tlogic({'tp': (['cob', 'chi'], 'cob'), 'fs': (['con', 'sin'], 'sin')}, None, LOG_TP), CSS_ALL)
print('listo')
