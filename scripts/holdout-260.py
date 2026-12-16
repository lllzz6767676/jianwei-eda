"""Use the same checksummed source conversion and automatic reference selection."""
from concurrent.futures import ThreadPoolExecutor
import json, runpy
from pathlib import Path

root = Path(__file__).resolve().parents[1]
load = runpy.run_path(str(root / 'scripts/unseen-260.py'))['load']
cases = json.loads((root / 'examples/validation-260/holdout.json').read_text(encoding='utf-8'))
with ThreadPoolExecutor(4) as pool:
    print(json.dumps(list(pool.map(load,cases))))
