"""Stricter hit test (exec'd by export.py after extra2.py, uses its state).
A top-100 hit normally counts when NHTSA recalls the same part area (one of 15 zones) on that car within a year. Here a hit counts only
if the recall's component, to the second level of NHTSA's code (e.g. 'FORWARD COLLISION AVOIDANCE: WARNINGS', 'STRUCTURE: BODY'),
matches a component owners had already complained about on that car before the list was issued. Same months, same lists, every method."""
import json
import numpy as np, pandas as pd
def _c2(s):
    p = [x.strip() for x in str(s or '').upper().split(':') if x.strip()]
    return ':'.join(p[:2])
_cm = pd.DataFrame({'cell': c.cell.values, 'm': c.m.values, 'k': c['sub'].map(_c2).values})
_fs = {}
for (ci, k), mm in _cm.groupby(['cell', 'k'])['m'].min().items(): _fs.setdefault(int(ci), {})[k] = int(mm)
_rec = {}
for ci, rc, k in zip(r.cell.values, r.rc, r.COMPNAME.map(_c2).values): _rec.setdefault(int(ci), []).append((rc, k))
K = 100; strict = {k: [] for k in methods}; loose = {k: [] for k in methods}
for m in months:
    sel = np.where(Mte == m)[0]; t0 = mstart(m); t1 = t0 + pd.Timedelta(days=365)
    for k, v in methods.items():
        top = sel[np.argsort(-v[sel])[:K]]; n = 0
        for t in top:
            if not yte[t]: continue
            ci = int(Ite[t]); seen = _fs.get(ci, {})
            ks = {kk for rc, kk in _rec.get(ci, []) if t0 <= rc < t1}
            if any(seen.get(kk, 10 ** 9) <= m for kk in ks): n += 1
        strict[k].append(n / K); loose[k].append(float(yte[top].mean()))
ST = {k: np.array(v) for k, v in strict.items()}
rng = np.random.default_rng(17); d = []; d2 = []
for _ in range(4000):
    ix = rng.integers(0, len(months), len(months)); d.append(ST['model'][ix].mean() - ST['count'][ix].mean()); d2.append(ST['model'][ix].mean() - ST['no_complaints'][ix].mean())
nums['strict_component'] = {
  'precision_pct': {k: round(100 * float(v.mean()), 1) for k, v in ST.items()},
  'ci95_vs_count_pts': [round(100 * float(np.percentile(d, 2.5)), 1), round(100 * float(np.percentile(d, 97.5)), 1)],
  'ci95_vs_nocomplaints_pts': [round(100 * float(np.percentile(d2, 2.5)), 1), round(100 * float(np.percentile(d2, 97.5)), 1)],
  'share_of_hits_kept_pct': {k: round(100 * float(np.sum(strict[k]) / max(1e-9, np.sum(loose[k]))), 1) for k in methods},
}
print('strict component', json.dumps(nums['strict_component']))
# 2025 drift, stated on the site
_mp = nums['monthly_precision_at_100_pct']; _i25 = [i for i, mm in enumerate(months) if mlabel(mm).startswith('2025')]
nums['drift_2025'] = {'months': len(_i25), 'model_min_pct': min(_mp['model'][i] for i in _i25), 'model_max_pct': max(_mp['model'][i] for i in _i25),
  'count_ge_model': int(sum(_mp['count'][i] >= _mp['model'][i] for i in _i25)), 'model_mean_pct': round(float(np.mean([_mp['model'][i] for i in _i25])), 1), 'count_mean_pct': round(float(np.mean([_mp['count'][i] for i in _i25])), 1)}
print('drift 2025', nums['drift_2025'])
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)

# ---- how clustered the backtest hits are: one recall campaign can count on many monthly lists and several model years
_bt = json.load(open(f'{OUT}/backtest.json'))['months']
_camps = [t[5][0] for m_ in _bt for t in m_['top'] if t[5]]
_named = [c_ for c_ in _camps if c_]
from collections import Counter as _Counter
_cc = _Counter(_named)
nums['hit_clustering'] = {'hits': len(_camps), 'campaigns': len(_cc), 'hits_without_campaign_match': len(_camps) - len(_named),
                          'top_campaign': (_cc.most_common(1)[0][0] if _cc else None), 'top_campaign_hits': (_cc.most_common(1)[0][1] if _cc else 0)}
print('hit clustering', json.dumps(nums['hit_clustering']))
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)

# ---- the same backtest without the most-repeated campaign (one recall counted on many lists and model years)
_top = nums['hit_clustering']['top_campaign']; _recc = {}
for ci_, rc_, cn_ in zip(r.cell.values, r.rc, r.CAMPNO.values): _recc.setdefault(int(ci_), []).append((rc_, cn_))
_ex = {k: [] for k in methods}
for m in months:
    sel = np.where(Mte == m)[0]; t0 = mstart(m); t1 = t0 + pd.Timedelta(days=365)
    for k, v in methods.items():
        top = sel[np.argsort(-v[sel])[:K]]; n = 0
        for t in top:
            if not yte[t]: continue
            cs = {cn_ for rc_, cn_ in _recc.get(int(Ite[t]), []) if t0 <= rc_ < t1}
            if cs and cs <= {_top}: continue
            n += 1
        _ex[k].append(n / K)
nums['hit_clustering']['precision_without_top_campaign_pct'] = {k: round(100 * float(np.mean(v)), 1) for k, v in _ex.items()}
print('without top campaign', nums['hit_clustering'])
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
