"""Extra checks the judges asked for, written into numbers.json, watch.json and analysis/out_heroes.json (exec'd by export.py, uses its state).
1. Parts never recalled before: rank only car-parts with no earlier recall on that car and part; top 100 per month; precision for the model and the baselines.
2. Held-out cases the count baseline missed: model top-100 hits in the test months whose complaint-count rank was below 100.
3. Why each watch-list pair is flagged: LightGBM per-feature contributions (pred_contrib), grouped into plain reasons."""
import json
import numpy as np, pandas as pd
GROUPS = [('complaints', 'Complaints about this part', [0, 1, 2, 3, 4, 5, 6, 8, 9, 10]), ('car', 'Complaints about the whole car', [7]),
          ('sister', 'Same part, other model years', [15, 17]), ('brandpart', 'Same part across the brand', [16]),
          ('history', 'Recall history', [12]), ('age', 'Car age', [11]), ('part', 'Type of part', [13]), ('brand', 'Brand', [14])]
COMPLAINT_GROUPS = {'complaints', 'car', 'sister', 'brandpart'}
def reasons(X):
    ct = lgb_model.booster_.predict(X, pred_contrib=True)[:, :-1]
    res = []; cshare = []
    for row in ct:
        g = [(k, lab, float(row[ix].sum())) for k, lab, ix in GROUPS]
        pos = sum(max(v, 0) for _, _, v in g) or 1.0
        top = sorted([x for x in g if x[2] > 0], key=lambda x: -x[2])[:3]
        res.append([[k, lab, round(100 * v / pos)] for k, lab, v in top])
        cshare.append(sum(max(v, 0) for k, _, v in g if k in COMPLAINT_GROUPS) / pos)
    return res, np.array(cshare)
# ---- 1. never recalled before
sinc = Xte[:, 12]
months = sorted(set(Mte)); K = 100
newp = {k: [] for k in methods}; share_new = []; prec_split = {'new': [], 'old': []}
for m in months:
    sel = np.where(Mte == m)[0]; seln = sel[sinc[sel] >= 999]
    for k, v in methods.items():
        top = seln[np.argsort(-v[seln])[:K]]; newp[k].append(yte[top].mean())
    topm = sel[np.argsort(-pte[sel])[:K]]
    isnew = sinc[topm] >= 999; share_new.append(isnew.mean())
    if isnew.any(): prec_split['new'].append(yte[topm[isnew]].mean())
    if (~isnew).any(): prec_split['old'].append(yte[topm[~isnew]].mean())
NP = {k: np.array(v) for k, v in newp.items()}
rng = np.random.default_rng(12); d = []
for _ in range(4000):
    ix = rng.integers(0, len(months), len(months)); d.append(NP['model'][ix].mean() - NP['count'][ix].mean())
nums['never_recalled'] = {
  'precision_pct': {k: round(100 * float(v.mean()), 1) for k, v in NP.items()},
  'ci95_vs_count_pts': [round(100 * float(np.percentile(d, 2.5)), 1), round(100 * float(np.percentile(d, 97.5)), 1)],
  'base_rate_pct': round(100 * float(yte[sinc >= 999].mean()), 1),
  'share_of_model_top100_pct': round(100 * float(np.mean(share_new)), 1),
  'model_top100_precision_new_pct': round(100 * float(np.mean(prec_split['new'])), 1),
  'model_top100_precision_old_pct': round(100 * float(np.mean(prec_split['old'])), 1),
}
print('never recalled', json.dumps(nums['never_recalled']))
# ---- 2. held-out cases the count baseline missed
cnt_score = methods['count']; heroes = {}
for m in months:
    sel = np.where(Mte == m)[0]
    crank = np.empty(len(sel), int); crank[np.argsort(-cnt_score[sel])] = np.arange(1, len(sel) + 1)
    prank = np.empty(len(sel), int); prank[np.argsort(-methods['no_complaints'][sel])] = np.arange(1, len(sel) + 1)
    order = np.argsort(-pte[sel])
    for rk, j in enumerate(order[:K]):
        t = sel[j]
        if not yte[t] or crank[j] <= 100: continue
        ci = int(Ite[t])
        if ci in heroes: continue
        t0 = mstart(m); t1 = t0 + pd.Timedelta(days=365)
        rr_ = r[(r.cell == ci) & (r.rc >= t0) & (r.rc < t1)].sort_values('rc')
        if not len(rr_): continue
        x = rr_.iloc[0]
        heroes[ci] = dict(car=cells[ci][0], zone=cells[ci][1], issued=str(t0.date()), model_rank=rk + 1, count_rank=int(crank[j]), prior_rank=int(prank[j]),
                          never_recalled=bool(sinc[t] >= 999), n3=int(Xte[t, 0]), cum=int(Xte[t, 3]), severe3=int(Xte[t, 6]),
                          campno=x.CAMPNO, recall_date=str(x.rc.date()), days_ahead=int((x.rc - t0).days), potaff=int(pd.to_numeric(x.POTAFF, errors='coerce') or 0),
                          comp=x.COMPNAME, infl=x.INFLUENCED_BY, desc=(x.DESC_DEFECT or '')[:300])
H = sorted(heroes.values(), key=lambda h: -h['potaff'])
json.dump(H, open('analysis/out_heroes.json', 'w'), indent=1)
nums['count_missed_hits'] = dict(cells=len(H), never_recalled=sum(1 for h in H if h['never_recalled']))
print('heroes', len(H), json.dumps(H[:25], indent=0)[:6000])
# ---- flagship: model and complaint-count rank on every test list
fl = nums['flagship']; fci = cell_id.get((f"{fl['make']}|{fl['model']}|{fl['year']}", fl['zone']))
fl['ranks'] = []
for m in months:
    sel = np.where(Mte == m)[0]; hit = sel[Ite[sel] == fci]
    if not len(hit): continue
    t = hit[0]
    fl['ranks'].append([str(mstart(m).date()), int((pte[sel] > pte[t]).sum()) + 1, int((cnt_score[sel] > cnt_score[t]).sum()) + 1, int(yte[t]), int(len(sel))])
print('flagship ranks', fl['ranks'][:14])
# ---- 3. reasons for the current watch list
ixw, Xw, _ = rows_for(mcur)
rs_, csh = reasons(Xw)
why = {int(ixw[j]): (rs_[j], round(100 * float(csh[j]))) for j in range(len(ixw))}
wj = json.load(open(f'{OUT}/watch.json'))
for w_, (ci, rk) in zip(wj['watch'], sorted(cur_rank.items(), key=lambda x: x[1])[:100]):
    w_['why'], w_['complaint_share'] = why[ci]
json.dump(wj, open(f'{OUT}/watch.json', 'w'), indent=0)
# complaint share across every backtest top-100 flag
tsh = []
for m in months:
    sel = np.where(Mte == m)[0]; topm = sel[np.argsort(-pte[sel])[:K]]
    _, cs = reasons(Xte[topm]); tsh.append(cs.mean())
nums['complaint_share_of_flags_pct'] = round(100 * float(np.mean(tsh)), 1)
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
print('complaint share of flags', nums['complaint_share_of_flags_pct'])
