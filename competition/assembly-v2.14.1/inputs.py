"""Check the pinned upstream schematics and the test points. No editor or model calls."""
from concurrent.futures import ThreadPoolExecutor
import json, runpy, sys
from pathlib import Path

here = Path(__file__).resolve().parent
load = runpy.run_path(str(here.parents[1]/'scripts/unseen-260.py'))['load']
seen = set()


def verify(item):
    board = load(item)
    parts = board['components']
    nets = [p['net'] for part in parts.values() for p in part['pinInfoMap'].values() if p['net']]
    assert item['ref'] == item['required'][0]['ref']
    for target in item['required']:
        assert target['ref'] in parts
    for step in item['lamps']:
        assert parts[step['ref']]['pinInfoMap'][step['pin']]['net'] == step['old']
        assert step['new'] != step['old'] and nets.count(step['new']) >= 2
    return board['source']['sha256']


if __name__ == '__main__':
    if not __debug__ or sys.argv[1:] not in ([], ['--download']):
        raise SystemExit('python inputs.py [--download] (no -O)')
    for folder in [here.with_name('assembly-v2.14.0'), here]:
        labels = json.loads((folder/'labels.json').read_text(encoding='utf8'))
        with ThreadPoolExecutor(4) as pool:
            for record, digest in zip(labels, pool.map(verify, labels)):
                assert digest == record['sha256'] and digest not in seen
                seen.add(digest)
        print(folder.name, len(labels), 'unique sources OK')
