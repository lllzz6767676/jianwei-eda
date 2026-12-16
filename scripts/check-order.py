"""Run the order audit on pinned EAGLE files. Only --download may use the network."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = json.loads((ROOT / 'examples/validation-order/manifest.json').read_text(encoding='utf8'))
cli = argparse.ArgumentParser()
cli.add_argument('group', choices=['known', 'first', 'holdout'])
cli.add_argument('--download', action='store_true')
cli.add_argument('--mode', choices=['freeze', 'replay', 'check', 'record'], default='check')
args = cli.parse_args()
convert = runpy.run_path(str(ROOT / 'scripts/field-boards.py'))['board_netlist']


def load(item):
    repo, commit, file = item['repo'], item['commit'], item['schematic']
    cache = ROOT / 'build/host/qa-order/inputs'
    stored = cache / (item['sha256'] + '.sch')
    archive = (ROOT / 'build/host/qa-v250/complex' if item['batch'] == 'known' else cache) / (repo + '.zip')
    if stored.exists():
        raw = stored.read_bytes()
    elif archive.exists():
        with zipfile.ZipFile(archive) as z:
            if z.comment.decode() != commit:
                raise ValueError('Unexpected ZIP commit ' + repo)
            (entry,) = [p for p in z.namelist() if p.partition('/')[2] == file]
            raw = z.read(entry)
    elif args.download:
        url = f"https://raw.githubusercontent.com/{item['org']}/{repo}/{commit}/{urllib.parse.quote(file)}"
        with urllib.request.urlopen(url, timeout=45) as response:
            raw = response.read(12_000_000)
    else:
        raise FileNotFoundError('Missing input. Run with --download: ' + repo)
    if hashlib.sha256(raw).hexdigest() != item['sha256']:
        raise ValueError('Unexpected schematic hash ' + repo)
    if args.download and not stored.exists():
        cache.mkdir(parents=True, exist_ok=True)
        stored.write_bytes(raw)
    url = f"https://github.com/{item['org']}/{repo}"
    source = dict(item, title=repo, author=item['org'], repository=url,
                  schematicUrl=f"{url}/blob/{commit}/{urllib.parse.quote(file)}")
    return convert(raw, source, 'see upstream', url, flat_pages=True)


data = [load(item) for item in spec['cases'] if item['batch'] == args.group]
raise SystemExit(subprocess.run(['node', 'scripts/check-order.cjs', args.group, args.mode],
                                cwd=ROOT, input=json.dumps(data, sort_keys=False).encode()).returncode)
