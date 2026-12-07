"""Did the flags come before NHTSA itself looked? (exec'd by export.py after extra.py, uses its state)
NHTSA's investigations file (FLAT_INV) lists every defect investigation (preliminary evaluations, engineering analyses, recall queries, ...)
by make, model, year and component, with the date it was opened. For each test month we drop car-parts that NHTSA had already opened an
investigation on (same make, model, year and part area) before the list was issued, re-rank the rest, and measure the top 100 for each method.
Also lists clean held-out cases: model top-100 hits on parts never recalled and never investigated before the flag (analysis/out_clean.json)."""
import json
import numpy as np, pandas as pd
from load import investigations
from zones import zone as _zone
inv = investigations()
inv['z'] = inv['COMPNAME'].map(_zone)
inv['od'] = pd.to_datetime(inv['ODATE'], format='%Y%m%d', errors='coerce')
inv['key'] = inv['MAKE'].str.upper().str.strip() + '|' + inv['MODEL'].str.upper().str.strip() + '|' + inv['YEAR'].astype(str).str.strip()
inv = inv.dropna(subset=['z', 'od'])
inv = inv[~inv['NHTSA'].astype(str).str.upper().str.startswith('AQ')]   # AQ = audit queries: checks on how a recall is run (e.g. rental fleets), not defect investigations
first_inv = inv.groupby(['key', 'z'])['od'].min().to_dict()
inv_acts = {}
for _k, _z, _a, _d in zip(inv['key'], inv['z'], inv['NHTSA'], inv['od'].dt.strftime('%Y-%m-%d')): inv_acts.setdefault((_k, _z), set()).add((_a, _d))
inv_acts = {k: sorted(v, key=lambda x: x[1]) for k, v in inv_acts.items()}
cell_first_inv = pd.to_datetime(pd.Series([first_inv.get((cells[ci][0], cells[ci][1])) for ci in range(len(cells))], dtype='object')).to_numpy()
K = 100
noinv = {k: [] for k in methods}; hit_noinv = {k: [] for k in methods}
for m in months:
    sel = np.where(Mte == m)[0]; t0 = pd.Timestamp(mstart(m)).to_datetime64()
    fi = cell_first_inv[Ite[sel].astype(int)]
    clean = ~(fi < t0)                       # NaT compares False, so never-investigated parts are clean
    selc = sel[clean]
    for k, v in methods.items():
        top = selc[np.argsort(-v[selc])[:K]]; noinv[k].append(yte[top].mean())
        topa = sel[np.argsort(-v[sel])[:K]]; fia = cell_first_inv[Ite[topa].astype(int)]
        hit_noinv[k].append(int((yte[topa].astype(bool) & ~(fia < t0)).sum()))
NI = {k: np.array(v) for k, v in noinv.items()}
rng = np.random.default_rng(13); d = []
for _ in range(4000):
    ix = rng.integers(0, len(months), len(months)); d.append(NI['model'][ix].mean() - NI['count'][ix].mean())
