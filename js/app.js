import { TEXTOS } from './i18n.js';

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------
const API = 'https://api.euskadi.eus/energy-efficiency';
const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

// Precios medios para hogares, con todos los impuestos (€/kWh de energía final).
const PRECIOS = {
  elec: { v: 0.2509, k: 'e_elec',
    es: 'Eurostat (nrg_pc_204), España, 1.er semestre de 2026, hogares de 2.500-4.999 kWh/año',
    eu: 'Eurostat (nrg_pc_204), Espainia, 2026ko 1. seihilekoa, 2.500-4.999 kWh/urteko etxeak' },
  gas: { v: 0.0787, k: 'e_gas',
    es: 'Eurostat (nrg_pc_202), España, 1.er semestre de 2026, hogares de 20-199 GJ/año',
    eu: 'Eurostat (nrg_pc_202), Espainia, 2026ko 1. seihilekoa, 20-199 GJ/urteko etxeak' },
  gasoleo: { v: 0.1357, k: 'e_gasoleo',
    es: 'Boletín Petrolero, semana del 23-11-2026: 1.357,12 € por 1.000 litros; 10 kWh por litro',
    eu: 'Petrolio Buletina, 2026-11-23ko astea: 1.357,12 € 1.000 litroko; 10 kWh litroko' },
  glp: { v: 0.1230, k: 'e_glp',
    es: 'Butano envasado, precio máximo regulado (BOE de 16-11-2026) con impuestos; 12,7 kWh por kg',
    eu: 'Butano ontziratua, gehieneko prezio arautua (2026-11-16ko BOE) zergekin; 12,7 kWh kiloko' },
  pellet: { v: 0.0728, k: 'e_pellet',
    es: 'AVEBIOM, índice de precios de la biomasa, 1.er trimestre de 2026 (pellet a granel)',
    eu: 'AVEBIOM, biomasaren prezio-indizea, 2026ko 1. hiruhilekoa (pellet solteak)' },
};
// Coeficientes de paso de energía final a energía primaria no renovable
// (documento reconocido del RITE, «Factores de emisión de CO2 y coeficientes de paso», 2016).
const FACTOR_EPNR = { elec: 1.954, gas: 1.190, gasoleo: 1.179, glp: 1.201, pellet: 0.085 };

const COLOR = { A: '#00843d', B: '#4cb847', C: '#bfd730', D: '#fff200', E: '#fcb814', F: '#f37021', G: '#d71920' };

// ---------------------------------------------------------------------------
// Estado e idioma
// ---------------------------------------------------------------------------
const estado = { lang: 'eu', munis: [], eus: null, porId: new Map(), ultimo: null, edificios: [] };
const $ = (s, el = document) => el.querySelector(s);
const t = (k, v = {}) => (TEXTOS[estado.lang][k] ?? TEXTOS.es[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const fmt = (n, d = 0) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: d, minimumFractionDigits: d, useGrouping: 'always' }).format(n);
const euros = (n) => fmt(Math.round(n / 10) * 10);
// En euskera el símbolo de porcentaje va delante: «% 92».
const pc = (txt) => (estado.lang === 'eu' ? `% ${txt}` : `${txt} %`);
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function idiomaInicial() {
  const p = new URLSearchParams(location.search).get('lang');
  if (p === 'eu' || p === 'es') return p;
  try { const g = localStorage.getItem('lang'); if (g === 'eu' || g === 'es') return g; } catch {}
  const nav = (navigator.languages || [navigator.language || 'eu']).map((x) => x.toLowerCase());
  const eu = nav.findIndex((x) => x.startsWith('eu'));
  const es = nav.findIndex((x) => x.startsWith('es'));
  if (eu !== -1 && (es === -1 || eu < es)) return 'eu';
  return es !== -1 ? 'es' : 'eu';
}

function aplicarIdioma(lang) {
  estado.lang = lang;
  document.documentElement.lang = lang;
  try { localStorage.setItem('lang', lang); } catch {}
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  document.querySelectorAll('.lang__btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  document.title = `Etxekontu · ${t('hero_title')}`;
  pintarDatosEuskadi();
  pintarPrecios();
  if (estado.ultimo) repintarResultado();
}

// ---------------------------------------------------------------------------
// Llamadas a la API
// ---------------------------------------------------------------------------
async function pedir(url, intentos = 2) {
  for (let i = 0; i < intentos; i++) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctl.signal });
      clearTimeout(to);
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
    } catch (e) { clearTimeout(to); if (i === intentos - 1) throw e; }
    await new Promise((res) => setTimeout(res, 600));
  }
  throw new Error('api');
}

const urlBusca = (v2, c, m, q, pag, extra) => `${API}${v2 ? '/v2' : ''}/certificates/counties/${c}/municipalities/${m}?address=${encodeURIComponent(q)}&itemsOfPage=100&currentPage=${pag}${extra}`;

// Pide la primera página y, si hay más, hasta `maxPag` páginas en paralelo.
async function pedirPaginas(v2, c, m, q, extra = '', maxPag = 5) {
  const primera = await pedir(urlBusca(v2, c, m, q, 1, extra));
  if (!primera) return { items: [], total: 0 };
  const clave = (d) => d?.items || d?.certificates || [];
  let items = clave(primera);
  const paginas = Math.min(primera.totalPages || 1, maxPag);
  if (paginas > 1) {
    const resto = await Promise.all(Array.from({ length: paginas - 1 }, (_, i) => pedir(urlBusca(v2, c, m, q, i + 2, extra)).catch(() => null)));
    resto.forEach((d) => { items = items.concat(clave(d)); });
  }
  return { items, total: primera.totalItems || items.length };
}
async function buscarAmbos(c, m, q, extra, maxPag) {
  const [a, b] = await Promise.all([pedirPaginas(false, c, m, q, extra, maxPag), pedirPaginas(true, c, m, q, extra, maxPag).catch(() => ({ items: [], total: 0 }))]);
  return { certs: [...a.items.map(normLegacy), ...b.items.map(normV2)], total: a.total + b.total, leidos: a.items.length + b.items.length };
}

