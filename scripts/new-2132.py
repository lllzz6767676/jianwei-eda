"""Continue the sealed, name-only public queue. No reader or answer key in this process."""
import sys, runpy, json, hashlib, time, xml.etree.ElementTree as ET
from pathlib import Path
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
root=Path(__file__).resolve().parents[1]
base=root/'examples'
out=base/'validation-2132'
old=base/'validation-270'
api=runpy.run_path(str(root/'scripts/draw-270.py'))
read,write,fetch,convert=(api[k] for k in ('read','write','fetch','convert'))
rounds=[old,old/'confirmation']+[base/('validation-'+k) for k in ('280','281','282','213','2131')]
pool=read(old/'pool.json')
offset=sum(len(read(d/'draw.json')) for d in rounds)
previous=sum([read(d/'boards.json') for d in rounds],[])
previous+=sum([read(base/'validation-260'/(k+'.json')) for k in ('boards','holdout')],[])
previous+=sum([read(base/('validation-'+k)/'manifest.json')['cases'] for k in ('order','transfer')],[])
repos={b['repo'].lower() for b in previous}
hashes={b['sha256'] for b in previous}

def xml(raw,*args,**kwargs):
    try:
        return convert(raw,*args,**kwargs)
    except ET.ParseError as e:
        raise ValueError('Not EAGLE XML') from e

def attempt(pair):
    for delay in (0,1,4):
        if delay: time.sleep(delay)
        result=fetch(pair)
        if isinstance(result,dict) or result=='ineligible':return result
    return result

if '--draw' in sys.argv:
    if not (out/'frozen.sha256').is_file() or (out/'draw.json').exists() or (out/'boards.json').exists():
        raise RuntimeError('Freeze before draw, do not replace an existing draw')
    for line in (out/'frozen.sha256').read_text().splitlines():
        expected,filename=line.split('  ',1)
        data=(root/filename).read_bytes()
        if not filename.endswith('.zip'):data=data.replace(b'\r\n',b'\n')
        if hashlib.sha256(data).hexdigest()!=expected:raise ValueError(filename)
    fetch.__globals__.update(convert=xml,old_hashes=hashes.copy())
    api['work'].mkdir(parents=True,exist_ok=True)
    api['cache'].mkdir(parents=True,exist_ok=True)
    rows,log=[],[]
    with ThreadPoolExecutor(5) as executor:
        for i in range(offset,len(pool),8):
            for x in executor.map(attempt,pool[i:i+8]):
                if x=='ineligible':log.append(x)
                elif isinstance(x,str):raise RuntimeError((offset+len(log),x,'retry in order'))
                elif x['repo'].lower() in repos or x['sha256'] in hashes:log.append('duplicate')
                else:
                    rows.append(x)
                    repos.add(x['repo'].lower())
                    hashes.add(x['sha256'])
                    log.append('selected')
                if len(rows)==40:break
            print(offset,len(log),dict(Counter(log)),flush=True)
            if len(rows)==40:break
    if len(rows)!=40:raise RuntimeError('queue exhausted')
    write(out/'boards.json',rows)
    write(out/'draw.json',log)
else:
    boards=read(out/'boards.json')
    log=read(out/'draw.json')
    assert len(boards)==40 and log[-1]=='selected' and set(log)<={'duplicate','selected','ineligible'}
    assert [row['org']+'/'+row['repo'] for row in boards]==[pool[offset+k][0] for k,x in enumerate(log) if x=='selected']
    for obj in boards:
        assert obj['sha256'] not in hashes and obj['repo'].lower() not in repos
        repos.add(obj['repo'].lower())
        hashes.add(obj['sha256'])
    load=runpy.run_path(str(root/'scripts/unseen-260.py'))['load']
    with ThreadPoolExecutor(4) as executor:
        batch=list(executor.map(load,boards))
    print(json.dumps(batch))
