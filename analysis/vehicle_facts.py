"""Per-car facts for the Check a car page, from NHTSA's raw files (no model involved):
- total: distinct complaints (by ODI number) filed for that make/model/year since 2015, up to the data snapshot
- recalls: every vehicle recall campaign for that make/model/year in FLAT_RCL_POST_2010, one row per part area
Rewrites app/public/data/v/*.json and the per-model totals in index.json. export.py runs it last."""
import json, glob, os, sys
import pandas as pd
sys.path.insert(0, 'analysis')
from load import complaints, recalls
from zones import zone
OUT = 'app/public/data'
cutoff = json.load(open(f'{OUT}/numbers.json'))['complaints_through']
files = sorted(glob.glob(f'{OUT}/v/*.json'))
want = {}
for f in files:
    v = json.load(open(f))
    for yr in v['years']: want[f"{v['make']}|{v['model']}|{yr}"] = f
c = complaints()
c = c[(c.PROD_TYPE == 'V') & c.LDATE.str.match(r'^20\d{6}$', na=False) & (c.LDATE >= '20150101') & (c.LDATE <= cutoff)]
c['mmy'] = c.MAKETXT.str.upper().str.strip() + '|' + c.MODELTXT.str.upper().str.strip() + '|' + c.YEARTXT.str.strip()
c = c[c.mmy.isin(want.keys())]
tot = c.groupby('mmy').ODINO.nunique().to_dict()
del c
r = recalls()
r = r[(r.RCLTYPECD == 'V') & r.RCDATE.str.match(r'^20\d{6}$', na=False)].copy()
r['mmy'] = r.MAKETXT.str.upper().str.strip() + '|' + r.MODELTXT.str.upper().str.strip() + '|' + r.YEARTXT.str.strip()
r = r[r.mmy.isin(want.keys())].copy()
r['zone'] = r.COMPNAME.map(zone).fillna('other')
r['date'] = pd.to_datetime(r.RCDATE, format='%Y%m%d').dt.strftime('%Y-%m-%d')
def _fx(s):
    for enc in ('latin-1', 'cp1252'):
        try: s2 = s.encode(enc).decode('utf-8')
        except (UnicodeEncodeError, UnicodeDecodeError): continue
        if s2 != s: return s2
    return s
r['desc'] = r.DESC_DEFECT.fillna('').map(_fx).str.slice(0, 600)
rc = {}
for _, x in r.sort_values('RCDATE').drop_duplicates(['CAMPNO', 'mmy', 'zone']).iterrows():
    rc.setdefault(x.mmy, []).append([x.CAMPNO, x.date, x.zone, (x.COMPNAME or '')[:90], x.desc, int(pd.to_numeric(x.POTAFF, errors='coerce') or 0), x.INFLUENCED_BY])
idx = json.load(open(f'{OUT}/index.json'))
model_tot = {}
changed = 0
for f in files:
    v = json.load(open(f))
    for yr, yd in v['years'].items():
        k = f"{v['make']}|{v['model']}|{yr}"
        yd['total'] = int(tot.get(k, 0)); yd['recalls'] = rc.get(k, [])
    model_tot[(v['make'], v['model'])] = sum(yd['total'] for yd in v['years'].values())
    json.dump(v, open(f, 'w'), separators=(',', ':')); changed += 1
for mk, models in idx['makes']:
    for m in models: m[3] = model_tot.get((mk, m[0]), m[3])
    models.sort(key=lambda x: -x[3])
idx['makes'].sort(key=lambda x: -sum(m[3] for m in x[1]))
json.dump(idx, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
print('vehicle files', changed, 'car-years', len(want), 'with complaints', len(tot), 'with recalls', len(rc))
for k in ['RAM|2500|2018', 'JEEP|GRAND CHEROKEE|2014', 'HONDA|CIVIC|2016', 'KIA|TELLURIDE|2020']:
    print(k, 'complaints', tot.get(k), 'campaigns', len({x[0] for x in rc.get(k, [])}))