// ---------------------------------------------------------------------------
// Normalización de los dos esquemas de la API (histórico y V2)
// ---------------------------------------------------------------------------
function tipoEnergia(s) {
  const x = norm(s);
  if (!x) return null;
  if (x.includes('gas natural') || x === 'gasnatural') return 'gas';
  if (x.includes('elect') || x.includes('aerotermia') || x.includes('geotermia') || x.includes('bomba')) return 'elec';
  if (x.includes('gasoleo') || x.includes('dieselc')) return 'gasoleo';
  if (x.includes('glp') || x.includes('butano') || x.includes('propano')) return 'glp';
  if (x.includes('pellet')) return 'pellet';
  if (x.includes('biomasa') || x.includes('lena') || x.includes('madera')) return 'biomasa';
  if (x.includes('carbon') || x.includes('coal')) return 'carbon';
  return null;
}
const VECTOR_LEGACY = { naturalGas: 'gas', dieselC: 'gasoleo', glp: 'glp', coal: 'carbon', pelletBiomass: 'pellet', otherBiomass: 'biomasa',
  peninsularElectricity: 'elec', balearicElectricity: 'elec', canaryElectricity: 'elec', ceutaMelillaElectricity: 'elec', biofuel: 'biomasa' };

function normLegacy(it) {
  const loc = it.location || {};
  const vec = {};
  const fev = it.consume?.finalEnergyVector || {};
  for (const [k, v] of Object.entries(fev)) {
    const tipo = VECTOR_LEGACY[k] || tipoEnergia(k);
    const kwh = (+v?.heating || 0) + (+v?.acs || 0) + (+v?.refrigeration || 0);
    if (tipo && kwh > 0) vec[tipo] = (vec[tipo] || 0) + kwh;
  }
  const pnr = it.consume?.primaryNoRenewableEnergy || {};
  return {
    id: it.certificateId, reg: it.registrationNumber, letra: it.energyRating, letraCO2: it.energyEmissionsRating,
    epnr: +it.consumption || null, co2: +it.emissions || null, anio: it.constructionYear, tipo: it.type,
    viviendas: Math.max(1, +it.numberOfHouses || 1), unidad: loc.addressDetail || it.name || '',
    via: loc.street, tipoVia: loc.roadType || '', portal: String(loc.portal ?? ''), cp: loc.postalCode, muni: loc.municipality,
    portalId: String(it.portalId || loc.portalId || ''), inicio: it.startDate, fin: it.endDate,
    area: +it.geometryGeneralData?.habitableArea || null, vectores: vec,
    epnrPartes: { cal: +pnr.heating || 0, acs: +pnr.acs || 0, ref: +pnr.refrigeration || 0 },
    calTipo: tipoEnergia(it.heating?.energyType), calEquipo: it.heating?.mainEquipment, calTexto: it.heating?.energyType,
    acsTipo: tipoEnergia(it.acs?.energyType), mejoras: [], enlace: it.mainEntityOfPage || null, v2: false,
  };
}

// La V2 trae algunos bloques como árboles XML convertidos a JSON.
const hijos = (n) => (n && Array.isArray(n.children) ? n.children : []);
const hijo = (n, nombre) => hijos(n).find((c) => c.name === nombre);
const texto = (n) => (n && hijos(n)[0]?.text) ?? null;
const numero = (n) => { const x = parseFloat(String(texto(n) ?? '').replace(',', '.')); return Number.isFinite(x) ? x : null; };

function normV2(it) {
  const loc = it.location || {}, b = it.buildingData || {}, c = it.certificateData || {}, ind = it.indicators || {}, ins = it.installations || {};
  const vec = {};
  for (const el of it.indicators?.finalEnergyVectors?.elements || []) {
    for (const v of hijos(el)) {
      const tipo = tipoEnergia(texto(hijo(v, 'Nombre')));
      const cons = hijo(v, 'Consumo');
      const kwh = (numero(hijo(cons, 'Cal')) || 0) + (numero(hijo(cons, 'Acs')) || 0) + (numero(hijo(cons, 'Ref')) || 0);
      if (tipo && kwh > 0) vec[tipo] = (vec[tipo] || 0) + kwh;
    }
  }
  const mejoras = [];
  for (const el of it.improvements?.measures?.elements || []) {
    if (el.name !== 'MedidaMejora') continue;
    const indm = hijo(el, 'Indicadores');
    mejoras.push({
      nombre: (texto(hijo(el, 'Nombre')) || '').trim(),
      coste: texto(hijo(el, 'CosteEstimado')),
      finalTot: numero(hijo(hijo(indm, 'EnergiaFinal'), 'Tot')),
      letra: texto(hijo(hijo(hijo(el, 'Calificacion'), 'EnergiaPrimariaNoRenovable'), 'Tot')),
    });
  }
  return {
    id: it.id, reg: it.registrationNumber, letra: it.rating?.nonRenewablePrimaryEnergyTotal, letraCO2: it.rating?.emissionsTotal,
    epnr: +ind.nonRenewablePrimaryEnergyTotal || null, co2: +ind.emissionsTotal || null, anio: b.constructionYear, tipo: b.scale || b.useCode,
    viviendas: Math.max(1, +b.numberOfDwellings || 1), unidad: loc.floorOrUnit || b.name || '',
    via: loc.street, tipoVia: loc.roadType || '', portal: String(loc.portalDescription ?? ''), cp: loc.postalCode, muni: loc.municipality,
    portalId: String(loc.portalId || ''), inicio: c.startDate, fin: c.endDate,
    area: +b.usefulArea || +b.calculationArea || null, vectores: vec,
    epnrPartes: { cal: +ind.nonRenewablePrimaryEnergyHeating || 0, acs: +ind.nonRenewablePrimaryEnergyHotWater || 0, ref: 0 },
    finalTot: +ind.finalEnergyTotal || null,
    calTipo: tipoEnergia(ins.heatingEnergyType), calEquipo: ins.heatingMainEquipment, calTexto: ins.heatingEnergyType,
    acsTipo: tipoEnergia(ins.hotWaterEnergyType), mejoras, enlace: null, v2: true,
  };
}

