"""Were the backtest hits flagged before NHTSA opened an investigation? Uses NHTSA's FLAT_INV (investigations) file.
For every model top-100 hit in the 35 test months (out_tops.json), look for an investigation on the same make, model, year and part zone opened before the list's month.
Writes analysis/out_inv.json and adds numbers.json['before_investigation'] when run from export (or standalone with --standalone)."""
import json, sys, os
import pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from load import investigations
from zones import zone
inv = investigations()
inv['z'] = inv['COMPNAME'].map(zone)
inv['od'] = pd.to_datetime(inv['ODATE'], format='%Y%m%d', errors='coerce')
inv['key'] = inv['MAKE'].str.upper().str.strip() + '|' + inv['MODEL'].str.upper().str.strip() + '|' + inv['YEAR'].astype(str).str.strip()
first_zone = inv.dropna(subset=['z', 'od']).groupby(['key', 'z'])['od'].min().to_dict()
first_car = inv.dropna(subset=['od']).groupby('key')['od'].min().to_dict()
acts = inv.dropna(subset=['z', 'od']).groupby(['key', 'z']).apply(lambda d: sorted(set(zip(d['NHTSA'], d['od'].dt.strftime('%Y-%m-%d'))))).to_dict()
tops = json.load(open('analysis/out_tops.json'))
hits = 0; before_zone = 0; before_car = 0; flags = 0; flags_nozone = 0
for issued, rows in tops.items():
    t0 = pd.Timestamp(issued)
    for car, z, score, y in rows[:100]:
        flags += 1
        fz = first_zone.get((car, z)); prior_z = fz is not None and fz < t0
        if not prior_z: flags_nozone += 1
        if not y: continue
        hits += 1
        if not prior_z: before_zone += 1
        fc = first_car.get(car)
        if fc is None or fc >= t0: before_car += 1
H = json.load(open('analysis/out_heroes.json'))
for h in H:
    t0 = pd.Timestamp(h['issued']); fz = first_zone.get((h['car'], h['zone'])); fc = first_car.get(h['car'])
    h['inv_zone_before'] = bool(fz is not None and fz < t0); h['inv_zone_first'] = None if fz is None else str(fz.date())
    h['inv_car_before'] = bool(fc is not None and fc < t0)
    h['inv_acts'] = acts.get((h['car'], h['zone']), [])[:6]
json.dump(H, open('analysis/out_heroes.json', 'w'), indent=1)
res = dict(hits=hits, hits_no_prior_zone_investigation=before_zone, hits_no_prior_car_investigation=before_car,
           flags=flags, flags_no_prior_zone_investigation=flags_nozone,
           pct_hits_before_investigation=round(100 * before_zone / hits, 1),
           precision_flags_without_investigation_pct=None)
json.dump(res, open('analysis/out_inv.json', 'w'), indent=1)
print(json.dumps(res))
good = [h for h in H if h['never_recalled'] and not h['inv_zone_before'] and h['days_ahead'] >= 150]
good.sort(key=lambda h: (-h['potaff']))
for h in good[:30]:
    print(json.dumps({k: h[k] for k in ('car','zone','issued','model_rank','count_rank','cum','n3','campno','recall_date','days_ahead','potaff','comp','infl','inv_zone_first','inv_car_before','inv_acts')}), '|', h['desc'][:160])
