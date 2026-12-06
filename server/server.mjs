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

async function live(q, res) {
  const make = (q.get('make') || '').slice(0, 40), model = (q.get('model') || '').slice(0, 60), year = (q.get('year') || '').replace(/\D/g, '').slice(0, 4);
  if (!make || !model || !year) return send(res, 400, JSON.stringify({ error: 'make, model, year required' }), { 'Content-Type': 'application/json' });
  const key = `${make}|${model}|${year}`;
  const hit = liveCache.get(key);
  if (hit && Date.now() - hit.t < 3600e3) return send(res, 200, JSON.stringify({ ...JSON.parse(hit.body), cached: true, age_s: Math.round((Date.now() - hit.t) / 1000) }), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' });
  const url = `https://api.nhtsa.gov/complaints/complaintsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${year}`;
  const t0 = Date.now();
  try {
    let r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'recall-radar/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { await new Promise((ok) => setTimeout(ok, 400)); r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'recall-radar/1.0' }, signal: AbortSignal.timeout(8000) }); }
    if (!r.ok) throw new Error('nhtsa ' + r.status);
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
    send(res, 200, JSON.stringify({ error: 'NHTSA did not answer', since: SINCE.toISOString().slice(0, 10) }), { 'Content-Type': 'application/json' });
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
  if (u.pathname === '/healthz') return send(res, 200, 'ok');
  let p;
  try { p = decodeURIComponent(u.pathname); } catch { return send(res, 400, 'bad path'); }
  if (p === '/video') p = '/video.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'no');
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return serveFile(req, res, file);
  if (p.startsWith('/data/') || p.startsWith('/assets/') || p.startsWith('/models/') || p.startsWith('/api/')) return send(res, 404, 'not found');
  serveFile(req, res, path.join(ROOT, 'index.html'));
}).listen(PORT, '0.0.0.0', () => console.log('recall-radar on', PORT, 'since', SINCE.toISOString().slice(0, 10)));
