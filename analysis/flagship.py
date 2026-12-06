"""Add the flagship story (RAM 2500 2018 brakes, NHTSA 24V896000) to numbers.json, from the exported data files."""
import json, datetime
OUT = 'app/public/data'
nums = json.load(open('numbers.json'))
v = json.load(open(f'{OUT}/v/ram-2500.json'))
z = v['years']['2018']['zones']['brakes']
rc = [x for x in v['years']['2018']['recalls'] if x[0] == '24V896000'][0]
m0 = datetime.date(2019, 1, 1)
def mon(i): return datetime.date(m0.year + (m0.month - 1 + i) // 12, (m0.month - 1 + i) % 12 + 1, 1)
def issued(i): return mon(i + 1)  # a flag uses data through month i and is issued on the 1st of the next month
rdate = datetime.date.fromisoformat(rc[1])
ri = (rdate.year - 2019) * 12 + rdate.month - 1
before = [f for f in z['f'] if f < ri]
series = dict((a, b) for a, b in z['c'])
nums['flagship'] = {
  'make': 'RAM', 'model': '2500', 'year': '2018', 'zone': 'brakes', 'slug': 'ram-2500',
  'campno': rc[0], 'recall_date': rc[1], 'trucks_affected': rc[5], 'influenced_by': rc[6],
  'first_flag_issued': str(issued(before[0])), 'months_flagged_before_recall': len(before),
  'days_flag_to_recall': (rdate - issued(before[0])).days,
  'complaints_before_first_flag': sum(n for i, n in z['c'] if i <= before[0]),
  'complaints_before_recall': sum(n for i, n in z['c'] if i < ri),
  'complaints_since_2019': z['n'],
}
json.dump(nums, open(f'{OUT}/numbers.json', 'w'), indent=1)
json.dump(nums, open('numbers.json', 'w'), indent=1)
print(json.dumps(nums['flagship'], indent=1))
