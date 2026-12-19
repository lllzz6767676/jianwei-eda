"""New public boards for assembly review. This process never loads the reader."""
import hashlib, json, pathlib, runpy, sys, re, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
P=pathlib.Path
out=P('competition/assembly-v2.14.1')
out.mkdir(exist_ok=True)
def read(f):return json.loads(P(f).read_text(encoding='utf8'))
def digest(f):
    b=P(f).read_bytes()
    return hashlib.sha256(b if str(f).endswith('.eext') else b.replace(b'\r\n',b'\n')).hexdigest()
def save(f,x):
    with (out/f).open('x',encoding='utf8',newline='\n') as s:json.dump(x,s,ensure_ascii=False,indent=2)
prior=['270','270/confirmation','280','281','282','213','2131','2132']
offset=sum(len(read('examples/validation-'+n+'/draw.json')) for n in prior)
queue=read(out/'queue.json')
assert offset==504 and len(queue)==32
if '--draw' in sys.argv:
    files=sorted(P('src').glob('*.ts'))+[P('build/dist/schematic-reader_v2.14.1.eext'),P('scripts/draw-2141.py'),P('scripts/field-boards.py'),P('scripts/draw-270.py'),out/'queue.json']
    save('freeze.json',{f.as_posix():digest(f) for f in files})
    previous=[read('examples/validation-'+k+'/boards.json') for k in prior+['260']]
    previous+= [read('competition/assembly-v2.14.0/boards.json'),read('examples/validation-260/holdout.json')]+[read('examples/validation-'+k+'/manifest.json')['cases'] for k in ['order','transfer']]
    hashes={s['sha256'] for rows in previous for s in rows}
    repos={s['repo'].lower() for rows in previous for s in rows}
    f=runpy.run_path('scripts/draw-270.py')['fetch']
    f.__globals__['old_hashes']=hashes.copy()
    def fetch(item):
        if item[0].split('/')[1].lower() in repos:return 'old'
        for _ in range(2):
            try:r=f(item)
            except ET.ParseError:return 'xml'
            if isinstance(r,dict) or r=='ineligible':break
        return r
    log=[]; boards=[]
    with ThreadPoolExecutor(4) as pool:
        for (name,branch),r in zip(queue,pool.map(fetch,queue)):
            if isinstance(r,dict):
                if r['sha256'] in hashes:r='duplicate'
                else:
                    hashes.add(r['sha256']);boards.append(r);r='selected'
            print(name,r,flush=True);log.append([name,r])
    save('draw.json',log);save('boards.json',boards)
else:
    for file,h in read(out/'freeze.json').items():assert digest(file)==h,file
    load=runpy.run_path('scripts/unseen-260.py')['load']
    boards=read(out/'boards.json')
    print(json.dumps(list(map(load,boards))))
