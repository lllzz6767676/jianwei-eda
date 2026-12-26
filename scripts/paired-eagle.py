"""Offline import of single-board EAGLE source pairs. No model calls."""
from pathlib import Path
import runpy,zipfile,sys,math,json,hashlib,re,xml.etree.ElementTree as ET
convert=runpy.run_path('scripts/field-boards.py')['board_netlist']
sha=lambda data:hashlib.sha256(data).hexdigest()
def mil(v):return round(float(v)/.0254,5)
def degree(e):return float(e.get('rot','R0').split('R')[-1])
def pos(e):return mil(e.get('x')),mil(e.get('y'))
def extract(k):
    uno=k=='uno'
    folder='validation-222' if re.fullmatch('H0[1-8]',k) else 'paired'
    directory={'W':'examples/validation-224','G':'tmp/v2224/holdout'}.get(k[0],'examples/'+folder)
    if re.fullmatch(r'[ABC]\d\d',k):directory='tmp/v2230/pairs'
    if re.fullmatch(r'J\d\d',k):directory='tmp/v2240/pairs'
    if re.fullmatch(r'P\d\d',k):directory='tmp/v2250/pairs'
    if re.fullmatch(r'V\d\d',k):directory='tmp/v2251/pairs'
    z=zipfile.ZipFile('examples/uno-rev3/A000066-cad-files.zip' if uno else directory+'/'+k+'.zip')
    sch=z.read(next(n for n in z.namelist() if n.endswith('.sch')))
    pcb=z.read(next(n for n in z.namelist() if n.endswith('.brd')))
    if uno:
        meta={'author':'Arduino','repo':'Arduino UNO Rev3','commit':'A000066-cad-files'}
        data=json.loads(Path('examples/uno-rev3/original.netlist.json').read_text('utf8'))
        assert data['source']['sha256']==sha(sch)
    else:
        meta=json.loads(z.read('origin.json'))
        assert all(sha(z.read(Path(name).name))==key for name,key in meta['files'].items())
        source={'title':meta['repo'],'repository':'https://github.com/'+meta['repo'],'author':meta['author'],
                'schematic':next(n for n in meta['files'] if n.endswith('.sch')),'commit':meta['commit'],'sha256':sha(sch)}
        data=convert(sch,source,meta.get('license','CC BY-SA 4.0'),
                     meta.get('licenseUrl','https://creativecommons.org/licenses/by-sa/4.0/'),flat_pages=True)
        # In EAGLE an unwired Pwr terminal implicitly joins its named supply.
        # The pin definition comes from the schematic library, never from PCB.
        # Explicit pinrefs always take precedence (including renamed rails).
        for part in data['components'].values():
            for pin in part['pinInfoMap'].values():
                if not pin['net'] and pin['eagleDirection']=='pwr':
                    pin['net']=pin['eaglePin'].split('@',1)[0]
                    pin['eagleImplicitPower']=True
    return pair(meta,data,sch,pcb)

def pair(meta,data,sch,pcb):
    root=ET.fromstring(pcb).find('drawing/board')
    signals={}; tracks=[];vias=[]
    for signal in root.findall('signals/signal'):
        net=signal.attrib['name']
        for item in signal.findall('contactref'):
            key=item.get('element'),item.get('pad')
            assert key not in signals or signals[key]==net
            signals[key]=net
        for wire in signal.findall('wire'):
            layer=int(wire.get('layer'))
            if layer not in (1,16):continue
            point=lambda i:{'x':mil(wire.get('x'+i)),'y':mil(wire.get('y'+i))}
            tracks.append(dict(net=net,id='s'+str(len(tracks)),a=point('1'),b=point('2'),arc=float(wire.get('curve','0')),
                               width=mil(wire.get('width')),layer=1 if layer==1 else 2))
        for v in signal.findall('via'):
            if v.get('extent')!='1-16':continue
            x,y=pos(v);vias.append(dict(net=net,id='v'+str(len(vias)),x=x,y=y,diameter=mil(v.get('diameter',v.get('drill'))),drill=mil(v.get('drill'))))
    parts=[]
    packages={}
    for libdef in root.findall('libraries/library'):
        for package in libdef.findall('packages/package'):
            key=libdef.get('name'),libdef.get('urn',''),package.get('name')
            if key in packages:raise ValueError('Ambiguous package '+str(key))
            packages[key]=package
    for item in root.findall('elements/element'):
        ref=item.attrib['name'];pkg=item.attrib['package'];lib=item.attrib['library']
        template=packages[lib,item.get('library_urn',''),pkg]
        a=math.radians(degree(item));mirror='M' in item.get('rot','');x,y=pos(item)
        pads=[]
        for pad in list(template.findall('pad'))+list(template.findall('smd')):
            num=pad.get('name');xx,yy=pos(pad)
            dx=xx*math.cos(a)-yy*math.sin(a);dy=xx*math.sin(a)+yy*math.cos(a)
            def size(key):return mil(pad.get(key,pad.get('diameter',pad.get('drill','0.5'))))
            pads.append(dict(id='pad:'+ref+':'+num,num=num,net=signals.get((ref,num),''),
                            x=round(x+(-dx if mirror else dx),5),y=round(y+dy,5),w=size('dx'),h=size('dy'),
                            angle=(-1 if mirror else 1)*(degree(pad)+degree(item)),drill=mil(pad.get('drill','0'))))
        if not pads:continue
        rec=data['components'].get(ref)
        # EAGLE has no JLC UID. Bind within this source pair only, using
        # element + library + package, then independently verify every contact.
        ok=rec and rec['props'].get('FootprintName')==pkg and rec['props'].get('EAGLE library')==lib
        parts.append(dict(id='part:'+ref,uid=ref if ok else '',ref=ref,x=x,y=y,angle=degree(item),layer=2 if mirror else 1,
                          locked=False,value=item.get('value',''),footprint=pkg,model=lib,pads=pads))
    sheets={}
    for i,page in enumerate(ET.fromstring(sch).findall('./drawing/schematic/sheets/sheet'),1):
        for instance in page.findall('instances/instance'):
            sheets.setdefault(instance.get('part'),set()).add(i)
    for ref,p in data['components'].items():
        sheet=sheets.get(ref,set())
        if len(sheet)==1:p['sheetId']='Sheet '+str(next(iter(sheet)))
    src={'project':sha(sch+pcb),'pcb':sha(pcb),'sch':sha(sch)}
    board=dict(name=meta['repo'],key=src['pcb'],parts=parts,tracks=tracks,vias=vias,layers=[1,2],pairs=[],widths=[],warnings=[],pours=[],keepouts=[])
    return dict(meta=meta,source=src,board=board,netlist=data)
if __name__=='__main__':
    assert sys.argv[1] in ('buzzer','uno','oled13','oled09') or re.fullmatch(r'H0[1-8]|[WGABCJPV]\d\d',sys.argv[1])
    print(json.dumps(extract(sys.argv[1]),separators=(',',':')))
