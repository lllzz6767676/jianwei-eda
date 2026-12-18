"""Independent, read-only scoring key. Does not import the app or its converters."""
from collections import defaultdict
from pathlib import Path
import json, re, sys, zipfile, xml.etree.ElementTree as ET

def stm():
    pages=list(Path('sample/cli-converted/stm32').rglob('*.esch2'))
    assert len(pages)==1 and pages[0].stem=='P1'
    source=json.loads(Path('tests/fixtures/host-netlist.json').read_text('utf-8'))
    sch=defaultdict(set)
    physical=defaultdict(list)
    uid={}
    for line in Path('sample/cli-converted/stm32/pcb/PCB1_1.epcb2').read_text('utf-8').splitlines():
        if '||' not in line: continue
        h,body=line.rstrip('|').split('||',1)
        header=json.loads(h)
        if header['type']=='COMPONENT':
            uid[header['id']]=json.loads(body)['attrs'].get('Unique ID')
        elif header['type']=='PAD_NET':
            _,owner,num,pad=json.loads(header['id'])
            net=json.loads(body).get('padNet')
            if net:physical[owner,str(num)].append((owner+pad,net))
    records={k:v for k,v in source['components'].items() if v['props'].get('Designator')}
    for id,row in records.items():
        for pin in row['pinInfoMap'].values():
            if pin.get('net'):sch[id,str(pin['number'])].add(('P1',pin['net']))
    return sch,{(uid[p],n):v for (p,n),v in physical.items()},{k:v['props']['Designator'] for k,v in records.items()}

def eagle(k):
    with zipfile.ZipFile('examples/uno-rev3/A000066-cad-files.zip' if k=='uno' else 'examples/paired/'+k+'.zip') as z:
        def doc(suffix):
            names=[n for n in z.namelist() if n.endswith(suffix)]
            assert len(names)==1
            return ET.fromstring(z.read(names[0]))
        source=doc('.sch').find('./drawing/schematic')
        board=doc('.brd').find('./drawing/board')
    sch=defaultdict(set)
    physical=defaultdict(list)
    units={}
    for library in source.iterfind('libraries/library'):
        for group in library.iterfind('devicesets/deviceset'):
            for unit in group.iterfind('devices/device'):
                if not unit.get('package'):continue
                units[library.get('name'),group.get('name'),unit.get('name')]=unit
    parts={c.get('name'):units.get(tuple(c.get(t) for t in ('library','deviceset','device'))) for c in source.iterfind('parts/part')}
    for page,document in enumerate(source.iterfind('sheets/sheet'),1):
        for net in document.iterfind('nets/net'):
            for pin in net.iter('pinref'):
                ref=pin.get('part')
                device=parts[ref]
                if device is None:continue
                hits=[r for r in device.iter('connect') if r.get('gate')==pin.get('gate') and r.get('pin')==pin.get('pin')]
                assert hits, (ref,pin.attrib)
                for hit in hits:
                    for num in hit.get('pad').split():
                        sch[ref,num].add(('Sheet '+str(page),net.get('name')))
    for signal in board.iterfind('signals/signal'):
        for item in signal.iter('contactref'):
            ref=item.get('element')
            num=item.get('pad')
            physical[ref,num].append(('pad:'+ref+':'+num,signal.get('name')))
    return sch,physical,{ref:ref for ref in parts}

def truth(k):
    sch,pcb,refs=stm() if k=='stm32' else eagle(k)
    intended=defaultdict(set)
    actual=defaultdict(set)
    for t,pins in sch.items():
        for page,n in pins:intended[n].add(t)
    for t,contacts in pcb.items():
        for pad,n in contacts:actual[n].add(t)
    expected=[]
    for (uid,num),contacts in sorted(sch.items()):
        pads=pcb.get((uid,num),[])
        for page,net in sorted(contacts):
            reason=''
            if len(contacts)!=1:reason='ambiguous symbol'
            elif len(pads)!=1:reason='missing or shared pad'
            elif pads[0][1]!=net or intended[net]!=actual[net]:reason='net mismatch'
            expected.append(dict(id=uid,ref=refs[uid],pin=num,net=net,page=page,
                pad=None if reason else pads[0][0],reason=reason))
    assert expected
    # Freeze one single-pin mutation and one whole-part removal on every
    # board. Choose from the source alone. No reader/engine votes are used.
    candidates=[r for r in expected if r['pad'] and re.match(r'^R\d+$',r['ref']) and len(intended[r['net']])>1]
    if k in ('uno','stm32'):
        target=next(v for v in expected if (v['ref'],v['pin'])==(('ON','C') if k=='uno' else ('R13','2')))
        dest='IO0' if k=='uno' else 'PC13'
    else:
        target=(candidates or [r for r in expected if r['pad']])[0]
        dest=next(n for n in sorted(intended) if n!=target['net'] and intended[n]==actual[n] and not any(t[0]==target['id'] for t in intended[n]))
    others=[r['pin'] for r in expected if r['id']==target['id'] and r['pin']!=target['pin']]
    return dict(rows=expected,change=dict(target=target,to=dest,unchanged=others,
        lostNetPeers=sorted(refs[i]+'.'+p for i,p in intended[target['net']] if i!=target['id']),
        newNetPeers=sorted(refs[i]+'.'+p for i,p in intended[dest]),removePins=sorted(others+[target['pin']])))
if __name__=='__main__':
    print(json.dumps(truth(sys.argv[1]),ensure_ascii=True))
