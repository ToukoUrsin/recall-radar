"""Label every backtest month's top-100 list with what NHTSA did next (from the exported vehicle files),
check it reproduces numbers.json's monthly precision, and write app/public/data/backtest.json.
Also adds the model's feature use (share of tree splits) to numbers.json."""
import json, datetime, os
OUT = 'app/public/data'
nums = json.load(open('numbers.json'))
tops = json.load(open('analysis/out_tops.json'))
model = json.load(open('analysis/out_model.json'))
idx = json.load(open(f'{OUT}/index.json'))
slug_of = {(mk, md): sl for mk, ms in idx['makes'] for md, sl, ys, tot in ms}
vcache = {}
def veh(sl):
    if sl not in vcache: vcache[sl] = json.load(open(f'{OUT}/v/{sl}.json'))
    return vcache[sl]
months = []
for issued, rows in sorted(tops.items()):
    t0 = datetime.date.fromisoformat(issued); t1 = t0 + datetime.timedelta(days=365)
    out = []
    for row in rows[:100]:
        car, zone, p = row[:3]; label = row[3] if len(row) > 3 else None
        mk, md, yr = car.split('|')
        sl = slug_of.get((mk, md)); hit = None
        if sl:
            rcs = veh(sl)['years'].get(yr, {}).get('recalls', [])
            got = sorted([r for r in rcs if r[2] == zone and t0 <= datetime.date.fromisoformat(r[1]) < t1], key=lambda r: r[1])
            hit = [got[0][0], got[0][1]] if got else None
        if label is not None:  # the model's own label wins; the lookup only names the campaign
            hit = (hit or [None, None]) if label else None
        out.append([mk, md, yr, zone, round(p, 3), hit, sl])
    months.append({'issued': issued, 'top': out, 'hits': sum(1 for x in out if x[5])})
calc = [m['hits'] for m in months]
ref = nums['monthly_precision_at_100_pct']['model']
diff = [(m['issued'], c, r) for m, c, r in zip(months, calc, ref) if abs(c - r) > 0.5]
print('months', len(months), 'mean hits', sum(calc) / len(calc), 'numbers.json mean', sum(ref) / len(ref), 'mismatches', diff[:8])
json.dump({'months': months}, open(f'{OUT}/backtest.json', 'w'), separators=(',', ':'))
fi = model['feature_importance']; tot = sum(fi.values())
NAMES = {'make': 'Brand', 'zone': 'Which part', 'months_since_recall': 'Months since last recall', 'age': 'Car age', 'same_make_zone3': 'Same part, same brand (3 mo)',
         'cum': 'All complaints so far', 'sister_years3': 'Same part, sister years (3 mo)', 'n12': 'Complaints, 12 months', 'share': "Part's share of the car's complaints",
         'surprise': 'Jump vs normal', 'car_total3': 'All complaints on the car (3 mo)', 'n6': 'Complaints, 6 months', 'subconc': 'One component dominates',
         'sister_growth3': 'Sister years growing', 'n3': 'Complaints, 3 months', 'severe3': 'Crashes, fires, injuries (3 mo)', 'prev3': 'Complaints, 3 months before', 'n1': 'Complaints, last month'}
nums['feature_use_pct'] = [[NAMES.get(k, k), round(100 * v / tot, 1), k] for k, v in sorted(fi.items(), key=lambda x: -x[1])]
nums['backtest_hits_by_month'] = calc
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
