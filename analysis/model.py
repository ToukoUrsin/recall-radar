"""Recall Radar v2: learn which complaint patterns precede a recall.
Unit: (make, model, model year, zone) cell at month m. Features use only complaints NHTSA received up to the end of month m
and recalls filed before month m+1. Label: NHTSA recall campaign on that cell (same car, same zone) filed in the next 365 days.
Train on months 2016-01..2021-11, test on 2023-01..2025-11. Compare each month's top-K list against two baselines:
raw 3-month complaint count, and Poisson surprise. Labels are NHTSA's recall records; we never label anything.
"""
import json, sys
import numpy as np, pandas as pd
from scipy.stats import poisson
import lightgbm as lgb
sys.path.insert(0, 'analysis')
from load import complaints, recalls
from zones import zone

M0 = 2015
def midx(s):
    return (s.str[:4].astype(int) - M0) * 12 + (s.str[4:6].astype(int) - 1)
def mstart(i):  # first day of month after month i
    return pd.Timestamp(year=int(M0 + (i + 1) // 12), month=int((i + 1) % 12 + 1), day=1)

c = complaints()
c = c[(c.PROD_TYPE == 'V') & c.LDATE.str.match(r'^20\d{6}$', na=False)].copy()
c['zone'] = c.COMPDESC.map(zone); c = c[c.zone.notna()]
c['make'] = c.MAKETXT.str.upper().str.strip(); c['model'] = c.MODELTXT.str.upper().str.strip(); c['year'] = c.YEARTXT.str.strip()
c = c[c.year.str.match(r'^(19|20)\d\d$', na=False) & c.make.notna() & c.model.notna()]
c['mmy'] = c.make + '|' + c.model + '|' + c.year
c['m'] = midx(c.LDATE); c = c[c.m >= 0]
c = c.drop_duplicates(['ODINO', 'zone'])
NM = int(c.m.max()) + 1
cells = c.groupby(['mmy', 'zone']).size().index
cell_id = {k: i for i, k in enumerate(cells)}
c['cell'] = [cell_id[(a, b)] for a, b in zip(c.mmy, c.zone)]
C = len(cells)
def mat(mask=None):
    a = np.zeros((C, NM), dtype=np.int32)
    d = c if mask is None else c[mask]
    np.add.at(a, (d.cell.values, d.m.values), 1); return a
def roll(a, w):
    r = np.cumsum(a, 1, dtype=np.int64); out = r.copy(); out[:, w:] -= r[:, :-w]; return out
cnt = mat()
sev = mat((c.CRASH == 'Y') | (c.FIRE == 'Y') | (pd.to_numeric(c.INJURED, errors='coerce').fillna(0) > 0) | (pd.to_numeric(c.DEATHS, errors='coerce').fillna(0) > 0))
r3, r6, r12, cum = roll(cnt, 3), roll(cnt, 6), roll(cnt, 12), np.cumsum(cnt, 1)
s3 = roll(sev, 3)
prev3 = np.zeros_like(r3); prev3[:, 3:] = r3[:, :-3]
mmys = sorted(set(a for a, _ in cells)); mid = {k: i for i, k in enumerate(mmys)}
cm = np.array([mid[a] for a, _ in cells])
zl = sorted(set(b for _, b in cells)); zid = {k: i for i, k in enumerate(zl)}
cz = np.array([zid[b] for _, b in cells])
N3 = np.zeros((len(mmys), NM), np.int64); np.add.at(N3, cm, r3)
Z3 = np.zeros((len(zl), NM)); np.add.at(Z3, cz, r3)
p = np.clip((Z3 / np.maximum(Z3.sum(0, keepdims=True), 1))[cz], 1e-4, 0.9)
lam = np.maximum((N3[cm] - r3) * p / (1 - p), 0.3)
surprise = np.where(r3 >= 2, -np.log10(np.maximum(poisson.sf(r3 - 1, lam), 1e-300)), 0.0)
# sub-component concentration over last 6 months: max share of one exact NHTSA component string
c['sub'] = c.COMPDESC.str.upper().str.strip()
sub_n = c.groupby(['cell', 'sub', 'm']).size().rename('n').reset_index()
conc = np.zeros((C, NM), np.float32)
sub_tab = {}
for (ci, sb), g in sub_n.groupby(['cell', 'sub']):
    a = np.zeros(NM, np.int32); a[g.m.values] = g.n.values
    sub_tab.setdefault(ci, []).append(a)
for ci, lst in sub_tab.items():
    A = np.stack(lst); R = np.cumsum(A, 1); R6 = R.copy(); R6[:, 6:] -= R[:, :-6]
    tot = np.maximum(R6.sum(0), 1); conc[ci] = R6.max(0) / tot
cell_year = np.array([int(a.split('|')[2]) for a, _ in cells])
# same make+model, other model years, same zone (defects often span several years); same make, same zone, all models
mm_key = np.array([a.rsplit('|', 1)[0] + '#' + b for a, b in cells]); mk_key = np.array([a.split('|')[0] + '#' + b for a, b in cells])
def group_sum(keys, arr):
    u, inv = np.unique(keys, return_inverse=True); G = np.zeros((len(u), arr.shape[1]), np.int64); np.add.at(G, inv, arr); return G[inv] - arr
mm3 = group_sum(mm_key, r3); mk3 = group_sum(mk_key, r3)
mm_prev = np.zeros_like(mm3); mm_prev[:, 3:] = mm3[:, :-3]
cell_make = [a.split('|')[0] for a, _ in cells]
top_makes = pd.Series(cell_make).value_counts().head(40).index.tolist()
make_code = np.array([top_makes.index(x) if x in top_makes else len(top_makes) for x in cell_make])

r = recalls()
r = r[(r.RCLTYPECD == 'V') & r.RCDATE.str.match(r'^20\d{6}$', na=False)].copy()
r['zone'] = r.COMPNAME.map(zone)
r['mmy'] = r.MAKETXT.str.upper().str.strip() + '|' + r.MODELTXT.str.upper().str.strip() + '|' + r.YEARTXT.str.strip()
r['rc'] = pd.to_datetime(r.RCDATE, format='%Y%m%d')
r['cell'] = [cell_id.get((a, b), -1) for a, b in zip(r.mmy, r.zone)]
r = r[r.cell >= 0]
cell_rc = r.groupby('cell').rc.apply(lambda s: np.sort(s.values.astype('datetime64[D]'))).to_dict()
camp_cells = r.groupby('CAMPNO').agg(rc=('rc', 'first'), cells=('cell', lambda s: set(s))).reset_index()

def rows_for(m):
    ix = np.where(r3[:, m] >= 2)[0]
    t0 = np.datetime64(mstart(m).date()); t1 = t0 + np.timedelta64(365, 'D')
    lab = np.zeros(len(ix), np.int8); since = np.full(len(ix), 999, np.int16)
    for j, ci in enumerate(ix):
        a = cell_rc.get(ci)
        if a is None: continue
        if ((a >= t0) & (a < t1)).any(): lab[j] = 1
        past = a[a < t0]
        if len(past): since[j] = min(999, int((t0 - past[-1]).astype(int) // 30))
    age = (M0 + m // 12) - cell_year[ix]
    X = np.column_stack([r3[ix, m], r6[ix, m], r12[ix, m], cum[ix, m], prev3[ix, m], cnt[ix, m], s3[ix, m],
                         N3[cm[ix], m], r3[ix, m] / np.maximum(N3[cm[ix], m], 1), surprise[ix, m], conc[ix, m],
                         age, since, cz[ix], make_code[ix], mm3[ix, m], mk3[ix, m], mm3[ix, m] - mm_prev[ix, m]]).astype(np.float32)
    return ix, X, lab
FEATS = ['n3', 'n6', 'n12', 'cum', 'prev3', 'n1', 'severe3', 'car_total3', 'share', 'surprise', 'subconc', 'age', 'months_since_recall', 'zone', 'make', 'sister_years3', 'same_make_zone3', 'sister_growth3']
PRIOR_ONLY = [11, 12, 13, 14]   # no complaint information at all: age, months since last recall, zone, make

def stack(ms):
    I, Xs, Ys, Ms = [], [], [], []
    for m in ms:
        ix, X, y = rows_for(m); I.append(ix); Xs.append(X); Ys.append(y); Ms.append(np.full(len(ix), m))
    return np.concatenate(I), np.vstack(Xs), np.concatenate(Ys), np.concatenate(Ms)
mi = lambda y, mo: (y - M0) * 12 + mo - 1
train_m = range(mi(2016, 1), mi(2021, 12))
test_m = range(mi(2023, 1), mi(2025, 12))
_, Xtr, ytr, _ = stack(train_m)
Ite, Xte, yte, Mte = stack(test_m)
print('train', Xtr.shape, ytr.mean(), 'test', Xte.shape, yte.mean(), flush=True)
model = lgb.LGBMClassifier(n_estimators=400, learning_rate=0.03, num_leaves=31, min_child_samples=50, subsample=0.8, subsample_freq=1, colsample_bytree=0.8, verbose=-1)
model.fit(Xtr, ytr, categorical_feature=[13, 14])
pte = model.predict_proba(Xte)[:, 1]
prior = lgb.LGBMClassifier(n_estimators=400, learning_rate=0.03, num_leaves=31, min_child_samples=50, subsample=0.8, subsample_freq=1, colsample_bytree=0.8, verbose=-1)
prior.fit(Xtr[:, PRIOR_ONLY], ytr, categorical_feature=[2, 3])
pprior = prior.predict_proba(Xte[:, PRIOR_ONLY])[:, 1]
from sklearn.metrics import roc_auc_score, average_precision_score
methods = {'model': pte, 'count': Xte[:, 0] + 1e-3 * Xte[:, 1], 'surprise': Xte[:, 9], 'no_complaints': pprior}
out = {'n_train_rows': int(len(ytr)), 'n_test_rows': int(len(yte)), 'test_base_rate': float(yte.mean()),
       'auc': {k: float(roc_auc_score(yte, v)) for k, v in methods.items()},
       'ap': {k: float(average_precision_score(yte, v)) for k, v in methods.items()}}
rng = np.random.default_rng(11)
for K in [25, 50, 100]:
    per = {k: [] for k in methods}; newp = {k: [] for k in methods}
    seen = {k: {} for k in methods}
    months = sorted(set(Mte))
    for m in months:
        sel = np.where(Mte == m)[0]
        for k, v in methods.items():
            top = sel[np.argsort(-v[sel])[:K]]
            per[k].append(yte[top].mean())
            new = [t for t in top if m - seen[k].get(Ite[t], -99) >= 12]
            for t in top: seen[k].setdefault(Ite[t], m)
            for t in new: seen[k][Ite[t]] = m
            newp[k].append(yte[new].mean() if new else np.nan)
    P = {k: np.array(v) for k, v in per.items()}
    res = {k: float(P[k].mean()) for k in P}
    d = [];
    for _ in range(4000):
        ix = rng.integers(0, len(months), len(months)); d.append(P['model'][ix].mean() - P['count'][ix].mean())
    d2 = []
    for _ in range(4000):
        ix = rng.integers(0, len(months), len(months)); d2.append(P['model'][ix].mean() - P['surprise'][ix].mean())
    out[f'precision_at_{K}'] = res
    out[f'precision_at_{K}_model_minus_count_ci95'] = [float(np.percentile(d, 2.5)), float(np.percentile(d, 97.5))]
    out[f'precision_at_{K}_model_minus_surprise_ci95'] = [float(np.percentile(d2, 2.5)), float(np.percentile(d2, 97.5))]
    out[f'new_alert_precision_at_{K}'] = {k: float(np.nanmean(v)) for k, v in newp.items()}
    d3 = []
    for _ in range(4000):
        ix = rng.integers(0, len(months), len(months)); d3.append(P['model'][ix].mean() - P['no_complaints'][ix].mean())
    out[f'precision_at_{K}_model_minus_nocomplaints_ci95'] = [float(np.percentile(d3, 2.5)), float(np.percentile(d3, 97.5))]
    out[f'monthly_precision_at_{K}'] = {k: [float(x) for x in v] for k, v in P.items()}
    print(K, json.dumps(out[f'precision_at_{K}']), out[f'precision_at_{K}_model_minus_count_ci95'], flush=True)
out['feature_importance'] = dict(zip(FEATS, [int(x) for x in model.booster_.feature_importance('gain')]))
json.dump(out, open('analysis/out_model.json', 'w'), indent=1)
model.booster_.save_model('analysis/radar_model.txt')
# ---- campaign coverage and lead time at K=100 (monthly top-100 lists, test campaigns filed 2023-07..2025-12)
K = 100
flag_dates = {}
for m in sorted(set(Mte)):
    sel = np.where(Mte == m)[0]; top = sel[np.argsort(-pte[sel])[:K]]
    for t in top: flag_dates.setdefault(int(Ite[t]), []).append(mstart(m))
cov = []
for _, row in camp_cells.iterrows():
    if not (pd.Timestamp('2023-07-01') <= row.rc < pd.Timestamp('2026-01-01')): continue
    best = None
    for ci in row.cells:
        for d in flag_dates.get(ci, []):
            if row.rc - pd.Timedelta(days=730) <= d < row.rc:
                lead = (row.rc - d).days; best = lead if best is None or lead > best else best
    cov.append((row.CAMPNO, best))
leads = [b for _, b in cov if b is not None]
out['coverage_k100'] = dict(campaigns=len(cov), flagged_before=len(leads), median_lead_days=float(np.median(leads)) if leads else None)
# ---- exports for the app
exp_rows = []
for t in np.argsort(-pte)[:0]: pass
hits = [(cn, b) for cn, b in cov if b is not None]
json.dump({'hits': hits}, open('analysis/out_hits.json', 'w'))
json.dump(out, open('analysis/out_model.json', 'w'), indent=1)
# current watch list: last complete month
mcur = NM - 2
ixc, Xc, _ = rows_for(mcur)
pc_ = model.predict_proba(Xc)[:, 1]
order = np.argsort(-pc_)[:100]
watch = [dict(car=cells[ixc[j]][0], zone=cells[ixc[j]][1], p=float(pc_[j]), n3=int(Xc[j, 0]), n12=int(Xc[j, 2]), months_since_recall=int(Xc[j, 12])) for j in order]
json.dump({'month_index': int(mcur), 'as_of': str(mstart(mcur).date()), 'watch': watch}, open('analysis/out_watch.json', 'w'), indent=1)
# per-month top-100 for the whole test window + current (cell keys), for replays
tops = {}
for m in sorted(set(Mte)):
    sel = np.where(Mte == m)[0]; top = sel[np.argsort(-pte[sel])[:K]]
    tops[str(mstart(m).date())] = [[cells[Ite[t]][0], cells[Ite[t]][1], round(float(pte[t]), 4), int(yte[t])] for t in top]
json.dump(tops, open('analysis/out_tops.json', 'w'))
print(json.dumps(out, indent=1))
