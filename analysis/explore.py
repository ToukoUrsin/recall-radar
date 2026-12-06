import json, sys
import pandas as pd
sys.path.insert(0, 'analysis')
from load import *
c = complaints(); r = recalls(); i = investigations()
out = {}
out['cmpl_cols'] = list(c.columns); out['cmpl_n'] = len(c)
out['rcl_cols'] = list(r.columns); out['rcl_n'] = len(r)
out['inv_cols'] = list(i.columns); out['inv_n'] = len(i); out['inv_head'] = i.head(3).to_dict('records')
if 'PROD_TYPE' in c: out['prod_type'] = c.PROD_TYPE.value_counts().head(5).to_dict()
c['grp'] = c.COMPDESC.fillna('').str.split(':').str[0].str.strip()
out['cmpl_grp_top'] = c.grp.value_counts().head(40).to_dict()
out['ldate_year'] = c.LDATE.str[:4].value_counts().sort_index().to_dict()
r['grp'] = r.COMPNAME.fillna('').str.split(':').str[0].str.strip()
out['rcl_type'] = r.RCLTYPECD.value_counts().head(6).to_dict()
out['rcl_grp_top'] = r[r.RCLTYPECD=='V'].grp.value_counts().head(40).to_dict()
out['rcl_year'] = r[r.RCLTYPECD=='V'].RCDATE.str[:4].value_counts().sort_index().to_dict()
out['rcl_infl'] = r.INFLUENCED_BY.value_counts().head(6).to_dict()
out['rcl_head'] = r[r.RCLTYPECD=='V'].tail(2).to_dict('records')
out['cmpl_head'] = c.tail(2).to_dict('records')
# how many campaigns 2022-2025 have >=1 complaint in same make/model/year/grp before RCDATE
rv = r[(r.RCLTYPECD=='V') & (r.RCDATE>='20220101') & (r.RCDATE<'20260101')].copy()
key = lambda d: d.MAKETXT.str.upper().str.strip()+'|'+d.MODELTXT.str.upper().str.strip()+'|'+d.YEARTXT.str.strip()+'|'+d.grp
c['k']=key(c); rv['k']=key(rv)
first = c.groupby('k').LDATE.apply(lambda s: sorted(s.dropna())).to_dict()
camp = rv.groupby('CAMPNO')
n_with=0; n_tot=0; leads=[]
for cn, g in camp:
    n_tot+=1
    rc = g.RCDATE.iloc[0]
    pre = [d for k in g.k for d in first.get(k, []) if d < rc]
    if len(pre)>=3:
        n_with+=1
out['camp_2022_2025']=n_tot; out['camp_with_3plus_prior']=n_with
json.dump(out, open('analysis/out_explore.json','w'), indent=1, default=str)
print(json.dumps({k:v for k,v in out.items() if k not in ('rcl_head','cmpl_head','inv_head')}, indent=1, default=str)[:6000])