// ---------------------------------------------------------------------------
// Coste teórico por vivienda
// ---------------------------------------------------------------------------
function coste(c) {
  if (!c.area || c.area <= 0) return null;
  const areaViv = c.area / c.viviendas;
  if (areaViv < 15 || areaViv > 600) return null;
  let total = 0, metodo = null;
  const vec = c.vectores || {};
  const kwhTot = Object.values(vec).reduce((a, b) => a + b, 0);
  if (kwhTot > 0) {
    const sinPrecio = Object.entries(vec).filter(([k]) => !PRECIOS[k]).reduce((a, [, v]) => a + v, 0);
    if (sinPrecio / kwhTot > 0.15) return null;
    for (const [k, v] of Object.entries(vec)) if (PRECIOS[k]) total += v * PRECIOS[k].v;
    total *= kwhTot / (kwhTot - sinPrecio);
    metodo = 'vectores';
  } else {
    const cal = c.calTipo, acs = c.acsTipo || c.calTipo;
    if (!PRECIOS[cal]) return null;
    const p = c.epnrPartes;
    if (p.cal + p.acs + p.ref > 0) {
      total = (p.cal / FACTOR_EPNR[cal]) * PRECIOS[cal].v
        + (PRECIOS[acs] ? (p.acs / FACTOR_EPNR[acs]) * PRECIOS[acs].v : (p.acs / FACTOR_EPNR[cal]) * PRECIOS[cal].v)
        + (p.ref / FACTOR_EPNR.elec) * PRECIOS.elec.v;
    } else if (c.epnr) {
      total = (c.epnr / FACTOR_EPNR[cal]) * PRECIOS[cal].v;
    } else return null;
    metodo = 'epnr';
  }
  const anual = total * areaViv;
  if (!(anual > 20 && anual < 20000)) return null;
  return { anual, mes: anual / 12, metodo, areaViv };
}

function precioPrincipal(c) {
  const vec = c.vectores || {};
  const top = Object.entries(vec).filter(([k]) => PRECIOS[k]).sort((a, b) => b[1] - a[1])[0];
  return PRECIOS[top?.[0] || c.calTipo]?.v || null;
}

function ahorroMejora(c, m) {
  if (!m.finalTot || !c.finalTot || !c.area) return null;
  const p = precioPrincipal(c);
  if (!p) return null;
  const ahorro = (c.finalTot - m.finalTot) * (c.area / c.viviendas) * p;
  return ahorro > 5 ? ahorro : null;
}

// ---------------------------------------------------------------------------
// Búsqueda
// ---------------------------------------------------------------------------
// Otros nombres de uso común (euskera o castellano) que no figuran en el nombre oficial.
const ALIAS_MUNI = {
  bilbo: 'Bilbao', laguardia: 'Laguardia', biasteri: 'Laguardia', renteria: 'Errenteria', fuenterrabia: 'Hondarribia',
  pasajes: 'Pasaia', guernica: 'Gernika-Lumo', lequeitio: 'Lekeitio', vergara: 'Bergara', onate: 'Oñati', zarauz: 'Zarautz',
  motrico: 'Mutriku', deva: 'Deba', guetaria: 'Getaria', zumaya: 'Zumaia', plencia: 'Plentzia', guecho: 'Getxo',
  baracaldo: 'Barakaldo', santurce: 'Santurtzi', munguia: 'Mungia', galdacano: 'Galdakao', echevarri: 'Etxebarri',
  sondica: 'Sondika', lejona: 'Leioa', sopelana: 'Sopela', marquina: 'Markina-Xemein', azcoitia: 'Azkoitia',
  azpeitia: 'Azpeitia', legazpia: 'Legazpi', villafranca: 'Ordizia', mondragon: 'Arrasate / Mondragón',
  oyon: 'Oyón-Oion', trapaga: 'Valle de Trápaga-Trapagaran', trapagaran: 'Valle de Trápaga-Trapagaran',
};
function buscarMuni(txt) {
  const n = norm(txt);
  if (!n) return null;
  const partes = (m) => norm(m.n).split(/[\/-]/).map((s) => s.trim());
  const alias = ALIAS_MUNI[n] && norm(ALIAS_MUNI[n]);
  return estado.munis.find((m) => norm(m.n) === n)
    || estado.munis.find((m) => partes(m).includes(n))
    || (alias && estado.munis.find((m) => norm(m.n) === alias))
    || null;
}

