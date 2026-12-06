"""Train + test (model.py), then write everything the app shows into app/public/data/ and numbers.json."""
import json, os, re, sys, datetime
exec(open('analysis/model.py').read())
lgb_model = model   # backtest_month.py reuses the name 'model' for a dict
import numpy as np, pandas as pd
from zones import ZONE_NAME
def fixenc(s):
    # NHTSA's files are UTF-8 text read as latin-1: undo that so quotes show ’ not â
    for enc in ('latin-1', 'cp1252'):
        try: s2 = s.encode(enc).decode('utf-8')
        except (UnicodeEncodeError, UnicodeDecodeError): continue
        if s2 != s: s = s2; break
    return re.sub(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}', '[email]', s)   # owners sometimes paste addresses
OUT = 'app/public/data'; os.makedirs(OUT + '/v', exist_ok=True)
APP_M0 = mi(2019, 1)
mcur = NM - 2   # last complete month
def mlabel(m): return f'{M0 + m // 12}-{m % 12 + 1:02d}'
# ---- monthly top-100 from 2022-01 to the current month, with the trained model
flag_months = {}; cur_p = {}; cur_rank = {}
for m in range(mi(2022, 1), mcur + 1):
    ix, X, _ = rows_for(m)
    if not len(ix): continue
    pr = model.predict_proba(X)[:, 1]
    order = np.argsort(-pr)
    for rank, j in enumerate(order[:100]):
        flag_months.setdefault(int(ix[j]), []).append(int(m))
    if m == mcur:
        for rank, j in enumerate(order):
            cur_p[int(ix[j])] = float(pr[j]); cur_rank[int(ix[j])] = rank + 1
# ---- recalls per car
r['desc'] = r.DESC_DEFECT.fillna('').map(fixenc).str.slice(0, 600)
rc_by_mmy = {}
for _, row in r[r.rc >= pd.Timestamp('2017-01-01')].drop_duplicates(['CAMPNO', 'mmy', 'zone']).iterrows():
    rc_by_mmy.setdefault(row.mmy, []).append([row.CAMPNO, str(row.rc.date()), row.zone, (row.COMPNAME or '')[:90], row.desc, int(pd.to_numeric(row.POTAFF, errors='coerce') or 0), row.INFLUENCED_BY])
# ---- complaint excerpts for cells that were ever flagged or are flagged now
keep_cells = set(flag_months) | {ci for ci, rk in cur_rank.items() if rk <= 300}
c['txt'] = c.CDESCR.fillna('').str.replace(r'\s+', ' ', regex=True).str.slice(0, 420)
ex = {}
cc = c[c.cell.isin(keep_cells)].sort_values('LDATE').copy()
cc['txt'] = cc.txt.map(fixenc)
for ci, g in cc.groupby('cell'):
    fm = flag_months.get(ci)
    first_flag = mstart(fm[0] - 1) if fm else None   # first day of the flag month
    rows = []
    if first_flag is not None:
        pre = g[pd.to_datetime(g.LDATE, format='%Y%m%d') < mstart(fm[0])]
        rows += pre.tail(6).to_dict('records')
    rows += g.tail(4).to_dict('records')
    seen = set(); lst = []
    for x in rows:
        if x['ODINO'] in seen: continue
        seen.add(x['ODINO'])
        lst.append([x['ODINO'], x['LDATE'], x['txt'], x['CRASH'] == 'Y', x['FIRE'] == 'Y', int(pd.to_numeric(x['INJURED'], errors='coerce') or 0)])
    ex[int(ci)] = lst
# ---- per make+model files
def slug(s): return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
tot_since = cnt[:, APP_M0:].sum(1)
veh = {}
for ci, (mmy, zn) in enumerate(cells):
    mk, md, yr = mmy.split('|')
    if int(yr) < 2012: continue
    veh.setdefault((mk, md), {}).setdefault(yr, {})[zn] = ci
index = {}
nfiles = 0
for (mk, md), years in veh.items():
    yrs_out = {}
    for yr, zmap in years.items():
        tot = sum(int(tot_since[ci]) for ci in zmap.values())
        if tot < 5 and not any(cur_rank.get(ci, 10**9) <= 100 for ci in zmap.values()): continue   # keep every watch-listed car
        zones_out = {}
        for zn, ci in zmap.items():
            series = cnt[ci, APP_M0:mcur + 1]
            nz = np.nonzero(series)[0]
            z = {'c': [[int(i), int(series[i])] for i in nz], 'n': int(series.sum())}
            if ci in flag_months: z['f'] = [m - APP_M0 for m in flag_months[ci]]
            if ci in cur_p: z['p'] = round(cur_p[ci], 4); z['rank'] = cur_rank[ci]
            if ci in ex: z['ex'] = ex[ci]
            zones_out[zn] = z
        yrs_out[yr] = {'zones': zones_out, 'recalls': rc_by_mmy.get(f'{mk}|{md}|{yr}', []), 'total': tot}
    if not yrs_out: continue
    s = slug(mk + ' ' + md)
    json.dump({'make': mk, 'model': md, 'years': yrs_out}, open(f'{OUT}/v/{s}.json', 'w'), separators=(',', ':'))
    nfiles += 1
    index.setdefault(mk, []).append([md, s, sorted(yrs_out, reverse=True), sum(v['total'] for v in yrs_out.values())])
