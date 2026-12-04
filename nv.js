/* NachoVuela — versión simple (dic-2026)
   ------------------------------------------------------------------
   Reemplaza a la terminal 3D. Dos pantallas:
     · Mi viaje: calendario del mes de ida (y la vuelta), día por día,
       con los directos relevados y el efectivo de Google Flights.
     · Destinos: todas las rutas en una tabla, con el mes entero en una tira.
   Lee los mismos JSON que publica el motor (data/*.json) y engine/config.json.
   No depende de app.js. */
(() => {
'use strict';

/* Misma clave que la app de siempre (sha256). Para cambiarla:
   python3 -c "import hashlib; print(hashlib.sha256('NUEVA'.encode()).hexdigest())" */
const PIN_HASH = '893993ca8c030d8316e3f50e4675e69473a1ca8f87d4e38e5843d04d43727fcb';
const SEL_KEY = 'nv_sel_v1';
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
const aerol = c => AEROL[c] || c;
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

async function cargar(path){
  try{ const r = await fetch(path, {cache: 'no-cache'}); if(!r.ok) return null; return await r.json(); }
  catch(e){ return null; }
}
async function cargarTodo(){
  const [latest, busq, meta, config, directos, efectivo] = await Promise.all([
    cargar('data/latest.json'), cargar('data/busqueda.json'), cargar('data/meta.json'),
    cargar('engine/config.json'), cargar('data/directos.json'), cargar('data/efectivo.json')]);
  S.d = {latest, busq, meta, config, directos, efectivo};
}

function pax(){
  const p = S.d.config?.pasajeros || {};
  const n = (v, d) => Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : d;
  return {adultos: Math.max(1, n(p.adultos, 2)), ninos: n(p.ninos, 2), bebes: n(p.bebes, 0)};
}
function paxTxt(){
  const p = pax(); const b = [`${p.adultos} ${p.adultos === 1 ? 'adulto' : 'adultos'}`];
  if(p.ninos) b.push(`${p.ninos} ${p.ninos === 1 ? 'chico' : 'chicos'}`);
  if(p.bebes) b.push(`${p.bebes} ${p.bebes === 1 ? 'bebé' : 'bebés'}`);
  return b.length > 1 ? b.slice(0,-1).join(', ') + ' y ' + b.at(-1) : b[0];
}
const paxN = () => { const p = pax(); return p.adultos + p.ninos + p.bebes; };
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
function minDirecto(x){ const v = (x?.directos || []).filter(y => y.millas); return v.length ? v.reduce((a, b) => a.millas <= b.millas ? a : b) : null; }

/* ================= selección ================= */
function plan(){ return S.d.config?.plan || null; }
function selDesdePlan(){
  const p = plan();
  if(!p) { const ds = Object.values(destinos()); const d = ds[0]; return {dest: d?.key, ap: d?.aeropuertos[0], mes: [...(d?.meses || [])].sort()[0], vuelta: '', vMes: '', modo: 'barato', dia: null}; }
  return {dest: p.destino, ap: p.ida?.destino, mes: p.ida?.mes, vuelta: p.vuelta?.fecha || '',
          vAp: p.vuelta?.origen || p.ida?.destino, vMes: '', modo: 'barato', dia: null};
}
function leerSel(){
  try{ const s = JSON.parse(localStorage.getItem(SEL_KEY) || 'null'); if(s && s.dest) return s; }catch(e){}
  return selDesdePlan();
}
function guardarSel(){ try{ localStorage.setItem(SEL_KEY, JSON.stringify(S.sel)); }catch(e){} }
function esPlan(){ const p = plan(), s = S.sel; return p && s.dest === p.destino && s.ap === p.ida?.destino && s.mes === p.ida?.mes && (s.vuelta || '') === (p.vuelta?.fecha || ''); }
/* Arreglar una selección que quedó apuntando a algo que ya no existe. */
function sanear(){
  const ds = destinos(), s = S.sel;
  if(!ds[s.dest]) Object.assign(s, selDesdePlan());
  const d = ds[s.dest]; if(!d) return;
  if(!d.aeropuertos.includes(s.ap)) s.ap = d.aeropuertos[0];
  const meses = [...d.meses].sort();
  if(!meses.includes(s.mes)) s.mes = meses.find(m => m >= hoyISO().slice(0,7)) || meses[0];
  if(!s.vAp || !d.aeropuertos.includes(s.vAp)) s.vAp = s.ap;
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
function calendario(ym, celdas, {attr = 'data-dia', sel = null, marca = null} = {}){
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
    const cls = ['dia', t, pas ? 'pasado' : '', iso === sel ? 'sel' : '', iso === marca ? 'vta' : ''].join(' ');
    h += `<button class="${cls}" ${attr}="${iso}" ${(!c.v || pas) ? 'disabled' : ''} title="${fechaCorta(iso)}${c.v ? ' · ' + fmtN(c.v) + ' millas' : ''}">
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
function vistaViaje(){
  sanear();
  const s = S.sel, ds = destinos(), d = ds[s.dest];
  if(!d) return `<div class="card"><h2>Sin datos todavía</h2><p class="sub">El motor no publicó nada aún.</p></div>`;
  const p = plan();
  const I = ida(s.dest, s.ap, s.mes);
  const orig = I.origen || d.origen;
  const tramoDir = tramo(S.d.directos, orig, s.ap);
  const hayDirectosMes = !!tramoDir && Object.keys(tramoDir.dias || {}).some(k => k.startsWith(s.mes));
  if(s.modo === 'directo' && !hayDirectosMes) s.modo = 'barato';

  // celdas del calendario de ida
  const dest = (S.d.directos?.destacados || []).filter(x => x.tramo === 'ida' && tramoDir && x.fecha.startsWith(s.mes));
  const celdas = {};
  const [yy, mm] = partes(s.mes);
  for(let k = 1; k <= new Date(yy, mm, 0).getDate(); k++){
    const iso = `${s.mes}-${String(k).padStart(2,'0')}`;
    const dir = directosDe(orig, s.ap, iso), md = minDirecto(dir);
    const star = dest.some(x => x.fecha === iso);
    if(s.modo === 'directo'){
      celdas[iso] = {v: md?.millas, x: md ? md.aerolinea + (md.cabina === 'Premium Economy' ? ' · PE' : '') : '', star};
    } else {
      celdas[iso] = {v: I.m[iso], x: md ? `✈ ${fmtK(md.millas)}` : '', star};
    }
  }
  const vta = s.vuelta && s.vuelta.startsWith(s.mes) ? s.vuelta : null;

  const nombres = d.aeropuertos.map(a => `<button class="chip ${a === s.ap ? 'on' : ''}" data-ap="${a}">${a} <small>${esc(d.ciudades[a] || '')}</small></button>`).join('');
  const meses = [...d.meses].sort().filter(m => m >= hoyISO().slice(0,7));
  const selDest = Object.values(ds).sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map(x => `<option value="${x.key}" ${x.key === s.dest ? 'selected' : ''}>${esc(x.emoji + ' ' + x.nombre)}</option>`).join('');

  const cabecera = `<div class="card">
    <h2>${p && esPlan() ? esc(p.nombre) : `${esc(d.emoji)} ${esc(d.nombre)}`}</h2>
    <p class="sub">${paxTxt()} · precios en millas <b>por persona</b>, solo ida · desde ${esc(orig)}</p>
    ${p && esPlan() && p.nota ? `<div class="nota">${esc(p.nota)}</div>` : ''}
    <div class="ctrls">
      <label class="fld">Destino<select id="fDest">${selDest}</select></label>
      <label class="fld">Mes de ida<select id="fMes">${meses.map(m => `<option value="${m}" ${m === s.mes ? 'selected' : ''}>${mesLargo(m)}</option>`).join('')}</select></label>
      <label class="fld">Vuelta fija<input type="date" id="fVta" value="${esc(s.vuelta || '')}"></label>
      ${p && !esPlan() ? `<button class="btn sec" data-act="plan">↺ Volver a mi plan</button>` : ''}
    </div>
    <div class="ctrls"><div class="chips">${nombres}</div></div>
  </div>`;

  const destacados = dest.map(x => `<div class="destacado">
      <div class="destacado__ico">★</div>
      <div><b>${fechaCorta(x.fecha)} · ${aerol(x.aerolinea)} directo ${esc(x.vuelo || '')} · ${fmtN(x.millas)} millas</b>
        <p>${esc(x.cabina || '')}${x.sale ? ` · sale ${x.sale}, llega ${x.llega}${x.llega_dia ? ' (día siguiente)' : ''}` : ''}${x.asientos ? ` · quedaban <b>${x.asientos}</b> asientos` : ''}. ${esc(x.texto || '')}</p>
        <p class="sello">relevado en Smiles ${hace(S.d.directos.generado)} — los asientos y el precio cambian, confirmalo antes</p></div>
      <a class="btn" href="${smilesIda(orig, s.ap, x.fecha)}" target="_blank" rel="noopener">Abrir en Smiles</a>
    </div>`).join('');

  const parcial = I.parcial ? `<div class="nota">⚠ Smiles mostró este mes recortado${I.esperados ? ` (dice tener ${I.esperados} días)` : ''}: puede haber días que hoy no ves. Se completa solo en los barridos de la mañana.</div>` : '';
  const sinDatos = !Object.keys(I.m).length ? `<div class="nota">Todavía no hay precios para este mes.</div>` : '';
  const viejo = horas(I.gen) > 8;

  const cal = `<div class="card">
    <div class="cal__head">
      <h3>Ida ${esc(orig)} → ${esc(s.ap)} · ${mesLargo(s.mes)}</h3>
      <span class="sello ${viejo ? 'viejo' : ''}">calendario Smiles ${hace(I.gen)}</span>
      <div class="seg" role="tablist">
        <button data-modo="barato" class="${s.modo === 'barato' ? 'on' : ''}">Más barato</button>
        <button data-modo="directo" class="${s.modo === 'directo' ? 'on' : ''}" ${hayDirectosMes ? '' : 'disabled title="Todavía no relevé los directos de este mes"'}>Solo directos</button>
      </div>
    </div>
    ${parcial}${sinDatos}
    ${calendario(s.mes, celdas, {sel: s.dia, marca: vta})}
    ${leyenda((hayDirectosMes && s.modo === 'barato' ? '<span>✈ = el directo más barato ese día</span>' : '') + (dest.length ? '<span>★ = destacado</span>' : '') + (vta ? '<span><i style="box-shadow:inset 0 0 0 2px var(--amber)"></i>tu vuelta</span>' : ''))}
    <p class="sub" style="margin-top:10px">${s.modo === 'barato'
      ? 'Es el precio más barato que Smiles tiene ese día, <b>muchas veces con escala</b>. Tocá un día para ver qué vuelos hay.'
      : `Precio del vuelo <b>directo</b> más barato de cada día (relevado en Smiles ${hace(S.d.directos?.generado)}).`}</p>
  </div>`;

  return cabecera + destacados + cal + (s.dia ? detalleDia(orig, I) : '') + vistaVuelta(orig, d);
}

function detalleDia(orig, I){
  const s = S.sel, iso = s.dia;
  const cal = I.m[iso];
  const dir = directosDe(orig, s.ap, iso);
  const ef = efectivoDe(orig, s.ap, iso);
  const um = usdMilla();
  const md = minDirecto(dir);
  const filasDir = (dir?.directos || []).map(x => `<div class="fila"><span>${aerol(x.aerolinea)} directo${x.vuelo ? ` <small>${esc(x.vuelo)} · ${x.sale}→${x.llega}${x.llega_dia ? '+1' : ''}</small>` : ''}${x.cabina ? ` <small>· ${esc(x.cabina)}</small>` : ''}${x.asientos ? ` <small>· ${x.asientos} asientos</small>` : ''}</span><span>${fmtN(x.millas)}</span></div>`).join('')
    + (dir?.con_escala || []).map(x => `<div class="fila"><span>${aerol(x.aerolinea)} <small>con ${x.escalas} escala${x.escalas > 1 ? 's' : ''}</small></span><span>${fmtN(x.millas)}</span></div>`).join('');
  const boxVuelos = dir
    ? `<div class="box"><h4>Vuelos ese día · millas</h4>${filasDir}<p class="sello" style="margin:6px 0 0">relevado en Smiles ${hace(S.d.directos?.generado)}</p></div>`
    : `<div class="box"><h4>Vuelos ese día</h4><p class="sub">El calendario no dice aerolínea ni escalas. Abrí el día en Smiles para verlo${S.d.directos ? ', o pedime que lo releve' : ''}.</p></div>`;

  // Efectivo: cada directo con su vuelo, y el más barato si es con escala.
  const efDirs = (ef?.directos || []).slice().sort((a, b) => a.precio - b.precio);
  const filasEf = efDirs.map(x => `<div class="fila"><span>${aerol(x.aerolinea)} directo <small>${esc(x.vuelo || '')}${x.sale ? ` · ${x.sale}→${x.llega}${x.llega_dia ? '+1' : ''}` : ''}</small></span><span>${fmtUSD(x.precio)}</span></div>`).join('')
    + (ef?.mas_barato && ef.mas_barato.escalas ? `<div class="fila"><span>Más barato <small>${(ef.mas_barato.aerolineas || []).map(aerol).join(' + ')} · ${ef.mas_barato.escalas} escala${ef.mas_barato.escalas > 1 ? 's' : ''}</small></span><span>${fmtUSD(ef.mas_barato.precio)}</span></div>` : '');
  // Comparar contra el MISMO vuelo en efectivo (misma aerolínea), no contra cualquiera.
  const mismo = md && efDirs.find(x => x.aerolinea === md.aerolinea);
  const cmp = md && mismo ? `<p class="sub" style="margin-top:6px">${aerol(md.aerolinea)} directo en millas: <b>≈ ${fmtUSD(md.millas * um)}</b> + tasas por persona${md.cabina === 'Premium Economy' ? ' <b>en Premium Economy</b>' : ''}; en efectivo, <b>${fmtUSD(mismo.precio)}</b>${md.cabina === 'Premium Economy' ? ' en económica' : ''}. ${md.millas * um < mismo.precio ? '<span class="ok">Conviene en millas.</span>' : '<span class="warn">Conviene pagar en efectivo.</span>'}</p>` : '';
  const boxEf = ef
    ? `<div class="box"><h4>En efectivo · Google Flights</h4>${filasEf || '<p class="sub">Sin directos ese día.</p>'}${cmp}
        <p class="sello" style="margin:6px 0 0">${S.d.efectivo?.con_valija ? 'con valija' : 'tarifa base: puede no incluir valija'} · ${hace(ef.consultado || S.d.efectivo?.generado)}</p></div>`
    : '';

  // total: ida elegida (directo si estás mirando directos) + vuelta fija
  const precioIda = s.modo === 'directo' && md ? md.millas : cal;
  const n = paxN();
  let vtaTxt = '';
  if(s.vuelta && s.vuelta > iso){
    const nn = noches(iso, s.vuelta);
    vtaTxt = `<span>vuelta ${fechaCorta(s.vuelta)} · ${nn} noches</span>`;
  }
  const total = precioIda ? `<div class="total"><b>${fmtN(precioIda * n)} millas</b>
      <span>la ida para los ${n} (${fmtN(precioIda)} c/u${s.modo === 'directo' && md ? ', directo' : ''})</span>
      <span>≈ ${fmtUSD(precioIda * n * um)} + tasas</span>${vtaTxt}</div>` : '';

  const btns = `<div class="btns">
      <a class="btn" href="${smilesIda(orig, s.ap, iso)}" target="_blank" rel="noopener">Abrir este día en Smiles</a>
      ${s.vuelta && s.vuelta > iso ? `<a class="btn sec" href="${smilesIdaVuelta(orig, s.ap, iso, s.vuelta)}" target="_blank" rel="noopener">Ida y vuelta en Smiles</a>` : ''}
    </div><p class="sello" style="margin-top:6px">Los links abren con ${paxTxt()}.</p>`;

  return `<div class="card" id="detalle">
    <h3>Ida · ${fechaCorta(iso)} · ${esc(orig)} → ${esc(s.ap)}</h3>
    <div class="det__grid">
      <div class="box"><h4>Calendario de Smiles</h4>
        <div class="fila"><span>Más barato del día <small>(puede tener escala)</small></span><span>${cal ? fmtN(cal) : '—'}</span></div>
        ${cal ? `<div class="fila"><span>En dólares <small>(lo que cuesta comprar esas millas)</small></span><span>≈ ${fmtUSD(cal * um)}</span></div>` : ''}
      </div>
      ${boxVuelos}${boxEf}
    </div>
    ${total}${btns}
  </div>`;
}

function vistaVuelta(orig, d){
  const s = S.sel;
  const ap = s.vAp || s.ap;
  const V = vueltas(s.dest, ap);
  if(s.vuelta){
    const iso = s.vuelta, mi = V.m[iso];
    const dir = directosDe(ap, orig, iso), md = minDirecto(dir);
    const ef = efectivoDe(ap, orig, iso);
    const filas = (dir?.directos || []).map(x => `<div class="fila"><span>${aerol(x.aerolinea)} directo</span><span>${fmtN(x.millas)}</span></div>`).join('')
      + (dir?.con_escala || []).map(x => `<div class="fila"><span>${aerol(x.aerolinea)} <small>con escala</small></span><span>${fmtN(x.millas)}</span></div>`).join('');
    return `<div class="card">
      <div class="cal__head"><h3>Vuelta · ${fechaCorta(iso)} · ${esc(ap)} → ${esc(orig)}</h3>
        <button class="btn sec" data-act="sinvuelta" style="margin-left:auto">Cambiar fecha</button></div>
      <div class="det__grid">
        <div class="box"><h4>Calendario de Smiles</h4><div class="fila"><span>Más barato del día</span><span>${mi ? fmtN(mi) : 'sin dato'}</span></div>
          <p class="sello" style="margin:6px 0 0">${V.g[iso] ? hace(V.g[iso]) : ''}</p></div>
        ${dir ? `<div class="box"><h4>Vuelos ese día · millas</h4>${filas}<p class="sello" style="margin:6px 0 0">relevado en Smiles ${hace(S.d.directos?.generado)}</p></div>` : ''}
        ${ef?.directo ? `<div class="box"><h4>En efectivo · Google Flights</h4><div class="fila"><span>Directo <small>${(ef.directo.aerolineas || []).map(aerol).join(' + ')}</small></span><span>${fmtUSD(ef.directo.precio)}</span></div></div>` : ''}
      </div>
      <div class="btns"><a class="btn sec" href="${smilesIda(ap, orig, iso)}" target="_blank" rel="noopener">Abrir la vuelta en Smiles</a></div>
    </div>`;
  }
  // sin vuelta fija: calendario de vueltas
  const meses = [...new Set(Object.keys(V.m).map(k => k.slice(0, 7)))].sort().filter(m => m >= hoyISO().slice(0, 7));
  if(!meses.length) return `<div class="card"><h3>Vuelta ${esc(ap)} → ${esc(orig)}</h3><p class="sub">Todavía no hay vueltas rastrilladas para este destino.</p></div>`;
  if(!meses.includes(s.vMes)) s.vMes = meses.find(m => m > s.mes) || meses.find(m => m >= s.mes) || meses[0];
  const celdas = {}; for(const [k, v] of Object.entries(V.m)) if(k.startsWith(s.vMes)) celdas[k] = {v};
  return `<div class="card">
    <div class="cal__head"><h3>Vuelta ${esc(ap)} → ${esc(orig)}</h3>
      <label class="fld" style="flex-direction:row;align-items:center;gap:8px">Mes<select id="fVMes">${meses.map(m => `<option value="${m}" ${m === s.vMes ? 'selected' : ''}>${mesLargo(m)}</option>`).join('')}</select></label>
      <span class="sello">${hace(V.gen)}</span></div>
    ${calendario(s.vMes, celdas, {attr: 'data-vdia'})}
    ${leyenda()}
    <p class="sub" style="margin-top:10px">Tocá un día para fijarlo como tu vuelta.</p>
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
    <p class="sub">Precio más barato de ida en millas por persona, por mes. La tira es el mes día por día (más alta y verde = más barata). Tocá un renglón para ver el calendario.</p>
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
      <div class="box"><h4>Vuelos día por día</h4><p class="sub">Aerolínea, directo o con escala, cabina y asientos. Smiles bloquea al robot para esto, así que se releva desde un navegador de verdad: pedímelo cuando quieras para el mes que estés mirando.</p>
        <p class="sello">${S.d.directos ? 'último relevamiento ' + hace(S.d.directos.generado) : 'sin relevamientos'}</p></div>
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
    const dia = e.target.closest('[data-dia]');
    if(dia && !dia.disabled){ s.dia = s.dia === dia.dataset.dia ? null : dia.dataset.dia; render();
      if(s.dia) $('#detalle')?.scrollIntoView({behavior: 'smooth', block: 'nearest'}); return; }
    const vd = e.target.closest('[data-vdia]');
    if(vd && !vd.disabled){ s.vuelta = vd.dataset.vdia; render(); return; }
    const ap = e.target.closest('[data-ap]');
    if(ap){ s.ap = ap.dataset.ap; s.vAp = ap.dataset.ap; s.dia = null; render(); return; }
    const modo = e.target.closest('[data-modo]');
    if(modo && !modo.disabled){ s.modo = modo.dataset.modo; render(); return; }
    const act = e.target.closest('[data-act]');
    if(act){
      if(act.dataset.act === 'plan') S.sel = selDesdePlan();
      if(act.dataset.act === 'sinvuelta'){ s.vMes = s.vuelta.slice(0, 7); s.vuelta = ''; }
      render(); return;
    }
    const ir = e.target.closest('[data-ir]');
    if(ir){
      const [dest, ap, ym] = ir.dataset.ir.split('|');
      const p = plan();
      Object.assign(s, {dest, ap, vAp: ap, mes: ym, dia: null, modo: 'barato'});
      if(!(p && p.destino === dest)) s.vuelta = '';
      else if(!s.vuelta) s.vuelta = p.vuelta?.fecha || '';
      S.view = 'viaje'; location.hash = ''; render(); window.scrollTo(0, 0);
    }
  });
  main.addEventListener('change', e => {
    const s = S.sel, t = e.target;
    if(t.id === 'fDest'){ const p = plan(); s.dest = t.value; s.ap = null; s.mes = null; s.dia = null; s.modo = 'barato';
      s.vuelta = p && p.destino === t.value ? (p.vuelta?.fecha || '') : ''; s.vAp = null; }
    if(t.id === 'fMes'){ s.mes = t.value; s.dia = null; }
    if(t.id === 'fVta'){ s.vuelta = t.value || ''; }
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
