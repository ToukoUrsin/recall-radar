"""Add the flagship story to numbers.json, from the exported data files.
2018 Ford Explorer, body trim (A-pillar / roof trim that detaches at speed): on Recall Radar's list from the first held-out month (Jan 2023);
NHTSA recall 24V031000 (ODI-influenced) on 19 Jan 2024. extra.py adds the model and complaint-count ranks for each test month."""
import json, datetime
OUT = 'app/public/data'
FL = dict(make='FORD', model='EXPLORER', year='2018', zone='body', slug='ford-explorer', campno='24V031000',
          part='Body trim (pillars and roof)', part_short='Body trim', units='SUVs', body='suv')
nums = json.load(open('numbers.json'))
v = json.load(open(f"{OUT}/v/{FL['slug']}.json"))
z = v['years'][FL['year']]['zones'][FL['zone']]
rc = [x for x in v['years'][FL['year']]['recalls'] if x[0] == FL['campno']][0]
m0 = datetime.date(2019, 1, 1)
def mon(i): return datetime.date(m0.year + (m0.month - 1 + i) // 12, (m0.month - 1 + i) % 12 + 1, 1)
def issued(i): return mon(i + 1)  # a flag uses data through month i and is issued on the 1st of the next month
rdate = datetime.date.fromisoformat(rc[1])
ri = (rdate.year - 2019) * 12 + rdate.month - 1
before = [f for f in z['f'] if f < ri]
nums['flagship'] = {**FL,
  'recall_date': rc[1], 'units_affected': rc[5], 'influenced_by': rc[6],
  'first_flag_issued': str(issued(before[0])), 'months_flagged_before_recall': len(before), 'lists_before_recall': ri - before[0],
  'days_flag_to_recall': (rdate - issued(before[0])).days,
  'complaints_before_first_flag': sum(n for i, n in z['c'] if i <= before[0]),
  'complaints_before_recall': sum(n for i, n in z['c'] if i < ri),
  'complaints_since_2019': z['n'],
}
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
print(json.dumps(nums['flagship'], indent=1))
