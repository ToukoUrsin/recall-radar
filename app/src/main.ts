import '@fontsource-variable/inter';
import './style.css';
import { ZONE_NAME, getJSON, getIndex, getNumbers, getWatch, getVehicle, monthLabel, monthOf, fmtDate, fmtN, title, campLabel, bodyFor, type Zone, type YearData, type Index } from './data';
import type { CarView as CarViewT, ZoneState } from './car3d';

const app = document.getElementById('app')!;
let view: { dispose?: () => void } = {};
let carMod: Promise<typeof import('./car3d')> | null = null;
const car3d = () => (carMod ??= import('./car3d'));
const h = (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? String(v[i] ?? '') : ''), '');
const redact = (s: string) => s.replace(/\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/gi, '[VIN]');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const pct = (x: number) => `${x.toFixed(1)}%`;
// NHTSA complaint text is often all caps: show it in sentence case
const calm = (s: string) => { const letters = s.replace(/[^A-Za-z]/g, ''); if (!letters || letters.replace(/[^A-Z]/g, '').length / letters.length < 0.7) return s; return s.toLowerCase().replace(/(^\s*|[.!?]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I').replace(/\b(abs|esc|nhtsa|ram|vin|ford|gm|dealer's)\b/gi, (w) => (w.length <= 5 ? w.toUpperCase() : w)); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const NONCAR = new Set('GRAND DESIGN|FOREST RIVER|HARLEY-DAVIDSON|CAN-AM|WINNEBAGO|FREIGHTLINER|KTM|NEWMAR|THOR MOTOR COACH|POLARIS|CHONGQING HUANSONG|KEYSTONE|TRIUMPH|SUZUKI|KAWASAKI|KENWORTH|VANGUARD|TIFFIN|DUCATI|ENTEGRA|JAYCO FIFTH WHEEL|JAYCO|JAYCO TRAVEL TRAILER|INDIAN|BATTLE MOTORS|YAMAHA|PETERBILT|MERCEDES ROYALE|CFMOTO|ALLIANCE RV|LIVEWIRE|SONDORS|DYNAMAX|HEARTLAND|MACK|VANDERHALL|IC BUS|VESPA|WHITE RIVER MARINE GROUP|HUSQVARNA|BRINKLEY RV|PEBBLE|ROYAL ENFIELD|FCCC|VANLEIGH|EAST TO WEST|NORTH CENTRAL EMERGENCY|DETROIT CHASSIS|ECLIPSE|KARAVAN|INTERNATIONAL|QUALITY VAN|BISON|ZERO|CHAMPION BUS|COACHMEN|DRAGSTER SUPPLY|ITASCA|WESTERN STAR'.split('|')); // motorcycles, RVs, trailers, buses and heavy trucks: kept, but listed apart
let vinNote: [string, string] | null = null; // set by the VIN lookup, shown once on the car page it opens

function shell(active: string, body: string) {
  app.innerHTML = h`
  <header class="top"><a class="brand" href="#/"><i></i>Recall Radar</a>
    <nav><a href="#/car" class="${active === 'car' ? 'on' : ''}">Check a car</a><a href="#/radar" class="${active === 'radar' ? 'on' : ''}">Watch list</a><a href="#/fleet" class="${active === 'fleet' ? 'on' : ''}">Fleet</a><a href="#/proof" class="${active === 'proof' ? 'on' : ''}">Does it work?</a></nav></header>
  <main>${body}</main>
  <footer class="foot"><div>Data: NHTSA Office of Defects Investigation public complaint and recall files. Recall Radar is not affiliated with NHTSA and is not safety advice: check <a href="https://www.nhtsa.gov/recalls" target="_blank" rel="noopener">nhtsa.gov/recalls</a> with your VIN.</div><div>Built by Touko Ursin with AI agents (Claude). <a href="https://github.com/ToukoUrsin/recall-radar" target="_blank" rel="noopener">Source</a></div></footer>`;
  window.scrollTo(0, 0);
}

// ---------- Home: the flagship replay (numbers.json flagship: 2018 Ford Explorer body trim) ----------
async function home() {
  const N = await getNumbers(); const v = await getVehicle(N.flagship.slug);
  const F = N.flagship, yd = v.years[F.year], z = yd.zones[F.zone];
  const ri = monthOf(F.recall_date), END = ri + 1, f0 = monthOf(F.first_heldout_flag_issued || F.first_flag_issued) - 1;
  const counts = new Array(END + 1).fill(0); z.c.forEach(([i, n]) => { if (i <= END) counts[i] = n; });
  const flags = new Set((z.f || []).filter((i) => i < ri));
  const ex = (z.ex || []).map((e) => ({ m: monthOf(e[1].slice(0, 4) + '-' + e[1].slice(4, 6)), d: e[1], t: e[2] })).filter((e) => e.m <= ri);
  const quotes = ex.length <= 7 ? ex : [0, 1, 2, 3, 4, 5, 6].map((k) => ex[Math.round((k * (ex.length - 1)) / 6)]);
  const P = N.precision_pct;
  // the story's flag: the first held-out test list (ranks: [issued, model rank, count rank, label, rows]) where it made the top 100
  const pre = (F.ranks || []).filter((x: any[]) => x[0] < F.recall_date), first = pre.find((x: any[]) => x[1] <= 100);
  const cfirst = pre.find((x: any[]) => x[2] <= 100), con = pre.filter((x: any[]) => x[2] <= 100).length;
  const INVKIND: Record<string, string> = { PE: 'a preliminary evaluation', EA: 'an engineering analysis', RQ: 'a recall query', DP: 'a defect petition review' };
  const S = { issued: first[0], mr: first[1], cr: first[2], on: pre.filter((x: any[]) => x[1] <= 100).length, n: pre.length, before: counts.slice(0, monthOf(first[0])).reduce((a: number, b: number) => a + b, 0), months: Math.floor((Date.parse(F.recall_date) - Date.parse(first[0])) / 864e5 / 30.44) };
  const INV: [string, string][] = F.investigations || [];
  const PRIOR = [...new Map(yd.recalls.filter((x) => x[2] === F.zone && x[1] < F.recall_date && x[0] !== F.campno).map((x) => [x[0], x])).values()];
  shell('home', h`
  <section class="hero">
    <div class="hero-copy">
      <div class="eyebrow">${fmtN(N.complaints_used)} owner complaints · ${fmtN(N.coverage.campaigns)} recalls checked</div>
      <h1>Owners report the defect. The recall comes later.</h1>
      <p class="lede">Recall Radar uses the complaints US drivers file with the federal safety regulator (NHTSA), together with each car's recall history, and flags, each month, the 100 car-and-part pairs most likely to be recalled within a year.</p>
      <div class="cta"><a class="btn primary" href="#/car">Check your car</a><a class="btn" href="#/radar">See this month's watch list</a></div>
    </div>
    <div class="stage">
      <div class="car3d" id="hero3d"></div>
      <div class="stage-note">Generic 3D SUV, not the real car</div>
      <div class="story">
        <div class="story-car">${F.year} ${esc(title(F.make))} ${esc(title(F.model))} · <b>${esc(F.part)}</b></div>
        <div class="story-month" id="sMonth">Jan 2019</div>
        <div class="story-line"><span id="sCount">0</span> owner complaints so far</div>
        <div class="chip" id="sChip">Not scored yet</div>
      </div>
      <div class="stamp" id="stamp"><b>Recalled ${fmtDate(F.recall_date)}</b><span>${fmtN(F.units_affected)} ${F.units} · NHTSA ${campLabel(F.campno)}</span></div>
    </div>
  </section>
  <section class="replay">
    <div class="replay-head"><div><h2>Watch it happen</h2><p class="muted">${esc(F.part)} complaints for the ${F.year} ${esc(title(F.make))} ${esc(title(F.model))}, month by month. Red is when it was on Recall Radar's monthly top 100. The model was trained on 2016–2021 only.</p></div><button class="btn small" id="again">Replay</button></div>
    <div class="tl" id="tl"></div>
    <div class="quote" id="quote" aria-live="polite"></div>
    <div class="facts">
      <div><b>#${S.mr}</b><span>on the ${monthLabel(monthOf(S.issued), true)} list, in the held-out test. Ranking by complaint count put it #${S.cr}${cfirst ? `; counting first reached its top 100 on the ${monthLabel(monthOf(cfirst[0]), true)} list (${con} of ${pre.length} lists)` : ''}.</span></div>
      <div><b>${S.on} of ${S.n}</b><span>held-out monthly lists it was on before the recall</span></div>
      <div><b>${S.months} months</b><span>from that list to the recall${INV.length && INV[0][1] < S.issued ? `. NHTSA had opened ${INVKIND[INV[0][0].slice(0, 2)] || 'an investigation'} (${INV[0][0].slice(0, 4)}-${INV[0][0].slice(4)}) on this part ${Math.round((Date.parse(S.issued) - Date.parse(INV[0][1])) / 864e5 / 7)} weeks before the list` : ''}</span></div>
    </div>
    <p class="muted fine facts-note">${F.recall_part ? `The model scores the whole part area (${esc(F.part.toLowerCase())}); the recall itself named the ${esc(F.recall_part)}, while the owner complaints shown here are about other trim pieces (roof-rail covers, windshield trim). ` : ''}${INV.length ? `NHTSA's own investigations of this part: ${INV.map(([a, d]) => `${a.slice(0, 4)}-${a.slice(4)} (opened ${fmtDate(d)})`).join(', ')}. ` : ''}${PRIOR.length ? `It had ${PRIOR.length === 1 ? 'one earlier recall' : PRIOR.length + ' earlier recalls'} on this part (${PRIOR.map((x) => `${campLabel(x[0])}, ${monthLabel(monthOf(x[1]), true)}`).join('; ')}), which the model counts as recall history. ` : ''}${N.before_investigation ? `Across the whole test, ${fmtN(N.before_investigation.hits_without_prior_investigation.model)} flags became recalls before NHTSA had opened any investigation of that part; ranking by complaint count found ${fmtN(N.before_investigation.hits_without_prior_investigation.count)}.` : ''}</p>
  </section>
  <section class="strip">
    <div class="strip-main"><div class="big">${pct(P.model)}</div><p>of the cars on each month's top-100 list got a recall on that part within a year, in a test on 2023–2025 the model never saw. Ranking by most complaints: <b>${pct(P.count)}</b>. The same model without the complaints: <b>${pct(P.no_complaints)}</b>.${N.before_investigation ? ` On parts NHTSA had not yet investigated: <b>${pct(N.before_investigation.precision_pct.model)}</b> against ${pct(N.before_investigation.precision_pct.count)} by complaint count.` : ''}</p></div>
    <div class="strip-side"><p>It is a lead, not a verdict: most flags do not become recalls, and most recalls never show up in complaints first. <a href="#/proof">How we tested it →</a></p></div>
  </section>`);
  // timeline
  const tl = document.getElementById('tl')!;
  const W = 1000, H = 150, n = END + 1, bw = W / n, max = Math.max(...counts);
  const y = (c: number) => H - 22 - (c / max) * (H - 40);
  tl.innerHTML = h`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="tl-svg" role="img" aria-label="Monthly complaints, Jan 2019 to the recall">
    <rect x="0" y="0" width="${36 * bw}" height="${H - 22}" class="band-train"/>
    ${[...flags].map((i) => `<rect x="${i * bw}" y="0" width="${bw + 0.5}" height="${H - 22}" class="band-flag" data-i="${i}"/>`).join('')}
    ${counts.map((c, i) => `<rect x="${i * bw + 1}" y="${y(c)}" width="${Math.max(1, bw - 2)}" height="${H - 22 - y(c)}" rx="2" class="bar${flags.has(i) ? ' fl' : ''}" data-i="${i}"/>`).join('')}
    <line x1="${ri * bw + bw / 2}" x2="${ri * bw + bw / 2}" y1="0" y2="${H - 22}" class="rline"/>
    <line x1="0" x2="0" y1="0" y2="${H - 22}" class="playhead" id="ph"/>
    ${[0, 1, 2, 3, 4, 5].map((k) => `<text x="${k * 12 * bw + 2}" y="${H - 6}" class="axis">${2019 + k}</text>`).join('')}
  </svg>
  <div class="tl-labels"><span class="lab-train" style="left:0;width:${(36 / n) * 100}%">Training years: the model learned from 2016–2021</span><span class="lab-flag" style="left:${(f0 / n) * 100}%;width:${((ri - f0) / n) * 100}%">On the watch list</span><span class="lab-rc" style="left:${(ri / n) * 100}%">Recall</span></div>
  <div class="tip" id="tip"></div>`;
  const bars = [...tl.querySelectorAll<SVGRectElement>('.bar')];
  const tip = document.getElementById('tip')!;
  tl.addEventListener('pointermove', (e) => {
    const r = tl.getBoundingClientRect(); const i = Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)));
    tip.style.display = 'block'; tip.style.left = `${((i + 0.5) / n) * 100}%`;
    tip.innerHTML = `<b>${monthLabel(i, true)}</b> · ${counts[i]} complaints${flags.has(i) ? ' · on the watch list' : ''}${i === ri ? ' · recalled' : ''}`;
  });
  tl.addEventListener('pointerleave', () => (tip.style.display = 'none'));

  let cv: CarViewT | null = null; let alive = true;
  car3d().then(async ({ CarView }) => {
    if (!alive) return;
    cv = new CarView(document.getElementById('hero3d')!, { autoRotate: true });
    await cv.setBody(F.body || 'truck');
  });
  const sMonth = document.getElementById('sMonth')!, sCount = document.getElementById('sCount')!, sChip = document.getElementById('sChip')!, stamp = document.getElementById('stamp')!, quote = document.getElementById('quote')!, ph = document.getElementById('ph')!;
  const r3max = Math.max(...counts.map((_, i) => counts[i] + (counts[i - 1] || 0) + (counts[i - 2] || 0)));
  let shownQ = -1;
  const setMonth = (m: number) => {
    let cum = 0; for (let i = 0; i <= m; i++) cum += counts[i];
    sMonth.textContent = monthLabel(m, true); sCount.textContent = fmtN(cum);
    bars.forEach((b, i) => b.classList.toggle('past', i <= m));
    ph.setAttribute('x1', String((m + 1) * bw)); ph.setAttribute('x2', String((m + 1) * bw));
    const fl = flags.has(m), rc = m >= ri;
    sChip.className = 'chip' + (fl ? ' hot' : rc ? ' done' : '');
    sChip.textContent = rc ? 'Recalled' : fl ? 'On the watch list' : m < 36 ? 'Training years' : m < 48 ? 'Gap year, not tested' : 'Not flagged';
    stamp.classList.toggle('show', rc);
    const lv = (counts[m] + (counts[m - 1] || 0) + (counts[m - 2] || 0)) / r3max;
    cv?.setZones({ [F.zone]: { level: Math.max(0.06, lv), flagged: fl, recalled: rc, label: fl ? `${F.part_short} · on the watch list` : rc ? `${F.part_short} · recalled` : undefined } });
    const q = quotes.filter((x) => x.m <= m).pop();
    if (q && quotes.indexOf(q) !== shownQ) {
      shownQ = quotes.indexOf(q);
      quote.innerHTML = `<div class="q-meta">Owner complaint · ${fmtDate(q.d)}</div><div class="q-text">“${esc(calm(q.t.length > 260 ? q.t.slice(0, 257).replace(/\s+\S*$/, '') + '…' : q.t))}”</div>`;
      quote.classList.remove('in'); void quote.offsetWidth; quote.classList.add('in');
    }
  };
  let t0 = 0, raf = 0;
  const DUR = 16000;
  const play = () => {
    cancelAnimationFrame(raf); shownQ = -1; t0 = performance.now();
    if (reduced) { setMonth(END); return; }
    const step = () => { const k = Math.min(1, (performance.now() - t0) / DUR); setMonth(Math.min(END, Math.floor(k * (END + 1)))); if (k < 1 && alive) raf = requestAnimationFrame(step); };
    step();
  };
  document.getElementById('again')!.onclick = play;
  // start when the 3D car is ready or after a short wait
  setTimeout(play, 700);
  view.dispose = () => { alive = false; cancelAnimationFrame(raf); cv?.dispose(); };
}

// ---------- Car page ----------
async function carPage(slug?: string, year?: string, zoneOpen?: string) {
  const [I, N] = await Promise.all([getIndex(), getNumbers()]);
  // NHTSA spells some makes two ways ("MERCEDES BENZ", "MERCEDES-BENZ"): show one make, merge the models by page
  const mkKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const merged = new Map<string, [string, Index['makes'][number][1]]>();
  for (const [mk, ms] of I.makes) { const k = mkKey(mk), e = merged.get(k); if (!e) merged.set(k, [mk, [...ms]]); else for (const m of ms) if (!e[1].some((x) => x[1] === m[1])) e[1].push(m); }
  const MAKES = [...merged.values()];
  const all = MAKES.flatMap(([mk, ms]) => ms.map(([md, sl, ys, tot]) => ({ mk, md, sl, ys, tot })));
  const cur = slug ? all.find((x) => x.sl === slug) : undefined;
  if (cur && (!year || !cur.ys.includes(year))) { const to = cur.ys.find((y) => +y <= 2025) || cur.ys[0]; if (year) sessionStorage.setItem('carNote', `We have no data for the ${year} ${title(cur.mk)} ${title(cur.md)} (we cover model years 2012 and newer with at least 5 complaints, plus every car on the watch list). Showing ${to}.`); location.replace(`#/car/${cur.sl}/${to}`); return; }
  const note = slug && !cur ? `We don't have a car called “${esc(slug)}”. Pick one below.` : sessionStorage.getItem('carNote') || '';
  sessionStorage.removeItem('carNote');
  const popular = [...all].sort((a, b) => b.tot - a.tot).slice(0, 12);
  const opt = (mk: string) => `<option value="${esc(mk)}" ${cur?.mk === mk ? 'selected' : ''}>${esc(title(mk))}</option>`;
  const topMakes = MAKES.slice(0, 10).map(([mk]) => mk);
  const azCars = MAKES.map(([mk]) => mk).filter((mk) => !topMakes.includes(mk) && !NONCAR.has(mk)).sort(), azOther = MAKES.map(([mk]) => mk).filter((mk) => NONCAR.has(mk)).sort();
  const mkOpts = `<optgroup label="Most complaints">${topMakes.map(opt).join('')}</optgroup><optgroup label="Other car makes A–Z">${azCars.map(opt).join('')}</optgroup><optgroup label="Motorcycles, RVs, buses &amp; trucks">${azOther.map(opt).join('')}</optgroup>`;
  const mdl = cur ? MAKES.find(([mk]) => mk === cur.mk)![1] : [];
  shell('car', h`
  <section class="page-head"><h1 class="h-page">Check a car</h1><p class="muted">Pick a make, model and year. You'll see every part owners complain about, whether Recall Radar flagged it, and what NHTSA recalled. Data through ${monthLabel(I.mcur, true)}.</p>
    <div class="picker">
      <label><span>Make</span><select id="pMake"><option value="">Choose…</option>${mkOpts}</select></label>
      <label><span>Model</span><select id="pModel" ${cur ? '' : 'disabled'}><option value="">Choose…</option>${mdl.map(([md, sl]) => `<option value="${sl}" ${sl === cur?.sl ? 'selected' : ''}>${esc(title(md))}</option>`).join('')}</select></label>
      <label><span>Year</span><select id="pYear" ${cur ? '' : 'disabled'}>${(cur?.ys || []).map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
    </div>
    <form class="vinrow" id="vinForm"><span class="muted">or paste a VIN</span><input id="vinIn" maxlength="40" spellcheck="false" autocomplete="off" placeholder="17 characters"><button class="btn ghost" type="submit">Look up</button><span class="muted fine" id="vinMsg"></span></form>
    ${note ? `<p class="carnote">${note}</p>` : ''}
    <p class="muted fine notlisted">Not listed? We include model years 2012 and newer with at least 5 complaints filed since 2019, plus every car on this month's watch list.</p>
    ${cur ? '' : `<div class="popular"><span class="muted">Most complained about:</span>${popular.map((p) => `<a class="pill" href="#/car/${p.sl}">${esc(title(p.mk))} ${esc(title(p.md))}</a>`).join('')}</div>`}
  </section>
  <section id="carBody"></section>`);
  const pMake = document.getElementById('pMake') as HTMLSelectElement, pModel = document.getElementById('pModel') as HTMLSelectElement, pYear = document.getElementById('pYear') as HTMLSelectElement;
  pMake.onchange = () => {
    if (!pMake.value) { location.hash = '#/car'; return; }
    document.getElementById('carBody')!.innerHTML = '';
    const ms = MAKES.find(([mk]) => mk === pMake.value)?.[1] || [];
    pModel.disabled = !ms.length; pModel.innerHTML = '<option value="">Choose…</option>' + ms.map(([md, sl]) => `<option value="${sl}">${esc(title(md))}</option>`).join('');
    pYear.disabled = true; pYear.innerHTML = ''; if (ms.length === 1) { pModel.value = ms[0][1]; pModel.onchange!(new Event('change')); }
  };
  pModel.onchange = () => { if (pModel.value) location.hash = `#/car/${pModel.value}`; };
  pYear.onchange = () => { location.hash = `#/car/${cur!.sl}/${pYear.value}`; };
  (document.getElementById('vinForm') as HTMLFormElement).onsubmit = async (e) => {
    e.preventDefault();
    const vin = (document.getElementById('vinIn') as HTMLInputElement).value.replace(/\s+/g, '').toUpperCase(), vm = document.getElementById('vinMsg')!;
    document.querySelectorAll('.carnote').forEach((x) => x.remove());
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) { vm.textContent = 'A VIN has 17 letters and digits (no I, O or Q).'; if (document.getElementById('carBody')!.querySelector('.car-grid')) { sessionStorage.setItem('carNote', vm.textContent || ''); location.hash = '#/car'; } return; }
    const vv = (c: string) => /\d/.test(c) ? +c : 'ABCDEFGH'.includes(c) ? 'ABCDEFGH'.indexOf(c) + 1 : 'JKLMN'.includes(c) ? 'JKLMN'.indexOf(c) + 1 : c === 'P' ? 7 : c === 'R' ? 9 : 'STUVWXYZ'.indexOf(c) + 2;
    const sum = [...vin].reduce((a, c, i) => a + vv(c) * [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2][i], 0) % 11, ckOk = (sum === 10 ? 'X' : String(sum)) === vin[8];
    vm.textContent = 'Asking NHTSA…';
    try {
      const d = (await fetch('/api/vins?v=' + vin).then((r) => r.json())).results?.[0];
      if (d?.make && d?.year && !d?.model) { vm.textContent = `NHTSA decodes only part of this VIN (a ${d.year} ${title(d.make)}, model unknown). Check the VIN, or pick the car below.`; if (document.getElementById('carBody')!.querySelector('.car-grid')) { sessionStorage.setItem('carNote', vm.textContent || ''); location.hash = '#/car'; } return; }
      if (!d?.make || !d?.year) { vm.textContent = 'NHTSA could not decode this VIN.'; if (document.getElementById('carBody')!.querySelector('.car-grid')) { sessionStorage.setItem('carNote', vm.textContent || ''); location.hash = '#/car'; } return; }
      const { list, key } = mergeMakes(I);
      const mk = list.find(([m]) => key(m) === key(d.make)); const md = mk?.[1].find(([m]) => key(m) === key(d.model || '')) || mk?.[1].find(([m]) => key(d.model || '').startsWith(key(m)) || key(m).startsWith(key(d.model || '')));
      if (!md) { vm.textContent = `${d.year} ${title(d.make)} ${title(d.model || '')}: not in our data.`; if (document.getElementById('carBody')!.querySelector('.car-grid')) { sessionStorage.setItem('carNote', vm.textContent || ''); location.hash = '#/car'; } return; }
      if (!md[2].includes(String(d.year))) { vm.textContent = `NHTSA decodes this VIN as a ${d.year} ${title(d.make)} ${title(d.model || md[0])}. We have no complaint data for that model year (we cover 2012+ with complaints on file).`; if (document.getElementById('carBody')!.querySelector('.car-grid')) { sessionStorage.setItem('carNote', vm.textContent || ''); location.hash = '#/car'; } return; }
      vinNote = [vin, `NHTSA decodes this VIN as a ${d.year} ${title(d.make)} ${title(d.model || md[0])}.${ckOk ? '' : ' Its check digit (9th character) does not match, so it may contain a typo.'}`];
      location.hash = `#/car/${md[1]}/${d.year}`;
    } catch { vm.textContent = 'VIN lookup did not answer; try again.'; }
  };
  if (vinNote) { (document.getElementById('vinIn') as HTMLInputElement).value = vinNote[0]; document.getElementById('vinMsg')!.textContent = vinNote[1]; vinNote = null; } else if (/decodes this VIN as/.test(document.getElementById('vinMsg')?.textContent || '')) { document.getElementById('vinMsg')!.textContent = ''; (document.getElementById('vinIn') as HTMLInputElement).value = ''; }
  if (!cur || !year) return;
  const v = await getVehicle(cur.sl); const yd = v.years[year];
  renderCar(document.getElementById('carBody')!, v.make, v.model, year, yd, I, N, zoneOpen);
}

function spark(z: Zone, I: Index, recalls: number[]) {
  const n = I.mcur + 1, W = 300, H = 44, a = new Array(n).fill(0); z.c.forEach(([i, c]) => (a[i] = c));
  const max = Math.max(5, ...a), bw = W / n, fl = new Set(z.f || []);
  return `<svg viewBox="0 0 ${W} ${H + 6}" preserveAspectRatio="none" class="spark" aria-hidden="true">
    ${a.map((c, i) => (c ? `<rect x="${i * bw}" y="${H - (c / max) * H}" width="${Math.max(0.8, bw - 0.6)}" height="${(c / max) * H}" class="${fl.has(i) ? 'sf' : 'sb'}"/>` : '')).join('')}
    ${[...fl].map((i) => `<rect x="${i * bw}" y="${H + 2}" width="${bw}" height="4" class="sfl"/>`).join('')}
    ${recalls.map((i) => `<rect x="${i * bw - 0.5}" y="0" width="1.6" height="${H + 6}" class="src"/>`).join('')}</svg>`;
}

function renderCar(el: HTMLElement, make: string, model: string, year: string, yd: YearData, I: Index, N: any, zoneOpen?: string) {
  const zs = Object.entries(yd.zones).sort((a, b) => b[1].n - a[1].n);
  const rcBy = new Map<string, typeof yd.recalls>(); yd.recalls.forEach((r) => { if (!rcBy.has(r[2])) rcBy.set(r[2], []); rcBy.get(r[2])!.push(r); });
  const now = zs.filter(([, z]) => z.f?.includes(I.mcur));
  const ever = zs.filter(([, z]) => z.f?.length);
  const name = `${year} ${title(make)} ${title(model)}`;
  const campMap = new Map<string, { id: string; d: string; zones: string[]; n: number; comp: string }>();
  yd.recalls.forEach((r) => { const c = campMap.get(r[0]) || { id: r[0], d: r[1], zones: [], n: r[5], comp: r[3] }; if (!c.zones.includes(r[2])) c.zones.push(r[2]); campMap.set(r[0], c); });
  const camps = [...campMap.values()].sort((a, b) => b.d.localeCompare(a.d));
  const cut = N.data_as_of.replace('-', '') + '99';
  const maxN = Math.max(1, ...zs.map(([, z]) => z.n));
  el.innerHTML = h`
  <div class="car-grid">
    <div class="car-left">
      <h2 class="car-name">${esc(name)}</h2>
      <div class="car-sum">${fmtN(yd.total)} complaints since 2015 · ${camps.length} recall${camps.length === 1 ? '' : 's'}</div>
      <div class="status ${now.length ? 'hot' : ''}">${now.length ? `<b>On the watch list now:</b> ${now.map(([k]) => ZONE_NAME[k] || k).join(', ')}` : ever.length ? `Not on this month's watch list. Flagged before: ${ever.map(([k]) => ZONE_NAME[k] || k).join(', ')}.` : 'Never on the watch list since scoring began in 2022.'}</div>
      ${(now.length || ever.length) && yd.recalls?.length ? `<p class="muted fine">A part can stay on the list after a recall: owners often keep filing complaints, and follow-up recalls of the same part are common (the model counts them as hits).</p>` : ''}
      <p class="fine"><a class="small-link" href="/feed.xml?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&year=${year}" target="_blank" rel="noopener">Follow this car (RSS)</a> <span class="muted">· updates when the monthly list is refreshed</span></p>
      <div class="car3d small" id="car3d"></div>
      <div class="legend"><span><i class="lg red"></i>On the watch list</span><span><i class="lg amber"></i>Many complaints</span><span><i class="lg grey"></i>Few complaints</span></div>
      <p class="muted fine car3d-note">${NONCAR.has(make.toUpperCase()) ? 'A generic car shape standing in for this vehicle, which is not a car.' : `A generic ${bodyFor(model) === 'suv' ? 'SUV' : bodyFor(model)} shape, not this exact car.`} Each dot is a part area; bigger means more complaints.</p>
      <div class="live" id="live"><div class="live-h"><span class="dot"></span>New complaints filed with NHTSA after the charts on this page</div><div class="muted">Checking NHTSA…</div></div>
    </div>
    <div class="car-right">
      <div class="zones">${zs.length ? zs.map(([k, z]) => {
        const rcs = rcBy.get(k) || []; const fl = z.f || [];
        const chips = [
          z.f?.includes(I.mcur) ? `<span class="chip hot">On the watch list now</span>` : fl.length ? `<span class="chip warm">Flagged ${monthLabel(fl[0] + 1)}${fl.length > 1 ? '–' + monthLabel(fl[fl.length - 1] + 1) : ''}</span>` : '',
          ...rcs.slice(0, 2).map((r) => `<span class="chip done">Recalled ${fmtDate(r[1])}</span>`),
          rcs.length > 2 ? `<span class="chip done">+${rcs.length - 2} more recalls</span>` : '',
        ].join('');
        return `<details class="zone" data-z="${k}" ${zoneOpen === k ? 'open' : ''}><summary>
          <div class="z-top"><span class="z-name">${ZONE_NAME[k] || k}</span><span class="z-n">${fmtN(z.n)}</span></div>
          ${spark(z, I, rcs.map((r) => monthOf(r[1])).filter((i) => i >= 0))}
          <div class="z-chips">${chips}</div></summary>
          <div class="z-body">
            ${rcs.map((r) => `<div class="rc"><div class="rc-h">NHTSA recall ${campLabel(r[0])} · ${fmtDate(r[1])} · ${fmtN(r[5])} vehicles</div><div>${esc(r[4] || r[3])}</div></div>`).join('')}
            ${(z.ex || []).filter((e) => String(e[1]) <= cut).slice(-4).reverse().map((e) => `<blockquote><div class="q-meta">${fmtDate(e[1])}${e[3] ? ' · crash' : ''}${e[4] ? ' · fire' : ''}${e[5] ? ` · ${e[5]} injured` : ''}</div>“${esc(redact(calm(e[2])))}”</blockquote>`).join('') || '<p class="muted">No excerpts kept for this part.</p>'}
            <a class="muted small-link" href="https://www.nhtsa.gov/vehicle/${year}/${encodeURIComponent(make)}/${encodeURIComponent(model)}" target="_blank" rel="noopener">All complaints on nhtsa.gov →</a>
          </div></details>`;
      }).join('') : '<p class="muted">No complaints since 2019 for this year.</p>'}</div>
      ${camps.length ? `<details class="allrc"><summary>All ${camps.length} NHTSA recall${camps.length === 1 ? '' : 's'} for this car</summary><ul>${camps.map((c) => `<li><b>${fmtDate(c.d)}</b> · ${campLabel(c.id)} · ${c.zones.map((z) => ZONE_NAME[z] || 'Other parts').join(', ')} · ${fmtN(c.n)} vehicles<div class="muted fine">${esc(title(c.comp))}</div></li>`).join('')}</ul></details>` : ''}
      <p class="muted fine">Bars: complaints per month since Jan 2019. Red bars and the red strip below: months Recall Radar had this part on its top-100 list (lists start Jan 2022; the backtest uses only the 2023–2025 lists, because 2022 labels overlap training). Dark lines: recalls.</p>
    </div>
  </div>`;
  let cv: CarViewT | null = null; let alive = true;
  const labelled = new Set((now.length ? now : zs).slice(0, 2).map(([k]) => k));
  const states = (): Record<string, ZoneState> => Object.fromEntries(zs.map(([k, z]) => [k, { level: z.n / maxN, flagged: !!z.f?.includes(I.mcur), recalled: (rcBy.get(k) || []).length > 0, label: labelled.has(k) ? ZONE_NAME[k] : undefined }]));
  car3d().then(async ({ CarView }) => { if (!alive) return; cv = new CarView(document.getElementById('car3d')!, { autoRotate: true, zoom: 1.3 }); await cv.setBody(bodyFor(model)); cv.setZones(states()); });
  el.querySelectorAll('details.zone').forEach((d) => d.addEventListener('toggle', () => { if ((d as HTMLDetailsElement).open) cv?.drop((d as HTMLElement).dataset.z!); }));
  const liveEl = document.getElementById('live');
  fetch(`/api/live?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&year=${year}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((L) => {
    if (L.error) throw new Error(L.status ? String(L.status) : 'no answer');
    if (L.error) throw new Error(L.error);
    const live = liveEl; if (!alive || !live || !live.isConnected) return;
    live.innerHTML = `<div class="live-h"><span class="dot"></span>Filed with NHTSA since ${fmtDate(L.since)}, after the charts on this page · live</div><div class="live-src">${L.cached ? `Checked api.nhtsa.gov ${Math.max(1, Math.round(L.age_s / 60))} min ago` : `Answered by api.nhtsa.gov in ${fmtN(L.ms)} ms`}</div>` + (L.count ? `<div class="muted">${L.count} new complaint${L.count === 1 ? '' : 's'} for this car.</div>` + L.items.slice(0, 4).map((x: any) => `<blockquote><div class="q-meta">${esc(x.date)} · ${esc(String(x.components || '').split(',').map((c: string) => title(c.trim())).join(', '))}</div>“${esc(redact(calm(x.summary)))}”</blockquote>`).join('') : L.api_total === 0 ? `<div class="muted">NHTSA's live API lists no complaints at all for this car right now, although its files hold ${fmtN(yd.total)}. It does this for some models, so we can't check for new ones today.</div>` : '<div class="muted">None yet. Checked against NHTSA at most an hour ago.</div>');
  }).catch((e) => { const live = liveEl; if (alive && live?.isConnected) live.innerHTML = `<div class="live-h"><span class="dot off"></span>Live check</div><div class="muted">NHTSA's live complaints API did not answer just now${/^\d+$/.test(String(e?.message)) ? ` (HTTP ${e.message})` : ''}. Try again later. Everything above comes from NHTSA's files and is unaffected.</div>`; });
  view.dispose = () => { alive = false; cv?.dispose(); };
}

// ---------- Watch list ----------
async function radar() {
  const [W, N] = await Promise.all([getWatch(), getNumbers()]);
  let showAll = true, hideRecalled = false, noInv = false;
  const nInv = W.watch.filter((r) => !r.inv?.length).length;
  shell('radar', h`<section class="page-head"><h1 class="h-page">This month's watch list</h1>
    <p class="muted">The 100 car-and-part pairs Recall Radar ranks highest for a recall in the next 12 months, using complaints filed through ${monthLabel(monthOf(W.as_of + '-01'), true)}. In the 2023–2025 backtest, ${pct(N.precision_pct.model)} of each month's top 100 got a recall on that part within a year. Treat it as a list of things to watch, not a verdict.</p>
    <div class="toggles"><label class="toggle"><input type="checkbox" id="noinv"> Only parts NHTSA has not opened an investigation on (${nInv} of ${W.watch.length})</label><label class="toggle"><input type="checkbox" id="nore"> Hide parts NHTSA already recalled on that car</label><label class="toggle"><input type="checkbox" id="all"> Only cars with 10+ complaints in the last 12 months</label></div>${N.before_investigation ? `<p class="muted fine">In the backtest, on parts NHTSA had not yet opened an investigation on, the list's hit rate was ${pct(N.before_investigation.precision_pct.model)} against ${pct(N.before_investigation.precision_pct.count)} for counting complaints.</p>` : ''}<p class="muted fine wcount" id="wcount"></p></section>
    <section class="watch" id="watch"></section>`);
  const draw = () => {
    const rows = W.watch.filter((r) => (showAll || r.n12 >= 10) && (!hideRecalled || !r.last_recall) && (!noInv || !r.inv?.length));
    const why = [!showAll && 'cars with at least 10 complaints in the last 12 months', hideRecalled && 'parts not yet recalled', noInv && 'parts NHTSA has not investigated'].filter(Boolean).join(', ');
    document.getElementById('wcount')!.textContent = rows.length < W.watch.length ? `Showing ${rows.length} of the top ${W.watch.length}: ${why}. Numbers are the rank among all ${W.watch.length}.` : `Showing all ${W.watch.length}.`;
    document.getElementById('watch')!.innerHTML = rows.map((r, i) => `<a class="wcard" href="#/car/${r.slug}/${r.year}/${r.zone}">
      <div class="w-rank">#${r.rank}</div><div class="w-main"><div class="w-car">${r.year} ${esc(title(r.make))} ${esc(title(r.model))}</div><div class="w-zone">${ZONE_NAME[r.zone] || r.zone}</div></div>
      <div class="w-stats"><span><b>${r.n3}</b> in 3 mo</span><span><b>${r.n12}</b> in 12 mo</span>${r.last_recall ? `<span class="chip done">Recalled ${fmtDate(r.last_recall)}</span>` : ''}${r.inv?.length ? `<span class="chip inv" title="${esc(r.inv.map((x) => x[0] + ' opened ' + x[1] + (x[2] ? ', open' : ', closed')).join('; '))}">NHTSA ${r.inv[0][2] ? 'investigating' : 'investigated'} · ${esc(r.inv[0][0])}</span>` : ''}</div>
      ${r.why?.length ? `<div class="w-why">Why: ${r.why.map(([, lab, s]: [string, string, number]) => `${lab} ${s}%`).join(' · ')}</div>` : ''}
      <div class="w-score" title="Model score"><i style="width:${Math.round(r.p * 100)}%"></i></div></a>`).join('') + `<p class="muted fine">Showing ${rows.length} of ${W.watch.length}. Bar: model score (higher = more likely). "Recalled": NHTSA already recalled this part on this car at some point; the model also counts complaints that keep coming after a recall. The same list as an <a href="/feed.xml">RSS feed</a> and as <a href="/api/watch">JSON</a> for your own tools (filter with ?make=&amp;model=&amp;year=).</p>`;
  };
  (document.getElementById('nore') as HTMLInputElement).onchange = (e) => { hideRecalled = (e.target as HTMLInputElement).checked; draw(); };
  (document.getElementById('all') as HTMLInputElement).onchange = (e) => { showAll = !(e.target as HTMLInputElement).checked; draw(); };
  (document.getElementById('noinv') as HTMLInputElement).onchange = (e) => { noInv = (e.target as HTMLInputElement).checked; draw(); };
  draw();
  document.getElementById('watch')!.addEventListener('click', () => sessionStorage.setItem('watchY', String(window.scrollY)));
  const y = sessionStorage.getItem('watchY'); if (y) { sessionStorage.removeItem('watchY'); requestAnimationFrame(() => window.scrollTo(0, +y)); }
}

// ---------- Proof ----------
async function proof() {
  const N = await getNumbers();
  const P = N.precision_pct, P50 = N.precision_at_50_pct, P25 = N.precision_at_25_pct, A = N.auc, C = N.coverage;
  const S = [['model', 'Recall Radar', '#D93F45'], ['count', 'Most complaints', '#2F6FEB'], ['no_complaints', 'Same model, no complaint data', '#C98A0B']] as const;
  const mp = N.monthly_precision_at_100_pct;
  shell('proof', h`<section class="page-head"><h1 class="h-page">Does it work?</h1>
    <p class="lede">We replayed 35 months (Jan 2023 – Nov 2025) the model never trained on. Each month it ranked every car-and-part pair using only complaints filed up to that month. Then we checked NHTSA's recall file: did that part on that car get recalled within the next 12 months?</p></section>
  <section class="prf">
    <div class="prf-bars">${S.concat([['surprise', 'Sudden jump in complaints', '#8A8F98'] as any]).map(([k, l, c]) => `<div class="pb"><div class="pb-l">${l}</div><div class="pb-t"><i style="width:${(P[k] / 30) * 100}%;background:${c}"></i></div><div class="pb-v">${pct(P[k])}</div></div>`).join('')}
      <p class="muted fine">Share of each month's top 100 that got a recall on that part area of that car within a year. The base rate for a random scored pair is ${pct(N.test_base_rate_pct)}. Recall Radar beats ranking by complaint count by ${N.precision_ci95_vs_count_pts[0]}–${N.precision_ci95_vs_count_pts[1]} points (95% bootstrap interval over months), and the same model without complaint data by ${N.precision_ci95_vs_nocomplaints_pts[0]}–${N.precision_ci95_vs_nocomplaints_pts[1]} points. On a stricter test that also requires the exact component (below), it is no better than complaint count.</p>
    </div>
    <div class="prf-chart"><h3>Month by month</h3><div class="legend">${S.map(([, l, c]) => `<span><i class="lg" style="background:${c}"></i>${l}</span>`).join('')}</div><div id="mchart" class="mchart"></div></div>
  </section>
  <section class="prf2">
    <table class="tbl"><thead><tr><th>Ranking</th><th>Top 25</th><th>Top 50</th><th>Top 100</th><th>AUC</th></tr></thead><tbody>
      ${S.concat([['surprise', 'Sudden jump in complaints', ''] as any]).map(([k, l]) => `<tr class="${k === 'model' ? 'b' : ''}"><td>${l}</td><td>${pct(P25[k])}</td><td>${pct(P50[k])}</td><td>${pct(P[k])}</td><td>${A[k].toFixed(3)}</td></tr>`).join('')}
    </tbody></table>
    <div class="cols">
      <div><h3>What it caught</h3><p>Of ${fmtN(C.campaigns)} vehicle recalls in the test window, ${fmtN(C.flagged_before)} had their car and part on a top-100 list before the recall date, a median of ${Math.round(C.median_lead_days)} days ahead. The other ${fmtN(C.campaigns - C.flagged_before)} gave no visible warning in complaints: many recalls come from factory tests and supplier reports, not drivers.</p>${N.never_recalled ? `<h3>New problems only</h3><p>Re-ranked among car-parts NHTSA had never recalled before, each month's top 100 got a first recall within a year ${pct(N.never_recalled.precision_pct.model)} of the time, against ${pct(N.never_recalled.precision_pct.count)} for complaint count (+${N.never_recalled.ci95_vs_count_pts[0]} to +${N.never_recalled.ci95_vs_count_pts[1]} points, 95% bootstrap) and ${pct(N.never_recalled.precision_pct.no_complaints)} for the same model without complaints. Here the complaints carry more of the result.</p>` : ''}${N.before_investigation ? `<h3>Before NHTSA looks</h3><p>NHTSA opens its own investigations (recall queries, preliminary evaluations, engineering analyses), listed in its public investigations file. Leaving out every car-part NHTSA had already opened an investigation on before the list date, each month's top 100 got a recall within a year ${pct(N.before_investigation.precision_pct.model)} of the time, against ${pct(N.before_investigation.precision_pct.count)} for complaint count (+${N.before_investigation.ci95_vs_count_pts[0]} to +${N.before_investigation.ci95_vs_count_pts[1]} points, 95% bootstrap) and ${pct(N.before_investigation.precision_pct.no_complaints)} for the model without complaints. On the normal lists, ${fmtN(N.before_investigation.hits_without_prior_investigation.model)} of the ${fmtN(N.n_test_months * 100)} flags became recalls with no NHTSA investigation of that part opened before the list; for complaint count it is ${fmtN(N.before_investigation.hits_without_prior_investigation.count)}.</p>` : ''}${N.strict_component ? `<h3>Stricter hit test</h3><p>A hit above means a recall in the same part area. Counting a hit only when the recall's component (to the second level of NHTSA's code, such as “Forward collision avoidance: warnings”) matches a component owners had already complained about on that car before the list: ${pct(N.strict_component.precision_pct.model)} for the model, ${pct(N.strict_component.precision_pct.count)} for complaint count (${N.strict_component.ci95_vs_count_pts[0] >= 0 ? '+' : ''}${N.strict_component.ci95_vs_count_pts[0]} to ${N.strict_component.ci95_vs_count_pts[1] >= 0 ? '+' : ''}${N.strict_component.ci95_vs_count_pts[1]} points) and ${pct(N.strict_component.precision_pct.no_complaints)} for the model without complaints. ${Math.round(N.strict_component.share_of_hits_kept_pct.model)}% of the model's hits pass this test. So on this stricter test the model is no better than counting complaints: most of its extra hits are recalls on the right part area of the right car, for a component owners had not yet named. It still beats the same model without complaints (${N.strict_component.ci95_vs_nocomplaints_pts[0]} to ${N.strict_component.ci95_vs_nocomplaints_pts[1]} points better), so the complaints carry real signal.</p>` : ''}</div>
      <div><h3>Limits</h3><ul><li>At the very top (25 per month) it is no better than complaint count (difference ${N.precision_at_25_ci95_vs_count_pts[0]} to +${N.precision_at_25_ci95_vs_count_pts[1]} points), and the same model without complaints does better there (${pct(N.precision_at_25_pct.no_complaints)} vs ${pct(N.precision_at_25_pct.model)}).</li>${N.drift_2025 ? `<li>It got weaker in 2025: monthly hit rates of ${N.drift_2025.model_min_pct}% to ${N.drift_2025.model_max_pct}% (mean ${N.drift_2025.model_mean_pct}%), and complaint count matched or beat it in ${N.drift_2025.count_ge_model} of ${N.drift_2025.months} lists. The model was trained on 2016–2021 and has not been retrained.</li>` : ''}${(N as any).hit_clustering ? `<li>Hits cluster: the ${fmtN((N as any).hit_clustering.hits)} hits come from ${(N as any).hit_clustering.campaigns} recall campaigns, because one campaign covers several model years and a flagged pair stays on the list month after month. One Tesla recall (${campLabel((N as any).hit_clustering.top_campaign)}: a factory reset muted the pedestrian warning sound; NHTSA codes it under forward collision avoidance) counts ${(N as any).hit_clustering.top_campaign_hits} times.${(N as any).hit_clustering.precision_without_top_campaign_pct ? ` Without it the model scores ${pct((N as any).hit_clustering.precision_without_top_campaign_pct.model)} vs ${pct((N as any).hit_clustering.precision_without_top_campaign_pct.count)} for complaint count.` : ''} The intervals resample months, not campaigns, so they are narrower than they should be.</li>` : ''}<li>Complaints are unverified reports. Matching them to parts uses NHTSA's own component codes, grouped into ${Object.keys(ZONE_NAME).length} areas.</li><li>A recall can cover a part on a car without anyone complaining; a flag is not a finding of a defect.</li><li>Labels follow NHTSA's own component codes. Tesla's Autosteer recall 23V-838 is coded Electrical, so it counts as an Electrical hit, not Driver assist; a recall coded to several part areas counts for each.</li><li>Brand, part, recall history and car age carry most of the model's weight: on average ${N.complaint_share_of_flags_pct ? Math.round(N.complaint_share_of_flags_pct) + '%' : 'a minority'} of what puts a pair on the list comes from complaint signals, and each watch-list card shows its reasons. The complaints are what lift it from ${pct(N.precision_pct.no_complaints)} to ${pct(N.precision_pct.model)}.</li><li>The test scored every model year; Check a car covers 2012 and newer.</li><li>US vehicles only.</li></ul></div>
      <div><h3>How it works</h3><p>A gradient-boosted model (LightGBM) trained on Jan 2016 – Nov 2021, scored on ${fmtN(N.n_test_rows)} test rows. Signals: recent and long-run complaint counts, crashes, fires and injuries, how concentrated the complaints are, the car's age and recall history, and complaints about the same part on sister years and the same brand. Features use only complaints filed up to each month; labels start the next day.</p>
      <p>Reproduce: <code>python3 analysis/export.py</code> in the <a href="https://github.com/ToukoUrsin/recall-radar" target="_blank" rel="noopener">repository</a>. It downloads NHTSA's public flat files and writes every number on this site to numbers.json.</p></div>
    </div>
  </section>
  <section class="hood">
    <h2>Every list, every month</h2>
    <p class="muted">These are the actual top-100 lists from the test. Red: NHTSA recalled that part on that car within 12 months of the list. White: it did not (yet). Drag through the months.</p>
    <div class="bt-ctl"><a class="btn small" href="#/lot">See all ${N.n_test_months} lists as a 3D car lot</a><button class="btn small" id="btPlay">Play</button><input type="range" id="btR" min="0" max="0" value="0"><div class="bt-h" id="btH"></div></div>
    <div class="bt-grid" id="btG"></div>
    <h3 class="fu-h">What the model leans on</h3>
    <p class="muted fine">Share of the model's total gain from each signal. Brand, part and recall history carry the most; complaint signals add the lift shown above.</p>
    <div class="fu" id="fu"></div>
  </section>`);
  hood(N);
  const el = document.getElementById('mchart')!, n = mp.model.length, Wd = 640, Hd = 240, pad = { l: 34, r: 10, t: 10, b: 24 };
  const x = (i: number) => pad.l + (i / (n - 1)) * (Wd - pad.l - pad.r), y = (v: number) => pad.t + (1 - v / 40) * (Hd - pad.t - pad.b);
  el.innerHTML = `<svg viewBox="0 0 ${Wd} ${Hd}" class="lc" role="img" aria-label="Monthly precision of the top 100, Jan 2023 to Nov 2025">
    ${[0, 10, 20, 30, 40].map((g) => `<line x1="${pad.l}" x2="${Wd - pad.r}" y1="${y(g)}" y2="${y(g)}" class="grid"/><text x="${pad.l - 6}" y="${y(g) + 4}" class="axis" text-anchor="end">${g}%</text>`).join('')}
    ${[0, 12, 24].map((i) => `<text x="${x(i)}" y="${Hd - 6}" class="axis">${2023 + i / 12}</text>`).join('')}
    ${S.map(([k, , c]) => `<polyline fill="none" stroke="${c}" stroke-width="${k === 'model' ? 2.5 : 2}" stroke-linejoin="round" points="${mp[k].map((v: number, i: number) => `${x(i)},${y(v)}`).join(' ')}"/>`).join('')}
    <line class="xh" id="xh" y1="${pad.t}" y2="${Hd - pad.b}" x1="-10" x2="-10"/></svg><div class="tip" id="mtip"></div>`;
  const tip = document.getElementById('mtip')!, xh = document.getElementById('xh')!;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect(); const fx = ((e.clientX - r.left) / r.width) * Wd; const i = Math.max(0, Math.min(n - 1, Math.round(((fx - pad.l) / (Wd - pad.l - pad.r)) * (n - 1))));
    xh.setAttribute('x1', String(x(i))); xh.setAttribute('x2', String(x(i)));
    tip.style.display = 'block'; tip.style.left = `${(x(i) / Wd) * 100}%`;
    tip.innerHTML = `<b>${monthLabel(48 + i, true)}</b>` + S.map(([k, l, c]) => `<div><i class="lg" style="background:${c}"></i>${l}: ${mp[k][i]}%</div>`).join('');
  });
  el.addEventListener('pointerleave', () => { tip.style.display = 'none'; xh.setAttribute('x1', '-10'); xh.setAttribute('x2', '-10'); });
}

async function hood(N: any) {
  const fu = document.getElementById('fu')!;
  const maxF = N.feature_use_pct[0][1];
  fu.innerHTML = N.feature_use_pct.map(([l, v]: [string, number]) => `<div class="fu-r"><span>${esc(l)}</span><i style="width:${(v / maxF) * 100}%"></i><b>${v.toFixed(1)}%</b></div>`).join('');
  const B = await getJSON<{ months: { issued: string; hits: number; top: [string, string, string, string, number, [string | null, string | null] | null, string | null][] }[] }>('/data/backtest.json');
  const r = document.getElementById('btR') as HTMLInputElement, g = document.getElementById('btG')!, hd = document.getElementById('btH')!, pl = document.getElementById('btPlay')!;
  if (!r) return;
  r.max = String(B.months.length - 1);
  const show = (i: number) => {
    const m = B.months[i]; const prev = monthOf(m.issued) - 1;
    hd.innerHTML = `<b>List of ${fmtDate(m.issued)}</b> <span class="muted">(complaints through ${monthLabel(prev, true)})</span> · <b class="red">${m.hits} of 100</b> recalled within a year`;
    g.innerHTML = m.top.map(([mk, md, yr, z, , hit, sl]) => `<a class="bt ${hit ? 'hit' : ''}" ${sl && +yr >= 2012 ? `href="#/car/${sl}/${yr}/${z}"` : ''} title="${esc(`${yr} ${title(mk)} ${title(md)} · ${ZONE_NAME[z] || z}${hit ? ` · recalled${hit[1] ? ' ' + fmtDate(hit[1]) : ''}${hit[0] ? ' (' + campLabel(hit[0]) + ')' : ''}` : ''}${+yr < 2012 ? ' · scored in the test; no car page before model year 2012' : ''}`)}"><span>'${yr.slice(2)} ${esc(title(md))}</span><em>${ZONE_NAME[z] || z}</em></a>`).join('');
  };
  r.oninput = () => show(+r.value);
  let timer = 0;
  pl.onclick = () => {
    if (timer) { clearInterval(timer); timer = 0; pl.textContent = 'Play'; return; }
    pl.textContent = 'Pause'; if (+r.value >= B.months.length - 1) r.value = '0';
    timer = window.setInterval(() => { const v = +r.value + 1; if (v >= B.months.length) { clearInterval(timer); timer = 0; pl.textContent = 'Play'; return; } r.value = String(v); show(v); }, 700);
  };
  view.dispose = () => clearInterval(timer);
  show(0);
}

// ---------- The backtest as a 3D car lot ----------
async function lotPage() {
  const [N, B] = await Promise.all([getNumbers(), getJSON<{ months: { issued: string; top: [string, string, string, string, number, [string, string] | null, string | null][] }[] }>('/data/backtest.json')]);
  const nM = B.months.length;
  const cars = B.months.flatMap((m, mi) => m.top.map(([mk, md, yr, z, , hit, sl], rank) => ({ m: mi, rank, mk, md, yr, z, hit, sl, body: bodyFor(md) })));
  const hitsBy = B.months.map((m) => m.top.filter((t) => t[5]).length);
  const mon = (i: number) => monthLabel(monthOf(B.months[i].issued), true);
  const name = (c: { yr: string; md: string; z: string }) => `'${c.yr.slice(2)} ${esc(title(c.md))} · ${ZONE_NAME[c.z] || c.z}`;
  shell('proof', h`<section class="page-head lot-head"><h1 class="h-page">${nM} lists, ${fmtN(cars.length)} cars</h1>
    <p class="lede">Each row is one month's top 100 from the backtest, ranked left to right, using only complaints filed before that month. Red: NHTSA recalled that part on that car within a year.</p></section>
  <section class="lot" id="lot">
    <div class="lot-hud tl"><div class="lot-k" id="lotK">List of</div><div class="lot-m" id="lotM">${mon(0)}</div><div class="lot-s" id="lotS"></div><div class="lot-tk" id="lotT"></div></div>
    <div class="lot-hud tr"><div class="lot-k">Recalled within a year</div><div class="lot-big" id="lotC">0</div><div class="lot-s" id="lotC2"></div></div>
    <div class="lot-hud bl"><span><i class="lg red"></i>Recalled within a year</span><span><i class="lg clay"></i>Not recalled within a year</span></div>
    <div class="lot-hud br"><span class="muted fine" id="lotHint"></span><button class="btn small" id="lotPlay">Replay</button></div>
    <div class="lot-tip" id="lotTip" hidden></div>
  </section>
  <p class="muted fine lot-foot">Same lists as the month-by-month view on <a href="#/proof">Does it work?</a> Ranking by complaint count instead would have got ${pct(N.precision_pct.count)} recalled.</p>`);
  const el = document.getElementById('lot')!, $ = (id: string) => document.getElementById(id)!;
  const { Lot } = await import('./lot');
  let lot: InstanceType<typeof Lot> | null = null;
  const hud = ({ row, done }: { row: number; done: boolean }) => {
    const upto = done ? nM - 1 : row;
    const caught = hitsBy.slice(0, upto + 1).reduce((a, b) => a + b, 0), total = (upto + 1) * 100;
    $('lotC').textContent = upto < 0 ? '0' : `${fmtN(caught)} of ${fmtN(total)}`;
    $('lotC2').textContent = upto < 0 ? '' : `${pct((caught / total) * 100)} of ${upto + 1} ${upto ? 'lists' : 'list'}`;
    if (done) {
      $('lotK').textContent = 'All lists, issued'; $('lotM').textContent = `${mon(0)} – ${mon(nM - 1)}`;
      $('lotS').innerHTML = `Ranking by complaint count instead: ${pct(N.precision_pct.count)}<div class="muted fine">Each list uses complaints through the month before it (Jan 2023 – Nov 2025)</div>`; $('lotT').innerHTML = '';
      $('lotHint').textContent = 'Drag to look around. Click a car to open it.';
    } else if (row >= 0) {
      $('lotK').textContent = 'List of'; $('lotM').textContent = mon(row);
      $('lotS').innerHTML = `<b class="red">${hitsBy[row]} of 100</b> recalled within a year<div class="muted fine">Ranked from complaints through ${monthLabel(monthOf(B.months[row].issued) - 1, true)}</div>`;
      $('lotT').innerHTML = cars.filter((c) => c.m === row && c.hit).slice(0, 3).map((c) => `<span>${name(c)}</span>`).join('');
      $('lotHint').textContent = '';
    }
  };
  lot = new Lot(el, cars, nM, hud);
  if (/hold/.test(location.search)) (window as any).__lot = lot; // film capture only: lets a capture step find a car on screen
  view.dispose = () => lot?.dispose();
  const tip = $('lotTip');
  lot.onPick = (c, x, y) => {
    if (!c) { tip.hidden = true; return; }
    tip.hidden = false; tip.style.transform = `translate(${Math.min(x + 14, el.clientWidth - 280)}px, ${y + 14}px)`;
    tip.innerHTML = `<b>${c.yr} ${esc(title(c.mk))} ${esc(title(c.md))}</b> · ${ZONE_NAME[c.z] || c.z}<br>#${c.rank + 1} on the ${mon(c.m)} list<br>${c.hit ? `<span class="red">${c.hit[1] ? `Recalled ${fmtDate(c.hit[1])}${c.hit[0] ? ' (' + campLabel(c.hit[0]) + ')' : ''}` : 'Recalled within a year (campaign not matched)'}</span>` : 'No recall on this part within a year'}${+c.yr < 2012 ? '<br><span class="muted">No car page before model year 2012</span>' : ''}`;
  };
  lot.onOpen = (c) => { if (c.sl && +c.yr >= 2012) location.hash = `#/car/${c.sl}/${c.yr}/${c.z}`; };
  $('lotPlay').onclick = () => lot?.play();
  hud({ row: -1, done: false });
  await lot.build();
  if (!lot.disposed) { if (/hold/.test(location.search)) lot.stage0(); else lot.play(); el.dataset.ready = '1'; }
}

// ---------- router ----------
// ---------- Fleet check: paste VINs or "year make model" lines ----------
function mergeMakes(I: Index) {
  const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = new Map<string, [string, Index['makes'][number][1]]>();
  for (const [mk, ms] of I.makes) { const k = key(mk), e = m.get(k); if (!e) m.set(k, [mk, [...ms]]); else for (const x of ms) if (!e[1].some((y) => y[1] === x[1])) e[1].push(x); }
  return { list: [...m.values()], key };
}
type FleetRow = { input: string; vin?: string; car?: { mk: string; md: string; sl: string; yr: string }; note?: string; flags?: { z: string; rank: number }[]; recalls?: number; complaints?: number };
async function fleetPage() {
  const [I, W] = await Promise.all([getIndex(), getWatch()]);
  const { list, key } = mergeMakes(I);
  const seen = new Set<string>(), sample: string[] = [];
  // a typical mixed fleet, plus three cars from this month's watch list (distinct makes, 10+ complaints in 12 months)
  sample.push('2022 Ford Transit', '2021 Ford F-150', '2021 Chevrolet Silverado 1500', '2019 Toyota Camry', '2020 Ford Explorer', '2020 Nissan Rogue', '2017 Honda CR-V');
  for (const r of W.watch) { if (seen.has(r.make) || r.n12 < 10 || +r.year > 2026) continue; seen.add(r.make); sample.splice(1 + seen.size * 2, 0, `${r.year} ${title(r.make)} ${title(r.model)}`); if (seen.size >= 3) break; }
  shell('fleet', h`<section class="page-head"><h1 class="h-page">Check a fleet</h1>
    <p class="muted">Paste up to 50 vehicles, one per line: a 17-character VIN or "year make model". VINs are decoded by NHTSA's public vPIC service and not stored. You get each car's parts on this month's watch list and its recall record.</p>
    <textarea id="fleetIn" rows="8" spellcheck="false" placeholder="1FTFW1E50MFA00000\n2021 Tesla Model Y\nHonda Accord 2019"></textarea>
    <div class="fleet-actions"><button class="btn primary" id="fleetGo">Check</button><button class="btn ghost" id="fleetSample">Try a sample fleet</button><span class="muted fine" id="fleetMsg"></span></div></section>
    <section id="fleetOut"></section>`);
  const ta = document.getElementById('fleetIn') as HTMLTextAreaElement, out = document.getElementById('fleetOut')!, msg = document.getElementById('fleetMsg')!;
  const go = document.getElementById('fleetGo') as HTMLButtonElement; let busy = false;
  const MK_ALIAS: Record<string, string> = { CHEVY: 'CHEVROLET', VW: 'VOLKSWAGEN', MERCEDES: 'MERCEDES-BENZ', BENZ: 'MERCEDES-BENZ' };
  const MD_ALIAS: Record<string, string> = { BOLT: 'BOLT EV' };
  const findCar = (yr: string, mkTxt0: string, mdTxt0: string) => {
    const mkTxt = MK_ALIAS[key(mkTxt0)] || mkTxt0, mdTxt = MD_ALIAS[key(mdTxt0)] || mdTxt0;
    const mk = list.find(([m]) => key(m) === key(mkTxt)); if (!mk) return undefined;
    const md = mk[1].find(([m]) => key(m) === key(mdTxt)) || mk[1].find(([m]) => key(mdTxt).startsWith(key(m)) || key(m).startsWith(key(mdTxt)));
    return md ? { mk: mk[0], md: md[0], sl: md[1], yr, has: md[2].includes(yr) } : undefined;
  };
  const parseLine = (s0: string) => {
    const y2 = s0.match(/^(.+?)\s+((?:19|20)\d\d)$/); const s = y2 ? `${y2[2]} ${y2[1]}` : s0;   // also "make model year"
    const m = s.match(/^((?:19|20)\d\d)\s+(.+)$/); if (!m) return undefined;
    let rest = m[2].trim(); const a0 = rest.split(/\s+/)[0]; if (MK_ALIAS[key(a0)]) rest = MK_ALIAS[key(a0)] + rest.slice(a0.length); const up = key(rest);
    const mk = [...list].sort((a, b) => b[0].length - a[0].length).find(([x]) => up.startsWith(key(x))); if (!mk) return undefined;
    let i = 0, acc = ''; while (i < rest.length && key(acc) !== key(mk[0])) acc += rest[i++];
    return findCar(m[1], mk[0], rest.slice(i).trim());
  };
  const run = async () => {
    const raw = ta.value.split(/\n/).map((s) => s.trim()).filter(Boolean), all = raw.filter((s, i) => !/^[A-HJ-NPR-Z0-9]{17}$/i.test(s) || raw.findIndex((t) => t.toUpperCase() === s.toUpperCase()) === i), dups = raw.length - all.length, lines = all.slice(0, 50);
    if (busy) return; busy = true; go.disabled = true;
    try { sessionStorage.setItem('fleetIn', ta.value); } catch {}
    if (!lines.length) { msg.textContent = 'Paste at least one VIN or "year make model" line.'; busy = false; go.disabled = false; return; }
    msg.textContent = 'Checking…';
    const rows: FleetRow[] = lines.map((input) => ({ input }));
    const vins = rows.filter((r) => /^[A-HJ-NPR-Z0-9]{17}$/i.test(r.input));
    if (vins.length) {
      try {
        const j = await fetch('/api/vins?v=' + vins.map((r) => r.input.toUpperCase()).join(',')).then((r) => r.json());
        vins.forEach((r, i) => { const d = j.results?.[i]; r.vin = r.input.toUpperCase(); if (!d || !d.make || !d.year) { r.note = 'NHTSA could not decode this VIN'; return; } if (!d.model) { r.note = `NHTSA decodes only part of this VIN (${d.year} ${title(d.make)}, model unknown)`; return; } const c = findCar(d.year, d.make, d.model); if (c) r.car = c as any; else r.note = `${d.year} ${title(d.make)} ${title(d.model || '')}: not in our data`; });
      } catch { vins.forEach((r) => (r.note = 'VIN decoding did not answer; try again')); }
    }
    for (const r of rows) if (!r.vin && !r.note) { const c = parseLine(r.input); if (c) r.car = c as any; else r.note = 'Not recognised: use a VIN or "year make model"'; }
    await Promise.all(rows.map(async (r) => {
      if (!r.car) return;
      const v = await getVehicle(r.car.sl); const yd = v.years[r.car.yr];
      if (!yd) { r.note = `No data for the ${r.car.yr} model year`; r.car = undefined; return; }
      r.flags = Object.entries(yd.zones).filter(([, z]) => z.rank && z.rank <= 100).map(([z, x]) => ({ z, rank: x.rank! })).sort((a, b) => a.rank - b.rank);
      r.recalls = new Set(yd.recalls.map((x) => x[0])).size; r.complaints = yd.total;
    }));
    const flagged = rows.filter((r) => r.flags?.length).length, ok = rows.filter((r) => r.car).length;
    msg.textContent = [all.length > 50 ? `Checked the first 50 of ${all.length} lines.` : '', dups ? `Skipped ${dups} duplicate VIN${dups > 1 ? 's' : ''}.` : '', lines.some((s, i) => !/^[A-HJ-NPR-Z0-9]{17}$/i.test(s) && lines.findIndex((t) => t.toUpperCase() === s.toUpperCase()) !== i) ? 'Repeated model lines count as separate vehicles.' : ''].filter(Boolean).join(' ');
    busy = false; go.disabled = false;
    out.innerHTML = `<p class="fleet-sum"><b>${flagged} of ${ok}</b> vehicles have a part on this month's watch list${ok < rows.length ? ` · ${rows.length - ok} not matched` : ''}.</p>
      <div class="fleet-wrap"><table class="fleet"><thead><tr><th>Vehicle</th><th>On the watch list now</th><th>NHTSA recalls</th><th>Complaints</th></tr></thead><tbody>${rows.map((r) => r.car ? `<tr class="${r.flags?.length ? 'hot' : ''}"><td><a href="#/car/${r.car.sl}/${r.car.yr}">${r.car.yr} ${esc(title(r.car.mk))} ${esc(title(r.car.md))}</a>${r.vin ? `<div class="muted fine mono">${esc(r.vin)}</div>` : ''}</td><td>${r.flags!.length ? r.flags!.map((f) => `<span class="chip hot">${ZONE_NAME[f.z] || f.z} #${f.rank}</span>`).join(' ') : '<span class="muted">No</span>'}</td><td>${r.recalls}</td><td>${fmtN(r.complaints!)}</td></tr>` : `<tr class="miss"><td>${esc(r.input.slice(0, 40))}</td><td colspan="3" class="muted">${esc(r.note || '')}</td></tr>`).join('')}</tbody></table></div>
      <p><button class="btn ghost" id="fleetCsv">Download CSV</button></p>
      <p class="muted fine">"#12" is the part's rank on this month's top 100. Recalls are every NHTSA campaign for that model year; check open recalls for one vehicle with its VIN at nhtsa.gov/recalls.</p>`;
    document.getElementById('fleetCsv')!.onclick = () => {
      const q = (s: string) => '"' + s.replace(/"/g, '""') + '"';
      const csv = ['input,vehicle,watch_list_parts,recalls,complaints', ...rows.map((r) => [q(r.vin || r.input), q(r.car ? `${r.car.yr} ${title(r.car.mk)} ${title(r.car.md)}` : r.note || ''), q((r.flags || []).map((f) => `${ZONE_NAME[f.z] || f.z} #${f.rank}`).join('; ')), r.recalls ?? '', r.complaints ?? ''].join(','))].join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'fleet-check.csv'; a.click();
    };
  };
  go.onclick = run;
  document.getElementById('fleetSample')!.onclick = () => { ta.value = sample.join('\n'); run(); };
  try { const saved = sessionStorage.getItem('fleetIn'); if (saved) { ta.value = saved; run(); } } catch {}
}

async function route() {
  view.dispose?.(); view = {};
  const [, page, a, b, c] = (location.hash || '#/').split('/');
  try {
    if (page === 'car') await carPage(a, b, c);
    else if (page === 'radar') await radar();
    else if (page === 'proof') await proof();
    else if (page === 'lot') await lotPage();
    else if (page === 'fleet') await fleetPage();
    else if (page === 'check') await carPage();
    else if (page === 'watch') await radar();
    else await home();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="err">Something did not load. <a href="#/">Back to start</a></div>`;
  }
}
window.addEventListener('hashchange', route);
route();
