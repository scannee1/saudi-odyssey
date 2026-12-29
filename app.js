{
const $ = id => document.getElementById(id), { readGPX, unzip, build, join, at, locate, dist } = Track;
const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const CREDIT = 'Imagery: Esri, Maxar, Earthstar Geographics';
const LOOKS = {
  dusk: { label: 'Expedition', tint: .24, glow: 60, dark: 55, width: 2.8, paint: { 'raster-saturation': -.35, 'raster-contrast': .3 } },
  day: { label: 'Day', glow: 0, dark: 0, width: 4.5, paint: { 'raster-saturation': 0, 'raster-contrast': 0 } },
  gold: { label: 'Gold', glow: 0, dark: 10, width: 4.5, paint: { 'raster-saturation': .35, 'raster-contrast': .18 } },
};
// name: [family, weight, size correction]
const FONTS = { bebas: ['Bebas Neue', 400, 1.08], saira: ['Saira Condensed', 700, 1], oswald: ['Oswald', 600, .86], rajdhani: ['Rajdhani', 700, 1], stencil: ['Black Ops One', 400, .78], type: ['Special Elite', 400, .78] };
const FONT_LABELS = { bebas: 'Bebas', saira: 'Saira', oswald: 'Oswald', rajdhani: 'Rajdhani', stencil: 'Stencil', type: 'Typewriter' };
const LAYOUTS = { a: 'Expedition', b: 'Clean', c: 'Bold' };
// Small text: [labels, descriptions]
const SMALLS = { tech: ['Share Tech Mono', 'Montserrat'], clean: ['Saira', 'Saira'], round: ['Montserrat', 'Montserrat'] }, SMALL_LABELS = { tech: 'Technical', clean: 'Clean', round: 'Round' };
const SHOWS = { km: 'Distance', ele: 'Height', places: 'Place names' };
const STYLE = { layout: 'a', small: 'tech', font: 'bebas', size: 100, text: '#f6f2e8', road: '#f2ac3c', sand: '#35c5f0', explore: '#ffb02e', glow: 60, dark: 55, width: 2.8, hide: [] };
let ROAD, SAND; const shows = k => !opt.hide.includes(k), fontOf = () => FONTS[opt.font] || FONTS.bebas;
const SHAPES = { reel: ['Reel 9:16', 1080, 1920], square: ['Square 1:1', 1080, 1080], wide: ['Wide 16:9', 1920, 1080], side: ['Sidebar, 20% of 16:9', 768, 2160] }; // the sidebar is exactly 20% of a 3840 x 2160 frame
// sidebar.html sets window.SIDEBAR. It shares drives, places and sections with the main page, but keeps its own settings.
const SIDE = !!window.SIDEBAR, KEY = SIDE ? 'odyssey-sidebar' : 'odyssey'; for (const k in SHAPES) if ((k === 'side') !== SIDE) delete SHAPES[k];
const CAMS = { above: 'Flat map', whole: 'Whole route', flight: 'Tilted flight', follow: 'Low behind' };
const tilted = () => opt.cam === 'flight' || opt.cam === 'follow';
// Automatic length: about 40 km a second, with a pause at each place.
const DUR = () => { if (opt.dur !== 'auto') return +opt.dur; if (route.zones.length) return autoDur(); return Math.round(clamp(8 + route.km / 40 + route.cards.reduce((a, c) => a + 1.6, 0), 20, 120)); };
const saved = read(); if (!(saved.v >= 3)) for (const k of ['cam', 'look', 'line', ...Object.keys(STYLE)]) delete saved[k]; // version 3 starts everyone on the new style
if (saved.v < 4) for (const k of ['cam', 'dur', 'steady', 'zoom']) delete saved[k]; // version 4 starts everyone on the flat, slow camera
if (!(saved.v >= 5)) for (const k of ['line', 'sand']) delete saved[k]; // version 5: one blue route
const opt = Object.assign({ title: 'Saudi Odyssey', under: '', cam: 'above', look: 'dusk', shape: 'reel', dur: 'auto', near: 6, far: 60, d3: true, line: 'surface', quality: 'full', zoom: 0, steady: false }, STYLE, saved, { v: 5 }); if (!Array.isArray(opt.hide)) opt.hide = [];
if (!SHAPES[opt.shape]) opt.shape = Object.keys(SHAPES)[0];
if (!LOOKS[opt.look]) opt.look = 'dusk'; ROAD = opt.road; SAND = opt.sand;
function read() { try { return JSON.parse(localStorage[KEY] || localStorage.odyssey || '{}'); } catch { return {}; } }
function keep() { try { localStorage[KEY] = JSON.stringify(opt); } catch {} }

// ---------- formats ----------
const TZ = 'Asia/Riyadh';
const fDate = t => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(t);
const fTime = t => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(t);
const fDur = ms => { const m = Math.round(ms / 6e4); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const fKm = k => k < 100 ? k.toFixed(1) : Math.round(k).toLocaleString('en-GB');
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// ---------- storage: the phone only ----------
const mem = new Map(), bases = {};
// The database never changes version, so an older tab cannot block this one.
function base(name) {
  return bases[name] ||= new Promise((ok, no) => { const r = indexedDB.open('odyssey'), t = setTimeout(() => no(Error('busy')), 5000);
    r.onupgradeneeded = () => r.result.createObjectStore(name, { keyPath: 'id' }); r.onsuccess = () => { clearTimeout(t); const d = r.result; d.onversionchange = () => { d.close(); delete bases[name]; }; ok(d); }; r.onerror = () => { clearTimeout(t); no(r.error); }; }).catch(e => { delete bases[name]; throw e; });
}
async function store(mode, fn, name = 'drives') { const d = await base(name); return new Promise((ok, no) => { const t = d.transaction(name, mode), r = fn(t.objectStore(name)); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); }
const save = d => store('readwrite', s => s.put(d)).catch(() => note('This browser cannot save drives. Add the files again next time.'));


// ---------- sample ----------
const SAMPLE = (() => {
  const c = [[55.25, 25.02], [51.6, 24.12], [49.59, 25.38], [46.68, 24.71], [43.97, 26.33], [41.69, 27.52], [37.92, 26.61], [39.29, 25.7], [46.68, 24.71], [49.59, 25.38], [51.6, 24.12], [55.25, 25.02]];
  const seg = []; for (let i = 0; i < c.length - 1; i++) for (let k = 0; k < 40; k++) seg.push({ lon: c[i][0] + (c[i + 1][0] - c[i][0]) * k / 40, lat: c[i][1] + (c[i + 1][1] - c[i][1]) * k / 40, ele: null, t: null });
  seg.push({ lon: c[0][0], lat: c[0][1], ele: null, t: null });
  return { ...build('Sample loop: Dubai, Hail, AlUla', [seg]), id: 'sample', on: true, sample: true,
    wpts: [['Dubai', 55.25, 25.02], ['Riyadh', 46.68, 24.71], ['Hail', 41.69, 27.52], ['AlUla', 37.92, 26.61], ['Khaybar', 39.29, 25.7]].map(([name, lon, lat]) => ({ name, lon, lat })) };
})();
// The ending: the pin arrives, the last call-out shows in full, and only then the map rises to show the whole route.
const RISE = () => opt.cam === 'whole' || opt.cam === 'follow' ? 0 : 3.5, RUN = () => DUR() - RISE(); // seconds for the rise, and for the drive
const LIFE = 3.2; // seconds that a call-out stays
const waitEnd = () => { const c = shows('places') && route.cards.at(-1); return c ? Math.max(0, LIFE - (1 - pickAt(route.clock, c.km / route.km)) * RUN()) : 0; };
let coda = Infinity; // seconds since the pin arrived; Infinity = the ending is over
let drives = [], route = null, p = 0, playing = false, last = 0, cams = null;
const shown = () => drives.length ? drives : [SAMPLE];
const order = a => a.slice().sort((x, y) => (x.start ?? Infinity) - (y.start ?? Infinity) || (x.added || 0) - (y.added || 0));

// ---------- route model ----------
const N = 1000;
const blur = (v, s) => v.map((_, i) => { let a = 0, b = 0; for (let j = Math.max(0, Math.ceil(i - 3 * s)); j <= Math.min(v.length - 1, i + 3 * s); j++) { const g = Math.exp(-((j - i) ** 2) / (2 * s * s)); a += g * v[j]; b += g; } return a / b; });
const pickAt = (a, q) => { const x = clamp(q, 0, 1) * N, i = Math.min(N - 1, Math.floor(x)); return a[i] + (a[i + 1] - a[i]) * (x - i); };
function qAt(time) { const c = route.clock; let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= time) lo = m; else hi = m; } return time >= 1 ? 1 : (lo + (time - c[lo]) / (c[hi] - c[lo] || 1)) / N; }
const RAMP = [[255, 46, 136], [255, 225, 74], [47, 243, 255]];
function colour(f) { f = clamp(f, 0, 1) * 2; const i = Math.min(1, Math.floor(f)), k = f - i; return `rgb(${RAMP[i].map((c, j) => Math.round(c + (RAMP[i + 1][j] - c) * k))})`; }
function cleanHeight(d) { // drop sudden false heights: more than 60 m plus 180 m for each kilometre
  if (!d.hasEle || d.cleaned) return; d.cleaned = true; const P = d.pts, first = P.slice(0, 25).map(q => q.e).filter(e => e != null).sort((a, b) => a - b); let good = -1, e0 = first[first.length >> 1] ?? 0, k0 = P[0].km;
  P.forEach((q, i) => { if (q.e == null || Math.abs(q.e - e0) > 60 + 180 * (q.km - k0)) return; for (let j = good + 1; j < i; j++) P[j].e = good < 0 ? q.e : e0 + (q.e - e0) * (P[j].km - k0) / (q.km - k0 || 1); good = i; e0 = q.e; k0 = q.km; });
  for (let j = good + 1; j < P.length; j++) P[j].e = e0;
  let ref = P[0].e; d.climb = 0; d.high = P.reduce((m, q) => Math.max(m, q.e), -1e9); for (const q of P) { if (q.brk) ref = q.e; else if (q.e - ref >= 5) { d.climb += q.e - ref; ref = q.e; } else if (q.e < ref) ref = q.e; }
}
function country(o) {
  for (const [name, rings] of window.COUNTRIES || []) for (const r of rings) {
    let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > o.lat) !== (r[j][1] > o.lat) && o.lon < (r[j][0] - r[i][0]) * (o.lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) on = !on;
    if (on) return name;
  } return '';
}
const KINDS = [['camp', /camp|night|sleep|bivouac|tent|overnight|glamp/i], ['flag', /border|crossing|start|finish|\bend\b|customs/i], ['fuel', /fuel|petrol|gas station|diesel|adnoc|aramco|station/i], ['volcano', /volcan|crater|harrat|lava/i], ['peak', /jebel|jabal|mount|peak|summit|dune/i], ['view', /view|lookout|photo|panorama/i], ['water', /oasis|lake|beach|\bsea\b|spring|waterfall|corniche|pool/i], ['food', /restaurant|cafe|coffee|lunch|dinner|breakfast|kabsa/i], ['site', /museum|fort|castle|petra|temple|ruin|hegra|tomb|old town|heritage|mosque|rock art|wadi rum|alula|dadan|palace/i]];
const KIND_LABELS = { pin: 'Pin', city: 'City', volcano: 'Volcano', peak: 'Mountain', camp: 'Camp', site: 'Landmark', view: 'View', water: 'Water', food: 'Food', fuel: 'Fuel', flag: 'Flag' };
const kindOf = w => (KINDS.find(([, x]) => x.test(w.sym || '')) || KINDS.find(([, x]) => x.test(w.name)) || ['pin'])[0];
const dayOf = t => Math.floor((t + 108e5) / 864e5); // Saudi calendar day
// Explore sections: a close view and a slow pin. The rest of the route is then Cruise: a wide view and a fast pin.
let zones = []; try { zones = JSON.parse(localStorage.odysseyZones || '[]'); } catch {}
const keepZones = () => { try { localStorage.odysseyZones = JSON.stringify(zones); } catch {} };
const inZone = km => route.zones.some(z => km >= z.a && km <= z.b);
// the route measured in screen widths
function screens() { let n = 0, done = 0; for (const z of route.zones) { const a = Math.max(done, z.a); if (z.b > a) { n += z.b - a; done = z.b; } } return n / opt.near + (route.km - n) / opt.far; }
function cruiseKm() { let n = 0, done = 0; for (const z of route.zones) { const a = Math.max(done, z.a); if (z.b > a) { n += z.b - a; done = z.b; } } return route.km - n; }
const FAST = 1.25; // Cruise moves this much faster than the same number of screens in Explore
const autoDur = () => { const all = screens(), near = route.zones.length ? all - cruiseKm() / opt.far : all, T = clamp(8 + all / .2 + route.cards.length * 1.6, 20, 120), D = Math.max(0, T - RISE() - route.cards.length * 1.5); return Math.round(T - D * (1 - near / all) * (1 - 1 / FAST)); };
function pace(dur) { // width of the view in km at each point; it changes over 2 seconds, outside the Explore section
  const r = route, near = Math.log(opt.near), far = Math.log(opt.far), z = r.zones.map(z => [z.a, z.b].map(k => k / r.km)); let v = Array.from({ length: N + 1 }, (_, i) => inZone(r.km * i / N) ? opt.near : opt.far);
  for (let n = 0; n < 8; n++) { const t = [0]; for (let i = 1; i <= N; i++) t[i] = t[i - 1] + (1 / v[i] + 1 / v[i - 1]) / 2; const k = dur / t[N], T = t.map(x => x * k), e = z.map(z => z.map(q => pickAt(T, q)));
    v = T.map(t => { const c = Math.max(...e.map(([a, b]) => smooth(a - 2, a, t) * (1 - smooth(b, b + 2, t)))); return Math.exp(far + (near - far) * c); }); }
  return v;
}
let own = [], hidden = new Set(); try { own = JSON.parse(localStorage.odysseyPlaces || '[]'); hidden = new Set(JSON.parse(localStorage.odysseyHidden || '[]')); } catch {}
function keepPlaces() { try { localStorage.odysseyPlaces = JSON.stringify(own); localStorage.odysseyHidden = JSON.stringify([...hidden]); } catch { note('This browser cannot save places.'); } }
function passes(o, r) { // each time the route comes near a place, nearest point first in route order
  const D = r.P.map(q => dist(q, o)), min = Math.min(...D), near = min + Math.max(2, min * .3), out = []; let best = -1;
  for (let i = 0; i <= D.length; i++) { if (i < D.length && D[i] <= near && (best < 0 || r.P[i].km - r.P[best].km < 15 || D[i] < D[best])) { if (best < 0 || D[i] < D[best]) best = i; } else if (best >= 0 && (i === D.length || D[i] > near + 5)) { out.push({ km: r.P[best].km, far: D[best], t: r.P[best].t }); best = -1; } }
  return out.length ? out : [{ km: r.P[D.indexOf(min)].km, far: min, t: r.P[D.indexOf(min)].t }];
}
let routes = 0;
function makeRoute() {
  const on = order(shown().filter(d => d.on)); if (!on.length) { route = null; return; }
  on.forEach(cleanHeight); const { P, km } = join(on), timed = on.every(d => d.timed), hasEle = on.every(d => d.hasEle);
  const vs = P.map(q => q.v || 0).sort((a, b) => a - b), vmax = timed ? Math.max(10, Math.ceil(vs[Math.floor(vs.length * .95)] / 10) * 10) : 0;
  const bySpeed = opt.line === 'speed' && timed, bin = i => !bySpeed ? 0 : Math.round(clamp((P[i].v || 0) / vmax, 0, 1) * 7);
  const starts = {}; { let k = 0; for (const d of on) { starts[d.id] = [k, d.km]; k += d.km; } }
  const place = e => { const s = starts[e.drive]; return s ? s[0] + clamp(e.at, 0, s[1]) : null; }, cuts = zones.map(z => ({ a: place(z.a), b: place(z.b), own: z })).filter(z => z.a != null && z.b != null && z.b > z.a).sort((x, y) => x.a - y.a);
  for (const z of cuts) for (const k of [z.a, z.b]) { const { i, ...q } = at(P, k); if (P[i].km < k - 1e-6 && P[i + 1] && !P[i + 1].brk && P[i + 1].km > k + 1e-6) P.splice(i + 1, 0, { ...q, km: k, brk: false }); } // exact ends of each section
  const seen = (a, b) => cuts.some(z => (a + b) / 2 > z.a && (a + b) / 2 < z.b), close = i => i > 0 && seen(P[i - 1].km, P[i].km);
  const feats = [], maxLen = Math.max(4, P.length / 120); let s = 0;
  for (let i = 1; i < P.length; i++) {
    const end = i === P.length - 1, stop = end || P[i + 1].brk;
    if (P[i].brk) { s = i; continue; }
    if (stop || bin(i + 1) !== bin(i) || (!bySpeed && close(i + 1) !== close(i)) || i - s >= maxLen) { feats.push({ s, e: i, c: bySpeed ? colour(bin(s) / 7) : close(i) ? opt.explore : SAND }); s = i; }
  }
  const lines = []; let cur = [];
  P.forEach(q => { if (q.brk) { lines.push(cur); cur = []; } cur.push([q.lon, q.lat]); }); lines.push(cur);
  const lo = P.map(q => q.lon), la = P.map(q => q.lat);
  const dated = shown().filter(d => d.start).sort((x, y) => x.start - y.start); let first = on.find(d => d.start)?.start ?? Infinity; // day 1 is the first drive of this trip; a gap over 4 days starts a new trip
  for (let i = dated.length - 1; i > 0; i--) if (dated[i].start <= first && dated[i].start - dated[i - 1].end < 4 * 864e5) first = Math.min(first, dated[i - 1].start);
  const cards = [], loose = [];
  let from = 0; for (const d of on) { const q = P.filter(x => x.km >= from - 1e-6 && x.km <= from + d.km + 1e-6); for (const w of (d.wpts || []).slice(0, 60)) { let m = 1e9, k = 0; for (const x of q) { const z = dist(x, w); if (z < m) { m = z; k = x.km; } } if (w.name && m < Math.max(3, km / 400)) cards.push({ km: k, name: w.name, sub: w.desc || '', kind: kindOf(w), lon: w.lon, lat: w.lat }); else loose.push(w); } from += d.km; }
  // Countries. A crossing counts only after 10 km in the new country.
  let now = '', cand = '', since = 0; P.forEach(q => { const c = country(q); if (!c || c === now) { cand = ''; } else if (!now) now = c; else if (c !== cand) { cand = c; since = q.km; } else if (q.km - since > 10) { const z = at(P, since); cards.push({ km: since, name: 'Border crossing', sub: `${now} > ${c}`, kind: 'flag', lon: z.lon, lat: z.lat, border: c }); now = c; cand = ''; } q.c = now; });
  for (const b of cards.filter(c => c.border)) for (let i = locate(P, b.km); i < P.length && P[i].c !== b.border; i++) P[i].c = b.border;
  for (const c of cards) c.key = c.border ? 'border:' + c.sub : /^Night \d+$/.test(c.name) && c.kind === 'camp' && !c.sym ? `night:${c.lat.toFixed(2)},${c.lon.toFixed(2)}` : `file:${c.name}:${c.lat.toFixed(3)}`;
  const every = cards.splice(0);
  for (const o of own) { const s = starts[o.drive]; let k = s ? s[0] + clamp(o.at, 0, s[1]) : null; if (k == null) { const q = passes(o, { P, km })[0]; if (q && q.far <= 40) k = q.km; } if (k != null) every.push({ km: k, name: o.name, sub: o.sub || '', kind: o.kind, lon: o.lon, lat: o.lat, key: 'own:' + o.id, own: o }); }
  every.sort((a, b) => a.km - b.km); cards.push(...every.filter(c => !hidden.has(c.key)));
  route = { zones: cuts, id: ++routes, every, starts, bySpeed, first, cards, loose, P, km, timed, hasEle, vmax, feats, on, lines: lines.filter(l => l.length > 1),
    box: [[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]] }; timing(RUN());
}
function timing(dur) { // flow: relative speed along the route. clock: share of the time used at each point.
  const r = route, soft = clamp(N * 2.5 / dur, N / 60, N / 12), view = r.view = r.zones.length ? pace(dur) : null, slow = view ? view.map(v => 1 / v / (1 + (FAST - 1) * clamp(Math.log(v / opt.near) / (Math.log(opt.far / opt.near) || 1), 0, 1))) : blur(Array.from({ length: N + 1 }, () => 1), soft);
  const sum = slow.reduce((a, b) => a + b), want = r.cards.reduce((a, c) => a + 1.5, 0), ease = Math.min(1, dur * .45 / (want || 1)), free = dur - want * ease; r.slow = slow; r.flow = slow.map(x => sum / (N + 1) / x * dur / free);
  const cost = slow.slice(); for (const c of r.cards) { const at = c.km / r.km * N, w = Array.from({ length: 13 }, (_, k) => Math.exp(-((k - 6) ** 2) / 10)), t = w.reduce((a, b) => a + b), k0 = clamp(Math.round(at) - 4, 0, N - 12); w.forEach((x, k) => cost[k0 + k] += x / t * 1.5 * ease / free * sum); }
  const c = [0]; for (let i = 1; i <= N; i++) c[i] = c[i - 1] + (cost[i] + cost[i - 1]) / 2; r.clock = c.map(x => x / c[N]);
}

