/* NachoVuela — versión simple (dic-2026)
   ------------------------------------------------------------------
   Reemplaza a la terminal 3D. Dos pantallas:
     · Mi viaje: calendario de la ida o de la vuelta (se elige arriba), día
       por día, con los vuelos relevados y el efectivo de Google Flights.
     · Destinos: todas las rutas en una tabla, con el mes entero en una tira.
   Lee los mismos JSON que publica el motor (data/*.json) y engine/config.json.
   No depende de app.js. */
(() => {
'use strict';

/* Misma clave que la app de siempre (sha256). Para cambiarla:
   python3 -c "import hashlib; print(hashlib.sha256('NUEVA'.encode()).hexdigest())" */
const PIN_HASH = '893993ca8c030d8316e3f50e4675e69473a1ca8f87d4e38e5843d04d43727fcb';
const SEL_KEY = 'nv_sel_v2';   // v2 (9-dic): ida/vuelta como dos calendarios
const MES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const MES_L = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const DOW = ['dom','lun','mar','mié','jue','vie','sáb'];
const AEROL = {AA:'American',AR:'Aerolíneas',AV:'Avianca',CM:'Copa',OB:'Boliviana',G3:'GOL',
  LA:'LATAM',DM:'Arajet',UA:'United',DL:'Delta',IB:'Iberia',UX:'Air Europa',AF:'Air France',
  KL:'KLM',TP:'TAP',AZ:'ITA',ET:'Ethiopian',H2:'Sky',JA:'JetSMART'};

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtN = n => Math.round(n).toLocaleString('es-AR');
const fmtK = n => (n / 1000).toLocaleString('es-AR', {maximumFractionDigits: 1}) + 'k';
const fmtUSD = n => 'US$ ' + Math.round(n).toLocaleString('es-AR');
const aerol = c => esc(AEROL[c] || c);
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const partes = iso => iso.split('-').map(Number);
function fechaCorta(iso){ const [y,m,d] = partes(iso); const w = new Date(y,m-1,d).getDay(); return `${DOW[w]} ${d} ${MES[m-1]}`; }
function mesLargo(ym){ const [y,m] = partes(ym); return `${MES_L[m-1]} ${y}`; }
function noches(a, b){ const [y1,m1,d1] = partes(a), [y2,m2,d2] = partes(b); return Math.round((Date.UTC(y2,m2-1,d2) - Date.UTC(y1,m1-1,d1)) / 864e5); }
function hace(iso){
  if(!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if(s < 90) return 'recién';
  if(s < 3600) return `hace ${Math.round(s/60)} min`;
  if(s < 86400) return `hace ${Math.round(s/3600)} h`;
  const d = Math.round(s/86400); return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}
const horas = iso => iso ? (Date.now() - new Date(iso).getTime()) / 36e5 : Infinity;

/* ================= datos ================= */
const S = { d: {}, view: 'viaje', sel: null };

async function cargar(path, intento = 1){
  try{ const r = await fetch(path, {cache: 'no-cache'}); if(r.ok) return await r.json(); }
  catch(e){}
  if(intento < 2){ await new Promise(ok => setTimeout(ok, 800)); return cargar(path, intento + 1); }
  return null;
}
async function cargarTodo(){
  const [latest, busq, meta, config, directos, efectivo] = await Promise.all([
    cargar('data/latest.json'), cargar('data/busqueda.json'), cargar('data/meta.json'),
    cargar('engine/config.json'), cargar('data/directos.json'), cargar('data/efectivo.json')]);
  S.d = {latest, busq, meta, config, directos, efectivo};
}

/* Quiénes viajan (engine/config.json → pasajeros). Los números son el TOTAL
   del grupo. Los chicos de 2 a 11 ocupan asiento y en millas pagan como un
   adulto. Los bebés (menos de 2) van a upa y NO se emiten con millas: Smiles
   avisa al buscar que en las aerolíneas asociadas (todas menos GOL) el pasaje
   del bebé se saca aparte con la aerolínea, con cargos propios (visto el
   9-dic-2026). Suele ser ≈ 10 % de la tarifa en efectivo + tasas (BEBE_PCT,
   estimado): por eso el total en millas es solo de los asientos y el bebé va
   aparte, en dólares. */
const BEBE_PCT = 0.10;
function pax(){
  const p = S.d.config?.pasajeros || {};
  const n = (v, d) => Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : d;
  return {adultos: Math.max(1, n(p.adultos, 2)), ninos: n(p.ninos, 2), bebes: n(p.bebes, 0)};
}
function paxTxt(){
  const p = pax(); const b = [`${p.adultos} ${p.adultos === 1 ? 'adulto' : 'adultos'}`];
  if(p.ninos) b.push(`${p.ninos} ${p.ninos === 1 ? 'nena' : 'chicos'}`);
  if(p.bebes) b.push(`${p.bebes} ${p.bebes === 1 ? 'bebé' : 'bebés'}`);
  return b.length > 1 ? b.slice(0,-1).join(', ') + ' y ' + b.at(-1) : b[0];
}
const paxN = () => { const p = pax(); return p.adultos + p.ninos + p.bebes; };
/* Asientos que hacen falta: los bebés van a upa. */
const asientosN = () => { const p = pax(); return p.adultos + p.ninos; };
/* Millas del grupo: un pasaje por asiento (los bebés van aparte, en efectivo). */
const millasGrupo = porPersona => porPersona * asientosN();
/* Efectivo del grupo: un pasaje por asiento + los bebés (≈ BEBE_PCT de la tarifa). */
const usdGrupo = porPersona => porPersona * asientosN() + pax().bebes * porPersona * BEBE_PCT;
const bebeNombre = () => pax().bebes === 1 ? 'la bebé' : `los ${pax().bebes} bebés`;
/* "+ la bebé a upa: aparte con la aerolínea, ≈ US$ 43" (usdRef = tarifa en efectivo de ese día, si hay) */
function bebeTxt(usdRef){
  const p = pax(); if(!p.bebes) return '';
  return `+ ${bebeNombre()} a upa: se ${p.bebes === 1 ? 'saca' : 'sacan'} aparte con la aerolínea${usdRef ? `, ≈ ${fmtUSD(p.bebes * usdRef * BEBE_PCT)}` : ''} <small>(≈ ${Math.round(BEBE_PCT * 100)} % de la tarifa en efectivo + tasas)</small>`;
}
/* "5 asientos × 199.600 (4 adultos + la nena) + la bebé aparte…" */
function desgloseGrupo(porPersona, usdRef){
  const p = pax(), as = asientosN();
  const quienes = `${p.adultos} ${p.adultos === 1 ? 'adulto' : 'adultos'}${p.ninos ? ` + ${p.ninos === 1 ? 'la nena' : p.ninos + ' chicos'}` : ''}`;
  return `${as} ${as === 1 ? 'asiento' : 'asientos'} × ${fmtN(porPersona)} <small>(${quienes})</small>${p.bebes ? ' ' + bebeTxt(usdRef) : ''}`;
}
/* Para cuántos asientos se buscó el relevamiento vuelo por vuelo. */
const relevadoPara = () => S.d.directos?.asientos_necesarios || 1;
const relevadoOk = () => relevadoPara() >= asientosN();
/* Lo que te cuesta una milla en dólares (precio de compra en pesos / MEP). */
const usdMilla = () => S.d.meta?.valor_milla_usd || S.d.busq?.valor_milla_usd || 0;

/* ---- catálogo de destinos ---- */
function destinos(){
  const out = {};
  for(const [k, d] of Object.entries(S.d.busq?.destinos || {}))
    out[k] = {key: k, nombre: d.nombre, emoji: d.emoji || '', origen: d.origen,
              aeropuertos: (d.aeropuertos || []).map(a => a.code), ciudades: Object.fromEntries((d.aeropuertos || []).map(a => [a.code, a.ciudad])),
              meses: new Set(Object.keys(d.meses || {}))};
  for(const r of S.d.latest?.resultados || []){
    const o = out[r.destino_key] ||= {key: r.destino_key, nombre: r.destino_nombre, emoji: r.destino_emoji || '',
      origen: r.origen, aeropuertos: [], ciudades: {}, meses: new Set(), soloRadar: true};
    if(!o.aeropuertos.includes(r.aeropuerto)) o.aeropuertos.push(r.aeropuerto);
    o.ciudades[r.aeropuerto] ||= r.aeropuerto_ciudad;
    o.meses.add(r.ym);
  }
  return out;
}
function rutaLatest(dest, ap, ym){
  return (S.d.latest?.resultados || []).find(r => r.destino_key === dest && r.aeropuerto === ap && r.ym === ym);
}
function origenDe(dest, ap, ym){
  return S.d.busq?.destinos?.[dest]?.origen || rutaLatest(dest, ap, ym)?.origen
    || (S.d.latest?.resultados || []).find(r => r.destino_key === dest)?.origen || 'EZE';
}

/* Ida de un mes: {d -> millas}. Primero el buscador (trae todos los
   aeropuertos), si no el radar. Devuelve también de cuándo es el dato. */
function ida(dest, ap, ym){
  const b = S.d.busq?.destinos?.[dest]?.meses?.[ym];
  const r = rutaLatest(dest, ap, ym);
  if(b?.ida?.[ap]?.length){
    const m = {}; for(const x of b.ida[ap]) if(x.mi) m[x.d] = x.mi;
    return {m, gen: b.g_ida, parcial: r?.parcial, esperados: r?.dias_esperados, origen: S.d.busq.destinos[dest].origen};
  }
  if(r){
    const m = {}; for(const x of r.dias || []) if(x.miles) m[x.date] = x.miles;
    return {m, gen: r.consultado, parcial: r.parcial, esperados: r.dias_esperados, origen: r.origen};
  }
  return {m: {}, gen: null, origen: origenDe(dest, ap, ym)};
}
/* Vuelta: junta las listas de todos los meses del destino; si un día aparece
   en dos bloques, gana el consultado más recientemente. */
function vueltas(dest, ap){
  const m = {}, g = {};
  for(const b of Object.values(S.d.busq?.destinos?.[dest]?.meses || {}))
    for(const x of b.vuelta?.[ap] || [])
      if(x.mi && (!m[x.d] || (b.g_vta || '') > (g[x.d] || ''))){ m[x.d] = x.mi; g[x.d] = b.g_vta || ''; }
  const gen = Object.values(g).sort().at(-1) || null;
  return {m, g, gen};
}

/* Relevamientos vuelo por vuelo (a mano en Smiles) y efectivo (Google Flights). */
function tramo(fuente, origen, destino){
  return (fuente?.tramos || []).find(t => t.origen === origen && t.destino === destino) || null;
}
const directosDe = (o, d, iso) => tramo(S.d.directos, o, d)?.dias?.[iso] || null;
const efectivoDe = (o, d, iso) => tramo(S.d.efectivo, o, d)?.dias?.[iso] || null;
/* Con asientos para todo el grupo (si el relevamiento dice cuántos quedaban). */
const alcanza = y => !y.asientos || y.asientos >= asientosN();
function minDirecto(x){ const v = (x?.directos || []).filter(y => y.millas && alcanza(y)); return v.length ? v.reduce((a, b) => a.millas <= b.millas ? a : b) : null; }
/* El más barato del día con lugar para el grupo, directo o con escala. */
function masBaratoDia(x){
  if(!x) return null;
  if(x.mas_barato?.millas) return x.mas_barato;
  const v = [...(x.directos || []).map(y => ({...y, escalas: 0})), ...(x.con_escala || [])].filter(y => y.millas && alcanza(y));
  return v.length ? v.reduce((a, b) => a.millas <= b.millas ? a : b) : null;
}
const abrevCabina = c => ({'Premium Economy': 'PE', 'Ejecutiva': 'J', 'Business': 'J', 'Primera': 'F'})[c] || c;
/* "sale 22:20 → llega 06:45 (+1)" */
const horario = x => x.sale ? esc(`${x.sale}→${x.llega}${x.llega_dia ? '+1' : ''}`) : '';
/* 715 → "11 h 55" */
const hmin = m => `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}`;
const buscadoTxt = () => relevadoPara() > 1 ? `buscado para ${relevadoPara()} asientos` : 'buscado para 1 persona';
function asientosTxt(x){
  if(!x.asientos) return '';
  const n = asientosN(), a = +x.asientos;
  return a < n ? ` <small class="warn">· ${a} asientos, no alcanza</small>`
    : a === n ? ` <small class="warn">· ${a} asientos, justo</small>`
    : ` <small>· ${a} asientos</small>`;
}

/* ================= selección ================= */
function plan(){ return S.d.config?.plan || null; }
function selDesdePlan(){
  const p = plan();
  if(!p) { const ds = Object.values(destinos()); const d = ds[0]; return {dest: d?.key, ap: d?.aeropuertos[0], mes: [...(d?.meses || [])].sort()[0], vuelta: '', vMes: '', tramo: 'ida', modo: 'barato', dia: null}; }
  return {dest: p.destino, ap: p.ida?.destino, mes: p.ida?.mes, vuelta: p.vuelta?.fecha || '',
          vAp: p.vuelta?.origen || p.ida?.destino, vMes: (p.vuelta?.fecha || p.vuelta?.actual?.fecha || p.vuelta?.desde || '').slice(0, 7),
          tramo: p.foco === 'vuelta' ? 'vuelta' : 'ida', modo: 'barato', dia: null};
}
function leerSel(){
  try{ const s = JSON.parse(localStorage.getItem(SEL_KEY) || 'null'); if(s && s.dest) return s; }catch(e){}
  return selDesdePlan();
}
function guardarSel(){ try{ localStorage.setItem(SEL_KEY, JSON.stringify(S.sel)); }catch(e){} }
function esPlan(){ const p = plan(), s = S.sel; return !!p && s.dest === p.destino && s.ap === p.ida?.destino && s.mes === p.ida?.mes; }
/* La vuelta del plan ya está comprada y es la que está elegida. */
function vueltaComprada(){ const p = plan(), s = S.sel; return !!(p?.vuelta?.comprada && p.vuelta.fecha && s.dest === p.destino && s.vuelta === p.vuelta.fecha); }
/* El pasaje de vuelta que ya tenés y querés cambiar (plan.vuelta.actual). */
function vueltaActual(){
  const p = plan(), s = S.sel;
  return p?.vuelta?.actual?.fecha && s.dest === p.destino && (s.vAp || s.ap) === (p.vuelta.origen || p.ida?.destino) ? p.vuelta.actual : null;
}
/* Fechas en las que no podés estar de viaje (plan.evitar): devuelve el motivo. */
function evitarDe(iso){
  for(const e of plan()?.evitar || []) if(e && e.desde && e.hasta && iso >= e.desde && iso <= e.hasta) return e.motivo || 'fechas a evitar';
  return null;
}
/* Arreglar una selección que quedó apuntando a algo que ya no existe. */
function sanear(){
  const ds = destinos(), s = S.sel;
  if(!ds[s.dest]) Object.assign(s, selDesdePlan());
  const d = ds[s.dest]; if(!d) return;
  if(!d.aeropuertos.includes(s.ap)) s.ap = d.aeropuertos[0];
  const meses = [...d.meses].sort();
  if(!meses.includes(s.mes)) s.mes = meses.find(m => m >= hoyISO().slice(0,7)) || meses[0];
  if(!s.vAp || !d.aeropuertos.includes(s.vAp)) s.vAp = s.ap;
  if(s.tramo !== 'vuelta') s.tramo = 'ida';
  if(s.modo !== 'directo') s.modo = 'barato';
}

/* ================= links a Smiles ================= */
function msMediodia(iso){ const [y,m,d] = partes(iso); return String(new Date(y, m-1, d, 12).getTime()); }
function paramsPax(){ const p = pax(); return {adults: String(p.adultos), children: String(p.ninos), infants: String(p.bebes)}; }
function smilesIda(o, d, iso){
  return 'https://www.smiles.com.ar/emission?' + new URLSearchParams({originAirportCode: o, destinationAirportCode: d,
    departureDate: msMediodia(iso), ...paramsPax(), tripType: '2', cabinType: 'all', currencyCode: 'ARS', isFlexibleDateChecked: 'false'});
}
function smilesIdaVuelta(o, d, ida, vta){
  return 'https://www.smiles.com.ar/emission?' + new URLSearchParams({originAirportCode: o, destinationAirportCode: d,
    departureDate: msMediodia(ida), returnDate: msMediodia(vta), ...paramsPax(), tripType: '1', cabinType: 'all', currencyCode: 'ARS', isFlexibleDateChecked: 'false'});
}

/* ================= calendario ================= */
/* Colores por precio dentro del mes: t0 = el mínimo, t1 = hasta +15 %,
   t2 = hasta +60 %, t3 = más caro. Así "verde" siempre quiere decir lo mismo. */
function escala(valores){
  const v = valores.filter(x => x > 0); if(!v.length) return () => 'nada';
  const min = Math.min(...v);
  return x => !x ? 'nada' : x <= min ? 't0' : x <= min * 1.15 ? 't1' : x <= min * 1.6 ? 't2' : 't3';
}
function calendario(ym, celdas, {attr = 'data-dia', sel = null, marca = null, actual = null} = {}){
  const [y, m] = partes(ym);
  const ndias = new Date(y, m, 0).getDate();
  const off = (new Date(y, m-1, 1).getDay() + 6) % 7;
  const tono = escala(Object.values(celdas).map(c => c.v));
  const hoy = hoyISO();
  let h = ['lun','mar','mié','jue','vie','sáb','dom'].map(d => `<div class="cal__dow">${d}</div>`).join('');
  for(let i = 0; i < off; i++) h += '<div class="dia vacio"></div>';
  for(let d = 1; d <= ndias; d++){
    const iso = `${ym}-${String(d).padStart(2,'0')}`;
    const c = celdas[iso] || {};
    const t = tono(c.v);
    const pas = iso < hoy;
    const ev = evitarDe(iso);
    const cls = ['dia', t, pas ? 'pasado' : '', iso === sel ? 'sel' : '', iso === marca ? 'vta' : '', iso === actual ? 'act' : '', ev ? 'evit' : ''].join(' ');
    h += `<button class="${cls}" ${attr}="${iso}" ${(!c.v || pas) ? 'disabled' : ''} title="${fechaCorta(iso)}${c.v ? ' · ' + fmtN(c.v) + ' millas' : ''}${iso === actual ? ' · tu pasaje actual' : ''}${ev ? ' · ' + esc(ev) : ''}">
      <span class="dia__n">${d}</span>${c.star ? '<span class="estrella">★</span>' : ''}
      <span class="dia__p">${c.v ? `<span class="lg">${fmtK(c.v)}</span><span class="sm">${Math.round(c.v / 1000)}</span>` : '—'}</span>
      ${c.x ? `<span class="dia__x">${esc(c.x)}</span>` : ''}</button>`;
  }
  return `<div class="cal">${h}</div>`;
}
const leyenda = extra => `<div class="leyenda"><span class="solo-cel">números en miles de millas</span>
  <span><i style="background:var(--t0)"></i>el más barato del mes</span>
  <span><i style="background:var(--t1)"></i>hasta 15 % más</span>
  <span><i style="background:var(--t2);border:1px solid var(--line)"></i>hasta 60 % más</span>
  <span><i style="background:var(--t3)"></i>caro</span>${extra || ''}</div>`;

/* ================= pantalla: Mi viaje ================= */
/* Un "tramo" es lo que muestra el calendario: la ida (origen → destino) o la
   vuelta (destino → origen). Los dos se dibujan con el mismo código. */
function tramosDelViaje(d){
  const s = S.sel;
  const I = ida(s.dest, s.ap, s.mes);
  const orig = I.origen || d.origen;
  const vAp = s.vAp || s.ap;
  const V = vueltas(s.dest, vAp);
  // meses con algo de vuelta: calendario de Smiles, relevamiento o efectivo
  const dias = [...Object.keys(V.m), ...Object.keys(tramo(S.d.directos, vAp, orig)?.dias || {}), ...Object.keys(tramo(S.d.efectivo, vAp, orig)?.dias || {})];
  const mesesV0 = [...new Set(dias.map(k => k.slice(0, 7)))].sort().filter(m => m >= hoyISO().slice(0, 7));
  // la vuelta no puede ser antes del mes de la ida
  const mesesV = s.mes && mesesV0.some(m => m >= s.mes) ? mesesV0.filter(m => m >= s.mes) : mesesV0;
  if(!mesesV.includes(s.vMes)){
    const act = vueltaActual()?.fecha?.slice(0, 7);
    s.vMes = (s.vuelta && mesesV.includes(s.vuelta.slice(0, 7)) && s.vuelta.slice(0, 7))
      || (act && mesesV.includes(act) && act) || mesesV.find(m => m > s.mes) || mesesV.find(m => m >= s.mes) || mesesV[0] || '';
  }
  const Ti = {id: 'ida', o: orig, d: s.ap, mes: s.mes, cal: I, sel: s.dia, otro: s.vuelta, attr: 'data-dia', meses: [...d.meses].sort().filter(m => m >= hoyISO().slice(0, 7))};
  const Tv = {id: 'vuelta', o: vAp, d: orig, mes: s.vMes, cal: V, sel: s.vuelta, otro: s.dia, attr: 'data-vdia', meses: mesesV};
  return {orig, Ti, Tv};
}

/* Qué vuelo se suma para un día de un tramo, según el modo:
   "Solo directos" → el directo más barato con lugar para todos;
   "Más barato" → lo más barato con lugar para todos (directo o con escala);
   sin relevamiento → el calendario de Smiles (precio para 1, puede no haber lugar). */
function elegirDia(T, iso, modo){
  const dir = directosDe(T.o, T.d, iso);
  const md = minDirecto(dir);
  const mb = relevadoOk() ? masBaratoDia(dir) : null;
  let e = modo === 'directo' ? md : mb || null;
  // mas_barato no trae el número de vuelo: si es directo, lo busco en la lista
  if(e && !e.escalas && !e.vuelo)
    e = (dir?.directos || []).find(x => x.aerolinea === e.aerolinea && x.millas === e.millas && alcanza(x)) || e;
  const cal = T.cal.m[iso] || null;
  const sinDirecto = modo === 'directo' && !md && !!dir;
  // relevado para el grupo y ningún vuelo tenía lugar para todos
  const sinLugar = !e && !!dir && relevadoOk() && !mb;
  const precio = e ? e.millas : (sinDirecto || sinLugar) ? null : cal;
  const que = e ? `${aerol(e.aerolinea)} ${e.escalas ? 'con escala' : 'directo'}` : 'calendario, para 1: puede no haber lugar para todos';
  return {dir, md, mb, e, cal, precio, que, sinDirecto, sinLugar};
}

function vistaViaje(){
  sanear();
  const s = S.sel, ds = destinos(), d = ds[s.dest];
  if(!d) return `<div class="card"><h2>Sin datos todavía</h2><p class="sub">El motor no publicó nada aún.</p></div>`;
  const faltan = [!S.d.config && 'la configuración (quiénes viajan)', !S.d.directos && 'los vuelos relevados'].filter(Boolean);
  const avisoCarga = faltan.length ? `<div class="nota">⚠ No pude cargar ${faltan.join(' ni ')}: los totales pueden estar mal. Recargá la página.</div>` : '';
  const p = plan();
  const {orig, Ti, Tv} = tramosDelViaje(d);
  const T = s.tramo === 'vuelta' ? Tv : Ti;
  const esIda = T.id === 'ida';
  const act = vueltaActual();

  const tramoDir = tramo(S.d.directos, T.o, T.d);
  const hayDirectosMes = !!tramoDir && !!T.mes && Object.keys(tramoDir.dias || {}).some(k => k.startsWith(T.mes));
  const modo = s.modo === 'directo' && hayDirectosMes ? 'directo' : 'barato';
  // Si el mes está relevado vuelo por vuelo para el grupo, "Más barato" usa
  // ese dato (solo vuelos con lugar para todos), no el calendario de 1 asiento.
  const grupoMes = hayDirectosMes && relevadoOk() && relevadoPara() > 1;
  const genTramo = tramoDir?.generado || S.d.directos?.generado;

  // destacados del tramo (la vuelta los muestra todos: abarca varios meses)
  const dest = (S.d.directos?.destacados || []).filter(x => x.tramo === T.id && tramoDir && x.fecha >= hoyISO()
    && (!x.origen || x.origen === T.o) && (!x.destino || x.destino === T.d) && alcanza(x) && (!esIda || x.fecha.startsWith(T.mes)));

  // celdas del calendario
  const celdas = {};
  if(T.mes){
    const [yy, mm] = partes(T.mes);
    for(let k = 1; k <= new Date(yy, mm, 0).getDate(); k++){
      const iso = `${T.mes}-${String(k).padStart(2,'0')}`;
      const dir = tramoDir?.dias?.[iso] || null, md = minDirecto(dir);
      const star = dest.some(x => x.fecha === iso);
      if(modo === 'directo'){
        celdas[iso] = {v: md?.millas, x: md ? md.aerolinea + (md.cabina && md.cabina !== 'Económica' ? ' · ' + abrevCabina(md.cabina) : '') : !dir ? '' : dir.sin_lugar ? `sin lugar p/${asientosN()}` : 'sin directo', star};
      } else if(grupoMes && dir){
        const mb = masBaratoDia(dir);
        celdas[iso] = {v: mb?.millas, x: !mb ? `sin lugar p/${asientosN()}` : md ? (md.millas <= mb.millas ? `✈ ${md.aerolinea} directo` : `✈ ${fmtK(md.millas)}`) : 'con escala', star};
      } else if(grupoMes){
        // día sin relevar: queda el calendario de Smiles (precio para 1)
        celdas[iso] = {v: T.cal.m[iso], x: T.cal.m[iso] ? 'para 1' : '', star};
      } else {
        celdas[iso] = {v: T.cal.m[iso], x: md ? `✈ ${fmtK(md.millas)}` : '', star};
      }
    }
  }
  const marca = T.otro && T.mes && T.otro.startsWith(T.mes) ? T.otro : null;

  const nombres = d.aeropuertos.map(a => `<button class="chip ${a === (esIda ? s.ap : Tv.o) ? 'on' : ''}" data-ap="${a}">${a} <small>${esc(d.ciudades[a] || '')}</small></button>`).join('');
  const selDest = Object.values(ds).sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map(x => `<option value="${x.key}" ${x.key === s.dest ? 'selected' : ''}>${esc(x.emoji + ' ' + x.nombre)}</option>`).join('');
  const optMeses = T.meses.map(m => `<option value="${m}" ${m === T.mes ? 'selected' : ''}>${mesLargo(m)}</option>`).join('');

  // los dos tramos como botones: también hacen de resumen del viaje
  const nn = s.dia && s.vuelta && s.vuelta > s.dia ? noches(s.dia, s.vuelta) : null;
  const resIda = s.dia ? fechaCorta(s.dia) : `${MES_L[partes(s.mes)[1] - 1]} · elegí el día`;
  const resVta = vueltaComprada() ? `✓ ${fechaCorta(s.vuelta)} (comprada)` : s.vuelta ? fechaCorta(s.vuelta) : 'elegí el día';
  const botonesTramo = `<div class="tramos" role="tablist">
      <button class="tramo ${esIda ? 'on' : ''}" data-tramo="ida" role="tab" aria-selected="${esIda}"><small>Ida · ${esc(orig)} → ${esc(s.ap)}</small><b>${resIda}</b></button>
      <button class="tramo ${esIda ? '' : 'on'}" data-tramo="vuelta" role="tab" aria-selected="${!esIda}"><small>Vuelta · ${esc(Tv.o)} → ${esc(orig)}</small><b>${resVta}</b></button>
    </div>${nn !== null ? `<p class="sello" style="margin:6px 0 0">${nn} ${nn === 1 ? 'noche' : 'noches'} entre la ida y la vuelta elegidas</p>` : s.dia && s.vuelta ? `<p class="sello warn" style="margin:6px 0 0">Ojo: la vuelta elegida es antes de la ida.</p>` : ''}`;

  const cabecera = `<div class="card">
    <h2>${p && esPlan() ? esc(p.nombre) : `${esc(d.emoji)} ${esc(d.nombre)}`}</h2>
    <p class="sub">Viajan ${paxN()}: ${paxTxt()}${pax().bebes ? ` → <b>${asientosN()} asientos</b> (${pax().bebes === 1 ? 'la bebé va' : 'los bebés van'} a upa)` : ''} · precios en millas <b>por persona</b>, por tramo</p>
    ${p && esPlan() && p.nota ? `<div class="nota">${esc(p.nota)}</div>` : ''}
    ${botonesTramo}
    <div class="ctrls">
      <label class="fld">Destino<select id="fDest">${selDest}</select></label>
      ${T.meses.length ? `<label class="fld">${esIda ? 'Mes de ida' : 'Mes de vuelta'}<select id="${esIda ? 'fMes' : 'fVMes'}">${optMeses}</select></label>` : ''}
      ${p && !esPlan() ? `<button class="btn sec" data-act="plan">↺ Volver a mi plan</button>` : ''}
    </div>
    <div class="ctrls"><div class="chips">${nombres}</div></div>
  </div>`;

  // el pasaje de vuelta que hay que cambiar (o la vuelta ya comprada)
  const cardActual = esIda ? '' : vueltaComprada()
    ? `<div class="card comprada"><h3><span class="ok">✓</span> Vuelta comprada · ${fechaCorta(p.vuelta.fecha)} · ${esc(p.vuelta.origen)} → ${esc(p.vuelta.destino)}</h3>
        <p class="sub">${esc(p.vuelta.detalle || '')}</p></div>`
    : act ? `<div class="card actual"><h3>Tu vuelta actual · ${fechaCorta(act.fecha)}${act.detalle ? ` · <span class="sub">${esc(act.detalle)}</span>` : ''}</h3>
        <p class="sello">En el calendario está marcada con borde punteado.</p>
        ${act.nota ? `<details class="como"><summary>Cómo se cambia</summary><p class="sub">${esc(act.nota)}</p></details>` : ''}</div>` : '';

  const destacados = dest.map(x => `<div class="destacado">
      <div class="destacado__ico">★</div>
      <div><b>${fechaCorta(x.fecha)} · ${aerol(x.aerolinea)} ${x.escalas ? `con escala${x.via ? ' en ' + esc(x.via) : ''}` : 'directo'} ${esc(x.vuelo || '')} · ${fmtN(x.millas)} millas c/u</b>
        <p>${esc(x.cabina || '')}${x.sale ? ` · sale ${esc(x.sale)}, llega ${esc(x.llega)}${x.llega_dia ? ' (día siguiente)' : ''}` : ''}${x.asientos ? ` · quedaban <b>${esc(x.asientos)}</b> asientos` : ''}. ${esc(x.texto || '')}</p>
        ${relevadoOk() ? `<p>Para los ${asientosN()} asientos: <b>≈ ${fmtN(millasGrupo(x.millas))} millas</b> (≈ ${fmtUSD(millasGrupo(x.millas) * usdMilla())}) + tasas${pax().bebes ? `; ${bebeNombre()} aparte` : ''}.</p>` : `<p class="warn">Relevado para 1 persona: confirmá que haya ${asientosN()} lugares.</p>`}
        <p class="sello">relevado en Smiles ${hace(tramoDir?.generado || S.d.directos.generado)} — los asientos y el precio cambian, confirmalo antes</p></div>
      <div class="destacado__btns">
        <button class="btn sec" data-ver="${T.id}|${x.fecha}">Ver el día</button>
        <a class="btn" href="${smilesIda(T.o, T.d, x.fecha)}" target="_blank" rel="noopener">Abrir en Smiles</a>
      </div>
    </div>`).join('');

  if(!T.mes) return avisoCarga + cabecera + cardActual + `<div class="card"><h3>${esIda ? 'Ida' : 'Vuelta'} ${esc(T.o)} → ${esc(T.d)}</h3><p class="sub">Todavía no hay precios para este tramo.</p></div>`;

  const parcial = esIda && T.cal.parcial ? `<div class="nota">⚠ Smiles mostró este mes recortado${T.cal.esperados ? ` (dice tener ${T.cal.esperados} días)` : ''}: puede haber días que hoy no ves. Se completa solo en los barridos de la mañana.</div>` : '';
  const sinDatos = !Object.values(celdas).some(c => c.v) ? `<div class="nota">Todavía no hay precios para este mes.</div>` : '';
  const genCal = esIda ? T.cal.gen : Object.entries(T.cal.g || {}).filter(([k]) => k.startsWith(T.mes)).map(([, g]) => g).sort().at(-1) || T.cal.gen;
  const ev = (plan()?.evitar || []).filter(e => e && e.desde && e.hasta && e.desde.slice(0, 7) <= T.mes && e.hasta.slice(0, 7) >= T.mes);
  const leyExtra = (hayDirectosMes && modo === 'barato' ? '<span>✈ = el directo más barato ese día</span>' : '')
    + (dest.some(x => x.fecha.startsWith(T.mes)) ? '<span>★ = destacado</span>' : '')
    + (marca ? `<span><i style="box-shadow:inset 0 0 0 2px var(--amber)"></i>${esIda ? 'tu vuelta' : 'tu ida'}</span>` : '')
    + (!esIda && act && act.fecha.startsWith(T.mes) ? '<span><i class="ley-act"></i>tu pasaje actual</span>' : '')
    + (ev.length ? `<span><i class="ley-evit"></i>${esc([...new Set(ev.map(e => e.motivo || 'fechas a evitar'))].join(', '))}</span>` : '');
  const T1 = esIda ? 'ida' : 'vuelta';

  const cal = `<div class="card">
    <div class="cal__head">
      <h3>${esIda ? 'Ida' : 'Vuelta'} ${esc(T.o)} → ${esc(T.d)} · ${mesLargo(T.mes)}</h3>
      ${grupoMes || modo === 'directo'
        ? `<span class="sello ${horas(genTramo) > 48 ? 'viejo' : ''}">${buscadoTxt()} ${hace(genTramo)}</span>`
        : `<span class="sello ${horas(genCal) > 8 ? 'viejo' : ''}">calendario Smiles ${hace(genCal)}</span>`}
      <div class="seg" role="tablist">
        <button data-modo="barato" class="${modo === 'barato' ? 'on' : ''}">Más barato</button>
        <button data-modo="directo" class="${modo === 'directo' ? 'on' : ''}" ${hayDirectosMes ? '' : 'disabled title="Todavía no relevé los directos de este mes"'}>Solo directos</button>
      </div>
    </div>
    ${parcial}${sinDatos}
    ${calendario(T.mes, celdas, {attr: T.attr, sel: T.sel, marca, actual: esIda ? null : act?.fecha})}
    ${leyenda(leyExtra)}
    <p class="sub" style="margin-top:10px">${modo === 'directo'
      ? (relevadoOk()
        ? `Precio por persona del vuelo <b>directo</b> más barato de cada día con lugar para ${asientosN()} (relevado en Smiles ${hace(genTramo)}).`
        : `Precio del vuelo <b>directo</b> más barato de cada día, relevado <b>para 1 persona</b> ${hace(genTramo)}: puede no haber lugar para ${asientosN()}.`)
      : grupoMes
        ? `Lo más barato de cada día <b>con lugar para los ${asientosN()}</b>, directo o con escala, por persona. ${buscadoTxt()[0].toUpperCase() + buscadoTxt().slice(1)} en Smiles ${hace(genTramo)}. Tocá un día para ver los vuelos y el total de la ${T1}.`
        : `Es el precio más barato que Smiles tiene ese día <b>para 1 persona</b>, muchas veces con escala. Para ${asientosN()} asientos puede salir más o no haber lugar: abrí el día en Smiles para confirmarlo.`}</p>
  </div>`;

  return avisoCarga + cabecera + cardActual + destacados + cal + (T.sel && T.sel.startsWith(T.mes) ? detalleDia(T, T.sel, esIda ? Tv : Ti, modo) : '');
}

function filaVuelo(x, conEscala){
  const que = conEscala
    ? `${aerol(x.aerolinea)} <small>con ${x.escalas} escala${x.escalas > 1 ? 's' : ''}${x.via ? ' en ' + esc(x.via) : ''}${x.sale ? ' · ' + horario(x) : ''}${x.duracion_min ? ' · ' + hmin(+x.duracion_min) : ''}</small>`
    : `${aerol(x.aerolinea)} directo${x.vuelo ? ` <small>${esc(x.vuelo)}${x.sale ? ' · ' + horario(x) : ''}</small>` : ''}${x.cabina && x.cabina !== 'Económica' ? ` <small>· ${esc(x.cabina)}</small>` : ''}`;
  return `<div class="fila"><span>${que}${asientosTxt(x)}</span><span>${fmtN(x.millas)}</span></div>`;
}

/* Detalle de un día de la ida o de la vuelta (T); To es el otro tramo. */
function detalleDia(T, iso, To, modo){
  const s = S.sel, esIda = T.id === 'ida', nombreT = esIda ? 'ida' : 'vuelta';
  const ef = efectivoDe(T.o, T.d, iso);
  const um = usdMilla();
  const nAs = asientosN();
  const {dir, mb, e: elegido, cal, precio, que, sinDirecto, sinLugar} = elegirDia(T, iso, modo);
  const filasDir = (dir?.directos || []).map(x => filaVuelo(x, false)).join('')
    + (dir?.con_escala || []).map(x => filaVuelo(x, true)).join('');
  const boxVuelos = dir
    ? `<div class="box"><h4>Vuelos ese día · millas por persona</h4>${filasDir || `<p class="sub">No había vuelos con lugar para los ${nAs}${dir.vuelos_vistos ? ` (Smiles mostró ${dir.vuelos_vistos} ${dir.vuelos_vistos === 1 ? 'vuelo' : 'vuelos'} con menos lugar)` : ''}.</p>`}
        <p class="sello" style="margin:6px 0 0">${buscadoTxt()} · ${hace(dir.consultado || S.d.directos?.generado)}</p></div>`
    : `<div class="box"><h4>Vuelos ese día</h4><p class="sub">El calendario no dice aerolínea, escalas ni si hay ${nAs} lugares. Abrí el día en Smiles para verlo${S.d.directos ? ', o pedime que lo releve' : ''}.</p></div>`;

  // Calendario de Smiles (1 asiento, cada hora) vs. lo relevado para el grupo.
  const avisoCal = !(cal && mb) ? ''
    : cal < mb.millas
      ? `<p class="sub" style="margin-top:6px"><span class="warn">Ese precio no tenía ${nAs} lugares</span> cuando lo busqué para ustedes: con lugar para todos, lo más barato era ${fmtN(mb.millas)}.</p>`
      : cal > mb.millas
        ? `<p class="sub" style="margin-top:6px">El calendario marcaba más caro que lo que encontré vuelo por vuelo (no siempre muestra todas las tarifas, o estaba desactualizado). Vale lo relevado: ${fmtN(mb.millas)}.</p>`
        : '';
  const boxCal = `<div class="box"><h4>Calendario de Smiles</h4>
      <div class="fila"><span>Más barato del día <small>(para 1, puede tener escala)</small></span><span>${cal ? fmtN(cal) : '—'}</span></div>
      ${mb ? `<div class="fila"><span>Con lugar para los ${nAs} <small>(${aerol(mb.aerolinea)} ${mb.escalas ? 'con escala' : 'directo'})</small></span><span>${fmtN(mb.millas)}</span></div>` : ''}
      ${avisoCal}
    </div>`;

  // Efectivo: cada directo con su vuelo, y el más barato si es con escala.
  const efDirs = (ef?.directos || []).slice().sort((a, b) => a.precio - b.precio);
  const efMin = ef?.mas_barato || null;
  const filasEf = efDirs.map(x => `<div class="fila"><span>${aerol(x.aerolinea)} directo <small>${esc(x.vuelo || '')}${x.sale ? ` · ${horario(x)}` : ''}</small></span><span>${fmtUSD(x.precio)}</span></div>`).join('')
    + (efMin && efMin.escalas ? `<div class="fila"><span>Más barato <small>${(efMin.aerolineas || []).map(aerol).join(' + ')} · ${efMin.escalas} escala${efMin.escalas > 1 ? 's' : ''}</small></span><span>${fmtUSD(efMin.precio)}</span></div>` : '');
  // Comparar lo que se está sumando (elegido) contra lo equivalente en efectivo:
  // el MISMO vuelo si es directo; si es con escala, lo más barato con escala.
  const efVuelo = elegido && !elegido.escalas && elegido.vuelo ? efDirs.find(x => x.vuelo === elegido.vuelo) : null;
  const efMismo = efVuelo || (elegido && !elegido.escalas ? efDirs.find(x => x.aerolinea === elegido.aerolinea) : null);
  const efRef = efMismo || (elegido?.escalas ? (efMin?.escalas ? efMin : null) : efDirs[0] || null);
  // tarifa en efectivo de referencia para estimar lo del bebé
  const usdBebe = (efMismo || efRef || efDirs[0] || efMin)?.precio || null;
  const nomEf = x => x === efMismo ? (efVuelo ? 'el mismo vuelo' : `${aerol(x.aerolinea)} directo ${esc(x.vuelo || '')}`) : x.aerolineas ? `${(x.aerolineas || []).map(aerol).join(' + ')} con escala` : `${aerol(x.aerolinea)} directo`;
  const cab = elegido?.cabina && elegido.cabina !== 'Económica' ? elegido.cabina : '';
  const cmp = elegido && efRef ? `<p class="sub" style="margin-top:6px">${que} en millas: <b>≈ ${fmtUSD(elegido.millas * um)}</b> + tasas por persona${cab ? ` <b>en ${esc(cab)}</b>` : ''}; en efectivo, ${nomEf(efRef)}: <b>${fmtUSD(efRef.precio)}</b>${cab ? ' en económica' : ''}. ${elegido.millas * um < efRef.precio ? '<span class="ok">Conviene en millas.</span>' : '<span class="warn">Conviene pagar en efectivo.</span>'}</p>` : '';
  // Para el grupo: el mismo vuelo, el directo más barato y lo más barato.
  const filaG = (txt, usd) => `<div class="fila"><span>${txt} <small>${fmtUSD(usd)} c/u</small></span><span>${fmtUSD(usdGrupo(usd))}</span></div>`;
  const opcG = [];
  if(efMismo) opcG.push(filaG(efVuelo ? `Mismo vuelo (${aerol(efMismo.aerolinea)} ${esc(efMismo.vuelo || '')})` : `${aerol(efMismo.aerolinea)} directo ${esc(efMismo.vuelo || '')}`, efMismo.precio));
  if(efDirs[0] && efDirs[0] !== efMismo) opcG.push(filaG(`Directo más barato (${aerol(efDirs[0].aerolinea)})`, efDirs[0].precio));
  if(efMin && efMin.escalas) opcG.push(filaG(`Lo más barato (${(efMin.aerolineas || []).map(aerol).join(' + ')} con escala)`, efMin.precio));
  const efGrupo = opcG.length ? `<h4 style="margin-top:12px">Para los ${paxN()} en efectivo · estimado</h4>${opcG.join('')}
      <p class="sello" style="margin:4px 0 0">${nAs} pasajes${pax().bebes ? ` + ${bebeNombre()} ≈ ${Math.round(BEBE_PCT * 100)} % de un pasaje` : ''}</p>` : '';
  const boxEf = ef
    ? `<div class="box"><h4>En efectivo · Google Flights · por persona</h4>${filasEf || '<p class="sub">Sin directos ese día.</p>'}${cmp}${efGrupo}
        <p class="sello" style="margin:6px 0 0">${S.d.efectivo?.con_valija ? 'con valija' : 'tarifa base: puede no incluir valija'} · ${hace(ef.consultado || S.d.efectivo?.generado)}</p></div>`
    : '';

  // El otro tramo elegido: noches y total de ida y vuelta.
  let otroTxt = '', totalIV = '';
  const otro = esIda ? s.vuelta : s.dia;
  if(otro && (esIda ? otro > iso : otro < iso)){
    const n = esIda ? noches(iso, otro) : noches(otro, iso);
    const comprada = esIda && vueltaComprada();
    otroTxt = `<span>${comprada ? '✓ vuelta comprada' : esIda ? 'vuelta' : 'ida'} ${fechaCorta(otro)} · ${n} ${n === 1 ? 'noche' : 'noches'}</span>`;
    const o = comprada ? null : elegirDia(To, otro, modo);
    if(o?.e && elegido && relevadoOk()){
      const tot = millasGrupo(elegido.millas) + millasGrupo(o.e.millas);
      const [mIda, mVta] = esIda ? [elegido, o.e] : [o.e, elegido];
      totalIV = `<div class="total total--iv"><b>≈ ${fmtN(tot)} millas</b><span>ida y vuelta para los ${asientosN()} asientos (ida ${aerol(mIda.aerolinea)} ${fmtN(mIda.millas)} c/u, vuelta ${aerol(mVta.aerolinea)} ${fmtN(mVta.millas)} c/u)</span><span>≈ ${fmtUSD(tot * um)} + tasas${pax().bebes ? `, ${bebeNombre()} aparte` : ''}</span></div>`;
    }
  }
  const actual = !esIda ? vueltaActual() : null;
  const avisoActual = actual && actual.fecha === iso ? `<div class="nota">Es el día de tu pasaje actual.</div>` : '';
  const ev = evitarDe(iso);
  const avisoEvitar = ev ? `<div class="nota">⚠ Este día cae en ${esc(ev)}.</div>` : '';
  const total = precio ? `<div class="total"><b>≈ ${fmtN(millasGrupo(precio))} millas</b>
      <span>la ${nombreT} · ${asientosN()} ${asientosN() === 1 ? 'asiento' : 'asientos'} · ${que}</span>
      <span>≈ ${fmtUSD(millasGrupo(precio) * um)} + tasas</span>${otroTxt}
      <span class="total__det">${desgloseGrupo(precio, usdBebe)}</span></div>${totalIV}`
    : sinLugar ? `<div class="nota">Ese día no había vuelos con lugar para los ${nAs} cuando lo busqué.</div>`
    : sinDirecto ? `<div class="nota">Ese día no hay vuelo directo con lugar para los ${nAs}. Pasá a "Más barato" para ver las opciones con escala.</div>` : '';

  const idaVuelta = s.dia && s.vuelta && s.vuelta > s.dia && !vueltaComprada() && To.o === T.d && To.d === T.o;
  const btns = `<div class="btns">
      <a class="btn" href="${smilesIda(T.o, T.d, iso)}" target="_blank" rel="noopener">Abrir este día en Smiles</a>
      ${idaVuelta ? `<a class="btn sec" href="${smilesIdaVuelta(esIda ? T.o : To.o, esIda ? T.d : To.d, s.dia, s.vuelta)}" target="_blank" rel="noopener">Ida y vuelta en Smiles</a>` : ''}
    </div><p class="sello" style="margin-top:6px">Los links abren la búsqueda para ${paxTxt()}.</p>`;

  return `<div class="card" id="detalle">
    <h3>${esIda ? 'Ida' : 'Vuelta'} · ${fechaCorta(iso)} · ${esc(T.o)} → ${esc(T.d)}</h3>
    ${avisoActual}${avisoEvitar}
    <div class="det__grid">${boxCal}${boxVuelos}${boxEf}</div>
    ${total}${btns}
  </div>`;
}

/* ================= pantalla: Destinos ================= */
function vistaDestinos(){
  const ds = destinos();
  const rs = S.d.latest?.resultados || [];
  // un renglón por destino y mes: el aeropuerto más barato
  const grupos = {};
  for(const r of rs){
    const k = r.destino_key + '|' + r.ym;
    const prev = grupos[k];
    const v = r.mejor_precio_millas || Infinity;
    if(!prev || v < (prev.mejor_precio_millas || Infinity)) grupos[k] = r;
  }
  const orden = [];
  for(const v of S.d.config?.viajes || []) for(const k of v.destinos || []) if(!orden.includes(k)) orden.push(k);
  for(const k of S.d.config?.destinos_vigilados || []) if(!orden.includes(k)) orden.push(k);
  for(const k of Object.keys(ds)) if(!orden.includes(k)) orden.push(k);
  const hoyYM = hoyISO().slice(0, 7);
  let h = '';
  for(const key of orden){
    const filas = Object.values(grupos).filter(r => r.destino_key === key && r.ym >= hoyYM).sort((a, b) => a.ym.localeCompare(b.ym));
    if(!filas.length) continue;
    const d = ds[key];
    h += `<tr class="grupo"><td colspan="6">${esc(d?.emoji || '')} ${esc(d?.nombre || key)} <span class="sello">desde ${esc(filas[0].origen)}</span></td></tr>`;
    for(const r of filas){
      const dias = {}; for(const x of r.dias || []) if(x.miles) dias[x.date] = x.miles;
      const tono = escala(Object.values(dias));
      const [y, m] = partes(r.ym); const nd = new Date(y, m, 0).getDate();
      let tira = ''; for(let i = 1; i <= nd; i++){ const iso = `${r.ym}-${String(i).padStart(2,'0')}`; const v = dias[iso]; const t = tono(v);
        const alto = v ? Math.max(25, Math.min(100, 100 * (Math.min(...Object.values(dias)) / v))) : 12;
        tira += `<i class="${t === 'nada' ? '' : t}" style="height:${alto.toFixed(0)}%"></i>`; }
      const vs = r.promedio_historico && r.mejor_precio_millas ? Math.round(100 * (r.mejor_precio_millas / r.promedio_historico - 1)) : null;
      const badge = r.parcial ? '<span class="badge b-pa">recortado</span>'
        : r.nivel === 'oportunidad' ? '<span class="badge b-op">oportunidad</span>'
        : r.nivel === 'bueno' ? '<span class="badge b-bu">buen precio</span>' : '<span class="badge b-no">normal</span>';
      const nAps = new Set(rs.filter(x => x.destino_key === key && x.ym === r.ym).map(x => x.aeropuerto)).size;
      h += `<tr class="clic" data-ir="${key}|${r.aeropuerto}|${r.ym}">
        <td><b>${MES_L[m-1][0].toUpperCase() + MES_L[m-1].slice(1)}</b> ${y}${nAps > 1 ? ` <span class="sello">· ${esc(r.aeropuerto)}</span>` : ''}</td>
        <td class="num">${r.mejor_precio_millas ? fmtN(r.mejor_precio_millas) : '—'}</td>
        <td class="ocultable">${(r.dias_min || []).length ? `${r.dias_min.length} ${r.dias_min.length === 1 ? 'día' : 'días'}` : ''}</td>
        <td class="ocultable">${vs === null ? '' : vs <= 0 ? `<span class="ok">${vs} %</span>` : `+${vs} %`}</td>
        <td>${badge}</td>
        <td><div class="tira">${tira}</div></td></tr>`;
    }
  }
  return `<div class="card">
    <h2>Todos los destinos</h2>
    <p class="sub">Precio más barato de ida en millas para 1 persona, por mes (para el grupo puede salir más: el detalle de cada día lo aclara). La tira es el mes día por día (más alta y verde = más barata). Tocá un renglón para ver el calendario.</p>
    <table class="tabla" style="margin-top:10px">
      <thead><tr><th>Mes</th><th class="num">Mínimo</th><th class="ocultable">Al mínimo</th><th class="ocultable">vs. promedio</th><th>Estado</th><th>El mes</th></tr></thead>
      <tbody>${h}</tbody></table>
  </div>`;
}

/* ================= pantalla: Cómo funciona ================= */
function vistaInfo(){
  const m = S.d.meta || {};
  return `<div class="card"><h2>De dónde salen los datos</h2>
    <div class="det__grid">
      <div class="box"><h4>Calendario de Smiles</h4><p class="sub">Tu Mac consulta cada hora (de 9 a 23) el precio más barato de cada día para cada ruta. Es rápido y cubre todo, pero <b>no dice aerolínea ni si es directo</b>.</p>
        <p class="sello">último barrido ${hace(S.d.latest?.generado)} · ${S.d.latest?.total_rutas ?? '—'} rutas</p></div>
      <div class="box"><h4>Vuelos día por día</h4><p class="sub">Aerolínea, directo o con escala, cabina y asientos. ${relevadoOk() ? `Se busca para el grupo entero (${paxTxt()}): Smiles solo muestra los vuelos con lugar para los ${asientosN()}, y a veces más caros que para uno solo.` : `El último relevamiento fue para ${relevadoPara() === 1 ? '1 persona' : relevadoPara() + ' asientos'}: para el grupo (${asientosN()} asientos) hay que rehacerlo.`} Smiles bloquea al robot para esto, así que se releva desde un navegador de verdad: pedímelo cuando quieras para el mes que estés mirando.</p>
        <p class="sello">${S.d.directos ? `último relevamiento ${hace(S.d.directos.generado)} · ${buscadoTxt()}` : 'sin relevamientos'}</p></div>
      <div class="box"><h4>Cómo se calcula el total</h4><p class="sub">Precio por persona × ${asientosN()} asientos (${pax().ninos ? `los adultos y ${pax().ninos === 1 ? 'la nena' : 'los chicos'} pagan` : 'cada uno paga'} lo mismo en millas). Las tasas se pagan aparte.${pax().bebes ? ` ${bebeNombre()[0].toUpperCase() + bebeNombre().slice(1)} a upa no ${pax().bebes === 1 ? 'se emite' : 'se emiten'} con millas: Smiles avisa que en las aerolíneas asociadas (todas menos GOL) se saca aparte con la aerolínea. Suele ser ≈ ${Math.round(BEBE_PCT * 100)} % de la tarifa en efectivo + tasas: la app lo estima con el precio de Google Flights de ese día.` : ''}</p></div>
      <div class="box"><h4>Efectivo · Google Flights</h4><p class="sub">Precio en dólares de cada día para tu plan, con aerolínea y escalas. Sirve para saber si conviene usar millas o pagar.</p>
        <p class="sello">${S.d.efectivo ? hace(S.d.efectivo.generado) : 'todavía sin datos'}</p></div>
      <div class="box"><h4>Cuánto vale tu milla</h4><p class="sub">AR$ ${String(m.precio_milla_ars ?? S.d.config?.precio_milla_ars ?? '—').replace('.', ',')} por milla al dólar MEP de ${m.dolar_mep ? '$ ' + fmtN(m.dolar_mep) : '—'}: cada 100.000 millas ≈ ${fmtUSD(100000 * usdMilla())}.</p></div>
    </div></div>`;
}

/* ================= arriba: estado ================= */
function estado(){
  const el = $('#estado'), m = S.d.meta, l = S.d.latest;
  if(!el) return;
  const malo = m && (m.estado === 'vacio' || m.estado === 'sin_servidor');
  const h = horas(l?.generado);
  el.className = 'estado' + (malo ? ' mal' : h > 8 ? ' viejo' : '');
  el.innerHTML = `<span class="punto"></span>${malo ? '<b>el último barrido falló</b> · ' : ''}datos <b>${hace(l?.generado)}</b><br>${m?.dolar_mep ? 'MEP $ ' + fmtN(m.dolar_mep) : ''}`;
}

/* ================= render y eventos ================= */
function render(){
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.view === S.view));
  const main = $('#main');
  main.innerHTML = S.view === 'destinos' ? vistaDestinos() : S.view === 'info' ? vistaInfo() : vistaViaje();
  estado();
  guardarSel();
}

function eventos(){
  $('#tabs').addEventListener('click', e => {
    const t = e.target.closest('.tab'); if(!t) return;
    S.view = t.dataset.view; location.hash = S.view === 'viaje' ? '' : S.view; render(); window.scrollTo(0, 0);
  });
  const main = $('#main');
  main.addEventListener('click', e => {
    const s = S.sel;
    const alDetalle = () => $('#detalle')?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    const dia = e.target.closest('[data-dia]');
    if(dia && !dia.disabled){ s.dia = s.dia === dia.dataset.dia ? null : dia.dataset.dia; render();
      if(s.dia) alDetalle(); return; }
    const vd = e.target.closest('[data-vdia]');
    if(vd && !vd.disabled){ s.vuelta = s.vuelta === vd.dataset.vdia ? '' : vd.dataset.vdia; render();
      if(s.vuelta) alDetalle(); return; }
    const tr = e.target.closest('[data-tramo]');
    if(tr){ s.tramo = tr.dataset.tramo; render(); return; }
    const ver = e.target.closest('[data-ver]');
    if(ver){
      const [t, iso] = ver.dataset.ver.split('|');
      s.tramo = t;
      if(t === 'vuelta'){ s.vMes = iso.slice(0, 7); s.vuelta = iso; } else { s.mes = iso.slice(0, 7); s.dia = iso; }
      render(); alDetalle(); return;
    }
    const ap = e.target.closest('[data-ap]');
    if(ap){
      if(s.tramo === 'vuelta') s.vAp = ap.dataset.ap;
      else { s.ap = ap.dataset.ap; s.vAp = ap.dataset.ap; s.dia = null; }
      render(); return;
    }
    const modo = e.target.closest('[data-modo]');
    if(modo && !modo.disabled){ s.modo = modo.dataset.modo; render(); return; }
    const act = e.target.closest('[data-act]');
    if(act){
      if(act.dataset.act === 'plan') S.sel = selDesdePlan();
      render(); return;
    }
    const ir = e.target.closest('[data-ir]');
    if(ir){
      const [dest, ap, ym] = ir.dataset.ir.split('|');
      const p = plan();
      Object.assign(s, {dest, ap, vAp: ap, mes: ym, vMes: '', dia: null, modo: 'barato', tramo: 'ida'});
      if(!(p && p.destino === dest)) s.vuelta = '';
      else if(!s.vuelta) s.vuelta = p.vuelta?.fecha || '';
      S.view = 'viaje'; location.hash = ''; render(); window.scrollTo(0, 0);
    }
  });
  main.addEventListener('change', e => {
    const s = S.sel, t = e.target;
    if(t.id === 'fDest'){ const p = plan(); s.dest = t.value; s.ap = null; s.mes = null; s.dia = null; s.modo = 'barato';
      s.vuelta = p && p.destino === t.value ? (p.vuelta?.fecha || '') : ''; s.vAp = null; s.vMes = ''; }
    if(t.id === 'fMes'){ s.mes = t.value; }
    if(t.id === 'fVMes'){ s.vMes = t.value; }
    render();
  });
}

/* ================= candado ================= */
async function sha256(s){
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function candado(){
  return new Promise(ok => {
    if(localStorage.getItem('nv_auth') === PIN_HASH) return ok();
    const lock = $('#lock'); lock.hidden = false; $('#pin').focus();
    $('#lockForm').addEventListener('submit', async e => {
      e.preventDefault();
      if(await sha256($('#pin').value.trim()) === PIN_HASH){ localStorage.setItem('nv_auth', PIN_HASH); lock.hidden = true; ok(); }
      else { $('#lockErr').hidden = false; $('#pin').value = ''; }
    });
  });
}

/* ================= arranque ================= */
async function refrescar(){
  const meta = await cargar('data/meta.json');
  if(meta && meta.generado !== S.d.meta?.generado){ await cargarTodo(); render(); }
  else estado();
}
async function arrancar(){
  await candado();
  $('#main').innerHTML = '<div class="card"><p class="sub">Cargando precios…</p></div>';
  await cargarTodo();
  S.sel = leerSel();
  const h = location.hash.replace('#', '');
  if(['destinos', 'info'].includes(h)) S.view = h;
  eventos();
  render();
  setInterval(refrescar, 5 * 60 * 1000);
  setInterval(estado, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if(!document.hidden) refrescar(); });
  if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
arrancar();
})();