// La API busca por el nombre de la vía sin su tipo («Libertad 10», no «Avenida de la Libertad 10»).
const TIPOS_VIA = new Set(['calle', 'c', 'cl', 'kalea', 'k', 'avenida', 'avda', 'av', 'etorbidea', 'etorb', 'hiribidea', 'plaza', 'pza', 'pl',
  'enparantza', 'plazuela', 'paseo', 'pso', 'pasealekua', 'camino', 'bidea', 'carretera', 'ctra', 'errepidea', 'ronda', 'travesia',
  'zeharkalea', 'alameda', 'zumarkalea', 'barrio', 'auzoa', 'bo', 'callejon', 'kalexka', 'cuesta', 'aldapa', 'ibilbidea', 'glorieta',
  'urbanizacion', 'urb', 'grupo', 'taldea', 'muelle', 'kaia', 'pasaje', 'pasabidea', 'parque', 'parkea']);
const ARTICULOS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'da', 'do']);
function limpiarCalle(calle) {
  const pal = (calle || '').replace(/[.,/]/g, ' ').split(/\s+/).filter(Boolean);
  const utiles = pal.filter((w) => !TIPOS_VIA.has(norm(w)) && !ARTICULOS.has(norm(w)));
  return (utiles.length ? utiles : pal).join(' ');
}
// Si no hay resultado: la palabra más larga, y sin la terminación vasca -ko/-eko («Algortako» → «Algorta»).
function alternativasCalle(calle) {
  const pal = calle.split(' ');
  const larga = [...pal].sort((x, y) => y.length - x.length)[0] || '';
  const out = [];
  if (pal.length > 1 && larga) out.push(larga);
  const sinKo = larga.replace(/(e?ko|ren)$/i, '');
  if (sinKo !== larga && sinKo.length >= 3) out.push(sinKo);
  // Grafía vasca y castellana: «Viteri» / «Biteri».
  const vb = { v: 'b', b: 'v', V: 'B', B: 'V' }[larga[0]];
  if (vb) out.push(vb + larga.slice(1));
  return out;
}

function estadoMsg(html, tipo = '') {
  const s = $('#status');
  s.className = `status ${tipo}`;
  s.innerHTML = html;
}

// Dirección con el tipo de vía, que distingue calles del mismo nombre («Kalea/Calle» y «Ibilbidea/Paseo» La Florida):
// «La Florida kalea 1» en euskera y «Calle La Florida 1» en castellano.
function direccion(e) {
  const [eu, es] = (e.tipoVia || '').split('/').map((x) => x.trim());
  const tipo = estado.lang === 'eu' ? eu : (es || eu);
  if (!tipo) return `${e.via || ''} ${e.portal || ''}`.trim();
  return estado.lang === 'eu' ? `${e.via} ${tipo.toLowerCase()} ${e.portal}` : `${tipo} ${e.via} ${e.portal}`;
}

function agrupar(certs) {
  const map = new Map();
  for (const c of certs) {
    const k = c.portalId || `${c.via}|${c.portal}`;
    if (!map.has(k)) map.set(k, { id: k, via: c.via, tipoVia: c.tipoVia, portal: c.portal, cp: c.cp, muni: c.muni, certs: [] });
    map.get(k).certs.push(c);
  }
  const lista = [...map.values()];
  const numPortal = (p) => parseInt(p, 10) || 0;
  lista.sort((a, b) => (a.via || '').localeCompare(b.via || '', 'es') || (a.tipoVia || '').localeCompare(b.tipoVia || '', 'es')
    || numPortal(a.portal) - numPortal(b.portal));
  return lista;
}

async function buscar({ muni, calle, num }, empujar = true) {
  const via = limpiarCalle(calle);
  estado.ultimo = { muni, calle, num, edificio: null };
  $('#results').innerHTML = '';
  estadoMsg(`<span class="spinner" aria-hidden="true"></span>${esc(t('st_searching'))}`, 'is-busy');
  if (empujar) actualizarURL();
  try {
    const resumido = num ? '' : '&summarized=true';
    const consulta = (v) => buscarAmbos(muni.c, muni.m, num ? `${v} ${num}` : v, resumido, num ? 5 : 3);
    let r = await consulta(via);
    for (const alt of alternativasCalle(via)) {
      if (r.certs.length) break;
      r = await consulta(alt);
    }
    let certs = r.certs;
    if (num) certs = certs.filter((c) => norm(c.portal).replace(/\s/g, '') === norm(num).replace(/\s/g, '') || norm(c.portal).startsWith(norm(num) + ' '));
    const edificios = agrupar(certs);
    estado.edificios = edificios;
    if (!edificios.length) { estadoMsg(esc(t('st_none')), 'is-warn'); return; }
    if (edificios.length === 1) { await abrirEdificio(edificios[0], resumido !== ''); return; }
    pintarLista(edificios, r.total > r.leidos);
  } catch (e) {
    console.error(e);
    estadoMsg(esc(t('st_error')), 'is-error');
  }
}

function pintarLista(edificios, muchos) {
  const max = 60;
  estadoMsg(esc(muchos ? t('st_many', { n: Math.min(max, edificios.length) }) : t('st_buildings', { n: edificios.length })));
  const ul = document.createElement('ul');
  ul.className = 'blist';
  for (const e of edificios.slice(0, max)) {
    const li = document.createElement('li');
    const letras = LETRAS.filter((l) => e.certs.some((c) => c.letra === l));
    li.innerHTML = `<button type="button" class="bitem"><span class="bitem__addr">${esc(direccion(e))}</span>
      <span class="bitem__meta">${esc(e.cp || '')} ${esc(e.muni || '')} · ${esc(e.certs.length === 1 ? t('b_certs_one') : t('b_certs', { n: e.certs.length }))}</span>
      <span class="bitem__letters" aria-hidden="true">${letras.map((l) => `<b class="pill l-${l}">${l}</b>`).join('')}</span></button>`;
    li.querySelector('button').addEventListener('click', () => abrirEdificio(e, true));
    ul.appendChild(li);
  }
  $('#results').innerHTML = '';
  $('#results').appendChild(ul);
}