// ---------- map ----------
function icon(g, kind, x, y, s, c) { // centred on x, y; s is half the size
  g.save(); g.translate(x, y); g.scale(s, s); g.strokeStyle = g.fillStyle = c; g.lineWidth = .2; g.lineJoin = g.lineCap = 'round'; g.beginPath();
  const path = (...a) => a.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  if (kind === 'camp') { path([0, -.8], [.95, .75], [-.95, .75], [0, -.8]); g.stroke(); g.beginPath(); path([0, .05], [.4, .75], [-.4, .75]); g.fill(); }
  else if (kind === 'flag') { path([-.6, .9], [-.6, -.85]); g.stroke(); g.beginPath(); path([-.6, -.85], [.8, -.85], [.45, -.4], [.8, .05], [-.6, .05]); g.fill(); }
  else if (kind === 'fuel') { g.strokeRect(-.7, -.8, .95, 1.6); g.fillRect(-.45, -.55, .45, .4); g.beginPath(); path([.25, .1], [.6, .1], [.6, .6], [.9, .6], [.9, -.4], [.6, -.7]); g.stroke(); }
  else if (kind === 'city') { g.fillRect(-.95, -.1, .5, .95); g.fillRect(-.32, -.85, .62, 1.7); g.fillRect(.43, -.4, .5, 1.25); g.globalCompositeOperation = 'destination-out'; for (const y of [-.6, -.2, .2]) for (const x of [-.17, .07]) g.fillRect(x, y, .11, .18); g.globalCompositeOperation = 'source-over'; }
  else if (kind === 'volcano') { path([-1, .85], [-.38, -.2], [-.15, -.02], [.12, -.2], [.38, -.2], [1, .85]); g.closePath(); g.fill(); g.lineWidth = .17; g.beginPath(); g.moveTo(0, -.42); g.quadraticCurveTo(-.3, -.6, 0, -.75); g.quadraticCurveTo(.25, -.87, .05, -1); g.stroke(); }
  else if (kind === 'view') { g.strokeRect(-.9, -.45, 1.8, 1.2); g.fillRect(-.35, -.8, .7, .35); g.beginPath(); g.arc(0, .14, .34, 0, 7); g.stroke(); }
  else if (kind === 'water') { for (const y of [-.5, 0, .5]) { g.beginPath(); g.moveTo(-.9, y); g.bezierCurveTo(-.5, y - .45, -.4, y + .45, 0, y); g.bezierCurveTo(.4, y - .45, .5, y + .45, .9, y); g.stroke(); } }
  else if (kind === 'food') { path([-.5, -.85], [-.5, .9]); g.stroke(); g.beginPath(); path([-.8, -.85], [-.8, -.3], [-.2, -.3], [-.2, -.85]); g.stroke(); g.beginPath(); path([.5, .9], [.5, -.85]); g.quadraticCurveTo(1, -.4, .8, .1); g.lineTo(.5, .1); g.stroke(); g.fill(); }
  else if (kind === 'peak') { path([-1, .75], [-.25, -.75], [.2, .1], [.45, -.25], [1, .75]); g.closePath(); g.fill(); }
  else if (kind === 'site') { path([0, -.9], [.95, -.35], [-.95, -.35]); g.closePath(); g.fill(); for (const k of [-.7, -.23, .23, .7]) g.fillRect(k - .1, -.2, .2, .75); g.fillRect(-.95, .65, 1.9, .22); }
  else { g.arc(0, -.25, .62, Math.PI * .85, Math.PI * .15); g.lineTo(0, .95); g.closePath(); g.moveTo(.24, -.25); g.arc(0, -.25, .24, 0, 7, true); g.fill('evenodd'); }
  g.restore();
}
function pinImage(o) { // round badge with a name, drawn at three times the size
  const c = document.createElement('canvas'), g = c.getContext('2d'), [ff, fw, fk] = fontOf(), f = `${fw} ${46 * fk}px "${ff}","Arial Narrow",sans-serif`; g.font = f;
  let t = o.name.toUpperCase(); if (t.length > 24) t = t.slice(0, 23) + '…'; const w = Math.ceil(g.measureText(t).width) + 104; c.width = w; c.height = 84; g.font = f;
  g.fillStyle = '#17150fee'; g.strokeStyle = ROAD; g.lineWidth = 3.5; g.beginPath(); g.arc(42, 42, 36, 0, 7); g.fill(); g.stroke(); icon(g, o.kind, 42, 42, 17, ROAD);
  g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = '#000a'; g.strokeText(t, 92, 59); g.fillStyle = ROAD; g.fillText(t, 92, 59); return g.getImageData(0, 0, w, 84);
}
const fc = features => ({ type: 'FeatureCollection', features });
const line = (c, props = {}, id) => ({ type: 'Feature', id, properties: props, geometry: { type: 'LineString', coordinates: c } });
const point = (o, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [o.lon, o.lat] } });
function newMap(container, extra = {}) {
  const src = () => ({ type: 'geojson', data: fc([]) }), round = { 'line-cap': 'round', 'line-join': 'round' };
  const map = new maplibregl.Map({ container, attributionControl: false, fadeDuration: 0, maxPitch: 75, center: [44, 26], zoom: 4, ...extra, style: { version: 8,
    sources: { sat: { type: 'raster', tiles: [TILES], tileSize: 256, maxzoom: 17, attribution: CREDIT }, dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 13, encoding: 'terrarium' }, all: src(), done: src(), live: src(), spots: src(), wpts: src(), zone: src() },
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#2a2a22' } }, { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0 } },
      { id: 'tint', type: 'background', paint: { 'background-color': '#3a2608', 'background-opacity': 0 } },
      { id: 'all', type: 'line', source: 'all', layout: round, paint: { 'line-color': '#fff', 'line-width': 2, 'line-opacity': .55 } },
      { id: 'zone', type: 'line', source: 'zone', layout: round, paint: { 'line-color': '#ffd21f', 'line-width': 9, 'line-opacity': .8 } },
      { id: 'done0', type: 'line', source: 'done', layout: round, paint: { 'line-color': '#000', 'line-width': 8, 'line-opacity': ['case', ['boolean', ['feature-state', 'on'], false], .45, 0] } },
      { id: 'live0', type: 'line', source: 'live', filter: ['==', '$type', 'LineString'], layout: round, paint: { 'line-color': '#000', 'line-width': 8, 'line-opacity': .45 } },
      { id: 'done', type: 'line', source: 'done', layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 4.5, 'line-opacity': ['case', ['boolean', ['feature-state', 'on'], false], 1, 0] } },
      { id: 'live', type: 'line', source: 'live', filter: ['==', '$type', 'LineString'], layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 4.5 } },
      { id: 'spots', type: 'circle', source: 'spots', paint: { 'circle-radius': 3, 'circle-color': '#17150f', 'circle-stroke-color': '#f2ac3c', 'circle-stroke-width': 1.2, 'circle-opacity': .8, 'circle-stroke-opacity': .7 } },
      { id: 'wpts', type: 'symbol', source: 'wpts', layout: { 'icon-image': ['get', 'img'], 'icon-anchor': 'left', 'icon-offset': [-14, 0], 'symbol-sort-key': ['-', 0, ['get', 'n']] } },
      { id: 'dot0', type: 'circle', source: 'live', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 17, 'circle-color': '#ffbe45', 'circle-blur': 1, 'circle-opacity': .95 } },
      { id: 'ring', type: 'circle', source: 'live', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': ['get', 'r'], 'circle-opacity': 0, 'circle-stroke-color': '#ffc75c', 'circle-stroke-width': 1.6, 'circle-stroke-opacity': ['get', 'ro'] } },
      { id: 'dot', type: 'circle', source: 'live', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 4.6, 'circle-color': '#fffaf0', 'circle-stroke-color': '#ffcf73', 'circle-stroke-width': 2 } }] } });
  map._n = -1; map._imgs = 0; return map;
}
const ready = map => new Promise(ok => map.isStyleLoaded() ? ok() : map.once('style.load', ok));
function fill(map) {
  map.removeFeatureState({ source: 'done' }); map._n = 0; map._w = -1;
  const r = route, set = (s, f) => map.getSource(s).setData(fc(f));
  if (!r) return ['all', 'done', 'live', 'spots', 'wpts'].forEach(s => set(s, []));
  set('all', r.lines.map(l => line(l)));
  set('done', r.feats.map((f, i) => line(r.P.slice(f.s, f.e + 1).map(q => [q.lon, q.lat]), { c: f.c }, i + 1)));
  set('spots', [...r.cards, ...r.loose].map(c => point(c)));
  for (const id of map._pins || []) map.removeImage(id); map._pins = r.cards.map(c => { const id = 'w' + map._imgs++; map.addImage(id, pinImage(c), { pixelRatio: 3 }); return id; });
}
// Esri shows different photos at different zoom levels. This layer keeps one level for the whole drive.
function lockTiles(map, levels, k) { // k = 2 loads images at double detail for the flat map. levels: [image level, zoom where it is fully visible]
  const key = JSON.stringify([levels, k]); if (map._lk === key) return; map._lk = key; for (const id of map._locks || []) { map.removeLayer(id); map.removeSource(id); }
  map._locks = levels.map(([L, full], i) => { const id = 'lock' + i; map.addSource(id, { type: 'raster', tiles: [TILES], tileSize: 256 / k, minzoom: L, maxzoom: L }); map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], L - k - .5, 0, Math.max(L - k - .2, full), 1] } }, 'tint'); return id; }); if (levels.length) setLook(map);
}
let ahead = 0;
function loadAhead(c, from, lanes = 5) { // ask for the next map images before the route reaches them
  const id = ++ahead, seen = new Set(), list = []; if (!c.levels.length) return; const [far, near = far] = c.levels.map(l => l[0]);
  const want = (i, L) => { const n = 2 ** L, x = Math.floor((c.lon[i] + 180) / 360 * n), a = c.la[i] * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(a) + 1 / Math.cos(a)) / Math.PI) / 2 * n); for (let u = -c.k; u <= c.k; u++) for (let v = -2 * c.k; v <= 2 * c.k; v++) { const k = `${L}/${y + v}/${x + u}`; if (!seen.has(k)) { seen.add(k); list.push(k); } } };
  for (let i = Math.floor(from * N); i <= N && list.length < 600; i += 2) { const v = route.view?.[i]; if (!v || v > opt.near * 1.05) want(i, far); if (near !== far && v < opt.far * .8) want(i, near); }
  const next = async () => { while (list.length && id === ahead) { try { await (await fetch(TILES.replace('{z}/{y}/{x}', list.shift()))).arrayBuffer(); } catch { return; } } }; for (let i = 0; i < lanes; i++) next();
}
function setLook(map) {
  const L = LOOKS[opt.look], g = opt.glow > 0, w = +opt.width; for (const id of ['sat', ...map._locks || []]) { for (const k in L.paint) map.setPaintProperty(id, k, L.paint[k]); map.setPaintProperty(id, 'raster-brightness-max', 1 - .8 * opt.dark / 100); }
  map.setPaintProperty('tint', 'background-opacity', L.tint || 0); map.setPaintProperty('all', 'line-opacity', L.tint ? .16 : .5);
  const o = g ? opt.glow / 100 : .45; map.setPaintProperty('live0', 'line-opacity', o); map.setPaintProperty('done0', 'line-opacity', ['case', ['boolean', ['feature-state', 'on'], false], o, 0]);
  for (const id of ['done0', 'live0']) { map.setPaintProperty(id, 'line-color', g ? ['get', 'c'] : '#000'); map.setPaintProperty(id, 'line-width', g ? w + 11 : w + 3.5); map.setPaintProperty(id, 'line-blur', g ? 10 : 0); }
  for (const id of ['done', 'live']) map.setPaintProperty(id, 'line-width', w);
  for (const id of ['wpts', 'spots']) map.setLayoutProperty(id, 'visibility', shows('places') ? 'visible' : 'none'); map.setPaintProperty('spots', 'circle-stroke-color', ROAD);
}
function setTerrain(map) { map.setTerrain(opt.d3 && tilted() ? { source: 'dem', exaggeration: 1.5 } : null); }

