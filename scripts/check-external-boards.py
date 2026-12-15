"""Convert public Adafruit inputs in memory and check them without a model."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import subprocess
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
convert = runpy.run_path(str(ROOT / "scripts/field-boards.py"))["board_netlist"]
parser = argparse.ArgumentParser()
parser.add_argument("--download", action="store_true")
parser.add_argument("--save", action="store_true")
args = parser.parse_args()
cases = []
manifest = ROOT / "examples/validation-v240/external.json"
for item in json.loads(manifest.read_text(encoding="utf8")):
    repo, commit, file = [item[k] for k in ("repo", "commit", "schematic")]
    if not re.fullmatch(r"Adafruit-[a-zA-Z0-9-]+", repo) or not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Unexpected repository or commit")
    cache = ROOT / "build/host/qa-v240/transfer" / (repo + ".zip")
    if cache.is_file():
        with zipfile.ZipFile(cache) as z:
            if z.comment.decode() != commit:
                raise ValueError("Unexpected revision " + repo)
            raw = z.read(repo + "-HEAD/" + file)
    elif args.download:
        url = f"https://raw.githubusercontent.com/adafruit/{repo}/{commit}/{urllib.parse.quote(file)}"
        with urllib.request.urlopen(url, timeout=45) as response:
            raw = response.read(12_000_000)
    else:
        raise FileNotFoundError(f"{cache} 未缓存。加 --download 从固定版本读取上游原图。")
    if hashlib.sha256(raw).hexdigest() != item["sha256"]:
        raise ValueError("Schematic mismatch " + file)
    source = dict(item, title=repo, author="Adafruit Industries", repository="https://github.com/adafruit/" + repo)
    source["schematicUrl"] = source["repository"] + "/blob/" + commit + "/" + urllib.parse.quote(file)
    data = convert(raw, source, "see upstream", source["repository"])
    cases.append({"netlist": data, "protect": item["protect"], "name": file})
command = ["node", "scripts/verify-external.cjs"] + (["--save"] if args.save else [])
raise SystemExit(subprocess.run(command, cwd=ROOT, input=json.dumps(cases).encode()).returncode)