async function abrirEdificio(e, recargar) {
  estado.ultimo.edificio = e;
  let certs = e.certs;
  if (recargar) {
    estadoMsg(`<span class="spinner" aria-hidden="true"></span>${esc(t('st_searching'))}`, 'is-busy');
    try {
      const { muni } = estado.ultimo;
      const q = `${e.via} ${e.portal}`;
      const { certs: todos } = await buscarAmbos(muni.c, muni.m, q, '', 5);
      const mios = todos.filter((c) => (c.portalId || `${c.via}|${c.portal}`) === e.id);
      if (mios.length) certs = mios;
    } catch (err) { console.error(err); }
  }
  e.certs = certs;
  estado.ultimo.edificio = e;
  if (estado.ultimo.num === '' || !estado.ultimo.num) { estado.ultimo.numElegido = e.portal; actualizarURL(); }
  pintarEdificio(e);
}

// ---------------------------------------------------------------------------
// Pintar el edificio
// ---------------------------------------------------------------------------
function esLocal(c) {
  return /terciario|otros ?usos|^local/i.test(c.tipo || '') || /^local|\blocal\b/i.test(c.unidad || '');
}
function vigente(c) { return c.fin ? new Date(c.fin) >= new Date() : true; }
const HILAK = ['urtarrila', 'otsaila', 'martxoa', 'apirila', 'maiatza', 'ekaina', 'uztaila', 'abuztua', 'iraila', 'urria', 'azaroa', 'abendua'];
// true si el número, leído en euskera, acaba en consonante (bat, bost, hamar, ehun): pide «e» de apoyo (2025eko).
function kontsonantez(n) {
  const h = n % 100, u = n % 10, t = Math.floor(h / 10);
  if (h === 0) return n % 1000 !== 0;
  if (u === 1) return t % 2 === 0;
  if (u === 5) return true;
  if (u === 0) return t % 2 === 1;
  return false;
}
function fecha(s) {
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(+d)) return '';
  if (estado.lang === 'eu') {
    const y = d.getFullYear(), g = d.getDate();
    return `${y}${kontsonantez(y) ? 'eko' : 'ko'} ${HILAK[d.getMonth()]}ren ${g}${g === 11 || g === 31 ? '' : 'a'}`;
  }
  return d.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' });
}
// Valores frecuentes del registro (vienen en castellano) traducidos al euskera.
const DATO_EU = { 'electricidad': 'Elektrizitatea', 'gas natural': 'Gas naturala', 'gasoleo': 'Gasolioa', 'glp (butano, propano...)': 'GLP (butanoa, propanoa…)',
  'biomasa no densificada': 'Trinkotu gabeko biomasa', 'pellets': 'Pelletak', 'caldera convencional': 'Galdara konbentzionala', 'caldera condensacion': 'Kondentsazio-galdara',
  'caldera estandar': 'Galdara estandarra', 'caldera baja temperatura': 'Tenperatura baxuko galdara', 'efecto joule': 'Joule efektua', 'bomba de calor': 'Bero-ponpa',
  'equipos individuales': 'Banakako ekipoak', 'equipos centralizados': 'Ekipo zentralizatuak', 'caldera de biomasa': 'Biomasa-galdara' };
function dato(v) { if (estado.lang !== 'eu' || !v) return v; return DATO_EU[norm(v)] || v; }

function ordenUnidad(a, b) {
  return (a.unidad || '').localeCompare(b.unidad || '', 'es', { numeric: true });
}

function etiqueta(c) {
  const u = (c.unidad || '').trim();
  if (c.viviendas > 1 || /bloquedevivienda|vivienda bloque/i.test(c.tipo || '') && !u) return t('whole');
  return u || t('dwelling');
}

