"""Recall Radar backtest.
For every (make, model, model year, zone) cell, count NHTSA owner complaints per month (by date NHTSA received them).
Detector "radar": Poisson surprise of the cell's last-3-month count, given how many complaints the same car got about
its OTHER zones and how common this zone is across all cars in that window.  Detector "count": raw last-3-month count.
Both get the same alert budget (alerts per month), fixed on 2021-07..2022-12 and then tested on recalls filed 2023-2025.
Labels are NHTSA's own recall campaigns (Part 573 report received date, component).
"""
import json, sys, math, random
import numpy as np, pandas as pd
from scipy.stats import poisson
sys.path.insert(0, 'analysis')
from load import complaints, recalls
from zones import zone, ZONE_NAME

M0 = 2015
def midx(s):  # 'YYYYMMDD' -> month index
    y = s.str[:4].astype(int); m = s.str[4:6].astype(int)
    return (y - M0) * 12 + (m - 1)
def mdate(i):  # month index -> first day of NEXT month (alert can only be raised after the month closes)
    y = M0 + (i + 1) // 12; m = (i + 1) % 12 + 1
    return pd.Timestamp(year=int(y), month=int(m), day=1)

c = complaints()
c = c[(c.PROD_TYPE == 'V') & c.LDATE.str.match(r'^20\d{6}$', na=False)].copy()
c['zone'] = c.COMPDESC.map(zone)
c = c[c.zone.notna()]
c['make'] = c.MAKETXT.str.upper().str.strip(); c['model'] = c.MODELTXT.str.upper().str.strip(); c['year'] = c.YEARTXT.str.strip()
c = c[c.year.str.match(r'^(19|20)\d\d$', na=False)]
c = c[c.make.notna() & c.model.notna()]
c['mmy'] = c.make + '|' + c.model + '|' + c.year
c['m'] = midx(c.LDATE)
c = c[c.m >= 0]
c = c.drop_duplicates(['ODINO', 'zone'])
NM = int(c.m.max()) + 1
last_month = int(c.m.max())

cells = c.groupby(['mmy', 'zone']).size().index
cell_id = {k: i for i, k in enumerate(cells)}
c['cell'] = [cell_id[(a, b)] for a, b in zip(c.mmy, c.zone)]
C = len(cells)
cnt = np.zeros((C, NM), dtype=np.int32)
np.add.at(cnt, (c.cell.values, c.m.values), 1)
roll = cnt.copy(); roll[:, 1:] += cnt[:, :-1]; roll[:, 2:] += cnt[:, :-2]
mmys = sorted(set(a for a, _ in cells)); mmy_id = {k: i for i, k in enumerate(mmys)}
cell_mmy = np.array([mmy_id[a] for a, _ in cells])
zones = sorted(set(b for _, b in cells)); zone_id = {k: i for i, k in enumerate(zones)}
cell_zone = np.array([zone_id[b] for _, b in cells])
N = np.zeros((len(mmys), NM), dtype=np.int64); np.add.at(N, cell_mmy, roll)
Z = np.zeros((len(zones), NM), dtype=np.float64); np.add.at(Z, cell_zone, roll)
p = Z / np.maximum(Z.sum(0, keepdims=True), 1)
pc = np.clip(p[cell_zone], 1e-4, 0.9)
other = N[cell_mmy] - roll
lam = np.maximum(other * pc / (1 - pc), 0.3)
with np.errstate(divide='ignore'):
    score = np.where(roll >= 3, -np.log10(np.maximum(poisson.sf(roll - 1, lam), 1e-300)), 0.0)

def alerts(mat, th, cooldown=12, lo=72, hi=None):
    """first crossing per cell, re-armed after cooldown months. Returns array of (cell, month)."""
    hi = hi if hi is not None else NM
    out = []
    above = mat >= th
    for ci in np.where(above[:, lo:hi].any(1))[0]:
        last = -999
        for mi in np.where(above[ci, lo:hi])[0] + lo:
            if mi - last >= cooldown:
                out.append((ci, mi)); last = mi
    return out

r = recalls()
r = r[(r.RCLTYPECD == 'V') & r.RCDATE.str.match(r'^20\d{6}$', na=False)].copy()
r['zone'] = r.COMPNAME.map(zone)
r['mmy'] = r.MAKETXT.str.upper().str.strip() + '|' + r.MODELTXT.str.upper().str.strip() + '|' + r.YEARTXT.str.strip()
r['rc'] = pd.to_datetime(r.RCDATE, format='%Y%m%d')
r['cell'] = [cell_id.get((a, b), -1) for a, b in zip(r.mmy, r.zone)]
camps = {}
for cn, g in r.groupby('CAMPNO'):
    camps[cn] = dict(rc=g.rc.iloc[0], cells=set(x for x in g.cell if x >= 0), zones=set(z for z in g.zone if z), infl=g.INFLUENCED_BY.iloc[0],
                     make=g.MAKETXT.iloc[0], potaff=g.POTAFF.iloc[0], comp=g.COMPNAME.iloc[0])
