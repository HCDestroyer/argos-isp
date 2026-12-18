# Auditoría de pantallas del panel (16 dic 2026) · PROPUESTA, pendiente de aprobación del PM.
# Queja del PM: «algunas pantallas aún no están centradas, formularios largos o mal pensados, vistas inconclusas o que
# no se entienden bien como el de generar facturas». Informe: .claude/diseno/auditoria-2026-12-16.md
# Rediseño de las 4 peores, con el sistema visual aprobado (auditoria-2026-11-30.md), la isla dinámica y la
# navegación-cápsula del teléfono:
#
#   Aud1216Facturacion          «Generar las del mes» pasa a «Facturación del mes»: qué emitió solo el sistema (cada hora),
#                               qué falta y por qué, «Emitir ahora» con vista previa, confirmación con números, avance,
#                               resultado con qué hacer, al día, error y la lista de Facturas sin «Correr corte»
#                               (estado {"p":"panel"|"previa"|"conf"|"curso"|"res"|"aldia"|"error"|"lista"})
#   Aud1216FacturacionMovil     lo mismo en el teléfono (estado {"p":"panel"|"previa"|"conf"|"curso"|"res"})
#   Aud1216EmitirPeriodo        facturas de un servicio por periodo, como el tablero aprobado OperFacturasPeriodo, con el
#                               resumen «Así queda» y el servicio sin instalar explicado (estado {"p":"normal"|"anteriores"|"pendiente"|"hecho"})
#   Aud1216EmitirPeriodoMovil   teléfono (estado {"p":"lista"|"resumen"|"pendiente"})
#   Aud1216ElegirEmpresa        una sola forma de pedir la empresa en Ajustes y Finanzas: con «Todas», cada empresa con su
#                               estado y «Abrir»; nunca un error rojo con «Reintentar» (estado {"e":"todas"|"una"|"antes"})
#   Aud1216ElegirEmpresaMovil   teléfono (estado {"e":"todas"|"una"})
#   Aud1216RegistrarCompra      «Registrar compra» en tres secciones, el XML primero y el resumen «Así queda» a la derecha
#                               (estado {"p":"vacio"|"leido"|"error"})
#   Aud1216RegistrarCompraMovil teléfono por pasos (estado {"p":"1"|"2"|"3"})
#   Aud1216Listas               patrón único de listas (pedido del PM el 16 dic): esqueleto, barra y «Actualizando…»,
#                               «Ver 25/50/100», «Mostrando 51–100 de 1,284», error de página y vacíos (estado {"s":…}, {"tema":"osc"})
#   Aud1216ListasMovil          lo mismo en el teléfono
#   Aud1216Mensajes             mensajes según su gravedad (pedido del PM el 16 dic): guía de 5 niveles y el ejemplo
#                               «Editar cliente» (estado {"m":"guia"|"campo"|"bloquea"|"sistema"|"advertencia"|"exito"|"antes"}, {"tema":"osc"})
#   Aud1216MensajesMovil        lo mismo en el teléfono
#   Aud1216Avisos               avisos de la esquina por gravedad (decisión del PM del 16 dic): vidrio para éxito,
#                               información y «a medias»; sólido rojo para lo que bloquea (estado {"a":…}, {"tema":"osc"})
#   Aud1216AvisosMovil          lo mismo en el teléfono, arriba de la navegación
#
# La marca violeta «◆» = API que falta (pedida en decisiones-pm.md, «Auditoría de pantallas (16 dic)»).
# Uso: python3 auditoria_1216.py   ·   SALIDA_TABLEROS=/otra/carpeta python3 auditoria_1216.py
# Dibujar: node ../herramientas/render.js ../tableros/Aud1216Facturacion.dc.html salida.png 1280 900 '{"p":"previa"}'
import os
import json
import tempfile
_GEN = os.path.dirname(os.path.abspath(__file__))
_SALIDA_REAL = os.environ.get('SALIDA_TABLEROS', os.path.join(_GEN, '..', 'tableros'))
# lo común de pendientes_1203.py hasta el final de «1 · Importar» (shell, encabezado de cápsulas, isla dinámica,
# navegación del teléfono, modal de confirmación, alertas); sus tableros se escriben en una carpeta temporal.
os.environ['SALIDA_TABLEROS'] = tempfile.mkdtemp(prefix='pend1203-')
_src = open(os.path.join(_GEN, 'pendientes_1203.py')).read()
exec(_src.split('# =====================================================================================\n# 2 · TARJETA')[0])
os.environ['SALIDA_TABLEROS'] = _SALIDA_REAL
SALIDA = _SALIDA_REAL
os.makedirs(SALIDA, exist_ok=True)
os.chdir(SALIDA)
BOARDS = []

CSS_A = '''
.k3{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.kq{background:#F3F5F7;border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:3px;min-width:0}
.kq span{font-size:12px;color:#64748B;display:flex;align-items:center;gap:6px}
.kq b{font-size:22px;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.kq small{font-size:12px;color:#64748B}
.kq.ok{background:#F0FDF4}.kq.wa{background:#FFFBEB}.kq.er{background:#FEF2F2}
.osc .kq{background:#0F1424}.osc .kq span,.osc .kq small{color:#94A3B8}
.grp{display:flex;gap:12px;align-items:flex-start;padding:12px 18px;border-top:1px solid #F1F5F9}
.grp:first-child{border-top:0}
.grp .tx{flex:1;min-width:0;font-size:13px;line-height:1.45}
.grp .tx b{font-size:14px}
.grp .n{font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;min-width:56px;text-align:right}
.osc .grp{border-color:#1A2235}
.est{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;white-space:nowrap}
.est.ok{background:#DCFCE7;color:#15803D}.est.wa{background:#FEF3C7;color:#B45309}.est.er{background:#FEE2E2;color:#B91C1C}.est.cy{background:#E0F2FE;color:#0369A1}.est.ne{background:#F1F5F9;color:#475569}
.cal7{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.cal7 .d{border:1px solid #E7EAEE;border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;font-size:12.5px}
.cal7 .d b{font-size:13.5px}
.osc .cal7 .d{border-color:#222A40}
.antes{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;border-radius:999px;padding:4px 10px;background:#FEE2E2;color:#B91C1C}
.desp{background:#DCFCE7;color:#15803D}
.prev{border:1px dashed #CBD5E1;border-radius:16px;padding:14px;background:#FAFBFC;display:flex;flex-direction:column;gap:10px}
.sel{display:flex;align-items:center;gap:8px;border:1px solid #CBD5E1;border-radius:12px;padding:9px 12px;font-size:14px;background:#fff;min-height:20px}
.sel .ph{color:#94A3B8}
.sel.leido{border-color:#7DD3FC;background:#F0F9FF}
.osc .sel{background:#0F1524;border-color:#2A3550}.osc .sel.leido{background:#0C2235;border-color:#0369A1}
.tagx{font-size:11px;font-weight:600;color:#0369A1;background:#E0F2FE;border-radius:6px;padding:1px 6px;white-space:nowrap}
.secf{display:flex;flex-direction:column;gap:12px;padding:16px 20px;border-top:1px solid #F1F5F9}
.secf:first-child{border-top:0}
.secf h3{margin:0;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;display:flex;align-items:center;gap:8px}
.secf h3 .n{width:22px;height:22px;border-radius:999px;background:#EEF2FF;color:#4338CA;display:inline-flex;align-items:center;justify-content:center;font-size:11.5px}
.g2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.g3{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr);gap:12px}
.emp{display:flex;align-items:center;gap:14px;padding:14px 18px;border-top:1px solid #F1F5F9}
.emp:first-child{border-top:0}
.osc .emp{border-color:#1A2235}
.lin{display:grid;grid-template-columns:minmax(0,2fr) 130px minmax(0,1.4fr) 130px 30px;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9;font-size:13px}
.lin.h{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;border-top:0;padding-top:0}
.osc .lin{border-color:#1A2235}
.cmp{display:flex;flex-direction:column;gap:6px;font-size:13px}
.cmp .fr{display:flex;justify-content:space-between;gap:10px}
.cmp .fr span:first-child{color:#64748B}
.cmp .t{border-top:1px solid #E7EAEE;padding-top:8px;margin-top:2px;font-weight:700;font-size:15px}
.osc .cmp .t{border-color:#222A40}
.chk{width:18px;height:18px;border-radius:5px;border:2px solid #CBD5E1;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;color:#fff;box-sizing:border-box}
.chk.on{background:#4F46E5;border-color:#4F46E5}.chk.lk{background:#F1F5F9;border-color:#E2E8F0;color:#94A3B8}
.per{display:grid;grid-template-columns:28px minmax(0,1fr) 150px 120px;gap:12px;align-items:center;padding:11px 18px;border-top:1px solid #F1F5F9;font-size:13px}
.per.off{color:#94A3B8}
.osc .per{border-color:#1A2235}
'''

EMP = [('ArgosNet', 'NIT 1234567-8'), ('Fibra del Sur', 'NIT 7766554-3')]


def kq(cls, ico, lab, val, sub=''):
    return T('<div class="kq <<c>>"><span><i:<<i>>:14><<l>></span><b><<v>></b><small><<s>></small></div>', c=cls, i=ico, l=lab, v=val, s=sub)


def est(cls, ico, txt):
    return T('<span class="est <<c>>"><i:<<i>>:13><<t>></span>', c=cls, i=ico, t=txt)


def grp(cls, ico, tit, txt, n, acc=''):
    return T('<div class="grp"><span class="ico <<c>>" style="width:34px;height:34px;border-radius:10px"><i:<<i>>:17></span><div class="tx"><b><<t>></b><div class="m2" style="font-size:12.5px;margin-top:2px"><<x>></div></div><span class="n"><<n>></span><div style="width:150px;display:flex;justify-content:flex-end"><<a>></div></div>',
             c=cls, i=ico, t=tit, x=txt, n=n, a=acc)


def estado(grupo, ids, html_por_id):
    return ''.join(T('<div style="display:{{<<g>>.<<i>>.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<h>></div>', g=grupo, i=i, h=html_por_id[i]) for i in ids)


_nota = nota


def nota(titulo, grupo, items, st):
    """La anotación de estados; {"notas":"no"} la oculta (imágenes para el PM)."""
    return '<div style="display:{{notaV}}">' + _nota(titulo, grupo, items, st) + '</div>'


_tlogic = tlogic


def tlogic(groups, lists=None, extra=''):
    return _tlogic(groups, lists, extra + "\nout.notaV = st.notas === 'no' ? 'none' : 'block';")


def etiqueta_antes(txt):
    return T('<span class="antes"><i:alerta:12><<t>></span>', t=txt)


# =====================================================================================
# 1 · FACTURACIÓN DEL MES (antes «Generar las del mes»)
# =====================================================================================
# El cron billing.generar corre CADA HORA (apps/api/app/monitoreo/crons/catalogo.ts): el botón casi siempre emite 0.
# La pantalla deja de ser un botón a ciegas y pasa a mostrar qué emitió solo el sistema, qué falta y por qué.
MIG_F = ['Facturación', 'Facturación del mes']
SUB_F = 'El sistema emite solo la factura de cada servicio cuando empieza su periodo (revisa cada hora). Aquí ves lo emitido, lo que falta y por qué.'
ACC_F = T('<span class="selp"><i:edif:14>ArgosNet<i:ab:13></span><span class="selp"><i:cal:14>Diciembre 2026<i:ab:13></span><button class="btn o"><i:hist:15>Corridas</button>')

estado_auto = T('''<div class="av2 ok" style="flex:0 0 auto"><span class="ai" style="background:#DCFCE7"><i:check:14></span><div style="flex:1;min-width:0"><b>Automática encendida.</b> Última revisión hoy 09:00 (hace 12 min) · emitió 9 facturas · próxima a las 10:00.</div><button class="lnk">Ver corridas</button></div>''')

kpis_mes = '<div class="k3">' + kq('ok', 'check', 'Emitidas en diciembre', '1,251', 'Q 352,100.00 · 1,188 clientes') + kq('wa', 'reloj', 'Faltan por emitir', '17', 'abajo, cada una con su motivo') + kq('', 'regalo', 'Mes en cero', '6', 'quedan como bonificación, no factura') + kq('', 'casa', 'Aún sin instalar', '14', 'no se facturan hasta activarse') + '</div>'

falta = T('''<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:15px">Lo que falta y por qué</b><div class="m2">17 servicios cuyo periodo de diciembre ya empezó y todavía no tienen factura</div></div>
  <button class="btn p" onClick="{{p.previa.ir}}"><i:rayo:15>Emitir ahora lo que se puede · 9</button></div>
 <div class="sc" style="flex:1">
  <<g1>><<g2>><<g3>><<g4>>
 </div>
 <div class="pf m2" style="font-size:12px"><i:info:14>Lo emitido no se borra: una factura se corrige anulándola o con una nota de crédito.</div>
</section>''',
          g1=grp('nf', 'reloj', '9 listas para emitir', 'Su periodo empezó después de la última revisión (servicios nuevos o reactivados). Se emiten solas a las 10:00 o ahora.', '9', '<button class="lnk" onClick="{{p.previa.ir}}">Ver cuáles</button>'),
          g2=grp('wa', 'doc', '3 sin plantilla de facturación', 'No se sabe qué día cobrarles. Asigna su plantilla y entran en la siguiente revisión.', '3', '<button class="btn o sm">Asignar plantilla</button>'),
          g3=grp('er', 'candado', '3 detenidas por el bloqueo del libro', 'Son de noviembre y el libro de noviembre está cerrado. Entran solas cuando se abra el mes o con una excepción.', '3', '<button class="btn o sm">Ver bloqueo</button>'),
          g4=grp('er', 'x', '2 con error', 'S-000877 · Juana López: el cliente no tiene NIT ni «CF». S-001102 · Taller Ruiz: su plan no tiene precio.', '2', '<button class="btn o sm">Corregir</button>'))