nums['before_investigation'] = {
  'precision_pct': {k: round(100 * float(v.mean()), 1) for k, v in NI.items()},
  'ci95_vs_count_pts': [round(100 * float(np.percentile(d, 2.5)), 1), round(100 * float(np.percentile(d, 97.5)), 1)],
  'hits_without_prior_investigation': {k: int(sum(v)) for k, v in hit_noinv.items()},
}
print('before investigation', json.dumps(nums['before_investigation']))
# ---- clean held-out cases
cnt_score = methods['count']; clean_cases = {}
for m in months:
    sel = np.where(Mte == m)[0]; t0 = mstart(m)
    crank = np.empty(len(sel), int); crank[np.argsort(-cnt_score[sel])] = np.arange(1, len(sel) + 1)
    order = np.argsort(-pte[sel])
    topj = order[:K]
    _, csh = reasons(Xte[sel[topj]])
    for rk, j in enumerate(topj):
        t = sel[j]; ci = int(Ite[t])
        if not yte[t] or sinc[t] < 999 or ci in clean_cases: continue
        fi = first_inv.get((cells[ci][0], cells[ci][1]))
        if fi is not None and fi < t0: continue
        t1 = t0 + pd.Timedelta(days=365)
        rr_ = r[(r.cell == ci) & (r.rc >= t0) & (r.rc < t1)].sort_values('rc')
        if not len(rr_): continue
        x = rr_.iloc[0]
        clean_cases[ci] = dict(car=cells[ci][0], zone=cells[ci][1], issued=str(t0.date()), model_rank=rk + 1, count_rank=int(crank[j]),
            complaint_share=round(100 * float(csh[rk])), n3=int(Xte[t, 0]), cum=int(Xte[t, 3]), campno=x.CAMPNO, recall_date=str(x.rc.date()),
            days_ahead=int((x.rc - t0).days), potaff=int(pd.to_numeric(x.POTAFF, errors='coerce') or 0), comp=x.COMPNAME, infl=x.INFLUENCED_BY,
            first_inv=None if fi is None else str(fi.date()), inv_acts=inv_acts.get((cells[ci][0], cells[ci][1]), [])[:5], desc=(x.DESC_DEFECT or '')[:300])
CC = sorted(clean_cases.values(), key=lambda h: -(h['cum'] * min(h['days_ahead'], 365)))
json.dump(CC, open('analysis/out_clean.json', 'w'), indent=1)
nums['clean_hits'] = len(CC)
for h in CC[:30]:
    print('CLEAN', json.dumps({k: h[k] for k in h if k != 'desc'}), '|', h['desc'][:150])
# ---- flagship: held-out counts only (the gap-year list is not a test)
fl = nums['flagship']
pre = [x for x in fl['ranks'] if x[0] < fl['recall_date']]
on = [x for x in pre if x[1] <= K]
fl['heldout_lists_before_recall'] = len(pre); fl['heldout_flagged_before_recall'] = len(on)
fl['first_heldout_flag_issued'] = on[0][0] if on else None
for k in ('first_flag_issued', 'months_flagged_before_recall', 'lists_before_recall', 'days_flag_to_recall', 'complaints_before_first_flag'): fl.pop(k, None)
if on:
    fl['days_heldout_flag_to_recall'] = (pd.Timestamp(fl['recall_date']) - pd.Timestamp(on[0][0])).days
    fi = first_inv.get((f"{fl['make']}|{fl['model']}|{fl['year']}", fl['zone']))
    fl['first_investigation_opened'] = None if fi is None else str(fi.date())
    fl['investigations'] = inv_acts.get((f"{fl['make']}|{fl['model']}|{fl['year']}", fl['zone']), [])
fl['part'] = 'Body, doors & latches'; fl['part_short'] = 'Body'; fl['recall_part'] = 'A-pillar and roof trim'   # the model scores the zone; the recall named the trim
# ---- this month's watch list: which entries NHTSA has already opened an investigation on (same make, model, year, part area)
_t = pd.Timestamp(mstart(mcur)); _open = inv['CDATE'].fillna('').astype(str).str.strip().isin(['', 'nan'])
_ia = {}
for _k, _z, _a, _d, _o in zip(inv['key'], inv['z'], inv['NHTSA'], inv['od'], _open):
    if _d < _t: _ia.setdefault((_k, _z), []).append((_a, str(_d.date()), bool(_o)))
watch = json.load(open(f'{OUT}/watch.json'))['watch']   # re-read: keeps the reasons extra.py added to each row
for w in watch:
    acts = sorted(_ia.get((f"{w['make']}|{w['model']}|{w['year']}", w['zone']), []), key=lambda x: x[1], reverse=True)
    w['inv'] = [list(x) for x in acts[:3]]
json.dump({'as_of': mlabel(mcur), 'watch': watch}, open(f'{OUT}/watch.json', 'w'), indent=0)
nums['watch_not_investigated'] = sum(1 for w in watch if not w['inv'])
print('watch entries with no prior NHTSA investigation:', nums['watch_not_investigated'], 'of', len(watch))
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