// ---------- camera: a pure function of progress ----------
function plan(map, dur, pad) {
  timing(dur); const r = route, el = map.getContainer(), W = el.clientWidth, H = el.clientHeight, w = Math.min(W, H * .8);
  const c = map.cameraForBounds(r.box, { padding: pad, bearing: 0, pitch: 0, maxZoom: 15 }) || { center: { lng: r.box[0][0], lat: r.box[0][1] }, zoom: 5 };
  const lat = (r.box[0][1] + r.box[1][1]) / 2, world = 40075.016 * Math.cos(lat * Math.PI / 180), zoomOf = v => Math.log2(world * w / (512 * v)), wide = world * w / (512 * 2 ** c.zoom);
  // The view is about 70 km wide. It is smaller for a short drive, and larger if the pin would move too fast.
  const base = clamp(wide * .4, 1.5, 55), speed = r.km / dur, view = r.flow.map((f, i) => { return Math.max(speed * f / .22, base * 1.3); }), mid = Math.exp(view.reduce((a, v) => a + Math.log(v), 0) / view.length);
  const zoom = r.view ? r.view.map(v => clamp(zoomOf(v), c.zoom, 16.5)) : blur(view.map(v => clamp(zoomOf(opt.steady ? mid : v) + opt.zoom, c.zoom, 16.5)), clamp(N * 2 / dur, 8, N / 14)), zmin = Math.min(...zoom), zmax = Math.max(...zoom);
  // The centre follows a smoothed route, so small bends do not move the map. The pin must stay clear of the panels.
  const raw = Array.from({ length: N + 1 }, (_, i) => at(r.P, r.km * i / N)), span = world * w / (512 * 2 ** ((zmin + zmax) / 2)); let sig = clamp(span * .35 / r.km * N, 2, N / 10), lon, la;
  if (r.view) { // each section has its own smoothing, so the pin stays near the centre at both zoom levels
    const vary = (a, S) => a.map((_, i) => { const s = S[i]; let x = 0, n = 0; for (let j = Math.max(0, Math.ceil(i - 3 * s)); j <= Math.min(N, i + 3 * s); j++) { const g = Math.exp(-((j - i) ** 2) / (2 * s * s)); x += g * a[j]; n += g; } return x / n; });
    let S = zoom.map(z => clamp(world * w / (512 * 2 ** z) * .35 / r.km * N, .6, N / 10));
    for (let t = 0; t < 10; t++) { lon = vary(raw.map(q => q.lon), S); la = vary(raw.map(q => q.lat), S); const bad = raw.map((q, i) => { const px = 512 * 2 ** zoom[i] / 360; return Math.abs(q.lon - lon[i]) * px > W * .22 || Math.abs(q.lat - la[i]) * px / Math.cos(lat * Math.PI / 180) > H * .12; }); if (!bad.some(Boolean)) break;
      const f = S.map((_, i) => { for (let j = Math.max(0, i - 12); j <= Math.min(N, i + 12); j++) if (bad[j]) return .7; return 1; }), g = blur(f, 4); S = S.map((s, i) => Math.max(.4, s * g[i])); }
    sig = Math.max(2, S.reduce((a, b) => a + b) / (N + 1));
  } else for (let t = 0; t < 12; t++) { lon = blur(raw.map(q => q.lon), sig); la = blur(raw.map(q => q.lat), sig); const far = raw.some((q, i) => { const px = 512 * 2 ** zoom[i] / 360; return Math.abs(q.lon - lon[i]) * px > W * .24 || Math.abs(q.lat - la[i]) * px / Math.cos(lat * Math.PI / 180) > H * .13; }); if (!far || sig < 1.2) break; sig *= .75; }
  const reach = Math.max(2, Math.round(sig * 2)); let prev = 0;
  let br = lon.map((_, i) => { const a = Math.max(0, i - reach), b = Math.min(N, i + reach); let t = Math.atan2((lon[b] - lon[a]) * Math.cos(la[i] * Math.PI / 180), la[b] - la[a]) * 180 / Math.PI; while (t - prev > 180) t -= 360; while (t - prev < -180) t += 360; return prev = t; });
  br = blur(br, sig * 3);
  const k = tilted() ? 1 : 2, low = !tilted() && zmax - c.zoom < .9 ? c.zoom : zmin, level = z => [Math.min(17, Math.floor(z + k + .15)), 0], levels = opt.cam === 'whole' ? [] : [level(low)]; if (levels.length && r.view) { const n = level(zmax); if (n[0] > levels[0][0]) levels.push([n[0], zmax - .05]); } lockTiles(map, levels, k); setTerrain(map); $('threeD').hidden = !tilted();
  return { levels, k, dur, W, H, over: { lon: c.center.lng, lat: c.center.lat, zoom: c.zoom }, zoom, lon, la, br, pitch: 54 };
}
function camera(c, q, mode, z = coda) { // z = seconds since the pin arrived
  const m = a => pickAt(a, q), t = pickAt(route.clock, q) * c.dur, out = q < 1 ? 0 : smooth(0, RISE() || 1, z - waitEnd()), mix = (a, b, x) => a + (b - a) * x;
  // The flat map starts beside the pin, and rises to show the whole route after the last call-out.
  const w = mode === 'whole' ? 0 : mode === 'follow' ? 1 : mode === 'flight' ? smooth(0, 5, t) * (1 - out) : 1 - out, k = 1 - (1 - w) ** 2, tilt = mode === 'flight' || mode === 'follow'; let b = m(c.br); b = ((b + 180) % 360 + 360) % 360 - 180;
  return { center: [mix(c.over.lon, m(c.lon), k), mix(c.over.lat, m(c.la), k)], zoom: mix(c.over.zoom, m(c.zoom), w), pitch: tilt ? c.pitch * w : 0, bearing: tilt ? b * w : 0 };
}
function draw(map, q, cam, z = coda) {
  const r = route; if (!r) return; const h = at(r.P, r.km * q), F = r.feats;
  let n = 0, lo = 0, hi = F.length; while (lo < hi) { const m = (lo + hi) >> 1; if (F[m].e <= h.i) lo = m + 1; else hi = m; } n = lo;
  if (q >= 1) n = F.length;
  for (let i = Math.min(n, map._n); i < Math.max(n, map._n); i++) map.setFeatureState({ source: 'done', id: i + 1 }, { on: i < n }); map._n = n;
  const out = [], f = F[n];
  // The live part starts one stretch early, so no gap can show between the two sources.
  if (n > 0) { const g = F[n - 1]; out.push(line(r.P.slice(g.s, g.e + 1).map(x => [x.lon, x.lat]), { c: g.c })); }
  if (f && h.i >= f.s) { const c = r.P.slice(f.s, h.i + 1).map(x => [x.lon, x.lat]); c.push([h.lon, h.lat]); out.push(line(c, { c: f.c })); }
  const k = card(h, z), a = k ? k.life : 0, wave = k ? (a * 2.6) % 1 : 0; out.push(point(h, { r: 8 + 14 * wave, ro: k ? .9 * (1 - wave) : 0 })); map.getSource('live').setData(fc(out));
  let c = 0; while (c < r.cards.length && r.cards[c].km <= h.km + 1e-6) c++; if (c !== map._w) { map._w = c; map.getSource('wpts').setData(fc(r.cards.slice(0, c).map((x, i) => point(x, { img: map._pins[i], n: i })))); }
  if (cam) map.jumpTo(cam); return h;
}

