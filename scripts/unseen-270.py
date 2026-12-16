"""Reuse v2.6.0 conversion, cache and automatic target check without change."""
import json,runpy,sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
base=Path(__file__).resolve().parents[1]
spec=json.loads((base/'examples/validation-270/boards.json').read_text(encoding='utf-8'))
load=runpy.run_path(str(base/'scripts/unseen-260.py'))['load']
with ThreadPoolExecutor(4) as pool:
    cases=list(pool.map(load,spec))
if '--labels' in sys.argv:
    for i,(meta,b) in enumerate(zip(spec,cases),1):
        part=b['components'][meta['ref']]['props']
        print(i,meta['repo'],part['DeviceName'],part['Value'][:40],part['Description'][:70])
else:
    print(json.dumps(cases))
