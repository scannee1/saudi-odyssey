{
const $ = id => document.getElementById(id), { readGPX, build, join, at, dist } = Track;
const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const CREDIT = 'Imagery: Esri, Maxar, Earthstar Geographics';
const LOOKS = {
  dusk: { label: 'Expedition', dot: true, tint: .3, glow: 55, dark: 50, width: 3, paint: { 'raster-saturation': -.3, 'raster-contrast': .22 } },
  day: { label: 'Day', glow: 0, dark: 0, width: 4.5, paint: { 'raster-saturation': 0, 'raster-contrast': 0 } },
  gold: { label: 'Gold', glow: 0, dark: 10, width: 4.5, paint: { 'raster-saturation': .35, 'raster-contrast': .18 } },
};
// name: [family, weight, size correction]
const FONTS = { bebas: ['Bebas Neue', 400, 1.08], saira: ['Saira Condensed', 700, 1], oswald: ['Oswald', 600, .86], rajdhani: ['Rajdhani', 700, 1], stencil: ['Black Ops One', 400, .78], type: ['Special Elite', 400, .78] };
const FONT_LABELS = { bebas: 'Bebas', saira: 'Saira', oswald: 'Oswald', rajdhani: 'Rajdhani', stencil: 'Stencil', type: 'Typewriter' };
const SHOWS = { day: 'Day', date: 'Date and time', km: 'Distance', ele: 'Height', off: 'Off-road distance', places: 'Place names' };
const STYLE = { font: 'bebas', size: 100, text: '#ffffff', road: '#ffb02e', sand: '#2fd0ff', glow: 55, dark: 50, width: 3, hide: [] };
let ROAD, SAND; const shows = k => !opt.hide.includes(k), fontOf = () => FONTS[opt.font] || FONTS.bebas;
const SHAPES = { reel: ['Reel 9:16', 1080, 1920], square: ['Square 1:1', 1080, 1080], wide: ['Wide 16:9', 1920, 1080] };
const CAMS = { above: 'Above', flight: 'Flight', follow: 'Low behind', whole: 'Whole route' };
const opt = Object.assign({ title: 'Saudi Odyssey', cam: 'above', look: 'dusk', shape: 'reel', dur: 60, d3: true, line: 'surface' }, STYLE, read()); if (!Array.isArray(opt.hide)) opt.hide = [];
if (!LOOKS[opt.look]) opt.look = 'dusk'; ROAD = opt.road; SAND = opt.sand;
function read() { try { return JSON.parse(localStorage.odyssey || '{}'); } catch { return {}; } }
function keep() { try { localStorage.odyssey = JSON.stringify(opt); } catch {} }

// ---------- formats ----------
const TZ = 'Asia/Riyadh';
const fDate = t => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(t);
const fTime = t => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(t);
const fDur = ms => { const m = Math.round(ms / 6e4); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const fKm = k => k < 100 ? k.toFixed(1) : Math.round(k).toLocaleString('en-GB');
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// ---------- storage: the phone only ----------
let dbp; const mem = new Map();
const db = () => dbp ||= new Promise((ok, no) => { const r = indexedDB.open('odyssey', 1); r.onupgradeneeded = () => r.result.createObjectStore('drives', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function store(mode, fn) { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('drives', mode), r = fn(t.objectStore('drives')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); }
const save = d => store('readwrite', s => s.put(d)).catch(() => note('This browser cannot save drives. Add the files again next time.'));

// ---------- sample ----------
const SAMPLE = (() => {
  const c = [[55.25, 25.02], [51.6, 24.12], [49.59, 25.38], [46.68, 24.71], [43.97, 26.33], [41.69, 27.52], [37.92, 26.61], [39.29, 25.7], [46.68, 24.71], [49.59, 25.38], [51.6, 24.12], [55.25, 25.02]];
  const seg = []; for (let i = 0; i < c.length - 1; i++) for (let k = 0; k < 40; k++) seg.push({ lon: c[i][0] + (c[i + 1][0] - c[i][0]) * k / 40, lat: c[i][1] + (c[i + 1][1] - c[i][1]) * k / 40, ele: null, t: null });
  seg.push({ lon: c[0][0], lat: c[0][1], ele: null, t: null });
  return { ...build('Sample loop: Dubai, Hail, AlUla', [seg]), id: 'sample', on: true, sample: true,
    wpts: [['Dubai', 55.25, 25.02], ['Riyadh', 46.68, 24.71], ['Hail', 41.69, 27.52], ['AlUla', 37.92, 26.61], ['Khaybar', 39.29, 25.7]].map(([name, lon, lat]) => ({ name, lon, lat })) };
})();
let drives = [], route = null, p = 0, playing = false, last = 0, cams = null;
const shown = () => drives.length ? drives : [SAMPLE];
const order = a => a.slice().sort((x, y) => (x.start ?? Infinity) - (y.start ?? Infinity) || (x.added || 0) - (y.added || 0));

// ---------- route model ----------
const RAMP = [[255, 46, 136], [255, 225, 74], [47, 243, 255]];
function colour(f) { f = clamp(f, 0, 1) * 2; const i = Math.min(1, Math.floor(f)), k = f - i; return `rgb(${RAMP[i].map((c, j) => Math.round(c + (RAMP[i + 1][j] - c) * k))})`; }
function surface(d) { // off-road: set by hand, or a mean moving speed under 55 km/h across 5 km
  const s = d.surf || 'auto', P = d.pts; if (s !== 'auto' || !d.timed) return P.forEach(q => q.o = s === 'off');
  const sum = [0]; for (let i = 1; i < P.length; i++) sum[i] = sum[i - 1] + (P[i].v || 0) * (P[i].km - P[i - 1].km);
  let a = 0, b = 0; for (const q of P) { while (P[a].km < q.km - 2.5) a++; while (b < P.length - 1 && P[b + 1].km <= q.km + 2.5) b++; const k = P[b].km - P[a].km; q.o = k > 0 && (sum[b] - sum[a]) / k < 55; }
}
const dayOf = t => Math.floor((t + 108e5) / 864e5); // Saudi calendar day
function makeRoute() {
  const on = order(shown().filter(d => d.on)); if (!on.length) { route = null; return; }
  on.forEach(surface); const { P, km } = join(on), timed = on.every(d => d.timed), hasEle = on.every(d => d.hasEle);
  const vs = P.map(q => q.v || 0).sort((a, b) => a - b), vmax = timed ? Math.max(10, Math.ceil(vs[Math.floor(vs.length * .95)] / 10) * 10) : 0;
  const bySpeed = opt.line === 'speed' && timed, bin = i => !bySpeed ? (P[i].o ? 1 : 0) : Math.round(clamp((P[i].v || 0) / vmax, 0, 1) * 7);
  const feats = [], maxLen = Math.max(4, P.length / 120); let s = 0;
  for (let i = 1; i < P.length; i++) {
    const end = i === P.length - 1, stop = end || P[i + 1].brk;
    if (P[i].brk) { s = i; continue; }
    if (stop || bin(i + 1) !== bin(i) || i - s >= maxLen) { feats.push({ s, e: i, c: bySpeed ? colour(bin(s) / 7) : bin(i) ? SAND : ROAD }); s = i; }
  }
  const lines = []; let cur = [];
  P.forEach(q => { if (q.brk) { lines.push(cur); cur = []; } cur.push([q.lon, q.lat]); }); lines.push(cur);
  const lo = P.map(q => q.lon), la = P.map(q => q.lat);
  const off = [0]; for (let i = 1; i < P.length; i++) off[i] = off[i - 1] + (P[i].o && !P[i].brk ? P[i].km - P[i - 1].km : 0);
  const first = Math.min(...shown().filter(d => d.start).map(d => d.start)), names = on.flatMap(d => d.wpts || []).filter(w => w.name), cards = [];
  let from = 0; for (const d of on) { const q = P.filter(x => x.km >= from - 1e-6 && x.km <= from + d.km + 1e-6); for (const w of d.wpts || []) if (w.name) { let m = 1e9, at = 0; for (const x of q) { const z = dist(x, w); if (z < m) { m = z; at = x.km; } } if (m < Math.max(3, km / 400)) cards.push({ km: at, name: w.name }); } from += d.km; }
  cards.sort((a, b) => a.km - b.km);
  route = { bySpeed, off, first, cards, P, km, timed, hasEle, vmax, feats, on, lines: lines.filter(l => l.length > 1),
    box: [[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]],
    wpts: on.flatMap(d => d.wpts || []).slice(0, 60), halts: on.flatMap(d => d.halts).filter(h => h.end - h.start >= 3e5) };
}

// ---------- map ----------
function carImage() { // small 4x4 seen from above, nose up
  const c = document.createElement('canvas'); c.width = 72; c.height = 120; const g = c.getContext('2d');
  const rr = (x, y, w, h, r, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  g.shadowColor = '#000a'; g.shadowBlur = 8;
  [[8, 20], [54, 20], [8, 80], [54, 80]].forEach(([x, y]) => rr(x, y, 10, 22, 4, '#111')); rr(12, 8, 48, 104, 13, '#f6f7f5'); g.shadowBlur = 0;
  rr(17, 34, 38, 16, 5, '#1c2b33'); rr(18, 52, 36, 42, 4, '#dfe3df'); [56, 64, 72, 80, 88].forEach(y => rr(20, y, 32, 3, 1, '#39443f')); rr(18, 97, 36, 7, 3, '#1c2b33');
  rr(15, 10, 9, 5, 2, '#ffd21f'); rr(48, 10, 9, 5, 2, '#ffd21f'); rr(15, 107, 8, 4, 1, '#d5281e'); rr(49, 107, 8, 4, 1, '#d5281e');
  return g.getImageData(0, 0, 72, 120);
}
function labelImage(text) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), f = '600 26px Saira,system-ui,sans-serif'; g.font = f;
  text = text.length > 26 ? text.slice(0, 25) + '…' : text; const w = Math.ceil(g.measureText(text).width) + 40; c.width = w; c.height = 44; g.font = f;
  g.fillStyle = '#fff'; g.strokeStyle = '#0b3d2e'; g.lineWidth = 5; g.beginPath(); g.arc(14, 22, 8, 0, 7); g.stroke(); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#000b'; g.lineJoin = 'round'; g.strokeText(text, 32, 31); g.fillText(text, 32, 31); return g.getImageData(0, 0, w, 44);
}
const fc = features => ({ type: 'FeatureCollection', features });
const line = (c, props = {}, id) => ({ type: 'Feature', id, properties: props, geometry: { type: 'LineString', coordinates: c } });
const point = (o, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [o.lon, o.lat] } });
function newMap(container, extra = {}) {
  const src = () => ({ type: 'geojson', data: fc([]) }), round = { 'line-cap': 'round', 'line-join': 'round' };
  const map = new maplibregl.Map({ container, attributionControl: false, fadeDuration: 0, maxPitch: 75, center: [44, 26], zoom: 4, ...extra, style: { version: 8,
    sources: { sat: { type: 'raster', tiles: [TILES], tileSize: 256, maxzoom: 17, attribution: CREDIT }, dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 13, encoding: 'terrarium' }, all: src(), done: src(), live: src(), halts: src(), wpts: src() },
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#2a2a22' } }, { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0 } },
      { id: 'tint', type: 'background', paint: { 'background-color': '#3a2608', 'background-opacity': 0 } },
      { id: 'all', type: 'line', source: 'all', layout: round, paint: { 'line-color': '#fff', 'line-width': 2, 'line-opacity': .55 } },
      { id: 'done0', type: 'line', source: 'done', layout: round, paint: { 'line-color': '#000', 'line-width': 8, 'line-opacity': ['case', ['boolean', ['feature-state', 'on'], false], .45, 0] } },
      { id: 'live0', type: 'line', source: 'live', filter: ['==', '$type', 'LineString'], layout: round, paint: { 'line-color': '#000', 'line-width': 8, 'line-opacity': .45 } },
      { id: 'done', type: 'line', source: 'done', layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 4.5, 'line-opacity': ['case', ['boolean', ['feature-state', 'on'], false], 1, 0] } },
      { id: 'live', type: 'line', source: 'live', filter: ['==', '$type', 'LineString'], layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 4.5 } },
      { id: 'halts', type: 'circle', source: 'halts', paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': '#0b3d2e', 'circle-stroke-width': 2.5 } },
      { id: 'wpts', type: 'symbol', source: 'wpts', layout: { 'icon-image': ['get', 'img'], 'icon-anchor': 'left', 'icon-offset': [-14, 0], 'icon-size': 1 } },
      { id: 'head', type: 'symbol', source: 'live', filter: ['==', '$type', 'Point'], layout: { 'icon-image': 'car', 'icon-rotate': ['get', 'b'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': .85 } },
      { id: 'dot0', type: 'circle', source: 'live', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 15, 'circle-color': '#ffc84d', 'circle-blur': 1, 'circle-opacity': .9 } },
      { id: 'dot', type: 'circle', source: 'live', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#ffd98a', 'circle-stroke-width': 2 } }] } });
  map._n = -1; map._imgs = 0; return map;
}
const ready = map => new Promise(ok => map.isStyleLoaded() ? ok() : map.once('style.load', ok));
function fill(map) {
  if (!map.hasImage('car')) map.addImage('car', carImage(), { pixelRatio: 2.4 });
  map.removeFeatureState({ source: 'done' }); map._n = 0;
  const r = route, set = (s, f) => map.getSource(s).setData(fc(f));
  if (!r) return ['all', 'done', 'live', 'halts', 'wpts'].forEach(s => set(s, []));
  set('all', r.lines.map(l => line(l)));
  set('done', r.feats.map((f, i) => line(r.P.slice(f.s, f.e + 1).map(q => [q.lon, q.lat]), { c: f.c }, i + 1)));
  set('halts', r.halts.map(h => point(h)));
  set('wpts', r.wpts.filter(w => w.name).map(w => { const img = 'w' + map._imgs++; map.addImage(img, labelImage(w.name), { pixelRatio: 2 }); return point(w, { img }); }));
}
function setLook(map) {
  const L = LOOKS[opt.look], g = opt.glow > 0, w = +opt.width; for (const k in L.paint) map.setPaintProperty('sat', k, L.paint[k]);
  map.setPaintProperty('sat', 'raster-brightness-max', 1 - .8 * opt.dark / 100); map.setPaintProperty('tint', 'background-opacity', L.tint || 0); map.setPaintProperty('all', 'line-opacity', L.dot ? .28 : .55);
  const o = g ? opt.glow / 100 : .45; map.setPaintProperty('live0', 'line-opacity', o); map.setPaintProperty('done0', 'line-opacity', ['case', ['boolean', ['feature-state', 'on'], false], o, 0]);
  for (const id of ['done0', 'live0']) { map.setPaintProperty(id, 'line-color', g ? ['get', 'c'] : '#000'); map.setPaintProperty(id, 'line-width', g ? w + 11 : w + 3.5); map.setPaintProperty(id, 'line-blur', g ? 10 : 0); }
  for (const id of ['done', 'live']) map.setPaintProperty(id, 'line-width', w);
  map.setLayoutProperty('head', 'visibility', L.dot ? 'none' : 'visible'); for (const id of ['dot0', 'dot']) map.setLayoutProperty(id, 'visibility', L.dot ? 'visible' : 'none');
  map.setLayoutProperty('wpts', 'visibility', shows('places') ? 'visible' : 'none');
}
function setTerrain(map) { map.setTerrain(opt.d3 ? { source: 'dem', exaggeration: 1.5 } : null); }

// ---------- camera: a pure function of progress ----------
const N = 500;
function plan(map, dur, pad) {
  const r = route, el = map.getContainer(), W = el.clientWidth, w = Math.min(W, el.clientHeight * .8);
  const c = map.cameraForBounds(r.box, { padding: pad, bearing: 0, pitch: 0, maxZoom: 15 }) || { center: { lng: r.box[0][0], lat: r.box[0][1] }, zoom: 5 };
  const view = clamp(r.km / dur / .28, 1.2, 420), lat = (r.box[0][1] + r.box[1][1]) / 2;
  const zoom = Math.max(c.zoom + .4, Math.log2(40075.016 * Math.cos(lat * Math.PI / 180) * w / (512 * view)));
  const raw = Array.from({ length: N + 1 }, (_, i) => at(r.P, r.km * i / N)), sig = clamp(view * .16 / r.km * N, 1.5, N / 12);
  const blur = (v, s) => v.map((_, i) => { let a = 0, b = 0; for (let j = Math.max(0, Math.floor(i - 3 * s)); j <= Math.min(N, i + 3 * s); j++) { const g = Math.exp(-((j - i) ** 2) / (2 * s * s)); a += g * v[j]; b += g; } return a / b; });
  const lon = blur(raw.map(q => q.lon), sig), la = blur(raw.map(q => q.lat), sig), far = Math.max(2, Math.round(sig * 2)); let prev = 0;
  let br = lon.map((_, i) => { const a = Math.max(0, i - far), b = Math.min(N, i + far); let t = Math.atan2((lon[b] - lon[a]) * Math.cos(la[i] * Math.PI / 180), la[b] - la[a]) * 180 / Math.PI; while (t - prev > 180) t -= 360; while (t - prev < -180) t += 360; return prev = t; });
  br = blur(br, sig * 3);
  return { over: { lon: c.center.lng, lat: c.center.lat, zoom: c.zoom }, zoom, lon, la, br, pitch: view > 120 ? 45 : 62 };
}
function camera(c, q, mode) {
  const x = clamp(q, 0, 1) * N, i = Math.min(N - 1, Math.floor(x)), f = x - i, m = a => a[i] + (a[i + 1] - a[i]) * f;
  const above = mode === 'above', w = mode === 'whole' ? 0 : mode === 'follow' ? 1 : smooth(.02, .17, q) * (1 - smooth(.86, .98, q)), k = 1 - (1 - w) ** 3, mix = (a, b, t) => a + (b - a) * t;
  let b = m(c.br); b = ((b + 180) % 360 + 360) % 360 - 180;
  return { center: [mix(c.over.lon, m(c.lon), k), mix(c.over.lat, m(c.la), k)], zoom: mix(c.over.zoom, c.zoom, w), pitch: above ? 0 : c.pitch * w, bearing: above ? 0 : b * w };
}
function draw(map, q, cam) {
  const r = route; if (!r) return; const h = at(r.P, r.km * q), F = r.feats;
  let n = 0, lo = 0, hi = F.length; while (lo < hi) { const m = (lo + hi) >> 1; if (F[m].e <= h.i) lo = m + 1; else hi = m; } n = lo;
  if (q >= 1) n = F.length;
  for (let i = Math.min(n, map._n); i < Math.max(n, map._n); i++) map.setFeatureState({ source: 'done', id: i + 1 }, { on: i < n }); map._n = n;
  const out = [], f = F[n], ahead = at(r.P, Math.min(r.km, h.km + r.km / 900)), back = at(r.P, Math.max(0, h.km - r.km / 900));
  // The live part starts one stretch early, so no gap can show between the two sources.
  if (n > 0) { const g = F[n - 1]; out.push(line(r.P.slice(g.s, g.e + 1).map(x => [x.lon, x.lat]), { c: g.c })); }
  if (f && h.i >= f.s) { const c = r.P.slice(f.s, h.i + 1).map(x => [x.lon, x.lat]); c.push([h.lon, h.lat]); out.push(line(c, { c: f.c })); }
  const b = Math.atan2((ahead.lon - back.lon) * Math.cos(h.lat * Math.PI / 180), ahead.lat - back.lat) * 180 / Math.PI;
  out.push(point(h, { b })); map.getSource('live').setData(fc(out)); if (cam) map.jumpTo(cam); return h;
}

// ---------- screen ----------
let map, mapOK = false;
function note(t) { $('note').hidden = !t; $('note').textContent = t || ''; clearTimeout(note.t); if (t) note.t = setTimeout(() => $('note').hidden = true, 9000); }
function figures(h) {
  const r = route, a = []; if (shows('km')) a.push([fKm(h.km), 'km driven']); if (r.hasEle && shows('ele')) a.push([Math.round(h.e).toLocaleString('en-GB'), 'm height']); if (r.off.at(-1) > 0 && shows('off')) a.push([fKm(offAt(h)), 'km off-road']); if (r.timed && r.bySpeed) a.push([Math.round(h.v || 0), 'km/h']); return a;
}
const offAt = h => route.off[h.i] + (route.P[h.i + 1]?.o && !route.P[h.i + 1].brk ? Math.max(0, h.km - route.P[h.i].km) : 0);
const isOff = h => !!(route.P[h.i + 1] || route.P[h.i]).o;
function heads(h) { // day, date line, drive name
  let k = 0, d = route.on[0]; for (const x of route.on) { d = x; if (h.km <= (k += x.km)) break; }
  return { day: h.t && shows('day') ? `Day ${dayOf(h.t) - dayOf(route.first) + 1}` : '', when: h.t && shows('date') ? `${fDate(h.t)}, ${fTime(h.t)}` : '', drive: d.name };
}
const card = h => { if (!shows('places')) return null; const span = route.km / opt.dur * 2.6; return route.cards.findLast(c => c.km <= h.km && h.km - c.km < span); };
function subtitle() { const r = route; if (!r) return ''; const t = r.on.filter(d => d.start), a = t.length ? fDate(t[0].start) : '', b = t.length ? fDate(Math.max(...t.map(d => d.end))) : ''; const day = a === b ? a : `${a} to ${b}`; return [day, r.on.length === 1 ? r.on[0].name : `${r.on.length} drives`].filter(Boolean).join(' · '); }
function show(moveCam) {
  $('play').innerHTML = playing ? '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2h5v18H3zM14 2h5v18h-5z"/></svg>' : '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 3l15 9-15 9z"/></svg>';
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); chart();
  if (!route) { $('live').replaceChildren(); return; }
  const h = at(route.P, route.km * p);
  const t = heads(h), k = playing || (p > 0 && p < 1) ? card(h) : null; const mid = p > 0 && p < 1; $('day').textContent = mid ? t.day : ''; $('day').hidden = !mid || !t.day; $('sub').textContent = mid ? [t.when, t.drive].filter(Boolean).join(' · ') : subtitle();
  $('place').hidden = !k; $('place').textContent = k ? k.name : '';
  $('live').replaceChildren(...figures(h).map(([n, u]) => { const d = mk('div'); d.append(mk('span', 'num', n), u); return d; }));
  if (mapOK) draw(map, p, moveCam && cams ? camera(cams, p, opt.cam) : null);
  $('chart').setAttribute('aria-valuenow', Math.round(p * 100)); $('chart').setAttribute('aria-valuetext', fKm(h.km) + ' km');
}
function chart() {
  const c = $('chart'), W = c.clientWidth, H = c.clientHeight, D = Math.min(3, devicePixelRatio || 1), g = c.getContext('2d'); if (!W) return;
  if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) { c.width = Math.round(W * D); c.height = Math.round(H * D); }
  g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); if (!route) return; const r = route;
  if (r.prof?.W !== W) { r.prof = { W, q: Array.from({ length: Math.ceil(W / 3) }, (_, i) => at(r.P, r.km * i / (Math.ceil(W / 3) - 1))) }; }
  const Q = r.prof.q, x = p * W, es = Q.map(q => q.e), lo = Math.min(...es), hi = Math.max(...es, lo + 20);
  if (r.timed || r.hasEle) Q.forEach((q, i) => { const px = i * W / (Q.length - 1), f = r.hasEle ? .15 + .85 * (q.e - lo) / (hi - lo) : clamp(q.v / r.vmax, .04, 1); g.globalAlpha = px <= x ? 1 : .35; g.fillStyle = r.bySpeed ? colour(q.v / r.vmax) : r.P[q.i].o ? SAND : ROAD; g.fillRect(px - 1, H - f * (H - 6), 2, f * (H - 6)); });
  else { g.globalAlpha = .35; g.fillStyle = '#fff'; g.fillRect(0, H / 2 - 3, W, 6); g.globalAlpha = 1; g.fillStyle = ROAD; g.fillRect(0, H / 2 - 3, x, 6); }
  g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(clamp(x - 1.5, 0, W - 3), 0, 3, H);
}
function keyRow() {
  const r = route;
  const key = $('key'); key.replaceChildren();
  const add = (t, c) => { const e = mk('span', '', t); if (c) { const b = mk('i', 'sw'); b.style.background = c; e.prepend(b); } key.append(e); };
  if (r) { if (r.bySpeed) { add('0'); key.append(mk('span', 'ramp')); add(`${r.vmax} km/h`); } else { add('Road', ROAD); add('Off-road', SAND); }
    if (r.on.some(d => d.sample)) add('Straight lines between towns. Not for navigation.'); else if (r.hasEle) add('Bars show ground height'); } else add('Tick a drive to show it');
}
function rebuild() {
  makeRoute(); playing = false; p = 0; cams = null; const r = route;
  $('sub').textContent = subtitle();
  keyRow();
  stats(); list(); if (mapOK) { fill(map); frame(); } p = r ? 1 : 0; show(false);
}
function frame() { if (!route) return; cams = plan(map, opt.dur, { top: 100, bottom: 110, left: 36, right: 36 }); map.jumpTo({ center: [cams.over.lon, cams.over.lat], zoom: cams.over.zoom, pitch: 0, bearing: 0 }); }
function stats() {
  const o = $('stats'); o.replaceChildren(); if (!route) return; const d = route.on, sum = k => d.reduce((s, x) => s + (x[k] || 0), 0), a = [['Distance', fKm(route.km), 'km', d.length > 1 ? `${d.length} drives` : '']];
  if (d.some(x => x.timed)) { const t = d.filter(x => x.timed), mv = sum('moving'), km = t.reduce((s, x) => s + x.km, 0), H = d.flatMap(x => x.halts), long = H.reduce((m, h) => Math.max(m, h.end - h.start), 0);
    a.push(['Moving time', fDur(mv), '', `Stopped ${fDur(sum('stopped'))}`], ['Moving average', mv ? Math.round(km / (mv / 3.6e6)) : 0, 'km/h', ''], ['Top speed', Math.round(Math.max(...t.map(x => x.top))), 'km/h', 'Over 10 seconds or more'], ['Halts', H.length, '', long ? `Longest ${fDur(long)}` : '2 minutes or more']); }
  if (route.off.at(-1) > 0) a.push(['Off-road', fKm(route.off.at(-1)), 'km', d.some(x => x.timed && (x.surf || 'auto') === 'auto') ? 'Estimated from speed' : '']);
  if (d.some(x => x.hasEle)) a.push(['Highest point', Math.round(Math.max(...d.filter(x => x.hasEle).map(x => x.high))), 'm', ''], ['Total climb', Math.round(sum('climb')).toLocaleString('en-GB'), 'm', '']);
  for (const [k, n, u, s] of a) { const w = mk('div'), dd = mk('dd'); dd.append(mk('span', 'num', n), u ? ' ' + u : ''); if (s) dd.append(mk('small', '', s)); w.append(mk('dt', '', k), dd); o.append(w); }
}
function list() {
  $('list').replaceChildren(...order(shown()).map(d => {
    const li = mk('li'), c = mk('input'); c.type = 'checkbox'; c.checked = d.on; c.setAttribute('aria-label', 'Show ' + d.name); c.onchange = () => { d.on = c.checked; if (!d.sample) save(d); rebuild(); };
    const n = mk('button', 'n', d.name); n.append(mk('span', '', [d.sample ? 'Sample, not a real track' : d.timed ? `${fDate(d.start)}, ${fTime(d.start)}` : 'Planned, no times', fKm(d.km) + ' km'].join(' · ')));
    n.title = 'Show this drive only'; n.onclick = () => { shown().forEach(x => { const was = x.on; x.on = x === d; if (was !== x.on && !x.sample) save(x); }); rebuild(); };
    li.append(c, n); if (!d.sample) { const u = mk('select'); u.setAttribute('aria-label', 'Surface for ' + d.name); for (const [v, t] of [['auto', 'Auto'], ['road', 'Road'], ['off', 'Off-road']]) u.append(new Option(t, v, false, (d.surf || 'auto') === v)); u.onchange = () => { d.surf = u.value; save(d); rebuild(); }; li.append(u);
      const x = mk('button', 'x', '×'); x.setAttribute('aria-label', 'Remove ' + d.name); x.onclick = () => { if (!x.classList.contains('sure')) { x.classList.add('sure'); x.textContent = 'Delete'; setTimeout(() => { x.classList.remove('sure'); x.textContent = '×'; }, 3500); return; } drives = drives.filter(q => q !== d); store('readwrite', s => s.delete(d.id)).catch(() => {}); rebuild(); }; li.append(x); } return li;
  }));
  $('drivehint').textContent = drives.length ? 'Tap a name to show that drive only. Drives stay on this phone. Keep your original GPX files.' : 'Add your GPX files to replace the sample. You can choose many files at once.';
}
async function addFiles(files) {
  const bad = []; let n = 0, same = 0, solo = 0; note('Reading files…');
  for (const f of files) try {
    const g = readGPX(await f.text(), f.name);
    if (!g.drives.length) { bad.push(`${f.name}: no route line inside`); continue; }
    g.drives.forEach((d, i) => {
      if (drives.some(x => x.name === d.name && x.start === d.start && Math.abs(x.km - d.km) < .01)) { same++; return; }
      const v = { ...d, id: `${Date.now()}-${n}-${Math.random().toString(36).slice(2, 7)}`, added: Date.now() + n++, on: true, wpts: i ? [] : g.wpts }; drives.push(v); save(v);
    });
  } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  if (n) rebuild(); note([n && `${n} drive${n > 1 ? 's' : ''} added.`, same && `${same} already here.`, ...bad].filter(Boolean).join(' '));
}
function options() {
  const seg = (key, legend, items) => { const f = mk('fieldset', 'seg'), d = mk('div'); f.append(mk('legend', '', legend), d); for (const [v, t] of items) { const l = mk('label'), i = mk('input'); i.type = 'radio'; i.name = key; i.checked = String(opt[key]) === String(v); i.onchange = () => { opt[key] = v; keep(); if (key === 'look') { const L = LOOKS[v]; Object.assign(opt, { glow: L.glow, dark: L.dark, width: L.width }); keep(); stylePanel(); } if (key === 'line') return rebuild(); if (mapOK) { if (key === 'look') setLook(map); if (route && (key === 'dur' || key === 'cam')) { cams = plan(map, opt.dur, { top: 100, bottom: 110, left: 36, right: 36 }); if (p > 0 && p < 1) show(true); } } }; l.append(i, mk('span', '', t)); d.append(l); } return f; };
  $('opts').append(seg('cam', 'Camera', Object.entries(CAMS)), seg('look', 'Look', Object.entries(LOOKS).map(([k, v]) => [k, v.label])), seg('line', 'Line colour', [['surface', 'Road and off-road'], ['speed', 'Speed']]), seg('dur', 'Length', [[15, '15 s'], [30, '30 s'], [60, '60 s'], [90, '90 s']]), seg('shape', 'Shape', Object.entries(SHAPES).map(([k, v]) => [k, v[0]])));
}
function applyStyle(colours) {
  const [f, w, k] = fontOf(), st = document.documentElement.style; st.setProperty('--num', `"${f}"`); st.setProperty('--numw', w); st.setProperty('--ts', opt.size / 100 * k); st.setProperty('--ls', opt.size / 100); st.setProperty('--text', opt.text); st.setProperty('--road', opt.road);
  ROAD = opt.road; SAND = opt.sand; if (colours && route) { makeRoute(); keyRow(); if (mapOK) fill(map); } if (mapOK) setLook(map); show(false);
}
let due = 0, dueColours = false; function restyle(colours) { keep(); dueColours ||= colours; if (!due) due = requestAnimationFrame(() => { const c = dueColours; due = 0; dueColours = false; applyStyle(c); }); }
function stylePanel() {
  const box = $('styles'); box.replaceChildren(); const fs = (t, cls) => { const f = mk('fieldset', 'seg'), d = mk('div', cls); f.append(mk('legend', '', t), d); box.append(f); return d; };
  const pill = (type, name, text, on, fn) => { const l = mk('label'), i = mk('input'), t = mk('span', '', text); i.type = type; i.name = name; i.checked = on; i.onchange = () => fn(i.checked); l.append(i, t); return [l, t]; };
  const ff = fs('Font for titles and numbers'); for (const k in FONTS) { const [l, t] = pill('radio', 'font', FONT_LABELS[k], opt.font === k, () => { opt.font = k; restyle(); }); t.style.font = `${FONTS[k][1]} ${Math.round(21 * FONTS[k][2])}px "${FONTS[k][0]}"`; ff.append(l); }
  const range = (d, key, text, a, b, step, unit) => { const l = mk('label', 'rng'), i = mk('input'), o = mk('output', '', opt[key] + unit); i.type = 'range'; i.min = a; i.max = b; i.step = step; i.value = opt[key]; i.oninput = () => { opt[key] = +i.value; o.textContent = i.value + unit; restyle(); }; l.append(mk('span', '', text), o, i); d.append(l); };
  const sz = fs('Size', 'stack1'); range(sz, 'size', 'Text size', 70, 130, 5, '%');
  const cs = fs('Colours'); for (const [k, t] of [['text', 'Text'], ['road', 'Road line'], ['sand', 'Off-road line']]) { const l = mk('label', 'col'), i = mk('input'); i.type = 'color'; i.value = opt[k]; i.oninput = () => { opt[k] = i.value; restyle(k !== 'text'); }; l.append(i, t); cs.append(l); }
  const ln = fs('Line and map', 'stack1'); range(ln, 'width', 'Line thickness', 1, 8, .5, ''); range(ln, 'glow', 'Line glow', 0, 100, 5, '%'); range(ln, 'dark', 'Map darkness', 0, 90, 5, '%');
  const sh = fs('Show on the map and in videos'); for (const k in SHOWS) sh.append(pill('checkbox', 'show-' + k, SHOWS[k], shows(k), on => { opt.hide = opt.hide.filter(x => x !== k); if (!on) opt.hide.push(k); restyle(); })[0]);
}
function openStyle(on) { $('sheet').hidden = !on; $('styleBtn').setAttribute('aria-expanded', on); if (on) { scrollTo(0, 0); playing = false; if (route && (p <= 0 || p >= 1)) p = .45; show(true); $('styleClose').focus({ preventScroll: true }); } else $('styleBtn').focus({ preventScroll: true }); }
$('styleBtn').onclick = () => openStyle($('sheet').hidden); $('styleClose').onclick = () => openStyle(false);
$('styleReset').onclick = () => { const L = LOOKS[opt.look]; Object.assign(opt, STYLE, { hide: [], glow: L.glow, dark: L.dark, width: L.width }); stylePanel(); restyle(true); };
function tick(t) { if (!playing) return; const dt = Math.min(.1, (t - last) / 1000); last = t; p = Math.min(1, p + dt / opt.dur); if (p >= 1) playing = false; show(true); if (playing) requestAnimationFrame(tick); }
$('play').onclick = () => { if (!route) return; if (!playing) { if (p >= 1) p = 0; playing = true; last = performance.now(); requestAnimationFrame(tick); } else playing = false; show(playing); };
const seek = e => { const b = $('chart').getBoundingClientRect(); p = clamp((e.clientX - b.left) / b.width, 0, 1); show(true); };
$('chart').onpointerdown = e => { if (!route) return; playing = false; $('chart').setPointerCapture(e.pointerId); seek(e); }; $('chart').onpointermove = e => { if ($('chart').hasPointerCapture(e.pointerId)) seek(e); };
$('chart').onkeydown = e => { const s = { ArrowRight: .01, ArrowUp: .01, ArrowLeft: -.01, ArrowDown: -.01 }[e.key]; if (s) { e.preventDefault(); playing = false; p = clamp(p + s, 0, 1); show(true); } };
$('file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFiles(f); };
$('title').value = opt.title; $('title').oninput = e => { opt.title = e.target.value; keep(); }; $('title').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('threeD').onclick = () => { opt.d3 = !opt.d3; keep(); $('threeD').setAttribute('aria-pressed', opt.d3); if (mapOK) { setTerrain(map); show(false); } }; $('threeD').setAttribute('aria-pressed', opt.d3);
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
const ro = new ResizeObserver(() => { if (mapOK && route) cams = plan(map, opt.dur, { top: 100, bottom: 110, left: 36, right: 36 }); chart(); }); ro.observe($('chart')); ro.observe($('stage'));

// ---------- video ----------
let job = null;
function overlay(g, W, H, q, fade) { // fade 0 = driving, 1 = end card
  const r = route, u = Math.min(W, H) / 1080, m = 60 * u, [ff, FW, fk] = fontOf(), F = `"${ff}","Arial Narrow",sans-serif`, z = opt.size / 100, v = z * u, C = opt.text, T = 'Saira,system-ui,sans-serif', tall = H > W, top = tall ? 220 * u : m, base = H - (tall ? 330 * u : m), h = at(r.P, r.km * q), t = heads(h);
  const text = (s, x, y, size, w, f, wt, c, right) => { if (f === F) { size *= fk; wt = FW; } g.font = `${wt} ${size}px ${f}`; const wd = g.measureText(s).width; if (wd > w) g.font = `${wt} ${size * w / wd}px ${f}`; g.textAlign = right ? 'right' : 'left'; g.fillStyle = c; g.fillText(s, x, y); return Math.min(wd, w); };
  g.textBaseline = 'alphabetic';
  let s = g.createLinearGradient(0, 0, 0, top + 300 * u); s.addColorStop(0, '#000c'); s.addColorStop(1, '#0000'); g.fillStyle = s; g.fillRect(0, 0, W, top + 300 * u);
  s = g.createLinearGradient(0, base - 420 * u, 0, H); s.addColorStop(0, '#0000'); s.addColorStop(1, '#000b'); g.fillStyle = s; g.fillRect(0, base - 420 * u, W, H);
  if (fade) { g.globalAlpha = .55 * fade; g.fillStyle = '#0c0a05'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  const half = (W - 2 * m) * .56; text(opt.title, m, top, 40 * v, half, T, 500, ROAD);
  const big = t.day || t.drive; text(fade > .5 ? 'The whole route' : big, m, top + 116 * v, 124 * v, half, F, 700, C); if (t.when && fade < .5) text(t.when, m, top + 168 * v, 36 * v, half, T, 500, C);
  g.globalAlpha = 1 - fade;
  if (t.day) text(t.drive, W - m, top, 40 * v, (W - 2 * m) * .4, T, 500, C, true);
  const o = isOff(h), tag = o ? 'Off-road' : 'Road'; g.font = `600 ${38 * v}px ${T}`; const tw = g.measureText(tag).width, tx = W - m - tw - 62 * v; g.fillStyle = '#000a'; g.fillRect(tx, top + 34 * v, tw + 62 * v, 62 * v); g.fillStyle = o ? SAND : ROAD; g.fillRect(tx, top + 34 * v, 7 * u, 62 * v); text(tag, W - m - 24 * v, top + 78 * v, 38 * v, 600 * v, T, 600, o ? SAND : ROAD, true);
  const k = card(h); if (k && q < 1) { const life = (h.km - k.km) / (r.km / opt.dur * 2.6), a = smooth(0, .12, life) * (1 - smooth(.85, 1, life)), y = top + 230 * v; g.globalAlpha = a; g.font = `${FW} ${76 * v * fk}px ${F}`; const w = Math.min(g.measureText(k.name).width, W - 2 * m - 110 * v); g.fillStyle = '#000b'; g.fillRect(m, y, w + 100 * v, 116 * v); g.fillStyle = ROAD; g.beginPath(); g.arc(m + 42 * v, y + 58 * v, 13 * v, 0, 7); g.fill(); text(k.name, m + 76 * v, y + 84 * v, 76 * v, w + 1, F, 700, C); }
  // Height panel. It shows the full profile, and fills as the drive moves.
  g.globalAlpha = 1; const end = [], live = figures(h), any = live.length > 0, pw = W - 2 * m, ph = (any ? 134 * u + 122 * v : 144 * u), py = base - ph, gx = m + 26 * u, gw = pw - 52 * u, gh = 96 * u, gy = py + 24 * u; g.fillStyle = '#000000a8'; g.fillRect(m, py, pw, ph);
  if (r.hasEle) { const n = 180; r.prof2 ||= Array.from({ length: n }, (_, i) => at(r.P, r.km * i / (n - 1))); const es = r.prof2.map(x => x.e), lo = Math.min(...es), hi = Math.max(...es, lo + 20); r.prof2.forEach((x, i) => { const f = .06 + .94 * (x.e - lo) / (hi - lo), on = i / (n - 1) <= q; g.fillStyle = on ? r.P[x.i].o ? SAND : ROAD : '#ffffff38'; g.fillRect(gx + gw * i / n, gy + gh * (1 - f), gw / n + .6, gh * f); }); }
  else { g.fillStyle = '#ffffff38'; g.fillRect(gx, gy + gh / 2 - 5 * u, gw, 10 * u); g.fillStyle = ROAD; g.fillRect(gx, gy + gh / 2 - 5 * u, gw * q, 10 * u); }
  g.fillStyle = '#fff'; g.fillRect(gx + gw * q - 2 * u, gy - 6 * u, 4 * u, gh + 12 * u);
  const cells = (a, alpha) => { g.globalAlpha = alpha; const cw = gw / a.length, y = gy + gh; a.forEach(([v1, l], i) => { text(String(v1), gx + cw * i, y + 74 * v, 68 * v, cw - 34 * u, F, 700, C); text(l, gx + cw * i, y + 112 * v, 30 * v, cw - 16 * u, T, 500, l === 'km off-road' ? SAND : C); }); g.globalAlpha = 1; };
  if (fade < 1) cells(live, 1 - fade);
  if (fade > 0) { const d = r.on, mv = d.reduce((a, x) => a + (x.moving || 0), 0), a = end; if (shows('km')) a.push([fKm(r.km), 'km driven']); if (r.off.at(-1) > 0 && shows('off')) a.push([fKm(r.off.at(-1)), 'km off-road']); if (r.timed && any) a.push([fDur(mv), 'moving']); if (r.hasEle && shows('ele')) a.push([Math.round(Math.max(...d.map(x => x.high))).toLocaleString('en-GB'), 'm highest']); cells(a, fade); }
  text(CREDIT, m, base + 34 * u, 22 * u, pw, T, 400, '#ffffffc0');
}
async function pick(W, H, fps) {
  if (!('VideoEncoder' in window)) return null;
  for (const [codec, mux] of [['avc1.640028', 'avc'], ['avc1.4d0028', 'avc'], ['avc1.42e028', 'avc'], ['vp09.00.40.08', 'vp9']]) { const c = { codec, width: W, height: H, bitrate: 14e6, framerate: fps, ...(mux === 'avc' ? { avc: { format: 'avc' } } : {}) }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) return [c, mux]; } catch {} } return null;
}
const settled = (m, ms) => new Promise(ok => { let done = 0; const end = () => { if (!done) { done = 1; clearTimeout(t); m.off('idle', end); ok(); } }, t = setTimeout(end, ms); m.on('idle', end); m.triggerRepaint(); });
const visible = () => document.hidden ? new Promise(ok => document.addEventListener('visibilitychange', function f() { if (!document.hidden) { document.removeEventListener('visibilitychange', f); ok(); } })) : null;
async function makeVideo() {
  if (!route || job) return; playing = false; show(false); const me = job = { stop: false }, [, W, H] = SHAPES[opt.shape] || SHAPES.reel, fps = opt.testFps || 30, say = t => $('xmsg').textContent = t;
  $('export').hidden = false; $('share').hidden = true; $('xclose').textContent = 'Cancel'; $('xbar').hidden = false; $('xbar').value = 0; say('Loading the map…'); $('xclose').focus();
  const cv = mk('canvas'); cv.width = W; cv.height = H; $('view').replaceChildren(cv); const g = cv.getContext('2d', { alpha: false });
  let m2, enc, box, lock, url;
  try {
    const found = await pick(W, H, fps); if (!found) throw Error('This browser cannot make videos. Use Safari on iOS 16.4 or later, or Chrome.');
    const [conf, codec] = found; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    await Promise.all([`${fontOf()[1]} 80px "${fontOf()[0]}"`, '500 30px Saira', '600 30px Saira'].map(f => document.fonts.load(f))).catch(() => {});
    box = mk('div'); box.id = 'xmap'; const S = 2.5; box.style.width = W / S + 'px'; box.style.height = H / S + 'px'; document.body.append(box);
    m2 = newMap(box, { interactive: false, preserveDrawingBuffer: true, pixelRatio: S, maxCanvasSize: [4096, 4096] }); await ready(m2); setLook(m2); setTerrain(m2); fill(m2);
    const c = plan(m2, opt.dur, H > W ? { top: 170, bottom: 190, left: 40, right: 40 } : { top: 90, bottom: 90, left: 40, right: 40 });
    draw(m2, 0, camera(c, 0, opt.cam)); await settled(m2, 15000);
    let fail = null; const mux = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec, width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
    enc = new VideoEncoder({ output: (a, b) => mux.addVideoChunk(a, b), error: e => fail = e }); enc.configure(conf);
    const hold = fps, run = opt.dur * fps, tail = fps * 3, total = hold + run + tail, t0 = performance.now(); let lastq = -1;
    for (let i = 0; i < total; i++) {
      await visible(); if (me.stop) return; if (fail) throw fail;
      const q = clamp((i - hold) / run, 0, 1);
      if (q !== lastq) { draw(m2, q, camera(c, q, opt.cam)); await settled(m2, 4000); lastq = q; }
      g.drawImage(m2.getCanvas(), 0, 0, W, H); overlay(g, W, H, q, smooth(hold + run, hold + run + fps * .7, i));
      const vf = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close();
      while (enc.encodeQueueSize > 4 && !fail) await new Promise(r => setTimeout(r, 4));
      if (i % 5 === 0) { $('xbar').value = i / total; const left = (performance.now() - t0) / (i + 1) * (total - i); say(i < 30 ? 'Making the video…' : `Making the video. About ${left > 9e4 ? Math.round(left / 6e4) + ' min' : Math.max(1, Math.round(left / 1000)) + ' s'} left.`); }
    }
    await enc.flush(); mux.finalize(); if (me.stop) return;
    const file = new File([mux.target.buffer], (opt.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'drive') + '.mp4', { type: 'video/mp4' }); url = URL.createObjectURL(file); me.url = url; me.file = file;
    const v = mk('video'); v.src = url; v.controls = v.loop = v.muted = v.playsInline = true; $('view').replaceChildren(v); v.play().catch(() => {});
    $('xbar').hidden = true; say(`Ready. ${(file.size / 1e6).toFixed(0)} MB.`); $('share').hidden = false; $('xclose').textContent = 'Close'; $('share').focus();
    $('share').onclick = async () => { try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e.name === 'AbortError') return; } const a = mk('a'); a.href = url; a.download = file.name; a.click(); };
  } catch (e) { if (!me.stop) { $('xbar').hidden = true; say('The video stopped. ' + e.message); $('xclose').textContent = 'Close'; } }
  finally { try { if (enc && enc.state !== 'closed') enc.close(); } catch {} m2?.remove(); box?.remove(); lock?.release?.().catch(() => {}); }
}
$('make').onclick = makeVideo;
$('xclose').onclick = () => { if (job) { job.stop = true; if (job.url) URL.revokeObjectURL(job.url); } job = null; $('view').replaceChildren(); $('export').hidden = true; $('make').focus(); };

// ---------- start ----------
options(); stylePanel(); makeRoute(); rebuild(); applyStyle(false);
(async () => {
  try { drives = await store('readonly', s => s.getAll()); if (drives.length) rebuild(); } catch {}
  navigator.storage?.persist?.().catch(() => {});
  try { map = newMap('map', { pixelRatio: Math.min(2, devicePixelRatio || 1) }); } catch { return note('This browser cannot draw the map.'); }
  let warned = false; map.on('error', () => { if (!warned) { warned = true; note('Some map images did not load. Check your connection.'); } });
  map.on('dragstart', () => { if (playing) { playing = false; show(false); } });
  await ready(map); await Promise.race([document.fonts.load('600 26px Saira'), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
  mapOK = true; setLook(map); setTerrain(map); fill(map); frame(); show(false);
})();
window.odyssey = { get route() { return route; }, get map() { return map; } };
}