function pintarEdificio(e) {
  const certs = [...e.certs].sort((a, b) => (esLocal(a) - esLocal(b)) || (vigente(b) - vigente(a)) || ordenUnidad(a, b));
  const costes = certs.filter((c) => !esLocal(c)).map(coste).filter(Boolean).map((x) => x.anual);
  const min = Math.min(...costes), max = Math.max(...costes);
  const muni = estado.ultimo.muni;
  const st = muni && estado.porId.get(muni.id);
  const letrasEd = [...new Set(certs.filter((c) => !esLocal(c)).map((c) => c.letra).filter(Boolean))];
  const resumen = costes.length > 1 && max - min >= 20
    ? t('b_summary', { min: euros(min), max: euros(max) })
    : costes.length ? t('b_summary_one', { x: euros(costes[0]) }) : '';

  const html = `
  <article class="building" aria-labelledby="b-title">
    <div class="building__head">
      <div>
        <h2 id="b-title" tabindex="-1">${esc(direccion(e))}</h2>
        <p class="muted">${esc(e.cp || '')} ${esc(e.muni || '')} · ${esc(certs.length === 1 ? t('b_certs_one') : t('b_certs', { n: certs.length }))}</p>
      </div>
      <div class="building__actions">
        ${estado.edificios.length > 1 ? `<button type="button" class="btn btn--ghost" id="b-back">${esc(t('b_back'))}</button>` : ''}
        <button type="button" class="btn btn--ghost" id="b-share">${esc(t('share'))}</button>
      </div>
    </div>
    ${resumen ? `<p class="building__sum">${esc(resumen)}${letrasEd.length > 1 ? ` <span class="muted">${esc(t('b_spread'))}</span>` : ''}</p>` : ''}
    <ul class="units">${certs.map(tarjeta).join('')}</ul>
    ${st ? comparacion(st, letrasEd) : ''}
    <div class="tips">
      <section class="tip card"><h3>${esc(t('rent_title'))}</h3><p>${esc(t('rent_text'))}</p></section>
      <section class="tip card"><h3>${esc(t('own_title'))}</h3><p>${esc(t('own_text'))}</p>
        <ul class="links">
          <li><a href="https://www.euskadi.eus/gobierno-vasco/-/rehabilitacion-patrimonio-urbanizado/" rel="noopener">${esc(t('own_link1'))}</a></li>
          <li><a href="https://www.eve.eus/" rel="noopener">${esc(t('own_link2'))}</a></li>
        </ul></section>
    </div>
  </article>`;
  $('#results').innerHTML = html;
  anchos($('#results'));
  if (st) pintarUdalmap(st);
  estadoMsg('');
  $('#b-back')?.addEventListener('click', () => { estado.ultimo.edificio = null; estado.ultimo.numElegido = null; actualizarURL(); pintarLista(estado.edificios, false); $('#results .bitem')?.focus(); });
  $('#b-share')?.addEventListener('click', compartir);
  $('#b-title').focus();
}

function tarjeta(c) {
  const local = esLocal(c);
  const k = local ? null : coste(c);
  const viva = vigente(c);
  const filas = [
    [t('k_consumption'), c.epnr ? `${fmt(c.epnr, 1)} kWh/m²` : null],
    [t('k_emissions'), c.co2 ? `${fmt(c.co2, 1)} kg/m²` : null],
    [t('k_year'), c.anio || null],
    [t('k_area'), c.area ? `${fmt(c.area / c.viviendas, 0)} m²` : null],
    [t('k_heating'), [dato(c.calEquipo), dato(c.calTexto)].filter(Boolean).join(' · ') || null],
    [viva ? t('k_valid') : t('k_expired'), fecha(c.fin) || null],
    [t('k_reg'), c.reg],
    [t('k_method'), k ? (k.metodo === 'vectores' ? t('m_vectors') : t('m_epnr')) : null],
  ].filter(([, v]) => v);
  const mejoras = c.mejoras.filter((m) => m.nombre).map((m) => {
    const ah = ahorroMejora(c, m);
    const extra = [ah ? t('saving', { x: euros(ah) }) : null, m.coste ? t('imp_cost', { x: m.coste.replace('>', '> ') }) : null].filter(Boolean).join(' · ');
    return `<li><strong>${esc(m.nombre)}</strong>${m.letra ? ` <b class="pill l-${esc(m.letra)}" aria-label="${esc(t('letter_aria', { l: m.letra }))}">${esc(m.letra)}</b>` : ''}${extra ? `<br><span class="muted">${esc(extra)}</span>` : ''}</li>`;
  }).join('');
  const letra = LETRAS.includes(c.letra) ? c.letra : '?';
  return `<li class="unit card${viva ? '' : ' is-expired'}">
    <div class="unit__main">
      <div class="unit__letter l-${letra}" role="img" aria-label="${esc(t('letter_label'))}: ${esc(letra)}"><span aria-hidden="true">${esc(letra)}</span></div>
      <div class="unit__body">
        <h3 class="unit__name">${esc(local ? `${t('local')} · ${c.unidad || ''}` : etiqueta(c))}${viva ? '' : ` <span class="tag">${esc(t('k_expired'))}</span>`}</h3>
        ${k ? `<p class="unit__cost"><span class="sr-only">${esc(t('cost_label'))}: </span><strong>${euros(k.anual)}</strong> ${esc(t('per_year'))}</p>
              <p class="unit__sub">${esc(t('cost_label'))} · ${esc(t('per_month', { x: fmt(Math.round(k.mes / 5) * 5) }))}${c.viviendas > 1 ? ` · ${esc(t('per_dwelling', { n: c.viviendas }))}` : ''}</p>`
            : `<p class="unit__sub">${esc(local ? t('local_note') : t('no_cost'))}</p>`}
      </div>
    </div>
    <details class="unit__more"><summary>${esc(t('details'))}</summary>
      <dl class="kv">${filas.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
      ${mejoras ? `<h4>${esc(t('improvements'))}</h4><ul class="imps">${mejoras}</ul>` : ''}
      ${c.enlace ? `<p><a href="${esc(c.enlace)}" rel="noopener">${esc(t('official'))}</a></p>` : ''}
    </details>
  </li>`;
}

