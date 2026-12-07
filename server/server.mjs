// Recall Radar server: static files + a small live proxy to NHTSA's public complaints API. No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.env.DIST || new URL('../app/dist', import.meta.url).pathname);
const PORT = +(process.env.PORT || 8080);
const NUMBERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/numbers.json'), 'utf8'));
// complaints filed after the snapshot month count as "new"
const [sy, sm] = NUMBERS.data_as_of.split('-').map(Number);
const SINCE = new Date(Date.UTC(sm === 12 ? sy + 1 : sy, sm % 12, 1));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.mp4': 'video/mp4' };
const gzCache = new Map();
const VIN = /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/gi; // owners sometimes paste their VIN; never show it
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g; // or an email address
const liveCache = new Map();

function send(res, code, body, headers = {}) { res.writeHead(code, headers); res.end(body); }

// This month's top 100 for code and feed readers: /api/watch[?make=&model=&year=] and /feed.xml
const WATCH = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/watch.json'), 'utf8'));
const ZN = {"airbags": "Airbags", "belts_seats": "Seats & belts", "brakes": "Brakes", "steering": "Steering", "suspension": "Suspension", "wheels_tires": "Wheels & tires", "engine": "Engine", "powertrain": "Transmission & drive", "fuel_battery": "Fuel & battery", "electrical": "Electrical", "lights": "Lights", "visibility": "Windows, mirrors & wipers", "camera": "Rear camera", "driver_assist": "Driver assist & speed control", "body": "Body, doors & latches"}; // = app/src/data.ts ZONE_NAME
const ttl = (s) => String(s).toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase());
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
function watchApi(q, res) {
  const mk = (q.get('make') || '').toUpperCase().trim(), md = (q.get('model') || '').toUpperCase().trim(), yr = (q.get('year') || '').replace(/\D/g, '');
  const rows = WATCH.watch.filter((w) => (!mk || w.make === mk) && (!md || w.model === md) && (!yr || w.year === yr))
    .map((w) => ({ rank: w.rank, make: w.make, model: w.model, year: w.year, part: ZN[w.zone] || w.zone, score: w.p, complaints_3mo: w.n3, complaints_12mo: w.n12, last_recall: w.last_recall, why: (w.why || []).map((x) => ({ reason: x[1], pct: x[2] })), page: `https://hk-devwoc.fly.dev/#/car/${w.slug}/${w.year}/${w.zone}` }));
  send(res, 200, JSON.stringify({ as_of: WATCH.as_of, list: 'top 100 car-and-part pairs most likely to get an NHTSA recall within 12 months', score_note: 'score ranks pairs; it is not a probability. In the backtest, 22.2% of each top-100 list got a recall within a year.'.replace('22.2', NUMBERS.precision_pct.model), backtest_precision_pct: NUMBERS.precision_pct.model, count: rows.length, results: rows }, null, 1), { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
}
function feed(res, q) {
  const fm = (q.get('make') || '').toUpperCase().slice(0, 40), fmd = (q.get('model') || '').toUpperCase().slice(0, 60), fy = (q.get('year') || '').replace(/\D/g, '').slice(0, 4);
  const one = !!(fm && fmd && fy), name = one ? `${fy} ${ttl(fm)} ${ttl(fmd)}` : '';
  const rows = WATCH.watch.slice(0, 100).filter((w) => !one || (w.make === fm && w.model === fmd && String(w.year) === fy));
  const none = one && !rows.length ? `<item><title>${xml(name)}: not on the watch list (data as of ${xml(WATCH.as_of)})</title><link>https://hk-devwoc.fly.dev/</link><guid isPermaLink="false">${xml(WATCH.as_of + '-' + fm + '-' + fmd + '-' + fy + '-none')}</guid><description>No part of this car is on this month's top 100. A new item appears here when the list is refreshed.</description></item>` : '';
  const items = none + rows.map((w) => `<item><title>#${w.rank} ${xml(w.year + ' ' + ttl(w.make) + ' ' + ttl(w.model))}: ${xml(ZN[w.zone] || w.zone)}</title><link>https://hk-devwoc.fly.dev/#/car/${w.slug}/${w.year}/${w.zone}</link><guid isPermaLink="false">${xml(WATCH.as_of + '-' + w.slug + '-' + w.year + '-' + w.zone)}</guid><description>${xml(`Rank ${w.rank} of 100 this month. Complaints in the last 12 months: ${w.n12}. Main reasons: ${(w.why || []).map((x) => x[1] + ' ' + x[2] + '%').join(', ')}.`)}</description></item>`).join('');
  send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Recall Radar watch list${one ? ': ' + xml(name) : ''}</title><link>https://hk-devwoc.fly.dev/#/watch</link><description>Each month, the 100 US car-and-part pairs most likely to be recalled within a year, from NHTSA complaints. A lead, not a finding of a defect. Data as of ${xml(WATCH.as_of)}.</description>${items}</channel></rss>`, { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
}

function serveFile(req, res, file) {
  const ext = path.extname(file);
  const type = TYPES[ext] || 'application/octet-stream';
  const immutable = file.includes(path.sep + 'assets' + path.sep);
  const headers = { 'Content-Type': type, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' };
  const gz = /gzip/.test(req.headers['accept-encoding'] || '') && /\.(html|js|css|json|txt|svg)$/.test(file);
  if (gz) {
    let buf = gzCache.get(file);
    if (!buf) { buf = zlib.gzipSync(fs.readFileSync(file), { level: 9 }); if (gzCache.size < 3000) gzCache.set(file, buf); }
    return send(res, 200, req.method === 'HEAD' ? undefined : buf, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  }
  const st = fs.statSync(file);
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

let liveDown = { t: 0, status: null };
async function live(q, res) {
  const make = (q.get('make') || '').slice(0, 40), model = (q.get('model') || '').slice(0, 60), year = (q.get('year') || '').replace(/\D/g, '').slice(0, 4);
  if (!make || !model || !year) return send(res, 400, JSON.stringify({ error: 'make, model, year required' }), { 'Content-Type': 'application/json' });
  const key = `${make}|${model}|${year}`;
  const hit = liveCache.get(key);
  if (hit && Date.now() - hit.t < 3600e3) return send(res, 200, JSON.stringify({ ...JSON.parse(hit.body), cached: true, age_s: Math.round((Date.now() - hit.t) / 1000) }), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' });
  const url = `https://api.nhtsa.gov/complaints/complaintsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${year}`;
  const t0 = Date.now();
  try {
    if (Date.now() - (liveDown.t || 0) < 120e3) { const e = new Error('nhtsa down'); e.status = liveDown.status; throw e; }   // NHTSA failed for everyone in the last 2 min: answer at once
    let r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'recall-radar/1.0' }, signal: AbortSignal.timeout(4000) });
    if (!r.ok && r.status >= 500) { await new Promise((ok) => setTimeout(ok, 300)); r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'recall-radar/1.0' }, signal: AbortSignal.timeout(4000) }); }
    if (r.status >= 500) liveDown = { t: Date.now(), status: r.status };
    if (!r.ok) { const e = new Error('nhtsa ' + r.status); e.status = r.status; throw e; }
    const j = await r.json();
    const items = (j.results || []).map((x) => {
      const [mm, dd, yy] = String(x.dateComplaintFiled || '').split('/');
      return { odino: x.odiNumber, d: new Date(Date.UTC(+yy, +mm - 1, +dd)), components: x.components, crash: !!x.crash, fire: !!x.fire, injuries: x.numberOfInjuries || 0, summary: String(x.summary || '').replace(VIN, '[VIN]').replace(EMAIL, '[email]').slice(0, 420) };
    }).filter((x) => x.d >= SINCE).sort((a, b) => b.d - a.d)
      .map(({ d, ...x }) => ({ ...x, date: d.toISOString().slice(0, 10) }));
    const body = JSON.stringify({ since: SINCE.toISOString().slice(0, 10), count: items.length, items: items.slice(0, 10), api_total: (j.results || []).length, source: 'api.nhtsa.gov', ms: Date.now() - t0, cached: false });
    liveCache.set(key, { t: Date.now(), body });
    if (liveCache.size > 2000) liveCache.delete(liveCache.keys().next().value);
    send(res, 200, body, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' });
  } catch (e) {
    send(res, e?.status >= 500 ? e.status : 502, JSON.stringify({ error: 'NHTSA did not answer', status: e?.status || null, since: SINCE.toISOString().slice(0, 10) }), { 'Content-Type': 'application/json' });
  }
}

async function vins(q, res) {
  const list = (q.get('v') || '').toUpperCase().split(',').map((s) => s.trim()).filter((s) => /^[A-HJ-NPR-Z0-9]{17}$/.test(s)).slice(0, 50);
  if (!list.length) return send(res, 200, JSON.stringify({ results: [] }), { 'Content-Type': 'application/json' });
  try {
    const r = await fetch('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVINValuesBatch/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'recall-radar/1.0' }, body: 'format=json&data=' + encodeURIComponent(list.join(';')), signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    const by = new Map((j.Results || []).map((x) => [String(x.VIN || '').toUpperCase(), x]));
    send(res, 200, JSON.stringify({ results: list.map((v) => { const x = by.get(v) || {}; return { make: x.Make || '', model: x.Model || '', year: x.ModelYear || '' }; }), source: 'vpic.nhtsa.dot.gov' }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  } catch { send(res, 200, JSON.stringify({ error: 'vPIC did not answer', results: [] }), { 'Content-Type': 'application/json' }); }
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/live') return live(u.searchParams, res);
  if (u.pathname === '/api/vins') return vins(u.searchParams, res);
  if (u.pathname === '/api/watch') return watchApi(u.searchParams, res);
  if (u.pathname === '/feed.xml') return feed(res, u.searchParams);
  if (u.pathname === '/healthz') return send(res, 200, 'ok');
  let p;
  try { p = decodeURIComponent(u.pathname); } catch { return send(res, 400, 'bad path'); }
  if (p === '/video') p = '/video.html';
  if (p === '/numbers.json') p = '/data/numbers.json';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'no');
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return serveFile(req, res, file);
  if (p.startsWith('/data/') || p.startsWith('/assets/') || p.startsWith('/models/') || p.startsWith('/api/')) return send(res, 404, 'not found');
  if (p !== '/' && p !== '/index.html') return send(res, 404, '<!doctype html><meta charset="utf-8"><title>Not found</title><p style="font:16px system-ui;margin:40px">Nothing here. <a href="/">Recall Radar</a></p>', { 'Content-Type': 'text/html; charset=utf-8' });
  serveFile(req, res, path.join(ROOT, 'index.html'));
}).listen(PORT, '0.0.0.0', () => console.log('recall-radar on', PORT, 'since', SINCE.toISOString().slice(0, 10)));