idx = sorted([[mk, sorted(v, key=lambda x: -x[3])] for mk, v in index.items()], key=lambda x: -sum(m[3] for m in x[1]))
json.dump({'m0': mlabel(APP_M0), 'mcur': mcur - APP_M0, 'as_of': mlabel(mcur), 'makes': idx}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
# ---- watch list (current month top 100) with car + zone + whether recalled since flag
watch = []
for ci, rk in sorted(cur_rank.items(), key=lambda x: x[1])[:100]:
    mmy, zn = cells[ci]; mk, md, yr = mmy.split('|')
    recent = [x for x in rc_by_mmy.get(mmy, []) if x[2] == zn]
    watch.append(dict(rank=rk, make=mk, model=md, year=yr, zone=zn, p=round(cur_p[ci], 4), n3=int(r3[ci, mcur]), n12=int(r12[ci, mcur]),
                      slug=slug(mk + ' ' + md), last_recall=(max(x[1] for x in recent) if recent else None)))
json.dump({'as_of': mlabel(mcur), 'watch': watch}, open(f'{OUT}/watch.json', 'w'), indent=0)
# ---- showcase candidates: test hits with the largest pre-recall complaint counts
cand = []
for cn, lead in hits:
    row = camp_cells[camp_cells.CAMPNO == cn].iloc[0]
    rr = r[r.CAMPNO == cn].iloc[0]
    mi_rc = (row.rc.year - M0) * 12 + row.rc.month - 1
    best_ci = max(row.cells, key=lambda ci: int(cnt[ci, max(0, mi_rc - 24):mi_rc].sum()))
    pre = int(cnt[best_ci, max(0, mi_rc - 24):mi_rc].sum())
    cand.append(dict(campno=cn, lead_days=lead, recall_date=str(row.rc.date()), car=cells[best_ci][0], zone=cells[best_ci][1], pre_complaints_24m=pre,
                     potaff=int(pd.to_numeric(rr.POTAFF, errors='coerce') or 0), comp=rr.COMPNAME, infl=rr.INFLUENCED_BY, desc=(rr.DESC_DEFECT or '')[:400],
                     first_flag=str(mstart(flag_months[best_ci][0] - 1).date()) if best_ci in flag_months else None, n_cars=len(row.cells)))
cand.sort(key=lambda x: -x['pre_complaints_24m'])
json.dump(cand[:60], open('analysis/out_showcase.json', 'w'), indent=1)
# ---- numbers.json: the only source of numbers shown anywhere
K = 100
nums = {
  'generated_at': datetime.datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'),
  'data_as_of': mlabel(mcur),
  'complaints_used': int(len(c)), 'cars_zones_tracked': int(C),
  'train_months': '2016-01..2021-11', 'test_months': '2023-01..2025-11', 'n_test_months': 35,
  'n_train_rows': out['n_train_rows'], 'n_test_rows': out['n_test_rows'], 'test_base_rate_pct': round(100 * out['test_base_rate'], 1),
  'k': K,
  'precision_pct': {k: round(100 * v, 1) for k, v in out['precision_at_100'].items()},
  'precision_ci95_vs_count_pts': [round(100 * x, 1) for x in out['precision_at_100_model_minus_count_ci95']],
  'precision_ci95_vs_nocomplaints_pts': [round(100 * x, 1) for x in out['precision_at_100_model_minus_nocomplaints_ci95']],
  'precision_at_50_pct': {k: round(100 * v, 1) for k, v in out['precision_at_50'].items()},
  'precision_at_25_pct': {k: round(100 * v, 1) for k, v in out['precision_at_25'].items()},
  'precision_at_25_ci95_vs_count_pts': [round(100 * x, 1) for x in out['precision_at_25_model_minus_count_ci95']],
  'auc': {k: round(v, 3) for k, v in out['auc'].items()},
  'coverage': out['coverage_k100'],
  'monthly_precision_at_100_pct': {k: [round(100 * x, 1) for x in v] for k, v in out['monthly_precision_at_100'].items()},
  'watch_count': len(watch), 'vehicle_files': nfiles,
}
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
nums['complaints_through'] = str(c.LDATE.max())
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
exec(open('analysis/flagship.py').read())
exec(open('analysis/backtest_month.py').read())
exec(open('analysis/extra.py').read())   # never-recalled precision, count-missed cases, reasons per flag
exec(open('analysis/extra2.py').read())   # flags made before NHTSA opened an investigation; clean held-out cases
exec(open('analysis/extra3.py').read())   # stricter hit test (recall component must match a complained-about component); 2025 drift
exec(open('analysis/vehicle_facts.py').read())   # per-car complaint totals and full recall history
print(json.dumps({k: v for k, v in nums.items() if k != 'monthly_precision_at_100_pct'}, indent=1))
print('showcase top:', json.dumps(cand[:12], indent=1)[:5000])