# recalls touching each cell (for precision)
cell_rc = {}
for cn, d in camps.items():
    for ci in d['cells']: cell_rc.setdefault(ci, []).append(d['rc'])

def evaluate(al, camp_lo, camp_hi, alert_hi):
    by_cell = {}
    for ci, mi in al: by_cell.setdefault(ci, []).append(mdate(mi))
    res = {}
    for cn, d in camps.items():
        if not (camp_lo <= d['rc'] < camp_hi): continue
        best = None
        for ci in d['cells']:
            for ad in by_cell.get(ci, []):
                if d['rc'] - pd.Timedelta(days=730) <= ad < d['rc']:
                    lead = (d['rc'] - ad).days
                    best = lead if best is None or lead > best else best
        res[cn] = best
    conf = []
    for ci, mi in al:
        ad = mdate(mi)
        if ad > alert_hi: continue
        ok = any(ad < x <= ad + pd.Timedelta(days=365) for x in cell_rc.get(ci, []))
        conf.append(ok)
    return res, conf

T = lambda s: pd.Timestamp(s)
TUNE = dict(lo=(2021 - M0) * 12 + 6, hi=(2023 - M0) * 12)
TEST = dict(lo=(2022 - M0) * 12, hi=(2026 - M0) * 12)
radar_ths = [round(x, 2) for x in np.arange(2, 40, 0.5)]
count_ths = list(range(3, 120))
def count_per_month(mat, th, lo, hi):
    return len(alerts(mat, th, lo=lo, hi=hi)) / (hi - lo)
cache = {}
def pick(mat, ths, budget, lo, hi):
    best = None
    for th in ths:
        a = count_per_month(mat, th, lo, hi)
        if best is None or abs(a - budget) < abs(best[1] - budget): best = (th, a)
    return best

results = {'budgets': []}
rng = np.random.default_rng(7)
for budget in [25, 50, 100, 200]:
    th_r, a_r = pick(score, radar_ths, budget, TUNE['lo'], TUNE['hi'])
    th_c, a_c = pick(roll, count_ths, budget, TUNE['lo'], TUNE['hi'])
    al_r = alerts(score, th_r, lo=TEST['lo'], hi=TEST['hi'])
    al_c = alerts(roll, th_c, lo=TEST['lo'], hi=TEST['hi'])
    hr, cr = evaluate(al_r, T('2023-01-01'), T('2026-01-01'), T('2025-12-01'))
    hc, cc = evaluate(al_c, T('2023-01-01'), T('2026-01-01'), T('2025-12-01'))
    keys = sorted(hr)
    xr = np.array([hr[k] is not None for k in keys], float); xc = np.array([hc[k] is not None for k in keys], float)
    diffs = []
    for _ in range(2000):
        ix = rng.integers(0, len(keys), len(keys)); diffs.append(xr[ix].mean() - xc[ix].mean())
    pr = np.array(cr, float); pcn = np.array(cc, float)
    pdiffs = []
    for _ in range(2000):
        pdiffs.append(pr[rng.integers(0, len(pr), len(pr))].mean() - pcn[rng.integers(0, len(pcn), len(pcn))].mean())
    lr = [v for v in hr.values() if v is not None]; lc = [v for v in hc.values() if v is not None]
    results['budgets'].append(dict(budget_per_month=budget, radar_threshold=th_r, count_threshold=th_c,
        tune_alerts_per_month=dict(radar=round(a_r, 1), count=round(a_c, 1)),
        test_alerts=dict(radar=len(al_r), count=len(al_c)), test_campaigns=len(keys),
        hits=dict(radar=int(xr.sum()), count=int(xc.sum())),
        hit_diff_ci95=[float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))],
        precision=dict(radar=float(pr.mean()), count=float(pcn.mean())), precision_n=dict(radar=len(pr), count=len(pcn)),
        precision_diff_ci95=[float(np.percentile(pdiffs, 2.5)), float(np.percentile(pdiffs, 97.5))],
        median_lead_days=dict(radar=float(np.median(lr)) if lr else None, count=float(np.median(lc)) if lc else None)))
    print(json.dumps(results['budgets'][-1]), flush=True)

# campaigns with any owner signal at all (>=3 complaints in a covered cell before recall, within 2 years)
sig = 0; tot = 0
for cn, d in camps.items():
    if not (T('2023-01-01') <= d['rc'] < T('2026-01-01')): continue
    tot += 1
    mi = (d['rc'].year - M0) * 12 + d['rc'].month - 1
    s = sum(int(cnt[ci, max(0, mi - 24):mi].sum()) for ci in d['cells'])
    sig += s >= 3
results['test_campaigns_total'] = tot; results['test_campaigns_with_3plus_prior_complaints'] = sig
results['last_month'] = str(mdate(last_month - 1).date())
results['n_complaints_used'] = int(len(c)); results['n_cells'] = int(C)
json.dump(results, open('analysis/out_detect.json', 'w'), indent=1, default=str)
np.savez_compressed('/tmp/radar_state.npz', score=score, roll=roll, cnt=cnt)
print(json.dumps({k: v for k, v in results.items() if k != 'budgets'}, default=str))