// ---------- screen ----------
let map, mapOK = false; const PAD = () => $('stage').clientHeight > 460 ? { top: 130, bottom: 150, left: 34, right: 34 } : { top: 50, bottom: 60, left: 40, right: 40 };
function note(t) { $('note').hidden = !t; $('note').textContent = t || ''; clearTimeout(note.t); if (t) note.t = setTimeout(() => $('note').hidden = true, 9000); }
function figures(h) { // value, label, blue
  const r = route, a = []; if (shows('km')) a.push([fKm(h.km) + ' km', 'Distance']); if (r.timed && r.bySpeed) a.push([Math.round(h.v || 0) + ' km/h', 'Speed']); if (r.hasEle && shows('ele')) a.push([Math.round(h.e).toLocaleString('en-GB') + ' m', 'Elevation']); return a;
}
function totals() { const r = route, d = r.on, a = []; if (shows('km')) a.push([fKm(r.km) + ' km', 'Distance']); if (r.timed) a.push([fDur(d.reduce((s, x) => s + x.moving, 0)), 'Moving time']); if (r.hasEle && shows('ele')) a.push([Math.round(Math.max(...d.map(x => x.high))).toLocaleString('en-GB') + ' m', 'Highest']); return a; }
function heads(h) { // day, date line, drive name
  let k = 0, d = route.on[0]; for (const x of route.on) { d = x; if (h.km <= (k += x.km)) break; }
  return { when: opt.under.trim(), drive: d.name, land: (route.P[h.i + 1] || route.P[h.i]).c || '' };
}
const card = (h, z = coda) => { if (!shows('places')) return null; const c = route.cards.findLast(c => c.km <= h.km); if (!c) return null; const life = (pickAt(route.clock, h.km / route.km) - pickAt(route.clock, c.km / route.km)) * RUN() / LIFE + (h.km >= route.km - 1e-6 ? z / LIFE : 0); return life < 1 ? { ...c, life } : null; };
function show(moveCam) {
  $('play').innerHTML = playing ? '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2h5v18H3zM14 2h5v18h-5z"/></svg>' : '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 3l15 9-15 9z"/></svg>';
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); chart();
  hud(); if (!route) return;
  const h = at(route.P, route.km * p);
  if (mapOK) draw(map, p, moveCam && cams ? camera(cams, p, opt.cam) : null);
  $('chart').setAttribute('aria-valuenow', Math.round(p * 100)); $('chart').setAttribute('aria-valuetext', [heads(h).land, fKm(h.km) + ' km'].filter(Boolean).join(', '));
}
function hud() {
  const c = $('hudc'), W = c.clientWidth, H = c.clientHeight, D = Math.min(2.5, devicePixelRatio || 1), g = c.getContext('2d'); if (!W) return;
  if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) { c.width = Math.round(W * D); c.height = Math.round(H * D); }
  g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); if (route) overlay(g, W, H, p, p >= 1 && coda === Infinity ? 1 : 0, true);
}
function chart() {
  const c = $('chart'), W = c.clientWidth, H = c.clientHeight, D = Math.min(3, devicePixelRatio || 1), g = c.getContext('2d'); if (!W) return;
  if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) { c.width = Math.round(W * D); c.height = Math.round(H * D); }
  g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); if (!route) return; const r = route;
  if (r.prof?.W !== W) { r.prof = { W, q: Array.from({ length: Math.ceil(W / 3) }, (_, i) => at(r.P, r.km * i / (Math.ceil(W / 3) - 1))) }; }
  const Q = r.prof.q, x = p * W, es = Q.map(q => q.e), lo = Math.min(...es), hi = Math.max(...es, lo + 20);
  if (r.timed || r.hasEle) Q.forEach((q, i) => { const px = i * W / (Q.length - 1), f = r.hasEle ? .15 + .85 * (q.e - lo) / (hi - lo) : clamp(q.v / r.vmax, .04, 1); g.globalAlpha = px <= x ? 1 : .35; g.fillStyle = r.bySpeed ? colour(q.v / r.vmax) : inZone(q.km) ? opt.explore : SAND; g.fillRect(px - 1, H - f * (H - 6), 2, f * (H - 6)); });
  else { g.globalAlpha = .35; g.fillStyle = '#fff'; g.fillRect(0, H / 2 - 3, W, 6); g.globalAlpha = 1; g.fillStyle = ROAD; g.fillRect(0, H / 2 - 3, x, 6); }
  g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(clamp(x - 1.5, 0, W - 3), 0, 3, H);
}
function keyRow() {
  const r = route;
  const key = $('key'); key.replaceChildren();
  const add = (t, c) => { const e = mk('span', '', t); if (c) { const b = mk('i', 'sw'); b.style.background = c; e.prepend(b); } key.append(e); };
  if (r) { if (r.bySpeed) { add('0'); key.append(mk('span', 'ramp')); add(`${r.vmax} km/h`); } else { }
    if (r.on.some(d => d.sample || d.straight)) add('Straight lines between points. Not for navigation.'); else if (r.hasEle) add('Bars show ground height'); } else add('Tick a drive to show it');
}
function rebuild() {
  makeRoute(); playing = false; p = 0; coda = Infinity; cams = null; const r = route;
  keyRow();
  stats(); list(); placeList(); zoneList(); if (mapOK) { fill(map); frame(); } p = r ? 1 : 0; show(false);
}
function frame() { if (!route) return; cams = plan(map, RUN(), PAD()); map.jumpTo({ center: [cams.over.lon, cams.over.lat], zoom: cams.over.zoom, pitch: 0, bearing: 0 }); }
function stats() {
  const o = $('stats'); o.replaceChildren(); if (!route) return; const d = route.on, sum = k => d.reduce((s, x) => s + (x[k] || 0), 0), a = [['Distance', fKm(route.km), 'km', d.length > 1 ? `${d.length} drives` : '']];
  if (d.some(x => x.timed)) { const t = d.filter(x => x.timed), mv = sum('moving'), km = t.reduce((s, x) => s + x.km, 0), H = d.flatMap(x => x.halts), long = H.reduce((m, h) => Math.max(m, h.end - h.start), 0);
    a.push(['Moving time', fDur(mv), '', `Stopped ${fDur(sum('stopped'))}`], ['Moving average', mv ? Math.round(km / (mv / 3.6e6)) : 0, 'km/h', ''], ['Top speed', Math.round(Math.max(...t.map(x => x.top))), 'km/h', 'Over 10 seconds or more'], ['Halts', H.length, '', long ? `Longest ${fDur(long)}` : '2 minutes or more']); }
  if (d.some(x => x.hasEle)) a.push(['Highest point', Math.round(Math.max(...d.filter(x => x.hasEle).map(x => x.high))), 'm', ''], ['Total climb', Math.round(sum('climb')).toLocaleString('en-GB'), 'm', '']);
  for (const [k, n, u, s] of a) { const w = mk('div'), dd = mk('dd'); dd.append(mk('span', 'num', n), u ? ' ' + u : ''); if (s) dd.append(mk('small', '', s)); w.append(mk('dt', '', k), dd); o.append(w); }
}
function list() {
  $('list').replaceChildren(...order(shown()).map(d => {
    const li = mk('li'), c = mk('input'); c.type = 'checkbox'; c.checked = d.on; c.setAttribute('aria-label', 'Show ' + d.name); c.onchange = () => { d.on = c.checked; if (!d.sample) save(d); rebuild(); };
    const n = mk('button', 'n', d.name); n.append(mk('span', '', [d.sample ? 'Sample, not a real track' : d.straight ? 'Points only' : d.timed ? `${fDate(d.start)}, ${fTime(d.start)}` : 'Planned, no times', fKm(d.km) + ' km'].join(' · ')));
    n.title = 'Show this drive only'; n.onclick = () => { shown().forEach(x => { const was = x.on; x.on = x === d; if (was !== x.on && !x.sample) save(x); }); rebuild(); };
    li.append(c, n); if (!d.sample) { const x = mk('button', 'x', '×'); x.setAttribute('aria-label', 'Remove ' + d.name); x.onclick = () => { if (!x.classList.contains('sure')) { x.classList.add('sure'); x.textContent = 'Delete'; setTimeout(() => { x.classList.remove('sure'); x.textContent = '×'; }, 3500); return; } drives = drives.filter(q => q !== d); store('readwrite', s => s.delete(d.id)).catch(() => {}); rebuild(); }; li.append(x); } return li;
  }));
  $('drivehint').textContent = drives.length ? 'Tap a name to show that drive only. Drives stay on this phone. Keep your original GPX files.' : 'Add your GPX files to replace the sample. You can choose many files at once.';
}
function say(lines, bad) { const e = $('addmsg'); e.hidden = !lines.length; e.className = bad ? 'bad' : ''; e.replaceChildren(...lines.map(x => mk('div', '', x))); }
async function addFiles(files) {
  const bad = []; let n = 0, same = 0, straight = 0, first = null; say(['Reading files…']);
  const one = (text, name) => {
    const g = readGPX(text, name); if (!g.drives.length) { bad.push(`${name}: there is no route and fewer than two points in this file.`); return; }
    g.drives.forEach((d, i) => {
      if (drives.some(x => x.name === d.name && x.start === d.start && Math.abs(x.km - d.km) < .01)) { same++; return; }
      const v = { ...d, id: `${Date.now()}-${n}-${Math.random().toString(36).slice(2, 7)}`, added: Date.now() + n++, on: true, wpts: i ? [] : g.wpts }; if (d.straight) straight++; first ||= v; drives.push(v); save(v);
    });
  };
  for (const f of files) try {
    let buf; try { buf = await f.arrayBuffer(); } catch { throw Error('the phone could not open it. If it is in iCloud, download it in the Files app first.'); }
    const b = new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b) { const inside = await unzip(buf); if (!inside.length) throw Error('there are no GPX files in this zip file.'); for (const x of inside) try { one(x.text, x.name); } catch (e) { bad.push(`${x.name}: ${e.message}`); } }
    else one(new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(buf), f.name);
  } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  if (n) try { rebuild(); } catch (e) { bad.push('The map could not draw this drive: ' + e.message); }
  say([n && `${n} drive${n > 1 ? 's' : ''} added.`, straight && `Files with points only: ${straight}. The app joins the points with straight lines.`, same && `${same} already in the list.`, ...bad].filter(Boolean), bad.length);
}
function setZoom(z) {
  if (route?.zones.length) { const near = p > 0 && p < 1 ? inZone(p * route.km) : true, up = z > opt.zoom ? -1 : 1; if (near) setWidth('near', opt.near + 2 * up); else setWidth('far', opt.far + 10 * up); return; }
  opt.zoom = clamp(Math.round(z * 2) / 2, -4, 4); keep(); $('zoom').value = opt.zoom; $('zoomval').textContent = opt.zoom > 0 ? `+${opt.zoom}` : opt.zoom || 'Standard'; if (!mapOK || !route) return;
  if (opt.cam === 'whole') { opt.cam = 'above'; keep(); document.querySelectorAll('[name=cam]')[0].checked = true; } if (p <= 0 || p >= 1) p = .45; cams = plan(map, RUN(), PAD()); show(true); if (playing) loadAhead(cams, p);
}
function zoomBox() {
  const f = mk('div', 'seg'), l = mk('label', 'rng'), i = mk('input'), o = mk('output', '', opt.zoom > 0 ? `+${opt.zoom}` : opt.zoom || 'Standard'); f.id = 'zoombox'; o.id = 'zoomval'; i.id = 'zoom'; i.type = 'range'; i.min = -4; i.max = 4; i.step = .5; i.value = opt.zoom; i.oninput = () => setZoom(+i.value);
  const t = mk('span', '', 'Zoom: wider to closer'); t.style.fontWeight = 600; l.append(t, o, i); f.append(l); return f;
}
$('zoomOut').onclick = () => setZoom(opt.zoom - .5); $('zoomIn').onclick = () => setZoom(opt.zoom + .5);
function options() {
  const seg = (key, legend, items) => { const f = mk('fieldset', 'seg'), d = mk('div'); f.append(mk('legend', '', legend), d); for (const [v, t] of items) { const l = mk('label'), i = mk('input'); i.type = 'radio'; i.name = key; i.checked = String(opt[key]) === String(v); i.onchange = () => { opt[key] = v; keep(); if (key === 'look') { const L = LOOKS[v]; Object.assign(opt, { glow: L.glow, dark: L.dark, width: L.width }); keep(); stylePanel(); } if (key === 'line') return rebuild(); if (mapOK) { if (key === 'look') setLook(map); if (route && (key === 'dur' || key === 'cam' || key === 'steady')) { cams = plan(map, RUN(), PAD()); if (p > 0 && p < 1) show(true); } } if (key === 'dur') zoneList(); }; l.append(i, mk('span', '', t)); d.append(l); } return f; };
  $('opts').append(seg('cam', 'Camera', Object.entries(CAMS)), zoomBox(), seg('look', 'Look', Object.entries(LOOKS).map(([k, v]) => [k, v.label])), seg('line', 'Line colour', [['surface', 'One colour'], ['speed', 'Speed']]), seg('dur', 'Length', [['auto', 'Automatic'], [15, '15 s'], [30, '30 s'], [60, '60 s'], [90, '90 s'], [120, '120 s']]), seg('quality', 'Quality', [['full', 'Full, 1080p'], ['quick', 'Quick, 720p']]), seg('shape', 'Shape', Object.entries(SHAPES).map(([k, v]) => [k, v[0]])));
}
const smallFonts = () => { const [a, b] = SMALLS[opt.small] || SMALLS.tech; return [`500 30px "${a}"`, `600 30px "${b}"`, '400 20px Saira']; };
let applied = '';
function applyStyle(colours) {
  const [f, w, k] = fontOf(), st = document.documentElement.style; st.setProperty('--num', `"${f}"`); st.setProperty('--numw', w); st.setProperty('--ts', opt.size / 100 * k); st.setProperty('--ls', opt.size / 100); st.setProperty('--text', opt.text); st.setProperty('--road', opt.road);
  Promise.all(smallFonts().map(x => document.fonts.load(x))).then(() => { forgetLayers(); hud(); }).catch(() => {});
  document.fonts.load(`${w} 40px "${f}"`).then(() => { if (applied !== f) { applied = f; if (mapOK) fill(map); show(false); } }).catch(() => {});
  ROAD = opt.road; SAND = opt.sand; if (colours && route) { makeRoute(); keyRow(); if (mapOK) fill(map); } if (mapOK) setLook(map); show(false);
}
let due = 0, dueColours = false; function restyle(colours) { keep(); dueColours ||= colours; if (!due) due = requestAnimationFrame(() => { const c = dueColours; due = 0; dueColours = false; applyStyle(c); }); }
function stylePanel() {
  const box = $('styles'); box.replaceChildren(); const fs = (t, cls) => { const f = mk('fieldset', 'seg'), d = mk('div', cls); f.append(mk('legend', '', t), d); box.append(f); return d; };
  const pill = (type, name, text, on, fn) => { const l = mk('label'), i = mk('input'), t = mk('span', '', text); i.type = type; i.name = name; i.checked = on; i.onchange = () => fn(i.checked); l.append(i, t); return [l, t]; };
  const lf = fs('Layout'); for (const k in LAYOUTS) lf.append(pill('radio', 'layout', LAYOUTS[k], opt.layout === k, () => { opt.layout = k; restyle(); })[0]);
  const ff = fs('Font for titles and numbers'); for (const k in FONTS) { const [l, t] = pill('radio', 'font', FONT_LABELS[k], opt.font === k, () => { opt.font = k; restyle(); }); t.style.font = `${FONTS[k][1]} ${Math.round(21 * FONTS[k][2])}px "${FONTS[k][0]}"`; ff.append(l); }
  const sf = fs('Font for small text'); for (const k in SMALLS) { const [l, t] = pill('radio', 'small', SMALL_LABELS[k], opt.small === k, () => { opt.small = k; restyle(); }); t.style.fontFamily = `"${SMALLS[k][0]}"`; sf.append(l); }
  const range = (d, key, text, a, b, step, unit) => { const l = mk('label', 'rng'), i = mk('input'), o = mk('output', '', opt[key] + unit); i.type = 'range'; i.min = a; i.max = b; i.step = step; i.value = opt[key]; i.oninput = () => { opt[key] = +i.value; o.textContent = i.value + unit; restyle(); }; l.append(mk('span', '', text), o, i); d.append(l); };
  const sz = fs('Size', 'stack1'); range(sz, 'size', 'Text size', 70, 130, 5, '%');
  const cs = fs('Colours'); for (const [k, t] of [['text', 'Text'], ['sand', 'Route line'], ['explore', 'Explore sections'], ['road', 'Labels and icons']]) { const l = mk('label', 'col'), i = mk('input'); i.type = 'color'; i.value = opt[k]; i.oninput = () => { opt[k] = i.value; restyle(k !== 'text'); }; l.append(i, t); cs.append(l); }
  const ln = fs('Line and map', 'stack1'); range(ln, 'width', 'Line thickness', 1, 8, .5, ''); range(ln, 'glow', 'Line glow', 0, 100, 5, '%'); range(ln, 'dark', 'Map darkness', 0, 90, 5, '%');
  const sh = fs('Show on the map and in videos'); for (const k in SHOWS) sh.append(pill('checkbox', 'show-' + k, SHOWS[k], shows(k), on => { opt.hide = opt.hide.filter(x => x !== k); if (!on) opt.hide.push(k); restyle(); })[0]);
}
function openStyle(on) { if (on && form) closePlace(); if (on && zf) closeZone(); $('sheet').hidden = !on; $('styleBtn').setAttribute('aria-expanded', on); if (on) { scrollTo(0, 0); playing = false; if (route && (p <= 0 || p >= 1)) p = .45; show(true); $('styleClose').focus({ preventScroll: true }); } else $('styleBtn').focus({ preventScroll: true }); }
$('styleBtn').onclick = () => openStyle($('sheet').hidden); $('styleClose').onclick = () => openStyle(false);
$('styleReset').onclick = () => { const L = LOOKS[opt.look]; Object.assign(opt, STYLE, { hide: [], glow: L.glow, dark: L.dark, width: L.width }); stylePanel(); restyle(true); };
// ---------- places ----------
function redo(at) { // rebuild the call-outs and stay at the same point
  const keepKm = at ?? (route ? p * route.km : 0); makeRoute(); cams = null; placeList(); zoneList(); if (!route) return; if (mapOK) { fill(map); cams = plan(map, RUN(), PAD()); } p = clamp(keepKm / route.km, 0, 1); coda = Infinity; show(true);
}
const kmText = c => { const h = at(route.P, c.km), d = heads({ ...h }); return [`km ${fKm(c.km)}`, h.t ? `${fDate(h.t).slice(0, -5)}, ${fTime(h.t)}` : ''].filter(Boolean).join(', '); };
function goTo(c) { scrollTo(0, 0); playing = false; p = clamp((c.km + route.km / 900) / route.km, 0, .999); show(true); }
function placeList() {
  const box = $('places'); box.replaceChildren(); if (!route) return;
  for (const c of route.every) { const li = mk('li'), k = mk('input'), n = mk('button', 'n', c.name), e = mk('button', 'ed', 'Edit'); k.type = 'checkbox'; k.checked = !hidden.has(c.key); k.setAttribute('aria-label', 'Show ' + c.name); k.onchange = () => { k.checked ? hidden.delete(c.key) : hidden.add(c.key); keepPlaces(); redo(); };
    n.append(mk('span', '', [c.sub, kmText(c)].filter(Boolean).join(' · '))); n.title = 'Show on the map'; n.onclick = () => goTo(c); e.setAttribute('aria-label', 'Edit ' + c.name); e.onclick = () => openPlace(c); li.append(k, n, e); box.append(li); }
  $('placehint').textContent = route.every.length ? 'Tap a name to see it on the map. Remove the tick to hide a call-out.' : 'Tap a point on the trail to add a call-out.';
}
function anchor(o, km) { for (const id in route.starts) { const [k, len] = route.starts[id]; if (km >= k - 1e-6 && km <= k + len + 1e-6) { o.drive = id; o.at = km - k; } } return o; } // stays with its drive when other drives change
let form = null, spot = null;
function openPlace(c, km) {
  if (!route) return; if (zf) closeZone(); if (!$('sheet').hidden) openStyle(false); playing = false; form = { from: c || null, own: c?.own || null, kind: c?.kind || null, km: c?.km ?? null, lon: c?.lon, lat: c?.lat };
  $('plname').value = c?.name || ''; $('plsub').value = c?.sub || ''; $('pltitle').textContent = c ? 'Edit place' : 'Add place'; $('pldel').hidden = !form.own; $('pldel').textContent = 'Delete'; $('plsay').textContent = '';
  $('plform').hidden = false; document.body.classList.add('placing'); scrollTo(0, 0); kinds();
  if (c) { goTo(c); locatePlace(c.km, passes(c, route)); } else if (km != null) { show(false); setPlace(km); } else if (p > 0 && p < 1) { show(true); setPlace(p * route.km); } else { show(false); locatePlace(null); }
  if (!c) $('plname').focus({ preventScroll: true });
}
function closePlace() { form = null; $('plform').hidden = true; document.body.classList.remove('placing'); spot?.remove(); spot = null; $('addplace').focus({ preventScroll: true }); }
function kinds() {
  const now = form.kind || kindOf({ name: $('plname').value }); $('plkinds').replaceChildren(...Object.entries(KIND_LABELS).map(([k, t]) => { const l = mk('label'), i = mk('input'), s = mk('span'), c = mk('canvas'); i.type = 'radio'; i.name = 'plkind'; i.checked = k === now; i.onchange = () => { form.kind = k; kinds(); }; c.width = c.height = 48; icon(c.getContext('2d'), k, 24, 24, 17, k === now ? '#fff' : '#10231c'); s.append(c, t); l.append(i, s); return l; }));
}
function onTrail(lon, lat, near) { // the closest point of the trail; near = stay on this visit when the trail passes twice
  const ps = passes({ lon, lat }, route), q = near == null ? ps[0] : ps.reduce((a, b) => Math.abs(b.km - near) < Math.abs(a.km - near) ? b : a), step = route.km / 2000; let km = q.km, best = 1e9;
  for (let k = Math.max(0, q.km - step * 2); k <= Math.min(route.km, q.km + step * 2); k += step / 40) { const d = dist({ lon, lat }, at(route.P, k)); if (d < best) { best = d; km = k; } }
  return { km, ps };
}
function setPlace(km) { const h = at(route.P, km); form.lon = h.lon; form.lat = h.lat; locatePlace(km, passes(h, route)); }
function locatePlace(km, ps = []) {
  $('plpass').replaceChildren(); $('plsave').disabled = km == null; if (km == null) { $('plwhere').textContent = 'Tap a point on the trail.'; return; }
  form.km = km; $('plwhere').textContent = `${kmText({ km })}. Tap another point on the trail to move it.`;
  if (ps.length > 1) { $('plpass').append('You passed here more than once. Show it at: '); const now = ps.reduce((a, b) => Math.abs(b.km - km) < Math.abs(a.km - km) ? b : a); for (const q of ps.slice(0, 5)) { const b = mk('button', q === now ? 'on' : '', kmText(q)); b.type = 'button'; b.onclick = () => { form.km = q.km; locatePlace(q.km, ps); }; $('plpass').append(b); } }
  if (mapOK) { if (!spot) { spot = new maplibregl.Marker({ element: mk('div', 'spot'), draggable: true, anchor: 'bottom' }); spot.on('dragend', () => { const z = spot.getLngLat(); setPlace(onTrail(z.lng, z.lat, form.km).km); }); } spot.setLngLat([form.lon, form.lat]).addTo(map); }
}
function tapTrail(e) {
  if (!route) return; if (zf) return tapZone(e); const { km } = onTrail(e.lngLat.lng, e.lngLat.lat, form?.km ?? (p > 0 && p < 1 ? p * route.km : null)), h = at(route.P, km), a = map.project([h.lon, h.lat]);
  if (form) setPlace(km); else if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 28) openPlace(null, km);
}
// ---------- explore sections ----------
const LIMIT = { near: [3, 40, 1], far: [40, 200, 5] };
function setWidth(k, v) { // show the change at a point where it applies
  const [a, b, s] = LIMIT[k]; opt[k] = clamp(Math.round(v / s) * s, a, b); keep(); zoneList(); if (!mapOK || !route?.zones.length) return; if (opt.cam === 'whole') { opt.cam = 'above'; keep(); document.querySelectorAll('[name=cam]')[0].checked = true; }
  cams = plan(map, RUN(), PAD()); const ok = q => k === 'near' ? route.view[q] < opt.near * 1.02 : route.view[q] > opt.far * .98, now = Math.round(p * N);
  if (p <= 0 || p >= 1 || !ok(now)) { const all = Array.from({ length: N - 1 }, (_, i) => i + 1).filter(ok); if (all.length) p = all[all.length >> 1] / N; } coda = Infinity; show(true); if (playing) loadAhead(cams, p);
}
const spanText = z => { const A = at(route.P, z.a), B = at(route.P, z.b); return [`km ${fKm(z.a)} to ${fKm(z.b)}`, A.t && B.t ? `${fDate(A.t).slice(0, -5)}, ${fTime(A.t)} to ${fTime(B.t)}` : ''].filter(Boolean).join(' · '); };
function zoneList() {
  const box = $('zones'), on = !!route?.zones.length; box.replaceChildren(); $('widths').hidden = !on; $('zoombox').hidden = on; if (!route) return;
  route.zones.forEach((z, i) => { const li = mk('li'), n = mk('button', 'n', `Explore ${i + 1}`), e = mk('button', 'ed', 'Edit'); n.append(mk('span', '', spanText(z))); n.title = 'Show on the map'; n.onclick = () => goTo({ km: (z.a + z.b) / 2 }); e.setAttribute('aria-label', `Edit Explore ${i + 1}`); e.onclick = () => openZone(z); li.append(n, e); box.append(li); });
  for (const k in LIMIT) { $(k).value = opt[k]; $(k + 'val').textContent = `${opt[k]} km wide`; }
  const fast = on && screens() / RUN() > .3; $('zonehint').textContent = !on ? 'Mark the parts you want to show close and slow. The app then shows the rest wide and fast.' : fast ? `The pin moves fast at this length. For a slower pin, set Length to Automatic (${autoDur()} s).` : 'The rest of the route is Cruise: wide and fast.';
}
let zf = null; // the section form
function openZone(z) {
  if (!route) return; if (form) closePlace(); if (!$('sheet').hidden) openStyle(false); playing = false; zf = { own: z?.own || null, a: z?.a ?? null, b: z?.b ?? null, side: 'a', pins: {} };
  $('ztitle').textContent = 'Explore section'; $('zdel').hidden = !z; $('zdel').textContent = 'Delete'; $('zform').hidden = false; document.body.classList.add('placing'); scrollTo(0, 0); p = 1; coda = Infinity; show(false); if (mapOK) frame(); drawZone();
}
function closeZone() { if (!zf) return; for (const k in zf.pins) zf.pins[k].remove(); zf = null; $('zform').hidden = true; document.body.classList.remove('placing'); if (mapOK) map.getSource('zone').setData(fc([])); $('addzone').focus({ preventScroll: true }); }
function drawZone(ps = []) {
  const { a, b, side } = zf, both = a != null && b != null; $('zsave').disabled = !both || a === b;
  for (const [k, id, t] of [['a', 'zstart', 'Start'], ['b', 'zend', 'End']]) { const e = $(id); e.className = side === k ? 'on' : ''; e.setAttribute('aria-pressed', side === k); e.replaceChildren(t, mk('small', '', zf[k] == null ? 'Not chosen' : kmText({ km: zf[k] }))); }
  $('zsay').textContent = both ? 'Tap Save. To move a point, choose Start or End, then tap the trail.' : side === 'a' ? 'Tap the trail where the section starts.' : 'Tap the trail where the section ends.'; $('zpass').replaceChildren();
  if (ps.length > 1) { $('zpass').append('You passed here more than once. Use: '); const now = ps.reduce((x, y) => Math.abs(y.km - zf[side]) < Math.abs(x.km - zf[side]) ? y : x); for (const q of ps.slice(0, 5)) { const e = mk('button', q === now ? 'on' : '', kmText(q)); e.type = 'button'; e.onclick = () => { zf[side] = q.km; drawZone(ps); }; $('zpass').append(e); } }
  if (!mapOK) return; for (const k of ['a', 'b']) if (zf[k] != null) { const h = at(route.P, zf[k]), m = zf.pins[k] ||= new maplibregl.Marker({ element: mk('div', 'zpin', k === 'a' ? 'Start' : 'End'), anchor: 'bottom' }); m.setLngLat([h.lon, h.lat]).addTo(map); }
  let c = []; if (both) { const [x, y] = [Math.min(a, b), Math.max(a, b)], A = at(route.P, x), B = at(route.P, y); c = [[A.lon, A.lat], ...route.P.filter(q => q.km > x && q.km < y).map(q => [q.lon, q.lat]), [B.lon, B.lat]]; } map.getSource('zone').setData(fc(c.length ? [line(c)] : []));
}
function tapZone(e) {
  const k = zf.side, { km, ps } = onTrail(e.lngLat.lng, e.lngLat.lat, zf[k]), later = k === 'b' && zf.b == null && zf.a != null ? ps.find(q => q.km > zf.a) : null; zf[k] = later ? onTrail(e.lngLat.lng, e.lngLat.lat, later.km).km : km;
  if (k === 'a' && zf.b == null && ps.length < 2) { zf.side = 'b'; drawZone(); } else drawZone(ps);
}
$('addzone').onclick = () => openZone(); $('zclose').onclick = closeZone; $('zstart').onclick = () => { zf.side = 'a'; drawZone(); }; $('zend').onclick = () => { zf.side = 'b'; drawZone(); };
for (const k in LIMIT) $(k).oninput = e => setWidth(k, +e.target.value);
$('zform').onsubmit = e => { e.preventDefault(); const [a, b] = [Math.min(zf.a, zf.b), Math.max(zf.a, zf.b)], z = { id: zf.own?.id || Date.now() + '', a: anchor({}, a), b: anchor({}, b) }; zones = zf.own ? zones.map(x => x.id === z.id ? z : x) : [...zones, z]; keepZones(); closeZone(); redo(a); };
$('zdel').onclick = () => { if ($('zdel').textContent === 'Delete') { $('zdel').textContent = 'Tap again to delete'; return; } zones = zones.filter(x => x.id !== zf.own.id); keepZones(); closeZone(); redo(); };
$('addplace').onclick = () => openPlace(); $('pinBtn').onclick = () => { if (form) closePlace(); else openPlace(); };
$('plclose').onclick = closePlace; $('plname').oninput = () => { if (!form.kind) kinds(); };
$('plform').onsubmit = e => {
  e.preventDefault(); const name = $('plname').value.trim(); if (!name) { $('plsay').textContent = 'Type a name first.'; $('plname').focus(); return; } if (form.lon == null) return;
  const o = anchor({ id: form.own?.id || Date.now() + '', name, sub: $('plsub').value.trim(), kind: form.kind || kindOf({ name }), lon: form.lon, lat: form.lat }, form.km);
  if (form.own) own = own.map(x => x.id === o.id ? o : x); else { own.push(o); if (form.from) hidden.add(form.from.key); } // an edited automatic call-out becomes the person's own
  keepPlaces(); closePlace(); redo(form2km(o));
};
const form2km = o => { const s = route.starts[o.drive]; return s ? s[0] + o.at + route.km / 900 : undefined; };
$('pldel').onclick = () => { if ($('pldel').textContent === 'Delete') { $('pldel').textContent = 'Tap again to delete'; return; } own = own.filter(x => x.id !== form.own.id); keepPlaces(); closePlace(); redo(); };
function tick(t) { if (!playing) return; const dt = Math.min(.1, (t - last) / 1000); last = t; 
  if (p < 1) { p = qAt(Math.min(1, pickAt(route.clock, p) + dt / RUN())); coda = p < 1 ? Infinity : 0; } else coda += dt;
  if (p >= 1 && coda >= waitEnd() + RISE()) { coda = Infinity; playing = false; }
  show(true); if (playing) requestAnimationFrame(tick); }