proximos = T('''<aside class="isla pan" style="width:330px;flex:0 0 auto">
 <div class="ph2"><b style="font-size:15px;flex:1">Próximos periodos</b><<p>></div>
 <div class="sc" style="flex:1;padding:12px 16px;display:flex;flex-direction:column;gap:8px">
  <div class="m2" style="font-size:12.5px">Cada plantilla empieza su periodo en su día. El sistema emite solo ese día.</div>
  <div class="cal7" style="grid-template-columns:1fr"><div class="d"><b>15 dic · «Empresarial día 15»</b><span class="m2">142 servicios · Q 64,200.00 estimado</span></div>
  <div class="d"><b>1 ene · «Residencial día 1»</b><span class="m2">1,109 servicios · Q 287,900.00 estimado</span></div>
  <div class="d"><b>5 ene · «Rural día 5»</b><span class="m2">88 servicios · Q 15,840.00 estimado</span></div></div>
  <div class="pn" style="margin-top:4px"><div class="mini">¿Cobrar por adelantado?</div><div style="font-size:12.5px;line-height:1.45">Para adelantar meses de un servicio, ábrelo y usa «Emitir por periodo».</div></div>
 </div>
</aside>''', p=ped('estimado por plantilla'))

panel = head('Facturación del mes', SUB_F, ACC_F, 'Ayuda: facturación del mes') + estado_auto + kpis_mes + '<div style="flex:1;min-height:0;display:flex;gap:12px">' + falta + proximos + '</div>'

# --- vista previa de «Emitir ahora»
FILAS_P = [('Rosa Méndez', 'S-000412 · Casa', 'Hogar 20 Mbps', 'dic 2026', 'Q 200.00', ''),
           ('Ferretería El Clavo', 'S-001187 · Local', 'Pyme 50 Mbps', 'dic 2026', 'Q 450.00', 'Saldo a favor aplicado −Q 100.00'),
           ('Marta Xicará', 'S-001291 · Casa', 'Hogar 10 Mbps', 'dic 2026', 'Q 150.00', 'Servicio nuevo · instalado ayer'),
           ('Luis Coc', 'S-001314 · Casa', 'Hogar 20 Mbps', 'dic 2026', 'Q 175.00', 'Precio especial'),
           ('Colegio Belén', 'S-000655 · Bodega', 'Pyme 50 Mbps', 'dic 2026', 'Q 450.00', 'Reactivado hoy'),
           ('Aura Batz', 'S-001320 · Casa', 'Hogar 10 Mbps', 'dic 2026', 'Q 150.00', 'Servicio nuevo'),
           ('Pedro Cumes', 'S-001322 · Casa', 'Hogar 20 Mbps', 'dic 2026', 'Q 200.00', 'Servicio nuevo'),
           ('Tienda La Bendición', 'S-000708 · Local', 'Pyme 50 Mbps', 'dic 2026', 'Q 450.00', 'Reactivado hoy'),
           ('Heidy Velásquez', 'S-001325 · Casa', 'Hogar 20 Mbps', 'dic 2026', 'Q 475.00', 'Incluye IPTV Q 275.00')]
CP = 'minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr) 90px minmax(0,1.4fr) 100px'
filas_prev = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><b class="el"><<a>></b><span class="m2 mono el"><<b>></span><span class="el"><<p>></span><span><<d>></span><span class="m2 el"><<n>></span><b class="num" style="text-align:right"><<m>></b></div>', c=CP, a=a, b=b, p=p_, d=d, n=n or '—', m=m) for a, b, p_, d, m, n in FILAS_P)

previa = T('''<<h>>
<div style="flex:1;min-height:0;display:flex;gap:12px">
<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><span class="ico nf"><i:ojo:18></span><div style="flex:1;min-width:0"><b style="font-size:15px">Vista previa · todavía no se emite nada</b><div class="m2">Lo que va a pasar si emites ahora, calculado hace un momento <<p>></div></div><button class="btn o sm" onClick="{{p.panel.ir}}"><i:izq:14>Volver</button></div>
 <div style="padding:12px 18px 4px"><div class="k3" style="grid-template-columns:repeat(3,minmax(0,1fr))"><<k1>><<k2>><<k3>></div></div>
 <div style="padding:10px 18px 8px;display:flex;gap:8px;align-items:center"><span class="busca" style="flex:1"><i:bus:15>Buscar cliente o servicio…</span><span class="selp"><i:router:14>Todos los routers<i:ab:13></span></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Cliente</span><span>Servicio</span><span>Plan</span><span>Periodo</span><span>Nota</span><span style="text-align:right">Monto</span></div>
 <div class="sc" style="flex:1"><<f>></div>
 <div class="pf" style="flex-wrap:wrap"><span class="m2" style="flex:1;font-size:12.5px;min-width:0">Las 8 que no se pueden emitir siguen en «Lo que falta». Factura electrónica: <b>se certifica al cobrar</b> (Ajustes › FEL).</span><button class="btn g" onClick="{{p.panel.ir}}">Cancelar</button><button class="btn p" onClick="{{p.conf.ir}}"><i:rayo:15>Emitir 9 facturas · Q 2,700.00</button></div>
</section>
</div>''', h=head('Facturación del mes', SUB_F, ACC_F, 'Ayuda: facturación del mes'), p=ped('vista previa'), c=CP, f=filas_prev,
           k1=kq('', 'fac', 'Se emiten', '9 facturas', 'a 9 clientes de ArgosNet'), k2=kq('', 'cob', 'Total', 'Q 2,700.00', 'con IVA · ya descontado el saldo a favor'), k3=kq('', 'mail', 'Aviso al cliente', 'Correo y WhatsApp', 'aviso «Factura emitida»'))

m_conf = modal('p', 'conf', 'nf', 'rayo', '¿Emitir 9 facturas de diciembre por Q 2,700.00?',
               res2([('Empresa', 'ArgosNet'), ('Periodo', 'Diciembre 2026'), ('Clientes', '9'), ('Factura electrónica', 'Se certifica al cobrar'), ('Aviso al cliente', 'Correo y WhatsApp')]) +
               '<div style="font-size:13px;color:#475569">No se puede deshacer: una factura emitida se corrige anulándola o con una nota de crédito.</div>',
               T('<span style="flex:1"></span><button class="btn g" onClick="{{p.previa.ir}}">Volver</button><button class="btn p" onClick="{{p.curso.ir}}"><i:rayo:15>Emitir 9 facturas</button>'), w=500)
velo_conf, js_velo = velo('p', ['conf'])

curso = T('''<<h>>
<section class="isla pan" style="flex:1;min-width:0;align-items:center;justify-content:center;gap:14px;padding:40px">
 <span class="ico nf" style="width:56px;height:56px;border-radius:18px"><i:rayo:26></span>
 <b style="font-size:18px">Emitiendo 9 facturas de diciembre…</b>
 <div style="width:420px"><<o>></div>
 <div class="m2" style="font-size:13px;text-align:center;max-width:460px">Puedes seguir trabajando: el avance queda en la isla de abajo y te avisa al terminar, aunque cambies de pantalla.</div>
</section>''', h=head('Facturación del mes', SUB_F, ACC_F), o=ocu(55, '5 de 9 · ' + ped('avance de la corrida')))
isla_curso = idn('<span><i:rayo:15> Emitiendo facturas <b class="num">5 de 9</b></span><div class="barr"><i style="width:55%"></i></div><span class="bt o">Ver</span>')

res = T('''<<h>>
<div class="av2 wa" style="flex:0 0 auto"><span class="ai" style="background:#FEF3C7"><i:alerta:14></span><div style="flex:1;min-width:0"><b>Se emitieron 8 de 9.</b> Una no se pudo emitir: abajo dice por qué y qué hacer. Las 8 ya están en Facturas.</div></div>
<div class="k3" style="grid-template-columns:repeat(3,minmax(0,1fr))"><<k1>><<k2>><<k3>></div>
<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><b style="font-size:15px;flex:1">Qué hacer ahora</b><span class="m2">Corrida de hoy 09:14 · Ana Castillo</span></div>
 <div class="sc" style="flex:1">
  <<g1>><<g2>><<g3>>
 </div>
 <div class="pf"><span style="flex:1"></span><button class="btn o"><i:desc:15>Descargar resumen</button><button class="btn o" onClick="{{p.panel.ir}}">Volver a Facturación del mes</button><button class="btn p"><i:fac:15>Ver las 8 facturas</button></div>
</section>''', h=head('Facturación del mes', SUB_F, ACC_F),
           k1=kq('ok', 'check', 'Emitidas', '8', 'Q 2,250.00 · ya se avisó a los clientes'), k2=kq('er', 'x', 'No se emitió', '1', 'S-001325 · Heidy Velásquez'), k3=kq('', 'sello', 'Factura electrónica', 'Al cobrar', 'se certifican cuando paguen'),
           g1=grp('er', 'x', 'Heidy Velásquez · S-001325 no se emitió', 'El adicional IPTV no tiene precio para Fibra del Sur. Ponle precio y vuelve a intentar solo esta.', '1', '<button class="btn o sm">Reintentar esta ' + ped('API') + '</button>'),
           g2=grp('wa', 'candado', 'Siguen 3 detenidas por el libro de noviembre', 'No es un error de esta corrida: esperan a que se abra el mes.', '3', '<button class="lnk">Ver bloqueo</button>'),
           g3=grp('ne', 'reloj', 'La automática sigue encendida', 'A las 10:00 vuelve a revisar y emite lo que entre después.', '', ''))

aldia = T('''<<h>><<a>>
<section class="isla pan" style="flex:1;min-width:0;align-items:center;justify-content:center;gap:12px;padding:40px">
 <span class="ico ok" style="width:56px;height:56px;border-radius:18px"><i:check:26></span>
 <b style="font-size:18px">Diciembre está al día</b>
 <div class="m2" style="font-size:13.5px;text-align:center;max-width:480px">Cada servicio activo cuyo periodo ya empezó tiene su factura (1,260). No hay nada que emitir a mano. La próxima revisión automática es a las 10:00; el 15 de diciembre empieza «Empresarial día 15».</div>
 <button class="btn o"><i:fac:15>Ver las facturas de diciembre</button>
</section>''', h=head('Facturación del mes', SUB_F, ACC_F), a=estado_auto)

error = T('''<<h>>
<section class="isla pan" style="flex:1;min-width:0;align-items:center;justify-content:center;gap:12px;padding:40px">
 <span class="ico er" style="width:56px;height:56px;border-radius:18px"><i:alerta:26></span>
 <b style="font-size:18px">No se pudo leer la facturación de diciembre</b>
 <div class="m2" style="font-size:13.5px;text-align:center;max-width:460px">El servidor respondió: «Tiempo de espera agotado». No mostramos totales ni pendientes hasta poder leerlos.</div>
 <button class="btn p"><i:refresh:15>Reintentar</button>
</section>''', h=head('Facturación del mes', SUB_F, ACC_F))

