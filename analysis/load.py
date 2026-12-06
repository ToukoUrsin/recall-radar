"""Load NHTSA flat files (downloaded fresh from static.nhtsa.gov) into pandas. Runs on a drun machine, not the box."""
import io, os, re, zipfile, urllib.request
import pandas as pd

BASE = 'https://static.nhtsa.gov/odi/ffdd/'
CACHE = '/tmp/nhtsa'
CMPL_FILES = ['cmpl/COMPLAINTS_RECEIVED_2015-2019.zip', 'cmpl/COMPLAINTS_RECEIVED_2020-2024.zip', 'cmpl/COMPLAINTS_RECEIVED_2025-2026.zip']
RCL_FILE = 'rcl/FLAT_RCL_POST_2010.zip'
INV_FILE = 'inv/FLAT_INV.zip'

def fetch(rel):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, rel.replace('/', '_'))
    if not os.path.exists(p):
        req = urllib.request.Request(BASE + rel, headers={'User-Agent': 'Mozilla/5.0 recall-radar research'})
        with urllib.request.urlopen(req, timeout=600) as r, open(p, 'wb') as f:
            while True:
                b = r.read(1 << 20)
                if not b: break
                f.write(b)
    return p

def fields(doc_rel):
    req = urllib.request.Request(BASE + doc_rel, headers={'User-Agent': 'Mozilla/5.0'})
    t = urllib.request.urlopen(req, timeout=60).read().decode('latin-1')
    t = t.split('FIELDS:')[-1]
    names = []
    for line in t.splitlines():
        m = re.match(r'^\s*(\d+)\s+([A-Z_]+)\s', line)
        if m and int(m.group(1)) == len(names) + 1:
            names.append(m.group(2))
    return names

def read_zip(path, names):
    z = zipfile.ZipFile(path)
    frames = []
    for n in z.namelist():
        if not n.lower().endswith('.txt'): continue
        with z.open(n) as fh:
            df = pd.read_csv(fh, sep='\t', header=None, dtype=str, quoting=3, encoding='latin-1', on_bad_lines='skip', engine='python' if False else 'c')
        df = df.iloc[:, :len(names)]
        df.columns = names[:df.shape[1]]
        frames.append(df)
    return pd.concat(frames, ignore_index=True)

def complaints():
    names = fields('cmpl/CMPL.txt')
    df = pd.concat([read_zip(fetch(f), names) for f in CMPL_FILES], ignore_index=True)
    return df

def recalls():
    names = fields('rcl/RCL.txt')
    return read_zip(fetch(RCL_FILE), names)

def investigations():
    try:
        names = fields('inv/INV.txt')
    except Exception:
        names = None
    p = fetch(INV_FILE)
    z = zipfile.ZipFile(p)
    n = [x for x in z.namelist() if x.lower().endswith('.txt')][0]
    with z.open(n) as fh:
        df = pd.read_csv(fh, sep='\t', header=None, dtype=str, quoting=3, encoding='latin-1', on_bad_lines='skip')
    if names: df.columns = (names + [f'X{i}' for i in range(df.shape[1])])[:df.shape[1]]
    return df
