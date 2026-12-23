// GPX reading and drive figures. No page code here, so tests can run it alone.
(function (root) {
const R = 6371.0088, rad = Math.PI / 180;
function dist(a, b) { // km
  const s = Math.sin((b.lat - a.lat) * rad / 2), u = Math.sin((b.lon - a.lon) * rad / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * u * u)));
}
const MIN_STEP = 0.010;    // km. Smaller moves are GPS noise.
const MAX_KMH = 230;       // Faster than this is a GPS error.
const HALT_MS = 120000, HALT_KMH = 2;

function readGPX(text, fileName) {
  const parse = x => { const d = new DOMParser().parseFromString(x, 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
  text = text.replace(/^[^<]+/, ''); if (!text) throw Error('the file is empty');
  // Some apps write name prefixes that they never declare. The second try removes the prefixes.
  const doc = parse(text) || parse(text.replace(/<(\/?)[\w.-]+:([\w.-]+)/g, '<$1$2').replace(/\s(?!xmlns)[\w.-]+:[\w.-]+=("[^"]*"|'[^']*')/g, ''));
  if (!doc) throw Error('the file is damaged or is not a GPX file');
  if (/^kml$/i.test(doc.documentElement.localName)) return readKML(doc, fileName);
  if (!/^gpx$/i.test(doc.documentElement.localName)) throw Error('this is not a GPX or KML file');
  const all = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  const kid = (n, t) => { const c = [...n.children].find(c => c.localName === t); return c ? c.textContent.trim() : ''; };
  const pt = n => {
    const lat = parseFloat(n.getAttribute('lat')), lon = parseFloat(n.getAttribute('lon')), e = parseFloat(kid(n, 'ele')), t = Date.parse(kid(n, 'time'));
    return { lat, lon, ele: isFinite(e) ? e : null, t: isFinite(t) ? t : null };
  };
  const ok = p => isFinite(p.lat) && isFinite(p.lon) && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180;
  const base = fileName.replace(/\.(gpx|xml)$/i, '');
  const wpts = all(doc, 'wpt').map(n => ({ ...pt(n), name: kid(n, 'name'), sym: kid(n, 'sym') || kid(n, 'type'), desc: (kid(n, 'desc') || kid(n, 'cmt')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) })).filter(ok).map(({ lat, lon, name, sym, desc }) => ({ lat, lon, name, sym, desc }));
  const lines = all(doc, 'trk').map(n => ({ name: kid(n, 'name'), segs: all(n, 'trkseg').map(s => all(s, 'trkpt').map(pt).filter(ok)) }));
  if (!lines.some(l => l.segs.some(s => s.length > 1)))
    lines.push(...all(doc, 'rte').map(n => ({ name: kid(n, 'name'), segs: [all(n, 'rtept').map(pt).filter(ok)] })));
  const out = [];
  for (const l of lines) {
    const segs = l.segs.filter(s => s.length > 1);
    if (segs.length) out.push(build(l.name || base, segs));
  }
  if (!out.length) out.push(...pointsOnly(base, wpts));
  return { drives: out, wpts, name: base };
}

// A file with places but no track: join the places with straight lines, from the start to the end.
function pointsOnly(name, wpts) {
  if (wpts.length < 2) return [];
  const rest = wpts.slice(), take = (re, d) => { let i = rest.findIndex(w => re.test(w.name)); if (i < 0) i = d; return rest.splice(i, 1)[0]; };
  const first = take(/\bstart\b|\bbegin/i, 0), end = rest.some(w => /\b(end|finish)\b/i.test(w.name)) ? take(/\b(end|finish)\b/i, 0) : null, line = [first];
  while (rest.length) { const a = line[line.length - 1]; let k = 0; rest.forEach((w, i) => { if (dist(a, w) < dist(a, rest[k])) k = i; }); line.push(rest.splice(k, 1)[0]); }
  if (end) line.push(end);
  const d = build(name, [line.map(w => ({ lat: w.lat, lon: w.lon, ele: null, t: null }))]);
  return d.km > 0 ? [{ ...d, straight: true }] : [];
}

function readKML(doc, fileName) {
  const base = fileName.replace(/\.(kml|kmz)$/i, ''), all = (n, t) => [...n.getElementsByTagNameNS('*', t)], txt = (n, t) => all(n, t)[0]?.textContent.trim() || '';
  const pt = (s, t) => { const [lon, lat, e] = s.trim().split(/[,\s]+/).map(Number); return { lon, lat, ele: isFinite(e) && e !== 0 ? e : null, t: t ? Date.parse(t) || null : null }; }, ok = p => Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180;
  const out = [], wpts = [];
  for (const m of all(doc, 'Placemark')) {
    const name = txt(m, 'name'), segs = all(m, 'LineString').map(l => txt(l, 'coordinates').split(/\s+/).filter(Boolean).map(s => pt(s)).filter(ok));
    for (const k of all(m, 'Track')) { const w = all(k, 'when').map(x => x.textContent.trim()); segs.push(all(k, 'coord').map((c, i) => pt(c.textContent, w[i])).filter(ok)); }
    const good = segs.filter(s => s.length > 1); if (good.length) out.push(build(name || base, good));
    for (const p of all(m, 'Point')) { const q = pt(txt(p, 'coordinates')); if (ok(q)) wpts.push({ lat: q.lat, lon: q.lon, name, sym: '', desc: '' }); }
  }
  if (!out.length) out.push(...pointsOnly(base, wpts));
  return { drives: out, wpts, name: base };
}

// GPX and KML files inside a .zip or .kmz file
async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), out = []; let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error('the zip file is damaged');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/\.(gpx|kml)$/i.test(name) || /__MACOSX|\/\./.test(name)) continue;
    const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.slice(s, s + size);
    const text = how === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    out.push({ name: name.split('/').pop(), text });
  }
  return out;
}

