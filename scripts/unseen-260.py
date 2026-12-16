"""Load checksummed public EAGLE schematics, never an editor project."""
from pathlib import Path
import sys, hashlib, json, re, runpy, urllib.parse, urllib.request, io, zipfile
from concurrent.futures import ThreadPoolExecutor

root = Path(__file__).resolve().parents[1]
convert = runpy.run_path(str(root / 'scripts/field-boards.py'))['board_netlist']
spec = json.loads((root / 'examples/validation-260/boards.json').read_text(encoding='utf-8'))
cache = root / 'build/host/qa-260'


def load(s):
    org, repo, commit, name, digest = (s[k] for k in ('org','repo','commit','schematic','sha256'))
    if org not in ('adafruit','sparkfun') or not re.fullmatch(r'[\w.-]+',repo) or not re.fullmatch(r'[a-f0-9]{40}',commit) or not re.fullmatch(r'[a-f0-9]{64}', digest):
        raise ValueError('invalid source')
    pinned = f'{org}/{repo}/{commit}/' + urllib.parse.quote(name)
    site = f'https://github.com/{org}/{repo}'
    fn = cache / (digest + '.sch')
    if fn.exists():
        raw = fn.read_bytes()
    elif '--download' in sys.argv:
        try:
            with urllib.request.urlopen('https://raw.githubusercontent.com/'+pinned,timeout=50) as r:
                raw = r.read(8000001)
        except OSError:
            with urllib.request.urlopen(f'https://codeload.github.com/{org}/{repo}/zip/{commit}',timeout=60) as r:
                with zipfile.ZipFile(io.BytesIO(r.read(12000000))) as z:
                    entry, = [x for x in z.infolist() if x.filename.partition('/')[2]==name and x.file_size<=8000000]
                    raw = z.read(entry)
    else:
        raise FileNotFoundError(repo + ' missing. Use --download')
    if hashlib.sha256(raw).hexdigest()!=digest:
        raise ValueError('source changed: '+repo)
    if not fn.exists():
        cache.mkdir(parents=True, exist_ok=True)
        fn.write_bytes(raw)
    converted = convert(raw,dict(title=repo,author=org,commit=commit,schematicUrl=site+'/blob/'+pinned.split('/',2)[2],sha256=digest),
                        'see upstream',site,flat_pages=True)
    parts = converted['components']
    ics = sorted((-len({pin['net'] for pin in p['pinInfoMap'].values() if pin['net']}),ref)
                 for ref,p in parts.items() if re.match(r'^(?:IC|U)\$?\d+',ref,re.I))
    if not (5<=len(parts)<=180 and ics and ics[0][0]<=-4 and ics[0][1]==s['ref']):
        raise ValueError('automatic target mismatch: '+repo)
    return converted


if __name__=='__main__':
    with ThreadPoolExecutor(4) as pool:
        boards=list(pool.map(load,spec))
    if '--labels' in sys.argv:
        for n,(case,board) in enumerate(zip(spec,boards),1):
            p=board['components'][case['ref']]['props']
            print(n,case['repo'],case['ref'],p['DeviceName'],p['Value'][:36],p['Description'][:48])
    else:
        print(json.dumps(boards))