function comparacion(st, letrasEd) {
  const totM = LETRAS.reduce((a, l) => a + (st.dist[l] || 0), 0);
  const totE = LETRAS.reduce((a, l) => a + (estado.eus.dist[l] || 0), 0);
  const efg = Math.round(100 * ((st.dist.E || 0) + (st.dist.F || 0) + (st.dist.G || 0)) / totM);
  const filas = LETRAS.map((l) => ({ l, m: (st.dist[l] || 0) / totM, e: (estado.eus.dist[l] || 0) / totE, aqui: letrasEd.includes(l) }));
  const maxv = Math.max(...filas.map((f) => Math.max(f.m, f.e)));
  const pct = (x) => pc(fmt(100 * x, x < 0.1 && x > 0 ? 1 : 0));
  return `<section class="cmp card" aria-labelledby="cmp-title">
    <h3 id="cmp-title">${esc(t('cmp_title'))}</h3>
    <p>${esc(t('cmp_text', { muni: nombreMuni(st), n: fmt(st.cert), p: efg }))}${st.coste ? ` ${esc(t('cmp_cost', { muni: nombreMuni(st), x: euros(st.coste) }))}` : ''}</p>
    <p class="muted" id="cmp-udal" data-muni="${esc(st.id)}"></p>
    <figure class="hb">
      <figcaption class="legend"><span><i class="sw sw--m"></i>${esc(t('cmp_muni'))}: ${esc(nombreMuni(st))}</span><span><i class="sw sw--e"></i>${esc(t('cmp_eus'))}</span><span><i class="sw sw--h"></i>${esc(t('cmp_this'))}</span></figcaption>
      <ul class="hb__list">${filas.map((f) => `<li class="hb__row${f.aqui ? ' is-here' : ''}">
        <span class="hb__l pill l-${f.l}">${f.l}</span>
        <span class="hb__track"><span class="hb__bar" data-c="${COLOR[f.l]}" data-w="${(100 * f.m / maxv).toFixed(1)}"></span><span class="hb__bar hb__bar--e" data-w="${(100 * f.e / maxv).toFixed(1)}"></span></span>
        <span class="hb__v"><span class="sr-only">${esc(t('cmp_muni'))}: </span>${pct(f.m)} <span class="muted"><span class="sr-only">${esc(t('cmp_eus'))}: </span>· ${pct(f.e)}</span>${f.aqui ? ` <strong class="here">${esc(t('cmp_this'))}</strong>` : ''}</span>
      </li>`).join('')}</ul>
    </figure>
  </section>`;
}

function nombreMuni(m) { return m.n; }

// Dato en directo de la API de Udalmap: % de viviendas familiares con más de 50 años (indicador 69).
const UDALMAP = 'https://api.euskadi.eus/udalmap/indicators/69';
const cacheUdal = new Map();
async function datoUdalmap(ruta) {
  if (!cacheUdal.has(ruta)) cacheUdal.set(ruta, pedir(`${UDALMAP}/${ruta}`, 1).catch(() => null));
  const d = await cacheUdal.get(ruta);
  const lista = d?.municipalities || d?.entities || (d?.years ? [d] : []);
  const anios = lista[0]?.years?.[0];
  if (!anios) return null;
  const y = Object.keys(anios).sort().pop();
  return { y, v: anios[y] };
}
async function pintarUdalmap(st) {
  const [m, e] = await Promise.all([datoUdalmap(`municipalities/${st.id}`), datoUdalmap('entities/00000')]);
  const el = document.getElementById('cmp-udal');
  if (!el || el.dataset.muni !== st.id || !m || !e) return;
  el.textContent = t('cmp_old', { muni: nombreMuni(st), p: fmt(m.v, 0), y: m.y, e: fmt(e.v, 0) });
}

function tablaDetalles(cab, filas) {
  return `<details class="tbl-more"><summary>${esc(t('table_show'))}</summary><div class="table-wrap"><table class="tbl">
    <thead><tr>${cab.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${filas.map((f) => `<tr>${f.map((v, i) => (i === 0 ? `<th scope="row">${esc(v)}</th>` : `<td>${esc(v)}</td>`)).join('')}</tr>`).join('')}</tbody>
  </table></div></details>`;
}

function repintarResultado() {
  const u = estado.ultimo;
  if (!u) return;
  if (u.edificio) pintarEdificio(u.edificio);
  else if (estado.edificios.length > 1) pintarLista(estado.edificios, false);
}

// ---------------------------------------------------------------------------
// Datos de Euskadi (gráficos)
// ---------------------------------------------------------------------------
function barras(id, titulo, filas) {
  const el = document.getElementById(id);
  if (!el) return null;
  const maxv = Math.max(...filas.map((f) => f.v));
  el.innerHTML = `<figcaption>${esc(titulo)}</figcaption><ul class="hb__list">${filas.map((f) => `<li class="hb__row">
      <span class="hb__l${f.ancho ? ' hb__l--wide' : ''}">${esc(f.l)}</span>
      <span class="hb__track"><span class="hb__bar" data-w="${(100 * f.v / maxv).toFixed(1)}" data-c="${f.c}"></span></span>
      <span class="hb__v">${esc(f.txt)}</span></li>`).join('')}</ul>`;
  anchos(el);
  return el;
}

// La política de seguridad (CSP) no permite estilos en línea: los anchos se ponen por JS.
function anchos(raiz = document) {
  raiz.querySelectorAll('[data-w]').forEach((b) => { b.style.width = `${Math.max(0.6, +b.dataset.w)}%`; if (b.dataset.c) b.style.background = b.dataset.c; });
}