function build(name, segs) {
  const every = segs.flat(), timed = every.filter(p => p.t != null).length > every.length * 0.9;
  const pts = []; let km = 0, moving = 0, stopped = 0; const halts = [];
  for (const seg of segs) {
    let last = null, bad = 0;
    for (const p of seg) {
      if (timed && p.t == null) continue;
      if (!last) { pts.push(last = { ...p, km, brk: pts.length > 0 }); continue; }
      const d = dist(last, p), dt = timed ? p.t - last.t : 0;
      if (timed && dt <= 0) continue;
      if (timed && d / (dt / 3.6e6) > MAX_KMH) { if (++bad < 5) continue; pts.push(last = { ...p, km, brk: true }); bad = 0; continue; }
      bad = 0;
      if (d < MIN_STEP && p !== seg[seg.length - 1]) continue;
      if (timed) {
        const slow = d / (dt / 3.6e6) < HALT_KMH;
        if (slow) {
          stopped += dt; const h = halts[halts.length - 1];
          if (h && last.t - h.end < 60000 && dist(h, last) < 0.1) h.end = p.t; else halts.push({ lat: last.lat, lon: last.lon, km, start: last.t, end: p.t });
        } else moving += dt;
      }
      km += d; pts.push(last = { ...p, km, brk: false });
    }
  }
  if (timed) speeds(pts);
  const hs = halts.filter(h => h.end - h.start >= HALT_MS);
  // Height: five-point mean, and a rise counts only after 5 m.
  let climb = 0, high = null, ref = null; const hasEle = pts.filter(p => p.ele != null).length > pts.length * 0.9;
  if (hasEle) for (let i = 0; i < pts.length; i++) {
    let s = 0, n = 0; for (let j = Math.max(0, i - 2); j <= Math.min(pts.length - 1, i + 2); j++) if (pts[j].ele != null) { s += pts[j].ele; n++; }
    if (!n) continue; const e = s / n; pts[i].e = e; high = high == null ? e : Math.max(high, e);
    if (ref == null || pts[i].brk) ref = e; else if (e - ref >= 5) { climb += e - ref; ref = e; } else if (e < ref) ref = e;
  }
  const top = timed ? pts.reduce((m, p) => Math.max(m, p.v || 0), 0) : null;
  return { name, timed, hasEle, start: timed ? pts[0].t : null, end: timed ? pts[pts.length - 1].t : null,
    pts: pts.map(p => ({ lat: p.lat, lon: p.lon, e: p.e ?? null, t: p.t, km: p.km, v: p.v ?? null, brk: p.brk })),
    halts: hs, km, moving, stopped, climb: hasEle ? climb : null, high, top };
}

function speeds(pts) { // speed across a window of 10 s or more, centred on the point
  let a = 0, b = 0;
  for (let i = 0; i < pts.length; i++) {
    a = i; b = i;
    while (pts[b].t - pts[a].t < 10000) {
      const canA = a > 0 && !pts[a].brk, canB = b < pts.length - 1 && !pts[b + 1].brk;
      if (!canA && !canB) break;
      if (canB) b++;
      if (canA) a--;
    }
    const dt = pts[b].t - pts[a].t; pts[i].v = dt > 0 ? (pts[b].km - pts[a].km) / (dt / 3.6e6) : 0;
  }
}

// Join the chosen drives into one line of at most `cap` points.
function join(drives, cap = 6000) {
  const total = drives.reduce((s, d) => s + d.km, 0), step = total / cap, P = []; let base = 0;
  for (const d of drives) {
    let last = -1e9;
    d.pts.forEach((p, i) => {
      const end = i === d.pts.length - 1 || (d.pts[i + 1] && d.pts[i + 1].brk);
      if (p.brk || i === 0 || end || p.km - last >= step) { last = p.km; P.push({ ...p, km: base + p.km, brk: P.length > 0 && (p.brk || i === 0) }); }
    });
    base += d.km;
  }
  return { P, km: total };
}
function locate(P, km) { // index of the last point at or before km
  let lo = 0, hi = P.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (P[m].km <= km) lo = m; else hi = m - 1; }
  return lo;
}
function at(P, km) {
  const i = locate(P, km), a = P[i], b = P[i + 1];
  if (!b || b.brk || b.km <= a.km) return { ...a, i };
  const f = Math.min(1, Math.max(0, (km - a.km) / (b.km - a.km))), m = (x, y) => x == null || y == null ? x : x + (y - x) * f;
  return { lat: m(a.lat, b.lat), lon: m(a.lon, b.lon), e: m(a.e, b.e), t: m(a.t, b.t), v: m(a.v, b.v), km, i };
}
root.Track = { readGPX, unzip, build, join, at, locate, dist };
})(typeof window === 'undefined' ? globalThis : window);