# --- la lista de Facturas después: el botón lleva a su página, «Correr corte» sale de aquí, concepto sin «true»
FL = [('Hotel Posada del Valle', 'Factura manual · Router Wi-Fi · vence 20 oct', '#9601', 'Q 3,360.00', ('wa', 'reloj', 'Pendiente')),
      ('Comercial El Progreso, S.A.', 'Agosto 2026 · vence 10 ago', '#9101', 'Q 0.00', ('ne', 'nc', 'Acreditada')),
      ('Heidy Johana Velásquez', 'Octubre 2026 · vence 20 oct', 'FAC-A 004512', 'Q 0.00', ('ok', 'check', 'Pagada')),
      ('Rosa Méndez', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004513', 'Q 200.00', ('er', 'alerta', 'Vencida'))]
CL = 'minmax(0,1.6fr) 130px 120px 130px 40px'
filas_l = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>"><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<b>></span></div><span class="mono" style="font-size:12.5px"><<n>></span><b class="num" style="text-align:right"><<m>></b><span><<e>></span><span class="ib"><i:mas:16></span></div>', c=CL, a=a, b=b, n=n, m=m, e=est(*e)) for a, b, n, m, e in FL)
lista = T('''<<h>>
<div class="av2 nf" style="flex:0 0 auto"><span class="ai" style="background:#E0E7FF"><i:reloj:14></span><div style="flex:1;min-width:0"><b>Diciembre: 1,251 emitidas · faltan 17.</b> 9 se pueden emitir ya; 8 necesitan que alguien las revise.</div><button class="btn o sm" onClick="{{p.panel.ir}}">Ver qué falta</button></div>
<section class="isla pan" style="flex:1;min-width:0">
 <div style="padding:12px 18px 10px"><<sg>></div>
 <div style="display:flex;gap:8px;padding:0 18px 12px"><span class="busca" style="flex:1"><i:bus:15>Cliente, número, servicio o NIT…</span><span class="selp"><i:cal:14>Todos los periodos<i:ab:13></span><span class="selp"><i:filtro:14>Más filtros<i:ab:13></span></div>
 <div class="lh" style="grid-template-columns:<<c>>"><span>Cliente y concepto</span><span>Número</span><span style="text-align:right">Saldo</span><span>Estado</span><span></span></div>
 <div class="sc" style="flex:1"><<f>></div>
</section>
<div class="mnu" style="display:flex;right:20px;top:150px;width:300px"><div class="mi"><i:corte:16><div>Correr el corte ahora<small>Limita o suspende a quien ya pasó su fecha · confirma con resumen</small></div></div><div class="mi"><i:desc:16><div>Descargar lo filtrado<small>Excel o CSV</small></div></div></div>''',
            h=head('Facturas', 'Todo lo emitido, con su estado de cobro y de factura electrónica', T('<button class="btn o" onClick="{{p.panel.ir}}"><i:cal:15>Facturación del mes <span class="b wa" style="padding:0 7px">17</span></button><button class="btn p"><i:mas1:15>Nueva factura</button><button class="ib f" style="width:40px;height:40px;border-radius:999px"><i:mas:17></button>'), 'Ayuda: facturas'),
            sg=seg('t', [('todas', 'Todas', None, '56'), ('pen', 'Pendientes', None, '9'), ('ven', 'Vencidas', 'alerta', '7', 'rj'), ('pag', 'Pagadas', None, '39'), ('sat', 'SAT por resolver', None, '2', 'rj'), ('anu', 'Anuladas', None, '0')]),
            c=CL, f=filas_l)

ESTADOS_F = {'panel': panel, 'previa': previa, 'conf': previa, 'curso': curso, 'res': res, 'aldia': aldia, 'error': error, 'lista': lista}
IDS_F = list(ESTADOS_F)
cuerpo_f = ''.join(T('<div style="display:{{p.<<i>>.v}};flex-direction:column;gap:10px;flex:1;min-height:0"><<h>></div>', i=i, h=h) for i, h in ESTADOS_F.items())
over_f = velo_conf + m_conf + T('<div style="display:{{p.curso.v}}"><<i>></div>', i=isla_curso) + nota('Estados', 'p', [('panel', 'Panel'), ('previa', 'Vista previa'), ('conf', 'Confirmar'), ('curso', 'Emitiendo'), ('res', 'Resultado'), ('aldia', 'Al día'), ('error', 'Error'), ('lista', 'Lista de Facturas')], 'left:124px;bottom:24px;width:300px')
tablero('Aud1216Facturacion.dc.html',
        'Auditoría 16 dic · «Generar las del mes» pasa a «Facturación del mes»: lo emitido solo (cada hora), lo que falta y por qué, «Emitir ahora» con vista previa y confirmación con números, avance en la isla, resultado con qué hacer, al día, error y la lista de Facturas (estado {"p":"panel"|"previa"|"conf"|"curso"|"res"|"aldia"|"error"|"lista"})',
        shell2('fac', ['Facturación', '{{mig}}'], cuerpo_f, over_f), tlogic({'p': (IDS_F, 'panel'), 't': (['todas', 'pen', 'ven', 'pag', 'sat', 'anu'], 'todas')}, None, js_velo.replace("out.p[i] && out.p[i].v === 'flex'", "i === (st.p || 'panel')") + " out.mig = st.p === 'lista' ? 'Facturas' : 'Facturación del mes';"), css=CSS_A)

# --- teléfono
m_panel = T('''<div style="display:{{p.panel.v}};flex-direction:column;gap:10px">
 <div class="av2 ok"><span class="ai" style="background:#DCFCE7"><i:check:14></span><div style="flex:1;min-width:0"><b>Automática encendida.</b> Última revisión 09:00 · próxima 10:00.</div></div>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><<k1>><<k2>></div>
 <div class="mcd">
  <div class="ml"><b>Lo que falta y por qué</b><span class="m2">17 servicios sin factura de diciembre</span></div>
  <div class="ml"><div style="display:flex;gap:8px;align-items:center"><span class="ico nf" style="width:30px;height:30px;border-radius:9px"><i:reloj:15></span><b style="flex:1">9 listas para emitir</b><b class="num">9</b></div><span class="m2">Se emiten solas a las 10:00 o ahora.</span></div>
  <div class="ml"><div style="display:flex;gap:8px;align-items:center"><span class="ico wa" style="width:30px;height:30px;border-radius:9px"><i:doc:15></span><b style="flex:1">Sin plantilla</b><b class="num">3</b></div><button class="btn o sm" style="align-self:flex-start">Asignar plantilla</button></div>
  <div class="ml"><div style="display:flex;gap:8px;align-items:center"><span class="ico er" style="width:30px;height:30px;border-radius:9px"><i:candado:15></span><b style="flex:1">Detenidas por el libro</b><b class="num">3</b></div><span class="m2">Noviembre está cerrado.</span></div>
  <div class="ml"><div style="display:flex;gap:8px;align-items:center"><span class="ico er" style="width:30px;height:30px;border-radius:9px"><i:x:15></span><b style="flex:1">Con error</b><b class="num">2</b></div><button class="btn o sm" style="align-self:flex-start">Corregir</button></div>
 </div>
</div>''', k1=kq('ok', 'check', 'Emitidas', '1,251', 'Q 352,100.00'), k2=kq('wa', 'reloj', 'Faltan', '17', 'con su motivo'))
m_prev = T('''<div style="display:{{p.previa.v}};flex-direction:column;gap:10px">
 <div class="pn"><div class="mini">Vista previa · aún no se emite nada</div><b style="font-size:20px">9 facturas · Q 2,700.00</b><span class="m2">ArgosNet · diciembre 2026 · se certifican al cobrar · aviso por correo y WhatsApp</span></div>
 <div class="mcd"><<f>></div>
 <div class="m2" style="font-size:12.5px;padding:0 4px">Las 8 que no se pueden emitir siguen en «Lo que falta».</div>
</div>''', f=''.join(T('<div class="ml"><div style="display:flex;gap:8px"><b style="flex:1" class="el"><<a>></b><b class="num"><<m>></b></div><span class="m2"><<b>> · <<p>><<n>></span></div>', a=a, b=b, p=p_, m=m, n=(' · ' + n if n else '')) for a, b, p_, d, m, n in FILAS_P[:5]))
m_curso = T('''<div style="display:{{p.curso.v}};flex-direction:column;gap:10px;align-items:center;padding-top:40px;text-align:center">
 <span class="ico nf" style="width:52px;height:52px;border-radius:16px"><i:rayo:24></span><b style="font-size:17px">Emitiendo 9 facturas…</b><div style="width:100%"><<o>></div><span class="m2">Puedes salir de esta pantalla: la isla te avisa al terminar.</span></div>''', o=ocu(55, '5 de 9'))
m_res = T('''<div style="display:{{p.res.v}};flex-direction:column;gap:10px">
 <div class="av2 wa"><span class="ai" style="background:#FEF3C7"><i:alerta:14></span><div style="flex:1;min-width:0"><b>Se emitieron 8 de 9.</b> Una necesita que la revises.</div></div>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><<k1>><<k2>></div>
 <div class="mcd"><div class="ml"><b>Heidy Velásquez · S-001325</b><span class="m2">El adicional IPTV no tiene precio para Fibra del Sur.</span><button class="btn o sm" style="align-self:flex-start">Reintentar esta</button></div>
 <div class="ml"><b>3 siguen detenidas por el libro</b><span class="m2">Esperan a que se abra noviembre.</span></div></div>
</div>''', k1=kq('ok', 'check', 'Emitidas', '8', 'Q 2,250.00'), k2=kq('er', 'x', 'No se emitió', '1', 'abajo el motivo'))
m_conf = T('''<div style="display:{{p.conf.v}};position:absolute;inset:0;z-index:8;flex-direction:column;justify-content:flex-end">
 <div style="flex:1;background:rgba(15,23,42,.45)"></div>
 <div style="background:#fff;border-radius:22px 22px 0 0;padding:18px 16px 24px;display:flex;flex-direction:column;gap:12px">
  <b style="font-size:16.5px">¿Emitir 9 facturas de diciembre por Q 2,700.00?</b>
  <<r>>
  <span class="m2" style="font-size:13px">No se puede deshacer: se corrige anulando o con nota de crédito.</span>
  <button class="btn p" style="justify-content:center;height:48px;font-size:15px"><i:rayo:16>Emitir 9 facturas</button><button class="btn g" style="justify-content:center">Volver</button>
 </div></div>''', r=res2([('Empresa', 'ArgosNet'), ('Clientes', '9'), ('Factura electrónica', 'Al cobrar')]))
macc_f = T('''<div class="cacc" style="display:{{p.panel.v}}"><button class="btn p"><i:rayo:16>Emitir lo que se puede · 9</button></div>
<div class="cacc" style="display:{{p.previa.v}}"><button class="btn o"><i:izq:16></button><button class="btn p"><i:rayo:16>Emitir 9 · Q 2,700.00</button></div>
<div class="cacc" style="display:{{p.res.v}}"><button class="btn p"><i:fac:16>Ver las 8 facturas</button></div>''')
isla_m = T('<div style="display:{{p.curso.v}}"><<i>></div>', i=idn('<span>Emitiendo <b class="num">5 de 9</b></span><div class="barr" style="width:70px"><i style="width:55%"></i></div>', cls='m'))
tablero('Aud1216FacturacionMovil.dc.html',
        'Auditoría 16 dic · Facturación del mes en el teléfono: lo que falta con su motivo, vista previa, confirmación en hoja, avance en la isla y resultado (estado {"p":"panel"|"previa"|"conf"|"curso"|"res"})',
        mfr(mtop('Facturación del mes', 'Diciembre 2026 · ArgosNet', TEMA_HINT), m_panel + m_prev + m_curso + m_res, macc_f, 'mas', isla_m + m_conf),
        tlogic({'p': (['panel', 'previa', 'conf', 'curso', 'res'], 'panel')}), css=CSS_A, movil=True)


# =====================================================================================
# 2 · EMITIR FACTURAS DE UN SERVICIO POR PERIODO (/servicios/:id/facturas-periodo)
# =====================================================================================
# Hoy: título encima de las migas, párrafo largo, lista sola pegada a la izquierda y sin resumen. Tablero aprobado:
# OperFacturasPeriodo (lista + «Así queda»). Se vuelve a él, con el sistema visual del 30 nov y sin jerga.
def per(chk, mes, b, nota, monto, off=False, edit=False):
    c = {'on': '<span class="chk on"><i:check:12></span>', 'off': '<span class="chk"></span>', 'lk': '<span class="chk lk"><i:check:12></span>'}[chk]
    m = T('<span class="in" style="padding:6px 10px;justify-content:flex-end;font-variant-numeric:tabular-nums">Q <<m>><i:editar:13:#94A3B8></span>', m=monto) if edit else T('<span class="num" style="text-align:right;color:<<c>>">Q <<m>></span>', m=monto, c='#94A3B8' if off else '#0F172A')
    return T('<div class="per <<o>>"><<c>><div style="min-width:0"><b style="display:inline"><<mes>></b> <<b>><div class="m2" style="font-size:12px"><<n>></div></div><span></span><<m>></div>', o='off' if off else '', c=c, mes=mes, b=b, n=nota, m=m)


PERIODOS = (per('lk', 'Septiembre 2026', est('ok', 'check', 'Pagada'), 'Factura FAC-A 004101', '200.00', off=True) +
            per('lk', 'Octubre 2026', est('ok', 'check', 'Pagada'), 'Factura FAC-A 004512', '200.00', off=True) +
            per('lk', 'Noviembre 2026', est('wa', 'reloj', 'Pendiente'), 'Factura FAC-A 004601 · vence 10 nov', '200.00', off=True) +
            per('on', 'Diciembre 2026', est('cy', 'cal', 'Se emite sola el 1 dic'), 'Puedes adelantarla ahora', '200.00', edit=True) +
            per('on', 'Enero 2027', est('cy', 'sube', 'Adelantado'), 'Vence en su fecha normal: 10 ene', '200.00', edit=True) +
            per('off', 'Febrero 2027', est('cy', 'sube', 'Adelantado'), 'Vence 10 feb', '200.00'))
PERIODOS_ANT = (per('on', 'Julio 2026', est('wa', 'hist', 'Antes del inicio'), 'El servicio empezó el 12 jul y no se facturó', '200.00', edit=True) +
                per('on', 'Agosto 2026', est('wa', 'hist', 'Sin factura'), 'El sistema no la emitió (sin plantilla en agosto)', '200.00', edit=True) +
                per('lk', 'Septiembre 2026', est('ok', 'check', 'Pagada'), 'Factura FAC-A 004101', '200.00', off=True))

cab_ep = T('''<div style="display:flex;align-items:center;gap:12px;flex:0 0 auto">
 <div style="min-width:0"><h1 class="h1">Emitir facturas por periodo</h1><div class="sub">S-000412 · Casa · Rosa Méndez · Hogar 20 Mbps · plantilla «Residencial día 1»</div></div><span style="flex:1"></span><<ay>><button class="btn g"><i:izq:15>Volver al servicio</button></div>''', ay=AY('Ayuda: emitir por periodo'))


def lista_per(filas, extra=''):
    return T('''<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><div style="flex:1;min-width:0"><b style="font-size:15px">Periodos</b><div class="m2">Marca los que quieres facturar. Cada uno es una factura del mes completo.</div></div>
  <span class="m2">Adelantar</span><span class="in" style="padding:6px 10px;gap:10px"><i:menos:14>2 meses<i:mas1:14></span></div>
 <div style="padding:8px 18px 0"><button class="lnk"><i:hist:14> Ver periodos anteriores al inicio del servicio (pide permiso y motivo)</button></div>
 <div class="sc" style="flex:1;margin-top:6px"><<f>><<e>></div>
</section>''', f=filas, e=extra)


def asi_queda(lineas, total, n, extra='', boton='Emitir 2 facturas · Q 400.00'):
    return T('''<aside class="isla pan" style="width:360px;flex:0 0 auto">
 <div class="ph2"><i:ojo:17><b style="font-size:15px;flex:1">Así queda</b></div>
 <div class="sc" style="flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:12px">
  <div class="cmp"><<l>><div class="fr t"><span><<n>></span><span class="num">Q <<t>></span></div></div>
  <<e>>
  <div style="display:flex;align-items:center;gap:10px"><div style="flex:1"><b style="font-size:13.5px">Certificar ahora en la SAT</b><div class="m2">Si no, se certifica al cobrar (como dice Ajustes › FEL)</div></div><span class="tg"><i></i></span></div>
  <div style="display:flex;align-items:center;gap:10px"><div style="flex:1"><b style="font-size:13.5px">Avisar al cliente</b><div class="m2">Un solo mensaje con todas</div></div><span class="tg on"><i></i></span></div>
 </div>
 <div class="pf"><button class="btn g">Cancelar</button><span style="flex:1"></span><button class="btn p"><i:fac:15><<b>></button></div>
</aside>''', l=lineas, t=total, n=n, e=extra, b=boton)


L_NORMAL = '<div class="fr"><span>Diciembre 2026</span><span class="num">Q 200.00</span></div><div class="fr"><span>Enero 2027 · adelantado</span><span class="num">Q 200.00</span></div><div class="fr"><span>Saldo a favor que se aplica</span><span class="num">− Q 0.00</span></div>'
L_ANT = '<div class="fr"><span>Julio 2026 · anterior</span><span class="num">Q 200.00</span></div><div class="fr"><span>Agosto 2026 · anterior</span><span class="num">Q 200.00</span></div>'
EXTRA_ANT = T('''<div><div class="lb">Motivo<span class="req">*</span></div><div class="in ph">Ej.: se instaló en julio y no se facturó</div><div class="ay">Se pide porque cobras hacia atrás. Queda en la bitácora.</div></div>
<div><div class="lb">Días para pagar antes del corte</div><div class="in" style="width:140px">7 <span class="m2" style="margin-left:auto">días</span></div><div class="ay">Así no se corta mañana por meses viejos: vencen el 8 dic.</div></div>''')

ep_normal = cab_ep + '<div style="flex:1;min-height:0;display:flex;gap:12px">' + lista_per(PERIODOS) + asi_queda(L_NORMAL, '400.00', '2 facturas') + '</div>'
ep_ant = cab_ep + T('<div class="av2 wa" style="flex:0 0 auto"><span class="ai" style="background:#FEF3C7"><i:hist:14></span><div style="flex:1;min-width:0"><b>Vas a cobrar meses anteriores.</b> Lo normal es no cobrar hacia atrás; tu rol puede hacerlo y queda en la bitácora con el motivo.</div></div>') + '<div style="flex:1;min-height:0;display:flex;gap:12px">' + lista_per(PERIODOS_ANT) + asi_queda(L_ANT, '400.00', '2 facturas', EXTRA_ANT) + '</div>'
ep_pend = cab_ep.replace('S-000412 · Casa · Rosa Méndez · Hogar 20 Mbps · plantilla «Residencial día 1»', 'S-001330 · Casa · Edgar Batz · Hogar 10 Mbps') + T('''
<section class="isla pan" style="flex:1;min-width:0;align-items:center;justify-content:center;gap:12px;padding:40px">
 <span class="ico cy" style="width:56px;height:56px;border-radius:18px"><i:casa:26></span>
 <b style="font-size:18px">Este servicio todavía no está instalado</b>
 <div class="m2" style="font-size:13.5px;text-align:center;max-width:500px">Un servicio se factura desde el día que se activa la instalación. La orden de instalación está en Iris: <b>OT-2026-0415 · programada mañana 9:00</b>. Si ya se instaló, actívalo y vuelve aquí.</div>
 <div style="display:flex;gap:8px"><button class="btn o"><i:externo:15>Ver la orden en Iris</button><button class="btn p"><i:check:15>Activar instalación</button></div>
 <div class="m2" style="font-size:12px">Para cobrar la instalación antes, usa «Nueva factura» con el cargo de instalación.</div>
</section>''')
ep_hecho = cab_ep + T('''
<section class="isla pan" style="flex:1;min-width:0;align-items:center;justify-content:center;gap:12px;padding:40px">
 <span class="ico ok" style="width:56px;height:56px;border-radius:18px"><i:check:26></span>
 <b style="font-size:18px">Se emitieron 2 facturas · Q 400.00</b>
 <div class="m2" style="font-size:13.5px;text-align:center;max-width:460px">Diciembre 2026 (FAC-A 004702) y enero 2027 (FAC-A 004703). Se avisó a Rosa por WhatsApp. Se certifican al cobrar.</div>
 <div style="display:flex;gap:8px"><button class="btn o"><i:izq:15>Volver al servicio</button><button class="btn v"><i:cob:15>Cobrar Q 400.00</button></div>
</section>''')
cuerpo_ep = estado('p', ['normal', 'anteriores', 'pendiente', 'hecho'], {'normal': ep_normal, 'anteriores': ep_ant, 'pendiente': ep_pend, 'hecho': ep_hecho})
tablero('Aud1216EmitirPeriodo.dc.html',
        'Auditoría 16 dic · Emitir facturas de un servicio por periodo como el tablero aprobado: periodos con su estado a la izquierda, «Así queda» con el total y el botón con el monto, periodos anteriores con motivo y días para pagar, servicio sin instalar explicado y resultado con «Cobrar» (estado {"p":"normal"|"anteriores"|"pendiente"|"hecho"})',
        shell2('dia', ['Servicios', 'S-000412 · Casa', 'Emitir por periodo'], cuerpo_ep, nota('Estados', 'p', [('normal', 'Adelantar'), ('anteriores', 'Meses anteriores'), ('pendiente', 'Sin instalar'), ('hecho', 'Emitidas')], 'left:124px;bottom:24px;width:280px')),
        tlogic({'p': (['normal', 'anteriores', 'pendiente', 'hecho'], 'normal')}), css=CSS_A)

mp_lista = T('''<div style="display:{{p.lista.v}};flex-direction:column;gap:10px">
 <div class="mcd"><<f>></div>
 <button class="lnk" style="align-self:flex-start;padding:0 4px"><i:hist:14> Periodos anteriores al inicio</button>
</div>''', f=''.join(T('<div class="ml" style="flex-direction:row;align-items:center;gap:10px"><<c>><div style="flex:1;min-width:0"><b><<m>></b><div><<e>></div></div><b class="num" style="color:<<k>>">Q 200.00</b></div>', c=c, m=m, e=e, k=k) for c, m, e, k in [
    ('<span class="chk lk"><i:check:12></span>', 'Noviembre 2026', est('wa', 'reloj', 'Pendiente'), '#94A3B8'),
    ('<span class="chk on"><i:check:12></span>', 'Diciembre 2026', est('cy', 'cal', 'Se emite sola el 1 dic'), '#0F172A'),
    ('<span class="chk on"><i:check:12></span>', 'Enero 2027', est('cy', 'sube', 'Adelantado'), '#0F172A'),
    ('<span class="chk"></span>', 'Febrero 2027', est('cy', 'sube', 'Adelantado'), '#94A3B8')]))
mp_res = T('''<div style="display:{{p.resumen.v}};flex-direction:column;gap:10px">
 <div class="mcd" style="padding:14px"><div class="mini">Así queda</div><div class="cmp" style="margin-top:8px"><<l>><div class="fr t"><span>2 facturas</span><span class="num">Q 400.00</span></div></div></div>
 <div class="mcd"><div class="ml" style="flex-direction:row;align-items:center"><b style="flex:1">Certificar ahora</b><span class="tg"><i></i></span></div><div class="ml" style="flex-direction:row;align-items:center"><b style="flex:1">Avisar al cliente</b><span class="tg on"><i></i></span></div></div>
</div>''', l=L_NORMAL)
mp_pend = T('''<div style="display:{{p.pendiente.v}};flex-direction:column;gap:12px;align-items:center;text-align:center;padding-top:30px">
 <span class="ico cy" style="width:52px;height:52px;border-radius:16px"><i:casa:24></span><b style="font-size:17px">Todavía no está instalado</b>
 <span class="m2" style="font-size:13px">Se factura desde que se activa. Orden OT-2026-0415 en Iris: mañana 9:00.</span>
 <button class="btn o"><i:externo:15>Ver la orden en Iris</button></div>''')
macc_ep = T('''<div class="cacc" style="display:{{p.lista.v}}"><button class="btn p">Seguir · 2 · Q 400.00<i:der:15></button></div>
<div class="cacc" style="display:{{p.resumen.v}}"><button class="btn o"><i:izq:16></button><button class="btn p"><i:fac:16>Emitir 2 · Q 400.00</button></div>
<div class="cacc" style="display:{{p.pendiente.v}}"><button class="btn p"><i:check:16>Activar instalación</button></div>''')
tablero('Aud1216EmitirPeriodoMovil.dc.html',
        'Auditoría 16 dic · Emitir por periodo en el teléfono: lista de periodos con la acción fija «Seguir · 2 · Q 400.00», resumen y servicio sin instalar (estado {"p":"lista"|"resumen"|"pendiente"})',
        mfr(mtop('Emitir por periodo', 'S-000412 · Rosa Méndez', TEMA_HINT), mp_lista + mp_res + mp_pend, macc_ep, 'cli'),
        tlogic({'p': (['lista', 'resumen', 'pendiente'], 'lista')}), css=CSS_A, movil=True)


# =====================================================================================
# 3 · ELEGIR EMPRESA (Ajustes y Finanzas que son de cada empresa)
# =====================================================================================
# Hoy, con «Todas»: 4 maneras distintas (aviso azul «Elige una empresa», ámbar «Elija la empresa», rojo «Empresa
# requerida · Elige la empresa activa (X-Empresa-Id)» con «Reintentar») y la pantalla casi vacía. Pasa en Cajas y
# efectivo, Factura electrónica, Reglas de cobro, Ajustes de reportes, Inventario, Portal de corte, SmartOLT, Libros
# legales, Periodos y cierres, Anuncios y Nueva factura.
NAV_AJ = T('''<aside class="isla pan" style="width:236px;flex:0 0 auto;padding:12px 10px;gap:2px">
 <b style="font-size:16px;padding:2px 8px 8px">Ajustes</b><span class="busca" style="height:34px;margin:0 4px 8px"><i:bus:14>Buscar un ajuste…</span>
 <div class="mini" style="padding:6px 8px">Empresa y fiscal</div><a class="sn"><i:edif:16>Empresas</a><a class="sn on"><i:sello:16>Factura electrónica</a><a class="sn"><i:doc:16>Régimen e impuestos</a>
 <div class="mini" style="padding:6px 8px">Facturación y cobro</div><a class="sn"><i:cal:16>Plantillas de facturación</a><a class="sn"><i:doc:16>Plantillas de documentos</a><a class="sn"><i:tag:16>Conceptos y adicionales</a><a class="sn"><i:llave:16>Reglas de cobro y libro</a><a class="sn"><i:banco:16>Bancos</a><a class="sn"><i:cob:16>Cajas y efectivo</a>
</aside>''')


def fila_emp(nom, nit, estado_, detalle, acc):
    return T('<div class="emp"><span class="ico nf" style="width:40px;height:40px"><i:edif:18></span><div style="flex:1;min-width:0"><b style="font-size:14.5px"><<n>></b><div class="m2"><<t>></div></div><div style="flex:1.3;min-width:0"><<e>><div class="m2" style="margin-top:4px"><<d>></div></div><<a>></div>', n=nom, t=nit, e=estado_, d=detalle, a=acc)


todas = T('''<div style="display:flex;align-items:flex-end;gap:10px"><div style="min-width:0"><h1 class="h1">Factura electrónica (FEL)</h1><div class="sub">Certificador, credenciales, contingencia y momento de certificar</div></div><span style="flex:1"></span><<ay>></div>
<section class="isla pan" style="flex:1;min-width:0">
 <div class="ph2"><span class="ico cy"><i:edif:18></span><div style="flex:1;min-width:0"><b style="font-size:15px">Esto se ajusta por empresa</b><div class="m2">Cada empresa tiene su NIT y su certificador. Elige cuál quieres ver o cambiar.</div></div></div>
 <<f1>><<f2>>
 <div class="pf m2" style="font-size:12px"><i:info:14>Con una sola empresa esta lista no aparece: entras directo a sus ajustes.</div>
</section>''', ay=AY(), f1=fila_emp('ArgosNet', 'NIT 1234567-8', est('ok', 'check', 'En producción'), 'INFILE · certifica al cobrar · contingencia apagada', '<button class="btn p sm">Abrir<i:der:14></button>'),
             f2=fila_emp('Fibra del Sur', 'NIT 7766554-3', est('wa', 'alerta', 'En pruebas'), 'Faltan las credenciales de producción', '<button class="btn o sm">Completar<i:der:14></button>'))
una = T('''<div style="display:flex;align-items:flex-end;gap:10px"><div style="min-width:0"><h1 class="h1">Factura electrónica (FEL)</h1><div class="sub">Certificador, credenciales, contingencia y momento de certificar</div></div><span style="flex:1"></span><<ay>></div>
<div style="display:flex;gap:8px;align-items:center"><span class="m2">Empresa</span><<seg>><span class="m2">· cambia también la empresa activa del panel</span></div>
<section class="isla pan" style="flex:1;min-width:0">
 <div class="secf"><h3>Certificador</h3><div class="g2"><div><div class="lb">Proveedor</div><div class="sel">INFILE</div></div><div><div class="lb">Ambiente</div><div class="sel">Producción</div></div></div></div>
 <div class="secf"><h3>Cuándo certificar</h3><div class="g2"><div class="orig on"><span class="rd"></span><div><b>Al cobrar</b><small>La factura se certifica cuando el cliente paga. Recomendado.</small></div></div><div class="orig"><span class="rd"></span><div><b>Al emitir</b><small>Cada factura va a la SAT en cuanto se emite.</small></div></div></div></div>
 <div class="secf"><h3>Contingencia</h3><div style="display:flex;align-items:center;gap:10px"><div style="flex:1;font-size:13px">Apagada. Si el certificador no responde 15 minutos, se enciende sola y lo avisa.</div><span class="tg"><i></i></span></div></div>
</section>''', ay=AY(), seg=seg('em', [('a', 'ArgosNet', 'edif'), ('f', 'Fibra del Sur', 'edif')]))
antes_e = T('''<div style="display:flex;flex-direction:column;gap:12px;flex:1;min-height:0">
 <div style="display:flex;gap:8px;align-items:center"><span class="antes"><i:alerta:12>Hoy · 4 maneras distintas</span><span class="m2">misma situación: la empresa activa es «Todas»</span></div>
 <div class="g2" style="flex:1;min-height:0">
  <div class="isla pan" style="padding:14px;gap:8px"><span class="mini">Cajas y efectivo · FEL · Reglas de cobro</span><div class="av2 nf"><i:edif:16><div><b>Elige una empresa</b><div>Cada empresa tiene sus ajustes de cajas: elige una arriba.</div></div></div><div class="m2">…y el resto de la pantalla en blanco.</div></div>
  <div class="isla pan" style="padding:14px;gap:8px"><span class="mini">Libros legales · Nueva factura</span><div class="av2 wa"><i:alerta:16><div><b>Elija una empresa</b><div>Con «Todas» no hay libro que mostrar ni emitir. Elija la empresa en el selector de arriba.</div></div></div><div class="m2">Trata de usted; el resto del panel, de tú.</div></div>
  <div class="isla pan" style="padding:14px;gap:8px"><span class="mini">Portal de corte · SmartOLT (instancia, editar, traer)</span><div class="av2 er"><i:x:16><div><b>Empresa requerida</b><div>Elige la empresa activa (X-Empresa-Id)</div><span class="btn o sm" style="margin-top:6px"><i:refresh:13>Reintentar</span></div></div><div class="m2">Parece un error del sistema; «Reintentar» no arregla nada y muestra un nombre técnico.</div></div>
  <div class="isla pan" style="padding:14px;gap:8px"><span class="mini">Periodos y cierres · Inventario · Anuncios</span><div class="av2 nf"><i:edif:16><div><b>Elige una empresa para ver sus meses</b></div></div><div class="m2">Repite el aviso aunque las pastillas de empresa ya están arriba.</div></div>
 </div>
</div>''')
cuerpo_e = T('<div style="flex:1;min-height:0;display:flex;gap:12px"><<n>><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px"><<c>></div></div>', n=NAV_AJ, c=estado('e', ['todas', 'una', 'antes'], {'todas': todas, 'una': una, 'antes': antes_e}))
tablero('Aud1216ElegirEmpresa.dc.html',
        'Auditoría 16 dic · Una sola forma de pedir la empresa (Ajustes y Finanzas que son de cada empresa): con «Todas», una fila por empresa con el estado de ese ajuste y «Abrir»; dentro, las pastillas de empresa; hoy, las 4 maneras distintas (estado {"e":"todas"|"una"|"antes"})',
        shell2('aj', ['Ajustes', 'Empresa y fiscal', 'Factura electrónica'], cuerpo_e, nota('Estados', 'e', [('todas', 'Con «Todas»'), ('una', 'Dentro de una'), ('antes', 'Hoy')], 'left:124px;bottom:24px;width:260px')),
        tlogic({'e': (['todas', 'una', 'antes'], 'todas'), 'em': (['a', 'f'], 'a')}), css=CSS_A)

me_todas = T('''<div style="display:{{e.todas.v}};flex-direction:column;gap:10px">
 <div class="pn"><b>Esto se ajusta por empresa</b><span class="m2">Elige cuál quieres ver o cambiar.</span></div>
 <div class="mcd"><div class="ml"><div style="display:flex;gap:10px;align-items:center"><span class="ico nf" style="width:34px;height:34px"><i:edif:16></span><div style="flex:1"><b>ArgosNet</b><div><<a>></div></div><i:der:16></div><span class="m2">INFILE · certifica al cobrar</span></div>
 <div class="ml"><div style="display:flex;gap:10px;align-items:center"><span class="ico nf" style="width:34px;height:34px"><i:edif:16></span><div style="flex:1"><b>Fibra del Sur</b><div><<b>></div></div><i:der:16></div><span class="m2">Faltan las credenciales de producción</span></div></div>
</div>''', a=est('ok', 'check', 'En producción'), b=est('wa', 'alerta', 'En pruebas'))
me_una = T('''<div style="display:{{e.una.v}};flex-direction:column;gap:10px">
 <span class="selp" style="align-self:flex-start"><i:edif:14>ArgosNet<i:ab:13></span>
 <div class="mcd"><div class="ml"><span class="mini">Certificador</span><b>INFILE · Producción</b></div><div class="ml"><span class="mini">Cuándo certificar</span><b>Al cobrar</b></div><div class="ml" style="flex-direction:row;align-items:center"><div style="flex:1"><span class="mini">Contingencia</span><div><b>Apagada</b></div></div><span class="tg"><i></i></span></div></div>
</div>''')
tablero('Aud1216ElegirEmpresaMovil.dc.html',
        'Auditoría 16 dic · Elegir empresa en el teléfono: una fila grande por empresa con su estado y, dentro, el selector de empresa arriba (estado {"e":"todas"|"una"})',
        mfr(mtop('Factura electrónica', 'Ajustes · Empresa y fiscal', TEMA_HINT), me_todas + me_una, '', 'mas'),
        tlogic({'e': (['todas', 'una'], 'todas')}), css=CSS_A, movil=True)


# =====================================================================================
# 4 · REGISTRAR COMPRA (/compras/nueva)
# =====================================================================================
# Hoy: 3 columnas sin secciones, «Mes del IVA» con el control nativo del navegador («-------»), «UUID», la línea en una
# caja dentro de otra, los totales al final y sin el botón a la vista. Pasa a: el XML o la foto primero (lo llena solo),
# tres secciones numeradas y el resumen «Así queda» fijo a la derecha con el botón y el monto.
def campo2(lab, val, req=False, ayuda='', cls='', tag=''):
    v = val if not val.startswith('~') else '<span class="ph">' + val[1:] + '</span>'
    return T('<div><div class="lb"><<l>><<r>><<tg>></div><div class="sel <<c>>"><<v>></div><<a>></div>', l=lab, r=('<span class="req">*</span>' if req else ''), v=v, c=cls, a=(f'<div class="ay">{ayuda}</div>' if ayuda else ''), tg=(f' <span class="tagx">{tag}</span>' if tag else ''))


def form_compra(leido, err=False):
    L = 'leido' if leido else ''
    tg = 'Del XML' if leido else ''
    drop = (T('<div class="drop" style="background:#F0F9FF;border-color:#7DD3FC"><span class="ico cy"><i:check:18></span><div style="flex:1;min-width:0"><b>Leído: FACT B-1201 de Servicios de Limpieza Ramírez</b><div class="m2">Factura electrónica (XML) · los datos de abajo salen de ahí; revisa y registra.</div></div><button class="btn o sm">Cambiar archivo</button></div>') if leido else
            T('<div class="drop"><span class="ico nf"><i:subir:18></span><div style="flex:1;min-width:0"><b>Sube el XML o una foto de la factura</b><div class="m2">El XML de la factura electrónica se lee exacto; una foto o PDF lo lee la IA y marca lo dudoso. O llénala a mano abajo.</div></div><button class="btn o sm"><i:subir:14>Elegir archivo</button></div>'))
    dup = alerta('er', 'alerta', 'Esta factura ya está registrada.', 'FACT B-1201 de Servicios de Limpieza Ramírez es la compra #5 del 5 oct. <button class="lnk">Abrir compra #5</button>') if err else ''
    lineas = T('''<div class="lin h"><span>Qué compraste</span><span>Tipo</span><span>Cuenta</span><span style="text-align:right">Total con IVA</span><span></span></div>
<div class="lin"><div class="sel <<L>>">Limpieza de oficinas (octubre)</div><div class="sel <<L>>">Servicio</div><div class="sel">Gastos de limpieza <span class="m2" style="margin-left:auto">auto</span></div><div class="sel <<L>>" style="justify-content:flex-end">Q 3,360.00</div><span class="ib"><i:basura:15></span></div>
<button class="lnk" style="align-self:flex-start;margin-top:6px"><i:mas1:14> Agregar línea</button>
<div class="m2" style="font-size:12px">«Exenta de IVA» y «Gasto por adelantado (diferir)» en el menú de cada línea.</div>''', L=L)
    return T('''<section class="isla pan" style="flex:1;min-width:0">
 <div class="sc" style="flex:1">
  <div class="secf"><h3><span class="n">1</span>La factura del proveedor</h3><<drop>><<dup>>
   <div class="g3"><<p>><<d>><<f>></div>
   <div class="g3"><<s>><<n>><div></div></div>
   <button class="lnk" style="align-self:flex-start"><i:ab:14> Más datos: autorización de la SAT y descripción</button>
  </div>
  <div class="secf"><h3><span class="n">2</span>Qué compraste</h3><<l>></div>
  <div class="secf"><h3><span class="n">3</span>IVA y pago</h3>
   <div class="g3"><<m>><div><div class="lb">Crédito fiscal</div><div style="display:flex;align-items:center;gap:10px;padding-top:6px"><span class="tg on"><i></i></span><span style="font-size:13px">Tomar el IVA como crédito</span></div><div class="ay">Si no, el IVA va al costo.</div></div><<c>></div>
  </div>
 </div>
</section>''', drop=drop, dup=dup, l=lineas,
             p=campo2('Proveedor', 'Servicios de Limpieza Ramírez · NIT 7768990-1' if leido else '~Busca por nombre o NIT', True, '' if leido else '¿No está? «Nuevo proveedor» al final de la lista.', L, tg),
             d=campo2('Documento', 'Factura', True, '', L, tg), f=campo2('Fecha', '05/10/2026' if leido else '15/10/2026', True, '', L, tg),
             s=campo2('Serie', 'FACT B' if leido else '~Ej.: FACT A', False, '', L, tg), n=campo2('Número', '1201' if leido else '~Ej.: 88123', True, '', (L + (' err' if err else '')), tg),
             m=campo2('Mes del IVA', 'Octubre 2026 (el de la factura)', False, 'Puedes pasarla a noviembre si llegó tarde.'),
             c=campo2('Forma de pago', 'Al crédito · vence 04/11/2026' if leido else 'Al contado · de la caja chica', True))


def resumen_compra(leido, err=False):
    if not leido:
        cuerpo = '<div class="m2" style="font-size:13px">Sube la factura o escribe las líneas: aquí ves la base, el IVA y lo que se le debe al proveedor antes de registrar.</div>'
        btn = '<button class="btn p" style="opacity:.55">Registrar compra</button>'
    else:
        cuerpo = '<div class="cmp"><div class="fr"><span>Base</span><span class="num">Q 3,000.00</span></div><div class="fr"><span>IVA 12 % (crédito)</span><span class="num">Q 360.00</span></div><div class="fr t"><span>Total</span><span class="num">Q 3,360.00</span></div><div class="fr"><span>Retención ISR 5 %</span><span class="num">− Q 150.00</span></div><div class="fr" style="font-weight:700"><span style="color:#0F172A">Se le debe al proveedor</span><span class="num">Q 3,210.00</span></div></div>' + T('<div class="pn" style="margin-top:4px"><div class="mini">Al registrar</div><div style="font-size:12.5px;line-height:1.5">Queda en el libro (gastos de limpieza contra proveedores) y en el libro de compras de octubre. Se paga después en «Pagar a proveedor».</div></div>')
        btn = '<button class="btn p"><i:check:15>Registrar · Q 3,360.00</button>' if not err else '<button class="btn p" style="opacity:.55"><i:check:15>Registrar · Q 3,360.00</button>'
    return T('''<aside class="isla pan" style="width:340px;flex:0 0 auto">
 <div class="ph2"><i:ojo:17><b style="font-size:15px;flex:1">Así queda</b></div>
 <div class="sc" style="flex:1;padding:14px 18px;display:flex;flex-direction:column;gap:10px"><<c>></div>
 <div class="pf"><button class="btn g">Cancelar</button><span style="flex:1"></span><<b>></div>
</aside>''', c=cuerpo, b=btn)


cab_c = head('Registrar compra', 'Una factura de un proveedor: su IVA, su retención y lo que se le debe', '<span class="selp"><i:edif:14>ArgosNet<i:ab:13></span>', 'Ayuda: registrar compra')
cuerpo_c = estado('p', ['vacio', 'leido', 'error'], {
    'vacio': cab_c + '<div style="flex:1;min-height:0;display:flex;gap:12px">' + form_compra(False) + resumen_compra(False) + '</div>',
    'leido': cab_c + '<div style="flex:1;min-height:0;display:flex;gap:12px">' + form_compra(True) + resumen_compra(True) + '</div>',
    'error': cab_c + '<div style="flex:1;min-height:0;display:flex;gap:12px">' + form_compra(True, True) + resumen_compra(True, True) + '</div>'})
tablero('Aud1216RegistrarCompra.dc.html',
        'Auditoría 16 dic · Registrar compra en tres secciones (la factura, qué compraste, IVA y pago), el XML o la foto primero, mes del IVA como lista, «Más datos» plegado y «Así queda» con el botón y el monto; factura repetida en el mismo campo (estado {"p":"vacio"|"leido"|"error"})',
        shell2('fin', ['Finanzas', 'Compras y gastos', 'Registrar compra'], cuerpo_c, nota('Estados', 'p', [('vacio', 'Vacío'), ('leido', 'Leído del XML'), ('error', 'Ya registrada')], 'left:124px;bottom:24px;width:260px')),
        tlogic({'p': (['vacio', 'leido', 'error'], 'leido')}), css=CSS_A)

mc1 = T('''<div style="display:{{p.1.v}};flex-direction:column;gap:10px">
 <div class="drop" style="background:#F0F9FF;border-color:#7DD3FC"><span class="ico cy"><i:check:18></span><div style="flex:1;min-width:0"><b>Leído del XML</b><div class="m2">FACT B-1201 · revisa y sigue</div></div></div>
 <<p>><<f>><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><<s>><<n>></div>
</div>''', p=campo2('Proveedor', 'Servicios de Limpieza Ramírez', True, '', 'leido'), f=campo2('Fecha', '05/10/2026', True, '', 'leido'), s=campo2('Serie', 'FACT B', False, '', 'leido'), n=campo2('Número', '1201', True, '', 'leido'))
mc2 = T('''<div style="display:{{p.2.v}};flex-direction:column;gap:10px">
 <div class="mcd"><div class="ml"><div style="display:flex;gap:8px"><b style="flex:1">Limpieza de oficinas (octubre)</b><b class="num">Q 3,360.00</b></div><span class="m2">Servicio · Gastos de limpieza</span></div></div>
 <button class="btn o" style="justify-content:center"><i:mas1:15>Agregar línea</button>
</div>''')
mc3 = T('''<div style="display:{{p.3.v}};flex-direction:column;gap:10px">
 <<m>><<c>>
 <div class="mcd" style="padding:14px"><div class="mini">Así queda</div><div class="cmp" style="margin-top:8px"><div class="fr"><span>Base</span><span class="num">Q 3,000.00</span></div><div class="fr"><span>IVA</span><span class="num">Q 360.00</span></div><div class="fr"><span>Retención ISR</span><span class="num">− Q 150.00</span></div><div class="fr t"><span>Se le debe</span><span class="num">Q 3,210.00</span></div></div></div>
</div>''', m=campo2('Mes del IVA', 'Octubre 2026'), c=campo2('Forma de pago', 'Al crédito · vence 04/11/2026', True))
mtop_c = T('<div style="flex:0 0 auto"><<t>><div style="padding:0 14px 10px"><div class="prog5"><i class="{{pr.1}}"></i><i class="{{pr.2}}"></i><i class="{{pr.3}}"></i></div></div></div>', t=mtop('Registrar compra', '{{msub}}', TEMA_HINT))
macc_c = T('''<div class="cacc" style="display:{{p.1.v}}"><button class="btn p">Seguir<i:der:15></button></div>
<div class="cacc" style="display:{{p.2.v}}"><button class="btn o"><i:izq:16></button><button class="btn p">Seguir<i:der:15></button></div>
<div class="cacc" style="display:{{p.3.v}}"><button class="btn o"><i:izq:16></button><button class="btn p"><i:check:16>Registrar · Q 3,360.00</button></div>''')
tablero('Aud1216RegistrarCompraMovil.dc.html',
        'Auditoría 16 dic · Registrar compra en el teléfono, en 3 pasos (la factura, qué compraste, IVA y pago con «Así queda») y la acción fija con el monto (estado {"p":"1"|"2"|"3"})',
        mfr(mtop_c, mc1 + mc2 + mc3, macc_c, 'mas'),
        tlogic({'p': (['1', '2', '3'], '1')}, None, "const p = Number(st.p || 1); out.msub = ['', 'Paso 1 de 3 · La factura', 'Paso 2 de 3 · Qué compraste', 'Paso 3 de 3 · IVA y pago'][p]; out.pr = {}; [1, 2, 3].forEach((i) => { out.pr[i] = i < p ? 'ok' : (i === p ? 'on' : ''); });"),
        css=CSS_A, movil=True)


# =====================================================================================
# 5 · LISTAS: CARGA, ACTUALIZACIÓN Y PAGINACIÓN (pedido del PM del 16 dic)
# =====================================================================================
# Hoy: la primera carga deja la pantalla en blanco; al cambiar de pestaña o filtro quedan los datos viejos con una línea
# de 2 px casi invisible o, peor, «Ningún cliente coincide» mientras todavía carga; el tamaño de página es fijo por
# lista (25, 50, 100 o 200) y no se puede cambiar; un error al pedir la siguiente página borra lo que se veía.
CSS_L = '''
.prog{height:3px;background:#E0E7FF;overflow:hidden;position:relative;flex:0 0 auto}
.prog i{position:absolute;top:0;bottom:0;left:20%;width:35%;background:#4F46E5;border-radius:99px}
.osc .prog{background:#1E2440}.osc .prog i{background:#818CF8}
.sk{display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,#EEF0F5,#F6F7FA,#EEF0F5)}
.sk.c{height:20px;width:80px;border-radius:999px}
.osc .sk{background:#1E2638}
.atn{opacity:.45;filter:saturate(.6);pointer-events:none}
.actu{position:absolute;left:50%;top:14px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;background:#0F172A;color:#F8FAFC;border-radius:999px;padding:6px 14px;font-size:12.5px;font-weight:600;z-index:3;box-shadow:0 8px 20px rgba(15,23,42,.25);white-space:nowrap}
.osc .actu{background:#E2E8F0;color:#0F172A}
.rueda{width:12px;height:12px;border-radius:999px;border:2px solid currentColor;border-right-color:transparent;display:inline-block}
.pag{display:flex;align-items:center;gap:10px;padding:10px 18px;border-top:1px solid #F1F5F9;font-size:12.5px;color:#64748B;flex:0 0 auto}
.osc .pag{border-color:#1A2235;color:#94A3B8}
.tam{display:inline-flex;background:#F1F5F9;border-radius:9px;padding:2px;gap:2px}
.tam span{font-size:12px;font-weight:600;padding:3px 9px;border-radius:7px;color:#64748B}
.tam span.on{background:#fff;color:#0F172A;box-shadow:0 1px 2px rgba(15,23,42,.12)}
.osc .tam{background:#0F1424}.osc .tam span.on{background:#1E2638;color:#E2E8F0}
'''
FAC = [('Hotel Posada del Valle', 'Factura manual · Router Wi-Fi · vence 20 oct', 'FAC-A 004601', 'Q 3,360.00', ('wa', 'reloj', 'Pendiente')),
       ('Comercial El Progreso, S.A.', 'Agosto 2026 · vence 10 ago', 'FAC-A 004588', 'Q 0.00', ('ne', 'nc', 'Acreditada')),
       ('Heidy Johana Velásquez', 'Octubre 2026 · vence 20 oct', 'FAC-A 004512', 'Q 0.00', ('ok', 'check', 'Pagada')),
       ('Rosa Méndez', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004513', 'Q 200.00', ('er', 'alerta', 'Vencida')),
       ('Ferretería El Clavo', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004514', 'Q 450.00', ('er', 'alerta', 'Vencida')),
       ('Marta Xicará', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004515', 'Q 0.00', ('ok', 'check', 'Pagada')),
       ('Luis Coc', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004516', 'Q 175.00', ('wa', 'reloj', 'Pendiente')),
       ('Colegio Belén', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004517', 'Q 450.00', ('wa', 'reloj', 'Pendiente')),
       ('Aura Batz', 'Noviembre 2026 · vence 10 nov', 'FAC-A 004518', 'Q 0.00', ('ok', 'check', 'Pagada'))]
CL2 = 'minmax(0,1.7fr) 130px 120px 130px 40px'
fil_d = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>;min-height:44px"><div style="min-width:0"><b class="el" style="display:block"><<a>></b><span class="m2 el" style="display:block"><<b>></span></div><span class="mono" style="font-size:12.5px"><<n>></span><b class="num" style="text-align:right"><<m>></b><span><<e>></span><span class="ib"><i:mas:16></span></div>', c=CL2, a=a, b=b, n=n, m=m, e=est(*e)) for a, b, n, m, e in FAC)
fil_d7 = fil_d.split('</div><div class="tr"')
fil_d7 = '</div><div class="tr"'.join(fil_d7[:7]) + '</div>'
fil_sk = ''.join(T('<div class="tr" style="grid-template-columns:<<c>>;min-height:44px"><div style="display:flex;flex-direction:column;gap:6px"><span class="sk" style="width:<<w>>%"></span><span class="sk" style="width:<<v>>%;height:9px"></span></div><span class="sk" style="width:80%"></span><span class="sk" style="width:70%;margin-left:auto"></span><span class="sk c"></span><span></span></div>', c=CL2, w=50 + (i * 13) % 35, v=35 + (i * 7) % 30) for i in range(9))


def pag(tam='50', texto='Mostrando <b class="num">51–100</b> de <b class="num">1,284</b>', ant=True, sig=True):
    t = ''.join('<span class="%s">%s</span>' % ('on' if x == tam else '', x) for x in ('25', '50', '100'))
    return T('<div class="pag"><span>Ver</span><span class="tam"><<t>></span><span style="flex:1"><<x>></span><button class="btn o sm" style="<<a>>"><i:izq:14>Anterior</button><button class="btn o sm" style="<<s>>">Siguiente<i:der:14></button></div>',
             t=t, x=texto, a='' if ant else 'opacity:.45', s='' if sig else 'opacity:.45')


def caja_lista(cuerpo, tab='todas', barra=False, pie='', filtro='Cliente, número, servicio o NIT…'):
    sg = seg('tb', [('todas', 'Todas', None, '1,284'), ('pen', 'Pendientes', None, '212'), ('ven', 'Vencidas', 'alerta', '64', 'rj'), ('pag', 'Pagadas', None, '980')])
    sg = sg.replace('{{tb.%s.cls}}' % tab, 'on')
    for k in ('todas', 'pen', 'ven', 'pag'):
        sg = sg.replace('{{tb.%s.cls}}' % k, '')
    return T('<section class="isla pan" style="flex:1;min-width:0"><div style="padding:12px 18px 10px"><<sg>></div>'
             '<div style="display:flex;gap:8px;padding:0 18px 12px"><span class="busca" style="flex:1"><i:bus:15><<f>></span><span class="selp"><i:cal:14>Todos los periodos<i:ab:13></span><span class="selp"><i:filtro:14>Más filtros<i:ab:13></span></div>'
             '<<b>><div class="lh" style="grid-template-columns:<<c>>"><span>Cliente y concepto</span><span>Número</span><span style="text-align:right">Saldo</span><span>Estado</span><span></span></div>'
             '<div class="sc" style="flex:1;position:relative"><<x>></div><<p>></section>',
             sg=sg, f=filtro, c=CL2, b='<div class="prog"><i></i></div>' if barra else '', x=cuerpo, p=pie)


def centro(ico_cls, ico, tit, txt, boton):
    return T('<div style="height:100%;min-height:300px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:40px;text-align:center"><span class="ico <<c>>"><i:<<i>>:18></span><b><<t>></b><span class="m2" style="max-width:420px"><<x>></span><<b>></div>', c=ico_cls, i=ico, t=tit, x=txt, b=boton)


L_EST = {
    'inicial': caja_lista(fil_sk, pie=pag(texto='Cargando facturas…', ant=False, sig=False)),
    'actualizando': caja_lista('<span class="actu" role="status"><span class="rueda"></span>Actualizando: Vencidas…</span><div class="atn">' + fil_d + '</div>', tab='ven', barra=True,
                               pie=pag(texto='Se están trayendo las vencidas', ant=False, sig=False)),
    'datos': caja_lista(fil_d, pie=pag()),
    'sintotal': caja_lista(fil_d, pie=pag(texto='Página 3 · <b class="num">50</b> facturas · hay más')),
    'errorpag': caja_lista(fil_d7 + T('<div style="margin:12px 18px" class="av2 er"><span class="ai" style="background:#FEE2E2"><i:alerta:14></span><div style="flex:1;min-width:0"><b>No se pudo traer la página siguiente.</b> Lo de arriba sigue siendo válido. El servidor dijo: «Tiempo de espera agotado».</div><button class="btn o sm"><i:refresh:14>Reintentar</button></div>'), pie=pag()),
    'vaciofiltro': caja_lista(centro('ne', 'filtro', 'Ninguna factura con estos filtros', 'Hay 1,284 facturas en total; «Vencidas» y «Rosa M» juntas no dejan ninguna.', '<button class="btn o sm"><i:x:14>Quitar filtros</button>'), tab='ven', filtro='Rosa M'),
    'vacio': caja_lista(centro('nf', 'fac', 'Todavía no hay facturas', 'Se emiten solas cuando empieza el periodo de cada servicio. También puedes crear una a mano.', '<button class="btn p sm"><i:mas1:14>Nueva factura</button>')),
    'errorinicial': caja_lista(centro('er', 'alerta', 'No se pudieron leer las facturas', 'El servidor dijo: «Tiempo de espera agotado». No mostramos totales hasta poder leerlas.', '<button class="btn p sm"><i:refresh:14>Reintentar</button>')),
}
IDS_L = list(L_EST)
cuerpo_l = head('Facturas', 'Patrón único de listas: carga, actualización y paginación', TEMA_HINT, 'Ayuda: listas') + estado('s', IDS_L, L_EST)
tablero('Aud1216Listas.dc.html',
        'Auditoría 16 dic · Patrón único de listas (pedido del PM): esqueleto del alto de la fila en la carga inicial, barra fina y datos atenuados con «Actualizando…» al cambiar de vista o filtro, «Ver 25 / 50 / 100» recordado por usuario y lista, «Mostrando 51–100 de 1,284» (o «hay más» sin total), Anterior/Siguiente por cursor, error de la página siguiente sin perder lo mostrado, vacío por filtro y vacío de verdad (estado {"s":"inicial"|"actualizando"|"datos"|"sintotal"|"errorpag"|"vaciofiltro"|"vacio"|"errorinicial"}, {"tema":"osc"})',
        shell2('fac', ['Facturación', 'Facturas'], cuerpo_l, nota('Estados', 's', [('inicial', 'Carga inicial'), ('actualizando', 'Actualizando'), ('datos', 'Con total'), ('sintotal', 'Sin total'), ('errorpag', 'Error página'), ('vaciofiltro', 'Vacío por filtro'), ('vacio', 'Vacío'), ('errorinicial', 'Error')], 'left:124px;bottom:24px;width:330px')),
        tlogic({'s': (IDS_L, 'datos')}), css=CSS_A + CSS_L)

MF = ''.join(T('<div class="ml"><div style="display:flex;gap:8px"><b style="flex:1" class="el"><<a>></b><b class="num"><<m>></b></div><div style="display:flex;gap:8px;align-items:center"><span class="m2 el" style="flex:1"><<b>></span><<e>></div></div>', a=a, b=b, m=m, e=est(*e)) for a, b, n, m, e in FAC[:6])
MSK = ''.join('<div class="ml"><div style="display:flex;gap:8px"><span class="sk" style="width:55%"></span><span class="sk" style="width:20%;margin-left:auto"></span></div><div style="display:flex;gap:8px"><span class="sk" style="width:45%;height:9px"></span><span class="sk c" style="margin-left:auto"></span></div></div>' for _ in range(6))
MPAG = T('<div class="pag" style="padding:6px 2px;border:0"><span class="tam"><span>25</span><span class="on">50</span><span>100</span></span><span style="flex:1;text-align:center"><b class="num">51–100</b> de <b class="num">1,284</b></span><button class="ib f" style="width:40px;height:40px;border-radius:999px"><i:izq:16></button><button class="ib f" style="width:40px;height:40px;border-radius:999px"><i:der:16></button></div>')
MSEG = '<div class="segb" style="display:flex"><button class="ts on">Todas <span class="c">1,284</span></button><button class="ts">Pendientes <span class="c">212</span></button><button class="ts">Vencidas <span class="c rj">64</span></button></div>'
MSEG_V = MSEG.replace('ts on', 'ts').replace('<button class="ts">Vencidas', '<button class="ts on">Vencidas')


def mblk(i, cuerpo):
    return T('<div style="display:{{s.<<i>>.v}};flex-direction:column;gap:10px"><<c>></div>', i=i, c=cuerpo)


ml = (mblk('inicial', MSEG + '<div class="mcd">' + MSK + '</div>') +
      mblk('actualizando', MSEG_V + '<div class="mcd" style="position:relative"><div class="prog"><i></i></div><span class="actu" role="status"><span class="rueda"></span>Actualizando…</span><div class="atn">' + MF + '</div></div>') +
      mblk('datos', MSEG + '<div class="mcd">' + MF + '</div>' + MPAG) +
      mblk('errorpag', MSEG + '<div class="mcd">' + MF + '</div>' + T('<div class="av2 er"><span class="ai" style="background:#FEE2E2"><i:alerta:14></span><div style="flex:1;min-width:0"><b>No se pudo traer la página siguiente.</b> Lo de arriba sigue siendo válido.</div><button class="btn o sm">Reintentar</button></div>')) +
      mblk('vaciofiltro', MSEG_V + T('<div class="mcd" style="align-items:center;text-align:center;padding:30px 16px;gap:8px"><span class="ico ne"><i:filtro:18></span><b>Ninguna factura con estos filtros</b><span class="m2">Hay 1,284 en total.</span><button class="btn o sm"><i:x:14>Quitar filtros</button></div>')))
tablero('Aud1216ListasMovil.dc.html',
        'Auditoría 16 dic · Patrón único de listas en el teléfono: esqueleto, barra y «Actualizando…», «25 / 50 / 100» y «51–100 de 1,284» con ‹ ›, error de página sin perder lo mostrado y vacío por filtro (estado {"s":"inicial"|"actualizando"|"datos"|"errorpag"|"vaciofiltro"}, {"tema":"osc"})',
        mfr(mtop('Facturas', 'Facturación', TEMA_HINT), '<span class="busca"><i:bus:15>Cliente, número o NIT…</span>' + ml, '', 'mas'),
        tlogic({'s': (['inicial', 'actualizando', 'datos', 'errorpag', 'vaciofiltro'], 'datos')}), css=CSS_A + CSS_L, movil=True)


# =====================================================================================
# 6 · MENSAJES SEGÚN SU GRAVEDAD (pedido del PM del 16 dic)
# =====================================================================================
# Hoy: 12 avisos dicen solo el título del problema («Conflicto», «Error inesperado») y 51 usan «detail ?? title»,
# así que sin detalle sale la palabra sola; los toasts se van solos aunque el error bloquee la acción.
CSS_M = '''
.msg{display:flex;gap:10px;align-items:flex-start;border-radius:14px;padding:12px 14px;font-size:13px;line-height:1.5;max-width:640px;overflow-wrap:anywhere}
.msg>div{font-weight:400}.msg b{display:block;font-size:13.5px;font-weight:700}
.msg .ai{width:24px;height:24px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.msg.er{background:#FEF2F2;box-shadow:inset 4px 0 0 #EF4444;color:#334155}.msg.er b{color:#0F172A}.msg.er .ai{background:#FEE2E2;color:#B91C1C}
.msg.wa{background:#FFFBEB;box-shadow:inset 4px 0 0 #F59E0B;color:#334155}.msg.wa b{color:#0F172A}.msg.wa .ai{background:#FEF3C7;color:#B45309}
.msg.ok{background:#F0FDF4;box-shadow:inset 4px 0 0 #22C55E;color:#334155}.msg.ok .ai{background:#DCFCE7;color:#15803D}
.osc .msg.er{background:#2A1620;color:#E2E8F0}.osc .msg.er b,.osc .msg.wa b{color:#F8FAFC}.osc .msg.er .ai{background:#3A1F2B;color:#F87171}
.osc .msg.wa{background:#2A2216;color:#E2E8F0}.osc .msg.wa .ai{background:#362D23;color:#FBBF24}
.osc .msg.ok{background:#12291F;color:#E2E8F0}.osc .msg.ok .ai{background:#153431;color:#4ADE80}
.nv{display:grid;grid-template-columns:130px minmax(0,1.9fr) minmax(0,1fr) minmax(0,.8fr);gap:14px;padding:14px 18px;border-top:1px solid #F1F5F9;align-items:start;font-size:12.5px;line-height:1.5}
.nv:first-child{border-top:0}
.nv.h{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#64748B;padding-top:10px;padding-bottom:10px;background:#F8FAFC}
.osc .nv{border-color:#1A2235}.osc .nv.h{background:#0F1524;color:#94A3B8}
.trad{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.6fr);gap:6px 16px;font-size:12.5px}
.trad code{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;background:#F1F5F9;border-radius:5px;padding:1px 5px}
.osc .trad code{background:#1E2638}
'''


def msg(cls, ico, tit, txt, acc=''):
    return T('<div class="msg <<c>>" role="<<r>>"><span class="ai"><i:<<i>>:14></span><div style="flex:1;min-width:0"><b><<t>></b><<x>><<a>></div></div>',
             c=cls, r='alert' if cls == 'er' else 'status', i=ico, t=tit, x=txt, a=(f'<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">{acc}</div>' if acc else ''))


NIVELES = [
    ('1 · Error de un campo', '<div><div class="lb">NIT<span class="req">*</span></div><div class="in err">1234567-9</div><div class="erm"><i:alerta:13>El dígito verificador no cuadra: revisa el último número (debería ser 8).</div></div>',
     'Debajo del campo, en rojo, con qué corregir. El formulario baja hasta el primer campo con error y le pone el foco. Viene de <code>errors[]</code> (422) con su <code>field</code>.',
     'Igual, debajo del campo. El botón principal sigue visible; no se usa toast.'),
    ('2 · Bloquea la acción', msg('er', 'candado', 'No se puede anular: la factura ya tiene un pago aplicado.', 'Primero quita el pago de Q 200.00 (pago #9101) o emite una nota de crédito.', '<button class="btn o sm">Ver el pago</button><button class="btn o sm">Nota de crédito</button>'),
     'Alerta roja con barra, dentro de la tarjeta o del formulario, arriba del botón. Motivo en palabras y la acción para resolverlo. Se queda hasta que se resuelve o se cierra; nunca se va sola. 409, 422 sin campo, 403, sin turno de caja.',
     'Arriba de la acción fija, dentro del contenido (nunca encima del botón). Ancho completo menos 12 px.'),
    ('3 · Error del sistema', msg('er', 'nube', 'No se pudo guardar: no hay conexión con el servidor.', 'Tus cambios siguen aquí. No mostramos saldos ni totales hasta poder leerlos.', '<button class="btn o sm"><i:refresh:13>Reintentar</button>'),
     'En la isla dinámica (acción en curso) o en el área de la lista (lectura), con «Reintentar» y la misma <code>Idempotency-Key</code>. 500, 502, 503, sin red, tiempo agotado.',
     'En la isla, encima de la navegación; o en el área de la lista.'),
    ('4 · Advertencia', msg('wa', 'alerta', 'El pago se registró, pero no se pudo imprimir el recibo.', 'La impresora no respondió. Puedes imprimirlo desde el pago.', '<button class="btn o sm">Imprimir otra vez</button>'),
     'Ámbar. En la isla (después de una acción) o como banner arriba del contenido (algo pendiente de la pantalla). Algo salió a medias, pero lo principal sí se hizo.',
     'En la isla o como banner arriba del contenido.'),
    ('5 · Éxito', idn('<span class="ok"><i:check:15></span><span>Cliente guardado</span><span class="bt o">Deshacer</span>', 'position:static;transform:none;display:inline-flex'),
     'La isla dinámica («Guardado» 2 s, con «Deshacer» 4 s donde se puede) o un toast que se cierra solo a los 4 s. Nunca un aviso que hay que cerrar a mano.',
     'La isla, encima de la navegación.'),
]
filas_nv = '<div class="nv h"><span>Gravedad</span><span>Cómo se ve</span><span>Dónde va · computadora</span><span>Teléfono</span></div>' + ''.join(
    T('<div class="nv"><b style="font-size:13.5px"><<a>></b><div><<b>></div><div class="m2" style="font-size:12.5px"><<c>></div><div class="m2" style="font-size:12.5px"><<d>></div></div>', a=a, b=b, c=c, d=d) for a, b, c, d in NIVELES)
reglas = T('''<div class="pn" style="gap:6px"><div class="mini">Reglas para todos</div>
<div style="font-size:12.5px;line-height:1.55">Ancho máximo 40 rem (640 px) en la computadora y el ancho del contenido en el teléfono · el texto salta de línea, nunca se corta ni se desborda (palabras largas y números también) · contraste AA (título #0F172A, texto #334155 sobre el tinte) · ícono + texto + color · nunca tapa el botón principal ni la acción fija · la isla y los avisos llevan <code>role="status"</code>; los errores que bloquean, <code>role="alert"</code>.</div></div>''')
trad = T('''<div class="pn" style="gap:8px"><div class="mini">Cómo se traduce un <code>problem+json</code></div>
<div class="trad">
<span><code>errors[]</code> con <code>field</code></span><span>Nivel 1: cada mensaje en su campo.</span>
<span><code>type</code> conocido (p. ej. <code>.../conflicto_version</code>)</span><span>Texto propio de la pantalla: «Ana Castillo cambió este cliente a las 10:42. Tus cambios siguen aquí» + «Ver qué cambió».</span>
<span><code>detail</code> en español</span><span>Se muestra tal cual como texto; el título lo pone la pantalla con el verbo: «No se pudo anular la factura».</span>
<span>Solo <code>title</code> («Conflicto», «Error inesperado»)</span><span>Nunca solo: «No se pudo <i>verbo</i>. El servidor no dijo por qué (código 409)» + «Reintentar» o «Avisar a soporte» con el número de petición.</span>
<span>403</span><span>«Tu rol no puede <i>verbo</i>. Pídeselo a un administrador.»</span>
<span>Sin red, 5xx</span><span>Nivel 3 con «Reintentar».</span>
</div></div>''')
guia = head('Mensajes según su gravedad', 'Un solo patrón para errores, advertencias y éxitos en todo el panel', TEMA_HINT, 'Ayuda: mensajes') + T('''
<div style="flex:1;min-height:0;display:flex;gap:12px">
<section class="isla pan" style="flex:2.4;min-width:0"><div class="sc" style="flex:1"><<f>></div></section>
<aside class="isla pan" style="flex:1;min-width:0"><div class="sc" style="flex:1;padding:14px;display:flex;flex-direction:column;gap:12px"><<r>><<t>></div></aside>
</div>''', f=filas_nv, r=reglas, t=trad)

# --- ejemplo real: editar un cliente
BLOQ = msg('er', 'usuarios', 'No se guardó: Ana Castillo cambió a Rosa Méndez a las 10:42, mientras lo editabas.', 'Cambió el teléfono y la zona. Tus cambios siguen en el formulario; revisa los de Ana y vuelve a guardar.', '<button class="btn o sm">Ver qué cambió</button><button class="btn p sm">Usar sus datos y aplicar los míos</button>')
form_cli = T('''<section class="isla pan" style="flex:1;min-width:0">
 <div class="sc" style="flex:1">
  <div class="secf"><h3>Datos generales</h3><<bq>><<an>>
   <div class="g2"><<n>><div><div class="lb">NIT<span class="req">*</span></div><div class="in {{nitc}}">{{nit}}</div><div class="erm" style="display:{{nite}}"><i:alerta:13>El dígito verificador no cuadra: revisa el último número.</div></div></div>
   <div class="g2"><<t>><<c>></div>
  </div>
  <div class="secf"><h3>Ubicación</h3><div class="g2"><<z>><<d>></div></div>
 </div>
</section>''', n=campo2('Nombre', 'Rosa Méndez', True), t=campo2('Teléfono', '5501 2000'), c=campo2('Correo', 'rosa.mendez@correo.gt'), z=campo2('Zona', 'Centro'), d=campo2('Dirección', '3a calle 4-20, zona 1'),
             bq='<div style="display:{{m.bloquea.v}}">' + BLOQ + '</div>', an='<div style="display:{{m.antes.v}};justify-content:flex-end"><span class="b er" style="max-width:220px;overflow:hidden;white-space:nowrap">Conflicto: conflicto_version cl</span></div>')
ISLAS = {
    'campo': idn('<span class="dt" style="background:#EF4444"></span><span>1 campo por corregir</span><span class="bt o">Ir al campo</span><span class="bt p">Guardar</span>'),
    'bloquea': idn('<span class="dt" style="background:#EF4444"></span><span>No se guardó · mira el aviso arriba</span><span class="bt p">Guardar otra vez</span>'),
    'sistema': idn('<span class="er"><i:nube:15></span><span>No se pudo guardar: sin conexión</span><span class="bt p"><i:refresh:13>Reintentar</span>'),
    'advertencia': idn('<span style="color:#FBBF24"><i:alerta:15></span><span>Guardado, pero Iris no se enteró · se reintenta solo</span><span class="bt o">Detalle</span>'),
    'exito': idn('<span class="ok"><i:check:15></span><span>Cliente guardado</span><span class="bt o">Deshacer</span>'),
    'antes': idn('<span class="er"><i:x:15></span><span>Conflicto</span>'),
}
ej = T('<div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;position:relative"><<h>><<f>></div>', h=head('Editar · Rosa Méndez', 'C-000412 · cliente desde 2024', '', 'Ayuda: editar cliente'), f=form_cli)
islas_html = ''.join(T('<div style="display:{{m.<<k>>.v}}"><<i>></div>', k=k, i=v) for k, v in ISLAS.items())
cuerpo_m = estado('m', ['guia'], {'guia': guia}) + T('<div style="display:{{ejV}};flex-direction:column;gap:10px;flex:1;min-height:0"><<e>></div>', e=ej)
JS_M = ("const m = st.m || 'guia'; out.ejV = m === 'guia' ? 'none' : 'flex';"
        " out.nit = m === 'campo' ? '1234567-9' : '1234567-8'; out.nitc = m === 'campo' ? 'err' : ''; out.nite = m === 'campo' ? 'flex' : 'none';")
tablero('Aud1216Mensajes.dc.html',
        'Auditoría 16 dic · Mensajes según su gravedad (pedido del PM): guía de los 5 niveles (campo, bloquea, sistema, advertencia, éxito) con dónde va cada uno, reglas de ancho, salto de línea y contraste, y cómo traducir un problem+json; y el ejemplo «Editar cliente» en cada nivel y como se ve hoy (estado {"m":"guia"|"campo"|"bloquea"|"sistema"|"advertencia"|"exito"|"antes"}, {"tema":"osc"})',
        shell2('dia', ['Clientes', '{{mmig}}'], cuerpo_m, islas_html + nota('Estados', 'm', [('guia', 'Guía'), ('campo', 'Campo'), ('bloquea', 'Bloquea'), ('sistema', 'Sistema'), ('advertencia', 'Advertencia'), ('exito', 'Éxito'), ('antes', 'Hoy')], 'left:124px;bottom:96px;width:300px')),
        tlogic({'m': (['guia', 'campo', 'bloquea', 'sistema', 'advertencia', 'exito', 'antes'], 'guia')}, None, JS_M + " out.mmig = m === 'guia' ? 'Mensajes' : 'Rosa Méndez';"), css=CSS_A + CSS_M)

mm_form = T('''<div class="mcd" style="padding:14px;gap:12px"><div style="display:{{m.bloquea.v}}"><<mb>></div><<n>><div><div class="lb">NIT<span class="req">*</span></div><div class="in {{nitc}}">{{nit}}</div><div class="erm" style="display:{{nite}}"><i:alerta:13>El dígito verificador no cuadra: revisa el último número.</div></div><<t>></div>''', n=campo2('Nombre', 'Rosa Méndez', True), t=campo2('Teléfono', '5501 2000'), mb=msg('er', 'usuarios', 'No se guardó: Ana Castillo cambió a Rosa a las 10:42.', 'Tus cambios siguen aquí. Revisa los de Ana y guarda otra vez.', '<button class="btn o sm">Ver qué cambió</button>'))
MBLOQ = msg('er', 'usuarios', 'No se guardó: Ana Castillo cambió a Rosa a las 10:42.', 'Tus cambios siguen aquí. Revisa los de Ana y guarda otra vez.', '<button class="btn o sm">Ver qué cambió</button>')
MISLAS = {
    'campo': idn('<span class="dt" style="background:#EF4444"></span><span>1 campo por corregir</span><span class="bt p">Ir</span>', cls='m'),
    'bloquea': '',
    'sistema': idn('<span class="er"><i:nube:15></span><span>Sin conexión</span><span class="bt p">Reintentar</span>', cls='m'),
    'advertencia': idn('<span style="color:#FBBF24"><i:alerta:15></span><span>Guardado; Iris aún no</span>', cls='m'),
    'exito': idn('<span class="ok"><i:check:15></span><span>Guardado</span><span class="bt o">Deshacer</span>', cls='m'),
}
mislas = ''.join(T('<div style="display:{{m.<<k>>.v}}"><<i>></div>', k=k, i=v) for k, v in MISLAS.items())
macc_m = T('<div class="cacc" style="bottom:136px"><button class="btn p"><i:check:16>Guardar</button></div>')
tablero('Aud1216MensajesMovil.dc.html',
        'Auditoría 16 dic · Mensajes según su gravedad en el teléfono: error del campo bajo el campo, error que bloquea dentro del contenido arriba de la acción fija, sistema, advertencia y éxito en la isla (estado {"m":"campo"|"bloquea"|"sistema"|"advertencia"|"exito"}, {"tema":"osc"})',
        mfr(mtop('Editar cliente', 'Rosa Méndez', TEMA_HINT), mm_form, mislas, 'cli'),
        tlogic({'m': (['campo', 'bloquea', 'sistema', 'advertencia', 'exito'], 'bloquea')}, None,
               "const m = st.m || 'bloquea'; out.nit = m === 'campo' ? '1234567-9' : '1234567-8'; out.nitc = m === 'campo' ? 'err' : ''; out.nite = m === 'campo' ? 'flex' : 'none';"),
        css=CSS_A + CSS_M, movil=True)


# =====================================================================================
# 7 · AVISOS DE LA ESQUINA (decisión del PM del 16 dic: «unas sí pueden ser vidrio, otros sólido, es según lo que se
# necesite o según la gravedad del mensaje»; propuesta «combinado» de https://claude.ai/artifact/LaQve5kWpU8nAufxkSrVL2)
# =====================================================================================
# Ajuste del PM (16 dic): «también pueden haber sólido, no necesariamente por errores». El estilo sale de la
# importancia (vidrio de rutina, sólido si pide atención, sin cierre solo) y el color de la gravedad.
# Éxito (5 s), información (5 s) y «salió a medias» (8 s, borde ámbar): vidrio de la identidad Horus, ícono en círculo y
# barra de tiempo del color del estado; se pausan con el cursor encima. Error que bloquea: sólido rojo, no se cierra
# solo y trae la acción para resolverlo (además de la alerta dentro de la tarjeta). Máximo 3 apilados; en el teléfono,
# arriba de la navegación.
CSS_V = '''
.pila{position:absolute;right:20px;bottom:20px;width:380px;display:flex;flex-direction:column-reverse;gap:10px;z-index:9}
.pila.m{left:12px;right:12px;width:auto;bottom:84px}
.tv{position:relative;overflow:hidden;display:flex;gap:12px;align-items:flex-start;border-radius:16px;padding:12px 14px 14px;font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}
.tv .cir{flex:0 0 auto;width:34px;height:34px;border-radius:999px;display:flex;align-items:center;justify-content:center}
.tv .t1{display:block;font-weight:700;font-size:14px;padding-right:22px}
.tv .t2{display:block;opacity:.88;margin-top:2px}
.tv .x{position:absolute;top:8px;right:10px;opacity:.6}
.tv .acc{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.tv .tb{position:absolute;left:0;bottom:0;height:3px;border-radius:0 3px 3px 0}
.tv.vi{background:rgba(255,255,255,.72);backdrop-filter:blur(16px) saturate(150%);-webkit-backdrop-filter:blur(16px) saturate(150%);border:1px solid rgba(226,232,240,.9);box-shadow:0 12px 32px rgba(15,20,40,.18);color:#0F172A}
.tv.vi.ok{border-color:rgba(34,197,94,.35)}.tv.vi.ok .cir{background:rgba(34,197,94,.16);color:#15803D}.tv.vi.ok .tb{background:#22C55E}
.tv.vi.in{border-color:rgba(14,165,233,.35)}.tv.vi.in .cir{background:rgba(14,165,233,.16);color:#0369A1}.tv.vi.in .tb{background:#0EA5E9}
.tv.vi.wa{border:1.5px solid #F59E0B}.tv.vi.wa .cir{background:rgba(245,158,11,.18);color:#B45309}.tv.vi.wa .tb{background:#F59E0B}
.tv.so{color:#fff}.tv.so.er{background:#B91C1C;box-shadow:0 14px 34px rgba(127,29,29,.35)}.tv.so.ok{background:#15803D;box-shadow:0 14px 34px rgba(20,83,45,.35)}
.tv.so.wa{background:#B45309;box-shadow:0 14px 34px rgba(120,53,15,.35)}.tv.so.in{background:#0369A1;box-shadow:0 14px 34px rgba(12,74,110,.35)}
.tv.so .cir{background:rgba(255,255,255,.18);color:#fff}
.tv.so .btn{background:rgba(255,255,255,.16);color:#fff;border-color:rgba(255,255,255,.35)}
.tv.so .btn.pv{background:#fff;border-color:#fff}.tv.so.er .pv{color:#991B1B}.tv.so.ok .pv{color:#14532D}.tv.so.wa .pv{color:#78350F}.tv.so.in .pv{color:#0C4A6E}
.tv.vi .btn.pv{color:#fff;border-color:transparent}.tv.vi.ok .pv{background:#15803D}.tv.vi.wa .pv{background:#B45309}.tv.vi.in .pv{background:#0369A1}
.osc .tv.vi{background:rgba(20,26,34,.72);border-color:rgba(37,45,58,.9);color:#E7EAF3;box-shadow:0 12px 32px rgba(0,0,0,.45)}
.osc .tv.vi.ok .cir{color:#4ADE80}.osc .tv.vi.in .cir{color:#38BDF8}.osc .tv.vi.wa .cir{color:#FBBF24}.osc .tv.vi.wa{border-color:#FBBF24}

.leyenda{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.leyenda .pn b{font-size:13.5px}
'''


def tv(tipo, ico, t1, t2, acc='', tiempo=None, pct=60):
    if tipo.startswith('so'):
        cls = 'so ' + (tipo.split('-')[1] if '-' in tipo else 'er')
    else:
        cls = 'vi ' + tipo
    return T('<div class="tv <<c>>" role="<<r>>"><span class="cir"><i:<<i>>:17></span><div style="flex:1;min-width:0"><span class="t1"><<a>></span><span class="t2"><<b>></span><<acc>></div><span class="x"><i:cerrar:14></span><<tb>></div>',
             c=cls, r='alert' if tipo in ('so', 'so-er') else 'status', i=ico, a=t1, b=t2,
             acc=(f'<div class="acc">{acc}</div>' if acc else ''), tb=(f'<span class="tb" style="width:{pct}%"></span>' if tiempo else ''))


V_OK = tv('ok', 'check', 'Cobro registrado', 'R-009581 · Q 400.00 · Rosa Méndez', '<button class="btn sm pv">Ver recibo</button>', 5, 62)
V_IN = tv('in', 'info', 'La lista se actualizó', 'Llegaron 3 comprobantes nuevos por revisar.', '', 5, 35)
V_WA = tv('wa', 'alerta', 'Se cobró, pero no se imprimió el recibo', 'La impresora POS no respondió. El cobro sí quedó registrado.', '<button class="btn sm pv"><i:imp:13>Imprimir otra vez</button>', 8, 80)
V_ER = tv('so', 'candado', 'No se pudo anular la factura FAC-A 004512', 'Tiene un pago aplicado de Q 200.00 (pago #9101). Quita el pago o emite una nota de crédito.', '<button class="btn sm pv">Ver el pago</button><button class="btn sm">Nota de crédito</button>')
V_SOK = tv('so-ok', 'check', 'Caja cerrada y cuadrada', 'Caja Central · turno #41 · contado Q 4,820.00, diferencia Q 0.00.', '<button class="btn sm pv"><i:imp:13>Imprimir corte</button><button class="btn sm">Depositar</button>')
V_SWA = tv('so-wa', 'reloj', 'Tu turno de caja vence en 10 min', 'Caja Central · cierra a las 18:00. Después no podrás cobrar en ella.', '<button class="btn sm pv">Cerrar caja ahora</button><button class="btn sm">Pedir más tiempo</button>')
V_SIN = tv('so-in', 'refresh', 'Hay una versión nueva del panel', 'Guarda lo que estés haciendo y recarga para usarla.', '<button class="btn sm pv">Recargar</button>')
V_MAS = T('<div style="align-self:flex-end;font-size:12px;font-weight:600;color:#64748B;background:rgba(255,255,255,.8);border-radius:999px;padding:3px 10px">+ 2 avisos más · se muestran al cerrar estos</div>')

leyenda = T('''<div class="leyenda">
 <div class="pn"><b>Éxito · vidrio</b><span class="m2">Verde. Se va a los 5 s. Se pausa con el cursor encima.</span></div>
 <div class="pn"><b>Información · vidrio</b><span class="m2">Celeste. 5 s. Algo que pasó y no pide nada.</span></div>
 <div class="pn"><b>Salió a medias · vidrio</b><span class="m2">Borde ámbar. 8 s. Lo principal sí se hizo; trae la acción que falta.</span></div>
 <div class="pn"><b>Importante · sólido</b><span class="m2">Del color de su gravedad (verde, celeste, ámbar o rojo). No se cierra solo. El error que bloquea siempre es sólido rojo y va además la alerta en la tarjeta.</span></div>
</div>''')
fondo_v = caja_lista(fil_d, pie=pag())
cuerpo_v = head('Avisos de la esquina', 'El estilo por la importancia (vidrio de rutina, sólido si pide atención) y el color por la gravedad (decisión del PM, 16 dic)', TEMA_HINT, 'Ayuda: avisos') + leyenda + fondo_v
PILAS = {
    'todos': V_OK + V_IN + V_WA,
    'error': V_ER + V_OK,
    'medias': V_WA,
    'exito': V_OK,
    'pila': V_IN + V_OK + V_WA + V_MAS,
    'importantes': V_SOK + V_SWA + V_ER,
    'info': V_SIN + V_IN,
}
pilas = ''.join(T('<div class="pila" style="display:{{a.<<k>>.v}}"><<p>></div>', k=k, p=v) for k, v in PILAS.items())
tablero('Aud1216Avisos.dc.html',
        'Auditoría 16 dic · Avisos de la esquina (decisión del PM del 16 dic, «combinado» con «Importante»): el estilo por la importancia (vidrio de rutina con barra de tiempo: éxito 5 s, información 5 s, a medias 8 s con borde ámbar; sólido para lo que pide atención, que no se cierra solo) y el color por la gravedad, con el botón principal del color de su gravedad; el error que bloquea siempre sólido rojo; máximo 3 apilados (estado {"a":"todos"|"error"|"medias"|"exito"|"pila"|"importantes"|"info"}, {"tema":"osc"})',
        shell2('fac', ['Facturación', 'Facturas'], cuerpo_v, pilas + nota('Estados', 'a', [('todos', 'Los tres de vidrio'), ('error', 'Bloquea'), ('medias', 'A medias'), ('exito', 'Éxito'), ('pila', 'Más de 3'), ('importantes', 'Sólidos'), ('info', 'Información')], 'left:124px;bottom:24px;width:320px')),
        tlogic({'a': (list(PILAS), 'todos')}), css=CSS_A + CSS_L + CSS_M + CSS_V)

MV = {'todos': V_OK + V_WA, 'error': V_ER, 'medias': V_WA, 'exito': V_OK, 'importantes': V_SOK + V_SWA}
mpilas = ''.join(T('<div class="pila m" style="display:{{a.<<k>>.v}}"><<p>></div>', k=k, p=v) for k, v in MV.items())
tablero('Aud1216AvisosMovil.dc.html',
        'Auditoría 16 dic · Avisos en el teléfono: a lo ancho, arriba de la navegación, vidrio o sólido según la importancia y del color de su gravedad, máximo 3 (estado {"a":"todos"|"error"|"medias"|"exito"|"importantes"}, {"tema":"osc"})',
        mfr(mtop('Facturas', 'Facturación', TEMA_HINT), '<span class="busca"><i:bus:15>Cliente, número o NIT…</span>' + MSEG + '<div class="mcd">' + MF + '</div>', '', 'mas', mpilas),
        tlogic({'a': (list(MV), 'todos')}), css=CSS_A + CSS_L + CSS_M + CSS_V, movil=True)


# =====================================================================================
# canvas.json: página «Auditoría de pantallas 16 dic (por aprobar)»
# =====================================================================================
def registrar_canvas():
    ruta = os.path.join(SALIDA, 'canvas.json')
    if not os.path.exists(ruta):
        return
    with open(ruta) as f:
        d = json.load(f)
    d['pages'] = [p_ for p_ in d['pages'] if p_.get('id') != 'auditoria_1216'] + [{'id': 'auditoria_1216', 'name': 'Auditoría de pantallas 16 dic (por aprobar)'}]
    escritorio = [b for b in BOARDS if not b[2]]
    for i, (fn, titulo, _m) in enumerate(escritorio):
        d['boards'][fn] = {'expand': 'fill', 'h': 900, 'is_interactive': True, 'page': 'auditoria_1216', 'title': titulo, 'w': 1280, 'x': 0, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    moviles = [b for b in BOARDS if b[2]]
    for i, (fn, titulo, _m) in enumerate(moviles):
        d['boards'][fn] = {'expand': 'fill', 'h': 844, 'is_interactive': True, 'page': 'auditoria_1216', 'title': titulo, 'w': 390, 'x': 1360, 'y': i * 1000}
        if fn not in d['order']:
            d['order'].append(fn)
    with open(ruta, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


registrar_canvas()
print('listo:', len(BOARDS), 'tableros')