function pintarDatosEuskadi() {
  const e = estado.eus;
  if (!e) return;
  const tot = LETRAS.reduce((a, l) => a + (e.dist[l] || 0), 0);
  const efg = (100 * ((e.dist.E || 0) + (e.dist.F || 0) + (e.dist.G || 0))) / tot;
  $('#big-n').textContent = pc(fmt(efg, 0));
  $('#big-t').textContent = t('data_big', { n: fmt(tot), p: fmt(efg, 0) });
  const f1 = LETRAS.map((l) => ({ l, v: e.dist[l] || 0, c: COLOR[l], txt: `${fmt(e.dist[l] || 0)} (${pc(fmt((100 * (e.dist[l] || 0)) / tot, 1))})` }));
  barras('chart-dist', t('chart_dist'), f1)?.insertAdjacentHTML('beforeend', tablaDetalles([t('col_letter'), t('col_count')], f1.map((f) => [f.l, fmt(f.v)])));
  const f2 = LETRAS.filter((l) => e.coste_mediano_letra[l]).map((l) => ({ l, v: e.coste_mediano_letra[l], c: COLOR[l], txt: `${euros(e.coste_mediano_letra[l])} ${t('per_year')}` }));
  barras('chart-cost', t('chart_cost'), f2)?.insertAdjacentHTML('beforeend', tablaDetalles([t('col_letter'), t('col_cost')], f2.map((f) => [f.l, euros(f.v)])));
  const decs = Object.entries(e.decadas).filter(([d, x]) => +d >= 1900 && x.n >= 200).sort((a, b) => a[0] - b[0]);
  const f3 = decs.map(([d, x]) => {
    const n = LETRAS.reduce((a, l) => a + (x.dist[l] || 0), 0);
    const p = (100 * ((x.dist.E || 0) + (x.dist.F || 0) + (x.dist.G || 0))) / n;
    return { l: `${d}-${String((+d + 9) % 100).padStart(2, '0')}`, v: p, c: p > 80 ? COLOR.F : p > 40 ? COLOR.E : COLOR.B, txt: pc(fmt(p, 0)), ancho: 44 };
  });
  barras('chart-decade', t('chart_decade'), f3)?.insertAdjacentHTML('beforeend', tablaDetalles([t('col_decade'), t('col_pct')], f3.map((f) => [f.l, pc(fmt(f.v, 1))])));
  const [y, m, d] = e.fecha_datos.split('-');
  $('#chart-note').textContent = t('chart_note', { d: estado.lang === 'eu' ? e.fecha_datos : `${d}-${m}-${y}` });
}

function pintarPrecios() {
  const tb = $('#prices');
  if (!tb) return;
  tb.innerHTML = `<thead><tr><th scope="col">${esc(t('col_energy'))}</th><th scope="col">${esc(t('col_price'))}</th><th scope="col">${esc(t('col_source'))}</th></tr></thead>
  <tbody>${Object.values(PRECIOS).map((p) => `<tr><th scope="row">${esc(t(p.k))}</th><td>${fmt(p.v, 4)}</td><td>${esc(p[estado.lang])}</td></tr>`).join('')}</tbody>`;
}

// ---------------------------------------------------------------------------
// URL compartible
// ---------------------------------------------------------------------------
function actualizarURL() {
  const u = estado.ultimo;
  const p = new URLSearchParams();
  p.set('lang', estado.lang);
  if (u?.muni) { p.set('m', u.muni.id); p.set('k', u.calle); const n = u.num || u.numElegido; if (n) p.set('n', n); }
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

async function compartir() {
  actualizarURL();
  try { await navigator.clipboard.writeText(location.href); estadoMsg(esc(t('copied'))); }
  catch { estadoMsg(esc(location.href)); }
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
async function iniciar() {
  const [munis, eus] = await Promise.all([fetch('data/municipios.json').then((r) => r.json()), fetch('data/euskadi.json').then((r) => r.json())]);
  estado.munis = munis;
  estado.eus = eus;
  munis.forEach((m) => estado.porId.set(m.id, m));
  $('#muni-list').innerHTML = munis.map((m) => `<option value="${esc(m.n)}"></option>`).join('');
  document.querySelectorAll('.lang__btn').forEach((b) => b.addEventListener('click', () => { aplicarIdioma(b.dataset.lang); actualizarURL(); }));
  aplicarIdioma(idiomaInicial());

  const form = $('#form');
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const muni = buscarMuni($('#muni').value);
    const calle = $('#street').value.trim().replace(/^(calle|c\/|kalea|avenida|avda\.?|etorbidea|plaza|plaza de|enparantza)\s+/i, '');
    const num = $('#num').value.trim();
    let ok = true;
    const err = (id, msg) => { const e = $(id); e.textContent = msg; e.hidden = !msg; };
    err('#muni-err', muni ? '' : t('err_muni'));
    err('#street-err', calle.length >= 3 ? '' : t('err_street'));
    $('#muni').setAttribute('aria-invalid', String(!muni));
    $('#street').setAttribute('aria-invalid', String(calle.length < 3));
    if (!muni) { ok = false; $('#muni').focus(); } else if (calle.length < 3) { ok = false; $('#street').focus(); }
    if (ok) buscar({ muni, calle, num });
  });
  document.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => {
    const [id, calle, num] = b.dataset.ex.split('|');
    const m = estado.porId.get(id);
    $('#muni').value = m.n; $('#street').value = calle; $('#num').value = num;
    form.requestSubmit();
  }));

  const p = new URLSearchParams(location.search);
  const m = estado.porId.get(p.get('m') || '');
  if (m && p.get('k')) {
    $('#muni').value = m.n; $('#street').value = p.get('k'); $('#num').value = p.get('n') || '';
    buscar({ muni: m, calle: p.get('k'), num: p.get('n') || '' }, false);
  }
}

// En el navegador arranca la web; en Node (pruebas) solo se importan las funciones.
if (typeof document !== 'undefined') {
  iniciar().catch((e) => { console.error(e); estadoMsg(esc(t('st_error')), 'is-error'); });
}

export { PRECIOS, FACTOR_EPNR, estado, tipoEnergia, normLegacy, normV2, coste, ahorroMejora, buscarMuni, limpiarCalle, alternativasCalle, direccion, agrupar, kontsonantez, fecha };