$('play').onclick = () => { if (!route) return; if (form) closePlace(); if (zf) closeZone(); if (!playing) { if (p >= 1 && coda === Infinity) p = 0; playing = true; if (cams) loadAhead(cams, p); last = performance.now(); requestAnimationFrame(tick); } else playing = false; show(playing); };
const seek = e => { const b = $('chart').getBoundingClientRect(); p = clamp((e.clientX - b.left) / b.width, 0, 1); coda = Infinity; show(true); };
$('chart').onpointerdown = e => { if (!route) return; playing = false; $('chart').setPointerCapture(e.pointerId); seek(e); }; $('chart').onpointermove = e => { if ($('chart').hasPointerCapture(e.pointerId)) seek(e); };
$('chart').onkeydown = e => { const s = { ArrowRight: .01, ArrowUp: .01, ArrowLeft: -.01, ArrowDown: -.01 }[e.key]; if (s) { e.preventDefault(); playing = false; p = clamp(p + s, 0, 1); coda = Infinity; show(true); } };
$('file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFiles(f); };
$('under').value = opt.under; $('under').oninput = e => { opt.under = e.target.value; keep(); hud(); }; $('under').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('title').value = opt.title; $('title').oninput = e => { opt.title = e.target.value; keep(); hud(); }; $('title').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('threeD').onclick = () => { opt.d3 = !opt.d3; keep(); $('threeD').setAttribute('aria-pressed', opt.d3); if (mapOK) { setTerrain(map); show(false); } }; $('threeD').setAttribute('aria-pressed', opt.d3);
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
const ro = new ResizeObserver(() => { if (mapOK && route) cams = plan(map, RUN(), PAD()); chart(); hud(); }); ro.observe($('chart')); document.fonts.ready.then(() => { forgetLayers(); show(false); }); ro.observe($('stage'));

// ---------- video ----------
let job = null;
const widths = new Map(), layers = new Map();
function letter(g, ch, f, wt) { const k = wt + f + ch; let w = widths.get(k); if (w == null) { g.font = `${wt} 200px ${f}`; w = g.measureText(ch).width / 200; widths.set(k, w); } return w; }
// Draws a part that does not change once, and reuses it. Each kind keeps one copy for each size.
function layer(g, kind, key, x, y, w, h, paint) {
  const D = g.getTransform().a, id = kind + g.canvas.width; let c = layers.get(id);
  if (!c || c.key !== key) { const e = mk('canvas'); e.width = Math.max(1, Math.ceil(w * D)); e.height = Math.max(1, Math.ceil(h * D)); const a = e.getContext('2d'); a.scale(D, D); a.translate(-x, -y); paint(a); c = { key, e }; layers.set(id, c); if (layers.size > 24) layers.delete(layers.keys().next().value); }
  g.drawImage(c.e, x, y, c.e.width / D, c.e.height / D);
}
const forgetLayers = () => { widths.clear(); layers.clear(); };
// One drawing for the live map and the video, so that both look the same.
function overlay(g, W, H, q, fade, live, z = coda) { // fade 0 = driving, 1 = the whole route
  const r = route, tall = H > W, strip = !live && H > W * 2.2, u = live ? clamp(W / 930, .42, .62) : strip ? W / 560 : Math.min(W, H) / 1080, m = (live ? 34 : strip ? 26 : 60) * u, v = opt.size / 100 * u, [ff, FW, fk] = fontOf(), F = `"${ff}","Arial Narrow",sans-serif`, [t1, t2] = SMALLS[opt.small] || SMALLS.tech, T1 = `"${t1}",Saira,sans-serif`, T2 = `"${t2}",Saira,sans-serif`, C = opt.text, dim = '#d8d1c2a8', layout = !strip && LAYOUTS[opt.layout] ? opt.layout : 'a';
  const h = at(r.P, r.km * q), t = heads(h), top = live ? 50 * u : strip ? 34 * u : tall ? 250 * u : 84 * u, base = H - (live ? 40 * u : strip ? 54 * u : tall ? 400 * u : 80 * u), inner = W - 2 * m;
  // side: 0 = left, 1 = right, 2 = centre
  const big = (s, x, y, size, w, c, side = 0) => { s = String(s).toUpperCase(); size *= fk; g.font = `${FW} ${size}px ${F}`; const k = g.measureText(s).width; if (k > w) g.font = `${FW} ${size * w / k}px ${F}`; g.textAlign = ['left', 'right', 'center'][side]; g.fillStyle = c; g.fillText(s, x, y); return Math.min(k, w); };
  const bigW = (s, size) => { g.font = `${FW} ${size * fk}px ${F}`; return g.measureText(String(s).toUpperCase()).width; };
  const wide = (s, size, gap, f, wt) => [...s].reduce((a, ch) => a + (letter(g, ch, f, wt) + gap) * size, -size * gap);
  const small = (s, x, y, size, c, { side = 0, gap = .14, w = inner * .5, f = T1, wt = 500 } = {}) => { s = String(s).toUpperCase(); let k = wide(s, size, gap, f, wt); if (k > w) { size *= w / k; k = wide(s, size, gap, f, wt); } g.textAlign = 'left'; g.fillStyle = c; let z = side === 1 ? x - k : side === 2 ? x - k / 2 : x; const ws = [...s].map(ch => letter(g, ch, f, wt)); g.font = `${wt} ${size}px ${f}`; [...s].forEach((ch, i) => { if (ch !== ' ') g.fillText(ch, z, y); z += (ws[i] + gap) * size; }); return k; };
  const ticks = (x, y, w, z, c) => { const l = 15 * u; g.strokeStyle = c; g.lineWidth = 2.2 * u; g.beginPath(); for (const [a, b, i, j] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + z, 1, -1], [x + w, y + z, -1, -1]]) { g.moveTo(a + l * i, b); g.lineTo(a, b); g.lineTo(a, b + l * j); } g.stroke(); };
  const shade = (g, y0, y1, a, b) => { const s = g.createLinearGradient(0, y0, 0, y1); s.addColorStop(0, a); s.addColorStop(1, b); g.fillStyle = s; g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); };
  g.textBaseline = 'alphabetic'; g.globalAlpha = 1; g.shadowBlur = 0;
  layer(g, 'shade', [W, H, layout, v].join(), 0, 0, W, H, a => { const s = a.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.hypot(W, H) * .56); s.addColorStop(0, '#0000'); s.addColorStop(1, '#0a0803a0'); a.fillStyle = s; a.fillRect(0, 0, W, H);
    shade(a, 0, top + 230 * v, '#0c0a05b8', '#0c0a0500'); if (layout !== 'a') shade(a, H, base - 420 * u, '#0c0a05e0', '#0c0a0500'); });
  if (fade && !live) { g.globalAlpha = .3 * fade; g.fillStyle = '#0c0a05'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  const drive = 1 - fade, cells = fade > .5 ? totals() : figures(h), n = cells.length, k = card(h, z), ka = k ? smooth(0, .1, k.life) * (1 - smooth(.86, 1, k.life)) : 0, sub = k ? k.sub.length > 34 ? k.sub.slice(0, 33) + '…' : k.sub : '', ca = fade > 0 && fade < 1 ? Math.abs(fade - .5) * 2 : 1;
  const profile = (x, y, w, z, { line, dash } = {}) => { // height, filled as far as the pin
    let ty = y + z / 2;
    if (r.hasEle) { const Q = r.prof2 ||= Array.from({ length: 240 }, (_, i) => at(r.P, r.km * i / 239)), es = Q.map(x => x.e), lo = Math.min(...es), hi = Math.max(...es, lo + 20), Y = e => y + z * (1 - .1 - .9 * (e - lo) / (hi - lo)); ty = Y(h.e);
      const paint = (g, c) => { const trace = shut => { g.beginPath(); if (shut) g.moveTo(x, y + z); Q.forEach((p, i) => g[i || shut ? 'lineTo' : 'moveTo'](x + w * i / 239, Y(p.e))); if (shut) g.lineTo(x + w, y + z); };
        trace(true); if (line) { const s = g.createLinearGradient(0, y, 0, y + z); s.addColorStop(0, c); s.addColorStop(1, c.slice(0, 7) + '10'); g.fillStyle = s; } else g.fillStyle = c; g.fill(); if (line) { trace(); g.lineWidth = 3 * u; g.strokeStyle = c.slice(0, 7); g.lineJoin = 'round'; g.stroke(); } };
      const part = (a, b, kind, c) => { g.save(); g.beginPath(); g.rect(x + w * a, y - 6 * u, w * (b - a), z + 6 * u); g.clip(); layer(g, kind, [r.id, x, y, w, z, c, u].join(), x, y - 6 * u, w, z + 6 * u, e => paint(e, c)); g.restore(); };
      part(0, q, 'past', line ? ROAD + '70' : ROAD + 'b0'); const A = g.globalAlpha; if (line) g.globalAlpha = A * .45; part(q, 1, 'next', line ? '#ffffff30' : '#ffffff1f'); g.globalAlpha = A;
    } else { g.fillStyle = '#ffffff30'; g.fillRect(x, ty - 2.5 * u, w, 5 * u); g.fillStyle = ROAD; g.fillRect(x, ty - 2.5 * u, w * q, 5 * u); }
    if (dash) { g.strokeStyle = '#ffffff3a'; g.lineWidth = 1.2 * u; g.setLineDash([5 * u, 5 * u]); g.beginPath(); g.moveTo(x, y + z * .74); g.lineTo(x + w, y + z * .74); g.stroke(); g.setLineDash([]); }
    g.fillStyle = '#fff'; g.fillRect(x + w * q - 1.1 * u, y - 8 * u, 2.2 * u, z + 8 * u); g.beginPath(); g.arc(x + w * q, ty, 5 * u, 0, 7); g.fill();
  };
  const soft = on => { g.shadowColor = on ? '#000c' : '#0000'; g.shadowBlur = on ? 10 * u : 0; };

  if (layout === 'a') { // ---- Expedition: small technical text, thin panel, corner marks
    if (strip) { big(opt.title, m, top + 72 * v, 84 * v, inner, C); let y = top + 122 * v; if (t.land) { big(t.land, m, y, 46 * v, inner, ROAD); y += 36 * v; } if (t.when) small(t.when, m, y, 24 * v, C, { gap: .06, w: inner }); }
    if (drive > 0 && !strip) { g.globalAlpha = drive; const room = t.land ? inner - Math.min(inner * .42, bigW(t.land, 72 * v)) - 40 * v : inner; big(opt.title, m, top + 72 * v, 72 * v, room, C); if (t.when) small(t.when, m, top + 110 * v, 26 * v, dim, { gap: .06 });
      if (t.land) { small('Location', W - m, top, 25 * v, ROAD, { side: 1, gap: .2 }); big(t.land, W - m, top + 72 * v, 72 * v, inner * .42, C, 1); } }
    if (fade > 0 && !strip) { g.globalAlpha = fade; const room = t.land ? inner - Math.min(inner * .42, bigW(t.land, 72 * v)) - 40 * v : inner; big(opt.title, m, top + 72 * v, 72 * v, room, C); if (t.when) small(t.when, m, top + 110 * v, 26 * v, dim, { gap: .06 }); if (t.land) { small('Location', W - m, top, 25 * v, ROAD, { side: 1, gap: .2 }); big(t.land, W - m, top + 72 * v, 72 * v, inner * .42, C, 1); } }
    if (ka) { g.globalAlpha = ka; const y = top + (strip ? 186 : 160) * v, z = 102 * v, w = Math.min(inner - 150 * v, Math.max(bigW(k.name, 56 * v), sub ? wide(sub.toUpperCase(), 21 * v, .12, T2, 600) : 0)), all = z + w + 42 * v; g.fillStyle = '#14110bdc'; g.fillRect(m, y, all, z); g.globalAlpha = ka * .16; g.fillStyle = ROAD; g.fillRect(m, y, z, z); g.globalAlpha = ka; icon(g, k.kind, m + z / 2, y + z / 2, 23 * v, ROAD); ticks(m, y, all, z, ROAD + 'a0'); big(k.name, m + z + 20 * v, y + (sub ? 57 : 71) * v, 56 * v, w + 1, C); if (sub) small(sub, m + z + 20 * v, y + 85 * v, 21 * v, ROAD, { f: T2, wt: 600, gap: .12, w: w + 1 }); }
    const pad = 22 * u, gh = 54 * u, ph = pad + gh + (n ? 88 * v + pad * .5 : pad), y = base - ph, gx = m + pad, gw = inner - 2 * pad; g.globalAlpha = 1; g.fillStyle = '#12100bc8'; g.fillRect(m, y, inner, ph); ticks(m, y, inner, ph, ROAD + 'a0'); profile(gx, y + pad, gw, gh, { dash: true }); g.globalAlpha = ca;
    cells.forEach(([val, label, blue], i) => { const end = n > 1 && i === n - 1, x = end ? gx + gw : gx + gw * i / Math.max(n - (n > 2 ? .45 : 0), 1), w = gw / n - 10 * u, side = end ? 1 : 0; small(label, x, y + pad + gh + 30 * v, 20 * v, blue ? SAND : ROAD, { side, gap: .13, w }); big(val, x, y + pad + gh + 79 * v, 54 * v, w, C, side); });
  } else if (layout === 'b') { // ---- Clean: no boxes, distance leads
    soft(true);
    if (drive > 0) { g.globalAlpha = drive; big(opt.title, m, top + 44 * v, 92 * v, inner * .7, C); small([t.land, t.when].filter(Boolean).join('  ·  '), m, top + 88 * v, 27 * v, C, { gap: .08, w: inner }); }
    if (fade > 0) { g.globalAlpha = fade; big(opt.title, m, top + 44 * v, 92 * v, inner, C); small([t.land, t.when].filter(Boolean).join('  ·  '), m, top + 88 * v, 27 * v, C, { gap: .08, w: inner }); }
    if (ka) { g.globalAlpha = ka; const y = top + 176 * v; g.strokeStyle = ROAD; g.lineWidth = 3 * u; g.beginPath(); g.arc(m + 38 * v, y, 36 * v, 0, 7); g.stroke(); icon(g, k.kind, m + 38 * v, y, 18 * v, ROAD); big(k.name, m + 94 * v, y + (sub ? 8 : 21) * v, 60 * v, inner - 100 * v, C); if (sub) small(sub, m + 94 * v, y + 38 * v, 23 * v, ROAD, { f: T2, wt: 600, w: inner - 100 * v }); }
    g.globalAlpha = 1; const gh = 70 * u; soft(false); profile(m, base - gh, inner, gh, { line: true }); soft(true); g.globalAlpha = ca;
    const y = base - gh - 28 * u; let x = W - m; cells.slice(1).reverse().forEach(([val, label, blue]) => { const w = Math.max(bigW(val, 52 * v), wide(label.toUpperCase(), 21 * v, .1, T1, 500)); big(val, x, y, 52 * v, inner * .3, C, 1); small(label, x, y - 50 * v, 21 * v, blue ? SAND : dim, { side: 1, gap: .1 }); x -= w + 36 * v; });
    if (n) { big(cells[0][0], m, y, 118 * v, inner * .46, C); small(cells[0][1], m, y - 98 * v, 21 * v, dim, { gap: .1 }); } soft(false);
  } else { // ---- Bold: centred, large day, height across the full width
    const X = W / 2; soft(true);
    if (drive > 0) { g.globalAlpha = drive; big(opt.title, X, top + 136 * v, 150 * v, inner, C, 2); small([t.land, t.when].filter(Boolean).join('  ·  '), X, top + 188 * v, 27 * v, C, { side: 2, gap: .08, w: inner }); }
    if (fade > 0) { g.globalAlpha = fade; big(opt.title, X, top + 136 * v, 150 * v, inner, C, 2); small([t.land, t.when].filter(Boolean).join('  ·  '), X, top + 188 * v, 27 * v, C, { side: 2, gap: .08, w: inner }); }
    if (ka) { g.globalAlpha = ka; soft(false); const z = 96 * v, w = Math.min(inner - 130 * v, Math.max(bigW(k.name, 58 * v), sub ? wide(sub.toUpperCase(), 21 * v, .1, T2, 600) : 0)), all = z + w + 34 * v, x = X - all / 2, y = top + 276 * v; g.fillStyle = ROAD; g.beginPath(); g.roundRect(x, y, all, z, 10 * u); g.fill(); icon(g, k.kind, x + z / 2, y + z / 2, 24 * v, '#1a1408'); big(k.name, x + z + 4 * v, y + (sub ? 56 : 68) * v, 58 * v, w + 1, '#1a1408'); if (sub) small(sub, x + z + 4 * v, y + 82 * v, 21 * v, '#1a1408', { f: T2, wt: 600, gap: .1, w: w + 1 }); soft(true); }
    g.globalAlpha = 1; const gh = 104 * u; soft(false); profile(0, base - gh, W, gh, { line: true }); soft(true); g.globalAlpha = ca; const cw = inner / (n || 1), y = base - gh - 34 * u;
    cells.forEach(([val, label, blue], i) => { const x = m + cw * (i + .5); big(val, x, y, 84 * v, cw - 20 * u, C, 2); small(label, x, y - 76 * v, 22 * v, blue ? SAND : ROAD, { side: 2, gap: .12, w: cw - 20 * u }); if (i) { g.fillStyle = '#ffffff40'; g.fillRect(m + cw * i, y - 92 * v, 1.6 * u, 92 * v); } }); soft(false);
  }
  g.globalAlpha = 1; g.font = `400 ${live ? 9.5 : (strip ? 15 : 19) * u}px Saira,sans-serif`; g.textAlign = 'left'; g.fillStyle = '#ffffff80'; g.fillText(CREDIT, live ? 8 : 24 * u, H - (live ? 6 : 24 * u)); // bottom left corner of the frame
}
async function pick(W, H, fps) {
  if (!('VideoEncoder' in window)) return null;
  for (const [codec, mux] of [['avc1.640028', 'avc'], ['avc1.4d0028', 'avc'], ['avc1.42e028', 'avc'], ['vp09.00.40.08', 'vp9']]) { const c = { codec, width: W, height: H, bitrate: W * H > 1.2e6 ? 10e6 : 5e6, framerate: fps, ...(mux === 'avc' ? { avc: { format: 'avc' } } : {}) }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) return [c, mux]; } catch {} } return null;
}
const settled = (m, ms) => new Promise(ok => { let done = 0; const end = () => { if (!done) { done = 1; clearTimeout(t); m.off('idle', end); ok(); } }, t = setTimeout(end, ms); m.on('idle', end); m.triggerRepaint(); });
// Waits only for the map's own data, not for the next screen refresh.
const until = (m, ok, ms) => ok() ? null : new Promise(done => { const end = () => { m.off('data', look); m.off('error', look); clearTimeout(t); done(); }, look = () => queueMicrotask(() => { if (ok()) end(); }), t = setTimeout(end, ms); m.on('data', look); m.on('error', look); });
function prepare(m, q, z) { const pins = m._w; draw(m, q, null, z); m._next = { q, z, pins }; }
async function shoot(m, q, z, cam) { // one finished map picture
  if (m._next?.q !== q || m._next.z !== z) prepare(m, q, z); const { pins } = m._next; m._next = null; await until(m, () => m.isSourceLoaded('live'), 1500); m.jumpTo(cam);
  if (m._w !== pins) return settled(m, 3000); // a new badge appears: let the map place its label
  m.redraw(); if (!m.areTilesLoaded()) { await until(m, () => m.areTilesLoaded(), 5000); m.redraw(); }
}
const visible = () => document.hidden ? new Promise(ok => document.addEventListener('visibilitychange', function f() { if (!document.hidden) { document.removeEventListener('visibilitychange', f); ok(); } })) : null;
async function makeVideo() {
  if (!route || job) return; playing = false; show(false); const me = job = { stop: false }, quick = opt.quality === 'quick', [W, H] = SHAPES[opt.shape].slice(1).map(x => quick ? x * 2 / 3 : x), fps = opt.testFps || (quick ? 24 : 30), say = t => $('xmsg').textContent = t;
  $('export').hidden = false; $('share').hidden = true; $('xclose').textContent = 'Cancel'; $('xbar').hidden = false; $('xbar').value = 0; say('Loading the map…'); $('xclose').focus();
  const cv = mk('canvas'); cv.width = W; cv.height = H; $('view').replaceChildren(cv); const g = cv.getContext('2d', { alpha: false });
  let m2, enc, box, lock, url;
  try {
    const found = await pick(W, H, fps); if (!found) throw Error('This browser cannot make videos. Use Safari on iOS 16.4 or later, or Chrome.');
    const [conf, codec] = found; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    await Promise.all([`${fontOf()[1]} 80px "${fontOf()[0]}"`, ...smallFonts()].map(f => document.fonts.load(f))).catch(() => {}); forgetLayers();
    box = mk('div'); box.id = 'xmap'; const S = quick ? 5 / 3 : 2.5; box.style.width = W / S + 'px'; box.style.height = H / S + 'px'; document.body.append(box);
    m2 = newMap(box, { interactive: false, preserveDrawingBuffer: true, pixelRatio: S, maxCanvasSize: [4096, 4096] }); await ready(m2); setLook(m2); setTerrain(m2); fill(m2);
    const c = plan(m2, RUN(), H > W * 2.2 ? { top: 200, bottom: 160, left: 30, right: 30 } : H > W ? { top: 210, bottom: 270, left: 44, right: 44 } : { top: 90, bottom: 90, left: 40, right: 40 });
    loadAhead(c, 0, 10); draw(m2, 0, camera(c, 0, opt.cam, 0), 0); await settled(m2, 15000);
    let fail = null; const mux = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec, width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
    enc = new VideoEncoder({ output: (a, b) => mux.addVideoChunk(a, b), error: e => fail = e }); enc.configure(conf);
    const hold = fps, run = RUN() * fps, end = hold + run + (waitEnd() + RISE()) * fps, total = Math.round(end + fps * 3), t0 = performance.now(); let lastq = -1, lastz = -1, lastf = -1;
    const when = i => { const j = clamp(i, hold, end) - hold; return j < run ? [qAt(j / run), 0] : [1, (j - run) / fps]; }; // place on the route, seconds since arrival
    for (let i = 0; i < total; i++) {
      await visible(); if (me.stop) return; if (fail) throw fail;
      const [q, z] = when(i);
      if (q !== lastq || z !== lastz) { await shoot(m2, q, z, camera(c, q, opt.cam, z)); lastq = q; lastz = z; lastf = -1; }
      const f = smooth(end, end + fps * .7, i); if (f !== lastf) { g.drawImage(m2.getCanvas(), 0, 0, W, H); const [q2, z2] = when(i + 1); if (q2 !== q || z2 !== z) prepare(m2, q2, z2); overlay(g, W, H, q, f, false, z); lastf = f; }
      const vf = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close();
      while (enc.encodeQueueSize > 8 && !fail) await new Promise(r => setTimeout(r, 4));
      if (i % 5 === 0) { $('xbar').value = i / total; const left = (performance.now() - t0) / (i + 1) * (total - i); say(i < 30 ? 'Making the video…' : `Making the video. About ${left > 9e4 ? Math.round(left / 6e4) + ' min' : Math.max(1, Math.round(left / 1000)) + ' s'} left.`); }
    }
    await enc.flush(); mux.finalize(); me.took = (performance.now() - t0) / 1000; if (me.stop) return;
    const file = new File([mux.target.buffer], (opt.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'drive') + (SIDE ? '-sidebar' : '') + '.mp4', { type: 'video/mp4' }); url = URL.createObjectURL(file); me.url = url; me.file = file;
    const v = mk('video'); v.src = url; v.controls = v.loop = v.muted = v.playsInline = true; $('view').replaceChildren(v); v.play().catch(() => {});
    $('xbar').hidden = true; say(`Ready in ${Math.round(me.took)} s. ${(file.size / 1e6).toFixed(0)} MB.`); $('share').hidden = false; $('xclose').textContent = 'Close'; $('share').focus();
    $('share').onclick = async () => { try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e.name === 'AbortError') return; } const a = mk('a'); a.href = url; a.download = file.name; a.click(); };
  } catch (e) { if (!me.stop) { $('xbar').hidden = true; say('The video stopped. ' + e.message); $('xclose').textContent = 'Close'; } }
  finally { try { if (enc && enc.state !== 'closed') enc.close(); } catch {} m2?.remove(); box?.remove(); lock?.release?.().catch(() => {}); }
}
$('make').onclick = makeVideo;
$('xclose').onclick = () => { if (job) { job.stop = true; if (job.url) URL.revokeObjectURL(job.url); } job = null; $('view').replaceChildren(); $('export').hidden = true; $('make').focus(); };

