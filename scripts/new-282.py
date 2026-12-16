"""Final 50-board holdout. Stop on unavailable input; cache only verified files."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
from hashlib import sha256
import json, runpy, sys
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
base = root/'examples'
d = base/'validation-270'
out = base/'validation-282'
api = runpy.run_path(str(root/'scripts/draw-270.py'))
fetch, read, write = (api[k] for k in ('fetch','read','write'))

if '--draw' in sys.argv:
    assert (out/'frozen.sha256').is_file() and not (out/'boards.json').exists()
    rounds = [d, d/'confirmation', base/'validation-280', base/'validation-281']
    offset = sum(len(read(p/'draw.json')) for p in rounds)
    previous = sum([read(p/'boards.json') for p in rounds], [])
    previous += sum([read(base/'validation-260'/(s+'.json')) for s in ('boards','holdout')], [])
    previous += sum([read(base/('validation-'+s)/'manifest.json')['cases'] for s in ('order','transfer')], [])
    hashes = {r['sha256'] for r in previous}
    repos = {r['repo'].lower() for r in previous}
    convert = api['convert']
    binary = set()
    def xml_only(raw,*args,**kwargs):
        try:
            return convert(raw,*args,**kwargs)
        except ET.ParseError as exc:
            binary.add(sha256(raw).hexdigest())
            raise ValueError('Cannot read as EAGLE XML') from exc
    fetch.__globals__.update(old_hashes=hashes,convert=xml_only)
    entries = read(d/'pool.json')[offset:]
    boards, log = [], []
    with ThreadPoolExecutor(4) as pool:
        for i in range(0,len(entries),8):
            for obj in pool.map(fetch,entries[i:i+8]):
                if isinstance(obj,str):
                    assert obj=='ineligible', (i,obj,'download incomplete, retry in order')
                    log.append(obj)
                elif obj['sha256'] in hashes or obj['repo'].lower() in repos:
                    log.append('duplicate')
                else:
                    log.append('selected')
                    boards.append(obj)
                    repos.add(obj['repo'].lower())
                    hashes.add(obj['sha256'])
                if len(boards)==50:
                    break
            print(len(log),dict(Counter(log)),flush=True)
            if len(boards)==50:
                break
    assert len(boards)==50
    write(out/'nonxml.json',sorted(binary))
    write(out/'boards.json',boards)
    write(out/'draw.json',log)
else:
    load = runpy.run_path(str(root/'scripts/unseen-260.py'))['load']
    meta = read(out/'boards.json')
    with ThreadPoolExecutor(4) as pool:
        batch = list(pool.map(load,meta))
    if '--labels' in sys.argv:
        for i,(row,board) in enumerate(zip(meta,batch),1):
            props=board['components'][row['ref']]['props']
            print(i,row['repo'],props['DeviceName'],props['Value'][:34],props['Description'][:42])
    else:
        print(json.dumps(batch))
