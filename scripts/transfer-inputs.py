"""Load only checksummed public boards. No editor project or user API data is read."""
import hashlib
import json
from pathlib import Path
import runpy
import sys
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
convert = runpy.run_path(str(ROOT / 'scripts/field-boards.py'))['board_netlist']


def board(info, cohort):
    commit, filename, repo, org = (info[k] for k in ('commit', 'schematic', 'repo', 'org'))
    cache = ROOT / ('build/host/qa-252' if cohort == 'transfer' else 'build/host/qa-order/inputs')
    stored = cache / (info['sha256'] + '.sch')
    archive = cache / (repo + '.zip')
    u = 'https://github.com/' + org + '/' + repo
    suffix = commit + '/' + urllib.parse.quote(filename)
    if stored.exists():
        raw = stored.read_bytes()
    elif archive.exists():
        with zipfile.ZipFile(archive) as z:
            if z.comment.decode() != commit:
                raise ValueError('ZIP commit mismatch ' + repo)
            name, = [n for n in z.namelist() if n.partition('/')[2] == filename]
            raw = z.read(name)
    elif '--download' in sys.argv:
        with urllib.request.urlopen('https://raw.githubusercontent.com/' + org + '/' + repo + '/' + suffix, timeout=60) as r:
            raw = r.read(12_000_000)
    else:
        raise FileNotFoundError(repo + ' missing. Use --download')
    if hashlib.sha256(raw).hexdigest() != info['sha256']:
        raise ValueError('Unexpected schematic ' + repo)
    if '--download' in sys.argv and not stored.exists():
        cache.mkdir(parents=True, exist_ok=True)
        stored.write_bytes(raw)
    source = dict(title=repo, author=org, repository=u, commit=commit, schematic=filename,
                  sha256=info['sha256'], schematicUrl=u + '/blob/' + suffix)
    return convert(raw, source, 'see upstream', u, flat_pages=True)


if __name__ == '__main__':
    cohort = sys.argv[1]
    if cohort not in ('order', 'transfer'):
        raise ValueError('unknown cohort')
    path = ROOT / ('examples/validation-' + cohort + '/manifest.json')
    cases = json.loads(path.read_text(encoding='utf8'))['cases']
    print(json.dumps([board(c, cohort) for c in cases if c.get('batch') != 'known']))