// ---------- start ----------
options(); stylePanel(); makeRoute(); rebuild(); applyStyle(false);
(async () => {
const saved = (async () => { let ok = true; try { const old = await store('readonly', s => s.getAll()); drives = [...old, ...drives.filter(d => !old.some(o => o.id === d.id))]; } catch { ok = false; } if (drives.length) rebuild(); if (!ok) say(['Your saved drives did not open. Close the other tabs with this app, then reload this page.'], true); })();
  navigator.storage?.persist?.().catch(() => {});
  try { map = newMap('map', { pixelRatio: Math.min(2, devicePixelRatio || 1) }); } catch { return note('This browser cannot draw the map.'); }
  let warned = false; map.on('error', () => { if (!warned) { warned = true; note('Some map images did not load. Check your connection.'); } });
  map.on('click', tapTrail);
  map.on('dragstart', () => { if (playing) { playing = false; show(false); } });
  await ready(map); await Promise.race([document.fonts.load('600 26px Saira'), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
  mapOK = true; setLook(map); setTerrain(map); fill(map); frame(); show(false);
})();
window.odyssey = { view: t => { const q = qAt(t); return { q, dur: RUN(), pin: at(route.P, route.km * q), ...camera(cams, q, opt.cam) }; }, get route() { return route; }, get map() { return map; } };
}
