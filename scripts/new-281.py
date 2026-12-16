"""Continue in the published hash order, without looking at any target or answer."""
from pathlib import Path
import sys,runpy,json
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
root=Path(__file__).resolve().parents[1]
d=root/'examples/validation-270'
out=root/'examples/validation-281'
helpers=runpy.run_path(str(root/'scripts/draw-270.py'))
fetch,read,write=[helpers[k] for k in ('fetch','read','write')]
if '--draw' in sys.argv:
    import xml.etree.ElementTree as ET
    from hashlib import sha256
    binary=[]
    convert=helpers['convert']
    def convert_xml(raw,*args,**kwargs):
        try:
            return convert(raw,*args,**kwargs)
        except ET.ParseError as exc:
            binary.append(sha256(raw).hexdigest())
            raise ValueError('Not EAGLE XML') from exc
    fetch.__globals__['convert']=convert_xml
    out.mkdir(exist_ok=True)
    assert not (out/'boards.json').exists()
    assert (out/'frozen.sha256').is_file()
    history=root/'examples/validation-280'
    prior=read(history/'boards.json')+read(d/'boards.json')+read(d/'confirmation/boards.json')
    prior+=sum([read(root/'examples/validation-260'/(s+'.json')) for s in ('boards','holdout')],[])
    prior+=sum([read(root/('examples/validation-'+s)/'manifest.json')['cases'] for s in ('order','transfer')],[])
    old={r['sha256'] for r in prior}
    repos={r['repo'].lower() for r in prior}
    fetch.__globals__['old_hashes']=old
    items=read(d/'pool.json')[len(read(d/'draw.json'))+len(read(d/'confirmation/draw.json'))+len(read(history/'draw.json')):]
    result,log=[],[]
    with ThreadPoolExecutor(5) as pool:
        for i in range(0,len(items),10):
            for r in pool.map(fetch,items[i:i+10]):
                if isinstance(r,str):log.append(r)
                elif r['sha256'] in old or r['repo'].lower() in repos:log.append('duplicate')
                else:
                    log.append('selected')
                    result.append(r)
                    old.add(r['sha256'])
                    repos.add(r['repo'].lower())
                if len(result)==50:break
            print(len(log),dict(Counter(log)),flush=True)
            if len(result)==50:break
    assert len(result)==50
    assert set(log)<= {'selected','ineligible','duplicate'},'An input was unreachable. Resolve before accepting this draw.'
    write(out/'nonxml.json',sorted(set(binary)))
    write(out/'boards.json',result)
    write(out/'draw.json',log)
else:
    load=runpy.run_path(str(root/'scripts/unseen-260.py'))['load']
    spec=read(out/'boards.json')
    with ThreadPoolExecutor(4) as pool:
        cases=list(pool.map(load,spec))
    if '--labels' in sys.argv:
        for i,(m,b) in enumerate(zip(spec,cases),1):
            p=b['components'][m['ref']]['props']
            print(i,m['repo'],p['DeviceName'],p['Value'][:40],p['Description'][:58])
    else: print(json.dumps(cases))
