"""Draw the first 50 eligible GitHub repositories by a fixed, name-only hash.
No part recognizer, model service or answer key is used by the draw.
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
import json, re, hashlib, urllib.request, zipfile, io, runpy, sys

root=Path(__file__).resolve().parents[1]
out=root/'examples/validation-270'
pool_file=out/'pool.json'
dest=out/'boards.json'
cache=root/'build/host/qa-260'
work=root/'build/host/qa-270'
convert=runpy.run_path(str(root/'scripts/field-boards.py'))['board_netlist']
sha=lambda b:hashlib.sha256(b).hexdigest()
def read(f):return json.loads(f.read_text(encoding='utf-8'))
def write(f,x):
    with f.open('x',encoding='utf-8',newline='\n') as h:
        h.write(json.dumps(x,indent=2)+'\n')
def more(p):
    org,topic,page=p
    try:
        url=f'https://api.github.com/search/repositories?q=org:{org}+{topic}&per_page=100&page={page}'
        with urllib.request.urlopen(url, timeout=30) as r:
            return [dict(name=i['full_name'],branch=i['default_branch'],size=i['size']) for i in json.load(r)['items']]
    except OSError:
        return []
def generate_pool():
    old=' '.join(f.read_text(encoding='utf-8',errors='replace').lower()
       for p in ['examples','competition','scripts'] for f in (root/p).rglob('*')
       if f.suffix in ('.json','.py','.md','.cjs') and 'validation-270' not in str(f) and f.stat().st_size<8000000)
    omit={f.stem.lower() for f in cache.glob('*.zip')}
    lists=[read(f) for f in sorted(cache.glob('*[0-9].json')) if re.fullmatch(r'(?:adafruit|sparkfun)\d+',f.stem)]
    with ThreadPoolExecutor(3) as ex:
        lists+=list(ex.map(more,[('adafruit','pcb',i) for i in (4,5,6)]+[('sparkfun','breakout',i) for i in (1,2,3)]))
    items={}
    for group in lists:
        for e in group:
            name=e['name']
            repo=name.split('/')[1].lower()
            if not re.fullmatch(r'(?:adafruit|sparkfun)/[a-zA-Z0-9._-]+',name) or repo in omit or repo in old or not 10<=e['size']<6500: continue
            if re.search(r'library|arduino_library|python|firmware|driver|software|circuitpython|_py$|micropython|hookup_guide|_example|_arduino|_lib|_node|_linux|_raspberry|_rust',repo):continue
            if re.fullmatch(r'[-a-zA-Z0-9._]+',e['branch']): items[name]=e['branch']
    write(pool_file,sorted(items.items(),key=lambda x:sha(('jianwei-v270/'+x[0]).encode())))
def fetch(pair):
    name,branch=pair
    org,repo=name.split('/')
    if not re.fullmatch(r'(?:adafruit|sparkfun)/[a-zA-Z0-9._-]+',name) or not re.fullmatch(r'[-a-zA-Z0-9._]+',branch):raise ValueError('invalid repo')
    tmp=work/(org+'_'+repo+'.zip')
    try:
        if not tmp.exists():
            with urllib.request.urlopen('https://codeload.github.com/'+name+'/zip/refs/heads/'+branch,timeout=32) as r: buf=r.read(10000001)
            if len(buf)>10000000:return 'large'
            tmp.write_bytes(buf)
        with zipfile.ZipFile(tmp) as z:
            commit=z.comment.decode()
            if not re.fullmatch('[0-9a-f]{40}',commit):return 'ref'
            for a in sorted(z.namelist()):
                if not a.lower().endswith('.sch') or z.getinfo(a).file_size>8000000:continue
                fn=a.partition('/')[2]
                raw=z.read(a)
                h=sha(raw)
                if h in old_hashes:continue
                source=dict(title=repo,author=org,commit=commit,schematicUrl='https://github.com/'+name+'/blob/'+commit+'/'+urllib.parse.quote(fn),sha256=h)
                try: b=convert(raw,source,'see upstream','https://github.com/'+name,flat_pages=True)
                except (ValueError,KeyError,IndexError,TypeError,UnicodeError):continue
                parts=b['components']
                if not 5<=len(parts)<=180:continue
                ics=sorted((-len({pin['net'] for pin in p['pinInfoMap'].values() if pin['net']}),ref)
                          for ref,p in parts.items() if re.match(r'^(?:IC|U)\$?\d+',ref,re.I))
                if not ics or ics[0][0]>-4:continue
                (cache/(h+'.sch')).write_bytes(raw)
                return dict(org=org,repo=repo,commit=commit,schematic=fn,sha256=h,ref=ics[0][1])
            return 'ineligible'
    except Exception as exc: return type(exc).__name__

if __name__=='__main__':
    assert '--draw' in sys.argv and not dest.exists()
    work.mkdir(exist_ok=True,parents=True)
    cache.mkdir(exist_ok=True,parents=True)
    if not pool_file.exists():generate_pool()
    prior=sum([read(root/'examples/validation-260'/(s+'.json')) for s in ['boards','holdout']],[])
    prior+=sum([read(root/('examples/validation-'+s)/'manifest.json')['cases'] for s in ['order','transfer']],[])
    old_hashes={r['sha256'] for r in prior}
    repos={r['repo'].lower() for r in prior}
    items=read(pool_file)
    result=[]
    log=[]
    with ThreadPoolExecutor(5) as ex:
        for i in range(0,len(items),10):
            for pair,r in zip(items[i:i+10],ex.map(fetch,items[i:i+10])):
                if isinstance(r,str): log.append(r)
                elif r['sha256'] in old_hashes or r['repo'].lower() in repos:log.append('duplicate')
                else:
                    log.append('selected')
                    result.append(r)
                    old_hashes.add(r['sha256'])
                    repos.add(r['repo'].lower())
                if len(result)==50:break
            print(len(items),len(log),dict(Counter(log)),flush=True)
            if len(result)==50:break
    assert len(result)==50
    write(dest,result)
    write(out/'draw.json',log)
